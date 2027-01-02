"""사용자 채팅에 업체 조회를 연결하고 확인한 사실을 답변에 표시한다."""

from asyncio import to_thread
from datetime import date
from typing import Annotated
from urllib.parse import urlencode

from fastapi import HTTPException
from pydantic import AwareDatetime, Field
from pydantic_ai import ModelRetry, RunContext
from pydantic_ai.capabilities import Capability
from pydantic_ai.tools import ToolDefinition

from app.places.schemas import SellerServiceType
from app.recommendations.policies.search_conditions.scope import check_pet_name
from app.reservations.agent.capability import PLACE_SEARCH_INSTRUCTIONS
from app.reservations.agent.tools import _search

from .shopping import ShoppingConversation

CANDIDATE_LABELS = {"recommended": "추천", "needs_confirmation": "확인 필요", "unavailable": "불가"}
CANDIDATE_ORDER = {status: index for index, status in enumerate(CANDIDATE_LABELS)}


def shopping_place_search() -> Capability[ShoppingConversation]:
    capability = Capability(
        id="shopping_place_search",
        instructions=(
            PLACE_SEARCH_INSTRUCTIONS,
            "미용·호텔 업체 추천 요청에는 업체 검색 도구를 사용한다. "
            "요청에서 이름으로 지정한 반려견을 pet_name에 전달한다. "
            "다른 이름을 선택된 프로필 이름으로 바꾸지 않는다. "
            "반려견 확인이 필요하다고 나오면 검색을 반복하지 말고 어느 반려견인지 묻는다. "
            "검색 기준 위치가 없으면 찾을 역명, 동네 또는 주소를 알려 달라고 묻는다. "
            "서버가 조회한 규정과 가격을 답변 하단에 표시한다. 금액과 상세 조건은 반복하지 않는다.",
        ),
    )

    async def when_location_shared(
        ctx: RunContext[ShoppingConversation],
        tool: ToolDefinition,
    ) -> ToolDefinition | None:
        return tool if ctx.deps.place_search_context is not None else None

    @capability.tool(sequential=True, prepare=when_location_shared)
    async def search_nearby_services(
        ctx: RunContext[ShoppingConversation],
        service_type: SellerServiceType,
        pet_name: Annotated[str | None, Field(
            description="요청한 반려견 이름. 조사만 빼고 전달한다. 이름이 없을 때만 null.",
        )],
        start_at: AwareDatetime | None = None,
        check_in_date: date | None = None,
        check_out_date: date | None = None,
        max_budget: Annotated[int, Field(strict=True, ge=0)] | None = None,
    ) -> list[dict]:
        """사용자가 공유한 위치에서 미용·호텔 추천에 쓸 정보를 확인한다."""
        turn = ctx.deps
        if turn.place_search_context is None:
            raise ModelRetry("찾을 역명, 동네 또는 주소를 알려 달라고 물어보세요.")
        if reason := check_pet_name(turn.context, pet_name):
            turn.place_pet_confirmation = reason
        if turn.place_pet_confirmation:
            return [{"needsPetConfirmation": turn.place_pet_confirmation}]
        try:
            rows = await to_thread(
                _search,
                turn.place_search_context,
                service_type,
                start_at,
                check_in_date,
                check_out_date,
                max_budget,
            )
        except HTTPException as exc:
            if exc.status_code == 422:
                raise ModelRetry(str(exc.detail)) from exc
            raise
        selected = select_place_results(rows)
        turn.place_search_results[service_type] = selected
        return selected

    return capability


def select_place_results(rows: list[dict]) -> list[dict]:
    by_place = {}
    for row in sorted(
        rows, key=lambda row: (CANDIDATE_ORDER[row["recommendationStatus"]], row["distanceMeters"])
    ):
        by_place.setdefault(row["placeId"], row)
        if len(by_place) == 3:
            break
    return list(by_place.values())


def render_place_results(results: dict[str, list[dict]], location_label: str | None = None) -> str:
    sections = []
    if location_label:
        sections.append("검색 기준 · " + " ".join(location_label.split()))
    for service_type, rows in results.items():
        section = ["미용 업체" if service_type == "grooming" else "호텔 업체"]
        if not rows:
            section.append("공유한 위치 주변에서 확인한 업체가 없어요.")
        elif not any(row["recommendationStatus"] == "recommended" for row in rows):
            section.append("요청 조건을 충족한 업체를 확인하지 못했어요.")
        for row in rows:
            status = row["recommendationStatus"]
            title = [CANDIDATE_LABELS[status], row["placeName"]]
            if row["serviceName"]:
                title.append(row["serviceName"])
            title.append(f"{row['distanceMeters']}m")
            section.append(" · ".join(title))
            if row["confirmedRequirements"]:
                section.append("확인된 이용 규정 · " + " / ".join(row["confirmedRequirements"]))
            reference = row["publicDataReference"]
            if reference:
                if reference["priceText"]:
                    section.append(f"{reference['priceLabel']} · {reference['priceText']}")
                section.append(reference["sourceNote"])
            quote = row["quote"]
            if quote and quote["estimatedPrice"] is not None:
                section.append(f"{row['quoteLabel']} · {quote['estimatedPrice']:,}원")
            if row["reason"]:
                section.append(row["reason"])
            if status != "unavailable" and (row["serviceId"] or row["trialAvailable"]):
                params = {"service": "hotel"} if service_type == "hotel" else {}
                params.update(row.get("quotePrefill", {}))
                service_query = f"?{urlencode(params)}" if params else ""
                section.append(f"[견적 확인](/nearby/{row['placeId']}/quote{service_query})")
        sections.append("\n".join(section))
    return "\n\n".join(sections)

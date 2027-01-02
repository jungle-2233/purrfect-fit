"""사용자 채팅에 업체 조회를 연결하고 확인한 사실을 답변에 표시한다."""

from asyncio import to_thread
from datetime import date
from typing import Annotated

from fastapi import HTTPException
from pydantic import AwareDatetime, Field
from pydantic_ai import ModelRetry, RunContext
from pydantic_ai.capabilities import Capability
from pydantic_ai.tools import ToolDefinition

from app.places.schemas import SellerServiceType
from app.reservations.agent.capability import PLACE_SEARCH_INSTRUCTIONS
from app.reservations.agent.tools import _search

from .shopping import ShoppingConversation


def shopping_place_search() -> Capability[ShoppingConversation]:
    capability = Capability(
        id="shopping_place_search",
        instructions=(
            PLACE_SEARCH_INSTRUCTIONS,
            "미용·호텔 업체 추천 요청에는 업체 검색 도구를 사용한다. "
            "위치가 없으면 채팅 입력 아래의 ‘현재 위치와 함께 보내기’를 안내한다. "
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
        start_at: AwareDatetime | None = None,
        check_in_date: date | None = None,
        check_out_date: date | None = None,
        max_budget: Annotated[int, Field(strict=True, ge=0)] | None = None,
    ) -> list[dict]:
        """사용자가 공유한 위치에서 미용·호텔 추천에 쓸 정보를 확인한다."""
        turn = ctx.deps
        if turn.place_search_context is None:
            raise ModelRetry("채팅 입력 아래의 ‘현재 위치와 함께 보내기’를 안내하세요.")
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
        turn.place_search_results[service_type] = rows[:3]
        return rows[:3]

    return capability


def render_place_results(results: dict[str, list[dict]]) -> str:
    sections = []
    for service_type, rows in results.items():
        section = ["미용 업체" if service_type == "grooming" else "호텔 업체"]
        if not rows:
            section.append("공유한 위치 주변에서 확인한 업체가 없어요.")
        for row in rows:
            section.append(f"{row['placeName']} · {row['distanceMeters']}m")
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
        sections.append("\n".join(section))
    return "\n\n".join(sections)

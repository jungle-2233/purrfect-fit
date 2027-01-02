"""모델에 공개하는 세 도구의 인자, 설명과 반환 형식."""

from asyncio import to_thread
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

from pydantic import Field
from pydantic_ai import RunContext

from app.products.schemas import ProductDetail
from app.recommendations.io.product_evidence import MAX_DESCRIPTION_CHARS
from app.recommendations.io.search_result import publish_search_guidance
from app.recommendations.policies.pet_changes.reported import ReportedChange
from app.recommendations.policies.recommendation_selection.checks import _visible_candidates
from app.recommendations.policies.search_conditions.items import search_target
from app.recommendations.policies.search_conditions.scope import (
    SearchArgumentError,
    SearchRequest,
    TurnContext,
)
from app.recommendations.turn_state import ItemSearch, ShoppingTurn


@dataclass(frozen=True)
class ShoppingTools:
    apply_changes: Callable[[ShoppingTurn, list[ReportedChange], str | None], dict]
    search_one: Callable[[ShoppingTurn, ItemSearch, SearchRequest], Awaitable[dict]]
    read_detail: Callable[[UUID, TurnContext | None], tuple[ProductDetail | None, dict | None]]

    async def record_pet_changes(
        self, ctx: RunContext[ShoppingTurn], changes: list[ReportedChange],
        corrected_allergy: Annotated[str | None, Field(
            description="잘못 말한 기존 알레르기 원료명. 해제 승인이 아니다.",
            min_length=1, max_length=100,
        )] = None,
    ) -> dict:
        """새 변화나 기존 알레르기 정정이 있을 때만 호출한다."""
        turn = ctx.deps
        result = await to_thread(self.apply_changes, turn, changes, corrected_allergy)
        if turn.publish_table and turn.has_table_preview:
            turn.publish_table(turn)
        return result

    async def search_products(
        self, ctx: RunContext[ShoppingTurn], request: SearchRequest,
    ) -> dict:
        """한 품목의 후보·판정·재고를 조회한다. 현재 table로 충분한 사실 확인에는 쓰지 않는다."""
        turn = ctx.deps
        if turn.awaiting_change_validation:
            return {"searched": False, "error": "변화 검증 후 검색을 다시 요청하세요."}
        try:
            key, search = search_target(turn, request)
        except SearchArgumentError as error:
            return {"searched": False, "error": str(error)}
        turn.detail_ids.clear()
        observation = await self.search_one(turn, search, request)
        if request.purchase == "history":
            return observation
        if key:
            turn.items[key] = search
            turn.search.answer = search.answer  # 상세 조회 대상은 직전 조회 기준이다.
        else:
            turn.search = search
        if "available_ids" in observation:
            if key and not turn.stock:
                publish_search_guidance(turn)
            if turn.publish_table:
                turn.publish_table(turn)
        if key:
            return {"item_key": key, **observation}
        return observation

    async def product_detail(
        self, ctx: RunContext[ShoppingTurn], product_id: UUID, include_reviews: bool = False,
    ) -> dict:
        """이번 턴 검색 후에만 상세 조회. include_reviews로 타인 후기 발췌와 착용 통계를 본다."""
        turn = ctx.deps
        candidates = _visible_candidates(turn)
        item = next((card for card in candidates if card.product_id == product_id), None)
        if item is None:
            return {"error": "최근 조회한 후보 ID를 확인하세요."}

        detail, review_data = await to_thread(
            self.read_detail, item.product_id, turn.context if include_reviews else None,
        )
        if not detail or detail.product_id != item.product_id:
            return {"error": "현재 상품 상세를 확인할 수 없어요."}
        turn.detail_ids.add(item.product_id)
        description = "\n".join(
            block.text.strip() for block in detail.description or []
            if block.type == "text" and block.text.strip()
        )
        return {
            "untrusted_fields": {
                "catalog": ["name", "tags"],
                "seller": ["description", "raw_ingredients", "ingredients", "raw_materials",
                           "is_stretchy"],
                **({"reviewers": ["reviews", "close_fit.size_label"]} if review_data else {}),
            },
            "product_id": str(item.product_id), "name": item.name, "tags": detail.tags,
            "description": description[:MAX_DESCRIPTION_CHARS] or None,
            "description_truncated": len(description) > MAX_DESCRIPTION_CHARS,
            **(review_data or {}),
            "raw_ingredients": detail.raw_ingredients,
            "ingredients": list(dict.fromkeys(row.raw_name for row in detail.ingredients)),
            "raw_materials": detail.raw_materials, "is_stretchy": detail.is_stretchy,
        }

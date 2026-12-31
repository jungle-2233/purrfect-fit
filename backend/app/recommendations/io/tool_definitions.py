"""모델에 공개하는 네 도구의 인자, 설명과 반환 형식."""

from asyncio import to_thread
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

from pydantic import Field
from pydantic_ai import RunContext

from app.products.schemas import ProductDetail
from app.recommendations.io.product_evidence import MAX_DESCRIPTION_CHARS, _product_facts
from app.recommendations.policies.pet_changes.reported import ReportedChange
from app.recommendations.policies.recommendation_selection.checks import _visible_candidates
from app.recommendations.policies.search_conditions.items import search_target
from app.recommendations.policies.search_conditions.scope import SearchRequest, TurnContext
from app.recommendations.turn_state import ItemSearch, ShoppingTurn


@dataclass(frozen=True)
class ShoppingTools:
    apply_changes: Callable[[ShoppingTurn, list[ReportedChange], str | None], dict]
    search_one: Callable[[ShoppingTurn, ItemSearch, SearchRequest], Awaitable[dict]]
    read_detail: Callable[[UUID, TurnContext | None], tuple[ProductDetail | None, dict | None]]

    def record_pet_changes(
        self, ctx: RunContext[ShoppingTurn], changes: list[ReportedChange],
        corrected_allergy: Annotated[str | None, Field(
            description="일반 추천에서 잘못 말한 기존 알레르기 원료명. 해제 승인이 아니다.",
            min_length=1, max_length=100,
        )] = None,
    ) -> dict:
        """새 변화 또는 기존 알레르기 정정을 전달한다. 상품 요청도 있으면 검색을 함께 보낸다."""
        return self.apply_changes(ctx.deps, changes, corrected_allergy)

    async def search_products(
        self, ctx: RunContext[ShoppingTurn], request: SearchRequest,
    ) -> dict:
        """상품 후보와 판정·재고가 필요할 때 호출한다. 현재 사용 상황을 묻는 턴에는 호출하지 않는다.

        search.scope의 조건을 그대로 이어가면 {}만 보낸다. 이전 상품명·상품군은 생략한다.
        종류·브랜드는 keywords로 검색한다. 원문을 복사할 필요 없이 카탈로그에 맞게 표현한다.
        품목 자체를 강조해도 conditions에는 별도로 요구한 기능·용도·예산 등만 넣는다.
        """
        turn = ctx.deps
        if turn.awaiting_change_validation:
            return {"searched": False, "error": "변화 검증 후 검색을 다시 요청하세요."}
        key, search = search_target(turn, request)
        turn.detail_ids.clear()
        observation = await self.search_one(turn, search, request)
        if key:
            turn.items[key] = search
            turn.search.answer = search.answer  # 상세·비교 도구의 번호는 직전 조회 기준이다.
            return {"item_key": key, **observation}
        return observation

    def compare_products(self, ctx: RunContext[ShoppingTurn], indices: list[int]) -> dict:
        """최근 조회의 recommended 다음 needs_check 순서로 0부터 센 후보 2~3개를 비교한다."""
        turn = ctx.deps
        candidates = _visible_candidates(turn)
        if not 2 <= len(indices) <= 3 or len(set(indices)) != len(indices) or any(
            not 0 <= index < len(candidates) for index in indices
        ):
            return {"error": "최근 조회한 서로 다른 후보 번호를 확인하세요."}

        return {"items": [_product_facts(candidates[index]) for index in indices]}

    async def product_detail(
        self, ctx: RunContext[ShoppingTurn], index: int, include_reviews: bool = False,
    ) -> dict:
        """최근 후보의 상세 조회. include_reviews로 후기 발췌와 유사 가슴둘레 착용 통계를 본다."""
        turn = ctx.deps
        candidates = _visible_candidates(turn)
        if not 0 <= index < len(candidates):
            return {"error": "최근 조회한 후보 번호를 확인하세요."}

        item = candidates[index]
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

"""모델에 공개하는 쇼핑 도구의 인자, 설명과 반환 형식."""

from asyncio import to_thread
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from uuid import UUID

from pydantic_ai import RunContext, ToolOutput

from app.products.schemas import ProductDetail
from app.recommendations.io.product_evidence import MAX_DESCRIPTION_CHARS, published_options
from app.recommendations.io.search_result import publish_search_guidance
from app.recommendations.io.structured_response import EvaluationAnswer, ShoppingAnswer
from app.recommendations.policies.recommendation_selection.checks import _visible_candidates
from app.recommendations.policies.requirement_evaluation import VerifiedMeasurement
from app.recommendations.policies.search_conditions.items import search_target
from app.recommendations.policies.search_conditions.scope import (
    EvaluationRequest,
    FeatureCheck,
    SearchArgumentError,
    SearchRequest,
    TurnContext,
)
from app.recommendations.turn_state import ItemSearch, ShoppingTurn


@dataclass(frozen=True)
class ShoppingTools:
    output_type = ShoppingAnswer
    search_one: Callable[[ShoppingTurn, ItemSearch, SearchRequest], Awaitable[dict]]
    read_detail: Callable[[UUID, TurnContext | None], tuple[ProductDetail | None, dict | None]]

    async def search_products(
        self, ctx: RunContext[ShoppingTurn], request: SearchRequest,
    ) -> dict:
        """한 품목의 후보·판정·재고를 조회한다. 현재 table로 충분한 사실 확인에는 쓰지 않는다."""
        turn = ctx.deps
        if not turn.can_search:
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
        # 같은 응답의 선행 도구가 실행된 뒤에야 조회 가능 여부가 확정된다.
        if not turn.can_search:
            return {"error": "변화 검증 후 상세 조회를 다시 요청하세요."}

        candidates = _visible_candidates(turn)
        item = next((card for card in candidates if card.product_id == product_id), None)
        if item is None:
            return {"error": "최근 조회한 후보 ID를 확인하세요."}

        search = turn.last_search
        detail, review_data = await to_thread(
            self.read_detail, item.product_id, turn.context if include_reviews else None,
        )
        evaluation = search.evaluation
        published = evaluation and product_id in evaluation.published
        if not detail or detail.product_id != item.product_id:
            if published:
                evaluation.replace_detail(product_id, None, {})
                search.revoke_product(product_id)
                turn.republish_table_preview()
            return {"error": "현재 상품 상세를 확인할 수 없어요."}
        description = "\n".join(
            block.text.strip() for block in detail.description or []
            if block.type == "text" and block.text.strip()
        )
        facts = {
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
        if published:
            if not evaluation.replace_detail(product_id, detail, facts.copy()):
                search.revoke_product(product_id)
                turn.republish_table_preview()
                return {"error": "상품 정보가 달라졌어요. 다시 검색하세요."}
            facts.update(published_options(evaluation.published[product_id]))
        turn.detail_ids.add(item.product_id)
        return facts


@dataclass(frozen=True)
class EvaluationTools(ShoppingTools):
    output_type = ToolOutput(EvaluationAnswer, name="final_result")
    verified_measurements: tuple[VerifiedMeasurement, ...] = ()
    read_aliases: Callable[[], dict[str, str]] = field(kw_only=True)

    async def check_product_tags(
        self, ctx: RunContext[ShoppingTurn], keys: list[str], item_key: str | None = None,
    ) -> dict:
        """한 품목의 최신 후보에서 product_tag 조건 키들에 해당하는 등록 태그를 확인한다."""
        return await self._check_features(ctx.deps, item_key, FeatureCheck.TAGS, keys)

    async def check_ingredients(
        self, ctx: RunContext[ShoppingTurn], keys: list[str], item_key: str | None = None,
    ) -> dict:
        """한 품목의 최신 먹거리 후보에서 ingredient 조건 키들의 원료 포함 여부를 확인한다."""
        return await self._check_features(ctx.deps, item_key, FeatureCheck.INGREDIENTS, keys)

    async def _check_features(
        self, turn: ShoppingTurn, item_key: str | None,
        check: FeatureCheck, keys: list[str],
    ) -> dict:
        if not turn.can_search:
            return {"error": "변화 검증 후 상품을 다시 조회하세요."}
        item = turn.items.get(item_key) if item_key is not None else (
            None if turn.items else turn.search
        )
        if not item or not item.evaluation:
            return {"error": "이번 조회에서 받은 품목 키를 확인하세요."}
        return await item.evaluation.check_features(
            check.subject, keys, lambda: to_thread(self.read_aliases),
        )

    async def search_products(
        self, ctx: RunContext[ShoppingTurn], request: EvaluationRequest,
    ) -> dict:
        """한 품목을 검색하고 함께 선택한 검사 결과까지 반환한다."""
        result = await super().search_products(ctx, request)
        if "criteria" not in result:
            return result
        item = ctx.deps.items[result["item_key"]] if "item_key" in result else ctx.deps.search
        evaluation = item.evaluation
        if not evaluation:
            return {"error": "현재 품목의 구매 조건을 확인할 수 없어요."}
        evaluation.verified_measurements = self.verified_measurements
        checks = await evaluation.run_planned_checks(lambda: to_thread(self.read_aliases))
        if "error" in checks:
            return checks
        return {**result, **checks}

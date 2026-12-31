"""모델 응답의 표시 형식과 최종 추천 범위. 조회·저장·모델 재시도는 호출자가 맡는다."""

from collections.abc import Sequence
from contextlib import suppress
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from app.recommendations.schemas import EvaluatedProductView, RecommendationResultView
from app.recommendations.search_scope import RequestedCondition

MAX_TURN_TOOLS = 4
MAX_ITEM_PICKS = 3
# 화면(replyText.ts)이 항목으로 그리는 줄: "비교 | 상품명 | 내용", "제외 | 상품명 | 이유"
_LINE_LABELS = {"compare": "비교", "passed": "제외"}


def _read_item_cells(line: str) -> tuple[str, str, str] | None:
    label, _, remainder = line.partition("|")
    name, separator, note = remainder.partition("|")
    label, name, note = label.strip(), " ".join(name.split()), " ".join(note.split())
    if separator and label in _LINE_LABELS.values() and note:
        return label, name, note
    return None


class ReplyItem(BaseModel):
    kind: Literal["compare", "passed"] = Field(
        description="compare는 비교하거나 함께 추천한 상품, passed는 조회했지만 고르지 않은 상품.",
    )
    name: str = Field(description="조회 결과에 있는 상품명 그대로")
    note: str = Field(description="차이나 이유 한 문장")

    def cells(self) -> tuple[str, str, str]:
        name = " ".join(self.name.replace("|", " ").split())
        return _LINE_LABELS[self.kind], name, " ".join(self.note.split())


class ItemPicks(BaseModel):
    model_config = ConfigDict(extra="forbid")
    item_key: str = Field(description="이번 search_products가 돌려준 item_key.")
    product_ids: list[UUID] = Field(
        min_length=1, max_length=MAX_ITEM_PICKS,
        description="이 품목 자체에 맞는 상품만 이 품목의 available_ids에서 고른다.",
    )


class ShoppingAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["ask", "reply", "results"]
    panel_target: str | None = Field(
        default=None,
        description="전체 예산·여러 품목 비교·선택 목록은 '전체', 특정 상품 상세는 table의 name, "
        "검색 없이 특정 품목을 다루면 table의 item. 일반 검색·잡담은 생략.",
    )

    @field_validator("panel_target", mode="before")
    @classmethod
    def ignore_invalid_panel_target(cls, value: object) -> str | None:
        # 화면 이동만을 위해 모델에 재시도하지 않는다.
        return value.strip() if isinstance(value, str) else None

    safety: Literal["urgent", "medical"] | None = Field(
        default=None,
        description="응급 신호는 urgent, 진단·치료·투약 요청은 medical. 건강 배경만 있으면 null.",
    )
    headline: str = Field(
        default="",
        description="가장 중요한 한 문장. ask는 질문, 그 외에는 결론. 화면에서 굵게 보인다.",
    )
    reply: str = Field(
        default="", max_length=500,
        description="headline을 뒷받침하는 설명 최대 두 문장. 반복하지 않는다.",
    )
    items: list[ReplyItem] = Field(
        default_factory=list, description="상품마다 나눠 말할 내용. 없으면 빈 목록.",
    )
    quick_replies: list[str] = Field(default_factory=list)
    product_ids: list[UUID] = Field(
        default_factory=list, max_length=MAX_TURN_TOOLS * MAX_ITEM_PICKS,
        description="한 품목만 조회했을 때 최대 3개. 여러 품목이면 비우고 item_picks를 쓴다.",
    )
    item_picks: list[ItemPicks] = Field(
        default_factory=list, max_length=MAX_TURN_TOOLS,
        description="여러 품목을 조회했을 때 상품 추천을 품목별로 지정한다. 품목당 한 항목.",
    )
    check_ids: list[UUID] = Field(
        default_factory=list, max_length=MAX_TURN_TOOLS * MAX_ITEM_PICKS,
        description="최신 needs_check 중 요청한 종류와 일치해 직접 확인할 상품 ID. 추천과 별개.",
    )
    conditions: list[RequestedCondition] = Field(default_factory=list)
    stock_action: Literal["view", "reoffer", "accept", "decline"] | None = None
    measurement_target: Literal["chest_cm"] | None = Field(
        default=None, description="가슴둘레 실측을 직접 요청할 때만 chest_cm. 그 외에는 null.",
    )
    corrected_allergy_quote: str | None = Field(
        default=None, description="알레르기 정정 시 이번 원문에서 잘못 말했던 이전 원료명만 "
        "인용. 새 원료는 record_pet_changes로 전달한다. 추가·모호한 정정은 null.",
    )

    def message(self, *, notices: Sequence[str] = (), question: str = "") -> str:
        """정해진 표시 형식으로 합쳐 화면과 대화 이력에 같은 답을 남긴다."""
        headline = " ".join(self.headline.split())
        if headline == question:
            headline = ""
        items = dict.fromkeys(
            item.cells() for item in self.items if item.name.strip() and item.note.strip()
        )
        body: list[str] = []
        body_items: set[tuple[str, str, str]] = set()
        for raw_line in self.reply.splitlines():
            line = raw_line.strip()
            if not line or line in (headline, question):
                continue
            if cells := _read_item_cells(line):
                # 상품 줄로 보이더라도 본문에서 온 근거는 접지 않는다.
                body_items.add(cells)
                label, name, note = cells
                line = f"{label}: {name} — {note}" if name else f"{label}: {note}"
            body.append(line)

        # 한 상품의 설명은 이름과 함께 본문에 둔다. 다른 상품끼리만 항목으로 비교한다.
        comparison_names = {
            name for label, name, _ in items.keys() | body_items
            if label == _LINE_LABELS["compare"] and name
        }
        item_lines: list[str] = []
        for cells in items:
            if cells in body_items:
                continue
            label, name, note = cells
            if label == _LINE_LABELS["compare"] and len(comparison_names) == 1:
                body.append(f"{name}: {note}")
            else:
                item_lines.append(" | ".join((label, name, note)))

        parts = [*body, headline] if headline.endswith("?") else [headline, *body]
        return "\n".join(dict.fromkeys(filter(None, [*parts, *notices, question, *item_lines])))

    def is_unconditional_acceptance(self) -> bool:
        """추가 조건이나 질문이 섞인 답으로 이전 제안을 실행하지 않는다."""
        return (
            self.action == "reply" and self.stock_action == "accept"
            and not self.safety and not self.conditions
            and not self.product_ids and not self.item_picks and not self.check_ids
            and self.corrected_allergy_quote is None and self.measurement_target is None
        )

    @field_validator("items", mode="before")
    @classmethod
    def drop_invalid_items(cls, value: object) -> list[ReplyItem]:
        # 항목만 잘못된 경우에는 답변 전체를 재생성하지 않는다.
        items = []
        for item in value if isinstance(value, list) else []:
            with suppress(ValidationError):
                items.append(ReplyItem.model_validate(item))
        return items

    @field_validator("quick_replies", mode="before")
    @classmethod
    def validate_quick_replies(cls, value: object) -> list[str]:
        # 선택지만 잘못된 경우에는 질문 전체를 재생성하지 않는다.
        if not isinstance(value, list) or len(value) > 4:
            return []

        replies: list[str] = []
        for item in value:
            if not isinstance(item, str):
                return []
            text = item.strip()
            if not text or len(text) > 25 or text in replies or not text.isprintable():
                return []
            replies.append(text)
        return replies


class InvalidProductSelection(ValueError):
    """모델이 현재 추천 범위에서 다시 선택해야 한다."""


def recommendation_candidates(result: RecommendationResultView) -> list[EvaluatedProductView]:
    # 상위 세 후보의 치수 판정이 한쪽에 몰리면 비교할 다른 판정 한 건도 공개한다.
    candidates = result.recommended[:3]
    if len(result.recommended) <= 3:
        return candidates

    missing = {"fit", "ambiguous"} - {item.size.status for item in candidates}
    if len(missing) == 1:
        for item in result.recommended[3:]:
            if item.size.status in missing:
                candidates.append(item)
                break
    # 첫 세 후보와 치수 비교 대상의 번호를 유지하고, 추가 후보는 간략 정보만 공개한다.
    for item in result.recommended[3:8]:
        if item not in candidates and len(candidates) < 8:
            candidates.append(item)
    return candidates


def update_candidates(
    allowed: dict[UUID, EvaluatedProductView], result: RecommendationResultView,
) -> None:
    """이번 턴에서 공개한 후보만 유지하고, 재판정된 상품은 최신 결과를 따른다."""
    for item in result.needs_check + result.excluded:
        allowed.pop(item.product_id, None)
    for item in result.recommended:
        if item.product_id in allowed:
            allowed[item.product_id] = item
    allowed.update((item.product_id, item) for item in recommendation_candidates(result))


def resolve_recommendations(
    allowed: dict[UUID, EvaluatedProductView], product_ids: list[UUID], *, has_explanation: bool,
) -> list[EvaluatedProductView]:
    """현재 공개한 후보에서만 모델의 순서대로 서버 상품을 돌려준다."""
    if allowed and not product_ids and not has_explanation:
        raise InvalidProductSelection("추천할 상품을 선택하거나 추천을 보류한 이유를 설명하세요.")

    selected = set(product_ids)
    if len(selected) != len(product_ids) or not selected <= allowed.keys():
        raise InvalidProductSelection("이번 턴의 최신 available_ids에서 중복 없이 선택하세요.")

    return [allowed[key] for key in product_ids]


def resolve_item_recommendations(
    candidates_by_item: dict[str, dict[UUID, EvaluatedProductView]], output: ShoppingAnswer,
) -> dict[str, list[EvaluatedProductView]]:
    """품목의 최신 후보를 검증한다. 평면 응답은 귀속이 유일할 때만 허용한다."""
    selected: dict[str, list[UUID]] = {}
    if output.item_picks:
        if output.product_ids:
            raise InvalidProductSelection("item_picks를 쓰면 product_ids는 비우세요.")
        for pick in output.item_picks:
            if pick.item_key not in candidates_by_item or pick.item_key in selected:
                raise InvalidProductSelection("이번 조회의 item_key를 중복 없이 사용하세요.")
            selected[pick.item_key] = pick.product_ids
    elif output.product_ids:
        if len(set(output.product_ids)) != len(output.product_ids):
            raise InvalidProductSelection("product_ids는 중복 없이 선택하세요.")
        for pid in output.product_ids:
            keys = [key for key, candidates in candidates_by_item.items() if pid in candidates]
            if not keys:
                raise InvalidProductSelection("이번 턴의 최신 available_ids에서만 선택하세요.")
            if len(keys) > 1:
                raise InvalidProductSelection(
                    "여러 품목에 나온 상품은 item_picks로 품목을 지정하세요."
                )
            selected.setdefault(keys[0], []).append(pid)
    elif any(candidates_by_item.values()) and not output.message():
        raise InvalidProductSelection("추천할 상품을 선택하거나 추천을 보류한 이유를 설명하세요.")

    cards_by_item = {}
    for key, ids in selected.items():
        if len(ids) > MAX_ITEM_PICKS:
            raise InvalidProductSelection("한 품목에서 최대 3개만 고르세요.")
        cards_by_item[key] = resolve_recommendations(
            candidates_by_item[key], ids, has_explanation=True,
        )
    return cards_by_item

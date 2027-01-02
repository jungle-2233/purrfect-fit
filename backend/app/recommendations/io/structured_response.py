"""모델 응답의 구조와 필드 형식. 조회·저장·모델 재시도는 호출자가 맡는다."""

from collections.abc import Sequence
from contextlib import suppress
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, PrivateAttr, ValidationError, field_validator
from pydantic.json_schema import SkipJsonSchema

from app.pet_changes.schemas import Measurement
from app.recommendations.policies.search_conditions.scope import (
    MeasurementCriterion,
    RequestedCondition,
)

MAX_TURN_TOOLS = 4
MAX_VISIBLE_RECOMMENDATIONS = 8
MAX_ITEM_PICKS = 3
MAX_QUICK_REPLIES = 4
MAX_QUICK_REPLY_LENGTH = 25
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
        description="compare는 둘 이상의 대안 중 선택에 필요한 차이, "
        "passed는 선택하지 않은 상품(needs_check 제외).",
    )
    name: str = Field(description="조회 결과에 있는 상품명 그대로")
    note: str = Field(description="차이나 이유 한 문장")

    def cells(self) -> tuple[str, str, str]:
        name = " ".join(self.name.replace("|", " ").split())
        return _LINE_LABELS[self.kind], name, " ".join(self.note.split())


_PICK_IDS = (
    "이번 턴 검색한 품목은 최신 available_ids, 표에서 바로 고르면 table의 available_id를 "
    "추천 순서대로 중복 없이 담는다."
)


class ItemPicks(BaseModel):
    model_config = ConfigDict(extra="forbid")
    item_key: str = Field(description="이번 search_products 또는 현재 table의 item_key.")
    product_ids: list[UUID] = Field(
        min_length=1, max_length=MAX_ITEM_PICKS,
        description=_PICK_IDS,
    )


class CriterionEvidence(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str = Field(min_length=1, max_length=40, description="최초 요청의 조건 키")
    fields: list[str] = Field(default_factory=list, max_length=8, description="공개된 자료의 필드")
    measurement: MeasurementCriterion | None = Field(
        default=None, description="수치 비교는 최초 수용한 조건과 같은 기준을 제출한다.",
    )


class PurchaseProposal(BaseModel):
    model_config = ConfigDict(extra="forbid")
    item_key: str | None = Field(default=None, description="다품목은 검색 결과의 item_key")
    product_id: UUID
    option_id: UUID | None = None
    revision: UUID = Field(description="이 상품의 가장 최근 공개 근거 버전")
    decision: Literal["recommend", "insufficient", "unmet"]
    evidence: list[CriterionEvidence] = Field(default_factory=list, max_length=12)


class ShoppingAnswer(BaseModel):
    """최종 답변. 추가 조회나 변화 기록이 필요 없으면 첫 응답에 바로 선택한다."""

    model_config = ConfigDict(extra="forbid")
    # 서버의 기존 조립 분기와 이전 모델 출력 재생에만 사용한다.
    action: SkipJsonSchema[Literal["ask", "reply", "results"] | None] = None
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
        description="결론 한 문장. 구매를 권하면 무엇을 고를지 직접 말한다. 질문만 하면 비운다.",
    )
    reply: str = Field(
        default="", max_length=500,
        description="headline을 뒷받침하는 설명 최대 두 문장. 반복하지 않는다.",
    )
    items: list[ReplyItem] = Field(
        default_factory=list,
        description="본문에 없는 상품별 비교나 제외 이유. 단순 추천이나 용도 안내만 하면 [].",
    )
    follow_up_question: str = Field(
        default="",
        description="답변이나 상품 추천과 함께 물을 후속 질문 한 문장. "
        "없거나 실측만 요청하면 비운다.",
    )
    quick_replies: list[str] = Field(default_factory=list)
    product_ids: list[UUID] = Field(
        default_factory=list, max_length=MAX_TURN_TOOLS * MAX_ITEM_PICKS,
        description=(
            f"한 품목만 조회하고 구매를 권할 때 최대 {MAX_ITEM_PICKS}개. {_PICK_IDS} "
            "여러 품목이거나 권할 상품이 없으면 []."
        ),
    )
    item_picks: list[ItemPicks] = Field(
        default_factory=list, max_length=MAX_TURN_TOOLS,
        description=(
            "여러 품목을 조회하면 구매를 권한 품목당 한 항목. available_ids가 빈 품목은 생략한다. "
            "단일 품목이거나 권할 상품이 없으면 []."
        ),
    )
    check_ids: list[UUID] = Field(
        default_factory=list, max_length=MAX_TURN_TOOLS * MAX_ITEM_PICKS,
        description="한 품목의 최신 needs_check에만 있는 직접 확인 상품 ID. "
        "서버가 이미 표시하는 awaiting_measurement 후보는 고를 필요가 없다.",
    )
    conditions: list[RequestedCondition] = Field(default_factory=list)
    stock_action: Literal["view", "reoffer", "accept", "decline"] | None = None
    measurement_target: Measurement | None = Field(
        default=None,
        description="지금 요청할 실측 항목 하나. 요청하지 않으면 null.",
    )
    _legacy_ask_headline: bool = PrivateAttr(default=False)

    def model_post_init(self, context: object) -> None:
        # 서버가 나중에 추론한 ask는 모델이 예전 형식으로 보낸 ask와 다르다.
        self._legacy_ask_headline = self.action == "ask" and not self.follow_up_question.strip()

    def has_legacy_ask_headline(self) -> bool:
        return self._legacy_ask_headline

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
        return "\n".join(dict.fromkeys(filter(None, [
            *parts, *notices, question, self.follow_up_question.strip(), *item_lines,
        ])))

    def has_follow_up_question(self) -> bool:
        return bool(self.follow_up_question.strip()) or self.action == "ask"

    def is_unconditional_acceptance(self) -> bool:
        """추가 조건이나 질문이 섞인 답으로 이전 제안을 실행하지 않는다."""
        return (
            self.action == "reply" and self.stock_action == "accept"
            and not self.safety and not self.conditions
            and not self.product_ids and not self.item_picks and not self.check_ids
            and not self.has_follow_up_question() and self.measurement_target is None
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
        if not isinstance(value, list) or len(value) > MAX_QUICK_REPLIES:
            return []

        replies: list[str] = []
        for item in value:
            if not isinstance(item, str):
                return []
            text = item.strip()
            if (not text or len(text) > MAX_QUICK_REPLY_LENGTH
                    or text in replies or not text.isprintable()):
                return []
            replies.append(text)
        return replies


class EvaluationAnswer(ShoppingAnswer):
    proposals: list[PurchaseProposal] = Field(
        default_factory=list, max_length=MAX_TURN_TOOLS * MAX_VISIBLE_RECOMMENDATIONS,
        description="추가 검토가 필요한 상품별 구매 제안 또는 근거 부족·불충족 보고.",
    )

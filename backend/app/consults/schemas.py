from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import StringConstraints

from app.core.schemas import ApiModel

Topic = Literal["vomiting", "diarrhea", "skin", "food", "vaccination"]
# 바로 병원에 가야 하는 까닭. 뜻은 answers.py의 DANGER_REASONS에 있다
Danger = Literal[
    "breathing", "collapse", "seizure", "color", "bleeding", "belly", "urine",
    "injury", "swelling", "temperature", "stuck", "swallowed", "other",
]  # fmt: skip
# sent 보냄, taken 수의사가 맡음, answered 답변 도착, asked 추가 질문, done 끝
Status = Literal["sent", "taken", "answered", "asked", "done"]


def _text(max_length: int) -> StringConstraints:
    # PostgreSQL은 NUL 문자를 저장하지 못한다
    return StringConstraints(
        strip_whitespace=True, min_length=1, max_length=max_length, pattern=r"^[^\x00]*$"
    )


class ConsultCreate(ApiModel):
    consult_id: UUID  # 화면이 만든다. 같은 번호로 다시 보내면 새 상담이 생기지 않는다
    pet_id: UUID
    topic: Topic | None = None
    question: Annotated[str, _text(1000)]


class FollowUpCreate(ApiModel):
    question: Annotated[str, _text(300)]


class AnswerCreate(ApiModel):
    answer: Annotated[str, _text(2000)]


class RegularVetUpdate(ApiModel):
    place_id: UUID


class HospitalCreate(ApiModel):
    """병원 입점. 면허번호는 저장만 하고 어디에도 보내지 않는다."""

    name: Annotated[str, _text(50)]
    vet_name: Annotated[str, _text(30)]
    license_number: Annotated[str, _text(30)]


class VetRead(ApiModel):
    """상담에 답할 수 있는 병원."""

    place_id: UUID
    name: str
    phone: str | None
    is_regular: bool


class SourceRead(ApiModel):
    source_id: UUID
    title: str
    publisher: str
    url: str
    summary: str


class PetSnapshot(ApiModel):
    """물을 때의 강아지 정보. 모르는 값은 null이다."""

    name: str
    breed: str | None
    birth_date: date | None
    is_birth_date_estimated: bool
    weight_kg: float | None
    allergy_status: Literal["unknown", "none", "has"]
    allergies: list[str]


class ConsultBase(ApiModel):
    consult_id: UUID
    pet: PetSnapshot
    topic: Topic | None
    question: str
    ai_answer: str
    ai_sources: list[SourceRead]  # 비어 있으면 근거를 찾지 못한 답이다
    status: Status | None  # 수의사에게 보내지 않았으면 null
    sent_at: datetime | None
    vet_name: str | None
    vet_answer: str | None
    answered_at: datetime | None
    follow_up: str | None
    follow_up_vet_name: str | None  # 첫 답변과 다른 수의사일 수 있다
    follow_up_answer: str | None


class ConsultRead(ConsultBase):
    """보호자가 보는 내 상담. 답변 초안과 면허번호는 보내지 않는다."""

    is_urgent: bool  # 참이면 병원 안내를 먼저 보여 준다. 수의사에게 보낼 수 없다
    regular_vet_name: str | None  # 보낼 때의 단골 병원
    is_open_to_all: bool  # 다른 수의사도 맡을 수 있다
    can_delete: bool
    follow_up_until: datetime | None  # 추가 질문을 할 수 있는 마지막 시각


class VetConsultRead(ConsultBase):
    """수의사가 보는 상담. 보호자의 이름, 이메일, 회원 번호는 보내지 않는다."""

    summary: str | None
    answer_draft: str | None  # 맡은 병원에만 보낸다
    is_mine: bool  # 지금 우리 병원이 맡고 있다
    answer_by: datetime | None  # 우리 병원이 답할 기한. 답할 것이 없으면 null
    is_from_regular: bool  # 우리 병원을 단골로 둔 보호자의 상담

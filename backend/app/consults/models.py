from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Timestamps

# 구토, 설사, 피부, 금지 음식, 예방접종
_TOPIC_CHECK = "topic IN ('vomiting', 'diarrhea', 'skin', 'food', 'vaccination')"


class VetLicense(Timestamps, Base):
    """병원 하나의 수의사 자격. 이름이나 면허번호를 고치면 verified_at을 비워 다시 확인받는다."""

    __tablename__ = "vet_licenses"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    place_id: Mapped[UUID] = mapped_column(ForeignKey("places.id"), unique=True)
    vet_name: Mapped[str]
    license_number: Mapped[str] = mapped_column(unique=True)  # 보호자에게는 보내지 않는다
    verified_at: Mapped[datetime | None]  # 팀이 확인한 시각. null이면 답변할 수 없다


class RegularVet(Timestamps, Base):
    """보호자 한 명의 단골 병원. 답변할 수 있는 병원인지는 저장할 때 코드로 검사한다."""

    __tablename__ = "regular_vets"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    place_id: Mapped[UUID] = mapped_column(ForeignKey("places.id"), index=True)


class Consult(Timestamps, Base):
    """상담 하나. 상태는 저장하지 않고 시각으로 계산한다. 방법은 docs/consult-db-proposal.md에 있다.

    id는 화면이 만들어, 다시 보내도 상담이 한 번만 저장된다.
    """

    __tablename__ = "consults"
    __table_args__ = (
        CheckConstraint(_TOPIC_CHECK, name="topic"),
        CheckConstraint("char_length(question) <= 1000", name="question"),
        CheckConstraint("char_length(vet_answer) <= 2000", name="vet_answer"),
        CheckConstraint("char_length(follow_up) <= 300", name="follow_up"),
        CheckConstraint("char_length(follow_up_answer) <= 2000", name="follow_up_answer"),
        # 짝인 칸은 함께 채우고, 보냄 → 맡음 → 답변 → 추가 질문 → 추가 답변 순서를 지킨다
        CheckConstraint("num_nulls(sent_at, open_at) IN (0, 2)", name="sent"),
        CheckConstraint(
            "num_nulls(claimed_place_id, claimed_at) IN (0, 2) "
            "AND (claimed_at IS NULL OR sent_at IS NOT NULL)",
            name="claimed",
        ),
        CheckConstraint(
            "num_nulls(answered_place_id, vet_name, vet_answer, answered_at) IN (0, 4) "
            "AND (answered_at IS NULL OR claimed_at IS NOT NULL)",
            name="answered",
        ),
        CheckConstraint(
            "num_nulls(follow_up, follow_up_at) IN (0, 2) "
            "AND (follow_up_at IS NULL OR answered_at IS NOT NULL)",
            name="followed_up",
        ),
        CheckConstraint(
            "num_nulls(follow_up_vet_name, follow_up_answer, follow_up_answered_at) IN (0, 3) "
            "AND (follow_up_answered_at IS NULL OR follow_up_at IS NOT NULL)",
            name="follow_up_answered",
        ),
        # 수의사에게 보내지 않은 상담은 회원마다 1개만 남긴다
        Index(
            "uq_consults_unsent", "user_id", unique=True, postgresql_where=text("sent_at IS NULL")
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    # 강아지를 지워도 상담은 남긴다
    pet_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("pets.id", ondelete="SET NULL"), index=True
    )
    # 물을 때의 강아지 정보. 예: {"name": "콩이", "breed": "maltese", "birthDate": "2023-05-01",
    # "isBirthDateEstimated": false, "weightKg": 4.5, "allergyStatus": "has", "allergies": ["닭"]}
    pet_snapshot: Mapped[dict[str, Any]] = mapped_column(JSONB(none_as_null=True))
    topic: Mapped[str | None]  # 해당하는 주제가 없으면 null
    question: Mapped[str]
    is_urgent: Mapped[bool]  # 병원 안내를 먼저 보여 준 상담. 수의사에게 보내지 않는다
    ai_answer: Mapped[str]
    # 답변에 쓴 자료. 비어 있으면 근거를 찾지 못한 답이다.
    # 예: [{"sourceId": "...", "title": "자료 이름", "url": "https://..."}]
    ai_sources: Mapped[list[dict[str, str]]] = mapped_column(JSONB(none_as_null=True), default=list)

    summary: Mapped[str | None]  # AI가 만들지 못하면 null
    answer_draft: Mapped[str | None]  # AI가 쓴 초안. 수의사에게만 보낸다
    sent_at: Mapped[datetime | None]  # null이면 AI에게만 물은 상담이다
    regular_place_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("places.id"), index=True
    )  # 보낼 때의 단골 병원
    # 공용 목록에 올라가는 시각. 단골에게 보내면 5시간 뒤, 단골이 없으면 보낸 시각이다
    open_at: Mapped[datetime | None] = mapped_column(index=True)
    # 지금 맡은 병원. 추가 질문에 답이 없어 다른 병원이 맡으면 그 병원으로 바뀐다
    claimed_place_id: Mapped[UUID | None] = mapped_column(ForeignKey("places.id"), index=True)
    claimed_at: Mapped[datetime | None]  # 5시간 안에 답이 없으면 다른 병원도 맡을 수 있다

    # 첫 답변을 한 병원
    answered_place_id: Mapped[UUID | None] = mapped_column(ForeignKey("places.id"), index=True)
    vet_name: Mapped[str | None]  # 답변할 때의 이름
    vet_answer: Mapped[str | None]
    answered_at: Mapped[datetime | None]
    follow_up: Mapped[str | None]
    follow_up_at: Mapped[datetime | None]
    follow_up_vet_name: Mapped[str | None]  # 추가 질문은 다른 수의사가 답할 수 있다
    follow_up_answer: Mapped[str | None]
    follow_up_answered_at: Mapped[datetime | None]


class ConsultSource(Timestamps, Base):
    """AI가 답할 때 쓰는 근거 자료 하나. 내용을 고치면 검토 칸을 비워 다시 검토받는다."""

    __tablename__ = "consult_sources"
    __table_args__ = (
        UniqueConstraint("topic", "url"),
        CheckConstraint(_TOPIC_CHECK, name="topic"),
        CheckConstraint("kind IN ('official', 'supplement')", name="kind"),
        CheckConstraint("num_nulls(reviewed_by, reviewed_at) IN (0, 2)", name="reviewed"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    topic: Mapped[str]
    kind: Mapped[str]  # official 기관 자료, supplement 보충 자료. 보충 자료만으로는 답하지 않는다
    title: Mapped[str]
    publisher: Mapped[str]
    url: Mapped[str]
    summary: Mapped[str]  # 새로 쓴 요약. 원문은 복사하지 않는다
    reviewed_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    reviewed_at: Mapped[datetime | None]  # null이면 AI에 주지 않는다
    is_active: Mapped[bool] = mapped_column(default=True, server_default="true")

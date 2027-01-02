"""보호자가 묻고, 수의사에게 보내고, 추가 질문을 한다."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.consults import sources, vets
from app.consults.answers import TOPIC_ANSWERS, UNKNOWN_ANSWER, urgent_answer
from app.consults.models import Consult, VetLicense
from app.consults.reading import Reading
from app.consults.schemas import ConsultCreate, ConsultRead, PetSnapshot
from app.consults.status import FOLLOW_UP_WITHIN, HOLD, status_of
from app.notifications.service import create_notification
from app.pets import service as pets_service
from app.places.models import Place
from app.users.models import User


def find_saved(db: Session, user_id: UUID, data: ConsultCreate) -> Consult | None:
    """같은 번호로 다시 보낸 질문이면 저장된 상담을 돌려준다."""
    saved = db.get(Consult, data.consult_id)
    if saved and (saved.user_id != user_id or saved.question != data.question):
        raise HTTPException(409, "이미 쓴 상담 번호입니다.")
    return saved


def needs_reading(db: Session, user_id: UUID, data: ConsultCreate) -> bool:
    """LLM을 부르기 전에 내 강아지인지, 이미 답한 질문인지 확인한다."""
    pets_service.get_pet(db, user_id, data.pet_id)
    return find_saved(db, user_id, data) is None


def ask(db: Session, user_id: UUID, data: ConsultCreate, reading: Reading | None) -> ConsultRead:
    """검토한 자료로 답한다. 수의사에게 보내지 않은 상담은 마지막 1개만 남긴다."""
    pet = pets_service.get_pet(db, user_id, data.pet_id)
    # 동시에 물어도 보내지 않은 상담이 둘 생기지 않게 회원 줄을 잠근다
    db.execute(select(User.id).where(User.id == user_id).with_for_update())
    saved = find_saved(db, user_id, data)
    if saved is not None:
        return _read(db, [saved])[0]
    if reading is None:  # 확인한 뒤 그 상담이 지워졌다. 위험한지 읽지 않은 채 답하지 않는다
        raise HTTPException(409, "지워진 상담입니다. 다시 물어봐 주세요.")

    by_topic = {}
    if not reading.dangers:
        by_topic = {topic: sources.find_usable(db, topic) for topic in reading.topics}
    lines = [TOPIC_ANSWERS[topic] for topic, found in by_topic.items() if found]
    answer = "\n".join(lines) or UNKNOWN_ANSWER
    if reading.dangers:
        answer = urgent_answer(reading.dangers)
    snapshot = PetSnapshot(
        allergies=[item.name for item in pet.allergies],
        **pet.model_dump(include=PetSnapshot.model_fields.keys() - {"allergies"}),
    )
    db.execute(delete(Consult).where(Consult.user_id == user_id, Consult.sent_at.is_(None)))
    row = Consult(
        id=data.consult_id,
        user_id=user_id,
        pet_id=pet.pet_id,
        pet_snapshot=snapshot.model_dump(mode="json", by_alias=True),
        topic=reading.topics[0] if reading.topics else None,
        question=data.question,
        is_urgent=bool(reading.dangers),
        ai_answer=answer,
        ai_sources=[
            one.model_dump(mode="json", by_alias=True)
            for found in by_topic.values()
            for one in found
        ],
    )
    db.add(row)
    db.flush()
    return _save(db, row)


def list_sent(db: Session, user_id: UUID) -> list[ConsultRead]:
    rows = db.scalars(
        select(Consult)
        .where(Consult.user_id == user_id, Consult.sent_at.is_not(None))
        .order_by(Consult.sent_at.desc(), Consult.id)
    )
    return _read(db, list(rows))


def send(db: Session, user_id: UUID, consult_id: UUID) -> ConsultRead:
    """단골이 있으면 단골에게 먼저, 없으면 바로 모든 수의사에게 보낸다."""
    row = _lock(db, user_id, consult_id)
    if row.is_urgent:
        raise HTTPException(
            409, "위험할 수 있어 바로 병원에 가야 합니다. 상담으로 보낼 수 없습니다."
        )
    if row.sent_at is None:  # 다시 보낸 요청이면 그대로 돌려준다
        regular = vets.find_regular(db, user_id)
        row.sent_at = row.open_at = datetime.now(UTC)
        if regular is not None:
            row.regular_place_id = regular.id
            row.open_at += HOLD
            create_notification(
                db,
                user_id=regular.user_id,
                event_key=f"consult_sent:{row.id}",
                type="consult_sent",
                message="단골 보호자가 상담을 보냈어요.",
                link=vets.CONSULT_LINK.format(row.id),
            )
    return _save(db, row)


def open_to_all(db: Session, user_id: UUID, consult_id: UUID) -> ConsultRead:
    """단골의 답을 기다리는 상담을 다른 수의사도 바로 맡을 수 있게 한다."""
    row = _lock(db, user_id, consult_id)
    if row.sent_at is None:
        raise HTTPException(409, "수의사에게 보낸 상담이 아닙니다.")
    row.open_at = min(row.open_at, datetime.now(UTC))
    return _save(db, row)


def follow_up(db: Session, user_id: UUID, consult_id: UUID, question: str) -> ConsultRead:
    row = _lock(db, user_id, consult_id)
    now = datetime.now(UTC)
    if row.follow_up != question:  # 같은 질문이 다시 오면 그대로 돌려준다
        if status_of(row, now) != "answered":
            raise HTTPException(409, "추가 질문을 할 수 없는 상담입니다.")
        row.follow_up = question
        row.follow_up_at = now
        vet_id = vets.owner_of(db, row.claimed_place_id)
        if vet_id is not None:
            create_notification(
                db,
                user_id=vet_id,
                event_key=f"consult_follow_up:{row.id}",
                type="consult_follow_up",
                message="답변한 상담에 추가 질문이 왔어요.",
                link=vets.CONSULT_LINK.format(row.id),
            )
    return _save(db, row)


def remove(db: Session, user_id: UUID, consult_id: UUID) -> None:
    """수의사가 한 번이라도 맡은 상담은 지울 수 없다."""
    row = _lock(db, user_id, consult_id)
    if row.claimed_at is not None:
        raise HTTPException(409, "수의사가 맡은 상담은 지울 수 없습니다.")
    db.delete(row)
    db.commit()


def _lock(db: Session, user_id: UUID, consult_id: UUID) -> Consult:
    """수의사가 맡거나 답하는 것과 겹치지 않게 상담 줄을 잠근다."""
    row = db.scalar(
        select(Consult)
        .where(Consult.id == consult_id, Consult.user_id == user_id)
        .with_for_update()
    )
    if row is None:  # 남의 상담도 있는지 알 수 없게 똑같이 404로 답한다
        raise HTTPException(404, "상담을 찾을 수 없습니다.")
    return row


def _save(db: Session, row: Consult) -> ConsultRead:
    # 저장하자마자 다른 요청이 이 상담을 지울 수 있어, 응답을 먼저 만든다
    result = _read(db, [row])[0]
    db.commit()
    return result


def _read(db: Session, rows: list[Consult]) -> list[ConsultRead]:
    now = datetime.now(UTC)
    regular_ids = {row.regular_place_id for row in rows}
    names = dict(db.execute(select(Place.id, Place.name).where(Place.id.in_(regular_ids))).all())
    claimed_ids = {row.claimed_place_id for row in rows}
    vet_names = dict(
        db.execute(
            select(VetLicense.place_id, VetLicense.vet_name).where(
                VetLicense.place_id.in_(claimed_ids)
            )
        ).all()
    )
    result = []
    for row in rows:
        status = status_of(row, now)
        result.append(
            ConsultRead(
                **base_fields(row, now),
                # 답변하기 전에는 지금 맡은 수의사의 이름을 보여 준다
                vet_name=vet_names.get(row.claimed_place_id) if status == "taken" else row.vet_name,
                is_urgent=row.is_urgent,
                regular_vet_name=names.get(row.regular_place_id),
                is_open_to_all=row.open_at is not None and row.open_at <= now,
                can_delete=row.claimed_at is None,
                follow_up_until=row.answered_at and row.answered_at + FOLLOW_UP_WITHIN,
            )
        )
    return result


def base_fields(row: Consult, now: datetime) -> dict:
    """보호자와 수의사가 함께 보는 값. vet_name은 서로 달라 뺀다."""
    return {
        "consult_id": row.id,
        "pet": row.pet_snapshot,
        "topic": row.topic,
        "question": row.question,
        "ai_answer": row.ai_answer,
        "ai_sources": row.ai_sources,
        "status": status_of(row, now),
        "sent_at": row.sent_at,
        "vet_answer": row.vet_answer,
        "answered_at": row.answered_at,
        "follow_up": row.follow_up,
        "follow_up_vet_name": row.follow_up_vet_name,
        "follow_up_answer": row.follow_up_answer,
    }

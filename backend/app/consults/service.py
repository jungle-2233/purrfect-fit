"""보호자가 묻고, 수의사에게 보내고, 추가 질문을 한다."""

import asyncio
from datetime import UTC, datetime
from typing import NamedTuple
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.consults import answers, sources, vets
from app.consults.models import Consult, VetLicense
from app.consults.schemas import ConsultCreate, ConsultRead, PetSnapshot, SourceRead
from app.consults.status import FOLLOW_UP_WITHIN, HOLD, status_of
from app.core.db import engine
from app.notifications.service import create_notification
from app.pets import service as pets_service
from app.places.models import Place
from app.users.models import User


class _Ready(NamedTuple):
    """AI를 부르기 전에 읽어 둔 것. found가 있으면 이미 답한 상담이라 AI를 부르지 않는다."""

    found: ConsultRead | None
    pet: PetSnapshot
    sources: list[SourceRead]
    started_at: datetime


async def ask(user_id: UUID, data: ConsultCreate) -> ConsultRead:
    """AI에게 묻는다. 기다리는 동안 DB 연결을 잡지 않게 읽기와 저장을 나눈다."""
    ready = await asyncio.to_thread(_prepare, user_id, data)
    if ready.found is not None:
        return ready.found
    reply = await answers.answer(data.question, ready.pet, ready.sources)
    return await asyncio.to_thread(_store, user_id, data, ready, reply)


def _prepare(user_id: UUID, data: ConsultCreate) -> _Ready:
    with Session(engine) as db:
        pet = pets_service.get_pet(db, user_id, data.pet_id)
        snapshot = PetSnapshot(
            allergies=[item.name for item in pet.allergies],
            **pet.model_dump(include=PetSnapshot.model_fields.keys() - {"allergies"}),
        )
        return _Ready(
            found=_find_asked(db, user_id, data),
            pet=snapshot,
            sources=sources.find_usable(db, data.topic),
            started_at=db.scalar(select(func.now())),
        )


def _find_asked(db: Session, user_id: UUID, data: ConsultCreate) -> ConsultRead | None:
    saved = db.get(Consult, data.consult_id)
    if saved is None:
        return None
    if saved.user_id != user_id or saved.question != data.question:
        raise HTTPException(409, "이미 쓴 상담 번호입니다.")
    return _read(db, [saved])[0]


def _store(user_id: UUID, data: ConsultCreate, ready: _Ready, reply: answers.Answer) -> ConsultRead:
    """수의사에게 보내지 않은 상담은 마지막 1개만 남긴다."""
    with Session(engine) as db:
        # 동시에 물어도 보내지 않은 상담이 둘 생기지 않게 회원 줄을 잠근다
        db.execute(select(User.id).where(User.id == user_id).with_for_update())
        found = _find_asked(db, user_id, data)
        if found is not None:
            return found
        unsent = (Consult.user_id == user_id, Consult.sent_at.is_(None))
        newer = select(Consult.id).where(*unsent, Consult.created_at > ready.started_at)
        if db.scalar(newer) is not None:
            raise HTTPException(409, "그사이 새로 물은 상담이 있습니다.")
        # AI를 기다리는 동안 강아지를 지웠으면 404로 답한다
        pet_id = pets_service.get_pet(db, user_id, data.pet_id).pet_id
        db.execute(delete(Consult).where(*unsent))
        row = Consult(
            id=data.consult_id,
            user_id=user_id,
            pet_id=pet_id,
            pet_snapshot=ready.pet.model_dump(mode="json", by_alias=True),
            topic=data.topic,
            question=data.question,
            is_urgent=reply.is_urgent,
            ai_answer=reply.text,
            ai_sources=[one.model_dump(mode="json", by_alias=True) for one in reply.sources],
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

"""상담에 답할 수 있는 병원과 보호자의 단골 병원."""

from datetime import UTC, datetime
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import Row, Select, delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.consults.models import RegularVet, VetLicense
from app.consults.schemas import HospitalCreate, VetRead
from app.core.config import settings
from app.places.models import Place
from app.seller.models import SellerStore
from app.seller.stores import open_store

CONSULT_LINK = "/seller?consult={}"  # 병원 계정이 알림에서 여는 상담 화면


def _answerable() -> Select[tuple[UUID, str, UUID]]:
    """답변할 수 있는 병원의 번호, 수의사 이름, 병원 계정의 회원 번호."""
    return (
        select(Place.id, VetLicense.vet_name, SellerStore.user_id)
        .join(VetLicense, VetLicense.place_id == Place.id)
        .join(SellerStore, SellerStore.id == Place.store_id)
        .where(
            Place.categories.contains(["hospital"]),
            Place.is_active,
            Place.is_demo,  # 첫 버전에서는 실제 병원에 가짜 답변이 붙지 않게 가상 병원만 답한다
            SellerStore.user_id.is_not(None),
            VetLicense.verified_at.is_not(None),
        )
    )


def open_hospital(db: Session, user_id: UUID, data: HospitalCreate) -> None:
    store = open_store(db, user_id, data.name)
    # 주소가 없어 내 주변 병원에는 나오지 않고, 상담에 답할 병원으로만 쓴다
    place = Place(
        store_id=store.id, name=data.name, categories=["hospital"], is_active=True, is_demo=True
    )
    db.add(place)
    db.flush()
    # 팀이 면허를 확인해 verified_at을 채우기 전에는 상담을 보거나 답할 수 없다
    db.add(
        VetLicense(
            place_id=place.id,
            vet_name=data.vet_name,
            license_number=data.license_number,
            verified_at=datetime.now(UTC) if settings.vet_trial else None,
        )
    )
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "이미 등록된 면허번호입니다.") from error


def list_vets(db: Session, user_id: UUID) -> list[VetRead]:
    regular = db.scalar(select(RegularVet.place_id).where(RegularVet.user_id == user_id))
    ids = _answerable().with_only_columns(Place.id)
    places = db.scalars(select(Place).where(Place.id.in_(ids)).order_by(Place.name, Place.id))
    return [
        VetRead(place_id=row.id, name=row.name, phone=row.phone, is_regular=row.id == regular)
        for row in places
    ]


def set_regular(db: Session, user_id: UUID, place_id: UUID) -> None:
    if db.execute(_answerable().where(Place.id == place_id)).first() is None:
        raise HTTPException(404, "상담에 답할 수 있는 병원을 찾을 수 없습니다.")
    db.execute(
        insert(RegularVet)
        .values(user_id=user_id, place_id=place_id)
        .on_conflict_do_update(
            index_elements=["user_id"], set_={"place_id": place_id, "updated_at": func.now()}
        )
    )
    db.commit()


def remove_regular(db: Session, user_id: UUID) -> None:
    db.execute(delete(RegularVet).where(RegularVet.user_id == user_id))
    db.commit()


def find_regular(db: Session, user_id: UUID) -> Row[tuple[UUID, str, UUID]] | None:
    """지금 답변할 수 있는 단골 병원. 단골이 더는 답변할 수 없으면 None이다."""
    query = _answerable().join(RegularVet, RegularVet.place_id == Place.id)
    return db.execute(query.where(RegularVet.user_id == user_id)).first()


def owner_of(db: Session, place_id: UUID) -> UUID | None:
    """병원 계정의 회원 번호. 답변할 수 없는 병원이면 None이다."""
    row = db.execute(_answerable().where(Place.id == place_id)).first()
    return row and row.user_id


def is_waiting(db: Session, store_id: UUID) -> bool:
    """팀이 면허를 확인하기를 기다리는 병원이면 참이다."""
    query = (
        select(VetLicense.place_id)
        .join(Place, Place.id == VetLicense.place_id)
        .where(Place.store_id == store_id, VetLicense.verified_at.is_(None))
    )
    return db.scalar(query) is not None


def my_hospital(db: Session, user_id: UUID) -> Row[tuple[UUID, str, UUID]]:
    row = db.execute(_answerable().where(SellerStore.user_id == user_id)).first()
    if row is None:
        raise HTTPException(403, "자격을 확인한 동물병원만 상담에 답할 수 있습니다.")
    return row

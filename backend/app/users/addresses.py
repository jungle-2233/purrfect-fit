"""회원 배송지. 주문에 복사한 주소는 수정하지 않는다."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import Field
from sqlalchemy import select

from app.auth.dependencies import CurrentUserStrict
from app.core.db import DbSession
from app.core.schemas import ApiModel
from app.orders.schemas import DeliveryInput, DeliveryRead
from app.users.models import User, UserAddress


class AddressInput(DeliveryInput):
    label: str | None = Field(default=None, max_length=30)


class AddressRead(DeliveryRead):
    address_id: UUID = Field(validation_alias="id")
    label: str | None
    is_default: bool


class Location(ApiModel):
    address: str


def account(
    user: CurrentUserStrict,
    response: Response,
    expected: Annotated[UUID, Query(alias="expectedUserId")],
) -> UUID:
    response.headers["Cache-Control"] = "no-store"
    if expected != user.user_id:
        raise HTTPException(409, "로그인 계정이 변경되었습니다.")
    return user.user_id


Owner = Annotated[UUID, Depends(account)]
router = APIRouter(prefix="/me/addresses")


def addresses(db: DbSession, owner: UUID, *, lock: bool = False) -> list[UserAddress]:
    # 주소가 없는 첫 등록도 직렬화하도록 회원 행부터 잠근다.
    if lock:
        db.execute(select(User.id).where(User.id == owner).with_for_update()).scalar_one()
    return list(
        db.scalars(
            select(UserAddress)
            .where(UserAddress.user_id == owner)
            .order_by(
                UserAddress.is_default.desc(), UserAddress.created_at.desc(), UserAddress.id.desc()
            )
        )
    )


def owned(rows: list[UserAddress], address_id: UUID) -> UserAddress:
    for row in rows:
        if row.id == address_id:
            return row
    raise HTTPException(404, "배송지를 찾을 수 없습니다.")


@router.get("")
def list_addresses(db: DbSession, owner: Owner) -> list[AddressRead]:
    return [AddressRead.model_validate(row) for row in addresses(db, owner)]


@router.get("/default/location")
def default_location(db: DbSession, owner: Owner) -> Location | None:
    address = db.scalar(
        select(UserAddress.address).where(UserAddress.user_id == owner, UserAddress.is_default)
    )
    return Location(address=address) if address else None


@router.post("", status_code=201)
def create(data: AddressInput, db: DbSession, owner: Owner) -> AddressRead:
    rows = addresses(db, owner, lock=True)
    if len(rows) >= 10:
        raise HTTPException(409, "배송지는 최대 10개까지 등록할 수 있습니다.")
    row = UserAddress(user_id=owner, is_default=not rows, **data.model_dump())
    db.add(row)
    db.flush()
    result = AddressRead.model_validate(row)
    db.commit()
    return result


@router.patch("/{address_id}", status_code=204)
def edit(address_id: UUID, data: AddressInput, db: DbSession, owner: Owner) -> None:
    row = owned(addresses(db, owner, lock=True), address_id)
    for key, value in data.model_dump().items():
        setattr(row, key, value)
    db.commit()


@router.patch("/{address_id}/default", status_code=204)
def make_default(address_id: UUID, db: DbSession, owner: Owner) -> None:
    rows = addresses(db, owner, lock=True)
    row = owned(rows, address_id)
    if not row.is_default:
        rows[0].is_default = False
        db.flush()
        row.is_default = True
    db.commit()


@router.delete("/{address_id}", status_code=204)
def remove(address_id: UUID, db: DbSession, owner: Owner) -> None:
    rows = addresses(db, owner, lock=True)
    row = owned(rows, address_id)
    db.delete(row)
    db.flush()
    if row.is_default and len(rows) > 1:
        rows[1].is_default = True
    db.commit()

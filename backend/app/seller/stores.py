from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.seller.models import SellerStore
from app.users.models import User
from app.users.service import require_account_type


def open_store(db: Session, user_id: UUID, name: str) -> SellerStore:
    """판매자 계정에 가게를 만든다. 저장(commit)은 부르는 쪽이 한다."""
    require_account_type(db, user_id, "seller")
    # 동시에 눌러도 둘 생기지 않게 회원 줄을 잠그고 확인한다
    db.execute(select(User.id).where(User.id == user_id).with_for_update())
    if db.scalar(select(SellerStore.id).where(SellerStore.user_id == user_id)) is not None:
        raise HTTPException(409, "이미 판매자로 등록된 계정입니다.")
    store = SellerStore(user_id=user_id, store_name=name)
    db.add(store)
    db.flush()
    return store

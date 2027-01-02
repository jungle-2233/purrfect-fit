"""상담에 답할 예시 병원 2곳과 수의사 계정을 넣는다. 실행: uv run python -m app.consults.seed

처음 넣을 때는 두 계정의 비밀번호를 환경변수 DEMO_VET_PASSWORD로 받는다.
급한 보호자가 찾아가지 않게 전화번호와 좌표를 비운다. 좌표가 없으면 내 주변 병원에 나오지 않는다.
"""

import os
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.security import hash_password
from app.consults.models import VetLicense
from app.core.db import engine, import_models
from app.places.models import Place
from app.places.seed import demo_id
from app.seller.models import SellerStore
from app.users.models import AuthIdentity, User

# 이름: (로그인 이메일, 병원, 수의사)
VETS = {
    "vet-a": ("vet-a@purrfect.test", "예시 동물병원 A", "예시 수의사 A"),
    "vet-b": ("vet-b@purrfect.test", "예시 동물병원 B", "예시 수의사 B"),
}


def seed_vets(db: Session, password: str | None) -> None:
    """예시 병원을 넣거나 처음 값으로 되돌린다. 이미 있는 계정의 비밀번호는 바꾸지 않는다."""
    if db.scalar(select(SellerStore.id).limit(1)) is None:
        # 가게가 하나라도 있으면 판매자 예시 데이터가 들어가지 않는다
        raise ValueError("판매자 예시 데이터를 먼저 넣으세요: python -m app.seller.seed")
    for key, (email, name, vet_name) in VETS.items():
        store_id = demo_id(f"{key}/store")
        if db.get(SellerStore, store_id) is None:
            _add_account(db, key, email, name, password)
        db.merge(
            Place(
                id=demo_id(key),
                store_id=store_id,
                name=name,
                categories=["hospital"],
                description="상담을 써 볼 수 있는 가상 병원이에요.",
                phone=None,
                address="가상 업체",
                latitude=None,
                longitude=None,
                is_active=True,
                is_demo=True,
            )
        )
        db.flush()
        db.merge(
            VetLicense(
                id=demo_id(f"{key}/license"),
                place_id=demo_id(key),
                vet_name=vet_name,
                license_number=f"가상-{key}",
                verified_at=datetime.now(UTC),
            )
        )
        db.flush()


def _add_account(db: Session, key: str, email: str, name: str, password: str | None) -> None:
    if not password or len(password) < 8:
        raise ValueError("DEMO_VET_PASSWORD에 8자 이상의 비밀번호를 적으세요.")
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        # 누군가 먼저 가입한 계정에 상담을 볼 권한을 주지 않는다
        raise ValueError(f"{email}이 이미 다른 계정으로 가입되어 있습니다.")
    user = User(email=email, display_name=name, account_type="seller")
    db.add(user)
    db.flush()
    db.add(AuthIdentity(user_id=user.id, provider="email", password_hash=hash_password(password)))
    db.add(SellerStore(id=demo_id(f"{key}/store"), user_id=user.id, store_name=name))
    db.flush()


if __name__ == "__main__":
    import_models()
    try:
        with Session(engine) as session, session.begin():
            seed_vets(session, os.getenv("DEMO_VET_PASSWORD"))
    except ValueError as error:
        raise SystemExit(str(error)) from error
    print("예시 병원을 넣었습니다. 로그인 이메일:", ", ".join(email for email, *_ in VETS.values()))

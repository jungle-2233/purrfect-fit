"""로컬 개발용 테스트 계정을 넣는다. 실행: uv run python -m app.auth.seed"""

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.auth.schemas import SignupRequest
from app.auth.service import register_user_with_email
from app.core.config import settings
from app.core.db import engine

# 프론트 LoginForm.tsx의 "테스트 계정 정보 자동 입력"과 같은 값이어야 한다
TEST_EMAIL = "demo@purrfect.test"
TEST_PASSWORD = "demo1234!"  # noqa: S105 로컬 전용 테스트 계정이다


def seed_test_user(db: Session) -> bool:
    """테스트 계정을 만든다. 이미 있으면 그대로 두고 False를 돌려준다."""
    payload = SignupRequest(
        display_name="테스트",
        email=TEST_EMAIL,
        password=TEST_PASSWORD,
        agreed_terms=True,
        agreed_privacy=True,
    )
    try:
        register_user_with_email(db, payload)
    except HTTPException as error:
        if error.status_code != 409:
            raise
        return False
    return True


if __name__ == "__main__":
    if settings.cookie_secure:  # 누구나 아는 비밀번호라 운영 DB에는 넣지 않는다
        raise SystemExit("COOKIE_SECURE=false인 로컬 환경에서만 실행할 수 있습니다.")
    with Session(engine) as session:
        created = seed_test_user(session)
        session.commit()
    print(f"테스트 계정 {TEST_EMAIL}" + ("을 만들었습니다." if created else "이 이미 있습니다."))

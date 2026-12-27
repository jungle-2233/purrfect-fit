"""다음 턴에 넘길 서버 검증 맥락. 대화나 추천 결과를 저장하지 않는다."""

from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt
from pydantic import BaseModel, Field, ValidationError

from app.core.config import settings
from app.recommendations.schemas import ClothingPurpose

_AUDIENCE = "pet-agent-continuation"
_LIFETIME = timedelta(minutes=30)
MAX_QUERY_LENGTH = 500


class SearchScope(BaseModel):
    category_code: str = Field(max_length=500)
    category_label: str = Field(max_length=500)
    query: str = Field(max_length=MAX_QUERY_LENGTH)
    purpose: ClothingPurpose = "general"


class PreviousTurn(BaseModel):
    # null은 상품을 특정하지 못해 상품 종류를 물어본 경우다.
    search: SearchScope | None


def issue_continuation(user_id: UUID, pet_id: UUID, previous: PreviousTurn) -> str:
    return jwt.encode(
        {
            "aud": _AUDIENCE,
            "sub": str(user_id),
            "pet": str(pet_id),
            "exp": datetime.now(UTC) + _LIFETIME,
            "turn": previous.model_dump(),
        },
        settings.jwt_secret_key.get_secret_value(),
        algorithm=settings.jwt_algorithm,
    )


def read_continuation(token: str, user_id: UUID, pet_id: UUID) -> PreviousTurn | None:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key.get_secret_value(),
            algorithms=[settings.jwt_algorithm],
            audience=_AUDIENCE,
            options={"require": ["aud", "sub", "pet", "exp", "turn"]},
        )
        if payload["sub"] == str(user_id) and payload["pet"] == str(pet_id):
            return PreviousTurn.model_validate(payload["turn"])
    except (jwt.PyJWTError, ValidationError):
        return None
    return None

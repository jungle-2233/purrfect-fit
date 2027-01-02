from typing import Literal
from uuid import UUID

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_INSECURE_JWT_DEFAULTS = {
    "dev-only-change-me-jwt-secret-key-min-32-bytes",
    "replace-with-at-least-32-random-bytes",
}
_MIN_JWT_SECRET_BYTES = 32


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: SecretStr  # 비밀번호가 들어 있어 로그에 찍히지 않게 한다
    db_pool_size: int = 5
    db_max_overflow: int = 5
    cors_origins: list[str] = ["http://localhost:3000"]
    image_base_url: str = ""

    jwt_secret_key: SecretStr = SecretStr("dev-only-change-me-jwt-secret-key-min-32-bytes")
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_hours: int = 24
    refresh_token_remember_days: int = 30
    refresh_reuse_grace_seconds: int = 10
    cookie_secure: bool = True
    cookie_samesite: str = "lax"

    # 사진을 저장할 S3. 비어 있으면 개발에서는 이 컴퓨터의 폴더에 저장하고,
    # 운영에서는 저장하지 않는다
    s3_bucket: str = ""
    s3_region: str = ""
    local_api_url: str = "http://localhost:8000"  # 폴더에 저장한 사진의 주소 앞부분

    # 상품 사진으로 3D 옷을 만드는 서버(tools/dog-clothes).
    # 비어 있으면 새 상품의 3D 옷을 만들지 않는다
    dog_clothes_url: str = ""

    # 하루에 사진에서 원료를 저절로 읽을 먹는 상품 수. 0이면 읽지 않는다
    read_labels_per_day: int = Field(default=0, ge=0)
    # 하루에 사진에서 사이즈표를 저절로 읽을 옷의 수. 0이면 읽지 않는다
    read_sizes_per_day: int = Field(default=0, ge=0)

    # 3D까지 만들어진 강아지 사진을 다시 바꿀 수 있을 때까지의 날수. 0이면 언제든 바꾼다
    photo_change_days: int = Field(default=7, ge=0)

    # 개개팅 첫 편지에 답장할 수 있는 시간(분). 기본은 7일
    penpal_reply_minutes: int = Field(default=10080, ge=1)
    # 많은 사람이 잠깐 써 볼 때 켠다. 첫 편지의 하루 한 통 제한이 없어지고,
    # 새 상대가 없으면 답장이 없었던 상대도 30일 전에 다시 나온다
    penpal_trial: bool = False

    # 시연할 때만 켠다. 병원이 등록하면 면허를 확인하지 않고 바로 상담에 답하게 한다.
    # 켜 둔 동안은 가입한 누구나 수의사로 답하고 다른 보호자의 상담을 읽을 수 있다
    vet_trial: bool = False

    # 신고를 확인할 수 있는 관리자의 회원 번호. 비어 있으면 아무도 들어가지 못한다
    admin_user_ids: list[UUID] = []

    current_terms_version: str = "2026-12-01"
    current_privacy_version: str = "2026-12-01"
    current_marketing_version: str = "2026-12-01"

    # AI 공통 기본 설정. 비어 있거나 미설정이면 AI 기능 호출 시 AiCallError("unconfigured")가 난다
    llm_provider: Literal["openai", "google", "bedrock"] | None = None
    llm_model: str | None = None
    llm_api_mode: Literal["responses", "chat"] | None = None
    # 옷과 원료 사진을 읽을 AI. 둘 다 비어 있으면 위의 공통 설정을 쓴다
    photo_llm_provider: Literal["openai", "google", "bedrock"] | None = None
    photo_llm_model: str | None = None
    openai_api_key: SecretStr | None = None
    gemini_api_key: SecretStr | None = None

    @field_validator("llm_provider", "llm_api_mode", "photo_llm_provider", mode="before")
    @classmethod
    def empty_str_to_none(cls, value: object) -> object:
        # .env에 LLM_PROVIDER= 처럼 빈 값만 둔 경우를 미설정(None)으로 통일한다.
        # 오타 값은 그대로 Literal 검증에서 실패한다.
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @model_validator(mode="after")
    def validate_s3(self) -> "Settings":
        if bool(self.s3_bucket) != bool(self.s3_region):
            raise ValueError("S3_BUCKET과 S3_REGION은 함께 적거나 함께 비워야 합니다.")
        return self

    @model_validator(mode="after")
    def validate_production_jwt_secret(self) -> "Settings":
        if not self.cookie_secure:
            return self

        secret = self.jwt_secret_key.get_secret_value()
        if secret in _INSECURE_JWT_DEFAULTS or len(secret.encode("utf-8")) < _MIN_JWT_SECRET_BYTES:
            raise ValueError(
                "운영 환경(COOKIE_SECURE=true)에서는 32바이트 이상의 JWT_SECRET_KEY가 필요합니다."
            )
        return self


settings = Settings()

from pydantic import SecretStr, model_validator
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

    current_terms_version: str = "2026-12-01"
    current_privacy_version: str = "2026-12-01"
    current_marketing_version: str = "2026-12-01"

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

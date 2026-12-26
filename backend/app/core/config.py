from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: SecretStr  # 비밀번호가 들어 있어 로그에 찍히지 않게 한다
    db_pool_size: int = 5
    db_max_overflow: int = 5
    cors_origins: list[str] = ["http://localhost:3000"]

    jwt_secret_key: SecretStr = SecretStr("dev-only-change-me-jwt-secret-key-min-32-bytes")
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_hours: int = 24
    refresh_token_remember_days: int = 30
    cookie_secure: bool = True
    cookie_samesite: str = "lax"

    current_terms_version: str = "2026-12-01"
    current_privacy_version: str = "2026-12-01"
    current_marketing_version: str = "2026-12-01"


settings = Settings()

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: SecretStr  # 비밀번호가 들어 있어 로그에 찍히지 않게 한다
    db_pool_size: int = 5
    db_max_overflow: int = 5
    cors_origins: list[str] = ["http://localhost:3000"]


settings = Settings()

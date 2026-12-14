import uuid
from functools import lru_cache

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "development"
    database_url: str = "postgresql+psycopg://tenderiq:tenderiq@localhost:5432/tenderiq"
    cors_origins: str = "http://localhost:3000,http://localhost:5173"  # the frontend dev server runs on 3000

    dev_auth_stub: bool = True
    # Signs login tokens. Required in production (32+ characters); development falls back to a fixed insecure value
    # so restarting the server does not sign everyone out. Generate one: python -c "import secrets; print(secrets.token_urlsafe(48))"
    auth_secret: SecretStr | None = None
    access_token_minutes: int = 480
    default_org_id: uuid.UUID = uuid.UUID("00000000-0000-0000-0000-000000000001")

    storage_dir: str = "./storage"
    max_upload_mb: int = 50
    max_files_per_tender: int = 20
    max_request_mb: int = 200  # whole multipart request; rejected early from Content-Length

    llm_provider: str = "fake"  # fake = local rule-based stand-in (nothing leaves the machine); openai = external
    llm_model: str = ""  # required for openai; deliberately has no default so a retired model name never ships
    llm_api_key: SecretStr | None = None
    llm_base_url: str = "https://api.openai.com/v1"
    llm_timeout_s: int = 120
    llm_chunk_chars: int = 24000
    llm_max_chunks: int = 40
    llm_retry_backoff_s: float = 2.0

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @model_validator(mode="after")
    def _no_auth_stub_in_production(self) -> "Settings":
        if self.app_env == "production" and self.dev_auth_stub:
            raise ValueError("DEV_AUTH_STUB must be false when APP_ENV=production")
        if self.app_env == "production" and (self.auth_secret is None or len(self.auth_secret.get_secret_value()) < 32):
            raise ValueError("AUTH_SECRET (at least 32 characters) is required when APP_ENV=production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()

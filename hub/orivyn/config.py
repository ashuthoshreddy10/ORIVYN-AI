from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SECRET = "dev-only-secret-change-me-dev-only-secret"  # noqa: S105 - refused when env=prod


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="ORIVYN_", env_file=".env", extra="ignore")

    env: Literal["dev", "prod"] = "dev"
    database_url: str = "postgresql+asyncpg://orivyn:orivyn-dev@127.0.0.1:55432/orivyn"
    # Signs access tokens and derives the key that encrypts stored files.
    secret: SecretStr = SecretStr(DEV_SECRET)
    data_dir: Path = Path("data")
    allow_signup: bool = True
    trust_proxy: bool = False

    access_minutes: int = 15
    refresh_days: int = 60

    max_upload_mb: int = 50
    max_pages: int = 300
    parse_timeout_s: int = 600
    signups_per_hour: int = 10  # per address
    job_attempts: int = 3
    llm_lanes: int = 2  # items the model reads at once; keep one server slot free for the assistant

    llm_url: str | None = "http://127.0.0.1:8091/v1"
    llm_model: str = "Gemma 4 E2B"
    llm_api_key: SecretStr | None = None
    embed_url: str | None = "http://127.0.0.1:8092/v1"
    embed_model: str = "embeddinggemma-2"  # must name the model that runs: vectors of two models cannot be compared
    whisper_model: Path | None = Path("../.local/models/ggml-base-q5_1.bin")
    # Hosts treated as part of this installation. Anything else is "external".
    local_ai_hosts: list[str] = Field(default=["127.0.0.1", "localhost", "::1", "llm", "embed", "host.docker.internal"])

    @model_validator(mode="after")
    def _prod_needs_secret(self):
        value = self.secret.get_secret_value()
        if self.env == "prod" and (value == DEV_SECRET or len(value) < 32):
            raise ValueError("ORIVYN_SECRET must be a unique value of at least 32 characters in prod")
        return self

    def is_external(self, url: str | None) -> bool:
        return bool(url) and urlparse(url).hostname not in self.local_ai_hosts


@lru_cache
def settings() -> Settings:
    return Settings()

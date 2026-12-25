from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Read from environment variables, for example DATABASE_URL."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql://flaghoist:flaghoist@localhost:5432/flaghoist"
    # Browsers only send a Secure cookie over HTTPS, so local development turns this off.
    secure_cookies: bool = True
    allow_signup: bool = True
    allow_demo: bool = True
    max_demos: int = 300
    demo_hours: int = 24
    session_days: int = 14
    max_streams: int = 200
    heartbeat_seconds: float = 15
    # Folder with the built dashboard. Without it, only the API is served.
    static_dir: Path | None = None

    @field_validator("database_url")
    @classmethod
    def use_psycopg(cls, url: str) -> str:
        """Hosts hand out postgres:// URLs, but SQLAlchemy needs the driver name in them."""
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url.removeprefix(prefix)
        return url


settings = Settings()

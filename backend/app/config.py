"""Server-only configuration. Never serialize credentials into API responses."""

import os
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(PROJECT_ROOT / ".env", override=False, encoding="utf-8-sig")


@dataclass(frozen=True)
class RequestSecuritySettings:
    allowed_origins: frozenset[str]

    @classmethod
    def from_env(cls):
        origins = set()
        for value in os.getenv(
            "ALLOWED_ORIGINS", "http://localhost:8000,http://127.0.0.1:8000"
        ).split(","):
            value = value.strip()
            if not value:
                continue
            url = urlsplit(value)
            if (
                url.scheme not in {"http", "https"}
                or not url.hostname
                or "*" in value
                or url.username is not None
                or url.password is not None
                or url.path not in {"", "/"}
                or url.query
                or url.fragment
            ):
                raise ValueError(
                    "ALLOWED_ORIGINS must contain comma-separated HTTP(S) origins "
                    "without paths, credentials or wildcards"
                )
            port = url.port  # Validate the port before accepting the configuration.
            netloc = url.netloc.lower()
            if (url.scheme, port) in {("http", 80), ("https", 443)}:
                netloc = netloc.rsplit(":", 1)[0]
            origins.add(f"{url.scheme}://{netloc}")
        return cls(frozenset(origins))


@dataclass(frozen=True)
class AISettings:
    api_key: str = ""
    base_url: str = "https://api.openai.com/v1"
    model: str = ""
    api_style: str = "responses"
    timeout_seconds: float = 45
    total_timeout_seconds: float = 100

    @classmethod
    def from_env(cls):
        return cls(
            api_key=os.getenv("AI_API_KEY") or os.getenv("OPENAI_API_KEY", ""),
            base_url=os.getenv("AI_BASE_URL")
            or os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1"),
            model=os.getenv("AI_MODEL") or os.getenv("OPENAI_MODEL", ""),
            api_style=os.getenv("AI_API_STYLE", "responses"),
            timeout_seconds=float(os.getenv("AI_TIMEOUT_SECONDS", "45")),
            total_timeout_seconds=float(os.getenv("AI_TOTAL_TIMEOUT_SECONDS", "100")),
        )


@dataclass(frozen=True)
class AIFailoverSettings:
    primary_timeout_seconds: float = 25
    cooldown_seconds: float = 60

    @classmethod
    def from_env(cls):
        return cls(
            primary_timeout_seconds=float(
                os.getenv("AI_FAILOVER_TIMEOUT_SECONDS", "25")
            ),
            cooldown_seconds=float(os.getenv("AI_FAILOVER_COOLDOWN_SECONDS", "60")),
        )

    @staticmethod
    def backup_from_env():
        # Never inherit primary credentials or endpoint for an optional backup.
        return AISettings(
            api_key=os.getenv("AI_BACKUP_API_KEY", ""),
            base_url=os.getenv("AI_BACKUP_BASE_URL", ""),
            model=os.getenv("AI_BACKUP_MODEL", ""),
            api_style=os.getenv("AI_BACKUP_API_STYLE") or "responses",
            timeout_seconds=float(os.getenv("AI_BACKUP_TIMEOUT_SECONDS") or "30"),
        )

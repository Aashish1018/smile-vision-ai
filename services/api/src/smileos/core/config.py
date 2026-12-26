"""Application settings, loaded from environment variables (and `.env` in development)."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
SERVICE_ROOT = PACKAGE_ROOT.parents[1]


class LLMProvider(BaseSettings):
    """One OpenAI-compatible endpoint. Ollama, Groq, Gemini and OpenRouter all speak this protocol."""

    name: str
    base_url: str
    api_key: SecretStr = SecretStr("ollama")
    chat_model: str
    vision_model: str
    # How long a model that can think does so before it answers. Unset, it decides that itself.
    reasoning_effort: Literal["none", "minimal", "low", "medium", "high"] | None = None


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore", env_nested_delimiter="__"
    )

    env: Literal["development", "test", "production"] = "development"
    log_level: str = "INFO"
    cors_origins: list[str] = ["http://localhost:5173"]

    database_url: str = "postgresql+asyncpg://smileos:smileos@localhost:5432/smileos"
    data_dir: Path = SERVICE_ROOT / "var"
    # Photos go to `data_dir` on a disk. Where the host keeps no files: a private bucket, or the database.
    photos_in: Literal["disk", "database", "bucket"] = "disk"
    photos_bucket: str | None = None
    site_dir: Path | None = None  # the built page, if the API should hand it out too
    keep_photos_days: int | None = None  # after that a scan is deleted with everything that belongs to it
    knowledge_dir: Path = SERVICE_ROOT / "knowledge"
    eval_results: Path = SERVICE_ROOT / "evals" / "latest.json"

    # --- Auth -------------------------------------------------------------
    # Supabase signs access tokens with asymmetric keys published at JWKS_URL.
    # JWT_SECRET covers legacy HS256 projects and the tokens for visitors.
    supabase_url: str | None = None
    jwt_secret: SecretStr = SecretStr("dev-only-insecure-secret-change-me-0123456789")
    jwt_audience: str = "authenticated"
    # Visitors have no account, only a random id in their browser (ADR 11). "own": on the clinic's side they see their
    # own scans and nobody else's. "shared": they see everything at that clinic, which is for your own computer only.
    visitors: Literal["off", "own", "shared"] = "off"

    # --- Models -----------------------------------------------------------
    llm_providers: list[LLMProvider] = Field(
        default_factory=lambda: [
            LLMProvider(
                name="ollama",
                base_url="http://localhost:11434/v1",
                chat_model="gemma4:e4b",
                vision_model="gemma4:e4b",
            )
        ]
    )
    # Or simply a key: which company it's from, and the model if it shouldn't be our favourite there (llm/providers.py).
    ai_key: SecretStr | None = None
    ai_provider: Literal["google", "openai", "anthropic", "openrouter"] = "google"
    ai_model: str | None = None
    ai_calls_a_day: int | None = (
        None  # what the server's own AI may be asked in all. A key that somebody brings has no limit
    )
    llm_timeout_s: float = 120.0
    llm_seed: int = 7
    scan_patience_s: float = 90.0  # after that a scan ends without the model, and the person can ask again
    think_factor: float = 2.5  # a model that was asked to think first gets that much more time for everything
    embedding_model: str = "BAAI/bge-small-en-v1.5"
    embedding_dim: int = 384
    reranker_model: str = "Xenova/ms-marco-MiniLM-L-6-v2"
    retrieval_candidates: int = 20
    retrieval_top_k: int = 5

    # --- Uploads ----------------------------------------------------------
    max_upload_bytes: int = 10 * 1024 * 1024
    max_image_side: int = 1280

    # --- Telemetry --------------------------------------------------------
    otel_exporter_otlp_endpoint: str | None = None
    otel_exporter_otlp_headers: str | None = None

    @property
    def jwks_url(self) -> str | None:
        if not self.supabase_url:
            return None
        return f"{self.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"

    @property
    def psycopg_url(self) -> str:
        """The same database for psycopg, which LangGraph keeps its checkpoints with."""
        return self.database_url.replace("postgresql+asyncpg://", "postgresql://", 1).replace("ssl=", "sslmode=", 1)

    @field_validator("database_url")
    @classmethod
    def _for_asyncpg(cls, url: str) -> str:
        """Takes the address the way Neon, Supabase and others show it."""
        scheme, host, path, query, _ = urlsplit(url.strip())
        if scheme not in ("postgres", "postgresql", "postgresql+asyncpg"):
            raise ValueError("DATABASE_URL must start with postgresql://")
        asked = dict(parse_qsl(query))
        asked.pop("channel_binding", None)  # asyncpg doesn't know it
        if mode := asked.pop("sslmode", None):
            asked["ssl"] = mode
        if host.endswith(".neon.tech"):
            host = host.replace("-pooler.", ".", 1)  # their pooler forgets prepared statements
        return urlunsplit(("postgresql+asyncpg", host, path, urlencode(asked), ""))

    @field_validator("ai_key", "ai_model", mode="before")
    @classmethod
    def _empty_is_none(cls, value: object) -> object:
        return value or None

    @model_validator(mode="after")
    def _needs_a_bucket(self) -> Settings:
        if self.photos_in == "bucket" and not self.photos_bucket:
            raise ValueError("PHOTOS_IN=bucket needs PHOTOS_BUCKET")
        return self

    @model_validator(mode="after")
    def _guard_production(self) -> Settings:
        if self.env == "production":
            if self.visitors == "shared":
                raise ValueError(
                    "VISITORS=shared shows everybody's photos to everybody, so it can't be used in production"
                )
            if self.supabase_url and self.visitors != "off":
                raise ValueError(
                    "SUPABASE_URL gives clinics real accounts, which see every scan sent to them. Visitors haven't "
                    "agreed to that (docs/adr/0011), so set VISITORS=off or leave SUPABASE_URL out"
                )
            if "llm_providers" not in self.model_fields_set:
                self.llm_providers = []  # there's no Ollama next to it unless somebody says so
            if self.jwt_secret.get_secret_value().startswith("dev-only"):
                raise ValueError("JWT_SECRET must be set in production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BASE_DIR / ".env", env_prefix="WRAPPED_", extra="ignore")

    data_dir: Path = BASE_DIR / "data"
    cors_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]
    max_upload_mb: int = 500
    # Enrichment (free public APIs, no keys needed)
    enrich_enabled: bool = True
    enrich_max_tracks: int = 1500  # top tracks (by minutes) to fetch audio features / popularity for
    enrich_max_release: int = 800  # top tracks to resolve release dates for (Deezer)
    enrich_max_artists: int = 250  # top artists to fetch genres / images for
    user_agent: str = "Rewind/0.1 (self-hosted Spotify history analyzer)"
    session_ttl_days: int = 30
    # DuckDB defaults to 80% of RAM and a thread per core. On a small server cap both (e.g. "400MB"
    # and 2) so a heavy query spills to disk instead of getting the process OOM-killed.
    duckdb_memory_limit: str | None = None
    duckdb_threads: int | None = None

    @property
    def db_path(self) -> Path:
        return self.data_dir / "wrapped.duckdb"


settings = Settings()

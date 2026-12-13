"""Import Spotify data exports into the plays table.

Supported inputs (loose files or inside a .zip):
  * Extended streaming history  — Streaming_History_Audio_*.json, endsong_*.json
  * Account-data history        — StreamingHistory_music_*.json, StreamingHistory_podcast_*.json
Video history files are skipped (the format carries no video fields worth analysing).
"""

from __future__ import annotations

import io
import shutil
import tempfile
import threading
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import duckdb

from . import db

EXTENDED_COLUMNS = {
    "ts": "VARCHAR",
    "ms_played": "BIGINT",
    "platform": "VARCHAR",
    "conn_country": "VARCHAR",
    "master_metadata_track_name": "VARCHAR",
    "master_metadata_album_artist_name": "VARCHAR",
    "master_metadata_album_album_name": "VARCHAR",
    "spotify_track_uri": "VARCHAR",
    "episode_name": "VARCHAR",
    "episode_show_name": "VARCHAR",
    "spotify_episode_uri": "VARCHAR",
    "audiobook_title": "VARCHAR",
    "audiobook_chapter_title": "VARCHAR",
    "reason_start": "VARCHAR",
    "reason_end": "VARCHAR",
    "shuffle": "BOOLEAN",
    "skipped": "BOOLEAN",
    "offline": "BOOLEAN",
    "incognito_mode": "BOOLEAN",
}
BASIC_MUSIC_COLUMNS = {
    "endTime": "VARCHAR",
    "artistName": "VARCHAR",
    "trackName": "VARCHAR",
    "msPlayed": "BIGINT",
}
BASIC_PODCAST_COLUMNS = {
    "endTime": "VARCHAR",
    "podcastName": "VARCHAR",
    "episodeName": "VARCHAR",
    "msPlayed": "BIGINT",
}

PLATFORM_SQL = """
CASE
    WHEN platform IS NULL THEN 'unknown'
    WHEN platform ILIKE '%android%' THEN 'android'
    WHEN platform ILIKE '%ios%' OR platform ILIKE '%iphone%' OR platform ILIKE '%ipad%' THEN 'ios'
    WHEN platform ILIKE '%windows%' THEN 'windows'
    WHEN platform ILIKE '%os x%' OR platform ILIKE '%osx%' OR platform ILIKE '%mac%' THEN 'macos'
    WHEN platform ILIKE '%linux%' THEN 'linux'
    WHEN platform ILIKE '%web%' OR platform ILIKE '%browser%' THEN 'web'
    WHEN platform ILIKE '%cast%' OR platform ILIKE '%tv%' OR platform ILIKE '%sonos%'
      OR platform ILIKE '%speaker%' OR platform ILIKE '%playstation%' OR platform ILIKE '%xbox%' THEN 'tv & speakers'
    WHEN platform ILIKE '%car%' OR platform ILIKE '%auto%' THEN 'car'
    ELSE lower(platform)
END
"""


@dataclass
class ImportResult:
    files: list[str] = field(default_factory=list)
    skipped_files: list[str] = field(default_factory=list)
    rows_read: int = 0
    rows_added: int = 0


def _safe_tz(tz: str | None) -> str:
    try:
        if tz:
            ZoneInfo(tz)
            return tz
    except (ZoneInfoNotFoundError, ValueError):
        pass
    return "UTC"


def classify(name: str, head: bytes) -> str | None:
    lower = Path(name).name.lower()
    if not lower.endswith(".json") or "video" in lower:
        return None
    text = head.decode("utf-8", "ignore")
    if '"ms_played"' in text:
        return "extended"
    if '"msPlayed"' in text and '"trackName"' in text:
        return "basic_music"
    if '"msPlayed"' in text and '"podcastName"' in text:
        return "basic_podcast"
    return None


def _write(dest: Path, name: str, data: bytes, result: ImportResult, found: dict[str, list[Path]]):
    kind = classify(name, data[:4096])
    if kind is None:
        result.skipped_files.append(Path(name).name)
        return
    path = dest / f"{len(result.files):04d}_{Path(name).name}"
    path.write_bytes(data)
    result.files.append(Path(name).name)
    found.setdefault(kind, []).append(path)


def stage_files(uploads: list[tuple[str, bytes]], dest: Path, result: ImportResult) -> dict[str, list[Path]]:
    found: dict[str, list[Path]] = {}
    for name, data in uploads:
        if name.lower().endswith(".zip"):
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                for info in zf.infolist():
                    if info.is_dir() or "__macosx" in info.filename.lower():
                        continue
                    if info.filename.lower().endswith(".json"):
                        _write(dest, info.filename, zf.read(info), result, found)
        else:
            _write(dest, name, data, result, found)
    return found


def _paths_sql(paths: list[Path]) -> str:
    return "[" + ", ".join("'" + str(p).replace("'", "''") + "'" for p in paths) + "]"


def _columns_sql(columns: dict[str, str]) -> str:
    return "{" + ", ".join(f"'{k}': '{v}'" for k, v in columns.items()) + "}"


# An import is the memory peak (a whole export is parsed at once). Two heavy ones together ran a
# 1 GB server out of memory and took the site down, so a second upload waits for the first.
_import_lock = threading.Lock()


def load(sid: str, uploads: list[tuple[str, bytes]], tz: str | None, source: str = "upload") -> ImportResult:
    """Parse `uploads` (filename, bytes) and append new plays for the session."""
    with _import_lock:
        return _load(sid, uploads, tz, source)


def _load(sid: str, uploads: list[tuple[str, bytes]], tz: str | None, source: str) -> ImportResult:
    tz = _safe_tz(tz)
    result = ImportResult()
    tmp = Path(tempfile.mkdtemp(prefix="wrapped_"))
    cur = db.cursor()
    try:
        found = stage_files(uploads, tmp, result)
        cur.execute("CREATE OR REPLACE TEMP TABLE staging AS SELECT * FROM plays WHERE false")
        if found.get("extended"):
            cur.execute(
                f"""
                INSERT INTO staging
                SELECT ?, ts_utc, timezone(?, tstz), ms, kind, track, artist, album, track_id,
                       show_name, episode, {PLATFORM_SQL}, country, reason_start, reason_end,
                       shuffle, skipped, offline, incognito
                FROM (
                    SELECT CAST(ts AS TIMESTAMPTZ) AS tstz,
                           timezone('UTC', CAST(ts AS TIMESTAMPTZ)) AS ts_utc,
                           CAST(ms_played AS INTEGER) AS ms,
                           CASE WHEN master_metadata_track_name IS NOT NULL THEN 'track'
                                WHEN episode_name IS NOT NULL THEN 'episode'
                                WHEN audiobook_title IS NOT NULL THEN 'audiobook'
                                ELSE 'unknown' END AS kind,
                           master_metadata_track_name AS track,
                           master_metadata_album_artist_name AS artist,
                           master_metadata_album_album_name AS album,
                           nullif(replace(spotify_track_uri, 'spotify:track:', ''), '') AS track_id,
                           coalesce(episode_show_name, audiobook_title) AS show_name,
                           coalesce(episode_name, audiobook_chapter_title) AS episode,
                           platform, conn_country AS country, reason_start, reason_end,
                           shuffle, skipped, offline, incognito_mode AS incognito
                    FROM read_json({_paths_sql(found["extended"])}, format = 'array',
                                   columns = {_columns_sql(EXTENDED_COLUMNS)})
                    WHERE ts IS NOT NULL AND ms_played IS NOT NULL
                )
                WHERE kind <> 'unknown'
                """,
                [sid, tz],
            )
        # Account-data exports store endTime already in the account's local time.
        if found.get("basic_music"):
            cur.execute(
                f"""
                INSERT INTO staging (sid, ts, lts, ms, kind, track, artist, platform)
                SELECT ?, timezone('UTC', timezone(?, CAST(endTime AS TIMESTAMP))), CAST(endTime AS TIMESTAMP),
                       CAST(msPlayed AS INTEGER), 'track', trackName, artistName, 'unknown'
                FROM read_json({_paths_sql(found["basic_music"])}, format = 'array',
                               columns = {_columns_sql(BASIC_MUSIC_COLUMNS)})
                WHERE endTime IS NOT NULL AND trackName IS NOT NULL
                """,
                [sid, tz],
            )
        if found.get("basic_podcast"):
            cur.execute(
                f"""
                INSERT INTO staging (sid, ts, lts, ms, kind, show_name, episode, platform)
                SELECT ?, timezone('UTC', timezone(?, CAST(endTime AS TIMESTAMP))), CAST(endTime AS TIMESTAMP),
                       CAST(msPlayed AS INTEGER), 'episode', podcastName, episodeName, 'unknown'
                FROM read_json({_paths_sql(found["basic_podcast"])}, format = 'array',
                               columns = {_columns_sql(BASIC_PODCAST_COLUMNS)})
                WHERE endTime IS NOT NULL
                """,
                [sid, tz],
            )
        result.rows_read = cur.execute("SELECT count(*) FROM staging").fetchone()[0]
        before = cur.execute("SELECT count(*) FROM plays WHERE sid = ?", [sid]).fetchone()[0]
        cur.execute(
            """
            INSERT INTO plays
            SELECT DISTINCT s.* FROM staging s
            WHERE NOT EXISTS (
                SELECT 1 FROM plays x
                WHERE x.sid = s.sid AND x.ts = s.ts AND x.ms = s.ms
                  AND x.kind = s.kind
                  AND x.track IS NOT DISTINCT FROM s.track
                  AND x.episode IS NOT DISTINCT FROM s.episode
            )
            """
        )
        after = cur.execute("SELECT count(*) FROM plays WHERE sid = ?", [sid]).fetchone()[0]
        result.rows_added = after - before
        cur.execute(
            """
            INSERT INTO sessions (id, tz, source) VALUES (?, ?, ?)
            ON CONFLICT (id) DO UPDATE SET tz = excluded.tz, source = excluded.source,
                                           updated = now()::TIMESTAMP
            """,
            [sid, tz, source],
        )
        cur.execute("DROP TABLE IF EXISTS staging")
        return result
    finally:
        cur.close()
        shutil.rmtree(tmp, ignore_errors=True)


def touch_session(sid: str) -> None:
    """Note a visit, so only sessions nobody opens expire. Written at most once a day."""
    cur = db.cursor()
    try:
        cur.execute(
            "UPDATE sessions SET seen = now()::TIMESTAMP "
            "WHERE id = ? AND greatest(updated, seen) < now()::TIMESTAMP - to_days(1)",
            [sid],
        )
    except duckdb.TransactionException:
        pass  # a parallel request or upload is writing the same row, which counts as the visit
    finally:
        cur.close()


def delete_expired(days: int) -> int:
    """Delete sessions with no visit or upload for `days` days. Returns how many."""
    cur = db.cursor()
    try:
        stale = cur.execute(
            "SELECT id FROM sessions WHERE greatest(updated, seen) < now()::TIMESTAMP - to_days(?)", [days]
        ).fetchall()
    finally:
        cur.close()
    for (sid,) in stale:
        delete_session(sid)
    return len(stale)


def delete_session(sid: str) -> None:
    cur = db.cursor()
    try:
        cur.execute("DELETE FROM plays WHERE sid = ?", [sid])
        cur.execute("DELETE FROM sessions WHERE id = ?", [sid])
        cur.execute("DELETE FROM fan_hours WHERE sid = ?", [sid])
        cur.execute("DELETE FROM fans WHERE sid = ?", [sid])
        cur.execute("DELETE FROM fan_avatars WHERE sid = ?", [sid])
    finally:
        cur.close()

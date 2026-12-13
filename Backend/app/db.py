"""DuckDB storage.

One process-wide database file holds every session's plays (keyed by `sid`) plus the
shared enrichment caches. Each request gets its own cursor (an independent DuckDB
connection) and materialises two temp tables scoped to that session:

  pa — every music play of the session (all time)
  p  — the plays inside the requested period

so analytics SQL never has to repeat the session/period filter.
"""

from __future__ import annotations

import re
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any, Literal

import duckdb

from .config import settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
    id VARCHAR PRIMARY KEY,
    tz VARCHAR,
    source VARCHAR,
    created TIMESTAMP DEFAULT current_timestamp,
    updated TIMESTAMP DEFAULT current_timestamp, -- last upload
    seen TIMESTAMP                               -- last visit, to the day (see ingest.touch_session)
);
CREATE TABLE IF NOT EXISTS plays (
    sid VARCHAR NOT NULL,
    ts TIMESTAMP NOT NULL,      -- UTC end of play
    lts TIMESTAMP NOT NULL,     -- local end of play (session timezone)
    ms INTEGER NOT NULL,
    kind VARCHAR NOT NULL,      -- track | episode | audiobook
    track VARCHAR,
    artist VARCHAR,
    album VARCHAR,
    track_id VARCHAR,
    show_name VARCHAR,
    episode VARCHAR,
    platform VARCHAR,
    country VARCHAR,
    reason_start VARCHAR,
    reason_end VARCHAR,
    shuffle BOOLEAN,
    skipped BOOLEAN,
    offline BOOLEAN,
    incognito BOOLEAN
);
CREATE TABLE IF NOT EXISTS track_meta (
    track_id VARCHAR PRIMARY KEY,
    isrc VARCHAR,
    popularity INTEGER,
    release_date VARCHAR,
    release_year INTEGER,
    duration_ms INTEGER,
    image VARCHAR,
    preview VARCHAR, -- unused: Deezer preview urls expire, see previews.py
    deezer_id BIGINT,
    danceability DOUBLE,
    energy DOUBLE,
    valence DOUBLE,
    tempo DOUBLE,
    "key" INTEGER,
    "mode" INTEGER,
    acousticness DOUBLE,
    instrumentalness DOUBLE,
    speechiness DOUBLE,
    liveness DOUBLE,
    loudness DOUBLE,
    recco_done BOOLEAN DEFAULT false,
    release_done BOOLEAN DEFAULT false,
    fetched TIMESTAMP DEFAULT current_timestamp
);
CREATE TABLE IF NOT EXISTS artist_meta (
    artist VARCHAR PRIMARY KEY,   -- lower-cased artist name
    image VARCHAR,
    genres VARCHAR[],
    fans INTEGER,
    country VARCHAR,
    fetched TIMESTAMP DEFAULT current_timestamp
);
CREATE TABLE IF NOT EXISTS image_cache (
    "key" VARCHAR PRIMARY KEY,
    url VARCHAR,
    fetched TIMESTAMP DEFAULT current_timestamp
);
-- Spotify preview urls found for a track ("t:<id>") or an album ("al:<artist>::<album>").
-- Unlike Deezer's they don't expire, so each is looked up once.
CREATE TABLE IF NOT EXISTS preview_cache (
    "key" VARCHAR PRIMARY KEY,
    url VARCHAR NOT NULL,
    fetched TIMESTAMP DEFAULT current_timestamp
);
-- Sessions that opted in to fan rankings. nick_fold is unique by app logic, not a UNIQUE
-- index, because DuckDB can't UPDATE a column that an index covers.
CREATE TABLE IF NOT EXISTS fans (
    sid VARCHAR PRIMARY KEY,
    nickname VARCHAR NOT NULL,
    nick_fold VARCHAR NOT NULL,
    joined TIMESTAMP DEFAULT current_timestamp
);
-- Each fan's all-time minutes per artist, so a board never scans every session's plays.
CREATE TABLE IF NOT EXISTS fan_hours (
    sid VARCHAR NOT NULL,
    artist_fold VARCHAR NOT NULL,
    artist VARCHAR NOT NULL,
    minutes DOUBLE NOT NULL,
    PRIMARY KEY (sid, artist_fold)
);
-- Fans' profile pictures, kept in the database so deleting a session takes them too.
CREATE TABLE IF NOT EXISTS fan_avatars (
    sid VARCHAR PRIMARY KEY,
    mime VARCHAR NOT NULL,
    data BLOB NOT NULL,
    updated TIMESTAMP DEFAULT current_timestamp
);
"""

_lock = threading.Lock()
_con: duckdb.DuckDBPyConnection | None = None


def duck_config() -> dict[str, str]:
    cfg = {}
    if settings.duckdb_memory_limit:
        cfg["memory_limit"] = settings.duckdb_memory_limit
    if settings.duckdb_threads:
        cfg["threads"] = str(settings.duckdb_threads)
    return cfg


def connection() -> duckdb.DuckDBPyConnection:
    global _con
    with _lock:
        if _con is None:
            settings.data_dir.mkdir(parents=True, exist_ok=True)
            _con = duckdb.connect(str(settings.db_path), config=duck_config())
            _con.execute(SCHEMA)
            # CREATE TABLE IF NOT EXISTS leaves older files without later columns.
            _con.execute("ALTER TABLE track_meta ADD COLUMN IF NOT EXISTS deezer_id BIGINT")
            _con.execute("ALTER TABLE sessions ADD COLUMN IF NOT EXISTS seen TIMESTAMP")
        return _con


def cursor() -> duckdb.DuckDBPyConnection:
    return connection().cursor()


def close() -> None:
    global _con
    with _lock:
        if _con is not None:
            _con.close()
            _con = None


SID_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")


def valid_sid(sid: str | None) -> bool:
    return bool(sid and SID_RE.match(sid))


# --------------------------------------------------------------------------- periods


@dataclass(frozen=True)
class Period:
    key: str
    label: str
    start: date | None
    end: date | None
    prev_start: date | None = None
    prev_end: date | None = None

    @property
    def is_all(self) -> bool:
        return self.start is None


def data_bounds(cur: duckdb.DuckDBPyConnection, sid: str) -> tuple[date | None, date | None]:
    row = cur.execute(
        "SELECT min(lts)::DATE, max(lts)::DATE FROM plays WHERE sid = ? AND kind = 'track'", [sid]
    ).fetchone()
    return (row[0], row[1]) if row else (None, None)


def parse_period(key: str | None, first: date | None, last: date | None) -> Period:
    """Period keys: all | YYYY | last30 | last90 | last180 | last365 | YYYY-MM-DD_YYYY-MM-DD.

    Relative windows are anchored on the last day with data, not today, so an old
    export still shows something meaningful.
    """
    key = (key or "all").strip().lower()
    anchor = last or date.today()
    if key in ("", "all") or first is None:
        return Period("all", "All time", None, None)
    if re.fullmatch(r"\d{4}", key):
        y = int(key)
        return Period(key, key, date(y, 1, 1), date(y, 12, 31), date(y - 1, 1, 1), date(y - 1, 12, 31))
    m = re.fullmatch(r"last(\d{1,4})", key)
    if m:
        n = int(m.group(1))
        start = anchor - timedelta(days=n - 1)
        return Period(
            key,
            f"Last {n} days",
            start,
            anchor,
            start - timedelta(days=n),
            start - timedelta(days=1),
        )
    m = re.fullmatch(r"(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})", key)
    if m:
        s, e = date.fromisoformat(m.group(1)), date.fromisoformat(m.group(2))
        if e < s:
            s, e = e, s
        n = (e - s).days + 1
        return Period(
            key,
            f"{s:%b %d, %Y} – {e:%b %d, %Y}",
            s,
            e,
            s - timedelta(days=n),
            s - timedelta(days=1),
        )
    return Period("all", "All time", None, None)


# --------------------------------------------------------------------------- query context


# Spotify exports can spell one artist several ways (e.g. "GIVĒON" and "Giveon"); plays
# whose artist names only differ by case/accents/spacing are merged under the spelling
# used most, so every query sees a single artist.
def fold_sql(expr: str) -> str:
    return f"lower(strip_accents(trim(regexp_replace({expr}, '\\s+', ' ', 'g'))))"


ARTIST_FOLD = fold_sql("artist")


Mode = Literal["raw", "weighted"]

SKIP_SQL = "(coalesce(skipped, false) OR (reason_end = 'fwdbtn' AND ms < 30000))"
PICKED_SQL = "coalesce(reason_start IN ('clickrow', 'playbtn', 'backbtn'), false)"
# How much a play says about taste: a song you started yourself counts fully, one that came next
# in an album/playlist you started counts half, one shuffle served a quarter, a skip nothing.
# The top lists barely move when these values change a lot, so they are not finely tuned.
PICK_WEIGHT_SQL = f"""(CASE WHEN {SKIP_SQL} OR ms < 30000 THEN 0.0
    WHEN {PICKED_SQL} THEN 1.0
    WHEN coalesce(shuffle, false) THEN 0.25
    ELSE 0.5 END)::DOUBLE"""


def play_columns(mode: Mode) -> str:
    # Raw keeps `weight` an INTEGER 1 and `mins` untouched, so every sum over them returns exactly
    # what count(*) and sum(mins) returned before weighting existed.
    weighted = mode == "weighted"
    return f"""
    *,
    coalesce(track_id, lower(artist) || '::' || lower(track)) AS tkey,
    lower(artist) || '::' || lower(coalesce(album, '')) AS akey,
    lower(artist) AS artist_key,
    {"ms / 60000.0 * " + PICK_WEIGHT_SQL if weighted else "ms / 60000.0"} AS mins,
    ms / 60000.0 AS raw_mins,
    {PICK_WEIGHT_SQL} AS pw,
    {PICK_WEIGHT_SQL if weighted else "1"} AS weight,
    {PICKED_SQL} AS picked,
    ms >= 30000 AS counted,
    {SKIP_SQL} AS skip,
    CAST(lts AS DATE) AS d,
    hour(lts) AS h,
    isodow(lts) AS dow
"""


class Ctx:
    """A cursor with `pa` (all-time) and `p` (period) temp tables for one session."""

    def __init__(
        self, cur: duckdb.DuckDBPyConnection, sid: str, period: Period, first, last, mode: Mode = "raw"
    ):
        self.cur = cur
        self.sid = sid
        self.period = period
        self.mode = mode
        self.first = first
        self.last = last

    def rows(self, sql: str, params: list[Any] | None = None) -> list[dict[str, Any]]:
        res = self.cur.execute(sql, params or [])
        cols = [c[0] for c in res.description]
        return [dict(zip(cols, r, strict=True)) for r in res.fetchall()]

    def row(self, sql: str, params: list[Any] | None = None) -> dict[str, Any]:
        r = self.rows(sql, params)
        return r[0] if r else {}

    def val(self, sql: str, params: list[Any] | None = None) -> Any:
        r = self.cur.execute(sql, params or []).fetchone()
        return r[0] if r else None

    def scoped(self, start: date | None, end: date | None, name: str) -> None:
        """Materialise another period table (e.g. the previous period) as `name`."""
        if start is None:
            self.cur.execute(f"CREATE OR REPLACE TEMP TABLE {name} AS SELECT * FROM pa")
        else:
            self.cur.execute(
                f"CREATE OR REPLACE TEMP TABLE {name} AS SELECT * FROM pa WHERE d BETWEEN ? AND ?",
                [start, end],
            )


@contextmanager
def session_ctx(sid: str, period_key: str | None = None, mode: Mode = "raw") -> Iterator[Ctx]:
    if not valid_sid(sid):
        raise ValueError("invalid session id")
    cur = cursor()
    try:
        first, last = data_bounds(cur, sid)
        period = parse_period(period_key, first, last)
        cur.execute(
            f"""
            CREATE OR REPLACE TEMP TABLE pa AS
            WITH raw AS (
                SELECT *, {ARTIST_FOLD} AS fold FROM plays
                WHERE sid = ? AND kind = 'track' AND track IS NOT NULL
            ),
            canon AS (  -- most-played spelling of each artist
                SELECT fold, arg_max(artist, n) AS name
                FROM (SELECT fold, artist, count(*) AS n FROM raw GROUP BY ALL) GROUP BY fold
            )
            SELECT {play_columns(mode)}
            FROM (SELECT raw.* EXCLUDE (fold) REPLACE (coalesce(canon.name, raw.artist) AS artist)
                  FROM raw LEFT JOIN canon USING (fold))
            ORDER BY ts
            """,
            [sid],
        )
        ctx = Ctx(cur, sid, period, first, last, mode)
        ctx.scoped(period.start, period.end, "p")
        yield ctx
    finally:
        cur.close()

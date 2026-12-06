from __future__ import annotations

from typing import Any
from urllib.parse import urlencode

from ..db import Ctx

KINDS = ("artists", "tracks", "albums")


def img_track(track_id: str | None, artist: str | None, name: str | None) -> str:
    q = {k: v for k, v in {"id": track_id, "artist": artist, "name": name}.items() if v}
    return "/api/img/track?" + urlencode(q)


# Bump when the artist/album image lookup changes, so browsers drop cached redirects.
IMG_VERSION = "2"


def img_artist(name: str | None) -> str | None:
    return "/api/img/artist?" + urlencode({"name": name, "v": IMG_VERSION}) if name else None


def img_album(artist: str | None, album: str | None, track_id: str | None = None) -> str | None:
    if not artist or not album:
        return None
    q = {"artist": artist, "album": album}
    if track_id:
        q["id"] = track_id
    q["v"] = IMG_VERSION
    return "/api/img/album?" + urlencode(q)


def with_image(kind: str, row: dict[str, Any]) -> dict[str, Any]:
    if not row:
        return row
    if kind in ("artist", "artists"):
        row["image"] = img_artist(row.get("artist") or row.get("name"))
    elif kind in ("album", "albums"):
        row["image"] = img_album(row.get("artist"), row.get("album") or row.get("name"), row.get("track_id"))
    else:
        row["image"] = img_track(row.get("track_id"), row.get("artist"), row.get("track") or row.get("name"))
    return row


def key_sql(kind: str) -> str:
    return {"artists": "artist_key", "tracks": "tkey", "albums": "akey"}[kind]


def group_select(kind: str) -> str:
    """Columns describing an entity, for use with GROUP BY key_sql(kind)."""
    if kind == "artists":
        return "mode(artist) AS name, mode(artist) AS artist, NULL AS track_id"
    if kind == "albums":
        return "mode(album) AS name, mode(artist) AS artist, mode(track_id) AS track_id"
    return "mode(track) AS name, mode(artist) AS artist, mode(album) AS album, mode(track_id) AS track_id"


def entity_id(kind: str, row: dict[str, Any]) -> str:
    """URL-safe identifier used by the frontend detail pages."""
    if kind == "artists":
        return row.get("artist") or row.get("name") or ""
    if kind == "albums":
        return f"{row.get('artist')}::{row.get('name') or row.get('album')}"
    return row.get("k") or row.get("tkey") or row.get("track_id") or ""


def pct(a: float | None, b: float | None) -> float | None:
    if a is None or not b:
        return None
    return round((a - b) / b * 100, 1)


def wavg(col: str, where: str = "true") -> str:
    """Minutes-weighted average of a track_meta column."""
    return f"sum({col} * mins) FILTER (WHERE {col} IS NOT NULL AND {where}) / nullif(sum(mins) FILTER (WHERE {col} IS NOT NULL AND {where}), 0)"


def totals(ctx: Ctx, table: str = "p") -> dict[str, Any]:
    return ctx.row(
        f"""
        SELECT count(*) AS plays,
               coalesce(sum(weight) FILTER (WHERE counted), 0) AS streams,
               coalesce(sum(mins), 0) AS minutes,
               coalesce(sum(raw_mins), 0) AS raw_minutes,
               count(DISTINCT tkey) AS tracks,
               count(DISTINCT artist_key) AS artists,
               count(DISTINCT akey) AS albums,
               count(DISTINCT d) AS active_days,
               avg(skip::INT) AS skip_rate,
               avg(shuffle::INT) AS shuffle_rate,
               min(d) AS first_day,
               max(d) AS last_day
        FROM {table}
        """
    )


def ensure_meta_view(ctx: Ctx) -> None:
    """`pm` = period plays joined with track & artist metadata."""
    ctx.cur.execute(
        """
        CREATE OR REPLACE TEMP VIEW pm AS
        SELECT p.*, m.popularity, m.release_year, m.release_date, m.danceability, m.energy, m.valence,
               m.tempo, m."key" AS musical_key, m."mode" AS musical_mode, m.acousticness,
               m.instrumentalness, m.speechiness, m.liveness, m.loudness, am.genres
        FROM p
        LEFT JOIN track_meta m ON m.track_id = p.track_id
        LEFT JOIN artist_meta am ON am.artist = p.artist_key
        """
    )


def ensure_sessions(ctx: Ctx) -> None:
    """`sess` = listening sessions (a gap of 30+ minutes starts a new one)."""
    ctx.cur.execute(
        """
        CREATE OR REPLACE TEMP TABLE sess AS
        WITH x AS (
            SELECT *, lag(ts) OVER (ORDER BY ts) AS prev_ts FROM p
        ), s AS (
            SELECT *, sum(CASE WHEN prev_ts IS NULL
                               OR ts - to_milliseconds(ms) - prev_ts > INTERVAL 30 MINUTE
                          THEN 1 ELSE 0 END) OVER (ORDER BY ts) AS session_no
            FROM x
        )
        SELECT session_no,
               min(lts - to_milliseconds(ms)) AS started,
               max(lts) AS ended,
               date_diff('second', min(lts - to_milliseconds(ms)), max(lts)) / 60.0 AS wall_minutes,
               sum(raw_mins) AS minutes,
               count(*) AS plays,
               mode(artist) AS top_artist
        FROM s GROUP BY session_no
        """
    )

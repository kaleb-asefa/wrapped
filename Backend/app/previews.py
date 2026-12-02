"""30-second song previews from Deezer, resolved when someone presses play.

Deezer signs preview urls with an expiry (`?hdnea=exp=<unix time>~…`) about 15 minutes out, so
a url saved at enrichment time is dead by the time anyone plays it. Only the Deezer track id is stored
(`track_meta.deezer_id`); the url is fetched fresh and kept in memory until shortly before it
expires.
"""

from __future__ import annotations

import asyncio
import re
import time
from collections.abc import Awaitable, Callable
from typing import Any

from . import db
from .enrich import deezer_track, fold
from .images import _played_track_id
from .net import get_json

MISS_TTL = 3600.0  # retry tracks without a preview after an hour (Deezer may have been down)
NO_EXP_TTL = 3600.0  # urls without a visible expiry
MARGIN = 120.0  # stop handing out a url this long before it expires
_EXP = re.compile(r"exp=(\d+)")

# "t:<track id>" or "al:<artist>::<album>" -> (url or None for a miss, time it stops being served)
_mem: dict[str, tuple[str | None, float]] = {}
_inflight: dict[str, asyncio.Future] = {}


def _played(track_id: str) -> tuple[int | None, str | None, str, str] | None:
    """(deezer_id, isrc, artist, title) for a track someone played, else None, so the endpoint
    can't be used to look up arbitrary songs."""
    cur = db.cursor()
    try:
        return cur.execute(
            """
            SELECT any_value(m.deezer_id), any_value(m.isrc), mode(p.artist), mode(p.track)
            FROM plays p LEFT JOIN track_meta m USING (track_id)
            WHERE p.track_id = ? AND p.kind = 'track'
            HAVING count(*) > 0
            """,
            [track_id],
        ).fetchone()
    finally:
        cur.close()


def _save_deezer_id(track_id: str, deezer_id: int) -> None:
    cur = db.cursor()
    try:
        cur.execute(
            "INSERT INTO track_meta (track_id, deezer_id) VALUES (?, ?) "
            "ON CONFLICT (track_id) DO UPDATE SET deezer_id = excluded.deezer_id",
            [track_id, deezer_id],
        )
    finally:
        cur.close()


def _until(url: str | None, now: float) -> float:
    if not url:
        return now + MISS_TTL
    m = _EXP.search(url)
    return int(m.group(1)) - MARGIN if m else now + NO_EXP_TTL


async def _deezer_data(track_id: str) -> dict[str, Any] | None:
    """The Deezer track for a track someone played (fetched fresh, so its preview url is live)."""
    row = await asyncio.to_thread(_played, track_id)
    if not row:
        return None
    deezer_id, isrc, artist, title = row
    if deezer_id:
        return await get_json("deezer", f"https://api.deezer.com/track/{deezer_id}")
    # Tracks enriched before ids were stored, or never enriched.
    data = await deezer_track(isrc, artist, title)
    if data:
        await asyncio.to_thread(_save_deezer_id, track_id, int(data["id"]))
    return data


def _most_popular(tracks: list[dict[str, Any]]) -> str | None:
    """Preview of the album track with the highest Deezer rank; ties go to the earlier track."""
    playable = [t for t in tracks if t.get("preview")]
    if not playable:
        return None
    best = min(
        playable,
        key=lambda t: (-int(t.get("rank") or 0), t.get("disk_number") or 0, t.get("track_position") or 0),
    )
    return best["preview"]


async def _resolve(key: str, fetch: Callable[[], Awaitable[str | None]]) -> tuple[str, float] | None:
    """A playable preview url and the seconds it stays valid, or None when there is none."""
    now = time.time()
    hit = _mem.get(key)
    if hit and hit[1] > now:
        return (hit[0], hit[1] - now) if hit[0] else None
    if key in _inflight:
        url = await _inflight[key]
    else:
        fut: asyncio.Future = asyncio.get_running_loop().create_future()
        _inflight[key] = fut
        url = None
        try:
            url = await fetch()
        except Exception:  # a failed lookup counts as a miss and is retried after MISS_TTL
            url = None
        finally:
            _mem[key] = (url, _until(url, now))
            fut.set_result(url)
            _inflight.pop(key, None)
    until = _mem.get(key, (None, 0.0))[1]
    return (url, until - now) if url and until > now else None


async def track_preview(track_id: str) -> tuple[str, float] | None:
    async def fetch():
        return ((await _deezer_data(track_id)) or {}).get("preview") or None

    return await _resolve(f"t:{track_id}", fetch)


async def album_preview(artist: str, album: str) -> tuple[str, float] | None:
    """The album's most popular song on Deezer, which the user may never have played; the
    album itself is found through a track they did play from it."""

    async def fetch():
        track_id = await asyncio.to_thread(_played_track_id, artist, album)
        if not track_id:
            return None
        data = await _deezer_data(track_id)
        if not data:
            return None
        album_id = (data.get("album") or {}).get("id")
        if album_id:
            listing = await get_json(
                "deezer", f"https://api.deezer.com/album/{album_id}/tracks", {"limit": 100}
            )
            url = _most_popular((listing or {}).get("data") or [])
            if url:
                return url
        return data.get("preview") or None

    return await _resolve(f"al:{fold(artist)}::{album.lower()}", fetch)

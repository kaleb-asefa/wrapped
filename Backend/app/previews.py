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

from . import db
from .enrich import deezer_track
from .net import get_json

MISS_TTL = 3600.0  # retry tracks without a preview after an hour (Deezer may have been down)
NO_EXP_TTL = 3600.0  # urls without a visible expiry
MARGIN = 120.0  # stop handing out a url this long before it expires
_EXP = re.compile(r"exp=(\d+)")

# track id -> (url or None for a miss, time it stops being served)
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


async def _fetch(track_id: str) -> str | None:
    row = await asyncio.to_thread(_played, track_id)
    if not row:
        return None
    deezer_id, isrc, artist, title = row
    if deezer_id:
        data = await get_json("deezer", f"https://api.deezer.com/track/{deezer_id}")
    else:
        # Tracks enriched before ids were stored, or never enriched.
        data = await deezer_track(isrc, artist, title)
        if data:
            await asyncio.to_thread(_save_deezer_id, track_id, int(data["id"]))
    return (data or {}).get("preview") or None


async def track_preview(track_id: str) -> tuple[str, float] | None:
    """A playable preview url and the seconds it stays valid, or None when there is none."""
    now = time.time()
    hit = _mem.get(track_id)
    if hit and hit[1] > now:
        return (hit[0], hit[1] - now) if hit[0] else None
    if track_id in _inflight:
        url = await _inflight[track_id]
    else:
        fut: asyncio.Future = asyncio.get_running_loop().create_future()
        _inflight[track_id] = fut
        url = None
        try:
            url = await _fetch(track_id)
        except Exception:  # a failed lookup counts as a miss and is retried after MISS_TTL
            url = None
        finally:
            _mem[track_id] = (url, _until(url, now))
            fut.set_result(url)
            _inflight.pop(track_id, None)
    until = _mem.get(track_id, (None, 0.0))[1]
    return (url, until - now) if url and until > now else None

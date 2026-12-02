"""30-second song previews, resolved when someone presses play (or the story loads ahead).

Spotify first: its embed pages carry a preview url for the exact track id, served from a fast
CDN and stable for good, so a hit is saved in `preview_cache` and never looked up again.
Deezer is the fallback. Its CDN is slow from some places (minutes for one clip) and it signs
preview urls with an expiry about 15 minutes out (`?hdnea=exp=<unix time>~…`), so only the
Deezer track id is stored (`track_meta.deezer_id`) and its url is kept in memory until
shortly before it expires.
"""

from __future__ import annotations

import asyncio
import json
import re
import time
from collections.abc import Awaitable, Callable
from typing import Any

from . import db
from .enrich import SPOTIFY_ID, base_title, deezer_track, fold
from .images import _og, _played_track_id
from .net import get_json, get_text

# Retry songs without a preview after a few minutes: a miss is often just a lookup that timed
# out, and an hour of silence for the user's top song is worse than a repeated lookup.
MISS_TTL = 300.0
NO_EXP_TTL = 3600.0  # urls without a visible expiry (Spotify's), in memory before the DB
MARGIN = 120.0  # stop handing out a url this long before it expires
# open.spotify.com is slow from some places and a timeout drops to Deezer's far slower CDN.
SPOTIFY_RETRIES = 3
_EXP = re.compile(r"exp=(\d+)")
_NEXT_DATA = re.compile(r'<script id="__NEXT_DATA__" type="application/json">(.*?)</script>', re.S)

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


def _stored(key: str) -> str | None:
    cur = db.cursor()
    try:
        row = cur.execute('SELECT url FROM preview_cache WHERE "key" = ?', [key]).fetchone()
        return row[0] if row else None
    finally:
        cur.close()


def _store(key: str, url: str) -> None:
    cur = db.cursor()
    try:
        cur.execute(
            'INSERT INTO preview_cache ("key", url, fetched) VALUES (?, ?, now()::TIMESTAMP) '
            'ON CONFLICT ("key") DO UPDATE SET url = excluded.url, fetched = excluded.fetched',
            [key, url],
        )
    finally:
        cur.close()


def _until(url: str | None, now: float) -> float:
    if not url:
        return now + MISS_TTL
    m = _EXP.search(url)
    # A Deezer url is only the fallback when Spotify didn't answer in time, so ask Spotify
    # again soon rather than handing out the slow one until it expires.
    return min(int(m.group(1)) - MARGIN, now + MISS_TTL) if m else now + NO_EXP_TTL


def _embed(page: str | None) -> dict[str, Any] | None:
    """The entity (track or album) described by a Spotify embed page."""
    m = _NEXT_DATA.search(page or "")
    if not m:
        return None
    try:
        return json.loads(m.group(1))["props"]["pageProps"]["state"]["data"]["entity"]
    except (ValueError, KeyError, TypeError):
        return None


def _preview_of(entity: dict[str, Any]) -> str | None:
    return (entity.get("audioPreview") or {}).get("url") or None


async def _spotify_track(track_id: str) -> str | None:
    if not SPOTIFY_ID.match(track_id):
        return None
    entity = _embed(
        await get_text("spotify", f"https://open.spotify.com/embed/track/{track_id}", retries=SPOTIFY_RETRIES)
    )
    return _preview_of(entity) if entity else None


async def _spotify_album(track_id: str) -> list[dict[str, Any]]:
    """The album of a played track, as Spotify lists it: {id, title, preview} per track."""
    if not SPOTIFY_ID.match(track_id):
        return []
    tags = _og(
        await get_text("spotify", f"https://open.spotify.com/track/{track_id}", retries=SPOTIFY_RETRIES)
    )
    album = next((v.rsplit("/", 1)[-1] for k, v in tags if k == "music:album"), None)
    if not album:
        return []
    entity = _embed(
        await get_text("spotify", f"https://open.spotify.com/embed/album/{album}", retries=SPOTIFY_RETRIES)
    )
    return [
        {"id": (t.get("uri") or "").rsplit(":", 1)[-1], "title": t.get("title"), "preview": _preview_of(t)}
        for t in (entity or {}).get("trackList") or []
    ]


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


def _by_popularity(tracks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Album tracks by Deezer rank, most popular first; ties go to the earlier track."""
    return sorted(
        tracks,
        key=lambda t: (-int(t.get("rank") or 0), t.get("disk_number") or 0, t.get("track_position") or 0),
    )


async def _deezer_album(data: dict[str, Any]) -> list[dict[str, Any]]:
    album_id = (data.get("album") or {}).get("id")
    if not album_id:
        return []
    listing = await get_json("deezer", f"https://api.deezer.com/album/{album_id}/tracks", {"limit": 100})
    return _by_popularity((listing or {}).get("data") or [])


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
            url = await asyncio.to_thread(_stored, key) or await fetch()
        except Exception:  # a failed lookup counts as a miss and is retried after MISS_TTL
            url = None
        finally:
            _mem[key] = (url, _until(url, now))
            fut.set_result(url)
            _inflight.pop(key, None)
    until = _mem.get(key, (None, 0.0))[1]
    return (url, until - now) if url and until > now else None


async def track_preview(track_id: str) -> tuple[str, float] | None:
    key = f"t:{track_id}"

    async def fetch():
        if not await asyncio.to_thread(_played, track_id):
            return None
        url = await _spotify_track(track_id)
        if url:
            await asyncio.to_thread(_store, key, url)
            return url
        return ((await _deezer_data(track_id)) or {}).get("preview") or None

    return await _resolve(key, fetch)


async def album_preview(artist: str, album: str) -> tuple[str, float] | None:
    """The album's most popular song (by Deezer rank), which the user may never have played; the
    album itself is found through a track they did play from it."""
    key = f"al:{fold(artist)}::{album.lower()}"

    async def fetch():
        track_id = await asyncio.to_thread(_played_track_id, artist, album)
        if not track_id:
            return None
        spotify, data = await asyncio.gather(_spotify_album(track_id), _deezer_data(track_id))
        ranked = await _deezer_album(data) if data else []
        if spotify:
            by_title = {base_title(t["title"]): t for t in spotify if t["preview"]}
            played = next((t for t in spotify if t["id"] == track_id and t["preview"]), None)
            famous = next(
                (by_title[b] for t in ranked if (b := base_title(t.get("title"))) in by_title), None
            )
            if famous:
                await asyncio.to_thread(_store, key, famous["preview"])
                return famous["preview"]
            # Without Deezer's ranking, the user's own track stands in, but only until Deezer
            # answers again, so it isn't saved.
            if played:
                return played["preview"]
        best = next((t["preview"] for t in ranked if t.get("preview")), None)
        return best or (data or {}).get("preview") or None

    return await _resolve(key, fetch)

"""Resolve cover art / artist photos lazily and cache the result.

The frontend simply uses `<img src="/api/img/...">`; the endpoint answers with a
302 to the CDN url (Spotify oEmbed thumbnail or Deezer art) or 404 when nothing
was found, letting the UI fall back to a generated gradient tile.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta

from . import db
from .enrich import SPOTIFY_ID
from .net import get_json

MISS_RETRY = timedelta(days=3)
_mem: dict[str, str] = {}
_inflight: dict[str, asyncio.Future] = {}


def _cached(key: str) -> str | None:
    """'' = known miss, None = unknown."""
    if key in _mem:
        return _mem[key]
    cur = db.cursor()
    try:
        row = cur.execute('SELECT url, fetched FROM image_cache WHERE "key" = ?', [key]).fetchone()
    finally:
        cur.close()
    if not row:
        return None
    url, fetched = row
    if not url and fetched and datetime.now() - fetched > MISS_RETRY:
        return None
    _mem[key] = url or ""
    return _mem[key]


def _store(key: str, url: str | None) -> None:
    _mem[key] = url or ""
    cur = db.cursor()
    try:
        cur.execute(
            'INSERT INTO image_cache ("key", url, fetched) VALUES (?, ?, now()::TIMESTAMP) '
            'ON CONFLICT ("key") DO UPDATE SET url = excluded.url, fetched = excluded.fetched',
            [key, url or ""],
        )
    finally:
        cur.close()


def _meta_image(sql: str, param: str) -> str | None:
    cur = db.cursor()
    try:
        row = cur.execute(sql, [param]).fetchone()
        return row[0] if row and row[0] else None
    finally:
        cur.close()


async def _resolve(key: str, fetch) -> str | None:
    hit = await asyncio.to_thread(_cached, key)
    if hit is not None:
        return hit or None
    if key in _inflight:
        return await _inflight[key]
    fut: asyncio.Future = asyncio.get_running_loop().create_future()
    _inflight[key] = fut
    try:
        url = await fetch()
        await asyncio.to_thread(_store, key, url)
        fut.set_result(url)
        return url
    except Exception:
        fut.set_result(None)
        return None
    finally:
        _inflight.pop(key, None)


async def _deezer_first(path: str, q: str, field: str) -> str | None:
    data = await get_json("deezer", f"https://api.deezer.com/search/{path}", {"q": q, "limit": 1})
    hit = ((data or {}).get("data") or [None])[0]
    if not hit:
        return None
    if path == "track":
        return (hit.get("album") or {}).get(field)
    url = hit.get(field)
    return url if url and "/artist//" not in url and "/cover//" not in url else None


async def track_image(track_id: str | None, artist: str | None, name: str | None) -> str | None:
    key = f"t:{track_id or (artist or '').lower() + '::' + (name or '').lower()}"

    async def fetch():
        if track_id:
            meta = await asyncio.to_thread(
                _meta_image, "SELECT image FROM track_meta WHERE track_id = ?", track_id
            )
            if meta:
                return meta
            if SPOTIFY_ID.match(track_id):
                data = await get_json(
                    "spotify", "https://open.spotify.com/oembed", {"url": f"spotify:track:{track_id}"}
                )
                if data and data.get("thumbnail_url"):
                    return data["thumbnail_url"]
        if artist and name:
            return await _deezer_first("track", f'artist:"{artist}" track:"{name}"', "cover_big")
        return None

    return await _resolve(key, fetch)


async def artist_image(name: str) -> str | None:
    key = f"a:{name.lower()}"

    async def fetch():
        meta = await asyncio.to_thread(
            _meta_image, "SELECT image FROM artist_meta WHERE artist = ?", name.lower()
        )
        if meta:
            return meta
        data = await get_json("deezer", "https://api.deezer.com/search/artist", {"q": name, "limit": 3})
        for a in (data or {}).get("data", []) or []:
            if a.get("name", "").lower() == name.lower():
                pic = a.get("picture_big")
                return pic if pic and "/artist//" not in pic else None
        return None

    return await _resolve(key, fetch)


async def album_image(artist: str, album: str, track_id: str | None = None) -> str | None:
    key = f"al:{artist.lower()}::{album.lower()}"

    async def fetch():
        url = await _deezer_first("album", f'artist:"{artist}" album:"{album}"', "cover_big")
        if url:
            return url
        if track_id:
            return await track_image(track_id, None, None)
        return None

    return await _resolve(key, fetch)

"""Resolve cover art / artist photos lazily and cache the result.

The frontend simply uses `<img src="/api/img/...">`; the endpoint answers with a
302 to the CDN url (Spotify oEmbed thumbnail or Deezer art) or 404 when nothing
was found, letting the UI fall back to a generated gradient tile.
"""

from __future__ import annotations

import asyncio
import html
import re
from datetime import datetime, timedelta

from . import db
from .enrich import SPOTIFY_ID, fold
from .net import get_json, get_text

MISS_RETRY = timedelta(days=3)

# Size codes in Spotify CDN image ids: covers come as 64/300/640 px, artist photos as
# 160/320/640 px. Deezer encodes the size in the path and serves up to 1000 px.
_SPOTIFY_COVER = re.compile(r"/image/ab67616d0000(?:4851|1e02)")
_SPOTIFY_ARTIST = re.compile(r"/image/ab676161(?:0000f178|00005174)")
_DEEZER_SIZE = re.compile(r"/\d+x\d+-000000-\d+-0-0\.jpg$")


def hires(url: str) -> str | None:
    """The largest variant of a cached CDN image url, or None when it already is the largest.

    Only the export proxy (`?raw=1`) uses it: the UI shows small tiles, but a share image draws
    covers several hundred pixels wide, and the cached thumbnails are 300-500 px.
    """
    big = _SPOTIFY_COVER.sub("/image/ab67616d0000b273", url)
    big = _SPOTIFY_ARTIST.sub("/image/ab6761610000e5eb", big)
    big = _DEEZER_SIZE.sub("/1000x1000-000000-80-0-0.jpg", big)
    return big if big != url else None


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


def _played_track_id(artist: str, album: str | None = None) -> str | None:
    """Most-played Spotify track id for an artist (optionally within one album).

    Names in the export come straight from Spotify, so a track the user actually
    played pins down the exact artist / album, unlike a name search.
    """
    sql = (
        "SELECT track_id FROM plays WHERE kind = 'track' AND length(track_id) = 22 "
        "AND lower(strip_accents(artist)) = lower(strip_accents(?))"
    )
    params = [artist]
    if album is not None:
        sql += " AND lower(album) = lower(?)"
        params.append(album)
    cur = db.cursor()
    try:
        row = cur.execute(sql + " GROUP BY 1 ORDER BY count(*) DESC LIMIT 1", params).fetchone()
        return row[0] if row else None
    finally:
        cur.close()


_META = re.compile(r'<meta\s+(?:name|property)="([^"]+)"\s+content="([^"]*)"')


def _og(page: str | None) -> list[tuple[str, str]]:
    return [(k, html.unescape(v)) for k, v in _META.findall(page or "")]


async def _spotify_cover(track_id: str) -> str | None:
    if not SPOTIFY_ID.match(track_id):
        return None
    data = await get_json("spotify", "https://open.spotify.com/oembed", {"url": f"spotify:track:{track_id}"})
    return (data or {}).get("thumbnail_url") or None


async def _spotify_artist_photo(track_id: str, name: str) -> str | None:
    """Spotify artist id via the track page's music:musician tags, then that artist's og:image."""
    if not SPOTIFY_ID.match(track_id):
        return None
    tags = _og(await get_text("spotify", f"https://open.spotify.com/track/{track_id}"))
    ids = [v.rsplit("/", 1)[-1] for k, v in tags if k == "music:musician"]
    desc = next((v for k, v in tags if k == "music:musician_description"), "")
    if not ids:
        return None
    names = [n.strip() for n in desc.split(",")]
    artist_id = ids[0]
    if len(names) == len(ids):
        artist_id = next((i for i, n in zip(ids, names, strict=True) if fold(n) == fold(name)), ids[0])
    tags = _og(await get_text("spotify", f"https://open.spotify.com/artist/{artist_id}"))
    return next((v for k, v in tags if k == "og:image" and v), None)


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


async def _deezer_search(path: str, q: str, field: str, artist: str | None, title: str | None) -> str | None:
    """First Deezer search hit whose artist (and title) actually match — the search is
    fuzzy and happily returns unrelated results, so an unchecked first hit is often wrong."""
    data = await get_json("deezer", f"https://api.deezer.com/search/{path}", {"q": q, "limit": 10})
    for hit in (data or {}).get("data") or []:
        if artist and fold((hit.get("artist") or {}).get("name")) != fold(artist):
            continue
        if title and fold(hit.get("title")) != fold(title):
            continue
        url = (hit.get("album") or {}).get(field) if path == "track" else hit.get(field)
        if url and "/artist//" not in url and "/cover//" not in url:
            return url
    return None


async def track_image(track_id: str | None, artist: str | None, name: str | None) -> str | None:
    key = f"t:{track_id or (artist or '').lower() + '::' + (name or '').lower()}"

    async def fetch():
        if track_id:
            meta = await asyncio.to_thread(
                _meta_image, "SELECT image FROM track_meta WHERE track_id = ?", track_id
            )
            if meta:
                return meta
            url = await _spotify_cover(track_id)
            if url:
                return url
        if artist and name:
            return await _deezer_search(
                "track", f'artist:"{artist}" track:"{name}"', "cover_big", artist, None
            )
        return None

    return await _resolve(key, fetch)


# Cache keys carry a version so images resolved by older, less exact lookups are re-fetched.
async def artist_image(name: str) -> str | None:
    key = f"a2:{fold(name)}"

    async def fetch():
        track_id = await asyncio.to_thread(_played_track_id, name)
        if track_id:
            url = await _spotify_artist_photo(track_id, name)
            if url:
                return url
        meta = await asyncio.to_thread(
            _meta_image, "SELECT image FROM artist_meta WHERE artist = ?", name.lower()
        )
        if meta:
            return meta
        data = await get_json("deezer", "https://api.deezer.com/search/artist", {"q": name, "limit": 5})
        for a in (data or {}).get("data", []) or []:
            if fold(a.get("name")) == fold(name):
                pic = a.get("picture_big")
                return pic if pic and "/artist//" not in pic else None
        return None

    return await _resolve(key, fetch)


async def album_image(artist: str, album: str, track_id: str | None = None) -> str | None:
    key = f"al2:{fold(artist)}::{album.lower()}"

    async def fetch():
        # The cover of a track the user played from this album is the album cover.
        tid = await asyncio.to_thread(_played_track_id, artist, album) or track_id
        if tid:
            url = await _spotify_cover(tid)
            if url:
                return url
        url = await _deezer_search("album", f'artist:"{artist}" album:"{album}"', "cover_big", artist, album)
        if url:
            return url
        if tid:
            return await track_image(tid, None, None)
        return None

    return await _resolve(key, fetch)

"""Background enrichment of a session's library with free public metadata.

  ReccoBeats   → audio features (energy, valence, tempo, key …) + Spotify popularity + ISRC
  Deezer       → release dates, BPM, cover art, Deezer ids (for previews), artist photos & fan counts
  MusicBrainz  → artist genres (community tags)

Everything lands in the shared `track_meta` / `artist_meta` tables, so a track or
artist is only ever fetched once no matter how many sessions contain it.
"""

from __future__ import annotations

import asyncio
import logging
import re
import unicodedata
from typing import Any

from . import db
from .config import settings
from .net import get_json

log = logging.getLogger("wrapped.enrich")

STATUS: dict[str, dict[str, Any]] = {}
_TASKS: dict[str, asyncio.Task] = {}

SPOTIFY_ID = re.compile(r"^[A-Za-z0-9]{22}$")


def fold(name: str | None) -> str:
    """Accent/case-insensitive form of a name, so 'GIVĒON' and 'Giveon' compare equal."""
    s = unicodedata.normalize("NFKD", name or "")
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(s.casefold().split())


TAG_BLACKLIST = {
    "seen live",
    "favorites",
    "favourite",
    "british",
    "american",
    "english",
    "usa",
    "uk",
    "us",
    "female vocalists",
    "male vocalists",
    "female vocalist",
    "male vocalist",
    "singer-songwriter",
    "canadian",
    "australian",
    "french",
    "german",
    "swedish",
    "irish",
    "scottish",
    "korean",
    "japanese",
    "nigerian",
    "african",
    "ethiopian",
    "spanish",
    "italian",
    "brazilian",
    "mexican",
    "awesome",
    "beautiful",
    "love",
    "cool",
    "under 2000 listeners",
    "producer",
    "rapper",
    "dj",
    "composer",
    "multiple ies",
    "fixme",
    "parody",
}
DECADE = re.compile(r"^(\d0s|\d{4}s?|\d0's)$")


def status(sid: str) -> dict[str, Any]:
    return STATUS.get(sid, {"state": "idle", "stage": None, "done": 0, "total": 0})


def start(sid: str) -> None:
    if not settings.enrich_enabled:
        return
    task = _TASKS.get(sid)
    if task and not task.done():
        return
    STATUS[sid] = {"state": "running", "stage": "queued", "done": 0, "total": 0}
    _TASKS[sid] = asyncio.create_task(_run(sid))


async def _run(sid: str) -> None:
    st = STATUS[sid]
    try:
        tracks = await asyncio.to_thread(_tracks_needing_recco, sid)
        release = await asyncio.to_thread(_tracks_needing_release, sid)
        artists = await asyncio.to_thread(_artists_needing_meta, sid)
        batches = [tracks[i : i + 40] for i in range(0, len(tracks), 40)]
        st["total"] = len(batches) + len(release) + len(artists)
        st["stage"] = "audio features"
        await _gather_limited([_recco_batch(b, st) for b in batches], 2)
        # release lookups need the ISRCs Recco just returned
        release = await asyncio.to_thread(_tracks_needing_release, sid)
        st["total"] = len(batches) + len(release) + len(artists)
        st["stage"] = "release dates, genres & artwork"
        await asyncio.gather(
            _gather_limited([_release_one(t, st) for t in release], 5),
            _artists(artists, st),
        )
        st.update(state="done", stage=None, done=st["total"])
    except Exception:  # never let enrichment take the API down
        # The id alone opens the session, so log only enough of it to tell runs apart.
        log.exception("enrichment failed for %s…", sid[:8])
        st.update(state="error", stage=None)


async def _gather_limited(coros: list, limit: int) -> None:
    sem = asyncio.Semaphore(limit)

    async def run(c):
        async with sem:
            try:
                await c
            except Exception:
                log.exception("enrichment step failed")

    await asyncio.gather(*(run(c) for c in coros))


# ------------------------------------------------------------------ selection queries


def _q(sql: str, params: list) -> list[tuple]:
    cur = db.cursor()
    try:
        return cur.execute(sql, params).fetchall()
    finally:
        cur.close()


def _tracks_needing_recco(sid: str) -> list[str]:
    rows = _q(
        """
        SELECT p.track_id FROM plays p LEFT JOIN track_meta m USING (track_id)
        WHERE p.sid = ? AND p.kind = 'track' AND p.track_id IS NOT NULL
          AND length(p.track_id) = 22 AND NOT coalesce(m.recco_done, false)
        GROUP BY 1 ORDER BY sum(p.ms) DESC LIMIT ?
        """,
        [sid, settings.enrich_max_tracks],
    )
    return [r[0] for r in rows if SPOTIFY_ID.match(r[0])]


def _tracks_needing_release(sid: str) -> list[tuple]:
    return _q(
        """
        SELECT p.track_id, any_value(m.isrc), any_value(p.artist), any_value(p.track)
        FROM plays p LEFT JOIN track_meta m USING (track_id)
        WHERE p.sid = ? AND p.kind = 'track' AND p.track_id IS NOT NULL
          AND NOT coalesce(m.release_done, false)
        GROUP BY 1 ORDER BY sum(p.ms) DESC LIMIT ?
        """,
        [sid, settings.enrich_max_release],
    )


def _artists_needing_meta(sid: str) -> list[str]:
    rows = _q(
        """
        SELECT any_value(p.artist) FROM plays p
        LEFT JOIN artist_meta a ON a.artist = lower(p.artist)
        WHERE p.sid = ? AND p.kind = 'track' AND p.artist IS NOT NULL AND a.artist IS NULL
        GROUP BY lower(p.artist) ORDER BY sum(p.ms) DESC LIMIT ?
        """,
        [sid, settings.enrich_max_artists],
    )
    return [r[0] for r in rows]


# ------------------------------------------------------------------ writers


def _upsert_tracks(rows: list[dict[str, Any]]) -> None:
    if not rows:
        return
    cols = [
        "track_id",
        "isrc",
        "popularity",
        "duration_ms",
        "danceability",
        "energy",
        "valence",
        "tempo",
        "key",
        "mode",
        "acousticness",
        "instrumentalness",
        "speechiness",
        "liveness",
        "loudness",
    ]
    quoted = ", ".join(f'"{c}"' for c in cols)
    updates = ", ".join(f'"{c}" = coalesce(excluded."{c}", track_meta."{c}")' for c in cols[1:])
    cur = db.cursor()
    try:
        cur.executemany(
            f"INSERT INTO track_meta ({quoted}, recco_done) VALUES ({', '.join('?' * len(cols))}, true) "
            f"ON CONFLICT (track_id) DO UPDATE SET {updates}, recco_done = true",
            [[r.get(c) for c in cols] for r in rows],
        )
    finally:
        cur.close()


def _save_release(track_id: str, data: dict[str, Any]) -> None:
    cur = db.cursor()
    try:
        cur.execute(
            """
            INSERT INTO track_meta (track_id, deezer_id, release_date, release_year, image, tempo, release_done)
            VALUES (?, ?, ?, ?, ?, ?, true)
            ON CONFLICT (track_id) DO UPDATE SET
                deezer_id = coalesce(excluded.deezer_id, track_meta.deezer_id),
                release_date = coalesce(excluded.release_date, track_meta.release_date),
                release_year = coalesce(excluded.release_year, track_meta.release_year),
                image = coalesce(excluded.image, track_meta.image),
                tempo = coalesce(track_meta.tempo, excluded.tempo),
                release_done = true
            """,
            [
                track_id,
                data.get("deezer_id"),
                data.get("release_date"),
                data.get("release_year"),
                data.get("image"),
                data.get("tempo"),
            ],
        )
    finally:
        cur.close()


def _save_artist(name: str, image: str | None, fans: int | None, genres: list[str], country: str | None):
    cur = db.cursor()
    try:
        cur.execute(
            """
            INSERT INTO artist_meta (artist, image, genres, fans, country) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (artist) DO UPDATE SET image = coalesce(excluded.image, artist_meta.image),
                genres = excluded.genres, fans = coalesce(excluded.fans, artist_meta.fans),
                country = coalesce(excluded.country, artist_meta.country)
            """,
            [name.lower(), image, genres, fans, country],
        )
    finally:
        cur.close()


# ------------------------------------------------------------------ fetchers


def _spotify_id(href: str | None) -> str | None:
    if not href:
        return None
    m = re.search(r"track/([A-Za-z0-9]{22})", href)
    return m.group(1) if m else None


async def _recco_batch(ids: list[str], st: dict) -> None:
    joined = ",".join(ids)
    tracks, feats = await asyncio.gather(
        get_json("recco", "https://api.reccobeats.com/v1/track", {"ids": joined}),
        get_json("recco", "https://api.reccobeats.com/v1/audio-features", {"ids": joined}),
    )
    rows: dict[str, dict[str, Any]] = {i: {"track_id": i} for i in ids}
    for t in (tracks or {}).get("content", []) or []:
        sid = _spotify_id(t.get("href"))
        if sid in rows:
            rows[sid].update(
                isrc=t.get("isrc"), popularity=t.get("popularity"), duration_ms=t.get("durationMs")
            )
    for f in (feats or {}).get("content", []) or []:
        sid = _spotify_id(f.get("href"))
        if sid in rows:
            for k in (
                "danceability",
                "energy",
                "valence",
                "tempo",
                "key",
                "mode",
                "acousticness",
                "instrumentalness",
                "speechiness",
                "liveness",
                "loudness",
            ):
                rows[sid][k] = f.get(k)
            rows[sid].setdefault("isrc", f.get("isrc"))
    # Only mark as done when the API actually answered, so outages get retried later.
    if tracks is not None or feats is not None:
        await asyncio.to_thread(_upsert_tracks, list(rows.values()))
    st["done"] += 1


def _year(date_str: str | None) -> int | None:
    if date_str and len(date_str) >= 4 and date_str[:4].isdigit():
        y = int(date_str[:4])
        return y if 1900 <= y <= 2100 else None
    return None


def base_title(title: str | None) -> str:
    """Folded title without version suffixes: Spotify writes "Song - Remastered 2011" where
    Deezer writes "Song (Remastered 2011)", so only the part before them is compared."""
    return fold(re.split(r"\s+[-(\[]", title or "", maxsplit=1)[0])


async def deezer_track(isrc: str | None, artist: str | None, title: str | None) -> dict[str, Any] | None:
    """The Deezer track for a played song: by ISRC, else the first search hit whose artist and
    title both match (the search is fuzzy and returns other songs by the same artist)."""
    if isrc:
        data = await get_json("deezer", f"https://api.deezer.com/track/isrc:{isrc}")
        if data and data.get("id"):
            return data
    if not artist or not title:
        return None
    q = f'artist:"{artist}" track:"{title}"'
    found = await get_json("deezer", "https://api.deezer.com/search/track", {"q": q, "limit": 5})
    hit = next(
        (
            h
            for h in (found or {}).get("data") or []
            if fold((h.get("artist") or {}).get("name")) == fold(artist)
            and base_title(h.get("title")) == base_title(title)
        ),
        None,
    )
    if not hit:
        return None
    data = await get_json("deezer", f"https://api.deezer.com/track/{hit['id']}")
    return data if data and data.get("id") else None


async def _release_one(row: tuple, st: dict) -> None:
    track_id, isrc, artist, track = row
    data = await deezer_track(isrc, artist, track)
    out: dict[str, Any] = {}
    if data:
        album = data.get("album") or {}
        rd = data.get("release_date") or album.get("release_date")
        out = {
            "deezer_id": data["id"],
            "release_date": rd,
            "release_year": _year(rd),
            "image": album.get("cover_big") or album.get("cover_medium"),
            "tempo": data.get("bpm") or None,
        }
    await asyncio.to_thread(_save_release, track_id, out)
    st["done"] += 1


def _clean_tags(tags: list[dict]) -> list[str]:
    out = []
    for t in sorted(tags, key=lambda t: -int(t.get("count", 0))):
        name = (t.get("name") or "").strip().lower()
        if not name or name in TAG_BLACKLIST or DECADE.match(name) or int(t.get("count", 0)) < 1:
            continue
        if name not in out:
            out.append(name)
        if len(out) == 4:
            break
    return out


async def _artist_one(name: str) -> None:
    dz, mb = await asyncio.gather(
        get_json("deezer", "https://api.deezer.com/search/artist", {"q": name, "limit": 3}),
        get_json(
            "musicbrainz",
            "https://musicbrainz.org/ws/2/artist/",
            {"query": f'artist:"{name}"', "fmt": "json", "limit": 3},
        ),
    )
    if dz is None and mb is None:  # offline / both APIs down: retry on a later run
        return
    image = fans = None
    for a in (dz or {}).get("data", []) or []:
        if fold(a.get("name")) == fold(name):
            pic = a.get("picture_big") or ""
            image = pic if pic and "/artist//" not in pic else None
            fans = a.get("nb_fan")
            break
    genres: list[str] = []
    country = None
    for a in (mb or {}).get("artists", []) or []:
        if fold(a.get("name")) == fold(name) or int(a.get("score", 0)) >= 98:
            genres = _clean_tags(a.get("tags") or [])
            country = a.get("country")
            break
    await asyncio.to_thread(_save_artist, name, image, fans, genres, country)


async def _artists(names: list[str], st: dict) -> None:
    async def one(n: str):
        try:
            await _artist_one(n)
        finally:
            st["done"] += 1

    # MusicBrainz is limited to ~1 req/s, so a few in flight is plenty.
    await _gather_limited([one(n) for n in names], 3)

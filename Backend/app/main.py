from __future__ import annotations

import asyncio
import csv
import io
import logging
from collections.abc import Callable
from contextlib import asynccontextmanager
from typing import Annotated, Any, Literal

import httpx
import orjson
from fastapi import FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import RedirectResponse, Response, StreamingResponse
from pydantic import BaseModel

from . import db, enrich, fans, images, ingest, net, previews
from .analytics import explore, extras, overview
from .config import settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
# At INFO httpx logs every lookup with the song or artist in its URL: a record of what people
# listen to that would outlive their session.
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("wrapped")


class JSON(Response):
    media_type = "application/json"

    def render(self, content: Any) -> bytes:
        return orjson.dumps(content, option=orjson.OPT_NON_STR_KEYS | orjson.OPT_SERIALIZE_NUMPY)


async def _delete_expired() -> None:
    removed = await run_in_threadpool(ingest.delete_expired, settings.session_ttl_days)
    if removed:
        log.info("removed %d expired sessions", removed)


async def _daily_cleanup() -> None:
    # The server runs for months between restarts, so cleaning up at startup alone would keep
    # abandoned histories far past the 30 days the privacy page promises.
    while True:
        await asyncio.sleep(24 * 3600)
        try:
            await _delete_expired()
        except Exception:
            log.exception("session cleanup failed")  # try again tomorrow


@asynccontextmanager
async def lifespan(_: FastAPI):
    await _delete_expired()
    cleanup = asyncio.create_task(_daily_cleanup())
    yield
    cleanup.cancel()
    await net.aclose()
    db.close()


app = FastAPI(title="Rewind API", version="1.0.0", default_response_class=JSON, lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

SessionHeader = Annotated[str | None, Header(alias="X-Session")]
PeriodQ = Annotated[str | None, Query(description="all | YYYY | lastN | YYYY-MM-DD_YYYY-MM-DD")]
ModeQ = Annotated[db.Mode, Query(description="raw: every play counts once | weighted: by how it started")]
Kind = Literal["artists", "tracks", "albums"]
# Single tracks burn out too fast to hold a rank for months, so the rank chart skips them.
ClimbKind = Literal["artists", "albums"]


def _sid(header: str | None, query: str | None = None) -> str:
    sid = header or query
    if not db.valid_sid(sid):
        raise HTTPException(400, "Missing or invalid X-Session header")
    return sid  # type: ignore[return-value]


def _run(sid: str, period: str | None, fn: Callable, *args, mode: db.Mode = "raw", **kwargs) -> Any:
    with db.session_ctx(sid, period, mode) as ctx:
        return fn(ctx, *args, **kwargs)


# ------------------------------------------------------------------ session


@app.get("/api/health")
def health():
    return {"ok": True}


def _session_info(sid: str) -> dict[str, Any]:
    cur = db.cursor()
    try:
        info = cur.execute(
            """
            SELECT count(*) FILTER (WHERE kind = 'track') AS plays,
                   min(lts) FILTER (WHERE kind = 'track') AS first,
                   max(lts) FILTER (WHERE kind = 'track') AS last,
                   list(DISTINCT year(lts) ORDER BY year(lts) DESC) FILTER (WHERE kind = 'track') AS years
            FROM plays WHERE sid = ?
            """,
            [sid],
        ).fetchone()
        meta = cur.execute("SELECT tz, source, updated FROM sessions WHERE id = ?", [sid]).fetchone()
    finally:
        cur.close()
    plays = info[0] if info else 0
    return {
        "loaded": bool(plays),
        "plays": plays,
        "first": info[1] if info else None,
        "last": info[2] if info else None,
        "years": (info[3] or []) if info else [],
        "tz": meta[0] if meta else None,
        "source": meta[1] if meta else None,
        "updated": meta[2] if meta else None,
        "enrichment": enrich.status(sid),
    }


@app.get("/api/session")
async def session_status(x_session: SessionHeader = None):
    sid = _sid(x_session)
    info = await run_in_threadpool(_session_info, sid)
    if info["loaded"]:
        await run_in_threadpool(ingest.touch_session, sid)
    # Enrichment progress lives in memory: resume it after a server restart.
    # Already-fetched items are skipped, so this is a no-op once everything is cached.
    if info["loaded"] and info["enrichment"]["state"] == "idle":
        enrich.start(sid)
        info["enrichment"] = enrich.status(sid)
    return info


@app.post("/api/upload")
async def upload(
    files: Annotated[list[UploadFile], File()],
    tz: Annotated[str | None, Form()] = None,
    replace: Annotated[bool, Form()] = False,
    x_session: SessionHeader = None,
):
    sid = _sid(x_session)
    limit = settings.max_upload_mb * 1024 * 1024
    payload: list[tuple[str, bytes]] = []
    size = 0
    for f in files:
        data = await f.read()
        size += len(data)
        if size > limit:
            raise HTTPException(413, f"Upload larger than {settings.max_upload_mb} MB")
        payload.append((f.filename or "upload.json", data))
    nickname = (await run_in_threadpool(fans.me, sid))["nickname"]
    if replace:
        await run_in_threadpool(ingest.delete_session, sid)
    try:
        result = await run_in_threadpool(ingest.load, sid, payload, tz)
    except Exception as e:
        log.exception("import failed")
        raise HTTPException(422, f"Could not read those files: {e}") from e
    if not result.files:
        raise HTTPException(
            422,
            "No Spotify streaming history found. Upload Streaming_History_Audio_*.json files "
            "(or the .zip Spotify emailed you).",
        )
    if nickname:
        # A fan stays on the boards with their new totals; one whose new upload fails the
        # plausibility check is taken off them by join().
        try:
            await run_in_threadpool(fans.join, sid, nickname)
        except fans.FanError:
            pass
    enrich.start(sid)
    return {**result.__dict__, "session": await run_in_threadpool(_session_info, sid)}


@app.delete("/api/session")
def delete_session(x_session: SessionHeader = None):
    ingest.delete_session(_sid(x_session))
    return {"ok": True}


@app.post("/api/enrich")
async def restart_enrichment(x_session: SessionHeader = None):
    sid = _sid(x_session)
    enrich.start(sid)
    return enrich.status(sid)


# ------------------------------------------------------------------ analytics


@app.get("/api/overview")
def get_overview(period: PeriodQ = None, x_session: SessionHeader = None):
    return _run(_sid(x_session), period, overview.overview)


@app.get("/api/top/{kind}")
def get_top(
    kind: Literal["artists", "tracks", "albums", "genres"],
    period: PeriodQ = None,
    metric: Literal["minutes", "streams"] = "minutes",
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
    q: str | None = None,
    mode: ModeQ = "raw",
    x_session: SessionHeader = None,
):
    return _run(_sid(x_session), period, overview.top_list, kind, metric, limit, offset, q or None, mode=mode)


@app.get("/api/superlatives")
def get_superlatives(period: PeriodQ = None, x_session: SessionHeader = None):
    return _run(_sid(x_session), period, overview.superlatives)


CHAPTERS: dict[str, Callable] = {
    "rhythm": explore.rhythm,
    "sound": explore.sound,
    "taste": explore.taste,
    "behavior": explore.behavior,
    "discovery": explore.discovery,
    "forgotten": explore.forgotten,
    "over-time": explore.over_time,
    "evolution": explore.evolution,
    "deep-cuts": explore.deep_cuts,
}


@app.get("/api/explore/climb")
def get_climb(kind: ClimbKind = "artists", period: PeriodQ = None, x_session: SessionHeader = None):
    return _run(_sid(x_session), period, explore.climb, kind)


@app.get("/api/explore/race")
def get_race(kind: Kind = "artists", period: PeriodQ = None, x_session: SessionHeader = None):
    return _run(_sid(x_session), period, explore.race, kind)


@app.get("/api/explore/{chapter}")
def get_chapter(chapter: str, period: PeriodQ = None, x_session: SessionHeader = None):
    fn = CHAPTERS.get(chapter)
    if fn is None:
        raise HTTPException(404, "Unknown chapter")
    return _run(_sid(x_session), period, fn)


@app.get("/api/played")
def get_played(
    kind: Literal["tracks", "artists"] = "tracks", period: PeriodQ = None, x_session: SessionHeader = None
):
    return _run(_sid(x_session), period, extras.played, kind)


@app.get("/api/played/taste")
def get_played_taste(period: PeriodQ = None, x_session: SessionHeader = None):
    return _run(_sid(x_session), period, extras.played_taste)


@app.get("/api/wrapped")
def get_wrapped(period: PeriodQ = None, x_session: SessionHeader = None):
    return _run(_sid(x_session), period, extras.wrapped)


@app.get("/api/entity/{kind}")
def get_entity(
    kind: Literal["artist", "track", "album"],
    id: str,
    period: PeriodQ = None,
    x_session: SessionHeader = None,
):
    out = _run(_sid(x_session), period, extras.entity, kind, id)
    if out is None:
        raise HTTPException(404, "Not found in your history for this period")
    return out


@app.get("/api/search")
def get_search(q: Annotated[str, Query(min_length=1, max_length=100)], x_session: SessionHeader = None):
    return _run(_sid(x_session), None, extras.search, q)


@app.get("/api/compare")
def get_compare(a: str, b: str, x_session: SessionHeader = None):
    sid = _sid(x_session)
    return {"a": _run(sid, a, extras.compare_side), "b": _run(sid, b, extras.compare_side)}


# ------------------------------------------------------------------ fan rankings


class Nickname(BaseModel):
    nickname: str


async def _fans(fn: Callable, *args) -> Any:
    try:
        return await run_in_threadpool(fn, *args)
    except fans.FanError as e:
        raise HTTPException(e.status, e.detail) from e


@app.get("/api/fans/me")
async def get_fan(x_session: SessionHeader = None):
    return await _fans(fans.me, _sid(x_session))


@app.put("/api/fans/me")
async def join_fans(body: Nickname, x_session: SessionHeader = None):
    return await _fans(fans.join, _sid(x_session), body.nickname)


@app.delete("/api/fans/me")
async def leave_fans(x_session: SessionHeader = None):
    sid = _sid(x_session)
    await _fans(fans.leave, sid)
    return await _fans(fans.me, sid)


@app.put("/api/fans/me/avatar")
async def set_fan_avatar(file: Annotated[UploadFile, File()], x_session: SessionHeader = None):
    sid = _sid(x_session)
    # Read one byte past the limit so an oversized file is refused without reading it all.
    data = await file.read(fans.MAX_AVATAR_BYTES + 1)
    return await _fans(fans.set_avatar, sid, data)


@app.delete("/api/fans/me/avatar")
async def clear_fan_avatar(x_session: SessionHeader = None):
    return await _fans(fans.clear_avatar, _sid(x_session))


@app.get("/api/fans/avatar")
async def get_fan_avatar(nick: Annotated[str, Query(min_length=1, max_length=40)]):
    found = await run_in_threadpool(fans.avatar, nick)
    if found is None:
        raise HTTPException(404, "No picture")
    mime, data = found
    # The url carries ?v=<updated>, so a changed picture gets a new url and this can be cached hard.
    headers = {"Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff"}
    return Response(data, media_type=mime, headers=headers)


@app.get("/api/fans/artist")
async def get_artist_fans(
    name: Annotated[str, Query(min_length=1, max_length=300)], x_session: SessionHeader = None
):
    return await _fans(fans.artist_board, _sid(x_session), name)


@app.get("/api/fans/ranks")
async def get_fan_ranks(x_session: SessionHeader = None):
    return await _fans(fans.my_ranks, _sid(x_session))


# ------------------------------------------------------------------ export


@app.get("/api/export/{what}.csv")
def export_csv(
    what: Literal["artists", "tracks", "albums", "plays"],
    period: PeriodQ = None,
    mode: ModeQ = "raw",
    sid: str | None = None,
    x_session: SessionHeader = None,
):
    s = _sid(x_session, sid)
    buf = io.StringIO()
    w = csv.writer(buf)
    if what == "plays":
        with db.session_ctx(s, period) as ctx:
            res = ctx.cur.execute(
                "SELECT lts AS played_at, track, artist, album, round(mins, 2) AS minutes, platform, country, "
                "shuffle, skip AS skipped, reason_start, reason_end FROM p ORDER BY ts"
            )
            w.writerow([c[0] for c in res.description])
            w.writerows(res.fetchall())
    else:
        data = _run(s, period, overview.top_list, what, "minutes", 100000, 0, None, mode=mode)
        cols = [
            "rank",
            "name",
            "artist",
            "minutes",
            "streams",
            "plays",
            "skip_rate",
            "days",
            "first_played",
            "last_played",
        ]
        w.writerow(cols)
        for r in data["items"]:
            w.writerow([r.get(c) for c in cols])
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="rewind-{what}.csv"'},
    )


# ------------------------------------------------------------------ images


async def _img(url: str | None, raw: bool = False, hires: bool = True) -> Response:
    """302 to the CDN, or (raw=1) proxy the bytes so canvas/PNG export isn't blocked by CORS.
    hires=0 proxies the cached thumbnail: the video draws small avatars, and fetching ~100
    full-size covers over a slow link took longer than the export would wait."""
    if not url:
        return Response(status_code=404, headers={"Cache-Control": "public, max-age=3600"})
    if raw:
        # Share images draw art large, so try the CDN's biggest variant before the thumbnail.
        for candidate in filter(None, (images.hires(url) if hires else None, url)):
            try:
                r = await net.client().get(candidate)
            except Exception:  # try the next candidate, then fall back to a redirect
                continue
            if r.status_code == 200:
                return Response(
                    r.content,
                    media_type=r.headers.get("content-type", "image/jpeg"),
                    headers={"Cache-Control": "public, max-age=604800"},
                )
    return RedirectResponse(url, status_code=302, headers={"Cache-Control": "public, max-age=604800"})


@app.get("/api/img/track")
async def img_track(
    id: str | None = None,
    artist: str | None = None,
    name: str | None = None,
    raw: bool = False,
    hires: bool = True,
):
    return await _img(await images.track_image(id, artist, name), raw, hires)


@app.get("/api/img/artist")
async def img_artist(name: str, raw: bool = False, hires: bool = True):
    return await _img(await images.artist_image(name), raw, hires)


@app.get("/api/img/album")
async def img_album(artist: str, album: str, id: str | None = None, raw: bool = False, hires: bool = True):
    return await _img(await images.album_image(artist, album, id), raw, hires)


async def _preview_response(found: tuple[str, float] | None, raw: bool = False) -> Response:
    """302 to a fresh 30s preview. Short-lived because Deezer's signed urls expire.
    raw=1 proxies the bytes instead, so the video export can decode them (CORS)."""
    if not found:
        return Response(status_code=404, headers={"Cache-Control": "private, max-age=3600"})
    url, ttl = found
    age = int(min(600, ttl))
    if raw:
        try:
            # Deezer's CDN can trickle a clip out slowly, so allow longer gaps than an API call.
            r = await net.client().get(url, timeout=httpx.Timeout(60.0, connect=10.0))
        except httpx.HTTPError:
            r = None
        if r is not None and r.status_code == 200:
            return Response(
                r.content,
                media_type=r.headers.get("content-type", "audio/mpeg"),
                headers={"Cache-Control": f"private, max-age={age}"},
            )
    return RedirectResponse(url, status_code=302, headers={"Cache-Control": f"private, max-age={age}"})


@app.get("/api/preview/track")
async def preview_track(id: str, raw: bool = False):
    return await _preview_response(await previews.track_preview(id), raw)


@app.get("/api/preview/album")
async def preview_album(artist: str, album: str, raw: bool = False):
    """The album's most popular song, not necessarily one the user played."""
    return await _preview_response(await previews.album_preview(artist, album), raw)


@app.exception_handler(ValueError)
async def value_error(_: Request, exc: ValueError):
    return JSON({"detail": str(exc)}, status_code=400)

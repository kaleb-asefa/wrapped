from __future__ import annotations

from datetime import date
from typing import Any

from ..db import Ctx
from . import explore
from .common import (
    ensure_meta_view,
    entity_id,
    group_select,
    key_sql,
    totals,
    wavg,
    with_image,
)
from .overview import top_genre, top_list, top_one

# ------------------------------------------------------------------ Wrapped / personality


def _clamp(v: float | None) -> float | None:
    return None if v is None else max(0.0, min(100.0, v))


ARCHETYPES = {
    ("explorer", "night"): ("The Midnight Explorer", "You dig for new sounds after dark."),
    ("explorer", "day"): ("The Daylight Scout", "Always first to find the next thing."),
    ("loyal", "night"): ("The Night-Shift Loyalist", "Same favourites, long after midnight."),
    ("loyal", "day"): ("The Comfort Listener", "You know what you love and you play it."),
}


def wrapped(ctx: Ctx) -> dict[str, Any]:
    t = totals(ctx)
    rh = explore.rhythm(ctx)
    disc = explore.discovery(ctx)
    ensure_meta_view(ctx)
    pop = ctx.val(f"SELECT {wavg('popularity')} FROM pm")
    new_share = disc.get("new_artist_share")
    spectrums = [
        {
            "id": "explorer",
            "left": "Loyalist",
            "right": "Explorer",
            "value": _clamp(None if new_share is None else new_share / 0.6 * 100),
        },
        {"id": "mainstream", "left": "Underground", "right": "Mainstream", "value": _clamp(pop)},
        {"id": "night", "left": "Early bird", "right": "Night owl", "value": rh["chronotype"]["score"]},
        {
            "id": "focus",
            "left": "Restless",
            "right": "Focused",
            "value": _clamp(None if t.get("skip_rate") is None else 100 - t["skip_rate"] / 0.6 * 100),
        },
        {
            "id": "shuffle",
            "left": "Curator",
            "right": "Shuffler",
            "value": _clamp(None if t.get("shuffle_rate") is None else t["shuffle_rate"] * 100),
        },
    ]
    exp = "explorer" if (spectrums[0]["value"] or 0) >= 50 else "loyal"
    night = "night" if (spectrums[2]["value"] or 0) >= 50 else "day"
    name, blurb = ARCHETYPES[(exp, night)]
    top_tracks = top_list(ctx, "tracks", limit=5)["items"]
    top_artists = top_list(ctx, "artists", limit=5)["items"]
    peak_month = ctx.row(
        "SELECT strftime(date_trunc('month', d), '%B %Y') AS label, sum(mins) AS minutes "
        "FROM p GROUP BY date_trunc('month', d) ORDER BY minutes DESC LIMIT 1"
    )
    return {
        "period": ctx.period.__dict__,
        "totals": t,
        "top_artist": top_one(ctx, "artists"),
        "top_track": top_one(ctx, "tracks"),
        "top_album": top_one(ctx, "albums"),
        "top_genre": top_genre(ctx),
        "top_tracks": top_tracks,
        "top_artists": top_artists,
        "peak_month": peak_month or None,
        "peak_hour": rh["peak_hour"],
        "chronotype": rh["chronotype"],
        "longest_streak": rh["longest_streak"],
        "new_artists": sum(r["artists"] for r in disc["new_artists_per_month"]),
        "personality": {"archetype": name, "blurb": blurb, "spectrums": spectrums},
    }


# ------------------------------------------------------------------ entity detail


def entity(ctx: Ctx, kind: str, ident: str) -> dict[str, Any] | None:
    if kind == "artist":
        cond, params = "artist_key = lower(?)", [ident]
    elif kind == "album":
        artist, _, album = ident.partition("::")
        cond, params = "akey = lower(?) || '::' || lower(?)", [artist, album]
    else:
        cond, params = "tkey = ?", [ident]
    plural = kind + "s"
    ctx.cur.execute(f"CREATE OR REPLACE TEMP TABLE e AS SELECT * FROM p WHERE {cond}", params)
    ctx.cur.execute(f"CREATE OR REPLACE TEMP TABLE ea AS SELECT * FROM pa WHERE {cond}", params)
    info = ctx.row(
        f"""
        SELECT {group_select(plural)}, sum(mins) AS minutes, count(*) FILTER (WHERE counted) AS streams,
               count(*) AS plays, avg(skip::INT) AS skip_rate, count(DISTINCT d) AS days,
               count(DISTINCT tkey) AS track_count, min(lts) AS first_played, max(lts) AS last_played
        FROM e
        """
    )
    if not info or not info.get("plays"):
        return None
    info["kind"] = kind
    info["id"] = ident
    if kind == "track":
        info["name"] = info.get("name")
    with_image(plural, info)
    total_minutes = ctx.val("SELECT sum(mins) FROM p") or 0
    info["share"] = info["minutes"] / total_minutes if total_minutes else 0
    key = key_sql(plural)
    where = "WHERE album IS NOT NULL" if kind == "album" else ""
    info["rank"] = ctx.val(
        f"""
        SELECT rank FROM (
            SELECT {key} AS k, row_number() OVER (ORDER BY sum(mins) DESC) AS rank FROM p {where} GROUP BY 1
        ) WHERE k = (SELECT any_value({key}) FROM e)
        """
    )
    first = ctx.row("SELECT lts AS at, track, artist, track_id FROM ea ORDER BY ts LIMIT 1")
    if first:
        with_image("tracks", first)
    monthly = ctx.rows(
        "SELECT strftime(date_trunc('month', d), '%Y-%m') AS month, sum(mins) AS minutes, "
        "count(*) FILTER (WHERE counted) AS streams FROM e GROUP BY 1 ORDER BY 1"
    )
    hours = ctx.rows("SELECT h AS hour, sum(mins) AS minutes FROM e GROUP BY 1 ORDER BY 1")
    weekdays = ctx.rows("SELECT dow, sum(mins) AS minutes FROM e GROUP BY 1 ORDER BY 1")
    best_day = ctx.row(
        "SELECT d AS date, count(*) FILTER (WHERE counted) AS streams, sum(mins) AS minutes "
        "FROM e GROUP BY d ORDER BY streams DESC LIMIT 1"
    )
    out: dict[str, Any] = {
        "info": info,
        "first_play": first or None,
        "monthly": monthly,
        "hours": hours,
        "weekdays": weekdays,
        "best_day": best_day or None,
    }
    if kind in ("artist", "album"):
        tracks = ctx.rows(
            """
            SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(album) AS album,
                   mode(track_id) AS track_id, sum(mins) AS minutes, count(*) FILTER (WHERE counted) AS streams,
                   avg(skip::INT) AS skip_rate, min(lts) AS first_played
            FROM e GROUP BY tkey ORDER BY minutes DESC LIMIT 50
            """
        )
        for r in tracks:
            r["id"] = r["k"]
            with_image("tracks", r)
        out["tracks"] = tracks
    if kind == "artist":
        albums = ctx.rows(
            """
            SELECT akey AS k, mode(album) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
                   sum(mins) AS minutes, count(*) FILTER (WHERE counted) AS streams, count(DISTINCT tkey) AS track_count
            FROM e WHERE album IS NOT NULL GROUP BY akey ORDER BY minutes DESC LIMIT 20
            """
        )
        for r in albums:
            r["id"] = entity_id("albums", r)
            with_image("albums", r)
        out["albums"] = albums
        meta = ctx.row(
            "SELECT genres, fans, country FROM artist_meta WHERE artist = lower(?)", [info["artist"]]
        )
        out["meta"] = meta or None
    if kind == "track":
        tid = info.get("track_id")
        meta = (
            ctx.row(
                "SELECT * EXCLUDE (recco_done, release_done, fetched) FROM track_meta WHERE track_id = ?",
                [tid],
            )
            if tid
            else {}
        )
        out["meta"] = meta or None
        out["binge"] = ctx.val(
            """
            WITH s AS (SELECT tkey, row_number() OVER (ORDER BY ts) - row_number() OVER (PARTITION BY tkey ORDER BY ts) AS grp FROM p)
            SELECT max(n) FROM (SELECT count(*) AS n FROM s WHERE tkey = ? GROUP BY grp)
            """,
            [ident],
        )
        out["reason_end"] = ctx.rows(
            "SELECT reason_end AS reason, count(*) AS plays FROM e WHERE reason_end IS NOT NULL GROUP BY 1 ORDER BY 2 DESC"
        )
    return out


# ------------------------------------------------------------------ search


def search(ctx: Ctx, q: str, limit: int = 6) -> dict[str, Any]:
    like = f"%{q}%"
    out: dict[str, Any] = {}
    for kind, col in (("artists", "artist"), ("tracks", "track"), ("albums", "album")):
        rows = ctx.rows(
            f"""
            SELECT {key_sql(kind)} AS k, {group_select(kind)}, sum(mins) AS minutes,
                   count(*) FILTER (WHERE counted) AS streams
            FROM pa WHERE {col} ILIKE ? GROUP BY 1 ORDER BY minutes DESC LIMIT ?
            """,
            [like, limit],
        )
        for r in rows:
            r["id"] = entity_id(kind, r)
            with_image(kind, r)
        out[kind] = rows
    return out


# ------------------------------------------------------------------ on this day


def on_this_day(ctx: Ctx, day: date | None) -> dict[str, Any]:
    day = day or ctx.last or date.today()
    rows = ctx.rows(
        """
        SELECT year(d) AS year, d AS date, sum(mins) AS minutes, count(*) FILTER (WHERE counted) AS streams
        FROM pa WHERE month(d) = ? AND day(d) = ? GROUP BY 1, 2 ORDER BY 1 DESC
        """,
        [day.month, day.day],
    )
    for r in rows:
        tracks = ctx.rows(
            """
            SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
                   count(*) AS plays, min(lts) AS first_at
            FROM pa WHERE d = ? GROUP BY tkey ORDER BY plays DESC, first_at LIMIT 8
            """,
            [r["date"]],
        )
        for t in tracks:
            t["id"] = t["k"]
            with_image("tracks", t)
        r["tracks"] = tracks
    return {"month": day.month, "day": day.day, "label": day.strftime("%B %d"), "years": rows}


# ------------------------------------------------------------------ compare two periods


def compare_side(ctx: Ctx) -> dict[str, Any]:
    t = totals(ctx)
    return {
        "period": ctx.period.__dict__,
        "totals": t,
        "top_artists": top_list(ctx, "artists", limit=10)["items"],
        "top_tracks": top_list(ctx, "tracks", limit=10)["items"],
        "top_genre": top_genre(ctx),
        "hours": ctx.rows("SELECT h AS hour, sum(mins) AS minutes FROM p GROUP BY 1 ORDER BY 1"),
    }


# ------------------------------------------------------------------ podcasts


def podcasts(ctx: Ctx) -> dict[str, Any]:
    start, end = ctx.period.start, ctx.period.end
    cond = "AND CAST(lts AS DATE) BETWEEN ? AND ?" if start else ""
    params: list[Any] = [ctx.sid] + ([start, end] if start else [])
    totals_row = ctx.row(
        f"SELECT count(*) AS plays, coalesce(sum(ms), 0) / 60000.0 AS minutes, count(DISTINCT show_name) AS shows, "
        f"count(DISTINCT episode) AS episodes FROM plays WHERE sid = ? AND kind IN ('episode', 'audiobook') {cond}",
        params,
    )
    shows = ctx.rows(
        f"SELECT show_name AS name, sum(ms) / 60000.0 AS minutes, count(DISTINCT episode) AS episodes, "
        f"min(lts) AS first_played, max(lts) AS last_played FROM plays "
        f"WHERE sid = ? AND kind IN ('episode', 'audiobook') {cond} GROUP BY 1 ORDER BY 2 DESC LIMIT 25",
        params,
    )
    return {"totals": totals_row, "shows": shows}

from __future__ import annotations

from typing import Any

from ..db import Ctx, fold_sql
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
        # match any spelling of the artist (links may carry a variant like "Giveon")
        cond, params = f"{fold_sql('artist')} = {fold_sql('?')}", [ident]
    elif kind == "album":
        artist, _, album = ident.partition("::")
        cond = f"{fold_sql('artist')} = {fold_sql('?')} AND lower(coalesce(album, '')) = lower(?)"
        params = [artist, album]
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
                "SELECT * EXCLUDE (recco_done, release_done, fetched, preview, deezer_id) FROM track_meta WHERE track_id = ?",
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


# ------------------------------------------------------------------ picked vs played

# A "chosen" favourite needs this many plays you started yourself, so a handful of lucky clicks
# can't outrank what you actually played most.
FAVOURITE_MIN_PICKED = 5
PLAYED_TOP = 10  # slope chart: the raw and the weighted top 10
# The two lists rank by the share of plays you started yourself, not by rank change: a long song
# often skipped partway drops when weighted although you picked it, which isn't "shuffle".
PLAYED_POOL = 50  # drawn from the top 50 (raw for "carried by shuffle", weighted for "go-tos")
PLAYED_MIN_PLAYS = 10  # so 2 of 2 picked can't top the list
PLAYED_LIST = 5


def played(ctx: Ctx, kind: str) -> dict[str, Any]:
    """Every play counted once next to plays weighted by how they started (`pw`), side by side.

    Both rankings come from one pass over `p`, so this page never depends on the charts' mode.
    """
    ctx.cur.execute(
        f"""
        CREATE OR REPLACE TEMP TABLE pv AS
        WITH e AS (
            SELECT {key_sql(kind)} AS k, {group_select(kind)},
                   sum(raw_mins) AS raw_minutes, sum(raw_mins * pw) AS weighted_minutes,
                   count(*) FILTER (WHERE counted) AS plays,
                   count(*) FILTER (WHERE counted AND picked) AS picked
            FROM p GROUP BY 1
        )
        SELECT *, row_number() OVER (ORDER BY raw_minutes DESC, k) AS raw_rank,
               row_number() OVER (ORDER BY weighted_minutes DESC, k) AS weighted_rank
        FROM e
        """
    )

    def pick(where: str, order: str, limit: int | None = None) -> list[dict[str, Any]]:
        sql = f"SELECT * FROM pv WHERE {where} ORDER BY {order}"
        out = ctx.rows(sql + (f" LIMIT {limit}" if limit else ""))
        for r in out:
            r["id"] = entity_id(kind, r)
            with_image(kind, r)
        return out

    favourite = None
    ends = pick("raw_rank = 1 OR weighted_rank = 1", "raw_rank")
    if ends:
        most = ends[0]
        chosen = next((r for r in ends if r["weighted_rank"] == 1), None)
        if chosen is None or chosen["k"] == most["k"] or chosen["picked"] < FAVOURITE_MIN_PICKED:
            chosen = None
        favourite = {"most_played": most, "chosen": chosen}

    return {
        "kind": kind,
        "favourite": favourite,
        "slope": pick(f"raw_rank <= {PLAYED_TOP} OR weighted_rank <= {PLAYED_TOP}", "weighted_rank"),
        "shuffle_carried": pick(
            f"raw_rank <= {PLAYED_POOL} AND plays >= {PLAYED_MIN_PLAYS}",
            "picked / plays, raw_rank",
            PLAYED_LIST,
        ),
        "go_tos": pick(
            f"weighted_rank <= {PLAYED_POOL} AND plays >= {PLAYED_MIN_PLAYS}",
            "picked / plays DESC, weighted_rank",
            PLAYED_LIST,
        ),
    }


# Song details compared both ways. Every one is shown whether or not it moves: the page answers
# "what changes when shuffle counts less", and "nothing" is an answer too.
TASTE_FEATURES = ("energy", "valence", "danceability", "acousticness", "tempo")
TASTE_GENRES = 8


def _both_avg(col: str) -> str:
    """Average of a song detail over raw minutes and over minutes weighted by how plays started."""
    known = f"{col} IS NOT NULL"
    return (
        f"sum({col} * raw_mins) FILTER (WHERE {known}) / nullif(sum(raw_mins) FILTER (WHERE {known}), 0) AS {col}_raw, "
        f"sum({col} * raw_mins * pw) FILTER (WHERE {known}) / nullif(sum(raw_mins * pw) FILTER (WHERE {known}), 0) AS {col}_weighted"
    )


def _both_shares(ctx: Ctx, inner: str, order: str, limit: int | None = None) -> list[dict[str, Any]]:
    """Share of minutes per key, raw and weighted; `inner` yields (k, w = raw minutes, pw)."""
    return ctx.rows(
        f"""
        WITH s AS (SELECT k, sum(w) AS raw, sum(w * pw) AS weighted FROM ({inner}) GROUP BY 1)
        SELECT k, raw / nullif(sum(raw) OVER (), 0) AS raw, weighted / nullif(sum(weighted) OVER (), 0) AS weighted
        FROM s ORDER BY {order}
        """
        + (f" LIMIT {limit}" if limit else "")
    )


def played_taste(ctx: Ctx) -> dict[str, Any]:
    ensure_meta_view(ctx)
    avg = ctx.row(
        "SELECT "
        + ", ".join(_both_avg(c) for c in (*TASTE_FEATURES, "popularity", "release_year"))
        + " FROM pm"
    )
    genres = _both_shares(
        ctx,
        "SELECT unnest(genres) AS k, raw_mins / len(genres) AS w, pw FROM pm WHERE len(genres) > 0",
        "raw + weighted DESC, k",
        TASTE_GENRES,
    )
    decades = _both_shares(
        ctx,
        "SELECT (release_year // 10) * 10 AS k, raw_mins AS w, pw FROM pm WHERE release_year IS NOT NULL",
        "k",
    )
    by_hour = {r["k"]: r for r in _both_shares(ctx, "SELECT h AS k, raw_mins AS w, pw FROM p", "k")}
    hours = (
        [
            {
                "hour": h,
                "raw": by_hour.get(h, {}).get("raw") or 0,
                "weighted": by_hour.get(h, {}).get("weighted") or 0,
            }
            for h in range(24)
        ]
        if by_hour
        else []
    )

    def pair(col: str) -> dict[str, Any]:
        return {"raw": avg.get(f"{col}_raw"), "weighted": avg.get(f"{col}_weighted")}

    return {
        "sound": [{"key": c, **pair(c)} for c in TASTE_FEATURES],
        "mainstream": pair("popularity"),
        "era": {
            "year": pair("release_year"),
            "decades": [{"decade": r["k"], "raw": r["raw"], "weighted": r["weighted"]} for r in decades],
        },
        "genres": [{"name": r["k"], "raw": r["raw"], "weighted": r["weighted"]} for r in genres],
        "hours": hours,
    }

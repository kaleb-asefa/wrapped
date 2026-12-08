"""The Explore chapters. Each function returns one chapter's JSON payload."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from ..db import Ctx, fold_sql
from .common import (
    ensure_meta_view,
    ensure_sessions,
    entity_id,
    group_select,
    key_sql,
    totals,
    wavg,
    with_image,
)

DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def _label(value: float | None, bands: list[tuple[float, str]], default: str) -> str | None:
    if value is None:
        return None
    for limit, name in bands:
        if value < limit:
            return name
    return default


# ------------------------------------------------------------------ 01 The Climb


def _granularity(ctx: Ctx, week_below_days: int) -> str:
    span = ctx.val("SELECT date_diff('day', min(d), max(d)) FROM p") or 0
    return "week" if span <= week_below_days else "month"


def _period_grid_sql(gran: str) -> str:
    step = "INTERVAL 7 DAY" if gran == "week" else "INTERVAL 1 MONTH"
    return f"""
        SELECT range AS per FROM range(
            (SELECT date_trunc('{gran}', min(d)) FROM p)::TIMESTAMP,
            (SELECT date_trunc('{gran}', max(d)) FROM p)::TIMESTAMP + {step},
            {step})
    """


# A long reign (an artist at #1 for most of all time) moves to a new song every 12 s of the
# animation; three songs looped over and over, so give the soundtrack plenty to work through.
SONGS = 20


def _songs_sql(kind: str) -> str:
    """CTE `s` (k, song, d, mins): plays of the keys bound to the first `?`, with every version
    of a song (same title within the entity, e.g. on an album and its deluxe edition, which
    Spotify gives different ids) counted under one id, the version played most. Without it a
    soundtrack played the same song twice as two "different" songs."""
    key = key_sql(kind)
    return f"""
        v AS (
            SELECT {key} AS k, {fold_sql("track")} AS title, track_id, d, mins FROM p
            WHERE list_contains(?, {key}) AND track_id IS NOT NULL
        ),
        canon AS (
            SELECT k, title, first(track_id ORDER BY m DESC, track_id) AS song
            FROM (SELECT k, title, track_id, sum(mins) AS m FROM v GROUP BY 1, 2, 3)
            GROUP BY 1, 2
        ),
        s AS (SELECT v.k, canon.song, v.d, v.mins FROM v JOIN canon USING (k, title))
    """


def _entities(ctx: Ctx, kind: str, keys: list[str]) -> dict[str, dict[str, Any]]:
    """Display fields per key, plus `songs`: the entity's most played track ids in the period
    (up to SONGS; a track is its own one song), which the animations play while it leads."""
    if not keys:
        return {}
    key = key_sql(kind)
    out = {}
    for r in ctx.rows(
        f"SELECT {key} AS k, {group_select(kind)} FROM p WHERE list_contains(?, {key}) GROUP BY 1",
        [keys],
    ):
        r["id"] = entity_id(kind, r)
        r["songs"] = []
        out[r["k"]] = with_image(kind, r)
    for r in ctx.rows(
        f"""
        WITH {_songs_sql(kind)},
        t AS (SELECT k, song, sum(mins) AS m FROM s GROUP BY 1, 2)
        SELECT k, list(song ORDER BY m DESC, song)[1:{SONGS}] AS songs FROM t GROUP BY k
        """,
        [keys],
    ):
        out[r["k"]]["songs"] = r["songs"]
    return out


# Songs per entity per period: enough to vary a reign that stays in one month, small enough
# that the response stays light (only entities ever at #1 get them).
PERIOD_SONGS = 3


def _period_songs(
    ctx: Ctx, kind: str, gran: str, keys: list[str], periods: list[str]
) -> dict[str, list[list[str]]]:
    """Per key, the tracks played most of it in each period (aligned with `periods`), so the
    animations play what the user was listening to when it led, not only its all-time hits.
    A track is its own song, so tracks get none."""
    if not keys or kind == "tracks":
        return {}
    idx = {p: i for i, p in enumerate(periods)}
    out = {k: [[] for _ in periods] for k in keys}
    for r in ctx.rows(
        f"""
        WITH {_songs_sql(kind)},
        t AS (SELECT date_trunc('{gran}', d) AS per, k, song, sum(mins) AS m FROM s GROUP BY 1, 2, 3)
        SELECT strftime(per, '%Y-%m-%d') AS per, k,
               list(song ORDER BY m DESC, song)[1:{PERIOD_SONGS}] AS songs
        FROM t GROUP BY 1, 2
        """,
        [keys],
    ):
        if r["per"] in idx:
            out[r["k"]][idx[r["per"]]] = r["songs"]
    return out


# Each period counts CLIMB_DECAY times the one after it. At 0.7 one huge month kept an artist
# at #1 for 19 months of a real history (the chart's #1 was that month's top in 48% of months);
# 0.5 is about as quick as a 3-month window (61%, longest reign 7 months) yet still smooth.
CLIMB_DECAY = 0.5
# Who gets one of the chart's lines: everyone competes on score x weight, where lines already on
# the chart count fully, ones back after a break (or in the true top slots 2+ periods running)
# x0.8 and first-time newcomers x0.6. A newcomer must clearly outplay someone to take a slot, which
# keeps the bottom of the chart from churning, but a strong debut still shows the same period and
# a line you stop playing drops off at once. Chosen over a join/leave rule with timers, which was
# calmer but held slots for artists the user had stopped playing (one sat at #10 while truly #69).
CHALLENGER_BACK, CHALLENGER_NEW = 0.8, 0.6

Scores = list[dict[str, float]]  # per period: key -> score, only keys with a score above 0


def _order(s: dict[str, float]) -> list[str]:
    return sorted(s, key=lambda k: (-s[k], k))


def _pick_challenger(scores: Scores, slots: int) -> list[list[str]]:
    """The keys drawn in each period, best first."""
    streak: dict[str, int] = {}
    ever: set[str] = set()
    prev: set[str] = set()
    out = []
    for s in scores:
        true_rank = {k: j + 1 for j, k in enumerate(_order(s))}
        for k in set(true_rank) | set(streak):
            streak[k] = streak.get(k, 0) + 1 if true_rank.get(k, slots + 1) <= slots else 0
        adj = {
            k: v
            * (
                1.0
                if k in prev
                else CHALLENGER_BACK
                if k in ever or streak.get(k, 0) >= 2
                else CHALLENGER_NEW
            )
            for k, v in s.items()
        }
        drawn = _order(adj)[:slots]
        ever |= set(drawn)
        prev = set(drawn)
        out.append(drawn)
    return out


def climb(ctx: Ctx, kind: str = "artists", slots: int = 10) -> dict[str, Any]:
    """Rank over time of the user's favourites: standings "lately" as of each period, not that
    period's own top.

    Scores decay smoothly (recent periods weigh most), so lines glide instead of jumping when an
    old period leaves a fixed window. Who gets a line follows the challenger weights above. Drawn
    lines get their position in that order; off-chart periods are reported as `slots + 1` so lines
    dive below the axis.
    """
    key = key_sql(kind)
    where = "WHERE album IS NOT NULL" if kind == "albums" else ""
    gran = _granularity(ctx, 120)
    per = f"SELECT per, row_number() OVER (ORDER BY per) - 1 AS i FROM ({_period_grid_sql(gran)})"
    # decayed(i) = sum_j m_j * DECAY^(i-j), rewritten as DECAY^i * running sum of m_j * DECAY^-j
    # so one window computes it.
    decay = f"pow({CLIMB_DECAY}, i) * sum(m * pow({CLIMB_DECAY}, -i)) OVER (PARTITION BY k ORDER BY i)"
    rows = ctx.rows(
        f"""
        WITH per AS ({per}),
        raw AS (
            SELECT date_trunc('{gran}', d) AS per, {key} AS k, sum(mins) AS m FROM p {where} GROUP BY 1, 2
        ),
        cand AS (SELECT k FROM raw GROUP BY k ORDER BY sum(m) DESC, k LIMIT 300),
        grid AS (
            SELECT per.i, cand.k, coalesce(raw.m, 0) AS m
            FROM per CROSS JOIN cand LEFT JOIN raw ON raw.per = per.per AND raw.k = cand.k
        ),
        scored AS (SELECT i, k, {decay} AS s FROM grid)
        SELECT i, k, s FROM scored WHERE s > 0
        """
    )
    periods = [
        r["per"]
        for r in ctx.rows(
            f"SELECT strftime(per, '%Y-%m-%d') AS per FROM ({_period_grid_sql(gran)}) ORDER BY 1"
        )
    ]
    n = len(periods)
    scores: Scores = [{} for _ in range(n)]
    for r in rows:
        scores[r["i"]][r["k"]] = r["s"]
    ranks: dict[str, list[float]] = {}
    for i, drawn in enumerate(_pick_challenger(scores, slots)):
        for j, k in enumerate(drawn):
            ranks.setdefault(k, [slots + 1] * n)[i] = j + 1
    info = _entities(ctx, kind, list(ranks))
    leaders = [k for k, rk in ranks.items() if 1 in rk]
    moments = _period_songs(ctx, kind, gran, leaders, periods)
    items = []
    for k, rk in ranks.items():
        e = info.get(k, {"k": k, "name": k})
        e["ranks"] = rk
        e["best"] = min(rk)
        e["period_songs"] = moments.get(k, [])
        items.append(e)
    items.sort(key=lambda e: (e["best"], -sum(1 for x in e["ranks"] if x <= slots), e["k"]))
    return {
        "kind": kind,
        "granularity": gran,
        "slots": slots,
        "periods": periods,
        "items": items,
    }


def race(ctx: Ctx, kind: str = "artists", top_n: int = 15, max_items: int = 45) -> dict[str, Any]:
    """Cumulative minutes per period for every entity that ever enters the top `top_n`.

    The frontend interpolates between periods, so bars glide instead of jumping.
    """
    key = key_sql(kind)
    where = "WHERE album IS NOT NULL" if kind == "albums" else ""
    gran = _granularity(ctx, 150)
    rows = ctx.rows(
        f"""
        WITH per AS ({_period_grid_sql(gran)}),
        raw AS (
            SELECT date_trunc('{gran}', d) AS per, {key} AS k, sum(mins) AS m FROM p {where} GROUP BY 1, 2
        ),
        cand AS (SELECT k FROM raw GROUP BY k ORDER BY sum(m) DESC LIMIT 300),
        cum AS (
            SELECT per.per, cand.k,
                   sum(coalesce(raw.m, 0)) OVER (PARTITION BY cand.k ORDER BY per.per) AS v
            FROM per CROSS JOIN cand LEFT JOIN raw ON raw.per = per.per AND raw.k = cand.k
        ),
        ranked AS (
            SELECT *, row_number() OVER (PARTITION BY per ORDER BY v DESC, k) AS rank FROM cum WHERE v > 0
        ),
        chosen AS (SELECT k FROM ranked WHERE rank <= ? GROUP BY k ORDER BY min(rank) LIMIT ?)
        SELECT strftime(per, '%Y-%m-%d') AS per, k, v FROM cum WHERE k IN (SELECT k FROM chosen) ORDER BY per
        """,
        [top_n, max_items],
    )
    periods = sorted({r["per"] for r in rows})
    idx = {p: i for i, p in enumerate(periods)}
    values: dict[str, list[float]] = {}
    for r in rows:
        values.setdefault(r["k"], [0.0] * len(periods))[idx[r["per"]]] = round(r["v"], 1)
    info = _entities(ctx, kind, list(values))
    # Whoever has the most minutes at some period end; the bars only cross between periods.
    # Ties go to the smaller key, as in the SQL ranking above.
    leaders = (
        {min(values, key=lambda k: (-values[k][i], k)) for i in range(len(periods))} if values else set()
    )
    moments = _period_songs(ctx, kind, gran, sorted(leaders), periods)
    items = []
    for k, v in values.items():
        e = info.get(k, {"k": k, "name": k})
        e["values"] = v
        e["period_songs"] = moments.get(k, [])
        items.append(e)
    items.sort(key=lambda e: -e["values"][-1] if e["values"] else 0)
    return {"kind": kind, "granularity": gran, "periods": periods, "items": items}


# ------------------------------------------------------------------ 02 When you listen


def rhythm(ctx: Ctx) -> dict[str, Any]:
    clock = ctx.rows(
        "SELECT h AS hour, sum(mins) AS minutes, count(*) FILTER (WHERE counted) AS streams "
        "FROM p GROUP BY 1 ORDER BY 1"
    )
    by_hour = {r["hour"]: r for r in clock}
    clock = [by_hour.get(h, {"hour": h, "minutes": 0, "streams": 0}) for h in range(24)]
    peak = max(clock, key=lambda r: r["minutes"]) if clock else None
    chrono = ctx.val("SELECT sum(((h + 19) % 24 + minute(lts) / 60.0) * mins) / nullif(sum(mins), 0) FROM p")
    score = None if chrono is None else max(0.0, min(100.0, (chrono - 6) / 10 * 100))
    chronotype = _label(score, [(38, "Early bird"), (62, "Balanced")], "Night owl")
    weekday = ctx.rows(
        "SELECT dow, sum(mins) AS minutes, sum(mins) / count(DISTINCT d) AS avg_minutes "
        "FROM p GROUP BY 1 ORDER BY 1"
    )
    for w in weekday:
        w["label"] = DOW[w["dow"] - 1]
    busiest = max(weekday, key=lambda r: r["minutes"]) if weekday else None
    months = ctx.rows("SELECT month(d) AS month, sum(mins) AS minutes FROM p GROUP BY 1 ORDER BY 1")
    calendar = ctx.rows("SELECT d AS date, sum(mins) AS minutes FROM p GROUP BY 1 ORDER BY 1")
    streaks = ctx.rows(
        """
        WITH days AS (SELECT DISTINCT d FROM p),
        g AS (SELECT d, date_diff('day', DATE '2000-01-01', d) - row_number() OVER (ORDER BY d) AS grp FROM days)
        SELECT min(d) AS start, max(d) AS "end", count(*) AS days FROM g GROUP BY grp ORDER BY "end" DESC
        """
    )
    longest = max(streaks, key=lambda s: s["days"]) if streaks else None
    t = totals(ctx)
    span = (t["last_day"] - t["first_day"]).days + 1 if t.get("first_day") else 0
    return {
        "clock": clock,
        "peak_hour": peak["hour"] if peak and peak["minutes"] else None,
        "chronotype": {"label": chronotype, "score": score, "mean_hour": ((chrono or 0) + 5) % 24},
        "weekday": weekday,
        "busiest_weekday": busiest["label"] if busiest else None,
        "months": months,
        "calendar": calendar,
        "longest_streak": longest,
        "latest_streak": streaks[0] if streaks else None,
        "active_days": t.get("active_days"),
        "span_days": span,
    }


# ------------------------------------------------------------------ 03 Your sound


def sound(ctx: Ctx) -> dict[str, Any]:
    ensure_meta_view(ctx)
    agg = ctx.row(
        f"""
        SELECT
            sum(mins) FILTER (WHERE valence >= 0.5 AND energy >= 0.5) AS pumped,
            sum(mins) FILTER (WHERE valence < 0.5 AND energy >= 0.5) AS intense,
            sum(mins) FILTER (WHERE valence >= 0.5 AND energy < 0.5) AS chill,
            sum(mins) FILTER (WHERE valence < 0.5 AND energy < 0.5) AS moody,
            sum(mins) FILTER (WHERE valence IS NOT NULL) AS covered,
            sum(mins) AS total,
            {wavg("tempo")} AS tempo, {wavg("energy")} AS energy, {wavg("valence")} AS valence,
            {wavg("danceability")} AS danceability, {wavg("acousticness")} AS acousticness,
            {wavg("instrumentalness")} AS instrumentalness, {wavg("speechiness")} AS speechiness,
            {wavg("liveness")} AS liveness, {wavg("loudness")} AS loudness
        FROM pm
        """
    )
    covered = agg.get("covered") or 0
    quads = {
        q: (agg.get(q) or 0) / covered if covered else 0 for q in ("pumped", "intense", "chill", "moody")
    }
    headline = max(quads, key=quads.get) if covered else None
    tempo = agg.get("tempo")
    pace = _label(tempo, [(95, "Laid-back"), (112, "Steady"), (126, "Upbeat")], "Racing")
    vibe = []
    if (agg.get("danceability") or 0) > 0.62:
        vibe.append("Danceable")
    if (agg.get("energy") or 0) > 0.68:
        vibe.append("High-energy")
    if (agg.get("acousticness") or 0) > 0.4:
        vibe.append("Acoustic")
    if (agg.get("instrumentalness") or 0) > 0.25:
        vibe.append("Instrumental")
    if (agg.get("valence") or 1) < 0.38:
        vibe.append("Melancholic")
    if (agg.get("valence") or 0) > 0.6:
        vibe.append("Sunny")
    if (agg.get("speechiness") or 0) > 0.14:
        vibe.append("Lyric-heavy")
    if not vibe and covered:
        vibe.append("Balanced")
    points = ctx.rows(
        """
        SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
               any_value(valence) AS valence, any_value(energy) AS energy, sum(mins) AS minutes
        FROM pm WHERE valence IS NOT NULL GROUP BY tkey ORDER BY minutes DESC LIMIT 150
        """
    )
    for pt in points:
        with_image("tracks", pt)
    return {
        "coverage": covered / agg["total"] if agg.get("total") else 0,
        "quadrants": quads,
        "headline": headline,
        "word": headline.capitalize() if headline else None,
        "averages": {
            k: agg.get(k)
            for k in (
                "tempo",
                "energy",
                "valence",
                "danceability",
                "acousticness",
                "instrumentalness",
                "speechiness",
                "liveness",
                "loudness",
            )
        },
        "pace": pace,
        "vibe": vibe,
        "points": points,
    }


# ------------------------------------------------------------------ 04 Your taste


def taste(ctx: Ctx) -> dict[str, Any]:
    ensure_meta_view(ctx)
    genres = ctx.rows(
        """
        SELECT g AS name, sum(w) AS minutes FROM (
            SELECT unnest(genres) AS g, mins / len(genres) AS w FROM pm WHERE len(genres) > 0
        ) GROUP BY 1 ORDER BY 2 DESC LIMIT 25
        """
    )
    gtotal = sum(g["minutes"] for g in genres) or 0
    for g in genres:
        g["share"] = g["minutes"] / gtotal if gtotal else 0
    acc, taste_range = 0.0, 0
    for g in genres:
        if acc >= 0.8:
            break
        acc += g["share"]
        taste_range += 1
    pop = ctx.val(f"SELECT {wavg('popularity')} FROM pm")
    decades = ctx.rows(
        """
        SELECT (release_year // 10) * 10 AS decade, sum(mins) AS minutes FROM pm
        WHERE release_year IS NOT NULL GROUP BY 1 ORDER BY 1
        """
    )
    gems = ctx.rows(
        """
        SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
               any_value(popularity) AS popularity, count(*) FILTER (WHERE counted) AS streams
        FROM pm WHERE popularity IS NOT NULL AND popularity < 35
        GROUP BY tkey HAVING streams >= 3 ORDER BY streams DESC LIMIT 8
        """
    )
    hits = ctx.rows(
        """
        SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
               any_value(popularity) AS popularity, count(*) FILTER (WHERE counted) AS streams
        FROM pm WHERE popularity IS NOT NULL AND popularity >= 75
        GROUP BY tkey HAVING streams >= 3 ORDER BY streams DESC LIMIT 8
        """
    )
    for r in gems + hits:
        with_image("tracks", r)
    coverage = ctx.val("SELECT sum(mins) FILTER (WHERE len(genres) > 0) / nullif(sum(mins), 0) FROM pm")
    return {
        "genres": genres,
        "genre_coverage": coverage or 0,
        "mainstream": {
            "score": pop,
            "label": _label(pop, [(40, "Underground"), (65, "In the mix")], "Mainstream"),
        },
        "taste_range": {
            "count": taste_range if genres else None,
            "label": None
            if not genres
            else _label(taste_range, [(4, "Loyalist"), (7, "Adventurous")], "Explorer"),
        },
        "decades": decades,
        "hidden_gems": gems,
        "big_hits": hits,
    }


# ------------------------------------------------------------------ 05 How you listen


REASON_START = {
    "clickrow": "Picked it yourself",
    "trackdone": "Autoplay / next in queue",
    "fwdbtn": "Skipped forward to it",
    "backbtn": "Went back for it",
    "playbtn": "Hit play",
    "appload": "Opened the app",
    "remote": "Remote / Connect",
    "clickside": "From the sidebar",
}
REASON_END = {
    "trackdone": "Finished",
    "fwdbtn": "Skipped",
    "endplay": "Stopped",
    "backbtn": "Went back",
    "logout": "Logged out / closed",
    "remote": "Changed on another device",
}


def behavior(ctx: Ctx) -> dict[str, Any]:
    ensure_sessions(ctx)
    t = totals(ctx)
    shuffle = t.get("shuffle_rate")
    skip = t.get("skip_rate")
    sessions = ctx.row(
        """
        SELECT count(*) AS count, median(wall_minutes) AS median_minutes, avg(wall_minutes) AS avg_minutes,
               avg(plays) AS avg_tracks,
               count(*) FILTER (WHERE wall_minutes < 15) AS b1,
               count(*) FILTER (WHERE wall_minutes >= 15 AND wall_minutes < 30) AS b2,
               count(*) FILTER (WHERE wall_minutes >= 30 AND wall_minutes < 60) AS b3,
               count(*) FILTER (WHERE wall_minutes >= 60 AND wall_minutes < 120) AS b4,
               count(*) FILTER (WHERE wall_minutes >= 120) AS b5
        FROM sess
        """
    )
    longest = ctx.row("SELECT * FROM sess ORDER BY wall_minutes DESC LIMIT 1")
    repeat = ctx.rows(
        """
        WITH s AS (
            SELECT *, row_number() OVER (ORDER BY ts) - row_number() OVER (PARTITION BY tkey ORDER BY ts) AS grp
            FROM p
        ), runs AS (
            SELECT tkey, count(*) AS n FROM s GROUP BY tkey, grp HAVING count(*) >= 2
        )
        SELECT r.tkey AS k, any_value(x.track) AS name, any_value(x.artist) AS artist,
               any_value(x.track_id) AS track_id, count(*) AS loops, max(n) AS best
        FROM runs r JOIN (SELECT DISTINCT ON (tkey) tkey, track, artist, track_id FROM p) x ON x.tkey = r.tkey
        GROUP BY r.tkey ORDER BY loops DESC, best DESC LIMIT 8
        """
    )
    for r in repeat:
        with_image("tracks", r)
    starts = ctx.rows(
        "SELECT reason_start AS reason, count(*) AS plays FROM p WHERE reason_start IS NOT NULL "
        "GROUP BY 1 ORDER BY 2 DESC"
    )
    ends = ctx.rows(
        "SELECT reason_end AS reason, count(*) AS plays FROM p WHERE reason_end IS NOT NULL "
        "GROUP BY 1 ORDER BY 2 DESC"
    )
    for r in starts:
        r["label"] = REASON_START.get(r["reason"], r["reason"])
    for r in ends:
        r["label"] = REASON_END.get(r["reason"], r["reason"])
    completion = ctx.val("SELECT avg((reason_end = 'trackdone')::INT) FROM p")
    picked = ctx.val(
        "SELECT avg((reason_start IN ('clickrow', 'playbtn', 'backbtn'))::INT) FROM p WHERE reason_start IS NOT NULL"
    )
    return {
        "shuffle": {
            "rate": shuffle,
            "label": _label(shuffle, [(0.35, "Curator"), (0.6, "A bit of both")], "Shuffler"),
        },
        "skip": {
            "rate": skip,
            "label": _label(skip, [(0.2, "Locked in"), (0.4, "Selective")], "Restless"),
        },
        "hand_picked_rate": picked,
        "sessions": sessions,
        "session_buckets": [
            {"label": "< 15 min", "count": sessions.get("b1", 0)},
            {"label": "15–30 min", "count": sessions.get("b2", 0)},
            {"label": "30–60 min", "count": sessions.get("b3", 0)},
            {"label": "1–2 h", "count": sessions.get("b4", 0)},
            {"label": "2 h +", "count": sessions.get("b5", 0)},
        ],
        "longest_session": longest or None,
        "on_repeat": repeat,
        "reason_start": starts,
        "reason_end": ends,
        "completion_rate": completion,
    }


# ------------------------------------------------------------------ 06 Discovery & loyalty


def discovery(ctx: Ctx) -> dict[str, Any]:
    ctx.cur.execute(
        "CREATE OR REPLACE TEMP TABLE firsts AS SELECT artist_key, min(d) AS fd, mode(artist) AS artist "
        "FROM pa GROUP BY 1"
    )
    warmup = (ctx.first + timedelta(days=60)) if ctx.first else None
    share = ctx.val(
        """
        SELECT avg((p.d - f.fd <= 30)::INT) FROM p JOIN firsts f USING (artist_key)
        WHERE p.counted AND (?::DATE IS NULL OR p.d >= ?::DATE)
        """,
        [warmup, warmup],
    )
    new_per_month = ctx.rows(
        """
        SELECT strftime(date_trunc('month', fd), '%Y-%m') AS month, count(*) AS artists
        FROM firsts WHERE fd BETWEEN (SELECT min(d) FROM p) AND (SELECT max(d) FROM p)
        GROUP BY 1 ORDER BY 1
        """
    )
    avg_new = sum(r["artists"] for r in new_per_month) / len(new_per_month) if new_per_month else None
    one_offs = ctx.row(
        """
        WITH c AS (SELECT tkey, count(*) FILTER (WHERE counted) AS n FROM pa GROUP BY 1)
        SELECT count(*) FILTER (WHERE c.n = 1) AS count, count(*) AS total
        FROM (SELECT DISTINCT tkey FROM p) x JOIN c USING (tkey)
        """
    )
    back = ctx.rows(
        """
        WITH ad AS (SELECT DISTINCT artist_key, d FROM pa),
        g AS (SELECT artist_key, d, d - lag(d) OVER (PARTITION BY artist_key ORDER BY d) AS gap FROM ad),
        ret AS (
            SELECT artist_key, arg_max(gap, d) AS gap, max(d) AS returned FROM g
            WHERE gap >= 180 AND d BETWEEN (SELECT min(d) FROM p) AND (SELECT max(d) FROM p)
            GROUP BY 1
        )
        SELECT f.artist AS name, f.artist, r.gap AS gap_days, r.returned,
               (SELECT count(*) FROM p WHERE p.artist_key = r.artist_key AND p.d >= r.returned AND p.counted) AS streams
        FROM ret r JOIN firsts f USING (artist_key)
        ORDER BY streams DESC LIMIT 8
        """
    )
    momentum = ctx.rows(
        """
        WITH b AS (SELECT max(d) AS e FROM p),
        w AS (
            SELECT artist_key, mode(artist) AS artist,
                   count(*) FILTER (WHERE counted AND d > (SELECT e FROM b) - 90) AS recent,
                   count(*) FILTER (WHERE counted AND d <= (SELECT e FROM b) - 90 AND d > (SELECT e FROM b) - 180) AS before
            FROM p GROUP BY 1
        )
        SELECT artist AS name, artist, recent, before, (recent + 1.0) / (before + 1.0) AS growth
        FROM w WHERE recent >= 8 ORDER BY growth DESC, recent DESC LIMIT 8
        """
    )
    newest = ctx.rows(
        """
        SELECT f.artist AS name, f.artist, f.fd AS first_played, count(*) FILTER (WHERE p.counted) AS streams
        FROM p JOIN firsts f USING (artist_key)
        WHERE f.fd BETWEEN (SELECT min(d) FROM p) AND (SELECT max(d) FROM p)
        GROUP BY f.artist, f.fd ORDER BY streams DESC LIMIT 8
        """
    )
    ride = ctx.rows(
        """
        SELECT mode(artist) AS name, mode(artist) AS artist,
               count(DISTINCT date_trunc('month', d)) AS months, count(*) FILTER (WHERE counted) AS streams
        FROM p GROUP BY artist_key ORDER BY months DESC, streams DESC LIMIT 8
        """
    )
    for lst in (back, momentum, newest, ride):
        for r in lst:
            with_image("artists", r)
    total_months = ctx.val("SELECT count(DISTINCT date_trunc('month', d)) FROM p")
    return {
        "new_artist_share": share,
        "label": _label(share, [(0.25, "Loyalist"), (0.45, "Open to new music")], "Explorer"),
        "new_artists_per_month": new_per_month,
        "avg_new_artists_per_month": avg_new,
        "one_offs": one_offs,
        "back_in_rotation": back,
        "gaining_momentum": momentum,
        "best_discoveries": newest,
        "ride_or_die": ride,
        "total_months": total_months,
    }


FORGOTTEN_MIN_PLAYS = 5
FORGOTTEN_QUIET_DAYS = 90
FORGOTTEN_HORIZON_DAYS = 180
FORGOTTEN_LIST = 10


def forgotten(ctx: Ctx) -> dict[str, Any]:
    """Songs played a lot in the period that have gone quiet for 90+ days.

    Ranked by plain play count: on a real history, finished/chosen/skip-based "love" scores
    did no better than play count at predicting which quiet songs came back (see
    docs/forgotten-favourites.md), so the simplest rule ships.
    """
    if ctx.last is None:
        return {"tracks": [], "total": 0, "track_record": None, "quiet_days": FORGOTTEN_QUIET_DAYS}
    quiet_before = ctx.last - timedelta(days=FORGOTTEN_QUIET_DAYS)
    tracks = ctx.rows(
        """
        WITH last AS (SELECT tkey, max(d) AS last_played FROM pa GROUP BY 1)
        SELECT p.tkey AS k, mode(p.track) AS name, mode(p.artist) AS artist, mode(p.track_id) AS track_id,
               count(*) FILTER (WHERE p.counted) AS plays, any_value(l.last_played) AS last_played,
               count(*) OVER () AS total
        FROM p JOIN last l USING (tkey)
        WHERE l.last_played < ?
        GROUP BY p.tkey
        HAVING count(*) FILTER (WHERE p.counted) >= ?
        ORDER BY plays DESC, last_played DESC, k
        LIMIT ?
        """,
        [quiet_before, FORGOTTEN_MIN_PLAYS, FORGOTTEN_LIST],
    )
    total = tracks[0]["total"] if tracks else 0
    for r in tracks:
        del r["total"]
        r["id"] = r["k"]
        r["quiet_days"] = (ctx.last - r["last_played"]).days
        with_image("tracks", r)
    return {
        "tracks": tracks,
        "total": total,
        "track_record": _forgotten_track_record(ctx),
        "quiet_days": FORGOTTEN_QUIET_DAYS,
    }


def _forgotten_track_record(ctx: Ctx) -> dict[str, Any] | None:
    """Backtest the rule on the user's own past: at each month start, build the list from
    earlier plays only and check whether its songs were played again within 180 days."""
    row = ctx.row(
        """
        WITH cut AS (
            SELECT CAST(t AS DATE) AS t
            FROM generate_series(date_trunc('month', ?::DATE + 240), ?::DATE - ?, INTERVAL 1 MONTH) g(t)
        ),
        hist AS (
            SELECT cut.t, pa.tkey, count(*) FILTER (WHERE pa.counted) AS plays, max(pa.d) AS last_played
            FROM cut JOIN pa ON pa.d < cut.t GROUP BY 1, 2
        ),
        cand AS (
            SELECT *, row_number() OVER (PARTITION BY t ORDER BY plays DESC, last_played DESC, tkey) AS rk
            FROM hist WHERE plays >= ? AND last_played < t - ?
        ),
        fut AS (
            SELECT DISTINCT cut.t, pa.tkey FROM cut JOIN pa ON pa.counted AND pa.d >= cut.t AND pa.d < cut.t + ?
        ),
        scored AS (
            SELECT c.t, c.rk, f.tkey IS NOT NULL AS back FROM cand c LEFT JOIN fut f USING (t, tkey)
        ),
        per AS (  -- months without a full list can't say how good the list is
            SELECT t, avg(back::INT) FILTER (WHERE rk <= ?) AS list_rate, avg(back::INT) AS any_rate
            FROM scored GROUP BY t HAVING count(*) >= 2 * ?
        )
        SELECT count(*) AS cutoffs, avg(list_rate) AS list_rate, avg(any_rate) AS any_rate FROM per
        """,
        [
            ctx.first,
            ctx.last,
            FORGOTTEN_HORIZON_DAYS,
            FORGOTTEN_MIN_PLAYS,
            FORGOTTEN_QUIET_DAYS,
            FORGOTTEN_HORIZON_DAYS,
            FORGOTTEN_LIST,
            FORGOTTEN_LIST,
        ],
    )
    if not row or (row["cutoffs"] or 0) < 3:
        return None
    return row


# ------------------------------------------------------------------ 07 Your music, over time


def over_time(ctx: Ctx) -> dict[str, Any]:
    ensure_meta_view(ctx)
    years = ctx.rows(
        """
        SELECT year(d) AS year, sum(mins) AS minutes, count(*) FILTER (WHERE counted) AS streams,
               count(DISTINCT artist_key) AS artists, count(DISTINCT tkey) AS tracks,
               mode(artist) AS top_artist_mode
        FROM p GROUP BY 1 ORDER BY 1
        """
    )
    tops = ctx.rows(
        """
        WITH a AS (SELECT year(d) AS y, mode(artist) AS artist, sum(mins) AS m FROM p GROUP BY 1, artist_key),
        t AS (SELECT year(d) AS y, mode(track) AS track, mode(artist) AS artist, mode(track_id) AS track_id,
                     sum(mins) AS m FROM p GROUP BY 1, tkey)
        SELECT a.y, arg_max(a.artist, a.m) AS top_artist,
               (SELECT arg_max(track, m) FROM t WHERE t.y = a.y) AS top_track,
               (SELECT arg_max(artist, m) FROM t WHERE t.y = a.y) AS top_track_artist,
               (SELECT arg_max(track_id, m) FROM t WHERE t.y = a.y) AS top_track_id
        FROM a GROUP BY a.y
        """
    )
    by = {r["y"]: r for r in tops}
    for y in years:
        t = by.get(y["year"], {})
        y.pop("top_artist_mode", None)
        y["top_artist"] = t.get("top_artist")
        y["top_artist_image"] = with_image("artists", {"name": t.get("top_artist")})["image"]
        y["top_track"] = t.get("top_track")
        y["top_track_artist"] = t.get("top_track_artist")
        y["top_track_image"] = with_image(
            "tracks",
            {
                "name": t.get("top_track"),
                "artist": t.get("top_track_artist"),
                "track_id": t.get("top_track_id"),
            },
        )["image"]
    age = ctx.row(
        """
        SELECT sum(mins) FILTER (WHERE year(d) - release_year <= 1) / nullif(sum(mins) FILTER (WHERE release_year IS NOT NULL), 0) AS new_share,
               sum(release_year * mins) FILTER (WHERE release_year IS NOT NULL) / nullif(sum(mins) FILTER (WHERE release_year IS NOT NULL), 0) AS avg_release_year,
               sum((year(d) - release_year) * mins) FILTER (WHERE release_year IS NOT NULL) / nullif(sum(mins) FILTER (WHERE release_year IS NOT NULL), 0) AS avg_age,
               sum(mins) FILTER (WHERE release_year IS NOT NULL) / nullif(sum(mins), 0) AS coverage
        FROM pm
        """
    )
    time_machine = ctx.rows(
        """
        (SELECT 'oldest' AS side, tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
                any_value(release_date) AS release_date, any_value(release_year) AS release_year,
                count(*) FILTER (WHERE counted) AS streams
         FROM pm WHERE release_year IS NOT NULL GROUP BY tkey HAVING streams >= 2
         ORDER BY release_year, release_date LIMIT 5)
        UNION ALL
        (SELECT 'newest', tkey, mode(track), mode(artist), mode(track_id), any_value(release_date),
                any_value(release_year), count(*) FILTER (WHERE counted) AS streams
         FROM pm WHERE release_year IS NOT NULL GROUP BY tkey HAVING streams >= 2
         ORDER BY any_value(release_date) DESC LIMIT 5)
        """
    )
    for r in time_machine:
        with_image("tracks", r)
    avg_age = age.get("avg_age")
    return {
        "years": years,
        "music_age": {
            **age,
            "label": _label(
                avg_age,
                [(1.5, "Fresh off the press"), (5, "Recent favourites"), (12, "Catalogue diver")],
                "Old soul",
            ),
        },
        "time_machine": {
            "oldest": [r for r in time_machine if r["side"] == "oldest"],
            "newest": [r for r in time_machine if r["side"] == "newest"],
        },
    }


# ------------------------------------------------------------------ 08 How your taste changes


def evolution(ctx: Ctx) -> dict[str, Any]:
    ensure_meta_view(ctx)
    top_genres = [
        r["g"]
        for r in ctx.rows(
            """
            SELECT g, sum(w) FROM (SELECT unnest(genres) AS g, mins / len(genres) AS w FROM pm WHERE len(genres) > 0)
            GROUP BY 1 ORDER BY 2 DESC LIMIT 6
            """
        )
    ]
    mix = ctx.rows(
        """
        WITH g AS (
            SELECT year(d) AS year, unnest(genres) AS g, mins / len(genres) AS w FROM pm WHERE len(genres) > 0
        )
        SELECT year, g AS genre, sum(w) / sum(sum(w)) OVER (PARTITION BY year) AS share
        FROM g GROUP BY 1, 2 QUALIFY list_contains(?, genre) ORDER BY 1
        """,
        [top_genres],
    )
    granularity = "month" if (ctx.val("SELECT count(DISTINCT year(d)) FROM p") or 0) <= 3 else "quarter"
    mood = ctx.rows(
        f"""
        SELECT strftime(date_trunc('{granularity}', d), '%Y-%m') AS period,
               {wavg("valence")} AS valence, {wavg("energy")} AS energy, {wavg("danceability")} AS danceability
        FROM pm GROUP BY 1 HAVING count(valence) >= 5 ORDER BY 1
        """
    )
    day_night = ctx.rows(
        f"""
        SELECT CASE WHEN h BETWEEN 6 AND 17 THEN 'day' ELSE 'night' END AS part,
               {wavg("valence")} AS valence, {wavg("energy")} AS energy, {wavg("danceability")} AS danceability,
               {wavg("acousticness")} AS acousticness, {wavg("tempo")} AS tempo, sum(mins) AS minutes
        FROM pm GROUP BY 1
        """
    )
    mainstream = ctx.rows(
        f"SELECT year(d) AS year, {wavg('popularity')} AS popularity FROM pm GROUP BY 1 HAVING count(popularity) >= 5 ORDER BY 1"
    )
    diversity = ctx.rows(
        """
        WITH a AS (SELECT year(d) AS year, artist_key, count(*) AS n FROM p WHERE counted GROUP BY 1, 2),
        r AS (SELECT *, row_number() OVER (PARTITION BY year ORDER BY n DESC) AS rk FROM a)
        SELECT year, count(*) AS artists, sum(n) FILTER (WHERE rk <= 10) * 1.0 / sum(n) AS top10_share
        FROM r GROUP BY 1 ORDER BY 1
        """
    )
    return {
        "genres": top_genres,
        "genre_mix": mix,
        "mood_drift": mood,
        "mood_granularity": granularity,
        "day_night": day_night,
        "mainstream_trend": mainstream,
        "diversity": diversity,
    }


# ------------------------------------------------------------------ 09 The detail in your sound

KEYS = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"]


def sound_detail(ctx: Ctx) -> dict[str, Any]:
    ensure_meta_view(ctx)
    tempo = ctx.rows(
        """
        WITH t AS (
            SELECT CAST(least(greatest(floor(tempo / 10) * 10, 60), 200) AS INTEGER) AS bpm, tkey,
                   mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id, sum(mins) AS minutes
            FROM pm WHERE tempo > 0 GROUP BY 1, 2
        ), r AS (
            SELECT *, row_number() OVER (PARTITION BY bpm ORDER BY minutes DESC, tkey) AS rk FROM t
        )
        SELECT bpm, sum(minutes) AS minutes,
               coalesce(list({'name': name, 'artist': artist, 'track_id': track_id} ORDER BY rk) FILTER (WHERE rk <= 2), []) AS top
        FROM r GROUP BY bpm ORDER BY bpm
        """
    )
    for b in tempo:
        for t in b["top"]:
            with_image("tracks", t)
    modes = ctx.row(
        "SELECT sum(mins) FILTER (WHERE musical_mode = 1) / nullif(sum(mins) FILTER (WHERE musical_mode IS NOT NULL), 0) AS major FROM pm"
    )
    major = modes.get("major")
    keys = ctx.rows(
        "SELECT musical_key AS key, musical_mode AS mode, sum(mins) AS minutes FROM pm "
        "WHERE musical_key >= 0 GROUP BY 1, 2 ORDER BY 3 DESC"
    )
    for k in keys:
        k["label"] = f"{KEYS[k['key']]} {'major' if k['mode'] == 1 else 'minor'}"

    def top_by(expr: str, order: str = "DESC") -> list[dict]:
        rows = ctx.rows(
            f"""
            SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
                   any_value({expr}) AS value, count(*) FILTER (WHERE counted) AS streams
            FROM pm WHERE {expr} IS NOT NULL GROUP BY tkey HAVING streams >= 3
            ORDER BY value {order}, streams DESC LIMIT 6
            """
        )
        for r in rows:
            with_image("tracks", r)
        return rows

    split = ctx.row(
        """
        SELECT sum(mins) FILTER (WHERE energy >= 0.7 AND tempo >= 118) / nullif(sum(mins) FILTER (WHERE energy IS NOT NULL), 0) AS workout,
               sum(mins) FILTER (WHERE energy <= 0.4) / nullif(sum(mins) FILTER (WHERE energy IS NOT NULL), 0) AS wind_down
        FROM pm
        """
    )
    avg_tempo = ctx.val(f"SELECT {wavg('tempo')} FROM pm")
    return {
        "tempo_histogram": tempo,
        "avg_tempo": avg_tempo,
        "pace": _label(avg_tempo, [(95, "Laid-back"), (112, "Steady"), (126, "Upbeat")], "Racing"),
        "major_share": major,
        "mode_label": _label(major, [(0.45, "Mostly minor"), (0.55, "Even split")], "Mostly major"),
        "keys": keys[:12],
        "most_danceable": top_by("danceability"),
        "most_energetic": top_by("energy"),
        "happiest": top_by("valence"),
        "saddest": top_by("valence", "ASC"),
        "workout_split": split,
    }


# ------------------------------------------------------------------ 10 Your deep cuts


def deep_cuts(ctx: Ctx) -> dict[str, Any]:
    ensure_meta_view(ctx)
    circle = ctx.row(
        """
        WITH a AS (SELECT artist_key, mode(artist) AS artist, count(*) AS n FROM p WHERE counted GROUP BY 1),
        r AS (SELECT *, row_number() OVER (ORDER BY n DESC) AS rk FROM a)
        SELECT sum(n) FILTER (WHERE rk <= 10) * 1.0 / nullif(sum(n), 0) AS top10_share,
               list(artist ORDER BY rk) FILTER (WHERE rk <= 10) AS artists
        FROM r
        """
    )
    albums = ctx.row(
        """
        WITH s AS (
            SELECT *, row_number() OVER (ORDER BY ts) - row_number() OVER (PARTITION BY akey ORDER BY ts) AS grp
            FROM p WHERE album IS NOT NULL
        ), runs AS (
            SELECT akey, count(*) AS n, count(DISTINCT tkey) AS distinct_tracks FROM s GROUP BY akey, grp
        )
        SELECT sum(n) FILTER (WHERE distinct_tracks >= 5) * 1.0 / nullif(sum(n), 0) AS full_album_share,
               count(*) FILTER (WHERE distinct_tracks >= 5) AS full_album_runs
        FROM runs
        """
    )
    committed = ctx.rows(
        """
        WITH s AS (
            SELECT *, row_number() OVER (ORDER BY ts) - row_number() OVER (PARTITION BY akey ORDER BY ts) AS grp
            FROM p WHERE album IS NOT NULL
        ), runs AS (
            SELECT akey, any_value(album) AS album, any_value(artist) AS artist, any_value(track_id) AS track_id,
                   count(DISTINCT tkey) AS distinct_tracks
            FROM s GROUP BY akey, grp
        )
        SELECT akey AS k, any_value(album) AS name, any_value(artist) AS artist, any_value(track_id) AS track_id,
               count(*) AS value
        FROM runs WHERE distinct_tracks >= 5 GROUP BY akey ORDER BY value DESC LIMIT 6
        """
    )
    for r in committed:
        r["id"] = entity_id("albums", r)
        with_image("albums", r)
    one_day = ctx.row(
        """
        SELECT d AS date, tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
               count(*) FILTER (WHERE counted) AS streams
        FROM p GROUP BY d, tkey ORDER BY streams DESC LIMIT 1
        """
    )
    one_day_artist = ctx.row(
        """
        SELECT d AS date, mode(artist) AS name, mode(artist) AS artist, sum(mins) AS minutes,
               count(*) FILTER (WHERE counted) AS streams
        FROM p GROUP BY d, artist_key ORDER BY minutes DESC LIMIT 1
        """
    )
    loyal = ctx.rows(
        """
        SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
               count(*) AS plays
        FROM p GROUP BY tkey HAVING count(*) >= 5 AND count(*) FILTER (WHERE skip) = 0
        ORDER BY plays DESC LIMIT 6
        """
    )
    deepest = ctx.rows(
        """
        SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
               any_value(popularity) AS popularity, count(*) FILTER (WHERE counted) AS streams
        FROM pm WHERE popularity IS NOT NULL GROUP BY tkey HAVING streams >= 5
        ORDER BY popularity ASC, streams DESC LIMIT 6
        """
    )
    for r in loyal + deepest + ([one_day] if one_day else []):
        with_image("tracks", r)
    if one_day_artist:
        with_image("artists", one_day_artist)
    return {
        "inner_circle": circle,
        "album_commitment": {
            **albums,
            "label": _label(
                albums.get("full_album_share"),
                [(0.15, "Singles person"), (0.35, "Mix of both")],
                "Album devotee",
            ),
        },
        "most_committed_albums": committed,
        "most_in_one_day": one_day or None,
        "most_in_one_day_artist": one_day_artist or None,
        "couldnt_skip": loyal,
        "deepest_cuts": deepest,
    }

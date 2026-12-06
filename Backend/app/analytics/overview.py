from __future__ import annotations

from typing import Any

from ..db import Ctx
from .common import (
    entity_id,
    group_select,
    key_sql,
    pct,
    totals,
    with_image,
)


def top_one(ctx: Ctx, kind: str, table: str = "p") -> dict[str, Any] | None:
    where = "WHERE album IS NOT NULL" if kind == "albums" else ""
    r = ctx.row(
        f"""
        SELECT {key_sql(kind)} AS k, {group_select(kind)}, sum(mins) AS minutes,
               coalesce(sum(weight) FILTER (WHERE counted), 0) AS streams
        FROM {table} {where} GROUP BY 1 ORDER BY minutes DESC LIMIT 1
        """
    )
    if not r:
        return None
    r["id"] = entity_id(kind, r)
    return with_image(kind, r)


def top_genre(ctx: Ctx) -> dict[str, Any] | None:
    r = ctx.row(
        """
        SELECT g AS name, sum(w) AS minutes FROM (
            SELECT unnest(am.genres) AS g, p.mins / len(am.genres) AS w
            FROM p JOIN artist_meta am ON am.artist = p.artist_key
            WHERE len(am.genres) > 0
        ) GROUP BY 1 ORDER BY 2 DESC LIMIT 1
        """
    )
    return r or None


# A "chosen" favourite needs this many plays you started yourself, so a handful of lucky clicks
# can't outrank the song you actually played most.
FAVOURITE_MIN_PICKED = 5


def favourite(ctx: Ctx) -> dict[str, Any] | None:
    """The most played track next to the one you chose most (plays weighted by how they started).

    Computed from `raw_mins` and `pw` directly so it reads the same in raw and weighted mode;
    `chosen` is null when both are the same song or the chosen one has too few picked plays.
    """
    rows = ctx.rows(
        """
        WITH t AS (
            SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
                   sum(raw_mins) AS raw_minutes, sum(raw_mins * pw) AS weighted_minutes,
                   count(*) FILTER (WHERE counted) AS plays,
                   count(*) FILTER (WHERE counted AND picked) AS picked
            FROM p GROUP BY 1
        ), r AS (
            SELECT *, row_number() OVER (ORDER BY raw_minutes DESC, k) AS raw_rank,
                   row_number() OVER (ORDER BY weighted_minutes DESC, k) AS weighted_rank
            FROM t
        )
        SELECT * FROM r WHERE raw_rank = 1 OR weighted_rank = 1 ORDER BY raw_rank
        """
    )
    if not rows:
        return None
    for r in rows:
        r["id"] = entity_id("tracks", r)
        with_image("tracks", r)
    most = rows[0]
    chosen = next((r for r in rows if r["weighted_rank"] == 1), None)
    if chosen is None or chosen["k"] == most["k"] or chosen["picked"] < FAVOURITE_MIN_PICKED:
        chosen = None
    return {"most_played": most, "chosen": chosen}


def overview(ctx: Ctx) -> dict[str, Any]:
    t = totals(ctx)
    prev = None
    if not ctx.period.is_all:
        ctx.scoped(ctx.period.prev_start, ctx.period.prev_end, "pp")
        prev = totals(ctx, "pp")
        if not prev.get("plays"):
            prev = None
    span_start = ctx.period.start or t.get("first_day")
    span_end = ctx.period.end or t.get("last_day")
    span_days = (span_end - span_start).days + 1 if span_start and span_end else 0
    t["span_days"] = span_days
    t["minutes_per_day"] = (t["minutes"] / span_days) if span_days else 0

    daily = ctx.rows(
        "SELECT d AS date, sum(mins) AS minutes, coalesce(sum(weight) FILTER (WHERE counted), 0) AS streams "
        "FROM p GROUP BY d ORDER BY d"
    )
    monthly = ctx.rows(
        "SELECT strftime(date_trunc('month', d), '%Y-%m') AS month, sum(mins) AS minutes, "
        "coalesce(sum(weight) FILTER (WHERE counted), 0) AS streams, count(DISTINCT artist_key) AS artists, "
        "count(DISTINCT tkey) AS tracks, count(DISTINCT d) AS active_days "
        "FROM p GROUP BY 1 ORDER BY 1"
    )
    hours = ctx.rows("SELECT h AS hour, sum(mins) AS minutes FROM p GROUP BY 1 ORDER BY 1")
    weekdays = ctx.rows("SELECT dow, sum(mins) AS minutes FROM p GROUP BY 1 ORDER BY 1")
    best_day = ctx.row(
        """
        WITH dd AS (SELECT d, sum(mins) AS minutes, coalesce(sum(weight) FILTER (WHERE counted), 0) AS streams
                    FROM p GROUP BY d ORDER BY minutes DESC LIMIT 1)
        SELECT dd.d AS date, dd.minutes, dd.streams, (SELECT mode(track) FROM p WHERE p.d = dd.d) AS top_track,
               (SELECT mode(artist) FROM p WHERE p.d = dd.d) AS top_artist
        FROM dd
        """
    )
    streak = ctx.row(
        """
        WITH days AS (SELECT DISTINCT d FROM p),
        g AS (SELECT d, date_diff('day', DATE '2000-01-01', d) - row_number() OVER (ORDER BY d) AS grp FROM days)
        SELECT min(d) AS start, max(d) AS "end", count(*) AS days FROM g GROUP BY grp ORDER BY days DESC, start DESC LIMIT 1
        """
    )
    hated_artist = ctx.row(
        """
        SELECT mode(artist) AS name, mode(artist) AS artist, count(*) AS plays,
               avg(skip::INT) AS skip_rate
        FROM p GROUP BY artist_key HAVING count(*) >= 15
        ORDER BY skip_rate DESC, plays DESC LIMIT 1
        """
    )
    hated_track = ctx.row(
        """
        SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
               count(*) AS plays, count(*) FILTER (WHERE skip) AS skips
        FROM p GROUP BY tkey HAVING count(*) >= 5
        ORDER BY skips DESC, plays DESC LIMIT 1
        """
    )
    top = {
        "artist": top_one(ctx, "artists"),
        "track": top_one(ctx, "tracks"),
        "album": top_one(ctx, "albums"),
        "genre": top_genre(ctx),
    }
    changes = (
        {
            k: pct(t.get(k), prev.get(k))
            for k in ("minutes", "streams", "tracks", "artists", "albums", "active_days")
        }
        if prev
        else None
    )
    return {
        "period": ctx.period.__dict__,
        "totals": t,
        "previous": prev,
        "changes": changes,
        "top": top,
        "favourite": favourite(ctx),
        "daily": daily,
        "monthly": monthly,
        "hours": hours,
        "weekdays": weekdays,
        "best_day": best_day or None,
        "streak": streak or None,
        "most_skipped_artist": with_image("artists", hated_artist) if hated_artist else None,
        "most_skipped_track": with_image("tracks", hated_track) if hated_track else None,
    }


# --------------------------------------------------------------------------- top lists


def top_list(
    ctx: Ctx,
    kind: str,
    metric: str = "minutes",
    limit: int = 50,
    offset: int = 0,
    q: str | None = None,
) -> dict[str, Any]:
    if kind == "genres":
        return top_genres(ctx, limit, offset, q)
    order = "streams" if metric == "streams" else "minutes"
    key = key_sql(kind)
    where = "WHERE album IS NOT NULL" if kind == "albums" else ""
    prev_join = ""
    prev_cols = "NULL AS prev_rank"
    if not ctx.period.is_all:
        ctx.scoped(ctx.period.prev_start, ctx.period.prev_end, "pp")
        prev_join = f"""
            LEFT JOIN (
                SELECT k, row_number() OVER (ORDER BY {order} DESC, minutes DESC, k) AS prev_rank FROM (
                    SELECT {key} AS k, sum(mins) AS minutes, coalesce(sum(weight) FILTER (WHERE counted), 0) AS streams
                    FROM pp {where} GROUP BY 1)
            ) prev USING (k)"""
        prev_cols = "prev.prev_rank"
    extra = "count(DISTINCT tkey) AS track_count," if kind != "tracks" else ""
    rows = ctx.rows(
        f"""
        WITH cur AS (
            SELECT {key} AS k, {group_select(kind)}, {extra}
                   sum(mins) AS minutes, coalesce(sum(weight) FILTER (WHERE counted), 0) AS streams,
                   count(*) AS plays, avg(skip::INT) AS skip_rate, count(DISTINCT d) AS days,
                   min(lts) AS first_played, max(lts) AS last_played,
                   sum(raw_mins) AS raw_minutes, count(*) FILTER (WHERE counted) AS raw_streams,
                   count(*) FILTER (WHERE counted AND picked) AS picked
            FROM p {where} GROUP BY 1
        ), ranked AS (
            SELECT *, row_number() OVER (ORDER BY {order} DESC, minutes DESC, k) AS rank,
                   row_number() OVER (ORDER BY raw_{order} DESC, raw_minutes DESC, k) AS raw_rank,
                   sum(minutes) OVER () AS total_minutes, count(*) OVER () AS total_count
            FROM cur
        )
        SELECT ranked.*, {prev_cols} FROM ranked {prev_join}
        WHERE (?::VARCHAR IS NULL OR name ILIKE ? OR artist ILIKE ?)
        ORDER BY rank LIMIT ? OFFSET ?
        """,
        [q, f"%{q}%", f"%{q}%", limit, offset],
    )
    total = rows[0]["total_count"] if rows else 0
    for r in rows:
        r["id"] = entity_id(kind, r)
        r["share"] = r["minutes"] / r["total_minutes"] if r["total_minutes"] else 0
        r["change"] = (r["prev_rank"] - r["rank"]) if r.get("prev_rank") else None
        r["is_new"] = (not ctx.period.is_all) and r.get("prev_rank") is None
        with_image(kind, r)
        r.pop("total_minutes", None)
        r.pop("total_count", None)
    return {"kind": kind, "metric": order, "total": total, "items": rows}


def top_genres(ctx: Ctx, limit: int, offset: int, q: str | None) -> dict[str, Any]:
    rows = ctx.rows(
        """
        WITH g AS (
            SELECT unnest(am.genres) AS genre, p.mins / len(am.genres) AS w, p.counted, p.weight, p.artist
            FROM p JOIN artist_meta am ON am.artist = p.artist_key WHERE len(am.genres) > 0
        ), agg AS (
            SELECT genre AS name, sum(w) AS minutes, coalesce(sum(weight) FILTER (WHERE counted), 0) AS streams,
                   count(DISTINCT artist) AS artist_count
            FROM g GROUP BY 1
        )
        SELECT name, minutes, streams, artist_count,
               row_number() OVER (ORDER BY minutes DESC) AS rank,
               minutes / sum(minutes) OVER () AS share, count(*) OVER () AS total_count
        FROM agg WHERE (?::VARCHAR IS NULL OR name ILIKE ?)
        ORDER BY rank LIMIT ? OFFSET ?
        """,
        [q, f"%{q}%", limit, offset],
    )
    names = [r["name"] for r in rows]
    if names:
        tops = ctx.rows(
            """
            SELECT genre, list(artist ORDER BY m DESC)[:3] AS artists FROM (
                SELECT unnest(am.genres) AS genre, mode(p.artist) AS artist, sum(p.mins) AS m
                FROM p JOIN artist_meta am ON am.artist = p.artist_key
                GROUP BY 1, p.artist_key
            ) WHERE list_contains(?, genre) GROUP BY genre
            """,
            [names],
        )
        by = {t["genre"]: t["artists"] for t in tops}
        for r in rows:
            r["top_artists"] = by.get(r["name"], [])
            r["id"] = r["name"]
            r["image"] = None
    total = rows[0]["total_count"] if rows else 0
    for r in rows:
        r.pop("total_count", None)
    return {"kind": "genres", "metric": "minutes", "total": total, "items": rows}


# --------------------------------------------------------------------------- superlatives


def superlatives(ctx: Ctx) -> list[dict[str, Any]]:
    cards: list[dict[str, Any]] = []

    def card(cid, title, subtitle, icon, items, kind="tracks", value_label=""):
        if items:
            for it in items:
                with_image(kind, it)
            cards.append(
                {
                    "id": cid,
                    "title": title,
                    "subtitle": subtitle,
                    "icon": icon,
                    "kind": kind,
                    "value_label": value_label,
                    "items": items,
                }
            )

    card(
        "obsession",
        "Obsession of the day",
        "The most times you played one song in a single day",
        "flame",
        ctx.rows(
            """
            SELECT d AS date, tkey AS k, mode(track) AS name, mode(artist) AS artist,
                   mode(track_id) AS track_id, count(*) FILTER (WHERE counted) AS value
            FROM p GROUP BY d, tkey ORDER BY value DESC, d DESC LIMIT 10
            """
        ),
        value_label="plays in a day",
    )
    card(
        "binges",
        "Biggest binges",
        "Same song, back to back, no interruptions",
        "repeat",
        ctx.rows(
            """
            WITH s AS (
                SELECT *, row_number() OVER (ORDER BY ts) - row_number() OVER (PARTITION BY tkey ORDER BY ts) AS grp
                FROM p
            )
            SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
                   count(*) AS value, min(lts) AS date, sum(mins) AS minutes
            FROM s GROUP BY tkey, grp HAVING count(*) >= 3 ORDER BY value DESC LIMIT 10
            """
        ),
        value_label="in a row",
    )
    card(
        "skipped",
        "Most skipped",
        "Songs you just couldn't commit to",
        "skip",
        ctx.rows(
            """
            SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
                   count(*) FILTER (WHERE skip) AS value, count(*) AS plays
            FROM p GROUP BY tkey HAVING count(*) FILTER (WHERE skip) >= 2
            ORDER BY value DESC, plays DESC LIMIT 10
            """
        ),
        value_label="skips",
    )
    card(
        "never_skipped",
        "Never skipped",
        "Played start to finish, every single time",
        "heart",
        ctx.rows(
            """
            SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
                   count(*) AS value
            FROM p GROUP BY tkey HAVING count(*) >= 3 AND count(*) FILTER (WHERE skip) = 0
            ORDER BY value DESC LIMIT 10
            """
        ),
        value_label="plays, zero skips",
    )
    card(
        "late_night",
        "Late-night anthems",
        "What you play between midnight and 4 AM",
        "moon",
        ctx.rows(
            """
            SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
                   count(*) FILTER (WHERE counted) AS value
            FROM p WHERE h < 4 GROUP BY tkey HAVING value >= 2 ORDER BY value DESC LIMIT 10
            """
        ),
        value_label="late-night plays",
    )
    card(
        "openers",
        "Day starters",
        "The song that most often kicks off your day",
        "sunrise",
        ctx.rows(
            """
            WITH firsts AS (SELECT * FROM p QUALIFY row_number() OVER (PARTITION BY d ORDER BY ts) = 1)
            SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
                   count(*) AS value
            FROM firsts GROUP BY tkey HAVING count(*) >= 2 ORDER BY value DESC LIMIT 10
            """
        ),
        value_label="days opened",
    )
    card(
        "one_track",
        "One-song wonders",
        "Artists you know for basically one track",
        "target",
        ctx.rows(
            """
            WITH a AS (
                SELECT artist_key, tkey, mode(artist) AS artist, mode(track) AS track,
                       mode(track_id) AS track_id, sum(weight) AS n
                FROM p GROUP BY artist_key, tkey
            ), t AS (
                SELECT artist_key, sum(n) AS total, arg_max(track, n) AS name, arg_max(track_id, n) AS track_id,
                       max(n) AS top_n, any_value(artist) AS artist
                FROM a GROUP BY artist_key
            )
            SELECT artist_key AS k, name, artist, track_id, round(top_n * 100.0 / total) AS value
            FROM t WHERE total >= 10 AND top_n * 1.0 / total >= 0.7 ORDER BY total DESC LIMIT 10
            """
        ),
        value_label="% of their plays",
    )
    card(
        "weekend",
        "Weekend mode",
        "Songs that only come out on Saturdays & Sundays",
        "party",
        ctx.rows(
            """
            SELECT tkey AS k, mode(track) AS name, mode(artist) AS artist, mode(track_id) AS track_id,
                   count(*) FILTER (WHERE counted AND dow >= 6) AS value,
                   count(*) FILTER (WHERE counted) AS total
            FROM p GROUP BY tkey HAVING total >= 4 AND value * 1.0 / total >= 0.75
            ORDER BY value DESC LIMIT 10
            """
        ),
        value_label="weekend plays",
    )
    return cards

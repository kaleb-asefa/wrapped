"""Opt-in fan rankings: where a session ranks among the other Rewind fans of an artist.

Unlike `analytics/`, this reads across sessions. It only ever exposes sessions that joined
(a row in `fans`), and of those only the nickname and the hours per artist.
"""

from __future__ import annotations

import re
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import duckdb

from . import db
from .analytics.common import img_artist

NICK_RE = re.compile(r"[A-Za-z0-9 ._-]{3,20}")
BOARD_SIZE = 10
MY_RANKS = 50
# Below this many fans a "top x%" is noise, so only the rank is shown.
SHARE_MIN_FANS = 20
MAX_DAY_MS = 24 * 3600 * 1000

ARTIST_FOLD = db.fold_sql("artist")
# Same tie-break everywhere: more minutes, then whoever joined first, then nickname.
RANK = "row_number() OVER (PARTITION BY h.artist_fold ORDER BY h.minutes DESC, f.joined, f.nick_fold)"

# Checking a nickname is free and then claiming it is two statements; one lock keeps two
# joins from claiming the same name between them.
_join_lock = threading.Lock()


class FanError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


@contextmanager
def _cursor() -> Iterator[duckdb.DuckDBPyConnection]:
    cur = db.cursor()
    try:
        yield cur
    finally:
        cur.close()


def me(sid: str) -> dict[str, Any]:
    with _cursor() as cur:
        row = cur.execute("SELECT nickname FROM fans WHERE sid = ?", [sid]).fetchone()
    return {"joined": row is not None, "nickname": row[0] if row else None}


def _plausible(cur: duckdb.DuckDBPyConnection, sid: str) -> bool:
    """A real export can't hold more than 24 h of listening in a day; a crude fake can.

    Offline plays are left out: Spotify logs them when the phone syncs, which can stack
    several days of listening onto one date.
    """
    worst = cur.execute(
        """
        SELECT max(day_ms) FROM (
            SELECT sum(ms) AS day_ms FROM plays
            WHERE sid = ? AND kind = 'track' AND NOT coalesce(offline, false)
            GROUP BY CAST(lts AS DATE)
        )
        """,
        [sid],
    ).fetchone()[0]
    return (worst or 0) <= MAX_DAY_MS


def _refresh(cur: duckdb.DuckDBPyConnection, sid: str) -> None:
    cur.execute("DELETE FROM fan_hours WHERE sid = ?", [sid])
    cur.execute(
        f"""
        INSERT INTO fan_hours
        SELECT sid, {ARTIST_FOLD} AS artist_fold, mode(artist), sum(ms) / 60000.0
        FROM plays WHERE sid = ? AND kind = 'track' AND artist IS NOT NULL
        GROUP BY sid, artist_fold
        """,
        [sid],
    )


def join(sid: str, nickname: str) -> dict[str, Any]:
    """Join, or change nickname. Also rebuilds the session's hours."""
    nick = " ".join(nickname.split())
    if not NICK_RE.fullmatch(nick):
        raise FanError(400, "Nicknames are 3–20 letters, numbers, spaces, dots, dashes or underscores")
    with _join_lock, _cursor() as cur:
        if not cur.execute("SELECT 1 FROM plays WHERE sid = ? AND kind = 'track' LIMIT 1", [sid]).fetchone():
            raise FanError(400, "Upload your listening history first")
        if not _plausible(cur, sid):
            leave(sid)
            raise FanError(
                400, "Your history has a day with more than 24 hours of listening, so it can't be ranked"
            )
        taken = cur.execute(
            "SELECT 1 FROM fans WHERE nick_fold = ? AND sid <> ?", [nick.lower(), sid]
        ).fetchone()
        if taken:
            raise FanError(409, "That nickname is taken")
        if cur.execute("SELECT 1 FROM fans WHERE sid = ?", [sid]).fetchone():
            cur.execute(
                "UPDATE fans SET nickname = ?, nick_fold = ? WHERE sid = ?", [nick, nick.lower(), sid]
            )
        else:
            cur.execute(
                "INSERT INTO fans (sid, nickname, nick_fold) VALUES (?, ?, ?)", [sid, nick, nick.lower()]
            )
        _refresh(cur, sid)
    return me(sid)


def leave(sid: str) -> None:
    with _cursor() as cur:
        cur.execute("DELETE FROM fan_hours WHERE sid = ?", [sid])
        cur.execute("DELETE FROM fans WHERE sid = ?", [sid])


def artist_board(sid: str, name: str) -> dict[str, Any]:
    with _cursor() as cur:
        res = cur.execute(
            f"""
            SELECT * FROM (
                SELECT {RANK} AS rank, f.nickname, h.minutes / 60 AS hours, h.sid = ? AS you,
                       count(*) OVER () AS total, arg_max(h.artist, h.minutes) OVER () AS artist
                FROM fan_hours h JOIN fans f USING (sid)
                WHERE h.artist_fold = {db.fold_sql("?")}
            )
            WHERE rank <= ? OR you
            ORDER BY rank
            """,
            [sid, name, BOARD_SIZE],
        )
        cols = [c[0] for c in res.description]
        rows = [dict(zip(cols, r, strict=True)) for r in res.fetchall()]
    you = next((r for r in rows if r["you"]), None)
    total = rows[0]["total"] if rows else 0
    return {
        "artist": rows[0]["artist"] if rows else name,
        "total": total,
        "top": [
            {k: r[k] for k in ("rank", "nickname", "hours", "you")} for r in rows if r["rank"] <= BOARD_SIZE
        ],
        "you": {"rank": you["rank"], "hours": you["hours"], "top_share": _share(you["rank"], total)}
        if you
        else None,
    }


def my_ranks(sid: str) -> dict[str, Any]:
    """The session's shared boards, best rank first; among equal ranks, the most contested first.

    Boards where the session is the only fan are only counted: a list of "#1 of 1" would
    bury the boards with real competition.
    """
    with _cursor() as cur:
        res = cur.execute(
            f"""
            WITH b AS (
                SELECT h.sid, h.artist, h.artist_fold, h.minutes, {RANK} AS rank,
                       count(*) OVER (PARTITION BY h.artist_fold) AS total
                FROM fan_hours h JOIN fans f USING (sid)
                WHERE h.artist_fold IN (SELECT artist_fold FROM fan_hours WHERE sid = ?)
            )
            SELECT artist, rank, total, minutes / 60 AS hours FROM b WHERE sid = ?
            ORDER BY rank, total DESC, minutes DESC, artist_fold
            """,
            [sid, sid],
        )
        cols = [c[0] for c in res.description]
        rows = [dict(zip(cols, r, strict=True)) for r in res.fetchall()]
    shared = [r for r in rows if r["total"] > 1][:MY_RANKS]
    for r in shared:
        r["top_share"] = _share(r["rank"], r["total"])
        r["image"] = img_artist(r["artist"])
    return {"ranks": shared, "solo": sum(r["total"] == 1 for r in rows)}


def _share(rank: int, total: int) -> float | None:
    return rank / total if total >= SHARE_MIN_FANS else None

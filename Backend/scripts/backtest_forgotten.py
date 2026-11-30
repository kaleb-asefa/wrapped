"""Backtest ranking rules for "Songs you forgot you loved" on one session's real history.

    uv run python scripts/backtest_forgotten.py [--db data/wrapped.duckdb] [--sid SESSION]

At every month start T, each rule ranks the songs that had gone quiet (5+ counted plays
before T, no play in the 90 days before T) using plays before T only. A song "came back" if
it was played in [T, T + 180 days). The table shows the share of each rule's top 10 that
came back, averaged over months, under three definitions of "came back". Opens the DB
read-only; copy it first if a server is using it.
"""

from __future__ import annotations

import argparse
import random
import sys
from pathlib import Path

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.db import ARTIST_FOLD, PLAY_COLUMNS  # noqa: E402

TOP = 10
MIN_PLAYS = 5

# Each rule is an ORDER BY expression over the per-song history columns below.
RULES = {
    "play count": "n",
    "days played": "ndays",
    "plays you picked": "chosen_n",
    "days you picked it": "chosen_days",
    "months played": "nmonths",
    "months x log plays": "nmonths * ln(1 + n)",
    "picked x finished x days": "(chosen_n + 1.0) * (done_n + 1.0) / (n + 2.0) * ln(1 + ndays)",
    "days x finished x not skipped": "ndays * (done_n + 2.0) / (n + 4.0) * (1 - skips / n)",
}

# (label, quiet days, horizon days, which later plays count as coming back)
OUTCOMES = [
    ("any play, quiet 90 d, within 180 d", 90, 180, "true"),
    ("a play you picked, quiet 90 d, within 180 d", 90, 180, "chosen"),
    ("a play you picked, quiet 60 d, within 90 d", 60, 90, "chosen"),
]


def load(con: duckdb.DuckDBPyConnection, sid: str | None) -> None:
    if sid is None:
        sid = con.execute("SELECT sid FROM plays GROUP BY 1 ORDER BY count(*) DESC LIMIT 1").fetchone()[0]
    con.execute(
        f"""
        CREATE TEMP TABLE pa AS
        WITH raw AS (SELECT *, {ARTIST_FOLD} AS fold FROM plays WHERE sid = ? AND kind = 'track' AND track IS NOT NULL)
        SELECT {PLAY_COLUMNS},
               reason_start IN ('clickrow', 'playbtn') AS chosen,
               reason_end = 'trackdone' AS done
        FROM (SELECT raw.* EXCLUDE (fold) FROM raw)
        """,
        [sid],
    )


def backtest(
    con: duckdb.DuckDBPyConnection, quiet: int, horizon: int, came_back: str
) -> dict[str, list[float]]:
    cutoffs = [
        r[0]
        for r in con.execute(
            """
            SELECT CAST(t AS DATE) FROM generate_series(
                date_trunc('month', (SELECT min(d) FROM pa) + 240), (SELECT max(d) FROM pa) - ?, INTERVAL 1 MONTH
            ) g(t)
            """,
            [horizon],
        ).fetchall()
    ]
    out: dict[str, list[float]] = {"random quiet song": [], **{k: [] for k in RULES}}
    for t in cutoffs:
        con.execute(
            f"""
            CREATE OR REPLACE TEMP TABLE cand AS
            WITH h AS (
                SELECT tkey,
                       count(*) FILTER (WHERE counted) AS n,
                       count(DISTINCT d) FILTER (WHERE counted) AS ndays,
                       count(DISTINCT date_trunc('month', d)) FILTER (WHERE counted) AS nmonths,
                       count(*) FILTER (WHERE chosen AND counted) AS chosen_n,
                       count(DISTINCT d) FILTER (WHERE chosen AND counted) AS chosen_days,
                       count(*) FILTER (WHERE done) AS done_n,
                       count(*) FILTER (WHERE skip) AS skips,
                       max(d) AS last_played
                FROM pa WHERE d < ? GROUP BY 1
            ),
            fut AS (SELECT DISTINCT tkey FROM pa WHERE counted AND ({came_back}) AND d >= ? AND d < ? + ?)
            SELECT h.*, f.tkey IS NOT NULL AS back
            FROM h LEFT JOIN fut f USING (tkey)
            WHERE n >= ? AND last_played < ? - ?
            """,
            [t, t, t, horizon, MIN_PLAYS, t, quiet],
        )
        n, base = con.execute("SELECT count(*), avg(back::INT) FROM cand").fetchone()
        if n < 2 * TOP:  # too few quiet songs for a top 10 to mean anything
            continue
        out["random quiet song"].append(base)
        for name, expr in RULES.items():
            out[name].append(
                con.execute(
                    f"SELECT avg(back::INT) FROM (SELECT back FROM cand ORDER BY {expr} DESC, tkey LIMIT {TOP})"
                ).fetchone()[0]
            )
    return out


def mean(xs: list[float]) -> float:
    return sum(xs) / len(xs) if xs else float("nan")


def diff_interval(a: list[float], b: list[float], block: int, reps: int = 2000) -> tuple[float, float]:
    """95% interval for mean(a - b) by a moving-block bootstrap over months.

    Months are resampled in blocks because neighbouring cutoffs share most of their
    follow-up window, so their results are not independent.
    """
    d = [x - y for x, y in zip(a, b, strict=True)]
    rng = random.Random(0)
    starts = range(len(d) - block + 1)
    means = []
    for _ in range(reps):
        s: list[float] = []
        while len(s) < len(d):
            i = rng.choice(starts)
            s += d[i : i + block]
        means.append(mean(s[: len(d)]))
    means.sort()
    return means[int(0.025 * reps)], means[int(0.975 * reps)]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--db", default="data/wrapped.duckdb")
    ap.add_argument("--sid", help="session id (default: the one with the most plays)")
    args = ap.parse_args()
    con = duckdb.connect(args.db, read_only=True)
    load(con, args.sid)
    for label, quiet, horizon, came_back in OUTCOMES:
        res = backtest(con, quiet, horizon, came_back)
        months = len(res["random quiet song"])
        half = months // 2
        print(f"\n### Came back = {label} ({months} months)\n")
        print("| Rule | All months | First half | Second half | vs play count (95% CI) |")
        print("|---|---|---|---|---|")
        base = res["play count"]
        for name, xs in res.items():
            vs = (
                ""
                if name == "play count"
                else "{:+.0%} ({:+.0%} to {:+.0%})".format(
                    mean(xs) - mean(base), *diff_interval(xs, base, block=horizon // 30)
                )
            )
            print(f"| {name} | {mean(xs):.0%} | {mean(xs[:half]):.0%} | {mean(xs[half:]):.0%} | {vs} |")


if __name__ == "__main__":
    main()

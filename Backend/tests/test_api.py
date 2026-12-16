"""API smoke tests.

Uses a small history generated in-memory by `_fixture()` (test-only; nothing is written to the
app). To also run every endpoint against a real export, point WRAPPED_TEST_EXPORT at a folder
of Streaming_History_*.json files.
"""

import logging
import os
import random
from datetime import UTC, datetime, timedelta
from pathlib import Path

import orjson
import pytest
from fastapi.testclient import TestClient

from app.main import app

EXPORT = os.environ.get("WRAPPED_TEST_EXPORT")
PERIODS = ["all", "last90", "last365"]


def _fixture(days: int = 500, seed: int = 1) -> bytes:
    """A deterministic extended-format history: 12 artists x 5 tracks over `days` days."""
    rng = random.Random(seed)
    end = datetime(2025, 6, 1, tzinfo=UTC)
    rows = []
    for day in range(days):
        t = end - timedelta(days=days - day, hours=-rng.randint(6, 22))
        for _ in range(rng.randint(0, 25)):
            a = rng.randint(0, 11)
            n = min(4, int(rng.expovariate(0.8)))
            skipped = rng.random() < 0.2
            ms = rng.randint(3000, 25000) if skipped else rng.randint(120000, 240000)
            t += timedelta(milliseconds=ms + 500)
            rows.append(
                {
                    "ts": t.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "platform": rng.choice(["android", "windows", "ios"]),
                    "ms_played": ms,
                    "conn_country": "US",
                    "master_metadata_track_name": f"Track {a}-{n}",
                    "master_metadata_album_artist_name": f"Artist {a}",
                    "master_metadata_album_album_name": f"Album {a}",
                    "spotify_track_uri": f"spotify:track:test{a:02d}{n:02d}",
                    "episode_name": None,
                    "episode_show_name": None,
                    "spotify_episode_uri": None,
                    "reason_start": rng.choice(["clickrow", "trackdone", "fwdbtn"]),
                    "reason_end": "fwdbtn" if skipped else "trackdone",
                    "shuffle": rng.random() < 0.5,
                    "skipped": skipped,
                    "offline": False,
                    "incognito_mode": False,
                }
            )
    return orjson.dumps(rows)


def endpoints(years):
    eps = ["/api/overview", "/api/superlatives", "/api/wrapped"]
    eps += [
        f"/api/top/{k}?metric={m}"
        for k in ("artists", "tracks", "albums", "genres")
        for m in ("minutes", "streams")
    ]
    eps += [
        f"/api/explore/{c}"
        for c in (
            "rhythm",
            "sound",
            "taste",
            "behavior",
            "discovery",
            "forgotten",
            "over-time",
            "evolution",
            "deep-cuts",
        )
    ]
    eps += [f"/api/explore/climb?kind={k}" for k in ("artists", "albums")]
    eps += [f"/api/explore/race?kind={k}" for k in ("tracks", "artists", "albums")]
    eps += ["/api/search?q=track", "/api/played", "/api/played?kind=artists", "/api/played/taste"]
    if len(years) >= 2:
        eps += [f"/api/compare?a={years[1]}&b={years[0]}"]
    return eps


def run_all(client, headers):
    s = client.get("/api/session", headers=headers).json()
    assert s["loaded"]
    years = [str(y) for y in s["years"]]
    for period in PERIODS + years[:2]:
        for ep in endpoints(years):
            sep = "&" if "?" in ep else "?"
            r = client.get(f"{ep}{sep}period={period}", headers=headers)
            assert r.status_code == 200, f"{ep} [{period}] -> {r.status_code}: {r.text[:500]}"
        for kind in ("artists", "tracks", "albums", "genres"):
            r = client.get(f"/api/top/{kind}?period={period}&mode=weighted", headers=headers)
            assert r.status_code == 200, f"top/{kind} weighted [{period}] -> {r.status_code}"
    for kind in ("artists", "tracks", "albums"):
        item = client.get(f"/api/top/{kind}?limit=1", headers=headers).json()["items"][0]
        r = client.get(f"/api/entity/{kind[:-1]}", params={"id": item["id"]}, headers=headers)
        assert r.status_code == 200, r.text
    for what in ("artists", "plays"):
        r = client.get(f"/api/export/{what}.csv", headers=headers)
        assert r.status_code == 200
        assert r.headers["content-disposition"] == f'attachment; filename="rewind-{what}.csv"'


def upload(client, headers, files):
    r = client.post("/api/upload", headers=headers, files=files, data={"tz": "UTC"})
    assert r.status_code == 200, r.text
    return r.json()


def test_fixture_history():
    with TestClient(app) as client:
        h = {"X-Session": "fixture-session"}
        body = upload(
            client, h, [("files", ("Streaming_History_Audio_2024.json", _fixture(), "application/json"))]
        )
        assert body["rows_added"] > 1000
        # re-uploading is idempotent
        again = upload(
            client, h, [("files", ("Streaming_History_Audio_2024.json", _fixture(), "application/json"))]
        )
        assert again["rows_added"] == 0
        run_all(client, h)


def _started(at: datetime, name: str, reason_start: str, shuffle: bool, skipped: bool = False) -> dict:
    return {
        "ts": at.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "ms_played": 5000 if skipped else 180000,
        "master_metadata_track_name": name,
        "master_metadata_album_artist_name": f"{name} Artist",
        "master_metadata_album_album_name": f"{name} Album",
        "spotify_track_uri": f"spotify:track:{name.lower()}",
        "reason_start": reason_start,
        "reason_end": "fwdbtn" if skipped else "trackdone",
        "shuffle": shuffle,
        "skipped": skipped,
    }


def test_weighted_mode_ranks_by_how_plays_started():
    t0 = datetime(2025, 3, 1, 12, tzinfo=UTC)
    at = (t0 + timedelta(minutes=5 * i) for i in range(100))
    rows = [_started(next(at), "Served", "trackdone", shuffle=True) for _ in range(10)]  # 10 x 0.25
    rows += [_started(next(at), "Picked", "clickrow", shuffle=False) for _ in range(6)]  # 6 x 1
    rows += [_started(next(at), "Picked", "clickrow", shuffle=True, skipped=True) for _ in range(4)]  # 0
    with TestClient(app) as client:
        h = {"X-Session": "weighted-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))],
        )

        def top(mode):
            return client.get(f"/api/top/tracks?mode={mode}", headers=h).json()["items"]

        raw, weighted = top("raw"), top("weighted")
        assert [(t["name"], t["streams"], t["raw_rank"]) for t in raw] == [
            ("Served", 10, 1),
            ("Picked", 6, 2),
        ]
        assert [(t["name"], t["streams"], t["raw_rank"]) for t in weighted] == [
            ("Picked", 6.0, 2),
            ("Served", 2.5, 1),
        ]
        assert [(t["picked"], t["raw_streams"]) for t in weighted] == [(6, 6), (0, 10)]

        # Only the charts weigh plays: every other page reads raw whatever is asked.
        asked, plain = (client.get(f"/api/overview{q}", headers=h).json() for q in ("?mode=weighted", ""))
        for k in ("totals", "daily", "monthly", "hours"):
            assert asked[k] == plain[k], k
        assert client.get("/api/top/tracks?mode=bogus", headers=h).status_code == 422


def test_most_skipped_ranks_by_skip_rate_not_skip_count():
    t0 = datetime(2025, 3, 1, 12, tzinfo=UTC)
    at = (t0 + timedelta(minutes=5 * i) for i in range(200))
    # A favourite collects the most skips (12 of 40) yet is skipped about as often as anything else.
    rows = [_started(next(at), "Favourite", "trackdone", shuffle=True, skipped=i < 12) for i in range(40)]
    rows += [_started(next(at), "Hated", "trackdone", shuffle=True, skipped=i < 5) for i in range(6)]
    rows += [_started(next(at), "Filler", "clickrow", shuffle=False) for _ in range(20)]
    # Two skips in two plays is too little to go on.
    rows += [_started(next(at), "Twice", "trackdone", shuffle=True, skipped=True) for _ in range(2)]
    with TestClient(app) as client:
        h = {"X-Session": "skipped-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))],
        )
        cards = {c["id"]: c for c in client.get("/api/superlatives", headers=h).json()}
        assert [(i["name"], i["value"], i["plays"]) for i in cards["skipped"]["items"]] == [
            ("Hated", 5, 6),
            ("Favourite", 12, 40),
        ]
        track = client.get("/api/overview", headers=h).json()["most_skipped_track"]
        assert (track["name"], track["skips"], track["plays"]) == ("Hated", 5, 6)
        assert track["skip_rate"] == pytest.approx(5 / 6)


def test_favourite_needs_a_different_song_you_picked_often():
    t0 = datetime(2025, 3, 1, 12, tzinfo=UTC)
    rows = [_started(t0 + timedelta(minutes=5 * i), "Only", "clickrow", shuffle=False) for i in range(8)]
    rows += [
        _started(t0 + timedelta(hours=2, minutes=5 * i), "Few", "clickrow", shuffle=False) for i in range(3)
    ]
    with TestClient(app) as client:
        h = {"X-Session": "favourite-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))],
        )
        fav = client.get("/api/played", headers=h).json()["favourite"]
        assert fav["most_played"]["name"] == "Only" and fav["chosen"] is None


def test_played_sets_what_you_picked_next_to_what_played():
    t0 = datetime(2025, 3, 1, 12, tzinfo=UTC)
    at = (t0 + timedelta(minutes=5 * i) for i in range(100))
    rows = [_started(next(at), "Served", "trackdone", shuffle=True) for _ in range(12)]  # 12 x 0.25
    rows += [_started(next(at), "Picked", "clickrow", shuffle=False) for _ in range(11)]  # 11 x 1
    rows += [_started(next(at), "Mixed", "clickrow", shuffle=False) for _ in range(5)]  # 5 x 1
    rows += [_started(next(at), "Mixed", "trackdone", shuffle=False) for _ in range(5)]  # 5 x 0.5
    with TestClient(app) as client:
        h = {"X-Session": "played-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))],
        )
        d = client.get("/api/played", headers=h).json()
        assert d["favourite"]["most_played"]["name"] == "Served"
        assert (d["favourite"]["chosen"]["name"], d["favourite"]["chosen"]["picked"]) == ("Picked", 11)
        assert [(r["name"], r["raw_rank"], r["weighted_rank"]) for r in d["slope"]] == [
            ("Picked", 2, 1),
            ("Mixed", 3, 2),
            ("Served", 1, 3),
        ]
        # Lists rank by the share you picked yourself: none of Served, all of Picked.
        assert [(r["name"], r["picked"], r["plays"]) for r in d["shuffle_carried"]] == [
            ("Served", 0, 12),
            ("Mixed", 5, 10),
            ("Picked", 11, 11),
        ]
        assert [r["name"] for r in d["go_tos"]] == ["Picked", "Mixed", "Served"]

        artists = client.get("/api/played?kind=artists", headers=h).json()
        assert artists["slope"][0]["name"] == "Picked Artist" and artists["slope"][0]["id"] == "Picked Artist"
        assert client.get("/api/played?kind=albums", headers=h).status_code == 422
        # Charts' mode doesn't reach this page: it always shows both sides.
        assert client.get("/api/played?mode=weighted", headers=h).json() == d


def test_played_taste_compares_song_details_raw_and_weighted():
    from app import db

    cur = db.cursor()
    # Calm is picked (weight 1), Loud served by shuffle (weight 1/4): equal raw minutes, 4:1 weighted.
    details = {"calm": (0.2, 20, 1995, ["soul"]), "loud": (0.9, 90, 2021, ["trap"])}
    for tid, (energy, popularity, year, genres) in details.items():
        cur.execute(
            "INSERT OR REPLACE INTO track_meta (track_id, energy, popularity, release_year) VALUES (?, ?, ?, ?)",
            [tid, energy, popularity, year],
        )
        cur.execute(
            "INSERT OR REPLACE INTO artist_meta (artist, genres) VALUES (?, ?)", [f"{tid} artist", genres]
        )
    t0 = datetime(2025, 3, 1, 8, tzinfo=UTC)
    rows = [_started(t0 + timedelta(minutes=5 * i), "Calm", "clickrow", shuffle=False) for i in range(8)]
    rows += [
        _started(t0 + timedelta(hours=12, minutes=5 * i), "Loud", "trackdone", shuffle=True) for i in range(8)
    ]
    with TestClient(app) as client:
        h = {"X-Session": "played-taste-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))],
        )
        d = client.get("/api/played/taste", headers=h).json()
        energy = next(f for f in d["sound"] if f["key"] == "energy")
        assert (energy["raw"], energy["weighted"]) == pytest.approx((0.55, (0.2 + 0.9 / 4) / 1.25))
        assert next(f for f in d["sound"] if f["key"] == "tempo") == {
            "key": "tempo",
            "raw": None,
            "weighted": None,
        }
        assert (d["mainstream"]["raw"], d["mainstream"]["weighted"]) == pytest.approx((55, 34))
        assert (d["era"]["year"]["raw"], d["era"]["year"]["weighted"]) == pytest.approx((2008, 2000.2))
        assert [x["decade"] for x in d["era"]["decades"]] == [1990, 2020]
        assert [(x["raw"], x["weighted"]) for x in d["era"]["decades"]] == [
            pytest.approx((0.5, 0.8)),
            pytest.approx((0.5, 0.2)),
        ]
        assert [g["name"] for g in d["genres"]] == ["soul", "trap"]
        assert [(g["raw"], g["weighted"]) for g in d["genres"]] == [
            pytest.approx((0.5, 0.8)),
            pytest.approx((0.5, 0.2)),
        ]

        empty = client.get("/api/played/taste?period=2001", headers=h).json()
        assert empty["genres"] == [] and empty["era"]["decades"] == [] and empty["mainstream"]["raw"] is None


def test_played_is_empty_without_plays_in_the_period():
    with TestClient(app) as client:
        h = {"X-Session": "played-session"}
        d = client.get("/api/played?period=2001", headers=h).json()
        assert d["favourite"] is None and d["slope"] == []


def test_climb_and_race_shapes():
    with TestClient(app) as client:
        h = {"X-Session": "shape-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2024.json", _fixture(seed=2), "application/json"))],
        )
        climb = client.get("/api/explore/climb?kind=artists", headers=h).json()
        assert climb["periods"] and climb["items"]
        assert all(len(i["ranks"]) == len(climb["periods"]) for i in climb["items"])
        assert all(1 <= r <= climb["slots"] + 1 for i in climb["items"] for r in i["ranks"])
        race = client.get("/api/explore/race?kind=artists", headers=h).json()
        assert all(len(i["values"]) == len(race["periods"]) for i in race["items"])
        # cumulative values never decrease
        assert all(a <= b for i in race["items"] for a, b in zip(i["values"], i["values"][1:], strict=False))


def test_climb_follows_each_eras_favourites():
    """Everyone competes for the lines, newcomers at a discount: an early obsession leads, then
    drops off soon after it stops, and a one-month fling gets a low line in its month, then goes."""

    def play(t: datetime, artist: str) -> dict:
        return {
            "ts": t.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "ms_played": 180000,
            "master_metadata_track_name": f"Song by {artist}",
            "master_metadata_album_artist_name": artist,
            "master_metadata_album_album_name": f"Album by {artist}",
            "spotify_track_uri": f"spotify:track:{artist.replace(' ', '')}",
            "reason_start": "clickrow",
            "reason_end": "trackdone",
        }

    rows = []
    for month in range(12):
        t = datetime(2024, month + 1, 2, tzinfo=UTC)
        # Steady favourites: Core 00 plays most, Core 11 least, every month.
        plays = [f"Core {k:02d}" for k in range(12) for _ in range((14 - k) * 2)]
        # An early obsession: #1 for the first months, then never played again.
        plays += ["Era"] * (60 if month < 4 else 0)
        # From May, a new fling each month: wins that one month, never played again.
        plays += [f"Fling {month:02d}"] * (42 if month >= 4 else 0)
        rows += [play(t + timedelta(minutes=3 * i), a) for i, a in enumerate(plays)]
    with TestClient(app) as client:
        h = {"X-Session": "climb-cast-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2024.json", orjson.dumps(rows), "application/json"))],
        )
        climb = client.get("/api/explore/climb?kind=artists", headers=h).json()
        n = len(climb["periods"])
        assert climb["slots"] == 10 and n == 12
        line = {i["name"]: i["ranks"] for i in climb["items"]}
        # the steady favourites hold their lines all year
        assert all(r <= 10 for k in range(7) for r in line[f"Core {k:02d}"])
        assert line["Era"][:5] == [1] * 5 and line["Era"][6:] == [11] * 6  # gone 2 months after
        # a fling shows the month it is played, below the favourites, and is gone soon after
        assert 7 < line["Fling 05"][5] <= 10 and line["Fling 05"][7:] == [11] * 5
        # drawn lines are ranked against each other, so the top slot is always filled
        assert all(any(i["ranks"][p] == 1 for i in climb["items"]) for p in range(n))
        assert set(climb) == {"kind", "granularity", "slots", "periods", "items"}
        assert client.get("/api/explore/climb?kind=tracks", headers=h).status_code == 422


def test_rank_charts_carry_each_entitys_songs():
    """The animations play the leader's songs: an artist's or album's SONGS most played
    tracks, most played first (three looped over a long reign), and a track itself."""
    from app.analytics.explore import SONGS

    start = datetime(2024, 1, 1, 12, tzinfo=UTC)
    # Two more songs than the cap, each played less than the one before: the last two are left out.
    counts = {f"{s:02d}": SONGS + 2 - s for s in range(SONGS + 2)}
    rows = [
        {
            "ts": (start + timedelta(hours=i, days=d)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "ms_played": 180000,
            "master_metadata_track_name": f"Song {s}",
            "master_metadata_album_artist_name": "Singer",
            "master_metadata_album_album_name": "Record",
            "spotify_track_uri": f"spotify:track:song{s}",
            "reason_start": "clickrow",
            "reason_end": "trackdone",
        }
        for d in range(60)
        for s, n in counts.items()
        for i in range(n)
        if (d + i) % 3 == 0
    ]
    with TestClient(app) as client:
        h = {"X-Session": "songs-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2024.json", orjson.dumps(rows), "application/json"))],
        )
        for path in ("climb?kind=artists", "climb?kind=albums", "race?kind=artists", "race?kind=albums"):
            items = client.get(f"/api/explore/{path}", headers=h).json()["items"]
            assert [i["songs"] for i in items] == [[f"song{s:02d}" for s in range(SONGS)]], path
        tracks = client.get("/api/explore/race?kind=tracks", headers=h).json()["items"]
        assert all(i["songs"] == [i["track_id"]] for i in tracks) and len(tracks) >= 4


def test_rank_charts_carry_what_was_played_while_leading():
    """A #1 plays the songs the user played most of it in each period, not only its all-time
    hits; an entity never at #1 doesn't carry them."""
    plays = {  # month -> [(artist, track, plays)]
        1: [("Lead", "x", 5), ("Lead", "y", 2), ("Other", "o", 1)],
        2: [("Lead", "z", 6), ("Lead", "x", 1), ("Other", "o", 1)],
        3: [("Lead", "x", 3), ("Other", "o", 1)],
        4: [("Lead", "x", 3), ("Other", "o", 1)],
        5: [("Lead", "x", 3), ("Other", "o", 1)],
        6: [("Lead", "y", 4), ("Other", "o", 1)],
    }
    rows = [
        {
            "ts": datetime(2024, month, 10, 8 + i, tzinfo=UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "ms_played": 180000,
            "master_metadata_track_name": f"Song {track}",
            "master_metadata_album_artist_name": artist,
            "master_metadata_album_album_name": f"{artist} Record",
            "spotify_track_uri": f"spotify:track:moment{track}",
            "reason_start": "clickrow",
            "reason_end": "trackdone",
        }
        for month, tracks in plays.items()
        for artist, track, n in tracks
        for i in range(n)
    ]
    # The same song on a deluxe edition has another id: it counts as the version played most.
    rows += [
        {
            **rows[0],
            "ts": datetime(2024, 4, 20, 8 + i, tzinfo=UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "master_metadata_track_name": "song  X",
            "master_metadata_album_album_name": "Lead Record (Deluxe)",
            "spotify_track_uri": "spotify:track:momentxdeluxe",
        }
        for i in range(2)
    ]
    with TestClient(app) as client:
        h = {"X-Session": "moments-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2024.json", orjson.dumps(rows), "application/json"))],
        )
        for path in ("climb?kind=artists", "race?kind=artists"):
            d = client.get(f"/api/explore/{path}", headers=h).json()
            assert d["granularity"] == "month", path
            by = {i["name"]: i["period_songs"] for i in d["items"]}
            assert by["Lead"] == [
                ["momentx", "momenty"],
                ["momentz", "momentx"],
                ["momentx"],
                ["momentx"],
                ["momentx"],
                ["momenty"],
            ], path
            assert by["Other"] == [], path
            lead = next(i for i in d["items"] if i["name"] == "Lead")
            assert "momentxdeluxe" not in lead["songs"] and lead["songs"][0] == "momentx", path


def _play(day: datetime, name: str, ms: int = 180000, reason_end: str = "trackdone") -> dict:
    return {
        "ts": day.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "ms_played": ms,
        "master_metadata_track_name": f"Track {name}",
        "master_metadata_album_artist_name": "Artist",
        "master_metadata_album_album_name": "Album",
        "spotify_track_uri": f"spotify:track:forgot{name}",
        "reason_start": "clickrow",
        "reason_end": reason_end,
        "skipped": reason_end == "fwdbtn",
    }


def test_forgotten_favourites():
    jan = datetime(2025, 1, 10, 12, tzinfo=UTC)
    end = datetime(2025, 6, 1, 12, tzinfo=UTC)
    rows = [_play(jan + timedelta(hours=i), "A") for i in range(8)]
    rows += [_play(jan - timedelta(days=30, hours=i), "E") for i in range(8)]  # ties A, but older
    rows += [_play(jan + timedelta(hours=i), "B") for i in range(3)]  # too few plays
    rows += [_play(jan + timedelta(days=1, hours=i), "C") for i in range(10)]
    rows += [_play(end - timedelta(days=10), "C", ms=5000, reason_end="fwdbtn")]  # a recent skip still counts
    rows += [_play(end - timedelta(hours=i), "D") for i in range(10)]  # still in rotation
    with TestClient(app) as client:
        h = {"X-Session": "forgotten-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))],
        )
        out = client.get("/api/explore/forgotten", headers=h).json()
        assert [t["name"] for t in out["tracks"]] == ["Track A", "Track E"]
        assert out["total"] == 2
        a = out["tracks"][0]
        assert a["plays"] == 8 and a["track_id"] == "forgotA" and a["quiet_days"] == 142
        assert out["track_record"] is None  # five months is too short to backtest
        # songs from the last 90 days can't have gone quiet yet
        assert client.get("/api/explore/forgotten?period=last90", headers=h).json()["tracks"] == []


def test_forgotten_track_record():
    # 25 songs played in Jan 2023; the 10 most played (0-9) come back on 2024-09-01, the rest
    # never do. A daily filler track keeps the history going until 2024-11-01.
    start = datetime(2023, 1, 1, 12, tzinfo=UTC)
    rows = [_play(start + timedelta(days=d), "filler") for d in range(671)]
    for n in range(25):
        day = start + timedelta(days=n if n < 10 else 30)
        rows += [
            _play(day + timedelta(minutes=10 * n + i + 1), f"{n:02d}") for i in range(20 if n < 10 else 5)
        ]
    rows += [_play(datetime(2024, 9, 1, 12 + n, tzinfo=UTC), f"{n:02d}") for n in range(10)]
    with TestClient(app) as client:
        h = {"X-Session": "forgotten-record-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2023.json", orjson.dumps(rows), "application/json"))],
        )
        out = client.get("/api/explore/forgotten", headers=h).json()
        # Monthly cutoffs run 2023-08-01..2024-05-01 (10). Only the last two are within 180
        # days of the return, and there the list (songs 0-9) all came back vs 10 of 25 quiet songs.
        rec = out["track_record"]
        assert rec["cutoffs"] == 10
        assert rec["list_rate"] == pytest.approx(2 / 10)
        assert rec["any_rate"] == pytest.approx(2 / 10 * 10 / 25)
        # songs 0-9 are back in rotation; 10-24 tie on plays and last play, so the key decides
        assert [t["name"] for t in out["tracks"]] == [f"Track {n}" for n in range(10, 20)]
        assert out["total"] == 15  # the list shows 10 of them


def _artist_plays(
    artist: str, n: int, start: datetime, ms: int = 180000, offline: bool = False
) -> list[dict]:
    return [
        {
            "ts": (start + timedelta(minutes=5 * i)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "ms_played": ms,
            "master_metadata_track_name": f"{artist} song {i % 3}",
            "master_metadata_album_artist_name": artist,
            "master_metadata_album_album_name": "Album",
            "spotify_track_uri": f"spotify:track:fan{abs(hash(artist)) % 10**6}{i % 3}",
            "reason_start": "clickrow",
            "reason_end": "trackdone",
            "offline": offline,
        }
        for i in range(n)
    ]


def _fan_upload(client, sid: str, rows: list[dict], replace: bool = False) -> dict:
    files = [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))]
    data = {"tz": "UTC", "replace": "true" if replace else "false"}
    r = client.post("/api/upload", headers={"X-Session": sid}, files=files, data=data)
    assert r.status_code == 200, r.text
    return {"X-Session": sid}


def test_fan_rankings():
    t = datetime(2025, 3, 1, 8, tzinfo=UTC)
    with TestClient(app) as client:
        one = _fan_upload(client, "fan-one-session", _artist_plays("Giveon", 10, t))  # 0.5 h
        two = _fan_upload(
            client,
            "fan-two-session",
            _artist_plays("GIVĒON", 20, t) + _artist_plays("Other", 5, t + timedelta(days=1)),
        )  # 1 h, spelled differently
        three = _fan_upload(client, "fan-three-session", _artist_plays("giveon ", 10, t))  # ties with one
        lurker = _fan_upload(client, "fan-lurker-session", _artist_plays("Giveon", 50, t))  # never joins

        board = lambda h: client.get("/api/fans/artist", params={"name": "giveon"}, headers=h).json()  # noqa: E731
        assert board(one) == {"artist": "giveon", "total": 0, "top": [], "you": None}

        assert client.put("/api/fans/me", json={"nickname": "  Alpha  "}, headers=one).json() == {
            "joined": True,
            "nickname": "Alpha",
            "avatar": None,
        }
        assert client.put("/api/fans/me", json={"nickname": "beta"}, headers=two).status_code == 200
        assert client.put("/api/fans/me", json={"nickname": "Gamma"}, headers=three).status_code == 200

        # nicknames: unique ignoring case, and a whitelist of characters
        r = client.put("/api/fans/me", json={"nickname": "ALPHA"}, headers=three)
        assert r.status_code == 409 and r.json()["detail"] == "That nickname is taken"
        for bad in ("ab", "<b>hi</b>", "x" * 21):
            assert client.put("/api/fans/me", json={"nickname": bad}, headers=three).status_code == 400

        b = board(lurker)
        assert b["artist"] == "GIVĒON"  # the spelling with the most hours
        assert b["total"] == 3 and b["you"] is None  # the lurker never joined, so isn't ranked
        assert [(f["rank"], f["nickname"], f["hours"]) for f in b["top"]] == [
            (1, "beta", 1.0),
            (2, "Alpha", 0.5),
            (3, "Gamma", 0.5),  # same hours as Alpha, joined later
        ]
        assert board(three)["you"] == {"rank": 3, "hours": 0.5, "top_share": None, "avatar": None}

        # renaming keeps your place in the queue for ties
        client.put("/api/fans/me", json={"nickname": "Alpha 2"}, headers=one)
        ranks = client.get("/api/fans/ranks", headers=one).json()
        assert [(r["artist"], r["rank"], r["total"]) for r in ranks["ranks"]] == [("Giveon", 2, 3)]
        # nobody else plays "Other": that board is counted, not listed
        ranks = client.get("/api/fans/ranks", headers=two).json()
        assert [r["artist"] for r in ranks["ranks"]] == ["GIVĒON"] and ranks["solo"] == 1

        # a new upload updates a fan's hours
        _fan_upload(client, "fan-one-session", _artist_plays("Giveon", 30, t + timedelta(days=2)))
        assert board(one)["you"]["rank"] == 1

        # leaving, or deleting your data, takes you off every board
        assert client.delete("/api/fans/me", headers=two).json() == {
            "joined": False,
            "nickname": None,
            "avatar": None,
        }
        assert client.delete("/api/session", headers=three).status_code == 200
        assert [f["nickname"] for f in board(lurker)["top"]] == ["Alpha 2"]
        assert client.get("/api/fans/me", headers=three).json() == {
            "joined": False,
            "nickname": None,
            "avatar": None,
        }


def test_fan_ranks_list_every_shared_board():
    # Regression: the list used to stop at 50 boards ordered by rank, so a crowded board where
    # you rank lower never reached the /fans leaderboard picker.
    t = datetime(2025, 3, 1, 8, tzinfo=UTC)
    mine = [p for i in range(60) for p in _artist_plays(f"Shared {i}", 2, t + timedelta(hours=i))]
    theirs = [p for i in range(60) for p in _artist_plays(f"Shared {i}", 1, t + timedelta(hours=i))]
    theirs += _artist_plays("Crowded", 5, t + timedelta(days=3))
    with TestClient(app) as client:
        me = _fan_upload(
            client, "fan-many-session", mine + _artist_plays("Crowded", 1, t + timedelta(days=3))
        )
        them = _fan_upload(client, "fan-many-rival-session", theirs)
        client.put("/api/fans/me", json={"nickname": "Many"}, headers=me)
        client.put("/api/fans/me", json={"nickname": "Rival"}, headers=them)
        ranks = client.get("/api/fans/ranks", headers=me).json()["ranks"]
        assert len(ranks) == 61
        assert (ranks[-1]["artist"], ranks[-1]["rank"]) == ("Crowded", 2)


PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
WEBP = b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"\x00" * 64


def _put_avatar(client, h: dict, data: bytes, name: str = "me.png", ctype: str = "image/png"):
    return client.put("/api/fans/me/avatar", headers=h, files={"file": (name, data, ctype)})


def test_fan_avatars():
    t = datetime(2025, 3, 1, 8, tzinfo=UTC)
    with TestClient(app) as client:
        h = _fan_upload(client, "fan-avatar-session", _artist_plays("Avatar Artist", 10, t))
        other = _fan_upload(client, "fan-noavatar-session", _artist_plays("Avatar Artist", 5, t))
        r = _put_avatar(client, h, PNG)
        assert r.status_code == 400 and r.json()["detail"] == "Join the fan rankings first"
        client.put("/api/fans/me", json={"nickname": "Pic"}, headers=h)
        client.put("/api/fans/me", json={"nickname": "NoPic"}, headers=other)

        # the type comes from the bytes: an SVG named .png is still refused
        for data in (
            b"<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>",
            b"GIF89a" + b"\x00" * 64,
            b"hi",
        ):
            r = _put_avatar(client, h, data)
            assert r.status_code == 400 and r.json()["detail"] == "Use a PNG, JPEG or WebP picture"
        r = _put_avatar(client, h, PNG + b"\x00" * (512 * 1024))
        assert r.status_code == 400 and r.json()["detail"] == "Pictures can be up to 512 KB"

        for data, mime in ((PNG, "image/png"), (JPEG, "image/jpeg"), (WEBP, "image/webp")):
            url = _put_avatar(client, h, data, ctype="application/octet-stream").json()["avatar"]
            assert url.startswith("/api/fans/avatar?nick=Pic&v=")
            img = client.get(url)
            assert img.content == data and img.headers["content-type"] == mime
            assert img.headers["x-content-type-options"] == "nosniff"

        top = client.get("/api/fans/artist", params={"name": "Avatar Artist"}, headers=other).json()["top"]
        assert [(f["nickname"], f["avatar"] is not None) for f in top] == [("Pic", True), ("NoPic", False)]

        # renaming moves the picture to the new nickname
        url = client.put("/api/fans/me", json={"nickname": "Pic 2"}, headers=h).json()["avatar"]
        assert "nick=Pic+2" in url and client.get(url).status_code == 200
        assert client.get("/api/fans/avatar", params={"nick": "Pic"}).status_code == 404

        assert client.delete("/api/fans/me/avatar", headers=h).json()["avatar"] is None
        assert client.get(url).status_code == 404

        _put_avatar(client, h, PNG)
        client.delete("/api/fans/me", headers=h)
        assert client.get("/api/fans/avatar", params={"nick": "Pic 2"}).status_code == 404
        client.put("/api/fans/me", json={"nickname": "NoPic"}, headers=other)
        _put_avatar(client, other, JPEG)
        client.delete("/api/session", headers=other)
        assert client.get("/api/fans/avatar", params={"nick": "NoPic"}).status_code == 404


def test_fan_rankings_refuse_impossible_histories():
    t = datetime(2025, 3, 1, 0, 5, tzinfo=UTC)
    with TestClient(app) as client:
        r = client.put(
            "/api/fans/me", json={"nickname": "Nobody"}, headers={"X-Session": "fan-empty-session"}
        )
        assert r.status_code == 400 and r.json()["detail"] == "Upload your listening history first"

        # 10 plays of 3 h each in one day
        fake = _fan_upload(client, "fan-fake-session", _artist_plays("Giveon", 10, t, ms=3 * 3600 * 1000))
        r = client.put("/api/fans/me", json={"nickname": "Faker"}, headers=fake)
        assert r.status_code == 400 and "more than 24 hours" in r.json()["detail"]

        # offline plays are logged at sync time and may pile up on one day: that's allowed
        synced = _fan_upload(
            client, "fan-synced-session", _artist_plays("Giveon", 10, t, ms=3 * 3600 * 1000, offline=True)
        )
        assert client.put("/api/fans/me", json={"nickname": "Synced"}, headers=synced).status_code == 200

        # a fan whose replacement upload is impossible drops off the boards
        ok = _fan_upload(client, "fan-later-fake-session", _artist_plays("Giveon", 5, t))
        assert client.put("/api/fans/me", json={"nickname": "Later"}, headers=ok).status_code == 200
        _fan_upload(
            client, "fan-later-fake-session", _artist_plays("Giveon", 10, t, ms=3 * 3600 * 1000), replace=True
        )
        assert client.get("/api/fans/me", headers=ok).json()["joined"] is False


def test_paging():
    with TestClient(app) as client:
        h = {"X-Session": "paging-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2024.json", _fixture(seed=3), "application/json"))],
        )
        first = client.get("/api/top/tracks?limit=10&offset=0", headers=h).json()
        second = client.get("/api/top/tracks?limit=10&offset=10", headers=h).json()
        assert len(first["items"]) == 10 and first["total"] > 20
        assert first["items"][-1]["rank"] + 1 == second["items"][0]["rank"]


def test_removed_podcasts_devices_and_countries():
    with TestClient(app) as client:
        h = {"X-Session": "removed-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2024.json", _fixture(seed=4), "application/json"))],
        )
        assert client.get("/api/podcasts", headers=h).status_code == 404
        assert "podcast_plays" not in client.get("/api/session", headers=h).json()
        behavior = client.get("/api/explore/behavior", headers=h).json()
        assert behavior["completion_rate"] is not None
        for gone in ("platforms", "countries", "offline_rate", "incognito_plays"):
            assert gone not in behavior


def test_overview_monthly_rows_carry_every_tile_metric():
    with TestClient(app) as client:
        h = {"X-Session": "overview-monthly-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2024.json", _fixture(seed=6), "application/json"))],
        )
        ov = client.get("/api/overview", headers=h).json()
        assert "fun_facts" not in ov
        months = ov["monthly"]
        assert months
        for m in months:
            assert {"minutes", "streams", "tracks", "artists", "active_days"} <= m.keys()
        assert sum(m["active_days"] for m in months) == ov["totals"]["active_days"]


def test_session_stats_live_in_behavior_only():
    with TestClient(app) as client:
        h = {"X-Session": "sessions-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2024.json", _fixture(seed=5), "application/json"))],
        )
        sessions = client.get("/api/explore/behavior", headers=h).json()["sessions"]
        assert sessions["avg_tracks"] >= 1
        # The life chapter was removed; unknown chapters are a 404, not an empty body.
        assert client.get("/api/explore/life", headers=h).status_code == 404


@pytest.mark.skipif(not EXPORT, reason="set WRAPPED_TEST_EXPORT to test a real export")
def test_real_export():
    with TestClient(app) as client:
        h = {"X-Session": "real-export-session"}
        files = [
            ("files", (p.name, p.read_bytes(), "application/json"))
            for p in sorted(Path(EXPORT).glob("*.json"))
        ]
        upload(client, h, files)
        run_all(client, h)


def test_rejects_garbage():
    with TestClient(app) as client:
        h = {"X-Session": "garbage-session"}
        r = client.post(
            "/api/upload", headers=h, files=[("files", ("x.json", b'[{"a":1}]', "application/json"))]
        )
        assert r.status_code == 422
        assert client.get("/api/overview").status_code == 400


def test_hires_upgrades_cdn_thumbnails():
    from app.images import hires

    assert hires("https://i.scdn.co/image/ab67616d00001e02aa") == "https://i.scdn.co/image/ab67616d0000b273aa"
    assert (
        hires("https://image-cdn-ak.spotifycdn.com/image/ab67616100005174bb")
        == "https://image-cdn-ak.spotifycdn.com/image/ab6761610000e5ebbb"
    )
    assert (
        hires("https://cdn-images.dzcdn.net/images/cover/cc/500x500-000000-80-0-0.jpg")
        == "https://cdn-images.dzcdn.net/images/cover/cc/1000x1000-000000-80-0-0.jpg"
    )
    # Already the largest variant, or not a CDN we know.
    assert hires("https://i.scdn.co/image/ab67616d0000b273aa") is None
    assert hires("https://example.com/a.jpg") is None


def test_raw_image_proxy_prefers_hires_and_falls_back(monkeypatch):
    import asyncio

    from app import main, net

    asked: list[str] = []

    class Fake:
        def __init__(self, missing: set[str]):
            self.missing = missing

        async def get(self, url: str):
            asked.append(url)
            status = 404 if url in self.missing else 200
            return type("R", (), {"status_code": status, "content": url.encode(), "headers": {}})()

    thumb = "https://i.scdn.co/image/ab67616d00001e02aa"
    big = "https://i.scdn.co/image/ab67616d0000b273aa"

    monkeypatch.setattr(net, "client", lambda: Fake(set()))
    r = asyncio.run(main._img(thumb, raw=True))
    assert r.body == big.encode() and asked == [big]

    asked.clear()
    monkeypatch.setattr(net, "client", lambda: Fake({big}))
    r = asyncio.run(main._img(thumb, raw=True))
    assert r.body == thumb.encode() and asked == [big, thumb]


def test_sound_detail_chapter_is_gone():
    with TestClient(app) as client:
        r = client.get("/api/explore/sound-detail", headers={"X-Session": "gone-session"})
    assert r.status_code == 404 and r.json() == {"detail": "Unknown chapter"}


def test_sound_word_is_the_leading_mood_name():
    from app import db

    cur = db.cursor()
    # Mostly calm and downbeat (moody), a little upbeat (pumped).
    moods = {"moodA": (0.2, 0.2, 6), "moodB": (0.8, 0.8, 2)}
    rows = []
    t = datetime(2025, 4, 1, 12, tzinfo=UTC)
    for tid, (valence, energy, n) in moods.items():
        cur.execute(
            "INSERT OR REPLACE INTO track_meta (track_id, valence, energy) VALUES (?, ?, ?)",
            [tid, valence, energy],
        )
        for _ in range(n):
            t += timedelta(minutes=4)
            rows.append(
                {
                    "ts": t.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "ms_played": 200000,
                    "master_metadata_track_name": f"Mood {tid[-1]}",
                    "master_metadata_album_artist_name": "Mood Artist",
                    "master_metadata_album_album_name": "Mood Album",
                    "spotify_track_uri": f"spotify:track:{tid}",
                    "reason_start": "clickrow",
                    "reason_end": "trackdone",
                    "skipped": False,
                }
            )
    with TestClient(app) as client:
        h = {"X-Session": "mood-session"}
        files = [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))]
        upload(client, h, files)
        sound = client.get("/api/explore/sound", headers=h).json()

    # The big word must match the mood names on the chart, not a second vocabulary ("Brooding").
    assert sound["headline"] == "moody"
    assert sound["word"] == "Moody"


def _fake_deezer(monkeypatch, responses: dict[str, object]) -> list[str]:
    """Route Deezer (JSON) and Spotify (page) calls in enrich and previews to `responses`
    (keyed by url, plus the search query for searches) and return the list of keys asked for."""
    from app import enrich, previews

    asked: list[str] = []

    async def fake(source, url, params=None, retries=2):
        key = f"{url}?{params['q']}" if params and "q" in params else url
        asked.append(key)
        return responses.get(key)

    async def fake_text(source, url, retries=1):
        asked.append(url)
        return responses.get(url)

    monkeypatch.setattr(enrich, "get_json", fake)
    monkeypatch.setattr(previews, "get_json", fake)
    monkeypatch.setattr(previews, "get_text", fake_text)
    return asked


def _embed_page(entity: dict) -> str:
    """A Spotify embed page carrying `entity` the way open.spotify.com/embed does."""
    data = {"props": {"pageProps": {"state": {"data": {"entity": entity}}}}}
    return f'<html><script id="__NEXT_DATA__" type="application/json">{orjson.dumps(data).decode()}</script></html>'


def _plays(tracks: dict[str, tuple[str, str]], start: datetime, album: str = "Some Album") -> list[dict]:
    return [
        {
            "ts": (start + timedelta(minutes=4 * i)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "ms_played": 200000,
            "master_metadata_track_name": title,
            "master_metadata_album_artist_name": artist,
            "master_metadata_album_album_name": album,
            "spotify_track_uri": f"spotify:track:{tid}",
            "reason_start": "clickrow",
            "reason_end": "trackdone",
            "skipped": False,
        }
        for i, (tid, (artist, title)) in enumerate(tracks.items())
    ]


def test_preview_resolves_a_fresh_url_and_caches_it_until_it_expires(monkeypatch):
    import time

    from app import db, previews

    search = "https://api.deezer.com/search/track"
    fresh = f"https://cdnt-preview.dzcdn.net/a.mp3?hdnea=exp={int(time.time()) + 3600}~hmac=x"
    asked = _fake_deezer(
        monkeypatch,
        {
            # The first hit is another song by the same artist: it must be skipped.
            f'{search}?artist:"Preview Artist" track:"Song A - Remastered 2011"': {
                "data": [
                    {"id": 1, "title": "Other Song", "artist": {"name": "Preview Artist"}},
                    {"id": 7, "title": "Song A (Remastered 2011)", "artist": {"name": "PREVIEW ARTIST"}},
                ]
            },
            "https://api.deezer.com/track/7": {"id": 7, "preview": fresh},
        },
    )
    rows = _plays(
        {"previewA": ("Preview Artist", "Song A - Remastered 2011"), "previewB": ("Preview Artist", "B")},
        datetime(2025, 5, 1, 12, tzinfo=UTC),
    )
    with TestClient(app) as client:
        h = {"X-Session": "preview-session"}
        files = [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))]
        upload(client, h, files)

        def get(tid: str):
            return client.get("/api/preview/track", params={"id": tid}, follow_redirects=False)

        r = get("previewA")
        assert r.status_code == 302 and r.headers["location"] == fresh
        # A Deezer url is a fallback: kept only a few minutes so Spotify is asked again soon.
        assert "max-age=300" in r.headers["cache-control"]
        assert asked[-1] == "https://api.deezer.com/track/7"
        cur = db.cursor()
        saved = cur.execute("SELECT deezer_id FROM track_meta WHERE track_id = 'previewA'").fetchone()
        cur.close()
        assert saved == (7,)

        # Cached: no second call to Deezer.
        n = len(asked)
        assert get("previewA").headers["location"] == fresh
        assert len(asked) == n

        # Once the url is about to expire it is refetched, straight from the saved Deezer id.
        previews._mem["t:previewA"] = (fresh, time.time() - 1)
        assert get("previewA").status_code == 302
        assert asked[n:] == ["https://api.deezer.com/track/7"]

        # No matching song on Deezer.
        assert get("previewB").status_code == 404
        # Nobody played it: no lookup at all.
        n = len(asked)
        assert get("notPlayedByAnyone").status_code == 404
        assert len(asked) == n


def test_preview_raw_proxies_the_clip_bytes_for_the_video_export(monkeypatch):
    import time

    import httpx

    from app import net, previews

    clip = f"https://cdnt-preview.dzcdn.net/raw.mp3?hdnea=exp={int(time.time()) + 3600}~hmac=x"
    gone = f"https://cdnt-preview.dzcdn.net/gone.mp3?hdnea=exp={int(time.time()) + 3600}~hmac=x"
    _fake_deezer(monkeypatch, {})

    def cdn(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/raw.mp3":
            return httpx.Response(200, content=b"ID3 fake mp3", headers={"content-type": "audio/mpeg"})
        return httpx.Response(403)

    fake = httpx.AsyncClient(transport=httpx.MockTransport(cdn))
    monkeypatch.setattr(net, "client", lambda: fake)
    rows = _plays(
        {"rawA": ("Raw Artist", "A"), "rawB": ("Raw Artist", "B")}, datetime(2025, 6, 1, 12, tzinfo=UTC)
    )
    with TestClient(app) as client:
        h = {"X-Session": "preview-raw-session"}
        files = [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))]
        upload(client, h, files)
        previews._mem["t:rawA"] = (clip, time.time() + 3600)
        previews._mem["t:rawB"] = (gone, time.time() + 3600)

        def get(tid: str, **params):
            return client.get("/api/preview/track", params={"id": tid, **params}, follow_redirects=False)

        r = get("rawA", raw=1)
        assert r.status_code == 200
        assert r.content == b"ID3 fake mp3"
        assert r.headers["content-type"] == "audio/mpeg"
        # Without raw the player still gets a redirect, so playback streams from the CDN.
        assert get("rawA").headers["location"] == clip
        # The CDN refusing the proxy falls back to the redirect rather than failing.
        r = get("rawB", raw=1)
        assert r.status_code == 302 and r.headers["location"] == gone
        assert get("notPlayedByAnyone", raw=1).status_code == 404


def test_img_raw_proxies_full_size_art_unless_hires_is_off(monkeypatch):
    import httpx

    from app import images, net

    thumb = "https://i.scdn.co/image/ab67616d00001e02cafe"
    asked: list[str] = []

    def cdn(request: httpx.Request) -> httpx.Response:
        asked.append(str(request.url))
        return httpx.Response(200, content=b"jpeg", headers={"content-type": "image/jpeg"})

    async def album_image(artist, album, id=None):
        return thumb

    fake = httpx.AsyncClient(transport=httpx.MockTransport(cdn))
    monkeypatch.setattr(net, "client", lambda: fake)
    monkeypatch.setattr(images, "album_image", album_image)
    with TestClient(app) as client:
        params = {"artist": "SZA", "album": "SOS", "raw": 1}
        assert client.get("/api/img/album", params=params).content == b"jpeg"
        # Share images get the 640 px variant.
        assert asked == ["https://i.scdn.co/image/ab67616d0000b273cafe"]
        # The video's small avatars take the cached thumbnail, a fraction of the bytes.
        asked.clear()
        assert client.get("/api/img/album", params={**params, "hires": 0}).content == b"jpeg"
        assert asked == [thumb]


def test_release_enrichment_stores_the_deezer_id_not_the_expiring_preview(monkeypatch):
    import asyncio

    from app import db, enrich

    search = "https://api.deezer.com/search/track"
    _fake_deezer(
        monkeypatch,
        {
            f'{search}?artist:"Rel Artist" track:"Rel Song"': {
                "data": [{"id": 5, "title": "Rel Song", "artist": {"name": "Rel Artist"}}]
            },
            "https://api.deezer.com/track/5": {"id": 5, "release_date": "2020-01-02", "preview": "x.mp3"},
            # Only a different song by the artist: no match, so nothing wrong gets saved.
            f'{search}?artist:"Rel Artist" track:"Missing"': {
                "data": [{"id": 6, "title": "Rel Song", "artist": {"name": "Rel Artist"}}]
            },
        },
    )
    asyncio.run(enrich._release_one(("relA", None, "Rel Artist", "Rel Song"), {"done": 0}))
    asyncio.run(enrich._release_one(("relB", None, "Rel Artist", "Missing"), {"done": 0}))
    cur = db.cursor()
    rows = cur.execute(
        "SELECT track_id, deezer_id, release_year, preview FROM track_meta "
        "WHERE track_id IN ('relA', 'relB') ORDER BY 1"
    ).fetchall()
    cur.close()
    assert rows == [("relA", 5, 2020, None), ("relB", None, None, None)]


def test_album_preview_plays_the_albums_most_popular_track(monkeypatch):
    import time

    from app import db

    exp = int(time.time()) + 3600
    deep, hit_a, hit_b, own = (f"https://cdn.test/{n}.mp3?hdnea=exp={exp}" for n in ("deep", "a", "b", "own"))
    asked = _fake_deezer(
        monkeypatch,
        {
            "https://api.deezer.com/track/50": {"id": 50, "preview": deep, "album": {"id": 500}},
            "https://api.deezer.com/album/500/tracks": {
                "data": [
                    {"rank": 10, "preview": deep, "disk_number": 1, "track_position": 3},
                    # Tied rank: the earlier track wins, whatever order Deezer lists them in.
                    {"rank": 900, "preview": hit_a, "disk_number": 1, "track_position": 5},
                    {"rank": 900, "preview": hit_b, "disk_number": 1, "track_position": 2},
                    {"rank": 5000, "preview": "", "disk_number": 1, "track_position": 1},
                ]
            },
            # The album listing for 600 fails: fall back to the played track's own preview.
            "https://api.deezer.com/track/60": {"id": 60, "preview": own, "album": {"id": 600}},
        },
    )
    played, down = "albumTrackPlayed00001a", "albumTrackDown0000001b"
    cur = db.cursor()
    cur.execute(
        "INSERT OR REPLACE INTO track_meta (track_id, deezer_id) VALUES (?, 50), (?, 60)", [played, down]
    )
    cur.close()
    start = datetime(2025, 5, 2, 12, tzinfo=UTC)
    rows = _plays({played: ("Album Artist", "Deep Cut")}, start, "Big Album")
    rows += _plays({down: ("Album Artist", "Other")}, start + timedelta(hours=1), "Down Album")
    with TestClient(app) as client:
        h = {"X-Session": "album-preview-session"}
        files = [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))]
        upload(client, h, files)

        def get(artist: str, album: str):
            return client.get(
                "/api/preview/album", params={"artist": artist, "album": album}, follow_redirects=False
            )

        assert get("Album Artist", "Big Album").headers["location"] == hit_b
        n = len(asked)
        assert get("album artist", "big album").headers["location"] == hit_b  # cached, same key
        assert len(asked) == n

        assert get("Album Artist", "Down Album").headers["location"] == own

        n = len(asked)
        assert get("Album Artist", "Never Played").status_code == 404
        assert len(asked) == n


def test_track_preview_comes_from_spotify_and_is_saved_for_good(monkeypatch):
    import time

    from app import db, previews

    spot, no_spot = "spotifyTrackAAAAAAAAAa", "spotifyTrackBBBBBBBBBb"
    clip = "https://p.scdn.co/mp3-preview/aaa"
    deezer = f"https://cdnt-preview.dzcdn.net/b.mp3?hdnea=exp={int(time.time()) + 900}"
    asked = _fake_deezer(
        monkeypatch,
        {
            f"https://open.spotify.com/embed/track/{spot}": _embed_page({"audioPreview": {"url": clip}}),
            # Spotify has no preview for this one: Deezer stands in.
            f"https://open.spotify.com/embed/track/{no_spot}": _embed_page({"title": "B"}),
            "https://api.deezer.com/track/70": {"id": 70, "preview": deezer},
        },
    )
    cur = db.cursor()
    cur.execute("INSERT OR REPLACE INTO track_meta (track_id, deezer_id) VALUES (?, 70)", [no_spot])
    cur.close()
    rows = _plays(
        {spot: ("Spot Artist", "A"), no_spot: ("Spot Artist", "B")}, datetime(2025, 5, 3, tzinfo=UTC)
    )
    with TestClient(app) as client:
        h = {"X-Session": "spotify-preview-session"}
        files = [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))]
        upload(client, h, files)

        def get(tid: str):
            return client.get("/api/preview/track", params={"id": tid}, follow_redirects=False)

        assert get(spot).headers["location"] == clip
        assert not any("deezer" in a for a in asked)
        # Saved in the DB: after a restart (empty memory) there is no lookup at all.
        previews._mem.clear()
        n = len(asked)
        assert get(spot).headers["location"] == clip
        assert len(asked) == n

        assert get(no_spot).headers["location"] == deezer


def test_album_preview_plays_the_famous_song_from_spotify(monkeypatch):
    from app import db, previews

    played, played2 = "spotifyAlbumTrack0000c", "spotifyAlbumTrack0000d"
    mine, hit, other, mine2 = (
        f"https://p.scdn.co/mp3-preview/{n}" for n in ("mine", "hit", "other", "mine2")
    )

    def track_page(album_id: str) -> str:
        return f'<meta name="music:album" content="https://open.spotify.com/album/{album_id}"/>'

    asked = _fake_deezer(
        monkeypatch,
        {
            f"https://open.spotify.com/track/{played}": track_page("ALB1"),
            "https://open.spotify.com/embed/album/ALB1": _embed_page(
                {
                    "trackList": [
                        {
                            "uri": f"spotify:track:{played}",
                            "title": "Deep Cut",
                            "audioPreview": {"url": mine},
                        },
                        {"uri": "spotify:track:x", "title": "Hit Song", "audioPreview": {"url": hit}},
                        {"uri": "spotify:track:y", "title": "Other", "audioPreview": {"url": other}},
                    ]
                }
            ),
            "https://api.deezer.com/track/80": {"id": 80, "album": {"id": 800}},
            # Deezer's ranking picks the song; Spotify's copy of it is what plays.
            "https://api.deezer.com/album/800/tracks": {
                "data": [
                    {"title": "Deep Cut", "rank": 10},
                    {"title": "Hit Song (Remastered)", "rank": 999, "preview": "https://dz/slow.mp3"},
                ]
            },
            # Deezer down for this album: the user's own track plays, and isn't saved.
            f"https://open.spotify.com/track/{played2}": track_page("ALB2"),
            "https://open.spotify.com/embed/album/ALB2": _embed_page(
                {
                    "trackList": [
                        {"uri": f"spotify:track:{played2}", "title": "Mine", "audioPreview": {"url": mine2}}
                    ]
                }
            ),
        },
    )
    cur = db.cursor()
    cur.execute(
        "INSERT OR REPLACE INTO track_meta (track_id, deezer_id) VALUES (?, 80), (?, 90)", [played, played2]
    )
    cur.close()
    start = datetime(2025, 5, 4, tzinfo=UTC)
    rows = _plays({played: ("Spot Artist", "Deep Cut")}, start, "Spot Album")
    rows += _plays({played2: ("Spot Artist", "Mine")}, start + timedelta(hours=1), "Spot Album 2")
    with TestClient(app) as client:
        h = {"X-Session": "spotify-album-session"}
        files = [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))]
        upload(client, h, files)

        def get(album: str):
            return client.get(
                "/api/preview/album", params={"artist": "Spot Artist", "album": album}, follow_redirects=False
            )

        assert get("Spot Album").headers["location"] == hit
        previews._mem.clear()
        n = len(asked)
        assert get("Spot Album").headers["location"] == hit  # from the DB
        assert len(asked) == n

        assert get("Spot Album 2").headers["location"] == mine2
        cur = db.cursor()
        saved = cur.execute("SELECT count(*) FROM preview_cache WHERE url = ?", [mine2]).fetchone()
        cur.close()
        assert saved == (0,)


def test_duckdb_limits_come_from_settings(monkeypatch):
    import duckdb

    from app import db
    from app.config import settings

    monkeypatch.setattr(settings, "duckdb_memory_limit", "300MB")
    monkeypatch.setattr(settings, "duckdb_threads", 2)
    con = duckdb.connect(":memory:", config=db.duck_config())
    limit, threads = con.execute(
        "SELECT current_setting('memory_limit'), current_setting('threads')"
    ).fetchone()
    assert limit == "286.1 MiB"  # 300 MB in DuckDB's binary units
    assert threads == 2

    monkeypatch.setattr(settings, "duckdb_memory_limit", None)
    monkeypatch.setattr(settings, "duckdb_threads", None)
    assert db.duck_config() == {}


def test_imports_run_one_at_a_time():
    import threading

    from app import ingest

    done = threading.Event()
    upload = [("Streaming_History_Audio_2024.json", _fixture(days=5))]
    worker = threading.Thread(target=lambda: (ingest.load("lock-test", upload, "UTC"), done.set()))
    with ingest._import_lock:
        worker.start()
        assert not done.wait(0.3), "a second import ran while the first held the lock"
    assert done.wait(10)
    worker.join()
    ingest.delete_session("lock-test")


def test_sessions_expire_after_the_last_visit():
    from app import db, ingest

    files = [("files", ("Streaming_History_Audio_2024.json", _fixture(days=5), "application/json"))]
    visitor, gone, recent = (
        {"X-Session": f"expiry-test-{n}-00000000"} for n in ("visitor", "gone", "recent")
    )

    def age(headers, days, seen_days=None):
        db.cursor().execute(
            "UPDATE sessions SET updated = now()::TIMESTAMP - to_days(?), "
            "seen = now()::TIMESTAMP - to_days(?::INTEGER) WHERE id = ?",
            [days, seen_days, headers["X-Session"]],
        )

    def loaded(client, headers):
        return client.get("/api/session", headers=headers).json()["loaded"]

    with TestClient(app) as client:
        for h in (visitor, gone, recent):
            upload(client, h, files)
        age(visitor, 45, seen_days=20)
        assert loaded(client, visitor)  # this visit restarts the 30 days
        age(gone, 45, seen_days=31)
        age(recent, 29)  # never visited since the upload: the upload counts
        seen = db.cursor().execute(
            "SELECT seen > now()::TIMESTAMP - to_days(1) FROM sessions WHERE id = ?", [visitor["X-Session"]]
        )
        assert seen.fetchone() == (True,)

        assert ingest.delete_expired(30) == 1
        assert not loaded(client, gone)
        assert loaded(client, visitor) and loaded(client, recent)
        left = db.cursor().execute("SELECT count(*) FROM plays WHERE sid = ?", [gone["X-Session"]]).fetchone()
        assert left == (0,)
        for h in (visitor, recent):
            client.delete("/api/session", headers=h)


def test_cleanup_repeats_while_the_server_runs(monkeypatch):
    import asyncio

    from app import main

    runs = []

    async def sleep(seconds):
        if len(runs) == 2:
            raise asyncio.CancelledError
        assert seconds == 24 * 3600

    async def cleanup():
        runs.append(1)
        if len(runs) == 1:
            raise RuntimeError("one bad day must not stop the next")

    monkeypatch.setattr(main.asyncio, "sleep", sleep)
    monkeypatch.setattr(main, "_delete_expired", cleanup)
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(main._daily_cleanup())
    assert len(runs) == 2


def test_lookups_are_not_logged():
    # httpx logs full URLs, which hold the songs and artists people listen to.
    assert not logging.getLogger("httpx").isEnabledFor(logging.INFO)

"""API smoke tests.

Uses a small history generated in-memory by `_fixture()` (test-only; nothing is written to the
app). To also run every endpoint against a real export, point WRAPPED_TEST_EXPORT at a folder
of Streaming_History_*.json files.
"""

import os
import random
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

import orjson
import pytest

os.environ.setdefault("WRAPPED_DATA_DIR", tempfile.mkdtemp(prefix="wrapped_test_"))
os.environ["WRAPPED_ENRICH_ENABLED"] = "false"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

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
            "sound-detail",
            "deep-cuts",
        )
    ]
    eps += [f"/api/explore/{c}?kind={k}" for c in ("climb", "race") for k in ("tracks", "artists", "albums")]
    eps += ["/api/search?q=track"]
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


def test_climb_and_race_shapes():
    with TestClient(app) as client:
        h = {"X-Session": "shape-session"}
        upload(
            client,
            h,
            [("files", ("Streaming_History_Audio_2024.json", _fixture(seed=2), "application/json"))],
        )
        climb = client.get("/api/explore/climb?kind=tracks", headers=h).json()
        assert climb["periods"] and climb["items"]
        assert all(len(i["ranks"]) == len(climb["periods"]) for i in climb["items"])
        assert all(1 <= r <= climb["slots"] + 1 for i in climb["items"] for r in i["ranks"])
        race = client.get("/api/explore/race?kind=artists", headers=h).json()
        assert all(len(i["values"]) == len(race["periods"]) for i in race["items"])
        # cumulative values never decrease
        assert all(a <= b for i in race["items"] for a, b in zip(i["values"], i["values"][1:], strict=False))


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


def test_tempo_buckets_list_their_top_two_tracks():
    from app import db

    tempos = {"tempoA": 121.0, "tempoB": 125.0, "tempoC": 128.0, "tempoD": 92.0}
    cur = db.cursor()
    for tid, bpm in tempos.items():
        cur.execute("INSERT OR REPLACE INTO track_meta (track_id, tempo) VALUES (?, ?)", [tid, bpm])
    plays = {"tempoA": 5, "tempoB": 3, "tempoC": 1, "tempoD": 2}
    t = datetime(2025, 3, 1, 12, tzinfo=UTC)
    rows = []
    for tid, n in plays.items():
        for _ in range(n):
            t += timedelta(minutes=4)
            rows.append(
                {
                    "ts": t.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "ms_played": 200000,
                    "master_metadata_track_name": f"Song {tid[-1]}",
                    "master_metadata_album_artist_name": "Tempo Artist",
                    "master_metadata_album_album_name": "Tempo Album",
                    "spotify_track_uri": f"spotify:track:{tid}",
                    "reason_start": "clickrow",
                    "reason_end": "trackdone",
                    "skipped": False,
                }
            )
    with TestClient(app) as client:
        h = {"X-Session": "tempo-session"}
        files = [("files", ("Streaming_History_Audio_2025.json", orjson.dumps(rows), "application/json"))]
        upload(client, h, files)
        hist = client.get("/api/explore/sound-detail", headers=h).json()["tempo_histogram"]

    buckets = {b["bpm"]: b for b in hist}
    assert set(buckets) == {90, 120}
    # C is in the 120s bucket too, but only the two most-listened tracks are listed.
    assert [x["name"] for x in buckets[120]["top"]] == ["Song A", "Song B"]
    assert buckets[120]["top"][0]["artist"] == "Tempo Artist"
    assert all(x["image"] for x in buckets[120]["top"])
    assert [x["name"] for x in buckets[90]["top"]] == ["Song D"]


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

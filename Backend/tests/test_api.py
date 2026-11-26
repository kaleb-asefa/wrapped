"""Smoke-tests every endpoint against the demo dataset (and the real export if present)."""

import glob
import os
import tempfile
from pathlib import Path

import pytest

os.environ.setdefault("WRAPPED_DATA_DIR", tempfile.mkdtemp(prefix="wrapped_test_"))
os.environ["WRAPPED_ENRICH_ENABLED"] = "false"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

REAL = sorted(glob.glob(str(Path(__file__).resolve().parents[2] / "Data_Spotify" / "*" / "*.json")))
PERIODS = ["all", "last90", "last365"]


def endpoints(years):
    eps = ["/api/overview", "/api/superlatives", "/api/wrapped", "/api/podcasts", "/api/on-this-day"]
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
            "life",
            "over-time",
            "evolution",
            "sound-detail",
            "deep-cuts",
        )
    ]
    eps += [f"/api/explore/climb?kind={k}" for k in ("tracks", "artists", "albums")]
    eps += [f"/api/explore/race?kind={k}" for k in ("tracks", "artists", "albums")]
    eps += ["/api/search?q=the"]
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
    top = client.get("/api/top/artists?limit=1", headers=headers).json()["items"][0]
    r = client.get("/api/entity/artist", params={"id": top["id"]}, headers=headers)
    assert r.status_code == 200, r.text
    track = client.get("/api/top/tracks?limit=1", headers=headers).json()["items"][0]
    assert client.get("/api/entity/track", params={"id": track["id"]}, headers=headers).status_code == 200
    album = client.get("/api/top/albums?limit=1", headers=headers).json()["items"][0]
    assert client.get("/api/entity/album", params={"id": album["id"]}, headers=headers).status_code == 200
    for what in ("artists", "plays"):
        assert client.get(f"/api/export/{what}.csv", headers=headers).status_code == 200


def test_demo():
    with TestClient(app) as client:
        h = {"X-Session": "demo-test-session"}
        r = client.post("/api/demo", headers=h)
        assert r.status_code == 200, r.text
        assert r.json()["rows_added"] > 10000
        run_all(client, h)
        ov = client.get("/api/overview?period=all", headers=h).json()
        assert ov["top"]["genre"] and ov["totals"]["minutes"] > 0
        assert client.get("/api/explore/sound", headers=h).json()["coverage"] > 0.9


@pytest.mark.skipif(not REAL, reason="no real export in Data_Spotify/")
def test_real_export():
    with TestClient(app) as client:
        h = {"X-Session": "real-test-session"}
        files = [("files", (Path(f).name, open(f, "rb"), "application/json")) for f in REAL]
        r = client.post("/api/upload", headers=h, files=files, data={"tz": "Africa/Addis_Ababa"})
        assert r.status_code == 200, r.text
        assert any("Video" in f for f in r.json()["skipped_files"])
        run_all(client, h)


def test_rejects_garbage():
    with TestClient(app) as client:
        h = {"X-Session": "garbage-session"}
        r = client.post(
            "/api/upload", headers=h, files=[("files", ("x.json", b'[{"a":1}]', "application/json"))]
        )
        assert r.status_code == 422
        assert client.get("/api/overview").status_code == 400

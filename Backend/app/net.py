"""Shared async HTTP client + tiny per-host rate limiters for the free metadata APIs."""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

import httpx

from .config import settings

log = logging.getLogger("wrapped.net")

_client: httpx.AsyncClient | None = None


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(
            timeout=httpx.Timeout(12.0, connect=6.0),
            headers={"User-Agent": settings.user_agent, "Accept": "application/json"},
            follow_redirects=True,
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
        )
    return _client


async def aclose() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


class RateLimiter:
    """At most `rate` calls per `per` seconds (simple spacing limiter)."""

    def __init__(self, rate: float, per: float = 1.0):
        self.interval = per / rate
        self._next = 0.0
        self._lock = asyncio.Lock()

    async def wait(self) -> None:
        async with self._lock:
            now = time.monotonic()
            delay = self._next - now
            if delay > 0:
                await asyncio.sleep(delay)
            self._next = max(now, self._next) + self.interval


LIMITS = {
    "recco": RateLimiter(4, 1.0),
    "deezer": RateLimiter(8, 1.0),  # Deezer allows 50 / 5s
    "musicbrainz": RateLimiter(1, 1.1),  # MusicBrainz asks for <= 1 req/s
    "spotify": RateLimiter(10, 1.0),
}


async def get_text(source: str, url: str, retries: int = 1) -> str | None:
    """GET an HTML page (used for Spotify's public pages, which carry OpenGraph tags)."""
    for attempt in range(retries + 1):
        await LIMITS[source].wait()
        try:
            r = await client().get(url, headers={"Accept": "text/html"})
            if r.status_code == 429 or r.status_code >= 500:
                await asyncio.sleep(float(r.headers.get("retry-after", 1 + attempt * 2)))
                continue
            return r.text if r.status_code == 200 else None
        except httpx.HTTPError as e:
            log.debug("request failed %s %s: %s", source, url, e)
            await asyncio.sleep(0.5 + attempt)
    return None


async def get_json(source: str, url: str, params: dict[str, Any] | None = None, retries: int = 2) -> Any:
    for attempt in range(retries + 1):
        await LIMITS[source].wait()
        try:
            r = await client().get(url, params=params)
            if r.status_code == 429:
                await asyncio.sleep(float(r.headers.get("retry-after", 2 + attempt * 3)))
                continue
            if r.status_code >= 500:
                await asyncio.sleep(1 + attempt)
                continue
            if r.status_code != 200:
                return None
            data = r.json()
            # Deezer signals quota errors inside a 200 body
            if source == "deezer" and isinstance(data, dict) and data.get("error"):
                if data["error"].get("code") == 4:
                    await asyncio.sleep(2 + attempt * 2)
                    continue
                return None
            return data
        except (httpx.HTTPError, ValueError) as e:
            log.debug("request failed %s %s: %s", source, url, e)
            await asyncio.sleep(0.5 + attempt)
    return None

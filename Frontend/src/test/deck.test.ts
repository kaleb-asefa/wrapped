import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildDeck, LANDSCAPE, PORTRAIT, vibeOf } from "@/lib/deck/cards";
import { heatLevels, loadDeckData, openingSong, recapYears } from "@/lib/deck/data";
import type { DeckData } from "@/lib/deck/types";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api }));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

/** A 2D context that draws nothing and records every string passed to fillText. */
function fakeCtx() {
  const texts: string[] = [];
  const state: Record<string | symbol, unknown> = {};
  const ctx = new Proxy(state, {
    get(t, k) {
      if (k in t) return t[k];
      // Roughly a 16 px font: cards lay out in the old story's 432 px-wide units.
      if (k === "measureText") return (s: string) => ({ width: s.length * 8 });
      if (k === "fillText") return (s: string) => texts.push(s);
      if (k === "createLinearGradient" || k === "createRadialGradient")
        return () => ({ addColorStop() {} });
      return () => {};
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
}

const item = (name: string, extra: object = {}) => ({
  name,
  artist: "SZA",
  minutes: 600,
  ...extra,
});

const deckData = (): DeckData => ({
  label: "All time",
  subtitle: "ALL-TIME LISTENING",
  totals: { activeDays: 512, artists: 1400 },
  artists: [item("SZA"), item("Drake")],
  tracks: [item("Snooze"), item("Good Days")],
  albums: [item("SOS")],
  genres: [item("r&b")],
  totalMinutes: 63152,
  vibe: "intense",
  choice: null,
  opener: null,
  obsession: null,
  recaps: [
    {
      year: 2025,
      heat: {
        year: 2025,
        active_days: 200,
        total_streams: 5000,
        total_minutes: 12000,
        days: [{ date: "2025-01-02", level: 3 }],
      },
      artist: item("SZA", { streams: 900 }),
      track: item("Snooze"),
      album: item("SOS"),
      genre: { name: "r&b", minutes: 3000 },
      loyal: item("Saturn", { plays: 41 }),
    },
  ],
});

describe("heatLevels", () => {
  it("buckets active days by quartile of their stream counts", () => {
    const days = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((streams, i) => ({
      date: `2025-01-0${i + 1}T00:00:00`,
      streams,
    }));
    const out = heatLevels(days);
    expect(out.map((d) => d.level)).toEqual([0, 1, 1, 1, 2, 2, 3, 3, 4]);
    expect(out[0]?.date).toBe("2025-01-01");
  });

  it("gives every active day level 1 when there is only one", () => {
    expect(heatLevels([{ date: "2025-01-01", streams: 5 }]).map((d) => d.level)).toEqual([1]);
    expect(heatLevels([{ date: "2025-01-01", streams: 0 }]).map((d) => d.level)).toEqual([0]);
  });
});

describe("recapYears", () => {
  it("recaps every year, newest first, for all time and the year itself for a year", () => {
    expect(recapYears("all", [2022, 2024, 2023, 2025, 2026])).toEqual([
      2026, 2025, 2024, 2023, 2022,
    ]);
    expect(recapYears("2024", [2023, 2024])).toEqual([2024]);
    expect(recapYears("2019", [2023, 2024])).toEqual([]);
    expect(recapYears("last90", [2024])).toEqual([]);
  });
});

describe("vibeOf", () => {
  it("uses Explore's word for the mood", () => {
    expect(vibeOf("intense").word).toBe("Intense");
    expect(vibeOf("chill").word).toBe("Chill");
    expect(vibeOf(null).word).toBe("Eclectic");
  });
});

describe("buildDeck", () => {
  it("shows the site's address on every card", () => {
    vi.stubEnv("VITE_SITE_URL", "https://rewind.example.com");
    for (const card of buildDeck(deckData())) {
      const { ctx, texts } = fakeCtx();
      card.render(ctx);
      expect(texts, card.title).toContain("rewind.example.com");
    }
  });

  it("puts the tops first, then genre and vibe, and a landscape recap per year", () => {
    const deck = buildDeck(deckData());
    expect(deck.map((c) => c.title)).toEqual([
      "Intro",
      "Minutes",
      "Top artist",
      "Top artists",
      "Top song",
      "Top songs",
      "Top album",
      "Top albums",
      "Top genre",
      "Your vibe",
      "2025",
    ]);
    expect(deck.slice(0, 10).every((c) => c.w === PORTRAIT.w && c.h === PORTRAIT.h)).toBe(true);
    expect([deck[10]?.w, deck[10]?.h]).toEqual([LANDSCAPE.w, LANDSCAPE.h]);
  });

  it("never puts two neighbouring portrait cards on the same background", () => {
    const d = deckData();
    d.obsession = item("Snooze", { plays: 23, date: "2025-03-14" });
    d.choice = { mostPlayed: item("Open Arms"), chosen: item("Nobody Gets Me") };
    // The intro and the recaps have their own look.
    const deck = buildDeck(d).filter((c) => c.title !== "Intro" && c.h === PORTRAIT.h);
    expect(deck.map((c) => c.title)).toContain("Obsession");
    const firstFill = (render: (c: CanvasRenderingContext2D) => void) => {
      const stops: string[] = [];
      const { ctx } = fakeCtx();
      (ctx as unknown as Record<string, unknown>).createLinearGradient = () => ({
        addColorStop: (_: number, c: string) => stops.push(c),
      });
      render(ctx);
      return stops[0];
    };
    const fills = deck.map((c) => firstFill(c.render));
    fills.slice(1).forEach((f, i) => expect(f, deck[i + 1]?.title).not.toBe(fills[i]));
  });

  it("plays the #1 song on its cards, the #1 album's most played song through Your vibe", () => {
    const d = deckData();
    d.tracks[0]!.trackId = "snooze";
    d.albums[0]!.trackId = "kill-bill";
    d.recaps[0]!.track!.trackId = "saturn";
    const song = "/api/preview/track?id=snooze";
    const album = "/api/preview/track?id=kill-bill";
    expect(buildDeck(d).map((c) => c.audio ?? null)).toEqual([
      null,
      null,
      null,
      null,
      song,
      song,
      album,
      album,
      album,
      album,
      "/api/preview/track?id=saturn",
    ]);
  });

  it("opens with the opening song under the first four cards", () => {
    const d = deckData();
    d.opener = item("Session 32", { trackId: "s32" });
    d.tracks[0]!.trackId = "snooze";
    const audio = buildDeck(d).map((c) => c.audio ?? null);
    expect(audio.slice(0, 5)).toEqual([
      ...Array(4).fill("/api/preview/track?id=s32"),
      "/api/preview/track?id=snooze",
    ]);
  });

  it("keeps the #1 song playing when the top album has no known track", () => {
    const d = deckData();
    d.tracks[0]!.trackId = "snooze";
    const deck = buildDeck(d);
    expect(deck.find((c) => c.title === "Top album")?.audio).toBe("/api/preview/track?id=snooze");
  });

  it("writes the top artist and top song cards like the old story", () => {
    const d = deckData();
    d.artists[0] = { name: "Drake", minutes: 3060, streams: 788 };
    d.tracks[0] = { name: "Hours In Silence", artist: "Drake", minutes: 120, streams: 33 };
    const deck = buildDeck(d);
    const a = fakeCtx();
    deck[2]?.render(a.ctx);
    expect(a.texts).toEqual(
      expect.arrayContaining(["YOUR TOP ARTIST", "Drake", "51 h · 788 plays"]),
    );
    const s = fakeCtx();
    deck[4]?.render(s.ctx);
    expect(s.texts).toEqual(
      expect.arrayContaining([
        "YOUR SONG OF THE PERIOD",
        "Hours In Silence",
        "Drake",
        "Played 33 times.",
      ]),
    );
  });

  it("gives the top album its own card before the top 5", () => {
    const d = deckData();
    d.albums[0] = { name: "SOS", artist: "SZA", minutes: 1500, streams: 412 };
    const { ctx, texts } = fakeCtx();
    buildDeck(d)
      .find((c) => c.title === "Top album")
      ?.render(ctx);
    expect(texts).toEqual(
      expect.arrayContaining(["YOUR TOP ALBUM", "SOS", "SZA", "25 h · 412 plays"]),
    );
  });

  it("opens with v2's 'Your Rewind' intro naming the period, then the old minutes card", () => {
    const deck = buildDeck(deckData());
    const intro = fakeCtx();
    deck[0]?.render(intro.ctx);
    expect(intro.texts).toEqual(
      expect.arrayContaining(["Rewind", "Your Rewind", "ALL-TIME LISTENING"]),
    );
    const year = fakeCtx();
    buildDeck({ ...deckData(), subtitle: "2025 LISTENING" })[0]?.render(year.ctx);
    expect(year.texts).toContain("2025 LISTENING");
    const mins = fakeCtx();
    deck[1]?.render(mins.ctx);
    expect(mins.texts).toEqual(expect.arrayContaining(["YOU LISTENED FOR", "63,152", "minutes"]));
  });

  it("draws every card from this app's data without covers loaded", () => {
    const { ctx, texts } = fakeCtx();
    for (const card of buildDeck(deckData())) card.render(ctx);
    for (const s of [
      "YOUR TOP ARTISTS",
      "YOUR TOP SONGS",
      "YOUR TOP ALBUMS",
      "YOUR TOP GENRE",
      "Intense",
    ])
      expect(texts).toContain(s);
    // The recap's genre tile falls back to minutes, since top genres carry no stream count.
    expect(texts).toContain("3,000 minutes");
    expect(texts).toContain("Saturn");
  });

  it("closes the portrait cards with most played vs most chosen, playing the chosen song", () => {
    const d = deckData();
    d.choice = {
      mostPlayed: item("Open Arms", { plays: 142, picked: 33 }),
      chosen: item("Nobody Gets Me", { plays: 168, picked: 58, trackId: "ngm" }),
    };
    const deck = buildDeck(d);
    expect(deck.map((c) => c.title).slice(9)).toEqual(["Your vibe", "Most chosen", "2025"]);
    const card = deck[10]!;
    expect(card.audio).toContain("ngm");
    const { ctx, texts } = fakeCtx();
    card.render(ctx);
    expect(texts).toContain("Open Arms");
    expect(texts).toContain("142 plays · 33 picked by you");
    expect(texts).toContain("Nobody Gets Me");
    expect(texts).toContain("Picked by you 58 of 168 plays.");
  });

  it("tells the obsession of the day after the vibe, playing that song", () => {
    const d = deckData();
    d.obsession = item("Kill Bill", { plays: 23, date: "2025-03-14", trackId: "kb" });
    const deck = buildDeck(d);
    expect(deck.map((c) => c.title).slice(9)).toEqual(["Your vibe", "Obsession", "2025"]);
    const card = deck[10]!;
    expect(card.audio).toBe("/api/preview/track?id=kb");
    const { ctx, texts } = fakeCtx();
    card.render(ctx);
    expect(texts).toEqual(
      expect.arrayContaining([
        "OBSESSION OF THE DAY",
        "Kill Bill",
        "SZA",
        "Played 23 times on March 14, 2025.",
      ]),
    );
  });

  it("shows a single 'nothing to share' card without data", () => {
    const { ctx, texts } = fakeCtx();
    const deck = buildDeck(null);
    expect(deck).toHaveLength(1);
    deck[0]?.render(ctx);
    expect(texts.join(" ")).toContain("Nothing to share yet");
  });
});

describe("openingSong", () => {
  const row = (id: string, rank: number) => ({ id, name: id, rank, track_id: id });
  const serve = (byPlays: object[], byMinutes: object[]) =>
    api.mockImplementation(async (_: string, { params }: { params: { metric?: string } }) => ({
      items: params.metric === "streams" ? byPlays : byMinutes,
    }));

  it("picks the most played song the minutes chart ranks lowest, past the top 5", async () => {
    // Session 32 is played often but short, so minutes put it far down.
    serve(
      [
        row("nobody", 1),
        row("snooze", 2),
        row("open-arms", 3),
        row("session-32", 4),
        row("exchange", 5),
      ],
      [
        row("open-arms", 1),
        row("nobody", 2),
        row("snooze", 3),
        row("exchange", 8),
        row("session-32", 43),
      ],
    );
    expect((await openingSong(new QueryClient(), "all"))?.trackId).toBe("session-32");
    expect(api).toHaveBeenCalledWith("/api/top/tracks", {
      params: { period: "all", metric: "streams", limit: 10 },
    });
  });

  it("ranks a song past the minutes list lowest, keeping play order on ties", async () => {
    serve([row("a", 1), row("b", 2), row("c", 3)], [row("a", 1)]);
    expect((await openingSong(new QueryClient(), "all"))?.trackId).toBe("b");
  });

  it("never picks a song from the top 5 and has none without other songs", async () => {
    serve([row("a", 1), row("b", 2)], [row("a", 1), row("b", 5)]);
    expect(await openingSong(new QueryClient(), "all")).toBeNull();
  });
});

describe("loadDeckData", () => {
  const responses: Record<string, unknown> = {
    "/api/top/artists": {
      items: [{ name: "SZA", minutes: 6000, image: "/api/img/artist?name=SZA" }],
    },
    "/api/top/tracks": {
      items: [{ name: "Snooze", artist: "SZA", minutes: 900, track_id: "snooze" }],
    },
    "/api/top/albums": { items: [] },
    "/api/top/genres": { items: [{ name: "r&b", minutes: 3000, streams: 700 }] },
    // Averages land in "pumped", but most minutes are moody: the card follows the minutes,
    // like Explore does.
    "/api/explore/sound": { headline: "moody", averages: { energy: 0.52, valence: 0.6 } },
    "/api/overview": {
      totals: {
        minutes: 63152,
        streams: 19277,
        active_days: 300,
        artists: 1400,
        first_day: "2022-12-27",
        last_day: "2026-09-04",
      },
      daily: [{ date: "2025-03-01", minutes: 60, streams: 20 }],
      top: { artist: { name: "SZA", streams: 900 }, genre: { name: "r&b", minutes: 3000 } },
    },
    "/api/played": {
      favourite: {
        most_played: { name: "Open Arms", artist: "SZA", plays: 142, picked: 33, track_id: "oa" },
        chosen: { name: "Nobody Gets Me", artist: "SZA", plays: 168, picked: 58, track_id: "ngm" },
      },
    },
    "/api/superlatives": [
      {
        id: "obsession",
        items: [
          { name: "Kill Bill", artist: "SZA", value: 23, date: "2025-03-14", track_id: "kb" },
        ],
      },
      { id: "never_skipped", items: [{ name: "Saturn", artist: "SZA", value: 41 }] },
    ],
  };
  const respond = () =>
    api.mockImplementation(async (path: string) => {
      if (!(path in responses)) throw new Error(`unexpected ${path}`);
      return responses[path];
    });

  it("maps the API into deck data, with a recap per year", async () => {
    respond();
    const d = await loadDeckData(new QueryClient(), "all", "All time", [2025]);
    expect(d?.label).toBe("All time");
    expect(d?.subtitle).toBe("ALL-TIME LISTENING");
    expect(d?.totals).toEqual({ activeDays: 300, artists: 1400 });
    expect(d?.artists[0]).toMatchObject({
      name: "SZA",
      minutes: 6000,
      image: "/api/img/artist?name=SZA",
    });
    expect(d?.tracks[0]?.trackId).toBe("snooze");
    expect(d?.totalMinutes).toBe(63152);
    expect(d?.vibe).toBe("moody");
    expect(d?.recaps).toHaveLength(1);
    expect(d?.recaps[0]?.heat).toMatchObject({
      year: 2025,
      active_days: 300,
      total_streams: 19277,
    });
    expect(d?.recaps[0]?.loyal).toMatchObject({ name: "Saturn", plays: 41 });
    expect(d?.choice?.mostPlayed).toMatchObject({ name: "Open Arms", plays: 142, picked: 33 });
    expect(d?.choice?.chosen).toMatchObject({ name: "Nobody Gets Me", trackId: "ngm", picked: 58 });
    expect(d?.obsession).toMatchObject({
      name: "Kill Bill",
      plays: 23,
      date: "2025-03-14",
      trackId: "kb",
    });
    expect(api).toHaveBeenCalledWith("/api/top/artists", {
      params: { period: "all", limit: 5 },
    });
  });

  it("carries the period label and no recaps for a range", async () => {
    respond();
    const d = await loadDeckData(new QueryClient(), "last90", "Last 90 days", [2025]);
    expect(d?.label).toBe("Last 90 days");
    expect(d?.subtitle).toBe("LAST 90 DAYS LISTENING");
    expect(d?.recaps).toEqual([]);
    const y = await loadDeckData(new QueryClient(), "2025", "2025", [2025]);
    expect(y?.subtitle).toBe("2025 LISTENING");
  });

  it("leaves the obsession out when no song was played three times in a day", async () => {
    respond();
    const sup = responses["/api/superlatives"];
    responses["/api/superlatives"] = [
      { id: "obsession", items: [{ name: "Kill Bill", artist: "SZA", value: 2 }] },
    ];
    try {
      const d = await loadDeckData(new QueryClient(), "all", "All time", []);
      expect(d?.obsession).toBeNull();
    } finally {
      responses["/api/superlatives"] = sup;
    }
  });

  /** Runs `fn` with some responses swapped out, restoring them afterwards. */
  async function withResponses(swap: Record<string, unknown>, fn: () => Promise<void>) {
    const saved = Object.fromEntries(Object.keys(swap).map((k) => [k, responses[k]]));
    Object.assign(responses, swap);
    try {
      respond();
      await fn();
    } finally {
      Object.assign(responses, saved);
    }
  }

  it("leaves the most chosen card out when the most played song is also the most chosen", async () => {
    const most = { name: "Too Fast", artist: "SZA", plays: 25, picked: 11, weighted_rank: 1 };
    await withResponses(
      { "/api/played": { favourite: { most_played: most, chosen: null } } },
      async () => {
        const d = await loadDeckData(new QueryClient(), "2025", "2025", [2025]);
        expect(d?.choice).toBeNull();
        expect(buildDeck(d).map((c) => c.title)).not.toContain("Most chosen");
      },
    );
  });

  it("recaps only years with 30 active days in the all-time deck, but always the chosen year", async () => {
    const ov = responses["/api/overview"] as { totals: object };
    const thin = { ...ov, totals: { ...ov.totals, active_days: 3 } };
    await withResponses({ "/api/overview": thin }, async () => {
      expect((await loadDeckData(new QueryClient(), "all", "All time", [2022]))?.recaps).toEqual(
        [],
      );
      const year = await loadDeckData(new QueryClient(), "2022", "2022", [2022]);
      expect(year?.recaps.map((r) => r.year)).toEqual([2022]);
    });
  });

  it("returns null when there is nothing to show", async () => {
    api.mockResolvedValue({ items: [] });
    expect(await loadDeckData(new QueryClient(), "all", "All time", [])).toBeNull();
  });
});

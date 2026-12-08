import { describe, expect, it } from "vitest";

import type { AnyRow } from "./api";
import { trackPreview } from "./preview";
import {
  MIN_DWELL,
  ROTATE,
  newDeck,
  nextSong,
  planSoundtrack,
  songsAround,
  songsOf,
  upcomingSongs,
  type Deck,
} from "./soundtrack";

const none = (_src: string) => false;

/** Apply a pick the way the hook does. */
function take(deck: Deck, key: string, songs: string[], missing: (src: string) => boolean = none) {
  const src = nextSong(deck, key, songs, missing);
  if (src) Object.assign(deck, { key, src, played: 0 });
  return src;
}

describe("nextSong", () => {
  it("starts with the leader's most played song", () => {
    expect(take(newDeck(), "sza", ["s1", "s2", "s3"])).toBe("s1");
  });

  it("lets a song play a while before a new #1 takes over", () => {
    const d = newDeck();
    take(d, "sza", ["s1", "s2"]);
    d.played = MIN_DWELL - 1;
    expect(take(d, "drake", ["d1"])).toBeNull();
    d.played = MIN_DWELL;
    expect(take(d, "drake", ["d1"])).toBe("d1");
  });

  it("moves a long reign on to the next song, but repeats a lone track", () => {
    const d = newDeck();
    take(d, "sza", ["s1", "s2"]);
    d.played = ROTATE - 1;
    expect(take(d, "sza", ["s1", "s2"])).toBeNull();
    d.played = ROTATE;
    expect(take(d, "sza", ["s1", "s2"])).toBe("s2");

    const t = newDeck();
    take(t, "song", ["only"]);
    t.played = ROTATE * 3;
    expect(take(t, "song", ["only"])).toBeNull();
  });

  it("gives a comeback a song it hasn't played yet", () => {
    const d = newDeck();
    take(d, "sza", ["s1", "s2", "s3"]);
    d.played = MIN_DWELL;
    take(d, "drake", ["d1"]);
    d.played = MIN_DWELL;
    expect(take(d, "sza", ["s1", "s2", "s3"])).toBe("s2");
  });

  it("skips songs without a preview, and leaves one that failed at once", () => {
    const d = newDeck();
    const gone = new Set(["s1"]);
    const missing = (s: string) => gone.has(s);
    expect(take(d, "sza", ["s1", "s2"], missing)).toBe("s2");
    gone.add("s2");
    expect(take(d, "sza", ["s1", "s2", "s3"], missing)).toBe("s3");
  });
});

describe("songsAround", () => {
  it("puts that period's songs first, then the nearest periods', then the all-time list", () => {
    const it = { k: "x", songs: ["z", "b"], period_songs: [["a"], ["b"], [], ["c"]] };
    expect(songsAround(it, "artists", 1)).toEqual(["b", "a", "c", "z"].map(trackPreview));
    // Without per-period songs (an entity never at #1) it is the all-time list.
    expect(songsAround({ k: "y", songs: ["z"] }, "artists", 1)).toEqual([trackPreview("z")]);
  });
});

describe("songsOf", () => {
  it("plays the tracks played most, falling back to an album's popular song", () => {
    expect(songsOf({ songs: ["a", "b"] }, "artists")).toHaveLength(2);
    expect(songsOf({ songs: [], name: "Ctrl", artist: "SZA" }, "albums")[0]).toContain(
      "/api/preview/album",
    );
    expect(songsOf({ songs: [], name: "SZA", artist: "SZA" }, "artists")).toEqual([]);
  });
});

describe("upcomingSongs", () => {
  const sza = { k: "sza", songs: ["s1", "s2"] };
  const drake = { k: "drake", songs: ["d1", "d2"] };
  const url = (id: string) => trackPreview(id);
  const playing = (it: typeof sza) => {
    const d = newDeck();
    take(d, it.k, songsOf(it, "artists"));
    return d;
  };

  it("downloads the next #1's song first, then the current #1's next song", () => {
    const d = playing(sza);
    expect(upcomingSongs(d, sza, [sza, undefined, drake, sza], "artists", none)).toEqual([
      url("d1"),
      url("s2"),
    ]);
  });

  it("follows each entity's cursor and skips songs without a preview", () => {
    const d = playing(sza);
    d.cursor.set("drake", 1);
    expect(upcomingSongs(d, sza, [drake], "artists", none)[0]).toBe(url("d2"));
    const gone = (s: string) => s === url("d2");
    expect(upcomingSongs(d, sza, [drake], "artists", gone)[0]).toBe(url("d1"));
  });

  it("has nothing to fetch for a lone track that keeps the lead", () => {
    const solo = { k: "t", songs: ["t1"] };
    expect(upcomingSongs(playing(solo), solo, [solo, solo], "tracks", none)).toEqual([]);
  });
});

describe("planSoundtrack", () => {
  // 8 fps keeps every frame time exact in binary, so switches land on whole seconds.
  const fps = 8;
  const sza = { k: "sza", songs: ["s1", "s2"] };
  const drake = { k: "drake", songs: ["d1"] };
  const url = (id: string) => trackPreview(id);
  // The race moves one period every 10 s.
  const plan = (seconds: number, leader: (t: number) => AnyRow | undefined, missing = none) =>
    planSoundtrack(
      seconds * fps,
      fps,
      (f) => leader(f / fps),
      (f) => Math.floor(f / fps / 10),
      "artists",
      missing,
    ).map(({ src, start, end }) => [src, start, end]);

  it("plays what the user was listening to of the #1 at that point of the race", () => {
    const lead = {
      k: "lead",
      songs: ["alltime"],
      period_songs: [["jan1", "jan2"], ["feb1"], []],
    };
    expect(plan(30, () => lead)).toEqual([
      [url("jan1"), 0, ROTATE], // period 0
      [url("feb1"), ROTATE, 2 * ROTATE], // period 1
      // Nothing played in period 2: the nearest periods' songs not heard yet.
      [url("jan2"), 2 * ROTATE, 30],
    ]);
  });

  const weeknd = { k: "weeknd", songs: ["w1"] };

  it("plays the #1's songs back to back for the whole video", () => {
    expect(plan(10, (t) => (t < 6 ? sza : drake))).toEqual([
      [url("s1"), 0, 6],
      [url("d1"), 6, 10],
    ]);
    // A long reign rotates through its songs.
    expect(plan(30, () => sza)).toEqual([
      [url("s1"), 0, ROTATE],
      [url("s2"), ROTATE, 2 * ROTATE],
      [url("s1"), 2 * ROTATE, 30],
    ]);
  });

  it("waits out a quick change at the top and skips songs that didn't load", () => {
    // drake leads for one second only: too short to cut sza's song.
    expect(plan(10, (t) => (t >= 2 && t < 3 ? drake : sza))).toEqual([[url("s1"), 0, 10]]);
    expect(
      plan(
        4,
        () => sza,
        (s) => s === url("s1"),
      ),
    ).toEqual([[url("s2"), 0, 4]]);
  });

  it("starts a new #1's song the moment it takes the lead, not seconds later", () => {
    // drake's 2.5 s reign is skipped; the page would have started d1 and held it past 8.5 s.
    const leader = (t: number) => (t < 6 ? sza : t < 8.5 ? drake : weeknd);
    expect(plan(20, leader)).toEqual([
      [url("s1"), 0, 8.5],
      [url("w1"), 8.5, 20],
    ]);
  });

  it("gives the final #1 its song, and a short opening reign to the next #1", () => {
    expect(plan(20, (t) => (t < 17 ? sza : drake))).toEqual([
      [url("s1"), 0, ROTATE],
      [url("s2"), ROTATE, 17],
      [url("d1"), 17, 20],
    ]);
    expect(plan(10, (t) => (t < 2 ? drake : sza))).toEqual([[url("s1"), 0, 10]]);
  });

  it("starts the music with the video, before any row is drawn at #1", () => {
    const leader = (t: number) => (t < 0.5 ? undefined : sza) as typeof sza;
    expect(plan(10, leader)).toEqual([[url("s1"), 0, 10]]);
  });
});

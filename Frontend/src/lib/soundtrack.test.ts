import { describe, expect, it } from "vitest";

import { trackPreview } from "./preview";
import {
  MIN_DWELL,
  ROTATE,
  newDeck,
  nextSong,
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

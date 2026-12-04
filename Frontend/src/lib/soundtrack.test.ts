import { describe, expect, it } from "vitest";

import { MIN_DWELL, ROTATE, newDeck, nextSong, songsOf, type Deck } from "./soundtrack";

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

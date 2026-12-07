import { describe, expect, it } from "vitest";

import { timeline } from "./race-video";
import { PALETTE, lineColors, rankScene } from "./rank-scene";

describe("video timeline", () => {
  it("holds the start, plays every period once, then holds the final standings", () => {
    const { frames, progressAt } = timeline(11, 0.8, 0.5, 30);
    // At half speed: 1.6 s a period.
    expect(frames).toBe(Math.ceil((0.6 + 10 * 1.6 + 3) * 30));
    expect(progressAt(0)).toBe(0);
    expect(progressAt(17)).toBe(0); // still in the intro
    expect(progressAt(18 + 48)).toBeCloseTo(1); // 0.6 s intro + 1.6 s
    expect(progressAt(frames - 1)).toBe(10);
    let prev = -1;
    for (let f = 0; f < frames; f++) {
      expect(progressAt(f)).toBeGreaterThanOrEqual(prev);
      prev = progressAt(f);
    }
  });

  it("plays the race at the speed picked on the page, holding the ends as they are", () => {
    // 10 periods of 0.8 s: 4 s at 2×, 32 s at 0.25×, plus the 0.6 s intro and 3 s outro.
    expect(timeline(11, 0.8, 2, 30).frames).toBe(Math.ceil((0.6 + 4 + 3) * 30));
    expect(timeline(11, 0.8, 0.25, 30).frames).toBe(Math.ceil((0.6 + 32 + 3) * 30));
  });

  it("handles a single period", () => {
    const { frames, progressAt } = timeline(1, 0.8, 0.5, 30);
    expect(frames).toBeGreaterThan(0);
    expect(progressAt(frames - 1)).toBe(0);
  });
});

describe("rank scene", () => {
  const box = {
    VW: 1000,
    VH: 500,
    PAD: { l: 50, r: 200, t: 20, b: 40 },
    WINDOW: 10,
    compact: false,
  };
  const periods = Array.from(
    { length: 24 },
    (_, i) => `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-01`,
  );
  const items = Array.from({ length: 10 }, (_, k) => ({
    k: `i${k}`,
    name: `Item ${k}`,
    ranks: periods.map((_, i) => ((k + i) % 10) + 1),
  }));

  it("starts the tip at the left edge and ends it at the right edge", () => {
    expect(rankScene(box, periods, items, 8, 0).tipX).toBeCloseTo(box.PAD.l);
    expect(rankScene(box, periods, items, 8, 23).tipX).toBeCloseTo(box.VW - box.PAD.r);
  });

  it("never labels two tips closer than one rank apart", () => {
    for (let p = 0; p <= 23; p += 0.25) {
      const labelled = rankScene(box, periods, items, 8, p)
        .tips.filter((t) => t.label)
        .map((t) => t.r)
        .sort((a, b) => a - b);
      for (let i = 1; i < labelled.length; i++) {
        expect(labelled[i]! - labelled[i - 1]!).toBeGreaterThanOrEqual(0.85);
      }
    }
  });
});

describe("line colours", () => {
  it("never gives two lines on the chart at the same time the same colour", () => {
    const span = (from: number, to: number) =>
      Array.from({ length: 30 }, (_, i) => (i >= from && i <= to ? 1 : 11));
    // Ten lines fill the palette; the eleventh arrives after the tenth has left.
    const items = [
      ...Array.from({ length: 9 }, (_, k) => ({ k: `long${k}`, ranks: span(0, 29) })),
      { k: "brief", ranks: span(0, 4) },
      { k: "late", ranks: span(10, 29) },
    ];
    const colors = lineColors(items, 10);
    expect(new Set(colors.values()).size).toBe(PALETTE.length);
    expect(colors.get("late")).toBe(colors.get("brief"));
  });
});

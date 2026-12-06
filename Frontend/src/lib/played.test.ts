import { describe, expect, it } from "vitest";

import type { PlayedEntity, PlayedTaste } from "@/lib/api";
import {
  eraVerdict,
  genresVerdict,
  hoursVerdict,
  mainstreamVerdict,
  moved,
  nothingMoved,
  SAME,
  soundVerdict,
} from "@/lib/played";

const hours = (peak: number, share: number) =>
  Array.from({ length: 24 }, (_, hour) => (hour === peak ? share : (1 - share) / 23));

describe("taste verdicts", () => {
  it("names the feature that moved most, comparing tempo by its own scale", () => {
    const sound: PlayedTaste["sound"] = [
      { key: "energy", raw: 0.5, weighted: 0.53 }, // 3 points
      { key: "tempo", raw: 110, weighted: 120 }, // 10 BPM: further past its threshold
    ];
    expect(soundVerdict(sound)).toEqual({ same: false, line: "Tempo 110 BPM → 120 BPM" });
    expect(soundVerdict([{ key: "energy", raw: 0.5, weighted: 0.51 }])).toEqual({
      same: true,
      line: SAME,
    });
    expect(soundVerdict([{ key: "energy", raw: null, weighted: null }])).toBeNull();
  });

  it("calls small shifts the same and reports real ones", () => {
    expect(mainstreamVerdict({ raw: 70, weighted: 71 })?.same).toBe(true);
    expect(mainstreamVerdict({ raw: 70, weighted: 60 })?.line).toBe(
      "Popularity 70 → 60 out of 100",
    );
    expect(genresVerdict([{ name: "soul", raw: 0.1, weighted: 0.05 }])?.line).toBe(
      "soul -5 points when weighted",
    );
    const decades = [
      { decade: 1990, raw: 0.5, weighted: 0.8 },
      { decade: 2020, raw: 0.5, weighted: 0.2 },
    ];
    expect(eraVerdict({ year: { raw: 2008, weighted: 2000.2 }, decades })?.line).toBe(
      "Average release year 2008 → 2000",
    );
    expect(moved(decades)).toBeCloseTo(0.3);
  });

  it("tells a moved peak hour from a spread that moved", () => {
    const rows = (raw: number[], weighted: number[]) =>
      raw.map((r, hour) => ({ hour, raw: r, weighted: weighted[hour] ?? 0 }));
    expect(hoursVerdict(rows(hours(9, 0.3), hours(21, 0.3)))?.line).toBe("Peak hour 9 AM → 9 PM");
    expect(hoursVerdict(rows(hours(9, 0.3), hours(9, 0.31)))?.same).toBe(true);
    expect(hoursVerdict([])).toBeNull();
  });

  it("only finds nothing moved when the top 10 holds and every card agrees", () => {
    const e = (raw_rank: number, weighted_rank: number) =>
      ({ raw_rank, weighted_rank }) as PlayedEntity;
    const same = { same: true, line: SAME };
    expect(nothingMoved([e(1, 1), e(9, 11), e(10, 12)], [same, null])).toBe(true);
    expect(nothingMoved([e(8, 11), e(9, 12), e(10, 13)], [same])).toBe(false);
    expect(nothingMoved([e(1, 1)], [same, { same: false, line: "x" }])).toBe(false);
  });
});

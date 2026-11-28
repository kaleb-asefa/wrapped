import { describe, expect, it } from "vitest";

import { buildSeries, gridTicks, seriesValue, smoothDamp, standings } from "./race";

describe("monotone value curve", () => {
  it("passes through every period total and never decreases or overshoots", () => {
    const s = buildSeries([0, 0, 10, 10, 50, 51]);
    s.values.forEach((v, k) => expect(seriesValue(s, k)).toBeCloseTo(v));
    let prev = -Infinity;
    for (let p = 0; p <= 5; p += 0.01) {
      const v = seriesValue(s, p);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = v;
    }
    // flat periods stay flat (no dip/bulge between equal totals)
    for (let p = 2; p <= 3; p += 0.1) expect(seriesValue(s, p)).toBeCloseTo(10);
  });

  it("never reads before the first frame or past the last", () => {
    const s = buildSeries([5, 10]);
    expect(seriesValue(s, -0.001)).toBe(5);
    expect(seriesValue(s, Number.NaN)).toBe(5);
    expect(seriesValue(s, 9)).toBe(10);
  });
});

describe("spring", () => {
  it("reaches the target without overshooting", () => {
    let [x, v] = [10, 0];
    let min = x;
    for (let i = 0; i < 120; i++) {
      [x, v] = smoothDamp(x, 0, v, 0.3, 1 / 60);
      min = Math.min(min, x);
    }
    expect(x).toBeCloseTo(0, 3);
    expect(min).toBeGreaterThanOrEqual(0);
  });

  it("does not move on a zero time step", () => {
    expect(smoothDamp(4, 0, 0, 0.3, 0)).toEqual([4, 0]);
  });
});

describe("standings", () => {
  it("ranks by value, highest first", () => {
    const series = [
      [0, 10],
      [0, 30],
      [0, 20],
    ].map(buildSeries);
    expect(standings(series, 1).rank).toEqual([2, 0, 1]);
  });

  it("keeps the previous order for near-ties so close racers don't flicker", () => {
    const series = [[1000], [1001]].map(buildSeries);
    expect(standings(series, 0, [0, 1]).rank).toEqual([0, 1]);
    expect(standings(series, 0, [1, 0]).rank).toEqual([1, 0]);
  });
});

describe("grid ticks", () => {
  it("returns no ticks for an empty axis", () => {
    expect(gridTicks(0, 500)).toEqual([]);
    expect(gridTicks(100, 0)).toEqual([]);
  });

  it("keeps visible lines at least the minimum spacing apart", () => {
    const ticks = gridTicks(12_345, 600).filter((t) => t.opacity >= 0.99);
    expect(ticks.length).toBeGreaterThan(0);
    for (let i = 1; i < ticks.length; i++) {
      expect(((ticks[i]!.value - ticks[i - 1]!.value) / 12_345) * 600).toBeGreaterThanOrEqual(64);
    }
  });
});

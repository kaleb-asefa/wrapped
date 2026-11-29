import { describe, expect, it } from "vitest";

import { argmax, daysCovered, habits, records, trend } from "@/lib/overview";

const months = [
  { month: "2024-01", minutes: 600 },
  { month: "2024-02", minutes: 1200 },
  { month: "2024-03", minutes: 300 },
];

describe("argmax", () => {
  it("keeps the first row on ties", () => {
    const rows = [
      { k: "a", v: 2 },
      { k: "b", v: 2 },
    ];
    expect(argmax(rows, (r) => r.v)?.k).toBe("a");
    expect(argmax([], (r: { v: number }) => r.v)).toBeNull();
  });
});

describe("daysCovered", () => {
  it("counts a whole month", () => {
    expect(daysCovered("2024-02", null, null)).toBe(29);
  });

  it("clips the first and last month to the data", () => {
    expect(daysCovered("2022-12", "2022-12-27", "2025-12-30")).toBe(5);
    expect(daysCovered("2025-12", "2022-12-27", "2025-12-30")).toBe(30);
  });
});

describe("trend", () => {
  it("uses months when there are at least three", () => {
    const t = trend(months, []);
    expect(t.unit).toBe("month");
    expect(t.rows.map((r) => r.hours)).toEqual([10, 20, 5]);
  });

  it("falls back to days for short periods", () => {
    const t = trend(months.slice(0, 2), [{ date: "2024-02-01", minutes: 90 }]);
    expect(t).toEqual({ unit: "day", rows: [{ x: "2024-02-01", hours: 1.5 }] });
  });
});

describe("records", () => {
  it("marks the peak month, biggest day and streak by kind, stacking pins on one point", () => {
    const t = trend(months, []);
    const { markers, streakRange } = records(
      t,
      { date: "2024-02-10", minutes: 300, top_track: "Song" },
      { start: "2024-01-20", end: "2024-02-05", days: 17 },
    );
    expect(markers.map((m) => [m.kind, m.label, m.x, m.stack])).toEqual([
      ["peak", "Peak month", "2024-02", 0],
      ["day", "Biggest day", "2024-02", 1],
      ["streak", "Longest streak", "2024-01", 0],
    ]);
    expect(markers[1]?.detail).toContain("mostly “Song”");
    expect(streakRange).toEqual(["2024-01", "2024-02"]);
  });

  it("drops records outside the plotted range and one-day streaks", () => {
    const t = trend(months, []);
    const { markers, streakRange } = records(
      t,
      { date: "2023-05-01", minutes: 10 },
      {
        start: "2024-01-01",
        end: "2024-01-01",
        days: 1,
      },
    );
    expect(markers.map((m) => m.label)).toEqual(["Peak month"]);
    expect(streakRange).toBeNull();
  });
});

describe("habits", () => {
  it("writes one line per habit, linked to its chapter", () => {
    const lines = habits(
      [
        { hour: 9, minutes: 10 },
        { hour: 11, minutes: 50 },
      ],
      [
        { dow: 3, minutes: 80 },
        { dow: 7, minutes: 20 },
      ],
      0.43,
      0.54,
    );
    expect(lines.map((h) => [h.text, h.chapter])).toEqual([
      ["Peaks at 11 AM", "rhythm"],
      ["Wednesdays are your biggest day", "rhythm"],
      ["Skips 43% of tracks", "behavior"],
      ["Shuffles 54% of plays", "behavior"],
    ]);
  });

  it("leaves out habits with no data", () => {
    expect(habits([], [], null, null)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";

import { CONTEXT, GREEN, peakCells } from "@/components/viz";

const fills = (rows: Record<string, number>[]) =>
  peakCells(rows, "minutes").map((c) => (c.props as { fill: string }).fill);

describe("peakCells", () => {
  it("colours only the largest bar green", () => {
    expect(fills([{ minutes: 3 }, { minutes: 9 }, { minutes: 4 }])).toEqual([
      CONTEXT,
      GREEN,
      CONTEXT,
    ]);
  });

  it("breaks ties on the first bar", () => {
    expect(fills([{ minutes: 5 }, { minutes: 5 }])).toEqual([GREEN, CONTEXT]);
  });

  it("returns nothing for no data", () => {
    expect(fills([])).toEqual([]);
  });
});

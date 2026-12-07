import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BarRace, RankVelocity } from "@/components/animated";

// The exports only end when cancelled here: what they were asked to render is what matters.
const video = vi.hoisted(() => {
  const render = (_input: unknown, _onProgress: unknown, signal: AbortSignal) =>
    new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError"))),
    );
  return { barRaceVideo: vi.fn(render), rankRaceVideo: vi.fn(render) };
});
vi.mock("@/lib/race-video", () => video);
vi.mock("@/lib/session", () => ({ usePeriod: () => ({ label: "2024" }) }));
vi.mock("@/lib/soundtrack", () => ({
  useSoundtrack: () => ({ on: false, toggle: () => undefined }),
}));

// jsdom has no ResizeObserver; the charts only use it to track their width.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);

const periods = ["2024-01-01", "2024-02-01", "2024-03-01"];
const items = [
  { k: "a", name: "A", values: [1, 2, 3], ranks: [1, 1, 2] },
  { k: "b", name: "B", values: [0, 2, 4], ranks: [2, 2, 1] },
];

function speedButtons() {
  return screen.getAllByRole("button").filter((b) => /^[\d.]+×$/.test(b.textContent ?? ""));
}

describe("race speed", () => {
  const charts = [
    [
      "bar race",
      () => <BarRace periods={periods} items={items} kind="artists" granularity="month" />,
      video.barRaceVideo,
    ],
    [
      "rank race",
      () => (
        <RankVelocity
          periods={periods}
          items={items}
          coverage={[1, 1, 1]}
          periodTop={[null, null, null]}
          periodMinutes={[0, 0, 0]}
          granularity="month"
          kind="artists"
        />
      ),
      video.rankRaceVideo,
    ],
  ] as const;

  it.each(charts)("%s offers 0.25× to 2× and starts at 0.5×", (_, chart) => {
    render(chart());
    const buttons = speedButtons();
    expect(buttons.map((b) => b.textContent)).toEqual(["0.25×", "0.5×", "1×", "2×"]);
    expect(buttons.filter((b) => b.className.includes("bg-foreground"))).toEqual([buttons[1]]);
  });

  it.each(charts)("%s exports the video at the speed picked", async (_, chart, make) => {
    render(chart());
    fireEvent.click(screen.getByRole("button", { name: "Download video" }));
    expect(make).toHaveBeenLastCalledWith(
      expect.objectContaining({ speed: 0.5 }),
      expect.any(Function),
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel video" }));

    fireEvent.click(screen.getByRole("button", { name: "2×" }));
    fireEvent.click(await screen.findByRole("button", { name: "Download video" }));
    expect(make).toHaveBeenLastCalledWith(
      expect.objectContaining({ speed: 2 }),
      expect.any(Function),
      expect.any(AbortSignal),
    );
  });
});

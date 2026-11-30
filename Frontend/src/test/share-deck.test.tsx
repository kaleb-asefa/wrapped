import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ShareDeck } from "@/components/share-deck";
import type { DeckData } from "@/lib/deck/types";

const data: DeckData = {
  label: "All time",
  totals: { streams: 10, activeDays: 2, artists: 1, firstDay: null, lastDay: null },
  artists: [{ name: "SZA" }],
  tracks: [{ name: "Snooze", artist: "SZA" }],
  albums: [],
  genres: [],
  totalMinutes: 100,
  vibe: null,
  recaps: [],
};

vi.mock("@/lib/deck/data", () => ({
  loadDeckData: vi.fn(async () => data),
  attachCovers: vi.fn(async () => {}),
}));

const counter = () => screen.getByText(/^\d+ \/ \d+$/).textContent;

async function renderDeck() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ShareDeck period="all" label="All time" years={[]} />
    </QueryClientProvider>,
  );
  // Fonts and data load asynchronously; let them settle.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom has no canvas; the deck skips painting without a context.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ShareDeck story controls", () => {
  it("moves with the arrow keys and stops at either end", async () => {
    await renderDeck();
    expect(counter()).toBe("1 / 9");
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    expect(counter()).toBe("1 / 9");
    fireEvent.keyDown(document, { key: "ArrowRight" });
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(counter()).toBe("3 / 9");
    for (let i = 0; i < 12; i++) fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(counter()).toBe("9 / 9");
  });

  it("advances on its own and pauses with space", async () => {
    await renderDeck();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6600);
    });
    expect(counter()).toBe("2 / 9");
    fireEvent.keyDown(document.body, { key: " " });
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(counter()).toBe("2 / 9");
    fireEvent.keyDown(document.body, { key: " " });
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });

  it("goes back and forward when the sides of the card are tapped", async () => {
    await renderDeck();
    const [left, right] = Array.from(
      document.querySelectorAll<HTMLButtonElement>("button[aria-hidden]"),
    );
    fireEvent.click(right!);
    fireEvent.click(right!);
    expect(counter()).toBe("3 / 9");
    fireEvent.click(left!);
    expect(counter()).toBe("2 / 9");
  });
});

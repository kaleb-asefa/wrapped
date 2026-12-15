import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ShareDeck } from "@/components/share-deck";
import type { DeckData } from "@/lib/deck/types";

const data: DeckData = {
  label: "All time",
  subtitle: "ALL-TIME LISTENING",
  totals: { activeDays: 2, artists: 1 },
  artists: [{ name: "SZA" }],
  tracks: [{ name: "Snooze", artist: "SZA", trackId: "snooze" }],
  albums: [],
  genres: [],
  totalMinutes: 100,
  vibe: null,
  choice: null,
  opener: null,
  obsession: null,
  recaps: [],
};

vi.mock("@/lib/deck/data", () => ({
  loadDeckData: vi.fn(async () => data),
  attachCovers: vi.fn(async () => {}),
}));

// jsdom can't play audio: a player that remembers what it was asked to do.
const player = vi.hoisted(() => {
  const s = { current: null as string | null, result: "playing" };
  return {
    s,
    play: vi.fn(async (id: string) => {
      s.current = id;
      return s.result;
    }),
    pause: vi.fn(),
    stop: vi.fn(() => {
      s.current = null;
    }),
    loaded: () => s.current,
    stateOf: (id: string) => (s.current === id && s.result === "playing" ? "playing" : "idle"),
    trackPreview: (id: string) => `/api/preview/track?id=${id}`,
    prime: vi.fn(),
    usePreview: () => ({ state: "idle", toggle: () => {} }),
  };
});
vi.mock("@/lib/preview", () => player);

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
  player.s.current = null;
  player.s.result = "playing";
  player.play.mockClear();
  player.pause.mockClear();
  player.prime.mockClear();
  localStorage.clear();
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
    expect(counter()).toBe("1 / 10");
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    expect(counter()).toBe("1 / 10");
    fireEvent.keyDown(document, { key: "ArrowRight" });
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(counter()).toBe("3 / 10");
    for (let i = 0; i < 12; i++) fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(counter()).toBe("10 / 10");
  });

  it("advances on its own and pauses with space", async () => {
    await renderDeck();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6600);
    });
    expect(counter()).toBe("2 / 10");
    fireEvent.keyDown(document.body, { key: " " });
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(counter()).toBe("2 / 10");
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
    expect(counter()).toBe("3 / 10");
    fireEvent.click(left!);
    expect(counter()).toBe("2 / 10");
  });
});

describe("ShareDeck song", () => {
  const flush = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  const forward = async (n: number) => {
    for (let i = 0; i < n; i++) fireEvent.keyDown(document, { key: "ArrowRight" });
    await flush();
  };

  it("starts the top song on its card and keeps it going on the next ones", async () => {
    await renderDeck();
    await forward(3); // card 4: Top artists
    expect(player.play).not.toHaveBeenCalled();

    await forward(1); // card 5: Top song
    expect(player.play).toHaveBeenCalledExactlyOnceWith("/api/preview/track?id=snooze");

    // No albums here, so the album cards keep the top song instead of restarting anything.
    await forward(4); // card 9: Top genre
    expect(player.play).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document.body, { key: " " });
    expect(player.pause).toHaveBeenCalled();
  });

  it("asks for a tap when the browser blocks autoplay, and plays from that tap", async () => {
    player.s.result = "blocked";
    await renderDeck();
    await forward(5);
    expect(screen.getByText("Tap for sound")).toBeInTheDocument();

    player.s.result = "playing";
    fireEvent.click(screen.getByRole("button", { name: "Sound on" }));
    await flush();
    expect(screen.queryByText("Tap for sound")).not.toBeInTheDocument();
    expect(player.play).toHaveBeenCalledTimes(2);
  });

  it("remembers when the sound is turned off", async () => {
    await renderDeck();
    await forward(5);
    fireEvent.click(screen.getByRole("button", { name: "Mute" }));
    expect(player.pause).toHaveBeenCalled();
    expect(localStorage.getItem("rewind_story_sound")).toBe("off");
  });

  it("starts loading the deck's songs as soon as it opens, long before their card", async () => {
    await renderDeck();
    expect(counter()).toBe("1 / 10");
    // Every song card shares the top song here: it is loaded once.
    expect(player.prime).toHaveBeenCalledExactlyOnceWith("/api/preview/track?id=snooze");
  });

  it("loads nothing ahead while muted", async () => {
    localStorage.setItem("rewind_story_sound", "off");
    await renderDeck();
    expect(player.prime).not.toHaveBeenCalled();
  });
});

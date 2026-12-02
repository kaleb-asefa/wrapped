import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ForgottenFavourites } from "@/components/chapters-b";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

const track = (name: string, track_id: string | null) => ({
  k: name,
  id: name,
  name,
  artist: "Artist",
  track_id,
  plays: 12,
  last_played: "2025-01-10",
  quiet_days: 140,
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("ForgottenFavourites", () => {
  it("copies a Spotify link for every song that has a track id", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(
      <ForgottenFavourites
        d={{
          tracks: [track("One", "abc"), track("Two", null), track("Three", "def")],
          track_record: { list_rate: 0.54, any_rate: 0.3, cutoffs: 30 },
          total: 37,
          quiet_days: 90,
        }}
      />,
    );
    // only the title and the songs: no count, caption or track-record line
    expect(screen.queryByText(/37 songs/)).toBeNull();
    expect(screen.queryByText(/top 3 shown/)).toBeNull();
    expect(screen.queryByText(/got played again/)).toBeNull();
    expect(screen.getByText("Three")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByText("Copy Spotify links")));
    expect(writeText).toHaveBeenCalledWith(
      "https://open.spotify.com/track/abc\nhttps://open.spotify.com/track/def",
    );
    expect(screen.getByText("Copied")).toBeTruthy();
  });

  it("says so plainly when nothing has gone quiet", () => {
    render(
      <ForgottenFavourites d={{ tracks: [], total: 0, track_record: null, quiet_days: 90 }} />,
    );
    expect(screen.getByText(/was heard in the last 90 days/)).toBeTruthy();
    expect(screen.queryByText("Copy Spotify links")).toBeNull();
    expect(screen.queryByText(/got played again/)).toBeNull();
  });
});

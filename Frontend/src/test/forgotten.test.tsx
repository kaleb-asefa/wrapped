import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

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

describe("ForgottenFavourites", () => {
  it("lists the songs with no count, caption or copy button", () => {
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
    expect(screen.getByText("Three")).toBeTruthy();
    expect(screen.queryByText(/37 songs/)).toBeNull();
    expect(screen.queryByText(/top 3 shown/)).toBeNull();
    expect(screen.queryByText(/got played again/)).toBeNull();
    expect(screen.queryByText("Copy Spotify links")).toBeNull();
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

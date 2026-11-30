import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { TempoTip } from "@/components/chapters-b";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

describe("TempoTip", () => {
  it("shows the BPM range, listening time and the bar's top two tracks", () => {
    render(
      <TempoTip
        row={{
          bpm: 120,
          minutes: 95,
          top: [
            { name: "Lost Me", artist: "GIVĒON" },
            { name: "Snooze", artist: "SZA" },
          ],
        }}
      />,
    );
    expect(screen.getByText("120–129 BPM")).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Lost Me · GIVĒON",
      "Snooze · SZA",
    ]);
  });

  it("leaves the list out when a bar has no tracks", () => {
    render(<TempoTip row={{ bpm: 60, minutes: 3, top: [] }} />);
    expect(screen.queryByRole("list")).toBeNull();
  });
});

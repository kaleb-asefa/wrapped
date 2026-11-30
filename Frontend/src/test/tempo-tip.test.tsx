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
            { name: "Lost Me", artist: "GIVĒON", image: "/api/img/track?id=a" },
            { name: "Snooze", artist: "SZA", image: "/api/img/track?id=b" },
          ],
        }}
      />,
    );
    expect(screen.getByText("120–129 BPM")).toBeTruthy();
    const [first, second, ...rest] = screen.getAllByRole("listitem");
    expect(rest).toHaveLength(0);
    expect(first).toHaveTextContent(/Lost Me.*GIVĒON/);
    expect(second).toHaveTextContent(/Snooze.*SZA/);
    expect(first?.querySelector("img")?.getAttribute("src")).toContain("id=a");
    expect(second?.querySelector("img")?.getAttribute("src")).toContain("id=b");
  });

  it("leaves the list out when a bar has no tracks", () => {
    render(<TempoTip row={{ bpm: 60, minutes: 3, top: [] }} />);
    expect(screen.queryByRole("list")).toBeNull();
  });
});

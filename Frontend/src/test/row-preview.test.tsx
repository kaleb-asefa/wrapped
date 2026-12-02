import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { EntityRow } from "@/components/kit";
import type { PreviewState } from "@/lib/preview";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

const preview = vi.hoisted(() => ({
  state: "idle" as PreviewState,
  toggle: vi.fn(),
  asked: [] as (string | null | undefined)[],
}));
vi.mock("@/lib/preview", () => ({
  usePreview: (id: string | null | undefined) => {
    preview.asked.push(id);
    return { state: preview.state, toggle: preview.toggle };
  },
}));

const row = { id: "snooze", name: "Snooze", artist: "SZA", minutes: 90, streams: 30 };

beforeEach(() => {
  preview.state = "idle";
  preview.toggle.mockClear();
  preview.asked = [];
});

describe("EntityRow preview button", () => {
  it("plays a track's preview from its cover", () => {
    render(<EntityRow kind="tracks" item={{ ...row, track_id: "abc" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Play a preview of Snooze" }));
    expect(preview.toggle).toHaveBeenCalledOnce();
    expect(preview.asked).toContain("abc");
  });

  it("shows pause while the song plays", () => {
    preview.state = "playing";
    render(<EntityRow kind="tracks" item={{ ...row, track_id: "abc" }} />);
    expect(screen.getByRole("button", { name: "Pause Snooze" })).toBeInTheDocument();
  });

  it("has no button without a preview, a track id, or for other kinds", () => {
    preview.state = "missing";
    const { unmount } = render(<EntityRow kind="tracks" item={{ ...row, track_id: "abc" }} />);
    expect(screen.queryByRole("button")).toBeNull();
    unmount();

    preview.state = "idle";
    render(<EntityRow kind="tracks" item={{ ...row, track_id: null }} />);
    render(<EntityRow kind="artists" item={{ ...row, name: "SZA", track_id: "abc" }} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

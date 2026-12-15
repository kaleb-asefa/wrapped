import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Route } from "@/routes/index";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function renderLanding(loaded: boolean) {
  vi.stubGlobal("IntersectionObserver", NoopObserver);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const body =
        new URL(url, "http://x").pathname === "/api/session"
          ? { loaded, enrichment: { state: "done" } }
          : null;
      return new Response(JSON.stringify(body));
    }),
  );
  const Landing = (Route as unknown as { options: { component: ComponentType } }).options.component;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Landing />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Landing page", () => {
  it("keeps section anchors out of the navbar", () => {
    renderLanding(false);
    expect(screen.queryByText("What you get")).toBeNull();
    expect(screen.queryByText("How it works")).toBeNull();
  });

  it("keeps the hero to one line, the button and the privacy note", () => {
    renderLanding(false);
    expect(
      screen.getByText("Charts, moods, habits and your own Wrapped from your Spotify history."),
    ).toBeInTheDocument();
    expect(screen.getByText(/Rewind my history/)).toBeInTheDocument();
    // The corner mark frames the shorter block, so the hero doesn't look cropped.
    expect(screen.queryByText("A life in songs")).toBeNull();
    expect(screen.getByText("Every stream since day one")).toBeInTheDocument();
    expect(screen.queryByText(/Some songs take you/)).toBeNull();
    expect(screen.queryByText("How to get your data")).toBeNull();
  });

  it("shows real Wrapped cards instead of a feature grid, then the steps to get your data", () => {
    renderLanding(false);
    expect(screen.getByText("Your own Wrapped")).toBeInTheDocument();
    for (const card of ["top artist", "top albums", "top song"]) {
      expect(screen.getByAltText(`Wrapped card: ${card}`)).toBeInTheDocument();
    }
    expect(screen.queryByText("Far beyond a top-5 list")).toBeNull();
    expect(screen.queryByText("Your Wrapped, minus the shuffle")).toBeNull();
    expect(screen.getByText("Get your full history")).toBeInTheDocument();
  });

  it("offers a calendar reminder and the Telegram channel while the export is on its way", () => {
    renderLanding(false);
    expect(screen.getByText("It usually takes 2–4 days.")).toBeInTheDocument();
    const href = (name: string) => screen.getByRole("link", { name }).getAttribute("href");
    expect(href("Google Calendar")).toContain("https://calendar.google.com/");
    expect(href("Updates on Telegram")).toBe("https://t.me/data_science_ethiopia");

    URL.createObjectURL = vi.fn(() => "blob:x");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Apple / Outlook" }));
    expect(click).toHaveBeenCalledOnce();
  });

  // Visitors upload to the owner's deployment, so "your own server" would be untrue for them.
  it("says the history stays on this server", () => {
    renderLanding(false);
    expect(screen.getByText(/stays on this server/)).toBeInTheDocument();
    expect(screen.queryByText(/your own server/)).toBeNull();
  });
});

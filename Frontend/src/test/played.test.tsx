import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlayedData, PlayedEntity } from "@/lib/api";
import { Route } from "@/routes/played";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <>{children}</>,
  PageTitle: ({ title, action }: { title: string; action?: ReactNode }) => (
    <div>
      {title}
      {action}
    </div>
  ),
}));
vi.mock("@/lib/session", () => ({ usePeriod: () => ({ period: "2024", label: "2024" }) }));
// jsdom has no layout, so recharts would only warn about a 0×0 chart.
vi.mock("recharts", async (orig) => ({
  ...(await orig<typeof import("recharts")>()),
  ResponsiveContainer: () => null,
}));

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const e = (name: string, raw_rank: number, weighted_rank: number, picked = 5, plays = 20) =>
  ({
    k: name,
    id: name,
    name,
    artist: "SZA",
    track_id: null,
    image: null,
    raw_minutes: 100,
    weighted_minutes: 50,
    plays,
    picked,
    raw_rank,
    weighted_rank,
  }) satisfies PlayedEntity;

const starts = { plays: 100, picked: 0.125, in_order: 0.2, shuffled: 0.25, skipped: 0.425 };

function renderPlayed(data: PlayedData) {
  vi.stubGlobal("IntersectionObserver", NoopObserver);
  vi.stubGlobal("ResizeObserver", NoopObserver);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(data))),
  );
  const Played = (Route as unknown as { options: { component: ComponentType } }).options.component;
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Played />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Played page", () => {
  it("sets the most played next to the most chosen and draws both rankings", async () => {
    const served = e("Open Arms", 1, 12, 32, 124);
    const chosen = e("Nobody Gets Me", 2, 1, 56, 152);
    renderPlayed({
      kind: "tracks",
      favourite: { most_played: served, chosen },
      slope: [chosen, served],
      shuffle_carried: [served],
      go_tos: [],
      starts: { ...starts, monthly: [{ ...starts, month: "2024-01" }] },
    });
    expect(await screen.findByText("Most played")).toBeInTheDocument();
    expect(screen.getByText("Most chosen")).toBeInTheDocument();
    expect(screen.getByText("56 of 152 picked by you")).toBeInTheDocument();
    // Each song sits in both columns with its own rank; Open Arms fell outside the top 10.
    expect(screen.getAllByTitle(/^Open Arms: #1 raw, #12 weighted/)).toHaveLength(2);
    expect(screen.getByText("Carried by shuffle")).toBeInTheDocument();
    expect(screen.queryByText("Your real go-tos")).toBeNull(); // empty list: no card
    expect(screen.getByText("1 in 8")).toBeInTheDocument();
  });

  it("says so in one line when the most played is also the most chosen", async () => {
    const both = e("Nobody Gets Me", 1, 1, 56, 152);
    renderPlayed({
      kind: "tracks",
      favourite: { most_played: both, chosen: null },
      slope: [both],
      shuffle_carried: [],
      go_tos: [both],
      starts: null,
    });
    const label = await screen.findByText("Most played and most chosen");
    expect(within(label.parentElement!).getByText("Nobody Gets Me")).toBeInTheDocument();
    expect(screen.queryByText("Most chosen")).toBeNull();
    expect(screen.queryByText("How your songs start")).toBeNull();
  });

  it("is honest about an empty period", async () => {
    renderPlayed({
      kind: "tracks",
      favourite: null,
      slope: [],
      shuffle_carried: [],
      go_tos: [],
      starts: null,
    });
    expect(await screen.findByText("Nothing played in this period.")).toBeInTheDocument();
  });
});

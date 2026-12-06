import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlayedData, PlayedEntity, PlayedTaste } from "@/lib/api";
import { CLOSING_LINE } from "@/lib/played";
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

const flat = (v: number) => ({ raw: v, weighted: v });
/** Song details that read the same raw and weighted. */
const sameTaste: PlayedTaste = {
  sound: [
    { key: "energy", ...flat(0.53) },
    { key: "valence", ...flat(0.41) },
    { key: "danceability", ...flat(0.62) },
    { key: "acousticness", ...flat(0.33) },
    { key: "tempo", ...flat(117) },
  ],
  mainstream: flat(70),
  era: {
    year: flat(2018),
    decades: [
      { decade: 2010, ...flat(0.6) },
      { decade: 2020, ...flat(0.4) },
    ],
  },
  genres: [{ name: "r&b", ...flat(0.14) }],
  hours: Array.from({ length: 24 }, (_, hour) => ({ hour, ...flat(1 / 24) })),
};

function renderPlayed(data: PlayedData, taste: PlayedTaste = sameTaste) {
  vi.stubGlobal("IntersectionObserver", NoopObserver);
  vi.stubGlobal("ResizeObserver", NoopObserver);
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string) =>
        new Response(JSON.stringify(url.includes("/api/played/taste") ? taste : data)),
    ),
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
    });
    expect(await screen.findByText("Most played")).toBeInTheDocument();
    expect(screen.getByText("Most chosen")).toBeInTheDocument();
    expect(screen.getByText("56 of 152 picked by you")).toBeInTheDocument();
    // Each song sits in both columns with its own rank; Open Arms fell outside the top 10.
    expect(screen.getAllByTitle(/^Open Arms: #1 raw, #12 weighted/)).toHaveLength(2);
    expect(screen.getByText("Carried by shuffle")).toBeInTheDocument();
    expect(screen.queryByText("Your real go-tos")).toBeNull(); // empty list: no card
  });

  it("says so in one line when the most played is also the most chosen", async () => {
    const both = e("Nobody Gets Me", 1, 1, 56, 152);
    renderPlayed({
      kind: "tracks",
      favourite: { most_played: both, chosen: null },
      slope: [both],
      shuffle_carried: [],
      go_tos: [both],
    });
    const label = await screen.findByText("Most played and most chosen");
    expect(within(label.parentElement!).getByText("Nobody Gets Me")).toBeInTheDocument();
    expect(screen.queryByText("Most chosen")).toBeNull();
  });

  it("is honest about an empty period", async () => {
    renderPlayed({
      kind: "tracks",
      favourite: null,
      slope: [],
      shuffle_carried: [],
      go_tos: [],
    });
    expect(await screen.findByText("Nothing played in this period.")).toBeInTheDocument();
  });

  it("shows every taste card both ways, and says when one doesn't move", async () => {
    const song = e("Nobody Gets Me", 1, 1, 56, 152);
    renderPlayed(
      { kind: "tracks", favourite: null, slope: [song], shuffle_carried: [], go_tos: [] },
      { ...sameTaste, genres: [{ name: "r&b", raw: 0.14, weighted: 0.2 }] },
    );
    expect(await screen.findByText("Your taste, both ways")).toBeInTheDocument();
    for (const title of ["Genres", "Sound", "Era", "Mainstream", "When"])
      expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText("r&b +6 points when weighted")).toBeInTheDocument();
    expect(screen.getAllByText("Same either way.")).toHaveLength(4);
    // Genres moved, so the page doesn't end on "nothing changed".
    expect(screen.queryByText(CLOSING_LINE)).toBeNull();
  });

  it("ends on the closing line only when nothing really moved", async () => {
    const song = e("Nobody Gets Me", 1, 1, 56, 152);
    renderPlayed({
      kind: "tracks",
      favourite: null,
      slope: [song],
      shuffle_carried: [],
      go_tos: [],
    });
    expect(await screen.findByText(CLOSING_LINE)).toBeInTheDocument();
  });

  it("says which details are still loading instead of showing numbers", async () => {
    const song = e("Nobody Gets Me", 1, 1, 56, 152);
    const none = { raw: null, weighted: null };
    renderPlayed(
      { kind: "tracks", favourite: null, slope: [song], shuffle_carried: [], go_tos: [] },
      {
        sound: sameTaste.sound.map((f) => ({ ...f, ...none })),
        mainstream: none,
        era: { year: none, decades: [] },
        genres: [],
        hours: sameTaste.hours,
      },
    );
    expect(await screen.findByText("Genres are still loading.")).toBeInTheDocument();
    expect(screen.getByText("Audio features are still loading.")).toBeInTheDocument();
    expect(screen.getByText("Release dates are still loading.")).toBeInTheDocument();
    expect(screen.getByText("Popularity data is still loading.")).toBeInTheDocument();
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Route } from "@/routes/charts";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options, useSearch: () => ({ tab: "tracks" }) }),
  useNavigate: () => vi.fn(),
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

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const row = (name: string, rank: number, raw_rank: number) => ({
  id: name,
  name,
  artist: "SZA",
  rank,
  raw_rank,
  minutes: 100,
  streams: 30,
  raw_streams: 40,
  picked: 12,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Charts raw / weighted toggle", () => {
  it("asks for the weighted ranking and shows how far each song moved", async () => {
    vi.stubGlobal("IntersectionObserver", NoopObserver);
    const fetchMock = vi.fn(async (url: string) => {
      const weighted = new URL(url, "http://x").searchParams.get("mode") === "weighted";
      const items = weighted
        ? [row("Nobody Gets Me", 1, 2), row("Open Arms", 2, 1)]
        : [row("Open Arms", 1, 1), row("Nobody Gets Me", 2, 2)];
      return new Response(JSON.stringify({ items, total: 2 }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const Charts = (Route as unknown as { options: { component: ComponentType } }).options
      .component;
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <Charts />
      </QueryClientProvider>,
    );
    await screen.findByText("Open Arms");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("mode=raw");
    expect(screen.queryByText(/picked/)).toBeNull();

    await act(async () => fireEvent.click(screen.getByText("Weighted")));
    await screen.findAllByText("picked 12 of 40");
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("mode=weighted"))).toBe(true);
    expect(screen.getAllByTitle(/with every play counted/).length).toBe(2);
  });
});

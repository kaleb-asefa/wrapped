import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FansPage, TopFansPanel } from "@/components/fans";
import type { FanBoard, FanMe } from "@/lib/fans";
import { standing } from "@/lib/fans";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

/** Answers API calls by path; a function value gets the request init (for PUT bodies). */
function stubApi(routes: Record<string, unknown | ((init?: RequestInit) => [number, unknown])>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url, "http://x").pathname;
    const route = routes[path];
    const [status, body] = typeof route === "function" ? route(init) : [200, route];
    return new Response(JSON.stringify(body), { status });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const joined: FanMe = { joined: true, nickname: "kala" };
const top = Array.from({ length: 10 }, (_, i) => ({
  rank: i + 1,
  nickname: `fan${i + 1}`,
  hours: 50 - i,
  you: false,
}));

afterEach(() => vi.unstubAllGlobals());

describe("TopFansPanel", () => {
  it("adds your own row under the top 10 when you rank lower", async () => {
    const board: FanBoard = {
      artist: "H.E.R.",
      total: 25,
      top,
      you: { rank: 14, hours: 12, top_share: 14 / 25 },
    };
    stubApi({ "/api/fans/me": joined, "/api/fans/artist": board });
    renderWithQuery(<TopFansPanel artist="H.E.R." />);
    expect(await screen.findByText("kala (you)")).toBeTruthy();
    expect(screen.getByText("14")).toBeTruthy();
    expect(screen.getByText("Top 56% · #14 of 25")).toBeTruthy();
    expect(screen.queryByText("Join the fan rankings")).toBeNull();
  });

  it("invites you to join when you haven't", async () => {
    stubApi({
      "/api/fans/me": { joined: false, nickname: null },
      "/api/fans/artist": { artist: "H.E.R.", total: 0, top: [], you: null },
    });
    renderWithQuery(<TopFansPanel artist="H.E.R." />);
    expect(
      await screen.findByText("Nobody in the fan rankings has played H.E.R. yet."),
    ).toBeTruthy();
    expect(screen.getByText("Join the fan rankings")).toBeTruthy();
  });
});

describe("FansPage", () => {
  it("shows why a nickname was refused", async () => {
    const fetchMock = stubApi({
      "/api/fans/me": (init?: RequestInit): [number, unknown] =>
        init?.method === "PUT"
          ? [409, { detail: "That nickname is taken" }]
          : [200, { joined: false, nickname: null }],
    });
    renderWithQuery(<FansPage />);
    fireEvent.change(await screen.findByLabelText("Nickname"), { target: { value: "beta" } });
    fireEvent.click(screen.getByText("Join"));
    expect((await screen.findByRole("alert")).textContent).toBe("That nickname is taken");
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(put?.[1]?.body).toBe(JSON.stringify({ nickname: "beta" }));
  });
});

describe("FansPage when joined", () => {
  it("lists shared boards and only counts the ones where you're alone", async () => {
    stubApi({
      "/api/fans/me": joined,
      "/api/fans/ranks": {
        ranks: [{ artist: "SZA", rank: 2, total: 4, hours: 99.7, top_share: null, image: null }],
        solo: 3,
      },
    });
    renderWithQuery(<FansPage />);
    expect(await screen.findByText("#2 of 4")).toBeTruthy();
    expect(screen.getByText("+ 3 artists where you're the only fan so far.")).toBeTruthy();
    expect(screen.getByText("kala")).toBeTruthy();
  });
});

describe("standing", () => {
  it("only shows a share once a board has 20 fans", () => {
    expect(standing(3, 12, null)).toBe("#3 of 12");
    expect(standing(1, 400, 1 / 400)).toBe("Top 1% · #1 of 400");
  });
});

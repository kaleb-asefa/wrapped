import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FansPage, TopFansPanel } from "@/components/fans";
import type { FanBoard, FanMe, FanRow } from "@/lib/fans";
import { standing } from "@/lib/fans";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

type Route = unknown | ((init?: RequestInit, url?: URL) => [number, unknown]);

/** Answers API calls by path; a function value gets the request (for PUT bodies, params). */
function stubApi(routes: Record<string, Route>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url, "http://x");
    const route = routes[u.pathname];
    const [status, body] = typeof route === "function" ? route(init, u) : [200, route];
    return new Response(JSON.stringify(body ?? null), { status });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderWithQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const joined: FanMe = { joined: true, nickname: "kala", avatar: null };
const notJoined: FanMe = { joined: false, nickname: null, avatar: null };
const fan = (rank: number, extra: Partial<FanRow> = {}): FanRow => ({
  rank,
  nickname: `fan${rank}`,
  hours: 50 - rank,
  you: false,
  avatar: null,
  ...extra,
});
const top = Array.from({ length: 10 }, (_, i) => fan(i + 1));
const board = (artist: string, rows: FanRow[], you: FanBoard["you"] = null): FanBoard => ({
  artist,
  total: rows.length,
  top: rows,
  you,
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("TopFansPanel", () => {
  it("adds your own row under the top 10 when you rank lower", async () => {
    stubApi({
      "/api/fans/me": joined,
      "/api/fans/artist": {
        ...board("H.E.R.", top),
        total: 25,
        you: { rank: 14, hours: 12, top_share: 14 / 25, avatar: null },
      },
    });
    renderWithQuery(<TopFansPanel artist="H.E.R." />);
    expect(await screen.findByText("kala (you)")).toBeTruthy();
    expect(screen.getByText("14")).toBeTruthy();
    expect(screen.getByText("Top 56% · #14 of 25")).toBeTruthy();
    expect(screen.queryByText("Join the fan rankings")).toBeNull();
  });

  it("invites you to join when you haven't", async () => {
    stubApi({ "/api/fans/me": notJoined, "/api/fans/artist": board("H.E.R.", []) });
    renderWithQuery(<TopFansPanel artist="H.E.R." />);
    expect(
      await screen.findByText("Nobody in the fan rankings has played H.E.R. yet."),
    ).toBeTruthy();
    expect(screen.getByText("Join the fan rankings")).toBeTruthy();
  });

  it("shows fans' pictures", async () => {
    stubApi({
      "/api/fans/me": notJoined,
      "/api/fans/artist": board("H.E.R.", [
        fan(1, { avatar: "/api/fans/avatar?nick=fan1&v=1" }),
        fan(2),
      ]),
    });
    const { container } = renderWithQuery(<TopFansPanel artist="H.E.R." />);
    await screen.findByText("fan1");
    const srcs = [...container.querySelectorAll("img")].map((i) => i.getAttribute("src"));
    expect(srcs).toEqual(["/api/fans/avatar?nick=fan1&v=1"]); // fan2 gets an initial instead
  });
});

describe("FansPage", () => {
  it("shows why a nickname was refused", async () => {
    const fetchMock = stubApi({
      "/api/fans/me": (init?: RequestInit): [number, unknown] =>
        init?.method === "PUT" ? [409, { detail: "That nickname is taken" }] : [200, notJoined],
      "/api/fans/ranks": { ranks: [], solo: 0 },
      "/api/top/artists": { items: [] },
    });
    renderWithQuery(<FansPage />);
    fireEvent.change(await screen.findByLabelText("Nickname"), { target: { value: "beta" } });
    fireEvent.click(screen.getByText("Join"));
    expect((await screen.findByRole("alert")).textContent).toBe("That nickname is taken");
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(put?.[1]?.body).toBe(JSON.stringify({ nickname: "beta" }));
  });

  it("lets you browse your top artists' leaderboards before joining", async () => {
    stubApi({
      "/api/fans/me": notJoined,
      "/api/fans/ranks": { ranks: [], solo: 0 },
      "/api/top/artists": { items: [{ name: "SZA" }, { name: "Drake" }] },
      "/api/fans/artist": (_init?: RequestInit, url?: URL): [number, unknown] => [
        200,
        board(url!.searchParams.get("name")!, [fan(1)]),
      ],
    });
    renderWithQuery(<FansPage />);
    expect(await screen.findByText("1 fan of SZA · all-time hours")).toBeTruthy();
    expect(screen.getByLabelText("Nickname")).toBeTruthy();
  });
});

describe("FansPage when joined", () => {
  const ranks = {
    ranks: [
      { artist: "Rihanna", rank: 1, total: 2, hours: 26, top_share: null, image: null },
      { artist: "SZA", rank: 2, total: 4, hours: 99.7, top_share: null, image: null },
    ],
    solo: 3,
  };

  it("among equally crowded boards, opens on the artist you play most", async () => {
    // Regression: ties used to fall to the best rank, then the name, which opened on a
    // 1-hour artist called "$hyfromdatre" instead of SZA.
    stubApi({
      "/api/fans/me": joined,
      "/api/fans/ranks": {
        ranks: [
          { artist: "$hyfromdatre", rank: 1, total: 11, hours: 1, top_share: null, image: null },
          { artist: "SZA", rank: 2, total: 11, hours: 100, top_share: null, image: null },
        ],
        solo: 0,
      },
      "/api/top/artists": { items: [] },
      "/api/fans/artist": (_init?: RequestInit, url?: URL): [number, unknown] => [
        200,
        board(url!.searchParams.get("name")!, [fan(1), fan(2)]),
      ],
    });
    renderWithQuery(<FansPage />);
    expect(await screen.findByText("2 fans of SZA · all-time hours")).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>("Artist").value).toBe("SZA");
  });

  it("opens on the most contested board, with the top 3 on a podium", async () => {
    const sza = [fan(1), fan(2, { nickname: "kala", you: true }), fan(3), fan(4)];
    stubApi({
      "/api/fans/me": joined,
      "/api/fans/ranks": ranks,
      "/api/top/artists": { items: [] },
      "/api/fans/artist": (_init?: RequestInit, url?: URL): [number, unknown] => [
        200,
        url!.searchParams.get("name") === "SZA"
          ? board("SZA", sza, { rank: 2, hours: 48, top_share: null, avatar: null })
          : board("Rihanna", [fan(1, { nickname: "kala", you: true }), fan(2)]),
      ],
    });
    renderWithQuery(<FansPage />);
    expect(await screen.findByText("4 fans of SZA · all-time hours")).toBeTruthy();
    const picker = screen.getByLabelText<HTMLSelectElement>("Artist");
    expect(picker.value).toBe("SZA");
    expect([...picker.options].map((o) => o.value)).toEqual(["SZA", "Rihanna"]);
    // the podium reads #2 | #1 | #3, then #4 continues as a row
    const leaderboard = document.getElementById("leaderboard")!;
    const names = within(leaderboard)
      .getAllByText(/^fan\d|^kala/)
      .map((n) => n.textContent);
    expect(names.slice(0, 3)).toEqual(["kala (you)", "fan1", "fan3"]);
    expect(names[3]).toBe("fan4");

    // the ranks list picks a board
    fireEvent.click(screen.getByText("#1 of 2"));
    expect(await screen.findByText("2 fans of Rihanna · all-time hours")).toBeTruthy();
    expect(screen.getByText("+ 3 artists where you're the only fan so far.")).toBeTruthy();
  });

  it("shows why a picture was refused", async () => {
    // jsdom has no canvas: stand in for the browser's image decoding and encoding
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 400, height: 300, close: () => {} })),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: () => {},
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) =>
      cb(new Blob(["x"], { type: "image/webp" })),
    );
    const fetchMock = stubApi({
      "/api/fans/me": joined,
      "/api/fans/ranks": { ranks: [], solo: 0 },
      "/api/top/artists": { items: [] },
      "/api/fans/me/avatar": (): [number, unknown] => [
        400,
        { detail: "Use a PNG, JPEG or WebP picture" },
      ],
    });
    renderWithQuery(<FansPage />);
    fireEvent.change(await screen.findByLabelText("Profile picture"), {
      target: { files: [new File(["x"], "me.heic", { type: "image/heic" })] },
    });
    expect((await screen.findByRole("alert")).textContent).toBe("Use a PNG, JPEG or WebP picture");
    const put = fetchMock.mock.calls.find(([u]) => String(u).includes("/api/fans/me/avatar"));
    expect(put?.[1]?.method).toBe("PUT");
    expect(put?.[1]?.body).toBeInstanceOf(FormData);
  });

  it("lists 20 ranks, then all of them on request, while the picker has every board", async () => {
    const many = Array.from({ length: 25 }, (_, i) => ({
      artist: `Artist ${i + 1}`,
      rank: i < 24 ? 1 : 3,
      total: i < 24 ? 2 : 9,
      hours: 10,
      top_share: null,
      image: null,
    }));
    stubApi({
      "/api/fans/me": joined,
      "/api/fans/ranks": { ranks: many, solo: 0 },
      "/api/top/artists": { items: [] },
      "/api/fans/artist": (_init?: RequestInit, url?: URL): [number, unknown] => [
        200,
        board(url!.searchParams.get("name")!, [fan(1), fan(2)]),
      ],
    });
    renderWithQuery(<FansPage />);
    // the crowded board ranks last in the list but opens the leaderboard
    expect(await screen.findByText("2 fans of Artist 25 · all-time hours")).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>("Artist").options).toHaveLength(25);
    expect(screen.getAllByText("#1 of 2")).toHaveLength(20);
    fireEvent.click(screen.getByText("Show all 25"));
    expect(screen.getAllByText("#1 of 2")).toHaveLength(24);
    expect(screen.getByText("#3 of 9")).toBeTruthy();
  });
});

describe("standing", () => {
  it("only shows a share once a board has 20 fans", () => {
    expect(standing(3, 12, null)).toBe("#3 of 12");
    expect(standing(1, 400, 1 / 400)).toBe("Top 1% · #1 of 400");
  });
});

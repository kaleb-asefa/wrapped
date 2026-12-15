import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { Route } from "@/routes/upload";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => vi.fn(),
  Link: ({ to, hash, children }: { to: string; hash?: string; children: ReactNode }) => (
    <a href={hash ? `${to}#${hash}` : to}>{children}</a>
  ),
}));

afterEach(() => vi.unstubAllGlobals());

// The landing button leads straight here, and most new visitors have no export yet.
it("points visitors without a file to the steps for getting one", () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ loaded: false }))),
  );
  const Upload = (Route as unknown as { options: { component: ComponentType } }).options.component;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Upload />
    </QueryClientProvider>,
  );
  expect(screen.getByRole("link", { name: "Get it from Spotify" })).toHaveAttribute(
    "href",
    "/#get-your-data",
  );
});

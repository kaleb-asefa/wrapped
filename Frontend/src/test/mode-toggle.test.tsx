import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ModeToggle } from "@/components/app-shell";
import { PeriodProvider, usePeriod } from "@/lib/session";

let pathname = "/charts";
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
  useNavigate: () => vi.fn(),
  useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => string }) =>
    select({ location: { pathname } }),
}));

function ShowMode() {
  return <output>{usePeriod().mode}</output>;
}

function renderToggle() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PeriodProvider>
        <ModeToggle />
        <ShowMode />
      </PeriodProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  localStorage.clear();
  pathname = "/charts";
});

describe("ModeToggle", () => {
  it("starts on raw and remembers a switch to weighted", async () => {
    renderToggle();
    expect(screen.getByRole("status").textContent).toBe("raw");
    await act(async () => fireEvent.click(screen.getByText("Weighted")));
    expect(screen.getByRole("status").textContent).toBe("weighted");
    expect(localStorage.getItem("wrappedlab_mode")).toBe("weighted");
  });

  it("restores the saved mode", async () => {
    localStorage.setItem("wrappedlab_mode", "weighted");
    await act(async () => renderToggle());
    expect(screen.getByRole("status").textContent).toBe("weighted");
  });

  it("is off on the fan boards, which compare raw plays", () => {
    pathname = "/fans";
    renderToggle();
    const weighted = screen.getByText("Weighted").closest("button");
    expect(weighted?.closest("fieldset")?.disabled).toBe(true);
    expect(screen.getByTitle("Fans compares raw plays")).toBeTruthy();
  });
});

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PageTitle } from "@/components/app-shell";
import { Logo } from "@/components/theme-toggle";
import { routeTree } from "@/routeTree.gen";

describe("Rewind branding", () => {
  it("shows the Rewind name in the logo", () => {
    render(<Logo />);
    expect(screen.getByText("Rewind")).toBeInTheDocument();
  });

  it("names Rewind, not WrappedLab, in every page title", () => {
    const titles: string[] = [];
    const visit = (route: unknown) => {
      const r = route as {
        options?: { head?: () => { meta?: { title?: string }[] } };
        children?: Record<string, unknown> | unknown[];
      };
      for (const m of r.options?.head?.().meta ?? []) if (m.title) titles.push(m.title);
      for (const child of Object.values(r.children ?? {})) visit(child);
    };
    visit(routeTree);

    expect(titles.length).toBeGreaterThan(5);
    for (const t of titles) {
      expect(t).toContain("Rewind");
      expect(t).not.toMatch(/wrapped ?lab/i);
    }
  });

  it("sets page titles with a kicker above the heading", () => {
    render(<PageTitle title="Charts" kicker="All time" sub="Your top tracks" />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toBe("Charts.");
    expect(screen.getByText("All time")).toBeInTheDocument();
    expect(screen.getByText("Your top tracks")).toBeInTheDocument();
  });

  it("keeps the hero photo off data page titles", () => {
    const { container } = render(<PageTitle title="Overview" />);
    expect(container.querySelector(".bg-photo")).toBeNull();
  });
});

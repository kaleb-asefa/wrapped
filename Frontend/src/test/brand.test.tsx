import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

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
});

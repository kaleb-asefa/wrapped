import { render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { Route } from "@/routes/privacy";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

describe("Privacy page", () => {
  it("opens without any data and says how to delete yours", () => {
    const Page = (Route as unknown as { options: { component: ComponentType } }).options.component;
    render(<Page />);
    expect(screen.getByRole("heading", { name: "When it is deleted" })).toBeInTheDocument();
    expect(screen.getByText(/30 days after your last visit/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "upload page" })).toHaveAttribute("href", "/upload");
  });
});

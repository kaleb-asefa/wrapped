import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { RawRankChange } from "@/components/kit";

describe("RawRankChange", () => {
  it("shows how far weighting lifted an entry, with its raw rank on hover", () => {
    const { container } = render(<RawRankChange item={{ rank: 6, raw_rank: 18 }} />);
    expect(screen.getByText("12")).toBeTruthy();
    expect(screen.getByTitle("#18 with every play counted")).toBeTruthy();
    expect(container.querySelector(".text-primary")).toBeTruthy();
  });

  it("shows a drop in the warning colour", () => {
    const { container } = render(<RawRankChange item={{ rank: 9, raw_rank: 2 }} />);
    expect(screen.getByText("7")).toBeTruthy();
    expect(container.querySelector(".text-destructive")).toBeTruthy();
  });

  it("renders nothing without a raw rank (genres)", () => {
    const { container } = render(<RawRankChange item={{ rank: 1 }} />);
    expect(container.textContent).toBe("");
  });
});

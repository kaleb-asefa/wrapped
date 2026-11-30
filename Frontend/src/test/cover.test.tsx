import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Cover } from "@/components/kit";

const img = (c: HTMLElement) => c.querySelector("img");

describe("Cover", () => {
  it("hides the old picture while a new src loads", () => {
    const { container, rerender } = render(<Cover src="/api/img/track?id=a" name="A" />);
    fireEvent.load(img(container)!);
    expect(img(container)).not.toHaveClass("opacity-0");

    rerender(<Cover src="/api/img/track?id=b" name="B" />);

    expect(img(container)?.getAttribute("src")).toContain("id=b");
    expect(img(container)).toHaveClass("opacity-0");
  });

  it("tries a new src after an earlier one failed", () => {
    const { container, rerender } = render(<Cover src="/api/img/track?id=a" name="A" />);
    fireEvent.error(img(container)!);
    expect(img(container)).toBeNull();

    rerender(<Cover src="/api/img/track?id=b" name="B" />);

    expect(img(container)?.getAttribute("src")).toContain("id=b");
  });
});

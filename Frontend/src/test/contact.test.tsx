import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BuiltBy } from "@/components/contact";

describe("BuiltBy", () => {
  it("links to every way of reaching the maker", () => {
    render(<BuiltBy />);
    const href = (name: string) => screen.getByRole("link", { name }).getAttribute("href");
    expect(href("LinkedIn")).toBe("https://www.linkedin.com/in/kaleb-asefa-08a6ab390/");
    expect(href("Telegram")).toBe("https://t.me/caleb_ag");
    expect(href("Email")).toBe("mailto:kalebasefa0@gmail.com");
  });
});

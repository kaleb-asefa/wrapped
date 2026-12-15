import { siteHead } from "./seo";

function content(meta: ReturnType<typeof siteHead>["meta"], key: string) {
  return meta.find((m) => ("property" in m ? m.property : "name" in m ? m.name : "") === key)
    ?.content;
}

afterEach(() => vi.unstubAllEnvs());

describe("siteHead", () => {
  it("points link previews at the absolute image and page once the site URL is known", () => {
    vi.stubEnv("VITE_SITE_URL", "https://rewind.example.com/");
    const { meta } = siteHead();

    expect(content(meta, "og:image")).toBe("https://rewind.example.com/og.jpg");
    expect(content(meta, "twitter:image")).toBe("https://rewind.example.com/og.jpg");
    expect(content(meta, "og:url")).toBe("https://rewind.example.com/");
    expect(content(meta, "twitter:card")).toBe("summary_large_image");
    expect(content(meta, "og:title")).toBeTruthy();
    expect(content(meta, "twitter:title")).toBe(content(meta, "og:title"));
    expect(content(meta, "twitter:description")).toBe(content(meta, "og:description"));
  });

  it("falls back to a relative image and no og:url without a site URL", () => {
    vi.stubEnv("VITE_SITE_URL", "");
    const { meta } = siteHead();

    expect(content(meta, "og:image")).toBe("/og.jpg");
    expect(content(meta, "og:url")).toBeUndefined();
  });

  it("links the favicon and the home-screen icon", () => {
    const hrefs = siteHead().links.map((l) => l.href);

    expect(hrefs).toEqual(["/favicon.ico?v=2", "/apple-touch-icon.png?v=2"]);
  });
});

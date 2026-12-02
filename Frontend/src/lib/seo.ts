/**
 * Public address of the site, e.g. https://rewind.example.com. Baked in at build time like
 * API_PROXY_TARGET. Link previews (WhatsApp, X, Discord, iMessage) ignore relative image URLs,
 * so og:image and og:url are only complete once this is set.
 */
const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined) ?? "";

const TITLE = "Rewind — Your whole Spotify history, decoded";
// For search results; the preview cards get the shorter line.
const DESCRIPTION =
  "Upload your Spotify Extended Streaming History for charts, rank races, moods, genres, habits and your own Wrapped — any day of the year.";
const CARD_DESCRIPTION = "Way more than Wrapped. Every stream since day one.";
const IMAGE = "/og.jpg";
const IMAGE_ALT = "Rewind. Your whole Spotify history, every year, not just this one.";

export function siteHead(url: string = SITE_URL) {
  const siteUrl = url.replace(/\/$/, "");
  const image = `${siteUrl}${IMAGE}`;
  // Every page shows the visitor's own data, so a shared link always previews as the home page.
  const page = siteUrl ? [{ property: "og:url", content: `${siteUrl}/` }] : [];

  return {
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { name: "theme-color", content: "#121212" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Rewind" },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: CARD_DESCRIPTION },
      { property: "og:image", content: image },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: IMAGE_ALT },
      ...page,
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: CARD_DESCRIPTION },
      { name: "twitter:image", content: image },
      { name: "twitter:image:alt", content: IMAGE_ALT },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico", sizes: "48x48" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
    ],
  };
}

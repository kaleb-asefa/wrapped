import { siteUrl } from "./site";

const TITLE = "Rewind — Your whole Spotify history, decoded";
// For search results; the preview cards get the shorter line.
const DESCRIPTION =
  "Upload your Spotify Extended Streaming History for charts, rank races, moods, genres, habits and your own Wrapped — any day of the year.";
const CARD_DESCRIPTION = "Way more than Wrapped. Every stream since day one.";
const IMAGE = "/og.jpg";
const IMAGE_ALT = "Rewind. Your whole Spotify history, every year, not just this one.";

export function siteHead() {
  // Link previews (WhatsApp, X, Discord, iMessage) ignore relative image URLs, so og:image and
  // og:url are only complete once the site's address is set.
  const url = siteUrl();
  const image = `${url}${IMAGE}`;
  // Every page shows the visitor's own data, so a shared link always previews as the home page.
  const page = url ? [{ property: "og:url", content: `${url}/` }] : [];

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
    // Browsers cache tab icons for a long time: bump v= whenever the icon changes.
    links: [
      { rel: "icon", href: "/favicon.ico?v=2", sizes: "48x48" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png?v=2" },
    ],
  };
}

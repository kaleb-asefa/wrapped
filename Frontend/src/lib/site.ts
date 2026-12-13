/**
 * Public address of the site, e.g. https://rewind.example.com. Baked in at build time like
 * API_PROXY_TARGET; empty in development.
 */
export const siteUrl = () =>
  ((import.meta.env.VITE_SITE_URL as string | undefined) ?? "").replace(/\/$/, "");

/** The line on every shared image: where to make your own ("rewind.example.com"). */
export const shareMark = () => siteUrl().replace(/^https?:\/\//, "") || "made with rewind";

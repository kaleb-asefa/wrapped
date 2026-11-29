/**
 * The hero photo behind a page's title area, green-tinted and fading out before the content
 * below it. It positions against the nearest `relative isolate` ancestor (the page root), so
 * it also runs under the transparent header; -z-10 keeps it above that root's background.
 */
export function TitleBackdrop() {
  return (
    <div
      aria-hidden
      className="fade-down pointer-events-none absolute inset-x-0 top-0 -z-10 h-[280px] overflow-hidden md:h-[330px]"
    >
      <div className="bg-photo absolute inset-0 opacity-(--photo-opacity) saturate-[0.85]" />
      <div className="absolute inset-0 bg-gradient-to-r from-background via-background/50 to-transparent" />
      <div className="absolute inset-0 bg-primary/15 mix-blend-soft-light" />
      <div className="grain absolute inset-0" />
    </div>
  );
}

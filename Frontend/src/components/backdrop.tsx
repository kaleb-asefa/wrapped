/**
 * The page backdrop behind every screen: a slice of the hero photo fading into the theme
 * background, two slowly drifting green glows and film grain. Purely decorative.
 * The parent must be `relative isolate` so the -z-10 layers sit above its background.
 */
export function Backdrop({ photo = true }: { photo?: boolean }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {photo && (
        <div className="fade-down absolute inset-x-0 top-0 h-[520px]">
          <div className="bg-photo absolute inset-0 opacity-(--photo-opacity) saturate-[0.85]" />
          <div className="absolute inset-0 bg-gradient-to-r from-background via-background/50 to-transparent" />
          <div className="absolute inset-0 bg-primary/15 mix-blend-soft-light" />
        </div>
      )}
      <div className="fixed inset-0">
        <div className="animate-drift-a absolute -top-48 -left-40 size-[44rem] rounded-full bg-primary/10 blur-[120px]" />
        <div className="animate-drift-b absolute top-1/3 -right-48 size-[38rem] rounded-full bg-primary/[0.07] blur-[120px]" />
        <div className="grain absolute inset-0" />
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";

import { useApi } from "./api";

type Params = Record<string, string | number | undefined | null>;

/**
 * Fetch only once the attached element scrolls near the viewport (and `enabled` is true).
 *
 * Pass the returned `ref` (a callback ref) to the section that displays the data. The observer
 * is created only while `enabled`, so its first reading reflects the settled layout. Once
 * triggered it stays loaded; scrolling away never refetches.
 */
export function useLazyApi<T>(path: string, params?: Params, margin = "500px 0px", enabled = true) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!el || !enabled || armed) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setArmed(true);
          io.disconnect();
        }
      },
      { rootMargin: margin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [el, enabled, armed, margin]);
  const query = useApi<T>(path, params, { enabled: armed });
  return { ref: setEl, inView: armed, ...query };
}

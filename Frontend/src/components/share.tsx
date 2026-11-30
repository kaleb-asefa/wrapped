import { getFontEmbedCSS } from "html-to-image";
import { Download, Images, Loader2, Share2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { Cover, Still } from "@/components/kit";
import { Logo } from "@/components/theme-toggle";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { AnyRow } from "@/lib/api";
import { duration, fmt } from "@/lib/format";
import {
  canShareImages,
  deliver,
  exportNode,
  imagesSettled,
  nodeToFile,
  slug,
} from "@/lib/share-files";
import { cn } from "@/lib/utils";

/** 432×768 CSS px at 5× is 2160×3840: twice the 1080×1920 story size, so text and art stay
 *  sharp when zoomed or when an app downscales it. */
const SLIDE_W = 432;
const SLIDE_H = 768;
const SLIDE_SCALE = 5;

/** One button that renders every story slide as its own 9:16 image and shares or saves them
 *  all. The slides render offscreen, still (no animations), only while exporting. */
export function ShareSlides({
  slides,
  backgrounds,
  label,
}: {
  slides: ReactNode[];
  backgrounds: readonly string[];
  label: string;
}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [share] = useState(canShareImages);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = host.current;
    if (!busy || !root) return;
    let live = true;
    (async () => {
      try {
        await imagesSettled(root);
        const frames = Array.from(root.children) as HTMLElement[];
        const fontEmbedCSS = frames[0] ? await getFontEmbedCSS(frames[0]) : undefined;
        const files: File[] = [];
        for (const [j, frame] of frames.entries()) {
          if (!live) return;
          const n = String(j + 1).padStart(2, "0");
          files.push(
            await nodeToFile(frame, `rewind-${slug(label)}-${n}.png`, {
              pixelRatio: SLIDE_SCALE,
              fontEmbedCSS,
            }),
          );
          setDone(j + 1);
        }
        if (live) await deliver(files, share, `rewind-${slug(label)}.zip`);
      } catch (e) {
        if (live && (e as Error).name !== "AbortError") toast.error("Couldn't create the images.");
      } finally {
        if (live) setBusy(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [busy, label, share]);

  return (
    <>
      <button
        onClick={() => {
          setDone(0);
          setBusy(true);
        }}
        disabled={busy}
        className="flex items-center gap-2 rounded-full bg-secondary px-5 py-2.5 text-sm font-bold"
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Images className="size-4" />}
        {busy
          ? `Rendering ${done} / ${slides.length}`
          : `${share ? "Share" : "Save"} all ${slides.length} slides`}
      </button>
      {busy &&
        createPortal(
          <div
            ref={host}
            aria-hidden
            // Off the page but laid out, so it can be captured; transitions off so Cover's
            // fade-in is already finished when the frame is read.
            className="pointer-events-none fixed top-0 left-[-10000px] [&_*]:!transition-none"
          >
            <Still>
              {slides.map((slide, j) => (
                <div
                  key={j}
                  style={{ width: SLIDE_W, height: SLIDE_H }}
                  className={cn(
                    "relative overflow-hidden bg-gradient-to-br text-white",
                    backgrounds[j % backgrounds.length],
                  )}
                >
                  <div className="absolute top-7 left-7 [&_*]:!text-white">
                    <Logo />
                  </div>
                  <div className="absolute inset-0 flex flex-col justify-center px-7 pt-16 pb-12">
                    {slide}
                  </div>
                  <div className="absolute inset-x-0 bottom-5 text-center text-[10px] tracking-widest text-white/50 uppercase">
                    made with rewind
                  </div>
                </div>
              ))}
            </Still>
          </div>,
          document.body,
        )}
    </>
  );
}

export function ShareActions({
  target,
  filename,
}: {
  target: React.RefObject<HTMLElement | null>;
  filename: string;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (share: boolean) => {
    if (!target.current) return;
    setBusy(true);
    try {
      await exportNode(target.current, filename, share);
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast.error("Couldn't create the image.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex gap-2">
      <button
        onClick={() => run(false)}
        disabled={busy}
        className="flex flex-1 items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 font-bold text-primary-foreground"
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Save
        image
      </button>
      <button
        onClick={() => run(true)}
        disabled={busy}
        className="flex items-center gap-2 rounded-full bg-secondary px-5 py-2.5 font-bold"
      >
        <Share2 className="size-4" /> Share
      </button>
    </div>
  );
}

/** A 4:5 share card listing the top 5 of something. */
export function TopShareCard({
  title,
  subtitle,
  items,
  kind,
  metric,
}: {
  title: string;
  subtitle: string;
  items: AnyRow[];
  kind: string;
  metric: "minutes" | "streams";
}) {
  const hero = items[0];
  return (
    <div className="relative flex aspect-[4/5] w-[400px] flex-col overflow-hidden rounded-[28px] bg-[#0d1210] p-7 text-white">
      <div className="absolute -top-24 -left-20 size-72 rounded-full bg-[oklch(0.72_0.2_150/0.45)] blur-3xl" />
      <div className="absolute -right-24 -bottom-24 size-72 rounded-full bg-[oklch(0.68_0.16_270/0.4)] blur-3xl" />
      <div className="relative flex items-center justify-between">
        <div className="[&_*]:!text-white">
          <Logo />
        </div>
        <span className="text-[11px] font-semibold tracking-widest text-white/60 uppercase">
          {subtitle}
        </span>
      </div>
      <h3 className="relative mt-6 text-3xl leading-none font-black">{title}</h3>
      {hero && (
        <div className="relative mt-5 flex items-center gap-4">
          <Cover
            raw
            src={hero.image}
            name={hero.name}
            round={kind === "artists"}
            className="size-24 shadow-2xl"
          />
          <div className="min-w-0">
            <div className="text-xs font-bold text-[oklch(0.8_0.18_150)]">#1</div>
            <div className="line-clamp-2 text-xl leading-tight font-black">{hero.name}</div>
            {kind !== "artists" && hero.artist && (
              <div className="truncate text-sm text-white/60">{hero.artist}</div>
            )}
          </div>
        </div>
      )}
      <ol className="relative mt-5 flex-1 space-y-2.5">
        {items.slice(1, 5).map((it, i) => (
          <li key={it.id ?? it.name} className="flex items-center gap-3">
            <span className="w-4 font-mono text-sm font-bold text-white/50">{i + 2}</span>
            <Cover
              raw
              src={it.image}
              name={it.name}
              round={kind === "artists"}
              className="size-10"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold">{it.name}</div>
              {kind !== "artists" && it.artist && (
                <div className="truncate text-xs text-white/55">{it.artist}</div>
              )}
            </div>
            <span className="text-xs font-semibold text-white/60">
              {metric === "streams" ? `${fmt(it.streams)} plays` : duration(it.minutes)}
            </span>
          </li>
        ))}
      </ol>
      <div className="relative text-center text-[10px] tracking-widest text-white/40 uppercase">
        made with rewind
      </div>
    </div>
  );
}

export function ShareDialog({
  trigger,
  children,
  filename,
}: {
  trigger: ReactNode;
  children: ReactNode;
  filename: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <Dialog>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-fit">
        <DialogHeader>
          <DialogTitle>Share card</DialogTitle>
        </DialogHeader>
        <div className="flex justify-center">
          <div ref={ref}>{children}</div>
        </div>
        <ShareActions target={ref} filename={filename} />
      </DialogContent>
    </Dialog>
  );
}

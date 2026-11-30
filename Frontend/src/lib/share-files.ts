import { zipSync, type Zippable } from "fflate";
import { toBlob } from "html-to-image";
import { toast } from "sonner";

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const TITLE = "My Rewind";

/** Wrapped slides are laid out once at 432×540 CSS px: 4:5, the portrait post size, which a
 *  laptop window shows whole (9:16 needed scrolling and left the slides mostly empty). The
 *  page scales this frame to fit the window; the export renders it at 5×, 2160×2700. */
export const SLIDE = { w: 432, h: 540, scale: 5 } as const;

/** Scale that fits the slide frame inside `w`×`h` px, kept between 0.5× and 1.25×. */
export function fitScale(w: number, h: number): number {
  return Math.min(1.25, Math.max(0.5, Math.min(w / SLIDE.w, h / SLIDE.h)));
}

/** Renders a node to a PNG file. A batch passes `fontEmbedCSS` so web fonts are embedded once.
 *  4× by default: a 400 px share card comes out 1600 px wide, sharp on any phone screen. */
export async function nodeToFile(
  node: HTMLElement,
  filename: string,
  opts: { pixelRatio?: number; fontEmbedCSS?: string } = {},
): Promise<File> {
  const blob = await toBlob(node, {
    pixelRatio: 4,
    cacheBust: true,
    // Art URLs differ only in their query (/api/img/artist?name=…). html-to-image caches
    // fetched images by URL without the query by default, so every cover became the first.
    includeQueryParams: true,
    imagePlaceholder: PIXEL,
    ...opts,
  });
  if (!blob) throw new Error("empty image");
  return new File([blob], filename, { type: "image/png" });
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Bundles files into one .zip. Stored, not deflated: PNGs are already compressed. */
export async function zipFiles(files: File[], name: string): Promise<File> {
  const entries: Zippable = {};
  for (const f of files) entries[f.name] = [new Uint8Array(await f.arrayBuffer()), { level: 0 }];
  return new File([zipSync(entries)], name, { type: "application/zip" });
}

/** Saves one file, or several as a single .zip: separate downloads make the browser ask for
 *  permission or a save location once per file. */
async function download(files: File[], archive: string) {
  const file = files.length === 1 && files[0] ? files[0] : await zipFiles(files, archive);
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Whether this browser can put image files in the share sheet (phones, mostly). */
export function canShareImages(): boolean {
  if (typeof navigator === "undefined" || !navigator.canShare) return false;
  return navigator.canShare({ files: [new File([""], "x.png", { type: "image/png" })] });
}

/** Opens the share sheet with the files when the browser can share them; otherwise downloads
 *  them, several files as one `archive` zip. */
export async function deliver(
  files: File[],
  share: boolean,
  archive = "rewind.zip",
): Promise<void> {
  if (share && typeof navigator !== "undefined" && navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, title: TITLE });
      return;
    } catch (e) {
      // share() needs a recent tap, and rendering many slides can outlast it. A toast button
      // gives the user a fresh tap instead of silently downloading.
      if ((e as Error).name !== "NotAllowedError") throw e;
      toast(files.length === 1 ? "Image ready" : `${files.length} images ready`, {
        duration: Infinity,
        action: {
          label: "Share",
          onClick: () => {
            navigator.share({ files, title: TITLE }).catch((err: Error) => {
              if (err.name !== "AbortError") void download(files, archive);
            });
          },
        },
      });
      return;
    }
  }
  await download(files, archive);
}

export async function exportNode(node: HTMLElement, filename: string, share = false) {
  await deliver([await nodeToFile(node, filename)], share);
}

/** Resolves once every image under `root` has loaded or failed, or after `timeout`. Cover
 *  fades art in on load, so capturing earlier exports blank covers. */
export function imagesSettled(root: HTMLElement, timeout = 10_000): Promise<void> {
  const pending = Array.from(root.querySelectorAll("img")).filter((i) => !i.complete);
  const each = pending.map(
    (i) =>
      new Promise<void>((r) => {
        i.addEventListener("load", () => r(), { once: true });
        i.addEventListener("error", () => r(), { once: true });
      }),
  );
  return Promise.race([Promise.all(each).then(() => undefined), wait(timeout)]);
}

/** File-name-safe form of a period label: "All time" -> "all-time". */
export function slug(label: string): string {
  return (
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "rewind"
  );
}

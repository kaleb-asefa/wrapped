import { toBlob } from "html-to-image";
import { toast } from "sonner";

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const TITLE = "My Rewind";

/** Renders a node to a PNG file. A batch passes `fontEmbedCSS` so web fonts are embedded once. */
export async function nodeToFile(
  node: HTMLElement,
  filename: string,
  opts: { pixelRatio?: number; fontEmbedCSS?: string } = {},
): Promise<File> {
  const blob = await toBlob(node, {
    pixelRatio: 2,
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

async function download(files: File[]) {
  for (const [j, f] of files.entries()) {
    // Browsers drop downloads started in the same tick, so space them out.
    if (j > 0) await wait(250);
    const url = URL.createObjectURL(f);
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

/** Opens the share sheet with the files when the browser can share them; otherwise downloads. */
export async function deliver(files: File[], share: boolean): Promise<void> {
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
              if (err.name !== "AbortError") void download(files);
            });
          },
        },
      });
      return;
    }
  }
  await download(files);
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

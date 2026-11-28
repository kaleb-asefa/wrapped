/**
 * Render an animation frame by frame onto a canvas and encode it to a video file in the
 * browser (WebCodecs via mediabunny). Frames get exact timestamps, so encoding runs faster
 * than real time and the result is smooth regardless of how busy the page is.
 */
import {
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  WebMOutputFormat,
  canEncodeVideo,
} from "mediabunny";

import { imgSrc } from "@/lib/api";

// Full HD widescreen: fills landscape players and screens without black side bars.
export const VIDEO_W = 1920;
export const VIDEO_H = 1080;
export const VIDEO_FPS = 30;

export class VideoUnsupportedError extends Error {}

/** Draws frame `i` (of `frames`) at time `i / fps` onto the canvas context. */
export type DrawFrame = (ctx: CanvasRenderingContext2D, frame: number) => void;

export async function renderVideo({
  frames,
  draw,
  onProgress,
  signal,
  width = VIDEO_W,
  height = VIDEO_H,
  fps = VIDEO_FPS,
}: {
  frames: number;
  draw: DrawFrame;
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
  width?: number;
  height?: number;
  fps?: number;
}): Promise<{ blob: Blob; ext: string }> {
  if (typeof VideoEncoder === "undefined") throw new VideoUnsupportedError();
  // MP4/H.264 is what phones and messengers accept everywhere; WebM is the fallback.
  const mp4 = await canEncodeVideo("avc", { width, height });
  const codec = mp4 ? "avc" : (await canEncodeVideo("vp9", { width, height })) ? "vp9" : null;
  if (!codec) throw new VideoUnsupportedError();

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const output = new Output({
    format: mp4 ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(),
    target: new BufferTarget(),
  });
  const source = new CanvasSource(canvas, { codec, quality: QUALITY_HIGH });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  try {
    for (let i = 0; i < frames; i++) {
      if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      draw(ctx, i);
      await source.add(i / fps, 1 / fps);
      onProgress?.((i + 1) / frames);
    }
    await output.finalize();
  } catch (e) {
    await output.cancel();
    throw e;
  }
  const buffer = (output.target as BufferTarget).buffer!;
  return {
    blob: new Blob([buffer], { type: mp4 ? "video/mp4" : "video/webm" }),
    ext: mp4 ? "mp4" : "webm",
  };
}

/**
 * Load pictures for drawing on a canvas. They go through the API's `raw=1` proxy so they
 * are same-origin (a cross-origin image would block reading the canvas back).
 * Missing or slow images resolve to null; the caller draws a fallback.
 */
export async function loadImages(paths: (string | null | undefined)[], timeoutMs = 25_000) {
  const out = new Map<string, HTMLImageElement | null>();
  await Promise.all(
    [...new Set(paths.filter((p): p is string => !!p))].map(
      (path) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          const done = (ok: boolean) => {
            if (!out.has(path)) out.set(path, ok ? img : null);
            resolve();
          };
          // If the proxy falls back to redirecting to the CDN, the image is cross-origin:
          // with CORS it either stays readable or fails to load, but never taints the canvas
          // (a tainted canvas makes the encoder reject every frame).
          img.crossOrigin = "anonymous";
          img.onload = () => done(true);
          img.onerror = () => done(false);
          setTimeout(() => done(false), timeoutMs);
          img.src = imgSrc(path)! + (path.startsWith("/api/") ? "&raw=1" : "");
        }),
    ),
  );
  return out;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

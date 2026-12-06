/**
 * Render an animation frame by frame onto a canvas and encode it to a video file in the
 * browser (WebCodecs via mediabunny). Frames get exact timestamps, so encoding runs faster
 * than real time and the result is smooth regardless of how busy the page is.
 */
import {
  AudioBufferSource,
  type AudioCodec,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  WebMOutputFormat,
  canEncodeVideo,
  getFirstEncodableAudioCodec,
} from "mediabunny";

import { imgSrc } from "@/lib/api";
import type { Cue } from "@/lib/soundtrack";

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
  audio,
}: {
  frames: number;
  draw: DrawFrame;
  /** Soundtrack from `mixSoundtrack`; the video is silent without one. */
  audio?: AudioBuffer | null;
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
  const sound = audio ? await audioTrack(output, mp4, audio) : null;
  await output.start();
  try {
    for (let i = 0; i < frames; i++) {
      if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      draw(ctx, i);
      await source.add(i / fps, 1 / fps);
      // Keep the sound a second ahead of the picture: the muxer interleaves the two tracks
      // and waits on whichever falls behind.
      await sound?.feed((i + 1) / fps + 1);
      onProgress?.((i + 1) / frames);
    }
    await sound?.feed(Infinity);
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

/** Adds a sound track when the browser can encode one; otherwise the video stays silent. */
async function audioTrack(output: Output, mp4: boolean, audio: AudioBuffer) {
  // AAC is what every phone plays in an MP4; Opus in MP4 is the fallback where Chrome lacks AAC.
  const wanted: AudioCodec[] = mp4 ? ["aac", "opus"] : ["opus", "vorbis"];
  const codec = await getFirstEncodableAudioCodec(wanted, {
    numberOfChannels: audio.numberOfChannels,
    sampleRate: audio.sampleRate,
  });
  if (!codec) return null;
  const source = new AudioBufferSource({ codec, quality: QUALITY_HIGH });
  output.addAudioTrack(source);
  let at = 0; // samples handed to the encoder so far
  return {
    /** Hand over the sound up to `until` seconds, in one-second buffers. */
    async feed(until: number) {
      const end = Math.min(audio.length, Math.ceil(until * audio.sampleRate));
      while (at < end) {
        const n = Math.min(audio.sampleRate, audio.length - at);
        const chunk = new AudioBuffer({
          length: n,
          numberOfChannels: audio.numberOfChannels,
          sampleRate: audio.sampleRate,
        });
        for (let c = 0; c < audio.numberOfChannels; c++) {
          chunk.copyToChannel(audio.getChannelData(c).subarray(at, at + n), c);
        }
        await source.add(chunk);
        at += n;
      }
    },
  };
}

// Opus only encodes at 48 kHz, and AAC takes it too.
const SAMPLE_RATE = 48_000;
const CLIP_TIMEOUT_MS = 60_000;
const SWITCH_FADE = 0.08; // s around each song change, so a cut doesn't click
const END_FADE = 1.5; // s, the music fading out over the final standings
const PARALLEL_CLIPS = 4;

/**
 * Download the planned songs and mix them into one track of `duration` seconds. A clip that
 * won't load is skipped the way the page skips it, which can pick other songs, so the plan is
 * redone until every song in it has loaded. Null when no song could be loaded.
 */
export async function mixSoundtrack(
  plan: (missing: (src: string) => boolean) => Cue[],
  duration: number,
  signal?: AbortSignal,
  onProgress?: (done: number) => void,
): Promise<AudioBuffer | null> {
  if (typeof OfflineAudioContext === "undefined" || duration <= 0) return null;
  const decoder = new OfflineAudioContext(2, 1, SAMPLE_RATE);
  const clips = new Map<string, AudioBuffer | null>();
  let cues: Cue[] = [];
  for (let round = 0; round < 5; round++) {
    cues = plan((src) => clips.get(src) === null);
    const todo = [...new Set(cues.map((c) => c.src))].filter((src) => !clips.has(src));
    if (!todo.length) break;
    const total = clips.size + todo.length;
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(PARALLEL_CLIPS, todo.length) }, async () => {
        while (next < todo.length) {
          const src = todo[next++]!;
          clips.set(src, await loadClip(decoder, src, signal));
          onProgress?.(clips.size / total);
        }
      }),
    );
  }
  cues = cues.filter((c) => clips.get(c.src));
  if (!cues.length) return null;

  const ctx = new OfflineAudioContext(2, Math.ceil(duration * SAMPLE_RATE), SAMPLE_RATE);
  const master = new GainNode(ctx);
  master.gain.setValueAtTime(1, Math.max(0, duration - END_FADE));
  master.gain.linearRampToValueAtTime(0, duration);
  master.connect(ctx.destination);
  for (const { src, start, end } of cues) {
    // Loops like the page, which replays a 30 s clip that runs out before the next switch.
    const song = new AudioBufferSourceNode(ctx, { buffer: clips.get(src)!, loop: true });
    const gain = new GainNode(ctx, { gain: 0 });
    const fade = Math.min(SWITCH_FADE, (end - start) / 2);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(1, start + fade);
    gain.gain.setValueAtTime(1, end - fade);
    gain.gain.linearRampToValueAtTime(0, end);
    song.connect(gain).connect(master);
    song.start(start);
    song.stop(end);
  }
  return ctx.startRendering();
}

/** A preview's bytes, decoded; null when the song has no preview or it won't load. */
async function loadClip(ctx: BaseAudioContext, src: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(CLIP_TIMEOUT_MS);
  try {
    // raw=1: the server proxies the clip, since the preview CDNs don't all allow CORS.
    const res = await fetch(`${src}&raw=1`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!res.ok) return null;
    return await ctx.decodeAudioData(await res.arrayBuffer());
  } catch (e) {
    signal?.throwIfAborted();
    console.warn("video soundtrack: skipping a song", src, e);
    return null;
  }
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

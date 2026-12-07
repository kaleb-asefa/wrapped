import { afterEach, describe, expect, it, vi } from "vitest";

import { eachLimited, limitPeak, loadImages } from "./video";

describe("limitPeak", () => {
  it("scales a clip that overshoots full scale below it, keeping its shape", () => {
    // Decoded MP3s reach past ±1; the encoder clipped those samples into crackle.
    const left = new Float32Array([0.5, -1.066, 0.2]);
    const right = new Float32Array([0.9, 0.1, -0.3]);
    const k = limitPeak([left, right], 0.84);
    expect(k).toBeCloseTo(0.84 / 1.066);
    expect(Math.max(...left.map(Math.abs), ...right.map(Math.abs))).toBeCloseTo(0.84);
    expect(right[0]! / left[0]!).toBeCloseTo(0.9 / 0.5);
  });

  it("leaves a quiet clip alone", () => {
    const x = new Float32Array([0.25, -0.5]);
    expect(limitPeak([x], 0.84)).toBe(1);
    expect([...x]).toEqual([0.25, -0.5]);
  });
});

describe("eachLimited", () => {
  it("runs every item, never more than the limit at once", async () => {
    let running = 0;
    let most = 0;
    const seen: number[] = [];
    await eachLimited([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 1));
      seen.push(n);
      running--;
    });
    expect(most).toBe(3);
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe("loadImages", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("waits for slow pictures that queue behind others, asking for thumbnails", async () => {
    vi.useFakeTimers();
    const srcs: string[] = [];
    let open = 0;
    let most = 0;
    // Every picture takes 20 s once requested.
    class SlowImage {
      crossOrigin = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(v: string) {
        srcs.push(v);
        most = Math.max(most, ++open);
        setTimeout(() => {
          open--;
          this.onload?.();
        }, 20_000);
      }
      removeAttribute() {}
    }
    vi.stubGlobal("Image", SlowImage);
    const paths = Array.from({ length: 12 }, (_, i) => `/api/img/artist?name=a${i}`);
    const loading = loadImages(paths);
    // 12 pictures, 4 at a time, 20 s each: 60 s in all. All started at once, every picture
    // past 25 s used to be dropped and drawn as a letter tile.
    await vi.advanceTimersByTimeAsync(60_000);
    const images = await loading;
    expect([...images.values()].every(Boolean)).toBe(true);
    expect(most).toBe(4);
    expect(srcs.every((s) => s.endsWith("&raw=1&hires=0"))).toBe(true);
  });
});

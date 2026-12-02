import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Mode = "ok" | "blocked" | "missing";

/** jsdom can't play media: a stand-in that fires the events a browser would. */
class FakeAudio extends EventTarget {
  static instances: FakeAudio[] = [];
  static mode: Mode = "ok";
  src = "";
  preload = "";
  paused = true;
  currentTime = 0;
  loads = 0;
  constructor() {
    super();
    FakeAudio.instances.push(this);
  }
  load() {
    this.loads++;
    if (FakeAudio.mode === "missing" && this.src) this.dispatchEvent(new Event("error"));
  }
  play(): Promise<void> {
    if (FakeAudio.mode === "blocked") {
      return Promise.reject(new DOMException("no gesture", "NotAllowedError"));
    }
    if (FakeAudio.mode === "missing") {
      this.dispatchEvent(new Event("error"));
      return Promise.reject(new DOMException("404", "NotSupportedError"));
    }
    this.paused = false;
    this.dispatchEvent(new Event("playing"));
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  }
  removeAttribute(name: string) {
    if (name === "src") this.src = "";
  }
}

const audioFor = (src: string) => FakeAudio.instances.find((a) => a.src === src);

let preview: typeof import("@/lib/preview");
const fetchMock = vi.fn(async () => new Response(null));

beforeEach(async () => {
  FakeAudio.instances = [];
  FakeAudio.mode = "ok";
  fetchMock.mockClear();
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("fetch", fetchMock);
  vi.resetModules(); // the player is module state
  preview = await import("@/lib/preview");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("preview player", () => {
  it("builds track and album preview urls", () => {
    expect(preview.trackPreview("abc")).toBe("/api/preview/track?id=abc");
    expect(preview.albumPreview("SZA", "SOS (Deluxe)")).toBe(
      "/api/preview/album?artist=SZA&album=SOS+%28Deluxe%29",
    );
  });

  it("plays one song at a time, restarting the last one next time", async () => {
    expect(await preview.play("a")).toBe("playing");
    expect(preview.stateOf("a")).toBe("playing");

    await preview.play("b");
    expect(audioFor("a")).toMatchObject({ paused: true, currentTime: 0 });
    expect(audioFor("b")?.paused).toBe(false);
    expect(preview.stateOf("a")).toBe("idle");
    expect(preview.stateOf("b")).toBe("playing");
    expect(preview.loaded()).toBe("b");
  });

  it("pauses, resumes the same clip, and forgets it on stop", async () => {
    await preview.play("a");
    preview.pause();
    expect(preview.stateOf("a")).toBe("idle");
    expect(preview.loaded()).toBe("a");

    await preview.play("a");
    expect(preview.stateOf("a")).toBe("playing");
    expect(FakeAudio.instances).toHaveLength(1);

    preview.stop();
    expect(preview.loaded()).toBeNull();
    expect(audioFor("a")?.paused).toBe(true);
  });

  it("loads a primed song ahead without touching the one playing, then plays that copy", async () => {
    await preview.play("a");
    preview.prime("b");
    preview.prime("b"); // once is enough
    const b = audioFor("b");
    expect(b).toMatchObject({ preload: "auto", loads: 1 });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("b", { redirect: "manual" });
    expect(preview.stateOf("a")).toBe("playing");

    await preview.play("b");
    expect(FakeAudio.instances).toHaveLength(2);
    expect(b?.paused).toBe(false);
  });

  it("warms a song on the server without downloading any audio", () => {
    preview.warm("a");
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("a", { redirect: "manual" });
    expect(FakeAudio.instances).toHaveLength(0);
  });

  it("finds out a primed song has no preview before anyone presses play", () => {
    FakeAudio.mode = "missing";
    preview.prime("a");
    expect(preview.stateOf("a")).toBe("missing");
  });

  it("keeps a handful of loaded songs, dropping the oldest but never the one playing", async () => {
    await preview.play("playing");
    for (const s of ["1", "2", "3", "4", "5", "6"]) preview.prime(s);
    expect(audioFor("playing")?.paused).toBe(false);
    expect(audioFor("1")).toBeUndefined(); // its src was cleared
    expect(preview.stateOf("playing")).toBe("playing");
  });

  it("reports when the browser blocks autoplay", async () => {
    FakeAudio.mode = "blocked";
    expect(await preview.play("a")).toBe("blocked");
    expect(preview.stateOf("a")).toBe("idle");
  });

  it("marks songs without a preview as missing and doesn't retry them", async () => {
    FakeAudio.mode = "missing";
    expect(await preview.play("a")).toBe("failed");
    expect(preview.stateOf("a")).toBe("missing");

    FakeAudio.mode = "ok";
    expect(await preview.play("a")).toBe("failed");
  });

  it("tries a failed song again after two minutes, on a fresh element", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    FakeAudio.mode = "missing";
    preview.prime("a");
    expect(preview.stateOf("a")).toBe("missing");

    FakeAudio.mode = "ok";
    now.mockReturnValue(1_000_000 + 121_000);
    expect(preview.stateOf("a")).toBe("idle");
    expect(await preview.play("a")).toBe("playing");
    expect(FakeAudio.instances.filter((x) => x.src === "a")).toHaveLength(2);
    now.mockRestore();
  });
});

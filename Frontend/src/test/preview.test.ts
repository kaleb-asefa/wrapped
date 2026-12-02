import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Mode = "ok" | "blocked" | "missing";

/** jsdom can't play media: a stand-in that fires the events a browser would. */
class FakeAudio extends EventTarget {
  static instances: FakeAudio[] = [];
  static mode: Mode = "ok";
  src = "";
  preload = "";
  paused = true;
  constructor() {
    super();
    FakeAudio.instances.push(this);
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

let preview: typeof import("@/lib/preview");

beforeEach(async () => {
  FakeAudio.instances = [];
  FakeAudio.mode = "ok";
  vi.stubGlobal("Audio", FakeAudio);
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

  it("plays one song at a time through a single audio element", async () => {
    expect(await preview.play("a")).toBe("playing");
    expect(preview.stateOf("a")).toBe("playing");
    expect(FakeAudio.instances[0]?.src).toBe("a");

    await preview.play("b");
    expect(FakeAudio.instances).toHaveLength(1);
    expect(FakeAudio.instances[0]?.src).toBe("b");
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

    preview.stop();
    expect(preview.loaded()).toBeNull();
    expect(FakeAudio.instances[0]?.src).toBe("");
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
});

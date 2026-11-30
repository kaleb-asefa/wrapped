import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { holdChapter } from "@/lib/hold-chapter";

let resize: () => void = () => {};
let disconnected = false;

class FakeResizeObserver {
  constructor(cb: () => void) {
    resize = cb;
  }
  observe() {}
  disconnect() {
    disconnected = true;
  }
}

describe("holdChapter", () => {
  let target: HTMLElement;
  let aimed: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    disconnected = false;
    target = document.createElement("div");
    target.id = "deep-cuts";
    aimed = vi.fn<() => void>();
    target.scrollIntoView = aimed;
    document.body.append(target);
  });

  afterEach(() => {
    target.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("re-aims each time the page grows, until the reader scrolls", () => {
    holdChapter("deep-cuts");
    expect(aimed).toHaveBeenCalledTimes(1);

    resize();
    resize();
    expect(aimed).toHaveBeenCalledTimes(3);

    window.dispatchEvent(new Event("wheel"));
    expect(disconnected).toBe(true);
  });

  it("lets go after the time limit", () => {
    holdChapter("deep-cuts", 5000);
    vi.advanceTimersByTime(5000);
    expect(disconnected).toBe(true);
  });

  it("does nothing for an unknown chapter", () => {
    const stop = holdChapter("nope");
    expect(aimed).not.toHaveBeenCalled();
    expect(() => stop()).not.toThrow();
  });
});

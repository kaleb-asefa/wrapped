import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { unzipSync } from "fflate";

import { deliver, slug, zipFiles } from "@/lib/share-files";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const png = (name: string) => new File(["x"], name, { type: "image/png" });

function stubShare(share: (data: ShareData) => Promise<void>, canShare = true) {
  Object.defineProperty(navigator, "canShare", { configurable: true, value: () => canShare });
  Object.defineProperty(navigator, "share", { configurable: true, value: vi.fn(share) });
  return navigator.share as ReturnType<typeof vi.fn>;
}

/** Records the file name of every download the code starts. */
function spyDownloads(): string[] {
  const saved: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download);
  });
  return saved;
}

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.clearAllMocks();
  delete (navigator as Partial<Navigator>).canShare;
  delete (navigator as Partial<Navigator>).share;
});

describe("slug", () => {
  it("makes period labels file-name safe", () => {
    expect(slug("All time")).toBe("all-time");
    expect(slug("Jan 01, 2025 – Feb 01, 2025")).toBe("jan-01-2025-feb-01-2025");
    expect(slug("—")).toBe("rewind");
  });
});

describe("deliver", () => {
  it("shares every file in one sheet when the browser can", async () => {
    const share = stubShare(async () => {});
    const files = [png("a.png"), png("b.png")];
    await deliver(files, true);
    expect(share).toHaveBeenCalledWith({ files, title: "My Rewind" });
  });

  it("downloads several files as one zip when sharing files is unsupported", async () => {
    stubShare(async () => {}, false);
    const saved = spyDownloads();
    await deliver([png("a.png"), png("b.png")], true, "rewind-2025.zip");
    expect(saved).toEqual(["rewind-2025.zip"]);
    expect(navigator.share).not.toHaveBeenCalled();
  });

  it("downloads a single file as itself", async () => {
    const saved = spyDownloads();
    await deliver([png("a.png")], false);
    expect(saved).toEqual(["a.png"]);
  });

  it("offers a share button when the tap expired while rendering", async () => {
    stubShare(async () => {
      throw new DOMException("no activation", "NotAllowedError");
    });
    await deliver([png("a.png"), png("b.png")], true);
    expect(toast).toHaveBeenCalledWith(
      "2 images ready",
      expect.objectContaining({ action: expect.objectContaining({ label: "Share" }) }),
    );
  });
});

describe("zipFiles", () => {
  it("stores every file under its own name", async () => {
    const zip = await zipFiles([png("a.png"), new File(["yy"], "b.png")], "x.zip");
    expect(zip.name).toBe("x.zip");
    const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.keys(entries)).toEqual(["a.png", "b.png"]);
    expect(new TextDecoder().decode(entries["b.png"])).toBe("yy");
  });
});

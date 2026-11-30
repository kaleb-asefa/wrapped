import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Spectrum, Still } from "@/components/kit";
import { ShareSlides } from "@/components/share";
import { unzipSync } from "fflate";

import { deliver, fitScale, slug, zipFiles } from "@/lib/share-files";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const htmlToImage = vi.hoisted(() => ({
  toBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
  getFontEmbedCSS: vi.fn(async () => "@font-face{}"),
}));
vi.mock("html-to-image", () => htmlToImage);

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

describe("fitScale", () => {
  it("fits the 432×540 slide by whichever side is tighter", () => {
    expect(fitScale(432, 2000)).toBe(1);
    expect(fitScale(1000, 270)).toBe(0.5);
    expect(fitScale(324, 1000)).toBe(0.75);
  });

  it("stays between 0.5× and 1.25×", () => {
    expect(fitScale(100, 100)).toBe(0.5);
    expect(fitScale(5000, 5000)).toBe(1.25);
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

describe("Spectrum", () => {
  it("draws its dot at the final position inside Still", () => {
    const { container } = render(
      <Still>
        <Spectrum left="Old" right="New" value={70} />
      </Still>,
    );
    const dot = container.querySelector<HTMLElement>("[style]");
    expect(dot?.style.left).toBe("70%");
    expect(dot?.style.opacity).toBe("");
  });
});

describe("ShareSlides", () => {
  it("renders every slide to a 4:5 2160×2700 image and shares them together", async () => {
    const share = stubShare(async () => {});
    render(
      <ShareSlides
        slides={[<p key="a">One</p>, <p key="b">Two</p>, <p key="c">Three</p>]}
        backgrounds={["bg-a", "bg-b"]}
        label="All time"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Share all 3 slides" }));

    await waitFor(() => expect(share).toHaveBeenCalledOnce());
    const files = (share.mock.calls[0]?.[0] as ShareData).files ?? [];
    expect(files.map((f) => f.name)).toEqual([
      "rewind-all-time-01.png",
      "rewind-all-time-02.png",
      "rewind-all-time-03.png",
    ]);
    expect(htmlToImage.getFontEmbedCSS).toHaveBeenCalledOnce();
    expect(htmlToImage.toBlob).toHaveBeenCalledTimes(3);
    const [frame] = (htmlToImage.toBlob.mock.calls as unknown as [HTMLElement][])[0] ?? [];
    expect([frame?.style.width, frame?.style.height]).toEqual(["432px", "540px"]);
    expect(htmlToImage.toBlob).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      // includeQueryParams: art URLs differ only by query, so without it every cover is the first.
      expect.objectContaining({
        pixelRatio: 5,
        fontEmbedCSS: "@font-face{}",
        includeQueryParams: true,
      }),
    );
    // The offscreen frames are gone once the export is done.
    await waitFor(() => expect(screen.queryByText("Two")).toBeNull());
    expect(screen.getByRole("button", { name: "Share all 3 slides" })).toBeEnabled();
  });

  it("saves one zip where the browser can't share files", async () => {
    const saved = spyDownloads();
    render(
      <ShareSlides
        slides={[<p key="a">One</p>, <p key="b">Two</p>]}
        backgrounds={["bg"]}
        label="2025"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save all 2 slides" }));
    await waitFor(() => expect(saved).toEqual(["rewind-2025.zip"]));
  });
});

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Spectrum, Still } from "@/components/kit";
import { ShareSlides } from "@/components/share";
import { deliver, slug } from "@/lib/share-files";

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

  it("downloads each file when sharing files is unsupported", async () => {
    stubShare(async () => {}, false);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await deliver([png("a.png"), png("b.png")], true);
    expect(click).toHaveBeenCalledTimes(2);
    expect(navigator.share).not.toHaveBeenCalled();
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
  it("renders every slide to a 1080×1920 image and shares them together", async () => {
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
    expect(htmlToImage.toBlob).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      // includeQueryParams: art URLs differ only by query, so without it every cover is the first.
      expect.objectContaining({
        pixelRatio: 2.5,
        fontEmbedCSS: "@font-face{}",
        includeQueryParams: true,
      }),
    );
    // The offscreen frames are gone once the export is done.
    await waitFor(() => expect(screen.queryByText("Two")).toBeNull());
    expect(screen.getByRole("button", { name: "Share all 3 slides" })).toBeEnabled();
  });
});

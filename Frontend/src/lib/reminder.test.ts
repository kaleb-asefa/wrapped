import { afterEach, describe, expect, it, vi } from "vitest";

import { googleCalendarUrl, reminderIcs } from "./reminder";

afterEach(() => vi.unstubAllEnvs());

// Late on Dec 29, so four days later is a new month and year.
const NOW = new Date(2026, 11, 29, 23, 30);

describe("export reminder", () => {
  it("opens Google Calendar four days ahead at 7 pm, with the upload address", () => {
    vi.stubEnv("VITE_SITE_URL", "https://rewind.example.com");
    const url = new URL(googleCalendarUrl(NOW));
    expect(url.origin).toBe("https://calendar.google.com");
    // No trailing Z: the visitor's own 7 pm, not UTC.
    expect(url.searchParams.get("dates")).toBe("20270102T190000/20270102T191500");
    expect(url.searchParams.get("details")).toContain("https://rewind.example.com/upload");
  });

  it("writes a calendar file with an alarm at the same time", () => {
    vi.stubEnv("VITE_SITE_URL", "https://rewind.example.com");
    const ics = reminderIcs(NOW);
    const lines = ics.split("\r\n");
    expect(lines).toContain("DTSTART:20270102T190000");
    expect(lines).toContain("BEGIN:VALARM");
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(75);
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("download link\\, then upload");
    expect(unfolded).toContain("https://rewind.example.com/upload");
  });
});

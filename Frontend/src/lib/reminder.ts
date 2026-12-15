import { siteUrl } from "./site";

/** Spotify usually sends the export within this many days. */
export const REMIND_DAYS = 4;
const TITLE = "Your Spotify data should be ready";

const details = () =>
  `Check your email for Spotify's download link, then upload the file at ${siteUrl() || window.location.origin}/upload. Not there yet? Move this reminder a few days.`;

/** Start and end as local wall-clock times without a zone: 7 pm wherever the visitor is. */
function slot(now: Date) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + REMIND_DAYS);
  const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("");
  return { start: `${day}T190000`, end: `${day}T191500` };
}

export function googleCalendarUrl(now: Date): string {
  const { start, end } = slot(now);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: TITLE,
    dates: `${start}/${end}`,
    details: details(),
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

/** The same reminder as an iCalendar file, for Apple Calendar, Outlook and the rest. */
export function reminderIcs(now: Date): string {
  const { start, end } = slot(now);
  const text = (s: string) => s.replace(/[;,]/g, "\\$&");
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, "");
  return (
    [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Rewind//Reminder//EN",
      "BEGIN:VEVENT",
      `UID:${stamp}@rewind`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${text(TITLE)}`,
      `DESCRIPTION:${text(details())}`,
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${text(TITLE)}`,
      "TRIGGER:PT0S",
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR",
    ]
      // The format caps lines at 75 bytes; a longer one continues after a space.
      .map((line) => line.replace(/.{70}(?=.)/g, "$&\r\n "))
      .join("\r\n") + "\r\n"
  );
}

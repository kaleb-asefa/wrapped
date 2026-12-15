import { CalendarPlus } from "lucide-react";
import { useEffect, useState } from "react";

import { downloadBlob } from "@/lib/download";
import { googleCalendarUrl, REMIND_DAYS, reminderIcs } from "@/lib/reminder";

const LINK = "font-semibold text-foreground underline underline-offset-4 hover:text-primary";

/** Puts "your data should be ready" in the visitor's own calendar, so nothing is stored here. */
export function ExportReminder() {
  // The date depends on the visitor's clock, which the server can't know.
  const [google, setGoogle] = useState<string>();
  useEffect(() => setGoogle(googleCalendarUrl(new Date())), []);
  return (
    <div className="mt-3 text-sm text-muted-foreground">
      <div className="flex items-center gap-1.5">
        <CalendarPlus className="size-4 text-primary" /> Remind me in {REMIND_DAYS} days
      </div>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        <a href={google} target="_blank" rel="noopener noreferrer" className={LINK}>
          Google Calendar
        </a>
        <button
          type="button"
          onClick={() =>
            downloadBlob(
              new Blob([reminderIcs(new Date())], { type: "text/calendar" }),
              "rewind-reminder.ics",
            )
          }
          className={LINK}
        >
          Apple / Outlook
        </button>
      </div>
    </div>
  );
}

import { createFileRoute } from "@tanstack/react-router";

import { AppShell } from "@/components/app-shell";
import { ErrorBlock, Loading } from "@/components/kit";
import { ShareDeck } from "@/components/share-deck";
import { usePeriod, useSession } from "@/lib/session";

export const Route = createFileRoute("/wrapped")({
  head: () => ({ meta: [{ title: "Your Wrapped — Rewind" }] }),
  ssr: false,
  component: () => (
    <AppShell>
      <Wrapped />
    </AppShell>
  ),
});

function Wrapped() {
  const { period, label, mode } = usePeriod();
  const { data, error } = useSession();
  if (error) return <ErrorBlock error={error} />;
  if (!data) return <Loading className="min-h-[60vh]" label="Wrapping up your listening…" />;
  return <ShareDeck period={period} mode={mode} label={label} years={data.years} />;
}

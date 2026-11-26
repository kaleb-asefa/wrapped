import { createFileRoute } from "@tanstack/react-router";

import { AppShell } from "@/components/app-shell";
import { EntityPage } from "@/components/entity-page";

export const Route = createFileRoute("/track/$id")({
  head: () => ({ meta: [{ title: "Track — WrappedLab" }] }),
  ssr: false,
  component: TrackPage,
});

function TrackPage() {
  const { id } = Route.useParams();
  return (
    <AppShell>
      <EntityPage key={id} kind="track" id={id} />
    </AppShell>
  );
}

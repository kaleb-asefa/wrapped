import { createFileRoute } from "@tanstack/react-router";

import { AppShell } from "@/components/app-shell";
import { EntityPage } from "@/components/entity-page";

export const Route = createFileRoute("/artist/$id")({
  head: () => ({ meta: [{ title: "Artist — WrappedLab" }] }),
  ssr: false,
  component: ArtistPage,
});

function ArtistPage() {
  const { id } = Route.useParams();
  return (
    <AppShell>
      <EntityPage key={id} kind="artist" id={id} />
    </AppShell>
  );
}

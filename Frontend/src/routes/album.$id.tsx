import { createFileRoute } from "@tanstack/react-router";

import { AppShell } from "@/components/app-shell";
import { EntityPage } from "@/components/entity-page";

export const Route = createFileRoute("/album/$id")({
  head: () => ({ meta: [{ title: "Album — WrappedLab" }] }),
  ssr: false,
  component: AlbumPage,
});

function AlbumPage() {
  const { id } = Route.useParams();
  return (
    <AppShell>
      <EntityPage key={id} kind="album" id={id} />
    </AppShell>
  );
}

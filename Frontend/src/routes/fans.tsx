import { createFileRoute } from "@tanstack/react-router";

import { AppShell, PageTitle } from "@/components/app-shell";
import { FansPage } from "@/components/fans";

export const Route = createFileRoute("/fans")({
  head: () => ({ meta: [{ title: "Fans — Rewind" }] }),
  ssr: false,
  component: () => (
    <AppShell>
      <PageTitle
        title="Fans"
        kicker="All time"
        sub="Where you rank among other Rewind fans of your artists"
      />
      <FansPage />
    </AppShell>
  ),
});

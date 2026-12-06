import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { AppShell, PageTitle } from "@/components/app-shell";
import { Empty, ErrorBlock, InfoTip, Panel, Segmented, SkeletonGrid } from "@/components/kit";
import { Headline, PickedList, SlopeChart, TasteSection, WEIGHTS } from "@/components/played";
import { useApi, type PlayedData, type PlayedTaste } from "@/lib/api";
import { CLOSING_LINE, nothingMoved, tasteVerdicts } from "@/lib/played";
import { usePeriod } from "@/lib/session";

export const Route = createFileRoute("/played")({
  head: () => ({ meta: [{ title: "Picked vs Played — Rewind" }] }),
  ssr: false,
  component: () => (
    <AppShell>
      <Played />
    </AppShell>
  ),
});

type Kind = PlayedData["kind"];

function Played() {
  const { period, label } = usePeriod();
  const [kind, setKind] = useState<Kind>("tracks");
  const { data, error, isLoading } = useApi<PlayedData>("/api/played", { period, kind });
  const taste = useApi<PlayedTaste>("/api/played/taste", { period });
  const verdicts = taste.data ? tasteVerdicts(taste.data) : null;
  const noun = kind === "artists" ? "artists" : "songs";

  return (
    <div className="space-y-6">
      <PageTitle
        title="Picked vs Played"
        kicker={label}
        sub={
          <span className="inline-flex items-center gap-2">
            What you started yourself, next to what played.
            <InfoTip>{WEIGHTS}</InfoTip>
          </span>
        }
        action={
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              { value: "tracks", label: "Songs" },
              { value: "artists", label: "Artists" },
            ]}
          />
        }
      />
      {error ? (
        <ErrorBlock error={error} />
      ) : isLoading || !data ? (
        <SkeletonGrid n={4} />
      ) : !data.slope.length ? (
        <Empty>Nothing played in this period.</Empty>
      ) : (
        <>
          <Headline fav={data.favourite} kind={kind} />
          <Panel
            title={`Your top 10 ${noun}, raw and weighted`}
            sub="Green rose when weighted, red dropped. Below the line: outside that top 10."
            info={WEIGHTS}
          >
            <SlopeChart rows={data.slope} />
          </Panel>
          <div className="grid gap-6 lg:grid-cols-2">
            <PickedList
              title="Carried by shuffle"
              sub={`Among your most played ${noun}, the ones you started least`}
              rows={data.shuffle_carried}
              kind={kind}
            />
            <PickedList
              title="Your real go-tos"
              sub={`The ${noun} you start yourself most often`}
              rows={data.go_tos}
              kind={kind}
            />
          </div>
          {taste.error ? (
            <ErrorBlock error={taste.error} />
          ) : taste.data && verdicts ? (
            <TasteSection taste={taste.data} verdicts={verdicts} />
          ) : (
            <SkeletonGrid n={4} />
          )}
          {verdicts && nothingMoved(data.slope, Object.values(verdicts)) && (
            <p className="py-6 text-center font-serif text-2xl text-muted-foreground italic">
              {CLOSING_LINE}
            </p>
          )}
        </>
      )}
    </div>
  );
}

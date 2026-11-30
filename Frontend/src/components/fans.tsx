import { Link } from "@tanstack/react-router";
import { useState, type FormEvent, type ReactNode } from "react";

import { EntityRow, ErrorBlock, Loading, Panel } from "@/components/kit";
import { standing, useFanBoard, useFanMe, useFanRanks, useSetFan, type FanRow } from "@/lib/fans";
import { fmt, hours } from "@/lib/format";
import { cn } from "@/lib/utils";

const METHOD =
  "Only people who joined the fan rankings are counted, by all-time hours on the artist. Ties go to whoever joined first. A history with a day of more than 24 hours of listening (offline plays aside) can't be ranked.";

const button =
  "rounded-full px-4 py-2 text-sm font-semibold transition disabled:opacity-50 disabled:pointer-events-none";

/** The artist page's board: the top 10, plus your own row when you're further down. */
export function TopFansPanel({ artist }: { artist: string }) {
  const me = useFanMe();
  const board = useFanBoard(artist);
  const b = board.data;
  return (
    <Panel
      title="Top fans on Rewind"
      sub="All-time hours"
      info={METHOD}
      className="lg:col-span-2"
      action={
        b?.you && (
          <span className="text-sm font-bold text-primary">
            {standing(b.you.rank, b.total, b.you.top_share)}
          </span>
        )
      }
    >
      {board.error ? (
        <ErrorBlock error={board.error} />
      ) : !b || !me.data ? (
        <Loading />
      ) : (
        <>
          {b.total === 1 && b.you ? (
            <p className="text-sm text-muted-foreground">
              You're the only fan of {b.artist} on Rewind so far.
            </p>
          ) : b.total > 0 ? (
            <>
              <Columns items={b.top} render={(f) => <FanLine key={f.rank} f={f} />} />
              {b.you && b.you.rank > b.top.length && (
                <div className="mt-2 border-t border-border pt-2 sm:w-1/2 sm:pr-3">
                  <FanLine f={{ ...b.you, nickname: me.data.nickname ?? "You", you: true }} />
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Nobody in the fan rankings has played {b.artist} yet.
            </p>
          )}
          {!me.data.joined && (
            <p className="mt-4 text-sm text-muted-foreground">
              <Link to="/fans" className="font-semibold text-primary hover:underline">
                Join the fan rankings
              </Link>{" "}
              to see where you stand.
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

function FanLine({ f }: { f: Pick<FanRow, "rank" | "nickname" | "hours" | "you"> }) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-2xl p-2",
        f.you && "bg-primary/10 font-semibold text-primary",
      )}
    >
      <span className="w-6 text-right font-mono text-sm font-bold text-muted-foreground tabular-nums">
        {f.rank}
      </span>
      <span className="min-w-0 flex-1 truncate">
        {f.nickname}
        {f.you && " (you)"}
      </span>
      <span className="text-sm tabular-nums">{hours(f.hours * 60)} h</span>
    </div>
  );
}

/** The /fans page: join, rename or leave, and every artist you're ranked for. */
export function FansPage() {
  const me = useFanMe();
  if (me.error) return <ErrorBlock error={me.error} />;
  if (!me.data) return <Loading />;
  return me.data.joined ? (
    <div className="space-y-6">
      <Membership nickname={me.data.nickname ?? ""} />
      <YourRanks />
    </div>
  ) : (
    <Panel title="Join the fan rankings" info={METHOD}>
      <p className="max-w-2xl text-sm text-muted-foreground">
        Pick a nickname to see where you rank among other Rewind fans of every artist you play.
        Others will see your nickname and your all-time hours per artist. Nothing else from your
        history is shared, and leaving removes you straight away.
      </p>
      <NicknameForm submitLabel="Join" className="mt-5" />
    </Panel>
  );
}

function Membership({ nickname }: { nickname: string }) {
  const [renaming, setRenaming] = useState(false);
  const leave = useSetFan();
  return (
    <Panel
      title={
        <>
          You're in as <span className="text-primary">{nickname}</span>
        </>
      }
      sub="Your hours update each time you upload."
      action={
        !renaming && (
          <div className="flex gap-2">
            <button onClick={() => setRenaming(true)} className={cn(button, "bg-secondary")}>
              Rename
            </button>
            <button
              onClick={() => leave.mutate(null)}
              disabled={leave.isPending}
              className={cn(button, "bg-secondary hover:bg-destructive/15 hover:text-destructive")}
            >
              Leave
            </button>
          </div>
        )
      }
    >
      {renaming ? (
        <NicknameForm
          initial={nickname}
          submitLabel="Save"
          onDone={() => setRenaming(false)}
          onCancel={() => setRenaming(false)}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Leaving removes your nickname and hours from every board at once.
        </p>
      )}
    </Panel>
  );
}

function NicknameForm({
  initial = "",
  submitLabel,
  onDone,
  onCancel,
  className,
}: {
  initial?: string;
  submitLabel: string;
  onDone?: () => void;
  onCancel?: () => void;
  className?: string;
}) {
  const [value, setValue] = useState(initial);
  const save = useSetFan();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(value, { onSuccess: () => onDone?.() });
  };
  return (
    <form onSubmit={submit} className={cn("flex flex-wrap items-start gap-2", className)}>
      <div>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label="Nickname"
          placeholder="Nickname"
          maxLength={20}
          className="w-64 rounded-full border border-input bg-background px-4 py-2 text-sm outline-none focus:border-primary"
        />
        {save.error && (
          <p role="alert" className="mt-2 pl-4 text-sm text-destructive">
            {save.error.message}
          </p>
        )}
      </div>
      <button
        type="submit"
        disabled={save.isPending || !value.trim()}
        className={cn(button, "bg-primary text-primary-foreground")}
      >
        {submitLabel}
      </button>
      {onCancel && (
        <button type="button" onClick={onCancel} className={cn(button, "bg-secondary")}>
          Cancel
        </button>
      )}
    </form>
  );
}

function YourRanks() {
  const ranks = useFanRanks();
  return (
    <Panel title="Where you rank" sub="Your best spots first">
      {ranks.error ? (
        <ErrorBlock error={ranks.error} />
      ) : !ranks.data ? (
        <Loading />
      ) : (
        <>
          {ranks.data.ranks.length > 0 && (
            <Columns
              items={ranks.data.ranks}
              render={(r) => (
                <EntityRow
                  key={r.artist}
                  item={{ name: r.artist, artist: r.artist, image: r.image }}
                  kind="artists"
                  compact
                  sub={`${hours(r.hours * 60)} h`}
                  right={
                    <span className="text-xs font-bold whitespace-nowrap text-primary">
                      {standing(r.rank, r.total, r.top_share)}
                    </span>
                  }
                />
              )}
            />
          )}
          <p className="mt-4 text-sm text-muted-foreground">
            {ranks.data.ranks.length === 0 &&
              "Nobody else in the rankings shares your artists yet. "}
            {ranks.data.solo > 0 &&
              `+ ${fmt(ranks.data.solo)} ${ranks.data.solo === 1 ? "artist" : "artists"} where you're the only fan so far.`}
          </p>
        </>
      )}
    </Panel>
  );
}

/** Two columns that read down, then across, so a ranked list keeps its order (1–5 | 6–10)
 *  and stays in order when the columns stack on small screens. */
function Columns<T>({ items, render }: { items: T[]; render: (item: T) => ReactNode }) {
  const half = Math.ceil(items.length / 2);
  return (
    <div className="grid gap-x-6 sm:grid-cols-2">
      <div>{items.slice(0, half).map(render)}</div>
      <div>{items.slice(half).map(render)}</div>
    </div>
  );
}

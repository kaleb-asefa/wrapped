import { Link } from "@tanstack/react-router";
import { useRef, useState, type FormEvent, type ReactNode } from "react";

import { Cover, EntityRow, ErrorBlock, Loading, Panel } from "@/components/kit";
import { useApi, type Entity } from "@/lib/api";
import {
  standing,
  useFanBoard,
  useFanMe,
  useFanRanks,
  useSetAvatar,
  useSetFan,
  type FanBoard,
  type FanMe,
  type FanRank,
  type FanRow,
} from "@/lib/fans";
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
          <BoardBody b={b} me={me.data} />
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

/** A board's rows; with `podium`, the top 3 stand on a podium above the rest. */
function BoardBody({ b, me, podium }: { b: FanBoard; me: FanMe; podium?: boolean }) {
  if (b.total === 0)
    return (
      <p className="text-sm text-muted-foreground">
        Nobody in the fan rankings has played {b.artist} yet.
      </p>
    );
  if (b.total === 1 && b.you)
    return (
      <p className="text-sm text-muted-foreground">
        You're the only fan of {b.artist} on Rewind so far.
      </p>
    );
  const onPodium = podium && b.top.length >= 3;
  return (
    <>
      {onPodium && <Podium fans={b.top.slice(0, 3)} />}
      <Columns
        items={onPodium ? b.top.slice(3) : b.top}
        render={(f) => <FanLine key={f.rank} f={f} />}
      />
      {b.you && b.you.rank > b.top.length && (
        <div className="mt-2 border-t border-border pt-2 sm:w-1/2 sm:pr-3">
          <FanLine f={{ ...b.you, nickname: me.nickname ?? "You", you: true }} />
        </div>
      )}
    </>
  );
}

function FanLine({ f }: { f: FanRow }) {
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
      <Cover src={f.avatar} name={f.nickname} round className="size-8" />
      <span className="min-w-0 flex-1 truncate">
        {f.nickname}
        {f.you && " (you)"}
      </span>
      <span className="text-sm tabular-nums">{hours(f.hours * 60)} h</span>
    </div>
  );
}

/** #2 | #1 | #3, like the Charts podium. */
function Podium({ fans }: { fans: FanRow[] }) {
  return (
    <div className="mb-6 grid grid-cols-3 items-end gap-3 md:gap-6">
      {[1, 0, 2].map((i) => {
        const f = fans[i]!;
        const first = i === 0;
        return (
          <div
            key={f.rank}
            className={cn(
              "relative flex flex-col items-center rounded-3xl bg-background/40 p-4 text-center md:p-6",
              first && "pb-8 md:pb-10",
              f.you && "ring-2 ring-primary",
            )}
          >
            <span
              className={cn(
                "absolute top-3 left-3 grid size-8 place-items-center rounded-full font-black",
                first ? "bg-brand-gradient text-primary-foreground" : "bg-secondary",
              )}
            >
              {f.rank}
            </span>
            <Cover
              src={f.avatar}
              name={f.nickname}
              round
              className={cn("shadow-xl", first ? "size-24 md:size-32" : "size-16 md:size-24")}
            />
            <div className="mt-3 w-full truncate font-black md:text-lg">
              {f.nickname}
              {f.you && <span className="text-primary"> (you)</span>}
            </div>
            <div className="mt-1 text-xs font-semibold text-primary">{hours(f.hours * 60)} h</div>
          </div>
        );
      })}
    </div>
  );
}

/** The /fans page: your membership, a leaderboard for one artist at a time, your ranks. */
export function FansPage() {
  const me = useFanMe();
  const ranks = useFanRanks();
  const top = useApi<{ items: Entity[] }>("/api/top/artists", { limit: 20 });
  const [picked, setPicked] = useState<string | null>(null);
  if (me.error) return <ErrorBlock error={me.error} />;
  if (!me.data) return <Loading />;
  const shared = ranks.data?.ranks ?? [];
  // Joined fans see the boards they share, most contested first and, among equally crowded
  // ones, the artists they play most (not the best rank: that surfaced 1-hour artists whose
  // name sorts first). Anyone else browses the boards of their own top artists.
  const options = shared.length
    ? [...shared]
        .sort((a, b) => b.total - a.total || b.hours - a.hours || a.artist.localeCompare(b.artist))
        .map((r) => r.artist)
    : (top.data?.items ?? []).map((i) => i.name);
  const artist = picked ?? options[0];
  const show = (a: string) => {
    setPicked(a);
    document.getElementById("leaderboard")?.scrollIntoView?.({ behavior: "smooth" });
  };
  return (
    <div className="space-y-6">
      {me.data.joined ? <Membership me={me.data} /> : <JoinCard />}
      {artist && <Leaderboard artist={artist} options={options} onPick={setPicked} />}
      {me.data.joined && <YourRanks onPick={show} />}
    </div>
  );
}

function JoinCard() {
  return (
    <Panel title="Join the fan rankings" info={METHOD}>
      <p className="max-w-2xl text-sm text-muted-foreground">
        Pick a nickname to see where you rank among other Rewind fans of every artist you play.
        Others will see your nickname, your picture if you add one, and your all-time hours per
        artist. Nothing else from your history is shared, and leaving removes you straight away.
      </p>
      <NicknameForm submitLabel="Join" className="mt-5" />
    </Panel>
  );
}

function Leaderboard({
  artist,
  options,
  onPick,
}: {
  artist: string;
  options: string[];
  onPick: (artist: string) => void;
}) {
  const me = useFanMe();
  const board = useFanBoard(artist);
  const b = board.data;
  return (
    <div id="leaderboard" className="scroll-mt-24">
      <Panel
        title="Leaderboard"
        sub={
          b && `${fmt(b.total)} ${b.total === 1 ? "fan" : "fans"} of ${b.artist} · all-time hours`
        }
        info={METHOD}
        action={
          <select
            aria-label="Artist"
            value={artist}
            onChange={(e) => onPick(e.target.value)}
            className="max-w-64 rounded-full border-0 bg-secondary px-4 py-2 text-sm font-semibold outline-none"
          >
            {!options.includes(artist) && <option value={artist}>{artist}</option>}
            {options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        }
      >
        {board.error ? (
          <ErrorBlock error={board.error} />
        ) : !b || !me.data ? (
          <Loading />
        ) : (
          <BoardBody b={b} me={me.data} podium />
        )}
      </Panel>
    </div>
  );
}

function Membership({ me }: { me: FanMe }) {
  const nickname = me.nickname ?? "";
  const [renaming, setRenaming] = useState(false);
  const leave = useSetFan();
  const avatar = useSetAvatar();
  const file = useRef<HTMLInputElement>(null);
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
      <div className="flex flex-wrap items-center gap-4">
        <Cover src={me.avatar} name={nickname} round className="size-16" />
        <div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => file.current?.click()}
              disabled={avatar.isPending}
              className={cn(button, "bg-secondary")}
            >
              {me.avatar ? "Change photo" : "Add a photo"}
            </button>
            {me.avatar && (
              <button
                onClick={() => avatar.mutate(null)}
                disabled={avatar.isPending}
                className={cn(button, "bg-secondary")}
              >
                Remove photo
              </button>
            )}
          </div>
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="Profile picture"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) avatar.mutate(f);
              e.target.value = "";
            }}
          />
          {avatar.error && (
            <p role="alert" className="mt-2 pl-4 text-sm text-destructive">
              {avatar.error.message}
            </p>
          )}
        </div>
      </div>
      {renaming ? (
        <NicknameForm
          initial={nickname}
          submitLabel="Save"
          className="mt-5"
          onDone={() => setRenaming(false)}
          onCancel={() => setRenaming(false)}
        />
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          Leaving removes your nickname, picture and hours from every board at once.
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

const RANKS_SHOWN = 20;

function YourRanks({ onPick }: { onPick: (artist: string) => void }) {
  const ranks = useFanRanks();
  const [all, setAll] = useState(false);
  return (
    <Panel title="Where you rank" sub="Your best spots first. Pick one to see its leaderboard.">
      {ranks.error ? (
        <ErrorBlock error={ranks.error} />
      ) : !ranks.data ? (
        <Loading />
      ) : (
        <>
          {ranks.data.ranks.length > 0 && (
            <Columns
              items={all ? ranks.data.ranks : ranks.data.ranks.slice(0, RANKS_SHOWN)}
              render={(r: FanRank) => (
                <EntityRow
                  key={r.artist}
                  item={{ name: r.artist, artist: r.artist, image: r.image }}
                  kind="artists"
                  compact
                  sub={`${hours(r.hours * 60)} h`}
                  right={
                    <button
                      onClick={() => onPick(r.artist)}
                      className="rounded-full px-2 py-1 text-xs font-bold whitespace-nowrap text-primary transition hover:bg-primary/15"
                    >
                      {standing(r.rank, r.total, r.top_share)}
                    </button>
                  }
                />
              )}
            />
          )}
          {!all && ranks.data.ranks.length > RANKS_SHOWN && (
            <button onClick={() => setAll(true)} className={cn(button, "mt-3 bg-secondary")}>
              Show all {fmt(ranks.data.ranks.length)}
            </button>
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

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { UploadCloud, BarChart3, Clock, Sparkles, FileJson, Loader2 } from "lucide-react";
import { Logo, ThemeToggle } from "@/components/theme-toggle";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "WrappedLab — Analyze your Spotify streaming history" },
      {
        name: "description",
        content:
          "Drop your Spotify Extended Streaming History and get top artists, tracks, charts and listening habits.",
      },
      { property: "og:title", content: "WrappedLab — Analyze your Spotify streaming history" },
      {
        property: "og:description",
        content: "Your full Spotify history, turned into beautiful insights.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [files, setFiles] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const handle = (list: FileList | null) => {
    if (!list?.length) return;
    setFiles(Array.from(list).map((f) => f.name));
    setBusy(true);
    setTimeout(() => navigate({ to: "/dashboard" }), 1800);
  };

  return (
    <div className="min-h-screen bg-hero">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Logo />
        <ThemeToggle />
      </header>
      <main className="mx-auto max-w-6xl px-6 pb-24 pt-10">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground">
            <Sparkles className="size-3" /> Every stream since day one
          </span>
          <h1 className="mt-6 text-5xl font-black leading-[1.05] tracking-tight md:text-7xl">
            Your Spotify life,
            <br />
            <span className="text-brand-gradient">fully decoded.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-muted-foreground">
            Upload your Extended Streaming History and get far more than Wrapped — years of top
            artists, habits, heatmaps and quirks.
          </p>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            handle(e.dataTransfer.files);
          }}
          onClick={() => !busy && input.current?.click()}
          className={`mx-auto mt-12 max-w-2xl cursor-pointer rounded-3xl border-2 border-dashed bg-card/70 p-10 text-center backdrop-blur transition ${drag ? "scale-[1.02] border-primary shadow-glow" : "border-border hover:border-primary"}`}
        >
          <input
            ref={input}
            type="file"
            multiple
            accept=".json,.zip"
            className="hidden"
            onChange={(e) => handle(e.target.files)}
          />
          {busy ? (
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="size-10 animate-spin text-primary" />
              <p className="font-semibold">
                Crunching {files.length} file{files.length > 1 ? "s" : ""}…
              </p>
              <p className="text-sm text-muted-foreground">{files.slice(0, 3).join(", ")}</p>
            </div>
          ) : (
            <>
              <div className="mx-auto grid size-16 place-items-center rounded-full bg-brand-gradient text-primary-foreground shadow-glow">
                <UploadCloud className="size-7" />
              </div>
              <p className="mt-5 text-xl font-bold">
                Drop your Streaming_History_Audio_*.json files
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                or click to browse · JSON or ZIP · processed in your browser
              </p>
            </>
          )}
        </div>
        <div className="mt-6 text-center">
          <button
            onClick={() => navigate({ to: "/dashboard" })}
            className="rounded-full bg-primary px-7 py-3 font-bold text-primary-foreground transition hover:scale-105 shadow-glow"
          >
            Try with demo data
          </button>
        </div>

        <div className="mt-20 grid gap-4 md:grid-cols-3">
          {[
            {
              icon: BarChart3,
              t: "40+ insights",
              d: "Top artists, tracks, albums, genres, skip rates and more.",
            },
            {
              icon: Clock,
              t: "Every hour mapped",
              d: "Heatmaps of when you listen — by hour, day and year.",
            },
            {
              icon: FileJson,
              t: "How to get your data",
              d: "Spotify → Account → Privacy → Request Extended streaming history.",
            },
          ].map(({ icon: I, t, d }) => (
            <div key={t} className="rounded-2xl bg-card p-6 transition hover:bg-elevated">
              <I className="size-6 text-primary" />
              <h3 className="mt-4 font-bold">{t}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{d}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}

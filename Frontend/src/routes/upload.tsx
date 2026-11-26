import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  CheckCircle2,
  FileArchive,
  FileJson,
  Info,
  Loader2,
  PlayCircle,
  Trash2,
  TriangleAlert,
  UploadCloud,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Logo, ThemeToggle } from "@/components/theme-toggle";
import { api, apiUrl, sessionId, type SessionInfo } from "@/lib/api";
import { date, fmt } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/upload")({
  validateSearch: (s: Record<string, unknown>): { demo?: number } => (s.demo ? { demo: 1 } : {}),
  head: () => ({ meta: [{ title: "Upload your Spotify data — WrappedLab" }] }),
  ssr: false,
  component: UploadPage,
});

interface UploadResult {
  files: string[];
  skipped_files: string[];
  rows_read: number;
  rows_added: number;
  session: SessionInfo;
}

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function classify(name: string) {
  const n = name.toLowerCase();
  if (n.endsWith(".zip")) return "zip";
  if (!n.endsWith(".json")) return "unsupported";
  if (n.includes("video")) return "video";
  if (n.includes("streaming_history") || n.includes("streaminghistory") || n.includes("endsong"))
    return "ok";
  return "unknown";
}

function uploadWithProgress(files: File[], replace: boolean, onProgress: (p: number) => void) {
  return new Promise<UploadResult>((resolve, reject) => {
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    form.append("tz", tz());
    form.append("replace", String(replace));
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/api/upload"));
    xhr.setRequestHeader("X-Session", sessionId());
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      const body = JSON.parse(xhr.responseText || "{}");
      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else reject(new Error(body.detail ?? `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () =>
      reject(new Error("Can't reach the WrappedLab API. Is the backend running?"));
    xhr.send(form);
  });
}

function UploadPage() {
  const { demo } = Route.useSearch();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: session } = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState<null | "upload" | "demo">(null);
  const [progress, setProgress] = useState(0);
  const [replace, setReplace] = useState(true);
  const [result, setResult] = useState<UploadResult | null>(null);

  const add = (list: FileList | File[] | null) => {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list)) {
      if (!next.some((x) => x.name === f.name && x.size === f.size)) next.push(f);
    }
    setFiles(next);
  };

  const finish = async (msg: string) => {
    qc.clear();
    await qc.invalidateQueries();
    toast.success(msg);
    navigate({ to: "/overview" });
  };

  const analyze = async () => {
    const usable = files.filter((f) => ["ok", "zip", "unknown"].includes(classify(f.name)));
    if (!usable.length) {
      toast.error("Add your Streaming_History_Audio_*.json files or the .zip first.");
      return;
    }
    setBusy("upload");
    setProgress(0);
    try {
      const r = await uploadWithProgress(usable, replace, setProgress);
      setResult(r);
      await finish(
        `Imported ${fmt(r.rows_added)} plays from ${r.files.length} file${r.files.length > 1 ? "s" : ""}.`,
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const loadDemo = async () => {
    setBusy("demo");
    try {
      const form = new FormData();
      form.append("tz", tz());
      await api("/api/demo", { method: "POST", body: form });
      await finish("Demo library loaded: 3 years of listening.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const wipe = async () => {
    if (!confirm("Delete all of your uploaded listening data from the server?")) return;
    await api("/api/session", { method: "DELETE" });
    qc.clear();
    await qc.invalidateQueries();
    toast.success("Your data was deleted.");
  };

  const started = useRef(false);
  useEffect(() => {
    if (demo && !started.current) {
      started.current = true;
      void loadDemo();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo]);

  const totalSize = files.reduce((a, f) => a + f.size, 0);

  return (
    <div className="min-h-screen bg-app">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link to="/">
          <Logo />
        </Link>
        <div className="flex items-center gap-2">
          {session?.loaded && (
            <Link
              to="/overview"
              className="rounded-full bg-secondary px-4 py-2 text-sm font-semibold"
            >
              Dashboard
            </Link>
          )}
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-6 px-6 pt-6 pb-24 lg:grid-cols-[1fr_1.3fr]">
        <section className="space-y-4">
          <h1 className="text-4xl font-black tracking-tight">Import your history</h1>
          <p className="text-muted-foreground">
            Drop the <b className="text-foreground">.zip</b> Spotify emailed you, or the individual{" "}
            <code className="rounded bg-secondary px-1.5 py-0.5 text-xs">
              Streaming_History_Audio_*.json
            </code>{" "}
            files. Older{" "}
            <code className="rounded bg-secondary px-1.5 py-0.5 text-xs">
              StreamingHistory_music_*.json
            </code>{" "}
            account exports work too.
          </p>
          <div className="glass space-y-3 rounded-3xl p-5 text-sm">
            <div className="flex gap-3">
              <Info className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>
                Times are converted to your timezone (
                <b>{typeof window !== "undefined" ? tz() : ""}</b>) so the listening clock matches
                your day.
              </span>
            </div>
            <div className="flex gap-3">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-chart-3" />
              <span>
                Video history files are skipped automatically. They don't hold music plays.
              </span>
            </div>
            <div className="flex gap-3">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>Re-uploading is safe: duplicate plays are detected and ignored.</span>
            </div>
          </div>

          {session?.loaded && (
            <div className="glass rounded-3xl p-5">
              <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Currently loaded
              </div>
              <div className="mt-2 text-2xl font-black">{fmt(session.plays)} plays</div>
              <div className="text-sm text-muted-foreground">
                {date(session.first)} → {date(session.last)}
                {session.source === "demo" && " · demo library"}
              </div>
              <button
                onClick={wipe}
                className="mt-4 flex items-center gap-2 text-sm font-semibold text-destructive hover:underline"
              >
                <Trash2 className="size-4" /> Delete my data
              </button>
            </div>
          )}

          <button
            onClick={loadDemo}
            disabled={!!busy}
            className="glass flex w-full items-center gap-4 rounded-3xl p-5 text-left transition hover:bg-elevated disabled:opacity-60"
          >
            <span className="grid size-12 place-items-center rounded-2xl bg-chart-5/20 text-chart-5">
              {busy === "demo" ? (
                <Loader2 className="size-6 animate-spin" />
              ) : (
                <PlayCircle className="size-6" />
              )}
            </span>
            <span>
              <span className="block font-bold">
                {busy === "demo" ? "Generating demo library…" : "No export yet? Try the demo"}
              </span>
              <span className="text-sm text-muted-foreground">
                3 years of realistic listening, every feature unlocked
              </span>
            </span>
          </button>
        </section>

        <section className="glass flex flex-col rounded-[2rem] p-5">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              add(e.dataTransfer.files);
            }}
            onClick={() => !busy && input.current?.click()}
            className={cn(
              "grid cursor-pointer place-items-center rounded-3xl border-2 border-dashed p-10 text-center transition",
              files.length ? "min-h-48" : "min-h-80 flex-1",
              drag
                ? "scale-[1.01] border-primary bg-primary/5"
                : "border-border hover:border-primary/60",
            )}
          >
            <input
              ref={input}
              type="file"
              multiple
              accept=".json,.zip,application/json,application/zip"
              className="hidden"
              onChange={(e) => {
                add(e.target.files);
                e.target.value = "";
              }}
            />
            <div>
              <motion.div
                animate={drag ? { scale: 1.15, rotate: -6 } : { scale: 1, rotate: 0 }}
                className="mx-auto grid size-16 place-items-center rounded-full bg-brand-gradient text-primary-foreground shadow-glow"
              >
                <UploadCloud className="size-7" />
              </motion.div>
              <p className="mt-5 text-xl font-bold">Drop files here or click to browse</p>
              <p className="mt-1 text-sm text-muted-foreground">JSON or ZIP · up to 500 MB</p>
            </div>
          </div>

          {files.length > 0 && (
            <div className="mt-5 flex flex-1 flex-col">
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-semibold">
                  {files.length} file{files.length > 1 ? "s" : ""} ·{" "}
                  {(totalSize / 1024 / 1024).toFixed(1)} MB
                </span>
                <button
                  onClick={() => setFiles([])}
                  className="text-muted-foreground hover:text-foreground"
                >
                  Clear
                </button>
              </div>
              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {files.map((f, i) => {
                  const c = classify(f.name);
                  return (
                    <div
                      key={f.name + f.size}
                      className="flex items-center gap-3 rounded-2xl bg-background/50 p-3"
                    >
                      {c === "zip" ? (
                        <FileArchive className="size-5 text-chart-3" />
                      ) : (
                        <FileJson
                          className={cn(
                            "size-5",
                            c === "ok" ? "text-primary" : "text-muted-foreground",
                          )}
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{f.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {(f.size / 1024).toFixed(0)} KB
                          {c === "video" && " · video history, will be skipped"}
                          {c === "unsupported" && " · not a JSON/ZIP file"}
                          {c === "unknown" && " · we'll check its contents"}
                        </div>
                      </div>
                      <button
                        onClick={() => setFiles(files.filter((_, j) => j !== i))}
                        className="text-muted-foreground hover:text-destructive"
                        aria-label="Remove file"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
              {session?.loaded && (
                <label className="mt-4 flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={replace}
                    onChange={(e) => setReplace(e.target.checked)}
                    className="accent-[var(--primary)]"
                  />
                  Replace currently loaded data (untick to merge)
                </label>
              )}
              <button
                onClick={analyze}
                disabled={!!busy}
                className="mt-4 flex items-center justify-center gap-2 rounded-full bg-primary py-3.5 font-bold text-primary-foreground shadow-glow transition hover:scale-[1.01] disabled:opacity-70"
              >
                {busy === "upload" ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {progress < 1 ? `Uploading ${(progress * 100).toFixed(0)}%` : "Analyzing…"}
                  </>
                ) : (
                  "Analyze my listening"
                )}
              </button>
              {result && (
                <p className="mt-3 text-center text-sm text-muted-foreground">
                  Added {fmt(result.rows_added)} plays · skipped {result.skipped_files.length}{" "}
                  file(s)
                </p>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

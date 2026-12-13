import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { BuiltBy } from "@/components/contact";
import { Kicker } from "@/components/kit";
import { Logo, ThemeToggle } from "@/components/theme-toggle";

export const Route = createFileRoute("/privacy")({
  head: () => ({ meta: [{ title: "Privacy — Rewind" }] }),
  component: PrivacyPage,
});

// Every statement here describes what the code does. Change it together with the import
// (ingest.py), the lookups (enrich.py, images.py, previews.py), expiry or fan rankings.
function PrivacyPage() {
  return (
    <div className="min-h-screen bg-app">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link to="/">
          <Logo />
        </Link>
        <ThemeToggle />
      </header>
      <main className="mx-auto max-w-2xl px-6 pt-6 pb-24">
        <Kicker>Privacy</Kicker>
        <h1 className="mt-4 font-display text-5xl leading-[0.95] tracking-tight md:text-6xl">
          What happens to your data<span className="text-primary">.</span>
        </h1>
        <p className="mt-6 text-lg">
          Rewind has no accounts, ads or analytics. Your history is used to make your pages, and you
          can delete it at any time.
        </p>

        <Section title="What is stored">
          <p>
            For each play in your export: the time, how long it played, the song, artist and album
            (or podcast or audiobook), the type of device, the country, how the play started and
            ended, and whether it was shuffled, skipped, offline or in a private session.
          </p>
          <p>
            Rewind doesn't ask for your name, email or Spotify login. Spotify's files also contain
            IP addresses; those are not imported. The files themselves are removed once the import
            finishes.
          </p>
        </Section>

        <Section title="How Rewind knows it's you">
          <p>
            Your browser keeps a random ID that opens your history. If you clear your browser's data
            or switch device, upload your export again.
          </p>
        </Section>

        <Section title="When it is deleted">
          <p>
            About 30 days after your last visit. To delete it now, use <b>Delete my data</b> on the{" "}
            <Link to="/upload" className="font-semibold text-primary underline underline-offset-4">
              upload page
            </Link>
            , in the browser you uploaded from.
          </p>
        </Section>

        <Section title="What other people see">
          <p>
            Nothing, unless you join the fan rankings. Then other visitors see your nickname, your
            picture if you add one, and your all-time hours per artist. Leaving the rankings removes
            them.
          </p>
        </Section>

        <Section title="Other services">
          <p>
            To find genres, covers and audio details, the server looks up songs, artists and albums
            at Spotify, Deezer, ReccoBeats and MusicBrainz. It doesn't tell them who played a song
            or when. These public details are kept to speed up later lookups.
          </p>
          <p>
            Covers and fonts load straight from Spotify, Deezer and Google, and song previews can
            too, so those companies see your IP address, as with any website.
          </p>
        </Section>

        <Section title="Server logs">
          <p>
            The server logs technical details, such as IP addresses and the pages requested, to keep
            the site working.
          </p>
        </Section>

        <Section title="Questions">
          <p>Ask about your data, or anything else, on Telegram or by email.</p>
          <p>
            <BuiltBy />
          </p>
        </Section>

        <p className="mt-12 text-sm text-muted-foreground">
          Rewind is not affiliated with Spotify.
        </p>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10 space-y-3 text-muted-foreground">
      <h2 className="text-xl font-bold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

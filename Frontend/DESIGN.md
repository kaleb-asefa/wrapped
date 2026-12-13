# Rewind design guide

How Rewind presents a long, detailed analysis without feeling dense. The aim: keep every
number Rewind computes, and make each page calm enough to read. Detail is never removed to
reduce density; it moves to where it is needed (tooltips, expandable rows, entity pages).

## Principles

1. **Overview first, zoom and filter, details on demand.** Each page starts with the few
   facts that matter most. Deeper numbers live one step away: a tooltip, a "show more", an
   entity page. Never add a card when a tooltip will do.
2. **Lead with the finding, then show the evidence.** A section's headline is what the data
   says ("Restless", "You skip 43% of tracks"), not the chart's name ("Skip rate"). The
   chart sits under or beside it as proof.
3. **Size means importance.** Every chapter has one main visual at full width, with two or
   three supporting ones smaller. Equal-sized cards in a grid tell the eye nothing is more
   important than anything else.
4. **Colour carries meaning, never decoration.** See [Colour](#colour).
5. **Group with whitespace and headings, not boxes.** Use a card only when its contents must
   read as one unit (a ranked list, a chart and its legend). No icon on every card title.
6. **No half-empty cards.** If a card holds one number or one pill, it becomes an inline
   stat in the section's finding, not its own box. Empty data gets an honest one-line empty
   state, or the block is hidden.
7. **Precision without clutter.** Prefer small multiples and sparklines to extra charts.
   Axes show values when a reader would compare them; exact figures go in tooltips.

## Layout

- Content width: max `1200px` for reading pages; Charts tables may go to `1280px`.
- At most **two** columns for charts on desktop. Three columns only for short stat tiles.
- Vertical rhythm: `48–64px` between chapters, `24–32px` between sections in a chapter.
- Body text 15–16px; finding headlines 28–40px; numbers in stat tiles 24–32px.
- The photo hero belongs to the landing page and the Wrapped story. Data pages (Overview,
  Explore, Charts, entity pages, Compare) get a short, quiet header: kicker, serif title,
  one line of context. No full-bleed photo behind data.

## Colour

| Role               | Token                             | Use                                                                          |
| ------------------ | --------------------------------- | ---------------------------------------------------------------------------- |
| You / the subject  | `--chart-1` / `--primary` (green) | the data series being described, highlights, the current selection           |
| Context            | `--chart-5` / `--muted` (grey)    | comparison series, other bars, baselines, gridlines                          |
| Second series      | `--chart-2` (blue)                | only when two series are plotted together (e.g. you vs. a friend in Compare) |
| Warning / negative | `--chart-4` (red)                 | skips, drops in rank, negative deltas                                        |
| Categorical        | `--chart-1..4`                    | only for real categories that must be told apart (mood quadrants)            |

- Every heatmap uses one sequential green scale, on every page.
- A single-series bar or line chart is green, or grey with the peak in green. Never blue,
  orange or grey "just to vary it".
- Never encode the same meaning with two colours on different pages.

## Section anatomy (card grid)

Explore chapters, entity pages and the Overview use a **card grid** (chosen over a
"finding row" layout on 2026-11-29):

```
┌──────────────────────────────────────────────────────────────────────┐
│ Main visual of the chapter (spans both columns)                      │
└──────────────────────────────────────────────────────────────────────┘
┌──────────────────────────────────┐ ┌─────────────────────────────────┐
│ Title                        (?) │ │ Title                       (?) │
│ FINDING (one word or number)     │ │ FINDING                         │
│ one-line context                 │ │ one-line context                │
│ evidence: chart or list          │ │ evidence: chart or list         │
└──────────────────────────────────┘ └─────────────────────────────────┘
```

- At most two columns (`lg:grid-cols-2`). The chapter's main visual comes first and spans
  both. Stat tiles are the only thing that may sit three or more to a row.
- A card has a title (no icon), an optional one-line subtitle and an optional `(?)` info
  tip. When the card has a finding, it comes first, as a big word or number, before the
  chart.
- Every card holds a chart or a list. A lone number, word or pill is not a card: it becomes a
  small stat inside the card it belongs to.
- Cards in the same row should hold similar amounts of content; merge or re-pair cards
  rather than leaving one half empty.
- Methodology goes behind the `(?)` info tip, never in the body copy.

## Pages

### Overview (`/overview`)

Answers "what does my listening look like?" within the first screen. It is a summary: each
fact appears once, and detail lives in Explore.

1. Quiet header with the period.
2. Headline stats (hours, streams, tracks, artists, active days, per day). Each tile has
   context: a sparkline of its monthly trend, plus the change vs the previous period when
   one exists.
3. **Over time** at full width, the main visual. Records sit on the line as icon markers
   with a key: peak month, biggest day, longest streak. Not numbers: numbered pins on an
   hours chart read as a ranking of the months.
4. Top artists and top tracks side by side. #1 is a larger first row with big art; then
   #2–5. Top album and top genre follow as one slim row.
5. The activity heatmap (day-level detail, one year at a time).
6. **Habits**: one line per finding (peak hour, busiest weekday, skip rate, shuffle rate),
   each linking to its Explore chapter, plus the most-skipped artist and track.
7. Links into Explore and Charts.

### Explore (`/explore`)

The long-form report. Sticky numbered chapter sidebar with scrollspy (keep it; it beats a
horizontal pill rail for 11 chapters). Each chapter follows the card grid above.
Animated pieces (bar race, rank velocity) are the main visual of Trending Over Time and get full
width; their controls stay compact and grouped.

### Charts (`/charts`)

A ranked table, not a gallery. Podium for the top 3, then dense rows: rank, art, name,
share bar, secondary metrics (share %, skip %, since date), hours and plays right-aligned.
Filters (kind, metric, Raw | Weighted, size, search) sit in one toolbar. The period comes from
the global picker only; no second period filter on the page. Weighted is the only place a
ranking re-sorts by how plays started; ▲▼ then show the move against raw, so nothing has to be
remembered. Other pages always count every play.

### Played (`/played`)

Picked vs Played: what you started yourself next to what played, both on screen at once. One
Songs | Artists toggle drives the whole page. Order: headline (most played in grey beside most
chosen in green, or one line when it's the same), the slope chart (raw rank left, weighted
right, top 10 of each; green rose, red dropped, past the top 10 under a dashed rule), "Carried
by shuffle" and "Your real go-tos" side by side (ranked by the share you picked, each row
"X of Y picked"), then "Your taste, both ways": Genres, Sound, Era and Mainstream, each
with raw in grey and weighted in green on one chart. Every card shows whether or not it moves;
its subtitle is the one change that matters, or "Same either way." under a small threshold. No time-of-day card: the user removed it.
Only when nothing moved (at most 2 of the top 10 leave it, every card the same) does the page
end on one closing line. Weights live in one (?) tip.

### Entity pages (`/artist/$id`, `/track/$id`, `/album/$id`)

This is where "details on demand" goes. Header with art and the 3–4 key stats, then
the card grid like Explore (when you play it, how it rose, related tracks).

### Wrapped share deck (`/wrapped`)

rewind-v2's share deck (`src/lib/deck/`, `components/share-deck.tsx`), whatever the page
theme. The intro and the yearly recaps keep v2's dark-and-green look (`v2.ts`): the intro is
"Your Rewind" over a 2×2 grid of the top four artists with the period underneath ("ALL-TIME
LISTENING", "2025 LISTENING"); each recap is 1920×1080 with top tiles, activity heatmap,
totals and never skipped (the latest three years on All time, the year itself on a year).
Every other card has the old Wrapped story's look: one soft diagonal gradient per card (the
old six: green, pink, amber, blue, teal, red), the serif "Rewind." logo, small letter-spaced
kickers in white/70, white names, white/70–80 for the rest, the site's address at the foot (`shareMark()`, on every shared image),
laid out in the old 432×768 CSS units and scaled onto 1080×1920. Order: intro, minutes, top
genre, top artist, top artists, song of the period, top songs, top albums, vibe, most played vs most chosen (from `/api/played`, shown only when they differ), recaps. The
preview canvas is the exported image, scaled to fit the window with its controls. It plays like a story: progress
bars on top, 6.5 s per card, stops at the last; space pauses, ← → and the side arrows move,
tapping the left third goes back and the rest goes on. "Save this" saves the card shown,
"Save all" every card (one share sheet on phones, one .zip elsewhere); exports draw at 2×.

### Compare (`/compare`)

Two series only: you in green, the other person in blue. Each card states the difference
in words.

## Copy

- Short and factual. A finding is a word or a short sentence; no hype.
- Each fact appears once per page. If the Overview shows it, Explore links to it rather than
  repeating it in another card.
- Units always shown (`h`, `min`, `plays`); round hours to one decimal below 10, whole above.

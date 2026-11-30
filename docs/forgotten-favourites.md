# Songs you forgot you loved: picking the ranking with a backtest

**Feature:** Explore → Discovery & Loyalty → "Songs you forgot you loved"
(`/api/explore/forgotten`, `Backend/app/analytics/explore.py: forgotten`).
**Data:** one listener's Spotify Extended Streaming History, 24,243 plays from Dec 2022 to Sep 2026.

## The question

A listener has hundreds of songs they once played a lot and then stopped hearing. Which
ones are worth suggesting again? A good suggestion is a song they would still enjoy. That
isn't observed directly, so the proxy is **did they play it again on their own?**

## What ships

- **Quiet songs:** played 5+ times (≥ 30 s each), with no play at all in the 90 days before
  the history ends. The real history has 424.
- **Ranking:** plain play count. Ties go to the more recent last play, then the track key.
  The top 10 are shown.
- **In the app:** a "Copy Spotify links" button. Pasting the links into a Spotify desktop
  playlist adds every song, with no login.
- **Track record:** the panel shows the rule's own backtest on the listener's history: *54% of
  songs on lists like this came back within 6 months, vs 30% of all quiet songs.*

## How the ranking was chosen

Eight ranking rules were compared, from the simplest to hand-built "love" scores. They mix
how often the song was played, on how many days and in how many months, how often the
listener picked it themselves (`clickrow` / `playbtn` rather than autoplay or shuffle), how
often it played to the end, and how often it was skipped.

**The backtest uses no information from the future.** At each month start *T*:

1. Using only plays before *T*, find the quiet songs: 5+ plays and nothing in the 90 days
   before *T*.
2. Let each rule pick its top 10.
3. Score the share of the top 10 that came back in [*T*, *T* + 180 days).
4. Skip months with fewer than 20 quiet songs.

The months are averaged, and each rule is compared with play count. Neighbouring months share
most of their follow-up window, so the 95% intervals come from a **paired moving-block
bootstrap** with 6-month blocks, not from treating months as independent.

### Results

"Came back" was defined three ways. The second and third count only plays the listener picked
themselves, so shuffle can't bring a song back by accident.

| Rule | Any play, 90 d quiet, 180 d | Picked play, 90 d, 180 d | Picked play, 60 d, 90 d |
|---|---|---|---|
| random quiet song | 30% | 11% | 8% |
| **play count** | **53%** | **30%** | **25%** |
| days played | 51% | 33% | 26% |
| plays you picked | 44% | 25% | 22% |
| days you picked it | 47% | 29% | 23% |
| months played | 53% | 28% | 20% |
| months × log plays | 55% | 34% | 24% |
| picked × finished × days | 54% | 31% | 24% |
| days × finished × not skipped | 52% | 26% | 19% |

30, 30 and 34 backtest months. For the full intervals, run the script below.

**What the numbers say**

- **Play count is about twice as good as a random pick.** It leads by 17–23 points, and none
  of the intervals come close to zero.
- **Nothing beats play count consistently.** The best alternatives lead by 2–4 points on one
  definition and trail on another. Most intervals include zero. One narrow win among 24
  comparisons is what chance alone would produce.
- **Some "smarter" signals are reliably worse.** Ranking only by the plays you picked yourself
  loses 5–9 points. One likely reason: songs played often from playlists come back through
  those playlists, and "picked" counts miss them.

**Decision:** ship play count. It is as good as anything tried, anyone can understand it, and
it needs no tuning. The extra signals didn't earn their place.

## Limitations

- **One listener.** These results say nothing about other people. Each user's panel shows its
  own backtest for that reason, and hides it when the history is too short to test (fewer
  than 3 usable months).
- **"Came back" stands in for "would still enjoy".** A song can return through shuffle or a
  playlist without a real choice, and the "picked" definitions only partly correct for that.
  A song can also be loved and never come back simply because nothing surfaced it, which is
  exactly the case this feature is for.
- **Gaps in the export.** Very little was played from Dec 2024 to May 2025. Months just
  before the gap score low for every rule, which is why the first-half and second-half
  columns differ so much. The comparison between rules is still fair, because all rules face
  the same months.
- **Small, overlapping samples.** There are about 30 months, a top 10 moves in 10-point steps,
  and the follow-up windows overlap. The bootstrap intervals are wide, so differences under
  about 5 points aren't meaningful here.

## Reproduce

```bash
cd Backend
cp data/wrapped.duckdb /tmp/bt.duckdb   # the script opens the DB read-only; copy it if a server is running
uv run python scripts/backtest_forgotten.py --db /tmp/bt.duckdb [--sid SESSION_ID]
```

The rule's own backtest is tested exactly on a hand-built history in
`Backend/tests/test_api.py::test_forgotten_track_record`.

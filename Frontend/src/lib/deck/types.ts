/** Share deck data, ported from rewind-v2's charts share deck. */

/** One entity drawn on a card; `img` is attached once its cover has loaded. */
export interface DeckItem {
  name: string;
  artist?: string | null;
  minutes?: number | null;
  streams?: number | null;
  plays?: number | null;
  /** Plays the listener started themselves (the most played vs chosen card). */
  picked?: number | null;
  /** API image path (/api/img/...). */
  image?: string | null;
  /** Spotify track id, for the song preview. */
  trackId?: string | null;
  /** The day it happened (the obsession card). */
  date?: string | null;
  img?: HTMLImageElement | null;
}

export interface HeatDay {
  date: string;
  level: number;
}

export interface Recap {
  year: number;
  heat: {
    year: number;
    active_days: number;
    total_streams: number;
    total_minutes: number;
    days: HeatDay[];
  };
  artist: DeckItem | null;
  track: DeckItem | null;
  album: DeckItem | null;
  genre: DeckItem | null;
  loyal: DeckItem | null;
}

export type Mood = "pumped" | "intense" | "chill" | "moody";

export interface DeckData {
  /** Period label from the header, e.g. "All time" or "2025". */
  label: string;
  /** Under "Your Rewind" on the intro: "ALL-TIME LISTENING", "2025 LISTENING", … */
  subtitle: string;
  /** For the minutes card. */
  totals: { activeDays: number; artists: number };
  artists: DeckItem[];
  tracks: DeckItem[];
  albums: DeckItem[];
  genres: DeckItem[];
  totalMinutes: number;
  /** Explore's mood: the quadrant holding the most listening minutes. */
  vibe: Mood | null;
  /** Most played track vs the one chosen most; null when they are the same song: then there is
   *  no difference between played and picked to show. */
  choice: { mostPlayed: DeckItem; chosen: DeckItem } | null;
  /** Plays under the first cards, before the #1 song is revealed (see `openingSong`). */
  opener: DeckItem | null;
  /** The most plays of one song in a single day; null below OBSESSION_MIN plays. */
  obsession: DeckItem | null;
  recaps: Recap[];
}

export interface Card {
  title: string;
  w: number;
  h: number;
  render: (ctx: CanvasRenderingContext2D) => void;
  /** Preview url (lib/preview) that plays while the card shows. */
  audio?: string | null;
}

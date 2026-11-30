/** Share deck data, ported from rewind-v2's charts share deck. */

/** One entity drawn on a card; `img` is attached once its cover has loaded. */
export interface DeckItem {
  name: string;
  artist?: string | null;
  minutes?: number | null;
  streams?: number | null;
  plays?: number | null;
  /** API image path (/api/img/...). */
  image?: string | null;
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

export interface DeckData {
  /** Under "Your Rewind" on the intro card, e.g. "ALL-TIME LISTENING". */
  subtitle: string;
  artists: DeckItem[];
  tracks: DeckItem[];
  albums: DeckItem[];
  genres: DeckItem[];
  totalMinutes: number;
  vibe: { energy: number; valence: number } | null;
  recaps: Recap[];
}

export interface Card {
  title: string;
  w: number;
  h: number;
  render: (ctx: CanvasRenderingContext2D) => void;
}

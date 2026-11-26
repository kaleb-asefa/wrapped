// Deterministic mock of an analyzed Spotify Extended Streaming History.
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}
let r = rng(42);

const artists = [
  ["Taylor Swift", "Pop"],
  ["The Weeknd", "R&B"],
  ["Arctic Monkeys", "Indie Rock"],
  ["Kendrick Lamar", "Hip-Hop"],
  ["Billie Eilish", "Alt Pop"],
  ["Radiohead", "Alternative"],
  ["Frank Ocean", "R&B"],
  ["Daft Punk", "Electronic"],
  ["Tame Impala", "Psychedelic"],
  ["SZA", "R&B"],
  ["Drake", "Hip-Hop"],
  ["Lana Del Rey", "Dream Pop"],
  ["Mac Miller", "Hip-Hop"],
  ["Phoebe Bridgers", "Indie Folk"],
  ["Tyler, The Creator", "Hip-Hop"],
] as const;

const tracks: [string, number][] = [
  ["Blinding Lights", 1],
  ["Do I Wanna Know?", 2],
  ["Anti-Hero", 0],
  ["HUMBLE.", 3],
  ["Pink + White", 6],
  ["The Less I Know The Better", 8],
  ["Kill Bill", 9],
  ["Creep", 5],
  ["bad guy", 4],
  ["Get Lucky", 7],
  ["Summertime Sadness", 11],
  ["Self Control", 6],
  ["505", 2],
  ["Cruel Summer", 0],
  ["Money Trees", 3],
  ["Motion Sickness", 13],
  ["See You Again", 14],
  ["Good News", 12],
  ["Starboy", 1],
  ["Let It Happen", 8],
];

const albums: [string, number][] = [
  ["After Hours", 1],
  ["AM", 2],
  ["Midnights", 0],
  ["DAMN.", 3],
  ["Blonde", 6],
  ["Currents", 8],
  ["SOS", 9],
  ["OK Computer", 5],
  ["Random Access Memories", 7],
  ["Swimming", 12],
];

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function buildStats() {
  r = rng(42);
  const topArtists = artists.map(([name, genre], i) => {
    const minutes = Math.round(9800 / (1 + i * 0.32) + r() * 300);
    return {
      rank: i + 1,
      name,
      genre,
      minutes,
      streams: Math.round(minutes / 3.4),
      uniqueTracks: Math.round(40 + r() * 160),
      firstListen: `20${18 + Math.floor(r() * 5)}-0${1 + Math.floor(r() * 9)}-1${Math.floor(r() * 9)}`,
    };
  });
  const topTracks = tracks.map(([name, a], i) => {
    const streams = Math.round(820 / (1 + i * 0.18) + r() * 30);
    return {
      rank: i + 1,
      name,
      artist: artists[a]![0],
      streams,
      minutes: Math.round(streams * (2.8 + r())),
      skipRate: +(r() * 0.25).toFixed(2),
    };
  });
  const topAlbums = albums.map(([name, a], i) => ({
    rank: i + 1,
    name,
    artist: artists[a]![0],
    minutes: Math.round(5200 / (1 + i * 0.25) + r() * 200),
  }));

  const monthly: { month: string; minutes: number; streams: number; newArtists: number }[] = [];
  for (const y of [2022, 2023, 2024, 2025])
    months.forEach((m, i) => {
      const base = 2600 + (y - 2022) * 700 + Math.sin(i / 1.9) * 800;
      const minutes = Math.round(base + r() * 900);
      monthly.push({
        month: `${m} ${String(y).slice(2)}`,
        minutes,
        streams: Math.round(minutes / 3.2),
        newArtists: Math.round(10 + r() * 55),
      });
    });

  const hourly = Array.from({ length: 24 }, (_, h) => {
    const curve = Math.exp(-((h - 9) ** 2) / 10) * 0.7 + Math.exp(-((h - 21) ** 2) / 12) + 0.08;
    return { hour: `${String(h).padStart(2, "0")}`, minutes: Math.round(curve * 5200 + r() * 400) };
  });

  const heatmap = days.map((d, di) => ({
    day: d,
    hours: Array.from({ length: 24 }, (_, h) => {
      const weekend = di >= 5;
      const peak = weekend ? 15 : 9;
      const v =
        Math.exp(-((h - peak) ** 2) / 14) * 0.7 +
        Math.exp(-((h - 22) ** 2) / 8) * (weekend ? 1 : 0.7);
      return +Math.min(1, v + r() * 0.15).toFixed(2);
    }),
  }));

  const weekday = days.map((d, i) => ({
    day: d,
    minutes: Math.round(14000 + (i >= 4 ? 5000 : 0) + r() * 3000),
  }));
  const yearly = [2019, 2020, 2021, 2022, 2023, 2024, 2025].map((y, i) => ({
    year: String(y),
    hours: Math.round(280 + i * 140 + r() * 120),
  }));

  const genres = ["Hip-Hop", "R&B", "Pop", "Indie Rock", "Electronic", "Alternative"].map((g) => ({
    genre: g,
    value: Math.round(40 + r() * 60),
  }));

  const totalMinutes = monthly.reduce((s, m) => s + m.minutes, 0);
  return {
    user: { name: "Alex", since: "2019-03-14", country: "TR" },
    summary: {
      totalMinutes,
      totalHours: Math.round(totalMinutes / 60),
      totalDays: +(totalMinutes / 1440).toFixed(1),
      totalStreams: monthly.reduce((s, m) => s + m.streams, 0),
      uniqueArtists: 2847,
      uniqueTracks: 14392,
      uniqueAlbums: 5120,
      skipRate: 0.23,
      shuffleRate: 0.61,
      offlineRate: 0.14,
      avgSessionMinutes: 47,
      longestStreakDays: 214,
      biggestDay: { date: "2024-07-19", minutes: 731 },
      firstStream: { date: "2019-03-14", track: "Do I Wanna Know?", artist: "Arctic Monkeys" },
    },
    topArtists,
    topTracks,
    topAlbums,
    monthly,
    hourly,
    heatmap,
    weekday,
    yearly,
    genres,
    platforms: [
      { name: "iOS", value: 48 },
      { name: "Desktop", value: 27 },
      { name: "Web Player", value: 11 },
      { name: "Smart Speaker", value: 9 },
      { name: "Car", value: 5 },
    ],
    endReasons: [
      { reason: "Track done", value: 58 },
      { reason: "Skipped (fwd)", value: 23 },
      { reason: "Clicked other", value: 11 },
      { reason: "Back button", value: 4 },
      { reason: "Logout / app closed", value: 4 },
    ],
    personality: [
      { title: "Night Owl", desc: "38% of your listening happens after 9 PM.", icon: "moon" },
      { title: "Loyal Fan", desc: "Your top 5 artists make up 41% of total time.", icon: "heart" },
      { title: "Explorer", desc: "You discovered 612 new artists last year.", icon: "compass" },
      {
        title: "Replay King",
        desc: "You played Blinding Lights 27 times in one day.",
        icon: "repeat",
      },
    ],
  };
}

export type Stats = ReturnType<typeof buildStats>;

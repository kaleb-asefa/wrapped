"""Deterministic, realistic demo history (3 years) so the site can be explored without an export.

It produces Extended-Streaming-History-shaped JSON and feeds it through the normal
importer, plus synthetic metadata (genres, audio features, release years) so every
chapter has something to show offline.
"""

from __future__ import annotations

import hashlib
import math
import random
from datetime import UTC, datetime, timedelta

import orjson

from . import db, ingest

# artist, genres, country, [(album, year, [tracks])], mood (valence, energy, tempo, dance, acoustic)
CATALOG = [
    (
        "The Weeknd",
        ["r&b", "synth-pop"],
        "CA",
        [
            (
                "After Hours",
                2020,
                ["Blinding Lights", "Save Your Tears", "In Your Eyes", "Heartless", "After Hours"],
            ),
            ("Starboy", 2016, ["Starboy", "I Feel It Coming", "Die For You", "Reminder"]),
        ],
        (0.45, 0.72, 118, 0.62, 0.1),
    ),
    (
        "Arctic Monkeys",
        ["indie rock", "garage rock"],
        "GB",
        [
            (
                "AM",
                2013,
                [
                    "Do I Wanna Know?",
                    "R U Mine?",
                    "Why'd You Only Call Me When You're High?",
                    "Arabella",
                    "505",
                    "Knee Socks",
                ],
            )
        ],
        (0.4, 0.75, 112, 0.52, 0.05),
    ),
    (
        "Kendrick Lamar",
        ["hip hop", "conscious hip hop"],
        "US",
        [
            ("DAMN.", 2017, ["HUMBLE.", "DNA.", "LOYALTY.", "LOVE.", "ELEMENT."]),
            ("GNX", 2024, ["squabble up", "luther", "tv off"]),
        ],
        (0.42, 0.68, 140, 0.75, 0.12),
    ),
    (
        "Billie Eilish",
        ["alt pop", "electropop"],
        "US",
        [
            ("HIT ME HARD AND SOFT", 2024, ["BIRDS OF A FEATHER", "LUNCH", "WILDFLOWER", "CHIHIRO"]),
            ("WHEN WE ALL FALL ASLEEP", 2019, ["bad guy", "when the party's over", "bury a friend"]),
        ],
        (0.3, 0.42, 104, 0.6, 0.55),
    ),
    (
        "Radiohead",
        ["alternative rock", "art rock"],
        "GB",
        [
            (
                "OK Computer",
                1997,
                ["Paranoid Android", "Karma Police", "No Surprises", "Let Down", "Exit Music (For A Film)"],
            ),
            ("In Rainbows", 2007, ["Weird Fishes/Arpeggi", "Reckoner", "Nude", "House of Cards"]),
        ],
        (0.25, 0.5, 108, 0.42, 0.35),
    ),
    (
        "Frank Ocean",
        ["r&b", "alternative r&b"],
        "US",
        [
            ("Blonde", 2016, ["Pink + White", "Self Control", "Ivy", "Nights", "White Ferrari"]),
            ("channel ORANGE", 2012, ["Thinkin Bout You", "Pyramids", "Lost"]),
        ],
        (0.38, 0.42, 96, 0.55, 0.5),
    ),
    (
        "Daft Punk",
        ["electronic", "french house"],
        "FR",
        [
            (
                "Random Access Memories",
                2013,
                ["Get Lucky", "Instant Crush", "Lose Yourself to Dance", "Doin' it Right"],
            ),
            ("Discovery", 2001, ["One More Time", "Digital Love", "Harder, Better, Faster, Stronger"]),
        ],
        (0.7, 0.75, 118, 0.8, 0.05),
    ),
    (
        "Tame Impala",
        ["psychedelic rock", "neo-psychedelia"],
        "AU",
        [
            (
                "Currents",
                2015,
                [
                    "The Less I Know The Better",
                    "Let It Happen",
                    "Eventually",
                    "New Person, Same Old Mistakes",
                ],
            ),
            ("The Slow Rush", 2020, ["Borderline", "Lost in Yesterday"]),
        ],
        (0.52, 0.62, 116, 0.62, 0.08),
    ),
    (
        "SZA",
        ["r&b", "neo soul"],
        "US",
        [
            ("SOS", 2022, ["Kill Bill", "Snooze", "Good Days", "Saturn", "Nobody Gets Me"]),
            ("Ctrl", 2017, ["Love Galore", "The Weekend"]),
        ],
        (0.42, 0.55, 102, 0.62, 0.3),
    ),
    (
        "Lana Del Rey",
        ["dream pop", "baroque pop"],
        "US",
        [
            ("Born to Die", 2012, ["Summertime Sadness", "Video Games", "Born to Die", "Blue Jeans"]),
            ("Norman F***ing Rockwell!", 2019, ["Mariners Apartment Complex", "Venice Bitch"]),
        ],
        (0.22, 0.4, 98, 0.45, 0.4),
    ),
    (
        "Mac Miller",
        ["hip hop", "jazz rap"],
        "US",
        [
            ("Swimming", 2018, ["Good News", "Self Care", "Ladders", "2009"]),
            ("Circles", 2020, ["Circles", "Blue World", "Good News"]),
        ],
        (0.4, 0.45, 92, 0.65, 0.35),
    ),
    (
        "Phoebe Bridgers",
        ["indie folk", "indie rock"],
        "US",
        [("Punisher", 2020, ["Motion Sickness", "Kyoto", "Garden Song", "I Know the End"])],
        (0.25, 0.35, 110, 0.4, 0.65),
    ),
    (
        "Tyler, The Creator",
        ["hip hop", "neo soul"],
        "US",
        [
            ("IGOR", 2019, ["EARFQUAKE", "See You Again", "NEW MAGIC WAND", "A BOY IS A GUN*"]),
            ("CHROMAKOPIA", 2024, ["St. Chroma", "Noid", "Darling, I"]),
        ],
        (0.5, 0.62, 124, 0.68, 0.2),
    ),
    (
        "Fleetwood Mac",
        ["soft rock", "classic rock"],
        "GB",
        [("Rumours", 1977, ["Dreams", "The Chain", "Go Your Own Way", "Everywhere"])],
        (0.68, 0.55, 120, 0.65, 0.3),
    ),
    (
        "Burna Boy",
        ["afrobeats", "afro fusion"],
        "NG",
        [
            ("African Giant", 2019, ["Ye", "On The Low", "Anybody", "Killin Dem"]),
            ("Love, Damini", 2022, ["Last Last", "It's Plenty"]),
        ],
        (0.72, 0.68, 104, 0.82, 0.15),
    ),
    (
        "Mulatu Astatke",
        ["ethio-jazz", "jazz"],
        "ET",
        [("Éthiopiques 4", 1998, ["Yègellé Tezeta", "Tezeta", "Yekermo Sew", "Mètché Dershé"])],
        (0.55, 0.45, 100, 0.6, 0.45),
    ),
    (
        "Bad Bunny",
        ["reggaeton", "latin trap"],
        "PR",
        [
            (
                "Un Verano Sin Ti",
                2022,
                ["Tití Me Preguntó", "Me Porto Bonito", "Moscow Mule", "Ojitos Lindos"],
            ),
            ("DeBÍ TiRAR MáS FOToS", 2025, ["DtMF", "BAILE INoLVIDABLE"]),
        ],
        (0.65, 0.72, 98, 0.8, 0.2),
    ),
    (
        "Hans Zimmer",
        ["soundtrack", "modern classical"],
        "DE",
        [("Interstellar", 2014, ["Cornfield Chase", "No Time for Caution", "Day One", "Stay"])],
        (0.15, 0.3, 88, 0.2, 0.6),
    ),
    (
        "Dua Lipa",
        ["dance pop", "pop"],
        "GB",
        [
            ("Future Nostalgia", 2020, ["Levitating", "Don't Start Now", "Physical", "Break My Heart"]),
            ("Radical Optimism", 2024, ["Houdini", "Training Season"]),
        ],
        (0.78, 0.8, 120, 0.82, 0.05),
    ),
    (
        "Bon Iver",
        ["indie folk", "chamber pop"],
        "US",
        [
            ("For Emma, Forever Ago", 2007, ["Skinny Love", "Flume", "Re: Stacks"]),
            ("Bon Iver", 2011, ["Holocene", "Perth"]),
        ],
        (0.2, 0.3, 90, 0.35, 0.8),
    ),
    (
        "Kaytranada",
        ["electronic", "house"],
        "CA",
        [("99.9%", 2016, ["Glowed Up", "Lite Spots", "You're the One"]), ("BUBBA", 2019, ["10%", "Go DJ"])],
        (0.7, 0.72, 112, 0.85, 0.08),
    ),
    (
        "Nujabes",
        ["jazz rap", "lo-fi"],
        "JP",
        [("Modal Soul", 2005, ["Feather", "Luv(sic) Part 3", "Reflection Eternal", "Modal Soul"])],
        (0.5, 0.45, 92, 0.7, 0.4),
    ),
    (
        "Taylor Swift",
        ["pop", "singer-songwriter"],
        "US",
        [
            ("Midnights", 2022, ["Anti-Hero", "Lavender Haze", "Karma", "Midnight Rain"]),
            ("Lover", 2019, ["Cruel Summer", "Lover", "The Archer"]),
        ],
        (0.55, 0.6, 110, 0.65, 0.2),
    ),
    (
        "Sabrina Carpenter",
        ["pop", "dance pop"],
        "US",
        [("Short n' Sweet", 2024, ["Espresso", "Please Please Please", "Taste", "Bed Chem"])],
        (0.75, 0.65, 108, 0.75, 0.1),
    ),
    (
        "Nickelback",
        ["post-grunge", "hard rock"],
        "CA",
        [("All the Right Reasons", 2005, ["Photograph", "Rockstar", "Far Away"])],
        (0.5, 0.82, 140, 0.45, 0.02),
    ),
]

PLATFORMS = [
    ("android", 0.48),
    ("windows", 0.27),
    ("web player", 0.08),
    ("ios", 0.07),
    ("cast to tv", 0.05),
    ("linux", 0.05),
]


def _tid(artist: str, track: str) -> str:
    return "demo-" + hashlib.md5(f"{artist}|{track}".encode()).hexdigest()[:17]


def _pick(rng: random.Random, items: list[tuple]) -> str:
    r, acc = rng.random(), 0.0
    for v, w in items:
        acc += w
        if r <= acc:
            return v
    return items[-1][0]


def generate(seed: int = 7, years: int = 3) -> tuple[list[dict], list[tuple], list[tuple]]:
    rng = random.Random(seed)
    end = datetime.now(UTC).replace(minute=0, second=0, microsecond=0) - timedelta(days=1)
    start = end - timedelta(days=365 * years)
    total_days = (end - start).days

    artists = []
    for i, (name, genres, country, albums, mood) in enumerate(CATALOG):
        tracks = []
        for album, year, names in albums:
            for j, t in enumerate(names):
                tracks.append(
                    {
                        "name": t,
                        "album": album,
                        "year": year,
                        "zipf": 1 / (j + 1) ** 0.9,
                        "dur": rng.randint(150, 330) * 1000,
                    }
                )
        artists.append(
            {
                "name": name,
                "genres": genres,
                "country": country,
                "tracks": tracks,
                "mood": mood,
                "base": 1 / (i + 1.5) ** 0.85,
                "peak": rng.uniform(0, total_days),
                "width": rng.uniform(60, 400),
                "debut": 0 if i < 14 else rng.uniform(0, total_days * 0.8),
                "skip_bias": 0.85 if name == "Nickelback" else rng.uniform(0.05, 0.25),
            }
        )

    trip_start = rng.randint(100, total_days - 30)
    plays: list[dict] = []
    for day in range(total_days):
        date0 = start + timedelta(days=day)
        weekend = date0.weekday() >= 5
        seasonal = 1 + 0.25 * math.sin(day / 365 * 2 * math.pi)
        n_sessions = max(0, int(rng.gauss(2.4 if weekend else 2.0, 1.1) * seasonal))
        if rng.random() < 0.06:
            continue  # day off
        weights = []
        for a in artists:
            if day < a["debut"]:
                weights.append(0.0)
                continue
            era = math.exp(-(((day - a["peak"]) / a["width"]) ** 2))
            weights.append(a["base"] * (0.35 + 2.2 * era))
        for _ in range(n_sessions):
            hour = (
                rng.choice([7, 8, 8, 9, 12, 13, 17, 18, 20, 21, 21, 22, 23, 0, 1])
                if not weekend
                else rng.choice([10, 11, 13, 15, 19, 21, 22, 23, 0, 1, 2])
            )
            t = date0.replace(hour=hour) + timedelta(minutes=rng.randint(0, 59))
            platform = _pick(rng, PLATFORMS)
            shuffle = rng.random() < 0.5
            length = max(2, int(rng.expovariate(1 / 14)))
            country = "US" if trip_start <= day < trip_start + 16 else "ET"
            i = 0
            while i < length:
                a = rng.choices(artists, weights=weights)[0]
                mode = rng.random()
                if mode < 0.08:  # album run
                    album = rng.choice(a["tracks"])["album"]
                    seq = [tr for tr in a["tracks"] if tr["album"] == album]
                elif mode < 0.13:  # binge
                    seq = [
                        rng.choices(a["tracks"], weights=[x["zipf"] for x in a["tracks"]])[0]
                    ] * rng.randint(3, 9)
                else:
                    seq = [rng.choices(a["tracks"], weights=[x["zipf"] for x in a["tracks"]])[0]]
                for tr in seq:
                    skip = rng.random() < a["skip_bias"]
                    ms = (
                        rng.randint(2500, 29000)
                        if skip
                        else (tr["dur"] if rng.random() > 0.08 else rng.randint(40000, tr["dur"]))
                    )
                    t += timedelta(milliseconds=ms + rng.randint(200, 3000))
                    plays.append(
                        {
                            "ts": t.strftime("%Y-%m-%dT%H:%M:%SZ"),
                            "platform": platform,
                            "ms_played": ms,
                            "conn_country": country,
                            "master_metadata_track_name": tr["name"],
                            "master_metadata_album_artist_name": a["name"],
                            "master_metadata_album_album_name": tr["album"],
                            "spotify_track_uri": f"spotify:track:{_tid(a['name'], tr['name'])}",
                            "episode_name": None,
                            "episode_show_name": None,
                            "spotify_episode_uri": None,
                            "reason_start": "trackdone"
                            if i
                            else rng.choice(["clickrow", "playbtn", "appload", "clickrow"]),
                            "reason_end": "fwdbtn"
                            if skip
                            else ("trackdone" if ms == tr["dur"] else "endplay"),
                            "shuffle": shuffle,
                            "skipped": skip,
                            "offline": rng.random() < 0.04,
                            "incognito_mode": rng.random() < 0.01,
                        }
                    )
                    i += 1
            # occasional podcast
            if rng.random() < 0.05:
                t += timedelta(minutes=2)
                show = rng.choice(["The Daily", "Song Exploder", "Huberman Lab", "Switched on Pop"])
                plays.append(
                    {
                        "ts": t.strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "platform": platform,
                        "ms_played": rng.randint(5, 55) * 60000,
                        "conn_country": country,
                        "master_metadata_track_name": None,
                        "master_metadata_album_artist_name": None,
                        "master_metadata_album_album_name": None,
                        "spotify_track_uri": None,
                        "episode_name": f"{show} — Episode {rng.randint(1, 400)}",
                        "episode_show_name": show,
                        "spotify_episode_uri": None,
                        "reason_start": "clickrow",
                        "reason_end": "endplay",
                        "shuffle": False,
                        "skipped": False,
                        "offline": False,
                        "incognito_mode": False,
                    }
                )

    track_meta = []
    artist_meta = []
    for a in artists:
        v0, e0, t0, d0, ac0 = a["mood"]
        artist_meta.append((a["name"].lower(), a["genres"], a["country"]))
        for tr in a["tracks"]:
            jit = lambda x, s=0.12: max(0.01, min(0.99, x + rng.uniform(-s, s)))  # noqa: E731
            track_meta.append(
                (
                    _tid(a["name"], tr["name"]),
                    max(
                        5,
                        min(
                            98,
                            int(
                                85
                                - CATALOG.index(next(c for c in CATALOG if c[0] == a["name"])) * 2.2
                                + rng.randint(-15, 10)
                            ),
                        ),
                    ),
                    f"{tr['year']}-01-01",
                    tr["year"],
                    tr["dur"],
                    jit(d0),
                    jit(e0),
                    jit(v0),
                    max(60.0, t0 + rng.uniform(-18, 18)),
                    rng.randint(0, 11),
                    int(rng.random() < 0.6),
                    jit(ac0),
                    jit(0.05, 0.05),
                    jit(0.06, 0.05),
                    jit(0.15, 0.1),
                    -rng.uniform(4, 12),
                )
            )
    return plays, track_meta, artist_meta


def load_demo(sid: str, tz: str | None) -> ingest.ImportResult:
    plays, track_meta, artist_meta = generate()
    cur = db.cursor()
    try:
        cur.executemany(
            """
            INSERT INTO track_meta (track_id, popularity, release_date, release_year, duration_ms, danceability,
                energy, valence, tempo, "key", "mode", acousticness, instrumentalness, speechiness, liveness,
                loudness, recco_done, release_done)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, true, true)
            ON CONFLICT (track_id) DO NOTHING
            """,
            track_meta,
        )
        cur.executemany(
            "INSERT INTO artist_meta (artist, genres, country) VALUES (?, ?, ?) "
            "ON CONFLICT (artist) DO NOTHING",
            artist_meta,
        )
    finally:
        cur.close()
    ingest.delete_session(sid)
    return ingest.load(sid, [("Streaming_History_Audio_demo.json", orjson.dumps(plays))], tz, source="demo")

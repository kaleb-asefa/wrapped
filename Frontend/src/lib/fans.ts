import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";

import { api, useApi } from "@/lib/api";

export interface FanMe {
  joined: boolean;
  nickname: string | null;
  avatar: string | null;
}

export interface FanRow {
  rank: number;
  nickname: string;
  hours: number;
  you: boolean;
  avatar: string | null;
}

export interface FanBoard {
  artist: string;
  total: number;
  top: FanRow[];
  you: { rank: number; hours: number; top_share: number | null; avatar: string | null } | null;
}

export interface FanRank {
  artist: string;
  rank: number;
  total: number;
  hours: number;
  top_share: number | null;
  image: string | null;
}

export const useFanMe = () => useApi<FanMe>("/api/fans/me");
export const useFanBoard = (artist: string) =>
  useApi<FanBoard>("/api/fans/artist", { name: artist });
export const useFanRanks = () => useApi<{ ranks: FanRank[]; solo: number }>("/api/fans/ranks");

/** Join / rename (a nickname) or leave (null). Every fan query is refetched afterwards, since
 *  joining or leaving changes every board you're on. */
export function useSetFan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (nickname: string | null) =>
      nickname === null
        ? api<FanMe>("/api/fans/me", { method: "DELETE" })
        : api<FanMe>("/api/fans/me", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ nickname }),
          }),
    onSuccess: () => refetchFans(qc),
  });
}

const refetchFans = (qc: QueryClient) =>
  qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/fans/") });

/** Set (a file) or remove (null) your profile picture. */
export function useSetAvatar() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File | null) => {
      if (file === null) return api<FanMe>("/api/fans/me/avatar", { method: "DELETE" });
      const body = new FormData();
      body.append("file", await squareImage(file), "avatar.webp");
      return api<FanMe>("/api/fans/me/avatar", { method: "PUT", body });
    },
    onSuccess: () => refetchFans(qc),
  });
}

const AVATAR_PX = 256;

/** Centre-crop to a 256 px square and re-encode as WebP: phone photos are several MB, and
 *  every avatar is shown as a circle anyway. Browsers without WebP encoding fall back to PNG,
 *  which the API also accepts. */
export async function squareImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("That file isn't a picture this browser can read");
  });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = AVATAR_PX;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't prepare the picture");
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    AVATAR_PX,
    AVATAR_PX,
  );
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Couldn't prepare the picture"))),
      "image/webp",
      0.85,
    ),
  );
}

/** "Top 3%" once a board is big enough for a share to mean something, else "#3 of 12". */
export function standing(rank: number, total: number, topShare: number | null) {
  const place = `#${rank} of ${total}`;
  if (topShare == null) return place;
  // The epsilon keeps float noise (14 / 25 * 100 = 56.000000000000007) from rounding up a point.
  const pctTop = Math.max(1, Math.ceil(topShare * 100 - 1e-9));
  return `Top ${pctTop}% · ${place}`;
}

import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, useApi } from "@/lib/api";

export interface FanMe {
  joined: boolean;
  nickname: string | null;
}

export interface FanRow {
  rank: number;
  nickname: string;
  hours: number;
  you: boolean;
}

export interface FanBoard {
  artist: string;
  total: number;
  top: FanRow[];
  you: { rank: number; hours: number; top_share: number | null } | null;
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
    onSuccess: () =>
      qc.invalidateQueries({
        predicate: (q) => String(q.queryKey[0]).startsWith("/api/fans/"),
      }),
  });
}

/** "Top 3%" once a board is big enough for a share to mean something, else "#3 of 12". */
export function standing(rank: number, total: number, topShare: number | null) {
  const place = `#${rank} of ${total}`;
  if (topShare == null) return place;
  // The epsilon keeps float noise (14 / 25 * 100 = 56.000000000000007) from rounding up a point.
  const pctTop = Math.max(1, Math.ceil(topShare * 100 - 1e-9));
  return `Top ${pctTop}% · ${place}`;
}

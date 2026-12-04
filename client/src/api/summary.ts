import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api.ts";
import type { DailySummary, WeeklySummary } from "../lib/types.ts";
import { queryKeys } from "./keys.ts";

/** `receivedAt` (client clock) anchors live additions for a running timer, independent of clock skew. */
export type WithReceivedAt<T> = T & { receivedAt: number };

export function useDailySummary(timezone: string) {
  return useQuery({
    queryKey: queryKeys.daily(timezone),
    queryFn: async ({ signal }): Promise<WithReceivedAt<DailySummary>> => {
      const { summary } = await api.get<{ summary: DailySummary }>(
        `/summary/daily?timezone=${encodeURIComponent(timezone)}`,
        signal,
      );
      return { ...summary, receivedAt: Date.now() };
    },
    refetchInterval: 60_000, // also rolls the page over at local midnight
  });
}

export function useWeeklySummary(timezone: string) {
  return useQuery({
    queryKey: queryKeys.weekly(timezone),
    queryFn: async ({ signal }) =>
      (await api.get<{ weekly: WeeklySummary }>(`/summary/weekly?timezone=${encodeURIComponent(timezone)}`, signal))
        .weekly,
    refetchInterval: 5 * 60_000,
  });
}

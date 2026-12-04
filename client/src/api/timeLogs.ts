import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "../lib/api.ts";
import type { TimeLog } from "../lib/types.ts";
import { queryKeys } from "./keys.ts";
import { invalidateTracking } from "./queryClient.ts";

export function useTimeLogs(taskId: string) {
  return useQuery({
    queryKey: queryKeys.timeLogs(taskId),
    queryFn: async ({ signal }) => (await api.get<{ timeLogs: TimeLog[] }>(`/tasks/${taskId}/time-logs`, signal)).timeLogs,
  });
}

export function useUpdateTimeLog() {
  return useMutation({
    mutationFn: async ({ id, ...input }: { id: string; startTime?: string; endTime?: string }) =>
      (await api.patch<{ timeLog: TimeLog }>(`/time-logs/${id}`, input)).timeLog,
    onSuccess: () => invalidateTracking(),
  });
}

export function useDeleteTimeLog() {
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/time-logs/${id}`),
    onSuccess: () => invalidateTracking(),
  });
}

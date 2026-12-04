import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "../lib/api.ts";
import type { Task, TaskStatus, TaskSuggestion } from "../lib/types.ts";
import { queryKeys } from "./keys.ts";
import { invalidateTracking, queryClient } from "./queryClient.ts";

export function useTasks(status: TaskStatus | "ALL") {
  return useQuery({
    queryKey: queryKeys.taskList(status),
    queryFn: async ({ signal }) => {
      const qs = status === "ALL" ? "" : `?status=${status}`;
      return (await api.get<{ tasks: Task[] }>(`/tasks${qs}`, signal)).tasks;
    },
  });
}

export function useTask(id: string) {
  return useQuery({
    queryKey: queryKeys.task(id),
    queryFn: async ({ signal }) => (await api.get<{ task: Task }>(`/tasks/${id}`, signal)).task,
  });
}

export function useSuggestTask() {
  return useMutation({
    mutationFn: async (naturalLanguageInput: string) =>
      (await api.post<{ suggestion: TaskSuggestion }>("/tasks/suggest", { naturalLanguageInput })).suggestion,
  });
}

export interface CreateTaskInput {
  naturalLanguageInput: string;
  title?: string;
  description?: string | null;
}

export function useCreateTask() {
  return useMutation({
    mutationFn: async (input: CreateTaskInput) => (await api.post<{ task: Task }>("/tasks", input)).task,
    onSuccess: () => invalidateTracking(),
  });
}

export interface UpdateTaskInput {
  title?: string;
  description?: string | null;
  status?: TaskStatus;
}

export function useUpdateTask() {
  return useMutation({
    mutationFn: async ({ id, ...input }: UpdateTaskInput & { id: string }) =>
      (await api.patch<{ task: Task }>(`/tasks/${id}`, input)).task,
    onSuccess: (task) => {
      queryClient.setQueryData(queryKeys.task(task.id), task);
      // Status changes can stop the timer and change the summary, so refresh all of it.
      return invalidateTracking();
    },
  });
}

export function useDeleteTask() {
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/tasks/${id}`),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.task(id) });
      queryClient.removeQueries({ queryKey: queryKeys.timeLogs(id) });
      return invalidateTracking();
    },
  });
}

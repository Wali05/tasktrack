import { useMutation, useQuery } from "@tanstack/react-query";
import { api, ApiError } from "../lib/api.ts";
import type { User } from "../lib/types.ts";
import { queryKeys } from "./keys.ts";
import { queryClient } from "./queryClient.ts";

/** The signed-in user, or null when the session is missing/expired (401). */
export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: async ({ signal }) => {
      try {
        return (await api.get<{ user: User }>("/auth/me", signal)).user;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
  });
}

/** Start from a clean cache so nothing from a previous session is ever shown. */
function signedIn(user: User) {
  queryClient.clear();
  queryClient.setQueryData(queryKeys.me, user);
}

export function useLogin() {
  return useMutation({
    mutationFn: (input: { email: string; password: string }) => api.post<{ user: User }>("/auth/login", input),
    onSuccess: ({ user }) => signedIn(user),
  });
}

export function useSignup() {
  return useMutation({
    mutationFn: (input: { name: string; email: string; password: string }) =>
      api.post<{ user: User }>("/auth/signup", input),
    onSuccess: ({ user }) => signedIn(user),
  });
}

export function useLogout() {
  return useMutation({
    mutationFn: () => api.post<void>("/auth/logout"),
    onSettled: () => {
      queryClient.clear();
      queryClient.setQueryData(queryKeys.me, null);
    },
  });
}

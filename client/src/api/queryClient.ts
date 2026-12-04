import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError } from "../lib/api.ts";
import { queryKeys } from "./keys.ts";

/** Any 401 means the session is gone: mark the user signed out so routes redirect to login. */
function handleError(error: unknown) {
  if (error instanceof ApiError && error.status === 401) {
    queryClient.setQueryData(queryKeys.me, null);
  }
}

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handleError }),
  mutationCache: new MutationCache({ onError: handleError }),
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      // Client errors (4xx) won't succeed on retry; network/server errors get two more tries.
      retry: (failureCount, error) =>
        !(error instanceof ApiError && error.status >= 400 && error.status < 500) && failureCount < 2,
    },
    mutations: { retry: false },
  },
});

/** Everything that depends on tracked time or task state. */
export function invalidateTracking() {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.tasks }),
    queryClient.invalidateQueries({ queryKey: queryKeys.currentTimer }),
    queryClient.invalidateQueries({ queryKey: queryKeys.allTimeLogs }),
    queryClient.invalidateQueries({ queryKey: queryKeys.summary }),
  ]);
}

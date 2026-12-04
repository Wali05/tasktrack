import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError } from "../lib/api.ts";
import { onAuthBroadcast } from "../lib/authChannel.ts";
import { queryKeys } from "./keys.ts";

export const isUnauthorized = (error: unknown) => error instanceof ApiError && error.status === 401;

/** Any 401 means the session is gone: mark the user signed out so routes redirect to login. */
function handleError(error: unknown) {
  if (isUnauthorized(error)) queryClient.setQueryData(queryKeys.me, null);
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

const isMeQuery = (query: { queryKey: readonly unknown[] }) => query.queryKey[0] === queryKeys.me[0];

/**
 * Drops every cached query except the signed-in user. The "me" query is updated in place,
 * never removed: components (the route guards) observe it, and replacing the query
 * object would leave them watching a detached copy that never changes.
 */
export function clearUserData() {
  queryClient.removeQueries({ predicate: (query) => !isMeQuery(query) });
}

/** Marks the user signed out (protected routes redirect) and drops their cached data. */
export function markSignedOut() {
  queryClient.setQueryData(queryKeys.me, null);
  clearUserData();
}

// Another tab signed out: do the same here. Another tab signed in (possibly as someone
// else): drop this tab's data and re-check who is signed in.
onAuthBroadcast((event) => {
  if (event === "logout") {
    markSignedOut();
  } else {
    clearUserData();
    void queryClient.invalidateQueries({ queryKey: queryKeys.me });
  }
});

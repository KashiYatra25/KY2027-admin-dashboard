import type { QueryClient } from "@tanstack/react-query";

// ═══════════════════════════════════════════════════════════════════
// QUERY HELPERS
// Shared retry policy and cache invalidation helpers for TanStack Query.
// ═══════════════════════════════════════════════════════════════════

/** HTTP statuses that will never succeed on a retry. */
const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 429]);

/** Maximum number of retries for GET queries. */
const MAX_QUERY_RETRIES = 3;

/**
 * Reads the HTTP status from an axios-style error (`error.response.status`)
 * or an error carrying a top-level `status`.
 */
export function getErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const err = error as { response?: { status?: unknown }; status?: unknown };
  const status = err.response?.status ?? err.status;
  return typeof status === "number" ? status : undefined;
}

/**
 * Retry predicate for GET queries.
 * Never retries on 400/401/403/404/429; otherwise retries up to 3 times.
 * (401s are already handled by the RefreshTokenStrategy interceptor.)
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  const status = getErrorStatus(error);
  if (status !== undefined && NON_RETRYABLE_STATUSES.has(status)) return false;
  return failureCount < MAX_QUERY_RETRIES;
}

/**
 * Invalidates every query whose key starts with any of the given prefixes.
 *
 * Note: wire-axon's `invalidateQueryName: ["a", "b"]` treats the array as a
 * single key (["a", "b"]), so use this helper to invalidate several prefixes.
 */
export function invalidateQueryKeys(
  queryClient: QueryClient,
  keyPrefixes: readonly string[]
): Promise<void[]> {
  return Promise.all(
    keyPrefixes.map((key) => queryClient.invalidateQueries({ queryKey: [key] }))
  );
}

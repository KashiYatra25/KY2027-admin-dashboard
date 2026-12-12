// ═══════════════════════════════════════════════════════════════════
// ERROR HELPERS
// Generic helpers for extracting human-readable messages from errors.
// ═══════════════════════════════════════════════════════════════════

interface ZodLikeIssue {
  message: string;
  path?: Array<string | number>;
}

function isZodLikeIssue(value: unknown): value is ZodLikeIssue {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { message?: unknown }).message === "string"
  );
}

/**
 * Backend request validation returns 400s whose `info` is the raw zod error
 * message, i.e. a JSON string of the issues array (e.g. `[{"code":...,"message":"..."}]`).
 * If `info` looks like that, return the first issue's message (prefixed with
 * its field path when present). Otherwise return null.
 */
function extractZodIssueMessage(info: string): string | null {
  const trimmed = info.trim();
  if (!(trimmed.startsWith("[") || trimmed.startsWith("{"))) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }

  let issues: unknown[] | null = null;
  if (Array.isArray(parsed)) {
    issues = parsed;
  } else if (typeof parsed === "object" && parsed !== null) {
    const obj = parsed as { issues?: unknown; errors?: unknown };
    if (Array.isArray(obj.issues)) issues = obj.issues;
    else if (Array.isArray(obj.errors)) issues = obj.errors;
    else if (isZodLikeIssue(parsed)) issues = [parsed];
  }

  const first = issues?.find(isZodLikeIssue);
  if (!first) return null;

  const field = first.path?.filter((p) => p !== "").join(".");
  return field ? `${field}: ${first.message}` : first.message;
}

/**
 * Extracts a human-readable error message from an unknown error value.
 *
 * Prefers, in order:
 * 1. `error.response.data.info` (first zod issue message if it is raw zod JSON)
 * 2. `error.response.data.message`
 * 3. `error.message`
 * 4. the provided `fallback`
 */
export function extractErrorMessage(error: unknown, fallback: string): string {
  if (!error) return fallback;

  const axiosError = error as {
    response?: { data?: { info?: unknown; message?: unknown } };
    message?: unknown;
  };

  const info = axiosError.response?.data?.info;
  if (typeof info === "string" && info) {
    return extractZodIssueMessage(info) ?? info;
  }
  const dataMessage = axiosError.response?.data?.message;
  if (typeof dataMessage === "string" && dataMessage) {
    return dataMessage;
  }
  if (typeof axiosError.message === "string" && axiosError.message) {
    return extractZodIssueMessage(axiosError.message) ?? axiosError.message;
  }

  return fallback;
}

/**
 * Same as `extractErrorMessage` but for an already-parsed JSON response body
 * (e.g. from `fetch`), shape `{ info?: string; message?: string }`.
 */
export function extractBodyErrorMessage(body: unknown, fallback: string): string {
  return extractErrorMessage({ response: { data: body } }, fallback);
}

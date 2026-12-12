import {
  adminTokenStorage,
  refreshAdminAccessToken,
} from "@/lib/auth/AdminSessionProvider";

// ═══════════════════════════════════════════════════════════════════
// AUTHORIZED FETCH
//
// For the few raw `fetch` calls that bypass wire-axon (manual payment
// approve/reject, presign, bonafide URLs). Mirrors what the wire-axon
// RefreshTokenStrategy does:
// 1. Attach the admin access token from localStorage.
// 2. On a 401, refresh the access token once (HttpOnly refresh cookie)
//    and retry the request once with the new token.
// 3. If the refresh fails, clear the token and send the admin to /login.
// ═══════════════════════════════════════════════════════════════════

/** Single in-flight refresh shared by concurrent raw fetch calls. */
let refreshInFlight: Promise<string> | null = null;

function refreshAccessTokenOnce(): Promise<string> {
  if (!refreshInFlight) {
    refreshInFlight = refreshAdminAccessToken()
      .then(({ accessToken }) => accessToken)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

function sendFetch(url: string, init: RequestInit, accessToken: string | null): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  } else {
    headers.delete("Authorization");
  }
  return fetch(url, { ...init, headers, credentials: "include" });
}

/**
 * `fetch` wrapper that attaches the admin access token and transparently
 * refreshes it once on a 401. The request body must be re-sendable
 * (string / JSON), which is the case for every caller.
 *
 * @throws Error("Session expired...") if the token refresh fails (after
 *   clearing the token and redirecting to /login).
 */
export async function authorizedFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const response = await sendFetch(url, init, adminTokenStorage.getAccessToken());
  if (response.status !== 401) return response;

  let newAccessToken: string;
  try {
    newAccessToken = await refreshAccessTokenOnce();
  } catch {
    adminTokenStorage.clearAccessToken();
    if (typeof window !== "undefined") {
      // Not a React component (no router here); a full navigation also
      // drops in-memory state from the expired session.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
    }
    throw new Error("Session expired. Please log in again.");
  }

  return sendFetch(url, init, newAccessToken);
}

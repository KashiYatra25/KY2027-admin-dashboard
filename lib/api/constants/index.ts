import { RefreshTokenStrategy } from "wire-axon/auth";
import {
  adminTokenStorage,
  refreshAdminAccessToken,
} from "@/lib/auth/AdminSessionProvider";

// ═══════════════════════════════════════════════════════════════════
// BASE CONFIG
// ═══════════════════════════════════════════════════════════════════

// Base URL includes the API version prefix
const BASE_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";
export const BACKEND_URL = `${BASE_URL}/api/v1`;

// API timeout in milliseconds (7 seconds)
export const API_TIMEOUT = 7000;

// ═══════════════════════════════════════════════════════════════════
// ADMIN AUTH STRATEGY (RefreshTokenStrategy from wire-axon)
//
// This strategy:
// 1. Gets access token from localStorage and attaches to every request
// 2. On 401 (ADMIN_TOKEN_EXPIRED), automatically calls refresh endpoint
// 3. Queues concurrent requests during refresh
// 4. On refresh failure, clears tokens and redirects to login
// ═══════════════════════════════════════════════════════════════════

export const adminAuthStrategy = new RefreshTokenStrategy({
  // Get access token from localStorage
  getAccessToken: () => adminTokenStorage.getAccessToken(),

  // Refresh function - calls backend /admin/refresh-token
  // Uses HttpOnly cookie for refresh token
  refreshAccessTokenFunc: refreshAdminAccessToken,

  // On refresh failure - clear tokens and redirect to login
  onRefreshFailure: () => {
    adminTokenStorage.clearAccessToken();
    // Only redirect if in browser
    if (typeof window !== "undefined") {
      // Not a React component (no router here); a full navigation also
      // drops in-memory state from the expired session.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/login";
    }
  },

  // Token header configuration (defaults)
  tokenHeaderKey: "Authorization",
  tokenPrefix: "Bearer",
});

// ═══════════════════════════════════════════════════════════════════
// SHARED FEATURE CONFIG FOR wire-axon HOOKS
//
// Use this in useApiQuery, useApiMutation, etc.
// Example:
//   useApiQuery({
//     queryKey: ['admin-users'],
//     url: '/admin/users',
//     baseURL: BACKEND_URL,
//     featureConfig: sharedFeatureConfig,
//   })
// ═══════════════════════════════════════════════════════════════════

export const sharedFeatureConfig = {
  withCredentials: true, // Send HttpOnly refresh token cookie
  auth: adminAuthStrategy,
  timeout: API_TIMEOUT, // 7 second timeout for all requests
  // Disable wire-axon's transport-level RetryEngine (default: 3 retries on
  // network errors/timeouts/408/429/5xx, including POSTs). Retries are owned
  // by TanStack Query instead: queries use `shouldRetryQuery`, mutations use
  // `retry: false`. 401 refresh is handled separately by `auth`.
  retry: { maxRetries: 0 },
};

/**
 * Feature config for public (unauthenticated) wire-axon calls.
 * Only disables the transport-level RetryEngine.
 */
export const publicFeatureConfig = {
  retry: { maxRetries: 0 },
};

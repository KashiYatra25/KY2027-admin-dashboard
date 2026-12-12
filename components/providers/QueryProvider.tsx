"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { useState, createContext, useContext } from "react";
import { shouldRetryQuery } from "@/lib/api/helper/functions/query.functions";

// ═══════════════════════════════════════════════════════════════════
// QUERY CLIENT CONTEXT
//
// Exposes the QueryClient instance so hooks can programmatically
// invalidate/clear all queries (e.g., when admin clicks "Invalidate All Caches")
// ═══════════════════════════════════════════════════════════════════

const QueryClientContext = createContext<QueryClient | null>(null);

/**
 * Hook to access the QueryClient instance directly.
 * Useful for invalidating all queries after backend cache clear.
 */
export function useQueryClientInstance(): QueryClient {
  const client = useContext(QueryClientContext);
  if (!client) {
    throw new Error("useQueryClientInstance must be used within QueryProvider");
  }
  return client;
}

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000, // 1 minute
            refetchOnWindowFocus: false,
            // Fallback for queries that don't set their own policy:
            // no retry on 400/401/403/404/429, otherwise up to 3 retries
            retry: shouldRetryQuery,
          },
          mutations: {
            // Mutations have side effects: never retry automatically
            retry: false,
          },
        },
      })
  );

  return (
    <QueryClientContext.Provider value={queryClient}>
      <QueryClientProvider client={queryClient}>
        {children}
        <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-left" />
      </QueryClientProvider>
    </QueryClientContext.Provider>
  );
}

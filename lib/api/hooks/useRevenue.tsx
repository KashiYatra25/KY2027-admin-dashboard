"use client";

import { useCallback } from "react";
import { useApiQuery } from "wire-axon/hooks";
import { BACKEND_URL, sharedFeatureConfig } from "@/lib/api/constants";
import { shouldRetryQuery } from "@/lib/api/helper/functions/query.functions";

// ═══════════════════════════════════════════════════════════════════
// TYPES (match backend getRevenueAnalytics response)
// ═══════════════════════════════════════════════════════════════════

export interface RevenueTotals {
  totalRevenue: number;
  totalPurchases: number;
  averageOrderValue: number;
}

export interface RevenueByDatePoint {
  date: string; // YYYY-MM-DD
  /** Kashiyatra + Zonals */
  revenue: number;
  count: number;
  mainRevenue: number;
  zonalRevenue: number;
}

export interface RevenueByPassPoint {
  passType: string;
  group: "kashiyatra" | "zonals";
  revenue: number;
  count: number;
}

/** Kashiyatra + Zonals combined. */
export interface OverallRevenue {
  totalRevenue: number;
  totalPasses: number;
  averageOrderValue: number;
}

/** Zonals revenue, reported separately from main fest revenue. */
export interface ZonalRevenue {
  totalRevenue: number;
  totalPasses: number;
}

export interface RevenueResponse {
  info: string;
  rangeDays: number;
  currency: string;
  totals: RevenueTotals;
  revenueByDate: RevenueByDatePoint[];
  revenueByPass: RevenueByPassPoint[];
  zonals: ZonalRevenue;
  overall: OverallRevenue;
}

const EMPTY_OVERALL: OverallRevenue = {
  totalRevenue: 0,
  totalPasses: 0,
  averageOrderValue: 0,
};

const EMPTY_ZONALS: ZonalRevenue = {
  totalRevenue: 0,
  totalPasses: 0,
};

const EMPTY_TOTALS: RevenueTotals = {
  totalRevenue: 0,
  totalPurchases: 0,
  averageOrderValue: 0,
};

// ═══════════════════════════════════════════════════════════════════
// HOOK: useRevenue
//
// Fetches revenue analytics from the admin-only /admin/revenue endpoint.
// Flows through the admin RefreshTokenStrategy (token attach + 401 refresh).
// ═══════════════════════════════════════════════════════════════════

interface UseRevenueOptions {
  /** Trend window in days (default 30, max 365). */
  days?: number;
}

export function useRevenue(options: UseRevenueOptions = {}) {
  const { days = 30 } = options;

  const { data, isLoading, isError, error, refetch } = useApiQuery<RevenueResponse>({
    queryKey: ["admin-revenue", String(days)],
    url: `/admin/revenue?days=${days}`,
    baseURL: BACKEND_URL,
    featureConfig: sharedFeatureConfig,
    queryOptions: {
      staleTime: 1000 * 60 * 2, // 2 minutes
      gcTime: 1000 * 60 * 15, // 15 minutes
      retry: shouldRetryQuery,
    },
  });

  const refetchRevenue = useCallback(() => refetch(), [refetch]);

  return {
    totals: data?.totals ?? EMPTY_TOTALS,
    revenueByDate: data?.revenueByDate ?? [],
    revenueByPass: data?.revenueByPass ?? [],
    zonals: data?.zonals ?? EMPTY_ZONALS,
    // Older backends don't send `overall`: derive it from the two parts.
    overall:
      data?.overall ??
      (data
        ? (() => {
            const totalRevenue = (data.totals?.totalRevenue ?? 0) + (data.zonals?.totalRevenue ?? 0);
            const totalPasses = (data.totals?.totalPurchases ?? 0) + (data.zonals?.totalPasses ?? 0);
            return {
              totalRevenue,
              totalPasses,
              averageOrderValue: totalPasses > 0 ? Math.round(totalRevenue / totalPasses) : 0,
            };
          })()
        : EMPTY_OVERALL),
    currency: data?.currency ?? "INR",
    rangeDays: data?.rangeDays ?? days,
    isLoading,
    isError,
    error,
    refetch: refetchRevenue,
  };
}

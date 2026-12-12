"use client";

import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useApiMutation } from "wire-axon/hooks";
import { z } from "zod";
import { BACKEND_URL, sharedFeatureConfig } from "@/lib/api/constants";
import { SuccessToast, ErrorToast } from "@/components/ui/toasts";

// ═══════════════════════════════════════════════════════════════════
// TOGGLE USER PAID STATUS HOOK
//
// MASTER_ADMIN only - sets a user's isPaidUser status to an explicit value.
// Useful for manually marking users as paid/unpaid.
// ═══════════════════════════════════════════════════════════════════

// ─────────────────────────────────────────────────────────────────
// Schema
// ─────────────────────────────────────────────────────────────────

const ToggleUserPaidStatusSchema = z.object({
  userId: z.string().min(1, "User ID is required"),
  // Desired paid status. Backend sets this exact value (idempotent),
  // instead of blindly flipping whatever is currently stored.
  isPaidUser: z.boolean(),
});

// ─────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────

interface ToggleUserPaidStatusResponse {
  info: string;
  user: {
    id: string;
    email: string;
    isPaidUser: boolean;
  };
}

// ─────────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────────

/**
 * Hook to toggle a user's paid status (isPaidUser).
 * Only available to MASTER_ADMIN role.
 */
export function useToggleUserPaidStatus() {
  const queryClient = useQueryClient();
  const { mutate, isPending, isSuccess, isError, error, data, reset } =
    useApiMutation<ToggleUserPaidStatusResponse>({
      url: "/admin/toggle-user-paid-status",
      method: "post",
      baseURL: BACKEND_URL,
      featureConfig: sharedFeatureConfig,
      bodyValidator: { bodySchema: ToggleUserPaidStatusSchema },
      toastConfig: {
        successConfig: {
          customToast: (
            <SuccessToast
              title="Paid status updated"
              description="User's paid status has been updated"
            />
          ),
        },
        errorConfig: {
          customToast: (
            <ErrorToast
              title="Update failed"
              description="Could not update user's paid status"
            />
          ),
        },
      },
      mutationOptions: {
        retry: false,
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: ["all-users"] });
        },
      },
    });

  const toggleUserPaidStatus = useCallback(
    (userId: string, isPaidUser: boolean, options?: Parameters<typeof mutate>[1]) =>
      mutate({ userId, isPaidUser }, options),
    [mutate]
  );

  return {
    toggleUserPaidStatus,
    isPending,
    isSuccess,
    isError,
    error,
    data,
    reset,
  };
}

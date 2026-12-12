"use client";

import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useApiMutation } from "wire-axon/hooks";
import { z } from "zod";
import { BACKEND_URL, sharedFeatureConfig } from "@/lib/api/constants";
import { invalidateQueryKeys } from "@/lib/api/helper/functions/query.functions";
import { SuccessToast, ErrorToast } from "@/components/ui/toasts";

// ═══════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════

export interface DemoteAdminToUserResponse {
  info: string;
  userId: string;
  previousRole: "MANAGER" | "OPERATOR";
  newRole: "USER";
  performedBy: string;
}

// ═══════════════════════════════════════════════════════════════════
// SCHEMA
// ═══════════════════════════════════════════════════════════════════

const DemoteAdminToUserSchema = z.object({
  targetEmail: z.string().email(),
});

// ═══════════════════════════════════════════════════════════════════
// HOOK
// ═══════════════════════════════════════════════════════════════════

interface UseDemoteAdminToUserOptions {
  successToast?: React.ReactElement;
  errorToast?: React.ReactElement;
}

/**
 * Hook to demote an admin back to a regular user.
 * - MASTER_ADMIN can demote MANAGER or OPERATOR
 * - MANAGER can demote OPERATOR only
 * Completely removes admin privileges and deletes the admin record.
 */
export function useDemoteAdminToUser(options?: UseDemoteAdminToUserOptions) {
  const queryClient = useQueryClient();
  const { mutate, isPending, isSuccess, isError, error, reset } =
    useApiMutation<DemoteAdminToUserResponse>({
      url: "/admin/demote-admin-to-user",
      method: "post",
      baseURL: BACKEND_URL,
      featureConfig: sharedFeatureConfig,
      bodyValidator: { bodySchema: DemoteAdminToUserSchema },
      toastConfig: {
        successConfig: {
          customToast: options?.successToast ?? (
            <SuccessToast
              title="Admin demoted"
              description="Admin has been demoted to regular user"
            />
          ),
        },
        errorConfig: {
          customToast: options?.errorToast ?? (
            <ErrorToast
              title="Demotion failed"
              description="Please try again later"
            />
          ),
        },
      },
      mutationOptions: {
        retry: false,
        onSuccess: () => {
          void invalidateQueryKeys(queryClient, ["admin-users", "all-users"]);
        },
      },
    });

  const demoteAdminToUser = useCallback(
    (
      data: { targetEmail: string },
      mutationOptions?: Parameters<typeof mutate>[1]
    ) => mutate(data, mutationOptions),
    [mutate]
  );

  return {
    demoteAdminToUser,
    isPending,
    isSuccess,
    isError,
    error,
    reset,
  };
}

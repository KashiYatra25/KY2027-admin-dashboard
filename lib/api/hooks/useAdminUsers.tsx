"use client";

import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useApiQuery, useApiMutation } from "wire-axon/hooks";
import { BACKEND_URL, sharedFeatureConfig } from "@/lib/api/constants";
import { invalidateQueryKeys, shouldRetryQuery } from "@/lib/api/helper/functions/query.functions";
import { InviteAdminSchema } from "@/lib/api/utils/admin.schema";
import { SuccessToast, ErrorToast } from "@/components/ui/toasts";
import type {
  AdminUser,
  AdminUsersResponse,
  InviteAdminResponse,
} from "@/lib/api/helper/types";

// ═══════════════════════════════════════════════════════════════════
// HOOKS
// ═══════════════════════════════════════════════════════════════════

/**
 * Hook to fetch all admin users.
 *
 * Uses wire-axon `useApiQuery` so the request flows through the
 * admin `RefreshTokenStrategy` (access token attach + auto 401 refresh).
 */
interface UseAdminUsersOptions {
  /** If false, skips the request (e.g. OPERATOR, who gets 403 from this endpoint). */
  enabled?: boolean;
}

export function useAdminUsers(options?: UseAdminUsersOptions) {
  const enabled = options?.enabled ?? true;

  const { data, isLoading, isError, error, refetch } =
    useApiQuery<AdminUsersResponse>({
      queryKey: ["admin-users"],
      url: "/admin/get-admin-users",
      baseURL: BACKEND_URL,
      featureConfig: sharedFeatureConfig,
      queryOptions: {
        enabled,
        staleTime: 1000 * 60 * 5, // 5 minutes - data considered fresh
        gcTime: 1000 * 60 * 30, // 30 minutes - cache garbage collection
        retry: shouldRetryQuery,
      },
    });

  const admins: AdminUser[] = data?.adminUsers ?? [];

  const refetchAdmins = useCallback(() => refetch(), [refetch]);

  return {
    admins,
    isLoading: enabled ? isLoading : false,
    isError,
    error,
    refetch: refetchAdmins,
  };
}

/**
 * Hook to invite / convert a user to an admin.
 */
interface UseInviteAdminOptions {
  successToast?: React.ReactElement;
  errorToast?: React.ReactElement;
}

export function useInviteAdmin(options?: UseInviteAdminOptions) {
  const queryClient = useQueryClient();
  const { mutate, isPending, isSuccess, isError, error, reset } =
    useApiMutation<InviteAdminResponse>({
      url: "/admin/convert-to-admin",
      method: "post",
      baseURL: BACKEND_URL,
      featureConfig: sharedFeatureConfig,
      bodyValidator: { bodySchema: InviteAdminSchema },
      toastConfig: {
        successConfig: {
          customToast: options?.successToast ?? (
            <SuccessToast 
              title="Admin invited" 
              description="The invitation has been sent successfully" 
            />
          ),
        },
        errorConfig: {
          customToast: options?.errorToast ?? (
            <ErrorToast 
              title="Invite failed" 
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

  const inviteAdmin = useCallback(
    (data: { targetEmail: string; role: "MANAGER" | "OPERATOR" }, options?: Parameters<typeof mutate>[1]) => mutate(data, options),
    [mutate]
  );

  return {
    inviteAdmin,
    isPending,
    isSuccess,
    isError,
    error,
    reset,
  };
}

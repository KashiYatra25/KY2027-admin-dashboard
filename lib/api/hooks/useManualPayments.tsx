"use client";

import { useCallback, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useApiQuery, useApiMutation } from "wire-axon/hooks";
import { BACKEND_URL, sharedFeatureConfig } from "@/lib/api/constants";
import { extractBodyErrorMessage } from "@/lib/api/helper/functions/error.functions";
import { authorizedFetch } from "@/lib/api/helper/functions/fetch.functions";
import { getErrorStatus, invalidateQueryKeys } from "@/lib/api/helper/functions/query.functions";
import { SuccessToast, ErrorToast } from "@/components/ui/toasts";
import { z } from "zod";

// ═══════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════

export type ManualPassType = "DARBAR" | "YATRI" | "SWARNIM" | "ZONAL_SINGLE" | "ZONAL_MULTI";
export type PaymentMethod = "UPI" | "NETBANKING" | "WALLET" | "CASH";
export type RequestStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface ManualPaymentUser {
  userId: string;
  kyId: string;
  email: string;
}

export interface ManualPaymentRequest {
  requestId: string;
  requestedBy: string;
  requestedByName: string | null;
  requestedByRole: "MASTER_ADMIN" | "MANAGER" | "OPERATOR" | null;
  users: ManualPaymentUser[];
  numberOfPasses: number;
  passType: ManualPassType;
  collegeSlug: string | null;
  paymentMethod: PaymentMethod;
  amount: number;
  bonafides: string[];
  status: RequestStatus;
  processedBy: string | null;
  processedByName: string | null;
  processedByRole: "MASTER_ADMIN" | "MANAGER" | "OPERATOR" | null;
  processedAt: string | null;
  processNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BulkUserLookupResponse {
  info: string;
  results: Array<{
    kyId: string;
    found: boolean;
    user?: {
      id: string;
      kyId: string;
      email: string;
      name: string | null;
      phone: string | null;
      college: string | null;
      isPaidUser: boolean;
      isIITBHU: boolean;
    };
  }>;
  summary: {
    total: number;
    found: number;
    notFound: number;
    notFoundKyIds: string[];
  };
}

export interface ManualPaymentRequestsResponse {
  info: string;
  requests: ManualPaymentRequest[];
  pagination: {
    page: number;
    limit: number;
    totalCount: number;
    totalPages: number;
    hasMore: boolean;
  };
  stats: {
    pending: number;
    approved: number;
    rejected: number;
    total: number;
    totalAmount: number;
    approvedAmount: number;
  };
}

export interface CreateManualPaymentResponse {
  info: string;
  request: {
    requestId: string;
    status: RequestStatus;
    numberOfPasses: number;
    passType: ManualPassType;
    amount: number;
    createdAt: string;
  };
}

export interface ApproveRejectResponse {
  info: string;
  request: {
    requestId: string;
    status: RequestStatus;
    processedAt: string;
    processNote?: string;
  };
}

// ═══════════════════════════════════════════════════════════════════
// BACKEND LIMITS (schemas/admin/manualPayment.schema.ts)
// ═══════════════════════════════════════════════════════════════════

export const MAX_USERS_PER_REQUEST = 100;
export const MAX_BONAFIDE_FILES = 10;
export const MAX_PROCESS_NOTE_LENGTH = 500;
export const MAX_COLLEGE_SLUG_LENGTH = 50;

/** Query key prefixes affected by creating/approving/rejecting a request. */
const MANUAL_PAYMENT_AFFECTED_KEYS = [
  "manual-payment-requests",
  "my-payment-requests",
  "all-users",
] as const;

// ═══════════════════════════════════════════════════════════════════
// SCHEMAS
// ═══════════════════════════════════════════════════════════════════

export const CreateManualPaymentSchema = z.object({
  users: z.array(z.object({
    userId: z.string().min(1),
    kyId: z.string().min(1),
    email: z.string().email(),
  }))
    .min(1, "At least one user is required")
    .max(MAX_USERS_PER_REQUEST, `Maximum ${MAX_USERS_PER_REQUEST} users per request`),
  paymentMethod: z.enum(["UPI", "NETBANKING", "WALLET", "CASH"]),
  amount: z.number().min(0),
  passType: z.enum(["DARBAR", "YATRI", "SWARNIM", "ZONAL_SINGLE", "ZONAL_MULTI"]),
  collegeSlug: z.string().max(MAX_COLLEGE_SLUG_LENGTH).optional(),
  bonafides: z.array(z.string()).max(MAX_BONAFIDE_FILES).optional(),
});

export const ApproveRequestSchema = z.object({
  note: z.string().max(MAX_PROCESS_NOTE_LENGTH, "Note cannot exceed 500 characters").optional(),
});

export const RejectRequestSchema = z.object({
  reason: z
    .string()
    .min(1, "Rejection reason is required")
    .max(MAX_PROCESS_NOTE_LENGTH, "Reason cannot exceed 500 characters"),
});

// ═══════════════════════════════════════════════════════════════════
// HOOKS
// ═══════════════════════════════════════════════════════════════════

/**
 * Hook to lookup users by KY IDs (bulk)
 * Note: This uses useApiQuery with enabled=false so it's manually triggered
 */
export function useBulkUserLookup(kyIds: string[]) {
  const queryParams = new URLSearchParams();
  if (kyIds.length > 0) {
    queryParams.set("kyIds", kyIds.join(","));
  }

  const { data, isLoading, isError, error, refetch } =
    useApiQuery<BulkUserLookupResponse>({
      queryKey: ["bulk-user-lookup", kyIds.join(",")],
      url: `/admin/users/bulk-lookup?${queryParams.toString()}`,
      baseURL: BACKEND_URL,
      featureConfig: sharedFeatureConfig,
      queryOptions: {
        enabled: kyIds.length > 0, // Only fetch when we have IDs
        staleTime: 1000 * 60, // 1 minute
        retry: false,
      },
    });

  // Transform the response to the format the UI expects.
  // Lookup is case-insensitive, so "KY-1, ky-1" resolves to the same user
  // twice: dedupe by userId.
  const users = useMemo(() => {
    const byId = new Map<string, {
      userId: string;
      kyId: string;
      email: string;
      name: string | null;
      phone: string | null;
      college: string | null;
      isPaidUser: boolean;
    }>();
    for (const r of data?.results ?? []) {
      if (!r.found || !r.user || byId.has(r.user.id)) continue;
      byId.set(r.user.id, {
        userId: r.user.id,
        kyId: r.user.kyId,
        email: r.user.email,
        name: r.user.name,
        phone: r.user.phone,
        college: r.user.college,
        isPaidUser: r.user.isPaidUser,
      });
    }
    return Array.from(byId.values());
  }, [data]);

  const notFound = data?.summary?.notFoundKyIds ?? [];

  return {
    users,
    notFound,
    isLoading,
    isError,
    error,
    refetch,
  };
}

/**
 * Retry policy for manual payment list queries: never retry on any HTTP
 * error response (4xx/5xx); retry network failures at most twice.
 */
function shouldRetryManualPaymentQuery(failureCount: number, error: unknown): boolean {
  const statusCode = getErrorStatus(error);
  if (statusCode !== undefined && statusCode >= 400) return false;
  return failureCount < 2;
}

/**
 * Hook to fetch all manual payment requests (MASTER_ADMIN only)
 */
interface UseManualPaymentRequestsParams {
  status?: RequestStatus;
  page?: number;
  limit?: number;
  /** If false, skips the request (only MASTER_ADMIN may call /requests). */
  enabled?: boolean;
}

export function useManualPaymentRequests(params?: UseManualPaymentRequestsParams) {
  const { status, page = 1, limit = 20, enabled = true } = params ?? {};
  
  // Build query string
  const queryParams = new URLSearchParams();
  if (status) queryParams.set("status", status);
  queryParams.set("page", String(page));
  queryParams.set("limit", String(limit));

  const { data, isLoading, isError, error, refetch } =
    useApiQuery<ManualPaymentRequestsResponse>({
      queryKey: ["manual-payment-requests", `status:${status ?? "all"}`, `page:${page}`, `limit:${limit}`],
      url: `/admin/manual-payment/requests?${queryParams.toString()}`,
      baseURL: BACKEND_URL,
      featureConfig: sharedFeatureConfig,
      queryOptions: {
        enabled,
        staleTime: 1000 * 30, // 30 seconds - refresh frequently
        gcTime: 1000 * 60 * 5, // 5 minutes cache
        retry: shouldRetryManualPaymentQuery,
        retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 10000), // Exponential backoff: 1s, 2s, 4s... max 10s
      },
    });

  const refetchRequests = useCallback(() => refetch(), [refetch]);

  return {
    requests: data?.requests ?? [],
    pagination: data?.pagination ?? { page: 1, limit: 20, totalCount: 0, totalPages: 0, hasMore: false },
    stats: data?.stats ?? { pending: 0, approved: 0, rejected: 0, total: 0, totalAmount: 0, approvedAmount: 0 },
    isLoading,
    isError,
    error,
    refetch: refetchRequests,
  };
}

/**
 * Hook to fetch current admin's own manual payment requests
 */
export function useMyPaymentRequests(params?: UseManualPaymentRequestsParams) {
  const { status, page = 1, limit = 20 } = params ?? {};
  
  // Build query string
  const queryParams = new URLSearchParams();
  if (status) queryParams.set("status", status);
  queryParams.set("page", String(page));
  queryParams.set("limit", String(limit));

  const { data, isLoading, isError, error, refetch } =
    useApiQuery<ManualPaymentRequestsResponse>({
      queryKey: ["my-payment-requests", `status:${status ?? "all"}`, `page:${page}`, `limit:${limit}`],
      url: `/admin/manual-payment/my-requests?${queryParams.toString()}`,
      baseURL: BACKEND_URL,
      featureConfig: sharedFeatureConfig,
      queryOptions: {
        staleTime: 1000 * 30, // 30 seconds - refresh frequently
        gcTime: 1000 * 60 * 5, // 5 minutes cache
        retry: shouldRetryManualPaymentQuery,
        retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 10000), // Exponential backoff: 1s, 2s, 4s... max 10s
      },
    });

  const refetchRequests = useCallback(() => refetch(), [refetch]);

  return {
    requests: data?.requests ?? [],
    pagination: data?.pagination ?? { page: 1, limit: 20, totalCount: 0, totalPages: 0, hasMore: false },
    stats: data?.stats ?? { pending: 0, approved: 0, rejected: 0, total: 0, totalAmount: 0, approvedAmount: 0 },
    isLoading,
    isError,
    error,
    refetch: refetchRequests,
  };
}

/**
 * Hook to create a new manual payment request
 */
interface UseCreateManualPaymentRequestOptions {
  successToast?: React.ReactElement;
  errorToast?: React.ReactElement;
}

export function useCreateManualPaymentRequest(options?: UseCreateManualPaymentRequestOptions) {
  const queryClient = useQueryClient();
  const { mutate, isPending, isSuccess, isError, error, reset, data } =
    useApiMutation<CreateManualPaymentResponse>({
      url: "/admin/manual-payment/request",
      method: "post",
      baseURL: BACKEND_URL,
      featureConfig: sharedFeatureConfig,
      bodyValidator: { bodySchema: CreateManualPaymentSchema },
      toastConfig: {
        successConfig: {
          customToast: options?.successToast ?? (
            <SuccessToast
              title="Request created"
              description="Manual payment request has been submitted for approval"
            />
          ),
        },
        errorConfig: {
          customToast: options?.errorToast ?? (
            <ErrorToast
              title="Failed to create request"
              description="Please check your input and try again"
            />
          ),
        },
      },
      mutationOptions: {
        retry: false,
        onSuccess: () => {
          void invalidateQueryKeys(queryClient, MANUAL_PAYMENT_AFFECTED_KEYS);
        },
      },
    });

  const createRequest = useCallback(
    (requestData: z.infer<typeof CreateManualPaymentSchema>, mutationOptions?: Parameters<typeof mutate>[1]) =>
      mutate(requestData, mutationOptions),
    [mutate]
  );

  return {
    createRequest,
    createdRequest: data?.request,
    isPending,
    isSuccess,
    isError,
    error,
    reset,
  };
}

/**
 * Reads the backend error message from a failed fetch response.
 */
async function readFetchError(response: Response, fallback: string): Promise<Error> {
  const body: unknown = await response.json().catch(() => null);
  return new Error(extractBodyErrorMessage(body, fallback));
}

/**
 * Shared implementation for the approve/reject actions. These go through
 * `authorizedFetch` (token attach + one refresh-and-retry on 401).
 */
function useProcessManualPayment(config: {
  action: "approve" | "reject";
  fallbackError: string;
  defaultSuccessToast: React.ReactElement;
  defaultErrorTitle: string;
  successToast?: React.ReactElement;
  errorToast?: React.ReactElement;
}) {
  const { action, fallbackError, defaultSuccessToast, defaultErrorTitle, successToast, errorToast } = config;
  const queryClient = useQueryClient();
  const [isPending, setIsPending] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isError, setIsError] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const process = useCallback(
    async (
      requestId: string,
      body: Record<string, string | undefined>,
      callbacks?: { onSuccess?: () => void; onError?: (err: Error) => void }
    ) => {
      setIsPending(true);
      setIsSuccess(false);
      setIsError(false);
      setError(null);

      try {
        const response = await authorizedFetch(
          `${BACKEND_URL}/admin/manual-payment/requests/${encodeURIComponent(requestId)}/${action}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        );

        if (!response.ok) {
          throw await readFetchError(response, fallbackError);
        }

        setIsSuccess(true);
        void invalidateQueryKeys(queryClient, MANUAL_PAYMENT_AFFECTED_KEYS);
        toast.custom(() => successToast ?? defaultSuccessToast);
        callbacks?.onSuccess?.();
      } catch (err) {
        const normalized = err instanceof Error ? err : new Error(fallbackError);
        setIsError(true);
        setError(normalized);
        toast.custom(() => errorToast ?? (
          <ErrorToast title={defaultErrorTitle} description={normalized.message} />
        ));
        callbacks?.onError?.(normalized);
      } finally {
        setIsPending(false);
      }
    },
    [action, fallbackError, defaultSuccessToast, defaultErrorTitle, successToast, errorToast, queryClient]
  );

  const reset = useCallback(() => {
    setIsPending(false);
    setIsSuccess(false);
    setIsError(false);
    setError(null);
  }, []);

  return { process, isPending, isSuccess, isError, error, reset };
}

/**
 * Hook to approve a manual payment request (MASTER_ADMIN only)
 */
interface UseApproveManualPaymentOptions {
  successToast?: React.ReactElement;
  errorToast?: React.ReactElement;
}

const APPROVE_SUCCESS_TOAST = (
  <SuccessToast title="Request approved" description="Passes have been issued to the users" />
);

export function useApproveManualPayment(options?: UseApproveManualPaymentOptions) {
  const { process, ...state } = useProcessManualPayment({
    action: "approve",
    fallbackError: "Failed to approve request",
    defaultSuccessToast: APPROVE_SUCCESS_TOAST,
    defaultErrorTitle: "Approval failed",
    successToast: options?.successToast,
    errorToast: options?.errorToast,
  });

  const approveRequest = useCallback(
    (requestId: string, note?: string, callbacks?: { onSuccess?: () => void; onError?: (err: Error) => void }) =>
      process(requestId, { note: note || undefined }, callbacks),
    [process]
  );

  return { approveRequest, ...state };
}

/**
 * Hook to reject a manual payment request (MASTER_ADMIN only)
 */
interface UseRejectManualPaymentOptions {
  successToast?: React.ReactElement;
  errorToast?: React.ReactElement;
}

const REJECT_SUCCESS_TOAST = (
  <SuccessToast title="Request rejected" description="The requester can see the rejection reason" />
);

export function useRejectManualPayment(options?: UseRejectManualPaymentOptions) {
  const { process, ...state } = useProcessManualPayment({
    action: "reject",
    fallbackError: "Failed to reject request",
    defaultSuccessToast: REJECT_SUCCESS_TOAST,
    defaultErrorTitle: "Rejection failed",
    successToast: options?.successToast,
    errorToast: options?.errorToast,
  });

  const rejectRequest = useCallback(
    (requestId: string, reason: string, callbacks?: { onSuccess?: () => void; onError?: (err: Error) => void }) =>
      process(requestId, { reason }, callbacks),
    [process]
  );

  return { rejectRequest, ...state };
}

// ═══════════════════════════════════════════════════════════════════
// PRESIGNED URL HOOK
// ═══════════════════════════════════════════════════════════════════

interface PresignedUpload {
  filename: string;
  uploadUrl: string;
  key: string;
  expiresAt: string;
}

interface GetPresignedUploadUrlsResponse {
  info: string;
  uploads: PresignedUpload[];
}

/**
 * Get presigned URLs for uploading files to R2
 */
export async function getPresignedUploadUrls(
  files: Array<{ filename: string; contentType: string }>,
): Promise<PresignedUpload[]> {
  const response = await authorizedFetch(`${BACKEND_URL}/admin/uploads/presign`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files }),
  });

  if (!response.ok) {
    throw await readFetchError(response, "Failed to get presigned URLs");
  }

  const data = (await response.json()) as GetPresignedUploadUrlsResponse;
  return data.uploads;
}

/**
 * Upload a file to R2 using a presigned URL
 */
export async function uploadFileToR2(file: File, uploadUrl: string): Promise<void> {
  const response = await fetch(uploadUrl, {
    method: "PUT",
    body: file,
    headers: {
      "Content-Type": file.type,
    },
  });
  
  if (!response.ok) {
    throw new Error(`Failed to upload ${file.name}: ${response.statusText}`);
  }
}

/**
 * Upload multiple files to R2 and return their keys
 */
export async function uploadFilesToR2(files: File[]): Promise<string[]> {
  if (files.length === 0) return [];
  
  // Get presigned URLs for all files
  const presignedUrls = await getPresignedUploadUrls(
    files.map((f) => ({ filename: f.name, contentType: f.type })),
  );
  
  // Upload each file
  const uploadPromises = files.map((file, index) => {
    const presigned = presignedUrls[index];
    return uploadFileToR2(file, presigned.uploadUrl).then(() => presigned.key);
  });
  
  return Promise.all(uploadPromises);
}

// ═══════════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════════

export const MANUAL_PASS_TYPES = {
  YATRI: { 
    name: "Yatri Pass", 
    benefits: "No add-ons", 
    description: "Standard festival pass with event access only",
    isZonal: false 
  },
  DARBAR: { 
    name: "Darbar Pass", 
    benefits: "Accommodation", 
    description: "Premium pass with accommodation included",
    isZonal: false 
  },
  SWARNIM: { 
    name: "Swarnim Pass", 
    benefits: "Food + Accommodation", 
    description: "Gold tier pass with food and accommodation",
    isZonal: false 
  },
  ZONAL_SINGLE: { 
    name: "Zonal Single Event", 
    benefits: "1 event access", 
    description: "Access to 1 event at zonal college",
    isZonal: true 
  },
  ZONAL_MULTI: { 
    name: "Zonal Multi Event", 
    benefits: "Unlimited events", 
    description: "Unlimited event access at zonal college",
    isZonal: true 
  },
} as const;

export const PAYMENT_METHODS = {
  UPI: "UPI",
  NETBANKING: "Net Banking",
  WALLET: "Wallet",
  CASH: "Cash",
} as const;

export const REQUEST_STATUS_COLORS: Record<RequestStatus, string> = {
  PENDING: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200",
  APPROVED: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200",
  REJECTED: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200",
};

"use client";

import { useState, useEffect, useCallback } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { SidebarProvider } from "@/hooks";
import { AuthGuard } from "@/components/auth";
import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import {
  useManualPaymentRequests,
  useMyPaymentRequests,
  useApproveManualPayment,
  useRejectManualPayment,
  useBulkUserLookup,
  useCreateManualPaymentRequest,
  uploadFilesToR2,
  MANUAL_PASS_TYPES,
  PAYMENT_METHODS,
  REQUEST_STATUS_COLORS,
  MAX_USERS_PER_REQUEST,
  MAX_BONAFIDE_FILES,
  MAX_PROCESS_NOTE_LENGTH,
  MAX_COLLEGE_SLUG_LENGTH,
  type RequestStatus,
  type ManualPaymentRequest,
  type ManualPassType,
  type PaymentMethod,
} from "@/lib/api/hooks";
import { BACKEND_URL } from "@/lib/api/constants";
import { extractBodyErrorMessage, extractErrorMessage } from "@/lib/api/helper/functions/error.functions";
import { authorizedFetch } from "@/lib/api/helper/functions/fetch.functions";
import { ErrorToast } from "@/components/ui/toasts";
import { useAdminSession } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/loader/Skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  RefreshCw,
  Plus,
  CheckCircle,
  XCircle,
  Clock,
  Users,
  IndianRupee,
  FileText,
  Eye,
  Upload,
  X,
  AlertCircle,
} from "lucide-react";

// ═══════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatINR(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}

// ═══════════════════════════════════════════════════════════════════
// STATUS BADGE
// ═══════════════════════════════════════════════════════════════════

function StatusBadge({ status }: { status: RequestStatus }) {
  const icons = {
    PENDING: Clock,
    APPROVED: CheckCircle,
    REJECTED: XCircle,
  };
  const Icon = icons[status];

  return (
    <Badge className={`${REQUEST_STATUS_COLORS[status]} flex items-center gap-1`}>
      <Icon className="h-3 w-3" />
      {status}
    </Badge>
  );
}

// ═══════════════════════════════════════════════════════════════════
// REQUEST DETAILS MODAL
// ═══════════════════════════════════════════════════════════════════

interface BonafideUrl {
  index: number;
  key: string;
  url: string;
  expiresAt: string;
  isImage: boolean;
  extension: string;
}

interface RequestDetailsModalProps {
  request: ManualPaymentRequest | null;
  open: boolean;
  onClose: () => void;
}

function RequestDetailsModal({ request, open, onClose }: RequestDetailsModalProps) {
  // Fetched bonafide URLs, keyed by the request they belong to. Loading state
  // is derived (no synchronous setState inside the effect).
  const [bonafideResult, setBonafideResult] = useState<{ requestId: string; urls: BonafideUrl[] } | null>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);

  const bonafideRequestId =
    open && request && request.bonafides.length > 0 ? request.requestId : null;

  // Fetch bonafide URLs when modal opens
  useEffect(() => {
    if (!bonafideRequestId) return;
    let cancelled = false;

    const fetchBonafides = async () => {
      let urls: BonafideUrl[] = [];
      try {
        const response = await authorizedFetch(
          `${BACKEND_URL}/admin/manual-payment/requests/${encodeURIComponent(bonafideRequestId)}/bonafides`,
          { method: "GET" }
        );
        if (!response.ok) {
          const body: unknown = await response.json().catch(() => null);
          throw new Error(extractBodyErrorMessage(body, "Failed to load bonafide files"));
        }
        const data = (await response.json()) as { bonafides?: BonafideUrl[] };
        urls = data.bonafides ?? [];
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : "Failed to load bonafide files";
          toast.custom(() => <ErrorToast title="Could not load bonafides" description={message} />);
        }
      }
      if (!cancelled) {
        setBonafideResult({ requestId: bonafideRequestId, urls });
      }
    };

    void fetchBonafides();
    return () => {
      cancelled = true;
    };
  }, [bonafideRequestId]);

  const hasCurrentBonafides = bonafideRequestId !== null && bonafideResult?.requestId === bonafideRequestId;
  const bonafideUrls: BonafideUrl[] = hasCurrentBonafides && bonafideResult ? bonafideResult.urls : [];
  const loadingBonafides = bonafideRequestId !== null && !hasCurrentBonafides;

  // Drop cached (short-lived presigned) URLs on close so a reopen refetches.
  const handleClose = useCallback(() => {
    setBonafideResult(null);
    onClose();
  }, [onClose]);

  if (!request) return null;

  const passConfig = MANUAL_PASS_TYPES[request.passType];

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="w-full sm:max-w-2xl max-h-[80vh] overflow-y-auto bg-white dark:bg-zinc-900">
        <DialogHeader>
          <DialogTitle>Request Details - {request.requestId}</DialogTitle>
          <DialogDescription>
            Created on {formatDate(request.createdAt)}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          {/* Status & Basic Info */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label className="text-muted-foreground">Status</Label>
              <div className="mt-1">
                <StatusBadge status={request.status} />
              </div>
            </div>
            <div>
              <Label className="text-muted-foreground">Pass Type</Label>
              <p className="mt-1 font-medium">{passConfig.name}</p>
            </div>
            <div>
              <Label className="text-muted-foreground">Payment Method</Label>
              <p className="mt-1 font-medium">{PAYMENT_METHODS[request.paymentMethod]}</p>
            </div>
            <div>
              <Label className="text-muted-foreground">Total Amount</Label>
              <p className="mt-1 font-medium text-lg">{formatINR(request.amount)}</p>
            </div>
            {request.collegeSlug && (
              <div>
                <Label className="text-muted-foreground">College (Zonal)</Label>
                <p className="mt-1 font-medium">{request.collegeSlug}</p>
              </div>
            )}
            <div>
              <Label className="text-muted-foreground">Amount per User</Label>
              <p className="mt-1 font-medium">
                {formatINR(request.amount / request.numberOfPasses)}
              </p>
            </div>
          </div>

          {/* Requestor Info */}
          <div className="border-t pt-4">
            <Label className="text-muted-foreground">Requested By</Label>
            <div className="mt-2 p-3 rounded-lg bg-muted/50 border">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary font-semibold">
                  {request.requestedByName?.charAt(0)?.toUpperCase() || request.requestedBy.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">
                    {request.requestedByName || "Unknown"}
                  </p>
                  <p className="text-sm text-muted-foreground truncate">{request.requestedBy}</p>
                </div>
                {request.requestedByRole && (
                  <Badge variant="outline" className="text-xs">
                    {request.requestedByRole.replace("_", " ")}
                  </Badge>
                )}
              </div>
            </div>
          </div>

          {/* Users */}
          <div>
            <Label className="text-muted-foreground">Users ({request.users.length})</Label>
            <div className="mt-2 max-h-48 overflow-y-auto border rounded-md">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>KY ID</TableHead>
                    <TableHead>Email</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {request.users.map((user) => (
                    <TableRow key={user.userId}>
                      <TableCell className="font-mono text-sm">{user.kyId}</TableCell>
                      <TableCell>{user.email}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Bonafides */}
          {request.bonafides.length > 0 && (
            <div>
              <Label className="text-muted-foreground">
                Payment Proofs ({request.bonafides.length})
              </Label>
              {loadingBonafides ? (
                <div className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  Loading documents...
                </div>
              ) : bonafideUrls.length > 0 ? (
                <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {bonafideUrls.map((bonafide) => (
                    <div
                      key={bonafide.index}
                      className="relative group rounded-lg border overflow-hidden bg-muted/30"
                    >
                      {bonafide.isImage ? (
                        <button
                          type="button"
                          onClick={() => setSelectedImage(bonafide.url)}
                          className="w-full aspect-square relative cursor-pointer hover:opacity-90 transition-opacity"
                        >
                          <img
                            src={bonafide.url}
                            alt={`Document ${bonafide.index + 1}`}
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                            <Eye className="h-6 w-6 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                          </div>
                        </button>
                      ) : (
                        <a
                          href={bonafide.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex flex-col items-center justify-center aspect-square p-4 hover:bg-muted/50 transition-colors"
                        >
                          <FileText className="h-10 w-10 text-muted-foreground mb-2" />
                          <span className="text-xs text-muted-foreground uppercase font-medium">
                            {bonafide.extension}
                          </span>
                          <span className="text-xs text-primary mt-1">Click to view</span>
                        </a>
                      )}
                      <div className="p-2 border-t bg-background/80 text-center">
                        <p className="text-xs font-medium">Document {bonafide.index + 1}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  {request.bonafides.map((key, i) => (
                    <Badge key={i} variant="outline" className="flex items-center gap-1">
                      <FileText className="h-3 w-3" />
                      Document {i + 1}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Image Lightbox */}
          {selectedImage && (
            <Dialog open={!!selectedImage} onOpenChange={() => setSelectedImage(null)}>
              <DialogContent className="max-w-4xl p-2 bg-black/90">
                <button
                  onClick={() => setSelectedImage(null)}
                  className="absolute top-2 right-2 z-10 p-2 rounded-full bg-black/50 hover:bg-black/70 text-white"
                >
                  <X className="h-5 w-5" />
                </button>
                <img
                  src={selectedImage}
                  alt="Document preview"
                  className="w-full h-auto max-h-[80vh] object-contain rounded"
                />
              </DialogContent>
            </Dialog>
          )}

          {/* Processing Info - Approved/Rejected */}
          {request.status !== "PENDING" && (
            <div className="border-t pt-4">
              <Label className="text-muted-foreground">
                {request.status === "APPROVED" ? "Approved By" : "Rejected By"}
              </Label>
              <div className="mt-2 p-3 rounded-lg border bg-muted/30">
                <div className="flex items-center gap-3 mb-3">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-full font-semibold ${
                    request.status === "APPROVED" 
                      ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" 
                      : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                  }`}>
                    {request.processedByName?.charAt(0)?.toUpperCase() || request.processedBy?.charAt(0)?.toUpperCase() || "?"}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">
                      {request.processedByName || "Unknown"}
                    </p>
                    <p className="text-sm text-muted-foreground truncate">{request.processedBy || "-"}</p>
                  </div>
                  {request.processedByRole && (
                    <Badge variant="outline" className="text-xs">
                      {request.processedByRole.replace("_", " ")}
                    </Badge>
                  )}
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-muted-foreground">Processed At</p>
                    <p className="font-medium">
                      {request.processedAt ? formatDate(request.processedAt) : "-"}
                    </p>
                  </div>
                </div>

                {/* Show Note/Reason */}
                {request.processNote && (
                  <div className={`mt-3 p-3 rounded-md ${
                    request.status === "APPROVED" 
                      ? "bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800" 
                      : "bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800"
                  }`}>
                    <p className={`text-xs font-medium mb-1 ${
                      request.status === "APPROVED" 
                        ? "text-green-700 dark:text-green-400" 
                        : "text-red-700 dark:text-red-400"
                    }`}>
                      {request.status === "APPROVED" ? "Approval Note" : "Rejection Reason"}
                    </p>
                    <p className={`text-sm ${
                      request.status === "APPROVED" 
                        ? "text-green-800 dark:text-green-300" 
                        : "text-red-800 dark:text-red-300"
                    }`}>
                      {request.processNote}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ═══════════════════════════════════════════════════════════════════
// APPROVE MODAL
// ═══════════════════════════════════════════════════════════════════

interface ApproveModalProps {
  request: ManualPaymentRequest | null;
  open: boolean;
  onClose: () => void;
  onConfirm: (note?: string) => void;
  isPending: boolean;
}

const ApproveFormSchema = z.object({
  note: z
    .string()
    .trim()
    .max(MAX_PROCESS_NOTE_LENGTH, `Note cannot exceed ${MAX_PROCESS_NOTE_LENGTH} characters`),
});

type ApproveFormData = z.infer<typeof ApproveFormSchema>;

function ApproveModal({ request, open, onClose, onConfirm, isPending }: ApproveModalProps) {
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<ApproveFormData>({
    resolver: zodResolver(ApproveFormSchema),
    mode: "onChange",
    defaultValues: { note: "" },
  });
  const note = useWatch({ control, name: "note" });

  const handleClose = () => {
    reset();
    onClose();
  };

  const onSubmit = (data: ApproveFormData) => onConfirm(data.note || undefined);

  if (!request) return null;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="bg-white dark:bg-zinc-900">
        <DialogHeader>
          <DialogTitle>Approve Payment Request</DialogTitle>
          <DialogDescription>
            This will create passes for {request.numberOfPasses} user(s) and mark their
            payments as verified.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-lg border p-4 bg-muted/50">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <span className="text-muted-foreground">Request ID:</span>{" "}
                <span className="font-mono">{request.requestId}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Amount:</span>{" "}
                <span className="font-medium">{formatINR(request.amount)}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Pass Type:</span>{" "}
                <span className="font-medium">
                  {MANUAL_PASS_TYPES[request.passType].name}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Users:</span>{" "}
                <span className="font-medium">{request.numberOfPasses}</span>
              </div>
            </div>
          </div>

          <div>
            <Label htmlFor="approval-note">Note (optional)</Label>
            <Textarea
              id="approval-note"
              placeholder="Add a note for this approval..."
              maxLength={MAX_PROCESS_NOTE_LENGTH}
              {...register("note")}
              className="mt-1"
            />
            <div className="mt-1 flex justify-between text-xs">
              <span className="text-red-500">{errors.note?.message}</span>
              <span className="text-muted-foreground">
                {note.length}/{MAX_PROCESS_NOTE_LENGTH}
              </span>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit(onSubmit)}
            disabled={isPending || !!errors.note}
            className="bg-green-600 hover:bg-green-700"
          >
            {isPending ? "Approving..." : "Approve Request"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ═══════════════════════════════════════════════════════════════════
// REJECT MODAL
// ═══════════════════════════════════════════════════════════════════

interface RejectModalProps {
  request: ManualPaymentRequest | null;
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  isPending: boolean;
}

const RejectFormSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, "Rejection reason is required")
    .max(MAX_PROCESS_NOTE_LENGTH, `Reason cannot exceed ${MAX_PROCESS_NOTE_LENGTH} characters`),
});

type RejectFormData = z.infer<typeof RejectFormSchema>;

function RejectModal({ request, open, onClose, onConfirm, isPending }: RejectModalProps) {
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isValid },
  } = useForm<RejectFormData>({
    resolver: zodResolver(RejectFormSchema),
    mode: "onChange",
    defaultValues: { reason: "" },
  });
  const reason = useWatch({ control, name: "reason" });

  const handleClose = () => {
    reset();
    onClose();
  };

  const onSubmit = (data: RejectFormData) => onConfirm(data.reason);

  if (!request) return null;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="bg-white dark:bg-zinc-900">
        <DialogHeader>
          <DialogTitle>Reject Payment Request</DialogTitle>
          <DialogDescription>
            Please provide a reason for rejecting this request.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-lg border p-4 bg-muted/50">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <span className="text-muted-foreground">Request ID:</span>{" "}
                <span className="font-mono">{request.requestId}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Users:</span>{" "}
                <span className="font-medium">{request.numberOfPasses}</span>
              </div>
            </div>
          </div>

          <div>
            <Label htmlFor="rejection-reason">Reason *</Label>
            <Textarea
              id="rejection-reason"
              placeholder="Enter rejection reason..."
              maxLength={MAX_PROCESS_NOTE_LENGTH}
              {...register("reason")}
              className="mt-1"
              required
            />
            <div className="mt-1 flex justify-between text-xs">
              <span className="text-red-500">{errors.reason?.message}</span>
              <span className="text-muted-foreground">
                {reason.length}/{MAX_PROCESS_NOTE_LENGTH}
              </span>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={handleSubmit(onSubmit)}
            disabled={isPending || !isValid}
          >
            {isPending ? "Rejecting..." : "Reject Request"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ═══════════════════════════════════════════════════════════════════
// CREATE REQUEST MODAL
// ═══════════════════════════════════════════════════════════════════

interface CreateRequestModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const PASS_TYPE_KEYS = Object.keys(MANUAL_PASS_TYPES) as ManualPassType[];
const PAYMENT_METHOD_KEYS = Object.keys(PAYMENT_METHODS) as PaymentMethod[];

function isManualPassType(value: string): value is ManualPassType {
  return (PASS_TYPE_KEYS as string[]).includes(value);
}

function isPaymentMethod(value: string): value is PaymentMethod {
  return (PAYMENT_METHOD_KEYS as string[]).includes(value);
}

function isZonalPassType(value: string): boolean {
  return value === "ZONAL_SINGLE" || value === "ZONAL_MULTI";
}

const SelectedUserSchema = z.object({
  userId: z.string().min(1),
  kyId: z.string().min(1),
  email: z.string().email(),
  name: z.string().nullable(),
  isPaidUser: z.boolean(),
});

type SelectedUser = z.infer<typeof SelectedUserSchema>;

// Mirrors backend limits in schemas/admin/manualPayment.schema.ts
const CreateRequestFormSchema = z
  .object({
    users: z
      .array(SelectedUserSchema)
      .min(1, "Add at least one user")
      .max(MAX_USERS_PER_REQUEST, `Maximum ${MAX_USERS_PER_REQUEST} users per request`),
    passType: z.string().refine(isManualPassType, "Select a pass type"),
    paymentMethod: z.string().refine(isPaymentMethod, "Select a payment method"),
    amount: z
      .string()
      .min(1, "Amount is required")
      .refine((v) => /^\d*\.?\d*$/.test(v) && !Number.isNaN(parseFloat(v)) && parseFloat(v) >= 0, "Enter a valid amount"),
    collegeSlug: z
      .string()
      .trim()
      .max(MAX_COLLEGE_SLUG_LENGTH, `College slug cannot exceed ${MAX_COLLEGE_SLUG_LENGTH} characters`),
    bonafideFiles: z
      .array(z.instanceof(File))
      .min(1, "Upload at least one payment proof")
      .max(MAX_BONAFIDE_FILES, `Maximum ${MAX_BONAFIDE_FILES} files per request`),
  })
  .refine((data) => !isZonalPassType(data.passType) || data.collegeSlug.length > 0, {
    message: "College slug is required for zonal passes",
    path: ["collegeSlug"],
  });

/** Raw form values (passType/paymentMethod are "" until chosen). */
type CreateRequestFormInput = z.input<typeof CreateRequestFormSchema>;
/** Validated values (passType/paymentMethod narrowed by the refinements). */
type CreateRequestFormOutput = z.output<typeof CreateRequestFormSchema>;

const CREATE_REQUEST_DEFAULTS: CreateRequestFormInput = {
  users: [],
  passType: "",
  paymentMethod: "",
  amount: "",
  collegeSlug: "",
  bonafideFiles: [],
};

function CreateRequestModal({ open, onClose, onSuccess }: CreateRequestModalProps) {
  // Lookup UI state (not part of the submitted form)
  const [kyIdInput, setKyIdInput] = useState("");
  const [lookupKyIds, setLookupKyIds] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const {
    control,
    setValue,
    reset,
    handleSubmit: handleFormSubmit,
    formState: { errors, isValid },
  } = useForm<CreateRequestFormInput, unknown, CreateRequestFormOutput>({
    resolver: zodResolver(CreateRequestFormSchema),
    mode: "onChange",
    defaultValues: CREATE_REQUEST_DEFAULTS,
  });

  const selectedUsers = useWatch({ control, name: "users" });
  const passType = useWatch({ control, name: "passType" });
  const paymentMethod = useWatch({ control, name: "paymentMethod" });
  const amount = useWatch({ control, name: "amount" });
  const collegeSlug = useWatch({ control, name: "collegeSlug" });
  const bonafideFiles = useWatch({ control, name: "bonafideFiles" });

  const fieldUpdateOptions = { shouldValidate: true, shouldDirty: true } as const;

  // Lookup hook (returns users deduped by userId)
  const { users: lookedUpUsers, notFound, isLoading: isLookingUp } = useBulkUserLookup(lookupKyIds);

  // Create mutation
  const { createRequest, isPending: isCreating } = useCreateManualPaymentRequest();

  // Reset form when modal closes
  const handleClose = () => {
    setKyIdInput("");
    setLookupKyIds([]);
    setUploadError(null);
    reset(CREATE_REQUEST_DEFAULTS);
    onClose();
  };

  // Handle KY ID lookup (backend lookup is case-insensitive, so dedupe that way)
  const handleLookup = () => {
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const raw of kyIdInput.split(/[,\n]/)) {
      const id = raw.trim();
      const normalized = id.toUpperCase();
      if (id.length > 0 && !seen.has(normalized)) {
        seen.add(normalized);
        ids.push(id);
      }
    }

    if (ids.length > 0) {
      setLookupKyIds(ids);
    }
  };

  // Add looked up users to selection (deduped by userId, capped at the backend limit)
  const handleAddUsers = () => {
    const existing = new Set(selectedUsers.map((u) => u.userId));
    const newUsers: SelectedUser[] = [];
    for (const u of lookedUpUsers) {
      if (existing.has(u.userId)) continue;
      existing.add(u.userId);
      newUsers.push({
        userId: u.userId,
        kyId: u.kyId,
        email: u.email,
        name: u.name,
        isPaidUser: u.isPaidUser,
      });
    }

    const remaining = MAX_USERS_PER_REQUEST - selectedUsers.length;
    if (newUsers.length > remaining) {
      setUploadError(
        `Maximum ${MAX_USERS_PER_REQUEST} users per request. Only ${Math.max(remaining, 0)} more can be added.`
      );
      return;
    }

    setValue("users", [...selectedUsers, ...newUsers], fieldUpdateOptions);
    setKyIdInput("");
    setLookupKyIds([]);
  };

  // Remove user from selection
  const handleRemoveUser = (userId: string) => {
    setValue("users", selectedUsers.filter((u) => u.userId !== userId), fieldUpdateOptions);
  };

  // Handle bonafide file selection
  const handleBonafideFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    // Allow re-selecting the same file after removing it
    e.target.value = "";
    setUploadError(null);

    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "application/pdf"];
    const maxSize = 2 * 1024 * 1024; // 2MB

    const validFiles: File[] = [];
    for (const file of files) {
      if (!allowedTypes.includes(file.type)) {
        setUploadError(`Invalid file type: ${file.name}. Only JPG, PNG, PDF allowed.`);
        return;
      }
      if (file.size > maxSize) {
        setUploadError(`File too large: ${file.name}. Max 2MB allowed.`);
        return;
      }
      validFiles.push(file);
    }

    if (bonafideFiles.length + validFiles.length > MAX_BONAFIDE_FILES) {
      setUploadError(`Maximum ${MAX_BONAFIDE_FILES} files per request.`);
      return;
    }

    setValue("bonafideFiles", [...bonafideFiles, ...validFiles], fieldUpdateOptions);
  };

  // Remove bonafide file
  const handleRemoveBonafide = (index: number) => {
    setValue("bonafideFiles", bonafideFiles.filter((_, i) => i !== index), fieldUpdateOptions);
  };

  // Check if pass type is zonal
  const isZonalPass = isZonalPassType(passType);

  // Handle submit (runs only after zod validation passes)
  const onValidSubmit = async (data: CreateRequestFormOutput) => {
    if (isUploading) return;

    try {
      setIsUploading(true);
      setUploadError(null);

      // Upload files to R2 first
      const bonafideKeys = await uploadFilesToR2(data.bonafideFiles);

      // Create the request with R2 keys
      createRequest(
        {
          users: data.users.map((u) => ({
            userId: u.userId,
            kyId: u.kyId,
            email: u.email,
          })),
          passType: data.passType,
          paymentMethod: data.paymentMethod,
          amount: parseFloat(data.amount),
          collegeSlug: isZonalPassType(data.passType) ? data.collegeSlug : undefined,
          bonafides: bonafideKeys,
        },
        {
          onSuccess: () => {
            handleClose();
            onSuccess();
          },
          onError: (error) => {
            setUploadError(extractErrorMessage(error, "Failed to create request. Please try again."));
          },
        }
      );
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Failed to upload files");
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmit = handleFormSubmit(onValidSubmit);

  // Step completion status
  const step1Complete = selectedUsers.length > 0 && !errors.users;
  const step2Complete = !!passType && (!isZonalPass || !!collegeSlug.trim()) && !errors.collegeSlug;
  const step3Complete = !!paymentMethod && amount !== "" && parseFloat(amount) >= 0;
  const step4Complete = bonafideFiles.length > 0 && !errors.bonafideFiles;

  // First zod error to show in the footer
  const formErrorMessage =
    errors.users?.message ??
    errors.collegeSlug?.message ??
    errors.bonafideFiles?.message ??
    errors.amount?.message;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="w-[95vw] !max-w-5xl max-h-[90vh] overflow-y-auto bg-background p-0 sm:w-full">
        {/* Loading Overlay */}
        {(isUploading || isCreating) && (
          <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-background/80 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-4 p-8 rounded-2xl bg-card border shadow-lg">
              <div className="relative">
                <RefreshCw className="h-10 w-10 text-primary animate-spin" />
              </div>
              <div className="text-center">
                <p className="font-semibold text-lg">
                  {isUploading ? "Uploading files..." : "Creating request..."}
                </p>
                <p className="text-sm text-muted-foreground mt-1">
                  {isUploading 
                    ? `Uploading ${bonafideFiles.length} file(s) to storage`
                    : "Submitting payment request for approval"
                  }
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Header */}
        <div className="sticky top-0 z-10 bg-background border-b px-4 sm:px-6 py-3 sm:py-4">
          <DialogHeader>
            <DialogTitle className="text-lg sm:text-xl font-semibold">
              Create Manual Payment Request
            </DialogTitle>
            <DialogDescription className="text-xs sm:text-sm">
              Submit a bulk payment verification for users who paid offline.
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* Body: two-column layout on large screens.
            LEFT  = Step 1 (Add Users) — the data-heavy part gets its own column.
            RIGHT = Steps 2–4 (Pass, Payment, Proof) stacked. */}
        <div className="grid grid-cols-1 gap-x-8 gap-y-8 px-4 py-4 sm:px-6 sm:py-6 lg:grid-cols-2">
          {/* ─────────────── LEFT COLUMN ─────────────── */}
          <section className="space-y-4 lg:border-r lg:border-border lg:pr-8">
            {/* Step 1: User Lookup */}
            <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium ${
                step1Complete 
                  ? "bg-green-500 text-white" 
                  : "bg-muted text-muted-foreground"
              }`}>
                {step1Complete ? <CheckCircle className="h-4 w-4" /> : "1"}
              </div>
              <div>
                <h3 className="font-medium">Add Users</h3>
                <p className="text-sm text-muted-foreground">Enter KY IDs to lookup users</p>
              </div>
            </div>
            
            <div className="ml-0 sm:ml-11 space-y-3">
              <Textarea
                placeholder="Enter KY IDs (comma or newline separated)&#10;e.g. KY-2027-ABC123, KY-2027-XYZ789"
                value={kyIdInput}
                onChange={(e) => setKyIdInput(e.target.value)}
                className="min-h-[80px] resize-none"
              />
              <Button 
                variant="secondary" 
                size="sm"
                onClick={handleLookup}
                disabled={!kyIdInput.trim() || isLookingUp}
              >
                {isLookingUp ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                    Looking up...
                  </>
                ) : (
                  <>
                    <Users className="h-4 w-4 mr-2" />
                    Lookup Users
                  </>
                )}
              </Button>

              {/* Lookup Results */}
              {lookupKyIds.length > 0 && !isLookingUp && (
                <div className="rounded-lg border bg-muted/30 p-4 space-y-3">
                  <p className="text-sm font-medium">
                    Found {lookedUpUsers.length} of {lookupKyIds.length} users
                  </p>
                  
                  {lookedUpUsers.length > 0 && (
                    <div className="max-h-32 overflow-y-auto rounded border bg-background">
                      <Table>
                        <TableBody>
                          {lookedUpUsers.map((user) => (
                            <TableRow key={user.userId} className={user.isPaidUser ? "bg-amber-50 dark:bg-amber-950/30" : ""}>
                              <TableCell className="font-mono text-xs py-2">{user.kyId}</TableCell>
                              <TableCell className="text-sm py-2">{user.email}</TableCell>
                              <TableCell className="py-2">
                                {user.isPaidUser && (
                                  <Badge variant="outline" className="text-amber-600 dark:text-amber-400 text-xs">
                                    Already Paid
                                  </Badge>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}

                  {notFound.length > 0 && (
                    <p className="text-sm text-red-500">
                      Not found: {notFound.join(", ")}
                    </p>
                  )}

                  {lookedUpUsers.length > 0 && (
                    <Button size="sm" onClick={handleAddUsers}>
                      <Plus className="h-4 w-4 mr-2" />
                      Add {lookedUpUsers.length} User(s)
                    </Button>
                  )}
                </div>
              )}

              {/* Selected Users */}
              {selectedUsers.length > 0 && (
                <div className="rounded-lg border p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium">
                      Selected Users ({selectedUsers.length})
                    </p>
                    <Badge variant="secondary">{selectedUsers.length} selected</Badge>
                  </div>
                  <div className="max-h-32 overflow-y-auto rounded border bg-background">
                    <Table>
                      <TableBody>
                        {selectedUsers.map((user) => (
                          <TableRow key={user.userId}>
                            <TableCell className="font-mono text-xs py-2">{user.kyId}</TableCell>
                            <TableCell className="text-sm py-2">{user.email}</TableCell>
                            <TableCell className="py-2 w-8">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 w-6 p-0"
                                onClick={() => handleRemoveUser(user.userId)}
                              >
                                <X className="h-3 w-3 text-muted-foreground hover:text-red-500" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}
            </div>
            </div>
          </section>

          {/* ─────────────── RIGHT COLUMN ─────────────── */}
          <section className="space-y-6">
            {/* Step 2: Select Pass Type */}
            <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium ${
                step2Complete 
                  ? "bg-green-500 text-white" 
                  : "bg-muted text-muted-foreground"
              }`}>
                {step2Complete ? <CheckCircle className="h-4 w-4" /> : "2"}
              </div>
              <div>
                <h3 className="font-medium">Select Pass Type</h3>
                <p className="text-sm text-muted-foreground">Choose the pass to assign</p>
              </div>
            </div>
            
            <div className="ml-0 sm:ml-11 space-y-4">
              <div className="grid grid-cols-2 gap-2 sm:gap-3">
                {Object.entries(MANUAL_PASS_TYPES).map(([key, config]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setValue("passType", key, fieldUpdateOptions)}
                    className={`group relative p-3 sm:p-4 rounded-xl border-2 text-left transition-all duration-200 ${
                      passType === key
                        ? "border-primary bg-primary/5 shadow-sm"
                        : "border-border hover:border-primary/50 hover:bg-muted/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5 sm:space-y-1 min-w-0 flex-1">
                        <p className={`font-semibold text-sm sm:text-base ${passType === key ? "text-primary" : "text-foreground"}`}>
                          {config.name}
                        </p>
                        <p className="text-xs text-muted-foreground leading-snug">
                          {config.benefits}
                        </p>
                      </div>
                      <div className={`flex-shrink-0 flex h-4 w-4 sm:h-5 sm:w-5 items-center justify-center rounded-full border-2 transition-colors ${
                        passType === key 
                          ? "border-primary bg-primary" 
                          : "border-muted-foreground/30"
                      }`}>
                        {passType === key && (
                          <CheckCircle className="h-2.5 w-2.5 sm:h-3 sm:w-3 text-primary-foreground" />
                        )}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              
              {/* Zonal College Slug */}
              {isZonalPass && (
                <div className="space-y-2 p-4 rounded-lg bg-muted/50 border">
                  <Label className="text-sm font-medium">College Slug (Required for Zonal)</Label>
                  <input
                    type="text"
                    value={collegeSlug}
                    onChange={(e) => setValue("collegeSlug", e.target.value, fieldUpdateOptions)}
                    maxLength={MAX_COLLEGE_SLUG_LENGTH}
                    placeholder="e.g. rgipt, bhu, iitk"
                    className="flex h-10 w-full max-w-xs rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="border-t" />

          {/* Step 3: Payment Details */}
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium ${
                step3Complete 
                  ? "bg-green-500 text-white" 
                  : "bg-muted text-muted-foreground"
              }`}>
                {step3Complete ? <CheckCircle className="h-4 w-4" /> : "3"}
              </div>
              <div>
                <h3 className="font-medium">Payment Details</h3>
                <p className="text-sm text-muted-foreground">Enter payment information</p>
              </div>
            </div>
            
            <div className="ml-0 sm:ml-11 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-sm">Payment Method</Label>
                <Select value={paymentMethod} onValueChange={(value) => setValue("paymentMethod", value, fieldUpdateOptions)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select method..." />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(PAYMENT_METHODS).map(([key, label]) => (
                      <SelectItem key={key} value={key}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="text-sm">Total Amount</Label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-medium">₹</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^\d*\.?\d*$/.test(val)) {
                        setValue("amount", val, fieldUpdateOptions);
                      }
                    }}
                    placeholder="0"
                    className="flex h-10 w-full rounded-md border border-input bg-background pl-8 pr-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
                {selectedUsers.length > 1 && amount && parseFloat(amount) > 0 && (
                  <p className="text-xs text-muted-foreground">
                    ₹{(parseFloat(amount) / selectedUsers.length).toFixed(2)} per user
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="border-t" />

          {/* Step 4: Bonafides */}
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <div className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium ${
                step4Complete 
                  ? "bg-green-500 text-white" 
                  : "bg-muted text-muted-foreground"
              }`}>
                {step4Complete ? <CheckCircle className="h-4 w-4" /> : "4"}
              </div>
              <div>
                <h3 className="font-medium">Payment Proof</h3>
                <p className="text-sm text-muted-foreground">Upload screenshots or receipts (max {MAX_BONAFIDE_FILES} files, 2MB each)</p>
              </div>
            </div>
            
            <div className="ml-0 sm:ml-11 space-y-3">
              {/* Upload Area */}
              <div className="relative">
                <input
                  type="file"
                  multiple
                  accept=".jpg,.jpeg,.png,.pdf"
                  onChange={handleBonafideFiles}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                />
                <div className="border-2 border-dashed rounded-xl p-4 sm:p-8 text-center hover:border-primary/50 hover:bg-muted/30 transition-colors">
                  <div className="mx-auto w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-muted flex items-center justify-center mb-2 sm:mb-3">
                    <Upload className="h-4 w-4 sm:h-5 sm:w-5 text-muted-foreground" />
                  </div>
                  <p className="text-xs sm:text-sm font-medium">Click to upload or drag and drop</p>
                  <p className="text-[10px] sm:text-xs text-muted-foreground mt-1">JPG, PNG, PDF up to 2MB</p>
                </div>
              </div>
              
              {/* Upload Error */}
              {uploadError && (
                <div className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/50 p-3 rounded-lg border border-red-200 dark:border-red-900">
                  <AlertCircle className="h-4 w-4 flex-shrink-0" />
                  {uploadError}
                </div>
              )}
              
              {/* Uploaded Files List with Preview */}
              {bonafideFiles.length > 0 && (
                <div className="grid grid-cols-2 gap-3">
                  {bonafideFiles.map((file, index) => {
                    const isImage = file.type.startsWith("image/");
                    const previewUrl = isImage ? URL.createObjectURL(file) : null;
                    
                    return (
                      <div 
                        key={index} 
                        className="relative group rounded-xl border bg-muted/30 overflow-hidden"
                      >
                        {/* Preview Area */}
                        <div className="aspect-square relative">
                          {isImage && previewUrl ? (
                            <img
                              src={previewUrl}
                              alt={file.name}
                              className="w-full h-full object-cover"
                              onLoad={() => URL.revokeObjectURL(previewUrl)}
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center bg-muted/50">
                              <FileText className="h-10 w-10 text-muted-foreground mb-2" />
                              <span className="text-xs text-muted-foreground uppercase font-medium">
                                {file.name.split('.').pop()}
                              </span>
                            </div>
                          )}
                          
                          {/* Remove Button Overlay */}
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={() => handleRemoveBonafide(index)}
                            className="absolute top-2 right-2 h-7 w-7 p-0 opacity-0 group-hover:opacity-100 transition-opacity shadow-lg"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                        
                        {/* File Info */}
                        <div className="p-2 border-t bg-background/80">
                          <p className="text-xs font-medium truncate" title={file.name}>
                            {file.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {(file.size / 1024).toFixed(1)} KB
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          </section>
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 bg-background border-t px-4 sm:px-6 py-3 sm:py-4">
          {/* Backend-limit validation errors from the zod schema */}
          {formErrorMessage && (
            <div className="mb-3 flex items-center gap-2 text-xs sm:text-sm text-red-600 dark:text-red-400">
              <AlertCircle className="h-4 w-4 flex-shrink-0" />
              {formErrorMessage}
            </div>
          )}

          {/* Validation Summary */}
          {!isValid && (
            <div className="mb-3 sm:mb-4 p-2 sm:p-3 rounded-lg bg-muted/50 border">
              <p className="text-[10px] sm:text-xs font-medium text-muted-foreground mb-1.5 sm:mb-2">Complete all steps to submit:</p>
              <div className="flex flex-wrap gap-1.5 sm:gap-2">
                {!step1Complete && (
                  <Badge variant="outline" className="text-[10px] sm:text-xs text-muted-foreground">
                    Add users
                  </Badge>
                )}
                {!step2Complete && (
                  <Badge variant="outline" className="text-[10px] sm:text-xs text-muted-foreground">
                    Select pass
                  </Badge>
                )}
                {!step3Complete && (
                  <Badge variant="outline" className="text-[10px] sm:text-xs text-muted-foreground">
                    Payment details
                  </Badge>
                )}
                {!step4Complete && (
                  <Badge variant="outline" className="text-[10px] sm:text-xs text-muted-foreground">
                    Upload proof
                  </Badge>
                )}
              </div>
            </div>
          )}

          {/* Summary when valid */}
          {isValid && (
            <div className="mb-3 sm:mb-4 p-2 sm:p-3 rounded-lg bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-900">
              <div className="flex items-center gap-2 mb-1.5 sm:mb-2">
                <CheckCircle className="h-3 w-3 sm:h-4 sm:w-4 text-green-600" />
                <p className="text-xs sm:text-sm font-medium text-green-700 dark:text-green-400">Ready to submit</p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-4 text-[10px] sm:text-xs text-green-700 dark:text-green-400">
                <div>
                  <span className="text-green-600/70">Users:</span>{" "}
                  <span className="font-medium">{selectedUsers.length}</span>
                </div>
                <div>
                  <span className="text-green-600/70">Pass:</span>{" "}
                  <span className="font-medium">{MANUAL_PASS_TYPES[passType as keyof typeof MANUAL_PASS_TYPES]?.name}</span>
                </div>
                <div>
                  <span className="text-green-600/70">Amount:</span>{" "}
                  <span className="font-medium">₹{parseFloat(amount).toLocaleString("en-IN")}</span>
                </div>
                <div>
                  <span className="text-green-600/70">Files:</span>{" "}
                  <span className="font-medium">{bonafideFiles.length}</span>
                </div>
              </div>
            </div>
          )}

          <div className="flex gap-2 sm:gap-3 justify-end">
            <Button variant="outline" size="sm" className="text-xs sm:text-sm" onClick={handleClose} disabled={isCreating || isUploading}>
              Cancel
            </Button>
            <Button size="sm" className="text-xs sm:text-sm" onClick={handleSubmit} disabled={!isValid || isCreating || isUploading}>
              {isUploading ? (
                <>
                  <RefreshCw className="h-3 w-3 sm:h-4 sm:w-4 mr-1.5 sm:mr-2 animate-spin" />
                  <span className="hidden sm:inline">Uploading files...</span>
                  <span className="sm:hidden">Uploading...</span>
                </>
              ) : isCreating ? (
                <>
                  <RefreshCw className="h-3 w-3 sm:h-4 sm:w-4 mr-1.5 sm:mr-2 animate-spin" />
                  <span className="hidden sm:inline">Creating request...</span>
                  <span className="sm:hidden">Creating...</span>
                </>
              ) : (
                <>
                  <Plus className="h-3 w-3 sm:h-4 sm:w-4 mr-1.5 sm:mr-2" />
                  <span className="hidden sm:inline">Submit Request</span>
                  <span className="sm:hidden">Submit</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ═══════════════════════════════════════════════════════════════════
// MAIN PAGE CONTENT
// ═══════════════════════════════════════════════════════════════════

function ManualPaymentsPageInner() {
  const { session } = useAdminSession();
  const canProcess = hasPermission(session?.role, "process_manual_payments");
  const canCreate = hasPermission(session?.role, "create_manual_payments");
  const isMasterAdmin = session?.role === "MASTER_ADMIN";

  // View mode: "all" for MASTER_ADMIN, "my" for everyone else
  const [viewMode, setViewMode] = useState<"all" | "my">(isMasterAdmin ? "all" : "my");

  // Filters
  const [statusFilter, setStatusFilter] = useState<RequestStatus | "ALL">("ALL");
  const [page, setPage] = useState(1);

  // Fetch ALL requests (MASTER_ADMIN only)
  const {
    requests: allRequests,
    pagination: allPagination,
    stats: allStats,
    isLoading: isLoadingAll,
    isError: isErrorAll,
    refetch: refetchAll,
  } = useManualPaymentRequests({
    status: statusFilter === "ALL" ? undefined : statusFilter,
    page,
    limit: 20,
    // /manual-payment/requests is MASTER_ADMIN-only; skip the guaranteed 403
    enabled: isMasterAdmin,
  });

  // Fetch MY requests (all roles)
  const {
    requests: myRequests,
    pagination: myPagination,
    stats: myStats,
    isLoading: isLoadingMy,
    isError: isErrorMy,
    refetch: refetchMy,
  } = useMyPaymentRequests({
    status: statusFilter === "ALL" ? undefined : statusFilter,
    page,
    limit: 20,
  });

  // Select the right data based on view mode
  const requests = viewMode === "all" ? allRequests : myRequests;
  const pagination = viewMode === "all" ? allPagination : myPagination;
  const isLoading = viewMode === "all" ? isLoadingAll : isLoadingMy;
  const isError = viewMode === "all" ? isErrorAll : isErrorMy;
  const refetch = viewMode === "all" ? refetchAll : refetchMy;
  
  // Use server-side stats (computed across ALL data, not just current page)
  const stats = viewMode === "all" ? allStats : myStats;

  // Modals
  const [selectedRequest, setSelectedRequest] = useState<ManualPaymentRequest | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  // Mutations
  const { approveRequest, isPending: isApproving } = useApproveManualPayment();
  const { rejectRequest, isPending: isRejecting } = useRejectManualPayment();

  const handleViewDetails = (request: ManualPaymentRequest) => {
    setSelectedRequest(request);
    setDetailsOpen(true);
  };

  const handleApprove = (request: ManualPaymentRequest) => {
    setSelectedRequest(request);
    setApproveOpen(true);
  };

  const handleReject = (request: ManualPaymentRequest) => {
    setSelectedRequest(request);
    setRejectOpen(true);
  };

  const confirmApprove = (note?: string) => {
    if (!selectedRequest) return;
    approveRequest(selectedRequest.requestId, note, {
      onSuccess: () => {
        setApproveOpen(false);
        setSelectedRequest(null);
        refetch(); // Refresh the list
      },
    });
  };

  const confirmReject = (reason: string) => {
    if (!selectedRequest) return;
    rejectRequest(selectedRequest.requestId, reason, {
      onSuccess: () => {
        setRejectOpen(false);
        setSelectedRequest(null);
        refetch(); // Refresh the list
      },
    });
  };

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar />
      <div className="ml-0 flex min-w-0 flex-1 flex-col md:ml-16 lg:ml-60">
        <Topbar />
        <main className="flex-1 p-4 md:p-6 lg:p-8">
          {/* Header */}
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Manual Payments</h1>
              <p className="text-muted-foreground">
                Manage offline payment verification requests
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                <RefreshCw className="h-4 w-4 mr-2" />
                Refresh
              </Button>
              {canCreate && (
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus className="h-4 w-4 mr-2" />
                  New Request
                </Button>
              )}
            </div>
          </div>

          {/* Stats Cards */}
          <div className="mb-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-2xl font-bold">{stats.pending}</p>
                    <p className="text-sm text-muted-foreground">Pending</p>
                  </div>
                  <Clock className="h-8 w-8 text-yellow-500" />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-2xl font-bold">{stats.approved}</p>
                    <p className="text-sm text-muted-foreground">Approved</p>
                  </div>
                  <CheckCircle className="h-8 w-8 text-green-500" />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-2xl font-bold">{stats.rejected}</p>
                    <p className="text-sm text-muted-foreground">Rejected</p>
                  </div>
                  <XCircle className="h-8 w-8 text-red-500" />
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-2xl font-bold">{formatINR(stats.approvedAmount)}</p>
                    <p className="text-sm text-muted-foreground">Approved Amount</p>
                  </div>
                  <IndianRupee className="h-8 w-8 text-blue-500" />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* View Tabs & Filters */}
          <Card className="mb-6">
            <CardHeader className="pb-3">
              <div className="flex flex-col gap-4">
                {/* Tabs for switching between All / My Requests */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <CardTitle className="text-lg">Payment Requests</CardTitle>
                    {isMasterAdmin && (
                      <Tabs value={viewMode} onValueChange={(v) => { setViewMode(v as "all" | "my"); setPage(1); }}>
                        <TabsList className="h-8">
                          <TabsTrigger value="all" className="text-xs px-3">All Requests</TabsTrigger>
                          <TabsTrigger value="my" className="text-xs px-3">My Requests</TabsTrigger>
                        </TabsList>
                      </Tabs>
                    )}
                    {!isMasterAdmin && (
                      <Badge variant="secondary" className="text-xs">My Requests Only</Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Select
                      value={statusFilter}
                      onValueChange={(v) => {
                        setStatusFilter(v as RequestStatus | "ALL");
                        setPage(1);
                      }}
                    >
                      <SelectTrigger className="w-[150px]">
                        <SelectValue placeholder="Filter status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All Status</SelectItem>
                        <SelectItem value="PENDING">Pending</SelectItem>
                        <SelectItem value="APPROVED">Approved</SelectItem>
                        <SelectItem value="REJECTED">Rejected</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="space-y-3">
                  {[...Array(5)].map((_, i) => (
                    <Skeleton key={i} className="h-16 w-full" />
                  ))}
                </div>
              ) : isError ? (
                <div className="text-center py-8 text-muted-foreground">
                  Failed to load requests. Please try again.
                </div>
              ) : requests.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  No payment requests found.
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Request ID</TableHead>
                          <TableHead>Pass Type</TableHead>
                          <TableHead>Users</TableHead>
                          <TableHead>Amount</TableHead>
                          <TableHead>Method</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Created</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {requests.map((request) => (
                          <TableRow key={request.requestId}>
                            <TableCell className="font-mono text-sm">
                              {request.requestId}
                            </TableCell>
                            <TableCell>
                              {MANUAL_PASS_TYPES[request.passType].name}
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1">
                                <Users className="h-4 w-4 text-muted-foreground" />
                                {request.numberOfPasses}
                              </div>
                            </TableCell>
                            <TableCell className="font-medium">
                              {formatINR(request.amount)}
                            </TableCell>
                            <TableCell>
                              {PAYMENT_METHODS[request.paymentMethod]}
                            </TableCell>
                            <TableCell>
                              <StatusBadge status={request.status} />
                            </TableCell>
                            <TableCell className="text-sm text-muted-foreground">
                              {formatDate(request.createdAt)}
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center justify-end gap-1">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleViewDetails(request)}
                                >
                                  <Eye className="h-4 w-4" />
                                </Button>
                                {canProcess && request.status === "PENDING" && (
                                  <>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="text-green-600 hover:text-green-700 hover:bg-green-50"
                                      onClick={() => handleApprove(request)}
                                    >
                                      <CheckCircle className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="text-red-600 hover:text-red-700 hover:bg-red-50"
                                      onClick={() => handleReject(request)}
                                    >
                                      <XCircle className="h-4 w-4" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Pagination */}
                  {pagination.totalPages > 1 && (
                    <div className="flex items-center justify-between mt-4">
                      <p className="text-sm text-muted-foreground">
                        Showing {(page - 1) * pagination.limit + 1} to{" "}
                        {Math.min(page * pagination.limit, pagination.totalCount)} of{" "}
                        {pagination.totalCount} requests
                      </p>
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={page === 1}
                          onClick={() => setPage((p) => p - 1)}
                        >
                          Previous
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={!pagination.hasMore}
                          onClick={() => setPage((p) => p + 1)}
                        >
                          Next
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Permission Info for non-MASTER_ADMIN */}
          {!canProcess && (
            <Card className="border-yellow-200 bg-yellow-50 dark:border-yellow-800 dark:bg-yellow-950">
              <CardContent className="p-4">
                <p className="text-sm text-yellow-800 dark:text-yellow-200">
                  <strong>Note:</strong> Only MASTER_ADMIN can approve or reject payment
                  requests. You can view and create requests, but processing requires
                  elevated permissions.
                </p>
              </CardContent>
            </Card>
          )}
        </main>
      </div>

      {/* Modals */}
      <RequestDetailsModal
        request={selectedRequest}
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
      />
      <ApproveModal
        key={`approve-${selectedRequest?.requestId ?? "none"}`}
        request={selectedRequest}
        open={approveOpen}
        onClose={() => setApproveOpen(false)}
        onConfirm={confirmApprove}
        isPending={isApproving}
      />
      <RejectModal
        key={`reject-${selectedRequest?.requestId ?? "none"}`}
        request={selectedRequest}
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        onConfirm={confirmReject}
        isPending={isRejecting}
      />
      <CreateRequestModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSuccess={() => {
          setCreateOpen(false);
          refetch();
        }}
      />
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// PAGE EXPORT WITH AUTH GUARD
// ═══════════════════════════════════════════════════════════════════

export default function ManualPaymentsPage() {
  return (
    <SidebarProvider>
      <AuthGuard>
        <ManualPaymentsPageInner />
      </AuthGuard>
    </SidebarProvider>
  );
}

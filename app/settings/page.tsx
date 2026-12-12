"use client";

import { useState, useCallback, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { SidebarProvider } from "@/hooks";
import { AuthGuard } from "@/components/auth";
import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { useAdminSession } from "@/lib/auth";
import { useChangePassword, useInvalidateCaches } from "@/lib/api/hooks";
import { THEMES } from "@/components/layout/ThemeToggle";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { SuccessToast } from "@/components/ui/toasts";
import {
  User,
  Mail,
  Shield,
  Lock,
  Eye,
  EyeOff,
  Sun,
  Loader2,
  CheckCircle2,
  KeyRound,
  Database,
  Trash2,
} from "lucide-react";

// ═══════════════════════════════════════════════════════════════════
// SETTINGS PAGE
// ═══════════════════════════════════════════════════════════════════

// ─────────────────────────────────────────────────────────────────
// Theme Option Component
// ─────────────────────────────────────────────────────────────────

interface ThemeOptionProps {
  label: string;
  description: string;
  icon: React.ReactNode;
  accentColor: string;
  isSelected: boolean;
  onClick: () => void;
}

function ThemeOption({ label, description, icon, accentColor, isSelected, onClick }: ThemeOptionProps) {
  return (
    <button
      onClick={onClick}
      className={`
        flex flex-col items-center gap-2 p-4 rounded-xl border-2 transition-all duration-200
        hover:scale-[1.02] active:scale-[0.98]
        ${isSelected
          ? "shadow-md"
          : "border-border hover:border-muted-foreground/30 bg-card/50 hover:bg-card"
        }
      `}
      style={isSelected ? {
        borderColor: accentColor,
        backgroundColor: `${accentColor}10`,
      } : undefined}
    >
      {/* Selection dot */}
      {isSelected && (
        <div 
          className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
          style={{ backgroundColor: accentColor }}
        />
      )}
      
      <div 
        className={`p-2.5 rounded-lg ${!isSelected && "bg-muted/50"}`}
        style={isSelected ? { backgroundColor: `${accentColor}20` } : undefined}
      >
        <div style={isSelected ? { color: accentColor } : undefined}>
          {icon}
        </div>
      </div>
      <div className="text-center">
        <p 
          className={`text-xs font-medium ${!isSelected && "text-foreground"}`}
          style={isSelected ? { color: accentColor } : undefined}
        >
          {label}
        </p>
        <p className="text-[10px] text-muted-foreground mt-0.5">{description}</p>
      </div>
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────
// Password Requirements
// ─────────────────────────────────────────────────────────────────

function PasswordRequirements({ password }: { password: string }) {
  const requirements = [
    { label: "At least 8 characters", met: password.length >= 8 },
    { label: "One uppercase letter", met: /[A-Z]/.test(password) },
    { label: "One lowercase letter", met: /[a-z]/.test(password) },
    { label: "One number", met: /\d/.test(password) },
  ];

  if (!password) return null;

  return (
    <div className="grid grid-cols-2 gap-2 mt-3">
      {requirements.map((req, idx) => (
        <div key={idx} className="flex items-center gap-2 text-xs">
          <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${req.met ? "bg-emerald-500" : "bg-muted-foreground/30"}`} />
          <span className={req.met ? "text-emerald-500" : "text-muted-foreground"}>{req.label}</span>
        </div>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────
// Main Page
// ─────────────────────────────────────────────────────────────────

const PASSWORD_COMPLEXITY = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/;

const ChangePasswordFormSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password must not exceed 128 characters")
      .regex(
        PASSWORD_COMPLEXITY,
        "Password must contain at least one uppercase letter, one lowercase letter, and one number"
      ),
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
  });

type ChangePasswordFormData = z.infer<typeof ChangePasswordFormSchema>;

// Client-only flag without a setState-in-effect (avoids theme hydration mismatch)
const subscribeNoop = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export default function SettingsPage() {
  const router = useRouter();
  const { session, clearSession } = useAdminSession();
  const { theme, setTheme } = useTheme();
  const { changePassword, isPending: isChangingPassword } = useChangePassword({
    successToast: (
      <SuccessToast
        title="Password changed"
        description="All sessions were signed out. Please log in again with your new password."
      />
    ),
  });
  const { invalidateCaches, isPending: isInvalidatingCaches } = useInvalidateCaches();

  const isMasterAdmin = session?.role === "MASTER_ADMIN";

  const mounted = useSyncExternalStore(subscribeNoop, getClientSnapshot, getServerSnapshot);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors, isValid },
  } = useForm<ChangePasswordFormData>({
    resolver: zodResolver(ChangePasswordFormSchema),
    mode: "onChange",
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  const newPassword = useWatch({ control, name: "newPassword" });
  const confirmPassword = useWatch({ control, name: "confirmPassword" });

  const onChangePassword = useCallback(
    (data: ChangePasswordFormData) => {
      changePassword(
        { currentPassword: data.currentPassword, newPassword: data.newPassword },
        {
          onSuccess: () => {
            // Backend revokes every session on password change, so the
            // current access/refresh tokens are dead. Clear and re-login.
            reset();
            clearSession();
            router.replace("/login");
          },
        }
      );
    },
    [changePassword, reset, clearSession, router]
  );

  const isPasswordFormValid = isValid;

  const roleDisplay = session?.role?.replace("_", " ") ?? "Unknown";

  return (
    <AuthGuard>
      <SidebarProvider>
        <div className="flex min-h-screen bg-background">
          <Sidebar />
          <div className="flex-1 flex flex-col ml-0 md:ml-16 lg:ml-60 min-w-0">
            <Topbar />
            
            {/* Centered Content Container */}
            <main className="flex-1 flex justify-center p-4 md:p-6 lg:p-8">
              <div className="w-full max-w-xl">
                {/* Header */}
                <div className="text-center mb-8">
                  <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
                  <p className="text-muted-foreground mt-1">Manage your account and preferences</p>
                </div>

                <div className="space-y-6">
                  {/* ═══════════════════════════════════════════════════════════ */}
                  {/* PROFILE SECTION */}
                  {/* ═══════════════════════════════════════════════════════════ */}
                  <Card className="border-border/50">
                    <CardHeader className="pb-4">
                      <div className="flex items-center gap-2">
                        <User className="w-4 h-4 text-muted-foreground" />
                        <CardTitle className="text-base">Profile</CardTitle>
                      </div>
                      <CardDescription className="text-xs">Your admin account information</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="flex items-center gap-4 p-3 rounded-lg bg-muted/30">
                        <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center shrink-0">
                          <Mail className="w-4 h-4 text-muted-foreground" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs text-muted-foreground">Email</p>
                          <p className="text-sm font-medium truncate">{session?.email ?? "Loading..."}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-4 p-3 rounded-lg bg-muted/30">
                        <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center shrink-0">
                          <Shield className="w-4 h-4 text-muted-foreground" />
                        </div>
                        <div>
                          <p className="text-xs text-muted-foreground">Role</p>
                          <p className="text-sm font-medium">{roleDisplay}</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {/* ═══════════════════════════════════════════════════════════ */}
                  {/* APPEARANCE SECTION */}
                  {/* ═══════════════════════════════════════════════════════════ */}
                  <Card className="border-border/50">
                    <CardHeader className="pb-4">
                      <div className="flex items-center gap-2">
                        <Sun className="w-4 h-4 text-muted-foreground" />
                        <CardTitle className="text-base">Appearance</CardTitle>
                      </div>
                      <CardDescription className="text-xs">Customize how the dashboard looks</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-3 gap-2">
                        {mounted ? (
                          THEMES.map((themeOption) => {
                            const Icon = themeOption.icon;
                            return (
                              <ThemeOption
                                key={themeOption.id}
                                label={themeOption.label}
                                description={themeOption.description}
                                icon={<Icon className="w-4 h-4" />}
                                accentColor={themeOption.accentColor}
                                isSelected={theme === themeOption.id}
                                onClick={() => setTheme(themeOption.id)}
                              />
                            );
                          })
                        ) : (
                          <>
                            {Array.from({ length: 9 }).map((_, i) => (
                              <div key={i} className="h-24 rounded-xl bg-muted/30 animate-pulse" />
                            ))}
                          </>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground text-center mt-4">
                        Your preference is saved automatically in your browser
                      </p>
                    </CardContent>
                  </Card>

                  {/* ═══════════════════════════════════════════════════════════ */}
                  {/* SECURITY SECTION */}
                  {/* ═══════════════════════════════════════════════════════════ */}
                  <Card className="border-border/50">
                    <CardHeader className="pb-4">
                      <div className="flex items-center gap-2">
                        <Lock className="w-4 h-4 text-muted-foreground" />
                        <CardTitle className="text-base">Security</CardTitle>
                      </div>
                      <CardDescription className="text-xs">Update your password to keep your account secure</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <form onSubmit={handleSubmit(onChangePassword)} className="space-y-4">
                        {/* Current Password */}
                        <div className="space-y-2">
                          <Label htmlFor="currentPassword" className="text-xs">Current Password</Label>
                          <div className="relative">
                            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                              <KeyRound className="h-4 w-4 text-muted-foreground" />
                            </div>
                            <Input
                              id="currentPassword"
                              type={showCurrentPassword ? "text" : "password"}
                              autoComplete="current-password"
                              {...register("currentPassword")}
                              placeholder="Enter current password"
                              className="pl-10 pr-10 h-10"
                              disabled={isChangingPassword}
                            />
                            <button
                              type="button"
                              onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                              className="absolute inset-y-0 right-0 flex items-center pr-3 text-muted-foreground hover:text-foreground"
                              tabIndex={-1}
                            >
                              {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          </div>
                          {errors.currentPassword && (
                            <p className="text-xs text-red-500">{errors.currentPassword.message}</p>
                          )}
                        </div>

                        {/* New Password */}
                        <div className="space-y-2">
                          <Label htmlFor="newPassword" className="text-xs">New Password</Label>
                          <div className="relative">
                            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                              <Lock className="h-4 w-4 text-muted-foreground" />
                            </div>
                            <Input
                              id="newPassword"
                              type={showNewPassword ? "text" : "password"}
                              autoComplete="new-password"
                              {...register("newPassword")}
                              placeholder="Enter new password"
                              className="pl-10 pr-10 h-10"
                              disabled={isChangingPassword}
                            />
                            <button
                              type="button"
                              onClick={() => setShowNewPassword(!showNewPassword)}
                              className="absolute inset-y-0 right-0 flex items-center pr-3 text-muted-foreground hover:text-foreground"
                              tabIndex={-1}
                            >
                              {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          </div>
                          <PasswordRequirements password={newPassword} />
                          {errors.newPassword && newPassword.length > 128 && (
                            <p className="text-xs text-red-500">{errors.newPassword.message}</p>
                          )}
                        </div>

                        {/* Confirm Password */}
                        <div className="space-y-2">
                          <Label htmlFor="confirmPassword" className="text-xs">Confirm New Password</Label>
                          <div className="relative">
                            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                              <Lock className="h-4 w-4 text-muted-foreground" />
                            </div>
                            <Input
                              id="confirmPassword"
                              type={showNewPassword ? "text" : "password"}
                              autoComplete="new-password"
                              {...register("confirmPassword")}
                              placeholder="Confirm new password"
                              className="pl-10 h-10"
                              disabled={isChangingPassword}
                            />
                          </div>
                          {confirmPassword && newPassword !== confirmPassword && (
                            <p className="text-xs text-red-500">Passwords don&apos;t match</p>
                          )}
                          {confirmPassword && newPassword === confirmPassword && newPassword.length >= 8 && (
                            <p className="text-xs text-emerald-500 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Passwords match
                            </p>
                          )}
                        </div>

                        <Separator className="my-4" />

                        {/* Actions */}
                        <div className="flex items-center justify-between">
                          <a
                            href="/forgot-password"
                            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                          >
                            Forgot your password?
                          </a>
                          <Button
                            type="submit"
                            size="sm"
                            disabled={isChangingPassword || !isPasswordFormValid}
                            className="gap-2"
                          >
                            {isChangingPassword ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Changing...
                              </>
                            ) : (
                              "Change Password"
                            )}
                          </Button>
                        </div>
                      </form>
                    </CardContent>
                  </Card>

                  {/* ═══════════════════════════════════════════════════════════ */}
                  {/* CACHE MANAGEMENT SECTION (MASTER_ADMIN ONLY) */}
                  {/* ═══════════════════════════════════════════════════════════ */}
                  {isMasterAdmin && (
                    <Card className="border-destructive/30 bg-destructive/5">
                      <CardHeader className="pb-4">
                        <div className="flex items-center gap-2">
                          <Database className="w-4 h-4 text-destructive" />
                          <CardTitle className="text-base text-destructive">Cache Management</CardTitle>
                        </div>
                        <CardDescription className="text-xs">
                          Dangerous operations — only available to Super Admins
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4">
                        <div className="p-3 rounded-lg bg-muted/30 space-y-2">
                          <p className="text-sm font-medium">Invalidate All Caches</p>
                          <p className="text-xs text-muted-foreground">
                            Clears all application caches including schedule, events, passes, user data caches (Redis),
                            AND all frontend query caches (React Query). The page will refetch fresh data automatically.
                          </p>
                          <p className="text-xs text-amber-600 dark:text-amber-400">
                            ⚠️ This will not affect rate limits, OTP state, or admin sessions.
                          </p>
                        </div>
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => invalidateCaches()}
                          disabled={isInvalidatingCaches}
                          className="gap-2"
                        >
                          {isInvalidatingCaches ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Invalidating...
                            </>
                          ) : (
                            <>
                              <Trash2 className="h-3.5 w-3.5" />
                              Invalidate All Caches
                            </>
                          )}
                        </Button>
                      </CardContent>
                    </Card>
                  )}
                </div>
              </div>
            </main>
          </div>
        </div>
      </SidebarProvider>
    </AuthGuard>
  );
}

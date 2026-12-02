import type { ExportMasking } from "./export-masking";
import { adminAuthActivityAllowed, adminAuthLifecycleEpoch, AdminAuthEpochChangedError } from "./auth-lifecycle";
import { useAdminAuth } from "@/lib/store/admin-auth";

export type FinanceMaskingStatus = "confirmed" | "unconfirmed" | "conflict";

export class FinanceExportModeError extends Error {
  constructor(public readonly maskingStatus: Exclude<FinanceMaskingStatus, "confirmed">, message: string) {
    super(message);
    this.name = "FinanceExportModeError";
  }
}

export function financeExportMaskingResult<T extends ExportMasking | "PARTIAL">(
  masked: boolean | undefined,
  maskingPolicy: T | undefined,
  maskingStatus: FinanceMaskingStatus = maskingPolicy ? "confirmed" : "unconfirmed",
) {
  return { maskingPolicy, maskingStatus, maskingFallback: masked === false && (maskingStatus !== "confirmed" || maskingPolicy !== "NONE") };
}

export function normalizeFinanceMaskingPolicy(value: unknown) {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

export function captureFinanceExportSession() {
  const { session, authEpoch } = useAdminAuth.getState();
  const lifecycleEpoch = adminAuthLifecycleEpoch();
  return () => {
    const current = useAdminAuth.getState();
    return !!session && current.isAuthenticated && adminAuthActivityAllowed()
      && current.session?.adminId === session.adminId && current.session.username === session.username
      && current.authEpoch === authEpoch && adminAuthLifecycleEpoch() === lifecycleEpoch;
  };
}

export function assertFinanceExportSession(isCurrent: () => boolean) {
  if (!isCurrent()) throw new AdminAuthEpochChangedError();
}

export function isUnmaskedFinanceExportForbidden(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const failure = error as { status?: unknown; reasonCode?: unknown };
  return failure.status === 403 && failure.reasonCode === "EXPORT_UNMASKED_FORBIDDEN";
}

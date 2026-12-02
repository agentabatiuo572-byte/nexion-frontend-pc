import { isAdminAuthFailure, resetAdminSession } from "@/lib/admin/auth-session";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";

const EXPORT_MASKING_KINDS = [
  "A2_AUDIT",
  "D4_BILLS",
  "F5_COMMISSIONS",
  "J3_TAMPER_REPORT",
  "L3_FINANCE_DETAIL",
  "L4_NETWORK_TREE",
  "M_PERFORMANCE_CUSTOMER_DETAIL",
] as const;

export type ExportMaskingKind = (typeof EXPORT_MASKING_KINDS)[number];
export type ExportMasking = "MASKED" | "NONE";

const knownKinds = new Set<string>(EXPORT_MASKING_KINDS);

function isExportMaskingKind(value: unknown): value is ExportMaskingKind {
  return typeof value === "string" && knownKinds.has(value);
}

/** Only an HTTP 404 means an older backend. Other failures reject the read. */
export async function fetchExportMaskingOptions(): Promise<ReadonlySet<ExportMaskingKind>> {
  const response = await guardedFetch("/api/admin/exports/masking-options", { cache: "no-store" });
  if (response.status === 404) return new Set();

  const result = await response.json().catch(() => null) as {
    code?: unknown;
    message?: unknown;
    data?: { selectable?: unknown };
  } | null;
  if (!response.ok || (typeof result?.code === "number" && result.code !== 0)) {
    const message = typeof result?.message === "string" ? result.message : undefined;
    const status = response.ok ? result?.code : response.status;
    if (isAdminAuthFailure(response.status, message)) resetAdminSession();
    throw new Error(formatAdminApiError(message, `EXPORT_MASKING_OPTIONS_READ_FAILED_${status}`, "read"));
  }

  const selectable = result?.data?.selectable;
  if (result?.code !== 0 || !Array.isArray(selectable) || !selectable.every(isExportMaskingKind)) {
    throw new Error("EXPORT_MASKING_OPTIONS_RESPONSE_INVALID");
  }
  return new Set(selectable);
}

export function parseExportMaskingHeader(headers: Headers): ExportMasking | undefined {
  const masking = headers.get("X-Export-Masking");
  return masking === "MASKED" || masking === "NONE" ? masking : undefined;
}

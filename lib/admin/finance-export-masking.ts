import type { ExportMasking } from "./export-masking";

export {
  assertAdminExportSession as assertFinanceExportSession,
  captureAdminExportSession as captureFinanceExportSession,
} from "./export-masking";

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

export function isUnmaskedFinanceExportForbidden(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const failure = error as { status?: unknown; reasonCode?: unknown };
  return failure.status === 403 && failure.reasonCode === "EXPORT_UNMASKED_FORBIDDEN";
}

import type { ExportMasking } from "./export-masking";

export function financeExportMaskingResult<T extends ExportMasking | "PARTIAL">(masked: boolean | undefined, maskingPolicy: T | undefined) {
  return { maskingPolicy, maskingFallback: masked === false && maskingPolicy !== "NONE" };
}

export function isUnmaskedFinanceExportForbidden(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const failure = error as { status?: unknown; reasonCode?: unknown };
  return failure.status === 403 && failure.reasonCode === "EXPORT_UNMASKED_FORBIDDEN";
}

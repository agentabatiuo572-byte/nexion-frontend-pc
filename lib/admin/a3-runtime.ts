import { isAdminAuthFailure, resetAdminSession } from "./auth-session";
import { formatAdminApiError, guardedFetch } from "./error-messages";

export interface A3RuntimeFlags {
  maintenanceBanner: boolean;
  configured: boolean;
  value: string;
  source: string;
  observedAt: string;
}

export function a3Text(value: unknown, fallback = "—") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function a3RequestError(status: number, message?: string) {
  if (isAdminAuthFailure(status, message)) resetAdminSession();
  return new Error(formatAdminApiError(message, `A3_REQUEST_FAILED_${status}`));
}

export async function fetchA3RuntimeFlags(): Promise<A3RuntimeFlags> {
  const response = await guardedFetch("/api/admin/platform/flags/runtime", { cache: "no-store" });
  const result = await response.json().catch(() => null) as { code: number; message?: string; data?: Partial<A3RuntimeFlags> } | null;
  if (!response.ok || !result || result.code !== 0) throw a3RequestError(response.status, result?.message);
  const data = result.data;
  return {
    maintenanceBanner: data?.maintenanceBanner === true,
    configured: data?.configured === true,
    value: a3Text(data?.value, ""),
    source: a3Text(data?.source, "未声明"),
    observedAt: a3Text(data?.observedAt, "未知"),
  };
}

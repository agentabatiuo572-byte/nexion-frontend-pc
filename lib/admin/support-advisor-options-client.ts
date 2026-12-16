import { adminIdentityFromParts, type AdminIdentity } from "./admin-identity";
import { AdminAuthEpochChangedError, adminAuthLifecycleEpoch } from "./auth-lifecycle";
import { isAdminAuthFailure, resetAdminSession } from "./auth-session";
import { formatAdminApiError, guardedFetch } from "./error-messages";
import { supportContractMalformed } from "./m-support-read-contract";

export interface SupportAdvisorOption {
  adminId: number;
  name: string;
  nameIdentity?: AdminIdentity | null;
  account: string;
  active: boolean;
}

export interface SupportAdvisorOptions {
  items: SupportAdvisorOption[];
  allowUnbound: boolean;
}

function parseAdvisorOptions(value: unknown): SupportAdvisorOptions {
  if (!value || typeof value !== "object") supportContractMalformed("advisorOptions");
  const { items, allowUnbound } = value as Record<string, unknown>;
  if (!Array.isArray(items) || typeof allowUnbound !== "boolean") supportContractMalformed("advisorOptions");
  const seen = new Set<number>();
  const options = items.map((item: unknown): SupportAdvisorOption => {
    if (!item || typeof item !== "object") supportContractMalformed("advisorOptions.item");
    const { adminId, name, account, active, alias } = item as Record<string, unknown>;
    if (typeof adminId !== "number" || !Number.isSafeInteger(adminId) || adminId <= 0 || seen.has(adminId)
      || typeof name !== "string" || !name.trim() || typeof account !== "string" || !account.trim()
      || typeof active !== "boolean") supportContractMalformed("advisorOptions.item");
    seen.add(adminId);
    return { adminId, name, account, active, nameIdentity: adminIdentityFromParts(name, account, alias) };
  });
  return { items: options, allowUnbound };
}

export async function fetchSupportAdvisorOptions(): Promise<SupportAdvisorOptions | null> {
  const epoch = adminAuthLifecycleEpoch();
  const response = await guardedFetch("/api/admin/support-advisor-options", {
    cache: "no-store",
    signal: AbortSignal.timeout(25_000),
  });
  const result = await response.json().catch(() => null) as { code?: number; message?: string; data?: unknown } | null;
  if (epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
  if (isAdminAuthFailure(response.status, result?.message)) resetAdminSession();
  if (response.status === 404 || (response.status === 403 && result?.message === "ADMIN_RBAC_RULE_MISSING")) return null;
  if (!response.ok || result?.code !== 0) {
    throw new Error(formatAdminApiError(result?.message, `SUPPORT_ADVISOR_OPTIONS_FAILED_${response.status}`, "read"));
  }
  return parseAdvisorOptions(result.data);
}

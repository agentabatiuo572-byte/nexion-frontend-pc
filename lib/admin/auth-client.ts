import { adminIdentityFromParts } from "@/lib/admin/admin-identity";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import type { AdminRole } from "@/lib/nav/console-nav";
import type { AdminSession } from "@/lib/store/admin-auth";
import { normalizeEffectiveMenuNodes, normalizeEffectiveMenus, normalizeSessionRole, normalizeSupportReadModes, normalizeSupportScopedReader } from "@/lib/admin/session-role";
import { authoritativeAdminSessionPayload } from "@/lib/admin/session-response";
import { AdminAuthEpochChangedError, adminAuthLifecycleEpoch, adminAuthActivityAllowed } from "@/lib/admin/auth-lifecycle";
import { withAdminAuthDeadline } from "@/lib/admin/auth-deadline";
import { withAdminAuthCookieWrite } from "@/lib/admin/auth-cookie-lane";

interface ApiResult<T> {
  code: number;
  message?: string;
  data?: T;
}

interface LoginPayload {
  tokenType: string;
  session?: {
    adminId: number;
    username: string;
    operator: string;
    alias?: unknown;
    role: string;
    roleCode?: string;
    authorities?: string[];
    supportReadModes?: unknown;
    supportScopedReader?: unknown;
    effectiveMenus?: string[];
    menuCodes?: string[];
    effectiveMenuNodes?: unknown[];
    passwordChangeRequired?: boolean;
  };
  mfa?: AdminMfaChallenge;
}

export interface AdminMfaChallenge {
  challengeId: string;
  mode: "ENROLL" | "VERIFY";
  expiresInSeconds: number;
  provisioningUri?: string | null;
  manualKey?: string | null;
}

export interface LoginStartResult {
  mfaChallenge?: AdminMfaChallenge;
  loginResult?: LoginResult;
}

export interface LoginResult {
  tokenType: string;
  session: AdminSession;
}

export function normalizeAdminRole(role: string | undefined): AdminRole {
  return normalizeSessionRole(role);
}

async function requestAdminAuthJson(
  input: RequestInfo | URL,
  init: RequestInit,
  options: { signal?: AbortSignal; activityEpoch?: number } = {},
): Promise<{ response: Response; result: ApiResult<LoginPayload> | null }> {
  try {
    return await withAdminAuthDeadline(async (signal) => {
      const read = async () => {
        if (signal.aborted) throw signal.reason;
        if (options.activityEpoch !== undefined && (
          options.activityEpoch !== adminAuthLifecycleEpoch() || !adminAuthActivityAllowed()
        )) throw new AdminAuthEpochChangedError();
        const response = await guardedFetch(input, { ...init, signal });
        try {
          return { response, result: await response.json() as ApiResult<LoginPayload> };
        } catch (error) {
          if (signal.aborted) throw error;
          return { response, result: null };
        }
      };
      // The lane owns the actual HTTP/body promise. A UI deadline must not let
      // another credential write overtake a still-settling Cookie response.
      return init.method === "POST" ? withAdminAuthCookieWrite(read) : read();
    }, options);
  } catch (error) {
    // Session bootstrap owns cancellation during navigation/logout. Preserve
    // its AbortError identity so callers can distinguish it from recovery UI.
    if (options.signal?.aborted) throw options.signal.reason;
    if (error instanceof AdminAuthEpochChangedError) throw error;
    const original = error instanceof Error ? error.message : String(error);
    const translated = formatAdminApiError(original, "NETWORK_FAILURE");
    throw new Error(translated);
  }
}

export async function loginAdmin(username: string, password: string): Promise<LoginStartResult> {
  const { response, result } = await requestAdminAuthJson("/api/admin/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: username.trim(), password }),
    cache: "no-store",
  });

  if (!response.ok || !result || result.code !== 0 || !result.data) {
    throw new Error(formatAdminApiError(result?.message, "ADMIN_CREDENTIAL_INVALID"));
  }

  if (result.data.session) {
    return { loginResult: normalizeLoginPayload(result.data) };
  }
  if (result.data.mfa?.challengeId) {
    return { mfaChallenge: result.data.mfa };
  }
  throw new Error(formatAdminApiError(result.message, "ADMIN_SESSION_INVALID"));
}

export async function verifyAdminMfa(challengeId: string, code: string): Promise<LoginResult> {
  const { response, result } = await requestAdminAuthJson("/api/admin/auth/mfa/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ challengeId, code: code.trim() }),
    cache: "no-store",
  });
  if (!response.ok || !result || result.code !== 0 || !result.data?.session) {
    throw Object.assign(new Error(formatAdminApiError(result?.message, "ADMIN_MFA_CODE_INVALID")), {
      code: result?.message || "ADMIN_MFA_CODE_INVALID",
    });
  }
  return normalizeLoginPayload(result.data);
}

/** 本人资料变更后，由外壳沿用会话复核流程更新当前账号。 */
export const ADMIN_SESSION_REFRESH_EVENT = "nexion-admin-session-refresh";

// merge 2026-08-06:结构取 main(signal + lifecycle epoch 防过期响应),网络出口取错误文案
// 专项的 guardedFetch 咽喉(英文网络异常在此转中文,全 client 单一出口)。
export async function currentAdminSession(options: { signal?: AbortSignal } = {}): Promise<LoginResult | null> {
  const requestEpoch = adminAuthLifecycleEpoch();
  const { response, result } = await requestAdminAuthJson("/api/admin/auth/session", { cache: "no-store" }, options);
  if (requestEpoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
  const payload = authoritativeAdminSessionPayload(response.status, response.ok, result);
  return payload ? normalizeLoginPayload(payload) : null;
}

export class AdminActivityIdentityChangedError extends Error {
  constructor() {
    super("ADMIN_ACTIVITY_IDENTITY_CHANGED");
    this.name = "AdminActivityIdentityChangedError";
  }
}

export async function recordAdminActivity(expectedAdminId: number): Promise<LoginResult | null> {
  if (!Number.isSafeInteger(expectedAdminId) || expectedAdminId <= 0) throw new AdminActivityIdentityChangedError();
  const requestEpoch = adminAuthLifecycleEpoch();
  const { response, result } = await requestAdminAuthJson("/api/admin/auth/activity", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expectedAdminId }),
    cache: "no-store",
  }, { activityEpoch: requestEpoch });
  if (requestEpoch !== adminAuthLifecycleEpoch() || !adminAuthActivityAllowed()) throw new AdminAuthEpochChangedError();
  if (response.status === 409) throw new AdminActivityIdentityChangedError();
  const payload = authoritativeAdminSessionPayload(response.status, response.ok, result);
  if (!payload) return null;
  const auth = normalizeLoginPayload(payload);
  if (auth.session.adminId !== expectedAdminId) throw new AdminActivityIdentityChangedError();
  return auth;
}

export async function changeAdminPassword(currentPassword: string, newPassword: string): Promise<LoginResult> {
  const { response, result } = await requestAdminAuthJson("/api/admin/auth/password/change", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword, newPassword }),
    cache: "no-store",
  });

  if (!response.ok || !result || result.code !== 0 || !result.data?.session) {
    throw new Error(formatAdminApiError(result?.message, "ADMIN_PASSWORD_CHANGE_FAILED"));
  }

  return normalizeLoginPayload(result.data);
}

function normalizeLoginPayload(payload: LoginPayload): LoginResult {
  if (!payload.session) throw new Error("ADMIN_SESSION_INVALID");
  const { role, roleCode, effectiveMenus, effectiveMenuNodes, menuCodes } = payload.session;
  const operatorIdentity = adminIdentityFromParts(payload.session.operator, payload.session.username, payload.session.alias);
  const result: LoginResult = {
    tokenType: payload.tokenType || "Bearer",
    session: {
      adminId: payload.session.adminId,
      username: payload.session.username,
      operator: payload.session.operator || payload.session.username,
      ...(operatorIdentity && { alias: operatorIdentity.alias, operatorIdentity }),
      role: normalizeAdminRole(payload.session.roleCode || payload.session.role),
      roleCode: payload.session.roleCode,
      authorities: payload.session.authorities ?? [],
      supportReadModes: normalizeSupportReadModes(payload.session.supportReadModes),
      supportScopedReader: normalizeSupportScopedReader(payload.session.supportScopedReader),
      menuCodes: normalizeEffectiveMenus(payload.session),
      menuNodes: normalizeEffectiveMenuNodes(payload.session),
      passwordChangeRequired: Boolean(payload.session.passwordChangeRequired),
    },
  };
  // Before classic RBAC, the role-only DTO emitted "superadmin" for the account flag.
  // Classic RBAC always sends roleCode and can also emit "superadmin" as a custom role's display alias.
  const legacySuperAdmin = roleCode === undefined && effectiveMenus === undefined
    && effectiveMenuNodes === undefined && menuCodes === undefined && role === "superadmin";
  if ((result.session.role === "superadmin" || result.session.role === "super")
    && roleCode !== "SUPER_ADMIN" && !legacySuperAdmin) result.session.role = "auditor";
  return result;
}

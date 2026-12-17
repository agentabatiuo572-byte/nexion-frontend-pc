import { isIdempotencyOutcomeOpen, outcomeStaysUnknown } from "@/lib/admin/outcome-classification";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { accountAvatarFields, avatarBase, avatarGender, avatarId, avatarKey, parsePreparedAvatar, parseSelfAvatarSnapshot, selfAvatarSaveInput, type AvatarGender, type AvatarScope, type SelfAvatarSave } from "@/lib/admin/account-avatar-contract";
import type { AdminIdentity } from "./admin-identity";
import { readSupportImPair } from "./support-im-pair";
import { parseA1Created, parseA1Operator, parseA1Overview, parseA1PasswordReset, parseA1Permission } from "./a1-read-contract";
import { EXPECTED_ADMIN_ID_HEADER, verifySupportSelfReadOwner } from "./support-self-contract";
export type { AvatarGender, SelfAvatarSnapshot, SelfAvatarSave } from "@/lib/admin/account-avatar-contract";

export type GrantCell = "-" | "R" | "M" | "C";

interface ApiResult<T> {
  code: number;
  message?: string;
  data?: T;
}

export interface A1Stats {
  totalAccounts: number;
  activeAccounts: number;
  disabledAccounts: number;
  activeSessions: number;
  effectiveSupers: number;
  pendingAcctTickets: number;
}

export interface A1RoleDefinition {
  key: string;
  name: string;
  av: string;
  color: string;
  desc: string;
  scope: string;
}

export interface A1Operator {
  id: string;
  name: string;
  nameIdentity?: AdminIdentity | null;
  username: string;
  alias?: string | null;
  email: string;
  role: string;
  tfa: boolean;
  status: "enabled" | "disabled";
  lastLogin: string;
  sessions: number;
  tfaResetAt?: string | null;
  credentialDeliveryStatus?: string | null;
  sessionDetails?: A1SessionDetail[];
  roleHistory?: A1RoleHistory[];
  version: string;
  temporaryPassword?: string | null;
  avatarAssetId?: string | null;
  avatarVersion?: number | null;
  avatarGender?: AvatarGender | null;
}

export interface A1SessionDetail {
  sessionId: string;
  ipAddress: string | null;
  device: string | null;
  issuedAt: string | null;
  lastSeenAt: string | null;
}

export interface A1RoleHistory {
  fromRole: string | null;
  toRole: string;
  changedAt: string | null;
  operator: string;
  operatorIdentity?: AdminIdentity | null;
  source: "AUDIT" | "CURRENT_ASSIGNMENT";
}

export interface A1RbacAction {
  id: string;
  action: string;
  domainGroup: string;
  grants: string[];
}

export interface A1SecurityBaseline {
  key: string;
  name: string;
  sub: string;
  value: string;
  locked: boolean;
}

export interface A1Overview {
  stats: A1Stats;
  roles: A1RoleDefinition[];
  operators: A1Operator[];
  aliasSupported: boolean;
  rbacMatrix: A1RbacAction[];
  securityBaselines: A1SecurityBaseline[];
}

export interface A1CreateAccountInput {
  username: string;
  alias?: string;
  displayName: string;
  role: string;
  email?: string;
  avatarAssetId?: string;
  avatarGender?: AvatarGender;
  useDefaultAvatar?: boolean;
}

export interface A1UpdateAccountInput {
  username: string;
  displayName: string;
  email?: string;
  avatarAssetId?: string;
  avatarGender?: AvatarGender;
}

export interface A1PasswordResetResult {
  account: A1Operator;
  temporaryPassword: string;
}

export interface A1PermissionRegistration {
  permissionCode: string;
  permissionName: string;
  resourcePath: string;
  permType: string;
  amplifies: boolean;
  boundRoleCount: number;
}

let requestSeq = 0;

function idempotencyKey(prefix: string) {
  requestSeq = (requestSeq + 1) % 1_000_000;
  return `${prefix}-${Date.now()}-${requestSeq}`;
}

export class A1OutcomeUncertainError extends Error {
  readonly unknownOutcome = true;
  constructor(message: string, public readonly commandKey: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "A1OutcomeUncertainError";
  }
}

export function isA1OutcomeUncertainError(error: unknown): error is A1OutcomeUncertainError {
  return error instanceof A1OutcomeUncertainError;
}

async function a1Request<T>(path: string, init?: RequestInit & { idempotencyPrefix?: string; retryTransport?: boolean }, parse?: (value: unknown) => T) {
  const headers = new Headers(init?.headers);
  let commandKey = headers.get("Idempotency-Key") ?? "";
  if (init?.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (init?.idempotencyPrefix) {
    commandKey = commandKey || idempotencyKey(init.idempotencyPrefix);
    headers.set("Idempotency-Key", commandKey);
  }

  const request = () => guardedFetch(`/api/admin/platform${path}`, {
      ...init,
      headers,
      cache: "no-store",
    });
  let response: Response;
  try {
    response = await request();
  } catch (error) {
    if (!init?.idempotencyPrefix) throw error;
    if (init.retryTransport === false) throw new A1OutcomeUncertainError("A1_MUTATION_OUTCOME_UNCERTAIN", commandKey, { cause: error });
    try {
      response = await request();
    } catch (retryError) {
      throw new A1OutcomeUncertainError("A1_MUTATION_OUTCOME_UNCERTAIN", commandKey, { cause: retryError });
    }
  }
  if (init?.idempotencyPrefix
    && response.headers.get("X-Nexion-Upstream-Outcome")?.trim().toLowerCase() === "unknown") {
    throw new A1OutcomeUncertainError("A1_MUTATION_OUTCOME_UNCERTAIN", commandKey);
  }
  const result = (await response.json().catch(() => null)) as ApiResult<T> | null;

  if (!response.ok || !result || result.code !== 0) {
    // Self-avatar callers hand session expiry to the shell and keep any
    // earlier unresolved command. Preserve the proxy's write-before denial.
    if (path.startsWith("/accounts/self/avatar") && (response.status === 401 || result?.code === 401)) {
      throw Object.assign(new Error("登录已失效，请重新登录后再操作。"), { status: 401, backendMessage: result?.message });
    }
    if (init?.idempotencyPrefix && (!result || !Number.isInteger(result.code) || result.code >= 500)) {
      throw new A1OutcomeUncertainError("A1_MUTATION_RESPONSE_UNREADABLE", commandKey);
    }
    // 5xx 不是确定失败:后端可能已经落库,弃号重试 = 第二条命令(统一口径见 outcome-classification.ts)。
    if (init?.idempotencyPrefix && (outcomeStaysUnknown(response.status, result?.code)
      || init.idempotencyPrefix === "a1-account-alias" && (response.status === 408 || result?.code === 408))) {
      throw new A1OutcomeUncertainError(`A1_MUTATION_OUTCOME_UNCERTAIN_${response.status}`, commandKey);
    }
    if (init?.idempotencyPrefix && isIdempotencyOutcomeOpen(result?.message)) {
      throw new A1OutcomeUncertainError("A1_MUTATION_OUTCOME_UNCERTAIN", commandKey);
    }
    throw Object.assign(new Error(formatAdminApiError(result?.message, `A1_REQUEST_FAILED_${response.status}`, init?.method && init.method !== "GET" ? "write" : "read", result?.data)), {
      status: response.ok ? result?.code : response.status,
      backendMessage: result?.message,
      details: result?.data,
    });
  }

  if (!parse) return result.data as T;
  try { return parse(result.data); }
  catch (cause) {
    if (init?.idempotencyPrefix) throw new A1OutcomeUncertainError("A1_MUTATION_RESPONSE_UNREADABLE", commandKey, { cause });
    throw cause;
  }
}

export function fetchA1Overview() {
  return a1Request<unknown>("/accounts/overview").then(parseA1Overview);
}

export function createA1Account(input: A1CreateAccountInput, reason: string, operator: string, stableKey?: string) {
  return a1Request<A1Operator>("/accounts", {
    method: "POST",
    body: JSON.stringify({ ...input, alias: input.alias?.trim() || undefined, ...accountAvatarFields(input, true), reason, operator }),
    idempotencyPrefix: "a1-account-create",
    headers: stableKey ? { "Idempotency-Key": stableKey } : undefined,
    retryTransport: stableKey ? false : undefined,
  }, parseA1Created);
}

export async function uploadA1Avatar(file: File, clientUploadId: string, key: string, signal?: AbortSignal) {
  return uploadAccountAvatar("admin", file, clientUploadId, key, signal);
}
export function cancelA1Avatar(assetId:string,key:string) {
  return cancelAccountAvatar("admin", assetId, key);
}

function avatarWriteHeaders(key: string, expectedAdminId?: number): HeadersInit {
  return expectedAdminId === undefined
    ? { "Idempotency-Key": key }
    : { "Idempotency-Key": key, [EXPECTED_ADMIN_ID_HEADER]: String(expectedAdminId) };
}

export async function uploadAccountAvatar(scope: AvatarScope, file: File, clientUploadId: string, key: string, signal?: AbortSignal, expectedAdminId?: number) {
  const body = new FormData(); body.set("file", file); body.set("clientUploadId", avatarKey(clientUploadId)); avatarKey(key);
  const result = await a1Request<unknown>(avatarBase(scope), { method: "POST", body, headers: avatarWriteHeaders(key, expectedAdminId), idempotencyPrefix: "avatar-upload", retryTransport: false, signal });
  try { return parsePreparedAvatar(result, scope); } catch (cause) { throw new A1OutcomeUncertainError("A1_AVATAR_RESPONSE_UNREADABLE", key, { cause }); }
}
export async function prepareDefaultAccountAvatar(scope: AvatarScope, gender: AvatarGender, clientUploadId: string, key: string, signal?: AbortSignal, expectedAdminId?: number) {
  const body = JSON.stringify({ avatarGender: avatarGender(gender), clientUploadId: avatarKey(clientUploadId) }); avatarKey(key);
  const result = await a1Request<unknown>(`${avatarBase(scope)}/default`, { method: "POST", body, headers: avatarWriteHeaders(key, expectedAdminId), idempotencyPrefix: "avatar-default", retryTransport: false, signal });
  try { return parsePreparedAvatar(result, scope); } catch (cause) { throw new A1OutcomeUncertainError("A1_AVATAR_RESPONSE_UNREADABLE", key, { cause }); }
}
export async function cancelAccountAvatar(scope: AvatarScope, assetId: string, key: string, expectedAdminId?: number) {
  const result = await a1Request<unknown>(`${avatarBase(scope)}/${avatarId(assetId)}`, { method: "DELETE", headers: avatarWriteHeaders(avatarKey(key), expectedAdminId), idempotencyPrefix: "avatar-cancel", retryTransport: false });
  try { return parsePreparedAvatar(result, scope, "CANCELLED"); } catch (cause) { throw new A1OutcomeUncertainError("A1_AVATAR_RESPONSE_UNREADABLE", key, { cause }); }
}
export async function fetchSelfProfile(expectedAdminId: number, signal?: AbortSignal) {
  const value = await a1Request<unknown>("/accounts/self/avatar", { signal, headers: { [EXPECTED_ADMIN_ID_HEADER]: String(expectedAdminId) } });
  verifySupportSelfReadOwner(value, expectedAdminId);
  // GET 的 IM 缺失或不完整不影响头像；PATCH 只返回头像，不更新 IM。
  return { avatar: parseSelfAvatarSnapshot(value), im: readSupportImPair(value) };
}
export async function fetchSelfAvatar(expectedAdminId: number, signal?: AbortSignal) {
  return (await fetchSelfProfile(expectedAdminId, signal)).avatar;
}
export async function saveSelfAvatar(input: SelfAvatarSave, key: string, expectedAdminId: number, signal?: AbortSignal) {
  const result = await a1Request<unknown>("/accounts/self/avatar", { method: "PATCH", body: JSON.stringify(selfAvatarSaveInput(input)), headers: avatarWriteHeaders(avatarKey(key), expectedAdminId), idempotencyPrefix: "avatar-self-save", retryTransport: false, signal });
  try {
    const snapshot = parseSelfAvatarSnapshot(result);
    if (snapshot.assetId !== input.assetId) throw new Error("AVATAR_SAVE_READBACK_MISMATCH");
    return snapshot;
  } catch (cause) { throw new A1OutcomeUncertainError("A1_MUTATION_RESPONSE_UNREADABLE", key, { cause }); }
}

export function changeA1AccountAlias(accountId: string, alias: string, expectedAlias: string | null, stableKey: string) {
  return a1Request<A1Operator>(`/accounts/${encodeURIComponent(accountId)}/alias`, {
    method: "PATCH",
    body: JSON.stringify({ alias: alias.trim(), expectedAlias }),
    idempotencyPrefix: "a1-account-alias",
    headers: { "Idempotency-Key": stableKey },
    retryTransport: false,
  }, value => {
    const receipt = parseA1Operator(value);
    if (receipt.id !== accountId || receipt.alias !== alias.trim()) throw new Error("A1_RESPONSE_INVALID");
    return receipt;
  });
}

export function changeA1AccountRole(
  accountId: string,
  role: string,
  reason: string,
  operator: string,
  expectedVersion: string,
) {
  return a1Request<A1Operator>(`/accounts/${encodeURIComponent(accountId)}/role`, {
    method: "PATCH",
    body: JSON.stringify({ role, reason, operator, expectedVersion }),
    idempotencyPrefix: "a1-account-role",
  }, parseA1Operator);
}

export function updateA1AccountProfile(
  accountId: string,
  input: A1UpdateAccountInput,
  reason: string,
  operator: string,
  expectedVersion: string,
) {
  return a1Request<A1Operator>(`/accounts/${encodeURIComponent(accountId)}/profile`, {
    method: "PATCH",
    body: JSON.stringify({ ...input, ...accountAvatarFields(input, false), reason, operator, expectedVersion }),
    idempotencyPrefix: "a1-account-profile",
  }, parseA1Operator);
}

export function updateA1AccountStatus(
  accountId: string,
  status: "enabled" | "disabled",
  reason: string,
  operator: string,
  expectedVersion: string,
) {
  return a1Request<A1Operator>(`/accounts/${encodeURIComponent(accountId)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status, reason, operator, expectedVersion }),
    idempotencyPrefix: "a1-account-status",
  }, parseA1Operator);
}

export function resetA1Account2fa(accountId: string, reason: string, operator: string, expectedVersion: string) {
  return a1Request<A1Operator>(`/accounts/${encodeURIComponent(accountId)}/reset-2fa`, {
    method: "POST",
    body: JSON.stringify({ reason, operator, expectedVersion }),
    idempotencyPrefix: "a1-reset-2fa",
  }, parseA1Operator);
}

export function resetA1AccountPassword(accountId: string, reason: string, operator: string, expectedVersion: string, stableKey?: string) {
  return a1Request<A1PasswordResetResult>(`/accounts/${encodeURIComponent(accountId)}/password/reset`, {
    method: "POST",
    body: JSON.stringify({ reason, operator, expectedVersion }),
    idempotencyPrefix: "a1-reset-password",
    headers: stableKey ? { "Idempotency-Key": stableKey } : undefined,
    retryTransport: stableKey ? false : undefined,
  }, parseA1PasswordReset);
}

export function revokeA1AccountSessions(accountId: string, reason: string, operator: string, expectedVersion: string) {
  return a1Request<A1Operator>(`/accounts/${encodeURIComponent(accountId)}/sessions/revoke`, {
    method: "POST",
    body: JSON.stringify({ reason, operator, expectedVersion }),
    idempotencyPrefix: "a1-session-revoke",
  }, parseA1Operator);
}

export function revokeA1AccountSession(
  accountId: string,
  sessionId: string,
  reason: string,
  operator: string,
  expectedVersion: string,
  stableKey?: string,
) {
  return a1Request<A1Operator>(`/accounts/${encodeURIComponent(accountId)}/sessions/${encodeURIComponent(sessionId)}/revoke`, {
    method: "POST",
    body: JSON.stringify({ reason, operator, expectedVersion }),
    idempotencyPrefix: "a1-session-revoke-one",
    headers: stableKey ? { "Idempotency-Key": stableKey } : undefined,
    retryTransport: stableKey ? false : undefined,
  }, parseA1Operator);
}

export function updateA1SecurityBaseline(
  baselineKey: string,
  value: string,
  expectedValue: string,
  reason: string,
  operator: string,
) {
  return a1Request<A1SecurityBaseline>(`/accounts/security-baselines/${encodeURIComponent(baselineKey)}`, {
    method: "PATCH",
    body: JSON.stringify({ value, expectedValue, reason, operator }),
    idempotencyPrefix: "a1-security-baseline",
  });
}

export function updateA1RbacGrants(actionId: string, grants: string[], reason: string, operator: string) {
  return a1Request<A1RbacAction>(`/rbac/actions/${encodeURIComponent(actionId)}/grants`, {
    method: "PATCH",
    body: JSON.stringify({ grants, reason, operator }),
    idempotencyPrefix: "a1-rbac-grants",
  });
}

export function createA1RbacAction(action: string, domainGroup: string, reason: string, operator: string) {
  return a1Request<A1RbacAction>("/rbac/actions", {
    method: "POST",
    body: JSON.stringify({ action, domainGroup, reason, operator }),
    idempotencyPrefix: "a1-rbac-action",
  });
}

export function registerA1Permission(input: {
  permissionCode: string;
  permissionName: string;
  resourcePath: string;
  permType: "READ" | "WRITE" | "HIGH";
  amplifies: boolean;
  reason: string;
  operator: string;
}, stableKey?: string) {
  return a1Request<A1PermissionRegistration>("/accounts/permissions", {
    method: "POST",
    body: JSON.stringify({ ...input, expectedAbsent: true }),
    idempotencyPrefix: "a1-permission-register",
    headers: stableKey ? { "Idempotency-Key": stableKey } : undefined,
    retryTransport: stableKey ? false : undefined,
  }, parseA1Permission);
}

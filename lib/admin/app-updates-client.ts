import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { isIdempotencyOutcomeOpen } from "@/lib/admin/outcome-classification";
import { createPendingMutationStore, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { useAdminAuth, type AdminSession } from "@/lib/store/admin-auth";
import { create } from "zustand";

export const platforms = { android: "Android", ios: "iOS" } as const;
export const languages = { zh: "中文", en: "English", vi: "Tiếng Việt" } as const;
export type Platform = keyof typeof platforms;
export type Language = keyof typeof languages;
export type Translations = Record<Language, string>;
export type Action = "save" | "submit" | "withdraw" | "reject" | "approve" | "publish" | "restore";
export type Stage = "idle" | "draft" | "pending" | "approved";
export interface Artifact {
  artifactId: string;
  versionName: string;
  latestBuild: number;
  updateType: "package" | "resource";
  downloadUrl: string;
  sha256: string;
  minNativeBuild?: number;
  maxNativeBuild?: number;
}
interface DraftContent { minBuild: number; notes: Translations; reasons: Translations }
export type Draft = DraftContent & ({ artifactId: string } | { iosSigning: { versionName: string; latestBuild: number } });
export interface Policy extends Artifact, DraftContent {
  releaseId: string;
}

export function isSigningRelease(value: Pick<Artifact, "artifactId"> | null | undefined) {
  return value?.artifactId.startsWith("ios-signing-") === true;
}
export interface Snapshot {
  status: Stage;
  restoring: boolean;
  live: Policy | null;
  candidate: Policy | null;
  previous?: Policy | null;
  livePackage?: Policy | null;
  liveResource?: Policy | null;
  previousPackage?: Policy | null;
  previousResource?: Policy | null;
}
export interface PlatformUpdates extends Snapshot {
  platform: Platform;
  revision: number;
  previous: Policy | null;
  canRestore: boolean;
  requestReason: string | null;
  artifacts: Artifact[];
  allowedActions: Action[];
  autoPublishOnApproval?: boolean;
  apkUploadEnabled?: boolean;
  androidPublishPush?: boolean;
  iosSigningUrl?: string | null;
  iosSigningEntry?: boolean;
  history: { action: Action; actor: string; reason: string; createdAt: string; before: Snapshot; after: Snapshot }[];
}
export interface ActionBody {
  revision: number;
  requestId: string;
  reason: string;
  policy?: Draft;
}
export class UpdateError extends Error {
  constructor(message: string, readonly status: number, readonly rejected = false) { super(message); }
}

export function livePolicies(state: Snapshot) {
  // Earlier releases and their stored history contain only the active full package.
  return {
    package: state.livePackage ?? (state.live?.updateType === "package" ? state.live : null),
    resource: state.liveResource ?? (state.live?.updateType === "resource" ? state.live : null),
  };
}

export function targetPolicies(state: Snapshot, restoring = state.restoring) {
  const current = livePolicies(state);
  if (restoring) {
    const previous = state.previous === undefined ? state.candidate : state.previous;
    return {
      package: state.previousPackage ?? (previous?.updateType === "package" ? previous : null),
      resource: state.previousResource ?? (previous?.updateType === "resource" ? previous : null),
    };
  }
  if (state.candidate) current[state.candidate.updateType] = state.candidate;
  return current;
}

export function eligibleArtifacts(state: PlatformUpdates) {
  const live = livePolicies(state);
  return state.artifacts.filter(item => item.latestBuild > (live[item.updateType]?.latestBuild ?? 0));
}

export async function uploadAppUpdateApk(file: File): Promise<string> {
  if (pendingAppVersionWrite("android")) throw new Error(APP_VERSION_WRITE_BLOCKED);
  const form = new FormData();
  form.append("apk", file);
  const response = await guardedFetch("/api/admin/platform/app-updates/android/apk", { method: "POST", body: form });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.code !== 0 || typeof result.data?.artifactId !== "string") {
    throw new UpdateError(formatAdminApiError(result?.message,
      response.status === 413 ? "APK 须小于等于 64 MB" : "APK 上传或校验失败，请重试。", "write"),
    response.ok ? result?.code ?? 502 : response.status);
  }
  return result.data.artifactId;
}

export async function requestUpdates(platform: Platform, command?: { action: Action; body: ActionBody }): Promise<PlatformUpdates> {
  const path = "/api/admin/platform/app-updates";
  const response = await guardedFetch(command ? `${path}/${platform}/${command.action}` : `${path}?platform=${platform}`, command ? {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": command.body.requestId },
    body: JSON.stringify(command.body), cache: "no-store",
  } : { cache: "no-store" });
  const result = await response.json().catch(() => null);
  const unknown = command && (response.headers.get("X-Nexion-Upstream-Outcome") === "unknown" || isIdempotencyOutcomeOpen(result?.message));
  if (!response.ok || result?.code !== 0 || unknown) {
    // A success status with a nonzero business code is an unconfirmed A3 write.
    const rejected = !unknown && response.status >= 400 && response.status < 500
      && ![408, 425, 429].includes(response.status)
      && typeof result?.code === "number" && result.code !== 0;
    throw new UpdateError(formatAdminApiError(result?.message, "版本策略读取或保存失败，请重新读取当前记录。", command ? "write" : "read"),
      response.status, rejected);
  }
  const data: PlatformUpdates | undefined = result.data;
  if (!data || data.platform !== platform || !Number.isSafeInteger(data.revision)
    || !["idle", "draft", "pending", "approved"].includes(data.status)
    || !Array.isArray(data.artifacts) || !Array.isArray(data.allowedActions) || !Array.isArray(data.history)) {
    throw new UpdateError("服务端返回的版本记录不完整，请重新读取。", 502);
  }
  return data;
}

type AppVersionWrite = { platform: Platform; action: Action; body: ActionBody; publishesOnApproval: boolean };
export type PendingAppVersionWrite = PendingMutationRecord & AppVersionWrite;
export const APP_VERSION_WRITE_BLOCKED = "该平台有操作结果待确认，请先处理原操作。";

const writeActions: readonly Action[] = ["save", "submit", "withdraw", "reject", "approve", "publish", "restore"];
const fingerprintFor = (platform: Platform) => `app-version:${platform}`;
const slotFor = (adminId: number | undefined, platform: Platform) => `${adminId}:${platform}`;
const writesInFlight = create<ReadonlySet<string>>(() => new Set());

function isStoredDraft(draft: Draft | undefined): boolean {
  if (!draft || typeof draft !== "object" || !Number.isSafeInteger(draft.minBuild) || draft.minBuild < 1) return false;
  if (!(Object.keys(languages) as Language[]).every(language =>
    typeof draft.notes?.[language] === "string" && typeof draft.reasons?.[language] === "string")) return false;
  return "iosSigning" in draft
    ? typeof draft.iosSigning?.versionName === "string" && Number.isSafeInteger(draft.iosSigning.latestBuild)
    : typeof draft.artifactId === "string" && draft.artifactId.length > 0;
}

const versionWrites = createPendingMutationStore<PendingAppVersionWrite>({
  storageKey: "nexion-admin-a3-app-version-writes-v1",
  // AppUpdateService retains the request ID in history without a replay deadline.
  // Keep the journal row and never use its default expiry as an A3 replay limit.
  retainExpiredRecords: true,
  isValidRecord: record => (record.platform === "android" || record.platform === "ios")
    && record.fingerprint === fingerprintFor(record.platform) && writeActions.includes(record.action)
    && typeof record.publishesOnApproval === "boolean"
    && record.body?.requestId === record.commandKey && Number.isSafeInteger(record.body.revision)
    && record.body.revision >= 0 && typeof record.body.reason === "string"
    && (record.action === "save" ? isStoredDraft(record.body.policy) : record.body.policy === undefined),
});

function activeAdmin() {
  const { session, isAuthenticated, logoutPending, logoutUnknown } = useAdminAuth.getState();
  return isAuthenticated && !logoutPending && !logoutUnknown ? session : null;
}

export function pendingAppVersionWrite(platform: Platform) {
  const admin = activeAdmin();
  if (!admin) return;
  return versionWrites.list().find(record => record.platform === platform && record.commandOwnerId === admin.adminId);
}

export function useAppVersionWriteBusy(adminId: number | undefined, platform: Platform) {
  return writesInFlight(slots => slots.has(slotFor(adminId, platform)));
}

function canWriteAppVersionAction(admin: AdminSession | null, { action, publishesOnApproval }: Pick<AppVersionWrite, "action" | "publishesOnApproval">) {
  if (!admin?.authorities.includes("platform_a3_read")) return false;
  if (action === "approve" || action === "reject") {
    return admin.authorities.includes("platform_a2_operation_approve") && (!publishesOnApproval || admin.role === "superadmin");
  }
  return admin.authorities.includes("platform_a3_write");
}

export function isAppVersionPermissionError(error: unknown): error is UpdateError {
  return error instanceof UpdateError && (error.status === 401 || error.status === 403);
}

export function canReplayAppVersionWrite(admin: AdminSession | null, record: PendingAppVersionWrite) {
  return record.commandOwnerId === admin?.adminId && !record.replayRejection
    && canWriteAppVersionAction(admin, record);
}

export async function sendAppVersionWrite(input: AppVersionWrite | PendingAppVersionWrite) {
  const admin = activeAdmin();
  const platform = input.platform;
  const pending = pendingAppVersionWrite(platform);
  const replaying = "commandKey" in input;
  if (replaying && (!pending || pending.commandKey !== input.commandKey || !canReplayAppVersionWrite(admin, pending))) {
    throw new Error("这条原操作当前不能重试，请核对版本记录。");
  }
  if (!replaying && pending) throw new Error(APP_VERSION_WRITE_BLOCKED);

  const original = pending ?? input;
  if (!canWriteAppVersionAction(admin, original)) throw new Error("ADMIN_PERMISSION_DENIED");
  const slot = slotFor(admin?.adminId, platform);
  if (writesInFlight.getState().has(slot)) throw new Error("正在提交，请稍候。");

  const fingerprint = fingerprintFor(platform);
  const { action, body, publishesOnApproval } = original;
  const commandKey = body.requestId;
  if (!replaying) versionWrites.remember(fingerprint, commandKey, { platform, action, body, publishesOnApproval });
  if (!versionWrites.isDurablyStored(fingerprint, commandKey)) {
    if (!replaying) versionWrites.forget(fingerprint, commandKey);
    throw new Error("浏览器没能记下这次操作，这次没有发出。请恢复浏览器存储后再试。");
  }

  writesInFlight.setState(slots => new Set(slots).add(slot), true);
  try {
    const saved = await requestUpdates(platform, { action, body });
    versionWrites.forget(fingerprint, commandKey);
    return saved;
  } catch (error) {
    const permissionError = isAppVersionPermissionError(error);
    if (error instanceof UpdateError && error.rejected) {
      if (replaying) versionWrites.markReplayRejected(fingerprint, commandKey, error.message);
      else versionWrites.forget(fingerprint, commandKey);
    }
    if (permissionError && activeAdmin()?.adminId === admin?.adminId) announcePermissionDenied();
    throw error;
  } finally {
    writesInFlight.setState(slots => {
      const remaining = new Set(slots);
      remaining.delete(slot);
      return remaining;
    }, true);
  }
}

export function releaseAppVersionWrite(original: PendingAppVersionWrite) {
  const record = pendingAppVersionWrite(original.platform);
  if (record?.commandKey !== original.commandKey || !record.replayRejection
    || writesInFlight.getState().has(slotFor(record.commandOwnerId, record.platform))) return false;
  versionWrites.forget(record.fingerprint, record.commandKey);
  return pendingAppVersionWrite(record.platform)?.commandKey !== record.commandKey;
}

import { createPendingMutationStore, type PendingMutationRecord } from "./pending-mutation-store";
import { visibleReasonLength } from "./a2-client";
import { parseBusinessTime } from "./business-time";
import { downloadL4NetworkFile, fetchL5ExportTask, isL4NetworkMaskingPolicy, lBiActions, LOutcomeUnknownError, type LNetworkMaskingPolicy, type LNetworkTreeExportResult } from "./l-client";
import { assertFinanceExportSession, captureFinanceExportSession, FinanceExportModeError, isUnmaskedFinanceExportForbidden, normalizeFinanceMaskingPolicy, type FinanceMaskingStatus } from "./finance-export-masking";
import { formatAdminApiError } from "./error-messages";
import { isExplicitRejection } from "./explicit-rejection";
import { announcePermissionDenied } from "./operation-confirm-error";

export type L4NetworkRequest = { period: "day" | "week" | "month"; depth: number; reason: string; masked?: boolean };
export type PendingL4NetworkExport = PendingMutationRecord & {
  owner: string;
  request: L4NetworkRequest;
  scope: string;
  relationships: number;
  result?: LNetworkTreeExportResult;
  reportStatus?: "PENDING" | "GENERATING" | "EXPIRED";
  grantRequested?: boolean;
  downloadToken?: string;
};

const STORAGE_KEY = "nexion-admin-l4-network-commands-v1";

/** The header advice counts the encoded header before the controller decodes it (111e00cd). */
export const networkReasonLength = (reason: string) => visibleReasonLength(encodeURIComponent(reason.trim()));

// The original creation and any legacy download stages retain their existing storage key.
export const l4NetworkCommands = createPendingMutationStore<PendingL4NetworkExport>({
  storageKey: STORAGE_KEY,
  retainExpiredRecords: true,
  isValidRecord(record) {
    const request = record.request;
    const result = record.result;
    return typeof record.owner === "string" && record.owner.length > 0
      && !!request && typeof request === "object" && !Array.isArray(request)
      && ["day", "week", "month"].includes(request.period)
      && Number.isInteger(request.depth) && request.depth >= 1 && request.depth <= 10
      && typeof request.reason === "string" && request.reason.trim().length > 0
      && (request.masked === undefined || typeof request.masked === "boolean")
      && record.fingerprint === JSON.stringify(request)
      && typeof record.scope === "string" && record.scope.length > 0
      && Number.isSafeInteger(record.relationships) && record.relationships >= 0
      && (result === undefined || !!result && typeof result === "object" && !Array.isArray(result)
        && typeof result.reportId === "string" && /^L4TREE-[A-Z0-9]{8}$/.test(result.reportId)
        && (result.status === "READY" || result.status === "PENDING_CONFIRM"
          || result.status === "FAILED" && (result.maskingStatus === "unconfirmed" || result.maskingStatus === "conflict"))
        && Number.isSafeInteger(result.rowCount) && result.rowCount > 0
        && result.rowCount <= 100_000 && result.containsPii === true
        && (result.maskingPolicy === undefined || isL4NetworkMaskingPolicy(result.maskingPolicy))
        && (result.downloadBlocked === undefined
          ? result.maskingPolicy !== "NONE" || request.masked === false
          : result.downloadBlocked === true && request.masked !== false && result.maskingPolicy === "NONE" && result.maskingStatus === "conflict")
        && result.downloadTtlHours === 24)
      && (record.grantRequested === undefined || typeof record.grantRequested === "boolean")
      && (result?.maskingStatus === undefined || ["confirmed", "unconfirmed", "conflict"].includes(result.maskingStatus))
      && (record.reportStatus === undefined || !!result && ["PENDING", "GENERATING", "EXPIRED"].includes(record.reportStatus))
      && (record.downloadToken === undefined || typeof record.downloadToken === "string" && record.downloadToken.length > 0)
      && (!record.grantRequested || result?.status === "READY" || result?.status === "FAILED")
      && (record.downloadToken === undefined || record.grantRequested === true);
  },
});

/** Check the entire persisted stage, including a received report/token, before proceeding. */
export function isL4NetworkDurable(record: PendingL4NetworkExport): boolean {
  if (!l4NetworkCommands.isDurablyStored(record.fingerprint, record.commandKey)) return false;
  try {
    const persisted = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "{}")[record.commandKey];
    return JSON.stringify(persisted) === JSON.stringify(record);
  } catch { return false; }
}

const GRANT_STORAGE_KEY = "nexion-admin-l4-network-grants-v1";
type GrantEvidence = {
  downloadToken?: string;
  tokenExpiresAt?: number;
  maskingStatus?: FinanceMaskingStatus;
  grantPolicy?: LNetworkMaskingPolicy;
};
type NetworkGrant = PendingMutationRecord & GrantEvidence;
const grants = createPendingMutationStore<NetworkGrant>({
  storageKey: GRANT_STORAGE_KEY,
  retainExpiredRecords: true,
  isValidRecord: record => /^L4TREE-[A-Z0-9]{8}$/.test(record.fingerprint)
    && (record.downloadToken === undefined || typeof record.downloadToken === "string" && record.downloadToken.length > 0)
    && (record.tokenExpiresAt === undefined || !!record.downloadToken && Number.isFinite(record.tokenExpiresAt))
    && (record.maskingStatus === undefined || !!record.downloadToken && ["confirmed", "unconfirmed", "conflict"].includes(record.maskingStatus))
    && (record.grantPolicy === undefined || isL4NetworkMaskingPolicy(record.grantPolicy)),
});

function networkCommandForReport(reportId: string) {
  return l4NetworkCommands.list().find(record => record.result?.reportId === reportId);
}

function networkModeBlock(reportId: string, result: LNetworkTreeExportResult | undefined) {
  // A conflicting grant is evidence about the report, even after the token expires.
  if (result?.downloadBlocked || result?.maskingStatus === "conflict"
    || grants.list().some(grant => grant.fingerprint === reportId && grant.maskingStatus === "conflict")) return "conflict";
  if (result?.maskingStatus === "unconfirmed") return "unconfirmed";
}

export function l4NetworkDownloadModeBlock(reportId: string) {
  return networkModeBlock(reportId, networkCommandForReport(reportId)?.result);
}

export function l4NetworkGrantRecovery(reportId: string): NetworkGrant | undefined {
  const legacy = l4NetworkCommands.list().find(record => record.result?.reportId === reportId && record.grantRequested);
  return legacy ?? grants.list().find(record => record.fingerprint === reportId);
}

const downloadError = (code: string) => formatAdminApiError(code, code);
const modeError = (status: "unconfirmed" | "conflict") => new FinanceExportModeError(status,
  downloadError(status === "conflict" ? "L4_TREE_MASKING_CONFLICT" : "L4_TREE_MASKING_UNCONFIRMED"));

/** L4 and L5 share the grant attempt, including old L4 records. The endpoint has no idempotency key. */
export async function downloadL4NetworkSnapshot(reportId: string, taskPolicy?: LNetworkMaskingPolicy) {
  const isCurrent = captureFinanceExportSession();
  assertFinanceExportSession(isCurrent);
  const original = networkCommandForReport(reportId);
  const modeBlock = networkModeBlock(reportId, original?.result);
  if (modeBlock) throw modeError(modeBlock);
  let expectedPolicy = original?.result?.maskingPolicy ?? taskPolicy;
  if (taskPolicy && expectedPolicy !== taskPolicy) throw modeError("conflict");
  let priorGrant = l4NetworkGrantRecovery(reportId);
  if (priorGrant && !priorGrant.downloadToken) throw new Error(downloadError("L4_TREE_GRANT_UNKNOWN"));
  if (priorGrant && Date.now() >= (priorGrant.tokenExpiresAt ?? priorGrant.expiresAt)) {
    if (original?.commandKey === priorGrant.commandKey) {
      // Legacy entries stored the token alongside the creation receipt.
      const reset = { ...original, grantRequested: false, downloadToken: undefined };
      l4NetworkCommands.remember(reset.fingerprint, reset.commandKey, reset);
      if (!isL4NetworkDurable(reset)) throw new Error(downloadError("L4_TREE_STORAGE_UNAVAILABLE"));
    } else {
      grants.forget(reportId, priorGrant.commandKey);
    }
    if (l4NetworkGrantRecovery(reportId)) throw new Error(downloadError("L4_TREE_STORAGE_UNAVAILABLE"));
    priorGrant = undefined;
  }

  if (!expectedPolicy || (priorGrant?.maskingStatus && priorGrant.maskingStatus !== "confirmed")) {
    const report = await fetchL5ExportTask(reportId).catch(() => undefined);
    assertFinanceExportSession(isCurrent);
    if (!report) throw modeError("unconfirmed");
    const actual = report.maskingPolicy;
    if (!report.supported || !report.pii || report.reportType.trim().toUpperCase() !== "NETWORK_TREE" || report.st !== "READY" || !report.snapshotAvailable
      || (original && report.scope !== `period=${original.request.period};depth=${original.request.depth}`)) throw modeError("conflict");
    if (!isL4NetworkMaskingPolicy(actual)) throw modeError("unconfirmed");
    if ((expectedPolicy && actual !== expectedPolicy) || (original && original.request.masked !== false && actual === "NONE")) throw modeError("conflict");
    expectedPolicy = actual;
    // A received but unverified token is never used. Verify the existing snapshot before replacing it.
    if (priorGrant?.maskingStatus && priorGrant.maskingStatus !== "confirmed") {
      grants.forget(reportId, priorGrant.commandKey);
      if (l4NetworkGrantRecovery(reportId)) throw new Error(downloadError("L4_TREE_STORAGE_UNAVAILABLE"));
      priorGrant = undefined;
    }
  }

  let token = priorGrant?.downloadToken;
  const key = priorGrant?.commandKey ?? `l4-network-grant-${crypto.randomUUID()}`;
  const saveGrant = (evidence: GrantEvidence) => {
    assertFinanceExportSession(isCurrent);
    grants.remember(reportId, key, evidence);
    const stored = JSON.parse(window.sessionStorage.getItem(GRANT_STORAGE_KEY) ?? "{}")[key] as NetworkGrant | undefined;
    if (!grants.isDurablyStored(reportId, key) || !stored || stored.downloadToken !== evidence.downloadToken
      || stored.tokenExpiresAt !== evidence.tokenExpiresAt || stored.maskingStatus !== evidence.maskingStatus || stored.grantPolicy !== evidence.grantPolicy) {
      throw new Error(downloadError("L4_TREE_STORAGE_UNAVAILABLE"));
    }
  };
  if (!token) {
    saveGrant({});
    let grant: Record<string, unknown>;
    try {
      grant = await lBiActions.downloadToken(reportId);
    } catch (error) {
      assertFinanceExportSession(isCurrent);
      const failure = error as { status?: number; reasonCode?: string } | null;
      // OpsBiController's @PreAuthorize denial is serialized by GlobalExceptionHandler
      // before downloadToken runs. The service's own permission check also precedes token creation.
      const permissionDenied = failure?.status === 403
        && (failure.reasonCode === "PERMISSION_DENIED" || failure.reasonCode === "无权限访问");
      if (permissionDenied || isUnmaskedFinanceExportForbidden(error) || (failure?.status !== 403 && isExplicitRejection(error))) {
        grants.forget(reportId, key);
        if (permissionDenied) announcePermissionDenied(failure.reasonCode);
        throw error;
      }
      throw new LOutcomeUnknownError(downloadError("L4_TREE_GRANT_UNKNOWN"));
    }
    assertFinanceExportSession(isCurrent);
    if (typeof grant.downloadToken !== "string" || !grant.downloadToken) throw new LOutcomeUnknownError(downloadError("L4_TREE_GRANT_UNKNOWN"));
    const policy = normalizeFinanceMaskingPolicy(grant.maskingPolicy);
    const grantPolicy = isL4NetworkMaskingPolicy(policy) ? policy : undefined;
    const maskingStatus = grant.reportId !== reportId || grant.containsPii !== true || policy === "DECRYPTED"
      || (grantPolicy && grantPolicy !== expectedPolicy) ? "conflict" : grantPolicy ? "confirmed" : "unconfirmed";
    token = grant.downloadToken;
    const expiry = typeof grant.expiresAt === "string" ? parseBusinessTime(grant.expiresAt) : NaN;
    saveGrant({ downloadToken: token, tokenExpiresAt: Number.isFinite(expiry) ? expiry : undefined, maskingStatus, grantPolicy });
    if (maskingStatus !== "confirmed") throw modeError(maskingStatus);
  }
  const file = await downloadL4NetworkFile(reportId, token);
  assertFinanceExportSession(isCurrent);
  if (!file.blob.type.toLowerCase().includes("text/csv")) throw new Error(downloadError("L4_TREE_FILE_INVALID"));
  grants.forget(reportId, key);
  if (original) l4NetworkCommands.forget(original.fingerprint, original.commandKey);
  return { ...file, maskingPolicy: expectedPolicy };
}

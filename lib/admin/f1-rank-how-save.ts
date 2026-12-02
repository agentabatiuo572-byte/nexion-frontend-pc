import { createA2CommandKey, visibleReasonLength } from "./a2-client";
import { createPendingMutationStore, createPendingRecovery, type PendingMutationRecord } from "./pending-mutation-store";
import { fetchRankHowPolicyAdmin, updateRankHowPolicyAdmin, type PublishedContentDocument } from "./published-content-client";
import { isDeterministicRejection, OutcomeUnknownError } from "./outcome-classification";
import { useAdminAuth } from "../store/admin-auth";

type Original = PendingMutationRecord & { adminId: number; document: PublishedContentDocument; reason: string };
const saves = createPendingMutationStore<Original>({
  storageKey: "nexion-admin-f1-rank-how-save-v1", retainExpiredRecords: true,
  isValidRecord: row => Number.isSafeInteger(row.adminId) && typeof row.reason === "string"
    && !!row.document && typeof row.document.version === "string" && Number.isSafeInteger(row.document.revision)
    && row.document.revision >= 0 && ["DRAFT", "PUBLISHED"].includes(row.document.status)
    && !!row.document.locales && typeof row.document.locales === "object" && !Array.isArray(row.document.locales),
});

const rankHowRecovery = createPendingRecovery(saves, {
  capability: () => "readback",
  canReplay: () => false,
  explicitRejectionCode: () => undefined,
});
export const pendingF1RankHow = (adminId: number) => saves.list().find(row => row.adminId === adminId);
const inFlight = new Set<number>();
export const isF1RankHowInFlight = (adminId: number) => inFlight.has(adminId);

export interface F1RankHowComparison {
  revision: { submitted: number; expected: number; current: number; matches: boolean };
  version: { submitted: string; current: string; matches: boolean };
  status: { submitted: PublishedContentDocument["status"]; current: PublishedContentDocument["status"]; matches: boolean };
  contentMatches: boolean;
}

// Object order in a JSON object is irrelevant; array order and every submitted field are preserved.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const fields = value as Record<string, unknown>;
    return `{${Object.keys(fields).sort().map(key => `${JSON.stringify(key)}:${canonical(fields[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function savedDraftIdentity(document: PublishedContentDocument) {
  if (document.status !== "DRAFT" || !Number.isSafeInteger(document.revision) || document.revision <= 0) return;
  return canonical([document.revision, document.version, document.locales]);
}

// The confirmation must use the unchanged document returned by the admin GET.
const publishReadbacks = new WeakMap<PublishedContentDocument, { adminId: number; identity: string }>();

export async function readF1RankHowDraftForPublish(
  adminId: number, saved: PublishedContentDocument,
): Promise<{ matched: boolean; current: PublishedContentDocument }> {
  if (useAdminAuth.getState().session?.adminId !== adminId) throw new Error("ADMIN_PERMISSION_DENIED");
  const savedIdentity = savedDraftIdentity(saved);
  const current = await fetchRankHowPolicyAdmin();
  const identity = savedDraftIdentity(current);
  const matched = identity !== undefined && identity === savedIdentity;
  if (matched) publishReadbacks.set(current, { adminId, identity });
  return { matched, current };
}

export function saveF1RankHowDraft(
  adminId: number, document: PublishedContentDocument, reason: string,
): Promise<PublishedContentDocument> {
  return writeF1RankHow(adminId, { ...document, status: "DRAFT" }, reason);
}

export async function publishF1RankHowDraft(
  adminId: number, saved: PublishedContentDocument, readback: PublishedContentDocument, reason: string,
): Promise<PublishedContentDocument> {
  const verified = publishReadbacks.get(readback);
  const identity = savedDraftIdentity(readback);
  if (!verified || verified.adminId !== adminId || verified.identity !== identity || identity !== savedDraftIdentity(saved)) {
    throw new Error("草稿核对已失效，请关闭确认框后重新读取草稿。");
  }
  return writeF1RankHow(adminId, { ...readback, status: "PUBLISHED" }, reason);
}

// Keep the old page compiling until its separate draft and publish actions land.
export async function saveF1RankHow(adminId: number, document: PublishedContentDocument, reason: string) {
  if (document.status === "PUBLISHED") throw new Error("请先保存草稿，再核对并发布。");
  return saveF1RankHowDraft(adminId, document, reason);
}

export async function queryF1RankHow(adminId: number) {
  if (useAdminAuth.getState().session?.adminId !== adminId) throw new Error("ADMIN_PERMISSION_DENIED");
  const original = pendingF1RankHow(adminId);
  if (!original) return { current: await fetchRankHowPolicyAdmin(), matched: true, comparison: null };
  const result = await rankHowRecovery.query(original, async () => {
    const current = await fetchRankHowPolicyAdmin();
    const comparison: F1RankHowComparison = {
      revision: { submitted: original.document.revision, expected: original.document.revision + 1, current: current.revision, matches: current.revision === original.document.revision + 1 },
      version: { submitted: original.document.version.trim(), current: current.version, matches: current.version === original.document.version.trim() },
      status: { submitted: original.document.status, current: current.status, matches: current.status === original.document.status },
      contentMatches: canonical(current.locales) === canonical(original.document.locales),
    };
    const matched = comparison.revision.matches && comparison.version.matches && comparison.status.matches && comparison.contentMatches;
    return { current, matched, comparison, conclusion: matched ? "succeeded" as const : "unknown" as const };
  });
  if (!result) throw new Error("PENDING_QUERY_UNAVAILABLE");
  rankHowRecovery.settleFromQuery(original, result.conclusion);
  return result;
}

/** This endpoint has CAS but no command deduplication. There is deliberately no retry API. */
async function writeF1RankHow(adminId: number, document: PublishedContentDocument, reason: string) {
  const current = useAdminAuth.getState().session;
  if (current?.adminId !== adminId || !current.authorities.includes("network_f1_write")) throw new Error("ADMIN_PERMISSION_DENIED");
  if (pendingF1RankHow(adminId)) throw new OutcomeUnknownError("保存结果未知，请先重新读取核对。");
  const trimmedReason = reason.trim();
  const reasonLength = visibleReasonLength(trimmedReason);
  if (reasonLength < 8 || reasonLength > 200) throw new Error("操作理由需为 8–200 个可见字符。");
  const fingerprint = `${adminId}:F1:rank-how`, key = createA2CommandKey("f1-rank-how-evidence");
  saves.remember(fingerprint, key, { adminId, document, reason: trimmedReason });
  if (!saves.isDurablyStored(fingerprint, key)) {
    saves.forget(fingerprint, key);
    throw new Error("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");
  }
  inFlight.add(adminId);
  try {
    const value = await updateRankHowPolicyAdmin(document, trimmedReason);
    if (value.revision !== document.revision + 1 || value.version !== document.version.trim()
        || value.status !== document.status || canonical(value.locales) !== canonical(document.locales)) {
      throw new OutcomeUnknownError("保存后返回的内容和提交的对不上，请重新读取核对。");
    }
    saves.forget(fingerprint, key);
    return value;
  } catch (error) {
    if (!(error instanceof OutcomeUnknownError)) {
      const failure = error as { status?: number; apiCode?: number };
      if (failure.status !== undefined && isDeterministicRejection(failure.status, failure.apiCode)) saves.forget(fingerprint, key);
      else throw new OutcomeUnknownError(error instanceof Error ? error.message : "保存结果未知，请重新读取核对。");
    }
    throw error;
  } finally {
    inFlight.delete(adminId);
  }
}

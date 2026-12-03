import { explicitMContentRejectionCode } from "./m-client";
import { supportClient, SupportClientError } from "./m-support-client";
import { mCommands, type MCommandRecord, type MSharedWriteRequest } from "./m-pending-commands";
import { createPendingRecovery, type PendingRecoveryConclusion } from "./pending-mutation-store";
import { displayAdminError } from "./error-messages";
import { recoveryNext } from "./recovery-next";

export const M3_ANNOTATION_KEY = "I.session.annotations";
export const M_WRITE_STORAGE_ERROR = "A3_ORIGINAL_STORAGE_FAILED";
const annotationPath = /^\/conversations\/[^/]+\/customer-(?:tags|notes)(?:\/[^/]+)?$/;

type SharedWriteBody = {
  reason?: string;
  operator?: string;
  adminId?: number;
  userIds?: number[];
  conversationNos?: string[];
  status?: string;
  archived?: boolean;
  tag?: string;
  text?: string;
};

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function sharedWriteBody(raw: string): SharedWriteBody | undefined {
  try { return object(JSON.parse(raw)) as SharedWriteBody | undefined; }
  catch { return undefined; }
}

export function isMSharedWriteRequest(value: unknown, key: string): value is MSharedWriteRequest {
  if (!value || typeof value !== "object") return false;
  const { key: savedKey, path, method, body, customerId } = value as Partial<MSharedWriteRequest>;
  if (savedKey !== key || typeof path !== "string"
    || !/^\/(?:tickets|conversations|support-agents|session-templates)(?:\/[^/?#\\]+)*$/.test(path)
    || path.split("/").some((segment) => /^(?:\.|%2e){1,2}$/i.test(segment))
    || (method !== "POST" && method !== "PATCH" && method !== "DELETE") || typeof body !== "string") return false;
  if (key === "I.session.convos" || key === M3_ANNOTATION_KEY) {
    if (typeof customerId !== "string" || !customerId || key === M3_ANNOTATION_KEY && !annotationPath.test(path)) return false;
  } else if (customerId !== null) return false;
  const fields = sharedWriteBody(body);
  return typeof fields?.reason === "string" && !!fields.reason.trim()
    && typeof fields.operator === "string" && !!fields.operator.trim();
}

const conversationObjects = (nos: unknown) => Array.isArray(nos)
  ? nos.filter((no): no is string => typeof no === "string").map((no) => `/conversations/${encodeURIComponent(no)}`)
  : [];

export function sharedWriteObjects({ path, body }: Pick<MSharedWriteRequest, "path" | "body">): string[] {
  if (path === "/conversations/archive/batch") return conversationObjects(sharedWriteBody(body)?.conversationNos);
  const [, collection, id, field] = path.split("/");
  if (id && (collection === "conversations" || collection === "tickets")) return [`/${collection}/${id}`];
  if (collection === "support-agents" && field === "assignments") return [`/${collection}/${id}/${field}`];
  if (collection === "session-templates" && (id === "scripts" || id === "reply-templates") && field) {
    return [`/${collection}/${id}/${field}`];
  }
  return [path];
}

export const advisorAssignmentObject = (adminId: number) => `/support-agents/${adminId}/assignments`;
const advisorAssignment = /^\/support-agents\/([1-9]\d*)\/assignments(?:\/[^/]+)?$/;

export function mConversationObject(no: string) {
  return `/conversations/${encodeURIComponent(no)}`;
}

export function mAnnotationObject(customerId: string) {
  return `/customers/${encodeURIComponent(customerId)}/annotations`;
}

export function sharedWriteRecordObjects(record: MCommandRecord): string[] {
  if (isMSharedWriteRequest(record.sharedWrite, record.sharedWrite?.key ?? "")) {
    const objects = sharedWriteObjects(record.sharedWrite);
    if (sharedAnnotationWrite(record) && record.sharedWrite.customerId) objects.push(mAnnotationObject(record.sharedWrite.customerId));
    return objects;
  }
  // Older records cannot be resent, but still block writes to an identifiable object.
  const [key, value] = (record.paramFingerprint ?? "").split("\u0000", 2);
  const body = value ? sharedWriteBody(value) : undefined;
  if ((key === "I.support.advisorAssignment.__create" || key === "I.support.advisorAssignment.__delete")
    && typeof body?.adminId === "number" && Number.isSafeInteger(body.adminId) && body.adminId > 0) return [advisorAssignmentObject(body.adminId)];
  if (key === "I.session.archiveBatch.__create") return conversationObjects(body?.conversationNos);
  const match = /^cmd\|m3:(?:close|archive):(.+):\d+(?::(?:true|false))?$/.exec(record.fingerprint)
    ?? /^m3direct\|m3:(?:add|remove)-(?:tag|note):([^:]+):/.exec(record.fingerprint);
  return match ? conversationObjects([match[1]]) : [];
}

export function isLegacyM3SharedWrite(record: MCommandRecord) {
  return record.sharedWrite === undefined && sharedWriteRecordObjects(record).some(path => path.startsWith("/conversations/"));
}

export function m3SharedWriteDraftKey(path: string, conversationNos: readonly string[], archived?: boolean) {
  return JSON.stringify([path, conversationNos.map(encodeURIComponent).sort(), archived]);
}

export function m3SharedWriteDraft(record: MCommandRecord) {
  const request = record.sharedWrite;
  if (!request || !isMSharedWriteRequest(request, request.key) || !request.path.startsWith("/conversations/")) return;
  const body = sharedWriteBody(request.body);
  if (!body?.reason) return;
  const ids = sharedWriteObjects(request).map(path => path.split("/")[2]);
  return { key: JSON.stringify([request.path, ids.sort(), body.archived]), reason: body.reason };
}

export function blockingSharedWrite(request: Pick<MSharedWriteRequest, "path" | "body">, exceptCommandKey?: string) {
  return blockingSharedWriteObjects(sharedWriteObjects(request), exceptCommandKey);
}

export function blockingSharedWriteObjects(paths: readonly string[], exceptCommandKey?: string) {
  if (!paths.length) return;
  const objects = new Set(paths);
  return mCommands.list().find(record => record.commandKey !== exceptCommandKey
    && sharedWriteRecordObjects(record).some(target => objects.has(target)
      && (record.replayRejection || target.startsWith("/conversations/") || advisorAssignment.test(target)
        || target.startsWith("/customers/"))));
}

function receiptKind({ path, method }: MSharedWriteRequest) {
  if (method === "POST" && /^\/support-agents\/[1-9]\d*\/assignments\/batch$/.test(path)) return "binding";
  if (method !== "PATCH") return;
  if (path === "/conversations/archive/batch") return "archive-batch";
  return /^\/conversations\/[^/]+\/(status|archive)$/.exec(path)?.[1];
}

export const mSharedWriteRecovery = createPendingRecovery(mCommands, {
  capability: record => !isMSharedWriteRequest(record.sharedWrite, record.sharedWrite?.key ?? "") ? "readback"
    : receiptKind(record.sharedWrite) ? "receipt" : "replay",
  canReplay: record => isMSharedWriteRequest(record.sharedWrite, record.sharedWrite?.key ?? ""),
  explicitRejectionCode: explicitMContentRejectionCode,
});

export function mSharedWriteNext(record: MCommandRecord, canWrite: boolean, state = mSharedWriteRecovery.state(record)) {
  const next = recoveryNext(state);
  if (next.kind !== "unavailable" && !next.canRetry) return next;
  if (!canWrite) return recoveryNext({ ...state, replayBlock: "unavailable" });
  if (next.kind === "unavailable" && isMSharedWriteRequest(record.sharedWrite, record.sharedWrite?.key ?? "")) {
    return { ...next, block: displayAdminError(M_WRITE_STORAGE_ERROR) };
  }
  return next;
}

export function sharedAnnotationWrite(record: MCommandRecord) {
  return record.sharedWrite?.key === M3_ANNOTATION_KEY && annotationPath.test(record.sharedWrite.path);
}

export function legacyM3ReleaseSnapshot(original: MCommandRecord) {
  if (!isLegacyM3SharedWrite(original)) return;
  const saved = mCommands.list().find(record => record.commandKey === original.commandKey
    && record.fingerprint === original.fingerprint && record.commandOwnerId === original.commandOwnerId
    && record.createdAt === original.createdAt && isLegacyM3SharedWrite(record));
  return saved ? JSON.stringify(saved) : undefined;
}

function matchesOriginal(request: MSharedWriteRequest, result: unknown): boolean {
  const body = sharedWriteBody(request.body);
  const kind = receiptKind(request);
  if (kind === "binding") {
    const agentId = Number(advisorAssignment.exec(request.path)?.[1]);
    const ids = Array.isArray(body?.userIds) ? body.userIds : [];
    if (!Array.isArray(result) || !ids.length || result.length !== ids.length) return false;
    const matches = new Set(result.flatMap(value => {
      const row = object(value);
      return row?.agentAdminId === agentId && row.status === "ACTIVE" && typeof row.userId === "number" ? [row.userId] : [];
    }));
    return matches.size === ids.length && ids.every(id => matches.has(id));
  }
  if (kind === "archive-batch") {
    const nos = Array.isArray(body?.conversationNos) ? body.conversationNos : [];
    if (!Array.isArray(result) || !nos.length || result.length !== nos.length) return false;
    const archived = new Set(result.flatMap(value => {
      const row = object(value);
      return row?.archived === true && typeof row.conversationNo === "string" ? [row.conversationNo] : [];
    }));
    return archived.size === nos.length && nos.every(no => archived.has(no));
  }
  const row = object(result);
  if (!row || typeof row.conversationNo !== "string" || encodeURIComponent(row.conversationNo) !== request.path.split("/")[2]) return false;
  if (kind === "status") return typeof body?.status === "string" && row.status === body.status;
  return kind === "archive" && typeof body?.archived === "boolean" && row.archived === body.archived;
}

export function verifyMSharedWriteResult(request: MSharedWriteRequest, result: unknown) {
  if (receiptKind(request) && !matchesOriginal(request, result)) throw new Error("SUPPORT_COMMAND_RESULT_INVALID");
}

export async function readMSharedWriteOutcome(record: MCommandRecord): Promise<{ conclusion: PendingRecoveryConclusion }> {
  const request = record.sharedWrite;
  if (!request || !receiptKind(request)) return { conclusion: "unknown" };
  try {
    const reply = await supportClient.command(record.commandKey);
    if (reply.status === "FAILED") return { conclusion: "not-executed" };
    if (reply.status === "SUCCEEDED" && matchesOriginal(request, reply.result)) return { conclusion: "succeeded" };
    return { conclusion: "unknown" };
  } catch (error) {
    if (error instanceof SupportClientError && error.status === 404 && error.backendMessage === "SUPPORT_COMMAND_NOT_FOUND") {
      return { conclusion: "not-found" };
    }
    throw error;
  }
}

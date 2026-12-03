import { explicitMContentRejectionCode } from "./m-client";
import { supportClient, SupportClientError } from "./m-support-client";
import { mCommands, type MCommandRecord, type MSharedWriteRequest } from "./m-pending-commands";
import { createPendingRecovery, type PendingRecoveryConclusion } from "./pending-mutation-store";

type SharedWriteBody = {
  reason?: string;
  operator?: string;
  adminId?: number;
  userIds?: number[];
  conversationNos?: string[];
  status?: string;
  archived?: boolean;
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
  if (key === "I.session.convos" ? typeof customerId !== "string" || !customerId : customerId !== null) return false;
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

function sharedWriteRecordObjects(record: MCommandRecord): string[] {
  if (isMSharedWriteRequest(record.sharedWrite, record.sharedWrite?.key ?? "")) return sharedWriteObjects(record.sharedWrite);
  // Older records cannot be resent, but still block writes to an identifiable object.
  const [key, value] = (record.paramFingerprint ?? "").split("\u0000", 2);
  const body = value ? sharedWriteBody(value) : undefined;
  if ((key === "I.support.advisorAssignment.__create" || key === "I.support.advisorAssignment.__delete")
    && typeof body?.adminId === "number" && Number.isSafeInteger(body.adminId) && body.adminId > 0) return [advisorAssignmentObject(body.adminId)];
  if (key === "I.session.archiveBatch.__create") return conversationObjects(body?.conversationNos);
  const match = /^cmd\|m3:(?:close|archive):(.+):\d+(?::(?:true|false))?$/.exec(record.fingerprint);
  return match ? conversationObjects([match[1]]) : [];
}

export function blockingSharedWrite(request: Pick<MSharedWriteRequest, "path" | "body">, exceptCommandKey?: string) {
  const objects = new Set(sharedWriteObjects(request));
  return mCommands.list().find(record => record.commandKey !== exceptCommandKey
    && sharedWriteRecordObjects(record).some(target => objects.has(target)
      && (record.replayRejection || target.startsWith("/conversations/") || advisorAssignment.test(target))));
}

function receiptKind({ path, method }: MSharedWriteRequest) {
  if (method === "POST" && /^\/support-agents\/[1-9]\d*\/assignments\/batch$/.test(path)) return "binding";
  if (method !== "PATCH") return;
  if (path === "/conversations/archive/batch") return "archive-batch";
  return /^\/conversations\/[^/]+\/(status|archive)$/.exec(path)?.[1];
}

export const mSharedWriteRecovery = createPendingRecovery(mCommands, {
  capability: record => record.sharedWrite && receiptKind(record.sharedWrite) ? "receipt" : "replay",
  canReplay: record => isMSharedWriteRequest(record.sharedWrite, record.sharedWrite?.key ?? ""),
  explicitRejectionCode: explicitMContentRejectionCode,
});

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

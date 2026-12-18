import {
  createA2CommandKey, createA2OperationProposal, fetchA2Operations, fetchA2ProposalByKey, type A2OperationRow,
} from "./a2-client";
import { parseSponsorCandidate, parseSponsorPreview, SPONSOR_OP, type SponsorFindBy, type SponsorPreview } from "./c1-sponsor-contract";
import { explicitRejectionCode } from "./explicit-rejection";
import { displayAdminError } from "./error-messages";
import { findHighOp } from "./high-ops-registry";
import { createPendingMutationStore, createPendingRecovery, isRetryExpired, type PendingMutationRecord } from "./pending-mutation-store";
import { usersErrorStatus, UsersRequestError, usersRequest } from "./user360-client";
import { canAccessResolvedPath, resolveVisibleDomains, roleLabel } from "@/lib/nav/console-nav";
import { useAdminAuth, type AdminSession } from "@/lib/store/admin-auth";

export {
  SPONSOR_FIND_REJECT, SPONSOR_INCOMPLETE, SPONSOR_STALE,
  type SponsorAdvisorPlan, type SponsorFindBy, type SponsorParty, type SponsorPreview, type SponsorResult, type SponsorTicketSnapshot,
} from "./c1-sponsor-contract";

export async function findSponsorCandidate(userKey: string, by: SponsorFindBy, value: string, countryCode: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ type: by, value, ...(by === "PHONE" ? { countryCode } : {}) });
  const data = await usersRequest<unknown>(`/profiles/${encodeURIComponent(userKey)}/sponsor-change/candidate?${query}`, { signal });
  return parseSponsorCandidate(data, userKey);
}

export async function fetchSponsorPreview(userKey: string, newSponsorUserNo: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ newSponsor: newSponsorUserNo });
  const data = await usersRequest<unknown>(`/profiles/${encodeURIComponent(userKey)}/sponsor-change/preview?${query}`, { signal });
  return parseSponsorPreview(data, userKey, newSponsorUserNo);
}

type Proposal = Parameters<typeof createA2OperationProposal>[0];
type UserLabel = { userNo: string; nickname: string };

export type SponsorFindInput = { by: SponsorFindBy; value: string; country: string };

export interface SponsorPendingRecord extends PendingMutationRecord {
  subject: UserLabel;
  newSponsor: UserLabel;
  reason: string;
  request: Proposal;
  ticketSeen?: string;
  ticketSeenTerminal?: boolean;
  findInput?: SponsorFindInput;
}

export type SponsorLock = { operationId: string; role: "SUBJECT" | "NEW_SPONSOR"; lockedUserNo: string };
type KnownSponsorTicket = { operationId: string; lockedUserNos: string[] };

export type SponsorSubmitOutcome =
  | { kind: "ok"; ticketId: string }
  | { kind: "stale" }
  | { kind: "pending"; lock?: SponsorLock }
  | { kind: "unknown"; record: SponsorPendingRecord; permissionDenied?: true };

const AUDIT_PATH = "/platform/audit";
function hasAuditRoute(session: AdminSession) {
  return session.authorities.includes("platform_a2_read") && canAccessResolvedPath(resolveVisibleDomains(session), AUDIT_PATH);
}
export function canProposeSponsorChange(session: AdminSession | null): session is AdminSession {
  return session?.role === "superadmin" && session.authorities.includes("platform_a2_proposal_create") && hasAuditRoute(session);
}

export function isSponsorPermissionDenied(error: unknown) {
  const status = error instanceof UsersRequestError ? usersErrorStatus(error)
    : error instanceof Error && "status" in error ? error.status === 200 && "apiCode" in error ? error.apiCode : error.status
    : undefined;
  return status === 401 || status === 403 || error instanceof Error && error.message === "ADMIN_PERMISSION_DENIED";
}

function actor(adminId: number | undefined) {
  const { isAuthenticated, logoutPending, session } = useAdminAuth.getState();
  if (!isAuthenticated || logoutPending || !session || session.adminId !== adminId || !hasAuditRoute(session)) {
    throw new Error("ADMIN_PERMISSION_DENIED");
  }
  return session;
}

// Keep enough information to explain a pending ticket while its queue entry is visible.
// The server remains responsible for enforcing the object locks.
const knownSponsorTickets = new Map<number, Map<string, KnownSponsorTicket>>();
export function listKnownSponsorTickets(adminId: number | undefined) {
  return [...(adminId === undefined ? [] : knownSponsorTickets.get(adminId)?.values() ?? [])];
}

function rememberSponsorTicket(adminId: number, operationId: string, ...userNos: string[]) {
  const tickets = knownSponsorTickets.get(adminId) ?? new Map<string, KnownSponsorTicket>();
  const lockedUserNos = [...new Set([...(tickets.get(operationId)?.lockedUserNos ?? []), ...userNos])];
  tickets.set(operationId, { operationId, lockedUserNos });
  knownSponsorTickets.set(adminId, tickets);
}

export async function refreshKnownSponsorTickets(adminId: number | undefined) {
  if (adminId === undefined) return;
  const tickets = knownSponsorTickets.get(adminId);
  if (!tickets?.size) return;
  try {
    actor(adminId);
    const overview = await fetchA2Operations({ status: "pending", operationCode: SPONSOR_OP }, true);
    actor(adminId);
    if (overview.operationQueueInvalidCount) return;
    const pending = new Map(overview.operationQueue.filter(item => item.operationCode === SPONSOR_OP && item.status === "pending")
      .map(item => [item.id, item]));
    for (const id of tickets.keys()) {
      const ticket = pending.get(id);
      if (!ticket) {
        tickets.delete(id);
      } else if (ticket.sponsorChangeSnapshot) {
        const { subject, newSponsor } = ticket.sponsorChangeSnapshot.preview;
        rememberSponsorTicket(adminId, id, subject.userNo, newSponsor.userNo);
      }
    }
  } catch (error) {
    // 一次读取不完整不能证明工单已结束。失去权限时仍立即清空。
    if (isSponsorPermissionDenied(error)) tickets.clear();
  }
}

const sponsorCommands = createPendingMutationStore<SponsorPendingRecord>({
  storageKey: "nexion-admin-c1-sponsor-change-v1",
  retainExpiredRecords: true,
  isValidRecord: record => !!record?.request?.command?.params
    && record.fingerprint === record.subject?.userNo
    && record.request.obj === record.subject.userNo
    && typeof record.subject.nickname === "string"
    && typeof record.newSponsor?.userNo === "string" && typeof record.newSponsor.nickname === "string"
    && typeof record.reason === "string" && record.reason === record.request.reason
    && typeof record.request.operator === "string"
    && record.request.command.domain === "C" && record.request.command.op === SPONSOR_OP
    && record.request.command.params.subjectUserNo === record.subject.userNo
    && record.request.command.params.newSponsorUserNo === record.newSponsor.userNo
    && typeof record.request.command.params.previewVersion === "string"
    && (record.findInput === undefined || !!record.findInput && ["REFERRAL_CODE", "USER_NO", "PHONE"].includes(record.findInput.by)
      && typeof record.findInput.value === "string" && typeof record.findInput.country === "string"),
});
export const listSponsorPending = () => sponsorCommands.list();
const forget = (record: SponsorPendingRecord) => sponsorCommands.forget(record.fingerprint, record.commandKey);

const recovery = createPendingRecovery(sponsorCommands, {
  capability: () => "receipt",
  canReplay: record => !record.ticketSeen && canProposeSponsorChange(useAdminAuth.getState().session)
    && useAdminAuth.getState().session?.adminId === record.commandOwnerId,
  hasApproval: record => Boolean(record.ticketSeen),
  explicitRejectionCode,
});

export function sponsorReplayRejection(record: SponsorPendingRecord) {
  const code = recovery.state(record).replayRejection;
  return code ? { code, message: displayAdminError(code) } : undefined;
}

function sponsorRequest(preview: SponsorPreview, reason: string, session: AdminSession): Proposal {
  const def = findHighOp(SPONSOR_OP);
  // An INCOMPLETE preview has no version and is never submittable.
  if (!def || preview.previewVersion === null) throw new Error("C1_SPONSOR_RESPONSE_INVALID");
  const ctx = {
    subjectUserNo: preview.subject.userNo,
    newSponsorUserNo: preview.newSponsor.userNo,
    previewVersion: preview.previewVersion,
  };
  return {
    action: def.action, obj: ctx.subjectUserNo,
    beforeValue: preview.oldSponsor ? `${preview.oldSponsor.nickname} ${preview.oldSponsor.userNo}` : "无邀请人",
    afterValue: `${preview.newSponsor.nickname} ${ctx.newSponsorUserNo}`,
    operator: session.operator || session.username, operatorRole: roleLabel(session.role),
    type: def.type, amplifies: false, sos: false, roleGate: def.gateLabel,
    reason, sourceDomain: "C1", command: def.buildCommand(ctx),
  };
}

function rememberSeenTicket(record: SponsorPendingRecord, ticket: A2OperationRow) {
  if (!ticket.mine || ticket.obj !== record.subject.userNo || ticket.operationCode !== SPONSOR_OP
    || record.ticketSeen && record.ticketSeen !== ticket.id) throw new Error("C1_SPONSOR_RESPONSE_INVALID");
  const seen = { ...record, ticketSeen: ticket.id, ticketSeenTerminal: ticket.status !== "pending" };
  sponsorCommands.remember(record.fingerprint, record.commandKey, seen);
  return seen;
}

function lockedOutcome(details: unknown, record: SponsorPendingRecord, adminId: number): SponsorSubmitOutcome {
  if (details == null) return { kind: "pending" };
  if (details && typeof details === "object" && !Array.isArray(details)) {
    const { lockedRole, lockedUserNo, pendingOperationId } = details as Record<string, unknown>;
    if ((lockedRole === "SUBJECT" && lockedUserNo === record.subject.userNo
        || lockedRole === "NEW_SPONSOR" && lockedUserNo === record.newSponsor.userNo)
      && typeof pendingOperationId === "string" && pendingOperationId.trim()) {
      const userNo = lockedRole === "SUBJECT" ? record.subject.userNo : record.newSponsor.userNo;
      rememberSponsorTicket(adminId, pendingOperationId, userNo);
      return { kind: "pending", lock: { role: lockedRole, operationId: pendingOperationId, lockedUserNo: userNo } };
    }
  }
  throw new Error("C1_SPONSOR_RESPONSE_INVALID");
}

export async function submitSponsorChange(preview: SponsorPreview, reason: string, findInput: SponsorFindInput, adminId: number | undefined): Promise<SponsorSubmitOutcome> {
  const session = actor(adminId);
  if (!canProposeSponsorChange(session)) throw new Error("ADMIN_PERMISSION_DENIED");
  if (preview.completeness !== "COMPLETE") throw new Error("C1_SPONSOR_RESPONSE_INVALID");
  const { subject, newSponsor } = preview;
  if (sponsorCommands.list().some(record => [record.subject.userNo, record.newSponsor.userNo].some(userNo =>
    userNo === subject.userNo || userNo === newSponsor.userNo))) throw new Error("PENDING_REPLAY_BLOCKED");

  const fingerprint = subject.userNo;
  const commandKey = createA2CommandKey("c1-sponsor");
  sponsorCommands.remember(fingerprint, commandKey, {
    reason, request: sponsorRequest(preview, reason, session), findInput,
    subject: { userNo: subject.userNo, nickname: subject.nickname },
    newSponsor: { userNo: newSponsor.userNo, nickname: newSponsor.nickname },
  });
  const record = sponsorCommands.list().find(item => item.commandKey === commandKey);
  if (!record || !sponsorCommands.isDurablyStored(fingerprint, commandKey)) {
    sponsorCommands.forget(fingerprint, commandKey);
    throw new Error("C1_SPONSOR_STORAGE_UNAVAILABLE");
  }

  let ticket: A2OperationRow;
  try {
    ticket = await createA2OperationProposal(record.request, commandKey, "proposal");
  } catch (error) {
    const failure = error as { status?: number; backendMessage?: string; details?: unknown } | undefined;
    // A POST permission failure still triggers the shell's permission refresh and leaves the original recoverable.
    if (failure?.status === 401 || failure?.status === 403) return { kind: "unknown", record, permissionDenied: true };
    if (!explicitRejectionCode(error)) return { kind: "unknown", record };
    forget(record);
    if (failure?.status === 409 && failure.backendMessage === "SPONSOR_PREVIEW_STALE") return { kind: "stale" };
    if (failure?.status === 409 && failure.backendMessage === "OBJECT_ALREADY_PENDING") return lockedOutcome(failure.details, record, session.adminId);
    throw error;
  }
  try {
    actor(record.commandOwnerId);
    const seen = rememberSeenTicket(record, ticket);
    const preview = ticket.sponsorChangeSnapshot?.preview;
    if (ticket.status !== "pending" || preview?.subject.userNo !== subject.userNo || preview.newSponsor.userNo !== newSponsor.userNo
      || preview.previewVersion !== record.request.command.params.previewVersion) return { kind: "unknown", record: seen };
    rememberSponsorTicket(session.adminId, ticket.id, subject.userNo, newSponsor.userNo);
    forget(record);
    return { kind: "ok", ticketId: ticket.id };
  } catch {
    return { kind: "unknown", record };
  }
}

export type SponsorQueryState = A2OperationRow["status"] | "stale" | "absent" | "error";
type SponsorLookup = { state: SponsorQueryState; ticket?: A2OperationRow; permissionDenied?: true };

export async function querySponsorProposal(original: SponsorPendingRecord): Promise<SponsorLookup> {
  try {
    const session = actor(original.commandOwnerId);
    const observation = await recovery.query(original, async record => {
      const ticket = await fetchA2ProposalByKey(record.commandKey, true, "metadata");
      actor(record.commandOwnerId);
      if (!ticket) {
        if (record.ticketSeen) throw new Error("C1_SPONSOR_RESPONSE_INVALID");
        return { conclusion: "not-found" } as const;
      }
      rememberSeenTicket(record, ticket);
      if (ticket.status === "pending") {
        rememberSponsorTicket(session.adminId, ticket.id, record.subject.userNo, record.newSponsor.userNo);
      } else {
        knownSponsorTickets.get(session.adminId)?.delete(ticket.id);
      }
      const conclusion = ticket.status === "pending" ? "unknown" : ticket.status === "approved" ? "succeeded" : "not-executed";
      return { conclusion, ticket } as const;
    });
    if (!observation) return { state: "error" };
    if (observation.conclusion === "not-found") return { state: "absent" };
    if (observation.conclusion !== "unknown") recovery.settleFromQuery(original, observation.conclusion);
    const { ticket } = observation;
    const state = ticket.status === "rejected" && ticket.sponsorChangeSnapshot?.staleReasons?.length ? "stale" : ticket.status;
    return { state, ticket };
  } catch {
    return { state: "error" };
  }
}

export async function retrySponsorChange(original: SponsorPendingRecord): Promise<SponsorLookup> {
  try {
    if (!canProposeSponsorChange(actor(original.commandOwnerId))) return { state: "error", permissionDenied: true };
    await recovery.replay(original, async record => {
      const ticket = await createA2OperationProposal(record.request, record.commandKey, "proposal");
      actor(record.commandOwnerId);
      rememberSeenTicket(record, ticket);
    });
    return querySponsorProposal(original);
  } catch (error) {
    return isSponsorPermissionDenied(error) ? { state: "error", permissionDenied: true } : { state: "error" };
  }
}

export function releaseSponsorChange(record: SponsorPendingRecord) {
  try { actor(record.commandOwnerId); }
  catch { return false; }
  if (recovery.releaseRejectedReplay(record)) return true;
  const state = recovery.state(record);
  const current = sponsorCommands.list().find(item => item.commandKey === record.commandKey);
  if (!current || current.ticketSeen || state.busy || state.conclusion !== "not-found" || !isRetryExpired(current)) return false;
  forget(current);
  return true;
}

export function sponsorAuditHref(base: string | null, subjectUserNo?: string, ticketId?: string, terminal = false) {
  if (!base) return null;
  const query = new URLSearchParams({ domain: "C", tab: terminal ? "records" : "pending" });
  if (subjectUserNo) query.set("object", subjectUserNo);
  if (terminal) query.set("list", "history");
  if (ticketId) query.set("ticket", ticketId);
  return `${AUDIT_PATH}?${query}`;
}

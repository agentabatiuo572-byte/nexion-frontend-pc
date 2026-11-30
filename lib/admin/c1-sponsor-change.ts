import {
  createA2CommandKey, createA2OperationProposal, fetchA2Overview, fetchA2ProposalByKey, type A2OperationRow,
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
  findInput?: SponsorFindInput;
}

export type SponsorLock = { operationId: string; role: "SUBJECT" | "NEW_SPONSOR"; lockedUserNo: string };
type KnownSponsorTicket = { operationId: string; lockedUserNos: string[] };

export type SponsorSubmitOutcome =
  | { kind: "ok"; ticketId: string }
  | { kind: "stale" }
  | ({ kind: "pending" } & SponsorLock)
  | { kind: "unknown"; record: SponsorPendingRecord };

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

// These are known pending tickets, including conflicts with another maker. A missing
// queue row does not prove resolution. Keep the lock while navigating within the console.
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
  if (adminId === undefined || !knownSponsorTickets.get(adminId)?.size) return;
  try {
    actor(adminId);
    const overview = await fetchA2Overview({}, true);
    actor(adminId);
    const tickets = knownSponsorTickets.get(adminId);
    for (const item of [...overview.operationQueue, ...overview.operationHistory]) {
      if (item.operationCode !== SPONSOR_OP || !tickets?.has(item.id)) continue;
      const status = "status" in item ? item.status : item.st;
      if (["approved", "rejected", "withdrawn", "expired"].includes(status)) {
        tickets.delete(item.id);
      } else if (status === "pending" && item.sponsorChangeSnapshot) {
        const { subject, newSponsor } = item.sponsorChangeSnapshot.preview;
        rememberSponsorTicket(adminId, item.id, subject.userNo, newSponsor.userNo);
      }
    }
  } catch { /* Keep the known locks if the overview could not confirm a terminal state. */ }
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

function checkTicketIdentity(record: SponsorPendingRecord, ticket: A2OperationRow) {
  if (!ticket.mine || ticket.obj !== record.subject.userNo || ticket.operationCode !== SPONSOR_OP
    || record.ticketSeen && record.ticketSeen !== ticket.id) throw new Error("C1_SPONSOR_RESPONSE_INVALID");
  // Identity by original maker and key is established even if the snapshot is unreadable.
  sponsorCommands.remember(record.fingerprint, record.commandKey, { ...record, ticketSeen: ticket.id });
  const preview = ticket.sponsorChangeSnapshot?.preview;
  if (preview?.subject.userNo !== record.subject.userNo || preview.newSponsor.userNo !== record.newSponsor.userNo
    || preview.previewVersion !== record.request.command.params.previewVersion) throw new Error("C1_SPONSOR_RESPONSE_INVALID");
}

function lockedOutcome(details: unknown, record: SponsorPendingRecord, adminId: number): SponsorSubmitOutcome {
  if (details && typeof details === "object" && !Array.isArray(details)) {
    const { lockedRole, lockedUserNo, pendingOperationId } = details as Record<string, unknown>;
    if ((lockedRole === "SUBJECT" && lockedUserNo === record.subject.userNo
        || lockedRole === "NEW_SPONSOR" && lockedUserNo === record.newSponsor.userNo)
      && typeof pendingOperationId === "string" && pendingOperationId.trim()) {
      const userNo = lockedRole === "SUBJECT" ? record.subject.userNo : record.newSponsor.userNo;
      rememberSponsorTicket(adminId, pendingOperationId, userNo);
      return { kind: "pending", role: lockedRole, operationId: pendingOperationId, lockedUserNo: userNo };
    }
  }
  throw new Error("C1_SPONSOR_RESPONSE_INVALID");
}

export async function submitSponsorChange(preview: SponsorPreview, reason: string, findInput: SponsorFindInput, adminId: number | undefined): Promise<SponsorSubmitOutcome> {
  const session = actor(adminId);
  if (!canProposeSponsorChange(session)) throw new Error("ADMIN_PERMISSION_DENIED");
  if (preview.completeness !== "COMPLETE") throw new Error("C1_SPONSOR_RESPONSE_INVALID");
  const { subject, newSponsor } = preview;
  for (const ticket of listKnownSponsorTickets(adminId)) {
    const locked = ticket.lockedUserNos;
    if (locked.includes(subject.userNo)) return { kind: "pending", role: "SUBJECT", operationId: ticket.operationId, lockedUserNo: subject.userNo };
    if (locked.includes(newSponsor.userNo)) return { kind: "pending", role: "NEW_SPONSOR", operationId: ticket.operationId, lockedUserNo: newSponsor.userNo };
  }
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

  try {
    const ticket = await createA2OperationProposal(record.request, commandKey, "proposal");
    actor(record.commandOwnerId);
    checkTicketIdentity(record, ticket);
    if (ticket.status !== "pending") return { kind: "unknown", record };
    rememberSponsorTicket(session.adminId, ticket.id, subject.userNo, newSponsor.userNo);
    forget(record);
    return { kind: "ok", ticketId: ticket.id };
  } catch (error) {
    const failure = error as { status?: number; backendMessage?: string; details?: unknown };
    if (!explicitRejectionCode(error) && !isSponsorPermissionDenied(error)) {
      return { kind: "unknown", record };
    }
    forget(record);
    if (failure.status === 409 && failure.backendMessage === "SPONSOR_PREVIEW_STALE") return { kind: "stale" };
    if (failure.status === 409 && failure.backendMessage === "OBJECT_ALREADY_PENDING") return lockedOutcome(failure.details, record, session.adminId);
    throw error;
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
      checkTicketIdentity(record, ticket);
      if (ticket.status === "approved" && !ticket.sponsorChangeSnapshot?.result) throw new Error("C1_SPONSOR_RESPONSE_INVALID");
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
      checkTicketIdentity(record, ticket);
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

export function sponsorAuditHref(base: string | null, subjectUserNo: string, ticketId?: string, terminal = false) {
  if (!base) return null;
  const query = new URLSearchParams({ domain: "C", tab: terminal ? "records" : "pending", object: subjectUserNo });
  if (terminal) query.set("list", "history");
  if (ticketId) query.set("ticket", ticketId);
  return `${AUDIT_PATH}?${query}`;
}

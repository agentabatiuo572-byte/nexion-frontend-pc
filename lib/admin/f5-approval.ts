import { activeRecoveryActor, createFProposalRecovery } from "./f-proposal-recovery";
import { A2OutcomeUncertainError, createA2CommandKey, createA2OperationProposal, fetchA2ProposalByKey, isA2OutcomeUncertainError, type A2OperationRow } from "./a2-client";
import { fCommands, type FDomainAttempt } from "./f2-approval";
import { isDeterministicRejection } from "./outcome-classification";
import { hasPersistedPendingCommandOwner, isRetryExpired } from "./pending-mutation-store";
import type { F5CommissionAuditOverview, F5CommissionEvent } from "./f1-client";
import type { ProposeSpec } from "./propose-or-execute";
import { roleLabel } from "../nav/console-nav";
import { acknowledgeFReconfirmation, type FReconfirmationLink } from "./f-reconfirmation";
import { useAdminAuth } from "../store/admin-auth";

/** Facts captured when the existing confirmation opens, never rebuilt from today's row. */
export type F5ConfirmationSnapshot = FReconfirmationLink & {
  name?: string;
  action: "freeze" | "unlock" | "unfreeze" | "reverse" | "reissue" | "suspend" | "resume" | "anomaly";
  row?: F5CommissionEvent;
  rows?: F5CommissionEvent[];
  suspension?: { userId: string; kind: string };
  sigma?: string;
  ratio?: string;
  coolingPolicy?: F5CommissionAuditOverview["coolingPolicy"];
  coverage?: F5CommissionAuditOverview["coverage"];
};

export function f5ConfirmationSlot(snapshot: F5ConfirmationSnapshot) {
  if (snapshot.action === "anomaly") return "f5-anomaly-config";
  if (snapshot.action === "reissue") return "f5-reissue";
  if (snapshot.action === "resume") return `f5-suspension:${String(snapshot.suspension!.userId).replace(/\D/g, "")}`;
  if (snapshot.action === "suspend") return `f5-suspension:${snapshot.row!.userId}`;
  return snapshot.action === "reverse" ? `f5-reverse:${snapshot.row!.id}` : `f-config:${snapshot.row!.auditKey}`;
}

export function listF5Proposals(adminId: number): FDomainAttempt[] {
  return fCommands.list().filter(row => row.spec?.sourceDomain === "F5"
    || /^f5-(?:reverse:|reissue$|suspension:)/.test(row.fingerprint) || /^f-config:F\.commission\.CM-\d+\.status$/.test(row.fingerprint))
    .filter(row => row.adminId === adminId || row.adminId === undefined && hasPersistedPendingCommandOwner(String(adminId)));
}

function actor(adminId: number) {
  const auth = useAdminAuth.getState();
  if (!auth.isAuthenticated || auth.logoutPending || auth.session?.adminId !== adminId) throw new Error("ADMIN_PERMISSION_DENIED");
  return auth.session;
}

export function f5ProposalAuthority(spec: ProposeSpec) {
  return spec.command.op === "f5_commission_reverse" ? "network_f5_commission_reverse"
    : spec.command.op === "f5_commission_reissue" ? "network_f5_commission_reissue"
      : spec.command.op === "f5_commission_suspension" ? "network_f5_commission_suspend"
        : spec.command.params.value === "unlocked" ? "network_f5_commission_release" : "network_f5_commission_freeze";
}

function checkTicket(original: FDomainAttempt, ticket: A2OperationRow) {
  // 111e00cd ticketMetadata returns persisted command.op for every F ticket.
  // Delegated descriptors rewrite action/before/after, but preserve canonical obj.
  if (!ticket.mine || !original.spec || ticket.obj !== original.spec.obj || ticket.operationCode !== original.spec.command.op) {
    throw new A2OutcomeUncertainError("原审批单与保存的操作对不上，请到操作记录核对。", original.commandKey);
  }
}

export const f5ProposalRecovery = createFProposalRecovery<FDomainAttempt>(fCommands, row => {
  const session = activeRecoveryActor(row.adminId, "network_f5_read");
  return !!session && !!row.spec && session.authorities.includes(f5ProposalAuthority(row.spec));
});

export const canRetryF5Proposal = (original: FDomainAttempt) => !f5ProposalRecovery.state(original).replayBlock;

export async function queryF5Proposal(adminId: number, original: FDomainAttempt) {
  actor(adminId);
  return f5ProposalRecovery.queryTicket("F5", original, async record => {
    if (record.adminId !== undefined && record.adminId !== adminId) throw new Error("ADMIN_PERMISSION_DENIED");
    const ticket = await fetchA2ProposalByKey(record.commandKey, true, "f");
    if (!activeRecoveryActor(adminId, "network_f5_read")) throw new Error("ADMIN_PERMISSION_DENIED");
    if (!ticket && (record.received || record.ticket || record.f5TicketId)) throw new A2OutcomeUncertainError("原申请建过单，批没批准还没查到，请继续查询。", record.commandKey);
    if (ticket && record.spec) checkTicket(record, ticket);
    else if (ticket && !ticket.mine) throw new A2OutcomeUncertainError("原审批单发起人对不上，请核对。", record.commandKey);
    return ticket;
  }, (record, ticket) => fCommands.remember(record.fingerprint, record.commandKey, { ...record, f5TicketId: ticket.id, received: true, ticket, absent: false }));
}

function f5Targets(spec: ProposeSpec) {
  return spec.targets ?? (spec.target ? [spec.target] : []);
}

type F5CommissionRef = Pick<F5CommissionEvent, "id"> & Partial<Pick<F5CommissionEvent, "kind" | "settlementNo" | "auditKey">>;

function sameF5Commission(left: F5CommissionRef, right: F5CommissionRef) {
  return left.id === right.id || (
    (left.kind === "direct_purchase" || left.kind === "direct_device_earning") && left.kind === right.kind
    && typeof left.settlementNo === "string" && left.settlementNo.startsWith("DR-") && left.settlementNo.length > 3
    && left.settlementNo === right.settlementNo
  );
}

function f5SnapshotRows(snapshot?: F5ConfirmationSnapshot) {
  return snapshot?.rows ?? (snapshot?.row ? [snapshot.row] : []);
}

function f5CommissionRef(id: string, events: readonly F5CommissionEvent[], savedRows: readonly F5CommissionEvent[]): F5CommissionRef {
  return events.find(row => row.id === id) ?? savedRows.find(row => row.id === id) ?? { id };
}

export function f5ProposalCommissionRows(spec: ProposeSpec, snapshot: F5ConfirmationSnapshot | undefined, events: readonly F5CommissionEvent[]) {
  const savedRows = f5SnapshotRows(snapshot);
  return f5Targets(spec).filter(target => target.domain === "F" && target.type === "commission_event")
    .map(target => f5CommissionRef(target.id, events, savedRows));
}

function f5OriginalCommissionRows(original: FDomainAttempt, events: readonly F5CommissionEvent[]) {
  if (original.spec) return f5ProposalCommissionRows(original.spec, original.f5Snapshot, events);
  return original.f5Snapshot?.action === "suspend" ? [] : f5SnapshotRows(original.f5Snapshot);
}

export function f5OriginalCommissionOverlaps(original: FDomainAttempt, row: F5CommissionRef, events: readonly F5CommissionEvent[]) {
  return f5SnapshotRows(original.f5Snapshot).some(saved => saved.id === row.id)
    || f5OriginalCommissionRows(original, events).some(saved => sameF5Commission(row, saved));
}

export function f5PendingCommissionOverlaps(ticket: A2OperationRow, row: F5CommissionRef, events: readonly F5CommissionEvent[], originals: readonly FDomainAttempt[]) {
  if (ticket.status !== "pending") return false;
  const statusId = /^F\.commission\.(CM-\d+)\.status$/.exec(ticket.obj)?.[1];
  const ids = (statusId ?? ticket.obj).split(",");
  if (ticket.obj === row.auditKey || ids.includes(row.id)) return true;
  if (!["f_commission_status", "f5_commission_reverse", "f5_commission_reissue"].includes(ticket.operationCode ?? "")) return false;
  // A2 exposes the selected event IDs, while F5 reads and the original snapshot carry the group number.
  const saved = originals.find(original => original.ticket?.id === ticket.id || original.f5TicketId === ticket.id);
  const savedRows = f5SnapshotRows(saved?.f5Snapshot);
  return ids.some(id => sameF5Commission(row, f5CommissionRef(id, events, savedRows)));
}

export function f5ProposalOverlaps(original: FDomainAttempt, spec: ProposeSpec, snapshot: F5ConfirmationSnapshot | undefined, events: readonly F5CommissionEvent[]) {
  const exact = original.spec
    ? f5Targets(original.spec).some(left => f5Targets(spec).some(right => left.domain === right.domain && left.type === right.type && left.id === right.id))
    : original.fingerprint === "f5-reissue" && spec.command.op === "f5_commission_reissue"
      || original.fingerprint === `f-config:${spec.obj}` || original.fingerprint === `f5-reverse:${spec.obj}`
      || original.fingerprint === `f5-suspension:${spec.command.params.userId}`;
  if (exact) return true;
  const targets = f5ProposalCommissionRows(spec, snapshot, events);
  return targets.length > 0 && f5OriginalCommissionRows(original, events).some(left => targets.some(right => sameF5Commission(left, right)));
}

export async function sendF5Proposal(adminId: number, slot: string, spec?: ProposeSpec, snapshot?: F5ConfirmationSnapshot, events: readonly F5CommissionEvent[] = []) {
  const current = actor(adminId);
  const originals = listF5Proposals(adminId);
  let original = originals.find(row => row.fingerprint === slot);
  const recovering = !spec;
  if (spec) {
    const conflict = original ?? originals.find(row => f5ProposalOverlaps(row, spec, snapshot, events));
    if (conflict) throw new A2OutcomeUncertainError("请先查询保存的原操作。", conflict.commandKey);
  }
  const intent = spec ?? original?.spec;
  if (!intent) throw new Error("F5_OPERATION_ORIGINAL_INCOMPLETE");
  // F5 delegated proposals require only their business action authority (Guard.canProposeF5).
  if (!current.authorities.includes(f5ProposalAuthority(intent))) throw new Error("ADMIN_PERMISSION_DENIED");
  if (!original) {
    const request = { action: intent.action, obj: intent.obj, beforeValue: intent.before, afterValue: intent.after,
      operator: current.operator || current.username, operatorRole: roleLabel(current.role), type: intent.type,
      amplifies: !!intent.amplifies, sos: !!intent.sos, roleGate: intent.gateLabel, reason: intent.reason, sourceDomain: intent.sourceDomain,
      command: intent.command, target: intent.target, targets: intent.targets };
    const key = createA2CommandKey(slot.split(":")[0]);
    fCommands.remember(slot, key, { adminId, spec: intent, request, f5Snapshot: snapshot, inputFingerprint: JSON.stringify(request), continuedFrom: snapshot?.continuedFrom });
    original = listF5Proposals(adminId).find(row => row.commandKey === key)!;
    if (!fCommands.isDurablyStored(slot, key)) {
      fCommands.forget(slot, key);
      throw new Error("F5_OPERATION_STORAGE_UNAVAILABLE");
    }
  }
  if (isRetryExpired(original)) throw new A2OutcomeUncertainError("原操作已超过 24 小时，只能查询原操作。", original.commandKey);
  if (!original.request || !fCommands.isDurablyStored(slot, original.commandKey)) throw new Error("F5_OPERATION_ORIGINAL_INCOMPLETE");
  if (!original.received && !original.ticket) {
    let ticket: A2OperationRow;
    try {
    const send = (record: FDomainAttempt) => createA2OperationProposal(record.request!, record.commandKey, "proposal");
    ticket = recovering ? await f5ProposalRecovery.replay(original, send) : await send(original);
  }
    catch (error) {
      const failure = error as { httpStatus?: number; apiCode?: number };
      if (!recovering && !isA2OutcomeUncertainError(error)
        && failure.httpStatus !== undefined && isDeterministicRejection(failure.httpStatus, failure.apiCode)) fCommands.forget(slot, original.commandKey);
      throw error;
    }
    fCommands.remember(slot, original.commandKey, { ...original, received: true, ticket: undefined, absent: false });
    checkTicket(original, ticket);
    if (!recovering) {
      fCommands.remember(slot, original.commandKey, { ...original, f5TicketId: ticket.id, received: true, ticket, absent: false });
      acknowledgeFReconfirmation(original);
      return ticket;
    }
    original = { ...original, f5TicketId: ticket.id, received: true };
  }
  // A successful replay proves creation, never today's pending status.
  let ticket: A2OperationRow | null;
  try { ticket = await queryF5Proposal(adminId, original); }
  catch { throw new A2OutcomeUncertainError("原申请建过单，批没批准还没查到，请继续查询。", original.commandKey); }
  if (!ticket) throw new A2OutcomeUncertainError("原申请建过单，批没批准还没查到，请继续查询。", original.commandKey);
  return ticket;
}

export async function releaseF5Proposal(adminId: number, original: FDomainAttempt) {
  actor(adminId);
  if (!f5ProposalRecovery.releaseRejectedReplay(original)) throw new Error("PENDING_RELEASE_BLOCKED");
}

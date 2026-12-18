import { useCallback, useEffect, useRef, useState } from "react";
import { checkFundCommand, fundCommandOrigin, fundCommandResult, fundCommandSettled, fundInvestigationAccess, type FundCommandEvidence, type FundCommandInvestigation, type FundCommandOrigin, type FundInvestigationOutcome } from "./fund-command-investigation";
import {
  A2OutcomeUncertainError,
  A2ProposalReceiptIncompleteError,
  createA2CommandKey,
  createA2OperationProposal,
  fetchA2Operations,
  fetchA2ProposalByKey,
  isA2OutcomeUncertainError,
  type A2OperationRow,
} from "./a2-client";
import { explicitRejectionCode, isExplicitRejection } from "./explicit-rejection";
import { isPermissionDenied } from "./operation-confirm-error";
import { isBCommandRejection } from "./b-command-rejection";
import { createPendingMutationStore, createPendingRecovery, isRetryExpired, type PendingMutationRecord, type PendingMutationStore, type PendingRecoveryState } from "./pending-mutation-store";
import { canCreateRecoveryProposal, canReadOwnRecoveryProposal, currentRecoveryActor, sendRecoveredDraft } from "./abe-recovery-access";
import { roleLabel } from "@/lib/nav/console-nav";
import type { AdminSession } from "@/lib/store/admin-auth";
import type { F4AmbassadorPolicyUpdate } from "./f1-client";
import type { H8Original } from "./h8-reward-mutation";
import type { FDomainAttempt } from "./f2-approval";
import type { B1CommandFacts } from "./b1-commands";
import { isB5ThresholdFacts, type B5ThresholdFacts } from "./b5-commands";
import { fetchD5WithdrawalParams } from "./d-client";
import { displayAdminReadError } from "./error-messages";
import { d5Trc20ReplayBlock } from "./trc20-closed";

export type WithdrawalReplayObservation = { withdrawalStillProcessing?: true };

export const configApprovalAttempts = createPendingMutationStore<PendingMutationRecord & WithdrawalReplayObservation & Partial<FDomainAttempt> & {
  input: string;
  commandOrigin?: FundCommandOrigin;
  withdrawalRequest?: Parameters<typeof createA2OperationProposal>[0];
  withdrawalSubmissionConfirmed?: true;
  bankWithdrawalTicketId?: string;
  bankWithdrawalMissingCheckedAt?: number;
  h8Original?: H8Original;
  h8Ticket?: A2OperationRow;
  h8Acknowledged?: boolean;
  g4Ticket?: A2OperationRow;
  g4Request?: Parameters<typeof createA2OperationProposal>[0];
  b1Request?: Parameters<typeof createA2OperationProposal>[0];
  b1Facts?: B1CommandFacts;
  b1Ticket?: A2OperationRow;
  b1NotFound?: true;
  b5Request?: Parameters<typeof createA2OperationProposal>[0];
  b5Facts?: B5ThresholdFacts;
  b5Ticket?: A2OperationRow;
  b5NotFound?: true;
  bVerifiedNotExecuted?: true;
}>({
  storageKey: "nexion-admin-withdrawal-config-proposals",
  retainExpiredRecords: true,
  isValidRecord: (record) => typeof record.input === "string",
});
const attempts = configApprovalAttempts;

const commands = {
  D5: { domain: "D", op: "d5_withdrawal_limits", type: "withdrawal_limits", action: "放宽提现参数" },
  D7: { domain: "D", op: "d7_payout_vnd_config", type: "payout_vnd_config", action: "放宽越南盾提现参数" },
  B1: { domain: "B", op: "b1_coverage_thresholds", type: "coverage_thresholds", action: "降低兑付覆盖率红线" },
  B5: { domain: "B", op: "b5_bankrun_thresholds", type: "bankrun_thresholds", action: "提高提现压力红线" },
  E2: { domain: "E", op: "e2_task_pricing_change", type: "e2_task_pricing", action: "放宽任务定价配置" },
  F3: { domain: "F", op: "f3_binary_settle", type: "binary_settlement", action: "手动结算团队平衡奖励" },
  F4: { domain: "F", op: "f4_ambassador_policy_change", type: "ambassador_policy", action: "提高区域大使申请预算" },
  G4: { domain: "G", op: "g4_genesis_param", type: "genesis_param", action: "首次配置每日收益比例" },
  H8: { domain: "H", op: "h8_reward_param_change", type: "h8_reward_policy", action: "放宽新人礼与邀请奖励" },
} as const;

export const teamFundApprovalAuthority = { F3: "network_f3_write", F4: "network_f4_pool_fund" } as const;
export type TeamFundApprovalValues = {
  F3: { ownerUserId: number; settlementDate: string };
  F4: F4AmbassadorPolicyUpdate;
};
type ApprovalSource = keyof typeof commands;
type WithdrawalApprovalSource = "D5" | "D7";
type ApprovalValues = TeamFundApprovalValues[keyof TeamFundApprovalValues]
  | (Record<string, unknown> & ({ expectedVersion: number } | { expectedRevision: string }));
type ApprovalScope = { objectId: string; field: string };
export type H8ConfigApprovalInput = [{ key: string; value: string; expectedVersion: number }, string];
export type G4ConfigApprovalInput = [{ paramKey: "dividend"; value: string; decisionRef: string; expectedRevision: string }, string];

export type WithdrawalApprovalReceipt = { commandKey: string; ticket: A2OperationRow };
const TICKET_STATUS_TEXT = { pending: "等另一位超级管理员批准", approved: "已批准", rejected: "已驳回", withdrawn: "已撤回", expired: "已过期" } as const;
export const WITHDRAWAL_CONFIG_READ_FAILED = "当前配置暂时没读到，点「刷新」再看";

function matchesWithdrawalTicket(source: WithdrawalApprovalSource, ticket: A2OperationRow) {
  const { action, op } = commands[source];
  return ticket.obj === "current" && ticket.action === action && (!ticket.operationCode || ticket.operationCode === op);
}

/** 建单回包和原号查询都须核实本人、对象和动作。 */
function requireOwnWithdrawalTicket(source: WithdrawalApprovalSource, ticket: A2OperationRow, commandKey: string) {
  if (!ticket.mine || !matchesWithdrawalTicket(source, ticket)) {
    throw new A2OutcomeUncertainError("查到的审批单和原申请对不上，请继续核对。", commandKey);
  }
  return ticket;
}

async function fetchOwnWithdrawalApproval(source: WithdrawalApprovalSource, commandKey: string) {
  const ticket = await fetchA2ProposalByKey(commandKey, true, "a");
  return ticket && requireOwnWithdrawalTicket(source, ticket, commandKey);
}

type SavedWithdrawalReceipt = { source: WithdrawalApprovalSource; commandKey: string; ticketId: string };
type OwnWithdrawalApproval = {
  storageKey: string;
  receipt: SavedWithdrawalReceipt;
  ticket: A2OperationRow | null;
  checking: boolean;
  queueReadId: number;
};
type WithdrawalApprovalQueue = {
  adminId?: number;
  readId: number;
  state: "loading" | "ready" | "failed";
  rows: A2OperationRow[];
  retrying?: boolean;
  /** 读取失败的原因：回包缺字段时写数据不完整（ST-37），其余按读取口吻（ST-34）。 */
  error?: string;
};
export type PendingWithdrawalRow = Pick<A2OperationRow, "id">
  & Partial<Pick<A2OperationRow, "operator" | "operatorIdentity" | "ts" | "rawTs" | "before" | "after" | "withdrawalChanges">>;
const EMPTY_WITHDRAWAL_QUEUE: WithdrawalApprovalQueue = { readId: 0, state: "loading", rows: [] };
const WITHDRAWAL_APPROVAL_PENDING = "等另一位超级管理员批准，批准前参数不变。";

function readSavedWithdrawalReceipt(key: string, source: WithdrawalApprovalSource): SavedWithdrawalReceipt | null {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(key) ?? "null");
    if (stored?.source === source && typeof stored.commandKey === "string" && stored.commandKey
      && typeof stored.ticketId === "string" && stored.ticketId) return stored;
  } catch { /* 页面仍可显示本次成功的回执。 */ }
  return null;
}

function saveWithdrawalReceipt(key: string, receipt: SavedWithdrawalReceipt | null) {
  try {
    if (receipt) window.sessionStorage.setItem(key, JSON.stringify(receipt));
    else window.sessionStorage.removeItem(key);
  } catch { /* 回执存储失败不改变建单结果。 */ }
}

/** 原号查到就覆盖同号行。查不到时只有完整列表可以解除本人的放宽限制。 */
function resolveWithdrawalApprovals(queue: WithdrawalApprovalQueue, own: OwnWithdrawalApproval | null, canReadQueue: boolean) {
  const queueKnown = queue.state === "ready";
  const ownId = own?.receipt.ticketId;
  const ticket = own?.ticket;
  const terminal = ticket && ticket.status !== "pending" ? ticket : null;
  // 终态提示可以继续显示，只有同一次读取确认的终态能压掉旧队列行。
  const terminalThisRead = !!terminal && own?.queueReadId === queue.readId;
  const rows = queue.rows.flatMap(row => {
    if (row.id !== ownId) return [row];
    if (terminal) return terminalThisRead ? [] : [row];
    if (!ticket && !queueKnown) return [];
    return [ticket ?? row];
  });
  const listed = rows.some(row => row.id === ownId);
  const checking = !!own?.checking && !listed;
  const stale = !!own && !ticket && !own.checking && !queueKnown;
  const pendingRows: PendingWithdrawalRow[] = [...rows];
  if (ownId && !listed && (ticket?.status === "pending" || checking || stale)) {
    pendingRows.push(ticket ?? { id: ownId });
  }
  const hasPending = pendingRows.length > 0;
  const queueRowStale = (id: string) => !queueKnown && (id !== ticket?.id || !!terminal);
  const staleRows = rows.some(row => queueRowStale(row.id));
  const pendingTitle = checking ? "正在加载放宽单状态…"
    : stale ? "放宽单的最新状态没读到，先按等批准处理"
      : staleRows ? "待批列表正在刷新，部分记录来自上次加载" : `有 ${pendingRows.length} 项放宽等批准`;
  const ownNotice = terminal
    ? `放宽单 ${terminal.id} ${TICKET_STATUS_TEXT[terminal.status]}${terminal.status === "approved" ? "，当前值以这页读到的为准。" : "，这张单没有生效。"}`
    : ownId && (listed || pendingRows.some(row => row.id === ownId))
      ? checking ? `正在加载放宽单 ${ownId} 的状态…`
        : stale ? `放宽单 ${ownId} 的最新状态没读到，先按等批准处理，点「刷新」再读。`
          : `放宽单 ${ownId} 已提交，${WITHDRAWAL_APPROVAL_PENDING}${queueKnown ? "" : "点「刷新」看最新状态。"}`
      : null;
  const pendingBlock = "已有放宽等批准，批准、驳回或撤回后才能再提交";
  const blockReason = ticket?.status === "pending" ? pendingBlock
    : own?.checking ? "正在加载放宽单状态，读到后再提交放宽"
      : stale ? "放宽单的最新状态没读到，点「刷新」读到后再提交"
        : canReadQueue && !queueKnown
          ? queue.state === "failed" ? "待批列表加载失败，重试后再提交放宽" : "正在加载待批列表，读到后再提交放宽"
          : hasPending ? pendingBlock : undefined;
  const pendingOnTighten = pendingRows[0];
  return {
    rows, pendingRows, ownId, queueKnown, terminal, checking, stale, pendingTitle, ownNotice, blockReason, queueRowStale,
    showOwnNotice: !!ownNotice && (!!terminal || !listed),
    pendingDetail: checking ? "" : stale ? "点「刷新」再读。" : "批准前当前值不变。",
    queueLine: WITHDRAWAL_APPROVAL_PENDING,
    pendingOnTighten,
    pendingUnverified: !!pendingOnTighten && (checking || stale || queueRowStale(pendingOnTighten.id)),
  };
}

export function useWithdrawalApprovals(source: WithdrawalApprovalSource, adminId: number | undefined, authorities: readonly string[], refreshTick?: number) {
  const canReadQueue = authorities.includes("platform_a2_read");
  const canReadOwn = canReadOwnRecoveryProposal(authorities);
  const storageKey = adminId === undefined ? "" : `nexion-admin-withdrawal-approval-receipt:${adminId}:${source}`;
  const [queue, setQueue] = useState(EMPTY_WITHDRAWAL_QUEUE);
  const [ownState, setOwn] = useState<OwnWithdrawalApproval | null>(null);
  const own = ownState?.storageKey === storageKey ? ownState : null;
  const readSeq = useRef(0);
  const queueSeq = useRef(0);

  const loadQueue = useCallback(async () => {
    if (!canReadQueue || adminId === undefined) return;
    const seq = ++queueSeq.current;
    setQueue(current => ({
      adminId, readId: seq, state: "loading",
      rows: source === "D7" && current.adminId === adminId ? current.rows : [],
      retrying: current.adminId === adminId && (current.state === "failed" || current.retrying),
      error: current.adminId === adminId && (current.state === "failed" || current.retrying) ? current.error : undefined,
    }));
    try {
      // 旧提现单可能没有操作码，保留按原动作识别的路径。
      const overview = await fetchA2Operations({ domain: "D", status: "pending", objectId: "current" }, true);
      if (overview.operationQueueInvalidCount) throw new Error("A2_APPROVAL_QUEUE_INCOMPLETE");
      if (seq !== queueSeq.current) return;
      setQueue({ adminId, readId: seq, state: "ready", rows: overview.operationQueue.filter(row => row.status === "pending" && matchesWithdrawalTicket(source, row)) });
    } catch (cause) {
      // F2_APPROVAL_RESPONSE_INVALID：回包没有待批列表；A2_APPROVAL_QUEUE_INCOMPLETE：有的行缺字段。
      const incomplete = cause instanceof Error && ["A2_APPROVAL_QUEUE_INCOMPLETE", "F2_APPROVAL_RESPONSE_INVALID"].includes(cause.message);
      if (seq === queueSeq.current) setQueue({ adminId, readId: seq, state: "failed", rows: [],
        error: incomplete ? "收到的数据不完整，已停止显示。" : displayAdminReadError(cause) });
    }
  }, [adminId, canReadQueue, source]);

  const readOwn = useCallback(async (receipt: SavedWithdrawalReceipt) => {
    const seq = ++readSeq.current;
    const queueReadId = queueSeq.current;
    setOwn({ storageKey, receipt, ticket: null, checking: canReadOwn, queueReadId });
    if (!canReadOwn) return;
    const found = await fetchOwnWithdrawalApproval(source, receipt.commandKey).catch(() => null);
    if (seq !== readSeq.current) return;
    const ticket = found?.id === receipt.ticketId ? found : null;
    if (ticket && ticket.status !== "pending") saveWithdrawalReceipt(storageKey, null);
    setOwn({ storageKey, receipt, ticket, checking: false, queueReadId });
  }, [canReadOwn, source, storageKey]);

  useEffect(() => {
    void loadQueue();
    return () => { queueSeq.current += 1; };
  }, [loadQueue]);
  useEffect(() => {
    const saved = storageKey ? readSavedWithdrawalReceipt(storageKey, source) : null;
    if (saved) void readOwn(saved);
    return () => { readSeq.current += 1; };
  }, [readOwn, source, storageKey]);

  const registerReceipt = (result: WithdrawalApprovalReceipt) => {
    if (!storageKey) return;
    const receipt = { source, commandKey: result.commandKey, ticketId: result.ticket.id };
    readSeq.current += 1;
    saveWithdrawalReceipt(storageKey, result.ticket.status === "pending" ? receipt : null);
    void loadQueue();
    setOwn({ storageKey, receipt, ticket: result.ticket, checking: false, queueReadId: queueSeq.current });
  };
  const refreshApprovals = useCallback(() => {
    void loadQueue();
    if (own && (!own.ticket || own.ticket.status === "pending")) void readOwn(own.receipt);
  }, [loadQueue, own, readOwn]);
  const lastRefresh = useRef(refreshTick);
  useEffect(() => {
    if (lastRefresh.current === refreshTick) return;
    lastRefresh.current = refreshTick;
    refreshApprovals();
  }, [refreshTick, refreshApprovals]);
  const visibleQueue = canReadQueue && queue.adminId === adminId ? queue : EMPTY_WITHDRAWAL_QUEUE;
  return {
    ...resolveWithdrawalApprovals(visibleQueue, own, canReadQueue), queueState: visibleQueue.state, queueRetrying: !!visibleQueue.retrying, queueError: visibleQueue.error,
    loadQueue, registerReceipt, refreshApprovals,
  };
}

function approvalSlot(sourceDomain: keyof typeof commands, adminId: string | number, scope?: ApprovalScope) {
  return scope ? `${adminId}:${sourceDomain}:${scope.objectId}:${scope.field}` : `${adminId}:${sourceDomain}`;
}

export function withdrawalApprovalDisabledReason(authorities: readonly string[]) {
  if (!canCreateRecoveryProposal(authorities)) {
    return "当前账号缺少发起审批的权限。";
  }
}

export function canManageD7Approval(authorities: readonly string[], values: ApprovalValues) {
  return authorities.includes("finance_d7_manage")
    && (!("forceInverted" in values) || values.forceInverted !== true || authorities.includes("finance_d7_force_inverted"));
}

export function pendingConfigApproval(sourceDomain: keyof typeof commands, adminId: string | number, scope?: ApprovalScope) {
  const slot = approvalSlot(sourceDomain, adminId, scope);
  return attempts.list().find((record) => record.fingerprint === slot);
}

/** 只删当前标签页这一条原命令。 */
export function releaseConfigApproval(sourceDomain: keyof typeof commands, adminId: string | number, commandKey: string, scope?: ApprovalScope) {
  attempts.forget(approvalSlot(sourceDomain, adminId, scope), commandKey);
}

export function g4FirstDividendRejectionSnapshot(adminId: number, commandKey: string) {
  const original = pendingConfigApproval("G4", adminId);
  return original?.commandKey === commandKey && !original.g4Ticket ? original.replayRejection : undefined;
}

export function releaseRejectedG4FirstDividend(adminId: number, commandKey: string) {
  if (!g4FirstDividendRejectionSnapshot(adminId, commandKey)) return false;
  releaseConfigApproval("G4", adminId, commandKey);
  return !pendingConfigApproval("G4", adminId);
}

export function releaseWithdrawalApproval(sourceDomain: WithdrawalApprovalSource, adminId: number, commandKey: string,
  proposal: WithdrawalProposalLookup | undefined, outcome: FundInvestigationOutcome | undefined, busy: boolean,
) {
  const record = pendingConfigApproval(sourceDomain, adminId);
  if (record?.commandKey !== commandKey || record.withdrawalSubmissionConfirmed) return false;
  if (!record.replayRejection) {
    const actor = currentRecoveryActor(adminId);
    if (!actor || !canReadOwnRecoveryProposal(actor.authorities)
      || !canReleaseExpiredWithdrawalApproval(record, proposal, outcome, busy)) return false;
  }
  releaseConfigApproval(sourceDomain, adminId, commandKey);
  return true;
}

/** H8 uses this existing store instance so other domains' in-flight approvals stay intact. */
export function storeH8ConfigApproval(adminId: number, field: string, commandKey: string, extra: {
  input: string; h8Original?: H8Original; h8Ticket?: A2OperationRow; h8Acknowledged?: boolean;
}, storageErrorCode: string) {
  const slot = approvalSlot("H8", adminId, { objectId: "current", field });
  attempts.remember(slot, commandKey, extra);
  if (!attempts.isDurablyStored(slot, commandKey)) throw new Error(storageErrorCode);
  let stored: typeof extra;
  try {
    stored = JSON.parse(window.sessionStorage.getItem("nexion-admin-withdrawal-config-proposals")!)[commandKey];
  } catch {
    throw new Error(storageErrorCode);
  }
  if (Object.entries(extra).some(([key, value]) => JSON.stringify(stored[key as keyof typeof extra]) !== JSON.stringify(value))) {
    throw new Error(storageErrorCode);
  }
}

type ThresholdApprovalValues = {
  B1: { expectedVersion: number; redlinePct: number; healthyPct: number };
  B5: { expectedVersion: number; yellowPct: number; redPct: number };
};

type ConfigAttempt = ReturnType<typeof attempts.list>[number];

/** 已知仍在执行时，读取失败和刷新都不能恢复重试资格。 */
export function rememberWithdrawalProcessing<T extends PendingMutationRecord & WithdrawalReplayObservation>(
  store: PendingMutationStore<T>, record: T, receipt: FundCommandInvestigation | null,
) {
  const processing = receipt?.originalStatus === "PROCESSING" || fundCommandResult(receipt) === "PROCESSING";
  if (processing === !!record.withdrawalStillProcessing || !processing && receipt?.originalStatus === "UNKNOWN") return;
  store.remember(record.fingerprint, record.commandKey, { ...record, withdrawalStillProcessing: processing ? true : undefined });
}

export const WITHDRAWAL_COMMAND_PROCESSING = {
  tone: "progress", label: "还在执行", line: "上次查询显示仍在处理，请稍后查询原操作。",
} as const;
export const WITHDRAWAL_SUBMISSION_CONFIRMED = {
  tone: "progress",
  label: "审批已提交",
  line: "审批单号暂时没读到。继续查询原操作，核对审批单号和状态。",
} as const;

export const WITHDRAWAL_REPLAY_QUERY_REQUIRED = "先查询原操作，查到结论后才能决定是否按原操作重试。";
export const WITHDRAWAL_REPLAY_RESEND = "按原操作重试会重发原内容，已成功的不会重复执行。";

/** 直接写只在尚未查询或查询失败时阻止重试，查到的回执按原有规则处理。 */
export function withdrawalReplayQueryBlock(outcome: FundInvestigationOutcome | undefined, canInvestigate: boolean) {
  if (!canInvestigate) return undefined;
  if (!outcome) return WITHDRAWAL_REPLAY_QUERY_REQUIRED;
  if ("error" in outcome) return withdrawalReplayReadError(outcome.error);
}

/** 放宽须先按原号明确查不到审批单；能读命令回执的账号还要先查过一次（读失败不算）。查到回执后不另外挡：已建单、处理中由各自的标记挡，其余按原号重试取回当时的结果。 */
export function withdrawalApprovalReplayQueryBlock(outcome: FundInvestigationOutcome | undefined, canInvestigate: boolean, proposalMissing: boolean) {
  if (!proposalMissing && !(canInvestigate && outcome && "error" in outcome)) {
    return "先查询原操作，确认查不到原审批单后才能按原操作重试。";
  }
  return withdrawalReplayQueryBlock(outcome, canInvestigate);
}

export function withdrawalReplayReadError(error: string) {
  return `查询没有成功：${error.replace(/[。！]+$/, "")}。请再点「查询原操作」。`;
}

/** 有回执时交给通用状态显示；没有回执时说明当前的查询或重试路径。 */
export function withdrawalDirectRecoveryStatus(outcome: FundInvestigationOutcome | undefined, options: {
  canInvestigate: boolean; expired: boolean; processing?: true; retryDisabled?: string;
}) {
  if (outcome && "error" in outcome) return {
    tone: "danger" as const, label: options.expired ? "已过期" : "查询失败",
    line: `${options.expired ? "已超过 24 小时，不能再重试。" : ""}${withdrawalReplayReadError(outcome.error)}`,
  };
  if (outcome && "receipt" in outcome && outcome.receipt) return undefined;
  if (options.processing) return WITHDRAWAL_COMMAND_PROCESSING;
  if (options.expired || outcome) return undefined;
  if (!options.retryDisabled && !options.canInvestigate) {
    return { tone: "warn" as const, label: "结果未知", line: WITHDRAWAL_REPLAY_RESEND };
  }
  if (options.retryDisabled === WITHDRAWAL_REPLAY_QUERY_REQUIRED) {
    return { tone: "warn" as const, label: "结果未知", line: WITHDRAWAL_REPLAY_QUERY_REQUIRED };
  }
}

/** 「查询原操作」里按原号查审批单这一路的结论，和通用核查分开记：查无，或没查成（带原因）。 */
export type WithdrawalProposalLookup = { state: "missing"; commandKey: string; checkedAt: number } | { state: "failed"; reason: string };

/** OP-153：过期后的严格查无才可解除。通用核查可读时，须先排除仍未了结或已建单的回执。 */
export function canReleaseExpiredWithdrawalApproval(record: ConfigAttempt, proposal: WithdrawalProposalLookup | undefined,
  outcome: FundInvestigationOutcome | undefined, busy: boolean,
) {
  if (busy || record.withdrawalSubmissionConfirmed || record.withdrawalStillProcessing || !isRetryExpired(record)
    || proposal?.state !== "missing" || proposal.commandKey !== record.commandKey || proposal.checkedAt < record.expiresAt) return false;
  if (!outcome) return !fundInvestigationAccess(record).canRead;
  if ("error" in outcome) return false;
  const { receipt } = outcome;
  // 建单命令记为失败不与查无冲突。解除的依据仍是过期后的原号查单。
  return receipt === null || receipt.originalStatus === "FAILED" && receipt.investigation?.conclusion !== "SUCCEEDED";
}

/** 只读：按原号查本人的放宽单。查到就解除本页记录；查无、读取失败、回包不完整或对不上原申请都留着记录，没查成的原因交给页面常显（ST-34、ST-37）。 */
export async function lookupWithdrawalApproval(source: WithdrawalApprovalSource, session: AdminSession) {
  const previous = pendingConfigApproval(source, session.adminId);
  if (!previous) return null;
  if (!canReadOwnRecoveryProposal(session.authorities)) return { state: "failed", reason: "这个账号查不了原审批单" } as const;
  let ticket: A2OperationRow | null;
  try {
    ticket = await fetchOwnWithdrawalApproval(source, previous.commandKey);
  } catch (cause) {
    // fetchA2ProposalByKey 对缺字段的单抛「提交结果不完整」；对不上本人、对象或动作时抛结果未知。
    const reason = isA2OutcomeUncertainError(cause) ? "查到的审批单和原申请对不上"
      : cause instanceof A2ProposalReceiptIncompleteError ? "收到的数据不完整"
        : displayAdminReadError(cause).replace(/[。！]+$/, "");
    return { state: "failed", reason } as const;
  }
  if (!ticket) return { state: "missing", commandKey: previous.commandKey, checkedAt: Date.now() } as const;
  attempts.forget(previous.fingerprint, previous.commandKey);
  return { state: "found", result: { ticket, commandKey: previous.commandKey, acknowledgement: `已找到原审批单 ${ticket.id} · ${TICKET_STATUS_TEXT[ticket.status]}` } } as const;
}

/** 放宽行查询后的结论：按原号查单没查成时常显这一路的失败和下一步，不因为通用核查查无就写没有查到；两路都查无才交给共用面板的「没有查到」。过期时主句先写不能重试（OP-93、OP-153）。 */
export function withdrawalApprovalLookupStatus(proposal: WithdrawalProposalLookup | undefined, outcome: FundInvestigationOutcome | undefined, expired: boolean, submitted?: boolean) {
  // 通用核查已证实建单：「审批已提交」是已知事实，这次查单没成的原因同时常显，两路谁也不盖谁。
  if (submitted) {
    const lookupFailed = proposal?.state === "failed" ? `查审批单没有成功：${proposal.reason}。请再点「查询原操作」。` : "";
    return { ...WITHDRAWAL_SUBMISSION_CONFIRMED,
      line: `${lookupFailed && expired ? "已超过 24 小时，不能再重试。" : ""}${WITHDRAWAL_SUBMISSION_CONFIRMED.line}${lookupFailed}` };
  }
  const failure = proposal?.state === "failed" ? `查审批单没有成功：${proposal.reason}。请再点「查询原操作」。`
    : outcome && "error" in outcome ? withdrawalReplayReadError(outcome.error) : undefined;
  if (failure) return { tone: "danger" as const, label: expired ? "已过期" : "查询失败", line: `${expired ? "已超过 24 小时，不能再重试。" : ""}${failure}` };
}

/** 通用命令回执证明已建单时，仍须用原号查审批单本身。 */
export async function checkWithdrawalApprovalCommand(record: ConfigAttempt, evidence?: FundCommandEvidence) {
  // 只有放宽单核查认「审批建单成功、回执没有业务码」这一种回执（后端 A2 建单只存审批单本体）。
  const receipt = await checkFundCommand(record, evidence, { acceptA2ProposalCreated: true });
  const submitted = record.withdrawalSubmissionConfirmed || fundCommandResult(receipt) === "SUCCEEDED";
  if (submitted && !record.withdrawalSubmissionConfirmed) {
    attempts.remember(record.fingerprint, record.commandKey, { ...record, withdrawalSubmissionConfirmed: true });
  } else if (!submitted && !fundCommandSettled(receipt)) {
    rememberWithdrawalProcessing(attempts, record, receipt);
  }
  return { receipt, settled: !submitted && fundCommandSettled(receipt) };
}

export function pendingThresholdConfigApproval<T extends keyof ThresholdApprovalValues>(source: T, adminId: string | number) {
  const slot = approvalSlot(source, adminId);
  const record = attempts.list().find(row => row.fingerprint === slot && !row.bVerifiedNotExecuted);
  return record && readThresholdAttempt(source, record);
}

export function thresholdRecoveryDrafts<T extends keyof ThresholdApprovalValues>(source: T, adminId: number) {
  const slot = approvalSlot(source, adminId);
  return attempts.list().filter(row => row.fingerprint === slot && row.bVerifiedNotExecuted).map(row => readThresholdAttempt(source, row));
}

export function discardThresholdRecoveryDraft(source: "B1" | "B5", adminId: number, commandKey: string) {
  const draft = thresholdRecoveryDrafts(source, adminId).find(row => row.commandKey === commandKey);
  if (draft) attempts.forget(draft.fingerprint, draft.commandKey);
}

function readThresholdAttempt<T extends keyof ThresholdApprovalValues>(source: T, record: ConfigAttempt) {
  const input: unknown = JSON.parse(record.input);
  const fields = source === "B1" ? ["expectedVersion", "redlinePct", "healthyPct"] : ["expectedVersion", "yellowPct", "redPct"];
  if (!Array.isArray(input) || typeof input[1] !== "string" || !input[0] || typeof input[0] !== "object"
    || !fields.every((key) => typeof input[0][key] === "number" && Number.isFinite(input[0][key]))) {
    throw new Error("原审批内容不完整，请到操作记录核对。");
  }
  if (source === "B1" && record.b1Request) {
    const request = record.b1Request;
    if (request.action !== "降低兑付覆盖率红线" || request.sourceDomain !== "B1" || request.obj !== "current"
      || request.command?.domain !== "B" || request.command.op !== "b1_coverage_thresholds"
      || request.target?.domain !== "B" || request.target.type !== "coverage_thresholds" || request.target.id !== "current"
      || request.type !== "fund" || request.amplifies !== true || request.sos !== false || request.roleGate !== "超管"
      || typeof request.operator !== "string" || typeof request.operatorRole !== "string"
      || JSON.stringify([request.command.params.values, request.reason]) !== record.input) {
      throw new Error("原审批内容不完整，请到操作记录核对。");
    }
  }
  if (source === "B1" && record.b1Facts && (typeof record.b1Facts.valuationReliable !== "boolean" || typeof record.b1Facts.redlineBreached !== "boolean"
    || ![record.b1Facts.reserveUsd, record.b1Facts.coverageRatio, record.b1Facts.redlinePct, record.b1Facts.healthyPct].every(Number.isFinite)
    || record.b1Facts.thresholdVersion !== null && !Number.isSafeInteger(record.b1Facts.thresholdVersion))) {
    throw new Error("原审批内容不完整，请到操作记录核对。");
  }
  if (source === "B5" && record.b5Request) {
    const request = record.b5Request;
    if (request.sourceDomain !== "B5" || request.obj !== "current" || request.action !== "提高提现压力红线"
      || request.command?.domain !== "B" || request.command.op !== "b5_bankrun_thresholds"
      || request.target?.domain !== "B" || request.target.type !== "bankrun_thresholds" || request.target.id !== "current"
      || typeof request.operator !== "string" || typeof request.operatorRole !== "string" || request.type !== "fund"
      || request.amplifies !== true || request.sos !== false || request.roleGate !== "超管"
      || JSON.stringify([request.command.params.values, request.reason]) !== record.input) {
      throw new Error("原审批内容不完整，请到操作记录核对。");
    }
  }
  if (source === "B5" && record.b5Facts && !isB5ThresholdFacts(record.b5Facts)) {
    throw new Error("原审批内容不完整，请到操作记录核对。");
  }
  return { ...record, values: input[0] as ThresholdApprovalValues[T], reason: input[1] };
}

const thresholdReadAuthority = { B1: "overview_b1_read", B5: "overview_b5_read" } as const;
const thresholdWriteAuthority = { B1: "overview_b1_redline_write", B5: "overview_b5_threshold_write" } as const;

export const bThresholdRecovery = createPendingRecovery(attempts, {
  capability: () => "receipt",
  explicitRejectionCode,
  canReplay: record => {
    const [id, source] = record.fingerprint.split(":");
    if (source !== "B1" && source !== "B5") return false;
    const rights = currentRecoveryActor(id)?.authorities ?? [];
    const original = pendingThresholdConfigApproval(source, id);
    const request = source === "B1" ? original?.b1Request : original?.b5Request;
    return !!request && original?.commandKey === record.commandKey && !original.received
      && !original.b1Ticket && !original.b5Ticket && rights.includes(thresholdReadAuthority[source])
      && rights.includes(thresholdWriteAuthority[source]);
  },
});

export function canReleaseExpiredB5Approval(record: ConfigAttempt, state: PendingRecoveryState) {
  return !record.received && !record.b5Ticket && !state.busy && state.expired
    && state.notFoundAt !== undefined && state.notFoundAt >= state.expiresAt;
}

/** R1-提案过期：收到原号的明确查无后，仅清除本标签页的记录。 */
export function releaseB5ThresholdApproval(actorId: number, commandKey: string) {
  const record = pendingThresholdConfigApproval("B5", actorId);
  if (!record || record.commandKey !== commandKey) return false;
  if (!canReleaseExpiredB5Approval(record, bThresholdRecovery.state(record))) return bThresholdRecovery.releaseRejectedReplay(record);
  attempts.forget(record.fingerprint, record.commandKey);
  return true;
}

async function submitThresholdApproval<T, S extends "B1" | "B5">(
  source: S,
  session: AdminSession,
  values: ThresholdApprovalValues[S],
  reason: string,
  readActive: () => Promise<T>,
  mode: "new" | "query" | "retry",
  facts?: B1CommandFacts | B5ThresholdFacts,
  draftKey?: string,
) {
  const slot = approvalSlot(source, session.adminId);
  const previous = pendingThresholdConfigApproval(source, session.adminId);
  if (mode !== "new" && !previous) return null;
  if (mode === "new" && previous) throw new A2OutcomeUncertainError("请先查询原审批单。", previous.commandKey);
  const spec = commands[source];
  const key = previous?.commandKey ?? createA2CommandKey(spec.op);
  const read = (original: NonNullable<ReturnType<typeof pendingConfigApproval>>) => bThresholdRecovery.query(original, async saved => {
    const ticket = await fetchA2ProposalByKey(key, true, source === "B5" ? "metadata" : false);
    if (ticket && (ticket.mine !== true || ticket.obj !== "current" || ticket.action !== spec.action
      || ticket.operationCode !== spec.op || !["pending", "approved", "rejected", "withdrawn", "expired"].includes(ticket.status))) {
      throw new A2OutcomeUncertainError("查到的审批单和原申请对不上，请继续核对。", key);
    }
    if (!ticket && (saved.received || saved.b1Ticket || saved.b5Ticket)) {
      throw new A2OutcomeUncertainError("批没批准还没查到，请继续查询原审批单。", key);
    }
    return { ticket, conclusion: !ticket ? "not-found" : ticket.status === "pending" ? "unknown"
      : ticket.status === "approved" ? "succeeded" : "rejected" } as const;
  });
  let original = previous;
  if (!original) {
    const rights = currentRecoveryActor(session.adminId)?.authorities ?? [];
    if (!rights.includes(thresholdReadAuthority[source]) || !rights.includes(thresholdWriteAuthority[source])) throw new Error("FORBIDDEN");
    const request = {
      action: spec.action, obj: "current", beforeValue: "—", afterValue: "—",
      operator: session.operator || session.username, operatorRole: roleLabel(session.role),
      type: "fund" as const, amplifies: true, sos: false, roleGate: "超管", reason, sourceDomain: source,
      command: { domain: "B", op: spec.op, params: { values } },
      target: { domain: "B", type: spec.type, id: "current" },
    };
    attempts.remember(slot, key, source === "B1"
      ? { input: JSON.stringify([values, reason]), b1Request: request, b1Facts: facts as B1CommandFacts | undefined }
      : { input: JSON.stringify([values, reason]), b5Request: request, b5Facts: facts as B5ThresholdFacts | undefined });
    original = pendingThresholdConfigApproval(source, session.adminId);
    if (original?.commandKey !== key || !attempts.isDurablyStored(slot, key)) {
      attempts.forget(slot, key);
      throw new Error("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");
    }
  }
  if (mode !== "query") {
    const post = (saved: ConfigAttempt) => {
      const request = source === "B1" ? saved.b1Request : saved.b5Request;
      if (!request) throw new Error("原审批内容不完整，请到操作记录核对。");
      return createA2OperationProposal(request, saved.commandKey, true);
    };
    if (mode === "retry" && (original.received || original.b1Ticket || original.b5Ticket)) {
      mode = "query";
    } else {
      const saved = original;
      await sendRecoveredDraft(async () => {
        try {
          await (mode === "retry" ? bThresholdRecovery.replay(saved, post) : post(saved));
        } catch (error) {
          if (mode === "new" && isBCommandRejection(error, false)) attempts.forget(slot, key);
          throw error;
        }
      }, () => attempts.isDurablyStored(slot, key), mode === "new" && draftKey
        ? () => discardThresholdRecoveryDraft(source, session.adminId, draftKey) : undefined);
      attempts.remember(slot, key, { ...original, received: true });
    }
  }
  const result = await read(original);
  if (!result?.ticket) return null;
  const { ticket } = result;
  attempts.remember(slot, key, { ...original, received: true, ...(source === "B1" ? { b1Ticket: ticket } : { b5Ticket: ticket }),
    bVerifiedNotExecuted: result.conclusion === "rejected" ? true : undefined });
  let active: T | null = null;
  let activeReadFailed = false;
  try { active = await readActive(); }
  catch { activeReadFailed = true; }
  if (!activeReadFailed && result.conclusion === "succeeded") bThresholdRecovery.settleFromQuery(original, "succeeded");
  return { active, activeReadFailed, ticket, acknowledgement: ticket.status === "pending"
    ? `已提交，等待审批后执行 · 审批单 ${ticket.id}${activeReadFailed ? "；数据没读到，暂不能再改" : ""}`
    : `审批单 ${ticket.id} 已登记，请在操作记录查看处理结果${activeReadFailed ? "；数据没读到，暂不能再改" : ""}` };
}

export function submitB1ThresholdApproval<T>(session: AdminSession, values: ThresholdApprovalValues["B1"], reason: string,
  readActive: () => Promise<T>, mode: "new" | "query" | "retry", facts?: B1CommandFacts, draftKey?: string) {
  return submitThresholdApproval("B1", session, values, reason, readActive, mode, facts, draftKey);
}

export function submitB5ThresholdApproval<T>(session: AdminSession, values: ThresholdApprovalValues["B5"], reason: string,
  readActive: () => Promise<T>, mode: "new" | "query" | "retry", facts?: B5ThresholdFacts, draftKey?: string) {
  return submitThresholdApproval("B5", session, values, reason, readActive, mode, facts, draftKey);
}

export function configApprovalOriginalInput(sourceDomain: "H8", input: string): H8ConfigApprovalInput;
export function configApprovalOriginalInput(sourceDomain: "G4", input: string): G4ConfigApprovalInput;
export function configApprovalOriginalInput(sourceDomain: ApprovalSource, input: string): [ApprovalValues, string];
export function configApprovalOriginalInput(sourceDomain: ApprovalSource, input: string): [ApprovalValues, string] {
  const original: unknown = JSON.parse(input);
  if (!Array.isArray(original) || typeof original[1] !== "string"
    || (sourceDomain === "F3" ? !Number.isSafeInteger(original[0]?.ownerUserId) || typeof original[0]?.settlementDate !== "string"
      : sourceDomain === "F4" ? !Number.isSafeInteger(original[0]?.expectedRevision)
      : sourceDomain === "D5" ? !Number.isSafeInteger(original[0]?.expectedVersion)
      : sourceDomain === "H8" ? !Number.isSafeInteger(original[0]?.expectedVersion)
        || typeof original[0]?.key !== "string" || typeof original[0]?.value !== "string"
      : sourceDomain === "G4" ? original[0]?.paramKey !== "dividend" || typeof original[0]?.value !== "string"
        || typeof original[0]?.decisionRef !== "string" || !/^[0-9a-f]{64}$/.test(original[0]?.expectedRevision)
      : sourceDomain === "D7" ? !Number.isSafeInteger(original[0]?.expectedVersion)
      : typeof original[0]?.expectedRevision !== "string")) {
    throw new Error("原审批申请不完整，请到操作记录核对。");
  }
  return original as [ApprovalValues, string];
}

async function submitConfigApprovalTicket(
  sourceDomain: ApprovalSource,
  session: AdminSession,
  values: ApprovalValues | null,
  reason: string,
  mode: boolean | "retry-original" = false,
  scope?: ApprovalScope,
) {
  const { domain, action, op, type } = commands[sourceDomain];
  const withdrawalApproval = sourceDomain === "D5" || sourceDomain === "D7";
  const slot = approvalSlot(sourceDomain, session.adminId, scope);
  const lookupOnly = mode === true;
  const previous = pendingConfigApproval(sourceDomain, session.adminId, scope);
  if (lookupOnly && !previous) return null;
  if (mode === "retry-original") {
    if (!previous) throw new Error("原审批申请已处理，请刷新页面后重新操作。");
    if (withdrawalApproval && previous.withdrawalSubmissionConfirmed) throw new Error("审批已提交，请继续查询原审批单。");
    if (withdrawalApproval && previous.withdrawalStillProcessing) throw new Error("原请求仍在处理，请继续查询原操作。");
    if (withdrawalApproval && previous.replayRejection) throw new Error("重试已被拒绝，请核实后解除。");
    [values, reason] = configApprovalOriginalInput(sourceDomain, previous.input);
  }
  if (sourceDomain === "G4" && previous?.replayRejection && !lookupOnly) {
    throw new Error("重试已被拒绝，请核实后解除。");
  }
  const input = JSON.stringify([values, reason]);
  const key = previous?.commandKey ?? createA2CommandKey(op);
  if (sourceDomain === "G4" && previous?.g4Request) {
    const saved = previous.g4Request;
    if (saved.sourceDomain !== "G4" || saved.obj !== "dividend" || saved.command?.domain !== "G" || saved.command.op !== op
      || saved.target?.domain !== "G" || saved.target.type !== "genesis_param" || saved.target.id !== "dividend"
      || typeof saved.operator !== "string" || typeof saved.operatorRole !== "string"
      || JSON.stringify([saved.command.params, saved.reason]) !== previous.input) {
      throw new A2OutcomeUncertainError("原日分红请求不完整，请保留原记录并核对原审批单。", key);
    }
  }
  const objectId = values && sourceDomain === "F3" && "ownerUserId" in values && "settlementDate" in values
    ? `${values.ownerUserId}:${values.settlementDate}`
    : sourceDomain === "F4" ? "default" : sourceDomain === "G4" ? "dividend" : scope?.objectId ?? "current";
  const proposal = withdrawalApproval && previous?.withdrawalRequest ? previous.withdrawalRequest : sourceDomain === "G4" && previous?.g4Request ? previous.g4Request : values ? {
    action, obj: objectId, beforeValue: "—", afterValue: "—",
    operator: session.operator || session.username, operatorRole: roleLabel(session.role),
    type: "fund" as const, amplifies: true, sos: false, roleGate: "超管", reason, sourceDomain,
    command: { domain, op, params: sourceDomain === "G4" ? { ...values } : { values } },
    target: { domain, type, id: objectId },
  } : undefined;
  if (!previous) {
    attempts.remember(slot, key, { input, ...(sourceDomain === "G4" ? { g4Request: proposal } : {}),
      ...(withdrawalApproval ? { withdrawalRequest: proposal,
        commandOrigin: fundCommandOrigin("POST", "/api/admin/platform/audit/operations", sourceDomain === "D5" ? "finance_d5_read" : "finance_d7_read") } : {}) });
    if (!attempts.isDurablyStored(slot, key)) {
      attempts.forget(slot, key);
      throw new Error("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");
    }
  }

  let ticket;
  let canClearOnRejection = !previous;
  try {
    // 发起人也能按命令号查自己发起的单（后端 A2AccessPolicy.requireProposalReader、WithdrawalConfigApproval.canReadOwnProposal）。
    if (previous && (domain === "B" || domain === "F" || sourceDomain === "E2" || sourceDomain === "G4" || sourceDomain === "H8"
      || canReadOwnRecoveryProposal(session.authorities))) {
      try {
        // 只有 A2_PROPOSAL_NOT_FOUND 才算没有原单；OPERATION_RESULT_UNKNOWN 这类 404 说明不了，按查询失败保留原命令。
        ticket = await (withdrawalApproval ? fetchOwnWithdrawalApproval(sourceDomain, key) : fetchA2ProposalByKey(key, true));
      } catch {
        throw new A2OutcomeUncertainError("暂时无法查询原审批单。", key);
      }
      canClearOnRejection = ticket === null;
    }
    if (sourceDomain === "G4" && previous?.g4Ticket && !ticket) throw new A2OutcomeUncertainError("暂未查到已收录的原审批单，请继续核对，不能重新提交。", key);
    if (sourceDomain === "G4" && lookupOnly && !ticket) return null;
    if (previous && !ticket && (previous.expiresAt <= Date.now() || sourceDomain === "G4" && Date.now() < previous.createdAt)) {
      throw new A2OutcomeUncertainError("原审批申请已过期，还没查到结果。请到操作记录核对，不要重复提交。", key);
    }
    if (lookupOnly && !ticket) return null;
    if (previous && previous.input !== input && !ticket) {
      throw new A2OutcomeUncertainError("请用原配置和原理由核对这张申请，或在操作记录中查询。", key);
    }
    if (!ticket) {
      if (!proposal) throw new Error("请填写完整后提交。");
      if (withdrawalApproval && previous) {
        const actor = currentRecoveryActor(session.adminId);
        if (!actor || !canCreateRecoveryProposal(actor.authorities)
          || sourceDomain === "D7" && (!values || !canManageD7Approval(actor.authorities, values)) || !canClearOnRejection) {
          throw new Error("当前不能重试，请核对发起权限和原审批单。");
        }
      }
      if (sourceDomain === "D5" && previous) {
        const original = proposal.command.params.values;
        if (!original || typeof original !== "object" || JSON.stringify([original, proposal.reason]) !== previous.input) {
          throw new A2OutcomeUncertainError("原审批申请不完整，请到操作记录核对。", key);
        }
        const originalValues = original as Record<string, unknown>;
        if (d5Trc20ReplayBlock(originalValues, null)) {
          const active = await fetchD5WithdrawalParams().catch(() => null);
          const block = d5Trc20ReplayBlock(originalValues, active);
          if (block) throw new A2OutcomeUncertainError(block, key);
        }
      }
      // 放宽单的回包缺本人、对象、动作或状态时不算建单成功：原命令留着，按原号再查（ST-37）。
      ticket = await createA2OperationProposal(proposal, key, true, withdrawalApproval);
      if (withdrawalApproval) requireOwnWithdrawalTicket(sourceDomain, ticket, key);
    }
  } catch (error) {
    if (error instanceof Error && "backendMessage" in error
        && ["IDEMPOTENCY_REQUEST_IN_PROGRESS", "IDEMPOTENCY_RESULT_UNKNOWN", "IDEMPOTENCY_KEY_PAYLOAD_MISMATCH"].includes(String(error.backendMessage))) {
      throw new A2OutcomeUncertainError("原请求还没有结果，请稍后查询。", key);
    }
    if (withdrawalApproval) {
      const rejection = explicitRejectionCode(error);
      if (rejection) {
        if (previous) attempts.markReplayRejected(slot, key, rejection);
        else attempts.forget(slot, key);
      }
      else if (!previous && !isA2OutcomeUncertainError(error) && !isPermissionDenied(error)) {
        throw new A2OutcomeUncertainError("提交结果未知，请到操作记录里核对。", key);
      }
    } else if (sourceDomain === "G4" && canClearOnRejection) {
      const rejection = explicitRejectionCode(error);
      if (rejection && previous) attempts.markReplayRejected(slot, key, rejection);
      else if (rejection) attempts.forget(slot, key);
    } else if (canClearOnRejection && (previous ? isExplicitRejection(error) : !isA2OutcomeUncertainError(error))) {
      attempts.forget(slot, key);
    }
    throw error;
  }

  if (sourceDomain === "G4") {
    // AuditReplayBusinessPermissionGuard.validateProposalContext canonicalizes
    // all dividend tickets; OpsAuditCenterService.ticketMetadata adds no G4 code.
    if (ticket.mine !== true || ticket.obj !== "dividend" || ticket.action !== "批准创世分红操作"
      || ticket.operationCode && ticket.operationCode !== op) {
      throw new A2OutcomeUncertainError("查到的审批单和原日分红申请对不上，请继续核对。", key);
    }
    attempts.remember(slot, key, { input: previous?.input ?? input, g4Ticket: ticket, g4Request: proposal });
  }
  if (withdrawalApproval) attempts.forget(slot, key);
  return {
    ticket,
    commandKey: key,
    // 放宽单的发起人不一定看得到操作记录，查到的状态直接写出来。
    acknowledgement: previous && lookupOnly && withdrawalApproval
      ? `已找到原审批单 ${ticket.id} · ${TICKET_STATUS_TEXT[ticket.status]}`
      : previous && lookupOnly && domain === "F"
      ? `已找到原审批单 ${ticket.id}${ticket.status === "pending" ? " · 等待另一位超级管理员批准" : " · 请在操作记录查看处理结果"}`
      : previous && previous.input !== input
      ? `已找到原审批单 ${ticket.id}，本次输入未提交。请核对当前配置后重新操作。`
      : ticket.status === "pending"
        ? `已提交，等待审批后执行 · 审批单 ${ticket.id}`
        : `审批单 ${ticket.id} 已登记，请在操作记录查看处理结果`,
  };
}

export async function submitConfigApproval<T>(
  source: Exclude<ApprovalSource, WithdrawalApprovalSource>, session: AdminSession, values: ApprovalValues | null, reason: string,
  readActive: () => Promise<T>, mode: boolean | "retry-original" = false, scope?: ApprovalScope,
) {
  const result = await submitConfigApprovalTicket(source, session, values, reason, mode, scope);
  if (!result) return null;
  let active: T;
  try {
    active = await readActive();
  } catch {
    throw new A2OutcomeUncertainError(`审批单 ${result.ticket.id} 已登记，当前配置回读失败。请保持当前输入并重试核对。`, result.commandKey);
  }
  if (source !== "G4" || result.ticket.status !== "pending") {
    attempts.forget(approvalSlot(source, session.adminId, scope), result.commandKey);
  }
  return { ...result, active };
}

/** An authoritative ticket settles the original before the page reads its current configuration. */
export function submitWithdrawalConfigApproval(
  source: WithdrawalApprovalSource, session: AdminSession, values: ApprovalValues | null, reason: string, mode: boolean | "retry-original" = false,
) {
  return submitConfigApprovalTicket(source, session, values, reason, mode);
}

export const BANK_WITHDRAW_ENABLE_OP = "d7_payout_vnd_channel_enable";
const BANK_WITHDRAW_ENABLE_ACTION = "开放银行卡提现";
const bankWithdrawalSlot = (owner: number) => `D7|${owner}|bank-withdraw-channel`;

export function pendingBankWithdrawalEnable(owner: number) {
  return attempts.list().find(row => row.fingerprint === bankWithdrawalSlot(owner));
}

export function canProposeBankWithdrawalEnable(authorities: readonly string[]) {
  return authorities.includes("finance_d7_channel_toggle") && authorities.includes("platform_a2_proposal_create");
}

function acceptBankWithdrawalTicket(slot: string, key: string, ticket: A2OperationRow) {
  if (!ticket.mine || ticket.obj !== "current" || ticket.operationCode !== BANK_WITHDRAW_ENABLE_OP) {
    throw new A2OutcomeUncertainError("查到的审批单和原申请对不上，请继续核对。", key);
  }
  if (ticket.status === "pending") {
    attempts.updateMetadata(slot, key, {
      withdrawalSubmissionConfirmed: true, bankWithdrawalTicketId: ticket.id, bankWithdrawalMissingCheckedAt: undefined,
    });
  } else attempts.forget(slot, key);
  return ticket;
}

export async function queryBankWithdrawalEnable(owner: number, key: string) {
  const actor = currentRecoveryActor(owner);
  const original = pendingBankWithdrawalEnable(owner);
  if (!actor || !canReadOwnRecoveryProposal(actor.authorities) || original?.commandKey !== key) {
    throw new Error("请先查询原提案。");
  }
  const started = Date.now();
  attempts.updateMetadata(original.fingerprint, key, { bankWithdrawalMissingCheckedAt: undefined });
  const ticket = await fetchA2ProposalByKey(key, true, "a");
  if (ticket) return acceptBankWithdrawalTicket(original.fingerprint, key, ticket);
  if (!original.withdrawalSubmissionConfirmed) {
    attempts.updateMetadata(original.fingerprint, key, { bankWithdrawalMissingCheckedAt: started });
  }
  return null;
}

export function bankWithdrawalEnableRelease(owner: number, key: string): "rejected" | "expired" | undefined {
  const actor = currentRecoveryActor(owner);
  const original = pendingBankWithdrawalEnable(owner);
  if (!actor || original?.commandKey !== key || original.withdrawalSubmissionConfirmed) return;
  if (original.replayRejection) return "rejected";
  if (canReadOwnRecoveryProposal(actor.authorities) && isRetryExpired(original)
    && original.bankWithdrawalMissingCheckedAt !== undefined && original.bankWithdrawalMissingCheckedAt >= original.expiresAt) return "expired";
}

export function releaseBankWithdrawalEnable(owner: number, key: string) {
  if (bankWithdrawalEnableRelease(owner, key)) attempts.forget(bankWithdrawalSlot(owner), key);
}

export async function submitBankWithdrawalEnable(session: AdminSession, expectedVersion: number, reason: string, missingCommandKey?: string) {
  const actor = currentRecoveryActor(session.adminId);
  if (!actor || !canProposeBankWithdrawalEnable(actor.authorities)) throw new Error("当前账号不能提交这项审批。");
  const slot = bankWithdrawalSlot(session.adminId);
  const original = pendingBankWithdrawalEnable(session.adminId);
  if (original && (missingCommandKey !== original.commandKey || isRetryExpired(original) || original.withdrawalSubmissionConfirmed
      || original.replayRejection || original.bankWithdrawalMissingCheckedAt === undefined
      || !attempts.isDurablyStored(slot, original.commandKey))) {
    throw new Error("请先查询原提案。");
  }
  const key = original?.commandKey ?? createA2CommandKey(BANK_WITHDRAW_ENABLE_OP);
  const proposal = original?.withdrawalRequest ?? {
    action: BANK_WITHDRAW_ENABLE_ACTION, obj: "current", beforeValue: "关", afterValue: "开",
    operator: actor.operator || actor.username, operatorRole: roleLabel(actor.role),
    type: "fund" as const, amplifies: true, sos: false, roleGate: "超管", reason, sourceDomain: "D7",
    command: { domain: "D", op: BANK_WITHDRAW_ENABLE_OP, params: { values: { enabled: true, expectedValue: false, expectedVersion } } },
    target: { domain: "D", type: "payout_vnd_channel", id: "current" },
  };
  if (original ? !original.withdrawalRequest : !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw new Error("开关版本无效，请刷新后再试。");
  }
  if (!original) {
    attempts.remember(slot, key, { input: JSON.stringify(proposal), withdrawalRequest: proposal,
      commandOrigin: fundCommandOrigin("POST", "/api/admin/platform/audit/operations", "finance_d7_read") });
    if (!attempts.isDurablyStored(slot, key)) {
      attempts.forget(slot, key);
      throw new Error("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");
    }
  } else {
    attempts.updateMetadata(slot, key, { bankWithdrawalMissingCheckedAt: undefined });
  }
  try {
    const ticket = await createA2OperationProposal(proposal, key, "proposal");
    return acceptBankWithdrawalTicket(slot, key, ticket);
  } catch (error) {
    const rejection = explicitRejectionCode(error);
    if (rejection) {
      if (original) attempts.markReplayRejected(slot, key, rejection);
      else attempts.forget(slot, key);
    }
    if (rejection || isPermissionDenied(error) || isA2OutcomeUncertainError(error)) throw error;
    throw new A2OutcomeUncertainError("暂时无法查询原审批单。", key);
  }
}

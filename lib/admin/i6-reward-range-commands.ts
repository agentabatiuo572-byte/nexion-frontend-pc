/**
 * 单课奖励范围（B154）的两条写路径：收紧直接 PATCH、放宽走 A2 提案 i7_course_reward_range_adjust。
 * 两条共用一个占用（同一 fingerprint），发送前把发起人、原 key、原 body 和范围对象存好（OP-92），存不了就不发。
 * 直接修改按 OP-95 乙档：结果未知时只在幂等有效期内原样重发，成功体两界精确等于所提值、revision = expectedRevision + 1 才算成功；
 * 放宽按甲档：按原 key 查原票，明确 404 才允许按原操作重试（OP-93）。不进课程的 hi 记录集合（PLAN §3c #8、§3b 13）。
 */
import { createPendingMutationStore, createPendingRecovery, isRetryExpired, RETRY_EXPIRED_TEXT, type PendingMutationRecord } from "./pending-mutation-store";
import { createA2CommandKey, fetchA2ProposalByKey, type A2OperationRow, type A2Overview } from "./a2-client";
import { explicitRejectionCode, isExplicitRejection } from "./explicit-rejection";
import { isDeterministicRejection, isIdempotencyOutcomeOpen, OutcomeUnknownError } from "./outcome-classification";
import { formatAdminApiError, guardedFetch } from "./error-messages";
import { findHighOp } from "./high-ops-registry";
import { roleLabel } from "@/lib/nav/console-nav";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { i6DecimalCompare } from "./i6-amount";
import { parseI6Json, parseI6RewardRange, quoteRangeBounds } from "./i6-learning-contract";
import type { TutorialRewardRange } from "./i-client";

export const RANGE_SCOPE = "I/learning_reward_range/active";
export const RANGE_OP = "i7_course_reward_range_adjust";
export type RangeBounds = { min: string; max: string };
export type RangeCommand = PendingMutationRecord & {
  owner: number;
  kind: "direct" | "proposal";
  from: RangeBounds;
  to: RangeBounds;
  expectedRevision: number;
  reason: string;
  /** 发出去的原样字节；重试只发这一份（OP-94）。 */
  body: string;
  receiptKnown?: boolean;
  ticketId?: string;
  ticketStatus?: A2OperationRow["status"];
};
/** 超出新范围的课程，服务端四字段原样（§3c #1、§3d #5）。 */
export type RangeOutsideCourse = { courseId: string; title: string; version: string; rewardNex: string };
/** 范围命令被明确拒绝：带后端码；超出课程时带清单（缺清单时 courses 为 undefined）。 */
export class RangeRejectedError extends Error {
  /** 共用恢复分类器（explicitRejectionCode）按 reasonCode / backendMessage 认明确拒绝，重发被拒时才记得下拒绝码（OP-93 第 8 条）。 */
  readonly reasonCode: string;
  readonly backendMessage: string;
  constructor(message: string, readonly code: string, readonly status: number, readonly courses?: RangeOutsideCourse[]) {
    super(message); this.name = "RangeRejectedError"; this.reasonCode = code; this.backendMessage = code;
  }
}

const bounds = (value: unknown): value is RangeBounds => !!value && typeof value === "object"
  && typeof (value as RangeBounds).min === "string" && typeof (value as RangeBounds).max === "string";
const store = createPendingMutationStore<RangeCommand>({
  storageKey: "nexion-admin-i6-reward-range-v1", retainExpiredRecords: true,
  isValidRecord: r => Number.isSafeInteger(r.owner) && (r.kind === "direct" || r.kind === "proposal") && bounds(r.from) && bounds(r.to)
    && Number.isSafeInteger(r.expectedRevision) && r.expectedRevision >= 0 && typeof r.reason === "string" && typeof r.body === "string",
});

/** 当前登录人的范围记录（含已过期，供查询和人工核对）。 */
export function pendingRangeCommand(): RangeCommand | undefined {
  const owner = useAdminAuth.getState().session?.adminId;
  return store.list().find(r => r.owner === owner);
}

// 范围是固定对象。锁独立于草稿和本人的命令，随标签页保留。
const RANGE_LOCK_KEY = "nexion-admin-i6-reward-range-lock-v1";
type RangeLock = { ticketId?: string };
let memoryLock: RangeLock | null = null;
export function knownRangeLock(): RangeLock | null {
  if (typeof window === "undefined") return null;
  try {
    const id = window.sessionStorage.getItem(RANGE_LOCK_KEY);
    return id === null ? memoryLock : { ticketId: id || undefined };
  } catch { return memoryLock; }
}
export function rememberRangeLock(ticketId?: string) {
  const lock = knownRangeLock();
  memoryLock = { ticketId: lock?.ticketId ?? ticketId };
  try { window.sessionStorage.setItem(RANGE_LOCK_KEY, memoryLock.ticketId ?? ""); } catch { /* 保留在本标签页内存 */ }
}
export function clearRangeLock(ticketId: string | undefined) {
  if (knownRangeLock()?.ticketId !== ticketId) return;
  memoryLock = null;
  try { window.sessionStorage.removeItem(RANGE_LOCK_KEY); } catch { /* 同上 */ }
}

export type RangeTicketResult = Pick<A2OperationRow, "id" | "status" | "approvalFailureReason">;

/** 队列带对象，处理历史只带操作码。历史只用已绑定这个范围对象的票号核对。 */
export function rangeTerminalInOverview(overview: Pick<A2Overview, "operationQueue" | "operationHistory"> | undefined, ticketId: string | undefined) {
  if (!overview || !ticketId) return;
  const terminal = (status?: string): status is Exclude<A2OperationRow["status"], "pending"> =>
    status === "approved" || status === "rejected" || status === "withdrawn" || status === "expired";
  const row = overview.operationQueue.find(ticket => ticket.id === ticketId && ticket.operationCode === RANGE_OP && ticket.obj === "active");
  const history = overview.operationHistory.find(item => item.id === ticketId && item.operationCode === RANGE_OP && terminal(item.st));
  if (row && terminal(row.rawStatus)) return { ticket: row, history };
  if (history && terminal(history.st)) {
    return { ticket: { id: ticketId, status: history.st, approvalFailureReason: history.note?.split(" · 复核失败:")[1] }, history };
  }
}

/** 按精确权限码判断，不按角色名（OP-130）。 */
const hasAuthority = (code: string) => !!useAdminAuth.getState().session?.authorities.includes(code);
export const canProposeRange = () => ["platform_a2_write", "platform_a2_proposal_create"].some(hasAuthority);
/** 同一原账号、有调奖权（放宽再要提案权）才能重发；查询不受这条限制。 */
export function rangeCommandPermission(record: RangeCommand): string | undefined {
  const auth = useAdminAuth.getState(), session = auth.session;
  if (!auth.isAuthenticated || auth.logoutPending || !session || record.owner !== session.adminId) return "登录已失效，请重新登录后核对原操作。";
  if (!hasAuthority("content_i7_course_reward_adjust") || record.kind === "proposal" && !canProposeRange()) return "当前账号没有原操作所需权限，请查询原操作。";
  return undefined;
}

/** 环境门、理由规则、权限的拒绝发生在执行之前，不能证明原操作没执行，原记录保留。 */
const KEEP_ON_REPLAY = /^(LEARNING_ACCEPTANCE_PRODUCTION_MUTATION_FORBIDDEN|REASON_|IDEMPOTENCY_KEY_REQUIRED|FORBIDDEN|UNAUTHORIZED|A2_PROPOSAL_FORBIDDEN|PERMISSION)/;
export const rangeRecovery = createPendingRecovery({ ...store, list: () => { const row = pendingRangeCommand(); return row ? [row] : []; } }, {
  capability: record => record.kind === "direct" ? "replay" : "receipt",
  hasApproval: record => !!record.receiptKnown,
  canReplay: record => !record.receiptKnown && !rangeCommandPermission(record),
  explicitRejectionCode: error => { const code = explicitRejectionCode(error); return code && !KEEP_ON_REPLAY.test(code) ? code : undefined; },
});

/** 名字带 OutcomeUnknownError，共用确认框才走结果未知分支（显示 outcomeMessage、锁理由、按原操作重试）。 */
const uncertain = (message: string, commandKey: string) => Object.assign(new OutcomeUnknownError(message), { commandKey, name: "OutcomeUnknownError" });
type Envelope = { code: number; message?: string; data?: unknown };

async function send(record: RangeCommand, retry: boolean): Promise<Envelope> {
  if (isRetryExpired(record)) throw new Error(RETRY_EXPIRED_TEXT);
  const permission = rangeCommandPermission(record);
  if (permission) throw new Error(permission);
  if (!store.isDurablyStored(record.fingerprint, record.commandKey)) throw new Error("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");
  const direct = record.kind === "direct";
  let response: Response, envelope: Envelope;
  try {
    response = await guardedFetch(direct ? "/api/admin/content/i18n-learning/reward-range" : "/api/admin/platform/audit/operations", {
      method: direct ? "PATCH" : "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", "Idempotency-Key": record.commandKey }, body: record.body });
    const text = await response.text();
    // 成功体的两界和超出清单的奖励都是 BigDecimal，先保原文再解析。
    envelope = (direct ? parseI6Json(text.replace(/("data"\s*:\s*\{[^{}]*\})/, quoteRangeBounds)) : JSON.parse(text)) as Envelope;
  } catch { throw uncertain("结果未知，请查询原操作。", record.commandKey); }
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope) || !Number.isInteger(envelope.code)
    || envelope.message !== undefined && typeof envelope.message !== "string") throw uncertain("原操作的返回内容无法核实，请保留记录并查询原操作。", record.commandKey);
  const unknown = response.headers.get("X-Nexion-Upstream-Outcome") === "unknown" || isIdempotencyOutcomeOpen(envelope.message);
  if (response.ok && envelope.code === 0 && !unknown) return envelope;
  const status = response.ok && envelope.code >= 400 && envelope.code < 500 ? envelope.code : response.status;
  const code = envelope.message ?? "";
  const failure = Object.assign(new Error(formatAdminApiError(envelope.message, direct ? `CONTENT_API_${response.status}` : "A2_REQUEST_FAILED")), { status, backendMessage: envelope.message, reasonCode: envelope.message });
  const rejected = !unknown && (retry ? isExplicitRejection(failure) : isDeterministicRejection(response.status, envelope.code) && envelope.code < 500);
  if (!rejected) throw uncertain(failure.message, record.commandKey);
  // 首次明确拒绝丢号。按原操作重试被明确拒绝时不自动结案：记录留着并标上拒绝码，核实原操作结果后再人工解除（OP-93 第 8 条）；
  // 执行前的门（环境、理由、权限）连拒绝码也不标，原记录照旧可重试（§3c #3）。
  if (code === "OBJECT_LOCKED_BY_A2" || code === "OBJECT_ALREADY_PENDING") rememberRangeLock();
  if (!retry) store.forget(record.fingerprint, record.commandKey);
  let courses: RangeOutsideCourse[] | undefined;
  if (code === "LEARNING_REWARD_RANGE_COURSES_OUTSIDE") {
    const rows = (envelope.data as { courses?: unknown } | undefined)?.courses;
    courses = Array.isArray(rows) && rows.length > 0 && rows.every(row => row && typeof row === "object"
      && ["courseId", "title", "version"].every(key => typeof (row as Record<string, unknown>)[key] === "string")
      && typeof (row as Record<string, unknown>).rewardNex === "string")
      ? rows.map(row => { const r = row as RangeOutsideCourse; return { courseId: r.courseId, title: r.title, version: r.version, rewardNex: r.rewardNex }; })
      : undefined;
  }
  throw new RangeRejectedError(failure.message, code, status, courses);
}

/** 成功体两界精确等于所提值，且 revision 恰好加一，才算本次成功（§3d #3）。 */
function directResult(record: RangeCommand, envelope: Envelope): TutorialRewardRange {
  const range = parseI6RewardRange(envelope.data);
  if (!range || range.revision !== record.expectedRevision + 1 || i6DecimalCompare(range.min, record.to.min) !== 0 || i6DecimalCompare(range.max, record.to.max) !== 0)
    throw uncertain("返回的范围和这次提交的对不上，请保留原记录核对。", record.commandKey);
  store.forget(record.fingerprint, record.commandKey);
  return range;
}

function save(kind: RangeCommand["kind"], from: RangeBounds, to: RangeBounds, expectedRevision: number, reason: string): RangeCommand {
  const session = useAdminAuth.getState().session;
  if (!session) throw new Error("登录已失效，请重新登录后再提交。");
  if (pendingRangeCommand()) throw new Error("单课奖励范围有原操作尚未核清，请先在「待处理的课程操作」里处理。");
  const fingerprint = `${session.adminId}:${RANGE_SCOPE}`;
  const commandKey = createA2CommandKey(kind === "direct" ? "i7-reward-range" : RANGE_OP);
  let body: string;
  if (kind === "direct") body = JSON.stringify({ min: to.min, max: to.max, reason, expectedRevision });
  else {
    const def = findHighOp(RANGE_OP)!;
    const values = { min: to.min, max: to.max, expectedRevision };
    body = JSON.stringify({ action: def.action, obj: "active", beforeValue: `${from.min} – ${from.max} UVT`, afterValue: `${to.min} – ${to.max} UVT`,
      operator: session.operator || session.username, operatorRole: roleLabel(session.role), type: def.type, amplifies: true, sos: false, roleGate: def.gateLabel, reason,
      sourceDomain: "I", command: def.buildCommand(values), target: def.buildTarget(values) });
  }
  const record: RangeCommand = { owner: session.adminId, kind, from, to, expectedRevision, reason, body, fingerprint, commandKey, createdAt: Date.now(), expiresAt: Date.now() + 86_400_000 };
  const permission = rangeCommandPermission(record);
  if (permission) throw new Error(permission);
  store.remember(fingerprint, commandKey, record);
  if (!store.isDurablyStored(fingerprint, commandKey)) {
    store.forget(fingerprint, commandKey);
    throw new Error("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");
  }
  return pendingRangeCommand()!;
}

/** 收紧：直接 PATCH；返回读回前的成功范围。 */
export async function submitRangeDirect(from: RangeBounds, to: RangeBounds, expectedRevision: number, reason: string) {
  const record = save("direct", from, to, expectedRevision, reason);
  return directResult(record, await send(record, false));
}

/** 按原操作重试（只限有效期内、原 key 原 body）。 */
export async function retryRangeDirect(record: RangeCommand) {
  return rangeRecovery.replay(record, async saved => directResult(saved, await send(saved, true)));
}

/** 按原号读到的票和队列中同号的票，共用待批事实。 */
export function rememberPendingRangeTicket(record: RangeCommand, ticket: A2OperationRow) {
  rememberRangeLock(ticket.id);
  if (record.ticketStatus !== "pending") {
    store.remember(record.fingerprint, record.commandKey, { ...record, receiptKnown: true, ticketId: ticket.id, ticketStatus: "pending" });
  }
}

/** 查原票：本人的票按原 key 读；对不上或查询失败保留原记录。 */
export async function queryRangeProposal(saved: RangeCommand): Promise<A2OperationRow | null> {
  const result = await rangeRecovery.query(saved, async record => {
    const ticket = await fetchA2ProposalByKey(record.commandKey, true);
    if (!ticket) {
      if (record.receiptKnown) throw new Error("申请已提交，当前审批结果还没查到，请保留原记录并查询原操作。");
      return { conclusion: "not-found", ticket } as const;
    }
    if (record.ticketId && record.ticketId !== ticket.id || !ticket.mine || ticket.obj !== "active" || ticket.operationCode !== RANGE_OP
      || !["pending", "approved", "rejected", "withdrawn", "expired"].includes(ticket.rawStatus ?? "")) {
      throw new Error("查到的审批单和原操作对不上，请保留原记录并查询原操作。");
    }
    return { conclusion: ticket.status === "pending" ? "unknown" : ticket.status === "approved" ? "succeeded" : "not-executed", ticket } as const;
  });
  if (!result?.ticket) return null;
  const ticket = result.ticket;
  if (ticket.status === "pending") rememberPendingRangeTicket(saved, ticket);
  else rangeRecovery.settleFromQuery(saved, result.conclusion);
  return ticket;
}

async function readSubmitted(record: RangeCommand) {
  try {
    const ticket = await queryRangeProposal(record);
    if (ticket) return ticket;
  } catch (error) { throw uncertain(`申请已提交，当前审批结果还没查到：${error instanceof Error ? error.message : "请查询原操作"}`, record.commandKey); }
  throw uncertain("申请已提交，当前审批结果还没查到，请保留原记录并查询原操作。", record.commandKey);
}

async function sendProposal(record: RangeCommand, retry: boolean) {
  const envelope = await send(record, retry);
  const id = (envelope.data as { id?: unknown } | undefined)?.id;
  if (typeof id !== "string" || !id) throw uncertain("原申请的返回内容无法核实，请保留原记录并查询原操作。", record.commandKey);
  store.remember(record.fingerprint, record.commandKey, { ...record, receiptKnown: true, ticketId: id });
}

/** 放宽：建 A2 提案，返回按原 key 读回的票和原记录（票可能已是终态，调用方按状态分流）。 */
export async function submitRangeProposal(from: RangeBounds, to: RangeBounds, expectedRevision: number, reason: string) {
  const record = save("proposal", from, to, expectedRevision, reason);
  await sendProposal(record, false);
  return { record, ticket: await readSubmitted(record) };
}

/** 明确查不到原票（404）后才允许按原操作重试。 */
export async function retryRangeProposal(record: RangeCommand) {
  await rangeRecovery.replay(record, saved => sendProposal(saved, true));
  return { record, ticket: await readSubmitted(record) };
}

/** 按原操作重试被明确拒绝、运营核实原操作结果之后才能解除（OP-93 第 8 条）。返回 false 表示这条记录不能解除。 */
export function releaseRejectedRange(record: RangeCommand) {
  return rangeRecovery.releaseRejectedReplay(record);
}

/** OP-153、R1-提案过期：放宽提案过了 24 小时、按原号明确查无（查询时刻不早于过期时刻）、从没收到建单回执，才能核实后解除本标签页的记录。 */
export function canReleaseExpiredRange(record: RangeCommand) {
  const state = rangeRecovery.state(record);
  return record.kind === "proposal" && !record.receiptKnown && !state.busy && state.expired
    && state.notFoundAt !== undefined && state.notFoundAt >= state.expiresAt;
}

/** 过期查无的放宽提案核实后解除：只删本标签页的记录，不发请求；其余情况只允许解除重发被拒的记录。 */
export function releaseExpiredRange(record: RangeCommand) {
  const current = pendingRangeCommand();
  if (!current || current.commandKey !== record.commandKey) return false;
  if (!canReleaseExpiredRange(current)) return rangeRecovery.releaseRejectedReplay(current);
  store.forget(current.fingerprint, current.commandKey);
  return true;
}

/** 审批终态已核对过（批准、驳回、撤回、过期），本地记录结案。 */
export function settleRangeCommand(record: RangeCommand) {
  rangeRecovery.settleAcknowledged(record);
}

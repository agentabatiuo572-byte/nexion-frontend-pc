import {
  A2OutcomeUncertainError, A2ProposalReceiptIncompleteError, createA2CommandKey, createA2OperationProposal,
  fetchA2ProposalByKey, type A2OperationRow,
} from "./a2-client";
import { createPendingMutationStore, type PendingMutationRecord } from "./pending-mutation-store";
import { explicitRejectionCode } from "./explicit-rejection";
import { displayAdminError, displayAdminReadError } from "./error-messages";
import {
  g3LegacyCommands, g3OverrideWriteRefusal, submitG3MarketCommand,
  type G3CurveField, type G3ReadOverview, type G3OverrideKey, type serializeG3Frames,
} from "./g3-client";
import { roleLabel } from "@/lib/nav/console-nav";
import { useAdminAuth, type AdminSession } from "@/lib/store/admin-auth";

type ChangeBasis = { current: string };
export type G3ReviewedChange = ChangeBasis & { expectedRevision: string } & (
  | { action: "curve-cell"; dayIndex: number; field: "targetPrice" | "pumpProbability"; expectedFrames: ReturnType<typeof serializeG3Frames> }
  | { action: "current-price" | "schedule" }
);
export type G3DirectChange = ChangeBasis & (
  | { action: "curve-cell"; dayIndex: number; field: "volatilityPct"; expectedFrames: ReturnType<typeof serializeG3Frames> }
  | { action: "control"; key: "pin" | "loop" }
  | { action: "override"; key: Exclude<G3OverrideKey, "currentPrice"> }
);
export type G3MarketChange = G3ReviewedChange | G3DirectChange;
type G3RuntimeApproval = { action: "pin" | "resume"; expectedRevision?: string };
type Proposal = Parameters<typeof createA2OperationProposal>[0];
type CommandPayload = {
  change: G3MarketChange;
  value: string;
  reason: string;
  request: { kind: "approval"; input: Proposal }
    | { kind: "direct"; path: string; method: "PUT" | "PATCH"; body: string };
  ticketId?: string;
};
export type G3PendingCommand = PendingMutationRecord & CommandPayload & { legacy?: boolean };
/** `recovered`: the reply belongs to a saved original request, so `active` is that request's stored reply, not a current read. */
export type G3CommandResult = { active?: G3ReadOverview; acknowledgement: string; ticketKey?: string; recovered?: boolean };
export const G3_ENVIRONMENT_FORBIDDEN = "G3_MANUAL_TUNING_FORBIDDEN_IN_PRODUCTION";

type G3ApprovalTicket = Pick<A2OperationRow, "id" | "status">;

export function g3ApprovalAcknowledgement(ticket: G3ApprovalTicket) {
  const status = {
    pending: "待审批，已提交，等待审批后执行。",
    approved: "已批准，请核对最新配置和生效时间。",
    rejected: "已驳回，申请的改动未生效。",
    withdrawn: "已撤回，申请的改动未生效。",
    expired: "已过期，申请的改动未生效。",
  };
  return `审批单 ${ticket.id} · ${status[ticket.status]}`;
}

const commands = createPendingMutationStore<PendingMutationRecord & { input: string }>({
  storageKey: "nexion-admin-g3-confirmed-market-commands-v1",
  retainExpiredRecords: true,
  isValidRecord: record => typeof record.input === "string",
});

export function g3MarketObjectKey(change: G3MarketChange) {
  return change.action === "curve-cell" ? `weekly:D${change.dayIndex + 1}:${change.field}`
    : change.action === "control" || change.action === "override" ? change.key
    : change.action === "current-price" ? "currentPrice" : "schedule";
}

export function g3MarketObjectReadState(overview: G3ReadOverview, key: string) {
  const type = key.startsWith("weekly:") ? "nex_market_curve"
    : ["schedule", "pin", "loop"].includes(key) ? "nex_market_control" : "nex_market_override";
  return overview.objectStates?.find(row => row.target.type === type && row.target.id === (key.startsWith("weekly:") ? "weekly" : key));
}

function g3MarketWriteRefusal(change: G3MarketChange) {
  if (change.action === "curve-cell" && change.field === "volatilityPct") return "RETIRED_FEATURE";
  if (change.action === "override") return g3OverrideWriteRefusal(change.key);
}

/** New requests only: original-key recovery must still reach the authoritative writer. */
export function g3MarketReadBlockedCode(overview: G3ReadOverview, change: G3MarketChange, value?: string, _forceApproval = false) {
  const refusal = g3MarketWriteRefusal(change);
  if (refusal) return refusal;
  const environment = overview.environmentWriteState?.entries.find(entry => change.action === "curve-cell"
    ? entry.operation === "g3_curve_update" && entry.field === change.field && (value === undefined || Number(value) !== Number(change.current))
    : change.action === "current-price" && entry.operation === "g3_override" && entry.overrideKey === "currentPrice");
  if (environment?.environmentDisabled) return environment.reasonCode ?? G3_ENVIRONMENT_FORBIDDEN;
  const state = g3MarketObjectReadState(overview, g3MarketObjectKey(change));
  if (!state?.locked) return undefined;
  // df26b572: new weekly/current-price writes also check the canonical lock, including tightening.
  return state.pendingApproval ? "OBJECT_ALREADY_PENDING" : "OBJECT_LOCKED_BY_A2";
}

function slot(adminId: number, change: G3MarketChange) {
  return `${adminId}:G3:${g3MarketObjectKey(change)}`;
}

/** Both historical stores have one owner. Legacy fingerprints contain the complete original JSON. */
export function listG3MarketCommands(adminId: number): G3PendingCommand[] {
  const rows: G3PendingCommand[] = commands.list().filter(row => row.fingerprint.startsWith(`${adminId}:G3:`)).map(record => {
    const payload = JSON.parse(record.input) as CommandPayload;
    const change = payload.change;
    if (!change || !["curve-cell", "current-price", "schedule", "control", "override"].includes(change.action)
        || typeof change.current !== "string" || typeof payload.value !== "string" || typeof payload.reason !== "string"
        || !payload.request || !["approval", "direct"].includes(payload.request.kind)
        || (payload.request.kind === "direct" && (typeof payload.request.path !== "string" || typeof payload.request.body !== "string" || !["PUT", "PATCH"].includes(payload.request.method)))
        || (change.action === "curve-cell" && (!Number.isInteger(change.dayIndex) || change.dayIndex < 0 || change.dayIndex > 6
          || !["targetPrice", "pumpProbability", "volatilityPct"].includes(change.field) || !Array.isArray(change.expectedFrames)))
        || slot(adminId, change) !== record.fingerprint) {
      throw new Error("原操作内容不完整，请到操作记录核对，勿重复提交。");
    }
    return { ...record, ...payload };
  });
  for (const record of g3LegacyCommands.list()) {
    const match = record.fingerprint.match(/^g3-(curve-d([1-7])-(targetPrice|pumpProbability|volatilityPct)|control-(pin|loop|schedule)|override-(currentPrice|volatilityPct|oracle|deviationPct|costBasis|paused)):(PUT|PATCH) ([^\n]+)\n([\s\S]+)$/);
    if (!match) continue;
    const body = JSON.parse(match[8]) as { value: string; expectedValue: string; frames: ReturnType<typeof serializeG3Frames>; expectedFrames: ReturnType<typeof serializeG3Frames>; reason: string; operator: string };
    if (typeof body.reason !== "string" || typeof body.operator !== "string") throw new Error("原操作内容不完整，请到操作记录核对，勿重复提交。");
    let change: G3MarketChange;
    let value: string;
    if (match[2]) {
      const dayIndex = Number(match[2]) - 1;
      const field = match[3] as G3CurveField;
      const current = body.expectedFrames?.find(frame => frame.dayIndex === dayIndex)?.[field];
      value = body.frames?.find(frame => frame.dayIndex === dayIndex)?.[field] ?? "";
      if (typeof current !== "string" || !value) throw new Error("原操作内容不完整，请到操作记录核对，勿重复提交。");
      change = { action: "curve-cell", dayIndex, field, current, expectedFrames: body.expectedFrames, expectedRevision: "" };
    } else {
      if (typeof body.value !== "string" || typeof body.expectedValue !== "string") throw new Error("原操作内容不完整，请到操作记录核对，勿重复提交。");
      value = body.value;
      change = match[4] === "schedule" ? { action: "schedule", current: body.expectedValue, expectedRevision: "" }
        : match[4] ? { action: "control", key: match[4] as "pin" | "loop", current: body.expectedValue }
        : match[5] === "currentPrice" ? { action: "current-price", current: body.expectedValue, expectedRevision: "" }
        : { action: "override", key: match[5] as Exclude<G3OverrideKey, "currentPrice">, current: body.expectedValue };
    }
    rows.push({ ...record, change, value, reason: body.reason, legacy: true,
      request: { kind: "direct", method: match[6] as "PUT" | "PATCH", path: match[7], body: match[8] } });
  }
  return rows;
}

export function pendingG3MarketCommand(adminId: number, change: G3MarketChange) {
  return listG3MarketCommands(adminId).find(row => !row.ticketId && g3MarketObjectKey(row.change) === g3MarketObjectKey(change));
}

/** Every curve cell writes the same server object. Keep independent slots for replaying existing records. */
export function g3WeeklyWriteBlock(rows: G3PendingCommand[], key: string) {
  if (!key.startsWith("weekly:")) return undefined;
  const weekly = rows.filter(row => row.change.action === "curve-cell");
  if (weekly.some(row => !row.ticketId && g3MarketObjectKey(row.change) === key)) return undefined;
  if (weekly.some(row => !row.ticketId)) return "七天计划有一项原操作结果待核对。核实前暂不能修改七天计划。";
  const ticket = weekly[0]?.ticketId;
  return ticket ? `审批单 ${ticket} 在等批准，有结论前不能修改七天计划。` : undefined;
}

export function g3ReplayRejection(command?: G3PendingCommand) {
  if (command?.ticketId || !command?.replayRejection) return undefined;
  const reason = displayAdminError(new Error(command.replayRejection)).replace(/^没有执行：/, "");
  return `重试被拒绝：${reason} 请核实原操作的结果。`;
}

export class G3ReplayRejectedError extends Error {
  constructor(command: G3PendingCommand, readonly code: string) {
    super(g3ReplayRejection({ ...command, replayRejection: code }));
  }
}

function currentRejectedCommand(adminId: number, original: G3PendingCommand) {
  const row = pendingG3MarketCommand(adminId, original.change);
  return row?.commandKey === original.commandKey && row.replayRejection ? row : undefined;
}

export function g3ReleaseSnapshot(adminId: number, original: G3PendingCommand) {
  const row = currentRejectedCommand(adminId, original);
  return row ? JSON.stringify(row) : undefined;
}

export function releaseG3RejectedCommand(adminId: number, original: G3PendingCommand) {
  const row = currentRejectedCommand(adminId, original);
  if (!row) return false;
  (row.legacy ? g3LegacyCommands : commands).forget(row.fingerprint, row.commandKey);
  return !currentRejectedCommand(adminId, original);
}

export function g3MarketCommandExpired(command: PendingMutationRecord) {
  return Date.now() < command.createdAt || Date.now() >= command.expiresAt;
}

export function g3MarketRequiresApproval(change: G3MarketChange, value: string) {
  return change.action === "schedule" ? change.current === ""
    : change.action === "current-price" || change.action === "curve-cell" && change.field !== "volatilityPct"
      ? Number(value) > Number(change.current) : false;
}

/** undefined is direct; null means a price comparison is unavailable. */
export function g3RuntimeApproval(overview: G3ReadOverview | null, change: G3DirectChange, value: string): G3RuntimeApproval | null | undefined {
  const pin = change.action === "control" && change.key === "pin" && /^D[1-7]$/.test(value);
  const resume = change.action === "override" && change.key === "paused" && change.current === "true" && value === "false";
  if (!pin && !resume) return undefined;
  if (!overview || overview.priceAvailable === false || overview.currentPrice === null || overview.currentPrice <= 0) return null;

  const pinned = (pin ? value : overview.controls.find(row => row.key === "pin")?.value ?? "").trim().toUpperCase();
  const loop = overview.controls.find(row => row.key === "loop")?.value;
  const dayIndex = /^D[1-7]$/.test(pinned) ? Number(pinned.slice(1)) - 1
    : overview.activeDayIndex === 6 && /停|stop|末值/i.test(loop ?? "") ? 6 : (overview.activeDayIndex + 1) % 7;
  const frame = overview.frames.find(row => row.dayIndex === dayIndex);
  if (!frame) return null;
  if (frame.targetPrice <= overview.currentPrice) return undefined;
  return pin ? { action: "pin", expectedRevision: overview.pinRevision }
    : { action: "resume", expectedRevision: overview.pausedRevision };
}

export function g3MarketChangeAuthority(change: G3MarketChange) {
  return change.action === "curve-cell"
    ? change.field === "targetPrice" ? "finprod_g3_curve_target_price_write" : change.field === "pumpProbability" ? "finprod_g3_curve_pump_prob_write" : "finprod_g3_write"
    : change.action === "current-price" ? "finprod_g3_override_price_write"
    : change.action === "override" && change.key === "paused" ? "finprod_g3_engine_pause_toggle" : "finprod_g3_write";
}

export function canWriteG3MarketChange(session: AdminSession, change: G3MarketChange, value = "", runtimeApproval = false) {
  const superAdmin = session.role === "super" || session.role === "superadmin";
  return ((superAdmin && !runtimeApproval) || session.authorities.includes(g3MarketChangeAuthority(change)))
    && (superAdmin || change.action !== "override" || change.key !== "oracle" && (change.key !== "paused" || value !== "false"));
}

export function g3MarketFailureCode(error: unknown): string {
  if (error instanceof G3ReplayRejectedError) return error.code;
  return error && typeof error === "object" && "backendMessage" in error ? String(error.backendMessage ?? "") : "";
}

type G3ApprovalLookup = { key: string } & (
  | { state: "found"; ticket: G3ApprovalTicket }
  | { state: "missing" }
  | { state: "failed"; reason: string }
);

/** Refresh the original maker's saved tickets; object locks come separately from the GET projection. */
export async function refreshG3MarketApprovals(adminId: number, commandKey?: string) {
  const rows = listG3MarketCommands(adminId).filter(row => row.ticketId && (!commandKey || row.commandKey === commandKey));
  return Promise.all(rows.map(async (row): Promise<G3ApprovalLookup> => {
    const key = row.commandKey;
    try {
      const ticket = await fetchA2ProposalByKey(key, true, "a");
      if (!ticket) return { key, state: "missing" };
      if (ticket.status !== "pending") commands.forget(row.fingerprint, key);
      return { key, state: "found", ticket };
    } catch (cause) {
      const reason = cause instanceof A2ProposalReceiptIncompleteError
        ? "收到的数据不完整，已停止显示。"
        : displayAdminReadError(cause);
      return { key, state: "failed", reason };
    }
  }));
}

/** Every new request is saved before sending; recovery uses only that saved request. */
export async function executeG3MarketChange(
  session: AdminSession, requested: G3MarketChange, value: string, reason: string,
  mode: "submit" | "lookup" | "retry" = "submit", forceApproval = false, runtimeApproval?: G3RuntimeApproval,
): Promise<G3CommandResult | null> {
  const epoch = useAdminAuth.getState().authEpoch;
  const previous = pendingG3MarketCommand(session.adminId, requested);
  const change = previous?.change ?? requested;
  function ensureOwner(write: boolean) {
    const auth = useAdminAuth.getState();
    if (!auth.isAuthenticated || auth.session?.adminId !== session.adminId || auth.authEpoch !== epoch) {
      throw new Error("登录身份或权限已变化，请关闭弹窗后重新操作。");
    }
    if (write) {
      const runtimeProposal = previous
        ? previous.request.kind === "approval" && (change.action === "control" || change.action === "override")
        : !!runtimeApproval;
      if (!canWriteG3MarketChange(auth.session, change, previous?.value ?? value, runtimeProposal)) {
        throw new Error("你没有修改这一项的权限。");
      }
    }
  }
  ensureOwner(mode !== "lookup");
  if (mode !== "submit" && !previous) throw new Error("原操作记录已结束，请关闭弹窗后重新读取页面。");
  const replayRejection = g3ReplayRejection(previous);
  if (mode !== "lookup" && replayRejection) throw new Error(replayRejection);
  if (previous && mode === "submit" && (previous.value !== value.trim() || previous.reason !== reason.trim())) {
    throw new A2OutcomeUncertainError("请查询原操作，或使用原配置和原理由重试。", previous.commandKey);
  }
  const fingerprint = slot(session.adminId, change);
  let command = previous;
  if (!command) {
    const weeklyBlock = g3WeeklyWriteBlock(listG3MarketCommands(session.adminId), g3MarketObjectKey(change));
    if (weeklyBlock) throw new Error(weeklyBlock);
    const refusal = g3MarketWriteRefusal(change);
    if (refusal) throw new Error(refusal);
    value = value.trim();
    reason = reason.trim();
    if (change.action === "schedule") {
      if (!value || value === change.current) throw new Error("请填写与当前值不同的运行时间与时区。");
    } else if (change.action === "current-price" || change.action === "curve-cell" && change.field !== "volatilityPct") {
      const probability = change.action === "curve-cell" && change.field === "pumpProbability";
      const scale = probability ? 6 : 8;
      if (!new RegExp(`^(?:\\d+(?:\\.\\d{1,${scale}})?|\\.\\d{1,${scale}})$`).test(value)
          || Number(value) < (probability ? 0 : 0.00000001) || Number(value) > (probability ? 1 : 1000000)
          || Number(value) === Number(change.current)) {
        throw new Error(probability ? "上涨概率须为 0–1、最多六位小数，且与当前值不同。" : "价格须大于 0、不超过 1,000,000 USDT，最多八位小数，且与当前值不同。");
      }
    }
    const approval = runtimeApproval || forceApproval || g3MarketRequiresApproval(change, value);
    let request: CommandPayload["request"];
    if (approval) {
      const expectedRevision = runtimeApproval?.expectedRevision ?? ("expectedRevision" in change ? change.expectedRevision : "");
      if (!/^[0-9a-f]{64}$/.test(expectedRevision)) throw new Error("当前配置版本未就绪，请关闭弹窗后重新读取页面。");
      const initial = change.action === "schedule";
      const policy = runtimeApproval?.action ?? (initial ? "initial-schedule" : change.action);
      const target = { domain: "G",
        type: policy === "curve-cell" ? "nex_market_curve" : initial || policy === "pin" ? "nex_market_control" : "nex_market_override",
        id: policy === "curve-cell" ? "weekly" : policy === "pin" ? "pin" : policy === "resume" ? "paused" : initial ? "schedule" : "currentPrice" };
      const values = { action: policy, value, expectedRevision,
        ...(change.action === "curve-cell" ? { dayIndex: change.dayIndex, field: change.field } : {}) };
      const action = change.action === "curve-cell" ? `提高周价格计划 · D${change.dayIndex + 1} · ${change.field === "targetPrice" ? "目标价" : "上涨概率"}`
        : policy === "pin" ? "钉住并提高UVT价格" : policy === "resume" ? "恢复G3价格引擎并提价"
        : initial ? "首次配置自动推进时间" : "提高当前 UVT 价格";
      request = { kind: "approval", input: {
        action,
        obj: target.id, beforeValue: change.current || "未配置", afterValue: value,
        operator: session.operator || session.username, operatorRole: roleLabel(session.role),
        type: initial ? "param" : "fund", amplifies: !initial, sos: false,
        roleGate: "另一位有审批权的超管", reason, sourceDomain: "G3",
        command: { domain: "G", op: "g3_market_policy_change", params: { values } }, target,
      } };
    } else {
      const operator = session.operator || session.username;
      if (change.action === "curve-cell") {
        const frames = change.expectedFrames.map(frame => ({ ...frame }));
        const target = frames.find(frame => frame.dayIndex === change.dayIndex);
        if (!target) throw new Error("这一天的价格计划不存在，请刷新页面后重试。");
        target[change.field] = value;
        request = { kind: "direct", path: "/nex/curve", method: "PUT", body: JSON.stringify({ frames, expectedFrames: change.expectedFrames, reason, operator }) };
      } else {
        request = { kind: "direct", path: change.action === "schedule" ? "/nex/curve/controls/schedule" : change.action === "control" ? `/nex/curve/controls/${change.key}` : change.action === "override" ? `/nex/overrides/${change.key}` : "/nex/overrides/currentPrice",
          method: "PATCH", body: JSON.stringify({ value, expectedValue: change.current, reason, operator }) };
      }
    }
    const payload: CommandPayload = { change, value, reason, request };
    const key = createA2CommandKey("g3-market");
    commands.remember(fingerprint, key, { input: JSON.stringify(payload) });
    if (!commands.isDurablyStored(fingerprint, key)) {
      commands.forget(fingerprint, key);
      throw new Error("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");
    }
    command = pendingG3MarketCommand(session.adminId, change)!;
  }

  const key = command.commandKey;
  const runtimeProposal = command.request.kind === "approval" && (change.action === "control" || change.action === "override");
  const store = command.legacy ? g3LegacyCommands : commands;
  const forget = () => store.forget(command.fingerprint, key);
  const acknowledgeTicket = (ticket: G3ApprovalTicket) => {
    if (ticket.status === "pending") {
      const { change, value, reason, request } = command;
      commands.remember(fingerprint, key, { input: JSON.stringify({ change, value, reason, request, ticketId: ticket.id }) });
    } else forget();
    return { acknowledgement: g3ApprovalAcknowledgement(ticket),
      ticketKey: ticket.status === "pending" ? key : undefined };
  };
  if (command.request.kind === "approval" && previous) {
    // Only A2_PROPOSAL_NOT_FOUND permits replay. OPERATION_RESULT_UNKNOWN is not absence.
    const ticket = await fetchA2ProposalByKey(key, true, "a");
    ensureOwner(false);
    if (ticket) return acknowledgeTicket(ticket);
  }
  if (mode === "lookup") return null;
  if (g3MarketCommandExpired(command)) throw new A2OutcomeUncertainError("原请求已过期或本机时间不对，只能继续核对，不能重试，也不能重新发起。", key);
  if (!store.isDurablyStored(command.fingerprint, key)) throw new Error(previous ? "浏览器没能记下这次操作，这次没有发出；之前发出的原操作结果仍未知，请先查询原操作。" : "浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");
  try {
    ensureOwner(true);
    if (command.request.kind === "approval") {
      const ticket = await createA2OperationProposal(command.request.input, key, true, runtimeProposal);
      ensureOwner(false);
      return acknowledgeTicket(ticket);
    }
    const active = await submitG3MarketCommand(command.request.path, command.request.method, command.request.body, key);
    ensureOwner(false);
    forget();
    return { active, acknowledgement: command.change.action === "curve-cell" ? "价格计划已保存，当前价格不变；后续推进到该日生效" : command.change.action === "current-price" ? "当前价格已立即发布，下次自动切换仍按计划执行" : "运行时间已保存，后续按排程推进，本次不当场修改价格" };
  } catch (failure) {
    const rejection = explicitRejectionCode(failure);
    if (rejection) {
      if (previous) {
        store.markReplayRejected(command.fingerprint, key, rejection);
        throw new G3ReplayRejectedError(command, rejection);
      }
      forget();
      throw failure;
    }
    const uncertain = new A2OutcomeUncertainError("", key);
    // The shared approval modal appends the number; do not append it twice here.
    uncertain.message = command.request.kind === "approval"
      ? "提交结果未知，可能已经提交审批。请查询原操作，或在有效期内按原操作重试；过期后仍可查询原审批单。"
      : "提交结果未知，可能已经生效。请读取当前配置核对，或在有效期内按原操作重试；过期后只能核对。";
    throw uncertain;
  }
}

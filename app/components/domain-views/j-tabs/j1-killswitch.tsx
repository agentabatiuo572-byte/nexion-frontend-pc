"use client";
import { permName } from "@/lib/admin/rbac-labels";
import { isRetryExpired } from "@/lib/admin/pending-mutation-store";
import { eCommandClosureOffer } from "@/lib/admin/e-command-investigation";

/**
 * J1 紧急停用开关（应急控制页，PG-48）。原五项业务及可选的礼品码开关。
 * 第一层：结论、待补录、统计、业务卡、批量关停。总表、参数、规则收起；有业务已关停时备付金检查展开。
 * 业务卡是控制区：关停和恢复入口不收进折叠组。关停不查覆盖率，恢复前查覆盖率（等于红线算通过），补录不恢复业务（OP-56）。
 * 恢复提交 A2 应急审批，另一位有权超管批准后生效；资金业务批准时重查覆盖率，试用免查（BE-08）。
 * 写操作先存原操作再发；结果未知时关框、转成上方待确认条，只能原样重试（OP-92～OP-94）。
 * 改参数被别人抢先时框不关：「读取最新」在框里换成最新值，拟改的新值留着，理由清空重填（OP-97）。
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeftRight, Ban, CalendarClock, Clock3, Coins, Gem, Gift, Landmark, Layers, ListChecks, Power, RefreshCw, ScrollText, ShieldAlert, ShieldCheck, SlidersHorizontal, Siren, Ticket, type LucideIcon } from "lucide-react";
import { BatchBar, BlockState, Button, Cell, Change, Checkbox, Conclusion, ConfigList, ConfigRow, ControlCard, ControlGrid, Explain, Fact, Facts, KeepText, Figure, Fold, ListBand, ListTime, Notice, PageHeader, Panel, RecordList, StatusTag, Table, Td, Th, ThresholdMeter, Tr } from "@/app/components/rd";
import { AutoGloss } from "@/app/components/kit/gloss";
import { businessClock, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { ADMIN_ERROR_MESSAGES, displayAdminReadError, displayAdminError } from "@/lib/admin/error-messages";
import { FundCheckButtons, FundClosureModal, FundRecoveryPanel, type FundRecoveryRow, type FundSettled } from "../fund-command-check";
import { checkFundCommand, fundCommandOrigin, fundCommandResult, fundCommandSettled, fundInvestigationAccess, type FundCommandOrigin, type FundCommandEvidence, type FundInvestigationOutcome } from "@/lib/admin/fund-command-investigation";
import { fProposalEndText } from "../f-tabs/f-release";
import { compareEditDecimals } from "../design-kit";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { EmergencyOutcomeUncertainError, UNAVAILABLE_GATES, canRequestJ1Restore, createJEmergencyCommandKey, isEmergencyOutcomeUncertain } from "@/lib/admin/j-client";
import type { J1GateKey } from "@/lib/admin/j1-gates";
import type { AutoConfirmationRow, AutoRuleRow, EmergencySlaRow, JGate, KillSwitchOverview } from "@/lib/admin/j-client";
import { operatorCopyText } from "@/lib/admin/operator-copy";
import { createPendingMutationStore, isPendingCommandOwnedBy, type PendingMutationExtra, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { useReach } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { A2OutcomeUncertainError, createA2OperationProposal, fetchA2Operations, fetchA2ProposalByKey, isA2OutcomeUncertainError, type A2OperationRow } from "@/lib/admin/a2-client";
import type { ActionConfirmReq, JCtx } from "./types";

type RestoreProposal = Parameters<typeof createA2OperationProposal>[0];
type RestoreAttempt = PendingMutationRecord & { input: RestoreProposal; commandOrigin?: FundCommandOrigin };
const restoreAttempts = createPendingMutationStore<RestoreAttempt>({
  storageKey: "nexion-admin-j1-restore-proposals",
  retainExpiredRecords: true,
  isValidRecord: (record) => record.input?.command?.op === "j1_gate_resume" && typeof record.input.reason === "string",
});
const IMPACT_LABEL: Record<string, string> = { immediate: "即时资金流出", delayed: "未来负债增加", none: "不直接影响兑付" };
// 1024 下这列窄：后半个词整块换行，不留「流出」「响兑付」这种孤字。
const IMPACT_KEEP = ["资金流出", "负债增加", "影响兑付"];
const GATE_ICON: Record<string, LucideIcon> = { withdraw: Landmark, staking: Layers, genesis: Gem, exchange: ArrowLeftRight, trial: Ticket, gift_code: Gift };
/** 只覆盖本页显示，等待后端同步开关说明。 */
const GATE_COPY: Record<string, { cap: string; desc: string }> = {
  withdraw: { cap: "新提现申请、审核放行和未派发的链上打款", desc: "已交给打款渠道的单照常处理，不保证撤回。" },
  trial: { cap: "免费试用的新领取和试用转购", desc: "和礼品码开关分开；已在试用的用户仍可取消，到期的试用要等恢复后才结束。" },
  gift_code: { cap: "所有礼品码的新领取", desc: "只暂停领取，码保留且不算输错；批次审批、生成照常，码的有效期照常计时，已发试用设备的到期收回照常。" },
};
function gateCopy(gate: JGate) {
  return GATE_COPY[gate.key] ?? { cap: operatorCopyText(gate.cap), desc: operatorCopyText(gate.desc) };
}
const TRIGGER_BASES = ["", "监管点名", "挤兑风险", "安全事件", "其他"];
const TRIGGER_LABELS = { "": "请选择触发依据" };
const AUTO_CONFIRM_DECISIONS = ["", "keep_disabled", "recommend_restore"];
const AUTO_CONFIRM_DECISION_LABELS = {
  "": "请选择复核结论",
  keep_disabled: "维持关停",
  recommend_restore: "建议超级管理员评估恢复",
};
const RULE_MODE_LABEL: Record<AutoRuleRow["mode"], string> = { automatic: "满足条件自动关停", advisory: "只统计，不发通知、不自动关停", manual: "人工发起，提交即生效，不走审批" };
/** 两条自动关停的边界不一样：提现是达到就关（等于也关），兑换是超过才关（等于不关）。 */
function ruleModeText(rule: AutoRuleRow) {
  const condition = rule.autoDisableCondition;
  if (!condition) return RULE_MODE_LABEL[rule.mode];
  return condition.comparator === ">=" ? "达到阈值就自动关停，正好等于也关" : "超过阈值才自动关停，正好等于不关";
}
/** 阈值在别的页设置，这里只引用（J1-S03）。 */
const RULE_SOURCE: Record<string, string> = { withdrawSurge: "/overview/risk-radar", tamperCluster: "/emergency/tamper" };
const EXPIRED = "已超过 24 小时，不能再重试，请到操作记录与审批核对";
const READING = "正在加载最新状态，读完再操作";
const LOCKED = "这项有结果未知的操作，先到页面上方查询原操作";
/** 查到的原恢复申请已经有结论时怎么说。 */
const TICKET_DONE: Record<string, string> = { approved: "已批准", rejected: "已被驳回", withdrawn: "已撤回", expired: "已过期" };
const BLOCKED_RESUME = "系统现在不允许恢复资金业务，暂不能申请。到「资金储备与应付款」核对覆盖率和估值，系统允许后再申请。";
const REASON_HINT = "例如：监管通知编号、工单号、事件编号";
const STALE = "这个值刚被别人改过，本次没有保存。";
const RETRY_DENIED = "这个账号现在没有这项操作的权限，不能重试。请联系超级管理员，或到操作记录与审批核对";
/** 这页有两条红线：R1 的挤兑红线比提现占储备，恢复门槛比覆盖率。通用词条只讲后一种，这里单独写。 */
const BANK_RUN_TIP = "挤兑红线：24 小时提现申请额占真实储备的比例。达到后系统自动暂停提现，和恢复业务的备付金红线不是一回事。";
/** 生效方式全站一个样子，蓝底（VS-106）。关停危险与否看红图标和红按钮，不看这个标签。 */
const IMMEDIATE = <StatusTag tone="progress" filled>立即生效</StatusTag>;

type J1Command =
  | { kind: "toggle"; gate: string; enabled: boolean; context?: { triggerBasis?: string; dispositionPlan?: string } }
  | { kind: "batch"; keys: string[]; context: { triggerBasis: string; regulatoryContext: string; dispositionPlan?: string } }
  | { kind: "sla"; id: string; value: string; expected: string }
  | { kind: "rule"; id: string; value: string; expected: string }
  | { kind: "backfill"; gate: string; incidentId: string; decision: "keep_disabled" | "recommend_restore" };

type J1Pending = PendingMutationRecord & {
  commandOrigin?: FundCommandOrigin;
  /** 待确认条上写的「做了什么」。 */
  label: string;
  /** 这次操作锁住的对象：业务 key、sla:{id}、rule:{id}。结果确认前不能再操作（OP-93）。 */
  locks: string[];
  reason: string;
  okText: string;
  command: J1Command;
};
type J1Extra = PendingMutationExtra<J1Pending>;

/**
 * 刷新后还能用同一命令号重试，原操作内容一起存，重试只能原样（OP-92、OP-94）。
 * 过期的记录留着：过了 24 小时不能再用原号重试，但没人核实过结果，不能算结束（OP-96）。
 */
const pendingKeys = createPendingMutationStore<J1Pending>({ storageKey: "nexion-admin-j1-kill-switch-commands-v1", retainExpiredRecords: true });

function pct(value: number) {
  return `${value.toFixed(1)}%`;
}

/** 差值不能把非零写成 0。 */
function pointsText(value: number) {
  return value < 0.05 ? "不到 0.1" : value.toFixed(1);
}

function unitText(value: string, unit: string) {
  return unit === "%" ? `${value}%` : `${value} ${unit}`;
}

function ruleValue(rule: AutoRuleRow) {
  const actualThreshold = rule.tamperAdvisory
    ? rule.tamperAdvisory.actualThreshold
    : rule.autoDisableCondition?.actualThreshold;
  if (actualThreshold === null) return "—";
  if (actualThreshold !== undefined) return signalText(actualThreshold, rule.unit);
  return rule.kind === "number" ? unitText(Number(rule.thr).toLocaleString(), rule.unit) : rule.thr;
}

/** 事件存下来的原值，只加千分位和单位，不舍入（TX-19、TX-20）。 */
function signalText(value: number, unit: string) {
  const [whole, fraction] = String(value).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return unitText(fraction ? `${grouped}.${fraction}` : grouped, unit);
}

function timeText(value: string) {
  return formatBusinessTimeCompact(value, value);
}

/** 后端的规则说明带内部代号（R1、R2），写给运营时去掉（DT-14）。 */
const plainRuleText = (text: string) => operatorCopyText(text).replace(/\bR\d(?:\/R\d)*\s*/g, "").replace(/\s*·\s*$/, "").replace(/,(?=[\u4e00-\u9fff])/g, "，");
/** 后端的规则条件是公式和箭头（「÷」「→」），还写着「对账恢复正常后再开放」（实际不会自动恢复），这页写成运营的话，阈值跟当前值走。 */
const RULE_TEXT: Record<string, (rule: AutoRuleRow) => string> = {
  withdrawSurge: (rule) => `24 小时提现申请额达到真实储备的 ${ruleValue(rule)}（挤兑红线）时，关停提现。`,
  maturityGap: (rule) => `钱包余额和账本余额相差超过 ${ruleValue(rule)} 时，关停兑换。`,
  tamperCluster: (rule) => rule.tamperAdvisory && rule.tamperAdvisory.actualThreshold === null
    ? "阈值没读出来，「篡改防御监控」暂时统计不出达到阈值的账户，请联系值班人员核对设置。"
    : `单个账户 24 小时内被拦下的篡改请求达到 ${rule.tamperAdvisory ? rule.tamperAdvisory.actualThreshold : rule.thr} 次，会列进「篡改防御监控」达到告警阈值的账户。`,
  regulatoryDirective: () => "监管点名或法务事件时，在这页勾选业务一次关停：选触发依据、写监管事由，关创世节点还要写处置方案。",
};

function RuleCondition({ text }: { text: string }) {
  const [before, after] = text.split("挤兑红线");
  if (after === undefined) return <AutoGloss>{text}</AutoGloss>;
  return <><AutoGloss>{before}</AutoGloss><span className="gloss" data-tip={BANK_RUN_TIP} role="note" aria-label={BANK_RUN_TIP}>挤兑红线</span><AutoGloss>{after}</AutoGloss></>;
}

export function J1KillSwitch({ ctx }: { ctx: JCtx }) {
  const { toast, openActionConfirm, actions, emergency, contentLoading, contentError } = ctx;
  const session = useAdminAuth((state) => state.session);
  const grants = session?.authorities ?? [];
  const authorities = new Set(grants);
  const canReadApprovals = authorities.has("platform_a2_read");
  const canKill = authorities.has("emergency_j1_gate_kill");
  const canResume = canRequestJ1Restore(grants);
  const canBatchKill = authorities.has("emergency_j1_batch_kill");
  const canWrite = authorities.has("emergency_j1_write");
  const reach = useReach();
  const data = emergency.killSwitch;
  const covPass = data?.coverage.valuationReliable === true && data.coverage.recoveryAllowedByServer === true;

  // 运营勾选要批量关停的业务。
  const [sel, setSel] = useState<Partial<Record<J1GateKey, boolean>>>({});
  const [readAt, setReadAt] = useState("");
  /** 上次读到的状态：读取失败时给人看，控制项不露（PG-48）。 */
  const lastRead = useRef<KillSwitchOverview | null>(null);
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState("");
  const [pending, setPending] = useState<J1Pending[]>([]);
  const [restoreApprovals, setRestoreApprovals] = useState<A2OperationRow[]>([]);
  const [approvalsLoading, setApprovalsLoading] = useState(canReadApprovals);
  const [approvalsError, setApprovalsError] = useState("");
  const [pendingRestores, setPendingRestores] = useState<RestoreAttempt[]>([]);
  const [checkingRestore, setCheckingRestore] = useState<string | null>(null);
  /** 待确认条上最近一次读回或重试的结果，只是当下的事实，不影响待确认本身。 */
  const [pendingNotes, setPendingNotes] = useState<Record<string, string>>({});
  /** 最近一次重试被后端明确拒绝的命令号，只有它们才能人工解除。 */
  const [retryRejected, setRetryRejected] = useState<string[]>([]);

  const syncPending = () => {
    setPending(pendingKeys.list());
    setPendingRestores(restoreAttempts.list());
  };
  useEffect(() => { syncPending(); }, [session?.adminId]);
  useEffect(() => {
    if (!data) return;
    lastRead.current = data;
    setReadAt(businessClock(Date.now()));
  }, [data]);
  useEffect(() => {
    if (!canReadApprovals) { setRestoreApprovals([]); setApprovalsLoading(false); return; }
    // 开关还未读到时没有可关联的业务卡。等本次开关返回后再核对恢复审批。
    if (!data) { setApprovalsLoading(true); return; }
    let current = true;
    setApprovalsLoading(true);
    fetchA2Operations({ domain: "J", status: "pending", operationCode: "j1_gate_resume" }).then((overview) => {
      if (!current) return;
      setRestoreApprovals(overview.operationQueue.filter((row) => row.operationCode === "j1_gate_resume" && row.status === "pending"));
      setApprovalsError("");
    }, (error: unknown) => {
      if (current) setApprovalsError(`恢复审批状态暂时读不到，请到操作记录与审批核对。${displayAdminReadError(error)}`);
    }).finally(() => { if (current) setApprovalsLoading(false); });
    return () => { current = false; };
  }, [canReadApprovals, session?.adminId, data]);

  const reload = () => void actions.reloadJEmergency().catch(() => undefined);
  const notePending = (record: PendingMutationRecord, note: string) => setPendingNotes((current) => ({ ...current, [record.fingerprint]: `${businessClock(Date.now())} ${note}` }));

  const dispatch = (command: J1Command, reason: string, key: string) => {
    switch (command.kind) {
      case "toggle":
        if (command.enabled) throw new Error("原恢复操作不能直接重试，请到操作记录与审批核对。");
        return actions.toggleJ1KillSwitch(command.gate, false, reason, command.context, key);
      case "batch": return actions.emergencyDisableJ1(command.keys, reason, undefined, command.context, key);
      case "sla": return actions.updateJ1Sla(command.id, command.value, command.expected, reason, key);
      case "rule": return actions.updateJ1AutoRule(command.id, command.value, command.expected, reason, key).then((savedValue) => {
        if (compareEditDecimals(savedValue, command.value) !== 0) throw new EmergencyOutcomeUncertainError();
      });
      case "backfill": return actions.confirmJ1AutoTrigger(command.gate, command.incidentId, command.decision, reason, key);
    }
  };

  /**
   * 写操作共用一条路（D2 同款）：先把原操作存好再发。确定失败丢号、留在确认框；结果未知保号、关框，转成待确认条。
   * 原号重试回放原业务回包；成功或明确拒绝解除，其余保留。
   */
  const sendCommand = async (scope: string, extra: J1Extra, after?: () => void) => {
    const retained = pendingKeys.get(scope);
    const key = retained ?? createJEmergencyCommandKey();
    const original = pendingKeys.list().find(record => record.fingerprint === scope && record.commandKey === key);
    const command = extra.command;
    const base = "/api/admin/emergency/kill-switches/";
    const path = command.kind === "toggle" ? base + encodeURIComponent(command.gate) : command.kind === "batch" ? base + "emergency-disable"
      : command.kind === "sla" ? base + "emergency-sla/" + encodeURIComponent(command.id)
        : command.kind === "rule" ? base + "auto-rules/" + encodeURIComponent(command.id) : base + "auto-confirmations/" + encodeURIComponent(command.gate);
    const method = command.kind === "toggle" ? "PUT" : command.kind === "sla" || command.kind === "rule" ? "PATCH" : "POST";
    pendingKeys.remember(scope, key, { ...extra, commandOrigin: retained ? original?.commandOrigin : fundCommandOrigin(method, path, "emergency_j1_read") });
    if (!pendingKeys.isDurablyStored(scope, key)) {
      if (!retained) pendingKeys.forget(scope, key);
      throw new Error("浏览器存不下这次操作，没有提交。换一个窗口再试。");
    }
    setSubmitting(scope);
    try {
      try {
        await dispatch(extra.command, extra.reason, key);
      } catch (cause) {
        const unknown = isEmergencyOutcomeUncertain(cause);
        if (!unknown && !retained || retained && isExplicitRejection(cause)) pendingKeys.forget(scope, key);
        syncPending();
        await actions.reloadJEmergency().catch(() => undefined);
        if (unknown) {
          toast("结果未知，不要重复操作。到页面上方查询原操作，或按原操作重试。", "warn");
          return;
        }
        // 确认框留着时原因写在框里，重试的原因写在待确认条上，都不再弹同一句；权限层的 403 由确认框提示并关框（OP-132）。
        throw cause;
      }
      pendingKeys.forget(scope, key);
      syncPending();
      after?.();
      try {
        await actions.reloadJEmergency();
        toast(extra.okText, "success");
      } catch {
        toast(`${extra.okText}，但最新状态暂时无法读取，请刷新确认`, "warn");
      }
    } finally {
      setSubmitting("");
    }
  };

  /** 重试也要有原操作的权限：记录是之前留下的，账号的权限可能已经变了（OP-124）。 */
  const canRetry = ({ command }: J1Pending) => {
    if (command.kind === "toggle") return !command.enabled && canKill;
    if (command.kind === "batch") return canBatchKill;
    return command.kind === "backfill" ? canKill : canWrite;
  };

  /** 按原操作重试：同命令号、同内容、同理由，不接受新输入（OP-94）。 */
  const retryPending = async (record: J1Pending) => {
    if (!canRetry(record)) { notePending(record, RETRY_DENIED); return; }
    if (record.expiresAt <= Date.now()) {
      syncPending();
      return;
    }
    if (!pendingKeys.isDurablyStored(record.fingerprint, record.commandKey)) {
      notePending(record, "浏览器里读不到这条记录，这次没有发送。记录继续保留，请到操作记录与审批核对。");
      return;
    }
    setRetryRejected((current) => current.filter((key) => key !== record.commandKey));
    const { fingerprint, commandKey, createdAt, expiresAt, ...extra } = record;
    try {
      await sendCommand(fingerprint, extra);
    } catch (cause) {
      if (isExplicitRejection(cause)) { toast(`原操作被拒绝，记录已解除：${displayAdminError(cause)}`, "warn"); return; }
      notePending(record, `重试没有成功：${cause instanceof Error ? displayAdminError(cause) : "原因未知"} 这说明不了原操作的结果，记录继续保留。`);
      if (isExplicitRejection(cause)) setRetryRejected((current) => [...current, commandKey]);
    }
  };

  const [investigationResults, setInvestigationResults] = useState<Record<string, FundInvestigationOutcome>>({});
  const [closing, setClosing] = useState<J1Pending | RestoreAttempt | null>(null);
  const [settled, setSettled] = useState<FundSettled[]>([]);
  /** Evidence forms reuse this path; missing/unknown/failed receipts preserve the saved command. */
  const checkInvestigation = async (record: J1Pending | RestoreAttempt, evidence?: FundCommandEvidence) => {
    if (!isPendingCommandOwnedBy(record)) throw new Error("COMMAND_INVESTIGATION_FORBIDDEN");
    setSubmitting(record.fingerprint);
    try {
      const receipt = await checkFundCommand(record, evidence);
      setInvestigationResults(current => ({ ...current, [record.commandKey]: { receipt } }));
      if (fundCommandSettled(receipt)) {
        if ("input" in record) restoreAttempts.forget(record.fingerprint, record.commandKey);
        else pendingKeys.forget(record.fingerprint, record.commandKey);
        setSettled(current => [...current.filter(item => item.key !== record.commandKey), { key: record.commandKey, label: "input" in record ? record.input.action : record.label, status: receipt!.originalStatus, proposal: "input" in record }]);
        syncPending();
        if ("input" in record && fundCommandResult(receipt) === "SUCCEEDED") {
          // 建单成功已确定；进度是另一次只读查询，读不到也不能撤销记录解除的结论。
          let ticket: A2OperationRow | null = null;
          try { ticket = await fetchA2ProposalByKey(record.commandKey, true, "metadata"); }
          catch { /* 没权限或读取失败时保留现成的审批进度核对指引。 */ }
          if (ticket?.mine && ticket.operationCode === "j1_gate_resume" && ticket.obj === record.input.obj) {
            setRestoreApprovals(rows => [...rows.filter(row => row.id !== ticket.id), ...(ticket.status === "pending" ? [ticket] : [])]);
            const proposalConclusion = `审批单 ${ticket.id}，记录已解除。${ticket.status === "pending"
              ? "审批单已建，在等批准；批准前不生效。" : fProposalEndText(ticket.status)}`;
            setSettled(current => current.map(item => item.key === record.commandKey ? { ...item, proposalConclusion } : item));
          }
        }
        await actions.reloadJEmergency();
      }
      return receipt;
    } catch (cause) {
      const error = displayAdminError(cause);
      // 结案失败由结案框自己说，不覆盖这一行上次查询的结果。
      if (!evidence) setInvestigationResults(current => ({ ...current, [record.commandKey]: { error } }));
      throw cause;
    } finally { setSubmitting(""); }
  };
  /** 读回只给现在的事实。状态变了可能是别人改的，不能当成原命令的回执（OP-95 丙档）。 */
  const verifyPending = async (record: J1Pending) => { await checkInvestigation(record).catch(() => undefined); };

  const submitRestore = async (g: Pick<JGate, "name" | "amplifies"> & { key: string }, reason?: string) => {
    if (!session || !canResume) throw new Error("当前账号没有发起恢复审批的权限。");
    const slot = `${session.adminId}:${g.key}`;
    const previous = restoreAttempts.list().find((record) => record.fingerprint === slot);
    if (!previous && UNAVAILABLE_GATES[g.key]) throw new Error(UNAVAILABLE_GATES[g.key].detail);
    if (!previous && !reason) return;
    const key = previous?.commandKey ?? createJEmergencyCommandKey();
    const input: RestoreProposal = previous?.input ?? {
      action: `恢复业务开关 · ${operatorCopyText(g.name)}`,
      obj: g.key,
      beforeValue: "已关停",
      afterValue: "批准后恢复",
      operator: session.operator ?? session.username,
      operatorRole: session.role,
      type: "sos",
      amplifies: g.amplifies,
      sos: true,
      roleGate: "超管",
      reason: reason!,
      sourceDomain: "J1",
      command: { domain: "J", op: "j1_gate_resume", params: { gateKey: g.key } },
      target: { domain: "J", type: "kill_switch", id: g.key },
    };
    if (!previous) {
      restoreAttempts.remember(slot, key, { input, commandOrigin: fundCommandOrigin("POST", "/api/admin/platform/audit/operations", "emergency_j1_read") });
      if (!restoreAttempts.isDurablyStored(slot, key)) {
        restoreAttempts.forget(slot, key);
        throw new Error("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");
      }
    }
    setCheckingRestore(g.key);
    try {
      let ticket = null;
      if (previous) {
        try { ticket = await fetchA2ProposalByKey(key); }
        catch { throw new A2OutcomeUncertainError("暂时查询不了原恢复申请，请稍后再查。", key); }
        if (!ticket && previous.expiresAt <= Date.now()) {
          throw new A2OutcomeUncertainError("原申请已超过 24 小时，请到操作记录与审批核对。", key);
        }
        if (!ticket && (data?.activeGates.find((gate) => gate.key === g.key)?.coveragePrecheckRequired ?? g.key !== "trial") && !covPass) {
          throw new A2OutcomeUncertainError("暂未查到原恢复申请；系统现在不允许恢复资金业务，暂不能重新提交。", key);
        }
      }
      if (!ticket) {
        // 同对象的待批单只拦建单，不能挡住按原请求键查自己的旧单。
        if (restoreApprovals.some((row) => row.obj === g.key)) throw new Error("这项恢复申请待审批，请核对原审批。");
        if (useAdminAuth.getState().session?.adminId !== session.adminId) {
          throw new A2OutcomeUncertainError("登录账号变了，请用原账号查询恢复申请。", key);
        }
        ticket = await createA2OperationProposal(input, key, true);
      }
      if (ticket.operationCode !== "j1_gate_resume" || ticket.obj !== g.key) {
        throw new A2OutcomeUncertainError("没能确认恢复申请的结果，请到操作记录与审批核对。", key);
      }
      setRestoreApprovals((rows) => [...rows.filter((row) => row.id !== ticket.id), ...(ticket.status === "pending" ? [ticket] : [])]);
      restoreAttempts.forget(slot, key);
      toast(ticket.status === "pending"
        ? `${operatorCopyText(g.name)}恢复申请 ${ticket.id} 待审批，业务仍已关停；另一位超级管理员批准后生效`
        : `原恢复申请 ${ticket.id} ${TICKET_DONE[ticket.status] ?? "已有结论"}，请看业务卡的最新状态`, "success");
      if (ticket.status !== "pending") {
        void actions.reloadJEmergency().catch(() => toast(`原恢复申请 ${ticket.id} ${TICKET_DONE[ticket.status] ?? "已有结论"}，请刷新确认最新开关状态`, "warn"));
      }
    } catch (error) {
      if (error instanceof Error && "backendMessage" in error && ["IDEMPOTENCY_REQUEST_IN_PROGRESS",
        "IDEMPOTENCY_RESULT_UNKNOWN", "IDEMPOTENCY_KEY_PAYLOAD_MISMATCH"].includes(String(error.backendMessage))) {
        throw new A2OutcomeUncertainError("原申请结果未知，请稍后查询。", key);
      }
      // 重试被拒不能证明首次提交的结果，原申请继续保留以供核对。
      if (!previous && !isA2OutcomeUncertainError(error)) restoreAttempts.forget(slot, key);
      throw error;
    } finally {
      setCheckingRestore(null);
      syncPending();
    }
  };

  const visibleRestores = pendingRestores.filter((record) => record.fingerprint.startsWith(`${session?.adminId}:`));
  /** 恢复申请按原操作重试：先按原请求查审批单，查不到且在 24 小时内才用原内容再建（submitRestore 的原有流程）。 */
  const retryRestore = (record: RestoreAttempt) => {
    const gate = data?.activeGates.find((row) => row.key === record.input.obj)
      ?? { key: record.input.obj, name: record.input.action.replace(/^恢复业务开关 · /, ""), amplifies: record.input.amplifies };
    void submitRestore(gate).catch((error: unknown) => notePending(record, `重试没有完成：${error instanceof Error ? displayAdminError(error) : "原因未知"} 记录继续保留。`));
  };
  const restoreRows = visibleRestores.map((record): FundRecoveryRow => {
    const expired = record.expiresAt <= Date.now();
    return { key: record.commandKey, title: `${record.input.action}（恢复申请）`, record, outcome: investigationResults[record.commandKey], createdAt: record.createdAt, expired, canRetry: !expired && canResume,
      actions: <>
        <FundCheckButtons record={record} outcome={investigationResults[record.commandKey]} expired={expired} busy={checkingRestore !== null || !!submitting} checking={submitting === record.fingerprint}
          onCheck={() => void checkInvestigation(record).catch(() => undefined)} onClose={() => setClosing(record)} />
        {!expired && <Button size="sm" loading={checkingRestore === record.input.obj} disabled={checkingRestore !== null || !!submitting} disabledReason={canResume ? undefined : RETRY_DENIED} onClick={() => retryRestore(record)}>按原操作重试</Button>}
      </>,
      detail: <>
        <p>提交恢复审批不会打开业务。按原操作重试会先核对原审批单，已建的不会重复建。</p>
        {pendingNotes[record.fingerprint] && <p><KeepText text={pendingNotes[record.fingerprint]} /></p>}
      </>,
      tech: `理由 ${record.input.reason}` };
  });

  const pendingRows = pending.map((record): FundRecoveryRow => {
    const expired = record.expiresAt <= Date.now();
    return { key: record.fingerprint, title: record.label, record, outcome: investigationResults[record.commandKey], createdAt: record.createdAt, expired, canRetry: !expired && canRetry(record),
      actions: <>
        <FundCheckButtons record={record} outcome={investigationResults[record.commandKey]} expired={expired} busy={!!submitting} checking={submitting === record.fingerprint}
          onCheck={() => void verifyPending(record)} onClose={() => setClosing(record)} />
        {!expired && <Button size="sm" disabled={!!submitting} disabledReason={canRetry(record) ? undefined : RETRY_DENIED} onClick={() => void retryPending(record)}>按原操作重试</Button>}
      </>,
      detail: pendingNotes[record.fingerprint] ? <p><KeepText text={pendingNotes[record.fingerprint]} /></p> : undefined,
      tech: `理由 ${record.reason}` };
  });
  const recoveryPanel = <FundRecoveryPanel rows={[...pendingRows, ...restoreRows]} settled={settled} onDismissSettled={key => setSettled(current => current.filter(item => item.key !== key))}
    link={reach("/platform/audit", "platform_a2_read") && <Link className="rd-link" href="/platform/audit?domain=J">到操作记录与审批核对</Link>} />;

  const releaseModal = closing && <FundClosureModal label={"input" in closing ? closing.input.action : closing.label} createdAt={closing.createdAt} offer={eCommandClosureOffer(investigationResults[closing.commandKey], isRetryExpired(closing))}
    onClose={() => setClosing(null)} onSubmit={async evidence => { await checkInvestigation(closing, evidence); setClosing(null); }} />;

  const header = (
    <PageHeader pageId="J1" align="summary" title="紧急停用开关"
      summary={<AutoGloss>关停立即生效，恢复要另一位超级管理员批准。</AutoGloss>}
      meta={<span className="rd-toolbar">
        {readAt && <span>{readAt} 加载（{businessZone().label}）<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。自动关停发生时顶栏告警先提醒，这页要刷新才看到。" /></span>}
        <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={contentLoading} onClick={reload}>刷新</Button>
      </span>}
      readOnly={!canKill && !canResume && !canBatchKill && !canWrite ? `你只能查看；修改需要「${permName("emergency_j1_gate_kill")}」等权限` : undefined}
      guideExtra={<><p>这个账号：{canKill ? "能关停和补录" : "不能关停和补录"}，{canBatchKill ? "能批量关停" : "不能批量关停"}，{canResume ? "能提交恢复审批，不能批准自己的申请" : "不能提交恢复审批，请联系超级管理员"}，{canWrite ? "能改参数" : "不能改参数"}。</p></>} />
  );

  if (contentError) {
    return <>
      {header}
      {recoveryPanel}
      <BlockState state="error" title="当前无法确认最新状态" detail={`${contentError.startsWith("操作") ? "业务开关读取失败。" : contentError}为避免误操作，控制项已隐藏。`} onRetry={reload} retrying={contentLoading} />
      {lastRead.current && <>
        <p className="rd-note">这是 {readAt} 读到的状态，可能已过期</p>
        <ControlGrid label="上次读到的业务开关">
          {lastRead.current.activeGates.map((gate) => (
            <ControlCard key={gate.key} title={operatorCopyText(gate.name)} icon={GATE_ICON[gate.key] ?? Power} tone={UNAVAILABLE_GATES[gate.key] ? "neutral" : gate.enabled ? "ok" : "warn"}
              status={UNAVAILABLE_GATES[gate.key] ? <><StatusTag tone="neutral" icon={Ban}>暂不可用</StatusTag><span className="rd-note">{UNAVAILABLE_GATES[gate.key].note}</span></> : gate.enabled ? <StatusTag tone="ok">在线</StatusTag> : <StatusTag tone="warn" icon={Power}>已关停</StatusTag>} />
          ))}
        </ControlGrid>
      </>}
      {releaseModal}
    </>;
  }
  if (!data) {
    return <>
      {header}
      {recoveryPanel}
      <BlockState state="loading" title="业务开关加载中" detail="正在确认各业务开关的最新状态" />
      {releaseModal}
    </>;
  }

  const gates = data.activeGates;
  const availableGates = gates.filter((gate) => !UNAVAILABLE_GATES[gate.key]);
  const { coverageRatio: COV, redlinePct: RED } = data.coverage;
  const coverageReady = data.coverage.valuationReliable;
  const recoveryBlock = !data.coverage.valuationReliable
    ? "估值不可靠，现在不能申请恢复资金业务。到「资金储备与应付款」核对估值，等估值可靠、系统允许后再申请。"
    : data.coverage.recoveryAllowedByServer ? undefined : BLOCKED_RESUME;
  // yellowLinePct 是红线加 25，不是资金总览的健康线（F03）。这页只和红线比，不下「正常」结论。
  // 恢复资格使用服务端许可；数值比较只用于展示差值。
  const coverageGapText = !data.coverage.valuationReliable ? "估值不可靠，当前数值不能作为恢复依据" : COV > RED ? `高于红线 ${pointsText(COV - RED)} 个百分点` : COV === RED ? "等于红线" : `低于红线 ${pointsText(RED - COV)} 个百分点`;
  const killedGates = availableGates.filter((gate) => !gate.enabled);
  const killed = killedGates.length;
  const backfills = [...data.autoConfirmations.filter((row) => row.overdue), ...data.autoConfirmations.filter((row) => !row.overdue)];
  const overdue = backfills.filter((row) => row.overdue);
  const backfillOf = (key: string) => backfills.find((row) => row.key === key);
  const autoRuleName = (ruleId: string) => data.autoRules.find((rule) => rule.id === ruleId)?.nm ?? "未知";
  /** 比较的是什么量看规则：R1 是百分比，R2 是 USDT。阈值用事件存下的，不用现在的（R03）。 */
  const signalOf = (row: AutoConfirmationRow) => {
    const unit = data.autoRules.find((rule) => rule.id === row.ruleId)?.unit ?? "";
    return { value: signalText(row.signalValue, unit).trim(), threshold: signalText(row.threshold, unit).trim() };
  };

  const locks = new Set([...pending.flatMap((record) => record.locks), ...visibleRestores.map((record) => record.input.obj), ...restoreApprovals.map((row) => row.obj)]);
  const blockOf = (lock: string) => (contentLoading ? READING : locks.has(lock) ? LOCKED : undefined);
  const selectedGates = availableGates.filter((gate) => sel[gate.key] && gate.enabled && !locks.has(gate.key));
  const selOnCount = selectedGates.length;
  const liveCount = availableGates.length - killed;

  const killGate = (gate: JGate) => {
    if (UNAVAILABLE_GATES[gate.key]) return;
    const name = operatorCopyText(gate.name);
    const cap = gateCopy(gate).cap;
    openActionConfirm({ briefKind: "emergency",
      action: `关停业务开关 · ${name}`,
      title: `关停${name.replace(/开关$/, "")}`,
      facts: <Facts><Fact k="业务">{name}，控制{cap}</Fact><Fact k="状态变化"><Change from="在线" to="已关停" /></Fact>{gate.key === "withdraw" && <Fact k="关停范围" tone="warn">{gateCopy(gate).desc}</Fact>}{gate.key === "gift_code" && <Fact k="关停范围">{gateCopy(gate).desc}</Fact>}</Facts>,
      detail: "关停不会多付钱，不需要先检查备付金。",
      effect: IMMEDIATE,
      statedBrief: { impact: gate.key === "withdraw" ? "立即停止新提现申请、审核放行和未派发的链上打款。恢复要回到这页提交审批，由另一位超级管理员批准。" : gate.key === "trial" ? "立即停止免费试用的新领取和试用转购，用户仍可取消。恢复要回到这页提交审批，由另一位超级管理员批准。" : gate.key === "gift_code" ? "立即暂停所有礼品码领取。恢复要回到这页提交审批，由另一位超级管理员批准。" : gate.key === "genesis" ? `全站马上停止${cap}，节点收益也停发。恢复要回到这页提交审批，由另一位超级管理员批准。` : `全站马上停止${cap}。恢复要回到这页提交审批，由另一位超级管理员批准。`, check: "核对业务和触发依据，理由写清监管通知、工单或事件编号。" },
      confirmTone: "danger",
      confirmLabel: "确认关停，立即生效",
      reasonPlaceholder: REASON_HINT,
      reasonPolicyOptional: true,
      businessForm: {
        kind: "multi-field",
        fields: [
          { key: "triggerBasis", label: "触发依据", current: "", inputKind: "select", options: TRIGGER_BASES, optionLabels: TRIGGER_LABELS, wide: true },
          ...(["staking", "genesis"].includes(gate.key)
            ? [{ key: "dispositionPlan", label: "存量权益处置方案", current: "", inputKind: "text" as const, wide: true, placeholder: "说明锁仓中的资金、待释放收益和已有权益如何处理" }]
            : []),
        ],
      },
      run: (reason, _newValue, businessValue) => sendCommand(`toggle|${gate.key}`, {
        label: `关停 ${name}`, locks: [gate.key], reason, okText: `${name}已立即关停`,
        command: { kind: "toggle", gate: gate.key, enabled: false, context: { triggerBasis: businessValue?.triggerBasis, dispositionPlan: businessValue?.dispositionPlan } },
      }),
    });
  };

  const resumeGate = (gate: JGate) => {
    if (UNAVAILABLE_GATES[gate.key]) return;
    const name = operatorCopyText(gate.name);
    const cap = gateCopy(gate).cap;
    openActionConfirm({ briefKind: "emergency",
      action: `提交恢复申请 · ${name}`,
      title: `申请恢复${name}`,
      amplifies: gate.amplifies,
      coverage: gate.coveragePrecheckRequired ? { coverageRatio: COV, redlinePct: RED } : undefined,
      coverageCheck: "提交时先查一次覆盖率和待补录，批准时再查一次；批准时不通过，工单保留，业务继续关停。",
      facts: <Facts>
        <Fact k="业务">{name}</Fact>
        {gate.key === "withdraw" && <Fact k="关停范围" tone="warn"><KeepText text={gateCopy(gate).desc} /></Fact>}
        <Fact k="备付金检查"><KeepText text={gate.coveragePrecheckRequired ? (gate.key === "gift_code" ? "提交时和批准时各查当前覆盖率（不叠加未领取礼品码的金额）；批准时不通过则保留待批工单，业务继续关停" : "提交时和批准时各查一次覆盖率；批准时不通过则保留待批工单，业务继续关停") : "免费试用免查，不直接付钱"} /></Fact>
        <Fact k="谁来批准">另一位超级管理员，需有审批和恢复业务的权限</Fact>
      </Facts>,
      detail: "恢复申请排在应急审批队列最前。",
      effect: <StatusTag tone="progress" filled>批准后生效</StatusTag>,
      statedBrief: {
        impact: `提交后${name}仍已关停，批准后重新开放${cap}；你不能批自己的申请。`,
        check: "确认风险已解除，理由写清依据或工单号。",
      },
      confirmLabel: "提交恢复审批",
      reasonPlaceholder: "例如：风险已解除的依据、工单号",
      run: async (reason) => {
        try {
          await submitRestore(gate, reason);
        } catch (error) {
          if (!isA2OutcomeUncertainError(error)) throw error;
          toast("恢复申请结果未知。批准前业务保持关停，到页面上方查询原操作。", "warn");
        }
      },
    });
  };

  const launchBatch = () => {
    const targets = selectedGates;
    const names = targets.map((gate) => operatorCopyText(gate.name)).join(" / ");
    openActionConfirm({ briefKind: "emergency",
      action: "应急批量停用 · 监管点名场景",
      title: `批量关停 ${targets.length} 项业务`,
      facts: <div className="rd-stack"><Facts>{targets.length === 1 ? <Fact k="关停业务">{names}</Fact> : <Fact k="关停业务" unit="项">{targets.length}</Fact>}<Fact k="状态变化"><Change from="在线" to="已关停" /></Fact>{targets.some((gate) => gate.key === "withdraw") && <Fact k="提现关停范围" tone="warn">{GATE_COPY.withdraw.desc}</Fact>}{targets.some((gate) => gate.key === "gift_code") && <Fact k="礼品码关停范围">{GATE_COPY.gift_code.desc}</Fact>}</Facts>
        {targets.length > 1 && <Fold inset title="本次关停业务" summary={`${targets.length} 项`}><RecordList label="本次关停业务" records={targets.map((gate) => ({ id: gate.key, value: operatorCopyText(gate.name), object: gateCopy(gate).cap }))} /></Fold>}</div>,
      detail: "用于监管点名、法务事件等重大场景。提交即生效，不走审批；每项业务各记一条操作记录。",
      effect: IMMEDIATE,
      statedBrief: { impact: `已选的 ${targets.length} 项业务立即关停；有一项已关停或在等补录，整批都不关。恢复要逐项提交审批，由另一位超级管理员批准。`, check: "核对已选业务、触发依据和监管事由，理由写清依据或工单号。" },
      confirmTone: "danger",
      confirmLabel: `确认关停 ${targets.length} 项，立即生效`,
      reasonPlaceholder: "例如：为什么现在要关停、内部工单号",
      reasonPolicyOptional: true,
      businessForm: {
        kind: "multi-field",
        fields: [
          { key: "triggerBasis", label: "触发依据", current: "", inputKind: "select", options: TRIGGER_BASES, optionLabels: TRIGGER_LABELS, wide: true },
          { key: "regulatoryContext", label: "监管事由或文号", current: "", inputKind: "text", wide: true, placeholder: "例如监管通知编号、法务事件编号" },
          ...(targets.some((gate) => ["staking", "genesis"].includes(gate.key))
            ? [{ key: "dispositionPlan", label: "存量权益处置方案", current: "", inputKind: "text" as const, wide: true, placeholder: "说明锁仓中的资金、待释放收益和已有权益如何处理" }]
            : []),
        ],
      },
      run: (reason, _newValue, businessValue) => {
        const keys = targets.map((gate) => gate.key);
        return sendCommand(`batch|${keys.join(",")}`, {
          label: `批量关停 ${names}`, locks: keys, reason, okText: `已立即关停 ${targets.length} 个业务开关`,
          command: { kind: "batch", keys, context: { triggerBasis: businessValue?.triggerBasis ?? "", regulatoryContext: businessValue?.regulatoryContext ?? "", dispositionPlan: businessValue?.dispositionPlan } },
        }, () => setSel({}));
      },
    });
  };

  /**
   * 改参数被别人抢先时框不关，给「读取最新」。读到后用最新值重开这个框：新值留着，理由清空，再核对一次（OP-97）。
   * 读不到就留在框里再读，页面读取失败不影响这个框。
   */
  const staleAware = (request: ActionConfirmReq, reopen: (latest: KillSwitchOverview, draft: string) => void): ActionConfirmReq => {
    const guarded: ActionConfirmReq = {
      ...request,
      run: async (reason, newValue, businessValue) => {
        try {
          return await request.run(reason, newValue, businessValue);
        } catch (cause) {
          if (displayAdminError(cause) !== ADMIN_ERROR_MESSAGES.J1_CONFIG_STALE_VERSION) throw cause;
          const blockWith = (text: string, label: string) => openActionConfirm({ ...guarded, blockedReason: <>{text} <Button size="sm" onClick={() => void readLatest()}>{label}</Button></> });
          const readLatest = async () => {
            const latest = (await actions.reloadJEmergency().catch(() => undefined))?.killSwitch;
            if (latest) reopen(latest, newValue ?? "");
            else blockWith("最新值没读到，你填的内容还在，读到后再提交。", "再读一次");
          };
          blockWith(STALE, "加载最新");
          return false;
        }
      },
    };
    return guarded;
  };
  const changedByOther = (from: string, to: string) => <Facts><Fact k="别人刚改过"><Change from={from} to={to} /></Fact></Facts>;

  const adjEmer = (row: EmergencySlaRow, stale?: { draft: string; was: string; round: number }) => {
    openActionConfirm(staleAware({ briefKind: "config",
      formKey: stale?.round,
      action: `应急参数调整 · ${row.k}`,
      title: `调整${row.k}`,
      detail: <>{plainRuleText(row.d)}。补录只写处理结论，不会恢复业务。</>,
      effect: IMMEDIATE,
      statedBrief: { impact: "只影响之后的自动关停，已经在等补录的事项截止时间不变。", check: "核对新值，理由写清依据或工单号。" },
      facts: stale && changedByOther(unitText(stale.was, row.unit), unitText(row.v, row.unit)),
      confirmLabel: "确认调整，立即生效",
      edit: { kind: row.kind, current: row.v, initialValue: stale?.draft, unit: row.unit, min: row.id === "autoConfirmMins" ? 10 : undefined, max: row.id === "autoConfirmMins" ? 120 : undefined, step: 1, disallowCurrent: true,
        hint: "10–120 的整数",
        preview: (value) => `改成 ${value} 分钟：之后自动关停时，要在 ${value} 分钟内补录，超过算逾期。` },
      run: (reason, newValue) => sendCommand(`sla|${row.id}`, {
        label: `调整 ${row.k}`, locks: [`sla:${row.id}`], reason, okText: `${row.k} 已调整`,
        command: { kind: "sla", id: row.id, value: newValue ?? row.v, expected: row.v },
      }),
    }, (latest, draft) => adjEmer(latest.emergencySla.find((item) => item.id === row.id) ?? row, { draft, was: row.v, round: (stale?.round ?? 0) + 1 })));
  };

  const adjRule = (rule: AutoRuleRow, stale?: { draft: string; was: AutoRuleRow; round: number }) => {
    // 后端说这条阈值从没保存过时，框里写「默认值」、说明这是第一次保存；旧后端不给来源时照旧。
    const firstSave = rule.thresholdSource === "DEFAULT";
    openActionConfirm(staleAware({ briefKind: "config",
      formKey: stale?.round,
      action: `自动触发规则调整 · ${rule.nm}`,
      title: `调整${rule.nm}`,
      detail: "保存后系统会定时检查实际数据，超过阈值就自动关停对应业务，并记入操作记录。",
      effect: IMMEDIATE,
      statedBrief: { impact: "阈值改小更容易自动关停，改大更不容易。", check: "核对新值和单位，理由写清依据或工单号。" },
      facts: stale ? changedByOther(ruleValue(stale.was), ruleValue(rule))
        : firstSave ? <Facts><Fact k="第一次保存">还没保存过，现在按默认值；保存后按新值判断</Fact></Facts> : undefined,
      confirmLabel: "确认调整，立即生效",
      edit: { kind: "number", current: rule.thr, currentLabel: firstSave ? "默认值" : undefined, initialValue: stale?.draft, unit: rule.unit, min: 1, max: 1_000_000_000, step: 1, disallowCurrent: true,
        hint: "1–1,000,000,000 的整数",
        preview: (value) => `改成 ${Number(value).toLocaleString()} ${rule.unit}：实际数据超过这个值时自动关停对应业务。` },
      run: (reason, newValue) => sendCommand(`rule|${rule.id}`, {
        label: `调整 ${rule.nm}`, locks: [`rule:${rule.id}`], reason, okText: firstSave ? `${rule.nm}第一次保存成功，已生效` : `${rule.nm} 已生效`,
        command: { kind: "rule", id: rule.id, value: newValue ?? rule.thr, expected: rule.thr },
      }),
    }, (latest, draft) => adjRule(latest.autoRules.find((item) => item.id === rule.id) ?? rule, { draft, was: rule, round: (stale?.round ?? 0) + 1 })));
  };

  const confirmAutoTrigger = (row: AutoConfirmationRow) => {
    const name = operatorCopyText(row.name);
    const signal = signalOf(row);
    openActionConfirm({ briefKind: "record",
      action: `补录自动关停结论 · ${name}`,
      title: `补录${name}的自动关停结论`,
      facts: <Facts>
        <Fact k="业务">{name}（已关停）</Fact>
        <Fact k="触发规则">{autoRuleName(row.ruleId)}</Fact>
        <Fact k="触发值 / 阈值">{signal.value} / {signal.threshold}</Fact>
        <Fact k="截止时间">{timeText(row.dueAt)}{row.overdue ? "，已逾期" : ""}</Fact>
      </Facts>,
      detail: "选了建议恢复也不会恢复业务，要另外提交恢复审批，由另一位超级管理员批准。",
      effect: <StatusTag tone="neutral" filled>业务继续关停</StatusTag>,
      statedBrief: { impact: "只写下处理结论，业务继续关停，不会恢复。", check: "核对触发值和阈值，理由写清判断依据。" },
      confirmLabel: "确认补录，业务仍关停",
      reasonPlaceholder: "例如：核实过的触发原因、工单号",
      businessForm: {
        kind: "multi-field",
        fields: [{ key: "decision", label: "复核结论", current: "", inputKind: "select", options: AUTO_CONFIRM_DECISIONS, optionLabels: AUTO_CONFIRM_DECISION_LABELS }],
      },
      run: (reason, _newValue, businessValue) => sendCommand(`backfill|${row.incidentId}`, {
        label: `补录 ${name}结论`, locks: [row.key], reason, okText: `${name}自动关停结论已补录`,
        command: { kind: "backfill", gate: row.key, incidentId: row.incidentId, decision: businessValue?.decision as "keep_disabled" | "recommend_restore" },
      }),
    });
  };

  /** 业务卡底部只有一个动作，后果收进名称旁的提示图标（DP-06）。 */
  const cardAction = (gate: JGate): ReactNode => {
    if (UNAVAILABLE_GATES[gate.key]) return undefined;
    const block = blockOf(gate.key);
    if (gate.enabled) return canKill ? <Button variant="danger-outline" disabledReason={block} onClick={() => killGate(gate)}>关停</Button> : undefined;
    const approval = restoreApprovals.find((row) => row.obj === gate.key);
    if (approval) return reach("/platform/audit", "platform_a2_read")
      ? <Link className="rd-link" href={`/platform/audit?domain=J&object=${encodeURIComponent(gate.key)}`}>到操作记录与审批核对</Link>
      : <span className="rd-note">请有权管理员核对原审批。</span>;
    const backfill = backfillOf(gate.key);
    if (backfill) return canKill ? <Button disabledReason={block} onClick={() => confirmAutoTrigger(backfill)}>补录结论</Button> : undefined;
    if (!canResume) return undefined;
    if (approvalsLoading || approvalsError) return <Button disabledReason={approvalsLoading ? "正在加载恢复审批状态，读完再操作" : approvalsError}>提交恢复审批</Button>;
    // 按钮写动作，状态写在标签上（DT-20）。
    if (gate.coveragePrecheckRequired && !covPass) return <Button disabledReason={recoveryBlock}>提交恢复审批</Button>;
    return <Button disabledReason={block} onClick={() => resumeGate(gate)}>提交恢复审批</Button>;
  };

  const gateHelp = (gate: JGate) => {
    if (UNAVAILABLE_GATES[gate.key]) return [{ k: "状态", v: UNAVAILABLE_GATES[gate.key].detail }, { k: "最近变更", v: gate.lastChange || "—" }];
    const backfill = backfillOf(gate.key);
    return [
      { k: "控制", v: gateCopy(gate).cap },
      ...(GATE_COPY[gate.key] ? [{ k: "关停范围", v: gateCopy(gate).desc }] : []),
      { k: "资金影响", v: IMPACT_LABEL[gate.coverageImpactCategory] },
      { k: "最近变更", v: gate.lastChange || "—" },
      { k: "操作后果", v: gate.enabled ? "关停不查覆盖率，确认后立即生效。"
        : backfill ? "先补录结论才能恢复，补录不会恢复业务。"
          : gate.coveragePrecheckRequired ? (gate.key === "gift_code" ? "提交应急审批，批准后生效；批准时重查当前覆盖率（不叠加未领取礼品码的金额），失败仍待批。" : "提交应急审批，批准后生效；批准时重查覆盖率，失败仍待批。") : "提交应急审批，批准后生效；免费试用免查覆盖率。" },
      { k: "谁能恢复", v: "另一位超级管理员批准，不能批自己的申请。" },
    ];
  };

  const conclusionFacts = overdue.length > 0
    ? <><b>{overdue.length}</b> 项待补录已逾期，已关停 {killed} 个业务</>
    : <>业务开关：已关停 <b>{killed}</b> 个业务{backfills.length > 0 && <>，<b>{backfills.length}</b> 项待补录</>}</>;
  const nextStepHelp = canResume ? "风险解除后，到业务卡点「提交恢复审批」；批准前仍关停。" : "风险解除后，请有恢复权限的同事提交审批；批准前仍关停。";
  // 审批人写在页头副标题，结论第二行只写下一步；问号补第二行没有的事（DT-12）。
  const approvalHelp = "发起人不能批自己的申请。提交后业务卡标「恢复待审批」，申请在应急审批队列置顶。";
  const resumeBlocked = !covPass && killedGates.some((gate) => gate.coveragePrecheckRequired);

  const statBand = (
    <ListBand label="业务开关摘要" items={[
      { key: "live", label: "在线 / 可用业务", dot: liveCount < availableGates.length ? "warn" : "ok", tone: liveCount < availableGates.length ? "warn" : "ok", value: `${liveCount} / ${availableGates.length}`, explain: { label: "在线 / 可用业务的口径", content: "只算可用的业务，暂不可用的不算在内。" } },
      { key: "emergency", label: "自动或批量关停", dot: data.stats.emergencyGateCount > 0 ? "warn" : "neutral", tone: data.stats.emergencyGateCount > 0 ? "warn" : "neutral", value: String(data.stats.emergencyGateCount), unit: "项", explain: { label: "自动或批量关停的口径", content: "由自动规则、批量应急或应急预案联动关停的业务。" } },
      { key: "blocked", label: "未能恢复", dot: "neutral", value: String(data.stats.coverageBlockedCount), unit: "次", explain: { label: "未能恢复的口径", content: "因覆盖率或估值检查没通过、没能恢复的累计次数，不是现在受限的业务数。" } },
      { key: "coverage", label: "兑付覆盖率", dot: covPass ? "ok" : "danger", tone: covPass ? "ok" : "danger", value: coverageReady ? pct(COV) : "暂时无法判断", sub: `红线 ${RED}%`, explain: { label: "兑付覆盖率的口径", content: `储备除以应付款，${coverageGapText}。恢复提现、兑换、创世节点或礼品码开关批准时，系统重查当前覆盖率（不叠加未领取礼品码的金额）；只有免费试用免查。` } },
    ]} />
  );

  return (
    <>
      {header}
      {recoveryPanel}

      {overdue.length > 0 ? (
        // 结论和汇总带要是相邻的兄弟才能合成一块（CP-90）；外层 display: contents 只留逾期提示的锚点。
        <div className="rd-contents" data-proof="j1-backfill-overdue-banner">
          <Conclusion state="danger" strong hint={<>
              {overdue.slice(0, 3).map((row, index) => <span key={row.incidentId}>{index > 0 && " · "}{operatorCopyText(row.name)}（截止 {timeText(row.dueAt)}）</span>)}
              {overdue.length > 3 && <span> · 另有 {overdue.length - 3} 项</span>}
              <div>到业务卡点「补录结论」。{resumeBlocked && recoveryBlock}</div>
            </>} explainTitle="逾期结论怎么补录" explain="相关业务已停止，但还没写处理结论。逾期事项不会自动消失，请值班同事马上补录，或交给值班主管处理。">{conclusionFacts}</Conclusion>
          {statBand}
        </div>
      ) : backfills.length > 0 ? (
        <Conclusion state="warn" hint={<>到业务卡点「补录结论」，再判断是否恢复。{resumeBlocked && <div>{recoveryBlock}</div>}</>} explainTitle="自动关停后怎么处理" explain="自动关停后要写清为什么关。到业务卡上点「补录结论」，补录不会恢复业务。">{conclusionFacts}</Conclusion>
      ) : killed > 0 ? (
        <Conclusion state="warn" hint={<>{nextStepHelp}{resumeBlocked && <div>{recoveryBlock}</div>}</>} explainTitle="恢复审批怎么走" explain={approvalHelp}>{conclusionFacts}</Conclusion>
      ) : pending.length + visibleRestores.length > 0 ? (
        // 结果未知的几项由上方的提醒逐条说，这里不再数一遍，也不报绿（同 J2）。
        <Conclusion state="neutral" explainTitle="为什么不是绿色" explain="上方有结果未知的操作。业务卡读到的是现在的状态，不能当成那次操作的结果。">业务开关：可用业务全部开启</Conclusion>
      ) : restoreApprovals.length > 0 ? (
        <Conclusion state="warn" hint="到业务卡上核对原审批。">业务开关：可用业务全部开启，<b>{restoreApprovals.length}</b> 项恢复申请待审批</Conclusion>
      ) : (
        <Conclusion state="ok">业务开关：可用业务全部开启，没有要处理的事</Conclusion>
      )}

      {overdue.length === 0 && statBand}

      {approvalsError && <Notice tone="warn">{approvalsError}</Notice>}
      <ControlGrid label="业务开关">
        {gates.map((gate) => {
          const name = operatorCopyText(gate.name);
          const backfill = backfillOf(gate.key);
          return (
            <ControlCard key={gate.key} title={name} icon={GATE_ICON[gate.key] ?? Power} tone={UNAVAILABLE_GATES[gate.key] ? "neutral" : gate.enabled ? "ok" : backfill?.overdue ? "danger" : "warn"}
              explain={gateHelp(gate)}
              status={<>
                {UNAVAILABLE_GATES[gate.key] ? <><StatusTag tone="neutral" icon={Ban}>暂不可用</StatusTag><span className="rd-note">{UNAVAILABLE_GATES[gate.key].note}</span></> : gate.enabled ? <StatusTag tone="ok">在线</StatusTag> : <StatusTag tone="warn" icon={Power}>已关停</StatusTag>}
                {restoreApprovals.filter((row) => row.obj === gate.key).map((row) => <span key={row.id}><StatusTag tone="warn" icon={Clock3}>恢复待审批</StatusTag> <span className="rd-note">审批号 <span className="rd-keep">{row.id}</span></span></span>)}
                {UNAVAILABLE_GATES[gate.key] && restoreApprovals.some((row) => row.obj === gate.key) && reach("/platform/audit", "platform_a2_read") && <Link className="rd-link" href={`/platform/audit?domain=J&object=${encodeURIComponent(gate.key)}`}>核对原审批</Link>}
                {gate.emergency && <StatusTag tone="warn" icon={Siren}>应急</StatusTag>}
                {backfill && (backfill.overdue ? <StatusTag tone="danger">已逾期</StatusTag> : <StatusTag tone="warn">待补录</StatusTag>)}
                {!UNAVAILABLE_GATES[gate.key] && !gate.enabled && !backfill && gate.coveragePrecheckRequired && !covPass && <StatusTag tone="warn">恢复受阻</StatusTag>}
              </>}
              select={!UNAVAILABLE_GATES[gate.key] && gate.enabled && canBatchKill ? <Checkbox data-proof="j1-gate-select" checked={!!sel[gate.key]} disabled={locks.has(gate.key)} onChange={() => setSel((state) => ({ ...state, [gate.key]: !state[gate.key] }))} aria-label={`勾选${name}纳入批量关停`} title={`勾选${name}纳入批量关停`} /> : undefined}
              action={cardAction(gate)} />
          );
        })}
      </ControlGrid>

      {canBatchKill && (
        <div className="rd-control-batch">
          <BatchBar summary={<><b data-proof="j1-batch-count">已选 {selOnCount} 项业务</b>{liveCount === 0 && " · 所有业务都已关停"}</>}
            hint={<AutoGloss>遇监管点名、法务事件时，在业务卡右上角勾选多个业务，一次全部关停，立即生效。</AutoGloss>}>
            <Button variant="danger-outline" disabledReason={contentLoading ? READING : selOnCount === 0 ? (liveCount === 0 ? "所有业务都已关停，没有可关停的业务。要再用批量关停，先在业务卡上提交恢复审批，批准后再操作。" : "先在业务卡右上角勾选要关停的业务") : undefined} onClick={launchBatch}>立即应急关停</Button>
          </BatchBar>
        </div>
      )}

      {backfills.length > 0 && (
        <Panel title="自动关停待补录" sub={`时间为${businessZone().label}`} explain="核对触发值，写下处理结论。补录不会恢复业务，补完从这里移除。" flush>
          <Table label="自动关停待补录">
            <thead><tr><Th>业务 · 规则</Th><Th align="right">触发值 / 阈值</Th><Th>截止时间 · 触发时间</Th><Th>状态</Th>{canKill && <Th align="right">操作</Th>}</tr></thead>
            <tbody>
              {backfills.map((row) => (
                <Tr key={row.incidentId}>
                  <Td><Cell main={operatorCopyText(row.name)} sub={autoRuleName(row.ruleId)} /></Td>
                  <Td align="right"><Cell num main={`${signalOf(row).value} / ${signalOf(row).threshold}`} /></Td>
                  <Td><Cell num main={<ListTime value={row.dueAt} />} sub={<ListTime value={row.triggeredAt} />} /></Td>
                  <Td>{row.overdue ? <StatusTag tone="danger">已逾期</StatusTag> : <StatusTag tone="warn">待补录</StatusTag>}</Td>
                  {canKill && <Td align="right"><Button size="sm" disabledReason={blockOf(row.key)} onClick={() => confirmAutoTrigger(row)}>补录结论</Button></Td>}
                </Tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      )}

      <Fold title="恢复业务前 · 备付金检查" explain="提现、兑换、创世节点和礼品码开关恢复需提交应急审批。批准时重查当前覆盖率（不叠加未领取礼品码的金额），检查不通过仍待批，业务继续关停；只有免费试用免查。"
        icon={ShieldCheck} tone={covPass ? "role-1" : "danger"}
        summary={covPass ? "可以发起恢复审批" : data.coverage.valuationReliable ? "现在不能发起恢复审批" : "估值不可靠，禁止发起恢复审批"}
        alert={!covPass} alertTone="danger"
        open={folds.coverage ?? (killed > 0 || !covPass)} onOpenChange={(open) => setFolds((state) => ({ ...state, coverage: open }))}>
        {/* 有业务等恢复时结论已经写了这句，同一件事只写一处（DT-12）。 */}
        {recoveryBlock && !resumeBlocked && <Notice tone="danger" title="资金业务恢复受阻">{recoveryBlock}</Notice>}
        {coverageReady && <Figure width={560} stack="wide" graphic={
          <ThresholdMeter label="兑付覆盖率和恢复红线" rows={[{ key: "coverage", label: "当前", value: COV, text: pct(COV), tone: covPass ? "ok" : "danger" }]}
            marks={[{ key: "red", text: `恢复红线 ${RED}%`, value: RED, tone: "danger" }]} />
        }>
          <Facts>
            <Fact k="检查结果">{covPass ? "通过" : "不通过"} · {coverageGapText}</Fact>
          </Facts>
        </Figure>}
      </Fold>

      <Fold title="功能开关总表" explain="关停立即生效；恢复要提交审批，批准前仍关停，都要写理由。提现关停还会停止未派发的链上打款，已交给打款渠道的单照常处理，不保证撤回。"
        icon={ScrollText} tone="role-other" summary={`${gates.length} 个业务开关`}
        actions={reach("/platform/audit", "platform_a2_read") ? <Link className="rd-link" href="/platform/audit?domain=J">查看操作记录与审批</Link> : undefined}
        open={!!folds.table} onOpenChange={(open) => setFolds((state) => ({ ...state, table: open }))}>
        <Table label="功能开关总表">
          <thead><tr><Th>业务开关 · 控制的能力</Th><Th>状态</Th><Th>资金影响</Th><Th><AutoGloss>恢复需备付金</AutoGloss></Th><Th>最近变更</Th></tr></thead>
          <tbody>
            {gates.map((gate) => (
              <Tr key={gate.key}>
                <Td><Cell full main={operatorCopyText(gate.name)} sub={UNAVAILABLE_GATES[gate.key]?.detail ?? <>{gateCopy(gate).cap} <Explain label={`${operatorCopyText(gate.name)}控制范围`} content={<AutoGloss>{gateCopy(gate).desc}</AutoGloss>} /></>} /></Td>
                <Td><Cell main={UNAVAILABLE_GATES[gate.key] ? <StatusTag tone="neutral" icon={Ban}>暂不可用</StatusTag> : gate.enabled ? <StatusTag tone="ok">在线</StatusTag> : <StatusTag tone="warn" icon={Power}>已关停</StatusTag>} sub={gate.emergency ? "应急" : undefined} /></Td>
                <Td>{UNAVAILABLE_GATES[gate.key] ? "—" : <KeepText text={IMPACT_LABEL[gate.coverageImpactCategory] ?? ""} phrases={IMPACT_KEEP} />}</Td>
                <Td>{UNAVAILABLE_GATES[gate.key] ? "—" : gate.coveragePrecheckRequired ? "需" : "不需"}</Td>
                <Td><Cell num main={gate.lastChange.split(" · ")[0] || "—"} sub={gate.lastChange.split(" · ").slice(1).join(" · ") || undefined} /></Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </Fold>

      <Fold title="应急处置参数" icon={SlidersHorizontal} tone="role-4" summary={`${data.emergencySla.length} 项`}
        open={!!folds.sla} onOpenChange={(open) => setFolds((state) => ({ ...state, sla: open }))}>
        <ConfigList label="应急处置参数">
          {data.emergencySla.map((row) => (
            <ConfigRow key={row.id} name={row.k} what={<AutoGloss>{plainRuleText(row.d)}</AutoGloss>}
              when={row.id === "recoverGate" ? "只读，跟随备付金红线" : "保存后立即生效，只影响之后的自动关停"}
              value={row.id === "recoverGate" ? "跟随红线" : unitText(row.v, row.unit)}
              action={row.id === "recoverGate"
                ? (reach("/overview/dual-ledger") ? <Link className="rd-link" href="/overview/dual-ledger" prefetch={false} title="恢复门槛跟随备付金红线，如需调整请前往备付金页面">去看红线 →</Link> : undefined)
                : canWrite ? (describedBy) => <Button size="sm" aria-describedby={describedBy} disabledReason={blockOf(`sla:${row.id}`)} onClick={() => adjEmer(row)}>调整</Button> : undefined} />
          ))}
        </ConfigList>
      </Fold>

      <Fold title="应急判定与自动关停规则" icon={CalendarClock} tone="role-3"
        summary={backfills.length === 0 ? `${data.autoRules.length} 条规则，当前没有待补录事项` : `${data.autoRules.length} 条规则`}
        open={!!folds.rules} onOpenChange={(open) => setFolds((state) => ({ ...state, rules: open }))}>
        <ConfigList label="应急判定与自动关停规则">
          {data.autoRules.map((rule) => {
            const source = RULE_SOURCE[rule.id];
            return (
              <ConfigRow key={rule.id} name={`${rule.nm} · ${plainRuleText(rule.tag)}`}
                what={RULE_TEXT[rule.id] ? <RuleCondition text={RULE_TEXT[rule.id](rule)} /> : rule.cond.map((part, index) => {
                  if (!part) return null;
                  // R2、R3 的阈值可变，条件文字跟当前值走，后端给的是固定文字（F04）。
                  const text = index !== 1 ? part : rule.id === "tamperCluster" ? `${rule.thr} ${rule.unit}` : rule.id === "maturityGap" ? ruleValue(rule) : part;
                  return index % 2 ? <b key={index}>{operatorCopyText(text)}</b> : <RuleCondition key={index} text={operatorCopyText(text)} />;
                })}
                when={`${ruleModeText(rule)}${rule.adjustable ? "；保存后立即生效" : ""}`}
                note={rule.refNote || undefined}
                value={rule.id === "regulatoryDirective" ? "人工关停" : rule.tamperAdvisory?.actualThreshold === null ? "读不出"
                  : rule.thresholdSource === "DEFAULT" ? <>{ruleValue(rule)} <StatusTag tone="neutral" explain="这条阈值还没保存过，现在按系统默认值判断；第一次保存后按你存的值。">默认值</StatusTag></> : ruleValue(rule)}
                action={rule.adjustable && canWrite
                  ? (describedBy) => <Button size="sm" aria-describedby={describedBy} disabledReason={blockOf(`rule:${rule.id}`)} onClick={() => adjRule(rule)}>调整</Button>
                  : source && reach(source) ? <Link className="rd-link" href={source} prefetch={false} title={rule.refTitle}>去设置 →</Link> : undefined} />
            );
          })}
        </ConfigList>
      </Fold>

      {releaseModal}
    </>
  );
}

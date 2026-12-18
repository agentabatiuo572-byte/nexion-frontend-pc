"use client";
import { permName } from "@/lib/admin/rbac-labels";
import { APPROVAL_REPLAY_RELEASE, canCreateRecoveryProposal, canReadOwnRecoveryProposal, currentRecoveryActor, recoveryQueryConclusion } from "@/lib/admin/abe-recovery-access";
import { isRetryExpired } from "@/lib/admin/pending-mutation-store";
import { eCommandClosureOffer } from "@/lib/admin/e-command-investigation";

/**
 * D6 汇率设置（配置页，PG-46）：先看用户现在按什么价下单（买入价），再改基准价、买入点差、报价有效期，调整历史收起，相关页面在页底。
 * 三项共用一个版本号；基准价上调或最终充值报价下降走资金审批，其他方向直接保存。
 * 写操作照提现审核：先存原操作再发；明确被拒留在框里，版本冲突读最新后重开，结果未知转页面上方的待确认（OP-91～OP-97）。
 */
import { useReach } from "@/lib/nav/use-reach";
import { cancelPageDeparture, type LeaveIntent, type PageDeparture } from "@/lib/nav/leave-navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Coins, History, RefreshCw, SlidersHorizontal } from "lucide-react";
import { AdminIdentityCell, AdminIdentityInline, BlockState, Button, Cell, Change, Conclusion, ConfigList, ConflictBar, ConfigRow, Decision, Drawer, Explain, Fact, Facts, Field, KeepText, Fold, ListBand, Notice, NumberInput, PageHeader, Panel, ReleaseModal, StatusTag, Table, TableMessage, Td, Th, Tr, ListTime } from "@/app/components/rd";
import { createA2OperationProposal, fetchA2Operation, fetchA2ProposalByKey, type A2OperationRow } from "@/lib/admin/a2-client";
import { roleLabel } from "@/lib/nav/console-nav";
import { maskAuditActor } from "@/lib/admin/audit-actor";
import { businessClock, businessZone, formatBusinessTimeFull } from "@/lib/admin/business-time";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { explicitRejectionCode, isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { FundCheckButtons, FundClosureModal, FundRecoveryPanel, fundRecoveryStatus, type FundSettled } from "../fund-command-check";
import { foundReceiptNext, pendingReplayReason } from "../recovery-panel";
import { CommandClosureModal } from "../e-tabs/e-command-check";
import { checkFundCommand, fundCommandOrigin, fundCommandSettled, fundInvestigationAccess, type FundCommandOrigin, type FundCommandEvidence, type FundInvestigationOutcome } from "@/lib/admin/fund-command-investigation";
import { dConfigCommandOrigin, isDConfigCommandOrigin, queryDConfigCommand } from "@/lib/admin/d-config-command-investigation";
import { createPendingMutationStore, createPendingRecovery, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import {
  d6QuoteRate,
  DRequestError,
  loadD6FxQuote,
  parseD6ApprovalValues,
  preflightD6FxQuote,
  updateD6FxQuote,
  type D6FxQuote,
} from "@/lib/admin/d-client";
import { FX_SPREAD_MAX } from "@/lib/admin/payout-vnd-contract";
import { useAdminAuth } from "@/lib/store/admin-auth";
import type { ActionConfirmReq, DCtx } from "./types";
import { LeaveDialog, useNavigationLeaveGuard } from "../i-tabs/i5-writes";

type ParamKey = "baseRateVndPerUsdt" | "buySpreadPct" | "lockWindowMinutes";
type FxValues = Pick<D6FxQuote, ParamKey>;
type HistoryRow = D6FxQuote["history"][number];

/** 三项的说明直接写在这里：只有三项，只这页用（重构说明 3.3）。scope 是确认框「说明」，只写范围，生效方式由标签说。 */
const PARAMS = [
  {
    key: "baseRateVndPerUsdt", label: "基准价", unit: "₫/USDT", min: 20_000, max: 35_000, step: 1,
    what: "人工设定的 1 USDT 折合越南盾基准",
    when: "基准价上调或买入价下降，另一位超级管理员批准后生效；其他方向保存即生效，已下的单不变",
    where: "App 和 H5 充值页「银行卡支付」的「牌价」这一行；App 和 H5 银行卡提现确认页「每 USDT 兑换 VND」",
    effect: "买入价跟着变，银行卡提现的新报价也跟着变",
    scope: "影响之后的新付款单和新的提现报价，已下的单不变。",
    hint: "整数，20,000–35,000",
    impact: "用户下单和提现报价都用新价",
    check: "核对新值和改后的买入价，理由写清调价依据。",
    placeholder: "例如：工单号、参考的市场价",
    done: "基准价已更新，新付款单和新的提现报价起生效",
  },
  {
    key: "buySpreadPct", label: "买入点差", unit: "%", min: 0, max: FX_SPREAD_MAX, step: 0.01, maxDecimals: 2,
    what: "基准价上加的比例，算出买入价",
    when: "买入价下降，另一位超级管理员批准后生效；其他方向保存即生效，只影响新付款单",
    where: "App 和 H5 充值页「银行卡支付」的「牌价」这一行",
    effect: "买入价跟着变，提现报价不变",
    scope: "只影响之后的新付款单，已下的单不变。",
    hint: `0–${FX_SPREAD_MAX}%，最多两位小数`,
    impact: "用户下单的买入价跟着变，提现报价不变",
    check: "核对新值和改后的买入价，理由写清调价依据。",
    placeholder: "例如：工单号、参考的市场价",
    done: "买入点差已更新，新付款单起生效",
  },
  {
    key: "lockWindowMinutes", label: "报价有效期", unit: "分钟", min: 5, max: 120, step: 1,
    what: "用户在充值页下单后，买入价能锁定多久",
    when: "立即生效，只对充值页新建的付款单生效，已下的单不变",
    where: "App 和 H5 充值页「银行卡支付」的「牌价」这一行",
    note: "只管充值页「银行卡支付」新建的付款单。买设备用银行卡付款的报价最长 15 分钟，不受这项影响；提现报价的时长在「越南盾提现参数」改。",
    effect: "之后在充值页新建的付款单按新的时长锁定买入价",
    scope: "只影响之后在充值页新建的付款单，已下的单不变。",
    hint: "整数，5–120 分钟",
    impact: "只管充值页新建付款单的锁价时长",
    check: "核对新的锁价时长，理由写清为什么改。",
    placeholder: "例如：工单号、用户反馈的付款时间",
    done: "报价有效期已更新，新付款单起生效",
  },
] as const;
type Param = (typeof PARAMS)[number];
const paramOf = (key: ParamKey) => PARAMS.find((param) => param.key === key)!;

const READING = "正在加载最新数据，读完再操作";
const LOCKED = "先处理上方结果未知的修改，再调整";
const NO_WRITE = "这个账号现在没有调整权限，不能重试，请在调整历史里核对";
const RETRY_AGAIN = "原操作已被拒绝，再重试结果一样";
/** 过期、还没查询时展开后的出路：行内已经说了不能重试、先查询，这里只说查到以后谁来核查结案。 */
const EXPIRED_CLOSE_HERE = "查到原结果后，可以在这一行核查结案。";
const EXPIRED_CLOSE_OTHER = "查到原结果后，请有调查权限的超级管理员核查结案。";
const EXPIRED_NO_QUERY = "这个账号查不了原审批单，请有调查权限的超级管理员查询并核查结案。";

function vnd(value: number) {
  return value.toLocaleString("en-US");
}

/** 页面上的值，带单位，不舍入。 */
function valueText(key: ParamKey, value: number) {
  if (key === "buySpreadPct") return `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
  if (key === "lockWindowMinutes") return `${value} 分钟`;
  return `${vnd(value)} ₫/USDT`;
}

/** 列表和待确认条写到分钟，抽屉里写到秒。 */
const minuteText = (value: string) => formatBusinessTimeFull(value, "—").slice(0, 16);

function historyBefore(row: HistoryRow): FxValues {
  return { baseRateVndPerUsdt: row.beforeBaseRateVndPerUsdt, buySpreadPct: row.beforeBuySpreadPct, lockWindowMinutes: row.beforeLockWindowMinutes };
}

/** 一条调价记录改了哪几项。列表只列改了的，三项完整的前后值在抽屉里。 */
function historyChanges(row: HistoryRow) {
  const before = historyBefore(row);
  return PARAMS.filter((param) => before[param.key] !== row[param.key]).map((param) => ({ param, before: before[param.key], after: row[param.key] }));
}

function changeText(key: ParamKey, before: number, after: number) {
  const unitless = (value: number) => key === "baseRateVndPerUsdt" ? vnd(value) : key === "lockWindowMinutes" ? String(value) : valueText(key, value);
  return `${paramOf(key).label} ${unitless(before)} → ${valueText(key, after)}`;
}

/** 一次写操作的全部内容。结果未知时原样保存，重试只能发这一份（OP-92、OP-94）。 */
type FxCommand = { param: ParamKey; values: FxValues; before: number; after: number; expectedVersion: number; reason: string; operator: string; proposal?: Parameters<typeof createA2OperationProposal>[0] };
type PendingFx = PendingMutationRecord & FxCommand & { commandOrigin?: FundCommandOrigin };
/** 三项共用一个版本号，待确认锁整组，指纹只有一个。 */
const SCOPE = "d6|fx-quote";

const pendingFx = createPendingMutationStore<PendingFx>({
  storageKey: "nexion-admin-d6-fx-commands-v1",
  // 过了 24 小时不能再用原号重试，记录和锁都留着，等人核对（OP-96）。
  retainExpiredRecords: true,
  isValidRecord: (record) => PARAMS.some((param) => param.key === record.param)
    && !!record.values && PARAMS.every((param) => Number.isFinite(record.values[param.key]))
    && [record.before, record.after, record.expectedVersion].every(Number.isFinite)
    && typeof record.reason === "string" && record.reason.length > 0
    && typeof record.operator === "string"
    && (record.proposal === undefined || record.proposal.command?.op === "d6_fx_quote" && record.proposal.reason === record.reason)
    && (record.proposal !== undefined || isDConfigCommandOrigin(record.commandOrigin, "D6")),
});

const fxRecovery = createPendingRecovery(pendingFx, {
  capability: () => "receipt",
  canReplay: record => {
    const rights = currentRecoveryActor(record.commandOwnerId)?.authorities ?? [];
    return rights.includes("finance_d6_manage") && (!record.proposal || canCreateRecoveryProposal(rights));
  },
  explicitRejectionCode,
});

async function queryD6DirectCommand(record: PendingFx, evidence?: FundCommandEvidence) {
  const saved = pendingFx.list().find(row => row.commandKey === record.commandKey && !row.proposal);
  if (!saved) throw new Error("INVESTIGATION_ORIGINAL_NOT_FOUND_REMAINS_LOCKED");
  return queryDConfigCommand(saved, "D6", evidence);
}

function fxCommandKey() {
  const uuid = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random().toString(36).slice(2)}`;
  return `d6-fx-${uuid.replaceAll("-", "").slice(0, 16)}`;
}

const fxReasonCode = (error: unknown) => error instanceof DRequestError ? error.reasonCode
  : error instanceof Error && "backendMessage" in error ? String(error.backendMessage) : undefined;
const isConflict = (error: unknown) => fxReasonCode(error) === "FX_QUOTE_VERSION_CONFLICT";

/** 重试被拒的原因只写发生了什么，不带「刷新后重试」这类动作句：下一步由待确认条统一给。 */
function retryRejectedReason(cause: unknown) {
  const code = fxReasonCode(cause) ?? (cause instanceof Error ? cause.message : undefined);
  if (code === "FX_QUOTE_VERSION_CONFLICT") return "这期间这组汇率被别人改过，原操作没有再执行。";
  if (code === "FX_QUOTE_NO_CHANGES") return "现在的值已经和原操作要改成的一样，原操作没有再执行。";
  return `${displayAdminError(cause).split("；")[0].replace(/[。.]$/, "")}。`;
}

export function D6Fx({ ctx }: { ctx: DCtx }) {
  const reach = useReach();
  const { toast, openActionConfirm } = ctx;
  const session = useAdminAuth((state) => state.session);
  const operator = session?.operator || session?.username || "";
  const authorities = session?.authorities ?? [];
  const canManage = authorities.includes("finance_d6_manage");
  const canReadApproval = authorities.includes("platform_a2_read");
  const canQueryOriginal = canReadOwnRecoveryProposal(authorities);
  const proposalBlocked = !canCreateRecoveryProposal(authorities) ? "这个账号没有发起审批的权限" : undefined;
  const [data, setData] = useState<D6FxQuote | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [readAt, setReadAt] = useState("");
  const [pending, setPending] = useState<PendingFx | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [pendingNote, setPendingNote] = useState("");
  const [releasing, setReleasing] = useState(false);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ param: Param; quote: D6FxQuote; value: string; touched: boolean } | null>(null);
  const [leaving, setLeaving] = useState<{ resume?: PageDeparture; intent?: LeaveIntent } | null>(null);
  const dirty = !!editing && editing.value !== String(editing.quote[editing.param.key]);
  useNavigationLeaveGuard(dirty, ({ resume, intent }) => setLeaving({ resume, intent }));
  const [approvalValues, setApprovalValues] = useState<FxValues | null>(null);
  const [approvalReadError, setApprovalReadError] = useState("");
  const loadEpoch = useRef(0);
  const syncPending = useCallback(() => setPending(pendingFx.list()[0] ?? null), []);

  /** 读一次。失败清掉旧值，汇率是资金数据，不留旧的（ST-36）；返回 null。旧请求晚到的结果不用。读失败只是没读到，不按写操作的结果未知说（F5）。 */
  const load = useCallback(async () => {
    const epoch = ++loadEpoch.current;
    setLoading(true);
    try {
      const next = await loadD6FxQuote();
      if (epoch !== loadEpoch.current) return null;
      setData(next);
      setApprovalValues(null);
      setApprovalReadError("");
      if (next.approval?.status === "pending") {
        if (canReadApproval) {
          try {
            const detail = await fetchA2Operation(next.approval.operationId).catch(error => {
              if (error instanceof Error && "backendMessage" in error && error.backendMessage === "A2_OPERATION_NOT_FOUND") return null;
              throw error;
            });
            if (epoch !== loadEpoch.current) return null;
            const ticket = detail?.ticket;
            if (!ticket || ticket.id !== next.approval.operationId) throw new Error("原审批单暂未读到");
            setApprovalValues(parseD6ApprovalValues(ticket.after));
          } catch (cause) {
            if (epoch !== loadEpoch.current) return null;
            setApprovalReadError(`待批新值暂时读不到：${displayAdminReadError(cause)}`);
          }
        } else setApprovalReadError("这个账号看不到原审批单的新值，请有权限的同事到「操作记录与审批」核对。");
      }
      setReadAt(businessClock(Date.now()));
      setError("");
      return next;
    } catch (err) {
      if (epoch !== loadEpoch.current) return null;
      setData(null);
      setCurrentId(null);
      setError(displayAdminReadError(err));
      return null;
    } finally {
      if (epoch === loadEpoch.current) setLoading(false);
    }
  }, [canReadApproval]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => syncPending(), [syncPending]);

  /**
   * 写操作只走这一条路（OP-92、OP-93）。新操作先存好再发；明确被拒丢号，留在确认框；
   * 结果未知保号，关框，清掉旧值，重读一次，转成页面上方的待确认。
   * 原号重试的明确拒绝交给恢复入口收尾。
   */
  const sendCommand = async (item: FxCommand, retry?: PendingFx) => {
    if (!retry && pendingFx.get(SCOPE)) throw new Error(LOCKED);
    const key = retry?.commandKey ?? fxCommandKey();
    pendingFx.remember(SCOPE, key, { ...item, commandOrigin: retry ? retry.commandOrigin : item.proposal ? fundCommandOrigin("POST", "/api/admin/platform/audit/operations", "finance_d6_read") : dConfigCommandOrigin("D6") });
    if (!pendingFx.isDurablyStored(SCOPE, key)) {
      if (!retry) pendingFx.forget(SCOPE, key);
      throw new Error("浏览器存不下这次操作，没有提交。换一个窗口再试。");
    }
    let ticket: A2OperationRow | undefined;
    try {
      if (item.proposal) ticket = await createA2OperationProposal(item.proposal, key, true);
      else await updateD6FxQuote(item.values, item.expectedVersion, item.reason, item.operator, key);
    } catch (cause) {
      const rejected = isExplicitRejection(cause);
      if (rejected && !retry) pendingFx.forget(SCOPE, key);
      syncPending();
      if (rejected || isPermissionDenied(cause)) throw cause;
      loadEpoch.current += 1;
      setData(null);
      toast("保存结果未知，不要重新修改。先看页面上方的提示。", "warn");
      await load();
      return;
    }
    pendingFx.forget(SCOPE, key);
    syncPending();
    // 写回执不包含最近审批，原号重试还可能拿到旧快照，始终回读当前配置和审批。
    await load();
    toast(ticket ? `审批单 ${ticket.id} · ${ticket.status === "pending" ? "等待另一位超级管理员批准，当前买入价不变" : "已找回原单，请核对审批结果"}` : paramOf(item.param).done, "success");
  };

  /** 按原操作重试：同命令号、同内容、同理由、同版本号，不接受新输入（OP-94）。 */
  const retryPending = async (record: PendingFx) => {
    if (fxRecovery.state(record).replayBlock) return;
    setPendingNote("");
    setRetrying(true);
    try {
      await fxRecovery.replay(record, original => sendCommand(original, original));
    } catch (cause) {
      if (isPermissionDenied(cause)) announcePermissionDenied();
      if (explicitRejectionCode(cause)) syncPending();
      else setPendingNote(`这次没能确认结果：${retryRejectedReason(cause)}原操作继续保留。`);
    } finally {
      setRetrying(false);
    }
  };

  const [proposalReadErrors, setProposalReadErrors] = useState<Record<string, string>>({});
  const [investigationResults, setInvestigationResults] = useState<Record<string, FundInvestigationOutcome>>({});
  const [closing, setClosing] = useState(false);
  const [settled, setSettled] = useState<FundSettled[]>([]);
  const checkProposalInvestigation = async (record: PendingFx, evidence?: FundCommandEvidence) => {
    setRetrying(true);
    try {
      const receipt = await checkFundCommand(record, evidence);
      setInvestigationResults(current => ({ ...current, [record.commandKey]: { receipt } }));
      if (fundCommandSettled(receipt)) {
        pendingFx.forget(record.fingerprint, record.commandKey);
        setSettled(current => [...current.filter(item => item.key !== record.commandKey), { key: record.commandKey, label: `把${paramOf(record.param).label}改成 ${valueText(record.param, record.after)}`, status: receipt!.originalStatus, proposal: true }]);
        syncPending(); setPendingNote(""); await load();
      }
      return receipt;
    } catch (cause) {
      const error = displayAdminError(cause);
      // 结案失败由结案框自己说，不覆盖这一行上次查询的结果。
      if (!evidence) setInvestigationResults(current => ({ ...current, [record.commandKey]: { error } }));
      throw cause;
    } finally { setRetrying(false); }
  };
  /** 直接修改：按原请求查原结果，业务上确认成功或核查确认才解除；查到的结论写在这一行。 */
  const settleDirect = async (record: PendingFx, status: FundSettled["status"]) => {
    pendingFx.forget(record.fingerprint, record.commandKey);
    setSettled(current => [...current.filter(item => item.key !== record.commandKey), { key: record.commandKey, label: `把${paramOf(record.param).label}改成 ${valueText(record.param, record.after)}`, status }]);
    syncPending(); setPendingNote("");
    await load();
  };
  const lookupDirect = async (record: PendingFx) => {
    setRetrying(true);
    try {
      const result = await fxRecovery.query(record, async original => {
        const result = await queryD6DirectCommand(original);
        return { ...result, conclusion: recoveryQueryConclusion(result.receipt?.originalStatus ?? "NOT_FOUND") };
      });
      if (!result) return;
      const { receipt, settled: done } = result;
      setInvestigationResults(current => ({ ...current, [record.commandKey]: { receipt } }));
      if (done) await settleDirect(record, receipt?.originalStatus ?? "SUCCEEDED");
    } catch (cause) {
      setInvestigationResults(current => ({ ...current, [record.commandKey]: { error: displayAdminReadError(cause) } }));
    } finally { setRetrying(false); }
  };
  const releasePending = (record: PendingFx) => {
    if (!pendingFx.list().some(row => row.commandKey === record.commandKey && row.replayRejection)) return;
    setReleasing(false);
    // Legacy manual release is separate from evidence-based command closure.
    pendingFx.forget(record.fingerprint, record.commandKey);
    syncPending(); setPendingNote("");
    toast(record.proposal ? "已解除本页这条原操作记录；已经建的审批单不受影响" : "已解除本页这条原操作记录；原操作没有结案时系统仍会阻止新提交", "success");
  };

  /** 只有能读取的两路都明确查无，才可重发原审批申请。 */
  const lookupProposal = async (record: PendingFx) => {
    setRetrying(true);
    setPendingNote("");
    try {
      const result = await fxRecovery.query(record, async original => {
        let ticket: A2OperationRow | null = null;
        let ticketError = "";
        try {
          ticket = await fetchA2ProposalByKey(original.commandKey, true, "a");
          if (ticket && (!ticket.mine || ticket.obj !== original.proposal?.obj
            || (ticket.operationCode && ticket.operationCode !== original.proposal?.command.op))) {
            ticket = null;
            throw new Error("查到的审批单和原申请对不上。");
          }
        } catch (cause) { ticketError = displayAdminReadError(cause); }
        if (ticket) return { ticket, ticketError, outcome: undefined, conclusion: "unknown" } as const;
        const outcome: FundInvestigationOutcome = await (async () => {
          if (!original.commandOrigin) return { receipt: null };
          try { return { receipt: await checkFundCommand(original) }; }
          catch (cause) { return { error: displayAdminReadError(cause) }; }
        })();
        return { ticket, ticketError, outcome, conclusion: ticketError || "error" in outcome || outcome.receipt ? "unknown" : "not-found" } as const;
      });
      if (!result) return;
      setProposalReadErrors(current => ({ ...current, [record.commandKey]: result.ticketError }));
      if (result.outcome) {
        setInvestigationResults(current => ({ ...current, [record.commandKey]: result.outcome! }));
        const receipt = "receipt" in result.outcome ? result.outcome.receipt : null;
        if (fundCommandSettled(receipt)) {
          fxRecovery.settleAcknowledged(record);
          setSettled(current => [...current.filter(item => item.key !== record.commandKey), {
            key: record.commandKey, label: `把${paramOf(record.param).label}改成 ${valueText(record.param, record.after)}`, status: receipt!.originalStatus, proposal: true,
          }]);
          syncPending();
          await load();
        }
        return;
      }
      if (!result.ticket) return;
      fxRecovery.settleAcknowledged(record);
      syncPending();
      await load();
      toast(`已找回原审批单 ${result.ticket.id}，请核对审批进度；当前值以本页回读为准`, "success");
    } catch (cause) {
      setInvestigationResults(current => ({ ...current, [record.commandKey]: { error: displayAdminReadError(cause) } }));
    } finally { setRetrying(false); }
  };

  /** 先填新值再进入共用确认框，方向和按钮始终一致；输入框不随方向跳动。 */
  const openAdjust = (param: Param, quote: D6FxQuote) => setEditing({ param, quote, value: String(quote[param.key]), touched: false });
  const confirmAdjust = (param: Param, quote: D6FxQuote, value: number, formKey = 0, changed?: string, forceApproval = false) => {
    const values: FxValues = { baseRateVndPerUsdt: quote.baseRateVndPerUsdt, buySpreadPct: quote.buySpreadPct, lockWindowMinutes: quote.lockWindowMinutes, [param.key]: value };
    const newRate = d6QuoteRate(values.baseRateVndPerUsdt, values.buySpreadPct);
    const baseIncrease = values.baseRateVndPerUsdt > quote.baseRateVndPerUsdt;
    const approvalRequired = forceApproval || baseIncrease || newRate < quote.quoteRateVndPerUsdt;
    const checkCopy = baseIncrease ? "基准价上调：提交和批准时都查兑付覆盖率，低于红线或读不到可靠结果时不能提交、批准。" : "这次只降低买入价，不查兑付覆盖率，仍要另一位超级管理员批准。";
    const req: ActionConfirmReq = {
      briefKind: "config", action: `调整汇率 · ${param.label}`, title: `调整${param.label}`, formKey,
      detail: param.scope,
      blockedReason: value === quote[param.key] ? "最新值已与输入相同，没有需要提交的修改。" : undefined,
      approval: approvalRequired ? { coverageCheckCopy: checkCopy, disabledReason: proposalBlocked ?? (quote.approval?.status === "pending" ? "已有汇率审批单等待处理，请先核对原单" : undefined) } : undefined,
      effect: approvalRequired ? <StatusTag tone="progress" filled explain="另一位超级管理员批准前，当前值不变；批准时会再核对双方权限，以及这组汇率有没有被改过。">批准后生效</StatusTag> : <StatusTag tone="progress" filled>立即生效</StatusTag>,
      facts: <Facts>
        <Fact k={param.label}><Change from={valueText(param.key, quote[param.key])} to={valueText(param.key, value)} /></Fact>
        {param.key === "lockWindowMinutes" ? <>
          <Fact k="影响范围">之后在充值页「银行卡支付」新建的付款单</Fact>
          <Fact k="不受影响"><KeepText text="买设备用银行卡付款的报价（最长 15 分钟）、提现报价" phrases={["提现报价"]} /></Fact>
        </> : <Fact k="买入价" unit="₫/USDT"><Change from={vnd(quote.quoteRateVndPerUsdt)} to={vnd(newRate)} /></Fact>}
        {approvalRequired && <Fact k="资金检查">{checkCopy}</Fact>}
        {approvalRequired && <Fact k="批准人需有">汇率管理权限和审批批准权限</Fact>}
        {!approvalRequired && quote.approval?.status === "pending" && <Fact k="待批原单" tone="warn">直接保存会改掉这组汇率，这张待批单批准时会因已被改过而不能执行。</Fact>}
        {changed && <Fact k="刚被别人改过" tone="warn">{changed}<p className="rd-note">理由已清空，请按最新的值重写</p></Fact>}
      </Facts>,
      statedBrief: { impact: param.impact, check: param.check }, reasonMin: 8, reasonMax: 200, reasonPlaceholder: param.placeholder,
      confirmLabel: approvalRequired ? "提交审批" : "确认修改，立即生效",
      completionCopy: approvalRequired ? "另一位超级管理员批准后才生效；提交审批不改当前买入价，已下的单不变。" : undefined,
      run: async (reason) => {
        try {
          let proposal: FxCommand["proposal"];
          if (approvalRequired) {
            const preview = await preflightD6FxQuote(values, quote.version, reason);
            proposal = {
              action: "调整汇率", obj: "current", beforeValue: preview.before, afterValue: preview.after,
              operator, operatorRole: roleLabel(session!.role), type: "fund", amplifies: true, sos: false, roleGate: "超管", reason,
              sourceDomain: "D6", target: { domain: "D", type: "fx_quote", id: "current" },
              command: { domain: "D", op: "d6_fx_quote", params: { values: { ...values, expectedVersion: quote.version } } },
            };
          }
          await sendCommand({ param: param.key, values, before: quote[param.key], after: value, expectedVersion: quote.version, reason, operator, ...(proposal ? { proposal } : {}) });
          setEditing(null);
        } catch (cause) {
          const code = fxReasonCode(cause);
          if (isConflict(cause)) openActionConfirm({ ...req, blockedReason: <ConflictBar message="这组汇率刚被别人改过，这次没有保存。加载最新后再核对新值。" onRead={async () => {
            const latest = await load();
            if (!latest) throw new Error("加载最新失败");
            const changes = PARAMS.filter((item) => latest[item.key] !== quote[item.key]).map((item) => changeText(item.key, quote[item.key], latest[item.key])).join("；");
            setEditing({ param, quote: latest, value: String(value), touched: false });
            confirmAdjust(param, latest, value, formKey + 1, changes || "内容有更新，上面已是最新");
          }} /> });
          if (code === "D6_FX_QUOTE_APPROVAL_REQUIRED") openActionConfirm({ ...req, blockedReason: <span className="rd-toolbar">这组调价需要审批，当前输入已保留。<Button size="sm" onClick={() => confirmAdjust(param, quote, value, formKey + 1, undefined, true)}>转为审批</Button></span> });
          if (code === "D6_FX_QUOTE_NOT_APPROVAL_DIRECTION") openActionConfirm({ ...req, blockedReason: <ConflictBar message="这组调整不需要审批，请核对后直接保存。" onRead={async () => { const latest = await load(); if (!latest) throw new Error("加载最新失败"); confirmAdjust(param, latest, value, formKey + 1); }} /> });
          throw cause;
        }
      },
    };
    openActionConfirm(req);
  };

  const editValue = editing?.value.trim() === "" ? Number.NaN : Number(editing?.value);
  const editError = !editing ? undefined : !Number.isFinite(editValue) || editValue < editing.param.min || editValue > editing.param.max
    || (editing.param.key === "buySpreadPct" ? Math.abs(editValue * 100 - Math.round(editValue * 100)) > 1e-8 : !Number.isInteger(editValue)) ? editing.param.hint : undefined;
  const editQuote = editing && !editError ? d6QuoteRate(editing.param.key === "baseRateVndPerUsdt" ? editValue : editing.quote.baseRateVndPerUsdt, editing.param.key === "buySpreadPct" ? editValue : editing.quote.buySpreadPct) : null;
  const editApproval = !!editing && !editError && (editing.param.key === "baseRateVndPerUsdt" && editValue > editing.quote.baseRateVndPerUsdt || editQuote! < editing.quote.quoteRateVndPerUsdt);
  const editor = editing && <><Drawer open keepOnControls={dirty} onClose={() => {
    if (!dirty) { setEditing(null); return; }
    setLeaving({});
  }} title={`调整${editing.param.label}`} icon={SlidersHorizontal} tone="role-4"
    footer={<Decision note={editError ? undefined : editApproval ? "另一位超级管理员批准前，当前值不变" : "直接保存后生效，旧单不变"} primary={<Button variant="primary" disabledReason={editError ? "先填有效的新值" : editValue === editing.quote[editing.param.key] ? "没有改动" : undefined} onClick={() => confirmAdjust(editing.param, editing.quote, editValue)}>继续填写理由</Button>} />}>
    <Facts><Fact k="当前值">{valueText(editing.param.key, editing.quote[editing.param.key])}</Fact></Facts>
    <Field label="新值" required help={editing.param.hint} error={editing.touched ? editError : undefined}>
      <NumberInput value={editing.value} unit={editing.param.unit} min={editing.param.min} max={editing.param.max} step={editing.param.step} onChange={(event) => setEditing({ ...editing, value: event.target.value })} onBlur={() => setEditing({ ...editing, touched: true })} />
    </Field>
    {editQuote !== null && <Facts>
      <Fact k="改后买入价" unit="₫/USDT"><Change from={vnd(editing.quote.quoteRateVndPerUsdt)} to={vnd(editQuote)} /></Fact>
      <Fact k="生效方式">{editApproval ? <StatusTag tone="progress" filled>批准后生效</StatusTag> : <StatusTag tone="progress" filled>立即生效</StatusTag>}</Fact>
      <Fact k="影响">{editing.param.scope}</Fact>
    </Facts>}
  </Drawer>
    <LeaveDialog intent={leaving?.intent} guard={{
      asking: !!leaving,
      stay: () => { cancelPageDeparture(leaving?.resume); setLeaving(null); },
      discard: () => { setLeaving(null); setEditing(null); leaving?.resume?.(); },
      startSave: () => () => {},
    }} />
  </>;

  const latest = data?.history[0];
  const latestChanges = latest ? historyChanges(latest) : [];
  const history = data?.history ?? [];
  const zone = businessZone().label;
  const blocked = loading ? READING : pending ? LOCKED : editing ? "先完成或关闭当前调整" : undefined;
  const currentIndex = history.findIndex((row) => row.id === currentId);
  const currentRow = currentIndex >= 0 ? history[currentIndex] : null;

  const header = (
    <PageHeader
      pageId="D6"
      title="汇率设置"
      summary="设置 VND/USDT 基准价、买入点差和报价有效期。"
      meta={<span className="rd-toolbar">
        {readAt && <span>{`${readAt} 加载（${zone}）`}<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}
        <Button variant="ghost" size="sm" loading={loading} disabled={retrying} icon={<RefreshCw size={14} aria-hidden />} onClick={() => void load()}>刷新</Button>
      </span>}
      readOnly={!canManage ? `你只能查看；修改需要「${permName("finance_d6_manage")}」权限` : undefined}
    />
  );

  // 待确认常显，读取失败时也在（OP-93）。正文写发生了什么和下一步，动作排在正文下面（DT-09）。
  const canAudit = reach("/platform/audit", "platform_a2_read");
  const pendingRow = pending && (() => {
    const param = paramOf(pending.param);
    const expired = pending.expiresAt <= Date.now();
    const what = `把${param.label}改成 ${valueText(pending.param, pending.after)}`;
    const retryRejected = pending.replayRejection ? retryRejectedReason(new Error(pending.replayRejection)) : undefined;
    const outcome = investigationResults[pending.commandKey];
    const ticketError = proposalReadErrors[pending.commandKey];
    const receipt = outcome && "receipt" in outcome ? outcome.receipt : undefined;
    const receiptError = outcome && "error" in outcome ? outcome.error : undefined;
    const readFailure = [ticketError && `原审批单加载失败。${ticketError}`, receiptError && `原操作回执加载失败。${receiptError}`].filter(Boolean).join(" ");
    // 改版前没存出处的直接修改按当前账号查，queryD6DirectCommand 再核原操作人。
    const target = pending.proposal ? pending : { ...pending, commandOrigin: pending.commandOrigin ?? dConfigCommandOrigin("D6") };
    const canClose = eCommandClosureOffer(outcome, expired).conclusions.length > 0 && fundInvestigationAccess(target).canSubmit;
    const receiptNext = foundReceiptNext(receipt, canClose);
    const recoveryState = fxRecovery.state(pending);
    const retryBlock = pendingReplayReason(recoveryState, pending.proposal ? proposalBlocked ?? NO_WRITE : NO_WRITE);
    const blockedReason = recoveryState.replayBlock === "needs-not-found"
      ? receipt ? receiptNext ?? "已查到原回执，请到操作记录与审批核对。" : readFailure ? "查询未成功，请重新查询原操作。" : "先查询原操作，明确查无后才能重试。"
      : retryRejected ? RETRY_AGAIN : retryBlock;
    // 查到记为失败时，「可能已经提交」不再写。
    const failed = !!outcome && "receipt" in outcome && outcome.receipt?.originalStatus === "FAILED";
    const receiptStatus = receipt ? fundRecoveryStatus({ record: target, outcome, expired, canRetry: false }) : undefined;
    const status = receiptStatus ? receiptNext || readFailure
      ? { ...receiptStatus, line: [receiptNext ?? receiptStatus.line, readFailure].filter(Boolean).join(" ") } : undefined
      : readFailure ? { tone: "danger" as const, label: ticketError ? "原审批单加载失败" : "原操作回执加载失败", line: `${readFailure} 可再次查询原操作。` }
        : recoveryState.conclusion === "not-found" && !target.commandOrigin
          ? { tone: "warn" as const, label: "没有查到", line: expired ? "没有查到原审批单，记录保留。" : "没有查到原审批单，可在有效期内按原操作重试。" }
          : undefined;
    return { key: pending.commandKey, title: what, record: target, outcome, createdAt: pending.createdAt, expired, canRetry: !blockedReason, status,
      canQuery: pending.proposal ? canQueryOriginal : undefined, copy: { where: "调整历史", missingOrigin: "只能按操作编号查审批单进度；这条记录早于执行核查，查不了更细的执行结果。" },
      actions: <>
        {pending.proposal && canQueryOriginal && <FundCheckButtons record={pending} lookupWithoutOrigin outcome={investigationResults[pending.commandKey]} expired={expired} busy={retrying}
          onCheck={() => void lookupProposal(pending)} onClose={() => setClosing(true)} />}
        {!pending.proposal && <FundCheckButtons record={target} outcome={investigationResults[pending.commandKey]} expired={expired} busy={retrying}
          onCheck={() => void lookupDirect(pending)} onClose={() => setClosing(true)} />}
        {!expired && <Button size="sm" loading={retrying} disabledReason={blockedReason} onClick={() => void retryPending(pending)}>按原操作重试</Button>}
        {retryRejected && <Button size="sm" disabled={retrying} onClick={() => setReleasing(true)}>核实后解除</Button>}
      </>,
      detail: <>
        <p>{failed ? "" : "这次修改可能已经提交，"}已停止展示旧的买入价{data ? "，下面是重新读到的值" : ""}。有结果前不能再改。</p>
        {expired && !outcome && (pending.proposal && !canQueryOriginal ? <p>{EXPIRED_NO_QUERY}</p> : !fundInvestigationAccess(target).unavailableReason && <p>{fundInvestigationAccess(target).canSubmit ? EXPIRED_CLOSE_HERE : EXPIRED_CLOSE_OTHER}</p>)}
        {!expired && !canManage && <p>{NO_WRITE}。</p>}
        {retryRejected && <p>重试没有成功：{retryRejected} {pending.proposal ? APPROVAL_REPLAY_RELEASE : "「核实后解除」只清本页这条记录，不算核查结案；原操作没结案时系统仍会阻止新提交。"}</p>}
        {pendingNote && <p>{pendingNote}</p>}
      </>,
      tech: `原版本 ${pending.expectedVersion} ｜ 理由 ${pending.reason}` };
  })();
  const pendingNotice = <FundRecoveryPanel rows={pendingRow ? [pendingRow] : []} settled={settled} onDismissSettled={key => setSettled(current => current.filter(item => item.key !== key))}
    link={canAudit && <Link className="rd-link" href="/platform/audit?domain=D&object=VND_USDT" prefetch={false}>去操作记录与审批 →</Link>} />;
  const releaseModal = <>
    {pending && releasing && <ReleaseModal label={`把${paramOf(pending.param).label}改成 ${valueText(pending.param, pending.after)}`} onCancel={() => setReleasing(false)} onConfirm={() => releasePending(pending)} />}
    {pending && closing && !pending.proposal && <CommandClosureModal label={`把${paramOf(pending.param).label}改成 ${valueText(pending.param, pending.after)}`} commandKey={pending.commandKey} createdAt={pending.createdAt}
      offer={eCommandClosureOffer(investigationResults[pending.commandKey], isRetryExpired(pending))} facts={<Fact k="改动"><Change from={valueText(pending.param, pending.before)} to={valueText(pending.param, pending.after)} /></Fact>}
      onClose={() => setClosing(false)} onSubmit={async evidence => {
        const { receipt, settled: done } = await queryD6DirectCommand(pending, evidence);
        setInvestigationResults(current => ({ ...current, [pending.commandKey]: { receipt } }));
        setClosing(false);
        if (done) await settleDirect(pending, receipt?.originalStatus ?? "SUCCEEDED");
      }} />}
    {pending && closing && pending.proposal && <FundClosureModal label={`把${paramOf(pending.param).label}改成 ${valueText(pending.param, pending.after)}`} createdAt={pending.createdAt} offer={eCommandClosureOffer(investigationResults[pending.commandKey], isRetryExpired(pending))}
      facts={<Fact k="改动"><Change from={valueText(pending.param, pending.before)} to={valueText(pending.param, pending.after)} /></Fact>}
      onClose={() => setClosing(false)} onSubmit={async evidence => { await checkProposalInvestigation(pending, evidence); setClosing(false); }} />}
  </>;

  if (!data) {
    return (
      <>
        {header}
        {pendingNotice}
        {loading
          ? <BlockState state="loading" title="正在加载汇率设置…" />
          : <BlockState state="error" title="汇率设置加载失败"
            detail={<>读不到汇率设置，页面不显示任何旧值。点「重试」；一直失败请联系财务值班人员。{error && <Explain label="失败原因" content={error} />}</>}
            onRetry={() => void load()} />}
        {releaseModal}
        {editor}
      </>
    );
  }

  // 名字和菜单一致；目标页进不去就不显示（X03）。和其他已改版页一样放页底一行（PG-40）。
  const related = [
    reach("/finance/recon", "finance_d1_read") && <Link key="recon" className="rd-link" href="/finance/recon" prefetch={false}>充值与收款对账</Link>,
    reach("/finance/channels", "finance_d7_read") && <Link key="payout" className="rd-link" href="/finance/channels?section=bank-withdraw" prefetch={false}>越南盾提现参数</Link>,
    reach("/platform/audit", "platform_a2_read") && <Link key="audit" className="rd-link" href="/platform/audit" prefetch={false}>操作记录与审批</Link>,
    reach("/platform/events") && <Link key="events" className="rd-link" href="/platform/events" prefetch={false}>用户行为事件</Link>,
  ].filter(Boolean);
  // 公式一行不折：空格换成不换行空格，全角括号前后加 WORD JOINER。
  const nbsp = (text: string) => text.replaceAll(" ", "\u00a0").replaceAll("（", "\u2060（").replaceAll("）", "）\u2060");

  return (
    <>
      {header}

      {pendingNotice}

      {/* 正常时一句话、不放大（VS-23）；有待确认时上面的提示条就是结论。 */}
      {loading
        ? <Conclusion state="unknown">{READING}</Conclusion>
        : !pending && (data.approval?.status === "pending"
          ? <Conclusion state="warn">有汇率调整等待批准，当前买入价不变</Conclusion>
          : <Conclusion state="ok" explain="这句话不和市场价比较。汇率不会自动更新，要人工调整。">当前买入价已读取</Conclusion>)}

      <ListBand label="汇率摘要" mode="summary" items={[
        {
          key: "quote-rate",
          label: "买入价",
          dot: "neutral",
          value: vnd(data.quoteRateVndPerUsdt),
          unit: "₫/USDT",
          explain: {
            label: "买入价的口径",
            content: <>
              <p>基准价 ×（1 + 买入点差），取整到十位。</p>
              <p>{nbsp(`${vnd(data.baseRateVndPerUsdt)} ₫/USDT ×（1 + ${valueText("buySpreadPct", data.buySpreadPct)}）= ${vnd(data.quoteRateVndPerUsdt)} ₫/USDT`)}</p>
              <p>用户在 App 和 H5 用银行卡支付时按这个价算。充值页新建付款单时取当时的买入价；买设备用银行卡付款时取报价那一刻的价，报价有效期内建单沿用这个价。</p>
              <p>用户页面上的「牌价」可能还没刷新。</p>
            </>,
          },
        },
        {
          key: "latest-adjust",
          label: "最近调整",
          dot: "neutral",
          value: latest ? minuteText(latest.createdAt) : "—",
          unit: latest ? zone : undefined,
          sub: latest ? <><AdminIdentityInline identity={latest.operatorIdentity} fallback={maskAuditActor(latest.operator)} /> · {latestChanges.map((change) => change.param.label).join("、") || "—"}</> : undefined,
        },
      ]} />

      {data.approval && <Panel title="最近审批">
        <Facts>
          <Fact k="审批单">{data.approval.operationId}{reach("/platform/audit", "platform_a2_read") && <> · <Link className="rd-link" href="/platform/audit?domain=D&object=current" prefetch={false}>操作记录与审批</Link></>}</Fact>
          <Fact k="审批状态"><StatusTag tone={data.approval.status === "pending" ? "warn" : "done"}>{({ pending: "等待另一位超级管理员批准", approved: "已批准", rejected: "已驳回", withdrawn: "已撤回", expired: "已过期" })[data.approval.status]}</StatusTag></Fact>
          <Fact k="提交人"><AdminIdentityInline identity={data.approval.submittedByIdentity} fallback={maskAuditActor(data.approval.submittedBy)} /> · {minuteText(data.approval.submittedAt)}（{zone}）</Fact>
          {data.approval.status === "pending" && (approvalValues ? <>
            <Fact k="待批买入价">{vnd(d6QuoteRate(approvalValues.baseRateVndPerUsdt, approvalValues.buySpreadPct))}<span className="rd-fact-unit">{" "}₫/USDT · 尚未生效</span></Fact>
            {PARAMS.map((param) => <Fact key={param.key} k={`待批${param.label}`}>{valueText(param.key, approvalValues[param.key])}</Fact>)}
          </> : <Fact k="待批新值">{approvalReadError || "正在加载原审批单…"}</Fact>)}
          {data.approval.applied && <Fact k="生效记录">这张单已批准，当前配置以本页当前值为准<Explain label="批准状态和当前值" content="批准状态只表示这张单已批准，之后可能又有直接调整，不能把原单新值当成当前值。" /></Fact>}
        </Facts>
      </Panel>}

      <Panel title="报价参数"
        explain="基准价和买入点差决定用户付多少越南盾，报价有效期决定充值付款单的买入价锁多久。改一项存一项。">
        <ConfigList label="报价参数">
          {PARAMS.map((param) => (
            <ConfigRow key={param.key} name={param.label} what={param.what} when={param.when} where={param.where} effect={param.effect}
              note={"note" in param ? param.note : undefined}
              value={valueText(param.key, data[param.key])}
              action={canManage ? (describedBy) => <Button size="sm" aria-label={`调整 ${param.label}`} aria-describedby={describedBy} disabledReason={blocked} onClick={() => openAdjust(param, data)}>调整</Button> : undefined} />
          ))}
        </ConfigList>
      </Panel>

      <Fold title="调整历史" summary={history.length === 0 ? "暂无调价历史" : history.length >= 50 ? "最近 50 条" : `共 ${history.length} 条`}
        explain={history.length > 0 ? "点一行看这次三项改前改后的完整值和理由全文。" : undefined}>
        <Table label="调整历史">
          <thead>
            <tr>
              <Th>时间（{zone}）</Th>
              <Th>改动 · 理由</Th>
              <Th>操作者</Th>
            </tr>
          </thead>
          <tbody>
            {history.map((row) => {
              const changes = historyChanges(row).map((change) => changeText(change.param.key, change.before, change.after)).join("；") || "—";
              return (
                <Tr key={row.id} selected={row.id === currentId} onOpen={() => setCurrentId(row.id)}>
                  <Td><Cell num main={<ListTime value={row.createdAt} primary />} /></Td>
                  {/* 理由放第二行，这一列占满剩下的宽度，放不下才省略（ST-02）；完整三项和全文在抽屉里。 */}
                  <Td grow><Cell main={changes} sub={row.reason} title={`${changes}。理由：${row.reason}`} /></Td>
                  <Td><AdminIdentityCell identity={row.operatorIdentity} fallback={<Cell main={maskAuditActor(row.operator)} />} /></Td>
                </Tr>
              );
            })}
            {history.length === 0 && <TableMessage columns={3}>调价后这里会列出时间、改动、理由和操作者</TableMessage>}
          </tbody>
        </Table>
      </Fold>

      {related.length > 0 && (
        <nav className="rd-links" aria-label="相关页面">
          <span>相关页面</span>
          {related}
        </nav>
      )}

      {/* 单条记录：三项完整的改前改后、当时的买入价、理由全文（F1）。 */}
      <Drawer open={!!currentRow} onClose={() => setCurrentId(null)} title="调整记录" icon={History} tone="role-other"
        sub={currentRow && `${minuteText(currentRow.createdAt)}（${zone}）`}
        nav={{ hasPrev: currentIndex > 0, hasNext: currentIndex >= 0 && currentIndex < history.length - 1, onPrev: () => setCurrentId(history[currentIndex - 1].id), onNext: () => setCurrentId(history[currentIndex + 1].id) }}>
        {currentRow && (() => {
          const before = historyBefore(currentRow);
          const quoteBefore = d6QuoteRate(before.baseRateVndPerUsdt, before.buySpreadPct);
          const quoteAfter = d6QuoteRate(currentRow.baseRateVndPerUsdt, currentRow.buySpreadPct);
          return (
            <Facts>
              {PARAMS.map((param) => (
                <Fact key={param.key} k={param.label}>
                  {before[param.key] === currentRow[param.key]
                    ? <>{valueText(param.key, currentRow[param.key])}{" "}<span className="rd-note">没改</span></>
                    : <Change from={valueText(param.key, before[param.key])} to={valueText(param.key, currentRow[param.key])} />}
                </Fact>
              ))}
              <Fact k="当时的买入价">
                {quoteBefore === quoteAfter ? <>{vnd(quoteAfter)} ₫/USDT{" "}<span className="rd-note">没变</span></> : <Change from={`${vnd(quoteBefore)} ₫/USDT`} to={`${vnd(quoteAfter)} ₫/USDT`} />}
                <Explain label="当时的买入价怎么算" content="按这次改前、改后的基准价和买入点差算，基准价 ×（1 + 买入点差），取整到十位。" />
              </Fact>
              <Fact k="操作者"><AdminIdentityInline identity={currentRow.operatorIdentity} fallback={maskAuditActor(currentRow.operator)} /></Fact>
              <Fact k="理由"><span className="rd-pre">{currentRow.reason}</span></Fact>
            </Facts>
          );
        })()}
      </Drawer>

      {releaseModal}
      {editor}
    </>
  );
}

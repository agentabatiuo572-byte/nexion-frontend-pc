"use client";

import { LeaveDialog, useLeaveGuard } from "../i-tabs/i5-writes";

import { nextRecoveryDeadline } from "@/lib/admin/abe-recovery-access";
import { ConfirmReadConflict } from "@/lib/admin/h-conflict-review";
import { cancelPageDeparture, departureAfterSave, type PageDeparture } from "@/lib/nav/leave-navigation";
import { usePendingReplayDeadline } from "../design-kit";
import { useReach } from "@/lib/nav/use-reach";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleMinus, Coins, CreditCard, ReceiptText, RefreshCw, User } from "lucide-react";
import {
  BlockState, Button, Cell, Decision, DiffList, Drawer, Explain, Fact, Facts, FilterBar, FilterField, Fold, JudgmentPoints, KeyValues,
  Notice, NumberInput, Pager, Panel, RecordList, Select, StatusTag, Table, TableLoading, TableMessage, Td, Th, Tr, ListTime,
} from "@/app/components/rd";
import type { StateTone } from "@/app/components/rd";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { normalizePurchasePaymentRefundTxid, purchaseMoney, purchasePaymentDecimal, purchasePaymentMethods, purchaseWasDelivered, validPurchaseChannel, validPurchasePaymentRefundLogIndex, type PurchasePaymentChannel, type PurchasePaymentMethod, type PurchasePaymentPolicy, type PurchasePaymentPage, type PurchasePaymentRecord, type PurchasePaymentState } from "@/lib/admin/purchase-payment-contract";
import { fetchPurchasePaymentPolicy, fetchPurchasePaymentRecords, fetchPurchasePaymentRecord, updatePurchasePaymentPolicy, revalidatePurchasePayment, closeoutPurchasePaymentRefund, pendingPurchasePayments, retryPurchasePayment, releasePurchasePayment, canRetryPurchasePayment, purchasePaymentRetryDeadline, PurchasePaymentApiError, type PendingPurchasePayment } from "@/lib/admin/purchase-payment-client";
import { purchasePaymentChangesTrc20, TRC20_CLOSED, TRC20_PAYMENT_METHOD } from "@/lib/admin/trc20-closed";
import { LongValue, PendingNotices, withD1Recovery, readPage, readParam, usdt, vnd, writeParams, zoneLabel, type D1Activity, type D1Count, type D1PendingItem } from "./d1-shared";
import type { DCtx } from "./types";
import { D1AdvisorCell, D1AdvisorTh, D1UserBlock, D1UserCell, D1UserText, useAdvisorColumn } from "./d1-user";
import { useD1UserDetailHref } from "@/lib/nav/use-d1-user-detail-href";
import { ScopeAdvisorField, ScopeDateField, scopeChips, scopeDateProblem, useAdvisorScope, useScopeFilter, type AdvisorOptionsState } from "../advisor-scope";

const methodText: Record<PurchasePaymentMethod, string> = { HDPAY_BANK: "银行卡支付", CREGIS_USDT_BSC: "USDT（BEP20）", CREGIS_USDT_ERC20: "USDT（ERC20）", CREGIS_USDT_TRC20: "USDT（TRC20）" };
const methodNote: Record<PurchasePaymentMethod, string> = { HDPAY_BANK: "按手续费收取，不收网络费，不需要支付密码。", CREGIS_USDT_BSC: "按手续费和网络费收取，不需要支付密码。", CREGIS_USDT_ERC20: "以太坊网络费较高，单独设置，不需要支付密码。", CREGIS_USDT_TRC20: "TRON 网络，按手续费和网络费收取，不需要支付密码。" };
/** TRC20 外部付款通道暂未开放：手续费不能改、不提交，没配置也不算要处理的事。 */
const CLOSED_METHOD: PurchasePaymentMethod = TRC20_PAYMENT_METHOD;
const closedTag = <StatusTag tone="neutral" icon={CircleMinus}>{TRC20_CLOSED}</StatusTag>;
const stateText: Record<PurchasePaymentState, string> = { CREATING: "正在创建", SUBMIT_UNKNOWN: "创建结果未知", AWAITING_PAYMENT: "等待付款", FUNDS_CONFIRMED: "已收款，待完成", DELIVERED: "已完成", MANUAL_REVIEW: "需人工处理", EXPIRED: "已过期" };
const stateTone = (state: PurchasePaymentState): StateTone => state === "MANUAL_REVIEW" ? "warn" : state === "DELIVERED" ? "ok" : state === "EXPIRED" ? "done" : "progress";
/** 退款已核对结案（BUG-549）：回包为旧解析器把它写成 MANUAL_REVIEW＋PAYMENT_REFUNDED_REVIEW，按 refundStatus 显示「已退款」。结案后又收到款的是 PAYMENT_AFTER_REFUND_REVIEW，仍是需人工处理。 */
const refundClosed = (record: PurchasePaymentRecord) => record.refundStatus === "REFUNDED" && record.status === "MANUAL_REVIEW" && record.reason === "PAYMENT_REFUNDED_REVIEW";
const shownStateText = (record: PurchasePaymentRecord) => refundClosed(record) ? "已退款" : stateText[record.status];
const shownStateTone = (record: PurchasePaymentRecord): StateTone => refundClosed(record) ? "done" : stateTone(record.status);
/** 旧回包只能从 FUNDS_CONFIRMED 确认已收款。人工核对中的付款需要服务端资格。 */
const refundCloseoutApplies = (record: PurchasePaymentRecord) =>
  (record.status === "FUNDS_CONFIRMED" || record.status === "MANUAL_REVIEW")
  && (record.refundCloseoutEligible ?? record.status === "FUNDS_CONFIRMED")
  && !record.receipt && !purchaseWasDelivered(record) && record.refundStatus !== "REFUNDED";
const paymentReasonNames: Record<string, string> = {
  PAYMENT_TIMEOUT: "付款超时",
  PAYMENT_FAILED: "付款失败",
  PAYMENT_NOT_SUBMITTED: "未向支付机构提交付款单",
  PROVIDER_CREATE_OUTCOME_UNKNOWN: "支付机构创建付款单的结果未确认",
  PAYMENT_AMOUNT_MISMATCH: "付款金额不符",
  PAYMENT_TIME_UNVERIFIED: "付款时间未确认",
  PAYMENT_BEFORE_ALLOCATION: "付款早于付款单或收款地址生效",
  PAYMENT_LATE_REVIEW: "付款有效期或到账确认时间需核对",
  PAYMENT_MULTIPLE_ARRIVALS: "同一付款单收到多笔款项",
  PAYMENT_REFUNDED_REVIEW: "退款结果需核对",
  PAYMENT_AFTER_REFUND_REVIEW: "退款后又收到款项",
  PAYMENT_REORG_REVIEW: "链上交易发生重组，需核对到账",
  PAYMENT_REFUNDED: "已退款",
  PURCHASE_PAYMENT_DELIVERY_BLOCKED: "款项已确认，业务未能完成",
  PURCHASE_PAYMENT_DELIVERY_CONFLICT: "业务完成状态有冲突",
  PURCHASE_PAYMENT_ORDER_LINK_CONFLICT: "付款单与订单信息不一致",
  PURCHASE_PAYMENT_PRICING_CHANGED: "商品价格或优惠已变化",
  PURCHASE_PAYMENT_RECEIPT_INVALID: "业务确认记录无效",
  PURCHASE_PAYMENT_RECORD_CONFLICT: "付款记录已变化，需核对",
  TRIAL_NOT_CONVERTIBLE: "试用记录无法转为购买",
};

function paymentReasonText(reason: PurchasePaymentRecord["reason"]): string | undefined {
  const value = reason?.trim();
  if (!value) return;
  if (Object.hasOwn(paymentReasonNames, value)) return paymentReasonNames[value];
  return /^[A-Z0-9_:]+$/.test(value) ? "付款原因待核实" : reason ?? undefined;
}

/** 「已退款」按后端的退款结案状态筛，不在付款状态枚举里（BUG-549）。 */
type StatusFilter = PurchasePaymentState | "REFUNDED";
const filterText: Record<StatusFilter, string> = { ...stateText, REFUNDED: "已退款" };
const STATE_GROUPS: readonly { label: string; states: readonly StatusFilter[] }[] = [
  { label: "要处理", states: ["MANUAL_REVIEW"] },
  { label: "系统处理中", states: ["CREATING", "SUBMIT_UNKNOWN", "AWAITING_PAYMENT", "FUNDS_CONFIRMED"] },
  { label: "已结束", states: ["DELIVERED", "EXPIRED", "REFUNDED"] },
];
const kindText: Record<string, string> = { ORDER_PAY: "购买", TRIAL_CONVERT: "试用转购买", TRADE_IN: "升级置换", CAPACITY_REPLACE: "替换设备位", CAPACITY_KEEP: "扩容" };
const FEE_FIELDS = ["channelFeeRatePct", "channelFeeFixed", "networkConfirmFeeUsdt", "minTopupPrincipal"] as const;
type FeeField = typeof FEE_FIELDS[number];
const feeLabel: Record<FeeField, string> = { channelFeeRatePct: "手续费比例", channelFeeFixed: "每笔固定费", networkConfirmFeeUsdt: "网络费", minTopupPrincipal: "最低充值金额" };
/** 表头放不下全名时用的短名（1024 下列宽固定），框里的说明、读屏和修改清单仍用全名。 */
const feeHead: Record<FeeField, string> = { channelFeeRatePct: "手续费比例", channelFeeFixed: "固定费", networkConfirmFeeUsdt: "网络费", minTopupPrincipal: "最低充值" };
const feeUnit: Record<FeeField, string> = { channelFeeRatePct: "%", channelFeeFixed: "USDT", networkConfirmFeeUsdt: "USDT", minTopupPrincipal: "USDT" };
const message = (failure: unknown) => displayAdminReadError(failure);
const time = (value: string) => formatBusinessTimeCompact(value, "—");
const channelInput = (row: PurchasePaymentChannel) => ({ ...row, networkConfirmFeeUsdt: row.paymentMethod === "HDPAY_BANK" ? "0" : row.networkConfirmFeeUsdt });
const feeFields = (method: PurchasePaymentMethod) => FEE_FIELDS.filter(field =>
  !(field === "networkConfirmFeeUsdt" && method === "HDPAY_BANK") && !(field === "minTopupPrincipal" && method !== "HDPAY_BANK"));
const feeValue = (value: string | null, field: FeeField) => value == null ? "未配置" : `${usdt(value)} ${feeUnit[field]}`;
const POLICY_CONFLICT = "手续费已被别人改过，本次没有保存。";
const sameFee = (field: FeeField, left: string | null, right: string | null) => left === right || (
  field !== "minTopupPrincipal" && purchasePaymentDecimal(left) && purchasePaymentDecimal(right) && purchaseMoney(left) === purchaseMoney(right)
);

function editedChannels(policy: PurchasePaymentPolicy, draft: PurchasePaymentChannel[]) {
  return draft.filter(row => {
    const saved = policy.channels.find(item => item.paymentMethod === row.paymentMethod);
    return saved && row.paymentMethod !== CLOSED_METHOD && feeFields(row.paymentMethod).some(field => !sameFee(field, row[field], saved[field]));
  }).map(channelInput);
}
const allowed = (authority: string) => { const session = useAdminAuth.getState().session; return !!session && (session.authorities.includes(authority) || ["superadmin", "super"].includes(session.role)); };
const RETRY_WINDOW_TEXT = "已超过 10 分钟，不能再重试，请到操作记录与审批核对";
const PAGE_SIZE = 20;

/** 已完成没有、钱和业务的关系，一句话（D1-C61）。 */
function deliveryNote(record: PurchasePaymentRecord) {
  if (record.refundStatus === "REFUNDED") return "钱已退回用户并结案，这笔不会再完成，也不会转进钱包。";
  if (purchaseWasDelivered(record)) {
    if (record.status !== "DELIVERED") return "资金有异常待核查；不会再完成、自动退款或转进钱包。";
    return record.receipt ? "业务已完成。" : "状态是已完成，但没有业务确认记录，请核对原业务记录。";
  }
  return record.receipt ? "完成状态还没确定，请核对原业务记录；不会重复完成。" : "收到钱不等于完成；不会自动退款，也不会转进用户钱包。";
}

/** 重新核对到账为什么不能点，按顺序写第一条（OP-126）。 */
function revalidateBlock(record: PurchasePaymentRecord | null, pending: boolean) {
  if (!record) return "正在加载这笔付款";
  if (pending) return "这笔有一次操作结果未知";
  if (record.refundStatus === "REFUNDED") return "已退款结案，不能再核对到账";
  if (purchaseWasDelivered(record)) return "已完成";
  if (record.receipt) return "已有业务确认记录，请核对原业务记录";
  if (record.status === "EXPIRED") return "已过期的付款不能重新核对";
  if (record.status === "CREATING") return "付款单正在创建，等创建完再核对";
  if (record.version == null) return "缺付款单版本，不能核对";
  return undefined;
}

/** 数字框：空、填错、0 分开说（OP-141）。 */
function feeIssue(field: FeeField, value: string | null, policy: PurchasePaymentPolicy) {
  const raw = (value ?? "").trim();
  if (!raw) return "请填写";
  const c = policy.constraints;
  if (!c) return undefined;
  if (field === "minTopupPrincipal") {
    return /^[1-9]\d*$/.test(raw) && Number(raw) >= Number(c.minTopupPrincipal.min) && Number(raw) <= Number(c.minTopupPrincipal.max)
      ? undefined : `填 ${c.minTopupPrincipal.min}–${Number(c.minTopupPrincipal.max).toLocaleString("en-US")} 的整数`;
  }
  const range = field === "channelFeeRatePct" ? c.ratePct : c.feeUsdt;
  return /^(0|[1-9]\d*)(\.\d{1,2})?$/.test(raw) && Number(raw) >= Number(range.min) && Number(raw) <= Number(range.max)
    ? undefined : `填 ${range.min}–${Number(range.max).toLocaleString("en-US")}，最多两位小数`;
}

export function D1OrderPayments({ ctx, advisors, onCount, onActivity, onUnconfigured, reloadTick }: { ctx: DCtx; advisors: AdvisorOptionsState; onCount: (count: D1Count) => void; onActivity: (lines: D1Activity) => void; onUnconfigured: (count: number) => void; reloadTick: number }) {
  const session = useAdminAuth(s => s.session), epoch = useAdminAuth(s => s.authEpoch);
  if (!session || !allowed("finance_d1_read")) return null;
  return <Workspace key={`${session.adminId}:${epoch}`} ctx={ctx} advisors={advisors} owner={session.adminId} epoch={epoch} onCount={onCount} onActivity={onActivity} onUnconfigured={onUnconfigured} reloadTick={reloadTick} />;
}

function Workspace({ ctx, advisors, owner, epoch, onCount, onActivity, onUnconfigured, reloadTick }: { ctx: DCtx; advisors: AdvisorOptionsState; owner: number; epoch: number; onCount: (count: D1Count) => void; onActivity: (lines: D1Activity) => void; onUnconfigured: (count: number) => void; reloadTick: number }) {
  const reach = useReach();
  const userHref = useD1UserDetailHref();
  // 客服视图（B215）：只留付款记录和详情，不读手续费和需人工处理的数，不显示结果未知的操作。
  const { d1d2ReadOnly: scoped } = useAdvisorScope();
  // 创建日期和专属客服（B216）。
  const paymentScope = useScopeFilter({ from: "paymentFrom", to: "paymentTo", advisor: "paymentAdvisor" }, advisors);
  const { options: advisorOptions, retry: retryAdvisorOptions } = advisors;
  /** 两个下拉加日期、专属客服里实际出现的：一共不超过 3 个时全放主条（ST-15）。 */
  const inlineScope = 2 + (advisors.delivered ? 1 : 0) + (advisors.showAdvisor ? 1 : 0) <= 3;
  const { params: paymentFilters, waitingForDelivery: paymentWaiting } = paymentScope;
  const [policy, setPolicy] = useState<PurchasePaymentPolicy | null>(null), [draft, setDraft] = useState<PurchasePaymentChannel[]>([]);
  const [records, setRecords] = useState<PurchasePaymentPage | null>(null);
  const [status, setStatus] = useState(() => readParam("paymentStatus", [...STATE_GROUPS.flatMap(group => group.states)]) ?? "");
  const [method, setMethod] = useState(() => readParam("paymentMethod", purchasePaymentMethods) ?? "");
  const [page, setPage] = useState(() => readPage("paymentPage"));
  const [pending, setPending] = useState<PendingPurchasePayment[]>([]), [selected, setSelected] = useState<string | null>(null);
  usePendingReplayDeadline(nextRecoveryDeadline(pending.map(row => ({ expiresAt: purchasePaymentRetryDeadline(row) }))));
  const [policyError, setPolicyError] = useState(""), [recordsError, setRecordsError] = useState(""), [notice, setNotice] = useState("");
  const [policyConflict, setPolicyConflict] = useState(false);
  const [policyLoading, setPolicyLoading] = useState(true), [recordsReading, setRecordsLoading] = useState(true), [busy, setBusy] = useState(false);
  const recordsLoading = recordsReading || paymentWaiting;
  const [manualCount, setManualCount] = useState<D1Count>(undefined);
  const [feeOpen, setFeeOpen] = useState<boolean | null>(null), [refreshAsk, setRefreshAsk] = useState(false), [touched, setTouched] = useState(false);
  const live = useRef(true), policySequence = useRef(0), recordSequence = useRef(0), countSequence = useRef(0), mutation = useRef(false);
  const owns = useCallback(() => live.current && useAdminAuth.getState().session?.adminId === owner && useAdminAuth.getState().authEpoch === epoch, [owner, epoch]);
  const syncPending = useCallback(() => setPending(pendingPurchasePayments(owner)), [owner]);
  const loadPolicy = useCallback(async () => {
    const sequence = ++policySequence.current; setPolicyLoading(true); setPolicyError(""); setPolicy(null); setDraft([]); setTouched(false); setPolicyConflict(false); setNotice("");
    try { const next = await fetchPurchasePaymentPolicy(); if (owns() && sequence === policySequence.current) { setPolicy(next); setDraft(next.channels.map(row => ({ ...row }))); } }
    catch (failure) { if (owns() && sequence === policySequence.current) setPolicyError(message(failure)); }
    finally { if (owns() && sequence === policySequence.current) setPolicyLoading(false); }
  }, [owns]);
  const loadRecords = useCallback(async () => {
    if (paymentWaiting) return;
    const sequence = ++recordSequence.current; setRecordsLoading(true); setRecordsError(""); setRecords(null);
    try {
      const next = await fetchPurchasePaymentRecords({ status, paymentMethod: method, pageNum: page, pageSize: PAGE_SIZE, ...paymentFilters });
      if (owns() && sequence === recordSequence.current) {
        const lastPage = Math.max(1, Math.ceil(next.total / PAGE_SIZE));
        if (page > lastPage) setPage(lastPage);
        else setRecords(next);
      }
    }
    catch (failure) { if (owns() && sequence === recordSequence.current) setRecordsError(message(failure)); }
    finally { if (owns() && sequence === recordSequence.current) setRecordsLoading(false); }
  }, [status, method, page, owns, paymentFilters, paymentWaiting]);
  // 待人工处理是全量口径，和付款列表的筛选独立。
  const loadCount = useCallback(async () => {
    if (scoped) return;
    const sequence = ++countSequence.current; setManualCount(undefined);
    try { const next = await fetchPurchasePaymentRecords({ status: "MANUAL_REVIEW", paymentMethod: "", pageNum: 1, pageSize: 1 }); if (owns() && sequence === countSequence.current) setManualCount({ n: next.total }); }
    catch { if (owns() && sequence === countSequence.current) setManualCount("failed"); }
  }, [owns, scoped]);
  useEffect(() => {
    live.current = true;
    if (!scoped) { syncPending(); void loadPolicy(); }
    return () => { live.current = false; policySequence.current++; };
  }, [loadPolicy, syncPending, scoped]);
  useEffect(() => { void loadCount(); return () => { countSequence.current++; }; }, [loadCount, reloadTick]);
  useEffect(() => { void loadRecords(); return () => { recordSequence.current++; }; }, [loadRecords, reloadTick]);
  useEffect(() => { onCount(manualCount); }, [onCount, manualCount]);
  useEffect(() => { writeParams({ paymentStatus: status || null, paymentMethod: method || null, paymentPage: page > 1 ? page : null }); }, [status, method, page]);

  const policyPending = pending.some(row => row.scope === "policy");
  const changedChannels = policy ? editedChannels(policy, draft) : [];
  const valid = !!policy?.constraints && changedChannels.length > 0 && changedChannels.every(row => validPurchaseChannel(row, policy.constraints));
  const changed = changedChannels.length > 0;
  const canEdit = !scoped && allowed("finance_d1_fx_manage");
  // TRC20 的占位行不计入待配置数，兼容旧响应缺少该行。
  const missingMethods = policy ? purchasePaymentMethods.filter(method => !policy.channels.some(row => row.paymentMethod === method)) : [];
  const unconfigured = (policy?.channels.filter(row => !row.configured && row.paymentMethod !== CLOSED_METHOD).length ?? 0) + missingMethods.filter(method => method !== CLOSED_METHOD).length;
  useEffect(() => { onUnconfigured(unconfigured); }, [onUnconfigured, unconfigured]);
  const activity = useMemo(() => [
    ...(changed ? [`付款手续费有 ${changedChannels.length} 种付款方式没保存`] : []),
    ...(pending.length ? [`有 ${pending.length} 次操作结果未知`] : []),
  ], [changed, changedChannels.length, pending.length]);
  useEffect(() => { onActivity(activity); }, [onActivity, activity]);

  // 恢复只重读它影响的数据：付款单的恢复不碰手续费草稿（D1-A01、A04）。手续费的恢复期间输入框是锁着的，草稿就是原来那次提交的值。
  const afterPolicyRecovery = () => { syncPending(); void loadPolicy(); };
  const afterPaymentRecovery = () => { syncPending(); void loadRecords(); void loadCount(); };
  const pendingItem = (row: PendingPurchasePayment): D1PendingItem => {
    const isPolicy = row.scope === "policy";
    const restricted = isPolicy && purchasePaymentChangesTrc20(row.body);
    const permitted = allowed(isPolicy ? "finance_d1_fx_manage" : "finance_d1_bank_reconcile");
    return {
      key: row.commandKey,
      record: row.commandOrigin ? row : undefined,
      label: isPolicy ? "修改付款手续费" : `${row.refundPaymentMethod ? "退款结案" : "重新核对到账"} · ${row.scope}`,
      createdAt: row.createdAt,
      // 原请求里有 TRC20 付款手续费：只能查询和读现值，写明为什么和下一步（OP-93、OP-126）。
      onlyCheck: restricted ? `原请求改了 USDT（TRC20）的付款手续费，TRC20 ${TRC20_CLOSED}，不能按原操作重试` : undefined,
      // 订单付款的重新核对和退款结案本来就不带出处（原键回执只读契约在后端待办），不是升级前的旧记录（BUG-549）。
      hint: restricted ? null : row.commandOrigin ? "结论以查询原操作为准，现在的值只能参考。按原操作重试不会重复执行。"
        : isPolicy ? "升级前留下的记录，查不了原结果。现在的值只能参考；按原操作重试不会重复执行。"
        : "能读取这笔付款现在的状态作参考，原操作的结果到操作记录与审批确认，这条记录继续保留。按原操作重试不会重复执行。",
      blocked: !canRetryPurchasePayment(row) ? row.commandOrigin ? "已超过 10 分钟，不能再重试，先查询原操作" : RETRY_WINDOW_TEXT : permitted ? undefined : "这个账号没有这项权限",
      auditHref: isPolicy ? "/platform/audit?domain=D" : `/platform/audit?domain=D&object=${encodeURIComponent(row.scope)}`,
      verify: async () => {
        if (isPolicy) {
          const current = await fetchPurchasePaymentPolicy();
          if (owns()) { setPolicy(current); if (!changed) setDraft(current.channels.map(item => ({ ...item }))); }
          return `读到：手续费现在是第 ${current.version} 版。那次修改是否生效，${row.commandOrigin ? "以查询原操作为准" : "请到操作记录与审批确认"}。记录继续保留。`;
        }
        const current = await fetchPurchasePaymentRecord(row.scope);
        if (owns()) setSelected(current.intentNo);
        return `读到：这笔付款现在是「${shownStateText(current)}」。状态可能是别人改的，记录继续保留。`;
      },
      retry: restricted ? undefined : async checked => {
        if (mutation.current || !owns()) throw new Error("上一项操作还在处理，请稍后再试");
        mutation.current = true; setBusy(true);
        try {
          const result = await retryPurchasePayment(row, checked);
          if (owns()) ctx.toast(isPolicy ? "已确认结果，请核对手续费" : `已确认结果：${shownStateText(result as PurchasePaymentRecord)}`, "success");
        } finally { mutation.current = false; if (owns()) setBusy(false); }
      },
      release: () => releasePurchasePayment(row),
      after: isPolicy ? afterPolicyRecovery : afterPaymentRecovery,
    };
  };
  const pendingItems = pending.map(pendingItem);
  const confirmFor = (scope: string | null) => withD1Recovery(ctx.openActionConfirm, () => {
    const row = pendingPurchasePayments(owner).find(record => record.scope === scope);
    return row && pendingItem(row);
  });

  async function rereadPolicy(opened: PurchasePaymentPolicy, input: PurchasePaymentChannel[]) {
    setPolicyLoading(true);
    try {
      const latest = await fetchPurchasePaymentPolicy();
      if (!owns()) return;
      const edited = editedChannels(opened, input);
      if (latest.version <= opened.version || edited.some(row => !latest.channels.some(channel => channel.paymentMethod === row.paymentMethod))) {
        throw new Error("手续费数据不完整，请刷新后再试，暂时不能修改。");
      }
      const moved: string[] = [];
      const merged = latest.channels.map(row => {
        const before = opened.channels.find(channel => channel.paymentMethod === row.paymentMethod);
        const mine = edited.find(channel => channel.paymentMethod === row.paymentMethod);
        if (!before) return { ...row };
        const next = { ...row };
        for (const field of feeFields(row.paymentMethod)) {
          if (!sameFee(field, row[field], before[field])) moved.push(`${methodText[row.paymentMethod]} · ${feeLabel[field]} ${feeValue(before[field], field)} → ${feeValue(row[field], field)}`);
          if (mine && !sameFee(field, mine[field], before[field])) Object.assign(next, { [field]: mine[field] });
        }
        return next;
      });
      const review = moved.length ? `别人刚改过：${moved.join("；")}。` : POLICY_CONFLICT;
      setPolicy(latest); setDraft(merged); setPolicyConflict(false); setNotice(review); setTouched(false);
      return { latest, merged, review };
    } finally { if (owns()) setPolicyLoading(false); }
  }

  function openPolicyConfirm(currentPolicy: PurchasePaymentPolicy, input: PurchasePaymentChannel[], afterSaved?: PageDeparture, review?: string) {
    const departure = departureAfterSave(afterSaved);
    const edits = editedChannels(currentPolicy, input);
    const constraints = currentPolicy.constraints;
    const channels = edits.filter(row => validPurchaseChannel(row, constraints)).map(({ configured: _configured, ...row }) => row);
    const blockedReason = !constraints ? "暂时拿不到可填范围，只能查看" : !edits.length ? "还没有修改"
      : channels.length !== edits.length ? "有填错的项，按框下的提示改" : undefined;
    const rows = channels.flatMap(row => {
      const before = currentPolicy.channels.find(item => item.paymentMethod === row.paymentMethod)!;
      return feeFields(row.paymentMethod).map(field => ({ key: `${row.paymentMethod}:${field}`, label: `${methodText[row.paymentMethod]} · ${feeLabel[field]}`, before: feeValue(before[field], field), after: feeValue(row[field], field) }));
    });
    confirmFor("policy")({ briefKind: "config", action: "修改付款手续费", title: "修改付款手续费", reasonMin: 10, reasonMax: 300,
      formKey: currentPolicy.version,
      buttonDisabledReason: blockedReason,
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      confirmLabel: "确认保存",
      detail: "新手续费只用于之后发起的付款，已下单的按原费用。",
      content: <>{review && <Notice tone="warn">{review}</Notice>}<DiffList rows={rows} restTitle="没改的项" /></>,
      completionCopy: "新手续费只用于之后发起的付款，已下单的按原费用。只修改手续费，不会收款、退款或改动用户余额。",
      onDismiss: departure.cancel,
      run: async reason => {
        if (blockedReason || mutation.current || !owns()) {
          departure.cancel();
          throw new Error("页面状态已变化，请刷新后重试。");
        }
        mutation.current = true; setBusy(true); setNotice("");
        try {
          await updatePurchasePaymentPolicy(owner, currentPolicy.version, channels, reason);
          if (!owns()) { departure.cancel(); return; }
          ctx.toast("已保存。新手续费只用于之后发起的付款，已下单的按原费用。", "success");
          await loadPolicy();
          departure.complete();
        } catch (failure) {
          departure.cancel();
          if (owns() && failure instanceof PurchasePaymentApiError && failure.reasonCode === "PURCHASE_PAYMENT_POLICY_VERSION_CONFLICT") {
            setPolicyConflict(true);
            setNotice(POLICY_CONFLICT);
            throw new ConfirmReadConflict({
              renderNotice: readLatest => <Notice tone="warn" action={<Button size="sm" onClick={readLatest}>读取最新</Button>}>{POLICY_CONFLICT}</Notice>,
              readLatest: async () => {
                const result = await rereadPolicy(currentPolicy, input);
                if (result) openPolicyConfirm(result.latest, result.merged, undefined, result.review);
                return true;
              },
            });
          }
          throw failure;
        }
        finally { mutation.current = false; if (owns()) { syncPending(); setBusy(false); } }
      } });
  }

  function savePolicy(afterSaved?: PageDeparture) {
    if (!policy || !valid || policyPending || policyConflict || busy || !canEdit) { cancelPageDeparture(afterSaved); return; }
    openPolicyConfirm(policy, draft, afterSaved);
  }

  const issues = policy ? draft.map(row => Object.fromEntries(FEE_FIELDS.map(field => {
    if (row.paymentMethod === CLOSED_METHOD) return [field, undefined];
    if (field === "networkConfirmFeeUsdt" && row.paymentMethod === "HDPAY_BANK") return [field, undefined];
    if (field === "minTopupPrincipal" && row.paymentMethod !== "HDPAY_BANK") return [field, undefined];
    const before = policy.channels.find(item => item.paymentMethod === row.paymentMethod)!;
    if (!before.configured && row[field] === null) return [field, undefined];
    return [field, feeIssue(field, row[field], policy)];
  })) as Record<FeeField, string | undefined>) : [];
  const saveBlock = !canEdit ? "只有超级管理员能改" : policyLoading ? "正在加载最新数据" : busy ? "正在提交" : policyPending ? "上次保存结果未知，先在本页上方核对"
    : policyConflict ? "请先读取最新" : !policy?.constraints ? "暂时拿不到可填范围，只能查看" : !changed ? "还没有修改" : !valid ? "有填错的项，按框下的提示改" : undefined;
  const feeSummary = policyLoading ? "正在加载" : policyError ? "读取失败" : policy
    ? `${policy.channels.filter(row => row.paymentMethod !== CLOSED_METHOD).length + missingMethods.filter(method => method !== CLOSED_METHOD).length} 种付款方式${unconfigured ? `，${unconfigured} 种未配置 · 用户付款时看不到` : "，都已配置"}，${methodText[CLOSED_METHOD]}${TRC20_CLOSED}${changed ? "，有修改没保存" : ""}` : "—";
  const feeFoldOpen = feeOpen ?? (unconfigured > 0 || changed || !!policyError);
  const doRefreshPolicy = () => { setRefreshAsk(false); void loadPolicy(); };
  const discardPolicy = () => {
    setDraft(policy?.channels.map(row => ({ ...row })) ?? []);
    setTouched(false);
  };
  const leave = useLeaveGuard(canEdit && changed, discardPolicy);

  const items = records?.items ?? [];
  const index = items.findIndex(row => row.intentNo === selected);
  const statusOptions = STATE_GROUPS.map(group => ({ label: group.label, options: group.states.map(value => ({ value, label: filterText[value] })) }));
  const advisor = useAdvisorColumn(items);
  const columns = 6 + (advisor ? 1 : 0);
  const filtered = status !== "" || method !== "" || paymentScope.narrows;
  const clearFilters = () => { setStatus(""); setMethod(""); paymentScope.clear(); setPage(1); };
  return <>
    {!scoped && <PendingNotices items={pendingItems} disabled={busy} />}
    {notice && <Notice tone="warn" action={policyConflict && policy && <Button size="sm" loading={policyLoading} onClick={() => {
      void rereadPolicy(policy, draft).catch(failure => { if (owns()) setNotice(message(failure)); });
    }}>读取最新</Button>}>{notice}</Notice>}
    {!scoped && manualCount !== undefined && manualCount !== "failed" && manualCount.n > 0 && status !== "MANUAL_REVIEW" && (
      <Notice tone="warn" title="有付款需人工处理" action={<Button size="sm" onClick={() => { setStatus("MANUAL_REVIEW"); setMethod(""); setPage(1); }}>只看需人工处理</Button>}>
        金额不对、到账太晚或核对没通过的付款，系统不会自动完成，要人核对后处理。
      </Notice>
    )}
    {/* 状态和付款方式是范围，选了就生效；创建日期和专属客服是条件，点「查询」才生效（ST-16、ST-17）。
        这张表的筛选一共不超过 3 个时（本人范围的客服：两个下拉加日期）全放主条，不收进「更多筛选」（ST-15）。 */}
    <FilterBar
      scope={<>
        <FilterField><Select aria-label="付款状态" value={status} onChange={value => { setStatus(value); setPage(1); }} options={[{ value: "", label: "全部状态" }]} groups={statusOptions} /></FilterField>
        <FilterField><Select aria-label="付款方式" value={method} onChange={value => { setMethod(value); setPage(1); }} options={[{ value: "", label: "全部方式" }, ...purchasePaymentMethods.map(value => ({ value, label: methodText[value] }))]} /></FilterField>
      </>}
      more={!inlineScope && (advisors.delivered || advisors.showAdvisor) && <>
        {advisors.delivered && <ScopeDateField filter={paymentScope} dateLabel="创建日期" />}
        {advisors.showAdvisor && <ScopeAdvisorField filter={paymentScope} options={advisorOptions} onRetry={retryAdvisorOptions} />}
      </>}
      moreCount={inlineScope ? undefined : paymentScope.count}
      onSubmit={advisors.delivered ? () => { if (!paymentScope.submit()) return; if (page === 1 && !paymentScope.changed) void loadRecords(); else setPage(1); } : undefined}
      querying={recordsLoading}
      onClear={clearFilters}
      canClear={filtered || paymentScope.changed}
      applied={scopeChips(paymentScope, "创建日期", advisorOptions).map(chip => ({ ...chip, onRemove: () => { chip.onRemove(); setPage(1); } }))}
      result={paymentScope.changed ? "条件未应用" : undefined}
      notice={paymentScope.dateError ? `${scopeDateProblem(paymentScope, "创建日期")}这次没有查询${recordsError ? "。" : "，下面仍是上次的结果。"}` : paymentScope.urlNotice}
    >
      {inlineScope && advisors.delivered && <ScopeDateField inline filter={paymentScope} dateLabel="创建日期" />}
      {inlineScope && advisors.showAdvisor && <ScopeAdvisorField inline filter={paymentScope} options={advisorOptions} onRetry={retryAdvisorOptions} />}
    </FilterBar>
    <Panel flush icon={ReceiptText} tone="role-2" title="付款记录" sub={records && filtered ? `当前筛选 ${records.total} 笔` : undefined} explain="银行卡付款，和以前建的 USDT 付款单。USDT 购买现在都先充值再用余额付，不再新建。"
      actions={<Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={recordsLoading} onClick={() => { void loadRecords(); if (!scoped) void loadCount(); }}>刷新</Button>}>
      <Table label="付款记录" aria-busy={recordsLoading}>
        <thead><tr>
          <Th sticky="start">付款单 · 时间（{zoneLabel()}）</Th>
          <Th icon={User} tone="users">用户</Th>
          {advisor && <D1AdvisorTh account={advisor === "account"} />}
          <Th>用途 · 付款方式</Th>
          <Th align="right" icon={Coins} tone="money">用户实付（USDT）</Th>
          <Th>状态</Th>
          <Th sticky="end" align="right">操作</Th>
        </tr></thead>
        <tbody>
          {recordsLoading ? <TableLoading columns={columns} rows={5} />
            : recordsError ? <TableMessage columns={columns} role="alert">付款记录读取失败。{recordsError} <Button size="sm" onClick={() => void loadRecords()}>重试</Button></TableMessage>
              : items.length === 0 ? <TableMessage columns={columns} role="status">{filtered ? <>没有符合条件的付款记录。 <Button size="sm" onClick={clearFilters}>清除筛选</Button></> : "暂无付款记录。用户用银行卡付款时会出现在这里。"}</TableMessage>
                : items.map(row => {
                  const rowPending = pending.some(item => item.scope === row.intentNo);
                  const reason = refundClosed(row) ? "退款已核对，付款已结案" : paymentReasonText(row.reason);
                  return <Tr key={row.intentNo} selected={row.intentNo === selected} onOpen={() => setSelected(row.intentNo)}>
                    <Td sticky="start"><Cell mono full main={row.intentNo} sub={<ListTime value={row.createdAt} />} /></Td>
                    <Td><D1UserCell row={row} href={userHref(row)} /></Td>
                    {advisor && <Td className="d1-col-advisor"><D1AdvisorCell name={row.supportAdvisorName} account={row.supportAdvisorAccount} /></Td>}
                    <Td><Cell main={kindText[row.kind] ?? "用途待确认"} sub={methodText[row.paymentMethod]} /></Td>
                    <Td align="right"><Cell num main={usdt(row.totalUsdt)} sub={`订单 ${usdt(row.subtotalUsdt)}`} /></Td>
                    <Td><Cell main={<StatusTag tone={shownStateTone(row)}>{shownStateText(row)}</StatusTag>} sub={rowPending ? "有操作结果未知" : purchaseWasDelivered(row) && row.status !== "DELIVERED" ? "业务已完成" : reason} title={reason} /></Td>
                    <Td sticky="end" align="right"><Button size="sm" variant="ghost" onClick={() => setSelected(row.intentNo)}>查看详情</Button></Td>
                  </Tr>;
                })}
        </tbody>
      </Table>
      {records && records.total > 0 && <Pager label="付款记录" total={records.total} page={records.pageNum} pageSize={PAGE_SIZE} sizes={[PAGE_SIZE]} loading={recordsLoading} onPage={next => setPage(next)} onPageSize={() => setPage(1)} />}
    </Panel>

    {!scoped && <Fold title="付款手续费" icon={CreditCard} tone="role-4" summary={feeSummary} alert={unconfigured > 0 || changed || !!policyError} alertTone={policyError ? "danger" : "warn"}
      open={feeFoldOpen} onOpenChange={setFeeOpen}
      explain={<><p>用户实付 = 订单金额 + 订单金额 × 手续费比例 + 每笔固定费 + 网络费（仅 USDT）。全部填 0 表示这种付款方式免费。</p><p>新手续费只用于之后发起的付款，已下单的按原费用。没配置的付款方式，付款弹窗里不显示。</p><p>USDT 购买现在都先充值再用余额付，只收充值手续费；USDT 手续费只对以前建的付款单有效。</p><p>银行卡和 USDT 付款不需要支付密码。钱包余额付款不收手续费，要输入支付密码。</p></>}
      actions={reach("/platform/audit", "platform_a2_read") ? <Link className="rd-link" href="/platform/audit?domain=D">修改历史</Link> : undefined}>
      {policyLoading && !policy ? <BlockState state="loading" title="正在加载付款手续费…" />
        : policyError ? <BlockState state="error" title="付款手续费加载失败" detail={policyError} onRetry={() => void loadPolicy()} />
          : policy && <div className="rd-stack">
            {!canEdit && <p className="rd-note">只有超级管理员能改付款手续费。</p>}
            {canEdit && !policy.constraints && <p className="rd-note">暂时拿不到可填范围，只能查看，不能修改。</p>}
            <Table label="付款手续费" className="d1-fee-table">
              <thead><tr>
                <Th>付款方式</Th>
                {FEE_FIELDS.map(field => <Th key={field} align={canEdit && policy.constraints ? "left" : "right"} title={`${feeLabel[field]}（${feeUnit[field]}）`}>{feeHead[field]}（{feeUnit[field]}）</Th>)}
              </tr></thead>
              <tbody>{draft.map((row, rowIndex) => {
                const saved = policy.channels.find(item => item.paymentMethod === row.paymentMethod)!;
                const closed = row.paymentMethod === CLOSED_METHOD;
                return <tr key={row.paymentMethod}>
                  <Td><Cell main={<>{methodText[row.paymentMethod]} <Explain label={`${methodText[row.paymentMethod]}怎么收费`} content={methodNote[row.paymentMethod]} /></>} sub={closed ? closedTag : saved.configured ? undefined : <StatusTag tone="warn">未配置</StatusTag>} /></Td>
                  {FEE_FIELDS.map(field => {
                    if (field === "networkConfirmFeeUsdt" && row.paymentMethod === "HDPAY_BANK") return <Td key={field} align={canEdit && policy.constraints ? "left" : "right"}><Cell main="不收" /></Td>;
                    if (field === "minTopupPrincipal" && row.paymentMethod !== "HDPAY_BANK") {
                      return <Td key={field} align={canEdit && policy.constraints ? "left" : "right"}><Cell main={<>{usdt(saved.minTopupPrincipal)} <Explain label="USDT 最低充值金额在哪改" content="USDT 的最低充值金额在「USDT 充值 › 充值与地址设置」改。" /></>} /></Td>;
                    }
                    if (!canEdit || !policy.constraints) return <Td key={field} align="right"><Cell num main={saved[field] == null ? "未配置" : usdt(saved[field])} /></Td>;
                    const edited = !sameFee(field, row[field], saved[field]);
                    const issue = touched || edited ? issues[rowIndex]?.[field] : undefined;
                    return <Td key={field}>
                      <NumberInput aria-label={`${methodText[row.paymentMethod]}${feeLabel[field]}`} aria-invalid={issue ? true : undefined} unit={feeUnit[field]} inputMode={field === "minTopupPrincipal" ? "numeric" : "decimal"}
                        placeholder="未配置" step={field === "minTopupPrincipal" ? 1 : 0.01} value={row[field] ?? ""} disabled={closed || busy || policyPending || policyLoading}
                        onChange={event => { const next = event.target.value; setDraft(current => current.map(item => item.paymentMethod === row.paymentMethod ? { ...item, [field]: next === "" && !saved.configured && field !== "minTopupPrincipal" ? null : next } : item)); }} />
                      {issue ? <div className="rd-form-error" role="alert">{issue}</div>
                        : edited && <div className="rd-note">现在 {saved[field] == null ? "未配置" : usdt(saved[field])}</div>}
                    </Td>;
                  })}
                </tr>;
              })}
              {missingMethods.map(method => <tr key={method}>
                <Td><Cell main={methodText[method]} sub={method === CLOSED_METHOD ? closedTag : <StatusTag tone="warn">未配置</StatusTag>} /></Td>
                <Td colSpan={FEE_FIELDS.length}>{method === CLOSED_METHOD ? <Cell full main="读不到这个渠道" />
                  : <Cell full main="读不到这个渠道，不能修改" sub="用户付款时看不到；核对部署后刷新" />}</Td>
              </tr>)}</tbody>
            </Table>
            <div className="rd-col-foot">
              <span className="rd-row-actions">
                {changed && <span className="rd-note">没保存：{changedChannels.map(row => methodText[row.paymentMethod]).join("、")}。切页签不会丢。</span>}
                <Button variant="ghost" icon={<RefreshCw size={14} aria-hidden />} disabled={busy} loading={policyLoading} onClick={() => changed ? setRefreshAsk(true) : doRefreshPolicy()}>刷新</Button>
                {canEdit && policy.constraints && <>
                  <Button disabled={busy || policyLoading || policyPending} disabledReason={changed ? undefined : "还没有修改"} onClick={() => { setDraft(policy.channels.map(row => ({ ...row }))); setTouched(false); }}>撤销修改</Button>
                  <Button variant="primary" disabledReason={saveBlock} onBlockedClick={() => setTouched(true)} onClick={() => savePolicy()}>保存修改</Button>
                </>}
              </span>
            </div>
          </div>}
    </Fold>}

    <LeaveDialog guard={leave} saveName="保存并立即生效" saveBlocked={saveBlock} onSave={savePolicy} />
    {/* 页头刷新：和离开同一个框，只问放弃还是继续（OP-29、OP-30、CP-69）。 */}
    <LeaveDialog guard={{ asking: refreshAsk, stay: () => setRefreshAsk(false), discard: doRefreshPolicy, startSave: () => () => {} }} intent="refresh"
      description={`刷新后${changedChannels.map(row => methodText[row.paymentMethod]).join("、")}的修改不会保留。`} />

    <PaymentDetail key={selected ?? "none"} intentNo={selected} owner={owner} owns={owns} ctx={{ ...ctx, openActionConfirm: confirmFor(selected) }} reloadTick={reloadTick}
      pending={!!selected && pending.some(row => row.scope === selected)}
      nav={{ hasPrev: index > 0, hasNext: index >= 0 && index < items.length - 1, onPrev: () => setSelected(items[index - 1]?.intentNo ?? selected), onNext: () => setSelected(items[index + 1]?.intentNo ?? selected) }}
      onChanged={() => { syncPending(); void loadRecords(); void loadCount(); }} onClose={() => setSelected(null)} />
  </>;
}

/** 写操作回包可能不带用户资料：同一笔付款保留已读到的编号、昵称、头像和顾问。 */
function keepIdentity(previous: PurchasePaymentRecord | null, next: PurchasePaymentRecord): PurchasePaymentRecord {
  if (previous?.intentNo !== next.intentNo || previous.userId !== next.userId) return next;
  const identity = Object.fromEntries(
    (["userNo", "nickname", "avatarRef", "supportAdvisorName", "supportAdvisorAccount"] as const)
      .filter(key => Object.hasOwn(previous, key))
      .map(key => [key, previous[key]]),
  );
  return { ...identity, ...next };
}

function PaymentDetail({ intentNo, owner, owns, ctx, reloadTick, pending, nav, onChanged, onClose }: { intentNo: string | null; owner: number; owns: () => boolean; ctx: DCtx; reloadTick: number; pending: boolean; nav: { hasPrev: boolean; hasNext: boolean; onPrev: () => void; onNext: () => void }; onChanged: () => void; onClose: () => void }) {
  const reach = useReach();
  const userHref = useD1UserDetailHref();
  const [record, setRecord] = useState<PurchasePaymentRecord | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [loading, setLoading] = useState(false);
  const live = useRef(true), sequence = useRef(0), mutation = useRef(false);
  const load = useCallback(async () => {
    if (!intentNo) return;
    const id = ++sequence.current; setLoading(true); setError(""); setRecord(null);
    try { const next = await fetchPurchasePaymentRecord(intentNo); if (live.current && owns() && id === sequence.current) setRecord(next); }
    catch (failure) { if (live.current && owns() && id === sequence.current) setError(message(failure)); }
    finally { if (live.current && owns() && id === sequence.current) setLoading(false); }
  }, [intentNo, owns]);
  useEffect(() => { live.current = true; void load(); return () => { live.current = false; sequence.current++; }; }, [load]);
  // 页头「刷新」也重读打开着的这笔（D1-A02）。
  const firstTick = useRef(reloadTick);
  useEffect(() => { if (reloadTick !== firstTick.current) void load(); }, [reloadTick, load]);
  // 客服视图只读（B215 第 5 条），不出核对和结案。
  const { d1d2ReadOnly: scoped } = useAdvisorScope();
  const canReconcile = !scoped && allowed("finance_d1_bank_reconcile");
  const block = loading ? "正在加载最新数据" : busy ? "正在提交" : error ? "这笔付款读取失败，刷新后再试" : revalidateBlock(record, pending);
  function revalidate() {
    if (!record || block || !intentNo || !canReconcile) return;
    const current = record;
    const expectedVersion = record.version!;
    ctx.openActionConfirm({ briefKind: "funds", action: `重新核对到账 · ${intentNo}`, title: "重新核对到账", reasonMin: 10, reasonMax: 300,
      confirmLabel: "确认核对",
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      facts: <Facts>
        <Fact k="用户实付" lead tone="role-1" unit="USDT">{usdt(current.totalUsdt)}</Fact>
        <Fact k="付款单">{intentNo}</Fact>
        <Fact k="用户"><D1UserText row={current} /></Fact>
        <Fact k="现在状态">{stateText[current.status]}</Fact>
      </Facts>,
      detail: "会再查一次支付商或链上记录，并重新检查库存、资格和设备位。",
      completionCopy: "不会重新收款、强制完成、退款，也不会转进钱包余额。金额不对、到账太晚或核对不通过的，仍然留给人工处理。",
      run: async reason => {
        if (mutation.current || !live.current || !owns()) throw new Error("付款信息或登录身份已变化，请重新打开详情。");
        mutation.current = true; setBusy(true); setError("");
        try {
          const next = await revalidatePurchasePayment(owner, intentNo, expectedVersion, reason) as PurchasePaymentRecord;
          if (!live.current || !owns()) return;
          setRecord(previous => keepIdentity(previous, next));
          ctx.toast(`已重新核对：${stateText[next.status]}。${purchaseWasDelivered(next) ? "业务已完成。" : "业务还没完成，请按当前状态继续处理。"}`, "success"); onChanged();
        } catch (failure) { if (live.current && owns()) { onChanged(); void load(); } throw failure; }
        finally { mutation.current = false; if (live.current && owns()) setBusy(false); }
      } });
  }
  const closeoutShown = canReconcile && !!record && refundCloseoutApplies(record);
  function closeout() {
    if (!record || block || !intentNo || !canReconcile || !refundCloseoutApplies(record)) return;
    const current = record, method = record.paymentMethod;
    const expectedVersion = record.version!;
    const arrival = current.arrivals?.length === 1 ? current.arrivals[0] : undefined;
    // 链上退款要填交易号和日志序号，银行卡由后端向支付商重查（D2-A07 资金核验同类，OP-40）。
    const txidHint = method === "CREGIS_USDT_TRC20" ? "64 位十六进制，不带 0x" : "64 位十六进制，可带 0x";
    ctx.openActionConfirm({ briefKind: "funds", action: `退款结案 · ${intentNo}`, title: "退款结案", reasonMin: 10, reasonMax: 300,
      confirmLabel: "确认结案", confirmTone: "danger", reasonPlaceholder: "例如：退款工单号、退款日期和核对人",
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      statedBrief: { impact: "不发起转账，也不改用户钱包。这笔付款结案并释放占用的名额；待付款的原订单关闭，归还库存和优惠。",
        check: method === "HDPAY_BANK" ? "核对付款单、用户和应付越南盾，理由写清退款依据。" : "核对付款单、用户、退款交易号和日志序号，理由写清退款依据。" },
      facts: <Facts>
        <Fact k="用户实付" lead tone="role-1" unit="USDT">{usdt(current.totalUsdt)}</Fact>
        <Fact k="付款单">{intentNo}</Fact>
        <Fact k="用户"><D1UserText row={current} /></Fact>
        <Fact k="付款方式">{methodText[method]}</Fact>
        {method === "HDPAY_BANK" ? <>
          <Fact k="应付越南盾" unit="₫">{current.amountVnd ? vnd(current.amountVnd) : "尚未提供"}</Fact>
          <Fact k="支付商单号">{current.providerReference || "尚未提供"}</Fact>
        </> : arrival && <Fact k="原到账"><span data-mono><LongValue value={arrival.txid} kind="hash" label="交易号" /></span> · 日志序号 {arrival.log_index} · {usdt(arrival.amount)} USDT</Fact>}
        <Fact k="现在状态">{shownStateText(current)}</Fact>
      </Facts>,
      detail: method === "HDPAY_BANK" ? "会向支付商重查这笔原付款单：退款状态是已退款，单号和越南盾金额都对上才结案。"
        : "会核对这笔链上退款：在原到账之后、已最终确认，从本单收款地址把收到的全额退回原付款地址。部分退款、多笔到账或从别的钱包退回的，要另行对账。",
      completionCopy: "不可撤销。结案后这笔付款不能再完成，也不能重新核对到账。",
      businessForm: method === "HDPAY_BANK" ? undefined : {
        kind: "multi-field",
        feedback: value => {
          const txid = (value.refundTxid ?? "").trim();
          return txid && !normalizePurchasePaymentRefundTxid(txid, method) ? { invalid: true, field: "refundTxid", message: `退款交易号要填 ${txidHint}` } : { invalid: false, message: "" };
        },
        fields: [
          { key: "refundTxid", label: "退款交易号", inputKind: "text", placeholder: txidHint, wide: true },
          { key: "refundLogIndex", label: "退款日志序号", inputKind: "number", min: 0, max: 2_147_483_647, step: 1, placeholder: "例如 0", help: "这笔退款转账在交易里的日志序号，0 也是有效值" },
        ],
      },
      run: async (reason, _value, form) => {
        if (mutation.current || !live.current || !owns()) throw new Error("付款信息或登录身份已变化，请重新打开详情。");
        const logIndex = Number(form?.refundLogIndex);
        if (method !== "HDPAY_BANK" && !validPurchasePaymentRefundLogIndex(logIndex)) throw new Error("退款日志序号要填 0 或正整数。");
        mutation.current = true; setBusy(true); setError("");
        try {
          const next = await closeoutPurchasePaymentRefund(owner, intentNo, expectedVersion, reason,
            method === "HDPAY_BANK" ? { paymentMethod: method } : { paymentMethod: method, refundTxid: form?.refundTxid ?? "", refundLogIndex: logIndex });
          if (!live.current || !owns()) return;
          setRecord(previous => keepIdentity(previous, next));
          ctx.toast("已退款结案：退款已核对，这笔付款不会再完成。", "success"); onChanged();
        } catch (failure) { if (live.current && owns()) { onChanged(); void load(); } throw failure; }
        finally { mutation.current = false; if (live.current && owns()) setBusy(false); }
      } });
  }
  const r = record;
  const auditReachable = !scoped && reach("/platform/audit", "platform_a2_read") && !!intentNo;
  return <Drawer open={!!intentNo} onClose={onClose} title="付款详情" sub={intentNo ?? undefined} icon={ReceiptText} tone="role-2" busy={busy} nav={nav}
    footer={<Decision
      note={canReconcile ? block : undefined}
      explain={auditReachable ? `${closeoutShown ? "「重新核对到账」" : ""}再查一次支付商或链上记录。不会重新收款、强制完成、退款，也不会转进钱包余额。${closeoutShown ? "「退款结案」只登记财务已完成的退款，不动钱，结案后不能撤销。" : ""}` : undefined}
      danger={closeoutShown ? <Button variant="danger-outline" disabledReason={block} onClick={closeout}>退款结案</Button> : undefined}
      others={<>
        {/* 只读刷新：只重读这笔，不发写请求；提交中不能点（D1-A02）。 */}
        <Button variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={loading} disabled={busy} onClick={() => void load()}>刷新</Button>
        {auditReachable && intentNo && <Link className="rd-link" href={`/platform/audit?domain=D&object=${encodeURIComponent(intentNo)}`}>到「操作记录与审批」查看处理过程</Link>}
      </>}
      primary={canReconcile ? <Button variant="primary" disabledReason={block} onClick={revalidate}>重新核对到账</Button> : undefined} />}>
    {error ? <BlockState state="error" title="付款详情加载失败" detail={error} onRetry={() => void load()} />
      : <JudgmentPoints loading={loading || !r} rows={r ? [
        { label: "用户实付", icon: Coins, tone: "money", value: `${usdt(r.totalUsdt)} USDT`, reason: `订单 ${usdt(r.subtotalUsdt)} · 手续费 ${usdt(r.channelFeeUsdt)} · 网络费 ${usdt(r.networkConfirmFeeUsdt)}` },
        { label: "用途 · 付款方式", value: `${kindText[r.kind] ?? "用途待确认"} · ${methodText[r.paymentMethod]}` },
        { label: "状态", state: shownStateTone(r) === "progress" ? undefined : shownStateTone(r), value: shownStateText(r), reason: refundClosed(r) ? "退款已核对，付款已结案。" : paymentReasonText(r.reason) },
        { label: "是否完成", state: r.refundStatus === "REFUNDED" || purchaseWasDelivered(r) && r.status === "DELIVERED" && r.receipt ? undefined : "warn", value: r.refundStatus === "REFUNDED" ? "没有完成，已退款" : purchaseWasDelivered(r) ? "已完成" : r.receipt ? "业务已确认，待核对" : "还没完成", reason: deliveryNote(r) },
        ...(pending ? [{ label: "结果未知", state: "warn" as const, value: "这笔付款有一次操作结果未知，请在页面上方的提醒里查看。" }] : []),
      ] : []} />}
    {r && <>
      <D1UserBlock row={r} href={userHref(r)} />
      <Fold inset title="金额明细" summary={r.paymentMethod === "HDPAY_BANK" ? (r.amountVnd ? `应付 ${vnd(r.amountVnd)} ₫` : "应付越南盾尚未提供") : r.paymentMethod === "CREGIS_USDT_TRC20" ? "外部链上费用由用户另付" : "矿工费由用户另付"}>
        <KeyValues rows={[
          { key: "business", label: "订单金额", value: r.businessAmountUsdt == null ? "尚未提供" : `${usdt(r.businessAmountUsdt)} USDT` },
          { key: "subtotal", label: "收款金额", value: `${usdt(r.subtotalUsdt)} USDT` },
          { key: "round", label: "取整差额", value: r.roundingAdjustmentUsdt == null ? "尚未提供" : `${usdt(r.roundingAdjustmentUsdt)} USDT` },
          { key: "fee", label: "手续费", value: `${usdt(r.channelFeeUsdt)} USDT` },
          { key: "network", label: "网络费", value: `${usdt(r.networkConfirmFeeUsdt)} USDT` },
          { key: "cost", label: "通道实际成本", value: r.providerActualFeeUsdt == null ? "尚未提供" : `${usdt(r.providerActualFeeUsdt)} USDT` },
          ...(r.paymentMethod === "HDPAY_BANK" ? [
            { key: "fx", label: "锁定汇率", value: r.fxRateVndPerUsdt ? `1 USDT = ${vnd(r.fxRateVndPerUsdt)} ₫` : "尚未提供" },
            { key: "vnd", label: "应付越南盾", value: r.amountVnd ? `${vnd(r.amountVnd)} ₫` : "尚未提供" },
          ] : r.paymentMethod === "CREGIS_USDT_TRC20" ? [{ key: "gas", label: "外部链上费用", value: "用户在钱包里另付的 TRX、能量和带宽不算在内。" }]
            : [{ key: "gas", label: "矿工费", value: `用户在自己钱包里另付的 ${r.paymentMethod === "CREGIS_USDT_ERC20" ? "ETH" : "BNB"} 矿工费不算在内。` }]),
        ]} />
      </Fold>
      {r.arrivals && <Fold inset title="链上到账" summary={r.arrivals.length ? `${r.arrivals.length} 笔` : "还没有链上到账记录"}>
        {r.arrivals.length === 0 ? <p className="rd-note">还没有链上到账记录。</p> : <RecordList label="链上到账" records={r.arrivals.map(row => ({
          id: `${row.txid}:${row.log_index}`, value: usdt(row.amount), unit: "USDT",
          status: row.status === "CONFIRMED" ? <StatusTag tone="ok">已核对</StatusTag> : row.status === "MANUAL_REVIEW" ? <StatusTag tone="warn">需人工处理</StatusTag> : <StatusTag tone="progress">待确认</StatusTag>,
          // 抽屉里成组的到账用记录列表（CP-46 之二、VS-109）：交易号和日志序号一行，区块号、区块哈希和确认数一行，两个哈希都能悬停、Tab 到复制看全值、复制全值。
          object: <span className="d1-arrival-ids"><span>交易号 <LongValue value={row.txid} kind="hash" label="交易号" tip /> · 日志序号 {row.log_index}</span><span>区块号 {row.block_number} · 区块哈希 <LongValue value={row.block_hash} kind="hash" label="区块哈希" tip /> · 确认数 {row.confirmations}</span></span>,
        }))} />}
      </Fold>}
      {r.refundReceipt && <Fold inset title="退款记录" summary={`${time(r.refundReceipt.closedAt)} 结案`}>
        <KeyValues rows={[
          { key: "amount", label: "退款金额", value: r.refundReceipt.channel === "HDPAY" ? `${vnd(r.refundReceipt.amount.split(".")[0])} ₫` : `${usdt(r.refundReceipt.amount)} USDT` },
          ...(r.refundReceipt.channel === "HDPAY" ? [
            { key: "provider", label: "支付商单号", value: r.refundReceipt.providerOrderId, mono: true },
          ] : [
            { key: "txid", label: "退款交易号", value: <LongValue value={r.refundReceipt.txid} kind="hash" label="退款交易号" />, mono: true, sub: `日志序号 ${r.refundReceipt.logIndex} · 区块号 ${r.refundReceipt.blockNumber}` },
            { key: "block", label: "区块哈希", value: <LongValue value={r.refundReceipt.blockHash} kind="hash" label="区块哈希" />, mono: true },
            { key: "from", label: "退款转出地址", value: <LongValue value={r.refundReceipt.fromAddress} kind="address" label="退款转出地址" />, mono: true },
            { key: "to", label: "退回地址", value: <LongValue value={r.refundReceipt.toAddress} kind="address" label="退回地址" />, mono: true },
            { key: "arrival", label: "对应原到账", value: <LongValue value={r.refundReceipt.arrivalTxid} kind="hash" label="原到账交易号" />, mono: true, sub: `日志序号 ${r.refundReceipt.arrivalLogIndex}` },
          ]),
          { key: "closed", label: `结案时间（${zoneLabel()}）`, value: time(r.refundReceipt.closedAt) },
          { key: "admin", label: "结案管理员编号", value: r.refundReceipt.adminId, mono: true },
          { key: "reason", label: "结案理由", value: r.refundReceipt.reason },
        ]} />
      </Fold>}
      <Fold inset title="单号和版本" summary={r.providerReference ? "含支付商单号" : "支付商单号尚未提供"}>
        <KeyValues rows={[
          { key: "version", label: "付款单版本", value: r.version ?? "尚未提供" },
          { key: "fee", label: "锁定费用版本", value: r.feePolicyVersion ?? "尚未提供" },
          { key: "provider", label: "支付商单号", value: r.providerReference || "尚未提供", mono: !!r.providerReference },
          { key: "created", label: `创建时间（${zoneLabel()}）`, value: time(r.createdAt) },
          { key: "updated", label: `更新时间（${zoneLabel()}）`, value: time(r.updatedAt) },
        ]} />
      </Fold>
    </>}
  </Drawer>;
}

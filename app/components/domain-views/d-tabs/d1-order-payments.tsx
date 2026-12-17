"use client";

import { usePagerSnapshot } from "@/app/components/rd/use-list-size";
import { nextRecoveryDeadline } from "@/lib/admin/abe-recovery-access";
import { usePendingReplayDeadline } from "../design-kit";
import { useReach } from "@/lib/nav/use-reach";
import { financeChannelHref } from "@/lib/nav/finance-channel-link";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Coins, CreditCard, ReceiptText, RefreshCw } from "lucide-react";
import {
  AdminIdentityInline, BlockState, Button, Cell, Change, ConfigList, ConfigRow, Decision, Drawer, Fact, Facts, FilterBar, FilterField, Fold, IrreversibleTag, JudgmentPoints, KeyValues,
  Notice, Pager, Panel, RecordList, Select, StatusTag, Table, TableLoading, TableMessage, Td, Th, Tr, ListTime,
} from "@/app/components/rd";
import type { StateTone } from "@/app/components/rd";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { ConfirmReadConflict } from "@/lib/admin/h-conflict-review";
import { normalizePurchasePaymentRefundTxid, purchasePaymentHasConfirmedBankFunds, purchasePaymentMethods, purchaseWasDelivered, validPurchasePaymentRefundLogIndex, type PurchasePaymentMethod, type PurchasePaymentPolicy, type PurchasePaymentPage, type PurchasePaymentRecord, type PurchasePaymentState, type PurchasePaymentWalletBlock } from "@/lib/admin/purchase-payment-contract";
import { fetchPurchasePaymentPolicy, fetchPurchasePaymentRecords, fetchPurchasePaymentRecord, revalidatePurchasePayment, closeoutPurchasePaymentRefund, pendingPurchasePayments, retryPurchasePayment, releasePurchasePayment, canRetryPurchasePayment, purchasePaymentRetryDeadline, PurchasePaymentApiError, type PendingPurchasePayment } from "@/lib/admin/purchase-payment-client";
import { purchasePaymentChangesTrc20, TRC20_CLOSED, TRC20_PAYMENT_METHOD } from "@/lib/admin/trc20-closed";
import { usePageRead } from "../use-page-read";
import { D1Reason, d1ReasonText, LongValue, MidId, PendingNotices, withD1Recovery, fixedCatAmount, useD1Params, useD1Reading, usdt, vnd, writeParams, zoneLabel, type D1Activity, type D1Count, type D1PendingItem } from "./d1-shared";
import { formatFixedAmount } from "./d-amount";
import type { DCtx } from "./types";
import { D1AdvisorCell, D1AdvisorTh, D1UserBlock, D1UserCell, D1UserText, useAdvisorColumn } from "./d1-user";
import { CustomerFilterField, withCustomerNotice } from "../customer-cell";
import { customerFilterChip, useCustomerFilter } from "@/lib/admin/use-customer-filter";
import { customerFilterLostFromUrl } from "@/lib/admin/customer-phone";
import { useD1UserDetailHref } from "@/lib/nav/use-d1-user-detail-href";
import { ScopeAdvisorField, ScopeDateField, scopeChips, scopeDateProblem, useAdvisorScope, useScopeFilter, type AdvisorOptionsState } from "../advisor-scope";

const methodText: Record<PurchasePaymentMethod, string> = { HDPAY_BANK: "银行卡支付", CREGIS_USDT_BSC: "USDT（BEP20）", CREGIS_USDT_ERC20: "USDT（ERC20）", CREGIS_USDT_TRC20: "USDT（TRC20）" };
/** TRC20 外部付款通道暂未开放：手续费不能改、不提交，没配置也不算要处理的事。 */
const CLOSED_METHOD: PurchasePaymentMethod = TRC20_PAYMENT_METHOD;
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
// 判断要点里只写原因，处理办法在底部按钮旁（OP-151、OP-126）。
const walletBlockCause: Record<PurchasePaymentWalletBlock, string> = {
  PURCHASE_PAYMENT_REFUND_OWNER_UNAVAILABLE: "付款用户的账户不可用。",
  PURCHASE_PAYMENT_REFUND_WALLET_UNAVAILABLE: "这位用户的余额账户不可用。",
};
const walletBlockText: Record<PurchasePaymentWalletBlock, string> = {
  PURCHASE_PAYMENT_REFUND_OWNER_UNAVAILABLE: "付款用户的账户不可用，不能退到余额；请联系值班人员核对这位用户的账户",
  PURCHASE_PAYMENT_REFUND_WALLET_UNAVAILABLE: "这位用户的余额账户不可用，不能退到余额；请联系值班人员核对用户余额",
};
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
  return d1ReasonText(value, "付款原因待核实");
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
const message = (failure: unknown) => displayAdminReadError(failure);
const time = (value: string) => formatBusinessTimeCompact(value, "—");
const allowed = (authority: string) => { const session = useAdminAuth.getState().session; return !!session && (session.authorities.includes(authority) || ["superadmin", "super"].includes(session.role)); };
const RETRY_WINDOW_TEXT = "已超过 10 分钟，不能再重试，请到操作记录与审批核对";
const PAYMENT_SIZES = [20, 50, 100];

function refundCloseoutImpact(kind: PurchasePaymentRecord["kind"], moneyImpact: string) {
  const impact = `${moneyImpact}这笔付款结案并释放占用的名额`;
  return kind === "ORDER_PAY" ? `${impact}；原订单还在待付款、也没有别的付款在处理时，一并关闭，归还库存和优惠。` : `${impact}。`;
}

/** 已完成没有、钱和业务的关系，一句话（D1-C61）。 */
function deliveryNote(record: PurchasePaymentRecord) {
  // D1-E: B240：退到 App 余额的单钱进了用户钱包，去向写在状态那一行。
  if (record.refundStatus === "REFUNDED") return record.refundReceipt?.channel === "WALLET" ? "这笔不会再完成。" : "钱已退回用户并结案，这笔不会再完成，也不会转进用户余额。";
  if (purchaseWasDelivered(record)) {
    if (record.status !== "DELIVERED") return "资金有异常待核查；不会再完成、自动退款或转进用户余额。";
    return record.receipt ? "业务已完成。" : "状态是已完成，但没有业务确认记录，请核对原业务记录。";
  }
  // D1-E: B240：能退到用户余额的单，不写「不会把钱转进用户余额」，免得和「退款结案」打架。
  return record.receipt ? "完成状态还没确定，请核对原业务记录；不会重复完成。"
    : record.refundMethod === "WALLET" && record.refundCloseoutEligible === true ? "收到钱不等于完成；不会自动退款。" : "收到钱不等于完成；不会自动退款，也不会转进用户余额。";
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

export function D1OrderPayments({ opened, ctx, advisors, onCount, onActivity, onUnconfigured, reloadTick }: { opened: boolean; ctx: DCtx; advisors: AdvisorOptionsState; onCount: (count: D1Count) => void; onActivity: (lines: D1Activity) => void; onUnconfigured: (count: number) => void; reloadTick: number }) {
  const session = useAdminAuth(s => s.session), epoch = useAdminAuth(s => s.authEpoch);
  if (!session || !allowed("finance_d1_read")) return null;
  return <Workspace key={`${session.adminId}:${epoch}`} opened={opened} ctx={ctx} advisors={advisors} owner={session.adminId} epoch={epoch} onCount={onCount} onActivity={onActivity} onUnconfigured={onUnconfigured} reloadTick={reloadTick} />;
}

function Workspace({ opened, ctx, advisors, owner, epoch, onCount, onActivity, onUnconfigured, reloadTick }: { opened: boolean; ctx: DCtx; advisors: AdvisorOptionsState; owner: number; epoch: number; onCount: (count: D1Count) => void; onActivity: (lines: D1Activity) => void; onUnconfigured: (count: number) => void; reloadTick: number }) {
  const reach = useReach();
  const userHref = useD1UserDetailHref();
  // 客服视图（B215）：只留付款记录和详情，不读手续费和需人工处理的数，不显示结果未知的操作。
  const { d1d2ReadOnly: scoped } = useAdvisorScope();
  // 创建日期和专属客服（B216）。
  const url = useD1Params();
  const { readParam, readPage } = url;
  const paymentScope = useScopeFilter({ from: "paymentFrom", to: "paymentTo", advisor: "paymentAdvisor" }, advisors, true, url);
  const { options: advisorOptions, retry: retryAdvisorOptions } = advisors;
  /** 两个下拉加日期、专属客服里实际出现的：一共不超过 3 个时全放主条（ST-15）。 */
  const customerFilter = useCustomerFilter("D1_PAYMENTS", "paymentCustomer");
  const customerParams = customerFilter.params;
  const customerFilterOn = customerFilter.mode !== "none";
  const inlineScope = 2 + (customerFilterOn ? 1 : 0) + (advisors.delivered ? 1 : 0) + (advisors.showAdvisor ? 1 : 0) <= 3;
  const { params: paymentFilters, waitingForDelivery: paymentWaiting } = paymentScope;
  const [policy, setPolicy] = useState<PurchasePaymentPolicy | null>(null);
  const [records, setRecords] = useState<PurchasePaymentPage | null>(null);
  const [status, setStatus] = useState(() => readParam("paymentStatus", [...STATE_GROUPS.flatMap(group => group.states)]) ?? "");
  const [method, setMethod] = useState(() => readParam("paymentMethod", purchasePaymentMethods) ?? "");
  const [pageSize, setPageSize] = useState(() => PAYMENT_SIZES.find(size => String(size) === readParam("paymentPageSize")) ?? 20);
  const [page, setPage] = useState(() => customerFilterLostFromUrl(readParam("paymentCustomer")) ? 1 : readPage("paymentPage"));
  const [pending, setPending] = useState<PendingPurchasePayment[]>([]), [selected, setSelected] = useState<string | null>(null);
  const [walletReadbackTick, setWalletReadbackTick] = useState(0);
  usePendingReplayDeadline(nextRecoveryDeadline(pending.map(row => ({ expiresAt: purchasePaymentRetryDeadline(row) }))));
  const [policyError, setPolicyError] = useState(""), [recordsError, setRecordsError] = useState("");
  const [policyLoading, setPolicyLoading] = useState(true), [recordsReading, setRecordsLoading] = useState(true), [busy, setBusy] = useState(false);
  const recordsLoading = recordsReading || paymentWaiting;
  const paymentPager = usePagerSnapshot(records && { total: records.total, page: records.pageNum, pageSize: records.pageSize }, recordsLoading, epoch);
  const [manualCount, setManualCount] = useState<D1Count>(undefined);
  const [countLoading, setCountLoading] = useState(false);
  useD1Reading((opened && recordsLoading) || (!scoped && (policyLoading || countLoading)));
  const request = useMemo(() => ({ status, paymentMethod: method, pageNum: page, pageSize, ...paymentFilters, ...customerParams }),
    [status, method, page, pageSize, paymentFilters, customerParams]);
  const lastRequest = useRef<typeof request | null>(null);
  const [feeOpen, setFeeOpen] = useState<boolean | null>(null);
  const live = useRef(true), policySequence = useRef(0), recordSequence = useRef(0), countSequence = useRef(0), mutation = useRef(false);
  const owns = useCallback(() => live.current && useAdminAuth.getState().session?.adminId === owner && useAdminAuth.getState().authEpoch === epoch, [owner, epoch]);
  const syncPending = useCallback(() => setPending(pendingPurchasePayments(owner)), [owner]);
  const policyRead = usePageRead(), listRead = usePageRead(), countRead = usePageRead();
  const loadPolicy = useCallback(async (readback = false) => {
    const sequence = ++policySequence.current; setPolicyLoading(true); setPolicyError("");
    try { const next = await fetchPurchasePaymentPolicy(policyRead.start(readback)); if (owns() && sequence === policySequence.current) setPolicy(next); }
    catch (failure) { if (owns() && sequence === policySequence.current) { setPolicy(null); setPolicyError(message(failure)); } }
    finally { if (owns() && sequence === policySequence.current) setPolicyLoading(false); }
  }, [owns, policyRead]);
  const loadRecords = useCallback(async (readback = false) => {
    if (!opened) return;
    if (!customerParams) { setRecords(null); setRecordsLoading(false); return; }
    if (paymentWaiting) return;
    const sequence = ++recordSequence.current; setRecordsLoading(true); setRecordsError("");
    if (lastRequest.current !== request) setRecords(null);
    lastRequest.current = request;
    try {
      const next = await fetchPurchasePaymentRecords(request, listRead.start(readback));
      if (owns() && sequence === recordSequence.current) {
        const lastPage = Math.max(1, Math.ceil(next.total / pageSize));
        if (page > lastPage) setPage(lastPage);
        else setRecords(next);
      }
    }
    catch (failure) { if (owns() && sequence === recordSequence.current) { setRecords(null); setRecordsError(message(failure)); } }
    finally { if (owns() && sequence === recordSequence.current) setRecordsLoading(false); }
  }, [opened, request, page, pageSize, owns, paymentWaiting, customerParams, listRead]);
  // 待人工处理是全量口径，和付款列表的筛选独立。
  const loadCount = useCallback(async (readback = false) => {
    if (scoped) return;
    const sequence = ++countSequence.current; setCountLoading(true);
    try { const next = await fetchPurchasePaymentRecords({ status: "MANUAL_REVIEW", paymentMethod: "", pageNum: 1, pageSize: 1 }, countRead.start(readback)); if (owns() && sequence === countSequence.current) setManualCount({ n: next.total }); }
    catch { if (owns() && sequence === countSequence.current) setManualCount("failed"); }
    finally { if (owns() && sequence === countSequence.current) setCountLoading(false); }
  }, [owns, scoped, countRead]);
  useLayoutEffect(() => {
    live.current = true;
    setBusy(mutation.current);
    if (!scoped) { syncPending(); void loadPolicy(); }
    return () => { live.current = false; policySequence.current++; policyRead.cancel(); };
  }, [loadPolicy, syncPending, scoped, policyRead, reloadTick]);
  useLayoutEffect(() => { void loadCount(); return () => { countSequence.current++; countRead.cancel(); }; }, [loadCount, reloadTick, countRead]);
  useLayoutEffect(() => { void loadRecords(); return () => { recordSequence.current++; listRead.cancel(); }; }, [loadRecords, reloadTick, listRead]);
  useEffect(() => { onCount(manualCount); }, [onCount, manualCount]);
  useEffect(() => { writeParams({ paymentStatus: status || null, paymentMethod: method || null, paymentPage: page > 1 ? page : null, paymentPageSize: pageSize === 20 ? null : pageSize }); }, [status, method, page, pageSize]);

  // TRC20 的占位行不计入待配置数，兼容旧响应缺少该行。
  const missingMethods = policy ? purchasePaymentMethods.filter(method => !policy.channels.some(row => row.paymentMethod === method)) : [];
  const unconfigured = (policy?.channels.filter(row => !row.configured && row.paymentMethod !== CLOSED_METHOD).length ?? 0) + missingMethods.filter(method => method !== CLOSED_METHOD).length;
  useEffect(() => { onUnconfigured(unconfigured); }, [onUnconfigured, unconfigured]);
  const activity = useMemo(() => [
    ...(pending.length ? [`有 ${pending.length} 次操作结果未知`] : []),
  ], [pending.length]);
  useEffect(() => { onActivity(activity); }, [onActivity, activity]);

  // 恢复只重读它影响的数据：付款单的恢复不重读手续费（D1-A01、A04）。
  const afterPolicyRecovery = () => { syncPending(); void loadPolicy(true); };
  const afterPaymentRecovery = () => { syncPending(); void loadRecords(true); void loadCount(true); };
  const pendingItem = (row: PendingPurchasePayment): D1PendingItem => {
    const isPolicy = row.scope === "policy";
    const restricted = isPolicy && purchasePaymentChangesTrc20(row.body);
    const authority = isPolicy ? "finance_d1_fx_manage" : "finance_d1_bank_reconcile";
    const permitted = useAdminAuth.getState().session?.authorities.includes(authority);
    const expiryReason = canRetryPurchasePayment(row) ? undefined
      : row.commandOrigin ? "已超过 10 分钟，不能再重试，先查询原操作" : RETRY_WINDOW_TEXT;
    const blocked = expiryReason ?? (permitted ? undefined : "这个账号没有这项权限");
    const paymentRecoveryHint = "能读取这笔付款现在的状态作参考，原操作的结果到操作记录与审批确认，这条记录继续保留。";
    const retryHint = blocked ? "" : "按原操作重试不会重复执行。";
    return {
      key: row.commandKey,
      record: row.commandOrigin ? row : undefined,
      label: isPolicy ? "修改付款手续费" : `${row.refundPaymentMethod ? "退款结案" : "重新核对到账"} · ${row.scope}`,
      createdAt: row.createdAt,
      // 原请求里有 TRC20 付款手续费：只能查询和读现值，写明为什么和下一步（OP-93、OP-126）。
      onlyCheck: restricted ? `原请求改了 USDT（TRC20）的付款手续费，TRC20 ${TRC20_CLOSED}，不能按原操作重试` : undefined,
      // 订单付款的重新核对和退款结案本来就不带出处（原键回执只读契约在后端待办），不是升级前的旧记录（BUG-549）。
      hint: restricted ? null : expiryReason ?? (row.commandOrigin ? "结论以查询原操作为准，现在的值只能参考。"
        : isPolicy ? `升级前留下的记录，查不了原结果。现在的值只能参考${retryHint ? `；${retryHint}` : "。"}`
        : paymentRecoveryHint + retryHint),
      blocked,
      readBlock: (isPolicy ? policyLoading : recordsLoading) ? "正在加载最新数据"
        : (isPolicy ? !policy : !records) ? "读取失败" : undefined,
      auditHref: isPolicy ? "/platform/audit?domain=D" : `/platform/audit?domain=D&object=${encodeURIComponent(row.scope)}`,
      verify: async () => {
        if (isPolicy) {
          const sequence = policySequence.current;
          const current = await fetchPurchasePaymentPolicy();
          if (owns() && sequence === policySequence.current) setPolicy(current);
          return `读到：手续费现在是第 ${current.version} 版。那次修改是否生效，${row.commandOrigin ? "以查询原操作为准" : "请到操作记录与审批确认"}。记录继续保留。`;
        }
        const current = await fetchPurchasePaymentRecord(row.scope);
        if (owns()) setSelected(current.intentNo);
        return `读到：这笔付款现在是「${shownStateText(current)}」。状态可能是别人改的，记录继续保留。`;
      },
      retry: restricted || !permitted ? undefined : async checked => {
        if (mutation.current || !owns()) throw new Error("上一项操作还在处理，请稍后再试");
        mutation.current = true; setBusy(true);
        try {
          const result = await retryPurchasePayment(row, checked);
          if (owns()) {
            // D1-E: B240 — read back the selected wallet refund after replay, too.
            if (row.walletRefundAmount !== undefined && row.scope === selected) setWalletReadbackTick(tick => tick + 1);
            ctx.toast(isPolicy ? "已确认结果，请核对手续费" : `已确认结果：${shownStateText(result as PurchasePaymentRecord)}`, "success");
          }
        } catch (failure) {
          // D1-E: B240：余额退款按原操作重试被拒时写余额退款的话，只看命令自带的退款方式；HDPay 和链上照旧用共用词典。
          if (row.walletRefundAmount !== undefined && failure instanceof PurchasePaymentApiError && !failure.unknownOutcome) {
            const text = failure.reasonCode === "PURCHASE_PAYMENT_REFUND_VERSION_CONFLICT" ? "这笔付款已更新，这次没有退钱。点「读取现在的值」核对最新状态。"
              : failure.reasonCode === "PURCHASE_PAYMENT_REFUND_ALREADY_CLOSED" ? "这笔付款已经退款结案，这次没有再退钱。点「读取现在的值」后在详情里看退款记录。"
              : failure.reasonCode === "PURCHASE_PAYMENT_REFUND_WALLET_CONFLICT" ? "用户余额刚有变动，这次没有退钱。点「读取现在的值」核对最新状态。" : undefined;
            if (text) throw new PurchasePaymentApiError(text, failure.status, false, failure.reasonCode);
          }
          throw failure;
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

  const feeSummary = policyLoading && !policy ? "正在加载" : policyError ? "读取失败" : policy
    ? `已搬到通道管理，这里只读${unconfigured ? `，${unconfigured} 种未配置 · 用户付款时看不到` : ""}` : "—";
  const feeFoldOpen = feeOpen ?? (unconfigured > 0 || !!policyError);

  const items = records?.items ?? [];
  const index = items.findIndex(row => row.intentNo === selected);
  const statusOptions = STATE_GROUPS.map(group => ({ label: group.label, options: group.states.map(value => ({ value, label: filterText[value] })) }));
  const advisor = useAdvisorColumn(items);
  const columns = 6 + (advisor ? 1 : 0);
  const filtered = status !== "" || method !== "" || paymentScope.narrows || !!customerFilter.value;
  const clearFilters = () => { setStatus(""); setMethod(""); paymentScope.clear(); customerFilter.clear(); setPage(1); };
  return <>
    {!scoped && <PendingNotices items={pendingItems} disabled={busy} hideBlockedRetry />}
    {!scoped && manualCount !== undefined && manualCount !== "failed" && manualCount.n > 0 && status !== "MANUAL_REVIEW" && (
      <Notice tone="warn" title="有付款需人工处理" action={<Button size="sm" onClick={() => { setStatus("MANUAL_REVIEW"); setMethod(""); setPage(1); }}>只看需人工处理</Button>}>
        金额不对、到账太晚或核对没通过的付款，系统不会自动完成，要人核对后处理。
      </Notice>
    )}
    {/* 状态和付款方式是范围，选了就生效；创建日期和专属客服是条件，点「查询」才生效（ST-16、ST-17）。
        这张表的筛选一共不超过 3 个时（本人范围的客服：两个下拉加日期）全放主条，不收进「更多筛选」（ST-15）。 */}
    <Panel flush title="付款记录" explain="银行卡付款，和以前建的 USDT 付款单。USDT 购买现在都先充值再用余额付，不再新建。"
      actions={<Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={recordsLoading} onClick={() => { void loadRecords(); if (!scoped) void loadCount(); }}>刷新</Button>}>
      <div className="d-panel-filter">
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
          onSubmit={customerFilterOn || advisors.delivered ? () => {
            const next = customerFilter.validate();
            if (!next || !paymentScope.submit()) return;
            customerFilter.apply(next);
            if (page === 1 && !paymentScope.changed && !customerFilter.changed) void loadRecords();
            else setPage(1);
          } : undefined}
          querying={recordsLoading}
          onClear={clearFilters}
          canClear={filtered || paymentScope.changed || customerFilter.changed}
          applied={[...scopeChips(paymentScope, "创建日期", advisorOptions).map(chip => ({ ...chip, onRemove: () => { chip.onRemove(); setPage(1); } })), ...customerFilterChip(customerFilter, () => setPage(1))]}
          result={paymentScope.changed || customerFilter.changed ? "条件未应用" : undefined}
          end={records ? (filtered ? "当前筛选 " : "共 ") + records.total.toLocaleString("en-US") + " 笔" : undefined}
          notice={withCustomerNotice(paymentScope.dateError ? `${scopeDateProblem(paymentScope, "创建日期")}这次没有查询${recordsError ? "。" : "，下面仍是上次的结果。"}` : paymentScope.urlNotice, customerFilter.notice)}
        >
          <CustomerFilterField list="D1_PAYMENTS" invalid={customerFilter.refused} value={customerFilter.draft} onChange={customerFilter.setDraft} />
          {inlineScope && advisors.delivered && <ScopeDateField inline filter={paymentScope} dateLabel="创建日期" />}
          {inlineScope && advisors.showAdvisor && <ScopeAdvisorField inline filter={paymentScope} options={advisorOptions} onRetry={retryAdvisorOptions} />}
        </FilterBar>
      </div>
      <Table label="付款记录" aria-busy={recordsLoading}>
        <thead>
          <tr>
            <th colSpan={advisor ? 3 : 2}>单据与用户</th>
            <th colSpan={2}>付款与金额</th>
            <th className="d-judge">核对状态</th>
            <th data-sticky="end" aria-hidden />
          </tr>
          <tr>
            <Th sticky="start" className="d1-col-id">付款单 · 时间（{zoneLabel()}）</Th>
            <Th>用户</Th>
            {advisor && <D1AdvisorTh account={advisor === "account"} />}
            <Th>用途 · 付款方式</Th>
            <Th align="right">用户实付（USDT）</Th>
            <Th className="d-judge">状态</Th>
            <Th sticky="end" align="right">操作</Th>
          </tr>
        </thead>
        <tbody>
          {recordsLoading && !records ? <TableLoading columns={columns} rows={5} />
            : recordsError ? <TableMessage columns={columns} role="alert" title="付款记录加载失败">{recordsError} <Button size="sm" onClick={() => void loadRecords()}>重试</Button></TableMessage>
              : items.length === 0 ? <TableMessage columns={columns} role="status">{filtered ? <>没有符合条件的付款记录。 <Button size="sm" onClick={clearFilters}>清除筛选</Button></> : "暂无付款记录。用户用银行卡付款时会出现在这里。"}</TableMessage>
                : items.map(row => {
                  const rowPending = pending.some(item => item.scope === row.intentNo);
                  const reason = refundClosed(row) ? (row.refundReceipt?.channel === "WALLET" ? "已退到用户余额，付款已结案" : "退款已核对，付款已结案") : paymentReasonText(row.reason);
                  return <Tr key={row.intentNo} selected={row.intentNo === selected} onOpen={() => setSelected(row.intentNo)}>
                    <Td sticky="start" className="d1-col-id"><Cell mono full title={row.intentNo} main={<MidId value={row.intentNo} />} sub={<ListTime value={row.createdAt} />} /></Td>
                    <Td><D1UserCell row={row} href={userHref(row)} /></Td>
                    {advisor && <Td className="d1-col-advisor"><D1AdvisorCell name={row.supportAdvisorName} account={row.supportAdvisorAccount} identity={row.supportAdvisorIdentity} /></Td>}
                    <Td><Cell main={kindText[row.kind] ?? "待确认"} sub={methodText[row.paymentMethod]} /></Td>
                    <Td align="right"><Cell num main={fixedCatAmount(row.totalUsdt, "flow")} sub={<>订单 {fixedCatAmount(row.subtotalUsdt, "flow")}</>} /></Td>
                    <Td className="d-judge"><Cell main={<StatusTag filled tone={shownStateTone(row)}>{shownStateText(row)}</StatusTag>} sub={rowPending ? "有操作结果未知" : purchaseWasDelivered(row) && row.status !== "DELIVERED" ? "业务已完成" : reason} title={reason} /></Td>
                    <Td sticky="end" align="right"><Button size="sm" variant="ghost" onClick={() => setSelected(row.intentNo)}>查看详情</Button></Td>
                  </Tr>;
                })}
        </tbody>
      </Table>
      {paymentPager && <Pager label="付款记录" {...paymentPager} sizes={PAYMENT_SIZES} loading={recordsLoading} onPage={next => setPage(next)} onPageSize={size => { setPageSize(size); setPage(1); }} />}
    </Panel>

    {!scoped && <Fold title="付款手续费" icon={CreditCard} tone="role-other" summary={feeSummary} alert={unconfigured > 0 || !!policyError} alertTone={policyError ? "danger" : "warn"}
      open={feeFoldOpen} onOpenChange={setFeeOpen}
      explain={<><p>用户实付 = 订单金额 + 订单金额 × 手续费比例 + 每笔固定费 + 网络费（仅 USDT）。全部填 0 表示这种付款方式免费。</p><p>新手续费只用于之后发起的付款，已下单的按原费用。没配置的付款方式，付款弹窗里不显示。</p><p>USDT 购买现在都先充值再用余额付，只收充值手续费；USDT 手续费只对以前建的付款单有效。</p><p>银行卡和 USDT 付款不需要支付密码。钱包余额付款不收手续费，要输入支付密码。</p></>}
      actions={reach("/platform/audit", "platform_a2_read") ? <Link className="rd-link" href="/platform/audit?domain=D">修改历史</Link> : undefined}>
      {/* D8-40a：付款手续费在 D8 修改。 */}
      {policyLoading && !policy ? <BlockState state="loading" title="正在加载付款手续费…" />
        : policyError ? <BlockState state="error" title="付款手续费加载失败" detail={policyError} onRetry={() => void loadPolicy()} />
          : policy && <ConfigList label="付款手续费">
            {purchasePaymentMethods.map(method => {
              const row = policy.channels.find(item => item.paymentMethod === method);
              const closed = method === CLOSED_METHOD;
              const fee = (field: FeeField) => row?.[field] == null ? `${feeLabel[field]} 未配置` : field === "channelFeeRatePct" ? `${feeLabel[field]} ${usdt(row[field])}%` : `${feeLabel[field]} ${usdt(row[field])} USDT`;
              return <ConfigRow key={method} name={methodText[method]}
                value={!row ? "读不到这个渠道" : !row.configured && !closed ? <StatusTag tone="warn">未配置</StatusTag> : FEE_FIELDS.filter(field => !(field === "networkConfirmFeeUsdt" && method === "HDPAY_BANK")).map(fee).join(" · ")}
                sub={closed ? TRC20_CLOSED : !row ? "用户付款时看不到；核对部署后刷新" : !row.configured ? "用户付款时看不到" : undefined}
                action={closed || !reach("/finance/channels", "finance_d1_read") ? undefined : <Link className="rd-link" href={method === "HDPAY_BANK" ? financeChannelHref("bank-order", "order-fees") : financeChannelHref("usdt-order", method)} prefetch={false}>去通道管理 →</Link>} />;
            })}
          </ConfigList>}
    </Fold>}

    <PaymentDetail key={selected ?? "none"} intentNo={opened ? selected : null} owner={owner} owns={owns} ctx={{ ...ctx, openActionConfirm: confirmFor(selected) }} reloadTick={reloadTick} walletReadbackTick={walletReadbackTick}
      pending={!!selected && pending.some(row => row.scope === selected)}
      nav={{ hasPrev: index > 0, hasNext: index >= 0 && index < items.length - 1, onPrev: () => setSelected(items[index - 1]?.intentNo ?? selected), onNext: () => setSelected(items[index + 1]?.intentNo ?? selected) }}
      onChanged={afterPaymentRecovery} onClose={() => setSelected(null)} />
  </>;
}

/** 写操作回包可能不带用户资料：同一笔付款保留已读到的身份字段。 */
function keepIdentity(previous: PurchasePaymentRecord | null, next: PurchasePaymentRecord): PurchasePaymentRecord {
  if (previous?.intentNo !== next.intentNo || previous.userId !== next.userId) return next;
  const identity = Object.fromEntries(
    (["userNo", "nickname", "avatarRef", "supportAdvisorName", "supportAdvisorAccount", "phoneFull", "phoneMasked"] as const)
      .filter(key => Object.hasOwn(previous, key))
      .map(key => [key, previous[key]]),
  );
  const keepAdvisor = !Object.hasOwn(next, "supportAdvisorName") && !Object.hasOwn(next, "supportAdvisorAccount");
  return { ...identity, ...(keepAdvisor ? { supportAdvisorIdentity: previous.supportAdvisorIdentity } : {}), ...next };
}

function PaymentDetail({ intentNo, owner, owns, ctx, reloadTick, walletReadbackTick, pending, nav, onChanged, onClose }: { walletReadbackTick: number; intentNo: string | null; owner: number; owns: () => boolean; ctx: DCtx; reloadTick: number; pending: boolean; nav: { hasPrev: boolean; hasNext: boolean; onPrev: () => void; onNext: () => void }; onChanged: () => void; onClose: () => void }) {
  const reach = useReach();
  const userHref = useD1UserDetailHref();
  const [record, setRecord] = useState<PurchasePaymentRecord | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [loading, setLoading] = useState(false);
  const live = useRef(true), sequence = useRef(0), mutation = useRef(false), closeoutForm = useRef(0);
  const detailRead = usePageRead();
  useD1Reading(!!intentNo && loading);
  const load = useCallback(async (readback = true) => {
    if (!intentNo) return;
    const id = ++sequence.current; setLoading(true); setError("");
    try { const next = await fetchPurchasePaymentRecord(intentNo, detailRead.start(readback)); if (live.current && owns() && id === sequence.current) setRecord(next); }
    catch (failure) { if (live.current && owns() && id === sequence.current) { setRecord(null); setError(message(failure)); } }
    finally { if (live.current && owns() && id === sequence.current) setLoading(false); }
  }, [intentNo, owns, detailRead]);
  // 页头「刷新」也重读打开着的这笔（D1-A02）。钱包核对不随关抽屉取消。
  const lastWalletRead = useRef(walletReadbackTick);
  useLayoutEffect(() => {
    live.current = true;
    setBusy(mutation.current);
    void load(walletReadbackTick !== lastWalletRead.current);
    lastWalletRead.current = walletReadbackTick;
    return () => { live.current = false; sequence.current++; detailRead.cancel(); };
  }, [load, reloadTick, walletReadbackTick, detailRead]);
  // 客服视图只读（B215 第 5 条），不出核对和结案。
  const { d1d2ReadOnly: scoped } = useAdvisorScope();
  const canReconcile = !scoped && allowed("finance_d1_bank_reconcile");
  const block = loading ? "正在加载最新数据" : busy ? "正在提交" : error ? "这笔付款加载失败，请重试" : revalidateBlock(record, pending);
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
      completionCopy: "不会重新收款、强制完成、退款，也不会转进用户余额。金额不对、到账太晚或核对不通过的，仍然留给人工处理。",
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
  // D1-E: B240 — old AllPay responses use payment evidence for display only.
  const legacyAllPay = record?.paymentMethod === "HDPAY_BANK" && record.bankProvider === "ALLPAY" && record.refundMethod === undefined;
  const closeoutShown = canReconcile && !!record && (legacyAllPay
    ? purchasePaymentHasConfirmedBankFunds(record) && !record.receipt && !purchaseWasDelivered(record)
      && !record.refundReceipt && record.refundStatus !== "REFUNDED"
    : refundCloseoutApplies(record) || !!record.refundCloseoutBlockedReason);
  // D1-E: B240：后端给了 refundMethod=WALLET 且有结案资格时退到用户 App 余额；没有 refundMethod 的旧后端照 B238 置灰。
  const walletCloseout = record?.refundMethod === "WALLET" && record.refundCloseoutEligible === true;
  // D1-E: B240 补充：本来能退到余额、但用户或余额账户不可用的单，入口置灰并常显原因（OP-126）。
  const walletBlock = record?.refundCloseoutBlockedReason ? walletBlockText[record.refundCloseoutBlockedReason] : undefined;
  // D1-E: B238
  const allPayCloseoutBlock = walletBlock ?? (record?.bankProvider === "ALLPAY" && !walletCloseout
    ? "这笔的支付商不支持在这里退款结案，请联系值班人员处理。"
    : undefined);
  const closeoutBlock = allPayCloseoutBlock ?? block;
  // D1-E: B240：退到用户余额，金额和收款人由系统定，不填外部退款凭证；确认按钮和理由同外部凭证的结案框。
  // 版本冲突时框内「加载最新」读这笔的最新记录，按最新的值重开这个框，理由清空（OP-97）；before 是上一个框里的记录，状态变了写前后。
  function openWalletCloseout(current: PurchasePaymentRecord, before?: PurchasePaymentRecord) {
    if (!intentNo) return;
    let rejected: PurchasePaymentApiError | undefined;
    ctx.openActionConfirm({ briefKind: "funds", action: `退款结案 · ${intentNo}`, title: "退款结案", reasonMin: 10, reasonMax: 300, formKey: ++closeoutForm.current,
      confirmLabel: "确认结案", confirmTone: "danger", reasonPlaceholder: "写清工单号和处理依据",
      effect: <><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag /></>,
      // D1-E: B240：只有购买（ORDER_PAY）才会去关原订单，还要原订单在待付款、没有别的付款在处理；其他用途没有要关的原订单。
      statedBrief: { impact: refundCloseoutImpact(current.kind, "用户实付全额退到用户余额。"), check: "核对付款单、用户和退回金额。" },
      facts: <Facts>
        <Fact k="退回金额" lead tone="role-1" unit="USDT">{usdt(current.totalUsdt)}</Fact>
        <Fact k="用户"><D1UserText row={current} /></Fact>
        <Fact k="钱的去向">退到用户余额</Fact>
        <Fact k="付款单">{intentNo}</Fact>
        <Fact k="付款方式">{methodText[current.paymentMethod]}</Fact>
        <Fact k="支付商">{current.bankProvider === "ALLPAY" ? "AllPay" : "HDPay"}</Fact>
        <Fact k="现在状态">{before && shownStateText(before) !== shownStateText(current) ? <Change from={shownStateText(before)} to={shownStateText(current)} settled /> : shownStateText(current)}</Fact>
      </Facts>,
      detail: "按付款时锁定的 USDT 金额退回，不按现在的汇率重算。系统直接记账，不用填外部退款凭证。",
      completionCopy: "结案后这笔付款不能再完成，也不能重新核对到账。",
      run: async reason => {
        if (mutation.current || !live.current || !owns()) throw new Error("付款信息或登录身份已变化，请重新打开详情。");
        if (rejected) throw rejected;
        mutation.current = true; setBusy(true); setError("");
        try {
          const next = await closeoutPurchasePaymentRefund(owner, intentNo, current.version!, reason,
            { paymentMethod: "HDPAY_BANK", refundMethod: "WALLET", totalUsdt: current.totalUsdt });
          if (!live.current || !owns()) return;
          ctx.toast(`已确认结果：${shownStateText(next)}`, "success");
          onChanged(); void load();
        } catch (failure) {
          // OP-97: keep the reason in the existing dialog and require a new confirmation for fresh data.
          if (failure instanceof PurchasePaymentApiError && !failure.unknownOutcome && failure.status === 409
            && (failure.reasonCode === "PURCHASE_PAYMENT_REFUND_VERSION_CONFLICT" || failure.reasonCode === "PURCHASE_PAYMENT_REFUND_ALREADY_CLOSED")) rejected = failure;
          if (live.current && owns()) { onChanged(); void load(); }
          // D1-E: B240：余额退款没有退款凭据，版本冲突写余额退款的话，框内给「加载最新」（OP-97）。
          if (rejected && rejected === failure && rejected.reasonCode === "PURCHASE_PAYMENT_REFUND_VERSION_CONFLICT") throw new ConfirmReadConflict({
            disabledReason: "这笔付款刚有更新，先点「加载最新」",
            renderNotice: readLatest => <Notice tone="warn" action={<Button size="sm" onClick={readLatest}>加载最新</Button>}>这笔付款刚有更新，这次没有结案，也没有退钱。加载最新后重新核对。</Notice>,
            readLatest: async () => {
              const latest = await fetchPurchasePaymentRecord(intentNo);
              if (!live.current || !owns()) return false;
              setRecord(previous => keepIdentity(previous, latest));
              if (latest.refundMethod !== "WALLET" || latest.refundCloseoutEligible !== true || !refundCloseoutApplies(latest) || revalidateBlock(latest, pending))
                throw new ConfirmReadConflict(undefined, "按最新状态，这笔付款已经不能退款结案，这次没有退钱。关掉后看详情里的最新状态。", true);
              openWalletCloseout(latest, current);
              return false;
            },
          });
          // D1-E: B240：余额退款已经结案时写余额退款的话，框里只留「取消」（OP-126）；HDPay 和链上照旧用共用词典。
          if (rejected && rejected === failure && rejected.reasonCode === "PURCHASE_PAYMENT_REFUND_ALREADY_CLOSED")
            throw new ConfirmReadConflict(undefined, "这笔付款已退款结案，这次没有再退钱。关掉后看退款记录。", true);
          throw failure;
        } finally { mutation.current = false; if (live.current && owns()) setBusy(false); }
      } });
  }
  function closeout() {
    if (!record || closeoutBlock || !intentNo || !canReconcile || !refundCloseoutApplies(record)) return;
    if (walletCloseout) {
      openWalletCloseout(record);
      return;
    }
    const current = record, method = record.paymentMethod;
    const expectedVersion = record.version!;
    const arrival = current.arrivals?.length === 1 ? current.arrivals[0] : undefined;
    // 链上退款要填交易号和日志序号，银行卡由后端向支付商重查（D2-A07 资金核验同类，OP-40）。
    const txidHint = method === "CREGIS_USDT_TRC20" ? "64 位十六进制，不带 0x" : "64 位十六进制，可带 0x";
    ctx.openActionConfirm({ briefKind: "funds", action: `退款结案 · ${intentNo}`, title: "退款结案", reasonMin: 10, reasonMax: 300,
      confirmLabel: "确认结案", confirmTone: "danger", reasonPlaceholder: "写清工单号和处理依据",
      effect: <><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag /></>,
      statedBrief: { impact: refundCloseoutImpact(current.kind, "不发起转账，也不动用户余额。"),
        check: method === "HDPAY_BANK" ? "核对付款单、用户和应付越南盾。" : "核对付款单、用户、退款交易号和日志序号。" },
      facts: <Facts>
        <Fact k="用户实付" lead tone="role-1" unit="USDT">{usdt(current.totalUsdt)}</Fact>
        <Fact k="付款单">{intentNo}</Fact>
        <Fact k="用户"><D1UserText row={current} /></Fact>
        <Fact k="付款方式">{methodText[method]}</Fact>
        {method === "HDPAY_BANK" ? <>
          <Fact k="应付越南盾" unit={current.amountVnd ? "₫" : undefined}>{current.amountVnd ? vnd(current.amountVnd) : "—"}</Fact>
          <Fact k="支付商单号">{current.providerReference || "—"}</Fact>
        </> : arrival && <Fact k="原到账"><span data-mono><LongValue value={arrival.txid} kind="hash" label="交易号" /></span> · 日志序号 {arrival.log_index} · {usdt(arrival.amount)} USDT</Fact>}
        <Fact k="现在状态">{shownStateText(current)}</Fact>
      </Facts>,
      detail: method === "HDPAY_BANK" ? "会向支付商重查这笔原付款单：退款状态是已退款，单号和越南盾金额都对上才结案。"
        : "会核对这笔链上退款：在原到账之后、已最终确认，从本单收款地址把收到的全额退回原付款地址。部分退款、多笔到账或从别的钱包退回的，要另行对账。",
      completionCopy: "结案后这笔付款不能再完成，也不能重新核对到账。",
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
  // D1-E: B240：退到 App 余额的结案会动钱，说明跟着改。
  const closeoutExplain = walletCloseout ? "「退款结案」把用户实付退到用户余额，结案后不能撤销。" : "「退款结案」只登记财务已完成的退款，不动钱，结案后不能撤销。";
  // 付款详情抽屉与列表统一使用 d-amount 两位小数格式，完整未舍入原值放 title / aria-label（look F4、TX-20）。
  const fixedUsdt = (value: number | string | null | undefined, withUnit = true) => {
    const res = formatFixedAmount(value, { decimals: 2, currency: "USDT" });
    if (res.empty) return "—";
    return <span title={res.full} aria-label={res.full}>{res.display}{withUnit ? " USDT" : ""}</span>;
  };
  const r = record;
  const reasonText = r && paymentReasonText(r.reason);
  const auditReachable = !scoped && reach("/platform/audit", "platform_a2_read") && !!intentNo;
  return <Drawer open={!!intentNo} onClose={onClose} title="付款详情" sub={intentNo ?? undefined} icon={ReceiptText} tone="role-other" busy={busy} nav={nav}
    footer={<Decision
      note={canReconcile ? [block, closeoutShown && allPayCloseoutBlock].filter(Boolean).join("。") : undefined}
      explain={auditReachable ? `${closeoutShown ? "「重新核对到账」" : ""}再查一次支付商或链上记录。不会重新收款、强制完成、退款，也不会转进用户余额。${closeoutShown ? closeoutExplain : ""}` : undefined}
      danger={closeoutShown ? <Button variant="danger-outline" disabledReason={closeoutBlock} onClick={closeout}>退款结案</Button> : undefined}
      others={<>
        {/* 只读刷新：只重读这笔，不发写请求；提交中不能点（D1-A02）。 */}
        <Button variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={loading} disabled={busy} onClick={() => void load(false)}>刷新</Button>
        {auditReachable && intentNo && <Link className="rd-link" href={`/platform/audit?domain=D&object=${encodeURIComponent(intentNo)}`}>到「操作记录与审批」查看处理过程</Link>}
      </>}
      primary={canReconcile ? <Button variant="primary" disabledReason={block} onClick={revalidate}>重新核对到账</Button> : undefined} />}>
    {error ? <BlockState state="error" title="付款详情加载失败" detail={error} onRetry={() => void load(false)} />
      : <JudgmentPoints loading={!r} rows={r ? [
        { label: "用户实付", icon: Coins, tone: "money", value: fixedUsdt(r.totalUsdt), reason: <>订单 {fixedUsdt(r.subtotalUsdt, false)} · 手续费 {fixedUsdt(r.channelFeeUsdt, false)} · 网络费 {fixedUsdt(r.networkConfirmFeeUsdt, false)}</> },
        { label: "用途 · 付款方式", value: `${kindText[r.kind] ?? "待确认"} · ${methodText[r.paymentMethod]}` },
        { label: "状态", state: shownStateTone(r) === "progress" ? undefined : shownStateTone(r), value: shownStateText(r), reason: refundClosed(r) ? (r.refundReceipt?.channel === "WALLET" ? "已退到用户余额，付款已结案。" : "退款已核对，付款已结案。") : r.reason && reasonText ? <D1Reason reason={r.reason} message={reasonText} /> : undefined },
        { label: "是否完成", state: r.refundStatus === "REFUNDED" || purchaseWasDelivered(r) && r.status === "DELIVERED" && r.receipt ? undefined : "warn", value: r.refundStatus === "REFUNDED" ? "否，已退款" : purchaseWasDelivered(r) ? "是" : r.receipt ? "业务已确认，待核对" : "否", reason: deliveryNote(r) },
        ...(canReconcile && r.refundCloseoutBlockedReason ? [{ label: "退款结案", state: "warn" as const, value: "不能退到余额", reason: walletBlockCause[r.refundCloseoutBlockedReason] }] : []),
        ...(pending ? [{ label: "结果未知", state: "warn" as const, value: "这笔付款有一次操作结果未知，请在页面上方的提醒里查看。" }] : []),
      ] : []} />}
    {r && <>
      <D1UserBlock row={r} href={userHref(r)} />
      <Fold inset title="金额明细" summary={r.paymentMethod === "HDPAY_BANK" ? (r.amountVnd ? `应付 ${vnd(r.amountVnd)} ₫` : "应付越南盾尚未提供") : r.paymentMethod === "CREGIS_USDT_TRC20" ? "外部链上费用由用户另付" : "矿工费由用户另付"}>
        <KeyValues rows={[
          { key: "business", label: "订单金额", value: r.businessAmountUsdt == null ? "—" : fixedUsdt(r.businessAmountUsdt) },
          { key: "subtotal", label: "收款金额", value: fixedUsdt(r.subtotalUsdt) },
          { key: "round", label: "取整差额", value: r.roundingAdjustmentUsdt == null ? "—" : fixedUsdt(r.roundingAdjustmentUsdt) },
          { key: "fee", label: "手续费", value: fixedUsdt(r.channelFeeUsdt) },
          { key: "network", label: "网络费", value: fixedUsdt(r.networkConfirmFeeUsdt) },
          { key: "cost", label: "通道实际成本", value: r.providerActualFeeUsdt == null ? "—" : fixedUsdt(r.providerActualFeeUsdt) },
          ...(r.paymentMethod === "HDPAY_BANK" ? [
            { key: "fx", label: "锁定汇率", value: r.fxRateVndPerUsdt ? `1 USDT = ${vnd(r.fxRateVndPerUsdt)} ₫` : "—" },
            { key: "vnd", label: "应付越南盾", value: r.amountVnd ? `${vnd(r.amountVnd)} ₫` : "—" },
          ] : r.paymentMethod === "CREGIS_USDT_TRC20" ? [{ key: "gas", label: "外部链上费用", value: "用户在钱包里另付的 TRX、能量和带宽不算在内。" }]
            : [{ key: "gas", label: "矿工费", value: `用户在自己钱包里另付的 ${r.paymentMethod === "CREGIS_USDT_ERC20" ? "ETH" : "BNB"} 矿工费不算在内。` }]),
        ]} />
      </Fold>
      {r.arrivals && <Fold inset title="链上到账" summary={`${r.arrivals.length} 笔`}>
        {r.arrivals.length === 0 ? <p className="rd-note">还没有链上到账记录。</p> : <RecordList label="链上到账" records={r.arrivals.map(row => ({
          id: `${row.txid}:${row.log_index}`, value: fixedUsdt(row.amount, false), unit: "USDT",
          status: row.status === "CONFIRMED" ? <StatusTag tone="ok">已核对</StatusTag> : row.status === "MANUAL_REVIEW" ? <StatusTag tone="warn">需人工处理</StatusTag> : <StatusTag tone="progress">待确认</StatusTag>,
          // 抽屉里成组的到账用记录列表（CP-46 之二、VS-109）：交易号和日志序号一行，区块号、区块哈希和确认数一行，两个哈希都能悬停、Tab 到复制看全值、复制全值。
          object: <span className="d1-arrival-ids"><span>交易号 <LongValue value={row.txid} kind="hash" label="交易号" tip /> · 日志序号 {row.log_index}</span><span>区块号 {row.block_number} · 区块哈希 <LongValue value={row.block_hash} kind="hash" label="区块哈希" tip /> · 确认数 {row.confirmations}</span></span>,
        }))} />}
      </Fold>}
      {r.refundReceipt && <Fold inset title="退款记录" summary={`${time(r.refundReceipt.closedAt)} 结案`}>
        <KeyValues rows={[
          { key: "amount", label: "退款金额", value: r.refundReceipt.channel === "HDPAY" ? `${vnd(r.refundReceipt.amount.split(".")[0])} ₫` : fixedUsdt(r.refundReceipt.amount) },
          ...(r.refundReceipt.channel === "HDPAY" ? [
            { key: "provider", label: "支付商单号", value: r.refundReceipt.providerOrderId, mono: true },
          ] : r.refundReceipt.channel === "WALLET" ? [
            // D1-E: B240：退到 App 余额没有链上凭证，写退款方式和钱包账单号（回包有才写）。
            { key: "method", label: "退款方式", value: "退到用户余额" },
            ...(r.refundReceipt.billNo ? [{ key: "bill", label: "账单号", value: r.refundReceipt.billNo, mono: true }] : []),
          ] : [
            { key: "txid", label: "退款交易号", value: <LongValue value={r.refundReceipt.txid} kind="hash" label="退款交易号" />, mono: true, sub: `日志序号 ${r.refundReceipt.logIndex} · 区块号 ${r.refundReceipt.blockNumber}` },
            { key: "block", label: "区块哈希", value: <LongValue value={r.refundReceipt.blockHash} kind="hash" label="区块哈希" />, mono: true },
            { key: "from", label: "退款转出地址", value: <LongValue value={r.refundReceipt.fromAddress} kind="address" label="退款转出地址" />, mono: true },
            { key: "to", label: "退回地址", value: <LongValue value={r.refundReceipt.toAddress} kind="address" label="退回地址" />, mono: true },
            { key: "arrival", label: "对应原到账", value: <LongValue value={r.refundReceipt.arrivalTxid} kind="hash" label="原到账交易号" />, mono: true, sub: `日志序号 ${r.refundReceipt.arrivalLogIndex}` },
          ]),
          { key: "closed", label: `结案时间（${zoneLabel()}）`, value: time(r.refundReceipt.closedAt) },
          { key: "admin", label: r.refundReceipt.adminIdentity ? "结案管理员" : "结案管理员编号", value: <AdminIdentityInline identity={r.refundReceipt.adminIdentity} fallback={r.refundReceipt.adminId} />, mono: !r.refundReceipt.adminIdentity, sub: r.refundReceipt.adminIdentity ? `编号 ${r.refundReceipt.adminId}` : undefined },
          { key: "reason", label: "结案理由", value: r.refundReceipt.reason },
        ]} />
      </Fold>}
      <Fold inset title="单号和版本" summary={r.providerReference ? "含支付商单号" : "支付商单号尚未提供"}>
        <KeyValues rows={[
          { key: "version", label: "付款单版本", value: r.version ?? "—" },
          { key: "fee", label: "锁定费用版本", value: r.feePolicyVersion ?? "—" },
          ...(r.paymentMethod === "HDPAY_BANK" ? [{ key: "bankProvider", label: "支付商", value: r.bankProvider === "ALLPAY" ? "AllPay" : "HDPay" }] : []),
          { key: "provider", label: "支付商单号", value: r.providerReference || "—", mono: !!r.providerReference },
          { key: "created", label: `创建时间（${zoneLabel()}）`, value: time(r.createdAt) },
          { key: "updated", label: `更新时间（${zoneLabel()}）`, value: time(r.updatedAt) },
        ]} />
      </Fold>
    </>}
  </Drawer>;
}

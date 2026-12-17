"use client";

import { permName } from "@/lib/admin/rbac-labels";
import "./d8-channels.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDownToLine, ArrowUpFromLine, CircleHelp, PowerOff, Coins, CreditCard, Grid2x2, Landmark, Link2, Power, RefreshCw, ShieldAlert, ShoppingCart } from "lucide-react";
import {
  AdminIdentityCell, AdminIdentityInline, BlockState, Button, Change, ConfigList, DiffList, ConfigRow, Explain, Fact, Facts, Fold, MoreMenu, Notice, PageHeader, PageTabs, Panel, SectionNav, StatusTag,
  Table, Td, Th, useSectionNav, useTabIds, type SectionNavItem, type StateTone,
} from "@/app/components/rd";
import {
  BANK_ORDER_OPERATOR_PATH, BANK_WITHDRAW_OPERATOR_PATH, D1_PENDING_OBJECT_TEXT,
  D5_NETWORK_CONFIRM_FEE_DEFAULT, DOutcomeUnknownError, DRequestError, d1PendingObjectReason, fetchD1TopupOverview, financeAdminRequest, listD1PendingCommands, listD1PendingCregisSwitchCommands,
  listPendingBankOperatorCommands, loadD1VietQrOverview, loadD6FxQuote, releaseD1PendingCommand, retryBankOperatorCommand, retryD1PendingCommand,
  retryD1PendingCregisSwitchCommand, retryD1PendingTopupCommand, updateBankOperatorSwitch, updateD1TopupChannelEnabled, updateD1TopupChannelMax, updateD1VietQrConfig, type D5Params as D5ParamData,
} from "@/lib/admin/d-client";
import { derivePayoutVndRates, vndText, type PayoutVndConfig } from "@/lib/admin/payout-vnd-contract";
import { ConfirmReadConflict, PendingConfirmRejected } from "@/lib/admin/h-conflict-review";
import { type DepositPolicy } from "@/lib/admin/cregis-deposit-policy";
import { PAYOUT_VND_HELP } from "@/lib/admin/config-help/d7-payout-vnd";
import { D5_NETWORK_BLOCK_REASON, D5_NETWORK_BLOCK_UNKNOWN, D5_PARAM_HELP } from "@/lib/admin/config-help/d5-withdrawal";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { businessClock, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { adminAuthLifecycleEpoch, AdminAuthEpochChangedError } from "@/lib/admin/auth-lifecycle";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { fetchA2Overview, isA2OutcomeUncertainError } from "@/lib/admin/a2-client";
import { AUDIT_ACTION_NAMES } from "@/lib/admin/audit-action-names";
import { useReach } from "@/lib/nav/use-reach";
import { requestPageDeparture, requestPageRefresh } from "@/lib/nav/leave-navigation";
import { canRetryPurchasePayment, fetchPurchasePaymentPolicy, pendingPurchasePayments, PurchasePaymentApiError, releasePurchasePayment, retryPurchasePayment, updatePurchasePaymentPolicy } from "@/lib/admin/purchase-payment-client";
import { purchaseMoney, purchasePaymentDecimal, validPurchaseChannel, type PurchasePaymentChannel, type PurchasePaymentMethod, type PurchasePaymentPolicy } from "@/lib/admin/purchase-payment-contract";
import { FundRecoveryPanel, type FundRecoveryRow } from "../fund-command-check";
import { PendingNotices, usdt, withD1Recovery, writeParams, type D1ConcludedRow, type D1PendingItem } from "./d1-shared";
import { CregisDepositPolicy, type CregisDepositControls } from "./cregis-deposit-policy";
import type { AdminIdentity } from "@/lib/admin/admin-identity";
import { availabilityText, exceptionMakerRecord, parseExceptions, type CregisExceptions, type CregisGateSources, type ExceptionRow } from "@/lib/admin/cregis-exceptions";
import { autoForwardStatus } from "@/lib/admin/cregis-auto-forward";
import { cregisTrc20ReplayBlock, purchasePaymentChangesTrc20, trc20ReplayReason, TRC20_CLOSED } from "@/lib/admin/trc20-closed";
import { readFinanceChannelOverview, type ChannelField, type FinanceChannelCell } from "@/lib/admin/finance-channel-overview";
import { bankWithdrawalEnableRelease, canProposeBankWithdrawalEnable, pendingBankWithdrawalEnable, queryBankWithdrawalEnable, releaseBankWithdrawalEnable, submitBankWithdrawalEnable } from "@/lib/admin/withdrawal-config-approval";
import { APPROVAL_REPLAY_RELEASE, APPROVAL_REPLAY_RELEASE_NO_AUDIT, canReadOwnRecoveryProposal } from "@/lib/admin/abe-recovery-access";
import { useAdvisorScope } from "../advisor-scope";
import { D5Params, type D5ChannelControls } from "./d5-params";
import { D7PayoutVnd, type D7ChannelControls } from "./d7-payout-vnd";
import type { ActionConfirmReq, DCtx } from "./types";

type Tab = "overview" | "bank" | "usdt";
type GroupId = "bank-topup" | "bank-withdraw" | "bank-order" | "usdt-switches" | "usdt-deposit" | "usdt-withdraw" | "usdt-order";
type Src<T> = { state: "loading" } | { state: "noperm" } | { state: "failed"; error: string } | { state: "ready"; data: T };
type Net = "BEP20" | "ERC20" | "TRC20";
type Sw = "on" | "off";
type FeeField = "channelFeeRatePct" | "channelFeeFixed" | "minTopupPrincipal" | "networkConfirmFeeUsdt";

const feeFields = (bank: boolean): readonly FeeField[] => [
  "channelFeeRatePct", "channelFeeFixed", bank ? "minTopupPrincipal" : "networkConfirmFeeUsdt",
];

function sameFee(field: FeeField, left: string | null, right: string | null) {
  return left === right || (
    field !== "minTopupPrincipal" && purchasePaymentDecimal(left) && purchasePaymentDecimal(right) && purchaseMoney(left) === purchaseMoney(right)
  );
}
/** 开关显示值：紧急停用、风控暂停时和开关原值分开读（方案 2.1、412）。 */
type Shown = Sw | "killed" | "onPaused" | "riskOff" | "na" | "failed" | "loading";

interface PendingReview { id: string; obj: string; from: string; to: string; by: string; byIdentity?: AdminIdentity | null; mine: boolean; at: string; reason: string; stale: boolean; trc20Enable: boolean }
interface LogRow { id: string; at: string; what: string; why: string; who: string; whoIdentity?: AdminIdentity | null; tone: StateTone; status: string }

const switchValue = (value: boolean | number | undefined): Sw | "na" =>
  value === true || value === 1 ? "on" : value === false || value === 0 ? "off" : "na";

function bankSwitch(cell?: FinanceChannelCell) {
  const source = cell?.operatorSwitch;
  return source?.state === "KNOWN" && source.version !== undefined && source.version >= 1
    ? { enabled: source.value, version: source.version } : null;
}

function switchCase(row: ExceptionRow, report: CregisExceptions, owner?: number): PendingReview | null {
  if (row.status !== "MAKER_DONE" || !/^[1-9]\d*$/.test(String(row.id)) || !/^[1-9]\d*$/.test(String(row.makerId))) return null;
  const network = report.networkSwitches?.find(item => item.network === row.network);
  if (row.network && !network) return null;
  const from = switchValue((network ? row.beforeDepositEnabled : row.beforePayoutEnabled) as number | boolean | undefined);
  const to = switchValue((network ? row.creditEnabled : row.payoutEnabled) as number | boolean | undefined);
  if (to === "na") return null;
  const stale = row.expectedVersion !== report.provisionGate.version || !!network && network.version !== row.expectedNetworkVersion;
  return { id: String(row.id), obj: network ? network.network + " 充值" : "全局链上出款总闸",
    from: from === "on" ? "开" : from === "off" ? "关" : !network && !stale && report.provisionGate.payoutEnabled !== undefined
      ? (report.provisionGate.payoutEnabled ? "开" : "关") : "—", to: to === "on" ? "开" : "关",
    by: row.makerName ?? String(row.makerId), byIdentity: row.makerIdentity, mine: String(row.makerId) === String(owner),
    at: formatBusinessTimeCompact(typeof row.createdAt === "string" ? row.createdAt : undefined, "—"),
    reason: typeof row.reason === "string" ? row.reason : "—", stale, trc20Enable: network?.network === "TRC20" && to === "on" };
}

const LOG_GROUPS = {
  D1_TOPUP_CHANNEL_STATUS_CHANGED: "bank",
  D1_TOPUP_CHANNEL_MAX_CHANGED: "bank",
  VIETQR_CONFIG_UPDATED: "bank",
  D7_CHANNEL_OPERATOR_UPDATED: "bank",
  D7_PAYOUT_VND_CONFIG_UPDATED: "bank",
  PURCHASE_BANK_CHANNEL_OPERATOR_UPDATED: "bank",
  PURCHASE_PAYMENT_POLICY_UPDATE: "fees",
  CREGIS_NETWORK_SWITCH_PROPOSED: "usdt",
  CREGIS_PAYOUT_SWITCH_PROPOSED: "usdt",
  CREGIS_SWITCH_APPROVE: "usdt",
  CREGIS_SWITCH_REJECT: "usdt",
  CREGIS_SWITCH_REJECTED: "usdt",
  CREGIS_SWITCH_SHARED_RECOVERY: "usdt",
  CREGIS_SWITCH_EMERGENCY_OFF: "usdt",
  CREGIS_DEPOSIT_POLICY_UPDATE: "usdt",
  D5_WITHDRAWAL_PARAM_CHANGED: "usdt",
} as const;
const APPROVAL_LOG_GROUPS = {
  d7_payout_vnd_channel_enable: "bank", d7_payout_vnd_config: "bank",
  d_cregis_deposit_policy: "usdt",
} as const;
const APPROVAL_LOG_ACTIONS = new Set(["A2_OPERATION_PROPOSED", "A2_OPERATION_APPROVED", "A2_OPERATION_REJECTED", "A2_OPERATION_WITHDRAWN", "A2_OPERATION_EXECUTED"]);

const NETS: readonly Net[] = ["BEP20", "ERC20", "TRC20"];
const TABS: readonly Tab[] = ["overview", "bank", "usdt"];
const TAB_NAME: Record<Tab, string> = { overview: "总览", bank: "银行卡", usdt: "USDT" };
const GROUPS: readonly { id: GroupId; label: string; tab: Exclude<Tab, "overview"> }[] = [
  { id: "bank-topup", label: "银行卡 · 充值", tab: "bank" },
  { id: "bank-withdraw", label: "银行卡 · 提现", tab: "bank" },
  { id: "bank-order", label: "银行卡 · 订单付款", tab: "bank" },
  { id: "usdt-switches", label: "USDT · 收款与出款开关", tab: "usdt" },
  { id: "usdt-deposit", label: "USDT · 充值规则", tab: "usdt" },
  { id: "usdt-withdraw", label: "USDT · 提现", tab: "usdt" },
  { id: "usdt-order", label: "USDT · 订单付款", tab: "usdt" },
];
const tabOfSection = (id: string | null): Tab | null => !id ? null : GROUPS.find((group) => group.id === id)?.tab ?? (id === "usdt-kill" ? "usdt" : null);
const sectionHref = (id: string) => "?tab=" + (tabOfSection(id) ?? "overview") + "&section=" + id;

const NA = "未提供";
const NA_TIP = "系统暂未提供这一格的结论，不代表关闭。";
const NA_SWITCH = "系统暂未提供这个开关，不代表关闭。";
const FOLLOW_TIP = "跟随 USDT 充值";
/** 通道总览「订单付款」列头的说明：只在读到普通订单、三类购买都走充值时显示（TX-09），USDT 各行的格子只写能不能用（TX-40）。 */
const FOLLOW_ORDER_TIP = "USDT 各行：普通订单、三类购买都先充值再用余额付，能不能用跟着这条网络的 USDT 充值。";
const num = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 6 });
const pct = (value: number) => num(value) + "%";
/** 后端给的费率是十进制字符串（如 "0.00"）：去掉末尾的 0，不舍入（TX-20）。 */
const ratePct = (value: string) => (value.includes(".") ? value.replace(/\.?0+$/, "") : value) + "%";
const amount = (value: number | string) => usdt(value) + " USDT";
const netKey = (net: Net) => net.toLowerCase() as "bep20" | "erc20" | "trc20";
const CHANNEL_REASON: Record<string, string> = {
  BANK_ROUTING_IDENTITY_UNVERIFIED: "打款服务未就绪", GLOBAL_SWITCH_OFF: "全局开关已关闭",
  NOT_CONFIGURED: "接入配置未就绪", RISK_HOLD: "风险暂停，请核对异常与告警",
};
const PAY_METHOD: Record<Net, PurchasePaymentMethod> = { BEP20: "CREGIS_USDT_BSC", ERC20: "CREGIS_USDT_ERC20", TRC20: "CREGIS_USDT_TRC20" };
const BANK_PROPOSAL_END = { approved: "批准", rejected: "驳回", withdrawn: "撤回", expired: "过期" } as const;
const bankProposalEnd = (key: string, id: string, status: keyof typeof BANK_PROPOSAL_END): D1ConcludedRow => ({
  key, label: "开启银行卡提现", text: `开启申请 ${id} 已${BANK_PROPOSAL_END[status]}。`,
});

function isRejectedVersion(error: unknown, codes: readonly string[]) {
  if (error instanceof DRequestError) return error.status === 409 && codes.includes(error.reasonCode ?? String(error.code));
  return error instanceof Error && "status" in error && error.status === 409
    && "backendMessage" in error && typeof error.backendMessage === "string" && codes.includes(error.backendMessage);
}

function useSource<T>(allowed: boolean, read: () => Promise<T>, tick: number): [Src<T>, () => void] {
  const [src, setSrc] = useState<Src<T>>({ state: allowed ? "loading" : "noperm" });
  const [own, setOwn] = useState(0);
  useEffect(() => {
    if (!allowed) { setSrc({ state: "noperm" }); return; }
    let live = true;
    setSrc({ state: "loading" });
    read().then((data) => { if (live) setSrc({ state: "ready", data }); }, (error: unknown) => { if (live) setSrc({ state: "failed", error: displayAdminReadError(error) }); });
    return () => { live = false; };
    // read 每次渲染都是新函数；按权限、整页刷新和本块重试重读。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, tick, own]);
  return [src, useCallback(() => setOwn((value) => value + 1), [])];
}

function ShownTag({ value }: { value: Shown }) {
  switch (value) {
    case "on": return <StatusTag tone="ok">开</StatusTag>;
    case "off": return <StatusTag tone="neutral" icon={PowerOff}>关</StatusTag>;
    case "killed": return <StatusTag tone="danger">关 · 已紧急停用</StatusTag>;
    case "onPaused": return <StatusTag tone="warn">开 · 全局暂停</StatusTag>;
    case "riskOff": return <StatusTag tone="danger">关 · 风控暂停</StatusTag>;
    case "failed": return <StatusTag tone="danger">读取失败</StatusTag>;
    case "loading": return <span className="d8-weak">正在加载…</span>;
    default: return <StatusTag tone="neutral" icon={CircleHelp}>{NA}</StatusTag>;
  }
}

/** 紧停条里只写开或关（停用的原因写在条上）。 */
function KillItemTag({ value }: { value: Shown }) {
  if (value === "killed" || value === "riskOff") return <StatusTag tone="danger">关</StatusTag>;
  if (value === "onPaused") return <StatusTag tone="warn">开</StatusTag>;
  return <ShownTag value={value} />;
}

function SourceValue<T>({ src, children }: { src: Src<T>; children: (data: T) => ReactNode }) {
  if (src.state === "ready") return <>{children(src.data)}</>;
  if (src.state === "loading") return <span className="d8-weak">正在加载…</span>;
  if (src.state === "failed") return <StatusTag tone="danger">加载失败</StatusTag>;
  return <span className="d8-weak">· 无权限</span>;
}

function RowAction({ label, variant = "secondary", size = "sm", disabledReason, onClick }: { label: string; variant?: "primary" | "secondary" | "danger-outline"; size?: "sm" | "md"; disabledReason?: string; onClick?: () => void }) {
  return <Button size={size} variant={variant} disabledReason={disabledReason} onClick={onClick}>{label}</Button>;
}

interface Cell { tone: StateTone; label: string; sub?: string; group: string; tip?: string; noperm?: boolean; flip?: boolean }

function OverviewCell({ cell, onJump }: { cell: Cell; onJump: (id: string) => void }) {
  if (cell.noperm) return <span className="d8-weak">· 无权限</span>;
  const tag = <StatusTag tone={cell.tone} icon={cell.label === NA ? CircleHelp : undefined}>{cell.label}</StatusTag>;
  const second = cell.flip ? tag : cell.sub;
  return (
    <span className="d8-cell">
      <Link className="d8-cell-link" href={sectionHref(cell.group)} scroll={false} onClick={() => onJump(cell.group)}>
        <span className="d8-cell-main">{cell.flip ? cell.sub : tag}</span>
        {second && <span className="d8-cell-sub">{second}</span>}
      </Link>
      {cell.tip && <Explain label="这一格的说明" content={cell.tip} side="bottom" align="start" />}
    </span>
  );
}

export function D8Channels({ ctx }: { ctx: DCtx }) {
  const session = useAdminAuth((state) => state.session);
  const { d1d2ReadOnly } = useAdvisorScope();
  const [tick, setTick] = useState(0);
  const refresh = () => setTick((value) => value + 1);
  const render = (d5?: D5ChannelControls, d7?: D7ChannelControls) => {
    const content = (deposit?: CregisDepositControls) => <D8Content ctx={ctx} tick={tick} refreshSources={refresh}
      d5Controls={d5} d7Controls={d7} depositControls={deposit} />;
    return !d1d2ReadOnly && session?.authorities.includes("finance_d1_read")
      ? <CregisDepositPolicy canManage={session.authorities.includes("finance_d1_channel_manage")} openActionConfirm={ctx.openActionConfirm}
          refreshTick={tick} channelView={content} />
      : content();
  };
  const withD7 = (d5?: D5ChannelControls) => session?.authorities.includes("finance_d7_read")
    ? <D7PayoutVnd ctx={ctx} refreshTick={tick} channelView={(d7) => render(d5, d7)} />
    : render(d5);
  return session?.authorities.includes("finance_d5_read")
    ? <D5Params ctx={ctx} refreshTick={tick} channelView={withD7} />
    : withD7();
}

function D8Content({ ctx, tick, refreshSources, d5Controls, d7Controls, depositControls }: {
  ctx: DCtx;
  tick: number;
  refreshSources: () => void;
  d5Controls?: D5ChannelControls;
  d7Controls?: D7ChannelControls;
  depositControls?: CregisDepositControls;
}) {
  const session = useAdminAuth((state) => state.session);
  const authorities = useMemo(() => session?.authorities ?? [], [session]);
  const can = useCallback((authority: string) => authorities.includes(authority), [authorities]);
  const reach = useReach();
  const { d1d2ReadOnly } = useAdvisorScope();
  const d1 = can("finance_d1_read") && !d1d2ReadOnly, d5 = can("finance_d5_read"), d7 = can("finance_d7_read");
  const [readAt, setReadAt] = useState(() => businessClock(Date.now()));

  const d7Src: Src<PayoutVndConfig> = d7Controls?.loading ? { state: "loading" } : d7Controls?.data ? { state: "ready", data: d7Controls.data }
    : d7Controls ? { state: "failed", error: d7Controls.error ?? "读取失败" } : { state: "noperm" };
  const d5Src: Src<D5ParamData> = d5Controls?.data ? { state: "ready", data: d5Controls.data }
    : d5Controls?.loading ? { state: "loading" } : d5Controls ? { state: "failed", error: d5Controls.error } : { state: "noperm" };
  const [topupSrc] = useSource(d1, fetchD1TopupOverview, tick);
  const [buyQuoteSrc] = useSource(d1 && can("finance_d6_read"), loadD6FxQuote, tick);
  const [vietQrSrc] = useSource(d1, () => loadD1VietQrOverview("inflight"), tick);
  const policySrc: Src<DepositPolicy> = !d1 || !depositControls ? { state: "noperm" } : depositControls.policy
    ? { state: "ready", data: depositControls.policy } : depositControls.loading
      ? { state: "loading" } : { state: "failed", error: depositControls.error };
  const [purchaseSrc, retryPurchase] = useSource<PurchasePaymentPolicy>(d1, fetchPurchasePaymentPolicy, tick);
  const [overviewSrc, retryOverview] = useSource(d1 || d5 || d7, readFinanceChannelOverview, tick);
  const [cregisSrc, retryCregis] = useSource(d1, async () => parseExceptions(await financeAdminRequest<unknown>("/cregis/exceptions")), tick);
  const [trc20ForwardSrc] = useSource(d1 && can("finance_d1_channel_manage"), async () =>
    autoForwardStatus(await financeAdminRequest<unknown>("/cregis/auto-forward/status?network=TRC20"), "TRC20"), tick);
  const overview = overviewSrc.state === "ready" ? overviewSrc.data : null;
  const cregis = cregisSrc.state === "ready" ? cregisSrc.data : null;
  const gate = cregis?.provisionGate;
  const networks = cregis?.networkSwitches;
  const gateVersion = gate?.version;
  const overviewGate = overview?.cregisProvisionGate;
  const depositSwitch = (net: Net) => overview?.rows[net]?.deposit.operatorSwitch;
  const switchVersionsChanged = (overviewGate?.state === "KNOWN" && overviewGate.version !== undefined
    && gateVersion !== undefined && overviewGate.version !== gateVersion) || networks?.some(row => {
    const field = depositSwitch(row.network);
    return field?.state === "KNOWN" && field.version !== undefined && field.version !== row.version;
  });
  const cregisVersionBlock = switchVersionsChanged ? "数据刚变过，请刷新后再操作" : undefined;
  const cregisReadBlock = cregisVersionBlock ?? (overviewSrc.state === "loading" ? "正在加载…" : undefined);
  const deployment = overview?.deployment;
  const bankWithdraw = bankSwitch(overview?.rows.BANK?.withdrawal);
  const bankOrder = bankSwitch(overview?.rows.BANK?.orderPayment);
  const recovery = d7Controls?.recoveryRows ?? [];
  const [logsSrc, retryLogs] = useSource(reach("/platform/audit", "platform_a2_read"), async () => {
    const data = await fetchA2Overview({ domain: "D" });
    return data.recentLogs;
  }, tick);
  const logs: Record<"bank" | "usdt", LogRow[]> | null = logsSrc.state === "ready" ? { bank: [], usdt: [] } : null;
  if (logs && logsSrc.state === "ready") {
    for (const row of logsSrc.data) {
      const group = LOG_GROUPS[row.action as keyof typeof LOG_GROUPS]
        ?? (APPROVAL_LOG_ACTIONS.has(row.action) ? APPROVAL_LOG_GROUPS[row.operationCode as keyof typeof APPROVAL_LOG_GROUPS] : undefined);
      if (!group) continue;
      if (row.action === "D5_WITHDRAWAL_PARAM_CHANGED" && !["networkEnabled", "networkConfirmFeeUsd", "withdrawal.nex_fee_offset_rate", "withdrawal.min_usdt"].includes(row.resourceId ?? "")) continue;
      const fromD7 = row.action.startsWith("D7_") || row.operationCode?.startsWith("d7_");
      if (fromD7 ? !d7 : row.action === "D5_WITHDRAWAL_PARAM_CHANGED" ? !d5 : !d1) continue;
      const approval = ["A2_OPERATION_PROPOSED", "CREGIS_NETWORK_SWITCH_PROPOSED", "CREGIS_PAYOUT_SWITCH_PROPOSED"].includes(row.action);
      const failure = row.result !== "SUCCESS";
      const status = failure ? "失败" : approval ? "已提交"
        : row.action === "A2_OPERATION_REJECTED" || row.action === "CREGIS_SWITCH_REJECT" ? "已驳回"
          : row.action === "A2_OPERATION_WITHDRAWN" ? "已撤回"
            : row.action === "A2_OPERATION_APPROVED" || row.action === "CREGIS_SWITCH_APPROVE" ? "已批准" : "已生效";
      const entry: LogRow = { id: row.id, at: row.ts, what: row.approvalAction || row.actionLabel || AUDIT_ACTION_NAMES[row.action] || row.obj,
        why: row.reason, who: row.actor, whoIdentity: row.actorIdentity, tone: failure ? "danger" : approval ? "progress" : "neutral", status };
      if (group === "fees") { logs.bank.push(entry); logs.usdt.push(entry); }
      else logs[group].push(entry);
    }
  }

  // 页签跟着地址栏走：总览格和提示里的链接只改 ?tab= 和 ?section=（PG-31、PG-33）。
  const search = useSearchParams();
  const tabs = TABS.filter((value) => value === "overview" ? (d1 || d5 || d7) : value === "bank" ? (d1 || d7) : (d1 || d5));
  const askedTab = search.get("tab");
  const routeRow = search.get("row");
  const asked = tabOfSection(search.get("section")) ?? ((TABS as readonly string[]).includes(askedTab ?? "") ? askedTab as Tab : "overview");
  const current: Tab = tabs.includes(asked) ? asked : tabs[0] ?? "overview";
  const select = (next: Tab) => {
    if (next !== current) requestPageDeparture(() => writeParams({ tab: next, section: null }), "leave");
  };
  // 页内链接（总览格、提示、「去调整 →」、紧停条）改了 ?section= 之后滚到那一块；SectionNav 只在打开时按地址定位一次。
  const [jump, setJump] = useState<string | null>(() => search.get("section"));
  const rowLocated = useRef<string | null>(null);
  useEffect(() => {
    if (!routeRow) { rowLocated.current = null; return; }
    if (rowLocated.current === routeRow) return;
    const target = document.getElementById("d8-row-" + routeRow);
    if (!target) return;
    target.scrollIntoView({ block: "start" });
    rowLocated.current = routeRow;
    setJump(null);
  }, [routeRow, current, d5Src.state, d7Src.state, policySrc.state, purchaseSrc.state, cregisSrc.state]);
  useEffect(() => {
    if (!jump || routeRow && rowLocated.current === routeRow) return;
    const target = document.getElementById("section-" + jump);
    if (!target) return;
    target.scrollIntoView({ block: "start" });
    setJump(null);
  }, [jump, current, routeRow]);
  const jumpLink = (id: string, label: string) => <Link className="rd-link" href={sectionHref(id)} scroll={false} onClick={() => setJump(id)}>{label}</Link>;
  const tabIds = useTabIds();
  const refresh = () => { refreshSources(); setReadAt(businessClock(Date.now())); };

  // ---------- 搬来的写入口：框照 D1 原框（d1-recon.tsx toggleChannel、editPerTxLimit），请求用同一个 d-client 函数、同一组参数 ----------
  const operator = session?.operator || session?.username || "";
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const feeFormSequence = useRef(0);
  const busyReason = busy ? "正在提交" : undefined;
  const owner = session?.adminId;
  const bankOpening = d7 && owner ? pendingBankWithdrawalEnable(owner) : undefined;
  const [bankConclusion, setBankConclusion] = useState<D1ConcludedRow>();
  const [bankProposal, setBankProposal] = useState<{ key: string; id: string }>();
  const proposalKey = bankOpening?.withdrawalSubmissionConfirmed ? bankOpening.commandKey : undefined;
  useEffect(() => {
    if (!owner || !proposalKey || !canReadOwnRecoveryProposal(authorities)) return;
    let active = true;
    void queryBankWithdrawalEnable(owner, proposalKey).then(ticket => {
      if (!active || !ticket) return;
      if (ticket.status === "pending") setBankProposal({ key: proposalKey, id: ticket.id });
      else setBankConclusion(bankProposalEnd(proposalKey, ticket.id, ticket.status));
    }, () => {});
    return () => { active = false; };
  }, [owner, proposalKey, tick, authorities]);
  const pendingBank = listPendingBankOperatorCommands();
  const cregisPending = d1 ? listD1PendingCregisSwitchCommands() : [];
  const settingsPending = d1 ? listD1PendingCommands().filter(row => row.path === "/vietqr/config" || /^\/topup\/channels\/(?:vietqr|hdpay)\/(?:enabled|max-amount)$/.test(row.path)) : [];
  const purchasePending = d1 && owner ? pendingPurchasePayments(owner).filter(row => row.scope === "policy") : [];
  const pendingHint = "结论以查询原操作为准，现在的值只能参考。按原操作重试不会重复执行。";
  const auditHref = "/platform/audit?domain=D";
  const retained = (row: { commandKey: string; createdAt: number; expiresAt: number }, label: string, permitted: boolean): D1PendingItem => ({
    key: row.commandKey, createdAt: row.createdAt, label, hint: pendingHint, auditHref, after: refresh,
    expired: Date.now() >= row.expiresAt, blocked: Date.now() >= row.expiresAt ? "已超过 24 小时，不能再按原操作重试，先查询原操作" : permitted ? undefined : "这个账号没有这项权限",
    release: () => releaseD1PendingCommand(row.commandKey),
  });
  const topupItems = settingsPending.map(row => ({
    ...retained(row, row.path === "/vietqr/config" || row.path.endsWith("/max-amount") ? "调整银行卡充值单笔上限" : "修改银行卡充值开关",
      can(row.path === "/vietqr/config" ? "finance_d1_bank_config_manage" : "finance_d1_channel_manage")),
    record: row.commandOrigin ? row : undefined,
    retry: (missing?: string) => row.path === "/vietqr/config" ? retryD1PendingCommand(row.commandKey, missing) : retryD1PendingTopupCommand(row.commandKey, missing),
    verify: async () => {
      if (row.path === "/vietqr/config") return `读到：单笔上限现在是 ${amount((await loadD1VietQrOverview("inflight")).config.perTxLimitUsd)}。记录继续保留。`;
      const channel = (await fetchD1TopupOverview()).channels.find(channel => channel.code === row.path.split("/")[3]);
      return channel ? `读到：银行卡充值开关现在是「${channel.enabled ? "开" : "关"}」。记录继续保留。` : "暂时读不到银行卡充值开关。记录继续保留。";
    },
  }));
  const feeRecovery = (row: ReturnType<typeof pendingPurchasePayments>[number]): D1PendingItem => {
    const canRetry = canRetryPurchasePayment(row);
    const restricted = purchasePaymentChangesTrc20(row.body);
    return {
      ...retained(row, "修改付款手续费", can("finance_d1_fx_manage")),
      onlyCheck: restricted ? `原请求改了 USDT（TRC20）的付款手续费，TRC20 ${TRC20_CLOSED}，不能按原操作重试` : undefined,
      hint: restricted ? null : pendingHint,
      expired: !canRetry, blocked: !canRetry ? "已超过 10 分钟，不能再重试，先查询原操作" : can("finance_d1_fx_manage") ? undefined : "这个账号没有这项权限",
      record: row.commandOrigin ? row : undefined,
      retry: restricted ? undefined : (missing?: string) => retryPurchasePayment(row, missing),
      release: () => releasePurchasePayment(row),
      verify: async () => `读到：手续费现在是第 ${(await fetchPurchasePaymentPolicy()).version} 版。记录继续保留。`,
    };
  };
  const feeItems = purchasePending.map(feeRecovery);
  const operatorItems = pendingBank.flatMap(row => {
    const withdrawal = row.path === BANK_WITHDRAW_OPERATOR_PATH;
    if (withdrawal ? !d7 : !d1) return [];
    return [{
      ...retained(row, withdrawal ? "关闭银行卡提现" : "修改订单银行卡付款开关",
        can(withdrawal ? "finance_d7_channel_toggle" : "finance_d1_channel_manage")),
      record: row,
      retry: (missing?: string) => retryBankOperatorCommand(row.commandKey, missing),
    }];
  });
  const verifyCregisSwitches = async () => {
    const report = parseExceptions(await financeAdminRequest<unknown>("/cregis/exceptions"));
    const payout = switchValue(report.provisionGate.payoutEnabled);
    const pending = report.switchCases?.filter(item => item.status === "MAKER_DONE").length;
    return `全局链上出款总闸：${payout === "na" ? "读不到" : payout === "on" ? "开" : "关"}。待复核申请：${pending === undefined ? "读不到" : `${pending} 个`}。记录继续保留。`;
  };
  const cregisRecovery = (row: ReturnType<typeof listD1PendingCregisSwitchCommands>[number]): D1PendingItem => {
    const restriction = cregisTrc20ReplayBlock(row, cregis?.switchCases);
    const item = retained(row, row.path.endsWith("emergency-off") ? "紧急停用 USDT" : row.path.endsWith("/decision") ? "复核开关申请" : "提交开关申请",
      can("finance_d1_channel_manage"));
    return {
      ...item,
      onlyCheck: restriction ? trc20ReplayReason(row, restriction) : undefined,
      hint: restriction ? null : "现在的值只能参考。按原操作重试不会重复执行。",
      blocked: cregisReadBlock ?? item.blocked,
      retry: restriction ? undefined : () => retryD1PendingCregisSwitchCommand(row.commandKey),
      verify: verifyCregisSwitches,
    };
  };
  const cregisItems = cregisPending.map(cregisRecovery);
  const readBankProposal = (adminId: number, key: string) => async () => {
    const ticket = await queryBankWithdrawalEnable(adminId, key);
    if (!ticket) return { line: "暂未查到原提案。记录继续保留。" };
    if (ticket.status === "pending") {
      setBankProposal({ key, id: ticket.id });
      return { line: `已提交，等待审批后执行 · 审批单 ${ticket.id}` };
    }
    const conclusion = bankProposalEnd(key, ticket.id, ticket.status);
    setBankConclusion(conclusion);
    return { line: conclusion.text };
  };
  const bankProposalItems: D1PendingItem[] = [];
  if (bankOpening && owner && session && !bankOpening.withdrawalSubmissionConfirmed) {
    const writer = canProposeBankWithdrawalEnable(authorities);
    const query = canReadOwnRecoveryProposal(authorities);
    const expiry = Date.now() >= bankOpening.expiresAt;
    const release = bankWithdrawalEnableRelease(owner, bankOpening.commandKey);
    const releaseExplanation = release === "expired"
      ? "审批单没有建成，这次放宽不会生效，也不能再重试。「核实后解除」只清本标签页这条记录，解除后才能再改这组参数。"
      : release === "rejected" ? reach("/platform/audit", "platform_a2_read") ? APPROVAL_REPLAY_RELEASE : APPROVAL_REPLAY_RELEASE_NO_AUDIT : undefined;
    bankProposalItems.push({
      ...retained(bankOpening, "开启银行卡提现", writer),
      hint: releaseExplanation ?? "先查询原提案。",
      blocked: !writer ? "这个账号没有这项权限" : expiry ? "已超过 24 小时，不能再重试，先查询原操作"
        : bankOpening.bankWithdrawalMissingCheckedAt === undefined ? "请先查询原提案。" : undefined,
      queryOriginal: query ? readBankProposal(owner, bankOpening.commandKey) : undefined,
      retry: writer && !bankOpening.replayRejection ? async () => {
        const ticket = await submitBankWithdrawalEnable(session, 0, "", bankOpening.commandKey);
        if (ticket.status === "pending") setBankProposal({ key: bankOpening.commandKey, id: ticket.id });
        else setBankConclusion(bankProposalEnd(bankOpening.commandKey, ticket.id, ticket.status));
      } : undefined,
      releaseExplanation,
      release: () => releaseBankWithdrawalEnable(owner, bankOpening.commandKey),
    });
  }
  const d1Locked = (path: string) => busyReason ?? d1PendingObjectReason(path);
  const feeLocked = busyReason ?? (purchasePending.length ? "上次保存结果未知，先在本页上方核对" : undefined);
  const openD1Confirm = withD1Recovery(ctx.openActionConfirm, key => {
    const row = [...listD1PendingCommands(), ...listPendingBankOperatorCommands(), ...listD1PendingCregisSwitchCommands()].find(item => item.commandKey === key);
    if (row) return row.path.startsWith("/cregis/") ? cregisRecovery(row)
      : { ...retained(row, "", true), record: row.commandOrigin ? row : undefined };
    const opening = owner == null ? undefined : pendingBankWithdrawalEnable(owner);
    if (owner != null && opening && opening.commandKey === key) return { ...retained(opening, "", true),
      queryOriginal: canReadOwnRecoveryProposal(authorities) ? readBankProposal(owner, opening.commandKey) : undefined };
    const fee = owner == null ? undefined : pendingPurchasePayments(owner).find(item => item.scope === "policy");
    return fee ? feeRecovery(fee) : undefined;
  });
  const writeD1 = async (task: () => Promise<unknown>, ok: string | ((result: unknown) => string)) => {
    if (writing.current) throw new Error("上一项操作还在处理，请稍后再试");
    const epoch = adminAuthLifecycleEpoch();
    writing.current = true;
    setBusy(true);
    try {
      const result = await task();
      if (epoch === adminAuthLifecycleEpoch()) ctx.toast(typeof ok === "string" ? ok : ok(result), "success");
    } finally {
      writing.current = false;
      if (epoch === adminAuthLifecycleEpoch()) { setBusy(false); refresh(); }
    }
  };
  const limitDrafts = useRef<Partial<Record<string, string>>>({});
  // 写入明确拒绝时，writeD1 已发起页面重读。冻结该次确认，下一次从读回值选择方向。
  const openVersioned = (request: ActionConfirmReq, codes: readonly string[], recovery?: { limitKey?: string; decisionId?: string }) => openD1Confirm({
    ...request,
    run: async (reason, value, form) => {
      const { limitKey, decisionId } = recovery ?? {};
      try {
        await request.run(reason, value, form);
        if (limitKey) delete limitDrafts.current[limitKey];
      } catch (error) {
        if (!isRejectedVersion(error, codes)) throw error;
        if (limitKey) limitDrafts.current[limitKey] = value;
        const message = isRejectedVersion(error, ["D7_CHANNEL_OPERATOR_VERSION_CONFLICT", "PURCHASE_BANK_CHANNEL_OPERATOR_VERSION_CONFLICT"])
          ? displayAdminError("CONFIG_VERSION_CONFLICT") : displayAdminError(error);
        if (decisionId && isRejectedVersion(error, ["CREGIS_SWITCH_CASE_CHANGED", "CREGIS_SWITCH_VERSION_CHANGED"])) {
          const cases = await financeAdminRequest<unknown[]>("/cregis/switch-cases").then(rows => rows.map(exceptionMakerRecord)).catch(() => undefined);
          const status = Array.isArray(cases) ? cases.find(row => row && String(row.id) === decisionId)?.status : undefined;
          if (status === "RESOLVED" || status === "REJECTED") {
            throw new ConfirmReadConflict(undefined, status === "RESOLVED" ? "已批准" : "已驳回", true);
          }
        }
        throw new ConfirmReadConflict(undefined, message);
      }
    },
  });
  /** D8-10：关闭、开启银行卡充值（写操作合同 1）。action 沿用 D1 记进操作记录的名字。 */
  const openTopupToggle = (channel: { code: string; enabled: boolean }) => {
    const stopping = channel.enabled;
    openVersioned({ briefKind: "record",
      action: `${stopping ? "停用" : "启用"}充值渠道 · 银行卡支付`,
      title: stopping ? "关闭银行卡充值" : "开启银行卡充值",
      confirmLabel: stopping ? "确认关闭" : "确认开启",
      reasonMin: 8, reasonMax: 200,
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      facts: <Facts><Fact k="通道">银行卡充值</Fact><Fact k="状态"><Change from={stopping ? "开" : "关"} to={stopping ? "关" : "开"} /></Fact></Facts>,
      detail: "只影响之后的新交易。",
      completionCopy: stopping ? "App 充值页不再显示银行卡支付。已在付款的不受影响，订单付款也不受影响。" : "App 充值页重新显示银行卡支付，只影响新充值。",
      run: (reason) => writeD1(() => updateD1TopupChannelEnabled(channel.code, !channel.enabled, channel.enabled, reason, operator), stopping ? "银行卡充值已关闭" : "银行卡充值已开启"),
    }, ["CONFIG_VERSION_CONFLICT"]);
  };
  /**
   * D8-17、D8-26：一种付款方式的付款费用（写操作合同 3）。请求和 D1 付款手续费只改这一行时相同：
   * 行按读到的对象展开再改值（键的顺序不变），银行卡网络费固定 "0"，USDT 行的最低充值金额是 ⑤ 的只读镜像。
   */
  const openFeeEdit = (policy: PurchasePaymentPolicy, current: PurchasePaymentChannel,
    conflict?: { draft: Record<string, string>; before: PurchasePaymentChannel; message: string }) => {
    const owner = session?.adminId;
    if (owner == null) return;
    const bank = current.paymentMethod === "HDPAY_BANK";
    const third = bank ? "minTopupPrincipal" as const : "networkConfirmFeeUsdt" as const;
    const label = { channelFeeRatePct: "手续费比例", channelFeeFixed: "每笔固定费", minTopupPrincipal: "最低充值金额", networkConfirmFeeUsdt: "网络费" };
    const unit = { channelFeeRatePct: "%", channelFeeFixed: "USDT", minTopupPrincipal: "USDT", networkConfirmFeeUsdt: "USDT" };
    const keys = feeFields(bank);
    const c = policy.constraints;
    const missingRange = "暂时拿不到可填范围，只能查看";
    const range = (key: typeof keys[number]) => key === "channelFeeRatePct" ? c?.ratePct : key === "minTopupPrincipal" ? c?.minTopupPrincipal : c?.feeUsdt;
    const nextRow = (value: Record<string, string>) => {
      const row = { ...current, channelFeeRatePct: (value.channelFeeRatePct ?? "").trim(), channelFeeFixed: (value.channelFeeFixed ?? "").trim(),
        [third]: (value[third] ?? "").trim() };
      const { configured: _configured, ...input } = { ...row, networkConfirmFeeUsdt: bank ? "0" : row.networkConfirmFeeUsdt ?? "" };
      return input;
    };
    const shown = (raw: string | null | undefined, key: typeof keys[number]) => raw == null || raw === "" ? "未配置" : key === "channelFeeRatePct" ? ratePct(raw) : amount(raw);
    const name = bank ? "银行卡" : "USDT（" + (NETS.find((net) => PAY_METHOD[net] === current.paymentMethod) ?? "") + "）";
    openD1Confirm({ briefKind: "config",
      formKey: ++feeFormSequence.current,
      getPendingBusinessValue: conflict ? () => conflict.draft : undefined,
      initialRejection: conflict ? new PendingConfirmRejected(conflict.message) : undefined,
      action: "修改付款手续费",
      title: bank ? "修改银行卡付款费用" : "修改付款手续费",
      confirmLabel: "确认保存",
      blockedReason: c ? undefined : missingRange,
      inputsFrozen: !c,
      reasonMin: 10, reasonMax: 200,
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      detail: bank ? undefined : "只对之后走直付的新报价有效：已建的付款单按当时的费用不变；已报价还没建单的，要重新报价；路由开着时新订单不走直付。",
      completionCopy: "新手续费只用于之后发起的付款，已下单的按原费用。只修改手续费，不会收款、退款或改动用户余额。",
      facts: (_value, business) => {
        const value = business ?? {};
        const rows = keys.map((key) => ({ key, label: label[key], before: current.configured || key === "minTopupPrincipal" ? shown(current[key], key) : "未配置", after: (value[key] ?? "").trim() ? shown(value[key], key) : shown(current[key], key),
          note: conflict && !sameFee(key, conflict.before[key], current[key]) ? "别人已改：" + shown(conflict.before[key], key) + " → " + shown(current[key], key) : undefined }));
        return <div className="rd-stack">
          <Facts>
            <Fact k="付款方式">{name}</Fact>
            {bank ? <Fact k="网络费">不收</Fact> : policy && <Fact k="最低充值金额">{amount(current.minTopupPrincipal)}</Fact>}
          </Facts>
          <DiffList rows={rows} restTitle="没改的项" />
        </div>;
      },
      businessForm: { kind: "multi-field",
        hint: bank ? "没配置的付款方式，付款弹窗里不显示。全部填 0 表示这种付款方式免费。" : undefined,
        requireAnyChange: (value) => keys.some((key) => !sameFee(key, value[key]?.trim() || null, current[key])),
        fields: keys.map((key) => {
          const limit = range(key);
          return { key, label: label[key] + "（" + unit[key] + "）", inputKind: "number" as const, current: current[key] ?? "", required: true,
            min: limit ? Number(limit.min) : undefined, max: limit ? Number(limit.max) : undefined, step: key === "minTopupPrincipal" ? 1 : 0.01 };
        }) },
      run: async (reason, _value, business) => {
        if (!c) throw new Error(missingRange);
        const draft = business ?? {};
        const input = nextRow(draft);
        if (!validPurchaseChannel(input, c)) throw new Error("费用不在允许范围内，请检查后再提交");
        const epoch = adminAuthLifecycleEpoch();
        try {
          await writeD1(() => updatePurchasePaymentPolicy(owner, policy.version, [input], reason), "已保存。新手续费只用于之后发起的付款，已下单的按原费用。");
        } catch (error) {
          if (!(error instanceof PurchasePaymentApiError) || !["PURCHASE_PAYMENT_POLICY_VERSION_CONFLICT", "CREGIS_DEPOSIT_POLICY_A2_REQUIRED"].includes(error.reasonCode ?? "")) throw error;
          const reread = async () => {
            const latest = await fetchPurchasePaymentPolicy();
            if (epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
            const row = latest.channels.find(item => item.paymentMethod === current.paymentMethod);
            if (!row || latest.version < policy.version
              || error.reasonCode === "PURCHASE_PAYMENT_POLICY_VERSION_CONFLICT" && latest.version === policy.version) {
              throw new Error("手续费数据不完整，请刷新后再试，暂时不能修改。");
            }
            const merged = Object.fromEntries(keys.map(key => [
              key, sameFee(key, draft[key]?.trim() || null, current[key]) ? row[key] ?? "" : draft[key] ?? "",
            ]));
            const moved = latest.channels.flatMap(channel => {
              const before = policy.channels.find(previous => previous.paymentMethod === channel.paymentMethod);
              if (!before) return [];
              const bankChannel = channel.paymentMethod === "HDPAY_BANK";
              const methodName = bankChannel ? "银行卡支付" : "USDT（" + NETS.find(net => PAY_METHOD[net] === channel.paymentMethod) + "）";
              return feeFields(bankChannel).filter(key => !sameFee(key, channel[key], before[key]))
                .map(key => `${methodName} · ${label[key]} ${shown(before[key], key)} → ${shown(channel[key], key)}`);
            });
            const conflictMessage = !bank && row.minTopupPrincipal !== current.minTopupPrincipal ? "共同充值规则已更新。"
              : "手续费已被别人改过，没有保存。你改过的项保留你的值，其余已换成最新。";
            const message = moved.length ? conflictMessage + `别人刚改过：${moved.join("；")}。` : conflictMessage;
            openFeeEdit(latest, row, { draft: merged, before: current, message });
            return true;
          };
          try { await reread(); } catch (readError) {
            if (epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
            throw new ConfirmReadConflict({
              readLatest: reread,
              renderNotice: retry => <BlockState state="error" title={bank ? "银行卡付款费用加载失败" : "直付费用加载失败"}
                detail={displayAdminReadError(readError)} onRetry={retry} />,
            });
          }
          throw error;
        }
      },
    });
  };
  const updateChannelMax = (channel: Awaited<ReturnType<typeof fetchD1TopupOverview>>["channels"][number]) => {
    const current = channel.maxAmountValue;
    if (current === null) return;
    const name = channel.id;
    const draftKey = "legacy-" + channel.code;
    openVersioned({ briefKind: "config",
      action: `单笔上限调整 · ${name}`,
      title: `调整${name}单笔上限`,
      confirmLabel: "确认调整",
      reasonMin: 8, reasonMax: 200,
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      detail: "只影响之后的新交易。",
      edit: { kind: "number", current: String(current), unit: "USD", initialValue: limitDrafts.current[draftKey], min: 0.01, max: 100000, step: 0.01, disallowCurrent: true, hint: "0.01–100,000，最多两位小数" },
      run: (reason, value) => writeD1(() => updateD1TopupChannelMax(channel.code, Number(value), current, reason, operator), `${name} 单笔上限已更新`),
    }, ["CONFIG_VERSION_CONFLICT"], { limitKey: draftKey });
  };

  /** D8-11：调整银行卡充值单笔上限（写操作合同 2）。银行卡支付参数整组提交，其他字段按读到的值原样带上。 */
  const openPerTxLimit = (config: Awaited<ReturnType<typeof loadD1VietQrOverview>>["config"]) => {
    const current = config.perTxLimitUsd;
    openVersioned({ briefKind: "config",
      action: "调整银行卡支付参数 · 单笔上限",
      title: "调整银行卡充值单笔上限",
      confirmLabel: "确认调整",
      reasonMin: 8, reasonMax: 200,
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      detail: "银行卡支付参数要整组提交，这次只改单笔上限，其他参数按读到的值原样提交。",
      completionCopy: "只对之后的新付款单生效，已下的付款单按原上限。",
      edit: { kind: "number", current: String(current), initialValue: limitDrafts.current.vietqr, unit: "USDT", min: 100, max: 10_000, step: 1, disallowCurrent: true, hint: "100–10,000 的整数",
        preview: (value) => /^\d+$/.test(value) ? `改成 ${Number(value).toLocaleString("en-US")}：用户一笔最多充 ${Number(value).toLocaleString("en-US")} USDT。` : undefined },
      run: (reason, value) => {
        const next = Number(value);
        if (!Number.isInteger(next) || next < 100 || next > 10_000) throw new Error("单笔上限须为范围内的整数");
        const { toleranceVnd, graceMinutes, trc20Confirmations, erc20Confirmations, bep20Confirmations, rotationStrategy, version } = config;
        return writeD1(
          () => updateD1VietQrConfig({ toleranceVnd, graceMinutes, perTxLimitUsd: next, trc20Confirmations, erc20Confirmations, bep20Confirmations, rotationStrategy, version }, reason, operator),
          "单笔上限已更新",
        );
      },
    }, ["VIETQR_CONFIG_VERSION_CONFLICT"], { limitKey: "vietqr" });
  };

  const manageCregis = d1 && can("finance_d1_channel_manage");
  const manageAny = manageCregis || d1 && ["finance_d1_bank_config_manage", "finance_d1_fx_manage"].some(can)
    || d5 && ["finance_d5_fee_write", "finance_d5_daily_limit_write"].some(can)
    || d7 && (can("finance_d7_manage") || can("finance_d7_channel_toggle"));
  const d7Data = d7Src.state === "ready" ? d7Src.data : null;
  const d5Data = d5Src.state === "ready" ? d5Src.data : null;
  const vietQrChannel = topupSrc.state === "ready" ? topupSrc.data.channels.find((channel) => channel.code === "vietqr") ?? null : null;
  const topupSwitch: Sw | null = vietQrChannel ? (vietQrChannel.enabled ? "on" : "off") : null;
  const policy = policySrc.state === "ready" ? policySrc.data : null;
  const purchase = purchaseSrc.state === "ready" ? purchaseSrc.data : null;
  const previousPolicyVersion = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!policy) return;
    const previous = previousPolicyVersion.current;
    previousPolicyVersion.current = policy.version;
    if (previous !== undefined && previous !== policy.version) retryPurchase();
  }, [policy, retryPurchase]);
  const payChannel = (method: PurchasePaymentMethod): PurchasePaymentChannel | null => purchase?.channels.find((row) => row.paymentMethod === method && row.configured) ?? null;
  const bankFee = payChannel("HDPAY_BANK");
  const bankFeeMissing = !!purchase && !bankFee;
  const walletFeesMissing = !!purchase && NETS.some(net => net !== "TRC20" && !payChannel(PAY_METHOD[net]));
  const hdpayNotReady = d7Data?.providerStatusAvailable !== false && d7Data?.providerReady === false;
  const j1 = can("emergency_j1_read") ? overview?.j1 : { state: "NO_ACCESS" } as const;
  const j1Off = j1?.state === "KNOWN" && !j1.value;
  const proposal = overview?.rows.BANK?.withdrawal.pendingProposal;
  const ownTicket = bankOpening?.bankWithdrawalTicketId ?? (bankOpening && bankProposal?.key === bankOpening.commandKey ? bankProposal.id : undefined);
  const bankPending = d7 && proposal?.state === "PENDING" && proposal.source === "A2" && proposal.value ? proposal
    : ownTicket ? { id: ownTicket } : null;
  const reviews = cregis?.switchCases?.flatMap(row => {
    const parsed = switchCase(row, cregis, session?.adminId);
    return parsed ? [parsed] : [];
  }) ?? [];
  const canAudit = reach("/platform/audit", "platform_a2_read");
  const providerValue = (ready: "ready" | "notReady" | null): ReactNode => {
    const field = deployment?.bankPayInProvider;
    if (!d1 || field?.state === "NO_ACCESS") return <span className="d8-weak">· 无权限</span>;
    if (overviewSrc.state === "failed" || field?.state === "READ_FAILED") return <StatusTag tone="danger">读取失败</StatusTag>;
    if (!field || field.state !== "KNOWN") return <StatusTag tone="neutral" icon={CircleHelp}>{NA}</StatusTag>;
    const name = field.value === "ALLPAY" ? "AllPay" : "HDPay";
    return ready === "notReady" ? <StatusTag tone="warn">{name + " · 未就绪"}</StatusTag> : ready === "ready" ? <StatusTag tone="ok">{name + " · 已就绪"}</StatusTag> : name;
  };
  const contextualField = <T,>(field: ChannelField<T> | undefined, show: (value: T) => ReactNode) => {
    if (field?.state === "NO_ACCESS") return <span className="d8-weak">· 无权限</span>;
    if (overviewSrc.state === "failed" || field?.state === "READ_FAILED") return <StatusTag tone="danger">读取失败</StatusTag>;
    if (overviewSrc.state === "loading") return <span className="d8-weak">正在加载…</span>;
    return field?.state === "KNOWN" ? show(field.value) : <StatusTag tone="neutral" icon={CircleHelp}>{NA}</StatusTag>;
  };
  const gateWritable = cregis?.mode === "PROVIDER" && typeof gateVersion === "number" && Number.isSafeInteger(gateVersion) && gateVersion >= 0;
  const overviewGateValue = d1 && overviewGate?.state === "KNOWN" ? overviewGate.value : undefined;
  const sourceGate = gate?.assignEnabled !== undefined ? gate : overviewGateValue;
  const gateReason = (key: keyof CregisGateSources) => sourceGate?.[key]
    ?? (!switchVersionsChanged && gateVersion !== undefined && overviewGate?.state === "KNOWN" && overviewGate.version === gateVersion ? overviewGateValue?.[key] : undefined);
  const riskReason = gateReason("riskPauseReason");
  const depositAvailability = (row: NonNullable<typeof networks>[number]) => row.depositAvailable
    ? row.addressAvailable ? "已开放" : "已开放 · 地址准备中"
    : row.depositDisabledReason === "RISK_HOLD" && !riskReason ? NA : availabilityText(row.depositDisabledReason);
  const globalPaused = gateWritable && !!sourceGate && (sourceGate.state === "BLOCKED" || switchValue(sourceGate.assignEnabled) === "off" || switchValue(sourceGate.creditEnabled) === "off");
  const depositNetwork = (net: Net) => networks?.find(item => item.network === net);
  const depositEmergencyReason = (net: Net) => {
    if (!d1) return;
    const row = depositNetwork(net);
    const field = depositSwitch(net);
    const overviewReason = field?.state === "KNOWN" && !field.value ? field.emergencyReason : undefined;
    if (!row) return switchVersionsChanged ? undefined : overviewReason;
    if (row.depositEnabled) return;
    return row.emergencyReason ?? (!switchVersionsChanged && field?.state === "KNOWN" && row.version === field.version ? overviewReason : undefined);
  };
  const depShown = (net: Net): Shown => {
    const row = depositNetwork(net);
    const field = depositSwitch(net);
    const value = row?.depositEnabled ?? (!switchVersionsChanged && field?.state === "KNOWN" ? field.value : undefined);
    if (value === undefined) return cregisSrc.state === "failed" || field?.state === "READ_FAILED" ? "failed"
      : cregisSrc.state === "loading" ? "loading" : "na";
    if (!value && depositEmergencyReason(net)) return "killed";
    if (net !== "TRC20" && globalPaused && value) return "onPaused";
    return switchValue(value);
  };
  // 同一位同时有两种来源时标签写紧停，风控见页级提示和「暂停原因」（协调人定）。
  const gateShown = (value: Shown, emergencyReason?: string): Shown => value === "off"
    ? emergencyReason ? "killed" : riskReason ? "riskOff" : value : value;
  const gateBit = (value: boolean | number | undefined): Shown => value !== undefined ? switchValue(value)
    : cregisSrc.state === "failed" || overviewGate?.state === "READ_FAILED" ? "failed"
      : cregisSrc.state === "loading" ? "loading" : "na";
  const payoutConfigured = overview?.publicPayout.operatorSwitch;
  const gatePayout = switchValue(gate?.payoutEnabled);
  const payoutValue = gatePayout !== "na" ? gatePayout === "on" : overviewGateValue?.payoutEnabled
    ?? (payoutConfigured?.state === "KNOWN" ? payoutConfigured.value : undefined);
  const payoutEmergencyReason = payoutValue === false ? gateReason("payoutEmergencyReason") : undefined;
  const payoutShown = payoutValue !== undefined ? gateShown(switchValue(payoutValue), payoutEmergencyReason)
    : payoutConfigured?.state === "READ_FAILED" || overviewSrc.state === "failed" ? "failed"
      : overviewSrc.state === "loading" ? "loading" : gateBit(undefined);
  const addrShown = gateShown(gateBit(sourceGate?.assignEnabled), gateReason("assignEmergencyReason"));
  const creditShown = gateShown(gateBit(sourceGate?.creditEnabled), gateReason("creditEmergencyReason"));
  const gateStates = [["链上出款", payoutShown], ["地址分配", addrShown], ["自动入账", creditShown]] as const;
  const emergencyOff = [...NETS.filter(net => depositEmergencyReason(net)).map(net => net + " 充值"),
    ...gateStates.filter(([, shown]) => shown === "killed").map(([name]) => name)];
  const riskOff = riskReason ? gateStates.filter(([, shown]) => shown === "riskOff" || shown === "killed").map(([name]) => name) : [];
  const trc20GateNotice = d5Data?.networkEnabled.trc20 === true
    || trc20ForwardSrc.state === "ready" && (trc20ForwardSrc.data.collectionEnabled || trc20ForwardSrc.data.paymentEnabled)
    ? <Notice tone="warn">TRC20 客户端未开放。总闸三条网共用，打开后 TRC20 开着的提现（「USDT · 提现」）和自动资金流程（「归集与转入」）会重新生效；提交前先在这两处把 TRC20 关掉。</Notice>
    : undefined;

  const operatorLock = (withdrawal: boolean) => busyReason ?? (withdrawal && bankOpening
    ? "已有开启申请等批准，批准、驳回或撤回后才能再提交"
    : d1PendingObjectReason(withdrawal ? BANK_WITHDRAW_OPERATOR_PATH : BANK_ORDER_OPERATOR_PATH));
  const openBankSwitch = (withdrawal: boolean, current: { enabled: boolean; version: number }) => {
    const enabling = !current.enabled;
    const approval = withdrawal && enabling;
    if (operatorLock(withdrawal) || withdrawal && !can("finance_d7_channel_toggle") || !withdrawal && !manageCregis
      || approval && !canProposeBankWithdrawalEnable(authorities) || approval && bankPending) return;
    const name = withdrawal ? "银行卡提现" : "订单银行卡付款";
    const title = (enabling ? "开启" : "关闭") + name;
    // 画板 12、13、16：后果一句常显；执行摘要里按画板分条写（共用摘要只有「说明」一个标签，分条写在它里面）。
    const impact = approval
      ? "提交后进审批，要另一位有审批权限和银行卡提现开关权限的超级管理员批准后才打开，你自己不能批；批准前银行卡提现保持关。"
      : withdrawal ? "关掉后不能新报价；用户还没提交的报价能看、能放弃，不能首次提交。"
        : enabling ? "之后四类购买的付款弹窗重新显示银行卡，可以新报价、新建付款单。"
          : "关掉后四类购买的付款弹窗不显示银行卡，不能新报价、新建付款单；关闭前拿到的报价也不能首次建单。";
    const notes: [string, string][] = approval ? [
      ["打款服务", "没就绪也能打开；打开后总览显示开关开、打款服务未就绪。"],
      ["版本和覆盖率", "提交和批准时都比较开关原值和版本，批准时再看兑付覆盖率：版本已变或确定低于红线就拒绝；覆盖率暂时读不到就留着票、写明原因，读到后可以再批。"],
      ["已暂停的单", "打开后，暂停的单按现行条件继续派发；收款信息或风控信息有变化的单退回提现审核。"],
    ] : withdrawal ? [["App 显示", "暂停期间银行卡提现回执照现在显示「等待处理」或「正在核对结果」，没有预计到账时间。"]]
      : enabling ? [["付款手续费", "开启不改付款费用；费用未配置时付款弹窗仍不显示银行卡。"]]
        : [["已建的付款单", "在付款期限内照常付款和到账，重开同一收银台不受影响。"], ["付款手续费", "开关和手续费分开存，关掉不改手续费。"], ["试用原商品", "照样能用余额或其他方式买，只是不显示银行卡。"]];
    const detail = <span className="d8-brief-notes">{notes.map(([k, v]) => <span key={k}><b>{k}</b>{v}</span>)}</span>;
    openVersioned({ briefKind: "config", title, action: title, detail,
      statedBrief: { impact: "", check: withdrawal ? "核对改了哪几项和方向。" : "核对操作对象和凭证，理由写清依据或工单号。" },
      reasonMin: 10, reasonMax: 200,
      confirmLabel: approval ? "提交审批" : withdrawal ? "确认关闭，立即生效" : enabling ? "确认开启" : "确认关闭",
      reasonPlaceholder: withdrawal ? "写清调整原因和依据" : undefined,
      amplifies: approval, approval: approval ? { coverageCheckCopy: "只在批准时检查兑付覆盖率。" } : undefined,
      effect: <StatusTag tone="progress" filled>{approval ? "另一位超级管理员批准后生效" : "立即生效"}</StatusTag>,
      facts: withdrawal
        ? <DiffList named rows={[{ key: "withdrawal", label: name, before: enabling ? "关" : "开", after: enabling ? "开" : "关",
            note: enabling ? undefined : "还没首次派发的提现停在派发前，原预留不动，审核和退回照常；已在派发、处理中的继续按原单号查，不重新派发。" }]} />
        : <Facts><Fact k="通道">{name}</Fact><Fact k="状态"><Change from={enabling ? "关" : "开"} to={enabling ? "开" : "关"} /></Fact></Facts>,
      completionCopy: impact,
      run: async (reason) => {
        if (approval && session) {
          await writeD1(async () => {
            const ticket = await submitBankWithdrawalEnable(session, current.version, reason).catch(error => {
              if (isA2OutcomeUncertainError(error)) throw new DOutcomeUnknownError(error.commandKey);
              throw error;
            });
            const original = pendingBankWithdrawalEnable(session.adminId);
            if (ticket.status === "pending" && original) setBankProposal({ key: original.commandKey, id: ticket.id });
            else if (ticket.status !== "pending") setBankConclusion(bankProposalEnd(ticket.id, ticket.id, ticket.status));
            return ticket.status === "pending" ? `已提交，等待审批后执行 · 审批单 ${ticket.id}`
              : bankProposalEnd(ticket.id, ticket.id, ticket.status).text;
          }, result => String(result));
        } else await writeD1(() => updateBankOperatorSwitch(withdrawal ? BANK_WITHDRAW_OPERATOR_PATH : BANK_ORDER_OPERATOR_PATH, current, reason),
          `${name} 已${enabling ? "开启" : "关闭"}`);
      },
    }, [withdrawal ? "D7_CHANNEL_OPERATOR_VERSION_CONFLICT" : "PURCHASE_BANK_CHANNEL_OPERATOR_VERSION_CONFLICT"]);
  };

  const cregisCommandBlock = (path: string) => busyReason
    ?? cregisReadBlock
    ?? (cregisPending.some(row => row.path === path) ? D1_PENDING_OBJECT_TEXT : undefined);
  const confirmCregis = (path: string, body: Record<string, unknown>, confirm: Omit<ActionConfirmReq, "run">, success: string, decisionId?: string) => {
    if (!manageCregis || !gateWritable || cregisCommandBlock(path)) return;
    const epoch = adminAuthLifecycleEpoch();
    openVersioned({ ...confirm, reasonMin: 10, reasonMax: 200,
      run: reason => {
        if (epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
        return writeD1(() => financeAdminRequest(path, { method: "POST", body: JSON.stringify({ ...body, reason }),
          idempotencyPrefix: "cregis-ops", bankManualAuthEpoch: epoch }), success);
      },
    }, ["CREGIS_SWITCH_VERSION_CHANGED", "CREGIS_SWITCH_CASE_CHANGED"], { decisionId });
  };
  const approvalEffect = <StatusTag tone="progress" filled>另一位管理员复核后生效</StatusTag>;
  const immediateEffect = <StatusTag tone="progress" filled>立即生效</StatusTag>;
  const openCregisDeposit = (row: NonNullable<typeof networks>[number], restoring: boolean) => {
    const target = restoring || !row.depositEnabled;
    if (row.network === "TRC20" && target) return;
    const restoresSharedGate = target && globalPaused;
    // 画板 18、22：后果一句常显，原因说明进执行摘要。
    const impact = restoresSharedGate ? "生效后开启共享的地址分配和自动入账，只恢复这条网络的充值，其他网络充值开关关掉，出款总闸保持现状。"
      : restoring ? "只恢复这条网络的充值，其他网络和出款总闸保持现状。"
      : row.depositEnabled ? "生效后停止这条网的地址分配、链上直付新下单和自动入账，原交易继续核验；其他网络的充值开关不变。"
        : "开启后这条网恢复地址分配、链上直付新下单，也恢复自动入账；能不能用仍看收款服务和全局开关。";
    const detail = restoresSharedGate ? "当前全局暂停；复核通过后，共享的地址分配和自动入账会打开，其他网络原来开着的充值开关会关掉，出款总闸保持现状。"
      : restoring ? "本次只申请开启所选网络的充值开关；共享的地址分配、自动入账和出款总闸保持现状。"
      : row.depositEnabled ? "关闭后这条网停止地址分配、链上直付新下单，也不再自动入账；原交易继续核验。" : "";
    const avail = depositAvailability(row);
    confirmCregis("/cregis/switch-cases", { network: row.network, expectedVersion: gateVersion, expectedNetworkVersion: row.version, depositEnabled: target }, {
      briefKind: "config", action: `提交 ${row.network} 充值${restoring ? "恢复" : "开关"}审批`,
      title: restoring ? `恢复 ${row.network} 充值` : `调整 ${row.network} 充值开关`,
      confirmLabel: "提交审批", effect: approvalEffect, detail, completionCopy: impact,
      statedBrief: { impact: "", check: restoring ? "核对操作对象和凭证，理由写清依据或工单号。" : "核对新值和影响范围，理由写清依据或工单号。" },
      facts: restoring
        ? <Facts><Fact k="网络">{row.network}</Fact><Fact k="充值开关"><Change from={row.depositEnabled ? "开" : "关"} to="开（申请恢复）" /></Fact><Fact k="实际开放情况">{avail}</Fact></Facts>
        : <Facts><Fact k="网络">{row.network}</Fact><Fact k="实际开放情况">{avail}</Fact>
          <Fact k={`${row.network} 充值`}><Change from={"现在" + (row.depositEnabled ? "开" : "关")} to={target ? "开" : "关"} /></Fact></Facts>,
    }, "已提交，等待审批后执行");
  };
  const openCregisPayout = () => {
    if (gatePayout === "na") return;
    const opening = gatePayout === "off";
    confirmCregis("/cregis/switch-cases", { expectedVersion: gateVersion, payoutEnabled: opening }, {
      briefKind: "config", action: "提交全局链上出款审批", title: "调整全局链上出款总闸", confirmLabel: "提交审批", effect: approvalEffect,
      detail: "开启后仍看收款服务、对账、风险和单笔审核。",
      completionCopy: "三网共用这个总闸，不恢复充值，分网络提现许可另在「USDT · 提现」设置。复核时条件不满足会被拒绝，不会直接放行任何提现。",
      statedBrief: { impact: "", check: "核对新值和影响范围，理由写清依据或工单号。" },
      content: opening ? trc20GateNotice : undefined,
      facts: <DiffList named rows={[{ key: "payout", label: "全局链上出款", before: opening ? "关" : "开", after: opening ? "开" : "关",
        sub: opening ? "链上出款开关已关闭；开启须由另一位管理员复核。" : "链上出款能力已启用，提现仍须通过原有资格、审核与链上确认。" }]} />,
    }, "已提交，等待审批后执行");
  };
  const decideCregis = (item: PendingReview, decision: "APPROVE" | "REJECT") => {
    const approve = decision === "APPROVE";
    if (item.mine || approve && (item.stale || item.trc20Enable)) return;
    confirmCregis(`/cregis/switch-cases/${item.id}/decision`, { decision }, {
      briefKind: approve ? "config" : "record", action: `${approve ? "复核" : "拒绝"} ${item.obj} 提案 #${item.id}`,
      title: approve ? "复核通过开关申请" : "拒绝开关申请", confirmLabel: approve ? "确认通过" : "确认拒绝",
      // 拒绝不改线上：灰底「线上不变」（VS-106）。
      effect: approve ? immediateEffect : <StatusTag tone="neutral" filled>线上不变</StatusTag>, detail: "",
      completionCopy: approve ? "复核通过后立即按申请生效。复核时条件不满足会被拒绝。"
        : `申请结束，${item.obj}保持${item.from === "—" ? "现状" : item.from}；拒绝理由记进操作记录。`,
      statedBrief: { impact: "", check: "核对操作对象和凭证，理由写清依据或工单号。" },
      content: approve && item.obj === "全局链上出款总闸" && item.to === "开" ? trc20GateNotice : undefined,
      facts: <Facts><Fact k="申请"><b className="d8-strong">#{item.id}</b></Fact><Fact k={item.obj}><Change from={"现在" + item.from} to={item.to} /></Fact>
        <Fact k="发起人"><AdminIdentityInline identity={item.byIdentity} fallback={item.by} /></Fact><Fact k="发起理由">{item.reason}</Fact></Facts>,
    }, "已提交", item.id);
  };
  const killImpact = "将停用 USDT 收款与出款。银行卡各项开关维持当前设置。已取得、尚未提交的银行卡提现报价可能需要重报。";
  const openCregisEmergency = () => confirmCregis("/cregis/switches/emergency-off", { expectedVersion: gateVersion }, {
    briefKind: "emergency", action: "紧急停用 BEP20、ERC20 与 TRC20", title: "紧急停用 USDT", confirmLabel: "确认紧急停用",
    // 画板 21：影响一句常显，执行过程进执行摘要的「说明」。
    reasonPolicyOptional: true, confirmTone: "danger", effect: immediateEffect, completionCopy: killImpact,
    detail: "确认后立即停止三网的地址分配、自动入账和新出款，继续接收回调并查询原单。旧申请失效，恢复要重新提交审批。",
    facts: <Facts>{(networks ?? []).map(row => <Fact key={row.network} k={`${row.network} 充值`}>{row.depositEnabled ? <Change from="开" to="关" /> : "关（不变）"}</Fact>)}
      {([["全局链上出款", payoutShown], ["地址分配", addrShown], ["自动入账", creditShown]] as const).map(([label, value]) =>
        <Fact key={label} k={label}>{value === "on" ? <Change from="开" to="关" />
          : value === "off" || value === "killed" || value === "riskOff" ? "关（不变）" : <ShownTag value={value} />}</Fact>)}</Facts>,
  }, "已提交");

  // USDT 提现的实际状态照 D5：networkStatus 的 network 是「USDT-BEP20」这样的写法（d5-params.tsx networkView）。
  const withdrawNet = (net: Net) => {
    if (!d5Data) return null;
    const row = d5Data.networkStatus?.find((item) => item.network === "USDT-" + net);
    const configured = row?.configured ?? d5Data.networkEnabled[netKey(net)];
    const usable = row?.state === "AVAILABLE" ? true : row?.state === "UNAVAILABLE" ? false : undefined;
    const reason = (row?.disabledReason && D5_NETWORK_BLOCK_REASON[row.disabledReason]?.text) || D5_NETWORK_BLOCK_UNKNOWN;
    return { configured, usable, reason };
  };
  const overviewCell = (cell: FinanceChannelCell | undefined, group: GroupId | "usdt-kill", raw?: Sw | null): Cell => {
    const state = cell?.conclusion;
    const sw = raw === undefined ? cell?.operatorSwitch : null;
    const current = raw ?? (sw?.state === "KNOWN" ? (sw.value ? "on" : "off") : null);
    const sub = current === "on" ? "开关开" : current === "off" ? "开关关" : undefined;
    const reason = state?.reason;
    const blocked = reason === "FX_QUOTE_UNAVAILABLE" ? "越南盾汇率不可用" :
      reason === "HDPAY_CONFIGURATION_INCOMPLETE" || reason === "ALLPAY_CONFIGURATION_INCOMPLETE" ? "收款服务未就绪" :
      reason === "BANK_WITHDRAWAL_CHANNEL_UNAVAILABLE" && current === "on" ? "打款服务未就绪" :
      reason === "PURCHASE_PAYMENT_FEES_NOT_CONFIGURED" && current === "on" ? "付款费用未配置" :
      reason === "WITHDRAWAL_KILL_SWITCH_DISABLED" && can("emergency_j1_read") ? "提现总开关关着" :
      reason && (group === "usdt-switches" || group === "usdt-kill" ? reason === "RISK_HOLD" && !riskReason ? undefined : availabilityText(reason)
        : D5_NETWORK_BLOCK_REASON[reason]?.text ?? CHANNEL_REASON[reason]);
    if (reason === "CLIENT_CHANNEL_NOT_OPEN") return { group, tone: "neutral", label: "客户端未开放", sub };
    if (overviewSrc.state === "failed" || state?.state === "READ_FAILED" && reason !== "FX_QUOTE_UNAVAILABLE") return { group, tone: "danger", label: "读取失败", sub };
    if (state?.state === "NO_ACCESS") return { group, tone: "neutral", label: "· 无权限", sub };
    if (state?.state === "AVAILABLE") return { group, tone: "ok", label: "开放", sub };
    if (state?.state === "UNAVAILABLE" || reason === "FX_QUOTE_UNAVAILABLE") return { group, tone: "warn", label: "不开放", sub: [sub, blocked].filter(Boolean).join(" · ") };
    return { group, tone: "neutral", label: overviewSrc.state === "loading" ? "正在加载…" : NA, sub, tip: NA_TIP };
  };
  const fixedTrc20 = (cell: FinanceChannelCell | undefined, group: GroupId, raw: Sw | "na",
    source: Src<unknown>): Cell => {
    const bit = raw !== "na" ? raw : cell?.operatorSwitch.state === "KNOWN" ? switchValue(cell.operatorSwitch.value) : "na";
    const switchText = bit !== "na" ? bit === "on" ? "开关开" : "开关关"
      : source.state === "failed" || overviewSrc.state === "failed" || cell?.operatorSwitch.state === "READ_FAILED" ? "读取失败"
        : source.state === "loading" || overviewSrc.state === "loading" ? "正在加载…" : "开关未提供";
    const readiness = cell?.readiness;
    const service = readiness?.state === "AVAILABLE" || readiness?.state === "KNOWN" && readiness.value ? "已就绪"
      : readiness?.state === "UNAVAILABLE" || readiness?.state === "KNOWN" ? "未就绪"
        : readiness?.state === "READ_FAILED" || overviewSrc.state === "failed" ? "读取失败"
          : readiness?.state === "NOT_PROVIDED" ? NA : undefined;
    return { group, label: "客户端未开放", tone: "neutral", sub: service && service !== switchText ? switchText + " · " + service : switchText };
  };
  const depositConclusion = (net: Net) => {
    const row = depositNetwork(net);
    const source = overview?.rows[net]?.deposit;
    const raw = source?.operatorSwitch.state === "KNOWN" ? switchValue(source.operatorSwitch.value) : switchValue(row?.depositEnabled);
    const reason = switchVersionsChanged && source?.operatorSwitch.state === "KNOWN"
      ? source.operatorSwitch.value ? undefined : source.operatorSwitch.emergencyReason : depositEmergencyReason(net);
    if (net === "TRC20") {
      const cell = fixedTrc20(source, "usdt-switches", raw, cregisSrc);
      return reason ? { ...cell, sub: [cell.sub, "已紧急停用", reason].filter(Boolean).join(" · ") } : cell;
    }
    const cell = overviewCell(source, reason ? "usdt-kill" : "usdt-switches", raw === "na" ? undefined : raw);
    return reason ? { ...cell, tone: "warn" as const, label: "不开放", sub: "开关关 · 已紧急停用 · " + reason } : cell;
  };
  const followsTopup = deployment?.orderUsdtTopupEnabled.state === "KNOWN" && deployment.orderUsdtTopupEnabled.value
    && deployment.purchaseUsdtTopupEnabled.state === "KNOWN" && deployment.purchaseUsdtTopupEnabled.value;
  const routeValue = (field: ChannelField<boolean> | undefined) => contextualField(field, enabled => (
    enabled ? "先充值再用余额付 · " + NETS.map(net => net + " " + depositConclusion(net).label).join(" · ")
      : "直付 · " + NA
  ));
  const noRead = (group: GroupId): Cell => ({ noperm: true, tone: "neutral", label: "", group });
  const bankRow = overview?.rows.BANK;
  const top = !d1 ? noRead("bank-topup") : overviewCell(bankRow?.deposit, "bank-topup", topupSwitch);
  const wd = !d7 ? noRead("bank-withdraw") : overviewCell(bankRow?.withdrawal, "bank-withdraw");
  if (bankPending && bankWithdraw?.enabled === false) {
    wd.sub = [wd.sub, "待审批：拟开启"].filter(Boolean).join(" · ");
    wd.tip = "另一位超级管理员批准后生效；批准前按现在的值。";
  }
  const ord = !d1 ? noRead("bank-order") : overviewCell(bankRow?.orderPayment, "bank-order");
  const rows: { name: string; cells: Cell[] }[] = [{ name: "银行卡", cells: [top, wd, ord] }];
  for (const net of NETS) {
      const channel = overview?.rows[net];
      const trc = net === "TRC20";
      const dep = !d1 ? noRead("usdt-switches") : depositConclusion(net);
      const review = reviews.find((item) => item.obj === net + " 充值");
      if (review && !dep.noperm) { dep.sub = (dep.sub ? dep.sub + " · " : "") + "待审批：拟" + (review.to === "关" ? "关闭" : "开启"); dep.tip = "另一位管理员复核后生效；复核前按现在的值。"; }

      const wd2 = !d5 ? noRead("usdt-withdraw") : trc
        ? fixedTrc20(channel?.withdrawal, "usdt-withdraw", switchValue(withdrawNet(net)?.configured), d5Src)
        : overviewCell(channel?.withdrawal, "usdt-withdraw");
      const wdProposal = channel?.withdrawal.pendingProposal;
      if (d5 && wdProposal?.state === "PENDING") wd2.sub = [wd2.sub, wdProposal.value ? "待审批：拟开启" : "待审批：拟关闭"].filter(Boolean).join(" · ");
      let ord2: Cell;
      if (!d1) ord2 = noRead("usdt-order");
      // 付款路径只在列头说明写一次，读到两类订单都走充值时才写（TX-40、TX-09）；格子只写能不能用，TRC20 固定是客户端未开放。
      else if (trc) ord2 = { tone: "neutral", label: "客户端未开放", group: "usdt-order" };
      else {
        const missingRoute = overviewSrc.state === "failed" || deployment?.orderUsdtTopupEnabled.state === "READ_FAILED"
          || deployment?.purchaseUsdtTopupEnabled.state === "READ_FAILED";
        ord2 = { group: "usdt-order", tone: followsTopup ? dep.tone : missingRoute ? "danger" : "neutral",
          label: followsTopup ? dep.label : missingRoute ? "读取失败" : overviewSrc.state === "loading" ? "正在加载…" : NA,
          tip: followsTopup ? undefined : NA_TIP };
      }
      rows.push({ name: "USDT · " + net, cells: [dep, wd2, ord2] });
  }
  const visibleRows = rows.filter((row) => row.cells.some((cell) => !cell.noperm));

  // ---------- 分组提示（SectionNav「有异常」、页签计数）----------
  const usdtWithdrawAlert = NETS.some((net) => net !== "TRC20" && (() => { const state = withdrawNet(net); return !!state?.configured && state.usable !== true; })());
  const alerts: Record<GroupId, boolean> = {
    // 「有异常」只算加载失败、结果未知、「开着但用户用不了」（CP-91）。待审批和待复核申请只在页签计数和组内显示，不标这里（协调人决定 6）。
    "bank-topup": topupSrc.state === "failed" || vietQrSrc.state === "failed" || (topupSwitch === "on" && top.label === "不开放"),
    "bank-withdraw": d7Src.state === "failed" || wd.label === "不开放" && bankWithdraw?.enabled === true || recovery.length > 0,
    "bank-order": bankFeeMissing || purchaseSrc.state === "failed" || bankOrder?.enabled === true && ord.label !== "开放",
    "usdt-switches": globalPaused || emergencyOff.length > 0,
    "usdt-deposit": policySrc.state === "failed",
    "usdt-withdraw": d5Src.state === "failed" || usdtWithdrawAlert,
    "usdt-order": false,
  };
  const visibleGroups = GROUPS.filter((group) => group.id === "bank-withdraw" ? d7 : group.id === "usdt-withdraw" ? d5 : d1);
  // 页签名后的数是要人处理的事：银行卡是结果未知和开启待审批，USDT 是待复核申请（图板 d8Main counts）。
  const tabCount = (value: Tab) => value === "bank" ? (d7 ? recovery.length + (bankPending ? 1 : 0) : 0) : value === "usdt" ? (d1 ? reviews.length : 0) : 0;

  // ---------- 页级提示（PG-52、OP-74：应急在前，资金其次；只指向分组，原因留在分组里）----------
  const notices: { tone: "danger" | "warn"; title: string; text?: string; href: string; goText: string; go: boolean }[] = [];
  if (d1) {
    for (const [title, off] of [["USDT 已紧急停用", emergencyOff], ["USDT 已被风控暂停", riskOff]] as const) {
      if (!off.length) continue;
      notices.push({ tone: "danger", title, text: off.join("、") + "现在关着，恢复要逐项申请。", href: sectionHref("usdt-kill"), goText: "查看 USDT 紧急停用", go: true });
    }
    if (cregisVersionBlock) notices.push({ tone: "warn", title: cregisVersionBlock, href: "", goText: "", go: false });
  }
  if (j1Off) notices.push({ tone: "warn", title: "提现总开关关着", text: "用户现在不能发起任何提现，银行卡和 USDT 都一样。", href: "/emergency/kill-switch", goText: "去紧急停用开关 →", go: reach("/emergency/kill-switch", "emergency_j1_read") });
  if (hdpayNotReady) notices.push({ tone: "warn", title: "银行打款设置不可用", href: sectionHref("bank-withdraw"), goText: "查看银行卡 · 提现", go: true });
  if (d1 && walletFeesMissing) notices.push({ tone: "warn", title: "直付费用未配置", href: sectionHref("usdt-order"), goText: "查看 USDT · 订单付款", go: true });
  if (d1 && bankFeeMissing) notices.push({ tone: "warn", title: "银行卡付款费用未配置", text: "没配置的付款方式，付款弹窗里不显示。", href: sectionHref("bank-order"), goText: "查看银行卡 · 订单付款", go: true });
  const bankRecoveries = recovery.length + operatorItems.filter(item => item.record?.commandOrigin?.bankOperator === "withdrawal").length + (bankOpening && !bankOpening.withdrawalSubmissionConfirmed ? 1 : 0);
  if (d7 && bankRecoveries) notices.push({ tone: "warn", title: bankRecoveries + " 项操作结果未知", href: sectionHref("bank-withdraw"), goText: "查看银行卡 · 提现", go: true });
  if (d1 && topupItems.length) notices.push({ tone: "warn", title: topupItems.length + " 项操作结果未知", href: sectionHref("bank-topup"), goText: "查看银行卡 · 充值", go: true });
  if (d1 && (feeItems.length || operatorItems.some(item => item.record?.commandOrigin?.bankOperator === "order"))) notices.push({ tone: "warn", title: "操作结果未知", href: sectionHref("bank-order"), goText: "查看银行卡 · 订单付款", go: true });
  if (d1 && cregisItems.length) notices.push({ tone: "warn", title: cregisItems.length + " 项操作结果未知", href: sectionHref("usdt-switches"), goText: "查看收款与出款开关", go: true });
  if (d7 && bankPending) notices.push({ tone: "warn", title: "开启银行卡提现待审批", href: sectionHref("bank-withdraw"), goText: "查看银行卡 · 提现", go: true });
  if (d1 && reviews.length) notices.push({ tone: "warn", title: "有 " + reviews.length + " 个开关申请待另一位管理员复核", href: sectionHref("usdt-switches"), goText: "查看待复核申请", go: true });
  const noticeLink = (item: (typeof notices)[number]) => !item.go ? null : item.href.startsWith("?") ? <Link className="rd-link" href={item.href} scroll={false} onClick={() => setJump(new URLSearchParams(item.href).get("section"))}>{item.goText}</Link> : <Link className="rd-link" href={item.href}>{item.goText}</Link>;
  const noticeBlock = notices.length === 0 ? null : notices.length === 1
    ? <Notice tone={notices[0].tone} title={notices[0].title} action={noticeLink(notices[0])}>{notices[0].text}</Notice>
    : <Notice tone={notices.some((item) => item.tone === "danger") ? "danger" : "warn"} title={"有 " + notices.length + " 件事要注意"}>
      <ul className="d8-notice-list">{notices.map((item) => <li key={item.title}><span><b>{item.title}{item.text ? "：" : ""}</b>{item.text}</span>{noticeLink(item)}</li>)}</ul>
    </Notice>;

  const fxLink = (label: string) => reach("/finance/fx-rate", "finance_d6_read") ? <Link className="rd-link" href="/finance/fx-rate">{label}</Link> : undefined;

  // ---------- 各组 ----------
  const groupBody: Record<GroupId, () => ReactNode> = {
    "bank-topup": () => (
      <Panel title="银行卡 · 充值" sub="立即生效" explain="App 充值页的银行卡支付。关闭和调整单笔上限都立即生效。">
        <PendingNotices items={topupItems} disabled={busy} />
        <ConfigList label="银行卡 · 充值">
          <ConfigRow id="d8-row-topup-switch" name="银行卡充值" effect="App 充值页不再显示银行卡支付。已在付款的不受影响，订单付款也不受影响。"
            value={<SourceValue src={topupSrc}>{() => <ShownTag value={topupSwitch ?? "na"} />}</SourceValue>}
            action={can("finance_d1_channel_manage") && vietQrChannel ? <RowAction label={vietQrChannel.enabled ? "关闭" : "开启"} disabledReason={d1Locked(`/topup/channels/${encodeURIComponent(vietQrChannel.code)}/enabled`)} onClick={() => openTopupToggle(vietQrChannel)} /> : undefined} />
          <ConfigRow name="收款服务" what="银行卡充值和订单付款用的收款服务商，按部署配置。" value={providerValue(bankRow?.deposit.readiness.state === "KNOWN" ? bankRow.deposit.readiness.value ? "ready" : "notReady" : null)} />
          {topupSrc.state === "ready" && topupSrc.data.channels
            .filter(channel => ["vietqr", "hdpay"].includes(channel.code) && channel.maxAmountValue !== null)
            .map(channel => <ConfigRow key={channel.code} name={`${channel.id}单笔上限`} what="这个通道一笔充值的上限" when="确认后立即生效，只影响新交易"
              value={`${channel.maxAmountValue?.toLocaleString("en-US")} USD`}
              action={can("finance_d1_channel_manage") ? <RowAction label="调整" disabledReason={d1Locked(`/topup/channels/${encodeURIComponent(channel.code)}/max-amount`)} onClick={() => updateChannelMax(channel)} /> : undefined} />)}
          <ConfigRow id="d8-row-topup-limit" name="单笔上限" when="只对之后的新付款单生效，已下的付款单按原上限。"
            value={<SourceValue src={vietQrSrc}>{(data) => amount(data.config.perTxLimitUsd)}</SourceValue>}
            action={can("finance_d1_bank_config_manage") && vietQrSrc.state === "ready" ? <RowAction label="调整" disabledReason={d1Locked("/vietqr/config")} onClick={() => openPerTxLimit(vietQrSrc.data.config)} /> : undefined} />
          <ConfigRow name="最低充值金额" note="在「银行卡 · 订单付款」的付款费用里设置，和 USDT 充值规则无关。"
            value={<SourceValue src={purchaseSrc}>{() => bankFee ? amount(bankFee.minTopupPrincipal) : <StatusTag tone="warn">未配置</StatusTag>}</SourceValue>}
            action={can("finance_d1_fx_manage") ? jumpLink("bank-order", "去调整 →") : undefined} />
          <ConfigRow name="买入价" what="基准价 ×（1 + 买入点差），取整到十位。在「汇率设置」修改。"
            value={<SourceValue src={buyQuoteSrc}>{(data) => num(data.quoteRateVndPerUsdt) + " ₫/USDT"}</SourceValue>}
            action={fxLink("去汇率设置 →")} />
        </ConfigList>
      </Panel>
    ),
    "bank-withdraw": () => {
      const canEdit = can("finance_d7_manage");
      const canToggle = can("finance_d7_channel_toggle");
      const bankOperatorRow = (
        <ConfigRow name="银行卡提现" effect="关闭立即生效；开启要另一位超级管理员批准。关掉后不能新报价、不能首次提交，已提交还没派发的单停在派发前。"
          note={bankWithdraw ? undefined : NA_SWITCH} value={contextualField(bankRow?.withdrawal.operatorSwitch, value => <ShownTag value={switchValue(value)} />)}
          sub={bankPending ? "待审批：拟开启" : undefined}
          action={bankWithdraw && canToggle && (bankWithdraw.enabled || canProposeBankWithdrawalEnable(authorities))
            ? <RowAction label={bankWithdraw.enabled ? "关闭" : "开启"} disabledReason={bankPending ? "已有开启申请等批准，批准、驳回或撤回后才能再提交" : operatorLock(true)}
                onClick={() => openBankSwitch(true, bankWithdraw)} /> : undefined} />
      );
      return (
        <Panel title="银行卡 · 提现" sub={manageAny ? "关闭和收紧立即生效 · 开启和放宽要审批" : undefined}
          explain="8 项一起修改，只要有一项放宽，整组走审批。每项是什么、显示在哪，看名称旁的提示。"
          actions={canEdit && d7Data ? <RowAction label="修改参数" disabledReason={d7Controls?.editBlock} onClick={d7Controls?.openEditor} /> : undefined}>
          <PendingNotices items={[...operatorItems.filter(item => item.record?.commandOrigin?.bankOperator === "withdrawal"), ...bankProposalItems]}
            concluded={bankConclusion ? [bankConclusion] : undefined} disabled={busy} />
          <FundRecoveryPanel rows={recovery} settled={d7Controls?.settled} onDismissSettled={d7Controls?.dismissSettled}
            link={canAudit ? <Link className="rd-link" href="/platform/audit">到操作记录与审批核对</Link> : undefined} />
          {d7Controls?.approvalNotices}
          {/* D8-UI: B208 只返回审批编号和拟改值，发起人及提交时间需要通过可见票据详情接入。 */}
          {bankPending && (
            <Notice tone="warn">
              {"审批单 " + bankPending.id}
              <div className="d-proposal"><Facts><Fact k="银行卡提现"><Change from="关" to="开" /></Fact><Fact k="谁能批准">另一位有审批权限和银行卡提现开关权限的超级管理员</Fact></Facts></div>
              {canAudit && <Link className="rd-link" href="/platform/audit?domain=D&tab=pending">到操作记录与审批查看</Link>}
            </Notice>
          )}
          {!d7Data && <ConfigList label="银行卡 · 提现">{bankOperatorRow}</ConfigList>}
          {d7Src.state === "failed" ? <BlockState state="error" title="提现参数加载失败" detail={d7Src.error} onRetry={d7Controls?.refresh} />
            : d7Src.state === "loading" ? <BlockState state="loading" title="正在加载…" />
              : d7Data && <>
                <ConfigList label="银行卡 · 提现">
                  {bankOperatorRow}
                  <ConfigRow name="银行打款" note={hdpayNotReady ? "已放行的提现暂时不会发给打款方。参数还能修改。" : "「已配置」只表示银行打款配置已齐全，不代表打款一定到账。"}
                    value={!d7Data.providerStatusAvailable ? <StatusTag tone="danger">读取失败</StatusTag> : d7Data.providerReady ? <StatusTag tone="ok">已配置</StatusTag> : <StatusTag tone="warn">设置不可用</StatusTag>}
                    sub={hdpayNotReady ? "用户现在不能发起新的银行卡提现。请联系值班人员检查商户设置和服务状态。" : undefined} />
                </ConfigList>
                <div className="d8-subgrid">
                  <div>
                    <h3 className="d8-subhead">卖出报价</h3>
                    <ConfigList label="卖出报价">
                      <ConfigRow name="卖出点差" {...PAYOUT_VND_HELP.sellSpreadPct} value={pct(d7Data.sellSpreadPct)} />
                      <ConfigRow name="提现报价有效期" {...PAYOUT_VND_HELP.quoteTtlMinWithdraw} value={num(d7Data.quoteTtlMinWithdraw) + " 分钟"} />
                      <ConfigRow name="重报价偏差阈值" {...PAYOUT_VND_HELP.requoteTolerancePct} value={pct(d7Data.requoteTolerancePct)} sub="当前不起作用" />
                    </ConfigList>
                  </div>
                  <div>
                    <h3 className="d8-subhead">手续费与限额</h3>
                    <ConfigList label="手续费与限额">
                      <ConfigRow name="提现费率" {...PAYOUT_VND_HELP.feeRatePct} value={pct(d7Data.feeRatePct)} />
                      <ConfigRow name="最低手续费" {...PAYOUT_VND_HELP.feeMinUsd} value={amount(d7Data.feeMinUsd)} />
                      <ConfigRow name="手续费封顶" {...PAYOUT_VND_HELP.feeMaxUsd} value={amount(d7Data.feeMaxUsd)} />
                      <ConfigRow name="单笔最低金额" {...PAYOUT_VND_HELP.minAmountUsd} value={amount(d7Data.minAmountUsd)} />
                      <ConfigRow name="单笔最高金额" {...PAYOUT_VND_HELP.maxAmountUsd} value={amount(d7Data.maxAmountUsd)} />
                    </ConfigList>
                  </div>
                </div>
                <PriceRow config={d7Data} />
                {manageAny && reach("/finance/params", "finance_d5_read") && <div className="d8-exit"><span>提现次数、比例和到账时效在「提现规则」里设置。</span><Link className="rd-link" href="/finance/params">去提现规则 →</Link></div>}
                <Fold title="生效时间与来源" summary={`${formatBusinessTimeCompact(d7Data.effectiveAt, "—")}（${businessZone().label}）生效`} inset>
                  <ConfigList label="生效时间与来源">
                    <ConfigRow name="基准价" what="越南盾基准汇率" when="跟随「汇率设置」" value={num(d7Data.baseRateVndPerUsdt) + " ₫/USDT"} action={manageAny ? fxLink("去修改 →") : undefined} />
                    <ConfigRow name="买入点差" what="买入价比基准价高多少" when="跟随「汇率设置」" value={pct(d7Data.buySpreadPct)} action={manageAny ? fxLink("去修改 →") : undefined} />
                    <ConfigRow name="最近操作者" value={<AdminIdentityInline identity={d7Data.lastUpdatedByIdentity} fallback={d7Data.lastUpdatedBy || "—"} />} />
                  </ConfigList>
                  {reach("/finance/withdrawals", "finance_d2_read") && <Link className="rd-link" href="/finance/withdrawals" prefetch={false}
                    onClick={d7Controls?.guardLink("/finance/withdrawals")}>去提现审核 →</Link>}
                </Fold>
              </>}
        </Panel>
      );
    },
    "bank-order": () => {
      return (
        <Panel title="银行卡 · 订单付款" sub="立即生效" explain="买设备时用银行卡付款。关闭和改费用都立即生效。">
          <PendingNotices items={[...operatorItems.filter(item => item.record?.commandOrigin?.bankOperator === "order"), ...feeItems]} disabled={busy} />
          <ConfigList label="银行卡 · 订单付款">
            <ConfigRow id="d8-row-order-switch" name="订单银行卡付款" effect={bankOrder ? "关闭和开启都立即生效。关掉后四类购买不显示银行卡，不能新报价、新建付款单；已建的付款单在期限内照常付款。" : undefined}
              note={bankOrder ? undefined : NA_SWITCH} value={contextualField(bankRow?.orderPayment.operatorSwitch, value => <ShownTag value={switchValue(value)} />)}
              sub={bankOrder ? "通道总览：" + ord.label : undefined}
              action={bankOrder && manageCregis ? <RowAction label={bankOrder.enabled ? "关闭" : "开启"} disabledReason={operatorLock(false)} onClick={() => openBankSwitch(false, bankOrder)} /> : undefined} />
            <ConfigRow name="收款服务" what="银行卡充值和订单付款用的收款服务商，按部署配置。" value={providerValue(bankRow?.orderPayment.readiness.state === "KNOWN" ? bankRow.orderPayment.readiness.value ? "ready" : "notReady" : null)} />
            <ConfigRow id="d8-row-order-fees" name="银行卡付款费用" what="按手续费收取，不收网络费，不需要支付密码。"
              value={<SourceValue src={purchaseSrc}>{() => bankFee ? "手续费比例 " + ratePct(bankFee.channelFeeRatePct ?? "0") + " · 每笔固定费 " + amount(bankFee.channelFeeFixed ?? "0") + " · 最低充值金额 " + amount(bankFee.minTopupPrincipal) : <StatusTag tone="warn">未配置</StatusTag>}</SourceValue>}
              sub={bankFeeMissing ? "用户付款时看不到" : undefined}
              action={purchase && can("finance_d1_fx_manage") ? <RowAction label="调整" disabledReason={feeLocked} onClick={() => { const row = purchase.channels.find((item) => item.paymentMethod === "HDPAY_BANK"); if (row) openFeeEdit(purchase, row); }} /> : undefined} />
          </ConfigList>
        </Panel>
      );
    },
    "usdt-switches": () => (
      <Panel title="USDT · 收款与出款开关" sub="另一位管理员复核后生效"
        explain={<><p>BEP20、ERC20 各有一个充值开关，选目标状态后提交审批，另一位管理员复核后生效。关闭一条网络会停止这条网的地址分配、链上直付新下单和自动入账，原交易继续核验，其他网络不受影响。TRC20 通道暂未开放，开关开着时只能关闭。</p><p>全局链上出款总闸是三条网共用的出款上限。BEP20、ERC20 分别是否允许提现，在「USDT · 提现」设置。</p></>}>
        <PendingNotices items={cregisItems} disabled={busy} />
        {cregisSrc.state === "failed" && <BlockState state="error" title="USDT 资金状态加载失败" detail={cregisSrc.error} onRetry={retryCregis} />}
        <ConfigList label="USDT · 收款与出款开关">
          {NETS.map((net) => {
            const trc = net === "TRC20";
            const shown = depShown(net);
            const review = reviews.find((item) => item.obj === net + " 充值");
            const row = depositNetwork(net);
            const emergencyReason = depositEmergencyReason(net);
            const restoring = !trc && (globalPaused || !!emergencyReason && row?.depositEnabled === false);
            const action = row && gateWritable && manageCregis && (!trc || row.depositEnabled)
              ? <RowAction label={restoring ? "申请恢复" : row.depositEnabled ? "关闭" : "开启"}
                  disabledReason={review ? "待另一位管理员复核" : cregisCommandBlock("/cregis/switch-cases")}
                  onClick={() => openCregisDeposit(row, restoring)} /> : undefined;
            const subs = [review ? "有申请待复核" : "", trc && row ? row.depositEnabled ? "只能关闭" : "不能开启" : ""].filter(Boolean).join(" · ");
            const avail = row ? "实际开放情况：" + depositAvailability(row) : null;
            return <ConfigRow key={net} id={"d8-row-cregis-" + net} name={net + " 充值"} note={shown === "na" ? NA_SWITCH : undefined}
              value={<span className="d8-value-line"><ShownTag value={shown} />{(avail || emergencyReason) && <span className="d8-now">{[avail, emergencyReason].filter(Boolean).join(" · ")}</span>}</span>}
              sub={subs || (trc && !cregis ? "客户端未开放" : undefined)} action={action} />;
          })}
          {/* 紧停原理由和出款总闸一样放进名称旁提示的「备注」。 */}
          <ConfigRow name="地址分配" note={addrShown === "na" ? NA_SWITCH : addrShown === "killed" ? gateReason("assignEmergencyReason") : undefined} value={<ShownTag value={addrShown} />} />
          <ConfigRow name="自动入账" note={creditShown === "na" ? NA_SWITCH : creditShown === "killed" ? gateReason("creditEmergencyReason") : undefined} value={<ShownTag value={creditShown} />} />
          <ConfigRow id="d8-row-cregis-payout" name="全局链上出款总闸" what="三条网共用的链上出款上限" when="另一位管理员复核后生效"
            effect="不会直接放行任何提现；开启后仍须满足收款服务、对账、风险和单笔审核条件。不恢复充值，也不修改分网络提现许可"
            note={payoutValue === undefined ? payoutShown === "na" ? NA_SWITCH : undefined
              : payoutValue ? "链上出款能力已启用，提现仍须通过原有资格、审核与链上确认" : payoutEmergencyReason ?? "链上出款开关已关闭；开启须由另一位管理员复核"}
            value={<ShownTag value={payoutShown} />}
            action={gateWritable && manageCregis && gatePayout !== "na"
              ? <RowAction label={gatePayout === "on" ? "关闭" : globalPaused || payoutEmergencyReason ? "申请恢复" : "开启"}
                  disabledReason={reviews.some(item => item.obj === "全局链上出款总闸") ? "待另一位管理员复核" : cregisCommandBlock("/cregis/switch-cases")}
                  onClick={openCregisPayout} /> : undefined} />
          {/* 「暂停原因」沿用现有说明；两种风控码不分开写（协调人定）。 */}
          {riskOff.length > 0 && <ConfigRow name="暂停原因" value={<StatusTag tone="warn">风控暂停</StatusTag>} sub={availabilityText("RISK_HOLD")} />}
        </ConfigList>
        {reviews.length > 0 && (
          <Fold title="待复核申请" summary={reviews.length + " 个申请待复核"} inset defaultOpen alert>
            {reviews.map((item) => (
              <div key={item.id} className="d8-pending">
                <div className="d8-pending-main">
                  <span><b>{item.id}</b>{" · 改成 " + item.obj + " " + item.from + " → " + item.to}</span>
                  <span className="d8-pending-why">发起人 <AdminIdentityInline identity={item.byIdentity} fallback={item.by} />{item.mine ? "（你）" : ""}{" · " + item.at + "（北京时间） · 发起理由：" + item.reason}</span>
                </div>
                <div className="d8-pending-acts">
                  {item.mine ? <span className="d8-weak">等另一位管理员复核</span> : manageCregis && <><RowAction label="复核通过" variant="primary" disabledReason={item.trc20Enable ? "TRC20 客户端未开放"
                    : item.stale ? "配置版本已变，请拒绝后重新申请" : cregisCommandBlock(`/cregis/switch-cases/${item.id}/decision`)}
                    onClick={() => decideCregis(item, "APPROVE")} />
                    <MoreMenu label="更多操作" items={[{ key: "reject", label: "拒绝", danger: true, disabledReason: cregisCommandBlock(`/cregis/switch-cases/${item.id}/decision`),
                      onSelect: () => decideCregis(item, "REJECT") }]} /></>}
                </div>
              </div>
            ))}
          </Fold>
        )}
      </Panel>
    ),
    "usdt-deposit": () => (
      <Panel title="USDT · 充值规则" sub="超级管理员批准后生效"
        explain={<><p>三个网络共用这三项。最低充值额固定 0.01 USDT，不能修改；手续费和确认数一起提交审批。TRC20 客户端未开放。</p><p>超级管理员批准后生效，超级管理员发起的由另一位超级管理员批准。批准前当前规则不变。已发现的交易保留原规则。未入账交易仍须满足环境安全确认数下限，TRC20 还须通过固化区块核验。</p>{policy && <p>{"现在生效的是第 " + policy.version + " 版。"}</p>}</>}
        actions={depositControls?.canSubmit ? <RowAction label="调整" disabledReason={depositControls.pending ? "已有提案待核实，请先查询原提案。" : policySrc.state === "ready" ? busyReason : "规则没读到，刷新后再试"} onClick={depositControls.openEditor} /> : undefined}>
        {depositControls?.recovery}
        {policySrc.state === "failed" ? <BlockState state="error" title="充值规则加载失败" detail={policySrc.error} onRetry={depositControls?.refresh} />
          : policySrc.state === "loading" ? <BlockState state="loading" title="正在加载…" />
            : policy && <ConfigList label="USDT · 充值规则">
              <ConfigRow id="d8-row-deposit-minimum" name="最低充值金额" what="USDT 充值的最低金额" when="固定，不能修改" where="App 充值页 › USDT 链上「最低充值」" effect="低于 0.01 USDT 的转入按粉尘自动结案，不入账" value={amount(policy.minDepositUsdt)} />
              <ConfigRow id="d8-row-deposit-fee" name="固定手续费" what="USDT 充值每笔扣的手续费" when="超级管理员批准后生效" where="App 充值页 › USDT 链上「手续费」" effect="改成 0.005：每笔到账少入 0.005 USDT" value={amount(policy.feeUsdt)} />
              <ConfigRow id="d8-row-deposit-confirmations" name="链上确认数" what="到账前要等的区块确认数" when="超级管理员批准后生效" where="App 充值页 › USDT 链上「确认数」" effect="调大：到账更慢" value={policy.confirmations + " 次"} />
            </ConfigList>}
      </Panel>
    ),
    "usdt-withdraw": () => (
      <Panel title="USDT · 提现" sub={manageAny ? "收紧立即生效 · 放宽要审批" : undefined}
        explain="放宽在提交和批准时各查一次兑付覆盖率，低于红线或读不到可靠结果都会被拒。收紧不查，提交后立即生效。">
        {d5Controls?.recovery}
        {d5Src.state === "failed" ? <BlockState state="error" title="提现参数加载失败" detail={d5Src.error} onRetry={d5Controls?.refresh} />
          : d5Src.state === "loading" ? <BlockState state="loading" title="正在加载…" />
            : d5Data && <ConfigList label="USDT · 提现">
              {NETS.map((net) => {
                const trc = net === "TRC20";
                const state = withdrawNet(net)!;
                const on = state.configured;
                const value = !on ? <StatusTag tone="neutral" icon={PowerOff}>关</StatusTag>
                  : trc ? <StatusTag tone="warn">开 · 客户端未开放</StatusTag>
                    : state.usable === true ? <StatusTag tone="ok">开 · 用户能用</StatusTag>
                      : state.usable === undefined ? <StatusTag tone="neutral" icon={CircleHelp}>开 · 实际状态暂未知</StatusTag>
                        : <StatusTag tone="warn">开 · 用户现在用不了</StatusTag>;
                return <ConfigRow key={net} id={"d8-row-withdraw-" + net} name={net + " 提现"} {...D5_PARAM_HELP.networkEnabled} value={value}
                  sub={trc ? (on ? "只能关闭" : "客户端未开放，不能开启") : !trc && on && state.usable !== true ? state.reason : undefined}
                  action={can("finance_d5_fee_write") && !(trc && !on) ? <RowAction label={on ? "关闭" : "开启"} disabledReason={d5Controls?.editBlock("network")} onClick={() => d5Controls?.openEditor("network", "net." + netKey(net))} /> : undefined} />;
              })}
              <ConfigRow id="d8-row-withdraw-fees" name="网络确认费" {...D5_PARAM_HELP.networkConfirmFeeUsd}
                note={`默认 BEP20 ${D5_NETWORK_CONFIRM_FEE_DEFAULT.bep20} USDT、ERC20 ${D5_NETWORK_CONFIRM_FEE_DEFAULT.erc20} USDT，在调整抽屉里可以恢复默认。TRC20 客户端未开放，不能改`}
                value={NETS.map((net) => net + " " + amount(d5Data.networkConfirmFeeUsd[netKey(net)])).join(" · ")}
                action={can("finance_d5_fee_write") ? <RowAction label="调整" disabledReason={d5Controls?.editBlock("fee")} onClick={() => d5Controls?.openEditor("fee")} /> : undefined} />
              <ConfigRow id="d8-row-withdraw-offset" name="UVT 抵扣率" {...D5_PARAM_HELP.nexFeeOffsetRate} value={num(d5Data.nexFeeOffsetRate) + " USDT / UVT"}
                action={can("finance_d5_fee_write") ? <RowAction label="调整" disabledReason={d5Controls?.editBlock("nex")} onClick={() => d5Controls?.openEditor("nex")} /> : undefined} />
              <ConfigRow id="d8-row-withdraw-minimum" name="最低提现额" what="单笔链上提现的最低金额" when="调高立即生效，调低批准后生效；只影响新提现" where="App 和 H5 链上提现页的最低金额提示" effect="改成 25 后，25 USDT 起才符合最低金额要求"
                value={d5Data.minUsdt === 0 ? "不限制" : amount(d5Data.minUsdt)} action={can("finance_d5_daily_limit_write") ? <RowAction label="调整" disabledReason={d5Controls?.editBlock("minimum")} onClick={() => d5Controls?.openEditor("minimum")} /> : undefined} />
            </ConfigList>}
      </Panel>
    ),
    // 面板问号「跟随 USDT 充值」只在读到两类订单都走充值时写，读取失败不断言（TX-09，同总览列头）。
    "usdt-order": () => (
      <Panel title="USDT · 订单付款" explain={followsTopup ? FOLLOW_TIP : undefined}>
        <PendingNotices items={feeItems} disabled={busy} />
        <ConfigList label="付款路线">
          <ConfigRow name="普通订单" note="付款路线是部署设置，这里只读。" value={routeValue(deployment?.orderUsdtTopupEnabled)} />
          <ConfigRow name="三类购买" note="付款路线是部署设置，这里只读。" value={routeValue(deployment?.purchaseUsdtTopupEnabled)} sub="试用转正、以旧换新、保留旧机购机" />
        </ConfigList>
        <div className="d8-block">
          <h3 className="d8-subhead">付款手续费<Explain label="付款手续费的说明" content="只对之后走直付的新报价有效：已建的付款单按当时的费用不变；已报价还没建单的，要重新报价；路由开着时新订单不走直付。" side="bottom" align="start" />
            {policy && <span className="d8-subnote">{"最低充值金额跟着「USDT · 充值规则」：" + amount(policy.minDepositUsdt)}</span>}</h3>
          <ConfigList label="付款手续费">
            {NETS.map((net) => {
              const fee = payChannel(PAY_METHOD[net]);
              return <ConfigRow key={net} id={"d8-row-" + PAY_METHOD[net]} name={"USDT（" + net + "）"}
                value={<SourceValue src={purchaseSrc}>{() => fee ? "手续费比例 " + ratePct(fee.channelFeeRatePct ?? "0") + " · 每笔固定费 " + amount(fee.channelFeeFixed ?? "0") + " · 网络费 " + amount(fee.networkConfirmFeeUsdt ?? "0") : <StatusTag tone={net === "TRC20" ? "neutral" : "warn"}>未配置</StatusTag>}</SourceValue>}
                sub={net === "TRC20" ? "客户端未开放" : undefined}
                action={purchase && net !== "TRC20" && can("finance_d1_fx_manage") ? <RowAction label="调整" disabledReason={feeLocked} onClick={() => { const row = purchase.channels.find((item) => item.paymentMethod === PAY_METHOD[net]); if (row) openFeeEdit(purchase, row); }} /> : undefined} />;
            })}
          </ConfigList>
        </div>
      </Panel>
    ),
  };

  const anyOn = gateWritable && (networks?.some(row => row.depositEnabled) || gatePayout === "on"
    || switchValue(gate?.assignEnabled) === "on" || switchValue(gate?.creditEnabled) === "on");
  const killBar = d1 && current === "usdt" ? (
    <section className="rd-panel d8-kill" id="section-usdt-kill" aria-label="USDT 紧急停用">
      <div className="d8-kill-head">
        <span className="d8-kill-title">USDT 紧急停用</span>
        <Explain label="USDT 紧急停用的说明" content={killImpact} side="bottom" align="start" />
        <span className="d8-kill-spacer" />
        {(globalPaused || emergencyOff.length > 0) && manageCregis && jumpLink("usdt-switches", "去收款与出款开关 →")}
        {anyOn && manageCregis && <RowAction label="紧急停用 USDT" variant="danger-outline" size="md" disabledReason={cregisCommandBlock("/cregis/switches/emergency-off")} onClick={openCregisEmergency} />}
      </div>
      <div className="d8-kill-items">
        <span className="d8-kill-k">现在</span>
        {NETS.map((net) => <span key={net} className="d8-kill-item">{net} 充值 <KillItemTag value={depShown(net)} /></span>)}
        <span className="d8-kill-item">链上出款 <KillItemTag value={payoutShown} /></span>
        <span className="d8-kill-item">地址分配 <KillItemTag value={addrShown} /></span>
        <span className="d8-kill-item">自动入账 <KillItemTag value={creditShown} /></span>
      </div>
    </section>
  ) : null;

  const tabGroups = visibleGroups.filter((group) => group.tab === current);
  const navItems: SectionNavItem[] = tabGroups.map((group) => ({ id: group.id, label: group.label, alert: alerts[group.id] || undefined }));
  const tabLogs = current === "overview" ? [] : logs?.[current] ?? [];
  // 修改记录来自操作记录与审批：没有 A2 读权的人不显示（图板 34：只读角色没有修改记录）。
  const logFold = current !== "overview" && canAudit ? (
    <div id={"section-" + current + "-log"}>
      <Fold title="修改记录" summary={logs ? "最近 " + tabLogs.length + " 条" : NA}
        actions={<Link className="rd-link" href="/platform/audit?domain=D">去操作记录与审批 →</Link>}>
        {logsSrc.state === "failed" ? <BlockState state="error" title="修改记录加载失败" detail={logsSrc.error} onRetry={retryLogs} />
        : !logs ? <p className="d8-weak">系统暂未提供这一组的修改记录。</p> : (
          <Table label="修改记录" density="compact">
            <colgroup><col style={{ width: "16%" }} /><col style={{ width: "52%" }} /><col style={{ width: "16%" }} /><col style={{ width: "16%" }} /></colgroup>
            <thead><tr><Th>时间（北京时间）</Th><Th>内容</Th><Th>操作者</Th><Th>状态</Th></tr></thead>
            <tbody>{tabLogs.map((row) => (
              <tr key={row.id}><Td>{row.at}</Td><Td><span className="d8-log-what">{row.what}</span><span className="d8-cell-sub">{"理由：" + row.why}</span></Td><Td><AdminIdentityCell identity={row.whoIdentity} fallback={row.who} /></Td><Td><StatusTag tone={row.tone}>{row.status}</StatusTag></Td></tr>
            ))}</tbody>
          </Table>
        )}
      </Fold>
    </div>
  ) : null;

  const j1Row = can("emergency_j1_read");
  const deployRows: [string, ReactNode][] = [
    ["Cregis 接入模式", contextualField(deployment?.cregisMode, value => value)],
    ["普通订单充值路由", contextualField(deployment?.orderUsdtTopupEnabled, value => <ShownTag value={switchValue(value)} />)],
    ["三类购买充值路由", contextualField(deployment?.purchaseUsdtTopupEnabled, value => <ShownTag value={switchValue(value)} />)],
    ["链上出款许可", contextualField(deployment?.publicPayoutEnabled, value => <ShownTag value={switchValue(value)} />)],
  ];
  // HDPay 已停用：只在部署仍选 HDPay 收款时列它的接入模式，免得被当成在用的通道。
  if (deployment?.bankPayInProvider?.state === "KNOWN" && deployment.bankPayInProvider.value === "HDPAY") deployRows.push(["HDPay 接入模式", contextualField(deployment.hdPayMode, value => value)]);

  return (
    <>
      <PageHeader pageId="D8" title="通道管理" summary="设置银行卡和 USDT 的充值、提现、订单付款通道。"
        meta={<span className="rd-toolbar"><span>{readAt} 加载（{businessZone().label}）<Explain label="数据时间说明" content="打开和点「刷新」时各数据源一起加载，不自动刷新；某一块读不到时在那一块重试。" /></span>
          <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} data-d8-refresh="" onClick={() => requestPageRefresh(refresh)}>刷新</Button></span>}
        readOnly={manageAny ? undefined : `你只能查看；修改需要「${permName("finance_d1_channel_manage")}」等权限`} />
      {noticeBlock}
      <PageTabs ids={tabIds} label="通道管理内容" value={current} onChange={select}
        items={tabs.map((value) => ({ value, label: TAB_NAME[value], count: value === "overview" || tabCount(value) === 0 ? undefined : tabCount(value), countTone: "warn" as const }))} />
      <div {...tabIds.panel(current)} className="d8-tabpanel">
        {current === "overview" ? <>
          <Panel title="通道总览" flush explain="每格第一行是用户现在能不能用，第二行是开关值和原因；点格子打开对应页签和分组。">
            {overviewSrc.state === "failed" && <BlockState state="error" title="通道总览加载失败" detail={overviewSrc.error} onRetry={retryOverview} />}
            <Table label="通道总览" className="d8-overview">
              <colgroup><col style={{ width: "16%" }} /><col style={{ width: "22%" }} /><col style={{ width: "36%" }} /><col style={{ width: "26%" }} /></colgroup>
              <thead><tr><Th>通道</Th><Th icon={ArrowDownToLine}>充值</Th><Th icon={ArrowUpFromLine}>提现</Th><Th icon={ShoppingCart}>订单付款{followsTopup && <Explain label="订单付款的说明" content={FOLLOW_ORDER_TIP} />}</Th></tr></thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.name}>
                    <Td><span className="d8-rowname">{row.name}</span></Td>
                    {row.cells.map((cell, index) => <Td key={index}><OverviewCell cell={cell} onJump={setJump} /></Td>)}
                  </tr>
                ))}
              </tbody>
            </Table>
          </Panel>
          <div id="section-related">
            <Fold title="相关开关" summary={(j1Row ? "提现总开关 " + (j1?.state === "KNOWN" ? (j1.value ? "开" : "关") : overviewSrc.state === "failed" || j1?.state === "READ_FAILED" ? "读取失败" : NA) + " · " : "") + `${deployRows.length + 1} 项部署设置`} explain="部署设置，这里只读。">
              <ConfigList label="相关开关">
                {j1Row && <ConfigRow name="提现总开关" effect="关掉后不能发起新提现，还没交给打款服务的单暂停；已交出去的照常核对。" value={contextualField(j1, value => <ShownTag value={switchValue(value)} />)}
                  action={reach("/emergency/kill-switch", "emergency_j1_read") ? <Link className="rd-link" href="/emergency/kill-switch">去紧急停用开关 →</Link> : undefined} />}
                <ConfigRow name="银行卡收款服务（充值、订单付款）" value={providerValue(null)} />
                {deployRows.map(([name, value]) => <ConfigRow key={name} name={name} value={value ?? <StatusTag tone="neutral" icon={CircleHelp}>{NA}</StatusTag>} />)}
              </ConfigList>
            </Fold>
          </div>
        </> : <>
          {killBar}
          {tabGroups.length >= 3
            ? <GroupLayout items={navItems}>{tabGroups.map((group) => <div key={group.id} id={"section-" + group.id}>{groupBody[group.id]()}</div>)}{logFold}</GroupLayout>
            : <div className="rd-config-groups d8-groups">{tabGroups.map((group) => <div key={group.id} id={"section-" + group.id}>{groupBody[group.id]()}</div>)}{logFold}</div>}
        </>}
      </div>
    </>
  );
}

function GroupLayout({ items, children }: { items: SectionNavItem[]; children: ReactNode }) {
  const nav = useSectionNav(items, { restoreKey: items.map((item) => item.id).join("|") });
  return (
    <div className="rd-config-layout">
      <div className="rd-config-grid">
        <div className="rd-config-rail"><SectionNav label="本页分组" items={items} nav={nav} /></div>
        <div className="rd-config-groups">{children}</div>
      </div>
    </div>
  );
}

function PriceRow({ config }: { config: PayoutVndConfig }) {
  const rates = derivePayoutVndRates(config);
  const item = (name: string, tip: string, value: bigint) => (
    <div><span className="d8-price-k">{name}<Explain label={name + "的说明"} content={tip} /></span><span className="d8-price-v">{vndText(value) + " ₫/USDT"}</span></div>
  );
  return (
    <div className="d8-price-row">
      {item("买入价", "基准价 ×（1 + 买入点差），取整到十位。在「汇率设置」修改。", rates.buy)}
      {item("卖出价", "基准价 ×（1 − 卖出点差），和用户拿到的报价一致，不取整。", rates.sell)}
      {item("买卖价差", "买入价 − 卖出价", rates.spread)}
    </div>
  );
}

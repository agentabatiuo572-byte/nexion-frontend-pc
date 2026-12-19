"use client";

import { useListSize, usePagerSnapshot } from "@/app/components/rd/use-list-size";
import { GIFT_CODE_TRIAL_NAME, isGiftCodeTrial } from "@/lib/admin/device-source";
import { customerPhoneDisplay } from "@/lib/admin/customer-phone";
import { useCustomerPhoneAccess } from "@/lib/admin/customer-phone-access";
import { mAnnotationObject, mConversationObject, sharedWriteBody } from "@/lib/admin/m-shared-write-recovery";
import { nexGridBrandText } from "@/lib/admin/brand-copy";
import { userNicknameText} from "@/lib/admin/brand-copy";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useM1SectionRead } from "./m1-refresh";
import { usePathname, useSearchParams } from "next/navigation";
import { useReach } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { supportEnhancements, type SupportProfile, type SupportGroup, type SupportFinanceFieldStatus } from "@/lib/admin/m-support-enhancements";
import { perfText } from "./perf-view";
import { ownerLabel } from "./hd-ui";
import { PERFORMANCE_UPDATE_NOTE } from "@/lib/admin/support-freshness";
import { profilePerf } from "./perf-wiring";
import { supportClient, SupportClientError, isSupportFundDenial, isSupportScopeDenial, isSupportSessionExpired, supportCustomerNotFound, type SupportMaintenanceHistory } from "@/lib/admin/m-support-client";
import { displayAdminError, displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { businessClock, businessDay, businessListTime, businessOffsetMinutes, businessZone, formatBusinessTimeCompact, parseBusinessTime } from "@/lib/admin/business-time";
import { Icon, Modal } from "../design-kit";
import type { SupportCustomerStatistics } from "@/lib/admin/support-analytics-client";
import type { MCtx } from "./types";
import type { SessionConvo, SupportTicket } from "./data";
import { formatD4Subtype } from "@/lib/admin/d4-ledger-display";
import { SupportAvatar, customerAvatarPath, advisorAvatarPath } from "./support-avatar";
import { compactSupportBoardValue } from "./support-leaderboard";
import { AdminIdentityInline, ListTime, BlockState, Button, Explain, Fact, Facts, Field, Fold, IconButton, Input, IrreversibleTag, Notice, Pager, RecordList, SearchSelect, Select, StatusTag, Table, TableMessage, Td, Textarea, Th, Timeline, Tr, type SearchOption } from "@/app/components/rd";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { WITHDRAWAL_STAGE_LABEL, fundReasonText, withdrawalStageTone, type FundReasonCode, type SupportFundCurrencySummary, type SupportFundSummary, type WithdrawalStage } from "@/lib/admin/support-funds";
import { OrderNo, STAGE_ICON, depositTone, flowStatusLabel, flowStatusLabels, sumEquals } from "./support-fund-parts";
import { M3GiftCodes } from "./m3-gift-codes";
import { useM3GiftCodes } from "./use-m3-gift-codes";
import "./m3-customer-profile.css";
import { ROBOT_LABEL, ROBOT_WRITE_BLOCKED, RobotAdminLink } from "../c7/robot-badge";

/** 机器人客户在这里不能办的账户级操作（PRD §6.5，画板 15c②）。 */
const ROBOT_ACCOUNT_NOTE = "重置密码、冻结和恢复账户、资金调整、转绑客服、解除支付安全锁定都不可用；标签和内部备注照常可用。";
import { PaymentSecurityBlock } from "@/app/components/payment-security/payment-security-block";
import { PaymentSecurityDetail, type PaymentSecurityFrame } from "@/app/components/payment-security/payment-security-card";
import { paymentSecurityPorts } from "@/lib/admin/payment-password-client";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import { amountDisplay } from "@/lib/format";
import { COUNT_LABELS, CountsExplain, CountsFailed, CountsNotice, CountsRetryButton, InviterValue, countText, useCountsRetryFocus, type CountsView } from "@/app/components/invitation/invitation-view";
import { ASSIGNMENT_SOURCE_LABELS, type SupportAssignmentSource } from "@/lib/admin/support-advisor-contract";
import { INVITATION_REREAD_BLOCK, inviterDetailView, supportCountsView, supportLevels } from "@/app/components/invitation/wiring";

const statusText = { READY: "已加载", UNKNOWN: "未知", FORBIDDEN: "无权限", ERROR: "加载失败" };
function asRows<T extends Record<string, unknown>>(value: T[] | undefined): T[];
function asRows(value: unknown): Record<string, unknown>[];
function asRows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(v => v && typeof v === "object") : [];
}
const EMPTY = "—";
const show = (value: unknown): string => value == null || value === "" || value === "-" ? EMPTY : typeof value === "boolean" ? value ? "是" : "否" : typeof value === "string" || typeof value === "number" ? String(value) : EMPTY;
// M-12: compact stamps; the panel states once that times are Beijing time.
const dates = (value: unknown) => formatBusinessTimeCompact(value, EMPTY);
/** 最新一次读取失败、这一组还留着上次读到的数据时写这句（ST-36）。时间用这一组自己的读取时间，写到分钟。 */
const staleText = (group: SupportGroup) => `以下是 ${dates(group.evaluatedAt)}（${businessZone().label}）的数据，刷新失败`;
/** 右栏只有 276 宽：时间写短（今天只写时分，别的日子写月-日 时分），时区放进问号，整句一行（R27）。 */
const staleTextShort = (group: SupportGroup) => {
  const time = businessListTime(group.evaluatedAt);
  return `以下是 ${time.iso && time.full.startsWith(businessDay()) ? businessClock(Date.parse(time.iso)) : time.short} 的数据，刷新失败`;
};
const labelState = (value: unknown) => ({ ACTIVE: "活跃", DORMANT: "沉睡", UNKNOWN: "未知", OPEN: "进行中", CLOSED: "已结束", RESOLVED: "已解决", TRANSFERRED: "已转交", BOUND: "已绑定", UNBOUND: "未绑定", ONLINE: "在网", OFFLINE: "离线", online: "在网", offline: "离线", unknown: "未知" }[String(value)] ?? "未知");
/** 日期框按业务时区算当天 0 点，全站时间口径一致。 */
const businessDayStart = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - businessOffsetMinutes() * 60000).toISOString();
const FLOW_KINDS: Record<string, string> = { DEPOSIT: "充值", WITHDRAWAL: "提现", ADJUSTMENT: "人工调整", ORDER_REFUND: "订单退款", TRIAL_BONUS_REVERSAL: "试用奖励冲回" };
const flowKindLabel = (value: unknown) => FLOW_KINDS[String(value)] ?? formatD4Subtype(value);
/** 「详细状态」43 项先分 4 组再细分（ST-68，boards 12）：只是排序，值和名字不变，接口仍只收一个原始状态。组名不和选项同名。 */
const FLOW_STATUS_GROUPS: readonly [string, readonly string[]][] = [
  ["进行中", ["CREATED", "PENDING", "CONFIRMING", "WAITING_CONFIRMATION", "OPEN", "SUBMITTED", "REVIEW_PENDING", "REVIEWING", "EXTENDED_HOLD", "DELAYED", "REVIEW_PASSED", "PENDING_CHAIN", "PROCESSING", "SENT", "CHAIN_SUBMITTED", "MANUAL_REVIEW", "UNSETTLED"]],
  ["成功和入账", ["CONFIRMED", "CREDITED", "PAID", "SUCCESS", "POSTED", "COMPLETED", "DELIVERED"]],
  ["失败、取消和退回", ["FAILED", "TX_FAILED", "ADDRESS_INVALID", "REVIEW_REJECTED", "REJECTED", "DECLINED", "EXPIRED", "CANCELLED", "REFUNDED", "RETURNED"]],
  ["冻结、异常和拒付", ["FROZEN", "TX_ORPHANED", "DEAD", "ABNORMAL", "CHARGEBACK", "DISPUTED", "CHARGEBACK_REVIEW", "CHARGEBACK_REFUNDED", "CHARGEBACK_RECOVERED", "CHARGEBACK_PARTIAL"]],
];
const FLOW_STATUS_OPTIONS: SearchOption[] = [{ value: "", label: "全部详细状态" }, ...FLOW_STATUS_GROUPS.flatMap(([group, codes]) => codes.map(value => ({ value, label: flowStatusLabels[value], group })))];
/** 右栏只有 276 宽：「—」下面那行弱字写短的原因，完整的句子在悬停和账户资金表的问号里（boards 05，F01）。 */
const SHORT_FUND_REASON: Record<string, string> = {
  HISTORY_SCOPE_UNVERIFIED: "早期记录还没核对完",
  DEPOSIT_CREDIT_ANOMALY: "有充值入账待核对",
  WITHDRAWAL_PRINCIPAL_ANOMALY: "有提现金额待核对",
  WITHDRAWAL_STAGE_UNKNOWN: "有提现单状态未知",
  WITHDRAWAL_SOURCE_UNMATCHED: "有到账记录待核对",
  WALLET_SOURCE_MISSING: "钱包记录暂时缺失",
  READ_FAILED: "没有加载出来",
};
/** fund-summary 一个币种里这几个叶字段都能用（READY，提现中还可以是 PARTIAL）。 */
const fundKnown = (row: SupportFundCurrencySummary | undefined, ...keys: string[]) => Boolean(row) && keys.every(key => row!.fieldStatuses[key] === "READY" || row!.fieldStatuses[key] === "PARTIAL");
const fundReasonOf = (row: SupportFundCurrencySummary | undefined, ...keys: string[]): FundReasonCode | undefined => keys.map(key => row?.reasons[key]).find(Boolean);
/** 流水里的金额：没有值写「—」（TX-31）。 */
const flowAmount = (value: unknown) => value == null || value === "" ? EMPTY : grouped(value);
// 绑定来源 (B8): only dedicated advisors, supervisors and the super admin see it; unknown values hide the row.
// Display only: thousands separators, backend-padded zeros dropped, at least 2 decimals (same as M1 statistics).
/** 金额按全站写法（amountDisplay）：千分位、去掉末尾 0、整数不写小数点；认不出的照原样写。 */
const grouped = (value: unknown) => /^-?\d+(?:\.\d+)?$/.test(String(value)) ? amountDisplay(String(value)) : show(value);
const USDT_TOTAL_FIELDS = new Set(["creditedDepositTotal", "successfulWithdrawalPrincipalTotal", "processingWithdrawalPrincipalTotal"]);
function financeAmount(row: Record<string, unknown>, key: string, status?: SupportFinanceFieldStatus) {
  if (status !== "READY" && status !== "PARTIAL") return EMPTY;
  const amount = grouped(row[key]);
  if (row.currency === "USDT" && USDT_TOTAL_FIELDS.has(key) && amount === "0" && status !== "READY") return EMPTY;
  return amount;
}
/** 客户资料是详情，不按列表上色，金额用内容色（VS-14）。 */
const statisticMoney = (value?: SupportCustomerStatistics["lifetime"][number]["deposits"], exact = false) => {
  const amount = value?.status === "AVAILABLE" || value?.status === "PARTIAL" ? value.confirmed : null;
  const display = exact ? amount == null ? EMPTY : grouped(amount) : compactSupportBoardValue(amount);
  return display !== "-" && display !== EMPTY && value?.status === "PARTIAL" ? <>{display}（部分统计）</> : display;
};
function Row({ label, value, numeric = false, title, mono = false, amount = false }: { label: ReactNode; value: unknown; numeric?: boolean | "count"; title?: string; /** 用户编码这类编号用等宽字体（TX-28）。 */ mono?: boolean; /** 金额按全站写法显示（PRD §5A）；算力等其他数值照原样。 */ amount?: boolean }) { return <div className="cvp-row"><span className="k">{label}</span><span className={mono ? "v m-user-code" : "v"} data-exact={title} aria-label={title} tabIndex={title ? 0 : undefined}>{numeric && compactSupportBoardValue(value, numeric === "count" ? "count" : "amount") === "-" ? EMPTY : amount ? grouped(value) : show(value)}</span></div>; }
function deviceCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function deviceCountText(value: unknown) {
  const count = compactSupportBoardValue(value, "count");
  return count === "-" ? EMPTY : `${count} 台`;
}

function measuredHashrate(value: unknown, hasDeviceState: boolean) {
  if (value == null && hasDeviceState) return "暂无实测数据";
  return compactSupportBoardValue(value) === "-" ? EMPTY : value;
}

// 两个资料入口共用服务端的当前统计，明细含历史且有分页。
function deviceReadout(data: Record<string, unknown>) {
  const statuses = data.fieldStatuses as Record<string, string> | undefined;
  const held = statuses?.heldCount === "READY" ? data.heldCount : null;
  const { enabledCount, deactivatedCount, noHeartbeatCount, observedOnlineCount, telemetryUnknownCount, registeredHashrates } = data;
  const heldText = deviceCountText(held);
  let online = deviceCountText(data.onlineCount);
  let states: string | undefined, registered: string | undefined;
  if (deviceCount(held) && deviceCount(enabledCount) && deviceCount(deactivatedCount) && enabledCount + deactivatedCount <= held) {
    const other = held - enabledCount - deactivatedCount;
    states = `启用 ${enabledCount} 台 · 停用 ${deactivatedCount} 台` + (other ? ` · 其他 ${other} 台` : "");
    if (data.onlineCount == null && deviceCount(observedOnlineCount) && deviceCount(telemetryUnknownCount)
        && deviceCount(noHeartbeatCount) && noHeartbeatCount <= enabledCount && noHeartbeatCount <= telemetryUnknownCount
        && observedOnlineCount + telemetryUnknownCount <= held) {
      const unknown = telemetryUnknownCount - noHeartbeatCount;
      const parts: string[] = [];
      if (observedOnlineCount || enabledCount > telemetryUnknownCount) parts.push(`已核实 ${observedOnlineCount} 台`);
      if (noHeartbeatCount) parts.push(`暂无心跳（${noHeartbeatCount} 台）`);
      if (unknown) parts.push(`连接不明（${unknown} 台）`);
      online = parts.join(" · ") || EMPTY;
    }
    if (Array.isArray(registeredHashrates)) {
      const parts: string[] = [];
      let missing = enabledCount;
      for (const { value, count } of asRows(registeredHashrates)) {
        if (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value) || !deviceCount(count) || !count) continue;
        missing -= count;
        parts.push(count === 1 ? value : `${value} × ${count} 台`);
      }
      if (missing > 0) parts.push(`未登记（${missing} 台）`);
      registered = missing < 0 ? EMPTY : parts.join("、") || "不适用";
    }
  }
  const rows = <div className="m3-device-readout">
    <Row label="持有设备" value={heldText}/>
    {states && <Row label="设备状态" value={states}/>}
    <Row label="在网设备" value={online}/>
    {registered && <Row label="登记算力" value={registered}/>}
    {statuses?.effectiveHashrateTotal
      ? <Row label="有效总算力" value={statuses.effectiveHashrateTotal === "READY" ? data.effectiveHashrateTotal : "暂无法确认"}/>
      : <Row label="实际总算力" value={measuredHashrate(data.hashrateTotal, !!states)}/>}
  </div>;
  return { heldText, online, rows, hasEffectiveTotal: !!statuses?.effectiveHashrateTotal };
}

const historicalDeviceStates = new Map([
  ["RECYCLED", "已回收"], ["RETIRED", "已退役"], ["REFUNDED", "已退款"],
  ["TRANSFERRED", "已转出"], ["UNBOUND", "已解绑"],
]);

function ProfileDevice({ row }: { row: Record<string, unknown> }) {
  const state = row.lifecycleState;
  // 历史设备已退出当前持有范围，仍按记录中的业务状态展示。
  const historical = state === "UNKNOWN" && typeof row.status === "string"
    ? historicalDeviceStates.get(row.status) : undefined;
  const status = state === "ENABLED" ? "已启用" : state === "DEACTIVATED" ? "已停用"
    : state === "PENDING_DEACTIVATION" ? "待停用" : state === "NOT_ACTIVATED" ? "未激活" : historical ?? "未知";
  const notApplicable = state === "DEACTIVATED" || state === "NOT_ACTIVATED" || !!historical;
  const noHeartbeat = state === "ENABLED" && row.heartbeatAt == null;
  const gift = isGiftCodeTrial(row.sourceChannel);
  const serial = gift ? `${GIFT_CODE_TRIAL_NAME} · ${show(row.instanceNo)}` : show(row.instanceNo);
  return <Fold inset title={<span className="m3-device-name">{show(row.name)}</span>} summary={<span className="m3-device-summary">{serial}</span>}
    closedReason={notApplicable ? <span className="m3-device-summary">{status} · {serial}</span> : undefined}>
    <div className="m3-device-readout">
      {gift && <Row label="来源" value={GIFT_CODE_TRIAL_NAME}/>}
      {state != null && <Row label="设备状态" value={status}/>}
      <Row label="在网情况" value={notApplicable ? "不适用" : noHeartbeat ? "暂无心跳" : labelState(row.runtimeStatus)}/>
      {state != null && <Row numeric label="登记算力" value={row.storedHashrate}/>}
      <Row label="实际算力" value={measuredHashrate(row.hashrate, state != null)}/>
      <Row numeric amount label="实际收益" value={row.dailyUsdt}/>
      <Row label="最近心跳" value={noHeartbeat ? "暂无心跳" : notApplicable && row.heartbeatAt == null ? "不适用" : dates(row.heartbeatAt)}/>
      <Row label="激活时间" value={dates(row.activatedAt)}/>
    </div>
  </Fold>;
}

/** 值是标签、链接、问号这类元素时用它（Row 只写文字和数）。 */
function NodeRow({ label, children }: { label: ReactNode; children: ReactNode }) { return <div className="cvp-row"><span className="k">{label}</span><span className="v">{children}</span></div>; }
/** 客户资料框里的一组：只展开入口对应的组，读取失败的组自己展开（DP-04、M11）。 */
/** 无权限的组不做成能点开的折叠：只有标题行和「· 无权限」，没有箭头和「详情」（ST-39，R04）。和折叠的标题行一个样子。 */
function DeniedRow({ title }: { title: string }) {
  return <div className="rd-fold m3-denied-row" data-inset=""><p><span className="rd-fold-title">{title}</span><span className="rd-fold-summary">· 无权限</span></p></div>;
}
function Group({ title, note, summary, open, onOpenChange, group, failed, retry, retrying, rereading, retryLabel, retryDetail, retryError, errorTitle, alertTone, warn, available, live, deniedInTitle, children }: { title: string; note?: string; summary: ReactNode; open: boolean; onOpenChange?: (open: boolean) => void; group?: SupportGroup; failed?: boolean; retry: () => void; retrying?: boolean; /** 旧数据那一行的「重试」正在重读：只留「重试中…」（ST-30、ST-31，R23）。 */ rereading?: boolean; retryLabel?: string; retryDetail?: string; retryError?: string; /** 整组读取失败时错误卡的标题，写「{对象}加载失败」（ST-34）。 */ errorTitle?: string; /** 标题行摘要的颜色：整组失败用红，和右栏、用户详情一致。 */ alertTone?: "warn" | "danger"; /** 组里有要注意的事（比如人数没读全）：默认展开，摘要用 warn 色（DP-04）。 */ warn?: boolean; available?: ReactNode; /** 一直挂着的读屏状态，放在组的最后（不占位置）。 */ live?: ReactNode; /** 无权限时整组换成只有标题行「· 无权限」的静态行（ST-39）。 */ deniedInTitle?: boolean; children: ReactNode }) {
  // 资料第一次就没读到时，失败由框顶的一张错误卡说，依赖资料的各组不再各写一遍「加载失败」（BUG-650）。
  if (!group && failed) return null;
  if (group?.status === "FORBIDDEN" && deniedInTitle) return <DeniedRow title={title} />;
  const status = retryError && group?.status !== "FORBIDDEN" ? "ERROR" : group?.status;
  // 重读失败但上次的数据还在：组顶一行橙黄字写明数据是哪次读到的，原因进问号，原值留着，这一组只有这一个「重试」（ST-36，R15）。
  const stale = retryError && group?.status === "READY" ? staleText(group) : undefined;
  const staleReading = Boolean(stale && rereading);
  return <Fold inset title={title} explain={note} summary={!status ? "正在加载…" : status === "READY" || staleReading ? summary : stale ? "刷新失败" : statusText[status]} alert={!staleReading && (status === "ERROR" || status === "READY" && !!warn)} alertTone={stale ? "warn" : alertTone} {...(onOpenChange ? { open, onOpenChange } : { defaultOpen: open })}>
    {stale && <p className="m3-profile-state" data-tone="warn" role={staleReading ? "status" : "alert"}>{!staleReading && <>{stale}<Explain label="刷新失败的原因" content={retryError} /></>}<CountsRetryButton onRetry={retry} retrying={staleReading} rereading={staleReading} /></p>}
    {available}
    {!stale && (!status ? <BlockState state="loading" compact title="正在加载…" /> : status !== "READY" &&
      <BlockState state={status === "ERROR" ? "error" : "empty"} compact title={status === "ERROR" && errorTitle ? errorTitle : statusText[status]} detail={retryError ?? retryDetail} retrying={retrying} retryLabel={retryLabel ?? `重新加载${title}`} onRetry={status === "ERROR" ? retry : undefined} />)}
    {group?.status === "READY" && children}
    {live}
  </Fold>;
}

type CustomerProfile = SupportProfile & { annotations: SupportGroup & { recoveredSystemTags?: unknown[] } };
type ProfileGroup = Exclude<keyof SupportProfile, "actions" | "statistics" | "performance">;
const profileRefreshGroups = ["identity", "statistics", "finance", "risk", "annotations", "service"] as const;
type ProfileReadErrors = Partial<Record<ProfileGroup | "statistics", string>>;
type ProfileReadIntent = ProfileGroup | "initial" | "refresh" | "statistics" | "annotation-write";
type AnnotationWrite = { scope: string; completeReadback?: () => void };

function isProfileGroup(intent: ProfileReadIntent): intent is ProfileGroup {
  return intent !== "initial" && intent !== "refresh" && intent !== "statistics" && intent !== "annotation-write";
}

function mergeProfileGroups(previous: CustomerProfile, next: SupportProfile, groups: readonly ProfileGroup[]): CustomerProfile {
  const updated: CustomerProfile = { ...previous, ...Object.fromEntries(groups.map(key => [key, next[key]])),
    statistics: next.statistics, finance: next.finance, performance: next.performance };
  if (groups.includes("identity") && next.identity.status === "READY") {
    // Identity reload also owns risk and system tags. Keep custom tags and notes unless requested.
    updated.risk = next.risk;
    const systemTags = next.annotations.data?.systemTags;
    if (Array.isArray(systemTags) && updated.annotations.status !== "FORBIDDEN") {
      updated.annotations = updated.annotations.data
        ? { ...updated.annotations, data: { ...updated.annotations.data, systemTags } }
        : { ...updated.annotations, recoveredSystemTags: systemTags };
    }
  } else if (groups.includes("annotations") && next.annotations.status !== "READY" && next.annotations.status !== "FORBIDDEN") {
    updated.annotations = { ...next.annotations, recoveredSystemTags: previous.annotations.recoveredSystemTags };
  }
  return updated;
}

// 撤域事件同步使会话详情和资料各路的请求戳失效，后到的拒绝不再通知。
export function invalidateProfileRead(ctx: MCtx, cause: unknown, page: "M1" | "M3", customerId: string, conversationNo?: string) {
  ctx.invalidateScope(conversationNo, customerId, { text: "你没有查看这位客户的权限", page });
  if (!supportCustomerNotFound(cause)) announcePermissionDenied({ silent: true });
}

export function M3CustomerProfile({ ctx, customerId, source, m1WriteBlock, onM1Refreshing, transferEntry = true, conversation, firstContactRobot = false, scopeVersion, onHistory, messageError, onRetryMessages, openRequest = 0, onShowLockedOperation, onFullProfileNavigate }: { ctx: MCtx; customerId: string; source: "M1" | "M3"; m1WriteBlock?: string; onM1Refreshing?: (reading: boolean) => void; transferEntry?: boolean; conversation?: SessionConvo; firstContactRobot?: boolean; scopeVersion?: number; onHistory?: (no: string) => void; messageError?: string; onRetryMessages: () => void; /** 每加一次打开一次全部资料：窄宽时入口在对话头的菜单里。 */ openRequest?: number; /** 标签和备注被原操作锁住时「去看原操作」的去处；不传就不显示这个按钮。 */ onShowLockedOperation?: () => void; onFullProfileNavigate?: () => void }) {
  const pathname = usePathname(), searchParams = useSearchParams();
  const reach = useReach();
  const session = useAdminAuth(s => s.session), epoch = useAdminAuth(s => s.authEpoch);
  const [profileRead, setProfileRead] = useState<{ scope: string; data: CustomerProfile } | null>(null);
  const [error, setError] = useState("");
  const [groupReadErrors, setGroupReadErrors] = useState<ProfileReadErrors>({});
  const [paymentWriteBusy, setPaymentWriteBusy] = useState(false);
  const [statisticsRetryError, setStatisticsRetryError] = useState("");
  // 只给界面用：标签或备注已保存、正在读回最新资料（R25）。
  const [readingBack, setReadingBack] = useState(false);
  const [paymentIdentity, setPaymentIdentity] = useState<{ scope: string; label: string } | null>(null);
  const [reload, setReload] = useState(0), [profileRetry, setProfileRetry] = useState(0), [view360, setView360] = useState(false);
  const deviceSize = useListSize(10, () => setDevicePage(1));
  const historySize = useListSize(5, () => setHistoryPage(1));
  const maintenanceSize = useListSize(10, () => setMaintenancePage(1));
  const [flowPageSize, setFlowPageSize] = useState(10);
  const [devicePage, setDevicePage] = useState(1), [flowPage, setFlowPage] = useState(1);
  const [deviceGroup, setDeviceGroup] = useState<(SupportGroup & { page: number; pageSize: number }) | null>(null), [flowGroup, setFlowGroup] = useState<(SupportGroup & { page: number; pageSize: number }) | null>(null);
  const [pageError, setPageError] = useState({ devices: "", flows: "" }), [pageRetry, setPageRetry] = useState(0);
  const [currency, setCurrency] = useState(""), [flowStatus, setFlowStatus] = useState(""), [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [tag, setTag] = useState(""), [note, setNote] = useState(""), [writing, setWriting] = useState(false), [writeError, setWriteError] = useState("");
  const [historyPage, setHistoryPage] = useState(1), [ticketPage, setTicketPage] = useState(1);
  const [maintenance, setMaintenance] = useState<SupportMaintenanceHistory | null>(null), [maintenanceError, setMaintenanceError] = useState(""), [maintenancePage, setMaintenancePage] = useState(1);
  const [summaryCurrency, setSummaryCurrency] = useState("USDT");
  /** 「详细状态」搜索框里的字；离开时回到已选的那一项，框里的字和生效的条件不会对不上。 */
  const [statusQuery, setStatusQuery] = useState("");
  const [flowOpen, setFlowOpen] = useState<ReadonlySet<string>>(() => new Set());
  /** B153 单客户资金概要：右栏资金概览四格和账户资金表的累计、提现中都读它（PLAN §5）。 */
  /** absent：旧后端没有 fund-summary 路由（404 RESOURCE_NOT_FOUND），只这一块写「这里暂时看不到资金」。 */
  const [fundReadState, setFundRead] = useState<{ scope: string; summary?: SupportFundSummary; absent?: true; error?: string } | null>(null);
  const [fundRetry, setFundRetry] = useState(0);
  const [detailSection, setDetailSection] = useState("");
  const [recordSection, setRecordSection] = useState<string | null>(null);
  const open360 = (section = "") => { setDetailSection(section); setRecordSection(section || null); setView360(true); };
  /** 支付安全详情是「客户资料全部分组」弹窗里的子页，确认这一步也在同一个弹窗里换内容，不叠层（BUG-826，09）。侧栏点「查看详情」也打开这个弹窗。 */
  const [paySub, setPaySub] = useState<{ id: string; release: boolean } | null>(null);
  const [payFrame, setPayFrame] = useState<PaymentSecurityFrame | null>(null);
  const [payFooter, setPayFooter] = useState<HTMLDivElement | null>(null);
  const openPaySub = (next: { id: string; release: boolean }) => { setPaySub({ ...next, release: isRobot ? false : next.release }); setPayFrame(null); setView360(true); };
  const closePaySub = () => {
    setPaySub(null); setPayFrame(null);
    // 回到全部分组后焦点回「查看详情」（OP-46）。
    window.setTimeout(() => document.querySelector<HTMLElement>(".m3-service-profile [data-ps-detail]")?.focus(), 0);
  };
  useEffect(() => { if (!view360) { setPaySub(null); setPayFrame(null); } }, [view360]);
  const previousOpenRequest = useRef(openRequest);
  useEffect(() => {
    if (previousOpenRequest.current === openRequest) return;
    previousOpenRequest.current = openRequest;
    if (openRequest > 0) open360();
  }, [openRequest]);
  useEffect(() => {
    if (!view360 || !detailSection) return;
    const target = [...document.querySelectorAll<HTMLElement>(".m3-service-profile details")].find(element => element.querySelector("summary")?.textContent?.startsWith(detailSection));
    target?.setAttribute("open", ""); target?.scrollIntoView({ block: "nearest" }); target?.querySelector<HTMLElement>("summary")?.focus();
  }, [view360, detailSection]);
  const scopeKey = `${epoch}:${customerId}`, revokedScope = useRef("");
  const scopeDenied = revokedScope.current === scopeKey;
  // A scope refresh revalidates the current customer without remounting the payment block.
  const paymentScope = `${adminShellSessionKey(session, epoch)}:${customerId}:${conversation?.id ?? ""}`;
  // A snapshot revision invalidates the request, while the authorization key owns the retained data.
  const profileAuthorization = `${paymentScope}:${conversation?.ownerAdminId ?? ""}:${conversation?.assignmentId ?? ""}`;
  const profileScope = `${profileAuthorization}:${scopeVersion ?? ""}`;
  const profile = !scopeDenied && profileRead?.scope === profileAuthorization ? profileRead.data : null;
  const lastCustomer = useRef({ customerId, epoch });
  const annotationWrite = useRef<AnnotationWrite | null>(null);
  const requestStamp = `${profileScope}:${reload}:${scopeDenied}`;
  const stamp = useRef(""), mounted = useRef(true); stamp.current = requestStamp;
  const profileReadSequence = useRef(0);
  const [activeReadIntents, setActiveReadIntents] = useState<ReadonlySet<ProfileReadIntent>>(() => new Set());
  const profileReadIntents = useRef(activeReadIntents);
  // The retry handlers and the rendered buttons use the same intent set. Publish it before starting the request.
  const updateReadIntents = (intents: ReadonlySet<ProfileReadIntent>) => {
    profileReadIntents.current = intents;
    setActiveReadIntents(intents);
  };
  const settleAnnotationReadback = () => {
    const write = annotationWrite.current;
    const complete = write?.completeReadback;
    if (write) write.completeReadback = undefined;
    complete?.();
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      settleAnnotationReadback();
    };
  }, []);
  const revokeScope = (message = "可能是客户归属或你的查看范围变了。请重试，或返回列表核对。") => {
    if (revokedScope.current === scopeKey) return;
    revokedScope.current = scopeKey; stamp.current += ":revoked";
    updateReadIntents(new Set());
    settleAnnotationReadback();
    setStatisticsRetryError(""); setGroupReadErrors({});
    setProfileRead(null); setPaymentIdentity(null); setDeviceGroup(null); setFlowGroup(null); setMaintenance(null); setView360(false);
    if (source === "M1") setFundRead(null);
    setTag(""); setNote(""); annotationWrite.current = null; setWriting(false); setWriteError("");
    setError(message);
  };
  const denied = (cause: unknown, fromRead = false) => {
    if (isSupportSessionExpired(cause)) {
      if (!fromRead) revokeScope(displayAdminReadError(cause));
      return true;
    }
    // 资料各路只认精确的客户范围 404 和 403，缺路由留给本路报错。
    if (fromRead ? !isSupportFundDenial(cause) : !isSupportScopeDenial(cause)) return false;
    if (revokedScope.current !== scopeKey) {
      revokeScope();
      if (fromRead) invalidateProfileRead(ctx, cause, source, customerId, conversation?.id);
      else ctx.invalidateScope(conversation?.id, customerId);
    }
    return true;
  };
  const isRobot = profile?.identity.data?.robot === true || conversation?.robot === true || firstContactRobot;
  const canReadGifts = session?.authorities.some(code => code === "service_m1_read" || code === "service_m3_read");
  const gifts = useM3GiftCodes({
    customerId, requestStamp, isRobot, authorization: canReadGifts && !scopeDenied ? profileAuthorization : null,
    isCurrent: () => stamp.current === requestStamp,
    onDenied: cause => denied(cause, true),
  });
  const giftAlert = Boolean(gifts && (gifts.claims.error || gifts.attempts.error || gifts.attempts.data?.lockedUntil));
  // 资料卡的「重试」只重读 /360；设备、流水、维护记录各有自己的读取和参数，读成的不重来（ST-35，复审 F04）。范围被收回时各块都已清空，才全部重读。
  const retryProfile = () => { if (stamp.current !== requestStamp) return; if (revokedScope.current === scopeKey) { revokedScope.current = ""; setReload(n => n + 1); } else setProfileRetry(n => n + 1); };
  const applyPaymentIdentity = (group: SupportProfile["identity"]) => {
    const identity = group.data;
    const userNo = String(identity?.userNo ?? customerId);
    setPaymentIdentity(group.status === "READY"
      ? { scope: profileAuthorization, label: `${userNicknameText(String(identity?.nickname ?? userNo), identity?.phoneMasked)} · ${userNo}` }
      : null);
  };
  async function readProfile(requested: readonly ProfileReadIntent[], signal?: AbortSignal) {
    const scope = stamp.current;
    const sequence = ++profileReadSequence.current;
    updateReadIntents(new Set([...profileReadIntents.current, ...requested]));

    let result: { profile: SupportProfile } | { failure: unknown };
    try {
      result = { profile: await supportEnhancements.performanceProfile(customerId, signal) };
    } catch (failure) {
      result = { failure };
    }
    if (!mounted.current || signal?.aborted || scope !== stamp.current || sequence !== profileReadSequence.current) return;

    // The latest response settles the whole set even when an earlier response has already arrived.
    const intents = profileReadIntents.current;
    updateReadIntents(new Set());
    const groups = [...intents].filter(isProfileGroup);
    const initial = intents.has("initial");
    const refresh = intents.has("refresh");
    const statistics = intents.has("statistics");
    const annotationReadback = intents.has("annotation-write");
    if (annotationReadback) settleAnnotationReadback();

    if ("failure" in result) {
      const failure = result.failure;
      if (failure instanceof SupportClientError && (failure.status === 409 || failure.status === 200 && failure.apiCode === 409)
        && failure.backendMessage === "SUPPORT_ANALYTICS_QUERY_CHANGED") {
        revokeScope();
        ctx.invalidateScope(conversation?.id, customerId);
        return;
      }
      if (denied(failure, true)) return;
      const reason = displayAdminReadError(result.failure);
      if (initial) {
        setPaymentIdentity(null);
        setError(reason);
      }
      if (statistics && !refresh) setStatisticsRetryError(reason);
      const failedGroups = refresh ? profileRefreshGroups : groups;
      const errors: ProfileReadErrors = Object.fromEntries(failedGroups.map(group => [group, reason]));
      if (annotationReadback) errors.annotations = `已保存。${reason}`;
      setGroupReadErrors(previous => ({ ...previous, ...errors }));
      return;
    }

    const next = result.profile;
    if (initial || refresh || statistics || annotationReadback) {
      setProfileRead({ scope: profileAuthorization, data: next });
      applyPaymentIdentity(next.identity);
      setStatisticsRetryError("");
      setGroupReadErrors({});
      return;
    }

    if (groups.includes("identity")) applyPaymentIdentity(next.identity);
    setStatisticsRetryError("");
    setProfileRead(previous => ({
      scope: profileAuthorization,
      data: previous?.scope === profileAuthorization ? mergeProfileGroups(previous.data, next, groups) : next,
    }));
    setGroupReadErrors(previous => {
      const errors = { ...previous };
      for (const group of groups) delete errors[group];
      delete errors.statistics;
      delete errors.finance;
      if (groups.includes("identity") && next.identity.status === "READY") delete errors.risk;
      return errors;
    });
  }

  useEffect(() => {
    if (revokedScope.current === scopeKey) return;
    const controller = new AbortController();
    const write = annotationWrite.current;
    updateReadIntents(new Set());
    const requested: ProfileReadIntent[] = [];
    if (write && write.scope !== profileAuthorization) {
      settleAnnotationReadback();
      annotationWrite.current = null;
      setWriting(false);
      setWriteError("");
    } else if (write?.completeReadback) {
      // The new snapshot read completes a pending write readback in the same authorization scope.
      requested.push("annotation-write");
    }
    // profile already checks actor, customer and assignment.
    const keepProfile = profile !== null;
    setError("");
    if (!keepProfile) {
      setProfileRead(null); setPaymentIdentity(null);
      setStatisticsRetryError(""); setGroupReadErrors({});
    }
    requested.push(keepProfile ? "refresh" : "initial");
    void readProfile(requested, controller.signal);
    return () => {
      controller.abort();
      profileReadSequence.current++;
    };
  }, [customerId, epoch, reload, profileRetry, profileScope]);
  useEffect(() => {
    if (revokedScope.current === scopeKey) return;
    const controller = new AbortController(), saved = stamp.current;
    if (source !== "M1" || !profile || deviceGroup?.page !== devicePage || deviceGroup.pageSize !== deviceSize.pageSize) setDeviceGroup(null);
    setPageError(e => ({ ...e, devices: "" }));
    supportEnhancements.devices(customerId, devicePage, controller.signal, deviceSize.pageSize).then(g => { if (!controller.signal.aborted && saved === stamp.current) setDeviceGroup({ ...g, page: devicePage, pageSize: deviceSize.pageSize }); }).catch(e => { if (!controller.signal.aborted && saved === stamp.current && !denied(e, true)) { setDeviceGroup(null); setPageError(v => ({ ...v, devices: displayAdminReadError(e) })); } });
    return () => controller.abort();
  }, [customerId, epoch, devicePage, deviceSize.pageSize, pageRetry, reload, profileScope]);
  const flowKey = JSON.stringify([scopeKey, flowPage, flowPageSize, currency, flowStatus, from, to]);
  const lastFlows = useRef("");
  useEffect(() => {
    if (revokedScope.current === scopeKey) return;
    const controller = new AbortController(), saved = stamp.current;
    if (source !== "M1" || lastFlows.current !== flowKey) setFlowGroup(null);
    if (lastFlows.current !== flowKey) setFlowOpen(new Set());
    lastFlows.current = flowKey;
    setPageError(e => ({ ...e, flows: "" }));
    supportEnhancements.flows(customerId, { pageNum: flowPage, pageSize: flowPageSize, currency: currency || undefined, status: flowStatus || undefined, from: from ? businessDayStart(from) : undefined, to: to ? businessDayStart(to) : undefined }, controller.signal)
      .then(g => {
        if (controller.signal.aborted || saved !== stamp.current) return;
        // 总数变少、这一页已超出最后一页：读取成功后退到最后一页再读（ST-13）；失败时页码不动。
        const last = g.status === "READY" && typeof g.data?.total === "number" ? Math.max(1, Math.ceil(g.data.total / flowPageSize)) : flowPage;
        if (flowPage > last) { setFlowPage(last); return; }
        setFlowGroup({ ...g, page: flowPage, pageSize: flowPageSize });
      })
      .catch(e => { if (!controller.signal.aborted && saved === stamp.current && !denied(e, true)) { setFlowGroup(null); setPageError(v => ({ ...v, flows: supportContractReadError(e) ?? displayAdminReadError(e) })); } });
    return () => controller.abort();
  }, [customerId, epoch, flowPage, flowPageSize, currency, flowStatus, from, to, pageRetry, reload, profileScope]);
  useEffect(() => {
    if (revokedScope.current === scopeKey) return;
    const controller = new AbortController(), saved = stamp.current;
    setFundRead(previous => previous?.scope === profileAuthorization && previous.summary ? previous : null);
    // 回包已在 fundSummary 里按 B153 校验；null 是旧后端（路由不存在），只这一块写看不到资金，不清资料（PLAN §5）。只有 SUPPORT_CUSTOMER_NOT_FOUND、403、会话过期才走 denied。
    supportEnhancements.fundSummary(customerId, controller.signal)
      .then(summary => { if (!controller.signal.aborted && saved === stamp.current) setFundRead(summary ? { scope: profileAuthorization, summary } : { scope: profileAuthorization, absent: true }); })
      .catch(e => {
        if (controller.signal.aborted || saved !== stamp.current) return;
        if (denied(e, true)) return;
        setFundRead({ scope: profileAuthorization, error: supportContractReadError(e) ?? displayAdminReadError(e) });
      });
    return () => controller.abort();
  }, [customerId, epoch, fundRetry, reload, profileScope]);
  useEffect(() => {
    if (revokedScope.current === scopeKey) return;
    const controller = new AbortController(), saved = stamp.current;
    if (source !== "M1" || !profile || maintenance?.pageNum !== maintenancePage || maintenance.pageSize !== maintenanceSize.pageSize) setMaintenance(null);
    setMaintenanceError("");
    supportClient.maintenanceHistory(customerId, { pageNum: maintenancePage, pageSize: maintenanceSize.pageSize, signal: controller.signal })
      .then(v => { if (!controller.signal.aborted && saved === stamp.current) setMaintenance(v); })
      .catch(e => { if (!controller.signal.aborted && saved === stamp.current && !denied(e, true)) { setMaintenance(null); setMaintenanceError(displayAdminReadError(e)); } });
    return () => controller.abort();
  }, [customerId, epoch, maintenancePage, maintenanceSize.pageSize, reload, profileScope]);
  useEffect(() => {
    if (source === "M1" && lastCustomer.current.customerId === customerId && lastCustomer.current.epoch === epoch) {
      if (!paymentWriteBusy) setPaySub(null);
      return;
    }
    lastCustomer.current = { customerId, epoch };
    setDevicePage(1); setFlowPage(1); setHistoryPage(1); setTicketPage(1); setMaintenancePage(1); setView360(false); setTag(""); setNote(""); annotationWrite.current = null; setWriting(false); setWriteError("");
  }, [customerId, epoch, source]);
  useEffect(() => {
    const onInvalidated = (event: Event) => {
      const { conversationNo, customerId: affectedCustomer } = (event as CustomEvent<{ conversationNo?: string; customerId?: string }>).detail ?? {};
      if (!conversationNo && !affectedCustomer || affectedCustomer === customerId || Boolean(conversationNo && conversationNo === conversation?.id)) revokeScope();
    };
    window.addEventListener("support-scope-invalidated", onInvalidated);
    return () => window.removeEventListener("support-scope-invalidated", onInvalidated);
  }, [customerId, epoch, conversation?.id]);
  const retryStatistics = () => {
    const active = profileReadIntents.current;
    if (scopeDenied || stamp.current !== requestStamp || annotationWrite.current || paymentWriteBusy || active.has("refresh") || active.has("statistics")) return;
    statisticsFocus.arm();
    return readProfile(groupReadErrors.statistics ? ["refresh", "statistics"] : ["statistics"]);
  };
  const retryGroup = (key: ProfileGroup, arm?: () => void) => {
    const active = profileReadIntents.current;
    if (scopeDenied || stamp.current !== requestStamp || active.has("refresh") || active.has(key)) return;
    arm?.();
    setError("");
    return readProfile([groupReadErrors.statistics ? "refresh" : key]);
  };
  const refreshInFlight = activeReadIntents.has("refresh");
  useM1SectionRead(refreshInFlight || activeReadIntents.has("initial"), onM1Refreshing);
  const groupRereading = (key: ProfileGroup) => refreshInFlight || activeReadIntents.has(key);
  const conversationId = conversation?.id;
  const profileQuery = new URLSearchParams();
  if (conversationId) profileQuery.set("conversationNo", conversationId);
  if (source === "M1" && pathname) {
    const query = searchParams?.toString();
    profileQuery.set("returnTo", query ? `${pathname}?${query}` : pathname);
  }
  const profileSearch = profileQuery.toString();
  const writable = Boolean(!scopeDenied && conversationId && conversation?.ownerAdminId === session?.adminId && (session?.role === "super" || session?.role === "superadmin" || session?.authorities.includes("service_m3_write")));
  const canReadAccount = session?.role === "super" || session?.role === "superadmin" || Boolean(session?.authorities.includes("user_c1hub_read"));
  const annotationBlock = conversationId ? ctx.sharedWriteBlockReason(mConversationObject(conversationId), mAnnotationObject(customerId)) : undefined;
  const annotationsStale = Boolean(groupReadErrors.annotations);
  const annotationScope = `${profileAuthorization}:${writable}`;
  const currentAnnotationScope = useRef(annotationScope); currentAnnotationScope.current = annotationScope;
  useEffect(() => {
    const request = ctx.annotationReplayed?.sharedWrite;
    if (!request || request.customerId !== customerId) return;
    setWriteError("");
    if (request.method !== "POST") return;
    const input = sharedWriteBody(request.body);
    if (input?.tag) setTag(draft => draft.trim() === input.tag ? "" : draft);
    if (input?.text) setNote(draft => draft.trim() === input.text ? "" : draft);
  }, [ctx.annotationReplayed, customerId]);
  async function annotate(action: (id: string) => Promise<boolean>, clear: () => void, failureInDialog = false) {
    if (revokedScope.current === scopeKey || stamp.current !== requestStamp || !conversationId || !writable || annotationsStale || annotationWrite.current || profileReadIntents.current.has("statistics")) return false;
    const blocking = ctx.sharedWriteBlockReason(mConversationObject(conversationId), mAnnotationObject(customerId));
    if (blocking) {
      if (!failureInDialog) setWriteError(blocking);
      return false;
    }
    const saved = stamp.current;
    const writeToken: AnnotationWrite = { scope: profileAuthorization };
    annotationWrite.current = writeToken;
    setWriting(true); setWriteError("");
    const sameWriteScope = () => mounted.current && annotationWrite.current === writeToken && revokedScope.current !== scopeKey && currentAnnotationScope.current === annotationScope;
    let confirmed = false;
    try {
      const ok = await action(conversationId);
      if (!sameWriteScope()) return false;
      // 写请求失败由页面 toast 或删除确认框展示一次。
      if (ok) {
        confirmed = true; clear(); setReadingBack(true);
        await new Promise<void>(resolve => {
          writeToken.completeReadback = resolve;
          // The write can refresh the conversation snapshot before it returns its receipt.
          if (saved !== stamp.current && profileReadIntents.current.has("refresh")) {
            updateReadIntents(new Set([...profileReadIntents.current, "annotation-write"]));
          } else {
            void readProfile(["annotation-write"]);
          }
        });
      }
      return ok;
    } catch(e) {
      if ((!failureInDialog || confirmed) && sameWriteScope() && saved === stamp.current && !denied(e)) setWriteError(confirmed ? `已保存，但资料刷新失败，请重新加载 · ${displayAdminError(e)}` : displayAdminError(e));
      return confirmed;
    } finally { if (mounted.current) setReadingBack(false); if (annotationWrite.current === writeToken) { annotationWrite.current = null; if (mounted.current) setWriting(false); } }
  }
  const { access: phoneAccess } = useCustomerPhoneAccess();
  const identity = profile?.identity.data, finance = profile?.finance.data, service = profile?.service.data, annotations = profile?.annotations.data;
  const canOpenRobotAdmin = reach("/users/robots");
  const robotKey = typeof identity?.userNo === "string" && identity.userNo ? identity.userNo : conversation?.profile?.uid && conversation.profile.uid !== "—" ? conversation.profile.uid : customerId;
  const robotAdminHref = isRobot && canOpenRobotAdmin && robotKey ? `/users/robots/${encodeURIComponent(robotKey)}` : undefined;
  const accountActionsBlockedByRobot = isRobot;
  const profilePhone = customerPhoneDisplay({ ...conversation?.profile, ...identity }, phoneAccess);
  const paymentSecurityPort = useMemo(() => {
    if (scopeDenied || paymentIdentity?.scope !== profileAuthorization) return null;
    return paymentSecurityPorts.support(customerId, isRobot);
  }, [scopeDenied, paymentIdentity?.scope, profileAuthorization, customerId, isRobot]);
  const paymentUserLabel = paymentIdentity?.label ?? customerId;
  const statisticsGroup = profile?.statistics;
  const statistics = statisticsGroup?.status === "READY" ? statisticsGroup.data : null;
  const inviter = inviterDetailView(identity?.inviter, true, reach);
  const levels = supportLevels(identity);
  const levelSummary = [levels.userLevel && `用户分层 ${levels.userLevel}`, levels.vRank && `团队等级 ${levels.vRank}`].filter(Boolean).join(" · ");
  const statisticsRetrying = activeReadIntents.has("statistics");
  const statisticsInFlight = refreshInFlight || statisticsRetrying;
  const statisticsRetry = { onRetry: () => void retryStatistics(), retrying: statisticsInFlight || writing || paymentWriteBusy, rereading: statisticsInFlight };
  const profileBlock = source === "M1" ? m1WriteBlock || (refreshInFlight ? "正在刷新客户资料" : groupReadErrors.identity || error || undefined) : undefined;
  const invitationWriteBlock = profileBlock || (statisticsRetrying ? INVITATION_REREAD_BLOCK : undefined);
  const counts: CountsView = statisticsRetryError
    ? { kind: "failed", reason: statisticsRetryError, ...statisticsRetry }
    : supportCountsView(statistics?.invitations, statisticsRetry);
  const countsHead = counts.kind === "anomaly" ? "人数暂不显示" : counts.kind === "partial" ? "人数没有读全" : counts.kind === "failed" ? "人数加载失败" : "";
  const statisticsRefreshError = groupReadErrors.statistics;
  const statisticsFocus = useCountsRetryFocus(statisticsRetrying, counts.kind === "ready" && !statisticsRefreshError);
  const statisticsLive = <span role="status" className="rd-sr-only">{statisticsFocus.status}</span>;
  const countsHaveRetry = counts.kind === "failed" || counts.kind === "partial";
  const showStatisticsRetry = Boolean(statisticsRefreshError) && !countsHaveRetry;
  const showStatisticsStale = !statisticsInFlight && Boolean(statisticsRetryError || statisticsRefreshError);
  // 快照重读失败、旧统计还在：标题行摘要也写「刷新失败」，和其他组一样（R22）。
  const statisticsSummaryStale = !statisticsInFlight && Boolean(statisticsRefreshError) && statisticsGroup?.status === "READY";
  // narrow：右栏只有 276 宽，时间写短、时区进问号，整句一行（R27）。
  const statisticsStale = (narrow: boolean) => statisticsGroup?.status === "READY" && (showStatisticsStale || showStatisticsRetry) &&
    <p className="m3-profile-state" data-tone="warn">
      {showStatisticsStale && <>{narrow ? staleTextShort(statisticsGroup) : staleText(statisticsGroup)}{(narrow || statisticsRefreshError) && <Explain label="刷新失败的原因" content={narrow ? <><p>时间为{businessZone().label}。</p>{statisticsRefreshError && <p>{statisticsRefreshError}</p>}</> : statisticsRefreshError} />}</>}
      {showStatisticsRetry && <CountsRetryButton {...statisticsRetry} />}
    </p>;
  const firstKnown = statistics?.first.status === "AVAILABLE";
  const firstConfirmed = firstKnown && statistics?.first.state === "CONFIRMED";
  // 首充状态写「有」「无」，不重复「首充」（TX-40）；摘要读作「首充：有」。
  const firstState = firstConfirmed ? "有" : firstKnown && statistics?.first.state === "NONE" ? "无" : "未知";
  const firstStateNode = firstState === "无" ? <span className="rd-weak">无</span> : firstState;
  // 累计业绩额（只算 USDT，自起算点以来）。接线前只有夹具给数，生产路径写「业绩数据暂不可用」（perf-wiring.ts）。
  const perfOfProfile = profilePerf(profile?.performance);
  // 只出现在展开资料的事实里，按内容色（VS-14），不上列表类别色。
  const cumulativeText = perfOfProfile.cumulative.state === "complete" ? `${perfText(perfOfProfile.cumulative)} USDT` : "—";
  /** 没有数时「—」后面写原因（ST-45），不只放在悬停里。 */
  const cumulativeReason = perfOfProfile.cumulative.state === "unavailable" ? perfOfProfile.cumulative.reason : perfOfProfile.cumulative.state === "partial" ? "有数据没核完" : undefined;
  const firstSource = firstConfirmed ? perfOfProfile.firstSource ?? (statistics?.first.kind === "DEPOSIT" ? "充值" : statistics?.first.kind === "DEVICE_PURCHASE" ? "购机" : "-") : "-";
  // 会话缺名字时 owner 是占位「Unassigned」，不当名字显示（F01）。
  const advisor = service?.agentName != null
    ? { name: service.agentName, agentIdentity: service.agentIdentity }
    : conversation?.owner !== "Unassigned" ? { name: conversation?.owner, agentIdentity: conversation?.ownerAgentIdentity } : undefined;
  const advisorName = advisor?.name;
  const canSeeAssignmentSource = session?.role === "super" || session?.role === "superadmin" || Boolean(session?.supportReadModes?.some(mode => mode === "PERSONAL" || mode === "MANAGED"));
  const assignmentSource = canSeeAssignmentSource && Object.hasOwn(ASSIGNMENT_SOURCE_LABELS, String(service?.assignmentSource)) ? ASSIGNMENT_SOURCE_LABELS[String(service?.assignmentSource) as SupportAssignmentSource] : undefined;
  const advisorId = typeof service?.agentAdminId === "number" ? service.agentAdminId : conversation?.ownerAdminId;
  const currencies = asRows(finance?.byCurrency), devices = asRows(deviceGroup?.data?.records), flows = asRows(flowGroup?.data?.records);
  const flowPager = usePagerSnapshot(flowGroup?.status === "READY" && typeof flowGroup.data?.total === "number"
    ? { total: flowGroup.data.total, page: flowGroup.page, pageSize: flowGroup.pageSize } : null, !flowGroup && !pageError.flows, scopeKey);
  const devicePager = usePagerSnapshot(deviceGroup?.status === "READY"
    ? { total: deviceGroup.data?.total, hasRows: devices.length > 0, page: deviceGroup.page, pageSize: deviceGroup.pageSize } : null,
    !deviceGroup && !pageError.devices, scopeKey);
  const maintenancePager = usePagerSnapshot(maintenance && {
    total: Math.max(maintenance.totalCycles, maintenance.totalExecutions), page: maintenance.pageNum, pageSize: maintenance.pageSize,
  }, !maintenance && !maintenanceError, scopeKey);
  const history = (() => { try { return (JSON.parse(ctx.pget("I.session.convos") ?? "[]") as SessionConvo[]).filter(c => c.customerId === customerId).sort((a,b)=>b.lastTs-a.lastTs); } catch { return []; } })();
  const latestServiceMessage = conversation?.messages.findLast(message => message.sourceSenderType === "AGENT" && message.origin !== "WELCOME");
  const cachedServiceTime = typeof service?.lastServiceAt === "string" ? parseBusinessTime(service.lastServiceAt) : 0;
  const newerServiceMessage = latestServiceMessage && latestServiceMessage.ts > (cachedServiceTime || 0) ? latestServiceMessage : undefined;
  const lastServiceAt = newerServiceMessage?.sourceCreatedAt ?? service?.lastServiceAt;
  const serviceConversationNo = newerServiceMessage?.sourceConversationNo ?? service?.conversationNo;
  const serviceConversationStatus = (source === "M3" ? history.find(row => row.id === serviceConversationNo)?.status.toUpperCase() : undefined) ?? service?.conversationStatus;
  const waitingReply = source === "M3" && history.length === service?.conversationCount && history.every(row => row.pendingReplyCount != null)
    ? history.some(row => row.pendingReplyCount! > 0)
    : service?.waitingReply;
  const tickets = (() => { try { return (JSON.parse(ctx.pget("I.support.tickets") ?? "[]") as SupportTicket[]).filter(t => String(t.userId) === customerId); } catch { return []; } })();
  // 累计、提现中和可用余额改读 B153 资金概要（fundRows）；只有余额还读原来的资金组（PLAN §5）。
  const financeLabels: Record<string,string> = { balance: "余额" };
  // 只用这位客户、这次授权读到的概要，换客户时不会先露出上一位的数（同 profileRead）。
  const fundRead = fundReadState?.scope === profileAuthorization ? fundReadState : null;
  const fundCurrencies = fundRead?.summary?.currencies ?? [];
  const fundOf = (code: unknown) => fundCurrencies.find(row => row.currency === code);
  /** 币种由旧资金组和 fund-summary 的 USDT、UVT 给出：旧 /360 资金组失败或缺币种时，B153 读到的这两种照样能选（ST-40）；fund-summary 多给的其他币种这里不加列。 */
  const fundCodes = [...new Set([...currencies.map(row => String(row.currency)), ...fundCurrencies.map(row => row.currency).filter(code => code === "USDT" || code === "UVT")])];
  const legacyOf = (code: string) => currencies.find(row => String(row.currency) === code);
  const summaryCode: string | undefined = fundCodes.includes(summaryCurrency) ? summaryCurrency : fundCodes[0];
  const summaryFinance = summaryCode === undefined ? undefined : legacyOf(summaryCode);
  const fundNow = fundOf(summaryCode ?? summaryCurrency);
  const fundUnit = nexGridBrandText(String(summaryCode ?? ""));
  const fundCount = (n: number | null | undefined) => n == null ? EMPTY : n.toLocaleString("en-US");
  /** 提现中第二行：已知的笔数，有状态未知的单另写「另 n 笔状态未知」；只有未知的单时写「n 笔状态未知」，不重复格子名「提现中金额」里的提现（boards 05、TX-40）。确证 0 不写。 */
  const unfinishedLine = (row: SupportFundCurrencySummary | undefined) => {
    if (!row) return undefined;
    const unknown = row.unfinished.unknownCount ?? 0;
    if (!fundKnown(row, "unfinished.count", "unfinished.principal") || row.unfinished.count === null) return unknown > 0 ? `${fundCount(unknown)} 笔状态未知` : undefined;
    if (row.unfinished.count === 0 && unknown === 0) return undefined;
    return `${fundCount(row.unfinished.count)} 笔${unknown > 0 ? ` · 另 ${fundCount(unknown)} 笔状态未知` : ""}`;
  };
  const directPurchaseLine = (row: SupportFundCurrencySummary | undefined) => {
    if (!row || !fundKnown(row, "deposit.total", "deposit.count") || row.deposit.directPurchaseTotal == null) return undefined;
    if (!/[1-9]/.test(row.deposit.directPurchaseTotal)) return undefined;
    const unit = nexGridBrandText(row.currency);
    return <>含直付购机 {amountDisplay(row.deposit.directPurchaseTotal)}{unit ? ` ${unit}` : ""}</>;
  };
  /** 右栏四格（boards 05）。值读不准写「—」，第二行弱字写短原因，和值同一条左边线；没有查看权限的格不显示（ST-39）。 */
  const fundCells = fundNow ? ([
    { key: "available", label: "可用余额", fields: ["available"], value: fundKnown(fundNow, "available") ? fundNow.available : null },
    { key: "unfinished", label: "提现中金额", fields: ["unfinished.count", "unfinished.principal"], value: fundKnown(fundNow, "unfinished.count", "unfinished.principal") ? fundNow.unfinished.principal : null, sub: unfinishedLine(fundNow) },
    { key: "deposit", label: "累计入金", fields: ["deposit.total", "deposit.count"], value: fundKnown(fundNow, "deposit.total", "deposit.count") ? fundNow.deposit.total : null, sub: directPurchaseLine(fundNow) },
    { key: "withdrawal", label: "累计提现", fields: ["withdrawal.principal", "withdrawal.count"], value: fundKnown(fundNow, "withdrawal.principal", "withdrawal.count") ? fundNow.withdrawal.principal : null },
  ] as { key: string; label: string; fields: string[]; value: string | null; sub?: ReactNode }[]).filter(cell => !cell.fields.some(key => fundNow.fieldStatuses[key] === "FORBIDDEN")) : [];
  const fundState = !fundRead ? <p className="m3-profile-state" role="status">正在加载资金…</p>
    : fundRead.absent ? <p className="m3-profile-state">这里暂时看不到资金</p>
    : fundRead.error ? <p className="m3-profile-state" role="alert">资金加载失败 · {fundRead.error}<button type="button" className="m3-profile-link" onClick={() => setFundRetry(n => n + 1)}>重试</button></p>
    : !fundNow ? <p className="m3-profile-state">暂无 {fundUnit || summaryCurrency} 资金</p> : null;
  /** 读不准的格子写「—」，问号里写这个币种、这个叶字段自己的原因（fundReasonText）；本金读不准时手续费、实际到账跟着写「—」（ST-40、ST-45）。 */
  const fundMoney = (f: SupportFundCurrencySummary, value: string | null | undefined, label: string, ...keys: string[]) => fundKnown(f, ...keys) && value != null ? amountDisplay(value)
    : <>{EMPTY}<Explain label={`${nexGridBrandText(f.currency)} ${label}为什么是「—」`} content={fundReasonText(fundReasonOf(f, ...keys))} /></>;
  const hasDirectPurchaseSplit = fundCodes.some(code => fundOf(code)?.deposit.directPurchaseTotal !== undefined);
  const fundRows: { key: string; label: ReactNode; fields: string[]; cell: (row: SupportFundCurrencySummary) => ReactNode }[] = [
    { key: "deposit", fields: ["deposit.total", "deposit.count"], label: <>累计入金<Explain label="累计入金的口径" content="包含钱包充值与外部直付购机；直付购机按用户折后实付本金计算，不含折扣与支付手续费。" /></>,
      cell: f => fundMoney(f, f.deposit.total, "累计入金", "deposit.total", "deposit.count") },
    ...(hasDirectPurchaseSplit ? [{ key: "directPurchase", fields: ["deposit.total", "deposit.count"], label: <>其中直付购机<Explain label="直付购机的口径" content="外部银行卡或链上直付购机的折后实付本金合计，不含折扣与支付手续费，已计入累计入金。" /></>,
      cell: (f: SupportFundCurrencySummary) => {
        const cnt = f.deposit.directPurchaseCount;
        return <>{fundMoney(f, f.deposit.directPurchaseTotal, "直付购机", "deposit.total", "deposit.count")}{fundKnown(f, "deposit.total", "deposit.count") && cnt != null && cnt > 0 && <span className="m3-fund-line">{fundCount(cnt)} 笔</span>}</>;
      } }] : []),
    { key: "withdrawal", fields: ["withdrawal.principal", "withdrawal.count"], label: <>累计提现<Explain label="累计提现的口径" content="已到账的提现本金，手续费和实际到账另列。" /></>,
      cell: f => fundMoney(f, f.withdrawal.principal, "累计提现", "withdrawal.principal", "withdrawal.count") },
    { key: "fee", fields: ["withdrawal.fee"], label: "累计提现手续费", cell: f => fundMoney(f, f.withdrawal.fee, "累计提现手续费", "withdrawal.principal", "withdrawal.count", "withdrawal.fee") },
    { key: "net", fields: ["withdrawal.net"], label: "累计提现实际到账", cell: f => fundMoney(f, f.withdrawal.net, "累计提现实际到账", "withdrawal.principal", "withdrawal.count", "withdrawal.net") },
    { key: "unfinished", fields: ["unfinished.count", "unfinished.principal"], label: <>提现中金额<Explain label="提现中金额的口径" content="钱已从余额扣出，还没到账也没退回。状态暂时无法确认的单不算在里面。" /></>,
      cell: f => { const line = unfinishedLine(f); return <>{fundMoney(f, f.unfinished.principal, "提现中金额", "unfinished.count", "unfinished.principal")}{line && <span className="m3-fund-line">{line}</span>}</>; } },
  ];
  /** 单字段 FORBIDDEN：这一行整行不显示（ST-39；和右栏一样，任一币种无权限就隐藏）。 */
  const fundRowShown = (fields: string[]) => !fundCodes.some(code => fields.some(key => fundOf(code)?.fieldStatuses[key] === "FORBIDDEN"));
  const risk = profile?.risk.data;
  const riskLevel = ({ LOW: "低风险", MEDIUM: "中风险", HIGH: "高风险", CRITICAL: "高风险", 低风险: "低风险", 中风险: "中风险", 高风险: "高风险" } as Record<string, string>)[String(risk?.level)] ?? "未知";
  const systemTags = Array.isArray(annotations?.systemTags) ? annotations.systemTags : profile?.annotations.recoveredSystemTags;
  const tags = [...(systemTags ?? []), ...(Array.isArray(annotations?.customTags) ? annotations.customTags : [])].filter((value): value is string => typeof value === "string");
  const latestNote = asRows(annotations?.notes).toSorted((a, b) => (Date.parse(String(b.createdAt)) || 0) - (Date.parse(String(a.createdAt)) || 0))[0];
  /** 客户资料第一次就没读到：依赖它的各块由一张错误卡接管，不再各写「正在加载」「币种未同步」；独立读取的支付安全、设备照常（ST-30、ST-34，BUG-650）。 */
  const profileFailed = !profile && !!error;
  const groupReadProps = (key: ProfileGroup) => {
    const reading = groupRereading(key);
    return {
      group: profile?.[key],
      retry: () => void retryGroup(key),
      retryError: groupReadErrors[key],
      retrying: reading,
      rereading: reading,
      retryLabel: reading ? "重试中…" : undefined,
    };
  };
  const summaryState = (key: ProfileGroup, arm?: () => void) => {
    const group = profile?.[key];
    const readError = group?.status === "FORBIDDEN" ? undefined : groupReadErrors[key];
    const status = readError ? "ERROR" : group?.status;
    const reading = groupRereading(key);
    // 上次的数据还在：一句话写明是哪次读到的，原因进问号，免得在 276 宽里折成好几行（ST-36，R15）。
    if (readError && group?.status === "READY") {
      return <p className="m3-profile-state" data-tone="warn" role={reading ? "status" : "alert"}>{!reading && <>{staleTextShort(group)}<Explain label="刷新失败的原因" content={<><p>时间为{businessZone().label}。</p><p>{readError}</p></>} /></>}<CountsRetryButton onRetry={() => void retryGroup(key, arm)} retrying={reading} rereading={reading} /></p>;
    }
    return status === "READY" ? null : <p className="m3-profile-state" role={status === "ERROR" || error ? "alert" : "status"}>{status ? statusText[status] : error ? "加载失败" : "正在加载…"}{readError && <> · {readError}</>}{status === "ERROR" && <button type="button" className="m3-profile-link" aria-disabled={reading || undefined} aria-busy={reading || undefined} onClick={reading ? undefined : () => void retryGroup(key)}>{reading ? "重试中…" : "重新加载"}</button>}</p>;
  };
  // 资金重读失败、旧数据还在时，这一组只留上面那一个「重试」，「部分资金资料暂时无法确认」后面不再给第二个重读入口（R15）。
  const financeStale = profile?.finance.status === "READY" && Boolean(groupReadErrors.finance);
  // 右栏「重新加载资金」仍失败时，这个链接会换成旧数据那一行：焦点落到那一行的「重试」，不掉到页面上（R24）。
  const financeRereading = groupRereading("finance");
  const financeFocus = useCountsRetryFocus(financeRereading, false);
  const annotationState = summaryState("annotations");
  // 标签重读失败、上次的标签还在时，提示写在标签上面（「以下是…」）。
  const annotationsRetained = profile?.annotations.status === "READY" && Boolean(groupReadErrors.annotations);
  /** 四个人数（PRD §6.6-7）：口径问号在「团队奖励范围内」旁；只有人数读不出时换成一行，带原因和重试（07c）；数据异常、没读全常显提示（DP-03）。 */
  const countRows = (narrow: boolean) => counts.kind === "failed"
    // 右栏只有 276 宽：标签和重试一行，原因另起一行占满整行，不在 104 宽的值列里折成碎行。
    ? narrow
      ? <div className="cvp-row m3-invite-failed" role="alert"><span className="k">邀请人数</span><span className="v"><StatusTag tone="warn" icon={AlertTriangle}>加载失败</StatusTag></span><span className="m3-invite-failed-reason"><span>{counts.reason}</span>{counts.onRetry && <CountsRetryButton onRetry={counts.onRetry} retrying={counts.retrying} rereading={counts.rereading} />}</span></div>
      : <NodeRow label="邀请人数"><CountsFailed view={counts} /></NodeRow>
    : <>
      <NodeRow label={`${COUNT_LABELS.direct}（人）`}>{countText(counts, "direct", false)}</NodeRow>
      <NodeRow label={<>{COUNT_LABELS.within}（人）<CountsExplain /></>}>{countText(counts, "within", false)}</NodeRow>
      <NodeRow label={`${COUNT_LABELS.beyond}（人）`}>{countText(counts, "beyond", false)}</NodeRow>
      <NodeRow label={`${COUNT_LABELS.total}（人）`}>{countText(counts, "total", false)}</NodeRow>
      <CountsNotice view={counts} />
    </>;
  /** 会话右栏「首充与邀请」：统计组不是 READY 时只画这一种状态，不画占位行（BUG-631）；无权限时整组是一行静态标题（ST-39）。 */
  const statisticsState = statisticsGroup?.status === "READY" ? null
    : !statisticsGroup ? <BlockState state="loading" compact title="正在加载…" />
    : statisticsGroup.status === "ERROR" ? <BlockState state="error" compact title="首充与邀请加载失败" detail={statisticsRetryError || "这次没读出这组统计，其他资料照常。"} {...statisticsRetry} retryLabel={statisticsInFlight ? "重试中…" : undefined} />
    : <BlockState state="empty" compact title="这组统计暂时无法确认" />;
  const canReleasePayment = session?.role === "superadmin" || Boolean(session?.authorities.includes("user_c5_payment_password_release"));
  const detailLink = (section: string, label = "详情") => <button type="button" className="m3-profile-link" aria-label={`${section}${label}`} onClick={()=>open360(section)}>{label}</button>;
  // 一个币种一列，读不到的项目合成一条提示放在组顶（DP-03、VS-105）。
  const financeGaps = (["FORBIDDEN","ERROR","UNKNOWN"] as const).flatMap(state => {
    const labels = Object.entries(financeLabels).filter(([key]) => currencies.some(row => { const status = (row.fieldStatuses as Record<string,SupportFinanceFieldStatus>|undefined)?.[key]; return financeAmount(row, key, status) === EMPTY && (status === "FORBIDDEN" || status === "ERROR" ? status : "UNKNOWN") === state; })).map(([,label]) => label);
    return labels.length ? [{ state, text: `${labels.join("、")}${state === "FORBIDDEN" ? "无查看权限，请联系管理员核对权限。" : state === "ERROR" ? "加载失败。" : "暂时无法确认。"}` }] : [];
  });
  const financeCell = (row: Record<string, unknown>, key: string) => {
    const state = (row.fieldStatuses as Record<string,SupportFinanceFieldStatus>|undefined)?.[key];
    const amount = financeAmount(row, key, state);
    return amount;
  };
  const summaryUnit = nexGridBrandText(String(summaryCode ?? ""));
  const deviceView = !pageError.devices && deviceGroup?.status === "READY" && deviceGroup.data ? deviceReadout(deviceGroup.data) : null;
  const deviceScope = deviceView?.hasEffectiveTotal
    ? "持有和在网只算当前持有的设备。在网情况依心跳判断。有效总算力按平台规则合计已启用设备的登记值，手机取标定值，其他设备取每台登记值。离线或暂无心跳仍计入，待停用、已停用、未激活和已回收设备不计入。合计仅供平台内比较，不代表实时测量值。完整客户档案保留历史记录。"
    : "持有和在网只算当前持有的设备。启用后仍需收到心跳才能判断是否在网。登记算力只列已启用设备，相同数值按台数合并，单位不同不能相加。完整客户档案还包含已回收和已停用的历史记录。";
  // 这个账号在这里能办的事：没有的不给入口，写清谁办（M3、OP-126）。
  const accountEntry = source !== "M1";
  const readOnlyAnnotations = source === "M1" && !conversationId;
  const accountActions = ([["resetPassword", "重置密码", "/users/security"], ["freeze", "冻结账户", "/users/actions"], ["unfreeze", "恢复账户", "/users/actions"], ["adjustBalance", "资金调整", "/users/assets"]] as const).filter(([key]) => (accountActionsBlockedByRobot || profile?.actions[key]?.allowed) && identity?.userNo);
  const accountLinks = canReadAccount ? [["提现记录", "hub-withdrawal"], ["设备明细", "hub-devices"]] as const : [];
  const canResetPassword = accountActions.some(([key]) => key === "resetPassword");
  const hasAccountEntry = accountActions.length + accountLinks.length > 0;
  const passwordWho = "客户可在 App 用验证码自己重设，或请有「安全与登录设备」权限的同事办。";
  const accountWho = "请有权限的同事到「账户操作」「余额与资产调整」办。";
  const passwordHelp = `这个账号不能重置密码。${passwordWho}`;
  const accountHelp = `这个账号不能办账户操作。冻结、恢复账户、调整余额，${accountWho}`;
  const entry = detailSection || "基本信息";
  const opens = (title: string) => title.startsWith(entry);
  // 客户资料里的明细记录一次展开一组，避免上下堆叠列表（DP-67）。
  const recordFold = (title: string) => ({ open: recordSection === title, onOpenChange: (open: boolean) => setRecordSection(open ? title : "") });
  const flowFiltered = Boolean(currency || flowStatus || from || to);
  /** 「清除筛选」回到默认：全部币种、全部详细状态、日期空，回第 1 页（ST-21、ST-22，N03）。 */
  const clearFlowFilters = () => { setCurrency(""); setFlowStatus(""); setStatusQuery(""); setFrom(""); setTo(""); setFlowPage(1); };
  const flowStatusText = flowStatus ? flowStatusLabel(flowStatus) : "";
  const statusTyped = statusQuery.trim();
  const statusOptions = !statusTyped || statusTyped === flowStatusText ? FLOW_STATUS_OPTIONS : FLOW_STATUS_OPTIONS.filter(option => String(option.label).includes(statusTyped));
  const toggleFlow = (id: string) => setFlowOpen(old => { const next = new Set(old); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  /** 流水一行（boards 08）：时间 · 单号、类型、状态（提现写阶段）、金额在第一层，点一行展开手续费、到账、详细状态、完成时间。到账写法和资金明细同一条（PLAN §5）。 */
  const flowRow = (r: Record<string, unknown>, i: number) => {
    const id = String(r.sourceId ?? r.id ?? `${r.bizNo ?? "flow"}:${i}`), open = flowOpen.has(id);
    const isWithdrawal = r.kind === "WITHDRAWAL", status = String(r.status ?? "");
    // 阶段已在 parseLegacyFlows 里核对：没给是旧后端，给了一定认得。
    const stage = isWithdrawal && r.withdrawalStage !== undefined ? r.withdrawalStage as WithdrawalStage : undefined;
    // 提现阶段没给（旧后端）时不猜阶段：照原状态词写，不上色，也不写「实际到账」（申请时就有净额，不是到账证据）。
    const tag = stage ? <StatusTag tone={withdrawalStageTone(stage)} icon={STAGE_ICON[stage]}>{stage === "UNKNOWN" ? "未知" : WITHDRAWAL_STAGE_LABEL[stage]}</StatusTag>
      : <StatusTag tone={isWithdrawal ? "neutral" : depositTone(status, false)}>{flowStatusLabel(status)}</StatusTag>;
    const unit = nexGridBrandText(String(r.currency ?? ""));
    const money = (value: unknown) => value == null || value === "" ? EMPTY : <>{grouped(value)} <small>{unit}</small></>;
    const bank = r.payoutMethod === "BANK";
    const unfinished = stage && !["SUCCEEDED", "RETURNED", "UNKNOWN"].includes(stage);
    const settled = stage === "SUCCEEDED" && r.fee != null && r.net != null && r.principal != null && sumEquals(String(r.fee), String(r.net), String(r.principal));
    const arrival: [string, ReactNode][] = !isWithdrawal ? [["实际到账", money(r.net)]] : !stage ? []
      : unfinished ? bank ? [["预计到账", r.paymentAmount ? <>{grouped(r.paymentAmount)} <small>₫ · 按提交时的银行报价</small></> : EMPTY]] : [["预计到账", money(r.net)]]
      : stage === "SUCCEEDED" ? [["实际到账", settled ? <>{money(r.net)}{bank && r.settledPaymentAmount ? <> · {grouped(r.settledPaymentAmount)} <small>₫ 银行实付</small></> : null}</> : EMPTY]] : [];
    const facts: [string, ReactNode][] = [["详细状态", flowStatusLabel(status)], ["手续费", money(r.fee)], ...arrival,
      ...(isWithdrawal && r.payoutMethod ? [["到账方式", r.payoutMethod === "CHAIN" ? "链上" : bank ? "银行" : EMPTY] as [string, ReactNode]] : []), ["完成时间", dates(r.completedAt)]];
    const note = stage === "UNKNOWN" ? "详细状态对不上提现阶段，暂时无法确认是否到账。" : stage === "RETURNED" ? "已退回余额，不会到账。" : null;
    const no = show(r.bizNo ?? r.orderNo);
    return <Fragment key={id}>
      <Tr onOpen={() => toggleFlow(id)} aria-expanded={open} data-expanded={open ? "" : undefined} className="m3-flow-row">
        <Td><span className="m3-flow-main"><ListTime value={r.createdAt} primary /></span>{no === EMPTY ? <span className="m3-flow-no">{no}</span> : <span className="m3-flow-no"><OrderNo value={no} /></span>}</Td>
        <Td>{flowKindLabel(r.kind)}</Td>
        <Td>{tag}</Td>
        <Td align="right"><span className="m3-flow-amount">{flowAmount(r.principal)}{!currency && r.currency != null && <small>{unit}</small>}<ChevronDown className="m3-flow-caret" size={14} aria-hidden /></span></Td>
      </Tr>
      {open && <tr className="m3-flow-detail"><td colSpan={4}>
        <dl className="m3-flow-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {note && <p className="m3-flow-note">{note}</p>}
      </td></tr>}
    </Fragment>;
  };
  const body = <div className="m3-service-profile">
    {/* 机器人：账户级写操作的原因在框顶写一次，标签和备注照常（OP-126、OP-127，画板 15c②）。 */}
    {accountActionsBlockedByRobot && <Notice tone="neutral" title={ROBOT_WRITE_BLOCKED} action={<RobotAdminLink href={robotAdminHref} />}>{ROBOT_ACCOUNT_NOTE}</Notice>}
    {profileFailed ? <BlockState state="error" compact title="客户资料加载失败" detail={error} onRetry={retryProfile} retryLabel="重试" />
      : error && <Notice tone="danger" action={<Button size="sm" onClick={retryProfile}>重新加载资料</Button>}>{error}</Notice>}
    {!scopeDenied && <>
    <Group title="基本信息" open={opens("基本信息")} summary={[levelSummary, show(identity?.region)].filter(Boolean).join(" · ")} {...groupReadProps("identity")} failed={Boolean(error)}>
      <Row label="客户姓名" value={userNicknameText(show(identity?.nickname), identity?.phoneMasked)}/><Row label={<>用户编码<Explain label="系统编号" content={`系统编号 ${customerId}`}/></>} value={identity?.userNo} mono/>{inviter && <NodeRow label="邀请人"><InviterValue view={inviter} /></NodeRow>}{levels.userLevel && <Row label="用户分层" value={levels.userLevel}/>}{levels.vRank && <Row label="团队等级" value={levels.vRank}/>}<Row label="手机号" value={profilePhone} mono/><Row label="地区" value={identity?.region}/><Row label="注册时间" value={dates(identity?.registeredAt)}/><Row label="最近登录" value={dates(identity?.lastLoginAt)}/>
    </Group>
    {/* 摘要和右栏同一写法：人数读不全时只写这件事并默认展开（DP-04、PG-53）。 */}
    <Group title="首充与邀请统计" open={opens("首充与邀请统计")} summary={statisticsSummaryStale ? "刷新失败" : countsHead || `首充：${firstState}`} warn={!!countsHead || statisticsSummaryStale} note="首充是第一次成功充值或合格付费购机，含购机直接付款；赠送与试用不计入。" group={statisticsGroup} deniedInTitle failed={Boolean(error)} retry={statisticsRetry.onRetry} retrying={statisticsRetry.retrying} retryLabel={statisticsInFlight ? "重试中…" : "重试"} retryDetail={statisticsRetryError || "这次没读出这组统计，其他资料照常。"} errorTitle="首充与邀请加载失败" alertTone={statisticsGroup?.status === "ERROR" ? "danger" : "warn"} live={statisticsLive}>
      {/* 这一组的名称列按最长的「团队奖励范围内（人）」放宽（DESIGN.md 名称列按组定宽）。 */}
      <div className="m3-invite-group" aria-busy={statisticsInFlight || undefined}>{statisticsStale(false)}<NodeRow label="首充状态">{firstStateNode}</NodeRow><Row label="首充来源" value={firstSource}/><Row label="首充时间" value={firstConfirmed && statistics?.first.succeededAt ? dates(statistics.first.succeededAt) : "-"}/><NodeRow label="首充金额">{firstConfirmed && statistics?.first.amount != null && statistics.first.currency ? `${grouped(statistics.first.amount)} ${nexGridBrandText(statistics.first.currency)}` : EMPTY}</NodeRow>
      {/* 同一个数一页只写一处（ST-74）：统计和资金两组都读到时，累计业绩额只写在账户资金里；资金组读不到时写在这里。 */}
      {(perfOfProfile.both || (!profile?.performance && profile?.finance.status === "READY")) ? <div className="cvp-row"><span className="k">累计业绩额</span><span className="v"><button type="button" className="rd-link m3-profile-link" onClick={()=>open360("账户资金")}>见下方账户资金</button></span></div> : <NodeRow label="累计业绩额">{cumulativeReason ? `— · ${cumulativeReason}` : <>{cumulativeText}（自 2026-11-20 起）</>}</NodeRow>}
      {countRows(false)}
      {statistics?.lifetime.map(row=>{const invited=statistics.invitations.deposits.find(item=>item.currency===row.currency)?.deposits;return <div key={row.currency}><h4>{nexGridBrandText(row.currency)} · 累计</h4>{/* 展开视图是详情，金额写完整值，币种在小标题里（TX-20、TX-21，BUG-652）；侧栏摘要卡照旧用紧凑写法。 */}<NodeRow label="本人充值">{statisticMoney(row.deposits, true)}</NodeRow><NodeRow label="团队成员充值">{statisticMoney(invited, true)}</NodeRow></div>;})}
      </div>
    </Group>
    {/* 账户资金表：B153 的累计、提现中、可用余额和旧 /360 的余额各自读取、各自失败。旧资金组没读成时表照样放在组里（available），失败卡另写（ST-40）。 */}
    {(() => {
      const fundBlock = <>
        {!fundRead ? <p className="m-admin-muted" role="status">正在加载累计和提现中…</p> : fundRead.absent ? <p className="m-admin-muted">这里暂时看不到资金</p> : fundRead.error && <BlockState state="error" compact title="累计和提现中加载失败" detail={fundRead.error} onRetry={() => setFundRetry(n => n + 1)} retryLabel="重试" />}
        {fundCodes.length > 0 && <Table label="账户资金"><thead><tr><Th>项目</Th>{fundCodes.map(code=><Th key={code} align="right">{nexGridBrandText(code)}</Th>)}</tr></thead><tbody>
          {fundRows.filter(item => fundRowShown(item.fields)).map(item=><Tr key={item.key}><Td>{item.label}</Td>{fundCodes.map(code=>{ const f = fundOf(code); return <Td key={code} align="right">{f ? item.cell(f) : EMPTY}</Td>; })}</Tr>)}
          {Object.entries(financeLabels).map(([key,label])=><Tr key={key}><Td>{label}</Td>{fundCodes.map(code=>{ const row = legacyOf(code); return <Td key={code} align="right">{row ? financeCell(row,key) : EMPTY}</Td>; })}</Tr>)}
          {fundRowShown(["available"]) && <Tr><Td>可用余额</Td>{fundCodes.map(code=>{ const f = fundOf(code); return <Td key={code} align="right">{f ? fundMoney(f, f.available, "可用余额", "available") : EMPTY}</Td>; })}</Tr>}
        </tbody></Table>}
      </>;
      const financeReady = profile?.finance.status === "READY";
      return <Group title="账户资金（全历史）" open={opens("账户资金（全历史）")} summary={fundCodes.length ? `${fundCodes.length} 个币种` : "暂无可信资料"} note="普通资金项按原币写；累计业绩额只算 USDT，自 2026-11-20 起。" {...groupReadProps("finance")} failed={Boolean(error)} available={financeReady ? undefined : fundBlock}>
      <div className="cvp-row"><span className="k">累计业绩额<Explain label="累计业绩额怎么算" content={<><p>这位客户自 2026-11-20 22:57 起的入金减提现，只算 USDT。</p><p>{PERFORMANCE_UPDATE_NOTE}来源或归属等资料不全时，仍会标明哪些数据尚未核实。</p><dl className="m3-perf-rows"><div><dt>购机直接付款</dt><dd>算入金，只算一次</dd></div><div><dt>退款退回余额</dt><dd>不扣；客户把钱提走时按提现扣</dd></div><div><dt>直付退到站外</dt><dd>核实后在核实的那个月扣回</dd></div></dl></>} /></span><span className="v">{cumulativeText}{cumulativeReason && <span className="m3-perf-reason">{cumulativeReason}</span>}</span></div>
      {!fundCodes.length && <p className="m-admin-muted">尚无可信币种资金资料，累计未知。</p>}
      {financeGaps.length > 0 && <Notice tone="warn" action={!financeStale && financeGaps.some(gap => gap.state !== "FORBIDDEN") ? <Button size="sm" loading={financeRereading} loadingText="重试中…" onClick={()=>void retryGroup("finance")}>重试</Button> : undefined}>部分资金资料暂时无法确认 <Explain label="哪些项目" content={financeGaps.map(gap => <p key={gap.state}>{gap.text}</p>)}/></Notice>}
      {financeReady && fundBlock}
    </Group>;
    })()}
    <Fold inset title="资金流水" {...recordFold("资金流水")} alert={Boolean(pageError.flows)} summary={pageError.flows ? "加载失败" : flowGroup?.status === "READY" ? `${show(flowGroup.data?.total)} 条` : flowGroup?.status === "FORBIDDEN" ? "· 无权限" : "打开后查看"}>
      <div className="m3-profile-flow-filters">
        <Field label="币种"><Select aria-label="流水币种" value={currency} onChange={value=>{setCurrency(value);setFlowPage(1);}} options={[{value:"",label:"全部币种"},...fundCodes.map(code=>({value:code,label:nexGridBrandText(code)}))]}/></Field>
        <Field label={<>详细状态<Explain label="详细状态是什么" content="按单子的原始状态筛，和行展开后的「详细状态」同名。提现行的「状态」写的是提现走到哪一步。" /></>}>{control=><div className="m3-flow-status" onBlur={e=>{ if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setStatusQuery(flowStatusText); }}>
          <SearchSelect {...control} aria-label="详细状态" placeholder="全部详细状态" value={statusQuery} onChange={setStatusQuery} options={statusOptions} selected={flowStatus} empty="没有匹配的详细状态"
            onSelect={value=>{setFlowStatus(value);setStatusQuery(value ? flowStatusLabel(value) : "");setFlowPage(1);}} />
        </div>}</Field>
        <Field label={`起始日期（${businessZone().label}）`}>{control=><Input {...control} type="date" value={from} onChange={e=>{setFrom(e.target.value);setFlowPage(1);}}/>}</Field>
        <Field label="结束日期（不含）">{control=><Input {...control} type="date" value={to} onChange={e=>{setTo(e.target.value);setFlowPage(1);}}/>}</Field>
      </div>
      <div className="m3-flow-tools"><Button size="sm" variant="ghost" disabledReason={flowFiltered ? undefined : "没有筛选条件"} onClick={clearFlowFilters}>清除筛选</Button></div>
      {pageError.flows ? <BlockState state="error" compact title="资金流水加载失败" detail={pageError.flows} onRetry={()=>setPageRetry(n=>n+1)} retryLabel="重试" />
        : flowGroup && flowGroup.status !== "READY" ? <BlockState state={flowGroup.status === "ERROR" ? "error" : "empty"} compact title={flowGroup.status === "FORBIDDEN" ? "无权限" : flowGroup.status === "ERROR" ? "资金流水加载失败" : "资金流水暂时无法确认"} onRetry={flowGroup.status === "FORBIDDEN" ? undefined : ()=>setPageRetry(n=>n+1)} retryLabel="重试" />
        : <>
          <Table label="资金流水" className="m3-flow-table">
            <colgroup><col className="m3-flow-col-main" /><col className="m3-flow-col-kind" /><col className="m3-flow-col-status" /><col className="m3-flow-col-amount" /></colgroup>
            <thead><Tr><Th>提交时间 · 单号</Th><Th>类型</Th><Th>状态</Th><Th align="right">{currency ? `金额（${nexGridBrandText(currency)}）` : "金额"}</Th></Tr></thead>
            <tbody>{!flowGroup ? <TableMessage columns={4} role="status">正在加载流水…</TableMessage>
              : !flows.length ? flowFiltered ? <TableMessage columns={4}>没有符合条件的流水。<Button size="sm" variant="ghost" onClick={clearFlowFilters}>清除筛选</Button></TableMessage> : <TableMessage columns={4}>暂无资金流水；客户充值或提现后会显示在这里。</TableMessage>
              : flows.map(flowRow)}</tbody>
          </Table>
          {flowPager && <Pager label="资金流水" {...flowPager} loading={!flowGroup} sizes={[10, 20, 50, 100]} onPage={setFlowPage} onPageSize={size => { setFlowPageSize(size); setFlowPage(1); }} />}
        </>}
    </Fold>
    <Group title="风险信息" open={opens("风险信息")} summary={isRobot ? "没有风险等级" : riskLevel} note="这里只有风险等级。风险案件和账户安全明细要有对应权限的账号在用户详情里看。" {...groupReadProps("risk")} failed={Boolean(error)}>{isRobot ? <p className="m-admin-muted">机器人不进风控，没有风险等级。</p> : <><NodeRow label="风险等级"><StatusTag tone={riskLevel === "低风险" ? "ok" : riskLevel === "中风险" ? "warn" : riskLevel === "高风险" ? "danger" : "neutral"}>{riskLevel.replace(/风险$/, "")}</StatusTag></NodeRow>{profile?.risk.data?.serviceExplanation ? <div className="m3-profile-explanation"><span>服务说明</span><p>{show(profile.risk.data.serviceExplanation)}</p></div> : <Row label="服务说明" value={null}/>}<Row label="评估时间" value={dates(profile?.risk.data?.evaluatedAt)}/></>}</Group>
    {view360 && paymentSecurityPort && <PaymentSecurityBlock key={`${paymentScope}|modal|${paymentSecurityPort.key}`} port={paymentSecurityPort} reloadKey={profileScope} userLabel={paymentUserLabel} canRelease={canReleasePayment} writeBlockedReason={accountActionsBlockedByRobot ? ROBOT_WRITE_BLOCKED : invitationWriteBlock} onWriteBusy={setPaymentWriteBusy} retryMissingRelease onOpenDetail={openPaySub} />}
    <Fold inset title="设备信息" explain={deviceScope} {...recordFold("设备信息")} alert={Boolean(pageError.devices)}
      closedReason={deviceView && <span className="m3-device-summary">持有 {deviceView.heldText} · 在网 {deviceView.online}</span>}
      summary={pageError.devices ? "加载失败" : deviceView ? null : deviceGroup ? statusText[deviceGroup.status] : "正在加载…"}>
      {pageError.devices ? <div role="alert">{pageError.devices}<Button size="sm" onClick={()=>setPageRetry(n=>n+1)}>重试设备</Button></div> : !deviceGroup ? <p role="status">正在加载设备…</p> : deviceGroup.status !== "READY" ? <p>{statusText[deviceGroup.status]}<Button size="sm" onClick={()=>setPageRetry(n=>n+1)}>重试设备</Button></p> : <>
        {deviceView?.rows}
        <p className="m-admin-muted">设备记录（含历史）</p>
        {!devices.length && <p>没有设备记录。</p>}
        {devices.map((row, i) => <ProfileDevice key={String(row.id ?? i)} row={row}/>)}
      </>}
      {devicePager && (typeof devicePager.total === "number" ? <Pager label="设备信息" total={devicePager.total} page={devicePager.page} pageSize={devicePager.pageSize} loading={!deviceGroup} sizes={deviceSize.sizes} onPage={setDevicePage} onPageSize={deviceSize.onPageSize} /> : devicePager.hasRows && <div className="rd-pager" data-list-pager="" data-list-label="设备信息"><span className="rd-pager-range">第 {devicePager.page} 页 · 共 — 条</span><div className="rd-pager-tools"><span className="rd-pager-size"><Select aria-label="设备信息每页条数" disabled={!deviceGroup} value={String(devicePager.pageSize)} onChange={value => deviceSize.onPageSize(Number(value))} options={deviceSize.sizes.map(size => ({ value: String(size), label: `${size} 条/页` }))} /></span><Button size="sm" aria-label="设备信息 上一页" disabled={!deviceGroup || devicePage<=1} onClick={()=>setDevicePage(devicePage-1)}>上一页</Button><Button size="sm" aria-label="设备信息 下一页" disabled onClick={()=>setDevicePage(devicePage+1)}>下一页</Button></div></div>)}
    </Fold>
    {gifts && <M3GiftCodes key={profileAuthorization} {...gifts} {...recordFold("礼品码")}
      open={recordSection === null ? giftAlert : recordSection === "礼品码"} />}
    <Group title="标签与内部备注" {...recordFold("标签与内部备注")} summary={`${tags.length} 个标签 · ${asRows(annotations?.notes).length} 条备注`} {...groupReadProps("annotations")} failed={Boolean(error)}
      available={(annotations || systemTags?.length || isRobot) ? <><p className="rd-form-group-title">系统标签（只读）</p><div className="m3-profile-tags">{isRobot && !systemTags?.includes(ROBOT_LABEL) && <span>{ROBOT_LABEL}</span>}{systemTags?.map(t=><span key={String(t)}>{show(t)}</span>)}</div></> : undefined}>
      {/* 资料重读期间标签和备注都不能改：原因在这一组顶上常显一次（OP-126）；有更优先的原因（不能写、正在保存、上次刷新失败）时不写。 */}
      {writable && !writing && !annotationsStale && invitationWriteBlock && <p className="rd-toolbar-note">{invitationWriteBlock}</p>}
      {/* 原操作还没处理完：标签和备注的入口都停用，原因和去处在这一组顶上常显一次（OP-126），说法和发送框旁一致；这一组在弹窗里时发送框被盖住，原因要写全。 */}
      {writable && !writing && !annotationsStale && annotationBlock && <Notice tone="warn" action={onShowLockedOperation && <Button size="sm" onClick={() => { setView360(false); onShowLockedOperation(); }}>去看原操作</Button>}>{annotationBlock}处理完原操作前，标签和备注不能改。</Notice>}
      {/* 已保存、正在读回最新资料：编辑入口都禁用着，原因在这里常显一次（OP-126，R25）。 */}
      {writable && readingBack && <p className="rd-toolbar-note">保存后正在加载最新资料，读完再编辑</p>}
      <p className="rd-form-group-title">自定义标签</p><div className="m3-profile-tags">{Array.isArray(annotations?.customTags)&&annotations.customTags.map(t=><span key={String(t)}>{show(t)} {!readOnlyAnnotations && <IconButton aria-label={`删除标签 ${show(t)}`} disabled={!writable||writing||annotationsStale} disabledReason={writable && !writing && !annotationsStale ? annotationBlock ?? invitationWriteBlock : undefined} onClick={()=>void annotate(id=>ctx.removeCustomerTag(id,String(t)),()=>{})}><Icon name="x" size={12}/></IconButton>}</span>)}</div>
      {writable&&<div className="m3-profile-editor"><Field label="新标签">{control=><Input {...control} value={tag} maxLength={30} disabled={!writable||writing||statisticsRetrying||annotationsStale||Boolean(annotationBlock)} onChange={e=>setTag(e.target.value)}/>}</Field><Button size="sm" disabled={!writable||writing||annotationsStale||!tag.trim()} disabledReason={writable && !writing && !annotationsStale && tag.trim() ? annotationBlock ?? invitationWriteBlock : undefined} onClick={()=>void annotate(id=>ctx.addCustomerTag(id,tag.trim()),()=>setTag(""))}>添加标签</Button></div>}
      {asRows(annotations?.notes).length === 0 ? <p className="m-admin-muted">暂无内部备注。</p> : <Timeline label="内部备注" entries={asRows(annotations?.notes).map((r,i) => ({
        id: String(r.id ?? i), actor: show(r.authorName ?? r.author), actorIdentity: r.authorIdentity, at: String(r.createdAt ?? ""),
        action: <div className="m3-profile-note-event"><span className="rd-pre">{show(r.text)}</span>{!readOnlyAnnotations && <Button size="sm" disabled={!writable||writing||annotationsStale} disabledReason={writable && !writing && !annotationsStale ? annotationBlock ?? invitationWriteBlock : undefined} onClick={()=>ctx.openActionConfirm({action:"删除内部备注",briefKind:"note-delete",detail:"删除后这条备注不再显示。",facts:<Facts><Fact k="客户">{userNicknameText(show(identity?.nickname), identity?.phoneMasked)}</Fact><Fact k="备注内容">{show(r.text)}</Fact></Facts>,effect:<><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag/></>,confirmLabel:"确认删除备注",confirmTone:"danger",reasonMin:8,reasonMax:200,run:async(reason)=>{let failure="";if(!await annotate(id=>ctx.removeCustomerNote(id,String(r.id),reason,message=>{failure=message;}),()=>{},true))throw new Error(failure||"备注没有删除成功，请核对客户归属和原备注。");return true;}})}>删除备注</Button>}</div>,
      }))} />}
      {writable&&<div className="m3-profile-editor"><Field label="新内部备注">{control=><Textarea {...control} value={note} maxLength={1000} disabled={!writable||writing||statisticsRetrying||annotationsStale||Boolean(annotationBlock)} onChange={e=>setNote(e.target.value)}/>}</Field><Button size="sm" disabled={!writable||writing||annotationsStale||!note.trim()} disabledReason={writable && !writing && !annotationsStale && note.trim() ? annotationBlock ?? invitationWriteBlock : undefined} onClick={()=>void annotate(id=>ctx.addCustomerNote(id,note.trim()),()=>setNote(""))}>保存备注</Button></div>}
      {!writable&&<p className="m-admin-muted">只读 <Explain label="谁能修改标签和备注" content={conversation ? "只有这位客户当前的专属客服能改，客服主管审阅时只读。" : "还没有服务会话，标签和备注只读。发出第一条消息后，专属客服就能修改。"}/></p>}{writeError&&<p role="alert">{writeError}</p>}
    </Group>
    <Group title="服务与维护" open={opens("服务与维护")} summary={advisorName ? <>当前专属客服 <AdminIdentityInline identity={advisor?.agentIdentity} fallback={String(advisorName)} /></> : service?.assignmentState === "UNBOUND" ? "无专属客服" : service?.assignmentState === "BOUND" ? "专属客服名字没读到" : "专属客服未知"} {...groupReadProps("service")} failed={Boolean(error)}>
      <div className="cvp-row"><span className="k">当前专属客服</span><span className="v m3-profile-advisor"><SupportAvatar name={String(advisorName??"专属客服")} size={22} path={advisorId&&service?.advisorAvatar?advisorAvatarPath(advisorId,customerId):undefined} version={typeof (service?.advisorAvatar as Record<string,unknown>|undefined)?.version==="number"?(service?.advisorAvatar as {version:number}).version:undefined}/>{advisorName ? <AdminIdentityInline identity={advisor?.agentIdentity} fallback={String(advisorName)} /> : service?.assignmentState === "UNBOUND" ? <span className="rd-weak">无</span> : service?.assignmentState === "BOUND" ? `${EMPTY} · 名字没读到` : EMPTY}</span></div><Row label="归属状态" value={labelState(service?.assignmentState)}/>{assignmentSource && <Row label="绑定来源" value={assignmentSource}/>}<NodeRow label="会话状态">{service?.conversationCount===0?<span className="rd-weak">无</span>:labelState(serviceConversationStatus)}</NodeRow><Row label="账户活动" value={labelState(service?.activityStatus)}/><Row label="主动维护" value={service?.maintenanceEnabled==null?"未知":service.maintenanceEnabled?"正常维护":"不再维护"}/><Row label="有效活动" value={dates(service?.lastEffectiveAt)}/><Row label="下次维护" value={dates(service?.nextMaintenanceAt)}/><Row label="最近服务" value={dates(lastServiceAt)}/><Row label="首次待联系" value={service?.firstContact}/><Row label="待专属客服回复" value={waitingReply}/>
      {transferEntry && <div className="m3-profile-actions">{accountActionsBlockedByRobot || profileBlock ? <Button size="sm" disabledReason={accountActionsBlockedByRobot ? ROBOT_WRITE_BLOCKED : profileBlock}>维护状态与正式转绑</Button> : <a className="rd-btn" data-variant="secondary" data-size="sm" href={`/service/overview?customerId=${customerId}&action=transfer`}><span className="rd-btn-face">维护状态与正式转绑</span></a>}</div>}
    </Group>
    <Fold inset title="最近服务记录" {...recordFold("最近服务记录")} summary={conversation?.detailReady ? `最近 ${Math.min(4, conversation.messages.length)} 条` : "打开后查看"}>
      {!conversation ? <p>{profile?.service.status === "READY" && service?.conversationCount === 0 ? "暂无服务记录。" : "尚未打开服务会话，可从历史会话查看记录。"}</p>
        : !conversation.detailReady ? <p role={messageError ? "alert" : "status"}>{messageError ? `服务记录加载失败：${messageError}` : "正在加载服务记录…"}{messageError && <Button size="sm" onClick={onRetryMessages}>重试服务记录</Button>}</p>
        : <Timeline label="最近服务记录" entries={conversation.messages.slice(-4).map((message,index) => ({
          id: String(message.id ?? index),
          actorIdentity: message.sourceSenderType === "AGENT" ? message.senderIdentity : undefined,
          actor: message.sourceSenderType === "SYSTEM" || message.sourceSenderType === "INTERNAL" ? "系统" : message.sender === "agent" ? message.agentName || "历史专属客服" : conversation.customer || "客户",
          at: Number.isFinite(message.ts) && message.ts > 0 ? new Date(message.ts).toISOString() : "",
          action: <span className="rd-pre">{message.kind === "IMAGE" ? "[图片]" : message.text || "服务记录无正文"}</span>,
          detail: message.authorConfidence !== "VERIFIED" && message.sourceSenderType !== "SYSTEM" && message.sourceSenderType !== "INTERNAL" ? "作者身份未确认" : undefined,
        }))} />}
    </Fold>
    <Fold inset title="维护记录" {...recordFold("维护记录")} alert={Boolean(maintenanceError)} summary={maintenanceError ? "加载失败" : maintenance ? `执行 ${maintenance.totalExecutions} 次` : "正在加载…"}>
      {maintenanceError ? <p role="alert">{maintenanceError}<Button size="sm" onClick={()=>setReload(n=>n+1)}>重试维护记录</Button></p> : !maintenance ? <p>正在加载…</p> : <>
        <Row numeric="count" label="维护执行次数" value={maintenance.totalExecutions}/><Row numeric="count" label="维护周期总数" value={maintenance.totalCycles}/>
        <Timeline label="维护记录" entries={[
          ...maintenance.executions.map(r => ({ id: `execution:${r.id}`, action: "人工联系", actor: "操作者未提供", at: r.occurredAt })),
          ...maintenance.cycles.map(r => ({ id: `cycle:${r.id}`, action: "维护周期开启", actor: "系统", at: r.occurredAt,
            detail: r.state === "SUCCEEDED" ? "成功周期" : r.state === "OPEN" ? "等待新的有效活动" : r.state === "STOPPED" ? "已停止" : r.state === "TRANSFERRED" ? "已正式转绑" : "未知", tone: r.state === "OPEN" ? "warn" as const : undefined })),
        ]} />
      </>}
      {maintenancePager && maintenancePager.total > 0 && (() => {
        const maintPages = Math.ceil(maintenancePager.total / maintenancePager.pageSize);
        return <div className="rd-pager" data-list-pager="" data-list-label="维护记录"><span className="rd-pager-range">第 {maintenancePager.page} / {maintPages} 页</span><div className="rd-pager-tools"><span className="rd-pager-size"><Select aria-label="维护记录每类条数" disabled={!maintenance} value={String(maintenancePager.pageSize)} onChange={value => maintenanceSize.onPageSize(Number(value))} options={maintenanceSize.sizes.map(size => ({ value: String(size), label: `每类 ${size} 条` }))} /></span><Button size="sm" aria-label="维护记录 上一页" disabled={!maintenance || maintenancePage<=1} onClick={()=>setMaintenancePage(maintenancePage-1)}>上一页</Button><Button size="sm" aria-label="维护记录 下一页" disabled={!maintenance || maintenancePage>=maintPages} onClick={()=>setMaintenancePage(maintenancePage+1)}>下一页</Button></div></div>;
      })()}
    </Fold>
    <Fold inset title="历史会话" explain="只显示你有权查看的。总数按这位客户的全部会话算。" {...recordFold("历史会话")} summary={typeof service?.conversationCount === "number" && service.conversationCount !== history.length ? `可看 ${history.length} / 共 ${service.conversationCount}` : `${history.length} 段`}>
      <RecordList label="历史会话" records={history.slice((historyPage-1)*historySize.pageSize,historyPage*historySize.pageSize).map(c => ({ id: c.id,
        value: onHistory ? <Button size="sm" onClick={()=>{setView360(false);onHistory(c.id);}}>{c.status === "open" ? "进行中" : "已结束"}</Button> : c.status === "open" ? "进行中" : "已结束",
        object: c.owner !== "Unassigned" ? <AdminIdentityInline identity={c.ownerAgentIdentity} fallback={c.owner} /> : c.ownerUnbound ? ownerLabel(c.owner) : c.ownerAgentId ? `${EMPTY} · 专属客服名字没读到` : EMPTY, at: Number.isFinite(c.lastTs) && c.lastTs > 0 ? new Date(c.lastTs).toISOString() : undefined, reference: c.id,
      }))} />
      <Pager label="历史会话" total={history.length} page={historyPage} pageSize={historySize.pageSize} sizes={historySize.sizes} onPage={setHistoryPage} onPageSize={historySize.onPageSize} />
    </Fold>
    {accountEntry && <Fold inset title="账户操作" defaultOpen={opens("账户操作")} summary={accountActionsBlockedByRobot ? (accountLinks.length ? "仅可查看 · 写操作不可用" : "写操作不可用") : hasAccountEntry ? `${accountActions.length + accountLinks.length} 项可用` : "这个账号不能办"}>
      {accountLinks.length > 0 && <div className="m3-profile-actions">
        {accountLinks.map(([label,anchor])=><a key={anchor} className="rd-btn" data-variant="secondary" data-size="sm" href={`/users/search/${encodeURIComponent(customerId)}#${anchor}`}><span className="rd-btn-face">{label}</span></a>)}
      </div>}
      {accountActions.length > 0 && <div className="m3-profile-actions">
        {accountActions.map(([key,label,path])=>accountActionsBlockedByRobot || profileBlock ? <Button key={key} size="sm" variant={key === "freeze" ? "danger-outline" : "secondary"} disabledReason={accountActionsBlockedByRobot ? ROBOT_WRITE_BLOCKED : profileBlock}>{label}</Button> : <a key={key} className="rd-btn" data-variant="secondary" data-size="sm" href={`${path}?userCode=${encodeURIComponent(String(identity?.userNo))}&userId=${encodeURIComponent(customerId)}${path==="/users/actions"?`&source=${source}`:""}&returnTo=${encodeURIComponent("/service/sessions?customerId="+customerId)}`}><span className="rd-btn-face">{label}</span></a>)}
      </div>}
      {!accountActionsBlockedByRobot && !canResetPassword && <p className="m-admin-muted m3-account-note">重置密码：{passwordWho}</p>}
      {!accountActionsBlockedByRobot && accountActions.length < 3 && <p className="m-admin-muted m3-account-note">冻结、恢复账户、调整余额：{accountWho}</p>}
    </Fold>}
    <p className="m3-profile-updated">资料更新时间：<ListTime value={profile?.identity.evaluatedAt} />{businessListTime(profile?.identity.evaluatedAt).iso && `（${businessZone().label}）`}</p>
    </>}
  </div>;
  return <div className="m3-customer-sidebar">
    <header className="m3-profile-identity"><SupportAvatar name={userNicknameText(String(identity?.nickname ?? "客户"), identity?.phoneMasked)} path={identity?.avatar ? customerAvatarPath(customerId) : undefined} size={44}/><div><h3 className="m3-profile-name" title={userNicknameText(show(identity?.nickname), identity?.phoneMasked)}><span className="m3-profile-nick">{identity?.nickname == null ? "客户资料不完整" : userNicknameText(show(identity.nickname), identity?.phoneMasked)}</span>{levelSummary && <span className="m3-profile-level">{levelSummary}</span>}</h3><p className="m3-profile-meta"><span className="m3-profile-uid">用户编码 <span className="m-user-code">{identity?.userNo == null ? EMPTY : show(identity.userNo)}</span></span>{profilePhone && <span className="m3-profile-uid m3-profile-phone">手机号 <span className="m-user-code">{profilePhone}</span></span>}{advisorName && <span className="m3-profile-owner">当前专属客服 <AdminIdentityInline identity={advisor?.agentIdentity} fallback={String(advisorName)} /></span>}{inviter && <span className="m3-profile-owner m3-profile-inviter">邀请人 <InviterValue view={inviter} /></span>}</p></div></header>
    {!scopeDenied && <div className="m3-profile-entries"><Button size="sm" onClick={()=>open360()}>在本页展开资料</Button>{(!onFullProfileNavigate || reach(`/service/customers/${customerId}`, ["service_m1_read", "service_m3_read"])) && <a onClick={onFullProfileNavigate} className="rd-btn m3-profile-full" data-variant="secondary" data-size="sm" href={`/service/customers/${encodeURIComponent(customerId)}${profileSearch ? `?${profileSearch}` : ""}`}><span className="rd-btn-face">查看完整客户档案</span></a>}</div>}
    {!scopeDenied && accountActionsBlockedByRobot && <div className="m3-profile-robot"><p className="rd-toolbar-note">{ROBOT_WRITE_BLOCKED}</p><RobotAdminLink href={robotAdminHref} variant="ghost" /></div>}
    {view360 && <Modal title={payFrame?.step === "confirm" ? payFrame.title : "客户资料全部分组"} icon={paySub ? "shield" : "users"} wide busy={Boolean(payFrame?.busy)} dirty={Boolean(payFrame?.dirty)} inputScope={payFrame?.step}
      sub={paySub ? payFrame?.step === "confirm" ? <StatusTag tone="progress" filled>立即生效</StatusTag> : paymentUserLabel : undefined}
      onClose={()=>setView360(false)} footer={paySub ? payFrame?.footer ? <div ref={setPayFooter} className="m3-pay-foot" /> : undefined : <Button onClick={()=>setView360(false)}>{source === "M1" ? "关闭" : "返回会话"}</Button>}>
      {paySub && paymentSecurityPort && <PaymentSecurityDetail key={`${paymentScope}|${paymentSecurityPort.key}|${paySub.id}`} port={paymentSecurityPort} recordId={paySub.id} userLabel={paymentUserLabel} objectNoun="客户" initialAction={paySub.release} retryMissingRelease writeBlockedReason={accountActionsBlockedByRobot ? ROBOT_WRITE_BLOCKED : invitationWriteBlock} onWriteBusy={setPaymentWriteBusy} onClose={closePaySub}
        host={{ footer: payFooter, backLabel: "返回客户资料全部分组", onBack: closePaySub, confirmInline: true, onFrame: setPayFrame }} />}
      <div hidden={Boolean(paySub)}>{body}</div>
    </Modal>}
    <div className="m3-profile-body" hidden={view360}>
      {profileFailed ? <BlockState state="error" compact title="客户资料加载失败" detail={error} onRetry={retryProfile} retryLabel="重试" />
        : error && <div className="m3-profile-state" role="alert">{error}<button type="button" className="m3-profile-link" onClick={retryProfile}>重新加载资料</button></div>}
      {!scopeDenied && <>
        {!profileFailed && summaryState("identity")}
        {!view360 && paymentSecurityPort && <PaymentSecurityBlock key={`${paymentScope}|sidebar|${paymentSecurityPort.key}`} port={paymentSecurityPort} reloadKey={profileScope} userLabel={paymentUserLabel} canRelease={canReleasePayment} writeBlockedReason={accountActionsBlockedByRobot ? ROBOT_WRITE_BLOCKED : invitationWriteBlock} onWriteBusy={setPaymentWriteBusy} retryMissingRelease onOpenDetail={openPaySub} />}
        {!profileFailed && <>
        <section className="m3-profile-section"><div className="m3-profile-heading"><h4>风险研判<Explain label="风险研判的说明" content="这里只有风险等级。风险案件和账户安全明细要有对应权限的账号在用户详情里看。"/></h4>{detailLink("风险信息")}</div>{isRobot ? <p className="m3-profile-state">机器人不进风控，没有风险等级。</p> : summaryState("risk")}{!isRobot && profile?.risk.status === "READY" && <div className="m3-profile-risk" data-tone={riskLevel === "低风险" ? "low" : riskLevel === "中风险" ? "medium" : riskLevel === "高风险" ? "high" : "unknown"}><span>{riskLevel}</span><p>{typeof risk?.serviceExplanation === "string" && risk.serviceExplanation ? risk.serviceExplanation : <>评估时间 <span className="rd-keep">{dates(risk?.evaluatedAt)}{dates(risk?.evaluatedAt) !== EMPTY ? `（${businessZone().label}）` : ""}</span></>}</p></div>}</section>
        <section className="m3-profile-section" data-counts-scope=""><div className="m3-profile-heading"><h4>资金概览</h4><div>{fundCodes.length > 1 ? <div className="m3-profile-currency"><Select aria-label="资金摘要币种" value={String(summaryCode)} onChange={setSummaryCurrency} options={fundCodes.map(code=>({value:code,label:nexGridBrandText(code)}))}/></div> : <span>{summaryCode == null ? "币种未同步" : summaryUnit}</span>}{detailLink("账户资金")}</div></div>{summaryState("finance", financeFocus.arm)}{fundState}{fundCells.length > 0 && <div className="m3-profile-funds">{fundCells.map(cell => {
          const reason = fundReasonOf(fundNow, ...cell.fields);
          const sub = cell.value === null ? (cell.key === "unfinished" && cell.sub) || (SHORT_FUND_REASON[reason ?? ""] ?? "暂时无法确认") : cell.sub;
          const value = cell.value === null ? EMPTY : amountDisplay(cell.value);
          return <button type="button" key={cell.key} onClick={()=>open360("账户资金")} title={cell.value === null ? `${cell.label}：${fundReasonText(reason)}` : `${cell.label} ${value} ${fundUnit}`}><span>{cell.label}</span><strong data-empty={cell.value === null || Number(cell.value) === 0 ? "" : undefined}>{value}{cell.value !== null && <small>{fundUnit}</small>}</strong>{sub && <em className="m3-profile-fund-sub">{sub}</em>}</button>;
        })}</div>}</section>
        <section className="m3-profile-section"><div className="m3-profile-heading"><h4>客户标签</h4>{detailLink("标签与内部备注", readOnlyAnnotations ? "查看" : "管理")}</div>{annotationsRetained && annotationState}{(!annotationState || tags.length > 0) && <div className="m3-profile-tags">{tags.length ? tags.map((tag,index)=><span key={`${tag}:${index}`}>{tag}</span>) : <p className="m3-profile-state">暂无标签。</p>}</div>}{!annotationsRetained && annotationState}{profile?.annotations.status === "READY" && <><div className="m3-profile-heading"><h4>最新内部备注</h4>{detailLink("标签与内部备注", readOnlyAnnotations ? "查看" : "管理")}</div>{latestNote ? <p className="m3-profile-note" title={show(latestNote.text)}>{show(latestNote.text)}</p> : <p className="m3-profile-state">暂无内部备注。</p>}</>}</section>
        </>}
        <Fold inset title="账户与设备" explain={<><p>{deviceScope}</p><p>时间为{businessZone().label}。</p></>} actions={detailLink("设备信息")} alert={Boolean(pageError.devices)||deviceGroup?.status==="ERROR"}
          closedReason={deviceView && <span className="m3-device-summary">在网 {deviceView.online} / 持有 {deviceView.heldText}</span>}
          summary={pageError.devices ? "设备读取失败" : deviceView ? null : deviceGroup ? statusText[deviceGroup.status] : "正在加载设备…"}>
          {pageError.devices ? <p className="m3-profile-state" role="alert">{pageError.devices}<button type="button" className="m3-profile-link" onClick={()=>setPageRetry(n=>n+1)}>重试设备</button></p> : !deviceGroup || deviceGroup.status !== "READY" ? <p className="m3-profile-state">{deviceGroup ? statusText[deviceGroup.status] : "正在加载设备…"}<button type="button" className="m3-profile-link" onClick={()=>setPageRetry(n=>n+1)}>重新加载</button></p> : deviceView?.rows}
          {!profileFailed && <><Row label="地区" value={identity?.region}/><Row label="注册时间" value={dates(identity?.registeredAt)}/><Row label="最近登录" value={dates(identity?.lastLoginAt)}/><Row label="最近有效活动" value={dates(service?.lastEffectiveAt)}/></>}</Fold>
        {!profileFailed && (statisticsGroup?.status === "FORBIDDEN" ? <DeniedRow title="首充与邀请" /> : <Fold inset title="首充与邀请" actions={detailLink("首充与邀请统计")} alert={statisticsGroup?.status === "ERROR" || !!countsHead || statisticsSummaryStale} alertTone={statisticsGroup?.status === "ERROR" ? "danger" : "warn"} summary={statisticsGroup?.status === "READY" ? statisticsSummaryStale ? "刷新失败" : countsHead || `首充：${firstState}` : statisticsGroup ? statusText[statisticsGroup.status] : "正在加载…"}>{statisticsState ?? <div className="m3-invite-group" aria-busy={statisticsInFlight || undefined}>{statisticsStale(true)}<NodeRow label="首充状态">{firstStateNode}</NodeRow>{countRows(true)}<NodeRow label={`邀请累充（${nexGridBrandText(summaryCurrency)}）`}>{statisticMoney(statistics?.invitations.deposits.find(row=>row.currency===summaryCurrency)?.deposits, true)}</NodeRow><Row label="账户活跃" value={statistics?.activity.status === "AVAILABLE" ? statistics.activity.state === "ACTIVE" ? "活跃" : statistics.activity.state === "INACTIVE" ? "近期未活跃" : EMPTY : EMPTY}/></div>}{statisticsLive}</Fold>)}
        {gifts && <M3GiftCodes key={profileAuthorization} {...gifts} />}
        <section className="m3-profile-section"><div className="m3-profile-heading"><h4>快捷操作</h4></div><nav className="m3-profile-shortcuts" aria-label="客户快捷入口">{([["历史会话","历史会话","clock",undefined],["重置密码","账户操作","lock",accountActionsBlockedByRobot?ROBOT_WRITE_BLOCKED:canResetPassword?undefined:passwordHelp],["账户操作","账户操作","wallet",accountActionsBlockedByRobot?ROBOT_WRITE_BLOCKED:hasAccountEntry?undefined:accountHelp],[readOnlyAnnotations?"查看备注":"添加备注","标签与内部备注","doc",undefined]] as const).filter(([,section]) => accountEntry || section !== "账户操作").map(([label,section,icon,blocked])=><Button key={label} aria-label={`打开客户资料查看${label}`} disabledReason={blocked} onClick={()=>open360(section)}><span aria-hidden="true"><Icon name={icon} size={15}/></span>{label}</Button>)}</nav>{accountEntry && !accountActionsBlockedByRobot && (!canResetPassword || !hasAccountEntry) && <p className="m3-profile-state">账户操作受限 <Explain label="账户操作受限的说明" content={!canResetPassword && !hasAccountEntry ? "这个账号不能重置密码和办账户操作，把鼠标放到按钮上看谁能办。" : !canResetPassword ? "这个账号不能重置密码，把鼠标放到按钮上看谁能办。" : "这个账号不能办账户操作，把鼠标放到按钮上看谁能办。"} /></p>}</section>
      </>}
    </div>
  </div>;
}

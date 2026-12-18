"use client";
import { m1CustomerCode } from "./m1-customer-code";
import { ADMIN_ERROR_MESSAGES, displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { operatorNicknameText } from "@/lib/admin/brand-copy";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { useRouter } from "next/navigation";
import { Activity, ArrowRight, ChevronLeft, ChevronRight, CircleHelp, Clock3, Headset, ListChecks, MessageSquare, Moon, RefreshCw, Search, ShieldCheck, TriangleAlert, Users, UserRoundPlus, X } from "lucide-react";
import { amountDisplay, fmtNum } from "@/lib/format";
import { LIST_FUND_FIELD_LABEL, fundReasonText, type ListFundPath, type SupportListFunds } from "@/lib/admin/support-funds";
import { maintenanceCommands, type MaintenancePayload, type MaintenanceRecord } from "@/lib/admin/support-maintenance-commands";
import { businessZone, formatBusinessTimeCompact, parseBusinessTime } from "@/lib/admin/business-time";
import { fetchMRecentAdvisorConversations, type MSupportAgent } from "@/lib/admin/m-client";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import { supportClient, isSupportFundDenial, isSupportSessionExpired, isSupportScopeDenial, SupportClientError, isIndeterminateSupportError, type SupportAgentCandidate, type SupportCustomer, type SupportCustomerFilter, type SupportMaintenanceHistory, type SupportWorkbenchSnapshot, type SupportTeamOrder } from "@/lib/admin/m-support-client";
import { supportEnhancements, type SupportCustomerDetailWithProfile } from "@/lib/admin/m-support-enhancements";
import { useCustomerDeviceRead } from "@/lib/admin/use-customer-device-read";
import { useReasonRule } from "@/lib/admin/use-reason-rule";
import { visibleReasonLength } from "@/lib/admin/a2-client";
import { useReach } from "@/lib/nav/use-reach";
import { fixedOrders } from "@/lib/admin/support-opportunities";
import { bindingSourceLabels } from "@/lib/admin/support-binding-sources";
import { consumeSupportHomeM1Entry, isSupportHomeM1Entry, readM1BindingSource } from "@/lib/nav/support-home";
import { deviceCell, deviceColumns, useM1CustomerColumns, visibleDeviceColumns } from "./m1-customer-columns";
import { teamGrowthColumns } from "@/app/components/invitation/team-columns";
import { forgetDrawerSource } from "@/lib/nav/team-drawer-trip";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { SupportSeatRoleModal } from "./m1-overview";
import "./m-support-workbench.css";
import "./m1-personal-workbench.css";
import { SupportBulkComposer } from "./support-bulk-composer";
import { SupportAvatar, advisorAvatarPath } from "./support-avatar";
import { m1MayKeep, m1Stale, useM1Resume, useM1SectionRead, type M1SectionRead } from "./m1-refresh";
import { SelfAvatarEditor } from "./self-avatar-editor";
import { SelfImBar, type SelfImState } from "./m-im-views";
import { SelfInviteCodeBar } from "./m1-invite-code";
import { M1CustomerFunds } from "./m1-customer-funds";
import { readTransferTargets } from "./m1-customer-transfer";
import { invalidateProfileRead } from "./m3-customer-profile";
import { M3GiftCodes } from "./m3-gift-codes";
import { useM3GiftCodes } from "./use-m3-gift-codes";
import { M1StatisticDetails, maintenanceLabels, type MaintenanceChoice, type StatisticSource } from "./m1-statistic-details";
import type { SelfAvatarSnapshot } from "@/lib/admin/a1-client";
import type { MCtx } from "./types";
import { ROBOT_WRITE_BLOCKED, RobotAdminLink, RobotBadge, RobotNamed } from "../c7/robot-badge";
import { RecoveryPanel, recoveryTitle } from "../recovery-panel";
import { PaymentSecurityBlock, type PaymentSecurityState } from "@/app/components/payment-security/payment-security-block";
import { PaymentSecurityDetail, type PaymentSecurityFrame } from "@/app/components/payment-security/payment-security-card";
import { AdminIdentityInline, adminIdentityFullText, ListTime, BlockState, Button, Cell, Change, Check, ColumnPicker, Conclusion, Drawer, Explain, Facts, Fact, Field, FilterBar, FilterField, Fold, Input, JudgmentPoints, ListBand, Modal, Notice, PageTabs, Panel, useTabIds, Pager, Select, StatusTag, Table, TableLoading, TableMessage, Th, Td, Tr, Textarea, Timeline, type StateTone } from "@/app/components/rd";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { paymentSecurityPorts } from "@/lib/admin/payment-password-client";
import { COUNTS_FAILED_REASON, CountsFacts, InviterCell, InviterValue, useCountsRetryFocus, type CountsView } from "@/app/components/invitation/invitation-view";
import { InvitationCountsCell, invitationCountsHeaderExplain, invitationCountsView } from "@/app/components/invitation/invitation-counts-cell";
import { InviteesDrawer } from "@/app/components/invitation/invitees-drawer";
import { recentMembersView } from "@/app/components/invitation/use-team-members";
import {
  GROWTH_FAILED_REASON, TEAM_GROWTH_UNSUPPORTED_TABLE_NOTE,
  TeamAmountListCell, TeamFirstSevenListCell, TeamListCell, TeamNoStatsCell, TeamPaidGroupListCell,
  TeamRecentAmountListCell, TeamRecentDirectPaidListCell, TeamSelfPaymentListCell,
  TeamSortControls, TeamSortMark, TeamTh, TeamWindowSwitch, teamWindowLabel,
} from "@/app/components/invitation/team-cells";
import { formatUniformAmount } from "@/app/components/domain-views/c-tabs/c1-user-cells";
import { INVITATION_REREAD_BLOCK, inviterDetailView, inviterView, supportCountsView } from "@/app/components/invitation/wiring";
import { teamFreshness } from "@/lib/admin/team-display";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { teamTriggerElement } from "../c-tabs/c1-team-return";
import { readSupportFirstPage, teamReadFailure } from "@/lib/admin/team-members-client";
import { DEFAULT_TEAM_WINDOW, teamInvitationCounts, type TeamContext, type TeamRelation, type TeamWindow } from "@/lib/admin/team-statistics";
import { effectiveTeamOrder, readTeamOrder, teamForbidden, useMissingCustomerNotice, type useM1Team, type TeamFailure } from "./m1-team";

type Permission = "agent" | "supervisor" | "superadmin";
export type PersonalWorkbenchView = "dashboard" | "customers";
const PAGE_SIZES = [10, 20, 50, 100];
const PERSONAL_COLUMNS_ID = "m1-personal-customers-v3";
const metricDefs = [
  { key: "boundCustomers", label: "绑定客户", filter: "ALL", icon: Users, hint: "当前归属的客户" },
  { key: "windowActiveCustomers", label: "活跃客户", filter: "WINDOW_ACTIVE", icon: Activity, hint: "按活跃统计天数算" },
  { key: "dormantCustomers", label: "沉睡客户", filter: "DORMANT", icon: Moon, hint: "按沉睡判定天数计算" },
  { key: "dueMaintenanceCustomers", label: "待维护", filter: "DUE", icon: Clock3, hint: "需要主动联系的客户" },
  { key: "waitingReplyCustomers", label: "待专属客服回复", filter: "WAITING_REPLY", icon: MessageSquare, hint: "已读不会清除待回复" },
  { key: "firstContactCustomers", label: "首次待联系", filter: "FIRST_CONTACT", icon: UserRoundPlus, hint: "按本次归属计算" },
] as const;
const filters: Array<{ value: SupportCustomerFilter; label: string }> = [
  { value: "ALL", label: "全部客户" },
  { value: "TODO", label: "全部待办" },
  { value: "WINDOW_ACTIVE", label: "当前统计期活跃" },
  { value: "ACTIVE", label: "当前活跃" },
  { value: "DORMANT", label: "沉睡" },
  { value: "UNKNOWN", label: "未知" },
  { value: "DUE", label: "待维护" },
  { value: "WAITING_REPLY", label: "待回复" },
  { value: "FIRST_CONTACT", label: "首次待联系" },
  { value: "STOPPED", label: "暂停主动维护" },
  { value: "WITHDRAWING", label: "提现中" },
];
const filterLabel = (value: SupportCustomerFilter) => filters.find(item => item.value === value)?.label ?? value;
/** 服务状态 11 项：「全部客户」单独一项，其余按待办、账户活跃、维护、资金四组排（ST-68、07）。只改排列和显示名，值和网址参数不变。 */
function filterGroups(fundsHidden: boolean) {
  const plain = (value: SupportCustomerFilter) => ({ value, label: filterLabel(value) });
  const described = (value: SupportCustomerFilter, desc: string, disabled = false) => ({ value, disabled, label: <span className="m1-opt" data-stack={disabled ? "" : undefined}><span>{filterLabel(value)}</span><span className="m1-opt-desc">{desc}</span></span> });
  return [
    { label: "待办", options: [plain("TODO"), plain("WAITING_REPLY"), plain("FIRST_CONTACT"), plain("DUE")] },
    { label: "账户活跃", options: [described("WINDOW_ACTIVE", "按活跃统计天数算"), described("ACTIVE", "账户状态是活跃"), plain("DORMANT"), plain("UNKNOWN")] },
    { label: "维护", options: [plain("STOPPED")] },
    { label: "资金", options: [fundsHidden ? described("WITHDRAWING", "这里暂时看不到资金，不能按提现中筛选", true) : plain("WITHDRAWING")] },
  ];
}

/** 客户昵称按钮：被截时悬停看原生 title，键盘聚焦时出气泡写全文，和 rd Cell 一样（ST-04）。 */
function CustomerNameButton({ name, onOpen }: { name: string; onOpen: () => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const button = ref.current?.querySelector("button");
    if (!button) return;
    const measure = () => setCut([button, ...button.querySelectorAll<HTMLElement>("*")].some(node => node.scrollWidth > node.clientWidth + 1));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(button);
    return () => observer.disconnect();
  }, [name]);
  return <Tooltip.Provider delayDuration={100}><Tooltip.Root open={cut && focused}>
    <Tooltip.Trigger asChild><span ref={ref} className="m1-name-trigger" onFocus={event => setFocused((event.target as HTMLElement).matches(":focus-visible"))} onBlur={() => setFocused(false)}>
      <Button variant="ghost" size="sm" title={name} data-customer-name="" onClick={onOpen}>{name}</Button>
    </span></Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Content className="rd-tip rd-cell-tip" side="top" align="start" sideOffset={6} collisionPadding={12}>{name}</Tooltip.Content></Tooltip.Portal>
  </Tooltip.Root></Tooltip.Provider>;
}

type FundPiece = { kind: "value"; text: ReactNode } | { kind: "dash"; id: string; reason: string; prefix?: string };
/** 一格里「—」的原因：{字段名}：{原因}（boards/README 原因码表）。 */
function fundDash(funds: SupportListFunds, paths: ListFundPath[], prefix?: string): FundPiece {
  const code = paths.map(path => funds.reasons[path]).find(Boolean);
  return { kind: "dash", id: paths[0], reason: `${LIST_FUND_FIELD_LABEL[paths[0]]}：${fundReasonText(code)}`, prefix };
}
/**
 * 资金格（排法 B）：第一行左边提现中标签、右边 USDT 可用余额；第二行累计充值、累计提现（笔数 金额）。整格是按钮，打开这位客户的资料抽屉，停在资金视图。
 * 读不准的数写「—」，悬停「—」或键盘聚焦整格时提示原因；确证 0 写 0；整块没读出来写「加载失败」；旧后端没有资金写「—」，原因在表格上方说一次。
 */
function FundCell({ funds, name, onOpen }: { funds: SupportListFunds | undefined; name: string; onOpen: () => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const reasonsId = useId();
  if (!funds) return <span className="m1-fund-none">—</span>;
  // 整块没加载出来也能点开资金视图：那里有自己的加载、失败和重试（03c）。
  if (funds.status === "ERROR") return <button type="button" className="m1-fund m1-fund-failed" aria-label={`${name}的资金没有加载出来，打开资金明细`} onClick={onOpen}><span className="m1-fund-line"><span className="m1-fund-balance"><TriangleAlert size={14} strokeWidth={1.9} aria-hidden />加载失败</span></span><ChevronRight className="m1-fund-open" size={14} aria-hidden /></button>;
  const status = (path: ListFundPath) => funds.fieldStatuses[path];
  const ready = (path: ListFundPath) => status(path) === "READY" || status(path) === "PARTIAL";
  const uniform = (raw: string) => formatUniformAmount(raw, 2);
  const balance: FundPiece | null = status("usdtAvailable") === "FORBIDDEN" ? null : ready("usdtAvailable") && funds.usdtAvailable !== null ? (() => {
    const fmt = uniform(funds.usdtAvailable);
    const fullLabel = `${fmt.full} USDT`;
    return { kind: "value" as const, text: <span className={`rd-cat-hold${fmt.zero ? " rd-cat-zero" : ""}`} title={fullLabel} aria-label={fullLabel}>{fmt.text}</span> };
  })() : fundDash(funds, ["usdtAvailable"]);
  const total = (label: string, count: number | null | undefined, amount: string | null | undefined, paths: [ListFundPath, ListFundPath]): FundPiece | null =>
    status(paths[0]) === "FORBIDDEN" ? null : ready(paths[0]) && ready(paths[1]) && count != null && amount != null ? (() => {
      const fmt = uniform(amount);
      const fullLabel = `${fmt.full} USDT`;
      return { kind: "value" as const, text: <>{label} {fmtNum(count)} 笔 <span className={`rd-cat-flow${fmt.zero ? " rd-cat-zero" : ""}`} title={fullLabel} aria-label={fullLabel}>{fmt.text}</span></> };
    })() : fundDash(funds, paths, label);
  const deposit = total("充值", funds.deposit?.count, funds.deposit?.totalUsdt, ["deposit.totalUsdt", "deposit.count"]);
  const withdrawal = total("提现", funds.withdrawal?.count, funds.withdrawal?.principalTotalUsdt, ["withdrawal.principalTotalUsdt", "withdrawal.count"]);
  const unfinished = funds.unfinished;
  const unknownCount = unfinished?.unknownCount ?? 0;
  const known = unfinished && ready("unfinished.count") && ready("unfinished.principalTotalUsdt") && unfinished.count != null && unfinished.principalTotalUsdt != null ? unfinished : null;
  const tag: { kind: "progress"; count: number; amount: string; full: string } | { kind: "unknownOnly" } | { kind: "dash"; piece: FundPiece } | null =
    status("unfinished.count") === "FORBIDDEN" ? null
      : known ? (known.count! > 0 ? (() => { const fmt = uniform(known.principalTotalUsdt!); return { kind: "progress" as const, count: known.count!, amount: fmt.text, full: fmt.full }; })() : unknownCount > 0 ? { kind: "unknownOnly" } : null)
      : unknownCount > 0 ? { kind: "unknownOnly" } : { kind: "dash", piece: fundDash(funds, ["unfinished.count", "unfinished.principalTotalUsdt"]) };
  const dashes = [tag?.kind === "dash" ? tag.piece : null, balance, deposit, withdrawal].filter((piece): piece is Extract<FundPiece, { kind: "dash" }> => piece?.kind === "dash");
  const allReasons = dashes.map(piece => piece.reason);
  const show = (piece: FundPiece | null) => !piece ? null : piece.kind === "value" ? piece.text : <>{piece.prefix && `${piece.prefix} `}
    <Tooltip.Root open={hover === piece.id}>
      <Tooltip.Trigger asChild><span className="m1-fund-dash" onPointerEnter={() => setHover(piece.id)} onPointerLeave={() => setHover(current => current === piece.id ? null : current)}>—</span></Tooltip.Trigger>
      <Tooltip.Portal><Tooltip.Content className="rd-tip m1-fund-tip" side="top" align="end" sideOffset={6} collisionPadding={12}>{piece.reason}</Tooltip.Content></Tooltip.Portal>
    </Tooltip.Root></>;
  // 键盘聚焦整格时，原因写在格子上方，不盖住这一格自己的数字。
  return <Tooltip.Provider delayDuration={100}>
    <Tooltip.Root open={focused && hover === null && allReasons.length > 0}>
    <Tooltip.Trigger asChild>
    <button type="button" className="m1-fund" aria-describedby={reasonsId} onClick={onOpen} onFocus={event => setFocused(event.currentTarget.matches(":focus-visible"))} onBlur={() => setFocused(false)}>
      <span className="m1-fund-line">
        <span className="m1-fund-tag">
          {tag?.kind === "progress" && <><span title={`${tag.full} USDT`}><StatusTag tone="progress">提现中 {fmtNum(tag.count)} 笔 · {tag.amount}</StatusTag></span>{unknownCount > 0 && <span className="m1-fund-extra">另 {fmtNum(unknownCount)} 笔状态未知</span>}</>}
          {tag?.kind === "unknownOnly" && <StatusTag tone="neutral" icon={CircleHelp}>{fmtNum(unknownCount)} 笔提现状态未知</StatusTag>}
          {tag?.kind === "dash" && <StatusTag tone="neutral">提现中 {show(tag.piece)}</StatusTag>}
        </span>
        {balance && <span className="m1-fund-balance">{show(balance)}</span>}
      </span>
      {(deposit || withdrawal) && <span className="m1-fund-totals">{show(deposit)}{deposit && withdrawal && " · "}{show(withdrawal)}</span>}
      <ChevronRight className="m1-fund-open" size={14} aria-hidden />
    </button>
    </Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Content className="rd-tip m1-fund-tip" side="top" align="end" sideOffset={6} collisionPadding={12}>{allReasons.map(line => <p key={line}>{line}</p>)}</Tooltip.Content></Tooltip.Portal>
    </Tooltip.Root>
    <span id={reasonsId} className="rd-sr-only">{[...allReasons, `打开${name}的资金明细`].join(" ")}</span>
  </Tooltip.Provider>;
}
export { maintenanceCommands };
const actorStamp = () => { const auth = useAdminAuth.getState(); return adminShellSessionKey(auth.session, auth.authEpoch); };

function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  const ts = parseBusinessTime(value);
  return Number.isNaN(ts) ? "数据未同步" : formatBusinessTimeCompact(value, "数据未同步");
}
function errorText(error: unknown): string {
  if (error instanceof Error && error.message === "INVITATION_RESPONSE_INVALID") return displayAdminError(error);
  if (isIndeterminateSupportError(error)) return "操作结果未知，请稍后查询原操作。";
  if (error instanceof SupportClientError) {
    if (error.backendMessage && ADMIN_ERROR_MESSAGES[error.backendMessage]) return displayAdminError(error);
    if (error.status === 401) return "登录已失效，请重新登录后重试。";
    if (error.status === 403 || error.status === 404) return "当前无权查看该客户，归属可能已经变更。";
    if (error.status === 409) return "资料已变化，请刷新后重新确认。";
  }
  return "暂无法同步客服数据，请检查连接后重试。";
}
function labelForAccount(state: SupportCustomer["accountState"]): string {
  return state === "ACTIVE" ? "活跃" : state === "DORMANT" ? "沉睡" : "未知";
}
function labelForMaintenance(row: SupportCustomer): string {
  if (row.maintenanceEnabled === false) return "暂停主动维护";
  if (row.maintenanceStatus === "DUE") return "待维护";
  if (row.maintenanceStatus === "OPEN") return "等待后续活动";
  if (row.maintenanceStatus === "UNCONFIGURED" || row.maintenanceStatus === undefined) return "未配置或未同步";
  return "正常跟进";
}
const HISTORY_STATES: Record<string, string> = { OPEN: "进行中", SUCCEEDED: "已完成", STOPPED: "已暂停", TRANSFERRED: "已转由其他专属客服接手" };
const HISTORY_KINDS: Record<string, string> = { EXECUTION: "主动联系", MAINTENANCE_EXECUTION: "主动联系", CYCLE: "维护周期", MAINTENANCE_CYCLE: "维护周期" };
function historyLabel(value: string, labels: Record<string, string>): string { return labels[value] ?? "记录未同步"; }
function customerName(row: SupportCustomer): string { return operatorNicknameText(row.displayName || "") || m1CustomerCode(row.customerId); }
export function M1PersonalWorkbench({ permission, ctx, teamList, view, onViewChange, primarySummary, navigation, active = true, onInvitationProjection, onBrowseCustomers, onTransfer, transferRevision = 0, scopeBlock, onRefreshingChange }: M1SectionRead & { permission: Permission; ctx: MCtx; teamList: ReturnType<typeof useM1Team>; view: PersonalWorkbenchView; onViewChange: (view: PersonalWorkbenchView) => void; primarySummary?: ReactNode; navigation?: ReactNode; active?: boolean; onInvitationProjection?: (available: boolean) => void; onBrowseCustomers?: (filter: Exclude<SupportCustomerFilter, "WITHDRAWING">) => void; onTransfer?: (customerId: string) => void; transferRevision?: number }) {
  const router = useRouter();
  const reach = useReach();
  const session = useAdminAuth((state) => state.session);
  const authEpoch = useAdminAuth((state) => state.authEpoch);
  const sessionKey = adminShellSessionKey(session, authEpoch);
  const adminId = useAdminAuth((state) => state.session?.adminId);
  const operatorName = useAdminAuth((state) => state.operator || state.session?.operator || state.session?.username || "");
  const canBulk = useAdminAuth(state => state.session?.role==="super"||state.session?.role==="superadmin"||Boolean(state.session?.authorities.includes("service_m3_write")));
  const selfAgent = (() => { try { return (JSON.parse(ctx.pget("I.support.agents")??"[]") as SupportAgentCandidate[]).find(a=>a.adminId===adminId); } catch { return undefined; } })();
  const selfIdentity = selfAgent?.nameIdentity ?? session?.operatorIdentity;
  const [selfAvatarSnapshot, setSelfAvatarSnapshot] = useState<SelfAvatarSnapshot | null>(null);
  const [imRead, setImRead] = useState<{ sessionKey: string; state: SelfImState; onRetry?: () => void }>();
  const selfIm = imRead?.sessionKey === sessionKey ? imRead : undefined;
  const onImRead = useCallback((state: SelfImState, onRetry?: () => void) => {
    setImRead({ sessionKey, state, onRetry });
  }, [sessionKey]);
  // M-41: the workbench tabs own the view; this component only renders it.
  const setView = onViewChange;
  const [bulkOpen,setBulkOpen]=useState(false);
  const [snapshot, setSnapshot] = useState<SupportWorkbenchSnapshot | null>(null);
  const overview = snapshot?.overview ?? null;
  const [maintenanceChoice, setMaintenanceChoice] = useState<MaintenanceChoice | null>(null);
  const statSource = useMemo<StatisticSource | null>(() => overview && maintenanceChoice && (!maintenanceChoice.day || overview.performance.trend.some(day => day.day === maintenanceChoice.day))
    ? { kind: "maintenance", overview, choice: maintenanceChoice } : null, [overview, maintenanceChoice]);
  const rows = snapshot?.customers.available ? snapshot.customers : null;
  const [customerTotal, setCustomerTotal] = useState(0);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rowsLoading, setRowsLoading] = useState(true);
  const [inviteReading, setInviteReading] = useState(false);
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [rowsFilterRejected, setRowsFilterRejected] = useState(false);
  /** 旧后端的判定记住最近一次带 includeFunds 读回来的有行的一页（每行都没有 funds 才是旧后端），名单重读的空档里不翻回去，资金视图也就不去问 fund-summary。 */
  const [fundsMissing, setFundsMissing] = useState(false);
  const [rowsRefresh, setRowsRefresh] = useState(0);
  const [recent, setRecent] = useState<Awaited<ReturnType<typeof fetchMRecentAdvisorConversations>> | null>(null);
  const [recentReading, setRecentReading] = useState(false);
  const [recentError, setRecentError] = useState<string | null>(null);
  const [recentRefresh, setRecentRefresh] = useState(0);
  const [entry] = useState(() => {
    const params = new URLSearchParams(typeof window !== "undefined" && active && view === "customers" ? window.location.search : "");
    return ["my-customers", "mine"].includes(params.get("view") ?? "") ? params : new URLSearchParams();
  });
  const fromOverview = isSupportHomeM1Entry(entry);
  const [bindingSource, setBindingSource] = useState(() => readM1BindingSource(entry));
  const [filter, setFilter] = useState<SupportCustomerFilter>(() => {
    if (fromOverview && bindingSource) return "ALL";
    const values = entry.getAll("filter");
    return values.length === 1 ? filters.find(x => x.value === values[0])?.value ?? "TODO" : "TODO";
  });
  const [page, setPage] = useState(() => {
    if (fromOverview) return 1;
    const value = entry.get("page");
    const number = Number(value);
    return value && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(number) ? number : 1;
  });
  const [pageSize, setPageSize] = useState(() => {
    const size = entry.get("pageSize");
    return PAGE_SIZES.find(value => String(value) === size) ?? PAGE_SIZES[0];
  });
  const personalSearchKey = `nexion-m1-personal-keyword:${adminId}`;
  const [keyword, setKeyword] = useState(() => {
    try {
      if (fromOverview) return "";
      return teamList.returnedKeyword.current ?? sessionStorage.getItem(personalSearchKey) ?? "";
    } catch { return ""; }
  });
  const [keywordDraft, setKeywordDraft] = useState(keyword);
  const [detailId, setDetailId] = useState<string | null>(null);
  /** 抽屉的两个视图：点昵称、点行停「资料」，点资金格停「资金」；上一条、下一条保留当前视图（PLAN §5）。资金视图第一次切过去才挂上，之后两个视图都挂着，切回来不重读、不丢已填的内容。 */
  const [drawerView, setDrawerView] = useState<"profile" | "funds">("profile");
  const [fundsFor, setFundsFor] = useState<string | null>(null);
  const drawerTabs = useTabIds();
  const [detail, setDetail] = useState<SupportCustomerDetailWithProfile | null>(null);
  const [detailGeneration, setDetailGeneration] = useState(0);
  const [detailActorKey, setDetailActorKey] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const detailRead = useRef<AbortController | null>(null);
  const historyRead = useRef<AbortController | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [invitationRetrying, setInvitationRetrying] = useState(false);
  const [invitationError, setInvitationError] = useState<string | null>(null);
  const [historyPageSize, setHistoryPageSize] = useState(PAGE_SIZES[0]);
  const [history, setHistory] = useState<SupportMaintenanceHistory | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const suspendedReason = useRef<{ assignmentId: string; version: number; reason: string } | null>(null);
  const [maintenanceAction, setMaintenanceAction] = useState<"stop" | "resume" | null>(null);
  const [reason, setReason] = useState("");
  const reasonRule = useReasonRule(!!maintenanceAction);
  const [saving, setSaving] = useState(false);
  const [paymentWriteBusy, setPaymentWriteBusy] = useState(false);
  /** 支付安全详情是同一抽屉里的子页（BUG-826）：打开时资料、资金两个视图都藏起来不卸下，返回后原样。 */
  const [paySub, setPaySub] = useState<{ id: string; release: boolean } | null>(null);
  const [payFrame, setPayFrame] = useState<PaymentSecurityFrame | null>(null);
  const [payFooter, setPayFooter] = useState<HTMLDivElement | null>(null);
  const [payState, setPayState] = useState<{ state: PaymentSecurityState; pending: boolean; summary: string } | null>(null);
  const onPayState = useCallback((state: PaymentSecurityState, pending: boolean, summary: string) => setPayState({ state, pending, summary }), []);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [maintenanceNeedsRefresh, setMaintenanceNeedsRefresh] = useState(false);
  const [maintenancePending, setMaintenancePending] = useState<MaintenanceRecord | null>(null);
  const [submittingMaintenanceKey, setSubmittingMaintenanceKey] = useState<string>();
  const [maintenanceChecks, setMaintenanceChecks] = useState<Record<string, string>>({});
  const failedMaintenance = useRef(new Map<string, MaintenanceRecord>());
  // null while unchecked or unreadable: the dialog then gives the real answer. false hides the entry (BUG-040).
  const [transferError, setTransferError] = useState("");
  const [transferInScope, setTransferInScope] = useState<boolean | null>(null);
  const detailsGeneration = useRef(0);
  const snapshotController = useRef<AbortController | null>(null);
  const recentController = useRef<AbortController | null>(null);
  const [maintenanceTab, setMaintenanceTab] = useState("summary");
  const [reasonLeft, setReasonLeft] = useState(false);
  const { inviteesView, setInviteesView } = teamList;
  const [lastTeam, setLastTeam] = useState<{ key: string; team: TeamContext } | null>(null);
  const [knownInviter, setKnownInviter] = useState<boolean | null>(null);
  const [knownInvites, setKnownInvites] = useState<boolean | null>(null);
  const [freshNow, setFreshNow] = useState(() => Date.now());
  const { growthEnabled, growthCapability } = teamList;
  const keepGrowth = teamList.allowed && growthCapability !== "unsupported";
  const [teamOrder, setTeamOrder] = useState<SupportTeamOrder>(() => {
    const params = fromOverview ? new URLSearchParams(entry.getAll("opportunity").map(value => ["opportunity", value])) : entry;
    const order = readTeamOrder(params, "personal", keepGrowth);
    return teamList.allowed || order.opportunity ? order : {};
  });
  const requestOrder = effectiveTeamOrder(teamOrder, growthEnabled);
  const { waitingForOpportunity, opportunityError, capabilityFailed } = teamList.opportunityState(teamOrder.opportunity, bindingSource);
  const payable = teamOrder.opportunity === "PAYABLE_ONLY";
  useEffect(() => {
    if (keepGrowth) return;
    if (teamOrder.teamSort !== requestOrder.teamSort) setPage(1);
    if (teamOrder.teamWindow || teamOrder.teamSort !== requestOrder.teamSort) setTeamOrder(requestOrder);
  }, [keepGrowth, teamOrder]);
  function changeTeamOrder(order: SupportTeamOrder) {
    setTeamOrder(current => {
      if (order.teamWindow && !order.teamSort) return { ...current, teamWindow: order.teamWindow };
      return { teamWindow: current.teamWindow, ...(order.teamSort && order.teamSort !== "DEFAULT" ? order : {}) };
    });
    setPage(1);
  }
  const noticeActionRef = useRef<HTMLButtonElement | null>(null);
  const [noticeFocusTick, setNoticeFocusTick] = useState(0);
  const rememberMissingCustomer = useMissingCustomerNotice("personal", active && view === "customers",
    "客户不在你的范围，名单已关闭，正在重新核对列表。", setNotice, setNoticeFocusTick);
  function onTeamFailure(failure: TeamFailure, keepRows = false) {
    if (failure.kind === "changed") {
      setLastTeam(null);
      teamList.restart(true);
      setPage(1);
    } else if (teamForbidden(failure)) {
      teamList.reset(true);
      setLastTeam({ key: sessionKey, team: { mode: "NO_ACCESS" } });
      setNotice("无权查看团队统计，已关闭名单并收回团队扩展列和排序。");
      setNoticeFocusTick(n => n + 1);
      setTeamOrder({ opportunity: teamOrder.opportunity });
      setPage(1);
    } else if (failure.kind === "out-of-scope") {
      teamList.reset();
      setSnapshot(null); setCustomerTotal(0);
      rememberMissingCustomer();
      return; // onCustomerMissing 让外壳复核归属并重读。
    } else return;
    snapshotController.current?.abort();
    if (!keepRows) { setSnapshot(null); setCustomerTotal(0); }
    setRowsRefresh(n => n + 1);
  }
  const inviteesTrigger = useRef<HTMLButtonElement | null>(null);
  const focusedNotice = useRef(0);
  useEffect(() => {
    if (noticeFocusTick === 0 || noticeFocusTick === focusedNotice.current) return;
    focusedNotice.current = noticeFocusTick;
    const focusFallback = () => {
      const target = inviteesTrigger.current?.isConnected
        ? inviteesTrigger.current
        : noticeActionRef.current;
      target?.focus();
    };
    focusFallback();
    const frame = window.requestAnimationFrame(focusFallback);
    return () => window.cancelAnimationFrame(frame);
  }, [noticeFocusTick]);
  const invalidateStatistic = useCallback((status: number) => {
    snapshotController.current?.abort();
    setSnapshot(null);
    if (status !== 409) setMaintenanceChoice(null);
    setNotice(status === 409 ? "统计已变化，已重新查询工作台和明细第一页。" : "查看权限已变化，已关闭明细并重新核对范围。");
    setRowsRefresh(n => n + 1);
  }, []);
  const isRobotDetail = Boolean(detail?.robot || detail?.profile?.identity.data?.robot);
  const canReadGifts = session?.authorities.some(code => code === "service_m1_read" || code === "service_m3_read");
  const giftCustomerId = canReadGifts && detail && detail.customerId === detailId && detailActorKey === sessionKey
    ? detail.customerId : "";
  const giftStamp = `${sessionKey}|${giftCustomerId}|${detailGeneration}`;
  const gifts = useM3GiftCodes({
    customerId: giftCustomerId, authorization: giftCustomerId ? giftStamp : null,
    requestStamp: giftStamp, isRobot: isRobotDetail,
    isCurrent: () => detailsGeneration.current === detailGeneration && actorStamp() === sessionKey,
    onDenied: cause => {
      if (isSupportSessionExpired(cause)) return true;
      if (!isSupportFundDenial(cause)) return false;
      // 撤域事件同步关闭抽屉、推进代次。页头已有失权原因，清掉本地的归属变化提示。
      invalidateProfileRead(ctx, cause, "M1", giftCustomerId);
      setNotice(null);
      return true;
    },
  });
  const canOpenRobotAdmin = reach("/users/robots");
  const robotDetailKey = detail?.customerNo || (typeof detail?.profile?.identity.data?.userNo === "string" ? detail.profile.identity.data.userNo : undefined) || detail?.customerId;
  const robotAdminHref = isRobotDetail && canOpenRobotAdmin && robotDetailKey ? `/users/robots/${encodeURIComponent(robotDetailKey)}` : undefined;
  const paymentSecurityPort = useMemo(() => {
    if (!detailId || detail?.customerId !== detailId || detailActorKey !== sessionKey) return null;
    return paymentSecurityPorts.support(detailId, isRobotDetail);
  }, [detail?.customerId, detailId, detailActorKey, sessionKey, isRobotDetail]);

  const owner = useRef(sessionKey);
  useEffect(() => {
    if (owner.current === sessionKey) return;
    owner.current = sessionKey;
    closeDetail();
    setSelfAvatarSnapshot(null); setMaintenanceChoice(null); setInviteesView(null);
    setCustomerTotal(0);
    setDetailId(null); setDetail(null); setSnapshot(null); setFundsMissing(false);
    setLastTeam(null); setKnownInviter(null); setKnownInvites(null);
  }, [sessionKey]);

  useEffect(() => {
    if (!active || view !== "customers") return;
    const url = new URL(window.location.href);
    consumeSupportHomeM1Entry(url.searchParams);
    url.searchParams.set("filter", filter);
    url.searchParams.set("page", String(page));
    url.searchParams.set("pageSize", String(pageSize));
    url.searchParams.delete("expectedVersion");
    if (bindingSource) url.searchParams.set("bindingSource", bindingSource);
    else url.searchParams.delete("bindingSource");
    if (teamOrder.opportunity) url.searchParams.set("opportunity", fixedOrders[teamOrder.opportunity].key);
    else url.searchParams.delete("opportunity");
    if (teamList.allowed && teamOrder.teamWindow && teamOrder.teamWindow !== DEFAULT_TEAM_WINDOW) url.searchParams.set("teamWindow", teamOrder.teamWindow);
    else url.searchParams.delete("teamWindow");
    if (teamOrder.teamSort && teamList.allowed) {
      url.searchParams.set("teamSort", teamOrder.teamSort);
      url.searchParams.set("teamDirection", teamOrder.teamDirection ?? "ASC");
    } else {
      url.searchParams.delete("teamSort");
      url.searchParams.delete("teamDirection");
    }
    teamList.replaceQuery(url, keyword);
    try { sessionStorage.setItem(personalSearchKey, keyword); } catch { /* Search still works without memory. */ }
  }, [active, view, filter, page, pageSize, keyword, personalSearchKey, teamOrder, bindingSource, teamList.allowed]);
  const conversationSnapshot = ctx.pget("I.session.inboxVersion") || ctx.pget("I.session.convos");
  const priorConversationSnapshot = useRef(conversationSnapshot);
  useEffect(() => { if (priorConversationSnapshot.current === conversationSnapshot) return; priorConversationSnapshot.current = conversationSnapshot; setRowsRefresh(n => n + 1); setRecentRefresh(n => n + 1); }, [conversationSnapshot]);
  const activeFilter = view === "dashboard" ? "TODO" : filter;
  // 只有本人客户表（在用的「我的客户」）带 includeFunds（B153）；首页待办卡、其他调用方都不带。
  const withFunds = active && view === "customers";
  const customerGrowth = withFunds && growthEnabled;
  const listRecords = rows?.records ?? [];
  const team = snapshot?.team;
  const activeTeam = team ?? (lastTeam?.key === sessionKey ? lastTeam.team : undefined);
  const isTeamLegacy = activeTeam?.mode === "LEGACY";
  const isTeamPublished = teamList.allowed && activeTeam?.mode === "PUBLISHED";
  const teamUnresolved = teamList.allowed && activeTeam === undefined;
  const isTeamShell = isTeamPublished || teamUnresolved;
  const deviceRead = useCustomerDeviceRead();
  const canRemoveDevices = deviceRead.requested && !!rowsError && !opportunityError;
  const columnsDisabled = !canRemoveDevices && (teamUnresolved || rowsLoading || !!rowsError);
  const showInviter = listRecords.length > 0 ? listRecords.some(row => row.inviter !== undefined) : (knownInviter ?? true);
  const showInviteCounts = isTeamLegacy
    ? (listRecords.length > 0 ? listRecords.some(row => row.invitationCounts !== undefined) : (knownInvites ?? false))
    : true;
  const { columns: personalColumns, controls: customerPresets, columnsReady } = useM1CustomerColumns(PERSONAL_COLUMNS_ID, [
    { key: "customer", label: "客户", locked: "第一列不能关" },
    { key: "status", label: "状态", locked: "状态列不能关" },
    ...(showInviter ? [{ key: "inviter", label: "邀请人", locked: "邀请人列不能关" }] : []),
    ...(showInviteCounts ? [{ key: "team", label: isTeamLegacy ? "邀请人数" : "团队", locked: isTeamLegacy ? "邀请人数列不能关" : "团队列不能关" }] : []),
    { key: "teamAmount", label: "团队订单额", extra: true, group: "团队" },
    { key: "directTeam", label: "直接邀请付费人数和订单额", extra: true, group: "团队" },
    { key: "indirectTeam", label: "间接邀请付费人数和订单额", extra: true, group: "团队" },
    { key: "firstSevenTeam", label: "第 1–7 层人数和订单额", extra: true, group: "团队" },
    { key: "selfPayment", label: "本人付费订单额", extra: true, group: "团队" },
    ...teamGrowthColumns(teamOrder.teamWindow, growthCapability, activeTeam),
    ...deviceColumns,
    { key: "funds", label: "资金", locked: "资金列不能关" },
    { key: "login", label: "上次登录", locked: "上次登录列不能关" },
    { key: "action", label: "操作", locked: "操作列不能关" },
  ], isTeamShell, teamList.deviceCapability, columnsDisabled, fromOverview ? entry.get("preset") : null);
  const visibleDevices = visibleDeviceColumns(personalColumns);
  const waitingForColumns = withFunds && !columnsReady;
  const includeDeviceCounts = withFunds && visibleDevices.length > 0;
  const deviceReadKey = deviceRead.keyFor(includeDeviceCounts);
  // 条件变化清行，保留上次总数给加载中的分页。同条件重读沿用原行。
  const queryKey = JSON.stringify([sessionKey, view, page, pageSize, keyword, activeFilter, active, withFunds, teamOrder, bindingSource, requestOrder.teamSort]);
  const snapshotKey = useRef("");
  const refreshFirstPage = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    snapshotController.current = controller;
    const sameQuery = snapshotKey.current === queryKey;
    if (!sameQuery) {
      refreshFirstPage.current = false;
      setSnapshot(null);
      if (!withFunds) setCustomerTotal(0);
    }
    setRowsLoading(true); setRowsError(null); setOverviewError(null); setRowsFilterRejected(false);
    if (!active) return () => controller.abort();
    if (waitingForColumns || withFunds && waitingForOpportunity) return () => controller.abort();
    if (withFunds && opportunityError) {
      setSnapshot(null); setCustomerTotal(0); setRowsError(opportunityError);
      setRowsLoading(false);
      return () => controller.abort();
    }
    // A changed inbox can restart this read. Keep requesting the latest publication until it arrives.
    const freshTeam = sameQuery && refreshFirstPage.current && !inviteesView;
    const load = async () => {
      const signal = controller.signal;
      if (!withFunds) return supportClient.snapshot({ mode: "PERSONAL", pageNum: 1, pageSize: 6, filter: "TODO", signal });
      deviceRead.start(includeDeviceCounts);
      const read = (pageNum: number, expectedTeamVersion?: string, expectedPayableVersion?: string) =>
        supportClient.teamCustomers({ pageNum, pageSize, keyword: keyword || undefined, filter: activeFilter, signal },
          { ...(teamList.allowed && { ...requestOrder, growthCapability, expectedTeamVersion }),
            includeDeviceCounts, bindingSource, opportunity: teamOrder.opportunity, expectedPayableVersion });
      // Refresh page one against the latest publication. A continuation or an
      // open team drawer still needs the previous version to prevent mixing.
      if (page === 1 && (bindingSource || payable) && (freshTeam || !teamList.version.current)) return readSupportFirstPage(() => read(1), signal);
      if (page === 1) return read(1, freshTeam ? undefined : teamList.version.current);
      if (teamList.known.current && (!payable || teamList.payableVersion.current)) {
        return read(page, teamList.version.current, payable ? teamList.payableVersion.current : undefined);
      }
      const first = await read(1);
      signal.throwIfAborted();
      if (!first.customers.available || first.customers.total <= pageSize || teamOrder.teamSort && first.team?.mode !== "PUBLISHED") return first;
      return read(page, first.team?.mode === "PUBLISHED" ? first.team.teamVersion : undefined, first.payableVersion);
    };
    void load()
      .then((next) => {
        if (controller.signal.aborted) return;
        refreshFirstPage.current = false;
        teamList.payableVersion.current = next.payableVersion;
        if (next.team) {
          setLastTeam({ key: sessionKey, team: next.team });
          setFreshNow(Date.now());
          if (next.team.mode === "NO_ACCESS" && teamList.allowed) {
            if (teamList.version.current) announcePermissionDenied({ silent: true });
            teamList.reset(true);
            setTeamOrder({ opportunity: teamOrder.opportunity });
            if (teamOrder.teamSort) setPage(1);
          } else if (next.team.mode !== "PUBLISHED" && teamOrder.teamSort) {
            teamList.reset();
            setSnapshot(null); setCustomerTotal(0);
            changeTeamOrder({});
            return;
          }
          if (freshTeam && next.team.mode === "PUBLISHED" && teamList.version.current && teamList.version.current !== next.team.teamVersion) teamList.changing.current = true;
          teamList.accept(next.team, id => {
            const row = next.customers.records.find(item => item.customerId === id);
            const counts = row?.invitationCounts;
            if (!row || row.robot || counts?.status !== "AVAILABLE") return;
            return { team: next.team, targetId: id, name: customerName(row), userNo: row.customerNo ?? m1CustomerCode(id),
              directCount: counts.direct, indirectCount: counts.indirect };
          });
        }
        const present = (id: string) => next.customers.available && next.customers.records.some(row => row.customerId === id);
        // 筛选和分页不证明归属；切回和维护后的单客读回会核对本人归属。
        setInviteesView(current => current && present(current.subject.targetId) ? current : null);
        if (view === "customers" && next.customers.available) {
          const lastPage = Math.max(1, Math.ceil(next.customers.total / pageSize));
          if (page > lastPage) { setPage(lastPage); return; }
        }
        setCustomerTotal(view === "customers" && next.customers.available ? next.customers.total : 0);
        snapshotKey.current = queryKey;
        setSnapshot(next);
        if (withFunds && next.customers.available) deviceRead.complete();
        const real = next.customers.records.find(row => !row.robot);
        if (real && next.team?.mode !== "PUBLISHED") onInvitationProjection?.(real.invitationCounts !== undefined);
        if (withFunds && next.customers.available && next.customers.records.length) {
          setFundsMissing(next.customers.records.every(row => row.funds === undefined));
          setKnownInviter(next.customers.records.some(row => row.inviter !== undefined));
          setKnownInvites(next.team?.mode !== "LEGACY" || next.customers.records.some(row => row.invitationCounts !== undefined));
        }
        if (!next.customers.available) setRowsError("当前筛选条件暂不可用，请调整服务规则后重试。");
      })
      // 旧后端不认「提现中」：422 SUPPORT_FILTER_INVALID（SupportWorkbenchService.java:60），和算不出（available=false）、0 人分开写（customersState）。
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (sameQuery && snapshot && m1MayKeep(error)) {
          setRowsError(errorText(error)); setOverviewError(errorText(error)); return;
        }
        if (isSupportScopeDenial(error) || isSupportSessionExpired(error)) {
          closeDetail(); setInviteesView(null); setRecent(null); setSnapshot(null); teamList.reset();
        }
        const failure = teamReadFailure(error);
        if (withFunds && failure.kind === "changed" && !teamList.changing.current) return onTeamFailure(failure, freshTeam);
        setSnapshot(null);
        if (withFunds && payable && (page > 1 || teamList.version.current) && failure.code === "SUPPORT_PAYABLE_VERSION_CHANGED"
          && (failure.status === 200 ? failure.apiCode : failure.status) === 409) {
          teamList.restart(false);
          setCustomerTotal(0); setNotice(errorText(error)); setPage(1); setRowsRefresh(n => n + 1);
          return;
        }
        if (withFunds && failure.code === "TEAM_SORT_INVALID" && requestOrder.teamSort) return changeTeamOrder({});
        if (withFunds && teamList.allowed && teamForbidden(failure)) return onTeamFailure(failure);
        if (withFunds && failure.kind === "out-of-scope") {
          if (failure.code === "SUPPORT_SCOPE_FORBIDDEN") announcePermissionDenied({ silent: true });
          teamList.reset();
          setLastTeam(null);
        } else if (withFunds) teamList.drawer.onClose();
        setCustomerTotal(0); setRowsError(errorText(error)); setOverviewError(errorText(error));
        setRowsFilterRejected(error instanceof SupportClientError && (error.status === 422 || error.status === 200 && error.apiCode === 422) && error.backendMessage === "SUPPORT_FILTER_INVALID");
      })
      .finally(() => { if (!controller.signal.aborted) setRowsLoading(false); });
    return () => { controller.abort(); if (snapshotController.current === controller) snapshotController.current = null; };
  }, [authEpoch, view, page, pageSize, keyword, activeFilter, rowsRefresh, active, withFunds, onInvitationProjection, teamOrder, bindingSource, customerGrowth, waitingForColumns, deviceReadKey, waitingForOpportunity, opportunityError]);
  useEffect(() => {
    if (!adminId || view !== "dashboard") { setRecentReading(false); setRecent(null); return; }
    const controller = new AbortController();
    recentController.current = controller;
    setRecentReading(true); setRecentError(null);
    void fetchMRecentAdvisorConversations(adminId, controller.signal)
      .then((next) => { if (!controller.signal.aborted) setRecent(next); })
      .catch(() => { if (!controller.signal.aborted) { setRecent(null); setRecentError("最近会话暂无法同步，请稍后重试。"); } })
      .finally(() => { if (!controller.signal.aborted) setRecentReading(false); });
    return () => { controller.abort(); if (recentController.current === controller) recentController.current = null; };
  }, [adminId, authEpoch, recentRefresh, view]);

  const invalidateScope = ctx.invalidateScope;
  const invalidateCustomerOnDenied = useCallback((customerId: string, error: unknown) => {
    if (!isSupportScopeDenial(error)) return false;
    if (actorStamp() === sessionKey) invalidateScope(undefined, customerId);
    return true;
  }, [invalidateScope, sessionKey]);
  const latestDetailSuccess = useRef(new Map<string, number>());
  const refreshAssignments = useRef(ctx.refreshConversations);
  refreshAssignments.current = ctx.refreshConversations;
  const dismissScopeNotice = useRef(ctx.scopeNotice?.dismiss);
  dismissScopeNotice.current = ctx.scopeNotice?.dismiss;
  const openDetail = useCallback(async (customerId: string, refresh = false) => {
    detailRead.current?.abort();
    const controller = new AbortController(); detailRead.current = controller;
    const { signal } = controller;
    const generation = refresh ? detailsGeneration.current : ++detailsGeneration.current;
    // 打开下一位客户时撤下上一位的失权提示，免得读成这一位的结论（rev-m1-personal-gift F01）。
    dismissScopeNotice.current?.();
    const actorKey = actorStamp();
    const pending = maintenanceCommands.list().find((row) => row.actorId === adminId && row.payload.customerId === customerId) ?? null;
    setInvitationRetrying(false); setInvitationError(null);
    if (!refresh) {
      historyRead.current?.abort();
      suspendedReason.current = null;
      setDetailId(customerId); setDetail(null); setHistory(null); setHistoryLoading(false); setHistoryError(null); setReason("");
    }
    setDetailLoading(true); setDetailError(null); setTransferError("");
    if (!refresh || !saving) {
      setMaintenanceAction(null); setSaveError(null); setMaintenancePending(pending);
    }
    setTransferInScope(null); setMaintenanceNeedsRefresh(false);
    const revokeDetail = () => {
      // 重新核对范围可能重挂个人版，提示由工作台保留，和礼品码失权走同一出口。
      invalidateScope(undefined, customerId, { text: "客户归属已变化，详情已关闭。", page: "M1" });
      setNotice(null);
    };
    try {
      const next = await supportEnhancements.customerDetail(customerId, signal);
      if (signal.aborted || actorStamp() !== actorKey) return;
      if (next.agentAdminId !== adminId) { revokeDetail(); return; }
      latestDetailSuccess.current.set(customerId, Math.max(generation, latestDetailSuccess.current.get(customerId) ?? 0));
      if (detailsGeneration.current !== generation) return;
      setDetail(next); setDetailActorKey(actorKey); setDetailGeneration(generation);
      if (permission !== "agent") void readTransferTargets(next.agentAdminId, "MANAGED", signal)
        .then(targets => { if (!signal.aborted) setTransferInScope(targets !== null); })
        .catch(error => { if (!signal.aborted) setTransferError(errorText(error)); });
    }
    catch (error) {
      if (signal.aborted || actorStamp() !== actorKey) return;
      if ((latestDetailSuccess.current.get(customerId) ?? 0) > generation) {
        if (isSupportScopeDenial(error)) void refreshAssignments.current().catch(cause => setNotice(errorText(cause)));
        return;
      }
      if (isSupportScopeDenial(error)) {
        if (actorKey === sessionKey) revokeDetail();
        return;
      }
      if (detailsGeneration.current === generation) {
        if (!m1MayKeep(error)) setDetail(null);
        setDetailError(errorText(error));
      }
    }
    finally { if (!signal.aborted && detailsGeneration.current === generation) setDetailLoading(false); }
  }, [adminId, permission, sessionKey, invalidateScope, saving]);
  const closeDetail = useCallback(() => {
    suspendedReason.current = null;
    detailRead.current?.abort(); historyRead.current?.abort();
    setInvitationRetrying(false); setInvitationError(null);
    detailsGeneration.current += 1;
    setDetailId(null); setDetail(null); setDetailLoading(false); setDetailError(null);
    setHistory(null); setHistoryLoading(false); setHistoryError(null);
    setMaintenanceAction(null); setReason(""); setSaveError(null); setMaintenancePending(null); setTransferInScope(null); setMaintenanceNeedsRefresh(false);
    setDrawerView("profile"); setFundsFor(null); setPaySub(null); setPayFrame(null); setPayState(null);
  }, []);
  const openCustomer = (customerId: string, nextView: "profile" | "funds") => { setInviteesView(null); setDrawerView(nextView); setFundsFor(nextView === "funds" ? customerId : null); void openDetail(customerId); };
  const lastTransfer = useRef(transferRevision);
  useEffect(() => {
    if (lastTransfer.current === transferRevision) return;
    lastTransfer.current = transferRevision;
    closeDetail(); setRowsRefresh(value => value + 1);
  }, [transferRevision, closeDetail]);
  useM1Resume(() => {
    refreshFirstPage.current = page === 1 && !inviteesView;
    setRowsLoading(true); setMaintenanceChecks({});
    if (!saving && maintenanceAction && detail?.assignmentId) {
      suspendedReason.current = { assignmentId: detail.assignmentId, version: detail.maintenanceVersion, reason };
      setMaintenanceAction(null);
    }
    if (!paymentWriteBusy) setPaySub(null);
    if (detailId) {
      void openDetail(detailId, true);
      if (history || historyLoading) void loadHistory(1, historyPageSize, history?.pageNum);
    }
  });
  useEffect(() => () => { detailRead.current?.abort(); historyRead.current?.abort(); }, []);
  useM1SectionRead(active && (rowsLoading || recentReading || detailLoading || historyLoading || inviteReading || selfIm?.state.status === "loading"), onRefreshingChange);
  useEffect(() => {
    const onScope = (event: Event) => {
      const customerId = (event as CustomEvent<{ customerId?: string }>).detail?.customerId;
      setMaintenanceChoice(null);
      if (!customerId || detailId === customerId) { closeDetail(); setNotice("客户归属已变化，详情已关闭。"); }
      snapshotController.current?.abort(); recentController.current?.abort();
      setSnapshot(null); setCustomerTotal(0); setRowsRefresh((value) => value + 1);
      setRecent(null); setRecentRefresh((value) => value + 1);
    };
    window.addEventListener("support-scope-invalidated", onScope);
    return () => window.removeEventListener("support-scope-invalidated", onScope);
  }, [detailId, closeDetail]);
  const entryHandled = useRef(false);
  useEffect(() => {
    if (entryHandled.current) return;
    entryHandled.current = true;
    const params = new URLSearchParams(window.location.search);
    const customerId = params.get("customerId");
    if (!customerId || !/^[1-9]\d*$/.test(customerId)) return;
    setView("customers"); setFilter("ALL"); setKeyword(customerId); setPage(1);
    void openDetail(customerId);
  }, [authEpoch, openDetail, permission]);
  useEffect(() => {
    const refreshPersonal = () => { setRowsRefresh(n => n + 1); setRecentRefresh(n => n + 1); };
    window.addEventListener("support-todo-changed", refreshPersonal);
    return () => window.removeEventListener("support-todo-changed", refreshPersonal);
  }, []);

  const showCustomers = (next: SupportCustomerFilter) => { setFilter(next); setPage(1); setView("customers"); };
  // M-54: opening a due customer from the maintenance to-do pre-selects the explicit 联系维护 intent (still changeable).
  const openChat = (customerId: string, maintenance = false) => router.push(`/service/sessions?customerId=${encodeURIComponent(customerId)}${maintenance ? "&intent=maintenance" : ""}`);
  const loadHistory = async (pageNum = 1, size = historyPageSize, through = pageNum) => {
    if (!detailId) return;
    const generation = detailsGeneration.current;
    historyRead.current?.abort();
    const controller = new AbortController(); historyRead.current = controller;
    setHistoryError(null); setHistoryLoading(true);
    if (pageNum === 1) setHistoryPageSize(size);
    try {
      const read = (page: number) => supportClient.maintenanceHistory(detailId, { pageNum: page, pageSize: size, signal: controller.signal });
      let result = await read(pageNum);
      // “加载更多” appends pages. On return replace the visible range together.
      for (let page = pageNum + 1; page <= through && (result.cycles.length < result.totalCycles || result.executions.length < result.totalExecutions); page++) {
        controller.signal.throwIfAborted();
        const next = await read(page);
        result = { ...next, cycles: [...result.cycles, ...next.cycles], executions: [...result.executions, ...next.executions] };
      }
      if (controller.signal.aborted) return;
      if (detailsGeneration.current === generation) setHistory((old) => pageNum === 1 || !old ? result : { ...result, cycles: [...old.cycles, ...result.cycles], executions: [...old.executions, ...result.executions] });
    }
    catch (error) {
      if (!controller.signal.aborted && detailsGeneration.current === generation && !invalidateCustomerOnDenied(detailId, error)) {
        if (pageNum === 1) setHistory(null);
        setHistoryError(errorText(error));
      }
    }
    finally { if (!controller.signal.aborted && detailsGeneration.current === generation) setHistoryLoading(false); }
  };
  const retryInvitations = async () => {
    if (!detailId || !detail || detailLoading || invitationRetrying || saving || paymentWriteBusy) return;
    const generation = detailsGeneration.current;
    const actor = actorStamp();
    detailRead.current?.abort();
    const controller = new AbortController(); detailRead.current = controller;
    const active = () => !controller.signal.aborted && detailsGeneration.current === generation && actorStamp() === actor;
    setInvitationRetrying(true);
    try {
      const next = await supportEnhancements.customerDetail(detailId, controller.signal);
      if (active()) {
        setDetail(next);
        setDetailActorKey(actor);
        setInvitationError(null);
      }
    } catch (error) {
      if (active() && !invalidateCustomerOnDenied(detailId, error)) setInvitationError(displayAdminReadError(error));
    } finally {
      if (active()) setInvitationRetrying(false);
    }
  };
  const reloadMaintenanceDetail = async () => {
    if (!detailId || saving || detailLoading || invitationRetrying) return;
    const generation = detailsGeneration.current, actor = actorStamp();
    detailRead.current?.abort();
    const controller = new AbortController(); detailRead.current = controller;
    setDetailLoading(true); setSaveError(null);
    try {
      const current = await supportEnhancements.customerDetail(detailId, controller.signal);
      if (controller.signal.aborted || detailsGeneration.current !== generation || actorStamp() !== actor) return;
      setDetail(current); setDetailActorKey(actor); setMaintenanceNeedsRefresh(false);
    } catch (error) { if (!controller.signal.aborted && detailsGeneration.current === generation && !invalidateCustomerOnDenied(detailId, error)) setSaveError(errorText(error)); }
    finally { if (!controller.signal.aborted && detailsGeneration.current === generation) setDetailLoading(false); }
  };
  const saveMaintenance = async () => {
    if (invitationWriteBlock || isRobotDetail || !detail || !detail.assignmentId || !maintenanceAction || saving || detailLoading || invitationRetrying || maintenanceNeedsRefresh || maintenancePending || detail.agentAdminId !== adminId) return;
    const actor = actorStamp();
    const generation = detailsGeneration.current;
    const payload: MaintenancePayload = { customerId: detail.customerId, assignmentId: detail.assignmentId, enabled: maintenanceAction === "resume", reason: reason.trim(), expectedVersion: detail.maintenanceVersion };
    if (!reasonOk) return;
    const fingerprint = `maintenance:${payload.customerId}:${payload.assignmentId}:${payload.expectedVersion}:${payload.enabled}:${payload.reason}`;
    if (maintenanceCommands.list().some(row => row.actorId === adminId && row.payload.customerId === payload.customerId)) return;
    const key = crypto.randomUUID();
    maintenanceCommands.remember(fingerprint, key, { actorId: adminId, payload });
    if (!maintenanceCommands.isDurablyStored(fingerprint, key)) { maintenanceCommands.forget(fingerprint, key); setSaveError("浏览器存不下这次操作，没有提交维护调整；请允许浏览器保存网站数据后重试。"); return; }
    failedMaintenance.current.delete(payload.customerId);
    setSubmittingMaintenanceKey(key);
    setSaving(true); setSaveError(null);
    let acknowledged = false;
    try {
      const next = await supportClient.setMaintenance(payload.customerId, { enabled: payload.enabled, reason: payload.reason, expectedVersion: payload.expectedVersion, expectedAssignmentId: payload.assignmentId }, key);
      acknowledged = true;
      if (actor !== actorStamp()) return;
      if (next.customerId !== payload.customerId || next.assignmentId !== payload.assignmentId || next.enabled !== payload.enabled) throw new Error("MAINTENANCE_RESULT_MISMATCH");
      const current = await supportClient.customerDetail(payload.customerId);
      if (actor !== actorStamp()) return;
      if (current.customerId !== payload.customerId || current.assignmentId !== payload.assignmentId || current.maintenanceEnabled !== payload.enabled || current.maintenanceVersion <= payload.expectedVersion) throw new Error("MAINTENANCE_READBACK_MISMATCH");
      maintenanceCommands.forget(fingerprint, key);
      setMaintenancePending(null);
      window.dispatchEvent(new Event("support-todo-changed"));
      if (detailsGeneration.current === generation) { setMaintenanceAction(null); setReason(""); await openDetail(payload.customerId); }
      setRowsRefresh((value) => value + 1);
    } catch (error) {
      if (actor !== actorStamp()) return;
      if (!acknowledged && isExplicitRejection(error)) { maintenanceCommands.forget(fingerprint, key); setMaintenancePending(null); setMaintenanceNeedsRefresh(true); setSaveError(errorText(error)); return; }
      if (acknowledged && invalidateCustomerOnDenied(payload.customerId, error)) return;
      // 结果未知只在上方恢复面板说一次（OP-93、DT-12），不另弹提示。
      if (detailsGeneration.current === generation) { closeDetail(); setSnapshot(null); setRowsRefresh(value => value + 1); }
    } finally { setSubmittingMaintenanceKey(undefined); setSaving(false); }
  };
  const checkMaintenance = async (record: MaintenanceRecord) => {
    if (saving || record.actorId !== adminId) return;
    const actor = actorStamp();
    let readingCustomer = false;
    setSaving(true);
    try {
      const result = await supportClient.command(record.commandKey);
      if (actor !== actorStamp()) return;
      if (result.status === "SUCCEEDED" || result.status === "FAILED") {
        readingCustomer = true;
        const current = await supportClient.customerDetail(record.payload.customerId);
        if (actor !== actorStamp() || record.actorId !== useAdminAuth.getState().session?.adminId) return;
        const matches = current.customerId === record.payload.customerId && current.assignmentId === record.payload.assignmentId && (result.status === "SUCCEEDED"
          ? current.maintenanceEnabled === record.payload.enabled && current.maintenanceVersion > record.payload.expectedVersion
          : current.maintenanceEnabled !== record.payload.enabled && current.maintenanceVersion === record.payload.expectedVersion);
        if (!matches) throw new Error("MAINTENANCE_RECOVERY_FACTS_CHANGED");
        if (result.status === "FAILED") failedMaintenance.current.set(record.payload.customerId, record);
        maintenanceCommands.forget(record.fingerprint, record.commandKey); setMaintenancePending(null); setSaveError(null);
        setMaintenanceChecks(({ [record.commandKey]: _check, ...remaining }) => remaining);
        window.dispatchEvent(new Event("support-todo-changed"));
        closeDetail(); setRowsRefresh((value) => value + 1); setNotice(result.status === "FAILED" ? "上次操作没有成功，请重新确认。" : "上次操作已确认，请查看最新资料。");
      } else setMaintenanceChecks(current => ({ ...current, [record.commandKey]: "刚查过，还没有结果，稍后再查。" }));
    } catch (error) {
      if (actor !== actorStamp()) return;
      closeDetail();
      if (!readingCustomer || !invalidateCustomerOnDenied(record.payload.customerId, error)) {
        setMaintenanceChecks(current => ({ ...current, [record.commandKey]: "查询没有成功，原客户和理由已保留，稍后再查。" }));
      }
    }
    finally { setSaving(false); }
  };
  useEffect(() => { window.dispatchEvent(new Event("m1-pending-changed")); }, [maintenancePending, saving]);
  // 上一条、下一条和切视图只在当前页已读到的客户里切（CP-67）；维护提交、支付安全写入（资料视图的解除和详情子页的确认）进行中都切不了。
  const switchLock = saving ? "正在提交维护调整，完成后再切换" : paymentWriteBusy || payFrame?.busy ? "正在处理支付安全，完成后再切换" : undefined;
  const navIndex = detailId ? listRecords.findIndex(row => row.customerId === detailId) : -1;
  const goToCustomer = (offset: number) => {
    const next = listRecords[navIndex + offset];
    if (!next || switchLock || navIndex < 0) return;
    if (drawerView === "funds") setFundsFor(next.customerId);
    setPaySub(null); setPayFrame(null); setPayState(null);
    void openDetail(next.customerId);
  };
  // 键盘关（Esc、×）时 rd Drawer 把焦点还给高亮的这一行；改落到这一行的触发按钮：资金视图回资金格，资料视图回昵称。点外面关的，焦点已跟着点到的地方走，不动。
  const closeFromDrawer = () => {
    const closingId = detailId, closingView = drawerView;
    closeDetail();
    window.setTimeout(() => {
      const row = closingId ? document.querySelector<HTMLElement>(`tr[data-customer-row="${closingId}"]`) : null;
      if (!row || document.activeElement !== row) return;
      (closingView === "funds" && row.querySelector<HTMLElement>("button.m1-fund") || row.querySelector<HTMLElement>("[data-customer-name]"))?.focus();
    }, 0);
  };
  const canMaintain = canBulk && Boolean(detail && detail.assignmentId && detail.agentAdminId === adminId);
  const pendingRecords = maintenanceCommands.list().filter(record => record.actorId === adminId && record.commandKey !== submittingMaintenanceKey);
  // 抽屉和确认框只说为什么锁、去哪查；查询入口和结论只在上方恢复面板那一行（OP-126、DT-12）。抽屉盖住那一行右侧的按钮，所以先关资料。
  const maintenanceBlocked = maintenancePending ? "这位客户有一次维护调整结果未知，暂时不能再调整。关闭资料后，到页面上方查询原操作。" : undefined;
  const maintenanceLocked = "这位客户有一次维护调整结果未知，先到页面上方查询原操作";
  const openMaintenance = (customer: SupportCustomerDetailWithProfile) => {
    if (invitationWriteBlock || customer.robot || customer.profile?.identity.data?.robot) return;
    const failed = failedMaintenance.current.get(customer.customerId);
    const original = failed && failed.actorId === adminId ? failed.payload : undefined;
    const enabled = !customer.maintenanceEnabled;
    setMaintenanceAction(enabled ? "resume" : "stop");
    const draft = suspendedReason.current;
    suspendedReason.current = null;
    setReason(draft && draft.assignmentId === customer.assignmentId && draft.version === customer.maintenanceVersion ? draft.reason
      : original && original.assignmentId === customer.assignmentId
      && original.expectedVersion === customer.maintenanceVersion && original.enabled === enabled ? original.reason : "");
    setReasonLeft(false); setSaveError(null);
  };
  const todoTotal = view === "dashboard" && rows ? rows.total : null;
  const accountTone = (row: SupportCustomer): StateTone => row.accountState === "ACTIVE" ? "ok" : "done";
  const maintenanceTone = (row: SupportCustomer): StateTone => row.maintenanceEnabled === false ? "done" : row.maintenanceStatus === "DUE" ? "neutral" : row.maintenanceStatus === "OPEN" ? "progress" : "done";
  const trend = overview?.performance.trend;
  const hasTrendActivity = Boolean(trend?.some(point => point.executionCount > 0 || point.successfulCycleCount > 0));
  const trendMax = trend?.reduce((max, point) => Math.max(max, point.executionCount, point.successfulCycleCount), 1) ?? 1;
  const reasonOk = reasonRule.ok(reason);
  const reasonLoading = "正在加载，稍候即可提交。";
  const reasonError = reasonRule.error || (reasonRule.ready && reasonLeft && !reasonOk ? reasonRule.hint(reason) : undefined);
  const actionFor = (row: SupportCustomer) => row.waitingReply ? "回复" : row.maintenanceEnabled && row.maintenanceStatus === "DUE" ? "联系维护" : "发起会话";
  const retryRows = () => {
    if (capabilityFailed) teamList.retryCapability();
    else setRowsRefresh(n => n + 1);
  };
  const listState = rowsLoading && !rows ? <BlockState state="loading" title="正在加载客户列表…" /> : rowsError && !rows ? <BlockState state="error" title="客户列表加载失败" detail={rowsError} onRetry={retryRows} /> : !listRecords.length ? <BlockState state="empty" title="当前筛选下没有客户。可切换筛选或等待主管分配。" /> : null;

  const listBlock = scopeBlock || (rowsLoading ? "客户列表正在加载" : rowsError || (!rows ? "客户列表加载失败" : undefined));
  const invitationWriteBlock = listBlock || (detailLoading ? "正在刷新客户资料" : detailError || (invitationRetrying ? INVITATION_REREAD_BLOCK : undefined));
  const transferBlock = invitationWriteBlock || transferError || (transferInScope === null ? "正在加载…" : undefined);
  const canOpenInvitees = teamList.allowed && !!activeTeam && activeTeam.mode !== "NO_ACCESS" && !rowsError;
  const isTeamNoStats = teamList.allowed && activeTeam?.mode === "NO_STATS";
  const isTeamNoAccess = !teamList.allowed || activeTeam?.mode === "NO_ACCESS";
  const teamControlsDisabled = !isTeamPublished || rowsLoading || !!rowsError;
  const teamFresh = activeTeam && teamList.allowed ? teamFreshness(activeTeam, freshNow) : null;
  useEffect(() => {
    if (!isTeamPublished) return;
    const timer = window.setInterval(() => setFreshNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [isTeamPublished]);
  const teamAmountVisible = isTeamShell && personalColumns.isVisible("teamAmount");
  const directTeamVisible = isTeamShell && personalColumns.isVisible("directTeam");
  const indirectTeamVisible = isTeamShell && personalColumns.isVisible("indirectTeam");
  const firstSevenTeamVisible = isTeamShell && personalColumns.isVisible("firstSevenTeam");
  const selfPaymentVisible = isTeamShell && personalColumns.isVisible("selfPayment");
  const recentTeamAmountVisible = isTeamShell && personalColumns.isVisible("recentTeamAmount");
  const recentDirectAmountVisible = isTeamShell && personalColumns.isVisible("recentDirectAmount");
  const recentDirectPaidVisible = isTeamShell && personalColumns.isVisible("recentDirectPaidCount");
  const teamExtraCount = Number(teamAmountVisible) + Number(directTeamVisible) + Number(indirectTeamVisible)
    + Number(firstSevenTeamVisible) + Number(selfPaymentVisible)
    + Number(recentTeamAmountVisible) + Number(recentDirectAmountVisible) + Number(recentDirectPaidVisible) + visibleDevices.length;
  const personalColumnCount = 5 + Number(showInviter) + Number(showInviteCounts) + teamExtraCount;
  const activeTeamWindow: TeamWindow = teamOrder.teamWindow ?? DEFAULT_TEAM_WINDOW;
  const activeWinLabel = teamWindowLabel(activeTeamWindow);
  const growthNote = growthCapability === "unsupported" ? TEAM_GROWTH_UNSUPPORTED_TABLE_NOTE
    : growthCapability === "failed" || snapshot?.customers.records.some(row => row.teamStats?.growth === null) ? GROWTH_FAILED_REASON : undefined;
  const activeTeamSort = requestOrder.teamSort ?? "DEFAULT";
  const activeTeamDirection = requestOrder.teamDirection ?? "DESC";
  const personalDirLabels: readonly [string, string] = activeTeamSort === "TEAM_AMOUNT_USDT" || activeTeamSort === "RECENT_TEAM_AMOUNT_USDT" ? ["从高到低", "从低到高"] : ["从多到少", "从少到多"];
  const teamColSortMark = isTeamShell && activeTeamSort !== "DEFAULT" && (
    activeTeamSort === "TEAM_COUNT"
    || activeTeamSort === "TEAM_PAID_COUNT"
    || activeTeamSort === "RECENT_TEAM_COUNT"
    || activeTeamSort === "RECENT_TEAM_PAID_COUNT"
    || (activeTeamSort === "TEAM_AMOUNT_USDT" && !teamAmountVisible)
    || (activeTeamSort === "DIRECT_PAID_COUNT" && !directTeamVisible)
    || (activeTeamSort === "RECENT_TEAM_AMOUNT_USDT" && !recentTeamAmountVisible)
  ) ? <TeamSortMark sort={activeTeamSort} direction={activeTeamDirection} directionLabels={personalDirLabels} /> : undefined;
  const teamHeaderSub = !isTeamShell ? undefined
    : teamFresh?.text ?? (teamUnresolved || rowsLoading ? "统计截至 —" : "累计");
  const teamHeaderSubTone = teamFresh?.state === "delayed" || teamFresh?.state === "failed" ? "warn" as const : undefined;
  function openInvitees(row: SupportCustomer, relation: TeamRelation, trigger: HTMLButtonElement) {
    if (!canOpenInvitees || row.robot || relation === "ALL" && team?.mode !== "PUBLISHED") return;
    const counts = team?.mode === "PUBLISHED" ? teamInvitationCounts(row.teamStats) : row.invitationCounts;
    if (counts?.status !== "AVAILABLE" || !(relation === "ALL" ? row.teamStats?.total.count : relation === "DIRECT" ? counts.direct : counts.indirect)) return;
    inviteesTrigger.current = trigger;
    closeDetail();
    setInviteesView({ relation, subject: { team, targetId: row.customerId, name: customerName(row), userNo: row.customerNo ?? m1CustomerCode(row.customerId),
      directCount: counts.direct, indirectCount: counts.indirect } });
  }
  function openRecentInvitees(row: SupportCustomer, target: "total" | "direct", count: number, trigger: HTMLButtonElement) {
    if (!canOpenInvitees || row.robot || team?.mode !== "PUBLISHED") return;
    const next = recentMembersView(target, count, activeTeamWindow, growthEnabled && canOpenInvitees);
    if (!next) return;
    const counts = teamInvitationCounts(row.teamStats);
    inviteesTrigger.current = trigger;
    closeDetail();
    setInviteesView({
      relation: next.relation,
      initialViewState: next,
      subject: {
        team,
        targetId: row.customerId,
        name: customerName(row),
        userNo: row.customerNo ?? m1CustomerCode(row.customerId),
        directCount: counts?.status === "AVAILABLE" ? counts.direct : null,
        indirectCount: counts?.status === "AVAILABLE" ? counts.indirect : null,
      },
    });
  }
  const withdrawingFilter = filter === "WITHDRAWING";
  const filterUnavailable = Boolean(snapshot && !snapshot.customers.available);
  // 旧后端：带 includeFunds 读回来的这一页每行都没有 funds（新后端每行都有，整块读不出也是 status=ERROR）。首页待办卡不带 includeFunds、空页看不出来，都不算旧后端，资金视图照常问 fund-summary。
  const fundsHidden = withFunds && fundsMissing;
  const fundErrorRows = listRecords.filter(row => row.funds?.status === "ERROR").length;
  const clearFilters = () => { if (teamOrder.opportunity) changeTeamOrder({}); setBindingSource(undefined); setFilter("TODO"); setKeyword(""); setKeywordDraft(""); setPage(1); };
  const hasCustomersBodyMessage = rowsLoading || (rowsFilterRejected && withdrawingFilter) || Boolean(rowsError) || listRecords.length === 0;
  const personalEmptyTitle = keyword || bindingSource || teamOrder.opportunity ? "没有符合条件的客户。"
    : filter === "TODO" ? "当前没有待办客户。"
    : filter === "ALL" ? "暂无本人客户。主管分配后会显示在这里。"
    : withdrawingFilter ? "没有提现中的客户。" : "没有符合条件的客户。";
  const personalEmptyCanClear = Boolean(keyword || bindingSource || teamOrder.opportunity) || (filter !== "TODO" && filter !== "ALL");
  const drawerProfile = detailActorKey === sessionKey ? detail?.profile : undefined;
  const drawerInviter = inviterDetailView(drawerProfile?.identity.data?.inviter, true, reach);
  const drawerStats = drawerProfile?.statistics;
  const drawerRetry = { onRetry: () => { drawerCountsFocus.arm(); void retryInvitations(); }, retrying: invitationRetrying || saving || paymentWriteBusy, rereading: invitationRetrying };
  const drawerCounts: CountsView | undefined = !detail || drawerStats?.status === "FORBIDDEN" ? undefined
    : invitationError || drawerStats?.status === "ERROR" ? { kind: "failed", reason: invitationError ?? COUNTS_FAILED_REASON, ...drawerRetry }
    : supportCountsView(drawerStats?.data?.invitations, drawerRetry);
  const drawerCountsFocus = useCountsRetryFocus(invitationRetrying, drawerCounts?.kind === "ready");
  // 资料视图判断要点的支付安全一行：读不到写「加载失败」，不写正常（ST-34、CP-84）。
  const payPoint = { label: "支付安全", value: !payState || payState.state === "loading" ? "正在加载…" : payState.state === "reloading" ? "正在重新加载…" : payState.state === "denied" ? "无权限查看" : payState.pending ? `${payState.summary} · 有一笔解除结果未知` : payState.summary,
    state: payState?.state === "failed" ? "danger" as const : payState?.state === "exception" || payState?.pending ? "warn" as const : undefined };
  // 「客户信息」摘要写完整日期，字段名和里面一样（04 N1）；人数没读到时只写这件事（DP-04）。
  const infoSummary = detail ? [drawerCounts?.kind === "ready" ? `直接邀请 ${drawerCounts.direct} 人` : drawerCounts?.kind === "failed" ? "邀请人数加载失败" : "", `上次账户活动 ${formatTime(detail.lastEffectiveAt)}`].filter(Boolean).join(" · ") : "";
  const closePaySub = () => {
    setPaySub(null); setPayFrame(null);
    // 回到资料视图后焦点回「查看详情」（OP-46）。
    window.setTimeout(() => document.querySelector<HTMLElement>(".m1-drawer-main [data-ps-detail]")?.focus(), 0);
  };
  const copySelfIm = (link: string) => {
    const failed = () => ctx.toast("复制失败，请手动选中链接复制", "error");
    if (!navigator.clipboard) { failed(); return; }
    void navigator.clipboard.writeText(link).then(() => ctx.toast("已复制 IM 链接", "success"), failed);
  };
  // 本人一栏（头像、姓名、更换本人头像、我的 IM 工具和链接、我的邀请码）：专属客服在首页，主管兼客服在「我的客户」顶部，同一块（01 PG-15：本人设置不放页头）。
  const identity = <section className="m1-identity" aria-label="本人"><div className="m1-identity-line"><SupportAvatar name={(selfAgent?.name ?? operatorName) || "本人专属客服"} path={selfAvatarSnapshot ? selfAvatarSnapshot.assetId ? "/api/admin/platform/accounts/self/avatar/content" : undefined : selfAgent?.avatarAssetId && adminId ? advisorAvatarPath(adminId) : undefined} version={selfAvatarSnapshot?.avatarVersion ?? selfAgent?.avatarVersion ?? undefined} />
      <strong><AdminIdentityInline identity={selfIdentity} fallback={(selfAgent?.name ?? operatorName) || "本人账号"} /></strong><StatusTag tone="neutral" icon={Headset}>专属客服</StatusTag>
      <SelfAvatarEditor name={adminIdentityFullText(selfIdentity, selfAgent?.name ?? (operatorName || "本人账号"))} ctx={ctx} onChanged={setSelfAvatarSnapshot} onSnapshot={setSelfAvatarSnapshot} onImRead={onImRead} />
    </div>
    <SelfImBar state={selfIm?.state ?? { status: "loading" }} role={permission === "agent" ? "agent" : "supervisor"} onCopy={copySelfIm} onRetry={selfIm?.onRetry} />
    <Fold title="我的邀请码" summary="生成、重置与分享" explain="注册时使用客服码建立专属客服绑定。重置会作废旧码，已有绑定保留。"><SelfInviteCodeBar key={sessionKey} toast={ctx.toast} onReading={setInviteReading} /></Fold></section>;
  return <section className="m1-personal" data-proof="s5a-workbench">
    <RecoveryPanel title={recoveryTitle(pendingRecords.length)} explainLabel="结果未知怎么处理" explain="维护调整发出后没收到明确结果，可能已经生效。先查询原操作；查到前这位客户不能再调整维护。" items={pendingRecords.map(record => ({ key: record.commandKey, createdAt: record.createdAt,
      object: `${record.payload.enabled ? "恢复维护" : "不再维护"} · ${m1CustomerCode(record.payload.customerId)}`, tag: <StatusTag tone="warn">结果未知</StatusTag>,
      line: maintenanceChecks[record.commandKey] ?? "原客户和理由已保留，先查询原操作。",
      actions: <Button size="sm" icon={<Search size={14} aria-hidden />} disabled={saving} onClick={() => void checkMaintenance(record)}>查询原操作</Button>,
      // 原命令号放第三层的「技术信息」折叠，可以复制给值班同事（OP-154）。
      tech: <Fold inset title="技术信息" summary="操作编号"><Facts><Fact k="操作编号"><span data-mono>{record.commandKey}</span><Button size="sm" variant="ghost" aria-label="复制操作编号" onClick={() => { void navigator.clipboard.writeText(record.commandKey).then(() => ctx.toast("已复制操作编号", "success"), () => ctx.toast("复制失败，请手动选择", "error")); }}>复制</Button></Fact></Facts></Fold> }))} />
    {rowsError && rows && <Notice tone="warn" title={m1Stale(rows.evaluatedAt)} action={<Button size="sm" onClick={retryRows}>重试</Button>}>{rowsError}</Notice>}
    {notice && <Notice tone="warn" action={<Button ref={noticeActionRef} size="sm" onClick={() => setNotice(null)}>关闭提示</Button>}>{notice}</Notice>}
    {view === "dashboard" && <>
      {identity}
      {/* 结果未知只在页面上方的恢复面板说（OP-93 第 1 项写原操作和时间），结论句照常说待办，不再写一遍（DT-12）。 */}
      <Conclusion state={todoTotal === null ? "unknown" : "neutral"} icon={todoTotal ? ListChecks : undefined} hint={overview?.counts.waitingReplyCustomers ? "先打开待回复客户，继续处理会话。" : "从下方客户卡开始联系。"} explain="待办客户数按人算，一位客户有几类待办也只算一次；三类待办会重叠，不能相加。">{todoTotal === null ? "待办客户暂未读到" : todoTotal ? `有 ${todoTotal} 位待办客户` : "当前没有待办客户"}</Conclusion>
      {overviewError && !overview && <BlockState state="error" compact title={overviewError} onRetry={() => setRowsRefresh(n => n + 1)} />}
      <ListBand label="今日服务待办" mode="summary" items={[
        { key: "todo", label: "待办客户", dot: "neutral", value: todoTotal ?? "—", unit: "位", onSelect: () => showCustomers("TODO"), explain: { label: "待办客户的说明", content: "按客户算的待办总数，同一客户只算一次。" } },
        ...([["waitingReplyCustomers", "待专属客服回复", "WAITING_REPLY"], ["firstContactCustomers", "首次待联系", "FIRST_CONTACT"], ["dueMaintenanceCustomers", "待维护", "DUE"]] as const).map(([key, label, target]) => ({
          key,
          label,
          dot: "neutral" as const,
          value: overview?.counts[key] ?? "—",
          unit: "位",
          onSelect: () => showCustomers(target),
          explain: { label: `${label}的说明`, content: key === "waitingReplyCustomers" ? "已读不会清除待回复，须由专属客服回复。" : key === "firstContactCustomers" ? "按当前绑定识别首次待联系。" : "需要主动联系的客户；暂停维护的客户不计入。" },
        })),
      ]} />
      {navigation}
      <Panel title="待办客户" sub={rows ? `展示 ${listRecords.length} / ${rows.total} 位 · ${businessZone().label}` : "尚未读取"} explain="按系统给的待办顺序排，待回复的客户在前。" actions={<Button size="sm" onClick={() => showCustomers("TODO")}>查看全部</Button>}>
        {listState ?? <ul className="m1-todo-cards">{listRecords.map(row => <li key={row.customerId}>
          <div className="m1-todo-identity"><SupportAvatar name={customerName(row)} path={row.customerAvatarRef ?? undefined} /><div><Button variant="ghost" size="sm" onClick={() => openCustomer(row.customerId, "profile")}>{customerName(row)}</Button><span className="rd-note"><span className="m-user-code">{m1CustomerCode(row.customerId)}</span></span></div><Button size="sm" variant={row.waitingReply ? "primary" : "secondary"} onClick={() => openChat(row.customerId, !row.waitingReply && row.maintenanceEnabled && row.maintenanceStatus === "DUE")}>{actionFor(row)}</Button></div>
          <div className="m1-todo-status"><StatusTag tone={accountTone(row)}>{labelForAccount(row.accountState)}</StatusTag><StatusTag tone={maintenanceTone(row)}>{labelForMaintenance(row)}</StatusTag>{row.waitingReply && <StatusTag tone="neutral">待专属客服回复</StatusTag>}{row.maintenanceEnabled && row.firstContact && <StatusTag tone="neutral">首次待联系</StatusTag>}</div>
        </li>)}</ul>}
      </Panel>
      <Fold title="最近会话" summary={recentError ? "读取失败" : recent === null ? "尚未读取" : `${recent.length} 条 · ${businessZone().label}`} actions={<a className="rd-link" href="/service/sessions" onClick={event => { event.preventDefault(); router.push("/service/sessions"); }}>查看会话</a>}>
        {recentError ? <BlockState state="error" title="最近会话加载失败" detail={recentError} onRetry={() => setRecentRefresh(n => n + 1)} /> : recent === null ? <BlockState state="loading" title="正在加载…" /> : !recent.length ? <BlockState state="empty" title="暂无最近会话。可从本人客户列表发起联系。" /> : <ul className="m1-recent-list">{recent.map(item => <li key={item.conversationNo}><RobotNamed robot={item.robot === true}><Button variant="ghost" onClick={() => router.push(`/service/sessions?conversationNo=${encodeURIComponent(item.conversationNo)}`)}>{operatorNicknameText(item.customerName || "") || m1CustomerCode(item.customerId)}</Button></RobotNamed><span data-user-content>{item.lastMessageKind === "IMAGE" ? "[图片]" : item.lastMessage || "暂无消息预览"}</span><span className="rd-note"><ListTime value={item.lastTs} />{item.unreadCount > 0 ? ` · ${item.unreadCount} 条未读` : ""}</span></li>)}</ul>}
      </Fold>
      <Fold title="本人客户与期间业绩" summary={overview ? <>截至 <ListTime value={overview.evaluatedAt} />（{businessZone().label}）</> : "尚未读取"}>
        <ul className="m1-tiles" aria-label="本人客户">{metricDefs.map(item => { const value = overview?.counts[item.key]; return <li key={item.key}><span>{item.key === "windowActiveCustomers" && overview?.activityWindowDays ? `近 ${overview.activityWindowDays} 天活跃` : item.label}</span><span className={`m1-tile-value${value ? "" : " m1-quiet"}`}><button type="button" className="rd-link" aria-label={`${item.label} ${value ?? "—"} 位，查看名单`} onClick={() => showCustomers(item.filter)}>{value ?? "—"}</button><small>位</small></span></li>; })}</ul>
        {overview && overview.unknownWindowCount > 0 && <Notice tone="warn">已核实活跃 {overview.knownActiveCount} 位，另有 {overview.unknownWindowCount} 位活动数据还在核实；名单只列已核实的客户。</Notice>}
        {primarySummary}
      </Fold>
      <Fold title="维护进展" summary={overview?.performance ? `执行次数 ${overview.performance.executionCount} · 成功周期 ${overview.performance.successfulCycleCount}` : "尚未同步"} explain="执行后仍须出现新的真实账户活动才计成功。暂停主动维护不会解除专属客服归属或屏蔽求助。">
        <PageTabs level={2} label="维护进展内容" value={maintenanceTab} onChange={setMaintenanceTab} items={[{ value: "summary", label: "概况" }, { value: "daily", label: "逐日" }]} />
        <p className="rd-note">{overview?.performance ? `${formatBusinessTimeCompact(overview.performance.from, "—")} 至 ${formatBusinessTimeCompact(overview.performance.to, "—")}（${businessZone().label}）` : "统计区间待同步"}</p>
        {maintenanceTab === "summary" ? <ul className="m1-tiles" aria-label="维护概况">{([ ["EXECUTION", overview?.performance.executionCount], ["SUCCESSFUL_CYCLE", overview?.performance.successfulCycleCount], ["SUCCESSFUL_CUSTOMER", overview?.performance.successfulCustomerCount], ["STOPPED", overview?.counts.stoppedMaintenanceCustomers] ] as const).map(([metric, count]) => <li key={metric}><span>{maintenanceLabels[metric]}</span>{count == null ? <span className="m1-tile-value m1-quiet">—</span> : <button type="button" className={`rd-link m1-tile-value${count ? "" : " m1-quiet"}`} onClick={() => setMaintenanceChoice({ metric })}>{count}</button>}</li>)}</ul> : trend?.length ? (hasTrendActivity ? (
          <figure className="s5a-trend m1-trend" aria-label="逐日维护执行与成功周期"><div className="s5a-trend-bars">{trend.map(point => <div key={point.day} className="s5a-trend-day"><div className="s5a-trend-pair">{([ ["EXECUTION", point.executionCount], ["SUCCESSFUL_CYCLE", point.successfulCycleCount] ] as const).map(([metric, count]) => { const barStyle = { height: count / trendMax * 100 + "%" }; return <Button variant="ghost" key={metric} className="m1-stat-bar" aria-label={`${point.day} ${metric === "EXECUTION" ? `执行 ${count} 次` : `成功 ${count} 个周期`}，查看明细`} onClick={() => setMaintenanceChoice({ metric, day: point.day })}><i style={barStyle} /></Button>; })}</div><small>{point.day.slice(5)}</small><div className="m1-trend-values">{([ ["EXECUTION", point.executionCount], ["SUCCESSFUL_CYCLE", point.successfulCycleCount] ] as const).map(([metric, count]) => <Button key={metric} variant="ghost" size="sm" aria-label={`${point.day} ${metric === "EXECUTION" ? `执行 ${count} 次` : `成功 ${count} 个周期`}，查看明细`} onClick={() => setMaintenanceChoice({ metric, day: point.day })}>{count}</Button>)}</div></div>)}</div><figcaption className="m1-trend-legend"><span><i data-series="1" aria-hidden="true" />执行次数</span><span><i data-series="2" aria-hidden="true" />成功周期</span><Explain label="逐日图的说明" content="每个业务日两根柱：执行次数和成功周期，两者不是同一批周期；点柱或下面的数字核对当天明细，0 次也可以核对。" /></figcaption></figure>
        ) : (
          <div className="m1-trend-empty">
            <p className="m1-trend-empty-text">这段时间没有执行，也没有成功周期</p>
            <ul className="m1-trend-zero-days" aria-label="逐日维护明细入口">
              {trend.map(point => (
                <li key={point.day}>
                  <span className="m1-trend-zero-day">{point.day.slice(5)}</span>
                  <span className="m1-trend-zero-actions">
                    <Button variant="ghost" size="sm" aria-label={`${point.day} 执行 0 次，查看明细`} onClick={() => setMaintenanceChoice({ metric: "EXECUTION", day: point.day })}><span>执行 <span className="m1-trend-zero-val">0</span> 次</span></Button>
                    <Button variant="ghost" size="sm" aria-label={`${point.day} 成功 0 个周期，查看明细`} onClick={() => setMaintenanceChoice({ metric: "SUCCESSFUL_CYCLE", day: point.day })}><span>成功 <span className="m1-trend-zero-val">0</span> 个周期</span></Button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )) : <BlockState state="empty" title="趋势数据尚未同步。" />}
      </Fold>
      {statSource && <M1StatisticDetails key={overview?.snapshotId} source={statSource} onClose={() => setMaintenanceChoice(null)} onInvalid={invalidateStatistic} />}
    </>}
    {view === "customers" && permission !== "agent" && identity}
    {view === "customers" && <Panel
      title="我的客户"
      sub={<>
        <span>共 {rows ? fmtNum(rows.total) : rowsLoading && customerTotal ? fmtNum(customerTotal) : "—"} 位 · {businessZone().label}</span>
        {(isTeamShell || isTeamNoStats) && (
          <span className="m1-panel-hint">
            团队列里带<span className="tm-hint-u">下划线</span>的人数可点开名单，其余团队数和金额只显示
            {isTeamPublished && growthNote && ` · ${growthNote}`}
          </span>
        )}
      </>}
      explain={isTeamShell || isTeamNoStats ? "按当前邀请关系统计，和奖励结算记录不一定一致。直接邀请为第 1 层，间接邀请为第 2 层及以下全部；团队订单额为累计有效付款净额（USDT）。" : undefined}
      actions={<>
        {isTeamShell && growthEnabled && (
          <TeamWindowSwitch
            compact
            value={activeTeamWindow}
            disabled={teamControlsDisabled}
            onChange={next => changeTeamOrder({ teamWindow: next })}
          />
        )}
        {isTeamShell && (
          <TeamSortControls
            growthEnabled={growthEnabled}
            sort={activeTeamSort}
            direction={activeTeamDirection}
            disabled={teamControlsDisabled || !!teamOrder.opportunity}
            label="我的客户排序"
            directionLabels={personalDirLabels}
            onSortChange={next => changeTeamOrder(next === "DEFAULT" ? {} : { teamSort: next, teamDirection: teamOrder.teamSort ? (teamOrder.teamDirection ?? "DESC") : "DESC" })}
            onDirectionToggle={() => {
              if (activeTeamSort !== "DEFAULT") changeTeamOrder({ teamSort: activeTeamSort, teamDirection: activeTeamDirection === "DESC" ? "ASC" : "DESC" });
            }}
          />
        )}
        {customerPresets}
        {(isTeamShell || teamList.deviceCapability === "supported") && (
          <ColumnPicker
            columns={personalColumns}
            title="显示更多列"
            sub="按账号记住你的选择。"
            groupHints={{ 团队: "只显示，不能点" }}
            showLockedAsNote
            disabled={columnsDisabled && !(rowsLoading && deviceRead.adding && rows)}
          />
        )}
        {canBulk && <Button disabledReason={listBlock} onClick={() => { if (!listBlock) setBulkOpen(true); }}>圈选群发</Button>}
      </>}
    >
      <FilterBar onSubmit={() => { setPage(1); setKeyword(keywordDraft.trim()); }} onClear={clearFilters} canClear={filter !== "TODO" || Boolean(keyword || bindingSource || teamOrder.opportunity)}
        applied={[
          ...(bindingSource ? [{ key: "bindingSource", label: `绑定来源：${bindingSourceLabels[bindingSource]}`, onRemove: () => { setBindingSource(undefined); setPage(1); } }] : []),
          ...(teamOrder.opportunity ? [{ key: "opportunity", label: fixedOrders[teamOrder.opportunity].label, onRemove: () => changeTeamOrder({}) }] : []),
        ]} action={<Button type="submit">查询</Button>}>
        <FilterField label="客户" grow><Input aria-label="查询客户名称或用户编码" value={keywordDraft} onChange={e => setKeywordDraft(e.target.value)} placeholder="客户名称或用户编码" /></FilterField>
        <FilterField label="服务状态"><Select aria-label="筛选客户" value={filter} options={[{ value: "ALL", label: filterLabel("ALL") }]} groups={filterGroups(fundsHidden)} onChange={value => { setFilter(value as SupportCustomerFilter); setPage(1); }} /></FilterField>
      </FilterBar>
      {isTeamPublished && teamList.updated && !rowsLoading && (
        <Notice tone="ok" action={<Button size="sm" onClick={teamList.dismissUpdated}>知道了</Button>}>
          <b>统计已更新到 {teamList.updated}。</b>按原来的筛选和排序回到第 1 页重读，没有把两份统计拼在一张表里。
        </Notice>
      )}
      {teamFresh?.state === "delayed" && (
        <Notice tone="warn" action={<Button size="sm" loading={rowsLoading} onClick={() => setRowsRefresh(n => n + 1)}>刷新</Button>}>
          <b>{teamFresh.text}。</b>团队人数、付费人数和订单额停在这一刻，刷新只重读，不会触发重算。
        </Notice>
      )}
      {teamFresh?.state === "failed" && (
        <Notice tone="warn" action={<Button size="sm" loading={rowsLoading} onClick={() => setRowsRefresh(n => n + 1)}>刷新</Button>}>
          <b>{teamFresh.text}。</b>最近一次团队统计没有算完，下一份算好后刷新就能看到。
        </Notice>
      )}
      {teamFresh?.state === "unavailable" && (
        <Notice tone="warn" action={<Button size="sm" loading={rowsLoading} onClick={() => setRowsRefresh(n => n + 1)}>重读</Button>}>
          <b>团队统计暂不可用。</b>首份团队统计还没算出来，现在只显示直接、间接人数，可点开名单；付费人数、订单额和团队排序等统计出来后才有。
        </Notice>
      )}
      {!hasCustomersBodyMessage && fundsHidden && <Notice tone="neutral">这里暂时看不到资金，资金列先显示「—」，也不能按「提现中」筛选。</Notice>}
      {!hasCustomersBodyMessage && fundErrorRows > 0 && <Notice tone="warn" action={<Button size="sm" onClick={() => setRowsRefresh(n => n + 1)}>重试</Button>}>{fundErrorRows} 位客户的资金没有加载出来，其他资金照常显示。</Notice>}
      <Table
        label="我的客户"
        aria-busy={rowsLoading}
        className="m1-personal-table"
        data-team-v2={!isTeamLegacy ? "" : undefined}
        data-extra-cols={teamExtraCount > 0 ? String(teamExtraCount) : undefined}
        data-inviter={showInviter ? "" : undefined}
        data-invites={showInviteCounts ? "" : undefined}
      >
        <thead>
          <Tr>
            <Th sticky="start" className="m1-col-customer">客户</Th>
            <Th className="m1-col-status">状态</Th>
            {showInviter && (
              <Th className="m1-col-inviter" title="当前直接邀请人；被改过邀请人时显示的是新的上级。">
                <TeamTh main="邀请人" sub="当前直接邀请人" />
              </Th>
            )}
            {showInviteCounts && (
              isTeamLegacy ? (
                <Th align="right" className="m1-th-invites">
                  邀请人数<Explain label="邀请人数的说明" content={invitationCountsHeaderExplain(canOpenInvitees)} />
                </Th>
              ) : isTeamNoStats ? (
                <Th className="m1-col-team" title={invitationCountsHeaderExplain(canOpenInvitees)}>
                  <TeamTh main="团队" sub="团队统计暂不可用" subTone="warn" />
                </Th>
              ) : isTeamNoAccess ? (
                <Th className="m1-col-team" title={invitationCountsHeaderExplain(false)}>
                  <TeamTh main="团队" sub="直接、间接人数" />
                </Th>
              ) : (
                <Th
                  className="m1-col-team"
                  title="按当前邀请关系统计，和奖励结算记录不一定一致。直接邀请为第 1 层，间接邀请为第 2 层及以下全部；带下划线的人数可点开名单，其余团队数和金额只显示。"
                >
                  <TeamTh main="团队" sortMark={teamColSortMark} sub={teamHeaderSub} subTone={teamHeaderSubTone} />
                </Th>
              )
            )}
            {teamAmountVisible && (
              <Th align="right" className="m1-col-team-num" title="团队累计有效付款订单额（USDT），按当前邀请关系统计，只显示，不能点。">
                <TeamTh
                  align="right"
                  main="团队订单额"
                  sortMark={activeTeamSort === "TEAM_AMOUNT_USDT" ? <TeamSortMark sort="TEAM_AMOUNT_USDT" direction={activeTeamDirection} directionLabels={["从高到低", "从低到高"]} compact /> : undefined}
                  sub="累计 · USDT"
                />
              </Th>
            )}
            {directTeamVisible && (
              <Th align="right" className="m1-col-team-num" title="直接邀请（第 1 层）付费人数和累计订单额（USDT），只显示，不能点。">
                <TeamTh
                  align="right"
                  main="直接邀请"
                  sortMark={activeTeamSort === "DIRECT_PAID_COUNT" ? <TeamSortMark sort="DIRECT_PAID_COUNT" direction={activeTeamDirection} compact /> : undefined}
                  sub="付费人数 · 订单额 USDT"
                />
              </Th>
            )}
            {indirectTeamVisible && (
              <Th align="right" className="m1-col-team-num" title="间接邀请（第 2 层及以下）付费人数和累计订单额（USDT），只显示，不能点。">
                <TeamTh align="right" main="间接邀请" sub="付费人数 · 订单额 USDT" />
              </Th>
            )}
            {firstSevenTeamVisible && (
              <Th align="right" className="m1-col-team-num" title="第 1–7 层总人数和累计订单额（USDT），只显示，不能点。第 7 层以下超出 1–7 层统计范围；团队等级、七层奖励和对碰各按原规则计算，这里的人数和金额只用于观察。">
                <TeamTh align="right" main="第 1–7 层" sub="人数 · 订单额 USDT" />
              </Th>
            )}
            {selfPaymentVisible && (
              <Th align="right" className="m1-col-team-num" title="这位客户本人的累计有效付款订单额（USDT）和单数，只显示，不能点。">
                <TeamTh align="right" main="本人付费" sub="累计 · USDT" />
              </Th>
            )}
            {recentTeamAmountVisible && (
              <Th align="right" className="m1-col-team-num" title={`团队成员${activeWinLabel}有效付款净订单额（USDT），只显示，不能点。`}>
                <TeamTh
                  align="right"
                  main={`${activeWinLabel} 新增订单额`}
                  sortMark={activeTeamSort === "RECENT_TEAM_AMOUNT_USDT" ? <TeamSortMark sort="RECENT_TEAM_AMOUNT_USDT" direction={activeTeamDirection} directionLabels={["从高到低", "从低到高"]} compact /> : undefined}
                  sub="全部层 · USDT"
                />
              </Th>
            )}
            {recentDirectAmountVisible && (
              <Th align="right" className="m1-col-team-num" title={`直接邀请（第 1 层）成员${activeWinLabel}有效付款净订单额（USDT），只显示，不能点。`}>
                <TeamTh align="right" main={`${activeWinLabel} 直接新增订单额`} sub="第 1 层 · USDT" />
              </Th>
            )}
            {recentDirectPaidVisible && (
              <Th align="right" className="m1-col-team-num" title={`直接邀请（第 1 层）成员${activeWinLabel}首次有效付款人数，只显示，不能点。`}>
                <TeamTh align="right" main={`${activeWinLabel} 直接新付费人数`} sub="第 1 层" />
              </Th>
            )}
            {visibleDevices.map(column => <Th key={column.key} align="right" className="m1-col-team-num">{column.label}</Th>)}
            <Th align="right" className="m1-col-funds">
              <TeamTh
                align="right"
                main={<span className="m1-th-title">资金<Explain label="资金列的说明" rows={[{ k: "第一行", v: "可用余额" }, { k: "提现中标签", v: "钱已从余额扣出，还没到账也没退回" }, { k: "第二行", v: "累计充值、累计提现的笔数和金额，提现只算已到账" }, { k: "点这一格", v: "打开这位客户的资金明细" }]} /></span>}
                sub="USDT"
              />
            </Th>
            <Th className="m1-col-login">上次登录</Th>
            <Th sticky="end" className="m1-col-op">操作</Th>
          </Tr>
        </thead>
        <tbody>
          {rowsLoading && (!rows || deviceRead.adding) && (
            <>
              {!listRecords.length && <TableLoading columns={personalColumnCount} rows={Math.min(pageSize, 6)} />}
              <tr className="m1-load-tr">
                <td colSpan={personalColumnCount}>
                  <div className="m1-load-line" role="status">
                    <RefreshCw size={14} className="m1-spin" aria-hidden />
                    <span>正在加载客户列表…</span>
                  </div>
                </td>
              </tr>
            </>
          )}
          {rowsLoading && !rows ? null : rowsFilterRejected && withdrawingFilter ? (
            <TableMessage columns={personalColumnCount} role="status">
              <BlockState state="empty" title="现在还不能按「提现中」筛选" detail="这里暂时看不到资金。可以清除筛选，或在「服务状态」里选「全部客户」。" onRetry={clearFilters} retryLabel="清除筛选" />
            </TableMessage>
          ) : rowsError && !rows ? (
            <TableMessage columns={personalColumnCount} role="alert">
              <BlockState state="error" title="客户列表加载失败" detail={filterUnavailable && withdrawingFilter ? "提现中的客户暂时筛不出来。筛选条件已保留，可以稍后重试。" : rowsError} onRetry={retryRows} />
            </TableMessage>
          ) : listRecords.length === 0 ? (
            <TableMessage columns={personalColumnCount} role="status">
              <BlockState state="empty" title={personalEmptyTitle} onRetry={personalEmptyCanClear ? clearFilters : undefined} retryLabel={personalEmptyCanClear ? "清除筛选" : undefined} />
            </TableMessage>
          ) : listRecords.map(row => {
            const inviteCounts = row.robot ? undefined : team?.mode === "PUBLISHED" ? teamInvitationCounts(row.teamStats) : row.invitationCounts;
            return (
              <Tr key={row.customerId} inert={rowsLoading} data-customer-row={row.customerId} selected={row.customerId === detailId || inviteesView?.subject.targetId === row.customerId} onOpen={() => openCustomer(row.customerId, "profile")}>
                <Td sticky="start" className="m1-col-customer">
                  <div className="m1-customer-name">
                    <SupportAvatar name={customerName(row)} path={row.customerAvatarRef ?? undefined} />
                    <div>
                      <RobotNamed robot={row.robot === true}><CustomerNameButton name={customerName(row)} onOpen={() => openCustomer(row.customerId, "profile")} /></RobotNamed>
                      <span className="rd-note"><span className="m-user-code">{m1CustomerCode(row.customerId)}</span></span>
                    </div>
                  </div>
                </Td>
                <Td className="m1-col-status">
                  <span className="m1-status-cell">
                    <span className="m1-tags"><StatusTag tone={accountTone(row)}>{labelForAccount(row.accountState)}</StatusTag><StatusTag tone={maintenanceTone(row)}>{labelForMaintenance(row)}</StatusTag></span>
                    {(row.waitingReply || row.maintenanceEnabled && row.firstContact) && (
                      <span className="m1-tags">
                        {row.waitingReply && <StatusTag tone="warn" icon={MessageSquare}>待回复</StatusTag>}
                        {row.maintenanceEnabled && row.firstContact && <StatusTag tone="neutral" icon={UserRoundPlus}>首次待联系</StatusTag>}
                      </span>
                    )}
                  </span>
                </Td>
                {showInviter && <Td className="m1-col-inviter"><InviterCell view={inviterView(row.inviter)} /></Td>}
                {showInviteCounts && (
                  isTeamLegacy ? (
                    <Td align="right">
                      <InvitationCountsCell view={invitationCountsView(inviteCounts)} subjectName={customerName(row)} triggerKey={row.customerId} onOpen={canOpenInvitees ? (relation, trigger) => openInvitees(row, relation, trigger) : undefined} />
                    </Td>
                  ) : isTeamPublished ? (
                    <Td className="m1-col-team">
                      <TeamListCell
                        row={row}
                        canReadList={canOpenInvitees}
                        subjectName={customerName(row)}
                        triggerKey={row.customerId}
                        activeSort={activeTeamSort}
                        teamWindow={activeTeamWindow}
                        showGrowth={growthEnabled}
                        onOpen={canOpenInvitees ? (relation, trigger) => openInvitees(row, relation, trigger) : undefined}
                        onOpenRecent={canOpenInvitees ? (target, count, trigger) => openRecentInvitees(row, target, count, trigger) : undefined}
                      />
                    </Td>
                  ) : (
                    <Td className="m1-col-team">
                      <TeamNoStatsCell
                        view={invitationCountsView(row.invitationCounts)}
                        subjectName={customerName(row)}
                        triggerKey={row.customerId}
                        onOpen={isTeamNoStats && canOpenInvitees ? (relation, trigger) => openInvitees(row, relation, trigger) : undefined}
                      />
                    </Td>
                  )
                )}
                {teamAmountVisible && <Td align="right" className="m1-col-team-num"><TeamAmountListCell row={row} lead={activeTeamSort === "TEAM_AMOUNT_USDT"} /></Td>}
                {directTeamVisible && <Td align="right" className="m1-col-team-num"><TeamPaidGroupListCell row={row} group="direct" leadPaid={activeTeamSort === "DIRECT_PAID_COUNT"} /></Td>}
                {indirectTeamVisible && <Td align="right" className="m1-col-team-num"><TeamPaidGroupListCell row={row} group="indirect" /></Td>}
                {firstSevenTeamVisible && <Td align="right" className="m1-col-team-num"><TeamFirstSevenListCell row={row} /></Td>}
                {selfPaymentVisible && <Td align="right" className="m1-col-team-num"><TeamSelfPaymentListCell row={row} /></Td>}
                {recentTeamAmountVisible && <Td align="right" className="m1-col-team-num"><TeamRecentAmountListCell row={row} group="total" teamWindow={activeTeamWindow} lead={activeTeamSort === "RECENT_TEAM_AMOUNT_USDT"} /></Td>}
                {recentDirectAmountVisible && <Td align="right" className="m1-col-team-num"><TeamRecentAmountListCell row={row} group="direct" teamWindow={activeTeamWindow} /></Td>}
                {recentDirectPaidVisible && <Td align="right" className="m1-col-team-num"><TeamRecentDirectPaidListCell row={row} teamWindow={activeTeamWindow} /></Td>}
                {visibleDevices.map(column => <Td key={column.key} align="right" className="m1-col-team-num">{deviceCell(column.key, row.deviceCounts)}</Td>)}
                <Td align="right" className="m1-col-funds"><FundCell funds={row.funds} name={customerName(row)} onOpen={() => openCustomer(row.customerId, "funds")} /></Td>
                <Td className="m1-col-login"><span className="m1-nowrap"><ListTime value={row.lastEffectiveAt} /></span></Td>
                <Td sticky="end" className="m1-col-op"><Button size="sm" onClick={() => openChat(row.customerId, !row.waitingReply && row.maintenanceEnabled && row.maintenanceStatus === "DUE")}>{actionFor(row)}</Button></Td>
              </Tr>
            );
          })}
        </tbody>
      </Table>
      {customerTotal > 0 && <Pager label="我的客户" hideTotal total={customerTotal} page={page} pageSize={pageSize} sizes={PAGE_SIZES} loading={rowsLoading} onPage={next => { forgetDrawerSource(); setPage(next); }} onPageSize={size => { setPageSize(size); setPage(1); }} />}
    </Panel>}
    {bulkOpen && <SupportBulkComposer workbench createBlocked={listBlock} ctx={ctx} onClose={() => setBulkOpen(false)} />}
    <InviteesDrawer
      open={canOpenInvitees && inviteesView !== null}
      subject={inviteesView?.subject ?? null}
      initialRelation={inviteesView?.relation ?? "DIRECT"}
      scope="support"
      onCustomerMissing={id => ctx.invalidateScope(undefined, id)}
      returnTo={typeof window !== "undefined" ? window.location.pathname + window.location.search : undefined}
      returnFocus={() => {
        if (inviteesTrigger.current?.isConnected) return inviteesTrigger.current;
        return inviteesView ? teamTriggerElement(inviteesView) : null;
      }}
      {...teamList.drawer}
      onTeamReadFailure={onTeamFailure}
      onProfileNavigate={(member, column) => teamList.remember(team, undefined, { member, column })}
      onOpenAnalysis={tripId => teamList.remember(team, undefined, { tripId, keyword })}
    />
    {detailId && <Drawer open title="客户资料" sub={detail ? <>{customerName(detail)} · <span data-mono>{m1CustomerCode(detail.customerId)}</span>{isRobotDetail && <> <RobotBadge /></>}</> : "正在加载"} busy={saving || Boolean(payFrame?.busy)} onClose={closeFromDrawer}
      nav={{ onPrev: () => goToCustomer(-1), onNext: () => goToCustomer(1), hasPrev: navIndex > 0, hasNext: navIndex >= 0 && navIndex < listRecords.length - 1, unavailable: switchLock ?? (navIndex < 0 ? rowsLoading ? "客户列表正在加载" : "这位客户不在当前列表里" : undefined) }}
      footer={paySub ? payFrame?.footer ? <div ref={setPayFooter} className="m1-pay-foot" /> : undefined : drawerView === "funds" ? <div className="m1-drawer-actions"><Button onClick={() => openChat(detailId)}>联系客户</Button></div> : detail && <div className="m1-drawer-actions">{isRobotDetail
        // 机器人：底部只写一次原因，旁边给去机器人管理的入口；联系客户照常，维护和转绑灰掉（PRD §6.5、OP-126、DT-12）。
        ? <><p className="rd-toolbar-note c7-robot-reason">{ROBOT_WRITE_BLOCKED}</p><RobotAdminLink href={robotAdminHref} /></>
        : invitationWriteBlock && (canMaintain && !maintenancePending || permission !== "agent" && detail.assignmentId && transferInScope !== false) && <p className="rd-toolbar-note">{invitationWriteBlock}</p>}<Button onClick={() => openChat(detail.customerId)}>联系客户</Button>{canMaintain && <Button disabled={saving} disabledReason={isRobotDetail ? ROBOT_WRITE_BLOCKED : maintenancePending ? maintenanceLocked : invitationWriteBlock} onClick={() => openMaintenance(detail)}>{detail.maintenanceEnabled ? "不再维护" : "恢复维护"}</Button>}{permission !== "agent" && detail.assignmentId && transferInScope !== false && <Button data-transfer-customer={detail.customerId} disabledReason={isRobotDetail ? ROBOT_WRITE_BLOCKED : transferBlock} onClick={() => { if (!transferBlock) onTransfer?.(detail.customerId); }}>正式转绑客户</Button>}</div>}>
      {/* 支付安全详情子页：返回只在顶部，底栏只有「解除锁定」（有权限时），确认框叠在抽屉上（04、11，PG-38）。 */}
      {paySub && detail && paymentSecurityPort && <PaymentSecurityDetail key={`${sessionKey}|${paymentSecurityPort.key}|${paySub.id}`} port={paymentSecurityPort} recordId={paySub.id} userLabel={`${customerName(detail)} · ${m1CustomerCode(detail.customerId)}`} objectNoun="客户" initialAction={paySub.release} retryMissingRelease writeBlockedReason={isRobotDetail ? ROBOT_WRITE_BLOCKED : invitationWriteBlock} onWriteBusy={setPaymentWriteBusy} onClose={closePaySub}
        host={{ footer: payFooter, backLabel: "返回客户资料", onBack: closePaySub, onFrame: setPayFrame }} />}
      <div className="m1-drawer-main" hidden={Boolean(paySub)}>
      <div className="m1-view-switch">
        <PageTabs label="客户资料视图" ids={drawerTabs} value={drawerView} onChange={next => { if (next === "funds") setFundsFor(detailId); setDrawerView(next); }}
          items={[{ value: "profile", label: "资料", disabled: Boolean(switchLock) && drawerView !== "profile" }, { value: "funds", label: "资金", disabled: Boolean(switchLock) && drawerView !== "funds" }]} />
        {switchLock && <span className="m1-view-lock" role="status">{switchLock}</span>}
      </div>
      <div {...drawerTabs.panel("profile")} className="m1-view-pane" hidden={drawerView !== "profile"}>
      {detail && (detailError || transferError) && <Notice tone="warn" title={detailError ? m1Stale(detail.evaluatedAt) : undefined} action={<Button size="sm" onClick={() => void openDetail(detailId, true)}>重试</Button>}>{detailError || transferError}</Notice>}
      {detailLoading && !detail ? <BlockState state="loading" title="正在加载…" /> : detailError && !detail ? <BlockState state="error" title="客户资料加载失败" detail={detailError} onRetry={() => void openDetail(detailId)} /> : detail && <>
        {/* 开头 3 行判断要点：要不要维护、有没有待办、支付安全有没有事（OP-149、DP-16）；其余事实收进「客户信息」（04 N1）。 */}
        <JudgmentPoints rows={[
          { label: "维护", value: <>{labelForMaintenance(detail)}{detail.nextMaintenanceAt && <> · 下次维护 {formatTime(detail.nextMaintenanceAt)}</>}</> },
          { label: "待办", value: detail.waitingReply || detail.maintenanceEnabled && detail.firstContact ? <span className="m1-tags">{detail.waitingReply && <StatusTag tone="warn" icon={MessageSquare}>待回复</StatusTag>}{detail.maintenanceEnabled && detail.firstContact && <StatusTag tone="neutral" icon={UserRoundPlus}>首次待联系</StatusTag>}</span> : <span className="m1-point-quiet">无</span> },
          ...(paymentSecurityPort ? [payPoint] : []),
        ]} />
        <Fold title="客户信息" alert={drawerCounts?.kind === "failed"} summary={infoSummary}>
          <div className="m1-info-groups">
            <section className="m1-info-group" aria-label="归属"><h4>归属</h4><Facts><Fact k="当前专属客服"><AdminIdentityInline identity={detail.agentIdentity} fallback={detail.agentName ?? "—"} /></Fact><Fact k="用户编码"><span data-mono>{m1CustomerCode(detail.customerId)}</span></Fact>{drawerInviter && <Fact k="邀请人"><InviterValue view={drawerInviter} /></Fact>}</Facts></section>
            <section className="m1-info-group" aria-label="状态"><h4>状态</h4><Facts><Fact k="账户状态"><StatusTag tone={accountTone(detail)}>{labelForAccount(detail.accountState)}</StatusTag></Fact><Fact k="维护状态"><StatusTag tone={maintenanceTone(detail)}>{labelForMaintenance(detail)}</StatusTag></Fact></Facts></section>
            <section className="m1-info-group" aria-label="时间"><h4>时间（{businessZone().label}）</h4><Facts><Fact k="上次账户活动">{formatTime(detail.lastEffectiveAt)}</Fact><Fact k="下次维护">{formatTime(detail.nextMaintenanceAt)}</Fact></Facts></section>
            {/* 人数这一组：重读读到后焦点落在这里并读出「人数已更新」，仍失败落到「重试」（和用户详情、M3 同一做法）。 */}
            {drawerCounts && <section className="m1-info-group" aria-label="邀请人数"><h4>邀请人数</h4><div className="m1-counts-scope" data-counts-scope="" tabIndex={-1} aria-label="邀请人数"><CountsFacts view={drawerCounts} /><span role="status" className="rd-sr-only">{drawerCountsFocus.status}</span></div></section>}
          </div>
        </Fold>
        {paymentSecurityPort && <PaymentSecurityBlock key={`${sessionKey}|${paymentSecurityPort.key}`} port={paymentSecurityPort} userLabel={customerName(detail)} canRelease={Boolean(session?.authorities.includes("user_c5_payment_password_release"))} writeBlockedReason={isRobotDetail ? ROBOT_WRITE_BLOCKED : invitationWriteBlock} onWriteBusy={setPaymentWriteBusy} retryMissingRelease onState={onPayState} onOpenDetail={setPaySub} group />}
        {giftCustomerId && gifts && <M3GiftCodes key={giftStamp} {...gifts} inset={false} />}
        {maintenanceBlocked && <Notice tone="warn">{maintenanceBlocked}</Notice>}
        {detail.accountState === "UNKNOWN" && <Notice tone="warn">账户活动数据不完整，无法判断沉睡或活跃。</Notice>}
        {reach(`/service/customers/${detail.customerId}`, ["service_m1_read", "service_m3_read"]) && <button type="button" className="rd-link m1-profile-link" onClick={() => {
          teamList.remember(team);
          const { pathname, search } = window.location;
          const query = new URLSearchParams({ source: "M1", returnTo: pathname + search });
          router.push(`/service/customers/${detail.customerId}?${query}`);
        }}>查看完整客户档案</button>}
        <Fold title="维护记录" summary={history ? `周期 ${history.totalCycles} · 主动联系 ${history.totalExecutions}` : historyError ? "加载失败" : "尚未加载"} onOpenChange={open => { if (open && !history && !historyLoading) void loadHistory(); }}>
          <Button size="sm" disabled={historyLoading} loading={historyLoading} onClick={() => void loadHistory()}>查看维护记录</Button>{historyError && <Notice tone="danger">{historyError}</Notice>}
          {history && <><Timeline entries={[...history.cycles, ...history.executions].map(item => ({ id: `${item.kind}:${item.id}`, action: historyLabel(item.kind, HISTORY_KINDS), actor: item.agentAdminId ? `客服账号 ${item.agentAdminId}` : "操作者未提供", actorIdentity: item.agentIdentity, at: item.occurredAt, detail: item.state ? historyLabel(item.state, HISTORY_STATES) : undefined }))} />{(history.cycles.length > 0 || history.executions.length > 0) && <div className="m1-history-pager">{!historyError && <span className="rd-pager-size"><Select aria-label="维护记录每页条数" value={String(historyPageSize)} disabled={historyLoading} onChange={value => void loadHistory(1, Number(value))} options={PAGE_SIZES.map(size => ({ value: String(size), label: `${size} 条/页` }))} /></span>}{(history.cycles.length < history.totalCycles || history.executions.length < history.totalExecutions) && <Button size="sm" disabled={historyLoading} onClick={() => void loadHistory(history.pageNum + 1, history.pageSize)}>加载更多维护记录</Button>}</div>}</>}
        </Fold>
        <Fold title="技术信息" summary="客户、绑定与维护版本"><Facts><Fact k="系统编号">{detail.customerId}</Fact><Fact k="绑定编号">{detail.assignmentId || "—"}</Fact><Fact k="维护版本">{detail.maintenanceVersion}</Fact></Facts></Fold>
      </>}
      </div>
      {fundsFor === detailId && <div {...drawerTabs.panel("funds")} className="m1-view-pane" hidden={drawerView !== "funds"}><M1CustomerFunds key={detailId} customerId={detailId} absent={fundsHidden} onDenied={error => isSupportFundDenial(error) && invalidateCustomerOnDenied(detailId, error)} /></div>}
      </div>
    </Drawer>}
    {maintenanceAction && detail && <Modal title={maintenanceAction === "stop" ? "不再维护" : "恢复维护"} icon={ShieldCheck} sub={<StatusTag tone="progress" filled>立即生效</StatusTag>} busy={saving} onClose={() => setMaintenanceAction(null)} footer={<>{!maintenancePending && !maintenanceNeedsRefresh && !detailLoading && canMaintain && reasonOk && !saving && invitationWriteBlock && <p className="rd-toolbar-note">{invitationWriteBlock}</p>}<Button disabled={saving} onClick={() => setMaintenanceAction(null)}>取消</Button><Button variant="primary" disabled={saving} disabledReason={maintenancePending ? maintenanceLocked : maintenanceNeedsRefresh ? "请先刷新客户资料" : detailLoading ? "正在刷新客户资料" : !canMaintain ? "当前客户不再属于本人" : !reasonOk ? reasonRule.error || (reasonRule.ready ? reasonRule.hint(reason) : reasonLoading) : saving ? undefined : invitationWriteBlock} onClick={() => void saveMaintenance()}>{saving ? "提交中…" : maintenanceAction === "stop" ? "确认不再维护" : "确认恢复维护"}</Button></>}>
      <div className="m1-command-form">
      <p>{maintenanceAction === "stop" ? "仅停止主动跟进，客户归属、私聊与求助保持可用。" : "旧周期不恢复，不自动产生执行或成功。"}</p>
      <Facts><Fact k="客户">{customerName(detail)} · <span data-mono>{m1CustomerCode(detail.customerId)}</span></Fact><Fact k="当前专属客服"><AdminIdentityInline identity={detail.agentIdentity} fallback={detail.agentName || "本人"} /></Fact><Fact k="维护状态"><Change from={detail.maintenanceEnabled ? "主动维护" : "暂停主动维护"} to={maintenanceAction === "stop" ? "暂停主动维护" : "主动维护"} /></Fact></Facts>
      <Field label="操作理由" required hint={reasonRule.ready ? `至少 ${reasonRule.min} 字` : undefined} help={reasonError || reasonRule.ready ? undefined : reasonLoading} error={reasonError}>{control => <Textarea {...control} value={reason} disabled={saving || Boolean(maintenancePending)} count={reasonRule.ready ? `${visibleReasonLength(reason)}/${reasonRule.max}` : undefined} onBlur={() => setReasonLeft(true)} onChange={e => setReason(e.target.value)} />}</Field>
      {saveError && <Notice tone="danger">{saveError}</Notice>}{maintenanceNeedsRefresh && <Button disabled={saving || detailLoading} disabledReason={saving || detailLoading ? undefined : invitationWriteBlock} onClick={() => void reloadMaintenanceDetail()}>刷新客户资料</Button>}{maintenanceNeedsRefresh && !saving && !detailLoading && invitationWriteBlock && <p className="rd-toolbar-note">{invitationWriteBlock}</p>}{maintenanceBlocked && <Notice tone="warn">{maintenanceBlocked}</Notice>}
      </div>
    </Modal>}
  </section>;
}

/** M-41: 客服资格 entry for the 客服与分组 tab; opens the A1 seat-role dialog for supervisors and the super admin. */
export function SupportSeatRolesButton({ permission, ctx }: { permission: Permission; ctx: MCtx }) {
  const adminId = useAdminAuth((state) => state.session?.adminId);
  const currentRole = useAdminAuth((state) => state.session?.role ?? state.role);
  const operatorName = useAdminAuth((state) => state.operator || state.session?.operator || state.session?.username || "");
  const canManageSupportSeats = useAdminAuth((state) => state.session?.role === "super" || state.session?.role === "superadmin" || Boolean(state.session?.authorities.includes("service_m1_write"))) && permission !== "agent";
  const supportAgentsAvailable = ctx.pget("I.support.agentsAvailable") === "1";
  const supportAgentsPending = ctx.contentLoading || ctx.liveSourceRefreshing.roster || !supportAgentsAvailable && ctx.pget("I.support.agentsError") === "none";
  const seatAssignmentAgents = useMemo(() => {
    try {
      const agents = JSON.parse(ctx.pget("I.support.agents") ?? "[]") as MSupportAgent[];
      return Array.isArray(agents) ? agents.filter((agent) => agent.adminId > 0 && agent.assignmentEligible === true) : [];
    } catch { return []; }
  }, [ctx.params, ctx.pget]);
  const [showSeatRoles, setShowSeatRoles] = useState(false);
  useM1Resume(() => setShowSeatRoles(false));
  if (permission === "agent") return null;
  return <>
    <Button
      type="button"
      data-proof="m1-seat-role-entry"
      disabled={!canManageSupportSeats || supportAgentsPending || !supportAgentsAvailable}
      title={!canManageSupportSeats ? "只有总管理员或客服主管可以分配坐席" : supportAgentsPending ? "坐席数据正在同步，请稍候" : !supportAgentsAvailable ? "坐席数据暂不可用，请刷新后重试" : "去「运营账号与权限」设置接待资格和主管资格"}
      onClick={() => { if (canManageSupportSeats && !supportAgentsPending && supportAgentsAvailable) setShowSeatRoles(true); }}
    >客服资格</Button>
    {showSeatRoles && canManageSupportSeats && <SupportSeatRoleModal
      ctx={ctx}
      operatorName={operatorName}
      currentRole={String(currentRole)}
      currentAdminId={adminId ?? 0}
      agents={supportAgentsAvailable ? seatAssignmentAgents : []}
      canManage={canManageSupportSeats && supportAgentsAvailable}
      onClose={() => setShowSeatRoles(false)}
    />}
  </>;
}

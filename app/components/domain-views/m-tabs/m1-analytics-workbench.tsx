"use client";
import { GIFT_CODE_TRIAL_NAME, GIFT_CODE_TRIAL } from "@/lib/admin/device-source";
import { permName } from "@/lib/admin/rbac-labels";
import { m1CustomerCode } from "./m1-customer-code";
import { ADMIN_ERROR_MESSAGES, displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { operatorNicknameText } from "@/lib/admin/brand-copy";

import { nexGridBrandText } from "@/lib/admin/brand-copy";

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowLeft, ArrowDown, ArrowUp, BarChart3, Calendar, Check, ChevronDown, ChevronRight, Coins, Lock, MessageSquare, Moon, RefreshCw, TriangleAlert, Users } from "lucide-react";
import * as Popover from "@radix-ui/react-popover";
import { DomainModuleLoading } from "../domain-module-state";
import { useRouter, useSearchParams } from "next/navigation";
import { supportPerformanceAnalyticsClient as analytics, type SupportAnalyticsMonth, type SupportAnalyticsQuery, type SupportAnalyticsResponse, type SupportAnalyticsView, type SupportAnalyticsDetailView, type SupportAnalyticsCustomer } from "@/lib/admin/support-analytics-client";
import { PERFORMANCE_EXPORT_DETAIL, PERFORMANCE_EXPORT_SUMMARY, sameCoveredPerformance, samePerformanceWindow } from "@/lib/admin/support-performance-contract";
import { customerDeviceValues, isSupportScopeDenial, isSupportSessionExpired, SupportClientError, supportClient, supportCustomerNotFound, SUPPORT_SESSION_ROLE_LABEL, type SupportSessionHold, type SupportTeamOrder } from "@/lib/admin/m-support-client";
import { businessDay, businessListTime, formatBusinessTimeCompact, parseBusinessTime } from "@/lib/admin/business-time";
import { todoListHref, todoSessionsHref } from "@/lib/admin/support-todo-route";
import { useCustomerDeviceRead } from "@/lib/admin/use-customer-device-read";
import { useCanSeeHome } from "@/app/components/shell/console-menu";
import { fixedOrderFor, fixedOrders } from "@/lib/admin/support-opportunities";
import { bindingSourceLabels, isBindingSource, type BindingSource } from "@/lib/admin/support-binding-sources";
import { consumeSupportHomeM1Entry, isSupportHomeM1Entry, readM1BindingSource, supportHomeHref, supportHomeReturnHref } from "@/lib/nav/support-home";
import { ServicePendingCount } from "@/app/components/shell/use-service-badges";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { businessZone } from "@/lib/admin/business-time";
import { AdminIdentityInline, adminIdentityFullText, ListTime, Button, BlockState, Cell, ColumnPicker, Drawer, Explain, Fact, Facts, FilterBar, FilterField, Fold, Input, ListBand, Modal, Notice, PageHeader, PageTabs, Panel, Select, Segments, StatusTag, Table, TableLoading, TableMessage, Th, Tr, Td, useTabIds, type ListBandItem, type TableColumn, type TableColumns } from "@/app/components/rd";
import { canAccessResolvedPath, resolveVisibleDomains } from "@/lib/nav/console-nav";
import { HDSelect, type HDOption } from "./hd-ui";
import { M1PersonalWorkbench, SupportSeatRolesButton, maintenanceCommands } from "./m1-personal-workbench";
import { activityColumns, deviceCell, deviceColumns, M1_ACTIVITY_B352_ENABLED, readCustomerActivityB352, useM1CustomerColumns, visibleDeviceColumns } from "./m1-customer-columns";
import { teamGrowthColumns } from "@/app/components/invitation/team-columns";
import { M1StatisticDetails, fundAmount, fundLabels, type FundMetric, type StatisticSource } from "./m1-statistic-details";
import { M1LiveService } from "./m1-live-service";
import { m1MayKeep, m1Stale, useM1Resume } from "./m1-refresh";
import { M1TodoTab, type TodoHoldError, type TodoSessionTarget } from "./m1-todo-tab";
import { TodoHoldNotice, TodoNoGroups, type TodoAccess, type TodoOptions } from "./m1-todo-list";
import { CustomerTransferDialog, TransferPendingNotes, transferCommands } from "./m1-customer-transfer";
import { groupPendingCommands, isInvitePending, supportGroupClient } from "@/lib/admin/support-group-client";
import { selfAvatarCommands, avatarDrafts } from "@/lib/admin/account-avatar-pending";
import { pendingPaymentReleases } from "@/lib/admin/payment-password-client";
import { poolCommands, routeCommands } from "./m1-supervisor-pool";
import { randomAssignmentCommands } from "./support-random-assignment";
import { SupportBulkComposer, hasBulkPending } from "./support-bulk-composer";
import { SelfAvatarEditor } from "./self-avatar-editor";
import { SupportAvatar, useSupportAvatar } from "./support-avatar";
import { compactSupportBoardValue } from "./support-leaderboard";
import { analyticsDelayMinutes } from "@/lib/admin/support-freshness";
import { AnalyticsFreshness, analyticsUpdateNote } from "./analytics-freshness";
import type { MCtx } from "./types";
import "./m1-analytics-workbench.css";
import { amountDisplay, fmtNum } from "@/lib/format";
import { PERF_UNAVAILABLE_VALUE, perfNote, perfText, type AnalyticsPerf, type PerfValue } from "./perf-view";
import { analyticsPerf, boardTotals, eventsPerf } from "./perf-wiring";
import { NO_EXPORT_GROUP_REASON, UPGRADING_EXPORT_REASON, usePerformanceExportPorts, type ExportOptionsRead } from "./perf-export-ports";
import { AnalyticsReadDenied, PerfEventsDrawer } from "./m1-performance";
import { MergedPeriodPerfPanel } from "./period-perf-merged";
import { PerfExportDialog } from "./perf-export";
import { PerfExportRecords } from "./perf-export-records";
import { InviterCell } from "@/app/components/invitation/invitation-view";
import { InvitationCountsCell, countsCellFromSupportView, invitationCountsHeaderExplain, invitationCountsView } from "@/app/components/invitation/invitation-counts-cell";
import { InviteesDrawer } from "@/app/components/invitation/invitees-drawer";
import { recentMembersView } from "@/app/components/invitation/use-team-members";
import {
  GROWTH_FAILED_REASON, TEAM_GROWTH_UNSUPPORTED_TABLE_NOTE,
  TeamAmountListCell, TeamDash, TeamFirstSevenListCell, TeamListCell, TeamNoStatsCell, TeamPaidGroupListCell,
  TeamRecentAmountListCell, TeamRecentDirectPaidListCell, TeamSelfPaymentListCell,
  TeamSortMark, TeamTh, TeamWindowSwitch, TEAM_SORT_LABELS, teamWindowLabel,
} from "@/app/components/invitation/team-cells";
import { inviterView, supportCountsView } from "@/app/components/invitation/wiring";
import { formatUniformAmount } from "@/app/components/domain-views/c-tabs/c1-user-cells";
import { canReadSupportTeam } from "@/lib/admin/invitees-client";
import { teamFreshness } from "@/lib/admin/team-display";
import { readTeamWindow } from "@/lib/admin/team-filter-url";
import { teamTriggerElement } from "../c-tabs/c1-team-return";
import { readSupportFirstPage, teamReadFailure } from "@/lib/admin/team-members-client";
import { capabilityStatus, useCapabilities } from "@/lib/admin/support-home-capabilities";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { DEFAULT_TEAM_WINDOW, TEAM_GROWTH_SORTS, teamInvitationCounts, type TeamContext, type TeamRelation, type TeamSort, type TeamWindow } from "@/lib/admin/team-statistics";
import { effectiveTeamOrder, readTeamOrder, teamForbidden, useM1Team, useMissingCustomerNotice, type M1Invitees, type TeamFailure } from "./m1-team";
import { claimDrawerSource, forgetDrawerSource } from "@/lib/nav/team-drawer-trip";


const M1SupervisorPool = dynamic(() => import("./m1-supervisor-pool").then(m => m.M1SupervisorPool), { loading: DomainModuleLoading });
const M1GroupManagement = dynamic(() => import("./m1-group-management").then(m => m.M1GroupManagement), { loading: DomainModuleLoading });
const M3CustomerProfile = dynamic(() => import("./m3-customer-profile").then(m => m.M3CustomerProfile), { loading: DomainModuleLoading });

type Permission = "agent" | "supervisor" | "superadmin";
/** 本人工作台已移至今日概览；兼任保留管理版的本人区。 */
type M1Tab = "my-customers" | "my-data" | "data" | "todo" | "customers" | "pool" | "team" | "mine" | "exports";
type Section = "personal" | "stats" | "todo" | "pool" | "team" | "mine" | "exports";
const TAB_LABEL: Record<M1Tab, string> = { "my-customers": "我的客户", "my-data": "我的数据", data: "数据", todo: "待跟进", customers: "客户", pool: "待分配", team: "客服与分组", mine: "我的客户", exports: "导出记录" };
// 「导出记录」只在服务端允许读取至少一个导出视图时出现。
function roleTabs(personal: boolean, canMine: boolean, withExports = false): M1Tab[] {
  const tabs: M1Tab[] = personal ? ["my-customers", "my-data"] : ["data", "todo", "pool", "customers", "team", ...(canMine ? ["mine" as const] : [])];
  return withExports ? [...tabs, "exports"] : tabs;
}
function entryTab(personal: boolean, canMine: boolean, wanted: string | null): M1Tab {
  const tabs = roleTabs(personal, canMine);
  return tabs.find(tab => tab === wanted) ?? tabs[0];
}
type Count = SupportAnalyticsResponse["scopeSummary"]["current"]["firstConfirmed"];
type Money = SupportAnalyticsCustomer["lifetime"][number]["deposits"];
type Basis = NonNullable<SupportAnalyticsQuery["basis"]>;
type Currency = NonNullable<SupportAnalyticsQuery["currency"]>;
const ANALYTICS_SIZES = [20, 50, 100];
const ANALYTICS_VIEW_LABEL: Record<SupportAnalyticsView, string> = {
  OVERVIEW: "总览",
  AGENTS: "客服统计",
  FINANCE: "授权客户资金事件",
  DEVICES: "当前托管设备",
  CUSTOMERS: "客户统计",
  ACTIVITY: "活跃统计",
};
export type AnalyticsQueryState = Omit<SupportAnalyticsQuery, "signal" | "pageNum"> & SupportTeamOrder & { bindingSource?: BindingSource; month: string; pageNum: number };
const DATASETS: Array<{ value: SupportAnalyticsView; label: string }> = [{ value: "OVERVIEW", label: "总览" }, { value: "AGENTS", label: "客服" }, { value: "CUSTOMERS", label: "客户" }, { value: "FINANCE", label: "资金" }, { value: "DEVICES", label: "设备" }, { value: "ACTIVITY", label: "活跃" }];
const BASIS_OPTIONS: Array<{ value: Basis; label: string }> = [{ value: "PERIOD_EVENT", label: "按发生时归属" }, { value: "CURRENT_CUSTOMER_HISTORY", label: "按现在的客户" }, { value: "CURRENT_ASSET", label: "按当前设备" }];
const FIRST_OPTIONS: Array<{ value: NonNullable<SupportAnalyticsQuery["firstState"]>; label: string }> = [{ value: "ALL", label: "全部首充状态" }, { value: "CONFIRMED", label: "有" }, { value: "NONE", label: "无" }, { value: "UNKNOWN", label: "历史未同步" }];
const FILTER_OPTIONS: Array<{ value: NonNullable<SupportAnalyticsQuery["filter"]>; label: string }> = [{ value: "ALL", label: "全部服务状态" }, { value: "WINDOW_ACTIVE", label: "当前统计期活跃" }, { value: "WAITING_REPLY", label: "待回复" }, { value: "DUE", label: "待维护" }, { value: "FIRST_CONTACT", label: "首次待联系" }, { value: "DORMANT", label: "沉睡" }, { value: "UNKNOWN", label: "未知" }, { value: "STOPPED", label: "暂停维护" }];
const PERSONAL_FILTER_OPTIONS = [...FILTER_OPTIONS, { value: "ACTIVE" as const, label: "当前活跃" }, { value: "TODO" as const, label: "全部待办" }];
const SORT_OPTIONS: Record<SupportAnalyticsView, Array<{ value: NonNullable<SupportAnalyticsQuery["sortKey"]>; label: string }>> = {
  OVERVIEW: [{ value: "LAST_ACTIVE_AT", label: "最近活动" }],
  AGENTS: [{ value: "BOUND_CUSTOMER_COUNT", label: "当前客户" }, { value: "ACTIVE_CUSTOMER_COUNT", label: "当前统计期活跃" }, { value: "FIRST_CONFIRMED_CUSTOMER_COUNT", label: "已首充客户" }, { value: "DEVICE_COUNT", label: "当前设备" }, { value: "PERSONAL_DEPOSIT", label: "客户累计充值" }],
  CUSTOMERS: [{ value: "LAST_ACTIVE_AT", label: "最近活动" }, { value: "REGISTERED_AT", label: "注册时间" }, { value: "DIRECT_INVITATION_COUNT", label: "直接邀请" }, { value: "TEAM_CUSTOMER_COUNT", label: "全部团队成员" }, { value: "PERSONAL_DEPOSIT", label: "本人累计充值" }, { value: "NET_CONTRIBUTION", label: "净贡献额" }, { value: "TEAM_DEPOSIT", label: "邀请累计充值" }],
  FINANCE: [{ value: "SUCCEEDED_AT", label: "成功时间" }, { value: "AMOUNT", label: "金额" }],
  DEVICES: [{ value: "HASHRATE", label: "算力" }, { value: "LAST_ACTIVE_AT", label: "客户最近活动" }, { value: "DEVICE_COUNT", label: "客户设备数" }],
  ACTIVITY: [{ value: "LAST_ACTIVE_AT", label: "最近活动" }, { value: "REGISTERED_AT", label: "注册时间" }],
};
function analyticsSortOptions(queryState: AnalyticsQueryState) {
  return queryState.view === "OVERVIEW" ? [] : SORT_OPTIONS[queryState.view].filter(x => x.value !== "NET_CONTRIBUTION" && (queryState.basis !== "CURRENT_ASSET" || !["PERSONAL_DEPOSIT", "TEAM_DEPOSIT", "FIRST_CONFIRMED_CUSTOMER_COUNT"].includes(x.value)));
}
function allowsPerformanceSort(queryState: AnalyticsQueryState, scope: SupportAnalyticsResponse) {
  return scope.generation === "READY" && queryState.view === "CUSTOMERS" && queryState.basis === "CURRENT_CUSTOMER_HISTORY" && queryState.currency === "USDT" && scope.scopeSummary.mode !== "PERSONAL";
}
function analyticsFields(state: AnalyticsQueryState) {
  const { view, basis, currency, month, groupId, agentId, category, firstState, filter, sortKey, direction, teamSort, teamDirection } = state;
  return { dataset: view, mode: state.mode, basis, currency, month, groupId, agentId, category, firstState, filter, sortKey, direction, teamSort, teamDirection,
    bindingSource: view === "CUSTOMERS" ? state.bindingSource : undefined,
    opportunity: view === "CUSTOMERS" && state.opportunity ? fixedOrders[state.opportunity].key : undefined,
    teamWindow: view === "CUSTOMERS" ? state.teamWindow : undefined };
}
export function analyticsBusinessMonth(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: businessZone().zoneId, year: "numeric", month: "2-digit" }).formatToParts(now);
  return `${parts.find(p => p.type === "year")?.value}-${parts.find(p => p.type === "month")?.value}`;
}
// Month windows come from the server's business calendar, so a month settled before a time-zone change
// keeps the zone it was settled in (BUG-005).
export function analyticsMonthWindow(month: string, calendar: readonly SupportAnalyticsMonth[]): { from: string; to: string } {
  const row = calendar.find(entry => entry.month === month);
  if (!row) throw new Error("统计月份无效，请重新选择。");
  return { from: row.from, to: row.to };
}
export function analyticsMonths(calendar: readonly SupportAnalyticsMonth[]): HDOption[] {
  return calendar.map(({ month }) => ({ value: month, label: month.replace("-", "年") + "月" }));
}
export function initialAnalyticsQuery(mode: SupportAnalyticsResponse["scopeSummary"]["mode"], month = analyticsBusinessMonth()): AnalyticsQueryState {
  return { view: mode === "MANAGED" ? "AGENTS" : mode === "ALL" ? "OVERVIEW" : "CUSTOMERS", basis: "CURRENT_CUSTOMER_HISTORY", currency: "USDT", category: "ALL", firstState: "ALL", filter: "ALL", month, pageNum: 1 };
}
class AnalyticsEntryError extends Error {}
export function analyticsEntryAgent(search: string): string | undefined {
  const params = new URLSearchParams(search);
  if (params.get("view") === "todo") return undefined;
  const values = params.getAll("agentId");
  if (!values.length) return undefined;
  const value = values[0];
  // Match the private client's canonical positive decimal and request-safe bound;
  // keep the original string rather than coercing an account ID through Number.
  if (values.length !== 1 || !/^[1-9]\d*$/.test(value) || value.length > 16 || BigInt(value) > BigInt("9007199254740991")) throw new AnalyticsEntryError("客服入口参数无效，请返回业绩榜重新选择客服。");
  return value;
}
export function changeAnalyticsQuery(state: AnalyticsQueryState, changes: Partial<AnalyticsQueryState>): AnalyticsQueryState {
  const next = { ...state, ...changes, pageNum: 1, expectedVersion: undefined };
  if (next.view !== state.view) next.pageSize = ANALYTICS_SIZES[0];
  if (next.view !== "CUSTOMERS" || next.category !== "BOUND") next.bindingSource = undefined;
  if (next.view !== "CUSTOMERS" || next.category !== "BOUND" || Object.hasOwn(changes, "sortKey") || changes.teamSort) next.opportunity = undefined;
  if (changes.groupId !== undefined || Object.hasOwn(changes, "groupId")) next.agentId = undefined;
  if (changes.view !== undefined || changes.basis !== undefined || changes.firstState !== undefined || changes.filter !== undefined || changes.category !== undefined) next.sortKey = undefined;
  if (next.view !== "CUSTOMERS" || Object.hasOwn(changes, "sortKey") || next.teamSort === "DEFAULT" || next.teamSort === "TEAM_COUNT") {
    next.teamSort = undefined;
    next.teamDirection = undefined;
  } else if (next.teamSort) {
    next.sortKey = undefined;
    next.direction = undefined;
    next.teamDirection ??= "ASC";
  } else next.teamDirection = undefined;
  // Finance has no current-asset projection. A dataset click changes that inherited basis,
  // while keeping the selected group/agent/customer conditions.
  if (changes.view === "FINANCE" && changes.basis === undefined && next.basis === "CURRENT_ASSET") next.basis = "CURRENT_CUSTOMER_HISTORY";
  if (next.sortKey === "NET_CONTRIBUTION" && next.basis !== "CURRENT_CUSTOMER_HISTORY" || next.sortKey === "PERFORMANCE_AMOUNT" && (next.basis !== "CURRENT_CUSTOMER_HISTORY" || next.currency !== "USDT" || next.view !== "CUSTOMERS")) next.sortKey = undefined;
  if (next.basis === "CURRENT_ASSET") {
    if (changes.basis || changes.view) next.direction = undefined;
    next.firstState = "ALL";
    if (next.sortKey && ["PERSONAL_DEPOSIT", "TEAM_DEPOSIT", "FIRST_SUCCEEDED_AT", "FIRST_CONFIRMED_CUSTOMER_COUNT"].includes(next.sortKey)) next.sortKey = undefined;
  }
  if (next.view === "CUSTOMERS" && !next.sortKey) next.direction = undefined;
  // Device sorts are independent of pool/maintenance state; the shared API default
  // sort can otherwise be POOL_ENTERED_AT/NEXT_DUE_AT, which DEVICES cannot accept.
  if (next.view === "DEVICES" && next.sortKey === undefined) next.sortKey = "LAST_ACTIVE_AT";
  return next;
}
export function analyticsWireQuery(state: AnalyticsQueryState, calendar: readonly SupportAnalyticsMonth[]): SupportAnalyticsQuery {
  const { month, mode, teamSort, teamDirection, teamWindow, opportunity, bindingSource, ...query } = state;
  return { ...query, mode, visiblePaging: state.view === "OVERVIEW" ? undefined : 1,
    pageSize: state.view === "OVERVIEW" ? 1 : state.pageSize ?? ANALYTICS_SIZES[0], ...(state.basis === "PERIOD_EVENT" ? analyticsMonthWindow(month, calendar) : {}) };
}
export function nextAnalyticsPage(state: AnalyticsQueryState, data: SupportAnalyticsResponse, pageNum: number): AnalyticsQueryState | null {
  if (!Number.isSafeInteger(pageNum) || pageNum < 1 || Math.abs(pageNum - state.pageNum) !== 1 || data.versionState !== "READY" || !data.queryVersion || pageNum > state.pageNum && !data.canContinue) return null;
  return { ...state, pageNum, expectedVersion: data.queryVersion };
}
function activeAnalyticsConditions(state: AnalyticsQueryState, groups: SupportAnalyticsResponse["scopeSummary"]["groups"], defaultBasis: Basis, personal = false) {
  const conditions: Array<{ key: string; label: string; remove: Partial<AnalyticsQueryState> }> = [];
  if (state.bindingSource) conditions.push({ key: "bindingSource", label: `绑定来源：${bindingSourceLabels[state.bindingSource]}`, remove: { bindingSource: undefined } });
  if (state.opportunity) conditions.push({ key: "opportunity", label: fixedOrders[state.opportunity].label, remove: { opportunity: undefined } });
  // 统计规则在「更多筛选」里时，不是默认的「按现在的客户」就写成条件条，收起时也看得见（ST-15）。总览和客户统计的统计规则露在主区域，不另写。
  if (state.view !== "OVERVIEW" && state.view !== "CUSTOMERS" && state.basis && state.basis !== defaultBasis) conditions.push({ key: "basis", label: `统计规则：${BASIS_OPTIONS.find(option => option.value === state.basis)?.label ?? "未知"}`, remove: { basis: defaultBasis } });
  if (state.groupId !== undefined) conditions.push({ key: "group", label: `负责组：${groups.find(group => group.groupId === String(state.groupId))?.name || "组名未同步"}`, remove: { groupId: undefined } });
  if (state.category && state.category !== "ALL") conditions.push({ key: "category", label: `客户类别：${({ BOUND: "已绑定", PENDING: "待分配", ANOMALY: "归属异常" })[state.category]}`, remove: { category: "ALL" } });
  if (state.firstState && state.firstState !== "ALL") conditions.push({ key: "firstState", label: `首充：${FIRST_OPTIONS.find(option => option.value === state.firstState)?.label || "状态未知"}`, remove: { firstState: "ALL" } });
  if (state.filter && state.filter !== "ALL") conditions.push({ key: "filter", label: `服务：${(personal ? PERSONAL_FILTER_OPTIONS : FILTER_OPTIONS).find(option => option.value === state.filter)?.label || "状态未知"}`, remove: { filter: "ALL" } });
  if (state.agentId !== undefined) conditions.push({ key: "agent", label: `当前客服：账号 ${state.agentId}`, remove: { agentId: undefined } });
  if (state.keyword) conditions.push({ key: "keyword", label: `关键词：${state.keyword}`, remove: { keyword: undefined } });
  if (state.view !== "CUSTOMERS" && state.direction !== undefined) conditions.push({ key: "direction", label: `顺序：${state.direction === "ASC" ? "从低到高 / 从早到晚" : "从高到低 / 从近到远"}`, remove: { direction: undefined } });
  return conditions;
}
function analyticsResponseStatus(error: SupportClientError) {
  return error.status >= 200 && error.status < 300 ? error.apiCode : error.status;
}
export function analyticsErrorText(error: unknown): string {
  if (error instanceof AnalyticsEntryError) return error.message;
  const contractError = supportContractReadError(error);
  if (contractError) return contractError;
  if (error instanceof SupportClientError) {
    if (error.backendMessage === "SUPPORT_ANALYTICS_SOURCE_UNAVAILABLE") return ADMIN_ERROR_MESSAGES.SUPPORT_ANALYTICS_SOURCE_UNAVAILABLE;
    if (error.backendMessage && ADMIN_ERROR_MESSAGES[error.backendMessage]) return displayAdminReadError(error);
    const status = analyticsResponseStatus(error);
    if (status === 401) return "登录已失效，请重新登录。";
    if (status === 403) return "当前范围已无查看权限，请重新核对负责范围。";
    if (status === 404) return "统计入口暂不可用，请联系值班人员核对服务。";
    if (status === 409) return "数据或权限有变化，请从第一页重新加载。";
    if (status === 503) return ADMIN_ERROR_MESSAGES.SUPPORT_ANALYTICS_SOURCE_UNAVAILABLE;
  }
  return "统计资料暂时无法确认，请重试。";
}
// TX-26 list time: 2026-11-05 14:30; the zone is stated once in the panel heading.
function dateText(value: string | null): string {
  return value === null ? "未知" : formatBusinessTimeCompact(value, "未知");
}
function Numeric({ value, observed, label, kind = "count", onClick, unavailable = false, places, cat }: { value: string | null; observed?: string | null; label: string; kind?: "count" | "amount" | "hashrate"; onClick?: () => void; unavailable?: boolean; places?: number; cat?: "hold" | "flow" }) {
  const content = value === null ? "—" : kind === "amount" ? fullAmount(value, places) : kind === "hashrate" ? hashrateText(value, places) : value.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const explanation = unavailable ? "资料暂不可用" : content === "—" ? observed == null ? "资料未同步" : `已数到 ${observed}，完整数还在统计` : `已核实 ${value}${observed != null && observed !== value ? `，已数到 ${observed}` : ""}`;
  const quiet = (content === "—" ? " sa-quiet sa-dash" : /^0(\.0+)?$/.test(content) ? " sa-quiet" : "") + (cat ? catClass(cat, content) : "");
  return <span className="sa-number-wrap">{onClick ? <button type="button" className={`rd-link sa-number sa-link${quiet}`} title={explanation} aria-label={`${label}：${explanation}；查看明细`} onClick={onClick}>{content}</button> : <span className={`sa-number${quiet}`} tabIndex={0} title={explanation} aria-label={`${label}：${explanation}`}>{content}</span>}</span>;
}
function coveredCount(count: Count, coverage: Count["status"][] = []) {
  const statuses = [count.status, ...coverage];
  return { confirmed: statuses.every(status => status === "AVAILABLE") ? count.confirmed : null, observed: count.observed,
    unavailable: statuses.some(status => status === "FAILED" || status === "UNAVAILABLE") };
}
function CountValue({ count, coverage, label, onClick }: { count: Count; coverage?: Count["status"][]; label: string; onClick?: () => void }) {
  const { confirmed, observed, unavailable } = coveredCount(count, coverage);
  return <Numeric value={confirmed === null ? null : String(confirmed)} observed={observed === null ? null : String(observed)} label={label} onClick={onClick} unavailable={unavailable} />;
}
/** 这里的钱都是往来的钱（充值、购机、首充），列表类别色青（VS-17）；plain：抽屉里的事实按内容色（VS-14）。 */
function MoneyValue({ money, label, onClick, places, plain = false }: { money?: Money; label: string; onClick?: () => void; places?: number; plain?: boolean }) { return <Numeric value={money?.confirmed ?? null} observed={money?.observed ?? null} label={label} kind="amount" onClick={onClick} places={places} cat={plain ? undefined : "flow"} />; }
/** 钱按信息类别上色（VS-17）：持有的钱金、往来的钱青，0 加淡一档；「—」不上色。 */
function catClass(cat: "hold" | "flow", text: string): string {
  return text === "—" ? "" : ` rd-cat-${cat}${/^-?0(\.0+)?$/.test(text) ? " rd-cat-zero" : ""}`;
}

// Customer table (design ①): full amounts, a real value drills down, a real 0 stays plain, unknown is a muted "-".
// Trailing zeros the backend pads are dropped; values shown side by side (one column, one card group) share
// the most decimals any of them really needs, at least two.
function fullAmount(value: string, _places?: number): string {
  // 金额按全站写法（amountDisplay）：千分位、去掉末尾 0、整数不写小数点，同列不补零对齐（PRD §5A）。
  return /^-?\d+(?:\.\d+)?$/.test(value) ? amountDisplay(value) : "—";
}
/** 算力不是金额，写法不变：同列补到 places 位（至少两位）。 */
function hashrateText(value: string, places = 2): string {
  const parts = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!parts) return "—";
  const fraction = (parts[3] ?? "").replace(/0+$/, "").padEnd(Math.max(2, places), "0");
  return `${parts[1]}${parts[2].replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${fraction}`;
}
function amountPlaces(values: ReadonlyArray<string | null | undefined>): number {
  return values.reduce<number>((max, value) => Math.max(max, (/^-?\d+(?:\.(\d+))?$/.exec(value ?? "")?.[1] ?? "").replace(/0+$/, "").length), 2);
}
function CustomerValue({ value, observed, status, kind, label, onClick, places }: { value: string | null; observed?: string | null; status: Count["status"]; kind: "count" | "amount"; label: string; onClick: () => void; places?: number }) {
  const missing = value === null || status !== "AVAILABLE";
  const text = missing ? "—" : kind === "amount" ? fullAmount(value, places) : value;
  const note = !missing ? text : status === "FAILED" || status === "UNAVAILABLE" ? "资料暂不可用" : observed == null ? "数据还在同步" : `已数到 ${observed}，完整数还在统计`;
  return <button type="button" className={`rd-link sa-cell-value sa-link${/^0(\.0+)?$/.test(text) ? " zero" : missing ? " unknown sa-dash" : ""}`} title={missing ? note : undefined} aria-label={`${label}：${note}；查看明细`} onClick={onClick}>{text}</button>;
}
function countValue(count: Count): string | null { return count.confirmed === null || count.status !== "AVAILABLE" ? null : String(count.confirmed); }
function fundsCoverage(funds: SupportAnalyticsResponse["funds"]): "COMPLETE" | "PARTIAL" | "UNKNOWN" {
  const states = [funds?.balanceStatus, funds?.withdrawalStatus, funds?.walletReadStatus, funds?.withdrawalReadStatus];
  if (states.every(state => state === "READY")) return "COMPLETE";
  return states.some(state => state === "PARTIAL" || state === "READY") ? "PARTIAL" : "UNKNOWN";
}
const fundsSummary = {
  COMPLETE: "客户与资金 · 已核完",
  PARTIAL: "客户与资金 · 有数据没核完",
  UNKNOWN: "客户与资金 · 暂时无法确认",
};
/** 服务状态和它的颜色（VS-20、VS-22）：待回复橙黄；待维护、首次待联系是专属客服要去做的事，不是系统在跑，用灰色的默认待办态，和「我的客户」表同色（VS-21）；其余灰。 */
function serviceTag(task: SupportAnalyticsCustomer["task"]): [string, "warn" | "neutral"] {
  return task.status === "UNAVAILABLE" ? ["任务资料待加载", "neutral"] : task.waitingReply === true ? ["待回复", "warn"] : task.due === true ? ["待维护", "neutral"] : task.firstContact === true ? ["首次待联系", "neutral"] : task.enabled === false ? ["暂停主动维护", "neutral"] : task.status !== "COMPLETE" ? ["未知", "neutral"] : ["正常跟进", "neutral"];
}
export type CustomerSessionStart = { checkingId: string | null; blocked?: string; start: (row: TodoSessionTarget) => void };
const SESSION_RETURN_KEY = "nexion-m1-customers-return-v1";

// The existing house picker lacks Escape/arrow focus; keep its appearance and supply keyboard behavior here.
export function analyticsOptionIndex(key: string, selected: number, length: number): number {
  if (length === 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return length - 1;
  if (key === "ArrowUp") return selected < 0 ? length - 1 : (selected - 1 + length) % length;
  return selected < 0 ? 0 : (selected + 1) % length;
}
function sortDirectionText(key: string): [string, string] {
  return ["PERFORMANCE_AMOUNT", "PERSONAL_DEPOSIT", "TEAM_DEPOSIT", "TEAM_AMOUNT_USDT", "RECENT_TEAM_AMOUNT_USDT", "AMOUNT", "HASHRATE"].includes(key) ? ["从高到低", "从低到高"]
    : ["LAST_ACTIVE_AT", "REGISTERED_AT", "ASSIGNED_AT", "FIRST_SUCCEEDED_AT", "SUCCEEDED_AT"].includes(key) ? ["从近到远", "从早到晚"] : ["从多到少", "从少到多"];
}
function AnalyticsSelect({ label, value, options, onChange }: { label: string; value: string; options: HDOption[]; onChange: (value: string) => void }) {
  return <FilterField label={label}><Select aria-label={label} value={value} options={options} onChange={onChange} /></FilterField>;
}

type Drill = (changes: Partial<AnalyticsQueryState>) => void;
/** 表里的业绩额格：核完了写数，点开看下钻；没核完写「—」和已核小计；不可用写「—」，原因在悬停和读屏里。fixedDecimals 仅给「客户统计」表统一补齐两位小数，悬停与读屏保留完整精度。 */
function PerfAmount({ value, label, onClick, fixedDecimals }: { value: PerfValue | undefined; label: string; onClick: () => void; fixedDecimals?: number }) {
  const shown = value ?? PERF_UNAVAILABLE_VALUE;
  const completeFmt = shown.state === "complete" && fixedDecimals !== undefined ? formatUniformAmount(shown.value, fixedDecimals) : null;
  const text = completeFmt ? completeFmt.text : perfText(shown);
  const note = completeFmt ? `${completeFmt.full} USDT` : perfNote(shown);
  const partialFmt = shown.state === "partial" && shown.observed !== null && fixedDecimals !== undefined ? formatUniformAmount(shown.observed, fixedDecimals) : null;
  const subtotal = shown.state === "partial" && shown.observed !== null
    ? (partialFmt ? partialFmt.text : perfText({ state: "complete", value: shown.observed }))
    : undefined;
  const isZero = completeFmt ? completeFmt.zero : /^0(\.0+)?$/.test(text);
  return <Cell num main={<button type="button" className={`rd-link sa-number sa-link${text === "—" ? " sa-quiet sa-dash" : isZero ? " sa-quiet" : ""}${catClass("flow", text)}`} title={note} aria-label={`${label}：${note ?? text}；查看明细`} onClick={onClick}>{text}</button>}
    sub={subtotal && <span title={partialFmt ? `已核 ${partialFmt.full} USDT` : undefined}>已核 <span className={catClass("flow", subtotal)}>{subtotal}</span></span>} />;
}
const PERF_SINCE = "自 2026-11-20 起";
type AgentRow = Extract<SupportAnalyticsResponse, { view: "AGENTS" }>["records"][number];
type AgentSubject = { agent: AgentRow; groupName?: string };
type AgentStatisticsRead =
  | { status: "loading" | "refresh-required" | "missing" | "denied" }
  | { status: "error"; detail: string }
  | { status: "ready"; subject: AgentSubject; amount: PerfValue };
const agentReadReason = {
  loading: "正在加载…",
  "refresh-required": "数据已更新，点页头「刷新」从第一页重读。",
  missing: "这位客服的资料暂时取不到",
  denied: "你已没有这个组的查看权限",
};
function AgentStatisticsDrawer({ subject, read, month, currency, drill, onClose, onRetry }: {
  subject?: AgentSubject; read: AgentStatisticsRead; month: string; currency: Currency; drill: Drill; onClose: () => void; onRetry?: () => void;
}) {
  const agent = subject?.agent, unit = nexGridBrandText(currency);
  const agentPeriod: PerfValue = read.status === "ready" ? read.amount : { state: "unavailable", reason: read.status === "error" ? read.detail : agentReadReason[read.status] };
  return <Drawer open title="客服统计详情" sub={agent ? <AdminIdentityInline identity={agent.displayNameIdentity} fallback={agent.displayName || `客服 ${agent.accountId}`} /> : undefined} onClose={onClose} footer={<div className="m1-drawer-actions"><Button type="button" onClick={onClose}>返回统计列表</Button></div>}><Facts>
    {agent ? <>
      <Fact k="当前组">{subject?.groupName || "待分组"}</Fact>
      <Fact k="账号"><StatusTag tone={agent.account.accountState === "ENABLED" ? "ok" : "done"}>{agent.account.accountState === "ENABLED" ? "已启用" : agent.account.accountState === "DISABLED" ? "已停用" : "未知"}</StatusTag></Fact>
      <Fact k="专属客服资格">{agent.account.serviceQualification === "ENABLED" ? "有效" : agent.account.serviceQualification === "DISABLED" ? "暂停" : agent.account.serviceQualification === "REMOVED" ? "已移除" : "未知"}</Fact>
      {agentPeriod && <Fact k="期间业绩额" unit={agentPeriod.state === "complete" ? "USDT" : undefined}>{perfText(agentPeriod)}<span className="m1-fact-reason">{agentPeriod.state === "complete" ? month : perfNote(agentPeriod)}</span></Fact>}
      <Fact k="已首充"><CountValue count={agent.current.firstConfirmed} label="已首充客户" onClick={() => drill({ view: "CUSTOMERS", agentId: agent.accountId, category: "BOUND", firstState: "CONFIRMED" })} /></Fact>
      <Fact k="持有设备"><CountValue count={agent.current.devices.held} label="当前设备" onClick={() => drill({ view: "DEVICES", agentId: agent.accountId, category: "BOUND", basis: "CURRENT_ASSET" })} /></Fact>
      <Fact k="客户累计充值" unit={agent.current.ownLifetime.find(x => x.currency === currency)?.deposits?.confirmed != null ? unit : undefined}><MoneyValue money={agent.current.ownLifetime.find(x => x.currency === currency)?.deposits} label={`客户累计充值 ${unit}`} plain onClick={() => drill({ view: "FINANCE", agentId: agent.accountId, category: "BOUND", basis: "CURRENT_CUSTOMER_HISTORY" })} /></Fact>
      <Fact k="当前余额" unit={unit}><Numeric kind="amount" value={agent.funds.balances?.find(f => f.currency === currency)?.confirmedAmount ?? null} observed={agent.funds.balances?.find(f => f.currency === currency)?.observedAmount} label={`当前余额 ${unit}`} onClick={() => drill({ view: "CUSTOMERS", agentId: agent.accountId, category: "BOUND" })} /></Fact>
    </> : null}
    </Facts>
    {/* 读取的终态各有样子，不停在「正在加载」；没有身份时不露个人资料。 */}
    {!agent && read.status === "error" && <BlockState state="error" title="客服统计加载失败" detail={read.detail} onRetry={onRetry} />}
    {!agent && read.status === "refresh-required" && <BlockState state="empty" title="数据已更新" detail="点页头「刷新」从第一页重读。" />}
    {!agent && read.status === "missing" && <BlockState state="empty" title="这位客服的资料暂时取不到" detail="返回统计列表，或点页头「刷新」再看。" />}
    {!agent && read.status === "denied" && <BlockState state="denied" title="你已没有这个组的查看权限" />}
    {!agent && read.status === "loading" && <BlockState state="loading" title="正在加载…" />}
  </Drawer>;
}
function agentScopeDenied(cause: unknown) {
  if (!(cause instanceof SupportClientError)) return false;
  const status = analyticsResponseStatus(cause);
  return status === 403 || status === 404 && cause.backendMessage === "SUPPORT_GROUP_NOT_FOUND";
}
export function AnalyticsTable({ data, currency, drill, openProfile, invitationProjection, openInvitees, selectedInviteesId, session, perf, query, onSourceRefreshed, onSourceDenied, onAgentMissing, canClearFilters, onClearFilters }: { data: SupportAnalyticsResponse; currency: Currency; drill: Drill; openProfile: (customerId: string) => void; invitationProjection?: boolean; openInvitees?: (target: M1Invitees, trigger?: HTMLButtonElement) => void; selectedInviteesId?: string; session?: CustomerSessionStart; perf: AnalyticsPerf; query: AnalyticsQueryState; onSourceRefreshed: (data: SupportAnalyticsResponse) => void; onSourceDenied: () => void; onAgentMissing: (accountId: string) => void; canClearFilters?: boolean; onClearFilters?: () => void }) {
  const { month, groupId } = query;
  const [selection, setSelection] = useState<{ subject: AgentSubject; origin: SupportAnalyticsResponse } | null>(null);
  const [read, setRead] = useState<AgentStatisticsRead>({ status: "loading" });
  const agentId = selection?.subject.agent.accountId;
  const requiresPeriod = selection?.origin.generation === "READY" && selection.origin.basis === "CURRENT_CUSTOMER_HISTORY" && !!selection.origin.performance?.window;
  function selectAgent(agent: AgentRow) {
    const subject = { agent, groupName: data.scopeSummary.groups.find(group => group.groupId === agent.account.groupId)?.name ?? undefined };
    setSelection({ subject, origin: data });
    const direct = agent.periodPerformance;
    setRead(data.generation === "READY" && data.basis === "CURRENT_CUSTOMER_HISTORY" && data.performance?.window ? { status: "loading" }
      : { status: "ready", subject, amount: direct?.window.month === month ? boardTotals(direct).amount
        : data.generation === "UPGRADING" ? { state: "unavailable", reason: "数据正在升级" } : PERF_UNAVAILABLE_VALUE });
  }
  useEffect(() => {
    const origin = selection?.origin, originWindow = origin?.performance?.window;
    if (!agentId || !origin || !originWindow || !requiresPeriod) return;
    const controller = new AbortController();
    const signal = controller.signal;
    type Result = { read: AgentStatisticsRead; source?: SupportAnalyticsResponse; targetRemoved?: boolean };
    const readTarget = async (): Promise<Result> => {
      const calendar = await analytics.months(signal);
      const selected = calendar.months.find(entry => entry.month === month);
      if (calendar.generation !== "READY" || !selected) return { read: { status: "missing" } };
      const periodQuery = { view: "AGENTS" as const, visiblePaging: 1 as const, basis: "PERIOD_EVENT" as const, from: selected.from, to: selected.to,
        agentId, groupId, currency: "USDT" as const, pageNum: 1, pageSize: 100, signal };
      const resolvePeriod = (response: SupportAnalyticsResponse) => {
        if (response.scopeSummary.mode !== origin.scopeSummary.mode) return { status: "denied" as const };
        const window = response.performance?.window;
        if (response.view !== "AGENTS" || window?.month !== month) return { status: "missing" as const };
        const agent = response.records.find(row => row.accountId === agentId);
        if (!agent?.periodPerformance || !samePerformanceWindow(agent.periodPerformance.window, window)) return { status: "missing" as const };
        const groupName = response.scopeSummary.groups.find(group => group.groupId === agent.account.groupId)?.name ?? undefined;
        return { status: "ready" as const, subject: { agent, groupName }, amount: boardTotals(agent.periodPerformance).amount, window };
      };
      const sameGeneration = (left: typeof originWindow, right: typeof originWindow) =>
        left.sourceVersion === right.sourceVersion && left.asOf === right.asOf;
      const period = resolvePeriod(await analytics.query(periodQuery, "READY"));
      if (period.status !== "ready" || sameGeneration(period.window, originWindow)) return { read: period };
      const sourceQuery = analyticsWireQuery({ ...query, pageNum: 1, expectedVersion: undefined }, []);
      const sourceStatus = (source: SupportAnalyticsResponse): "denied" | "refresh-required" | "missing" | undefined => {
        if (source.scopeSummary.mode !== origin.scopeSummary.mode) return "denied";
        if (source.versionState !== "READY" || !source.queryVersion) return "refresh-required";
        if (source.view !== "AGENTS" || !source.performance?.window) return "missing";
      };
      let source = await analytics.query({ ...sourceQuery, signal }, "READY");
      let status = sourceStatus(source);
      if (status) return { read: { status } };
      if (query.pageNum > 1) {
        source = await analytics.query({ ...sourceQuery, pageNum: query.pageNum, expectedVersion: source.queryVersion!, signal }, "READY");
        status = sourceStatus(source);
        if (status) return { read: { status } };
      }
      const refreshedPeriod = await analytics.query(periodQuery, "READY");
      const fresh = resolvePeriod(refreshedPeriod);
      if (fresh.status !== "ready") return { read: fresh };
      if (refreshedPeriod.versionState !== "READY" || !refreshedPeriod.queryVersion) return { read: { status: "refresh-required" } };
      if (!sameGeneration(fresh.window, source.performance!.window)) return { read: { status: "refresh-required" } };
      return { read: fresh, source };
    };
    void readTarget().catch((cause): Result | undefined => {
      if (isSupportSessionExpired(cause)) return;
      if (agentScopeDenied(cause)) return { read: { status: "denied" } };
      if (cause instanceof SupportClientError) {
        const status = analyticsResponseStatus(cause);
        if (status === 404 && cause.backendMessage === "SUPPORT_AGENT_NOT_FOUND") return { read: { status: "missing" }, targetRemoved: true };
        if (status === 409) return { read: { status: "refresh-required" } };
      }
      return { read: { status: "error", detail: analyticsErrorText(cause) } };
    }).then(result => {
      if (signal.aborted || !result) return;
      setRead(result.read);
      if (result.read.status === "denied") onSourceDenied();
      if (result.targetRemoved) onAgentMissing(agentId);
      if (result.source) onSourceRefreshed(result.source);
    });
    return () => controller.abort();
  }, [selection, agentId, requiresPeriod, month, groupId, query, onSourceRefreshed, onSourceDenied, onAgentMissing]);
  const agentDrawer = selection && <AgentStatisticsDrawer read={read} subject={read.status === "ready" ? read.subject : read.status === "loading" ? selection.subject : undefined}
    month={month} currency={currency} drill={drill} onClose={() => setSelection(null)}
    onRetry={() => { if (selection) { setRead({ status: "loading" }); setSelection({ ...selection }); } }} />;
  if (!data.records.length) {
    const emptyCanClear = data.total !== null && Boolean(canClearFilters && onClearFilters);
    const isCustomerView = data.view === "CUSTOMERS" || data.view === "ACTIVITY";
    return (
      <>
        <BlockState
          state="empty"
          title={
            data.total === null
              ? "还没数到记录，总数还在统计。"
              : emptyCanClear && isCustomerView
                ? "没有符合条件的客户。"
                : "当前筛选下没有记录。"
          }
          onRetry={emptyCanClear ? onClearFilters : undefined}
          retryLabel={emptyCanClear ? "清除筛选" : undefined}
        />
        {agentDrawer}
      </>
    );
  }
  const name = (row: Pick<SupportAnalyticsCustomer, "nickname" | "customerNo" | "customerId">) => operatorNicknameText(row.nickname || "") || m1CustomerCode(row.customerId);
  const unit = nexGridBrandText(currency);
  if (data.view === "AGENTS") {
    const days = (data.selectedCurrent ?? data.scopeSummary.current).activity.window.days, assets = data.basis === "CURRENT_ASSET";
    const activeHead = data.basis === "PERIOD_EVENT" ? `${month} 活跃` : days ? `近 ${days} 天活跃` : "当前统计期活跃";
    const role = (row: (typeof data.records)[number]) => row.account.handoverRequired ? "待交接" : !row.account.serviceAccount ? "客服主管" : row.account.serviceQualification === "ENABLED" ? row.account.supervisorAccount ? "兼主管" : "" : "资格暂停或未知";
    return <>
    <Table label="客服统计" className="m1-analytics-table m1-agent-table"><colgroup><col /><col /><col /><col /><col /></colgroup><thead><Tr><Th>客服 / 当前组</Th><Th align="right">当前绑定</Th><Th align="right">{activeHead}</Th>
      <Th align="right">{assets ? <span className="m1-th-stack">持有设备<small>当前 · 台</small></span>
        : <span className="m1-th-stack"><span className="m1-th-title">当前客户累计业绩额<Explain label="当前客户累计业绩额的说明" content="按现在的客户算，自 2026-11-20 22:57 起。每位客服这个月的业绩额：点「查看统计」，或看业绩榜。" /></span><small>USDT · 按现在的客户 · {PERF_SINCE}</small></span>}</Th>
      <Th sticky="end" fit>操作</Th></Tr></thead><tbody>{data.records.map(row => {
      const customerCount = row.funds.customerCount !== undefined ? String(row.funds.customerCount) : row.current.firstConfirmed.confirmed !== null && row.current.firstNone.confirmed !== null && row.current.firstUnknown.confirmed !== null ? (BigInt(row.current.firstConfirmed.confirmed) + BigInt(row.current.firstNone.confirmed) + BigInt(row.current.firstUnknown.confirmed)).toString() : null;
      const group = data.scopeSummary.groups.find(g => g.groupId === row.account.groupId);
      const onlyAgent = (view: SupportAnalyticsView, extra: Partial<AnalyticsQueryState> = {}) => drill({ view, agentId: row.accountId, category: "BOUND", ...extra });
      const groupLabel = group?.name || (row.account.groupId === null ? "待分组" : "组名未同步");
      const agentFull = adminIdentityFullText(row.displayNameIdentity, row.displayName || "名称未同步");
      return <Tr key={row.accountId} selected={agentId === row.accountId}><Td><div className="sa-identity" title={`${agentFull} · ${groupLabel}`}><SupportAvatar name={row.displayName || "客服"} path={row.avatarRef ?? undefined} version={row.avatar?.version} />{row.displayNameIdentity ? <Cell full={!row.displayNameIdentity.alias} title={`${agentFull} · ${groupLabel}`} main={<Button variant="ghost" size="sm" title={agentFull} onClick={() => onlyAgent("CUSTOMERS")}><AdminIdentityInline identity={row.displayNameIdentity} fallback={row.displayName || "名称未同步"} clip wrap={false} showTitle={false} /></Button>} sub={`${groupLabel}${role(row) ? ` · ${role(row)}` : ""}`} /> : <div><Button variant="ghost" size="sm" title={row.displayName || "客服"} onClick={() => onlyAgent("CUSTOMERS")}>{row.displayName || "名称未同步"}</Button><span className="rd-note">{groupLabel}{role(row) && ` · ${role(row)}`}</span></div>}</div></Td><Td align="right"><Numeric value={customerCount} label="当前绑定客户" onClick={() => onlyAgent("CUSTOMERS")} /></Td><Td align="right"><CountValue count={row.current.activity.active} coverage={[row.current.activity.status, row.current.activity.window.status]} label={activeHead} onClick={() => onlyAgent("ACTIVITY", { filter: "WINDOW_ACTIVE" })} /></Td><Td align="right">{assets ? <CountValue count={row.current.devices.held} label="当前持有设备" onClick={() => onlyAgent("DEVICES", { basis: "CURRENT_ASSET" })} /> : <PerfAmount value={perf.agents[row.accountId]} label="当前客户累计业绩额" onClick={() => onlyAgent("CUSTOMERS")} />}</Td><Td sticky="end" fit><Button size="sm" onClick={() => selectAgent(row)}>查看统计</Button></Td></Tr>;
    })}</tbody></Table>
    {agentDrawer}
    </>;
  }
  if (data.view === "FINANCE") return <Table label="授权客户资金事件" className="m1-analytics-table m1-finance-table"><colgroup><col /><col /><col /><col /><col /><col /></colgroup><thead><Tr><Th>客户 / 用户编码</Th><Th>事件类型</Th><Th>成功时间</Th><Th align="right">金额（{unit}）</Th><Th>历史覆盖</Th><Th sticky="end" fit>详情</Th></Tr></thead><tbody>{data.records.map((row, index) => <Tr key={`${row.customerId}:${row.orderNo}:${row.succeededAt}:${index}`}><Td><Button variant="ghost" size="sm" title={name(row)} onClick={() => openProfile(row.customerId)}>{name(row)}</Button><span className="rd-note"><span className="m-user-code">{m1CustomerCode(row.customerId)}</span></span></Td><Td>{row.kind === "DEPOSIT" ? "充值" : row.kind === "DEVICE_PURCHASE" ? "购机" : row.kind === "CONSUMPTION" ? "付费消费" : "购机退款"}</Td><Td><span className="sa-nowrap"><ListTime value={row.succeededAt} /></span></Td><Td align="right"><Numeric value={row.amount} kind="amount" cat="flow" label={`此笔当前查到的金额 ${unit}`} onClick={() => openProfile(row.customerId)} places={amountPlaces(data.records.map(item => item.amount))} /></Td><Td><span className="sa-nowrap">{row.historyStatus === "READY" ? "已核实" : "未同步"}</span></Td><Td sticky="end" fit><Button size="sm" onClick={() => openProfile(row.customerId)}>客户资金详情</Button></Td></Tr>)}</tbody></Table>;
  if (data.view === "DEVICES") return <Table label="当前托管设备" className="m1-analytics-table m1-device-table">
    <colgroup><col /><col /><col /><col /><col /><col /></colgroup>
    <thead><Tr><Th>设备名称 / 用户编码</Th><Th>类型</Th><Th align="right">算力</Th><Th>持有 / 连接</Th><Th>取得来源</Th><Th sticky="end" fit>详情</Th></Tr></thead>
    <tbody>{data.records.map(row => {
      const type = row.displayType || row.deviceType;
      const typeLabel = type === "MOBILE" ? "手机" : type === "SHARE" || type === "CLOUD_SHARE" ? "云份额"
        : type === "DEVICE" ? "实体设备" : type === "SERVER" ? "服务器" : "未知";
      const paid = row.acquisition === "PAID_PURCHASE";
      const source = row.acquisition === GIFT_CODE_TRIAL ? GIFT_CODE_TRIAL_NAME
        : row.sourceChannel === "TRIAL" ? (paid ? "试用转正" : "试用来源")
        : row.sourceChannel === "TRADE_IN" ? "以旧换新"
        : paid ? "付费购买"
        : row.sourceChannel === "ONBOARDING" && type === "MOBILE" ? "手机接入"
        : row.sourceChannel === "ORDER" ? "订单来源" : "未知";
      const stopped = (row.lifecycleStatus === "DEACTIVATED" || row.lifecycleStatus === "INACTIVE") && row.deactivatedAt !== null;
      return <Tr key={row.deviceId}>
        <Td><span className="m1-device-name" title={row.deviceId}>{row.deviceName?.trim() || "未知"}</span><span className="rd-note"><span className="m-user-code">{m1CustomerCode(row.customerId)}</span></span></Td>
        <Td>{typeLabel}</Td>
        <Td align="right"><Numeric value={row.hashrate} kind="hashrate" label="设备算力" onClick={() => openProfile(row.customerId)} places={amountPlaces(data.records.map(item => item.hashrate))} /></Td>
        <Td>{row.holdingStatus === "AVAILABLE" ? "已核实" : "未知"}{stopped && " · 已停用"}<span className="rd-note">{row.connectionStatus === "ONLINE" ? "在网" : row.connectionStatus === "OFFLINE" ? "离线" : row.connectionStatus === "NOT_APPLICABLE" ? "不适用" : "未知"}</span></Td>
        <Td>{source}</Td>
        <Td sticky="end" fit><Button size="sm" onClick={() => openProfile(row.customerId)}>客户设备详情</Button></Td>
      </Tr>;
    })}</tbody>
  </Table>;
  const personal = data.scopeSummary.mode === "PERSONAL";
  const showInviter = data.records.some(row => row.inviter !== undefined);
  // 旧版统计也返回 invitations。真人列表明确缺少新投影时，两个页签都不显示名单入口。
  const team = data.view === "CUSTOMERS" ? data.team : undefined;
  const showInviteCounts = (team && team.mode !== "LEGACY" || invitationProjection !== false) && data.records.some(row => row.invitations !== undefined);
  // 客户、总览、活动三个视角共用这张客户表：邀请人后放邀请人数，服务状态和最近活动合成一格两行。
  return <Table label="客户统计" className={`m1-analytics-table m1-customer-table${showInviter ? "" : " m1-customer-table-5"}`} data-inviter={showInviter ? "" : undefined} data-invites={showInviteCounts ? "" : undefined}><colgroup><col className="m1-cust-col-customer" />{showInviter && <col className="m1-cust-col-inviter" />}{showInviteCounts && <col className="m1-cust-col-invites" />}<col className="m1-cust-col-first" /><col className="m1-cust-col-perf" /><col className="m1-cust-col-status" /><col className="m1-cust-col-op" /></colgroup><thead><Tr><Th>{personal ? "客户" : "客户 / 专属客服"}</Th>{showInviter && <Th>邀请人<Explain label="邀请人的说明" content="邀请这位客户注册的人。" /></Th>}{showInviteCounts && <Th align="right" className="m1-cust-th-invites">邀请人数<Explain label="邀请人数的说明" content={invitationCountsHeaderExplain(Boolean(openInvitees))} /></Th>}<Th className="m1-cust-th-first">首充</Th><Th align="right">{personal ? "累计业绩额（USDT）" : <span className="m1-th-title">累计业绩额（USDT）<Explain label="累计业绩额怎么算" content="这位客户自 2026-11-20 22:57 起的入金减提现，跟着客户走：转来之前在别的客服名下的也算在这里。" /></span>}</Th><Th>服务状态 / 最近活动</Th><Th sticky="end">操作</Th></Tr></thead><tbody>{data.records.map(row => {
    const [status, statusTone] = serviceTag(row.task), checking = session?.checkingId === row.customerId;
    const invView = team?.mode === "PUBLISHED" ? invitationCountsView(teamInvitationCounts(row.teamStats))
      : countsCellFromSupportView(supportCountsView(row.invitations), row.invitations.reasons);
    const openMembers = openInvitees && ((relation: TeamRelation, trigger: HTMLButtonElement) => {
      if (invView.kind !== "ready" || !(relation === "ALL" ? row.teamStats?.total.count : relation === "DIRECT" ? invView.direct : invView.indirect)) return;
      openInvitees({ relation, subject: { team, targetId: row.customerId, name: name(row), userNo: row.customerNo ?? m1CustomerCode(row.customerId),
        directCount: invView.direct, indirectCount: invView.indirect } }, trigger);
    });
    const rowCode = m1CustomerCode(row.customerId);
    const ownerFallback = row.owner.agentName || (row.category === "PENDING" ? "无专属客服" : "归属未知");
    return <Tr key={row.customerId} selected={selectedInviteesId === row.customerId}><Td><div className="sa-identity" title={!personal && row.owner.agentIdentity ? `${name(row)} · ${rowCode} · ${adminIdentityFullText(row.owner.agentIdentity)}` : `${name(row)} · ${rowCode}`}><SupportAvatar name={name(row)} path={row.avatar ?? undefined} />{!personal && row.owner.agentIdentity ? <Cell full={!row.owner.agentIdentity.alias} title={`${name(row)} · ${rowCode} · ${adminIdentityFullText(row.owner.agentIdentity)}`} main={<Button variant="ghost" size="sm" title={`${name(row)}：查看资料与记录`} onClick={() => openProfile(row.customerId)}>{name(row)}</Button>} sub={<span className="m1-cust-owner-line"><span className="m-user-code">{rowCode}</span><span className="m1-cust-owner-sep">{"\u00a0·\u00a0"}</span><AdminIdentityInline identity={row.owner.agentIdentity} fallback={ownerFallback} clip wrap={false} showTitle={false} /></span>} /> : <div><Button variant="ghost" size="sm" title={`${name(row)}：查看资料与记录`} onClick={() => openProfile(row.customerId)}>{name(row)}</Button><span className="rd-note"><span className="m-user-code">{rowCode}</span>{personal ? "" : ` · ${ownerFallback}`}</span></div>}</div></Td>{showInviter && <Td><InviterCell view={inviterView(row.inviter)} /></Td>}{showInviteCounts && <Td align="right" className="m1-cust-td-invites"><InvitationCountsCell view={invView} subjectName={name(row)} triggerKey={row.customerId} onOpen={openMembers} /></Td>}<Td className="m1-cust-td-first">{row.first.state === "CONFIRMED" ? <><StatusTag tone="ok">有</StatusTag><span className="rd-note">{row.first.kind ? row.first.kind === "DEPOSIT" ? "充值" : "购机" : "来源未知"}</span></> : row.first.state === "NONE" ? <span className="rd-weak">无</span> : <span className="sa-nowrap" title="首充历史尚未同步">历史未同步</span>}</Td><Td align="right"><PerfAmount value={perf.customers[row.customerId]} label="累计业绩额" onClick={() => openProfile(row.customerId)} /></Td><Td><Cell main={<StatusTag tone={statusTone}>{status}</StatusTag>} sub={<><span className="sa-nowrap"><ListTime value={row.activity.lastEffectiveAt} /></span> · {row.activity.state === "ACTIVE" ? "本统计期活跃" : row.activity.state === "INACTIVE" ? "本统计期未活跃" : "活动未知"}</>} /></Td><Td sticky="end">{session && row.category === "BOUND" ? <Button size="sm" loading={checking} disabledReason={session.blocked} onClick={() => session.start(row)}>发起会话</Button> : <Button size="sm" onClick={() => openProfile(row.customerId)}>查看资料</Button>}</Td></Tr>;
  })}</tbody></Table>;
}

type CustomerSortOption =
  | { id: "DEFAULT"; label: string }
  | { id: NonNullable<SupportAnalyticsQuery["sortKey"]>; kind: "std"; label: string; meta?: string }
  | { id: Exclude<TeamSort, "DEFAULT" | "TEAM_COUNT">; kind: "team"; label: string };

/** 「客户统计」拆开的排序项菜单（三组）+ 右侧方向按钮（累计业绩额锁定从高到低）。只用于 CUSTOMERS 视图。 */
function CustomerSortControls({
  query,
  currency,
  personal,
  perfSortShown,
  teamMode,
  canTeamSort,
  disabled,
  onChange,
}: {
  query: AnalyticsQueryState;
  currency: Currency;
  personal: boolean;
  perfSortShown: boolean;
  teamMode?: TeamContext["mode"];
  canTeamSort: boolean;
  disabled?: boolean;
  onChange: Drill;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const unit = nexGridBrandText(currency);
  const isCurrentAsset = query.basis === "CURRENT_ASSET";

  const baseItems: CustomerSortOption[] = [
    { id: "DEFAULT", label: "默认顺序" },
    { id: "LAST_ACTIVE_AT", kind: "std", label: "最近活动" },
    { id: "REGISTERED_AT", kind: "std", label: "注册时间" },
    { id: "DIRECT_INVITATION_COUNT", kind: "std", label: "直接邀请" },
    ...(perfSortShown ? [{ id: "PERFORMANCE_AMOUNT" as const, kind: "std" as const, label: "累计业绩额", meta: "USDT · 仅从高到低" }] : []),
  ];
  const currencyItems: CustomerSortOption[] = isCurrentAsset ? [] : [
    { id: "PERSONAL_DEPOSIT", kind: "std", label: "本人累计充值" },
    { id: "TEAM_DEPOSIT", kind: "std", label: "邀请累计充值" },
  ];
  const teamItems: CustomerSortOption[] = [
    { id: "TEAM_CUSTOMER_COUNT", kind: "std", label: "全部团队成员" },
    ...(canTeamSort ? [
      { id: "TEAM_PAID_COUNT" as const, kind: "team" as const, label: "团队付费人数" },
      { id: "TEAM_AMOUNT_USDT" as const, kind: "team" as const, label: "团队订单额" },
      { id: "DIRECT_PAID_COUNT" as const, kind: "team" as const, label: "直接邀请付费人数" },
      ...(query.teamWindow ? TEAM_GROWTH_SORTS.map(id => ({ id, kind: "team" as const, label: TEAM_SORT_LABELS[id] })) : []),
    ] : []),
  ];
  const allItems = [...baseItems, ...currencyItems, ...teamItems];

  const activeId = (query.teamSort && canTeamSort ? query.teamSort : query.sortKey) ?? "DEFAULT";
  const activeOption = allItems.find(item => item.id === activeId) ?? baseItems[0];
  const activeIsTeam = Boolean(query.teamSort && canTeamSort);
  const activeDirection: "ASC" | "DESC" = activeId === "PERFORMANCE_AMOUNT"
    ? "DESC"
    : activeIsTeam ? (query.teamDirection ?? "DESC") : (query.direction ?? "DESC");

  const selectOption = (option: CustomerSortOption) => {
    setOpen(false);
    if (option.id === "DEFAULT") {
      onChange({ sortKey: undefined, direction: undefined, teamSort: undefined, teamDirection: undefined });
      return;
    }
    const nextDir: "ASC" | "DESC" = activeId === "DEFAULT" ? "DESC" : activeDirection;
    if (option.kind === "team") {
      onChange({ teamSort: option.id, teamDirection: nextDir });
      return;
    }
    if (option.id === "PERFORMANCE_AMOUNT") {
      onChange({ sortKey: "PERFORMANCE_AMOUNT", direction: "DESC" });
      return;
    }
    onChange({ sortKey: option.id, direction: nextDir });
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const buttons = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])];
    if (!buttons.length) return;
    event.preventDefault();
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = analyticsOptionIndex(event.key, index, buttons.length);
    buttons[next]?.focus();
  };

  const renderItem = (option: CustomerSortOption) => {
    const selected = option.id === activeOption.id;
    return (
      <button
        key={option.id}
        type="button"
        role="menuitemradio"
        aria-checked={selected}
        className="m1-sort-item"
        onClick={() => selectOption(option)}
      >
        <span className="m1-sort-chk" aria-hidden>{selected && <Check size={13} strokeWidth={2.2} />}</span>
        <span>{option.label}</span>
        {"meta" in option && option.meta && <span className="m1-sort-meta">{option.meta}</span>}
      </button>
    );
  };

  const [descLabel, ascLabel] = sortDirectionText(activeOption.id);

  return (
    <span className="tm-sort-ctl">
      <span className="tm-sort-label">排序</span>
      <Popover.Root open={open && !disabled} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            className="rd-select m1-sort-trigger"
            aria-label={`客户统计排序项：${activeOption.label}`}
            aria-haspopup="menu"
            aria-expanded={open && !disabled}
            disabled={disabled}
          >
            <span>{activeOption.label}</span>
            <ChevronDown size={14} aria-hidden />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            ref={menuRef}
            className="rd-pop m1-sort-pop"
            role="menu"
            aria-label="客户统计排序项"
            sideOffset={6}
            align="end"
            collisionPadding={12}
            onKeyDown={onMenuKeyDown}
          >
            <div className="m1-sort-sec">{baseItems.map(renderItem)}</div>
            {currencyItems.length > 0 && (
              <div className="m1-sort-sec">
                <div className="m1-sort-grp"><Coins size={11} strokeWidth={2} aria-hidden /><span>按所选币种 {unit}</span></div>
                {currencyItems.map(renderItem)}
              </div>
            )}
            <div className="m1-sort-sec">
              <div className="m1-sort-grp">
                {canTeamSort && <Lock size={11} strokeWidth={2} aria-hidden />}
                <span>{canTeamSort ? "团队 · 累计，不随所选变" : "团队人数"}</span>
              </div>
              {teamItems.map(renderItem)}
              {teamMode === "NO_STATS" && (
                <p className="m1-sort-note">首份团队统计暂不可用，新增团队排序暂未开放，原有人数排序照常可用。</p>
              )}
            </div>
            <div className="m1-sort-foot">
              {personal
                ? "方向在右边的按钮里选。「本人客户画像」不提供「累计业绩额」排序。"
                : "方向在右边的按钮里选。「累计业绩额」排序仅在业绩数据可用、「按现在的客户」、USDT 时提供，仅支持从高到低。"}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {activeOption.id !== "DEFAULT" && (
        activeOption.id === "PERFORMANCE_AMOUNT" ? (
          <Button
            size="sm"
            className="tm-sort-dir"
            disabledReason="累计业绩额排序仅支持从高到低"
            icon={<ArrowDown size={13} aria-hidden />}
          >
            从高到低
          </Button>
        ) : (
          <Button
            size="sm"
            className="tm-sort-dir"
            disabled={disabled}
            aria-label={activeDirection === "DESC" ? `当前${descLabel}，点此切换为${ascLabel}` : `当前${ascLabel}，点此切换为${descLabel}`}
            icon={activeDirection === "DESC" ? <ArrowDown size={13} aria-hidden /> : <ArrowUp size={13} aria-hidden />}
            onClick={() => {
              const nextDir = activeDirection === "DESC" ? "ASC" : "DESC";
              if (activeIsTeam && query.teamSort) onChange({ teamSort: query.teamSort, teamDirection: nextDir });
              else if (query.sortKey) onChange({ sortKey: query.sortKey, direction: nextDir });
            }}
          >
            {activeDirection === "DESC" ? descLabel : ascLabel}
          </Button>
        )
      )}
    </span>
  );
}

type GroupDirectoryItem = SupportAnalyticsResponse["scopeSummary"]["groups"][number];

function groupColorSlot(groupId: string | null | undefined): 1 | 2 | 3 | 4 | 5 | 6 | null {
  if (!groupId || !/^[1-9]\d*$/.test(groupId)) return null;
  return (Number((BigInt(groupId) - BigInt(1)) % BigInt(6)) + 1) as 1 | 2 | 3 | 4 | 5 | 6;
}

function activityDaysAgo(lastEffectiveAt: string | null): number | null {
  if (!lastEffectiveAt) return null;
  const ts = parseBusinessTime(lastEffectiveAt);
  if (!Number.isFinite(ts)) return null;
  const zoneId = businessZone().zoneId;
  const todayStr = businessDay(0, zoneId);
  const eventStr = new Intl.DateTimeFormat("en-CA", { timeZone: zoneId, year: "numeric", month: "2-digit", day: "2-digit" }).format(ts);
  const [ty, tm, td] = todayStr.split("-").map(Number);
  const [ey, em, ed] = eventStr.split("-").map(Number);
  if (![ty, tm, td, ey, em, ed].every(Number.isFinite)) return null;
  return Math.max(0, Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(ey, em - 1, ed)) / 86_400_000));
}

function formatNextDueShort(nextDueAt: string | null): { label: string; title?: string } {
  if (!nextDueAt) return { label: "—" };
  const parsed = businessListTime(nextDueAt);
  if (!parsed.iso) return { label: parsed.short };
  return { label: `下次 ${parsed.short.split(" ")[0]}`, title: `下次维护：${parsed.full}` };
}

function activityServiceTag(task: SupportAnalyticsCustomer["task"]): { label: string; tone: "warn" | "blue" | "neutral"; replyIcon?: boolean } {
  if (task.status === "UNAVAILABLE") return { label: "任务资料待加载", tone: "neutral" };
  if (task.waitingReply === true) return { label: "待回复", tone: "warn", replyIcon: true };
  if (task.due === true) return { label: "待维护", tone: "neutral" };
  if (task.firstContact === true) return { label: "首次待联系", tone: "blue" };
  if (task.enabled === false) return { label: "暂停主动维护", tone: "neutral" };
  if (task.status !== "COMPLETE") return { label: "未知", tone: "neutral" };
  return { label: "正常跟进", tone: "neutral" };
}

function ActivityAdvisorCell({ row, groups }: { row: SupportAnalyticsCustomer; groups: readonly GroupDirectoryItem[] }) {
  const { url, onError } = useSupportAvatar(row.owner.advisorAvatarRef, 26, row.owner.advisorAvatar?.version);
  if (row.category === "ANOMALY") {
    return (
      <div className="m1-act-own">
        <span className="m1-act-av" data-nil="" aria-hidden="true">
          <TriangleAlert size={13} strokeWidth={2} aria-hidden />
        </span>
        <div className="m1-act-two">
          <span className="m1-act-own-muted">归属异常</span>
          <span className="m1-act-sub">待核对</span>
        </div>
      </div>
    );
  }
  if (!row.owner.agentId) {
    return (
      <div className="m1-act-own">
        <span className="m1-act-av" data-nil="" aria-hidden="true">—</span>
        <div className="m1-act-two">
          <span className="m1-act-own-muted">{row.category === "PENDING" ? "无专属客服" : "归属未知"}</span>
          <span className="m1-act-sub">{row.category === "PENDING" ? "待分配" : "待核对"}</span>
        </div>
      </div>
    );
  }
  const slot = groupColorSlot(row.owner.groupId);
  const groupName = row.owner.groupId
    ? (groups.find(group => group.groupId === row.owner.groupId)?.name || "组名未同步")
    : (row.placement === "UNGROUPED" ? "待分组" : "组未知");
  const advisorFallback = row.owner.agentName || "名称未同步";
  const advisorDisplay = row.owner.agentIdentity?.displayName || advisorFallback;
  const advisorFull = row.owner.agentIdentity ? adminIdentityFullText(row.owner.agentIdentity) : advisorDisplay;
  return (
    <div className="m1-act-own" title={`${advisorFull} · ${groupName}`}>
      {url ? (
        <img src={url} alt="" aria-hidden="true" width={26} height={26} className="m1-act-av-img" onError={onError} />
      ) : (
        <span className="m1-act-av" data-group={slot ?? undefined} aria-hidden="true">
          {advisorDisplay.trim().slice(0, 1) || "?"}
        </span>
      )}
      <div className="m1-act-two">
        <span className="m1-act-own-name">
          <span className="m1-act-el">{advisorDisplay}</span>
        </span>
        <span className="m1-act-sub">
          {url && <span className="m1-act-gd" data-group={slot ?? undefined} aria-hidden="true" />}
          <span className="m1-act-el">{groupName}</span>
        </span>
      </div>
    </div>
  );
}

function activityBalanceCell(row: SupportAnalyticsCustomer, currency: Currency): ReactNode {
  const unit = nexGridBrandText(currency);
  const bal = "balances" in row.funds ? row.funds.balances?.find(item => item.currency === currency) : undefined;
  if (row.funds.balanceStatus === "READY" && bal?.confirmedAmount != null) {
    const formatted = fullAmount(bal.confirmedAmount);
    const isZero = /^-?0(\.0+)?$/.test(bal.confirmedAmount);
    const fullText = `${bal.confirmedAmount} ${unit}`;
    return (
      <span className={isZero ? "m1-act-zero" : "m1-act-val is-hold"} title={fullText} aria-label={`余额 ${fullText}`}>
        {formatted}
      </span>
    );
  }
  if (bal?.observedAmount != null) {
    return <TeamDash reason={`已数到 ${bal.observedAmount} ${unit}，完整数还在统计`} />;
  }
  return <TeamDash reason={row.funds.balanceStatus === "UNAVAILABLE" ? "余额资料暂不可用" : "余额尚未核实"} />;
}

function activityDeviceCell(key: "heldDevices" | "onlineDevices", row: SupportAnalyticsCustomer): ReactNode {
  if (key === "heldDevices") {
    if (row.deviceCounts) {
      const values = customerDeviceValues(row.deviceCounts);
      if (values.deviceHeldCount === null) return <TeamDash reason={values.deviceHeldReason} />;
      return <span className={values.deviceHeldCount === 0 ? "m1-act-zero" : "m1-act-val"}>{fmtNum(values.deviceHeldCount)}</span>;
    }
    if (row.devices.held.status === "AVAILABLE" && row.devices.held.confirmed !== null) {
      return <span className={row.devices.held.confirmed === 0 ? "m1-act-zero" : "m1-act-val"}>{fmtNum(row.devices.held.confirmed)}</span>;
    }
    return (
      <TeamDash
        reason={
          row.devices.held.observed !== null
            ? `已数到 ${row.devices.held.observed} 台，完整数还在统计`
            : "持有设备数暂时无法确认"
        }
      />
    );
  }
  if (!row.deviceCounts) return <TeamDash />;
  const values = customerDeviceValues(row.deviceCounts);
  if (values.deviceOnlineCount === null) return <TeamDash reason={values.deviceOnlineReason} />;
  return <span className={values.deviceOnlineCount === 0 ? "m1-act-zero" : "m1-act-val"}>{fmtNum(values.deviceOnlineCount)}</span>;
}

/** 「客户统计」主表（仅 CUSTOMERS 视图）：含团队列、5 组可选团队扩展列、新列序与表体内加载/空/错态。总览、活跃等视角仍走原 AnalyticsTable。 */
function CustomerStatisticsTable({
  data,
  loading,
  error,
  cancelled,
  personal,
  query,
  currency,
  groups,
  isActivityLayout,
  perf,
  team,
  teamFresh,
  isTeamShell,
  columns,
  showInviter,
  showInviteCounts,
  activityDays,
  selectedInviteesId,
  session,
  openProfile,
  openInvitees,
  onRetry,
  onCancel,
  waitingForGroup,
  canClearFilters,
  onClearFilters,
}: {
  data: Extract<SupportAnalyticsResponse, { records: SupportAnalyticsCustomer[] }> | null;
  loading: boolean;
  error: string;
  cancelled: boolean;
  personal: boolean;
  query: AnalyticsQueryState;
  currency: Currency;
  groups: readonly GroupDirectoryItem[];
  isActivityLayout: boolean;
  perf: AnalyticsPerf;
  team?: TeamContext;
  teamFresh: ReturnType<typeof teamFreshness>;
  isTeamShell: boolean;
  columns: TableColumns;
  showInviter: boolean;
  showInviteCounts: boolean;
  activityDays: number | null;
  selectedInviteesId?: string;
  session?: CustomerSessionStart;
  openProfile: (customerId: string) => void;
  openInvitees?: (target: M1Invitees, trigger?: HTMLButtonElement) => void;
  onRetry: () => void;
  onCancel: () => void;
  waitingForGroup: boolean;
  canClearFilters?: boolean;
  onClearFilters?: () => void;
}) {
  const isCurrentAsset = query.basis === "CURRENT_ASSET";
  const isTeamNoStats = team?.mode === "NO_STATS";
  const isTeamNoAccess = team?.mode === "NO_ACCESS";
  const isTeamLegacy = team?.mode === "LEGACY";

  const teamAmountVisible = isTeamShell && showInviteCounts && columns.isVisible("teamAmount");
  const directTeamVisible = isTeamShell && showInviteCounts && columns.isVisible("directTeam");
  const indirectTeamVisible = isTeamShell && showInviteCounts && columns.isVisible("indirectTeam");
  const firstSevenTeamVisible = isTeamShell && showInviteCounts && columns.isVisible("firstSevenTeam");
  const selfPaymentVisible = isTeamShell && showInviteCounts && columns.isVisible("selfPayment");
  const recentTeamAmountVisible = isTeamShell && showInviteCounts && columns.isVisible("recentTeamAmount");
  const recentDirectAmountVisible = isTeamShell && showInviteCounts && columns.isVisible("recentDirectAmount");
  const recentDirectPaidVisible = isTeamShell && showInviteCounts && columns.isVisible("recentDirectPaidCount");
  const visibleDevices = visibleDeviceColumns(columns);
  const teamExtraCount = [
    teamAmountVisible, directTeamVisible, indirectTeamVisible, firstSevenTeamVisible, selfPaymentVisible,
    recentTeamAmountVisible, recentDirectAmountVisible, recentDirectPaidVisible,
  ].filter(Boolean).length;
  const extraCount = visibleDevices.length + teamExtraCount;
  const activityLastVisible = isActivityLayout && columns.isVisible("activityLast");
  const activityDays30Visible = isActivityLayout && M1_ACTIVITY_B352_ENABLED && columns.isVisible("activityDays30");
  const activityOnlineVisible = isActivityLayout && M1_ACTIVITY_B352_ENABLED && columns.isVisible("activityOnline");
  const activityServiceVisible = isActivityLayout && columns.isVisible("activityService");
  const activityBalanceVisible = isActivityLayout && columns.isVisible("activityBalance");
  const activityTimesVisible = isActivityLayout && columns.isVisible("activityTimes");
  const activityColCount = 3 + visibleDevices.length + teamExtraCount + [
    activityLastVisible, activityDays30Visible, activityOnlineVisible, activityServiceVisible, activityBalanceVisible, activityTimesVisible,
  ].filter(Boolean).length;
  const visibleColumnCount = isActivityLayout
    ? activityColCount
    : 5 + (showInviter ? 1 : 0) + (showInviteCounts ? 1 : 0) + extraCount;
  const activityDaysWindow = activityDays ?? 30;
  const currencyUnit = nexGridBrandText(currency);
  const activityCompactFit = isActivityLayout && teamExtraCount === 0 && !columns.isVisible("onlineDevices");
  const activeTeamWindow: TeamWindow = query.teamWindow ?? DEFAULT_TEAM_WINDOW;
  const activeWinLabel = teamWindowLabel(activeTeamWindow);

  const activeTeamListSort: TeamSort | undefined = query.sortKey === "TEAM_CUSTOMER_COUNT"
    ? "TEAM_COUNT"
    : isTeamShell ? query.teamSort : undefined;
  const activeDirection: "ASC" | "DESC" = query.teamSort && isTeamShell
    ? (query.teamDirection ?? "DESC")
    : query.sortKey === "PERFORMANCE_AMOUNT" ? "DESC" : (query.direction ?? "DESC");

  const teamHeaderSubTone = teamFresh?.state === "delayed" || teamFresh?.state === "failed" ? "warn" as const : undefined;
  const teamHeaderSub: ReactNode = teamFresh
    ? teamHeaderSubTone === "warn"
      ? teamFresh.text
      : <span className="m1-th-lock"><Lock size={11} aria-hidden /><span>{teamFresh.text}</span></span>
    : <span className="m1-th-lock"><Lock size={11} aria-hidden /><span>{team ? "累计 · USDT" : "统计截至 —"}</span></span>;

  const teamColSortMark: ReactNode = query.sortKey === "DIRECT_INVITATION_COUNT" ? (
    <span className="tm-sort-mark" aria-label={`当前按直接邀请${activeDirection === "DESC" ? "从多到少" : "从少到多"}排序`}>
      {activeDirection === "DESC" ? <ArrowDown size={11} strokeWidth={2} aria-hidden /> : <ArrowUp size={11} strokeWidth={2} aria-hidden />}
      直接邀请
    </span>
  ) : query.sortKey === "TEAM_CUSTOMER_COUNT" ? (
    <TeamSortMark sort="TEAM_COUNT" direction={activeDirection} />
  ) : isTeamShell && query.teamSort === "TEAM_PAID_COUNT" ? (
    <TeamSortMark sort="TEAM_PAID_COUNT" direction={activeDirection} />
  ) : isTeamShell && query.teamSort === "RECENT_TEAM_COUNT" ? (
    <TeamSortMark sort="RECENT_TEAM_COUNT" direction={activeDirection} />
  ) : isTeamShell && query.teamSort === "RECENT_TEAM_PAID_COUNT" ? (
    <TeamSortMark sort="RECENT_TEAM_PAID_COUNT" direction={activeDirection} />
  ) : isTeamShell && query.teamSort === "DIRECT_PAID_COUNT" && !directTeamVisible ? (
    <TeamSortMark sort="DIRECT_PAID_COUNT" direction={activeDirection} />
  ) : isTeamShell && query.teamSort === "TEAM_AMOUNT_USDT" && !teamAmountVisible ? (
    <TeamSortMark sort="TEAM_AMOUNT_USDT" direction={activeDirection} directionLabels={["从高到低", "从低到高"]} />
  ) : isTeamShell && query.teamSort === "RECENT_TEAM_AMOUNT_USDT" && !recentTeamAmountVisible ? (
    <TeamSortMark sort="RECENT_TEAM_AMOUNT_USDT" direction={activeDirection} directionLabels={["从高到低", "从低到高"]} />
  ) : undefined;

  const name = (row: Pick<SupportAnalyticsCustomer, "nickname" | "customerNo" | "customerId">) =>
    operatorNicknameText(row.nickname || "") || m1CustomerCode(row.customerId);

  const records = data?.records ?? [];

  const renderTeamExtraHeaders = () => (
    <>
      {teamAmountVisible && (
        <Th align="right" className="m1-cust-c-team-num" title="团队累计有效付款订单额（USDT），不随月份、统计规则、币种变；只显示，不能点。">
          <TeamTh
            align="right"
            main="团队订单额"
            sortMark={query.teamSort === "TEAM_AMOUNT_USDT" ? <TeamSortMark sort="TEAM_AMOUNT_USDT" direction={activeDirection} directionLabels={["从高到低", "从低到高"]} compact /> : undefined}
            sub={<span className="m1-th-lock"><Lock size={11} aria-hidden /><span>累计 · USDT</span></span>}
          />
        </Th>
      )}
      {directTeamVisible && (
        <Th align="right" className="m1-cust-c-team-num" title="直接邀请（第 1 层）付费人数和累计订单额（USDT），不随筛选条件变；只显示，不能点。">
          <TeamTh
            align="right"
            main="直接邀请"
            sortMark={query.teamSort === "DIRECT_PAID_COUNT" ? <TeamSortMark sort="DIRECT_PAID_COUNT" direction={activeDirection} compact /> : undefined}
            sub={<span className="m1-th-lock"><Lock size={11} aria-hidden /><span>付费人数 · 订单额 USDT</span></span>}
          />
        </Th>
      )}
      {indirectTeamVisible && (
        <Th align="right" className="m1-cust-c-team-num" title="间接邀请（第 2 层及以下）付费人数和累计订单额（USDT），不随筛选条件变；只显示，不能点。">
          <TeamTh align="right" main="间接邀请" sub={<span className="m1-th-lock"><Lock size={11} aria-hidden /><span>付费人数 · 订单额 USDT</span></span>} />
        </Th>
      )}
      {firstSevenTeamVisible && (
        <Th align="right" className="m1-cust-c-team-num" title="第 1–7 层总人数和累计订单额（USDT），不随筛选条件变；只显示，不能点。第 7 层以下超出 1–7 层统计范围；团队等级、七层奖励和对碰各按原规则计算，这里的人数和金额只用于观察。">
          <TeamTh align="right" main="第 1–7 层" sub={<span className="m1-th-lock"><Lock size={11} aria-hidden /><span>人数 · 订单额 USDT</span></span>} />
        </Th>
      )}
      {selfPaymentVisible && (
        <Th align="right" className="m1-cust-c-team-num" title="这位客户本人的累计有效付款订单额（USDT）和单数，不随筛选条件变；只显示，不能点。">
          <TeamTh align="right" main="本人付费" sub={<span className="m1-th-lock"><Lock size={11} aria-hidden /><span>累计 · USDT</span></span>} />
        </Th>
      )}
      {recentTeamAmountVisible && (
        <Th align="right" className="m1-cust-c-team-num" title={`团队成员${activeWinLabel}有效付款净订单额（USDT），不随月份、统计规则、币种变；只显示，不能点。`}>
          <TeamTh
            align="right"
            main={`${activeWinLabel} 新增订单额`}
            sortMark={query.teamSort === "RECENT_TEAM_AMOUNT_USDT" ? <TeamSortMark sort="RECENT_TEAM_AMOUNT_USDT" direction={activeDirection} directionLabels={["从高到低", "从低到高"]} compact /> : undefined}
            sub={<span className="m1-th-lock"><Lock size={11} aria-hidden /><span>全部层 · USDT</span></span>}
          />
        </Th>
      )}
      {recentDirectAmountVisible && (
        <Th align="right" className="m1-cust-c-team-num" title={`直接邀请（第 1 层）成员${activeWinLabel}有效付款净订单额（USDT），不随月份、统计规则、币种变；只显示，不能点。`}>
          <TeamTh align="right" main={`${activeWinLabel} 直接新增订单额`} sub={<span className="m1-th-lock"><Lock size={11} aria-hidden /><span>第 1 层 · USDT</span></span>} />
        </Th>
      )}
      {recentDirectPaidVisible && (
        <Th align="right" className="m1-cust-c-team-num" title={`直接邀请（第 1 层）成员${activeWinLabel}首次有效付款人数，不随月份、统计规则、币种变；只显示，不能点。`}>
          <TeamTh align="right" main={`${activeWinLabel} 直接新付费人数`} sub={<span className="m1-th-lock"><Lock size={11} aria-hidden /><span>第 1 层</span></span>} />
        </Th>
      )}
    </>
  );

  const renderTeamExtraCells = (teamRow: { teamStatus: SupportAnalyticsCustomer["teamStatus"]; teamStats: SupportAnalyticsCustomer["teamStats"] }) => (
    <>
      {teamAmountVisible && <Td align="right" className="m1-cust-c-team-num"><TeamAmountListCell row={teamRow} lead={query.teamSort === "TEAM_AMOUNT_USDT"} /></Td>}
      {directTeamVisible && <Td align="right" className="m1-cust-c-team-num"><TeamPaidGroupListCell row={teamRow} group="direct" leadPaid={query.teamSort === "DIRECT_PAID_COUNT"} /></Td>}
      {indirectTeamVisible && <Td align="right" className="m1-cust-c-team-num"><TeamPaidGroupListCell row={teamRow} group="indirect" /></Td>}
      {firstSevenTeamVisible && <Td align="right" className="m1-cust-c-team-num"><TeamFirstSevenListCell row={teamRow} /></Td>}
      {selfPaymentVisible && <Td align="right" className="m1-cust-c-team-num"><TeamSelfPaymentListCell row={teamRow} /></Td>}
      {recentTeamAmountVisible && <Td align="right" className="m1-cust-c-team-num"><TeamRecentAmountListCell row={teamRow} group="total" teamWindow={activeTeamWindow} lead={query.teamSort === "RECENT_TEAM_AMOUNT_USDT"} /></Td>}
      {recentDirectAmountVisible && <Td align="right" className="m1-cust-c-team-num"><TeamRecentAmountListCell row={teamRow} group="direct" teamWindow={activeTeamWindow} /></Td>}
      {recentDirectPaidVisible && <Td align="right" className="m1-cust-c-team-num"><TeamRecentDirectPaidListCell row={teamRow} teamWindow={activeTeamWindow} /></Td>}
    </>
  );

  return (
    <Table
      label={isActivityLayout ? "客户统计 · 活跃" : "客户统计"}
      aria-busy={loading}
      className="m1-analytics-table m1-customer-table"
      data-team-v2=""
      data-activity={isActivityLayout ? "" : undefined}
      data-activity-fit={activityCompactFit ? "" : undefined}
      data-activity-b352={activityCompactFit && (activityDays30Visible || activityOnlineVisible) ? "" : undefined}
      data-extra-cols={!isActivityLayout && extraCount > 0 ? String(extraCount) : undefined}
      data-inviter={!isActivityLayout && showInviter ? "" : undefined}
      data-invites={!isActivityLayout && showInviteCounts ? "" : undefined}
    >
      <thead>
        {isActivityLayout ? (
          <Tr>
            <Th sticky="start" className="m1-act-c-customer"><TeamTh main="客户" sub="等级 · 用户编码" /></Th>
            <Th className="m1-act-c-advisor"><TeamTh main="专属客服" sub="组" /></Th>
            {activityLastVisible && (
              <Th className="m1-act-c-last">
                <TeamTh
                  main="最近活动"
                  sortMark={query.sortKey === "LAST_ACTIVE_AT" ? (
                    <span className="tm-sort-mark" data-compact="" aria-label={`当前按最近活动${activeDirection === "DESC" ? "从近到远" : "从早到晚"}排序`}>
                      {activeDirection === "DESC" ? <ArrowDown size={11} strokeWidth={2} aria-hidden /> : <ArrowUp size={11} strokeWidth={2} aria-hidden />}
                    </span>
                  ) : undefined}
                  sub="具体时间"
                />
              </Th>
            )}
            {activityDays30Visible && (
              <Th className="m1-act-c-days">
                <TeamTh main={`${activityDaysWindow} 天活跃天数`} sub={`共 ${activityDaysWindow} 天`} />
              </Th>
            )}
            {activityOnlineVisible && (
              <Th className="m1-act-c-online">
                <TeamTh main="在线" sub="最近登录" />
              </Th>
            )}
            {activityServiceVisible && (
              <Th className="m1-act-c-service">
                <TeamTh main="服务状态" sub="下次维护" />
              </Th>
            )}
            {activityBalanceVisible && (
              <Th align="right" className="m1-act-c-balance">
                <TeamTh align="right" main="余额" sub={currencyUnit} />
              </Th>
            )}
            {visibleDevices.map(column => (
              <Th key={column.key} align="right" className="m1-act-c-device">
                <TeamTh align="right" main={column.key === "heldDevices" ? "设备" : column.label} sub="台" />
              </Th>
            ))}
            {renderTeamExtraHeaders()}
            {activityTimesVisible && (
              <Th className="m1-act-c-times">
                <TeamTh
                  main="注册时间"
                  sortMark={query.sortKey === "REGISTERED_AT" ? (
                    <span className="tm-sort-mark" data-compact="" aria-label={`当前按注册时间${activeDirection === "DESC" ? "从近到远" : "从早到晚"}排序`}>
                      {activeDirection === "DESC" ? <ArrowDown size={11} strokeWidth={2} aria-hidden /> : <ArrowUp size={11} strokeWidth={2} aria-hidden />}
                    </span>
                  ) : undefined}
                  sub="绑定时间"
                />
              </Th>
            )}
            <Th sticky="end" align="right" className="m1-act-c-op">操作</Th>
          </Tr>
        ) : (
        <Tr>
          <Th sticky="start" className="m1-cust-c-customer">{personal ? "客户" : "客户 / 专属客服"}</Th>
          {showInviter && (
            <Th className="m1-cust-c-inviter" title="当前直接邀请人；被改过邀请人时显示的是新的上级。">
              <TeamTh main="邀请人" sub="当前直接邀请人" />
            </Th>
          )}
          {showInviteCounts && (
            isTeamLegacy ? (
              <Th align="right" className="m1-cust-th-invites">
                邀请人数<Explain label="邀请人数的说明" content={invitationCountsHeaderExplain(Boolean(openInvitees))} />
              </Th>
            ) : isTeamNoStats ? (
              <Th className="m1-cust-c-team" title={invitationCountsHeaderExplain(Boolean(openInvitees))}>
                <TeamTh main="团队" sortMark={teamColSortMark} sub="团队统计暂不可用" subTone="warn" />
              </Th>
            ) : isTeamNoAccess ? (
              <Th className="m1-cust-c-team" title={invitationCountsHeaderExplain(false)}>
                <TeamTh main="团队" sortMark={teamColSortMark} sub="直接、间接人数" />
              </Th>
            ) : (
              <Th
                className="m1-cust-c-team"
                title="按当前邀请关系统计，固定为累计 USDT，不随筛选条件变，和奖励结算记录不一定一致。直接邀请为第 1 层，间接邀请为第 2 层及以下全部；带下划线的人数可点开名单，其余团队数和金额只显示。"
              >
                <TeamTh main="团队" sortMark={teamColSortMark} sub={teamHeaderSub} subTone={teamHeaderSubTone} />
              </Th>
            )
          )}
          {renderTeamExtraHeaders()}
          {visibleDevices.map(column => <Th key={column.key} align="right" className="m1-cust-c-team-num">{column.label}</Th>)}
          <Th
            align="right"
            className="m1-cust-c-perf"
            title="这位客户自 2026-11-20 22:57 起的入金减提现（USDT），跟着客户走：转来之前在别的客服名下的也算在这里。"
          >
            <TeamTh
              align="right"
              main="累计业绩额"
              sortMark={query.sortKey === "PERFORMANCE_AMOUNT" ? (
                <span className="tm-sort-mark" data-compact="" aria-label="当前按累计业绩额从高到低排序">
                  <ArrowDown size={11} strokeWidth={2} aria-hidden />
                </span>
              ) : undefined}
              sub={isCurrentAsset ? "设备口径不取" : <span className="m1-th-lock"><Lock size={11} aria-hidden /><span>USDT · 自 2026-11-20 22:57</span></span>}
            />
          </Th>
          <Th className="m1-cust-c-first" title="客户注册以来的首充状态和来源；按当前设备口径不统计历史首充。">
            <TeamTh
              main="首充"
              sub={isCurrentAsset ? "设备口径不取" : <span className="m1-th-lock"><Calendar size={11} aria-hidden /><span>注册以来</span></span>}
            />
          </Th>
          <Th className="m1-cust-c-status">
            <TeamTh
              main="服务状态 / 最近活动"
              sortMark={query.sortKey === "LAST_ACTIVE_AT" ? (
                <span className="tm-sort-mark" data-compact="" aria-label={`当前按最近活动${activeDirection === "DESC" ? "从近到远" : "从早到晚"}排序`}>
                  {activeDirection === "DESC" ? <ArrowDown size={11} strokeWidth={2} aria-hidden /> : <ArrowUp size={11} strokeWidth={2} aria-hidden />}
                </span>
              ) : undefined}
              sub={<span className="m1-th-lock"><Calendar size={11} aria-hidden /><span>{activityDays ? `活跃按近 ${activityDays} 天` : "活跃按当前统计期"}</span></span>}
            />
          </Th>
          <Th sticky="end" className="m1-cust-c-op">操作</Th>
        </Tr>
        )}
      </thead>
      <tbody>
        {loading && !data && (
          <>
            {!records.length && <TableLoading columns={visibleColumnCount} rows={5} />}
            <tr className="m1-load-tr">
              <td colSpan={visibleColumnCount}>
                <div className="m1-load-line" role="status">
                  <RefreshCw size={14} className="m1-spin" aria-hidden />
                  <span>正在加载客户统计…</span>
                  <Button type="button" size="sm" onClick={onCancel}>取消</Button>
                </div>
              </td>
            </tr>
          </>
        )}
        {loading && !data ? null : error ? (
          <TableMessage columns={visibleColumnCount} role="alert">
            <BlockState
              state="error"
              title="客户统计加载失败"
              detail={error}
              onRetry={onRetry}
              retryLabel={error.includes("第一页") ? "从第一页重新加载" : "重试"}
            />
          </TableMessage>
        ) : cancelled ? (
          <TableMessage columns={visibleColumnCount} role="status">
            <div className="m1-load-line m1-load-center">
              <span>已取消加载，筛选条件不变。</span>
              <Button type="button" size="sm" onClick={onRetry}>重试</Button>
            </div>
          </TableMessage>
        ) : waitingForGroup ? (
          <TableMessage columns={visibleColumnCount} role="status">
            <BlockState state="empty" title="原组已不在当前负责范围，请在上方「负责组」重新选择。" />
          </TableMessage>
        ) : records.length === 0 ? (
          <TableMessage columns={visibleColumnCount} role="status">
            <BlockState
              state="empty"
              title={
                data?.total === null
                  ? "还没数到记录，总数还在统计。"
                  : canClearFilters
                    ? "没有符合条件的客户。"
                    : "当前筛选下没有记录。"
              }
              onRetry={data?.total !== null && canClearFilters ? onClearFilters : undefined}
              retryLabel={data?.total !== null && canClearFilters ? "清除筛选" : undefined}
            />
          </TableMessage>
        ) : records.map(row => {
          const [status, statusTone] = serviceTag(row.task);
          const checking = session?.checkingId === row.customerId;
          const rowName = name(row);
          const invView = team?.mode === "PUBLISHED"
            ? invitationCountsView(teamInvitationCounts(row.teamStats))
            : countsCellFromSupportView(supportCountsView(row.invitations), row.invitations.reasons);
          const openMembers = openInvitees && ((relation: TeamRelation, trigger: HTMLButtonElement) => {
            if (team?.mode === "PUBLISHED") {
              const directCount = row.teamStats?.direct.count ?? 0;
              const indirectCount = row.teamStats?.indirect.count ?? 0;
              const totalCount = row.teamStats?.total.count ?? 0;
              const targetCount = relation === "ALL" ? totalCount : relation === "DIRECT" ? directCount : indirectCount;
              if (!targetCount) return;
              openInvitees({
                relation,
                subject: {
                  team,
                  targetId: row.customerId,
                  name: rowName,
                  userNo: row.customerNo ?? m1CustomerCode(row.customerId),
                  directCount,
                  indirectCount,
                },
              }, trigger);
              return;
            }
            if (invView.kind !== "ready" || !(relation === "DIRECT" ? invView.direct : invView.indirect)) return;
            openInvitees({
              relation,
              subject: {
                team,
                targetId: row.customerId,
                name: rowName,
                userNo: row.customerNo ?? m1CustomerCode(row.customerId),
                directCount: invView.direct,
                indirectCount: invView.indirect,
              },
            }, trigger);
          });
          const teamRow = { teamStatus: row.teamStatus, teamStats: row.teamStats };
          if (isActivityLayout) {
            const rowCode = m1CustomerCode(row.customerId);
            const rawLevel = row.level ? nexGridBrandText(row.level.trim()) : "";
            const isZeroLevel = /^v?0$/i.test(rawLevel);
            const daysAgo = activityDaysAgo(row.activity.lastEffectiveAt);
            const b352 = readCustomerActivityB352(row);
            const actTag = activityServiceTag(row.task);
            const nextDue = row.task.status === "UNAVAILABLE" ? { label: "—" } : formatNextDueShort(row.task.nextDueAt);
            const actDaysWindow = b352?.activeWindowDays ?? activityDaysWindow;
            return (
              <Tr key={row.customerId} inert={loading} selected={selectedInviteesId === row.customerId}>
                <Td sticky="start" className="m1-act-c-customer">
                  <div className="m1-act-who" title={`${rowName} · ${rowCode}`}>
                    <SupportAvatar name={rowName} path={row.avatar ?? undefined} size={30} readOnly />
                    <div className="m1-act-two">
                      <span className="m1-act-ln1">
                        <button type="button" className="m1-act-nm" title={`${rowName}：查看资料与记录`} onClick={() => openProfile(row.customerId)}>
                          <span>{rowName}</span>
                        </button>
                        {rawLevel && <span className={isZeroLevel ? "m1-act-lv is-zero" : "m1-act-lv"}>{rawLevel}</span>}
                      </span>
                      <span className="m1-act-sub m-user-code">{rowCode}</span>
                    </div>
                  </div>
                </Td>
                <Td className="m1-act-c-advisor">
                  <ActivityAdvisorCell row={row} groups={groups} />
                </Td>
                {activityLastVisible && (
                  <Td className="m1-act-c-last">
                    {row.activity.lastEffectiveAt ? (
                      <div className="m1-act-two">
                        {M1_ACTIVITY_B352_ENABLED && b352?.dormant && daysAgo !== null && daysAgo > 0 ? (
                          <span>
                            <span className="m1-act-tag is-warn">
                              <Moon size={11} strokeWidth={2} aria-hidden />
                              <span>{daysAgo} 天没来</span>
                            </span>
                          </span>
                        ) : (
                          <span className="m1-act-strong">{daysAgo === 0 ? "今天" : daysAgo !== null ? `${daysAgo} 天前` : "活动记录"}</span>
                        )}
                        <span className="m1-act-sub"><ListTime value={row.activity.lastEffectiveAt} /></span>
                      </div>
                    ) : row.activity.state === "UNKNOWN" || row.activity.status !== "AVAILABLE" ? (
                      <div className="m1-act-two">
                        <TeamDash reason="活动记录暂时无法确认" />
                        <span className="m1-act-sub">—</span>
                      </div>
                    ) : (
                      <span className="m1-act-muted">还没有活动</span>
                    )}
                  </Td>
                )}
                {activityDays30Visible && (
                  <Td className="m1-act-c-days">
                    {b352 && b352.activeDays != null ? (
                      b352.activeDays === 0 ? (
                        <span className="m1-act-zero" title={b352.activeDaysCoverage === "PARTIAL" ? "采集覆盖不全，已记录 0 天" : undefined}>0 天</span>
                      ) : (
                        <div className="m1-act-days" title={b352.activeDaysCoverage === "PARTIAL" ? `采集覆盖不全，已记录 ${b352.activeDays} 天` : `近 ${actDaysWindow} 天内活跃 ${b352.activeDays} 天`}>
                          <span className="m1-act-days-num">
                            <span className="m1-act-val">{fmtNum(b352.activeDays)}</span>
                            <span className="m1-act-unit">天</span>
                          </span>
                          <span className="m1-act-tk" aria-hidden="true">
                            <i style={{ width: `${Math.min(100, Math.max(4, (b352.activeDays / Math.max(1, actDaysWindow)) * 100))}%` }} />
                          </span>
                        </div>
                      )
                    ) : (
                      <TeamDash reason={b352?.activeDaysCoverage === "FAILED" ? "活跃天数读取失败" : "活跃天数暂时无法确认"} />
                    )}
                  </Td>
                )}
                {activityOnlineVisible && (
                  <Td className="m1-act-c-online">
                    {b352?.onlineState === "ONLINE" ? (
                      <div className="m1-act-two">
                        <span className="m1-act-ln1"><span className="m1-act-dot is-on" aria-hidden="true" /><span className="m1-act-online">在线</span></span>
                        <span className="m1-act-sub"><ListTime value={b352.lastLoginAt ?? null} /></span>
                      </div>
                    ) : b352?.onlineState === "OFFLINE" ? (
                      <div className="m1-act-two">
                        <span className="m1-act-ln1"><span className="m1-act-dot is-off" aria-hidden="true" /><span className="m1-act-offline">离线</span></span>
                        <span className="m1-act-sub">{b352.everLoggedIn === false ? "未登录" : <ListTime value={b352.lastLoginAt ?? null} />}</span>
                      </div>
                    ) : (
                      <div className="m1-act-two">
                        <span className="m1-act-ln1"><span className="m1-act-dot is-unk" aria-hidden="true" /><span className="m1-act-muted">未知</span></span>
                        <span className="m1-act-sub">{b352?.onlineState === "FAILED" ? "读取失败" : "—"}</span>
                      </div>
                    )}
                  </Td>
                )}
                {activityServiceVisible && (
                  <Td className="m1-act-c-service">
                    <div className="m1-act-two">
                      <span>
                        <span className={`m1-act-tag is-${actTag.tone}`}>
                          {actTag.replyIcon && <MessageSquare size={11} strokeWidth={2} aria-hidden />}
                          <span>{actTag.label}</span>
                        </span>
                      </span>
                      <span className="m1-act-sub" title={nextDue.title}>{nextDue.label}</span>
                    </div>
                  </Td>
                )}
                {activityBalanceVisible && (
                  <Td align="right" className="m1-act-c-balance">{activityBalanceCell(row, currency)}</Td>
                )}
                {visibleDevices.map(column => (
                  <Td key={column.key} align="right" className="m1-act-c-device">{activityDeviceCell(column.key, row)}</Td>
                ))}
                {renderTeamExtraCells(teamRow)}
                {activityTimesVisible && (
                  <Td className="m1-act-c-times">
                    <div className="m1-act-two">
                      <span className="m1-act-time-main"><ListTime value={row.registeredAt} /></span>
                      <span className="m1-act-sub"><ListTime value={row.assignedAt} /></span>
                    </div>
                  </Td>
                )}
                <Td sticky="end" align="right" className="m1-act-c-op">
                  {session && row.category === "BOUND" ? (
                    <Button size="sm" loading={checking} disabledReason={session.blocked} onClick={() => session.start(row)}>发起会话</Button>
                  ) : (
                    <Button size="sm" onClick={() => openProfile(row.customerId)}>查看资料</Button>
                  )}
                </Td>
              </Tr>
            );
          }
          const activityText = row.activity.state === "ACTIVE" ? "本统计期活跃" : row.activity.state === "INACTIVE" ? "本统计期未活跃" : "活动未知";
          return (
            <Tr key={row.customerId} inert={loading} selected={selectedInviteesId === row.customerId}>
              <Td sticky="start" className="m1-cust-c-customer">
                {(() => {
                  const rowCode = m1CustomerCode(row.customerId);
                  const ownerFallback = row.owner.agentName || (row.category === "PENDING" ? "无专属客服" : "归属未知");
                  return (
                    <div className="sa-identity" title={!personal && row.owner.agentIdentity ? `${rowName} · ${rowCode} · ${adminIdentityFullText(row.owner.agentIdentity)}` : `${rowName} · ${rowCode}`}>
                      <SupportAvatar name={rowName} path={row.avatar ?? undefined} />
                      {!personal && row.owner.agentIdentity ? (
                        <Cell
                          full={!row.owner.agentIdentity.alias}
                          title={`${rowName} · ${rowCode} · ${adminIdentityFullText(row.owner.agentIdentity)}`}
                          main={<Button variant="ghost" size="sm" title={`${rowName}：查看资料与记录`} onClick={() => openProfile(row.customerId)}>{rowName}</Button>}
                          sub={
                            <span className="m1-cust-owner-line">
                              <span className="m-user-code">{rowCode}</span>
                              <span className="m1-cust-owner-sep">{"\u00a0·\u00a0"}</span>
                              <AdminIdentityInline identity={row.owner.agentIdentity} fallback={ownerFallback} clip wrap={false} showTitle={false} />
                            </span>
                          }
                        />
                      ) : (
                        <div>
                          <Button variant="ghost" size="sm" title={`${rowName}：查看资料与记录`} onClick={() => openProfile(row.customerId)}>{rowName}</Button>
                          <span className="rd-note">
                            <span className="m-user-code">{rowCode}</span>
                            {personal ? "" : ` · ${ownerFallback}`}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </Td>
              {showInviter && <Td className="m1-cust-c-inviter"><InviterCell view={inviterView(row.inviter)} /></Td>}
              {showInviteCounts && (
                isTeamLegacy ? (
                  <Td align="right" className="m1-cust-td-invites">
                    <InvitationCountsCell view={invView} subjectName={rowName} triggerKey={row.customerId} onOpen={openMembers} />
                  </Td>
                ) : isTeamNoStats ? (
                  <Td className="m1-cust-c-team">
                    <TeamNoStatsCell view={invView} subjectName={rowName} triggerKey={row.customerId} onOpen={openMembers} />
                  </Td>
                ) : isTeamNoAccess ? (
                  <Td className="m1-cust-c-team">
                    <TeamNoStatsCell view={invView} subjectName={rowName} />
                  </Td>
                ) : (
                  <Td className="m1-cust-c-team">
                    <TeamListCell
                      row={teamRow}
                      canReadList={Boolean(openInvitees)}
                      subjectName={rowName}
                      triggerKey={row.customerId}
                      activeSort={activeTeamListSort}
                      teamWindow={activeTeamWindow}
                      showGrowth={!!query.teamWindow}
                      onOpen={openMembers}
                      onOpenRecent={openInvitees ? (target, count, trigger) => {
                        const next = recentMembersView(target, count, activeTeamWindow, !!query.teamWindow && Boolean(openInvitees));
                        if (!next) return;
                        openInvitees({
                          relation: next.relation,
                          initialViewState: next,
                          subject: {
                            team,
                            targetId: row.customerId,
                            name: rowName,
                            userNo: row.customerNo ?? m1CustomerCode(row.customerId),
                            directCount: invView.kind === "ready" ? invView.direct : null,
                            indirectCount: invView.kind === "ready" ? invView.indirect : null,
                          },
                        }, trigger);
                      } : undefined}
                    />
                  </Td>
                )
              )}
              {renderTeamExtraCells(teamRow)}
              {visibleDevices.map(column => <Td key={column.key} align="right" className="m1-cust-c-team-num">{deviceCell(column.key, row.deviceCounts)}</Td>)}
              <Td align="right" className="m1-cust-c-perf">
                {isCurrentAsset ? (
                  <TeamDash reason="按当前设备口径不统计历史累计业绩额，切回「按现在的客户」或「按发生时归属」可看。" />
                ) : (
                  <PerfAmount value={perf.customers[row.customerId]} label="累计业绩额" fixedDecimals={2} onClick={() => openProfile(row.customerId)} />
                )}
              </Td>
              <Td className="m1-cust-c-first">
                {isCurrentAsset ? (
                  <TeamDash reason="按当前设备口径不统计历史首充，切回「按现在的客户」或「按发生时归属」可看。" />
                ) : row.first.state === "CONFIRMED" ? (
                  <Cell main={<StatusTag tone="ok">有</StatusTag>} sub={row.first.kind ? row.first.kind === "DEPOSIT" ? "充值" : "购机" : "来源未知"} />
                ) : row.first.state === "NONE" ? (
                  <span className="rd-weak">无</span>
                ) : (
                  <span className="sa-nowrap" title="首充历史尚未同步">历史未同步</span>
                )}
              </Td>
              <Td className="m1-cust-c-status">
                <Cell
                  main={<StatusTag tone={statusTone}>{status}</StatusTag>}
                  sub={
                    <span className="m1-act-line" title={activityText}>
                      {row.activity.state === "ACTIVE" ? (
                        <span className="m1-ld is-on" aria-hidden="true" />
                      ) : row.activity.state === "INACTIVE" ? (
                        <span className="m1-ld is-off" aria-hidden="true" />
                      ) : null}
                      <span className="sa-nowrap"><ListTime value={row.activity.lastEffectiveAt} /></span>
                      {row.activity.state !== "ACTIVE" && row.activity.state !== "INACTIVE" ? (
                        <span> · 活动未知</span>
                      ) : (
                        <span className="sr-only"> · {activityText}</span>
                      )}
                    </span>
                  }
                />
              </Td>
              <Td sticky="end" className="m1-cust-c-op">
                {session && row.category === "BOUND" ? (
                  <Button size="sm" loading={checking} disabledReason={session.blocked} onClick={() => session.start(row)}>发起会话</Button>
                ) : (
                  <Button size="sm" onClick={() => openProfile(row.customerId)}>查看资料</Button>
                )}
              </Td>
            </Tr>
          );
        })}
      </tbody>
    </Table>
  );
}

function clockText(value: string | null): string {
  return value === null ? "-" : new Intl.DateTimeFormat("zh-CN", { timeZone: businessZone().zoneId, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(parseBusinessTime(value));
}
/** Design ②: someone else holds this customer; the operator can only wait or read the history. 文字照画板 4-ix-2：正文只写下一步，北京时间标一次（TX-25）。 */
function SessionBusyDialog({ customer, hold, onRead, onClose }: { customer: string; hold: SupportSessionHold; onRead?: () => void; onClose: () => void }) {
  const holder = hold.holder!, role = SUPPORT_SESSION_ROLE_LABEL[holder.role];
  return <Modal title="暂时不能发起会话" onClose={onClose} footer={<>{onRead && <Button onClick={onRead}>查看会话记录</Button>}<Button variant="primary" onClick={onClose}>知道了</Button></>}>
    <Facts><Fact k="客户">{customer}</Fact><Fact k="当前接待人"><AdminIdentityInline identity={holder.nameIdentity} fallback={holder.name} /> · {role}</Fact><Fact k="接待人最后发消息">{hold.lastSentAt ? dateText(hold.lastSentAt) : "—"}</Fact><Fact k="预计结束接待">{hold.autoEndAt ? `${dateText(hold.autoEndAt)}（${businessZone().label}）` : "—"}</Fact></Facts>
    <p>接待结束后才能发起会话，现在可以先看会话记录。</p><Fold inset title="接待规则" summary={hold.endMinutes === null ? "期限未读取" : `接待人 ${hold.endMinutes} 分钟不发消息就结束`}><p>客户发消息不延长接待；接待结束不会结束对话、不换专属客服，也不清除待回复。</p></Fold>
  </Modal>;
}

// A return visit can start a fresh period read using only the last calendar bounds.
// This optimization is only for new instances, not retained workbenches.
let overviewCalendar: { epoch: number; adminId: number; months: readonly SupportAnalyticsMonth[] } | undefined;
type EntryPeriod = { query: string; controller: AbortController; read: Promise<PromiseSettledResult<SupportAnalyticsResponse>[]> };

function readEntryPeriod(month: string, months: readonly SupportAnalyticsMonth[], parent: AbortSignal): EntryPeriod {
  const query = analyticsWireQuery({ ...initialAnalyticsQuery("ALL", month), basis: "PERIOD_EVENT" }, months);
  const controller = new AbortController();
  const signal = AbortSignal.any([parent, controller.signal]);
  return { query: JSON.stringify(query), controller, read: Promise.allSettled([analytics.query({ ...query, signal })]) };
}

type OverviewOpening = {
  epoch: number; adminId: number; controller: AbortController;
  calendar: Promise<PromiseSettledResult<Awaited<ReturnType<typeof analytics.months>>>[]>;
  scope: Promise<PromiseSettledResult<SupportAnalyticsResponse>[]>;
  period?: EntryPeriod;
};
let opening: OverviewOpening | undefined;

// A single toolbar navigation owns these reads. Do not keep results for subsequent visits.
export function beginOverviewOpening(epoch: number, navigation: AbortSignal) {
  const { session, authEpoch, isAuthenticated } = useAdminAuth.getState();
  if (navigation.aborted || !isAuthenticated || epoch !== authEpoch || !session?.supportReadModes?.includes("ALL")
    || location.pathname === "/service/overview" || (overviewCalendar?.epoch === epoch && overviewCalendar.adminId === session.adminId)) return;
  opening?.controller.abort();
  const controller = new AbortController();
  const { signal } = controller;
  const query = analyticsWireQuery(initialAnalyticsQuery("ALL"), []);
  const entry: OverviewOpening = {
    epoch, adminId: session.adminId, controller,
    calendar: Promise.allSettled([analytics.months(signal)]),
    scope: Promise.allSettled([analytics.query({ ...query, signal })]),
  };
  opening = entry;
  const discard = () => {
    if (opening !== entry) return;
    opening = undefined;
    controller.abort();
  };
  navigation.addEventListener("abort", discard, { once: true, signal });
  void entry.calendar.then(([result]) => {
    if (opening !== entry || result.status !== "fulfilled" || result.value.generation !== "READY") return;
    if (useAdminAuth.getState().authEpoch !== epoch) return discard();
    const month = analyticsBusinessMonth();
    if (result.value.months.some(row => row.month === month)) entry.period = readEntryPeriod(month, result.value.months, signal);
  });
}

export function M1AnalyticsWorkbench(props: { permission: Permission; ctx: MCtx }) {
  const session = useAdminAuth(state => state.session), epoch = useAdminAuth(state => state.authEpoch);
  // 兼任的「我的数据」从首次核对起就用本人范围，不复用管理表的查询和翻页版本。
  const params = useSearchParams();
  const personalData = props.permission === "supervisor" && params.get("view") === "my-data";
  return <ResolvedAnalyticsWorkbench key={`${adminShellSessionKey(session, epoch)}|${personalData}`} {...props} personalData={personalData} />;
}
// 分页保留总数未知、版本不可用的表现；有数据才显示，加载中保持显示但禁用（ST-13 / ST-14 / CP-36）。
function paginationFor(data: SupportAnalyticsResponse) {
  const { view, total, observedTotal, versionState, canContinue } = data;
  if (view === "OVERVIEW" || total === 0 || (!data.records.length && !canContinue)) return null;
  return { view, total, observedTotal, versionState, canContinue };
}

function AnalyticsPagination({ data, page, pageSize, sizes, loading = false, onPage, onPageSize }: {
  data: NonNullable<ReturnType<typeof paginationFor>>; page: number; pageSize: number; sizes: readonly number[];
  loading?: boolean; onPage: (number: number) => void; onPageSize: (size: number) => void;
}) {
  const label = ANALYTICS_VIEW_LABEL[data.view];
  return (
    <footer className="sa-pager" data-list-pager="" data-list-label={label}>
      <p>
        {data.total === null
          ? `第 ${page} 页 · 共 — 条（已数到 ${data.observedTotal === null ? "—" : fmtNum(data.observedTotal)} 条）`
          : `第 ${page} / ${Math.max(1, Math.ceil(data.total / pageSize))} 页 · 共 ${fmtNum(data.total)} 条`}
      </p>
      <div className="sa-pager-tools">
        {sizes.length > 1 && (
          <span className="rd-pager-size">
            <Select
              aria-label={`${label}每页条数`}
              value={String(pageSize)}
              disabled={loading}
              onChange={(value) => onPageSize(Number(value))}
              options={sizes.map((size) => ({ value: String(size), label: `${size} 条/页` }))}
            />
          </span>
        )}
        <Button size="sm" type="button" aria-label={`${label} 上一页`} disabled={loading || page <= 1 || data.versionState !== "READY"} onClick={() => onPage(page - 1)}>上一页</Button>
        <Button size="sm" type="button" aria-label={`${label} 下一页`} disabled={loading || !data.canContinue || data.versionState !== "READY"} onClick={() => onPage(page + 1)}>下一页</Button>
      </div>
    </footer>
  );
}

function ResolvedAnalyticsWorkbench({ permission, ctx, personalData }: { permission: Permission; ctx: MCtx; personalData: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const canSeeHome = useCanSeeHome();
  const home = canSeeHome && supportHomeReturnHref(searchParams.get("returnTo"));
  const fromOverview = isSupportHomeM1Entry(searchParams);
  useLayoutEffect(claimDrawerSource, []);
  const [, setRecoveryRevision] = useState(0);
  const [bulkRecovery, setBulkRecovery] = useState(false);
  const [exportScopeRevision, setExportScopeRevision] = useState(0);
  const [exportRecordsRefresh, setExportRecordsRefresh] = useState(0);
  const [exportRecordsRefreshing, setExportRecordsRefreshing] = useState(false);
  const [openedExportPorts, setOpenedExportPorts] = useState<ReturnType<typeof usePerformanceExportPorts>["ports"]>(null);
  const [eventsOpen, setEventsOpen] = useState(false);
  const [events, setEvents] = useState<Awaited<ReturnType<typeof analytics.events>> | null>(null);
  const [eventPage, setEventPage] = useState<{ number: number; size: number; version?: string }>({ number: 1, size: ANALYTICS_SIZES[0] });
  const [eventError, setEventError] = useState("");
  const eventPairRetried = useRef(false);
  const closeEvents = () => { setEventsOpen(false); setEvents(null); setEventError(""); setEventPage({ number: 1, size: ANALYTICS_SIZES[0] }); };
  const openEvents = () => { eventPairRetried.current = false; setEventError(""); setEventPage({ number: 1, size: ANALYTICS_SIZES[0] }); setEventsOpen(true); };
  useEffect(() => { const update = () => setRecoveryRevision(n => n + 1); window.addEventListener("m1-pending-changed", update); window.addEventListener("nexion-payment-security-updated", update); return () => { window.removeEventListener("m1-pending-changed", update); window.removeEventListener("nexion-payment-security-updated", update); }; }, []);
  const authSession = useAdminAuth(state => state.session);
  const canManageTodo = !personalData && permission !== "agent" && Boolean(authSession?.authorities.includes("service_m1_read"));
  const tabIds = useTabIds();
  const pendingTabFocus = useRef<M1Tab | null>(null);
  const [scope, setScope] = useState<SupportAnalyticsResponse | null>(null), [scopeError, setScopeError] = useState(""), [scopeDenied, setScopeDenied] = useState(false);
  const noStatisticsMode = authSession?.supportReadModes?.length === 0;
  const statisticsUnavailable = noStatisticsMode || scopeDenied;
  // 页头「刷新」的序号一直传下去：没读成的那个导出视图跟着重探（没有负责组的主管也一样）。
  const [exportRead, setExportRead] = useState<ExportOptionsRead>("reading");
  const { ports: exportsPorts, retryReason } = usePerformanceExportPorts(exportScopeRevision, exportRecordsRefresh, setExportRead);
  const [sectionReading, setSectionReading] = useState(false);
  const [profileReading, setProfileReading] = useState(false);
  const [scopeReading, setScopeReading] = useState(false);
  const [calendarReading, setCalendarReading] = useState(false);
  const [periodReading, setPeriodReading] = useState(false);
  const [groupsReading, setGroupsReading] = useState(false);
  const [scopeRefresh, setScopeRefresh] = useState(0);
  const teamChanged = useRef(false);
  const targetedRefresh = useRef(false);
  const [scopeRetry, setScopeRetry] = useState(0), [queryState, setQueryState] = useState(initialAnalyticsQuery("PERSONAL"));
  const [data, setData] = useState<SupportAnalyticsResponse | null>(null), [error, setError] = useState("");
  const [loading, setLoading] = useState(false), [retry, setRetry] = useState(0), [cancelled, setCancelled] = useState(false);
  const loadedStatistics = useRef<{ query: AnalyticsQueryState; sort?: TeamSort } | null>(null);
  const [pendingPager, setPendingPager] = useState<ReturnType<typeof paginationFor>>(null);
  const pager = data ? paginationFor(data) : pendingPager?.view === queryState.view ? pendingPager : null;
  const restoreExports = useRef(searchParams.get("view") === "exports");
  const [section, setSection] = useState<Section>(() => canManageTodo && searchParams.get("view") === "todo" ? "todo" : "stats");
  const todoActive = canManageTodo && section === "todo";
  const lastDataView = useRef<SupportAnalyticsView>("OVERVIEW");
  const [profileId, setProfileId] = useState<string | null>(null);
  const [invitationProjection, setInvitationProjection] = useState<boolean>();
  const authorized = canReadSupportTeam(authSession);
  const capabilities = useCapabilities("support", !noStatisticsMode && !!authSession?.authorities.includes("service_m1_read"), scopeRetry);
  const personalCapability = personalData && capabilities.data && !capabilities.retrying ? capabilityStatus("B314", capabilities.data) : undefined;
  const personalTeam = useM1Team("personal", authSession?.adminId, authorized, ctx.toast, capabilities);
  const teamList = useM1Team("analytics", authSession?.adminId, authorized, ctx.toast, capabilities);
  const { growthEnabled, growthCapability } = teamList;
  const customerQuery = effectiveTeamOrder(queryState, growthEnabled);
  const deferredSort = customerQuery.teamSort !== queryState.teamSort;
  const { waitingForOpportunity, opportunityError, capabilityFailed } = teamList.opportunityState(queryState.opportunity, queryState.bindingSource);
  const payable = queryState.opportunity === "PAYABLE_ONLY";
  const customerGrowth = queryState.view === "CUSTOMERS" && growthEnabled;
  const dropGrowth = !teamList.allowed || growthCapability === "unsupported";
  const clearGrowth = queryState.view === "CUSTOMERS" && dropGrowth && (!!queryState.teamWindow || deferredSort);
  const growthNote = growthCapability === "unsupported" ? TEAM_GROWTH_UNSUPPORTED_TABLE_NOTE
    : growthCapability === "failed" || data?.view === "CUSTOMERS" && data.records.some(row => row.teamStats?.growth === null) ? GROWTH_FAILED_REASON : undefined;
  const { inviteesView, setInviteesView } = teamList;
  const [lastCustomerTeam, setLastCustomerTeam] = useState<TeamContext | null>(null);
  const [knownCustInviter, setKnownCustInviter] = useState<boolean | null>(null);
  const [knownCustInvites, setKnownCustInvites] = useState<boolean | null>(null);
  const [freshNow, setFreshNow] = useState(() => Date.now());
  const isCustomerStatistics = queryState.view === "CUSTOMERS";
  const customerTeam: TeamContext | undefined = !teamList.allowed ? { mode: "NO_ACCESS" }
    : (data?.view === "CUSTOMERS" ? data.team : undefined) ?? lastCustomerTeam ?? undefined;
  const isCustomerTeamPublished = customerTeam?.mode === "PUBLISHED";
  const isCustomerTeamNoStats = customerTeam?.mode === "NO_STATS";
  const isCustomerTeamNoAccess = customerTeam?.mode === "NO_ACCESS" || !teamList.allowed;
  const isCustomerTeamLegacy = customerTeam?.mode === "LEGACY";
  const teamUnresolved = teamList.allowed && customerTeam === undefined;
  const isCustomerTeamShell = isCustomerTeamPublished || teamUnresolved;
  const deviceRead = useCustomerDeviceRead();
  const canRemoveDevices = deviceRead.requested && !!error && !opportunityError;
  const columnsDisabled = cancelled || (!canRemoveDevices && (teamUnresolved || loading || !!error));
  const teamControlsDisabled = !isCustomerTeamPublished || loading || !!error || cancelled;
  const canOpenInvitees = teamList.allowed && (isCustomerStatistics
    ? !!customerTeam && !isCustomerTeamNoAccess && !error && !cancelled
    : data?.team?.mode !== "NO_ACCESS");
  const customerTeamFresh = customerTeam ? teamFreshness(customerTeam, freshNow) : null;
  const inviteesTrigger = useRef<HTMLButtonElement | null>(null);
  const [agentDrawerStatus, setAgentDrawerStatus] = useState<"denied" | "missing" | null>(null);
  const [periodDetail, setPeriodDetail] = useState<SupportAnalyticsDetailView | null>(null);
  const [personalPeriodRetry, setPersonalPeriodRetry] = useState(0);
  const [fundMetric, setFundMetric] = useState<FundMetric | null>(null);
  const [monthCalendar, setMonthCalendar] = useState<SupportAnalyticsMonth[] | null>(null);
  const [calendarGeneration, setCalendarGeneration] = useState<"LEGACY" | "READY" | "UPGRADING">();
  const [calendarError, setCalendarError] = useState(""), [calendarRetry, setCalendarRetry] = useState(0);
  const [calendarDenied, setCalendarDenied] = useState(false);
  const [personalPeriod, setPersonalPeriod] = useState<SupportAnalyticsResponse | null>(null), [personalPeriodError, setPersonalPeriodError] = useState("");
  const perf = useMemo(() => analyticsPerf(data, personalPeriod), [data, personalPeriod]);
  const adminId = useAdminAuth(state => state.session?.adminId);
  const operatorName = useAdminAuth(state => state.session?.operator || state.session?.username || "本人账号");
  // 「返回负责组客户」 from M3 brings back the list view, filters and page saved when 发起会话 was clicked.
  const [savedSession] = useState(() => {
    if (typeof window === "undefined" || personalData || todoActive || fromOverview || searchParams.get("restore") !== "customers") return null;
    let saved: { adminId?: number; query?: AnalyticsQueryState; teamVersion?: string; payableVersion?: string } | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(SESSION_RETURN_KEY) ?? "null"); } catch { return null; }
    if (saved?.adminId !== adminId || saved?.query?.view !== "CUSTOMERS" || saved.query.mode !== undefined) return null;
    return saved;
  });
  const sessionReturn = savedSession?.query ?? null;
  const managementReturnQuery = useRef<AnalyticsQueryState | null>(sessionReturn);
  const keywordKey = personalData ? `nexion-m1-my-data-keyword:${adminId}` : `nexion-m1-keyword:${adminId}`;
  const managementCustomerGroup = useRef<string | null>(null);
  const [keyword, setKeyword] = useState(sessionReturn?.keyword ?? "");
  const [checkedTransfer, setCheckedTransfer] = useState<string>();
  const [transferCustomer, setTransferCustomer] = useState<string | null>(null), [transferRevision, setTransferRevision] = useState(0), [transferNotice, setTransferNotice] = useState("");
  const [sessionCheck, setSessionCheck] = useState<string | null>(null), [sessionBusy, setSessionBusy] = useState<{ row: TodoSessionTarget; hold: SupportSessionHold; onRead: () => void } | null>(null), [sessionError, setSessionError] = useState<TodoSessionTarget | null>(null);
  const [todoHoldError, setTodoHoldError] = useState<TodoHoldError | null>(null);
  const [todoRevision, setTodoRevision] = useState(0);
  const [todoRefreshSnapshot, setTodoRefreshSnapshot] = useState<{ conversations: string | undefined }>();
  const sessionController = useRef<AbortController | null>(null);
  function clearSessionFeedback() {
    sessionController.current?.abort();
    setSessionCheck(null); setSessionBusy(null); setSessionError(null); setTodoHoldError(null);
  }
  const todoRefreshTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => {
    sessionController.current?.abort();
    window.clearTimeout(todoRefreshTimer.current);
    todoRefreshTimer.current = undefined;
  }, []);
  useEffect(() => { if (!todoActive) clearSessionFeedback(); }, [queryState, section, todoActive]);
  // 9) A saved group that is no longer in this operator's scope is not widened silently.
  const [restoreNotice, setRestoreNotice] = useState("");
  const restoreNoticeActionRef = useRef<HTMLButtonElement | null>(null);
  const [restoreNoticeFocusTick, setRestoreNoticeFocusTick] = useState(0);
  const focusedNotice = useRef(0);
  const [unavailableGroupId, setUnavailableGroupId] = useState<string>();
  const waitingForGroup = unavailableGroupId !== undefined;
  useEffect(() => { if (!waitingForGroup) setRestoreNotice(""); }, [queryState.groupId, section]);
  const controllerRef = useRef<AbortController | null>(null), scopeControllerRef = useRef<AbortController | null>(null), generation = useRef(0);
  const entryStatistics = useRef<{ query: string; data: SupportAnalyticsResponse; period?: EntryPeriod } | null>(null);
  const isPersonal = scope?.scopeSummary.mode === "PERSONAL";
  const custRecords = data?.view === "CUSTOMERS" ? data.records : undefined;
  const custShowInviter = custRecords && custRecords.length > 0
    ? custRecords.some(row => row.inviter !== undefined)
    : (knownCustInviter ?? true);
  const custShowInviteCounts = custRecords && custRecords.length > 0
    ? ((customerTeam && customerTeam.mode !== "LEGACY" || invitationProjection !== false) && custRecords.some(row => row.invitations !== undefined))
    : teamUnresolved || (knownCustInvites ?? (invitationProjection !== false));
  const customerColumnDefs = useMemo<readonly TableColumn[]>(() => [
    { key: "customer", label: isPersonal ? "客户" : "客户 / 专属客服", locked: "第一列不能关" },
    ...(custShowInviter ? [{ key: "inviter", label: "邀请人", locked: "邀请关系不能关" }] : []),
    ...(custShowInviteCounts ? [{ key: "team", label: isCustomerTeamLegacy ? "邀请人数" : "团队", locked: "团队概览列不能关" }] : []),
    { key: "teamAmount", label: "团队订单额", extra: true, group: "团队" },
    { key: "directTeam", label: "直接邀请付费人数和订单额", extra: true, group: "团队" },
    { key: "indirectTeam", label: "间接邀请付费人数和订单额", extra: true, group: "团队" },
    { key: "firstSevenTeam", label: "第 1–7 层人数和订单额", extra: true, group: "团队" },
    { key: "selfPayment", label: "本人付费订单额", extra: true, group: "团队" },
    ...teamGrowthColumns(queryState.teamWindow, growthCapability, customerTeam),
    ...(!isPersonal ? deviceColumns : []),
    ...(!isPersonal ? activityColumns(M1_ACTIVITY_B352_ENABLED) : []),
    { key: "perf", label: "累计业绩额", locked: "核心业绩列不能关" },
    { key: "first", label: "首充", locked: "首充状态不能关" },
    { key: "status", label: "服务状态 / 最近活动", locked: "服务状态列不能关" },
    { key: "actions", label: "操作", locked: "操作列不能关" },
  ], [isPersonal, custShowInviter, custShowInviteCounts, isCustomerTeamLegacy, queryState.teamWindow, growthCapability, customerTeam]);
  const customerEntryPreset = !isPersonal && searchParams.get("view") === "customers" && (fromOverview || searchParams.get("preset") === "activity")
    ? searchParams.get("preset")
    : null;
  const { columns: customerColumns, controls: customerPresets, columnsReady, isActivityMode: isCustomerActivityMode } = useM1CustomerColumns(
    "m1-analytics-customers-v4", customerColumnDefs, isCustomerTeamShell && custShowInviteCounts, teamList.deviceCapability, columnsDisabled,
    customerEntryPreset);
  const waitingForColumns = isCustomerStatistics && !columnsReady;
  const includeDeviceCounts = isCustomerStatistics && visibleDeviceColumns(customerColumns).length > 0;
  const deviceReadKey = deviceRead.keyFor(includeDeviceCounts);
  useEffect(() => {
    if (!isCustomerStatistics || !isCustomerTeamPublished) return;
    const id = window.setInterval(() => setFreshNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [isCustomerStatistics, isCustomerTeamPublished]);
  const readModes = authSession?.supportReadModes;
  const canMine = permission === "supervisor" && Boolean(readModes?.includes("PERSONAL"));
  const [todoGroups, setTodoGroups] = useState<TodoOptions>({ unavailable: "" });
  const noManagedGroups = permission === "supervisor" && Array.isArray(todoGroups) && todoGroups.length === 0;
  const noScopedContent = noManagedGroups && !canMine;
  // 池和组自己读目录；无组页没有子区，进入和切回都要由外层核实目录。
  const directoryView = scope ? section : searchParams.get("view");
  const needsGroupDirectory = canManageTodo && (todoActive || permission === "supervisor" && (
    directoryView !== "pool" && directoryView !== "team" || noScopedContent || !canMine && scope?.scopeSummary.groups.length === 0
  ));
  useEffect(() => {
    setGroupsReading(needsGroupDirectory);
    if (!needsGroupDirectory) return;
    const controller = new AbortController();
    const { signal } = controller;
    void supportGroupClient.groups(signal)
      .then(groups => { if (!signal.aborted) setTodoGroups(groups.map(group => ({ value: group.id, label: group.name }))); })
      .catch(cause => { if (!signal.aborted && !isSupportSessionExpired(cause)) setTodoGroups({ unavailable: displayAdminReadError(cause) }); })
      .finally(() => { if (!signal.aborted) setGroupsReading(false); });
    return () => controller.abort();
  }, [needsGroupDirectory, scopeRetry, todoRevision]);
  const todoCount = useContext(ServicePendingCount);
  // 没有统计或负责组时，导出记录只在列表读成功后出现。
  const hasMyExports = exportsPorts?.persona.canReadMine;
  const mineTotal = exportsPorts?.persona.mineTotal;
  const exportsOnly = hasMyExports && (statisticsUnavailable ? mineTotal !== undefined : noScopedContent && mineTotal !== undefined && mineTotal !== 0);
  const exportReadFailed = statisticsUnavailable && !exportsOnly && !!hasMyExports;
  const showStatistics = Boolean(scope && !noScopedContent && section === "stats");
  const statisticsCalendar = queryState.basis === "PERIOD_EVENT" ? monthCalendar : null;
  const fundSource = useMemo<StatisticSource | null>(() => {
    if (periodDetail && personalPeriod && monthCalendar) return { kind: "fund", metric: "net", detailView: periodDetail, origin: personalPeriod,
      query: { mode: queryState.mode, view: "OVERVIEW", basis: "PERIOD_EVENT", ...analyticsMonthWindow(queryState.month, monthCalendar), currency: queryState.currency ?? "USDT" } };
    return data && fundMetric && (queryState.basis !== "PERIOD_EVENT" || statisticsCalendar)
      ? { kind: "fund", metric: fundMetric, origin: data, query: analyticsWireQuery(queryState, statisticsCalendar ?? []) } : null;
  }, [periodDetail, personalPeriod, monthCalendar, data, fundMetric, queryState, statisticsCalendar]);
  // A session hint only chooses the requested projection. The response still resolves current authority.
  const entryReadMode = personalData ? "PERSONAL" : readModes?.includes("ALL") ? "ALL" : readModes?.includes("MANAGED") ? "MANAGED" : readModes?.includes("PERSONAL") ? "PERSONAL" : "ALL";
  const showPersonalPeriod = isPersonal && showStatistics;
  const needsCalendar = showPersonalPeriod || showStatistics && queryState.basis === "PERIOD_EVENT";
  // Only overlap the default entry reads. Apply the calendar after the current scope is confirmed.
  const entryCalendar = useRef<Promise<PromiseSettledResult<Awaited<ReturnType<typeof analytics.months>>>[]> | null>(null);
  useEffect(() => { if (queryState.view !== "CUSTOMERS") lastDataView.current = queryState.view; }, [queryState.view]);
  // The 正式转绑 links from M3 land on the customer's transfer form, whichever tab this role opens on. Personal mode keeps its drawer.
  const scopeMode = scope?.scopeSummary.mode;
  const transferEntryConsumed = useRef(false);
  const pendingScope = useRef(false), pendingCalendar = useRef(false);
  const refreshFirstPage = useRef(false);
  useM1Resume(() => {
    // Reconnected effects see the retained values before React applies loading state.
    // Wait for this visit's scope/calendar rather than starting the same query twice.
    pendingScope.current = !!scope && !noStatisticsMode;
    refreshFirstPage.current = showStatistics && queryState.view === "CUSTOMERS" && queryState.pageNum === 1 && !inviteesView;
    setLoading(false); setCalendarReading(needsCalendar);
    pendingCalendar.current = needsCalendar;
    setScopeReading(pendingScope.current);
    setBulkRecovery(false); setCheckedTransfer(undefined);
    setTodoRefreshSnapshot(undefined);
    clearSessionFeedback();
    setRecoveryRevision(n => n + 1);
  });
  useEffect(() => {
    if (!scopeMode || transferEntryConsumed.current) return;
    transferEntryConsumed.current = true;
    const url = new URL(window.location.href), customerId = url.searchParams.get("customerId");
    if (url.searchParams.get("action") !== "transfer") return;
    url.searchParams.delete("action");
    if (scopeMode !== "PERSONAL" && customerId && /^[1-9]\d*$/.test(customerId)) {
      setTransferCustomer(customerId);
      url.searchParams.delete("customerId");
    }
    window.history.replaceState(null, "", url);
  }, [scopeMode]);
  useEffect(() => {
    const controller = new AbortController();
    setPeriodReading(false);
    if (!showPersonalPeriod || !scope || !monthCalendar?.some(month => month.month === queryState.month)) return;
    if (pendingScope.current || pendingCalendar.current || scopeError || calendarError) return;
    setPeriodReading(true); setPersonalPeriodError("");
    void analytics.query({ mode: queryState.mode, view: "OVERVIEW", basis: "PERIOD_EVENT", ...analyticsMonthWindow(queryState.month, monthCalendar), currency: queryState.currency ?? "USDT", pageSize: 1, signal: controller.signal }, scope.generation)
      .then(next => {
        if (controller.signal.aborted) return;
        if (next.scopeSummary.mode !== "PERSONAL") { setScope(null); setScopeRetry(n => n + 1); return; }
        setPersonalPeriod(next);
      })
      .catch(cause => {
        if (controller.signal.aborted || isSupportSessionExpired(cause)) return;
        closeEvents(); setPeriodDetail(null);
        if (cause instanceof SupportClientError && analyticsResponseStatus(cause) === 403) { setScope(null); setScopeDenied(true); }
        else {
          if (!m1MayKeep(cause)) setPersonalPeriod(null);
          setPersonalPeriodError(analyticsErrorText(cause));
        }
      }).finally(() => { if (!controller.signal.aborted) setPeriodReading(false); });
    return () => controller.abort();
  }, [showPersonalPeriod, scope, queryState.mode, queryState.month, queryState.currency, monthCalendar, personalPeriodRetry]);
  useEffect(() => {
    const controller = new AbortController();
    pendingCalendar.current = needsCalendar;
    setCalendarReading(needsCalendar); setCalendarError(""); setCalendarDenied(false);
    if (!needsCalendar) { setMonthCalendar(null); setCalendarGeneration(undefined); return; }
    const pending = entryCalendar.current;
    entryCalendar.current = null;
    if (!pending && entryStatistics.current?.period) {
      entryStatistics.current.period.controller.abort();
      entryStatistics.current = null;
    }
    const calendar = pending ? pending.then(([result]) => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    }) : analytics.months(controller.signal);
    void calendar.then(({ months, generation }) => {
      if (controller.signal.aborted) return;
      if (adminId && scope?.scopeSummary.mode === "ALL" && generation === "READY") {
        overviewCalendar = { epoch: useAdminAuth.getState().authEpoch, adminId, months };
      }
      pendingCalendar.current = false;
      setMonthCalendar(months); setCalendarGeneration(generation);
      if (months[0]) setQueryState(previous => months.some(month => month.month === previous.month) ? previous : changeAnalyticsQuery(previous, { month: months[0].month }));
    })
      .catch(cause => {
        if (controller.signal.aborted || isSupportSessionExpired(cause)) return;
        entryStatistics.current?.period?.controller.abort();
        entryStatistics.current = null;
        closeEvents(); setPeriodDetail(null); setFundMetric(null);
        if (queryState.view === "FINANCE") { setData(null); setProfileId(null); }
        if (!m1MayKeep(cause)) {
          setMonthCalendar(null); setCalendarGeneration(undefined); setPersonalPeriod(null);
          if (queryState.basis === "PERIOD_EVENT") { setData(null); setProfileId(null); }
        }
        if (cause instanceof SupportClientError && analyticsResponseStatus(cause) === 403) setCalendarDenied(true);
        else setCalendarError(analyticsErrorText(cause));
      }).finally(() => { if (!controller.signal.aborted) setCalendarReading(false); });
    return () => controller.abort();
  }, [needsCalendar, scopeRetry, calendarRetry]);
  useEffect(() => {
    if (noStatisticsMode) return;
    if (personalData && !canMine) { setScopeDenied(true); return; }
    if (personalData && !personalCapability) return;
    const rechecking = scope && !managementReturnQuery.current;
    const controller = new AbortController(); scopeControllerRef.current = controller; entryStatistics.current = null;
    pendingScope.current = true;
    setScopeReading(true); setScopeError(""); setScopeDenied(false);
    if (!rechecking) {
      setPendingPager(null); setData(null); setProfileId(null);
      if (!targetedRefresh.current) setScope(null);
    }
    targetedRefresh.current = false;
    const params = new URLSearchParams(window.location.search);
    const entryMonth = params.get("month") ?? analyticsBusinessMonth();
    const early = !rechecking && opening && !scopeRetry && !window.location.search && !managementReturnQuery.current && readModes?.includes("ALL")
      && opening.adminId === adminId && opening.epoch === useAdminAuth.getState().authEpoch ? opening : undefined;
    if (opening && opening !== early) opening.controller.abort();
    opening = undefined;
    if (early) controller.signal.addEventListener("abort", () => early.controller.abort(), { once: true });
    const overviewTab = entryReadMode === "ALL" && params.get("view") === "data"
      && params.get("dataset") === "OVERVIEW" && params.get("basis") === "PERIOD_EVENT"
      && params.get("currency") === "USDT" && !params.has("groupId") && !params.has("agentId")
      && params.getAll("month").length === 1;
    entryCalendar.current = !rechecking && !scopeRetry && (!window.location.search || overviewTab) && !managementReturnQuery.current
      && readModes?.length && entryReadMode === "ALL"
      ? early?.calendar ?? Promise.allSettled([analytics.months(controller.signal)]) : null;
    let period = early?.period;
    if (entryCalendar.current && readModes?.includes("ALL") && overviewCalendar
      && overviewCalendar.adminId === adminId && overviewCalendar.epoch === useAdminAuth.getState().authEpoch
      && overviewCalendar.months.some(row => row.month === entryMonth)) {
      period = readEntryPeriod(entryMonth, overviewCalendar.months, controller.signal);
    }
    (async () => {
      if (personalData && personalCapability !== "supported") {
        throw new AnalyticsEntryError(personalCapability === "unsupported" ? "暂未开放" : ADMIN_ERROR_MESSAGES.SUPPORT_CONTRACT_MALFORMED);
      }
      const agentId = personalData ? undefined : analyticsEntryAgent(window.location.search);
      const initial = initialAnalyticsQuery(entryReadMode);
      if (personalData) initial.mode = "PERSONAL";
      let query = analyticsWireQuery(personalData && params.get("dataset") === "DEVICES"
        ? changeAnalyticsQuery(initial, { view: "DEVICES", basis: "CURRENT_ASSET" }) : initial, []);
      // The unfiltered overview also contains the complete authorized scope.
      // Reuse it for the table only if the newly read calendar confirms the exact window.
      if (rechecking && showStatistics && entryReadMode === "ALL" && queryState.view === "OVERVIEW"
        && !queryState.groupId && !queryState.agentId && queryState.basis === "PERIOD_EVENT"
        && monthCalendar?.some(row => row.month === queryState.month)) {
        query = analyticsWireQuery(queryState, monthCalendar);
      }
      let next: SupportAnalyticsResponse;
      try {
        if (early) {
          const [result] = await early.scope;
          if (result.status === "rejected") throw result.reason;
          next = result.value;
        } else next = await analytics.query({ ...query, signal: controller.signal });
      } catch (cause) {
        // A stale seat/supervisor hint can request a projection no longer allowed to this operator.
        if (personalData || controller.signal.aborted || query.view === "OVERVIEW" || !(cause instanceof SupportClientError) || cause.status !== 403) throw cause;
        query = analyticsWireQuery(initialAnalyticsQuery("ALL"), []);
        next = await analytics.query({ ...query, signal: controller.signal });
      }
      return { next, agentId, query };
    })().then(({ next, agentId, query }) => {
      if (controller.signal.aborted) return;
      pendingScope.current = false;
      entryStatistics.current = { query: JSON.stringify(query), data: next, period };
      if (rechecking) {
        if (scope.scopeSummary.mode !== next.scopeSummary.mode) {
          setScope(null); setData(null); setProfileId(null); setScopeRetry(n => n + 1);
          return;
        }
        setScope(next);
        if (queryState.groupId && !next.scopeSummary.groups.some(group => group.groupId === String(queryState.groupId))) {
          setData(null); setPendingPager(null); setProfileId(null); teamList.reset();
          setUnavailableGroupId(String(queryState.groupId));
          setRestoreNotice("原组已不在当前负责范围，请重新选择分组。");
        }
        return;
      }
      const remembered = managementReturnQuery.current;
      managementReturnQuery.current = null;
      const customerGroup = managementCustomerGroup.current;
      managementCustomerGroup.current = null;
      const params = new URLSearchParams(window.location.search);
      if (canManageTodo && params.get("view") === "todo") {
        const nextQuery = initialAnalyticsQuery(next.scopeSummary.mode);
        if (next.generation !== "LEGACY" && nextQuery.view === "OVERVIEW") nextQuery.basis = "PERIOD_EVENT";
        setScope(next);
        setQueryState(nextQuery);
        return;
      }
      const freshEntry = !remembered && isSupportHomeM1Entry(params);
      const analyticsEntry = ["my-data", "customers", "data"].includes(params.get("view") ?? "");
      if (freshEntry) {
        const order = params.getAll("opportunity").length === 1 && fixedOrderFor(params.get("opportunity"));
        if (order && order !== "PAYABLE_ONLY") {
          const list = params.get("view") === "customers" ? teamList : personalTeam;
          const version = params.get("expectedTeamVersion")?.trim();
          if (list.allowed && version) {
            list.version.current = version;
            list.known.current = true;
          }
        }
        setKeyword("");
        for (const key of ["page", "expectedVersion", "sortKey", "direction", "teamSort", "teamDirection", "teamWindow"]) params.delete(key);
      }
      if (remembered && remembered === sessionReturn && teamList.allowed
        && typeof savedSession?.teamVersion === "string" && savedSession.teamVersion.trim()) {
        teamList.version.current = savedSession.teamVersion;
        teamList.known.current = true;
      }
      const requestedGroup = personalData ? undefined : remembered ? remembered.groupId : params.get("groupId");
      const personal = next.scopeSummary.mode === "PERSONAL";
      const groupId = requestedGroup && !personal && next.scopeSummary.groups.some(group => group.groupId === String(requestedGroup)) ? requestedGroup : undefined;
      if (customerGroup && String(groupId) !== customerGroup) throw new SupportClientError(403, undefined, undefined);
      const lostGroupId = requestedGroup && groupId === undefined && (!remembered || remembered === sessionReturn) ? String(requestedGroup) : undefined;
      const restored: AnalyticsQueryState = remembered ? { ...changeAnalyticsQuery(remembered, { groupId, view: next.scopeSummary.mode === "PERSONAL" && ["OVERVIEW", "AGENTS"].includes(remembered.view) ? "CUSTOMERS" : remembered.view }), agentId: groupId === remembered.groupId ? remembered.agentId : undefined } : { ...initialAnalyticsQuery(next.scopeSummary.mode), ...(agentId === undefined ? {} : { view: "CUSTOMERS" as const, category: "BOUND" as const }) };
      if (!remembered) {
        if (freshEntry && params.get("view") === "customers" && !personal) {
          restored.view = "CUSTOMERS";
          restored.category = "BOUND";
        }
        if (next.generation !== "LEGACY" && restored.view === "OVERVIEW" && agentId === undefined) restored.basis = "PERIOD_EVENT";
        const fields = { dataset: ["OVERVIEW", "AGENTS", "CUSTOMERS", "FINANCE", "DEVICES", "ACTIVITY"], basis: BASIS_OPTIONS.map(x => x.value), currency: ["USDT", "UVT"], category: ["ALL", "BOUND", "PENDING", "ANOMALY"], firstState: FIRST_OPTIONS.map(x => x.value), filter: PERSONAL_FILTER_OPTIONS.map(x => x.value) };
        const changes: Partial<AnalyticsQueryState> = {};
        for (const [key, choices] of Object.entries(fields)) {
          if (key === "filter" && ["mine", "my-customers"].includes(params.get("view") ?? "")) continue;
          const value = params.get(key); if (!value) continue;
          if (params.getAll(key).length !== 1 || !choices.includes(value as never)) { setRestoreNotice("部分入口筛选无效，已恢复当前范围的默认条件。"); continue; }
          Object.assign(changes, { [key === "dataset" ? "view" : key]: value });
        }
        if (next.scopeSummary.mode === "PERSONAL" && (changes.view === "AGENTS" || changes.view === "OVERVIEW")) changes.view = "CUSTOMERS";
        if (personalData && changes.view === "DEVICES" && !changes.basis) changes.basis = "CURRENT_ASSET";
        if (groupId !== undefined) changes.groupId = groupId;
        const month = params.get("month"); if (month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)) changes.month = month;
        // 切组会清客服，恢复时先核对组，再还原同一组下的客服。
        Object.assign(restored, changeAnalyticsQuery(restored, changes));
        if (!lostGroupId) restored.agentId = agentId;
        if (params.get("view") === "customers" && !personal) restored.view = "CUSTOMERS";
        // 从别页带条件进入时只按入口条件查，不套用之前记住的关键词。
        if (!freshEntry && agentId === undefined && !requestedGroup && !Object.keys(changes).length) {
          try {
            const savedKeyword = sessionStorage.getItem(keywordKey);
            if (savedKeyword && savedKeyword.length <= 200) { restored.keyword = savedKeyword; setKeyword(savedKeyword); }
          } catch { /* Search remains usable without memory. */ }
        }
      }
      if (personalData) {
        restored.mode = "PERSONAL";
        restored.groupId = restored.agentId = undefined;
      }
      const bindingSource = remembered ? remembered.bindingSource : analyticsEntry ? readM1BindingSource(params) : undefined;
      restored.bindingSource = restored.view === "CUSTOMERS" && isBindingSource(bindingSource) ? bindingSource : undefined;
      if (restored.bindingSource) {
        restored.category = "BOUND";
        if (freshEntry) { restored.basis = "CURRENT_ASSET"; restored.filter = "ALL"; }
      }
      // 切视角时重置排序，恢复时按该视角实际提供的选项重新配对。
      const sortKey = remembered ? remembered.sortKey : params.get("sortKey");
      const direction = remembered ? remembered.direction : params.get("direction");
      const option = analyticsSortOptions(restored).find(item => item.value === sortKey);
      if ((sortKey === "NET_CONTRIBUTION" || sortKey === "PERFORMANCE_AMOUNT") && allowsPerformanceSort(restored, next)) {
        restored.sortKey = "PERFORMANCE_AMOUNT";
        restored.direction = "DESC";
      } else {
        if (option) restored.sortKey = option.value;
        restored.direction = (option || !sortKey && restored.view !== "CUSTOMERS") && (direction === "ASC" || direction === "DESC") ? direction : undefined;
      }
      const recent = restored.view === "CUSTOMERS" && !dropGrowth;
      const order = readTeamOrder(remembered ? new URLSearchParams({
        teamSort: remembered.teamSort ?? "", teamDirection: remembered.teamDirection ?? "ASC", teamWindow: remembered.teamWindow ?? "",
        opportunity: remembered.opportunity ? fixedOrders[remembered.opportunity]?.key ?? "" : "",
      }) : analyticsEntry ? params : new URLSearchParams(), "analytics", recent);
      restored.teamWindow = order.teamWindow;
      restored.opportunity = restored.view === "CUSTOMERS" ? order.opportunity : undefined;
      if (restored.opportunity) {
        restored.category = "BOUND";
        if (freshEntry) restored.basis = "CURRENT_ASSET";
        restored.sortKey = restored.direction = restored.teamSort = restored.teamDirection = undefined;
      } else if (teamList.allowed && restored.view === "CUSTOMERS" && order.teamSort) {
        Object.assign(restored, order, { sortKey: undefined, direction: undefined });
      } else {
        restored.teamSort = restored.teamDirection = undefined;
      }
      const fields = analyticsFields(restored);
      if (remembered === sessionReturn && sessionReturn && sessionReturn.pageNum > 1 && sessionReturn.expectedVersion) {
        const saved = analyticsFields(sessionReturn);
        saved.teamWindow = recent && sessionReturn.view === "CUSTOMERS" ? sessionReturn.teamWindow ?? DEFAULT_TEAM_WINDOW : undefined;
        if (Object.entries(fields).every(([key, value]) => saved[key as keyof typeof saved] === value)) {
          Object.assign(restored, { pageNum: sessionReturn.pageNum, expectedVersion: sessionReturn.expectedVersion });
          if (restored.opportunity === "PAYABLE_ONLY" && typeof savedSession?.payableVersion === "string"
            && /^[0-9a-f]{64}$/.test(savedSession.payableVersion)) teamList.payableVersion.current = savedSession.payableVersion;
        }
      }
      if (!remembered && !lostGroupId && restored.view !== "OVERVIEW" && analyticsEntry) {
        restored.pageSize = ANALYTICS_SIZES.find(size => String(size) === params.get("pageSize")) ?? ANALYTICS_SIZES[0];
        // 分析表第二页起必须携带同一份查询版本，失效时沿用 409 的回首页处理。
        const page = Number(params.get("page")), version = params.get("expectedVersion");
        const sameQuery = Object.entries({ ...fields, pageSize: restored.pageSize }).every(([key, value]) => {
          if (key === "teamWindow") return value === (recent ? readTeamWindow(params) : undefined);
          return value === undefined ? !params.has(key) : params.getAll(key).length === 1 && params.get(key) === String(value);
        });
        const validVersion = version && /^saq-v1:[0-9a-f]{64}$/.test(version) ? version : undefined;
        if (Number.isSafeInteger(page) && page > 1 && (!personalData || params.get("mode") === "PERSONAL") && (sameQuery && validVersion
          || restored.view === "CUSTOMERS" && (!params.has("teamSort") || restored.teamSort))) {
          restored.pageNum = page;
          restored.expectedVersion = sameQuery ? validVersion : undefined;
        }
      }
      if (!remembered && !lostGroupId && !freshEntry) {
        if (["mine", "my-customers"].includes(params.get("view") ?? "")) personalTeam.restore();
        else if (analyticsEntry && restored.view === "CUSTOMERS") {
          const originalKeyword = teamList.restore();
          if (originalKeyword !== undefined) {
            restored.keyword = originalKeyword || undefined;
            setKeyword(originalKeyword);
          }
        }
      }
      if (lostGroupId !== undefined) {
        setUnavailableGroupId(lostGroupId);
        setRestoreNotice("原组已不在当前负责范围，请重新选择分组。");
      }
      if (params.get("restore") === "customers") {
        const url = new URL(window.location.href);
        url.searchParams.delete("restore");
        if (lostGroupId !== undefined) url.searchParams.set("groupId", lostGroupId);
        window.history.replaceState(null, "", url);
        try { sessionStorage.removeItem(SESSION_RETURN_KEY); } catch { /* nothing left to clear */ }
      }
      if (agentId !== undefined) setSection("stats");
      else if (!remembered) {
        const tab = entryTab(personal, next.scopeSummary.mode === "MANAGED" && Boolean(readModes?.includes("PERSONAL")), params.get("view"));
        setSection(personal ? tab === "my-data" ? "stats" : tab === "exports" ? "exports" : "personal" : tab === "data" || tab === "customers" ? "stats" : tab as Section);
      } else setSection(current => current === "exports" || personal === (current === "personal") || current === "stats" ? current : personal ? "personal" : "stats");
      if (scopeRetry > 0 && next.scopeSummary.mode === "MANAGED" && next.scopeSummary.groups.length === 0 && !readModes?.includes("PERSONAL")) {
        setExportScopeRevision(revision => revision + 1);
      }
      if (!personal && restored.basis !== "PERIOD_EVENT") entryCalendar.current = null;
      setScope(next); setQueryState(restored);
    }).catch(cause => {
      if (controller.signal.aborted || isSupportSessionExpired(cause)) return;
      period?.controller.abort();
      closeEvents(); setPeriodDetail(null); setFundMetric(null);
      if (rechecking && m1MayKeep(cause)) {
        if (queryState.view === "FINANCE") { setData(null); setProfileId(null); }
        setScopeError(analyticsErrorText(cause)); setLoading(false); return;
      }
      setScope(null); setData(null); setProfileId(null); setPersonalPeriod(null);
      // 兼任的本人名单独立读取，不依赖负责组的客户统计可用。
      if (canMine && new URLSearchParams(window.location.search).get("view") === "mine") setSection("mine");
      if (cause instanceof SupportClientError && analyticsResponseStatus(cause) === 403) {
        setScopeDenied(true);
        if (personalData) announcePermissionDenied({ silent: true });
      } else setScopeError(analyticsErrorText(cause));
    }).finally(() => { if (!controller.signal.aborted) setScopeReading(false); });
    return () => controller.abort();
  }, [scopeRetry, scopeRefresh, entryReadMode, personalData, personalCapability, noStatisticsMode, canManageTodo, canMine, authorized]);
  useEffect(() => {
    const invalidate = (event: Event) => {
      if (todoActive) { clearSessionFeedback(); setTodoRevision(n => n + 1); }
      else refreshScope(true, Boolean((event as CustomEvent<{ customerId?: string }>).detail?.customerId));
    };
    window.addEventListener("support-scope-invalidated", invalidate);
    return () => window.removeEventListener("support-scope-invalidated", invalidate);
  }, [queryState, todoActive]);
  // 复核时原组也失效：两句并成一条，保留重新选组的说明。
  const setMissingNotice = useCallback((text: string) => setRestoreNotice(prev => prev && prev !== text ? text + prev : text), []);
  const rememberMissingCustomer = useMissingCustomerNotice("analytics", showStatistics && isCustomerStatistics,
    "客户不在你的范围，名单已关闭。", setMissingNotice, setRestoreNoticeFocusTick);
  function onTeamFailure(failure: TeamFailure) {
    if (failure.kind === "out-of-scope") {
      teamList.reset();
      setData(null); setPendingPager(null);
      rememberMissingCustomer();
      return;
    }
    if (teamForbidden(failure)) {
      teamList.reset(true);
      setLastCustomerTeam({ mode: "NO_ACCESS" });
      setRestoreNotice("无权查看团队统计，已关闭名单并收回团队扩展列和新增团队排序。");
      setRestoreNoticeFocusTick(n => n + 1);
      change({ teamSort: undefined, teamDirection: undefined, teamWindow: undefined }, true);
    } else if (failure.kind === "changed") {
      teamList.restart(true);
      setLastCustomerTeam(null);
      change({}, true);
    }
  }
  useEffect(() => {
    if (restoreNoticeFocusTick === 0 || restoreNoticeFocusTick === focusedNotice.current) return;
    focusedNotice.current = restoreNoticeFocusTick;
    const focusFallback = () => {
      const target = inviteesTrigger.current?.isConnected
        ? inviteesTrigger.current
        : restoreNoticeActionRef.current;
      target?.focus();
    };
    focusFallback();
    const frame = window.requestAnimationFrame(focusFallback);
    return () => window.cancelAnimationFrame(frame);
  }, [restoreNoticeFocusTick]);
  useLayoutEffect(() => {
    if (!showStatistics || waitingForGroup) {
      entryStatistics.current?.period?.controller.abort();
      entryStatistics.current = null;
      if (loadedStatistics.current) {
        loadedStatistics.current = null;
        setData(null);
      }
      setLoading(false);
      return;
    }
    if (pendingScope.current || scopeError || queryState.basis === "PERIOD_EVENT" && (pendingCalendar.current || !statisticsCalendar?.some(month => month.month === queryState.month))) {
      setLoading(false);
      return;
    }
    if (clearGrowth) {
      if (deferredSort) teamList.returnedQuery.current = undefined;
      setQueryState(deferredSort ? changeAnalyticsQuery(customerQuery, {}) : customerQuery);
      return;
    }
    const current = ++generation.current, controller = new AbortController(); controllerRef.current = controller;
    // 提示中的刷新只递增 retry。条件或页码改变后不能沿用之前的行。
    const sameQuery = loadedStatistics.current?.query === queryState && loadedStatistics.current.sort === customerQuery.teamSort;
    if (!sameQuery) { setData(null); setProfileId(null); }
    setError(""); setLoading(true); setCancelled(false);
    if (waitingForColumns || waitingForOpportunity) return () => controller.abort();
    let bootstrapPage = false;
    const freshTeam = sameQuery && refreshFirstPage.current && !queryState.expectedVersion && !teamList.returnedQuery.current;
    refreshFirstPage.current = false;
    (async () => {
      const query = analyticsWireQuery(queryState, statisticsCalendar ?? []);
      const entry = entryStatistics.current;
      entryStatistics.current = null;
      if (entry?.period) {
        const period = entry.period;
        if (scope?.scopeSummary.mode === "ALL" && scope.generation === "READY" && calendarGeneration === "READY"
          && period.query === JSON.stringify(query)) {
          controller.signal.addEventListener("abort", () => period.controller.abort(), { once: true });
          const [result] = await period.read;
          if (result.status === "rejected") throw result.reason;
          if (result.value.generation === scope.generation) return result.value;
        }
        period.controller.abort();
      }
      // 范围探测永远走原接口，不能充当带团队统计的客户表结果。
      if (query.view === "CUSTOMERS") {
        if (opportunityError) throw new AnalyticsEntryError(opportunityError);
        deviceRead.start(includeDeviceCounts);
        const read = (pageNum: number, expectedVersion?: string, expectedTeamVersion?: string) =>
          analytics.teamCustomers({ ...query, pageNum, expectedVersion, signal: controller.signal },
            { ...(teamList.allowed && { teamSort: customerQuery.teamSort, teamDirection: customerQuery.teamDirection,
                teamWindow: customerQuery.teamWindow, growthCapability, expectedTeamVersion }),
              includeDeviceCounts, bindingSource: queryState.bindingSource, opportunity: queryState.opportunity, expectedPayableVersion: payable && (pageNum > 1 || expectedVersion) ? teamList.payableVersion.current : undefined }, scope?.generation);
        // 近期排序也参与查询签名。临时的默认顺序不能借用原签名，续页用它自己的第一页取版。
        if (deferredSort) {
          const first = await read(1, undefined, teamList.version.current);
          controller.signal.throwIfAborted();
          if (queryState.pageNum === 1) return first;
          if (!first.queryVersion || !first.canContinue || first.team?.mode !== "PUBLISHED") {
            bootstrapPage = true;
            return first;
          }
          return read(queryState.pageNum, first.queryVersion, first.team.teamVersion);
        }
        const version = query.expectedVersion ?? teamList.returnedQuery.current;
        // A return to page one starts a new publication. Only continuations and
        // open team drawers need to pin the old team version (ST-11).
        if (queryState.pageNum === 1 && (payable || queryState.bindingSource) && !version && (freshTeam || !teamList.version.current)) {
          return readSupportFirstPage(() => read(1), controller.signal);
        }
        if (queryState.pageNum === 1 || version && teamList.known.current && (!payable || teamList.payableVersion.current)) {
          return read(queryState.pageNum, version, freshTeam ? undefined : teamList.version.current);
        }
        // 直达续页先取得同一查询的统计、团队和订单版本，再读取目标页。
        bootstrapPage = true;
        return read(1, version, teamList.version.current);
      }
      // Reuse only this visit's just-authorized response for an identical query.
      return entry?.query === JSON.stringify(query) ? entry.data : analytics.query({ ...query, signal: controller.signal }, scope?.generation);
    })().then(next => {
      if (controller.signal.aborted || current !== generation.current) return;
      if (next.scopeSummary.mode !== scope?.scopeSummary.mode) { setScope(null); setScopeRetry(n => n + 1); return; }
      if (next.team) {
        teamList.payableVersion.current = next.payableVersion;
        if (next.view === "CUSTOMERS") {
          setLastCustomerTeam(next.team);
          setFreshNow(Date.now());
        }
        const lostTeam = next.team.mode === "NO_ACCESS" && teamList.allowed;
        if (lostTeam && teamList.version.current) announcePermissionDenied({ silent: true });
        if (lostTeam || next.team.mode !== "PUBLISHED" && queryState.teamSort) {
          teamList.reset(lostTeam);
          setData(null); setPendingPager(null);
          setQueryState(previous => changeAnalyticsQuery(previous, { teamSort: undefined, teamDirection: undefined,
            teamWindow: lostTeam ? undefined : previous.teamWindow }));
          return;
        }
        if (freshTeam && next.team.mode === "PUBLISHED" && teamList.version.current && teamList.version.current !== next.team.teamVersion) teamList.changing.current = true;
        teamList.accept(next.team, id => {
          if (next.view !== "CUSTOMERS") return;
          const row = next.records.find(item => item.customerId === id);
          if (!row) return;
          const counts = countsCellFromSupportView(supportCountsView(row.invitations), row.invitations.reasons);
          if (counts.kind !== "ready") return;
          return { team: next.team, targetId: id, name: operatorNicknameText(row.nickname || "") || m1CustomerCode(id),
            userNo: row.customerNo ?? m1CustomerCode(id), directCount: counts.direct, indirectCount: counts.indirect };
        });
        if (bootstrapPage) {
          const last = next.total === null ? queryState.pageNum : Math.ceil(next.total / next.pageSize);
          const pageNum = next.canContinue && next.queryVersion ? Math.min(queryState.pageNum, last) : 1;
          setQueryState({ ...queryState, pageNum, expectedVersion: pageNum > 1 ? next.queryVersion ?? undefined : undefined });
          return;
        }
      }
      if (next.view === "CUSTOMERS" && next.records.length > 0) {
        setKnownCustInviter(next.records.some(row => row.inviter !== undefined));
        setKnownCustInvites((next.team && next.team.mode !== "LEGACY" || invitationProjection !== false) && next.records.some(row => row.invitations !== undefined));
      }
      if (next.total !== null && next.queryVersion) {
        const last = Math.max(1, Math.ceil(next.total / next.pageSize));
        if (queryState.pageNum > last) {
          setQueryState({ ...queryState, pageNum: last, expectedVersion: last > 1 && !deferredSort ? next.queryVersion : undefined });
          return;
        }
      }
      if (next.view === "CUSTOMERS") deviceRead.complete();
      loadedStatistics.current = { query: queryState, sort: customerQuery.teamSort };
      if (next.view !== "AGENTS" && next.view !== "OVERVIEW") {
        const present = (id: string) => next.records.some(row => row.customerId === id);
        // 资料独立按客户重读；掉出本页不等于失去查看权限。
        setInviteesView(view => view && present(view.subject.targetId) ? view : null);
      }
      setPendingPager(null);
      setData(next);
    }).catch(cause => {
      if (controller.signal.aborted || current !== generation.current || isSupportSessionExpired(cause)) return;
      setError(analyticsErrorText(cause));
      setFundMetric(null);
      if (sameQuery && data && data.view !== "FINANCE" && m1MayKeep(cause)) return;
      setPendingPager(null); setData(null); setProfileId(null);
      teamList.drawer.onClose();
      if (queryState.view === "CUSTOMERS" && cause instanceof SupportClientError) {
        const failure = teamReadFailure(cause);
        if (failure.kind === "changed" && !teamList.changing.current) return onTeamFailure(failure);
        if (failure.code === "TEAM_SORT_INVALID" && customerQuery.teamSort) return change({ teamSort: undefined, teamDirection: undefined });
        if (analyticsResponseStatus(cause) === 409 && (failure.code === "SUPPORT_ANALYTICS_QUERY_CHANGED" || failure.code === "SUPPORT_ANALYTICS_VERSION_UNVERIFIABLE"
          || payable && failure.code === "SUPPORT_PAYABLE_VERSION_CHANGED")
          && (queryState.expectedVersion || teamList.returnedQuery.current || teamList.version.current || queryState.pageNum > 1)) {
          teamList.restart(false);
          setRestoreNotice(analyticsErrorText(cause));
          change({}, true);
          return;
        }
        if (teamList.allowed && teamForbidden(failure)) return onTeamFailure(failure);
        if (failure.kind === "out-of-scope") {
          teamList.reset();
          setLastCustomerTeam(null);
        }
      } else if (cause instanceof SupportClientError && (cause.status === 409 || cause.apiCode === 409)) {
        setEventsOpen(false); setFundMetric(null); setProfileId(null);
        if (queryState.expectedVersion) {
          if (queryState.mode === "PERSONAL") setRestoreNotice(analyticsErrorText(cause));
          setQueryState(previous => changeAnalyticsQuery(previous, {}));
        }
      }
      // 已经进来以后查看权限被收回：和首次读取一样显示无权限，不说成加载失败（ST-38）。
      if (cause instanceof SupportClientError && analyticsResponseStatus(cause) === 403) {
        setError(""); setScope(null); setScopeDenied(true);
        announcePermissionDenied({ silent: true });
      }
    }).finally(() => { if (!controller.signal.aborted && current === generation.current) setLoading(false); });
    return () => { controller.abort(); generation.current++; };
  }, [showStatistics, waitingForGroup, queryState, retry, scope, statisticsCalendar, customerGrowth, waitingForColumns, deviceReadKey, clearGrowth, waitingForOpportunity, opportunityError]);
  useEffect(() => {
    const origin = personalPeriod?.performance;
    const period = origin?.period?.totals;
    if (pendingScope.current || pendingCalendar.current || !eventsOpen || !origin || !period || !monthCalendar?.some(entry => entry.month === queryState.month)) return;
    const controller = new AbortController();
    const calendar = analyticsMonthWindow(queryState.month, monthCalendar);
    void analytics.events({ ...calendar, mode: queryState.mode, pageNum: eventPage.number, pageSize: eventPage.size, expectedVersion: eventPage.version, signal: controller.signal }).then(next => {
      if (controller.signal.aborted) return;
      if (!samePerformanceWindow(next.window, period.window)) throw new SupportClientError(409, undefined, "SUPPORT_ANALYTICS_QUERY_CHANGED");
      if (!samePerformanceWindow(next.window, origin.window)
        || [next.totals, next.visible, next.restricted].some(part => !samePerformanceWindow(part.window, next.window))
        || !sameCoveredPerformance(next.totals, period)) throw new Error("SUPPORT_CONTRACT_MALFORMED:performance.eventReconciliation");
      setEvents(next);
    }).catch(cause => {
      if (controller.signal.aborted || isSupportSessionExpired(cause)) return;
      setEvents(null);
      if (cause instanceof SupportClientError && (cause.status === 409 || cause.apiCode === 409) && !eventPairRetried.current) {
        eventPairRetried.current = true;
        setEventPage({ number: 1, size: eventPage.size });
        setPersonalPeriod(null);
        setPersonalPeriodRetry(value => value + 1);
        return;
      }
      setEventsOpen(false);
      setEventError(analyticsErrorText(cause));
    });
    return () => controller.abort();
  }, [eventsOpen, eventPage, personalPeriod, queryState.month, queryState.mode]);
  useEffect(() => {
    if (!scope || noScopedContent || exportsPorts === undefined) return;
    if (restoreExports.current) {
      restoreExports.current = false;
      if (exportsPorts?.persona.canReadMine) setSection("exports");
    } else if (section === "exports" && !exportsPorts?.persona.canReadMine) {
      setSection(isPersonal ? "personal" : "stats");
    }
  }, [scope, noScopedContent, exportsPorts, section, isPersonal]);
  const change = (changes: Partial<AnalyticsQueryState>, discardPage = false) => {
    const retainPage = !discardPage && (changes.pageSize !== undefined || isCustomerStatistics && (!changes.view || changes.view === "CUSTOMERS"));
    setPendingPager(retainPage ? (data ? paginationFor(data) : pendingPager) : null);
    setAgentDrawerStatus(null);
    controllerRef.current?.abort(); generation.current++; setData(null); setProfileId(null); setFundMetric(null); setError("");
    if ((changes.month !== undefined && changes.month !== queryState.month) || (changes.currency !== undefined && changes.currency !== queryState.currency)) {
      closeEvents();
      setPeriodDetail(null);
      setPersonalPeriod(null);
    }
    const basis = scope?.generation !== "LEGACY" && changes.basis === undefined
      ? changes.view === "OVERVIEW" ? "PERIOD_EVENT" : changes.view === "AGENTS" ? "CURRENT_CUSTOMER_HISTORY" : undefined : undefined;
    if (changes.view === "CUSTOMERS" && !dropGrowth) changes = { teamWindow: DEFAULT_TEAM_WINDOW, ...changes };
    setQueryState(previous => changeAnalyticsQuery(previous, basis ? { ...changes, basis } : changes));
  };
  const selectGroup = (value: string) => {
    if (waitingForGroup) {
      setUnavailableGroupId(undefined);
      setRestoreNotice("");
    }
    change({ groupId: value === "all" ? undefined : value });
  };
  function refreshScope(invalidated = false, targeted = false) {
    setAgentDrawerStatus(null);
    closeEvents();
    targetedRefresh.current = targeted;
    setFundMetric(null);
    scopeControllerRef.current?.abort(); controllerRef.current?.abort(); generation.current++;
    clearSessionFeedback();
    managementReturnQuery.current = invalidated ? changeAnalyticsQuery(queryState, { groupId: undefined, keyword: undefined }) : { ...queryState, pageNum: 1, expectedVersion: undefined };
    if (invalidated) setKeyword("");
    if (!targeted) setScope(null);
    setScopeError(""); setData(null); setProfileId(null); setError("");
    setScopeRetry(n => n + 1);
  }
  const invalidateAgentScope = useCallback(() => {
    refreshScope(true);
    setAgentDrawerStatus("denied");
  }, [queryState]);
  const reloadAfterMissingAgent = useCallback((accountId: string) => {
    controllerRef.current?.abort();
    generation.current++;
    setData(null);
    setAgentDrawerStatus("missing");
    setQueryState(previous => ({
      ...previous,
      agentId: String(previous.agentId) === accountId ? undefined : previous.agentId,
      pageNum: 1, expectedVersion: undefined,
    }));
  }, []);
  const unavailableAgentDrawer = agentDrawerStatus && <AgentStatisticsDrawer read={{ status: agentDrawerStatus }} month={queryState.month} currency={queryState.currency ?? "USDT"} drill={change} onClose={() => setAgentDrawerStatus(null)} />;
  function reloadFirstPage() {
    if (capabilityFailed) return teamList.retryCapability();
    change({}); setRetry(n => n + 1);
  }
  function closeTransfer(keepCustomer = false) {
    const url = new URL(window.location.href);
    if (keepCustomer && transferCustomer) url.searchParams.set("customerId", transferCustomer);
    else url.searchParams.delete("customerId");
    window.history.replaceState(null, "", url);
    setTransferCustomer(null);
  }
  const invalidateFund = useCallback((status: number) => {
    if (status === 409) {
      setRestoreNotice("统计已变化，正在重新查询汇总和明细第一页。");
      setData(null);
      setPersonalPeriod(null);
      setPersonalPeriodRetry(n => n + 1);
      setQueryState(previous => ({ ...previous, pageNum: 1, expectedVersion: undefined }));
    } else {
      refreshScope();
      setRestoreNotice("查看权限已变化，已关闭资金明细并重新核对范围。");
    }
  }, [queryState]);
  function openSessions(row: TodoSessionTarget) {
    try { sessionStorage.setItem(SESSION_RETURN_KEY, JSON.stringify({ adminId, query: queryState, teamVersion: teamList.version.current, payableVersion: teamList.payableVersion.current })); } catch { /* without storage the back link opens the default list */ }
    router.push(`/service/sessions?customerId=${encodeURIComponent(row.customerId)}&from=customers`);
  }
  function openTodoSessions(row: TodoSessionTarget) {
    router.push(todoSessionsHref({ customerId: row.customerId }));
  }
  function checkReception(row: TodoSessionTarget, onRead: () => void, onError: (cause: unknown) => void) {
    clearSessionFeedback();
    const controller = new AbortController(); sessionController.current = controller;
    setSessionCheck(row.customerId);
    void supportClient.sessionHold(row.customerId, controller.signal).then(hold => {
      if (controller.signal.aborted) return;
      setSessionCheck(null);
      if (hold.state === "OTHER") setSessionBusy({ row, hold, onRead }); else onRead();
    }).catch(cause => {
      if (controller.signal.aborted || isSupportSessionExpired(cause)) return;
      setSessionCheck(null);
      onError(cause);
    });
  }
  const startTodoSession = (row: TodoSessionTarget, inDrawer: boolean) => {
    ctx.scopeNotice?.dismiss();
    checkReception(row, () => openTodoSessions(row), cause => {
      if (cause instanceof SupportClientError && (analyticsResponseStatus(cause) === 403 || supportCustomerNotFound(cause))) {
        ctx.invalidateScope(undefined, row.customerId, { text: "你没有查看这位客户的权限", page: "M1" });
      } else setTodoHoldError({ row, inDrawer, canRead: !isSupportScopeDenial(cause) });
    });
  };
  const customerName = (row: TodoSessionTarget) => operatorNicknameText(row.nickname || "") || m1CustomerCode(row.customerId);
  function page(number: number) {
    if (!data) return;
    const next = nextAnalyticsPage(queryState, data, number);
    if (!next) return;
    forgetDrawerSource();
    controllerRef.current?.abort(); generation.current++; setData(null); setProfileId(null);
    setPendingPager(paginationFor(data));
    // 默认顺序的签名不写进保留了近期排序的网址。
    setQueryState(deferredSort ? { ...next, expectedVersion: undefined } : next);
  }
  const currentTab: M1Tab = section === "exports" ? "exports" : isPersonal
    ? section === "stats" ? "my-data" : "my-customers"
    : section === "stats" ? queryState.view === "CUSTOMERS" ? "customers" : "data" : section === "personal" ? "data" : section;
  useEffect(() => {
    if (!scope || noScopedContent || todoActive) return;
    const url = new URL(window.location.href);
    consumeSupportHomeM1Entry(url.searchParams);
    if (!restoreExports.current) url.searchParams.set("view", currentTab);
    const paging = section === "stats" && queryState.view !== "OVERVIEW"
      ? { page: queryState.pageNum, pageSize: queryState.pageSize ?? ANALYTICS_SIZES[0], expectedVersion: queryState.expectedVersion }
      : { expectedVersion: undefined };
    const fields = { ...paging, ...analyticsFields(queryState), agentId: section === "stats" ? queryState.agentId : undefined, groupId: unavailableGroupId ?? queryState.groupId };
    for (const [key, value] of Object.entries(fields)) {
      if (section !== "stats" && ["filter", "teamSort", "teamDirection", "teamWindow", "opportunity", "bindingSource"].includes(key)) continue;
      if (value === undefined || (key === "teamWindow" && value === DEFAULT_TEAM_WINDOW)) url.searchParams.delete(key);
      else url.searchParams.set(key, String(value));
    }
    teamList.replaceQuery(url, queryState.keyword);
    try { sessionStorage.setItem(keywordKey, queryState.keyword ?? ""); } catch { /* Search remains usable without memory. */ }
  }, [scope, noScopedContent, section, todoActive, currentTab, queryState, unavailableGroupId, keywordKey, exportsPorts]);
  useLayoutEffect(() => {
    if ((!scope && !canManageTodo) || !pendingTabFocus.current) return;
    document.getElementById(tabIds.tab(pendingTabFocus.current))?.focus();
    pendingTabFocus.current = null;
  }, [section, queryState.view, scope, canManageTodo, tabIds]);
  /** 首读失败「重试」读到之后焦点落在页面标题（两种外框里都是同一个 h1），不掉到页面上（BUG-710 N01）。 */
  const workbenchRef = useRef<HTMLElement>(null);
  const workbenchTitle = useMemo(() => ({ get current() { return workbenchRef.current?.querySelector<HTMLElement>("h1") ?? null; } }), []);
  const visible = authSession ? resolveVisibleDomains(authSession) : [];
  const leaderboardReachable = !!authSession && (scope || readModes?.length || authSession.role === "super" || authSession.role === "superadmin") && authSession.authorities.some(code => code === "service_m1_read" || code === "service_m3_read") && canAccessResolvedPath(visible, "/service/leaderboard");
  const personalHeader = scope?.scopeSummary.mode === "PERSONAL";
  const superOperator = authSession?.role === "super" || authSession?.role === "superadmin";
  const canReplyM3 = superOperator || Boolean(authSession?.authorities.includes("service_m3_write"));
  const sessionsReachable = Boolean(authSession?.authorities.includes("service_m3_read")) && canAccessResolvedPath(visible, "/service/sessions");
  const todoAccess: TodoAccess = sessionsReachable ? canReplyM3 ? "reply" : "read" : "none";
  // 整页都没有写权时页头右下写一句（PG-18、OP-125、ST-39）；只缺回复权、仍能分配分组或导出的主管不写。权限名取角色页显示名括号前的部分。
  const pageReadOnly = !personalHeader && !superOperator && !canReplyM3 && !authSession?.authorities.some(code => code === "service_m1_write" || code === PERFORMANCE_EXPORT_SUMMARY || code === PERFORMANCE_EXPORT_DETAIL)
    ? `你只能查看；修改需要「${permName("service_m3_write")}」等权限` : undefined;
  // 主管和超管：页头次按钮是导出业绩、会话审阅、刷新，「业绩榜」在页底相关页面一行（PG-15、PG-40）；专属客服本人仍在页头。
  // 「更换本人头像」是本人设置，不放页头：右上角账号菜单里都有，主管兼客服在「我的客户」顶部的本人一栏也有（01 PG-15）。
  // 没有负责组、只有导出记录的账号（提交人调出了组）：只露「导出记录」一个页签（6k、6l）。
  const canRequestExports = authSession?.authorities.some(code => code === PERFORMANCE_EXPORT_SUMMARY || code === PERFORMANCE_EXPORT_DETAIL);
  const scopeBlock = scopeReading ? "正在核对当前可见范围…" : scopeError || (scopeDenied || waitingForGroup ? "无权限访问" : undefined);
  const sectionRead = { scopeBlock, onRefreshingChange: setSectionReading };
  const statisticsReading = showStatistics && (loading || calendarReading || periodReading);
  const customerBlock = scopeBlock || (statisticsReading ? "正在加载…" : error || calendarError || undefined);
  const sessionStart: CustomerSessionStart = { checkingId: sessionCheck, blocked: customerBlock,
    start: row => { if (!customerBlock) checkReception(row, () => openSessions(row), () => setSessionError(row)); } };
  // 导出按范围和月份取数，不使用统计名单及其筛选结果。
  const monthBlock = showStatistics ? calendarError || personalPeriodError || undefined : undefined;
  const exportReadBlock = exportRead === "reading" || showStatistics && (calendarReading || periodReading) ? "正在加载导出内容…"
    : exportRead === "failed" ? "导出内容没加载出来，点页头「刷新」重试"
    : scope?.generation === "UPGRADING" ? UPGRADING_EXPORT_REASON : monthBlock;
  const exportDisabledReason = noScopedContent && canRequestExports ? NO_EXPORT_GROUP_REASON
    : retryReason ?? exportsPorts?.persona.exportBlocked ?? (exportsPorts?.persona.canExport ? scopeBlock || exportReadBlock : undefined);
  const canOpenExport = !statisticsUnavailable && !exportDisabledReason && exportsPorts?.persona.canExport;
  const exportAccessPending = (noScopedContent || statisticsUnavailable) && exportsPorts === undefined;
  const guideId = exportsOnly ? "M1-export-mine"
    : noScopedContent && !exportAccessPending ? "M1-no-group" : undefined;
  const conversationSnapshot = ctx.pget("I.session.inboxVersion") || ctx.pget("I.session.convos");
  const refreshWorkbench = () => {
    if (exportRead === "failed" && !noStatisticsMode) setExportScopeRevision(value => value + 1);
    if (scope && scopeError) { setScopeRefresh(value => value + 1); return; }
    if (todoActive) {
      clearSessionFeedback();
      setTodoRefreshSnapshot({ conversations: conversationSnapshot });
    }
    const liveRefresh = Promise.allSettled([ctx.refreshLiveSource("conversations"), ctx.refreshLiveSource("roster")]);
    if (todoActive) {
      // Release the snapshot and advance the query revision in the same render.
      // The conversation scope read has no deadline of its own: wait at most 8 s, like the conversation request.
      const release = () => {
        if (todoRefreshTimer.current !== timer) return;
        window.clearTimeout(timer);
        todoRefreshTimer.current = undefined;
        setTodoRefreshSnapshot(undefined);
        setTodoRevision(revision => revision + 1);
        window.dispatchEvent(new Event("support-todo-changed"));
      };
      const timer = window.setTimeout(release, 8000);
      todoRefreshTimer.current = timer;
      void liveRefresh.then(release);
    } else if (exportsOnly) setExportRecordsRefresh(revision => revision + 1);
    else if (exportReadFailed) exportsPorts?.invalidateAccess();
    else if (noStatisticsMode) setExportScopeRevision(revision => revision + 1);
    else if (section === "pool") setScopeRefresh(value => value + 1);
    else refreshScope();
  };
  const header = <><PageHeader pageId="M1" back={home ? <Link href={home} prefetch={false}><ArrowLeft size={14} aria-hidden /> 返回今日概览</Link> : undefined} align="summary" guideId={todoActive && !noScopedContent ? undefined : guideId} readOnly={pageReadOnly} title="客服工作台" summary={exportsOnly && !todoActive ? "查看和下载你提交的业绩导出。" : noScopedContent ? "设置负责组后，这里显示组里的客服和客户。" : "先处理客户待办，再核对分配和维护进展。"} actions={<>
    {(todoActive || exportsOnly || (!noScopedContent && !exportAccessPending)) && <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={exportRead !== "failed" && (ctx.contentLoading || scopeReading || groupsReading || statisticsReading || sectionReading || profileReading || exportRead === "reading" || ctx.liveSourceRefreshing.conversations || ctx.liveSourceRefreshing.roster || exportRecordsRefreshing)} onClick={refreshWorkbench}>刷新</Button>}
    {!statisticsUnavailable && exportDisabledReason && <span className="rd-toolbar-note">{exportDisabledReason}</span>}
    {!statisticsUnavailable && (canOpenExport || exportDisabledReason) && <Button disabledReason={exportDisabledReason} onClick={() => { if (canOpenExport) setOpenedExportPorts(exportsPorts); }}>导出业绩</Button>}
    {!noScopedContent && (todoActive || scope && !personalHeader) && sessionsReachable && <Button onClick={() => router.push("/service/sessions?tab=pending")}>会话审阅</Button>}
    {personalHeader && leaderboardReachable && <Button onClick={() => router.push("/service/leaderboard")}>业绩榜</Button>}
  </>} />
    {scope && scopeError && <Notice tone="warn" title={m1Stale(scope.asOf)} action={<Button size="sm" onClick={() => setScopeRefresh(value => value + 1)}>重试</Button>}>{scopeError}</Notice>}
    {!todoActive && ctx.scopeNotice && <TodoHoldNotice message={ctx.scopeNotice.text} onDismiss={ctx.scopeNotice.dismiss} />}
  </>;
  const related = !personalHeader && leaderboardReachable && <nav className="rd-links" aria-label="相关页面"><span>相关页面</span><a className="rd-link" href="/service/leaderboard" onClick={event => { event.preventDefault(); router.push("/service/leaderboard"); }}>业绩榜</a></nav>;
  const dialogPorts = exportsPorts === undefined ? openedExportPorts : exportsPorts;
  const exportDialog = openedExportPorts && dialogPorts && !statisticsUnavailable && <PerfExportDialog key="performance-export" ports={dialogPorts}
    exportBlocked={exportDisabledReason || (!exportsPorts || statisticsReading ? "正在加载导出内容…" : !canOpenExport ? "无权限访问" : undefined)}
    initialMonth={queryState.month} initialScope={scope ? queryState.groupId ? `GROUP:${queryState.groupId}` : scope.scopeSummary.mode === "PERSONAL" ? "SELF" : scope.scopeSummary.mode === "MANAGED" ? "MANAGED_GROUPS" : "ALL" : undefined}
    onClose={() => setOpenedExportPorts(null)} onRecords={() => { setOpenedExportPorts(null); openTab("exports"); }} />;
  const currency = queryState.currency ?? "USDT";
  const tabs = roleTabs(isPersonal, canMine, Boolean(exportsPorts?.persona.canReadMine)).filter(tab => tab !== "todo" || canManageTodo);
  function openTab(tab: M1Tab) {
    setPendingPager(null);
    setAgentDrawerStatus(null);
    teamList.drawer.onClose();
    personalTeam.drawer.onClose();
    // Group changes in 客服与分组 feed the scope (group chips, names); re-read it once the supervisor leaves that tab.
    if (section === "team" && tab !== "team" && teamChanged.current) { teamChanged.current = false; setScope(null); setScopeRetry(n => n + 1); }
    restoreExports.current = false;
    closeEvents();
    if (tab === "todo" && todoActive) return;
    const leavingPersonal = personalData && tab !== "my-data";
    const url = new URL(tab === "todo" ? todoListHref() : todoActive || leavingPersonal ? "/service/overview" : window.location.href, window.location.origin);
    if (home) url.searchParams.set("returnTo", home);
    if (leavingPersonal) {
      url.searchParams.set("view", tab === "my-customers" ? "mine" : tab);
      window.history.replaceState(null, "", url);
      return;
    }
    if (tab !== "todo") {
      if (url.searchParams.get("view") !== tab) {
        for (const key of ["page", "pageSize", "expectedVersion", "agentId", "filter", "teamSort", "teamDirection", "teamWindow", "opportunity", "bindingSource"]) url.searchParams.delete(key);
      }
      url.searchParams.set("view", tab);
    }
    window.history.replaceState(null, "", url);
    if (tab === "exports") { setSection("exports"); return; }
    if (tab === "my-customers") { setSection("personal"); return; }
    if (tab === "mine") { setSection("mine"); return; }
    if (tab === "todo" || tab === "pool" || tab === "team") { clearSessionFeedback(); setSection(tab); return; }
    setSection("stats");
    if (tab === "customers" && queryState.view !== "CUSTOMERS") change({ view: "CUSTOMERS" });
    if (tab === "data" && queryState.view === "CUSTOMERS") change({ view: lastDataView.current });
  }
  const navigation = <PageTabs ids={tabIds} label="客服工作台" value={currentTab} items={tabs.map(tab => ({ value: tab, label: TAB_LABEL[tab], count: tab === "pool" ? scope?.scopeSummary.pending ?? "—" : tab === "todo" ? todoCount : undefined }))} onChange={tab => {
    if (document.activeElement?.closest('[role="tablist"][aria-label="客服工作台"]')) pendingTabFocus.current = tab;
    openTab(tab);
  }} />;
  const unresolvedMaintenance = maintenanceCommands.list().some(r => r.actorId === adminId);
  // Where the personal workbench is on screen it lists each pending maintenance record with its own query button;
  // the page bar then only carries the other kinds, so one pending result is not announced twice.
  const maintenanceInBar = unresolvedMaintenance && !(isPersonal ? section !== "stats" : section === "mine");
  const unresolvedPool = poolCommands.list().some(r => r.actorId === adminId) || routeCommands.list().some(r => r.actorId === adminId) || randomAssignmentCommands.list().some(r => r.actorId === adminId);
  const unresolvedGroups = groupPendingCommands.list().some(r => r.actorId === adminId && (!isInvitePending(r) || r.intent.kind === "INVITE_REVOKE"));
  const inviteReview = readModes?.includes("PERSONAL") ? groupPendingCommands.list().find(r => r.actorId === adminId && isInvitePending(r) && r.intent.kind === "INVITE_ISSUE") : undefined;
  const avatarEligible = readModes?.some(mode => mode === "PERSONAL" || mode === "MANAGED");
  const avatarReview = avatarEligible ? selfAvatarCommands.list().find(r => r.actorId === adminId) : undefined;
  const avatarPreparationUnknown = avatarEligible && avatarDrafts.list().some(r => r.actorId === adminId && r.scope === "self" && (!r.asset || r.cancelKey));
  const inviteSaved = inviteReview && "acknowledged" in inviteReview && inviteReview.acknowledged;
  const avatarSaved = Boolean(avatarReview?.acknowledged) && !avatarPreparationUnknown;
  const reviewMyCard = canMine ? () => openTab("mine")
    : canSeeHome && readModes?.length === 1 && readModes[0] === "PERSONAL" ? () => router.push(`${supportHomeHref({})}#sh-my-card`) : undefined;
  const unresolvedPayments = pendingPaymentReleases(adminId ?? 0).filter(r => r.portKey.startsWith("support:"));
  const unresolvedBulk = hasBulkPending(adminId ?? 0);
  const hasUnknown = maintenanceInBar || unresolvedPool || unresolvedGroups || (inviteReview && !inviteSaved)
    || (avatarReview && !avatarReview.acknowledged) || avatarPreparationUnknown || unresolvedBulk || unresolvedPayments.length > 0;
  const profileStats = profileId && data && (data.view === "CUSTOMERS" || data.view === "ACTIVITY") ? data.records.find(row => row.customerId === profileId) : undefined;
  const profileCounts = supportCountsView(profileStats?.invitations);
  const recoveryNotice = (hasUnknown || inviteSaved || avatarReview?.acknowledged) && <Notice tone="warn" title={hasUnknown ? "有操作结果未知，先查询原操作" : "已保存，请刷新核对最新值"} actionBelow action={<>
      {maintenanceInBar && <Button size="sm" onClick={() => openTab(isPersonal ? "my-customers" : "mine")}>核对维护原操作</Button>}
      {unresolvedPool && <Button size="sm" onClick={() => openTab("pool")}>核对分配原操作</Button>}
      {unresolvedGroups && <Button size="sm" onClick={() => openTab("team")}>核对分组原操作</Button>}
      {inviteReview && reviewMyCard && <Button size="sm" onClick={reviewMyCard}>{inviteSaved ? "查看邀请码" : "核对邀请码原操作"}</Button>}
      {(avatarReview || avatarPreparationUnknown) && (reviewMyCard
        ? <Button size="sm" className="avatar-control-button" onClick={reviewMyCard}>{avatarSaved ? "核对头像保存结果" : "核对头像原操作"}</Button>
        : <SelfAvatarEditor name={adminIdentityFullText(authSession?.operatorIdentity, operatorName)} ctx={ctx} onChanged={() => setRecoveryRevision(n => n + 1)} />)}
      {unresolvedBulk && <Button size="sm" onClick={() => setBulkRecovery(true)}>核对群发原操作</Button>}
      {unresolvedPayments.map(row => <Button size="sm" key={row.commandKey} onClick={() => setProfileId(row.userId)}>{unresolvedPayments.length > 1 ? `核对支付安全原操作 · 用户 ${row.userId}` : "核对支付安全原操作"}</Button>)}
    </>}>{hasUnknown && "原内容和理由已保留；超过 24 小时只能查询，不能再重试。"}</Notice>;
  const transferNotes = <>
    <TransferPendingNotes checked={checkedTransfer} key={transferRevision} onOpen={setTransferCustomer} />
    {transferNotice && <Notice tone="ok" action={<Button size="sm" type="button" onClick={() => setTransferNotice("")}>知道了</Button>}>{transferNotice}</Notice>}
  </>;
  const commonDialogs = <>
    {sessionBusy && <SessionBusyDialog customer={customerName(sessionBusy.row)} hold={sessionBusy.hold} onClose={() => setSessionBusy(null)} onRead={!todoActive || sessionsReachable ? () => { setSessionBusy(null); sessionBusy.onRead(); } : undefined} />}
    {transferCustomer && <CustomerTransferDialog checked={checkedTransfer} onChecked={setCheckedTransfer} key={transferCustomer} scopeBlock={scopeBlock} customerId={transferCustomer} mode={(scope?.scopeSummary.mode ?? entryReadMode) === "ALL" ? "ALL" : "MANAGED"} onClose={() => closeTransfer()} onDone={notice => { closeTransfer(); setTransferNotice(notice); setTransferRevision(n => n + 1); setRetry(n => n + 1); }} onOpenOwn={canMine ? () => { closeTransfer(true); openTab("mine"); } : undefined} />}
    {bulkRecovery && <SupportBulkComposer workbench createBlocked={scopeBlock} ctx={ctx} onClose={() => setBulkRecovery(false)} />}
    {related}
    {profileId && <Drawer open title="客户资料" sub={profileStats ? `${customerName(profileStats)} · ${profileStats.customerNo ?? m1CustomerCode(profileStats.customerId)}` : undefined} onClose={() => setProfileId(null)} footer={<div className="m1-drawer-actions"><Button type="button" onClick={() => setProfileId(null)}>{isPersonal ? "关闭" : "返回统计列表"}</Button></div>}><p className="sa-disclosure">按你的客户资料查看权限显示；能看到统计不代表能操作资金或回复客户。</p>{profileStats && ["CUSTOMERS", "ACTIVITY"].includes(data?.view || "") && <Fold title="统计依据" summary={`${m1CustomerCode(profileStats.customerId)} · ${currency}`}><Facts>
      <Fact k="直接邀请"><CustomerValue kind="count" value={profileCounts.kind === "ready" ? String(profileCounts.direct) : null} status={profileStats.invitations.direct.status} label="直接邀请" onClick={() => setProfileId(profileStats.customerId)} /></Fact>
      <Fact k="全部团队成员"><CustomerValue kind="count" value={profileCounts.kind === "ready" ? String(profileCounts.total) : null} status={profileStats.invitations.descendants.status} label="全部团队成员" onClick={() => setProfileId(profileStats.customerId)} /></Fact>
      <Fact k={`本人累充 / ${currency}`}><MoneyValue plain money={profileStats.lifetime.find(x => x.currency === currency)?.deposits} label="本人累充" onClick={() => setProfileId(profileStats.customerId)} /></Fact>
      <Fact k={`邀请累充 / ${currency}`}><MoneyValue plain money={profileStats.invitations.deposits.find(x => x.currency === currency)?.deposits} label="邀请累充" onClick={() => setProfileId(profileStats.customerId)} /></Fact>
    </Facts></Fold>}<M3CustomerProfile key={profileId} ctx={ctx} customerId={profileId} source="M1" onM1Refreshing={setProfileReading} m1WriteBlock={customerBlock} onFullProfileNavigate={data?.view === "CUSTOMERS" ? () => teamList.remember(data.team, data.queryVersion) : undefined} onHistory={no => router.push(`/service/sessions?conversationNo=${encodeURIComponent(no)}`)} onRetryMessages={() => void ctx.refreshConversations()} /></Drawer>}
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
      onTeamReadFailure={data?.view === "CUSTOMERS" ? onTeamFailure : undefined}
      onProfileNavigate={(member, column) => teamList.remember(data?.team, data?.queryVersion, { member, column })}
      onOpenAnalysis={data?.view === "CUSTOMERS" ? tripId => teamList.remember(data.team, data.queryVersion, { tripId, keyword: queryState.keyword }) : undefined}
    />
  </>;
  const ownWorkbench = <M1PersonalWorkbench {...sectionRead} teamList={personalTeam} onInvitationProjection={setInvitationProjection} permission="supervisor" ctx={ctx} view="customers" onViewChange={() => setSection("mine")} onTransfer={setTransferCustomer} transferRevision={transferRevision} />;
  if (todoActive && adminId !== undefined) return <section ref={workbenchRef} className="sa-workbench" {...tabIds.panel("todo")}>
    {header}
    <M1LiveService ctx={ctx} sessionsReachable={sessionsReachable} />
    {recoveryNotice}
    {navigation}
    {transferNotes}
    <M1TodoTab onRefreshingChange={setSectionReading} adminId={adminId} mode={permission === "superadmin" ? "ALL" : "MANAGED"} groups={todoGroups} revision={todoRevision}
      conversationSnapshot={todoRefreshSnapshot ? todoRefreshSnapshot.conversations : conversationSnapshot}
      access={todoAccess} configLink={canAccessResolvedPath(visible, "/service/scripts") ? { href: "/service/scripts", verb: permission === "superadmin" && authSession?.authorities.includes("service_m1_write") ? "配置" : "查看" } : undefined}
      checkingId={sessionCheck} holdError={todoHoldError} scopeNotice={ctx.scopeNotice} onStart={startTodoSession} onOpenSessions={openTodoSessions} onDismissHold={() => setTodoHoldError(null)} onQueryChanged={clearSessionFeedback}
      renderProfile={(customerId, writeBlock) => <M3CustomerProfile key={customerId} ctx={ctx} customerId={customerId} source="M1" onM1Refreshing={setProfileReading} m1WriteBlock={writeBlock}
        onHistory={sessionsReachable ? no => router.push(todoSessionsHref({ conversationNo: no })) : undefined} onRetryMessages={() => void ctx.refreshConversations()} />} />
    {exportDialog}
    {commonDialogs}
  </section>;
  if (section === "mine" && canMine && (!scope || statisticsUnavailable)) return <section ref={workbenchRef} className="sa-workbench" {...tabIds.panel("mine")}>
    {header}
    <M1LiveService ctx={ctx} sessionsReachable={sessionsReachable} />
    {recoveryNotice}
    {navigation}
    {transferNotes}
    {ownWorkbench}
    {exportDialog}
    {commonDialogs}
  </section>;
  if (!scope || noScopedContent || statisticsUnavailable) return <section ref={workbenchRef} className="sa-workbench" aria-busy={exportAccessPending || !scope && !statisticsUnavailable && !scopeError} {...(exportsOnly ? tabIds.panel("exports") : {})}>
    {header}
    {exportsOnly && exportsPorts ? <><PageTabs ids={tabIds} label="客服工作台" value="exports" items={[{ value: "exports", label: TAB_LABEL.exports }]} onChange={() => undefined} />
      <PerfExportRecords ports={exportsPorts} refreshKey={exportRecordsRefresh} onRefreshingChange={setExportRecordsRefreshing} /></>
      : <>{canManageTodo && !noScopedContent && (scopeError || scopeDenied || noManagedGroups) && navigation}<Panel>{noScopedContent && !exportAccessPending ? <TodoNoGroups />
        : statisticsUnavailable && !exportAccessPending && !exportReadFailed ? <AnalyticsReadDenied /> : <BlockState state={scopeError || exportReadFailed ? "error" : "loading"}
          title={exportReadFailed ? "导出记录加载失败" : scopeError ? "当前可见范围加载失败" : "正在核对当前可见范围…"} detail={scopeError || undefined}
          onRetry={exportReadFailed ? refreshWorkbench : scopeError ? () => { setScopeError(""); setScopeRetry(n => n + 1); } : undefined} retryLabel="重试" afterRetryFocus={workbenchTitle} />}</Panel></>}
    {noScopedContent && !exportsOnly && exportsPorts && <PerfExportRecords ports={exportsPorts} recoveryOnly />}
    {scopeDenied && related}
    {unavailableAgentDrawer}
    {exportDialog}
  </section>;

  const mode = scope.scopeSummary.mode;
  const leadPermission: Permission = mode === "ALL" ? "superadmin" : "supervisor";
  const firstSources = personalPeriod?.scopeSummary.financial.firstSources.find(row => row.currency === currency);
  const initialGroupId = queryState.groupId === undefined ? undefined : String(queryState.groupId);
  // 首页单组入口失权时也交给目标页原有的范围核对，不回退到全部组。
  const homeGroup = home && (unavailableGroupId ?? initialGroupId);
  const homeGroupId = homeGroup && /^[1-9]\d*$/.test(homeGroup) && Number.isSafeInteger(Number(homeGroup)) ? Number(homeGroup) : undefined;
  const selectedGroup = queryState.groupId === undefined ? undefined : scope.scopeSummary.groups.find(g => g.groupId === String(queryState.groupId));
  const groups = scope.scopeSummary.groups;
  const defaultBasis = queryState.view === "DEVICES" ? "CURRENT_ASSET"
    : queryState.view === "OVERVIEW" && scope.generation !== "LEGACY" ? "PERIOD_EVENT" : "CURRENT_CUSTOMER_HISTORY";
  const activeConditions = activeAnalyticsConditions(queryState, groups, defaultBasis, isPersonal);
  const monthOptions = monthCalendar ? analyticsMonths(monthCalendar) : [];
  const drill: Drill = changes => { setSection("stats"); setKeyword(""); change({ groupId: undefined, agentId: undefined, category: "ALL", keyword: undefined, firstState: "ALL", filter: "ALL", sortKey: undefined, direction: undefined, ...changes }); };
  const current = data?.selectedCurrent ?? data?.scopeSummary.current, personnel = data?.scopeSummary.personnel;
  const delayMinutes = analyticsDelayMinutes(data ?? { generation: scope.generation, basis: queryState.basis ?? "CURRENT_CUSTOMER_HISTORY" });
  const updateNote = analyticsUpdateNote(delayMinutes);
  const statisticsSyncing = data && data.view !== "FINANCE" && (data.versionState !== "READY"
    || data.view !== "OVERVIEW" && data.generation !== "LEGACY" && !["READY", "AVAILABLE"].includes(data.recordsStatus));
  const scopeCurrent = scope.selectedCurrent ?? scope.scopeSummary.current;
  const deposits = queryState.basis === "PERIOD_EVENT" ? data?.scopeSummary.financial.currencies.find(x => x.currency === currency)?.deposits : current?.ownLifetime.find(x => x.currency === currency)?.deposits;
  /** 旧资金汇总的几格（按订单和付款记录统计）：总览里口径和统计条的「客户入金」不同，收进第二层折叠并写清口径；资金视角照旧铺开。 */
  const legacyInFold = queryState.view === "OVERVIEW" && queryState.basis !== "CURRENT_ASSET";
  const legacyFunds = data && <>
    <div><span>{queryState.basis === "PERIOD_EVENT" ? "期间充值" : "客户累计充值"} / {nexGridBrandText(currency)}</span><MoneyValue money={deposits} label={`充值 ${nexGridBrandText(currency)}`} onClick={() => change({ view: "FINANCE", basis: queryState.basis === "CURRENT_ASSET" ? "CURRENT_CUSTOMER_HISTORY" : queryState.basis })} /></div>
    {queryState.basis === "PERIOD_EVENT" && <><div><span>首次付款客户</span><CountValue count={data.scopeSummary.financial.firstCandidates} label="首次付款客户（按付款记录）；查看同范围资金事件" onClick={() => change({ view: "FINANCE" })} /></div><div><span>期间购机 / {nexGridBrandText(currency)}</span><MoneyValue money={data.scopeSummary.financial.currencies.find(x => x.currency === currency)?.purchases} label={`期间购机 ${nexGridBrandText(currency)}；查看同范围资金事件`} onClick={() => change({ view: "FINANCE" })} /></div></>}
  </>;
  /** 组卡的业绩额都没有数、原因相同时，原因在「负责组」标题行写一次。 */
  const groupsGap = (() => {
    if (!data || queryState.basis === "CURRENT_ASSET" || !data.scopeSummary.groups.length) return undefined;
    const values = data.scopeSummary.groups.slice(0, 4).map(group => { const gp = perf.groups[group.groupId]; return (queryState.basis === "PERIOD_EVENT" ? gp?.period : gp?.current) ?? PERF_UNAVAILABLE_VALUE; });
    const reasons = new Set(values.map(value => value.state === "unavailable" ? value.reason : value.state === "partial" ? "有数据没核完" : ""));
    return reasons.size === 1 ? [...reasons][0] || undefined : undefined;
  })();
  /** 折叠标题写结论，不重复里面的数字（DP-04、DP-61）。 */
  const perfConclusion = (value: PerfValue) => value.state === "complete" ? "已核完" : value.state === "partial" ? "有数据没核完" : value.reason;
  const overviewSummary = !data || queryState.view !== "OVERVIEW" ? undefined
    : queryState.basis === "PERIOD_EVENT" ? `期间业绩 · ${perfConclusion(perf.scope.period.amount)}`
    : queryState.basis === "CURRENT_ASSET" ? "按当前设备 · 不含业绩额"
    : `当前客户累计 · ${perfConclusion(perf.scope.current)}`;
  const basisExplain = queryState.view === "OVERVIEW" ? "按发生时归属：组卡写这个月的业绩额，下面一行写当前客户累计。按现在的客户：只写当前客户累计。按当前设备：只写设备，不写业绩额。"
    : "客服表的当前客户累计业绩额总是按现在的客户算。选「按发生时归属」时，近 30 天活跃换成所选月份的活跃；选「按当前设备」时，累计业绩额那一列换成持有设备。";
  const basisField = <FilterField label={<span className="m1-field-label">统计规则<Explain label="统计规则的说明" content={basisExplain} /></span>}><Select aria-label="统计规则" value={queryState.basis ?? "CURRENT_CUSTOMER_HISTORY"} options={BASIS_OPTIONS.filter(x => queryState.view !== "FINANCE" || x.value !== "CURRENT_ASSET")} onChange={value => { const found = BASIS_OPTIONS.find(x => x.value === value && (queryState.view !== "FINANCE" || x.value !== "CURRENT_ASSET")); if (found) change({ basis: found.value }); }} /></FilterField>;
  const monthField = <AnalyticsSelect label="月份" value={queryState.month} options={(monthCalendar ?? []).map(({ month }) => ({ value: month, label: month }))} onChange={month => change({ month })} />;
  // 排序项和方向共用一个下拉（ST-05）。
  const sortChoices = analyticsSortOptions(queryState)
    .flatMap(x => { const [down, up] = sortDirectionText(x.value); return [{ value: `${x.value}:DESC`, label: `${x.label} · ${down}` }, { value: `${x.value}:ASC`, label: `${x.label} · ${up}` }]; });
  const perfSortShown = allowsPerformanceSort(queryState, scope);
  const sortValue = queryState.sortKey ? `${queryState.sortKey}:${queryState.direction ?? "DESC"}` : queryState.view === "AGENTS" ? "BOUND_CUSTOMER_COUNT:DESC" : "";
  const sortField = queryState.view !== "OVERVIEW" && <FilterField label="排序"><Select aria-label="排序" value={sortValue} options={[...(queryState.view === "AGENTS" ? [] : [{ value: "", label: "默认顺序" }]), ...(perfSortShown ? [{ value: "PERFORMANCE_AMOUNT:DESC", label: "累计业绩额 · 从高到低" }] : []), ...sortChoices]}
    onChange={value => { if (value === "PERFORMANCE_AMOUNT:DESC") { change({ sortKey: "PERFORMANCE_AMOUNT", direction: "DESC" }); return; } if (!value) { change({ sortKey: undefined, direction: undefined }); return; } const [key, direction] = value.split(":"); const found = SORT_OPTIONS[queryState.view].find(x => x.value === key); if (found) change({ sortKey: found.value, direction: direction === "ASC" ? "ASC" : "DESC" }); }} /></FilterField>;
  const caption = queryState.basis === "PERIOD_EVENT" ? `统计 ${queryState.month} 当月发生的业务（${businessZone().label}）；绑定和设备按当前状态` : queryState.basis === "CURRENT_ASSET" ? "按当前设备和活跃状态统计；不含首充和累计资金" : "按客户注册以来的累计数据统计，不是本月新增";
  const activityDays = (data?.selectedCurrent ?? data?.scopeSummary.current ?? scopeCurrent)?.activity.window.days ?? null;
  const activityWindowText = activityDays ? `近 ${activityDays} 天` : "当前统计期";
  const currencyUnit = nexGridBrandText(currency);
  const customerCondFollow = queryState.basis === "PERIOD_EVENT"
    ? `期间按 ${queryState.month} 发生时归属 · 首充按注册以来 · 活跃按${activityWindowText} · 充值、邀请累充排序按 ${currencyUnit}`
    : queryState.basis === "CURRENT_ASSET"
      ? `按当前设备 · 不取历史首充和累计业绩额 · 活跃按${activityWindowText}`
      : `按现在名下客户 · 首充按注册以来 · 活跃按${activityWindowText} · 充值、邀请累充排序按 ${currencyUnit}`;
  const anomalyCount = !isPersonal && isCustomerStatistics
    ? (queryState.agentId === undefined
        ? (data?.view === "CUSTOMERS" ? data.scopeSummary.anomaly : (queryState.groupId === undefined ? scope.scopeSummary.anomaly : null))
        : (queryState.groupId === undefined ? scope.scopeSummary.anomaly : null))
    : null;
  const openAnomalyCustomers = () => {
    setKeyword("");
    change({
      view: "CUSTOMERS",
      category: "ANOMALY",
      agentId: undefined,
      bindingSource: undefined,
      opportunity: undefined,
      keyword: undefined,
      firstState: "ALL",
      filter: "ALL",
    });
  };
  const customerTeamExplain = isCustomerStatistics && (isCustomerTeamShell || isCustomerTeamNoStats)
    ? <p>团队列固定为累计 USDT，按当前邀请关系统计，和奖励结算记录不一定一致；带下划线的人数可点开名单，其余团队数和金额只显示。</p>
    : null;
  const calendarBlocked = queryState.basis === "PERIOD_EVENT" && (!monthCalendar || monthCalendar.length === 0);
  const cancelLoading = () => {
    controllerRef.current?.abort();
    generation.current++;
    setLoading(false);
    setCancelled(true);
    setPendingPager(null);
    setData(null);
  };
  const clearAnalyticsFilters = () => {
    setKeyword("");
    change({ groupId: undefined, agentId: undefined, basis: defaultBasis, keyword: undefined, firstState: "ALL", filter: "ALL", category: "ALL", sortKey: undefined, direction: undefined });
  };
  const canClearAnalyticsFilters = activeConditions.length > 0 || queryState.basis !== defaultBasis;
  return <section ref={workbenchRef} className="sa-workbench" {...tabIds.panel(currentTab)}>
    {header}
    {!isPersonal && <M1LiveService ctx={ctx} sessionsReachable={sessionsReachable} />}
    {recoveryNotice}
    {navigation}
    {transferNotes}
    {isPersonal && <div hidden={section !== "personal"}><M1PersonalWorkbench {...sectionRead} teamList={personalTeam} onInvitationProjection={setInvitationProjection}
      permission="agent" ctx={ctx} view="customers" active={section === "personal"} onViewChange={() => setSection("personal")} /></div>}
    {!isPersonal && section === "pool" && <M1SupervisorPool {...sectionRead} revision={scopeRefresh} permission={leadPermission} toast={ctx.toast} initialGroupId={homeGroupId} />}
    {!isPersonal && section === "team" && <M1GroupManagement {...sectionRead} mode={mode} initialGroupId={initialGroupId ?? homeGroupId?.toString()} actions={<SupportSeatRolesButton permission={leadPermission} ctx={ctx} />} onChanged={() => { teamChanged.current = true; controllerRef.current?.abort(); generation.current++; setData(null); setProfileId(null); }} onViewCustomers={(groupId, category) => {
      managementCustomerGroup.current = groupId;
      managementReturnQuery.current = changeAnalyticsQuery(queryState, { groupId, view: "CUSTOMERS", basis: "CURRENT_CUSTOMER_HISTORY", category, agentId: undefined, keyword: undefined, firstState: "ALL", filter: "ALL" });
      setKeyword(""); setSection("stats"); setScope(null); setScopeRetry(n => n + 1);
    }} />}
    {!isPersonal && section === "mine" && ownWorkbench}
    {section === "exports" && !!exportsPorts?.persona.canReadMine && <PerfExportRecords ports={exportsPorts} onRefreshingChange={setExportRecordsRefreshing} />}
    {exportDialog}
    {showPersonalPeriod && monthCalendar && calendarError && <Notice tone="warn" title={m1Stale(personalPeriod?.asOf ?? scope.asOf)} action={<Button size="sm" onClick={() => setCalendarRetry(n => n + 1)}>重试</Button>}>{calendarError}</Notice>}
    {showPersonalPeriod && personalPeriod && personalPeriodError && <Notice tone="warn" title={m1Stale(personalPeriod.asOf)} action={<Button size="sm" onClick={() => setPersonalPeriodRetry(n => n + 1)}>重试</Button>}>{personalPeriodError}</Notice>}
    {showPersonalPeriod && <MergedPeriodPerfPanel perf={perf.period} month={monthCalendar?.length ? queryState.month : ""} asOf={personalPeriod?.asOf}
      monthOptions={monthOptions} onMonthChange={month => change({ month })}
      currency={currency} onCurrencyChange={currency => change({ currency })}
      onRefresh={() => refreshScope()}
      current={{ bound: { confirmed: scope.scopeSummary.bound }, activityWindowDays: scopeCurrent.activity.window.days, asOf: scope.asOf, delayMinutes: analyticsDelayMinutes(scope),
        active: coveredCount(scopeCurrent.activity.active, [scopeCurrent.activity.status, scopeCurrent.activity.window.status]) }}
      firstSources={{ deposits: firstSources?.deposits, purchases: firstSources?.purchases }} onOpenFirstSource={setPeriodDetail}
      onDrillBound={() => drill({ view: "CUSTOMERS", category: "BOUND", basis: "CURRENT_CUSTOMER_HISTORY", filter: "ALL", firstState: "ALL" })}
      onDrillActive={() => drill({ view: "ACTIVITY", category: "BOUND", basis: "CURRENT_ASSET", filter: "WINDOW_ACTIVE" })}
      onDrillFirstCharge={() => drill({ view: "CUSTOMERS", basis: "PERIOD_EVENT", firstState: "CONFIRMED", filter: "ALL" })}
      status={!monthCalendar ? calendarDenied ? "denied" : calendarError ? { title: "业绩月份加载失败", error: calendarError, onRetry: () => setCalendarRetry(value => value + 1) } : "loading"
        : personalPeriodError && !personalPeriod ? { error: personalPeriodError, onRetry: () => setPersonalPeriodRetry(value => value + 1) }
        : !personalPeriod && monthCalendar.some(entry => entry.month === queryState.month) ? "loading" : undefined}
      detail={{ loading: eventsOpen && !events, error: eventError || undefined }}
      onDetail={personalPeriod?.performance?.period ? openEvents : undefined} />}
    {eventsOpen && events && <PerfEventsDrawer events={eventsPerf(events)} page={events.pageNum} pageSize={events.pageSize}
      total={events.total} observedTotal={events.observedTotal} canContinue={events.canContinue && events.version !== null}
      loading={events.pageNum !== eventPage.number || events.pageSize !== eventPage.size}
      sizes={ANALYTICS_SIZES} onPageSize={size => setEventPage({ number: 1, size })}
      onPage={number => { if (events.version) setEventPage({ number, size: events.pageSize, version: events.version }); }}
      onClose={closeEvents} />}
    {showStatistics && <Panel className="sa-stats" title={isPersonal ? "本人客户画像" : currentTab === "customers" ? mode === "ALL" ? "全部客户" : "负责组客户" : mode === "ALL" ? "平台运营总览" : "我的分组数据"}
      sub={<>
        <span>{waitingForGroup ? "—" : selectedGroup?.name || (queryState.groupId ? "组名未同步" : isPersonal ? "本人当前客户" : mode === "ALL" ? "全部获准客服范围" : `全部负责组 · ${groups.length} 个`)}{isCustomerStatistics || queryState.basis === "CURRENT_ASSET" ? "" : ` · ${nexGridBrandText(currency)}`}{data ? <> · <AnalyticsFreshness asOf={data.asOf} delayMinutes={delayMinutes} label="" explain={false} onRefresh={() => refreshScope()} />{statisticsSyncing ? " · 数据仍在同步" : ""}</> : <> · {businessZone().label}</>}</span>
        {!isPersonal && isCustomerStatistics && queryState.category !== "ANOMALY" && anomalyCount !== null && anomalyCount > 0 && (
          <button
            type="button"
            className="m1-cust-anomaly-btn"
            disabled={loading}
            onClick={openAnomalyCustomers}
          >
            <TriangleAlert size={13} strokeWidth={2} aria-hidden />
            <span>归属异常 {fmtNum(anomalyCount)} 位</span>
            <ChevronRight size={12} strokeWidth={1.9} aria-hidden />
          </button>
        )}
        {isCustomerStatistics && !isCustomerActivityMode && (isCustomerTeamShell || isCustomerTeamNoStats) && (
          <span className="m1-panel-hint">
            团队列里带<span className="tm-hint-u">下划线</span>的人数可点开名单，其余团队数和金额只显示
            {isCustomerTeamPublished && growthNote && ` · ${growthNote}`}
          </span>
        )}
      </>}
      actions={isCustomerStatistics ? <>
        {isCustomerTeamShell && growthEnabled && (!isCustomerActivityMode || ["recentTeamAmount", "recentDirectAmount", "recentDirectPaidCount"].some(key => customerColumns.isVisible(key)) || (customerQuery.teamSort ? TEAM_GROWTH_SORTS.includes(customerQuery.teamSort as typeof TEAM_GROWTH_SORTS[number]) : false)) && (
          <TeamWindowSwitch
            compact
            value={queryState.teamWindow ?? DEFAULT_TEAM_WINDOW}
            disabled={teamControlsDisabled}
            onChange={next => change({ teamWindow: next })}
          />
        )}
        <CustomerSortControls
          query={customerQuery}
          currency={currency}
          personal={isPersonal}
          perfSortShown={perfSortShown}
          teamMode={customerTeam?.mode}
          canTeamSort={isCustomerTeamShell}
          disabled={!!queryState.opportunity || (isCustomerTeamShell ? teamControlsDisabled : loading)}
          onChange={change}
        />
        {!isPersonal && customerPresets}
        {(isCustomerTeamShell || !isPersonal) && (
          <ColumnPicker
            columns={customerColumns}
            title="显示更多列"
            sub="按账号记住你的选择。"
            groupHints={{ 团队: "只显示，不能点" }}
            groupNotes={{ 团队: "累计 USDT，不随月份、统计规则、币种变" }}
            showLockedAsNote
            disabled={columnsDisabled && !(loading && deviceRead.adding && custRecords)}
          />
        )}
      </> : undefined}
      explain={isPersonal ? <><p>你现在名下的客户。累计业绩额是这位客户自 2026-11-20 22:57 起的入金减提现。</p><p>{caption}。{updateNote}</p>{customerTeamExplain}</>
        : mode === "MANAGED" ? currentTab === "customers" ? <><p>只算你负责的组：{groups.map(g => g.name || "组名未同步").join("、") || "—"}。别的组、未分配和归属未知的业绩不在这里。</p><p>{updateNote}</p>{customerTeamExplain}</>
          : <><p>只算你负责的组：{groups.map(g => g.name || "组名未同步").join("、") || "—"}。</p><p>别的组不在这里。</p><p>未分配和归属未知的业绩只有超级管理员能看。</p><p>{updateNote}</p></>
        : <><p>期间业绩按所选月份里发生的业务和当时的归属算；当前客户累计按现在的客户算，自 2026-11-20 22:57 起。</p><p>{caption}。{updateNote}</p>{customerTeamExplain}</>} explainLabel={`${isPersonal ? "本人客户画像" : currentTab === "customers" ? mode === "ALL" ? "全部客户" : "负责组客户" : mode === "ALL" ? "平台运营总览" : "我的分组数据"}的说明`}>
      {restoreNotice && <Notice tone="warn" action={<Button ref={restoreNoticeActionRef} size="sm" type="button" onClick={() => setRestoreNotice("")}>知道了</Button>}>{restoreNotice}</Notice>}
      {(isPersonal || queryState.view !== "CUSTOMERS") && <PageTabs level={2} label="数据视角" value={queryState.view} items={DATASETS.filter(x => isPersonal ? !["OVERVIEW", "AGENTS"].includes(x.value) : x.value !== "CUSTOMERS")} onChange={value => change({ view: value, ...(value === "DEVICES" ? { basis: "CURRENT_ASSET" as const } : {}) })} />}
      {/* 总览只有三个范围控件：包一层让三格等宽铺开（样式见 m1-analytics-workbench.css）。 */}
      <div className={queryState.view === "OVERVIEW" ? "m1-overview-filter" : undefined}>
      <FilterBar onSubmit={() => change({ keyword: keyword.trim() || undefined })} querying={loading} action={queryState.view === "OVERVIEW" ? <></> : <Button type="submit">查询</Button>} onClear={clearAnalyticsFilters} canClear={canClearAnalyticsFilters}
        sort={!isPersonal && !isCustomerStatistics ? sortField : undefined}
        moreCount={isCustomerStatistics ? activeConditions.filter(condition => condition.key === "firstState").length : activeConditions.filter(condition => ["basis", "firstState", "direction"].includes(condition.key)).length}
        applied={activeConditions.map(condition => ({ key: condition.key, label: condition.label, onRemove: () => { if (condition.key === "keyword") setKeyword(""); change(condition.remove); } }))}
        more={queryState.view === "OVERVIEW" ? undefined : isCustomerStatistics ? (
          <AnalyticsSelect label="首充状态" value={queryState.firstState ?? "ALL"} options={queryState.basis === "CURRENT_ASSET" ? [FIRST_OPTIONS[0]] : FIRST_OPTIONS} onChange={value => { const found = FIRST_OPTIONS.find(x => x.value === value); if (found) change({ firstState: found.value }); }} />
        ) : <>
        {basisField}
        {queryState.basis === "PERIOD_EVENT" && monthField}
        <AnalyticsSelect label="币种" value={currency} options={[{ value: "USDT", label: "USDT" }, { value: "UVT", label: "UVT" }]} onChange={value => { if (value === "USDT" || value === "UVT") change({ currency: value }); }} />
        {isPersonal && sortField}
        {queryState.view === "ACTIVITY" && <><AnalyticsSelect label="首充状态" value={queryState.firstState ?? "ALL"} options={queryState.basis === "CURRENT_ASSET" ? [FIRST_OPTIONS[0]] : FIRST_OPTIONS} onChange={value => { const found = FIRST_OPTIONS.find(x => x.value === value); if (found) change({ firstState: found.value }); }} /></>}
</>}>
        {/* 负责组是范围控件：放在筛选条同一行最左（ST-15、ST-16）。 */}
        {!isPersonal && <FilterField label="负责组"><Select aria-label="负责组范围" value={waitingForGroup ? "" : String(queryState.groupId ?? "all")} placeholder="—" onChange={selectGroup} options={[{ value: "all", label: mode === "ALL" ? "全部获准范围" : "全部负责组" }, ...groups.map(g => ({ value: g.groupId, label: g.name || "组名未同步" }))]} /></FilterField>}
        {queryState.view === "OVERVIEW" && <>{basisField}{queryState.basis === "PERIOD_EVENT" && monthField}</>}
        {queryState.view !== "OVERVIEW" && <FilterField label={isPersonal || queryState.view !== "AGENTS" ? "客户" : "客服"} grow><Input value={keyword} maxLength={200} onChange={event => setKeyword(event.target.value)} placeholder={isPersonal || queryState.view !== "AGENTS" ? "客户名称或用户编码" : "客服名字或登录名"} aria-label={isPersonal || queryState.view !== "AGENTS" ? "查询客户名称或用户编码" : "查询客服名字或登录名"} /></FilterField>}
        {["CUSTOMERS", "ACTIVITY"].includes(queryState.view) && <AnalyticsSelect label="服务状态" value={queryState.filter ?? "ALL"} options={isPersonal ? PERSONAL_FILTER_OPTIONS : FILTER_OPTIONS} onChange={value => change({ filter: value as AnalyticsQueryState["filter"] })} />}
      </FilterBar>
      </div>
      {isCustomerStatistics && (
        <div className="m1-cond-strip" aria-label="统计条件与说明">
          <div className="m1-cond-row" data-has-month={queryState.basis === "PERIOD_EVENT" ? "" : undefined}>
            <span className="m1-cond-lab">统计条件</span>
            <span className="m1-cond-field">
              <span className="m1-cond-k">统计规则</span>
              <Select
                aria-label="统计规则"
                value={queryState.basis ?? "CURRENT_CUSTOMER_HISTORY"}
                options={BASIS_OPTIONS}
                onChange={value => {
                  const found = BASIS_OPTIONS.find(x => x.value === value);
                  if (found) change({ basis: found.value });
                }}
              />
            </span>
            {queryState.basis === "PERIOD_EVENT" && (
              <span className="m1-cond-field">
                <span className="m1-cond-k">月份</span>
                <Select
                  aria-label="月份"
                  value={monthCalendar?.length ? queryState.month : ""}
                  disabled={!monthCalendar?.length}
                  placeholder="加载后可选"
                  options={(monthCalendar ?? []).map(({ month }) => ({ value: month, label: month }))}
                  onChange={month => change({ month })}
                />
              </span>
            )}
            <span className="m1-cond-field">
              <span className="m1-cond-k">币种</span>
              <Select
                aria-label="币种"
                value={currency}
                options={[{ value: "USDT", label: "USDT" }, { value: "UVT", label: "UVT" }]}
                onChange={value => { if (value === "USDT" || value === "UVT") change({ currency: value }); }}
              />
            </span>
            <span className="m1-cond-follow">{customerCondFollow}</span>
            {!isCustomerActivityMode && !isCustomerTeamLegacy && (
              <span className="m1-cond-fix">
                <Lock size={12} strokeWidth={2} aria-hidden />
                <span>
                  {isCustomerTeamShell
                    ? "团队列固定为累计 USDT，不随这几项变"
                    : "团队人数按当前邀请关系统计，不随这几项变"}
                </span>
              </span>
            )}
          </div>
          <div className="m1-cust-legend">
            {!isCustomerActivityMode && (
              <>
                <span><span className="m1-ld is-on" aria-hidden="true" />本统计期活跃</span>
                <span><span className="m1-ld is-off" aria-hidden="true" />本统计期未活跃</span>
              </>
            )}
            <span><span className="m1-ld-dash" aria-hidden="true">—</span>暂时无法确认，悬停看原因</span>
            <span>点客户名查看资料与记录</span>
            {!isCustomerActivityMode && (isCustomerTeamShell || isCustomerTeamNoStats) && (
              <span>团队按当前邀请关系统计，和奖励结算记录不一定一致</span>
            )}
          </div>
        </div>
      )}
      {isCustomerStatistics && isCustomerTeamPublished && teamList.updated && !loading && (
        <Notice tone="ok" action={<Button size="sm" type="button" onClick={teamList.dismissUpdated}>知道了</Button>}>
          <b>统计已更新到 {teamList.updated}。</b>按原来的筛选和排序回到第 1 页重读，没有把两份统计拼在一张表里。
        </Notice>
      )}
      {isCustomerStatistics && customerTeamFresh?.state === "delayed" && (
        <Notice tone="warn" action={<Button size="sm" type="button" loading={loading} onClick={() => setRetry(n => n + 1)}>刷新</Button>}>
          <b>{customerTeamFresh.text}。</b>团队人数、付费人数和订单额停在这一刻，刷新只重读，不会触发重算。
        </Notice>
      )}
      {isCustomerStatistics && customerTeamFresh?.state === "failed" && (
        <Notice tone="warn" action={<Button size="sm" type="button" loading={loading} onClick={() => setRetry(n => n + 1)}>刷新</Button>}>
          <b>{customerTeamFresh.text}。</b>最近一次团队统计没有算完，下一份算好后刷新就能看到。
        </Notice>
      )}
      {isCustomerStatistics && customerTeamFresh?.state === "unavailable" && (
        <Notice tone="warn" action={<Button size="sm" type="button" loading={loading} onClick={() => setRetry(n => n + 1)}>重读</Button>}>
          <b>团队统计暂不可用。</b>首份团队统计还没算出来，现在只显示直接、间接人数，可点开名单；付费人数、订单额和新增团队排序等统计出来后才有。
        </Notice>
      )}
      {!showPersonalPeriod && calendarError && monthCalendar && <Notice tone="warn" title={m1Stale(data?.asOf ?? scope.asOf)} action={<Button size="sm" onClick={() => setCalendarRetry(n => n + 1)}>重试</Button>}>{calendarError}</Notice>}
      {queryState.basis === "PERIOD_EVENT" && !monthCalendar && (calendarDenied ? <AnalyticsReadDenied compact /> : calendarError ? <BlockState state="error" compact title="统计月份加载失败" detail={calendarError} onRetry={() => setCalendarRetry(n => n + 1)} retryLabel="重试" />
        : <div className="sa-state" role="status">正在加载统计月份…</div>)}
      {queryState.basis === "PERIOD_EVENT" && monthCalendar?.length === 0 && <BlockState state="empty" title={calendarGeneration === "UPGRADING" ? "数据正在升级" : PERF_UNAVAILABLE_VALUE.reason} onRetry={() => setCalendarRetry(n => n + 1)} />}
      {error && data && <Notice tone="warn" title={m1Stale(data.asOf)} action={<Button size="sm" onClick={() => setRetry(n => n + 1)}>重试</Button>}>{error}</Notice>}
      {isCustomerStatistics ? !calendarBlocked && <>
        {sessionError && <TodoHoldNotice name={customerName(sessionError)} onRead={() => { const row = sessionError; setSessionError(null); openSessions(row); }} onDismiss={() => setSessionError(null)} />}
        <CustomerStatisticsTable
          data={data?.view === "CUSTOMERS" ? data : null}
          loading={loading}
          error={data ? "" : error}
          cancelled={cancelled}
          personal={isPersonal}
          query={customerQuery}
          currency={currency}
          groups={groups}
          isActivityLayout={isCustomerActivityMode}
          perf={perf}
          team={customerTeam}
          teamFresh={customerTeamFresh}
          isTeamShell={isCustomerTeamShell}
          columns={customerColumns}
          showInviter={custShowInviter}
          showInviteCounts={custShowInviteCounts}
          activityDays={activityDays}
          selectedInviteesId={inviteesView?.subject.targetId}
          session={!isPersonal ? sessionStart : undefined}
          openProfile={(id) => { setInviteesView(null); setProfileId(id); }}
          openInvitees={canOpenInvitees ? (target, trigger) => { inviteesTrigger.current = trigger ?? null; setProfileId(null); setInviteesView(target); } : undefined}
          onRetry={reloadFirstPage}
          onCancel={cancelLoading}
          waitingForGroup={waitingForGroup}
          canClearFilters={canClearAnalyticsFilters}
          onClearFilters={clearAnalyticsFilters}
        />
      </> : <>
      {loading && !data && <div className="sa-state" role="status">正在加载…<Button type="button" size="sm" onClick={cancelLoading}>取消</Button></div>}
      {error && !data ? <BlockState state="error" title="统计数据加载失败" detail={error}
        onRetry={reloadFirstPage} retryLabel={error.includes("第一页") ? "从第一页重新加载" : "重试"} /> : cancelled && <div className="sa-state" role="status">已取消加载，筛选条件不变。<Button type="button" size="sm" onClick={reloadFirstPage}>重试</Button></div>}
      {data && current && personnel && <>
        {(queryState.view === "OVERVIEW" || queryState.view === "FINANCE") && <Fold title="经营概况" summary={overviewSummary ?? fundsSummary[fundsCoverage(data.funds)]} explain={queryState.view === "OVERVIEW" && queryState.basis === "PERIOD_EVENT" && perf.attribution ? "业绩按所选月份发生时的归属算。当时还没分组的客服的业绩算给客服本人、不进组，所以组卡和下面两类加起来比总额少；在业绩榜里能看到。" : caption}>
          {queryState.view === "OVERVIEW" && queryState.basis !== "CURRENT_ASSET" && <ListBand className="m1-inset-band" label="经营概况" mode="summary" items={[
            ...(queryState.basis === "PERIOD_EVENT" ? [
              { key: "amount", label: "期间业绩额", dot: "all", value: perfText(perf.scope.period.amount), unit: perf.scope.period.amount.state === "complete" ? "USDT" : undefined, sub: perfNote(perf.scope.period.amount) } as ListBandItem,
              { key: "inflow", label: "客户入金", dot: "neutral", value: perfText(perf.scope.period.inflow), unit: perf.scope.period.inflow.state === "complete" ? "USDT" : undefined } as ListBandItem,
              { key: "withdrawal", label: "客户提现", dot: "neutral", value: perfText(perf.scope.period.withdrawal), unit: perf.scope.period.withdrawal.state === "complete" ? "USDT" : undefined } as ListBandItem,
            ] : [
              { key: "current", label: "当前客户累计业绩额", dot: "all", value: perfText(perf.scope.current), unit: perf.scope.current.state === "complete" ? "USDT" : undefined, sub: perfNote(perf.scope.current) } as ListBandItem,
            ]),
            // 当前客户只在统计条主显示一处，点开看客户表；下面一行不再重复「已绑定客户」（DP-61）。
            { key: "bound", label: "当前客户", dot: "neutral", value: data.scopeSummary.bound ?? "—", unit: data.scopeSummary.bound == null ? undefined : "位", onSelect: () => change({ view: "CUSTOMERS", category: "BOUND", firstState: "ALL", filter: "ALL" }), openLabel: "查看当前客户" } as ListBandItem,
          ]} />}
          <div className={`sa-metrics ${queryState.view === "OVERVIEW" ? "sa-metrics-overview" : ""}`} aria-label="所选范围汇总">
          {!isPersonal && <div><span>专属客服</span><CountValue count={personnel.serviceAccounts} label="专属客服" onClick={() => change({ view: "AGENTS" })} /></div>}
          {mode === "ALL" && <><div><span>主管</span><CountValue count={personnel.supervisors} label="主管账号；客服列表保留兼任标识" onClick={() => change({ view: "AGENTS" })} /></div><div><span>负责组</span><CountValue count={personnel.groups} label="负责组" onClick={() => change({ view: "OVERVIEW" })} /></div></>}
          {!isPersonal && !(queryState.view === "OVERVIEW" && queryState.basis !== "CURRENT_ASSET") && <div><span>已绑定客户</span><Numeric value={data.scopeSummary.bound === null ? null : String(data.scopeSummary.bound)} label="当前绑定客户" onClick={() => change({ view: "CUSTOMERS", category: "BOUND", firstState: "ALL", filter: "ALL" })} /></div>}
          <div><span>已首充客户 · 当前</span><CountValue count={current.firstConfirmed} label="当前客户已首充" onClick={() => change({ view: "CUSTOMERS", basis: "CURRENT_CUSTOMER_HISTORY", firstState: "CONFIRMED" })} /></div>
          <div><span>持有设备 · 当前</span><CountValue count={current.devices.held} label="当前持有设备" onClick={() => change({ view: "DEVICES", basis: "CURRENT_ASSET" })} /></div>
          {!isPersonal && <div><span>当前统计期活跃 · 当前</span><CountValue count={current.activity.active} coverage={[current.activity.status, current.activity.window.status]} label="当前统计期活跃" onClick={() => change({ view: "ACTIVITY", filter: "WINDOW_ACTIVE" })} /></div>}
          {/* 按当前设备不查历史资金（B80），旧口径格不出，免得看着像读取失败。 */}
          {!legacyInFold && queryState.basis !== "CURRENT_ASSET" && legacyFunds}
        </div>
        {legacyInFold && <Fold inset title="按订单和付款记录统计" summary={queryState.basis === "PERIOD_EVENT" ? "口径和上面的客户入金不同" : "口径和上面的累计业绩额不同"}><div className="sa-metrics" aria-label="按订单和付款记录统计">{legacyFunds}</div></Fold>}
        {queryState.view === "FINANCE" && <section className="sa-current-funds" aria-label="当前客户资金观测"><p>当前客户资金<Explain label="当前客户资金的说明" content="当前筛选客户的余额和提现，不受月份筛选；系统没有记下提现当时客户归谁。" /></p><div className="sa-inline-metrics">{(["balance", "successPrincipal", "successNet", "processingPrincipal"] as const).map(metric => {
          const amount = fundAmount(data.funds, metric, currency);
          return <div key={metric}><span>{fundLabels[metric]} / {nexGridBrandText(currency)}</span><Numeric kind="amount" cat={metric === "balance" ? "hold" : "flow"} value={amount.confirmed} observed={amount.observed} label={fundLabels[metric] + " " + nexGridBrandText(currency)} onClick={() => setFundMetric(metric)} /></div>;
        })}</div></section>}
        {queryState.view === "OVERVIEW" && <div className="sa-coverage"><div><span>待分配</span><Numeric value={data.scopeSummary.pending === null ? null : String(data.scopeSummary.pending)} label="待分配客户，打开待分配客户池" onClick={() => openTab("pool")} /></div><div><span>归属异常</span><Numeric value={data.scopeSummary.anomaly === null ? null : String(data.scopeSummary.anomaly)} label="归属异常" onClick={() => change({ view: "CUSTOMERS", category: "ANOMALY", firstState: "ALL", filter: "ALL" })} /></div></div>}</Fold>}
        {queryState.view === "OVERVIEW" ? <>
          {queryState.groupId === undefined && <section className="sa-group-comparison" aria-label="负责组概览">
            <div className="sa-group-head"><h3>负责组</h3><Explain label="负责组的说明" content={queryState.basis === "PERIOD_EVENT" ? "期间业绩额按发生时所在的组算。当前客户累计业绩额按组里现在的客户算，自 2026-11-20 22:57 起。" : queryState.basis === "CURRENT_ASSET" ? "按组里现在的客户持有的设备算；点数字看设备列表。" : "按组里现在的客户算累计业绩额，自 2026-11-20 22:57 起；点数字看客户表。"} /><span className="rd-note">{data.scopeSummary.groups.length > 4 ? `展示 4 / ${data.scopeSummary.groups.length} 组` : `${data.scopeSummary.groups.length} 组`}{groupsGap ? ` · ${groupsGap}` : ""}</span></div>
            <ul>{data.scopeSummary.groups.slice(0, 4).map(group => {
              const gp = perf.groups[group.groupId], period = gp?.period ?? PERF_UNAVAILABLE_VALUE, cumulative = gp?.current ?? PERF_UNAVAILABLE_VALUE;
              const keyValue = queryState.basis === "CURRENT_ASSET" ? null : queryState.basis === "PERIOD_EVENT" ? period : cumulative;
              return <li key={group.groupId}>
              <button type="button" className="sa-group-name" title={group.name ?? "组名未同步"} onClick={() => change({ groupId: group.groupId, view: "AGENTS" })}>{group.name || "组名未同步"}</button>
              <div className="sa-group-key"><span>{queryState.basis === "PERIOD_EVENT" ? `期间业绩额 · ${queryState.month}` : queryState.basis === "CURRENT_ASSET" ? "持有设备 · 当前" : `当前客户累计业绩额 · ${PERF_SINCE}`}</span>
                <strong>{keyValue ? <><button type="button" className={`rd-link sa-number sa-link${catClass("flow", perfText(keyValue))}`} title={perfNote(keyValue)} onClick={() => change({ groupId: group.groupId, view: queryState.basis === "PERIOD_EVENT" ? "OVERVIEW" : "CUSTOMERS" })}>{perfText(keyValue)}</button>{keyValue.state === "complete" && <small>USDT</small>}</>
                  : <><CountValue count={group.current.devices.held} label="组持有设备" onClick={() => change({ groupId: group.groupId, view: "DEVICES", basis: "CURRENT_ASSET" })} />{countValue(group.current.devices.held) !== null && <small>台</small>}</>}</strong></div>
              <dl className="rd-stat-rows">
                {queryState.basis === "PERIOD_EVENT" && <div className="rd-stat-row"><dt>当前客户累计业绩额</dt><dd><button type="button" className={`rd-link sa-number sa-link${catClass("flow", perfText(cumulative))}`} title={perfNote(cumulative)} onClick={() => change({ groupId: group.groupId, view: "CUSTOMERS", basis: "CURRENT_CUSTOMER_HISTORY" })}>{perfText(cumulative)}</button>{cumulative.state === "complete" && " USDT"}</dd></div>}
                <div className="rd-stat-row"><dt>当前客户</dt><dd><Numeric value={group.total === null ? null : String(group.total)} label="组当前客户" onClick={() => change({ groupId: group.groupId, view: "CUSTOMERS" })} />{group.total !== null && " 位"}</dd></div>
                <div className="rd-stat-row"><dt>专属客服</dt><dd><CountValue count={group.personnel.serviceAccounts} label="组专属客服" onClick={() => change({ groupId: group.groupId, view: "AGENTS" })} />{countValue(group.personnel.serviceAccounts) !== null && " 位"}</dd></div>
              </dl>
            </li>; })}</ul>
          </section>}
          {perf.attribution && queryState.basis === "PERIOD_EVENT" && queryState.groupId === undefined && <section className="sa-group-comparison m1-attribution" aria-label="不在负责组里的业绩">
            <div className="sa-group-head"><h3>不在负责组里的业绩</h3><Explain label="不在负责组里的业绩的说明" content="只有超级管理员看得到。这两类不算给任何客服，没有明细。" /><span className="rd-note">2 类 · {queryState.month}</span></div>
            <ul>{([["未分配", perf.attribution.unassigned, "当时没有绑定客服的客户的业绩。"], ["归属未知", perf.attribution.unknown, "金额已核；查不清当时归哪位客服，不算给任何客服，不用处理。"]] as const).map(([label, value, explain]) => <li key={label}>
              <span className="m1-bucket-name">{label}<Explain label={`${label}的说明`} content={explain} /></span>
              <div className="sa-group-key"><span>业绩额 · {queryState.month}</span><strong><span className={catClass("flow", perfText(value))}>{perfText(value)}</span>{value.state === "complete" && <small>USDT</small>}</strong></div>
            </li>)}</ul>
          </section>}
          {noManagedGroups && <BlockState state="empty" title="当前没有负责组。" />}
        </> : <>
          {sessionError && <TodoHoldNotice name={customerName(sessionError)} onRead={() => { const row = sessionError; setSessionError(null); openSessions(row); }} onDismiss={() => setSessionError(null)} />}
          <AnalyticsTable invitationProjection={invitationProjection} data={data} currency={currency} drill={change} openProfile={(id) => { setInviteesView(null); setProfileId(id); }} openInvitees={canOpenInvitees ? (target, trigger) => { inviteesTrigger.current = trigger ?? null; setProfileId(null); setInviteesView(target); } : undefined} selectedInviteesId={inviteesView?.subject.targetId} session={undefined} perf={perf} query={queryState} onSourceRefreshed={setData} onSourceDenied={invalidateAgentScope} onAgentMissing={reloadAfterMissingAgent} canClearFilters={canClearAnalyticsFilters} onClearFilters={clearAnalyticsFilters} /></>}
      </>}
      </>}
      {pager && <AnalyticsPagination data={pager} page={queryState.pageNum} pageSize={queryState.pageSize ?? ANALYTICS_SIZES[0]} sizes={ANALYTICS_SIZES} loading={statisticsReading || !!scopeBlock || !!error || !data} onPage={page} onPageSize={pageSize => change({ pageSize })} />}
      {data && queryState.view !== "OVERVIEW" && data.versionState === "UNKNOWN" && <p className="sa-disclosure">这份数据还在变，暂时不能翻页；请刷新后重试。</p>}
    </Panel>}
    {unavailableAgentDrawer}
    {(showStatistics || periodDetail) && fundSource && <M1StatisticDetails key={`${periodDetail ?? fundMetric}:${fundSource.kind === "fund" ? fundSource.origin.asOf : ""}`} source={fundSource} onClose={() => { setFundMetric(null); setPeriodDetail(null); }} onInvalid={invalidateFund} />}
    {commonDialogs}
  </section>;
}

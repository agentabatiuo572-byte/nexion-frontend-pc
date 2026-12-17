"use client";

/**
 * 今日概览（首页 /）。「今天」面板：结论句是头，下面是要处理的事和资金安全；再下面是经营数据；其余五块为常开卡片。
 * 一屏只有一条结论横幅（VS-23）：资金告警把可覆盖天数和建议并进这一句，不再另起一条。
 * 所有运营角色都能进，每块看自己的读权限，没有权限的块不出现、不发请求（重构说明 5.7）。
 * 每块各自加载、各自报错，一块失败不挡别的块（5.6）。业务处理跳业务页；资金快照导出先登记理由再下载。
 */
import "./overview/b-domain.css";
import "./command-center/support/shared.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { Button, Fact, Facts, InlineRetry, Notice, PageHeader, RdPage, StatusTag } from "@/app/components/rd";
import { BDomainWarnings } from "@/app/components/dashboard/b-domain-state";
import type { A2OperationRow } from "@/lib/admin/a2-client";
import { useShellApprovals, readShellCalendar } from "@/lib/admin/shell-reads";
import { approvalActionName } from "@/lib/admin/a2-approval-text";
import { B0_BANK_REVIEW_PATH, B0_SUPPORT_TODO_PATH, b0Blocks, showsB0Flow } from "@/lib/admin/b0-access";
import { compareDecimal } from "@/lib/admin/f1-rank-benefit";
import { COVER_UNCOMPUTABLE_COPY, coverDaysText } from "@/lib/admin/treasury-cover-days";
import { fetchB0Business, fetchB0Devices, fetchB0ExchangeQueue, fetchB0Kpis, fetchB0PromotionUnfulfilled, fetchB0Redemption, fetchB0ReferralPending } from "@/lib/admin/b0-client";
import { useBDomainDashboard } from "@/lib/admin/b-client";
import { fetchB2LiquidityHistory } from "@/lib/admin/b-restoration-client";
import { fetchB2Reserve } from "@/lib/admin/b2-client";
import { businessClock, businessReadClock, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { DAILY_REPORT_PATH, fetchHomeYesterday } from "@/lib/admin/daily-report-client";
import { fetchD1TopupOverview, fetchD2Withdrawals } from "@/lib/admin/d-client";
import { countSupportTodo, watchSupportTodo } from "@/app/components/shell/use-service-badges";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import { PERSONAL_TODO_HOME, SUPPORT_TODO_HOME } from "@/lib/admin/support-todo-route";
import { opsAlertHref, refreshJ1DutyAlerts, useJ1DutyAlerts } from "@/lib/admin/ops-dashboard-client";
import { B5_FROM_HOME, B5_PATH } from "@/lib/admin/risk-feed";
import { riskCategoryRows, riskCategoryTitle } from "./overview/risk-radar/categories";
import { fmtNum } from "@/lib/format";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { getB0PageGuide } from "@/lib/admin/page-guides";
import { readSupportHomeState } from "@/lib/nav/support-home";
import { useReach } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { OperationConfirmModal, usePendingReplayDeadline } from "@/app/components/domain-views/design-kit";
import { downloadB0Snapshot, pendingB0Export } from "@/lib/admin/b0-export-client";
import { isRetryExpired } from "@/lib/admin/pending-mutation-store";
import { toast } from "@/lib/store/ui";
import { shownBusinessPeriod, usePeriodChoice } from "./command-center/period";
import { HomeBento, HomeBusiness, HomeCurrent, HomeFund, HomePending, HomeStatusBanner, HomeYesterdayCard } from "./command-center/home";
import { homeBusinessData } from "./command-center/home-business-data";
import { B0_EXPORT_READ_REQUIRED, HomeFundExplain, HomeHeaderMeta } from "./command-center/home-header";
import { homeMetricHref, homeSystemWithdrawalsHref } from "./command-center/home-links";
import { availableGates, FlowFold, FundFold, FunnelFold, HomeRiskLink, KpiFold, pressureLevel, RiskFold, runwayDueTotal } from "./command-center/folds";
import { riskSummaryRow, type PendingFailure, type PendingRow } from "./command-center/pending";
import { fundLevel, statusSentence } from "./command-center/status";
import { useBlock, type Block } from "./command-center/use-block";
import { registerOverviewBlocks } from "@/lib/admin/overview-read-scheduling";
import { SupportExtraOpsSlot } from "./command-center/support/cards-section";
import { useSupportHomeContext, type SupportHomeContext } from "./command-center/support/home-context";
import { useAdminHomeExtension, type AdminHomeExtension } from "./command-center/support/admin/extension";
import { ManagedHomeEntry } from "./command-center/support/managed/entry";
import { PersonalHomeEntry } from "./command-center/support/personal/entry";

const RESERVE_PAGE = "/overview/dual-ledger";
const BANK_REVIEW_PAGE = `${B0_BANK_REVIEW_PATH}?tab=bank&bankSettlementStatus=MANUAL_REVIEW`;
const BANK_REVIEW_LABEL = "越南盾充值待人工复核";
const B0_EXPORT_EXPIRED = "已超过 24 小时，不能再重试。如需重新导出，请先联系值班人员到操作记录核对。";

const REVIEW_PENDING = "REVIEW_PENDING";
const TX_ORPHANED = "TX_ORPHANED";
const countReviewPending = async (signal?: AbortSignal) => (await fetchD2Withdrawals({ status: REVIEW_PENDING, pageNum: 1, pageSize: 1 }, signal)).total;
const countOrphaned = async (signal?: AbortSignal) => (await fetchD2Withdrawals({ status: TX_ORPHANED, pageNum: 1, pageSize: 1 }, signal)).total;
/** 提现审核页「系统处理中」分组的状态（d2-withdrawals.tsx STATUS_GROUPS），那页也是一个状态一个请求，数一致。 */
const SYSTEM_PROCESSING = ["SUBMITTED", "EXTENDED_HOLD", "REVIEW_PASSED", "PROCESSING", "SENT"];
const countSystemProcessing = async (signal?: AbortSignal) => (await Promise.all(SYSTEM_PROCESSING.map((status) => fetchD2Withdrawals({ status, pageNum: 1, pageSize: 1 }, signal)))).reduce((sum, page) => sum + page.total, 0);

// Join shell reads immediately on mount (including failures); only pace independent requests.
registerOverviewBlocks([
  fetchB2Reserve, fetchB2LiquidityHistory, fetchB0Business, fetchB0Devices,
  fetchB0ExchangeQueue, fetchB0ReferralPending, fetchB0PromotionUnfulfilled, fetchD1TopupOverview,
  fetchB0Redemption, fetchB0Kpis, countReviewPending, countSystemProcessing, countOrphaned,
]);

/** 接口给的角色，认不出写「其他」，不丢这一条（B0-H06）。 */
function approvalOwner(row: A2OperationRow): PendingRow["owner"] {
  const gate = `${row.roleGate} ${row.operatorRole}`.toLowerCase();
  if (gate.includes("财务") || gate.includes("finance")) return "财务";
  if (gate.includes("风控") || gate.includes("risk")) return "风控";
  if (gate.includes("内容") || gate.includes("content")) return "内容";
  if (gate.includes("增长") || gate.includes("growth")) return "增长";
  if (gate.includes("客服") || gate.includes("support")) return "客服";
  if (gate.includes("审计") || gate.includes("auditor")) return "审计";
  if (row.type === "fund") return "财务";
  if (row.type === "sos") return "风控";
  return "其他";
}

export default function CommandCenter() {
  const session = useAdminAuth((state) => state.session);
  const params = useSearchParams();
  const state = useMemo(() => readSupportHomeState(session, params), [session, params]);
  // One inbox baseline for the entire authorized home, independent of the selected view and group.
  const home = useSupportHomeContext(session, state);
  if (!home) return null;
  return state.mode === "ALL" ? <AdminOverview home={home} /> : <OperationsOverview home={home} />;
}

function AdminOverview({ home }: { home: SupportHomeContext }) {
  const extension = useAdminHomeExtension(home);
  return <OperationsOverview home={home} extension={extension} />;
}

/** The original overview and the optional A6 area share the same reads, permissions and retries. */
function OperationsOverview({ home, extension }: { home: SupportHomeContext; extension?: AdminHomeExtension }) {
  const { session, state, refreshKey } = home;
  const [exportConfirm, setExportConfirm] = useState<{ adminId: number; snapshotJson: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const canExport = session.role === "superadmin" && session.authorities.includes("overview_b0_export");
  const pendingExport = session ? pendingB0Export(session.adminId) : undefined;
  usePendingReplayDeadline(pendingExport?.expiresAt);
  const reach = useReach();
  const blocks = useMemo(() => b0Blocks(session.authorities, session.role,
    reach(B0_SUPPORT_TODO_PATH), session.supportReadModes, session.supportScopedReader, state.view),
  [session, reach, state.view]);
  const canShowBankReview = blocks.bankManualReview && Boolean(homeMetricHref("deposits", reach));
  const canReadDailyReport = reach(DAILY_REPORT_PATH);
  const dailyReportHref = canReadDailyReport ? DAILY_REPORT_PATH : undefined;
  const withdrawHref = blocks.withdrawals ? homeMetricHref("withdrawals", reach) : undefined;
  const devicesHref = blocks.devices ? homeMetricHref("devices", reach) : undefined;
  const canReadApprovals = blocks.approvals && reach("/platform/audit");
  const canReadJ1 = blocks.j1 && reach("/emergency/kill-switch");
  const canConfirmCoverage = blocks.fund && reach(RESERVE_PAGE);

  const bDomain = useBDomainDashboard(blocks.fund);
  const canReachRiskRadar = reach(B5_PATH, "overview_b5_read");
  const canReadRiskFeed = blocks.fund && canReachRiskRadar;
  const pendingRisk = useBDomainDashboard(canReadRiskFeed, "OPEN_BY_CATEGORY");
  const reserve = useBlock(fetchB2Reserve, blocks.fund && blocks.coverDays, refreshKey, true);
  const flows = useBlock(fetchB2LiquidityHistory, blocks.netFlow, refreshKey);
  const showBusiness = blocks.moneyFlows || blocks.sales || blocks.newUsers || blocks.activeUsers;
  const business = useBlock(fetchB0Business, showBusiness, refreshKey);
  // 手动刷新只强制这一次；重显时与外壳共用日历、待审批，不重复发起强制读取。
  const lastCalendarRefresh = useRef(0);
  const loadYesterday = useCallback(() => {
    const force = lastCalendarRefresh.current !== refreshKey;
    lastCalendarRefresh.current = refreshKey;
    return fetchHomeYesterday(readShellCalendar(force));
  }, [refreshKey]);
  const yesterday = useBlock(loadYesterday, canReadDailyReport, refreshKey, true);
  const devices = useBlock(fetchB0Devices, blocks.devices, refreshKey);
  const exchangeQueue = useBlock(fetchB0ExchangeQueue, blocks.exchangeQueue, refreshKey);
  const referralRewards = useBlock(fetchB0ReferralPending, blocks.referralRewards, refreshKey);
  const promotionRewards = useBlock(fetchB0PromotionUnfulfilled, blocks.promotionRewards, refreshKey);
  const topup = useBlock(fetchD1TopupOverview, blocks.topup, refreshKey);
  const redemption = useBlock(fetchB0Redemption, blocks.redemption, refreshKey, true);
  const kpis = useBlock(fetchB0Kpis, blocks.kpi, refreshKey, true);
  const approvals = useShellApprovals(canReadApprovals, { refreshKey: 0 });
  // 待审核按提现读权读：提现审核页可达时写在待处理，不可达时写在提现卡上，都要有这个数。
  const reviewPending = useBlock(countReviewPending, blocks.withdrawals, refreshKey);
  const systemProcessing = useBlock(countSystemProcessing, blocks.withdrawals, refreshKey);
  const orphaned = useBlock(countOrphaned, Boolean(withdrawHref), refreshKey);
  // 有 M 读权限但没有客服读取范围的账号，接口回 403，这一行不出现，不算读取失败。
  const canReadSupportTodo = blocks.support;
  const authEpoch = useAdminAuth((state) => state.authEpoch);
  const sessionKey = adminShellSessionKey(session, authEpoch);
  const loadSupportTodo = useCallback(() => countSupportTodo(sessionKey), [sessionKey]);
  const supportTodo = useBlock(loadSupportTodo, canReadSupportTodo, refreshKey, true);
  const supportPolling = canReadSupportTodo && !supportTodo.denied;
  const polling = { supportPolling: supportPolling || !!extension?.polling, j1Polling: canReadJ1 };
  const j1 = useJ1DutyAlerts(canReadJ1);
  // 点「刷新」后紧急开关重读完之前，结论句不写待办件数（轮询时不算，免得每 30 秒闪一次）。
  const [j1Refreshing, setJ1Refreshing] = useState(false);

  // 客服待办和紧急开关告警每 30 秒更新（5.3）；紧急开关的轮询在 useJ1DutyAlerts 里。
  const reloadSupport = supportTodo.reload;
  useEffect(() => {
    if (!supportPolling) return undefined;
    return watchSupportTodo(sessionKey, reloadSupport);
  }, [supportPolling, sessionKey, reloadSupport]);

  const { ledger, liquidity, rhythm, riskRadar, warnings, alerts } = bDomain;
  // 刷新失败时不用旧的资金数据下结论（T05 第 4 条）。
  const fundReady = bDomain.hasData && !bDomain.error;
  // Activity 重显先画旧快照；在资金读取 effect 接管 loading 前也不能提交或恢复旧确认框。
  const [entering, setEntering] = useState(true);
  useLayoutEffect(() => {
    setEntering(true);
    setExportConfirm(null);
  }, []);
  useEffect(() => { setEntering(false); }, []);
  const exportBlocked = entering || bDomain.loading || !fundReady ? B0_EXPORT_READ_REQUIRED : undefined;
  const coverage = fundReady ? { ratio: ledger.coverageRatio, redline: ledger.redlinePct, healthy: ledger.healthyPct, breached: ledger.redlineBreached } : null;
  const water = reserve.data?.waterLevel ?? null;
  const waterMismatch = fundReady && water?.dueUsdt7d !== undefined && liquidity.dueUsdt7d !== undefined
    && compareDecimal(water.dueUsdt7d, liquidity.dueUsdt7d) !== 0;
  // 旧储备回包的日均是展示值，读到了 B 域的到期合计就用合计判断是否真为零。
  const dashboardDue = fundReady && water?.coverDaysComputable === undefined
    ? runwayDueTotal(liquidity)
    : undefined;
  const due = water?.dueUsdt7d ?? dashboardDue;
  const noDue = due === undefined
    ? water?.coverDaysComputable !== true && water?.dailyAverageDueUsdt === 0
    : compareDecimal(due, "0") === 0;
  const coverComputable = water && !noDue && (water.coverDaysComputable ?? water.dailyAverageDueUsdt !== 0);
  const coverUncomputable = Boolean(water) && !waterMismatch && !coverComputable && !noDue;
  const waterTier = !waterMismatch && coverComputable ? water.tier : null;
  const level = fundLevel(coverage, waterTier);
  // 跌破红线用 B1 按原值判定的结果，不用舍入后的覆盖率比（和资金与应付款总览一致）。
  const belowRedline = Boolean(coverage?.breached);
  const belowHealthy = Boolean(coverage && coverage.ratio < coverage.healthy);
  const fundFailed = Boolean(bDomain.error) || Boolean(reserve.error);
  const withdrawGate = fundReady ? riskRadar.gates.find((gate) => gate.dom === "withdraw") : undefined;
  // B1 结论不可用时，才用 J1 的关停状态回退。J1 待补录始终独立。
  const useJ1SwitchFallback = canReadJ1 && (!blocks.fund || Boolean(bDomain.error));
  const closedBusinesses = canReadJ1 ? j1.alerts.find((alert) => alert.id === "J1-KILL-STATE") : undefined;
  const closedFallback = useJ1SwitchFallback ? closedBusinesses : undefined;
  const withdrawClosed = withdrawGate ? !withdrawGate.on : Boolean(closedFallback?.closedKeys?.includes("withdraw"));

  const rows: (PendingRow | PendingFailure)[] = [];
  if (fundReady && belowRedline && !alerts.coverageRedlineAcked && canConfirmCoverage) {
    rows.push({ key: "coverage", title: "覆盖率告警待确认", sub: "跌破红线，还没人确认", owner: "财务", href: RESERVE_PAGE, tone: "danger" });
  }
  const backfill = canReadJ1 ? j1.alerts.find((alert) => alert.id === "J1-AUTO-CONFIRM") : undefined;
  if (canReadJ1 && j1.error) rows.push({ key: "j1", name: "紧急开关", reason: j1.error, onRetry: () => void refreshJ1DutyAlerts() });
  else if (backfill) rows.push({ key: "j1", title: `紧急开关待补录 ${backfill.count ?? 0} 项`, sub: backfill.hint, owner: "风控", href: opsAlertHref(backfill), tone: backfill.level === "high" ? "danger" : undefined });
  const closedBusinessTodo = !j1.error ? backfill?.closedPending ?? [] : [];
  if (backfill && closedBusinessTodo.length) rows.push({ key: "j1-closed", title: `没有开启的业务 ${closedBusinessTodo.length} 个`, sub: closedBusinessTodo.map((gate) => gate.name).join("、"), owner: "风控", href: opsAlertHref(backfill), tone: "warn" });
  // 风控条目合成一行，点进风险提醒页的「待处理风险 · 按类型」（design-plan 板 1）。
  const risks = riskCategoryRows(pendingRisk.riskRadar.feed, reach);
  // 信号类只写条数，涉及账户数留给类型列表；副行里「·」只分隔类别（VR-01）。
  const riskRow = !canReadRiskFeed || pendingRisk.error ? null : riskSummaryRow(risks.map((item) => ({ sev: item.sev, title: item.kind === "signal" ? `${item.name} ${fmtNum(item.count)} 条` : riskCategoryTitle(item) })), B5_FROM_HOME);
  // 读取失败的行写一句原因（ST-34），按读取的口吻写，不写「提交类操作请先刷新」（OP-84）。
  if (pendingRisk.error) rows.push({ key: "risk", name: "待处理风险", reason: displayAdminReadError(pendingRisk.error), onRetry: () => void pendingRisk.reload() });
  else if (riskRow) rows.push(riskRow);
  if (orphaned.error) rows.push({ key: "orphaned", name: "打款异常", reason: orphaned.error, onRetry: orphaned.reload });
  else if (orphaned.data) rows.push({ key: "orphaned", title: `打款异常 ${orphaned.data} 笔`, sub: "需要人工核对", owner: "财务", href: `/finance/withdrawals?status=${TX_ORPHANED}`, tone: "warn" });
  if (approvals.error) rows.push({ key: "a2", name: "待审批操作", reason: approvals.error, onRetry: approvals.reload });
  else if (approvals.data) {
    const queue = [...approvals.data].sort((a, b) => Date.parse(a.rawTs ?? "") - Date.parse(b.rawTs ?? "") || a.ts.localeCompare(b.ts));
    // 第二行写最早一条的动作名，不带改动摘要；改了什么在审批详情里看（BUG-970）。
    if (queue.length) rows.push({ key: "a2", title: `待审批操作 ${queue.length} 条`, sub: queue.length > 1 ? `最早一条：${approvalActionName(queue[0])}` : approvalActionName(queue[0]), owner: approvalOwner(queue[0]), href: "/platform/audit" });
  }
  if (withdrawHref) {
    if (reviewPending.error) rows.push({ key: "review", name: "待审核提现", reason: reviewPending.error, onRetry: reviewPending.reload });
    else if (reviewPending.data) rows.push({ key: "review", title: `待审核提现 ${reviewPending.data} 笔`, owner: "财务", href: `${withdrawHref}?status=${REVIEW_PENDING}` });
  }
  if (supportTodo.error) rows.push({ key: "support", name: "客服待跟进", reason: supportTodo.error, onRetry: supportTodo.reload });
  else if (supportTodo.data) {
    const managesSupport = session?.supportReadModes?.some(mode => mode === "ALL" || mode === "MANAGED");
    rows.push({ key: "support", title: `客服待跟进 ${supportTodo.data} 位`, owner: "客服", href: managesSupport ? SUPPORT_TODO_HOME : PERSONAL_TODO_HOME });
  }
  const supportRowEnd = supportTodo.error || supportTodo.data ? rows.length : undefined;
  if (devices.error) rows.push({ key: "device", name: "设备数据", reason: devices.error, onRetry: devices.reload });
  else if (devices.data) {
    const deviceRows = [
      { state: "ERROR", count: devices.data.errorRetry, title: "出错重试中", sub: "持续出错看设备详情" },
      { state: "LEGACY_PENDING", count: devices.data.legacyPending, title: "旧任务未结清", sub: "结清前不接新单，先核对旧任务" },
      { state: "WAITING_CONFIG", count: devices.data.waitingConfig, title: "等待配置", sub: "没有可用任务，去任务池核对" },
    ];
    for (const row of deviceRows) if (row.count > 0) rows.push({ key: `device-${row.state}`, title: `${row.title} ${fmtNum(row.count)} 台`, sub: row.sub, owner: "设备", href: devicesHref ? `${devicesHref}?simState=${row.state}` : undefined, tone: "warn" });
  }
  if (canShowBankReview) {
    if (topup.error) rows.push({ key: "bank-review", name: BANK_REVIEW_LABEL, reason: topup.error, onRetry: topup.reload });
    else if (topup.data && topup.data.bankManualReviewCount > 0) rows.push({
      key: "bank-review",
      title: `${BANK_REVIEW_LABEL} ${fmtNum(topup.data.bankManualReviewCount)} 笔`,
      owner: "财务",
      href: BANK_REVIEW_PAGE,
    });
  }

  if (extension) rows.splice(supportRowEnd ?? rows.length, 0, ...extension.rows);
  const pendingFailed = rows.flatMap((row) => ("onRetry" in row ? [row.name] : []));
  const pendingRows = rows.length - pendingFailed.length;
  const urgentRows = (riskRow?.tone === "danger" ? 1 : 0) + (!j1.error && backfill?.level === "high" ? 1 : 0);
  const firstLoad = (block: Block<unknown>) => block.loading && block.data === null;
  const pendingReads = [
    ...(canReadApprovals ? [approvals] : []),
    ...(withdrawHref ? [orphaned, reviewPending] : []),
    ...(supportPolling ? [supportTodo] : []),
    ...(extension?.reads ?? []),
    ...(blocks.devices ? [devices] : []),
    ...(canReadRiskFeed ? [pendingRisk] : []),
    ...(canShowBankReview ? [topup] : []),
  ];
  const pendingLoading = pendingReads.some((block) => block.data === null && !block.error)
    || (canReadJ1 && !j1.settled) || (canConfirmCoverage && !fundReady && !bDomain.error);
  const hasPendingSource = pendingReads.length > 0 || canReadJ1 || canConfirmCoverage;
  const countUnknown = hasPendingSource && !pendingLoading
    && !pendingReads.some((block) => block.data !== null && !block.error)
    && !(canReadJ1 && j1.settled && !j1.error) && !(canConfirmCoverage && fundReady);
  // 结论句里「另有 N 件」只在待办来源都读完、没有失败时写；刷新中或有来源失败时不写件数（ST-31/40）。
  const pendingCountPartial = pendingLoading || pendingReads.some((block) => block.loading || Boolean(block.error))
    || (canReadJ1 && (j1Refreshing || Boolean(j1.error))) || (canConfirmCoverage && (bDomain.loading || Boolean(bDomain.error)));

  const businessBlocks = [business, devices, exchangeQueue, referralRewards, promotionRewards];
  const extensionReads = extension ? [...extension.reads, ...extension.cardReads] : [];
  const pageLoading = entering || j1Refreshing || pendingReads.some(read => read !== supportTodo && read.loading) || extension?.cardReads.some(read => read.loading) || bDomain.loading || reserve.loading || flows.loading || systemProcessing.loading
    || reviewPending.loading || topup.loading || businessBlocks.some((block) => block.loading) || pendingLoading
    || yesterday.loading || kpis.loading || redemption.loading;
  const statusLoading = (bDomain.loading && !bDomain.hasData) || pendingLoading
    || [reserve, flows, topup, systemProcessing, ...businessBlocks].some(firstLoad);
  const [readAt, setReadAt] = useState<number | null>(null);
  // 页头时间只在至少一块读到数据时写；全部没读到时只留「刷新」（ST-31）。
  const anyRead = bDomain.hasData || [reserve, flows, topup, systemProcessing, ...businessBlocks, approvals, reviewPending, orphaned, supportTodo, pendingRisk, yesterday, kpis, redemption, ...extensionReads].some((block) => block.data !== null);
  // 打开、切回或点「刷新」的这一轮读完才换加载时间；待办每 30 秒的自动重读不算（ST-43）。
  const round = useRef<"asked" | "reading">(undefined);
  useLayoutEffect(() => { round.current = "asked"; }, [refreshKey]);
  useEffect(() => {
    if (pageLoading) {
      if (round.current === "asked") round.current = "reading";
    } else if (round.current === "reading" || readAt === null) {
      round.current = undefined;
      setReadAt(anyRead ? Date.now() : null);
    }
  }, [pageLoading, anyRead, refreshKey]);
  const clock = readAt === null ? null : businessClock(readAt);
  const fundClock = bDomain.readAt === null ? null : businessClock(Date.parse(bDomain.readAt));
  const refresh = () => {
    home.refresh();
    if (canReadApprovals) approvals.reload();
    if (blocks.fund) void bDomain.reload();
    if (canReadRiskFeed) void pendingRisk.reload();
    if (canReadJ1) {
      setJ1Refreshing(true);
      void refreshJ1DutyAlerts().finally(() => setJ1Refreshing(false));
    }
  };

  const pressure = pressureLevel(fundReady ? ledger : null, fundReady ? riskRadar : null);
  // 读取失败由结论句和卡内各自说，异常边只在数据就绪且真的到线/有关停时上色（VS-107）。
  const riskAlert = (fundReady && availableGates(riskRadar).some((gate) => !gate.on)) || pressure.worst !== "ok";
  const fundAlert = level !== "ok";

  const foldsRef = useRef<HTMLDivElement>(null);

  const days = !water || waterMismatch ? null
    : noDue ? "未来 7 天没有到期"
      : coverComputable ? `可覆盖 ${coverDaysText(water.reserveCoverDays)}` : COVER_UNCOMPUTABLE_COPY;
  const neutralNoDue = days !== null && noDue && level === "ok";
  // 等级词和资金储备页一致：正常、预警、危险；跌破红线、警戒是覆盖率给的。
  const fundWord = belowRedline ? "跌破红线" : waterTier === "DANGER" ? "危险" : waterTier === "WARNING" ? "预警" : belowHealthy ? "警戒" : coverUncomputable ? "暂时无法判断" : "正常";
  const fundText = neutralNoDue ? days : `资金安全：${fundWord}${days ? `，${days}` : ""}`;
  const advice = water && (waterTier === "WARNING" || waterTier === "DANGER") ? water.suggestedAction : "建议收紧提现和奖励等支出设置";
  const sentence = statusSentence({
    belowRedline,
    pendingLoading: pendingCountPartial,
    tier: waterTier,
    days,
    advice: fundReady && level !== "ok" ? advice : null,
    urgentRows,
    fundFailed,
    waterMismatch,
    pressure: pressure.worst,
    withdrawClosed,
    withdrawUnset: Boolean(withdrawGate?.unset),
    withdrawRows: closedBusinessTodo.some((gate) => gate.key === "withdraw") ? 1 : 0,
    belowHealthy,
    pendingRows,
    riskFeedUnavailable: canReachRiskRadar && !canReadRiskFeed,
    fundSafe: fundReady && level === "ok" && !reserve.error && !waterMismatch && !coverUncomputable,
    fundUnknown: coverUncomputable,
    failed: [
      ...(business.error ? ["经营数据"] : []),
      ...(yesterday.error ? ["昨日日报"] : []),
      ...(flows.error ? ["资金进出"] : []),
      ...(systemProcessing.error ? ["系统处理中提现"] : []),
      ...(reviewPending.error && !withdrawHref ? ["待审核提现"] : []),
      ...(topup.error && !canShowBankReview ? ["今日充值"] : []),
      ...(exchangeQueue.error ? ["兑换排队"] : []),
      ...(referralRewards.error ? ["待结算新人"] : []),
      ...(promotionRewards.error ? ["活动奖励"] : []),
      ...pendingFailed,
    ],
    loading: statusLoading,
  });
  const retryBDomain = () => {
    if (bDomain.error) void bDomain.reload(false);
  };
  // 资金读取失败时横幅只有这一个「重试」，重读失败的资金来源；资金明细、风险与开关的错误卡各有自己的重试（ST-35，PRD 4.1 第 4 条）。
  const retryFund = () => {
    retryBDomain();
    if (reserve.error || waterMismatch) reserve.reload();
  };
  const riskAction = sentence.aboutRisk ? <HomeRiskLink foldsRef={foldsRef} /> : undefined;
  const briefAction = sentence.fundFailed
    ? <><Button loading={bDomain.loading || reserve.loading} onClick={retryFund}>重试</Button>{riskAction}</>
    : sentence.aboutSwitch && reach("/emergency/kill-switch")
    ? <Link className="rd-btn" data-variant="secondary" data-size="md" href="/emergency/kill-switch" prefetch={false}><span className="rd-btn-face">查看或恢复业务开关 →</span></Link>
    : sentence.aboutFund && reach(RESERVE_PAGE)
      ? <Link className="rd-btn" data-variant="secondary" data-size="md" href={RESERVE_PAGE} prefetch={false}><span className="rd-btn-face">查看资金与应付款总览 →</span></Link>
      : sentence.aboutRisk
        ? riskAction
        : sentence.aboutRiskFeed
          ? <Link className="rd-btn" data-variant="secondary" data-size="md" href={B5_FROM_HOME} prefetch={false}><span className="rd-btn-face">查看风险提醒 →</span></Link>
          : undefined;
  const phase = rhythm.h1;
  const phaseText = phase.currentPhase ? `${phase.currentPhase} 阶段 · 第 ${phase.currentMonth}/${phase.totalMonths} 月` : "运营阶段未配置";

  const { period, setPeriod } = usePeriodChoice();
  const shownPeriod = shownBusinessPeriod(blocks, period);
  const showFundLine = blocks.fund && !(fundReady && level !== "ok") && !sentence.fundFailed && !waterMismatch;

  // 资金安全一句放在待处理头部右侧（v3）；资金告警和资金读取失败由结论横幅说，这里不放。
  const fund = !showFundLine ? undefined : bDomain.error ? (
    <HomeFund failed text={<>资金数据读取失败 · <InlineRetry aria-label="重试读取资金数据" onRetry={() => void bDomain.reload()} /></>} />
  ) : reserve.error ? (
    <HomeFund failed text={<>{fundText} · 可覆盖天数读取失败 · <InlineRetry aria-label="重试读取可覆盖天数" onRetry={reserve.reload} /></>} />
  ) : fundReady ? (
    <HomeFund text={fundText} unknown={neutralNoDue || (coverUncomputable && level === "ok")} explain={<HomeFundExplain water={coverComputable ? water : null} fundClock={fundClock} reserveClock={reserve.data ? businessReadClock(reserve.data.asOf) : null} />} />
  ) : (
    <HomeFund text="正在加载资金安全…" />
  );
  // 结论横幅只在有告警、读取失败或看不到风险汇总时出现（DP-05）；「有 N 件事」「一切正常」由待处理自己说。
  const showBanner = sentence.state === "danger" || (!statusLoading && (sentence.state === "warn" || sentence.state === "unknown" || Boolean(sentence.aboutRiskFeed)));
  const pendingMode = hasPendingSource ? (rows.length > 0 || pendingLoading || countUnknown ? "busy" : "calm") : fund ? "calm" : "none";
  const calmText = !hasPendingSource ? null
    : sentence.state === "ok" && !coverUncomputable ? "一切正常，没有要你处理的事" : "没有要你处理的事";
  // 资金短句不显示（资金告警、提现压力等结论优先）时，可覆盖天数的读取失败和重试放进横幅次行。
  const reserveFailure = waterMismatch ? {
    title: sentence.fundFailed ? "可覆盖天数加载失败" : "资金安全：暂时无法判断",
    reason: "到期和储备的读数对不上",
    onRetry: sentence.fundFailed ? undefined : reserve.reload,
    retrying: reserve.loading,
  } : reserve.error && !showFundLine ? { reason: reserve.error, onRetry: sentence.fundFailed ? undefined : reserve.reload } : undefined;

  // 经营数据：接口这一期的读数换成首屏要的样子；后端没给的块是 undefined（没有查看权限），不当 0。
  const businessData = business.data ? homeBusinessData(
    business.data[shownPeriod], business.data.today, blocks.salesDetail,
  ) : null;
  const reward = blocks.referralRewards || blocks.promotionRewards;
  const showCurrent = blocks.devices || blocks.withdrawals || blocks.exchangeQueue || reward;

  const exportSnapshot = () => {
    if (!canExport || !session || exporting || exportBlocked) return;
    const snap = {
      generatedAt: new Date().toISOString(),
      coverageRatio: Math.round(ledger.coverageRatio * 100) / 100,
      redlinePct: ledger.redlinePct,
      healthyPct: ledger.healthyPct,
      reserveUsd: ledger.reserveUsd,
      liabilitiesUsd: ledger.liabilitiesUsd,
      netExposureUsd: ledger.reserveUsd - ledger.liabilitiesUsd,
      accounts: ledger.accounts.map((account) => ({ key: account.key, label: account.label, amount: account.amount })),
    };
    setExportConfirm({ adminId: session.adminId, snapshotJson: pendingExport?.snapshotJson ?? JSON.stringify(snap, null, 2) });
  };

  const guideContent = getB0PageGuide(blocks, {
    pending: pendingMode !== "none",
    openPending: Boolean(rows[0] && !("onRetry" in rows[0]) && rows[0].href),
    reserveCsv: reach(RESERVE_PAGE) && session.authorities.includes("finance_d3_export"),
    exportFunds: canExport,
    switchPage: reach("/emergency/kill-switch"),
    withdrawalPage: Boolean(withdrawHref),
    allStockLinks: Boolean(devicesHref && withdrawHref
      && homeMetricHref("exchange", reach) && homeMetricHref("referral", reach) && homeMetricHref("promotion", reach)),
    ...polling,
    kpi: blocks.kpi && !kpis.denied,
    support: {
      m1Read: session.authorities.includes("service_m1_read"),
      m3Read: session.authorities.includes("service_m3_read"),
      m3Write: session.authorities.includes("service_m3_read") && session.authorities.includes("service_m3_write"),
      m6: reach("/service/leaderboard"),
      dual: Boolean(session.supportReadModes?.includes("PERSONAL") && session.supportReadModes?.includes("MANAGED")),
      adminCard: Boolean(extension?.card),
      adminPending: Boolean(extension?.polling),
    },
  });
  const header = (
    <PageHeader
        pageId="B0"
        title="今日概览"
        guideContent={guideContent}
        actions={canExport && (
          <>
            {/* 不能导出的原因写在按钮旁，不只放悬停（OP-126）。 */}
            {exportBlocked && <span className="rd-toolbar-note">{exportBlocked}</span>}
            <Button icon={<Download size={15} aria-hidden />} disabled={exporting} disabledReason={exportBlocked} onClick={exportSnapshot}>导出资金数据</Button>
          </>
        )}
        meta={(
          <HomeHeaderMeta
            phase={fundReady ? phaseText : null}
            phaseHref={reach("/overview/rhythm") ? "/overview/rhythm" : undefined}
            clock={clock}
            zone={businessZone().label}
            polling={polling}
            refresh={<Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={pageLoading} onClick={refresh}>刷新</Button>}
          />
        )}
      />
  );
  const showFolds = blocks.fund || closedFallback || showsB0Flow(blocks) || blocks.funnel || blocks.newUsers || blocks.kpi;
  const operations = (
    <>
      <BDomainWarnings warnings={warnings} />

      {showBanner && <HomeStatusBanner sentence={sentence} action={briefAction} reserveFailure={reserveFailure} />}
      {/* 导出结果未知：原快照、理由和请求号在浏览器里，刷新后也要看得见，并能回到原确认框（入口同页头按钮）。放在今天的状况下面，不抢首屏结论。 */}
      {canExport && pendingExport && (
        <Notice tone="warn" title="上次导出资金数据结果未知" action={<Button size="sm" disabled={exporting} disabledReason={exportBlocked} onClick={exportSnapshot}>查看原导出</Button>}>
          {formatBusinessTimeCompact(new Date(pendingExport.createdAt).toISOString())}（{businessZone().label}）发起。原数据和理由已保留。{isRetryExpired(pendingExport) ? B0_EXPORT_EXPIRED : "打开后可以按原操作重试。"}
        </Notice>
      )}

      <HomeBento
        pendingMode={pendingMode}
        business={showBusiness ? (
          <HomeBusiness
            period={shownPeriod}
            onPeriodChange={setPeriod}
            switchable={shownBusinessPeriod(blocks, "all") === "all"}
            data={businessData}
            loading={business.loading}
            error={business.error}
            onRetry={business.reload}
            show={{ deposits: blocks.deposits, withdrawals: blocks.withdrawals, sales: blocks.sales, newUsers: blocks.newUsers, activeUsers: blocks.activeUsers }}
            reserveFlowsBelow={blocks.netFlow}
            hrefs={{
              deposits: homeMetricHref("deposits", reach),
              withdrawals: homeMetricHref("withdrawals", reach),
              net: homeMetricHref("net", reach),
              sales: homeMetricHref("sales", reach),
              registrations: homeMetricHref("registrations", reach),
              active: homeMetricHref("active", reach),
            }}
          />
        ) : undefined}
        pending={pendingMode === "none" ? undefined : <HomePending rows={rows} failures={pendingFailed.length} loading={pendingLoading} countUnknown={countUnknown} fund={fund} calmText={calmText} besideBrief={canReadDailyReport && !yesterday.denied} />}
        yesterday={canReadDailyReport && !yesterday.denied ? (
          <HomeYesterdayCard
            report={yesterday.data && !("kind" in yesterday.data) ? yesterday.data : null}
            issue={yesterday.data && "kind" in yesterday.data ? yesterday.data : undefined}
            href={dailyReportHref} error={yesterday.error} loading={yesterday.loading} onRetry={yesterday.reload} />
        ) : undefined}
        current={showCurrent ? (
          <HomeCurrent
            devices={blocks.devices ? devices : null}
            withdrawProcessing={blocks.withdrawals ? systemProcessing : null}
            reviewPending={blocks.withdrawals && !withdrawHref ? reviewPending : null}
            exchange={blocks.exchangeQueue ? exchangeQueue : null}
            referral={blocks.referralRewards ? referralRewards : null}
            promotion={blocks.promotionRewards ? promotionRewards : null}
            hrefs={{
              devices: devicesHref,
              withdraw: homeSystemWithdrawalsHref(withdrawHref),
              exchange: homeMetricHref("exchange", reach),
              reward: homeMetricHref(blocks.referralRewards ? "referral" : "promotion", reach),
              promotion: homeMetricHref("promotion", reach),
            }}
          />
        ) : undefined}
      />

      {extension?.card}
      {showFolds && (
        <div className="fz" ref={foldsRef}>
          {blocks.fund && (
            <FundFold
              ledger={fundReady ? ledger : null}
              liquidity={fundReady ? liquidity : null}
              error={bDomain.error}
              retrying={bDomain.loading}
              onRetry={retryBDomain}
              alert={fundAlert}
              level={level}
              clock={fundClock}
              reach={reach}
              linkInBrief={sentence.aboutFund}
            />
          )}
          {(blocks.fund || closedFallback) && (
            <RiskFold
              ledger={fundReady ? ledger : null}
              risk={fundReady ? riskRadar : null}
              closedFallbackKeys={closedFallback?.closedKeys}
              error={bDomain.error}
              retrying={bDomain.loading}
              onRetry={retryBDomain}
              alert={riskAlert}
              reach={reach}
              linkInBrief={sentence.aboutSwitch}
            />
          )}
          {showsB0Flow(blocks) && (
            <FlowFold
              blocks={blocks}
              history={flows.data}
              historyError={flows.error}
              historyRetrying={flows.loading}
              onRetryHistory={flows.reload}
              period={shownPeriod}
              summary={business.data?.[shownPeriod] ?? null}
              summaryError={business.error || null}
              summaryLoading={business.loading}
              onRetrySummary={business.reload}
              inTransitSnapshot={business.data?.today.blocks.withdrawals?.inTransit ?? null}
              topup={topup}
              redemption={redemption}
              netFlow24h={fundReady ? ledger.netFlow24hUsd : null}
              reach={reach}
            />
          )}
          {(blocks.funnel || blocks.newUsers) && (
            <FunnelFold
              funnel={blocks.funnel}
              newUsers={blocks.newUsers}
              period={shownPeriod}
              registrationSummary={business.data?.[shownPeriod === "today" ? "month" : shownPeriod] ?? null}
              businessError={business.error || null}
              businessLoading={business.loading}
              onRetryBusiness={business.reload}
              reach={reach}
              refreshKey={refreshKey}
            />
          )}
          {blocks.kpi && <KpiFold kpis={kpis} reach={reach} />}
        </div>
      )}
      {canExport && exportConfirm && exportConfirm.adminId === session?.adminId && (
        <OperationConfirmModal
          briefKind="export"
          action="导出资金数据"
          effect={<StatusTag tone="progress" filled>立即生效</StatusTag>}
          facts={<Facts><Fact k="文件格式">JSON</Fact><Fact k="数据范围">点导出那一刻的资金数据</Fact></Facts>}
          detail="文件里有覆盖率、红线、健康线、可用储备、应付款、差额和各账户金额。"
          completionCopy="理由登记成功后，浏览器下载这份资金数据。"
          confirmLabel="登记并下载"
          blockedReason={exportBlocked}
          reasonMax={200}
          getPendingReason={() => pendingB0Export(exportConfirm.adminId)?.reason}
          getPendingRecovery={() => {
            const original = pendingB0Export(exportConfirm.adminId);
            if (!original) return;
            return isRetryExpired(original)
              ? { expiresAt: original.expiresAt, evidenceOnly: true, statusText: B0_EXPORT_EXPIRED }
              : { expiresAt: original.expiresAt };
          }}
          onClose={() => setExportConfirm(null)}
          onConfirm={async (reason) => {
            if (exportBlocked) throw new Error(exportBlocked);
            setExporting(true);
            try {
              const receipt = await downloadB0Snapshot(exportConfirm.adminId, exportConfirm.snapshotJson, reason);
              toast.success("资金数据已导出", `导出号：${receipt.exportNo}`);
              setExportConfirm(null);
            } finally {
              setExporting(false);
            }
          }}
        />
      )}
    </>
  );

  if (state.mode === "MANAGED" || state.mode === "PERSONAL") {
    const Entry = state.mode === "MANAGED" ? ManagedHomeEntry : PersonalHomeEntry;
    const hasOps = pendingMode !== "none" || showBusiness || showCurrent || showFolds || (canReadDailyReport && !yesterday.denied);
    return (
      <RdPage className="sh-page">
        <Entry {...home} refresh={refresh} guideContent={guideContent} operationsLoading={pageLoading} />
        {hasOps && <SupportExtraOpsSlot className="cc hm-page">{operations}</SupportExtraOpsSlot>}
      </RdPage>
    );
  }
  return <RdPage className="cc hm-page">{header}{operations}</RdPage>;
}

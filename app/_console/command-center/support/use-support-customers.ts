"use client";

import { useEffect, useState } from "react";
import { m1CustomerCode } from "@/app/components/domain-views/m-tabs/m1-customer-code";
import { supportCountsView } from "@/app/components/invitation/wiring";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { businessListTime } from "@/lib/admin/business-time";
import { customerDeviceValues, supportClient, type SupportCustomer } from "@/lib/admin/m-support-client";
import { capabilityStatus, deviceColumnUnavailable } from "@/lib/admin/support-home-capabilities";
import { supportContractMalformed } from "@/lib/admin/m-support-read-contract";
import { supportPerformanceAnalyticsClient, type SupportAnalyticsCustomer } from "@/lib/admin/support-analytics-client";
import { analyticsDelayMinutes, STATISTICS_DELAY_MINUTES } from "@/lib/admin/support-freshness";
import { fundReasonText, type SupportListFunds } from "@/lib/admin/support-funds";
import { checkHomeAnalytics, checkHomeOverview, homeGrowth7d, homeOpportunityStats, type HomeCustomerScope } from "@/lib/admin/support-home-client";
import type { FixedOrder } from "@/lib/admin/support-opportunities";
import { teamStatsView } from "@/lib/admin/team-display";
import type { TeamRow } from "@/lib/admin/team-statistics";
import { useCustomerDeviceRead } from "@/lib/admin/use-customer-device-read";
import { supportHomeM1Href } from "@/lib/nav/support-home";
import type { SupportAgentIdentity, SupportCustomerCombo, SupportCustomerComboOption, SupportCustomerIdentity, SupportCustomerListPreviewProps,
  SupportCustomerPreviewRow, SupportMaintenanceStatus, SupportTodoReason } from "./types";
import { customerSession, readHomeFirstPage, useHomeAsOf, useHomeTeamAsOf, useSupportRead, type SupportHomeScope } from "./use-support-read";

export function homeCustomer(customerId: string, nickname?: string | null, avatarUrl?: string | null, customerNo?: string | null): SupportCustomerIdentity {
  // 本人版客户接口的 customerNo 是裸数字（后端待办已登记），只认 U 开头、至少 8 位数字的写法，其余按客户 ID 统一成全站编码。
  const code = customerNo && /^U\d{8,}$/.test(customerNo) ? customerNo : m1CustomerCode(customerId);
  return { customerId, code, name: operatorNicknameText(nickname || "") || code, avatarUrl };
}

export function homeMaintenance(customer: SupportCustomer): SupportMaintenanceStatus | null {
  switch (customer.maintenanceStatus) {
    case "STOPPED": return "stopped";
    case "DUE": return "due";
    case "OPEN": return "waiting";
    case "CURRENT": return "normal";
    default: return null;
  }
}

function reasons(waiting: boolean, first: boolean, due: boolean | null, enabled: boolean) {
  const result: SupportTodoReason[] = [];
  if (waiting) result.push("reply");
  if (enabled && first) result.push("first");
  if (enabled && due) result.push("due");
  return result;
}

const fundFields = ["usdtAvailable", "deposit.totalUsdt", "withdrawal.principalTotalUsdt", "unfinished.count"];

function previewFunds(funds?: SupportListFunds): Partial<SupportCustomerPreviewRow> {
  if (funds?.status !== "READY") return { fundsUnavailableReason: "资金加载失败" };
  const unfinished = funds.unfinished;
  const missing = fundFields.find(field => funds.fieldStatuses[field] !== "READY");
  return { availableUsdt: funds.usdtAvailable, depositUsdt: funds.deposit?.totalUsdt, withdrawUsdt: funds.withdrawal?.principalTotalUsdt,
    withdrawing: funds.fieldStatuses["unfinished.count"] !== "READY" || unfinished?.unknownCount !== 0
      || unfinished.count == null || unfinished.principalTotalUsdt == null
      ? undefined : unfinished.count === 0 ? null : { amountUsdt: unfinished.principalTotalUsdt, count: unfinished.count },
    fundsUnavailableReason: missing ? fundReasonText(funds.reasons[missing]) : undefined };
}

function previewTeam(row: TeamRow, fallback?: { direct: number | null; indirect: number | null }) {
  const view = teamStatsView(row.teamStats);
  const counts = row.teamStatus ? undefined : fallback;
  return { teamDirect: row.teamStats ? view.direct.count.value : counts?.direct,
    teamIndirect: row.teamStats ? view.indirect.count.value : counts?.indirect,
    teamPaidCount: view.total.paidCount.value, teamTotalCount: view.total.count.value, teamOrderAmountUsdt: view.total.amountUsdt.value,
    teamUnavailableReason: row.teamStatus === "PENDING" ? "待统计" : view.total.amountUsdt.reason ?? "团队统计暂不可用" };
}

type ListTime = (value: string) => SupportCustomerPreviewRow["lastLoginAt"];
function personalRow(row: SupportCustomer, team: boolean, listTime?: ListTime): SupportCustomerPreviewRow {
  const counts = row.invitationCounts;
  return { customer: homeCustomer(row.customerId, row.displayName, row.customerAvatarRef, row.customerNo),
    lastLoginAt: row.lastEffectiveAt ? listTime?.(row.lastEffectiveAt) ?? businessListTime(row.lastEffectiveAt).short : null,
    lastLoginReason: row.accountState === "UNKNOWN" ? "最近登录时间暂不可用" : "没有最近登录时间",
    maintenanceStatus: homeMaintenance(row), maintenanceReason: "未配置或未同步",
    activityState: row.accountState === "ACTIVE" ? "active" : row.accountState === "DORMANT" ? "dormant" : null,
    activityReason: "账户活动数据不完整，无法判断沉睡或活跃。",
    todoReasons: reasons(row.waitingReply, row.firstContact, row.due, row.maintenanceEnabled),
    ...(row.deviceCounts && customerDeviceValues(row.deviceCounts)),
    ...previewFunds(row.funds), ...(team && previewTeam(row, counts?.status === "AVAILABLE" ? counts : undefined)) };
}

function managedRow(row: SupportAnalyticsCustomer, team: boolean, listTime?: ListTime): SupportCustomerPreviewRow {
  const task = row.task.status === "COMPLETE" ? row.task : undefined;
  const counts = supportCountsView(row.invitations);
  return { customer: homeCustomer(row.customerId, row.nickname, row.avatar, row.customerNo),
    advisor: row.owner.agentName ? { name: row.owner.agentName } : null, advisorId: row.owner.agentId,
    lastLoginAt: row.activity.lastEffectiveAt ? listTime?.(row.activity.lastEffectiveAt) ?? businessListTime(row.activity.lastEffectiveAt).short : null,
    lastLoginReason: row.activity.status !== "AVAILABLE" ? "最近登录时间暂不可用" : "没有最近登录时间",
    maintenanceStatus: task?.enabled === false ? "stopped" : !task?.enabled || task.due == null ? null : task.due ? "due" : "normal",
    maintenanceReason: task ? "未配置或未同步" : "维护状态暂不可用",
    // 统计期未活跃不是沉睡，不能把 INACTIVE 改写成 DORMANT。
    activityState: row.activity.state === "ACTIVE" ? "active" : null,
    activityReason: row.activity.state === "INACTIVE" ? "本统计期未活跃，无法判断是否沉睡" : "活动未知",
    todoReasons: task && task.enabled !== null && task.waitingReply !== null && task.firstContact !== null
      ? reasons(task.waitingReply, task.firstContact, task.due, task.enabled) : undefined,
    ...(row.deviceCounts && customerDeviceValues(row.deviceCounts)),
    todoReasonUnavailable: "待办状态暂不可用", ...(team && previewTeam(row, counts.kind === "ready" ? { direct: counts.direct, indirect: counts.total - counts.direct } : undefined)) };
}

async function readPreview(scope: HomeCustomerScope, team: boolean, includeDeviceCounts: boolean, signal: AbortSignal, listTime?: ListTime) {
  const page = { pageNum: 1, pageSize: 10, filter: "ALL" as const, signal };
  if (scope.mode === "PERSONAL") {
    const load = async (pageSize: number) => {
      const result = team || includeDeviceCounts ? await supportClient.teamCustomers({ ...page, pageSize }, { includeDeviceCounts })
        : await supportClient.snapshot({ ...page, pageSize, mode: "PERSONAL", includeFunds: true });
      const overview = checkHomeOverview(scope, result.overview);
      const rows = result.customers.records.filter(row => !row.robot).slice(0, 10);
      if (!result.customers.available || result.customers.pageNum !== 1 || result.customers.pageSize !== pageSize
          || rows.some(row => row.agentAdminId !== scope.adminId)) supportContractMalformed("home.personalCustomers");
      return { rows, overview, team: result.team, total: result.customers.total };
    };
    // ALL 的前面可能插有 C7 行。只扩大第 1 页重新取整份，不接第二页、不混用两版统计。
    let result = await load(10);
    const bound = result.overview.counts.boundCustomers;
    if (bound !== null && result.rows.length < Math.min(10, bound) && result.total > bound) {
      result = await load(Math.min(100, 10 + result.total - bound));
    }
    const { rows, overview } = result;
    if (overview.counts.boundCustomers === null || rows.length !== Math.min(10, overview.counts.boundCustomers)) {
      supportContractMalformed("home.personalCustomers");
    }
    return { rows: rows.map(row => personalRow(row, team && result.team?.mode !== "NO_ACCESS", listTime)),
      asOf: overview.evaluatedAt, delayMinutes: STATISTICS_DELAY_MINUTES, team: result.team, fundsError: rows.length > 0 && rows.every(row => row.funds?.status !== "READY"
        || fundFields.every(field => row.funds?.fieldStatuses[field] === "ERROR")) };
  }
  const query = { ...page, view: "CUSTOMERS", category: "BOUND", groupId: scope.groupId,
    basis: "CURRENT_CUSTOMER_HISTORY", currency: "USDT", sortKey: "LAST_ACTIVE_AT", direction: "DESC" } as const;
  const result = team || includeDeviceCounts ? await supportPerformanceAnalyticsClient.teamCustomers(query, { includeDeviceCounts })
    : await supportPerformanceAnalyticsClient.query(query);
  checkHomeAnalytics(scope, result);
  if (result.view !== "CUSTOMERS" || result.records.some(row => row.category !== "BOUND" ||
      (scope.groupId !== undefined && row.owner.groupId !== String(scope.groupId))) || (!result.records.length && result.total !== 0)) {
    supportContractMalformed("home.managedCustomers");
  }
  return { rows: result.records.map(row => managedRow(row, team && result.team?.mode !== "NO_ACCESS", listTime)),
    asOf: result.asOf, delayMinutes: analyticsDelayMinutes(result), team: result.team, fundsError: false };
}

// 固定名单由服务端从完整客户范围选取，不能用首页预览行做二次筛选。
export async function readTeamLeaders(scope: HomeCustomerScope, opportunity: Exclude<FixedOrder, "PAYABLE_ONLY">, signal: AbortSignal) {
  const page = { pageNum: 1, pageSize: 5, filter: "ALL" as const, signal };
  const order = { opportunity, growthCapability: opportunity === "FASTEST_GROWTH" ? "supported" as const : undefined };
  function project(row: SupportCustomer | SupportAnalyticsCustomer, preview: SupportCustomerPreviewRow) {
    if (!row.teamStats) supportContractMalformed("home.opportunity");
    return { customer: preview.customer, advisor: preview.advisor, advisorId: preview.advisorId,
      lastLoginAt: preview.lastLoginAt ?? null, lastLoginReason: preview.lastLoginReason,
      ...homeOpportunityStats(row.teamStats), growth: row.teamStats.growth && homeGrowth7d(row.teamStats.growth) };
  }
  if (scope.mode === "PERSONAL") {
    const { overview, team, customers } = await supportClient.teamCustomers({ ...page, includeFunds: false }, order);
    checkHomeOverview(scope, overview);
    if (team?.mode !== "PUBLISHED" || !customers.available) supportContractMalformed("home.personalOpportunity");
    return { team, total: customers.total,
      rows: customers.records.map(row => project(row, personalRow(row, true, businessListTime))) };
  }
  const result = await supportPerformanceAnalyticsClient.teamCustomers({ ...page, view: "CUSTOMERS", category: "BOUND",
    groupId: scope.groupId, basis: "CURRENT_ASSET", currency: "USDT" }, order);
  checkHomeAnalytics(scope, result);
  if (result.view !== "CUSTOMERS" || result.team?.mode !== "PUBLISHED") supportContractMalformed("home.managedOpportunity");
  return { team: result.team, total: result.total,
    rows: result.records.map(row => project(row, managedRow(row, true, businessListTime))) };
}

export function customerViewAllLabel(combo: SupportCustomerCombo) {
  return combo === "devices" ? "查看全部 · 带上「设备」这组列" : combo === "team" ? "查看全部 · 带上「裂变」这组列" : "查看全部";
}

export function useSupportCustomers(scope: SupportHomeScope, onOpen: (customer: SupportCustomerIdentity) => void, listTime?: ListTime,
  advisors?: ReadonlyMap<string, SupportAgentIdentity>): SupportCustomerListPreviewProps | null {
  const { customers, key, refreshKey, state, reach } = scope;
  const enabled = scope.m1 && customers !== null;
  const personal = state.mode === "PERSONAL";
  const preference = enabled ? `nexion-support-home-preview:${scope.adminId}:${state.mode}` : null;
  const [selection, select] = useState<{ preference: string; combo: string | null }>();
  useEffect(() => {
    if (!preference) return;
    try { select({ preference, combo: localStorage.getItem(preference) }); } catch { select({ preference, combo: null }); }
  }, [preference]);
  const devices = scope.capabilities.data && capabilityStatus("B311", scope.capabilities.data);
  const selected = selection?.preference === preference ? selection?.combo : null;
  const includeDeviceCounts = devices === "supported" && selected === "devices";
  const deviceRead = useCustomerDeviceRead();
  const waitingForDevices = selected === "devices" && devices === undefined;
  const previewKey = enabled && selection?.preference === preference && !waitingForDevices
    ? `${key}|${deviceRead.keyFor(includeDeviceCounts)}` : null;
  const preview = useSupportRead(previewKey, refreshKey, async signal => {
    deviceRead.start(includeDeviceCounts);
    const result = await readHomeFirstPage(() => readPreview(customers!, scope.team, includeDeviceCounts, signal, listTime), signal);
    if (!signal.aborted) deviceRead.complete();
    return result;
  });
  const { data } = preview;
  const asOf = useHomeAsOf(data?.asOf, data?.delayMinutes);
  const teamAsOf = useHomeTeamAsOf(data?.team);
  if (!preference) return null;
  const combos: SupportCustomerComboOption[] = [{ key: "service", label: "服务" }];
  if (personal) combos.push({ key: "funds", label: "资金" });
  if (scope.team && data?.team?.mode !== "NO_ACCESS") combos.push({ key: "team", label: "裂变" });
  combos.push({ key: "devices", label: "设备", unavailable: devices !== "supported", unavailableReason: deviceColumnUnavailable(devices) });
  const activeCombo = combos.find(item => !item.unavailable && item.key === selected)?.key
    ?? (personal ? "funds" : "service");
  const onComboChange = (combo: SupportCustomerCombo) => {
    if (!combos.some(item => item.key === combo && !item.unavailable)) return;
    select({ preference, combo });
    try { localStorage.setItem(preference, combo); } catch { /* 仍可在本页切换。 */ }
  };
  const href = supportHomeM1Href(state, reach, { view: "customers", preset: activeCombo });
  const label = customerViewAllLabel(activeCombo);
  return { title: personal ? "我的客户" : "客户", subtitle: personal ? "「我的客户」表「全部」的前 10 位，顺序相同" : "「客户」表「已绑定」的前 10 位，顺序相同",
    status: data?.rows.length === 0 ? "empty" : preview.status, errorDetail: preview.errorDetail, onRetry: preview.onRetry, retrying: preview.retrying,
    asOf: activeCombo === "team" && teamAsOf ? [asOf, teamAsOf].filter(Boolean).join(" · ") : asOf, combos, activeCombo, onComboChange,
    rows: data?.rows.map(row => {
      // 分析回包的 owner 只有姓名，登录账号从已读的负责组名册补（ST-04 名字后跟完整账号）。
      const account = row.advisor && row.advisorId ? advisors?.get(row.advisorId)?.account : undefined;
      return { ...row, advisor: account ? { ...row.advisor!, account } : row.advisor,
        onOpenQuickView: () => onOpen(row.customer), sessionAction: customerSession(scope, row.customer.customerId, "联系") };
    }) ?? [],
    showAdvisorColumn: !personal, fundsError: data?.fundsError ? { onRetry: preview.onRetry, retrying: preview.retrying } : null,
    viewAll: href ? { label, href } : undefined };
}

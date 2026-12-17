"use client";

import { capabilityStatus } from "@/lib/admin/support-home-capabilities";
import { fixedOrderKeys, fixedOrders } from "@/lib/admin/support-opportunities";
import { homePayableFields, missingHomeData, readHomeDevices, readHomeOverview, readHomePayableOrders, readHomeWithdrawing } from "@/lib/admin/support-home-client";
import { ADMIN_ERROR_MESSAGES } from "@/lib/admin/error-messages";
import { supportHomeHref, supportHomeM1Href, supportHomeTeamHref, type SupportOpportunity } from "@/lib/nav/support-home";
import { homeCustomer, readTeamLeaders } from "./use-support-customers";
import type { SupportAgentIdentity, SupportCustomerIdentity, SupportBindingsChartProps, SupportCustomerNetworkProps, SupportNetworkStatItem, SupportOpportunitiesProps } from "./types";
import { customerSession, readHomeFirstPage, useHomeAsOf, useHomeTeamAsOf, useSupportRead, type SupportHomeScope } from "./use-support-read";

export function useSupportNetwork(scope: SupportHomeScope) {
  const { state, customers, key, refreshKey, reach } = scope;
  const personal = customers?.mode === "PERSONAL";
  const dualSelf = personal && scope.dual;
  const overview = useSupportRead(customers && key, refreshKey, signal => readHomeOverview(customers!, signal));
  const withdrawing = useSupportRead(personal ? key : null, refreshKey, signal => readHomeWithdrawing(customers!, signal));
  // B314 前不能用兼任的默认 MANAGED 统计，哪怕再加本人 agentId 也不是同一范围。
  const devices = useSupportRead(customers && !dualSelf ? key : null, refreshKey, signal => readHomeDevices(customers!, signal));
  const overviewAsOf = useHomeAsOf(overview.data?.evaluatedAt);
  const deviceAsOf = useHomeAsOf(devices.data?.asOf);
  const withdrawingAsOf = useHomeAsOf(withdrawing.data?.asOf);
  const currentAsOf = [overviewAsOf, deviceAsOf && deviceAsOf !== overviewAsOf && `设备 ${deviceAsOf}`,
    withdrawingAsOf && withdrawingAsOf !== overviewAsOf && `提现中 ${withdrawingAsOf}`].filter(Boolean).join(" · ");
  const data = overview.data;
  const link = (filter: "ALL" | "WINDOW_ACTIVE" | "DORMANT" | "WITHDRAWING") =>
    scope.m1 ? supportHomeM1Href(state, reach, { view: "customers", filter }) ?? undefined : undefined;
  const boundHref = link("ALL");
  const stats: SupportNetworkStatItem[] = [
    { key: "active", label: data?.activityWindowDays ? `近 ${data.activityWindowDays} 天活跃` : "活跃", dotTone: "ok",
      count: data?.counts.windowActiveCustomers ?? null, unavailableReason: data?.unknownWindowCount ? "活动数据还在核实" : "未配置",
      href: data?.activityWindowDays ? link("WINDOW_ACTIVE") : undefined },
    { key: "dormant", label: "沉睡", dotTone: "other", count: data?.counts.dormantCustomers ?? null,
      unavailableReason: "未配置", href: data?.counts.dormantCustomers != null ? link("DORMANT") : undefined },
  ];
  if (personal) stats.push({ key: "withdrawing", label: "提现中", dotTone: "progress", count: withdrawing.data?.total ?? null,
    unavailableReason: withdrawing.errorDetail ?? "正在加载…", href: link("WITHDRAWING") });
  let deviceHref: string | undefined;
  if (customers && !dualSelf && scope.m1 && reach("/service/overview", "service_m1_read")) {
    const params = new URLSearchParams({ view: personal ? "my-data" : "data", dataset: "DEVICES", basis: "CURRENT_ASSET",
      entry: "overview", page: "1", returnTo: supportHomeHref(state) });
    if (!personal) params.set("category", "BOUND");
    if (state.groupId) params.set("groupId", state.groupId);
    deviceHref = `/service/overview?${params}`;
  }
  const bindings: SupportBindingsChartProps = { status: missingHomeData("B310"), range: "7d", days: [],
    unavailableDetail: dualSelf ? "「我本人」下的新增绑定统计开放后显示" : undefined };
  const network: SupportCustomerNetworkProps | null = customers && {
    title: personal ? "我的客户网络" : "组客户网络", status: overview.status, currentAsOf,
    customersLink: boundHref ? { label: personal ? "去「我的客户」" : "去「客户」", href: boundHref } : undefined,
    boundTotal: data?.counts.boundCustomers ?? null, boundHref, stats,
    activityVerifying: data?.unknownWindowCount ? { verifiedActive: data.knownActiveCount, verifyingCount: data.unknownWindowCount } : null,
    devices: { status: dualSelf ? missingHomeData("B314") : devices.status, href: deviceHref,
      unavailableText: dualSelf ? "「我本人」下的设备统计开放后显示" : undefined,
      total: devices.data?.total ?? null, online: devices.data?.online ?? null, offline: devices.data?.offline ?? null,
      connectionUnknown: devices.data?.connectionUnknown ?? null, notApplicable: devices.data?.notApplicable ?? null, unknownHoldingCount: devices.data?.unknownHoldingCount,
      errorDetail: devices.errorDetail, onRetry: devices.onRetry, retrying: devices.retrying },
    sources: [], sourcesStatus: missingHomeData("B310"), bindings,
    errorDetail: overview.errorDetail, onRetry: overview.onRetry, retrying: overview.retrying,
  };
  return { network, overview, overviewAsOf, withdrawingStatus: withdrawing.status,
    deviceAsOf, withdrawingAsOf, withdrawingError: withdrawing.errorDetail,
    retryWithdrawing: withdrawing.onRetry, retryingWithdrawing: withdrawing.retrying, bindings: key ? bindings : null };
}

/** 名单全量筛选、排序、分页只能由服务端做；未交付时不发普通客户查询冒充机会名单。 */
export function useSupportOpportunities(scope: SupportHomeScope, onTabChange: (tab: SupportOpportunity) => void,
  onOpen: (customer: SupportCustomerIdentity) => void, advisors?: ReadonlyMap<string, SupportAgentIdentity>): SupportOpportunitiesProps | null {
  const { customers, state, capabilities, reach } = scope;
  const visible = fixedOrderKeys.filter(order => scope.team || order === "PAYABLE_ONLY");
  const order = visible.find(item => fixedOrders[item].key === state.opportunity) ?? visible[0];
  const { key: activeTab, feature } = fixedOrders[order];
  const capability = capabilities.data && capabilityStatus(feature, capabilities.data);
  const key = customers && capability === "supported" ? `${scope.key}|${order}` : null;
  const teamOrder = order === "PAYABLE_ONLY" ? undefined : order;
  const leaders = useSupportRead(teamOrder ? key : null, scope.refreshKey,
    signal => readHomeFirstPage(() => readTeamLeaders(customers!, teamOrder!, signal), signal));
  const payable = useSupportRead(teamOrder ? null : key, scope.refreshKey,
    signal => readHomeFirstPage(() => readHomePayableOrders(customers!, signal), signal));
  const teamAsOf = useHomeTeamAsOf(leaders.data?.team);
  const payableAsOf = useHomeAsOf(payable.data?.evaluatedAt);
  if (!customers) return null;
  const read = teamOrder ? leaders : payable;
  const rows = leaders.data?.rows ?? payable.data?.records;
  const tabStatus = !capability ? "loading" : capability !== "supported" ? missingHomeData(feature, capabilities.data)
    : rows?.length === 0 ? "empty" : read.status;
  const tabs = visible.map(item => {
    const { key, label, feature } = fixedOrders[item];
    return { key, label, count: item === order ? read.data?.total : undefined,
      unavailable: capabilityStatus(feature, capabilities.data) === "unsupported" };
  });
  const version = leaders.data?.team.teamVersion;
  const all = read.data && scope.m1 && supportHomeM1Href(state, reach, { view: "customers", opportunity: activeTab, expectedTeamVersion: version });
  const actions = (customer: SupportCustomerIdentity) => ({ customer, onOpenQuickView: () => onOpen(customer),
    sessionAction: customerSession(scope, customer.customerId, "联系") });
  const teamRows = leaders.data?.rows.map(row => {
    const href = supportHomeTeamHref(state, reach, row.customer.customerId);
    const teamHref = href && version ? `${href}&expectedTeamVersion=${encodeURIComponent(version)}` : undefined;
    const members = (count: number | null, query: string) => teamHref && count !== null && count > 0 ? `${teamHref}&${query}` : undefined;
    return { ...row, ...actions(row.customer), advisor: row.advisorId ? advisors?.get(row.advisorId) ?? row.advisor : row.advisor,
      teamAction: teamHref ? { label: "团队", href: teamHref, variant: "ghost" as const } : undefined,
      teamDirectHref: members(row.teamDirect, "relation=DIRECT"), teamIndirectHref: members(row.teamIndirect, "relation=INDIRECT"),
      teamTotalHref: members(row.teamTotalCount, "relation=ALL"),
      newMembersHref: row.growth ? members(row.growth.newMembers7d, "relation=ALL&registeredWithin=7d") : undefined };
  });
  const orders = payable.data;
  return { tabs, activeTab, status: "ready", tabStatus, showAdvisorColumn: scope.state.mode === "MANAGED",
    asOf: teamOrder ? teamAsOf : payableAsOf, viewAll: all ? { label: "查看全部", href: all } : undefined,
    onRetry: capability === "failed" ? capabilities.onRetry : read.onRetry,
    retrying: capabilities.retrying || read.retrying,
    errorDetail: capability !== "failed" ? read.errorDetail : feature === "B316"
      ? ADMIN_ERROR_MESSAGES.TEAM_GROWTH_READ_FAILED : ADMIN_ERROR_MESSAGES.SUPPORT_CONTRACT_MALFORMED,
    emptyTitle: activeTab === "paidNoInvites" ? "还没有付费未邀请的客户" : activeTab === "teamPaid" ? "还没有带团队的客户" : undefined,
    teamRows, growthRows: order === "FASTEST_GROWTH" ? teamRows?.map(row => ({ ...row, ...row.growth! })) : undefined,
    pendingOrderTotal: orders?.total,
    pendingOrderRows: orders?.records.map(row => ({ ...actions(homeCustomer(row.customerId, row.nickname, null, row.customerNo)),
      advisor: advisors?.get(String(row.agentAdminId)) ?? (row.agentName ? { name: row.agentName } : null),
      ...homePayableFields(row, orders.evaluatedAt) })),
    scopeNote: scope.state.mode === "MANAGED" ? "范围是负责组的已绑定客户" : undefined,
    onTabChange: tab => { if (tabs.some(item => item.key === tab)) onTabChange(tab); } };
}

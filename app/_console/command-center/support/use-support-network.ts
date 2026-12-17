"use client";

import { missingHomeData, readHomeDevices, readHomeOverview, readHomeWithdrawing } from "@/lib/admin/support-home-client";
import { supportHomeHref, supportHomeM1Href, type SupportOpportunity } from "@/lib/nav/support-home";
import type { SupportBindingsChartProps, SupportCustomerNetworkProps, SupportNetworkStatItem, SupportOpportunitiesProps, SupportOpportunityTabItem } from "./types";
import { useHomeAsOf, useSupportRead, type SupportHomeScope } from "./use-support-read";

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
export function useSupportOpportunities(scope: SupportHomeScope, onTabChange: (tab: SupportOpportunity) => void): SupportOpportunitiesProps | null {
  if (!scope.customers) return null;
  const team = missingHomeData("B311"), order = missingHomeData("B312"), growth = missingHomeData("B316");
  const statuses = { teamPaid: team, teamUnpaid: team, paidNoInvites: team, pendingPayment: order, growth7d: growth } as const;
  const items: SupportOpportunityTabItem[] = [
    { key: "teamPaid", label: "带团队最好" }, { key: "teamUnpaid", label: "团队待转化" },
    { key: "paidNoInvites", label: "付费未邀请" }, { key: "pendingPayment", label: "待付款订单" },
    { key: "growth7d", label: "近 7 天团队增长最快" },
  ];
  const tabs = items.filter(item => scope.team || item.key === "pendingPayment")
    .map(item => ({ ...item, unavailable: statuses[item.key] === "unavailable" }));
  const activeTab = tabs.find(item => item.key === scope.state.opportunity)?.key ?? tabs[0].key;
  return { tabs, activeTab, status: "ready", tabStatus: statuses[activeTab], showAdvisorColumn: scope.state.mode === "MANAGED",
    scopeNote: scope.state.mode === "MANAGED" ? "范围是负责组的已绑定客户" : undefined,
    onTabChange: tab => { if (tabs.some(item => item.key === tab)) onTabChange(tab); } };
}

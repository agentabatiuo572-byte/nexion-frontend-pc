"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { RefreshCw } from "lucide-react";
import { Button, PageHeader } from "@/app/components/rd";
import { M1StatisticDetails, type MaintenanceChoice, type StatisticSource } from "@/app/components/domain-views/m-tabs/m1-statistic-details";
import { businessClock, businessListTime, businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { parseSupportGroup } from "@/lib/admin/m-support-enhancements";
import { fundReasonText } from "@/lib/admin/support-funds";
import { fmtNum } from "@/lib/format";
import { supportHomeProfileHref } from "@/lib/nav/support-home";
import { SupportCardsSection, SupportConclusionBanner, SupportCustomerListPreview, SupportCustomerNetwork,
  SupportOpportunities, SupportQuickViewDrawer, SupportQuickViewOutNotice } from "..";
import type { SupportHomeEntryProps } from "../home-context";
import { ManagedHeaderControls } from "../managed/header-controls";
import { useSupportCustomers } from "../use-support-customers";
import { useSupportNetwork, useSupportOpportunities } from "../use-support-network";
import { useSupportQuickView } from "../use-support-quick-view";
import { useHomeAsOf, useSupportHomeScope, type SupportHomeScope } from "../use-support-read";
import { PersonalMaintenanceCard, PersonalPerformanceCard, PersonalProfileCard, PersonalRankCard,
  PersonalRecentSessionsCard, PersonalRecoveryPanel, PersonalTodoPanel } from ".";
import { usePersonalBoards } from "./use-personal-boards";
import { usePersonalProfile } from "./use-personal-profile";
import { usePersonalQueue } from "./use-personal-queue";

function Maintenance({ overview: read, overviewAsOf }: ReturnType<typeof useSupportNetwork>) {
  const [choice, setChoice] = useState<MaintenanceChoice | null>(null);
  const overview = read.data;
  const period = overview?.performance;
  const source = useMemo<StatisticSource | null>(() => overview && choice && (!choice.day || overview.performance.trend.some(day => day.day === choice.day))
    ? { kind: "maintenance", overview, choice } : null, [overview, choice]);
  const invalidate = useCallback(() => { setChoice(null); read.onRetry(); }, [read.onRetry]);
  return <PersonalMaintenanceCard status={read.status} errorDetail={read.errorDetail} onRetry={read.onRetry} retrying={read.retrying}
    periodText={period && `${businessListTime(period.from).short} 至 ${businessListTime(period.to).short}（${businessZone().label}）· ${overviewAsOf}`}
    summary={period && { executionCount: period.executionCount, successfulCycleCount: period.successfulCycleCount,
      successfulCustomerCount: period.successfulCustomerCount, stoppedCustomerCount: overview.counts.stoppedMaintenanceCustomers ?? null }}
    daily={period?.trend.map(point => ({ ...point, label: point.day.slice(5) }))} onOpenDetail={setChoice}
    detailDrawer={source && <M1StatisticDetails key={overview?.snapshotId} source={source} returnLabel="返回今日概览"
      onClose={() => setChoice(null)} onInvalid={invalidate} />} />;
}

function useProfileGroup(value: unknown) {
  let group;
  // The shared projection already renders a malformed section as a retryable error.
  try { if (value) group = parseSupportGroup(value); } catch { group = undefined; }
  const asOf = useHomeAsOf(group?.evaluatedAt);
  return { forbidden: group?.status === "FORBIDDEN", asOf };
}

function usePersonalDrawer(scope: SupportHomeScope) {
  const result = useSupportQuickView(scope, undefined, undefined, businessListTime);
  const { quickView, profileGroups, fundFields } = result;
  const service = useProfileGroup(profileGroups?.service);
  const statistics = useProfileGroup(profileGroups?.statistics);
  const devices = useProfileGroup(profileGroups?.devices);
  const data = quickView.data;
  const link = (tab: "funds" | "devices" | "records", label: string) => {
    const href = data && supportHomeProfileHref(scope.state, scope.reach, data.customer.customerId, tab);
    return href ? { href, label } : undefined;
  };
  const readAt = result.profileReadAt ? businessClock(result.profileReadAt) : undefined;
  const funds = data?.funds?.data;
  const noFunds = fundFields && ["available", "deposit.total", "withdrawal.principal", "unfinished.count"]
    .every(key => fundFields.fieldStatuses[key] === "FORBIDDEN");
  const drawer = { ...quickView, data: data && { ...data,
    identity: data.identity && { ...data.identity, readAt },
    ownership: !service.forbidden && data.ownership ? { ...data.ownership, asOf: service.asOf ?? result.asOf } : undefined,
    firstPayment: !statistics.forbidden && data.firstPayment ? { ...data.firstPayment, asOf: statistics.asOf ?? result.statisticsAsOf } : undefined,
    devices: !devices.forbidden && data.devices ? { ...data.devices, asOf: devices.asOf, link: link("devices", "设备列表") } : undefined,
    funds: noFunds ? undefined : data.funds && { ...data.funds, asOf: result.fundsAsOf, link: link("funds", "资金明细"),
      data: funds && fundFields ? { ...funds, availableReason: fundReasonText(fundFields.reasons.available),
        depositReason: fundReasonText(fundFields.reasons["deposit.total"]), withdrawReason: fundReasonText(fundFields.reasons["withdrawal.principal"]) } : funds },
    orders: data.orders && { ...data.orders, readAt, link: link("records", "全部订单") },
    team: data.team && { ...data.team, asOf: result.teamMode === "PENDING" ? undefined : result.teamAsOf,
      status: result.teamMode === "PENDING" ? "pending" as const : data.team.status },
  } };
  return { ...result, drawer };
}

function PersonalOverview({ home, scope }: { home: SupportHomeEntryProps; scope: SupportHomeScope }) {
  const zone = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const loadedAt = useMemo(() => Date.now(), [home.refreshKey]);
  const boards = usePersonalBoards(scope);
  const network = useSupportNetwork(scope);
  const current = network.network;
  const { drawer, openQuickView, outNotice, loading: drawerLoading } = usePersonalDrawer(scope);
  const customers = useSupportCustomers(scope, openQuickView, businessListTime);
  const opportunities = useSupportOpportunities(scope, opportunity => home.replace({ opportunity }), openQuickView);
  const queue = usePersonalQueue(scope, home, openQuickView);
  const account = usePersonalProfile(scope, home.session);
  const loading = home.operationsLoading || boards?.loading || network.overview.retrying || network.retryingWithdrawing
    || current?.devices.retrying || customers?.retrying || opportunities?.retrying || queue.loading || account.loading || drawerLoading;
  const cards = [<Maintenance key="maintenance" {...network} />];
  if (queue.recent) cards.push(<PersonalRecentSessionsCard key="recent" {...queue.recent} />);
  cards.push(<PersonalProfileCard key={`profile:${account.avatarVersion}`} {...account.profile} />);
  return <>
    <PageHeader pageId="B0" title="今日概览" guideContent={home.guideContent}
      status={scope.dual ? <ManagedHeaderControls viewSwitch={{ active: "self", onChange: view => {
        if (view === "managed") home.replace({ view: undefined });
      } }} /> : undefined}
      meta={`${businessClock(loadedAt)} 加载（${zone.label}）`}
      actions={<Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={loading} onClick={home.refresh}>刷新</Button>} />
    {outNotice && <SupportQuickViewOutNotice {...outNotice} />}
    {queue.banner && <SupportConclusionBanner {...queue.banner} />}
    <PersonalRecoveryPanel items={account.recovery} timeZoneLabel={zone.label} defaultVisibleCount={3}
      title={account.recovery.some(item => item.tagLabel) ? `${fmtNum(account.recovery.length)} 项操作待核对` : undefined} />
    {boards && <div className="shp-grid-top">
      <PersonalRankCard {...boards.rank} />
      <PersonalPerformanceCard {...boards.performance} />
    </div>}
    {current && <SupportCustomerNetwork {...current} overviewStatus={network.overview.status} currentAsOf={network.overviewAsOf}
      onRetryOverview={network.overview.onRetry} retryingOverview={network.overview.retrying} overviewErrorDetail={network.overview.errorDetail}
      devices={{ ...current.devices, asOf: network.deviceAsOf !== network.overviewAsOf ? network.deviceAsOf : undefined }}
      stats={current.stats.map(stat => stat.key !== "withdrawing" ? stat : { ...stat, status: network.withdrawingStatus,
        asOf: network.withdrawingAsOf !== network.overviewAsOf ? network.withdrawingAsOf : undefined,
        onRetry: network.retryWithdrawing, retrying: network.retryingWithdrawing, errorDetail: network.withdrawingError })} />}
    {customers && <SupportCustomerListPreview {...customers} />}
    {opportunities && <SupportOpportunities {...opportunities} />}
    <PersonalTodoPanel {...queue.panel} inviteCode={account.profile.inviteCode} />
    <SupportCardsSection cards={cards} />
    <SupportQuickViewDrawer {...drawer} />
    {account.dialogs}
  </>;
}

export function PersonalHomeEntry(home: SupportHomeEntryProps) {
  const scope = useSupportHomeScope(home.state, home.refreshKey);
  if (!scope.key || scope.customers?.mode !== "PERSONAL" || scope.adminId !== home.session.adminId) return null;
  return <PersonalOverview key={scope.key} scope={scope} home={home} />;
}

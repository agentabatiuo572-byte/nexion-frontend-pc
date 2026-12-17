"use client";

import { RefreshCw } from "lucide-react";
import { Button, PageHeader } from "@/app/components/rd";
import { businessClock, businessListTime, businessZone } from "@/lib/admin/business-time";
import { parseSupportGroup } from "@/lib/admin/m-support-enhancements";
import { permName } from "@/lib/admin/rbac-labels";
import { fundReasonText } from "@/lib/admin/support-funds";
import { supportHomeProfileHref } from "@/lib/nav/support-home";
import type { SupportHomeEntryProps } from "../home-context";
import {
  SupportCardsSection, SupportCustomerListPreview, SupportCustomerNetwork, SupportInlineNote, SupportOpportunities,
  SupportQuickViewDrawer, SupportQuickViewOutNotice,
} from "../index";
import { useSupportCustomers } from "../use-support-customers";
import { useSupportNetwork, useSupportOpportunities } from "../use-support-network";
import { useSupportQuickView } from "../use-support-quick-view";
import { useHomeAsOf, type SupportHomeScope } from "../use-support-read";
import { PersonalProfileCard } from "../personal/profile-card";
import { usePersonalProfile } from "../personal/use-personal-profile";
import { ManagedBannerSection, ManagedGroupPerformance, ManagedHeaderControls, ManagedNoGroupEmpty,
  ManagedNowPanel, ManagedSeatWall } from "./index";
import { useManagedPerformance } from "./use-managed-performance";
import { useManagedRoster, useManagedScope } from "./use-managed-scope";
import { useManagedService } from "./use-managed-service";

type ManagedProps = { home: SupportHomeEntryProps; managed: ReturnType<typeof useManagedScope>; profileLoading?: boolean };

function Header({ home, managed, loading }: ManagedProps & { loading?: boolean }) {
  const { directory, groups, scope, ready } = managed;
  const { state, replace } = home;
  const controls = <ManagedHeaderControls
    viewSwitch={scope.dual ? { active: "managed", onChange: view => replace({ view: view === "self" ? "self" : undefined }) } : null}
    groupScope={scope.m1 || (ready && directory.status === "error") ? {
      groups, status: directory.status, selectedGroupId: state.groupId ?? null,
      onSelectGroup: groupId => replace({ groupId: groupId ?? undefined }),
      errorDetail: directory.errorDetail, onRetry: directory.onRetry, retrying: directory.retrying,
      allowAll: true,
    } : null} />;
  const readOnlyParts = [
    scope.m3 ? `回复会话需要「${permName("service_m3_write")}」权限` : null,
    scope.m1 ? `分配客户需要「${permName("service_m1_write")}」权限` : null,
  ].filter(Boolean);
  const readOnlyText =
    !scope.dual && !scope.write && !scope.assign && readOnlyParts.length > 0
      ? `你只能查看；${readOnlyParts.join("，")}`
      : undefined;
  return <PageHeader pageId="B0" title="今日概览" guideContent={home.guideContent} status={controls}
    readOnly={readOnlyText}
    meta={directory.readAt ? `${businessClock(directory.readAt)} 加载（${businessZone().label}）` : undefined}
    actions={<Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />} onClick={home.refresh}
      loading={loading || directory.retrying || home.operationsLoading || home.unboundPolicy.loading}>刷新</Button>} />;
}

function useProfileGroup(value: unknown) {
  let group;
  // 格式异常由原速览的分区错误和重试处理；只有明确禁止读取的行才隐藏。
  try { if (value) group = parseSupportGroup(value); } catch { group = undefined; }
  const asOf = useHomeAsOf(group?.evaluatedAt);
  return { forbidden: group?.status === "FORBIDDEN", asOf };
}

function useDrawerProps(scope: SupportHomeScope, result: ReturnType<typeof useSupportQuickView>) {
  const { quickView, asOf, statisticsAsOf, teamAsOf, fundsAsOf, profileGroups, fundFields } = result;
  const service = useProfileGroup(profileGroups?.service);
  const statistics = useProfileGroup(profileGroups?.statistics);
  const devices = useProfileGroup(profileGroups?.devices);
  const { data } = quickView;
  if (!data) return quickView;
  const link = (tab: "funds" | "devices" | "records", label: string) => {
    const href = supportHomeProfileHref(scope.state, scope.reach, data.customer.customerId, tab);
    return href ? { label, href } : undefined;
  };
  const readAt = result.profileReadAt ? businessClock(result.profileReadAt) : undefined;
  const pending = result.teamMode === "PENDING";
  const funds = data.funds?.data;
  const noFunds = fundFields && ["available", "deposit.total", "withdrawal.principal", "unfinished.count"]
    .every(key => fundFields.fieldStatuses[key] === "FORBIDDEN");
  return { ...quickView, data: {
    ...data,
    identity: data.identity && { ...data.identity, readAt },
    ownership: !service.forbidden && data.ownership ? { ...data.ownership, asOf: service.asOf ?? asOf } : undefined,
    firstPayment: !statistics.forbidden && data.firstPayment ? { ...data.firstPayment, asOf: statisticsAsOf ?? statistics.asOf } : undefined,
    devices: !devices.forbidden && data.devices ? { ...data.devices, asOf: devices.asOf, link: link("devices", "设备列表") } : undefined,
    orders: data.orders && { ...data.orders, readAt, link: link("records", "全部订单") },
    team: data.team && { ...data.team, asOf: pending ? undefined : teamAsOf, status: pending ? "pending" as const : data.team.status },
    funds: noFunds ? undefined : data.funds && { ...data.funds, asOf: fundsAsOf, link: link("funds", "资金明细"),
      data: funds && fundFields ? { ...funds, availableReason: fundReasonText(fundFields.reasons.available),
        depositReason: fundReasonText(fundFields.reasons["deposit.total"]), withdrawReason: fundReasonText(fundFields.reasons["withdrawal.principal"]) } : funds },
  } };
}

function ManagedBlocks({ home, managed, profileLoading }: ManagedProps) {
  const { scope, groups, directory } = managed;
  const roster = useManagedRoster(scope, directory.data);
  const memberIds = roster.data?.memberIds ?? directory.data?.memberIds;
  const performance = useManagedPerformance(scope, groups);
  const { network, overviewAsOf, deviceAsOf } = useSupportNetwork(scope);
  const quick = useSupportQuickView(scope, () => {
    customers?.onRetry?.();
    service.inboxRetry?.();
  }, memberIds, businessListTime);
  const drawer = useDrawerProps(scope, quick);
  const advisors = new Map(roster.data?.agents.map(agent => [String(agent.adminId),
    { name: agent.name, account: agent.agentAccount, alias: agent.nameIdentity?.alias }] as const));
  const customers = useSupportCustomers(scope, quick.openQuickView, businessListTime, advisors);
  const opportunities = useSupportOpportunities(scope, opportunity => home.replace({ opportunity }), quick.openQuickView, advisors);
  const service = useManagedService(home, scope, roster, memberIds, quick.openQuickView);
  const loading = profileLoading || service.loading || quick.loading || performance?.loading
    || network?.retrying || network?.devices.retrying || customers?.retrying || opportunities?.retrying;
  return <>
    <Header home={home} managed={managed} loading={loading} />
    <ManagedBannerSection {...service.banner} />
    {performance && <ManagedGroupPerformance {...performance.props} />}
    {network && <SupportCustomerNetwork {...network} overviewStatus={network.status} currentAsOf={overviewAsOf}
      devices={{ ...network.devices, asOf: deviceAsOf !== overviewAsOf ? deviceAsOf : undefined }} />}
    {customers && <SupportCustomerListPreview {...customers} />}
    {opportunities && <SupportOpportunities {...opportunities} />}
    <div className="sh-extra-ops">
      <div className="sh-tier-divider">接待现场</div>
      <ManagedNowPanel {...service.now} />
      {service.wall && <ManagedSeatWall {...service.wall} />}
    </div>
    <SupportQuickViewDrawer {...drawer} />
    {quick.outNotice && <SupportQuickViewOutNotice {...quick.outNotice} />}
  </>;
}

/** 只有核实过的范围才挂读数；空目录或失去单组不能退回全部负责组、全员榜。 */
function ManagedGroups(props: ManagedProps) {
  const { ready, directory, groups, scope } = props.managed;
  if (ready) return <ManagedBlocks key={scope.key} {...props} />;
  return <>
    <Header {...props} loading={props.profileLoading} />
    {!scope.m1 && !directory.data && <ManagedNowPanel status={directory.status}
      subtitle="当前 · 负责组的全部会话，一位客户只算一次"
      errorTitle="负责范围加载失败"
      errorDetail={directory.errorDetail} onRetry={directory.onRetry} retrying={directory.retrying} />}
    {directory.data && (groups.length === 0 ? <ManagedNoGroupEmpty /> :
      <ManagedNoGroupEmpty title="原组已不在当前负责范围"
        detail={scope.m1 ? "请重新选择负责组" : "请从侧栏重新进入「今日概览」"}
        note="不会自动改看全部负责组的数据" />)}
  </>;
}

function DualOverview({ home, managed }: ManagedProps) {
  // 名片是本人的，不跟着组切换重建；命令、确认和恢复均走本人版同一入口。
  const { scope } = managed;
  const account = usePersonalProfile({ ...scope, key: scope.sessionKey, refreshKey: home.refreshKey }, home.session);
  return <>
    <ManagedGroups home={home} managed={managed} profileLoading={account.loading} />
    <SupportCardsSection cards={[
      <div key="profile" tabIndex={-1}>
        <PersonalProfileCard key={account.avatarVersion} {...account.profile} layout="strip" subtitle="你也是专属客服" />
        {account.profile.errorMessage && <SupportInlineNote tone="danger" message={account.profile.errorMessage} />}
      </div>,
    ]} />
    {account.dialogs}
  </>;
}

export function ManagedHomeEntry(home: SupportHomeEntryProps) {
  const managed = useManagedScope(home);
  const { scope } = managed;
  if (!scope.key || scope.customers?.mode !== "MANAGED" || scope.adminId !== home.session.adminId) return null;
  return scope.dual ? <DualOverview key={scope.sessionKey} home={home} managed={managed} />
    : <ManagedGroups home={home} managed={managed} />;
}

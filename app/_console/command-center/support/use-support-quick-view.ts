"use client";

import { useEffect, useState } from "react";
import { formatBusinessTimeCompact, parseBusinessTime } from "@/lib/admin/business-time";
import { ORDER_STATE_GROUPS, stateLabel } from "@/lib/admin/e4-order-display";
import { ADMIN_ERROR_MESSAGES, displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { isSupportFundDenial, parseSupportCount, supportClient, supportCustomerNotFound, type SupportCustomerDetail } from "@/lib/admin/m-support-client";
import { parseSupportGroup, supportEnhancements } from "@/lib/admin/m-support-enhancements";
import { supportContractMalformed } from "@/lib/admin/m-support-read-contract";
import { INTERFACE_LANGUAGES } from "@/lib/admin/platform-experience-client";
import { ASSIGNMENT_SOURCE_LABELS, SUPPORT_ASSIGNMENT_SOURCES } from "@/lib/admin/support-advisor-contract";
import { parseSupportCustomerStatistics } from "@/lib/admin/support-analytics-client";
import { PERFORMANCE_DELAY_MINUTES } from "@/lib/admin/support-freshness";
import { fundReasonText, type SupportFundSummary } from "@/lib/admin/support-funds";
import { capabilityStatus } from "@/lib/admin/support-home-capabilities";
import { readHomePayableMarker } from "@/lib/admin/support-home-client";
import { teamStatsView } from "@/lib/admin/team-display";
import { teamReadFailure } from "@/lib/admin/team-members-client";
import { fetchSupportCustomerFullProfile, fetchTeamProfile, type User360Detail } from "@/lib/admin/user360-client";
import type { DetailTeam } from "@/lib/admin/user360-team";
import { supportHomeProfileHref, supportHomeTeamHref } from "@/lib/nav/support-home";
import type { SupportCustomerIdentity, SupportQuickViewDrawerProps, SupportQuickViewFirstPaymentData, SupportQuickViewFundsData,
  SupportQuickViewOrdersData, SupportQuickViewSection, SupportQuickViewTeamData } from "./types";
import { homeCustomer, homeMaintenance } from "./use-support-customers";
import { customerSession, readHomeFirstPage, useHomeAsOf, useHomeTeamAsOf, useSupportRead, type SupportHomeScope } from "./use-support-read";

// 同一个回包内的分区也分别校验；例如设备读失败不能把归属和首充一起抹掉。
function section<T, R>(read: ReturnType<typeof useSupportRead<T>>, project: (data: T) => R): SupportQuickViewSection<R> {
  const { status, errorDetail, onRetry, retrying } = read;
  if (read.data === undefined) return { status, errorDetail, onRetry, retrying };
  try { return { status: "ready", data: project(read.data) }; }
  catch (cause) { return { status: "error", errorDetail: supportContractReadError(cause) ?? displayAdminReadError(cause), onRetry, retrying }; }
}

function profileSection<R>(read: ReturnType<typeof useSupportRead<SupportCustomerDetail>>, key: "statistics" | "service" | "devices",
  project: (data: Record<string, unknown>, detail: SupportCustomerDetail) => R): SupportQuickViewSection<R> {
  const { data: part, ...state } = section(read, detail => parseSupportGroup(detail.profile?.[key]));
  if (!part) return state;
  if (part.status === "FORBIDDEN") return { status: "forbidden" };
  const data = part.data;
  if (part.status !== "READY" || !data) {
    const name = { statistics: "首充", service: "归属", devices: "设备" }[key];
    return { status: "error", errorDetail: `${name}加载失败，其他行照常，请重试`, onRetry: read.onRetry, retrying: read.retrying };
  }
  return section(read, detail => project(data, detail));
}

function ownership(service: Record<string, unknown>, detail: SupportCustomerDetail) {
  const source = SUPPORT_ASSIGNMENT_SOURCES.find(code => code === service.assignmentSource);
  const language = INTERFACE_LANGUAGES.find(item => item.code === detail.effectiveLanguage.split("-")[0]);
  return { language: language?.zhName ?? null, bindingSource: source ? ASSIGNMENT_SOURCE_LABELS[source] : null,
    maintenanceStatus: homeMaintenance(detail) };
}

type ListTime = (value: string) => NonNullable<SupportQuickViewFirstPaymentData["occurredAt"]>;
function firstPayment(statistics: Record<string, unknown>, listTime?: ListTime): SupportQuickViewFirstPaymentData {
  const { first } = parseSupportCustomerStatistics(statistics, "profile");
  if (first.status === "FAILED" || first.status === "UNAVAILABLE") throw new Error("首充记录加载失败，请稍后重试。");
  if (first.state === "UNKNOWN") return { kind: "unknown", unknownReason: "首充记录暂不完整" };
  if (first.status !== "AVAILABLE") supportContractMalformed("home.first.status");
  if (first.state === "NONE") return { kind: "none" };
  if (!first.kind || !first.succeededAt || !first.currency || first.amount === null) supportContractMalformed("home.first");
  return { kind: "confirmed", occurredAt: listTime?.(first.succeededAt) ?? formatBusinessTimeCompact(first.succeededAt, "—"),
    sourceLabel: first.kind === "DEPOSIT" ? "充值" : "购机", amountUsdt: first.amount, currency: first.currency };
}

function devices(row: Record<string, unknown>) {
  const unknownHoldingCount = parseSupportCount(row.unknownHoldingCount, "home.unknownHoldingCount");
  const uncertain = parseSupportCount(row.telemetryUnknownCount, "home.telemetryUnknownCount");
  const heldCount = parseSupportCount(unknownHoldingCount ? row.observedHeldCount : row.heldCount, "home.held");
  const onlineCount = parseSupportCount(uncertain ? row.observedOnlineCount : row.onlineCount, "home.online");
  // 客服资料的 telemetryUnknownCount 已含持有不明，不能再把这部分计入确认持有的连接不明。
  const connectionUnknownCount = uncertain - unknownHoldingCount;
  if (connectionUnknownCount < 0 || onlineCount + connectionUnknownCount > heldCount) supportContractMalformed("home.deviceCounts");
  return { heldCount, onlineCount, unknownHoldingCount, connectionUnknownCount };
}

function funds(summary: SupportFundSummary | null): SupportQuickViewFundsData {
  if (!summary) throw new Error("资金加载失败，其他行照常");
  const row = summary.currencies.find(item => item.currency === "USDT");
  if (!summary.evaluatedAt || !row) throw new Error(fundReasonText("READ_FAILED"));
  const { count, principal, unknownCount } = row.unfinished;
  const reason = (field: string) => row.fieldStatuses[field] === "READY" ? undefined : fundReasonText(row.reasons[field]);
  const withdrawingReason = reason("unfinished.count") ?? reason("unfinished.principal") ?? reason("unfinished.unknownCount")
    ?? (unknownCount !== 0 ? fundReasonText("WITHDRAWAL_STAGE_UNKNOWN") : undefined);
  return { availableUsdt: row.available, availableReason: reason("available"),
    depositUsdt: row.deposit.total, depositReason: reason("deposit.total"),
    withdrawUsdt: row.withdrawal.principal, withdrawReason: reason("withdrawal.principal"),
    withdrawing: withdrawingReason || count === null || principal === null ? undefined : count === 0 ? null : { amountUsdt: principal, count },
    withdrawingReason, note: "单位 USDT · 本人当前绑定客户才显示" };
}

// 已下单并不证明还能付款。最近一单和可付款标记来自两个独立读口。
function orders({ orders, commerce }: User360Detail, listTime?: ListTime): SupportQuickViewOrdersData {
  if (commerce?.sourceStatus !== "READY" || !Array.isArray(orders?.records)) throw new Error("订单加载失败，其他行照常");
  if (!orders.records.length) return { recentOrder: null };
  const latest = orders.records[0];
  if (!latest || typeof latest.skuName !== "string" || typeof latest.state !== "string" || typeof latest.orderedAt !== "string"
      || !Number.isFinite(parseBusinessTime(latest.orderedAt)) || typeof latest.amount !== "string" || !/^\d+(?:\.\d+)?$/.test(latest.amount)) {
    supportContractMalformed("home.order");
  }
  const state = latest.state.toLowerCase();
  const group = ORDER_STATE_GROUPS.find(item => item.states.some(value => value === state));
  return { recentOrder: { skuName: latest.skuName, amountUsdt: latest.amount, orderedAt: listTime?.(latest.orderedAt) ?? formatBusinessTimeCompact(latest.orderedAt, "—"),
    statusLabel: group ? stateLabel(state) : "状态未知", statusTone: !group || group.tone === "done" ? "neutral" : group.tone } };
}

function teamData(team?: DetailTeam): SupportQuickViewTeamData {
  if (team?.mode === "RELATION_ERROR") throw new Error("邀请关系数据有误，团队数暂不显示；请联系值班人员核对。");
  if (team?.mode === "NO_STATS" && team.counts.status === "AVAILABLE") {
    return { directCount: team.counts.direct, indirectCount: team.counts.indirect, totalCount: null, paidCount: null, orderAmountUsdt: null };
  }
  if (team?.mode !== "READY") throw new Error("团队统计暂不可用，其他行照常，请稍后重试");
  const view = teamStatsView(team.stats);
  return { directCount: view.direct.count.value, indirectCount: view.indirect.count.value, totalCount: view.total.count.value,
    paidCount: view.total.paidCount.value, orderAmountUsdt: view.total.amountUsdt.value };
}

export function useSupportQuickView(scope: SupportHomeScope, onCustomerLost?: (id: string) => void, memberIds?: ReadonlySet<number>, listTime?: ListTime) {
  const [target, setTarget] = useState<{ key: string; customer: SupportCustomerIdentity }>();
  const [notice, setNotice] = useState(false);
  const customer = scope.customers && target?.key === scope.key ? target?.customer : undefined;
  const id = customer?.customerId;
  const key = id ? `${scope.key}|${id}` : null;
  const openQuickView = (next: SupportCustomerIdentity) => {
    if (scope.key && scope.customers) { setNotice(false); setTarget({ key: scope.key, customer: next }); }
  };
  const detail = useSupportRead(key, scope.refreshKey, async signal => {
    const row = await supportClient.performanceCustomerDetail(id!, signal);
    if (row.customerId !== id) supportContractMalformed("home.customer");
    return { ...row, refreshKey: scope.refreshKey };
  });
  // 带团队的完整档案已含身份和订单，不重复读第二份 360。
  const full = useSupportRead(key, scope.refreshKey, async signal => {
    if (!scope.team) return { profile: await fetchSupportCustomerFullProfile(id!, signal), team: undefined };
    const profile = await readHomeFirstPage(() => fetchTeamProfile(id!, true, undefined, signal), signal);
    return { profile, team: profile.detailTeam };
  });
  const { capabilities } = scope;
  const payable = capabilities.data && capabilityStatus("B312", capabilities.data);
  const marker = useSupportRead(payable === "supported" ? key : null, scope.refreshKey, signal =>
    readHomeFirstPage(() => readHomePayableMarker(scope.customers!, id!, signal), signal));
  const payableMarker: SupportQuickViewSection<boolean> | undefined = payable === "unsupported" ? undefined
    : payable === "failed" ? { status: "error", errorDetail: ADMIN_ERROR_MESSAGES.SUPPORT_CONTRACT_MALFORMED,
      onRetry: capabilities.onRetry, retrying: capabilities.retrying }
    : section(marker, result => result.hasPayableOrder);
  const row = detail.data;
  const profile = full.data?.profile;
  const team = full.data?.team;
  const lost = !!id && (supportCustomerNotFound(detail.cause) || supportCustomerNotFound(full.cause) || row?.robot || profile?.robot
    || profile?.profile?.robot || (row && (scope.state.mode === "PERSONAL" ? row.agentAdminId !== scope.adminId
      : memberIds && !memberIds.has(row.agentAdminId))));
  const owned = !lost && scope.personal && row?.refreshKey === scope.refreshKey && row.agentAdminId === scope.adminId && row.assignmentId;
  const summary = useSupportRead(owned ? `${key}|${owned}` : null, scope.refreshKey, signal => supportEnhancements.fundSummary(id!, signal));
  const out = lost || isSupportFundDenial(summary.cause) || teamReadFailure(marker.cause).kind === "out-of-scope";
  const teamAsOf = useHomeTeamAsOf(team && "publication" in team && team.mode !== "RELATION_ERROR" ? team.publication : undefined);
  const asOf = useHomeAsOf(row?.evaluatedAt);
  const statisticsAsOf = useHomeAsOf(row?.performance?.statistics?.window.asOf, PERFORMANCE_DELAY_MINUTES);
  const fundsAsOf = useHomeAsOf(summary.data?.evaluatedAt ?? undefined);
  useEffect(() => {
    if (target && target.key !== scope.key) setTarget(undefined);
    if (out && id) { setTarget(undefined); setNotice(true); onCustomerLost?.(id); }
  }, [target, scope.key, out, id, onCustomerLost]);
  useEffect(() => {
    if (!id) return;
    const invalidate = (event: Event) => {
      const changed = (event as CustomEvent<{ customerId?: string }>).detail?.customerId;
      if (!changed || changed === id) { detail.onRetry(); full.onRetry(); marker.onRetry(); }
    };
    window.addEventListener("support-scope-invalidated", invalidate);
    return () => window.removeEventListener("support-scope-invalidated", invalidate);
  }, [id, detail.onRetry, full.onRetry, marker.onRetry]);
  const profileHref = id && supportHomeProfileHref(scope.state, scope.reach, id);
  const canTeam = scope.team && team?.mode !== "NO_ACCESS" && team?.mode !== "OUT_OF_SCOPE";
  const teamHref = id && canTeam && supportHomeTeamHref(scope.state, scope.reach, id);
  const identity = profile?.profile;
  const session = id ? customerSession(scope, id, "发消息") : undefined;
  const quickView: SupportQuickViewDrawerProps = { open: !!customer && !out, onClose: () => setTarget(undefined),
    data: !customer || out ? null : {
      customer: identity && typeof identity.nickname === "string" && typeof identity.userNo === "string"
        ? homeCustomer(customer.customerId, identity.nickname, row?.customerAvatarRef ?? customer.avatarUrl, identity.userNo) : customer,
      advisor: scope.state.mode === "MANAGED" && row?.agentName ? { name: row.agentName, account: row.agentAccount } : null,
      identity: section(full, ({ profile: { profile: info } }) => {
        if (!info || typeof info.userNo !== "string" || (info.nickname !== null && typeof info.nickname !== "string")
          || (info.userLevel !== null && typeof info.userLevel !== "string") || (info.vRank !== null && typeof info.vRank !== "string")
          || (info.lastLoginAt !== null && typeof info.lastLoginAt !== "string")) supportContractMalformed("home.identity");
        return { userLevel: info.userLevel, vRank: info.vRank, lastLoginAt: info.lastLoginAt ? listTime?.(info.lastLoginAt) ?? formatBusinessTimeCompact(info.lastLoginAt, "时间待核验") : null };
      }),
      ownership: profileSection(detail, "service", ownership), firstPayment: profileSection(detail, "statistics", data => firstPayment(data, listTime)),
      devices: profileSection(detail, "devices", devices),
      orders: section(full, result => ({ ...orders(result.profile, listTime),
        pendingPayment: payableMarker?.data === true ? {} : undefined })), payableMarker,
      funds: owned ? section(summary, funds) : undefined,
      fundsHiddenNote: scope.state.mode === "MANAGED" && row && row.agentAdminId !== scope.adminId ? "资金只对你本人当前绑定的客户显示" : undefined,
      team: !canTeam ? undefined : team?.mode === "PENDING" ? { status: "pending" } : section(full, result => teamData(result.team)),
    },
    sessionAction: session && scope.write ? { ...session, variant: "primary" } : session,
    profileAction: profileHref ? { label: "完整档案", href: profileHref } : undefined,
    teamAction: teamHref ? { label: "团队分析", href: teamHref } : undefined,
  };
  return { quickView, openQuickView, outNotice: notice ? { onDismiss: () => setNotice(false) } : null,
    asOf, statisticsAsOf, fundsAsOf, teamAsOf, profileReadAt: full.readAt, teamMode: team?.mode,
    profileGroups: row?.profile, loading: detail.retrying || full.retrying || summary.retrying || marker.retrying,
    fundFields: owned ? summary.data?.currencies.find(item => item.currency === "USDT") : undefined };
}

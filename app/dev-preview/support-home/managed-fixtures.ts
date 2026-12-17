import { parseInboxHistoryRow } from "@/lib/admin/m-client";
import { capabilityStatus, parseCapabilities } from "@/lib/admin/support-home-capabilities";
import { severeTodoEntry, unassignedWaits as readUnassignedWaits } from "@/app/_console/command-center/support/use-support-inbox";
import { previewLeader } from "./growth-fixtures";
import { previewPayableOrders, previewTeamLists } from "./opportunity-fixtures";
import type {
  SupportBindingsDay,
  SupportCustomerComboOption,
  SupportCustomerListPreviewProps,
  SupportCustomerNetworkProps,
  SupportCustomerPreviewRow,
  SupportOpportunitiesProps,
  SupportOpportunityGrowthRow,
  SupportOpportunityPendingOrderRow,
  SupportOpportunityTabItem,
  SupportOpportunityTeamRow,
  SupportQuickViewData,
  SupportWaitLaneProps,
} from "@/app/_console/command-center/support";
import type {
  ManagedBannerSectionProps,
  ManagedDualMeCardProps,
  ManagedGroupOption,
  ManagedGroupPerformanceProps,
  ManagedHeaderControlsProps,
  ManagedNowPanelProps,
  ManagedPerfGroupRow,
  ManagedPerfMemberRow,
  ManagedPerfPeriod,
  ManagedPerfTotalData,
  ManagedSeatWallProps,
  ManagedSeatWallRow,
  ManagedSevereWaitRow,
} from "@/app/_console/command-center/support/managed";

/**
 * 客服主管版显式状态名集合（15 个原型状态 + sup-provisional = 16 态）。
 * 预览页按显式集合分派；所有独有块样本均填入 exclusive。
 */
export const MANAGED_STATE_NAMES = [
  "sup-peak",
  "sup-dual",
  "sup-single",
  "sup-no-group",
  "sup-threshold-unknown",
  "sup-severe-open",
  "sup-wall-partial",
  "sup-total-hidden",
  "sup-pre-backend",
  "sup-no-m1",
  "sup-calm",
  "sup-zero",
  "sup-loading",
  "sup-block-failed",
  "sup-quickview",
  "sup-provisional",
  "sup-list-gaps",
] as const;

export type ManagedStateName = (typeof MANAGED_STATE_NAMES)[number];
export const MANAGED_STATE_SET: ReadonlySet<string> = new Set(MANAGED_STATE_NAMES);

export interface ManagedPerfPeriodSample {
  total: ManagedPerfTotalData | null;
  groups: readonly ManagedPerfGroupRow[];
  members: readonly ManagedPerfMemberRow[];
}

/** 主管独有块样本数据（由 ui-sup 填充完整强类型结构）。 */
export interface ManagedExclusiveFixtureSlots {
  headerControls: ManagedHeaderControlsProps;
  bannerSection: ManagedBannerSectionProps;
  severeInitialOpen: boolean;
  severeRows: readonly ManagedSevereWaitRow[];
  groupPerformance: ManagedGroupPerformanceProps;
  groupPerfByPeriod: Record<ManagedPerfPeriod, ManagedPerfPeriodSample>;
  nowPanel: ManagedNowPanelProps;
  seatWall: ManagedSeatWallProps | null;
  dualMeCard: ManagedDualMeCardProps | null;
}

export interface ManagedPreviewFixture {
  stateName: ManagedStateName;
  operator: string;
  loadedAt: string | null;
  dualView: boolean;
  noGroup: boolean;
  scope: "all" | "single";
  scopeLabel: string;
  scopeSub?: string;
  hasM1: boolean;
  hasM3Read: boolean;
  hasM3Write: boolean;
  hasTeamRead: boolean;
  hasAssign: boolean;
  network: SupportCustomerNetworkProps;
  bindingsDays7d: readonly SupportBindingsDay[];
  bindingsDays30d: readonly SupportBindingsDay[];
  customers: SupportCustomerListPreviewProps | null;
  opportunities: SupportOpportunitiesProps;
  opportunitiesByTab: {
    teamPaid: readonly SupportOpportunityTeamRow[];
    teamUnpaid: readonly SupportOpportunityTeamRow[];
    paidNoInvites: readonly SupportOpportunityTeamRow[];
    pendingPayment: { total: number; rows: readonly SupportOpportunityPendingOrderRow[] };
    growth7d: readonly SupportOpportunityGrowthRow[];
  };
  quickView: {
    initialOpen: boolean;
    data: SupportQuickViewData;
    sessionActionLabel?: string;
    showProfileAction: boolean;
    showTeamAction: boolean;
  };
  exclusive: ManagedExclusiveFixtureSlots;
}

const MANAGED_GROUPS: readonly ManagedGroupOption[] = [
  { id: "1", name: "越南一组", memberCount: 5 },
  { id: "2", name: "越南二组", memberCount: 4 },
];

const SUP_DAYS_7D_ALL: readonly SupportBindingsDay[] = [
  { dateLabel: "12-10", fullDate: "2026-12-10", advisorCode: 5, inherited: 4, other: 1 },
  { dateLabel: "12-11", fullDate: "2026-12-11", advisorCode: 6, inherited: 7, other: 2 },
  { dateLabel: "12-12", fullDate: "2026-12-12", advisorCode: 2, inherited: 3, other: 0 },
  { dateLabel: "12-13", fullDate: "2026-12-13", advisorCode: 4, inherited: 5, other: 1 },
  { dateLabel: "12-14", fullDate: "2026-12-14", advisorCode: 7, inherited: 6, other: 1 },
  { dateLabel: "12-15", fullDate: "2026-12-15", advisorCode: 3, inherited: 8, other: 0 },
  { dateLabel: "12-16", fullDate: "2026-12-16", advisorCode: 4, inherited: 2, other: 0, isToday: true },
];

const SUP_DAYS_7D_SINGLE: readonly SupportBindingsDay[] = [
  { dateLabel: "12-10", fullDate: "2026-12-10", advisorCode: 3, inherited: 2, other: 1 },
  { dateLabel: "12-11", fullDate: "2026-12-11", advisorCode: 4, inherited: 3, other: 1 },
  { dateLabel: "12-12", fullDate: "2026-12-12", advisorCode: 1, inherited: 2, other: 0 },
  { dateLabel: "12-13", fullDate: "2026-12-13", advisorCode: 2, inherited: 3, other: 0 },
  { dateLabel: "12-14", fullDate: "2026-12-14", advisorCode: 4, inherited: 3, other: 1 },
  { dateLabel: "12-15", fullDate: "2026-12-15", advisorCode: 2, inherited: 4, other: 0 },
  { dateLabel: "12-16", fullDate: "2026-12-16", advisorCode: 2, inherited: 1, other: 0, isToday: true },
];

function expand30d(tail: readonly SupportBindingsDay[]): SupportBindingsDay[] {
  const prefix: SupportBindingsDay[] = [];
  for (let i = 0; i < 20; i += 1) {
    const dayNum = i + 20;
    const label = dayNum <= 30 ? `11-${dayNum}` : `12-0${dayNum - 30}`;
    prefix.push({
      dateLabel: label,
      fullDate: `2026-${label}`,
      advisorCode: 2 + (i % 5),
      inherited: 2 + ((i * 2) % 6),
      other: i % 3 === 0 ? 1 : 0,
    });
  }
  return [...prefix, ...tail];
}

function supListTime(short: string, year = "2026") {
  return { short, full: `${year}-${short}` };
}

function makeSupCustomerRows(single: boolean, sessionLabel?: string, emphasizeActivityGaps = false): SupportCustomerPreviewRow[] {
  const act = (code: string) => (sessionLabel ? { label: sessionLabel, href: `#session-${code}` } : undefined);
  return [
    {
      customer: { customerId: "1072215", name: "Phan Thi Ngoc", code: "U01072215", avatarTone: 1 },
      advisor: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
      lastLoginAt: supListTime("12-16 14:17"),
      teamDirect: 4,
      teamIndirect: 6,
      teamPaidCount: 3,
      teamTotalCount: 10,
      teamOrderAmountUsdt: "1620.00",
      deviceHeldCount: 2,
      deviceOnlineCount: 2,
      maintenanceStatus: "normal",
      activityState: "active",
      todoReasons: ["reply"],
      sessionAction: act("U01072215"),
    },
    {
      customer: { customerId: "1069403", name: "郭晨阳", code: "U01069403", avatarTone: 3 },
      advisor: { name: "许嘉宁", account: "xu.jn" },
      lastLoginAt: supListTime("12-16 14:12"),
      teamDirect: 7,
      teamIndirect: 12,
      teamPaidCount: 6,
      teamTotalCount: 19,
      teamOrderAmountUsdt: "3410.00",
      deviceHeldCount: 3,
      deviceOnlineCount: 3,
      maintenanceStatus: "waiting",
      activityState: emphasizeActivityGaps ? "unknown" : "active",
      activityReason: emphasizeActivityGaps ? "本统计期未活跃，无法判断是否沉睡" : undefined,
      todoReasons: null,
      sessionAction: act("U01069403"),
    },
    {
      customer: { customerId: "1066930", name: "Le Minh Khang", code: "U01066930", avatarTone: 2 },
      advisor: single
        ? { name: "陈俊杰", account: "chen.jj" }
        : { name: "Pham Quoc Bao", alias: "BaoBao88", account: "pham.qb" },
      lastLoginAt: supListTime("12-16 14:05"),
      teamDirect: 2,
      teamIndirect: 1,
      teamPaidCount: 1,
      teamTotalCount: 3,
      teamOrderAmountUsdt: "640.00",
      deviceHeldCount: 1,
      deviceOnlineCount: 1,
      maintenanceStatus: "due",
      activityState: "active",
      todoReasons: ["due"],
      sessionAction: act("U01066930"),
    },
    {
      customer: { customerId: "1061187", name: "林雅琴", code: "U01061187", avatarTone: 4 },
      advisor: { name: "陈俊杰", account: "chen.jj" },
      lastLoginAt: supListTime("12-16 13:48"),
      teamDirect: 3,
      teamIndirect: 2,
      teamPaidCount: 2,
      teamTotalCount: 5,
      teamOrderAmountUsdt: "980.00",
      deviceHeldCount: 2,
      deviceOnlineCount: 1,
      maintenanceStatus: "normal",
      activityState: emphasizeActivityGaps ? null : "active",
      activityReason: emphasizeActivityGaps ? "活动数据未知" : undefined,
      todoReasons: ["reply"],
      sessionAction: act("U01061187"),
    },
    {
      customer: { customerId: "1070052", name: "Vo Thanh Tung", code: "U01070052", avatarTone: 0 },
      advisor: { name: "Hoang Minh Tu", alias: "Tiger", account: "hoang.mt" },
      lastLoginAt: supListTime("12-16 13:30"),
      teamDirect: 0,
      teamIndirect: 0,
      teamPaidCount: 0,
      teamTotalCount: 0,
      teamOrderAmountUsdt: "0.00",
      deviceHeldCount: 1,
      deviceOnlineCount: 1,
      maintenanceStatus: "normal",
      activityState: "active",
      todoReasons: ["first"],
      sessionAction: act("U01070052"),
    },
    {
      customer: { customerId: "1053864", name: "马晓东", code: "U01053864", avatarTone: 2 },
      advisor: single
        ? { name: "黎氏秋", alias: "阿秋", account: "le.thu" }
        : { name: "吴佳琪", alias: "Kiki07", account: "wu.jq" },
      lastLoginAt: supListTime("12-16 12:02"),
      teamDirect: 5,
      teamIndirect: 8,
      teamPaidCount: 4,
      teamTotalCount: 13,
      teamOrderAmountUsdt: "2250.00",
      deviceHeldCount: 3,
      deviceOnlineCount: 2,
      maintenanceStatus: "stopped",
      activityState: "active",
      todoReasons: null,
      sessionAction: act("U01053864"),
    },
    {
      customer: { customerId: "1067741", name: "Trinh Bao Ngoc", code: "U01067741", avatarTone: 1 },
      advisor: single
        ? { name: "许嘉宁", account: "xu.jn" }
        : { name: "Dang Thi Mai", alias: "梅梅", account: "dang.tm" },
      lastLoginAt: supListTime("12-16 10:44"),
      teamDirect: 1,
      teamIndirect: 0,
      teamPaidCount: 1,
      teamTotalCount: 1,
      teamOrderAmountUsdt: "300.00",
      deviceHeldCount: 1,
      deviceOnlineCount: 0,
      maintenanceStatus: "due",
      activityState: "active",
      todoReasons: ["due"],
      sessionAction: act("U01067741"),
    },
    {
      customer: { customerId: "1050328", name: "周子豪", code: "U01050328", avatarTone: 4 },
      advisor: { name: "赵一鸣", account: "zhao.ym" },
      lastLoginAt: supListTime("12-16 09:15"),
      teamDirect: 0,
      teamIndirect: 0,
      teamPaidCount: 0,
      teamTotalCount: 0,
      teamOrderAmountUsdt: "0.00",
      deviceHeldCount: 1,
      deviceOnlineCount: 1,
      maintenanceStatus: "normal",
      activityState: "active",
      todoReasons: ["first"],
      sessionAction: act("U01050328"),
    },
    {
      customer: { customerId: "1064475", name: "Nguyen Duc Anh", code: "U01064475", avatarTone: 3 },
      advisor: single
        ? { name: "Hoang Minh Tu", alias: "Tiger", account: "hoang.mt" }
        : { name: "Vu Hai Yen", account: "vu.hy" },
      lastLoginAt: supListTime("12-15 20:36"),
      teamDirect: 2,
      teamIndirect: 3,
      teamPaidCount: 2,
      teamTotalCount: 5,
      teamOrderAmountUsdt: "760.00",
      deviceHeldCount: 2,
      deviceOnlineCount: null,
      deviceOnlineReason: "在网情况加载失败",
      maintenanceStatus: "normal",
      activityState: "active",
      todoReasons: null,
      sessionAction: act("U01064475"),
    },
    {
      customer: { customerId: "1046692", name: "韩雪", code: "U01046692", avatarTone: 0 },
      advisor: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
      lastLoginAt: supListTime("12-02 18:10"),
      teamDirect: 0,
      teamIndirect: 0,
      teamPaidCount: 0,
      teamTotalCount: 0,
      teamOrderAmountUsdt: "0.00",
      deviceHeldCount: 1,
      deviceOnlineCount: 0,
      maintenanceStatus: "due",
      activityState: "unknown",
      activityReason: "本统计期未活跃，无法判断是否沉睡",
      todoReasons: ["due"],
      sessionAction: act("U01046692"),
    },
  ];
}

function makeSupTeamRows(single: boolean, sessionLabel?: string): SupportOpportunityTeamRow[] {
  const act = (code: string) => (sessionLabel ? { label: sessionLabel, href: `#session-${code}` } : undefined);
  const teamAct = (code: string) => ({ label: "团队", href: `#team-${code}`, variant: "ghost" as const });
  return [
    {
      customer: { customerId: "1071880", name: "Dinh Cong Vinh", code: "U01071880", avatarTone: 1 },
      advisor: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
      teamDirect: 186,
      teamIndirect: 12159,
      teamPaidCount: 1023,
      teamTotalCount: 12345,
      teamOrderAmountUsdt: "386420.00",
      selfPaid: true,
      lastLoginAt: supListTime("12-16 13:52"),
      sessionAction: act("U01071880"),
      teamAction: teamAct("U01071880"),
    },
    {
      customer: { customerId: "1055618", name: "Bui Thanh Son", code: "U01055618", avatarTone: 3 },
      advisor: { name: "许嘉宁", account: "xu.jn" },
      teamDirect: 10,
      teamIndirect: 19,
      teamPaidCount: 13,
      teamTotalCount: 29,
      teamOrderAmountUsdt: "7905.00",
      selfPaid: true,
      lastLoginAt: supListTime("12-16 11:30"),
      sessionAction: act("U01055618"),
      teamAction: teamAct("U01055618"),
    },
    {
      customer: { customerId: "1058104", name: "孙嘉豪", code: "U01058104", avatarTone: 4 },
      advisor: { name: "陈俊杰", account: "chen.jj" },
      teamDirect: 9,
      teamIndirect: 15,
      teamPaidCount: 11,
      teamTotalCount: 24,
      teamOrderAmountUsdt: "6215.50",
      selfPaid: true,
      lastLoginAt: supListTime("12-16 10:07"),
      sessionAction: act("U01058104"),
      teamAction: teamAct("U01058104"),
    },
    {
      customer: { customerId: "1060291", name: "Ngo Bao Chau", code: "U01060291", avatarTone: 2 },
      advisor: single
        ? { name: "Hoang Minh Tu", alias: "Tiger", account: "hoang.mt" }
        : { name: "Pham Quoc Bao", alias: "BaoBao88", account: "pham.qb" },
      teamDirect: 7,
      teamIndirect: 9,
      teamPaidCount: 8,
      teamTotalCount: 16,
      teamOrderAmountUsdt: "4980.00",
      selfPaid: true,
      lastLoginAt: supListTime("12-15 21:40"),
      sessionAction: act("U01060291"),
      teamAction: teamAct("U01060291"),
    },
    {
      customer: { customerId: "1049377", name: "U01049377", code: "U01049377", avatarTone: 0 },
      advisor: single
        ? { name: "赵一鸣", account: "zhao.ym" }
        : { name: "吴佳琪", alias: "Kiki07", account: "wu.jq" },
      teamDirect: 6,
      teamIndirect: 4,
      teamPaidCount: 6,
      teamTotalCount: 10,
      teamOrderAmountUsdt: "3120.00",
      selfPaid: false,
      lastLoginAt: supListTime("12-14 18:22"),
      sessionAction: act("U01049377"),
      teamAction: teamAct("U01049377"),
    },
  ];
}

function makeSupGrowthRows(sessionLabel?: string): SupportOpportunityGrowthRow[] {
  const act = (code: string) => (sessionLabel ? { label: sessionLabel, href: `#session-${code}` } : undefined);
  const teamAct = (code: string) => ({ label: "团队", href: `#team-${code}`, variant: "ghost" as const });
  return [
    {
      customer: { customerId: "1071880", name: "Dinh Cong Vinh", code: "U01071880", avatarTone: 1 },
      advisor: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
      ...previewLeader(12345, 1023, "386420.00", 142, 38),
      selfPaid: null,
      selfPaidUnavailableReason: "这位成员的订单这次没读全，本人付费情况暂不显示。",
      newMembersHref: "#members-1071880",
      teamDirectHref: "#direct-1071880",
      teamIndirectHref: "#indirect-1071880",
      teamTotalHref: "#total-1071880",
      lastLoginAt: supListTime("12-16 13:52"),
      sessionAction: act("U01071880"),
      teamAction: teamAct("U01071880"),
    },
    {
      customer: { customerId: "1055618", name: "Bui Thanh Son", code: "U01055618", avatarTone: 3 },
      advisor: { name: "许嘉宁", account: "xu.jn" },
      ...previewLeader(29, 13, "7905.00", 8, 4),
      selfPaid: true,
      newMembersHref: "#members-1055618",
      lastLoginAt: supListTime("12-16 11:30"),
      sessionAction: act("U01055618"),
      teamAction: teamAct("U01055618"),
    },
  ];
}

function makeSupQuickViewData(): SupportQuickViewData {
  return {
    customer: { customerId: "1071880", name: "Dinh Cong Vinh", code: "U01071880", avatarTone: 1 },
    advisor: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
    identity: {
      status: "ready",
      data: { userLevel: "L3", vRank: "V2", lastLoginAt: "2026-12-16 13:52" },
    },
    ownership: {
      status: "ready",
      data: { language: "中文", bindingSource: "客服邀请码", maintenanceStatus: "normal" },
    },
    funds: undefined,
    fundsHiddenNote: "资金只对你本人当前绑定的客户显示",
    firstPayment: {
      status: "ready",
      data: {
        kind: "confirmed",
        occurredAt: "2026-11-22 18:05",
        sourceLabel: "购机",
        amountUsdt: "1200.00",
        currency: "USDT",
      },
    },
    devices: {
      status: "ready",
      data: { heldCount: 3, onlineCount: 2 },
    },
    orders: {
      status: "ready",
      data: {
        recentOrder: {
          skuName: "X1 Pro 算力机",
          amountUsdt: "1200.00",
          currency: "USDT",
          statusLabel: "已完成",
          statusTone: "ok",
          orderedAt: "2026-12-02 20:31",
        },
      },
    },
    team: {
      status: "ready",
      data: {
        directCount: 12,
        indirectCount: 22,
        paidCount: 14,
        totalCount: 34,
        new7dCount: 4,
        orderAmountUsdt: "8640.00",
      },
    },
  };
}

function makeSevereRows(single: boolean): ManagedSevereWaitRow[] {
  const all: ManagedSevereWaitRow[] = [
    {
      customer: { customerId: "1059342", name: "Nguyen Thi Lan", code: "U01059342", avatarTone: 3 },
      advisor: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
      waitMinutes: 31,
      sessionAction: { label: "打开会话", href: "#session-U01059342" },
    },
    {
      customer: { customerId: "1047718", name: "王建国", code: "U01047718", avatarTone: 2 },
      advisor: { name: "陈俊杰", account: "chen.jj" },
      waitMinutes: 22,
      sessionAction: { label: "打开会话", href: "#session-U01047718" },
    },
    {
      customer: { customerId: "1063390", name: "Tran Van Khoa", code: "U01063390", avatarTone: 1 },
      advisor: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
      waitMinutes: 19,
      sessionAction: { label: "打开会话", href: "#session-U01063390" },
    },
    {
      customer: { customerId: "1052207", name: "刘思雨", code: "U01052207", avatarTone: 4 },
      advisor: { name: "Pham Quoc Bao", alias: "BaoBao88", account: "pham.qb" },
      waitMinutes: 17,
      sessionAction: { label: "打开会话", href: "#session-U01052207" },
    },
  ];
  return single ? all.filter((r) => r.advisor?.account !== "pham.qb") : all;
}

function makePerfMembersAll(): ManagedPerfMemberRow[] {
  return [
    {
      id: "xu.jn",
      agent: { name: "许嘉宁", account: "xu.jn" },
      avatarTone: 4,
      rank: 1,
      rankChange: 1,
      netUsdt: "16980.30",
      depositUsdt: "31200.00",
      withdrawUsdt: "14219.70",
      firstChargeCount: 8,
      newBindingsCount: 31,
      href: "#leaderboard-xu.jn",
    },
    {
      id: "le.thu",
      agent: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
      avatarTone: 0,
      rank: 2,
      rankChange: -1,
      netUsdt: "12860.40",
      depositUsdt: "29850.00",
      withdrawUsdt: "16989.60",
      firstChargeCount: 7,
      newBindingsCount: 28,
      href: "#leaderboard-le.thu",
    },
    {
      id: "pham.qb",
      agent: { name: "Pham Quoc Bao", alias: "BaoBao88", account: "pham.qb" },
      avatarTone: 3,
      rank: 3,
      rankChange: 2,
      netUsdt: "9315.00",
      depositUsdt: "15600.00",
      withdrawUsdt: "6285.00",
      firstChargeCount: 5,
      newBindingsCount: 22,
      href: "#leaderboard-pham.qb",
    },
    {
      id: "chen.jj",
      agent: { name: "陈俊杰", account: "chen.jj" },
      avatarTone: 1,
      rank: 4,
      rankChange: -1,
      netUsdt: "7642.20",
      depositUsdt: "18400.00",
      withdrawUsdt: "10757.80",
      firstChargeCount: 5,
      newBindingsCount: 19,
      href: "#leaderboard-chen.jj",
    },
    {
      id: "wu.jq",
      agent: { name: "吴佳琪", alias: "Kiki07", account: "wu.jq" },
      avatarTone: 4,
      rank: 5,
      rankChange: -1,
      netUsdt: "5118.60",
      depositUsdt: "9480.00",
      withdrawUsdt: "4361.40",
      firstChargeCount: 3,
      newBindingsCount: 15,
      href: "#leaderboard-wu.jq",
    },
    {
      id: "hoang.mt",
      agent: { name: "Hoang Minh Tu", alias: "Tiger", account: "hoang.mt" },
      avatarTone: 2,
      rank: 6,
      rankChange: 0,
      netUsdt: "3904.00",
      depositUsdt: "11270.00",
      withdrawUsdt: "7366.00",
      firstChargeCount: 4,
      newBindingsCount: 14,
      href: "#leaderboard-hoang.mt",
    },
    {
      id: "dang.tm",
      agent: { name: "Dang Thi Mai", alias: "梅梅", account: "dang.tm" },
      avatarTone: 1,
      rank: 7,
      rankChange: 0,
      netUsdt: "1236.50",
      depositUsdt: "4150.00",
      withdrawUsdt: "2913.50",
      firstChargeCount: 2,
      newBindingsCount: 9,
      href: "#leaderboard-dang.tm",
    },
    {
      id: "zhao.ym",
      agent: { name: "赵一鸣", account: "zhao.ym" },
      avatarTone: 2,
      rank: 8,
      rankChange: 1,
      netUsdt: "860.00",
      depositUsdt: "5800.00",
      withdrawUsdt: "4940.00",
      firstChargeCount: 3,
      newBindingsCount: 4,
      href: "#leaderboard-zhao.ym",
    },
    {
      id: "vu.hy",
      agent: { name: "Vu Hai Yen", account: "vu.hy" },
      avatarTone: 3,
      rank: 9,
      rankChange: 0,
      netUsdt: "-2310.40",
      depositUsdt: "3190.00",
      withdrawUsdt: "5500.40",
      firstChargeCount: 1,
      newBindingsCount: 6,
      href: "#leaderboard-vu.hy",
    },
  ];
}

function makePerfMembersSingle(): ManagedPerfMemberRow[] {
  return [
    {
      id: "xu.jn",
      agent: { name: "许嘉宁", account: "xu.jn" },
      avatarTone: 4,
      rank: 1,
      rankChange: 1,
      netUsdt: "16980.30",
      depositUsdt: "31200.00",
      withdrawUsdt: "14219.70",
      firstChargeCount: 8,
      newBindingsCount: 31,
      href: "#leaderboard-xu.jn",
    },
    {
      id: "le.thu",
      agent: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
      avatarTone: 0,
      rank: 2,
      rankChange: -1,
      netUsdt: "12860.40",
      depositUsdt: "29850.00",
      withdrawUsdt: "16989.60",
      firstChargeCount: 7,
      newBindingsCount: 28,
      href: "#leaderboard-le.thu",
    },
    {
      id: "chen.jj",
      agent: { name: "陈俊杰", account: "chen.jj" },
      avatarTone: 1,
      rank: 3,
      rankChange: 0,
      netUsdt: "7642.20",
      depositUsdt: "18400.00",
      withdrawUsdt: "10757.80",
      firstChargeCount: 5,
      newBindingsCount: 19,
      href: "#leaderboard-chen.jj",
    },
    {
      id: "hoang.mt",
      agent: { name: "Hoang Minh Tu", alias: "Tiger", account: "hoang.mt" },
      avatarTone: 2,
      rank: 4,
      rankChange: 0,
      netUsdt: "3904.00",
      depositUsdt: "11270.00",
      withdrawUsdt: "7366.00",
      firstChargeCount: 4,
      newBindingsCount: 14,
      href: "#leaderboard-hoang.mt",
    },
    {
      id: "zhao.ym",
      agent: { name: "赵一鸣", account: "zhao.ym" },
      avatarTone: 2,
      rank: 5,
      rankChange: 1,
      netUsdt: "860.00",
      depositUsdt: "5800.00",
      withdrawUsdt: "4940.00",
      firstChargeCount: 3,
      newBindingsCount: 4,
      href: "#leaderboard-zhao.ym",
    },
  ];
}

function makePerfByPeriod(single: boolean, totalHidden: boolean): Record<ManagedPerfPeriod, ManagedPerfPeriodSample> {
  const monthMembers = single ? makePerfMembersSingle() : makePerfMembersAll();
  const monthGroups: ManagedPerfGroupRow[] = single
    ? []
    : [
        {
          groupId: "1",
          groupName: "越南一组",
          netUsdt: "42246.90",
          depositUsdt: "96520.00",
          withdrawUsdt: "54273.10",
          firstChargeCount: 27,
          href: "#leaderboard-g1",
        },
        totalHidden
          ? {
              groupId: "2",
              groupName: "越南二组",
              incomplete: true,
              incompleteMessage: "这个组这次不写：业绩榜有一页加载失败",
              incompleteReason: "这个组的业绩榜有一页加载失败",
              netUsdt: null,
              depositUsdt: null,
              withdrawUsdt: null,
              firstChargeCount: null,
            }
          : {
              groupId: "2",
              groupName: "越南二组",
              netUsdt: "13359.70",
              depositUsdt: "32420.00",
              withdrawUsdt: "19060.30",
              firstChargeCount: 11,
              href: "#leaderboard-g2",
            },
      ];

  const monthTotal: ManagedPerfTotalData | null = totalHidden
    ? null
    : single
      ? {
          netUsdt: "42246.90",
          depositUsdt: "96520.00",
          withdrawUsdt: "54273.10",
          firstChargeCount: 27,
        }
      : {
          netUsdt: "55606.60",
          depositUsdt: "128940.00",
          withdrawUsdt: "73333.40",
          firstChargeCount: 38,
        };

  // 本周样本含负值成员（供交互验证负值向左画 data-soft-flat 排序条）
  const weekMembers: ManagedPerfMemberRow[] = monthMembers.slice(0, single ? 5 : 8).map((m, i) =>
    i === (single ? 4 : 7)
      ? {
          ...m,
          rank: i + 1,
          rankChange: null,
          netUsdt: "-2310.40",
          depositUsdt: "3190.00",
          withdrawUsdt: "5500.40",
          firstChargeCount: 1,
          newBindingsCount: 2,
        }
      : {
          ...m,
          rank: i + 1,
          rankChange: null,
          netUsdt: (Number(m.netUsdt) * 0.28).toFixed(2),
          depositUsdt: (Number(m.depositUsdt) * 0.28).toFixed(2),
          withdrawUsdt: (Number(m.withdrawUsdt) * 0.28).toFixed(2),
          firstChargeCount: Math.max(0, Math.round((m.firstChargeCount ?? 0) * 0.3)),
          newBindingsCount: Math.max(0, Math.round((m.newBindingsCount ?? 0) * 0.3)),
        },
  );

  const weekGroups: ManagedPerfGroupRow[] = single
    ? []
    : [
        {
          groupId: "1",
          groupName: "越南一组",
          netUsdt: "9840.20",
          depositUsdt: "24120.00",
          withdrawUsdt: "14279.80",
          firstChargeCount: 9,
          href: "#leaderboard-g1-week",
        },
        {
          groupId: "2",
          groupName: "越南二组",
          netUsdt: "-1420.50",
          depositUsdt: "6840.00",
          withdrawUsdt: "8260.50",
          firstChargeCount: 3,
          href: "#leaderboard-g2-week",
        },
      ];

  return {
    month: { total: monthTotal, groups: monthGroups, members: monthMembers },
    week: {
      total: single
        ? { netUsdt: "9840.20", depositUsdt: "24120.00", withdrawUsdt: "14279.80", firstChargeCount: 9 }
        : { netUsdt: "8419.70", depositUsdt: "30960.00", withdrawUsdt: "22540.30", firstChargeCount: 12 },
      groups: weekGroups,
      members: weekMembers,
    },
    today: {
      total: single
        ? { netUsdt: "2410.00", depositUsdt: "5800.00", withdrawUsdt: "3390.00", firstChargeCount: 3 }
        : { netUsdt: "3120.50", depositUsdt: "8420.50", withdrawUsdt: "5300.00", firstChargeCount: 4 },
      groups: single
        ? []
        : [
            {
              groupId: "1",
              groupName: "越南一组",
              netUsdt: "2410.00",
              depositUsdt: "5800.00",
              withdrawUsdt: "3390.00",
              firstChargeCount: 3,
              href: "#leaderboard-g1-today",
            },
            {
              groupId: "2",
              groupName: "越南二组",
              netUsdt: "710.50",
              depositUsdt: "2620.50",
              withdrawUsdt: "1910.00",
              firstChargeCount: 1,
              href: "#leaderboard-g2-today",
            },
          ],
      members: monthMembers.slice(0, single ? 5 : 6).map((m, i) => ({
        ...m,
        rank: i + 1,
        rankChange: null,
        netUsdt: (Number(m.netUsdt) * 0.06).toFixed(2),
        depositUsdt: (Number(m.depositUsdt) * 0.06).toFixed(2),
        withdrawUsdt: (Number(m.withdrawUsdt) * 0.06).toFixed(2),
        firstChargeCount: i < 3 ? 1 : 0,
        newBindingsCount: i < 4 ? 1 : 0,
      })),
    },
    lastMonth: {
      total: single
        ? { netUsdt: "68410.20", depositUsdt: "148200.00", withdrawUsdt: "79789.80", firstChargeCount: 44 }
        : { netUsdt: "91280.80", depositUsdt: "206400.00", withdrawUsdt: "115119.20", firstChargeCount: 62 },
      groups: single
        ? []
        : [
            {
              groupId: "1",
              groupName: "越南一组",
              netUsdt: "68410.20",
              depositUsdt: "148200.00",
              withdrawUsdt: "79789.80",
              firstChargeCount: 44,
              href: "#leaderboard-g1-last",
            },
            {
              groupId: "2",
              groupName: "越南二组",
              netUsdt: "22870.60",
              depositUsdt: "58200.00",
              withdrawUsdt: "35329.40",
              firstChargeCount: 18,
              href: "#leaderboard-g2-last",
            },
          ],
      members: monthMembers.map((m) => ({
        ...m,
        rankChange: null,
        netUsdt: (Number(m.netUsdt) * 1.45).toFixed(2),
        depositUsdt: (Number(m.depositUsdt) * 1.45).toFixed(2),
        withdrawUsdt: (Number(m.withdrawUsdt) * 1.45).toFixed(2),
        firstChargeCount: Math.round((m.firstChargeCount ?? 0) * 1.4),
        newBindingsCount: Math.round((m.newBindingsCount ?? 0) * 1.3),
      })),
    },
  };
}

function makeSeatWallRows(
  single: boolean,
  isCalm: boolean,
  isZero: boolean,
  isWallPartial: boolean,
): ManagedSeatWallRow[] {
  const base: ManagedSeatWallRow[] = [
    {
      id: "le.thu",
      agent: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
      replyCount: isZero ? 0 : isCalm ? 1 : 4,
      maxWaitMinutes: isZero ? null : isCalm ? 4 : 31,
      firstContactCount: 2,
      dueMaintenanceCount: 5,
      href: "#todo-le.thu",
    },
    {
      id: "chen.jj",
      agent: { name: "陈俊杰", account: "chen.jj" },
      replyCount: isZero ? 0 : isCalm ? 1 : 3,
      maxWaitMinutes: isZero ? null : isCalm ? 3 : 22,
      firstContactCount: 4,
      dueMaintenanceCount: 3,
      href: "#todo-chen.jj",
    },
    {
      id: "pham.qb",
      agent: { name: "Pham Quoc Bao", alias: "BaoBao88", account: "pham.qb" },
      replyCount: isZero ? 0 : isCalm ? 1 : 2,
      maxWaitMinutes: isZero ? null : isCalm ? 1 : 17,
      firstContactCount: 1,
      dueMaintenanceCount: 6,
      href: "#todo-pham.qb",
    },
    {
      id: "xu.jn",
      agent: { name: "许嘉宁", account: "xu.jn" },
      replyCount: isZero || isCalm ? 0 : 2,
      maxWaitMinutes: isZero || isCalm ? null : 9,
      firstContactCount: 3,
      dueMaintenanceCount: 4,
      href: "#todo-xu.jn",
    },
    {
      id: "hoang.mt",
      agent: { name: "Hoang Minh Tu", alias: "Tiger", account: "hoang.mt" },
      replyCount: isZero || isCalm ? 0 : 1,
      maxWaitMinutes: isZero || isCalm ? null : 6,
      firstContactCount: isWallPartial ? null : 3,
      firstContactUnavailableReason: isWallPartial ? "首次待联系加载失败" : undefined,
      dueMaintenanceCount: 2,
      href: "#todo-hoang.mt",
    },
    {
      id: "wu.jq",
      agent: { name: "吴佳琪", alias: "Kiki07", account: "wu.jq" },
      replyCount: isZero || isCalm ? 0 : 1,
      maxWaitMinutes: isZero || isCalm ? null : 3,
      firstContactCount: 0,
      dueMaintenanceCount: 4,
      href: "#todo-wu.jq",
    },
    {
      id: "dang.tm",
      agent: isWallPartial
        ? { name: "Dang Thi Mai", alias: null, account: null }
        : { name: "Dang Thi Mai", alias: "梅梅", account: "dang.tm" },
      replyCount: isZero || isCalm ? 0 : 1,
      maxWaitMinutes: isZero || isCalm ? null : 1,
      firstContactCount: 2,
      dueMaintenanceCount: 1,
      href: "#todo-dang.tm",
    },
    {
      id: "zhao.ym",
      agent: { name: "赵一鸣", account: "zhao.ym" },
      replyCount: 0,
      maxWaitMinutes: null,
      firstContactCount: 5,
      dueMaintenanceCount: 2,
      href: "#todo-zhao.ym",
    },
    {
      id: "vu.hy",
      agent: { name: "Vu Hai Yen", account: "vu.hy" },
      replyCount: 0,
      maxWaitMinutes: null,
      firstContactCount: 1,
      dueMaintenanceCount: 0,
      href: "#todo-vu.hy",
    },
  ];
  return single ? base.filter((r) => ["le.thu", "chen.jj", "xu.jn", "hoang.mt", "zhao.ym"].includes(r.id)) : base;
}

function previewUnassigned(groupId?: string) {
  const readAt = Date.parse("2026-12-16T07:20:00Z");
  const rows = [[101, 1, 4], [101, 1, 12], [102, 2, 8], [103, 2, 6]].map(([userId, group, minutes], i) =>
    parseInboxHistoryRow({ id: i + 1, conversationNo: `preview-${i}`, userId, ownerAgentId: null,
      conversationType: "SUPPORT", status: "OPEN", archived: false, version: 1, unreadCount: 1,
      updatedAt: new Date(readAt).toISOString(), pendingReplyCount: 1, pendingReplySince: new Date(readAt - minutes * 60_000).toISOString(),
      ...(groupId && { routeState: "GROUP", routeGroupId: group }),
    }, !!groupId));
  const result = readUnassignedWaits(rows, readAt, groupId ? Number(groupId) : undefined);
  if (!result.waits) throw new Error(result.errorDetail);
  return result.waits.map(row => row.minutes);
}

export function buildManagedFixture(stateName: ManagedStateName, selectedGroupId: string | null): ManagedPreviewFixture {
  const isLoading = stateName === "sup-loading";
  const isPre = stateName === "sup-pre-backend";
  const isSingle = stateName === "sup-single";
  const isNoGroup = stateName === "sup-no-group";
  const isDual = stateName === "sup-dual";
  const isCalm = stateName === "sup-calm";
  const isZero = stateName === "sup-zero";
  const isBlockFailed = stateName === "sup-block-failed";
  const isNoM1 = stateName === "sup-no-m1";
  const isThresholdUnknown = stateName === "sup-threshold-unknown";
  const isSevereOpen = stateName === "sup-severe-open";
  const isWallPartial = stateName === "sup-wall-partial";
  const isTotalHidden = stateName === "sup-total-hidden";
  const isProvisional = stateName === "sup-provisional";

  const hasM1 = !isNoM1;
  const hasM3Read = true;
  const hasM3Write = true;
  const hasTeamRead = true;
  const hasAssign = !isNoM1;
  const groupId = selectedGroupId ?? undefined;
  const capability = capabilityStatus("B317", parseCapabilities({ B317: isPre ? "unsupported" : "supported" }, "support"));
  const routingUnavailable = !!groupId && capability === "unsupported";
  const unassignedWaits = isCalm || isZero || routingUnavailable ? [] : previewUnassigned(groupId);
  const severeEntry = severeTodoEntry({ mode: "MANAGED", groupId }, () => hasM1, capability);

  // 1. Header controls (视角与组切换)
  const headerControls: ManagedHeaderControlsProps = {
    viewSwitch: isDual ? { active: "managed" } : null,
    groupScope:
      isNoGroup || !hasM1
        ? null
        : {
            status: "ready",
            groups: MANAGED_GROUPS,
            selectedGroupId,
            allLabel: "全部负责组",
            allSubLabel: "越南一组、越南二组",
          },
  };

  // 2. Banner + Severe Wait List (PRD §4.1; 会话时间按 PRD §6 写「读取于」)
  const severeRows = makeSevereRows(isSingle);
  const bannerSection: ManagedBannerSectionProps = {
    loading: isLoading || isNoGroup,
    sessionFailure: isBlockFailed
      ? {
          headline: "会话加载失败，现在不能确定有没有客户在等",
          action: { label: "重试", onClick: () => {}, variant: "secondary" },
        }
      : null,
    unassignedAlert:
      !isLoading && !isNoGroup && !isBlockFailed && unassignedWaits.some(minutes => minutes >= 5) && !isThresholdUnknown
        ? {
            thresholdMinutes: 5,
            action: {
              label: hasAssign ? "去分配" : "查看",
              href: "#unassigned",
              variant: "danger",
            },
          }
        : null,
    groupSevereAlert:
      !isLoading && !isNoGroup && !isBlockFailed && !isCalm && !isZero
        ? {
            thresholdMinutes: 15,
            expanded: isSevereOpen,
            action: {
              label: isSevereOpen ? "收起" : "查看",
              onClick: () => {},
              variant: "secondary",
              expanded: isSevereOpen,
            },
          }
        : null,
    selfSevereAlert:
      !isLoading && !isNoGroup && !isBlockFailed && isDual
        ? {
            action: {
              label: "去回复",
              href: "#self-view",
              variant: "secondary",
            },
          }
        : null,
    severeList: {
      open: isSevereOpen && !isLoading && !isNoGroup && !isBlockFailed,
      status: "ready",
      readAt: "读取于 14:20",
      rows: severeRows,
    },
  };

  // 3. Group Performance (PRD §4.4)
  const groupPerfByPeriod = makePerfByPeriod(isSingle, isTotalHidden);
  const monthPerf = groupPerfByPeriod.month;
  const groupPerformance: ManagedGroupPerformanceProps = {
    status: isLoading ? "loading" : "ready",
    period: "month",
    asOf: "截至 14:10",
    provisional: isProvisional,
    total: isProvisional ? null : monthPerf.total,
    totalHidden: !isProvisional && isTotalHidden,
    totalHiddenReason: "业绩榜有一页加载失败，按榜相加会少算；各组和组员照常",
    onRetryTotal: isTotalHidden ? () => {} : undefined,
    showGroupBreakdown: !isSingle,
    groups: monthPerf.groups,
    members: monthPerf.members,
    totalMemberCount: monthPerf.members.length,
    viewAll: { label: "查看全部", href: "#managed-leaderboard" },
  };

  // 4. Shared Group Customer Network
  const days7d = isSingle ? SUP_DAYS_7D_SINGLE : SUP_DAYS_7D_ALL;
  const days30d = expand30d(days7d);

  const network: SupportCustomerNetworkProps = {
    title: "组客户网络",
    status: isLoading ? "loading" : "ready",
    currentAsOf: "截至 14:18",
    customersLink: hasM1 ? { label: "去「客户」", href: "#managed-customers" } : undefined,
    boundTotal: isSingle ? 702 : 1284,
    boundHref: hasM1 ? "#managed-customers-all" : undefined,
    sourcesStatus: isPre ? "unavailable" : "ready",
    sources: isSingle
      ? [
          { key: "INHERITED", label: "邀请继承", count: 405, href: hasM1 ? "#src-inh" : undefined },
          { key: "ADVISOR_CODE", label: "客服邀请码", count: 221, href: hasM1 ? "#src-inv" : undefined },
          { key: "ASSIGNED", label: "分配", count: 76, href: hasM1 ? "#src-oth" : undefined },
        ]
      : [
          { key: "INHERITED", label: "邀请继承", count: 742, href: hasM1 ? "#src-inh" : undefined },
          { key: "ADVISOR_CODE", label: "客服邀请码", count: 391, href: hasM1 ? "#src-inv" : undefined },
          { key: "ASSIGNED", label: "分配", count: 128, href: hasM1 ? "#src-oth" : undefined },
          { key: "MIGRATED", label: "历史迁移", count: 23, href: hasM1 ? "#src-mig" : undefined },
        ],
    sourcesExplain: "客户用组员的邀请码注册算客服邀请码；客户邀请来的人自动跟同一位客服，算邀请继承",
    stats: [
      { key: "active", label: "近 30 天活跃", count: isSingle ? 281 : 506, dotTone: "ok", href: hasM1 ? "#stat-active" : undefined },
      { key: "dormant", label: "沉睡", count: isSingle ? 172 : 318, dotTone: "other", href: hasM1 ? "#stat-dormant" : undefined },
    ],
    devices: {
      status: "ready",
      total: isSingle ? 806 : 1463,
      online: isSingle ? 680 : 1236,
      offline: isSingle ? 103 : 188,
      connectionUnknown: isSingle ? 23 : 39,
      unknownHoldingCount: isSingle ? 4 : 9,
      href: hasM1 ? "#managed-devices" : undefined,
    },
    bindings: {
      status: isPre ? "unavailable" : "ready",
      subtitle: "期间 · 客户第一次绑到组员那天算一次",
      range: "7d",
      days: days7d,
      publishedAt: "12-16 14:10",
      explainNote: "按绑定时客服所在的组算",
    },
  };

  // 5. Shared Customer List Preview (omitted when lacking M1 read)
  const supCombos: SupportCustomerComboOption[] = [
    { key: "service", label: "服务" },
    { key: "team", label: "裂变" },
    { key: "devices", label: "设备", unavailable: isPre },
  ];

  const customers: SupportCustomerListPreviewProps | null = hasM1
    ? {
        title: "客户",
        subtitle: "「客户」表「已绑定」的前 10 位，顺序相同",
        status: isLoading ? "loading" : "ready",
        asOf: "截至 14:18",
        combos: supCombos,
        activeCombo: "service",
        showAdvisorColumn: true,
        rows: makeSupCustomerRows(isSingle, "联系", stateName === "sup-list-gaps"),
        viewAll: { label: "查看全部", href: "#managed-customers" },
      }
    : null;

  // 6. Shared Opportunities
  const supTabs: SupportOpportunityTabItem[] = [
    { key: "teamPaid", label: "带团队最好", count: isSingle ? 52 : 96, unavailable: isPre },
    { key: "teamUnpaid", label: "团队待转化", count: isSingle ? 77 : 141, unavailable: isPre },
    { key: "paidNoInvites", label: "付费未邀请", count: isSingle ? 25 : 47, unavailable: isPre },
    { key: "pendingPayment", label: "待付款订单", count: isSingle ? 12 : 23, unavailable: isPre },
    { key: "growth7d", label: "近 7 天团队增长最快", count: 2, unavailable: isPre },
  ];

  const lists = previewTeamLists(isPre ? [] : makeSupTeamRows(isSingle, "联系"));
  const pendingPayment = previewPayableOrders("MANAGED", isPre ? 0 : isSingle ? 12 : 23, "联系", lists.teamPaid);
  const growthRows = isPre ? [] : makeSupGrowthRows("联系");

  const opportunities: SupportOpportunitiesProps = {
    status: isLoading ? "loading" : "ready",
    tabStatus: isPre ? "unavailable" : "ready",
    asOf: "截至 14:10",
    tabs: supTabs,
    activeTab: "teamPaid",
    showAdvisorColumn: true,
    teamRows: lists.teamPaid,
    pendingOrderTotal: pendingPayment.total,
    pendingOrderRows: pendingPayment.rows,
    growthRows,
    scopeNote: "范围是负责组的已绑定客户",
    viewAll: hasM1 && !isPre ? { label: "查看全部", href: "#managed-opp-all" } : undefined,
  };

  // 7. Managed Now Panel (PRD §4.2; 会话、待分配池、接待名册时间按 PRD §6 写「读取于」)
  const groupWaits = isZero
    ? []
    : isCalm
      ? [4, 3, 1]
      : isSingle
        ? [31, 22, 19, 11, 9, 8, 6, 4, 3, 2]
        : [31, 22, 19, 17, 11, 9, 8, 6, 6, 4, 3, 3, 2, 1];
  const severeCount = groupWaits.filter((w) => w >= 15).length;

  const unassignedLane: SupportWaitLaneProps = {
    status: unassignedWaits.length === 0 ? "empty" : "ready",
    waits: unassignedWaits,
    marks: isThresholdUnknown ? [] : [{ minutes: 5, label: "提醒", tone: "danger" }],
    zoneTones: ["neutral", "danger"],
    plain: isThresholdUnknown,
    ariaLabel: "无人接待客户等了多久",
    emptyText: "没有无人接待的客户",
  };

  const groupReplyLane: SupportWaitLaneProps = {
    status: groupWaits.length === 0 ? "empty" : "ready",
    waits: groupWaits,
    marks: [
      { minutes: 5, label: "提醒", tone: "warn" },
      { minutes: 15, label: "严重超时", tone: "danger" },
    ],
    zoneTones: ["neutral", "warn", "danger"],
    ariaLabel: "组内待回复客户等了多久",
    emptyText: "组内没有待回复",
  };

  const nowPanel: ManagedNowPanelProps = {
    status: isLoading ? "loading" : "ready",
    subtitle: groupId ? "当前 · 所选组组员名下和分到本组没人接的会话，一位客户只算一次" : undefined,
    sessionReadAt: "读取于 14:20",
    sessionError: isBlockFailed
      ? {
          title: "会话加载失败",
          detail: "无人接待和组内待回复暂时不能确定，不代表没有客户在等",
          onRetry: () => {},
        }
      : null,
    unassigned: isBlockFailed
      ? null
      : routingUnavailable
        ? {
            status: "unavailable",
            unavailableTitle: "选单组时还看不出无人接待",
            unavailableLines: ["没人接的会话现在分不出属于哪个组", "切到「全部负责组」可以看"],
          }
        : unassignedWaits.length === 0
          ? {
              status: "empty",
              count: 0,
              emptyTitle: "没有无人接待的客户",
              emptyDetail: "客户发了消息、还没分到人时出现在这里",
            }
          : {
              status: "ready",
              count: unassignedWaits.length,
              maxWaitMinutes: Math.max(...unassignedWaits),
              exceededThreshold: !isThresholdUnknown && Math.max(...unassignedWaits) >= 5,
              actionLink: { label: "去专属会话待分配", href: "#unassigned-sessions" },
              lane: unassignedLane,
              thresholdError: isThresholdUnknown ? { message: "提醒时长加载失败", onRetry: () => {} } : null,
            },
    groupReply: isBlockFailed
      ? null
      : groupWaits.length === 0
        ? {
            status: "empty",
            count: 0,
            emptyTitle: "组内没有待回复",
          }
        : {
            status: "ready",
            count: groupWaits.length,
            severeCount,
            severeAction: severeCount > 0 && severeEntry.href ? { label: "查看严重超时", href: severeEntry.href } : undefined,
            policyError: severeCount > 0 && severeEntry.reason ? { message: `严重超时 · ${severeEntry.reason}` } : null,
            actionLink: hasM1 ? { label: "去待跟进", href: "#managed-todo-reply" } : undefined,
            lane: groupReplyLane,
          },
    pendingAssign: hasM1
      ? {
          status: "ready",
          count: isZero || isCalm ? 2 : isSingle ? 5 : 9,
          timeLabel: "读取于 14:20",
          href: "#managed-pool",
        }
      : null,
    pendingFollow: {
      status: isBlockFailed ? "error" : "ready",
      count: isBlockFailed ? null : isZero ? 12 : isCalm ? 18 : isSingle ? 22 : 37,
      timeLabel: "截至 14:18",
      unavailableReason: isBlockFailed ? "待跟进加载失败" : undefined,
      href: hasM1 ? "#managed-todo" : undefined,
    },
    receivableStaff: hasM1
      ? {
          status: "ready",
          available: isZero || isCalm ? 7 : isSingle ? 4 : 6,
          total: isSingle ? 5 : 9,
          readAt: "读取于 14:20",
          href: "#managed-roster",
        }
      : null,
    selfReminder: isDual
      ? {
          waitingCount: 3,
          maxWaitMinutes: 18,
          waitSeverity: "danger",
          actionLabel: "切到我本人",
          href: "#self-view",
        }
      : null,
  };

  // 8. Managed Seat Wall (PRD §4.3; 无 M1 读权时不出现；会话读取时间写「读取于」)
  const seatWall: ManagedSeatWallProps | null = hasM1
    ? {
        status: isLoading ? "loading" : "ready",
        rows: makeSeatWallRows(isSingle, isCalm, isZero, isWallPartial),
        showReplyMetrics: hasM3Read,
        replyReadAt: "读取于 14:20",
        replyLoadFailed: isBlockFailed,
        timeoutPolicy: { remindMinutes: 5, severeMinutes: 15 },
        noMaintenanceCycle: isWallPartial,
        firstContactAsOf: "截至 14:18",
        dueMaintenanceAsOf: "截至 14:18",
        notice: isBlockFailed
          ? {
              tone: "danger",
              message: "会话加载失败，待回复和最久等待写「—」；首次待联系、待维护照常",
              onRetry: () => {},
            }
          : isWallPartial
            ? {
                tone: "warn",
                message: "待维护写「—」：没设维护周期；Hoang Minh Tu 的首次待联系加载失败",
                onRetry: () => {},
              }
            : null,
        viewAll: { label: "查看待跟进", href: "#managed-todo" },
      }
    : null;

  // 9. Dual Supervisor Always-Open Card (PRD §4.6: 我的名片横卡)
  const dualMeCard: ManagedDualMeCardProps | null = isDual
    ? {
        status: isLoading ? "loading" : "ready",
        agent: { name: "周敏", alias: "Mia", account: "zhou.min" },
        roleLabel: "专属客服",
        subtitle: "你也是专属客服",
        avatarTone: 0,
        avatarAction: { label: "更换本人头像", onClick: () => {} },
        imStatus: "ready",
        imTool: "WhatsApp",
        imLink: "https://wa.me/84901236688",
        imCopyAction: { label: "复制链接", onClick: () => {} },
        inviteStatus: "ready",
        inviteCode: "7RM4PA",
        inviteLink: "https://uvel.app/r/7RM4PA",
        inviteCopyCodeAction: { label: "复制码", onClick: () => {} },
        inviteQrAction: { label: "二维码", onClick: () => {} },
        inviteCopyLinkAction: { label: "复制链接", onClick: () => {} },
        inviteResetAction: { label: "重置", onClick: () => {} },
      }
    : null;

  return {
    stateName,
    operator: "周敏",
    loadedAt: isLoading ? null : "14:20 加载（北京时间）",
    dualView: isDual,
    noGroup: isNoGroup,
    scope: isSingle ? "single" : "all",
    scopeLabel: isSingle ? "越南一组" : "全部负责组",
    scopeSub: isSingle ? undefined : "越南一组、越南二组",
    hasM1,
    hasM3Read,
    hasM3Write,
    hasTeamRead,
    hasAssign,
    network,
    bindingsDays7d: days7d,
    bindingsDays30d: days30d,
    customers,
    opportunities,
    opportunitiesByTab: {
      ...lists,
      pendingPayment,
      growth7d: growthRows,
    },
    quickView: {
      initialOpen: stateName === "sup-quickview",
      data: makeSupQuickViewData(),
      sessionActionLabel: "发消息",
      showProfileAction: true,
      showTeamAction: true,
    },
    exclusive: {
      headerControls,
      bannerSection,
      severeInitialOpen: isSevereOpen,
      severeRows,
      groupPerformance,
      groupPerfByPeriod,
      nowPanel,
      seatWall,
      dualMeCard,
    },
  };
}

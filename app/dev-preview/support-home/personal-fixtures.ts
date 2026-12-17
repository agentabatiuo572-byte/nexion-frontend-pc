import { previewLeader } from "./growth-fixtures";
import {
  formatWaitMinutes,
  type SupportActionSpec,
  type SupportBindingsDay,
  type SupportConclusionBannerProps,
  type SupportCustomerCombo,
  type SupportCustomerComboOption,
  type SupportCustomerListPreviewProps,
  type SupportCustomerNetworkProps,
  type SupportCustomerPreviewRow,
  type SupportOpportunitiesProps,
  type SupportOpportunityGrowthRow,
  type SupportOpportunityPendingOrderRow,
  type SupportOpportunityTabItem,
  type SupportOpportunityTabKey,
  type SupportOpportunityTeamRow,
  type SupportQuickViewData,
  type SupportTodoReason,
  type SupportWaitLaneProps,
} from "@/app/_console/command-center/support";
import type {
  PersonalInviteCodeData,
  PersonalMaintenanceCardProps,
  PersonalMaintenanceDayPoint,
  PersonalPerformanceCardProps,
  PersonalPerformancePeriod,
  PersonalProfileCardProps,
  PersonalRankCardProps,
  PersonalRecentSessionItem,
  PersonalRecentSessionsCardProps,
  PersonalRecoveryPanelProps,
  PersonalTodoFilterKey,
  PersonalTodoPanelProps,
  PersonalTodoRow,
} from "@/app/_console/command-center/support/personal";

/**
 * 专属客服版显式状态名集合（30 个原型状态 + activity-verifying + todo-reconnecting = 32 态）。
 * 预览页按显式集合分派，不按前缀猜测；独有块样本在 exclusive 中留空位给 ui-personal 填充。
 */
export const PERSONAL_STATE_NAMES = [
  "peak",
  "calm",
  "many-waiting",
  "zero-todo",
  "new-advisor",
  "pre-backend",
  "dual-self",
  "todo-failed",
  "todo-failed-overdue",
  "timeout-unknown",
  "stale-todo",
  "rank-none",
  "rank-first",
  "rank-delay",
  "block-failed",
  "loading",
  "quickview",
  "quickview-partial",
  "quickview-out",
  "readonly-m3",
  "m1-only",
  "result-unknown",
  "filter-empty",
  "no-cycle",
  "perf-negative",
  "fission-empty",
  "no-team-read",
  "perf-upgrading",
  "list-funds-failed",
  "list-empty",
  "activity-verifying",
  "todo-reconnecting",
  "network-withdrawing-failed",
  "network-partial",
  "quickview-gaps",
] as const;

export type PersonalStateName = (typeof PERSONAL_STATE_NAMES)[number];
export const PERSONAL_STATE_SET: ReadonlySet<string> = new Set(PERSONAL_STATE_NAMES);

/** 专属客服版独有块样本结构（全部 32 态由 ui-personal 填充）。 */
export interface PersonalExclusiveFixtureSlots {
  /** 本月名次（PRD §3.4） */
  rank: PersonalRankCardProps;
  /** 我的业绩（PRD §3.5） */
  performance: PersonalPerformanceCardProps;
  /** 四个时段预览切换样本 */
  performanceByPeriod: Record<
    PersonalPerformancePeriod,
    Pick<
      PersonalPerformanceCardProps,
      | "netContributionUsdt"
      | "depositUsdt"
      | "depositCustomerCount"
      | "withdrawUsdt"
      | "withdrawCustomerCount"
      | "firstPaymentCount"
      | "firstPaymentBreakdown"
      | "newBoundCount"
    >
  >;
  /** 页头下结果未知面板（PRD §3.1 第 3 项） */
  recovery: PersonalRecoveryPanelProps | null;
  /** 待处理（PRD §3.3） */
  todo: PersonalTodoPanelProps;
  /** 四个待处理筛选切页样本 */
  todoRowsByFilter: Record<PersonalTodoFilterKey, readonly PersonalTodoRow[]>;
  /** 常开卡片：维护进展 / 最近会话（无 M3 读权时为 null）/ 我的名片（PRD §3.8） */
  cards: {
    maintenance: PersonalMaintenanceCardProps;
    recentSessions: PersonalRecentSessionsCardProps | null;
    profileCard: PersonalProfileCardProps;
  };
}

export interface PersonalPreviewFixture {
  stateName: PersonalStateName;
  operator: string;
  loadedAt: string | null;
  dualView: boolean;
  hasM1: boolean;
  hasM3Read: boolean;
  hasM3Write: boolean;
  hasTeamRead: boolean;
  banner: SupportConclusionBannerProps | null;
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
  waitLane: SupportWaitLaneProps | null;
  quickView: {
    initialOpen: boolean;
    data: SupportQuickViewData;
    sessionActionLabel?: string;
    showProfileAction: boolean;
    showTeamAction: boolean;
  };
  quickViewOutNotice: string | null;
  /** 本人常开卡片槽位标题列表（m1-only 仅 2 槽，常规 3 槽） */
  cardSlotTitles: readonly string[];
  /** 留给 ui-personal 填充独有块样本的空位 */
  exclusive: PersonalExclusiveFixtureSlots;
}

const DAYS_7D: readonly SupportBindingsDay[] = [
  { dateLabel: "12-10", fullDate: "2026-12-10", advisorCode: 2, inherited: 1, other: 0 },
  { dateLabel: "12-11", fullDate: "2026-12-11", advisorCode: 1, inherited: 2, other: 1 },
  { dateLabel: "12-12", fullDate: "2026-12-12", advisorCode: 0, inherited: 0, other: 0 },
  { dateLabel: "12-13", fullDate: "2026-12-13", advisorCode: 1, inherited: 1, other: 0 },
  { dateLabel: "12-14", fullDate: "2026-12-14", advisorCode: 2, inherited: 1, other: 0 },
  { dateLabel: "12-15", fullDate: "2026-12-15", advisorCode: 0, inherited: 2, other: 0 },
  { dateLabel: "12-16", fullDate: "2026-12-16", advisorCode: 1, inherited: 0, other: 0, isToday: true },
];

const DAYS_30D: readonly SupportBindingsDay[] = [
  { dateLabel: "11-20", fullDate: "2026-11-20", advisorCode: 1, inherited: 1, other: 0 },
  { dateLabel: "11-21", fullDate: "2026-11-21", advisorCode: 2, inherited: 0, other: 1 },
  { dateLabel: "11-22", fullDate: "2026-11-22", advisorCode: 0, inherited: 2, other: 0 },
  { dateLabel: "11-23", fullDate: "2026-11-23", advisorCode: 1, inherited: 1, other: 0 },
  { dateLabel: "11-24", fullDate: "2026-11-24", advisorCode: 0, inherited: 0, other: 0 },
  { dateLabel: "11-25", fullDate: "2026-11-25", advisorCode: 2, inherited: 2, other: 0 },
  { dateLabel: "11-26", fullDate: "2026-11-26", advisorCode: 1, inherited: 1, other: 1 },
  { dateLabel: "11-27", fullDate: "2026-11-27", advisorCode: 0, inherited: 1, other: 0 },
  { dateLabel: "11-28", fullDate: "2026-11-28", advisorCode: 1, inherited: 2, other: 0 },
  { dateLabel: "11-29", fullDate: "2026-11-29", advisorCode: 2, inherited: 0, other: 0 },
  { dateLabel: "11-30", fullDate: "2026-11-30", advisorCode: 1, inherited: 1, other: 0 },
  { dateLabel: "12-01", fullDate: "2026-12-01", advisorCode: 2, inherited: 2, other: 1 },
  { dateLabel: "12-02", fullDate: "2026-12-02", advisorCode: 1, inherited: 1, other: 0 },
  { dateLabel: "12-03", fullDate: "2026-12-03", advisorCode: 0, inherited: 1, other: 0 },
  { dateLabel: "12-04", fullDate: "2026-12-04", advisorCode: 2, inherited: 1, other: 0 },
  { dateLabel: "12-05", fullDate: "2026-12-05", advisorCode: 1, inherited: 0, other: 0 },
  { dateLabel: "12-06", fullDate: "2026-12-06", advisorCode: 0, inherited: 2, other: 0 },
  { dateLabel: "12-07", fullDate: "2026-12-07", advisorCode: 1, inherited: 1, other: 1 },
  { dateLabel: "12-08", fullDate: "2026-12-08", advisorCode: 2, inherited: 1, other: 0 },
  { dateLabel: "12-09", fullDate: "2026-12-09", advisorCode: 1, inherited: 2, other: 0 },
  ...DAYS_7D,
];

function listTime(short: string, year = "2026") {
  return { short, full: `${year}-${short}` };
}

function makeCustomerRows(sessionLabel?: string): SupportCustomerPreviewRow[] {
  const act = (code: string) =>
    sessionLabel ? { label: sessionLabel, href: `#session-${code}` } : undefined;
  return [
    {
      customer: { customerId: "1039552", name: "黄志强", code: "U01039552", avatarTone: 2 },
      lastLoginAt: listTime("12-16 14:11"),
      availableUsdt: "0.00",
      depositUsdt: "7600.00",
      withdrawUsdt: "7120.00",
      withdrawing: { amountUsdt: "480.00", count: 1 },
      teamDirect: 2,
      teamIndirect: 1,
      teamPaidCount: 1,
      teamTotalCount: 3,
      teamOrderAmountUsdt: "960.00",
      deviceHeldCount: 1,
      deviceOnlineCount: 0,
      maintenanceStatus: "due",
      activityState: "active",
      todoReasons: ["reply", "due"],
      sessionAction: act("U01039552"),
    },
    {
      customer: { customerId: "1048273", name: "陈嘉怡", code: "U01048273", avatarTone: 0 },
      lastLoginAt: listTime("12-16 13:53"),
      availableUsdt: "154.90",
      depositUsdt: "3200.00",
      withdrawUsdt: "2900.00",
      withdrawing: null,
      teamDirect: 14,
      teamIndirect: 17,
      teamPaidCount: 9,
      teamTotalCount: 31,
      teamOrderAmountUsdt: "5120.00",
      deviceHeldCount: 2,
      deviceOnlineCount: 1,
      maintenanceStatus: "normal",
      activityState: "active",
      todoReasons: ["reply"],
      sessionAction: act("U01048273"),
    },
    {
      customer: { customerId: "1051906", name: "Tran Minh Anh", code: "U01051906", avatarTone: 1 },
      lastLoginAt: listTime("12-16 14:01"),
      availableUsdt: "912.00",
      depositUsdt: "9300.00",
      withdrawUsdt: "6800.00",
      withdrawing: null,
      teamDirect: 0,
      teamIndirect: 0,
      teamPaidCount: 0,
      teamTotalCount: 0,
      teamOrderAmountUsdt: "0.00",
      deviceHeldCount: 2,
      deviceOnlineCount: 1,
      maintenanceStatus: "stopped",
      activityState: "active",
      todoReasons: ["reply"],
      sessionAction: act("U01051906"),
    },
    {
      customer: { customerId: "1057730", name: "李思琪", code: "U01057730", avatarTone: 4 },
      lastLoginAt: listTime("12-16 14:18"),
      availableUsdt: "386.25",
      depositUsdt: "5400.00",
      withdrawUsdt: "4980.00",
      withdrawing: { amountUsdt: "300.00", count: 1 },
      teamDirect: 1,
      teamIndirect: 0,
      teamPaidCount: 1,
      teamTotalCount: 1,
      teamOrderAmountUsdt: "420.00",
      deviceHeldCount: 1,
      deviceOnlineCount: 1,
      maintenanceStatus: "normal",
      activityState: "active",
      todoReasons: ["reply"],
      sessionAction: act("U01057730"),
    },
    {
      customer: { customerId: "1062417", name: "Nguyen Van Hai", code: "U01062417", avatarTone: 3 },
      lastLoginAt: listTime("12-16 14:16"),
      availableUsdt: "2045.10",
      depositUsdt: "18650.00",
      withdrawUsdt: "15200.00",
      withdrawing: null,
      teamDirect: 5,
      teamIndirect: 9,
      teamPaidCount: 4,
      teamTotalCount: 14,
      teamOrderAmountUsdt: "3150.00",
      deviceHeldCount: 3,
      deviceOnlineCount: 2,
      maintenanceStatus: "normal",
      activityState: "active",
      todoReasons: ["reply"],
      sessionAction: act("U01062417"),
    },
    {
      customer: { customerId: "1066081", name: "王浩然", code: "U01066081", avatarTone: 0 },
      lastLoginAt: listTime("12-16 14:19"),
      availableUsdt: "1520.40",
      depositUsdt: "12800.00",
      withdrawUsdt: "9600.00",
      withdrawing: null,
      teamDirect: 3,
      teamIndirect: 5,
      teamPaidCount: 2,
      teamTotalCount: 8,
      teamOrderAmountUsdt: "1860.00",
      deviceHeldCount: 2,
      deviceOnlineCount: 2,
      maintenanceStatus: "normal",
      activityState: "active",
      todoReasons: ["reply"],
      sessionAction: act("U01066081"),
    },
    {
      customer: { customerId: "1044318", name: "孙雨桐", code: "U01044318", avatarTone: 2 },
      lastLoginAt: listTime("12-09 16:20"),
      availableUsdt: "0.00",
      depositUsdt: "1500.00",
      withdrawUsdt: "1500.00",
      withdrawing: null,
      teamDirect: 0,
      teamIndirect: 0,
      teamPaidCount: 0,
      teamTotalCount: 0,
      teamOrderAmountUsdt: "0.00",
      deviceHeldCount: 1,
      deviceOnlineCount: 0,
      maintenanceStatus: "due",
      activityState: "dormant",
      todoReasons: ["due"],
      sessionAction: act("U01044318"),
    },
    {
      customer: { customerId: "1055092", name: "杨子涵", code: "U01055092", avatarTone: 4 },
      lastLoginAt: listTime("12-16 09:48"),
      availableUsdt: "3480.60",
      depositUsdt: "26400.00",
      withdrawUsdt: "21900.00",
      withdrawing: null,
      teamDirect: 4,
      teamIndirect: 2,
      teamPaidCount: 3,
      teamTotalCount: 6,
      teamOrderAmountUsdt: "1340.00",
      deviceHeldCount: 4,
      deviceOnlineCount: 4,
      maintenanceStatus: "due",
      activityState: "active",
      todoReasons: ["due"],
      sessionAction: act("U01055092"),
    },
    {
      customer: { customerId: "1063518", name: "Hoang Thi Lien", code: "U01063518", avatarTone: 3 },
      lastLoginAt: listTime("12-16 12:26"),
      availableUsdt: "6312.80",
      depositUsdt: "48200.00",
      withdrawUsdt: "39750.00",
      withdrawing: { amountUsdt: "1200.00", count: 2 },
      teamDirect: 6,
      teamIndirect: 11,
      teamPaidCount: 5,
      teamTotalCount: 17,
      teamOrderAmountUsdt: "2780.00",
      deviceHeldCount: 6,
      deviceOnlineCount: 5,
      maintenanceStatus: "waiting",
      activityState: "active",
      todoReasons: null,
      sessionAction: act("U01063518"),
    },
    {
      customer: { customerId: "1068890", name: "Pham Thu Ha", code: "U01068890", avatarTone: 1 },
      lastLoginAt: listTime("12-16 11:20"),
      availableUsdt: "500.00",
      depositUsdt: "500.00",
      withdrawUsdt: "0.00",
      withdrawing: null,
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
      sessionAction: act("U01068890"),
    },
  ];
}

function makeTeamRows(sessionLabel?: string, hasTeam = true): SupportOpportunityTeamRow[] {
  const act = (code: string) =>
    sessionLabel ? { label: sessionLabel, href: `#session-${code}` } : undefined;
  const teamAct = (code: string) =>
    hasTeam ? { label: "团队", href: `#team-${code}`, variant: "ghost" as const } : undefined;
  return [
    {
      customer: { customerId: "1071234", name: "Le Hoang Nam", code: "U01071234", avatarTone: 1 },
      teamDirect: 12,
      teamIndirect: 22,
      teamPaidCount: 14,
      teamTotalCount: 34,
      teamOrderAmountUsdt: "8640.00",
      selfPaid: true,
      lastLoginAt: listTime("12-16 13:52"),
      sessionAction: act("U01071234"),
      teamAction: teamAct("U01071234"),
    },
    {
      customer: { customerId: "1058812", name: "赵雅婷", code: "U01058812", avatarTone: 3 },
      teamDirect: 9,
      teamIndirect: 15,
      teamPaidCount: 11,
      teamTotalCount: 24,
      teamOrderAmountUsdt: "6215.50",
      selfPaid: true,
      lastLoginAt: listTime("12-16 10:07"),
      sessionAction: act("U01058812"),
      teamAction: teamAct("U01058812"),
    },
    {
      customer: { customerId: "1060033", name: "Vo Thi Lan", code: "U01060033", avatarTone: 2 },
      teamDirect: 7,
      teamIndirect: 9,
      teamPaidCount: 8,
      teamTotalCount: 16,
      teamOrderAmountUsdt: "4980.00",
      selfPaid: true,
      lastLoginAt: listTime("12-15 21:40"),
      sessionAction: act("U01060033"),
      teamAction: teamAct("U01060033"),
    },
    {
      customer: { customerId: "1049920", name: "周子轩", code: "U01049920", avatarTone: 4 },
      teamDirect: 6,
      teamIndirect: 4,
      teamPaidCount: 6,
      teamTotalCount: 10,
      teamOrderAmountUsdt: "3120.00",
      selfPaid: false,
      lastLoginAt: listTime("12-14 18:22"),
      sessionAction: act("U01049920"),
      teamAction: teamAct("U01049920"),
    },
    {
      customer: { customerId: "1063345", name: "Do Quang Huy", code: "U01063345", avatarTone: 0 },
      teamDirect: 5,
      teamIndirect: 6,
      teamPaidCount: 5,
      teamTotalCount: 11,
      teamOrderAmountUsdt: "2450.00",
      selfPaid: true,
      lastLoginAt: listTime("12-12 09:15"),
      sessionAction: act("U01063345"),
      teamAction: teamAct("U01063345"),
    },
  ];
}

function makePendingOrderRows(sessionLabel?: string): SupportOpportunityPendingOrderRow[] {
  const act = (code: string) =>
    sessionLabel ? { label: sessionLabel, href: `#session-${code}` } : undefined;
  return [
    {
      customer: { customerId: "1068890", name: "Pham Thu Ha", code: "U01068890", avatarTone: 1 },
      productName: "X1 Pro 算力机",
      amountUsdt: "1200.00",
      orderedAgo: "2 小时前",
      otherOrderCount: 1,
      sessionAction: act("U01068890"),
    },
    {
      customer: { customerId: "1049920", name: "周子轩", code: "U01049920", avatarTone: 4 },
      productName: "X1 Mini 算力机",
      amountUsdt: "600.00",
      orderedAgo: "5 小时前",
      otherOrderCount: 0,
      sessionAction: act("U01049920"),
    },
    {
      customer: { customerId: "1069021", name: "Bui Duc Long", code: "U01069021", avatarTone: 3 },
      productName: "X1 Pro 算力机",
      amountUsdt: "1200.00",
      orderedAgo: "18 小时前",
      otherOrderCount: 0,
      sessionAction: act("U01069021"),
    },
    {
      customer: { customerId: "1044318", name: "孙雨桐", code: "U01044318", avatarTone: 2 },
      productName: "X1 Mini 算力机",
      amountUsdt: "600.00",
      orderedAgo: "2 天前",
      otherOrderCount: 2,
      sessionAction: act("U01044318"),
    },
  ];
}

function makeGrowthRows(sessionLabel?: string, hasTeam = true): SupportOpportunityGrowthRow[] {
  const act = (code: string) =>
    sessionLabel ? { label: sessionLabel, href: `#session-${code}` } : undefined;
  const teamAct = (code: string) =>
    hasTeam ? { label: "团队", href: `#team-${code}`, variant: "ghost" as const } : undefined;
  return [
    {
      customer: { customerId: "1071234", name: "Le Hoang Nam", code: "U01071234", avatarTone: 1 },
      ...previewLeader(34, 14, "8640.00", 9, 5),
      selfPaid: true,
      newMembersHref: "#members-1071234",
      teamDirectHref: "#direct-1071234",
      teamIndirectHref: "#indirect-1071234",
      lastLoginAt: listTime("12-16 13:52"),
      sessionAction: act("U01071234"),
      teamAction: teamAct("U01071234"),
    },
    {
      customer: { customerId: "1058812", name: "赵雅婷", code: "U01058812", avatarTone: 3 },
      ...previewLeader(24, 11, "6215.50", 7, 4),
      selfPaid: null,
      selfPaidUnavailableReason: "这位成员的订单这次没读全，本人付费情况暂不显示。",
      newMembersHref: "#members-1058812",
      teamDirectHref: "#direct-1058812",
      teamIndirectHref: "#indirect-1058812",
      lastLoginAt: listTime("12-16 10:07"),
      sessionAction: act("U01058812"),
      teamAction: teamAct("U01058812"),
    },
    {
      customer: { customerId: "1048273", name: "陈嘉怡", code: "U01048273", avatarTone: 0 },
      ...previewLeader(31, 9, "5120.00", null, 3),
      teamDirect: null,
      teamIndirect: null,
      lastLoginAt: listTime("12-16 13:53"),
      sessionAction: act("U01048273"),
      teamAction: teamAct("U01048273"),
    },
  ];
}

function makeQuickViewData(mode: "full" | "partial" | "gaps", hasTeam: boolean): SupportQuickViewData {
  if (mode === "gaps") {
    return {
      customer: { customerId: "1048273", name: "陈嘉怡", code: "U01048273", avatarTone: 0 },
      identity: {
        status: "ready",
        readAt: "14:20",
        data: {
          userLevel: "L3",
          vRank: null,
          vRankReason: "团队等级暂未同步",
          lastLoginAt: { short: "12-16 13:53", full: "2026-12-16 13:53" },
        },
      },
      ownership: {
        status: "ready",
        asOf: "截至 14:18",
        data: {
          language: "中文",
          bindingSource: null,
          bindingSourceReason: "归属来源暂不可用",
          maintenanceStatus: "normal",
        },
      },
      funds: {
        status: "ready",
        asOf: "截至 14:18",
        link: { label: "资金明细", href: "#qv-funds" },
        data: {
          availableUsdt: "154.90",
          depositUsdt: "3200.00",
          withdrawUsdt: "2900.00",
          withdrawing: undefined,
          withdrawingReason: "提现中读数异常",
          note: "单位 USDT · 本人当前绑定客户才显示",
        },
      },
      firstPayment: {
        status: "forbidden",
      },
      devices: {
        status: "ready",
        asOf: "截至 14:16",
        link: { label: "设备列表", href: "#qv-devices" },
        data: { heldCount: 2, onlineCount: 1 },
      },
      orders: {
        status: "ready",
        readAt: "14:20",
        link: { label: "全部订单", href: "#qv-orders" },
        data: {
          recentOrder: {
            skuName: "X1 Pro 算力机",
            amountUsdt: "1200.00",
            currency: "USDT",
            statusLabel: "已完成",
            statusTone: "ok",
            orderedAt: { short: "12-02 20:31", full: "2026-12-02 20:31" },
          },
        },
      },
      team: hasTeam
        ? {
            status: "pending",
            pendingText: "团队统计正在生成，稍后刷新查看",
            link: { label: "团队分析", href: "#qv-team" },
          }
        : undefined,
    };
  }
  const partial = mode === "partial";
  return {
    customer: { customerId: "1048273", name: "陈嘉怡", code: "U01048273", avatarTone: 0 },
    identity: {
      status: "ready",
      readAt: "14:20",
      data: { userLevel: "L3", vRank: "V2", lastLoginAt: "2026-12-16 13:53" },
    },
    ownership: {
      status: "ready",
      asOf: "截至 14:18",
      data: { language: "中文", bindingSource: "邀请继承", maintenanceStatus: "normal" },
    },
    funds: partial
      ? {
          status: "error",
          errorDetail: "资金加载失败，其他行照常",
        }
      : {
          status: "ready",
          asOf: "截至 14:18",
          link: { label: "资金明细", href: "#qv-funds" },
          data: {
            availableUsdt: "154.90",
            depositUsdt: "3200.00",
            withdrawUsdt: "2900.00",
            withdrawing: null,
            note: "单位 USDT · 本人当前绑定客户才显示",
          },
        },
    firstPayment: {
      status: "ready",
      asOf: "截至 14:10",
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
      asOf: "截至 14:16",
      link: { label: "设备列表", href: "#qv-devices" },
      data: { heldCount: 2, onlineCount: 1 },
    },
    orders: {
      status: "ready",
      readAt: "14:20",
      link: { label: "全部订单", href: "#qv-orders" },
      data: {
        recentOrder: {
          skuName: "X1 Pro 算力机",
          amountUsdt: "1200.00",
          currency: "USDT",
          statusLabel: "已完成",
          statusTone: "ok",
          orderedAt: "2026-12-02 20:31",
        },
        pendingPayment: {
          skuName: "X1 Mini 算力机",
          amountUsdt: "600.00",
          orderedAgo: "2 小时前下单",
        },
      },
    },
    team: hasTeam
      ? {
          status: "ready",
          asOf: "截至 14:10",
          link: { label: "团队分析", href: "#qv-team" },
          data: {
            directCount: 14,
            indirectCount: 17,
            paidCount: 9,
            totalCount: 31,
            new7dCount: 3,
            orderAmountUsdt: "5120.00",
          },
        }
      : undefined,
  };
}

const MAINT_DAILY_PEAK: readonly PersonalMaintenanceDayPoint[] = [
  { day: "2026-12-10", label: "12-10", executionCount: 6, successfulCycleCount: 4 },
  { day: "2026-12-11", label: "12-11", executionCount: 9, successfulCycleCount: 6 },
  { day: "2026-12-12", label: "12-12", executionCount: 4, successfulCycleCount: 3 },
  { day: "2026-12-13", label: "12-13", executionCount: 7, successfulCycleCount: 5 },
  { day: "2026-12-14", label: "12-14", executionCount: 8, successfulCycleCount: 5 },
  { day: "2026-12-15", label: "12-15", executionCount: 7, successfulCycleCount: 5 },
  { day: "2026-12-16", label: "12-16", executionCount: 5, successfulCycleCount: 3 },
];

const MAINT_DAILY_ZERO: readonly PersonalMaintenanceDayPoint[] = MAINT_DAILY_PEAK.map((d) => ({
  ...d,
  executionCount: 0,
  successfulCycleCount: 0,
}));

function makeRecentSessions(canOpen: boolean): PersonalRecentSessionItem[] {
  const linkOf = (no: string) => (canOpen ? `#session-${no}` : undefined);
  return [
    {
      conversationNo: "C20261216001",
      customerName: "王浩然",
      avatarTone: 0,
      lastMessagePreview: "请问邀请码在哪里看？",
      lastMessageKind: "TEXT",
      lastTime: "12-16 14:19",
      unreadCount: 1,
      href: linkOf("C20261216001"),
    },
    {
      conversationNo: "C20261216002",
      customerName: "李思琪",
      avatarTone: 4,
      lastMessagePreview: "[图片]",
      lastMessageKind: "IMAGE",
      lastTime: "12-16 14:18",
      unreadCount: 2,
      href: linkOf("C20261216002"),
    },
    {
      conversationNo: "C20261216003",
      customerName: "Nguyen Van Hai",
      avatarTone: 3,
      lastMessagePreview: "Thanks, I will try again tonight",
      lastMessageKind: "TEXT",
      lastTime: "12-16 14:16",
      unreadCount: 1,
      href: linkOf("C20261216003"),
    },
    {
      conversationNo: "C20261216004",
      customerName: "黄志强",
      avatarTone: 2,
      lastMessagePreview: "提现申请提交了，大概多久能处理完",
      lastMessageKind: "TEXT",
      lastTime: "12-16 14:11",
      unreadCount: 3,
      href: linkOf("C20261216004"),
    },
    {
      conversationNo: "C20261216005",
      customerName: "Tran Minh Anh",
      avatarTone: 1,
      lastMessagePreview: "机器的收益今天怎么没有显示",
      lastMessageKind: "TEXT",
      lastTime: "12-16 14:01",
      unreadCount: 2,
      href: linkOf("C20261216005"),
    },
  ];
}

interface RawTodoSeed {
  id: string;
  name: string;
  code: string;
  tone: number;
  reasons: readonly SupportTodoReason[];
  waitMinutes?: number;
  waitText?: string;
  preview?: string;
}

const PEAK_TODO_SEEDS: readonly RawTodoSeed[] = [
  {
    id: "1048273",
    name: "陈嘉怡",
    code: "U01048273",
    tone: 0,
    reasons: ["reply"],
    waitMinutes: 27,
    preview: "你好，设备昨晚开始一直显示离线，重启了也不行，能帮我看看吗？",
  },
  { id: "1051906", name: "Tran Minh Anh", code: "U01051906", tone: 1, reasons: ["reply"], waitMinutes: 19 },
  { id: "1039552", name: "黄志强", code: "U01039552", tone: 2, reasons: ["reply", "due"], waitMinutes: 9 },
  { id: "1062417", name: "Nguyen Van Hai", code: "U01062417", tone: 3, reasons: ["reply"], waitMinutes: 4 },
  { id: "1057730", name: "李思琪", code: "U01057730", tone: 4, reasons: ["reply"], waitMinutes: 2 },
  { id: "1066081", name: "王浩然", code: "U01066081", tone: 0, reasons: ["reply"], waitMinutes: 1 },
  { id: "1068890", name: "Pham Thu Ha", code: "U01068890", tone: 1, reasons: ["first"], waitText: "3 小时" },
  { id: "1069021", name: "Bui Duc Long", code: "U01069021", tone: 3, reasons: ["first"], waitText: "5 小时" },
  { id: "1044318", name: "孙雨桐", code: "U01044318", tone: 2, reasons: ["due"], waitText: "到期 1 天" },
  { id: "1055092", name: "杨子涵", code: "U01055092", tone: 4, reasons: ["due"], waitText: "到期 2 天" },
];

const CALM_TODO_SEEDS: readonly RawTodoSeed[] = [
  {
    id: "1039552",
    name: "黄志强",
    code: "U01039552",
    tone: 2,
    reasons: ["reply"],
    waitMinutes: 9,
    preview: "提现申请提交了，大概多久能处理完",
  },
  { id: "1057730", name: "李思琪", code: "U01057730", tone: 4, reasons: ["reply"], waitMinutes: 3 },
  { id: "1066081", name: "王浩然", code: "U01066081", tone: 0, reasons: ["reply"], waitMinutes: 1 },
  { id: "1068890", name: "Pham Thu Ha", code: "U01068890", tone: 1, reasons: ["first"], waitText: "3 小时" },
  { id: "1069021", name: "Bui Duc Long", code: "U01069021", tone: 3, reasons: ["first"], waitText: "5 小时" },
  { id: "1044318", name: "孙雨桐", code: "U01044318", tone: 2, reasons: ["due"], waitText: "到期 1 天" },
];

const MANY_WAITING_SEEDS: readonly RawTodoSeed[] = [
  {
    id: "1060417",
    name: "Nguyen Thi Hoa",
    code: "U01060417",
    tone: 3,
    reasons: ["reply"],
    waitMinutes: 180,
    preview: "[图片]",
  },
  { id: "1039552", name: "黄志强", code: "U01039552", tone: 2, reasons: ["reply"], waitMinutes: 95 },
  { id: "1051906", name: "Tran Minh Anh", code: "U01051906", tone: 1, reasons: ["reply"], waitMinutes: 62 },
  { id: "1048273", name: "陈嘉怡", code: "U01048273", tone: 0, reasons: ["reply"], waitMinutes: 48 },
  { id: "1066752", name: "Le Van Tam", code: "U01066752", tone: 4, reasons: ["reply"], waitMinutes: 41 },
  { id: "1057730", name: "李思琪", code: "U01057730", tone: 4, reasons: ["reply"], waitMinutes: 33 },
  { id: "1068890", name: "Pham Thu Ha", code: "U01068890", tone: 1, reasons: ["first"], waitText: "3 小时" },
  { id: "1044318", name: "孙雨桐", code: "U01044318", tone: 2, reasons: ["due"], waitText: "到期 1 天" },
];

function buildTodoRows(
  seeds: readonly RawTodoSeed[],
  opts: { hasM3Read: boolean; hasM3Write: boolean; noPolicy: boolean },
): PersonalTodoRow[] {
  return seeds.map((seed, idx) => {
    const primaryReason = seed.reasons[0] ?? "first";
    const isReply = primaryReason === "reply";
    let waitUrgency: "severe" | "warn" | "normal" = "normal";
    if (isReply && opts.hasM3Read && !opts.noPolicy && seed.waitMinutes !== undefined) {
      if (seed.waitMinutes >= 15) waitUrgency = "severe";
      else if (seed.waitMinutes >= 5) waitUrgency = "warn";
    }
    let primaryAction: SupportActionSpec | undefined;
    if (opts.hasM3Write) {
      const label = primaryReason === "reply" ? "回复" : primaryReason === "due" ? "联系维护" : "发起会话";
      primaryAction = {
        label,
        href: `#todo-session-${seed.code}`,
        variant: idx === 0 ? "primary" : "secondary",
      };
    } else if (opts.hasM3Read) {
      primaryAction = {
        label: "查看会话",
        href: `#todo-session-${seed.code}`,
        variant: "secondary",
      };
    }
    return {
      customer: { customerId: seed.id, name: seed.name, code: seed.code, avatarTone: seed.tone },
      reasons: seed.reasons,
      waitText: seed.waitMinutes !== undefined ? formatWaitMinutes(seed.waitMinutes) : (seed.waitText ?? "—"),
      waitUrgency,
      latestMessagePreview: opts.hasM3Read ? (seed.preview ?? null) : null,
      primaryAction,
    };
  });
}

export function buildPersonalFixture(stateName: PersonalStateName): PersonalPreviewFixture {
  const isLoading = stateName === "loading";
  const isPre = stateName === "pre-backend";
  const isDualSelf = stateName === "dual-self";
  const isNewbie = stateName === "new-advisor" || stateName === "list-empty";
  const isReadonlyM3 = stateName === "readonly-m3";
  const isM1Only = stateName === "m1-only";
  const hasTeamRead = stateName !== "no-team-read";
  const hasM3Read = !isM1Only;
  const hasM3Write = !isM1Only && !isReadonlyM3;
  const hasM1 = true;

  const sessionLabel = hasM3Write ? "联系" : hasM3Read ? "查看会话" : undefined;

  // 1. Banner (ST-67: 使用「已达」与 >= 算法一致)
  let banner: SupportConclusionBannerProps | null = null;
  if (!isLoading && hasM3Read) {
    if (stateName === "todo-failed") {
      banner = {
        tone: "warn",
        headline: "待办加载失败，现在不能确定有没有客户在等",
        action: { label: "重试", variant: "secondary" },
      };
    } else if (
      stateName !== "calm" &&
      stateName !== "zero-todo" &&
      !isNewbie &&
      stateName !== "timeout-unknown"
    ) {
      const overdueCount = stateName === "many-waiting" ? 9 : 2;
      banner = {
        tone: "danger",
        headline: `${overdueCount} 位客户等回复已达 15 分钟`,
        sub: "按本人范围的全部会话算，一位客户只算一次",
        action: {
          label: hasM3Write ? "去回复最久的一位" : "查看会话",
          href: "#overdue-oldest",
          variant: "danger",
        },
      };
    }
  }

  // 2. Customer Network + Bindings Chart
  const zeroDays7d = DAYS_7D.map((d) => ({ ...d, advisorCode: 0, inherited: 0, other: 0 }));
  const zeroDays30d = DAYS_30D.map((d) => ({ ...d, advisorCode: 0, inherited: 0, other: 0 }));
  const activeCount = stateName === "activity-verifying" ? 58 : isNewbie ? 0 : 64;
  const isBlockFailed = stateName === "block-failed";
  const isWithdrawingFailed = stateName === "network-withdrawing-failed";
  const isNetworkPartial = stateName === "network-partial";

  const network: SupportCustomerNetworkProps = {
    title: "我的客户网络",
    status: isLoading ? "loading" : isBlockFailed ? "error" : "ready",
    overviewStatus: isNetworkPartial ? "error" : undefined,
    overviewErrorDetail: isNetworkPartial ? "客户概况加载失败，提现中和名下设备照常显示" : undefined,
    currentAsOf: isNetworkPartial ? "设备截至 14:16 · 提现中截至 14:18" : "截至 14:18",
    customersLink: hasM1 ? { label: "去「我的客户」", href: "#my-customers" } : undefined,
    boundTotal: isBlockFailed || isNetworkPartial ? null : isNewbie ? 0 : 186,
    boundHref: hasM1 ? "#my-customers-all" : undefined,
    sourcesStatus: isBlockFailed ? "error" : isPre || isDualSelf || isNetworkPartial ? "unavailable" : isNewbie ? "empty" : "ready",
    sources: isNewbie || isBlockFailed || isNetworkPartial
      ? []
      : [
          { key: "INHERITED", label: "邀请继承", count: 120, href: hasM1 ? "#src-inherited" : undefined },
          { key: "ADVISOR_CODE", label: "客服邀请码", count: 52, href: hasM1 ? "#src-advisor" : undefined },
          { key: "ASSIGNED", label: "分配", count: 14, href: hasM1 ? "#src-assigned" : undefined },
        ],
    sourcesExplain: "客户用你的邀请码注册算客服邀请码；客户邀请来的人自动跟你，算邀请继承",
    stats: [
      {
        key: "active",
        label: "近 30 天活跃",
        status: isBlockFailed || isNetworkPartial ? "error" : "ready",
        count: isBlockFailed || isNetworkPartial ? null : activeCount,
        errorDetail: isNetworkPartial ? "概况加载失败" : undefined,
        dotTone: "ok",
        href: hasM1 ? "#stat-active" : undefined,
      },
      {
        key: "dormant",
        label: "沉睡",
        status: isBlockFailed || isNetworkPartial ? "error" : "ready",
        count: isBlockFailed || isNetworkPartial ? null : isNewbie ? 0 : 41,
        errorDetail: isNetworkPartial ? "概况加载失败" : undefined,
        dotTone: "other",
        href: hasM1 ? "#stat-dormant" : undefined,
      },
      {
        key: "withdrawing",
        label: "提现中",
        status: isBlockFailed || isWithdrawingFailed ? "error" : "ready",
        count: isBlockFailed || isWithdrawingFailed ? null : isNewbie ? 0 : 3,
        errorDetail: isWithdrawingFailed ? "提现中加载失败" : undefined,
        dotTone: "progress",
        href: hasM1 ? "#stat-wd" : undefined,
      },
    ],
    activityVerifying: stateName === "activity-verifying" ? { verifiedActive: 58, verifyingCount: 6 } : null,
    devices: isBlockFailed
      ? {
          status: "error",
          total: null,
          online: null,
          offline: null,
          connectionUnknown: null,
        }
      : isDualSelf
        ? {
            status: "unavailable",
            total: null,
            online: null,
            offline: null,
            connectionUnknown: null,
            unavailableText: "「我本人」下的设备统计开放后显示",
          }
        : {
            status: "ready",
            asOf: isNetworkPartial ? "截至 14:16" : undefined,
            total: isNewbie ? 0 : 212,
            online: isNewbie ? 0 : 176,
            offline: isNewbie ? 0 : 27,
            connectionUnknown: isNewbie ? 0 : 5,
            notApplicable: isNewbie ? 0 : 4,
            unknownHoldingCount: isNewbie ? 0 : 2,
            href: hasM1 ? "#devices" : undefined,
          },
    bindings: {
      status: isBlockFailed ? "error" : isPre || isDualSelf ? "unavailable" : isNewbie ? "empty" : "ready",
      range: "7d",
      days: isNewbie ? zeroDays7d : DAYS_7D,
      publishedAt: "12-16 14:10",
      unavailableDetail: isDualSelf ? "「我本人」下的新增绑定统计开放后显示" : "按天统计新增绑定及来源，开放后显示",
    },
  };

  // 3. Customer List Preview
  const combos: SupportCustomerComboOption[] = [
    { key: "service", label: "服务" },
    { key: "funds", label: "资金" },
    ...(hasTeamRead ? [{ key: "team" as SupportCustomerCombo, label: "裂变" }] : []),
    { key: "devices", label: "设备", unavailable: isPre },
  ];

  const customers: SupportCustomerListPreviewProps = {
    title: "我的客户",
    subtitle: "「我的客户」表「全部」的前 10 位，顺序相同",
    status: isLoading ? "loading" : isNewbie ? "empty" : "ready",
    asOf: "截至 14:18",
    combos,
    activeCombo: "funds",
    rows: isNewbie ? [] : makeCustomerRows(sessionLabel),
    fundsError: stateName === "list-funds-failed" ? { message: "资金加载失败，其余列照常" } : null,
    viewAll: hasM1 ? { label: "查看全部", href: "#my-customers-all" } : undefined,
  };

  // 4. Fission Opportunities
  const allTabs: SupportOpportunityTabItem[] = [
    { key: "teamPaid", label: "带团队最好", count: isNewbie ? 0 : 18, unavailable: isPre },
    { key: "teamUnpaid", label: "团队待转化", count: isNewbie ? 0 : 26, unavailable: isPre },
    { key: "paidNoInvites", label: "付费未邀请", count: isNewbie || stateName === "fission-empty" ? 0 : 9, unavailable: isPre },
    { key: "pendingPayment", label: "待付款订单", count: isNewbie ? 0 : 4, unavailable: isPre },
    { key: "growth7d", label: "近 7 天团队增长最快", count: isNewbie ? 0 : 3, unavailable: isPre },
  ];

  const visibleTabs = hasTeamRead ? allTabs : allTabs.filter((t) => t.key === "pendingPayment");
  const initialOppTab: SupportOpportunityTabKey = !hasTeamRead
    ? "pendingPayment"
    : stateName === "fission-empty"
      ? "paidNoInvites"
      : "teamPaid";

  const teamRows = isNewbie ? [] : makeTeamRows(sessionLabel, hasTeamRead);
  const pendingRows = isNewbie ? [] : makePendingOrderRows(sessionLabel);
  const growthRows = isNewbie || !hasTeamRead || isPre ? [] : makeGrowthRows(sessionLabel, hasTeamRead);

  const oppEmptyTitle =
    stateName === "fission-empty"
      ? "还没有付费未邀请的客户"
      : isNewbie
        ? "还没有带团队的客户"
        : "暂无符合条件的客户";

  const opportunities: SupportOpportunitiesProps = {
    status: isLoading ? "loading" : "ready",
    tabStatus: isPre ? "unavailable" : isNewbie || stateName === "fission-empty" ? "empty" : "ready",
    asOf: "截至 14:10",
    tabs: visibleTabs,
    activeTab: initialOppTab,
    teamRows: stateName === "fission-empty" ? [] : teamRows,
    pendingOrderTotal: isNewbie ? 0 : 4,
    pendingOrderRows: pendingRows,
    growthRows,
    viewAll: hasM1 && !isPre ? { label: "查看全部", href: "#opp-all" } : undefined,
    emptyTitle: oppEmptyTitle,
  };

  // 5. Wait Lane (shared axis rendered in Todo area)
  let waitLane: SupportWaitLaneProps | null = null;
  if (hasM3Read && stateName !== "todo-failed" && stateName !== "todo-failed-overdue" && stateName !== "zero-todo" && !isNewbie) {
    if (isLoading) {
      waitLane = { status: "loading", waits: [], label: "待回复等多久", subLabel: "一点一位客户" };
    } else {
      const waits =
        stateName === "calm"
          ? [9, 3, 1]
          : stateName === "many-waiting"
            ? [180, 95, 62, 48, 41, 33, 27, 21, 16, 14, 13, 12, 12, 11, 10, 9, 9, 8, 7, 7, 6, 6, 5, 4, 4, 4, 3, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, 0, 0]
            : [27, 19, 9, 4, 2, 1];
      const noPolicy = stateName === "timeout-unknown";
      waitLane = {
        status: "ready",
        waits,
        marks: noPolicy
          ? []
          : [
              { minutes: 5, label: "提醒", tone: "warn" },
              { minutes: 15, label: "严重超时", tone: "danger" },
            ],
        plain: noPolicy,
        label: "待回复等多久",
        subLabel: "一点一位客户",
      };
    }
  }

  // 6. Personal Exclusive Blocks (all 32 states)
  const isRankNone = stateName === "rank-none";
  const isRankFirst = stateName === "rank-first";
  const isRankDelay = stateName === "rank-delay";
  const isUpgrading = stateName === "perf-upgrading";
  const isPerfNeg = stateName === "perf-negative";
  const isResultUnknown = stateName === "result-unknown";

  const rankAsOf = isRankDelay ? "13:40" : "14:10";
  const publishStatus = isRankDelay ? ("stale" as const) : ("fresh" as const);

  const rank: PersonalRankCardProps = {
    status: isLoading
      ? "loading"
      : isUpgrading
        ? "upgrading"
        : isRankNone
          ? "unranked"
          : "ready",
    asOf: rankAsOf,
    publishedAt: rankAsOf,
    publishStatus,
    rank: isNewbie ? 26 : isRankFirst ? 1 : 4,
    isTied: isNewbie,
    totalCandidates: 27,
    movement: isNewbie
      ? null
      : isRankFirst
        ? { direction: "up", places: 1 }
        : { direction: "up", places: 2 },
    gapToHigherUsdt: isRankFirst ? null : isNewbie ? "320.00" : "1280.50",
    firstPaymentBoardRank: isNewbie ? "并列第 20" : isRankFirst ? "第 2" : "第 6",
    customersBoardRank: isNewbie ? "第 27" : isRankFirst ? "第 1" : "第 3",
    leaderboardLink: { label: "查看业绩榜", href: "#leaderboard" },
  };

  const makeBreakdown = (depositCount: number, purchaseCount: number) =>
    isPre
      ? ({ status: "unavailable", label: "充值 / 购机分项" } as const)
      : ({ status: "ready", depositCount, purchaseCount } as const);

  const performanceByPeriod: PersonalExclusiveFixtureSlots["performanceByPeriod"] = isNewbie
    ? {
        today: {
          netContributionUsdt: "0.00",
          depositUsdt: "0.00",
          depositCustomerCount: 0,
          withdrawUsdt: "0.00",
          withdrawCustomerCount: 0,
          firstPaymentCount: 0,
          firstPaymentBreakdown: isPre ? { status: "unavailable", label: "充值 / 购机分项" } : null,
          newBoundCount: 0,
        },
        week: {
          netContributionUsdt: "0.00",
          depositUsdt: "0.00",
          depositCustomerCount: 0,
          withdrawUsdt: "0.00",
          withdrawCustomerCount: 0,
          firstPaymentCount: 0,
          firstPaymentBreakdown: isPre ? { status: "unavailable", label: "充值 / 购机分项" } : null,
          newBoundCount: 0,
        },
        thisMonth: {
          netContributionUsdt: "0.00",
          depositUsdt: "0.00",
          depositCustomerCount: 0,
          withdrawUsdt: "0.00",
          withdrawCustomerCount: 0,
          firstPaymentCount: 0,
          firstPaymentBreakdown: isPre ? { status: "unavailable", label: "充值 / 购机分项" } : null,
          newBoundCount: 0,
        },
        lastMonth: {
          netContributionUsdt: "0.00",
          depositUsdt: "0.00",
          depositCustomerCount: 0,
          withdrawUsdt: "0.00",
          withdrawCustomerCount: 0,
          firstPaymentCount: 0,
          firstPaymentBreakdown: isPre ? { status: "unavailable", label: "充值 / 购机分项" } : null,
          newBoundCount: 0,
        },
      }
    : {
        today: {
          netContributionUsdt: "1620.00",
          depositUsdt: "2820.00",
          depositCustomerCount: 5,
          withdrawUsdt: "1200.00",
          withdrawCustomerCount: 2,
          firstPaymentCount: 1,
          firstPaymentBreakdown: makeBreakdown(1, 0),
          newBoundCount: 2,
        },
        week: isPerfNeg
          ? {
              netContributionUsdt: "-2310.40",
              depositUsdt: "4120.00",
              depositCustomerCount: 6,
              withdrawUsdt: "6430.40",
              withdrawCustomerCount: 5,
              firstPaymentCount: 2,
              firstPaymentBreakdown: makeBreakdown(1, 1),
              newBoundCount: 6,
            }
          : {
              netContributionUsdt: "6480.25",
              depositUsdt: "11240.00",
              depositCustomerCount: 16,
              withdrawUsdt: "4759.75",
              withdrawCustomerCount: 7,
              firstPaymentCount: 4,
              firstPaymentBreakdown: makeBreakdown(2, 2),
              newBoundCount: 8,
            },
        thisMonth: {
          netContributionUsdt: "18420.75",
          depositUsdt: "31900.00",
          depositCustomerCount: 38,
          withdrawUsdt: "13479.25",
          withdrawCustomerCount: 17,
          firstPaymentCount: 12,
          firstPaymentBreakdown: makeBreakdown(7, 5),
          newBoundCount: 21,
        },
        lastMonth: {
          netContributionUsdt: "24910.50",
          depositUsdt: "41800.00",
          depositCustomerCount: 44,
          withdrawUsdt: "16889.50",
          withdrawCustomerCount: 21,
          firstPaymentCount: 15,
          firstPaymentBreakdown: makeBreakdown(9, 6),
          newBoundCount: 29,
        },
      };

  const initialPeriod: PersonalPerformancePeriod = isPerfNeg ? "week" : "thisMonth";
  const activePerf = performanceByPeriod[initialPeriod];

  const performance: PersonalPerformanceCardProps = {
    status: isLoading
      ? "loading"
      : isUpgrading
        ? "upgrading"
        : isRankNone
          ? "unranked"
          : "ready",
    period: initialPeriod,
    asOf: rankAsOf,
    publishStatus,
    ...activePerf,
    leaderboardLink: { label: "查看业绩榜", href: "#leaderboard" },
    myDataLink: !isDualSelf && hasM1 ? { label: "在我的数据看按月明细", href: "#my-data" } : undefined,
  };

  const recovery: PersonalRecoveryPanelProps | null = isResultUnknown
    ? {
        status: "ready",
        items: [
          {
            id: "rec-maint-1",
            title: "不再维护 · U01039552",
            submittedAt: "14:02",
            detail: "维护调整 · 原客户和理由已保留",
            commandKey: "m1-maint-20261216-140218-a9c3e1",
            actionKind: "link",
            action: { label: "去「我的客户」核对", href: "#my-customers-maint" },
          },
          {
            id: "rec-invite-1",
            title: "重置邀请码",
            submittedAt: "13:47",
            detail: "邀请码 · 旧码可能已经失效",
            commandKey: "m1-invite-reset-20261216-134705-7b2d",
            actionKind: "query",
            action: { label: "查询原操作", onClick: () => {} },
          },
          {
            id: "rec-avatar-1",
            title: "更换本人头像",
            submittedAt: "13:30",
            detail: "头像 · 上传的草稿已保留",
            commandKey: "self-avatar-20261216-133012-4f8a",
            actionKind: "query",
            action: { label: "查询原操作", onClick: () => {} },
          },
          {
            id: "rec-bulk-1",
            title: "圈选群发 · 12 位客户",
            submittedAt: "11:20",
            detail: "群发 · 发送对象和内容已保留",
            commandKey: "m1-bulk-20261216-112044-e301",
            actionKind: "link",
            action: { label: "去「我的客户」核对", href: "#my-customers-bulk" },
          },
        ],
      }
    : null;

  const isTodoFailed = stateName === "todo-failed" || stateName === "todo-failed-overdue";
  const isZeroTodo = stateName === "zero-todo";
  const isFilterEmpty = stateName === "filter-empty";
  const isNoCycle = stateName === "no-cycle";
  const isTimeoutUnknown = stateName === "timeout-unknown";
  const isStaleTodo = stateName === "stale-todo";
  const isReconnecting = stateName === "todo-reconnecting";
  const isManyWaiting = stateName === "many-waiting";

  const todoSeeds =
    stateName === "calm"
      ? CALM_TODO_SEEDS
      : isManyWaiting
        ? MANY_WAITING_SEEDS
        : isZeroTodo || isNewbie
          ? []
          : PEAK_TODO_SEEDS;

  const todoOpts = { hasM3Read, hasM3Write, noPolicy: isTimeoutUnknown };
  const allTodoRows = buildTodoRows(todoSeeds, todoOpts);
  const todoRowsByFilter: Record<PersonalTodoFilterKey, readonly PersonalTodoRow[]> = {
    all: allTodoRows,
    reply: buildTodoRows(
      todoSeeds.filter((s) => s.reasons.includes("reply")),
      todoOpts,
    ),
    first: isFilterEmpty
      ? []
      : buildTodoRows(
          todoSeeds.filter((s) => s.reasons.includes("first")),
          todoOpts,
        ),
    due: isNoCycle
      ? []
      : buildTodoRows(
          todoSeeds.filter((s) => s.reasons.includes("due")),
          todoOpts,
        ),
  };

  const initialTodoFilter: PersonalTodoFilterKey = isFilterEmpty
    ? "first"
    : isNoCycle
      ? "due"
      : "all";

  const todoCounts =
    stateName === "calm"
      ? { all: 14, reply: 3, first: 6, due: 8 }
      : isManyWaiting
        ? { all: 55, reply: 40, first: 9, due: 11 }
        : isZeroTodo || isNewbie
          ? { all: 0, reply: 0, first: 0, due: 0 }
          : isFilterEmpty
            ? { all: 17, reply: 6, first: 0, due: 11 }
            : isNoCycle
              ? { all: 15, reply: 6, first: 9, due: null }
              : { all: 23, reply: 6, first: 9, due: 11 };

  const sharedInviteCode: PersonalInviteCodeData = isResultUnknown
    ? {
        status: "pending",
        pendingMessage:
          "上次重置邀请码结果未知（提交时间：13:47，北京时间）；查到结果前不能复制，也不显示链接和二维码。",
        onReconcile: () => {},
      }
    : {
        status: "ready",
        code: "8K2QLX",
        shareUrl: "https://uvel.app/r/8K2QLX",
        onCopyCode: () => {},
        onCopyLink: () => {},
        onDownloadQr: () => {},
        onReset: () => {},
      };

  const todo: PersonalTodoPanelProps = {
    status: isLoading ? "loading" : isTodoFailed ? "error" : "ready",
    readAt: isLoading || isTodoFailed ? null : isStaleTodo ? "14:12" : "14:20",
    mode: isNewbie
      ? "newAdvisor"
      : isZeroTodo
        ? "allClear"
        : isFilterEmpty
          ? "filterEmpty"
          : isNoCycle
            ? "noCycle"
            : "list",
    counts: isTodoFailed ? undefined : todoCounts,
    activeFilter: initialTodoFilter,
    waitLane,
    alertSettings: hasM3Read ? { soundEnabled: true, desktopEnabled: true } : null,
    timeoutPolicyError: isTimeoutUnknown
      ? { message: "超时策略加载失败，等待时长照写、不按超时上色" }
      : null,
    staleNotice: isStaleTodo ? { readAt: "14:12" } : null,
    reconnectNotice: isReconnecting ? { exhausted: false } : null,
    rows: todoRowsByFilter[initialTodoFilter],
    wideWait: isManyWaiting,
    dormantAction:
      isZeroTodo && hasM1 ? { label: "去联系沉睡客户", href: "#dormant-customers" } : undefined,
    inviteCode: sharedInviteCode,
    viewAllLink: hasM1 ? { label: "查看全部待办", href: "#my-customers-todo" } : undefined,
  };

  const maintenance: PersonalMaintenanceCardProps = {
    status: isLoading ? "loading" : "ready",
    periodText: "12-01 至 12-16（北京时间）· 执行后要出现新的账户活动才算成功",
    summary: isNewbie
      ? { executionCount: 0, successfulCycleCount: 0, successfulCustomerCount: 0, stoppedCustomerCount: 0 }
      : { executionCount: 46, successfulCycleCount: 31, successfulCustomerCount: 27, stoppedCustomerCount: 5 },
    daily: isNewbie ? MAINT_DAILY_ZERO : MAINT_DAILY_PEAK,
  };

  const recentSessions: PersonalRecentSessionsCardProps | null = hasM3Read
    ? {
        status: isLoading ? "loading" : isNewbie ? "empty" : "ready",
        readAt: isLoading ? null : "14:20",
        viewAllLink: { label: "查看会话", href: "#sessions" },
        items: isNewbie ? [] : makeRecentSessions(hasM3Read),
        emptyText: isNewbie
          ? "暂无最近会话，有绑定客户后可从这里快速回到会话"
          : "暂无最近会话，可从「我的客户」发起会话",
      }
    : null;

  const profileCard: PersonalProfileCardProps = {
    status: isLoading ? "loading" : "ready",
    agent: { name: "林小雨", alias: "Rain", account: "lin.xy" },
    avatarTone: 0,
    roleLabel: isDualSelf ? "客服主管 · 兼专属客服" : "专属客服",
    avatarAction: { label: "更换本人头像", onClick: () => {} },
    avatarRecovery: isResultUnknown
      ? {
          tone: "warn",
          message: "上次更换本人头像（13:30 提交）结果未知，请先查询保存结果",
          action: { label: "查询保存结果", onClick: () => {} },
        }
      : null,
    im: {
      status: "ready",
      toolLabel: "Telegram",
      link: "https://t.me/linxiaoyu_uvel",
      onCopyLink: () => {},
    },
    inviteCode: sharedInviteCode,
  };

  return {
    stateName,
    operator: "林小雨",
    loadedAt: isLoading ? null : "14:20 加载（北京时间）",
    dualView: isDualSelf,
    hasM1,
    hasM3Read,
    hasM3Write,
    hasTeamRead,
    banner,
    network,
    bindingsDays7d: isNewbie ? zeroDays7d : DAYS_7D,
    bindingsDays30d: isNewbie ? zeroDays30d : DAYS_30D,
    customers,
    opportunities,
    opportunitiesByTab: {
      teamPaid: teamRows,
      teamUnpaid: teamRows,
      paidNoInvites: stateName === "fission-empty" ? [] : teamRows.slice(0, 3),
      pendingPayment: { total: isNewbie ? 0 : 4, rows: pendingRows },
      growth7d: growthRows,
    },
    waitLane,
    quickView: {
      initialOpen: stateName === "quickview" || stateName === "quickview-partial" || stateName === "quickview-gaps",
      data: makeQuickViewData(
        stateName === "quickview-gaps" ? "gaps" : stateName === "quickview-partial" ? "partial" : "full",
        hasTeamRead,
      ),
      sessionActionLabel: hasM3Write ? "发消息" : hasM3Read ? "查看会话" : undefined,
      showProfileAction: true,
      showTeamAction: hasTeamRead,
    },
    quickViewOutNotice: stateName === "quickview-out" ? "客户不在你的范围，已关闭客户速览" : null,
    cardSlotTitles: hasM3Read ? ["维护进展", "最近会话", "我的名片"] : ["维护进展", "我的名片"],
    exclusive: {
      rank,
      performance,
      performanceByPeriod,
      recovery,
      todo,
      todoRowsByFilter,
      cards: {
        maintenance,
        recentSessions,
        profileCard,
      },
    },
  };
}

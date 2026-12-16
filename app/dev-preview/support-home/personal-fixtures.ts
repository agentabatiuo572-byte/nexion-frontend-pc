import type {
  SupportBindingsDay,
  SupportConclusionBannerProps,
  SupportCustomerCombo,
  SupportCustomerComboOption,
  SupportCustomerListPreviewProps,
  SupportCustomerNetworkProps,
  SupportCustomerPreviewRow,
  SupportOpportunitiesProps,
  SupportOpportunityGrowthRow,
  SupportOpportunityPendingOrderRow,
  SupportOpportunityTabItem,
  SupportOpportunityTabKey,
  SupportOpportunityTeamRow,
  SupportQuickViewData,
  SupportWaitLaneProps,
} from "@/app/_console/command-center/support";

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
] as const;

export type PersonalStateName = (typeof PERSONAL_STATE_NAMES)[number];
export const PERSONAL_STATE_SET: ReadonlySet<string> = new Set(PERSONAL_STATE_NAMES);

/** 留给 ui-personal 补齐独有块数据的空位结构。 */
export interface PersonalExclusiveFixtureSlots {
  /** 本月名次（ui-personal 填充） */
  rank: unknown | null;
  /** 我的业绩（ui-personal 填充） */
  performance: unknown | null;
  /** 结果未知面板（ui-personal 填充） */
  recovery: unknown | null;
  /** 待处理名单行与四筛（ui-personal 填充） */
  todo: unknown | null;
  /** 常开卡片：维护进展 / 最近会话 / 我的名片（ui-personal 填充） */
  cards: {
    maintenance: unknown | null;
    recentSessions: unknown | null;
    profileCard: unknown | null;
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

function makeCustomerRows(sessionLabel?: string): SupportCustomerPreviewRow[] {
  const act = (code: string) =>
    sessionLabel ? { label: sessionLabel, href: `#session-${code}` } : undefined;
  return [
    {
      customer: { customerId: "1039552", name: "黄志强", code: "U01039552", avatarTone: 2 },
      lastLoginAt: "12-16 14:11",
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
      lastLoginAt: "12-16 13:53",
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
      lastLoginAt: "12-16 14:01",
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
      lastLoginAt: "12-16 14:18",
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
      lastLoginAt: "12-16 14:16",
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
      lastLoginAt: "12-16 14:19",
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
      lastLoginAt: "12-09 16:20",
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
      lastLoginAt: "12-16 09:48",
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
      lastLoginAt: "12-16 12:26",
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
      lastLoginAt: "12-16 11:20",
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
      lastLoginAt: "12-16 13:52",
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
      lastLoginAt: "12-16 10:07",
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
      lastLoginAt: "12-15 21:40",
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
      lastLoginAt: "12-14 18:22",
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
      lastLoginAt: "12-12 09:15",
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
      newPaid7d: 5,
      newMembers7d: 9,
      newMembersHref: "#members-1071234",
      teamPaidCount: 14,
      teamTotalCount: 34,
      teamOrderAmountUsdt: "8640.00",
      lastLoginAt: "12-16 13:52",
      sessionAction: act("U01071234"),
      teamAction: teamAct("U01071234"),
    },
    {
      customer: { customerId: "1058812", name: "赵雅婷", code: "U01058812", avatarTone: 3 },
      newPaid7d: 4,
      newMembers7d: 7,
      newMembersHref: "#members-1058812",
      teamPaidCount: 11,
      teamTotalCount: 24,
      teamOrderAmountUsdt: "6215.50",
      lastLoginAt: "12-16 10:07",
      sessionAction: act("U01058812"),
      teamAction: teamAct("U01058812"),
    },
    {
      customer: { customerId: "1048273", name: "陈嘉怡", code: "U01048273", avatarTone: 0 },
      newPaid7d: 3,
      newMembers7d: 6,
      newMembersHref: "#members-1048273",
      teamPaidCount: 9,
      teamTotalCount: 31,
      teamOrderAmountUsdt: "5120.00",
      lastLoginAt: "12-16 13:53",
      sessionAction: act("U01048273"),
      teamAction: teamAct("U01048273"),
    },
  ];
}

function makeQuickViewData(partial: boolean, hasTeam: boolean): SupportQuickViewData {
  return {
    customer: { customerId: "1048273", name: "陈嘉怡", code: "U01048273", avatarTone: 0 },
    identity: {
      status: "ready",
      data: { userLevel: "L3", vRank: "V2", lastLoginAt: "2026-12-16 13:53" },
    },
    ownership: {
      status: "ready",
      data: { language: "中文", bindingSource: "邀请继承", maintenanceStatus: "normal" },
    },
    funds: partial
      ? {
          status: "error",
          errorDetail: "资金加载失败，其他行照常",
        }
      : {
          status: "ready",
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
      data: { heldCount: 2, onlineCount: 1 },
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

  // 1. Banner (ST-67: 使用「已达到」与 >= 算法一致)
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
        headline: `${overdueCount} 位客户等回复已达到 15 分钟`,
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

  const network: SupportCustomerNetworkProps = {
    title: "我的客户网络",
    status: isLoading ? "loading" : stateName === "block-failed" ? "error" : "ready",
    currentAsOf: "截至 14:18",
    customersLink: hasM1 ? { label: "去「我的客户」", href: "#my-customers" } : undefined,
    boundTotal: isNewbie ? 0 : 186,
    boundHref: hasM1 ? "#my-customers-all" : undefined,
    sourcesStatus: isPre || isDualSelf ? "unavailable" : isNewbie ? "empty" : "ready",
    sources: isNewbie
      ? []
      : [
          { key: "INHERITED", label: "邀请继承", count: 120, href: hasM1 ? "#src-inherited" : undefined },
          { key: "ADVISOR_CODE", label: "客服邀请码", count: 52, href: hasM1 ? "#src-advisor" : undefined },
          { key: "ASSIGNED", label: "分配", count: 14, href: hasM1 ? "#src-assigned" : undefined },
        ],
    sourcesExplain: "客户用你的邀请码注册算客服邀请码；客户邀请来的人自动跟你，算邀请继承",
    stats: [
      { key: "active", label: "近 30 天活跃", count: activeCount, dotTone: "ok", href: hasM1 ? "#stat-active" : undefined },
      { key: "dormant", label: "沉睡", count: isNewbie ? 0 : 41, dotTone: "other", href: hasM1 ? "#stat-dormant" : undefined },
      { key: "withdrawing", label: "提现中", count: isNewbie ? 0 : 3, dotTone: "progress", href: hasM1 ? "#stat-wd" : undefined },
    ],
    activityVerifying: stateName === "activity-verifying" ? { verifiedActive: 58, verifyingCount: 6 } : null,
    devices: isDualSelf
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
          total: isNewbie ? 0 : 212,
          online: isNewbie ? 0 : 180,
          offline: isNewbie ? 0 : 27,
          connectionUnknown: isNewbie ? 0 : 5,
          unknownHoldingCount: isNewbie ? 0 : 2,
          href: hasM1 ? "#devices" : undefined,
        },
    bindings: {
      status: isPre || isDualSelf ? "unavailable" : isNewbie ? "empty" : "ready",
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
    { key: "growth7d", label: "近 7 天团队增长最快", count: isNewbie ? 0 : 7, unavailable: isPre },
  ];

  const visibleTabs = hasTeamRead ? allTabs : allTabs.filter((t) => t.key === "pendingPayment");
  const initialOppTab: SupportOpportunityTabKey = !hasTeamRead
    ? "pendingPayment"
    : stateName === "fission-empty"
      ? "paidNoInvites"
      : "teamPaid";

  const teamRows = isNewbie ? [] : makeTeamRows(sessionLabel, hasTeamRead);
  const pendingRows = isNewbie ? [] : makePendingOrderRows(sessionLabel);
  const growthRows = isNewbie ? [] : makeGrowthRows(sessionLabel, hasTeamRead);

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
      initialOpen: stateName === "quickview" || stateName === "quickview-partial",
      data: makeQuickViewData(stateName === "quickview-partial", hasTeamRead),
      sessionActionLabel: hasM3Write ? "发消息" : hasM3Read ? "查看会话" : undefined,
      showProfileAction: true,
      showTeamAction: hasTeamRead,
    },
    quickViewOutNotice: stateName === "quickview-out" ? "客户不在你的范围，已关闭客户速览" : null,
    cardSlotTitles: hasM3Read ? ["维护进展", "最近会话", "我的名片"] : ["维护进展", "我的名片"],
    exclusive: {
      rank: null,
      performance: null,
      recovery: null,
      todo: null,
      cards: {
        maintenance: null,
        recentSessions: null,
        profileCard: null,
      },
    },
  };
}

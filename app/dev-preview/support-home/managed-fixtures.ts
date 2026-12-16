import type {
  SupportBannerSegment,
  SupportBindingsDay,
  SupportConclusionBannerProps,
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

/**
 * 客服主管版显式状态名集合（15 个原型状态 + sup-provisional = 16 态）。
 * 预览页按显式集合分派；独有块样本在 exclusive 中留空位给 ui-sup 填充。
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
] as const;

export type ManagedStateName = (typeof MANAGED_STATE_NAMES)[number];
export const MANAGED_STATE_SET: ReadonlySet<string> = new Set(MANAGED_STATE_NAMES);

/** 留给 ui-sup 补齐独有块数据的空位结构。 */
export interface ManagedExclusiveFixtureSlots {
  /** 严重超时展开名单（ui-sup 填充） */
  severeList: unknown | null;
  /** 组业绩（组合计、各组合计、组员名次；含 sup-provisional / sup-total-hidden 态，ui-sup 填充） */
  groupPerformance: unknown | null;
  /** 接待现场「现在」三格账本与兼任提醒（ui-sup 填充） */
  nowLedger: unknown | null;
  /** 组员接待轻名单（ui-sup 填充） */
  seatWall: unknown | null;
  /** 兼任主管的「我的名片」横卡（ui-sup 填充） */
  dualMeCard: unknown | null;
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
  unassignedLane: SupportWaitLaneProps;
  unassignedThresholdNote?: string;
  groupReplyLane: SupportWaitLaneProps;
  quickView: {
    initialOpen: boolean;
    data: SupportQuickViewData;
    sessionActionLabel?: string;
    showProfileAction: boolean;
    showTeamAction: boolean;
  };
  cardSlotTitles: readonly string[];
  /** 留给 ui-sup 填充独有块样本的空位 */
  exclusive: ManagedExclusiveFixtureSlots;
}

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

function makeSupCustomerRows(single: boolean, sessionLabel?: string): SupportCustomerPreviewRow[] {
  const act = (code: string) => (sessionLabel ? { label: sessionLabel, href: `#session-${code}` } : undefined);
  const rows: SupportCustomerPreviewRow[] = [
    {
      customer: { customerId: "1072215", name: "Phan Thi Ngoc", code: "U01072215", avatarTone: 1 },
      advisor: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
      lastLoginAt: "12-16 14:17",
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
      lastLoginAt: "12-16 14:12",
      teamDirect: 7,
      teamIndirect: 12,
      teamPaidCount: 6,
      teamTotalCount: 19,
      teamOrderAmountUsdt: "3410.00",
      deviceHeldCount: 3,
      deviceOnlineCount: 3,
      maintenanceStatus: "waiting",
      activityState: "active",
      todoReasons: null,
      sessionAction: act("U01069403"),
    },
    {
      customer: { customerId: "1066930", name: "Le Minh Khang", code: "U01066930", avatarTone: 2 },
      advisor: single
        ? { name: "陈俊杰", account: "chen.jj" }
        : { name: "Pham Quoc Bao", alias: "BaoBao88", account: "pham.qb" },
      lastLoginAt: "12-16 14:05",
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
      lastLoginAt: "12-16 13:48",
      teamDirect: 3,
      teamIndirect: 2,
      teamPaidCount: 2,
      teamTotalCount: 5,
      teamOrderAmountUsdt: "980.00",
      deviceHeldCount: 2,
      deviceOnlineCount: 1,
      maintenanceStatus: "normal",
      activityState: "active",
      todoReasons: ["reply"],
      sessionAction: act("U01061187"),
    },
    {
      customer: { customerId: "1070052", name: "Vo Thanh Tung", code: "U01070052", avatarTone: 0 },
      advisor: { name: "Hoang Minh Tu", alias: "Tiger", account: "hoang.mt" },
      lastLoginAt: "12-16 13:30",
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
      lastLoginAt: "12-16 12:02",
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
      lastLoginAt: "12-16 10:44",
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
      lastLoginAt: "12-16 09:15",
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
      lastLoginAt: "12-15 20:36",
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
      lastLoginAt: "12-02 18:10",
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
      sessionAction: act("U01046692"),
    },
  ];
  return rows;
}

function makeSupTeamRows(single: boolean, sessionLabel?: string): SupportOpportunityTeamRow[] {
  const act = (code: string) => (sessionLabel ? { label: sessionLabel, href: `#session-${code}` } : undefined);
  const teamAct = (code: string) => ({ label: "团队", href: `#team-${code}`, variant: "ghost" as const });
  return [
    {
      customer: { customerId: "1071880", name: "Dinh Cong Vinh", code: "U01071880", avatarTone: 1 },
      advisor: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
      teamDirect: 12,
      teamIndirect: 22,
      teamPaidCount: 14,
      teamTotalCount: 34,
      teamOrderAmountUsdt: "8640.00",
      selfPaid: true,
      lastLoginAt: "12-16 13:52",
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
      lastLoginAt: "12-16 11:30",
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
      lastLoginAt: "12-16 10:07",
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
      lastLoginAt: "12-15 21:40",
      sessionAction: act("U01060291"),
      teamAction: teamAct("U01060291"),
    },
    {
      customer: { customerId: "1049377", name: "高雨萱", code: "U01049377", avatarTone: 0 },
      advisor: single
        ? { name: "赵一鸣", account: "zhao.ym" }
        : { name: "吴佳琪", alias: "Kiki07", account: "wu.jq" },
      teamDirect: 6,
      teamIndirect: 4,
      teamPaidCount: 6,
      teamTotalCount: 10,
      teamOrderAmountUsdt: "3120.00",
      selfPaid: false,
      lastLoginAt: "12-14 18:22",
      sessionAction: act("U01049377"),
      teamAction: teamAct("U01049377"),
    },
  ];
}

function makeSupPendingOrders(sessionLabel?: string): SupportOpportunityPendingOrderRow[] {
  const act = (code: string) => (sessionLabel ? { label: sessionLabel, href: `#session-${code}` } : undefined);
  return [
    {
      customer: { customerId: "1072215", name: "Phan Thi Ngoc", code: "U01072215", avatarTone: 1 },
      advisor: { name: "黎氏秋", alias: "阿秋", account: "le.thu" },
      productName: "X1 Pro 算力机",
      amountUsdt: "1200.00",
      orderedAgo: "1 小时前",
      otherOrderCount: 1,
      sessionAction: act("U01072215"),
    },
    {
      customer: { customerId: "1066930", name: "Le Minh Khang", code: "U01066930", avatarTone: 2 },
      advisor: { name: "Pham Quoc Bao", alias: "BaoBao88", account: "pham.qb" },
      productName: "X1 Mini 算力机",
      amountUsdt: "600.00",
      orderedAgo: "4 小时前",
      otherOrderCount: 0,
      sessionAction: act("U01066930"),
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
      newPaid7d: 6,
      newMembers7d: 11,
      newMembersHref: "#members-1071880",
      teamPaidCount: 14,
      teamTotalCount: 34,
      teamOrderAmountUsdt: "8640.00",
      lastLoginAt: "12-16 13:52",
      sessionAction: act("U01071880"),
      teamAction: teamAct("U01071880"),
    },
    {
      customer: { customerId: "1055618", name: "Bui Thanh Son", code: "U01055618", avatarTone: 3 },
      advisor: { name: "许嘉宁", account: "xu.jn" },
      newPaid7d: 4,
      newMembers7d: 8,
      newMembersHref: "#members-1055618",
      teamPaidCount: 13,
      teamTotalCount: 29,
      teamOrderAmountUsdt: "7905.00",
      lastLoginAt: "12-16 11:30",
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
        pendingPayment: {
          skuName: "X1 Mini 算力机",
          amountUsdt: "600.00",
          orderedAgo: "2 小时前下单",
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

export function buildManagedFixture(stateName: ManagedStateName): ManagedPreviewFixture {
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

  const hasM1 = !isNoM1;
  const hasM3Read = true;
  const hasM3Write = true;
  const hasTeamRead = true;
  const hasAssign = !isNoM1;

  // 1. Multi-segment supervisor conclusion banner (ST-67: 「已达到」与 >= 一致)
  let banner: SupportConclusionBannerProps | null = null;
  if (!isLoading && !isNoGroup) {
    if (isBlockFailed) {
      banner = {
        tone: "warn",
        headline: "会话加载失败，现在不能确定有没有客户在等",
        action: { label: "重试", variant: "secondary" },
      };
    } else if (!isCalm && !isZero) {
      const segments: SupportBannerSegment[] = [];
      if (!isSingle && !isThresholdUnknown) {
        segments.push({
          id: "unassigned",
          text: "无人接待已达到 5 分钟提醒",
          action: {
            label: hasAssign ? "去分配" : "查看",
            href: "#unassigned",
            variant: "danger",
          },
        });
      }
      segments.push({
        id: "group-severe",
        text: "组内有客户等回复已达到 15 分钟",
        action: {
          label: isSevereOpen ? "收起" : "查看",
          onClick: () => {},
          variant: "secondary",
          expanded: isSevereOpen,
        },
      });
      if (isDual) {
        segments.push({
          id: "self-severe",
          text: "你本人也有客户严重超时",
          action: { label: "去回复", href: "#self-view", variant: "secondary" },
        });
      }
      banner = {
        tone: "danger",
        segments,
        sub: "负责组会话按客户去重 · 人数见下方「现在」",
        subTitle: "按负责组的全部会话算，一位客户只算一次；人数看下面的「现在」",
      };
    }
  }

  // 2. Group Customer Network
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

  // 3. Supervisor Customer List Preview (omitted when lacking M1 read per PRD §2.2)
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
        rows: makeSupCustomerRows(isSingle, "联系"),
        viewAll: { label: "查看全部", href: "#managed-customers" },
      }
    : null;

  // 4. Supervisor Opportunities
  const supTabs: SupportOpportunityTabItem[] = [
    { key: "teamPaid", label: "带团队最好", count: isSingle ? 52 : 96, unavailable: isPre },
    { key: "teamUnpaid", label: "团队待转化", count: isSingle ? 77 : 141, unavailable: isPre },
    { key: "paidNoInvites", label: "付费未邀请", count: isSingle ? 25 : 47, unavailable: isPre },
    { key: "pendingPayment", label: "待付款订单", count: isSingle ? 12 : 23, unavailable: isPre },
    { key: "growth7d", label: "近 7 天团队增长最快", count: isSingle ? 21 : 38, unavailable: isPre },
  ];

  const teamRows = makeSupTeamRows(isSingle, "联系");
  const pendingRows = makeSupPendingOrders("联系");
  const growthRows = makeSupGrowthRows("联系");

  const opportunities: SupportOpportunitiesProps = {
    status: isLoading ? "loading" : "ready",
    tabStatus: isPre ? "unavailable" : "ready",
    asOf: "截至 14:10",
    tabs: supTabs,
    activeTab: "teamPaid",
    showAdvisorColumn: true,
    teamRows,
    pendingOrderTotal: isSingle ? 12 : 23,
    pendingOrderRows: pendingRows,
    growthRows,
    scopeNote: "范围是负责组的已绑定客户",
    viewAll: hasM1 && !isPre ? { label: "查看全部", href: "#managed-opp-all" } : undefined,
  };

  // 5. Shared WaitLanes for supervisor "现在" (unassigned + group reply)
  const unassignedWaits = isCalm || isZero ? [] : [12, 8, 6];
  const unassignedLane: SupportWaitLaneProps = isLoading
    ? { status: "loading", waits: [] }
    : isBlockFailed
      ? { status: "error", waits: [], errorTitle: "会话加载失败", errorDetail: "无人接待暂时不能确定" }
      : isSingle
        ? { status: "unavailable", waits: [], unavailableText: "选单组时暂未开放" }
        : {
            status: unassignedWaits.length === 0 ? "empty" : "ready",
            waits: unassignedWaits,
            marks: isThresholdUnknown ? [] : [{ minutes: 5, label: "提醒", tone: "danger" }],
            zoneTones: ["neutral", "danger"],
            plain: isThresholdUnknown,
            ariaLabel: "无人接待客户等了多久",
            emptyText: "没有无人接待的客户",
          };

  const groupWaits = isZero
    ? []
    : isCalm
      ? [4, 3, 1]
      : isSingle
        ? [31, 22, 19, 11, 9, 8, 6, 4, 3, 2]
        : [31, 22, 19, 17, 11, 9, 8, 6, 6, 4, 3, 3, 2, 1];

  const groupReplyLane: SupportWaitLaneProps = isLoading
    ? { status: "loading", waits: [] }
    : isBlockFailed
      ? { status: "error", waits: [], errorTitle: "会话加载失败", errorDetail: "组内待回复暂时不能确定" }
      : {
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
    banner,
    network,
    bindingsDays7d: days7d,
    bindingsDays30d: days30d,
    customers,
    opportunities,
    opportunitiesByTab: {
      teamPaid: teamRows,
      teamUnpaid: teamRows,
      paidNoInvites: teamRows.slice(0, 3),
      pendingPayment: { total: isSingle ? 12 : 23, rows: pendingRows },
      growth7d: growthRows,
    },
    unassignedLane,
    unassignedThresholdNote: isThresholdUnknown ? "提醒时长加载失败" : undefined,
    groupReplyLane,
    quickView: {
      initialOpen: stateName === "sup-quickview",
      data: makeSupQuickViewData(),
      sessionActionLabel: "发消息",
      showProfileAction: true,
      showTeamAction: true,
    },
    cardSlotTitles: isDual ? ["我的名片"] : [],
    exclusive: {
      severeList: null,
      groupPerformance: null,
      nowLedger: null,
      seatWall: null,
      dualMeCard: null,
    },
  };
}

import { businessListTime, businessStamp, parseBusinessDateTimeInput } from "./business-time";
import type { TeamMembersPage } from "./team-members-client";
import { type TeamContext, type TeamCounts, type TeamGroup, type TeamGrowthGroup,
  type TeamNewMembers, type TeamPayment, type TeamRelation, type TeamStats, type TeamWindow } from "./team-statistics";

const RELATION_REASON = "邀请关系数据有异常，团队数暂不显示；请联系值班人员核对。";

const GROUP_REASONS = {
  CYCLE: RELATION_REASON,
  UNKNOWN_ENVIRONMENT: RELATION_REASON,
  ENVIRONMENT_CONFLICT: RELATION_REASON,
  MEMBER_PAYMENT_UNKNOWN: "团队里有成员的付款暂时无法确认，付费人数和订单额暂不显示；人数照常。",
  REFUND_AMOUNT_UNKNOWN: "团队里有成员的订单退款金额暂时无法确认，订单额暂不显示；人数和付费人数照常。",
};

const PAID_REFUND_UNKNOWN = "已确认付费，另有订单退款金额暂时无法确认，单数和订单额暂不显示。";

const PAYMENT_REASONS = {
  REFUND_AMOUNT_UNKNOWN: "这位成员有订单退款金额暂时无法确认，本人付费情况暂不显示。",
  ORDER_READ_INCOMPLETE: "这位成员的订单这次没读全，本人付费情况暂不显示。",
  FIRST_PAYMENT_UNKNOWN: "这位成员的付款记录暂时无法确认，首次付款时间暂不显示。",
  NO_VALID_PAID_ORDER: "这位成员当前没有有效付款订单，没有首次付款时间。",
};

function metric<T extends number | string>(value: T | null | undefined, reason?: string) {
  return { value: value ?? null, reason: value == null ? reason : undefined };
}

/** 组内的缺值独立解释。范围外的行只给 count，其余三项不附付款原因。 */
export function teamGroupView(group?: TeamGroup) {
  const reason = group?.reason && GROUP_REASONS[group.reason];
  return {
    count: metric(group?.count, reason),
    paidCount: metric(group?.paidCount, reason),
    orderCount: metric(group?.orderCount, reason),
    amountUsdt: metric(group?.amountUsdt, reason),
  };
}

function entry(group: TeamGroup | undefined, relation: TeamRelation, allowed: boolean) {
  const count = teamGroupView(group).count;
  return { ...count, relation: allowed && count.value !== null && count.value > 0 ? relation : null };
}

/** 只有列表的三个人数入口产生 relation。成员行、其他人数和全部金额只给值。 */
export function teamCellView(row: {
  robot?: boolean; teamStatus?: string; teamStats?: TeamStats | TeamCounts | null; navigable?: boolean;
}, canReadList: boolean) {
  const stats = row.robot ? null : row.teamStats;
  const state = row.robot ? "absent" : row.teamStatus === "PENDING" ? "pending"
    : row.teamStatus === "UNAVAILABLE" ? "unavailable" : !stats ? "absent"
    : row.navigable === false ? "restricted" : "ready";
  const allowed = state === "ready" && canReadList && row.navigable === undefined;
  return {
    state,
    direct: entry(stats?.direct, "DIRECT", allowed),
    indirect: entry(stats?.indirect, "INDIRECT", allowed),
    total: entry(stats?.total, "ALL", allowed),
    paidCount: teamGroupView(stats?.total).paidCount,
  } as const;
}

export const TEAM_GROWTH_REASONS = {
  REGISTRATION_TIME_UNKNOWN: "注册时间未知",
  FIRST_PAYMENT_UNKNOWN: "首次付款时间未知",
  PAYMENT_TIME_UNKNOWN: "付款时间未知",
  ORDER_READ_INCOMPLETE: "订单没读全",
  ONLY_PENDING_ORDERS: "只有待确认单",
  EARLIER_ORDER_POSSIBLE: "可能有更早的单",
  REFUND_AMOUNT_UNKNOWN: "订单退款金额暂时无法确认",
} satisfies Record<NonNullable<TeamGrowthGroup[keyof TeamGrowthGroup]["reason"]>, string>;

export function teamNewMembersView(count: TeamNewMembers) {
  return metric(count.value, count.reason && TEAM_GROWTH_REASONS[count.reason]);
}

function growthView(group: TeamGrowthGroup) {
  const { count, paidCount, amountUsdt } = group;
  return {
    count: teamNewMembersView(count),
    paidCount: metric(paidCount.value, paidCount.reason && TEAM_GROWTH_REASONS[paidCount.reason]),
    amountUsdt: metric(amountUsdt.value, amountUsdt.reason && TEAM_GROWTH_REASONS[amountUsdt.reason]),
    noGrowth: count.value === 0 && paidCount.value === 0 && amountUsdt.value !== null && !/[1-9]/.test(amountUsdt.value.split(/[Ee]/)[0]),
  };
}

/** 只投影已经校验的同版统计。受限行既不返回付款字段，也不从付款推断「无新增」。 */
export function teamGrowthView(row: { robot?: boolean; teamStatus?: string; teamStats?: TeamStats | TeamCounts | null }, window: TeamWindow) {
  const stats = row.teamStats;
  if (row.robot) return { state: "absent" } as const;
  if (row.teamStatus === "PENDING") return { state: "pending", text: "待统计" } as const;
  if (!stats) return { state: "absent" } as const;
  if ("payment" in stats) {
    if (stats.reason) return { state: "unavailable", reason: GROUP_REASONS[stats.reason] } as const;
    return teamGrowthSummaryView(stats.growth, window);
  }
  if (!stats.growth) return missingGrowth(stats.growth);
  const { total, direct } = stats.growth[window];
  return { state: "restricted", total: { count: teamNewMembersView(total.count) }, direct: { count: teamNewMembersView(direct.count) } } as const;
}

function missingGrowth(growth: null | undefined) {
  return growth === null ? { state: "failed" } as const : { state: "unsupported", text: "暂未开放" } as const;
}

export function teamGrowthSummaryView(growth: TeamStats["growth"], window: TeamWindow) {
  if (!growth) return missingGrowth(growth);
  const { total, direct } = growth[window];
  return { state: "ready", total: growthView(total), direct: growthView(direct) } as const;
}

/** firstPaidAt 是已换算的业务墙钟。与单数、金额是否有确数分开处理。 */
export function teamPaymentView(payment?: TeamPayment) {
  if (!payment) return null;
  const reason = payment.status === "PAID" && payment.reason === "REFUND_AMOUNT_UNKNOWN"
    ? PAID_REFUND_UNKNOWN
    : payment.reason && PAYMENT_REASONS[payment.reason];
  const first = payment.firstPaidAt;
  return {
    status: payment.status,
    label: { PAID: "已付费", UNPAID: "未付费", UNKNOWN: "未知" }[payment.status],
    reason: payment.status === "UNKNOWN" ? reason : null,
    amountUsdt: metric(payment.amountUsdt, reason ?? undefined),
    orderCount: metric(payment.orderCount, reason ?? undefined),
    firstPaidAt: {
      value: first, time: first ? businessListTime(parseBusinessDateTimeInput(first.replace(" ", "T"))) : null,
      label: first ? null : payment.firstPaidReason === "NO_VALID_PAID_ORDER" ? "无" : "未知",
      reason: payment.firstPaidReason && PAYMENT_REASONS[payment.firstPaidReason],
    },
  };
}

export function teamStatsView(stats?: TeamStats | TeamCounts | null) {
  const full = stats && "payment" in stats ? stats : null;
  return {
    direct: teamGroupView(stats?.direct), indirect: teamGroupView(stats?.indirect), total: teamGroupView(stats?.total),
    firstSeven: teamGroupView(full?.firstSeven), beyondSeven: teamGroupView(full?.beyondSeven),
    maxDepth: metric(full?.maxDepth, full?.reason && GROUP_REASONS[full.reason]),
    payment: teamPaymentView(full?.payment),
  };
}

/** now 由页面时钟传入。只改提示，不改变同版统计和查询资格。 */
export function teamFreshUntil(asOf: string) {
  return parseBusinessDateTimeInput(asOf.replace(" ", "T")) + 120_000;
}

export function teamFreshness(team: TeamContext, now: number) {
  if (team.mode === "NO_STATS") return { state: "unavailable", text: "团队统计暂不可用" } as const;
  if (team.mode !== "PUBLISHED") return null;
  const stamp = team.teamAsOf.slice(0, 16);
  const time = businessStamp(now).slice(0, 10) === stamp.slice(0, 10) ? stamp.slice(11) : stamp;
  if (team.teamStatus === "DELAYED" || now > teamFreshUntil(team.teamAsOf)) return { state: "delayed", text: `统计延迟，截至 ${time}` } as const;
  if (team.teamStatus === "FAILED" || team.teamLastUpdateFailed) return { state: "failed", text: `更新失败，显示的是 ${time} 的统计` } as const;
  return { state: "ready", text: `统计截至 ${time}` } as const;
}

export function teamMembersView(page: TeamMembersPage) {
  const reason = page.teamStats?.reason;
  const partial = page.status === "PARTIAL";
  const unavailable = page.status === "UNAVAILABLE";
  return {
    partial, unavailable,
    reason: reason ? GROUP_REASONS[reason] : page.team.teamStatus === "PENDING" ? "待统计" : unavailable ? "团队统计暂不可用" : undefined,
    exactTotal: page.status === "AVAILABLE" ? page.total : null,
    readTotal: partial ? page.total : null,
    empty: page.status === "AVAILABLE" && page.total === 0,
    pageCount: page.total === null ? null : Math.ceil(page.total / page.pageSize),
    canNext: page.total !== null && page.pageNum * page.pageSize < page.total,
    readAt: businessListTime(page.readAt),
  };
}

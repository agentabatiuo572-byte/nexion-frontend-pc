import { businessListTime, businessStamp, parseBusinessDateTimeInput } from "./business-time";
import type { TeamMembersPage } from "./team-members-client";
import type { TeamContext, TeamCounts, TeamGroup, TeamPayment, TeamRelation, TeamStats } from "./team-statistics";

const REASONS = {
  CYCLE: "邀请关系成环",
  UNKNOWN_ENVIRONMENT: "无法确认用户所在环境",
  ENVIRONMENT_CONFLICT: "邀请关系跨环境",
  MEMBER_PAYMENT_UNKNOWN: "有成员的付费情况未知",
  REFUND_AMOUNT_UNKNOWN: "有订单退款金额无法确认",
  ORDER_READ_INCOMPLETE: "订单未读全",
  FIRST_PAYMENT_UNKNOWN: "无法确认首次付款时间",
  NO_VALID_PAID_ORDER: "当前没有有效付款订单",
};

function metric<T extends number | string>(value: T | null | undefined, reason?: string) {
  return { value: value ?? null, reason: value == null ? reason : undefined };
}

/** 组内的缺值独立解释。范围外的行只给 count，其余三项不附付款原因。 */
export function teamGroupView(group?: TeamGroup) {
  const reason = group?.reason && REASONS[group.reason];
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

/** firstPaidAt 是已换算的业务墙钟。与单数、金额是否有确数分开处理。 */
export function teamPaymentView(payment?: TeamPayment) {
  if (!payment) return null;
  const reason = payment.reason && REASONS[payment.reason];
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
      reason: payment.firstPaidReason && REASONS[payment.firstPaidReason],
    },
  };
}

export function teamStatsView(stats?: TeamStats | TeamCounts | null) {
  const full = stats && "payment" in stats ? stats : null;
  return {
    direct: teamGroupView(stats?.direct), indirect: teamGroupView(stats?.indirect), total: teamGroupView(stats?.total),
    firstSeven: teamGroupView(full?.firstSeven), beyondSeven: teamGroupView(full?.beyondSeven),
    maxDepth: metric(full?.maxDepth, full?.reason && REASONS[full.reason]),
    payment: teamPaymentView(full?.payment),
  };
}

/** now 由页面时钟传入。只改提示，不改变同版统计和查询资格。 */
export function teamFreshness(team: TeamContext, now: number) {
  if (team.mode === "NO_STATS") return { state: "unavailable", text: "团队统计暂不可用" } as const;
  if (team.mode !== "PUBLISHED") return null;
  const at = parseBusinessDateTimeInput(team.teamAsOf.replace(" ", "T"));
  const stamp = team.teamAsOf.slice(0, 16);
  const time = businessStamp(now).slice(0, 10) === stamp.slice(0, 10) ? stamp.slice(11) : stamp;
  if (team.teamStatus === "DELAYED" || now - at > 120_000) return { state: "delayed", text: `统计延迟，截至 ${time}` } as const;
  if (team.teamStatus === "FAILED" || team.teamLastUpdateFailed) return { state: "failed", text: `更新失败，显示的是 ${time} 的统计` } as const;
  return { state: "ready", text: `统计截至 ${time}` } as const;
}

export function teamMembersView(page: TeamMembersPage) {
  const reason = page.teamStats?.reason;
  const partial = page.status === "PARTIAL";
  const unavailable = page.status === "UNAVAILABLE";
  return {
    partial, unavailable,
    reason: reason ? REASONS[reason] : page.team.teamStatus === "PENDING" ? "待统计" : unavailable ? "团队统计暂不可用" : undefined,
    exactTotal: page.status === "AVAILABLE" ? page.total : null,
    readTotal: partial ? page.total : null,
    empty: page.status === "AVAILABLE" && page.total === 0,
    pageCount: page.total === null ? null : Math.ceil(page.total / page.pageSize),
    canNext: page.total !== null && page.pageNum * page.pageSize < page.total,
    readAt: businessListTime(page.readAt),
  };
}

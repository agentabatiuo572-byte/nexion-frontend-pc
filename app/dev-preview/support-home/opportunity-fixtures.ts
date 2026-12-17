import type { SupportCustomerIdentity, SupportOpportunityPendingOrderRow, SupportOpportunityTeamRow, SupportQuickViewData } from "@/app/_console/command-center/support";
import { businessListTime } from "@/lib/admin/business-time";
import { stateLabel } from "@/lib/admin/e4-order-display";
import { homeOpportunityStats, homePayableFields, parseHomePayableMarker, parseHomePayableOrders, type HomeCustomerScope } from "@/lib/admin/support-home-client";
import { checkOpportunityRow, type FixedOrder } from "@/lib/admin/support-opportunities";
import { parseTeamRow } from "@/lib/admin/team-statistics";

// 与增长预览一样，从同版统计走正式解析和入选检查，不把一份投影套在三个名单上。
function teamRow(order: FixedOrder, row: SupportOpportunityTeamRow, index: number) {
  const empty = { count: 0, paidCount: 0, orderCount: 0, amountUsdt: "0" };
  const total = { count: row.teamTotalCount!, paidCount: row.teamPaidCount!, orderCount: row.teamPaidCount!, amountUsdt: row.teamOrderAmountUsdt! };
  const direct = total.count ? { count: row.teamDirect!, paidCount: 2, orderCount: 2, amountUsdt: "200" } : empty;
  const indirect = total.count ? { count: row.teamIndirect!, paidCount: total.paidCount - 2, orderCount: total.orderCount - 2,
    amountUsdt: (Number(total.amountUsdt) - 200).toFixed(2) } : empty;
  const payment = row.selfPaid
    ? { status: "PAID", orderCount: 1, amountUsdt: "600", reason: null, firstPaidAt: `2026-12-${15 - index} 10:00:00`, firstPaidReason: null }
    : { status: "UNPAID", orderCount: 0, amountUsdt: "0", reason: null, firstPaidAt: null, firstPaidReason: "NO_VALID_PAID_ORDER" };
  const parsed = parseTeamRow({ teamStatus: "READY", teamStats: { total, direct, indirect, payment,
    maxDepth: total.count ? 2 : undefined, firstSeven: total, beyondSeven: empty, levels: [direct, indirect, ...Array(5).fill(empty)] } });
  checkOpportunityRow(order, parsed);
  const stats = homeOpportunityStats(parsed.teamStats!);
  const teamHref = row.teamAction?.href;
  const memberHref = (count: number | null, query: string) =>
    teamHref && count !== null && count > 0 ? `${teamHref}?${query}` : undefined;
  return {
    ...row,
    ...stats,
    teamDirectHref: row.teamDirectHref ?? memberHref(stats.teamDirect, "relation=DIRECT"),
    teamIndirectHref: row.teamIndirectHref ?? memberHref(stats.teamIndirect, "relation=INDIRECT"),
    teamTotalHref: row.teamTotalHref ?? memberHref(stats.teamTotalCount, "relation=ALL"),
  };
}

export function previewTeamLists(rows: SupportOpportunityTeamRow[], emptyPaid = false) {
  const names = ["陈浩", "Nguyen Van Hai", "李静", "Pham Thi Mai", "黄晨"];
  const paidNoInvites = emptyPaid ? [] : rows.map((row, index) => {
    const customerId = String(1081001 + index), code = `U0${customerId}`;
    return teamRow("PAID_NO_INVITES", { ...row, customer: { customerId, code, name: names[index], avatarTone: index },
      teamDirect: 0, teamIndirect: 0, teamTotalCount: 0, teamPaidCount: 0, teamOrderAmountUsdt: "0", selfPaid: true,
      sessionAction: row.sessionAction && { ...row.sessionAction, href: `#session-${code}` },
      teamAction: row.teamAction && { ...row.teamAction, href: `#team-${code}` } }, index);
  });
  const teamPaid = rows.map((row, i) => teamRow("BEST_TEAM", row, i));
  const teamUnpaid = rows.map((row, i) => teamRow("TEAM_TO_CONVERT", row, i))
    .sort((a, b) => (b.teamTotalCount! - b.teamPaidCount!) - (a.teamTotalCount! - a.teamPaidCount!));
  return { teamPaid, teamUnpaid, paidNoInvites };
}

const evaluatedAt = "2026-12-16T06:10:00Z";
const buyers = {
  PERSONAL: [[1068890, "Pham Thu Ha", 1], [1049920, "周子轩", 4], [1069021, "Bui Duc Long", 3], [1048273, "陈嘉怡", 0]],
  MANAGED: [[1072215, "Phan Thi Ngoc", 1], [1066930, "Le Minh Khang", 2], [1071880, "Dinh Cong Vinh", 1],
    [1055618, "Bui Thanh Son", 3], [1058104, "孙嘉豪", 4]],
} as const;
type Mode = HomeCustomerScope["mode"];
export function previewPayableOrders(mode: Mode, total: number, sessionLabel?: string, agents?: SupportOpportunityTeamRow[]) {
  // 一位客户只有一个专属客服：名单里已有的客户沿用那一行的客服，其余按位置借一个。
  const advisorOf = (customerId: number | string, index: number) =>
    (agents?.find(row => row.customer.customerId === String(customerId)) ?? agents?.[index])?.advisor;
  const records = buyers[mode].slice(0, total).map(([customerId, nickname], index) => {
    const advisor = advisorOf(customerId, index);
    const createdAt = new Date(Date.parse(evaluatedAt) - (index + 1) * 240_000).toISOString();
    return { customerId, customerNo: `U0${customerId}`, nickname, agentAdminId: advisor ? 200 + index : 100,
      agentName: advisor?.name ?? null, productName: index % 2 ? "X1 Mini 算力机" : "X1 Pro 算力机", amountUsdt: index % 2 ? "600.00" : "1200.00",
      orderNo: `P${customerId}`, createdAt, deadlineAt: new Date(Date.parse(createdAt) + 1_800_000).toISOString(), otherCount: [1, 0, 0, 2, 0][index] };
  });
  const page = parseHomePayableOrders({ mode, total, evaluatedAt, queryVersion: "a".repeat(64), pageNum: 1, pageSize: 5, records }, { mode, adminId: 100 });
  return { total: page.total, rows: page.records.map((row, index) => ({
    customer: { customerId: row.customerId, code: row.customerNo, name: row.nickname!, avatarTone: buyers[mode][index][2] },
    advisor: advisorOf(row.customerId, index), ...homePayableFields(row, page.evaluatedAt),
    sessionAction: sessionLabel ? { label: sessionLabel, href: `#session-${row.customerNo}` } : undefined,
  })) };
}

export function previewQuickView(mode: Mode, base: SupportQuickViewData, customer: SupportCustomerIdentity | null,
  orders: readonly SupportOpportunityPendingOrderRow[], supported: boolean): SupportQuickViewData {
  const result = { ...base, customer: customer ?? base.customer };
  if (!supported || !base.orders?.data) return result;
  if (base.payableMarker?.status === "error") return result;
  const customerId = Number(result.customer.customerId);
  const payable = orders.find(row => row.customer.customerId === result.customer.customerId);
  const marker = parseHomePayableMarker({ mode, customerId, evaluatedAt, hasPayableOrder: !!payable }, mode, customerId);
  const recentOrder = payable ? { skuName: payable.productName, amountUsdt: payable.amountUsdt, statusLabel: stateLabel("placed"),
    statusTone: "progress" as const, orderedAt: businessListTime(typeof payable.orderedAgo === "string" ? payable.orderedAgo : payable.orderedAgo.iso) } : base.orders.data.recentOrder;
  return { ...result, payableMarker: { status: "ready", data: marker.hasPayableOrder },
    orders: { ...base.orders, data: { ...base.orders.data, recentOrder, pendingPayment: marker.hasPayableOrder ? {} : undefined } } };
}

import { homeGrowth7d } from "@/lib/admin/support-home-client";
import { parseTeamStats } from "@/lib/admin/team-statistics";

// 同版两个窗口；直接组一名老成员没有付款，近期付费均来自间接组。
export function previewLeader(count: number, paidCount: number, amountUsdt: string, recent: number | null, paid: number) {
  const direct = { count: { value: 0 }, paidCount: { value: 0 }, amountUsdt: { value: "0" } };
  const period = (added: number | null, first: number) => ({ direct, total: {
    count: added === null ? { value: null, reason: "REGISTRATION_TIME_UNKNOWN" } : { value: added },
    paidCount: { value: first }, amountUsdt: { value: String(first * 100) },
  } });
  const empty = { count: 0, paidCount: 0, orderCount: 0, amountUsdt: "0" };
  const first = { ...empty, count: 1 }, total = { count, paidCount, orderCount: paidCount, amountUsdt };
  const indirect = { ...total, count: count - 1 };
  const stats = parseTeamStats({ total, direct: first, indirect, maxDepth: 2, firstSeven: total, beyondSeven: empty,
    levels: [first, indirect, ...Array(5).fill(empty)],
    payment: { status: "UNPAID", orderCount: 0, amountUsdt: "0", firstPaidAt: null, reason: null, firstPaidReason: "NO_VALID_PAID_ORDER" },
    growth: { "7d": period(recent, paid), "30d": period(recent === null ? null : recent + 1, paid + 1) },
  }, "supported");
  if (!stats.growth) throw new Error("INVITATION_RESPONSE_INVALID");
  return { ...homeGrowth7d(stats.growth), teamDirect: first.count, teamIndirect: indirect.count, selfPaid: stats.payment.status === "PAID",
    teamTotalCount: count, teamPaidCount: paidCount, teamOrderAmountUsdt: amountUsdt };
}

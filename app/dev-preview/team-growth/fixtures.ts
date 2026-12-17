import { parseAnalysis, type AnalysisBreakdown, type AnalysisLayer, type TeamAnalysis } from "@/lib/admin/team-analysis-client";
import { capabilityStatus, parseCapabilities } from "@/lib/admin/support-home-capabilities";
import type { TeamMember } from "@/lib/admin/team-members-client";
import { parseTeamCountsOnly, parseTeamRow, type TeamGroup, type TeamGrowth, type TeamGrowthGroup, type TeamPublication, type TeamRow, type TeamStats } from "@/lib/admin/team-statistics";

// 仅供预览：同一份发布，不改 TEST 能力信号。分层只加成员本人，不叠加成员自己的团队。
const capability = capabilityStatus("B316", parseCapabilities({ B316: "supported" }, "c1"));
export const previewTeamPublication = {
  mode: "PUBLISHED", teamVersion: "preview-20261216", teamStatus: "READY",
  teamAsOf: "2026-12-16 14:35:00", teamLastUpdateFailed: false,
} satisfies TeamPublication;

const exact = (count: number, paidCount: number, amountUsdt: string): TeamGrowthGroup => ({
  count: { value: count }, paidCount: { value: paidCount }, amountUsdt: { value: amountUsdt },
});
const empty: TeamGroup = { count: 0, paidCount: 0, orderCount: 0, amountUsdt: "0" };
const payment: TeamStats["payment"] = {
  status: "UNPAID", orderCount: 0, amountUsdt: "0", firstPaidAt: null, reason: null, firstPaidReason: "NO_VALID_PAID_ORDER",
};

// 峰值样本：每两人一位付过一笔 100 USDT，九层。两窗人数和金额均可和累计、逐层对平。
function group(count: number) {
  return { count, paidCount: count / 2, orderCount: count / 2, amountUsdt: String(count * 50) };
}
function breakdown(count: number, week: number, month: number): AnalysisBreakdown {
  return { count, paidCount: count / 2, amountUsdt: String(count * 50), newMembers: { "7d": { value: week }, "30d": { value: month } } };
}
const layers: AnalysisLayer[] = [
  breakdown(12000, 1000, 6000), breakdown(53000, 12000, 40000),
  ...Array.from({ length: 5 }, () => breakdown(20000, 4000, 12000)),
  breakdown(9000, 2000, 6000), breakdown(9000, 2000, 6000),
].map((row, i) => ({ ...row, layer: i + 1 }));
const growth: TeamGrowth = {
  "7d": { total: exact(37000, 25000, "2500000"), direct: exact(1000, 600, "60000") },
  "30d": { total: exact(118000, 60000, "6000000"), direct: exact(6000, 3000, "300000") },
};
const cumulative: TeamStats = {
  payment, total: group(183000), direct: group(12000), indirect: group(171000), maxDepth: 9,
  levels: layers.slice(0, 7).map(row => group(row.count)), firstSeven: group(165000), beyondSeven: group(18000),
};
export function previewAnalysis(input: Extract<TeamAnalysis, { rootStatus: "READY" }>) {
  const { team, ...fields } = input;
  const result = parseAnalysis({ ...team, ...fields }, { scope: "c1", targetId: input.root.userNo, scoped: false });
  if (result.rootStatus !== "READY") throw new Error("INVITATION_RESPONSE_INVALID");
  return result;
}
export const previewGrowthAnalysis = previewAnalysis({
  root: { userNo: "U00002120", sandbox: false }, team: previewTeamPublication, rootStatus: "READY", chain: { state: "NONE" }, layers,
  summary: { growth, maxDepth: 9, total: { count: 183000, paidCount: 91500, amountUsdt: "9150000" },
    firstSeven: breakdown(165000, 33000, 106000), beyondSeven: breakdown(18000, 4000, 12000) },
});

// 以下根都只有一名直接成员。除另注外，这名成员在两个窗口之前注册。
function single(total: TeamGroup, week: TeamGrowthGroup, month = week): TeamRow {
  return parseTeamRow({ teamStatus: "READY", teamStats: {
    payment, total, direct: total, indirect: empty, maxDepth: 1, firstSeven: total, beyondSeven: empty,
    levels: [total, ...Array<TeamGroup>(6).fill(empty)],
    growth: { "7d": { total: week, direct: week }, "30d": { total: month, direct: month } },
  } }, capability);
}
const paid = { count: 1, paidCount: 1, orderCount: 1, amountUsdt: "100" };
const pendingRefund = { count: 1, paidCount: 1, reason: "REFUND_AMOUNT_UNKNOWN" } as const;
const unknownPayment = { count: 1, reason: "MEMBER_PAYMENT_UNKNOWN" } as const;
const pendingAmount = { value: null, reason: "REFUND_AMOUNT_UNKNOWN" } as const;
const incomplete = { value: null, reason: "ORDER_READ_INCOMPLETE" } as const;

export const previewGrowthRows = {
  peak: parseTeamRow({ teamStatus: "READY", teamStats: { ...cumulative, growth } }, capability),
  zero: single(paid, exact(0, 0, "0")),
  oldFirstPayment: single(paid, exact(0, 1, "100")),
  repeat: single({ ...paid, orderCount: 2, amountUsdt: "200" }, exact(0, 0, "100"), exact(0, 1, "200")),
  partialRefund: single({ ...paid, amountUsdt: "80" }, exact(0, 1, "80")),
  unknownRegistration: single(paid, { ...exact(0, 1, "100"), count: { value: null, reason: "REGISTRATION_TIME_UNKNOWN" } }),
  incompleteOrders: single(unknownPayment, { count: { value: 0 }, paidCount: incomplete, amountUsdt: incomplete }),
  onlyPending: single(unknownPayment, { count: { value: 0 }, paidCount: { value: null, reason: "ONLY_PENDING_ORDERS" }, amountUsdt: pendingAmount }),
  unknownTime: single(paid, { count: { value: 0 }, paidCount: { value: null, reason: "FIRST_PAYMENT_UNKNOWN" },
    amountUsdt: { value: null, reason: "PAYMENT_TIME_UNKNOWN" } }),
  // D−3 已付款，D−10 另有待确认单。7 天内订单额已知，首次付款是否落在 7 天内未知。
  earlierPossible: single(pendingRefund, { ...exact(0, 0, "100"), paidCount: { value: null, reason: "EARLIER_ORDER_POSSIBLE" } },
    { ...exact(0, 1, "100"), amountUsdt: pendingAmount }),
  laterPending: single(pendingRefund, { ...exact(0, 0, "0"), amountUsdt: pendingAmount }),
  pending: parseTeamRow({ teamStatus: "PENDING", teamStats: null }, capability),
  unsupported: parseTeamRow({ teamStatus: "READY", teamStats: cumulative }, "unsupported"),
  failed: parseTeamRow({ teamStatus: "READY", teamStats: cumulative }, capability),
} satisfies Record<string, TeamRow>;

// 发布日 12 月 16 日（业务日）。D−6、D−29 的零点计入，前一秒不计入。
const directDates = ["2026-12-10 00:00:00", "2026-12-09 23:59:59"];
const allDates = [...directDates, "2026-11-17 00:00:00", "2026-11-16 23:59:59"];
function countsSince(start: string) {
  const count = (dates: string[]) => ({ count: { value: dates.filter(date => date >= start).length } });
  return { direct: count(directDates), total: count(allDates) };
}
export const previewRestrictedMember = {
  userNo: "U00002121", nickname: "小林", status: "ACTIVE", level: "L1 · V1", registeredAt: "2026-12-15T12:00:00", layer: 1,
  navigable: false, fundsOutOfScope: true, teamStats: parseTeamCountsOnly({
    direct: { count: 2 }, indirect: { count: 2 }, total: { count: 4 },
    growth: { "7d": countsSince("2026-12-10 00:00:00"), "30d": countsSince("2026-11-17 00:00:00") },
  }, capability),
} satisfies TeamMember;

export const previewGrowthFailure = { state: "failed", error: "收到的数据不完整，已停止显示。请重试。" } as const;

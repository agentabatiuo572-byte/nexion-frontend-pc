import type { SupportOpportunity } from "../nav/support-home";
import { supportContractMalformed } from "./m-support-read-contract.ts";
import { performanceInstant } from "./support-performance-contract";
import type { TeamRow } from "./team-statistics";

// 表内保留固定查询，网址沿用首页页签名。PAYABLE_ONLY 仅是表内标识，线上只发 payableOnly=true。
export const fixedOrders = {
  BEST_TEAM: { key: "teamPaid", label: "带团队最好", feature: "B311" },
  TEAM_TO_CONVERT: { key: "teamUnpaid", label: "团队待转化", feature: "B311" },
  PAID_NO_INVITES: { key: "paidNoInvites", label: "付费未邀请", feature: "B311" },
  PAYABLE_ONLY: { key: "pendingPayment", label: "待付款订单", feature: "B312" },
  FASTEST_GROWTH: { key: "growth7d", label: "近 7 天团队增长最快", feature: "B316" },
} as const satisfies Record<string, { key: SupportOpportunity; label: string; feature: string }>;
export type FixedOrder = keyof typeof fixedOrders;
export const fixedOrderKeys = Object.keys(fixedOrders) as FixedOrder[];
export function fixedOrderFor(key: string | null) {
  return fixedOrderKeys.find(order => fixedOrders[order].key === key);
}

// 各名单只要求自己的入选依据。其他指标仍按团队协议分别展示确数或未知。
export function checkOpportunityRow(order: FixedOrder, row: TeamRow) {
  if (order === "PAYABLE_ONLY") return;
  const stats = row.teamStats;
  if (!stats || stats.reason) supportContractMalformed("team.opportunity");
  const { total, direct, payment, growth } = stats;
  const recentPaid = growth?.["7d"].total.paidCount.value;
  const eligible = order === "BEST_TEAM" ? total.paidCount !== undefined && total.paidCount > 0
    : order === "PAID_NO_INVITES" ? payment.status === "PAID" && direct.count === 0
    : order === "TEAM_TO_CONVERT" ? total.count !== undefined && total.paidCount !== undefined && total.count > total.paidCount
    : recentPaid != null && recentPaid > 0;
  if (!eligible) supportContractMalformed("team.opportunity");
}

export function payableVersion(value: unknown) {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value)) supportContractMalformed("payable.version");
  return value;
}

export type PayableMetadata = { payableVersion?: string; payableAsOf?: string };
export function customerOrderMetadata(root: Record<string, unknown>, order?: FixedOrder, expectedPayableVersion?: string): PayableMetadata {
  const payable = order === "PAYABLE_ONLY";
  if (root.opportunity !== (payable ? undefined : order)) supportContractMalformed("team.opportunity");
  if (!payable) {
    if ("payableVersion" in root || "payableAsOf" in root) supportContractMalformed("payable.unrequested");
    return {};
  }
  const version = payableVersion(root.payableVersion);
  if (expectedPayableVersion !== undefined && expectedPayableVersion !== version) supportContractMalformed("payable.versionMismatch");
  return { payableVersion: version, payableAsOf: performanceInstant(root.payableAsOf) };
}

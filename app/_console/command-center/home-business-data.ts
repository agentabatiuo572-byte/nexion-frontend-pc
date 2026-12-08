import type { B0BusinessSummary } from "@/lib/admin/b0-client";
import { businessStamp, businessZone } from "@/lib/admin/business-time";
import type { HomeBusinessData, HomeMoneyFlow } from "./home";

const REFUND_UNKNOWN = "这段时间有退款单查不到实际退了多少，所以先不算销售额。";

function moneyValues(block: NonNullable<B0BusinessSummary["blocks"]["sales"]>) {
  return {
    amount: block.amountUsdt,
    previous: block.previousAmountUsdt,
    previousUnavailable: block.previousUnavailableReason === "SALES_REFUND_FACT_UNAVAILABLE" ? REFUND_UNKNOWN : undefined,
  };
}

function flow(block: B0BusinessSummary["blocks"]["deposits"]): HomeMoneyFlow | undefined {
  if (!block) return undefined;
  return { ...moneyValues(block), count: typeof block.breakdown?.count === "number" ? block.breakdown.count : null };
}

export function homeBusinessData(summary: B0BusinessSummary, today: B0BusinessSummary, canReadSalesDetails: boolean): HomeBusinessData {
  const { deposits, withdrawals, netDeposits, sales, registrations, activeUsers } = summary.blocks;
  const zone = businessZone();
  const label = summary.timezone === zone.zoneId ? zone.label : summary.timezone;
  const format = (value: string) => businessStamp(Date.parse(value), summary.timezone);
  const comparison = summary.period !== "all" && summary.comparison
    && Date.parse(summary.comparison.from) < Date.parse(summary.comparison.toExclusive) ? summary.comparison : null;
  const comparisonEndsAtMonthEnd = summary.period === "month" && comparison !== null
    && Date.parse(comparison.toExclusive) === Date.parse(summary.range.from)
    && Date.parse(summary.asOf) - Date.parse(summary.range.from) > Date.parse(comparison.toExclusive) - Date.parse(comparison.from);
  const salesDetails = canReadSalesDetails ? sales?.breakdown : undefined;

  return {
    meta: summary.period === "all"
      ? `${summary.statisticsStart} 起 · 按天汇总到 ${format(summary.asOf)} · ${label}`
      : `${format(summary.range.from)} 起 · 截至 ${format(summary.asOf)} · ${label}`,
    compareWindow: comparison ? `${format(comparison.from)} 到 ${format(comparison.toExclusive)}` : null,
    comparisonEndsAtMonthEnd,
    weekSameAsToday: summary.period === "week" && summary.range.from === today.range.from,
    deposits: flow(deposits),
    withdrawals: flow(withdrawals),
    net: netDeposits && moneyValues(netDeposits),
    sales: sales && {
      ...moneyValues(sales),
      available: sales.available,
      reason: sales.reason === "SALES_REFUND_FACT_UNAVAILABLE" ? REFUND_UNKNOWN : undefined,
      orders: typeof salesDetails?.orderCount === "number" ? salesDetails.orderCount : null,
      average: typeof salesDetails?.averageOrderUsdt === "string" ? salesDetails.averageOrderUsdt : null,
      refunds: typeof salesDetails?.refundsUsdt === "string" ? salesDetails.refundsUsdt : null,
    },
    registrations: registrations && {
      count: registrations.count,
      previous: registrations.previousCount,
      cumulative: registrations.cumulativeCount,
      firstDeposit: registrations.firstDepositCount,
      firstPurchase: registrations.firstPurchaseCount,
      byClient: registrations.byClient,
    },
    active: activeUsers && { available: activeUsers.available, count: activeUsers.count, previous: activeUsers.previousCount },
  };
}

import { supportHomeVersion } from "@/lib/nav/support-home";
import { isSupportScopedReader } from "./session-role";

/**
 * 今日概览各块要的读权限（B0 重构说明 5.7）。没有权限的块不出现，也不发请求。
 * 客服版首页只需工作台查询读权；原概览的客服待跟进仍需工作台可达（X03）。
 */
export const B0_BANK_REVIEW_PATH = "/finance/recon";
export const B0_SUPPORT_TODO_PATH = "/service/overview";

export function b0Blocks(
  authorities: readonly string[],
  _role: string,
  supportOverviewReachable: boolean,
  supportReadModes?: readonly string[],
  supportScopedReader?: boolean,
  view?: string | null,
) {
  const has = (code: string) => authorities.includes(code);
  const supportVersion = supportHomeVersion({ authorities, supportReadModes }, view);
  const supportScoped = isSupportScopedReader(supportScopedReader);
  const d1 = !supportScoped && has("finance_d1_read");
  const d2 = !supportScoped && has("finance_d2_read");
  const salesDetail = has("bi_l3_read");
  return {
    fund: has("overview_b1_read"),
    coverDays: has("finance_d3_read") || has("overview_b2_read"),
    j1: has("emergency_j1_read"),
    withdrawals: d2,
    approvals: has("platform_a2_read"),
    supportHome: supportVersion === "PERSONAL" || supportVersion === "MANAGED" ? supportVersion : null,
    support: supportOverviewReachable && supportVersion === "ALL"
      && (has("service_m1_read") || has("service_m3_read")),
    // 客服的订单进度读权按客服范围看订单（后端 B183），不带出全平台销售额（后端 B184）。
    sales: salesDetail || has("overview_b0_sales_read") || (has("device_e4_read") && !supportScoped),
    salesDetail,
    moneyFlows: d1 || d2,
    deposits: d1,
    netDeposits: d1 && d2,
    newUsers: has("user_c1_read"),
    activeUsers: has("bi_l1_read"),
    netFlow: has("overview_b2_read"),
    devices: has("device_e5_read"),
    exchangeQueue: has("finprod_g2_read"),
    referralRewards: has("growth_h8_read"),
    promotionRewards: has("growth_promotion_read"),
    bankManualReview: d1,
    topup: d1,
    redemption: salesDetail,
    funnel: has("overview_b3_read"),
    kpi: has("bi_l1_read"),
  };
}

export type B0Blocks = ReturnType<typeof b0Blocks>;
export type B0PollingSources = { supportPolling: boolean; j1Polling: boolean };

export function showsB0Flow(blocks: B0Blocks) {
  return blocks.netFlow || blocks.topup || blocks.redemption || blocks.withdrawals;
}

/** 日报读权看后端授予的 B6 菜单码，可早于前端页面上线。 */
export function canReadHomeDailyReport(netDeposits: boolean, menuCodes: readonly string[] | undefined) {
  return netDeposits && menuCodes?.includes("B6") === true;
}

/** 看得到待处理或经营数的账号，打开就有今天的事，登录后落今日概览（Q-20）。 */
export function b0HasDailyWork(blocks: B0Blocks, canReachBankReview = false) {
  return blocks.fund || blocks.j1 || blocks.withdrawals || blocks.approvals || !!blocks.supportHome || blocks.support
    || blocks.sales || blocks.newUsers || blocks.netFlow || blocks.devices
    || blocks.exchangeQueue || blocks.referralRewards || blocks.promotionRewards
    || (blocks.bankManualReview && canReachBankReview);
}

/** 一块都看不到的账号不进这页（PG-22）。 */
export function b0HasAnyBlock(blocks: B0Blocks) {
  return b0HasDailyWork(blocks) || blocks.topup || blocks.funnel || blocks.kpi;
}

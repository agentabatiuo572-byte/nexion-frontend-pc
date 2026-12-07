export const HOME_METRIC_TARGETS = {
  deposits: { path: "/finance/recon", read: "finance_d1_read", label: "查看充值与收款对账" },
  withdrawals: { path: "/finance/withdrawals", read: "finance_d2_read", label: "查看提现审核" },
  net: { path: "/analytics/financial", read: "bi_l3_read", label: "查看财务报表" },
  sales: { path: "/devices/orders", read: "device_e4_read", label: "查看订单进度" },
  registrations: { path: "/overview/funnel", read: "overview_b3_read", label: "查看用户转化概览" },
  active: { path: "/analytics/funnel-cohort", read: "bi_l2_read", label: "查看用户转化与留存" },
  devices: { path: "/devices/ops", read: "device_e5_read", label: "查看设备管理" },
  exchange: { path: "/finance-products/exchange", read: "finprod_g2_read", label: "查看兑换" },
  referral: { path: "/growth/referral-rewards", read: "growth_h8_read", label: "查看新人礼与邀请奖励" },
  promotion: { path: "/growth/events", read: "growth_promotion_read", label: "查看活动奖励" },
} as const;

export function homeMetricHref(key: keyof typeof HOME_METRIC_TARGETS, reach: (href: string, read: string) => boolean) {
  const { path, read } = HOME_METRIC_TARGETS[key];
  return reach(path, read) ? path : undefined;
}

export function homeSystemWithdrawalsHref(withdrawHref: string | undefined) {
  return withdrawHref ? `${withdrawHref}?group=system` : undefined;
}

import type { SupportAnalyticsResponse } from "./support-analytics-client";

export const STATISTICS_DELAY_MINUTES = 2;
export const PERFORMANCE_DELAY_MINUTES = 70;
export const PERFORMANCE_UPDATE_NOTE = "系统按越南时间每个整点自动核算业绩，业绩额和首充无需财务手动确认。";
export const PERFORMANCE_DELAY_NOTE = `业绩数据已超过 ${PERFORMANCE_DELAY_MINUTES} 分钟未更新`;

// 按回包判断截至时间的来源。旧版统计和当前设备使用原有的分钟统计。
export function analyticsDelayMinutes(data: Pick<SupportAnalyticsResponse, "generation" | "basis">) {
  return data.generation === "READY" && data.basis !== "CURRENT_ASSET"
    ? PERFORMANCE_DELAY_MINUTES : STATISTICS_DELAY_MINUTES;
}

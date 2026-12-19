"use client";

import { useEffect, useState } from "react";
import { businessZone } from "@/lib/admin/business-time";
import { PERFORMANCE_DELAY_MINUTES, PERFORMANCE_UPDATE_NOTE, STATISTICS_DELAY_MINUTES } from "@/lib/admin/support-freshness";
import { ListTime, Explain } from "@/app/components/rd";

export function useAnalyticsDelayed(asOf?: string, delayMinutes = STATISTICS_DELAY_MINUTES) {
  const deadline = asOf ? Date.parse(asOf) + delayMinutes * 60_000 : NaN;
  const [delayed, setDelayed] = useState(() => Date.now() > deadline);
  useEffect(() => {
    if (!Number.isFinite(deadline)) return;
    const check = () => setDelayed(Date.now() > deadline);
    check();
    const remaining = deadline + 1 - Date.now();
    const timer = remaining > 0 ? window.setTimeout(check, remaining) : undefined;
    document.addEventListener("visibilitychange", check);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", check); };
  }, [deadline]);
  return !!asOf && delayed;
}

export function analyticsUpdateNote(delayMinutes: number) {
  return (delayMinutes === PERFORMANCE_DELAY_MINUTES ? PERFORMANCE_UPDATE_NOTE : "统计约每分钟更新，另需计算时间。")
    + "点「刷新」只读取最近完成的结果。";
}

/** 到期只更新这一处提示，不重读工作台。 */
export function AnalyticsFreshness({ asOf, delayMinutes, label = "统计数据", explain = true, onRefresh }: { asOf: string; delayMinutes: number; label?: string; explain?: boolean; onRefresh: () => void }) {
  const delayed = useAnalyticsDelayed(asOf, delayMinutes);
  return <span className={`sa-freshness${delayed ? " sa-freshness-delayed" : ""}`} role="status">
    <span>{label}截至 <ListTime value={asOf} />（{businessZone().label}）</span>
    {delayed && <span>统计更新延迟，当前显示的数据已超过 {delayMinutes} 分钟。</span>}
    {delayed && <button type="button" className="rd-link" onClick={onRefresh}>刷新</button>}
    {explain && !delayed && <Explain label={`${label || "统计"}更新说明`} content={analyticsUpdateNote(delayMinutes)} />}
  </span>;
}

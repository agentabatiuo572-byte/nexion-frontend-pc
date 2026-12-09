"use client";

/** 今日概览页头右侧：运营阶段胶囊、加载时刻、刷新（v3 设计稿）。 */
import Link from "next/link";
import type { ReactNode } from "react";
import { Explain } from "@/app/components/rd";
import type { B0PollingSources } from "@/lib/admin/b0-access";
import type { B2WaterLevel } from "@/lib/admin/b2-client";
import { fmtAmount, fmtNum } from "@/lib/format";

export const B0_EXPORT_READ_REQUIRED = "资金数据尚未读取成功，请刷新后再导出";

/** 资金安全一句的问号（待处理头部右侧）。 */
export function HomeFundExplain({ water, fundClock, reserveClock }: {
  water: Pick<B2WaterLevel, "dailyAverageDueUsdt" | "reserveCoverDays" | "coverDaysComputable"> | null;
  fundClock: string | null;
  reserveClock: string | null;
}) {
  // 首屏写「1 年以上」，这里给精确天数（treasury-cover-days）；天数确实大时才解释为什么大。两个时间相同只写一次。
  const due = water && (water.coverDaysComputable ?? water.dailyAverageDueUsdt > 0) ? water : null;
  const dailyDue = due?.coverDaysComputable === true && due.dailyAverageDueUsdt === 0
    ? "小于 0.01 USDT" : due && `${fmtAmount(due.dailyAverageDueUsdt)}\u00A0USDT`;
  const times = fundClock && reserveClock && fundClock !== reserveClock
    ? `覆盖率数据时间 ${fundClock}，到期预测数据时间 ${reserveClock}。`
    : fundClock ?? reserveClock ? `数据时间 ${fundClock ?? reserveClock}。` : "";
  return [
    "取两样里更差的：覆盖率（储备 ÷ 应付款）和可覆盖天数（储备 ÷ 未来 7 天日均到期金额）。",
    due ? `现在日均到期 ${dailyDue}，可覆盖 ${fmtNum(Math.floor(due.reserveCoverDays))}\u00A0天${due.reserveCoverDays >= 365 ? "，天数大是因为近期要付的钱少" : ""}。` : "",
    times,
    "在下面「资金明细」看数。",
  ].join("");
}

export function HomeHeaderMeta({ phase, phaseHref, clock, zone, refresh, polling }: {
  phase?: string | null;
  phaseHref?: string;
  clock: string | null;
  zone: string;
  refresh: ReactNode;
  polling: B0PollingSources;
}) {
  const sources = [polling.supportPolling ? "客服待办" : "", polling.j1Polling ? "紧急开关告警" : ""].filter(Boolean).join("和");
  const readHint = sources ? `打开和点「刷新」时加载；${sources}另外每 30 秒更新。` : "打开和点「刷新」时加载。";
  return (
    <span className="hm-meta">
      {phase && (phaseHref ? <Link className="hm-phase" href={phaseHref} prefetch={false}>{phase}</Link> : <span className="hm-phase">{phase}</span>)}
      {clock && <span>{`${clock} 加载（${zone}）`}<Explain label="数据时间说明" content={readHint} /></span>}
      {refresh}
    </span>
  );
}

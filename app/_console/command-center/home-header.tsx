"use client";

/** 今日概览页头右侧：运营阶段胶囊、加载时刻、刷新（v3 设计稿）。 */
import Link from "next/link";
import type { ReactNode } from "react";
import { Explain } from "@/app/components/rd";

/** 资金安全一句的问号（待处理头部右侧）。 */
export const FUND_EXPLAIN = "取两样里更差的：覆盖率（储备 ÷ 应付款）和可覆盖天数（储备 ÷ 未来 7 天日均到期金额）。展开下面的「资金明细」看数。";

export function HomeHeaderMeta({ phase, phaseHref, clock, zone, refresh }: { phase?: string | null; phaseHref?: string; clock: string | null; zone: string; refresh: ReactNode }) {
  return (
    <span className="hm-meta">
      {phase && (phaseHref ? <Link className="hm-phase" href={phaseHref} prefetch={false}>{phase}</Link> : <span className="hm-phase">{phase}</span>)}
      {clock && <span>{`${clock} 加载（${zone}）`}<Explain label="数据时间说明" content="打开和点「刷新」时加载；客服待办和紧急开关告警另外每 30 秒更新。" /></span>}
      {refresh}
    </span>
  );
}

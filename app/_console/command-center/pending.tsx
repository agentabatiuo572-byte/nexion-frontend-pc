import { Fragment, type ReactNode } from "react";
import { ShieldAlert, type LucideIcon } from "lucide-react";
import type { StateTone } from "@/app/components/rd";

export type PendingRow = {
  key: string;
  title: string;
  sub?: ReactNode;
  /** 标题前的状态图标：只给紧急的一行（风控合成行里有紧急的一类时）。 */
  icon?: LucideIcon;
  owner: "财务" | "风控" | "客服" | "设备" | "内容" | "增长" | "审计" | "其他";
  /** 目标页不可达时不传：照样提醒，不能点（X03）。 */
  href?: string;
  tone?: StateTone;
};

export type PendingFailure = { key: string; name: string; reason?: string; onRetry: () => void };

/** 风控合成一行用的一类：严重度和后端给的标题（已换成运营叫法）。 */
export type RiskSummaryItem = { sev: "p0" | "p1" | "p2" | "p3"; title: string };

const SEV_RANK: Record<RiskSummaryItem["sev"], number> = { p0: 0, p1: 1, p2: 2, p3: 3 };

/**
 * 风控待处理合成一行（用户 2026-11-26 决定）：标题写有几类，第 6 行起只剩标题时也看得出量；
 * 副行按严重度从高到低列前三类（同级保持后端顺序），多出写「等 N 类」；颜色取最严重的一类，紧急标红加警告图标。
 * 副行折行时「·」放在下一行开头（V15）。
 */
export function riskSummaryRow(items: readonly RiskSummaryItem[], href: string | undefined): PendingRow | null {
  if (!items.length) return null;
  const sorted = [...items].sort((a, b) => SEV_RANK[a.sev] - SEV_RANK[b.sev]);
  const shown = sorted.slice(0, 3);
  const rest = sorted.length - shown.length;
  const parts = [...shown.map((item) => item.title), ...(rest > 0 ? [`等 ${rest} 类`] : [])];
  const urgent = sorted[0].sev === "p0";
  return {
    key: "risk",
    title: `风控待处理 ${sorted.length} 类`,
    sub: <span className="cc-risk-parts">{parts.map((part, index) => <Fragment key={part}>{index > 0 && " "}<span className="cc-risk-part">{index > 0 && "· "}{part}</span></Fragment>)}</span>,
    owner: "风控",
    href,
    tone: urgent ? "danger" : undefined,  // 只有紧急（p0）标红；p1 及以下不标色，一类多类一样（画板 v2-b1-now-single，06 VS-22）
    icon: urgent ? ShieldAlert : undefined,
  };
}

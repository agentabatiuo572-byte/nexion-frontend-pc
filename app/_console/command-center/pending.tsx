import { Fragment, type ReactNode } from "react";
import { ShieldAlert, type LucideIcon } from "lucide-react";
import type { StateTone } from "@/app/components/rd";
import { fmtNum } from "@/lib/format";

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

export type PendingFailure = {
  key: string;
  name: string;
  /** 可选自定义标题（如「无人接待超时 —」）；不传时沿用「{name}加载失败」。 */
  title?: string;
  /** 可选负责人胶囊（如「客服」）；不传时不显示。 */
  owner?: PendingRow["owner"];
  /** 读不到/阈值未知时保留待办琥珀样式并写「—」和重试，不当成没有（PRD §5）。 */
  unknown?: boolean;
  reason?: string;
  onRetry: () => void;
  retrying?: boolean;
};

/** 超管今日概览待处理里客服两行的入参（PRD §5）：不传表示无 M3 读权，不在组件里判权限。 */
export type AdminSupportPendingInput = {
  /** 无人接待超时：0 不出；unknown 写「无人接待超时 —」和重试；href 缺省时只提醒不可点。 */
  unassignedOverdue?:
    | { status: "ready"; count: number; href?: string; sub?: string }
    | { status: "unknown"; reason?: string; onRetry: () => void; retrying?: boolean };
  /** 严重超时未回复：0 不出；unknown 写「严重超时未回复 —」和重试；直达严重超时筛选（无权限或暂未开放时不给链接、在 sub 写明原因）。 */
  severeOverdue?:
    | { status: "ready"; count: number; href?: string; sub?: string; inWaitingReplyFallback?: boolean }
    | { status: "unknown"; reason?: string; onRetry: () => void; retrying?: boolean };
};

/** 构造超管今日概览待处理里的两条客服超时行（PRD §5）。 */
export function adminSupportPendingRows(input?: AdminSupportPendingInput | null): (PendingRow | PendingFailure)[] {
  if (!input) return [];
  const rows: (PendingRow | PendingFailure)[] = [];
  const unassigned = input.unassignedOverdue;
  if (unassigned) {
    if (unassigned.status === "unknown") {
      rows.push({
        key: "support-unassigned-overdue",
        name: "无人接待超时",
        title: "无人接待超时 —",
        owner: "客服",
        unknown: true,
        reason: unassigned.reason ?? "提醒时长加载失败",
        onRetry: unassigned.onRetry,
        retrying: unassigned.retrying,
      });
    } else if (unassigned.count > 0) {
      rows.push({
        key: "support-unassigned-overdue",
        title: `无人接待超时 ${fmtNum(unassigned.count)} 位`,
        sub: unassigned.sub ?? "等待已到无人接待提醒时长",
        owner: "客服",
        href: unassigned.href,
      });
    }
  }
  const severe = input.severeOverdue;
  if (severe) {
    if (severe.status === "unknown") {
      rows.push({
        key: "support-severe-overdue",
        name: "严重超时未回复",
        title: "严重超时未回复 —",
        owner: "客服",
        unknown: true,
        reason: severe.reason ?? "超时策略加载失败",
        onRetry: severe.onRetry,
        retrying: severe.retrying,
      });
    } else if (severe.count > 0) {
      rows.push({
        key: "support-severe-overdue",
        title: `严重超时未回复 ${fmtNum(severe.count)} 位`,
        sub: severe.sub ?? (severe.inWaitingReplyFallback !== false ? "在待回复里" : undefined),
        owner: "客服",
        href: severe.href,
      });
    }
  }
  return rows;
}

/** 将客服超时两行排在现有「客服待跟进」之后；没有「客服待跟进」行时追加在末尾。 */
export function insertAdminSupportPendingRows(
  rows: readonly (PendingRow | PendingFailure)[],
  extra: readonly (PendingRow | PendingFailure)[],
): (PendingRow | PendingFailure)[] {
  if (!extra.length) return [...rows];
  const next = [...rows];
  const anchor = next.findIndex((row) =>
    "onRetry" in row
      ? row.key === "support" || row.name === "客服待跟进"
      : row.key === "support" || row.title.startsWith("客服待跟进"),
  );
  if (anchor >= 0) next.splice(anchor + 1, 0, ...extra);
  else next.push(...extra);
  return next;
}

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

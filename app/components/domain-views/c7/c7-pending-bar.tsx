"use client";

/**
 * C7PendingBar：结果未知待确认条（画板 14 ②～⑩，02 OP-93、OP-95 甲档、OP-154；06 VS-107）。
 * 和资金页的待确认面板同一组 fund-* 类：一行标题，每条一行（对象、状态标签、一句结论、位置固定的按钮），
 * 行下面「技术信息」收着操作编号；默认露三条，多的点「展开全部」（visual-build-common「提示不能盖住正事」）。
 *
 * 三处插槽：列表页（结论下面、列表面板上面，画板 13 ①）、详情页（页头下面、号码提醒和汇总带上面，画板 14 ①、04 ⑱）、
 * 待处理页（页头下面、页签上面）。数据和按钮动作由 impl-c7cmd 接：useC7PendingItems() 现在返回空数组。
 *
 * <C7PendingBar items={items} canWrite={canWrite} onAction={(item, action) => …} />
 * - item.state 决定标签、默认那句话和按钮；④⑤⑦⑧ 这几种的那句话和操作有关，必须传 line（类型上强制）。
 * - item.createdAt 有值时行上写「MM-DD HH:mm 提交 · 」再接那句话，标题旁写一次时区（TX-25、OP-93 第 1 条）。
 * - 「按原操作重试」「重新确认」只给有修改权限的账号；「按原操作重试」还要 item.canRetry（没过期，OP-93 第 7 条）。
 * - links 按操作编号给这一行加一个去机器人详情的入口（待处理页原单已不在待处理里时，TX-07、ST-62）。
 */
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Ban, ChevronRight, CircleCheck, CircleDot, Clock, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button, Fact, Facts, Fold, KeepText, ListTime, Notice, StatusTag, type StateTone } from "@/app/components/rd";
import { businessZone } from "@/lib/admin/business-time";
import { fullTitle, recoveryTitle } from "@/app/components/domain-views/recovery-panel";
import type { RobotBackfillResult } from "@/lib/admin/robots-api";
import { c7IsStale, C7_TEXT } from "./c7-text";
import { C7BackfillCredited } from "./detail-tabs/devices/backfill-facts";
import "./c7.css";

type GenericState = "unknown" | "querying" | "processing" | "expired" | "query-failed";
type SpecificState = "succeeded" | "rejected" | "failed" | "not-found" | "retry-rejected";
export type C7PendingState = GenericState | SpecificState;

export type C7PendingAction = "query" | "release" | "reconfirm" | "open-logs" | "verify-release" | "retry" | "readback" | "retry-read" | "dismiss";

type Base = {
  key: string;
  /** 操作和数量，一行写得下：「补历史收益 30 天」「扣减 500 UVT」；列表和待处理页前面带机器人昵称。 */
  object: ReactNode;
  /** 提交时间（毫秒）。 */
  createdAt?: number;
  /** 操作编号（OP-154 第三层）。 */
  commandKey: string;
  /** 没过期、能按原操作重试（OP-93 第 7 条）。 */
  canRetry?: boolean;
  retryBlocked?: string;
  needsReadback?: boolean;
  reopenMissing?: boolean;
  /** 没有能去的「操作记录」（新建的机器人还没有详情页）：不给「去操作记录」。 */
  hideLogs?: boolean;
  /** 补历史收益被拒时回执带回的汇总：入账天数大于 0 时，行下面常显「已入账部分」，不收进技术信息（DP-03）。 */
  backfillSummary?: RobotBackfillResult;
};
export type C7PendingItem = Base & ({ state: GenericState; line?: string } | { state: SpecificState; line: string });

const STATES: Record<C7PendingState, { label: string; tone: StateTone; icon: LucideIcon; line?: string; actions: readonly C7PendingAction[]; queryLabel?: string }> = {
  unknown: { label: "结果未知", tone: "warn", icon: TriangleAlert, line: C7_TEXT.unknownLine, actions: ["query"] },
  querying: { label: "查询中", tone: "progress", icon: Clock, line: "正在查询原操作…", actions: ["query"] },
  succeeded: { label: "已成功", tone: "ok", icon: CircleCheck, actions: ["release"] },
  rejected: { label: "被拒绝", tone: "neutral", icon: CircleDot, actions: ["reconfirm"] },
  failed: { label: "系统记为失败", tone: "warn", icon: TriangleAlert, actions: ["open-logs", "verify-release"] },
  processing: { label: "还在执行", tone: "progress", icon: Clock, line: "稍后再查，执行完之前不要重试。", actions: ["query"], queryLabel: "再查一次" },
  "not-found": { label: "没有查到", tone: "warn", icon: TriangleAlert, actions: ["query", "retry"] },
  "retry-rejected": { label: "重试被拒绝", tone: "danger", icon: Ban, actions: ["verify-release"] },
  expired: { label: "已过期", tone: "warn", icon: TriangleAlert, line: "已超过 24 小时，不能再重试，请到「操作记录」按操作编号核对。", actions: ["query"] },
  "query-failed": { label: "查询失败", tone: "warn", icon: TriangleAlert, line: "没有查成，原记录还在，可以再查一次。", actions: ["query"] },
};

const ACTION_LABEL: Record<C7PendingAction, string> = {
  query: "查询原操作",
  release: "核对无误，解除",
  reconfirm: "重新确认",
  "open-logs": "去操作记录 →",
  "verify-release": "核实后解除",
  retry: "按原操作重试",
  readback: C7_TEXT.retry,
  "retry-read": C7_TEXT.retry,
  dismiss: "收起",
};

const WRITE_ACTIONS: readonly C7PendingAction[] = ["reconfirm", "retry"];
const RESOLVED: readonly C7PendingState[] = ["succeeded", "rejected"];

/** 这些记录里有没有还没结论的：有就锁住这个机器人的修改（OP-93 第 2 条），原因写 C7_TEXT.writeLocked。 */
export function c7PendingLocks(items: readonly C7PendingItem[]) {
  return items.some((item) => !RESOLVED.includes(item.state));
}

export function C7PendingBar({ items, canWrite, onAction, links }: {
  items: readonly C7PendingItem[];
  canWrite: boolean;
  onAction: (item: C7PendingItem, action: C7PendingAction) => void;
  links?: Readonly<Record<string, string>>;
}) {
  const [all, setAll] = useState(false);
  const [closed, setClosed] = useState<string[]>([]);
  if (!items.length) return null;
  const open = items.filter((item) => !RESOLVED.includes(item.state)).length;
  const only = items.length === 1 ? items[0] : undefined;
  const title = only?.state === "succeeded" ? "原操作已成功" : only?.state === "rejected" ? "原操作被拒绝了" : recoveryTitle(open, 0, items.length - open);
  const tone: StateTone = only?.state === "succeeded" ? "ok" : only?.state === "rejected" ? "neutral" : open ? "warn" : "ok";
  const timed = items.some((item) => item.createdAt !== undefined);
  const shown = all ? items : items.slice(0, 3);
  return (
    <Notice tone={tone} title={<>{title}{timed && <span className="fund-rows-zone">时间为{businessZone().label}</span>}</>}>
      <ul className="fund-rows" aria-label="结果未知的操作">
        {shown.map((item) => {
          const meta = STATES[item.state];
          const expanded = !closed.includes(item.key);
          const id = `c7-pending-${item.key.replace(/[^A-Za-z0-9_-]/g, "-")}`;
          const line = item.line ?? meta.line ?? "";
          const actions: C7PendingAction[] = meta.actions.filter(
            (action) => (canWrite || !WRITE_ACTIONS.includes(action)) && (action !== "retry" || item.canRetry)
              && !(action === "open-logs" && item.hideLogs),
          );
          if (item.needsReadback) actions.splice(0, actions.length, "readback");
          if (item.reopenMissing) actions.splice(0, actions.length, ...(links?.[item.key] ? [] : ["open-logs"] as const), "dismiss");
          if (item.canRetry && c7IsStale(item.retryBlocked) && canWrite) actions.push("retry-read");
          return (
            <li key={item.key} className="fund-row">
              <div className="fund-row-line">
                <button type="button" className="fund-row-toggle" aria-expanded={expanded} aria-controls={id}
                  onClick={() => setClosed((keys) => expanded ? [...keys, item.key] : keys.filter((key) => key !== item.key))}>
                  <ChevronRight className="fund-row-chevron" size={14} aria-hidden /><span className="fund-row-title" ref={fullTitle}>{item.object}</span>
                </button>
                <StatusTag tone={meta.tone} icon={meta.icon}>{meta.label}</StatusTag>
                <span className="fund-row-text">{item.createdAt !== undefined
                  ? <><span className="rd-keep"><ListTime value={item.createdAt} /> 提交</span>{line && <>{" · "}<KeepText text={line} /></>}</>
                  : line}</span>
                <span className="fund-row-actions">
                  {actions.map((action) => {
                    const label = action === "query" && meta.queryLabel ? meta.queryLabel : ACTION_LABEL[action];
                    return item.state === "querying"
                      ? <Button key={action} size="sm" loading loadingText="查询中…">{label}</Button>
                      : <Button key={action} size="sm" disabledReason={action === "retry" ? item.retryBlocked : undefined}
                          onClick={() => onAction(item, action)}>{label}</Button>;
                  })}
                  {links?.[item.commandKey] && (
                    <Link className="rd-btn" data-variant="secondary" data-size="sm" href={links[item.commandKey]} prefetch={false}><span className="rd-btn-face">{C7_TEXT.toDetail}</span></Link>
                  )}
                </span>
              </div>
              <C7BackfillCredited result={item.backfillSummary} />
              {expanded && (
                <div className="fund-row-detail" id={id}>
                  <Fold inset title="技术信息" summary="操作编号">
                    <Facts><Fact k="操作编号"><span data-mono="">{item.commandKey}</span></Fact></Facts>
                  </Fold>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {items.length > 3 && (
        <div className="fund-rows-foot">
          <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll((value) => !value)}>{all ? "只看前 3 条" : `展开全部 ${items.length} 条`}</Button>
        </div>
      )}
    </Notice>
  );
}

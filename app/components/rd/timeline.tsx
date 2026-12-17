"use client";

/** CP-46 / VS-109：只读时间线，最新在上；审计主体统一在渲染边界打码。
 * <Timeline entries={[{ id: "1", action: "提交提现", actor: "admin:42", at: "2026-11-06T09:00:00+08:00" }]} />
 * <Timeline precision="second" entries={…} />  用来对时间先后、同一处还有到秒的时间时才传
 * at 传原始时间，组件按业务时区默认写短时间（ListTime：今年「11-06 09:00」，不是今年「2025-11-06 09:00」，悬停看到分钟），precision="second" 时到秒「2026-11-06 09:00:00」，时区只写在第一条有时间的记录上（TX-25、TX-26）；先后按原始时间排，同一分钟的也不乱。加载、失败由外层 BlockState 处理。
 */
import { useSyncExternalStore, type ReactNode } from "react";
import type { AdminIdentity } from "@/lib/admin/admin-identity";
import { maskAuditActor } from "@/lib/admin/audit-actor";
import { businessZone, formatBusinessTimeFull, parseBusinessTime, subscribeBusinessZone } from "@/lib/admin/business-time";
import { AdminIdentityInline } from "./admin-identity";
import { ListTime } from "./list-time";

export interface TimelineEntry {
  id: string;
  action: ReactNode;
  actor: string;
  /** 后台账号身份（PRD 4.1）：有效时按「显示名 · 花名 · 登录名」显示；undefined 或 null 照旧走 actor。 */
  actorIdentity?: AdminIdentity | null;
  /** 操作人的登录账号，紧跟名字、弱化成灰色小字（「名字 · 账号」）；和名字相同时不传，名字为空时 actor 传空串。账号完整显示、不打码（用户 2026-12-03 定），名字照旧打码。 */
  account?: string;
  /** 操作人是当前登录的人：在最后加「（你）」。传了 account 或 self 才按名字、账号分开写，其他调用方不变。 */
  self?: boolean;
  at: string;
  /** Source text without enough information to identify an instant. */
  atLabel?: string;
  detail?: ReactNode;
  role?: ReactNode;
  ip?: string;
  /** 默认灰；只给失败、待确认上色。事件文字须说明状态。 */
  tone?: "danger" | "warn";
}

export function Timeline({ entries, label = "操作记录", precision = "minute", preserveOrder = false }: { entries: readonly TimelineEntry[]; label?: string; precision?: "minute" | "second"; preserveOrder?: boolean }) {
  const zone = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  if (!entries.length) return <p className="rd-record-empty">暂无操作记录</p>;
  const sorted = preserveOrder ? entries : [...entries].sort((a, b) => parseBusinessTime(b.at) - parseBusinessTime(a.at));
  const zoned = sorted.find((entry) => Number.isFinite(parseBusinessTime(entry.at)));
  return (
    <ol className="rd-timeline" aria-label={label}>
      {sorted.map((entry) => (
        <li className="rd-timeline-item" key={entry.id} data-tone={entry.tone}>
          <span className="rd-timeline-dot" aria-hidden />
          <div className="rd-timeline-content">
            <div className="rd-timeline-event">{entry.action}</div>
            {entry.detail && <div className="rd-timeline-detail">{entry.detail}</div>}
            <div className="rd-record-meta">
              {entry.atLabel !== undefined
                ? <span className="rd-list-time">{entry.atLabel}</span>
                : precision === "second"
                ? <time dateTime={entry.at}>{formatBusinessTimeFull(entry.at)}{entry === zoned && `（${zone.label}）`}</time>
                : <span><ListTime value={entry.at} />{entry === zoned && `（${zone.label}）`}</span>}
              {entry.actorIdentity
                ? <span><AdminIdentityInline identity={entry.actorIdentity} fallback={maskAuditActor(entry.actor)} />{entry.self && "（你）"}</span>
                : entry.account === undefined && entry.self === undefined
                ? <span>{maskAuditActor(entry.actor)}</span>
                : <span>{entry.actor && <span className="rd-timeline-actor">{maskAuditActor(entry.actor)}</span>}{entry.account && <span className="rd-weak">{entry.actor && " · "}{entry.account}</span>}{entry.self && "（你）"}</span>}
              {entry.role && <span>{entry.role}</span>}
              {entry.ip && <span>{entry.ip}</span>}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

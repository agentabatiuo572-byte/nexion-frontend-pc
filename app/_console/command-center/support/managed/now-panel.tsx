"use client";

import "../shared.css";
import "./managed.css";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Headset,
  Hourglass,
  Loader2,
  MessageSquare,
  RefreshCw,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Explain } from "@/app/components/rd";
import { fmtNum } from "@/lib/format";
import {
  SupportActionButton,
  SupportBlockMessage,
  SupportCount,
  SupportIconTile,
  SupportInlineNote,
  SupportNavLink,
  formatWaitMinutes,
  type SupportTileTone,
} from "../primitives";
import { SupportWaitLane } from "../wait-lane";
import { ManagedSelfReminderBar, formatManagedTime } from "./header-controls";
import type { ManagedNowPanelProps } from "./types";

function renderLedgerRow({
  keyId,
  icon,
  tone,
  label,
  explain,
  timeText,
  valueEl,
  href,
  onClick,
}: {
  keyId: string;
  icon: LucideIcon;
  tone: SupportTileTone;
  label: string;
  explain?: string;
  timeText: string | null;
  valueEl: ReactNode;
  href?: string;
  onClick?: () => void;
}) {
  const isInteractive = Boolean(href || onClick);
  const labelTrigger = href ? (
    <Link href={href} prefetch={false} className="sh-sup-led-hit" onClick={onClick}>
      {label}
    </Link>
  ) : onClick ? (
    <button type="button" className="sh-sup-led-hit" onClick={onClick}>
      {label}
    </button>
  ) : (
    <span>{label}</span>
  );

  return (
    <div key={keyId} className="sh-sup-led-row" data-interactive={isInteractive ? "" : undefined}>
      <SupportIconTile icon={icon} tone={tone} size="md" />
      <div className="sh-sup-led-meta">
        <span className="sh-sup-led-k">
          {labelTrigger}
          {explain && (
            <span className="sh-sup-led-explain">
              <Explain label={`${label}说明`} content={explain} />
            </span>
          )}
        </span>
        {timeText && <span className="sh-asof">{timeText}</span>}
      </div>
      <span className="sh-sup-led-val">{valueEl}</span>
      {isInteractive ? <ChevronRight size={14} className="sh-sup-led-chev" aria-hidden /> : <span aria-hidden />}
    </div>
  );
}

function renderCalmChip({
  keyId,
  label,
  valueEl,
  timeText,
  href,
  onClick,
}: {
  keyId: string;
  label: string;
  valueEl: ReactNode;
  timeText: string | null;
  href?: string;
  onClick?: () => void;
}) {
  const isInteractive = Boolean(href || onClick);
  const body = (
    <>
      <span>{label}</span>
      {valueEl}
      {timeText && <span className="sh-sup-cs-t">{timeText}</span>}
      {isInteractive && <ChevronRight size={13} className="sh-sup-led-chev" aria-hidden />}
    </>
  );

  if (href) {
    return (
      <Link key={keyId} href={href} prefetch={false} className="sh-sup-cs-item" data-interactive="" onClick={onClick}>
        {body}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button key={keyId} type="button" className="sh-sup-cs-item" data-interactive="" onClick={onClick}>
        {body}
      </button>
    );
  }
  return (
    <span key={keyId} className="sh-sup-cs-item">
      {body}
    </span>
  );
}

/**
 * 3. 接待现场「现在」面板（PRD §4.2）。
 * - 无人接待、组内待回复、其中严重超时为 M3 读权项：未传入时不渲染、不报失败（PRD §2.2）。
 * - 待分配、可接待专属客服为 M1 读权项：未传入时不渲染。
 * - 会话、待分配池、接待名册时间按 PRD §6 写「读取于 HH:MM」；待跟进写「截至 HH:MM」。
 * - 无人接待和组内待回复均为 0 且无异常时，自然收口成一行绿色平静条。
 */
export function ManagedNowPanel({
  status,
  subtitle,
  sessionReadAt,
  sessionError,
  unassigned,
  groupReply,
  pendingAssign,
  pendingFollow,
  receivableStaff,
  reconnectingNotice,
  staleNotice,
  selfReminder,
  errorTitle = "现在加载失败",
  errorDetail = "其余内容照常显示；重试只重新加载接待现场",
  onRetry,
  retrying,
  emptyTitle = "暂无接待现场数据",
  emptyDetail,
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: ManagedNowPanelProps) {
  const hasSessionArea = Boolean(sessionError || unassigned || groupReply);
  const resolvedSubtitle =
    subtitle ?? (hasSessionArea ? "当前 · 负责组的全部会话，一位客户只算一次" : "当前 · 负责组待分配、待跟进与接待名册");
  const headerTime = hasSessionArea ? formatManagedTime(sessionReadAt, "read") : null;

  const heading = (
    <div className="sh-hd">
      <h2 className="sh-hd-title">
        <SupportIconTile icon={Activity} tone="progress" />
        <span>现在</span>
      </h2>
      <span className="sh-hd-sub">{resolvedSubtitle}</span>
      {status !== "loading" && headerTime && (
        <div className="sh-hd-end">
          <span className="sh-asof">{headerTime}</span>
        </div>
      )}
    </div>
  );

  if (status === "loading") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="现在" aria-busy="true">
        {heading}
        <div className="sh-sup-now-grid">
          <div className="sh-skl" style={{ height: 112 }} />
          <div className="sh-skl" style={{ height: 112 }} />
          <div className="sh-skl" style={{ height: 112 }} />
        </div>
        <div className="sh-load-row">
          <Loader2 size={14} className="rd-spin" aria-hidden />
          <span>正在加载…</span>
        </div>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="现在">
        {heading}
        <SupportBlockMessage
          kind="error"
          icon={Activity}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={140}
        />
      </section>
    );
  }

  if (status === "unavailable") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="现在">
        {heading}
        <SupportBlockMessage
          kind="unavailable"
          icon={Activity}
          tone="progress"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={130}
        />
      </section>
    );
  }

  if (status === "empty") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="现在">
        {heading}
        <SupportBlockMessage kind="empty" icon={Activity} tone="ok" title={emptyTitle} detail={emptyDetail} minHeight={120} />
      </section>
    );
  }

  const unassignedCount = unassigned
    ? unassigned.count !== undefined
      ? unassigned.count
      : (unassigned.lane?.waits.length ?? null)
    : null;
  const groupReplyCount = groupReply
    ? groupReply.count !== undefined
      ? groupReply.count
      : (groupReply.lane?.waits.length ?? null)
    : null;

  const isUnassignedEmpty =
    Boolean(unassigned) &&
    !unassigned!.thresholdError &&
    (unassigned!.status === "empty" || (unassigned!.status === "ready" && unassignedCount === 0));
  const isGroupReplyEmpty =
    Boolean(groupReply) &&
    !groupReply!.policyError &&
    (groupReply!.status === "empty" || (groupReply!.status === "ready" && groupReplyCount === 0));

  const noticesEl = (
    <>
      {reconnectingNotice && (
        <div className="sh-note" data-tone="warn" role="status">
          <Loader2 size={13} className="rd-spin" aria-hidden />
          <span>{reconnectingNotice.message ?? "连接已断开，正在重连；下面是最近一次的数据 · 每 30 秒自动刷新"}</span>
          {reconnectingNotice.action && (
            <span className="sh-note-end">
              <SupportActionButton action={reconnectingNotice.action} defaultSize="sm" />
            </span>
          )}
        </div>
      )}
      {pendingAssign?.status === "error" && <SupportInlineNote tone="warn" message="待分配加载失败"
        onRetry={pendingAssign.onRetry} retrying={pendingAssign.retrying} />}
      {pendingFollow?.status === "error" && <SupportInlineNote tone="warn" message="待跟进加载失败"
        onRetry={pendingFollow.onRetry} retrying={pendingFollow.retrying} />}
      {receivableStaff?.status === "error" && <SupportInlineNote tone="warn" message="接待名册加载失败"
        onRetry={receivableStaff.onRetry} retrying={receivableStaff.retrying} />}
      {unassignedCount === 0 && unassigned?.thresholdError && <SupportInlineNote tone="warn"
        message={unassigned.thresholdError.message ?? "提醒时长加载失败"} onRetry={unassigned.thresholdError.onRetry}
        retrying={unassigned.thresholdError.retrying} />}
      {groupReplyCount === 0 && groupReply?.policyError && <SupportInlineNote tone="warn"
        message={groupReply.policyError.message ?? "超时策略加载失败"} onRetry={groupReply.policyError.onRetry}
        retrying={groupReply.policyError.retrying} />}
      {staleNotice && (
        <SupportInlineNote
          tone="warn"
          message={staleNotice.message}
          onRetry={staleNotice.onRetry}
          retrying={staleNotice.retrying}
        />
      )}
    </>
  );

  // ── 零等待自然收口条（sup-zero：无人接待与组内待回复都确证为 0） ──
  const ledgerLoading = [pendingAssign, pendingFollow, receivableStaff].some(item => item?.status === "loading");
  if (!sessionError && isUnassignedEmpty && isGroupReplyEmpty && !ledgerLoading) {
    const calmChips: ReactNode[] = [];
    if (pendingAssign) {
      calmChips.push(
        renderCalmChip({
          keyId: "pool",
          label: "待分配",
          valueEl:
            pendingAssign.count === null ? (
              <b className="sh-nil" title={pendingAssign.unavailableReason ?? "待分配加载失败"}>
                —
              </b>
            ) : (
              <>
                <b>{fmtNum(pendingAssign.count)}</b> 位
              </>
            ),
          timeText: formatManagedTime(pendingAssign.timeLabel, "read"),
          href: pendingAssign.href,
          onClick: pendingAssign.onClick,
        }),
      );
    }
    if (pendingFollow) {
      calmChips.push(
        renderCalmChip({
          keyId: "follow",
          label: "待跟进",
          valueEl:
            pendingFollow.count === null ? (
              <b className="sh-nil" title={pendingFollow.unavailableReason ?? "待跟进加载失败"}>
                —
              </b>
            ) : (
              <>
                <b>{fmtNum(pendingFollow.count)}</b> 位
              </>
            ),
          timeText: formatManagedTime(pendingFollow.timeLabel, "asof"),
          href: pendingFollow.href,
          onClick: pendingFollow.onClick,
        }),
      );
    }
    if (receivableStaff) {
      calmChips.push(
        renderCalmChip({
          keyId: "recv",
          label: "可接待专属客服",
          valueEl:
            receivableStaff.available === null || receivableStaff.total === null ? (
              <b className="sh-nil" title={receivableStaff.unavailableReason ?? "接待名册加载失败"}>
                —
              </b>
            ) : (
              <>
                <b>{fmtNum(receivableStaff.available)}</b> / 共 {fmtNum(receivableStaff.total)} 位
              </>
            ),
          timeText: formatManagedTime(receivableStaff.readAt, "read"),
          href: receivableStaff.href,
          onClick: receivableStaff.onClick,
        }),
      );
    }

    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="现在">
        {heading}
        {noticesEl}
        <div className="sh-sup-calmstrip" role="status">
          <span className="sh-sup-calm-ok" aria-hidden>
            <Check size={16} strokeWidth={2.2} />
          </span>
          <b className="sh-sup-calm-title">现在没有客户在等</b>
          <span className="sh-hd-sub">没有无人接待，组内也没有待回复</span>
          {calmChips.length > 0 && <div className="sh-sup-calm-end">{calmChips}</div>}
        </div>
        {selfReminder && <ManagedSelfReminderBar {...selfReminder} />}
      </section>
    );
  }

  // ── 无人接待舱 ──
  let unassignedEl: ReactNode = null;
  if (!sessionError && unassigned) {
    if (unassigned.status === "loading") {
      unassignedEl = (
        <div className="sh-sup-ch" aria-busy="true">
          <div className="sh-sup-ch-k">
            <SupportIconTile icon={Users} tone="danger" size="md" />
            <span>无人接待</span>
          </div>
          <div className="sh-skl" style={{ height: 68 }} />
        </div>
      );
    } else if (unassigned.status === "error") {
      unassignedEl = (
        <div className="sh-sup-ch" role="alert">
          <div className="sh-sup-ch-k">
            <SupportIconTile icon={Users} tone="danger" size="md" />
            <span>无人接待</span>
          </div>
          <SupportBlockMessage
            kind="error"
            icon={Users}
            title={unassigned.errorTitle ?? "无人接待加载失败"}
            detail={unassigned.errorDetail}
            onRetry={unassigned.onRetry}
            retrying={unassigned.retrying}
            minHeight={82}
          />
        </div>
      );
    } else if (unassigned.status === "unavailable") {
      const lines = unassigned.unavailableLines ?? ["没人接的会话现在分不出属于哪个组", "切到「全部负责组」可以看"];
      unassignedEl = (
        <div className="sh-sup-ch">
          <div className="sh-sup-ch-k">
            <SupportIconTile icon={Users} tone="danger" size="md" />
            <span>无人接待</span>
            <span className="sh-sup-ch-end">
              <span className="sh-soon">暂未开放</span>
            </span>
          </div>
          <div className="sh-sup-ch-msg">
            <b className="sh-sup-ch-msg-title">{unassigned.unavailableTitle ?? "选单组时还看不出无人接待"}</b>
            {lines.map((line, i) => (
              <span key={i}>{line}</span>
            ))}
          </div>
        </div>
      );
    } else if (unassigned.status === "empty" || unassignedCount === 0) {
      unassignedEl = (
        <div className="sh-sup-ch" data-tone="calm">
          <div className="sh-sup-ch-k">
            <SupportIconTile icon={Users} tone="ok" size="md" />
            <span>无人接待</span>
          </div>
          <div className="sh-sup-ch-msg">
            <span className="sh-sup-ch-ok">
              <Check size={16} strokeWidth={2.2} aria-hidden />
              <span>{unassigned.emptyTitle ?? "没有无人接待的客户"}</span>
            </span>
            <span>{unassigned.emptyDetail ?? "客户发了消息、还没分到人时出现在这里"}</span>
          </div>
        </div>
      );
    } else {
      const maxWait =
        unassigned.maxWaitMinutes !== undefined
          ? unassigned.maxWaitMinutes
          : unassigned.lane && unassigned.lane.waits.length > 0
            ? Math.max(...unassigned.lane.waits)
            : null;
      unassignedEl = (
        <div className="sh-sup-ch" data-tone={unassigned.exceededThreshold ? "alert" : undefined}>
          <div className="sh-sup-ch-k">
            <SupportIconTile icon={Users} tone="danger" size="md" />
            <span>无人接待</span>
            <span className="sh-sup-ch-end">
              <SupportNavLink link={unassigned.actionLink} />
            </span>
          </div>
          <div className="sh-sup-ch-n">
            <SupportCount value={unassignedCount} unit="位" size="subhero" />
            {maxWait !== null && (
              <span className="sh-sup-wait" data-tone={unassigned.exceededThreshold ? "danger" : undefined}>
                <Hourglass size={13} aria-hidden />
                <span>最久 {formatWaitMinutes(maxWait)}</span>
              </span>
            )}
          </div>
          {unassigned.lane && <SupportWaitLane {...unassigned.lane} />}
          {unassigned.thresholdError && (
            <SupportInlineNote
              tone="warn"
              message={unassigned.thresholdError.message ?? "提醒时长加载失败"}
              onRetry={unassigned.thresholdError.onRetry}
              retrying={unassigned.thresholdError.retrying}
            />
          )}
        </div>
      );
    }
  }

  // ── 组内待回复舱 ──
  let groupReplyEl: ReactNode = null;
  if (!sessionError && groupReply) {
    if (groupReply.status === "loading") {
      groupReplyEl = (
        <div className="sh-sup-ch" aria-busy="true">
          <div className="sh-sup-ch-k">
            <SupportIconTile icon={MessageSquare} tone="progress" size="md" />
            <span>组内待回复</span>
          </div>
          <div className="sh-skl" style={{ height: 68 }} />
        </div>
      );
    } else if (groupReply.status === "error") {
      groupReplyEl = (
        <div className="sh-sup-ch" role="alert">
          <div className="sh-sup-ch-k">
            <SupportIconTile icon={MessageSquare} tone="danger" size="md" />
            <span>组内待回复</span>
          </div>
          <SupportBlockMessage
            kind="error"
            icon={MessageSquare}
            title={groupReply.errorTitle ?? "组内待回复加载失败"}
            detail={groupReply.errorDetail}
            onRetry={groupReply.onRetry}
            retrying={groupReply.retrying}
            minHeight={82}
          />
        </div>
      );
    } else if (groupReply.status === "unavailable") {
      groupReplyEl = (
        <div className="sh-sup-ch">
          <div className="sh-sup-ch-k">
            <SupportIconTile icon={MessageSquare} tone="progress" size="md" />
            <span>组内待回复</span>
            <span className="sh-sup-ch-end">
              <span className="sh-soon">暂未开放</span>
            </span>
          </div>
        </div>
      );
    } else if (groupReply.status === "empty" || groupReplyCount === 0) {
      groupReplyEl = (
        <div className="sh-sup-ch" data-tone="calm">
          <div className="sh-sup-ch-k">
            <SupportIconTile icon={MessageSquare} tone="ok" size="md" />
            <span>组内待回复</span>
          </div>
          <div className="sh-sup-ch-msg">
            <span className="sh-sup-ch-ok">
              <Check size={16} strokeWidth={2.2} aria-hidden />
              <span>{groupReply.emptyTitle ?? "组内没有待回复"}</span>
            </span>
            {groupReply.emptyDetail && <span>{groupReply.emptyDetail}</span>}
          </div>
        </div>
      );
    } else {
      let severeChip: ReactNode = null;
      if (groupReply.severeCount !== null && groupReply.severeCount !== undefined) {
        if (groupReply.severeCount === 0) {
          severeChip = (
            <span className="sh-sup-sevchip" data-none="">
              没有严重超时
            </span>
          );
        } else {
          const act = groupReply.severeAction;
          const chevKind =
            act?.chevron ??
            (act?.expanded === true ? "up" : act?.expanded === false ? "down" : act?.href || act?.onClick ? "right" : "none");
          const chev =
            chevKind === "up" ? (
              <ChevronUp size={13} aria-hidden />
            ) : chevKind === "down" ? (
              <ChevronDown size={13} aria-hidden />
            ) : chevKind === "right" ? (
              <ChevronRight size={13} aria-hidden />
            ) : null;
          const chipInner = (
            <>
              <span>其中严重超时</span>
              <b>{fmtNum(groupReply.severeCount)}</b>
              <span>位</span>
              {chev}
            </>
          );
          if (act?.href) {
            severeChip = (
              <Link
                href={act.href}
                prefetch={false}
                className="sh-sup-sevchip"
                data-interactive=""
                aria-expanded={act.expanded}
                onClick={act.onClick}
              >
                {chipInner}
              </Link>
            );
          } else if (act?.onClick) {
            severeChip = (
              <button
                type="button"
                className="sh-sup-sevchip"
                data-interactive=""
                aria-expanded={act.expanded}
                onClick={act.onClick}
              >
                {chipInner}
              </button>
            );
          } else {
            severeChip = <span className="sh-sup-sevchip">{chipInner}</span>;
          }
        }
      }

      groupReplyEl = (
        <div className="sh-sup-ch">
          <div className="sh-sup-ch-k">
            <SupportIconTile icon={MessageSquare} tone="progress" size="md" />
            <span>组内待回复</span>
            <span className="sh-sup-ch-end">
              <SupportNavLink link={groupReply.actionLink} />
            </span>
          </div>
          <div className="sh-sup-ch-n">
            <SupportCount value={groupReplyCount} unit="位" size="subhero" />
            {severeChip}
          </div>
          {groupReply.lane && <SupportWaitLane {...groupReply.lane} />}
          {groupReply.policyError && (
            <SupportInlineNote
              tone="warn"
              message={groupReply.policyError.message ?? "超时策略加载失败"}
              onRetry={groupReply.policyError.onRetry}
              retrying={groupReply.policyError.retrying}
            />
          )}
        </div>
      );
    }
  }

  // ── 右侧账本（待分配 / 待跟进 / 可接待专属客服） ──
  const ledgerRows: ReactNode[] = [];
  if (pendingAssign) {
    ledgerRows.push(
      renderLedgerRow({
        keyId: "pool",
        icon: UserPlus,
        tone: "violet",
        label: "待分配",
        explain:
          pendingAssign.explain ??
          "待分配池里的客户，含还没发过消息的人，所以和「无人接待」不是一个数",
        timeText: formatManagedTime(pendingAssign.timeLabel, "read"),
        valueEl:
          pendingAssign.status === "loading" ? (
            <span className="sh-asof">正在加载…</span>
          ) : (
            <SupportCount
              value={pendingAssign.status === "error" ? null : pendingAssign.count}
              unit="位"
              size="kpi"
              unavailableReason={pendingAssign.unavailableReason ?? "待分配加载失败"}
            />
          ),
        href: pendingAssign.href,
        onClick: pendingAssign.onClick,
      }),
    );
  }
  if (pendingFollow) {
    ledgerRows.push(
      renderLedgerRow({
        keyId: "follow",
        icon: Hourglass,
        tone: "warn",
        label: "待跟进",
        explain: pendingFollow.explain,
        timeText: formatManagedTime(pendingFollow.timeLabel, "asof"),
        valueEl:
          pendingFollow.status === "loading" ? (
            <span className="sh-asof">正在加载…</span>
          ) : (
            <SupportCount
              value={pendingFollow.status === "error" ? null : pendingFollow.count}
              unit="位"
              size="kpi"
              unavailableReason={pendingFollow.unavailableReason ?? "待跟进加载失败"}
            />
          ),
        href: pendingFollow.href,
        onClick: pendingFollow.onClick,
      }),
    );
  }
  if (receivableStaff) {
    ledgerRows.push(
      renderLedgerRow({
        keyId: "recv",
        icon: Headset,
        tone: "teal",
        label: "可接待专属客服",
        timeText: formatManagedTime(receivableStaff.readAt, "read"),
        valueEl:
          receivableStaff.status === "loading" ? (
            <span className="sh-asof">正在加载…</span>
          ) : receivableStaff.status === "error" ||
            receivableStaff.available === null ||
            receivableStaff.total === null ? (
            <SupportCount
              value={null}
              size="kpi"
              unavailableReason={receivableStaff.unavailableReason ?? "接待名册加载失败"}
            />
          ) : (
            <>
              <SupportCount value={receivableStaff.available} size="kpi" />
              <span className="sh-sup-led-of">/ 共 {fmtNum(receivableStaff.total)} 位</span>
            </>
          ),
        href: receivableStaff.href,
        onClick: receivableStaff.onClick,
      }),
    );
  }

  const ledgerCount = ledgerRows.length;
  const sessionSlotCount = sessionError ? 2 : (unassignedEl ? 1 : 0) + (groupReplyEl ? 1 : 0);

  if (sessionSlotCount === 0 && ledgerCount === 0 && !selfReminder) {
    return null;
  }

  const layout =
    sessionSlotCount === 0
      ? "ledger-only"
      : ledgerCount === 0
        ? "no-ledger"
        : sessionSlotCount === 1
          ? "single-session"
          : ledgerCount === 1
            ? "compact-ledger"
            : undefined;

  return (
    <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="现在">
      {heading}
      {noticesEl}
      {(sessionSlotCount > 0 || ledgerCount > 0) && (
        <div className="sh-sup-now-grid" data-layout={layout}>
          {sessionError ? (
            <div className="sh-sup-ch" data-tone="fail" role="alert" data-module-health-state="error">
              <SupportIconTile icon={AlertTriangle} tone="danger" size="lg" />
              <b className="sh-state-title">{sessionError.title ?? "会话加载失败"}</b>
              <span className="sh-hd-sub">
                {sessionError.detail ?? "无人接待和组内待回复暂时不能确定，不代表没有客户在等"}
              </span>
              {sessionError.onRetry && (
                <button
                  type="button"
                  className="sh-btn"
                  data-size="sm"
                  disabled={sessionError.retrying}
                  onClick={sessionError.onRetry}
                >
                  {sessionError.retrying ? (
                    <Loader2 size={12} className="rd-spin" aria-hidden />
                  ) : (
                    <RefreshCw size={12} aria-hidden />
                  )}
                  <span>{sessionError.retrying ? "重试中…" : "重试"}</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {unassignedEl}
              {groupReplyEl}
            </>
          )}
          {ledgerCount > 0 && (
            <div className="sh-sup-led" data-horizontal={layout === "ledger-only" ? "" : undefined}>
              {ledgerRows}
            </div>
          )}
        </div>
      )}
      {selfReminder && <ManagedSelfReminderBar {...selfReminder} />}
    </section>
  );
}

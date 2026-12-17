"use client";

/**
 * 团队裂变统计（二期）共用展示单元：C1 列表与邀请名单抽屉复用同一套数字、金额、排序、状态和原因解释组件。
 * 只管展示：所有数值和原因均来自 lib/admin/team-display.ts 与 lib/admin/team-statistics.ts，不编造比率。
 * 整格点击与键盘事件做冒泡隔离，保证只读数字、0、「—」、待统计、金额均不会触发列表整行打开详情（ST-06 / PRD 4.1）。
 */
import type { ReactNode, SyntheticEvent } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, CheckCircle2, Clock3, HelpCircle, TriangleAlert } from "lucide-react";
import { Button, Explain, Select } from "@/app/components/rd";
import { formatUniformAmount } from "@/app/components/domain-views/c-tabs/c1-user-cells";
import { INVITER_SCOPE_NOTE } from "./invitation-view";
import type { InvitationCountsCellView } from "./invitation-counts-cell";
import { fmtNum } from "@/lib/format";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { teamCellView, teamStatsView } from "@/lib/admin/team-display";
import type { MemberInviter } from "@/lib/admin/team-members-client";
import { TEAM_GROWTH_SORTS, TEAM_SORTS, type TeamCounts, type TeamDirection, type TeamRelation, type TeamSort, type TeamStats } from "@/lib/admin/team-statistics";
import "./team-view.css";

export const TEAM_SORT_LABELS: Record<TeamSort, string> = {
  DEFAULT: "默认顺序",
  TEAM_COUNT: "团队人数",
  TEAM_PAID_COUNT: "团队付费人数",
  TEAM_AMOUNT_USDT: "团队订单额",
  DIRECT_PAID_COUNT: "直接邀请付费人数",
  RECENT_TEAM_COUNT: "近期新增成员",
  RECENT_TEAM_PAID_COUNT: "近期新付费",
  RECENT_TEAM_AMOUNT_USDT: "近期新增订单额",
};

export const TEAM_SORT_OPTIONS = TEAM_SORTS.map(value => ({ value, label: TEAM_SORT_LABELS[value] }));
const cumulativeOptions = TEAM_SORT_OPTIONS.filter(option => !TEAM_GROWTH_SORTS.some(sort => sort === option.value));

export const TEAM_SORT_BADGES: Record<Exclude<TeamSort, "DEFAULT">, string> = {
  TEAM_COUNT: "人数",
  TEAM_PAID_COUNT: "付费人数",
  TEAM_AMOUNT_USDT: "订单额",
  DIRECT_PAID_COUNT: "直邀付费",
  RECENT_TEAM_COUNT: TEAM_SORT_LABELS.RECENT_TEAM_COUNT,
  RECENT_TEAM_PAID_COUNT: TEAM_SORT_LABELS.RECENT_TEAM_PAID_COUNT,
  RECENT_TEAM_AMOUNT_USDT: TEAM_SORT_LABELS.RECENT_TEAM_AMOUNT_USDT,
};

export const TEAM_INVITER_HEADER_TITLE = "当前直接邀请人（被改过邀请人时显示的是新的上级）；能否点开取决于邀请人是否在你的查看范围内。";
export const TEAM_FIRST_SEVEN_HEADER_TITLE = "第 1–7 层统计（USDT），只显示，不能点。第 7 层以下超出 1–7 层统计范围；团队等级、七层奖励和对碰各按原规则计算，这里的人数和金额只用于观察。";

const stopRow = (event: SyntheticEvent) => event.stopPropagation();

/** 排序项下拉 + 方向按钮（选默认顺序时不显示方向按钮，与原型一致）。directionLabels 默认保留 C1 人数方向文案。 */
export function TeamSortControls({
  sort,
  direction,
  disabled,
  growthEnabled = true,
  label = "排序项",
  directionLabels = ["从多到少", "从少到多"],
  onSortChange,
  onDirectionToggle,
}: {
  sort: TeamSort;
  direction: TeamDirection;
  disabled?: boolean;
  growthEnabled?: boolean;
  label?: string;
  directionLabels?: readonly [string, string];
  onSortChange: (next: TeamSort) => void;
  onDirectionToggle: () => void;
}) {
  const [descLabel, ascLabel] = directionLabels;
  return (
    <span className="tm-sort-ctl">
      <span className="tm-sort-label">排序</span>
      <Select
        aria-label={label}
        value={sort}
        disabled={disabled}
        onChange={(value) => onSortChange(value as TeamSort)}
        options={growthEnabled ? TEAM_SORT_OPTIONS : cumulativeOptions}
      />
      {sort !== "DEFAULT" && (
        <Button
          size="sm"
          className="tm-sort-dir"
          disabled={disabled}
          aria-label={direction === "DESC" ? `当前${descLabel}，点此切换为${ascLabel}` : `当前${ascLabel}，点此切换为${descLabel}`}
          icon={direction === "DESC" ? <ArrowDown size={13} aria-hidden /> : <ArrowUp size={13} aria-hidden />}
          onClick={onDirectionToggle}
        >
          {direction === "DESC" ? descLabel : ascLabel}
        </Button>
      )}
    </span>
  );
}

/** 当前排序列的表头小标（只示意，不是排序按钮，ST-05 / CP-61）。compact 为 true 时仅保留箭头，用于独立列头。 */
export function TeamSortMark({
  sort,
  direction,
  directionLabels = ["从多到少", "从少到多"],
  compact = false,
}: {
  sort: Exclude<TeamSort, "DEFAULT">;
  direction: TeamDirection;
  directionLabels?: readonly [string, string];
  compact?: boolean;
}) {
  const [descLabel, ascLabel] = directionLabels;
  return (
    <span className="tm-sort-mark" data-compact={compact ? "" : undefined} aria-label={`当前按${TEAM_SORT_LABELS[sort]}${direction === "DESC" ? descLabel : ascLabel}排序`}>
      {direction === "DESC" ? <ArrowDown size={11} strokeWidth={2} aria-hidden /> : <ArrowUp size={11} strokeWidth={2} aria-hidden />}
      {!compact && TEAM_SORT_BADGES[sort]}
    </span>
  );
}

/** 两行表头（主名 + 可选排序小标 / 副标）。 */
export function TeamTh({
  main,
  sub,
  subTone,
  sortMark,
  align,
}: {
  main: ReactNode;
  sub?: ReactNode;
  subTone?: "warn";
  sortMark?: ReactNode;
  align?: "right";
}) {
  return (
    <span className="tm-th" data-align={align}>
      <span className="tm-th-main">
        <span>{main}</span>
        {sortMark}
      </span>
      {sub && (
        <span className="tm-th-sub" data-tone={subTone}>
          {subTone === "warn" && <TriangleAlert size={11} strokeWidth={2} aria-hidden />}
          <span>{sub}</span>
        </span>
      )}
    </span>
  );
}

/** 虚线下划线占位（悬停、聚焦、点击看原因）；无原因时渲染普通「—」（客服裁剪行不给付款原因，PRD 5.2）。 */
export function TeamDash({
  reason,
  text = "—",
  tone,
  ariaLabel,
}: {
  reason?: string;
  text?: string;
  tone?: "muted" | "warn";
  ariaLabel?: string;
}) {
  if (!reason) {
    return <span className={tone === "warn" ? "tm-plain-warn" : "tm-plain-dash"}>{text}</span>;
  }
  return (
    <span className="tm-dash-wrap" onClick={stopRow} onKeyDown={stopRow}>
      <Explain label={ariaLabel ?? `${text === "—" ? "暂不显示" : text}：${reason}`} content={reason}>
        <span className="tm-dash" data-tone={tone}>{text}</span>
      </Explain>
    </span>
  );
}

export function TeamPending({ hideIcon = false, align }: { hideIcon?: boolean; align?: "right" }) {
  return (
    <span className="tm-pend" data-align={align} onClick={stopRow}>
      {!hideIcon && <Clock3 size={13} strokeWidth={1.9} aria-hidden />}
      <span>待统计</span>
    </span>
  );
}

/** USDT 金额：统一 2 位小数对齐，极小非零写「小于 0.01」，悬停和读屏保留完整精度（DESIGN-CORE 红线 3）。 */
export function TeamAmountText({ raw, lead = false }: { raw: string; lead?: boolean }) {
  const fmt = formatUniformAmount(raw, 2);
  const fullLabel = `${fmt.full} USDT`;
  return (
    <span
      className={fmt.zero ? "tm-amt tm-zero" : lead ? "tm-amt tm-amt-lead" : "tm-amt"}
      title={fullLabel}
      aria-label={fullLabel}
    >
      {fmt.text}
    </span>
  );
}

function CountEntry({
  value,
  reason,
  relation,
  subjectLabel,
  triggerKey,
  lead,
  onOpen,
}: {
  value: number | null;
  reason?: string;
  relation: TeamRelation | null;
  subjectLabel: string;
  triggerKey?: string;
  lead?: boolean;
  onOpen?: (relation: TeamRelation, trigger: HTMLButtonElement) => void;
}) {
  if (value === null) return <TeamDash reason={reason} />;
  const formatted = fmtNum(value);
  if (relation && value > 0 && onOpen) {
    const relationName = relation === "DIRECT" ? "直接邀请" : relation === "INDIRECT" ? "间接邀请" : "全部团队";
    return (
      <button
        type="button"
        className={lead ? "tm-num-btn tm-lead" : "tm-num-btn"}
        data-invite-trigger={triggerKey ? `${triggerKey}:${relation}` : undefined}
        aria-label={`打开${subjectLabel}的${relationName}名单，共 ${formatted} 人`}
        title={`打开${relationName}名单（${formatted} 人）`}
        onClick={(event) => {
          event.stopPropagation();
          onOpen(relation, event.currentTarget);
        }}
      >
        {formatted}
      </button>
    );
  }
  return (
    <span className={value === 0 ? "tm-zero" : lead ? "tm-val tm-lead" : "tm-val"}>
      {formatted}
    </span>
  );
}

/** C1 列表「团队」格（已发布统计）：直接 N · 间接 M / 付费 K / 共 T 人。只有 N、M、T 为可点下划线按钮。 */
export function TeamListCell({
  row,
  canReadList,
  subjectName,
  triggerKey,
  activeSort,
  onOpen,
}: {
  row: { robot?: boolean; teamStatus?: string; teamStats?: TeamStats | TeamCounts | null; navigable?: boolean };
  canReadList: boolean;
  subjectName: string;
  triggerKey?: string;
  activeSort?: TeamSort;
  onOpen?: (relation: TeamRelation, trigger: HTMLButtonElement) => void;
}) {
  const cell = teamCellView(row, canReadList);
  const stats = teamStatsView(row.teamStats);
  if (cell.state === "absent") {
    return <span className="tm-cell-wrap" onClick={stopRow}><span className="rd-weak">—</span></span>;
  }
  if (cell.state === "pending") {
    return <span className="tm-cell-wrap" onClick={stopRow}><TeamPending /></span>;
  }
  if (cell.state === "unavailable") {
    return (
      <span className="tm-cell-wrap" onClick={stopRow}>
        <TeamDash reason={stats.total.count.reason ?? "邀请关系数据有异常，团队数暂不显示；请联系值班人员核对。"} />
      </span>
    );
  }
  const label = subjectName.trim() || "该用户";
  return (
    <div className="tm-cell-wrap tm-team" onClick={stopRow}>
      <span className="tm-line">
        <span className="tm-k">直接</span>
        <CountEntry
          value={cell.direct.value}
          reason={cell.direct.reason}
          relation={cell.direct.relation}
          subjectLabel={label}
          triggerKey={triggerKey}
          onOpen={onOpen}
        />
        <span className="tm-sep" aria-hidden>·</span>
        <span className="tm-k">间接</span>
        <CountEntry
          value={cell.indirect.value}
          reason={cell.indirect.reason}
          relation={cell.indirect.relation}
          subjectLabel={label}
          triggerKey={triggerKey}
          onOpen={onOpen}
        />
      </span>
      <span className="tm-line">
        <span className="tm-k">付费</span>
        {cell.paidCount.value === null ? (
          <TeamDash reason={cell.paidCount.reason} />
        ) : (
          <span className={cell.paidCount.value === 0 ? "tm-zero" : activeSort === "TEAM_PAID_COUNT" ? "tm-val tm-lead" : "tm-val"}>
            {fmtNum(cell.paidCount.value)}
          </span>
        )}
        <span className="tm-sep" aria-hidden>/</span>
        <span className="tm-k">共</span>
        <CountEntry
          value={cell.total.value}
          reason={cell.total.reason}
          relation={cell.total.relation}
          subjectLabel={label}
          triggerKey={triggerKey}
          lead={activeSort === "TEAM_COUNT"}
          onOpen={onOpen}
        />
        <span className="tm-k">人</span>
      </span>
    </div>
  );
}

/** C1 列表「团队」格（首份统计未出 NO_STATS）：一行「直接 N · 间接 M」，照原型 nostats 态。 */
export function TeamNoStatsCell({
  view,
  subjectName,
  triggerKey,
  onOpen,
}: {
  view: InvitationCountsCellView;
  subjectName: string;
  triggerKey?: string;
  onOpen?: (relation: "DIRECT" | "INDIRECT", trigger: HTMLButtonElement) => void;
}) {
  if (view.kind === "absent") {
    return <span className="tm-cell-wrap" onClick={stopRow}><span className="rd-weak">—</span></span>;
  }
  if (view.kind === "unavailable") {
    return <span className="tm-cell-wrap" onClick={stopRow}><TeamDash reason={view.reason} /></span>;
  }
  const label = subjectName.trim() || "该用户";
  const openRelation = onOpen
    ? (rel: TeamRelation, trigger: HTMLButtonElement) => {
        if (rel === "DIRECT" || rel === "INDIRECT") onOpen(rel, trigger);
      }
    : undefined;
  return (
    <div className="tm-cell-wrap tm-team" onClick={stopRow}>
      <span className="tm-line">
        <span className="tm-k">直接</span>
        <CountEntry value={view.direct} relation={view.direct > 0 && openRelation ? "DIRECT" : null} subjectLabel={label} triggerKey={triggerKey} onOpen={openRelation} />
        <span className="tm-sep" aria-hidden>·</span>
        <span className="tm-k">间接</span>
        <CountEntry value={view.indirect} relation={view.indirect > 0 && openRelation ? "INDIRECT" : null} subjectLabel={label} triggerKey={triggerKey} onOpen={openRelation} />
      </span>
    </div>
  );
}

/** C1 附加列：团队订单额（只显示，不能点）。 */
export function TeamAmountListCell({
  row,
  lead = false,
}: {
  row: { robot?: boolean; teamStatus?: string; teamStats?: TeamStats | null };
  lead?: boolean;
}) {
  if (row.robot || !row.teamStatus) return <span className="tm-cell-wrap" onClick={stopRow}><span className="rd-weak">—</span></span>;
  if (row.teamStatus === "PENDING") return <span className="tm-cell-wrap" onClick={stopRow}><TeamPending hideIcon align="right" /></span>;
  const stats = teamStatsView(row.teamStats);
  if (stats.total.amountUsdt.value === null) {
    return <span className="tm-cell-wrap" onClick={stopRow}><TeamDash reason={stats.total.amountUsdt.reason} /></span>;
  }
  return (
    <span className="tm-cell-wrap" onClick={stopRow}>
      <TeamAmountText raw={stats.total.amountUsdt.value} lead={lead} />
    </span>
  );
}

/** C1 附加列：直接/间接邀请付费人数和订单额（只显示，不能点）。 */
export function TeamPaidGroupListCell({
  row,
  group,
  leadPaid = false,
}: {
  row: { robot?: boolean; teamStatus?: string; teamStats?: TeamStats | null };
  group: "direct" | "indirect";
  leadPaid?: boolean;
}) {
  if (row.robot || !row.teamStatus) return <span className="tm-cell-wrap" onClick={stopRow}><span className="rd-weak">—</span></span>;
  if (row.teamStatus === "PENDING") return <span className="tm-cell-wrap" onClick={stopRow}><TeamPending hideIcon align="right" /></span>;
  const g = teamStatsView(row.teamStats)[group];
  if (row.teamStatus === "UNAVAILABLE") {
    return <span className="tm-cell-wrap" onClick={stopRow}><TeamDash reason={g.count.reason} /></span>;
  }
  return (
    <div className="tm-cell-wrap tm-two-r" onClick={stopRow}>
      <span className="tm-line tm-line-r">
        <span className="tm-k">付费</span>
        {g.paidCount.value === null ? (
          <TeamDash reason={g.paidCount.reason} />
        ) : (
          <span className={g.paidCount.value === 0 ? "tm-zero" : leadPaid ? "tm-val tm-lead" : "tm-val"}>
            {fmtNum(g.paidCount.value)}
          </span>
        )}
        <span className="tm-k">人</span>
      </span>
      <span className="tm-line tm-line-r">
        {g.amountUsdt.value === null ? <TeamDash reason={g.amountUsdt.reason} /> : <TeamAmountText raw={g.amountUsdt.value} />}
      </span>
    </div>
  );
}

/** C1 附加列：第 1–7 层人数和订单额（只显示，不能点）。 */
export function TeamFirstSevenListCell({
  row,
}: {
  row: { robot?: boolean; teamStatus?: string; teamStats?: TeamStats | null };
}) {
  if (row.robot || !row.teamStatus) return <span className="tm-cell-wrap" onClick={stopRow}><span className="rd-weak">—</span></span>;
  if (row.teamStatus === "PENDING") return <span className="tm-cell-wrap" onClick={stopRow}><TeamPending hideIcon align="right" /></span>;
  const g = teamStatsView(row.teamStats).firstSeven;
  if (row.teamStatus === "UNAVAILABLE") {
    return <span className="tm-cell-wrap" onClick={stopRow}><TeamDash reason={g.count.reason} /></span>;
  }
  return (
    <div className="tm-cell-wrap tm-two-r" onClick={stopRow}>
      <span className="tm-line tm-line-r">
        <span className="tm-k">共</span>
        {g.count.value === null ? (
          <TeamDash reason={g.count.reason} />
        ) : (
          <span className={g.count.value === 0 ? "tm-zero" : "tm-val"}>{fmtNum(g.count.value)}</span>
        )}
        <span className="tm-k">人</span>
      </span>
      <span className="tm-line tm-line-r">
        {g.amountUsdt.value === null ? <TeamDash reason={g.amountUsdt.reason} /> : <TeamAmountText raw={g.amountUsdt.value} />}
      </span>
    </div>
  );
}

/** C1 附加列：本人付费订单额（只显示；即使团队关系异常，独立的本人付款照常显示，PRD 2.1 / probe §3）。 */
export function TeamSelfPaymentListCell({
  row,
}: {
  row: { robot?: boolean; teamStatus?: string; teamStats?: TeamStats | null };
}) {
  if (row.robot || !row.teamStatus) return <span className="tm-cell-wrap" onClick={stopRow}><span className="rd-weak">—</span></span>;
  if (row.teamStatus === "PENDING") return <span className="tm-cell-wrap" onClick={stopRow}><TeamPending hideIcon align="right" /></span>;
  const payment = teamStatsView(row.teamStats).payment;
  if (!payment) return <span className="tm-cell-wrap" onClick={stopRow}><span className="rd-weak">—</span></span>;
  if (payment.status === "UNKNOWN") {
    return (
      <div className="tm-cell-wrap tm-two-r" onClick={stopRow}>
        <span className="tm-paytag is-unknown"><HelpCircle size={13} strokeWidth={1.9} aria-hidden />未知</span>
        <span className="tm-line tm-line-r"><TeamDash reason={payment.reason ?? undefined} /></span>
      </div>
    );
  }
  if (payment.status === "UNPAID") {
    return (
      <div className="tm-cell-wrap tm-two-r" onClick={stopRow}>
        <span className="tm-amt tm-zero">0.00</span>
        <span className="tm-sub-text">未付费</span>
      </div>
    );
  }
  return (
    <div className="tm-cell-wrap tm-two-r" onClick={stopRow}>
      <span className="tm-line tm-line-r">
        {payment.amountUsdt.value === null ? (
          <TeamDash reason={payment.amountUsdt.reason} />
        ) : (
          <TeamAmountText raw={payment.amountUsdt.value} />
        )}
      </span>
      <span className="tm-sub-text">
        {payment.orderCount.value === null ? "已付费" : `${fmtNum(payment.orderCount.value)} 单`}
      </span>
    </div>
  );
}

/** 抽屉成员表组格（团队合计 / 直接邀请 / 间接邀请 / 第 1–7 层）：上行「付费 K / 共 N 人」，下行订单额；0 人收成「共 0 人」。 */
export function TeamMemberGroupCell({
  group,
  teamStatus,
  navigable,
  leadCount = false,
  leadPaid = false,
  leadAmount = false,
  align,
}: {
  group: ReturnType<typeof teamStatsView>["total"];
  teamStatus?: string;
  navigable: boolean;
  leadCount?: boolean;
  leadPaid?: boolean;
  leadAmount?: boolean;
  align?: "right";
}) {
  if (teamStatus === "PENDING") return <TeamPending align={align} />;
  if (teamStatus === "UNAVAILABLE") return <TeamDash reason={group.count.reason} />;
  if (group.count.value === null) {
    return navigable ? <TeamDash reason={group.count.reason} /> : <span className="tm-plain-dash">—</span>;
  }
  if (group.count.value === 0) {
    return <span className="tm-zero">共 0 人</span>;
  }
  const right = align === "right";
  const lineClass = right ? "tm-line tm-line-r" : "tm-line";
  return (
    <div className={right ? "tm-team tm-team-r" : "tm-team"}>
      <span className={lineClass}>
        <span className="tm-k">付费</span>
        {!navigable ? (
          <span className="tm-plain-dash">—</span>
        ) : group.paidCount.value === null ? (
          <TeamDash reason={group.paidCount.reason} />
        ) : (
          <span className={group.paidCount.value === 0 ? "tm-zero" : leadPaid ? "tm-val tm-lead" : "tm-val"}>
            {fmtNum(group.paidCount.value)}
          </span>
        )}
        <span className="tm-sep" aria-hidden>/</span>
        <span className="tm-k">共</span>
        <span className={leadCount ? "tm-val tm-lead" : "tm-val"}>{fmtNum(group.count.value)}</span>
        <span className="tm-k">人</span>
      </span>
      <span className={lineClass}>
        {!navigable ? (
          <span className="tm-plain-dash">—</span>
        ) : group.amountUsdt.value === null ? (
          <TeamDash reason={group.amountUsdt.reason} />
        ) : (
          <TeamAmountText raw={group.amountUsdt.value} lead={leadAmount} />
        )}
      </span>
    </div>
  );
}

/** 抽屉成员表「本人付费」格：已付费 / 未付费 / 未知；范围外成员写普通「—」且不给原因（PRD 5.2）。 */
export function TeamMemberPaymentCell({
  payment,
  teamStatus,
  navigable,
}: {
  payment: ReturnType<typeof teamStatsView>["payment"];
  teamStatus?: string;
  navigable: boolean;
}) {
  if (!navigable) return <span className="tm-plain-dash">—</span>;
  if (teamStatus === "PENDING") return <TeamPending hideIcon />;
  if (!payment) return <span className="tm-plain-dash">—</span>;
  if (payment.status === "PAID") {
    return (
      <div className="tm-two">
        <span className="tm-paytag is-paid">
          <CheckCircle2 size={13} strokeWidth={1.9} aria-hidden />
          已付费
        </span>
        <span className="tm-sub-text">
          {payment.amountUsdt.value === null ? (
            <TeamDash reason={payment.amountUsdt.reason} />
          ) : (
            <>
              <span title={`${formatUniformAmount(payment.amountUsdt.value, 2).full} USDT`}>
                {formatUniformAmount(payment.amountUsdt.value, 2).text}
              </span>
              {payment.orderCount.value !== null && ` · ${fmtNum(payment.orderCount.value)} 单`}
            </>
          )}
        </span>
      </div>
    );
  }
  if (payment.status === "UNPAID") {
    return (
      <div className="tm-two">
        <span className="tm-paytag is-unpaid">未付费</span>
        <span className="tm-sub-text tm-zero">0.00 · 0 单</span>
      </div>
    );
  }
  return (
    <div className="tm-two">
      <span className="tm-paytag is-unknown">
        <HelpCircle size={13} strokeWidth={1.9} aria-hidden />
        未知
      </span>
      <span className="tm-sub-text">
        <TeamDash reason={payment.reason ?? undefined} />
      </span>
    </div>
  );
}

/** 抽屉成员表「首次付款时间」格：业务墙钟短格式 / 无（说明）/ 未知（说明）；范围外写普通「—」。 */
export function TeamMemberFirstPaidCell({
  payment,
  teamStatus,
  navigable,
}: {
  payment: ReturnType<typeof teamStatsView>["payment"];
  teamStatus?: string;
  navigable: boolean;
}) {
  if (!navigable) return <span className="tm-plain-dash">—</span>;
  if (teamStatus === "PENDING") return <TeamPending hideIcon />;
  if (!payment) return <span className="tm-plain-dash">—</span>;
  const first = payment.firstPaidAt;
  if (first.time) {
    return (
      <time className="rd-list-time" dateTime={first.time.iso || undefined} title={first.time.full}>
        {first.time.short}
      </time>
    );
  }
  if (first.label === "无") {
    return <TeamDash text="无" reason={first.reason ?? "这位成员当前没有有效付款订单，没有首次付款时间。"} tone="muted" />;
  }
  return <TeamDash text="未知" reason={first.reason ?? "这位成员的付款记录暂时无法确认，首次付款时间暂不显示。"} tone="warn" />;
}

/** 抽屉成员表「邀请人」格：按邀请人自身的 navigable 与目标页权限决定链接，独立于成员本人（PRD 2.1）。 */
export function TeamMemberInviterCell({
  inviter,
  href,
  onOpenCustomer,
  onNavigate,
}: {
  inviter?: MemberInviter;
  href?: string | null;
  onOpenCustomer?: (customerId: string) => void;
  onNavigate?: () => void;
}) {
  if (!inviter) return <span className="tm-plain-dash">—</span>;
  if (inviter.state === "NONE") return <span className="tm-zero">没有邀请人</span>;
  if (inviter.state === "UNKNOWN") {
    return (
      <span className="c1-inviter-warn">
        <TriangleAlert size={13} strokeWidth={2} aria-hidden />
        无法确认
      </span>
    );
  }
  if (inviter.state === "DELETED") {
    return (
      <span className="tm-two">
        <span className="tm-mono tm-zero">{inviter.userNo}</span>
        <span className="tm-sub-text">已删除</span>
      </span>
    );
  }
  if (inviter.state !== "PRESENT") return <span className="tm-plain-dash">—</span>;
  const name = operatorNicknameText(inviter.nickname ?? "");
  const who = name ? `${name} ${inviter.userNo}` : inviter.userNo;
  if (inviter.navigable && inviter.customerId != null && onOpenCustomer) {
    return (
      <button
        type="button"
        className="c1-inviter-link tm-inviter-btn"
        aria-label={`邀请人 ${who}，打开资料`}
        title={`${who} · 点开看资料`}
        onClick={() => onOpenCustomer(String(inviter.customerId))}
      >
        <span className="c1-inviter-main">{name || <span data-mono="">{inviter.userNo}</span>}</span>
        {name && <span className="c1-inviter-sub" data-mono="">{inviter.userNo}</span>}
      </button>
    );
  }
  if (inviter.navigable && href) {
    return (
      <Link
        className="c1-inviter-link"
        href={href}
        prefetch={false}
        aria-label={`邀请人 ${who}，打开资料`}
        title={`${who} · 点开看资料`}
        onClick={onNavigate}
      >
        <span className="c1-inviter-main">{name || <span data-mono="">{inviter.userNo}</span>}</span>
        {name && <span className="c1-inviter-sub" data-mono="">{inviter.userNo}</span>}
      </Link>
    );
  }
  const body = (
    <span className="c1-inviter-text" title={!inviter.navigable ? `${who} · ${INVITER_SCOPE_NOTE}` : who}>
      <span className="c1-inviter-main">{name || <span data-mono="">{inviter.userNo}</span>}</span>
      {name && <span className="c1-inviter-sub" data-mono="">{inviter.userNo}</span>}
    </span>
  );
  if (!inviter.navigable) {
    return (
      <span className="tm-dash-wrap" onClick={stopRow} onKeyDown={stopRow}>
        <Explain label={`邀请人 ${who}`} content={`${who} · ${INVITER_SCOPE_NOTE}`}>{body}</Explain>
      </span>
    );
  }
  return body;
}

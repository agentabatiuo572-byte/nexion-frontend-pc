"use client";

/**
 * 学习课程「单课奖励范围」（B154）：统计格、待处理行、编辑抽屉、确认框内容、超出课程清单和课程抽屉里的提示条。
 * 这里只管样子和文字（画板 b154-reward-range-pc/boards 01～05）；状态由页面（i6-i18n）按 PLAN v3.2 §3c、§3d 推出来传进来，
 * 两条写路径和恢复在 lib/admin/i6-reward-range-commands.ts。
 */
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CalendarClock, CircleSlash, Clock3, FilePen, ListChecks, LockKeyhole, LockKeyholeOpen, TriangleAlert, Zap } from "lucide-react";
import { Button, Cell, Change, Decision, Drawer, Fact, Facts, Field, InlineRetry, Notice, NumberInput, Stat, StatusTag, Table, Td, Th, Tr, type ListBandItem } from "@/app/components/rd";
import { TechInfo } from "../recovery-panel";
import { rejectedTag, VerifiedReleaseButton } from "../verified-release";
import { RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { RETRY_REJECTED_NEXT, RETRY_REJECTED_TEXT } from "@/lib/admin/retry-rejected";
import { amountDisplay } from "@/lib/format";

export type RangeValue = { min: string; max: string };
/** 统计格上的状态（01 ①～⑦）。rejected：按原操作重试被后端明确拒绝，等核实后解除（OP-93 第 8 条）。 */
export type RangeCardState =
  | { kind: "readonly" }
  /** blockedReason：服务端告知的待批锁、页面数据是旧的时「调整」不可用的原因（F03、F17）。 */
  | { kind: "editable"; blockedReason?: string }
  /** submitted：只收到建单回执、按原号还没读到票（F04）。 */
  /** readonly：没有调奖权、能读到待批单的人只看状态和拟改范围，不给「调整」（F18、OP-63）。 */
  | { kind: "pending"; to: RangeValue; submitted?: boolean; readonly?: boolean }
  | { kind: "legacy" }
  | { kind: "unknown-direct"; to: RangeValue; rejected?: boolean }
  | { kind: "expired-direct"; to: RangeValue; rejected?: boolean }
  | { kind: "unknown-proposal"; to: RangeValue; queried: boolean; rejected?: boolean; expired?: boolean }
  | { kind: "readback-failed" }
  /** 范围数据异常（不是缺版本号的旧后端）：按读取失败显示，有调整权时「调整」不可用（ST-37、OP-128）。 */
  | { kind: "read-failed"; canAdjust: boolean };
/** 待处理面板里范围的一行（01 A～E-2、回执；04 ⑦）。 */
export type RangeRow =
  /** at：行里的提交时间，页面传 ListTime（悬停看完整时间，TX-26）；旧回执只有格式化文字时传文字。 */
  | { kind: "pending"; from: RangeValue; to: RangeValue; at: ReactNode; mine?: boolean; submitted?: boolean }
  | { kind: "unknown-direct"; from: RangeValue; to: RangeValue; at: ReactNode; commandKey: string; rejected?: boolean }
  | { kind: "expired-direct"; from: RangeValue; to: RangeValue; at: ReactNode; commandKey: string; rejected?: boolean }
  /** expired：过了 24 小时不能再重发；releasable：过期后按原号明确查无，可以核实后解除（OP-153）。 */
  | { kind: "unknown-proposal"; from: RangeValue; to: RangeValue; at: ReactNode; commandKey: string; queried: boolean; rejected?: boolean; expired?: boolean; releasable?: boolean }
  | { kind: "receipt"; status: "rejected" | "withdrawn" | "review-rejected" | "expired"; from: RangeValue; to: RangeValue; at: ReactNode; note: string }
  /** missing：从清单打开的课已不在课程列表里（F05），说明写在这一行，不只靠会消失的提示条。 */
  | { kind: "draft-kept"; from: RangeValue; to: RangeValue; at: ReactNode; outside: number; missing?: string };
export type OutsideCourse = { courseId: string; title: string; version: string; rewardNex: string };
/** 抽屉里的提示（02 ⑥⑦、04 ①-2 ② ⑧、05 ②～④）。 */
export type RangeDrawerNotice =
  | { kind: "no-proposal-permission" }
  /** covered：确认框叠在上面、已写了锁的原因，抽屉里不再重复，但提交照样禁用。 */
  | { kind: "locked"; unverified?: boolean; covered?: boolean }
  | { kind: "outside"; courses: OutsideCourse[] }
  | { kind: "outside-missing" }
  | { kind: "returned-unchanged"; current: RangeValue }
  | { kind: "rebuilt"; opened: RangeValue; latest: RangeValue; kept: "max" | "min" | "both" };
export type RangeDirection = "same" | "tighten" | "widen" | "mixed";
export type RangeDraft = { min: string; max: string; touched: boolean; notices: RangeDrawerNotice[] };
export type RewardRangeView = { card: RangeCardState; rows: RangeRow[] };

/** 服务端说范围被锁、却不知道是哪张单：有审批查看权时出口是待处理面板的「刷新审批进度」（重读队列后核对锁），没有时只能请人核对。 */
export const rangeLockUnverifiedText = (canReadA2: boolean) => canReadA2 ? "可能还有一张范围审批在等，点「刷新审批进度」核对。" : "可能还有一张范围审批在等，请有审批查看权限的人核对进度。";
export const RANGE_NAME = "单课奖励范围";
export const RANGE_DIRECT_ACTION = "调整单课奖励范围";
export const RANGE_PROPOSAL_ACTION = "放宽单课奖励范围";
const APPROVER = "另一位超级管理员";
/** 系统上限：12 位整数、6 位小数（PLAN §3c #11）。 */
export const RANGE_MAX_TEXT = "999999999999.999999";
/** 两个框按最长合法值（12 位整数、千分位、6 位小数，共 23 个字）定宽，所有状态同宽（V08、decisions-boards-5 #4）。 */
const RANGE_INPUT_WIDTH = { width: "calc(23ch + 56px)" };
/** 只在范围这条命令里换说法（PLAN §3c #10）；课程草稿冲突的原中文不动。 */
export const RANGE_CONFLICT_TEXT = "单课奖励范围刚被别人改过，这次没有修改。加载最新后再核对。";
/** 放宽申请结果未知、直接修改结果未知时框里的提示（03 ⑤⑥），由共用确认框的结果未知分支显示。 */
export const RANGE_RETRY_CONFLICT_TEXT = "单课奖励范围已变化，按原操作重试被拒绝。请核对原操作的结果，再到「待处理的课程操作」点「核实后解除」。";
export const RANGE_UNKNOWN_DIRECT_TEXT = "没收到结果，不确定改了没有。点「按原操作重试」会原样再发一次，不会改两次。";
/** 直接修改按原操作重发后结果仍未知（OP-93、OP-95 乙档）：说清这次已发出、还没确认、下一步，行面不和点之前一样。 */
export const rangeRetryUnknownText = (canReadA2: boolean) => `已按原操作重发，结果还是没确认。可以再点「按原操作重试」，不会改两次${canReadA2 ? "；也可以到操作记录与审批核对" : ""}。`;
/** 收到建单回执、按原号还没读到票时框里的提示（F04）：不说「不确定建了没有」。 */
export const RANGE_SUBMITTED_UNREAD_TEXT = "已提交，审批状态还没查到。点「查询原操作」看状态，不会建第二张单。";
export const RANGE_UNKNOWN_PROPOSAL_TEXT = "没收到结果，不确定审批单建了没有。先点「查询原操作」；没查到再点「按原操作重试」，不会建第二张单。";
/** 结果未知、按原操作重试时理由框下的一句（V02）：重发的事已在提示条里说过，这里只说理由。 */
export const RANGE_RETRY_REASON_TEXT = "理由沿用原操作。";

/** 精确十进制比较：最多 6 位小数，按字符串放大成整数比，不经 Number（PLAN §3d #11）。 */
const SCALE = 6;
const scaled = (value: string) => {
  const [whole, fraction = ""] = value.trim().split(".");
  return BigInt(whole || "0") * BigInt(`1${"0".repeat(SCALE)}`) + BigInt((fraction + "0".repeat(SCALE)).slice(0, SCALE) || "0");
};
const DECIMAL = /^\d+(\.\d+)?$/;
const cmp = (a: string, b: string) => { const x = scaled(a); const y = scaled(b); return x === y ? 0 : x < y ? -1 : 1; };
export const rangeText = (range: RangeValue) => `${amountDisplay(range.min)}–${amountDisplay(range.max)}`;

/** 填错的提示（02 ⑤）。范围只写在两个框下面一处，错误顶替它（VS-103）。 */
export function rangeProblems(draft: Pick<RangeDraft, "min" | "max">) {
  const one = (value: string, side: "下限" | "上限") => {
    const text = value.trim();
    if (!text) return `请输入${side}`;
    if (!DECIMAL.test(text)) return `${side}要填数字`;
    if ((text.split(".")[1] ?? "").length > SCALE) return "最多 6 位小数";
    if (cmp(text, "0") <= 0) return `${side}要大于 0`;
    if (cmp(text, RANGE_MAX_TEXT) > 0) return `${side}最多填 ${amountDisplay(RANGE_MAX_TEXT)}`;
    return undefined;
  };
  const min = one(draft.min, "下限");
  const max = one(draft.max, "上限");
  const order = !min && !max && cmp(draft.max.trim(), draft.min.trim()) < 0 ? "上限不能小于下限" : undefined;
  return { min, max, order, any: !!(min || max || order) };
}

/** 按改后的值判方向：任一边放宽就要审批（OP-39）。 */
export function rangeDirection(current: RangeValue, next: Pick<RangeDraft, "min" | "max">): RangeDirection {
  const low = cmp(next.min.trim(), current.min);
  const high = cmp(next.max.trim(), current.max);
  const widen = low < 0 || high > 0;
  const tighten = low > 0 || high < 0;
  return widen && tighten ? "mixed" : widen ? "widen" : tighten ? "tighten" : "same";
}
const sideTag = (current: string, next: string, side: "min" | "max") => {
  if (!DECIMAL.test(next.trim()) || cmp(next.trim(), current) === 0) return null;
  const looser = side === "min" ? cmp(next.trim(), current) < 0 : cmp(next.trim(), current) > 0;
  return looser
    ? <StatusTag tone="warn" icon={LockKeyholeOpen}>放宽</StatusTag>
    : <StatusTag tone="neutral" icon={LockKeyhole}>收紧</StatusTag>;
};

/* ============ 统计格（01 ①～⑦） ============ */
const CARD_EXPLAIN = (
  <dl className="rd-pop-rows">
    <dt>这是什么</dt><dd>每门课学完发的 UVT 都要在这个范围里</dd>
    <dt>怎么生效</dt><dd>只收紧立即生效；任一边放宽需另一位超级管理员批准</dd>
    <dt>收紧时</dt><dd>有课超出新范围时不生效，并列出这些课</dd>
    <dt>已发出的奖励</dt><dd>不受影响</dd>
    <dt>显示位置</dt><dd>用户看不到，只限制课程能填的奖励</dd>
  </dl>
);
function RangeRetryButton({ onRetry }: { onRetry: () => Promise<unknown> | void }) {
  const [retrying, setRetrying] = useState(false);
  const retry = () => { setRetrying(true); void Promise.resolve(onRetry()).finally(() => setRetrying(false)); };
  return <InlineRetry onRetry={retry} retrying={retrying} />;
}

export function rewardRangeBandItem({ range, card, canReadA2, onAdjust, onRetry }: {
  range: RangeValue; card: RangeCardState; canReadA2: boolean; onAdjust: () => void; onRetry: () => Promise<unknown> | void;
}): ListBandItem {
  const adjust = (reason?: string) => <Button size="sm" aria-label="调整单课奖励范围" disabledReason={reason} onClick={onAdjust}>调整</Button>;
  const rejected = (verb: "改成" | "放宽到", to: RangeValue) => <>{rejectedTag()}<span>{verb} {rangeText(to)} UVT</span>{adjust(RETRY_REJECTED_TEXT)}</>;
  const failed = card.kind === "read-failed" || card.kind === "readback-failed" && range.min === "—";
  const line = (() => {
    switch (card.kind) {
      case "readonly": return null;
      case "editable": return <>{card.blockedReason && <span>{card.blockedReason}</span>}{adjust(card.blockedReason)}</>;
      case "pending": return card.submitted
        ? <><StatusTag tone="neutral">已提交，状态未查到</StatusTag><span>放宽到 {rangeText(card.to)} UVT</span>{!card.readonly && adjust("申请已提交，审批状态还没查到；先在上方「待处理的课程操作」点「查询原操作」。")}</>
        : <><StatusTag tone="warn" icon={Clock3}>待审批</StatusTag><span>放宽到 {rangeText(card.to)} UVT</span>{!card.readonly && adjust("在等审批，批准、驳回或撤回后才能改。")}</>;
      case "legacy": return <><span>暂不支持调整</span>{adjust("当前版本暂不支持调整范围，请联系值班人员。")}</>;
      case "unknown-direct": return card.rejected ? rejected("改成", card.to) : <><StatusTag tone="warn" icon={TriangleAlert}>结果未知</StatusTag><span>改成 {rangeText(card.to)} UVT</span>{adjust("上次修改结果未知，到上方「待处理的课程操作」点「按原操作重试」。")}</>;
      case "expired-direct": return card.rejected ? rejected("改成", card.to) : <><StatusTag tone="warn" icon={TriangleAlert}>已超过 24 小时</StatusTag><span>改成 {rangeText(card.to)} UVT</span>{adjust(canReadA2 ? RETRY_EXPIRED_TEXT : "已超过 24 小时，不能再重试，请有审批查看权限的人核对。")}</>;
      case "unknown-proposal": return card.rejected ? rejected("放宽到", card.to) : <><StatusTag tone="warn" icon={TriangleAlert}>{card.expired ? "已超过 24 小时" : "结果未知"}</StatusTag><span>放宽到 {rangeText(card.to)} UVT</span>{adjust(card.expired ? (canReadA2 ? RETRY_EXPIRED_TEXT : "已超过 24 小时，不能再重试，请有审批查看权限的人核对。") : card.queried
        ? "刚才没查到原审批单，到上方「待处理的课程操作」点「查询原操作」或「按原操作重试」。"
        : "上次提交结果未知，到上方「待处理的课程操作」点「查询原操作」。")}</>;
      case "readback-failed": return <><span>已改好，最新数据没加载出来</span><RangeRetryButton onRetry={onRetry} /></>;
      case "read-failed": return <><span>范围没加载出来</span><RangeRetryButton onRetry={onRetry} />{card.canAdjust && adjust("刷新页面后再试")}</>;
    }
  })();
  return {
    key: "reward-range",
    label: RANGE_NAME,
    dot: failed ? "warn" : "neutral",
    value: failed ? "—" : rangeText(range),
    unit: failed ? undefined : "UVT",
    explain: { label: `${RANGE_NAME}的口径`, content: CARD_EXPLAIN },
    sub: line ? <span className="i6-range-line">{line}</span> : undefined,
  };
}

export function RewardRangeStat({ range, card, canReadA2, onAdjust, onRetry }: {
  range: RangeValue; card: RangeCardState; canReadA2: boolean; onAdjust: () => void; onRetry: () => Promise<unknown> | void;
}) {
  const [retrying, setRetrying] = useState(false);
  // 只重读概览（ST-35）；重读期间「重试中…」，不重复发。
  const retry = () => { setRetrying(true); void Promise.resolve(onRetry()).finally(() => setRetrying(false)); };
  const adjust = (reason?: string) => <Button size="sm" aria-label="调整单课奖励范围" disabledReason={reason} onClick={onAdjust}>调整</Button>;
  const rejected = (verb: "改成" | "放宽到", to: RangeValue) => <>{rejectedTag()}<span>{verb} {rangeText(to)} UVT</span>{adjust(RETRY_REJECTED_TEXT)}</>;
  const failed = card.kind === "read-failed" || card.kind === "readback-failed" && range.min === "—";
  const line = (() => {
    switch (card.kind) {
      case "readonly": return null;
      case "editable": return <>{card.blockedReason && <span>{card.blockedReason}</span>}{adjust(card.blockedReason)}</>;
      case "pending": return card.submitted
        ? <><StatusTag tone="neutral">已提交，状态未查到</StatusTag><span>放宽到 {rangeText(card.to)} UVT</span>{!card.readonly && adjust("申请已提交，审批状态还没查到；先在上方「待处理的课程操作」点「查询原操作」。")}</>
        : <><StatusTag tone="warn" icon={Clock3}>待审批</StatusTag><span>放宽到 {rangeText(card.to)} UVT</span>{!card.readonly && adjust("在等审批，批准、驳回或撤回后才能改。")}</>;
      case "legacy": return <><span>暂不支持调整</span>{adjust("当前版本暂不支持调整范围，请联系值班人员。")}</>;
      case "unknown-direct": return card.rejected ? rejected("改成", card.to) : <><StatusTag tone="warn" icon={TriangleAlert}>结果未知</StatusTag><span>改成 {rangeText(card.to)} UVT</span>{adjust("上次修改结果未知，到上方「待处理的课程操作」点「按原操作重试」。")}</>;
      case "expired-direct": return card.rejected ? rejected("改成", card.to) : <><StatusTag tone="warn" icon={TriangleAlert}>已超过 24 小时</StatusTag><span>改成 {rangeText(card.to)} UVT</span>{adjust(canReadA2 ? RETRY_EXPIRED_TEXT : "已超过 24 小时，不能再重试，请有审批查看权限的人核对。")}</>;
      case "unknown-proposal": return card.rejected ? rejected("放宽到", card.to) : <><StatusTag tone="warn" icon={TriangleAlert}>{card.expired ? "已超过 24 小时" : "结果未知"}</StatusTag><span>放宽到 {rangeText(card.to)} UVT</span>{adjust(card.expired ? (canReadA2 ? RETRY_EXPIRED_TEXT : "已超过 24 小时，不能再重试，请有审批查看权限的人核对。") : card.queried
        ? "刚才没查到原审批单，到上方「待处理的课程操作」点「查询原操作」或「按原操作重试」。"
        : "上次提交结果未知，到上方「待处理的课程操作」点「查询原操作」。")}</>;
      case "readback-failed": return <><span>已改好，最新数据没加载出来</span><InlineRetry onRetry={retry} retrying={retrying} /></>;
      case "read-failed": return <><span>范围没加载出来</span><InlineRetry onRetry={retry} retrying={retrying} />{card.canAdjust && adjust("刷新页面后再试")}</>;
    }
  })();
  return (
    <Stat tone="role-4" icon={ListChecks} label={RANGE_NAME} value={failed ? "—" : rangeText(range)} unit={failed ? undefined : "UVT"} explain={CARD_EXPLAIN}
      sub={line ? <span className="i6-range-line">{line}</span> : undefined} />
  );
}

/* ============ 待处理面板里的行（01 A～E-2、回执；04 ⑦） ============ */
const RECEIPT: Record<"rejected" | "withdrawn" | "review-rejected" | "expired", string> = { rejected: "已驳回", withdrawn: "已撤回", "review-rejected": "已驳回", expired: "已过期" };
/** 直接修改被拒绝后去核实原操作结果的地方：操作记录（直接修改不能查原操作，OP-95 乙档）。 */
const RECORDS_HREF = "/platform/audit?domain=I&tab=records";
/** 这一行要不要把面板图标底换成橙黄：结果未知、超过 24 小时才算（V06）。 */
export const rangeRowNeedsAttention = (row: RangeRow) => ["unknown-direct", "expired-direct", "unknown-proposal"].includes(row.kind);
export function rangePendingRows(rows: RangeRow[], { canReadA2, auditHref, busy, retryBlocked, directRetryError, onQuery, onRetry, onRelease, onReadjust, onDismiss, onContinue, onDiscard }: {
  canReadA2: boolean; auditHref: string; busy: boolean; retryBlocked?: string; directRetryError?: string;
  onQuery: (row: RangeRow) => void; onRetry: (row: RangeRow) => void; onRelease: (row: RangeRow) => void; onReadjust: (row: RangeRow) => void; onDismiss: (row: RangeRow) => void;
  onContinue: (row: RangeRow) => void; onDiscard: (row: RangeRow) => void;
}): ReactNode[] {
  const auditLink = <Link className="rd-link" href={auditHref} prefetch={false}>去操作记录与审批 →</Link>;
  return rows.map((row, index) => {
    const key = `range-${row.kind}-${index}`;
    const change = (ended?: boolean) => <span className="i6-pending-change" data-ended={ended ? "" : undefined}><Change from={rangeText(row.from)} to={`${rangeText(row.to)} UVT`} /></span>;
    // 按原操作重试被明确拒绝：不再重试，核实原操作的结果后人工解除（OP-93 第 8 条）；放宽仍可查原审批单。和课程行同一个样子。
    if ((row.kind === "unknown-direct" || row.kind === "expired-direct" || row.kind === "unknown-proposal") && row.rejected) return <li key={key} role="status">
      {rejectedTag()}
      <span className="i6-pending-what">{row.kind === "unknown-proposal" ? RANGE_PROPOSAL_ACTION : RANGE_DIRECT_ACTION}</span>
      {change()}
      <span className="i6-pending-at">{row.at} 提交</span>
      <span className="i6-pending-act">
        {row.kind === "unknown-proposal" ? <Button size="sm" disabled={busy} onClick={() => onQuery(row)}>查询原操作</Button>
          : canReadA2 && <Link className="rd-link" href={RECORDS_HREF} prefetch={false}>去操作记录与审批 →</Link>}
        <VerifiedReleaseButton disabled={busy} onClick={() => onRelease(row)} />
      </span>
      <span className="i6-pending-note">{row.kind !== "unknown-proposal" && directRetryError && `${directRetryError} `}{RETRY_REJECTED_NEXT} <TechInfo commandKey={row.commandKey} /></span>
    </li>;
    switch (row.kind) {
      case "pending": return row.submitted ? <li key={key} role="status">
        <StatusTag tone="neutral">已提交，状态未查到</StatusTag>
        <span className="i6-pending-what">{RANGE_PROPOSAL_ACTION}</span>
        {change()}
        <span className="i6-pending-at">{row.at} 提交</span>
        <span className="i6-pending-act"><Button size="sm" disabled={busy} onClick={() => onQuery(row)}>查询原操作</Button></span>
      </li> : <li key={key}>
        <StatusTag tone="warn" icon={Clock3} explain="等另一位超级管理员在「操作记录与审批」批准；批准前不生效。">待审批</StatusTag>
        <span className="i6-pending-what">{RANGE_PROPOSAL_ACTION}{row.mine && !canReadA2 ? <small>你发起的</small> : null}</span>
        {change()}
        <span className="i6-pending-at">{row.at} 提交</span>
        <span className="i6-pending-act">{canReadA2 ? auditLink : <Button size="sm" disabled={busy} onClick={() => onQuery(row)}>查询原操作</Button>}</span>
      </li>;
      case "unknown-direct": return <li key={key} role="status">
        <StatusTag tone="warn" icon={TriangleAlert}>结果未知</StatusTag>
        <span className="i6-pending-what">{RANGE_DIRECT_ACTION}</span>
        {change()}
        <span className="i6-pending-at">{row.at} 提交</span>
        <span className="i6-pending-act"><Button size="sm" loading={busy} loadingText="提交中…" disabledReason={busy ? undefined : retryBlocked} onClick={() => onRetry(row)}>按原操作重试</Button></span>
        <span className="i6-pending-note">{(busy ? undefined : retryBlocked) ?? directRetryError ?? RANGE_UNKNOWN_DIRECT_TEXT} <TechInfo commandKey={row.commandKey} /></span>
      </li>;
      case "expired-direct": return <li key={key} role="status">
        <StatusTag tone="warn" icon={TriangleAlert}>已超过 24 小时</StatusTag>
        <span className="i6-pending-what">{RANGE_DIRECT_ACTION}</span>
        {change()}
        <span className="i6-pending-at">{row.at} 提交</span>
        <span className="i6-pending-act">{canReadA2 ? auditLink : null}</span>
        <span className="i6-pending-note">{canReadA2 ? RETRY_EXPIRED_TEXT : "已超过 24 小时，不能再重试，请有审批查看权限的人核对。"} <TechInfo commandKey={row.commandKey} /></span>
      </li>;
      case "unknown-proposal": return <li key={key} role="status">
        <StatusTag tone="warn" icon={TriangleAlert}>{row.expired ? "已超过 24 小时" : "结果未知"}</StatusTag>
        <span className="i6-pending-what">{RANGE_PROPOSAL_ACTION}</span>
        {change()}
        <span className="i6-pending-at">{row.at} 提交</span>
        <span className="i6-pending-act">
          <Button size="sm" disabled={busy} onClick={() => onQuery(row)}>查询原操作</Button>
          {/* 过期后不能再原样重发；过期且按原号明确查无才给核实后解除（OP-96、OP-153）。课程行同一个按钮。 */}
          {row.releasable ? <VerifiedReleaseButton disabled={busy} onClick={() => onRelease(row)} />
            : !row.expired && <Button size="sm" disabled={busy && row.queried} disabledReason={retryBlocked ?? (row.queried ? undefined : "先查询原操作")} onClick={() => onRetry(row)}>按原操作重试</Button>}
        </span>
        <span className="i6-pending-note">{row.releasable ? "已超过 24 小时，按原操作编号没有查到审批单。核实后可以解除这条记录。" : row.expired ? (canReadA2 ? RETRY_EXPIRED_TEXT : "已超过 24 小时，不能再重试，请有审批查看权限的人核对。") : row.queried
          ? "刚才没查到原审批单，记录保留。点「按原操作重试」按原内容再提交一次，不会建第二张单。"
          : "没收到结果，不确定审批单建了没有。先点「查询原操作」；没查到再点「按原操作重试」，不会建第二张单。"} <TechInfo commandKey={row.commandKey} /></span>
      </li>;
      case "receipt": return <li key={key}>
        <StatusTag tone="done" icon={CircleSlash}>{RECEIPT[row.status]}</StatusTag>
        <span className="i6-pending-what">{RANGE_PROPOSAL_ACTION}</span>
        {change(true)}
        <span className="i6-pending-at">{row.at} 处理</span>
        <span className="i6-pending-act">
          {row.status !== "expired" && <Button size="sm" onClick={() => onReadjust(row)}>重新调整</Button>}
          <Button size="sm" variant="ghost" onClick={() => onDismiss(row)}>知道了</Button>
        </span>
        <span className="i6-pending-note">{row.note}</span>
      </li>;
      case "draft-kept": return <li key={key}>
        <StatusTag tone="neutral" icon={FilePen}>草稿已保留</StatusTag>
        <span className="i6-pending-what">{RANGE_DIRECT_ACTION}</span>
        {change()}
        <span className="i6-pending-at">{row.at} 保留</span>
        <span className="i6-pending-act">
          <Button size="sm" onClick={() => onContinue(row)}>继续修改</Button>
          <Button size="sm" variant="ghost" onClick={() => onDiscard(row)}>放弃这份草稿</Button>
        </span>
        <span className="i6-pending-note">{row.missing ? `「${row.missing}」已不在课程列表里。点「继续修改」重新加载范围并核对。` : `有 ${row.outside} 门课超出新范围。处理完点「继续修改」，会重新加载范围再核对。`}</span>
      </li>;
    }
  });
}

/* ============ 编辑抽屉（02、04 ①-2 ② ⑧、05 ②～④） ============ */
/** 图标和共用确认框标题下的生效标签一致：立即生效闪电、批准后生效日历（V07）。 */
const effectTag = (direction: RangeDirection) => direction === "tighten"
  ? <StatusTag tone="progress" icon={Zap} filled>立即生效</StatusTag>
  : <StatusTag tone="progress" icon={CalendarClock} filled>批准后生效</StatusTag>;
/** 改了会怎样：按画板分两行写，避开最后一行只剩几个字（README「有意分成两行的句子」）。 */
const effectNote = (current: RangeValue, next: RangeValue, direction: RangeDirection) => {
  const to = rangeText(next);
  if (direction === "tighten") return <><p>改成 {to}：之后课程奖励只能填 {to} UVT。</p><p>有课超出时范围不改，会列出这些课。</p></>;
  if (direction === "widen") return <><p>改成 {to}：{APPROVER}批准后，课程奖励可填 {to} UVT。</p><p>批准前还是 {rangeText(current)} UVT。</p></>;
  return <p>改成 {to}：{APPROVER}批准后生效，批准前还是 {rangeText(current)} UVT；批准时再查课程，有课超出就不执行。</p>;
};
/** 冲突重建后的说明（05 ②～④）：改过的一边留着，没改的取最新；没变的一边写「仍为」（decisions-boards-3 F9）。 */
const rebuiltText = (notice: Extract<RangeDrawerNotice, { kind: "rebuilt" }>, draft: RangeDraft, direction: RangeDirection) => {
  if (notice.kept === "both") return <p>你改的下限 {amountDisplay(draft.min.trim())} 和上限 {amountDisplay(draft.max.trim())} 都留着。理由要重新填。</p>;
  const keptSide = notice.kept === "max" ? "上限" : "下限";
  const otherSide = notice.kept === "max" ? "下限" : "上限";
  const kept = amountDisplay((notice.kept === "max" ? draft.max : draft.min).trim());
  const latest = notice.kept === "max" ? notice.latest.min : notice.latest.max;
  const changed = cmp(latest, notice.kept === "max" ? notice.opened.min : notice.opened.max) !== 0;
  const other = changed ? `${otherSide}换成最新的 ${amountDisplay(latest)}` : `${otherSide}仍为 ${amountDisplay(latest)}`;
  return direction === "widen" || direction === "mixed"
    ? <><p>你改的{keptSide} {kept} 留着，{other}。</p><p>现在{keptSide}是放宽，要审批；理由要重新填。</p></>
    : <p>你改的{keptSide} {kept} 留着，{other}。理由要重新填。</p>;
};
export function RewardRangeDrawer({ open, current, draft, canPropose, canReadA2, auditHref, blockedReason, readOnly, retryRange, retrying, onRefreshApprovals, onChange, onClose, onSubmit, onOpenCourse }: {
  open: boolean; current: RangeValue; draft: RangeDraft; blockedReason?: string; readOnly?: boolean; retryRange?: () => void; retrying?: boolean; canPropose: boolean; canReadA2: boolean; auditHref: string;
  /** 没有票号的锁：有审批查看权时就地给「刷新审批进度」，和待处理面板同一个动作。 */
  onRefreshApprovals: () => void;
  onChange: (next: RangeDraft) => void; onClose: () => void; onSubmit: (direction: RangeDirection) => void; onOpenCourse: (course: OutsideCourse) => void;
}) {
  const problems = rangeProblems(draft);
  const show = draft.touched;
  const direction = problems.any ? "same" : rangeDirection(current, draft);
  const next = { min: draft.min.trim(), max: draft.max.trim() };
  const locked = draft.notices.some((notice) => notice.kind === "locked");
  const needsApproval = direction === "widen" || direction === "mixed";
  const primaryReason = blockedReason ?? (problems.any ? (show ? "先改好标出的项" : undefined) : direction === "same" ? "上下限和现在一样，改一个数再提交" : locked ? "先等这张审批结束" : undefined);
  const hideApproval = needsApproval && !canPropose;
  const set = (side: "min" | "max", value: string) => onChange({ ...draft, [side]: value });
  const blur = () => { if (!draft.touched) onChange({ ...draft, touched: true }); };
  const notice = (item: RangeDrawerNotice, index: number) => {
    switch (item.kind) {
      case "no-proposal-permission": return <Notice key={index} tone="neutral">放宽要「提交审批」权限，这个账号没有；只收紧可以直接改。</Notice>;
      // 出口放在句子下面，长句占满整行，不绕着链接折行（VS-105、DT-09）。
      case "locked": return item.covered ? null : <Notice key={index} tone="warn" actionBelow
        action={!canReadA2 ? undefined : item.unverified ? <Button size="sm" onClick={onRefreshApprovals}>刷新审批进度</Button> : <Link className="rd-link" href={auditHref} prefetch={false}>去操作记录与审批 →</Link>}>
        <p>{item.unverified ? rangeLockUnverifiedText(canReadA2) : "在等审批，批准、驳回或撤回后才能改。"}</p>{!item.unverified && !canReadA2 && <p>请有审批查看权限的人核对进度。</p>}
      </Notice>;
      case "outside": {
        const courses = new Set(item.courses.map((course) => course.courseId)).size;
        return <div key={index} className="rd-stack">
          <Notice tone="warn" title={`有 ${courses} 门课超出新范围，这次没有修改`}>先把这些课调进范围再提交：上线课调奖励要审批，草稿直接改。</Notice>
          <OutsideCourses courses={item.courses} onOpen={onOpenCourse} />
        </div>;
      }
      case "outside-missing": return <Notice key={index} tone="warn" title="有课超出新范围，这次没有修改">超出的课程清单没加载出来。点「修改范围」再提交一次，会重新检查超出的课。</Notice>;
      case "returned-unchanged": return <Notice key={index} tone="neutral">已重新加载，范围没被别人改过，还是 {rangeText(item.current)} UVT。核对后再提交，会重新检查课程。</Notice>;
      case "rebuilt": return null;
    }
  };
  const rebuilt = draft.notices.find((item): item is Extract<RangeDrawerNotice, { kind: "rebuilt" }> => item.kind === "rebuilt");
  return (
    <Drawer open={open} onClose={onClose} title={RANGE_DIRECT_ACTION} icon={ListChecks}
      footer={<Decision note={retryRange ? <>{blockedReason} <InlineRetry onRetry={retryRange} retrying={retrying} /></> : blockedReason} others={<Button onClick={onClose}>取消</Button>}
        primary={hideApproval ? undefined : <Button variant="primary" disabledReason={primaryReason} onClick={() => { if (problems.any) { blur(); return; } onSubmit(direction); }}>{needsApproval ? "提交审批" : "修改范围"}</Button>} />}>
      <div className="rd-stack i6-range-form">
        {rebuilt && <Notice tone="warn" title={`范围刚被改成 ${rangeText(rebuilt.latest)} UVT`}>{rebuiltText(rebuilt, draft, direction)}</Notice>}
        <div className="i6-range-fields" onBlur={blur}>
          <Field label="下限" required hint={`现在 ${amountDisplay(current.min)}`} error={show ? problems.min : undefined}>
            {(control) => <span className="i6-range-input"><NumberInput {...control} readOnly={readOnly} unit="UVT" min={0} max={Number(RANGE_MAX_TEXT)} style={RANGE_INPUT_WIDTH} value={draft.min} onChange={(event) => set("min", event.target.value)} />{!problems.min && sideTag(current.min, draft.min, "min")}</span>}
          </Field>
          <Field label="上限" required hint={`现在 ${amountDisplay(current.max)}`} error={show ? problems.max : undefined}>
            {(control) => <span className="i6-range-input"><NumberInput {...control} readOnly={readOnly} unit="UVT" min={0} max={Number(RANGE_MAX_TEXT)} style={RANGE_INPUT_WIDTH} value={draft.max} onChange={(event) => set("max", event.target.value)} />{!problems.max && sideTag(current.max, draft.max, "max")}</span>}
          </Field>
          {show && problems.order ? <p className="rd-form-error" role="alert">{problems.order}</p> : <p className="i6-range-hint">大于 0，上限不小于下限，最多 6 位小数</p>}
        </div>
        {!problems.any && direction !== "same" && <div className="i6-range-diff">
          <div className="i6-range-diff-line">
            <span className="i6-range-diff-now">现在 {rangeText(current)} UVT</span>
            <span aria-hidden>→</span><span className="rd-sr-only">改为</span>
            <span>改后 <b>{rangeText(next)} UVT</b></span>
            {effectTag(direction)}
          </div>
          <div className="i6-range-diff-note">{effectNote(current, next, direction)}</div>
        </div>}
        {draft.notices.map(notice)}
      </div>
    </Drawer>
  );
}

/** 超出新范围的课（04 ①-2）：只列后端给的四样，不推断当前或草稿（PLAN §3d #5）。同一门课同一版本两行时下面写一句（decisions-boards-1 #2）。 */
function OutsideCourses({ courses, onOpen }: { courses: OutsideCourse[]; onOpen: (course: OutsideCourse) => void }) {
  return (
    <Table label="超出新范围的课">
      <thead><tr><Th>课程</Th><Th>版本</Th><Th align="right">奖励（UVT）</Th><Th align="right">操作</Th></tr></thead>
      <tbody>
        {courses.map((course, index) => {
          const twin = courses.filter((other) => other.courseId === course.courseId && other.version === course.version);
          const last = twin.length > 1 && twin[twin.length - 1] === course;
          return [
            <Tr key={`${course.courseId}-${index}`}>
              <Td grow><Cell main={course.title} sub={<span data-mono>{course.courseId}</span>} /></Td>
              <Td><Cell main={course.version} /></Td>
              <Td align="right"><Cell num main={amountDisplay(course.rewardNex)} /></Td>
              <Td align="right" data-fit=""><Button size="sm" onClick={() => onOpen(course)}>打开课程</Button></Td>
            </Tr>,
            last ? <Tr key={`${course.courseId}-${index}-twin`}><Td colSpan={4}><span className="i6-range-twin">同一版本列了两个奖励，打开课程核对</span></Td></Tr> : null,
          ];
        })}
      </tbody>
    </Table>
  );
}

/* ============ 确认框（03、04 ①-1、05 ①） ============ */
/** 确认框的内容；run 和提交结果的提示在页面里接（PATCH reward-range 或 A2 提案 i7_course_reward_range_adjust）。 */
export function rewardRangeConfirmContent(current: RangeValue, next: RangeValue, direction: RangeDirection) {
  const approval = direction === "widen" || direction === "mixed";
  const to = rangeText(next);
  return {
    action: approval ? RANGE_PROPOSAL_ACTION : RANGE_DIRECT_ACTION,
    title: approval ? `提交审批：${RANGE_PROPOSAL_ACTION}` : RANGE_DIRECT_ACTION,
    effect: approval
      ? <StatusTag tone="progress" filled explain="另一位超级管理员在「操作记录与审批」批准后才改。">批准后生效</StatusTag>
      : <StatusTag tone="progress" filled>立即生效</StatusTag>,
    impact: approval ? (direction === "mixed" ? `批准后课程奖励只能填 ${to} UVT。` : `批准后课程奖励可填 ${to} UVT。`) : `之后课程奖励只能填 ${to} UVT。`,
    facts: <Facts>
      <Fact k={RANGE_NAME} unit="UVT"><Change from={rangeText(current)} to={to} /></Fact>
      {approval ? <>
        <Fact k="谁来批">另一位超级管理员（需有审批批准和课程调奖权限）</Fact>
        <Fact k="批准前">还是 {rangeText(current)} UVT</Fact>
        {direction === "mixed" && <Fact k="批准时">再查一次课程，有课不在 {to} UVT 里就不执行</Fact>}
      </> : <Fact k="有课超出时">范围不改，列出这些课</Fact>}
      <Fact k="已发出的奖励">不受影响</Fact>
    </Facts>,
    confirmLabel: approval ? "提交审批" : "确认修改",
    reasonPlaceholder: "写清调整原因和依据",
  };
}
/** 收紧被超出课程拦下时框里的提示（04 ①-1）：框不关，「查看课程」回到抽屉看清单。清单没读到时不写门数（04 ②）。 */
export const rangeOutsideBlocked = (courses: number | undefined, onView: () => void) => (
  <span className="rd-toolbar"><span><b>{courses === undefined ? "有课超出新范围，这次没有修改" : <>有 {courses} 门课超出新范围，这次没有修改</>}</b><br />点「查看课程」回到抽屉看是哪几门。</span><Button size="sm" onClick={onView}>查看课程</Button></span>
);
/** 去掉首尾空格后超过 200 字：框下写多了几字、确认不可用，框里的字不删（决定 8，03 ⑦-2）。后端按去空格后的长度算。 */
export const rangeReasonProblem = (reason: string) => {
  const over = reason.trim().length - 200;
  return over > 0 ? `理由多了 ${over} 字（中间的空格也算）` : undefined;
};

/* ============ 课程「详情与版本」抽屉里的范围提示条（04 ③～⑥） ============ */
export type RangeCourseNotice =
  | { kind: "online"; reward: string; next: RangeValue; canAct: boolean }
  | { kind: "draft"; reward: string; next: RangeValue; canAct: boolean }
  | { kind: "version-draft"; version: string; reward: string; next: RangeValue; canAct: boolean }
  | { kind: "changed-draft"; version: string; reward: string; next: RangeValue; canEdit: boolean }
  | { kind: "unmatched" }
  | { kind: "moved"; version: string; reward: string; listed: string; next: RangeValue }
  /** 清单之后这门课变了、仍不在新范围里（F05）：按现在的内容处理，底栏照常给编辑或调奖励。 */
  | { kind: "changed"; version: string; reward: string; listed: string; next: RangeValue };
export function RangeCourseNoticeBar({ notice, rewardBlocked, onAdjustReward, onEdit, onEditVersion }: {
  notice: RangeCourseNotice; rewardBlocked?: string; onAdjustReward: () => void; onEdit: () => void; onEditVersion: () => void;
}) {
  if (notice.kind === "unmatched") return <Notice tone="warn">这门课已变化，核对版本后回范围抽屉重新提交。</Notice>;
  const range = `${rangeText(notice.next)} UVT`;
  switch (notice.kind) {
    case "online": return <Notice tone="warn" action={notice.canAct ? <Button size="sm" disabledReason={rewardBlocked} onClick={onAdjustReward}>调奖励</Button> : undefined}>
      {notice.canAct ? `学完发 ${amountDisplay(notice.reward)} UVT，不在新范围 ${range} 里。调奖励要审批，批准后再回来提交范围。`
        : `学完发 ${amountDisplay(notice.reward)} UVT，不在新范围 ${range} 里。调奖励要审批，请有课程调奖和提交审批权限的人处理。`}
    </Notice>;
    case "draft": return <Notice tone="warn" action={notice.canAct ? <Button size="sm" onClick={onEdit}>编辑</Button> : undefined}>
      {notice.canAct ? `这门草稿课学完发 ${amountDisplay(notice.reward)} UVT，不在新范围 ${range} 里。改好奖励保存草稿后，再回来提交范围。`
        : `这门草稿课学完发 ${amountDisplay(notice.reward)} UVT，不在新范围 ${range} 里。请有课程编辑权限的人改奖励。`}
    </Notice>;
    case "changed-draft":
    case "version-draft": {
      const canEdit = notice.kind === "changed-draft" ? notice.canEdit : notice.canAct;
      const outside = `${notice.version} 版本草稿学完发 ${amountDisplay(notice.reward)} UVT，不在新范围 ${range} 里。`;
      return <Notice tone="warn" action={notice.kind === "version-draft" && notice.canAct ? <Button size="sm" onClick={onEditVersion}>编辑版本草稿</Button> : undefined}>
        {notice.kind === "changed-draft" && "这门课已变化："}
        {/* 换版后的草稿没有直达按钮，课程详情停在「版本」页签，出口写那一行的按钮（OP-126）。 */}
        {!canEdit ? `${outside}请有课程编辑权限的人改奖励。` : notice.kind === "changed-draft" ? `${outside}在下面「版本」里点「编辑草稿」改好，再回来提交范围。` : `${outside}改好后保存，再回来提交范围。`}
      </Notice>;
    }
    case "moved": return <Notice tone="warn">这门课已变化：线上已换成 {notice.version}（{amountDisplay(notice.reward)} UVT），已在拟改的 {range} 里。回范围抽屉重新提交即可；下面的 {notice.listed} 是历史版本，只供核对。</Notice>;
    case "changed": return <Notice tone="warn">这门课已变化：现在是 {notice.version}，学完发 {amountDisplay(notice.reward)} UVT，仍不在新范围 {range} 里。按现在的内容调好奖励，再回来提交范围。</Notice>;
  }
}

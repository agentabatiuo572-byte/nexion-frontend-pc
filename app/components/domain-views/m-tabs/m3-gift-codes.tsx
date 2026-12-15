"use client";

/**
 * M3 客户资料 · 「礼品码」只读展示块（M3 侧栏、「在本页展开资料」弹窗、M1 客户抽屉共用）。
 * 只负责展示与交互回调，不发请求、不组装资料，不引用任何样张数据。
 *
 * 布局按容器宽度（@container m3-gc）自动切窄版与宽版（侧栏约 276 用窄版，M1 抽屉约 499 与弹窗 680 用宽版，放不下自动折行）。
 * 组件例外说明：窄栏下以多行卡片配合共用 Pager 展示可翻页的兑换记录（对 04 CP-46「翻页用表格」的已登记例外）。
 */
import { forwardRef, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { Check, Copy, Loader2, Lock } from "lucide-react";
import { BlockState, Fold, IconTip, InlineRetry, Pager, StatusTag, type StateTone } from "@/app/components/rd";
import { useUI } from "@/lib/store/ui";
import { MaskedGiftCode, MiddleIdText, formatH6Decimal } from "@/app/components/domain-views/h-tabs/h6-display";
import { businessClock, businessDay, businessListTime, businessZone, subscribeBusinessZone, type BusinessZone } from "@/lib/admin/business-time";
import { fmtNum } from "@/lib/format";
import "./m3-gift-codes.css";

export const M3_GIFT_PAGE_SIZE = 20;
export const M3_GIFT_ATTEMPTS_LIMIT = 20;

/** 两币当前状态（PRD §12，与 K1 / H6 同一说法，不写「可提现」）。 */
export type M3GiftCurrencyStatus = "PENDING_REVIEW" | "RELEASED" | "CREDITED";

export interface M3GiftCurrencyReward {
  /** 十进制金额字符串（原样按字符串格式化，不做浮点或四舍五入）。 */
  amount: string;
  /** 当前状态：PENDING_REVIEW（待审核）/ RELEASED（已放行）/ CREDITED（已到账）。 */
  status: M3GiftCurrencyStatus | string | null;
}

export interface M3GiftTicketsReward {
  /** 发放转盘票张数。 */
  granted: number;
  /** 已用转盘票张数（0 照显）。 */
  used: number;
}

export type M3GiftTrialEndReason = "EXPIRED" | "USER_STOPPED";

export interface M3GiftTrialDeviceReward {
  /** 试用设备名称，如 S100 / S300。 */
  productName: string | null;
  /** 实例编号，如 GCT-GC-…（等宽完整值，不用设备 ID 替代）。 */
  instanceNo: string | null;
  /** 后端下发的当前状态（不靠本机时钟推算）。 */
  state: "ACTIVE" | "ENDED";
  /** 计划结束时间。 */
  plannedEndAt: string;
  /** 实际结束时间（已结束时提供）。 */
  endedAt?: string | null;
  /** 结束原因：EXPIRED（已到期收回）/ USER_STOPPED（用户提前停用）。 */
  endReason?: M3GiftTrialEndReason | string | null;
}

export interface M3GiftClaimRewards {
  usdt?: M3GiftCurrencyReward | null;
  uvt?: M3GiftCurrencyReward | null;
  tickets?: M3GiftTicketsReward | null;
  trialDevice?: M3GiftTrialDeviceReward | null;
}

export interface M3GiftClaimRecord {
  /** 领取单号（完整原值）。 */
  claimNo: string;
  /** 领取时间（原始后端时刻，按业务时区显示）。 */
  claimedAt: string;
  /** 打码后的码（前 4 + 16 个星号 + 后 4）；不合规则时兜底写「—」，不露原码。 */
  maskedCode: string;
  /** 批次号（完整原值）。 */
  batchId: string;
  /** 这次兑换领取时是否进过待审核（按一次兑换判定，不分币种）。 */
  enteredReviewAtClaim?: boolean | null;
  /** 整组奖励内容。 */
  rewards: M3GiftClaimRewards;
}

/** 最近兑换失败原因分类（PRD §12 / B294 12 类 + OTHER）。 */
export type M3GiftAttemptCategory =
  | "SELF_ALREADY_CLAIMED"
  | "ALREADY_CLAIMED_BY_OTHER"
  | "CODE_NOT_FOUND"
  | "CODE_VOIDED"
  | "CODE_EXPIRED"
  | "CODE_NOT_YET_ACTIVE"
  | "USER_BATCH_LIMIT_EXCEEDED"
  | "RATE_LIMITED"
  | "FEATURE_PAUSED"
  | "DEVICE_SLOT_FULL"
  | "TRIAL_DEVICE_UNAVAILABLE"
  | "ACCOUNT_INELIGIBLE"
  | "OTHER";

export interface M3GiftAttemptRecord {
  id: string;
  attemptedAt: string;
  category: M3GiftAttemptCategory | string;
}

export interface M3GiftClaimsData {
  records: readonly M3GiftClaimRecord[];
  total: number;
  page: number;
  pageSize: number;
  /** 本次读取时间（来自数据里的 evaluatedAt）。 */
  evaluatedAt?: string | null;
}

export interface M3GiftClaimsState {
  status: "loading" | "ready" | "error";
  data?: M3GiftClaimsData | null;
  /** 正在重试或同条件刷新中。 */
  refreshing?: boolean;
  /** 翻页换页加载中（清旧行，保留分页并禁用按钮）。 */
  paging?: boolean;
  /** 无旧数据时为错误卡原因；已有数据且带有效 evaluatedAt 时为刷新失败原因（ST-36）。 */
  error?: string | null;
}

export interface M3GiftAttemptsData {
  /** 最近 30 天、最多 20 条，最新在前。 */
  records: readonly M3GiftAttemptRecord[];
  /** 当前锁定截止时间（仅看顶层 lockedUntil；null/undefined 表示未锁）。 */
  lockedUntil?: string | null;
  /** 本次读取时间（来自数据里的 evaluatedAt）。 */
  evaluatedAt?: string | null;
}

export interface M3GiftAttemptsState {
  status: "loading" | "ready" | "error";
  data?: M3GiftAttemptsData | null;
  /** 正在重试或同条件刷新中。 */
  refreshing?: boolean;
  /** 无旧数据时为错误卡原因；已有数据且带有效 evaluatedAt 时为刷新失败原因（ST-36）。 */
  error?: string | null;
}

export interface M3GiftCopyFeedback {
  claimNo: string;
  status: "copied" | "failed";
}

export interface M3GiftCodesProps {
  claims: M3GiftClaimsState;
  attempts: M3GiftAttemptsState;
  /** 受控展开（用于弹窗 recordFold 互斥组）；不传时由组件自管（默认收起，有锁定或读取失败自动展开）。 */
  open?: boolean;
  defaultOpen?: boolean;
  /** 相邻分组不是 inset 折叠时（客服「我的客户」抽屉）传 false，和它们同一种折叠。 */
  inset?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 仅重试「兑换记录」这一路。 */
  onRetryClaims?: () => void;
  /** 仅重试「最近兑换失败」这一路。 */
  onRetryAttempts?: () => void;
  /** 兑换记录翻页回调（固定每页 20）。 */
  onClaimsPageChange?: (page: number) => void;
  /** 复制领取单号回调；返回 false 或抛错视为复制失败。不传时默认写系统剪贴板。 */
  onCopyClaimNo?: (claimNo: string) => boolean | void | Promise<boolean | void>;
  /** 仅用于开发样张预设复制结果状态，正常业务无需传。 */
  initialCopyFeedback?: M3GiftCopyFeedback | null;
  /** 仅用于开发样张预设单号全文提示浮层，正常业务无需传。 */
  previewTooltipClaimNo?: string | null;
}

export const M3_GIFT_CURRENCY_STATUS_LABEL: Record<M3GiftCurrencyStatus, { label: string; tone: StateTone }> = {
  PENDING_REVIEW: { label: "待审核", tone: "warn" },
  RELEASED: { label: "已放行", tone: "ok" },
  CREDITED: { label: "已到账", tone: "ok" },
};

export const M3_GIFT_ATTEMPT_CATEGORY_LABEL: Record<M3GiftAttemptCategory, string> = {
  SELF_ALREADY_CLAIMED: "本人已兑换过这张码",
  ALREADY_CLAIMED_BY_OTHER: "码已被别人兑换",
  CODE_NOT_FOUND: "码不存在或输错",
  CODE_VOIDED: "码已作废",
  CODE_EXPIRED: "码已过期",
  CODE_NOT_YET_ACTIVE: "码还不能兑换",
  USER_BATCH_LIMIT_EXCEEDED: "超过这批每人限领",
  RATE_LIMITED: "输错太多次，暂时锁定",
  FEATURE_PAUSED: "礼品码功能暂停",
  DEVICE_SLOT_FULL: "设备位已满",
  TRIAL_DEVICE_UNAVAILABLE: "试用设备暂时发不出",
  ACCOUNT_INELIGIBLE: "账号不符合兑换条件",
  OTHER: "其他原因",
};

const MASKED_CODE_PATTERN = /^[A-Za-z0-9]{4}\*{16}[A-Za-z0-9]{4}$/;
const DECIMAL_PATTERN = /^\d+(?:\.\d+)?$/;
const FIXED_PAGE_SIZES = [M3_GIFT_PAGE_SIZE] as const;

export function isValidMaskedGiftCode(value: string | null | undefined): value is string {
  return typeof value === "string" && MASKED_CODE_PATTERN.test(value.trim());
}

export function formatM3GiftCurrencyStatus(status: string | null): { label: string; tone: StateTone } {
  if (status !== null && Object.hasOwn(M3_GIFT_CURRENCY_STATUS_LABEL, status)) {
    return M3_GIFT_CURRENCY_STATUS_LABEL[status as M3GiftCurrencyStatus];
  }
  return { label: "状态未知", tone: "neutral" };
}

export function formatM3GiftAttemptCategory(category: string): string {
  if (Object.hasOwn(M3_GIFT_ATTEMPT_CATEGORY_LABEL, category)) {
    return M3_GIFT_ATTEMPT_CATEGORY_LABEL[category as M3GiftAttemptCategory];
  }
  return M3_GIFT_ATTEMPT_CATEGORY_LABEL.OTHER;
}

export function formatM3GiftTrialStatus(trial: Pick<M3GiftTrialDeviceReward, "state" | "endReason">): { label: string; tone: StateTone } {
  if (trial.state === "ACTIVE") return { label: "试用中", tone: "ok" };
  const reason = trial.endReason?.trim();
  if (reason === "EXPIRED") return { label: "已到期收回", tone: "done" };
  if (reason === "USER_STOPPED") return { label: "用户提前停用", tone: "done" };
  return { label: "已结束", tone: "done" };
}

function formatDecimalAmount(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "—";
  const trimmed = raw.trim();
  if (!trimmed) return "—";
  return DECIMAL_PATTERN.test(trimmed) ? formatH6Decimal(trimmed) : trimmed;
}

interface FormattedGiftTime {
  display: string;
  datePart?: string;
  clockPart?: string;
  crossYear?: boolean;
  fullWithZone: string;
  iso?: string;
}

/** 业务时区参考日期（优先取服务端 evaluatedAt 当天，未给时回退当前业务日）。 */
function referenceBusinessDay(evaluatedAt: string | null | undefined, zoneId: string): string {
  if (evaluatedAt) {
    const ref = businessListTime(evaluatedAt, zoneId);
    if (ref.iso) return ref.full.slice(0, 10);
  }
  return businessDay(0, zoneId);
}

function addCalendarDays(ymd: string, days: number): string {
  const [year, month, day] = ymd.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * 块内统一时间写法（F4 / DT-22）：
 * 当天「今天 HH:mm」，次日「明天 HH:mm」，今年其余「MM-DD HH:mm」，非今年「YYYY-MM-DD HH:mm」；
 * fullWithZone 保留完整绝对时间与业务时区名，用于悬停与聚焦提示。
 */
function formatGiftBlockTime(
  value: unknown,
  refDay: string,
  zone: BusinessZone,
): FormattedGiftTime {
  const time = businessListTime(value, zone.zoneId);
  if (!time.iso) return { display: time.short, fullWithZone: time.full };
  const day = time.full.slice(0, 10);
  const clock = time.full.slice(11, 16);
  const nextDay = addCalendarDays(refDay, 1);
  let display: string;
  let crossYear = false;
  if (day === refDay) {
    display = `今天 ${clock}`;
  } else if (day === nextDay) {
    display = `明天 ${clock}`;
  } else if (day.slice(0, 4) === refDay.slice(0, 4)) {
    display = time.full.slice(5);
  } else {
    display = time.full;
    crossYear = true;
  }
  return {
    display,
    datePart: crossYear ? day : undefined,
    clockPart: crossYear ? clock : undefined,
    crossYear,
    fullWithZone: `${time.full}（${zone.label}）`,
    iso: time.iso,
  };
}

/** 刷新失败旧数据时间戳（ST-36）：同业务日写 HH:mm，跨日写短日期；无有效 evaluatedAt 返回 null。 */
function formatStaleClock(evaluatedAt: string | null | undefined, zoneId: string): string | null {
  if (!evaluatedAt) return null;
  const time = businessListTime(evaluatedAt, zoneId);
  if (!time.iso) return null;
  const today = businessDay(0, zoneId);
  return time.full.slice(0, 10) === today ? businessClock(Date.parse(time.iso), zoneId) : time.short;
}

function formatErrorDetail(error: string | null | undefined, unaffectedSentence: string): string {
  const trimmed = error?.trim().replace(/[。．.]+$/, "") ?? "";
  if (!trimmed) return unaffectedSentence;
  return `${trimmed}。${unaffectedSentence}`;
}

/** 悬停与聚焦均通过 Radix Tooltip 展示完整时间（含时区）；不叠原生 title（F10）。 */
function GiftTimeTip({
  time,
  className,
}: {
  time: FormattedGiftTime;
  className?: string;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  if (!time.iso) {
    return <span className={className ? `m3-gc-time-val ${className}` : "m3-gc-time-val"}>{time.display}</span>;
  }

  const tipOpen = (focused && !dismissed) || hovered;
  const triggerClass = className ? `m3-gc-time-tip ${className}` : "m3-gc-time-tip";

  return (
    <Tooltip.Provider delayDuration={100}>
      <Tooltip.Root open={tipOpen} onOpenChange={(next) => { if (!next) setDismissed(true); }}>
        <Tooltip.Trigger asChild onPointerMove={(event) => event.preventDefault()} onFocus={(event) => event.preventDefault()}>
          <time
            className={triggerClass}
            dateTime={time.iso}
            tabIndex={0}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") {
                setHovered(true);
                setDismissed(false);
              }
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") setHovered(false);
            }}
            onFocus={() => {
              setFocused(true);
              setDismissed(false);
            }}
            onBlur={() => setFocused(false)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setDismissed(true);
            }}
          >
            {time.display}
          </time>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            className="rd-tip"
            data-keyboard={focused && !hovered ? "" : undefined}
            side="top"
            align="start"
            sideOffset={6}
            collisionPadding={12}
          >
            {time.fullWithZone}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

/** 列表时间（不额外占 Tab 停点），块内同套「今天 / 明天 / MM-DD」写法，跨年时只在日期与时刻间折行（R06），悬停给完整时间（含时区）。 */
function GiftListTime({ time }: { time: FormattedGiftTime }) {
  if (!time.iso) return <span className="rd-list-time">{time.display}</span>;
  if (time.crossYear && time.datePart && time.clockPart) {
    return (
      <time className="rd-list-time m3-gc-list-time-wrap" dateTime={time.iso} title={time.fullWithZone}>
        <span className="m3-gc-time-seg">{time.datePart}</span>
        {" "}
        <span className="m3-gc-time-seg">{time.clockPart}</span>
      </time>
    );
  }
  return (
    <time className="rd-list-time" dateTime={time.iso} title={time.fullWithZone}>
      {time.display}
    </time>
  );
}

/**
 * 批次号 / 实例编号展示（MiddleIdText + ST-04）：
 * 放得下显示完整值，放不下由 MiddleIdText 显示固定前缀 +「…」+ 末 8 位，读屏通过 .rd-sr-only 读完整值；
 * 被缩短时可键盘聚焦并通过 Radix Tooltip 展示全文；内部 MiddleIdText 传 title="" 避免叠原生提示（F10），
 * 不在 generic span 上写 aria-label（F7(c)）。
 */
function FocusMiddleId({
  value,
  className,
  slotClassName,
}: {
  value: string;
  className?: string;
  slotClassName?: string;
}) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const [shortened, setShortened] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const mid = trigger?.querySelector<HTMLElement>(".h6-mid-id");
    if (!mid) return;
    const sync = () => {
      const next = mid.hasAttribute("data-shortened");
      setShortened(next);
      if (!next) {
        setHovered(false);
        setFocused(false);
      }
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(mid, { attributes: true, attributeFilter: ["data-shortened"] });
    return () => observer.disconnect();
  }, [value]);

  const tipOpen = shortened && ((focused && !dismissed) || hovered);
  const triggerClasses = ["m3-gc-id-trigger", slotClassName ?? ""].filter(Boolean).join(" ");

  return (
    <Tooltip.Provider delayDuration={100}>
      <Tooltip.Root open={tipOpen} onOpenChange={(next) => { if (!next) setDismissed(true); }}>
        <Tooltip.Trigger asChild onPointerMove={(event) => event.preventDefault()} onFocus={(event) => event.preventDefault()}>
          <span
            ref={triggerRef}
            className={triggerClasses}
            data-cut={shortened ? "" : undefined}
            tabIndex={shortened ? 0 : undefined}
            onPointerOver={(event) => {
              if (event.pointerType === "mouse" && (event.target as Element | null)?.closest(".h6-mid-id")) {
                setHovered(true);
                setDismissed(false);
              }
            }}
            onPointerOut={(event) => {
              if (event.pointerType === "mouse") {
                const related = event.relatedTarget as Element | null;
                if (!related?.closest(".h6-mid-id") || !event.currentTarget.contains(related)) {
                  setHovered(false);
                }
              }
            }}
            onFocus={() => {
              setFocused(true);
              setDismissed(false);
            }}
            onBlur={() => setFocused(false)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setDismissed(true);
            }}
          >
            <MiddleIdText value={value} title="" className={className} />
          </span>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            className="rd-tip m3-gc-mono-tip"
            data-keyboard={focused && !hovered ? "" : undefined}
            side="top"
            align="start"
            sideOffset={6}
            collisionPadding={12}
          >
            {value}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

function selectAllNodeContents(el: HTMLElement) {
  window.getSelection()?.selectAllChildren(el);
}

/** 领取单号复制按钮（F1 / F8 / D5 / R09 / CP-29）：常驻不卸载，悬停与聚焦提示两行（复制成功 2.4s 内切换为「已复制」+ 独立一行的完整单号）。 */
const ClaimCopyButton = forwardRef<
  HTMLButtonElement,
  {
    claimNo: string;
    copied: boolean;
    retry?: boolean;
    forceTooltip?: boolean;
    onClick: () => void;
  }
>(function ClaimCopyButton({ claimNo, copied, retry = false, forceTooltip = false, onClick }, ref) {
  const tipTitle = copied ? "已复制" : retry ? "重新复制领取单号" : "复制领取单号";
  const tipLabel = (
    <span className="m3-gc-copy-tip">
      <span>{tipTitle}</span>
      <span className="m3-gc-copy-tip-id" data-mono="">{claimNo}</span>
    </span>
  );
  const button = (
    <button
      ref={ref}
      type="button"
      className="rd-iconbtn m3-gc-copy"
      data-copied={copied ? "" : undefined}
      aria-label={`${tipTitle} ${claimNo}`}
      onClick={onClick}
    >
      {copied ? <Check size={14} strokeWidth={2.2} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    </button>
  );

  if (forceTooltip) {
    return (
      <Tooltip.Provider delayDuration={100}>
        <Tooltip.Root open>
          <Tooltip.Trigger asChild>{button}</Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content className="rd-tip" side="top" align="center" sideOffset={6} collisionPadding={12}>
              {tipLabel}
            </Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      </Tooltip.Provider>
    );
  }

  return <IconTip label={tipLabel}>{button}</IconTip>;
});

/** 领取单号行（MiddleIdText / 失败回退 + 常驻复制按钮；同一按钮在失败、重试与成功间保持挂载，不丢焦点）。 */
function ClaimNoRow({
  claimNo,
  feedback,
  previewTooltip,
  onCopy,
  setCellRef,
  setButtonRef,
  setRawRef,
}: {
  claimNo: string;
  feedback: "copied" | "failed" | null;
  previewTooltip: boolean;
  onCopy: () => void;
  setCellRef: (el: HTMLDivElement | null) => void;
  setButtonRef: (el: HTMLButtonElement | null) => void;
  setRawRef: (el: HTMLElement | null) => void;
}) {
  const copied = feedback === "copied";
  const failed = feedback === "failed";
  const wrapRef = useRef<HTMLDivElement>(null);
  const [shortened, setShortened] = useState(false);

  useLayoutEffect(() => {
    if (!previewTooltip || failed) {
      setShortened(false);
      return;
    }
    const mid = wrapRef.current?.querySelector<HTMLElement>(".h6-mid-id");
    if (!mid) return;
    const sync = () => setShortened(mid.hasAttribute("data-shortened"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(mid, { attributes: true, attributeFilter: ["data-shortened"] });
    return () => observer.disconnect();
  }, [claimNo, previewTooltip, failed]);

  return (
    <div ref={setCellRef} className={failed ? "m3-gc-copy-cell m3-gc-copy-fallback" : "m3-gc-copy-cell"}>
      <div ref={wrapRef} className={failed ? "m3-gc-no-wrap m3-gc-copy-raw-row" : "m3-gc-no-wrap"}>
        {failed ? (
          <code
            ref={setRawRef}
            className="m3-gc-copy-raw"
            tabIndex={0}
            onFocus={(event) => selectAllNodeContents(event.currentTarget)}
          >
            {claimNo}
          </code>
        ) : (
          <MiddleIdText value={claimNo} className="m3-gc-mono m3-gc-mono-strong" reserveSibling />
        )}
        <ClaimCopyButton
          ref={setButtonRef}
          claimNo={claimNo}
          copied={copied}
          retry={failed}
          forceTooltip={!failed && previewTooltip && shortened}
          onClick={onCopy}
        />
      </div>
      {failed && (
        <span className="m3-gc-copy-fail" role="alert">复制失败，请选中后手动复制</span>
      )}
    </div>
  );
}

function ClaimRewardLine({ claim }: { claim: M3GiftClaimRecord }) {
  const { usdt, uvt, tickets, trialDevice } = claim.rewards;
  const items: ReactNode[] = [];
  let hasMoney = false;

  const pushPart = (key: string, body: ReactNode) => {
    const showPlus = items.length > 0;
    items.push(
      <span key={key} className="m3-gc-part">
        {showPlus && <span className="m3-gc-plus" aria-hidden="true">+</span>}
        {body}
      </span>,
    );
  };

  if (usdt) {
    hasMoney = true;
    const st = formatM3GiftCurrencyStatus(usdt.status);
    pushPart(
      "usdt",
      <>
        <strong className="m3-gc-amt">{formatDecimalAmount(usdt.amount)}</strong>
        <span className="m3-gc-unit">USDT</span>
        <StatusTag tone={st.tone} filled>{st.label}</StatusTag>
      </>,
    );
  }

  if (uvt) {
    hasMoney = true;
    const st = formatM3GiftCurrencyStatus(uvt.status);
    pushPart(
      "uvt",
      <>
        <strong className="m3-gc-amt">{formatDecimalAmount(uvt.amount)}</strong>
        <span className="m3-gc-unit">UVT</span>
        <StatusTag tone={st.tone} filled>{st.label}</StatusTag>
      </>,
    );
  }

  if (claim.enteredReviewAtClaim && hasMoney) {
    items.push(
      <span key="claim-review" className="m3-gc-was">领取时待审核</span>,
    );
  }

  if (tickets) {
    pushPart(
      "tickets",
      <span className="m3-gc-extra">
        转盘票 <strong>{fmtNum(tickets.granted)}</strong> 张
        <span className="m3-gc-extra-tail">
          <span className="m3-gc-sep" aria-hidden="true">·</span>
          已用 {fmtNum(tickets.used)} 张
        </span>
      </span>,
    );
  }

  if (trialDevice) {
    pushPart(
      "trial",
      <span className="m3-gc-extra">
        试用设备 <strong>{trialDevice.productName}</strong>
      </span>,
    );
  }

  if (claim.enteredReviewAtClaim && !hasMoney) {
    items.push(
      <span key="claim-review-tail" className="m3-gc-was">领取时待审核</span>,
    );
  }

  return (
    <div className="m3-gc-content">
      {items.length > 0 ? items : <span className="m3-gc-extra">—</span>}
    </div>
  );
}

function TrialDeviceChamber({
  trial,
  refDay,
  zone,
}: {
  trial: M3GiftTrialDeviceReward;
  refDay: string;
  zone: BusinessZone;
}) {
  const status = formatM3GiftTrialStatus(trial);
  const instanceNo = trial.instanceNo?.trim() || "—";
  const plannedEnd = formatGiftBlockTime(trial.plannedEndAt, refDay, zone);
  const actualEnd = trial.state === "ENDED" ? formatGiftBlockTime(trial.endedAt, refDay, zone) : null;

  return (
    <div className="m3-gc-trial">
      <div className="m3-gc-trial-hd">
        <span className="m3-gc-k">实例</span>
        {instanceNo === "—"
          ? <span className="m3-gc-mono m3-gc-trial-no">—</span>
          : <FocusMiddleId value={instanceNo} className="m3-gc-mono" slotClassName="m3-gc-trial-no" />}
        <StatusTag tone={status.tone} filled>{status.label}</StatusTag>
      </div>
      <p className="m3-gc-trial-meta">
        <span className="m3-gc-trial-item">领取即开始</span>
        <span className="m3-gc-trial-item">
          <span className="m3-gc-trial-sep" aria-hidden="true">·</span>
          <span className="rd-sr-only">，</span>
          <span>计划结束</span>
          <GiftTimeTip time={plannedEnd} className="m3-gc-trial-time" />
        </span>
        {actualEnd && (
          <span className="m3-gc-trial-item m3-gc-trial-actual">
            <span className="m3-gc-trial-sep" aria-hidden="true">·</span>
            <span className="rd-sr-only">，</span>
            <span>实际结束</span>
            <GiftTimeTip time={actualEnd} className="m3-gc-trial-time" />
          </span>
        )}
      </p>
    </div>
  );
}

export function M3GiftCodes({
  claims,
  attempts,
  open,
  defaultOpen = false,
  inset = true,
  onOpenChange,
  onRetryClaims,
  onRetryAttempts,
  onClaimsPageChange,
  onCopyClaimNo,
  initialCopyFeedback = null,
  previewTooltipClaimNo = null,
}: M3GiftCodesProps) {
  const zone = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const [copyFeedback, setCopyFeedback] = useState<M3GiftCopyFeedback | null>(initialCopyFeedback);
  const copyTimer = useRef<number | undefined>(undefined);
  const copyOpSeq = useRef(0);
  const pendingFocusAction = useRef<{ claimNo: string; target: "raw" | "button" } | null>(null);
  const copyCellRefs = useRef(new Map<string, HTMLDivElement>());
  const copyButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const copyRawRefs = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    setCopyFeedback(initialCopyFeedback);
  }, [initialCopyFeedback]);

  useLayoutEffect(() => {
    const action = pendingFocusAction.current;
    if (!action || !copyFeedback || copyFeedback.claimNo !== action.claimNo) return;
    if (action.target === "raw" && copyFeedback.status === "failed") {
      pendingFocusAction.current = null;
      const rawEl = copyRawRefs.current.get(action.claimNo);
      if (rawEl) {
        rawEl.focus();
        selectAllNodeContents(rawEl);
      }
      return;
    }
    if (action.target === "button" && copyFeedback.status === "copied") {
      pendingFocusAction.current = null;
      copyButtonRefs.current.get(action.claimNo)?.focus();
    }
  }, [copyFeedback]);

  useEffect(() => () => {
    copyOpSeq.current += 1;
    window.clearTimeout(copyTimer.current);
  }, []);

  // 判断两路各自是否处于「有旧数据且刷新失败（ST-36）」，缺有效 evaluatedAt 时不展示旧数据（改为错误卡）。
  const claimsStaleClock = claims.status === "ready" && claims.data && claims.error
    ? formatStaleClock(claims.data.evaluatedAt, zone.zoneId)
    : null;
  const claimsEffectiveStatus: "loading" | "ready" | "error" =
    claims.status === "ready" && claims.error && !claimsStaleClock ? "error" : claims.status;
  const claimsStale = claimsEffectiveStatus === "ready" && Boolean(claims.error && claimsStaleClock);

  const attemptsStaleClock = attempts.status === "ready" && attempts.data && attempts.error
    ? formatStaleClock(attempts.data.evaluatedAt, zone.zoneId)
    : null;
  const attemptsEffectiveStatus: "loading" | "ready" | "error" =
    attempts.status === "ready" && attempts.error && !attemptsStaleClock ? "error" : attempts.status;
  const attemptsStale = attemptsEffectiveStatus === "ready" && Boolean(attempts.error && attemptsStaleClock);

  // 当前锁定只看顶层 lockedUntil；失败记录刷新失败保留旧数据时，旧锁不能当当前锁。
  const activeLockedUntil = attemptsEffectiveStatus === "ready" && !attemptsStale && attempts.data?.lockedUntil
    ? attempts.data.lockedUntil
    : null;
  const isLocked = Boolean(activeLockedUntil);

  const claimsRetryingError = claimsEffectiveStatus === "error" && Boolean(claims.refreshing);
  const attemptsRetryingError = attemptsEffectiveStatus === "error" && Boolean(attempts.refreshing);
  const claimsHardError = claimsEffectiveStatus === "error" && !claimsRetryingError;
  const attemptsHardError = attemptsEffectiveStatus === "error" && !attemptsRetryingError;
  const bothErrorStatus = claimsEffectiveStatus === "error" && attemptsEffectiveStatus === "error";
  const bothHardError = claimsHardError && attemptsHardError;
  const hasDanger = claimsHardError || attemptsHardError;
  const hasWarn = isLocked || claimsStale || attemptsStale;
  const hasAlert = hasDanger || hasWarn;
  const alertTone: StateTone = hasDanger ? "danger" : "warn";

  // 非受控模式（侧栏）：默认收起，有锁定或读取失败时自动展开；用户手动收起后保持用户选择。
  const [ownOpen, setOwnOpen] = useState(() => Boolean(defaultOpen || hasAlert));
  const previousAlert = useRef(hasAlert);
  useEffect(() => {
    if (hasAlert && !previousAlert.current && open === undefined) {
      setOwnOpen(true);
    }
    previousAlert.current = hasAlert;
  }, [hasAlert, open]);

  const isOpen = open ?? ownOpen;
  const handleOpenChange = (next: boolean) => {
    if (open === undefined) setOwnOpen(next);
    onOpenChange?.(next);
  };

  const claimsData = claimsEffectiveStatus === "ready" ? claims.data ?? null : null;
  const claimsTotal = claimsData ? claimsData.total : null;
  const showClaimsPager = Boolean(claimsData && claimsData.total > 0);
  const visibleClaimNos = claimsData && !claims.paging ? claimsData.records.map((record) => record.claimNo) : [];
  const visibleClaimNosRef = useRef<Set<string>>(new Set(visibleClaimNos));
  visibleClaimNosRef.current = new Set(visibleClaimNos);
  const claimsPageKey = claimsData && !claims.paging ? `${claimsData.page}:${visibleClaimNos.join(",")}` : "";
  const prevClaimsPageKey = useRef(claimsPageKey);
  useEffect(() => {
    if (prevClaimsPageKey.current === claimsPageKey) return;
    prevClaimsPageKey.current = claimsPageKey;
    copyOpSeq.current += 1;
    window.clearTimeout(copyTimer.current);
    pendingFocusAction.current = null;
    setCopyFeedback(null);
  }, [claimsPageKey]);
  // 「今天 / 明天」各按自己那一路的读取时刻算：兑换记录和失败记录分开读取、分开重试。
  const claimsRefDay = referenceBusinessDay(claims.data?.evaluatedAt ?? attempts.data?.evaluatedAt, zone.zoneId);
  const attemptsRefDay = referenceBusinessDay(attempts.data?.evaluatedAt ?? claims.data?.evaluatedAt, zone.zoneId);

  // 折叠标题行摘要：每段按各自语义上色（F6 / DT-13）；重试中写「正在加载…」（F3 / ST-31）；展开且分页条已显示「共 N 笔」时不重复总数（DP-61）。
  const summaryParts: Array<{ text: string; tone: "neutral" | "warn" | "danger" }> = [];
  const claimsLoadingLike = claimsEffectiveStatus === "loading" || claimsRetryingError;
  const attemptsLoadingLike = attemptsEffectiveStatus === "loading" || attemptsRetryingError;
  if (bothHardError) {
    summaryParts.push({ text: "加载失败", tone: "danger" });
  } else if (claimsLoadingLike && attemptsLoadingLike) {
    summaryParts.push({ text: "正在加载…", tone: "neutral" });
  } else {
    if (claimsHardError) {
      summaryParts.push({ text: "兑换记录加载失败", tone: "danger" });
    } else if (claimsStale) {
      summaryParts.push({ text: "兑换记录刷新失败", tone: "warn" });
    } else if (claimsLoadingLike) {
      summaryParts.push({ text: "正在加载…", tone: "neutral" });
    } else if (claimsTotal === 0) {
      summaryParts.push({ text: "没有兑换记录", tone: "neutral" });
    } else if (claimsTotal !== null && claimsTotal > 0 && !isOpen) {
      summaryParts.push({ text: `${fmtNum(claimsTotal)} 笔`, tone: "neutral" });
    }

    if (attemptsHardError) {
      summaryParts.push({ text: "失败记录加载失败", tone: "danger" });
    } else if (attemptsStale) {
      summaryParts.push({ text: "失败记录刷新失败", tone: "warn" });
    } else if (attemptsRetryingError) {
      summaryParts.push({ text: "正在加载…", tone: "neutral" });
    } else if (isLocked) {
      summaryParts.push({ text: "兑换锁定中", tone: "warn" });
    } else if (attemptsEffectiveStatus === "loading" && summaryParts.length === 0) {
      summaryParts.push({ text: "正在加载…", tone: "neutral" });
    }
  }

  const summaryNode = summaryParts.length > 0
    ? summaryParts.map((part, index) => (
      <span key={`${part.text}-${index}`} className="m3-gc-sum-item">
        {index > 0 && (
          <>
            <span className="m3-gc-sum-sep" aria-hidden="true">·</span>
            <span className="rd-sr-only">，</span>
          </>
        )}
        <span className="m3-gc-sum-part" data-tone={part.tone}>{part.text}</span>
      </span>
    ))
    : null;

  const explainContent = (
    <>
      <p>这位客户成功兑换的礼品码，和最近 30 天兑换失败的原因。只读，时间为{zone.label}。</p>
      <p>没进到兑换这一步的请求（未登录、被拦截）不会出现在失败记录里。</p>
    </>
  );

  const handleCopy = async (claimNo: string) => {
    const opId = ++copyOpSeq.current;
    const triggerButton = copyButtonRefs.current.get(claimNo) ?? null;
    window.clearTimeout(copyTimer.current);
    let ok = false;
    try {
      if (onCopyClaimNo) {
        const result = await onCopyClaimNo(claimNo);
        ok = result !== false;
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(claimNo);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (copyOpSeq.current !== opId || !visibleClaimNosRef.current.has(claimNo)) return;
    const activeEl = document.activeElement;
    if (ok) {
      const cellEl = copyCellRefs.current.get(claimNo);
      const focusInFallback = Boolean(cellEl && activeEl && cellEl.contains(activeEl));
      pendingFocusAction.current = focusInFallback ? { claimNo, target: "button" } : null;
    } else {
      const currentButton = copyButtonRefs.current.get(claimNo) ?? triggerButton;
      const focusOnTrigger = Boolean(currentButton && activeEl === currentButton);
      pendingFocusAction.current = focusOnTrigger ? { claimNo, target: "raw" } : null;
    }
    // 成功照 H6 领取记录弹「已复制」提示条（TX-29），失败时收起它。
    const ui = useUI.getState();
    if (ok) ui.pushToast({ kind: "success", title: "已复制", key: "m3-gift-copy" });
    else for (const item of ui.toasts) if (item.key === "m3-gift-copy") ui.dismissToast(item.id);
    setCopyFeedback({ claimNo, status: ok ? "copied" : "failed" });
    if (ok) {
      copyTimer.current = window.setTimeout(() => {
        if (copyOpSeq.current !== opId) return;
        setCopyFeedback((current) => (current?.claimNo === claimNo && current.status === "copied" ? null : current));
      }, 2400);
    }
  };

  const lockInfo = activeLockedUntil
    ? formatGiftBlockTime(activeLockedUntil, attemptsRefDay, zone)
    : null;

  const attemptsData = attemptsEffectiveStatus === "ready" ? attempts.data ?? null : null;
  const attemptRows = attemptsData ? attemptsData.records.slice(0, M3_GIFT_ATTEMPTS_LIMIT) : [];

  return (
    <div className="m3-gc-root">
      <Fold
        inset={inset}
        title="礼品码"
        explain={explainContent}
        summary={summaryNode}
        alert={hasAlert}
        alertTone={alertTone}
        open={isOpen}
        onOpenChange={handleOpenChange}
      >
        <div className="m3-gc-body">
          {/* 锁定提示固定放在块首（兑换记录之上） */}
          {lockInfo && (
            <div className="m3-gc-lock" role="status">
              <span className="m3-gc-lock-ic" aria-hidden="true">
                <Lock size={15} strokeWidth={2} />
              </span>
              <div className="m3-gc-lock-copy">
                <p className="m3-gc-lock-title">
                  兑换锁定中，
                  <strong>
                    <GiftTimeTip time={lockInfo} />
                  </strong>
                  {" "}解锁
                </p>
                <p className="m3-gc-lock-desc">
                  {zone.label}。输错太多次，到点自动解锁；锁定期间再试不会延长。
                </p>
              </div>
            </div>
          )}

          {/* 第一部分：兑换记录 */}
          <section className="m3-gc-section" aria-label="兑换记录">
            <div className="m3-gc-sub-hd">
              <h5>兑换记录</h5>
              <span className="m3-gc-sub-meta">最新在前</span>
            </div>

            {claimsEffectiveStatus === "ready" && claims.refreshing && !claims.paging && (
              <p className="m3-gc-refreshing" role="status">
                <Loader2 size={13} className="rd-spin" aria-hidden="true" />
                正在刷新兑换记录…
              </p>
            )}

            {claimsStale && claimsStaleClock && (
              <div className="m3-gc-stale" role="alert">
                <div className="m3-gc-stale-copy">
                  <span className="m3-gc-stale-title">以下是 {claimsStaleClock} 的数据，刷新失败</span>
                  {claims.error && <span className="m3-gc-stale-detail">{claims.error}</span>}
                </div>
                {onRetryClaims && (
                  <InlineRetry onRetry={onRetryClaims} retrying={Boolean(claims.refreshing)} aria-label="重试刷新兑换记录" />
                )}
              </div>
            )}

            {claimsEffectiveStatus === "loading" ? (
              <BlockState state="loading" compact title="正在加载兑换记录…" />
            ) : claimsEffectiveStatus === "error" ? (
              <BlockState
                state="error"
                title="兑换记录加载失败"
                detail={formatErrorDetail(claims.error, bothErrorStatus ? "其他客户资料不受影响。" : "最近兑换失败不受影响。")}
                onRetry={onRetryClaims}
                retrying={Boolean(claims.refreshing)}
                retryLabel="重试"
                retryKey="m3-gift-claims"
              />
            ) : !claimsData || claimsData.total === 0 || (claimsData.records.length === 0 && !claims.paging) ? (
              <BlockState
                state="empty"
                compact
                title="还没有兑换过礼品码。"
                detail="客户成功兑换后会显示在这里。"
              />
            ) : (
              <>
                {claims.paging ? (
                  <BlockState state="loading" compact title="正在加载兑换记录…" />
                ) : (
                  <ol className="m3-gc-list">
                    {claimsData.records.map((claim) => {
                      const feedback = copyFeedback?.claimNo === claim.claimNo ? copyFeedback.status : null;
                      const claimNo = claim.claimNo?.trim() ? claim.claimNo : "—";
                      const batchId = claim.batchId?.trim() || "—";
                      return (
                        <li className="m3-gc-claim" key={claim.claimNo}>
                          <div className="m3-gc-time">
                            <GiftListTime time={formatGiftBlockTime(claim.claimedAt, claimsRefDay, zone)} />
                          </div>
                          <div className="m3-gc-claim-body">
                            <ClaimRewardLine claim={claim} />
                            {claim.rewards.trialDevice && (
                              <TrialDeviceChamber trial={claim.rewards.trialDevice} refDay={claimsRefDay} zone={zone} />
                            )}
                            <div className="m3-gc-line">
                              <span className="m3-gc-k">码</span>
                              {isValidMaskedGiftCode(claim.maskedCode)
                                ? <span className="m3-gc-mask"><MaskedGiftCode code={claim.maskedCode.trim()} /></span>
                                : <span className="m3-gc-mono">—</span>}
                            </div>
                            <div className="m3-gc-line">
                              <span className="m3-gc-k">批次</span>
                              {batchId === "—"
                                ? <span className="m3-gc-mono">—</span>
                                : <FocusMiddleId value={batchId} className="m3-gc-mono" />}
                            </div>
                            <div className={feedback === "failed" ? "m3-gc-line m3-gc-line-failed" : "m3-gc-line"}>
                              <span className="m3-gc-k">领取单号</span>
                              {claimNo === "—" ? (
                                <span className="m3-gc-mono">—</span>
                              ) : (
                                <>
                                  <ClaimNoRow
                                    claimNo={claimNo}
                                    feedback={feedback}
                                    previewTooltip={previewTooltipClaimNo === claimNo}
                                    onCopy={() => void handleCopy(claimNo)}
                                    setCellRef={(el) => {
                                      if (el) copyCellRefs.current.set(claimNo, el);
                                      else copyCellRefs.current.delete(claimNo);
                                    }}
                                    setButtonRef={(el) => {
                                      if (el) copyButtonRefs.current.set(claimNo, el);
                                      else copyButtonRefs.current.delete(claimNo);
                                    }}
                                    setRawRef={(el) => {
                                      if (el) copyRawRefs.current.set(claimNo, el);
                                      else copyRawRefs.current.delete(claimNo);
                                    }}
                                  />
                                </>
                              )}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}

                {showClaimsPager && (
                  <Pager
                    label="兑换记录"
                    unit="笔"
                    total={claimsData.total}
                    page={claimsData.page}
                    pageSize={claimsData.pageSize || M3_GIFT_PAGE_SIZE}
                    sizes={FIXED_PAGE_SIZES}
                    loading={Boolean(claims.paging || claims.refreshing)}
                    onPage={(nextPage) => onClaimsPageChange?.(nextPage)}
                    onPageSize={() => {}}
                  />
                )}
              </>
            )}
          </section>

          {/* 第二部分：最近兑换失败（不翻页，常显范围与顺序） */}
          <section className="m3-gc-section" aria-label="最近兑换失败">
            <div className="m3-gc-sub-hd">
              <h5>最近兑换失败</h5>
              <span className="m3-gc-sub-meta">最近 30 天，最多 20 条，最新在前</span>
            </div>

            {attemptsEffectiveStatus === "ready" && attempts.refreshing && (
              <p className="m3-gc-refreshing" role="status">
                <Loader2 size={13} className="rd-spin" aria-hidden="true" />
                正在刷新失败记录…
              </p>
            )}

            {attemptsStale && attemptsStaleClock && (
              <div className="m3-gc-stale" role="alert">
                <div className="m3-gc-stale-copy">
                  <span className="m3-gc-stale-title">以下是 {attemptsStaleClock} 的数据，刷新失败</span>
                  {attempts.error && <span className="m3-gc-stale-detail">{attempts.error}</span>}
                  {attempts.data?.lockedUntil && (
                    <span className="m3-gc-stale-detail">上次读取时处于锁定状态，当前是否仍锁定请重试确认。</span>
                  )}
                </div>
                {onRetryAttempts && (
                  <InlineRetry onRetry={onRetryAttempts} retrying={Boolean(attempts.refreshing)} aria-label="重试刷新失败记录" />
                )}
              </div>
            )}

            {attemptsEffectiveStatus === "loading" ? (
              <BlockState state="loading" compact title="正在加载失败记录…" />
            ) : attemptsEffectiveStatus === "error" ? (
              <BlockState
                state="error"
                title="失败记录加载失败"
                detail={formatErrorDetail(attempts.error, bothErrorStatus ? "其他客户资料不受影响。" : "兑换记录不受影响。")}
                onRetry={onRetryAttempts}
                retrying={Boolean(attempts.refreshing)}
                retryLabel="重试"
                retryKey="m3-gift-attempts"
              />
            ) : attemptRows.length === 0 ? (
              <BlockState
                state="empty"
                compact
                title="最近 30 天没有兑换失败。"
                detail="有兑换失败记录时会显示在这里。"
              />
            ) : (
              <>
                <ol className="m3-gc-att-list">
                  {attemptRows.map((attempt) => (
                    <li key={attempt.id}>
                      <GiftListTime time={formatGiftBlockTime(attempt.attemptedAt, attemptsRefDay, zone)} />
                      <span className="m3-gc-att-reason">{formatM3GiftAttemptCategory(attempt.category)}</span>
                    </li>
                  ))}
                </ol>
                {attemptRows.length >= M3_GIFT_ATTEMPTS_LIMIT && (
                  <p className="m3-gc-foot">已达展示上限，更早记录不显示。</p>
                )}
              </>
            )}
          </section>
        </div>
      </Fold>
    </div>
  );
}

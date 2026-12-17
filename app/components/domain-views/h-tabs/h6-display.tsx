"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { adminIdentityFullText, type StateTone } from "@/app/components/rd";
import { H6_REJECT_REASONS, type H6Batch, type H6BatchState, type H6Claim, type H6Rewards } from "@/lib/admin/h6-contract";
import { fmtNum } from "@/lib/format";

/** 下游子模块（新建批次抽屉、批次详情与码抽屉、重试/导出/作废确认弹窗、建批未知恢复条）接线契约。 */
export interface H6ListHooks {
  pendingBatchIds?: readonly string[];
  onRefreshDetail?: () => void;
  onReadFailure?: (error: unknown) => void;
  onBatchPage?: (items: readonly H6Batch[] | null, loading: boolean) => void;
  /** 待接线：打开「新建批次」抽屉；提交成功后由外层递增 refreshToken 或回调刷新。 */
  onOpenCreate?: () => void;
  /** 打开批次详情与码列表抽屉（传入当前批次与当前页批次列表，供抽屉「上一批/下一批」导航）。 */
  onOpenDetail?: (batch: H6Batch, pageItems: readonly H6Batch[]) => void;
  /** 详情抽屉当前打开的批次号，用于保持列表选中行高亮（PG-63）。 */
  selectedBatchId?: string | null;
  /** 打开「重试生成」理由确认弹窗。 */
  onRetryBatch?: (batch: H6Batch) => void;
  /** 打开「导出码（CSV）」理由确认弹窗。 */
  onExportBatch?: (batch: H6Batch) => void;
  /** 打开「整批作废」危险确认弹窗。 */
  onVoidBatch?: (batch: H6Batch) => void;
  /** 待接线：新建批次提交结果未知时锁住「新建批次」按钮的原因（OP-91）。 */
  createPendingReason?: string | null;
  /** 页头下方提示条插槽（建批结果未知恢复条、已提交/已作废提示条，统一用 Notice variant="bordered"）。 */
  topNotice?: ReactNode;
  /** 写操作完成后递增以触发当前页签静默重新读取。 */
  refreshToken?: number;
  /** 建批成功或查回时，即使在领取记录页签也要重读批次和四格。 */
  batchRefreshToken?: number;
  onBatchesLoaded?: (items: readonly H6Batch[]) => void;
}

export const H6_PAGE_SIZES = [10, 20, 50] as const;

export const H6_STATE_META: Record<H6BatchState, { label: string; tone: StateTone }> = {
  PENDING: { label: "待审批", tone: "warn" },
  APPROVED: { label: "已批准", tone: "progress" },
  GENERATING: { label: "生成中", tone: "progress" },
  FAILED: { label: "生成失败", tone: "danger" },
  ACTIVE: { label: "可领取", tone: "ok" },
  EXPIRED: { label: "已过期", tone: "done" },
  VOIDED: { label: "已作废", tone: "done" },
  REJECTED: { label: "已驳回", tone: "done" },
  WITHDRAWN: { label: "已撤回", tone: "done" },
};

export const H6_STATE_FILTER_GROUPS = [
  {
    label: "等批准或生成中",
    options: [
      { value: "PENDING", label: "待审批" },
      { value: "APPROVED", label: "已批准" },
      { value: "GENERATING", label: "生成中" },
    ],
  },
  {
    label: "异常",
    options: [{ value: "FAILED", label: "生成失败" }],
  },
  {
    label: "可领取",
    options: [{ value: "ACTIVE", label: "可领取" }],
  },
  {
    label: "已结束",
    options: [
      { value: "EXPIRED", label: "已过期" },
      { value: "VOIDED", label: "已作废" },
      { value: "REJECTED", label: "已驳回" },
      { value: "WITHDRAWN", label: "已撤回" },
    ],
  },
] as const;

/** 规范化数字金额显示（去掉后端小数末尾多余的 0，保留千分位）。 */
export function formatH6Decimal(raw: string): string {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return trimmed;
  const [wholeRaw, fracRaw = ""] = trimmed.split(".");
  const whole = wholeRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = fracRaw.replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

export interface H6MoneyItem {
  amount: string;
  unit: "USDT" | "UVT";
  text: string;
}

/** 将奖励拆分为金额项（USDT/UVT，永远完整显示不截断）和其余项（转盘票、试用设备）。 */
export function splitH6Rewards(rewards: H6Rewards): { money: H6MoneyItem[]; extras: string[] } {
  const money: H6MoneyItem[] = [];
  if (rewards.usdt) {
    const amount = formatH6Decimal(rewards.usdt);
    money.push({ amount, unit: "USDT", text: `${amount} USDT` });
  }
  if (rewards.uvt) {
    const amount = formatH6Decimal(rewards.uvt);
    money.push({ amount, unit: "UVT", text: `${amount} UVT` });
  }

  const extras: string[] = [];
  if (rewards.tickets !== null) extras.push(`转盘票 ${fmtNum(rewards.tickets)} 张`);
  if (rewards.productNo !== null && rewards.trialDays !== null) {
    extras.push(`试用设备 ${rewards.productName ?? rewards.productNo} ${fmtNum(rewards.trialDays)} 天`);
  }
  return { money, extras };
}

/** 金额单行渲染：至少把末 3 位数字与单位绑在同一不换行片段内，数字与单位永不拆开、绝不出现行首空格；仅 12 位整数等极端金额允许在数字前段内部折行。 */
export function H6MoneyAmount({
  amount,
  unit,
  plus = false,
  strong = false,
}: {
  amount: string;
  unit: "USDT" | "UVT";
  plus?: boolean;
  strong?: boolean;
}) {
  const numCls = strong ? "h6-main-strong" : undefined;
  const weakCls = strong ? "rd-weak" : undefined;
  const plusCls = weakCls ? `${weakCls} h6-money-plus` : "h6-money-plus";
  const unitCls = weakCls ? `${weakCls} h6-money-unit` : "h6-money-unit";

  if (amount.length <= 4) {
    return (
      <span className="h6-money-tail">
        {plus && (
          <>
            <span className={plusCls}>+</span>
            {" "}
          </>
        )}
        <span className={numCls}>{amount}</span>
        {" "}
        <span className={unitCls}>{unit}</span>
      </span>
    );
  }

  const tailStart = amount.length - 3;
  const head = amount.slice(0, tailStart);
  const tail = amount.slice(tailStart);

  return (
    <>
      {plus ? (
        <>
          <span className="h6-money-lead">
            <span className={plusCls}>+</span>
            {" "}
            <span className={numCls}>{head[0]}</span>
          </span>
          {head.length > 1 && (
            <span className={numCls ? `${numCls} h6-money-num` : "h6-money-num"}>{head.slice(1)}</span>
          )}
        </>
      ) : (
        <span className={numCls ? `${numCls} h6-money-num` : "h6-money-num"}>{head}</span>
      )}
      <span className="h6-money-tail">
        <span className={numCls}>{tail}</span>
        {" "}
        <span className={unitCls}>{unit}</span>
      </span>
    </>
  );
}

/** 批次表「每张内容」拆分：每个币种单独一行且永不省略，转盘票和试用设备接在后面（放不下可单行省略并给全文）。 */
export function formatBatchRewards(rewards: H6Rewards): { main: ReactNode; sub?: string; plain: string } {
  const { money, extras } = splitH6Rewards(rewards);

  if (money.length > 0) {
    const mainText = money.map((item) => item.text).join(" + ");
    const subText = extras.length > 0 ? extras.join(" · ") : undefined;
    return {
      main: (
        <span className="h6-reward-money">
          {money.map((item, idx) => (
            <span key={item.unit} className="h6-money-line">
              <H6MoneyAmount amount={item.amount} unit={item.unit} plus={idx > 0} strong />
            </span>
          ))}
        </span>
      ),
      sub: subText,
      plain: subText ? `${mainText} + ${subText}` : mainText,
    };
  }

  const [first, ...rest] = extras;
  const mainText = first ?? "—";
  const subText = rest.length > 0 ? rest.join(" · ") : undefined;
  return {
    main: (
      <span className="h6-main-strong h6-sub-ellipsis" title={mainText} aria-label={mainText}>
        {mainText}
      </span>
    ),
    sub: subText,
    plain: subText ? `${mainText} · ${subText}` : mainText,
  };
}

/** 领取记录表「整组内容」分项数组（每项内不断行，便于按「+」边界换行）。 */
export function formatClaimRewardParts(rewards: H6Rewards): string[] {
  const { money, extras } = splitH6Rewards(rewards);
  return [...money.map((item) => item.text), ...extras];
}

/** 领取记录表「整组内容」单行摘要。 */
export function formatClaimRewards(rewards: H6Rewards): string {
  const parts = formatClaimRewardParts(rewards);
  return parts.length > 0 ? parts.join(" + ") : "—";
}

/** 提交与批准次行文字。自动驳回写「提交 {提交人} · 未批准」，人工驳回保留「驳回 {人}」。 */
/** 「提交」和「批准 / 驳回 / 未批准」两段；列表有后台账号身份时分两行写（look-eh EH-2），其余地方用 formatBatchActors 连成一行。 */
export function batchActorLines(batch: H6Batch): readonly [string, string] {
  const maker = adminIdentityFullText(batch.makerIdentity, batch.maker ?? `管理员 #${batch.makerId}`);
  const checker = batch.checkerIdentity
    ? adminIdentityFullText(batch.checkerIdentity)
    : batch.checker ?? null;
  const makerLine = `提交 ${maker}`;
  if (batch.state === "REJECTED") {
    const isAutoReject = batch.checkResult !== null
      && (H6_REJECT_REASONS as readonly string[]).includes(batch.checkResult);
    if (isAutoReject) return [makerLine, "未批准"];
    if (checker) return [makerLine, `驳回 ${checker}`];
    if (batch.checkerId) return [makerLine, `驳回 #${batch.checkerId}`];
    return [makerLine, "未批准"];
  }
  if (batch.state === "PENDING" || batch.state === "WITHDRAWN") return [makerLine, "未批准"];
  if (checker) return [makerLine, `批准 ${checker}`];
  if (batch.checkerId) return [makerLine, `批准 #${batch.checkerId}`];
  return [makerLine, "未批准"];
}

export function formatBatchActors(batch: H6Batch): string {
  return batchActorLines(batch).join(" · ");
}

/** 批次是否已进入生成（用于判断已领/未领/已作废/已过期列是否显示数字还是「—」）。 */
export function batchHasGeneratedCodes(batch: H6Batch): boolean {
  if (batch.generated > 0) return true;
  return batch.state === "ACTIVE" || batch.state === "EXPIRED";
}

/** 审批自动检查结果的简洁中文说明（仅在需要提醒时展示在状态下方）。 */
export function formatCheckResultNote(batch: H6Batch): string | null {
  if (batch.state === "PENDING" && batch.checkResult === "GIFT_CODE_COVERAGE_UNAVAILABLE") {
    return "覆盖率读不出，仍待审";
  }
  if (batch.state === "REJECTED") {
    if (batch.checkResult === "GIFT_CODE_PRODUCT_UNAVAILABLE") return "试用商品不可选，自动驳回";
    if (batch.checkResult === "GIFT_CODE_OUT_OF_STOCK") return "试用库存不足，自动驳回";
    if (batch.checkResult === "GIFT_CODE_COVERAGE_BELOW_REDLINE") return "覆盖率不足，自动驳回";
  }
  return null;
}

/** 拆分后端打码串（XXXX****************YYYY）为前 4 位 + 分组圆点 + 后 4 位。 */
export function MaskedGiftCode({ code }: { code: string }) {
  const head = code.slice(0, 4);
  const tail = code.slice(-4);
  return (
    <span className="h6-mask" aria-label={code}>
      <span>{head}</span>
      <span className="h6-mask-dots" aria-hidden="true">•••• •••• •••• ••••</span>
      <span>{tail}</span>
    </span>
  );
}

const MIDDLE_ID_TAIL_LEN = 8;

function splitFixedMiddleId(value: string): { prefix: string; tail: string } | null {
  const dashIdx = value.indexOf("-");
  const prefix = dashIdx > 0 && dashIdx <= 4 ? value.slice(0, dashIdx + 1) : value.slice(0, 3);
  if (value.length <= prefix.length + 1 + MIDDLE_ID_TAIL_LEN) return null;
  return { prefix, tail: value.slice(-MIDDLE_ID_TAIL_LEN) };
}

/** 等宽单号 / 实例编号 / 批次号展示：放得下显示完整值，放不下显示固定前缀 +「…」+ 末 8 位，前后两段都不裁切、不留空隙；可见缩短片段与探针 aria-hidden，读屏通过 .rd-sr-only 读完整值。 */
export function MiddleIdText({
  value,
  className,
  reserveSibling = false,
  title,
}: {
  value: string;
  className?: string;
  reserveSibling?: boolean;
  title?: string;
}) {
  const parts = splitFixedMiddleId(value);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const probeRef = useRef<HTMLSpanElement>(null);
  const [shortened, setShortened] = useState(() => parts !== null);

  useLayoutEffect(() => {
    if (!parts) {
      setShortened(false);
      return;
    }
    const wrap = wrapRef.current;
    const probe = probeRef.current;
    const container = wrap?.parentElement;
    if (!wrap || !probe || !container) return;

    const measure = () => {
      let siblingWidth = 0;
      if (reserveSibling) {
        const cs = getComputedStyle(container);
        const gap = parseFloat(cs.columnGap || cs.gap || "0") || 0;
        for (const child of Array.from(container.children)) {
          if (child !== wrap && child instanceof HTMLElement) {
            siblingWidth += child.offsetWidth + gap;
          }
        }
      }
      const available = container.clientWidth - siblingWidth;
      const needed = probe.scrollWidth;
      setShortened(available > 0 ? needed > available + 0.5 : true);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    if (reserveSibling) {
      for (const child of Array.from(container.children)) {
        if (child !== wrap && child instanceof HTMLElement) observer.observe(child);
      }
    }
    let cancelled = false;
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [value, parts !== null, reserveSibling]);

  return (
    <span
      ref={wrapRef}
      className={className ? `h6-mid-id ${className}` : "h6-mid-id"}
      data-mono=""
      data-shortened={shortened ? "" : undefined}
      title={title ?? value}
    >
      {shortened && parts ? (
        <>
          <span className="h6-mid-fixed" aria-hidden="true">
            <span>{parts.prefix}</span>
            <span>{"\u2026"}</span>
            <span>{parts.tail}</span>
          </span>
          <span className="rd-sr-only">{value}</span>
        </>
      ) : (
        <span className="h6-mid-full">{value}</span>
      )}
      {parts && (
        <span
          ref={probeRef}
          className={shortened ? "h6-mid-probe rd-cell-clip" : "h6-mid-probe"}
          aria-hidden="true"
        >
          {value}
        </span>
      )}
    </span>
  );
}

/** 领取单号等宽展示：有空间时完整显示，放不下时显示固定「GC-…」加末 8 位，悬停可读全文。 */
export function ClaimIdText({ claimId }: { claimId: string }) {
  return <MiddleIdText value={claimId} reserveSibling />;
}

/** 领取记录中的试用设备当前状态映射（仅识别 USER_STOPPED / EXPIRED，其余统一「已结束」，不露原码）。 */
export function formatClaimDeviceState(claim: Pick<H6Claim, "deviceState" | "endReason">): string {
  if (claim.deviceState === "ACTIVE") return "试用中";
  if (claim.deviceState === "ENDED") {
    const reason = claim.endReason?.trim();
    if (reason === "EXPIRED") return "已到期收回";
    if (reason === "USER_STOPPED") return "用户提前停用";
    return "已结束";
  }
  return "—";
}

/** 领取记录试用设备的结束时间语义（开始时间即首列领取时间，不重复；试用中取计划结束 endsAt，已结束取实际结束 endedAt）。 */
export function getClaimDeviceEndTime(
  claim: Pick<H6Claim, "deviceState" | "endsAt" | "endedAt">,
): { prefix: string; timeValue: string } | null {
  if (claim.deviceState === "ACTIVE" && claim.endsAt) {
    return { prefix: "至 ", timeValue: claim.endsAt };
  }
  if (claim.deviceState === "ENDED" && claim.endedAt) {
    return { prefix: "", timeValue: claim.endedAt };
  }
  return null;
}

/**
 * 跳转 A2「操作记录与审批」待审批队列。
 * 待接线：待 A2 侧合入 H6 提案深链定位（ticket / returnTo 参数）后，可自动高亮对应审批单并展示「← 返回礼品码」。
 */
export function h6A2Href(batch: Pick<H6Batch, "proposalId" | "batchId">, returnTo?: string): string {
  const params = new URLSearchParams({
    tab: "pending",
    domain: "H",
    ticket: batch.proposalId,
    object: batch.batchId,
  });
  if (returnTo && returnTo.startsWith("/growth/gift-codes")) {
    params.set("returnTo", returnTo);
  }
  return `/platform/audit?${params.toString()}`;
}

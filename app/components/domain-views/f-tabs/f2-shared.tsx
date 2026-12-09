"use client";

/**
 * F2 团队奖励设置的共用小件：层名、取值、示例金额、七层对比图、本页确认框。
 * 只排界面：读的数和提交函数都来自外壳 ctx，请求内容和判断照旧。
 */
import { f2ProposalAuthority, f2Recovery } from "@/lib/admin/f2-approval";
import { fConfirmRecovery } from "./f-recovery-state";
import { useFReconfirmations } from "@/lib/admin/f-reconfirmation";
import { fProposalEndText } from "./f-release";
import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { isA2OutcomeUncertainError } from "@/lib/admin/a2-client";
import { missingPermissionText } from "@/lib/admin/operation-confirm-error";
import type { FViewCtx } from "./types";
import { BlockState, ColumnChart, Explain, Fact, Facts, Change } from "@/app/components/rd";
import { ConfirmReadConflict } from "@/lib/admin/h-conflict-review";
import { compareEditDecimals, normalizeEditDecimal, OperationConfirmModal, type BusinessFormSpec, type BusinessFormValue, type EditSpec, type IconName, type OperatorBriefKind } from "../design-kit";
import { F2_DEPTH_GATE_LAYERS } from "@/lib/admin/f2-depth-gate";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import type { F2UnilevelRate } from "@/lib/admin/f1-client";
import type { DirectReferralPolicy } from "@/lib/admin/direct-referral-policy";

export const LAYERS = F2_DEPTH_GATE_LAYERS;
export type Layer = (typeof LAYERS)[number];
export const F2_RATE_UNCHANGED = "和当前值一样，没有改动";

export function f2L1NexSplitReadonlyReason(policy: DirectReferralPolicy | null) {
  return policy?.sevenLayerEnabled && policy.purchaseSplit.enabled ? "已停用：好友购买奖励改用币种拆分" : undefined;
}

/** 示例订单金额，只做演示，不是真实数据。 */
export const SAMPLE_ORDER = 1000;

/** 两个不带符号的小数相乘，按整数算，不经浮点；去掉末尾 0。 */
export function f2DecimalTimes(a: string, b: string) {
  const [aWhole, aFraction = ""] = a.split(".");
  const [bWhole, bFraction = ""] = b.split(".");
  const scale = aFraction.length + bFraction.length;
  const digits = (BigInt(aWhole + aFraction) * BigInt(bWhole + bFraction)).toString().padStart(scale + 1, "0");
  const fraction = digits.slice(digits.length - scale).replace(/0+$/, "");
  return `${digits.slice(0, digits.length - scale)}${fraction ? `.${fraction}` : ""}`;
}

/** 示例订单里这一层分到的 USDT（订单 × 比例 ÷ 100）。 */
export const f2SampleUsdt = (pct: string) => f2DecimalTimes(pct, String(SAMPLE_ORDER / 100));

export function fixedLayerUvtSample(pct: string | null, factor: string | null) {
  const normalized = factor && normalizeEditDecimal(factor);
  return pct !== null && normalized && !normalized.startsWith("-")
    ? f2DecimalTimes(f2SampleUsdt(pct.trim()), normalized) : null;
}

/** 每一层是谁：运营看得懂的叫法，全页和确认框一致。 */
export const LAYER_WHO: Record<Layer, string> = {
  L1: "好友",
  L2: "好友的好友",
  L3: "第 3 层",
  L4: "第 4 层",
  L5: "第 5 层",
  L6: "第 6 层",
  L7: "第 7 层",
};

/** 时间写到分钟（TX-25），后面标一次时区；空值不显示。 */
export function stamp(value: string | null | undefined) {
  const text = formatBusinessTimeCompact(value, "");
  return text ? `${text}（${businessZone().label}）` : "—";
}

export function f2StaleTitle(readAt: number) {
  return `以下是 ${stamp(new Date(readAt).toISOString())} 的数据，刷新失败`;
}

/** 后端的「未配置」占位和空串都按没配。 */
export function configuredValue(raw: string | undefined) {
  const value = raw?.trim() ?? "";
  return value === "__UNCONFIGURED__" ? "" : value;
}

export function layerPauseState(raw: string | undefined): "on" | "off" | "unset" | "invalid" {
  const flag = raw?.toLowerCase();
  const configured = configuredValue(raw);
  // Match UnilevelCommissionService.isLayerPaused, which trims only the numeric flag.
  if (flag === "true" || flag === "on" || configured === "1") return "on";
  if (configured === "off") return "off";
  return configured ? "invalid" : "unset";
}

/** 去掉末尾补的 0，不舍入真实小数位；千分位只加在整数部分。 */
export function num(value: number | string | null, minDecimals = 0) {
  if (value === null) return "—";
  const text = typeof value === "number" ? String(value) : value.trim();
  const [int, dec = ""] = text.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const decimals = dec.padEnd(minDecimals, "0");
  return decimals ? `${grouped}.${decimals}` : grouped;
}

/** 第 1、2 层是不是按受益人等级取比例（F2-RANK-WIRE：判定由逻辑项按回包设）。 */
export const f2Ranked = (ctx: FViewCtx) => ctx.f2PurchaseBaseRateSource === "BENEFICIARY_RANK";

/** 两个百分数字符串相加（按 4 位小数算，不出浮点尾巴）。 */
export function pctAdd(a: string, b: string) {
  const units = (value: string) => { const [whole, fraction = ""] = value.split("."); return Number(whole) * 10000 + Number(fraction.padEnd(4, "0").slice(0, 4)); };
  const total = units(a) + units(b);
  const whole = Math.floor(total / 10000), fraction = String(total % 10000).padStart(4, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}
/** 百分数乘示例订单（1,000 USDT）分到多少 USDT：小数点右移一位，不走浮点。 */
export function pctSample(pct: string) {
  const [whole, fraction = ""] = pctAdd(pct, "0").split(".");
  const shifted = `${whole}${fraction[0] ?? "0"}`.replace(/^0+(?=\d)/, "");
  const rest = fraction.slice(1);
  return rest ? `${shifted}.${rest}` : shifted;
}

/** 第 1、2 层按等级时：这一层的一段比例（九级最低到最高）；读不到时 null。 */
export function rankedRange(ctx: FViewCtx, level: Layer) {
  const range = ctx.f2RankPurchaseRange;
  if (!range || (level !== "L1" && level !== "L2")) return null;
  return level === "L1" ? range.l1 : range.l2;
}
/** 一段数：百分比写「4%–8%」，金额写「40–80 USDT」；两头一样只写一个。 */
export const rangeText = (low: string, high: string, unit: "%" | "USDT" = "%") => low === high ? (unit === "%" ? `${num(low)}%` : `${num(low)} USDT`)
  : unit === "%" ? `${num(low)}%–${num(high)}%` : `${num(low)}–${num(high)} USDT`;

/** 示例订单里这一层按比例分到多少 USDT。 */
export const sampleUsdt = (pct: number | null) => pct === null ? null : SAMPLE_ORDER * pct / 100;

export function layerRate(rates: readonly F2UnilevelRate[], level: Layer) {
  return rates.find((row) => row.l === level) ?? null;
}

export function changedF2Rates(before: readonly F2UnilevelRate[], latest: readonly F2UnilevelRate[]) {
  return LAYERS.flatMap(level => {
    const opened = layerRate(before, level);
    const current = layerRate(latest, level);
    return (["usdtText", "nexText"] as const).flatMap(field => {
      const from = opened?.[field] ?? "", to = current?.[field] ?? "";
      if (from === to || compareEditDecimals(from, to) === 0) return [];
      const usdt = field === "usdtText";
      return [{
        key: usdt ? `F.unilevel.${level}` : `F.unilevel.nex.${level}`,
        label: `${level} ${usdt ? "USDT 比例" : "UVT 奖励系数"}`,
        value: to ? `${to}${usdt ? "%" : ""}` : "未配置",
      }];
    });
  });
}

/** 七层按比例的对比柱图：确认框里看「现在」和「改后」每层各占订单多少。 */
export function LayerCompare({ rates, level, next, field, ranked }: { rates: F2UnilevelRate[]; level: Layer; next: string | null; field: "usdt" | "nex"; ranked?: boolean }) {
  const data = LAYERS.flatMap((layer) => {
    const row = layerRate(rates, layer);
    if (!row) return [];
    if (field === "usdt") {
      const after = layer === level ? next === null ? null : Number(next) : row.usdt;
      return row.usdt === null || after === null ? [] : [{ key: layer, tick: layer, values: [row.usdt, after] }];
    }
    const before = fixedLayerUvtSample(row.usdtText, row.nexText);
    const after = layer === level ? fixedLayerUvtSample(row.usdtText, next) : before;
    if (before === null || after === null) return [];
    return [{ key: layer, tick: layer, values: [Number(before), Number(after)], valueLabels: [`${num(before)} UVT`, `${num(after)} UVT`] }];
  });
  const unit = field === "usdt" ? "%" : " UVT";
  return (
    <div className="f2-compare">
      <p className="f2-compare-title">{field === "usdt" ? ranked ? "第 3–7 层占订单的比例" : "每层占订单的比例" : ranked ? "第 3–7 层另发的 UVT（示例订单）" : `示例 ${num(SAMPLE_ORDER)} USDT 订单每层另发的 UVT`}
        {ranked && <Explain label="图里有哪几层" content="第 1、2 层按受益人等级取比例，不在图里。" />}</p>
      <ColumnChart label={field === "usdt" ? "七层比例：现在和改后" : "七层另发 UVT：现在和改后"} height={120}
        series={[{ label: "现在", slot: "other" }, { label: "改后", slot: 4 }]}
        format={(value) => `${num(value)}${unit}`} data={data} />
    </div>
  );
}

/** 「你填的」和「批准后实际执行」写在一起，看得出差 100 倍这种错（BUG-428）。 */
export function rateMeaning(value: string) {
  const pct = Number(value);
  if (!value.trim() || !Number.isFinite(pct)) return null;
  return `${num(value)}%，每 100 USDT 订单发 ${num(value)} USDT`;
}

export function totalFacts(rates: F2UnilevelRate[], level: Layer, next?: number) {
  const complete = LAYERS.every(layer => rates.some(row => row.l === layer && row.usdt !== null));
  const before = complete ? rates.reduce((sum, row) => sum + row.usdt!, 0) : null;
  const after = complete && next !== undefined ? rates.reduce((sum, row) => sum + (row.l === level ? next : row.usdt!), 0) : before;
  return { before, after };
}

export type F2Confirm = {
  slot: string;
  /** 记进操作记录的动作名，和旧页面一致。 */
  action: string;
  title: ReactNode;
  briefKind: OperatorBriefKind;
  amplify: boolean;
  detail: ReactNode;
  completionCopy?: string;
  coverageCheck: string;
  coverageLead?: ReactNode;
  edit?: EditSpec;
  initial?: BusinessFormValue;
  draft?: import("@/lib/admin/pending-mutation-store").PendingMutationRecord;
  businessForm?: BusinessFormSpec;
  facts?: ReactNode | ((value?: string) => ReactNode);
  content?: ReactNode;
  rankReview?: (range: FViewCtx["f2RankPurchaseRange"]) => Pick<F2Confirm, "facts" | "content">;
  conflictReview?: ReactNode;
  statedBrief?: { impact: string; check: string };
  confirmTone?: "primary" | "danger";
  confirmLabel?: string;
  effect?: ReactNode;
  /** 标题前的图标；不传时照共用确认框的默认（VS-101）。 */
  icon?: IconName;
  /** 弹窗外层类名：f2-confirm 时事实块两项一行（DT-27）。 */
  dialogClassName?: string;
  /** 原来的提交路径：外壳的写函数，原样调用。 */
  submit: (reason: string, newValue?: string, businessValue?: BusinessFormValue) => Promise<void>;
  /** 提交成功后的提示；不传就不提示（提交函数自己提示了）。 */
  done?: string;
};

export function F2DirectPolicyLink({ onNavigate }: { onNavigate?: () => void }) {
  const navigate = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!onNavigate || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    onNavigate();
  };
  return <a className="rd-link f2-nowrap" href="#f2-friend" onClick={navigate}>去好友奖励政策 →</a>;
}

/** 本页确认框。提交走 submit，失败交还给框（框里留着输入、显示原因或结果未知）。 */
export function F2ConfirmModal({ spec, ctx, coverage, onClose, onGoToDirectPolicy, toast }: {
  spec: F2Confirm;
  ctx: FViewCtx;
  coverage?: { coverageRatio: number; redlinePct: number };
  onClose: () => void;
  onGoToDirectPolicy: () => void;
  toast: (message: string) => void;
}) {
  const original = ctx.f2ProposalRecord(spec.slot);
  const command = useRef(original?.commandKey);
  const settled = useFReconfirmations("F2").some(row => row.commandKey === command.current);
  const recovering = !!original && !original.ticket;
  const recoveringLayer = recovering && /^f-config:F\.unilevel\.(?:nex\.)?L[1-7]$/.test(spec.slot);
  const splitReadonly = !recovering && spec.slot === "f-config:F.unilevel.nex.L1" && !!f2L1NexSplitReadonlyReason(ctx.f2DirectPolicy);
  const originalBefore = recoveringLayer ? configuredValue(original.request?.beforeValue ?? original.spec.before) : "";
  const originalAfter = recoveringLayer ? original.request?.afterValue ?? original.spec.after : "";
  const originalUnit = spec.slot.startsWith("f-config:F.unilevel.nex.") && spec.edit?.unit;
  const unitSuffix = originalUnit ? " " + originalUnit : "";
  const hasOriginalBefore = !!originalBefore && originalBefore !== "—";
  const originalAmplifies = recoveringLayer && hasOriginalBefore && (original.request?.amplifies ?? original.spec.amplifies);
  const rankRange = ctx.f2RankRangeLoading || ctx.f2RankRangeError ? null : ctx.f2RankPurchaseRange;
  const reviewed = spec.rankReview?.(rankRange);
  const facts = recoveringLayer ? <Facts>
    {hasOriginalBefore ? <ChangeFact k="原申请" from={originalBefore + unitSuffix} to={originalAfter + unitSuffix} /> : <Fact k="原申请新值">{originalAfter + unitSuffix}</Fact>}
    {hasOriginalBefore && <Fact k="方向">{originalAmplifies ? "调高" : "调低"}</Fact>}
  </Facts> : reviewed?.facts ?? spec.facts;
  const statedBrief = recoveringLayer ? {
    impact: "另一位超级管理员批准后，按原申请更新这一层的奖励设置，已经算好的订单不重算。",
    check: originalAmplifies ? spec.coverageCheck : "核对原申请的内容和操作理由。",
  } : spec.statedBrief;
  const saved = () => {
    const record = ctx.f2ProposalRecord(spec.slot);
    return record?.commandKey === command.current ? record : undefined;
  };
  const checkRankRange = async () => {
    const latest = await ctx.refreshF2RankRange();
    if (!latest?.range) {
      const message = "九级比例没读到，暂不能提交";
      throw new ConfirmReadConflict({
        preserveReason: true,
        readLatest: async () => {
          const result = await ctx.refreshF2RankRange();
          if (!result?.range) throw new Error(result?.error ?? message);
          return true;
        },
        renderNotice: retry => <BlockState state="error" compact title="九级比例加载失败"
          detail={latest?.error ?? message} onRetry={retry} />,
      }, message);
    }
    // The rank reader returns canonical decimal strings with the same units on every read.
    if (JSON.stringify(latest.range) !== JSON.stringify(rankRange)) {
      throw new ConfirmReadConflict(undefined, "九级比例已更新，按最新值核对后再确认。", false, true);
    }
  };
  useEffect(() => { if (settled) onClose(); }, [settled, onClose]);
  return (
    <OperationConfirmModal briefKind={spec.briefKind} action={spec.action} title={spec.title} detail={recoveringLayer ? undefined : spec.detail}
      permissionDeniedDetail={missingPermissionText(f2ProposalAuthority(spec.slot) === "network_f2_royalty_rate" ? "团队奖励比例" : "团队奖励规则", "发起审批")}
      amplifies={recoveringLayer ? originalAmplifies : spec.amplify} coverage={coverage} edit={recoveringLayer ? undefined : spec.edit} businessForm={spec.businessForm}
      facts={facts} content={recoveringLayer ? undefined : splitReadonly ? <F2DirectPolicyLink onNavigate={onGoToDirectPolicy} /> : reviewed?.content ?? spec.content} statedBrief={statedBrief} effect={spec.effect} icon={spec.icon ?? (recoveringLayer ? "sliders" : undefined)} className={spec.dialogClassName}
      hideProposalPreview={splitReadonly}
      completionCopy={spec.completionCopy} coverageCheck={spec.coverageCheck} coverageLead={recoveringLayer ? undefined : spec.coverageLead}
      confirmTone={spec.confirmTone} confirmLabel={spec.confirmLabel ?? "提交审批"} reasonPlaceholder="例如：工单号、调整依据"
      getPendingBusinessValue={() => spec.initial}
      getPendingReason={() => {
        const original = saved();
        return original && !original.ticket ? original.request?.reason ?? original.spec.reason : undefined;
      }}
      inputsFrozen={!!spec.conflictReview}
      blockedReason={spec.conflictReview ?? (recovering ? undefined : ctx.f2WriteBlocked(spec.slot))}
      getPendingRecovery={() => {
        const record = saved();
        return record && fConfirmRecovery(f2Recovery, record, record.canQuery ? async () => {
          const ticket = await ctx.queryF2Proposal(spec.slot);
          if (!ticket) return;
          if (ticket.status !== "pending") toast(fProposalEndText(ticket.status));
          onClose();
        } : undefined);
      }}
      onClose={onClose}
      onConfirm={async (reason, newValue, businessValue) => {
        try {
          if (command.current) {
            if (!saved()) throw new Error("PENDING_REPLAY_BLOCKED");
            await ctx.retryF2Proposal(spec.slot);
            onClose();
            return;
          }
          if (spec.rankReview) await checkRankRange();
          try { await ctx.runFContinuation(spec.draft?.commandKey, () => spec.submit(reason, newValue, businessValue)); }
          finally { command.current = ctx.f2ProposalRecord(spec.slot)?.commandKey; }
        } catch (error) {
          if (error instanceof Error && error.message === F2_RATE_UNCHANGED) return;
          if (isA2OutcomeUncertainError(error)) throw new Error("申请结果未知，请先查询原操作。");
          throw error;
        }
        if (spec.done) toast(spec.done);
        onClose();
      }} />
  );
}

/** 确认框事实块里常用的一行：现在 → 改后。 */
export function ChangeFact({ k, from, to }: { k: string; from: ReactNode; to?: ReactNode }) {
  return <Fact k={k}>{to === undefined ? from : <Change from={from} to={to} />}</Fact>;
}

export { Facts, Fact, Change };

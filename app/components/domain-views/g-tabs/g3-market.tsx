"use client";
import { permName } from "@/lib/admin/rbac-labels";
import { operatorCopyText } from "@/lib/admin/operator-copy";

import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { fmtConfigPct, amountDisplay } from "@/lib/format";
import { businessStamp, businessZone, formatBusinessTimeCompact, businessClock } from "@/lib/admin/business-time";
import { expiredTag, GRecoveryNotice, pendingTag, unknownTag, type GRecoveryRow } from "./g-recovery";
/**
 * G3 UVT 价格管理（改版，RdPage）。数据来自后端 /api/admin/market/nex/curve 与 /curve/history。
 * 首屏回答「现在价格多少、怎么来的、接下来七天怎么走」：结论一句、四个数、七天计划（走势图 + 逐日表）、最近 24 小时价格和运行方式。
 * 少用的「应急改现价」和后端还没使用的参数收进折叠。读取和既定界面保留；写入保存完整原请求并按原命令号恢复。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  Activity, CalendarRange, CircleHelp, CircleSlash, Info, Clock3, Coins, Lock, PauseCircle, Pencil, PinIcon, RefreshCw, ShieldCheck, SlidersHorizontal, Star, TrendingDown, TrendingUp, TriangleAlert, Zap,
} from "lucide-react";
import {
  AdminIdentityInline, BlockState, Button, Change, Conclusion, ConfigList, ConfigRow, Explain, Fact, Facts, Figure, Fold, IconButton, Notice, PageHeader, Panel,
  RdPage, ListBand, StatusTag, Table, Td, Th, TrendLines, ListTime,
} from "@/app/components/rd";
import {
  fetchG3MarketHistory,
  fetchG3MarketReadOverview,
  g3NumberText,
  serializeG3Frames,
  type G3CurveField,
  type G3HistoryPoint,
  type G3Overview,
  type G3ReadOverview,
  type G3ObjectReadState,
  type G3OverrideKey,
  type G3ScheduleExecutionRead,
} from "@/lib/admin/g3-client";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { useReach } from "@/lib/nav/use-reach";
import {
  executeG3MarketChange, canWriteG3MarketChange, g3MarketCommandExpired, g3MarketFailureCode, g3MarketObjectKey,
  g3MarketObjectReadState, g3MarketReadBlockedCode, g3RuntimeApproval,
  G3_ENVIRONMENT_FORBIDDEN, listG3MarketCommands, pendingG3MarketCommand, refreshG3MarketApprovals,
  G3ReplayRejectedError, g3ApprovalAcknowledgement, g3ReplayRejection, g3ReleaseSnapshot, g3WeeklyWriteBlock, releaseG3RejectedCommand,
  type G3MarketChange, type G3DirectChange, type G3ReviewedChange, type G3PendingCommand, type G3CommandResult,
} from "@/lib/admin/g3-market-command";
import { OperationConfirmModal, usePendingReplayDeadline, useToast, type EditSpec, type OperatorBriefKind } from "../design-kit";
import { G3_EXPIRED_DIRECT_READ, G3_READBACK_NOTE, G3MarketConfirm, G3_TUNING_FORBIDDEN } from "./g3-market-confirm";
import { G3ScheduleResult } from "./g3-schedule-result";
import { RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { recoveryTitle, TechInfo } from "../recovery-panel";
import { rejectedTag, useVerifiedRelease, VerifiedReleaseButton } from "../verified-release";

/** 本页的共用确认框请求：action 照旧是记进操作记录的名字，title 只写动作和对象（VS-101）。 */
type G3ConfirmReq = {
  briefKind: OperatorBriefKind;
  action: string;
  title: string;
  detail: ReactNode;
  amplifies?: boolean;
  coverage?: { coverageRatio: number; redlinePct: number };
  coverageCheck?: string;
  coverageLead?: ReactNode;
  edit?: EditSpec;
  effect?: ReactNode;
  facts?: ReactNode | ((value?: string) => ReactNode);
  statedBrief?: { impact: string; check: string };
  completionCopy?: string;
  confirmLabel?: string;
  reasonPlaceholder?: string;
  change: G3DirectChange;
  runtimeApproval?: (value: string) => ReturnType<typeof g3RuntimeApproval>;
  value?: string;
  success: string;
};

/** Object states use the authoritative GET when present, plus saved unknown commands. */
export type G3ObjectState = { kind: "unknown" | "approval" | "locked"; detail: ReactNode; verification: "current" | "last-observation"; observedAt: number };

/** lookups：查无或没查成的连续次数（含打开页面时那次），同样的结果再查一次时行上看得出查过了。 */
type ApprovalObservation = { verifiedAt?: number; lookupNote?: string; lookups?: number };

function isCurrentApproval(observation?: ApprovalObservation) {
  return observation?.verifiedAt !== undefined && !observation.lookupNote;
}

const PROBABILITY_TUNING_RULE = "上涨概率仅可在开发环境调整。";
const FIELD_NAME: Record<G3CurveField, string> = { targetPrice: "目标价", pumpProbability: "上涨概率", volatilityPct: "波动幅度" };
/** 已停用的三个单独设置（后端 cb7fe037）。七天计划里每天的波动幅度不在内。 */
const RETIRED_OVERRIDE_NAME = { volatilityPct: "当前波动幅度", oracle: "价格来源", deviationPct: "偏离告警阈值" } as const;
const CONTROL_ORDER = ["pin", "schedule", "loop"];
/** 按原操作重试成功后的提示：原操作已完成，页面在重读，读到之前不能发起新修改。 */
const REREAD_TEXT = "原操作已完成，正在加载最新 UVT 价格";
const RUNTIME_PRICE_UNAVAILABLE = "现价暂不可用，无法判断是否提价，请刷新后再试。";
/** 结果未知的那句：原操作提醒里已经有一行，不再用「操作失败」或页面提示条重复。 */
// 只剩字符串时（页面上的 error）按开头认结果未知：A2 发起申请丢回包的句子以「结果未知，可能已经提交」开头。
const UNKNOWN_TEXT = /^(提交结果未知|结果未知，可能已经提交)/;
/** 概览读到后焦点的落点：价格摘要这一块（旧概览提示条、首次失败卡读到后都卸下，ST-56）。 */
const G3_SUMMARY = { get current() { return document.querySelector<HTMLElement>('.rd-stats[aria-label="UVT 价格摘要"]'); } };

function messageOf(error: unknown) {
  return displayAdminError(error);
}

/** 这次读取里读不到的两样：现价、兑付覆盖率。旧后端不带这两个标记，都按读得到。 */
type G3ReadGaps = { price: boolean; coverage: boolean };
const NO_GAPS: G3ReadGaps = { price: false, coverage: false };

/**
 * 编辑和确认框沿用完整读数：缺价按本页原来的「现价不大于 0 = 读不到」写进去（旧后端缺价就回 0），
 * 不拿它显示、算差额或当改现价的原值；覆盖率读不准时数字只占位，显示和判断都看 gaps。
 */
function readBaseline(read: G3ReadOverview): { overview: G3Overview; gaps: G3ReadGaps } {
  const gaps = {
    price: read.priceAvailable === false || read.currentPrice === null || read.overrides.currentPrice === null,
    coverage: read.coverage.reliable === false || read.coverage.coverageRatio === null || read.coverage.redlinePct === null || read.coverage.redlineBreached === null,
  };
  return { gaps, overview: { ...read, currentPrice: read.currentPrice ?? 0,
    overrides: { ...read.overrides, currentPrice: read.overrides.currentPrice ?? 0 },
    coverage: { ...read.coverage, coverageRatio: read.coverage.coverageRatio ?? 0, redlinePct: read.coverage.redlinePct ?? 0, redlineBreached: read.coverage.redlineBreached ?? false } } };
}

/** 价格按全站金额写法：最多八位小数（后端 scale 8），去掉末尾 0、整数不写小数点。 */
function price(value: number) {
  return amountDisplay(value, 8);
}

/** 0–1 的比例，最多六位小数。 */
function ratio(value: number) {
  return value.toLocaleString("en-US", { maximumFractionDigits: 6 });
}

/** 百分数点（2 表示 ±2%），最多八位小数。 */
function pctText(value: number | null) {
  return value === null ? null : `${value.toLocaleString("en-US", { maximumFractionDigits: 8 })}%`;
}

function rawValue(value: number | null) {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "";
}

function frameValue(frame: G3Overview["frames"][number], field: G3CurveField) {
  if (field === "targetPrice") return frame.targetPrice;
  if (field === "pumpProbability") return frame.pumpProbability;
  return frame.volatilityPct;
}

function fieldText(field: G3CurveField, value: number) {
  if (field === "targetPrice") return `${price(value)} USDT`;
  if (field === "volatilityPct") return `±${pctText(value)}`;
  return ratio(value);
}

function controlValue(overview: G3Overview, key: string) {
  return overview.controls.find((control) => control.key === key)?.value || "—";
}

function changePct(points: number[]) {
  const first = points[0] || 0;
  const last = points[points.length - 1] || 0;
  if (first <= 0) return 0;
  return ((last - first) / first) * 100;
}

/** 采样时间按业务时区写成「2026-11-13 09:30」，时区在区块里写一次。 */
function sampleText(value: string) {
  return formatBusinessTimeCompact(value, "—");
}

/** 和 TrendLines 同一条取刻度的规则：最后一个时刻不在等距格上时，它和倒数第二个会挤在一起，页面藏掉倒数第二个。 */
function ticksCrowded(count: number) {
  const every = count <= 8 ? 1 : count <= 16 ? 2 : Math.ceil(count / 8);
  return (count - 1) % every !== 0;
}

export function deriveG3RuntimeStatus(paused: boolean, pinValue: string) {
  const pin = pinValue.trim().toUpperCase();
  if (paused) {
    return {
      label: "已暂停",
      detail: "不再自动推进；应急改现价和固定生效日仍会发布价格。",
      tone: "bad",
    };
  }
  if (/^D[1-7]$/.test(pin)) {
    return {
      label: `已固定在 ${pin}`,
      detail: "价格固定用这一天的设置，不再自动切换到下一天。",
      tone: "warn",
    };
  }
  return {
    label: "按计划自动运行",
    detail: "每天按设定时间自动切换到下一天的价格。",
    tone: "",
  };
}

/** 后端读到的锁：哪张单、谁发起、什么时候。df26b572 起七天计划和现价也和其他项一样，锁着时调低也不能直接改。 */
function lockDetail(state: G3ObjectReadState): ReactNode {
  const ticket = state.pendingOperationId;
  return <>
    <p>{state.pendingApproval ? "有一张申请在等另一位超级管理员批准。" : "被一张审批锁住，单号没读到。"}</p>
    {ticket && <p>审批单 <span data-mono="">{ticket}</span></p>}
    {ticket && <p><AdminIdentityInline identity={state.pendingOperatorIdentity} fallback={state.pendingOperator ?? "发起人没读到"} /> · {state.pendingCreatedAt ? `${formatBusinessTimeCompact(state.pendingCreatedAt, "—")}（${businessZone().label}）提交` : "提交时间没读到"}</p>}
    <p>这张单批准、驳回或撤回之前，这一项不能再改。</p>
    {ticket && <p>到「操作记录与审批」按单号找这张单。</p>}
  </>;
}

function ObjectTag({ state }: { state?: G3ObjectState }) {
  if (!state) return null;
  if (state.verification === "last-observation") return <StatusTag tone="warn" icon={state.kind === "locked" ? Lock : Clock3} explain={state.detail}>上次观察</StatusTag>;
  if (state.kind === "unknown") return <StatusTag tone="warn" icon={CircleHelp} explain={state.detail}>结果未知</StatusTag>;
  if (state.kind === "approval") return <StatusTag tone="warn" icon={Clock3} explain={state.detail}>待审批</StatusTag>;
  return <StatusTag tone="warn" icon={Lock} explain={state.detail}>审批锁定中</StatusTag>;
}

/** New edits and recovered direct commands use the same existing confirmation contents. */
function directConfirmation(change: G3DirectChange, value: string | undefined, overview: G3Overview | null, coverageKnown: boolean, original?: G3PendingCommand): G3ConfirmReq {
  const current = change.current;
  const priceMissing = !overview || !(overview.currentPrice > 0);
  const runtimeApproval = (selected: string) => g3RuntimeApproval(overview, change, selected);
  const curDay = overview ? overview.activeDayIndex + 1 : undefined;
  const coverageRead = coverageKnown ? overview : null;
  const cov = coverageRead?.coverage.coverageRatio.toFixed(1) ?? "—";
  const redline = coverageRead ? fmtConfigPct(coverageRead.coverage.redlinePct) : "—";
  const coverageSnapshot = coverageRead ? { coverageRatio: coverageRead.coverage.coverageRatio, redlinePct: coverageRead.coverage.redlinePct } : undefined;
  const scheduleControl = overview?.controls.find(row => row.key === "schedule");
  const scheduleMissing = scheduleControl?.value === "";
  const pinV = overview ? controlValue(overview, "pin") : "—";
  const pinned = /^D[1-7]$/.test(pinV.trim().toUpperCase());
  const loopStop = overview ? controlValue(overview, "loop") === "停在末值" : false;
  if (change.action === "curve-cell") {
    const { dayIndex, field } = change;
    return { briefKind: "config",
      action: `修改一周价格计划 · D${dayIndex + 1} · ${FIELD_NAME[field]}`,
      title: `D${dayIndex + 1} 波动幅度的原操作`,
      detail: <>七天波动幅度已停用，不能再改。这里只查原操作的结果。</>,
      effect: <StatusTag tone="neutral" icon={CircleSlash}>已停用</StatusTag>,
      facts: <Facts>
        <Fact k="原操作改的是">D{dayIndex + 1} 的计划波动幅度（2 表示 ±2%）</Fact>
        <Fact k="现在用不用">已停用，不影响价格和兑换</Fact>
        <Fact k="按原操作重试">执行过就给出原结果，没执行过会被拒绝</Fact>
      </Facts>,
      statedBrief: { impact: "只核对或按原操作重试，不会产生新的修改。", check: "核对原操作的内容和提交时间。" },
      amplifies: false,
      confirmLabel: "按原操作重试",
      edit: { kind: "number", current, min: 0, max: 20, step: 0.01, disallowCurrent: true, unit: "%", hint: "0–20，最多两位小数" },
      change,
      success: `D${dayIndex + 1} 波动幅度的原操作已有结果`,
    };
  }
  if (change.action === "control") {
    const { key } = change;
    const name = key === "pin" ? "锁定生效日期" : "运行完一轮后循环或停在末值";
    const ctlOptions: Record<string, string[]> = { pin: ["未钉住", "D1", "D2", "D3", "D4", "D5", "D6", "D7"], loop: ["循环", "停在末值"] };
    const pinFacts = (value?: string) => {
      const day = value && /^D[1-7]$/.test(value) ? Number(value.slice(1)) - 1 : -1;
      const target = day >= 0 ? overview?.frames[day]?.targetPrice : undefined;
      const approval = original ? original.request.kind === "approval" : value && runtimeApproval(value);
      return <Facts>
        {target !== undefined ? <>
          <Fact k="选了之后"><Change from={priceMissing ? "暂不可用" : `${price(overview!.currentPrice)} USDT`} to={approval || original ? `${price(target)} USDT（${value} 目标价）` : `${price(target)} USDT（打开时读到的 ${value} 目标价）`} /></Fact>
          <Fact k="什么时候变">{approval ? `批准后按这个目标价发布，之后不再自动切换；审批期间 ${value} 的目标价被改过会被拒绝，要重新核对后再发起` : original ? "按原操作重试，以原结果为准"
            : priceMissing ? RUNTIME_PRICE_UNAVAILABLE : `确认后马上按 ${value} 执行时的目标价发布现价，之后不再自动切换`}</Fact>
        </> : value === "未钉住" && overview ? <>
          <Fact k="选了之后">现价不变；之后在排程已配置、没有暂停时，从 D{curDay === 7 ? loopStop ? 7 : 1 : curDay! + 1} 继续推进{curDay === 7 && loopStop ? "（D7 之后选的是停在末值）" : ""}</Fact>
        </> : <Fact k="现价">{priceMissing ? "暂不可用" : `${price(overview!.currentPrice)} USDT`}</Fact>}
      </Facts>;
    };
    const loopFacts = (value?: string) => <Facts>
      <Fact k="选了之后">{value === "停在末值" ? "D7 之后每次推进仍用 D7 的目标价（不是暂停）" : value === "循环" ? "D7 之后回到 D1，按七天计划循环" : "决定 D7 之后用哪一天"}</Fact>
      <Fact k="什么时候变">确认后立即保存，现价不变；到 D7 之后的那次推进才用上</Fact>
    </Facts>;
    return { briefKind: "config",
      action: `调整价格计划运行方式 · ${name}`,
      title: key === "pin" ? "调整固定生效日" : "调整 D7 之后的走法",
      detail: <><b>{name}</b> · 当前:{current}。固定某一天或暂停切换，都不会改动已设好的计划。</>,
      effect: <StatusTag tone="progress" filled>{key === "pin" ? "提价须审批" : "立即生效"}</StatusTag>,
      facts: key === "pin" ? pinFacts : loopFacts,
      statedBrief: key === "pin"
        ? { impact: "固定后按那天的目标价发布现价，之后的兑换按新价；七天计划不变。", check: "核对选的是哪一天和它的目标价，理由写清为什么固定。" }
        : { impact: "只决定 D7 之后怎么走，现价和七天计划都不变。", check: "核对选项，理由写清依据或工单号。" },
      amplifies: false,
      confirmLabel: "确认修改",
      edit: { kind: "select", current, options: ctlOptions[key], optionLabels: { "未钉住": "不固定" }, disallowCurrent: true,
        validate: key === "pin" && !original ? selected => runtimeApproval(selected) === null ? RUNTIME_PRICE_UNAVAILABLE : undefined : undefined },
      change,
      runtimeApproval: key === "pin" ? runtimeApproval : undefined,
      success: `${name}已立即生效`,
    };
  }
  // 价格来源、当前波动幅度、偏离告警阈值已停用（后端 cb7fe037）：新修改在发请求前被拒，这里只剩原操作的查询和按原操作重试。
  if (change.key === "oracle" || change.key === "volatilityPct" || change.key === "deviationPct") {
    const retiredName = RETIRED_OVERRIDE_NAME[change.key];
    return { briefKind: "config",
      action: `原操作 · ${retiredName}`,
      title: `${retiredName}的原操作`,
      detail: <>这项已停用，不能再改。这里只查原操作的结果。</>,
      effect: <StatusTag tone="neutral" icon={CircleSlash}>已停用</StatusTag>,
      facts: <Facts>
        <Fact k="现在用不用">已停用，不影响价格和兑换</Fact>
        <Fact k="按原操作重试">执行过就给出原结果，没执行过会被拒绝</Fact>
      </Facts>,
      statedBrief: { impact: "只核对或按原操作重试，不会产生新的修改。", check: "核对原操作的内容和提交时间。" },
      confirmLabel: "按原操作重试",
      edit: change.key === "oracle"
        ? { kind: "select", current, options: ["内部做市", "外部喂价"], optionLabels: { "内部做市": "内部定价", "外部喂价": "外部价格来源" }, disallowCurrent: true }
        : { kind: "number", current, min: 0, max: change.key === "volatilityPct" ? 20 : 50, step: 0.01, disallowCurrent: true, unit: "%" },
      change,
      success: `${retiredName}的原操作已有结果`,
    };
  }
  if (change.key === "paused") {
    // The saved target determines the original action even if the live read already changed.
    const paused = (value ?? String(change.current !== "true")) === "false";
    const approval = original ? original.request.kind === "approval" : paused && !!runtimeApproval("false");
    return { briefKind: "emergency",
    action: paused ? "恢复价格自动变化" : "暂停价格自动变化",
    title: paused ? "恢复价格自动变化" : "暂停价格自动变化",
    detail: paused
      ? <>恢复后在下一次排程时刻重新按计划推进（固定或没配置排程时仍不推进）。计划价更高时平台要多付钱，覆盖率低于红线时无法恢复（{coverageRead ? `当前 ${cov}%，红线 ${redline}` : "覆盖率现在读不准"}）。</>
      : <>暂停后每日推进和 5 分钟采样都停下；应急改现价和固定生效日仍会发布价格。</>,
    effect: <StatusTag tone="progress" filled>{approval ? "提价须审批" : "立即生效"}</StatusTag>,
    coverageLead: paused ? "恢复后价格重新按七天计划推进，计划价更高时平台的 UVT 应付款跟着变" : undefined,
    coverageCheck: "直接恢复时按当前兑付覆盖率检查，低于红线或算不准时拒绝。",
    facts: paused
      ? <Facts>
        <Fact k="现价">{priceMissing ? "暂不可用" : `${price(overview!.currentPrice)} USDT`}</Fact>
        <Fact k="恢复之后">不会马上切换，等下一次排程时刻推进到下一天{pinned ? `；现在固定在 ${pinV.trim().toUpperCase()}，固定不取消就仍不推进` : ""}{scheduleMissing ? "；自动推进还没配置，配置之前不会推进" : ""}</Fact>
      </Facts>
      : <Facts>
        <Fact k="现价">{priceMissing ? "暂不可用" : `${price(overview!.currentPrice)} USDT`}</Fact>
        <Fact k="暂停之后">每日推进和 5 分钟采样都停下</Fact>
        <Fact k="仍会改价的">应急改现价、固定生效日的价格照常发布</Fact>
      </Facts>,
    statedBrief: paused
      ? { impact: "排程已配置、没有固定时，价格重新按七天计划推进，之后的兑换按推进后的价格。", check: "核对兑付覆盖率和固定生效日，理由写清为什么恢复。" }
      : { impact: "自动推进和采样停下；应急改现价和固定生效日仍会改价。", check: "理由写清为什么暂停、预计多久恢复。" },
    amplifies: paused && !approval,
    coverage: paused && !approval ? coverageSnapshot : undefined,
    confirmLabel: paused ? "确认恢复" : "确认暂停",
    change,
    runtimeApproval: paused ? runtimeApproval : undefined,
    value: String(!paused),
    success: paused ? "价格已恢复自动变化" : "价格已暂停变化",
  };
  }
  const label = "初始成本价";
  const amp = false;
    return { briefKind: "config",
      action: `手动设置 · ${label}`,
      title: `修改${label}`,
      detail: <><b>{label}</b> · 当前 {current} · App 现在没有页面显示它，不影响价格和兑换。保存后立即生效，之后的价格计划切换不会覆盖此设置，直到再次修改。</>,
      effect: <StatusTag tone="neutral" icon={Info} explain="这项还没有用处，改了不影响价格和兑换。">目前不生效</StatusTag>,
      facts: <Facts>
        <Fact k="现在用不用">App 收到这个值但不显示盈亏，不影响价格和兑换</Fact>
        <Fact k="保存到什么时候">一直保留，直到再次修改</Fact>
        <Fact k="提交时检查">打开后这一项没有被别人改过，否则拒绝</Fact>
      </Facts>,
      statedBrief: { impact: "只改这一项的保存值，现价和用户兑换不变。", check: "核对新值，理由写清依据或工单号。" },
      amplifies: !!amp,
      coverage: amp ? coverageSnapshot : undefined,
      confirmLabel: "确认修改",
      edit: { kind: "number", current, min: 0.00000001, max: 1000000, step: 0.00000001, disallowCurrent: true, amplifiesWhen: amp ? "increase" : undefined, unit: "USDT", hint: "大于 0，最多八位小数" },
      change,
      success: `${label}已立即生效`,
    };
}

export function G3Market() {
  const session = useAdminAuth((state) => state.session);
  const epoch = useAdminAuth((state) => state.authEpoch);
  return <RdPage className="g3m"><G3MarketEditor key={`${session?.adminId}:${epoch}`} /></RdPage>;
}

function G3MarketEditor() {
  const [toastNode, toast] = useToast();
  const verifiedRelease = useVerifiedRelease(toast);
  const reach = useReach();
  const session = useAdminAuth((state) => state.session);
  const epoch = useAdminAuth((state) => state.authEpoch);
  const [marketConfirm, setMarketConfirm] = useState<G3ReviewedChange | null>(null);
  const [confirm, openActionConfirm] = useState<G3ConfirmReq | null>(null);
  const [commandVersion, setCommandVersion] = useState(0);
  const [approvalObservations, setApprovalObservations] = useState<Record<string, ApprovalObservation>>({});
  const [observedStates, setObservedStates] = useState<Partial<Record<string, G3ObjectState>>>({});
  const [environmentBlocks, setEnvironmentBlocks] = useState({ currentPrice: false, pumpProbability: false });
  const [overview, setOverviewState] = useState<G3Overview | null>(null);
  const commandRows = useMemo(() => session ? listG3MarketCommands(session.adminId) : [], [session, commandVersion]);
  const nextRejectionDeadline = Math.min(...commandRows.filter(row => !row.ticketId && row.replayRejection && row.expiresAt > Date.now()).map(row => row.expiresAt));
  usePendingReplayDeadline(Number.isFinite(nextRejectionDeadline) ? nextRejectionDeadline : undefined);
  const OBJECT_STATES = { ...observedStates };
  for (const row of commandRows) {
    const approval = approvalObservations[row.commandKey];
    OBJECT_STATES[g3MarketObjectKey(row.change)] = row.ticketId
      ? { kind: "approval", detail: `原审批单 ${row.ticketId} 在等另一位超级管理员批准，批准前不生效。`,
        verification: isCurrentApproval(approval) ? "current" : "last-observation", observedAt: approval?.verifiedAt ?? row.createdAt }
      : { kind: "unknown", detail: g3ReplayRejection(row) ?? (row.request.kind === "approval"
        ? "提交时没收到确定结果，可能已提交审批。打开这一项查询原操作，24 小时内也可以按原操作重试。"
        : "提交时没收到确定结果，可能已经生效。点「查看原操作」读取当前配置核对，24 小时内也可以按原操作重试。"), verification: "current", observedAt: row.createdAt };
  }
  for (const state of overview?.objectStates ?? []) {
    const keys = state.target.type === "nex_market_curve"
      ? Array.from({ length: 7 }, (_, day) => (["targetPrice", "pumpProbability", "volatilityPct"] as const).map(field => `weekly:D${day + 1}:${field}`)).flat()
      : [state.target.id];
    for (const key of keys) {
      if (commandRows.some(row => !row.ticketId && g3MarketObjectKey(row.change) === key)) continue;
      if (!state.locked) delete OBJECT_STATES[key];
      else OBJECT_STATES[key] = { kind: state.pendingApproval ? "approval" : "locked",
        detail: lockDetail(state), verification: "current", observedAt: Date.now() };
    }
  }
  const hasRecovery = (key: string) => commandRows.some(row => !row.ticketId && g3MarketObjectKey(row.change) === key);
  const syncCommands = useCallback(() => setCommandVersion(version => version + 1), []);
  const reconcileObservedAfterSave = useCallback((change: G3MarketChange) => {
    const key = g3MarketObjectKey(change);
    // Backend 66ecdb47: updateWeeklyCurve:1381–1422 has no A2 lock check;
    // updateOverride:1581 excludes currentPrice. Their direct saves do not end a pending ticket.
    // updateControl:1472 and the other overrides:1581 require no active lock before saving.
    const bypassesApprovalLock = change.action === "curve-cell" || change.action === "current-price";
    setObservedStates(states => Object.fromEntries(Object.entries(states).flatMap(([object, state]) => {
      const sameObject = change.action === "curve-cell" ? object.startsWith("weekly:") : object === key;
      if (!sameObject) return [[object, state]];
      return bypassesApprovalLock && state ? [[object, { ...state, verification: "last-observation" as const }]] : [];
    })));
  }, []);
  const onCommandFailure = (change: G3MarketChange, failure: unknown) => {
    const code = g3MarketFailureCode(failure);
    if (code === G3_ENVIRONMENT_FORBIDDEN) {
      if (change.action === "current-price") {
        setEnvironmentBlocks(blocks => ({ ...blocks, currentPrice: true }));
      } else if (change.action === "curve-cell" && change.field === "pumpProbability") {
        setEnvironmentBlocks(blocks => ({ ...blocks, pumpProbability: true }));
      }
    }
    if (code === "OBJECT_ALREADY_PENDING" || code === "OBJECT_LOCKED_BY_A2") {
      setObservedStates(states => ({ ...states, [g3MarketObjectKey(change)]: {
        kind: code === "OBJECT_ALREADY_PENDING" ? "approval" : "locked", detail: messageOf(failure), verification: "current", observedAt: Date.now(),
      } }));
    }
    syncCommands();
  };
  const adminId = session?.adminId;
  const authorities = session?.authorities ?? [];
  const isSuper = session?.role === "super" || session?.role === "superadmin";
  const allowed = (authority: string) => isSuper || authorities.includes(authority);
  const curveAuthority = (field: G3CurveField) => field === "targetPrice"
    ? "finprod_g3_curve_target_price_write"
    : field === "pumpProbability"
      ? "finprod_g3_curve_pump_prob_write"
      : "finprod_g3_write";
  const [gaps, setGaps] = useState<G3ReadGaps>(NO_GAPS);
  // 排程实际结果只有页面自己的读取带；写入回来的概览不带，保留上次读到的。
  const [scheduleRead, setScheduleRead] = useState<G3ScheduleExecutionRead>();
  // 写入和确认框回来的是完整读数（价格、覆盖率都读到了）；页面自己的读取可能缺其中一样或两样。
  const [overviewReadAt, setOverviewReadAt] = useState<number>();
  const [overviewError, setOverviewError] = useState("");
  const showRead = useCallback((read: G3ReadOverview) => {
    const next = readBaseline(read); setOverviewState(next.overview); setGaps(next.gaps);
    setOverviewReadAt(Date.now());
    setOverviewError("");
    if (read.scheduleExecutionRead) setScheduleRead(read.scheduleExecutionRead);
    if (read.environmentWriteState) {
      const { entries, manualTuningAllowedByEnvironment } = read.environmentWriteState;
      const fallbackBlocked = !manualTuningAllowedByEnvironment;
      setEnvironmentBlocks({
        currentPrice: entries.find(entry => entry.operation === "g3_override" && entry.overrideKey === "currentPrice")?.environmentDisabled ?? fallbackBlocked,
        pumpProbability: entries.find(entry => entry.operation === "g3_curve_update" && entry.field === "pumpProbability")?.environmentDisabled ?? fallbackBlocked,
      });
    }
  }, []);
  // 按原请求恢复成功后，手里的概览已经不是那次写入之后的状态；重读成功之前不能拿它当新修改的基准。
  const [rereadPending, setRereadPending] = useState(false);
  const [history, setHistory] = useState<G3HistoryPoint[]>([]);
  // 概览与历史是两个独立服务面:历史读取失败必须有自己的原因与重试入口,
  // 不能只留一句「未返回」让运营无从定位(简报 #66)。
  const [historyError, setHistoryError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [historyLoading, setHistoryLoading] = useState(true);
  const [overviewReading, setOverviewReading] = useState(true);

  const readHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const result = await fetchG3MarketHistory();
      setHistory(result.points);
      setHistoryError("");
    } catch (cause) {
      setHistory([]);
      setHistoryError(displayAdminReadError(cause));
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const readOverview = useCallback(async () => {
    setOverviewReading(true);
    try {
      const result = await fetchG3MarketReadOverview();
      showRead(result);
      setRereadPending(false);
    } catch (cause) {
      setOverviewError(displayAdminReadError(cause));
    } finally {
      setOverviewReading(false);
      setLoading(false);
    }
  }, [showRead]);

  // 正在「查询原操作」的那一行：按钮写「查询中…」，上次的备注先不显示（ST-42）。
  const [approvalQuerying, setApprovalQuerying] = useState<string | null>(null);
  const refreshKnownApprovals = useCallback(async (commandKey?: string) => {
    if (adminId === undefined) return;
    if (commandKey) setApprovalQuerying(commandKey);
    let results: Awaited<ReturnType<typeof refreshG3MarketApprovals>>;
    try {
      results = await refreshG3MarketApprovals(adminId, commandKey);
    } finally {
      if (commandKey) setApprovalQuerying(current => current === commandKey ? null : current);
    }
    const verifiedAt = Date.now();
    setApprovalObservations(previous => {
      const next = { ...previous };
      for (const result of results) {
        const { key } = result;
        if (result.state === "found") {
          if (result.ticket.status === "pending") next[key] = { verifiedAt };
          else delete next[key];
        } else {
          const lookupNote = result.state === "missing" ? displayAdminReadError("A2_PROPOSAL_NOT_FOUND") : `审批单查询失败。${result.reason}`;
          next[key] = { ...next[key], lookupNote, lookups: (next[key]?.lookups ?? 0) + 1 };
        }
      }
      return next;
    });
    const notices = results.flatMap(result => result.state === "found" && (commandKey || result.ticket.status !== "pending") ? [result.ticket] : []);
    if (notices.length) toast(notices.map(g3ApprovalAcknowledgement).join(" "));
    syncCommands();
    if (commandKey && notices.some(ticket => ticket.status !== "pending")) void readOverview();
  }, [adminId, readOverview, syncCommands, toast]);
  useEffect(() => { void refreshKnownApprovals(); }, [refreshKnownApprovals]);

  // 旧概览提示里的「重试」读到后提示条卸下：焦点交给价格摘要，不掉到页面上（ST-56）；仍失败时焦点留在「重试」上。
  const overviewRetryFocus = useRef(false);
  useLayoutEffect(() => {
    if (!overviewRetryFocus.current || overviewReading) return;
    overviewRetryFocus.current = false;
    const active = document.activeElement;
    if (overviewError || (active && active !== document.body && active.isConnected)) return;
    const frame = G3_SUMMARY.current;
    if (!frame) return;
    if (!frame.hasAttribute("tabindex")) frame.tabIndex = -1;
    frame.focus({ preventScroll: true });
  }, [overviewReading, overviewError]);

  const reload = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    setObservedStates(states => Object.fromEntries(Object.entries(states).map(([key, state]) =>
      [key, state && { ...state, verification: "last-observation" as const }])));
    await Promise.allSettled([readOverview(), readHistory(), refreshKnownApprovals()]);
  }, [readOverview, readHistory, refreshKnownApprovals]);

  // 重读成功之前不留着按旧概览画出来的新修改确认框：它的事实和基准不会随重读更新。
  // 属于已保存原记录的恢复框不受影响。
  useEffect(() => {
    if (!rereadPending || !session) return;
    const staleMarket = marketConfirm && !pendingG3MarketCommand(session.adminId, marketConfirm);
    const staleDirect = confirm && !pendingG3MarketCommand(session.adminId, confirm.change);
    if (!staleMarket && !staleDirect) return;
    if (staleMarket) setMarketConfirm(null);
    if (staleDirect) openActionConfirm(null);
    // commandVersion：原记录被了结（明确拒绝或成功）后要重新判断，恢复框不能留成一个按旧概览画的新修改框。
  }, [rereadPending, session, marketConfirm, confirm, commandVersion]);

  useEffect(() => {
    void readOverview();
    void readHistory();
  }, [readOverview, readHistory]);

  const mutate = useCallback(async (change: G3MarketChange, action: () => Promise<G3CommandResult | null>, success: string, recovered = false) => {
    setBusyKey(g3MarketObjectKey(change));
    setError("");
    try {
      const result = await action();
      if (!result) return false;
      if (!result.active) {
        openActionConfirm(null);
        if (result.ticketKey) setApprovalObservations(keys => ({ ...keys, [result.ticketKey!]: { verifiedAt: Date.now() } }));
        toast(result.acknowledgement);
        setRereadPending(true); void reload(true);
        return true;
      }
      reconcileObservedAfterSave(change);
      // 按原请求恢复时，后端回放的是当时保存的回包，不是现在的读取：不拿它当当前概览，改为重读；
      // 重读失败只报读取失败，新修改继续不可用，原操作照常算完成。
      openActionConfirm(null);
      toast(recovered ? REREAD_TEXT : success);
      setRereadPending(true); void reload(true);
      return true;
    } catch (err) {
      if (!(err instanceof G3ReplayRejectedError)) setError(messageOf(err));
      // 确认框开着、框里已写这句，不再另弹轻提示。
      throw err;
    } finally {
      setBusyKey(null);
    }
  }, [toast, reconcileObservedAfterSave, reload]);

  const refresh = async () => {
    setRefreshing(true);
    await reload(true);
    setRefreshing(false);
  };

  const historyPoints = useMemo(() => history.filter((point) => point.price > 0), [history]);
  const chartPrices = useMemo(() => {
    const values = historyPoints.map((point) => point.price);
    return values.length >= 2 ? values : [];
  }, [historyPoints]);

  const openDirect = (requested: G3DirectChange, value?: string) => {
    const original = session ? pendingG3MarketCommand(session.adminId, requested) : undefined;
    openActionConfirm(directConfirmation((original?.change ?? requested) as G3DirectChange, original?.value ?? value, overview, !gaps.coverage, original));
  };
  const openSavedCommand = (row: G3PendingCommand) => {
    if (row.ticketId) { void refreshKnownApprovals(row.commandKey); return; }
    const change = row.change;
    if (change.action === "curve-cell" && change.field === "volatilityPct" || change.action === "control" || change.action === "override") {
      openDirect(change as G3DirectChange, row.value);
    } else setMarketConfirm(change as G3ReviewedChange);
  };
  // 已有审批单号的记录只查原票；没有单号的未知记录才进入原请求恢复框。
  const recoveryRows: GRecoveryRow[] = commandRows.map((row) => {
    const change = row.change;
    const name = change.action === "curve-cell" ? `D${change.dayIndex + 1} ${FIELD_NAME[change.field]}`
      : change.action === "current-price" ? "现价（应急改价）" : change.action === "schedule" ? "自动按日推进"
      : change.action === "control" ? change.key === "pin" ? "固定生效日" : "D7 之后"
      : change.action === "override" ? { paused: "价格自动变化", oracle: "价格来源（已停用）", volatilityPct: "当前波动幅度（已停用）", deviationPct: "偏离告警阈值（已停用）", costBasis: "初始成本价" }[change.key]
      : "原操作";
    const show = (value: string) => {
      if (value === "") return "未配置";
      if (change.action === "curve-cell") return fieldText(change.field, Number(value));
      if (change.action === "current-price" || change.action === "override" && change.key === "costBasis") return `${price(Number(value))} USDT`;
      if (change.action === "override" && change.key === "paused") return value === "true" ? "暂停" : "自动变化";
      if (change.action === "override" && change.key === "oracle") return value === "内部做市" ? "内部定价" : value === "外部喂价" ? "外部价格来源" : value;
      if (change.action === "control" && change.key === "pin") return value === "未钉住" ? "不固定" : value;
      return value;
    };
    const rejection = g3ReplayRejection(row);
    const approval = approvalObservations[row.commandKey];
    const approvalCurrent = isCurrentApproval(approval);
    const observedAt = approval?.verifiedAt ?? row.createdAt;
    const querying = approvalQuerying === row.commandKey;
    const lookupNote = approval?.lookupNote && ((approval.lookups ?? 1) > 1 ? `第 ${approval.lookups} 次查询：${approval.lookupNote}` : approval.lookupNote);
    const note = row.ticketId ? querying ? undefined : lookupNote : rejection && `${rejection}${Date.now() >= row.expiresAt ? ` ${RETRY_EXPIRED_TEXT}` : ""}`;
    return {
      key: row.commandKey, name, submittedAt: row.createdAt, ticket: row.ticketId ?? undefined,
      state: row.ticketId ? approvalCurrent ? "approval" : "last-observation" : rejection ? "replay-rejected" : "unknown",
      change: <><Change from={show(change.current)} to={show(row.value)} />
        {note && <span className="rd-note"> · {note}</span>}</>,
      tech: rejection ? <TechInfo commandKey={row.commandKey} /> : undefined,
      tag: row.ticketId
        ? approvalCurrent
          ? pendingTag("这次申请批准前不生效。")
          : <ObjectTag state={{ kind: "approval", verification: "last-observation", observedAt,
              detail: `上次看到时（${businessStamp(observedAt)}，${businessZone().label}），原审批单 ${row.ticketId} 在等另一位超级管理员批准；现在的进度点「查询原操作」核对。` }} />
        : rejection ? rejectedTag() : g3MarketCommandExpired(row) ? expiredTag(row.request.kind)
          : unknownTag(row.request.kind === "approval" ? "approval" : "direct"),
      actions: row.ticketId
        ? <Button size="sm" aria-label={`查询${name}的原操作`} loading={querying} loadingText="查询中…" onClick={() => void refreshKnownApprovals(row.commandKey)}>查询原操作</Button>
        : <>
          <Button size="sm" aria-label={`打开${name}的原操作`} onClick={() => openSavedCommand(row)}>{row.request.kind === "direct" ? "查看原操作" : rejection || g3MarketCommandExpired(row) ? "查询原操作" : "查询或重试"}</Button>
          {rejection && session && <VerifiedReleaseButton disabled={!!busyKey} onClick={() => verifiedRelease.ask({
            operation: name, target: <Change from={show(change.current)} to={show(row.value)} />, targetLabel: "改动",
            createdAt: row.createdAt, getSnapshot: () => g3ReleaseSnapshot(session.adminId, row),
            release: () => {
              const released = releaseG3RejectedCommand(session.adminId, row);
              syncCommands();
              return released;
            },
          })} />}
        </>,
    };
  });
  // 只有当前已核实的待批单才算「在等审批」，上次观察算「审批进度待核对」。
  const uncheckedCount = commandRows.filter(row => row.ticketId && !isCurrentApproval(approvalObservations[row.commandKey])).length;
  const recoveryNotice = <GRecoveryNotice label="价格的原操作" rows={recoveryRows}
    title={recoveryTitle(commandRows.filter((row) => !row.ticketId).length, commandRows.filter((row) => row.ticketId).length - uncheckedCount, 0, 0, uncheckedCount)}
    lead={commandRows.every((row) => row.ticketId)
      ? uncheckedCount
        ? "审批进度待核对：点「查询原操作」看现在的结论；有结论之前不要换个值重新提交。"
        : "这些申请在等另一位超级管理员审批：点「查询原操作」看结论；有结论之前不要换个值重新提交。"
      : commandRows.some(row => !row.ticketId && row.replayRejection)
        ? "重试被拒的记录继续保留。核实原操作的结果后，可以解除这条记录。"
        : "点「查询原操作」或「查看原操作」核对；没有审批单的原操作 24 小时内也可以按原操作重试。有结论之前不要换个值重新提交。"}
    explain={<>
      <p>这里列本浏览器标签页尚未确认的申请和修改。用每条记录的按钮核对，原值和理由会保留。{commandRows.some(row => !row.ticketId && !row.replayRejection && !g3MarketCommandExpired(row)) && "符合条件的记录可以按原操作重试。"}</p>
      <p>表里同一项也带着标记。别人提交的审批单不在这里，要到「操作记录与审批」看。</p>
    </>} />;
  const pendingDirect = confirm && session ? pendingG3MarketCommand(session.adminId, confirm.change) : undefined;
  const directPastDeadline = pendingDirect && Date.now() >= pendingDirect.expiresAt;
  const pendingRuntimeApproval = pendingDirect?.request.kind === "approval";
  const readCurrent = async () => {
    try {
      const current = await fetchG3MarketReadOverview();
      const auth = useAdminAuth.getState();
      if (!auth.isAuthenticated || auth.session?.adminId !== session?.adminId || auth.authEpoch !== epoch) {
        throw new Error("登录身份或权限已变化，请关闭弹窗后重新操作。");
      }
      showRead(current);
      setRereadPending(false);
      return true;
    } catch (cause) {
      const message = displayAdminReadError(cause);
      setOverviewError(message);
      throw new Error(`当前配置加载失败。 ${message}`);
    }
  };
  const staleWriteReason = overviewError ? "最新 UVT 价格加载失败，请重试后再修改。"
    : overviewReading ? "正在加载最新 UVT 价格，加载完才能修改。" : undefined;
  const newWriteBlockedReason = !overview ? "UVT 价格加载失败"
    : staleWriteReason ?? (rereadPending ? "最新 UVT 价格还没加载到，请先刷新" : undefined);
  const readBlockedReason = (change: G3MarketChange, value?: string, forceApproval = false) => {
    const weeklyBlock = g3WeeklyWriteBlock(commandRows, g3MarketObjectKey(change));
    if (weeklyBlock) return weeklyBlock;
    const code = overview ? g3MarketReadBlockedCode(overview, change, value, forceApproval) : undefined;
    const ticket = (code === "OBJECT_ALREADY_PENDING" || code === "OBJECT_LOCKED_BY_A2") && overview
      ? g3MarketObjectReadState(overview, g3MarketObjectKey(change))?.pendingOperationId : undefined;
    if (ticket) return `审批单 ${ticket} 在等批准，有结论前不能改。`;
    return code === G3_ENVIRONMENT_FORBIDDEN ? G3_TUNING_FORBIDDEN : code ? messageOf(new Error(code)) : undefined;
  };
  const executeConfirmedChange = async (mode: "submit" | "lookup" | "retry", reason = "", newValue?: string) => {
    if (!confirm || !session) return false;
    const { change } = confirm;
    const saved = pendingG3MarketCommand(session.adminId, change);
    const value = newValue ?? saved?.value ?? confirm.value ?? "";
    const runtimeApproval = saved ? undefined : confirm.runtimeApproval?.(value);
    if (mode === "submit" && !saved) {
      const blocked = newWriteBlockedReason ?? readBlockedReason(change, value);
      if (blocked) throw new Error(blocked);
      if (runtimeApproval === null) throw new Error(RUNTIME_PRICE_UNAVAILABLE);
    }
    try {
      return await mutate(change, () => executeG3MarketChange(session, change, value, reason, mode, false, runtimeApproval ?? undefined),
        confirm.success, !!saved);
    } catch (failure) {
      onCommandFailure(change, failure);
      if (!overview && !pendingG3MarketCommand(session.adminId, change)) openActionConfirm(null);
      throw failure;
    } finally { syncCommands(); }
  };
  const confirmationPanels = <>
      {marketConfirm && session && <G3MarketConfirm session={session} epoch={epoch} requested={marketConfirm}
        newWriteBlockedReason={newWriteBlockedReason}
        getReadBlockedReason={readBlockedReason}
        readCurrent={readCurrent}
        today={overview?.activeDayIndex} frames={overview?.frames ?? (marketConfirm.action === "curve-cell"
          ? marketConfirm.expectedFrames.map(frame => ({ dayIndex: frame.dayIndex, targetPrice: Number(frame.targetPrice), pumpProbability: Number(frame.pumpProbability), volatilityPct: Number(frame.volatilityPct) })) : [])}
        environmentBlocked={marketConfirm.action === "current-price" ? environmentBlocks.currentPrice
          : marketConfirm.action === "curve-cell" && marketConfirm.field === "pumpProbability" && environmentBlocks.pumpProbability}
        onStateChange={syncCommands} onFailure={onCommandFailure} onBusy={value => setBusyKey(value ? "market-confirm" : null)}
        onCurrent={() => { setRereadPending(true); void reload(true); }}
        onClose={() => setMarketConfirm(null)}
        onDone={(result) => {
          setMarketConfirm(null);
          if (result.active) reconcileObservedAfterSave(marketConfirm);
          // The write receipt may have unavailable readings; reload the editor baseline separately.
          setRereadPending(true);
          if (result.ticketKey) setApprovalObservations(keys => ({ ...keys, [result.ticketKey!]: { verifiedAt: Date.now() } }));
          toast(result.active && result.recovered ? REREAD_TEXT : result.acknowledgement);
          void reload(true);
        }} />}
      {confirm && (
        <OperationConfirmModal briefKind={confirm.briefKind}
          action={confirm.action}
          title={confirm.title}
          detail={confirm.detail}
          amplifies={confirm.amplifies}
          coverage={confirm.coverage}
          coverageCheck={confirm.coverageCheck}
          coverageLead={confirm.coverageLead}
          edit={confirm.edit ? { ...confirm.edit, current: pendingDirect?.change.current ?? confirm.edit.current, currentLabel: pendingDirect ? "提交时" : undefined, initialValue: pendingDirect?.value } : undefined}
          effect={confirm.effect}
          facts={confirm.facts}
          statedBrief={confirm.statedBrief}
          completionCopy={confirm.completionCopy}
          confirmLabel={confirm.confirmLabel}
          reasonPlaceholder={confirm.reasonPlaceholder}
          blockedReason={!pendingDirect ? newWriteBlockedReason ?? readBlockedReason(confirm.change, confirm.value)
            ?? (confirm.value && confirm.runtimeApproval?.(confirm.value) === null ? RUNTIME_PRICE_UNAVAILABLE : undefined) : undefined}
          getPendingReason={() => session ? pendingG3MarketCommand(session.adminId, confirm.change)?.reason : undefined}
          inlineApproval={{
            pending: !!pendingDirect,
            initialRecovery: pendingRuntimeApproval && !pendingDirect.replayRejection ? "lookup" : "retry",
            expired: !!pendingDirect && g3MarketCommandExpired(pendingDirect),
            expiredRequestRecovery: directPastDeadline ? pendingRuntimeApproval ? "query" : "reload" : undefined,
            queryOnly: !!pendingDirect?.replayRejection,
            disabledReason: pendingDirect?.replayRejection ? "请核实原操作的结果后解除记录。"
              : directPastDeadline && !pendingRuntimeApproval ? G3_EXPIRED_DIRECT_READ
              : pendingDirect && !pendingRuntimeApproval && g3MarketCommandExpired(pendingDirect)
              ? "原请求已超过 24 小时，只保留原内容供核对，不能重试；这一项查不了原结果，请到「操作记录与审批」核对。"
              : pendingDirect && session && !canWriteG3MarketChange(session, pendingDirect.change, pendingDirect.value, pendingRuntimeApproval) ? "你没有修改这一项的权限。" : undefined,
            resolve: (_business, newValue) => {
              const value = pendingDirect?.value ?? confirm.value ?? newValue;
              const approval = pendingDirect ? undefined : confirm.runtimeApproval?.(value);
              if (!pendingRuntimeApproval && !approval) return undefined;
              const resume = confirm.change.action === "override";
              return {
                heading: "要另一位超级管理员（需有审批批准权限）批准后生效",
                completionCopy: resume
                  ? "这次申请批准前不改价，价格自动变化仍暂停。批准时按当时的七天计划重算兑付覆盖率；恢复后到下一次推进才变价。"
                  : "这次申请批准前不改价；没有暂停时，现价仍按排程推进。批准时按那天当时的目标价重算兑付覆盖率并发布。",
                disabledReason: approval && !/^[0-9a-f]{64}$/.test(approval.expectedRevision ?? "")
                  ? "当前配置版本未就绪，请关闭弹窗后刷新页面。"
                  : approval && session && !canWriteG3MarketChange(session, confirm.change, value, true) ? "你没有修改这一项的权限。" : undefined,
              };
            },
            recoverLabel: pendingDirect && !pendingRuntimeApproval ? "读取当前配置" : undefined,
            readbackNote: pendingDirect && !pendingRuntimeApproval ? G3_READBACK_NOTE : undefined,
            recover: pendingRuntimeApproval ? () => executeConfirmedChange("lookup") : readCurrent,
            retry: pendingRuntimeApproval ? () => executeConfirmedChange("retry").then(() => undefined) : undefined,
          }}
          onClose={() => openActionConfirm(null)}
          onConfirm={(reason, newValue) => executeConfirmedChange("submit", reason, newValue).then(() => undefined)}
        />
      )}
      {verifiedRelease.dialog}
  </>;

  const canWriteAny = ["finprod_g3_write", "finprod_g3_curve_target_price_write", "finprod_g3_curve_pump_prob_write", "finprod_g3_override_price_write", "finprod_g3_engine_pause_toggle"].some(allowed);
  const header = (
    <PageHeader pageId="G3" title="UVT 价格管理"
      summary="安排 UVT 每天的价格，需要时暂停或固定某一天。"
      meta={<span className="rd-toolbar">
        {overviewReadAt !== undefined && <span>{businessClock(overviewReadAt)} 加载（{businessZone().label}）<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}
        <Button variant="ghost" size="sm" loading={refreshing} icon={<RefreshCw size={14} aria-hidden />} onClick={() => void refresh()}>刷新</Button>
      </span>}
      readOnly={!canWriteAny ? `你只能查看；修改需要「${permName("finprod_g3_write")}」等权限` : undefined} />
  );

  // 价格历史单独读取：概览没读到时照常显示读到的历史，没有今天计划价就不画那条参考线（ST-40、ST-65）。
  const historyPanel = (plan?: { target: number; paused: boolean }) => {
    const historyLatest = historyPoints.at(-1)?.sampledAt;
    // 横轴只写时刻；24 小时窗口里时刻撞上时才带日期，保证每格名字不同。
    const shortTicks = historyPoints.map((point) => sampleText(point.sampledAt).slice(11));
    const historyTicks = new Set(shortTicks).size === shortTicks.length ? shortTicks : historyPoints.map((point) => sampleText(point.sampledAt).slice(5));
    const change = chartPrices.length >= 2 ? changePct(chartPrices) : null;
    const changeText = change == null ? "24 小时涨跌暂无" : `24 小时 ${change >= 0 ? "+" : ""}${change.toFixed(2)}%`;
    return (
        <Panel title="最近 24 小时价格"
          sub={chartPrices.length >= 2 ? <>{changeText} · 最近 <ListTime value={historyLatest} />（{businessZone().label}）</> : undefined}
          explain={<>
            <p>看图：价格这一天实际怎么走的，有没有到今天的计划价。</p>
            <p>系统每 5 分钟记一次已发布的价格；暂停或没有价格时不记。时间为{businessZone().label}。{chartPrices.length >= 2 ? `这 24 小时共 ${historyPoints.length} 个采样点；涨跌按第一个和最后一个采样价算。` : ""}</p>
          </>}>
          {chartPrices.length >= 2 ? (
            <div className="g3-history" data-tick-crowd={ticksCrowded(historyTicks.length) ? "" : undefined}><TrendLines label={`最近 24 小时 UVT 价格，${changeText}`} height={168}
              ticks={historyTicks}
              series={[{ key: "price", label: "价格", slot: 1, values: historyPoints.map((point) => point.price) }]}
              format={(value) => `${price(value)} USDT`} axisFormat={(value) => price(value)}
              marks={plan ? [{ key: "plan", text: `今天计划 ${price(plan.target)}`, value: plan.target, tone: "neutral" }] : []} /></div>
          ) : (
            <div data-proof="g3-history-empty">
              {/* 重读价格历史时先显示加载中，不在结果回来前闪成「没有价格记录」（ST-31、BUG-710）。 */}
              {historyLoading && !historyError && !historyPoints.length
                ? <BlockState state="loading" compact title="正在加载最近 24 小时价格…" />
                : historyError
                ? <BlockState retryKey="g3-market-1050" state="error" compact title="最近 24 小时价格加载失败" detail={`${historyError.replace(/[。！]+$/, "")}。现价和七天计划不受影响。`} onRetry={() => void readHistory()} retrying={historyLoading} />
                : <BlockState state="empty" compact title={historyPoints.length === 1 ? "数据不足，暂时无法显示走势" : "最近 24 小时没有价格记录"}
                  detail={historyPoints.length === 1 ? "只有 1 个采样点，至少 2 个才画走势。" : plan?.paused ? "价格暂停期间不记录。" : "暂停或没有价格时不记录。"} onRetry={() => void readHistory()} retryLabel="刷新" />}
            </div>
          )}
        </Panel>
    );
  };

  if (loading && !overview) {
    return (
      <>
        {header}
        {confirmationPanels}
        {recoveryNotice}
        {toastNode}
        <BlockState state="loading" title="正在加载 UVT 价格…" />
      </>
    );
  }

  if (!overview) {
    return (
      <>
        {header}
        {confirmationPanels}
        {recoveryNotice}
        {toastNode}
        {/* 概览没读到只挡概览这一块：重试只重读概览，单独读到的 24 小时历史照常显示（ST-35、ST-40）。 */}
        <div className="rd-split" data-even="">
          <Panel title="UVT 价格">
            <BlockState retryKey="g3-market-773" state="error" title="UVT 价格加载失败" detail={overviewError}
              retrying={overviewReading} afterRetryFocus={G3_SUMMARY} onRetry={() => void readOverview()} />
          </Panel>
          {historyPanel()}
        </div>
      </>
    );
  }

  const busy = !!busyKey;
  const busyReason = busy ? "正在保存上一项，稍候再改" : undefined;
  // 原操作重试成功后在重读：新修改先不可用，带着原因；还有原记录的那一项照样能打开。
  const rereadReason = rereadPending ? "正在加载最新 UVT 价格，加载完再改" : undefined;
  const lockReason = (key: string) => busyReason ?? (hasRecovery(key) ? undefined : g3WeeklyWriteBlock(commandRows, key) ?? staleWriteReason ?? rereadReason
    ?? (g3MarketObjectReadState(overview, key)?.locked
      ? g3MarketObjectReadState(overview, key)?.pendingOperationId
        ? `审批单 ${g3MarketObjectReadState(overview, key)?.pendingOperationId} 在等批准，有结论前不能改。`
        : messageOf(new Error("OBJECT_LOCKED_BY_A2")) : undefined));
  // 七天计划整份被一条原操作或审批单挡住时，原因常显在计划上方，不只放在每格按钮的提示里（OP-126）。
  const weeklyHold = g3WeeklyWriteBlock(commandRows, "weekly:");
  const paused = overview.overrides.paused;
  const pendingPause = commandRows.find(row => !row.ticketId && g3MarketObjectKey(row.change) === "paused");
  const pauseActionResumes = pendingPause ? pendingPause.value === "false" : paused;
  const curDay = overview.activeDayIndex + 1;
  const peak = overview.weekPeakPrice;
  const peakDay = overview.frames.findIndex((frame) => Math.abs(frame.targetPrice - peak) < 0.0000001);
  const cov = overview.coverage.coverageRatio.toFixed(1);
  const redline = fmtConfigPct(overview.coverage.redlinePct);
  const priceMissing = !(overview.currentPrice > 0);
  // 新后端明确说没有价格时，改现价没有可对照的原价（后端也会拒绝）；旧后端缺价回 0 时照旧。
  const priceChangeBlocked = gaps.price ? "现价读不到，没有可以对照的原价，暂不能改" : undefined;
  const coverageUnknown = gaps.coverage;
  const resumeBlocked = coverageUnknown ? "兑付覆盖率现在读不准，读准之前不能恢复" : undefined;
  const todayTarget = overview.activeFrame.targetPrice;
  const offPlan = !priceMissing && overview.currentPrice !== todayTarget;
  const oracle = overview.overrides.oracle;
  const scheduleControl = overview.controls.find((control) => control.key === "schedule");
  const scheduleMissing = scheduleControl?.value === "";
  const schedV = scheduleMissing ? "未配置" : controlValue(overview, "schedule");
  const displayScheduleZone = (text: string) => text.replace(/Asia\/Ho_Chi_Minh/g, "越南时间");
  const scheduleMeta = scheduleControl?.cronExpression
    ? `${scheduleControl.cronExpression} · ${scheduleControl.zone ? displayScheduleZone(scheduleControl.zone) : "—"}`
    : "—";
  const pinV = controlValue(overview, "pin");
  const loopV = controlValue(overview, "loop");
  const pinned = /^D[1-7]$/.test(pinV.trim().toUpperCase());
  const runtimeStatus = scheduleMissing && !paused && !pinned
    ? { label: "自动推进未配置", detail: "请在「自动按日推进」补充配置。价格查看、修改和暂停仍可使用。", tone: "warn" }
    : deriveG3RuntimeStatus(paused, pinV);
  const ctlVals: Record<string, string> = { schedule: schedV, pin: pinV, loop: loopV };
  const probabilityTuningBlocked = environmentBlocks.pumpProbability ? G3_TUNING_FORBIDDEN : undefined;
  const priceTuningBlocked = environmentBlocks.currentPrice ? G3_TUNING_FORBIDDEN : undefined;
  // 现价和今天计划价对不上时，在现价旁写差多少、为什么。原因只写配置能说明的；说明不了的如实写「后端没给原因」。
  const gap = offPlan ? overview.currentPrice - todayTarget : 0;
  const gapText = offPlan ? `比 D${curDay} 计划价 ${price(todayTarget)} ${gap < 0 ? "低" : "高"} ${Math.abs(gap / todayTarget * 100).toFixed(2)}%` : "";
  const gapReason = offPlan ? "原因这页查不到" : "";

  const openCurveCellMc = (dayIndex: number, field: G3CurveField) => {
    const frame = overview.frames[dayIndex];
    if (!frame) return;
    const current = g3NumberText(frameValue(frame, field), field === "pumpProbability" ? 6 : 8);
    if (field === "targetPrice" || field === "pumpProbability") {
      setMarketConfirm({ action: "curve-cell", dayIndex, field, current,
        expectedRevision: overview.curveRevision ?? "", expectedFrames: serializeG3Frames(overview.frames) });
    } else openDirect({ action: "curve-cell", dayIndex, field, current, expectedFrames: serializeG3Frames(overview.frames) });
  };

  const openCurveCtlMc = (key: string, _name: string, current: string) => {
    if (key === "schedule") {
      setMarketConfirm({ action: "schedule", current: scheduleControl?.rawValue ?? (scheduleMissing ? "" : current), expectedRevision: overview.scheduleRevision ?? "" });
    } else openDirect({ action: "control", key: key as "pin" | "loop", current });
  };

  const adj = (overrideKey: G3OverrideKey, _label: string, current: string, _note: string, _amp?: boolean) => {
    if (overrideKey === "currentPrice") {
      setMarketConfirm({ action: "current-price", current: g3NumberText(overview.currentPrice), expectedRevision: overview.priceRevision ?? "" });
    } else openDirect({ action: "override", key: overrideKey, current });
  };
  // 已停用的三项：后端还返回旧值时只读显示；不返回、也没有原操作的不留空行。按钮只给原操作的查询和重试。
  const volatilityOverride = overview.overrides.volatilityPct;
  const deviationOverride = overview.overrides.deviationPct;
  const retiredRows = ([
    { key: "volatilityPct", what: "当天配置里的波动幅度", value: volatilityOverride === null ? null : `±${pctText(volatilityOverride)}`,
      open: () => adj("volatilityPct", "波动幅度", rawValue(volatilityOverride), "") },
    { key: "oracle", what: "内部定价或外部价格来源", value: oracle === "内部做市" ? "内部定价" : oracle === "外部喂价" ? "外部价格来源" : oracle === "—" ? null : "未知",
      open: () => openDirect({ action: "override", key: "oracle", current: oracle }) },
    { key: "deviationPct", what: "现价和外部价格相差多少算偏离", value: deviationOverride === null ? null : pctText(deviationOverride),
      open: () => adj("deviationPct", "偏离告警阈值", rawValue(deviationOverride), "") },
  ] as const).filter((row) => row.value !== null || hasRecovery(row.key));
  const pauseEngine = () => openDirect({ action: "override", key: "paused", current: String(paused) }, String(!paused));

  // 一句话结论：只说配置，不说排程「运行正常」（G3-BE-04）；缺价不写成 0（G3-BE-01）。
  const lastFailed = scheduleRead?.state === "ready" && scheduleRead.data.lastAttempt?.outcome === "FAILED";
  const coverageExplain = "这次算不出可靠的兑付覆盖率，不等于低于红线。降价、改计划、暂停照常能做；提高价格、固定到更高的一天、恢复自动变化会被拒绝，以「资金储备与应付款」为准。";
  const conclusion = priceMissing
    ? <Conclusion state="warn" explain="没有可用的价格记录时，页面不显示现价，也不拿它算和计划价的差；七天计划、价格历史和运行方式照常能看。" hint="先核对价格历史；一直读不到请联系值班人员。">{coverageUnknown ? "UVT 价格暂时读不到，兑付覆盖率也读不准" : "UVT 价格暂时读不到"}</Conclusion>
    : paused
      ? <Conclusion state="warn" explain="暂停只停自动推进和采样；应急改现价和固定生效日仍会发布价格。">价格已暂停在 {price(overview.currentPrice)} USDT，不再自动推进</Conclusion>
      : coverageUnknown
        ? <Conclusion state="warn" explain={coverageExplain}>兑付覆盖率现在读不准，提高价格和恢复自动变化会被拒绝</Conclusion>
      : overview.coverage.redlineBreached
        ? <Conclusion state="warn" explain="提高价格、固定到更高的一天、恢复自动变化时都会检查兑付覆盖率，低于红线一律拒绝。">兑付覆盖率 {cov}% 低于红线 {redline}，提高价格会被拒绝</Conclusion>
        : scheduleMissing && !pinned
          ? <Conclusion state="warn" hint={allowed("finprod_g3_write") ? "在「运行方式」里首次配置自动按日推进，批准后启用。" : "请有修改权限的同事在「运行方式」首次配置自动按日推进。"}
            explain={`没有排程时价格不会自动切换。「今天 D${curDay}」是系统算出的当前生效日：固定的那天 > 上次推进记下的那天 > 都没有时按 UTC 星期几，所以没推进过时它每天会变，但现价不跟着变。`}>
            自动推进还没配置，现价 {price(overview.currentPrice)} USDT 不会自动切换</Conclusion>
          : lastFailed
            ? <Conclusion state="warn" hint="原因在「运行方式」的排程执行情况里。">最近一次排程执行失败，现价 {price(overview.currentPrice)} USDT</Conclusion>
          : pinned
            ? <Conclusion state="neutral" icon={PinIcon}>价格固定在 {pinV.trim().toUpperCase()}，现价 {price(overview.currentPrice)} USDT，不自动切换</Conclusion>
            : <Conclusion state="neutral" icon={CalendarRange} explain="没有暂停、没有固定、排程已配置。排程实际执行了没有，看「运行方式」里的排程执行情况；现价和计划价可以不同。">排程已配置，今天是 D{curDay}，现价 {price(overview.currentPrice)} USDT</Conclusion>;


  const planChart = (
    <TrendLines label={`七天目标价，今天 D${curDay}`} height={240}
      ticks={overview.frames.map((_, index) => `D${index + 1}`)}
      series={[{ key: "target", label: "目标价", slot: 1, values: overview.frames.map((frame) => frame.targetPrice) }]}
      format={(value) => `${price(value)} USDT`} axisFormat={(value) => price(value)}
      event={{ index: overview.activeDayIndex, text: "今天" }} />
  );
  // 图上看不出 D7 之后怎么走：图下一行轻提示，和「运行方式」里 D7 之后的设置同一句。
  const planFigure = <div className="g3-chart">
    {planChart}
    <p className="g3-chart-note"><RefreshCw size={12} aria-hidden />{loopV === "停在末值" ? "D7 之后一直用 D7 的目标价" : "D7 之后回到 D1，七天一轮"}</p>
  </div>;

  const dayRows = overview.frames.map((frame, dayIndex) => {
    const isToday = dayIndex === overview.activeDayIndex;
    const isPeak = Math.abs(frame.targetPrice - peak) < 0.0000001;
    const pinnedHere = pinned && pinV.trim().toUpperCase() === `D${dayIndex + 1}`;
    return (
      <tr key={frame.dayIndex} data-today={isToday ? "" : undefined}>
        <Td>
          <span className="g3-day">
            <b>D{dayIndex + 1}</b>
            {isToday && <StatusTag tone="progress" icon={CalendarRange}>今天</StatusTag>}
            {pinnedHere && <StatusTag tone="warn" icon={PinIcon}>已固定</StatusTag>}
            {isPeak && <span className="g3-peak" title="本周最高目标价"><Star size={12} aria-hidden /><span>最高</span></span>}
          </span>
        </Td>
        {(["targetPrice"] as const).map((field) => {
          const current = frameValue(frame, field);
          const previous = dayIndex > 0 ? frameValue(overview.frames[dayIndex - 1], field) : current;
          const up = dayIndex > 0 && current > previous;
          const down = dayIndex > 0 && current < previous;
          const state = OBJECT_STATES[`weekly:D${dayIndex + 1}:${field}`];
          const canEdit = allowed(curveAuthority(field)) || hasRecovery(`weekly:D${dayIndex + 1}:${field}`);
          return (
            <Td key={field} align="right">
              {state && <span className="g3-cell-tag"><ObjectTag state={state} /></span>}
              <span className="g3-cell">
                {(up || down) && <span className="g3-delta" data-dir={up ? "up" : "down"} title={up ? "比前一天高" : "比前一天低"}>
                  {up ? <TrendingUp size={13} aria-hidden /> : <TrendingDown size={13} aria-hidden />}<span className="rd-sr-only">{up ? "比前一天高" : "比前一天低"}</span>
                </span>}
                <span className="g3-num">{price(current)}</span>
                {canEdit && <IconButton data-size="sm" aria-label={`修改 D${dayIndex + 1} ${FIELD_NAME[field]}`} disabledReason={lockReason(`weekly:D${dayIndex + 1}:${field}`)} onClick={() => openCurveCellMc(dayIndex, field)}><Pencil size={13} aria-hidden /></IconButton>}
              </span>
            </Td>
          );
        })}
      </tr>
    );
  });

  const planTable = (
    <Table label="七天价格计划" className="g3-plan">
      <thead>
        <tr>
          <Th>哪一天</Th>
          <Th align="right"><Explain label="目标价" content={<><p>推进或固定到这一天时，现价按这个值发布。</p><p>提高要另一位超级管理员批准，降低直接保存；都只改计划，现价不变。</p></>} />目标价（USDT）</Th>
        </tr>
      </thead>
      <tbody>{dayRows}</tbody>
    </Table>
  );
  /** 「目前不生效」里的一周一行小表：上涨概率、波动幅度。 */
  const weekTable = (field: "pumpProbability" | "volatilityPct") => (
    <Table label={`七天${FIELD_NAME[field]}`} className="g3-vol">
      <thead><tr>{overview.frames.map((_, index) => <Th key={index}>D{index + 1}</Th>)}</tr></thead>
      <tbody>
        <tr>
          {overview.frames.map((frame, dayIndex) => {
            const state = OBJECT_STATES[`weekly:D${dayIndex + 1}:${field}`];
            return (
              <Td key={frame.dayIndex}>
                {state && <span className="g3-cell-tag"><ObjectTag state={state} /></span>}
                <span className="g3-cell">
                  <span className="g3-num">{fieldText(field, frameValue(frame, field))}</span>
                  {field === "volatilityPct"
                    ? hasRecovery(`weekly:D${dayIndex + 1}:${field}`) && <Button size="sm" aria-label={`查询或重试 D${dayIndex + 1} 波动幅度的原操作`} disabledReason={lockReason(`weekly:D${dayIndex + 1}:${field}`)} onClick={() => openCurveCellMc(dayIndex, field)}>查询或重试</Button>
                    : (allowed(curveAuthority(field)) || hasRecovery(`weekly:D${dayIndex + 1}:${field}`)) && <IconButton data-size="sm" aria-label={`修改 D${dayIndex + 1} ${FIELD_NAME[field]}`} disabledReason={lockReason(`weekly:D${dayIndex + 1}:${field}`) ?? (field === "pumpProbability" && !hasRecovery(`weekly:D${dayIndex + 1}:${field}`) ? probabilityTuningBlocked : undefined)} onClick={() => openCurveCellMc(dayIndex, field)}><Pencil size={13} aria-hidden /></IconButton>}
                </span>
              </Td>
            );
          })}
        </tr>
      </tbody>
    </Table>
  );

  const controls = [...overview.controls].sort((a, b) => (CONTROL_ORDER.indexOf(a.key) + 99) % 99 - (CONTROL_ORDER.indexOf(b.key) + 99) % 99);
  const controlCopy: Record<string, { name: string; what: string; when: string; effect: string; value: (value: string) => string }> = {
    pin: { name: "固定生效日", what: "把价格固定在七天里的某一天，自动推进停下", when: "固定到比现价高的一天要审批，其余直接生效", effect: "固定后按那天的目标价发布现价；选「不固定」现价不变，之后在排程已配置、没有暂停时按排程推进", value: (value) => value === "未钉住" ? "不固定" : value },
    schedule: { name: "自动按日推进", what: "每天几点切换到下一天的目标价，时区写在时刻后面，不写按 UTC", when: "已有排程直接保存，从下一次排程时刻起按新时间；第一次配置要另一位超级管理员批准", effect: "只改切换时间，现价不当场变；同一个 UTC 日期最多推进一次", value: (value) => value === "" ? "未配置" : displayScheduleZone(value) },
    loop: { name: "D7 之后", what: "七天走完后回到 D1 循环，还是一直用 D7", when: "确认后立即保存，到 D7 之后的那次推进才用上", effect: "只决定 D7 之后怎么走，现价不变；停在末值不是暂停", value: (value) => value },
  };

  return (
    <>
      {header}
      {confirmationPanels}

      {error && !confirm && !UNKNOWN_TEXT.test(error) && <Notice tone="warn">{error}</Notice>}
      {overviewError && overviewReadAt !== undefined ? (
        <Notice tone="warn"
          title={`以下是 ${businessStamp(overviewReadAt)}（${businessZone().label}）的概览，刷新失败`}
          action={<Button size="sm" loading={overviewReading} onClick={() => { overviewRetryFocus.current = true; void readOverview(); }}>重试</Button>}>
          {overviewError}读到最新概览后才能修改。
        </Notice>
      ) : rereadPending && overviewReading && (
        <Notice tone="progress" title="正在加载最新 UVT 价格">读到之前表里的修改先不可用；有原记录的那一项照样能打开。</Notice>
      )}
      {conclusion}

      {recoveryNotice}

      <ListBand label="UVT 价格摘要" mode="summary" items={[
        {
          key: "current-price",
          label: "UVT 现价",
          dot: "neutral",
          value: priceMissing ? "—" : price(overview.currentPrice),
          unit: priceMissing ? undefined : "USDT",
          sub: priceMissing ? "价格暂不可用" : offPlan
            ? <span className="g3-gap"><span>{gapText}</span><span>{gapReason}</span></span>
            : `等于今天 D${curDay} 计划价`,
          explain: {
            label: "UVT 现价的口径",
            content: <>
              <p>1 UVT 折合多少 USDT，是用户兑换时用的价格，取最近一次发布的价格记录。</p>
              <p>今天的计划价要等推进或固定到这一天才发布；应急改价也会让现价和计划价不同，下次推进时恢复计划价。</p>
              <p>「今天」是系统算出的当前生效日：固定的那天 &gt; 上次推进记下的那天 &gt; 都没有时按 UTC 星期几。从没推进过时，它每天跟着星期变，现价不跟着变。</p>
              <p>和计划价差多少：（现价 − 今天计划价）÷ 今天计划价。现价 {priceMissing ? "—" : `${price(overview.currentPrice)} USDT`}，今天 D{curDay} 计划价 {price(todayTarget)} USDT。</p>
            </>,
          },
        },
        {
          key: "runtime",
          label: "运行方式",
          dot: paused || runtimeStatus.tone === "warn" ? "warn" : "neutral",
          tone: paused || runtimeStatus.tone === "warn" ? "warn" : "neutral",
          value: runtimeStatus.label,
          sub: `今天 D${curDay} / 7${scheduleMissing && !paused && !pinned ? "" : ` · ${scheduleMissing ? "自动推进未配置" : displayScheduleZone(schedV)}`}`,
          explain: { label: "运行方式的口径", content: "暂停优先，其次固定，再次按排程推进。排程实际执行了没有，看「运行方式」里的排程执行情况。" },
        },
        {
          key: "peak",
          label: "本周最高目标价",
          dot: "neutral",
          value: price(peak),
          unit: "USDT",
          sub: peakDay >= 0 ? `D${peakDay + 1}` : undefined,
          explain: { label: "本周最高目标价的口径", content: "七天计划里最高的目标价，不是历史最高成交价。提高目标价时，按改后的这个值复核兑付覆盖率。" },
        },
        coverageUnknown
          ? {
              key: "coverage",
              label: "兑付覆盖率",
              dot: "neutral",
              value: "读不准",
              sub: "不按低于红线算",
              explain: { label: "兑付覆盖率的口径", content: coverageExplain },
            }
          : {
              key: "coverage",
              label: "兑付覆盖率",
              dot: overview.coverage.redlineBreached ? "danger" : "ok",
              tone: overview.coverage.redlineBreached ? "danger" : "neutral",
              value: cov,
              unit: "%",
              sub: `红线 ${redline}`,
              explain: {
                label: "兑付覆盖率的口径",
                content: <>
                  <p>现在的储备能付多少应付款，来自「资金储备与应付款」的当前数据，不是这次修改后的值。</p>
                  <p>提高价格、固定到更高的一天时，按拟发布的价格重估；恢复自动变化时按现在的覆盖率检查。低于红线就拒绝。</p>
                  <p>读不到可靠数据时这里也可能显示 0，这时以「资金储备与应付款」为准。</p>
                </>,
              },
            },
      ]} />

      <Panel title="七天价格计划"
        sub={`今天 D${curDay} · 目标价 USDT`}
        explain={<>
          <p>看图：七天里目标价怎么走、今天在第几天、哪天最高。现价和今天计划价的对照在「最近 24 小时价格」。</p>
          <p>改计划不改现价。推进到某一天（或固定到这一天）时，现价才按它的目标价发布。</p>
          <p>表里只放决定价格的目标价；上涨概率目前不影响公布价，波动幅度已停用，都在页面下方「目前不生效的参数」。</p>
        </>}>
        {weeklyHold && <div className="g3-plan-hold"><Notice tone="warn">{weeklyHold}</Notice></div>}
        <Figure width={560} stack="wide" graphic={planFigure}>
          {planTable}
        </Figure>
      </Panel>

      <div className="rd-split" data-even="">
        {historyPanel({ target: todayTarget, paused })}

        <Panel title="运行方式"
          explain="决定现价什么时候按计划切换。暂停、固定、排程、D7 之后各管一件事，每项自己保存。">
          <ConfigList label="运行方式">
            <ConfigRow name="价格自动变化"
              what="每日推进和 5 分钟采样是否在跑"
              when="暂停直接生效；恢复会提价时要审批"
              effect="暂停后不再自动推进；恢复后等下一次排程再推进，恢复时检查兑付覆盖率"
              note="暂停挡不住应急改现价和固定生效日，这两项照常发布价格。暂停只要暂停权限；恢复还要超级管理员。"
              value={<span className="g3-value">
                {paused ? <>
                  <StatusTag tone="warn" icon={PauseCircle}>已暂停</StatusTag>
                  <span className="g3-subnote">按最后一次正式发布的价格结算</span>
                </> : pinned || scheduleMissing ? <>
                  <StatusTag tone="warn" icon={pinned ? PinIcon : TriangleAlert}>{runtimeStatus.label}</StatusTag>
                  <span className="g3-subnote">仍每 5 分钟采样，不自动切换到下一天</span>
                </> : <StatusTag tone="ok">{runtimeStatus.label}</StatusTag>}
                <ObjectTag state={OBJECT_STATES.paused} />
              </span>}
              action={allowed("finprod_g3_engine_pause_toggle") || hasRecovery("paused") ? (describedBy) => (
                <Button size="sm" variant={pauseActionResumes ? "secondary" : "danger-outline"} aria-describedby={describedBy}
                  disabledReason={lockReason("paused") ?? (pauseActionResumes && !hasRecovery("paused") ? !isSuper ? "恢复只有超级管理员能操作" : resumeBlocked : undefined)}
                  onClick={pauseEngine}>{pauseActionResumes ? "恢复" : "暂停"}</Button>
              ) : undefined} />
            {controls.map((item) => {
              const copy = controlCopy[item.key];
              const raw = ctlVals[item.key] || item.value;
              const value = copy ? copy.value(item.key === "schedule" && scheduleMissing ? "" : raw) : operatorCopyText(raw);
              const first = item.key === "schedule" && scheduleMissing;
              return (
                <ConfigRow key={item.key} name={copy?.name ?? operatorCopyText(item.name)}
                  what={copy?.what ?? operatorCopyText(item.description)} when={copy?.when} effect={copy?.effect}
                  note={item.key === "schedule" && !scheduleMissing ? `当前排程：${scheduleMeta}` : undefined}
                  value={<span className="g3-value">{first ? <StatusTag tone="warn" icon={TriangleAlert}>未配置</StatusTag> : value}<ObjectTag state={OBJECT_STATES[item.key]} /></span>}
                  action={allowed("finprod_g3_write") || hasRecovery(item.key) ? (describedBy) => (
                    <Button size="sm" aria-describedby={describedBy} disabledReason={lockReason(item.key)}
                      onClick={() => openCurveCtlMc(item.key, operatorCopyText(item.name), ctlVals[item.key] || item.value)}>
                      {first ? "首次配置" : "调整"}
                    </Button>
                  ) : undefined} />
              );
            })}
          </ConfigList>
          <G3ScheduleResult read={scheduleRead} onRetry={() => void refresh()} retrying={refreshing} />
        </Panel>
      </div>

      <Fold title="应急改现价"
        summary={priceMissing ? "现价暂不可用" : `现价 ${price(overview.currentPrice)} USDT · 降低立即发布，提高要批准`}
        explain="少用的应急入口：不改七天计划，直接发布一个现价，下次推进时恢复计划价。">
        <ConfigList label="应急改现价">
          <ConfigRow name="当前价格"
            what="全站 UVT 现价，用户兑换按它成交"
            when="降低确认后立即发布；提高要另一位超级管理员批准后发布"
            effect="已完成的兑换不变；下次推进时被计划价替换（暂停或固定期间没有固定的到期时间）"
            value={<span className="g3-value">{priceMissing ? <StatusTag tone="warn" icon={TriangleAlert}>暂不可用</StatusTag> : `${price(overview.currentPrice)} USDT`}
              <ObjectTag state={OBJECT_STATES.currentPrice} />
              {environmentBlocks.currentPrice && <StatusTag tone="neutral" icon={Lock}>当前环境不能改</StatusTag>}</span>}
            action={allowed("finprod_g3_override_price_write") || hasRecovery("currentPrice") ? (describedBy) => (
              <Button size="sm" aria-describedby={describedBy} disabledReason={lockReason("currentPrice") ?? (hasRecovery("currentPrice") ? undefined : priceTuningBlocked ?? priceChangeBlocked)}
                onClick={() => adj("currentPrice", "当前价格", rawValue(overview.currentPrice), "临时改价，下次自动切换时恢复计划值", true)}>调整</Button>
            ) : undefined} />
        </ConfigList>
      </Fold>

      <Fold title="目前不生效的参数"
        summary={`2 项目前不生效 · ${retiredRows.length + 1} 项已停用，不影响公布价和兑换`}
        explain="上涨概率和初始成本价能保存，但发布价格和兑换都不读它们，已提给技术同事接上或退役。已停用的不能再改。">
        <div className="g3-subhead">七天上涨概率<span className="g3-subnote">目前不生效</span><Explain label="七天上涨概率" content={<><p>0.35 表示 35%。推进到这一天时写进当天配置；公布价直接用目标价，上涨概率目前不影响公布价。</p><p>提高要另一位超级管理员批准，降低直接保存。</p><p>{PROBABILITY_TUNING_RULE}</p></>} />
          {environmentBlocks.pumpProbability && <StatusTag tone="neutral" icon={Lock} explain={PROBABILITY_TUNING_RULE}>当前环境不能改</StatusTag>}</div>
        {weekTable("pumpProbability")}
        <ConfigList label="其他不生效的参数">
          <ConfigRow name="初始成本价" what="UVT 的初始成本价" effect="App 会收到这个值，但现在没有页面显示盈亏；不影响价格和兑换"
            value={<span className="g3-value">{overview.overrides.costBasis == null ? "未配置" : `${price(overview.overrides.costBasis)} USDT`}<ObjectTag state={OBJECT_STATES.costBasis} /></span>}
            action={allowed("finprod_g3_write") || hasRecovery("costBasis") ? (describedBy) => <Button size="sm" aria-describedby={describedBy} disabledReason={lockReason("costBasis")} onClick={() => adj("costBasis", "初始成本价", rawValue(overview.overrides.costBasis), "App 现在没有页面显示它，不影响价格和兑换")}>调整</Button> : undefined} />
        </ConfigList>
        {/* 已停用的一组和上面分开：沿用「排程执行情况」那条分隔线（.g3-run），不改共用的域样式。 */}
        <section className="g3-run" aria-label="已停用的设置">
          <div className="g3-subhead">七天波动幅度<span className="g3-subnote">已停用 · 不能再改</span><Explain label="七天波动幅度" content={<><p>七天计划里每天的波动幅度已停用，不影响价格和兑换。表里是还留着的旧值，2 表示 ±2%。</p><p>有原操作没结论时，格子里可以查询或重试。</p></>} /></div>
          {weekTable("volatilityPct")}
          {retiredRows.length > 0 && <>
          <div className="g3-subhead">其他已停用的设置<span className="g3-subnote">不能再改</span><Explain label="其他已停用的设置" content="系统已停用这几项，不影响价格和兑换。只显示还留着的旧值；有没结论的原操作时，可以查询或按原操作重试。" /></div>
          <ConfigList label="已停用的设置">
            {retiredRows.map((row) => (
              <ConfigRow key={row.key} name={RETIRED_OVERRIDE_NAME[row.key]} what={row.what} effect="已停用，不影响价格和兑换"
                value={<span className="g3-value">{row.value ?? "—"}<StatusTag tone="neutral" icon={CircleSlash}>已停用</StatusTag><ObjectTag state={OBJECT_STATES[row.key]} /></span>}
                action={hasRecovery(row.key) ? (describedBy) => <Button size="sm" aria-describedby={describedBy} disabledReason={lockReason(row.key)} onClick={row.open}>查询或重试</Button> : undefined} />
            ))}
          </ConfigList>
          </>}
        </section>
      </Fold>

      <RelatedLinks reach={reach} />
      {toastNode}
    </>
  );
}

function RelatedLinks({ reach }: { reach: ReturnType<typeof useReach> }) {
  const related = [
    reach("/finance/pool") && <Link key="pool" className="rd-link" href="/finance/pool" prefetch={false}>资金储备与应付款</Link>,
    reach("/finance-products/exchange") && <Link key="exchange" className="rd-link" href="/finance-products/exchange" prefetch={false}>兑换额度与规则</Link>,
    reach("/platform/audit", "platform_a2_read") && <Link key="audit" className="rd-link" href="/platform/audit" prefetch={false}>操作记录与审批</Link>,
  ].filter(Boolean);
  if (related.length === 0) return null;
  return (
    <nav className="rd-links" aria-label="相关页面">
      <span>相关页面</span>
      {related}
    </nav>
  );
}

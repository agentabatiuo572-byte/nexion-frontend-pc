"use client";

/**
 * H4 活动中心「既有活动与转盘」页签（第二部分）：既有活动、七类玩法、创世抽奖、转盘奖池与护栏。
 * 既有表单保留；H4 写入由共享命令层保存原请求、分流审批并恢复。
 */
import { APP_VISIBLE_TEXT_HINT, appVisibleTextError, blankCopiedContentLanguage } from "@/lib/admin/content-language-rules";
import { getRequiredContentLanguages, type OperatingLanguageCode } from "@/lib/admin/platform-experience-client";
import type { BusinessFormValue, EditComparison } from "../design-kit";
import { VerifiedReleaseButton, rejectedTag, useVerifiedRelease } from "../verified-release";
import { RETRY_REJECTED_NEXT, RETRY_REJECTED_TEXT } from "@/lib/admin/retry-rejected";
import { unsettledLookupStatus } from "../fund-command-check";
import { useHConflictDraft, type RejectedH4Draft } from "@/lib/admin/use-h-conflict-draft";
import { isHGrowthReadConflict } from "@/lib/admin/h-write-conflict";
import { ConfirmReadConflict, PendingConfirmRejected } from "@/lib/admin/h-conflict-review";
import { isDeterministicRejection } from "@/lib/admin/outcome-classification";
import { HApprovalRequired } from "@/lib/admin/h-approval-required";
import { flushSync } from "react-dom";
import { isValidElement, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlert, CircleDot, Coins, Disc3, Gift, ListChecks, Lock, LockOpen, Plus, Power, Ticket, Trash2, Wallet } from "lucide-react";
import {
  BlockState, Button, Change, Drawer, Conclusion, Explain, Fact, Facts, Fold, IrreversibleTag, ListBand, Notice, Panel, RatioBar, Stat, StatBand, StatusTag,
  ListTime,
  Table, Td, Th, Tr, type MoreMenuItem,
} from "@/app/components/rd";
import { businessStamp, businessZone } from "@/lib/admin/business-time";
import { fetchA2Operations, type A2OperationRow } from "@/lib/admin/a2-client";
import { isRetryExpired, RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import {
  fetchH3QuestEvents,
  fetchH4EventCreateCandidates,
  updateH4LocalizedContent,
  updateH4EventFeatured,
  updateH4EventReward,
  previewH4EventReward,
  previewH4EventStatus,
  updateH4EventStatus,
  createH4QuestEvent,
  deleteH4QuestEvent,
  createH4WheelTier,
  updateH4WheelProbabilities,
  updateH4WheelTier,
  deleteH4WheelTier,
  createH4WheelGuard,
  updateH4WheelGuard,
} from "@/lib/admin/h-client";
import type { H4Statistics } from "@/lib/admin/h4-statistics";
import { fetchH4WheelDailyUsage, type H4WheelDailyUsage } from "@/lib/admin/h4-daily-usage";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { useUI } from "@/lib/store/ui";
import { HI_WHEEL_SCOPE, hiEventScope, hiRewardProposal, pendingHIRewardCommand } from "@/lib/admin/hi-reward-commands";
import { ADMIN_ERROR_MESSAGES, displayAdminError, displayAdminReadError, formatAdminApiError } from "@/lib/admin/error-messages";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { isDeletableQuestEvent } from "@/lib/admin/activity-delete";
import { H4_EVENT_RULE_CODES, type EventRuleView } from "@/lib/admin/event-rules-client";
import { EVENT_CONTENT_LOCALES, eventLocalizedContentGaps, eventRuleReadiness } from "@/lib/admin/event-rule-form";
import type { HCtx, ActionConfirmReq, ConfirmReq } from "./types";
import { H4_APPROVAL_OPS, markH4Read, h4ReleasedReads, h4ReleaseSnapshot, releaseH4RejectedReplay, h4TicketResult, h4Scope, assertH4Fresh, h4ReadVersion, h4PendingFor, h4Blocked, h4ApprovalPending, h4ApprovalLockedReason, h4TicketObservations, clearH4AuditProjection, replaceH4TicketObservations, h4CommandHasPendingTicket, pendingH4Commands, submitH4Proposal, queryH4Command, h4CommandLookupState, h4CommandResource, retryH4Command, h4RetryBlockedReason, h4WheelGuardAmplifies, h4PendingConfirmRecovery, h4ReceiptRejection, settleH4RejectedCommand, isH4MediaCommand, h4CommandRequest, isH4ApprovalReceipt, confirmedH4Saves, h4RaffleSaveNeedsVerification, type H4Command, type H4ReopenRejected } from "@/lib/admin/h4-mutations";
import { RAFFLE_SAVE_PENDING } from "@/lib/admin/genesis-raffle-client";
import { hApprovalReconfirm } from "./h-approval-reconfirm";
import H4EventRules from "./h4-event-rules";
import H4GenesisRaffle, { useH4RaffleReadback } from "./h4-genesis-raffle";
import { useH4EditGuard } from "./h4-edit-guard";
import { amountText } from "./h4-promotion-ui";
import { flowClass } from "./h-list-colors";
import {
  ApprovalFact, EventCard, EventPreview, GuardCard, contentFieldsText, contentGaps, gapWeight, languageNames, KIND_LABEL, KIND_OPTIONS, LOCALE_NAME, FIELD_NAME, LegacyNameTag, ProbabilityCompare,
  WHEEL_APP_KINDS, WHEEL_KIND_LABEL, WheelBar, WheelLegend, boolValue, effectApproval, effectByDirection, effectDirect, expiredTag, formStore,
  legacyName, lifecycleOf, numericValue, pendingTag, percentText, text, unknownTag, wheelLegacyNexTier, wheelPointsTier, wheelUnit,
  type LegacyEvent, type LocaleCode, type WheelTier, actualRewardText, legacyRewardText, h4OpeningReadFailure, h4ReadConflict, H4StaleNote, H4_MISSING_ORIGINAL } from "./h4-legacy-parts";

type Model = H4Statistics & {
  events?: LegacyEvent[];
  contentLocales?: Record<string, Record<string, Record<string, Record<string, string>>>>;
  wheelTiers?: WheelTier[];
  wheelSignature?: string;
  wheelGuards?: Array<{ key: string; label: string; value: string; note?: string }>;
  trackables?: Array<{ id: string; name: string; cond: string; join: string; done: string; claim: string; geo: string }>;
};

function unavailableOperation(objectLabel?: string) {
  return new ConfirmReadConflict(undefined, objectLabel
    ? `${objectLabel}已被别人改过，原来的操作现在不能再做；你填的内容没有提交，请按最新状态重新操作。`
    : H4_MISSING_ORIGINAL, true);
}

function overviewObjectLabel(latest: Model, group: string | undefined, id: string | undefined) {
  if (group === "events" && latest.events?.some(event => event.id === id)) return "这个活动";
  if (group === "wheel-guards" && latest.wheelGuards?.some(guard => guard.key === id)) return "这个护栏";
  if (group === "wheel-tiers") {
    if (id === "probabilities" && latest.wheelTiers?.length) return "这个奖池";
    if (latest.wheelTiers?.some(tier => tier.tier === id)) return "这个奖项";
  }
}

function registeredObjectLabel(latest: Model, key?: string) {
  if (!key) return;
  const [opener, id] = JSON.parse(key) as [string, string?];
  if (opener.startsWith("openEvent") || opener === "openLocalizedContent") return overviewObjectLabel(latest, "events", id);
  if (opener === "openWheelBudget:1" || opener === "openWheelKill:1") {
    return overviewObjectLabel(latest, "wheel-guards", opener === "openWheelBudget:1" ? "budget" : "kill");
  }
  return overviewObjectLabel(latest, "wheel-tiers", opener === "openWheelProbabilities:1" ? "probabilities" : id);
}

const GUARD_NAME: Record<string, string> = { budget: "每日真钱奖预算", cap: "各奖档每日库存", kill: "真钱奖发放开关" };
const WHEEL_GUARD_TYPES = ["budget", "kill"] as const;
const wheelGuardScope = (key: string) => `H/h4_wheel_guard/${key}`;
const REWARD_PREVIEW_VALUE_ERRORS = new Set([
  "EVENT_REWARD_ASSET_INVALID", "EVENT_REWARD_INVALID", "EVENT_CONFIG_NO_CHANGE", "VALUE_TOO_LONG", "MANUAL_JSON_NOT_ALLOWED",
]);
function isPreviewExplicitRejection(error: unknown): error is Error & { reasonCode: string } {
  if (!(error instanceof Error)) return false;
  const { status, apiCode, reasonCode, bodyUnreadable, unknownOutcome } = error as Error & {
    status?: number; apiCode?: number; reasonCode?: string; bodyUnreadable?: boolean; unknownOutcome?: boolean;
  };
  return typeof status === "number" && status !== 429 && typeof apiCode === "number" && apiCode !== 0 && apiCode < 500
    && !!reasonCode && !bodyUnreadable && !unknownOutcome && isDeterministicRejection(status, apiCode);
}
const isRewardPreviewValueRejected = (error: unknown) => isPreviewExplicitRejection(error) && REWARD_PREVIEW_VALUE_ERRORS.has(error.reasonCode);

function wheelRewardNameFeedback(value: BusinessFormValue, label: string) {
  const message = appVisibleTextError(value.rewardName, label);
  return { message: message ?? "", invalid: message !== undefined, field: "rewardName", live: true };
}

const killOn = (value: string) => ["1", "true", "on", "enabled", "open", "开"].includes(value.trim().toLowerCase());
const budgetNumber = (value: string) => value.replace(/[$,\s]/g, "");
/** 护栏说明按分句折行，不在「UVT 安慰奖」这类词中间断开。 */
const clauses = (text: string) => text.split(/(?<=，)/).map((part) => <span key={part} className="h4-clause">{part}</span>);
function pendingGuardProposedText(key: typeof WHEEL_GUARD_TYPES[number], row?: { after?: string }): string | null {
  const raw = row?.after?.trim();
  if (!raw || raw === "—") return null;
  // A2 projects creation as 新建护栏：…；护栏值：… and updates as 护栏值：….
  let value: unknown = /^(?:新建护栏：.*；)?护栏值：([^；]+)$/.exec(raw)?.[1] ?? raw;
  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      value = parsed.guardValue ?? parsed.value;
    } catch {
      return null;
    }
  }
  const clean = typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value).trim() : "";
  if (!clean) return null;
  if (key === "budget") {
    const num = budgetNumber(clean);
    return /^\d+(?:\.\d{1,2})?$/.test(num) ? `${amountText(num)} USDT / 天` : null;
  }
  if (key === "kill") {
    const lower = clean.toLowerCase();
    if (["1", "true", "on", "enabled", "open", "开"].includes(lower)) return "开";
    if (["0", "false", "off", "disabled", "close", "closed", "关"].includes(lower)) return "关";
    return null;
  }
  return null;
}
/** 今天还剩多少预算：两个十进制串按位相减，不经浮点、不舍入。只用于显示。 */
const decimalMinus = (left: string, right: string) => {
  if (!/^\d+(\.\d+)?$/.test(left) || !/^\d+(\.\d+)?$/.test(right)) return null;
  const places = Math.max(...[left, right].map((value) => (value.split(".")[1] ?? "").length));
  const scaled = (value: string) => { const [whole, fraction = ""] = value.split("."); return BigInt(whole + fraction.padEnd(places, "0")); };
  const diff = scaled(left) - scaled(right);
  const digits = (diff < BigInt(0) ? -diff : diff).toString().padStart(places + 1, "0");
  return `${diff < BigInt(0) ? "-" : ""}${places ? `${digits.slice(0, -places)}.${digits.slice(-places)}` : digits}`;
};
const USAGE_DAY = "按 UTC 日统计，北京时间每天早上 8 点换日。";
/** 今天实际发出按奖型分行：USDT 是真钱，UVT 和代金券只给笔数。 */
const AWARD_ASSET: Record<string, { label: string; noMoney?: string }> = {
  USDT: { label: "USDT 真钱奖" },
  UVT: { label: "UVT（含安慰奖）", noMoney: "UVT 不算真钱，只记笔数" },
  NEX: { label: "UVT · 旧名称", noMoney: "UVT 不算真钱，只记笔数" },
  COUPON: { label: "代金券", noMoney: "券不是钱，只记张数" },
};

/** 原操作写成一句「做什么 · 对哪一项」，不露命令号和对象键。 */
/** 审批申请按操作写动词；后端登记的 action 是一类操作的统称，不够具体。 */
const H4_OP_VERB: Record<string, string> = {
  h4_legacy_event_reward_update: "修改活动奖励", h4_legacy_event_open: "开放活动", h4_event_rule_enable: "开启玩法", h4_genesis_raffle_open: "开放抽奖报名",
  h4_wheel_guard_create: "新建转盘护栏", h4_wheel_guard_update: "调整转盘护栏", h4_wheel_tier_create: "新建转盘奖项", h4_wheel_tier_update: "编辑转盘奖项",
  h4_wheel_tier_delete: "删除转盘奖项", h4_wheel_probabilities_update: "调整转盘概率",
};
const H4_EVENT_FIELD: Record<string, string> = { reward: "活动奖励", status: "活动状态", featured: "活动主推", content: "App 上的文字" };

function hiCommandSubject(record: H4Command, eventName: (id: string) => string) {
  if (!("proposal" in record.request)) {
    const guard = /^\/quest-events\/wheel-guards\/([^/]+)$/.exec(record.request.path);
    if (guard) return `转盘护栏 · ${GUARD_NAME[decodeURIComponent(guard[1])] ?? decodeURIComponent(guard[1])}`;
    const rule = /^\/event-rules\/([^/]+)$/.exec(record.request.path);
    if (rule) return `保存玩法配置 · ${eventName(decodeURIComponent(rule[1]))}`;
    const event = /^\/quest-events\/events\/([^/]+)\/(reward|status|featured|content)(?:\/|$)/.exec(record.request.path);
    return event ? `${H4_EVENT_FIELD[event[2]]} · ${eventName(decodeURIComponent(event[1]))}` : record.action;
  }
  const input = record.request.proposal, values = input.command.params.values as Record<string, unknown>;
  const guardKey = values.guardKey === undefined ? undefined : String(values.guardKey);
  return `${H4_OP_VERB[input.command.op] ?? input.action} · ${String(values.eventCode ? eventName(String(values.eventCode)) : values.tierName ?? (guardKey && (GUARD_NAME[guardKey] ?? guardKey)) ?? values.id ?? "转盘奖池")}`;
}

/** 原记录里存的改动，写成「从多少到多少」。只读保存的原请求，不拿现在读到的数据补。 */
function hiCommandChange(record: H4Command): string | undefined {
  const plain = (value: unknown) => value === undefined || value === null || value === "" ? "—" : legacyName(value).text;
  const guard = (key: unknown, from: unknown, to: unknown) => key === "kill" ? `${killOn(String(from ?? "")) ? "开" : "关"} → ${killOn(String(to ?? "")) ? "开" : "关"}`
    : key === "budget" ? `${from === undefined ? "—" : amountText(budgetNumber(String(from)))} → ${amountText(budgetNumber(String(to ?? "")))} USDT / 天` : `${plain(from)} → ${plain(to)}`;
  const tier = (v: Record<string, unknown>) => `概率 ${plain(v.probabilityPct)}% · 每次 ${plain(v.rewardAmount)} ${WHEEL_KIND_LABEL[String(v.rewardKind ?? "").toLowerCase()] ?? ""}`.trim();
  const probabilities = (map: unknown) => Object.entries((map ?? {}) as Record<string, unknown>).map(([name, pct]) => `${name} ${plain(pct)}%`).join(" · ");
  if ("proposal" in record.request) {
    const v = record.request.proposal.command.params.values as Record<string, unknown>;
    switch (record.request.proposal.command.op) {
      case "h4_legacy_event_reward_update": return `${plain(v.expectedValue)} → ${plain(v.value)}`;
      case "h4_legacy_event_open": return "预告 → 开放";
      case "h4_event_rule_enable": return "关闭 → 第一次开启";
      case "h4_genesis_raffle_open": return "草稿 → 开放报名";
      case "h4_wheel_guard_update": return guard(v.guardKey, v.expectedValue, v.value);
      case "h4_wheel_guard_create": return guard(v.guardKey, undefined, v.guardValue).replace(/^.*→ /, "新建：");
      case "h4_wheel_tier_create": return `新建：${tier(v)}`;
      case "h4_wheel_tier_update": return `改成：${tier(v)}`;
      case "h4_wheel_tier_delete": return "删除这一档";
      case "h4_wheel_probabilities_update": return probabilities(v.probabilities);
      default: return undefined;
    }
  }
  const { path, method } = record.request;
  if (path.startsWith("/media/uploads?")) {
    const target = record.uploadTarget;
    const place = !target ? "" : target.kind === "banner" ? ` · 原活动 v${target.version} 草稿` : " · 原奖励的处置证据";
    try { return `文件 ${String(JSON.parse(record.request.body).fileName ?? "—")}${place}`; } catch { return undefined; }
  }
  let b: Record<string, unknown>;
  try { b = JSON.parse(record.request.body); } catch { return undefined; }
  if (path.startsWith("/quest-events/wheel-guards/")) return guard(decodeURIComponent(path.split("/")[3]), b.expectedValue, b.value);
  if (path === "/quest-events/wheel-guards") return guard(b.guardKey, undefined, b.guardValue).replace(/^.*→ /, "新建：");
  if (path === "/quest-events/wheel-tiers/probabilities") return probabilities(b.probabilities);
  if (path.startsWith("/quest-events/wheel-tiers")) return method === "DELETE" ? "删除这一档" : `${method === "POST" ? "新建" : "改成"}：${tier(b)}`;
  if (/\/featured$/.test(path)) return String(b.value) === "true" ? "设为主推" : "取消主推";
  if (/\/status$/.test(path)) return `→ ${b.value === "ongoing" ? "开放" : b.value === "ended" ? "结束" : plain(b.value)}`;
  if (/\/reward$/.test(path) || path.includes("/content/")) return `${plain(b.expectedValue === "__MISSING__" ? "" : b.expectedValue)} → ${plain(b.value)}`;
  return undefined;
}

// A2's decimal parser requires a leading digit and no plus sign; keep every entered digit.
function h4ProposalDecimal(value: string | undefined, field: string) {
  const raw = value?.trim();
  if (!raw) throw new Error(`请填写${field}`);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
    throw new Error(`${field}请填写普通十进制数字，不支持科学计数法`);
  }
  return raw.replace(/^\+/, "").replace(/^(-?)\./, (_match, sign: string) => `${sign}0.`).replace(/\.$/, "");
}

// Mirrors OpsGrowthService.increasesUvtFallback, including the backend's ordered comfort pool.
function increasesUvtFallback(tiers: Array<Record<string, any>>, changed: Record<string, any>, directlyDrawn: boolean) {
  let afterChanged = false;
  for (const tier of tiers) {
    if (boolValue(tier.real) || text(tier.kind).toLowerCase() !== "uvt") continue;
    if (tier === changed) { afterChanged = true; continue; }
    const higher = (directlyDrawn || afterChanged) && numericValue(tier.amount) > numericValue(changed.amount);
    if (higher && (directlyDrawn || tiers.some(draw => draw !== changed && draw !== tier && numericValue(draw.prob) > 0
      && (boolValue(draw.real) || numericValue(draw.dailyStock) > 0)))) return true;
    if (numericValue(tier.dailyStock) <= 0) return false;
  }
  return false;
}

export type LegacySection = "events" | "plays" | "wheel";

/** 输入框不带单位（共用改值框放不下长单位）、再确认里要写单位的改值框，按标题给单位，只用于显示。 */
const RECONFIRM_UNIT: Record<string, string> = { 调整每日真钱奖预算: "USDT / 天" };

function savedFields(body: Record<string, unknown>, keys = Object.keys(body)): BusinessFormValue {
  return Object.fromEntries(keys.filter(key => body[key] === null || ["string", "number", "boolean"].includes(typeof body[key]))
    .map(key => [key, String(body[key] ?? "")]));
}

function wheelDraftFields(body: Record<string, unknown>, tier?: string): BusinessFormValue {
  const rows = typeof body.expectedSignature === "string" ? body.expectedSignature.split(";").map(row => row.split("|")) : [];
  if (!tier) {
    const mine = savedFields((body.probabilities ?? {}) as Record<string, unknown>);
    for (const [id, , probability] of rows) if (mine[id] !== undefined && Number(mine[id]) === Number(probability)) delete mine[id];
    return mine;
  }
  const mine = savedFields(body, ["rewardName", "rewardKind", "realOutflow", "rewardAmount", "voucherId", "dailyStock"]);
  const opened = rows.find(row => row[0] === tier);
  if (!opened || opened.length !== 8) return mine;
  const [, name, , real, kind, amount, voucher, stock] = opened;
  const before = { rewardName: name, rewardKind: kind, realOutflow: real === "true" ? "1" : "0", rewardAmount: amount, voucherId: voucher === "null" ? "" : voucher, dailyStock: stock };
  return Object.fromEntries(Object.entries(mine).filter(([key, value]) => value !== before[key as keyof typeof before]
    && (!(key === "rewardAmount" || key === "dailyStock") || Number(value) !== Number(before[key]))));
}

export default function H4LegacyCenter({ ctx, section: sub, onSection }: { ctx: HCtx; section: LegacySection; onSection: (section: LegacySection, after?: () => void) => void }) {
  const { toast } = ctx;
  const leaveGuard = useH4EditGuard();
  const adminId = useAdminAuth(state => state.session?.adminId);
  const canReadPromotion = useAdminAuth(state => state.session?.authorities.includes("growth_promotion_read"));
  const release = useVerifiedRelease(toast);
  const activeRecovery = useRef<{ key: string; request: ActionConfirmReq } | null>(null);
  const ownsRetry = (record: H4Command) => activeRecovery.current?.key === record.commandKey
    && activeRecovery.current.request === ctx.currentActionConfirm();
  const anotherConfirmOpen = (record: H4Command) => {
    const modals = document.querySelectorAll('.rd-modal[data-state="open"]');
    return ownsRetry(record) ? modals.length > 1 : !!ctx.currentActionConfirm() || modals.length > 0;
  };
  const reopenRule = useRef<H4ReopenRejected | null>(null);
  const reopenRaffle = useRef<H4ReopenRejected | null>(null);
  const readSavedRules = useRef<((shouldClose: (scope: string) => boolean) => Promise<boolean>) | null>(null);
  const readSavedRaffles = useRef<((shouldClose: (scope: string) => boolean) => Promise<boolean>) | null>(null);
  /** 直接保存被判定要走审批：换成审批确认，值和理由沿用（H-改走审批）。 */
  const approvalReconfirm = (error: HApprovalRequired, req: ActionConfirmReq | ConfirmReq, reason: string, value?: string, businessValue?: BusinessFormValue, comparison?: EditComparison) => {
    const edit = "edit" in req ? req.edit : undefined;
    const facts = "facts" in req ? typeof req.facts === "function" ? req.facts(value, businessValue) : req.facts : "content" in req ? req.content : undefined;
    const fields = "businessForm" in req && req.businessForm?.kind === "multi-field" ? req.businessForm.fields : [];
    const creating = (error.input as { method: string }).method === "POST";
    const before = Object.fromEntries(fields.map(field => [field.key, field.current]));
    const unit = (key: string, values: Record<string, string | undefined>) => key === "probabilityPct" ? "%"
      : key === "rewardAmount" ? values.rewardKind === "coupon" ? "张" : wheelUnit({ kind: values.rewardKind })
      : key === "guardValue" && values.guardKey === "budget" ? "USDT / 天" : undefined;
    const changes = businessValue && !(isValidElement(facts) && facts.type === ProbabilityCompare) ? fields.filter(field => !field.key.startsWith("__")).map(field => ({ key: field.key, label: field.label, labels: field.optionLabels,
      before: creating ? null : field.current ?? null, after: businessValue[field.key] ?? null,
      beforeUnit: creating ? undefined : unit(field.key, before), afterUnit: unit(field.key, businessValue),
      // 代金券不管填多少，每次只发 1 张（AppGrowthWheelService.award）。
      ...(field.key === "rewardAmount" && !creating && before.rewardKind === "coupon" ? { beforeShown: "1 张" } : {}),
      ...(field.key === "rewardAmount" && businessValue.rewardKind === "coupon" ? { afterShown: "1 张" } : {}),
    })) : undefined;
    return hApprovalReconfirm(error, { changes,
      hasPending: () => !!h4PendingFor(h4Scope((error.input as { path: string }).path, JSON.parse((error.input as { body: string }).body))),
      onUnknown: () => ctx.closeConfirm?.(), action: req.action, title: req.title, reason, approver: "另一位超级管理员", holds: creating ? "现有配置" : "这一项",
      change: comparison ? <Change from={comparison.before} to={comparison.after} />
        : edit && value !== undefined ? (unit => <Change from={`${edit.current || "—"}${unit ? ` ${unit}` : ""}`} to={`${value}${unit ? ` ${unit}` : ""}`} />)(edit.unit ?? RECONFIRM_UNIT[String(req.title)]) : undefined,
      // 有逐项改动时不再放原框的「现在」事实；只有改已有一项时补一行对象（目前是转盘奖项编辑）。
      context: edit || changes ? undefined : facts,
      subject: changes && !creating && typeof req.action === "string" && req.action.includes(" · ") ? <Fact k="奖项">{req.action.slice(req.action.indexOf(" · ") + 3)}</Fact> : undefined,
      completed: async result => { await apply(result); } });
  };
  const openActionConfirm = (req: ActionConfirmReq, getComparison?: () => EditComparison | undefined, restored?: RejectedH4Draft) => {
    const version = h4ReadVersion("overview");
    const reopenedAfterConflict = conflictDraft.reopenedAfterConflict;
    const facts = req.facts;
    let retained: H4Command | undefined;
    const original = () => pendingH4Commands().find(r => r.commandKey === retained?.commandKey);
    const opened: ActionConfirmReq = { ...req,
      facts: reopenedAfterConflict ? (value?: string, businessValue?: BusinessFormValue) => <><H4StaleNote />{typeof facts === "function" ? facts(value, businessValue) : facts}</> : facts,
      blockedReason: req.blockedReason ?? (version === undefined && !(req.edit?.review && conflictDraft.rejection) ? displayAdminError(new Error("H4_REFRESH_REQUIRED")) : undefined),
      getPendingReason: () => original()?.reason,
      getPendingRecovery: () => h4PendingConfirmRecovery(original(), async () => {
        if (!await reload()) throw new Error("已保存，但最新数据加载失败");
        ctx.openActionConfirm(null);
      }),
      run: async (reason, value, businessValue) => {
        if (retained && pendingH4Commands().some(r => r.commandKey === retained!.commandKey)) {
          try { if (!retained.acknowledged) await retryH4Command(retained); }
          finally { if (!pendingH4Commands().some(r => r.commandKey === retained!.commandKey)) ctx.openActionConfirm(null); await reloadH4Approvals(); await reload(); }
          return;
        }
        const before = new Set(pendingH4Commands().map(r => r.commandKey));
        setStale(null);
        try {
          if (!req.edit?.review) assertH4Fresh("overview", version);
          await req.run(reason, value, businessValue);
        }
        catch (cause) {
          if (cause instanceof HApprovalRequired) { ctx.openActionConfirm(null); ctx.openConfirm(approvalReconfirm(cause, req, reason, value, businessValue, getComparison?.())); return; }
          throw cause;
        }
        finally { retained = pendingH4Commands().find(r => !before.has(r.commandKey)); }
      },
    };
    ctx.openActionConfirm(req.edit?.review && !conflictDraft.rejection && !restored ? opened : conflictDraft.action(opened, undefined, restored));
  };
  const openConfirm = (req: ConfirmReq, latestReadVersion?: () => number | undefined, prepare?: (request: ConfirmReq) => Promise<void>) => {
    const version = h4ReadVersion("overview");
    let retained: H4Command | undefined;
    const original = () => pendingH4Commands().find(r => r.commandKey === retained?.commandKey);
    const wrapped = conflictDraft.confirm({ ...req, freezePendingInput: true, replayPendingInput: true,
      content: conflictDraft.reopenedAfterConflict ? <><H4StaleNote />{req.content}</> : req.content,
      getPendingBlockReason: () => req.getPendingBlockReason?.() ?? (version === undefined ? displayAdminError(new Error("H4_REFRESH_REQUIRED")) : undefined),
      getPendingReason: () => original()?.reason,
      getPendingRecovery: () => h4PendingConfirmRecovery(original(), async () => {
        if (!await reload()) throw new Error("已保存，但最新数据加载失败");
        ctx.closeConfirm?.();
      }),
      run: async (reason, value) => {
        if (retained && pendingH4Commands().some(r => r.commandKey === retained!.commandKey)) {
          try { if (!retained.acknowledged) await retryH4Command(retained); }
          finally { if (!pendingH4Commands().some(r => r.commandKey === retained!.commandKey)) ctx.closeConfirm?.(); await reloadH4Approvals(); await reload(); }
          return;
        }
        const before = new Set(pendingH4Commands().map(r => r.commandKey));
        setStale(null);
        try {
          assertH4Fresh("overview", latestReadVersion?.() ?? version);
          return await req.run(reason, value);
        }
        catch (cause) {
          // 返回 false：原确认框不自己关，换成审批确认。
          if (cause instanceof HApprovalRequired) { ctx.openConfirm(approvalReconfirm(cause, req, reason, value)); return false; }
          throw cause;
        }
        finally { retained = pendingH4Commands().find(r => !before.has(r.commandKey)); }
      },
    });
    if (prepare) void prepare(wrapped);
    else ctx.openConfirm(wrapped);
  };
  const canModuleWrite = ctx.can("growth_h4_write");
  const canWheelWrite = useAdminAuth(state => !!state.session?.authorities.includes("growth_h4_wheel_pool_write"));
  const [, pendingDeleteChanged] = useState(0);
  useEffect(() => { const changed = () => pendingDeleteChanged(v => v + 1); window.addEventListener("admin-h4-pending-changed", changed); return () => window.removeEventListener("admin-h4-pending-changed", changed); }, []);
  const [wheelDailyUsage, setWheelDailyUsage] = useState<H4WheelDailyUsage | null>(null);
  const [wheelDailyUsageError, setWheelDailyUsageError] = useState<string | null>(null);
  const reloadWheelUsage = async () => {
    setWheelDailyUsage(null); setWheelDailyUsageError(null);
    try { setWheelDailyUsage(await fetchH4WheelDailyUsage()); }
    catch (cause) { setWheelDailyUsageError(displayAdminReadError(cause)); }
  };
  const [overview, setOverview] = useState<{ data: Model; owner: number | undefined; readAt: number } | null>(null);
  const snapshot = overview && overview.owner === adminId ? overview : null;
  const model = snapshot?.data ?? null;
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<{ message: string; inRecovery: boolean } | null>(null);
  const error = readError?.message;
  const retainedOverview = readError?.inRecovery ? snapshot : null;
  const overviewWriteBlock = loading || error ? ADMIN_ERROR_MESSAGES.H4_REFRESH_REQUIRED : undefined;
  const conflictDraft = useHConflictDraft(!loading && !error && h4ReadVersion("overview") !== undefined, {
    readConflict: (afterRead, kind, req, key) => h4ReadConflict(async () => {
      const latest = await reload();
      if (!latest) throw overviewError.current ?? new Error("既有活动与转盘加载失败");
      const found = await afterRead(() => {
        setStale(typeof req.title === "string" ? req.title : typeof req.action === "string" ? req.action : "这次修改");
        if (kind === "action") ctx.openActionConfirm(null); else ctx.closeConfirm?.();
      });
      if (!found) throw unavailableOperation(registeredObjectLabel(latest, key));
    }),
  });
  const canReadA2 = useAdminAuth(state => !!state.session?.authorities.includes("platform_a2_read"));
  // 已建成、等别人批的 H4 审批单只在审批中心里；这里读一次，好让运营在本页看到哪项在等批。
  const [h4ApprovalsError, setH4ApprovalsError] = useState<string | null>(null);
  const [h4ApprovalsDenied, setH4ApprovalsDenied] = useState(false);
  const approvalsRequest = useRef(0);
  const [lookupKey, setLookupKey] = useState("");
  /** 原操作已被拒绝或未执行、却接不回编辑的（多是没有修改权限）：这一行留着终态和原因，点「知道了」才收起（OP-81、ST-57）。 */
  const [heldRejections, setHeldRejections] = useState<ReadonlySet<string>>(() => new Set());
  const [rejectionReadErrors, setRejectionReadErrors] = useState<ReadonlyMap<string, string>>(() => new Map());
  /** 已经写进拒绝行里的这次读错：同一件事只说一处，不再弹会消失的提示（ST-57、VS-105）。 */
  const inlineReadErrors = useRef(new WeakSet<object>());
  /** 被「别人先改过」拒绝后，页面已重读；这条提醒留到运营关掉或下次提交。只决定显示。 */
  const [stale, setStale] = useState<string | null>(null);
  const [rules, setRules] = useState<EventRuleView[] | null>(null);
  const [requiredLanguages, setRequiredLanguages] = useState<readonly OperatingLanguageCode[]>(EVENT_CONTENT_LOCALES);
  const currentLanguages = useRef(requiredLanguages);
  const [contentRefresh, setContentRefresh] = useState(0);
  const raffleReadback = useH4RaffleReadback(ctx);
  const [contentId, setContentId] = useState<string | null>(null);
  const [loadingCreateCandidates, setLoadingCreateCandidates] = useState(false);
  const createRequest = useRef(0);
  const openingRequest = useRef(0);
  const overviewReady = !!model && !error;
  useLayoutEffect(() => {
    setLoadingCreateCandidates(false);
    return () => { createRequest.current += 1; openingRequest.current += 1; };
  }, [sub, adminId, canModuleWrite, overviewReady, contentId]);
  const localizedDraft = useRef<{ code: string; field: string; locale: LocaleCode; value: string; reason: string } | null>(null);
  const reloadH4Approvals = async (checkOriginals = false) => {
    const request = ++approvalsRequest.current;
    const owner = useAdminAuth.getState().session?.adminId;
    const current = () => request === approvalsRequest.current && owner === useAdminAuth.getState().session?.adminId;
    setH4ApprovalsError(null);
    if (checkOriginals) {
      const originals = pendingH4Commands().filter(r => "proposal" in r.request);
      await Promise.allSettled(originals.map(async record => {
        const result = await queryH4Command(record);
        if (result && "ticket" in result && result.ticket && result.ticket.status !== "pending") {
          await readOutcome(record, result.ticket, false);
        }
      }));
    }
    if (!current()) return;
    if (!canReadA2) {
      clearH4AuditProjection();
      return;
    }
    try {
      const overview = await fetchA2Operations({ domain: "H", status: "pending" });
      if (!current()) return;
      const rows = overview.operationQueue.filter(row => row.status === "pending" && H4_APPROVAL_OPS.has(row.operationCode ?? ""));
      setH4ApprovalsDenied(false);
      replaceH4TicketObservations(rows);
    } catch (cause) {
      if (!current()) return;
      const status = cause as { status?: number; httpStatus?: number; apiCode?: number } | null;
      if (isPermissionDenied(cause) || status?.status === 403 || status?.httpStatus === 403 || status?.apiCode === 403) {
        setH4ApprovalsDenied(true);
        clearH4AuditProjection();
        announcePermissionDenied({ silent: true });
      } else {
        setH4ApprovalsDenied(false);
        setH4ApprovalsError(displayAdminReadError(cause));
      }
    }
  };
  const overviewRequest = useRef(0);
  /** 保存原始读取错误供发起重读的确认框或恢复行使用。 */
  const overviewError = useRef<unknown>(null);
  useEffect(() => {
    void reload();
    void reloadH4Approvals(true);
    return () => { overviewRequest.current++; approvalsRequest.current++; };
  }, [canReadA2, adminId]);

  const reload = async (withUsage = true, beforeRestore = false) => {
    const request = ++overviewRequest.current;
    if (withUsage) void reloadWheelUsage();
    markH4Read("overview", false);
    overviewError.current = null;
    setLoading(true);
    const owner = useAdminAuth.getState().session?.adminId;
    try {
      const [result, required] = await Promise.all([fetchH3QuestEvents("events"), getRequiredContentLanguages()]);
      if (request !== overviewRequest.current || owner !== useAdminAuth.getState().session?.adminId) return false;
      const next = result as Model;
      const readAt = Date.now();
      const applyOverview = () => {
        currentLanguages.current = required;
        setRequiredLanguages(required);
        setOverview({ data: next, owner, readAt });
        setLoading(false);
        setReadError(null);
        markH4Read("overview", true);
      };
      // Recovery reopens an action registered by the render of this exact model.
      if (beforeRestore) flushSync(applyOverview);
      else applyOverview();
      return next;
    } catch (err) {
      if (request === overviewRequest.current && owner === useAdminAuth.getState().session?.adminId) {
        overviewError.current = err;
        const inRecovery = beforeRestore && !isPermissionDenied(err);
        setReadError({ message: displayAdminReadError(err), inRecovery });
      }
      return false;
    } finally {
      if (request === overviewRequest.current) setLoading(false);
    }
  };

  const apply = async (next: unknown) => {
    if (isH4ApprovalReceipt(next)) { await reloadH4Approvals(); await reload(); toast(h4TicketResult(next.ticket)); return false; }
    return await reload();
  };

  const proposeH4 = async (scope: string, op: string, values: Record<string, unknown>, before: string, after: string,
    reason: string, form?: Record<string, string>, editValue?: string) => {
    const session = useAdminAuth.getState().session;
    if (!session) throw new Error("登录已失效，请重新登录后核对原操作。");
    const result = await submitH4Proposal(scope, hiRewardProposal(session, op, values, before, after, reason), form, editValue);
    await apply(result);
  };

  const wheelCommandBlocks = (_op: string, _tierName?: string) => {
    if (!h4Blocked(HI_WHEEL_SCOPE)) return false;
    toast("原操作结果未知，请先在本页顶部查询原操作。", "warn");
    return true;
  };

  const localizedValue = (code: string, field: "name" | "description" | "rewardName", locale: LocaleCode) =>
    text(model?.contentLocales?.event?.[code]?.[locale]?.[field], "");
  const eventName = (id: string) => {
    const zh = text(model?.contentLocales?.event?.[id]?.zh?.name, "");
    return zh || text((model?.events ?? []).find((event) => event.id === id)?.name, id);
  };

  // ===== 既有活动 =====
  const openEventReward = (event: LegacyEvent) => {
    if (h4Blocked(hiEventScope(event.id))) { toast("原操作结果未知，请先在本页顶部查询原操作。", "warn"); return; }
    const current = text(event.reward);
    // Rule existence and fixed-code support are independent backend conditions.
    // Unknown reads must not be interpreted as a rule-less event.
    const ruleBased = event.rewardCopyOnly !== undefined ? event.rewardCopyOnly
      : rules === null ? null : H4_EVENT_RULE_CODES.has(event.id) && !!ruleOf(event.id);
    if (ruleBased === null) { toast("活动规则读取失败，请刷新后重试。", "warn"); return; }
    type RewardPreview = Awaited<ReturnType<typeof previewH4EventReward>>;
    const incompletePreview = "活动奖励预览不完整，本次未提交；请刷新活动后核对。";
    let baseline = event;
    let reviewVersion = h4ReadVersion("overview");
    let reviewed: { value: string; expectedValue: string; preview: RewardPreview; comparison: EditComparison; submitReason?: string } | undefined;
    const subject = <Fact k="活动">{eventName(event.id)}</Fact>;
    const rewardFacts = (activity: LegacyEvent, reviewedCopy = false, approvalRequired = false) => <Facts>{subject}{ruleBased
      ? <>{!reviewedCopy && <Fact k="现在的奖励">{legacyRewardText(text(activity.reward))}{legacyName(activity.reward).legacy && <LegacyNameTag where="奖励文字" />}</Fact>}
        <Fact k="改的是">这页登记的奖励文字</Fact><Fact k="App 上">{activity.appRewardNames ? <>显示「{activity.appRewardNames.zh || "—"}」，按玩法规则写，不随这里改</> : "每种语言显示填的奖项名，没填的显示玩法规则摘要"}</Fact><Fact k="发奖">按「七类玩法」的规则，不变</Fact></>
      : activity.appRewardNames && <Fact k="App 现在显示">{activity.appRewardNames.zh || "—"}</Fact>}
      {approvalRequired && <ApprovalFact amplify="这次修改" object="奖励" />}
    </Facts>;
    const rewardReview = ({ preview, comparison }: NonNullable<typeof reviewed>) => ({
      comparison,
      amplifies: preview.approvalRequired,
      effect: preview.approvalRequired ? effectApproval("奖励") : effectDirect,
      confirmLabel: preview.approvalRequired ? "提交审批" : ruleBased ? "提交修改" : "确认修改",
      coverageCheck: preview.approvalRequired ? "批准执行时检查兑付覆盖率。" : undefined,
      facts: rewardFacts(baseline, true, preview.approvalRequired),
    });
    openActionConfirm({ briefKind: "config",
      action: `活动奖励 · ${event.name}`,
      title: "修改活动奖励",
      effect: ruleBased ? effectDirect : undefined,
      detail: ruleBased ? "只改这页登记的奖励文字，App 上显示的奖励和发多少都不变。" : "填写新奖励后确认。",
      // 影响写这次的真实后果（OP-53、OP-146）：核对后用读到的改后实额代入。
      statedBrief: ruleBased
        ? { impact: "只改这页登记的奖励文字，App 上显示的奖励和发多少都不变。", check: "核对现在和改后的奖励文字，理由写清依据或工单号。" }
        : (_form, after) => ({ impact: after ? `改成 ${after}：之后达标领奖的用户按 ${after} 发放。` : "之后达标领奖的用户按改后的奖励发放。", check: "核对现在和改后的奖励，理由写清依据或工单号。" }),
      facts: rewardFacts(event),
      confirmLabel: "提交修改",
      reasonPlaceholder: "例如：按运营排期调整奖励，工单号",
      getPendingReason: () => pendingHIRewardCommand(hiEventScope(event.id))?.payload.input.reason,
      edit: { kind: "text", current,
        displayCurrent: ruleBased ? undefined : actualRewardText(event.rewardAmount, event.rewardType),
        initialValue: pendingHIRewardCommand(hiEventScope(event.id))?.editValue, hint: ruleBased ? undefined : "只认正数的 UVT 或 USDT，如 100 UVT",
        review: {
          conflictOnly: ruleBased,
          readFailTitle: "奖励预览没读到",
          isConflict: error => isHGrowthReadConflict(error) || error instanceof Error && error.message === "H4_REFRESH_REQUIRED",
          isValueRejected: isRewardPreviewValueRejected,
          conflictNote: readLatest => <H4StaleNote readLatest={readLatest} />,
          read: async (value, signal, refresh, submitReason) => {
            if (refresh) {
              reviewed = undefined;
              const latest = await reload();
              signal.throwIfAborted();
              if (!latest) throw overviewError.current ?? new Error("既有活动与转盘加载失败");
              const refreshed = latest.events?.find(row => row.id === event.id);
              if (!refreshed) throw new Error("最新读取里没有这项活动");
              if (lifecycleOf(refreshed, requiredLanguages).key === "ended") throw new Error("已结束的活动不能改奖励");
              baseline = refreshed;
              reviewVersion = h4ReadVersion("overview");
            }
            assertH4Fresh("overview", reviewVersion);
            const expectedValue = text(baseline.reward);
            // A successful read-only retry can supply the next explicit submit.
            if (submitReason !== undefined && reviewed?.submitReason === submitReason && reviewed.value === value
              && reviewed.expectedValue === expectedValue) return rewardReview(reviewed);
            reviewed = undefined;
            const preview = await previewH4EventReward(event.id, value, expectedValue, submitReason ?? "", signal);
            signal.throwIfAborted();
            if (!ruleBased && (preview.currentReward === undefined || !preview.proposedReward)) throw new Error(incompletePreview);
            const comparison = ruleBased
              ? { before: legacyRewardText(preview.current) || "—", after: legacyRewardText(preview.proposed) || "—" }
              : {
                before: actualRewardText(preview.currentReward?.amount, preview.currentReward?.asset),
                after: actualRewardText(preview.proposedReward?.amount, preview.proposedReward?.asset),
              };
            reviewed = { value, expectedValue, preview, comparison, submitReason };
            return rewardReview(reviewed);
          },
        },
      },
      run: async (reason, value) => {
        if (!value) return;
        const saved = reviewed?.value === value ? reviewed : undefined;
        assertH4Fresh("overview", reviewVersion);
        if (!saved) throw new Error(incompletePreview);
        const { expectedValue, preview } = saved;
        // A new write attempt for ordinary copy must preview again.
        if (saved.submitReason !== undefined) reviewed = undefined;
        if (preview.approvalRequired) {
          await proposeH4(hiEventScope(event.id), "h4_legacy_event_reward_update", { eventCode: event.id, value, expectedValue },
            preview.current, preview.proposed, reason, undefined, value);
          return;
        }
        if (await apply(await updateH4EventReward(event.id, value, expectedValue, reason))) toast(`${event.name} 奖励已更新`);
      },
    }, () => reviewed?.comparison);
  };

  const eventContent = model?.contentLocales?.event ?? {};
  const requiredText = languageNames(requiredLanguages);
  const optionalText = languageNames(EVENT_CONTENT_LOCALES.filter(code => !requiredLanguages.includes(code)));
  const missingFor = (event: LegacyEvent, required = requiredLanguages, content = eventContent) =>
    eventLocalizedContentGaps(content[event.id], event.appUsesAuthoredRewardName, event.copyReadiness, required);
  /** 还没开放，或玩法还能首次开启：必填语言都要填（和开放、开启时的检查同一个条件）。 */
  /** 放在「状态」字段里的活动状态：认不出的只写「未知」（TX-32、TX-40）。 */
  const lifeStatus = (event: LegacyEvent) => { const life = lifecycleOf(event, requiredLanguages); return life.key === "unknown" ? "未知" : life.label; };
  const allLocalesRequired = (event: LegacyEvent) => {
    const rule = rules?.find((row) => row.eventCode === event.id);
    return event.state === "upcoming" || (rule !== undefined && !rule.enabled && !rule.rulesLocked && rule.supported !== false);
  };
  /** 有玩法规则的非转盘活动：没填奖项名的语言 App 显示规则摘要（规则读不到时按没有处理，照旧按英文、原文回退）。 */
  const rewardFromRule = (event: LegacyEvent) => text(event.kind, "").toLowerCase() !== "wheel"
    && (event.rewardCopyOnly ?? (rules !== null && H4_EVENT_RULE_CODES.has(event.id) && !!rules.find((row) => row.eventCode === event.id))) === true;
  const weighedGaps = (event: LegacyEvent) => {
    if (event.copyReadiness) return { must: missingFor(event), soft: [] };
    const requiresAll = allLocalesRequired(event), fromRule = rewardFromRule(event);
    const gaps = contentGaps(eventContent[event.id])
      .filter(gap => gap.field !== "rewardName" || event.appUsesAuthoredRewardName !== false)
      .map(gap => ({ ...gap, weight: gapWeight(gap, requiresAll, fromRule, requiredLanguages) }));
    return { must: gaps.filter(gap => gap.weight === "must"), soft: [...new Set(gaps.filter(gap => gap.weight === "soft").map(gap => gap.locale))] };
  };

  /** 旧页面一个「上架 / 下架」框里选新状态；这里拆成「开放」「结束」两个入口，提交的状态值和旧框选中的一样。 */
  const openEventStatus = (event: LegacyEvent, value: "ongoing" | "ended") => {
    if (h4Blocked(hiEventScope(event.id))) { toast("原操作结果未知，请先在本页顶部查询原操作。", "warn"); return; }
    const missing = missingFor(event);
    const opening = value === "ongoing";
    const reopened = conflictDraft.reopenedAfterConflict;
    const requestId = ++openingRequest.current;
    let readVersion: number | undefined;
    let shownApproval: boolean | undefined;
    let verified: { reason: string; approvalRequired: boolean } | undefined;
    let showOpening: (approvalRequired: boolean | undefined, rejection?: ConfirmReadConflict, initialError?: string) => void;
    const rereadOpening = (reason: string) => async () => {
      try {
        const approvalRequired = await verifyOpening(reason);
        verified = { reason, approvalRequired };
        showOpening(approvalRequired);
      } catch (cause) {
        if (isHGrowthReadConflict(cause)) throw h4ReadConflict(rereadOpening(""));
        if (isPermissionDenied(cause) || !isPreviewExplicitRejection(cause)) throw cause;
        showOpening(undefined, undefined, displayAdminError(cause));
      }
      return true;
    };
    const openingReadError = (cause: unknown, reason: string) => h4OpeningReadFailure(cause, rereadOpening(reason), "开放前所需数据加载失败");
    const readBeforeOpening = async <T,>(read: () => Promise<T>, reason: string): Promise<T> => {
      try { return await read(); }
      catch (cause) {
        if (isPermissionDenied(cause) || isHGrowthReadConflict(cause) || isPreviewExplicitRejection(cause)) throw cause;
        throw openingReadError(cause, reason);
      }
    };
    const verifyOpening = async (reason: string) => {
      const latest = await readBeforeOpening(async () => {
        const overview = await reload(false);
        if (!overview) throw overviewError.current ?? new Error("既有活动与转盘加载失败");
        return overview;
      }, reason);
      const required = currentLanguages.current;
      readVersion = h4ReadVersion("overview");
      const current = (latest as Model).events?.find(row => row.id === event.id);
      if (!current || current.state !== event.state) throw unavailableOperation(current ? "这个活动" : undefined);
      if (missingFor(current, required, (latest as Model).contentLocales?.event ?? {}).length) {
        throw new Error(formatAdminApiError("EVENT_LOCALIZED_CONTENT_INCOMPLETE", "", "write", current.copyReadiness));
      }
      return readBeforeOpening(() => previewH4EventStatus(event.id, value, event.state, reason), reason);
    };
    const facts = (approvalRequired?: boolean) => <>
      <Facts>
        <Fact k="活动">{eventName(event.id)}</Fact>
        <Fact k="状态"><Change from={lifeStatus(event)} to={opening ? "进行中" : "已结束"} /></Fact>
        {opening && <Fact k="开放后">用户可以在 App 上参加，按活动奖励发放</Fact>}
        {approvalRequired && <ApprovalFact amplify="开放活动" object="活动" />}
      </Facts>
      {opening && missing.length > 0 && <Notice tone="warn" title={`还缺 ${missing.length} 项翻译，补齐后才能开放`}>{missing.map(({ locale, field }, index) => <span key={`${locale}-${field}`} className="rd-keep">{`${LOCALE_NAME[locale]}${FIELD_NAME[field]}${index < missing.length - 1 ? "、" : "。"}`}</span>)}<span className="rd-keep">到卡片底部逐格补。</span></Notice>}
    </>;
    openConfirm({ briefKind: "config",
      action: `活动状态 · ${event.name}`,
      title: opening ? "开放活动" : "结束活动",
      statedBrief: opening
        ? { impact: "开放后不能改回草稿，只能结束。", check: "核对活动和各语言文字都已就绪，理由写清依据。" }
        : { impact: "用户不能再参加；同时停掉这个活动的玩法、取消主推。已有的参与和奖励记录保留，结束后不能再开放。", check: "确认要结束的是这个活动，理由写清依据。" },
      effect: opening ? undefined : <>{effectDirect}<IrreversibleTag /></>,
      detail: <>当前状态 <b>{lifeStatus(event)}</b>。</>,
      content: facts(),
      reason: true,
      // 本地检查会拦下时按钮直接灰着写原因，不再像能提交；拦截条件和 run 里的检查不变。
      getPendingBlockReason: opening && missing.length ? () => "还缺翻译，补齐后才能开放" : undefined,
      okLabel: opening ? "开放活动" : "结束活动",
      confirmTone: opening ? undefined : "danger",
      reasonPlaceholder: opening ? "例如：活动素材已就绪，按排期开放" : "例如：活动到期，按排期结束",
      run: async (reason) => {
        const approvalRequired = opening && (verified?.reason === reason ? verified.approvalRequired : await verifyOpening(reason));
        if (opening && approvalRequired !== shownApproval) {
          verified = { reason, approvalRequired };
          showOpening(approvalRequired);
          return false;
        }
        verified = undefined;
        if (await apply(await updateH4EventStatus(event.id, value, event.state, reason, approvalRequired))) toast(`${event.name} 状态已更新`);
      },
    }, () => readVersion, opening ? async (wrapped) => {
      const dialogs = useUI.getState().dialogs;
      const current = () => requestId === openingRequest.current && dialogs === useUI.getState().dialogs
        && adminId === useAdminAuth.getState().session?.adminId;
      showOpening = (approvalRequired, rejection, initialError) => {
        shownApproval = approvalRequired;
        ctx.openConfirm({ ...wrapped,
          effect: approvalRequired === undefined ? undefined : approvalRequired ? effectApproval("活动") : effectDirect,
          content: approvalRequired ? <>{reopened && <H4StaleNote />}{facts(true)}</> : wrapped.content,
          okLabel: approvalRequired ? "提交审批" : wrapped.okLabel,
          initialRejection: rejection ?? wrapped.initialRejection,
          ...(initialError ? { initialError, getPendingBlockReason: () => initialError } : {}),
        });
      };
      if (missing.length || wrapped.initialRejection) { ctx.openConfirm(wrapped); return; }
      try {
        const approvalRequired = await previewH4EventStatus(event.id, value, event.state, "");
        if (current()) showOpening(approvalRequired);
      } catch (cause) {
        if (!current()) return;
        if (isPermissionDenied(cause)) { announcePermissionDenied(); return; }
        if (isHGrowthReadConflict(cause)) showOpening(undefined, h4ReadConflict(rereadOpening("")));
        else if (isPreviewExplicitRejection(cause)) showOpening(undefined, undefined, displayAdminError(cause));
        else showOpening(undefined, openingReadError(cause, ""));
      }
    } : undefined);
  };

  const openEventFeatured = (event: LegacyEvent) => {
    if (h4Blocked(hiEventScope(event.id))) { toast("原操作结果未知，请先在本页顶部查询原操作。", "warn"); return; }
    const next = conflictDraft.intent === undefined ? !Boolean(event.featured) : conflictDraft.intent === "true";
    if (next === Boolean(event.featured) && !conflictDraft.rejection) { if (conflictDraft.intent !== undefined) setStale(null); toast(conflictDraft.intent !== undefined ? "别人已经改成这个状态，不用再提交" : "没有改动"); return; }
    openConfirm({ rebaseValue: String(next), briefKind: "record",
      action: `${next ? "设为主推" : "取消主推"} · ${event.name}`,
      title: next ? "设为主推" : "取消主推",
      statedBrief: next
        ? { impact: "只改 App 活动页的主推位，不发奖、不改奖励；已经有别的主推活动时会被拒绝，先取消那一个。", check: "核对活动和主推前后，理由写清排期或工单号。" }
        : { impact: "只改 App 活动页的主推位，不发奖、不改奖励。", check: "核对活动和主推前后，理由写清排期或工单号。" },
      effect: effectDirect,
      detail: <>同时只能有一个进行中的主推活动。</>,
      content: <Facts>
        <Fact k="活动">{eventName(event.id)}</Fact>
        <Fact k="主推"><Change from={event.featured ? "是" : "否"} to={next ? "是" : "否"} /></Fact>
      </Facts>,
      reason: true,
      okLabel: next ? "设为主推" : "取消主推",
      getPendingBlockReason: next === Boolean(event.featured) ? () => "没有改动" : undefined,
      reasonPlaceholder: "例如：按运营排期调整首页主推",
      run: async (reason) => {
        if (await apply(await updateH4EventFeatured(event.id, next, Boolean(event.featured), reason))) toast(`${event.name} 主推状态已更新`);
      },
    });
  };

  const openLocalizedContent = (code: string, field: "name" | "description" | "rewardName", locale: LocaleCode, source: string) => {
    if (h4Blocked(hiEventScope(code))) { toast(h4ApprovalLockedReason(hiEventScope(code)) ?? "原操作结果未知，请先在本页顶部查询原操作。", "warn"); return; }
    const required = requiredLanguages;
    const expectedValue = eventContent[code]?.[locale]?.[field];
    const current = text(expectedValue, "");
    const group = (codeOfLanguage: LocaleCode) => ({
      name: text(eventContent[code]?.[codeOfLanguage]?.name, ""),
      description: text(eventContent[code]?.[codeOfLanguage]?.description, ""),
      rewardName: text(eventContent[code]?.[codeOfLanguage]?.rewardName, ""),
    });
    const displayCurrent = blankCopiedContentLanguage(required, locale, group("en"), group(locale))[field];
    const saved = localizedDraft.current;
    const draft = saved?.code === code && saved.field === field && saved.locale === locale ? saved : undefined;
    const event = (model?.events ?? []).find((row) => row.id === code);
    const requiresAll = event ? allLocalesRequired(event) : true;
    const authored = event?.appUsesAuthoredRewardName, appName = event?.appRewardNames?.[locale];
    // 有后端奖励事实时按它说；没有的旧数据照旧按「有没有玩法规则」推。
    const clearable = event?.state === "upcoming" && !required.includes(locale) && !!current.trim();
    const fromRule = !!event && authored === undefined && rewardFromRule(event) && field === "rewardName";
    const hidden = field === "rewardName" && authored === false;
    openActionConfirm({ initialReason: draft?.reason, briefKind: "config",
      action: `编辑 ${locale.toUpperCase()} 内容 · ${source}`,
      title: `编辑${LOCALE_NAME[locale]}${FIELD_NAME[field]}`,
      // 影响按这一格的真实写法（OP-53）：改英文会带上照抄英文的中文、越南语；清空副本会清这种语言照抄英文的整组。
      statedBrief: hidden ? { impact: "只改这页登记的文字，用户看到的不变。", check: "核对语言和拼写，理由写清依据。" }
        : locale === "en" ? { impact: "只改英文这一格；中文、越南语照抄英文的，这一格跟着改。", check: "核对拼写，理由写清依据。" }
        : clearable ? { impact: "只改这一格；选「清空已存副本」时，这种语言照抄英文的名称、说明和奖项名一起清空。", check: "核对语言和拼写，理由写清依据。" }
        : { impact: `只改${LOCALE_NAME[locale]}这一格，其他语言不动。`, check: "核对语言和拼写，理由写清依据。" },
      effect: effectDirect,
      detail: hidden ? <>只在这页登记，不影响开放和开启玩法。</>
        : requiresAll ? required.includes(locale) ? <>{languageNames(required)}的{contentFieldsText(authored)}<span className="rd-keep">填齐，活动才能开放、玩法才能开启。</span></> : <>{LOCALE_NAME[locale]}可以不填，空着时 App 显示英文。</>
        : fromRule ? <>已开放的活动照常进行；这一格空着时 App 显示玩法规则摘要。</>
        : <>已开放的活动：这一格空着时 App {locale === "en" ? "显示原文" : "先用英文，再用原文"}，不自动翻译。</>,
      facts: <Facts><Fact k="活动">{eventName(code)}</Fact><Fact k="原文">{source || "—"}</Fact>
        {hidden && <Fact k="App 上">不显示这一格{appName !== undefined ? <>，奖励一行显示「{appName || "—"}」</> : null}</Fact>}
        {fromRule && <><Fact k="App 上">{LOCALE_NAME[locale]}填了就显示，空着显示规则摘要</Fact><Fact k="发奖">按玩法规则，奖项名里写的数额不影响发多少</Fact></>}</Facts>,
      reasonPlaceholder: "例如：补齐上线前的翻译",
      edit: { kind: "text", current, displayCurrent, initialValue: draft?.value, emptyOption: clearable ? "清空已存副本" : undefined },
      run: async (reason, value) => {
        if (value === undefined) return;
        const required = await getRequiredContentLanguages();
        setRequiredLanguages(required);
        if (!value.trim() && (!clearable || required.includes(locale))) return;
        localizedDraft.current = { code, field, locale, value, reason };
        let result: Awaited<ReturnType<typeof updateH4LocalizedContent>>;
        try { result = await updateH4LocalizedContent(code, field, locale, value, expectedValue, reason); }
        catch (cause) {
          if (isHGrowthReadConflict(cause)) localizedDraft.current = null;
          throw cause;
        }
        localizedDraft.current = null;
        if (await apply(result)) {
          setContentRefresh(current => current + 1);
          toast(`${source} ${locale.toUpperCase()} 文案已保存`);
        }
      },
    });
  };

  const runEventDelete = async (eventId: string, expectedVersion: string, reason: string) => {
    if (!ctx.can("growth_h4_write")) throw new Error("你没有删除活动的权限。");
    try {
      if (await apply(await deleteH4QuestEvent(eventId, expectedVersion, reason))) toast("活动已删除，历史参与、奖励与操作记录保留");
    } finally { pendingDeleteChanged(value => value + 1); }
  };
  const openEventDelete = (event: LegacyEvent) => {
    if (!canModuleWrite || loading || error || !isDeletableQuestEvent(event) && !conflictDraft.rejection) return;
    openActionConfirm({ briefKind: "record",
      action: `删除活动 · ${event.name}`,
      title: "删除既有活动",
      statedBrief: { impact: "活动从活动中心消失，这个活动的玩法一起停掉；已有的参与、奖励和操作记录保留。", check: "确认是草稿或已结束的活动，理由写清依据。" },
      effect: <>{effectDirect}<IrreversibleTag /></>,
      detail: <>删除后活动从活动中心消失，已有的参与、奖励和操作记录仍保留。只能删除草稿或已结束的活动。</>,
      facts: <Facts><Fact k="活动">{eventName(event.id)}</Fact><Fact k="状态">{lifeStatus(event)}</Fact></Facts>,
      confirmLabel: "删除活动",
      blockedReason: isDeletableQuestEvent(event) ? undefined : "只能删除草稿或已结束的活动",
      confirmTone: "danger",
      reasonPlaceholder: "例如：草稿建错了，按工单删除",
      run: reason => runEventDelete(event.id, event.deleteVersion!, reason),
    });
  };

  const openCreateEvent = async (restored?: RejectedH4Draft, beforeOpen?: () => boolean) => {
    const request = ++createRequest.current;
    const dialogs = useUI.getState().dialogs;
    setLoadingCreateCandidates(true);
    const builtIds = new Set((model?.events ?? []).map((event) => event.id));
    const createCandidates = await fetchH4EventCreateCandidates().catch(() => null);
    if (request !== createRequest.current) return;
    setLoadingCreateCandidates(false);
    if (dialogs !== useUI.getState().dialogs || adminId !== useAdminAuth.getState().session?.adminId) return;
    if (beforeOpen && !beforeOpen()) return;
    const usedCodes = [...H4_EVENT_RULE_CODES].filter((code) => createCandidates ? createCandidates.some((row) => row.id === code && row.occupied) : builtIds.has(code));
    const freeCodes = [...H4_EVENT_RULE_CODES].filter((code) => !usedCodes.includes(code));
    openActionConfirm({ briefKind: "config",
      action: "新建活动",
      title: "新建既有活动",
      statedBrief: { impact: "建成预告，不对用户开放。", check: "核对编号、玩法和奖励，理由写清依据。" },
      effect: <StatusTag tone="neutral" filled>建成预告，不开放</StatusTag>,
      detail: <>只能新建内置活动，每个编号只能用一次，删除过的活动用过的也不能再用。</>,
      reasonPlaceholder: "例如：按运营排期登记新活动",
      confirmLabel: "新建活动",
      businessForm: {
        kind: "multi-field",
        fields: [
          { key: "id", label: "活动编号", current: "", inputKind: "select", mustChoose: true, options: [...freeCodes, ...usedCodes], disabledOptions: usedCodes,
            optionLabels: Object.fromEntries(usedCodes.map((code) => [code, `${code}（已用过）`])), required: true,
            help: freeCodes.length === 0 ? "内置编号都用过了，不能再新建" : !createCandidates ? "没读到已删活动的编号，选到会被拒" : usedCodes.length > 0 ? `置灰的 ${usedCodes.length} 个已用过，删除的活动也算` : undefined,
            explain: "只能用这几个内置编号，建好后不能改。" },
          { key: "name", label: "活动名", current: "", placeholder: "如 夏日狂欢", required: true, help: "后台看的名字，App 上不显示",
            explain: <><span className="rd-keep">App 上的活动名建好后到卡片底部</span><span className="rd-keep">「App 上的文字」按语言填，</span><span className="rd-keep">开放前要填齐英文和运营区域语言。</span></> },
          { key: "kind", label: "玩法", current: "discount", inputKind: "select", options: KIND_OPTIONS, optionLabels: Object.fromEntries(KIND_OPTIONS.map((kind) => [kind, KIND_LABEL(kind)])) },
          { key: "reward", label: "奖励", current: "", placeholder: "如 100 UVT", required: false, explain: "没有玩法规则的活动只认正数的 UVT 或 USDT。" },
          { key: "condition", label: "活动说明", current: "", placeholder: "如 邀请好友注册，双方都有奖励", required: false, wide: true, help: "写给用户看的话，不填代码",
            explain: "存成说明的原文：用户的语言和英文都没填说明时，App 显示这段。建好后到卡片底部「App 上的文字」填各语言。" },
          { key: "__more", label: "其余设置", current: "hide", inputKind: "select", options: ["hide", "show"], optionLabels: { hide: "收起，没填的用默认值", show: "展开逐项填写" }, required: false, wide: true, explain: "只控制状态、目标值、地区、App 跳转、时间、主推、统计效果这几项显示不显示，这一项本身不提交。已填的值收起后照样提交；没填的按默认值：预告、目标值 1、不限地区、不跳转、不设时间、不主推、不统计。" },
          { key: "state", label: "状态", current: "upcoming", inputKind: "select", options: ["upcoming"], optionLabels: { upcoming: "预告" }, explain: "新建活动一律建成预告。建好后到「App 上的文字」补齐中文、越南语和英文文案，再按现有流程开启；需要审批时提交 A2。", visibleWhen: { key: "__more", equals: "show" } },
          { key: "targetValue", label: "目标值", current: "", placeholder: "留空按 1", inputKind: "number", min: 1, max: 1_000_000_000, step: 1, required: false, visibleWhen: { key: "__more", equals: "show" } },
          { key: "geo", label: "地区", current: "", placeholder: "如 VN / GLOBAL", required: false, visibleWhen: { key: "__more", equals: "show" } },
          { key: "href", label: "App 跳转", current: "", placeholder: "如 /pages/store/store", required: false, help: "只能填 /pages/ 开头的页面", visibleWhen: { key: "__more", equals: "show" } },
          { key: "trackable", label: "统计效果", current: "false", inputKind: "select", options: ["false", "true"], optionLabels: { false: "不统计", true: "统计参与、达标、领取" }, visibleWhen: { key: "__more", equals: "show" } },
          { key: "startsAt", label: "开始时间（UTC）", current: "", inputKind: "datetime-local", required: false, visibleWhen: { key: "__more", equals: "show" } },
          { key: "endsAt", label: "结束时间（UTC）", current: "", inputKind: "datetime-local", required: false, help: "要晚于开始时间", visibleWhen: { key: "__more", equals: "show" } },
          { key: "featured", label: "设为主推", current: "false", inputKind: "select", options: ["false", "true"], optionLabels: { false: "否", true: "是" }, explain: "这一项照原样提交，但建成后一律不主推；开放以后再在卡片上设主推。", visibleWhen: { key: "__more", equals: "show" } },
        ],
      },
      run: async (reason, _v, bv) => {
        if (!bv) return;
        const payload = {
          id: String(bv.id || "").trim(),
          name: String(bv.name || "").trim(),
          kind: bv.kind || "discount",
          state: "upcoming",
          reward: String(bv.reward || "").trim(),
          condition: String(bv.condition || "").trim(),
          targetValue: bv.targetValue?.trim() ? Number(bv.targetValue) : 1,
          geo: String(bv.geo || "").trim(),
          href: String(bv.href || "").trim(),
          startsAt: String(bv.startsAt || "").trim() || null,
          endsAt: String(bv.endsAt || "").trim() || null,
          featured: bv.featured === "true",
          trackable: bv.trackable === "true",
        };
        if (!payload.id || !payload.name) return;
        if (await apply(await createH4QuestEvent(payload, reason))) toast(`活动「${payload.name}」已新建`);
      },
    }, undefined, restored);
  };

  // ===== 转盘 =====
  const tierFacts = (tier: WheelTier, extra?: ReactNode) => <Facts>
    <Fact k="奖项">{text(tier.tier)}</Fact>
    <Fact k="奖品">{legacyName(tier.reward).text}{legacyName(tier.reward).legacy && <LegacyNameTag where="奖项名称" />}</Fact>
    <Fact k="概率">{percentText(tier.prob)}%（这里不改概率）</Fact>
    {extra}
  </Facts>;

  const wheelEffect = (approval: boolean | undefined, object: string) =>
    approval === undefined ? undefined : approval ? effectApproval(object) : effectDirect;

  const openCreateWheelTier = () => {
    if (wheelCommandBlocks("h4_wheel_tier_create")) return;
    const amplifies = (kind: string, probability: number) => kind === "uvt" || (["usdt", "coupon"].includes(kind)
      && Math.floor(probability * 10000 + 0.5) > 0);
    // 和 run 里同一个判断：走审批时标签、审批行和按钮一起变；UVT 以外概率没填好时还说不准，不写。
    const draftApproval = (draft?: BusinessFormValue) => {
      const probability = Number(draft?.probabilityPct);
      if (!draft || draft.rewardKind !== "uvt" && (!draft.probabilityPct?.trim() || !Number.isFinite(probability) || probability < 0 || probability > 100)) return;
      return amplifies(draft.rewardKind, probability);
    };
    openActionConfirm({ briefKind: "config",
      action: "新建转盘奖项",
      title: "新建转盘奖项",
      statedBrief: { impact: "这一档进奖池，按概率参与抽奖。", check: "核对奖型、发真钱和每日库存。" },
      effect: draft => wheelEffect(draftApproval(draft), "奖池"),
      detail: <>概率 0–100，所有奖项合计要等于 100%；发真钱的奖项在覆盖率低于红线时存不了。</>,
      facts: (_value, draft) => draftApproval(draft) ? <Facts><ApprovalFact amplify="新建" object="奖池" /></Facts> : null,
      confirmLabelForValue: (_value, draft) => draftApproval(draft) ? "提交审批" : "确认提交",
      coverageLead: "这一档会让转盘多发奖",
      reasonPlaceholder: "例如：按活动方案新增一档奖品",
      getPendingReason: () => pendingHIRewardCommand(HI_WHEEL_SCOPE)?.payload.input.reason,
      getPendingBusinessValue: () => h4PendingFor(HI_WHEEL_SCOPE)?.form,
      businessForm: {
        kind: "multi-field",
        feedback: (value) => wheelRewardNameFeedback(value, "奖品名称"),
        // 只在这一档真走审批（会多发奖）时提示；0% 的 USDT、代金券直写，还没填到能判断时都不提示（OP-55）。
        amplifies: draft => !!draftApproval(draft),
        fields: [
          { key: "tierName", label: "奖项编号", current: "", placeholder: "如 uvt-100", required: true, help: "不能和已有奖项重复" },
          { key: "rewardName", label: "奖品名称", current: "", placeholder: "100 UVT", required: true, help: APP_VISIBLE_TEXT_HINT, explain: "抽中时 App 显示这串文字，不影响发放。" },
          { key: "rewardKind", label: "奖励类型", current: "uvt", inputKind: "select", options: ["uvt", "usdt", "coupon"], optionLabels: { uvt: "UVT", usdt: "USDT", coupon: "代金券" } },
          { key: "realOutflow", label: "是否发真钱", current: "0", inputKind: "select", options: ["0", "1"], optionLabels: { "0": "否", "1": "是" },
            warning: (value) => (value.rewardKind === "usdt") !== (value.realOutflow === "1") ? "USDT 奖项要选「是」，UVT 和代金券要选「否」，否则保存会被拒绝" : undefined },
          { key: "rewardAmount", label: "每次发放数量", current: "", placeholder: "如 100", inputKind: "number", min: 0.000001, max: 1000000, step: 0.000001, required: true, help: "代金券每次发 1 张，填任意正数" },
          { key: "probabilityPct", label: "中奖概率（%）", current: "", placeholder: "0–100", inputKind: "number", min: 0, max: 100, step: 0.0001, required: true, help: "加上原有各档不能超过 100%；保存前要合计正好 100% 才能抽" },
          { key: "dailyStock", label: "每日库存", current: "", placeholder: "0 为不限", inputKind: "number", min: 0, max: 1000000, step: 1, required: true, help: "这一档每天最多发出几次，0 为不限" },
          { key: "voucherId", label: "代金券编号", current: "", placeholder: "如 WHEEL-50", required: false, visibleWhen: { key: "rewardKind", equals: "coupon" } },
        ],
      },
      run: async (reason, _v, bv) => {
        if (!bv) return;
        const probabilityPct = h4ProposalDecimal(bv.probabilityPct, "中奖概率（%）");
        const rewardAmount = h4ProposalDecimal(bv.rewardAmount, "实际发放数量");
        const dailyStock = Number(h4ProposalDecimal(bv.dailyStock, "每日总数量（0 为不限）"));
        if (Number(probabilityPct) < 0 || Number(probabilityPct) > 100) throw new Error("中奖概率须在 0–100% 之间");
        if (Number(rewardAmount) <= 0) throw new Error("实际发放数量须大于 0");
        if (!Number.isInteger(dailyStock) || dailyStock < 0 || dailyStock > 1000000) throw new Error("每日总数量须为 0–1000000 的整数（0 为不限）");
        const payload = {
          tierName: String(bv.tierName || "").trim(),
          rewardName: String(bv.rewardName || "").trim(),
          probabilityPct,
          realOutflow: bv.realOutflow === "1" ? 1 : 0,
          rewardKind: bv.rewardKind || "uvt",
          rewardAmount,
          voucherId: String(bv.voucherId || "").trim() || null,
          dailyStock,
        };
        if (!payload.tierName || !payload.rewardName) return;
        const expectedSignature = text(model?.wheelSignature, "__EMPTY__");
        if (amplifies(payload.rewardKind, Number(payload.probabilityPct))) {
          await proposeH4(HI_WHEEL_SCOPE, "h4_wheel_tier_create", { ...payload, expectedSignature },
            JSON.stringify(model?.wheelTiers ?? []), JSON.stringify(payload), reason, bv);
          return;
        }
        if (await apply(await createH4WheelTier(payload, expectedSignature, reason))) toast(`奖项「${payload.tierName}」已新建`);
      },
    });
  };

  const creatableGuardTypes = WHEEL_GUARD_TYPES.filter(key =>
    !model?.wheelGuards?.some(guard => guard.key === key) && !h4ApprovalLockedReason(wheelGuardScope(key)),
  );
  const openCreateWheelGuard = (options: string[], initialKey?: typeof WHEEL_GUARD_TYPES[number]) => {
    // 后端 createWheelGuard：预算必须大于 0，新建预算护栏一律要批准，选了类型就能说；开关选「开」要批准、选「关」立即生效。
    const approval = (draft: BusinessFormValue) => draft.guardKey === "budget" ? true
      : draft.guardKey === "kill" && draft.killValue ? h4WheelGuardAmplifies("kill", draft.killValue) : undefined;
    // 开关还没选开或关：两条路都写出来，和调预算框的「调低立即生效 / 调高要批准」同一写法。
    const killEither = <><StatusTag tone="progress" filled>关立即生效</StatusTag><StatusTag tone="neutral" explain="选「开」要另一位超级管理员（需有审批批准权限）批准，批准前转盘不变；选「关」确认后立即生效。">开要批准</StatusTag></>;
    openActionConfirm({ briefKind: "config",
      action: "新建转盘安全限制",
      title: "新建转盘护栏",
      statedBrief: { impact: "建好后转盘按它拦真钱奖：开关关着或当天超预算，改发 UVT 安慰奖。", check: "核对护栏类型和值：预算填 USDT 金额，开关选开或关。" },
      effect: draft => draft.guardKey === "kill" && !draft.killValue ? killEither : wheelEffect(approval(draft), "转盘"),
      detail: <>每种护栏只能建一条。</>,
      facts: (_value, draft) => draft && approval(draft) ? <Facts><ApprovalFact amplify="新建" object="转盘" /></Facts> : null,
      confirmLabelForValue: (_value, draft) => draft && approval(draft) ? "提交审批" : "确认提交",
      reasonPlaceholder: "例如：上线前补齐转盘护栏",
      businessForm: {
        kind: "multi-field",
        // 后端只认带整数部分、最多两位小数的预算（如 200、0.01）：「.01」「0.010」在点确认前挡下（OP-15、OP-16）。
        feedback: (value) => {
          const budget = value.guardKey === "budget" ? (value.budgetValue ?? "").trim() : "";
          const invalid = budget !== "" && !/^\d+(?:\.\d{1,2})?$/.test(budget);
          return { invalid, field: "budgetValue", message: invalid ? "每日预算要写整数部分，最多两位小数，例如 200 或 0.01" : "" };
        },
        fields: [
          { key: "guardKey", label: "护栏类型", current: initialKey ?? "", inputKind: "select", mustChoose: !initialKey, options, optionLabels: GUARD_NAME, required: true, help: "每种只能有一条；各奖档每日库存由奖项自己的库存决定，不在这里建" },
          { key: "guardLabel", label: "名称", current: "", placeholder: "如 奖池预算", required: true },
          // 值按护栏类型分开填：预算是数字，开关只能选开或关（后端对认不出的开关文字直接拒绝：WHEEL_KILL_VALUE_INVALID）。
          { key: "budgetValue", label: "每日预算", current: "", placeholder: "如 200", inputKind: "number", min: 0.01, max: 1_000_000_000, step: 0.01, required: true, help: "大于 0，最多两位小数，单位 USDT", visibleWhen: { key: "guardKey", equals: "budget" } },
          { key: "killValue", label: "真钱奖发放", current: "", inputKind: "select", mustChoose: true, options: ["开", "关"], required: true, visibleWhen: { key: "guardKey", equals: "kill" } },
          { key: "note", label: "备注", current: "", placeholder: "如 单日真钱奖上限", required: false },
        ],
      },
      run: async (reason, _v, bv) => {
        if (!bv) return;
        const payload = {
          guardKey: String(bv.guardKey || "").trim(),
          guardLabel: String(bv.guardLabel || "").trim(),
          guardValue: String((bv.guardKey === "budget" ? bv.budgetValue : bv.guardKey === "kill" ? bv.killValue : "") || "").trim(),
          note: String(bv.note || "").trim(),
        };
        if (!payload.guardKey || !payload.guardLabel) return;
        const locked = h4ApprovalLockedReason(wheelGuardScope(payload.guardKey));
        if (locked) throw new Error(locked);
        if (!options.includes(payload.guardKey)) throw unavailableOperation(GUARD_NAME[payload.guardKey]);
        if (await apply(await createH4WheelGuard(payload, reason))) toast(`安全限制「${payload.guardLabel}」已新建`);
      },
    });
  };

  const openWheelBudget = (guard: { key: string; label: string; value: string }) => {
    if (h4Blocked(`H/h4_wheel_guard/${guard.key}`)) { toast("原操作结果未知，请先在本页顶部查询原操作。", "warn"); return; }
    const current = text(guard.value);
    const raises = (value?: string) => value !== undefined && h4WheelGuardAmplifies("budget", value, current);
    openActionConfirm({ briefKind: "config",
      action: `转盘安全限制 · 每日实际奖励预算（美元）`,
      title: "调整每日真钱奖预算",
      statedBrief: { impact: "保存后按新预算拦当天的真钱奖。", check: "核对新预算的金额和单位。" },
      // 还没填新值时两条路都写；填了只写这次真走的那一条，审批行也只在调高时出现（VS-103、VS-106，BUG-682 第 2 条）。
      effect: (_form: BusinessFormValue, edited?: string) => edited === undefined ? effectByDirection() : raises(edited) ? effectApproval("预算") : effectDirect,
      detail: <>当前值 <b>{current}</b>。如果别人刚改过，需要刷新后再改。</>,
      facts: (value?: string) => <>
        <Facts><Fact k="现在">{amountText(budgetNumber(current))} USDT / 天</Fact><Fact k="超过后">当天再抽中真钱奖改发 UVT 安慰奖，安慰奖发完则抽不了</Fact>{raises(value) && <ApprovalFact amplify="调高预算" object="预算" />}</Facts>
      </>,
      coverageLead: "调高预算会让转盘每天多发真钱",
      reasonPlaceholder: "例如：活动期放宽每日真钱奖预算",
      confirmLabelForValue: value => value !== undefined && h4WheelGuardAmplifies("budget", value, current) ? "提交审批" : "确认提交",
      edit: { kind: "number", current: budgetNumber(current), amplifiesWhen: "increase", disallowCurrent: true, min: 0.01, max: 1_000_000_000, step: 0.01, hint: "大于 0，最多两位小数，单位 USDT",
        direction: value => raises(value) ? <StatusTag tone="warn" icon={LockOpen}>放宽</StatusTag> : <StatusTag tone="neutral" icon={Lock}>收紧</StatusTag>,
        preview: value => `改成 ${amountText(value)} USDT：每天的真钱奖最多发到这个数。` },
      run: async (reason, value) => {
        if (!value) return;
        if (await apply(await updateH4WheelGuard(guard.key, value, current, reason))) toast("转盘安全限制「每日实际奖励预算（美元）」已更新");
      },
    });
  };

  const openWheelKill = (guard: { key: string; label: string; value: string }) => {
    if (h4Blocked(`H/h4_wheel_guard/${guard.key}`)) { toast("原操作结果未知，请先在本页顶部查询原操作。", "warn"); return; }
    const current = text(guard.value);
    const on = killOn(current);
    const next = conflictDraft.intent ?? (on ? "关" : "开");
    if (killOn(next) === on && !conflictDraft.rejection) { if (conflictDraft.intent !== undefined) setStale(null); toast(conflictDraft.intent !== undefined ? "别人已经改成这个状态，不用再提交" : "没有改动"); return; }
    const closing = next === "关", approval = !on && !closing;
    openActionConfirm({ rebaseValue: next, blockedReason: killOn(next) === on ? "没有改动" : undefined, briefKind: "config",
      action: `转盘安全限制 · 实际奖品发放开关`,
      title: closing ? "关闭真钱奖发放" : "开启真钱奖发放",
      statedBrief: closing
        ? { impact: "马上停发真钱奖：抽中 USDT 的改拿 UVT 安慰奖，已发的不变。", check: "确认要停发真钱奖，理由写清触发原因。" }
        : { impact: "批准后按预算和覆盖率发真钱奖；批准前抽中的仍拿 UVT 安慰奖。", check: "核对覆盖率和今天的预算，理由写清依据。" },
      effect: approval ? effectApproval("开关") : effectDirect,
      detail: <>当前值 <b>{on ? "开" : "关"}</b>。如果别人刚改过，需要刷新后再改。</>,
      facts: <>
        <Facts>
          <Fact k="真钱奖发放"><Change from={on ? "开" : "关"} to={next} /></Fact>
          {approval && <ApprovalFact amplify="开启真钱奖" object="开关" />}
        </Facts>
      </>,
      confirmLabel: closing ? "关闭真钱奖" : "提交审批",
      confirmTone: closing ? "danger" : undefined,
      reasonPlaceholder: closing ? "例如：覆盖率告警，先停发真钱奖" : "例如：覆盖率恢复，重新开启真钱奖",
      run: async (reason) => {
        if (await apply(await updateH4WheelGuard(guard.key, next, current, reason))) toast("转盘安全限制「实际奖品发放开关」已更新");
      },
    });
  };

  const openWheelProbabilities = () => {
    if (wheelCommandBlocks("h4_wheel_probabilities_update")) return;
    const tiers = model?.wheelTiers ?? [];
    const fixed = tiers.filter(wheelPointsTier);
    const probabilityText = (tier: Record<string, unknown>, values: Record<string, string>) =>
      wheelPointsTier(tier) ? String(numericValue(tier.prob)) : values[text(tier.tier)] ?? "";
    const currentProbabilities = Object.fromEntries(tiers.filter((tier) => !wheelPointsTier(tier)).map((tier) => [text(tier.tier), String(numericValue(tier.prob))]));
    const initial = pendingHIRewardCommand(HI_WHEEL_SCOPE)?.form ?? { ...currentProbabilities, ...conflictDraft.business };
    const store = formStore(initial);
    const amplifies = (probability: (tier: WheelTier) => number) => tiers.some(tier => ["nex", "uvt", "usdt", "coupon"].includes(text(tier.kind).toLowerCase())
      && probability(tier) > numericValue(tier.prob));
    openActionConfirm({ briefKind: "config",
      action: "调整转盘奖项概率",
      title: "调整转盘概率",
      statedBrief: { impact: "保存后按新概率抽，已抽的不变。", check: "核对各档概率合计正好 100%。" },
      effect: draft => wheelEffect(amplifies(tier => Number(probabilityText(tier, draft))), "奖池"),
      confirmLabelForValue: (_value, draft) => draft && amplifies(tier => Number(probabilityText(tier, draft))) ? "提交审批" : "确认提交",
      detail: <>一次设置所有奖项，加起来要等于 100%。调高发钱奖项的概率时，覆盖率低于红线无法保存。</>,
      // 走审批时常显谁批、批准前奖池不变（和标签、按钮、run 同一个放大判断）。
      facts: (_value, draft) => <><ProbabilityCompare tiers={tiers} store={store} valueOf={probabilityText} />{draft && amplifies(tier => Number(probabilityText(tier, draft))) && <Facts><ApprovalFact amplify="这次修改" object="奖池" /></Facts>}</>,
      coverageLead: "调高中奖概率会让转盘多发奖",
      reasonPlaceholder: "例如：按活动方案调整各档概率",
      getPendingReason: () => pendingHIRewardCommand(HI_WHEEL_SCOPE)?.payload.input.reason,
      getPendingBusinessValue: () => h4PendingFor(HI_WHEEL_SCOPE)?.form,
      businessForm: {
        kind: "multi-field",
        onFieldChange: (_key, next) => { store.set(next); return next; },
        feedback: (values) => {
          // 有一档空着时只由必填在那一档下报，不算合计、不报格式（OP-15、OP-17、DT-12）；填齐后照旧校验。
          if (tiers.some((tier) => !probabilityText(tier, values).trim())) return { message: "", invalid: false };
          const decimal = tiers.every((tier) => /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(probabilityText(tier, values).trim()));
          const total = tiers.reduce((sum, tier) => sum + Math.round(Number(probabilityText(tier, values)) * 10000), 0) / 10000;
          const invalid = !decimal || total !== 100;
          // 合计已经写在上面的对比里，对了不再重复；不对时只在这里说一次（VS-105、DT-12，BUG-682 第 9 条）。
          return { message: !decimal ? "概率请填写普通十进制数字，不支持科学计数法。" : invalid ? "各档概率加起来要正好 100%。" : "", invalid };
        },
        hint: fixed.length ? `历史积分档只读：${fixed.map((tier) => `${text(tier.tier)} ${numericValue(tier.prob)}%`).join("、")}。` : undefined,
        requireAnyChange: true,
        // 只在调高方向提示多发奖（OP-55），和编辑奖项一样。
        amplifies: draft => amplifies(tier => Number(probabilityText(tier, draft))),
        fields: tiers.filter((tier) => !wheelPointsTier(tier)).map((tier) => ({
          key: text(tier.tier),
          label: `${text(tier.tier)} · ${legacyName(tier.reward).text}`,
          current: String(numericValue(tier.prob)),
          inputKind: "number" as const,
          min: 0,
          max: 100,
          step: 0.0001,
          required: true,
          showDiff: true,
        })),
      },
      run: async (reason, _value, businessValue) => {
        if (!businessValue) return;
        const decimalProbabilities = Object.fromEntries(tiers.map((tier) => [
          text(tier.tier),
          h4ProposalDecimal(probabilityText(tier, businessValue), `${text(tier.tier)} 的中奖概率（%）`),
        ]));
        const probabilities = Object.fromEntries(Object.entries(decimalProbabilities).map(([tier, value]) => [tier, Number(value)]));
        const total = Object.values(probabilities).reduce((sum, value) => sum + value, 0);
        if (Math.round(total * 10000) !== 1000000) {
          throw new Error("所有奖项的概率加起来要等于 100%");
        }
        if (amplifies(tier => probabilities[text(tier.tier)])) {
          await proposeH4(HI_WHEEL_SCOPE, "h4_wheel_probabilities_update", {
            probabilities: decimalProbabilities,
            expectedSignature: text(model?.wheelSignature, "__EMPTY__"),
          }, JSON.stringify(tiers), JSON.stringify(probabilities), reason, businessValue);
          return;
        }
        if (await apply(await updateH4WheelProbabilities(
          probabilities,
          text(model?.wheelSignature, "__EMPTY__"),
          reason,
        ))) toast("转盘概率已更新");
      },
    });
  };

  const openEditWheelTier = (tier: WheelTier) => {
    const tierName = text(tier.tier);
    if (wheelCommandBlocks("h4_wheel_tier_update", tierName)) return;
    const amplifies = (rewardKind: string, rewardAmount: number, dailyStock: number) => {
      if (!["uvt", "usdt", "coupon"].includes(rewardKind)) return false;
      const sameKind = rewardKind.toLowerCase() === text(tier.kind).toLowerCase();
      const previousStock = numericValue(tier.dailyStock);
      const increasesAmount = rewardAmount > (sameKind ? numericValue(tier.amount) : 0);
      const increasesStock = previousStock > 0 && (dailyStock === 0 || dailyStock > previousStock);
      const reducesUvtStock = sameKind && rewardKind === "uvt" && dailyStock > 0
        && (previousStock === 0 || dailyStock < previousStock);
      return increasesAmount || increasesStock || (reducesUvtStock
        && increasesUvtFallback(model?.wheelTiers ?? [], tier, numericValue(tier.prob) > 0));
    };
    const draftAmplifies = (draft?: BusinessFormValue) => !!draft?.rewardAmount?.trim() && !!draft.dailyStock?.trim()
      && amplifies(draft.rewardKind, Number(draft.rewardAmount), Number(draft.dailyStock));
    openActionConfirm({ briefKind: "config",
      action: `编辑转盘奖项 · ${tierName}`,
      title: "编辑转盘奖项",
      statedBrief: { impact: "生效后下一次抽奖就按新内容发，已经抽中的不变。", check: "核对奖型、发真钱、每次数量和每日库存。" },
      // 哪些方向要批准按后端 updateWheelTier 分流写全，含反直觉的一条：收紧 UVT 库存，用完后改发的安慰奖可能更大。
      effect: draft => wheelEffect(draftAmplifies(draft), "奖池"),
      confirmLabelForValue: (_value, draft) => draftAmplifies(draft) ? "提交审批" : "确认提交",
      detail: <>编辑奖项名称、奖励类型、是否发真钱。概率请在「改奖池 / 概率」里统一调，保证加起来是 100%。</>,
      facts: (_value, draft) => tierFacts(tier, draftAmplifies(draft) ? <ApprovalFact amplify="这次修改" object="奖池" /> : null),
      coverageLead: "这一档会让转盘多发奖",
      reasonPlaceholder: "例如：按活动方案调整这一档奖品",
      getPendingReason: () => pendingHIRewardCommand(HI_WHEEL_SCOPE)?.payload.input.reason,
      getPendingBusinessValue: () => h4PendingFor(HI_WHEEL_SCOPE)?.form,
      businessForm: {
        kind: "multi-field",
        requireAnyChange: true,
        amplifies: draftAmplifies,
        feedback: (value) => wheelRewardNameFeedback(value, "奖项名称"),
        fields: [
          { key: "rewardName", label: "奖项名称", current: text(tier.reward), inputKind: "text", required: true, showDiff: true, help: APP_VISIBLE_TEXT_HINT },
          // 451dd37e normalizes the App projection only; retain the admin's stored kind.
          { key: "rewardKind", label: "奖励类型", current: text(tier.kind, "uvt"), inputKind: "select", options: ["uvt", "usdt", "coupon"], optionLabels: { uvt: "UVT", usdt: "USDT", coupon: "代金券" }, required: true, showDiff: true },
          { key: "realOutflow", label: "是否发真钱", current: boolValue(tier.real) ? "1" : "0", inputKind: "select", options: ["0", "1"], optionLabels: { "0": "否", "1": "是" }, required: true, showDiff: true,
            warning: (value) => (value.rewardKind === "usdt") !== (value.realOutflow === "1") ? "USDT 奖项要选「是」，UVT 和代金券要选「否」，否则保存会被拒绝" : undefined },
          { key: "rewardAmount", label: "每次发放数量", current: String(numericValue(tier.amount)), inputKind: "number", min: 0.000001, max: 1000000, step: 0.000001, required: true, showDiff: true },
          { key: "voucherId", label: "代金券 ID", current: text(tier.voucherId, ""), inputKind: "text", required: true, visibleWhen: { key: "rewardKind", equals: "coupon" }, showDiff: true },
          { key: "dailyStock", label: "每日库存（0 = 不限）", current: String(numericValue(tier.dailyStock)), inputKind: "number", min: 0, max: 1000000, step: 1, required: true, showDiff: true },
        ],
      },
      run: async (reason, _value, bv) => {
        if (!bv) return;
        const rewardAmount = h4ProposalDecimal(bv.rewardAmount, "每次发放数量");
        const dailyStock = Number(h4ProposalDecimal(bv.dailyStock, "每日库存（0 为不限）"));
        if (!Number.isInteger(dailyStock) || dailyStock < 0 || dailyStock > 1000000) throw new Error("每日库存须为 0–1000000 的整数（0 为不限）");
        const payload = {
          tierName,
          rewardName: String(bv.rewardName || "").trim(),
          probabilityPct: numericValue(tier.prob),
          realOutflow: bv.realOutflow === "1" ? 1 : 0,
          rewardKind: bv.rewardKind || "uvt",
          rewardAmount,
          voucherId: bv.rewardKind === "coupon" ? String(bv.voucherId || "").trim() || null : null,
          dailyStock,
        };
        const expectedSignature = text(model?.wheelSignature, "__EMPTY__");
        if (amplifies(payload.rewardKind, Number(payload.rewardAmount), payload.dailyStock)) {
          await proposeH4(HI_WHEEL_SCOPE, "h4_wheel_tier_update", { ...payload,
            probabilityPct: String(numericValue(tier.prob)), expectedSignature },
            JSON.stringify(tier), JSON.stringify(payload), reason, bv);
          return;
        }
        if (await apply(await updateH4WheelTier(tierName, payload, expectedSignature, reason))) toast(`奖项「${tierName}」已更新`);
      },
    });
  };

  const openDeleteWheelTier = (tier: WheelTier) => {
    const tierName = text(tier.tier);
    if (wheelCommandBlocks("h4_wheel_tier_delete", tierName)) return;
    const probability = numericValue(tier.prob);
    // 只决定显示：和提交时同一判断，删了让 UVT 安慰奖变多才走审批，其余立即删除。
    const needsApproval = probability === 0 && !boolValue(tier.real) && text(tier.kind).toLowerCase() === "uvt"
      && increasesUvtFallback(model?.wheelTiers ?? [], tier, false);
    openActionConfirm({ briefKind: "record",
      action: `删除转盘奖项 · ${tierName}`,
      title: "删除转盘奖项",
      statedBrief: { impact: "这一档从奖池和奖项列表里移除，已抽中的记录不变。", check: "确认这一档概率已是 0%，理由写清依据。" },
      effect: <>{needsApproval ? effectApproval("奖池") : effectDirect}<IrreversibleTag /></>,
      detail: probability === 0
        ? <>删除后至少还要保留 2 个奖项。</>
        : <>请先在「改奖池 / 概率」把这个奖项的概率调成 0%，再删除。</>,
      facts: tierFacts(tier, needsApproval ? <ApprovalFact amplify="这次删除会让 UVT 安慰奖变多，" object="奖池" /> : null),
      confirmLabel: needsApproval ? "提交审批" : "删除奖项",
      confirmTone: "danger",
      reasonPlaceholder: "例如：这一档已下线，按工单删除",
      getPendingReason: () => pendingHIRewardCommand(HI_WHEEL_SCOPE)?.payload.input.reason,
      run: async (reason) => {
        if (probability !== 0) throw new Error("删除前请先把概率调成 0%");
        const amplifies = !boolValue(tier.real) && text(tier.kind).toLowerCase() === "uvt"
          && increasesUvtFallback(model?.wheelTiers ?? [], tier, false);
        if (amplifies) {
          await proposeH4(HI_WHEEL_SCOPE, "h4_wheel_tier_delete", { tierName, expectedSignature: text(model?.wheelSignature, "__EMPTY__") },
            JSON.stringify(tier), "删除档位", reason);
          return;
        }
        if (await apply(await deleteH4WheelTier(
          tierName,
          text(model?.wheelSignature, "__EMPTY__"),
          reason,
        ))) toast(`奖项「${tierName}」已删除`);
      },
    });
  };

  const openRetirePointsTier = (tier: WheelTier) => {
    const tierName = text(tier.tier);
    const pending = pendingHIRewardCommand(HI_WHEEL_SCOPE);
    if (pending && !(pending.payload.kind === "retire" && pending.payload.tierName === tierName) && wheelCommandBlocks("__retire__")) return;
    const probability = numericValue(tier.prob);
    const otherInvalid = (model?.wheelTiers ?? []).filter((row) => text(row.tier) !== tierName && !WHEEL_APP_KINDS.includes(text(row.kind).toLowerCase()));
    openActionConfirm({ briefKind: "record",
      action: `退役积分奖项 · ${tierName}`,
      title: "退役积分奖项",
      effect: <><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag /></>,
      detail: <>停用积分奖项 <b>{tierName}</b>，并从奖池移除。</>,
      statedBrief: {
        impact: "这一档停用并从奖池移除，历史记录保留；不会换成别的奖品，也不会自动补概率。",
        check: "核对奖项名称和概率；退役后用合法奖型把概率补足到 100% 才能抽奖。",
      },
      facts: <>
        <Facts>
          <Fact k="退役哪一档">{tierName}（{legacyName(tier.reward).text}，概率 {percentText(tier.prob)}%）</Fact>
          <Fact k="为什么">积分奖型已停用。奖池里只要还有这一档，App 抽奖会整池校验失败，用户抽不了</Fact>
          <Fact k="退役之后" tone="warn">奖池概率合计少 {percentText(probability)}%，要在「调整概率」里用 UVT、USDT 或代金券补足到 100%，App 才能抽奖；调高概率要提交审批单</Fact>
        </Facts>
        {otherInvalid.length > 0 && <Notice tone="warn" title="还有旧奖型">{otherInvalid.map((row) => text(row.tier)).join("、")} 不受这一步影响。</Notice>}
      </>,
      confirmLabel: "确认退役",
      confirmTone: "danger",
      reasonPlaceholder: "例如：积分奖型已下线，按工单停用这一档",
      getPendingReason: () => {
        const original = pendingHIRewardCommand(HI_WHEEL_SCOPE);
        return original?.payload.kind === "retire" ? original.payload.input.reason : undefined;
      },
      run: async (reason) => {
        const result = await h4CommandRequest(`/quest-events/wheel-tiers/${encodeURIComponent(tierName)}/retire`, {
          method: "POST", body: JSON.stringify({ reason, operator: useAdminAuth.getState().session?.operator || useAdminAuth.getState().session?.username, confirmed: true, expectedSignature: text(model?.wheelSignature, "__EMPTY__") }),
        }, `退役积分奖项 · ${tierName}`);
        await apply(result);
        toast(`积分奖项「${tierName}」已退役。请用合法奖型把概率补足到 100%`);
      },
    });
  };

  // ===== 结果未知、待审批 =====
  const refreshSavedCommands = async (records: readonly H4Command[], closeSaved = true, released: ReturnType<typeof h4ReleasedReads> = []) => {
    const resources = new Set([...records.map(record => h4CommandResource(record.scope)), ...released]);
    const shouldClose = (scope: string) => closeSaved && records.some(r => r.scope === scope && !anotherConfirmOpen(r));
    const results = await Promise.all([
      !resources.has("overview") || reload(false).then(Boolean),
      !resources.has("rules") || readSavedRules.current?.(shouldClose),
      !resources.has("raffles") || readSavedRaffles.current?.(shouldClose),
    ]);
    return results.every(Boolean);
  };
  const closeRecovery = (record: H4Command) => {
    if (!ownsRetry(record)) return;
    activeRecovery.current = null;
    ctx.openActionConfirm(null);
  };
  const readOutcome = async (record: H4Command, ticket?: A2OperationRow, updateQueue = true) => {
    if (ticket) {
      toast(h4TicketResult(ticket));
      if (updateQueue) await reloadH4Approvals();
      if (ticket.status === "pending") { closeRecovery(record); return; }
    }
    const read = await refreshSavedCommands([record], !ticket || ticket.status === "approved");
    closeRecovery(record);
    // 抽奖这一期还没读回核对时不说「已保存」，和页上「保存结果待核对」同一句（P32b、DT-13）。
    const stored = confirmedH4Saves().find(row => row.commandKey === record.commandKey) ?? record;
    if (!read) throw new Error(ticket ? `${h4TicketResult(ticket)}，最新数据加载失败` : h4RaffleSaveNeedsVerification(stored) ? `${RAFFLE_SAVE_PENDING}，这一期没读到` : "已保存，但最新数据加载失败");
    if (!ticket) toast("原操作已保存");
  };
  const confirmRecovery: typeof h4PendingConfirmRecovery = (record, onSaved, onRejected) => {
    const original = ctx.currentActionConfirm();
    return h4PendingConfirmRecovery(record, onSaved, onRejected, async (command, ticket) => {
      if (original && ctx.currentActionConfirm() === original) ctx.openActionConfirm(null);
      await readOutcome(command, ticket);
    });
  };
  /** 回执说明原操作没生效：先写终态和「没有提交」，认得出的拒绝原因经展示边界写上（TX-13），认不出的原文不上屏。 */
  const rejectionText = (rejection: PendingConfirmRejected, readOnly: boolean) => {
    const code = rejection.reasonCode;
    if (!code) return displayAdminError(rejection);
    const cause = readOnly && code === "EVENT_CONFIG_STALE" ? "活动已被其他操作者修改，本次未覆盖。"
      : readOnly && code === "RAFFLE_CONFIG_STALE" ? "这一期的配置已变化。"
      : ADMIN_ERROR_MESSAGES[code] ? displayAdminError(rejection) : "";
    return `原操作已被拒绝，你填的内容没有提交。${cause ? `原因：${cause}` : ""}`;
  };
  const lookupOriginal = async (record: H4Command) => {
    const result = record.rejectedReceipt ? { receipt: record.rejectedReceipt } : await queryH4Command(record, true, true);
    if (!result) return;
    if ("ticket" in result) {
      if (result.ticket) await readOutcome(record, result.ticket);
      return;
    }
    const rejection = h4ReceiptRejection(result.receipt);
    if (rejection) {
      if (anotherConfirmOpen(record)) return;
      try {
        await recoverRejectedCommand(record, rejection);
      } catch (cause) {
        if (!(cause instanceof ConfirmReadConflict && cause.final)) throw cause;
        if (settleH4RejectedCommand(record)) {
          closeRecovery(record);
          toast(cause.message, "warn");
        }
      }
      return;
    }
    if (result.receipt.state === "SUCCEEDED") await readOutcome(record);
  };
  const lookupH4Command = async (record: H4Command) => {
    setLookupKey(record.commandKey);
    try { await lookupOriginal(record); }
    catch (cause) { if (!(cause instanceof Object && inlineReadErrors.current.has(cause))) toast(displayAdminReadError(cause), "warn"); }
    finally { setLookupKey(""); }
  };
  const retryUpload = async (record: H4Command) => {
    if (lookupKey || h4RetryBlockedReason(record)) return;
    setLookupKey(record.commandKey);
    try { await retryH4Command(record); }
    catch (cause) { toast(displayAdminError(cause), "warn"); }
    finally { setLookupKey(""); }
  };
  const readForRejectedCommand = async <T,>(commandKey: string, read: () => Promise<T>): Promise<T> => {
    const setReadError = (message?: string) => setRejectionReadErrors(previous => {
      if (previous.get(commandKey) === message) return previous;
      const next = new Map(previous);
      if (message === undefined) next.delete(commandKey);
      else next.set(commandKey, message);
      return next;
    });
    try {
      const result = await read();
      setReadError();
      return result;
    } catch (cause) {
      // 明确无权走权限出口（OP-132），不当普通读错留在行上。
      if (isPermissionDenied(cause)) { setReadError(); announcePermissionDenied(); throw cause; }
      const shown = cause instanceof ConfirmReadConflict && cause.final ? undefined : displayAdminReadError(cause);
      setReadError(shown);
      if (shown !== undefined && cause instanceof Object) inlineReadErrors.current.add(cause);
      throw cause;
    }
  };
  const recoverRejectedCommand = async (record: H4Command, cause: PendingConfirmRejected) => {
    if ("proposal" in record.request) return;
    const closeRetry = () => {
      if (anotherConfirmOpen(record) || !settleH4RejectedCommand(record)) return false;
      closeRecovery(record);
      return true;
    };
    const [, area, group, target, field, contentField, language] = record.request.path.split("/").map(decodeURIComponent);
    if ((group === "wheel-guards" || group === "wheel-tiers") && !canWheelWrite) {
      closeRecovery(record);
      setHeldRejections(keys => new Set(keys).add(record.commandKey));
      return;
    }
    const body = JSON.parse(record.request.body) as Record<string, unknown>;
    const method = record.request.method;
    if (area === "event-rules" || area === "genesis-raffle") {
      const opener = area === "event-rules" ? reopenRule.current : reopenRaffle.current;
      if (!opener) return;
      const restore = await readForRejectedCommand(record.commandKey, () => opener(record, cause));
      if (anotherConfirmOpen(record)) return;
      if (!restore) {
        closeRecovery(record);
        setHeldRejections(keys => new Set(keys).add(record.commandKey));
        return;
      }
      closeRecovery(record);
      leaveGuard.attempt(() => {
        if (!settleH4RejectedCommand(record)) return;
        setContentId(null);
        restore();
      });
      return;
    }
    const overview = await readForRejectedCommand(record.commandKey, async () => {
      const latest = await reload(false, true);
      if (!latest) throw overviewError.current ?? new Error("既有活动与转盘加载失败");
      return latest;
    });
    if (anotherConfirmOpen(record)) return;
    const id = target ?? String(group === "wheel-guards" ? body.guardKey : group === "wheel-tiers" ? body.tierName : body.id);
    const objectLabel = overviewObjectLabel(overview, group, id);
    if (target && !objectLabel || ["EVENT_NOT_FOUND", "WHEEL_TIER_NOT_FOUND", "WHEEL_GUARD_NOT_FOUND"].includes(cause.reasonCode ?? "")) {
      throw unavailableOperation(objectLabel);
    }
    const reopen = (parts: string[], draft: RejectedH4Draft = {}) =>
      conflictDraft.reopen(JSON.stringify(parts), { ...draft, rejection: cause }, closeRetry);
    let opened = false;
    if (group === "wheel-guards") {
      if (!target) {
        // 新建时的值按类型分在两个控件里：原请求的 guardValue 放回看得见的那一个（OP-93 保留输入）。
        const value = String(body.guardValue ?? "");
        const typed: BusinessFormValue = body.guardKey === "budget" ? { budgetValue: value } : body.guardKey === "kill" ? { killValue: killOn(value) ? "开" : "关" } : {};
        opened = reopen(["openCreateWheelGuard:1", String(body.guardKey)], { business: { ...savedFields(body), ...typed } });
      } else if (target === "budget") opened = reopen(["openWheelBudget:1"], { value: String(body.value) });
      else if (target === "kill") opened = reopen(["openWheelKill:1"], { intent: killOn(String(body.value)) ? "开" : "关" });
    } else if (group === "wheel-tiers") {
      if (!target) opened = reopen(["openCreateWheelTier:1"], { business: savedFields(body) });
      else if (target === "probabilities") opened = reopen(["openWheelProbabilities:1"], { business: wheelDraftFields(body) });
      else if (field === "retire") opened = reopen(["openRetirePointsTier:1", target]);
      else if (method === "DELETE") opened = reopen(["openDeleteWheelTier:1", target]);
      else opened = reopen(["openEditWheelTier:1", target], { business: wheelDraftFields(body, target) });
    } else if (group === "events") {
      if (!target) {
        await openCreateEvent({ business: savedFields(body), rejection: cause }, closeRetry);
        opened = true;
      } else if (method === "DELETE") {
        const event = overview.events?.find(row => row.id === target);
        if (!event || !isDeletableQuestEvent(event)) throw unavailableOperation(objectLabel);
        if (!ctx.can("growth_h4_write")) throw new ConfirmReadConflict(undefined, "你没有删除活动的权限。", true);
        const previous = ctx.currentActionConfirm();
        conflictDraft.reopen(JSON.stringify(["openEventDelete:1", target]), { rejection: cause });
        if (ctx.currentActionConfirm() && ctx.currentActionConfirm() !== previous) settleH4RejectedCommand(record);
        return;
      }
      else if (field === "reward") opened = reopen(["openEventReward:1", target], { value: String(body.value) });
      else if (field === "featured") opened = reopen(["openEventFeatured:1", target], { intent: String(body.value) });
      else if (field === "status") opened = reopen([body.value === "ongoing" ? "openEventStatus:2" : "openEventStatus:1", target]);
      else if (field === "content") opened = reopen(["openLocalizedContent", target, contentField, language], { value: String(body.value ?? "") });
    }
    if (!opened) throw unavailableOperation(objectLabel);
  };
  const openResumeHICommand = (record: H4Command, subject: string) => {
    if (h4RetryBlockedReason(record)) return;
    const expired = isRetryExpired(record);
    const approval = "proposal" in record.request;
    const change = hiCommandChange(record);
    const request: ActionConfirmReq = { briefKind: "record",
      action: `核对原操作 · ${subject}`, title: "按原操作重试",
      statedBrief: { impact: approval
        ? expired ? "原申请已超过 24 小时，只查询原审批单，不会重发。" : "先按原申请查审批单；查不到才原样重发，不会建第二张单。理由沿用原操作。"
        : "原样重发，不会重复执行。理由沿用原操作。", check: "核对原操作和提交时间；内容和理由不能改。" },
      detail: approval
        ? expired ? <>原申请已超过 24 小时，只查询原审批单，不会重发。</> : <>先按原申请查审批单；查不到才原样重发，不会建第二张单。理由沿用原操作。</>
        : <>原样重发，不会重复执行。理由沿用原操作。</>,
      facts: <Facts><Fact k="原操作">{subject}</Fact>{change && <Fact k="原改动">{change}</Fact>}<Fact k="提交时间">{businessStamp(record.createdAt)}（{businessZone().label}）</Fact><Fact k="重发内容">内容和理由锁住，原样重发</Fact></Facts>,
      confirmLabel: "按原操作重试",
      getPendingReason: () => pendingH4Commands().some(r => r.commandKey === record.commandKey) ? record.reason : undefined,
      getPendingRecovery: () => {
        const pending = pendingH4Commands().find(r => r.commandKey === record.commandKey);
        return pending && { expiresAt: pending.expiresAt, blockedReason: h4RetryBlockedReason(pending), query: () => lookupOriginal(pending) };
      },
      run: async () => {
        if (!ownsRetry(record) || !pendingH4Commands().some(r => r.commandKey === record.commandKey)) throw new Error("H4_ORIGINAL_RESOLVED");
        try {
          const result = await retryH4Command(record);
          await readOutcome(record, isH4ApprovalReceipt(result) ? result.ticket : undefined);
        } catch (cause) {
          if (pendingH4Commands().some(r => r.commandKey === record.commandKey && r.replayRejection)) throw new Error(RETRY_REJECTED_TEXT);
          throw cause;
        }
      },
    };
    activeRecovery.current = { key: record.commandKey, request };
    ctx.openActionConfirm(request);
  };
  const hiRecords = pendingH4Commands().filter(r => (canReadPromotion || !isH4MediaCommand(r)) && !r.asset && (!r.acknowledged || "proposal" in r.request));
  const nextExpiry = hiRecords.filter(record => !isRetryExpired(record)).reduce((at, record) => Math.min(at, record.expiresAt), Infinity);
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return;
    const timer = setTimeout(() => pendingDeleteChanged(v => v + 1), Math.max(1, nextExpiry - Date.now()));
    return () => clearTimeout(timer);
  }, [nextExpiry]);
  const h4Pending = [...new Map(h4TicketObservations().map(row => [row.id, row])).values()];
  const pendingTicket = (record: H4Command) => record.approvalTicket?.status === "pending" || h4CommandHasPendingTicket(record.commandKey);
  const waiting = hiRecords.filter(pendingTicket).length;
  const known = hiRecords.filter(record => record.rejectedReceipt || record.approvalTicket && record.approvalTicket.status !== "pending").length;
  const unknownCount = hiRecords.length - waiting - known;
  const confirmed = confirmedH4Saves().filter(record => canReadPromotion || !isH4MediaCommand(record));
  const released = h4ReleasedReads();
  const raffleChecks = confirmed.filter(h4RaffleSaveNeedsVerification);
  const savedUnread = confirmed.filter(record => !h4RaffleSaveNeedsVerification(record));
  const recovery = <>
    {hiRecords.length > 0 && <Notice tone="warn" title={[unknownCount && `有 ${unknownCount} 个操作结果未知`, waiting && `${waiting} 个操作在等审批`, known && "原操作结果"].filter(Boolean).join("；")} actionBelow action={<ul className="h4-pending">
      {hiRecords.map((record) => {
        const subject = hiCommandSubject(record, eventName);
        const expired = isRetryExpired(record);
        const media = isH4MediaCommand(record);
        const retryBlocked = lookupKey ? media ? "正在处理原操作" : "正在查询" : h4RetryBlockedReason(record);
        const pending = pendingTicket(record);
        const terminal = record.approvalTicket && record.approvalTicket.status !== "pending";
        const rejection = record.rejectedReceipt && h4ReceiptRejection(record.rejectedReceipt);
        const wheelCommand = record.scope.startsWith("H/h4_wheel_");
        const canEdit = wheelCommand ? canWheelWrite : canModuleWrite;
        // 没有修改权限时，保留原记录供核对。
        const held = !!rejection && !media && (heldRejections.has(record.commandKey)
          || (wheelCommand || h4CommandResource(record.scope) !== "overview") && !canEdit);
        const state = h4CommandLookupState(record);
        const lookup = state === "PROCESSING" || state === "NOT_FOUND" ? unsettledLookupStatus(state, expired)
          : state === "FAILED" ? { tone: "neutral" as const, label: "记为失败", line: "系统记录这次失败了，到操作记录与审批核对后再决定要不要重新发起。" }
          : state === "UNKNOWN" ? { tone: "warn" as const, label: "仍未知", line: "系统也没有结果，重试也拿不到新结果；到操作记录与审批核对。" } : undefined;
        return <li key={record.commandKey} data-recovery-read-error={rejection ? rejectionReadErrors.get(record.commandKey) : undefined}>
          <span className="h4-pending-what"><b>{subject}</b>{hiCommandChange(record) && <span className="h4-pending-change">{hiCommandChange(record)}</span>}</span>
          <span className="h4-pending-when">提交于 <ListTime value={record.createdAt} /></span>
          {record.approvalTicket ? <StatusTag tone={pending ? "warn" : "done"}>{h4TicketResult(record.approvalTicket)}</StatusTag> : pending ? pendingTag(subject) : rejection ? <StatusTag tone="warn">{record.rejectedReceipt?.state === "REJECTED" ? "已拒绝" : "未执行"}</StatusTag> : record.replayRejection ? rejectedTag() : lookup ? <StatusTag tone={lookup.tone}>{lookup.label}</StatusTag> : expired ? expiredTag() : media ? <StatusTag tone="warn">结果未知</StatusTag> : unknownTag("proposal" in record.request ? "approval" : "direct")}
          <span className="h4-pending-actions">
            {held ? <Button size="sm" variant="ghost" onClick={() => { settleH4RejectedCommand(record); setHeldRejections(keys => { const next = new Set(keys); next.delete(record.commandKey); return next; }); }}>知道了</Button>
              : !media && <Button size="sm" disabledReason={lookupKey ? "正在查询" : undefined} loading={lookupKey === record.commandKey} onClick={() => terminal ? void refreshSavedCommands([record], record.approvalTicket?.status === "approved") : void lookupH4Command(record)}>{terminal ? "刷新" : rejection ? "继续处理" : "查询原操作"}</Button>}
            {!expired && !record.acknowledged && !rejection && (!wheelCommand || canWheelWrite) && (media ? <>
              <Button size="sm" disabledReason={retryBlocked} loading={lookupKey === record.commandKey} onClick={() => void retryUpload(record)}>按原操作重试</Button>
              <span className="h4-pending-change">重新发送同一个文件，不会重复保存。</span>
            </> : <Button size="sm" disabledReason={retryBlocked} onClick={() => openResumeHICommand(record, subject)}>按原操作重试</Button>)}
            {h4ReleaseSnapshot(record) !== undefined && <VerifiedReleaseButton disabled={!!lookupKey} onClick={() => release.ask({
              operation: subject, target: hiCommandChange(record), targetLabel: "改动", createdAt: record.createdAt,
              getSnapshot: () => h4ReleaseSnapshot(record), release: () => releaseH4RejectedReplay(record),
            })} />}
          </span>
          {!pending && (rejection || record.replayRejection || lookup) && <span className="h4-pending-note">{rejection ? `${rejectionText(rejection, held && !canEdit)}${media ? "" : !held ? "点「继续处理」按最新状态重新操作。" : canEdit ? "请按最新状态重新操作。" : "没有这项权限，请有权限的同事处理。"}` : record.replayRejection ? RETRY_REJECTED_NEXT : lookup?.line}</span>}
          {/* 这次重读的错误单独一行，和上面原操作的拒绝原因分开（OP-82、OP-84、ST-34）；重读成功后这一行就没了。 */}
          {rejection && rejectionReadErrors.get(record.commandKey) && <span className="h4-pending-note h4-pending-read-error"><CircleAlert size={14} aria-hidden />{`最新状态加载失败 · ${rejectionReadErrors.get(record.commandKey)}`}</span>}
          {expired && !pending && !terminal && !rejection && <span className="h4-pending-note">{RETRY_EXPIRED_TEXT}</span>}
        </li>;
      })}

    </ul>}>关闭或刷新页面不会重新提交。时间为{businessZone().label}。</Notice>}
    {stale && <Notice tone="warn" title={`没有保存：别人先改过（${stale}）`} action={<Button size="sm" variant="ghost" onClick={() => setStale(null)}>知道了</Button>}>{error ? "最新值没读到；重试成功后再核对，你填的还在。" : "已读到最新值，你填的还在，核对后再提交。"}</Notice>}
    {(confirmed.length > 0 || released.length > 0) && <Notice tone="warn" title={[raffleChecks.length > 0 && RAFFLE_SAVE_PENDING, savedUnread.length > 0 && "已保存，但最新数据加载失败"].filter(Boolean).join("；") || displayAdminError(new Error("H4_REFRESH_REQUIRED"))} action={<Button size="sm" loading={loading} onClick={() => void refreshSavedCommands(confirmed, true, released)}>刷新</Button>}>
      {raffleChecks.length > 0 && `${raffleChecks.map(record => `「${hiCommandSubject(record, eventName)}」`).join("、")}刷新这一期后才能确认是否保存，之前不能再改。`}
      {savedUnread.length > 0 && `${savedUnread.map(record => `「${hiCommandSubject(record, eventName)}」`).join("、")}已保存，不用重新提交。刷新成功后才能再改。`}
    </Notice>}
    {canReadA2 && !h4ApprovalsDenied && (h4Pending.length > 0 || h4ApprovalsError) && <Notice tone={h4ApprovalsError ? "danger" : "warn"} title={h4ApprovalsError ? "审批进度没有读到" : `${h4Pending.length} 项修改在等审批`} actionBelow={!h4ApprovalsError}
      action={h4ApprovalsError ? <Button size="sm" onClick={() => void reloadH4Approvals()}>重试</Button> : <ul className="h4-pending">
        {h4Pending.map((row) => {
          const eventOp = ["h4_legacy_event_reward_update", "h4_legacy_event_open", "h4_event_rule_enable"].includes(row.operationCode ?? "");
          const subject = eventOp ? eventName(row.obj) : row.operationCode === "h4_genesis_raffle_open" ? raffleReadback.rows.find(draw => draw.id === row.obj)?.titleZh || row.obj
            : row.operationCode?.startsWith("h4_wheel_guard_") ? GUARD_NAME[row.obj] || row.obj : "转盘奖池";
          return <li key={row.id}>
            <span className="h4-pending-what"><b>{row.action} · {subject}</b></span>
            <span className="h4-pending-when">{row.mine ? "你发起的" : "别人发起的"}</span>
            {pendingTag(subject)}
            <a className="rd-link" href="/platform/audit">去操作记录与审批 →</a>
          </li>;
        })}
      </ul>}>
      {h4ApprovalsError ?? "批准、驳回或撤回之前，这些对象不能再改，调低和关闭也不行。"}
    </Notice>}
  </>;

  const events = model?.events ?? [];
  const tiers = model?.wheelTiers ?? [];
  const guards = model?.wheelGuards ?? [];
  const h4Stats = model?.h4Stats ?? {};
  // 后端 75888a2d：算不出时 regionRestrictionCount 为空、regionRestrictionsAvailable=false，不按 0 写。
  const regionRestricted = h4Stats.regionRestrictionsAvailable === true && typeof h4Stats.regionRestrictionCount === "number" ? h4Stats.regionRestrictionCount : null;
  const wheelEvUsdt = model?.wheelEvByAsset === undefined ? model?.wheelEvUsd : model.wheelEvByAsset?.USDT;
  const wheelEvOthers = Object.entries(model?.wheelEvByAsset ?? {}).filter(([asset, value]) => asset !== "USDT" && value != null);
  const awards = model?.wheelAwardsToday;
  const awardRows = awards?.available ? Object.entries(awards.byAsset).sort(([a], [b]) => Number(b === "USDT") - Number(a === "USDT")) : [];
  const awardUsdt = awards?.available ? awards.byAsset.USDT : undefined;
  const probabilitySum = tiers.reduce((sum, tier) => sum + numericValue(tier.prob), 0);
  const probabilityOk = Math.abs(probabilitySum - 100) < 0.001;
  const pointsTiers = tiers.filter(wheelPointsTier);
  const wheelBroken = pointsTiers.length > 0 || !probabilityOk;
  const legacyTierNames = tiers.filter((tier) => legacyName(tier.reward).legacy);
  const gapsByEvent = events.filter(event => event.state !== "ended")
    .map(event => ({ event, missing: weighedGaps(event).must })).filter(row => row.missing.length > 0);
  const gapGroup = (rows: typeof gapsByEvent) => ({ rows, count: rows.reduce((sum, row) => sum + row.missing.length, 0),
    languages: [...new Set(rows.flatMap(row => row.missing.map(({ locale }) => LOCALE_NAME[locale])))].join("、") });
  /** 还没开放的：补齐才能开放。已开放的：App 上正用英文或原文顶着。 */
  const gapsClosed = gapGroup(gapsByEvent.filter(row => row.event.state === "upcoming"));
  const gapsOpen = gapGroup(gapsByEvent.filter(row => row.event.state !== "upcoming"));
  const gapCount = gapsClosed.count + gapsOpen.count;
  const ruleOf = (id: string) => rules?.find((rule) => rule.eventCode === id);
  const wheelPending = h4Pending.some((row) => row.obj === "ACTIVE_POOL");
  const eventPending = (id: string) => h4ApprovalPending(hiEventScope(id)) || h4ApprovalPending(`H/h4_event_rule/${id}`);
  const budget = guards.find((guard) => guard.key === "budget");
  const kill = guards.find((guard) => guard.key === "kill");
  const cap = guards.find((guard) => guard.key === "cap");
  const killState = kill ? killOn(text(kill.value, "")) : null;

  const go = (next: LegacySection, anchor?: string) => onSection(next, () => {
    if (anchor) requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ block: "start" }));
  });
  const todos: Array<{ key: string; tag: ReactNode; title: string; sub: string; onOpen: () => void }> = [
    ...(wheelBroken ? [{ key: "wheel", tag: <StatusTag tone="danger" icon={CircleAlert}>转盘抽不了</StatusTag>, title: "转盘奖池",
      sub: [pointsTiers.length ? `${pointsTiers.length} 档积分奖型要退役` : "", probabilityOk ? "" : `概率合计 ${percentText(probabilitySum)}%，要正好 100%`].filter(Boolean).join("；"),
      onOpen: () => go("wheel", "h4l-wheel") }] : []),
    ...(gapsClosed.count > 0 ? [{ key: "locale", tag: <StatusTag tone="warn">翻译没填</StatusTag>, title: `${gapsClosed.rows.length} 个没开放的活动`,
      sub: `${gapsClosed.count} 项${gapsClosed.languages}没填，补齐才能开放`, onOpen: () => go("events", "h4l-events") }] : []),
    ...(gapsOpen.count > 0 ? [{ key: "locale-open", tag: <StatusTag tone="warn">翻译没填</StatusTag>, title: `${gapsOpen.rows.length} 个已开放的活动`,
      sub: `${gapsOpen.count} 项${gapsOpen.languages}没填，App 上正显示英文或原文`, onOpen: () => go("events", "h4l-events") }] : []),
    ...(legacyTierNames.length > 0 ? [{ key: "nex", tag: <StatusTag tone="warn">旧名称</StatusTag>, title: "转盘奖项名称",
      sub: `${legacyTierNames.map((tier) => text(tier.tier)).join("、")} 的名称还写着 NEX，要改成 UVT`, onOpen: () => go("wheel", "h4l-tiers") }] : []),
    ...(killState === false ? [{ key: "kill", tag: <StatusTag tone="warn">真钱奖已关</StatusTag>, title: "真钱奖发放开关",
      sub: "抽中 USDT 奖项的用户现在都改拿 UVT 安慰奖", onOpen: () => go("wheel", "h4l-guards") }] : []),
  ];

  const eventMenu = (event: LegacyEvent): MoreMenuItem[] => {
    const life = lifecycleOf(event, requiredLanguages);
    const ended = life.key === "ended";
    const lockedReason = overviewWriteBlock ?? h4ApprovalLockedReason(hiEventScope(event.id));
    const wheelEvent = text(event.kind).toLowerCase() === "wheel";
    return [
      ...(!wheelEvent ? (!canModuleWrite ? [] : [{ key: "reward", label: "修改奖励", disabledReason: rules === null ? "玩法规则没读到，判断不了改奖励的后果。到「玩法与抽奖」刷新「七类玩法」后再改。" : ended ? "已结束的活动不能改奖励" : lockedReason, onSelect: conflictDraft.register(JSON.stringify(["openEventReward:1", event.id]), () => openEventReward(event)) }])
        : canWheelWrite ? [{ key: "wheel", label: "去转盘奖池改奖品", onSelect: () => go("wheel", "h4l-wheel") }] : []),
      ...(canModuleWrite && !ended && event.state === "ongoing" ? [{ key: "featured", label: event.featured ? "取消主推" : "设为主推", disabledReason: lockedReason, onSelect: conflictDraft.register(JSON.stringify(["openEventFeatured:1", event.id]), () => openEventFeatured(event)) }] : []),
      { key: "content", label: "App 上的文字", onSelect: () => setContentId(event.id) },
      ...(canModuleWrite && !ended && event.state !== "ended" ? [{ key: "end", label: "结束活动", danger: true, disabledReason: lockedReason, onSelect: conflictDraft.register(JSON.stringify(["openEventStatus:1", event.id]), () => openEventStatus(event, "ended")) }] : []),
      ...(canModuleWrite ? [{ key: "delete", label: "删除", danger: true, disabledReason: !isDeletableQuestEvent(event) ? "只能删除草稿或已结束的活动" : lockedReason, onSelect: conflictDraft.register(JSON.stringify(["openEventDelete:1", event.id]), () => openEventDelete(event)) }] : []),
    ];
  };
  const eventPrimary = (event: LegacyEvent) => {
    const life = lifecycleOf(event, requiredLanguages);
    if (life.key === "ended") return null;
    if (event.state === "upcoming" && canModuleWrite) return <Button size="sm" disabledReason={overviewWriteBlock ?? h4ApprovalLockedReason(hiEventScope(event.id))} onClick={conflictDraft.register(JSON.stringify(["openEventStatus:2", event.id]), () => openEventStatus(event, "ongoing"))}>开放</Button>;
    return null;
  };
  const contentEvent = contentId ? events.find((event) => event.id === contentId) : undefined;
  const registerLocalized = (event: LegacyEvent, field: "name" | "description" | "rewardName", locale: LocaleCode) =>
    conflictDraft.register(JSON.stringify(["openLocalizedContent", event.id, field, locale]),
      () => openLocalizedContent(event.id, field, locale, text(event[field])));
  for (const event of events) for (const field of ["name", "description", "rewardName"] as const) {
    for (const locale of EVENT_CONTENT_LOCALES) registerLocalized(event, field, locale);
  }
  const usedPayout = wheelDailyUsage?.realPayoutUsdt == null ? null : String(wheelDailyUsage.realPayoutUsdt);
  const budgetText = budget ? budgetNumber(text(budget.value, "")) : "";
  const budgetLeft = usedPayout !== null && budgetText ? decimalMinus(budgetText, usedPayout) : null;
  const budgetOverage = budgetLeft?.startsWith("-") ? budgetLeft.slice(1) : null;
  const budgetSpent = budgetLeft !== null && (budgetOverage !== null || /^0(\.0+)?$/.test(budgetLeft));
  // The editable overview contains active tiers only; null stock identifies historical usage.
  const tierUsage = new Map((wheelDailyUsage?.tiers ?? []).filter(row => row.dailyStock !== null).map((row) => [row.tierName, row.usedToday]));
  // 后端把今天还被抽到、已不在奖池（退役或删除）的奖项追加在后面，库存为空：只读列出，次数算在今天的抽奖次数里。
  const removedUsage = (wheelDailyUsage?.tiers ?? []).filter(row => row.dailyStock === null);
  const conclusion = wheelBroken
    ? <Conclusion state="danger" lead icon={CircleAlert} hint="先处理「等你处理」第一行。">App 转盘现在抽不了{gapCount > 0 ? `，还有 ${gapsByEvent.length} 个活动缺翻译` : ""}</Conclusion>
    : todos.length > 0 ? <Conclusion state="warn" lead icon={ListChecks}>有 {todos.length} 件事等你处理</Conclusion>
    // 审批进度没读到时不能断言没有待处理的事（ST-40），只写已核实的部分。
    : canReadA2 && !h4ApprovalsDenied && h4ApprovalsError ? <Conclusion state="unknown" icon={ListChecks} explain="只按这页读到的既有活动、转盘奖池和护栏判断；用户能不能抽还看开始时间、资格和当天库存。玩法和抽奖在「玩法与抽奖」页签。">{h4Stats.ongoing == null ? "—" : numericValue(h4Stats.ongoing)} 个既有活动进行中，转盘奖池没有查出问题，审批进度没读到</Conclusion>
    : <Conclusion state="ok" icon={ListChecks} explain="只按这页读到的既有活动、转盘奖池和护栏判断；用户能不能抽还看开始时间、资格和当天库存。玩法和抽奖在「玩法与抽奖」页签。">{h4Stats.ongoing == null ? "—" : numericValue(h4Stats.ongoing)} 个既有活动进行中，转盘奖池没有查出问题，没有等你处理的事</Conclusion>;

  return <div className="h4l">
    {recovery}
    {release.dialog}
    {overviewReady || retainedOverview ? <>
    {retainedOverview && <Notice tone="warn" title={<>以下是 <time dateTime={new Date(retainedOverview.readAt).toISOString()}>{businessStamp(retainedOverview.readAt)}（{businessZone().label}）</time> 读取的数据，刷新失败</>} />}
    {conclusion}
    <ListBand label="既有活动与转盘的关键数" items={[
      {
        key: "ongoing", dot: "neutral", label: "进行中的既有活动",
        value: h4Stats.ongoing == null ? "—" : numericValue(h4Stats.ongoing), unit: "个",
        sub: `主推：${text(h4Stats.featuredEv, "--") === "--" ? "—" : text(h4Stats.featuredEv)} · 限地区 ${regionRestricted == null ? "未知" : `${numericValue(regionRestricted)} 个`}`,
        explain: { label: "进行中的既有活动说明", content: <><p>按活动存的状态数「进行中」的个数（不看删除状态）。</p><p>限地区：正在生效的玩法活动里，限了国家，或关联的促销只卖给部分市场的，一个活动只算一次。{regionRestricted == null ? "系统这次没算出来，不是 0。" : ""}紧急处理去「紧急停用开关」。</p></> },
      },
      {
        key: "trackJoin", dot: "neutral", label: "可追踪活动参与",
        value: h4Stats.trackJoin == null ? "—" : numericValue(h4Stats.trackJoin), unit: "人次",
        sub: `达标 ${h4Stats.trackDone == null ? "—" : numericValue(h4Stats.trackDone)} · 已领 ${h4Stats.trackClaim == null ? "—" : numericValue(h4Stats.trackClaim)}`,
        explain: { label: "可追踪活动参与说明", content: "开了「统计效果」的活动的参与、达标、领取次数合计，不是转化率。" },
      },
      {
        key: "wheelEv", dot: "neutral", label: "每次抽奖估计发出",
        value: wheelEvUsdt == null ? "—" : amountText(wheelEvUsdt), unit: "USDT",
        sub: wheelEvOthers.length ? `另有 ${wheelEvOthers.map(([asset, value]) => `${amountText(value)} ${asset === "NEX" ? "UVT" : asset}`).join("、")}` : model?.wheelEvByAsset && Object.keys(model.wheelEvByAsset).length === 0 ? "没有发真钱的档" : "按概率估算，不是实发",
        explain: { label: "每次抽奖估计发出说明", content: <><p>只算发真钱的档：每档「每次发放 × 概率」算到 6 位小数再相加，币种分开算。</p><p>这是按概率的估算，不计库存用完和改发安慰奖；实际发了多少看「今天已发真钱」。</p></> },
      },
      {
        key: "usedPayout", dot: budgetSpent ? "warn" : "neutral", label: "今天已发真钱",
        value: usedPayout === null ? "—" : amountText(usedPayout), unit: usedPayout === null ? undefined : "USDT",
        sub: wheelDailyUsageError ? "今天的用量没读到" : !wheelDailyUsage ? "正在加载…" : <>抽奖 <span className="h4-num">{wheelDailyUsage.spinCount}</span> 次 · UTC <span className="h4-num">{wheelDailyUsage.serverDate.slice(5)}</span></>,
        explain: { label: "今天已发真钱说明", content: <><p>转盘今天发出的 USDT 真钱奖合计，和每日预算比的就是这个数。抽奖次数含每日免费抽奖和签到加抽，也含今天已移出奖池的奖项被抽到的次数。</p><p>{USAGE_DAY}</p></> },
        onSelect: () => go("wheel", "h4l-guards"), openLabel: "看预算和各档今天的用量",
      },
    ]} />
    {todos.length > 0 && <Panel title="等你处理" icon={ListChecks} tone="role-3" sub={`${todos.length} 件`}>
      <ul className="h4-todo">{todos.map((todo) => <li key={todo.key}><button type="button" onClick={todo.onOpen}>{todo.tag}<span className="h4-todo-title">{todo.title}</span><span className="h4-todo-sub">{todo.sub}</span></button></li>)}</ul>
    </Panel>}
    <div hidden={sub !== "events"} className="h4-tabpanel">
      <Panel id="h4l-events" title="既有活动" icon={Gift} tone="role-3" sub={`共 ${events.length} 个`}
        explain={<><p>平台内置的运营活动，一张卡一个：名称和说明、奖励、地区、时间、参与情况。卡底部改各语言的文字，右下角开放、结束、主推和删除。</p><p>同时只能有一个进行中的主推活动。时间来自「七类玩法」里这个活动的开放时间。</p></>}
        actions={canModuleWrite ? <Button icon={<Plus size={14} aria-hidden />} loading={loadingCreateCandidates} disabledReason={overviewWriteBlock} onClick={() => void openCreateEvent()}>新建既有活动</Button> : undefined}>
        {events.length === 0 ? <BlockState state="empty" title="还没有既有活动" detail={canModuleWrite ? "点右上角「新建既有活动」登记一个。" : undefined} />
          : <div className="h4-cards">{events.map((event) => <EventCard key={event.id} event={event}
            en={{ name: localizedValue(event.id, "name", "en"), description: localizedValue(event.id, "description", "en"), rewardName: localizedValue(event.id, "rewardName", "en") }}
            zh={{ name: localizedValue(event.id, "name", "zh"), description: localizedValue(event.id, "description", "zh"), rewardName: localizedValue(event.id, "rewardName", "zh") }}
            gaps={weighedGaps(event).must.length} softGaps={weighedGaps(event).soft} requiredLanguages={requiredLanguages} rewardFromRule={rewardFromRule(event)}
            rule={rules ? (() => { const rule = ruleOf(event.id); return rule ? { enabled: rule.enabled, ready: eventRuleReadiness(rule, eventContent, requiredLanguages).ready, startsAt: rule.startsAt, endsAt: rule.endsAt } : null; })() : null}
            pending={eventPending(event.id) ? pendingTag(eventName(event.id)) : undefined}
            primary={eventPrimary(event)} menu={eventMenu(event)} onContent={() => setContentId(event.id)} />)}</div>}
        <p className="h4l-note">时间为北京时间</p>
      </Panel>
    </div>
    </> : loading && !model ? <BlockState state="loading" title="正在加载既有活动与转盘" />
      : <BlockState state="error" title="既有活动与转盘加载失败" detail={error ?? "没有收到数据，请重试；一直失败请联系值班人员。"} onRetry={() => void reload()} />}

    <div hidden={sub !== "plays"} className="h4-tabpanel">
      <H4EventRules ctx={ctx} requiredLanguages={requiredLanguages} eventContent={eventContent} contentRefresh={contentRefresh} onApprovalCompleted={reloadH4Approvals} confirmRecovery={confirmRecovery} onRowsChange={setRules} reopenRejected={reopenRule} readSaved={readSavedRules} />
      <H4GenesisRaffle ctx={ctx} readback={raffleReadback} onApprovalCompleted={reloadH4Approvals} confirmRecovery={confirmRecovery} reopenRejected={reopenRaffle} readSaved={readSavedRaffles} />
    </div>

    {(overviewReady || retainedOverview) && <>
    <div hidden={sub !== "wheel"} className="h4-tabpanel">
      <Panel id="h4l-wheel" title="转盘奖池" icon={Disc3} tone="role-1" sub={`${tiers.length} 档 · 合计 ${percentText(probabilitySum)}%`}
        explain={<><p>每日免费抽奖和签到满 30 天的加抽共用这个奖池。真钱档概率调高，用户中真钱的次数变多，平台多付。</p><p>下面有一项不满足，App 整个转盘都抽不了：</p>
          <ul className="h4l-explain-list"><li>2–12 档</li><li>奖型只有 UVT、USDT、代金券</li><li>概率合计正好 100%</li><li>至少一档不发真钱的 UVT 安慰奖</li></ul></>}
        actions={<>{wheelPending && pendingTag("转盘奖池")}{canWheelWrite && <><Button variant="primary" disabledReason={overviewWriteBlock ?? h4ApprovalLockedReason(HI_WHEEL_SCOPE) ?? (tiers.length === 0 ? "奖池里还没有奖项" : undefined)} onClick={conflictDraft.register(JSON.stringify(["openWheelProbabilities:1"]), openWheelProbabilities)}>调整概率</Button><Button icon={<Plus size={14} aria-hidden />} disabledReason={overviewWriteBlock ?? h4ApprovalLockedReason(HI_WHEEL_SCOPE)} onClick={conflictDraft.register(JSON.stringify(["openCreateWheelTier:1"]), openCreateWheelTier)}>新建奖项</Button></>}</>}>
        {wheelBroken && <Notice tone="danger" title="抽不了的原因">
          {[pointsTiers.length ? `${pointsTiers.map((tier) => text(tier.tier)).join("、")} 是积分奖型，已停用：点「退役」后补足概率。` : "",
            probabilityOk ? "" : tiers.length === 0 ? (!canWheelWrite ? "奖池里还没有奖项，要由有奖池编辑权限的人添加，至少 2 档才能抽。" : `奖池里还没有奖项，至少 2 档才能抽。${(overviewWriteBlock ?? h4ApprovalLockedReason(HI_WHEEL_SCOPE)) ?? "点「新建奖项」添加。"}`) : `概率合计 ${percentText(probabilitySum)}%，要在「调整概率」里补到 100%。`].filter(Boolean).map((line) => <p key={line}>{line}</p>)}
        </Notice>}
        {wheelDailyUsageError && <Notice tone="warn" title="今日用量加载失败" action={<Button size="sm" onClick={() => void reloadWheelUsage()}>重试</Button>}>{wheelDailyUsageError} 已用次数和今天已发先显示「—」，不是 0；奖池其他内容照常。</Notice>}
        {tiers.length > 0 && <div className="h4l-wheel-figure">
          <WheelBar tiers={tiers} />
          <div className="h4l-wheel-foot"><WheelLegend /><span className="h4l-sum" data-tone={probabilityOk ? undefined : "danger"}>合计 <b className="h4-num">{percentText(probabilitySum)}%</b>{probabilityOk ? "" : " · 不等于 100%"}</span></div>
        </div>}
        <div id="h4l-tiers">
          {/* 空奖池的原因和下一步只在上面「抽不了的原因」里写一次（DP-61） */}
          {tiers.length === 0 ? null : <Table label="转盘奖项">
            <thead><tr><Th>奖项</Th><Th>奖品</Th><Th className="h4l-kind-col">类型</Th><Th align="right">每次发放</Th><Th align="right">概率</Th><Th align="right" className="h4l-per1k">每 1000 次约中</Th><Th align="right">今天已用 / 库存<Explain label="今天已用怎么算" content={<><p>每档今天实际发出的次数，改发的安慰奖算在安慰奖那一档。库存用完的档改发 UVT 安慰奖。已移出奖池的奖项今天抽到的次数列在表下方。</p><p>{USAGE_DAY}</p></>} /></Th>{canWheelWrite && <Th sticky="end">操作</Th>}</tr></thead>
            <tbody>{tiers.map((tier, index) => {
              const name = legacyName(tier.reward);
              const kindKey = text(tier.kind, "").toLowerCase();
              const unit = wheelUnit(tier);
              const kindNode = wheelPointsTier(tier) ? <StatusTag tone="danger" explain="积分奖型已停用，要退役">积分奖型</StatusTag>
                  : wheelLegacyNexTier(tier) ? <StatusTag tone="warn" explain="后台存的是旧奖型，App 按 UVT 发奖。这一档不能编辑，可以调概率，调高要提交审批。">UVT · 旧奖型</StatusTag>
                  : <span className="h4l-kind">{WHEEL_KIND_LABEL[kindKey] ?? "其他奖励"}{boolValue(tier.real) && <StatusTag tone="warn" explain="这一档发真钱（USDT）：抽中前还要过真钱奖开关、覆盖率和每日预算，不过就改发 UVT 安慰奖。">发真钱</StatusTag>}</span>;
              /** 1024 宽时类型列收起，奖品格第二行只留要人注意的标签（奖品名已带币种）。 */
              const kindTag = wheelPointsTier(tier) || wheelLegacyNexTier(tier) ? kindNode : boolValue(tier.real) ? <StatusTag tone="warn" explain="这一档发真钱（USDT）：抽中前还要过真钱奖开关、覆盖率和每日预算，不过就改发 UVT 安慰奖。">发真钱</StatusTag> : null;
              return <Tr key={text(tier.tier)}>
                <Td><span data-mono="" className="h4l-nowrap">第 {index + 1} 档</span></Td>
                <Td><span className="h4l-reward"><span className="h4l-nowrap">{name.text}</span>{name.legacy && <LegacyNameTag where="奖项名称" />}</span>{kindTag && <span className="h4l-kind-sub">{kindTag}</span>}</Td>
                <Td className="h4l-kind-col">{kindNode}</Td>
                <Td align="right">{kindKey === "coupon" ? <span className="h4l-voucher"><span className="h4l-nowrap">1 张</span><small className="h4-dim" title={text(tier.voucherId, "未配券")}>{text(tier.voucherId, "未配券")}</small></span> : <span className="h4-num h4l-nowrap">{amountText(text(tier.amount, ""))} {unit}</span>}</Td>
                <Td align="right"><b className="h4-num">{percentText(tier.prob)}%</b><small className="h4l-per1k-sub h4-dim">千次约 <span className="h4-num">{percentText(numericValue(tier.prob) * 10)}</span></small></Td>
                <Td align="right" className="h4l-per1k"><span className="h4l-nowrap"><span className="h4-num">{percentText(numericValue(tier.prob) * 10)}</span> 次</span></Td>
                <Td align="right">{(() => {
                  const stock = numericValue(tier.dailyStock), used = tierUsage.get(text(tier.tier));
                  if (used === undefined) return stock === 0 ? <span className="h4-dim">不限</span> : <span className="h4l-nowrap"><span className="h4-dim">—</span> / <span className="h4-num">{amountText(stock)}</span> 次</span>;
                  if (stock === 0) return <span className="h4l-nowrap"><b className="h4-num">{amountText(used)}</b> 次 · <span className="h4-dim">不限</span></span>;
                  return <span className="h4l-stock"><span className="h4l-nowrap"><b className="h4-num" data-tone={used >= stock ? "warn" : undefined}>{amountText(used)}</b> / <span className="h4-num">{amountText(stock)}</span> 次</span>
                    {used > stock ? <span>已超出 {amountText(used - stock)} 次</span>
                      : <RatioBar compact quiet label={`${text(tier.tier)} 今天已用`} value={used} total={stock} tone={used === stock ? "warn" : "role-2"} valueText={`已用 ${amountText(used)} 次，库存 ${amountText(stock)} 次`} />}</span>;
                })()}</Td>
                {canWheelWrite && <Td sticky="end" data-fit=""><span className="h4-row h4l-ops">{wheelPointsTier(tier)
                  ? <Button size="sm" variant="danger-outline" aria-label={`退役 ${text(tier.tier)}（${name.text}）`} disabledReason={overviewWriteBlock ?? h4ApprovalLockedReason(HI_WHEEL_SCOPE)} onClick={conflictDraft.register(JSON.stringify(["openRetirePointsTier:1", tier.tier]), () => openRetirePointsTier(tier))}>退役</Button>
                  : <>
                    <Button size="sm" aria-label={`编辑 ${text(tier.tier)}（${name.text}）`} disabledReason={wheelLegacyNexTier(tier) ? "这一档存的是旧奖型，整档保存会把奖型改掉；要改只能调概率。" : overviewWriteBlock ?? h4ApprovalLockedReason(HI_WHEEL_SCOPE)} onClick={conflictDraft.register(JSON.stringify(["openEditWheelTier:1", tier.tier]), () => openEditWheelTier(tier))}>编辑</Button>
                    <Button size="sm" icon={<Trash2 size={13} aria-hidden />} aria-label={`删除 ${text(tier.tier)}（${name.text}）`} disabledReason={numericValue(tier.prob) !== 0 ? "先把概率调成 0%" : overviewWriteBlock ?? h4ApprovalLockedReason(HI_WHEEL_SCOPE)} onClick={conflictDraft.register(JSON.stringify(["openDeleteWheelTier:1", tier.tier]), () => openDeleteWheelTier(tier))}>删除</Button>
                  </>}</span></Td>}
              </Tr>;
            })}</tbody>
          </Table>}
          <p className="h4l-note">「每 1000 次约中」按概率估算，不计库存用完和改发安慰奖<Explain label="改发安慰奖是什么" content="每次抽奖先按概率落档；这一档今天库存用完，或是真钱奖而开关关着、覆盖率不够、今天预算不够时，改发排在最前、还有库存的那一档不发真钱的 UVT。" /></p>
        </div>
        {removedUsage.length > 0 && <div className="h4l-awards"><Fold inset title="已移出奖池的奖项"
          summary={<><span className="h4-num">{removedUsage.length}</span> 个 · 今天抽到 <span className="h4-num">{removedUsage.reduce((sum, row) => sum + row.usedToday, 0)}</span> 次</>}
          explain={<><p>已退役或删除的奖项不在上面的表里，只能查看。今天移出前被抽到的次数算在今天的抽奖次数里，名称是抽奖时记下的。</p><p>{USAGE_DAY}</p></>}>
          <Table label="已移出奖池的奖项">
            <thead><tr><Th>奖项</Th><Th align="right">今天已用</Th></tr></thead>
            <tbody>{removedUsage.map((row) => <Tr key={row.tierId}>
              <Td><span data-mono="" className="h4l-nowrap">{row.tierName}</span></Td>
              <Td align="right"><span className="h4l-nowrap"><b className="h4-num">{amountText(row.usedToday)}</b> <span className="h4-dim">次</span></span></Td>
            </Tr>)}</tbody>
          </Table>
        </Fold></div>}
        {awards !== undefined && <div className="h4l-awards"><Fold inset title="今天实际发出"
          summary={!awards?.available ? "读不到" : awardRows.length === 0 ? "今天还没有人抽" : <>真钱 <span className="h4-num">{amountText(awardUsdt?.amount ?? "0")}</span> USDT · 发奖 <span className="h4-num">{awardRows.reduce((sum, [, row]) => sum + row.count, 0)}</span> 次</>}
          explain={<><p>转盘今天真正发给用户的奖励，按奖型分开，不同币种不相加。代金券只记张数，面额不算钱。</p><p>{awards?.spinDate ? `统计日 UTC ${awards.spinDate}，` : ""}{USAGE_DAY}</p></>}>
          {!awards?.available ? <BlockState compact state="error" title={awards?.reason === "GROWTH_BUSINESS_TABLE_UNAVAILABLE" ? "抽奖记录暂时读不到" : "这次没读到"} detail={awards?.reason === "GROWTH_BUSINESS_TABLE_UNAVAILABLE" ? "不是没发奖。一直读不到请联系值班人员。" : "不是没发奖。点刷新重读。"} />
            : awardRows.length === 0 ? <p className="h4l-note">UTC {awards.spinDate?.slice(5) ?? "今天"} 还没有抽奖记录。</p>
            : <>
              <Table label="今天实际发出">
                <thead><tr><Th>奖型</Th><Th align="right">发出</Th><Th align="right">真钱金额（USDT）</Th></tr></thead>
                <tbody>{awardRows.map(([asset, row]) => {
                  const kind = AWARD_ASSET[asset.toUpperCase()];
                  const money = row.realOutflowCount == null ? null : row.realOutflowCount > 0 ? row.amount : undefined;
                  return <Tr key={asset}>
                    <Td>{kind?.label ?? `其他奖励（${asset}）`}</Td>
                    <Td align="right"><span className="h4l-nowrap"><b className="h4-num">{row.count}</b> <span className="h4-dim">{asset.toUpperCase() === "COUPON" ? "张" : "笔"}</span></span></Td>
                    <Td align="right">{money ? <span className="h4l-nowrap"><b className={`h4-num ${flowClass(money)}`}>{amountText(money)}</b></span>
                      : <span className="h4-dim">{money === undefined ? kind?.noMoney ?? "不发真钱" : "—"}</span>}</Td>
                  </Tr>;
                })}</tbody>
              </Table>
              <p className="h4l-note">对照估算：每次抽奖估计发出 <b className="h4-num">{wheelEvUsdt == null ? "—" : amountText(wheelEvUsdt)}</b> USDT{h4Stats.wheelSpinsToday != null && <> · 今天抽奖 <b className="h4-num">{h4Stats.wheelSpinsToday}</b> 次</>}</p>
            </>}
        </Fold></div>}
      </Panel>
      {(() => {
        const killApprovalLock = h4ApprovalLockedReason(wheelGuardScope("kill"));
        const budgetApprovalLock = h4ApprovalLockedReason(wheelGuardScope("budget"));
        const pendingGuardRow = (key: typeof WHEEL_GUARD_TYPES[number]) =>
          h4Pending.find((row) => row.status === "pending" && row.obj === key
            && (row.operationCode === "h4_wheel_guard_create" || row.operationCode === "h4_wheel_guard_update"));
        const killPendingRow = pendingGuardRow("kill");
        const budgetPendingRow = pendingGuardRow("budget");
        const guardPending = (key: typeof WHEEL_GUARD_TYPES[number], row: typeof killPendingRow) => {
          if (!row) return null;
          const proposed = pendingGuardProposedText(key, row);
          return <div className="h4l-guard-pending">
            {pendingTag(GUARD_NAME[key])}
            {proposed && <span>拟设为 <b className="h4-num">{proposed}</b></span>}
            <span className="h4-dim">批准、驳回或撤回后才能改</span>
          </div>;
        };
        const killPending = guardPending("kill", killPendingRow);
        const budgetPending = guardPending("budget", budgetPendingRow);
        const createWheelGuard = canWheelWrite && creatableGuardTypes.length > 0
          ? conflictDraft.register(JSON.stringify(["openCreateWheelGuard:1"]), () => openCreateWheelGuard(creatableGuardTypes))
          : undefined;
        const createGuardFor = (key: typeof WHEEL_GUARD_TYPES[number]) => canWheelWrite && creatableGuardTypes.includes(key)
          ? conflictDraft.register(JSON.stringify(["openCreateWheelGuard:1", key]), () => openCreateWheelGuard([key], key))
          : undefined;
        const createKill = createGuardFor("kill");
        const createBudget = createGuardFor("budget");
        const missingGuardCount = WHEEL_GUARD_TYPES.filter((key) => !guards.some((guard) => guard.key === key)).length;
        const guardSub = missingGuardCount > 0 ? `已配置 ${guards.length} 条 · ${missingGuardCount} 项未配置` : `已配置 ${guards.length} 条`;
        const capExplain = cap
          ? "每天每档最多发几次由奖项表的「每日库存」决定，这一条只是历史记录，不能改。"
          : "每天每档最多发几次由奖项表的「每日库存」决定，不在护栏里单独配置。";
        return <Panel id="h4l-guards" title="资金护栏" icon={Wallet} tone="role-1" sub={guardSub}
          explain="护栏保护平台的钱：真钱奖要同时过开关、覆盖率和每日预算才发出，不过就改发 UVT 安慰奖，安慰奖发完则抽不了。调高预算、开启真钱奖要另一位超级管理员批准；调低、关闭立即生效。"
          actions={createWheelGuard ? <Button icon={<Plus size={14} aria-hidden />} disabledReason={overviewWriteBlock} onClick={createWheelGuard}>新建护栏</Button> : undefined}>
          {guards.length === 0 && !killPendingRow && !budgetPendingRow ? <BlockState state="empty" title="还没有护栏" detail={clauses("没有预算或开关时，真钱奖改发 UVT 安慰奖，安慰奖发完则抽不了")} /> : <div className="h4l-guards">
            {kill ? <GuardCard title={GUARD_NAME.kill} icon={<Power size={14} aria-hidden />} value={killState ? "开" : "关"} valueTone={killState ? "ok" : "danger"}
              sub={killState ? "抽中 USDT 按预算和覆盖率发真钱" : clauses("抽中 USDT 改发 UVT 安慰奖，安慰奖发完则抽不了")}
              explain="关掉后不再发真钱奖，抽中 USDT 改发 UVT 安慰奖。从关到开要另一位超级管理员批准。"
              action={canWheelWrite ? <Button size="sm" variant={killState ? "danger-outline" : undefined} disabledReason={overviewWriteBlock ?? killApprovalLock} onClick={conflictDraft.register(JSON.stringify(["openWheelKill:1"]), () => openWheelKill(kill))}>{killState ? "关闭" : "开启"}</Button> : undefined}>
              {killPending}
            </GuardCard>
              : <GuardCard title={GUARD_NAME.kill} icon={<Power size={14} aria-hidden />} value="未配置" valueTone="neutral"
                sub={clauses("没有开关时按关闭处理，真钱奖改发 UVT 安慰奖，安慰奖发完则抽不了")}
                explain="关掉后不再发真钱奖，抽中 USDT 改发 UVT 安慰奖。从关到开要另一位超级管理员批准。"
                action={canWheelWrite ? <Button size="sm" disabledReason={overviewWriteBlock ?? killApprovalLock} onClick={createKill}>配置开关</Button> : undefined}>
                {killPending}
              </GuardCard>}
            {budget ? <GuardCard title={GUARD_NAME.budget} icon={<Wallet size={14} aria-hidden />} value={<><span className="h4-num">{amountText(budgetNumber(text(budget.value, "")))}</span><small>USDT / 天</small></>}
              explain={<><p>每次抽中真钱奖前，今天已发的真钱加上这一次超过预算，就改发 UVT 安慰奖。调高预算，平台每天最多多付；调低，更多真钱奖改发 UVT。预算按美元记，真钱奖只有 USDT。</p><p>今天已发{USAGE_DAY}</p></>}
              action={canWheelWrite ? <Button size="sm" disabledReason={overviewWriteBlock ?? budgetApprovalLock} onClick={conflictDraft.register(JSON.stringify(["openWheelBudget:1"]), () => openWheelBudget(budget))}>调整</Button> : undefined}>
              <div className="h4l-usage">
                {budgetOverage === null && Number(budgetText) > 0 && <RatioBar label="今天已发占每日预算" quiet tone={budgetSpent ? "warn" : "role-1"} state={usedPayout === null ? wheelDailyUsageError ? "empty" : "loading" : "ready"}
                  value={usedPayout === null ? 0 : Number(usedPayout)} total={Number(budgetText)} valueText={`今天已发 ${usedPayout ?? "—"} USDT，预算 ${budgetText} USDT`} />}
                {/* 今天已发的金额在页头「今天已发真钱」，这里只写剩余或超出（DP-61） */}
                <span>{usedPayout === null ? <>今天已发 <span className="h4-dim">{wheelDailyUsageError ? "没读到" : "—"}</span></> : budgetLeft === null ? <>今天已发 <b className="h4-num">{amountText(usedPayout)}</b> USDT</> : <>{budgetSpent ? <span data-tone="warn">{budgetOverage !== null ? `已超出 ${amountText(budgetOverage)} USDT` : "预算已用完"}，真钱奖改发 UVT 安慰奖，安慰奖发完则抽不了</span> : <>还剩 <b className="h4-num">{amountText(budgetLeft)}</b> USDT</>}</>}</span>
              </div>
              {budgetPending}
            </GuardCard>
              : <GuardCard title={GUARD_NAME.budget} icon={<Wallet size={14} aria-hidden />} value="未配置" valueTone="neutral"
                sub={clauses("没有预算时真钱奖改发 UVT 安慰奖，安慰奖发完则抽不了")}
                explain={<><p>每次抽中真钱奖前，今天已发的真钱加上这一次超过预算，就改发 UVT 安慰奖。调高预算，平台每天最多多付；调低，更多真钱奖改发 UVT。预算按美元记，真钱奖只有 USDT。</p><p>今天已发{USAGE_DAY}</p></>}
                action={canWheelWrite ? <Button size="sm" disabledReason={overviewWriteBlock ?? budgetApprovalLock} onClick={createBudget}>配置预算</Button> : undefined}>
                {budgetPending}
              </GuardCard>}
            <GuardCard title={GUARD_NAME.cap} icon={<Ticket size={14} aria-hidden />} value={<small>按各档的每日库存</small>}
              sub={`${tiers.filter((tier) => numericValue(tier.dailyStock) > 0).length} 档限量，其余不限`}
              explain={capExplain} action={cap ? <StatusTag tone="neutral">历史只读</StatusTag> : undefined} />
            {guards.filter((guard) => !["budget", "kill", "cap"].includes(guard.key)).map((guard) => <GuardCard key={guard.key} title={text(guard.label)} icon={<Gift size={14} aria-hidden />} value={text(guard.value)} explain="这页不认识这项护栏，只显示，不提供修改。" />)}
          </div>}
        </Panel>;
      })()}
    </div>

    <Drawer open={!!contentEvent} onClose={() => setContentId(null)} title="App 上的文字" sub={contentEvent?.id}
      explain={`改一格保存一格，App 下次读取就用新内容，不用发布。开放活动、首次开启玩法前要填齐${requiredText}的${contentFieldsText(contentEvent?.appUsesAuthoredRewardName)}${optionalText ? `，${optionalText}可以不填` : ""}；已开放的活动照常进行，没填的格 App 用英文或原文${contentEvent?.appUsesAuthoredRewardName === undefined ? "，有玩法规则的活动奖项名没填时显示规则摘要" : ""}。`}>
      {contentEvent && <EventPreview canEdit={canModuleWrite} requiredLanguages={requiredLanguages} copyReadiness={contentEvent.copyReadiness} requiresAll={allLocalesRequired(contentEvent)} opened={contentEvent.state !== "upcoming"} rewardFromRule={rewardFromRule(contentEvent)} authored={contentEvent.appUsesAuthoredRewardName} appNames={contentEvent.appRewardNames} lockedReason={overviewWriteBlock ?? h4ApprovalLockedReason(hiEventScope(contentEvent.id))}
        names={Object.fromEntries((["zh", "en", "vi"] as const).map((locale) => [locale, { name: localizedValue(contentEvent.id, "name", locale), description: localizedValue(contentEvent.id, "description", locale), rewardName: localizedValue(contentEvent.id, "rewardName", locale) }])) as Record<LocaleCode, Record<"name" | "description" | "rewardName", string>>}
        original={{ name: text(contentEvent.name, ""), description: text(contentEvent.description, ""), rewardName: text(contentEvent.rewardName, "") }}
        onEdit={(field, locale) => registerLocalized(contentEvent, field, locale)} />}
    </Drawer>
    </>}
  </div>;
}

"use client";

/**
 * 新人礼与邀请奖励（H8）。首屏回答：奖励开着没有、新人和邀请人每位实际拿多少（基础额 × 运营阶段设置的当月加成）、
 * 有多少注册在等结算、是系统自动发还是要手动结算、改哪一项会让平台多付钱。
 * 调高金额、启用、改成「符合资格就直接发」、开启自动结算提交审批，另一位超级管理员批准后生效；反方向确认后立即保存。
 * 自动结算开着时，新人礼和邀请奖励各按自己的到账时效（0–72 小时，0 是注册后立即尝试）发，没发成的由约 10 分钟一轮的任务处理，仍要符合条件（B214、B225）。
 * 两笔分开结：结算记录每行标这一次发了哪几笔。首购解冻开关在 K1 改，这页只读。
 * 手动的两种结算都只提交审批，另一位超级管理员批准后才发，不受到账时效限制。结果未知保存完整原请求和确认事实，恢复不依赖概览。
 */
import { useListSize } from "@/app/components/rd/use-list-size";
import { permName } from "@/lib/admin/rbac-labels";
import { useFReconfirmations } from "@/lib/admin/f-reconfirmation";
import { fetchA2Overview } from "@/lib/admin/a2-client";
import { aApprovalPermissionText } from "@/lib/admin/a-approval-names";
import { useBDomainDashboard } from "@/lib/admin/b-client";
import { B_DASHBOARD_READ_AUTHORITIES } from "@/lib/admin/shell-authorities";
import { fProposalEndText } from "@/app/components/domain-views/f-tabs/f-release";
import { useHConflictDraft } from "@/lib/admin/use-h-conflict-draft";
import { HApprovalRequired } from "@/lib/admin/h-approval-required";
import { isHGrowthReadConflict } from "@/lib/admin/h-write-conflict";
import { useReach } from "@/lib/nav/use-reach";
import { businessListTime, businessZone, formatBusinessTimeCompact, businessClock } from "@/lib/admin/business-time";

import { Fragment, useCallback, useEffect, useReducer, useRef, useState, type ReactNode, useMemo } from "react";
import Link from "next/link";
import { ArrowLeftRight, Check, CircleAlert, Clock3, Gift, Hourglass, ListChecks, Lock, LockOpen, PauseCircle, Power, Route, ShieldAlert, SlidersHorizontal, UserPlus, Users, RefreshCw } from "lucide-react";
import {
  AdminIdentityCell, BlockState, Button, Change, Conclusion, ConfigList, ConfigRow, DiffField, Explain, Fact, Facts, Field, Input,
  IrreversibleTag, KeepText, ListBand, Notice, NumberInput, PageHeader, Panel, ReleaseModal, Segments, Select, Stat, StatBand, StatusTag, Table, TableMessage, Td, Th, Tr,
  ListTime,
  type StateTone,
} from "@/app/components/rd";
import {
  fetchH8ReferralRewards,
  fetchH8SettlementEligibility,
  H8_REWARD_DELAY_LABELS,
  H8_REWARD_DELAY_PATTERN,
  h8EffectiveRewardReference,
  h8HistoricalGiftSettlementNo,
  h8RewardParamAmplifies,
  h8RewardParamValid,
  h8SnapshotDelayHours,
  parseH8StoredSettlementEligibility,
  type H8ReferralRewardOverview,
  type H8RewardSnapshot,
  type H8SettlementEligibility,
  type H8SettlementEligibilitySnapshot,
} from "@/lib/admin/h-client";
import type { ActionConfirmReq, HCtx } from "./types";
import { hApprovalReconfirm } from "./h-approval-reconfirm";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { findHighOp } from "@/lib/admin/high-ops-registry";
import { isRetryExpired, RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { roleLabel } from "@/lib/nav/console-nav";
import { hasPendingH8Policy, canRetryH8RewardCommand, createH8RewardCommand, h8Recovery, unresolvedH8Policy, pendingH8RewardCommands, queryH8RewardCommand, releaseRejectedH8RewardCommand, requireH8Actor, sendH8RewardCommand, type H8RewardCommand } from "@/lib/admin/h8-reward-mutation";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { withdrawalApprovalDisabledReason } from "@/lib/admin/withdrawal-config-approval";
import { OperationConfirmModal, type BusinessFormValue } from "../design-kit";
import { fConfirmRecovery } from "../f-tabs/f-recovery-state";
import { Amount, amountParts, amountText, countText, decimalsOf, expiredTag, H8RecoveryNotice, H8SavedUnreadNotice, multiplierText, pendingTag, RewardFlow, unknownTag, type H8RecoveryRow } from "./h8-reward-parts";

const PARAMS = [
  { key: "newcomer.usdt", label: "新人 USDT", unit: "USDT", kind: "number", max: 50, step: 0.000001 },
  { key: "newcomer.nex", label: "新人 UVT", unit: "UVT", kind: "number", max: 500, step: 0.000001 },
  { key: "newcomer.lockMode", label: "新人礼发放模式", unit: "", kind: "select", options: ["risk_bucket", "direct"] },
  { key: "inviter.nex", label: "邀请人 UVT", unit: "UVT", kind: "number", max: 249_999_999.75, step: 0.000001 },
] as const;

const LOCK_MODE_LABELS: Record<string, string> = {
  risk_bucket: "先过风险检查再发",
  direct: "符合资格就直接发",
};
const ENABLED_PARAM = { key: "enabled", label: "邀请奖励", unit: "", kind: "select", options: ["已停用", "已启用"] } as const;
const AUTO_SETTLE_PARAM = { key: "autoSettle.enabled", label: "自动结算", unit: "", kind: "select" } as const;
const DELAY_PARAMS = [
  { key: "newcomer.delayHours", label: H8_REWARD_DELAY_LABELS["newcomer.delayHours"], unit: "小时", kind: "delay" },
  { key: "inviter.delayHours", label: H8_REWARD_DELAY_LABELS["inviter.delayHours"], unit: "小时", kind: "delay" },
] as const;
const ENABLED_LABELS: Record<string, string> = { false: "已停用", true: "已启用" };
/** 到账时效填错时的话：输入框下和按钮提示是同一句（DT-12），范围写全（VS-103）。 */
const DELAY_FORMAT = "请输入 0–72 的整数小时。";
const AUTO_SETTLE_LABELS: Record<string, string> = { false: "关", true: "开" };
const POLICY_PARAMS = [ENABLED_PARAM, AUTO_SETTLE_PARAM, ...PARAMS, ...DELAY_PARAMS] as const;
type H8Param = (typeof POLICY_PARAMS)[number];
type AmountParam = Extract<H8Param, { kind: "number" }>;
const isSwitchParam = (param: H8Param) => param.key === "enabled" || param.key === "autoSettle.enabled";

const AMOUNT_PARAMS = PARAMS.filter((param): param is AmountParam => param.kind === "number");
const MODE_PARAM = PARAMS[2];
/** 卡头：谁拿、拿哪种币。 */
const WHO: Record<string, { who: string; per: string; icon: typeof Gift }> = {
  "newcomer.usdt": { who: "新人", per: "每位新人", icon: Gift },
  "newcomer.nex": { who: "新人", per: "每位新人", icon: Gift },
  "inviter.nex": { who: "邀请人", per: "每位邀请人", icon: Users },
};
const APPROVER = "另一位超级管理员";
const MODE_HELP: Record<string, string> = {
  risk_bucket: "命中待复核风险的新人先不发；账户或账户组被标记或冻结的、在「异常套利与刷量排查」被拦截新人礼的也不发。",
  direct: "只跳过待复核风险这一层；账户或账户组被标记或冻结的、在「异常套利与刷量排查」被拦截新人礼的照样不发。",
};
/** 带菜单名的这一段整段换行，不在名字中间断开，也不把「的。」甩到下一行。 */
const K2_NAME = ["账户或账户组被标记、冻结的，", "账户或账户组被标记或冻结的、", "在「异常套利与刷量排查」被拦截新人礼的。", "在「异常套利与刷量排查」被拦截新人礼的"];
// 发放方式说明的末句接在菜单名后面：菜单名和末句各自整段换行，末行不剩「不发。」两个字。
const MODE_KEEP = ["账户或账户组被标记或冻结的、", "在「异常套利与刷量排查」", "被拦截新人礼的也不发。", "被拦截新人礼的照样不发。"];
const modeHelp = (mode: string | undefined) => mode && MODE_HELP[mode] ? <KeepText text={MODE_HELP[mode]} phrases={MODE_KEEP} /> : undefined;

/** 指定新人的结算条件（e6d5bdca 资格读取）：一句结论 + 批准后会怎样。读到的空值写未知，不推断。 */
type EligibilityRead = { id: number; state: "loading" } | { id: number; state: "ready"; data: H8SettlementEligibility } | { id: number; state: "error"; message: string };
type H8ConfirmReq = ActionConfirmReq & {
  commandKey?: string;
  checksDelayCoverage?: boolean;
  reopenedAfterSettlementConflict?: boolean;
  getSettlementBlockReason?: () => string | undefined;
  getSettlementCoverage?: () => { lead: string; check: string };
};
type SettlementOriginal = Extract<NonNullable<H8RewardCommand["original"]>, { kind: "settlement" }>;
const SETTLEMENT_INTERVAL_AMOUNT = "按各人生效区间的金额";
const PREVIOUS_GIFT_RELEASE_SUMMARY = "仅解冻原礼包，不发新奖励";
const GIFT_RELEASE_AMOUNT = "按原礼包冻结记录里的金额解冻";

function readSettlementEligibility(id: number | undefined, read: EligibilityRead | null, draft?: H8SettlementEligibility) {
  if (draft && draft.invitedUserId === id) return draft;
  if (read?.state === "ready" && read.id === id && read.data.invitedUserId === id) return read.data;
}

const ELIGIBILITY_REASON: Record<string, { tone: StateTone; tag: string; text: string }> = {
  ELIGIBLE: { tone: "ok", tag: "现在能结", text: "符合结算条件" },
  ALREADY_SETTLED_GIFT_RELEASABLE: { tone: "done", tag: "已结算", text: "礼包还冻结，已有首笔实付订单" },
  ALREADY_SETTLED: { tone: "done", tag: "已结算", text: "已结算过，不会再发一份" },
  DISABLED: { tone: "warn", tag: "不能结", text: "奖励已停用" },
  NOT_CONFIGURED: { tone: "warn", tag: "不能结", text: "三项奖励金额都是 0" },
  USER_NOT_FOUND: { tone: "warn", tag: "不能结", text: "查不到这个系统编号" },
  USER_NOT_ACTIVE: { tone: "warn", tag: "不能结", text: "账户不在正常状态" },
  REGISTERED_BEFORE_EFFECTIVE_AT: { tone: "warn", tag: "不能结", text: "注册早于生效时间" },
  WALLET_MISSING: { tone: "warn", tag: "不能结", text: "还没有钱包" },
  RISK_BLOCKED: { tone: "warn", tag: "不能结", text: "被风控拦下" },
  NOT_ELIGIBLE: { tone: "warn", tag: "不能结", text: "现在不符合结算条件" },
};
function settlementSettingsBlock(snapshot: H8RewardSnapshot, value?: H8SettlementEligibilitySnapshot) {
  if (!value) return;
  if (value.reason === "DISABLED") return "奖励已停用，请刷新页面后再确认。";
  if (Date.parse(value.effectiveAt) !== Date.parse(snapshot.effectiveAt)) return "奖励设置已变化，请刷新页面后再确认。";
}

type SettlementEligibility = ReturnType<typeof parseH8StoredSettlementEligibility>;
const hasSettlementLegs = (value: SettlementEligibility): value is H8SettlementEligibility => "legsToSettle" in value;

/** 这位新人两笔各结到哪一步：还剩哪几笔能结、哪一笔已经结过（B225 §4 预读，批准时再核对）。 */
function legsText(value: H8SettlementEligibility, reason: string) {
  const left = value.legsToSettle;
  if (left.length === 2) return "新人礼和邀请奖励都还没结";
  // 行前已有「现在能结」标签，这里不再说「能结」（F19）。
  if (left[0] === "NEWCOMER") return value.inviterSettled === false ? "这次只结新人礼，邀请奖励不能结" : `只剩新人礼，${value.inviterSettled === null ? "当前没有有效邀请人" : "邀请奖励已结过"}`;
  if (left[0] === "INVITER") return value.newcomerSettled ? "只剩邀请奖励，新人礼已结过" : "这次只结邀请奖励，新人礼不能结";
  // 一笔都不剩：按各笔的已结事实写，没有已结事实的那一笔是不适用，不写成结过（B225 §4、代码审查 F06）。
  const done = value.newcomerSettled && value.inviterSettled ? "两笔都结过"
    : `${value.newcomerSettled ? "新人礼已结过" : "新人礼不用结"}，${value.inviterSettled === null ? "当前没有有效邀请人" : value.inviterSettled ? "邀请奖励已结过" : "邀请奖励不用结"}`;
  return reason === "ALREADY_SETTLED_GIFT_RELEASABLE" ? `${done}；礼包冻结中，已有首笔实付订单` : `${done}，不会再发`;
}

function eligibilityView(snapshot: H8RewardSnapshot, value: SettlementEligibility) {
  const settingsBlock = settlementSettingsBlock(snapshot, value);
  if (settingsBlock) return { tone: "warn" as const, tag: "不能结", text: settingsBlock, outcome: "刷新设置后再确认" };
  const reason = value.releasePossible ? "ALREADY_SETTLED_GIFT_RELEASABLE" : value.reason;
  const known = ELIGIBILITY_REASON[reason] ?? { tone: "neutral" as const, tag: "没认出", text: "系统给的原因这页认不出" };
  const legs = hasSettlementLegs(value) ? value : undefined;
  const text = reason === "REGISTERED_BEFORE_EFFECTIVE_AT" && value.registeredAt === null ? "注册时间没有记录"
    : legs && (reason === "ELIGIBLE" || reason === "ALREADY_SETTLED" || reason === "ALREADY_SETTLED_GIFT_RELEASABLE") ? legsText(legs, reason) : known.text;
  const requested = legs ? legs.legsToSettle.map(leg => LEG_NAME[leg]).join("和") : "原申请里的奖励";
  // 指定新人按剩下的笔写（复核表 A）；旧资格没有分笔事实时沿用原句。
  const outcome = reason === "ELIGIBLE" ? legs && legs.legsToSettle.length > 0
    ? `${legs.legsToSettle.length === 2 ? "目前两笔都可结。批准时会逐笔重查" : `目前可结${LEG_NAME[legs.legsToSettle[0]]}。批准时会重查`}，只结当时仍符合条件、还没结的奖励。`
    : `批准时按那时的情况再核对，符合才发${requested}${value.willFreeze ? value.firstPaidOrder ? "，新人礼先冻结；已有首笔实付订单，满足原解冻条件就直接解冻" : "，新人礼先冻结，首笔实付订单后满足原解冻条件才解冻" : ""}`
    : reason === "ALREADY_SETTLED_GIFT_RELEASABLE" ? "不发新的；批准时再核对，符合解冻条件才解冻原礼包"
      : reason === "ALREADY_SETTLED" ? "不会再发" : "批准执行时仍不符合就不发";
  return { ...known, text, outcome };
}

function settlementEligibilityBlock(snapshot: H8RewardSnapshot, value?: H8SettlementEligibility) {
  return settlementSettingsBlock(snapshot, value)
    ?? (value && !value.eligible && !value.releasePossible ? eligibilityView(snapshot, value).text : undefined);
}

function storedSettlementEligibility(original: SettlementOriginal) {
  if (original.confirmedEligibility == null) return original.confirmedEligibility;
  try {
    const eligibility = parseH8StoredSettlementEligibility(original.confirmedEligibility);
    if (eligibility.invitedUserId === original.invitedUserId) return eligibility;
  } catch { /* A missing display snapshot does not invalidate the replay body. */ }
}

function settlementAmounts(snapshot: H8RewardSnapshot, eligibility: SettlementEligibility | null | undefined, targeted: boolean, originalSummary?: string) {
  const settingsBlock = settlementSettingsBlock(snapshot, eligibility ?? undefined);
  const releaseOnly = !settingsBlock && (eligibility?.releasePossible === true
    || originalSummary?.split(" · ").includes(PREVIOUS_GIFT_RELEASE_SUMMARY) === true);
  if (releaseOnly) {
    return { releaseOnly, inviterZero: false, newcomer: GIFT_RELEASE_AMOUNT, inviter: "不发", summary: `${PREVIOUS_GIFT_RELEASE_SUMMARY} · ${GIFT_RELEASE_AMOUNT}` };
  }
  if (!targeted) {
    return { releaseOnly, inviterZero: false, newcomer: SETTLEMENT_INTERVAL_AMOUNT, inviter: `${SETTLEMENT_INTERVAL_AMOUNT}，没有有效邀请人的不发`, summary: SETTLEMENT_INTERVAL_AMOUNT };
  }
  if (settingsBlock || !eligibility || !hasSettlementLegs(eligibility)) {
    return { releaseOnly, inviterZero: false, newcomer: "待核对", inviter: "待核对", summary: "批准时核对剩余奖励及金额" };
  }
  const paysNewcomer = eligibility.legsToSettle.includes("NEWCOMER");
  const paysInviter = eligibility.legsToSettle.includes("INVITER");
  const currentPolicy = eligibility.registeredAt && Date.parse(eligibility.registeredAt) >= Date.parse(snapshot.effectiveAt);
  const rewards = snapshot.effectiveRewards;
  const uvtDecimals = decimalsOf(rewards["newcomer.nex"], rewards["inviter.nex"]);
  const newcomer = currentPolicy
    ? `${amountText(rewards["newcomer.usdt"], decimalsOf(rewards["newcomer.usdt"]))} USDT + ${amountText(rewards["newcomer.nex"], uvtDecimals)} UVT`
    : SETTLEMENT_INTERVAL_AMOUNT;
  const inviter = currentPolicy ? `${amountText(rewards["inviter.nex"], uvtDecimals)} UVT` : SETTLEMENT_INTERVAL_AMOUNT;
  const summary = [paysNewcomer ? `新人礼 ${newcomer}` : "", paysInviter ? `邀请奖励 ${inviter}` : ""].filter(Boolean).join(" · ");
  // summary 进审批单 afterValue，原样不动；下面几项只给确认框看：没在这次结的那一笔写清是结过了还是当前没有有效邀请人（null 也可能是邀请人现在无效）。
  // inviterZero：这次结邀请奖励且金额是 0 时只记结算、不进钱包；按生效区间结时金额这里不知道，是 null（B225 §4）。
  return { releaseOnly,
    inviterZero: paysInviter ? currentPolicy ? Number(rewards["inviter.nex"]) === 0 : null : false,
    newcomer: paysNewcomer ? newcomer : eligibility.newcomerSettled ? "已结过，这次不发" : "这次不发",
    inviter: paysInviter ? inviter : eligibility.inviterSettled === null ? "当前没有有效邀请人，不发" : eligibility.inviterSettled ? "已结过，这次不发" : "这次不发",
    summary: summary || "暂无可结算的奖励" };
}
const yesNo = (value: boolean | null, yes: string, no: string, unknown = "未知") => value === null ? unknown : value ? yes : no;
function EligibilityDetail({ value, original }: { value: H8SettlementEligibilitySnapshot; original?: boolean }) {
  return <>
    <p>注册 {value.registeredAt ? formatBusinessTimeCompact(value.registeredAt, "—") : "时间未知"}（{businessZone().label}）</p>
    <p>生效时间 {formatBusinessTimeCompact(value.effectiveAt, "—")}</p>
    <p>钱包{yesNo(value.walletPresent, "已开", "没有")} · 风控{yesNo(value.riskBlocked, "拦下了", "没拦")} · {yesNo(value.settled, "已结算", "没结算", "结算未知")}</p>
    <p>新人礼{yesNo(value.freezeGift, "会先冻结", "不冻结")} · 冻结中 {value.frozenGiftCount === null ? "未知" : `${value.frozenGiftCount} 份`} · 首笔实付{yesNo(value.firstPaidOrder, "有", "没有")}</p>
    <p>{original ? "这是提交时核对的情况，批准执行时再核对。" : "这是现在的情况，批准执行时再核对。"}</p>
  </>;
}

/** 参数的显示名（标题、提醒里用）。 */
const paramTitle = (param: H8Param) => param.key === "enabled" ? "奖励开关" : param.key === "autoSettle.enabled" ? param.label
  : param.key === "newcomer.lockMode" ? "新人礼发放方式" : param.kind === "delay" ? param.label : `${param.label} 基础额`;
/** 到账时效一律带「预计」（copy-rules、B225 §7）：0 是注册后立即尝试，N 是注册满 N 小时后。 */
const delayText = (hours: string | number) => Number(hours) === 0 ? "预计注册后立即尝试发放" : `预计注册满 ${hours} 小时后发`;
/** 自动结算关着或奖励停用时到时不会自动发，只写参数本身，另起弱文字说原因（视觉 F3、复核 R01）。 */
const delayParamText = (hours: string | number) => Number(hours) === 0 ? "注册后立即" : `注册满 ${hours} 小时`;
/** 时效行写的是可结算的时点，零额邀请也适用，用「结算」（复核同类位置表）；时效预告照 copy-rules 带「预计」。 */
const delaySettleText = (hours: string | number) => Number(hours) === 0 ? "预计注册后立即尝试结算" : `预计注册满 ${hours} 小时后可结算`;
/** 开启自动结算框和首屏按现行金额分笔写新注册的时效（复核表 F）；round 是否写约 10 分钟一轮的任务。 */
function legForecast(rewards: Record<string, string | number>, delays: readonly (string | number)[], round: boolean) {
  const rounds = "等满时效的未结奖励由约 10 分钟一轮的任务处理。";
  const newcomerPaid = Number(rewards["newcomer.usdt"]) > 0 || Number(rewards["newcomer.nex"]) > 0;
  const inviterPaid = Number(rewards["inviter.nex"]) > 0;
  if (newcomerPaid && inviterPaid) return `符合条件的新人礼${delayText(delays[0])}；有有效邀请人且这笔也符合条件的，邀请奖励${delayText(delays[1])}。${rounds}`;
  if (!newcomerPaid) return `新人礼现行金额是 0，新注册的没有这一笔；有有效邀请人且符合条件的，邀请奖励${delayText(delays[1])}。${round ? rounds : ""}`;
  return `符合条件的新人礼${delayText(delays[0])}；有有效邀请人且符合条件的，零额邀请奖励${Number(delays[1]) === 0 ? "预计注册后立即尝试结算" : `预计注册满 ${delays[1]} 小时后结算`}，只记结算，不发钱。${round ? rounds : ""}`;
}
const LEG_NAME = { NEWCOMER: "新人礼", INVITER: "邀请奖励" } as const;
const QUEUE_UNREAD = "审批队列没有完整读到，请重试后再调整。";
const ELIGIBILITY_UNREAD = "没读到这位新人现在能不能结，重试读到后再结算";

export default function H8ReferralRewards({ ctx }: { ctx: HCtx }) {
  const reach = useReach();
  const session = useAdminAuth((state) => state.session);
  const isSuperadmin = session?.role === "superadmin";
  const canWrite = isSuperadmin || !!session?.authorities.includes("growth_h8_write");
  const canSettle = isSuperadmin || !!session?.authorities.includes("growth_h8_settle");
  const drafts = useFReconfirmations("H8");
  const approvalQueue = useRef<{ owner?: number; pending: boolean; manualSettlementPending?: boolean; error?: string }>({ pending: false });
  const [data, setData] = useState<H8ReferralRewardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invitedUserIdInput, setInvitedUserIdInput] = useState("");
  const [mc, setMc] = useState<H8ConfirmReq | null>(null);
  const canReadCoverage = B_DASHBOARD_READ_AUTHORITIES.every(authority => session?.authorities.includes(authority));
  const funding = useBDomainDashboard(!!mc?.checksDelayCoverage && canReadCoverage);
  const ledger = funding.ledger;
  const delayCoverage = funding.hasData && !funding.loading && !funding.error && ledger.valuationReliable
    && ledger.coverageRatio > 0 && ledger.redlinePct > 0 ? {
      coverageRatio: ledger.coverageRatio,
      redlinePct: ledger.redlinePct,
      redlineBreached: ledger.redlineBreached || ledger.coverageRatio < ledger.redlinePct,
    } : undefined;
  const loadGeneration = useRef(0);
  const [, changed] = useReducer((value: number) => value + 1, 0);
  const [readReady, setReadReady] = useState(false);
  const [savedUnread, setSavedUnread] = useState<{ param: H8Param; value: string } | null>(null);
  /** 被「别人先改过」拒绝后已重读：留一条提醒写清现在的值和这次要改的值。只决定显示。 */
  const [stale, setStale] = useState<{ param?: H8Param; value?: string } | null>(null);
  const [releasing, setReleasing] = useState<H8RewardCommand | null>(null);
  const [eligibility, setEligibility] = useState<EligibilityRead | null>(null);
  const [eligibilityRetry, setEligibilityRetry] = useState(0);
  const eligibilityGeneration = useRef(0);
  const conflictSettlementTarget = useRef<number | undefined>(undefined);
  // 点「重试」后按钮随读取卸下，焦点交给结论这一行（OP-46、ST-56）。
  const eligibilityLine = useRef<HTMLParagraphElement>(null);
  const settleEligibilityLine = useRef<HTMLSpanElement>(null);
  const eligibilityRef = useRef(eligibility);
  eligibilityRef.current = eligibility;
  const readTargetEligibility = useCallback(async (id: number) => {
    const request = ++eligibilityGeneration.current;
    setEligibility({ id, state: "loading" });
    try {
      const value = await fetchH8SettlementEligibility(id);
      if (request === eligibilityGeneration.current) setEligibility({ id, state: "ready", data: value });
    } catch (cause) {
      if (request === eligibilityGeneration.current) setEligibility({ id, state: "error", message: displayAdminReadError(cause) });
    }
  }, []);
  useEffect(() => {
    const raw = invitedUserIdInput.trim();
    const id = Number(raw);
    if (!canSettle || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(id)) { setEligibility(null); return; }
    const timer = window.setTimeout(() => void readTargetEligibility(id), 400);
    return () => { eligibilityGeneration.current += 1; window.clearTimeout(timer); };
  }, [invitedUserIdInput, canSettle, eligibilityRetry, readTargetEligibility]);
  const conflictDraft = useHConflictDraft(readReady && !loading && !error);
  const openConfirm = (req: H8ConfirmReq | null) => setMc(req ? conflictDraft.action(req) : null);
  useEffect(() => {
    setMc(current => current?.commandKey && drafts.some(row => row.commandKey === current.commandKey) ? null : current);
  }, [drafts.length]);
  const confirmation = useRef(mc);
  confirmation.current = mc;
  const currentRead = useRef({ data, ready: readReady });
  const readAt = useMemo(() => (data ? Date.now() : 0), [data]);
  currentRead.current = { data, ready: readReady && !loading };

  const rewardSize = useListSize(20);
  const load = useCallback(async (cursor = "", append = false, keepSaved = false) => {
    if (append && !currentRead.current.ready) return false;
    const request = ++loadGeneration.current;
    if (append) setLoadingMore(true);
    else { currentRead.current.ready = false; setLoading(true); setReadReady(false); }
    try {
      const actor = useAdminAuth.getState().session;
      const [next, queue] = await Promise.all([
        fetchH8ReferralRewards(cursor, rewardSize.pageSize),
        !append && actor?.authorities.includes("platform_a2_read")
          ? fetchA2Overview({}, true).then(value => ({ value }), error => ({ error: displayAdminReadError(error) })) : null,
      ]);
      if (request !== loadGeneration.current || actor?.adminId !== useAdminAuth.getState().session?.adminId) return false;
      if (!append) {
        // Finish the same-target read before the conflict draft can reopen on the new overview.
        const target = conflictSettlementTarget.current;
        if (target !== undefined) {
          await readTargetEligibility(target);
          if (request !== loadGeneration.current || actor?.adminId !== useAdminAuth.getState().session?.adminId) return false;
        }
        const observed = queue && "value" in queue ? queue.value : undefined;
        const error = queue && "error" in queue ? queue.error : !observed ? "当前账号读不到审批队列。"
          : observed.operationQueueInvalidCount ? "审批队列返回不完整。" : undefined;
        const prior = approvalQueue.current;
        const pending = !!observed?.operationQueue.some(row => row.status === "pending" && row.operationCode === "h8_reward_param_change")
          || (!!error && prior.owner === actor?.adminId && prior.pending);
        // Both settlement operations use the same server-defined H/referral_settlement_batch/pending lock.
        const hasManualSettlement = observed?.operationQueue.some(row => row.status === "pending"
          && (row.operationCode === "h8_referral_settlement" || row.operationCode === "h8_referral_settlement_user"));
        const manualSettlementPending = hasManualSettlement === true ? true : error ? undefined : false;
        approvalQueue.current = { owner: actor?.adminId, error, pending, manualSettlementPending };
      }
      setData((current) => append && current ? {
        ...next,
        recentSettlements: [...current.recentSettlements, ...next.recentSettlements],
      } : next);
      setError(null);
      setReadReady(true);
      setSavedUnread(null);
      const adminId = useAdminAuth.getState().session?.adminId;
      if (adminId) {
        await Promise.allSettled(pendingH8RewardCommands(adminId).filter(r => r.kind !== "direct").map(queryH8RewardCommand));
        if (request === loadGeneration.current) changed();
      }
      return true;
    } catch (cause) {
      if (request !== loadGeneration.current) return false;
      if (!append) { setReadReady(false); if (!keepSaved) setData(null); }
      if (!keepSaved) setError(displayAdminReadError(cause));
      return false;
    } finally {
      if (request === loadGeneration.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [readTargetEligibility, rewardSize.pageSize]);

  useEffect(() => {
    void load();
    return () => { loadGeneration.current += 1; };
  }, [load]);

  const commands = session ? pendingH8RewardCommands(session.adminId) : [];
  const policyUnknown = session ? unresolvedH8Policy(session.adminId) : undefined;
  const policyBlocked = policyUnknown ? isRetryExpired(policyUnknown) ? RETRY_EXPIRED_TEXT : "奖励配置有原操作结果未知，请先查询原操作。" : undefined;
  const queue = approvalQueue.current;
  const queueError = queue.owner === session?.adminId ? queue.error : undefined;
  const pendingPolicy = queue.owner === session?.adminId && queue.pending || hasPendingH8Policy(commands);
  const tightenWarning = pendingPolicy ? "这次收紧会让待批的放宽单失效。"
    : queueError ? "审批列表暂时没加载出来，可能有待批的放宽单，有的话会失效。" : undefined;
  const settlementBlocked = commands.find(record => record.kind === "settlement");
  const queuedManualSettlement = queue.owner === session?.adminId ? queue.manualSettlementPending : undefined;
  // Confirmation copy can distinguish a pending ticket from an unresolved original or unreadable queue.
  const pendingManualSettlement = settlementBlocked?.ticket?.status === "pending" || queuedManualSettlement === true
    ? true : settlementBlocked && !settlementBlocked.ticket ? undefined : queuedManualSettlement;
  const settlementPermission = !!session?.authorities.some(code => code === "platform_a2_proposal_create" || code === "platform_a2_write");
  const settleWriteBlock = settlementBlocked ? isRetryExpired(settlementBlocked) ? RETRY_EXPIRED_TEXT : "有一笔结算原操作结果未知，请先查询原操作。"
    : !settlementPermission ? "当前账号没有提交审批的权限。" : undefined;
  const freshBlocked = !readReady || loading ? displayAdminError(new Error("H8_OVERVIEW_REQUIRED")) : undefined;

  const finishCommand = async (record: H8RewardCommand, { ticket, unchanged }: Awaited<ReturnType<typeof sendH8RewardCommand>>) => {
    setMc(current => current?.commandKey === record.commandKey ? null : current);
    currentRead.current.ready = false;
    setReadReady(false);
    changed();
    const original = record.original;
    if (unchanged) {
      await load();
      ctx.toast("和现在一样，没有改动");
    } else if (original?.kind === "direct") {
      const param = POLICY_PARAMS.find(p => p.key === original.paramKey)!;
      setSavedUnread({ param, value: original.value });
      if (await load("", false, true)) ctx.toast(param.key === "enabled" ? "邀请奖励已停用"
        : param.key === "autoSettle.enabled" ? "已关闭自动结算"
          : param.kind === "delay" ? `${param.label}已改为${delayParamText(original.value)}`
            : `${param.label} 已更新为 ${valueText(param, original.value)}`);
    } else {
      await load();
      if (ticket) ctx.toast(ticket.status === "pending" ? "已提交，等待审批后执行" : fProposalEndText(ticket.status));
    }
  };
  const sendCommand = async (record: H8RewardCommand, recovering: boolean, reopenTarget = false) => {
    const request = confirmation.current;
    if (request && !recovering) request.commandKey = record.commandKey;
    try {
      const latestQueue = approvalQueue.current;
      const knownPending = latestQueue.owner === record.adminId
        && (latestQueue.pending || hasPendingH8Policy(pendingH8RewardCommands(record.adminId)));
      if (!recovering && record.kind === "param-approval" && (latestQueue.owner !== record.adminId || latestQueue.error)) throw new Error(QUEUE_UNREAD);
      const result = await sendH8RewardCommand(record, recovering, knownPending);
      // 重建后提交成功，「没有保存」的提示随之清掉（同 H3、H5）。
      setStale(null);
      await finishCommand(record, result);
    } catch (error) {
      changed();
      // A resolved recovery must not retain a closure that can dispatch the old request.
      if (!recovering && isHGrowthReadConflict(error)) setStale({ param: POLICY_PARAMS.find(p => p.key === record.paramKey), value: record.value });
      if (!recovering && isHGrowthReadConflict(error) || recovering && !pendingH8RewardCommands(record.adminId).some(r => r.commandKey === record.commandKey)) {
        // 框要关了：冲突有页面上的「已被别人改过」提示；原操作已有结论的，这里提示一次。
        if (!isHGrowthReadConflict(error)) ctx.toast(displayAdminError(error));
        if (reopenTarget && record.original?.kind === "settlement") {
          conflictSettlementTarget.current = record.original.invitedUserId;
        }
        setMc(current => current?.commandKey === record.commandKey ? null : current);
        currentRead.current.ready = false;
        setReadReady(false);
        await load();
      }
      throw error;
    }
  };
  const queryCommand = async (record: H8RewardCommand) => {
    try {
      if (record.kind === "direct") {
        requireH8Actor(record.adminId);
        await h8Recovery.query(record, async () => { await load(); return { conclusion: "unknown" }; });
        return false;
      }
      const ticket = await queryH8RewardCommand(record);
      if (!ticket) return false;
      await finishCommand(record, { ticket, unchanged: false });
      return true;
    } finally { changed(); }
  };
  const editParam = (param: H8Param, fixedValue?: string, recovered?: H8RewardCommand, draft?: H8RewardCommand) => {
    if (!session || !recovered && policyBlocked) return;
    if (fixedValue !== undefined) fixedValue = conflictDraft.intent ?? fixedValue;
    // 冲突后重建打开时留着「已被别人改过」的提示，普通打开才清掉。
    if (conflictDraft.business === undefined && conflictDraft.intent === undefined) setStale(null);
    const pending = recovered;
    if (pending && !pending.original) {
      void queryCommand(pending).catch(cause => ctx.toast(displayAdminError(cause)));
      return;
    }
    const snapshot = pending?.original?.overview ?? data;
    if (!snapshot || !pending && (!readReady || !canWrite)) return;
    const original = pending?.original;
    const isEnabled = param.key === "enabled";
    const autoSettle = param.key === "autoSettle.enabled";
    const toggle = isSwitchParam(param);
    const numeric = param.kind === "number";
    const delay = param.kind === "delay";
    const rawCurrent = String(snapshot.params[param.key]);
    if (!pending && fixedValue !== undefined && fixedValue === rawCurrent) { setStale(null); ctx.toast(conflictDraft.intent !== undefined ? "别人已经改成这个状态，不用再提交" : "和现在一样"); return; }
    const current = toggle
      ? valueText(param, rawCurrent)
      : param.kind === "select" ? LOCK_MODE_LABELS[rawCurrent] ?? LOCK_MODE_LABELS.risk_bucket : rawCurrent;
    const expectedVersion = snapshot.version;
    const originalValue = original && original.kind !== "settlement" ? original.value : undefined;
    const enabling = toggle && (originalValue ?? fixedValue ?? rawCurrent) === "true";
    const multiplier = param.key === "inviter.nex" ? snapshot.inviterMultiplier : snapshot.newcomerMultiplier;
    const storedValue = (value: BusinessFormValue) => {
      const raw = originalValue ?? fixedValue ?? value.value ?? "";
      return delay ? raw : raw.trim();
    };
    const ensureSession = () => { requireH8Actor(session.adminId); };
    const approvalCommand = (value: string, reason: string) => {
      const actor = requireH8Actor(session.adminId, "param");
      const request = {
        action: "放宽新人礼与邀请奖励", obj: "current", beforeValue: "—", afterValue: "—",
        operator: actor.operator || actor.username, operatorRole: roleLabel(actor.role),
        type: "fund" as const, amplifies: true, sos: false, roleGate: "超管", reason, sourceDomain: "H8",
        command: { domain: "H", op: "h8_reward_param_change", params: { values: { key: param.key, value, expectedVersion } } },
        target: { domain: "H", type: "h8_reward_policy", id: "current" },
      };
      return createH8RewardCommand(session.adminId, { kind: "param-approval", paramKey: param.key, value,
        overview: snapshot, request, body: JSON.stringify(request), continuedFrom: draft?.commandKey });
    };
    const currentCommand = () => {
      const key = pending?.commandKey ?? confirmation.current?.commandKey;
      return pendingH8RewardCommands(session.adminId).find(command => command.paramKey === param.key && command.commandKey === key);
    };
    const unit = numeric ? param.unit : "";
    // 到账时效、基础额填错时输入框下写的话，按钮提示认的是同一句（DT-12）；基础额的格式错和超上限是同一件事，一句写全范围（VS-103）。
    const valueFormat = delay ? DELAY_FORMAT : numeric ? `基础额要在 0–${param.max.toLocaleString("zh-CN")} ${param.unit} 之间，最多 6 位小数。` : undefined;
    const multiplierName = param.key === "inviter.nex" ? "邀请加成" : "新用户加成";
    const pendingCount = countText(snapshot.pending);
    const gateNow = effectiveTimeText(snapshot.effectiveAt);
    const before = draft?.original?.overview.params;
    const otherChanges = before ? POLICY_PARAMS.flatMap(field => {
      if (before[field.key] === undefined) return [];
      const from = valueText(field, String(before[field.key])), to = valueText(field, String(snapshot.params[field.key]));
      return from === to ? [] : [<Fact key={field.key} k={`他人修改 · ${paramTitle(field)}`}><Change from={from} to={to} /></Fact>];
    }) : [];
    const resetFact = (when = "保存或批准") => `${when}后，现在等结算的 ${pendingCount} 位仍按各人生效区间的金额结`;
    const approvalCopy = delay ? "批准前沿用原时效；提交和批准时都查兑付覆盖率，不够就不改。"
      : autoSettle ? "批准前自动结算保持关闭；提交和批准时都查兑付覆盖率。"
      : numeric
      ? "批准前仍按原金额发；批准时按那时的当月加成重算，并检查兑付覆盖率。"
      : isEnabled
        ? "批准前奖励保持关闭；批准时检查兑付覆盖率。"
        : "批准前沿用「先过风险检查再发」；批准时检查兑付覆盖率。";
    const directCopy = autoSettle ? "奖励金额和「生效时间」那一项都不变。"
      : delay ? "不改奖励金额和生效时间。"
      : isEnabled
      ? "生效时间不变；以后再启用，批准时改成那一刻。"
      : numeric ? "调低或不变：确认后立即保存。"
        : "改回「先过风险检查再发」：确认后立即保存。";
    const loosenName = isEnabled ? "启用" : delay ? "缩短" : numeric ? "调高" : "放宽";
    const tightenName = isEnabled ? "停用" : delay ? "延长" : numeric ? "调低" : "改回";
    const direction = (value: string) => {
      if (!value || !h8RewardParamValid(param.key, value)) return undefined;
      if (value === rawCurrent || (numeric && Number(value) === Number(rawCurrent))) return "same" as const;
      return h8RewardParamAmplifies(param.key, rawCurrent, value) ? "loosen" as const : "tighten" as const;
    };
    if (!pending && queueError && toggle && enabling) return;
    const directionTag = (value: string) => {
      const dir = direction(value);
      // 只写方向（VS-103）：放宽橙黄开锁、收紧灰色锁；要不要批准看生效标签。
      if (dir === "loosen") return <StatusTag tone="warn" icon={LockOpen}>{loosenName}</StatusTag>;
      if (dir === "tighten") return <StatusTag tone="neutral" icon={Lock}>{tightenName}</StatusTag>;
      if (dir === "same") return <StatusTag tone="neutral">和现在一样</StatusTag>;
      return undefined;
    };
    const autoSettleAction = enabling ? "开启自动结算" : "关闭自动结算";
    const leg = param.key === "newcomer.delayHours" ? "新人礼" : "邀请奖励";
    const autoNow = snapshot.params["autoSettle.enabled"] === true;
    // 发放预告只在自动结算开着且奖励启用时写；其他时候写现在为什么不会自动发（复核 R01）。
    const forecastNow = autoNow && snapshot.enabled;
    const noAutoWhy = autoNow ? "奖励已停用" : "自动结算关着";
    const delayImpact = (value: string) => {
      const dir = direction(value);
      // 和现在一样时不写影响（视觉 F15）。
      return dir === "same" ? "" : forecastNow ? `未结的${leg}${dir === "loosen" ? "会提前尝试结算" : dir === "tighten" ? "会推后尝试结算" : "按新时效尝试结算"}，金额不变，到时仍要符合条件。`
        : `${noAutoWhy}，现在不会自动结算；改的是之后自动结算${leg}的时效，金额不变。`;
    };
    const delays = autoSettle && enabling ? h8SnapshotDelayHours(snapshot) : undefined;
    // 折叠说明只写结果，影响和事实里有的不再写；检查顺序只在「这页怎么用」（OP-48、DT-12、V-ND4）。关闭时影响和事实已说清，不再写。
    const autoSettleImpact = enabling ? snapshot.enabled ? "兑付覆盖率不够时这一批不发，之前发出的不收回；奖励停用时不发。" : "兑付覆盖率不够时这一批不发，之前发出的不收回。" : "";
    // 开关一改配置版本就变，待批的手动结算单批准时会被驳回（B214 §5、DP-41）。放宽单和手动结算单两个锁目标各写一条；
    // 不确定（队列没读全、本页结算原操作结果未知）时单独写可能有。「审批列表暂时没加载出来」一个框里只说一次：放宽单那条已说时这里不再说。
    const manualSettleWarning = (queueFactShown: boolean) => pendingManualSettlement === true ? "批准时会被驳回，要重新提交"
      : pendingManualSettlement === false && !queueError ? undefined
        : settlementBlocked && !settlementBlocked.ticket ? "上一笔结算结果未知；如果还在待批，批准时会被驳回"
          : queueFactShown ? "可能有，有的话批准时会被驳回" : "可能有：审批列表暂时没加载出来；有的话批准时会被驳回";
    openConfirm({ commandKey: pending?.commandKey, rebaseValue: fixedValue, briefKind: "config", checksDelayCoverage: delay,
      action: autoSettle ? (enabling ? "开启自动结算" : "关闭自动结算")
        : isEnabled ? (enabling ? "启用新人礼与邀请奖励" : "停用新人礼与邀请奖励") : `调整邀请奖励 · ${param.label}`,
      title: autoSettle ? autoSettleAction : isEnabled ? enabling ? "启用新人礼与邀请奖励" : "停用新人礼与邀请奖励" : `调整${paramTitle(param)}`,
      detail: autoSettle ? autoSettleImpact
        : isEnabled
        ? enabling
          ? "启用要提交审批；批准前奖励保持关闭，App 不显示奖励金额，也不发新的奖励。"
          : "停用后 App 仍能分享邀请码。"
        : delay ? "缩短（含改成 0）提交审批，延长确认后立即保存。只管自动结算，手动结算不受到账时效限制。"
          : numeric ? `${param.label} 现在的基础额是 ${current} ${param.unit}。调高要提交审批，调低或不变直接保存。`
          : "改成「符合资格就直接发」要提交审批；改回「先过风险检查再发」直接保存。两种方式都照「新人礼首购解冻」冻结新人礼。",
      effect: delay ? (form: BusinessFormValue) => {
          const dir = direction(storedValue(form));
          // 生效标签跟拟改后的值走（OP-37、OP-39）：还没填或和现在一样时写两条路径。
          return dir === "loosen" ? <StatusTag tone="progress" filled explain={`${APPROVER}在「操作记录与审批」批准后生效，你自己不能批。`}>批准后生效</StatusTag>
            : dir === "tighten" ? <StatusTag tone="progress" filled>立即生效</StatusTag>
            : <StatusTag tone="neutral" icon={ArrowLeftRight} explain={`缩短（含改成 0）提交审批，${APPROVER}在「操作记录与审批」批准后才生效，你自己不能批；延长确认后立即保存。`}>缩短要批准 · 延长立即生效</StatusTag>;
        }
        : toggle
        ? enabling
          ? <StatusTag tone="progress" filled explain={`${APPROVER}在「操作记录与审批」批准后生效，你自己不能批。`}>批准后生效</StatusTag>
          : <StatusTag tone="progress" filled>立即生效</StatusTag>
        : <StatusTag tone="neutral" icon={ArrowLeftRight} explain={<>
          <p>{`${loosenName}会让平台多付钱：`}先提交审批，{APPROVER}在「操作记录与审批」批准后才生效，你自己不能批。</p>
          <p>{tightenName}或不变：确认后立即保存。</p>
        </>}>{numeric ? "调高要批准 · 调低立即生效" : "放宽要批准 · 改回立即生效"}</StatusTag>,
      facts: numeric || toggle || delay || otherChanges.length ? (_, form = {}) => {
        const delayDirection = delay ? direction(storedValue(form)) : undefined;
        const showTightenWarning = !pending && (toggle && !enabling || delayDirection === "tighten");
        const showManualWarning = autoSettle || !pending && delayDirection === "tighten";
        const manualSettleWarn = showManualWarning ? manualSettleWarning(showTightenWarning && !pendingPolicy && !!queueError) : undefined;
        return <Facts>
          {otherChanges}
          {toggle && <Fact k={paramTitle(param)}><Change from={current} to={valueText(param, String(enabling))} /></Fact>}
          {/* 缩短框的兑付覆盖率读数由共用确认框在审批提示下写一次（读数、红线、读不到），这里不再列（VS-105）。 */}
          {numeric && <Fact k="改的是">{WHO[param.key].per}的{param.label} 基础额</Fact>}
          {numeric && <Fact k="当月加成">第 {snapshot.rhythmMonth} 月{multiplierName} {multiplierText(multiplier)}，在运营阶段设置改</Fact>}
          {numeric && <Fact k="生效时间"><Change from={gateNow} to="保存或批准那一刻" /></Fact>}
          {numeric && <Fact k="等结算的注册"><KeepText text={resetFact()} phrases={["仍按各人生效区间的金额结"]} /></Fact>}
          {numeric && <Fact k="已结算和已冻结">金额不变</Fact>}
          {toggle && enabling && <Fact k="谁来批">{APPROVER}<Explain label="批准人要哪些权限" content={`批准人需有${aApprovalPermissionText()}。`} /></Fact>}
          {autoSettle && <Fact k="等待结算的新人">{enabling
            ? snapshot.enabled ? `${pendingCount} 位，批准后按各笔时效重查，符合条件的才结算` : `${pendingCount} 位，奖励启用后才能结算`
            : !snapshot.enabled ? `${pendingCount} 位，奖励停用期间不能结算`
              : canSettle && settlementPermission ? `${pendingCount} 位，之后要手动提交结算审批` : `${pendingCount} 位，之后要由能提交结算审批的同事提交`}</Fact>}
          {/* 两项都是 0 的说法只在奖励启用时写；停用期间注册的不补发（B225 §7、代码审查 F09）。两项相同只写一次（视觉 F17）。 */}
          {delays && <Fact k="到账时效">{!snapshot.enabled || AMOUNT_PARAMS.every(p => Number(snapshot.effectiveRewards[p.key]) === 0)
            ? `${delays[0] === delays[1] ? `两笔都是${delayParamText(delays[0])}` : `新人礼${delayParamText(delays[0])}；邀请奖励${delayParamText(delays[1])}`}；${snapshot.enabled ? "现行三项金额都是 0，新注册的没有奖励可结；只处理之前有效区间里已到时效、仍符合条件的未结奖励。" : "停用期间注册的不补发"}`
            : <KeepText text={legForecast(snapshot.effectiveRewards, delays, false)} phrases={["任务处理", "不发钱", "后发", "尝试发放"]} />}</Fact>}
          {manualSettleWarn && <Fact k="待批的手动结算单" tone="warn">{manualSettleWarn}</Fact>}
          {autoSettle && enabling && !snapshot.enabled && <Fact k="奖励开关" tone="warn">现在停用</Fact>}
          {showTightenWarning && tightenWarning && <Fact k={pendingPolicy ? "已有待批" : "审批列表"} tone="warn">{delay && pendingPolicy ? "这次延长会让待批的放宽单失效。" : tightenWarning}</Fact>}
          {isEnabled && !enabling && <Fact k="App 和结算">App 不再显示奖励金额；新的结算不再发</Fact>}
          {isEnabled && !enabling && <Fact k="已冻结的新人礼">停用不挡解冻：首笔实付后满足原解冻条件才解冻</Fact>}
          {isEnabled && <Fact k="生效时间">{enabling ? <Change from={gateNow} to="批准那一刻" /> : `不变：${gateNow}`}</Fact>}
          {isEnabled && <Fact k="等结算的注册">{enabling
            ? <KeepText text={resetFact("批准")} phrases={["仍按各人生效区间的金额结"]} />
            : `${pendingCount} 位照常统计，停用期间不能结算`}</Fact>}
        </Facts>;
      } : undefined,
      statedBrief: delay ? (form: BusinessFormValue) => ({ impact: delayImpact(storedValue(form)), check: "核对新值和方向；理由写清依据或工单号。" })
        : autoSettle ? { impact: enabling
          ? snapshot.enabled ? "批准后预计约 10 分钟一轮，处理已到时效且仍符合条件的未结奖励。" : "批准后自动结算打开；奖励停用期间不会自动结算。"
          : "确认后立即停止之后的自动结算；已经发出的不收回。", check: "核对开关方向；理由写清依据或工单号。" }
        : isEnabled
        ? { impact: enabling ? "启用后按当月加成给之后注册的新人和他们的邀请人发奖励，App 显示奖励金额。" : "停用后不再发新的奖励，App 不再显示奖励金额。", check: "核对开关方向；理由写清依据或工单号。" }
        : { impact: numeric ? "改的是之后结算用的基础额。" : "改的是之后结算时的风控筛选，不影响「新人礼首购解冻」。", check: "核对新值和方向；理由写清依据或工单号。" },
      confirmLabel: autoSettle ? "确认关闭" : isEnabled ? "确认停用" : "确认修改",
      reasonPlaceholder: "写清调整原因和依据",
      amplifies: false,
      reasonMin: 8,
      reasonMax: 200,
      getPendingReason: () => { const o = currentCommand()?.original; return o?.kind === "direct" ? o.reason : o?.request.reason; },
      getPendingRecovery: () => { const record = currentCommand(); return record && fConfirmRecovery(h8Recovery, record, () => queryCommand(record)); },
      getPendingBusinessValue: () => { const o = currentCommand()?.original; return o && o.kind !== "settlement" ? { value: o.value } : draft?.value === undefined ? undefined : { value: draft.value }; },
      completionCopy: directCopy,
      // 改一个值的框标题用滑杆（VS-101）；两个开关是确认，仍用盾牌。
      icon: toggle ? undefined : "sliders",
      businessForm: { kind: "multi-field", amplifies: delay ? form => direction(storedValue(form)) === "loosen" : undefined,
        // 填错（含基础额超上限）由字段校验挡住，不出审批提示（OP-15）。
        feedback: valueFormat ? (form) => {
          const value = storedValue(form);
          const bad = !!value && !h8RewardParamValid(param.key, value);
          return { message: bad ? valueFormat : "", invalid: bad, field: "value" };
        } : undefined,
        fields: toggle || fixedValue !== undefined ? [] : [{
        key: "value", label: delay ? param.label : numeric ? `${param.label}基础额` : "发放模式", required: true,
        current: originalValue ?? (numeric || delay ? "" : rawCurrent), inputKind: numeric || delay ? "text" : "select",
        ...(delay ? { pattern: H8_REWARD_DELAY_PATTERN.source, patternMessage: DELAY_FORMAT }
          : numeric ? { pattern: "^(?:0|[1-9]\\d{0,11})(?:\\.\\d{1,6})?$", patternMessage: valueFormat }
          : { options: ["risk_bucket", "direct"], optionLabels: LOCK_MODE_LABELS }),
      }] },
      inlineApproval: {
        dialogClassName: "h8-param-confirm",
        resolve: (form) => {
          const value = storedValue(form);
          if (!value) return undefined;
          // 到账时效、基础额填错不出审批提示，按钮也不变成「提交审批」：由字段校验禁用，离开或点过提交后错误写在输入框下（OP-15）。
          if (!h8RewardParamValid(param.key, value)) return valueFormat ? undefined : {
            heading: "请核对改后的值", disabledReason: "请选择一种发放方式。",
            completionCopy: "还没有提交，改成允许范围内的值再继续。",
          };
          // 和现在一样：不提交，也不套「放宽配置 · 批准后生效」的默认说法（OP-126 原因常显）。
          if (!pending && direction(value) === "same") return { heading: "改后的值和现在一样", disabledReason: "无需提交，改成不同的值再继续。", completionCopy: "" };
          if (pending?.kind === "direct" || !pending && !h8RewardParamAmplifies(param.key, rawCurrent, value)) return undefined;
          return {
            heading: delay ? `缩短到账时效要${APPROVER}批准`
              : autoSettle ? snapshot.enabled ? "开启后系统自动结算奖励，不再逐批审批" : "批准后自动结算打开，奖励启用后才自动结算" : `会让平台多付钱，要${APPROVER}批准`,
            completionCopy: approvalCopy,
            disabledReason: !pending && queueError ? QUEUE_UNREAD
              : !pending && pendingPolicy ? displayAdminError(new Error("OBJECT_ALREADY_PENDING")) : numeric && h8EffectiveRewardReference(value, multiplier) === null
              ? "改后的实际发放超出允许范围，请核对基础额和当月加成。" : undefined,
          };
        },
        renderForm: (form, onChange, locked, _approval, shown, check) => {
          const value = storedValue(form);
          const valid = !!value && h8RewardParamValid(param.key, value);
          const reference = numeric && valid ? h8EffectiveRewardReference(value, multiplier) : null;
          const dir = direction(value);
          if (toggle || fixedValue !== undefined) return null;
          // 填错了：离开这一项或点过提交后，错误顶替输入框下的范围（OP-15、VS-103），和按钮提示认的是同一句，按钮不再写（DT-12）。
          // 空着：离开或点过提交后在输入框下用范围句催填（错误顶替了范围，VS-103），按钮不再列字段名（OP-15、DT-12）。
          const error = value ? (!valid && check.shows("value") ? valueFormat : undefined) : valueFormat ? check.empty("value", valueFormat) : undefined;
          if (error) shown(error);
          // 现在值和新值合成一块，范围只写在输入框下面（VS-103）；改后会怎样按填的值代入（OP-146）。
          if (delay) return (
            <DiffField id={check.id("value")} before={rawCurrent} unit="小时" label="改后"
              hint="0–72 的整数小时，0 是注册后立即" error={error}
              state={directionTag(value)}
              note={dir === "loosen" || dir === "tighten" ? forecastNow ? `改成 ${value} 小时：符合条件的未结${leg}按新时效尝试结算` : `改成 ${value} 小时（${delayParamText(value)}）：${noAutoWhy}，现在不会自动结算` : undefined}>
              {(control) => <NumberInput {...control} unit="小时" min={0} max={72} step={1} disabled={locked}
                aria-label={param.label} value={form.value ?? ""}
                onChange={(event) => onChange({ ...form, value: event.target.value })} />}
            </DiffField>
          );
          if (!numeric) return (
            <div className="h8-mode-form">
              <Field label="发放方式" required>
                <Segments label="新人礼发放方式" value={value || rawCurrent}
                  items={Object.entries(LOCK_MODE_LABELS).map(([key, label]) => ({ value: key, label, disabled: locked }))}
                  onChange={(next) => onChange({ ...form, value: next })} />
              </Field>
              <Facts>
                {!pending && tightenWarning && dir === "tighten" && <Fact k={pendingPolicy ? "已有待批" : "审批列表"} tone="warn">{tightenWarning}</Fact>}
                <Fact k="改后">{directionTag(value) ?? "—"}</Fact>
                <Fact k="改后怎么筛">{modeHelp(value) ?? modeHelp(rawCurrent)}</Fact>
                <Fact k="生效时间"><Change from={gateNow} to={dir === "loosen" ? "批准那一刻" : "保存那一刻"} /></Fact>
                <Fact k="等结算的注册"><KeepText text={resetFact(dir === "loosen" ? "批准" : "保存")} phrases={["仍按各人生效区间的金额结"]} /></Fact>
              </Facts>
            </div>
          );
          const decimals = decimalsOf(rawCurrent, value, reference);
          return (
            <DiffField id={check.id("value")} before={amountText(rawCurrent, decimals)} unit={unit} label="改后基础额"
              hint={`0–${param.max.toLocaleString("zh-CN")} ${unit}，最多 6 位小数`} error={error}
              state={directionTag(value)}
              note={valid ? <span className="h8-preview">
                <span>改后实际发放 <b>{reference === null ? "—" : `${amountText(reference, decimals)} ${unit}`}</b> = {amountText(value, decimals)} × {multiplierName} {multiplierText(multiplier)}<Explain label="实际发放怎么算" content={dir === "loosen"
                  ? "这是提交时按现在的加成算的参考值；批准时按那时的当月加成重算，6 位小数四舍五入。"
                  : "按现在的当月加成算，6 位小数四舍五入；加成在运营阶段设置改。"} /></span>
                {!pending && tightenWarning && dir === "tighten" && <span>{tightenWarning}</span>}
                {dir === "same" && <span>和现在一样：保存后不会改动，生效时间不变。</span>}
              </span> : undefined}>
              {(control) => <NumberInput {...control} unit={unit} min={0} max={param.max} step={param.step} disabled={locked}
                aria-label={`${param.label}基础额`} value={form.value ?? ""}
                onChange={(event) => onChange({ ...form, value: event.target.value })} />}
            </DiffField>
          );
        },
        recover: async () => { const record = currentCommand(); return record ? queryCommand(record) : false; },
      },
      run: async (reason, _, form) => {
        ensureSession();
        const previous = currentCommand();
        if (previous) { await sendCommand(previous, true); return; }
        if (unresolvedH8Policy(session.adminId)) throw new Error("H8_ORIGINAL_UNRESOLVED");
        if (!currentRead.current.ready || currentRead.current.data !== snapshot) throw new Error("H8_OVERVIEW_REQUIRED");
        const value = storedValue(form ?? {});
        if (!h8RewardParamValid(param.key, value)) throw new Error(delay ? "请输入 0–72 的整数小时。" : "请填写允许范围内的基础额或选择有效模式。");
        if (direction(value) === "same") throw new Error("改后的值和现行设置相同，无需提交。");
        if (h8RewardParamAmplifies(param.key, rawCurrent, value)) {
          await sendCommand(approvalCommand(value, reason), false);
          return;
        }
        const actor = requireH8Actor(session.adminId, "param");
        const operator = actor.operator || actor.username;
        const record = createH8RewardCommand(session.adminId, { kind: "direct", paramKey: param.key, value, reason, operator,
          overview: snapshot, body: JSON.stringify({ key: param.key, value, expectedVersion, reason, operator }), continuedFrom: draft?.commandKey });
        try {
          await sendCommand(record, false);
        }
        catch (error) {
          // The server's direction is authoritative if its live state requires A2.
          if ((error as { reasonCode?: string }).reasonCode !== "A2_CONFIRMATION_REQUIRED") throw error;
          throw new HApprovalRequired((error as Error).message, { param, value, reason, snapshot }, async () => {
            ensureSession();
            if (!currentRead.current.ready || currentRead.current.data !== snapshot) throw new Error("H8_OVERVIEW_REQUIRED");
            await sendCommand(approvalCommand(value, reason), false);
          });
        }
      },
    });
  };

  const settle = (invitedUserId?: number, recovered?: H8RewardCommand, draft?: H8RewardCommand, draftEligibility?: H8SettlementEligibility) => {
    const reopenedAfterSettlementConflict = conflictDraft.reopenedAfterConflict
      && (invitedUserId === undefined || invitedUserId === conflictSettlementTarget.current);
    if (reopenedAfterSettlementConflict) conflictSettlementTarget.current = undefined;
    else setStale(null);
    if (!session || !recovered && settleWriteBlock) return;
    const pending = recovered ?? pendingH8RewardCommands(session.adminId).find(r => r.kind === "settlement");
    if (pending && !pending.original) {
      void queryCommand(pending).catch(cause => ctx.toast(displayAdminError(cause)));
      return;
    }
    const original = pending?.original?.kind === "settlement" ? pending.original : undefined;
    const snapshot = original?.overview ?? data;
    if (!snapshot || !pending && (!readReady || !canSettle || !snapshot.enabled || invitedUserId === undefined && snapshot.pending <= 0)) return;
    invitedUserId = original?.invitedUserId ?? invitedUserId;
    const targeted = original ? original.invitedUserId !== undefined : invitedUserId != null;
    const currentCommand = () => pendingH8RewardCommands(session.adminId).find(r => r.commandKey === (pending?.commandKey ?? confirmation.current?.commandKey));
    const readEligibility = () => targeted ? readSettlementEligibility(invitedUserId, eligibilityRef.current, draftEligibility) : undefined;
    const getSettlementBlockReason = () => pending || currentCommand() ? undefined
      : targeted && !readEligibility() ? ELIGIBILITY_UNREAD : settlementEligibilityBlock(snapshot, readEligibility());
    const settlementReview = () => {
      const saved = original ?? currentCommand()?.original;
      const recovering = saved?.kind === "settlement";
      const eligibility = recovering ? storedSettlementEligibility(saved) : readEligibility();
      const originalSummary = recovering && (eligibility === undefined || targeted && (!eligibility || !hasSettlementLegs(eligibility)))
        ? (typeof saved.request.afterValue === "string" && saved.request.afterValue || "原申请未保存结算说明") : undefined;
      const giftSettlementNo = eligibility && hasSettlementLegs(eligibility) ? eligibility.giftSettlementNo
        : recovering && saved.invitedUserId !== undefined ? h8HistoricalGiftSettlementNo(saved.overview, saved.invitedUserId) : undefined;
      return { eligibility, recovering, originalSummary, giftSettlementNo, amounts: settlementAmounts(snapshot, eligibility, targeted, originalSummary) };
    };
    const proposeBlock = withdrawalApprovalDisabledReason(session?.authorities ?? []);
    const settleFacts = (value?: string) => {
      const limit = targeted ? 1 : Math.max(1, Math.min(100, Number(value) || 20));
      const pendingNow = snapshot.pending;
      const { eligibility: readData, recovering, originalSummary, giftSettlementNo, amounts } = settlementReview();
      const checked = readData ? eligibilityView(snapshot, readData) : null;
      // 钱进谁的钱包按这次实际结的笔写（视觉 F2、代码审查 F06）；没读到这位新人时不说死是哪一位。
      const legs = !originalSummary && checked && readData && hasSettlementLegs(readData) ? readData.legsToSettle : [];
      // 资格没读到或正在读：确认框里就地给同一位新人重读（OP-82、OP-152、ST-34、ST-35），样式同页面上的资格重试。
      const read = targeted && !recovering && invitedUserId !== undefined && eligibilityRef.current?.id === invitedUserId ? eligibilityRef.current : null;
      return <Facts>
        {targeted
          ? <Fact k="新人系统编号">{invitedUserId}</Fact>
          : <Fact k="这一批最多" lead unit={value ? "位新人" : undefined}>{value ? countText(limit) : "—"}</Fact>}
        {targeted
          // 点「重试」后按钮随读取卸下，焦点留在这一格（OP-46、ST-56）。
          ? <Fact k="这位新人"><span ref={settleEligibilityLine} tabIndex={-1} className="h8-settle-check" aria-live="polite">{checked
            ? <><StatusTag tone={checked.tone}>{checked.tag}</StatusTag> {checked.text}<Explain label="这位新人的情况" content={<EligibilityDetail value={readData!} original={recovering} />} /></>
            : recovering ? "原申请没有资格详情"
              : <span className="h8-target-check">{read?.state === "loading" ? "正在查这位新人能不能结…"
                : <>{read?.state === "error" ? `读不到他现在能不能结：${read.message}` : "没读到他现在能不能结"}<Button type="button" size="sm" onClick={() => { settleEligibilityLine.current?.focus(); void readTargetEligibility(invitedUserId!); }}>重试</Button></>}</span>}</span></Fact>
          : null}
        {targeted && giftSettlementNo && <Fact k="原结算号"><span data-mono>{giftSettlementNo}</span></Fact>}
        {/* 只解冻原礼包时，影响句已写清会怎样，这里不再说一遍（视觉 F5）。 */}
        {targeted && !amounts.releaseOnly && <Fact k="这次会怎样">{checked ? <KeepText text={checked.outcome} phrases={["还没结的奖励"]} /> : "批准执行时逐项核对；不符合就不发"}</Fact>}
        {/* 「批准时按当时的名单」影响句已写，这里只给人数；结算顺序收进「批准后生效」的问号（量尺 D8：理由框打开即可见）。每位金额、最多几位、谁来批不删。 */}
        {!targeted && <Fact k="等待结算">上次加载时 {countText(pendingNow)} 位</Fact>}
        {originalSummary ? <Fact k="原结算说明">{originalSummary}</Fact> : <>
          <Fact k={targeted ? "新人礼" : "每位新人"}>{amounts.newcomer}</Fact>
          <Fact k={targeted ? "邀请奖励" : "每位邀请人"}>{amounts.inviter}</Fact>
          {/* 金额口径上面两行已写，这里只说合计（同一句不写第三遍）。 */}
          {!targeted && value && <Fact k="这一批最多发出">金额无法预估</Fact>}
        </>}
        {!checked && <Fact k="会冻结的"><KeepText text="这次结新人礼时，注册时「新人礼首购解冻」开着的才先冻结" phrases={["「新人礼首购解冻」", "开着的才先冻结"]} /><Explain label="冻结后什么时候解冻" content="已有首笔实付订单且满足原解冻条件的，本次解冻；尚未首购的，首笔实付后还要满足原解冻条件。" /></Fact>}
        {/* 按这次实际会发生的写（复核 R03）：会冻结的新人礼先冻结；邀请奖励是 0 只记结算；金额只能按生效区间说时用条件句；正额直接入账的照旧。 */}
        {/* 每一笔按它实际会发生的写（复核 R03、N01、N02）：只有正额的一笔才说平台出钱、记账；冻结的先不进钱包，已有首单的批准时满足原条件直接解冻；0 只记结算；金额只能按生效区间说时用条件句。 */}
        {/* 复核表 B、C：指定新人逐笔拼成几句；批量和没有分笔资格的原申请用通用句；只解冻按原礼包。 */}
        <Fact k="钱从哪出"><KeepText text={amounts.releaseOnly ? "按原礼包金额解冻，正额才记进新人的钱包和资金账本"
          : legs.length ? legs.map(leg => leg === "NEWCOMER"
            ? readData?.willFreeze
              ? readData.firstPaidOrder ? "新人礼由平台出，先冻结，正额按币种记待发流水；已有首笔实付订单，满足原解冻条件就当场记入新人的钱包和资金账本" : "新人礼由平台出，先冻结，正额按币种记待发流水；首笔实付后，满足原解冻条件才记入新人的钱包和资金账本"
              : "新人礼由平台出，进新人的钱包，记进资金账本"
            : amounts.inviterZero === true ? "邀请奖励是 0，只记结算，不发钱"
              : amounts.inviterZero === null ? "邀请奖励大于 0 时由平台出，进邀请人的钱包，记进资金账本；是 0 时只记结算"
                : "邀请奖励由平台出，进邀请人的钱包，记进资金账本").join("。") + (legs.length > 1 ? "。" : "")
            : "直接发放的正额奖励由平台出，进该笔收款人的钱包，记进资金账本；要冻结的正额新人礼先记待发，满足原解冻条件才进新人的钱包和资金账本。零额邀请奖励只记结算"}
          phrases={["新人的钱包和资金账本", "记进资金账本", "进新人的钱包", "进邀请人的钱包", "按币种记待发流水", "满足原解冻条件", "只记结算，不发钱", "是 0 时只记结算", "零额邀请奖励只记结算"]} /></Fact>
        <Fact k="谁来批">{APPROVER}<Explain label="批准人要哪些权限" content={`批准人需有${aApprovalPermissionText(permName("growth_h8_settle"))}。`} /></Fact>
        {proposeBlock && <Fact k="你的权限" tone="warn">这个账号没有发起审批的权限，提交会被拒绝；请有权限的同事发起</Fact>}
      </Facts>;
    };
    openConfirm({ commandKey: pending?.commandKey, briefKind: "funds", getSettlementBlockReason, reopenedAfterSettlementConflict,
    action: targeted ? "给指定新人结算邀请奖励" : "结算邀请奖励",
    title: targeted ? "给指定新人结算" : "批量结算邀请奖励",
    detail: targeted
      ? "只结这位新人还没结的奖励，不受到账时效限制；不符合条件就不发，不会改发给别人。所有适用的奖励都已结清、礼包还冻结又已有首笔实付订单的，只复核原礼包，满足解冻条件才解冻。"
      : "结已开钱包、没被风控拦下、还有奖励没结的新人，有没有邀请人都算；只结过一笔的只结剩下那笔。不受到账时效限制。",
    effect: () => <><StatusTag tone="progress" filled explain={settlementReview().amounts.releaseOnly
      ? `${APPROVER}在「操作记录与审批」批准时复核，符合条件才解冻原礼包；奖励配置在这期间变了，要重新提交。`
      : targeted ? `这张申请由${APPROVER}在「操作记录与审批」批准后才执行；批准时重查资格和剩余奖励。奖励配置在这期间变了，要重新提交。`
        : <><p>{`这张申请由${APPROVER}在「操作记录与审批」批准后才执行；批准时按当时的名单及资格逐笔结算。奖励配置在这期间变了，要重新提交。`}</p>
          <p><KeepText text="结算顺序：先结现行生效区间，不够用之前的区间补，同一区间按注册先后；三项都是 0 的区间不结。" phrases={["三项都是 0 的区间不结。"]} /></p></>}>批准后生效</StatusTag><IrreversibleTag /></>,
    statedBrief: () => {
      const { amounts, originalSummary } = settlementReview();
      if (amounts.releaseOnly) return {
        impact: "批准时复核解冻条件和兑付覆盖率；通过后解冻原礼包，不发新奖励。",
        check: "核对新人系统编号和原礼包冻结记录；理由写清结算依据或工单号。",
      };
      if (originalSummary) return { impact: "批准时按原申请复核结算资格。", check: "核对原结算说明和操作理由。" };
      return {
        impact: targeted ? `这张申请由${APPROVER}批准后才执行；批准时重查资格和剩余奖励。` : "批准时按当时的名单及资格逐笔结算，结了不能撤回。",
        check: "核对人数和每位金额；理由写清结算依据或工单号。",
      };
    },
    facts: settleFacts,
    // 覆盖率标题跟这次实际的笔走（复核表 E）：只剩一笔邀请奖励时按它是 0、按区间还是正额写。
    getSettlementCoverage: () => {
      const review = settlementReview();
      if (review.amounts.releaseOnly) return { lead: "复核后解冻原礼包，正额才记入新人的钱包。", check: "提交审批时不查兑付覆盖率；批准执行时，解冻前和提交前都查。检查未通过，不解冻。" };
      const left = !review.originalSummary && review.eligibility && hasSettlementLegs(review.eligibility) ? review.eligibility.legsToSettle : [];
      const inviterOnly = targeted && left.length === 1 && left[0] === "INVITER";
      return {
        lead: inviterOnly && review.amounts.inviterZero === true ? "这笔邀请奖励是 0，结这笔时只记结算，不发钱。"
          : inviterOnly && review.amounts.inviterZero === null ? "这笔邀请奖励按所属区间算，正额才发钱。"
            // 批量框的「钱从哪出」已写冻结的先记待发，这里不再说第二遍（量尺 D8）。
            : targeted ? "实际结算有正额时才动用平台资金；冻结的新人礼先记待发。" : "实际结算有正额时才动用平台资金。",
        check: "提交审批时不查兑付覆盖率；批准执行时，结算前和提交前都查。检查未通过，本批不生效。",
      };
    },
    confirmLabel: "提交审批",
    confirmTone: "danger",
    getPendingReason: () => { const o = currentCommand()?.original; return o && o.kind !== "direct" ? o.request.reason : undefined; },
    getPendingRecovery: () => { const record = currentCommand(); return record && fConfirmRecovery(h8Recovery, record, () => queryCommand(record)); },
    reasonPlaceholder: "写清工单号和处理依据",
    amplifies: true,
    edit: targeted ? undefined : { kind: "number", label: "这一批最多结算", current: "20", currentLabel: "默认", ...(original || draft?.limit !== undefined ? { initialValue: String(original?.limit ?? draft?.limit) } : {}), unit: "位", min: 1, max: 100, step: 1, hint: "1–100 位，填了才能提交" },
    run: async (reason, value) => {
      const previous = currentCommand();
      if (previous) { await sendCommand(previous, true); return; }
      if (pending) throw new Error("H8_ORIGINAL_RESOLVED");
      const eligibility = readEligibility();
      if (targeted && !eligibility) throw new Error(ELIGIBILITY_UNREAD);
      const blocked = settlementEligibilityBlock(snapshot, eligibility);
      if (blocked) throw new Error(blocked);
      if (!currentRead.current.ready || currentRead.current.data !== snapshot || !snapshot.enabled) throw new Error("H8_OVERVIEW_REQUIRED");
      // The legacy empty field was never submittable. Keep its fallback and exact limit body.
      const limit = targeted ? 1 : Math.max(1, Math.min(100, Number(value) || 20));
      const def = targeted ? findHighOp("h8_referral_settlement_user")! : findHighOp("h8_referral_settlement")!;
      const actor = requireH8Actor(session.adminId, "settlement");
      const amounts = settlementAmounts(snapshot, eligibility, targeted);
      const request = {
        action: targeted ? "给指定新人结算邀请奖励" : "结算邀请奖励",
        obj: targeted ? `新人 ${invitedUserId}` : "待结算邀请批次",
        beforeValue: `待结算 ${snapshot.pending} 条 · 设置版本 v${snapshot.version} · 第 ${snapshot.rhythmMonth} 个月`,
        afterValue: `${targeted ? `新人 ${invitedUserId}` : `最多结算 ${limit} 条`} · ${amounts.summary} · 快照 ${snapshot.rewardSnapshotHash.slice(0, 12)}…`,
        operator: actor.operator || actor.username, operatorRole: roleLabel(actor.role),
        type: "fund" as const, amplifies: true, sos: false, roleGate: def.gateLabel, reason, sourceDomain: "H8",
        command: def.buildCommand({ limit, invitedUserId, expectedH8Version: snapshot.version,
          expectedRhythmMonth: snapshot.rhythmMonth, rewardSnapshotHash: snapshot.rewardSnapshotHash }),
        target: def.buildTarget({ limit, invitedUserId }),
      };
      await sendCommand(createH8RewardCommand(session.adminId, { kind: "settlement", overview: snapshot,
        ...(targeted ? { invitedUserId } : {}), limit, request, body: JSON.stringify(request),
        confirmedEligibility: eligibility ?? null, continuedFrom: draft?.commandKey }), false, targeted && !draft);
    },
    });
  };

  // Recovery stays outside the overview-success branches and uses only persisted facts.
  const recoveryRows: H8RecoveryRow[] = [];
  const recoveryByKey: Record<string, ReactNode> = {};
  if (session && !mc) {
    for (const record of commands) {
      const param = POLICY_PARAMS.find(p => p.key === record.paramKey);
      // 结算的待审批气泡沿用结算确认框的执行规则：批准时再核对资格、名单和兑付覆盖率；提交后奖励设置变了要重新提交；指定新人可能只解冻原礼包。
      const tag = record.ticket?.status === "pending"
        // 到账时效缩短是放宽，收紧是延长（视觉 F8）。
        ? record.kind === "param-approval" ? pendingTag(param?.kind === "delay" ? "批准前沿用原时效；等批期间这页不能再发起别的放大修改，延长时效这类收紧照常保存。" : undefined) : <StatusTag tone="warn" icon={Clock3} explain={<>
          <p>这张申请等{APPROVER}在「操作记录与审批」批准后才执行。自动结算开着时，等批期间到时效的奖励可能先被自动结掉，批准时只结剩下的。</p>
          <p>{record.invitedUserId !== undefined ? "批准时重查资格和剩余奖励，不符合就不结；兑付覆盖率低于红线时也不结。" : "批准时按当时的名单及资格逐笔结算；兑付覆盖率低于红线时整批不结。"}</p>
          <p>奖励设置、阶段月份或加成在提交后变了，批准时会驳回这张申请。处理之前它会挡着新的结算申请：可以到「操作记录与审批」撤回，或请审批人驳回；驳回或撤回后点「查询原操作」核对原号，清掉这条记录，再按现在的设置重新提交。</p>
          {record.invitedUserId !== undefined && <p>所有适用的奖励已结清、礼包仍冻结，满足原解冻条件时只解冻原礼包。</p>}
        </>}>待审批</StatusTag>
        : isRetryExpired(record) ? expiredTag(record.kind === "direct" ? "direct" : "approval") : unknownTag(record.kind === "direct" ? "direct" : "approval");
      if (param) recoveryByKey[param.key] = tag;
      const recover = () => param ? editParam(param, isSwitchParam(param) ? record.value : undefined, record) : settle(undefined, record);
      recoveryRows.push({
        key: record.commandKey, name: param ? paramTitle(param) : record.invitedUserId !== undefined ? "给指定新人结算" : "批量结算",
        submittedAt: record.createdAt, tag, waiting: record.ticket?.status === "pending",
        change: param ? record.original
            ? <>{record.kind !== "direct" && <span className="h8-rec-kind">申请</span>}<Change from={valueText(param, String(record.original.overview.params[param.key]))} to={valueText(param, record.value)} /></>
            : <span>{record.kind === "direct" ? "改成" : "申请改成"} {valueText(param, record.value)}</span>
          : <span>{record.invitedUserId !== undefined ? `新人 ${record.invitedUserId}` : `最多 ${record.limit ?? "—"} 位`}{record.original && `（提交前读取时 ${countText(record.original.overview.pending)} 位待结算）`}</span>,
        actions: <>
          {isRetryExpired(record) && <span>{RETRY_EXPIRED_TEXT}</span>}
          <Button size="sm" aria-label={`查询${param ? paramTitle(param) : "结算"}的原操作`}
            onClick={() => { recover(); }}>查询原操作</Button>
          {canRetryH8RewardCommand(record) && (record.kind === "settlement" ? canSettle : canWrite)
            && <Button size="sm" onClick={() => recover()}>按原操作重试</Button>}
          {record.replayRejection && <Button size="sm" onClick={() => setReleasing(record)}>核实后解除</Button>}
          {/* 已提交审批的不加去审批页的链接（OP-152）：参数申请和在等批的结算都不显示。 */}
          {record.kind !== "param-approval" && record.ticket?.status !== "pending" && reach("/platform/audit", "platform_a2_read")
            && <Link className="rd-link" href="/platform/audit" prefetch={false}>到操作记录与审批核对</Link>}
        </>,
      });
    }
  }
  if (session && !mc) for (const { original: record } of drafts) {
    const original = record.original;
    if (!original) continue;
    const param = POLICY_PARAMS.find(p => p.key === record.paramKey);
    const writable = !freshBlocked && !!data && !error && (param ? canWrite && !policyBlocked && !(queueError && isSwitchParam(param) && record.value === "true")
      : canSettle && !settleWriteBlock && data.enabled && (record.invitedUserId !== undefined || data.pending > 0));
    recoveryRows.push({
      key: record.commandKey, name: param ? paramTitle(param) : record.invitedUserId !== undefined ? "给指定新人结算" : "批量结算",
      submittedAt: record.createdAt, settled: true,
      tag: <StatusTag tone="neutral">未执行</StatusTag>,
      change: param ? <Change from={valueText(param, String(original.overview.params[param.key]))} to={valueText(param, record.value)} />
        : <span>{record.invitedUserId !== undefined ? `新人 ${record.invitedUserId}` : `最多 ${record.limit} 位`}</span>,
      actions: writable ? <Button size="sm" onClick={async () => {
        if (param) { editParam(param, isSwitchParam(param) ? record.value : undefined, undefined, record); return; }
        const target = record.invitedUserId;
        const now = currentRead.current.data;
        try {
          const eligibility = target === undefined ? undefined : await fetchH8SettlementEligibility(target);
          if (!confirmation.current && currentRead.current.data === now && currentRead.current.ready) settle(target, undefined, record, eligibility);
        } catch (cause) { ctx.toast(displayAdminReadError(cause)); }
      }}>继续修改</Button> : <span>请核对当前奖励状态和操作权限</span>,
    });
  }
  const releasingRow = releasing && recoveryRows.find(row => row.key === releasing.commandKey);
  const recoveryNotice = <>
    <H8RecoveryNotice rows={recoveryRows} />
    {releasing && <ReleaseModal label={<>{releasingRow?.name ?? "原申请"}{releasingRow && <> · <span className="h8-rel-change">{releasingRow.change}</span></>}</>}
      explain="先核实原操作结果。解除只清除本浏览器标签页的原记录，不发送请求，也不进入操作记录。"
      onCancel={() => setReleasing(null)} onConfirm={() => {
        const record = releasing;
        setReleasing(null);
        try { releaseRejectedH8RewardCommand(record); changed(); ctx.toast("已解除这条记录，可以重新提交。"); }
        catch (cause) { ctx.toast(displayAdminError(cause)); }
      }} />}
  </>;
  const savedUnreadNotice = savedUnread && <H8SavedUnreadNotice name={paramTitle(savedUnread.param)}
    value={valueText(savedUnread.param, savedUnread.value)} reloading={loading} hasData={!!data} onReload={() => void load("", false, true)} />;
  const showSettlementConflictInModal = mc?.reopenedAfterSettlementConflict && stale && !stale.param;
  const staleNotice = stale && <Notice tone="warn" title={stale.param ? `没有保存：${paramTitle(stale.param)}已被别人改过` : "结算申请没有提交：奖励设置或当月加成已变化"}
    action={showSettlementConflictInModal ? undefined : <Button size="sm" variant="ghost" onClick={() => setStale(null)}>知道了</Button>}>
    {!data ? "最新值没读到；重新加载成功后，会带着你填的内容重新打开。"
      : stale.param
      ? <>现在是 {valueText(stale.param, String(data.params[stale.param.key]))}，你要改成 {valueText(stale.param, stale.value)}。已读到最新值，核对后再提交。</>
      : "已按最新设置重新打开，金额以框里为准；理由要重新填写。"}
  </Notice>;

  // 固定 key，三种状态用同一个根元素：重读失败换成整页失败状态时，开着的确认框不重挂，填的值和理由留着。
  const settlementCoverage = mc?.getSettlementCoverage?.();
  const confirmModal = mc && (<Fragment key="h8-confirm">
    <OperationConfirmModal initialReason={mc.initialReason} briefKind={mc.briefKind}
      key={mc.formKey}
      action={mc.action}
      title={mc.title}
      detail={mc.detail}
      amplifies={mc.amplifies}
      edit={mc.edit}
      businessForm={mc.businessForm}
      facts={mc.facts}
      content={showSettlementConflictInModal ? staleNotice : undefined}
      effect={mc.effect}
      confirmLabel={mc.confirmLabel}
      confirmTone={mc.confirmTone}
      icon={mc.icon}
      blockedReason={mc.getSettlementBlockReason?.() ?? mc.blockedReason}
      statedBrief={mc.statedBrief}
      coverageLead={settlementCoverage?.lead ?? mc.coverageLead}
      coverageCheck={settlementCoverage?.check ?? mc.coverageCheck}
      coverage={mc.checksDelayCoverage ? delayCoverage : undefined}
      coverageReliable={mc.checksDelayCoverage ? !!delayCoverage : undefined}
      coverageUnavailableBlocks={mc.checksDelayCoverage && canReadCoverage}
      reasonPlaceholder={mc.reasonPlaceholder}
      inlineApproval={mc.inlineApproval}
      reasonMin={mc.inlineApproval ? mc.reasonMin : undefined}
      reasonMax={mc.inlineApproval ? mc.reasonMax : undefined}
      getPendingReason={mc.getPendingReason}
      getPendingRecovery={mc.getPendingRecovery}
      getPendingBusinessValue={mc.getPendingBusinessValue}
      completionCopy={mc.inlineApproval ? mc.completionCopy : undefined}
      onClose={() => setMc(current => current === mc ? null : current)}
      onConfirm={async (reason, newValue, businessValue) => {
        try {
          await mc.run(reason, newValue, businessValue);
          setMc(current => current === mc ? null : current);
        } catch (failure) {
          // 直接保存被判定要走审批：换成审批确认，值和理由沿用（H-改走审批）。
          if (failure instanceof HApprovalRequired) {
            const { param, value, reason, snapshot } = failure.input as { param: H8Param; value: string; reason: string; snapshot: H8RewardSnapshot };
            setMc(null);
            ctx.openConfirm(hApprovalReconfirm(failure, { hasPending: () => !!session && pendingH8RewardCommands(session.adminId).some(record => record.kind !== "settlement" && !record.ticket), onUnknown: () => ctx.closeConfirm?.(), action: mc.action, title: mc.title, reason, approver: APPROVER, holds: "奖励配置",
              change: <Change from={valueText(param, String(snapshot.params[param.key]))} to={valueText(param, value)} /> }));
            return;
          }
          // 框还开着时错误写在框里，不再弹一遍；框被关掉的那几种在 sendCommand 里提示。
          throw failure;
        }
      }}
    />
  </Fragment>);

  const header = <PageHeader pageId="H8" title="新人礼与邀请奖励"
    summary="新人礼和邀请奖励发多少、怎么发、结算到哪一步。"
    meta={<span className="rd-toolbar">
      {readAt > 0 && <span>{businessClock(readAt)} 加载（{businessZone().label}）<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}
      <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={loading} onClick={() => void load()}>刷新</Button>
    </span>}
    readOnly={!canWrite && !canSettle ? `你只能查看；修改需要「${permName("growth_h8_write")}」等权限` : undefined} />;

  if (loading && !data) return <div className="h8-page">
    {header}
    <Conclusion state="unknown">正在加载奖励设置和结算情况…</Conclusion>
    {recoveryNotice}
    {savedUnreadNotice}
    <BlockState state="loading" title="正在加载新人礼与邀请奖励…" />
    {confirmModal}
  </div>;
  if (!data) return <div className="h8-page">
    {header}
    <Conclusion state="unknown">读不到奖励设置，现在判断不了奖励开没开、有多少在等结算</Conclusion>
    {recoveryNotice}
    {savedUnreadNotice}
    {!showSettlementConflictInModal && staleNotice}
    <BlockState state="error" title="新人礼与邀请奖励加载失败" detail={error ?? "没有收到数据。"} onRetry={() => void load()} />
    {confirmModal}
  </div>;

  const targetUserId = Number(invitedUserIdInput.trim());
  const targetUserValid = /^[1-9]\d*$/.test(invitedUserIdInput.trim()) && Number.isSafeInteger(targetUserId);
  const targetEligibility = targetUserValid ? readSettlementEligibility(targetUserId, eligibility) : undefined;
  // 资格还在读或没读到时不能发起新的资金审批（复核 N03）；原申请的查询和原样重试走 pending，不经过这里。
  const targetBlock = settleWriteBlock ?? freshBlocked ?? (!data.enabled ? "奖励已停用，不能结算"
    : !targetUserValid ? "先填一个正确的新人系统编号"
      : !targetEligibility ? eligibility?.state === "error" ? ELIGIBILITY_UNREAD : "正在读这位新人现在能不能结"
        : settlementEligibilityBlock(data, targetEligibility));
  const submitTarget = conflictDraft.register("settle:target", () => {
    const target = conflictSettlementTarget.current;
    if (conflictDraft.reopenedAfterConflict && target !== undefined) {
      settle(target, undefined, undefined, readSettlementEligibility(target, eligibilityRef.current));
      return;
    }
    settle(targetUserId);
  });
  const zone = businessZone().label;
  const effectiveAtText = formatBusinessTimeCompact(data.effectiveAt, "—");
  const modeLabel = LOCK_MODE_LABELS[String(data.params["newcomer.lockMode"])] ?? "—";
  const pending = Number(data.pending ?? 0);
  const allZero = AMOUNT_PARAMS.every((param) => Number(data.effectiveRewards[param.key]) === 0);
  const settleBlock = !data.enabled ? "奖励已停用，不能结算" : pending <= 0 ? "现在没有等待结算的注册" : undefined;
  const autoOn = data.params["autoSettle.enabled"];
  const pendingTone = data.enabled && !autoOn && pending > 0 ? "warn" : "neutral";
  const autoRun = data.autoSettle.lastRun;
  // 最近一轮被覆盖率拦下才算暂停；奖励停用的那一轮看现在的奖励开关，不看历史。
  const coveragePause = data.enabled && autoOn && autoRun?.status === "BLOCKED" && autoRun.reason !== "REFERRAL_REWARD_DISABLED" ? autoRun.reason : undefined;
  const coverageHref = reach("/overview/dual-ledger");
  const manualHint = canSettle ? canWrite ? "点「结算」里的「批量结算」提交审批，或开启自动结算。" : `点「结算」里的「批量结算」提交审批，${APPROVER}批准后才结算。` : "结算要由有邀请奖励结算权限的同事发起。";
  const delays = [data.params["newcomer.delayHours"], data.params["inviter.delayHours"]];
  // 按两笔的到账时效写，不写合计（B225 §7）。
  // 这句只在自动结算开着、奖励启用时出现（视觉 F18、代码审查 F09）。
  // 两笔时效不同时按笔写：0 的那一笔注册后立即尝试，N 小时的那一笔到时由轮次发（复核 R01）。
  // 新注册的按现行金额分笔写，和开启自动结算框同一套条件（复核表 F、同类位置表）。
  const autoExplain = <>
    <p>{legForecast(data.effectiveRewards, delays, true)}</p>
    <p>之前有效区间的未结奖励按原区间金额和当前时效处理，到时仍要符合条件。奖励停用期间注册的不补发。手动结算不受到账时效限制，同样要审批。</p>
  </>;
  const k1Href = reach("/risk/multi-account");
  const autoReason = (reason?: string) => reason === "B1_COVERAGE_BELOW_REDLINE" ? "兑付覆盖率低于红线" : reason === "B1_COVERAGE_DATA_UNAVAILABLE" ? "暂时拿不到兑付覆盖率" : "奖励已停用";
  // 开关行和第 3 步跟着首屏：覆盖率暂停、奖励停用时自动结算开着也不发（DT-13）。
  const autoState = !autoOn ? "off" as const : coveragePause ? "paused" as const : !data.enabled ? "disabled" as const : "on" as const;
  const { newcomer, inviter } = data.legs;
  // 按笔的人数：一位新人两笔都没到时效时两边各算一次，不相加。
  const waitingSub = autoState === "on" && (newcomer.waiting > 0 || inviter.waiting > 0)
    ? `还没到时效：新人礼 ${countText(newcomer.waiting)} 位 · 邀请奖励 ${countText(inviter.waiting)} 位` : undefined;
  // 第 3 步以奖励总开关为准：停用时不管自动开关都写「奖励已停用，不发」（R-F08）。
  const flowState = !autoOn && !data.enabled ? "off-disabled" as const : autoState;
  const latest = data.recentSettlements[0];
  const auditHref = reach("/platform/audit", "platform_a2_read");
  const eventsHref = reach("/platform/events");
  const ledgerHref = reach("/finance/ledger", "finance_d4_read");
  const phaseHref = reach("/growth/phase");
  const rowUsdtDecimals = decimalsOf(...data.recentSettlements.map((row) => row.newcomerUsdt));
  const rowUvtDecimals = decimalsOf(...data.recentSettlements.map((row) => row.newcomerNex));
  const rowInviterDecimals = decimalsOf(...data.recentSettlements.map((row) => row.inviterNex));
  const longAmounts = AMOUNT_PARAMS.some((param) => (amountParts(data.effectiveRewards[param.key])?.int.length ?? 0) > 7 || (amountParts(String(data.params[param.key]))?.int.length ?? 0) > 7);

  // 和原操作提醒的标题同一个分法：在等审批的单独算，其余没结论的是结果未知。已有结论的审批单查到时就清掉或留作「未执行」草稿，草稿不挡修改，不进这句。
  const originalWaiting = recoveryRows.filter(row => row.waiting).length;
  const originalUnknown = recoveryRows.filter(row => !row.settled && !row.waiting).length;
  // 「最近一轮」行只省略顶部横幅真的写了的原因（R-F06）；已结人数和没结算成照常显示。
  const coverageBanner = !!coveragePause && originalWaiting + originalUnknown === 0;
  const disabledBanner = !data.enabled && originalWaiting + originalUnknown === 0;
  const runReasonShown = !(coverageBanner || autoRun?.reason === "REFERRAL_REWARD_DISABLED" && disabledBanner);
  const conclusion = originalWaiting + originalUnknown > 0
    ? <Conclusion state="warn" icon={Hourglass}
        hint={!originalUnknown ? `等${APPROVER}在「操作记录与审批」批准，批准前不生效。`
          : !originalWaiting ? "在下面逐条查询原操作，有结论后再改这一项。"
            : `结果未知的先查询原操作；在等审批的等${APPROVER}批准。`}>
        {!originalUnknown ? "有修改或结算申请在等审批"
          : !originalWaiting ? "有修改或结算申请结果未知"
            : "修改或结算申请还没处理完"}</Conclusion>
    : coveragePause
    ? <Conclusion state="warn" icon={PauseCircle}
        hint="不用重新开启；下一轮会重查，覆盖率够了才接着结算。"
        explain="兑付覆盖率不够时这一批不发，之前发出的不收回。"
        action={coverageHref ? <Link className="rd-link" href="/overview/dual-ledger" prefetch={false}>去资金与应付款总览 →</Link> : undefined}>
        {`最近一轮没结完：${businessListTime(autoRun!.at).short}（${zone}）那一轮${autoReason(coveragePause)}`}</Conclusion>
    : !data.enabled
      ? <Conclusion state="neutral" icon={Power}
          hint={canWrite ? "要恢复发奖励，点「开关和发放方式」里的「启用」提交审批。" : undefined}
          explain="停用期间 App 不显示奖励金额，新的结算不发，待结算照常统计。停用本身不挡已冻结的新人礼解冻：首笔实付后，满足原礼包的解冻条件才解冻。">
          {autoOn ? "奖励已停用：自动结算也暂停，不发新的奖励" : "奖励已停用：新注册的不发新人礼，邀请人也不发奖励"}</Conclusion>
      : allZero
        ? pending > 0
          ? autoOn
            ? <Conclusion state="progress" icon={Clock3}
                explain="生效时间起注册的新人不发奖励；等待结算的是之前生效区间里注册的，按各人生效区间的金额结算。">
                奖励开着，现行三项都是 0；等待结算的按之前区间的金额自动结算</Conclusion>
            : <Conclusion state="warn" icon={ListChecks} hint={manualHint}
                explain="生效时间起注册的新人不发奖励；等待结算的是之前生效区间里注册的，按各人生效区间的金额结算。">
                奖励开着，现行三项都是 0；等待结算的按之前的金额手动结算</Conclusion>
          : <Conclusion state="warn" hint={canWrite ? "在「每位发多少」里调整基础额。" : undefined}
              explain="生效时间起注册的新人不发奖励。之前生效区间里注册、还没结算的，仍按各人生效区间的金额结。">奖励开着，但现行三项金额都是 0，新注册的不发</Conclusion>
        : pending > 0
          ? autoOn
            ? <Conclusion state="progress" icon={Clock3} explain={autoExplain}>奖励开着，等待结算的按时效自动结算</Conclusion>
            : <Conclusion state="warn" icon={ListChecks} hint={manualHint}
                explain="自动结算关着，要手动提交结算审批。批准时按那一刻的名单和资格结算，人数可能和现在不同。">
                奖励开着，等待结算的新人要手动结算</Conclusion>
          : <Conclusion state="ok" explain="待结算是已开钱包、还没结算、没被风控拦下的新人，含之前生效区间里注册的；都按各人生效区间的金额结。">奖励开着，没有等待结算的注册</Conclusion>;

  const amountCard = (param: AmountParam) => {
    const base = String(data.params[param.key]);
    const effective = data.effectiveRewards[param.key];
    const decimals = decimalsOf(base, effective);
    const multiplier = param.key === "inviter.nex" ? data.inviterMultiplier : data.newcomerMultiplier;
    const multiplierName = param.key === "inviter.nex" ? "邀请加成" : "新用户加成";
    const who = WHO[param.key];
    return (
      <Stat key={param.key} tone="role-4"
        head={<span className="h8-card-head"><who.icon size={14} aria-hidden />{param.label}<small>{who.per}</small></span>}
        label="实际发放" value={amountText(effective, decimals)} unit={param.unit}
        explain={`现行生效区间的每份奖励按这个数发，不是某位用户已经到账的钱；由下面两项相乘，按 6 位小数四舍五入。调高要批准；调低后，生效时间起注册的按新额发，之前生效区间里注册、还没结算的仍按原额发。${param.key === "inviter.nex" ? "新人没有有效邀请人时，这一份不发。" : ""}`}>
        <div className="h8-formula" aria-label={`基础额 ${amountText(base, decimals)} ${param.unit} 乘 ${multiplierName} ${multiplierText(multiplier)}`}>
          <span className="h8-formula-term"><small>基础额</small><Amount value={base} unit={param.unit} decimals={decimals} /></span>
          <span className="h8-formula-term"><small>第 {data.rhythmMonth} 月{multiplierName}</small><b>{multiplierText(multiplier)}</b></span>
        </div>
        <div className="h8-card-foot">
          <span className="h8-dir">{recoveryByKey[param.key] ?? "调高要批准 · 调低立即生效"}</span>
          {canWrite && <Button size="sm" aria-label={`调整${param.label}基础额`} disabledReason={policyBlocked ?? freshBlocked} onClick={conflictDraft.register(`param:${param.key}`, () => editParam(param))}>调整</Button>}
        </div>
      </Stat>
    );
  };

  return (
    <div className="h8-page">
      {header}
      {conclusion}
      {recoveryNotice}
      {savedUnreadNotice}
      {!showSettlementConflictInModal && staleNotice}
      {queueError && <Notice tone="warn" title="审批队列读取失败"
        action={<Button size="sm" disabled={loading} onClick={() => void load()}>重试</Button>}>{queueError}</Notice>}

      <ListBand label="结算情况" items={[
        {
          key: "pending", dot: pendingTone, tone: pendingTone,
          label: "等待结算", value: countText(pending), unit: "位", sub: waitingSub,
          explain: {
            label: "等待结算说明",
            content: <>
              <p>已开钱包、还有奖励没结、没被风控拦下的新人，有没有邀请人都算，含之前生效区间里注册的。</p>
              <p>三项都是 0 时注册的不算；奖励停用时照样统计，但不能结算。</p>
            </>,
          },
        },
        {
          key: "blocked", dot: "neutral", label: "被风控拦下", value: countText(data.blockedByK2), unit: "位",
          explain: {
            label: "被风控拦下说明",
            content: <>
              <p><KeepText text="还没结算的新人里（含之前生效区间里注册的），被风控拦下、不会给他们结算的：账户或账户组被标记、冻结的，在「异常套利与刷量排查」被拦截新人礼的。" phrases={K2_NAME} /></p>
              <p>按各人生效区间的发放方式：是「先过风险检查再发」的，命中待复核风险的也算在这里。改发放方式会把生效时间改成那一刻，这些人注册在前，不会因此转到等待结算。</p>
            </>,
          },
        },
        {
          key: "settled", dot: "neutral", label: "已结算", value: countText(data.settled), unit: "位",
          explain: {
            label: "已结算说明",
            content: <>
              <p>结过至少一笔奖励的新人，不分时间；和等待结算可能是同一个人，两个数不能相加。</p>
              <p>结过不等于能提现：新人礼可能还冻结到首笔实付订单，进钱包后也按收益规则分到可提现、待审核或锁定。</p>
            </>,
          },
        },
      ]} />

      <Panel title="每位发多少" icon={Gift} tone="role-4" sub={`第 ${data.rhythmMonth} 月加成`}
          explain="新人两项乘运营阶段设置里当月的新用户加成，邀请人一项乘当月的邀请加成。加成换月或在运营阶段设置被改后，实际发放跟着变。"
          actions={phaseHref ? <Link className="rd-link" href="/growth/phase" prefetch={false}>去运营阶段设置看加成 →</Link> : undefined}>
          <div className="h8-cards" data-long={longAmounts ? "" : undefined}><StatBand cards label="三项奖励">{AMOUNT_PARAMS.map(amountCard)}</StatBand></div>
        </Panel>
        <Panel title="开关和发放方式" icon={SlidersHorizontal} tone="role-4">
          <ConfigList label="开关和发放方式">
            <ConfigRow name="奖励开关"
              what="同时管新的结算和 App 上显示的奖励金额"
              when={`启用要${APPROVER}批准；停用确认后立即生效`}
              effect="停用后 App 不再显示奖励金额，新的结算不再发；停用本身不挡已冻结的新人礼解冻，首笔实付后满足原礼包的解冻条件才解冻"
              value={<span className="h8-row-value">{data.enabled
                ? <StatusTag tone="ok" icon={Check}>已启用</StatusTag>
                : <StatusTag tone="neutral" icon={Power}>已停用</StatusTag>}{recoveryByKey.enabled}</span>}
              action={canWrite ? (describedBy) => <Button size="sm" variant={data.enabled ? "danger-outline" : "secondary"} aria-describedby={describedBy}
                disabledReason={policyBlocked ?? freshBlocked ?? (queueError && !data.enabled ? QUEUE_UNREAD : undefined)} onClick={conflictDraft.register("param:enabled", () => editParam(ENABLED_PARAM, String(!data.enabled)))}>{data.enabled ? "停用" : "启用"}</Button> : undefined} />
            <ConfigRow name="自动结算"
              what="开着时系统自动给等待结算的新人结算奖励"
              when={`开启要${APPROVER}批准，提交和批准时都查兑付覆盖率；关闭确认后立即生效`}
              effect="开着时系统自动结算到了到账时效、仍符合条件的奖励；兑付覆盖率不够或奖励停用时不结算。关了只能手动结算。"
              value={<span className="h8-row-value">{autoOn
                ? <StatusTag tone={autoState === "on" ? "ok" : "neutral"} icon={Check}>开</StatusTag>
                : <StatusTag tone="neutral" icon={Power}>关</StatusTag>}
                {autoState === "on" && <span className="h8-row-note">预计约 10 分钟一轮</span>}
                {autoState === "paused" && <span className="h8-row-note" data-tone="warn">最近一轮没结完</span>}
                {autoState === "disabled" && <span className="h8-row-note">奖励已停用，不发</span>}
                {recoveryByKey["autoSettle.enabled"]}</span>}
              action={canWrite ? (describedBy) => <Button size="sm" aria-label={autoOn ? "关闭自动结算" : "开启自动结算"} aria-describedby={describedBy}
                disabledReason={policyBlocked ?? freshBlocked ?? (queueError && !autoOn ? QUEUE_UNREAD : undefined)} onClick={conflictDraft.register("param:autoSettle", () => editParam(AUTO_SETTLE_PARAM, String(!autoOn)))}>{autoOn ? "关闭" : "开启"}</Button> : undefined} />
            {DELAY_PARAMS.map((param) => <ConfigRow key={param.key} name={param.label}
              what={`新人注册后多久自动尝试结算${param.key === "newcomer.delayHours" ? "新人礼" : "邀请奖励"}`}
              when={`缩短（含改成 0）要${APPROVER}批准，提交和批准时都查兑付覆盖率；延长确认后立即生效`}
              effect="改了对所有未结的都生效：提前或推后尝试结算，金额不变，到时仍要符合条件。只管自动结算，手动结算不受这个限制。"
              value={<span className="h8-row-value">{autoOn && data.enabled ? delaySettleText(String(data.params[param.key]))
                : <>{delayParamText(String(data.params[param.key]))}<span className="h8-row-note">{autoOn ? "奖励已停用，现在不会自动结算" : "自动结算关着，现在不会自动结算"}</span></>}{recoveryByKey[param.key]}</span>}
              action={canWrite ? (describedBy) => <Button size="sm" aria-label={`调整${param.label}`} aria-describedby={describedBy} disabledReason={policyBlocked ?? freshBlocked}
                onClick={conflictDraft.register(`param:${param.key}`, () => editParam(param))}>调整</Button> : undefined} />)}
            <ConfigRow name="发放方式"
              what="结算时怎么过风控"
              when={`改成「符合资格就直接发」要${APPROVER}批准；改回确认后立即保存`}
              effect={modeHelp(String(data.params["newcomer.lockMode"]))}
              note="两种方式都照「新人礼首购解冻」冻结新人礼；已冻结的礼包按当初的方式解冻。"
              value={<span className="h8-row-value">{modeLabel}{recoveryByKey["newcomer.lockMode"]}</span>}
              action={canWrite ? (describedBy) => <Button size="sm" aria-describedby={describedBy} disabledReason={policyBlocked ?? freshBlocked} onClick={conflictDraft.register("param:mode", () => editParam(MODE_PARAM))}>调整</Button> : undefined} />
            {/* 首购解冻在 K1 改，这里只读，不放编辑按钮（B225 §6）。 */}
            <ConfigRow name="新人礼首购解冻"
              what="开着时新人礼先冻结，新人首笔实付订单后才能用"
              when="按新人注册时的设置执行，改了只影响之后注册的人"
              note="在「多账户风险排查」改，这页只显示现在的设置"
              value={<span className="h8-row-value">{data.freezeGiftOnRegistration
                ? <StatusTag tone="ok" icon={Check}>开</StatusTag> : <StatusTag tone="neutral" icon={Power}>关</StatusTag>}
                {k1Href && <Link className="rd-link" href="/risk/multi-account" prefetch={false}>去多账户风险排查修改 →</Link>}</span>} />
            <ConfigRow name="生效时间"
              what="这个时间起（含这一刻）注册的新人按现行金额结算"
              effect={<><p>下面几种保存会把它改成保存那一刻（保存的值和现在一样时不改）：</p><ul className="h8-list"><li>改金额</li><li>改发放方式</li><li>启用获批准</li></ul><p>停用不改。那一刻之前、在奖励开着且有正额的生效区间里注册、还没结算的新人，仍按那个区间的金额和发放方式结；不在任何这样的区间里注册的不结。</p></>}
              value={<span className="h8-time" title={`${effectiveAtText}（${zone}）`}>{effectiveAtText}<small>{zone}</small></span>} />
          </ConfigList>
        </Panel>

      <Panel title="结算" icon={Route} tone="role-3"
        explain="手动的批量和指定新人结算都要提交审批，由另一位超级管理员批准后才执行；批准时重查资格和剩余奖励，不受到账时效限制；同一时间只能有一张结算审批单。"
        // 自动结算在发时，手动批量只是补充，用次按钮（V NEEDS DECISION 9，H8 重构说明里记了这个例外）。
        actions={canSettle ? <Button variant={autoOn && data.enabled ? "secondary" : "primary"} disabledReason={settleWriteBlock ?? freshBlocked ?? settleBlock} onClick={conflictDraft.register("settle:batch", () => settle())}>批量结算</Button> : undefined}>
        {/* 自动关、也没跑过时不显示；顶部横幅真的写了原因时只省略原因，已结人数和没结算成照常显示；自动关后留下的暂停结果写成过去时、不用注意色（DP-05、DT-12、DT-13、R-F06）。名称到值 4、值之间 8（VS-65）。 */}
        {(autoOn || autoRun) && <div className="h8-auto-run" aria-label="最近一轮自动结算">
          <span className="h8-auto-run-name">最近一轮自动结算</span>
          <span className="h8-auto-run-values">
          {!autoRun ? <span className="h8-muted">无</span> : <>
            <span className="h8-auto-run-time" title={`${formatBusinessTimeCompact(autoRun.at, "—")}（${zone}）`}><ListTime value={autoRun.at} /><small>{zone}</small></span>
            {autoRun.status === "COMPLETED"
              ? <span>{autoRun.settled > 0 || autoRun.skipped > 0 ? <>已结算 <b>{countText(autoRun.settled)}</b> 位</> : "没有可结算的新人"}</span>
              // 那一轮的原因已不是现在的状态（自动已关；奖励停用那一轮、现在已启用；覆盖率那一轮、之后奖励又停用）：写成过去的事，弱灰，不用标签和颜色（ND1、F01）。
              : !autoOn || (autoRun.reason === "REFERRAL_REWARD_DISABLED") === data.enabled
                ? <span className="h8-muted">{autoRun.reason === "REFERRAL_REWARD_DISABLED"
                  ? autoRun.settled > 0 ? `那一轮奖励停用，停用前已结算 ${countText(autoRun.settled)} 位` : "那一轮奖励停用，没结算"
                  : `那一轮${autoReason(autoRun.reason)}，${autoRun.settled > 0 ? `只结算了 ${countText(autoRun.settled)} 位` : "没结算"}`}</span>
                // 覆盖率不够是那一轮的结果，不写成现在停着（F01）；奖励停用那一轮、现在仍停用的照旧写「已暂停」。
                : <span className="h8-auto-run-state">
                  {autoRun.reason === "REFERRAL_REWARD_DISABLED"
                    ? <StatusTag tone="neutral" icon={PauseCircle}>已暂停</StatusTag>
                    : <StatusTag tone="warn" icon={PauseCircle}>没结完</StatusTag>}
                  {(runReasonShown || autoRun.settled > 0) && <span>{runReasonShown && autoReason(autoRun.reason)}{autoRun.settled > 0 && <>{runReasonShown && "，"}{autoRun.reason === "REFERRAL_REWARD_DISABLED" ? "暂停前已结算" : "已结算"} <b>{countText(autoRun.settled)}</b> 位</>}</span>}
                </span>}
            {autoRun.skipped > 0 && <span className="h8-muted">{countText(autoRun.skipped)} 位没结算成<Explain label="没结算成是什么" content={autoOn ? "这一轮选到了、但没结算成的人数。自动结算开着、到时仍符合条件的，之后的轮次会再试。" : "这一轮选到了、但没结算成的人数。自动结算已关，要手动结算。"} /></span>}
          </>}
          </span>
        </div>}
        <RewardFlow pending={`${countText(pending)} 位`} blocked={`${countText(data.blockedByK2)} 位`} settled={`${countText(data.settled)} 位`} mode={modeLabel} auto={flowState} />
        <div className="h8-settle-foot">
          {canSettle ? (
            <form className="h8-target" onSubmit={(event) => { event.preventDefault(); if (!targetBlock) submitTarget(); }}>
              <Field label="给指定新人结算" explain="只结这位新人还没结的奖励；不符合条件就不发，不会改发给别人；不受到账时效限制。">
                {(control) => <Input {...control} inputMode="numeric" placeholder="新人系统编号" aria-label="指定结算的新人系统编号"
                  value={invitedUserIdInput} onChange={(event) => setInvitedUserIdInput(event.target.value)} />}
              </Field>
              <Button type="submit" disabledReason={targetBlock}>给这位新人结算</Button>
              {targetUserValid && eligibility?.id === targetUserId && <p ref={eligibilityLine} tabIndex={-1} className="h8-target-check" aria-live="polite">{eligibility.state === "loading" ? "正在查这位新人能不能结…"
                : eligibility.state === "error" ? <>读不到他现在能不能结：{eligibility.message}<Button type="button" size="sm" onClick={() => { eligibilityLine.current?.focus(); setEligibilityRetry(n => n + 1); }}>重试</Button></>
                  : (() => { const view = eligibilityView(data, eligibility.data); return <><StatusTag tone={view.tone}>{view.tag}</StatusTag><span>{view.text}</span><Explain label="这位新人的情况" content={<EligibilityDetail value={eligibility.data} />} /></>; })()}</p>}
            </form>
          ) : <p className="h8-muted">结算要由有邀请奖励结算权限的同事发起。</p>}
          {latest && <p className="h8-latest">{latest.legs === "INVITER"
            ? latest.inviterNex === 0
              ? <>最近一次结算：新人 {latest.invitedUserId}，邀请人 {latest.inviterUserId} 的邀请奖励 0 UVT，已记结算</>
              : <>最近一次结算：新人 {latest.invitedUserId} 的邀请奖励，邀请人 {latest.inviterUserId} 得 {amountText(latest.inviterNex, rowInviterDecimals)} UVT</>
            : <>最近一次结算：新人 {latest.invitedUserId}{latest.legs === "NEWCOMER" && " 的新人礼"}，{amountText(latest.newcomerUsdt, rowUsdtDecimals)} USDT + {amountText(latest.newcomerNex, rowUvtDecimals)} UVT{latest.legs === "BOTH" ? latest.inviterNex === 0 ? `，邀请人 ${latest.inviterUserId} 的邀请奖励 0 UVT，已记结算` : `，邀请人 ${latest.inviterUserId} 得 ${amountText(latest.inviterNex, rowInviterDecimals)} UVT` : ""}</>}</p>}
        </div>
      </Panel>

      <Panel title="结算记录" icon={ListChecks} tone="role-3" sub={`已读 ${countText(data.recentSettlements.length)} 条 · ${zone}`} flush
        explain={<>
          <p>每次结算一条，最新在上；同一位新人两笔分开结就有两条，这条没有结算的那一笔写「—」。</p>
          <p>「这一批」是同一张结算审批、自动结算同一轮里的同一批，或注册后立即结的单人一批；冻结份数按这一批算。</p>
          <p>礼包冻结和批次编号这里看不到：审批单到「操作记录与审批」看，钱包和账本到「账本与账单核对」看。</p>
        </>}>
        <Table label="结算记录" className="h8-records">
          <colgroup><col className="h8-col-no" /><col className="h8-col-user" /><col className="h8-col-legs" /><col className="h8-col-gift" /><col className="h8-col-invite" /><col className="h8-col-time" /><col className="h8-col-batch" /><col className="h8-col-who" /><col className="h8-col-who" /><col className="h8-col-state" /></colgroup>
          <thead><tr><Th>结算号</Th><Th><span className="h8-batch"><span>新人</span><small>邀请人</small></span></Th><Th>结算内容</Th><Th align="right">新人礼</Th><Th align="right"><span className="h8-batch"><span>邀请奖励</span><small>（UVT）</small></span></Th><Th>结算时间</Th><Th>这一批</Th><Th>批准人</Th><Th>发起人</Th><Th>状态</Th></tr></thead>
          <tbody>
            {data.recentSettlements.map((row, index) => (
              <Tr key={row.settlementNo ?? index}>
                <Td><span className="h8-no" title={row.settlementNo}><span className="h8-no-head">{row.settlementNo?.slice(0, -8) ?? "—"}</span><span className="h8-no-tail">{row.settlementNo?.slice(-8)}</span></span></Td>
                {/* 新人和邀请人强相关，合成一格两行，给批准人、发起人两列留出完整账号的宽度（ST-03 第 1 条、ST-04）。 */}
                <Td><span className="h8-batch"><span>{row.invitedUserId ?? "—"}</span><small>{row.inviterUserId ?? "—"}</small></span></Td>
                <Td>{row.legs === "BOTH" ? "两笔" : row.legs === "NEWCOMER" ? "仅新人礼" : "仅邀请奖励"}</Td>
                <Td align="right">{row.legs === "INVITER" ? <span className="h8-muted">—</span> : <span className="h8-pair"><Amount flow value={row.newcomerUsdt} unit="USDT" decimals={rowUsdtDecimals} /><Amount flow value={row.newcomerNex} unit="UVT" decimals={rowUvtDecimals} /></span>}</Td>
                <Td align="right">{row.legs === "NEWCOMER" ? <span className="h8-muted">—</span> : <Amount flow headUnit value={row.inviterNex} unit="UVT" decimals={rowInviterDecimals} />}</Td>
                <Td><ListTime value={row.createdAt} /></Td>
                {/* 冻结份数和批准人、发起人分列，各不超过两行（ST-04、DP-13、验收第 8 组）。 */}
                <Td>{row.trigger === "AUTO"
                  ? <span className="h8-batch">
                    <span>{row.frozenCount == null ? "冻结份数未记录" : row.frozenCount === 0 ? "没有冻结" : `冻结 ${countText(row.frozenCount)} 份`}</span>
                  </span>
                  : row.frozenCount === undefined && row.proposerName === undefined && row.approverName === undefined ? "—"
                  : row.frozenCount == null && row.proposerName == null && row.approverName == null ? <span className="h8-muted">未记录</span>
                    : <span className="h8-batch">
                      <span>{row.frozenCount == null ? "冻结份数未记录" : row.frozenCount === 0 ? "没有冻结" : `冻结 ${countText(row.frozenCount)} 份`}</span>
                    </span>}</Td>
                {/* 批准人、发起人各一列：姓名一行，登录账号紧跟在下一行，弱灰小字，不截断、不悬停；没给账号只写名字（B219、copy-rules、ST-04）。 */}
                {([[row.approverName, row.approverAccount, row.approverIdentity], [row.proposerName, row.proposerAccount, row.proposerIdentity]] as const).map(([name, account, identity], i) => (
                  <Td key={i}>{row.trigger === "AUTO" || (row.proposerName == null && row.approverName == null && row.proposerIdentity == null && row.approverIdentity == null) ? "—"
                    : <AdminIdentityCell
                        identity={identity}
                        fallback={<span className="h8-who"><span>{name ?? "未记录"}</span>{account && <small className="h8-acct">{account}</small>}</span>}
                      />}</Td>))}
                <Td><span className="h8-batch">{row.status === "SETTLED" ? <StatusTag tone="done" icon={Check}>已结算</StatusTag> : <StatusTag tone="warn" icon={CircleAlert}>未知</StatusTag>}<small>{row.trigger === "AUTO" ? "自动" : "手动"}</small></span></Td>
              </Tr>
            ))}
            {!data.recentSettlements.length && <TableMessage columns={10}>{pending > 0
              ? !data.enabled ? `还没有结算记录。有 ${countText(pending)} 位等待结算，奖励停用期间不能结算。`
                : autoOn ? coveragePause ? `还没有结算记录。有 ${countText(pending)} 位等待结算，最近一轮自动结算没结完。` : `还没有结算记录。有 ${countText(pending)} 位等待结算，预计由系统自动结算。`
                : canSettle ? `还没有结算记录。有 ${countText(pending)} 位等待结算，可以在上面「结算」里提交批量结算审批。`
                  : `还没有结算记录。有 ${countText(pending)} 位等待结算，要由有结算权限的同事发起。`
              : "还没有结算记录，也没有等待结算的注册。"}</TableMessage>}
          </tbody>
        </Table>
        {error && <div className="h8-more-error"><Notice tone="danger" title="更早的记录没读到">已读到的记录还在，列表还不完整。<Explain label="失败原因" content={error} /></Notice></div>}
        {(data.recentSettlements.length > 0 || auditHref || eventsHref || ledgerHref) && (
          <div className="rd-pager h8-records-foot">
            {data.recentSettlements.length > 0 && (
              <span className="rd-pager-size">
                <Select aria-label="邀请奖励结算每页条数" value={String(rewardSize.pageSize)} disabled={loading || loadingMore} onChange={value => rewardSize.onPageSize(Number(value))}
                  options={rewardSize.sizes.map(size => ({ value: String(size), label: `${size} 条/页` }))} />
              </span>
            )}
            {data.settlementHasMore && <Button size="sm" disabled={loading || !readReady} loading={loadingMore} loadingText="正在加载…" onClick={() => void load(data.settlementNextCursor, true)}>{error ? "重试" : "加载更早记录"}</Button>}
            {(auditHref || eventsHref || ledgerHref) && <div className="rd-links" aria-label="相关页面">
              <span>相关页面</span>
              {auditHref && <Link className="rd-link" href="/platform/audit" prefetch={false}>操作记录与审批</Link>}
              {eventsHref && <Link className="rd-link" href="/platform/events" prefetch={false}>用户行为事件</Link>}
              {ledgerHref && <Link className="rd-link" href="/finance/ledger" prefetch={false}>账本与账单核对</Link>}
            </div>}
          </div>
        )}
      </Panel>
      {confirmModal}
    </div>
  );
}

function effectiveTimeText(value: string) {
  return Date.parse(value) === 0 ? "无效的旧时间" : `${formatBusinessTimeCompact(value, "—")}（${businessZone().label}）`;
}

function valueText(param: H8Param, value: string | undefined) {
  if (value === undefined) return "—";
  if (param.key === "enabled") return ENABLED_LABELS[value] ?? "—";
  if (param.key === "autoSettle.enabled") return AUTO_SETTLE_LABELS[value] ?? "—";
  if (param.key === "newcomer.lockMode") return LOCK_MODE_LABELS[value] ?? "—";
  if (param.kind === "delay") return delayParamText(value);
  return `${amountText(value)} ${param.unit}`;
}

"use client";
import { permName } from "@/lib/admin/rbac-labels";
import { operatorNicknameText } from "@/lib/admin/brand-copy";

import { currentAdminOperator } from "@/lib/admin/current-operator";
import { ADMIN_ERROR_MESSAGES, displayAdminReadError, displayAdminError } from "@/lib/admin/error-messages";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { CUSTOMER_FILTER_NOT_RETAINED, customerFilterLostFromUrl, customerKeywordLostFromUrl, customerKeywordUrlValue, type CustomerListQuery } from "@/lib/admin/customer-phone";
import { customerFilterChip, useCustomerFilter } from "@/lib/admin/use-customer-filter";
import { CustomerCell, CustomerFilterField, CustomerPhone, CustomerText, withCustomerNotice } from "../customer-cell";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Ban, CheckCircle2, ChevronRight, CircleHelp, ClipboardList, Coins, Copy, Flag, History, Landmark, Link2, Lock, OctagonX, Receipt, RefreshCw, Route, Search, SearchCheck, Shield, ShieldAlert, Snowflake, User, Wallet, type LucideIcon } from "lucide-react";
import { AutoGloss } from "@/app/components/kit/gloss";
import { AdvisorCell, AdvisorName, AdvisorNone } from "@/app/components/support-advisor-view";
import {
  AdminIdentityCell, AdminIdentityInline, BatchBar, BlockState, Button, Cell, Checkbox, ColumnPicker, Decision, Drawer, Explain, Change, Fact, Facts, FilterBar, FilterField, Fold, IconButton, Input, IrreversibleTag,
  JudgmentPoints, Modal, MoreMenu, Notice, PageHeader, Pager, Panel, RecordList, Select, StatusTag, Table, Timeline,
  TableLoading, TableMessage, Td, Th, Tr, useTableColumns, type JudgmentRow, type RecordListEntry, type StateTone, type TableColumn, type TimelineEntry, ListTime,
} from "@/app/components/rd";
import { DListBand, type DListBandItem } from "./d-list-band";
import { writeParams } from "./d1-shared";
import { formatFixedAmount, sumDecimalAmounts } from "./d-amount";
import { businessClock, businessOffsetMinutes, businessZone, formatBusinessTimeCompact, formatBusinessTimeFull, parseBusinessTime } from "@/lib/admin/business-time";
import { fmtConfigPct, fmtPct, amountDisplay } from "@/lib/format";
import { fetchWithdrawalGateOpen, useJ1DutyAlerts } from "@/lib/admin/ops-dashboard-client";
import { usePageRead } from "../use-page-read";
import { createPendingMutationStore, type PendingMutationExtra, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { checkFundCommand, fundCommandOrigin, fundCommandResult, fundCommandSettled, fundCommandBatchResolved, fundInvestigationAccess, type FundCommandOrigin, type FundCommandEvidence, type FundInvestigationOutcome } from "@/lib/admin/fund-command-investigation";
import { FundCheckButtons, FundClosureModal, FundRecoveryPanel, closureKnown, fundReadBlock, fundRecoveryStatus, type FundRecoveryRow, type FundSettled } from "../fund-command-check";
import { SettledLine } from "../recovery-panel";
import type { SupportAdminIdFilter } from "@/lib/admin/advisor-order-filters";
import { useReach } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { bankEvidenceLabels, bankEvidenceTime } from "@/lib/admin/bank-payout-evidence";
import { formatC1DeviceStatus } from "@/lib/admin/c1-detail-display";
import { WITHDRAWAL_STATUS_TABS as STATUS_TABS, WITHDRAWAL_STATUS_CN as STATUS_CN, erc20ConfirmationLost, withdrawalRecordLabel as bankStatusLabel, withdrawalStatusLabel as statusLabel } from "@/lib/admin/withdrawal-status";
import {
  D2_ORIGINAL_OPERATION_REQUIRES_INVESTIGATION,
  fetchD2WithdrawalDetail,
  fetchD2BankPayout,
  requeryD2BankPayout,
  type D2BankPayout,
  fetchD2CregisPayout,
  recoverD2CregisPayout,
  type D2CregisPayout,
  fetchD2Withdrawals,
  fetchD2DevelopmentCapabilities,
  fetchD5WithdrawalParams,
  reviewD2Withdrawal,
  retryD2Payout,
  reviewD2LateConflict,
  reviewD2WithdrawalsBatch,
  simulateD2CooldownExpiry,
  type D2BatchResult,
  type D2CloseAction,
  type D2DevelopmentCapabilities,
  type D2LateConflict,
  type D2LateConflictReviewInput,
  type D2RetryPayoutInput,
  type D2ReviewAction,
  type D2ReviewInput,
  type D2SingleReviewAction,
  type D2Withdrawal,
  type D5Params,
  type PageResult,
  isDOutcomeUnknownError,
  DRequestError,
} from "@/lib/admin/d-client";
import { usePendingReplayDeadline, type BusinessFormSpec, type BusinessFormValue } from "../design-kit";
import type { ActionConfirmReq, DCtx } from "./types";
import { ScopeAdvisorField, scopeChips, scopeReadOnlyText, useAdvisorOptions, useAdvisorScope, useScopeFilter } from "../advisor-scope";
import { D2AddressUsers } from "./d2-address-users";
import { getCustomerFilterPageGuide } from "@/lib/admin/page-guides";
const OPERATOR = currentAdminOperator;
const ACTION_AUTHORITY: Record<D2ReviewAction, string> = {
  APPROVE: "finance_d2_withdrawal_approve",
  DELAY: "finance_d2_withdrawal_delay",
  FREEZE: "finance_d2_withdrawal_freeze",
  UNFREEZE: "finance_d2_withdrawal_unfreeze",
  REJECT: "finance_d2_withdrawal_reject",
  REFUND: "finance_d2_withdrawal_refund",
};

/** 批量操作面支持的动作(与 reviewD2WithdrawalsBatch 服务端签名同集合)。"" = 运营尚未显式选择。 */
const BATCH_ACTIONS = ["APPROVE", "REJECT", "DELAY", "FREEZE"] as const;
type D2BatchAction = (typeof BATCH_ACTIONS)[number];
const MOVED_STATE_CODES = ["INVALID_STATE_TRANSITION", "WITHDRAWAL_STATE_CONFLICT", "CREGIS_PAYOUT_ALREADY_DISPATCHED",
  "BANK_PAYOUT_ALREADY_DISPATCHED", "BANK_PAYOUT_RECOVERY_STALE"];
const CLOSE_EVIDENCE_REFUSALS = new Set([
  "PAYOUT_EVIDENCE_CONFLICT", "AUTO_REFUND_UNPROVEN", "RESERVATION_UNPROVEN", "ERC20_CONFIRMATION_LOST",
  "CREGIS_CID_MISSING", "BANK_MANUAL_REVIEW", "WAITING_CREGIS_RESULT", "WAITING_BANK_RESULT",
  "WITHDRAWAL_RELOAD_FAILED", "WITHDRAWAL_ALREADY_REFUNDED", "WITHDRAWAL_ALREADY_REFUNDED_BY_PROVIDER",
]);
const BANK_REPLAY_STALE = "BANK_PAYOUT_RECOVERY_STALE";
const BANK_REPLAY_STALE_NOTE = "原查询不能再重试，请到操作记录与审批核对原操作";
const CREGIS_CHECK_DENIED = "你的账号没有核对原打款单的权限。请重新登录后核对。";
/** 读回的状态不能证明原操作的结果；抽屉顶部看这句判断底部是不是已经说过（DT-12）。 */
const STATE_NOT_RESULT = "状态可能是别人改的，不能当成这次操作的结果。";

/** 已结束的单查原单被拒：一句原因、一句下一步，说业务话，不点名打款方，不写判断条件（05 文字三查、TX-12）。 */
const CLOSED_CHANNEL_REFUSALS: Record<string, string> = {
  BANK_PAYOUT_RECOVERY_REQUEST_INVALID: "这次查询没有受理，请刷新后重新查询。",
  BANK_PAYOUT_RECOVERY_IN_PROGRESS_OR_CONFLICT: "上一次查询还没结束，请稍后刷新再看。",
  BANK_WITHDRAWAL_NOT_FOUND: "读不到这笔的银行打款记录，请刷新后再查。",
  BANK_PAYOUT_RECOVERY_STALE: "银行打款状态刚刚变了，这次没有查，请刷新后再看。",
  BANK_PAYOUT_EVIDENCE_CONFLICT: "打款方的原单金额或单号和这笔提现对不上，请到打款方核对原单。",
  BANK_PAYOUT_QUERY_STILL_PENDING: "打款方还没给出原单结果，请稍后再查。",
  CREGIS_PAYOUT_RECOVERY_REQUEST_INVALID: "填的打款单号或理由没有通过检查，请核对后重新提交。",
  CREGIS_PAYOUT_RECOVERY_IN_PROGRESS_OR_CONFLICT: "上一次核对还没结束，请稍后刷新再看。",
  WITHDRAWAL_NOT_FOUND: "读不到这笔提现，请刷新后再查。",
  CREGIS_PAYOUT_RECOVERY_STATE_CONFLICT: "这笔现在不能核对原单，请刷新后看最新状态。",
  CREGIS_PAYOUT_RECOVERY_EVIDENCE_CONFLICT: "打款方的原单和这笔提现对不上，请到打款方核对原单。",
  IDEMPOTENCY_KEY_CONFLICT: "同一次查询已经提交过，这次没有受理，请稍后刷新再看。",
  IDEMPOTENCY_KEY_PAYLOAD_MISMATCH: "这次填的内容和原来那次不一样，没有受理。",
};

function closedChannelRefusal(error: DRequestError) {
  const code = error.reasonCode;
  const known = code && Object.hasOwn(CLOSED_CHANNEL_REFUSALS, code) ? CLOSED_CHANNEL_REFUSALS[code] : undefined;
  // The shared cash-customer lock can return a business 409 without a machine-readable reason.
  // 按已结束的语境说：原退款不变，再写原因和下一步（R02）。
  const cause = known ?? (error.status === 409 || error.code === 409 ? `${displayAdminError(error).replace(/[。.]$/, "")}。请到打款方核对原单。` : undefined);
  return cause ? `这笔已结束，退款不受影响。${cause}` : undefined;
}

const d2AuditHref = (withdrawalNo?: string) =>
  `/platform/audit?domain=D${withdrawalNo ? `&object=${encodeURIComponent(withdrawalNo)}` : ""}`;

/** 明细按全站金额写法（amountDisplay）：上限 8 位照旧，去掉末尾 0，整数不写小数点。币种写在列头时只用这个。 */
function amountText(value: number) {
  return amountDisplay(Number(value || 0), 8);
}

function money(value: number) {
  return `${amountText(value)} USDT`;
}

/** 列表与抽屉金额统一两位小数展示，完整未舍入原值放 title / aria-label（look F2、TX-20、DESIGN-CORE 红线 3）。 */
function fixedD2Span(raw: string | number | null | undefined, asset: string, withUnit = true) {
  const res = formatFixedAmount(raw, { decimals: 2, currency: asset });
  if (res.empty) return "—";
  return <span title={res.full} aria-label={res.full}>{res.display}{withUnit ? ` ${asset}` : ""}</span>;
}
/** 后端给的是没有时区的存储时间，统一按业务时区显示（TX-25、TX-26）。 */
function timeText(value?: string) {
  if (!value) return "—";
  return formatBusinessTimeCompact(value, "时间待核验");
}
/** 银行冲突的折叠和登记框混着越南时间（TX-25 例外），业务时区的值逐个标（CP-43）；Cregis 冲突整块只写一次「时间均为」。 */
function zonedTimeText(value?: string) {
  const text = timeText(value);
  return /^\d{4}-/.test(text) ? `${text}（${businessZone().label}）` : text;
}

/** 复查字段按后端存储时钟（北京时间 UTC+8）显示和提交；期限校验仍按 A3 业务日界。 */
function reviewAtAfter(days: number) {
  const shanghaiOffsetMs = 8 * 3_600_000;
  return new Date(Date.now() + days * 86_400_000 + shanghaiOffsetMs).toISOString().slice(0, 16);
}

function cregisStatusLabel(state: string) {
  return ({ PROCESSING: "已提交给 Cregis，处理中", SENT: "已发出，等待链上确认",
    TX_ORPHANED: "Cregis 处理结果待核对", FAILED: "打款失败", TX_FAILED: "打款失败",
    CONFIRMED: "已到账" } as Record<string, string>)[state] ?? statusLabel(state);
}

const CREGIS_PROVIDER_STATUS = ["待审核", "签名通过", "签名拒绝", "审核取消", "审核拒绝", "待签名", "打款成功", "打款失败"];

function bankPayoutStateLabel(state: string) {
  return ({ READY: "准备出款", DISPATCHING: "派发中", PAID: "已到账", MANUAL_REVIEW: "待人工核查", CREATED: "待派发",
    PENDING: "待处理", PROCESSING: "银行处理中", SENT: "银行处理中", SUCCESS: "已到账", COMPLETED: "已到账",
    FAILED: "打款失败", REFUNDED: "已退款", CANCELLED: "已取消", UNKNOWN: "未知" } as Record<string, string>)[state] ?? "未知";
}

function canCheckCregisPayout(row: D2Withdrawal, payout: D2CregisPayout) {
  return payout.withdrawalNo === row.withdrawalNo && payout.source === "provider"
    && (row.status === "REFUNDED" ? payout.lateReceiptConflict !== null : payout.canRecover);
}

function historyStatusLabel(status: string, chain?: string) {
  if (chain === "USDT-ERC20" && ["TX_ORPHANED", "DEAD"].includes(status)) return "冻结 · 仍占提现额度";
  if (chain === "BANK-VND") {
    if (["SENT", "CHAIN_SUBMITTED"].includes(status)) return "银行处理中";
    if (["TX_ORPHANED", "DEAD"].includes(status)) return "人工核对";
    if (["FAILED", "TX_FAILED"].includes(status)) return "打款失败";
  }
  // Older responses have no per-order channel; do not infer it from the open order.
  if (!chain && ["SENT", "CHAIN_SUBMITTED"].includes(status)) return "已发出";
  if (!chain && ["FAILED", "TX_FAILED"].includes(status)) return "处理失败";
  if (!chain && ["TX_ORPHANED", "DEAD"].includes(status)) return "处理异常";
  return statusLabel(status);
}

/** 状态历史只有时间点，事件名写成发生了什么。没有操作人就不写（VS-109）。 */
function statusHistoryEntries(value: string | undefined, chain: string): TimelineEntry[] {
  if (!value?.trim()) return [];
  const labels: Record<string, string> = {
    created: "用户提交提现", chain: chain === "BANK-VND" ? "发给银行打款" : "发到链上", payout: "发给银行打款",
    completed: "打款完成", failed: "打款失败", updated: "状态有更新",
  };
  const entries = value.split("; ").filter(Boolean).flatMap((entry, index) => {
    const separator = entry.indexOf(":");
    const key = entry.slice(0, separator), fact = entry.slice(separator + 1);
    // status 是当前快照，不把它冒充发生于 updated 的状态变更。
    if (key === "status") return [];
    return [{ key, id: `${key}-${index}`, action: labels[key] ?? key, actor: "",
      at: labels[key] ? (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(fact) ? `${fact}:00` : fact) : "",
      detail: labels[key] ? undefined : entry, tone: key === "failed" ? "danger" as const : undefined }];
  });
  // updated 只是这行最后写入的时间，和别的节点同一分钟时不算一件事。同一分钟的后发生的排上面（最新在上）。
  return entries.filter((entry) => entry.key !== "updated" || !entries.some((other) => other !== entry && other.at === entry.at)).reverse();
}

const FAILURE_REASON_LABELS: Record<string, string> = {
  H1_COOLDOWN_FAST_TRACK: "低风险提现冷却中，到期后系统自动复查",
  H1_COOLDOWN_FAST_TRACK_APPROVED: "冷却期已结束，系统已自动放行",
  A3_STRONG_REVIEW_THRESHOLD: "达到提现强审门槛，需人工复核",
  WITHDRAWAL_KILL_SWITCH_DISABLED: "提现已关停，到期没有自动放行，转人工审核",
  K3_RULE_DELAY: "触发提现风险规则（延迟），等到期复查",
  K3_RULE_FREEZE: "触发提现风险规则（冻结），需人工核实",
  K3_ROUTE_UNAVAILABLE: "提现风险规则暂时无法判断，已转人工复核",
  K4_RISK_SCORE_UNAVAILABLE: "风险分暂时算不出来，已转人工复核",
  WITHDRAWAL_PAYOUT_SUBMISSION_UNKNOWN: "打款结果未知，请勿重复放行",
  WITHDRAWAL_PAYOUT_PROVIDER_FAILED: "打款服务报告失败，等待人工处理",
  CREGIS_SIGN_REJECTED: "Cregis 签名被拒绝，这笔没有打出",
  CREGIS_AUDIT_REJECTED: "Cregis 审核被拒绝，这笔没有打出",
  CREGIS_AUDIT_CANCELLED: "Cregis 审核已取消，这笔没有打出",
  REORG_INVESTIGATING: "充值：链重组调查中，账户已冻结",
  PROVIDER_CONFLICT_HOLD: "充值：收款服务与链上记录冲突，账户已冻结",
  "K1 cluster freeze": "关联账户群组冻结",
  // 账户冻结时没填理由，后端给这笔写的默认值（FinanceWithdrawalControlFacadeAdapter）。
  USER_STATUS_FROZEN: "账户被冻结，冻结时没写原因",
  "scheduled-review-due": "复查时间已到，转人工审核",
  ALLPAY_PAYOUT_REJECTED: "银行打款通道拒绝了这笔打款",
  ALLPAY_PAYOUT_FAILED: "银行打款通道打款失败",
  H1_COMPLIANCE_REVIEW_REQUIRED: "按当期合规要求，需人工审核",
};

const OPERATION_TEXT_LABELS: Record<string, string> = {
  REVIEW_REJECTED: "审核拒绝",
  ADDRESS_INVALID: "地址无效",
  EXTENDED_HOLD: "冷却中，等待复查",
  REVIEW_PENDING: "待审核",
  REVIEW_PASSED: "已放行",
  TX_ORPHANED: "打款异常，需人工核对",
  TX_FAILED: "打款失败",
  PROCESSING: "处理中",
  CONFIRMED: "已到账",
  REFUNDED: "已退款",
  SUBMITTED: "已提交",
  FROZEN: "冻结",
  SENT: "已发出",
  APPROVE: "放行",
  REJECT: "拒绝",
  DELAY: "延迟复查",
  UNFREEZE: "解冻",
  FREEZE: "冻结",
  REFUND: "退款",
  "withdraw.submitted": "提现已提交",
  "withdraw.review_due": "到期转人工复核",
  "withdraw.approved": "提现已放行",
  "withdraw.rejected": "提现已拒绝",
  "withdraw.delayed": "提现已延迟复查",
  "withdraw.frozen": "提现已冻结",
  "withdraw.sent": "提现已发出",
  "withdraw.confirmed": "提现已确认到账",
};

const OPERATION_CODE_LABELS: Record<string, string> = { ...OPERATION_TEXT_LABELS, ...FAILURE_REASON_LABELS };
const OPERATION_CODE_PATTERN = new RegExp(`(^|[^A-Za-z0-9_])(${Object.keys(OPERATION_CODE_LABELS)
  .sort((left, right) => right.length - left.length)
  .map((code) => code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|")})(?![A-Za-z0-9_])`, "g");

function operationalText(value?: string) {
  const raw = value?.trim();
  if (!raw) return "—";
  if (FAILURE_REASON_LABELS[raw]) return FAILURE_REASON_LABELS[raw];
  if (ADMIN_ERROR_MESSAGES[raw]) return ADMIN_ERROR_MESSAGES[raw];
  let result = raw.replace(/(^|;)(K4_MANUAL|K4_HIGH_PRIORITY|K4_ESCALATED):(\d+)(?=;|$)/g,
    (_, separator: string, code: string, score: string) => `${separator && "；"}${({
      K4_MANUAL: "风险分需要人工审核",
      K4_HIGH_PRIORITY: "风险分偏高，需优先人工审核",
      K4_ESCALATED: "风险分很高，需加强人工审核",
    } as Record<string, string>)[code]}（评分 ${score}）`);
  // 风险路由 K3_ROUTE:{动作}:{规则号} 只写动作，规则号留在原始记录（TX-05）。
  result = result.replace(/(^|[^A-Za-z0-9_])K3_ROUTE:(pass|delay|manual|freeze)(?::[A-Za-z0-9_-]+)?(?![A-Za-z0-9_])/g,
    (_, separator: string, action: string) => `${separator === ";" ? "；" : separator}风险规则：${routeLabel(action)}`);
  // 命中文本「{维度}规则命中:{条件} -> {动作}」里的条件是规则现在的配置，不是这笔命中时的，只写维度和动作；原值留在原始记录（TX-09）。
  result = result.replace(/规则命中:.+? -> (pass|delay|manual|freeze)(?![A-Za-z0-9_])/g, (_, action: string) => `规则命中 → ${routeLabel(action)}`);
  // 只换完整的码：CREGIS_SIGN_REJECTED 里的 REJECT 不是「拒绝」。
  result = result.replace(OPERATION_CODE_PATTERN, (_, separator: string, code: string) => `${separator}${OPERATION_CODE_LABELS[code]}`);
  if (result === raw && /^[A-Z0-9_.:-]+$/i.test(raw)) {
    return "原因未知，请联系值班人员";
  }
  if (!/[\u3400-\u9fff]/.test(result) && /[A-Z_]/i.test(result)) {
    return "说明未知，请联系值班人员";
  }
  return result;
}

/** 命中记录是「{规则号}:{动作}@{时间}」，多条用「, 」连（WithdrawalOrderMapper hit_rules）。只写动作和时间，规则号留在原始记录（TX-05）。 */
function ruleSummary(value?: string) {
  const entries = (value ?? "").split(", ").map((entry) => entry.trim()).filter(Boolean);
  if (!entries.length) return "无";
  return entries.map((entry) => {
    const hit = /^[^:@]+:(pass|delay|manual|freeze)@(.+)$/.exec(entry);
    return hit ? `${routeLabel(hit[1])}（${hit[2]}）` : operationalText(entry);
  }).join("、");
}

/** 风险原因一条规则一条：K3/K4 路由串用「;」分段（riskRouteEvidence），命中文本用「 | 」分条（hit_reasons）；
 * 命中条件里本身有「;」（地址信誉），所以只有全是路由段时才按「;」拆。 */
function riskReasons(row: D2Withdrawal) {
  const raw = (row.riskReason ?? "").trim();
  const route = raw.split(/\s*;\s*/);
  const parts = route.every((part) => /^(K3_ROUTE:|K4_)/.test(part)) ? route : raw.split(" | ");
  return parts.map((part) => part.trim()).filter(Boolean).map(operationalText);
}

/** 命中规则的白话：优先用风险原因，没有可读的原因时用命中记录。 */
function hitRuleReasonsText(row: D2Withdrawal, omit?: string) {
  const all = riskReasons(row);
  // 判断要点已经写了风险路由，同一句不再写一遍（DT-12）。
  const reasons = all.filter((reason) => reason !== omit);
  if (all.length && !reasons.length) return "无";
  return !reasons.length || reasons.some((reason) => reason.includes("未知")) ? ruleSummary(row.hitRules) : reasons.join("、");
}

function hitRuleIds(row: D2Withdrawal) {
  // 命中快照是「规则编号:动作@时间」，旧决策也可能只返回规则编号。
  return Array.from(new Set((row.hitRules ?? "").split(",").flatMap((entry) => {
    const id = /^(WR-[A-Z0-9-]+)(?=:|$)/.exec(entry.trim())?.[1];
    return id ? [id] : [];
  })));
}

function hitRulesText(row: D2Withdrawal) {
  const reasons = hitRuleReasonsText(row);
  const ids = hitRuleIds(row);
  return ids.length ? (reasons === "无" ? ids.join("、") : `${reasons} · ${ids.join("、")}`) : reasons;
}

/** 通过时折叠只显示结论，其余情况按实际列出的风险原因计数。 */
function listedRiskHits(row: D2Withdrawal) {
  const reasons = riskReasons(row);
  const route = (row.k3RiskRoute ?? "").toLowerCase();
  const routeText = `风险规则：${routeLabel(row.k3RiskRoute)}`;
  if (["pass", "fast-pass"].includes(route) && reasons.every((reason) => reason === routeText)) return null;
  // 没有可读的风险原因时「风险」一行退回命中记录，这里也按命中记录一条一条列，条数和那一行一致。
  const others = reasons.filter((reason) => reason !== routeText);
  if (others.length && !others.some((reason) => reason.includes("未知"))) return reasons;
  const hits = (row.hitRules ?? "").split(", ").map((entry) => entry.trim()).filter(Boolean).map((entry) => ruleSummary(entry));
  return hits.length ? [...reasons.filter((reason) => !reason.includes("未知")), ...hits] : reasons;
}

const REJECT_REASON_LABELS: Record<string, string> = { RISK_HIT: "触发风控规则", ADDRESS_RISK: "地址风险", DATA_MISMATCH: "资料不符", USER_CANCELLED: "用户申诉撤回", OTHER: "其他" };

const REVIEW_NOTE_KEYS = ["code", "holdDays", "period", "owner", "reviewAt"];

/** 后端把审核表单按 code、holdDays、period、owner、reviewAt 的顺序拼在说明后面（OpsFinanceService.d2FailureReason）。
 * 从右往左认：键只认这五个、各一次、顺序倒着退，遇到不符合的段就停，左边整段都是运营原话，原样显示，只翻系统字段（TX-06）。
 * 原话里也可能有「 | 」和「owner=」。一个系统字段都认不出时整串照旧过字典。原始串放第三层。 */
function reviewNoteText(value?: string, omitPeriod = false) {
  const parts = (value ?? "").split(" | ");
  const fields: [string, string][] = [];
  for (let rank = REVIEW_NOTE_KEYS.length; parts.length > 1;) {
    const field = parts[parts.length - 1];
    const index = REVIEW_NOTE_KEYS.indexOf(field.slice(0, field.indexOf("=")));
    if (index < 0 || index >= rank) break;
    rank = index;
    fields.unshift([REVIEW_NOTE_KEYS[index], field.slice(field.indexOf("=") + 1)]);
    parts.pop();
  }
  if (!fields.length) {
    // 没有系统字段时，只有整串是一个码、风险路由串或命中文本才翻；其余有空格或中文的是一句原话，原样显示，原话里引用的码不改写（TX-06）。
    const raw = (value ?? "").trim();
    const coded = Boolean(OPERATION_CODE_LABELS[raw] || ADMIN_ERROR_MESSAGES[raw])
      || raw.split(/\s*;\s*/).every((part) => /^(K3_ROUTE:|K4_)/.test(part))
      || raw.split(" | ").every((part) => /^\S+规则命中:.+ -> (pass|delay|manual|freeze)$/.test(part));
    // 只有字母、带小写的单词（如运营填的 Duplicate）是原话，不当未知码；全大写、带下划线或数字的才按码处理。
    const word = /^[A-Za-z]*[a-z][A-Za-z]*$/.test(raw);
    return coded || (!word && !/[\s\u3400-\u9fff]/.test(raw)) ? operationalText(raw) : raw;
  }
  const note = parts.join(" | ");
  const facts = fields.flatMap(([key, fact]) => {
    if (key === "code") return [`拒绝原因：${REJECT_REASON_LABELS[fact] ?? "未知"}`];
    if (key === "holdDays") return [`等待 ${fact} 天`];
    if (key === "period") return omitPeriod ? [] : [`冻结期限：${freezePeriodLabel(fact)}`];
    if (key === "owner") return [`责任人：${fact}`];
    return [];
  });
  return [note.trim(), ...facts].filter(Boolean).join("；") || "—";
}

const INDEFINITE_FREEZE = "INDEFINITE";
const INDEFINITE_FREEZE_LABEL = "无限期冻结";

function isIndefinitelyFrozen(row: D2Withdrawal): boolean {
  return row.status.toUpperCase() === "FROZEN" && row.freezePeriod.toUpperCase() === INDEFINITE_FREEZE;
}

function lifecycleSummary(row: D2Withdrawal) {
  if (erc20ConfirmationLost(row)) return "链上确认已丢失，资金保持冻结并继续占用提现额度，禁止退款，需核对链上结果。";
  const indefinite = isIndefinitelyFrozen(row);
  const reason = reviewNoteText(row.failureReason, indefinite);
  if (indefinite) {
    return reason === "—" ? INDEFINITE_FREEZE_LABEL : `${INDEFINITE_FREEZE_LABEL} · ${reason}`;
  }
  if (reason !== "—") return reason;
  if (["EXTENDED_HOLD", "DELAYED"].includes(row.status.toUpperCase())) return "等待复查时间，到期后系统自动处理";
  if (row.status.toUpperCase() === "FROZEN") return row.frozenByAccount === true ? "资金已冻结" : "资金已冻结，解冻或到复查时间后回到待审核";
  // 旧单解冻时后端清空过原因（BUG-292），门槛由后端判定，按这条写回来。
  if (["REVIEW_PENDING", "REVIEWING"].includes(row.status.toUpperCase()) && row.addressVerificationRequired) return FAILURE_REASON_LABELS.A3_STRONG_REVIEW_THRESHOLD;
  return STATUS_EXPLAIN[row.status.toUpperCase()]?.split("。")[0] ?? "正常处理中";
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  D2_WITHDRAWAL_SUBMITTED: "提现已提交",
  D2_WITHDRAWAL_REVIEW_APPROVE: "放行", D2_WITHDRAWAL_REVIEW_REJECT: "拒绝", D2_WITHDRAWAL_REVIEW_REJECTED: "拒绝并退回",
  D2_WITHDRAWAL_REVIEW_DELAY: "延迟", D2_WITHDRAWAL_REVIEW_FREEZE: "冻结", D2_WITHDRAWAL_REVIEW_UNFREEZE: "解冻", D2_WITHDRAWAL_REVIEW_REFUND: "手动退款",
  D2_WITHDRAWAL_REVIEW_CLOSE: "结束本单", D2_WITHDRAWAL_REVIEW_REFUND_CLOSE: "退款并结束",
  D2_WITHDRAWAL_REVIEW_DUE: "到期转人工复核", D2_WITHDRAWAL_REVIEW_BLOCKED: "放行被系统拦下",
  D2_WITHDRAWAL_BATCH_APPROVE: "批量放行", D2_WITHDRAWAL_BATCH_REJECT: "批量拒绝", D2_WITHDRAWAL_BATCH_DELAY: "批量延迟", D2_WITHDRAWAL_BATCH_FREEZE: "批量冻结",
  D2_WITHDRAWAL_COOLDOWN_AUTO_APPROVED: "冷却到期，系统自动放行", D2_WITHDRAWAL_COOLDOWN_DELAYED: "冷却到期，转延迟复查", D2_WITHDRAWAL_COOLDOWN_FROZEN: "冷却到期，转冻结核实",
  D2_WITHDRAWAL_CHAIN_CONFIRMED: "链上已确认",
  D5_WITHDRAWAL_PAYOUT_CLOSED_RECEIPT_CONFLICT: "结束后收到打款结果", D2_CREGIS_PAYOUT_CLOSED_RECEIPT_RECONCILED: "已重查 Cregis 原单",
  BANK_PAYOUT_QUERY_RECOVERY: "查询银行原单",
};

/** 操作记录是 {内部码}@{时间} | …，内部码不给运营看（DP-30）。没有操作人就不写（VS-109）。 */
function auditTrailEntries(value: string | undefined): TimelineEntry[] {
  if (!value?.trim()) return [];
  return value.split(" | ").filter(Boolean).map((entry, index) => {
    const separator = entry.lastIndexOf("@");
    const code = separator < 0 ? entry : entry.slice(0, separator);
    const rawTime = separator < 0 ? "" : entry.slice(separator + 1);
    const fullTime = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(rawTime);
    const atLabel = /^\d{2}-\d{2} \d{2}:\d{2}$/.test(rawTime) ? rawTime : undefined;
    return { id: `${code}-${index}`, action: AUDIT_ACTION_LABELS[code] ?? "其他操作", actor: "", at: fullTime ? rawTime : "", atLabel,
      tone: /REJECT|BLOCKED|FAILED/.test(code) ? "danger" : /UNKNOWN|CONFLICT/.test(code) ? "warn" : undefined };
  });
}

/** 兼容含渠道的四段记录和旧三段记录；不从当前提现推测历史渠道。 */
function withdrawalHistoryRecords(value: string | undefined, currentNo: string | undefined): RecordListEntry[] {
  if (!value?.trim()) return [];
  return value.split(" | ").filter(Boolean).map((entry, index) => {
    const parts = entry.split("/");
    const [order, chain, status, facts] = parts.length === 4 ? parts : [parts[0], "", parts[1], parts[2]];
    const amount = /^([\d.]+) (\S+)@(.+)$/.exec(facts ?? "");
    if ((parts.length !== 3 && parts.length !== 4) || !amount) return { id: String(index), value: entry };
    return { id: `${order}-${index}`, value: amountText(Number(amount[1])), unit: amount[2],
      at: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(amount[3]) ? `${amount[3]}:00` : amount[3],
      object: chain ? chain === "BANK-VND" ? "越南银行卡" : chain.replace(/^USDT-/, "") : "渠道未提供",
      status: <>{order === currentNo && <><StatusTag tone="done">当前这笔</StatusTag>{" "}</>}<StatusTag tone={statusTone(status)}>{historyStatusLabel(status, chain || undefined)}</StatusTag></>, reference: order };
  });
}

function routeLabel(value?: string) {
  return ({ pass: "通过", delay: "延迟复查", manual: "人工复核", freeze: "冻结核实", "fast-pass": "小额免审" } as Record<string, string>)[value?.toLowerCase() ?? ""] ?? (value ? "未知" : "—");
}

function userStatusLabel(value?: string) {
  return ({ active: "正常", enabled: "正常", frozen: "冻结", banned: "封禁", restricted: "受限", disabled: "停用", locked: "锁定" } as Record<string, string>)[value?.toLowerCase() ?? ""] ?? (value ? "未知" : "—");
}

/** 列表「账户状态」格：状态标签，正常灰字加图标，冻结、受限橙黄，封禁红，和查找用户页同色（VS-17、VS-21、DT-13）；停用、锁定、未知按本页非正常一律橙黄。 */
function userStatusTag(value?: string) {
  if (!value) return <span className="rd-weak">—</span>;
  const key = value.toLowerCase();
  const [tone, icon]: [StateTone, LucideIcon] = key === "active" || key === "enabled" ? ["neutral", CheckCircle2]
    : key === "banned" ? ["danger", OctagonX] : key === "frozen" ? ["warn", Snowflake]
      : key === "restricted" || key === "locked" ? ["warn", Lock] : key === "disabled" ? ["warn", Ban] : ["warn", CircleHelp];
  return <StatusTag tone={tone} icon={icon}>{userStatusLabel(value)}</StatusTag>;
}

/** 后端在提交时记下当时的运营阶段：H1:M{第几月}:{P1–P6}（AppWithdrawalService）。 */
const H1_RHYTHM = /^H1:M([1-9]\d*):(P[1-6])$/;

function freezePeriodLabel(value?: string) {
  if (value?.toUpperCase() === INDEFINITE_FREEZE) return INDEFINITE_FREEZE_LABEL;
  const rhythm = H1_RHYTHM.exec(value ?? "");
  if (rhythm) return `按申请时的运营阶段（第 ${rhythm[1]} 月 · ${rhythm[2]}）`;
  return ({ "7D": "7 天", "14D": "14 天", "30D": "30 天", "45D": "45 天", LONG_TERM: "自定复查（到期回待审核）", SEVEN_DAYS: "7 天", K3_DELAY_ONCE: "到期复核后再延迟一次（以复查时间为准）" } as Record<string, string>)[value?.toUpperCase() ?? ""] ?? (value ? "未知" : "—");
}

/** 待审核是「要处理」列表的默认状态，灰字加时钟；颜色留给冻结、失败、异常这些例外（VS-21）。 */
function statusTone(status: string): StateTone {
  const value = status.toUpperCase();
  if (["CONFIRMED", "SUCCESS"].includes(value)) return "ok";
  if (value === "REFUNDED") return "done";
  if (["REVIEW_REJECTED", "REJECTED", "ADDRESS_INVALID", "TX_FAILED", "FAILED", "TX_ORPHANED", "DEAD"].includes(value)) return "danger";
  if (["REVIEW_PENDING", "REVIEWING"].includes(value)) return "neutral";
  if (value === "FROZEN") return "warn";
  return "progress";
}

/** 待审核行的第二行是套话，只给例外状态写说明。 */
function isReviewPending(status: string) {
  return ["REVIEW_PENDING", "REVIEWING"].includes(status.toUpperCase());
}

const STATUS_ICON: Record<string, LucideIcon> = { FROZEN: Lock, TX_ORPHANED: AlertTriangle, DEAD: AlertTriangle };

/** 状态的白话解释：这个状态意味着什么、下一步谁来做（DP-35）。内容来自下面的流转表和 actionCandidates。 */
const STATUS_EXPLAIN: Record<string, string> = {
  SUBMITTED: "用户刚提交，系统处理后转入待审核，不用操作。",
  REVIEW_PENDING: "等人工审核。有权限的人可以放行、延迟、冻结或拒绝。",
  EXTENDED_HOLD: "等待复查时间，到期后系统自动处理，不用操作。人工延迟的回到待审核；系统冷却的重新检查，通过就放行，否则转待审核、冻结或再延迟一次。",
  FROZEN: "资金已冻结。财务主管、风控主管或超级管理员解冻，或到复查时间，都回到待审核，不会直接打款。",
  REVIEW_PASSED: "审核已放行，等系统打款。打款前还能冻结。",
  PROCESSING: "系统正在打款，打款方未接手前还能冻结。",
  SENT: "已发给银行或链上，等结果。银行提现以支付商付款成功为完成。",
  CONFIRMED: "钱已到账，这笔已结束。",
  REVIEW_REJECTED: "审核已拒绝。确认钱没有打出去后手动退款。",
  ADDRESS_INVALID: "收款地址无效。确认钱没有打出去后手动退款。",
  FAILED: "打款失败。钱有没有退回用户余额，看下方打款渠道的核对结果。",
  TX_FAILED: "打款失败。钱有没有退回用户余额，看下方打款渠道的核对结果。",
  TX_ORPHANED: "打款结果不明，要人工核对。不要重新放行。",
  REFUNDED: "钱已退回用户余额，这笔已结束。",
};
/** 银行单拒绝时同一步就退款并转为已退款，后端也不给银行单写地址无效，银行单这两个状态都不给退款（后端 executeD2ReviewOnce）。停在这里的是旧记录，不凭状态码说钱已退回。 */
const BANK_STATUS_EXPLAIN: Record<string, string> = {
  REVIEW_REJECTED: "审核已拒绝。银行单拒绝时已同时退款，停在这一步的是旧记录。这里不能退款，联系值班人员核对钱的去向。",
  ADDRESS_INVALID: "收款地址无效。银行单这里不能退款，联系值班人员核对钱的去向。",
};
function statusExplainOf(row: D2Withdrawal) {
  const status = row.status.toUpperCase();
  return (row.chain === "BANK-VND" && BANK_STATUS_EXPLAIN[status]) || STATUS_EXPLAIN[status];
}
/** 随账户冻结（B233）：这里不能解冻，也不会到复查时间自动回待审核。 */
const ACCOUNT_FROZEN_EXPLAIN = "账户被冻结，这笔提现一起冻结。这里不能解冻，按冻结来源到对应页面解除。";
/** 冻结来源的叫法和「账户操作」页一致。 */
const FROZEN_SOURCE_LABEL: Record<string, string> = { C2: "账户操作页冻结", K1_CLUSTER: "多账户风险排查冻结", DEPOSIT_INCIDENT: "USDT 充值异常" };
/** 随账户冻结的单去哪解除（B233 D 节第 11 条）。目标页能不能进由页面判断，进不了只写页名（CP-30）。 */
function accountFrozenGuide(row: D2Withdrawal): { text: string; to?: { path: string; authority: string; href: string; label: string } } {
  if (row.frozenSource === "C2") return { text: "到「账户操作」解除这个账户的冻结。", to: { path: "/users/actions", authority: "user_c2_read", href: `/users/actions?userCode=${encodeURIComponent(row.userNo)}`, label: "去账户操作 →" } };
  if (row.frozenSource === "K1_CLUSTER") return { text: "到「多账户风险排查」解除这个账户组的冻结。", to: { path: "/risk/multi-account", authority: "risk_k1_read", href: "/risk/multi-account", label: "去多账户风险排查 →" } };
  if (row.frozenSource === "DEPOSIT_INCIDENT") return {
    text: "到「充值与收款对账」的「USDT 充值 › 异常处理」，处理完这次异常后提交解冻，另一位管理员复核后解除。",
    to: { path: "/finance/recon", authority: "finance_d1_read", href: "/finance/recon?tab=usdt&sub=exceptions", label: "去充值与收款对账 →" },
  };
  return { text: "冻结来源没能确认，联系值班人员核对。" };
}
/** actionBlockedReason 的八个码（B233 D 节第 9 条）：一句为什么，一句去哪核对，核对入口沿用详情里的 Cregis、银行核对区。码和原值只在「技术信息」（TX-16）。 */
function blockedReasonText(row: D2Withdrawal, code: string): { why: string; check: string } {
  const area = row.chain === "BANK-VND" ? "下方「银行打款」" : isCregisWithdrawal(row) ? "下方「Cregis 打款核对」" : "打款方";
  switch (code) {
    case "ERC20_CONFIRMATION_LOST": return { why: "这笔 ERC20 提现丢失了链上确认，继续冻结并占提现额度，不能退款或结束。", check: `到${area}核对链上结果。` };
    case "PAYOUT_EVIDENCE_CONFLICT": return { why: "打款结果的证据对不上，钱可能已经打出，要人工核对。", check: `到${area}核对原打款单，核对不清的联系值班人员。` };
    case "CREGIS_CID_MISSING": return { why: "已交给 Cregis 打款，但没有 Cregis 打款单号，系统没法自动查结果。", check: "到 Cregis 找到原打款单号，在下方「Cregis 打款核对」核对。" };
    case "BANK_MANUAL_REVIEW": return { why: "银行打款已转人工核查，系统不再自动查结果。", check: "到下方「银行打款」核对，有权限的人点「查询银行打款结果」。" };
    case "WAITING_CREGIS_RESULT": return { why: "已交给 Cregis 打款，系统在查结果，查到前不能结束。", check: "进度看下方「Cregis 打款核对」。" };
    case "WAITING_BANK_RESULT": return { why: "已交给银行打款，系统在查结果，查到前不能结束。", check: "进度看下方「银行打款」。" };
    case "AUTO_REFUND_UNPROVEN": return { why: "打款方已报失败，但找不到钱自动退回的凭证，不能直接结束。", check: "联系值班人员核对这笔的资金凭证。" };
    case "RESERVATION_UNPROVEN": return { why: "这笔冻结的提现金额核对不上，不能退款并结束。", check: "联系值班人员核对这笔的资金凭证。" };
    default: return { why: "这笔现在不能结束，系统没给出能看懂的原因。", check: "联系值班人员核对，原始信息在下方「技术信息」。" };
  }
}
function actionLabel(action: D2SingleReviewAction) {
  return ({ APPROVE: "放行", DELAY: "延迟", FREEZE: "冻结", UNFREEZE: "解冻", REJECT: "拒绝并退款", REFUND: "手动退款", RETRY_PAYOUT: "重新打款", ...CLOSE_LABEL })[action];
}

function isCloseAction(action?: D2SingleReviewAction): action is D2CloseAction {
  return action === "CLOSE" || action === "REFUND_CLOSE";
}

function withdrawalLabel(row: D2Withdrawal) {
  if (row.chain === "BANK-VND" && row.fundsReturned === false && ["FAILED", "TX_FAILED"].includes(row.status)) return statusLabel(row.status);
  return bankStatusLabel(row);
}

function isCregisWithdrawal(row: D2Withdrawal): boolean {
  return ["USDT-BEP20", "BEP20", "USDT-ERC20", "ERC20", "USDT-TRC20", "TRC20"].includes(row.chain);
}

function supportsIndefiniteFreeze(row: D2Withdrawal): boolean {
  return row.chain.startsWith("USDT-") && isCregisWithdrawal(row);
}

/** 现有动作的固定顺序。后端给了 allowedActions 时按这个顺序排，行里的主按钮不随后端数组的顺序变。 */
const REVIEW_ACTION_ORDER: readonly D2ReviewAction[] = ["APPROVE", "DELAY", "FREEZE", "REJECT", "UNFREEZE", "REFUND"];

function actionCandidates(row: D2Withdrawal, cregis?: D2CregisPayout | null): D2ReviewAction[] {
  // B233：后端给了 allowedActions（含空数组）就按它，不再自己猜；没有这个键时沿用下面的旧判断。
  const allowed = row.allowedActions;
  if (allowed) return REVIEW_ACTION_ORDER.filter((action) => allowed.includes(action));
  const status = row.status.toUpperCase();
  if (erc20ConfirmationLost(row)) return [];
  if (isCregisWithdrawal(row)) {
    if (cregis?.withdrawalNo === row.withdrawalNo && cregis.source === "provider") return [];
    if (["PROCESSING", "SENT", "CHAIN_SUBMITTED", "FAILED", "TX_FAILED", "TX_ORPHANED", "DEAD", "REVIEW_REJECTED", "REJECTED", "ADDRESS_INVALID"].includes(status)
        && (!cregis || cregis.withdrawalNo !== row.withdrawalNo)) return [];
  }
  if (row.chain === "BANK-VND" && ["PROCESSING", "FAILED", "TX_FAILED", "TX_ORPHANED", "REVIEW_REJECTED", "ADDRESS_INVALID", "DEAD"].includes(status)) return [];
  if (["REVIEW_PENDING", "REVIEWING"].includes(status)) return ["APPROVE", "DELAY", "FREEZE", "REJECT"];
  if (["EXTENDED_HOLD", "DELAYED"].includes(status)) return [];
  if (["REVIEW_PASSED", "PENDING_CHAIN", "PROCESSING"].includes(status)) return ["FREEZE"];
  if (status === "FROZEN") return ["UNFREEZE"];
  if (["REVIEW_REJECTED", "REJECTED", "ADDRESS_INVALID", "TX_FAILED", "FAILED", "TX_ORPHANED", "DEAD"].includes(status)) return ["REFUND"];
  return [];
}

/** 状态流转图。节点名取 STATUS_TABS（lib/admin/withdrawal-status）,分支与 actionCandidates 同一套判断。 */
const D2_HAPPY_PATH = ["SUBMITTED", "REVIEW_PENDING", "REVIEW_PASSED", "PROCESSING", "SENT", "CONFIRMED"];
/** 终态:走到这里就结束,没有出边是对的,不该被下面的死结自检报出来。 */
const D2_TERMINAL = new Set(["CONFIRMED", "REFUNDED"]);
const D2_BRANCHES: { from: string[]; trigger: string; to: string[]; note: string }[] = [
  { from: ["REVIEW_PENDING"], trigger: "点「延迟」", to: ["EXTENDED_HOLD"], note: "操作时要填复查时间" },
  { from: ["EXTENDED_HOLD"], trigger: "等到复查时间", to: ["REVIEW_PENDING", "REVIEW_PASSED", "FROZEN"], note: "人工延迟的回到待审核。系统冷却的重新检查，通过就放行，否则转待审核、冻结或再延迟一次。不用操作" },
  { from: ["REVIEW_PENDING", "REVIEW_PASSED", "PROCESSING"], trigger: "点「冻结」", to: ["FROZEN"], note: "打款前都可以冻结" },
  { from: ["FROZEN"], trigger: "点「解冻」", to: ["REVIEW_PENDING"], note: "回到待审核重新决定。随账户冻结的单这里不能解冻，按冻结来源到对应页面解除" },
  { from: ["FROZEN"], trigger: "等到复查时间", to: ["REVIEW_PENDING"], note: "有复查时间的冻结单到期自动回到待审核；随账户冻结的单不会" },
  { from: ["FROZEN"], trigger: "点「退款并结束」", to: ["REFUNDED"], note: "只用于还没交给打款方、冻结的提现金额核对得上的单。申请金额和 UVT 抵扣全额退回用户余额，不再打款" },
  { from: ["REVIEW_PENDING"], trigger: "点「拒绝并退款」", to: ["REFUNDED"], note: "要选拒绝原因分类，申请金额全额退回用户余额" },
  { from: ["SENT"], trigger: "收到打款结果", to: ["ADDRESS_INVALID", "TX_FAILED", "TX_ORPHANED"], note: "按银行或链上的结果处理，结果不明时继续核对" },
  { from: ["REVIEW_REJECTED"], trigger: "手动退款", to: ["REFUNDED"], note: "仅 USDT 历史遗留记录；提交前先确认钱没有打出去。银行单拒绝时已同时退款" },
  { from: ["TX_FAILED"], trigger: "点「结束本单」", to: ["REFUNDED"], note: "只用于打款方证实失败、钱已自动退回用户余额的单（USDT 和银行卡）。不动钱，也不再打款" },
  { from: ["TX_FAILED"], trigger: "点「重新打款」", to: ["REVIEW_PASSED"], note: "只用于打款方证实失败、钱已自动退回的 USDT 单。按原单从用户余额再扣原金额和 UVT 抵扣，按原地址重新打款；放行检查全部重跑，大额只给财务主管" },
  { from: ["ADDRESS_INVALID", "TX_FAILED", "TX_ORPHANED"], trigger: "手动退款", to: ["REFUNDED"], note: "只用于没有自动退回记录的旧单，银行单和交给 Cregis 打款的单不给；ERC20 丢失链上确认时冻结并继续占额度，禁止退款；提交前先确认钱没有打出去" },
];

function StatusFlowChip({ code }: { code: string }) {
  return <StatusTag tone={statusTone(code)}>{STATUS_CN[code] ?? code}</StatusTag>;
}

function D2StatusFlow() {
  const drawn = new Set([...D2_HAPPY_PATH, ...D2_BRANCHES.flatMap((b) => [...b.from, ...b.to])]);
  const undrawn = Object.keys(STATUS_CN).filter((code) => !drawn.has(code));
  // 「画上了」不等于「说清楚了」:只查节点在不在,查不出「有入边没出边」的死结 ——
  // 而死结恰恰是最误导的形态(图看着完整,读的人却找不到这个状态之后会怎样)。
  const hasOutEdge = new Set([
    ...D2_HAPPY_PATH.slice(0, -1),
    ...D2_BRANCHES.flatMap((b) => b.from),
  ]);
  const deadEnds = [...drawn].filter((code) => !D2_TERMINAL.has(code) && !hasOutEdge.has(code));
  return (
    <Fold title="提现状态怎么流转" summary={`共 ${Object.keys(STATUS_CN).length} 个状态，和上方筛选项一致`} icon={Route}>
      <div className="rd-flow">
        <span>正常流程：</span>
        {D2_HAPPY_PATH.map((code, index) => (
          <span key={code} className="rd-flow-step">
            {index > 0 && <span aria-hidden>→</span>}
            <StatusFlowChip code={code} />
          </span>
        ))}
      </div>
      <Table label="提现状态流转">
        <thead><tr><Th>从哪个状态</Th><Th>发生什么</Th><Th>去哪个状态</Th></tr></thead>
        <tbody>
          {D2_BRANCHES.map((branch) => (
            <Tr key={`${branch.from.join("+")}-${branch.trigger}`}>
              <Td><span className="rd-flow">{branch.from.map((code) => <StatusFlowChip key={code} code={code} />)}</span></Td>
              <Td>{branch.trigger}<p className="rd-note">{branch.note}</p></Td>
              <Td><span className="rd-flow">{branch.to.map((code) => <StatusFlowChip key={code} code={code} />)}</span></Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      {undrawn.length > 0 && <Notice tone="warn">以下状态还没画进图里：{undrawn.map((code) => STATUS_CN[code]).join("、")}。</Notice>}
      {deadEnds.length > 0 && <Notice tone="warn">以下状态没写之后会怎样：{deadEnds.map((code) => STATUS_CN[code] ?? code).join("、")}。</Notice>}
    </Fold>
  );
}
/** 风险分跟在档后面或写在「风险」下面，只写「3 分」，不再重复「风险分」（TX-40）。 */
function k4RiskText(row: D2Withdrawal) {
  return row.riskScore === null ? "—" : `${row.riskScore} 分`;
}

function routingPriority(row: D2Withdrawal) {
  return row.routingPriority || "UNAVAILABLE";
}

function routingPriorityLabel(row: D2Withdrawal) {
  return ({
    ESCALATED: "加强审核", HIGH: "高优先", NORMAL: "常规", LOW: "低优先", UNAVAILABLE: "暂无法判断",
  } as const)[routingPriority(row)] ?? "暂无法判断";
}

/** 风险等级是状态：加强审核红，高优先和算不出分橙黄，常规不上色（VS-20）。 */
function routingPriorityTone(row: D2Withdrawal): StateTone | undefined {
  const priority = routingPriority(row);
  if (priority === "ESCALATED") return "danger";
  if (priority === "HIGH" || priority === "UNAVAILABLE") return "warn";
  return undefined;
}
function routingUnavailable(row: D2Withdrawal) {
  return row.riskScore === null || routingPriority(row) === "UNAVAILABLE";
}

/**
 * 批量可执行判定 —— 勾选框禁用态与真正提交的 ids 共用这一处判定(两套判定必然漂移)。
 * 未选择动作时允许先勾选具备任一可用批量动作的行；真正提交时仍按已选动作再次收窄。
 */
function batchSelectable(row: D2Withdrawal, action: D2BatchAction | "", allowedActions: readonly D2BatchAction[], approveBlock: (row: D2Withdrawal) => string | undefined) {
  const candidates = action ? [action] : allowedActions;
  return candidates.some((candidate) => allowedActions.includes(candidate)
    && actionCandidates(row).includes(candidate)
    && !(candidate === "APPROVE" && (row.chain === "BANK-VND" || approveBlock(row))));
}

/**
 * 批量提交面 = 当前筛选后可见 ∩ 已勾选 ∩ 对当前动作可执行。
 * 「已选 N 笔」、批量按钮禁用态、确认弹窗笔数、真正提交的 ids 全部由这一处派生 ——
 * 否则前端筛选把行藏起来后,selected 里的隐藏行仍会被提交(运营看到 3 笔、实际提交 10 笔)。
 */
function batchTargets(visible: D2Withdrawal[], selectedIds: Set<string>, action: D2BatchAction | "", allowedActions: readonly D2BatchAction[], approveBlock: (row: D2Withdrawal) => string | undefined) {
  return visible.filter((row) => selectedIds.has(row.withdrawalNo) && batchSelectable(row, action, allowedActions, approveBlock));
}

function batchAmounts(action: D2BatchAction, targets: D2Withdrawal[], canPreviewApproval: boolean) {
  const approve = action === "APPROVE";
  const manual = approve ? targets.filter((row) => row.addressVerificationRequired === true) : [];
  const executable = approve ? targets.filter((row) => row.addressVerificationRequired === false) : targets;
  const threshold = targets[0]?.strongReviewThresholdUsdt;
  const thresholdKnown = threshold != null && targets.every((row) =>
    row.strongReviewThresholdUsdt === threshold && row.addressVerificationRequired !== null);
  const executableCount = !approve || canPreviewApproval && thresholdKnown ? executable.length : undefined;
  const amount = executableCount === undefined ? undefined : sumDecimalAmounts(executable.map((row) => row.amountDecimal));
  const manualAmount = manual.length ? sumDecimalAmounts(manual.map((row) => row.amountDecimal)) : undefined;
  const manualText = !approve ? undefined : !thresholdKnown ? "大额会转单笔人工审核，不会批量放行"
    : manualAmount === undefined ? undefined : `${manual.length} 笔共 ${amountDisplay(manualAmount)} USDT 达到 ${amountText(threshold)} USDT，转单笔人工审核，不会批量放行`;
  return { executableCount, amount: amount === undefined ? undefined : amountDisplay(amount), amountRaw: amount, manual, manualText };
}

/** 确认框短标题：动作加对象，按钮名不能直接拼（VS-101）。 */
const REVIEW_TITLE: Record<D2ReviewAction, string> = { APPROVE: "放行提现", DELAY: "延迟提现", FREEZE: "冻结提现", UNFREEZE: "解冻提现", REJECT: "拒绝提现并退款", REFUND: "手动退款" };

/** 确认框的影响和提交前检查，写这个操作的真实影响（OP-51、OP-53）。 */
const REVIEW_BRIEF: Record<D2ReviewAction, { impact: string; check: string }> = {
  APPROVE: { impact: "确认后系统把钱打给用户，打款成功才算完成。", check: "核对用户、金额、收款信息和命中的风险规则，理由写清依据或工单号。" },
  DELAY: { impact: "暂不打款，到复查时间自动回到待审核。", check: "复查时间跟着等待天数走，手动改过要核对，理由写清依据或工单号。" },
  FREEZE: { impact: "冻结资金、不会打款，到复查时间回到待审核。", check: "核对冻结期限、责任人和复查时间，理由写清依据或工单号。" },
  UNFREEZE: { impact: "这笔回到待审核重新决定，不会直接打款。", check: "确认冻结的原因已经核实，理由写清依据或工单号。" },
  REJECT: { impact: "申请金额全额退回用户余额，手续费不扣。", check: "核对用户和拒绝原因，理由写清依据或工单号。" },
  REFUND: { impact: "申请金额全额退回用户余额，手续费不扣。", check: "先到打款方和账单确认钱没有打出去，理由写清依据或工单号。" },
};

const INDEFINITE_FREEZE_BRIEF = {
  impact: "冻结资金、不会打款，需手动解冻后回到待审核。",
  check: "核对冻结期限和责任人，理由写清依据或工单号。",
};

/** 确认框常显的「能否撤销」（OP-47）。拒绝和退款收不回来，写成标题下的「不能撤销」标签，不写这一行（VS-106）。 */
const REVIEW_UNDO: Partial<Record<D2ReviewAction, string>> = {
  APPROVE: "打款前可以冻结，打款后不能撤销",
  DELAY: "到复查时间前不能改",
  FREEZE: "可以解冻",
  UNFREEZE: "回到待审核后可以重新决定",
};

/** 「能否撤销」这一行的颜色（VS-106）：打款后才收不回来用橙黄，能改回来的不上色。 */
const REVIEW_UNDO_TONE: Partial<Record<D2ReviewAction, StateTone>> = { APPROVE: "warn" };

/** 生效方式写在标题下面，收不回来的再加「不能撤销」（VS-106）。 */
function reviewEffect(action: D2ReviewAction) {
  return <><StatusTag tone="progress" filled>立即生效</StatusTag>{(action === "REJECT" || action === "REFUND") && <IrreversibleTag />}</>;
}

/** 复查时间怎么定，收进字段名旁的提示图标（DP-06）。 */
const REVIEW_TIME_EXPLAIN: Partial<Record<D2ReviewAction, string>> = {
  DELAY: "复查时间跟着等待天数走。手动改过就保留，和等待天数最多差一天。",
  FREEZE: "复查时间跟着冻结期限走。手动改过就保留，和期限最多差一天。自定复查时间须在未来 1–365 天内，默认 7 天后。",
};

/** 谁能处理：按角色权限种子和后端的角色校验写（B9）。 */
const ACTION_ROLE: Record<D2ReviewAction, string> = {
  APPROVE: "财务、财务主管或超级管理员",
  DELAY: "财务、财务主管、风控、风控主管或超级管理员",
  REJECT: "财务、财务主管、风控、风控主管或超级管理员",
  FREEZE: "财务主管、风控主管或超级管理员",
  UNFREEZE: "财务主管、风控主管或超级管理员",
  REFUND: "财务主管或超级管理员",
};

/**
 * B233 的两个收尾动作。D2ReviewAction 不加这两个码：现有的提交、重试和批量都不认它们，接通前不会被现有写入口带出去。
 */
const CLOSE_ACTION_ORDER: readonly D2CloseAction[] = ["REFUND_CLOSE", "CLOSE"];
const CLOSE_LABEL: Record<D2CloseAction, string> = { CLOSE: "结束本单", REFUND_CLOSE: "退款并结束" };
const CLOSE_TITLE: Record<D2CloseAction, string> = { CLOSE: "结束这笔提现", REFUND_CLOSE: "退款并结束这笔提现" };
/** 影响和提交前检查按 D2 说明 5.2 的确认框文案表（OP-51、OP-53）。影响句按这笔写；钱已退回、账户状态只在事实区说一次（VS-105、DT-12）。 */
function closeBrief(row: D2Withdrawal, action: D2CloseAction) {
  return action === "CLOSE"
    ? { impact: "这笔结束，不再打款，不动钱。", check: "理由写清为什么不再重打，如账户已封禁。" }
    : { impact: `申请金额${row.nexBurned > 0 ? "和 UVT 抵扣" : ""}全额退回用户余额，这笔结束，不会打款。`, check: "确认这笔不会再处理，理由写清依据或工单号。" };
}
/** B233 C.6：权限码和角色共同决定能否操作。 */
const CLOSE_AUTHORITY: Record<D2CloseAction, string> = { CLOSE: "finance_d2_withdrawal_refund", REFUND_CLOSE: "finance_d2_withdrawal_unfreeze" };
const CLOSE_ROLE: Record<D2CloseAction, string> = { CLOSE: "财务主管或超级管理员", REFUND_CLOSE: "财务主管、风控主管或超级管理员" };

/** 后端 allowedActions 里的收尾动作；没有这个键（现在的后端）时一个都没有。 */
function closeCandidates(row: D2Withdrawal): D2CloseAction[] {
  const allowed = row.allowedActions;
  return allowed ? CLOSE_ACTION_ORDER.filter((action) => allowed.includes(action)) : [];
}

// D2: B235 单笔新增候选，批量仍沿用四个既有动作。
function retryCandidate(row: D2Withdrawal) {
  return row.allowedActions?.includes("RETRY_PAYOUT") === true;
}
/** 影响和提交前检查按 D2 说明 5.2 确认框文案表「重新打款」行（OP-51、OP-53）；没有 UVT 抵扣的单不写那一段。 */
function retryBrief(row: D2Withdrawal) {
  return {
    impact: `按原单从用户余额再扣 ${amountText(row.amount)} ${row.asset}${row.nexBurned > 0 ? ` 和 ${row.nexBurned} UVT 抵扣` : ""}，按原地址重新打款；成功才算完成，再失败的系统自动退回，结果不明的转人工核对。`,
    check: "先确认上次失败的原因已经排除，理由写清依据或工单号。",
  };
}
/** 大额只给财务主管，超管也不行（B235 规则 3）。后端的原因码不含操作人角色，页面按 addressVerificationRequired 判断。 */
const RETRY_LARGE_ROLE = "大额重新打款只给财务主管。";
/** 开框后提现强审门槛下调，这笔变成大额，提交被拒：说清本次没有重新打款和下一步（B235 规则 3、OP-97、TX-12）。 */
const RETRY_BECAME_LARGE = "提现强审门槛变了，这笔现在按大额处理，本次没有重新打款。关闭后重新打开，核对地址与风险信息后再提交。";
const RETRY_BECAME_LARGE_ROLE = "提现强审门槛变了，这笔现在按大额处理，本次没有重新打款；大额重新打款只给财务主管。";
/**
 * retryPayoutBlockedReason（B235 规则 10）：一句话写为什么不能重打、去哪处理，常显在按钮旁（OP-126）。
 * 第 3、5 类透传当前风险和风险披露的码，只收录了常见的，其余写兜底句；码和原值只在「技术信息」（TX-16）。
 */
function retryBlockedText(code: string, fallback = "现在不能重新打款，系统没给出能看懂的原因；联系值班人员核对，原始信息在下方「技术信息」。") {
  switch (code) {
    case "H1_WITHDRAWAL_DIAL_UNAVAILABLE": return "当前运营阶段的提现设置读不到，不能重新打款；到「运营阶段设置」核对当月设置。";
    case "A3_STRONG_REVIEW_THRESHOLD_UNAVAILABLE": return "提现强审门槛读不到，分不清是不是大额，不能重新打款；到「系统配置」核对提现强审门槛。";
    case "K4_RISK_SCORE_UNAVAILABLE": return "这笔现在的风险分算不出来，不能重新打款；稍后刷新再看，一直算不出来时联系风控值班人员。";
    case "K3_WITHDRAWAL_FACTS_UNAVAILABLE": return "这笔现在的风险资料读不到，不能重新打款；稍后刷新再看，一直读不到时联系风控值班人员。";
    case "K3_WITHDRAWAL_DECISION_UNAVAILABLE": return "这笔现在的风险规则结论拿不到，不能重新打款；稍后刷新再看，一直拿不到时联系风控值班人员。";
    case "K3_CURRENT_ROUTE_REQUIRES_FREEZE": return "按现在的提现风险规则，这笔要冻结核验，不能重新打款；到「提现风险规则」核对命中的规则。";
    case "K3_CURRENT_ROUTE_REQUIRES_DELAY": return "按现在的提现风险规则，这笔要延迟复查，不能重新打款；到「提现风险规则」核对命中的规则。";
    case "RISK_DISCLOSURE_ACK_REQUIRED": return "用户还没确认现行的风险披露，不能重新打款；用户在 App 里确认后再重打，披露内容在「法律条款与风险披露」。";
    case "WITHDRAWAL_KILL_SWITCH_DISABLED": return "提现已关停，不能重新打款；到「紧急停用开关」恢复提现后再重打，结束本单照常可用。";
    case "WITHDRAWAL_GEO_BLOCKED": return "用户所在地区现在不能提现，不能重新打款；到「地区访问限制」核对。";
    case "WITHDRAWAL_SUBMISSION_TIME_UNAVAILABLE": return "原申请没有提交时间，算不了次数和冷却，不能重新打款；联系值班人员核对这笔的原始记录。";
    case "H1_COMPLIANCE_THRESHOLD_UNAVAILABLE": return "原申请当月的合规大额线读不到，不能重新打款；到「运营阶段设置」核对当月参数。";
    case "WITHDRAWAL_COOLDOWN_ACTIVE": return "这笔还在冷却期，不能重新打款；冷却结束后再重打。";
    case "COVERAGE_UNAVAILABLE": return "兑付覆盖率现在读不到，不能重新打款；稍后刷新再看，一直读不到时联系资金值班人员。";
    case "COVERAGE_BELOW_REDLINE": return "兑付覆盖率低于红线，不能重新打款；到「资金储备与应付款」补足储备后再重打。";
    case "WITHDRAWAL_DAILY_LIMIT_EXCEEDED": return "原申请超过用户当天的提现次数上限，不能重新打款；到「提现规则」核对每日次数。";
    case "WITHDRAWAL_USER_STATUS_BLOCKED": return "用户账户不是正常状态，不能重新打款；到「账户操作」核对，账户恢复正常后再重打。";
    case "WITHDRAWAL_CLUSTER_RESTRICTED": return "用户所在的账户组被限制提现，不能重新打款；到「多账户风险排查」核对。";
    case "WITHDRAWAL_WALLET_UNAVAILABLE": return "用户钱包现在读不到，不能重新打款；稍后刷新再看，一直读不到时联系值班人员。";
    case "D5_BALANCE_RATIO_INVALID": return "余额可提比例读不到或设置不对，不能重新打款；到「提现规则」核对余额可提上限。";
    case "WITHDRAWAL_BALANCE_LIMIT_EXCEEDED": return "用户现在可提现的 USDT 不够扣原申请金额，不能重新打款；余额够了再重打，不再打款的结束本单。";
    case "UVT_BALANCE_INSUFFICIENT": return "用户现在的 UVT 不够扣原单的 UVT 抵扣，不能重新打款；UVT 够了再重打，不再打款的结束本单。";
    case "NEWER_WITHDRAWAL_AFTER_FAILURE": return "用户在这笔失败后又提交过提现，不能重新打款；不再打款的结束本单。";
    default: return fallback;
  }
}
/** D2: B239 两种核对结论（D2 说明「待定与已定」第 7 项）。 */
const LATE_CONCLUSION_LABEL: Record<"NO_DUPLICATE" | "RECOVERED", string> = { NO_DUPLICATE: "没有重复到账", RECOVERED: "重复到账，已另行追回" };

const HOLD_DAYS = /^([1-9]|[1-3][0-9]|4[0-5])$/;
const HOLD_DAYS_ISSUE = "等待天数要是 1–45 的整数";

/** 延迟、冻结的时间校验，不过就不能提交。后端按同一规则拒绝（WITHDRAWAL_DELAY_LIFECYCLE_REQUIRED）。 */
function reviewTimeIssue(action: D2ReviewAction, value: BusinessFormValue) {
  // 等待天数自己的错写在字段下面，这里不重复。
  if (!value.reviewAt || (action === "DELAY" && !HOLD_DAYS.test(value.holdDays ?? ""))) return undefined;
  if (action === "FREEZE" && value.period === INDEFINITE_FREEZE) return undefined;
  const holdDays = Number(value.holdDays);
  const reviewAt = parseBusinessTime(value.reviewAt.length === 16 ? `${value.reviewAt}:00` : value.reviewAt);
  if (!Number.isFinite(reviewAt) || reviewAt <= Date.now()) return "复查时间须在未来，请调整。";
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: businessZone().zoneId, year: "numeric", month: "2-digit", day: "2-digit" });
  const days = (Date.parse(date.format(reviewAt)) - Date.parse(date.format(Date.now()))) / 86_400_000;
  if (value.period === "LONG_TERM") return days >= 1 && days <= 365 ? undefined : "自定复查时间须在未来 1–365 天内，请调整复查时间。";
  const expectedDays = action === "DELAY" ? holdDays : Number.parseInt(value.period, 10);
  return Math.abs(days - expectedDays) > 1 ? "复查时间和所选期限相差超过一天，请调整。" : undefined;
}

function actionBusinessForm(action: D2ReviewAction, addressVerificationRequired = false, allowIndefiniteFreeze = false): BusinessFormSpec | undefined {
  if (action === "REJECT") return {
    kind: "multi-field", title: "", fields: [
      { key: "reasonCode", label: "拒绝原因分类", inputKind: "select", required: true, options: ["RISK_HIT", "ADDRESS_RISK", "DATA_MISMATCH", "USER_CANCELLED", "OTHER"], mustChoose: true, optionLabels: REJECT_REASON_LABELS },
    ],
  };
  if (action === "DELAY" || action === "FREEZE") {
    let reviewAtEdited = false;
    return {
      kind: "multi-field", title: "",
      feedback: (value) => {
        const message = reviewTimeIssue(action, value) ?? "";
        return { message, invalid: Boolean(message) };
      },
      onFieldChange: (key, next) => {
        if (key === "reviewAt") reviewAtEdited = true;
        if (!reviewAtEdited && (key === "holdDays" || key === "period")) {
          const days = action === "DELAY" ? Number(next.holdDays) : next.period === "LONG_TERM" ? 7 : Number.parseInt(next.period, 10);
          if (Number.isInteger(days) && days >= 1 && days <= 45) return { ...next, reviewAt: reviewAtAfter(days) };
        }
        return next;
      },
      fields: [
        ...(action === "DELAY"
          ? [{ key: "holdDays", label: "等待天数", inputKind: "number" as const, required: true, wide: true, current: "7", pattern: HOLD_DAYS.source, patternMessage: HOLD_DAYS_ISSUE, help: "1–45 天" }]
          : [{
              key: "period", label: "冻结期限", inputKind: "select" as const, required: true, wide: true,
              options: ["7d", "14d", "30d", "45d", "LONG_TERM", ...(allowIndefiniteFreeze ? [INDEFINITE_FREEZE] : [])],
              optionLabels: { "7d": "7 天", "14d": "14 天", "30d": "30 天", "45d": "45 天", LONG_TERM: "自定复查（到期回待审核）", [INDEFINITE_FREEZE]: INDEFINITE_FREEZE_LABEL },
            }]),
        { key: "owner", label: "责任人", required: true, current: OPERATOR() },
        { key: "reviewAt", label: "复查时间", inputKind: "datetime-local", required: true, current: reviewAtAfter(7), help: "北京时间 UTC+8", explain: REVIEW_TIME_EXPLAIN[action], hiddenWhen: { key: "period", equals: INDEFINITE_FREEZE } },
      ],
    };
  }
  if (action === "REFUND") return {
    kind: "multi-field", title: "退款前核实", fields: [
      { key: "fundsVerified", label: "我已核实钱没有打出去", inputKind: "checkbox", required: true, wide: true, current: "" },
    ],
  };
  if (action === "APPROVE" && addressVerificationRequired) return {
    kind: "multi-field", title: "大额放行核实", fields: [
      { key: "addressVerified", label: "我已核对地址与风险信息", inputKind: "checkbox", required: true, wide: true, current: "" },
    ],
  };
  return undefined;
}

function businessInput(value?: BusinessFormValue): D2ReviewInput {
  const raw = (value ?? {}) as Record<string, unknown>;
  return {
    reason: "",
    reasonCode: typeof raw.reasonCode === "string" ? raw.reasonCode : undefined,
    holdDays: raw.holdDays === undefined ? undefined : Number(raw.holdDays),
    period: typeof raw.period === "string" ? raw.period : undefined,
    owner: typeof raw.owner === "string" ? raw.owner : undefined,
    reviewAt: raw.period !== INDEFINITE_FREEZE && typeof raw.reviewAt === "string" && raw.reviewAt ? raw.reviewAt : undefined,
    fundsVerified: raw.fundsVerified === true || raw.fundsVerified === "true",
    addressVerified: raw.addressVerified === true || raw.addressVerified === "true",
  };
}

function operationKey(scope: string) {
  const compactScope = scope.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 12);
  const uuid = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return `d2-${compactScope}-${uuid.replaceAll("-", "").slice(0, 16)}`;
}


type D2PendingCommand = PendingMutationRecord & {
  commandOrigin?: FundCommandOrigin;
  kind: "review" | "batch" | "cregis" | "bank" | "simulate" | "late-conflict";
  /** 待确认条上写的「做了什么」。 */
  label: string;
  /** 这次操作涉及的提现单，结果确认前这些单不能再操作（OP-93）。 */
  nos: string[];
  reason: string;
  operator: string;
  action?: D2SingleReviewAction;
  form?: BusinessFormValue;
  /** 单笔操作发出时的状态；当前状态变化不能证明原命令的结果。 */
  fromStatus?: string;
  providerCid?: string;
  version?: number;
  retryPayout?: Omit<D2RetryPayoutInput, "reason">;
  lateReview?: Omit<D2LateConflictReviewInput, "reason">;
};
type D2PendingExtra = PendingMutationExtra<D2PendingCommand>;
type D2InvestigationOutcome = FundInvestigationOutcome & { replayAuthorized?: boolean };

type ClosedCheckReceipt = { withdrawalNo: string; kind: "bank" | "cregis"; observed: string };
type ClosedCheckRead = { status: string } | { error: string } | null;
type ClosedChannelCheck = { receipt: ClosedCheckReceipt; withdrawal: ClosedCheckRead; channel: ClosedCheckRead };

function closedCheckLabel(receipt: ClosedCheckReceipt) {
  return receipt.kind === "bank" ? "已重查原单" : "已向打款方查询原单";
}

/** 查到的结果和现在的状态分开写（OP-87）。读失败的那一项不写在这句里：失败卡和「重试」就在旁边（DT-12）。 */
function closedCheckResult({ receipt, withdrawal, channel }: ClosedChannelCheck, recheckedAt?: string | null) {
  const now = (name: string, read: ClosedCheckRead) => !read ? `${name}正在读取…` : "status" in read ? `${name}「${read.status}」` : "";
  // 银行原单重查后，后端按规则保留银行子单的「打款失败」，那不是这次查到的结果（B239、R03）：只写重查完成和子单现状。
  if (receipt.kind === "bank") {
    const current = now("提现", withdrawal);
    return `${recheckedAt ? `重查时间 ${zonedTimeText(recheckedAt)}。` : ""}银行打款状态：${receipt.observed}。${current ? `现在${current}。` : ""}`;
  }
  const latest = [now("提现", withdrawal), now("打款", channel)].filter(Boolean).join("，");
  return `打款方查到「${receipt.observed}」。${latest ? `现在${latest}。` : ""}`;
}

/** 逐笔审核与批量审核共用一张表,靠 fingerprint 前缀分命名空间;刷新后仍能用同一命令号重试,
 *  避免运营在「结果未知」后重铸命令号导致重复放行 / 重复退款。原操作内容一起存，重试只能原样（OP-94）。 */
const pendingKeys = createPendingMutationStore<D2PendingCommand>({
  storageKey: "nexion-admin-d2-withdrawal-commands-v1",
  // 过期后不能再用原号重试，记录和对象锁都留着（OP-96）。
  retainExpiredRecords: true,
  // 批量重试直接用记录里的单号和内容，坏记录不能当原操作重发。
  isValidRecord: (record) => {
    if (record.action === "RETRY_PAYOUT" || record.kind === "late-conflict") {
      if (!Array.isArray(record.nos) || record.nos.length !== 1 || typeof record.nos[0] !== "string"
        || !record.nos[0] || typeof record.reason !== "string") return false;
      const [no] = record.nos;
      if (record.kind === "review" && record.action === "RETRY_PAYOUT") {
        const input = record.retryPayout;
        return !!input && Number.isSafeInteger(input.payoutAttemptNo) && input.payoutAttemptNo >= 1
          && (input.addressVerified === undefined || input.addressVerified === true)
          && record.fingerprint === retryPayoutScope(no, input.payoutAttemptNo);
      }
      const input = record.lateReview;
      return record.kind === "late-conflict" && !!input && typeof input.ref === "string" && !!input.ref
        && (input.conclusion === "NO_DUPLICATE" || input.conclusion === "RECOVERED")
        && record.fingerprint === lateReviewScope(no, input.ref);
    }
    if (record.kind !== "batch") return true;
    const action = record.action as D2BatchAction;
    return BATCH_ACTIONS.includes(action)
      && Array.isArray(record.nos) && record.nos.length > 0
      && record.nos.every((id) => typeof id === "string" && id.length > 0)
      && typeof record.reason === "string"
      && (record.form === undefined || !!record.form && typeof record.form === "object"
        && !Array.isArray(record.form) && Object.values(record.form).every((value) => typeof value === "string"))
      && record.fingerprint === batchScope(action, record.nos);
  },
});
/** 目标对象 id = 提现单号;动作类型 = APPROVE/REJECT/… —— 两者都进指纹,不同单不同动作不撞 key。 */
const reviewScope = (withdrawalNo: string, action: D2SingleReviewAction) => `review|${withdrawalNo}|${action}`;
const retryPayoutScope = (withdrawalNo: string, attemptNo: number) => `${reviewScope(withdrawalNo, "RETRY_PAYOUT")}|${attemptNo}`;
const lateReviewScope = (withdrawalNo: string, ref: string) => `late-conflict|${withdrawalNo}|${ref}`;
/** 批量的目标对象 = 本次提交的提现单号集合(排序后),动作类型同上。 */
const batchScope = (action: D2BatchAction, ids: string[]) => `batch|${action}|${[...ids].sort().join(",")}`;
const developmentSimulationScope = (withdrawalNo: string) => `simulate-due|${withdrawalNo}`;

/** 批量里没执行的单，按原因分组写清楚。 */
function batchConflictText(result: D2BatchResult) {
  const groups = new Map<string, string[]>();
  for (const conflict of result.conflicts) groups.set(conflict.reason, [...(groups.get(conflict.reason) ?? []), conflict.withdrawalId]);
  return [...groups].map(([reason, ids]) => `${ids.length} 笔（${ids.join("、")}）：${MOVED_STATE_CODES.includes(reason) ? "状态已变化 · " : ""}${displayAdminError(new Error(reason))}`).join("；");
}

function developmentSimulationEligible(row: D2Withdrawal) {
  return row.status.toUpperCase() === "EXTENDED_HOLD"
    && row.lifecycleOwner === "H1_PHASE_COOLDOWN"
    && row.previousStatus.toUpperCase() === "REVIEW_PASSED"
    && !!row.holdUntil;
}

/** 状态分组只是把 13 个状态排好，不改枚举（ST-68）。默认看「要处理」，待处理的状态都在这一组（DP-03）。 */
type D2Group = "todo" | "system" | "done" | "all";
const STATUS_GROUPS: readonly { value: Exclude<D2Group, "all">; label: string; allLabel: string; tone: StateTone; statuses: readonly string[] }[] = [
  { value: "todo", label: "要处理", allLabel: "全部要处理状态", tone: "warn", statuses: ["REVIEW_PENDING", "FROZEN", "REVIEW_REJECTED", "ADDRESS_INVALID", "TX_FAILED", "TX_ORPHANED"] },
  { value: "system", label: "系统处理中", allLabel: "全部系统处理中状态", tone: "progress", statuses: ["SUBMITTED", "EXTENDED_HOLD", "REVIEW_PASSED", "PROCESSING", "SENT"] },
  { value: "done", label: "已结束", allLabel: "全部已结束状态", tone: "done", statuses: ["CONFIRMED", "REFUNDED"] },
];
const ALL_STATUSES = STATUS_GROUPS.flatMap((group) => group.statuses);
const groupStatuses = (group: D2Group) => STATUS_GROUPS.find((item) => item.value === group)?.statuses ?? ALL_STATUSES;

interface D2Filters {
  keyword: string; minAmount: string; maxAmount: string; minRiskScore: string; ipSegment: string; sortBy: string; sortDirection: string;
  /** 提交日期，越南时间的业务日 YYYY-MM-DD，起止两天都含；只填一个就只限这一头。 */
  createdFrom: string; createdTo: string;
}
interface D2Query extends D2Filters { group: D2Group; status: string; page: number; pageSize: number; userId: string }

const DEFAULT_FILTERS: D2Filters = { keyword: "", minAmount: "", maxAmount: "", minRiskScore: "", ipSegment: "", sortBy: "createdAt", sortDirection: "desc", createdFrom: "", createdTo: "" };
const DEFAULT_QUERY: D2Query = { ...DEFAULT_FILTERS, group: "todo", status: "", page: 1, pageSize: 10, userId: "" };
const PAGE_SIZES = [10, 20, 50] as const;
const SORT_FIELDS = ["createdAt", "amount", "riskScore", "status"];
const AMOUNT_PATTERN = /^\d+(\.\d+)?$/;
const riskScoreIsValid = (value: string) => value === "" || /^\d{1,3}$/.test(value) && Number(value) <= 100;
const DATE_RANGE_INVALID = "WITHDRAWAL_DATE_RANGE_INVALID";

function isWithdrawalDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isReversedDateRange(from: string, to: string) {
  return from !== "" && to !== "" && from > to;
}

function filtersOf(query: D2Query): D2Filters {
  const { keyword, minAmount, maxAmount, minRiskScore, ipSegment, sortBy, sortDirection, createdFrom, createdTo } = query;
  return { keyword, minAmount, maxAmount, minRiskScore, ipSegment, sortBy, sortDirection, createdFrom, createdTo };
}

/** 网址参数不合法时回默认值，不筛空页面（ST-26）。 */
function queryFromUrl(params: { get: (name: string) => string | null } | null, defaultGroup: D2Group): D2Query {
  const read = (name: string) => params?.get(name)?.trim() ?? "";
  const groupParam = read("group");
  const group: D2Group = groupParam === "all" || STATUS_GROUPS.some((item) => item.value === groupParam) ? groupParam as D2Group : defaultGroup;
  const page = Number(read("page"));
  const pageSize = Number(read("pageSize"));
  const amount = (name: string) => AMOUNT_PATTERN.test(read(name)) ? read(name) : "";
  const date = (name: string) => {
    const value = params?.get(name) ?? "";
    return isWithdrawalDate(value) ? value : "";
  };
  const createdFrom = date("createdFrom");
  const createdTo = date("createdTo");
  const reversedDates = isReversedDateRange(createdFrom, createdTo);
  const userId = read("userId");
  const keyword = read("q");
  const keywordLost = customerKeywordLostFromUrl(keyword);
  return {
    group,
    status: groupStatuses(group).includes(read("status")) ? read("status") : "",
    keyword: keywordLost ? "" : keyword,
    userId: /^[1-9]\d{0,18}$/.test(userId) && (userId.length < 19 || userId <= "9223372036854775807") ? userId : "",
    minAmount: amount("minAmount"),
    maxAmount: amount("maxAmount"),
    minRiskScore: riskScoreIsValid(read("minRiskScore")) ? read("minRiskScore") : "",
    ipSegment: read("ipSegment"),
    sortBy: SORT_FIELDS.includes(read("sort")) ? read("sort") : DEFAULT_QUERY.sortBy,
    sortDirection: read("dir") === "asc" ? "asc" : DEFAULT_QUERY.sortDirection,
    createdFrom: reversedDates ? "" : createdFrom,
    createdTo: reversedDates ? "" : createdTo,
    page: !keywordLost && !customerFilterLostFromUrl(read("customer")) && Number.isSafeInteger(page) && page > 0 ? page : DEFAULT_QUERY.page,
    pageSize: PAGE_SIZES.some((size) => size === pageSize) ? pageSize : DEFAULT_QUERY.pageSize,
  };
}

/** 查询状态写网址，替换方式，不加浏览器历史（ST-23）。只动这页的参数，默认值不写。 */
function writeQueryToUrl(query: D2Query, rule: string, defaultGroup: D2Group) {
  const params = new URLSearchParams(window.location.search);
  const entries: [string, string | number, string | number][] = [
    ["group", query.group, defaultGroup], ["status", query.status, ""], ["q", customerKeywordUrlValue(query.keyword), ""],
    ["userId", query.userId, ""],
    ["minAmount", query.minAmount, ""], ["maxAmount", query.maxAmount, ""], ["minRiskScore", query.minRiskScore, ""],
    ["ipSegment", query.ipSegment, ""], ["rule", rule, ""], ["sort", query.sortBy, DEFAULT_QUERY.sortBy],
    ["dir", query.sortDirection, DEFAULT_QUERY.sortDirection], ["page", query.page, 1], ["pageSize", query.pageSize, DEFAULT_QUERY.pageSize],
    ["createdFrom", query.createdFrom, ""], ["createdTo", query.createdTo, ""],
  ];
  for (const [name, value, fallback] of entries) {
    if (value === fallback) params.delete(name);
    else params.set(name, String(value));
  }
  const search = params.toString();
  if (window.location.search !== (search ? `?${search}` : "")) {
    // 同步 Next 的查询状态，避免客户条件的恢复覆盖页码重置。
    window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
  }
}

/** 后端 ORDER BY 的本地版：按提交时间排时先按风险档，紧急的在前。 */
function riskRank(row: D2Withdrawal) {
  if (row.riskScore === null) return 4;
  if (row.k4AutoEscalateScore !== null && row.riskScore >= row.k4AutoEscalateScore) return 0;
  if (row.k4BandHighMin !== null && row.riskScore >= row.k4BandHighMin) return 1;
  if (row.k4BandLowMax !== null && row.riskScore >= row.k4BandLowMax) return 2;
  return 3;
}

function compareRows(left: D2Withdrawal, right: D2Withdrawal, sortBy: string, sortDirection: string) {
  if (sortBy === "createdAt" && riskRank(left) !== riskRank(right)) return riskRank(left) - riskRank(right);
  const value = (row: D2Withdrawal) => sortBy === "amount" ? row.amount : sortBy === "riskScore" ? row.riskScore ?? -1 : sortBy === "status" ? row.status : row.createdAt;
  const [a, b] = [value(left), value(right)];
  if (a !== b) return (a < b ? -1 : 1) * (sortDirection === "asc" ? 1 : -1);
  return right.id - left.id;
}

// D2: B239 null 也证明支持。旧后端会忽略冲突筛选，所以仅以正常列表投影中的键作能力证据。
function supportsLateConflict(pages: PageResult<D2Withdrawal>[]) {
  return pages.some(page => page.records.some(row => Object.hasOwn(row, "lateConflict")));
}

type WithdrawalPage = PageResult<D2Withdrawal>;
type QueueRead = { page: WithdrawalPage; byStatus: Map<string, WithdrawalPage>; conflicts?: WithdrawalPage };

/** 接口的 status 只收一个值。看整组时按状态分别取到当前页为止，合并排序后切出这一页，总数相加。 */
async function fetchQueue(query: D2Query, customer: CustomerListQuery, supportAdminId: SupportAdminIdFilter | undefined,
  refundedSupportsConflict: () => Promise<boolean>, signal?: AbortSignal): Promise<QueueRead> {
  const filters = { ...filtersOf(query), ...customer, userId: query.userId || customer.userId };
  const statuses = query.status ? [query.status] : query.group === "all" ? [] : groupStatuses(query.group);
  if (statuses.length <= 1) {
    const page = await fetchD2Withdrawals({ ...filters, status: statuses[0] ?? "", pageNum: query.page, pageSize: query.pageSize, supportAdminId }, signal);
    return { page, byStatus: new Map() };
  }
  const needed = query.page * query.pageSize;
  const chunk = Math.min(needed, 100);
  const readPart = async (filter: { status: string } | { lateConflictNeedsReview: true }) => {
    const records: D2Withdrawal[] = [];
    for (let pageNum = 1; ; pageNum += 1) {
      signal?.throwIfAborted();
      const result = await fetchD2Withdrawals({ ...filters, ...filter, pageNum, pageSize: chunk, supportAdminId }, signal);
      records.push(...result.records);
      if (result.records.length === 0 || records.length >= Math.min(needed, result.total)) return { ...result, records };
    }
  };
  const parts = await Promise.all(statuses.map(status => readPart({ status })));
  const byStatus = new Map(statuses.map((status, index) => [status, parts[index]]));
  let conflicts: WithdrawalPage | undefined;
  let merged = parts.flatMap(part => part.records);
  if (query.group === "todo") {
    signal?.throwIfAborted();
    // D2: B239 普通状态组没有行时，读取已退款组确认投影；探测读取失败交给列表错误处理。
    // 已退款组成功读到空页时，可读范围内没有可并入的冲突单。
    const capability = supportsLateConflict(parts) || (!merged.length && await refundedSupportsConflict());
    if (capability) {
      conflicts = await readPart({ lateConflictNeedsReview: true });
      parts.push(conflicts);
      merged = [...new Map([...merged, ...conflicts.records].map(row => [row.withdrawalNo, row])).values()];
    }
  }
  merged.sort((left, right) => compareRows(left, right, query.sortBy, query.sortDirection));
  const page = {
    // 冲突筛选只返回 REFUNDED，普通「要处理」的状态不含 REFUNDED，服务端总数可直接相加。
    total: parts.reduce((sum, part) => sum + part.total, 0),
    pageNum: query.page,
    pageSize: query.pageSize,
    records: merged.slice(needed - query.pageSize, needed),
  };
  return { page, byStatus, conflicts };
}

const QUEUE_COLUMNS: readonly TableColumn[] = [
  { key: "no", label: "提现单 · 时间", locked: "第一列不能关" },
  { key: "user", label: "用户", locked: "用户列不能关" },
  // 专属客服（B181）：回包带这两个键才出列和列选项；键一直留在这里，免得读到数据前把用户关掉这列的选择当成坏记录清掉（同 C1）。
  { key: "advisor", label: "专属客服" },
  { key: "amount", label: "金额" },
  { key: "asset", label: "资产 / 链" },
  { key: "fee", label: "手续费", extra: true },
  { key: "risk", label: "风险", locked: "风险要一直看得到" },
  { key: "status", label: "状态", locked: "状态要一直看得到" },
  { key: "account", label: "账户状态", extra: true },
  { key: "lifecycle", label: "生命周期 / 异常", extra: true },
  { key: "action", label: "操作", locked: "操作列不能关" },
];

const RETRY_EXPIRED = "已超过 24 小时，不能再重试，请到操作记录与审批核对";
const RETRY_NO_PERMISSION = "这个账号现在没有这项操作的权限，不能重试，请到操作记录与审批核对";
const REVIEW_NOT_CONFIRMED = "结果未知，不要重复操作。先查询原操作。";
const CHANNEL_NOT_CONFIRMED = "结果未知，不要另行提交。先按原操作重试。";
const RECEIPT_READBACK_PENDING = "已查到原操作成功，暂时无法核对这笔的最新状态。请稍后再查。";

const RECOVERY_HINT: Record<string, string> = {
  review: "",
  batch: "按原操作重试会按原来那批提现单和理由原样重发。",
  simulate: "只在本地开发环境出现。",
};

const CHANNEL_RECOVERY_HINT = {
  cregis: "核对原打款单，不会重新打款。",
  bank: "只查原单，不会重新打款。",
};

function isChannelRecovery(kind: D2PendingCommand["kind"]): kind is keyof typeof CHANNEL_RECOVERY_HINT {
  return kind === "cregis" || kind === "bank";
}

/** 风险分明细是后端拼的「键=值」，键名换成白话，和抽屉里别的键值一个写法。 */
function riskBreakdownFacts(value?: string) {
  const labels: Record<string, string> = { 提交快照: "提交时风险分", 当前模型: "现在的风险分", 人工覆盖: "人工调整", 决策: "风控决定", 规则: "命中规则" };
  return factRows(value, "风险分明细").map((row) => <Fact key={row.key} k={labels[row.label] ?? row.label}>
    {row.label === "规则" ? ruleSummary(row.value) : row.value}{/^\d+(\.\d+)?$/.test(row.value) && ["提交快照", "当前模型", "人工覆盖"].includes(row.label) ? " 分" : ""}
  </Fact>);
}

/** 风险等级和分数，确认框常显（DP-03）。命中规则另起一行，一个值一条事实（VS-109）。 */
function riskFact(row: D2Withdrawal) {
  const tone = routingPriorityTone(row);
  const level = `${routingPriorityLabel(row)} · ${k4RiskText(row)}`;
  return tone ? <StatusTag tone={tone} icon={tone === "danger" ? ShieldAlert : Flag}>{level}</StatusTag> : level;
}

/** 收款渠道，判断要点、确认框、抽屉一个写法。 */
function payoutChannel(row: D2Withdrawal) {
  return row.chain === "BANK-VND" ? "越南银行卡" : chainText(row);
}

/** 后端原文是第三层（DP-01）：查证时才点开，样子是文字链，不是术语提示。 */
function RawRecord({ label, content }: { label: string; content: ReactNode }) {
  return <span className="d2-raw"><Explain label={label} content={content}>查看原始记录</Explain></span>;
}

/** 确认框常显的对象、金额、风险和能否撤销，执行摘要收起后不能只写在摘要里（OP-48）。放行再加收款信息和覆盖率（F01、OP-42）：要人逐字核对的收款地址紧跟金额。 */
function d2BankDisplayName(bank: D2BankPayout) {
  return bank.bankName ?? (bank.bankCode || "未选银行");
}

function reviewFacts(row: D2Withdrawal, action: D2ReviewAction, bank: D2BankPayout | null, coverage: ReactNode) {
  const bankRow = row.chain === "BANK-VND";
  return (
    <Facts>
      {/* 金额是这个框的关键数字，放第一行（VS-102）。 */}
      <Fact k="金额" lead tone="role-1" unit={row.asset}>{amountText(row.amount)}</Fact>
      {action === "APPROVE" && bankRow && !bank?.accountRouted && <Fact k="开户银行">{bank ? d2BankDisplayName(bank) : "读取中，请在详情里核对"}</Fact>}
      {action === "APPROVE" && bankRow && <Fact k="收款账号">{bank ? <span data-mono>{bank.maskedAccount}</span> : "读取中，请在详情里核对"}</Fact>}
      {action === "APPROVE" && !bankRow && <Fact k="收款地址"><span data-mono>{row.targetAddress}</span></Fact>}
      {action === "APPROVE" && <Fact k="收款网络">{payoutChannel(row)}</Fact>}
      <Fact k="用户"><CustomerText row={row} /></Fact>
      <Fact k="提现单"><span data-mono>{row.withdrawalNo}</span></Fact>
      {action !== "REFUND" && <Fact k="风险">{riskFact(row)}</Fact>}
      {action !== "REFUND" && <Fact k="命中规则">{hitRulesText(row)}</Fact>}
      {/* 手动退款要勾「我已核实钱没有打出去」，核实要看的东西放在框里（DT-10）。 */}
      {action === "REFUND" && <Fact k="打款结果">{lifecycleSummary(row)}</Fact>}
      {action === "REFUND" && <Fact k="交易哈希">{row.chainTxHash ? <span data-mono>{row.chainTxHash}</span> : <span className="rd-weak">无</span>}</Fact>}
      {action === "APPROVE" && coverage}
      {REVIEW_UNDO[action] && <Fact k="能否撤销" tone={REVIEW_UNDO_TONE[action]}>{REVIEW_UNDO[action]}</Fact>}
    </Facts>
  );
}

/** 冻结、失败原因只是在复述风险规则时（K3 风控冻结的原因就是风险原因），风险那几行已经写了，同屏不再写一遍（DT-12）。 */
function repeatsRisk(note: string, riskTexts: readonly string[]) {
  return note.split("；").every((part) => riskTexts.includes(part));
}

/** 收尾动作框里要核对的事实：金额是关键数字放第一行（VS-102），钱往哪去写在值里（DP-06）。不能撤销写成标题下的标签，不再写「能否撤销」（VS-106）。
 * 风险分、命中规则、账户状态按 D2 说明 5.2 常显，写法同单笔确认框（OP-48）；账户正常也写。 */
function closeFacts(row: D2Withdrawal, action: D2CloseAction) {
  const close = action === "CLOSE";
  const accountNormal = ["active", "enabled"].includes(row.userStatus.toLowerCase());
  const reason = lifecycleSummary(row);
  return (
    <Facts>
      {close ? <Fact k="这笔提现" lead>打款失败，钱已自动退回用户余额</Fact> : <Fact k="退回金额" lead tone="role-1" unit={row.asset}>{amountText(row.amount)}</Fact>}
      {close && <Fact k="已退回金额">{amountText(row.amount)} {row.asset}</Fact>}
      <Fact k={close ? "已退回 UVT 抵扣" : "退回 UVT 抵扣"}>{row.nexBurned > 0 ? `${row.nexBurned} UVT` : <span className="rd-weak">无</span>}</Fact>
      {!close && <Fact k="钱的去向">{accountNormal ? "退回用户余额" : "退回用户余额，钱留在余额里随账户处置"}</Fact>}
      <Fact k="用户"><CustomerText row={row} /></Fact>
      <Fact k="账户" tone={accountNormal ? undefined : "warn"}>{userStatusLabel(row.userStatus)}</Fact>
      <Fact k="提现单"><span data-mono>{row.withdrawalNo}</span></Fact>
      {/* 提现现在的状态常显，和账户状态各写一行（D2 5.2）。不上色：框里的橙红已有不能撤销、账户、风险三处（VS-107）。 */}
      {!close && <Fact k="提现">{withdrawalLabel(row)}</Fact>}
      <Fact k="风险">{riskFact(row)}</Fact>
      <Fact k="命中规则">{hitRulesText(row)}</Fact>
      {row.failureReason && !repeatsRisk(reason, riskReasons(row)) && <Fact k={close ? "失败原因" : "冻结原因"}>{reason}</Fact>}
    </Facts>
  );
}

/** D2: B235 重新打款框常显的事实（D2 说明 5.1、B235 规则 3）：重扣的钱是关键数字放第一行（VS-102），完整地址可复制（TX-29），
 *  风险和放行框同一写法、不标「申请时的」（当期风险由后端提交时重算），能否撤销同放行（OP-47）。 */
function retryFacts(row: D2Withdrawal, copyAddress: () => void, coverage: ReactNode) {
  return (
    <Facts>
      <Fact k="重扣金额" lead tone="role-1" unit={row.asset}>{amountText(row.amount)}</Fact>
      <Fact k="重扣 UVT 抵扣">{row.nexBurned > 0 ? `${row.nexBurned} UVT` : <span className="rd-weak">无</span>}</Fact>
      {/* 地址放不下一行时从正中断开，复制按钮跟着后半段，不会只剩一两个字符在末行（VS-105）。 */}
      <Fact k="收款地址"><span data-mono style={{ wordBreak: "normal", overflowWrap: "normal" }}>{row.targetAddress.slice(0, Math.ceil(row.targetAddress.length / 2))}<wbr />
        <span style={{ whiteSpace: "nowrap" }}>{row.targetAddress.slice(Math.ceil(row.targetAddress.length / 2))}{" "}
        <IconButton aria-label="复制收款地址" data-size="sm" onClick={copyAddress}><Copy size={13} aria-hidden /></IconButton></span></span></Fact>
      <Fact k="收款网络">{payoutChannel(row)}</Fact>
      <Fact k="用户"><CustomerText row={row} /></Fact>
      <Fact k="提现单"><span data-mono>{row.withdrawalNo}</span></Fact>
      <Fact k="风险">{riskFact(row)}</Fact>
      <Fact k="命中规则">{hitRulesText(row)}</Fact>
      {/* 单笔资金确认要显示覆盖率（OP-47），同放行。 */}
      {coverage}
      <Fact k="打款轮次">{`第 ${(row.payoutAttemptNo ?? 1) + 1} 次打款`}</Fact>
      <Fact k="能否撤销" tone={REVIEW_UNDO_TONE.APPROVE}>{REVIEW_UNDO.APPROVE}</Fact>
    </Facts>
  );
}

/** 待审核单的 holdUntil 等于提交时间，只有冷却和冻结的复查时间有意义（实测）。随账户冻结的单到复查时间也不动（B233 规则 5），不写复查时间。 */
function holdsForReview(row: D2Withdrawal) {
  return Boolean(row.holdUntil) && ["EXTENDED_HOLD", "DELAYED", "FROZEN"].includes(row.status.toUpperCase()) && row.frozenByAccount !== true;
}

/** 后端的「键=值; 键=值」摘要写成白话的分隔。 */
function factRows(value: string | undefined, label: string) {
  if (!value?.trim()) return [];
  return value.split("; ").filter(Boolean).map((entry, index) => {
    const localized = operationalText(entry);
    const separator = localized.indexOf("=");
    return { key: `${label}-${index}`, label: separator < 0 ? label : localized.slice(0, separator),
      value: separator < 0 ? localized : localized.slice(separator + 1) };
  });
}

function chainText(row: D2Withdrawal) {
  return `${row.asset} / ${row.chain.replace(/^USDT-/, "")}`;
}

/** 设备摘要是「总设备=3; 活跃=2; 最近=名称/状态/地域」，键名和状态码都换成白话（DP-30）。 */
function deviceFacts(value?: string) {
  const labels: Record<string, string> = { 总设备: "设备总数", 活跃: "运行中的设备", 最近: "最近活动的设备" };
  return factRows(value, "设备").map((row) => {
    const [name, status, place] = row.value.split("/");
    return <Fact key={row.key} k={labels[row.label] ?? row.label}>{row.label === "最近" && place ? `${name}，${formatC1DeviceStatus(status)}，${place}` : row.value}</Fact>;
  });
}

/** 只转换后端已确认的系统值；人工填写的责任人保留原文（DP-30）。 */
function lifecycleOwnerText(owner?: string) {
  return !owner || ["H1_PHASE_COOLDOWN", "H1_ZERO_DAY_AUTO_REVIEW", "K3_EXPIRY_DELAY", "K3_RULE_FREEZE", "K3_RULE_DELAY"].includes(owner) ? "系统自动" : owner;
}

// 重新打款会把原单重新放行，后端 retryPayoutPreflight 也核对同一开关和覆盖率。
function requiresApprovalGate(action?: D2SingleReviewAction) {
  return action === "APPROVE" || action === "RETRY_PAYOUT";
}

/** 放行需等本次开关读回；提交时服务端仍照常核对。 */
function approveGateText(gate: "open" | "closed" | "unknown" | null, d5: D5Params | null) {
  if (gate === null) return "正在刷新列表";
  if (gate === "unknown") return "提现开关状态暂时读不到，点页头「刷新」重读后再放行。";
  if (gate === "closed") return "提现已关停，现在放行不会生效。到「紧急停用开关」恢复提现后再放行。";
  if (d5 && d5.coverageRatio < d5.redlinePct) return `兑付覆盖率 ${fmtPct(d5.coverageRatio)}，低于红线 ${fmtConfigPct(d5.redlinePct)}，现在不能放行。到「资金储备与应付款」补足储备后再放行。`;
  return undefined;
}

function batchApprovalPreviewAvailable(gate: "open" | "closed" | "unknown" | null, d5: D5Params | null) {
  return gate === "open" && d5?.coverageReliable === true && !approveGateText(gate, d5);
}

/** 列表里看不出全部原因时写在这里：批量勾选框的提示要说真话，要人处理的不能写成不用处理。 */
function noBatchHint(row: D2Withdrawal) {
  const status = row.status.toUpperCase();
  const needsPerson = actionCandidates(row).length > 0 || closeCandidates(row).length > 0 || (["TX_ORPHANED", "DEAD"].includes(status)
    || (row.chain !== "BANK-VND" && [...STATUS_GROUPS[0].statuses, "REJECTED", "FAILED"].includes(status)));
  return needsPerson ? "这个状态不能批量处理，打开详情单独处理" : "这个状态不用人工处理";
}

const BANK_BLOCK = "收款账户暂不能审核放行，原因见详情里的「银行打款」。";
const LARGE_BLOCK = "这笔达到提现强审门槛，要财务主管或超级管理员放行";

function shortAddress(value: string) {
  return value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;
}

/** 真实单号有 36 位，列表里中间省略，全文在 title 和详情里；读屏仍读全号。 */
function shortNo(value: string) {
  return value.length > 24 ? `${value.slice(0, 12)}…${value.slice(-6)}` : value;
}

export function D2Withdrawals({ ctx }: { ctx: DCtx }) {
  const { toast } = ctx;
  const session = useAdminAuth((state) => state.session);
  const authorities = session?.authorities ?? [];
  const { scope, d2, d1d2ReadOnly: scoped, advisorFilter: advisorCapabilities } = useAdvisorScope();
  const defaultGroup = scoped ? "all" : DEFAULT_QUERY.group;
  const searchParams = useSearchParams();
  // query 是已应用的条件；draft 是输入框里的草稿，点「查询」才生效（ST-18）。
  const [query, setQuery] = useState<D2Query>(() => queryFromUrl(searchParams, defaultGroup));
  const [keywordLost, setKeywordLost] = useState(() => customerKeywordLostFromUrl(searchParams?.get("q")));
  const [draft, setDraft] = useState<D2Filters>(() => filtersOf(query));
  const [ruleFilter, setRuleFilter] = useState(() => searchParams?.get("rule")?.trim() ?? "");
  const customerFilter = useCustomerFilter("D2_WITHDRAWALS");
  const customerParams = customerFilter.params;
  // 专属客服筛选（B216）：普通客服不显示。和提交日期一样点「查询」才生效，写进网址 supportAdminId。
  const advisors = useAdvisorOptions(advisorCapabilities.canReadOptions, advisorCapabilities.d2, advisorCapabilities.allowUnbound);
  const { options: advisorOptions, retry: retryAdvisorOptions } = advisors;
  const advisorFilter = useScopeFilter({ advisor: "supportAdminId" }, advisors, true, {
    readParam: name => searchParams.get(name), writeParams,
  });
  const { params: { supportAdminId }, waitingForDelivery } = advisorFilter;
  const advisorRead = useRef({ supportAdminId, waitingForDelivery });
  advisorRead.current = { supportAdminId, waitingForDelivery };
  const [addressOpen, setAddressOpen] = useState(false);
  /** 从地址抽屉点「看提现单」时带过来的用户编号，条件条用它（不从系统编号猜）。 */
  const [filteredUser, setFilteredUser] = useState<{ userId: string; userNo: string } | null>(null);
  const [riskDropped, setRiskDropped] = useState("");
  const [amountRangeInvalid, setAmountRangeInvalid] = useState(false);
  /** 金额框被浏览器拦下（负数、不是数字），按框记。 */
  const [amountBad, setAmountBad] = useState({ min: false, max: false });
  const [dateError, setDateError] = useState<"invalid" | "incomplete" | null>(null);
  const [dateInputRevision, setDateInputRevision] = useState(0);
  const [rows, setRows] = useState<PageResult<D2Withdrawal>>({ total: 0, pageNum: 1, pageSize: 10, records: [] });
  const [d5, setD5] = useState<D5Params | null>(null);
  const [statusCounts, setStatusCounts] = useState<Record<string, number> | null>(null);
  const [lateConflictCount, setLateConflictCount] = useState(0);
  const [countsFailed, setCountsFailed] = useState(false);
  /** 分组数量读到的时刻（业务时区时分），读不到时为空。 */
  const [countsReadAt, setCountsReadAt] = useState("");
  /** 提现总开关。null 正在读，unknown 读取失败；只有 open 才允许放行。 */
  const [withdrawGate, setWithdrawGate] = useState<"open" | "closed" | "unknown" | null>(null);
  const [developmentCapabilities, setDevelopmentCapabilities] = useState<D2DevelopmentCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [readAt, setReadAt] = useState("");
  const [error, setError] = useState("");
  const [writesEnabled, setWritesEnabled] = useState(false);
  const [submitting, setSubmitting] = useState("");
  const [pendingCommands, setPendingCommands] = useState<D2PendingCommand[]>([]);
  usePendingReplayDeadline(pendingCommands.reduce<number | undefined>(
    (earliest, record) => record.expiresAt > Date.now() ? Math.min(earliest ?? record.expiresAt, record.expiresAt) : earliest,
    undefined,
  ));
  /** 待确认条上最近一次读回或重试的结果，只是当下的事实，不影响待确认本身。 */
  const [pendingNotes, setPendingNotes] = useState<Record<string, string>>({});
  const [investigationResults, setInvestigationResults] = useState<Record<string, D2InvestigationOutcome>>({});
  const failedReviewDrafts = useRef(new Map<string, Pick<D2PendingCommand, "reason" | "form">>());
  const [closing, setClosing] = useState<D2PendingCommand | null>(null);
  const [settled, setSettled] = useState<FundSettled[]>([]);
  const [closedChannelChecks, setClosedChannelChecks] = useState<Record<string, ClosedChannelCheck>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // 无默认动作：必须由运营显式选择后才可提交；但允许先勾选，再选动作。
  const [batchAction, setBatchAction] = useState<D2BatchAction | "">("");
  // 按原请求查到的逐笔结果没有批次号：结果窗不写批次。
  const [batchResult, setBatchResult] = useState<{ action: D2BatchAction; result: Omit<D2BatchResult, "batchId" | "reason"> & { batchId?: string } } | null>(null);
  /** 查询后整批解除的记录：它的批量动作，「查看逐笔结果」打开同一个结果窗。 */
  const [settledBatches, setSettledBatches] = useState<Record<string, D2BatchAction>>({});
  const [detail, setDetail] = useState<D2Withdrawal | null>(null);
  const [bankDetail, setBankDetail] = useState<D2BankPayout | null>(null);
  const [cregisDetail, setCregisDetail] = useState<D2CregisPayout | null>(null);
  const [channelError, setChannelError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  // 切回重读时抽屉先留着上次的内容，按钮仍由 detailLoading 锁住。
  const [detailKept, setDetailKept] = useState(false);
  const [detailError, setDetailError] = useState("");
  /** 单调递增请求号:并发 load 时只有最后一发的响应可以落地,旧响应不许覆盖新筛选结果。 */
  const requestSeq = useRef(0);
  const loadedSubmission = useRef<{ query: D2Query; advisor?: SupportAdminIdFilter; customer: CustomerListQuery } | null>(null);
  const [snapshot, setSnapshot] = useState<typeof loadedSubmission.current>(null);
  const countSeq = useRef(0);
  const countsDue = useRef(true);
  const pendingRefund = useRef<Promise<WithdrawalPage> | undefined>(undefined);
  const refundProjection = useRef(false);
  const listRead = usePageRead(), countRead = usePageRead(), detailRead = usePageRead();
  const gateSeq = useRef(0);
  const j1 = useJ1DutyAlerts(!scoped && withdrawGate === null);
  const [subscribed, setSubscribed] = useState(false);
  const waitingForJ1 = useRef(false);
  /** 详情抽屉同样只接受最后一次请求；关闭抽屉会主动让在途响应失效。 */
  const detailRequestSeq = useRef(0);
  // 确认框的回调在打开时就定了，提交完要按当时最新的条件和抽屉刷新。
  const queryRef = useRef(query);
  queryRef.current = query;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const detailRef = useRef(detail);
  detailRef.current = detail;
  /** 关抽屉时内容还要跟着滑出去。 */
  const drawerRow = useRef(detail);
  if (detail) drawerRow.current = detail;
  const lastDetailIndex = useRef(0);
  // 提交失败时框已打开，它的回调是旧的；这三个在读到新数据时立刻更新，框里按这次刷新的结果判断（OP-127）。
  const d5Ref = useRef<D5Params | null>(null);
  const gateRef = useRef<typeof withdrawGate>(null);
  const writesRef = useRef(false);
  const reviewConfirmSeq = useRef(0);
  const openActionConfirm = (request: ActionConfirmReq, withdrawalNo?: string) => {
    reviewConfirmSeq.current += 1;
    ctx.openActionConfirm({ ...request, run: async (...args) => {
      try {
        await request.run(...args);
      } catch (cause) {
        if (cause instanceof DRequestError && cause.reasonCode === D2_ORIGINAL_OPERATION_REQUIRES_INVESTIGATION) {
          // 进不了「操作记录与审批」的账号指到详情里的「操作记录」，看不出结果时找能进的同事（OP-126、OP-152）。
          const guidance = reach("/platform/audit", "platform_a2_read")
            ? <>到<Link href={d2AuditHref(withdrawalNo)} className="rd-link">操作记录与审批</Link>核对原操作。</>
            : <>到{withdrawalNo ? "这笔" : "这些提现单"}详情的「操作记录」查看；看不出结果的，请能进「操作记录与审批」的同事核对。</>;
          ctx.openActionConfirm({ ...request, blockedReason: <>{withdrawalNo ? "这笔" : "这批里有提现单"}还有一个结果未知的操作（可能是别人或别的标签页发起的），这次没有受理。{guidance}</> });
        }
        throw cause;
      }
    } });
  };

  // 客服视图只读（B215 第 4、5 条）：写入口、批量和额度一律不开，不按勾了哪些权限算。
  const hasAuthority = (authority: string) => !scoped && authorities.includes(authority);
  /** 跨页入口按目标页可不可达显示（X03）。 */
  const reach = useReach();
  // Q-16：没有 D5 读权时列表照常，额度写无权限，用到额度的决定禁用。读取失败不算这种情况，仍然全部暂停。
  const canReadD5 = hasAuthority("finance_d5_read");
  const canReadUserDetail = reach("/users/search", "user_c1hub_read");
  // 达到大额门槛的放行，后端只认财务主管和超管（isD2RoleAllowed），其他账号提交必被拒，入口直接禁用。
  const canApproveLarge = ["FINANCE_LEAD", "superadmin"].includes(session?.role ?? "");
  // 冻结、解冻和手动退款另有角色门槛，动作权限仍按原权限码判断。
  const canManageRestricted = ["FINANCE_LEAD", "RISK_LEAD", "superadmin"].includes(session?.role ?? "");
  const roleBlock = (action?: D2ReviewAction) => !canManageRestricted && action && ["FREEZE", "UNFREEZE", "REFUND"].includes(action)
    ? `${actionLabel(action)}需${ACTION_ROLE[action]}操作`
    : undefined;
  const canUseCloseAction = (action: D2CloseAction) => hasAuthority(CLOSE_AUTHORITY[action])
    && (action === "CLOSE" ? canApproveLarge : canManageRestricted);
  const canRetryPayout = canReadD5 && canUseCloseAction("CLOSE");
  const canRetryLargePayout = session?.role === "FINANCE_LEAD";
  const retryBlockFor = (row: D2Withdrawal) => row.retryPayoutBlockedReason ? retryBlockedText(row.retryPayoutBlockedReason)
    : row.addressVerificationRequired === null ? retryBlockedText("A3_STRONG_REVIEW_THRESHOLD_UNAVAILABLE")
    : row.addressVerificationRequired && !canRetryLargePayout ? RETRY_LARGE_ROLE
    : row.payoutAttemptNo === undefined ? ADMIN_ERROR_MESSAGES.RETRY_ROUND_REQUIRED : undefined;
  /** 只看这一笔的情况就知道放行必被拒的原因，行、抽屉、批量共用（DP-42）。全局的开关和覆盖率在 approveGateText。 */
  const approvalRole = (row: D2Withdrawal) => row.addressVerificationRequired === true ? "财务主管或超级管理员" : ACTION_ROLE.APPROVE;
  const approveBlock = (row: D2Withdrawal) => {
    if (routingUnavailable(row)) return "风险分暂时算不出来，暂不能放行";
    if (!canApproveLarge && row.addressVerificationRequired === true) return `这笔是大额提现，需${approvalRole(row)}放行`;
    if (row.userStatus.toUpperCase() !== "ACTIVE") return `账户状态是「${userStatusLabel(row.userStatus)}」，账户恢复正常后才能放行`;
    if (row.holdUntil && parseBusinessTime(row.holdUntil) > Date.now()) return `冷却到 ${timeText(row.holdUntil)}，到时间后才能放行`;
    return undefined;
  };
  const canBatch = hasAuthority("finance_d2_withdrawal_batch");
  const availableBatchActions = BATCH_ACTIONS.filter((action) => hasAuthority(ACTION_AUTHORITY[action]) && !roleBlock(action) && (action !== "APPROVE" || canReadD5));
  const showSelection = canBatch && (availableBatchActions.length > 0 || hasAuthority(ACTION_AUTHORITY.FREEZE));
  const canWriteAny = Object.values(ACTION_AUTHORITY).some(hasAuthority);
  const dailyLimit = d5?.dailyLimitCount ?? 0;
  const pendingNos = useMemo(() => new Set(pendingCommands.flatMap((record) => record.nos)), [pendingCommands]);
  const columns = useTableColumns("d2-queue", QUEUE_COLUMNS);

  const syncPending = () => setPendingCommands(pendingKeys.list().filter((record) => record.kind));

  const load = async (next = queryRef.current, submitted?: { advisor?: SupportAdminIdFilter; apply: () => void; customer: CustomerListQuery },
    mode: "query" | "refresh" | "readback" = "query") => {
    const customer = submitted ? submitted.customer : customerParams;
    if (advisorRead.current.waitingForDelivery) return;
    const advisor = submitted ? submitted.advisor : advisorRead.current.supportAdminId;
    // PG-30：全量数只在首次进入、刷新、写后或列表失败重试时读，不跟随列表条件。
    const count = countsDue.current || mode !== "query";
    countsDue.current = false;
    const readback = mode === "readback";
    const signal = listRead.start(readback);
    const countSignal = count ? countRead.start(readback) : signal;
    // 切换列表时仍可共用本轮全量 REFUNDED 探测；新一轮统计必须取新值。
    if (count) {
      refundProjection.current = false;
      pendingRefund.current = fetchD2Withdrawals({ status: "REFUNDED", pageNum: 1, pageSize: 1 }, countSignal);
    }
    const probe = pendingRefund.current;
    const refunded = () => probe ?? fetchD2Withdrawals({ status: "REFUNDED", pageNum: 1, pageSize: 1 }, signal);
    if (!customer) {
      requestSeq.current++;
      setRows({ total: 0, pageNum: 1, pageSize: next.pageSize, records: [] });
      setSelected(new Set());
      setReadAt("");
      setSnapshot(null);
      setWritesEnabled(false);
      writesRef.current = false;
      setLoading(false);
      if (count) await loadCounts(refunded, countSignal);
      return;
    }
    const seq = ++requestSeq.current;
    let dateRejected = false;
    // 翻页、切状态或操作后的刷新按上次生效的值查，输入框改回这个值，不再留着被拒绝的数。
    const rejected = draftRef.current.minRiskScore;
    const dropped = riskScoreIsValid(rejected) ? "" : rejected;
    if (dropped) setDraft((current) => ({ ...current, minRiskScore: next.minRiskScore }));
    setRiskDropped(dropped);
    const previouslyEnabled = writesRef.current;
    writesRef.current = false;
    if (submitted || readback) setSnapshot(null);
    setLoading(true);
    setWritesEnabled(false);
    // 只共享本轮无筛选的要处理队列。换列表时仍由统计持有原请求和原条件。
    const share = count && next.group === "todo" && !next.status
      && ![next.keyword, next.minAmount, next.maxAmount, next.minRiskScore, next.ipSegment,
        next.createdFrom, next.createdTo, next.userId, customer.customer, customer.userId, advisor].some(Boolean);
    // 这一轮已证实有冲突投影时，空队列翻页也无需再读一份 REFUNDED 数量。
    // 空页不能证明后端能力，不记成“不支持”。
    const refundedSupportsConflict = async () => refundProjection.current || supportsLateConflict([await refunded()]);
    const queue = fetchQueue(next, customer, advisor, refundedSupportsConflict, share ? countSignal : signal);
    const counting = count ? loadCounts(refunded, countSignal, share ? queue : undefined) : undefined;
    try {
      const [{ page: nextRows }, nextD5] = await Promise.all([
        queue,
        canReadD5 ? fetchD5WithdrawalParams(signal) : null,
      ]);
      if (seq !== requestSeq.current) return;
      setError("");
      setRows(nextRows);
      setSnapshot({ query: next, advisor, customer });
      setD5(nextD5);
      d5Ref.current = nextD5;
      writesRef.current = true;
      setSelected(new Set());
      setWritesEnabled(true);
      setReadAt(businessClock(Date.now()));
      // 数据变少时收回到最后一页，只在读取成功后收回（ST-13）。
      const lastPage = Math.max(1, Math.ceil(nextRows.total / next.pageSize));
      if (next.page > lastPage) setQuery((current) => ({ ...current, page: lastPage }));
    } catch (cause) {
      if (seq !== requestSeq.current) return;
      // 只有被拒的是新草稿才能回到原列表。已应用日期在翻页、刷新或写后被拒时，
      // 走下方读失败：清旧结果并锁写，保留日期条件供修改或移除，不能恢复写前快照。
      if (submitted && cause instanceof DRequestError && cause.status === 400 && cause.reasonCode === DATE_RANGE_INVALID) {
        dateRejected = true;
        setDateError("invalid");
        setSnapshot(snapshot);
        writesRef.current = previouslyEnabled;
        setWritesEnabled(previouslyEnabled);
        return;
      }
      setSnapshot(null);
      setReadAt("");
      setRows({ total: 0, pageNum: 1, pageSize: next.pageSize, records: [] });
      setD5(null);
      d5Ref.current = null;
      writesRef.current = false;
      setError(cause instanceof Error ? displayAdminReadError(cause) : "加载失败，请重试");
    } finally {
      // 过期响应连 loading 都不许收:新请求仍在飞,收了会假装「加载完成」。
      if (seq === requestSeq.current) {
        // 只有日期校验通过才更新已应用条件，保留被拒绝的草稿和上次结果（ST-19）。
        if (submitted && !dateRejected) {
          loadedSubmission.current = { query: next, advisor, customer };
          submitted.apply();
          setQuery(next);
        }
        setLoading(false);
      }
      await counting;
    }
  };

  /** 13 个状态按账号可读范围取全量总数，独立于列表筛选（PG-30）。 */
  const loadCounts = async (refunded: () => Promise<WithdrawalPage>, signal?: AbortSignal, shared?: Promise<QueueRead>) => {
    const seq = ++countSeq.current;
    try {
      const pages = await Promise.all(ALL_STATUSES.map(async status => {
        if (status === "REFUNDED") return refunded();
        if (shared && groupStatuses("todo").includes(status)) {
          const part = (await shared).byStatus.get(status);
          if (!part) throw new Error("D2_QUEUE_INCOMPLETE");
          return part;
        }
        return fetchD2Withdrawals({ status, pageNum: 1, pageSize: 1 }, signal);
      }));
      if (seq !== countSeq.current) return;
      // D2: B239 计数口径和原分组一样，不套当前筛选。冲突单在「全部」「已结束」已计过。
      const conflicts = (await shared)?.conflicts ?? (supportsLateConflict(pages)
        ? await fetchD2Withdrawals({ lateConflictNeedsReview: true, pageNum: 1, pageSize: 1 }, signal) : null);
      if (seq !== countSeq.current) return;
      refundProjection.current = supportsLateConflict([pages[ALL_STATUSES.indexOf("REFUNDED")]]);
      setStatusCounts(Object.fromEntries(ALL_STATUSES.map((status, index) => [status, pages[index].total])));
      setLateConflictCount(conflicts?.total ?? 0);
      setCountsFailed(false);
      setCountsReadAt(businessClock(Date.now()));
    } catch {
      if (seq !== countSeq.current) return;
      setStatusCounts(null);
      setCountsFailed(true);
      setCountsReadAt("");
      // The counts may have failed only because the shared queue did; the next list read tries them again.
      countsDue.current = true;
    } finally {
      if (seq === countSeq.current) pendingRefund.current = undefined;
    }
  };

  const loadGate = async () => {
    if (scoped) return;
    const seq = ++gateSeq.current;
    gateRef.current = null;
    setWithdrawGate(null);
    let gate: "open" | "closed" | "unknown";
    try {
      gate = await fetchWithdrawalGateOpen() ? "open" : "closed";
    } catch {
      gate = "unknown";
    }
    if (seq !== gateSeq.current) return;
    gateRef.current = gate;
    setWithdrawGate(gate);
  };

  // 客服视图不读提现开关（平台闸门，B215 第 4 条）。手动刷新和写后读取都不复用旧快照。
  const refresh = (readback = true) => Promise.all([load(queryRef.current, undefined, readback ? "readback" : "refresh"), loadGate()]);
  const retryList = () => void refresh(false);

  // Activity reconnects layout effects before paint. Keep the old queue read-only
  // until this visit's queue and authorized limits have both been verified.
  // 切走前已经显示的结案框、批量结果，回来时关掉；提交中的结案框和隐藏期间才回来的批量结果留着（OP-34）。
  const dialogsNow = useRef({ closing, batchResult, submitting });
  dialogsNow.current = { closing, batchResult, submitting };
  const dialogsAtHide = useRef<{ closing: typeof closing; batchResult: typeof batchResult }>({ closing: null, batchResult: null });
  useLayoutEffect(() => {
    const atHide = dialogsAtHide.current;
    if (!dialogsNow.current.submitting) setClosing(current => current === atHide.closing ? null : current);
    setBatchResult(current => current === atHide.batchResult ? null : current);
    writesRef.current = false;
    setWritesEnabled(false);
    setLoading(true);
    if (gateSeq.current) void loadGate(); // First mount uses the shared J1 read below.
    if (detailRef.current) void openDetail(detailRef.current, false, false, true);
    return () => {
      dialogsAtHide.current = { closing: dialogsNow.current.closing, batchResult: dialogsNow.current.batchResult };
      writesRef.current = false;
      loadedSubmission.current = null;
      countsDue.current = true;
      requestSeq.current++;
      countSeq.current++;
      gateSeq.current++;
      detailRequestSeq.current++;
      reviewConfirmSeq.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const submitted = loadedSubmission.current;
    if (query !== submitted?.query || supportAdminId !== submitted.advisor
        || customerParams?.customer !== submitted.customer.customer || customerParams?.userId !== submitted.customer.userId || !customerParams) void load(query);
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [query, supportAdminId, waitingForDelivery, customerParams]);
  useEffect(() => {
    setSubscribed(true);
    if (!scoped) syncPending();
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, []);
  useEffect(() => {
    if (scoped || !subscribed || gateSeq.current || withdrawGate !== null) return;
    // 订阅时立即交付的已完成快照可能早于本次进入；只接受订阅后才完成的首读。
    if (!j1.settled) { waitingForJ1.current = true; return; }
    if (!waitingForJ1.current) { void loadGate(); return; }
    const disabled = j1.alerts.find(alert => alert.id === "J1-KILL-STATE");
    const gate = j1.error !== null || (disabled && !disabled.closedKeys) ? "unknown"
      : disabled?.closedKeys?.includes("withdraw") ? "closed" : "open";
    gateRef.current = gate;
    setWithdrawGate(gate);
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [j1, subscribed, scoped, withdrawGate]);
  useEffect(() => { writeQueryToUrl(query, ruleFilter, defaultGroup); }, [query, ruleFilter, defaultGroup]);
  // 后端只在私有 dev 注册此能力；公网及生产构建不应探测不存在的接口。
  const developmentCapabilitiesProbed = useRef(false);
  useEffect(() => {
    if (scoped || process.env.NODE_ENV !== "development"
        || !["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)
        || !detail || developmentCapabilitiesProbed.current) return;
    developmentCapabilitiesProbed.current = true;
    let active = true;
    const controller = new AbortController();
    void fetchD2DevelopmentCapabilities(controller.signal)
      .then((capabilities) => { if (active) setDevelopmentCapabilities(capabilities); })
      .catch(() => { if (active) setDevelopmentCapabilities(null); });
    return () => { active = false; controller.abort(); };
  }, [detail, scoped]);

  const visibleRows = useMemo(() => {
    const rule = ruleFilter.trim().toLowerCase();
    return rule ? rows.records.filter((row) => `${row.hitRules} ${row.riskReason}`.toLowerCase().includes(rule)) : rows.records;
  }, [rows.records, ruleFilter]);
  // 结果未确认的单不能再进批量，否则换集合重发可能重复放行（OP-107）。
  const batchableRows = useMemo(() => visibleRows.filter((row) => !pendingNos.has(row.withdrawalNo)), [visibleRows, pendingNos]);
  const selectedRows = useMemo(
    () => batchTargets(batchableRows, selected, "", availableBatchActions, approveBlock),
    // authorities only changes with the authenticated session; keeping the derived action list explicit avoids hidden defaults.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [batchableRows, selected, authorities],
  );
  const submittableRows = useMemo(
    () => batchTargets(batchableRows, selected, batchAction, availableBatchActions, approveBlock),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [batchableRows, selected, batchAction, authorities],
  );
  // 纯前端筛选变化时只剔除已不可见或完全没有批量权限的行。
  // 切换批量动作不静默取消勾选；不适用当前动作的行保留勾选，并在提交面明确显示“可执行 N 笔”。
  useEffect(() => {
    setSelected((current) => {
      if (current.size === 0) return current;
      const kept = batchTargets(batchableRows, current, "", availableBatchActions, approveBlock).map((row) => row.withdrawalNo);
      return kept.length === current.size ? current : new Set(kept);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchableRows, authorities]);

  /**
   * 写操作共用一条路：先把原操作存好再发（OP-92）；确定失败丢号，留在确认框；结果未知保号，关框，
   * 转成页面上方的待确认条，这笔单在确认前不能再操作（OP-93）。
   * 🔴 新号被确定性拒绝必须丢号:4xx 被驳回后运营会改输入重提,若还留着旧号 = 同号不同载荷 → 这张单子这个动作 24h 内做不了。
   *    结果未知则必须保号 —— 丢了重试就是铸新号 = 重复出金。
   *    原号重试被拒只说明这次重发被拒，仍保留原记录供核对。
   */
  const sendCommand = async <T,>(
    scope: string,
    extra: D2PendingExtra,
    send: (key: string) => Promise<T>,
    done: (result: T) => Promise<unknown>,
    onRefused?: (cause: unknown, latest: D2Withdrawal | null) => Error | void,
  ) => {
    const retained = pendingKeys.get(scope);
    const key = retained ?? operationKey(scope);
    const original = retained ? pendingKeys.list().find(record => record.commandKey === retained) : undefined;
    const singlePath = extra.kind === "review" ? "review" : extra.kind === "cregis" ? "cregis/recover"
      : extra.kind === "late-conflict" ? "late-conflict-review" : "bank/requery";
    const path = extra.kind === "batch" ? "/api/admin/finance/withdrawals/batch"
      : extra.kind === "simulate" ? `/api/admin/finance/withdrawals/development/${encodeURIComponent(extra.nos[0])}/simulate-cooldown-expiry`
        : `/api/admin/finance/withdrawals/${encodeURIComponent(extra.nos[0])}/${singlePath}`;
    pendingKeys.remember(scope, key, { ...extra, commandOrigin: retained ? original?.commandOrigin : fundCommandOrigin("POST", path, "finance_d2_read") });
    if (!pendingKeys.isDurablyStored(scope, key)) {
      if (!retained) pendingKeys.forget(scope, key);
      throw new Error("浏览器存不下这次操作，没有提交。换一个窗口再试。");
    }
    setSubmitting(scope);
    try {
      let result: T;
      try {
        result = await send(key);
      } catch (cause) {
        const targetRefused = cause instanceof DRequestError && cause.reasonCode === D2_ORIGINAL_OPERATION_REQUIRES_INVESTIGATION;
        const unknown = isDOutcomeUnknownError(cause) || !!retained && targetRefused;
        const moved = cause instanceof DRequestError && (cause.status === 409 || cause.code === 409) && MOVED_STATE_CODES.includes(cause.reasonCode ?? "");
        if (!unknown && !retained) pendingKeys.forget(scope, key);
        syncPending();
        if (extra.kind === "cregis" && cause instanceof DRequestError
            && (cause.status === 403 || cause.code === 403) && cause.reasonCode === "ADMIN_FINANCE_AUTH_REQUIRED") {
          throw new DRequestError(CREGIS_CHECK_DENIED, cause.status, cause.code, "ADMIN_PERMISSION_DENIED");
        }
        await refresh();
        const open = detailRef.current;
        const channelRefusal = isChannelRecovery(extra.kind) && cause instanceof DRequestError
          ? closedChannelRefusal(cause) : undefined;
        const latest = open && extra.nos.includes(open.withdrawalNo) ? await openDetail(open, false, true)
          : !unknown && (onRefused || channelRefusal && extra.fromStatus !== "REFUNDED")
            ? await fetchD2WithdrawalDetail(extra.nos[0]).catch(() => null) : null;
        const closedRefusal = channelRefusal && (extra.fromStatus === "REFUNDED"
          || latest?.withdrawalNo === extra.nos[0] && latest.status === "REFUNDED") ? channelRefusal : undefined;
        // 状态被别人改了：单笔审核的框留着，刷新成最新状态（D2-C89）；其余操作关框，列表已是最新（BUG-291）。重试的原命令继续走待确认。
        // 框留着时原因写在框里，不再弹同一句盖住标题；框关了才提示。
        if (unknown || (moved && !retained && extra.kind !== "review" && extra.kind !== "late-conflict" && !closedRefusal)) {
          const unknownNote = isChannelRecovery(extra.kind) ? CHANNEL_NOT_CONFIRMED : REVIEW_NOT_CONFIRMED;
          toast(unknown ? unknownNote : "提现已被他人或系统处理，已刷新列表，请核对最新状态。", "warn");
          return;
        }
        const refusal = onRefused?.(cause, latest);
        if (closedRefusal && cause instanceof DRequestError) {
          throw new DRequestError(closedRefusal, cause.status, cause.code, cause.reasonCode);
        }
        throw refusal ?? cause;
      }
      pendingKeys.forget(scope, key);
      syncPending();
      await done(result);
    } finally {
      setSubmitting("");
    }
  };

  const runReview = (
    withdrawalNo: string,
    action: Exclude<D2SingleReviewAction, "RETRY_PAYOUT">,
    reason: string,
    form: BusinessFormValue | undefined,
    fromStatus: string,
    operator: string,
    onRefused?: (cause: unknown, latest: D2Withdrawal | null) => void,
  ) => sendCommand(
    reviewScope(withdrawalNo, action),
    { kind: "review", label: `${actionLabel(action)} · ${withdrawalNo}`, nos: [withdrawalNo], reason, operator, action, form, fromStatus },
    (key) => reviewD2Withdrawal(withdrawalNo, action, isCloseAction(action) ? { reason } : { ...businessInput(form), reason }, operator, key),
    async (updated) => {
      const state = statusLabel(updated.status);
      toast(`${shortNo(withdrawalNo)} 已${actionLabel(action)}${state.replace(/^已/, "") === actionLabel(action) ? "" : ` · ${state}`}`, "success");
      // 从列表发起的处理完留在列表（DP-50），只有抽屉开着这一笔时才刷新抽屉。
      await Promise.all([detailRef.current?.withdrawalNo === withdrawalNo ? openDetail(updated, false, true) : null, refresh()]);
    },
    onRefused,
  );

  const confirmReview = async (row: D2Withdrawal, action: D2ReviewAction) => {
    const seq = ++reviewConfirmSeq.current;
    const blocked = blockedReason(row, action);
    if (blocked) { toast(blocked, "warn"); return; }
    // 银行单放行要看收款账户资格，列表里没有这项，先进详情（D2-C62）。
    // 资格不合格的单在上面的 blocked 里已经拦下。
    if (action === "APPROVE" && row.chain === "BANK-VND" && (detailLoading || bankDetail?.withdrawalNo !== row.withdrawalNo)) {
      void openDetail(row);
      toast("银行提现要先确认收款账户，请在详情里放行", "info");
      return;
    }
    let addressVerificationRequired = false;
    if (action === "APPROVE") {
      const listSeq = requestSeq.current;
      const detailSeq = detailRequestSeq.current;
      const latest = await fetchD2WithdrawalDetail(row.withdrawalNo).catch(() => null);
      if (seq !== reviewConfirmSeq.current || listSeq !== requestSeq.current || detailSeq !== detailRequestSeq.current) return;
      if (latest?.addressVerificationRequired == null) {
        toast("暂时查不到这笔是不是大额，先不能放行，请重试。", "warn");
        return;
      }
      addressVerificationRequired = latest.addressVerificationRequired;
      if (addressVerificationRequired && !canApproveLarge) { toast(LARGE_BLOCK, "warn"); return; }
    }
    openActionConfirm(reviewRequest(row, action, addressVerificationRequired), row.withdrawalNo);
  };

  /** 覆盖率和开关排在勾选项前面（OP-42）。低于红线、已关停时入口已禁用，到这里的都是能放行的。 */
  const coverageFacts = () => <>
    {d5Ref.current && <Fact k="兑付覆盖率">{fmtPct(d5Ref.current.coverageRatio)}，红线 {fmtConfigPct(d5Ref.current.redlinePct)}</Fact>}
    {gateRef.current === "unknown" && <Fact k="提现开关">读不到，重读成功前不能放行</Fact>}
  </>;

  /** 这次失败后刷新读到的阻断：框留着，理由留着，但不能按旧依据再点一次（OP-127、OP-128）。 */
  const staleBlock = (action: D2SingleReviewAction) => !writesRef.current ? "列表读取失败，已暂停操作，请先刷新列表"
    : requiresApprovalGate(action) ? approveGateText(gateRef.current, d5Ref.current) : undefined;

  const submitReview = (
    row: D2Withdrawal,
    action: Exclude<D2SingleReviewAction, "RETRY_PAYOUT">,
    reason: string,
    form: BusinessFormValue | undefined,
    requestFor: (row: D2Withdrawal) => ActionConfirmReq,
  ) => {
    // 确认框开着时列表可能重读失败或开关变了，提交前按最新读取结果再查一次。
    const blocked = staleBlock(action);
    if (blocked) throw new Error(blocked);
    failedReviewDrafts.current.delete(reviewScope(row.withdrawalNo, action));
    return runReview(row.withdrawalNo, action, reason, form, row.status.toUpperCase(), OPERATOR(), (cause, latest) => {
      const current = latest?.withdrawalNo === row.withdrawalNo ? latest : null;
      const conflict = cause instanceof DRequestError && (cause.status === 409 || cause.code === 409);
      const stateChanged = current && current.status !== row.status;
      const currentActions = current?.allowedActions;
      const actionsChanged = conflict && currentActions && (
        !currentActions.includes(action)
        || (row.allowedActions && (currentActions.length !== row.allowedActions.length
          || row.allowedActions.some(candidate => !currentActions.includes(candidate))))
      );
      if (current && (stateChanged || actionsChanged)) {
        const state = withdrawalLabel(current);
        // 两句各占一行：状态名和动作名长短不一，连写时第二行会剩两三个字（孤行）。
        const note = <>这笔现在是「{state}」，{actionLabel(action)}没有执行。<br />关闭后按最新状态处理。</>;
        const latestBlock = current.actionBlockedReason ? blockedReasonText(current, current.actionBlockedReason) : undefined;
        // 冲突后框里只留读回的最新情况：不写生效标签和打开时的影响，事实栏先写状态变化（OP-97、VS-102、DT-12）。
        openActionConfirm({
          ...requestFor(current),
          detail: `当前 ${state}；账户 ${userStatusLabel(current.userStatus)}。`,
          blockedReason: note,
          effect: undefined,
          completionCopy: undefined,
          statedBrief: { impact: "下面是读回的最新情况。", check: "按最新状态和说明重新判断。" },
          facts: <Facts>
            <Fact k="状态">{stateChanged ? <Change from={withdrawalLabel(row)} to={state} settled /> : state}</Fact>
            <Fact k="提现单"><span data-mono>{current.withdrawalNo}</span></Fact>
            <Fact k="用户"><CustomerText row={current} /></Fact>
            <Fact k="金额">{amountText(current.amount)} {current.asset}</Fact>
            {latestBlock ? <Fact k="不能结束">{latestBlock.why}</Fact> : <Fact k="最新说明">{lifecycleSummary(current)}</Fact>}
          </Facts>,
        }, row.withdrawalNo);
        return;
      }
      const stale = isCloseAction(action) ? (!writesRef.current ? "列表读取失败，已暂停操作，请先刷新列表" : undefined) : staleBlock(action);
      const code = conflict ? cause.reasonCode ?? "" : "";
      const unreadClose = !current && isCloseAction(action) && (MOVED_STATE_CODES.includes(code) || CLOSE_EVIDENCE_REFUSALS.has(code));
      const blocked = unreadClose ? "最新情况没读到，关闭后重新打开详情再处理。"
        : stale ?? (!current && MOVED_STATE_CODES.includes(code) ? "最新状态没读到，关闭后刷新再处理。" : undefined);
      if (blocked) openActionConfirm({ ...requestFor(current ?? row), blockedReason: blocked }, row.withdrawalNo);
    });
  };

  const reviewRequest = (row: D2Withdrawal, action: D2ReviewAction, addressVerificationRequired = false): ActionConfirmReq => {
    const label = actionLabel(action);
    const brief = REVIEW_BRIEF[action];
    const fingerprint = reviewScope(row.withdrawalNo, action);
    const draft = failedReviewDrafts.current.get(fingerprint);
    const allowIndefiniteFreeze = action === "FREEZE" && supportsIndefiniteFreeze(row);
    return {
      briefKind: "funds",
      action: `${label}提现 · ${row.withdrawalNo}`,
      title: REVIEW_TITLE[action],
      detail: `当前 ${statusLabel(row.status)}；账户 ${userStatusLabel(row.userStatus)}。${action === "APPROVE" ? (row.chain === "BANK-VND" ? "确认后立即放行，交给银行打款，打款成功才算完成。" : "确认后立即放行，钱从储备中扣除。提交时系统会再查一次覆盖率，低于红线不会放行。") : action === "REJECT" ? "确认后立即拒绝并退款。" : "确认后立即生效。"}`,
      businessForm: actionBusinessForm(action, addressVerificationRequired, allowIndefiniteFreeze),
      initialReason: draft?.reason,
      getPendingBusinessValue: draft?.form ? () => draft.form : undefined,
      facts: reviewFacts(row, action, bankDetail?.withdrawalNo === row.withdrawalNo ? bankDetail : null, coverageFacts()),
      reasonMin: 8,
      reasonMax: 200,
      completionCopy: allowIndefiniteFreeze ? undefined : brief.impact,
      statedBrief: allowIndefiniteFreeze ? (value) => value.period === INDEFINITE_FREEZE ? INDEFINITE_FREEZE_BRIEF : brief : brief,
      effect: reviewEffect(action),
      confirmLabel: `确认${label}`,
      confirmTone: action === "APPROVE" || action === "REJECT" || action === "REFUND" ? "danger" : undefined,
      run: (reason, _newValue, businessValue) =>
        submitReview(row, action, reason, businessValue, latest => reviewRequest(latest, action, addressVerificationRequired)),
    };
  };

  const closeRequest = (row: D2Withdrawal, action: D2CloseAction): ActionConfirmReq => {
    const label = actionLabel(action);
    const fingerprint = reviewScope(row.withdrawalNo, action);
    return {
      briefKind: "funds",
      action: `${label} · ${row.withdrawalNo}`,
      title: CLOSE_TITLE[action],
      detail: `当前 ${statusLabel(row.status)}；账户 ${userStatusLabel(row.userStatus)}。确认后立即生效。`,
      facts: closeFacts(row, action),
      initialReason: failedReviewDrafts.current.get(fingerprint)?.reason,
      reasonMin: 8,
      reasonMax: 200,
      completionCopy: closeBrief(row, action).impact,
      statedBrief: closeBrief(row, action),
      effect: <><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag /></>,
      confirmLabel: `确认${label}`,
      // 不能撤销的最终确认用实心红（VS-25）。
      confirmTone: "danger",
      run: (reason) => {
        if (!writesRef.current) throw new Error("列表读取失败，已暂停操作，请先刷新列表");
        if (pendingKeys.list().some(record => record.nos.includes(row.withdrawalNo))) throw new Error(REVIEW_NOT_CONFIRMED);
        return submitReview(row, action, reason, undefined, latest => closeRequest(latest, action));
      },
    };
  };

  const finishNewReview = async (withdrawalNo: string, accepted: string) => {
    const open = detailRef.current;
    const [, latest] = await Promise.all([
      refresh(),
      open?.withdrawalNo === withdrawalNo ? openDetail(open, false, true) : fetchD2WithdrawalDetail(withdrawalNo).catch(() => null),
    ]);
    if (latest?.withdrawalNo === withdrawalNo) toast(`${shortNo(withdrawalNo)} ${accepted}`, "success");
    else toast(RECEIPT_READBACK_PENDING, "warn");
  };

  const assertNewReviewAvailable = (withdrawalNo: string) => {
    if (!writesRef.current) throw new Error("列表读取失败，已暂停操作，请先刷新列表");
    if (pendingKeys.list().some(record => record.nos.includes(withdrawalNo))) throw new Error(REVIEW_NOT_CONFIRMED);
  };

  // D2: B235 原轮次和大额核实随理由一同保存在原命令；回放直接消费这份内容。
  const runRetryPayout = (
    withdrawalNo: string, input: D2RetryPayoutInput, fromStatus: string, operator: string,
    onRefused?: (cause: unknown, latest: D2Withdrawal | null) => Error | void,
  ) => {
    // 已打开的确认框和旧命令重放都要按此刻的读取结果再查一次。
    const blocked = staleBlock("RETRY_PAYOUT");
    if (blocked) throw new Error(blocked);
    const { reason, ...retryPayout } = input;
    return sendCommand(
      retryPayoutScope(withdrawalNo, input.payoutAttemptNo),
      { kind: "review", action: "RETRY_PAYOUT", label: `重新打款 · ${withdrawalNo}`, nos: [withdrawalNo], reason, operator, fromStatus, retryPayout },
      key => retryD2Payout(withdrawalNo, { ...retryPayout, reason }, key),
      () => finishNewReview(withdrawalNo, statusLabel("REVIEW_PASSED")),
      onRefused,
    );
  };

  const retryRequest = (row: D2Withdrawal, blockedReason?: string): ActionConfirmReq => {
    const brief = retryBrief(row);
    const large = row.addressVerificationRequired === true;
    const payoutAttemptNo = row.payoutAttemptNo;
    const scope = payoutAttemptNo === undefined ? undefined : retryPayoutScope(row.withdrawalNo, payoutAttemptNo);
    const request: ActionConfirmReq = {
      briefKind: "funds",
      action: `重新打款 · ${row.withdrawalNo}`,
      title: "重新打款这笔提现",
      detail: `当前 ${statusLabel(row.status)}；账户 ${userStatusLabel(row.userStatus)}。确认后立即重新放行这一笔，提交时系统会把放行检查全部重跑一遍，不通过不扣钱。`,
      facts: retryFacts(row, () => void navigator.clipboard?.writeText(row.targetAddress).then(() => toast("已复制", "success"), () => toast("复制失败，请手动选择", "error")), coverageFacts()),
      // 大额勾选「地址与风险信息」，默认不勾；是提交条件，不是开框条件（D2 说明 5.2「核实字段」）。
      businessForm: large ? {
        kind: "multi-field", title: "大额重新打款核实", fields: [
          { key: "addressVerified", label: "我已核对地址与风险信息", inputKind: "checkbox", required: true, wide: true, current: "" },
        ],
      } : undefined,
      blockedReason,
      initialReason: scope ? failedReviewDrafts.current.get(scope)?.reason : undefined,
      reasonMin: 8,
      reasonMax: 200,
      // 重新打款按场景写占位（TX-11），提醒先排除上次失败的原因。
      completionCopy: brief.impact,
      statedBrief: brief,
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      confirmLabel: "确认重新打款",
      // 直接动钱的最终确认用实心红，同放行（VS-25）。
      confirmTone: "danger",
      run: (reason, _newValue, form) => {
        assertNewReviewAvailable(row.withdrawalNo);
        if (blockedReason) throw new Error(blockedReason);
        if (payoutAttemptNo === undefined) throw new Error(ADMIN_ERROR_MESSAGES.RETRY_ROUND_REQUIRED);
        if (large && !businessInput(form).addressVerified) throw new Error(ADMIN_ERROR_MESSAGES.WITHDRAWAL_ADDRESS_CONFIRMATION_REQUIRED);
        if (scope) failedReviewDrafts.current.delete(scope);
        return runRetryPayout(row.withdrawalNo, {
          payoutAttemptNo, ...(large ? { addressVerified: true } : {}), reason,
        }, row.status, OPERATOR(), (cause, latest) => {
          if (!(cause instanceof DRequestError)) return;
          const code = cause.reasonCode ?? "";
          // D2: B235 角色拒绝也可能是权限变化，仅在同轮读回已变大额时走门槛处理。
          const becameLarge = !large && cause.status === 422 && code === "WITHDRAWAL_ADDRESS_CONFIRMATION_REQUIRED";
          const largeRoleDenied = !large && cause.status === 403 && code === "WITHDRAWAL_ROLE_NOT_ALLOWED"
            && session?.role === "superadmin" && latest?.payoutAttemptNo === payoutAttemptNo
            && latest?.addressVerificationRequired === true;
          if (becameLarge || largeRoleDenied) {
            const blockedReason = largeRoleDenied ? RETRY_BECAME_LARGE_ROLE : RETRY_BECAME_LARGE;
            openActionConfirm({ ...request, blockedReason }, row.withdrawalNo);
            if (largeRoleDenied) announcePermissionDenied({ silent: true });
            return new Error(blockedReason);
          }
          const stale = staleBlock("RETRY_PAYOUT");
          const locked = code === "RETRY_ROUND_STALE" || !!latest && latest.payoutAttemptNo !== payoutAttemptNo
            ? retryStaleText(row, latest)
            : stale ? stale : !latest ? "最新情况没读到，关闭后重新打开详情再处理。"
            : !retryCandidate(latest) ? ADMIN_ERROR_MESSAGES.INVALID_STATE_TRANSITION
            : latest.addressVerificationRequired !== row.addressVerificationRequired
              ? retryBlockFor(latest) ?? ADMIN_ERROR_MESSAGES.WITHDRAWAL_STATE_CONFLICT : retryBlockFor(latest);
          if (locked) openActionConfirm({ ...request, blockedReason: locked }, row.withdrawalNo);
          return new DRequestError(retryBlockedText(code, cause.message), cause.status, cause.code, cause.reasonCode);
        });
      },
    };
    return request;
  };

  const retryStaleText = (row: D2Withdrawal, latest: D2Withdrawal | null) =>
    latest?.payoutAttemptNo !== undefined && latest.payoutAttemptNo > (row.payoutAttemptNo ?? 0)
      ? `这笔已有第 ${latest.payoutAttemptNo} 次打款，框里的信息已过时。关闭后重新核对。`
      : ADMIN_ERROR_MESSAGES.RETRY_ROUND_STALE;

  const confirmRetryPayout = async (row: D2Withdrawal) => {
    if (!canRetryPayout || detailBlockedReason(row, "RETRY_PAYOUT") || retryBlockFor(row)) return;
    const seq = ++reviewConfirmSeq.current;
    const listSeq = requestSeq.current;
    const detailSeq = detailRequestSeq.current;
    const latest = await fetchD2WithdrawalDetail(row.withdrawalNo).catch(() => null);
    if (seq !== reviewConfirmSeq.current || listSeq !== requestSeq.current || detailSeq !== detailRequestSeq.current) return;
    if (staleBlock("RETRY_PAYOUT")) return;
    const block = latest?.withdrawalNo !== row.withdrawalNo ? "最新情况没读到，关闭后重新打开详情再处理。"
      : latest.payoutAttemptNo !== row.payoutAttemptNo ? retryStaleText(row, latest)
      : !retryCandidate(latest) ? ADMIN_ERROR_MESSAGES.INVALID_STATE_TRANSITION : retryBlockFor(latest);
    if (latest?.withdrawalNo === row.withdrawalNo) void openDetail(latest, true);
    openActionConfirm(block || !latest ? retryRequest(row, block) : retryRequest(latest), row.withdrawalNo);
  };

  // D2: B239 登记和重新打款共用按整单持有的待确认记录、原操作查询及同键重放。
  const runLateReview = (
    withdrawalNo: string, input: D2LateConflictReviewInput, operator: string,
    onRefused?: (cause: unknown, latest: D2Withdrawal | null) => Error | void,
  ) => {
    const { reason, ...lateReview } = input;
    return sendCommand(
      lateReviewScope(withdrawalNo, input.ref),
      { kind: "late-conflict", label: `登记核对结论 · ${withdrawalNo}`, nos: [withdrawalNo], reason, operator, fromStatus: "REFUNDED", lateReview },
      key => reviewD2LateConflict(withdrawalNo, { ...lateReview, reason }, key),
      () => finishNewReview(withdrawalNo, "已登记核对结论"),
      onRefused,
    );
  };

  const lateReviewRequest = (row: D2Withdrawal, conflict: D2LateConflict): ActionConfirmReq => {
    const brief = { impact: "只记下核对结论，不动钱，不改提现状态；登记后这笔离开「要处理」。", check: "先核对原单的打款结果和用户有没有重复到账，理由写清依据或工单号。" };
    const scope = lateReviewScope(row.withdrawalNo, conflict.ref);
    // 银行的报来时间和银行折叠一样按越南时间显示（TX-25 例外）；Cregis 的时间都是业务时区，块尾写一次。
    const bank = conflict.channel === "BANK";
    const draft = failedReviewDrafts.current.get(scope);
    const request: ActionConfirmReq = {
      briefKind: "record",
      action: `登记核对结论 · ${row.withdrawalNo}`,
      title: "登记冲突的核对结论",
      detail: "这笔已退款后，打款方又报了「已打款」。这里只记下核对结论：不动钱，不改提现状态，这笔仍是已退款。",
      facts: <div className="rd-stack"><Facts>
        <Fact k="结束后收到" lead>{`${conflict.channel === "BANK" ? "银行" : "Cregis "}报「已打款」`}</Fact>
        <Fact k="冲突凭证号"><span data-mono>{conflict.ref}</span></Fact>
        <Fact k="报来时间">{bank ? bankEvidenceTime(conflict.receivedAt) : timeText(conflict.receivedAt)}</Fact>
        <Fact k="重查原单">{conflict.recheckedAt ? (bank ? zonedTimeText : timeText)(conflict.recheckedAt) : <span className="rd-weak">无</span>}</Fact>
        <Fact k="提现单"><span data-mono>{row.withdrawalNo}</span></Fact>
      </Facts>{!bank && <p className="rd-note">时间均为{businessZone().label}</p>}</div>,
      businessForm: { kind: "multi-field", fields: [
        { key: "conclusion", label: "核对结论", inputKind: "select", segments: true, mustChoose: true, required: true, wide: true, current: "",
          options: ["NO_DUPLICATE", "RECOVERED"], optionLabels: LATE_CONCLUSION_LABEL },
      ] },
      reasonMin: 8,
      reasonMax: 200,
      initialReason: draft?.reason,
      getPendingBusinessValue: draft?.form ? () => draft.form : undefined,
      completionCopy: brief.impact,
      statedBrief: brief,
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      confirmLabel: "确认登记",
      // 只记结论、不动钱，确认用主按钮，不用危险色（VS-25）。
      confirmTone: "primary",
      run: (reason, _newValue, form) => {
        assertNewReviewAvailable(row.withdrawalNo);
        const open = detailRef.current;
        const current = open?.withdrawalNo === row.withdrawalNo ? open.lateConflict : null;
        if (!current?.needsReview || current.ref !== conflict.ref) throw new Error(ADMIN_ERROR_MESSAGES.LATE_CONFLICT_STALE);
        if (!current.recheckedAt) throw new Error(ADMIN_ERROR_MESSAGES.LATE_CONFLICT_RECHECK_REQUIRED);
        const conclusion = form?.conclusion;
        if (conclusion !== "NO_DUPLICATE" && conclusion !== "RECOVERED") throw new Error(ADMIN_ERROR_MESSAGES.LATE_CONFLICT_REVIEW_INVALID);
        failedReviewDrafts.current.delete(scope);
        return runLateReview(row.withdrawalNo, { ref: conflict.ref, conclusion, reason }, OPERATOR(), (cause) => {
          if (!(cause instanceof DRequestError) || (cause.status !== 409 && cause.code !== 409)) return;
          const code = cause.reasonCode;
          if (code === "LATE_CONFLICT_STALE" || code === "LATE_CONFLICT_RECHECK_REQUIRED" || code === "LATE_CONFLICT_NOT_PENDING") {
            openActionConfirm({ ...request, blockedReason: ADMIN_ERROR_MESSAGES[code] }, row.withdrawalNo);
          }
        });
      },
    };
    return request;
  };

  const openDetail = async (row: D2Withdrawal, alreadyRead = false, readback = false, keep = false) => {
    const seq = ++detailRequestSeq.current;
    const signal = detailRead.start(readback);
    setDetail(row);
    setDetailKept(keep);
    if (!keep) { setBankDetail(null); setCregisDetail(null); }
    setChannelError("");
    setDetailLoading(true);
    setDetailError("");
    try {
      const latest = alreadyRead ? row : await fetchD2WithdrawalDetail(row.withdrawalNo, signal);
      if (seq !== detailRequestSeq.current) return null;
      setDetail(latest);
      // 主单回读用于冲突确认。渠道读失败时保留主单，沿用渠道区的不可用状态。
      let channelFailure = "";
      const noteChannel = (cause: unknown) => { channelFailure = displayAdminReadError(cause); return null; };
      const bank = latest.chain === "BANK-VND" ? await fetchD2BankPayout(row.withdrawalNo, signal).catch(noteChannel) : null;
      const cregis = isCregisWithdrawal(latest) ? await fetchD2CregisPayout(row.withdrawalNo, signal).catch(noteChannel) : null;
      if (seq !== detailRequestSeq.current) return null;
      setBankDetail(bank);
      setCregisDetail(cregis);
      setChannelError(channelFailure);
      return latest;
    } catch (cause) {
      if (seq !== detailRequestSeq.current) return null;
      setBankDetail(null);
      setCregisDetail(null);
      // 抽屉开着，失败只写在抽屉里，不再弹一条（VS-107）。
      setDetailError(cause instanceof Error ? displayAdminReadError(cause) : "单笔详情读取失败");
      return null;
    } finally {
      if (seq === detailRequestSeq.current) setDetailLoading(false);
    }
  };

  const reopenDetail = async () => detailRef.current ? openDetail(detailRef.current, false, true) : null;

  /** 打款信息区单独重读，不重读主单（ST-35）。 */
  const reloadChannel = async (row: D2Withdrawal) => {
    const seq = ++detailRequestSeq.current;
    const signal = detailRead.start();
    setChannelError("");
    try {
      if (row.chain === "BANK-VND") {
        const bank = await fetchD2BankPayout(row.withdrawalNo, signal);
        if (seq === detailRequestSeq.current) setBankDetail(bank);
      } else {
        const cregis = await fetchD2CregisPayout(row.withdrawalNo, signal);
        if (seq === detailRequestSeq.current) setCregisDetail(cregis);
      }
    } catch (cause) {
      if (seq === detailRequestSeq.current) setChannelError(displayAdminReadError(cause));
    }
  };

  const readClosedCheck = async (receipt: ClosedCheckReceipt, part?: "withdrawal" | "channel") => {
    const { withdrawalNo, kind } = receipt;
    const inDrawer = detailRef.current?.withdrawalNo === withdrawalNo;
    const seq = inDrawer && !part ? ++detailRequestSeq.current : detailRequestSeq.current;
    const sameDrawer = () => inDrawer && seq === detailRequestSeq.current && detailRef.current?.withdrawalNo === withdrawalNo;
    const readsWithdrawal = part !== "channel";
    const readsChannel = part !== "withdrawal";
    const saveRead = (key: "withdrawal" | "channel", read: ClosedCheckRead) =>
      setClosedChannelChecks(current => current[withdrawalNo]?.receipt === receipt
        ? { ...current, [withdrawalNo]: { ...current[withdrawalNo], [key]: read } } : current);

    if (inDrawer && readsWithdrawal) {
      setDetailError("");
      setDetailLoading(true);
    }
    if (inDrawer && readsChannel) {
      setChannelError("");
      setBankDetail(null);
      setCregisDetail(null);
    }
    const readWithdrawal = async () => {
      saveRead("withdrawal", null);
      try {
        const latest = await fetchD2WithdrawalDetail(withdrawalNo);
        if (latest.withdrawalNo !== withdrawalNo) throw Object.assign(new Error("收到的数据不完整，已停止显示。"), { backendMessage: "D2_RESPONSE_INVALID" });
        saveRead("withdrawal", { status: withdrawalLabel(latest) });
        if (sameDrawer()) setDetail(latest);
      } catch (cause) {
        const error = displayAdminReadError(cause);
        saveRead("withdrawal", { error });
        if (sameDrawer()) setDetailError(error);
      } finally {
        if (sameDrawer()) setDetailLoading(false);
      }
    };
    const readChannel = async () => {
      saveRead("channel", null);
      try {
        const latest = await (kind === "bank" ? fetchD2BankPayout(withdrawalNo) : fetchD2CregisPayout(withdrawalNo));
        if ("canRequery" in latest) {
          if (sameDrawer()) setBankDetail(latest);
          saveRead("channel", { status: bankPayoutStateLabel(latest.state) });
        } else {
          if (sameDrawer()) setCregisDetail(latest);
          saveRead("channel", { status: cregisStatusLabel(latest.state) });
        }
      } catch (cause) {
        const error = displayAdminReadError(cause);
        saveRead("channel", { error });
        if (sameDrawer()) setChannelError(error);
      }
    };
    await Promise.all([readsWithdrawal && readWithdrawal(), readsChannel && readChannel()]);
  };

  const finishClosedCheck = async (receipt: ClosedCheckReceipt) => {
    setClosedChannelChecks(current => ({ ...current, [receipt.withdrawalNo]: { receipt, withdrawal: null, channel: null } }));
    await Promise.all([readClosedCheck(receipt), refresh()]);
  };

  const runCregisRecovery = (row: Pick<D2Withdrawal, "withdrawalNo">, providerCid: string, reason: string, operator = OPERATOR(), fromStatus?: string) => sendCommand(
    `cregis-recover|${row.withdrawalNo}`,
    { kind: "cregis", label: `核对 Cregis 打款单 · ${row.withdrawalNo}`, nos: [row.withdrawalNo], reason, operator, providerCid, fromStatus },
    (key) => recoverD2CregisPayout(row.withdrawalNo, providerCid, reason, key),
    async ({ state, observedProviderStatus }) => {
      if (observedProviderStatus !== null) {
        await finishClosedCheck({ withdrawalNo: row.withdrawalNo, kind: "cregis", observed: CREGIS_PROVIDER_STATUS[observedProviderStatus] });
        return;
      }
      if (state === "TX_ORPHANED") {
        const open = detailRef.current;
        const read = open?.withdrawalNo === row.withdrawalNo
          ? openDetail(open, false, true) : fetchD2WithdrawalDetail(row.withdrawalNo).catch(() => null);
        const [, latest] = await Promise.all([refresh(), read]);
        const lost = latest?.withdrawalNo === row.withdrawalNo && (latest.actionBlockedReason === "ERC20_CONFIRMATION_LOST"
          || latest.actionBlockedReason == null && erc20ConfirmationLost(latest));
        toast(lost ? "已核对：链上确认不足，继续冻结占额，不能退款。" : "原单已核对，打款结果仍待确认，请查看最新详情。", "success");
        return;
      }
      toast("已核对，系统会继续跟进这笔提现，没有重新打款", "success");
      await Promise.all([refresh(), reopenDetail()]);
    },
  );

  const confirmCregisRecovery = (row: D2Withdrawal, cregis: D2CregisPayout) => {
    if (!canCheckCregisPayout(row, cregis)
        || !hasAuthority("finance_d2_read") || !hasAuthority("finance_d2_withdrawal_approve")) return;
    const closed = row.status === "REFUNDED";
    const impact = closed ? "查询 Cregis 原单，提现仍为已退款，资金不变。" : "系统核对收款地址和金额后继续跟进这笔提现，不会重新打款。";
    openActionConfirm({ briefKind: "record",
      action: `核对 Cregis 打款单 · ${row.withdrawalNo}`,
      title: "核对 Cregis 打款单",
      facts: <Facts><Fact k="提现单"><span data-mono>{row.withdrawalNo}</span></Fact><Fact k="金额">{amountText(row.amount)} {row.asset}</Fact><Fact k="用户"><CustomerText row={row} /></Fact></Facts>,
      detail: closed ? impact : "到 Cregis 查到这笔提现的打款单号（CID）填在下面。系统会核对收款地址和金额，然后继续跟进这笔提现，不会重新打款。",
      businessForm: { kind: "multi-field", title: "",
        feedback: (value) => {
          const cid = (value.providerCid ?? "").trim();
          const outOfRange = /^[1-9][0-9]{18}$/.test(cid) && cid > "9223372036854775807";
          const wrongOriginal = closed && cid !== "" && cid !== cregis.providerCid;
          return { field: "providerCid", invalid: outOfRange || wrongOriginal,
            message: outOfRange ? "CID 超出有效号码范围，请到 Cregis 核对原单号。" : wrongOriginal ? "填这笔提现原来的打款单号。" : "" };
        },
        fields: [
        { key: "providerCid", label: "Cregis 打款单号（CID）", inputKind: "text", required: true,
          current: cregis.providerCid ?? "", minLength: 1, maxLength: 19, pattern: "^[1-9][0-9]{0,18}$",
          patternMessage: "CID 是不以 0 开头的数字", explain: "填这笔提现原来的打款单号，不要新建打款单。" },
      ] },
      reasonMin: 10, reasonMax: 200, completionCopy: impact,
      statedBrief: { impact, check: "填这笔原来的打款单号，不要新建打款单，理由写清依据或工单号。" },
      permissionDeniedDetail: CREGIS_CHECK_DENIED,
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      confirmLabel: "确认核对",
      run: (reason, _newValue, form) => runCregisRecovery(row, String((form as Record<string, unknown> | undefined)?.providerCid ?? "").trim(), reason, OPERATOR(), closed ? row.status : undefined),
    }, row.withdrawalNo);
  };

  const runBankRequery = (
    row: Pick<D2Withdrawal, "withdrawalNo">,
    bank: Pick<D2BankPayout, "version">,
    reason: string,
    operator = OPERATOR(),
    fromStatus?: string,
    onRefused?: (cause: unknown) => void,
  ) => sendCommand(
    `bank-requery:${row.withdrawalNo}:${bank.version}`,
    { kind: "bank", label: `查询银行打款结果 · ${row.withdrawalNo}`, nos: [row.withdrawalNo], reason, operator, version: bank.version, fromStatus },
    (key) => requeryD2BankPayout(row.withdrawalNo, bank.version, reason, key),
    async (state) => {
      if (fromStatus === "REFUNDED") {
        await finishClosedCheck({ withdrawalNo: row.withdrawalNo, kind: "bank", observed: bankPayoutStateLabel(state) });
        return;
      }
      toast(state === "MANUAL_REVIEW" ? "结果还不明确，继续人工核对；没有重复打款" : "已按打款方的结果处理完成", state === "MANUAL_REVIEW" ? "warn" : "success");
      await Promise.all([refresh(), reopenDetail()]);
    },
    onRefused,
  );

  const confirmBankRequery = (row: D2Withdrawal, bank: D2BankPayout) => {
    const closed = row.status === "REFUNDED";
    const impact = closed ? "向打款方查询原单，提现仍为已退款，资金不变。" : "向打款方查询原单，不会重新打款。";
    const request: ActionConfirmReq = { briefKind: "record",
      action: `查询银行打款结果 · ${row.withdrawalNo}`,
      title: "查询银行打款结果",
      facts: <Facts><Fact k="提现单"><span data-mono>{row.withdrawalNo}</span></Fact><Fact k="金额">{amountText(row.amount)} {row.asset}</Fact><Fact k="用户"><CustomerText row={row} /></Fact></Facts>,
      detail: closed ? impact : "向打款方查询这笔打款的结果，不会重新打款。结果明确就自动完成或退回；有疑问的继续人工核对。原因里不要写完整银行卡号。",
      reasonMin: 10, reasonMax: 200, completionCopy: impact,
      statedBrief: { impact, check: "理由写清依据或工单号，不要写完整银行卡号。" },
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      confirmLabel: "确认查询",
      run: (reason) => runBankRequery(row, bank, reason, OPERATOR(), closed ? row.status : undefined, (cause) => {
        if (closed && cause instanceof DRequestError && (cause.status === 409 || cause.code === 409)
            && cause.reasonCode === BANK_REPLAY_STALE) {
          openActionConfirm({ ...request,
            blockedReason: "这笔已结束，退款不受影响。银行打款状态刚刚变了，这次没有查。请关闭确认框，在「银行打款」核对最新详情。",
          }, row.withdrawalNo);
        }
      }),
    };
    openActionConfirm(request, row.withdrawalNo);
  };

  const runDevelopmentSimulation = (withdrawalNo: string, reason: string, operator = OPERATOR()) => sendCommand(
    developmentSimulationScope(withdrawalNo),
    { kind: "simulate", label: `模拟冷却到期 · ${withdrawalNo}`, nos: [withdrawalNo], reason, operator },
    (key) => simulateD2CooldownExpiry(withdrawalNo, reason, key),
    async (updated) => {
      toast(`${withdrawalNo} 已模拟冷却到期 · 结果：${statusLabel(updated.status)}`, "success");
      await Promise.all([openDetail(updated, false, true), refresh()]);
    },
  );

  const confirmDevelopmentSimulation = (row: D2Withdrawal) => {
    if (simulationBlockedReason(row)) return;
    openActionConfirm({ briefKind: "record",
      action: `模拟冷却到期 · ${row.withdrawalNo}`,
      title: "模拟冷却到期",
      facts: <Facts><Fact k="当前状态" lead>{statusLabel(row.status)}</Fact><Fact k="提现单"><span data-mono>{row.withdrawalNo}</span></Fact><Fact k="金额">{amountText(row.amount)} {row.asset}</Fact><Fact k="本次影响">提前触发到期复查，可能自动放行、转待审核、冻结或再次延迟。</Fact></Facts>,
      detail: "仅测试环境可用。把这笔测试提现的冷却时间提前到现在，然后按正常流程重新检查风险规则、风险分、覆盖率和提现开关。",
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      coverageCheck: "模拟到期后，系统重新检查；尝试自动放行时才检查兑付覆盖率，低于红线会转待审核。",
      coverage: d5 ? { coverageRatio: d5.coverageRatio, redlinePct: d5.redlinePct } : undefined,
      statedBrief: { impact: "把冷却时间提前到现在，再按正常到期流程处理，可能放行、转待审核、冻结或再次延迟。", check: "核对测试提现单和模拟依据。系统尝试自动放行时才检查兑付覆盖率，低于红线会转待审核。" },
      reasonMin: 8,
      reasonMax: 200,
      completionCopy: "提前触发到期复查，可能自动放行、转待审核、冻结或再次延迟。",
      run: (reason) => runDevelopmentSimulation(row.withdrawalNo, reason),
    });
  };

  const closeDetail = () => {
    detailRequestSeq.current += 1;
    detailRead.cancel();
    setDetail(null);
    setBankDetail(null);
    setCregisDetail(null);
    setDetailLoading(false);
    setDetailError("");
  };

  const handleInvalidDate = (event: FormEvent<HTMLInputElement>) => {
    if (!event.currentTarget.validity.badInput) return;
    event.preventDefault();
    setDateError("incomplete");
  };

  // 负数或不是数字时浏览器不提交表单，原因写到筛选条下（ST-19），不弹浏览器自己的提示。
  const handleInvalidAmount = (side: "min" | "max") => (event: FormEvent<HTMLInputElement>) => {
    event.preventDefault();
    setAmountBad((current) => ({ ...current, [side]: true }));
  };

  const submitQuery = () => {
    // 走到这里说明浏览器的检查都过了，金额框不再算填错。
    setAmountBad({ min: false, max: false });
    if (!riskScoreIsValid(draft.minRiskScore)) return;
    const invalidRange = draft.minAmount !== "" && draft.maxAmount !== "" && Number(draft.minAmount) > Number(draft.maxAmount);
    const invalidDates = [draft.createdFrom, draft.createdTo].some((value) => value !== "" && !isWithdrawalDate(value))
      || isReversedDateRange(draft.createdFrom, draft.createdTo);
    setAmountRangeInvalid(invalidRange);
    setDateError(invalidDates ? "invalid" : null);
    if (!invalidRange && !invalidDates) {
      const next = customerFilter.validate();
      if (!next) return;
      void load({ ...query, ...draft, userId: next.value ? "" : query.userId, page: 1 }, {
        advisor: advisorFilter.draftAdvisorId,
        customer: next.params,
        apply: () => { advisorFilter.submit(); customerFilter.apply(next); setKeywordLost(false); },
      });
    }
  };

  const resetDateInputs = () => {
    setDateError(null);
    // 半填日期的 value 已是空字符串，通过重建输入框清掉原生编辑状态。
    setDateInputRevision((current) => current + 1);
  };

  const applyFilters = (patch: Partial<D2Filters>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setAmountRangeInvalid(false);
    setAmountBad({ min: false, max: false });
    if (patch.createdFrom === "" && patch.createdTo === "") resetDateInputs();
    else setDateError(null);
    setQuery((current) => ({ ...current, ...patch, page: 1 }));
  };

  const resetAdvancedFilters = () => {
    customerFilter.clear();
    setRuleFilter("");
    advisorFilter.clearAdvisor();
    applyFilters({ createdFrom: "", createdTo: "", minAmount: "", maxAmount: "", minRiskScore: "", ipSegment: "", sortBy: "createdAt", sortDirection: "desc" });
  };

  const resetFilters = (group: D2Group, userId = "") => {
    setKeywordLost(false);
    customerFilter.clear();
    setRuleFilter("");
    advisorFilter.clear();
    setDraft(DEFAULT_FILTERS);
    setAmountRangeInvalid(false);
    setAmountBad({ min: false, max: false });
    resetDateInputs();
    setQuery((current) => ({ ...DEFAULT_QUERY, group, pageSize: current.pageSize, userId }));
  };
  const clearAllFilters = () => resetFilters(defaultGroup);

  const setPage = (page: number) => setQuery((current) => ({ ...current, page }));
  const setPageSize = (pageSize: number) => setQuery((current) => ({ ...current, pageSize, page: 1 }));
  const setGroup = (group: D2Group) => setQuery((current) => ({ ...current, group, status: "", page: 1 }));
  const setStatus = (status: string) => setQuery((current) => ({ ...current, status, page: 1 }));

  const selectableVisibleRows = batchableRows.filter((row) => batchSelectable(row, batchAction, availableBatchActions, approveBlock));
  const allVisibleSelected = selectableVisibleRows.length > 0
    && selectableVisibleRows.every((row) => selected.has(row.withdrawalNo));
  const toggleVisibleSelection = (checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const row of selectableVisibleRows) checked ? next.add(row.withdrawalNo) : next.delete(row.withdrawalNo);
      return next;
    });
  };

  const runBatch = (action: D2BatchAction, ids: string[], reason: string, form: BusinessFormValue | undefined, operator = OPERATOR(), retry = false) => sendCommand(
    batchScope(action, ids),
    { kind: "batch", label: `批量${actionLabel(action)} · ${ids.length} 笔`, nos: ids, reason, operator, action, form },
    (key) => reviewD2WithdrawalsBatch(action, ids, { ...businessInput(form), reason }, operator, key),
    async (result: D2BatchResult) => {
      const summary = `批次 ${result.batchId}：成功 ${result.accepted.length} 笔 / 大额转人工 ${result.rejected.length} 笔 / 未执行 ${result.conflicts.length} 笔${result.conflicts.length ? `；${batchConflictText(result)}` : ""}`;
      await refresh();
      // 一笔也没执行、又不是状态变了：留在确认框改了再提交，不当成功收尾（BUG-291）。重试没有确认框，看结果窗。
      if (!retry && result.accepted.length === 0 && result.rejected.length === 0 && result.conflicts.some((conflict) => !MOVED_STATE_CODES.includes(conflict.reason))) throw new Error(summary);
      setBatchResult({ action, result });
    },
  );

  const batchRequest = (action: D2BatchAction, targets: D2Withdrawal[], excluded: number): ActionConfirmReq => {
    const ids = targets.map((row) => row.withdrawalNo).sort();
    const fingerprint = batchScope(action, ids);
    const draft = failedReviewDrafts.current.get(fingerprint);
    const approve = action === "APPROVE";
    const { amount, manual, manualText } = batchAmounts(action, targets,
      writesRef.current && batchApprovalPreviewAvailable(gateRef.current, d5Ref.current));
    const batchImpact = REVIEW_BRIEF[action].impact.replace("这笔提现", "这些提现").replace("这笔", "这些单");
    const batchBrief = { impact: batchImpact, check: REVIEW_BRIEF[action].check };
    const allowIndefiniteFreeze = action === "FREEZE" && targets.every(supportsIndefiniteFreeze);
    return { briefKind: "funds",
      action: `批量执行 · ${actionLabel(action)}`,
      title: `批量${REVIEW_TITLE[action]}`,
      detail: `将对 ${ids.length} 笔提现执行${actionLabel(action)}（不符合条件的已自动排除）。${action === "REJECT" ? "完成后为已退款。" : ""}提交后看批量结果。`,
      businessForm: actionBusinessForm(action, false, allowIndefiniteFreeze),
      initialReason: draft?.reason,
      getPendingBusinessValue: draft?.form ? () => draft.form : undefined,
      facts: <>
        <Facts>
          <Fact k={approve ? "这次放行金额" : "合计金额"} lead tone="role-1" unit={amount === undefined ? undefined : "USDT"}>{amount ?? "—"}</Fact>
          <Fact k="笔数">{ids.length} 笔{excluded > 0 ? `，另有 ${excluded} 笔不适用，不会提交` : ""}</Fact>
          {manualText && <Fact k="转人工">{manualText}</Fact>}
          {approve && coverageFacts()}
          {REVIEW_UNDO[action] && <Fact k="能否撤销" tone={REVIEW_UNDO_TONE[action]}>{REVIEW_UNDO[action]}</Fact>}
          <Fact k="处理方式">逐笔处理，可能部分成功</Fact>
        </Facts>
        <ul className="rd-recipients" tabIndex={0} aria-label="这次处理的提现单">
          {targets.map((row) => <li key={row.withdrawalNo} className="d2-batch-row">
            <span data-mono title={row.withdrawalNo}>{shortNo(row.withdrawalNo)}</span>
            <span>{amountText(row.amount)} {row.asset}</span>
            <span>{manual.includes(row) ? "转人工" : `${routingPriorityLabel(row)} · ${k4RiskText(row)}`}</span>
            {approve && <span className="d2-batch-pay">{chainText(row)} · <span data-mono>{row.targetAddress}</span></span>}
          </li>)}
        </ul>
      </>,
      reasonMin: 8,
      reasonMax: 200,
      completionCopy: allowIndefiniteFreeze ? undefined : batchImpact,
      statedBrief: allowIndefiniteFreeze ? (value) => value.period === INDEFINITE_FREEZE ? INDEFINITE_FREEZE_BRIEF : batchBrief : batchBrief,
      effect: reviewEffect(action),
      confirmLabel: `确认批量${actionLabel(action)}`,
      confirmTone: action === "APPROVE" || action === "REJECT" ? "danger" : undefined,
      run: async (reason, _newValue, businessValue) => {
        const blocked = staleBlock(action);
        if (blocked) throw new Error(blocked);
        try {
          failedReviewDrafts.current.delete(fingerprint);
          await runBatch(action, ids, reason, businessValue);
        } catch (cause) {
          const stale = staleBlock(action);
          if (stale) openActionConfirm({ ...batchRequest(action, targets, excluded), blockedReason: stale });
          throw cause;
        }
      },
    };
  };

  const confirmBatch = () => {
    const action = batchAction;
    if (!action) { toast("请先选择批量操作，再勾选提现单", "warn"); return; }
    // 只提交「当前筛选结果里真正可执行」的行；弹窗里报的笔数与下面 run 提交的是同一个 ids。
    if (submittableRows.length === 0) { toast("当前没有可以执行这个操作的提现单", "warn"); return; }
    openActionConfirm(batchRequest(action, submittableRows, selectedRows.length - submittableRows.length));
  };

  const notePending = (record: D2PendingCommand, note: string) => setPendingNotes((current) => ({ ...current, [record.commandKey]: `${businessClock(Date.now())} ${note}` }));

  /** Visual closure forms pass evidence here; the old record is removed only on an authoritative terminal. */
  const checkInvestigation = async (record: D2PendingCommand, evidence?: FundCommandEvidence, allowReplay = !evidence) => {
    setSubmitting(record.fingerprint);
    try {
      const receipt = await checkFundCommand(record, evidence);
      const result = fundCommandResult(receipt);
      const failed = (record.kind === "review" || record.kind === "batch" || record.kind === "late-conflict")
        && (result === "FAILED" || result === "REJECTED");
      if (receipt && (failed || fundCommandSettled(receipt) || record.kind === "batch" && fundCommandBatchResolved(receipt, record.nos))) {
        if (record.kind !== "batch" && result === "SUCCEEDED") {
          const latest = await fetchD2WithdrawalDetail(record.nos[0]).catch(() => null);
          const retryReadBack = !record.retryPayout || (latest?.payoutAttemptNo ?? 0) > record.retryPayout.payoutAttemptNo;
          const conflict = latest?.lateConflict;
          const conflictReadBack = !record.lateReview || !!conflict
            && (conflict.ref !== record.lateReview.ref || conflict.review?.conclusion === record.lateReview.conclusion);
          if (latest?.withdrawalNo !== record.nos[0] || isCloseAction(record.action) && latest.status !== "REFUNDED"
            || !retryReadBack || !conflictReadBack) {
            setInvestigationResults(current => ({ ...current, [record.commandKey]: { receipt } }));
            return { cleared: false, latest: latest?.withdrawalNo === record.nos[0] ? latest : null };
          }
        }
        if (failed && receipt.originalStatus !== "CONFIRMED_REJECTED") {
          failedReviewDrafts.current.set(record.fingerprint, { reason: record.reason,
            form: record.lateReview ? { conclusion: record.lateReview.conclusion } : record.form });
        }
        pendingKeys.forget(record.fingerprint, record.commandKey);
        syncPending();
        const status = failed && receipt.originalStatus !== "CONFIRMED_REJECTED" ? "FAILED" : receipt.originalStatus;
        setSettled(current => [...current.filter(item => item.key !== record.commandKey), { key: record.commandKey, label: record.label, status, ...(receipt.batch ? { batch: receipt.batch } : {}) }]);
        if (record.kind === "batch" && receipt.batch && record.action) setSettledBatches(current => ({ ...current, [record.commandKey]: record.action as D2BatchAction }));
        await Promise.all([refresh(), detailRef.current && record.nos.includes(detailRef.current.withdrawalNo) ? reopenDetail() : null]);
        return { cleared: true };
      }
      setInvestigationResults(current => ({
        ...current, [record.commandKey]: { receipt, replayAuthorized: allowReplay && receipt === null },
      }));
      return { cleared: false };
    } catch (cause) {
      const error = displayAdminReadError(cause);
      const backendMessage = cause instanceof Error && "backendMessage" in cause && typeof cause.backendMessage === "string"
        ? cause.backendMessage : undefined;
      // 结案失败由结案框自己说，不覆盖这一行上次查询的结果。
      if (!evidence) setInvestigationResults(current => {
        const previous = current[record.commandKey];
        if (previous && "receipt" in previous && fundCommandResult(previous.receipt) === "SUCCEEDED") return current;
        return { ...current, [record.commandKey]: { error, backendMessage } };
      });
      throw cause;
    } finally { setSubmitting(""); }
  };

  /** 重试也是写操作，按这个账号现在的权限判断，和原入口一样（OP-124）。读回核对不受影响。 */
  const canRetry = (record: D2PendingCommand) => {
    if (record.kind === "cregis") return hasAuthority("finance_d2_read") && hasAuthority("finance_d2_withdrawal_approve");
    if (record.kind === "bank") return hasAuthority("finance_d2_withdrawal_approve") && hasAuthority("finance_d2_withdrawal_refund");
    if (record.kind === "simulate") return hasAuthority("finance_d2_withdrawal_approve");
    if (record.kind === "late-conflict") return canUseCloseAction("CLOSE");
    const action = record.action;
    if (!action) return false;
    if (action === "RETRY_PAYOUT") return canRetryPayout && (!record.retryPayout?.addressVerified || canRetryLargePayout);
    if (isCloseAction(action)) return record.kind === "review" && canUseCloseAction(action);
    if (record.kind === "batch") return canBatch && availableBatchActions.some(candidate => candidate === action);
    return hasAuthority(ACTION_AUTHORITY[action]) && !roleBlock(action)
      && (action !== "APPROVE" || !record.form?.addressVerified || canApproveLarge);
  };

  // OP-95：两条渠道核对走乙档，审核和登记结论须先查回执。
  const canReplayOriginal = (record: D2PendingCommand) =>
    record.replayRejection !== BANK_REPLAY_STALE
    && (isChannelRecovery(record.kind) || investigationResults[record.commandKey]?.replayAuthorized === true);

  /** 按原操作重试：同命令号、同内容、同理由，不接受新输入（OP-94）。 */
  const retryPending = async (record: D2PendingCommand) => {
    if (record.expiresAt <= Date.now()) { notePending(record, RETRY_EXPIRED); return; }
    if (!canRetry(record)) { notePending(record, RETRY_NO_PERMISSION); return; }
    if (submitting || retryBlockOf(record) || !canReplayOriginal(record)) return;
    if (!pendingKeys.isDurablyStored(record.fingerprint, record.commandKey)) {
      notePending(record, "浏览器里查不到这条记录，本次没有发送。记录继续保留，请到操作记录与审批核对。");
      return;
    }
    setSubmitting(record.fingerprint);
    try {
      if (record.kind === "review" && record.action === "REFUND") {
        const latest = await fetchD2WithdrawalDetail(record.nos[0]).catch(() => null);
        if (!latest) {
          notePending(record, "暂时读不到这笔提现现在的状态，本次没有重试，记录继续保留，请稍后再试。");
          return;
        }
        if (erc20ConfirmationLost(latest)) {
          notePending(record, "这笔 ERC20 提现已丢失链上确认，保持冻结并继续占提现额度，不能退款。原操作记录继续保留，请到操作记录核对。");
          return;
        }
      }
      if (record.expiresAt <= Date.now()) { notePending(record, RETRY_EXPIRED); return; }
      // A lookup authorizes one resend. Another unknown result must be queried again.
      setInvestigationResults((current) => {
        const next = { ...current };
        delete next[record.commandKey];
        return next;
      });
      const [no] = record.nos;
      if (record.kind === "review" && record.action === "RETRY_PAYOUT" && record.retryPayout) {
        await runRetryPayout(no, { ...record.retryPayout, reason: record.reason }, record.fromStatus ?? "", record.operator);
      }
      if (record.kind === "review" && record.action && record.action !== "RETRY_PAYOUT") {
        await runReview(no, record.action, record.reason, record.form, record.fromStatus ?? "", record.operator);
      }
      if (record.kind === "late-conflict" && record.lateReview) {
        await runLateReview(no, { ...record.lateReview, reason: record.reason }, record.operator);
      }
      if (record.kind === "batch" && record.action) await runBatch(record.action as D2BatchAction, record.nos, record.reason, record.form, record.operator, true);
      if (record.kind === "cregis") await runCregisRecovery({ withdrawalNo: no }, record.providerCid ?? "", record.reason, record.operator, record.fromStatus);
      if (record.kind === "bank") await runBankRequery({ withdrawalNo: no }, { version: record.version ?? 0 }, record.reason, record.operator, record.fromStatus);
      if (record.kind === "simulate") await runDevelopmentSimulation(no, record.reason, record.operator);
    } catch (cause) {
      const denied = isPermissionDenied(cause);
      const permissionNote = denied && record.kind === "cregis" ? CREGIS_CHECK_DENIED : undefined;
      if (denied) announcePermissionDenied(permissionNote);
      if (record.kind === "bank" && cause instanceof DRequestError && cause.status === 409 && cause.reasonCode === BANK_REPLAY_STALE) {
        pendingKeys.markReplayRejected(record.fingerprint, record.commandKey, BANK_REPLAY_STALE);
        syncPending();
        toast(record.fromStatus === "REFUNDED" ? displayAdminError(cause) : `${BANK_REPLAY_STALE_NOTE}。`, "warn");
        return;
      }
      // 拼错误时去掉它的句号，用「 · 」接（TX-15）。
      const lookup = isChannelRecovery(record.kind) ? "" : "，再查询一次原操作才能决定是否重试";
      notePending(record, `这次没能确认结果 · ${(permissionNote ?? displayAdminError(cause)).replace(/[。.]$/, "")}。记录继续保留${lookup}。`);
      if ((record.kind === "review" || record.kind === "batch" || record.kind === "late-conflict") && isExplicitRejection(cause)) {
        // 这次拒绝不足以判断原操作。自动查询只核对结果，不授权再重发。
        await checkInvestigation(record, undefined, false).catch(() => undefined);
      }
    } finally {
      setSubmitting("");
    }
  };

  /** 读回这笔单，只给现在的事实。状态变了可能是别人改的，不能当成原命令的回执，待确认和原命令都保留（OP-93、OP-95）。 */
  const verifyPending = async (record: D2PendingCommand, show = false) => {
    const [no] = record.nos;
    // 查询失败和查无都已记在这条记录上，仍可读回当前状态。
    const result = await checkInvestigation(record).catch(() => undefined);
    if (result?.cleared) return;
    if (result?.latest !== undefined) {
      const latest = result.latest;
      const drawerRefresh = detailRef.current?.withdrawalNo === no
        && (latest ? openDetail(latest, true, true) : reopenDetail());
      await Promise.all([refresh(), drawerRefresh]);
      return;
    }
    const latest = await fetchD2WithdrawalDetail(no).catch(() => null);
    if (!latest) { notePending(record, "这笔提现现在的状态暂时读不到。"); return; }
    const from = record.fromStatus ? `，发出时是「${withdrawalLabel({ ...latest, status: record.fromStatus })}」` : "";
    notePending(record, `这笔提现现在是「${withdrawalLabel(latest)}」${from}。${STATE_NOT_RESULT}`);
    // 查询后只刷新列表，不弹抽屉挡住待确认条；抽屉正开着这一笔就原地刷新。「看现在的状态」是要看这笔，照旧打开（DT-11）。
    await Promise.all([show ? openDetail(latest, false, true) : detailRef.current?.withdrawalNo === no ? reopenDetail() : undefined, refresh()]);
  };

  const listBlock = loading ? "正在刷新列表" : !writesEnabled ? "列表读取失败，已暂停操作，请先刷新列表" : undefined;
  const resultsUnavailable = !!listBlock;
  const refreshingSnapshot = loading && snapshot?.query === query && snapshot.advisor === supportAdminId
    && customerParams && snapshot.customer.customer === customerParams.customer && snapshot.customer.userId === customerParams.userId;
  const hideResults = resultsUnavailable && !refreshingSnapshot;
  const coverageBelow = d5 ? d5.coverageRatio < d5.redlinePct : false;
  const approveGateReason = approveGateText(withdrawGate, d5);

  const allowedActions = (row: D2Withdrawal, cregis?: D2CregisPayout | null) =>
    actionCandidates(row, cregis).filter((action) => hasAuthority(ACTION_AUTHORITY[action]));
  const shownCloseActions = (row: D2Withdrawal) => closeCandidates(row).filter(canUseCloseAction);
  const pendingChannelRecovery = (withdrawalNo: string) =>
    pendingCommands.some(record => isChannelRecovery(record.kind) && record.nos.includes(withdrawalNo));
  const channelDetailMissing = detail && (detail.chain === "BANK-VND" ? !bankDetail : isCregisWithdrawal(detail) && !cregisDetail);

  /** 「按原操作重试」现在为什么不能点；页顶那一行、抽屉底部的按钮和锁说明用同一个判断。 */
  const retryBlockOf = (record: D2PendingCommand) => record.replayRejection === BANK_REPLAY_STALE
    ? record.fromStatus === "REFUNDED" ? "原查询不能再重试，请到打款方核对原单" : BANK_REPLAY_STALE_NOTE
    : record.expiresAt <= Date.now() ? RETRY_EXPIRED
    : listBlock ? listBlock : !canRetry(record) ? RETRY_NO_PERMISSION
    : requiresApprovalGate(record.action) ? approveGateReason : undefined;

  /** 抽屉盖住了页顶的待确认条：抽屉里的锁说明按底部给的按钮写下一步，不让人到页面上方（OP-93 第 3 步、DT-11）。和页顶那一行同一个判断。 */
  const drawerLockText = (withdrawalNo: string) => {
    const records = pendingCommands.filter(record => record.nos.includes(withdrawalNo));
    const queryable = records.filter(record => !fundInvestigationAccess(record).unavailableReason);
    if (queryable.length > 0) return queryable.every(record => investigationResults[record.commandKey]) ? "这笔有结果未知的操作，已查过，按查询结果处理" : "这笔有结果未知的操作，先查询原操作";
    // 乙档：底部就有「按原操作重试」，写明是原样重发、不会重复（OP-95）；不能重试时写页顶那一行同样的原因。
    const channel = records.find(record => isChannelRecovery(record.kind));
    if (channel) { const block = retryBlockOf(channel); return block ? `这笔有结果未知的操作，${block}` : "这笔有结果未知的操作，可以按原操作重试，不会重复执行或重新打款"; }
    return "这笔有结果未知的操作，到操作记录与审批核对";
  };

  /** 现在不能做的原因，写给人看（OP-126）。没有权限的动作不走这里，直接隐藏（OP-124）。 */
  function blockedReason(row: D2Withdrawal, action?: D2ReviewAction | "RETRY_PAYOUT", inDrawer = false) {
    if (action === "REFUND" && erc20ConfirmationLost(row)) return "这笔 ERC20 提现已丢失链上确认，保持冻结并继续占提现额度，不能退款；原操作记录继续保留，请核对链上结果";
    if (pendingNos.has(row.withdrawalNo)) return inDrawer ? drawerLockText(row.withdrawalNo) : pendingChannelRecovery(row.withdrawalNo)
      ? "这笔有结果未知的操作，先到页面上方查看待确认操作" : "这笔有结果未知的操作，先到页面上方查询原操作";
    if (listBlock) return listBlock;
    if (action !== "RETRY_PAYOUT" && roleBlock(action)) return roleBlock(action);
    if (action === "APPROVE" && !canReadD5) return "你没有「提现规则」的查看权限，读不到额度和覆盖率，不能放行";
    if (action === "APPROVE" && approveBlock(row)) return approveBlock(row);
    if (requiresApprovalGate(action) && approveGateReason) return approveGateReason;
    if (action === "APPROVE" && bankDetail?.withdrawalNo === row.withdrawalNo && bankDetail.beneficiaryEligibility?.canWithdraw !== true) {
      const reason = bankDetail.beneficiaryEligibility?.reasonCode;
      return reason === "BANK_CODE_MISSING" ? displayAdminError(new Error(reason)) : BANK_BLOCK;
    }
    return undefined;
  }

  function detailBlockedReason(row: D2Withdrawal, action?: D2ReviewAction | "RETRY_PAYOUT") {
    if (detailLoading) return "正在加载详情";
    if (detailError || channelDetailMissing || row.status === "REFUNDED" && channelError) return "为避免按旧数据操作，已暂停处理";
    const blocked = blockedReason(row, action, true);
    if (blocked) return blocked;
    if (action === "APPROVE" && row.chain === "BANK-VND" && bankDetail?.beneficiaryEligibility?.canWithdraw !== true) return BANK_BLOCK;
    return undefined;
  }

  function simulationBlockedReason(row: D2Withdrawal) {
    const blocked = detailBlockedReason(row);
    if (blocked) return blocked;
    if (!developmentCapabilities?.simulateCooldownExpiry || !hasAuthority("finance_d2_withdrawal_approve")) return "当前账号或环境不能模拟冷却到期";
    if (!developmentSimulationEligible(row)) return "只有系统冷却中的已放行提现可以模拟到期";
    if (parseBusinessTime(row.holdUntil) <= Date.now()) return "这笔已到复查时间，无需模拟；请刷新查看系统复查结果";
    return undefined;
  }

  const groupCount = (group: D2Group) => statusCounts
    ? groupStatuses(group).reduce((sum, status) => sum + (statusCounts[status] ?? 0), group === "todo" ? lateConflictCount : 0)
    : undefined;
  // 已成功读取过的全量数在刷新期间保留；首次加载和列表失败仍按 D2-S01 关闭。
  const showCounts = writesEnabled || (loading && !!readAt && !error);
  const shownGroupCount = (group: D2Group) => showCounts ? groupCount(group) : undefined;
  const scopeCountPrefix = scope === "personal" ? "你名下客户的" : scope === "managed" ? "你负责分组的客户和你名下客户的" : "";
  const groupBandItems: DListBandItem[] = [
    {
      key: "todo",
      label: "要处理",
      dot: "warn",
      tone: "warn",
      value: shownGroupCount("todo")?.toLocaleString("en-US") ?? "—",
      unit: shownGroupCount("todo") === undefined ? undefined : "笔",
      sub: countsFailed ? "数量暂时读不到" : "待审核、冻结和打款出问题的单",
      explain: {
        label: "要处理的说明",
        content: `待审核、冻结、审核拒绝、地址无效、打款失败、打款异常，以及已退款但有冲突要核对的全部笔数；数量算${scopeCountPrefix}全部提现单，不随下方筛选变。${countsReadAt ? `${countsReadAt} 加载（${businessZone().label}）。` : ""}`,
      },
      selected: query.group === "todo",
      onSelect: () => setGroup("todo"),
    },
    {
      key: "system",
      label: "系统处理中",
      dot: "progress",
      tone: "progress",
      value: shownGroupCount("system")?.toLocaleString("en-US") ?? "—",
      unit: shownGroupCount("system") === undefined ? undefined : "笔",
      sub: "刚提交、冷却中和放行后还没到账",
      selected: query.group === "system",
      onSelect: () => setGroup("system"),
    },
    {
      key: "done",
      label: "已结束",
      dot: "done",
      tone: "done",
      value: shownGroupCount("done")?.toLocaleString("en-US") ?? "—",
      unit: shownGroupCount("done") === undefined ? undefined : "笔",
      sub: "已到账或已退款",
      selected: query.group === "done",
      onSelect: () => setGroup("done"),
    },
    {
      key: "all",
      label: "全部",
      dot: "all",
      tone: "neutral",
      value: shownGroupCount("all")?.toLocaleString("en-US") ?? "—",
      unit: shownGroupCount("all") === undefined ? undefined : "笔",
      sub: "所有分组的提现单",
      selected: query.group === "all",
      onSelect: () => setGroup("all"),
    },
  ];
  const highPriorityCount = hideResults ? undefined : visibleRows.filter((row) => ["HIGH", "ESCALATED"].includes(routingPriority(row))).length;
  const pageAmountRaw = hideResults ? undefined : sumDecimalAmounts(visibleRows.map((row) => row.amountDecimal));
  const pageAmountFixed = pageAmountRaw === undefined ? undefined : formatFixedAmount(pageAmountRaw, { decimals: 2, currency: "USDT" });
  const pageAmountText = pageAmountFixed ? pageAmountFixed.display : "—";
  const pageAmountFull = pageAmountFixed?.full;
  const batchSummary = batchAction && submittableRows.length > 0 ? batchAmounts(batchAction, submittableRows,
    !resultsUnavailable && batchApprovalPreviewAvailable(withdrawGate, d5)) : undefined;
  const batchAmountFixed = batchSummary?.amountRaw === undefined ? undefined : formatFixedAmount(batchSummary.amountRaw, { decimals: 2, currency: "USDT" });
  const batchAmountFull = batchAmountFixed?.full;
  const statusOption = (status: string) => ({ value: status, label: `${STATUS_CN[status]}${statusCounts ? ` · ${statusCounts[status] ?? 0}` : ""}` });
  const currentGroup = STATUS_GROUPS.find((group) => group.value === query.group);

  // 条件条写完整日期（TX-26）并标越南时间：「更多筛选」收起时，日界只在这里看得到。
  const createdRange = query.createdFrom && query.createdTo
    ? query.createdFrom === query.createdTo ? ` ${query.createdFrom}` : ` ${query.createdFrom} 至 ${query.createdTo}`
    : query.createdFrom ? ` ${query.createdFrom} 起` : query.createdTo ? ` 截至 ${query.createdTo}` : "";
  const createdChip = createdRange && `提交日期${createdRange}（越南时间）`;
  const conditionChips = [
    { key: "q", label: query.keyword && `提现单 / 用户：${query.keyword}`, patch: { keyword: "" } },
    { key: "created", label: createdChip, patch: { createdFrom: "", createdTo: "" } },
    { key: "min", label: query.minAmount && `金额 ≥ ${query.minAmount}`, patch: { minAmount: "" } },
    { key: "max", label: query.maxAmount && `金额 ≤ ${query.maxAmount}`, patch: { maxAmount: "" } },
    { key: "risk", label: query.minRiskScore && `风险分 ≥ ${query.minRiskScore}`, patch: { minRiskScore: "" } },
    { key: "ip", label: query.ipSegment && `IP 段 ${query.ipSegment}`, patch: { ipSegment: "" } },
    { key: "sort", label: (query.sortBy !== DEFAULT_FILTERS.sortBy || query.sortDirection !== DEFAULT_FILTERS.sortDirection) && "已改排序", patch: { sortBy: DEFAULT_FILTERS.sortBy, sortDirection: DEFAULT_FILTERS.sortDirection } },
  ].filter((chip) => chip.label).map((chip) => ({ key: chip.key, label: chip.label as string, onRemove: () => applyFilters(chip.patch) }));
  // 精确的用户条件写真实用户编号：从地址抽屉带过来的；从网址恢复时用读回的行（这些行都是这个用户的），还没读回只写「用户」。
  const filteredUserNo = query.userId ? (filteredUser?.userId === query.userId ? filteredUser.userNo
    : loading ? undefined : rows.records.find((row) => String(row.userId) === query.userId)?.userNo) : undefined;
  if (query.userId) conditionChips.push({
    key: "userId",
    label: filteredUserNo ? `用户：${filteredUserNo}` : "用户",
    onRemove: () => setQuery((current) => ({ ...current, userId: "", page: 1 })),
  });
  const withAdvisor = [...conditionChips, ...customerFilterChip(customerFilter, () => setPage(1)), ...scopeChips(advisorFilter, "", advisorOptions).map((chip) => ({
    ...chip, onRemove: () => { chip.onRemove(); setPage(1); },
  }))];
  const appliedChips = ruleFilter ? [...withAdvisor, { key: "rule", label: `触发规则：${ruleFilter}（只筛当前页）`, onRemove: () => setRuleFilter("") }] : withAdvisor;
  const moreCount = [query.createdFrom || query.createdTo, query.minAmount, query.maxAmount, query.minRiskScore, query.ipSegment, ruleFilter].filter(Boolean).length
    + (query.sortBy !== DEFAULT_FILTERS.sortBy || query.sortDirection !== DEFAULT_FILTERS.sortDirection ? 1 : 0) + advisorFilter.count + Number(!!customerFilter.value);
  const hasConditions = appliedChips.length > 0 || query.status !== "";
  // 空列表的说法只看真正缩小结果的条件；排序、只筛当前页的触发规则不算（ST-33）。
  const narrowsResults = query.status !== "" || !!customerFilter.value || advisorFilter.narrows || [query.userId, query.keyword, query.createdFrom, query.createdTo, query.minAmount, query.maxAmount, query.minRiskScore, query.ipSegment].some(Boolean);
  const draftChanged = customerFilter.changed || advisorFilter.changed || (Object.keys(DEFAULT_FILTERS) as (keyof D2Filters)[]).some((key) => draft[key] !== query[key]);

  const riskNotice = !riskScoreIsValid(draft.minRiskScore)
    ? `最低风险分须为 0–100 的整数。这次没有查询${error ? "。" : `，列表${query.minRiskScore ? `仍按最低风险分 ${query.minRiskScore}` : "仍是不限风险分的结果"}。`}`
    : riskDropped && `「${riskDropped}」不是 0–100 的整数，没有生效。已改回${draft.minRiskScore ? `最低风险分 ${draft.minRiskScore}` : "不限风险分"}。`;
  const dateProblem = dateError === "incomplete" ? "提交日期没填完整。"
    : isReversedDateRange(draft.createdFrom, draft.createdTo)
      ? "提交日期有误：开始日期不能晚于结束日期。" : ADMIN_ERROR_MESSAGES[DATE_RANGE_INVALID];
  const amountFormatProblem = amountBad.min || amountBad.max ? `${amountBad.min && amountBad.max ? "最低金额和最高金额" : amountBad.min ? "最低金额" : "最高金额"}要填 0 或正数。` : "";
  const rangeProblems = `${amountFormatProblem}${amountRangeInvalid ? "最低金额不能大于最高金额。" : ""}${dateError ? dateProblem : ""}`;
  const filterNotice = rangeProblems ? `${rangeProblems}这次没有查询。` : riskNotice || advisorFilter.urlNotice;
  // 筛「冻结」时的去向说明不是填错，不占筛选条的提示位（ST-19），写在筛选条下面。
  const frozenNote = query.status === "FROZEN" ? "ERC20 丢失链上确认的单也按冻结处理，要在「打款异常，需人工核对」里查看。" : undefined;
  // 列表时间比越南时间快（北京时间快 60 分钟）时，越南时间晚上提交的单在列表里是第二天；慢时，凌晨提交的单是前一天。
  const listShift = businessOffsetMinutes() - 7 * 60;
  const vnClock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  const listDayHint = listShift > 0 ? `列表时间是${businessZone().label}：越南时间 ${vnClock(24 * 60 - listShift)} 起提交的单，列表里显示为第二天。`
    : listShift < 0 ? `列表时间是${businessZone().label}：越南时间 ${vnClock(-listShift)} 前提交的单，列表里显示为前一天。` : "";

  const shown = drawerRow.current;
  const detailIndex = detail ? visibleRows.findIndex((row) => row.withdrawalNo === detail.withdrawalNo) : -1;
  if (detailIndex >= 0) lastDetailIndex.current = detailIndex;
  // 处理完这一条它可能离开当前分组，下一条就是补到这个位置的那条。
  const prevRow = detailIndex >= 0 ? visibleRows[detailIndex - 1] : visibleRows[lastDetailIndex.current - 1];
  const nextRow = detailIndex >= 0 ? visibleRows[detailIndex + 1] : visibleRows[Math.min(lastDetailIndex.current, visibleRows.length - 1)];

  // 抽屉里只有「放行」一个实心；拒绝和手动退款收不回来，是描边红，最终确认框里才是实心红（VS-25）。
  const decisionButton = (row: D2Withdrawal, action: D2ReviewAction) => (
    <Button key={action} variant={action === "REJECT" || action === "REFUND" ? "danger-outline" : action === "DELAY" || action === "FREEZE" ? "ghost" : "primary"}
      disabled={!!submitting} disabledReason={detailBlockedReason(row, action)} onClick={() => void confirmReview(row, action)}>{actionLabel(action)}</Button>
  );

  // 收尾动作收不回来，和拒绝、手动退款一样是描边红，最终确认框里才是实心红（VS-25、DT-20）。
  const closeButton = (row: D2Withdrawal, action: D2CloseAction) => (
    <Button key={action} variant="danger-outline" disabled={!!submitting} disabledReason={detailBlockedReason(row)}
      onClick={() => openActionConfirm(closeRequest(row, action), row.withdrawalNo)}>{CLOSE_LABEL[action]}</Button>
  );

  const detailActions = shown ? allowedActions(shown, cregisDetail) : [];
  // B233 目标契约（待后端）：这些字段缺省时下面全是空的，抽屉和今天一样。
  const b233Actions = shown?.allowedActions !== undefined;
  const detailCloseActions = shown ? shownCloseActions(shown) : [];
  const accountFrozen = shown ? shown.frozenByAccount === true && shown.status.toUpperCase() === "FROZEN" : false;
  const frozenGuide = shown && accountFrozen ? accountFrozenGuide(shown) : undefined;
  const frozenTo = frozenGuide?.to && reach(frozenGuide.to.path, frozenGuide.to.authority) ? frozenGuide.to : undefined;
  const accountFrozenNote = frozenGuide && <>这里不能解冻。{frozenGuide.text}{frozenTo && <> <Link className="rd-link d2-nowrap" href={frozenTo.href} prefetch={false}>{frozenTo.label}</Link></>}</>;
  // 不能结束的原因：ERC20 丢失确认在「说明」里已经写了，不再写一遍（DT-12）。
  const blockCode = shown?.actionBlockedReason ?? undefined;
  const erc20Blocked = shown && blockCode === "ERC20_CONFIRMATION_LOST" && erc20ConfirmationLost(shown);
  const blockText = shown && blockCode && !erc20Blocked ? blockedReasonText(shown, blockCode) : undefined;
  const detailProvider = cregisDetail?.source === "provider";
  const refunded = shown?.status === "REFUNDED";
  const lateBankConflict = refunded ? bankDetail?.latePayoutConflict : null;
  const lateCregisConflict = refunded ? cregisDetail?.lateReceiptConflict : null;
  const lateConflict = Boolean(lateBankConflict || lateCregisConflict);
  const lateArea = shown?.chain === "BANK-VND" ? "银行打款" : "Cregis 打款核对";
  // 重查原单的入口本身在不在（不看权限）：在而自己没权限时才写谁能做。
  const lateRecheckEntry = shown?.chain === "BANK-VND" ? bankDetail?.withdrawalNo === shown.withdrawalNo && bankDetail.canRequery
    : Boolean(shown && cregisDetail && canCheckCregisPayout(shown, cregisDetail));
  const bankRecovery = shown?.chain === "BANK-VND" && bankDetail?.withdrawalNo === shown.withdrawalNo
    && (refunded ? bankDetail.canRequery : bankDetail.state === "MANUAL_REVIEW")
    && hasAuthority("finance_d2_read") && hasAuthority("finance_d2_withdrawal_approve") && hasAuthority("finance_d2_withdrawal_refund");
  const cregisRecovery = shown && cregisDetail && canCheckCregisPayout(shown, cregisDetail)
    && hasAuthority("finance_d2_read") && hasAuthority("finance_d2_withdrawal_approve");
  const lateCheck = shown ? closedChannelChecks[shown.withdrawalNo] : undefined;
  const channelReadFailure = shown && channelError && <BlockState state="error" title="打款信息加载失败" detail={channelError}
    onRetry={() => void (lateCheck?.channel && "error" in lateCheck.channel ? readClosedCheck(lateCheck.receipt, "channel") : reloadChannel(shown))} />;
  const channelReadState = channelReadFailure || (detailError && lateCheck?.channel !== null
    ? <p className="rd-note">详情没读到，打款信息还没读取。</p>
    : <BlockState state="loading" title="正在加载打款信息…" />);
  const pendingLateCheck = lateConflict && shown ? pendingCommands.find(record =>
    record.kind === (shown.chain === "BANK-VND" ? "bank" : "cregis") && record.nos.includes(shown.withdrawalNo)) : undefined;
  const lateCheckNext = pendingLateCheck
    ? canReplayOriginal(pendingLateCheck) && !retryBlockOf(pendingLateCheck) && !submitting
      ? "原查询结果未知：点下方「看现在的状态」或「按原操作重试」。"
      : "原查询结果未知：点下方「看现在的状态」核对。"
    : shown && !submitting && !detailBlockedReason(shown)
      ? bankRecovery ? "点「查询银行打款结果」，不会重新打款。" : cregisRecovery ? "点「核对 Cregis 打款单」，不会重新打款。" : ""
      : "";
  // D2: B235 候选同时要求退款权限、角色和额度读权，业务原因及确认锁保留在决定区。
  const retryRow = shown && canRetryPayout && retryCandidate(shown) ? shown : undefined;
  // 这笔自己不能重打的原因常显在按钮旁（OP-126）：后端的码、门槛读不到（B235 规则 3）、超管遇到大额。加载、读取失败和待确认锁照 detailBlockedReason。
  const retryBlocked = retryRow ? detailBlockedReason(retryRow, "RETRY_PAYOUT") ?? retryBlockFor(retryRow) : undefined;
  // D2: B239 冲突、重查及登记事实取新投影；旧后端沿用渠道证据。
  const conflict = refunded ? shown?.lateConflict ?? undefined : undefined;
  // 迟到的「失败」只标出来、不用处理；已登记结论的不再要核对（D2 说明「待定与已定」第 7 项）。
  const lateSettled = conflict?.kind === "FAILED" || !!conflict?.review && !conflict.needsReview;
  const lateOpen = (lateConflict || !!conflict) && !lateSettled;
  const lateSummary = conflict?.kind === "FAILED" ? "结束后又报打款失败，不用处理" : lateSettled ? "已登记核对结论" : "结束后又收到打款结果，要核对";
  const lateNotice = conflict?.kind === "FAILED" ? <Notice tone="neutral">结束后打款方又报打款失败，和这笔已退款的结果一致，没有动钱，不用处理。</Notice>
    : lateSettled ? undefined
    : <Notice tone="warn">这条结果没有改这笔提现，也没有动钱，不能当成已打款。{conflict?.recheckedAt ? "已重查原单，核对用户有没有重复到账后登记核对结论。" : lateCheckNext}</Notice>;
  // 重查过没有、核对结论，一项一行（VS-109）；迟到的失败不用核对，不写。银行折叠混着越南时间，业务时区逐个标；Cregis 折叠块尾写一次。
  const conflictTime = conflict?.channel === "BANK" ? zonedTimeText : timeText;
  const lateConflictFacts = conflict?.kind === "PAID" && <>
    <Fact k="重查原单">{conflict.recheckedAt ? conflictTime(conflict.recheckedAt) : <span className="rd-weak">无</span>}</Fact>
    <Fact k="核对结论" tone={conflict.review ? undefined : "warn"}>{conflict.review ? LATE_CONCLUSION_LABEL[conflict.review.conclusion] : "还没登记"}</Fact>
    {conflict.review && <>
      <Fact k="核对理由">{conflict.review.reason}</Fact>
      <Fact k="登记人"><AdminIdentityInline identity={conflict.review.operatorIdentity} fallback={conflict.review.operator} /></Fact>
      <Fact k="登记时间">{conflictTime(conflict.review.reviewedAt)}</Fact>
    </>}
  </>;
  // 「登记核对结论」同结束本单的权限；没重查过不可点，原因常显并指到重查原单（B239 规则 4、OP-126）。
  const lateReviewRow = shown && canUseCloseAction("CLOSE") && conflict?.needsReview ? conflict : undefined;
  const lateReviewBlocked = !lateReviewRow || lateReviewRow.recheckedAt ? undefined
    : `先重查原单，才能登记核对结论${bankRecovery || cregisRecovery ? `：点「${shown?.chain === "BANK-VND" ? "查询银行打款结果" : "核对 Cregis 打款单"}」`
      : lateRecheckEntry ? `；重查原单要${shown?.chain === "BANK-VND" ? ACTION_ROLE.REFUND : ACTION_ROLE.APPROVE}` : "；这里现在不能重查原单，联系值班人员核对"}。`;
  // 重查过、还要核对时，下一步是登记结论：它升为主按钮，重查降为次按钮（OP-01、OP-02）。FAILED 和已登记的，重查也降为次按钮。只换主次和位置，出现条件和请求不动。
  const reviewNext = Boolean(lateReviewRow?.recheckedAt);
  const recheckSecondary = Boolean(conflict && (conflict.kind === "FAILED" || conflict.review || reviewNext));
  const recheckButtons = shown && <>
    {bankRecovery && bankDetail && <Button variant={recheckSecondary ? undefined : "primary"} disabled={!!submitting} disabledReason={detailBlockedReason(shown)} onClick={() => confirmBankRequery(shown, bankDetail)}>查询银行打款结果</Button>}
    {cregisRecovery && cregisDetail && <Button variant={recheckSecondary ? undefined : "primary"} disabled={!!submitting} disabledReason={detailBlockedReason(shown)} onClick={() => confirmCregisRecovery(shown, cregisDetail)}>核对 Cregis 打款单</Button>}
  </>;
  const lateReviewButton = shown && lateReviewRow && <Button variant={reviewNext ? "primary" : undefined} disabled={!!submitting} disabledReason={detailBlockedReason(shown) ?? lateReviewBlocked}
    onClick={() => openActionConfirm(lateReviewRequest(shown, lateReviewRow), shown.withdrawalNo)}>登记核对结论</Button>;
  const simulation = shown && developmentCapabilities?.simulateCooldownExpiry
    && hasAuthority("finance_d2_withdrawal_approve") && developmentSimulationEligible(shown);
  const approveBlocked = shown && detailActions.includes("APPROVE") ? detailBlockedReason(shown, "APPROVE") : undefined;
  const gateClosedHere = detailActions.includes("APPROVE") && withdrawGate === "closed";
  const [needRole] = shown ? actionCandidates(shown, cregisDetail) : [];
  const [needClose] = shown ? closeCandidates(shown) : [];
  const roleNote = !shown ? undefined : needRole ? `${actionLabel(needRole)}这笔需要${needRole === "APPROVE" ? approvalRole(shown) : ACTION_ROLE[needRole]}`
    : needClose ? `${needClose === "CLOSE" ? "结束" : "退款并结束"}这笔需要${CLOSE_ROLE[needClose]}` : undefined;
  // 没有按钮时底部写为什么。后端给了 allowedActions（B233）时：候选都因没权限被滤掉就写没有权限；没有候选但有原因码的，原因写在判断要点，这里只指过去；其余照旧。
  const idleNote = !shown || detailActions.length || detailCloseActions.length || bankRecovery || cregisRecovery || retryRow || lateReviewRow ? undefined
    : roleNote ? (b233Actions ? `你没有处理这笔的权限：${roleNote}。` : `${roleNote}，你只能查看。`)
    : b233Actions && blockCode ? "这里现在没有能用的操作，原因见判断要点。"
      : ["TX_ORPHANED", "DEAD"].includes(shown.status.toUpperCase()) ? "这笔打款结果待核对，这里没有可用的操作。到打款方核对，不要重新放行或退款。"
      // 结束后又收到打款结果、自己又不能重查原单时，写谁能查（OP-126），不写「没有人工操作」。
      : lateOpen ? (lateRecheckEntry ? `重查原单要${shown.chain === "BANK-VND" ? ACTION_ROLE.REFUND : ACTION_ROLE.APPROVE}，你只能查看。` : "这里现在不能重查原单，联系值班人员核对。")
      : "这笔现在没有人工操作。";
  // 常显的只有现在能不能做、为什么不能；放行会怎样收进按钮旁的提示图标（DP-06）。
  // 客服视图只读，不提示做不了的事（ST-39）。随账户冻结的单不给解冻，写去哪解除（OP-126、CP-30）。
  const decisionNote = shown && !scoped && (detailBlockedReason(shown) ?? approveBlocked ?? retryBlocked ?? lateReviewBlocked ?? (simulation ? simulationBlockedReason(shown) : undefined)
    ?? (accountFrozenNote ? <>{accountFrozenNote}{idleNote && <span className="d2-note-line">{idleNote}</span>}</> : idleNote));
  const decisionExplain = shown && detailActions.includes("APPROVE") && !approveBlocked
    ? shown.chain === "BANK-VND" ? "点「放行」并确认后立即生效，交给银行打款，打款成功才算完成。" : "点「放行」并确认后立即生效，钱从储备中扣除。"
    // D2: B235：重新打款会怎样收进按钮旁的提示图标，同放行（DP-06）。
    : retryRow && !retryBlocked ? "点「重新打款」并确认后立即生效，按原单从用户余额重扣，交给 Cregis 打款，打款成功才算完成。"
    : undefined;

  const riskTone = shown ? routingPriorityTone(shown) : undefined;
  // 这单为什么在这里、下一步要注意什么。打款结果不明时最要紧的就是不能重新放行，常显（DP-03）。
  const orphaned = shown ? ["TX_ORPHANED", "DEAD"].includes(shown.status.toUpperCase()) && !erc20ConfirmationLost(shown) && shown.chain !== "BANK-VND" : false;
  const lifecycleNote = shown ? lifecycleSummary(shown) : "";
  // 没有特别原因时只有状态名，和抽屉头重复，写全这个状态的下一步。
  const statusExplain = shown ? (accountFrozen ? ACCOUNT_FROZEN_EXPLAIN : statusExplainOf(shown)) : undefined;
  const plainStatus = lifecycleNote === statusExplain?.split("。")[0];
  // 打款失败：主位写这笔为什么失败，下一句写钱的去向。有证据才说已退回（Cregis 确认失败的同一事务里退款，银行看结算凭证），
  // 页面给出「手动退款」的才让人退，其余只指到核对区，不凭状态码下结论（F01、F02）。
  const failed = shown ? ["FAILED", "TX_FAILED"].includes(shown.status.toUpperCase()) : false;
  const b233Fields = shown && [shown.allowedActions, shown.actionBlockedReason, shown.fundsReturned, shown.frozenByAccount,
    shown.frozenSource, shown.depositIncidentKind, shown.payoutAttemptNo, shown.retryPayoutBlockedReason].some(value => value !== undefined);
  // 技术信息关着只写有几项，不露码名（DP-04、TX-16）。
  const techNames = shown ? ([["可做动作", shown.allowedActions], ["不能结束的原因码", shown.actionBlockedReason], ["钱已自动退回", shown.fundsReturned],
    ["随账户冻结", shown.frozenByAccount], ["冻结来源", shown.frozenSource], ["充值异常类型", shown.depositIncidentKind],
    ["打款轮次", shown.payoutAttemptNo], ["重打原因码", shown.retryPayoutBlockedReason]] as [string, unknown][])
    .filter(([, value]) => value !== undefined).map(([name]) => name) : [];
  const techLead = techNames.find(name => name !== "不能结束的原因码") ?? "不能结束的原因";
  const cregisRefundReturned = shown && shown.actionBlockedReason !== "AUTO_REFUND_UNPROVEN"
    && (shown.fundsReturned ?? !b233Fields);
  const cregisFailed = detailProvider && cregisDetail?.withdrawalNo === shown?.withdrawalNo && cregisDetail?.state === "FAILED";
  // 银行单按同一笔的结算凭证说钱的去向，条件和下方「银行打款」的「已退回余额」一样；还在加载或读取失败时按 refundHold 处理（DP-03、DT-10）。
  const bankRefund = shown?.chain === "BANK-VND" && !detailLoading && bankDetail?.withdrawalNo === shown.withdrawalNo
    && bankDetail.settlementEvidence?.status === "refunded" && bankDetail.settlementEvidence.evidenceRef ? bankDetail.settlementEvidence.amountUsdt : null;
  // 退款被加载、读取失败或结果未知的操作挡住时，常显的判断要点不写下一步（页面上方提示和底部原因已经说了，DT-12），
  // 主动打开的状态气泡用同一个判断写这一句（OP-93、OP-152）。顺序同 detailBlockedReason。
  const refundHold = !shown || !failed ? undefined
    : detailLoading ? "正在加载，加载完再看怎么处理。"
    : detailError ? "最新状态没读到，重试成功后再看怎么处理。"
    : channelDetailMissing ? (channelError ? "打款信息没读到，重试成功后再看怎么处理。" : "正在加载，加载完再看怎么处理。")
    : pendingNos.has(shown.withdrawalNo) ? `${drawerLockText(shown.withdrawalNo)}。`
    : loading ? "正在加载，加载完再看怎么处理。"
    : !writesEnabled ? "最新状态没读到，重试成功后再看怎么处理。" : undefined;
  const failedNote = !shown || !failed ? undefined
    // B233：后端说打款方失败后钱已自动退回（fundsReturned），只写这一句，不再写手动退款或去核对（DT-12）。
    : shown.fundsReturned === true ? `打款方失败后已自动退回，钱${shown.nexBurned > 0 ? "和 UVT 抵扣" : ""}已回到用户余额。`
    // B233：有「不能结束」的原因时，钱的去向和去哪核对都写在那一行，这里不再自己推断，免得说两遍或说法相反（DT-12）。
    : blockText ? undefined
    : shown.fundsReturned === undefined && cregisFailed ? `Cregis 已确认失败，钱${shown.nexBurned > 0 ? "和 UVT 抵扣" : ""}已自动退回用户余额，不用手动退款。`
      : shown.fundsReturned === undefined && bankRefund ? `银行确认失败，钱已退回用户余额（${amountText(bankRefund)} USDT），不用手动退款。`
      : refundHold ? undefined
      // 银行失败单读完了却没有同单退款凭证：不让人去看空的凭证栏，交给值班人员核对（TX-12/13、OP-152）。
      : shown.chain === "BANK-VND" ? "没读到这笔的退款凭证，联系值班人员核对钱的去向。"
      // 「手动退款」现在能点才让本人退，只差权限或角色时写清谁来退（OP-124）。
      : actionCandidates(shown, cregisDetail).includes("REFUND")
        ? detailActions.includes("REFUND") && !detailBlockedReason(shown, "REFUND") ? "确认钱没有打出去后手动退款。"
          : "确认钱没有打出去后，由有退款权限的人手动退款。"
        : detailProvider ? "按 Cregis 的打款结果结算，不会重新打款。"
          : isCregisWithdrawal(shown) ? "钱有没有退回，看下方「Cregis 打款核对」。" : undefined;
  const riskRoute = shown ? `风险规则：${routeLabel(shown.k3RiskRoute)}` : "";
  const routeHits = shown ? hitRuleReasonsText(shown, riskRoute) : "无";
  // K3 风控冻结、延迟、转人工的原因就是风险规则，「风险」一行已经写了（DT-12）：冻结的「说明」写这个状态的下一步和复查时间，
  // 待审核和延迟的不写「说明」，也不另写新句子。
  const noteRepeatsRisk = shown && !accountFrozen && statusExplain && ["FROZEN", "EXTENDED_HOLD", "DELAYED", "REVIEW_PENDING", "REVIEWING"].includes(shown.status.toUpperCase())
    ? repeatsRisk(lifecycleNote, [riskRoute, ...riskReasons(shown)]) : false;
  // 已结束的单后来又收到打款结果（B233）：要人工核对，不是打款成功，钱也没动。短句在这里，证据在下方渠道区（DP-03）。
  const stateNote = !shown ? "" : refunded ? (lateOpen ? "结束后打款方又发来打款结果，要核对" : conflict?.kind === "FAILED" ? "结束后打款方又报打款失败，和已退款一致，不用处理" : conflict?.review ? `结束后又收到打款结果，已登记核对结论：${LATE_CONCLUSION_LABEL[conflict.review.conclusion]}` : statusExplainOf(shown)) : failed || erc20Blocked || accountFrozen ? lifecycleNote : detailProvider ? "按 Cregis 的打款结果结算，不会重新打款。" : shown.chain === "BANK-VND" && ["SENT", "TX_ORPHANED"].includes(shown.status.toUpperCase()) ? "已交给银行打款，按查到的打款结果结算；结果不明时不重发、不手动退款。" : orphaned ? "打款结果不明，不要重新放行" : plainStatus || noteRepeatsRisk ? statusExplain : lifecycleNote;
  // 待审核又没有特别原因时那句是套话，不占判断要点。
  const plainPending = shown ? isReviewPending(shown.status) && (plainStatus || noteRepeatsRisk) : false;
  const delayedRepeat = shown ? !!noteRepeatsRisk && ["EXTENDED_HOLD", "DELAYED"].includes(shown.status.toUpperCase()) : false;
  const judgment: JudgmentRow[] = shown ? [
    { label: "金额", icon: Coins, tone: "money", value: fixedD2Span(shown.amountDecimal ?? shown.amount, shown.asset), reason: <>{shown.chain === "BANK-VND" ? "兑换金额" : "到账"} {fixedD2Span(shown.netReceive, shown.asset, false)} · 手续费 {fixedD2Span(shown.actualFee, shown.asset, false)}</> },
    { label: "对象", icon: User, tone: "users", value: `${operatorNicknameText(shown.nickname)} ${shown.userNo}`, state: ["active", "enabled"].includes(shown.userStatus.toLowerCase()) ? undefined : "warn", reason: `账户${userStatusLabel(shown.userStatus)} · 近 24h ${shown.withdrawalCount24h} 笔${scoped ? "" : ` · 每日上限 ${canReadD5 ? `${dailyLimit || "—"} 笔` : "无权限"}`}` },
    { label: "收款", value: (shown.payoutAttemptNo ?? 1) > 1 ? `${payoutChannel(shown)}，第 ${shown.payoutAttemptNo} 次打款` : payoutChannel(shown),
      reasonTone: shown.chain === "BANK-VND" && bankDetail?.withdrawalNo === shown.withdrawalNo && bankDetail.beneficiaryEligibility?.canWithdraw === false ? "warn" : undefined,
      reason: shown.chain === "BANK-VND"
        ? bankDetail?.withdrawalNo === shown.withdrawalNo
          ? bankDetail.accountRouted
            ? (bankDetail.beneficiaryEligibility?.canWithdraw === false ? `暂不能放行 · ${bankDetail.maskedAccount}` : bankDetail.maskedAccount)
            : `${d2BankDisplayName(bankDetail)}${bankDetail.beneficiaryEligibility?.canWithdraw === false ? "，暂不能放行" : ""} · ${bankDetail.maskedAccount}`
          : "账户信息见下方"
        : <span data-mono>{shown.targetAddress}</span> },
    { label: "风险", icon: Shield, tone: "risk", state: riskTone, value: `${routingPriorityLabel(shown)} · ${k4RiskText(shown)}`, reason: [riskRoute, ...(routeHits === "无" ? [] : [routeHits]), ...hitRuleIds(shown)].join(" · ") },
    ...(plainPending || delayedRepeat ? [] : [{ label: "说明", state: (orphaned || accountFrozen || lateOpen) && !blockText ? "warn" as const : undefined, value: stateNote,
      reason: lateConflict || conflict ? `钱已退回用户余额，这条结果没有再动钱 · ${lateOpen ? "核对" : "记录"}见下方「${lateArea}」` : accountFrozen ? `随账户冻结 · ${FROZEN_SOURCE_LABEL[shown.frozenSource ?? ""] ?? "来源没能确认"}` : holdsForReview(shown) ? `复查时间：${timeText(shown.holdUntil)}` : failed ? failedNote : orphaned && !plainStatus ? lifecycleNote : undefined }]),
    // 不能结束的原因常显，不论还有没有别的按钮（OP-149、DP-03）。
    ...(blockText ? [{ label: "不能结束", state: "warn" as const, value: blockText.why, reason: blockText.check }] : []),
    ...(detailActions.includes("APPROVE") ? [{ label: "兑付覆盖率", state: !canReadD5 || !d5 ? "warn" as const : coverageBelow ? "danger" as const : undefined, value: !canReadD5 ? "无权限" : d5 ? `${fmtPct(d5.coverageRatio)}，红线 ${fmtConfigPct(d5.redlinePct)}` : "读取失败" }] : []),
    ...(gateClosedHere ? [{ label: "提现开关", state: "warn" as const, value: "已关停" }] : []),
  ] : [];
  const historyRecords = withdrawalHistoryRecords(shown?.withdrawalHistory, shown?.withdrawalNo);
  const statusEntries = shown ? statusHistoryEntries(shown.statusHistory, shown.chain) : [];
  const auditEntries = auditTrailEntries(shown?.auditTrail);
  // B171 之前的旧记录只有「MM-DD HH:mm」（北京时间），时区写在折叠摘要；新记录是完整时刻，时间线自己标一次业务时区（TX-25、TX-26）。
  const legacyAuditTimes = auditEntries.some(entry => entry.atLabel);
  const riskHitReasons = shown ? listedRiskHits(shown) : [];
  const riskHits = riskHitReasons?.map((reason, index): RecordListEntry => ({ id: `hit-${index}`, value: reason })) ?? [];
  const ruleCount = riskHits.length;
  // 「风险」一行已经写了路由和命中的规则：折叠里没有那一行之外的规则时不自动展开、不标色，有别的才默认展开（PG-53、DT-12）。
  // 风险规则结果是「通过」的单没有要处理的规则：摘要写「通过」，不写「命中」，不用告警色（DT-13）。
  const riskRowTexts = [riskRoute, ...routeHits.split("、")];
  const riskPassed = riskHitReasons === null;
  const riskFoldAlert = !riskPassed && riskHits.some(hit => !riskRowTexts.includes(String(hit.value)));
  const riskFoldSummary = riskPassed ? routeLabel(shown?.k3RiskRoute) : ruleCount ? `${ruleCount} 条命中` : "没有命中";

  // 当前页有一行带专属客服的键就是新后端（B181），整列出现；旧后端整列不出，列选择里也不列（同 C1、D4）。
  // 本人范围的客服，列表里都是自己的客户，不出专属客服列，列选择里也不列（F10）；主管照出。
  const advisorData = scope !== "personal" && rows.records.some((row) => row.supportAdvisorName !== undefined);
  const advisorVisible = advisorData && columns.isVisible("advisor");
  const docSpan = 1 + (columns.isVisible("user") ? 1 : 0) + (advisorVisible ? 1 : 0);
  const moneySpan = (columns.isVisible("amount") ? 1 : 0) + (columns.isVisible("asset") ? 1 : 0) + (columns.isVisible("fee") ? 1 : 0);
  const judgeSpan = 2 + (columns.isVisible("account") ? 1 : 0) + (columns.isVisible("lifecycle") ? 1 : 0);
  const pickerColumns = { ...columns, all: columns.all.filter((column) => column.key !== "advisor" || advisorData) };
  const tableColumnCount = QUEUE_COLUMNS.filter((column) => columns.isVisible(column.key) && (column.key !== "advisor" || advisorData)).length + (showSelection ? 1 : 0);
  const copyNo = (value: string) => {
    void navigator.clipboard?.writeText(value).then(() => toast("已复制提现单号", "success"), () => toast("复制失败，请手动选择单号", "error"));
  };
  const checkPending = (record: D2PendingCommand) => void (record.kind === "batch" ? checkInvestigation(record).catch(() => undefined) : verifyPending(record));
  const pendingRows = pendingCommands.map((record): FundRecoveryRow => {
    const expired = record.expiresAt <= Date.now();
    const unsupported = !!fundInvestigationAccess(record).unavailableReason;
    const outcome = investigationResults[record.commandKey];
    const receipt = outcome && "receipt" in outcome ? outcome.receipt : null;
    const retryBlock = retryBlockOf(record);
    const retryable = !retryBlock && canReplayOriginal(record);
    const channelStatus = isChannelRecovery(record.kind) ? {
      tone: "warn" as const,
      label: expired ? "已过期" : "结果未知",
      line: retryBlock ? `${retryBlock}。` : CHANNEL_RECOVERY_HINT[record.kind],
    } : undefined;
    const check = () => checkPending(record);
    return { key: record.fingerprint, title: record.label, record, outcome, createdAt: record.createdAt, expired, canRetry: retryable,
      status: channelStatus ?? (record.kind !== "batch" && fundCommandResult(receipt) === "SUCCEEDED"
        ? { tone: "warn", label: expired ? "已过期" : "待核对", line: expired ? "已查到原操作成功，已超过 24 小时，请到操作记录与审批核对这笔的最新状态。" : RECEIPT_READBACK_PENDING }
        : !expired && receipt?.originalStatus === "PROCESSING"
          ? { tone: "progress", label: "还在执行", line: "稍后再查，执行完才有结论。" } : undefined),
      actions: <>
        <FundCheckButtons record={record} outcome={outcome} expired={expired} busy={!!submitting} checking={submitting === record.fingerprint}
          onCheck={check} onClose={() => setClosing(record)} />
        {unsupported && record.kind !== "batch" && <Button size="sm" disabled={!!submitting} onClick={() => void verifyPending(record, true)}>看现在的状态</Button>}
        {retryable && <Button size="sm" disabled={!!submitting} disabledReason={retryBlock} onClick={() => void retryPending(record)}>按原操作重试</Button>}
      </>,
      detail: <>{RECOVERY_HINT[record.kind] && (record.kind !== "batch" || retryable) && <p>{RECOVERY_HINT[record.kind]}</p>}
        {pendingNotes[record.commandKey] && <p>{pendingNotes[record.commandKey]}</p>}</>,
      tech: `操作者 ${record.operator} ｜ 理由 ${record.reason}`,
      copy: { unsupported: record.kind === "cregis" ? "Cregis 打款恢复查不了原结果，到 Cregis 核对这笔打款。" : "银行查单查不了原结果，到打款方后台核对这笔打款。" } };
  });
  // 抽屉开着时页顶的待确认条被盖住：同一笔的查询入口放在底部决定区、紧跟锁的说明，按钮和处理函数同页顶那一行；查过的结果也写在这里（F01、OP-93 第 3 步、DT-11）。
  const drawerChecks = shown && !scoped ? pendingCommands.flatMap((record, index) => record.nos.includes(shown.withdrawalNo) ? [{ record, row: pendingRows[index] }] : []) : [];
  // 渠道（Cregis 核对、银行查询）的重试也放在这里，出现条件和处理同页顶那一行（OP-95 乙档）。
  const drawerQuery = drawerChecks.flatMap(({ record, row }) => !fundInvestigationAccess(record).unavailableReason
    ? [<Button key={record.fingerprint} icon={<SearchCheck size={14} aria-hidden />} loading={submitting === record.fingerprint} disabled={!!submitting}
      disabledReason={fundReadBlock(record)} onClick={() => checkPending(record)}>查询原操作</Button>,
      // 明确查无后开放的原样重试也放在这里，条件和处理同页顶那一行（OP-93 第 7 步）。
      ...(row.canRetry ? [<Button key={`${record.fingerprint}:retry`} loading={submitting === record.fingerprint} disabled={!!submitting}
        onClick={() => void retryPending(record)}>按原操作重试</Button>] : [])]
    : record.kind === "batch" ? [] : [<Button key={record.fingerprint} disabled={!!submitting} onClick={() => void verifyPending(record, true)}>看现在的状态</Button>,
      ...(isChannelRecovery(record.kind) && row.canRetry ? [<Button key={`${record.fingerprint}:retry`} loading={submitting === record.fingerprint} disabled={!!submitting}
        onClick={() => void retryPending(record)}>按原操作重试</Button>] : [])]);
  const drawerResult = drawerChecks.flatMap(({ record, row }) => {
    const note = pendingNotes[record.commandKey];
    const unsupported = !!fundInvestigationAccess(record).unavailableReason;
    if (!row.outcome && !note) return [];
    const status = fundRecoveryStatus(row);
    // 甲档在抽屉里按原操作重试没成功时，说明也写在这里，不只记在被盖住的页顶那一行（OP-82）。
    return [<span key={record.fingerprint} className="d2-note-line"><StatusTag tone={status.tone}>{status.label}</StatusTag> {unsupported && note ? note : status.line}</span>,
      ...(!unsupported && note ? [<span key={`${record.fingerprint}:note`} className="d2-note-line">{note}</span>] : [])];
  });
  // 抽屉顶部只写底部锁说明没有的意思：状态变了不算结果；甲档还没查时补一句以查询结果为准。底部已写出现在状态的，顶部不再说（DT-12）。
  // 甲档查询后底部写了现在的状态和「不能当成结果」，顶部同样不再说（DT-12）；重试失败的说明不含这句，顶部照常。
  const drawerStateShown = drawerChecks.some(({ record }) => !!pendingNotes[record.commandKey]
    && (!!fundInvestigationAccess(record).unavailableReason || pendingNotes[record.commandKey].endsWith(STATE_NOT_RESULT)));
  const drawerQueryFirst = drawerChecks.some(({ record }) => !fundInvestigationAccess(record).unavailableReason && !investigationResults[record.commandKey]);
  const drawerTopNote = drawerStateShown ? undefined : `状态变了也不算有了结果${drawerQueryFirst ? "，以查询原操作的结果为准" : ""}。`;
  const auditLink = reach("/platform/audit", "platform_a2_read") && <Link className="rd-link"
    href={d2AuditHref(pendingCommands.length === 1 && pendingCommands[0].kind !== "batch" ? pendingCommands[0].nos[0] : undefined)}>到操作记录与审批核对</Link>;

  const slaText = !canReadD5 ? "无权限" : hideResults || d5?.payoutSlaHours == null ? "—" : `${d5.payoutSlaHours} 小时`;
  const limitText = !canReadD5 ? "无权限（不能放行）" : hideResults || !dailyLimit ? "—" : `${dailyLimit} 次`;
  const rulePillContent = <>到账时限 <b>{slaText}</b><i aria-hidden />每日提现次数上限 <b>{limitText}</b></>;
  const canOpenParams = canReadD5 && reach("/finance/params", "finance_d5_read");

  return <>
    <PageHeader pageId="D2" align="summary" title="提现审核" summary={scope ? "查看客户的提现单和到账进度。" : <AutoGloss>审核用户提现，先看风险和兑付覆盖率。</AutoGloss>}
      guideContent={getCustomerFilterPageGuide("D2", customerFilter.mode === "phone-or-user-code", !!scope)}
      actions={d2.addressUsers && <Button icon={<Search size={14} aria-hidden />} onClick={() => setAddressOpen(true)}>按提现地址查用户</Button>}
      meta={<span className="rd-toolbar">
        {/* 到账时限与每日次数上限是平台参数（额度和时效），合进页头规则胶囊，客服视图不显示（B215）。 */}
        {!scoped && (canOpenParams
          ? <Link className="d2-rule-pill" href="/finance/params" prefetch={false} title="按「提现规则」现在的设置；已提交的提现按提交时的时限。">{rulePillContent}<ChevronRight size={14} aria-hidden /></Link>
          : <span className="d2-rule-pill" title={canReadD5 ? "按「提现规则」现在的设置；已提交的提现按提交时的时限。" : "你没有「提现规则」的查看权限，不能放行。"}>{rulePillContent}</span>)}
        {readAt && <span title="打开、切回和点「刷新」时加载，停在这一页时不自动刷新。">{`${readAt} 加载（${businessZone().label}）`}</span>}
        <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={loading || (!scoped && withdrawGate === null)} onClick={() => void refresh(false)}>刷新</Button>
      </span>}
      readOnly={scope ? scopeReadOnlyText(scope) : canWriteAny ? undefined : `你只能查看；审核需要「${permName("finance_d2_withdrawal_approve")}」等权限`} />

    {/* 提现开关、兑付覆盖率和结果未知的操作都是处理提现用的，客服视图不显示（B215）。 */}
    {!scoped && withdrawGate === "closed" && <Notice tone="warn" title={<>提现已关停<Explain label="关停提现的范围" content="关停后，还没交给打款方的提现暂停打款；已交给打款方的继续跟进到账，不因关停退款。恢复后符合条件的继续打款。" /></>}
      action={reach("/emergency/kill-switch", "emergency_j1_read") ? <Link className="rd-link" href="/emergency/kill-switch">去紧急停用开关 →</Link> : undefined}>
      用户现在不能提交新提现；放行和重新打款会被系统拒绝，单子和钱都不动。拒绝、延迟、冻结、解冻和退款照常可用。
    </Notice>}
    {!scoped && withdrawGate === "unknown" && <Notice tone="warn" action={<Button size="sm" onClick={() => void loadGate()}>重试</Button>}>提现开关状态暂时读不到，放行和重新打款已暂停。拒绝、延迟、冻结、解冻和退款照常可用。</Notice>}
    {coverageBelow && d5 && hasAuthority(ACTION_AUTHORITY.APPROVE) && <Notice tone="danger" title="兑付覆盖率低于红线，放行和重新打款已暂停"
      action={reach("/finance/pool", "finance_d3_read") ? <Link className="rd-link" href="/finance/pool">去资金储备与应付款 →</Link> : undefined}>
      现在 {fmtPct(d5.coverageRatio)}，红线 {fmtConfigPct(d5.redlinePct)}。补足储备后再处理。拒绝、延迟、冻结、解冻和退款照常可用。
    </Notice>}
    {!scoped && <FundRecoveryPanel rows={pendingRows} link={auditLink} settled={settled} onDismissSettled={key => setSettled(current => current.filter(item => item.key !== key))}
      about={pendingCommands.some(record => isChannelRecovery(record.kind)) ? {
        label: "结果未知怎么处理",
        content: "审核操作先查询原操作。Cregis 核对和银行查询可按原操作重试，用原操作编号重发，已完成的不会再执行。有结果前，相关提现暂停操作。",
        list: "结果未知的操作",
      } : undefined}
      settledAction={item => item.batch && item.status !== "CONFIRMED_SUCCEEDED" && settledBatches[item.key]
        ? <button type="button" className="rd-link" onClick={() => setBatchResult({ action: settledBatches[item.key], result: item.batch! })}>查看逐笔结果</button> : null} />}
    {/* 抽屉开着的那一笔，结果写在抽屉顶部，页顶不再写一遍（DT-12）。 */}
    {!scoped && Object.values(closedChannelChecks).filter(check => check.receipt.withdrawalNo !== detail?.withdrawalNo).map(check => {
      const { receipt, withdrawal, channel } = check;
      return <Fragment key={receipt.withdrawalNo}>
        <SettledLine label={`${closedCheckLabel(receipt)} · ${receipt.withdrawalNo}`} text={closedCheckResult(check)}
          onDismiss={() => setClosedChannelChecks(current => {
            const next = { ...current };
            delete next[receipt.withdrawalNo];
            return next;
          })} />
        {withdrawal && "error" in withdrawal && <BlockState state="error" title={`提现详情加载失败 · ${receipt.withdrawalNo}`}
          detail={withdrawal.error} onRetry={() => void readClosedCheck(receipt, "withdrawal")} />}
        {channel && "error" in channel && <BlockState state="error" title={`打款信息加载失败 · ${receipt.withdrawalNo}`}
          detail={channel.error} onRetry={() => void readClosedCheck(receipt, "channel")} />}
      </Fragment>;
    })}

    <DListBand label="提现汇总" ariaLabel="提现状态分组" mode="tabs" items={groupBandItems} />

    <Panel flush title={currentGroup ? `${currentGroup.label}的提现` : "全部提现"}
      sub={canWriteAny && (query.group === "todo" || query.group === "all") ? "可单笔或批量处理" : undefined}
      actions={<>
        {!scoped && <div className="d2-pagestat">
          <span className="d2-pagestat-hi"><Flag size={12} aria-hidden />本页高优先队列 <b>{highPriorityCount ?? "—"}</b>{highPriorityCount !== undefined ? " 笔" : ""}</span>
          <span className="d2-pagestat-sep" aria-hidden />
          <span title={pageAmountFull} aria-label={pageAmountFull ? `本页金额 ${pageAmountFull}` : undefined}>本页金额 <b>{pageAmountText}</b>{pageAmountRaw !== undefined ? " USDT" : ""}</span>
          <Explain label="本页统计的说明" content="只算当前页显示的提现单，不是全部；页里有已退款的单也算在内。高优先队列是风险列为「高优先」或「加强审核」的笔数，按风险分自动分配，和金额大小无关。" side="bottom" align="end" />
        </div>}
        {showSelection && <Select aria-label="批量操作" value={batchAction} onChange={(value) => setBatchAction(value as D2BatchAction | "")} placeholder="选择批量操作"
          options={[{ value: "", label: "选择批量操作" }, ...BATCH_ACTIONS.filter((action) => hasAuthority(ACTION_AUTHORITY[action])).map((action) => ({ value: action, label: roleBlock(action) ? `${actionLabel(action)}（需${ACTION_ROLE[action]}）` : action === "APPROVE" && !canReadD5 ? `${actionLabel(action)}（无额度权限）` : actionLabel(action), disabled: !availableBatchActions.includes(action) }))]} />}
        <ColumnPicker columns={pickerColumns} />
      </>}>
      <div className="d-panel-filter">
        <FilterBar
          scope={<FilterField>
            {currentGroup
              ? <Select aria-label="状态" value={query.status} onChange={setStatus} options={[{ value: "", label: currentGroup.allLabel }, ...currentGroup.statuses.map(statusOption)]} />
              : <Select aria-label="状态" value={query.status} onChange={setStatus} options={[{ value: "", label: "全部状态" }]} groups={STATUS_GROUPS.map((group) => ({ label: group.label, options: group.statuses.map(statusOption) }))} />}
          </FilterField>}
          onSubmit={submitQuery}
          querying={loading}
          onClear={clearAllFilters}
          canClear={hasConditions || query.group !== defaultGroup}
          moreCount={moreCount}
          onClearMore={resetAdvancedFilters}
          more={<>
            <CustomerFilterField inMore list="D2_WITHDRAWALS" reveal={customerFilter.lostOnEntry} invalid={customerFilter.refused} value={customerFilter.draft} onChange={customerFilter.setDraft} />
            <FilterField wide label={<span>提交日期（越南时间，含起止当天）<Explain label="提交日期的说明"
              content={`按越南时间（UTC+7）算日期。只填开始日期，查这天起的单；只填结束日期，查到这天为止。${listDayHint}`} /></span>}>
              <span key={dateInputRevision} className="rd-filter-range">
                <Input aria-label="提交日期起" aria-invalid={!!dateError || undefined} type="date" value={draft.createdFrom} onInvalid={handleInvalidDate}
                  onChange={(event) => { setDraft({ ...draft, createdFrom: event.target.value }); setDateError(null); }} />
                <span aria-hidden>–</span>
                <Input aria-label="提交日期止" aria-invalid={!!dateError || undefined} type="date" value={draft.createdTo} onInvalid={handleInvalidDate}
                  onChange={(event) => { setDraft({ ...draft, createdTo: event.target.value }); setDateError(null); }} />
              </span>
            </FilterField>
            {advisors.showAdvisor && <ScopeAdvisorField filter={advisorFilter} options={advisorOptions} onRetry={retryAdvisorOptions} />}
            <FilterField label="金额（USDT）">
              <span className="rd-filter-range">
                <Input aria-label="最低金额（USDT）" aria-invalid={amountRangeInvalid || amountBad.min || undefined} type="number" min="0" step="any" placeholder="下限" value={draft.minAmount} onInvalid={handleInvalidAmount("min")} onChange={(event) => { setDraft({ ...draft, minAmount: event.target.value }); setAmountRangeInvalid(false); setAmountBad((current) => ({ ...current, min: false })); }} />
                <span aria-hidden>–</span>
                <Input aria-label="最高金额（USDT）" aria-invalid={amountRangeInvalid || amountBad.max || undefined} type="number" min="0" step="any" placeholder="上限" value={draft.maxAmount} onInvalid={handleInvalidAmount("max")} onChange={(event) => { setDraft({ ...draft, maxAmount: event.target.value }); setAmountRangeInvalid(false); setAmountBad((current) => ({ ...current, max: false })); }} />
              </span>
            </FilterField>
            <FilterField label="最低风险分"><Input inputMode="numeric" placeholder="0–100" aria-invalid={!riskScoreIsValid(draft.minRiskScore)} value={draft.minRiskScore} onChange={(event) => { setDraft({ ...draft, minRiskScore: event.target.value }); setRiskDropped(""); }} /></FilterField>
            <FilterField label="触发规则（只筛选当前页）"><Input value={ruleFilter} onChange={(event) => setRuleFilter(event.target.value)} /></FilterField>
            <FilterField label="IP 段"><Input placeholder="例如 192.168.1" value={draft.ipSegment} onChange={(event) => setDraft({ ...draft, ipSegment: event.target.value })} /></FilterField>
            <FilterField label="排序依据"><Select aria-label="排序依据" value={draft.sortBy} onChange={(sortBy) => setDraft({ ...draft, sortBy })} options={[{ value: "createdAt", label: "提交时间" }, { value: "amount", label: "金额" }, { value: "riskScore", label: "风险分" }, { value: "status", label: "状态" }]} /></FilterField>
            <FilterField label="排序方向"><Select aria-label="排序方向" value={draft.sortDirection} onChange={(sortDirection) => setDraft({ ...draft, sortDirection })} options={[{ value: "desc", label: "降序" }, { value: "asc", label: "升序" }]} /></FilterField>
          </>}
          applied={appliedChips}
          result={draftChanged ? "条件未应用" : hasConditions && !hideResults ? `当前筛选 ${rows.total} 笔` : undefined}
          notice={withCustomerNotice(filterNotice, customerFilter.refused ? customerFilter.notice : keywordLost ? CUSTOMER_FILTER_NOT_RETAINED : customerFilter.notice)}
        >
          <FilterField grow><Input aria-label="提现单 / 用户" placeholder="提现单号、用户编码或昵称" value={draft.keyword} onChange={(event) => setDraft({ ...draft, keyword: event.target.value })} /></FilterField>
        </FilterBar>
        {frozenNote && <p className="d2-filter-note">{frozenNote}</p>}
      </div>
      {showSelection && (batchAction || selected.size > 0) && (
        <BatchBar summary={`已勾选 ${selectedRows.length} 笔${batchAction ? ` · 可执行 ${batchSummary ? batchSummary.executableCount ?? "—" : 0} 笔` : ""}`} hint={!batchAction ? "先选操作，再勾选提现单" : "不符合这个操作的提现单不会被提交"}>
          {batchAction && batchSummary && <span className="d2-batch-sum" title={batchAmountFull} aria-label={batchAmountFull ? `${actionLabel(batchAction)}合计 ${batchAmountFull}${batchSummary.manualText ? ` · ${batchSummary.manualText}` : ""}` : undefined}>
            {actionLabel(batchAction)}合计 <b>{batchAmountFixed ? batchAmountFixed.display : "—"}</b>{batchAmountFixed ? " USDT" : ""}
            {batchSummary.manualText ? ` · ${batchSummary.manualText}` : ""}
          </span>}
          {selectedRows.length > 0 && <Button variant="ghost" size="sm" disabled={!!submitting} onClick={() => setSelected(new Set())}>取消勾选</Button>}
          <Button variant="primary" disabled={!batchAction || submittableRows.length === 0 || !!submitting} disabledReason={listBlock ?? (batchAction === "APPROVE" ? approveGateReason : undefined)} onClick={confirmBatch}>批量执行</Button>
        </BatchBar>
      )}
      <Table label="提现单列表" className="d-num-gap" aria-busy={loading}>
        {/* 列宽写在列上，筛空时表头不按表头文字重新分宽（DT-16）；状态列吃掉剩下的宽度。 */}
        <colgroup>
          {showSelection && <col className="d2-col-select" />}
          <col className="d2-col-no" />
          {columns.isVisible("user") && <col className="d2-col-user" />}
          {advisorVisible && <col className="d2-col-advisor" />}
          {columns.isVisible("amount") && <col className="d2-col-amount" />}
          {columns.isVisible("asset") && <col className="d2-col-asset" />}
          {columns.isVisible("fee") && <col className="d2-col-fee" />}
          <col className="d2-col-risk" />
          <col />
          {columns.isVisible("account") && <col className="d2-col-account" />}
          {columns.isVisible("lifecycle") && <col className="d2-col-lifecycle" />}
          <col className="d2-col-action" />
        </colgroup>
        <thead>
          <tr>
            {showSelection && <th data-sticky="start" className="d2-sel-sticky" aria-hidden />}
            <th data-sticky="start" className={showSelection ? "d2-no-sticky d2-grp-head" : "d2-grp-head"} data-grp-split={docSpan > 1 ? "" : undefined}>单据与用户</th>
            {docSpan > 1 && <th colSpan={docSpan - 1} className="d2-grp-cont" aria-hidden />}
            {moneySpan > 0 && <th colSpan={moneySpan}>金额与渠道</th>}
            <th colSpan={judgeSpan} className="d-judge">审核判断</th>
            <th data-sticky="end" aria-hidden />
          </tr>
          <tr>
            {showSelection && <Th control sticky="start" className="d2-sel-sticky"><Checkbox aria-label="全选本页可批量处理的提现单" disabled={selectableVisibleRows.length === 0} checked={allVisibleSelected} indeterminate={!allVisibleSelected && selectedRows.length > 0} onChange={(event) => toggleVisibleSelection(event.target.checked)} /></Th>}
            <Th sticky="start" className={showSelection ? "d2-no-sticky" : undefined}>提现单 · 时间（{businessZone().label}）</Th>
            {columns.isVisible("user") && <Th>用户</Th>}
            {advisorVisible && <Th><span title="现在负责这位用户的专属客服，名字后面是客服账号；没有写「无」。">专属客服</span></Th>}
            {columns.isVisible("amount") && <Th align="right">金额（USDT）</Th>}
            {columns.isVisible("asset") && <Th>资产 / 链</Th>}
            {columns.isVisible("fee") && <Th align="right">手续费</Th>}
            <Th className="d-judge">风险</Th>
            <Th className="d-judge">状态</Th>
            {columns.isVisible("account") && <Th className="d-judge">账户状态</Th>}
            {columns.isVisible("lifecycle") && <Th className="d-judge">生命周期 / 异常</Th>}
            <Th sticky="end" align="right">操作</Th>
          </tr>
        </thead>
        <tbody>
          {loading && hideResults ? <TableLoading columns={tableColumnCount} rows={Math.min(query.pageSize, 10)} />
            : error ? <TableMessage columns={tableColumnCount} role="alert" title="提现列表加载失败">已暂停操作。{error} <Button size="sm" onClick={retryList}>重试</Button></TableMessage>
              : hideResults ? <TableMessage columns={tableColumnCount} role="alert">提现数据暂不可用。 <Button size="sm" onClick={retryList}>重试</Button></TableMessage>
                : visibleRows.length === 0 ? <TableMessage columns={tableColumnCount} role="status">
                  {rows.records.length > 0 ? <>当前页没有匹配，其他页可能有。 <Button size="sm" onClick={() => setRuleFilter("")}>清除触发规则</Button></>
                    : narrowsResults ? <>没有符合条件的提现单。 <Button size="sm" onClick={clearAllFilters}>清除筛选</Button></>
                      : query.group === "todo" ? <>现在没有要处理的提现。用户提交后，要人工审核的会出现在这里。 <Button size="sm" onClick={() => setGroup("all")}>看全部提现</Button></>
                        : query.group === "all" ? "暂无提现记录。用户提交提现后会出现在这里。"
                          : query.group === "system" ? "暂无系统处理中的提现。刚提交、冷却中和放行后还没到账的单会出现在这里。" : `暂无已结束的提现。状态是「${STATUS_CN.CONFIRMED}」或「${STATUS_CN.REFUNDED}」的单会出现在这里。`}
                </TableMessage>
                  : visibleRows.map((row) => {
                    const selectedNow = selected.has(row.withdrawalNo);
                    const pendingRow = pendingNos.has(row.withdrawalNo);
                    const anyBatchAction = !pendingRow && batchSelectable(row, "", availableBatchActions, approveBlock);
                    const selectable = !pendingRow && batchSelectable(row, batchAction, availableBatchActions, approveBlock);
                    const selectionHint = pendingRow
                      ? "这笔有结果未知的操作，不能批量处理"
                      : !anyBatchAction
                        ? noBatchHint(row)
                        : batchAction === "APPROVE" && approveBlock(row)
                          ? approveBlock(row) as string
                          : batchAction && !selectable
                          ? `「${actionLabel(batchAction)}」不适用于这个状态`
                          : "选择这笔提现";
                    const selectionNote = pendingRow || selectable || !anyBatchAction ? "" : "当前动作不适用 · ";
                    const [mainAction, ...moreActions] = allowedActions(row);
                    const tone = routingPriorityTone(row);
                    // 列名已是「风险」：第一行只写档，第二行只写「3 分」（TX-40）；分流结论和命中规则在单笔详情里看。
                    const riskLabel = routingPriorityLabel(row);
                    // 冻结、延迟的原因（含风险规则）写在状态列第二行，风险列不再写，这里不用再省（DT-12）。
                    const lifecycle = lifecycleSummary(row);
                    const lifecycleSub = lifecycle;
                    // D2: B239：已退款又收到「已打款」、要核对的单，在状态旁标出，任何分组都显示；迟到的失败不标（needsReview 恒为 false）。
                    const conflictMark = row.lateConflict?.needsReview === true;
                    const amountFixed = formatFixedAmount(row.amountDecimal ?? row.amount, { decimals: 2, currency: row.asset });
                    const netFixed = formatFixedAmount(row.netReceive, { decimals: 2, currency: row.asset });
                    const feeFixed = formatFixedAmount(row.actualFee, { decimals: 2, currency: row.asset });
                    const isLargeAmount = row.addressVerificationRequired === true;
                    const largeTagTitle = row.strongReviewThresholdUsdt != null
                      ? `达到提现强审门槛 ${amountText(row.strongReviewThresholdUsdt)} USDT`
                      : "达到提现强审门槛";
                    const reviewBlock = mainAction === "APPROVE" ? approveBlock(row) : undefined;
                    const reviewSub = reviewBlock ?? (row.addressVerificationRequired === true && lifecycle === FAILURE_REASON_LABELS.A3_STRONG_REVIEW_THRESHOLD ? lifecycle : undefined);
                    return <Tr key={row.withdrawalNo} selected={row.withdrawalNo === detail?.withdrawalNo} onOpen={() => { if (!submitting) void openDetail(row); }}>
                      {showSelection && <Td sticky="start" className="d2-sel-sticky"><Checkbox aria-label={`${selectionHint}：${row.withdrawalNo}`} title={`${selectionNote}${selectionHint}`} disabled={!selectable && !selectedNow} checked={selectedNow} onChange={(event) => setSelected((current) => { const next = new Set(current); event.target.checked ? next.add(row.withdrawalNo) : next.delete(row.withdrawalNo); return next; })} /></Td>}
                      <Td sticky="start" className={showSelection ? "d2-no-sticky" : undefined}><Cell mono full main={<button type="button" className="rd-cell-link" title={row.withdrawalNo} aria-label={`打开提现单 ${row.withdrawalNo} 的详情`} onClick={() => { if (!submitting) void openDetail(row); }}>{shortNo(row.withdrawalNo)}</button>} sub={<ListTime value={row.createdAt} />} /></Td>
                      {columns.isVisible("user") && <Td><CustomerCell row={row} href={canReadUserDetail ? `/users/search/${encodeURIComponent(row.userNo)}` : undefined} /></Td>}
                      {advisorVisible && <Td className="d2-advisor-cell">{row.supportAdvisorName || row.supportAdvisorAccount
                        ? <AdminIdentityCell identity={row.supportAdvisorIdentity} fallback={<AdvisorCell name={row.supportAdvisorName ?? ""} account={row.supportAdvisorAccount} />} />
                        : <Cell main={<AdvisorNone />} />}</Td>}
                      {columns.isVisible("amount") && <Td align="right"><Cell num main={
                        <span className="d2-amt-row">
                          {isLargeAmount && <span className="d2-big-tag" title={largeTagTitle}>大额</span>}
                          <span className={amountFixed.isZero ? "d2-amt rd-cat-flow rd-cat-zero" : "d2-amt rd-cat-flow"} title={amountFixed.full} aria-label={amountFixed.full}>{amountFixed.display}</span>
                        </span>
                      } sub={<>{row.chain === "BANK-VND" ? "兑换" : "到账"} <span className={netFixed.isZero ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"} title={netFixed.full} aria-label={netFixed.full}>{netFixed.display}</span></>} /></Td>}
                      {columns.isVisible("asset") && <Td><Cell main={<span className="d2-chain" title={`${row.asset} / ${row.chain}`} aria-label={`资产与渠道：${row.asset} / ${row.chain}`}><i className="d2-chain-dot" data-vnd={row.chain === "BANK-VND" ? "" : undefined} aria-hidden />{row.chain === "BANK-VND" ? "越南银行卡" : chainText(row)}</span>} sub={<span title={row.targetAddress}>{row.chain === "BANK-VND" ? "账户信息见详情" : shortAddress(row.targetAddress)}</span>} /></Td>}
                      {columns.isVisible("fee") && <Td align="right"><Cell num main={<span className={feeFixed.isZero ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"} title={feeFixed.full} aria-label={feeFixed.full}>{feeFixed.display}</span>} sub={<button type="button" className="rd-link" onClick={() => void openDetail(row)}>详情中查看完整费用</button>} /></Td>}
                      <Td className="d-judge"><Cell title={`低风险 ≤ ${row.k4BandLowMax ?? "—"}，高风险 ≥ ${row.k4BandHighMin ?? "—"}，加强审核 ≥ ${row.k4AutoEscalateScore ?? "—"}`} main={tone ? <StatusTag filled tone={tone} icon={tone === "danger" ? ShieldAlert : Flag}>{riskLabel}</StatusTag> : riskLabel} sub={k4RiskText(row)} /></Td>
                      <Td className="d2-status-cell d-judge"><Cell main={<><StatusTag filled tone={statusTone(row.status)} icon={STATUS_ICON[row.status.toUpperCase()]}>{withdrawalLabel(row)}</StatusTag>{conflictMark && <> <StatusTag filled tone="warn" icon={AlertTriangle}>有冲突要核对</StatusTag></>}</>} sub={pendingRow ? "有操作结果未知" : conflictMark ? (row.lateConflict?.recheckedAt ? "已重查原单，待登记结论" : "待重查原单") : isReviewPending(row.status) ? reviewSub : lifecycleSub} title={reviewBlock || lifecycle} /></Td>
                      {columns.isVisible("account") && <Td className="d-judge"><Cell main={userStatusTag(row.userStatus)} sub={`近 24h ${row.withdrawalCount24h} 笔`} /></Td>}
                      {columns.isVisible("lifecycle") && <Td className="d-judge"><Cell main={lifecycleSummary(row)} sub={holdsForReview(row) ? <>复查时间：<ListTime value={row.holdUntil} /></> : undefined} title={lifecycleSummary(row)} /></Td>}
                      <Td sticky="end" align="right"><span className="rd-row-actions">
                        {mainAction
                          ? <Button size="sm" disabled={!!submitting} disabledReason={blockedReason(row, mainAction)} onClick={() => void confirmReview(row, mainAction)}>{actionLabel(mainAction)}</Button>
                          : <Button size="sm" variant="ghost" onClick={() => void openDetail(row)}>单笔详情</Button>}
                        {moreActions.length > 0 && <MoreMenu disabled={!!submitting} items={moreActions.map((action) => ({ key: action, label: actionLabel(action), danger: action === "REJECT", disabledReason: blockedReason(row, action), onSelect: () => void confirmReview(row, action) }))} />}
                      </span></Td>
                    </Tr>;
                  })}
        </tbody>
      </Table>
      {/* 服务端分页总数：rows.total 由服务端分页返回，上一页、下一页在 Pager 里。 */}
      {!error && rows.total > 0 && <Pager label="提现单" sizeLabel="提现队列" total={rows.total} page={query.page} pageSize={query.pageSize} sizes={PAGE_SIZES} loading={loading} onPage={setPage} onPageSize={setPageSize} />}
    </Panel>

    {!scoped && <D2StatusFlow />}

    <D2AddressUsers open={d2.addressUsers && addressOpen} onClose={() => setAddressOpen(false)} scope={scope} canReadUserDetail={canReadUserDetail}
      onFilterUser={(user) => { setAddressOpen(false); setFilteredUser(user); resetFilters("all", user.userId); }} />

    <Drawer open={Boolean(detail)} onClose={closeDetail} title="单笔详情" icon={Wallet} tone="role-other" busy={!!submitting}
      sub={shown && <>{shown.withdrawalNo} <IconButton aria-label="复制提现单号" data-size="sm" onClick={() => copyNo(shown.withdrawalNo)}><Copy size={13} aria-hidden /></IconButton><StatusTag tone={statusTone(shown.status)} icon={STATUS_ICON[shown.status.toUpperCase()]} explain={accountFrozen ? ACCOUNT_FROZEN_EXPLAIN : isIndefinitelyFrozen(shown) ? INDEFINITE_FREEZE_BRIEF.impact : failedNote ? `打款失败。${failedNote}` : refundHold ? `打款失败。${refundHold}` : statusExplainOf(shown)}>{detailProvider && !refunded && !erc20Blocked && !accountFrozen ? cregisStatusLabel(cregisDetail?.state ?? shown.status) : withdrawalLabel(shown)}</StatusTag></>}
      nav={{ hasPrev: Boolean(prevRow), hasNext: Boolean(nextRow), onPrev: () => { if (prevRow) void openDetail(prevRow); }, onNext: () => { if (nextRow) void openDetail(nextRow); } }}
      footer={shown && !scoped && <Decision note={drawerResult.length > 0 ? <>{decisionNote}{drawerResult}</> : decisionNote} explain={decisionExplain}
        danger={detailActions.includes("REJECT") ? decisionButton(shown, "REJECT") : detailActions.includes("REFUND") ? decisionButton(shown, "REFUND")
          : detailCloseActions.length > 0 ? <>{detailCloseActions.map((action) => closeButton(shown, action))}</> : undefined}
        others={<>{drawerQuery}{(["DELAY", "FREEZE"] as const).filter((action) => detailActions.includes(action)).map((action) => decisionButton(shown, action))}
          {recheckSecondary && recheckButtons}
          {!reviewNext && lateReviewButton}</>}
        primary={<>
          {!recheckSecondary && recheckButtons}
          {reviewNext && lateReviewButton}
          {simulation && <Button variant="primary" disabled={!!submitting} disabledReason={simulationBlockedReason(shown)} onClick={() => confirmDevelopmentSimulation(shown)}>模拟冷却到期</Button>}
          {(["UNFREEZE", "APPROVE"] as const).filter((action) => detailActions.includes(action)).map((action) => decisionButton(shown, action))}
          {retryRow && <Button variant="primary" disabled={!!submitting} disabledReason={retryBlocked}
            onClick={() => void confirmRetryPayout(retryRow)}>重新打款</Button>}
        </>} />}>
      {shown && <>
        {!scoped && pendingNos.has(shown.withdrawalNo) && drawerTopNote && <Notice tone="warn">{drawerTopNote}</Notice>}
        {!scoped && lateCheck && <SettledLine label={closedCheckLabel(lateCheck.receipt)} text={closedCheckResult(lateCheck, lateCheck.withdrawal && "status" in lateCheck.withdrawal ? conflict?.recheckedAt : null)} />}
        {detailError && <Notice tone="danger" title="详情读取失败" action={<Button size="sm"
          onClick={() => void (lateCheck?.withdrawal && "error" in lateCheck.withdrawal ? readClosedCheck(lateCheck.receipt, "withdrawal") : openDetail(shown))}>重试</Button>}>{detailError}</Notice>}
        <JudgmentPoints title={`判断要点 · 时间均为${businessZone().label}`} loading={detailLoading && (!detailKept || !!channelDetailMissing)} rows={judgment} />
        <Fold inset title="风险规则" summary={riskFoldSummary} alert={riskFoldAlert} icon={Shield} tone="risk">
          <div className="rd-stack">
            {riskHits.length > 0 && !riskPassed && <RecordList label="触发的风险规则" records={riskHits} />}
            <Facts>{riskBreakdownFacts(shown.riskScoreBreakdown)}</Facts>
            <RawRecord label="查看风险原始记录" content={<div className="rd-stack"><p>{shown.riskReason || "—"}</p><p>{shown.riskScoreBreakdown || "—"}</p><p>{shown.hitRules || "—"}</p></div>} />
          </div>
        </Fold>
        {isCregisWithdrawal(shown) && <Fold inset title="Cregis 打款核对" icon={Link2} alert={!!channelError || !detailLoading && !detailError && (!cregisDetail || cregisDetail.canRecover || (!!lateCregisConflict || conflict?.channel === "CREGIS") && lateOpen)} alertTone={cregisDetail?.canRecover ? "danger" : "warn"}
          summary={lateCregisConflict || conflict?.channel === "CREGIS" ? lateSummary : cregisDetail ? (detailProvider ? cregisStatusLabel(cregisDetail.state) : "未经 Cregis 打款") : detailError ? "还没读取" : detailLoading ? "正在加载…" : "暂时无法获取"}>
          {cregisDetail ? <>
            {/* 结束后又收到打款结果（B233）：先一句是什么、下一步，证据在下面（DP-03、OP-126）。不算打款成功，没有动钱。 */}
            {(lateCregisConflict || conflict?.channel === "CREGIS") && lateNotice}
            <Facts>
            <Fact k="打款渠道">{detailProvider ? "Cregis" : "未经 Cregis 打款"}</Fact>
            <Fact k="打款单号（CID）">{cregisDetail.providerCid ?? (detailProvider ? "还没有，需到 Cregis 查询" : "—")}</Fact>
            <Fact k="处理状态">{detailProvider ? cregisStatusLabel(cregisDetail.state) : statusLabel(cregisDetail.state)}</Fact>
            {detailProvider && (refunded ? <Fact k="资金状态">已退回用户余额，可在账单里核对</Fact> : <>
              <Fact k="冻结的提现金额">{(["PROCESSING", "SENT", "TX_ORPHANED"].includes(cregisDetail.state)
                || cregisDetail.state === "DEAD" && erc20ConfirmationLost(shown))
                ? "继续冻结，等待打款结果；不要重新打款或手动退款"
                : cregisDetail.state === "CONFIRMED" ? "已到账，已结算"
                  : cregisDetail.state === "FAILED" ? (cregisRefundReturned
                    ? "已退回用户余额，可在账单里核对" : "没找到自动退回的凭证，见判断要点")
                  : "按正常提现流程结算，可在账单里核对"}</Fact>
              {/* 到账和确认失败都是终态，不再跟进（DT-13）。 */}
              {!["CONFIRMED", "FAILED"].includes(cregisDetail.state) && <Notice tone="progress">{cregisDetail.canRecover
                ? "查到打款单号后点「核对 Cregis 打款单」，不会重新打款。"
                : "系统会继续跟进打款结果；结果不明时请核对，不要重新放行或退款。"}</Notice>}
            </>)}
            {lateCregisConflict && <>
              <Fact k="结束后报的结果">{CREGIS_PROVIDER_STATUS[lateCregisConflict.providerStatus]}</Fact>
              <Fact k="报来时间">{timeText(lateCregisConflict.receivedAt)}</Fact>
              {lateCregisConflict.txid && <Fact k="报来的交易哈希"><span data-mono title={lateCregisConflict.txid}>{`${lateCregisConflict.txid.slice(0, 8)}…${lateCregisConflict.txid.slice(-6)}`}</span>{" "}
                <IconButton aria-label="复制交易哈希" data-size="sm" onClick={() => void navigator.clipboard?.writeText(lateCregisConflict.txid ?? "").then(() => toast("已复制交易哈希", "success"), () => toast("复制失败，请手动选择", "error"))}><Copy size={13} aria-hidden /></IconButton></Fact>}
            </>}
            {conflict?.channel === "CREGIS" && lateConflictFacts}
          </Facts>
            {(lateCregisConflict || conflict?.channel === "CREGIS" && conflict.kind === "PAID") && <p className="rd-note">时间均为{businessZone().label}</p>}
            {lateCregisConflict && <RawRecord label="查看这条结果的原始编号" content={<span data-mono>{lateCregisConflict.eventNo}</span>} />}
          </>
            : channelReadState}
        </Fold>}
        {shown.chain === "BANK-VND" && <Fold inset title="银行打款" icon={Landmark} alert={!!channelError || !detailLoading && !detailError && ((!!lateBankConflict || conflict?.channel === "BANK") && lateOpen || bankDetail?.beneficiaryEligibility?.canWithdraw !== true || bankDetail?.state === "MANUAL_REVIEW")}
          summary={lateBankConflict || conflict?.channel === "BANK" ? lateSummary : bankDetail ? (bankDetail.state === "MANUAL_REVIEW" ? "待人工核查" : bankDetail.beneficiaryEligibility?.canWithdraw === true ? "收款账户一致" : "暂不能审核放行") : detailError ? "还没读取" : detailLoading ? "正在加载…" : "暂时无法获取"}>
          {bankDetail ? <>
            {(lateBankConflict || conflict?.channel === "BANK") && lateNotice}
            {bankDetail.beneficiaryEligibility?.canWithdraw !== true && bankDetail.beneficiaryEligibility?.reasonCode !== "BANK_CODE_MISSING" && <Notice tone="warn">{bankDetail.beneficiaryEligibility?.reasonCode ? displayAdminError(new Error(bankDetail.beneficiaryEligibility.reasonCode)) : "收款账户状态加载失败，请刷新后重试。"}</Notice>}
            <Facts>
            <Fact k="收款方式">{bankDetail.accountRouted ? "按银行账号打款（银行未提前核验账号）" : "按开户银行和账号打款（银行未提前核验账号）"}</Fact>
             {(!bankDetail.accountRouted || bankDetail.bankName === "-") && <Fact k="开户银行">{d2BankDisplayName(bankDetail)}</Fact>}
            <Fact k="收款账号"><span data-mono>{bankDetail.maskedAccount}</span></Fact>
            <Fact k="锁定汇率">{`${bankDetail.rateVnd.toLocaleString("en-US", { maximumFractionDigits: 20 })} ₫/USDT`}</Fact>
            <Fact k="银行到账金额">{(() => { const a = formatFixedAmount(bankDetail.amountVnd, { decimals: 0, currency: "₫" }); return <span title={a.full} aria-label={a.full}>{a.display} ₫</span>; })()}</Fact>
            <Fact k="打款状态">{bankPayoutStateLabel(bankDetail.state)}</Fact><Fact k="打款方单号">{bankDetail.providerOrderId || <span className="rd-weak">—</span>}</Fact>
            {bankDetail.beneficiaryEligibility?.canWithdraw === true && <Fact k="收款账户">与订单收款账户一致</Fact>}
            <Fact k="结算凭证">{bankDetail.settlementEvidence ? bankEvidenceLabels[bankDetail.settlementEvidence.status] : <span className="rd-weak">无</span>}</Fact>
            {bankDetail.settlementEvidence?.evidenceRef && <>
              <Fact k="凭证编号">{bankDetail.settlementEvidence.evidenceRef}</Fact>
              <Fact k="确认时间">{bankEvidenceTime(bankDetail.settlementEvidence.checkedAt)}</Fact>
              {bankDetail.settlementEvidence.status === "refunded" && <Fact k="已退回余额">{`${bankDetail.settlementEvidence.amountUsdt?.toLocaleString("zh-CN", { maximumFractionDigits: 6 })} USDT`}</Fact>}
            </>}
            {/* 渠道单号和金额已核对与上面一致（d-client），不再写一遍（DT-12）。 */}
            {lateBankConflict && <>
              <Fact k="结束后报的结果">{statusLabel(lateBankConflict.reportedStatus)}</Fact>
              <Fact k="报来时间">{bankEvidenceTime(lateBankConflict.checkedAt)}</Fact>
              <Fact k="这条结果的凭证"><span data-mono>{lateBankConflict.evidenceRef}</span></Fact>
            </>}
            {conflict?.channel === "BANK" && lateConflictFacts}
          </Facts>{(bankDetail.lastError || !refunded) && <p className="rd-note">核对提示：{bankDetail.lastError ? operationalText(bankDetail.lastError) : "按打款方返回的结果自动结算；银行接单不代表已到账"}</p>}</>
            : channelReadState}
        </Fold>}
        <Fold inset title="费用明细" summary={`手续费 ${formatFixedAmount(shown.actualFee, { decimals: 2, currency: shown.asset }).display} ${shown.asset}`} icon={Receipt}>
          {/* 先写到账怎么来的，手续费的构成再点开（DT-02）。 */}
          <div className="rd-stack">
            <Facts>
              <Fact k={shown.chain === "BANK-VND" ? "兑换金额（USDT）" : "实际到账"}>提现金额 {amountText(shown.amount)} − 手续费 {amountText(shown.actualFee)} = {money(shown.netReceive)}</Fact>
            </Facts>
            <Fold inset title="手续费构成" summary={`UVT 抵扣 ${shown.nexBurned} UVT，减免 ${money(shown.feeWaived)}`}>
              <Facts>
                {shown.chain === "BANK-VND" ? <Fact k="银行手续费">{money(shown.actualFee)}</Fact> : shown.feeModel === "confirm" ? <Fact k="网络确认费">{`${money(shown.networkConfirmUsd ?? 0)}（每笔固定）`}</Fact> : <>
                  <Fact k="网络费">{money(shown.networkFee ?? 0)}</Fact>
                  <Fact k="网络费率 / 区间">{shown.networkFeeMin === shown.networkFeeMax ? `固定 ${money(shown.networkFeeMin ?? 0)}` : `${shown.networkFeeRate ?? "—"}，${money(shown.networkFeeMin ?? 0)}–${money(shown.networkFeeMax ?? 0)}`}</Fact>
                  <Fact k="手续费合计">{money(shown.grossFee ?? 0)}</Fact>
                  <Fact k="手续费费率">{`${shown.penaltyFeeRate ?? "—"}%`}</Fact>
                </>}
                <Fact k="UVT 抵扣">{`${shown.nexBurned} UVT`}</Fact>
                <Fact k="费用减免">{money(shown.feeWaived)}</Fact>
                <Fact k="UVT 抵扣率">{`${shown.nexFeeOffsetRate} USDT/UVT`}</Fact>
              </Facts>
            </Fold>
          </div>
        </Fold>
        <Fold inset title="收款与用户信息" summary={`账户${userStatusLabel(shown.userStatus)}，24h 第 ${shown.withdrawalCount24h} 笔`} icon={User} tone="users">
          <Facts>
            <Fact k="用户编码">{canReadUserDetail ? <Link className="rd-link" href={`/users/search/${encodeURIComponent(shown.userNo)}`}>{shown.userNo}</Link> : shown.userNo}</Fact>
            <Fact k="昵称">{shown.nickname.trim() ? operatorNicknameText(shown.nickname.trim()) : <span className="rd-weak">—</span>}</Fact>
            {/* 专属客服（B181）不回答「这笔要不要处理」，不进判断要点（DP-16），和用户资料放一起；旧后端没有这两个键时不写。 */}
            {scope !== "personal" && shown.supportAdvisorName !== undefined && <Fact k="专属客服">{shown.supportAdvisorName || shown.supportAdvisorAccount
              ? <AdminIdentityInline identity={shown.supportAdvisorIdentity} fallback={<AdvisorName name={shown.supportAdvisorName ?? ""} account={shown.supportAdvisorAccount} />} />
              : <span className="rd-weak">无</span>}</Fact>}
            <Fact k="用户等级">{shown.userLevel || "—"}</Fact>
            <Fact k="手机号"><CustomerPhone row={shown} /></Fact>
            <Fact k="资产 / 网络">{payoutChannel(shown)}</Fact>
            <Fact k="目标地址"><span data-mono>{shown.targetAddress}</span></Fact>
            <Fact k="IP 段">{shown.ipSegment || "—"}</Fact>
            {deviceFacts(shown.deviceSummary)}
            {factRows(shown.referralPosition, "团队位置").map((row) => <Fact key={row.key} k={row.label}>{row.value}</Fact>)}
          </Facts>
        </Fold>
        <Fold inset title="提现历史" summary={historyRecords.length ? `共 ${historyRecords.length} 笔` : "没有记录"} icon={History}>
          <RecordList key={shown.withdrawalNo} label="提现历史" records={historyRecords} />
          {shown.withdrawalHistory && <RawRecord label="查看提现历史原文" content={shown.withdrawalHistory} />}
        </Fold>
        <Fold inset title="状态历史" summary={`${statusEntries.length} 个时间节点`} icon={Route}>
          {/* 现在是什么样、怎么走到这里，分两块（VS-109）。这单为什么在这里写在判断要点，不再写一遍。 */}
          <div className="d2-history">
            <section aria-label="现在">
              <p className="rd-note">现在</p>
              <Facts>
                <Fact k="当前状态"><StatusTag tone={statusTone(shown.status)}>{withdrawalLabel(shown)}</StatusTag></Fact>
                {shown.previousStatus && <Fact k="上一状态">{statusLabel(shown.previousStatus)}</Fact>}
                {holdsForReview(shown) && <Fact k="复查时间">{timeText(shown.holdUntil)}</Fact>}
                <Fact k="责任人">{lifecycleOwnerText(shown.lifecycleOwner)}</Fact>
                {shown.freezePeriod && <Fact k="持有 / 冻结期限">{freezePeriodLabel(shown.freezePeriod)}{H1_RHYTHM.test(shown.freezePeriod) && <Explain label="运营阶段怎么影响这笔" content="这笔提现申请时，运营阶段是这里写的第几月、P 几，冷却天数按那时「运营阶段设置」的值算。冷却中的单什么时候处理，看复查时间。" />}</Fact>}
              </Facts>
            </section>
            <section aria-label="经过">
              <p className="rd-note">经过</p>
              <Timeline label="状态历史" entries={statusEntries} />
            </section>
          </div>
          {(shown.failureReason || shown.statusHistory) && <RawRecord label="查看状态历史原文" content={<div className="rd-stack"><p>{shown.failureReason || "—"}</p><p>{shown.statusHistory || "—"}</p></div>} />}
        </Fold>
        <Fold inset title="操作记录" summary={`${auditEntries.length} 条操作${legacyAuditTimes ? " · 北京时间" : ""}`} icon={ClipboardList}
          explain={legacyAuditTimes ? "旧记录只有操作和月日时分（北京时间，没有年份），照原样显示，顺序和原记录一样。操作者和完整时间到操作记录与审批核对。"
            : "按时间从新到旧，悬停看完整时间。操作者到操作记录与审批核对。"}>
          <Timeline label="操作记录" entries={auditEntries} preserveOrder />
          {shown.auditTrail && <RawRecord label="查看操作记录原文" content={shown.auditTrail} />}
        </Fold>
        {/* B233 目标契约的原值（待后端）：码和原值只放这里（TX-16），旧后端没有这些键时不出现。 */}
        {b233Fields
          && <Fold inset title="技术信息" summary={techNames.length > 1 ? `${techLead}等 ${techNames.length} 项` : techLead}>
            <Facts>
              {shown.allowedActions !== undefined && <Fact k="可做动作"><span data-mono>{shown.allowedActions.length ? shown.allowedActions.join(", ") : "[]"}</span></Fact>}
              {shown.actionBlockedReason !== undefined && <Fact k="不能结束的原因码"><span data-mono>{shown.actionBlockedReason ?? "null"}</span></Fact>}
              {shown.fundsReturned !== undefined && <Fact k="钱已自动退回"><span data-mono>{String(shown.fundsReturned)}</span></Fact>}
              {shown.frozenByAccount !== undefined && <Fact k="随账户冻结"><span data-mono>{String(shown.frozenByAccount)}</span></Fact>}
              {shown.frozenSource !== undefined && <Fact k="冻结来源"><span data-mono>{shown.frozenSource ?? "null"}</span></Fact>}
              {shown.depositIncidentKind !== undefined && <Fact k="充值异常类型"><span data-mono>{shown.depositIncidentKind ?? "null"}</span></Fact>}
              {/* D2: B235 本轮标识和不能重打的原因码原值。 */}
              {shown.payoutAttemptNo !== undefined && <Fact k="打款轮次"><span data-mono>{shown.payoutAttemptNo}</span></Fact>}
              {shown.retryPayoutBlockedReason !== undefined && <Fact k="重打原因码"><span data-mono>{shown.retryPayoutBlockedReason ?? "null"}</span></Fact>}
            </Facts>
          </Fold>}
      </>}
    </Drawer>

    {!scoped && closing && <FundClosureModal label={closing.label} createdAt={closing.createdAt} known={closureKnown(investigationResults[closing.commandKey])} facts={<Fact k="涉及提现单">{closing.nos.length === 1 ? closing.nos[0] : `${closing.nos.length} 笔`}</Fact>}
      onClose={() => setClosing(null)} onSubmit={async evidence => { await checkInvestigation(closing, evidence); setClosing(null); }} />}

    {!scoped && batchResult && <Modal title={`批量${actionLabel(batchResult.action)}结果`} icon={ClipboardList} onClose={() => setBatchResult(null)} footer={<Button variant="primary" onClick={() => setBatchResult(null)}>知道了</Button>}>
      {batchResult.result.accepted.length === 0 && <Notice tone="warn">这批没有一笔{actionLabel(batchResult.action)}成功{batchResult.result.conflicts.length > 0 ? `，${batchResult.result.conflicts.length} 笔未执行` : ""}{batchResult.result.rejected.length > 0 ? `，${batchResult.result.rejected.length} 笔转单笔人工审核` : ""}。</Notice>}
      {batchResult.result.batchId && <Facts>
        <Fact k="批次">{batchResult.result.batchId}</Fact>
      </Facts>}
      <Fold inset title="成功" summary={`${batchResult.result.accepted.length} 笔`} defaultOpen={batchResult.result.accepted.length > 0 && batchResult.result.conflicts.length === 0}>
        <RecordList label="批量成功的提现" records={batchResult.result.accepted.map((id) => ({ id, value: "处理成功", reference: id, status: <StatusTag tone="ok">成功</StatusTag> }))} />
      </Fold>
      <Fold inset title="大额转人工" summary={`${batchResult.result.rejected.length} 笔`}>
        <RecordList label="大额转人工的提现" records={batchResult.result.rejected.map((id) => ({ id, value: "转单笔人工审核", reference: id, status: <StatusTag tone="warn">未批量放行</StatusTag> }))} />
      </Fold>
      <Fold inset title="未执行" summary={`${batchResult.result.conflicts.length} 笔`} alert={batchResult.result.conflicts.length > 0} defaultOpen={batchResult.result.accepted.length === 0 && batchResult.result.conflicts.length > 0}>
        <RecordList label="批量未执行的提现" records={batchResult.result.conflicts.map((conflict) => ({ id: conflict.withdrawalId, reference: conflict.withdrawalId,
          value: displayAdminError(new Error(conflict.reason)), status: <StatusTag tone="warn">{MOVED_STATE_CODES.includes(conflict.reason) ? "状态已变化" : "未执行"}</StatusTag> }))} />
      </Fold>
    </Modal>}
  </>;
}

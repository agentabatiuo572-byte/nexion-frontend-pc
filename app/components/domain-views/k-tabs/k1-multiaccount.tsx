"use client";
import { permName } from "@/lib/admin/rbac-labels";
import { canReadOwnRecoveryProposal } from "@/lib/admin/abe-recovery-access";
import { isRetryExpired, ORIGINAL_UNKNOWN_TEXT } from "@/lib/admin/pending-mutation-store";
import { eCommandClosureOffer } from "@/lib/admin/e-command-investigation";

import { nexGridBrandText } from "@/lib/admin/brand-copy";
import { f4Decimal } from "@/lib/admin/f4-money";
import { k1EarningSourceName } from "@/lib/admin/k1-earning-sources";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Clock3, Coins, Gift, ListChecks, Lock, LockOpen, Network, RefreshCw, ShieldAlert, ShieldCheck, SlidersHorizontal, Snowflake, Users, type LucideIcon } from "lucide-react";
import { AdminIdentityCell, AdminIdentityInline, adminIdentityFullText, ListTime, KeepText,
  BlockState, Button, Cell, Change, ChartLegend, Conclusion, ConfigList, ConfigRow, Decision, DiffField, Explain, Fact, Facts, Field, Figure, FilterBar, FilterField, Fold, InlineMeter, Input, IrreversibleTag, JudgmentPoints, KeyValues,
  ConflictBar, ListBand, Modal, Notice, NumberInput, PageHeader, PageTabs, Pager, Panel, RecordList, SectionNav, Segments, Select, StatusTag, Table, TableLoading, TableMessage, Td, Textarea, Th, Tr, useSectionNav,
  type ExplainRow, type JudgmentRow, type SectionNavItem, useTabIds
} from "@/app/components/rd";
import { fetchK1MultiAccountOverview, K1OutcomeUncertainError, K1RequestError, K1_RELEASE_MODE_VALUES, K1_RELEASE_PARAM_LIMITS, newK1CommandKey, updateK1RegistrationParam } from "@/lib/admin/k-client";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { explicitRejectionCode, isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { announcePermissionDenied, isPermissionDenied, missingPermissionText } from "@/lib/admin/operation-confirm-error";
import { businessClock, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { A2OutcomeUncertainError, createA2CommandKey, createA2OperationProposal, fetchA2ProposalByKey, fetchA2ReasonPolicy, visibleReasonLength } from "@/lib/admin/a2-client";
import { checkK1ApprovalTicket, isK1ApprovalState, k1EarningsReleaseProposal, k1ReleaseParamProposal, parseK1ReleaseTicketBefore, type K1ApprovalState } from "@/lib/admin/k1-risk-approval";
import { isDeterministicRejection } from "@/lib/admin/outcome-classification";
import { roleLabel } from "@/lib/nav/console-nav";
import { K1_PARAM_HELP, type K1ParamHelp } from "@/lib/admin/config-help/k1-multiaccount";
import type { AdminPage, ClusterStatus, K1Cluster, K1ClusterLayer, K1ClusterSort, K1ClusterStatusFilter, K1ProtectedEntry, K1WhitelistRow, KRiskParam } from "@/lib/admin/k-client";
import { findHighOp } from "@/lib/admin/high-ops-registry";
import { FundCheckButtons, FundClosureModal, FundRecoveryPanel, type FundRecoveryRow, type FundSettled } from "../fund-command-check";
import { replayRejectedStatus, useVerifiedRelease, VerifiedReleaseButton } from "../verified-release";
import { RETRY_REJECTED_TEXT } from "@/lib/admin/retry-rejected";
import { checkFundCommand, fundCommandOrigin, fundCommandResult, fundCommandSettled, fundInvestigationAccess, type FundCommandOrigin, type FundCommandEvidence, type FundInvestigationOutcome } from "@/lib/admin/fund-command-investigation";
import { createPendingMutationStore, createPendingRecovery, hasPersistedPendingCommandOwner, type PendingMutationExtra, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { useTerminalDrafts } from "@/lib/admin/use-terminal-drafts";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { useReach } from "@/lib/nav/use-reach";
import { a3ParamCommandOrigin, a3ParamCommandRoutes, queryA3ParamCommand } from "@/lib/admin/a3-command-query";
import { fetchDirectCommandReceipt } from "@/lib/admin/direct-command-receipt";
import { isOriginalCommandOrigin } from "@/lib/admin/original-command-query";
import type { ActionConfirmReq, KCtx } from "./types";
import { CustomerCell, CustomerFilterField, CustomerFilterNotice, CustomerText } from "../customer-cell";
import { customerFilterChip, useCustomerFilter } from "@/lib/admin/use-customer-filter";
import { getCustomerPhonePageGuide } from "@/lib/admin/page-guides";
import { amountDisplay } from "@/lib/format";

const fmt = (n: number) => n.toLocaleString("en-US");
type K1PendingKind = "cluster" | "note" | "param" | "release-param" | "registration-param" | "entry" | "whitelist-add" | "whitelist-remove";
type K1ClusterAction = "flag" | "freeze" | "release" | "clear";
/** 一次写操作的完整内容。先存再发，结果未知时只能按这份原样重试（OP-92～OP-94）。 */
type K1PendingCommand = PendingMutationRecord & {
  commandOrigin?: FundCommandOrigin;
  kind: K1PendingKind;
  /** 对象：账户组号、参数键、收益记录号或网段。 */
  target: string;
  entryUserId?: number;
  label: string;
  operator: string;
  reason: string;
  clusterAction?: K1ClusterAction;
  clusterStatus?: ClusterStatus;
  clusterProposal?: Parameters<typeof createA2OperationProposal>[0];
  version?: number;
  name?: string;
  value?: string;
  expectedValue?: string;
  note?: string;
  expireText?: string;
  approval?: K1ApprovalState;
  clusterReceipt?: { pendingTicketId?: string };
};
type K1PendingExtra = PendingMutationExtra<K1PendingCommand>;
const K1_PENDING_KINDS: readonly K1PendingKind[] = ["cluster", "note", "param", "release-param", "registration-param", "entry", "whitelist-add", "whitelist-remove"];
function earningsKeyOf(params: { userId?: string; customer?: string } | null) {
  return params ? `${params.userId ?? ""}|${params.customer ?? ""}` : "none";
}

function isK1PendingCommand(record: PendingMutationRecord): record is K1PendingCommand {
  const value = record as Partial<K1PendingCommand>;
  return value.kind !== undefined && K1_PENDING_KINDS.includes(value.kind) && typeof value.target === "string" && value.target.length > 0
    && typeof value.reason === "string" && typeof value.label === "string"
    && value.fingerprint === `${value.kind}|${value.target}`
    && (value.kind !== "param" && value.kind !== "release-param" || typeof value.operator === "string" && !!value.operator
      && typeof value.value === "string" && (value.kind !== "release-param" || Number.isSafeInteger(value.version) && value.version! >= 0))
    && (value.kind !== "entry" || typeof value.operator === "string" && !!value.operator)
    && (value.entryUserId === undefined || value.kind === "entry" && Number.isSafeInteger(value.entryUserId) && value.entryUserId > 0)
    && (value.kind !== "registration-param" || isOriginalCommandOrigin(value.commandOrigin, a3ParamCommandRoutes.K1))
    && (value.clusterProposal === undefined || value.kind === "cluster" && validClusterProposal(value))
    && (value.clusterReceipt === undefined || value.kind === "cluster" && !!value.clusterProposal && value.clusterReceipt !== null
      && typeof value.clusterReceipt === "object" && !Array.isArray(value.clusterReceipt)
      && (value.clusterReceipt.pendingTicketId === undefined || typeof value.clusterReceipt.pendingTicketId === "string" && !!value.clusterReceipt.pendingTicketId))
    && (value.approval === undefined || isK1ApprovalState(value.approval, value)
      && value.commandOrigin?.originalMethod === "POST" && value.commandOrigin.originalPath === "/api/admin/platform/audit/operations"
      && value.commandOrigin.originalAdminId === String(record.commandOwnerId) && value.commandOrigin.readAuthority === "risk_k1_read");
}
/** 全部写操作共用一张表，刷新后还能用同一命令号按原操作重试。 */
const commandEvidence = createPendingMutationStore<K1PendingCommand | PendingMutationRecord>({
  storageKey: "nexion-admin-k1-multiaccount-commands-v1",
  retainExpiredRecords: true, // 过期不能重试，但记录和对象锁都留着（OP-96）
  // 重试直接用记录里的内容，坏记录不能当原操作重发。
  isValidRecord: (record) => isK1PendingCommand(record) || /^cluster-(flag|freeze|release|clear):.+:\d+$/.test(record.fingerprint),
});
// test 的旧记录只有命令号，没有原请求内容，保留为只读回执查询，不能拼出新请求重发。
const pendingCommands = { ...commandEvidence,
  list: () => commandEvidence.list().filter(isK1PendingCommand).filter(record => record.kind !== "registration-param"
    || (record.commandOrigin ? record.commandOrigin.originalAdminId === String(useAdminAuth.getState().session?.adminId)
      : hasPersistedPendingCommandOwner(String(useAdminAuth.getState().session?.adminId)))),
  get: (fingerprint: string) => pendingCommands.list().find(record => record.fingerprint === fingerprint)?.commandKey,
};
const LEGACY_CLUSTER_RECEIPTS = {
  flag: ["k1_cluster_flag", "标记可疑账户簇"], freeze: ["k1_cluster_freeze", "批量冻结关联账户"],
  release: ["k1_cluster_release", "解除误判"], clear: ["k1_cluster_cleared", "判定为正常"],
} as const;
/** 待确认时要锁住的对象：同一个账户组、参数、收益或网段。 */
const PENDING_GROUP: Record<K1PendingKind, string> = {
  cluster: "cluster", note: "cluster", param: "param", "release-param": "param", "registration-param": "param", entry: "entry", "whitelist-add": "cidr", "whitelist-remove": "cidr",
};
const RECOVERY_HINT: Record<K1PendingKind, string> = {
  cluster: "可能已经生成审批单。",
  note: "备注可能已经保存。",
  param: "新值可能已经生效。",
  "release-param": "新值可能已经生效。",
  "registration-param": "新的注册设置可能已经生效。",
  entry: "这笔收益可能已经放行。",
  "whitelist-add": "这个网段可能已经加入。",
  "whitelist-remove": "这个网段可能已经移除。",
};
const CLUSTER_OPS: Record<K1ClusterAction, { def: () => NonNullable<ReturnType<typeof findHighOp>>; from: readonly ClusterStatus[]; after: ClusterStatus; amplifies: boolean }> = {
  flag: { def: () => findHighOp("k1_cluster_flag")!, from: ["detected"], after: "flagged", amplifies: false },
  freeze: { def: () => findHighOp("k1_cluster_freeze")!, from: ["flagged"], after: "frozen", amplifies: false },
  release: { def: () => findHighOp("k1_cluster_release")!, from: ["frozen", "flagged"], after: "released", amplifies: true },
  clear: { def: () => findHighOp("k1_cluster_cleared")!, from: ["detected"], after: "cleared", amplifies: true },
};
const CLUSTER_AUTHORITY: Record<K1ClusterAction, string> = {
  flag: "risk_k1_cluster_flag", freeze: "risk_k1_cluster_freeze", release: "risk_k1_cluster_release", clear: "risk_k1_cluster_cleared",
};

function validClusterProposal(record: Partial<K1PendingCommand>) {
  const proposal = record.clusterProposal;
  const op = record.clusterAction && CLUSTER_OPS[record.clusterAction];
  return !!proposal && !!op && proposal.obj === record.target && proposal.action === record.label
    && proposal.beforeValue === record.clusterStatus && proposal.afterValue === op.after && proposal.reason === record.reason
    && proposal.operator === record.operator && typeof proposal.operatorRole === "string" && proposal.sourceDomain === "K1"
    && proposal.type === "acct" && proposal.amplifies === op.amplifies && proposal.sos === false && proposal.roleGate === op.def().gateLabel
    && JSON.stringify(proposal.command) === JSON.stringify(op.def().buildCommand({ clusterId: record.target, expectedVersion: record.version }))
    && JSON.stringify(proposal.target) === JSON.stringify(op.def().buildTarget({ clusterId: record.target }));
}

function k1CanReplay(record: K1PendingCommand) {
  const auth = useAdminAuth.getState(), actor = auth.session;
  if (!auth.isAuthenticated || auth.logoutPending || auth.logoutUnknown || !actor || actor.passwordChangeRequired
    || actor.adminId !== record.commandOwnerId || !actor.authorities.includes("risk_k1_read")) return false;
  const grants = actor.authorities;
  const canPropose = grants.includes("platform_a2_write") || grants.includes("platform_a2_proposal_create");
  if (record.approval) return !record.approval.acknowledged && canPropose && grants.includes("risk_k1_cluster_release");
  if (record.kind === "cluster") return !record.clusterReceipt && !!record.clusterProposal && !!record.clusterAction && canPropose && grants.includes(CLUSTER_AUTHORITY[record.clusterAction]);
  if (record.kind === "registration-param") return false; // Dynamic A3 scope exposes discovery, but no exact absence status.
  if (record.kind === "release-param" || record.kind === "entry") return grants.includes("risk_k1_cluster_release");
  return grants.includes("risk_k1_write") && typeof record.operator === "string" && !!record.operator
    && (record.kind !== "note" || Number.isSafeInteger(record.version))
    && (record.kind !== "whitelist-add" || typeof record.note === "string" && typeof record.expireText === "string");
}

const k1Recovery = createPendingRecovery(pendingCommands, {
  capability: record => record.kind === "cluster" && !record.clusterProposal || record.kind === "registration-param" ? "readback" : "receipt",
  hasApproval: record => !!(record.clusterReceipt || record.approval?.pendingTicketId || record.approval?.acknowledged),
  canReplay: k1CanReplay, explicitRejectionCode,
});

function k1ReceiptScope(record: K1PendingCommand) {
  const prefixes: Partial<Record<K1PendingKind, string>> = { note: "CLUSTER_REVIEW", param: "PARAM", "release-param": "RELEASE_PARAM", entry: "EARNINGS_MANUAL_RELEASE",
    "whitelist-add": "WHITELIST_UPSERT", "whitelist-remove": "WHITELIST_DISABLE" };
  const prefix = prefixes[record.kind];
  return prefix ? `K1_${prefix}:${record.target}`.toUpperCase().replace(/[^A-Z0-9_.:-]/g, "_") : undefined;
}
const PROPOSAL_STATUS: Record<string, string> = { pending: "待审批", approved: "已批准", rejected: "已驳回", withdrawn: "已撤回", expired: "已过期" };
/** 待审批的原动作、提交人和时间只写在选中组里，列表只留标签（DT-16）。 */
function PendingClusterApproval({ approval }: { approval: NonNullable<K1Cluster["pendingApproval"]> }) {
  return approval.action && approval.submittedBy && approval.submittedAt ? <span className="rd-approval-meta">
    {approval.action} · <AdminIdentityInline identity={approval.submittedByIdentity} fallback={approval.submittedBy} /> · <span className="rd-keep"><ListTime value={approval.submittedAt} />（{businessZone().label}）</span>
  </span> : null;
}
/** 谁批、批准前怎样每次都一样，收进生效标签的提示图标，不占事实行（VS-105）。 */
const APPROVAL_EFFECT = <StatusTag tone="progress" filled explain="另一位超级管理员批准后才生效。批准前这组的状态和账户都不变。">批准后生效</StatusTag>;
const IMMEDIATE_EFFECT = <StatusTag tone="progress" filled>立即生效</StatusTag>;
const RELEASE_APPROVAL_EFFECT = <StatusTag tone="progress" filled explain="另一位超级管理员批准后才生效，提交人不能批自己的。">批准后生效</StatusTag>;
/** 两类资金审批（放宽收益审核规则、人工放行收益）在恢复区和列表里的同一套说法，和 E、H 域的恢复行同句。 */
const APPROVAL_LINE = {
  pending: "等另一位超级管理员批准，批准前不生效。",
  created: "审批单已建，进度没查到；只查询，不会再建。",
  absent: "现在查不到这张审批单，可以按原操作重试。",
} as const;
const PENDING_PARAM_TIP = "另一位超级管理员批准后才生效，批准前仍按现在的值；审批结束前这一项不能再改。";
const PENDING_ENTRY_TIP = "另一位超级管理员批准后才放行，批准前这笔仍锁着；审批结束前不能再提交。";
/** 「来源」列和字段里写「未知」，不写「来源未知」（05 TX-40）。 */
const sourceName = (code: string | null | undefined) => (k1EarningSourceName(code) === "来源未知" ? "未知" : k1EarningSourceName(code));
const RISK_REASON_PLACEHOLDER = "写清场景和依据，例如：合租办公网络、已知合作账户、客服举报线索";
const CONFLICT_TEXT = "这项刚被别人改过。";
const EXPIRED_TEXT = "已超过 24 小时，不能再重试，请到操作记录与审批核对。";
/** released / cleared 在批准执行时由后端核验覆盖率。 */
const DISPOSITION_COVERAGE_GATE = "批准执行时检查兑付覆盖率，低于红线或无法读取时不能执行。";
const CLUSTER_PAGE_SIZE_OPTIONS = [5, 10, 20];
const WHITELIST_PAGE_SIZE_OPTIONS = [5, 10, 20];
const MAX_FOCUS_RELOCATIONS = 3;
const DETAIL_ID = "k1-selected-cluster";
/** 上下排（1366 以下）时点一行看不到右边的选中区，滚到选中区（PG-45）；并排时不动。 */
function revealDetail() {
  if (!window.matchMedia("(max-width: 1365px)").matches) return;
  window.requestAnimationFrame(() => document.getElementById(DETAIL_ID)?.scrollIntoView({ block: "start", behavior: "smooth" }));
}
const PROTECTED_ENTRY_LIMIT = 200;
const K1_TABS = ["accounts", "earnings", "rules"] as const;
type K1Tab = (typeof K1_TABS)[number];
const pick = <T extends string>(value: string | null | undefined, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? value as T : fallback;
const positiveInt = (value: string | null | undefined, fallback: number) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback;
};
const pageSizeOf = (value: string | null | undefined, sizes: readonly number[]) => {
  const parsed = Number(value);
  return sizes.includes(parsed) ? parsed : 5;
};
const EMPTY_CLUSTER_PAGE: AdminPage<K1Cluster> = { total: 0, pageNum: 1, pageSize: 5, records: [] };
const EMPTY_WHITELIST_PAGE: AdminPage<K1WhitelistRow> = { total: 0, pageNum: 1, pageSize: 5, records: [] };
// ctx.contentError 时两个读总览的页签只显示重试，不留旧数据和操作按钮；收益审核另有接口，列表还在，人工放行禁用。
type WeightKey = "device" | "payment" | "ip";
/** bad 记数字框填坏的项：填坏时 value 是空串，只有 validity 分得清（CP-54）。 */
type WeightDraft = { param: KRiskParam; device: string; payment: string; ip: string; reason: string; bad: Partial<Record<WeightKey, boolean>> };
type ParamDraft = { param: KRiskParam; value: string; reason: string; approvalRequired?: boolean };
/** 备注就是 reason；changed 是读取最新后别人改了什么。 */
type NoteDraft = { cluster: K1Cluster; reason: string; changed?: string };
type WhitelistDraft = { cidr: string; note: string; expireText: string; reason: string };
type ReasonPolicy = { min: number; max: number } | null;
const PARAM_LIMITS: Record<string, { min: number; max: number; step: number; integer: boolean }> = {
  maxSignupPerIp24h: { min: 1, max: 50, step: 1, integer: true },
  maxAccountsPerDevice: { min: 1, max: 5, step: 1, integer: true },
  maxAccountsPerPaymentInstrument: { min: 1, max: 5, step: 1, integer: true },
  clusterFreezeSuggestThreshold: { min: 0, max: 1, step: 0.05, integer: false },
};
const K1_DISPOSITION_APPROVAL_COPY = "须另一位超级管理员批准。批准前不执行；本次批准被系统拒绝时，不改变账户组状态和提现限制。";
const K1_DISPOSITION_EFFECT = <StatusTag tone="progress" filled explain={<>{K1_DISPOSITION_APPROVAL_COPY}{DISPOSITION_COVERAGE_GATE}</>}>批准后生效</StatusTag>;

const CLUSTER_ST: Record<ClusterStatus, [string, "warn" | "danger" | "done" | "ok", string]> = {
  detected: ["待判定", "warn", "系统发现的账户组，还没人判定。这组账户不能提现，新增收益先锁定。下一步：标记为可疑，或判定为正常。"],
  flagged: ["可疑", "warn", "已标记可疑，账户没有冻结。这组账户不能提现，新增收益先锁定。下一步：冻结关联账户，或解除误判。"],
  frozen: ["已冻结", "warn", "这组账户已冻结，不能提现，新增收益先锁定。核实是误判后解除误判。"], // 冻结全站橙黄（VS-20）
  released: ["已解除", "done", "已判定是误判。提现和新增收益改按同组账号数判断，人数达到锁定起点时仍不能提现。有新证据时系统另开一组。"],
  cleared: ["正常", "ok", "已判定为正常，不再算监控中。提现和新增收益改按同组账号数判断，人数达到锁定起点时仍不能提现。有新证据时系统另开一组。"],
};

// ── 收益释放参数(SPEC-7 搬回,合并底账 §二#5)──────────────────────────
// enum/boolean 的运营可读中文标签(页面禁裸工程串);数值范围与键集统一来源在 k-client,
// 读校验与编辑弹窗共用,避免两处漂移。
const RELEASE_MODE_LABELS: Record<string, string> = {
  manual_only: "仅人工放行",
};
const RELEASE_BOOL_LABELS: Record<string, string> = { true: "开启", false: "关闭" };
const RISK_PARAM_NAME: Record<string, string> = {
  maxSignupPerIp24h: "同一 IP 每天最多注册多少个账号",
  maxAccountsPerDevice: "同一设备最多关联多少个账号",
  maxAccountsPerPaymentInstrument: "同一支付工具最多关联多少个账号",
  linkWeight: "设备、支付工具和 IP 的关联权重",
  clusterFreezeSuggestThreshold: "建议冻结的关联程度",
};
const riskParamName = (p: KRiskParam) => RISK_PARAM_NAME[p.key] ?? p.name;
/** 单项框里「个」紧贴大数字读成箭头，这页的「个」都写全「个账户」（产品 2026-11-07）。 */
const accountUnit = (unit = "") => unit === "个" ? "个账户" : unit;
/** 收益规则的两个起点后端不下发单位，和上面的上限同一种说法。 */
const releaseUnit = (p: KRiskParam) => accountUnit(p.unit || "个");
const RELEASE_PARAM_NAME: Record<string, string> = {
  freePhoneSlotsPerCluster: "同组正常放行的手机号数",
  duplicateAccountPendingFrom: "同组账号数达到多少起审核收益",
  duplicateAccountFreezeFrom: "同组账号数达到多少起锁定收益",
  pendingReleaseHours: "批量放行统计时间范围",
  releaseMode: "收益放行方式",
  freeSlotRequiresBinding: "正常名额是否需要绑定手机号",
};
const releaseParamName = (p: KRiskParam) => RELEASE_PARAM_NAME[p.key] ?? p.name;

/** 后端给的金额原文（可能写成指数）按全站写法（amountDisplay）：写全位数、去掉末尾 0、整数不写小数点，不舍入；并排的几个数也不补零对齐，places 不再使用。 */
const decimalPlaces = (raw: string) => Math.max(2, (f4Decimal(raw) ?? "").split(".")[1]?.replace(/0+$/, "").length ?? 0);
const exactAmountText = (raw: string, _places?: number) => {
  const plain = f4Decimal(raw);
  return plain === null ? raw : amountDisplay(plain);
};
/** 这次放多少：新后端给的净额原文优先；旧后端只有 amount。 */
const netAmountText = (entry: K1ProtectedEntry, places?: number) => exactAmountText(entry.netAmount ?? entry.amount, places);
/** 追回过才拆开写原金额和已追回；没追回、或后端没给这两项，都不拆。 */
const recoveredSplit = (entry: K1ProtectedEntry) => entry.grossAmount !== undefined && entry.recoveredAmount !== undefined
  && !/^0(\.0*)?$/.test(f4Decimal(entry.recoveredAmount) ?? "0") ? { gross: entry.grossAmount, recovered: entry.recoveredAmount } : null;

/** 时刻按业务时区写，和页头一致。 */

function formatThreshold(value: number) {
  return Number.isFinite(value) ? value.toFixed(2) : "未配置";
}

/** 建议线全页写两位小数，其余参数写接口原值。 */
const riskValueText = (key: string, value: string, unit = "") =>
  `${key === "clusterFreezeSuggestThreshold" ? formatThreshold(Number(value)) : value}${unit ? ` ${accountUnit(unit)}` : ""}`;

/** H5 的开关项后端单位是「0/1」：页面写开启、关闭，说明里的 1、0 也换成开启、关闭（VS-105）。 */
const H5_SWITCH_LABELS: Record<string, string> = { "1": "开启", "0": "关闭" };
const h5ParamValue = (value: string, unit: string) => unit === "0/1" ? H5_SWITCH_LABELS[value] ?? value : `${value} ${accountUnit(unit)}`;
const h5ParamDesc = (desc: string, unit: string) => unit === "0/1" ? desc.replace(/^1 为/, "开启时").replace("，0 沿用", "，关闭时沿用") : desc;

function strengthTone(v: number, threshold: number) {
  if (!Number.isFinite(threshold)) return "neutral" as const;
  return v >= threshold
    ? "danger" as const
    : v >= threshold * 0.8 ? "warn" as const : "neutral" as const; // 没到线是「还没到」，不是「安全」，不用绿（visual-1 第 3 条）
}

const giftHandled = (result: string) => result.includes("拦截") || result.includes("处置");

function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  // client 已接咽喉,英文网络错误不再到达;按原压制意图改判「咽喉网络中文」,命中仍走自家短文案。
  return message.includes("网络连接失败或系统暂时连不上")
    ? "暂时无法连接风险服务，请稍后重试"
    : message ? displayAdminError(error) : "暂时无法读取风险数据";
}

/** 读取失败时通用的「操作失败」说不对事（DT-23）。 */
function readFailureText(error: unknown) {
  const text = errorText(error);
  return text.startsWith("操作") ? "暂时读不到，请稍后重试。" : text;
}

/** 提高收益审核或冻结起点时，保存须通过后端覆盖率核验。 */
const RELEASE_LOOSEN_WHEN_LARGER = new Set(["duplicateAccountPendingFrom", "duplicateAccountFreezeFrom"]);
export function isLooseningRelease(key: string, current: string, next: string): boolean {
  return RELEASE_LOOSEN_WHEN_LARGER.has(key) && Number(next) > Number(current);
}

/** 这两项决定收益走向，放宽真的会多放钱。其余几项现在不影响收益，放宽时后端仍查覆盖率。 */
const RELEASE_AFFECTS_EARNINGS = new Set(["duplicateAccountPendingFrom", "duplicateAccountFreezeFrom"]);

/** 现行参数只保留审核起点和锁定起点，审核起点不大于锁定起点（OP-15）。 */
function releaseRange(key: string, limits: { min: number; max: number }, params: readonly KRiskParam[]) {
  const read = (name: string) => Number(params.find((p) => p.key === name)?.value);
  const pendingFrom = read("duplicateAccountPendingFrom");
  const freezeFrom = read("duplicateAccountFreezeFrom");
  if (key === "duplicateAccountPendingFrom") return { min: limits.min, max: Math.min(limits.max, freezeFrom), problem: `不能大于锁定起点 ${freezeFrom}`, next: "要改先调大锁定起点。" };
  if (key === "duplicateAccountFreezeFrom") return { min: Math.max(limits.min, pendingFrom), max: limits.max, problem: `不能小于审核起点 ${pendingFrom}`, next: "" };
  return { min: limits.min, max: limits.max, problem: "", next: "" };
}

/** 审批要求和待批对象锁都不是版本冲突，保留后端的具体拒绝原因。 */
function isVersionConflict(error: unknown) {
  const { status, reasonCode, backendMessage } = error as { status?: number; reasonCode?: string; backendMessage?: string };
  const code = reasonCode ?? backendMessage;
  return code === "K1_RELEASE_PARAM_STALE" || status === 409 && code !== "OBJECT_LOCKED_BY_A2" && code !== "OBJECT_ALREADY_PENDING"
    && code !== "K1_RELEASE_PARAM_APPROVAL_REQUIRED";
}

const paramHelpRows = (help: K1ParamHelp | undefined, fallback: string): ExplainRow[] => [
  { k: "这是什么", v: help?.what ?? fallback },
  { k: "怎么填", v: help?.how },
  { k: "生效时间", v: help?.when },
];

function confirmedK1FailureText(error: unknown) {
  return `操作失败，没有生效，已填写的内容还在 · ${errorText(error)}`;
}

function parseNamedWeight(value: string, label: string, fallback: string) {
  const idx = value.indexOf(label);
  if (idx < 0) return fallback;
  const suffix = value.slice(idx + label.length);
  const match = suffix.match(/[0-9]+(?:\.[0-9]+)?/);
  return match?.[0] ?? fallback;
}

function parseLinkWeight(value: string): Pick<WeightDraft, WeightKey> {
  return {
    device: parseNamedWeight(value, "设备", "0.50"),
    payment: parseNamedWeight(value, "支付", "0.40"),
    ip: parseNamedWeight(value, "IP", "0.10"),
  };
}

/** 空不是 0：Number("") 是 0，清空的框不能当 0 算。 */
function numberValue(value: string) {
  const parsed = value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function linkWeightValue(draft: WeightDraft) {
  const device = numberValue(draft.device);
  const payment = numberValue(draft.payment);
  const ip = numberValue(draft.ip);
  return `设备 ${device.toFixed(2)} · 支付 ${payment.toFixed(2)} · IP ${ip.toFixed(2)}`;
}

// 账户状态三态口径,图与表共用一套 —— 两边各写一份必然漂开(表里三种处置全坍缩成
// 「受限」、正常态还把 ACTIVE 裸英文甩给运营;图里空状态被 ?? 漏过去当成了「正常」绿)。
// 状态字段允许为空(k-client 对该位 allowEmpty),所以「未知」必须是独立一态,
// 不能和「正常」同色 —— 这是反多账户域,把「不知道」画成「没问题」是最危险的一种错。
const RESTRICTED_STATUS = /FROZEN|BANNED|RESTRICTED/i;
const ACCOUNT_STATUS_LABEL: Record<string, string> = {
  ACTIVE: "正常", NORMAL: "正常", FROZEN: "已冻结", BANNED: "已封禁", RESTRICTED: "已受限",
};

export function isRestrictedStatus(status?: string) {
  return RESTRICTED_STATUS.test(status ?? "");
}

export function isUnknownStatus(status?: string) {
  const value = (status ?? "").trim();
  return !value || /UNKNOWN|未知/i.test(value);
}

/** 页面不许出现枚举值:认识的映射成中文,不认识的说「其它(原值)」而不是裸抛英文码。 */
export function accountStatusLabel(status?: string) {
  const value = (status ?? "").trim();
  if (isUnknownStatus(value)) return "未知";
  return ACCOUNT_STATUS_LABEL[value.toUpperCase()] ?? "状态待核验";
}

function ClusterGraph({ c }: { c: K1Cluster }) {
  const gid = useId();
  const W = 400, H = 272, cx = W / 2, cy = H / 2, R = 94;
  const edgeColor = (layer: string) => layer === "device" ? "var(--rd-chart-3)" : layer === "payment" ? "var(--rd-chart-2)" : "var(--rd-chart-other)";
  // 三态与账户明细同源:空状态走已结束的灰,绝不能落进「正常」绿。
  const nodeColor = (status: string) => isRestrictedStatus(status) ? "var(--rd-danger)" : isUnknownStatus(status) ? "var(--rd-done)" : "var(--rd-ok)";
  const k = Math.min(c.nodes.length, 8);
  const drawn = c.nodes.slice(0, k);
  const over = Math.max(c.n - k, 0);
  const total = Math.max(k + (over > 0 ? 1 : 0), 1);
  const positions = new Map(drawn.map((node, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
    return [node[0], { x: cx + R * Math.cos(angle), y: cy + R * Math.sin(angle), angle }] as const;
  }));
  return (
    <Figure width={400} graphic={
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={`关联账户组 ${c.id} 关系图`}>
        <circle cx={cx} cy={cy} r={R} fill="none" stroke="var(--rd-line-strong)" strokeDasharray="3 6" />
        {c.edges.map((edge, index) => {
          const from = positions.get(edge[0]);
          const to = positions.get(edge[1]);
          if (!from || !to) return null;
          return <line key={`${gid}-edge-${index}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={edgeColor(edge[2])} strokeWidth={1.2 + edge[3] * 3} />;
        })}
        {Array.from({ length: total }, (_, i) => {
          const a = -Math.PI / 2 + (i * 2 * Math.PI) / total;
          const ux = Math.cos(a), uy = Math.sin(a);
          const x = cx + R * ux, y = cy + R * uy;
          const isOver = i >= k;
          if (isOver) {
            return (
              <g key={`${gid}-o`}>
                <circle cx={x} cy={y} r={13} fill="var(--rd-panel-inner)" stroke="var(--rd-line-strong)" strokeWidth={1.3} strokeDasharray="3 3" />
                <text className="rd-graph-label" x={x} y={y + 4} fontWeight={600} fill="var(--rd-text-3)" textAnchor="middle">{`+${over}`}</text>
                <text className="rd-graph-label" x={x} y={uy >= 0 ? y + 30 : y - 22} fill="var(--rd-text-3)" textAnchor="middle">未列出</text>
              </g>
            );
          }
          const nd = c.nodes[i];
          const col = nodeColor(nd?.[5] ?? "UNKNOWN");
          return (
            <g key={`${gid}-${nd?.[0] ?? i}`}>
              <circle cx={x} cy={y} r={13} fill="var(--rd-panel-inner)" stroke={col} strokeWidth={1.6} />
              <circle cx={x} cy={y} r={3} fill={col} />
              {nd?.[3] === "是" && <circle cx={x + 10} cy={y - 10} r={3.6} fill="var(--rd-warn)" stroke="var(--rd-panel)" strokeWidth={1.5} />}
              {/* 账号写全后比节点宽，左右两侧的字朝外排，不压连线。 */}
              {Math.abs(ux) > 0.35
                ? <text className="rd-graph-label" x={x + (ux > 0 ? 19 : -19)} y={y + 4} fill="var(--rd-text-2)" textAnchor={ux > 0 ? "start" : "end"}>{nd?.[0] ?? ""}</text>
                : <text className="rd-graph-label" x={x} y={uy >= 0 ? y + 31 : y - 23} fill="var(--rd-text-2)" textAnchor="middle">{nd?.[0] ?? ""}</text>}
            </g>
          );
        })}
        {!c.edges.length && <text className="rd-graph-label" x={cx} y={cy + 4} fill="var(--rd-text-3)" textAnchor="middle">暂无可展示关联边</text>}
      </svg>
    }>
      <ChartLegend items={[
        ...(c.edges.some((edge) => edge[2] === "device") ? [{ key: "device", label: "共享设备", slot: 3 as const }] : []),
        ...(c.edges.some((edge) => edge[2] === "payment") ? [{ key: "payment", label: "共享支付方式", slot: 2 as const }] : []),
        ...(c.edges.some((edge) => edge[2] !== "device" && edge[2] !== "payment") ? [{ key: "ip", label: "同 IP 或网段", slot: "other" as const }] : []),
        ...(drawn.some((node) => !isRestrictedStatus(node[5]) && !isUnknownStatus(node[5])) ? [{ key: "ok", label: "账户正常", tone: "ok" as const }] : []),
        ...(drawn.some((node) => isRestrictedStatus(node[5])) ? [{ key: "bad", label: "已冻结 / 封禁 / 受限", tone: "danger" as const }] : []),
        ...(drawn.some((node) => isUnknownStatus(node[5])) ? [{ key: "unknown", label: "状态未知", tone: "done" as const }] : []),
        ...(drawn.some((node) => node[3] === "是") ? [{ key: "gift", label: "领过新人礼", tone: "warn" as const }] : []),
        ...(over > 0 ? [{ key: "over", label: `+${over} 本图未画出的账户` }] : []),
      ]} />
    </Figure>
  );
}

/** 四类修改框共用的理由字段：理由规则和字数算法和确认框相同（OP-20～OP-22）。 */
function reasonProblem(reason: string, policy: ReasonPolicy, policyFailed: boolean) {
  if (!policy) return policyFailed ? "理由规则加载失败，暂时无法提交。请关闭弹窗后重试。" : "正在加载，稍候即可提交。";
  const length = visibleReasonLength(reason);
  if (length < policy.min) return `还差 ${policy.min - length} 字`;
  return length > policy.max ? `超过 ${length - policy.max} 字` : undefined;
}

/** 修改框的外壳：错误留在框里，提交中全部锁定（OP-18、OP-33、OP-82）。说明进标题旁的提示图标，节奏和确认框共用层一样：
 *  字数写在框角，缺什么写在灰按钮的提示里，刚打开不报错，失焦或点过提交才在字段下用警告色写原因（DP-06）。 */
function DraftModal({ title, icon, effect, explain, wide, busy, reading, busyLabel = "保存中…", saveLabel, blocked, dirty, attempted, onAttempt, reasonLabel = "操作理由", reason, placeholder, policy, policyFailed, error, onReason, onReadLatest, onClose, onSave, children }: {
  title: string;
  /** 标题前的图标底和标题下的生效标签（VS-101、VS-106）。 */
  icon?: LucideIcon;
  effect?: ReactNode;
  explain?: readonly ExplainRow[];
  wide?: boolean;
  busy: boolean;
  /** 正在加载最新。没读到之前旧版本不能再提交（OP-97）。 */
  reading?: boolean;
  busyLabel?: string;
  saveLabel: string;
  blocked?: string;
  /** 只靠点选的表单：改过就传 true，点空白不关。 */
  dirty?: boolean;
  attempted: boolean;
  onAttempt: () => void;
  reasonLabel?: string;
  reason: string;
  placeholder: string;
  policy: ReasonPolicy;
  policyFailed: boolean;
  error: { text: string; conflict: boolean } | null;
  onReason: (reason: string) => void;
  onReadLatest?: () => void;
  onClose: () => void;
  onSave: () => void;
  children: ReactNode;
}) {
  const [reasonLeft, setReasonLeft] = useState(false);
  const problem = reasonProblem(reason, policy, policyFailed);
  const length = visibleReasonLength(reason);
  const missing = error?.conflict ? (reading ? "正在加载最新" : "这项刚被别人改过，先加载最新") : [blocked, problem && `${reasonLabel}${problem}`].filter(Boolean).join("；");
  return (
    <Modal title={<>{title}{explain && <Explain label={`${title}的说明`} rows={explain} />}</>} icon={icon} sub={effect} wide={wide} busy={busy} dirty={dirty} onClose={onClose} footer={<>
      <Button disabled={busy} onClick={onClose}>取消</Button>
      <Button variant="primary" disabled={busy} disabledReason={busy ? undefined : missing || undefined} onBlockedClick={onAttempt} onClick={onSave}>{busy ? busyLabel : saveLabel}</Button>
    </>}>
      <div className="rd-stack">
        {error && <Notice tone={error.conflict ? "warn" : "danger"} action={error.conflict && onReadLatest ? <Button size="sm" disabled={busy} loading={reading} onClick={onReadLatest}>加载最新</Button> : undefined}>{error.text}</Notice>}
        {children}
        <Field label={reasonLabel} required hint={`至少 ${policy?.min ?? 8} 字`} error={policyFailed || attempted || reasonLeft ? problem : undefined}>
          {(control) => <Textarea {...control} rows={3} maxLength={200} disabled={busy} placeholder={placeholder} value={reason} count={`${length}/${policy?.max ?? 200}`} onChange={(event) => onReason(event.target.value)} onBlur={() => setReasonLeft(true)} />}
        </Field>
      </div>
    </Modal>
  );
}

function isValidCidr(value: string) {
  const match = value.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d|[12]\d|3[0-2])$/);
  return !!match && match.slice(1, 5).every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
}

function futureIsoDate(value: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isFinite(parsed.getTime()) && parsed > today;
}

export function K1MultiAccount({ ctx }: { ctx: KCtx }) {
  useSyncExternalStore(k1Recovery.subscribe, k1Recovery.getRevision, k1Recovery.getRevision);
  const reach = useReach();
  const ownerId = useAdminAuth((state) => state.session?.adminId);
  const paramDrafts = useTerminalDrafts<string>();
  const whitelistDrafts = useTerminalDrafts<Omit<WhitelistDraft, "reason">>();
  const auditLink = (target?: string) => `/platform/audit?domain=K${target ? `&object=${encodeURIComponent(target)}` : ""}`;
  const canReadAudit = reach("/platform/audit", "platform_a2_read");
  const retainEditableDraft = (record: K1PendingCommand) => {
    const owner = record.commandOwnerId;
    if (owner === undefined) return;
    if ((record.kind === "param" || record.kind === "release-param" || record.kind === "registration-param") && record.value !== undefined) {
      paramDrafts.remember(owner, record.fingerprint, record.value);
    } else if (record.kind === "whitelist-add" && record.note !== undefined && record.expireText !== undefined) {
      whitelistDrafts.remember(owner, "new", { cidr: record.target, note: record.note, expireText: record.expireText });
    }
  };
  const authorities = useAdminAuth((state) => state.session?.authorities ?? []);
  const operator = useAdminAuth((state) => state.session?.operator || state.session?.username || state.operator || "");
  const hasAuthority = (authority: string) => authorities.includes(authority);
  const canWrite = hasAuthority("risk_k1_write");
  const canFlag = hasAuthority("risk_k1_cluster_flag");
  const canFreeze = hasAuthority("risk_k1_cluster_freeze");
  const canRelease = hasAuthority("risk_k1_cluster_release");
  const canProposeRelease = canRelease && (hasAuthority("platform_a2_proposal_create") || hasAuthority("platform_a2_write"));
  const canClear = hasAuthority("risk_k1_cluster_cleared");
  const router = useRouter();
  const searchParams = useSearchParams();
  const focusClusterId = (searchParams?.get("focusClusterId") ?? "").trim();
  const tabIds = useTabIds();
  const [tab, setTab] = useState<K1Tab>(() => focusClusterId ? "accounts" : pick(searchParams?.get("tab"), K1_TABS, "accounts"));
  const [layer, setLayer] = useState<K1ClusterLayer>(() => pick(searchParams?.get("clusterLayer"), ["all", "ip", "device", "payment"], "all"));
  const [clusterStatus, setClusterStatusFilter] = useState<K1ClusterStatusFilter>(() => pick(searchParams?.get("clusterStatus"), ["all", "detected", "flagged", "frozen", "released", "cleared"], "all"));
  const [clusterSort, setClusterSort] = useState<K1ClusterSort>(() => pick(searchParams?.get("clusterSort"), ["strength_desc", "account_desc"], "strength_desc"));
  const [clusterPage, setClusterPage] = useState(() => positiveInt(searchParams?.get("page"), 1));
  const [clusterPageSize, setClusterPageSize] = useState(() => pageSizeOf(searchParams?.get("pageSize"), CLUSTER_PAGE_SIZE_OPTIONS));
  const [whitelistPage, setWhitelistPage] = useState(() => positiveInt(searchParams?.get("whitelistPageNum"), 1));
  const [whitelistPageSize, setWhitelistPageSize] = useState(() => pageSizeOf(searchParams?.get("whitelistPageSize"), WHITELIST_PAGE_SIZE_OPTIONS));
  const [selId, setSelId] = useState<string | null>(null);
  const [readAt, setReadAt] = useState("");
  const [earningsReadAt, setEarningsReadAt] = useState("");
  const [loadedKey, setLoadedKey] = useState("");
  const [savedPending, setPending] = useState<K1PendingCommand[]>([]);
  const operatorIdentity = useAdminAuth(state => state.session?.operatorIdentity);
  const pending = useMemo(() => savedPending.map(record => ({
    ...record,
    operatorIdentity: ownerId !== undefined && record.commandOwnerId === ownerId ? operatorIdentity : undefined,
  })), [savedPending, ownerId, operatorIdentity]);
  const [retrying, setRetrying] = useState("");
  const [checking, setChecking] = useState("");
  const [pendingNotes, setPendingNotes] = useState<Record<string, string>>({});
  const verifiedRelease = useVerifiedRelease(ctx.toast);
  const [draftError, setDraftError] = useState<{ text: string; conflict: boolean } | null>(null);
  const [reasonPolicy, setReasonPolicy] = useState<ReasonPolicy>(null);
  const [reasonPolicyFailed, setReasonPolicyFailed] = useState(false);
  const [weightDraft, setWeightDraft] = useState<WeightDraft | null>(null);
  const [paramDraft, setParamDraft] = useState<ParamDraft | null>(null);
  const [releaseDraft, setReleaseDraft] = useState<ParamDraft | null>(null);
  const [noteDraft, setNoteDraft] = useState<NoteDraft | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [protectedEntries, setProtectedEntries] = useState<K1ProtectedEntry[]>([]);
  const [protectedEntriesLoading, setProtectedEntriesLoading] = useState(true);
  const [protectedEntriesError, setProtectedEntriesError] = useState<string | null>(null);
  const customerFilter = useCustomerFilter("K1_PROTECTED_EARNINGS", "earningsCustomer");
  const customerParams = customerFilter.params;
  const earningsCustomerOn = customerFilter.mode !== "none";
  const protectedEntriesSeq = useRef(0);
  // 换了客户条件、新结果还没回来时，不把上一个条件的行和小计挂在新条件下。
  const [loadedEarningsKey, setLoadedEarningsKey] = useState<string | null>(null);
  const earningsStale = loadedEarningsKey !== earningsKeyOf(customerParams);
  const [unfilteredEntries, setUnfilteredEntries] = useState<K1ProtectedEntry[] | null>(null);
  // 点「人工放行」先读这笔的最新金额；没读到时留在这一行，不只给提示条（OP-82）。下次点放行时清掉。
  const [releaseReadFailure, setReleaseReadFailure] = useState<{ entryNo: string; text: string } | null>(null);
  const [whitelistDraft, setWhitelistDraft] = useState<WhitelistDraft | null>(null);
  const [readingLatest, setReadingLatest] = useState(false);
  const [draftSubmitting, setDraftSubmitting] = useState<"param" | "weight" | "whitelist" | "release" | "note" | null>(null);
  const draftSubmitLock = useRef(false);
  const releaseConfirmRevision = useRef(0);
  const [focusLookupState, setFocusLookupState] = useState<"idle" | "loading" | "positioning" | "found" | "not-found" | "error">("idle");
  const focusPageLoad = useRef(false);
  const overview = ctx.risk.multiAccount;
  const currentRisk = useRef({ overview, contentLoading: ctx.contentLoading, contentError: ctx.contentError, unfilteredEntries });
  currentRisk.current = { overview, contentLoading: ctx.contentLoading, contentError: ctx.contentError, unfilteredEntries };
  // Earlier pending records did not store a customer ID. A visible exact entry can supply it.
  const originalEntryUserId = (record: K1PendingExtra) => record.entryUserId
    ?? currentRisk.current.unfilteredEntries?.find(row => row.entryNo === record.target)?.userId;
  const readOriginalEntry = async (record: K1PendingExtra) => {
    const userId = originalEntryUserId(record);
    if (!userId) return undefined;
    const entries = await ctx.actions.fetchK1ProtectedEntries(userId);
    return entries.find(row => row.entryNo === record.target && row.userId === userId);
  };
  const retryReadProblem = (record: K1PendingExtra) => {
    const live = currentRisk.current;
    if (!live.overview || live.contentLoading || live.contentError) return "请先成功刷新多账户风险数据。";
    if ((record.kind === "cluster" || record.kind === "note") && !live.overview.clusters.records.some(row => row.id === record.target)) return "请先读到这组账户的当前数据。";
    if (record.kind === "param" && !live.overview.params.some(row => row.key === record.target)
      || record.kind === "release-param" && !live.overview.releaseParams.some(row => row.key === record.target)
      || record.kind === "whitelist-remove" && !live.overview.whitelist.records.some(row => row.cidr === record.target)) return "请先读到原操作对象的当前数据。";
    if (record.kind === "entry" && !originalEntryUserId(record))
      return "没有找到这笔收益，请点「刷新」核对是否已处理。";
  };

  const refreshProtectedEntries = useCallback(async () => {
    const seq = ++protectedEntriesSeq.current;
    if (!customerParams) {
      setProtectedEntries([]);
      setLoadedEarningsKey(earningsKeyOf(null));
      setProtectedEntriesLoading(false);
      setProtectedEntriesError(null);
      setEarningsReadAt("");
      return null;
    }
    const { userId, customer } = customerParams;
    const key = earningsKeyOf(customerParams);
    setProtectedEntriesLoading(true);
    if (!userId && !customer) setUnfilteredEntries(null);
    try {
      const entries = await ctx.actions.fetchK1ProtectedEntries(userId, customer);
      if (seq !== protectedEntriesSeq.current) return null;
      setProtectedEntries(entries);
      setLoadedEarningsKey(key);
      if (!userId && !customer) setUnfilteredEntries(entries);
      setProtectedEntriesError(null);
      setEarningsReadAt(businessClock(Date.now()));
      return entries;
    } catch (error) {
      if (seq === protectedEntriesSeq.current) {
        setProtectedEntries([]);
        setLoadedEarningsKey(key);
        setProtectedEntriesError(readFailureText(error));
      }
      return null;
    } finally {
      if (seq === protectedEntriesSeq.current) setProtectedEntriesLoading(false);
    }
  }, [ctx.actions, customerParams]);

  const refreshPendingEntries = useCallback(async () => {
    setUnfilteredEntries(null);
    try {
      const entries = await ctx.actions.fetchK1ProtectedEntries();
      setUnfilteredEntries(entries);
      return entries;
    } catch {
      return null;
    }
  }, [ctx.actions]);

  const hasEarningsFilter = !!(customerParams?.customer || customerParams?.userId);
  const currentEarnings = useRef({ refreshProtectedEntries, hasEarningsFilter });
  currentEarnings.current = { refreshProtectedEntries, hasEarningsFilter };
  const refreshReleaseResults = async () => {
    const current = currentEarnings.current;
    const [entries] = await Promise.all([
      current.refreshProtectedEntries(),
      current.hasEarningsFilter ? refreshPendingEntries() : null,
    ]);
    return entries;
  };
  useEffect(() => {
    if (hasEarningsFilter) void refreshPendingEntries();
  }, [hasEarningsFilter, refreshPendingEntries]);
  useEffect(() => {
    void refreshProtectedEntries();
    return () => { protectedEntriesSeq.current++; };
  }, [refreshProtectedEntries]);
  const stats = overview?.stats ?? {};
  const params = overview?.params ?? [];
  const freezeThresholdParam = params.find((param) => param.key === "clusterFreezeSuggestThreshold");
  const parsedFreezeSuggestThreshold = Number(freezeThresholdParam?.value);
  const freezeSuggestThreshold = Number.isFinite(parsedFreezeSuggestThreshold)
    && parsedFreezeSuggestThreshold >= 0
    && parsedFreezeSuggestThreshold <= 1
    ? parsedFreezeSuggestThreshold
    : Number.POSITIVE_INFINITY;
  const clusterPageData = overview?.clusters ?? EMPTY_CLUSTER_PAGE;
  const whitelistPageData = overview?.whitelist ?? EMPTY_WHITELIST_PAGE;
  const clusters = clusterPageData.records;
  const whitelist = whitelistPageData.records;
  const pageQuery = useMemo(() => ({
    clusterPageNum: clusterPage,
    clusterPageSize,
    clusterLayer: layer,
    clusterStatus,
    clusterSort,
    whitelistPageNum: whitelistPage,
    whitelistPageSize,
  }), [clusterPage, clusterPageSize, layer, clusterStatus, clusterSort, whitelistPage, whitelistPageSize]);
  const focusBlocksSelection = Boolean(focusClusterId) && focusLookupState !== "found";
  const focusSettled = focusLookupState === "not-found" || focusLookupState === "error";
  const queryKey = `${layer}|${clusterStatus}|${clusterSort}|${clusterPage}|${clusterPageSize}`;
  // 换了条件、新结果还没回来时，旧行不能再操作（ST-35）。
  const rowsStale = Boolean(overview) && loadedKey !== queryKey;
  const cur = focusBlocksSelection ? undefined : clusters.find((cluster) => cluster.id === selId) ?? clusters[0];
  const isHot = (c: K1Cluster) => c.strength >= freezeSuggestThreshold && c.status !== "frozen" && c.status !== "cleared" && c.status !== "released";

  const exitFocusMode = () => {
    focusPageLoad.current = false;
    const next = new URLSearchParams(searchParams?.toString() ?? "");
    next.delete("focusClusterId");
    next.delete("source");
    setFocusLookupState("idle");
    setSelId(null);
    router.replace(next.size ? `?${next.toString()}` : "?");
  };

  useEffect(() => {
    if (focusPageLoad.current) return;
    void ctx.reloadKRisk({ multiAccount: pageQuery }).catch(() => undefined);
  }, [ctx.reloadKRisk, pageQuery, focusSettled]);

  useEffect(() => {
    setSelId(null);
  }, [clusterPage, clusterPageSize, layer, clusterStatus, clusterSort]);

  // 页签、筛选、分页写进网址，刷新和复制链接都回到这里（ST-23）；来访参数不动。
  useEffect(() => {
    const url = new URL(window.location.href);
    const write = (name: string, value: string | number, fallback: string | number) => {
      if (value === fallback) url.searchParams.delete(name);
      else url.searchParams.set(name, String(value));
    };
    write("tab", tab, "accounts");
    write("clusterLayer", layer, "all");
    write("clusterStatus", clusterStatus, "all");
    write("clusterSort", clusterSort, "strength_desc");
    write("page", clusterPage, 1);
    write("pageSize", clusterPageSize, 5);
    write("whitelistPageNum", whitelistPage, 1);
    write("whitelistPageSize", whitelistPageSize, 5);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [tab, layer, clusterStatus, clusterSort, clusterPage, clusterPageSize, whitelistPage, whitelistPageSize]);

  useEffect(() => {
    if (!overview) return;
    setReadAt(businessClock(Date.now()));
    setLoadedKey(queryKey);
  }, [overview]);

  // 读取成功后，网址里的页码超出实际范围就校正，失败和加载中不动（ST-26）。
  useEffect(() => {
    if (!overview || ctx.contentLoading || ctx.contentError || focusClusterId || rowsStale) return;
    const lastCluster = Math.max(1, Math.ceil(overview.clusters.total / clusterPageSize));
    const lastWhitelist = Math.max(1, Math.ceil(overview.whitelist.total / whitelistPageSize));
    if (clusterPage > lastCluster) setClusterPage(lastCluster);
    if (whitelistPage > lastWhitelist) setWhitelistPage(lastWhitelist);
  }, [overview, ctx.contentLoading, ctx.contentError, focusClusterId, rowsStale, clusterPage, clusterPageSize, whitelistPage, whitelistPageSize]);

  useEffect(() => { setPending(pendingCommands.list()); }, []);

  const drafting = Boolean(paramDraft || releaseDraft || whitelistDraft || weightDraft || noteDraft);
  const touch = (field: string) => setTouched((current) => current[field] ? current : { ...current, [field]: true });
  /** 字段下的原因：失焦且填过，或点过提交，才写（OP-15）。 */
  const fieldError = (problem: string | undefined, filled: boolean, field: string) => touched.submit || (touched[field] && filled) ? problem : undefined;
  const draftAttempt = { attempted: Boolean(touched.submit), onAttempt: () => touch("submit"), reading: readingLatest };
  useEffect(() => {
    setTouched({});
    if (!drafting) return;
    let active = true;
    setReasonPolicy(null);
    setReasonPolicyFailed(false);
    void fetchA2ReasonPolicy().then((policy) => {
      if (active) setReasonPolicy({ min: policy.minChars, max: policy.maxChars });
    }).catch(() => {
      if (active) setReasonPolicyFailed(true);
    });
    return () => { active = false; };
  }, [drafting]);

  const locateCluster = async (id: string, active: () => boolean) => {
    const pageSize = 50;
    let page = 1;
    while (active()) {
      const result = await fetchK1MultiAccountOverview({
        clusterPageNum: page, clusterPageSize: pageSize, clusterLayer: "all", clusterStatus: "all", clusterSort,
        whitelistPageNum: 1, whitelistPageSize: 5,
      });
      const index = result.clusters.records.findIndex(cluster => cluster.id === id);
      if (index >= 0) return { index: (page - 1) * pageSize + index, cluster: result.clusters.records[index] };
      if (page * pageSize >= result.clusters.total) return null;
      page += 1;
    }
    return null;
  };
  useEffect(() => {
    if (!focusClusterId) {
      setFocusLookupState("idle");
      return;
    }
    let active = true;
    focusPageLoad.current = true;
    setFocusLookupState("loading");
    setTab("accounts");
    setLayer("all");
    setClusterStatusFilter("all");
    setSelId(null);
    void (async () => {
      for (let relocation = 0; active && relocation < MAX_FOCUS_RELOCATIONS; relocation += 1) {
        const found = await locateCluster(focusClusterId, () => active);
        if (!active) return;
        if (!found) {
          focusPageLoad.current = false;
          if (active) setFocusLookupState("not-found");
          return;
        }
        const targetPage = Math.floor(found.index / clusterPageSize) + 1;
        setFocusLookupState("positioning");
        setClusterPage(targetPage);
        const positioned = await ctx.reloadKRisk({
          multiAccount: {
            clusterPageNum: targetPage,
            clusterPageSize,
            clusterLayer: "all",
            clusterStatus: "all",
            clusterSort,
            whitelistPageNum: whitelistPage,
            whitelistPageSize,
          },
        });
        if (!active) return;
        const positionedIndex = positioned?.clusters.records.findIndex((cluster) => cluster.id === focusClusterId) ?? -1;
        if (positionedIndex >= 0) {
          setSelId(focusClusterId);
          setFocusLookupState("found");
          focusPageLoad.current = false;
          return;
        }
        setFocusLookupState("loading");
      }
      focusPageLoad.current = false;
      if (active) setFocusLookupState("error");
    })().catch(() => {
      focusPageLoad.current = false;
      if (active) setFocusLookupState("error");
    }).finally(() => {
      focusPageLoad.current = false;
    });
    return () => {
      active = false;
      focusPageLoad.current = false;
    };
  }, [clusterPageSize, clusterSort, ctx.reloadKRisk, focusClusterId, whitelistPage, whitelistPageSize]);

  const statKnown = (key: string) => stats[key] !== null && stats[key] !== undefined;
  const statText = (key: string) => statKnown(key) ? fmt(Number(stats[key])) : "—";
  const syncPending = () => setPending(pendingCommands.list());
  const reloadAfter = async (ok: string, failed: string) => {
    try {
      await ctx.reloadKRisk({ multiAccount: pageQuery });
      ctx.toast(ok, "success");
    } catch {
      ctx.toast(failed, "warn");
    }
  };

  /** K1 makers may read their own proposal without global A2 read permission. */
  const requireReleaseMaker = (record?: K1PendingCommand) => {
    const auth = useAdminAuth.getState(), session = auth.session;
    if (!auth.isAuthenticated || auth.logoutPending || !session
      || record && record.commandOrigin?.originalAdminId !== String(session.adminId)) throw new Error("ADMIN_AUTH_REQUIRED");
    if (!session.authorities.includes("risk_k1_cluster_release")
      || !session.authorities.some(code => code === "platform_a2_proposal_create" || code === "platform_a2_write")) throw new Error("K1_MAKER_FORBIDDEN");
    return session;
  };
  const retainApproval = ({ operatorIdentity: _displayOnly, ...record }: K1PendingCommand & { operatorIdentity?: typeof operatorIdentity }) => {
    pendingCommands.remember(record.fingerprint, record.commandKey, record);
    syncPending();
    if (!pendingCommands.isDurablyStored(record.fingerprint, record.commandKey)) throw new Error("浏览器存不下完整原请求，本次没有发送。请保留原记录并查询原操作。");
  };
  const queryClusterApproval = async (record: K1PendingCommand) => {
    const note = (message: string) => setPendingNotes(current => ({ ...current, [record.commandKey]: message }));
    const current = (pendingCommands.list().find(row => row.commandKey === record.commandKey) ?? record);
    if (current.clusterReceipt?.pendingTicketId) retainApproval({ ...current, clusterReceipt: {} });
    note("");
    const result = await k1Recovery.query(current, async saved => {
      const ticket = await fetchA2ProposalByKey(saved.commandKey, true, "a");
      if (!ticket) return { ticket, conclusion: saved.clusterReceipt || !saved.clusterProposal ? "unknown" : "not-found" } as const;
      if (!ticket.mine || ticket.obj !== saved.target || !saved.clusterAction || ticket.type !== "acct"
        || ticket.operationCode !== CLUSTER_OPS[saved.clusterAction].def().op
        || ticket.rawStatus !== ticket.status || (saved.clusterProposal && ticket.action !== saved.clusterProposal.action))
        throw new Error("查到的审批单和原操作对不上，原记录继续保留。");
      return { ticket, conclusion: ticket.status === "pending" ? "unknown" : ticket.status === "approved" ? "succeeded" : "not-executed" } as const;
    });
    if (!result) return;
    const { ticket } = result;
    if (!ticket) { note("暂未查到原审批单，原记录继续保留。"); return; }
    if (ticket.status === "pending") {
      if (current.clusterProposal) retainApproval({ ...current, clusterReceipt: { pendingTicketId: ticket.id } });
      note(`审批单 ${ticket.id} 等另一位超级管理员批准。`);
      return ticket;
    }
    if (current.clusterProposal) retainApproval({ ...current, clusterReceipt: {} });
    try {
      const latest = await ctx.reloadKRisk({ multiAccount: pageQuery });
      if (!latest) throw new Error("当前账户组列表读取失败");
      const exact = latest.clusters.records.find(cluster => cluster.id === current.target)
        ?? (await locateCluster(current.target, () => true))?.cluster;
      if (!exact) throw new Error(`当前数据里找不到原账户组 ${current.target}`);
    } catch (error) {
      const detail = displayAdminReadError(error);
      note(`审批单${PROPOSAL_STATUS[ticket.status]}；原账户组事实未读回：${detail}。请查询原操作重试。`);
      return ticket;
    }
    if (!k1Recovery.settleFromQuery(current, result.conclusion)) return ticket;
    syncPending();
    ctx.toast(`原审批单 ${ticket.id} ${PROPOSAL_STATUS[ticket.status]}，已刷新账户组。`, "success");
    return ticket;
  };
  const queryReleaseApproval = async (record: K1PendingCommand) => {
    const approval = record.approval!;
    // Failed/absent reads cannot keep a previous pending observation authoritative.
    if (approval.pendingTicketId) retainApproval({ ...record, approval: { ...approval, pendingTicketId: undefined } });
    setPendingNotes(current => ({ ...current, [record.fingerprint]: "" }));
    const result = await k1Recovery.query(record, async saved => {
      const ticket = await fetchA2ProposalByKey(saved.commandKey, true, "a");
      if (!ticket) return { ticket, conclusion: saved.approval?.acknowledged ? "unknown" : "not-found" } as const;
      checkK1ApprovalTicket(saved.approval!.request, ticket, saved.commandKey);
      return { ticket, conclusion: ticket.status === "pending" ? "unknown" : ticket.status === "approved" ? "succeeded" : "not-executed" } as const;
    });
    if (!result) return null;
    const { ticket } = result;
    if (!ticket) {
      setPendingNotes(current => ({ ...current, [record.fingerprint]: "暂未查到原审批单，原请求继续保留。" }));
      return null;
    }
    if (ticket.status === "pending") {
      retainApproval({ ...record, approval: { ...approval, acknowledged: true, pendingTicketId: ticket.id,
        ...(record.kind === "entry" ? { ticketBefore: ticket.before } : {}) } });
      ctx.toast("已提交审批，等另一位超级管理员批准。", "success");
      if (record.kind === "entry") {
        const latest = await readOriginalEntry(record).catch(() => null);
        const note = latest === null ? "收益列表没读到，刷新后核对这笔还在不在。"
          : !latest ? "这笔不在当前列表里，到操作记录与审批核对。" : "";
        if (note) setPendingNotes(current => ({ ...current, [record.fingerprint]: note }));
        return ticket;
      }
      // An unsuccessful checker attempt leaves the ticket pending. Read the current
      // version to expose changed rules; do not pretend that it rejected the ticket.
      try {
        const latest = (await ctx.reloadKRisk({ multiAccount: pageQuery }))?.releaseParams.find(param => param.key === record.target);
        if (!latest) setPendingNotes(current => ({ ...current, [record.fingerprint]: "最新规则没读到，刷新后核对。" }));
        else if (latest.version !== record.version) setPendingNotes(current => ({ ...current, [record.fingerprint]: "这项规则已被别人改过，原单批不了；撤回后重新提交。" }));
      } catch {
        setPendingNotes(current => ({ ...current, [record.fingerprint]: "最新规则没读到，刷新后核对。" }));
      }
    } else {
      if (k1Recovery.settleFromQuery(record, result.conclusion) && result.conclusion === "not-executed") retainEditableDraft(record);
      syncPending();
      if (record.kind === "entry") {
        const entries = await refreshReleaseResults();
        const outcome = ticket.status === "approved" ? "这笔收益已放行，能否提现还看账户组和其他提现条件。" : "这笔收益没有放行，可以重新提交。";
        ctx.toast(`原审批单${PROPOSAL_STATUS[ticket.status]}：${outcome}${entries ? "" : "收益列表没读到，请刷新核对。"}`, entries ? "success" : "warn");
      } else {
        const outcome = ticket.status === "approved" ? "新值已生效。" : "规则没有改，可以重新提交。";
        await reloadAfter(`原审批单${PROPOSAL_STATUS[ticket.status]}：${outcome}`, `原审批单${PROPOSAL_STATUS[ticket.status]}：${outcome}最新规则没读到，请刷新核对。`);
      }
    }
    return ticket;
  };

  /** Full proposal is journalled before POST. A retry always queries first and keeps the original key/body. */
  const sendReleaseApproval = async (extra: K1PendingExtra, recovering: boolean) => {
    requireReleaseMaker();
    const scope = `${extra.kind}|${extra.target}`;
    const retained = pendingCommands.list().find(record => record.fingerprint === scope);
    if (!recovering && retained) throw new Error("这一项有未结束的原操作，请先查询原操作。");
    if (recovering && !retained?.approval) throw new Error("原申请记录读不到，不能重发，请查询原操作。");
    if (!retained) {
      const key = createA2CommandKey(extra.approval!.request.command.op);
      pendingCommands.remember(scope, key, { ...extra, commandOrigin: fundCommandOrigin("POST", "/api/admin/platform/audit/operations", "risk_k1_read") });
      if (!pendingCommands.isDurablyStored(scope, key)) {
        pendingCommands.forget(scope, key);
        throw new Error("浏览器存不下这次操作，没有提交。换一个窗口再试。");
      }
    }
    const original = retained ?? pendingCommands.list().find(record => record.fingerprint === scope)!;
    syncPending();
    if (isRetryExpired(original) || original.approval!.acknowledged) throw new Error(isRetryExpired(original) ? EXPIRED_TEXT : "申请已建单，请查询原审批单。");
    requireReleaseMaker(original);
    let acknowledged = original;
    try {
      const ticket = await createA2OperationProposal(original.approval!.request, original.commandKey, true, true);
      checkK1ApprovalTicket(original.approval!.request, ticket, original.commandKey);
      acknowledged = { ...original, approval: { ...original.approval!, acknowledged: true, pendingTicketId: undefined,
        ...(original.kind === "entry" ? { ticketBefore: ticket.before } : {}) } };
      retainApproval(acknowledged);
    } catch (cause) {
      const error = cause as { status?: number; apiCode?: number; backendMessage?: string };
      const rejected = !(cause instanceof A2OutcomeUncertainError) && !(error.backendMessage ?? "").startsWith("IDEMPOTENCY_")
        && (recovering ? isExplicitRejection(cause) : isDeterministicRejection(error.status ?? 0, error.apiCode));
      if (rejected) {
        if (!recovering) pendingCommands.forget(original.fingerprint, original.commandKey);
        syncPending();
        if (original.kind === "entry" && (error.backendMessage === "K1_EARNINGS_RELEASE_STALE"
          || error.backendMessage === "K1_EARNINGS_RELEASE_ENTRY_NOT_PROTECTED")) await refreshProtectedEntries();
        throw cause;
      }
      ctx.toast("结果未知，不要重复操作。到页面上方查询原操作或按原操作重试。", "warn");
      return;
    }
    if (recovering) return;
    // The POST receipt may still say pending after approval. GET supplies the current state.
    try {
      if (!await queryReleaseApproval(acknowledged)) ctx.toast("申请已建单，审批状态暂未查到，请查询原审批单。", "warn");
    } catch (cause) {
      setPendingNotes(current => ({ ...current, [original.fingerprint]: `查询没有成功：${errorText(cause)} 记录继续保留。` }));
      ctx.toast("申请已建单，审批状态暂未查到，请查询原审批单。", "warn");
    }
  };

  /**
   * 写操作共用一条路：先把原操作存好再发（OP-92）。明确失败丢号并抛给框，框里写原因、留输入；结果未知保号，
   * 关框，转成页面上方的待确认条，确认前这个对象不能再操作（OP-93）。
   * 原号重试回放原业务回包；成功或明确拒绝解除，其余保留。
   */
  const sendCommand = async (extra: K1PendingExtra, send: (key: string) => Promise<unknown>, done: () => Promise<void>, recovering: boolean) => {
    const scope = `${extra.kind}|${extra.target}`;
    const retained = pendingCommands.get(scope);
    if (!!retained !== recovering) throw new Error(ORIGINAL_UNKNOWN_TEXT);
    const key = retained ?? newK1CommandKey();
    const original = pendingCommands.list().find(row => row.fingerprint === scope && row.commandKey === key);
    const base = "/api/admin/risk/multi-account/", target = encodeURIComponent(extra.target);
    const path = extra.kind === "cluster" ? "/api/admin/platform/audit/operations" : extra.kind === "note" ? `${base}clusters/${target}/review-note`
      : extra.kind === "param" ? `${base}params/${target}` : extra.kind === "registration-param" ? `${base}registration-params`
        : extra.kind === "release-param" ? `${base}release-params/${target}` : extra.kind === "entry" ? `${base}releases/${target}/manual` : `${base}whitelist`;
    const method = ["cluster", "entry", "whitelist-add"].includes(extra.kind) ? "POST" : "PATCH";
    pendingCommands.remember(scope, key, { ...extra, commandOrigin: retained ? original?.commandOrigin : extra.kind === "registration-param" ? a3ParamCommandOrigin("K1") : fundCommandOrigin(method, path, "risk_k1_read") });
    if (!pendingCommands.isDurablyStored(scope, key)) {
      if (!recovering) pendingCommands.forget(scope, key);
      throw new Error("浏览器存不下这次操作，没有提交。换一个窗口再试。");
    }
    try {
      await send(key);
    } catch (cause) {
      const unknown = cause instanceof K1OutcomeUncertainError || cause instanceof A2OutcomeUncertainError;
      if (!unknown && !recovering) pendingCommands.forget(scope, key);
      syncPending();
      if (!unknown) throw cause;
      ctx.toast("结果未知，不要重复操作。到页面上方查询原操作或按原操作重试。", "warn");
      return;
    }
    if (extra.kind === "cluster") {
      const saved = pendingCommands.list().find(row => row.commandKey === key);
      if (!saved) throw new Error("原申请记录读不到，请到操作记录核对。");
      const acknowledged = { ...saved, clusterReceipt: {} };
      retainApproval(acknowledged);
      if (!recovering) {
        try { await queryClusterApproval(acknowledged); }
        catch (error) { setPendingNotes(current => ({ ...current, [key]: `查询没有成功：${errorText(error)} 记录继续保留。` })); }
        finally { syncPending(); }
      }
      return;
    }
    pendingCommands.forget(scope, key);
    syncPending();
    await done();
  };

  /** 按记录内容发出。首次提交和按原操作重试都走这里，重试不接受新输入（OP-94）。 */
  const runRecord = (record: K1PendingExtra, recovering = false) => {
    const readProblem = recovering ? retryReadProblem(record) : undefined;
    if (readProblem) throw new Error(readProblem);
    if (record.approval) return sendReleaseApproval(record, recovering);
    const { target, reason } = record;
    const name = record.name ?? target;
    const sendOriginal = (send: (key: string) => Promise<unknown>, done: () => Promise<void>) => sendCommand(record, send, done, recovering);
    switch (record.kind) {
      case "cluster": {
        const proposal = record.clusterProposal;
        if (!proposal) throw new Error("原申请记录读不到，不能重发，请查询原操作。");
        return sendOriginal(async key => {
          const ticket = await createA2OperationProposal(proposal, key, "proposal");
          if (!ticket.mine || ticket.obj !== proposal.obj || ticket.operationCode !== proposal.command.op) throw new A2OutcomeUncertainError("审批单和原操作对不上。", key);
        }, () => reloadAfter("已提交审批，等另一位超级管理员批准。到「操作记录与审批」看进度。", "已提交审批，但页面刷新失败；请重新加载核对待审批状态。"));
      }
      case "note":
        return sendOriginal((key) => ctx.actions.updateK1ClusterReviewNote(target, record.version!, reason, key, record.operator),
          () => reloadAfter(`${target} 复审备注已保存`, `${target} 复审备注已保存，但页面刷新失败；请点「重试」核对`));
      case "param":
        return sendOriginal((key) => ctx.actions.updateK1Param(target, record.value!, reason, key, record.operator),
          () => reloadAfter(`${name}已更新为 ${record.value}`, `${name}已保存，但暂时无法加载最新数据；请刷新本页核对`));
      case "registration-param":
        return sendOriginal((key) => updateK1RegistrationParam({ key: target, value: record.expectedValue! }, record.value!, reason, key, record.operator),
          () => reloadAfter(`${name}已更新`, `${name}已保存，但暂时读不到最新值；请刷新本页核对`));
      case "release-param": {
        const effect = target === "duplicateAccountPendingFrom" ? "后续新增收益按新审核起点处理"
          : target === "duplicateAccountFreezeFrom" ? "后续新增收益和当前提现资格按新锁定起点判断"
            : "当前仅人工放行，不影响收益和提现";
        return sendOriginal((key) => ctx.actions.updateK1ReleaseParam(target, record.value!, record.version!, reason, key, record.operator),
          () => reloadAfter(`${name}已保存，${effect}`, `${name}已保存，但暂时无法加载最新数据；请刷新本页核对`));
      }
      case "entry":
        return sendOriginal((key) => ctx.actions.manualReleaseK1Entry(target, reason, key, record.operator), async () => {
          await refreshReleaseResults();
          ctx.toast(`${target} 已放行。能否提现还看账户组和其他提现条件。`, "success");
        }).catch(async (cause) => {
          if (cause instanceof K1RequestError && (cause.reasonCode === "K1_EARNINGS_RELEASE_STALE"
            || cause.reasonCode === "K1_EARNINGS_RELEASE_ENTRY_NOT_PROTECTED")) await refreshProtectedEntries();
          // Re-read only. The existing confirmation keeps the reason and shows the refusal.
          throw cause;
        });
      case "whitelist-add":
        return sendOriginal((key) => ctx.actions.upsertK1Whitelist(target, record.note!, reason, record.expireText!, key, record.operator),
          () => reloadAfter("已加入允许名单", "已加入允许名单，但页面刷新失败；请点「重试」核对"));
      case "whitelist-remove":
        return sendOriginal((key) => ctx.actions.disableK1Whitelist(target, reason, key, record.operator),
          () => reloadAfter("已从允许名单移除", "已从允许名单移除，但页面刷新失败；请点「重试」核对"));
    }
  };

  /** 按原操作重试：同命令号、同内容、同理由。成功或明确拒绝解除，其余继续保留。 */
  const retryPending = async (record: K1PendingCommand) => {
    const blocked = retryBlocked(record);
    if (blocked) return;
    const noteKey = record.kind === "cluster" ? record.commandKey : record.fingerprint;
    setRetrying(record.fingerprint);
    setPendingNotes(current => ({ ...current, [noteKey]: "" }));
    try {
      if (record.kind === "entry" && !await readOriginalEntry(record)) throw new Error("没有找到这笔收益，请点「刷新」核对是否已处理。");
      await k1Recovery.replay(record, original => runRecord(original, true));
      const saved = pendingCommands.list().find(row => row.commandKey === record.commandKey);
      if (saved?.approval?.acknowledged) await queryReleaseApproval(saved);
      if (saved?.clusterReceipt) {
        try { await queryClusterApproval(saved); }
        catch (error) { setPendingNotes(current => ({ ...current, [noteKey]: `查询没有成功：${errorText(error)} 记录继续保留。` })); }
      }
    } catch (cause) {
      setPendingNotes(current => ({ ...current, [noteKey]: `重试没有完成：${errorText(cause)} 原请求继续保留。` }));
    } finally { syncPending(); setRetrying(""); }
  };

  const canQueryProposal = hasAuthority("risk_k1_read") && (canReadOwnRecoveryProposal(authorities) || canProposeRelease);
  const retryBlocked = (record: K1PendingCommand) => {
    const state = k1Recovery.state(record);
    if (state.replayRejection) return RETRY_REJECTED_TEXT;
    if (state.expired) return EXPIRED_TEXT;
    if (state.replayBlock === "readback-only") return "原操作只能查询核对。";
    if (record.clusterReceipt) return "审批单已建，请查询当前进度。";
    const readProblem = retryReadProblem(record);
    if (readProblem) return readProblem;
    if (!k1CanReplay(record)) return "这个账号没有这项权限，不能重试，请有权限的同事核对。";
    return state.replayBlock ? "先查询原操作，明确查不到才能按原操作重试。" : undefined;
  };

  const [investigationResults, setInvestigationResults] = useState<Record<string, FundInvestigationOutcome>>({});
  const [closing, setClosing] = useState<K1PendingCommand | null>(null);
  const [settled, setSettled] = useState<FundSettled[]>([]);
  const checkInvestigation = async (record: K1PendingCommand, evidence?: FundCommandEvidence) => {
    setChecking(record.fingerprint);
    try {
      const result = await k1Recovery.query(record, async saved => {
        const receipt = saved.kind === "registration-param" ? (await queryA3ParamCommand(saved, "K1", String(useAdminAuth.getState().session?.adminId), saved.target, evidence)).receipt
          : await checkFundCommand(saved, evidence);
        if (fundCommandSettled(receipt)) return { receipt, conclusion: receipt?.originalStatus === "CONFIRMED_NOT_EXECUTED" ? "not-executed"
          : receipt?.originalStatus === "CONFIRMED_REJECTED" ? "rejected" : "succeeded" } as const;
        const scope = !receipt && !evidence && !saved.approval ? k1ReceiptScope(saved) : undefined;
        const status = scope ? await fetchDirectCommandReceipt(scope, saved.commandKey, saved.commandOwnerId!) : undefined;
        return { receipt, conclusion: status === "NOT_FOUND" ? "not-found" : "unknown" } as const;
      });
      if (!result) return null;
      const { receipt } = result;
      setInvestigationResults(current => ({ ...current, [record.commandKey]: { receipt } }));
      if (fundCommandSettled(receipt)) {
        if (record.kind === "cluster" && record.clusterProposal && fundCommandResult(receipt) === "SUCCEEDED") {
          const acknowledged = { ...record, clusterReceipt: {} };
          retainApproval(acknowledged);
          await queryClusterApproval(acknowledged);
          return receipt;
        }
        if (record.approval && fundCommandResult(receipt) === "SUCCEEDED") {
          // A2_COMMAND success proves creation, not approval or business execution.
          const acknowledged = { ...record, approval: { ...record.approval, acknowledged: true } };
          retainApproval(acknowledged);
          await queryReleaseApproval(acknowledged);
          return receipt;
        }
        if (k1Recovery.settleFromQuery(record, result.conclusion)
          && (result.conclusion === "not-executed" || result.conclusion === "rejected")) retainEditableDraft(record);
        setSettled(current => [...current.filter(item => item.key !== record.commandKey), { key: record.commandKey, label: record.label, status: receipt!.originalStatus, proposal: !!record.approval || record.kind === "cluster" }]);
        syncPending();
        await Promise.all([ctx.reloadKRisk({ multiAccount: pageQuery }), refreshProtectedEntries()]);
      } else if (record.kind === "registration-param") {
        await ctx.reloadKRisk({ multiAccount: pageQuery });
      }
      return receipt;
    } catch (cause) {
      const error = displayAdminError(cause);
      // 结案失败由结案框自己说，不覆盖这一行上次查询的结果。
      if (!evidence) setInvestigationResults(current => ({ ...current, [record.commandKey]: { error } }));
      throw cause;
    } finally { setChecking(""); }
  };
  const checkPending = async (record: K1PendingCommand) => {
    if (record.approval) {
      setChecking(record.fingerprint);
      try { await queryReleaseApproval(record); }
      catch (cause) { setPendingNotes(current => ({ ...current, [record.fingerprint]: `查询没有成功：${errorText(cause)} 记录继续保留。` })); }
      finally { setChecking(""); }
      return;
    }
    if (record.kind !== "cluster" || !canQueryProposal) return checkInvestigation(record).catch(() => undefined);
    setChecking(record.fingerprint);
    try {
      await queryClusterApproval(record);
    } catch (cause) {
      setPendingNotes(current => ({ ...current, [record.commandKey]: `查询没有成功：${errorText(cause)} 记录继续保留。` }));
    } finally { setChecking(""); }
  };
  const lookupPending = checkPending;

  const pendingBlocks = new Set(pending.map((record) => `${PENDING_GROUP[record.kind]}:${record.target}`));
  const entryApprovalDisplay = (record: K1PendingCommand) => {
    const approval = record.approval;
    if (approval?.acknowledged) {
      const snapshot = approval.ticketBefore && parseK1ReleaseTicketBefore(approval.ticketBefore);
      return snapshot && snapshot.entryNo === record.target ? { amount: snapshot.net, asset: snapshot.asset, sourceType: snapshot.source } : undefined;
    }
    return approval?.observedEntry;
  };
  const entryAmountText = (amount: { amount: string | number; asset: string } | undefined) =>
    typeof amount?.amount === "string" ? `${exactAmountText(amount.amount)} ${nexGridBrandText(amount.asset)}` : undefined;
  /** 已建单、审批单上的净额和运营确认时的不一样时，返回确认时的数，两个并排写，不判断能不能批。 */
  const confirmedDiffers = (record: K1PendingCommand) => {
    const ticket = record.approval?.acknowledged ? entryAmountText(entryApprovalDisplay(record)) : undefined;
    const confirmed = entryAmountText(record.approval?.observedEntry);
    return ticket && confirmed && ticket !== confirmed ? confirmed : undefined;
  };
  /** 两类资金审批在恢复区和解除框里的名字：写申请了什么，不写内部的参数键。 */
  const approvalTitle = (record: K1PendingCommand) => {
    const approval = record.approval;
    if (!approval) return record.label;
    if (record.kind === "entry") {
      const amount = entryAmountText(entryApprovalDisplay(record));
      return amount ? `人工放行 ${amount}` : record.label;
    }
    return `放宽${record.target === "duplicateAccountFreezeFrom" ? "锁定起点" : "审核起点"}到 ${record.value} 个账户`;
  };
  /** 列表行上的原操作标记：待审批写申请了什么、谁什么时候提交；其余只给标签，处理在页面上方。 */
  const pendingMark = (kind: "release-param" | "entry", target: string, change?: string) => {
    const record = pending.find(item => item.kind === kind && item.target === target);
    if (!record) return undefined;
    if (!record.approval?.pendingTicketId) return record.approval?.acknowledged
      ? <StatusTag tone="neutral" icon={Clock3} explain="审批单已建，进度没查到；到页面上方查询原审批单。">已建单</StatusTag>
      : <StatusTag tone="warn" explain="这次提交的结果还没确认，先到页面上方查询原操作。">结果未知</StatusTag>;
    return <>
      <StatusTag tone="warn" icon={Clock3} explain={kind === "entry" ? PENDING_ENTRY_TIP : PENDING_PARAM_TIP}>待审批</StatusTag>{change && ` ${change}`}
      <span className="rd-approval-meta"><AdminIdentityInline identity={record.operatorIdentity} fallback={record.operator} /> · <ListTime value={record.createdAt} /> 提交</span>
    </>;
  };
  const retainedEvidence = commandEvidence.list();
  const legacyProposals = cur ? Object.entries(LEGACY_CLUSTER_RECEIPTS).flatMap(([action, [code, title]]) => {
    const prefix = `cluster-${action}:${cur.id}:`;
    return retainedEvidence.filter((record) => record.fingerprint.startsWith(prefix) && /^\d+$/.test(record.fingerprint.slice(prefix.length)))
      .map((record) => ({ ...record, code, title }));
  }) : [];
  const recoverLegacyProposal = async () => {
    if (!cur) return;
    setChecking(cur.id);
    try {
      for (const record of legacyProposals) {
        const receipt = await fetchA2ProposalByKey(record.commandKey);
        if (!receipt?.mine || receipt.obj !== cur.id || receipt.action !== `${record.title} · ${cur.id}`
            || (receipt.operationCode && receipt.operationCode !== record.code)) continue;
        commandEvidence.forget(record.fingerprint, record.commandKey);
        syncPending();
        await reloadAfter(`已找回原审批单 ${receipt.id}`, `已找回原审批单 ${receipt.id}，但页面刷新失败；请重新加载核对。`);
        return;
      }
      ctx.toast("暂未找到原审批单，请稍后再查询原操作。", "warn");
    } catch (cause) {
      ctx.toast(errorText(cause), "error");
    } finally {
      setChecking("");
    }
  };
  /** 现在不能动的原因，写给人看（OP-126）。依赖最新数据的动作在读取时也等一下（ST-32）。 */
  const blockedBy = (group: string, target: string, loading = ctx.contentLoading) =>
    group === "cluster" && clusters.some((cluster) => cluster.id === target && cluster.pendingApproval) ? "这组已有待审批操作，审批结束后才能再次处理"
      : group === "cluster" && retainedEvidence.some((record) => Object.keys(LEGACY_CLUSTER_RECEIPTS).some((action) => record.fingerprint.startsWith(`cluster-${action}:${target}:`))) ? "有结果未知的原操作，先在账户组详情找回提交结果"
        : pending.some(record => (record.approval?.pendingTicketId || record.clusterReceipt?.pendingTicketId) && `${PENDING_GROUP[record.kind]}:${record.target}` === `${group}:${target}`) ? group === "entry" ? "这笔已提交审批，审批结束前不能再提交" : "这项已提交审批，审批结束前不能再改"
          : pendingBlocks.has(`${group}:${target}`) ? "有结果未知的操作，先到页面上方处理" : loading ? "正在加载最新数据" : undefined;

  /** 已冻结组里账户是冻结状态是应该的，不算异常。 */
  const expectedFrozen = (c: K1Cluster, n: K1Cluster["nodes"][number]) => c.status === "frozen" && /FROZEN/i.test(n[5]);
  const accountIssues = (c: K1Cluster) => c.nodes.filter((n) => (isRestrictedStatus(n[5]) || isUnknownStatus(n[5])) && !expectedFrozen(c, n));

  const clusterFacts = (c: K1Cluster, { scope, changed, accounts, restores, money, coverage }: { scope?: string; changed?: string; accounts?: ReactNode; restores?: boolean; money?: ReactNode; coverage?: boolean } = {}) => {
    // 解除只恢复因这组冻结的账户，封禁、受限的不动（restoreUsersFrozenBySource）。
    const nodes = scope ? c.nodes : accountIssues(c);
    const missing = c.n - c.nodes.length;
    return (
      <div className="rd-stack">
        <Facts>
          {scope && <Fact k="涉及" lead unit="个账户">{c.n}</Fact>}
          {coverage && <Fact k="覆盖率门槛" tone="warn">{DISPOSITION_COVERAGE_GATE}</Fact>}
          <Fact k="账户组">{c.id}</Fact>
          {changed && <Fact k="别人改了">{changed}</Fact>}
          <Fact k="依据">{c.layerLabel} · {c.key} · 关联程度 {c.strength.toFixed(2)}</Fact>
          <Fact k="当前状态">{CLUSTER_ST[c.status][0]}</Fact>
          {!scope && <Fact k="涉及">{c.n} 个账户</Fact>}
          {accounts && <Fact k="账户冻结">{accounts}</Fact>}
          {money && <Fact k="资金影响" tone="warn">{money}</Fact>}
        </Facts>
        {nodes.length > 0 && <Fold inset title={scope ? "账户清单" : "账户状态异常"} summary={`${nodes.length} 个账户`}>
          <RecordList label={scope ? "本次涉及的账户" : "状态异常的账户"} records={nodes.map((node) => ({
            id: node[0], value: node[0],
            status: <StatusTag tone={isRestrictedStatus(node[5]) ? "danger" : isUnknownStatus(node[5]) ? "warn" : "ok"}>{accountStatusLabel(node[5])}</StatusTag>,
            object: restores && isRestrictedStatus(node[5]) && !expectedFrozen(c, node) ? "不会恢复：不是因这组冻结的账户"
              : isUnknownStatus(node[5]) ? "账户状态未知，需核对" : undefined,
          }))} />
        </Fold>}
        {scope && missing > 0 && <p className="rd-note">已读到 {c.nodes.length} 个，还有 {missing} 个读不到，批准后也会一起{scope}。</p>}
      </div>
    );
  };

  const clusterRecord = (c: K1Cluster, clusterAction: K1ClusterAction, label: string, reason: string): K1PendingExtra => {
    const op = CLUSTER_OPS[clusterAction], def = op.def();
    return { kind: "cluster", target: c.id, label, operator, reason, clusterAction, clusterStatus: c.status, version: c.version,
      clusterProposal: { action: label, obj: c.id, beforeValue: c.status, afterValue: op.after, operator,
        operatorRole: roleLabel(useAdminAuth.getState().session?.role ?? ""), type: "acct", amplifies: op.amplifies, sos: false, roleGate: def.gateLabel, reason,
        sourceDomain: "K1", command: def.buildCommand({ clusterId: c.id, expectedVersion: c.version }), target: def.buildTarget({ clusterId: c.id }) } };
  };

  /** 四种处置的确认框内容，changed 是读取最新后别人改了什么。 */
  const clusterConfirm = (action: K1ClusterAction, c: K1Cluster, changed?: string): Omit<ActionConfirmReq, "run"> & { label: string } => {
    const permissions = { flag: "标记可疑账户组", freeze: "冻结关联账户", release: "解除误判", clear: "判定为正常" };
    const common = { effect: APPROVAL_EFFECT, confirmLabel: "提交审批", reasonPlaceholder: RISK_REASON_PLACEHOLDER, reasonMax: 200,
      permissionDeniedDetail: missingPermissionText(permissions[action], "发起审批") };
    if (action === "flag") {
      const label = `标记可疑账户组 · ${c.id}`;
      return { ...common, label, action: label, title: "标记可疑账户组", briefKind: "judgment",
        detail: "",
        statedBrief: { impact: "批准后这组变成可疑，账户不冻结，提现限制和新增收益的处理都不变。", check: "确认对象、证据和结论，理由写清依据或工单号。" },
        facts: clusterFacts(c, { changed }) };
    }
    if (action === "freeze") {
      const label = `批量冻结关联账户 · ${c.id}`;
      const missing = c.n - c.nodes.length;
      return { ...common, label, action: label, title: "冻结关联账户", briefKind: "security",
        detail: "",
        statedBrief: {
          impact: "批准后这组里状态正常的账户全部冻结，退出登录，待处理的提现暂停。",
          check: missing > 0 ? `这里读不到其中 ${missing} 个账户，核对不全。核对已读到的账户和证据，理由写清依据或工单号。` : "核对账户清单和证据，理由写清依据或工单号。",
        },
        facts: clusterFacts(c, { changed, scope: "冻结" }) };
    }
    if (action === "release") {
      const label = `解除误判 · ${c.id}`;
      const frozen = c.status === "frozen";
      return { ...common, label, action: label, title: "解除误判", briefKind: "funds",
        effect: K1_DISPOSITION_EFFECT,
        detail: "",
        statedBrief: {
          impact: `批准后${frozen ? "解除因这组冻结的账户，" : ""}这组不再按风险状态限制提现和新增收益，改按同组账号数判断。`,
          check: "核对账户、证据和触发的风险规则。",
        },
        facts: clusterFacts(c, { changed, scope: frozen ? "解除冻结" : "解除限制", money: "可提现的钱可能变多", coverage: true, restores: frozen,
          accounts: frozen ? "恢复这些账户因此暂停的提现。因别的原因冻结的不动。" : undefined }) };
    }
    const label = `判定为正常 · ${c.id}`;
    return { ...common, label, action: label, title: "判定为正常", briefKind: "judgment",
      effect: K1_DISPOSITION_EFFECT,
      detail: "",
      statedBrief: { impact: "批准后这组不再算监控中，提现和新增收益改按同组账号数判断。", check: "核对账户和证据。" },
      facts: clusterFacts(c, { changed, money: "可提现的钱可能变多", coverage: true }) };
  };

  const clusterChange = (before: K1Cluster, latest: K1Cluster) => [
    before.status !== latest.status ? `状态 ${CLUSTER_ST[before.status][0]} → ${CLUSTER_ST[latest.status][0]}` : "",
    (before.reviewNote ?? "") !== (latest.reviewNote ?? "") ? `复审备注改成「${latest.reviewNote ?? ""}」` : "",
  ].filter(Boolean).join("，") || "内容有更新，下面已是最新";

  const noLongerAllowed = (latest: K1Cluster | undefined) =>
    latest ? `这组现在是「${CLUSTER_ST[latest.status][0]}」，这项操作不能再做。关掉这个框，按最新状态处理。` : "这组已不在当前列表里。关掉这个框，刷新后再处理。";

  /** 处置的确认框。版本冲突时框不关，写明别人改过；读最新后按最新内容重开，理由清空（OP-97）。 */
  const openClusterConfirm = (action: K1ClusterAction, c: K1Cluster, changed?: string, formKey = 0) => {
    const { label, ...req } = clusterConfirm(action, c, changed);
    const readLatest = async () => {
      const latest = (await ctx.reloadKRisk({ multiAccount: pageQuery }))?.clusters.records.find((cluster) => cluster.id === c.id);
      if (latest && CLUSTER_OPS[action].from.includes(latest.status)) openClusterConfirm(action, latest, clusterChange(c, latest), formKey + 1);
      else ctx.openActionConfirm({ ...(latest ? clusterConfirm(action, latest, clusterChange(c, latest)) : req), formKey, blockedReason: noLongerAllowed(latest), run: () => undefined });
    };
    ctx.openActionConfirm({ ...req, formKey,
      run: async (reason) => {
        try {
          await runRecord(clusterRecord(c, action, label, reason));
        } catch (cause) {
          if (isVersionConflict(cause)) ctx.openActionConfirm({ ...req, formKey, blockedReason: <ConflictBar message={CONFLICT_TEXT} onRead={readLatest} />, run: () => undefined });
          throw cause;
        }
      },
    });
  };

  const adjParam = (p: KRiskParam) => {
    setDraftError(null);
    const saved = paramDrafts.get(ownerId, `param|${p.key}`);
    if (p.key === "linkWeight") {
      setWeightDraft({ param: p, ...parseLinkWeight(saved ?? p.value), reason: "", bad: {} });
      return;
    }
    if (!PARAM_LIMITS[p.key]) {
      ctx.toast(`这个参数不能在这里修改`, "warn");
      return;
    }
    setParamDraft({ param: p, value: saved ?? "", reason: "" });
  };

  // 数值新值留空，选项类默认选当前值（OP-19）。
  const adjReleaseParam = (p: KRiskParam) => {
    setDraftError(null);
    setReleaseDraft({ param: p, value: paramDrafts.get(ownerId, `release-param|${p.key}`) ?? (K1_RELEASE_PARAM_LIMITS[p.key] ? "" : p.value), reason: "" });
  };

  const releaseProtectedEntry = async (selected: K1ProtectedEntry, approvalRequired = false, initialReason?: string) => {
    const revision = ++releaseConfirmRevision.current;
    if (!approvalRequired) setReleaseReadFailure(null);
    let entries: K1ProtectedEntry[];
    try {
      entries = await ctx.actions.fetchK1ProtectedEntries(selected.userId);
    } catch (cause) {
      if (revision !== releaseConfirmRevision.current) return;
      // 没权限的照原样交给框和提示；其余读不到的，说清这次什么都没提交。
      if (approvalRequired) throw isPermissionDenied(cause) ? cause : new Error("没读到这笔的最新金额，还没提交审批。理由已保留，稍后再试。");
      if (isPermissionDenied(cause)) {
        announcePermissionDenied();
        setReleaseReadFailure({ entryNo: selected.entryNo, text: "这个账号现在没有读取这笔收益的权限，没有打开放行；请联系超级管理员开通。" });
      } else setReleaseReadFailure({ entryNo: selected.entryNo, text: `没读到这笔的最新金额，没有打开放行，可以再点「人工放行」重读 · ${readFailureText(cause)}` });
      return;
    }
    const latest = entries.find(row => row.entryNo === selected.entryNo && row.userId === selected.userId);
    // 列表跟着这次读到的改：这笔换成最新的，不在了就去掉，关框后列表和框里是同一个数。
    setProtectedEntries(current => current.flatMap(row => row.entryNo !== selected.entryNo ? [row] : latest ? [latest] : []));
    if (revision !== releaseConfirmRevision.current) return;
    if (!latest) {
      const gone = "这笔已不在待审核或锁定中，放行不了；列表已更新。";
      if (approvalRequired) throw new Error(gone);
      ctx.toast(gone, "warn");
      return;
    }
    const entry = latest;
    const before = netAmountText(selected), after = netAmountText(entry);
    const changed = before !== after || selected.asset !== entry.asset ? `${before} ${nexGridBrandText(selected.asset)}` : undefined;
    ctx.openActionConfirm({ briefKind: "funds",
      permissionDeniedDetail: approvalRequired ? missingPermissionText("人工放行收益", "发起审批") : missingPermissionText("人工放行收益"),
      formKey: revision,
      initialReason,
      action: `人工放行收益 · ${entry.entryNo}`,
      title: "人工放行收益",
      detail: "",
      amplifies: true,
      confirmTone: "danger",
      statedBrief: approvalRequired
        ? { impact: "这笔还没放行：提交审批，另一位超级管理员批准后才放行。", check: "核对用户、金额和来源。提交和批准时都检查兑付覆盖率。" }
        : { impact: "要另一位超级管理员批准后才放行；点「下一步」再提交审批。", check: "核对用户、金额和来源。提交和批准时都检查兑付覆盖率。" },
      coverageLead: "批准后这笔钱不再锁住",
      effect: <>{RELEASE_APPROVAL_EFFECT}<IrreversibleTag /></>,
      confirmLabel: approvalRequired ? "提交审批" : "下一步",
      blockedReason: approvalRequired && !canProposeRelease ? "这个账号没有发起这项审批的权限" : undefined,
      reasonPlaceholder: RISK_REASON_PLACEHOLDER,
      facts: (() => {
        const split = recoveredSplit(entry);
        const places = split ? Math.max(...[split.gross, split.recovered, entry.netAmount ?? entry.amount].map(decimalPlaces)) : undefined;
        const unit = nexGridBrandText(entry.asset);
        return <Facts>
        <Fact k="净额" lead tone="role-1" unit={unit}>{netAmountText(entry, places)}</Fact>
        {changed && <Fact k="刚才变过" tone="warn">之前显示 {changed}</Fact>}
        {split ? <>
          <Fact k="原金额" unit={unit}>{exactAmountText(split.gross, places)}</Fact>
          <Fact k="已追回" unit={unit}>{exactAmountText(split.recovered, places)}</Fact>
        </> : (entry.grossAmount === undefined || entry.recoveredAmount === undefined) && <Fact k="原金额和已追回">读不到，只有净额</Fact>}
        <Fact k="用户"><CustomerText row={entry} />{entry.userNo && reach(`/users/search/${entry.userId}`, "user_c1hub_read")
          && <> · <Link className="rd-link" href={`/users/search/${entry.userId}`}>到用户详情</Link></>}</Fact>
        <Fact k="来源">{sourceName(entry.sourceType)} <span data-mono>{entry.sourceRef}</span></Fact>
        <Fact k="收益记录"><span data-mono>{entry.entryNo}</span></Fact>
        <Fact k="账户组"><span data-mono>{entry.clusterId}</span></Fact>
        <Fact k="前后状态"><Change from={entry.bucket === "bonus_locked" ? "锁定奖励" : "审核中"} to="已放行" /></Fact>
        <Fact k="什么时候生效" tone="warn">另一位超级管理员批准后才放行；批准前这笔仍锁着</Fact>
        <Fact k="谁来批">另一位超级管理员，不能是提交人</Fact>
        <Fact k="提现">放行不解除账户组限制。账户组待判定、可疑、已冻结或人数达到锁定起点时仍不能提现。</Fact>
      </Facts>;
      })(),
      reasonMin: 8,
      reasonMax: 200,
      run: async (reason) => {
        const record: K1PendingExtra = { kind: "entry", target: entry.entryNo, entryUserId: entry.userId, label: `人工放行收益 · ${entry.entryNo}`, operator, reason };
        if (approvalRequired) {
          const actor = useAdminAuth.getState().session;
          record.approval = { request: k1EarningsReleaseProposal(entry.entryNo, reason, operator, roleLabel(actor?.role ?? "")),
            observedEntry: { amount: entry.netAmount ?? entry.amount, asset: entry.asset, sourceType: entry.sourceType, sourceRef: entry.sourceRef, bucket: entry.bucket } };
        }
        try { await runRecord(record); }
        catch (cause) {
          if (!approvalRequired && cause instanceof K1RequestError && cause.reasonCode === "K1_EARNINGS_RELEASE_APPROVAL_REQUIRED" && isExplicitRejection(cause)) {
            // Unknown direct results never reach this branch or create a proposal.
            await releaseProtectedEntry(entry, true, reason);
            return;
          }
          throw cause;
        }
      },
    });
  };

  const releaseParamDisplay = (p: KRiskParam): string => {
    if (p.key === "releaseMode") return RELEASE_MODE_LABELS[p.value] ?? p.value;
    return p.value;
  };

  /** 修改框提交：明确失败留在框里写原因，输入不动；成功或转成待确认才关（OP-34、OP-82、OP-97）。 */
  const submitDraft = async (kind: "param" | "weight" | "whitelist" | "release" | "note", record: K1PendingExtra, close: () => void) => {
    if (draftSubmitLock.current) return;
    draftSubmitLock.current = true;
    setDraftSubmitting(kind);
    setDraftError(null);
    try {
      await runRecord(record);
      if (kind === "whitelist") whitelistDrafts.forget(ownerId, "new");
      else paramDrafts.forget(ownerId, `${record.kind}|${record.target}`);
      close();
    } catch (error) {
      if (kind === "release" && !record.approval && error instanceof K1RequestError
        && error.reasonCode === "K1_RELEASE_PARAM_APPROVAL_REQUIRED" && isExplicitRejection(error)) {
        // No automatic proposal: keep the draft/reason and require a second confirmation.
        setReleaseDraft(current => current ? { ...current, approvalRequired: true } : current);
        return;
      }
      // 没权限再填也没用：提示、关框、重读权限（OP-81、OP-132）。
      if (isPermissionDenied(error)) {
        announcePermissionDenied(record.approval
          ? missingPermissionText("收益审核规则调整", "发起审批")
          : missingPermissionText(kind === "release" ? "收益审核规则调整" : "多账户风险排查操作"));
        close();
        return;
      }
      // 只有带版本号的写入才会被别人改过（附录 D）。
      const conflict = (kind === "release" || kind === "note") && isVersionConflict(error);
      setDraftError({ text: conflict ? CONFLICT_TEXT : confirmedK1FailureText(error), conflict });
    } finally {
      draftSubmitLock.current = false;
      setDraftSubmitting(null);
    }
  };

  const saveParamDraft = () => {
    if (!paramDraft) return;
    const name = riskParamName(paramDraft.param);
    void submitDraft("param", { kind: "param", target: paramDraft.param.key, label: `调整风险判断标准 · ${name}`, name, operator, reason: paramDraft.reason.trim(), value: paramDraft.value }, () => setParamDraft(null));
  };

  const saveWeightDraft = () => {
    if (!weightDraft) return;
    const name = riskParamName(weightDraft.param);
    void submitDraft("weight", { kind: "param", target: weightDraft.param.key, label: `调整关联权重 · ${name}`, name, operator, reason: weightDraft.reason.trim(), value: linkWeightValue(weightDraft) }, () => setWeightDraft(null));
  };

  const saveReleaseDraft = () => {
    if (!releaseDraft) return;
    const name = releaseParamName(releaseDraft.param);
    const record: K1PendingExtra = { kind: "release-param", target: releaseDraft.param.key, label: `调整收益审核规则 · ${name}`, name, operator, reason: releaseDraft.reason.trim(), value: releaseDraft.value, version: releaseDraft.param.version };
    if (releaseDraft.approvalRequired && isLooseningRelease(record.target, releaseDraft.param.value, record.value!)) {
      const actor = useAdminAuth.getState().session;
      record.approval = { request: k1ReleaseParamProposal(record.target, record.value!, record.version!, record.reason, record.operator, roleLabel(actor?.role ?? "")) };
    }
    void submitDraft("release", record, () => setReleaseDraft(null));
  };

  /** 别人改过：读最新值，保留新值和理由，在最新版本上重新核对。读到之前冲突一直留着，保存不可用。 */
  const readLatestReleaseParam = async () => {
    if (!releaseDraft) return;
    setReadingLatest(true);
    try {
      const latest = (await ctx.reloadKRisk({ multiAccount: pageQuery }))?.releaseParams.find((p) => p.key === releaseDraft.param.key);
      if (!latest) {
        setDraftError({ text: "加载最新失败，稍后再试。已填写的内容还在。", conflict: true });
        return;
      }
      setReleaseDraft((current) => current ? { ...current, param: latest } : current);
      setDraftError(null);
    } catch {
      setDraftError({ text: "加载最新失败，稍后再试。已填写的内容还在。", conflict: true });
    } finally {
      setReadingLatest(false);
    }
  };

  const saveNoteDraft = () => {
    if (!noteDraft) return;
    const { cluster } = noteDraft;
    void submitDraft("note", { kind: "note", target: cluster.id, label: `人工复审备注 · ${cluster.id}`, operator, reason: noteDraft.reason.trim(), version: cluster.version }, () => setNoteDraft(null));
  };

  /** 备注是自己写的内容，留着；其余换成最新，在最新版本上再保存（OP-97）。 */
  const readLatestNote = async () => {
    if (!noteDraft) return;
    setReadingLatest(true);
    try {
      const latest = (await ctx.reloadKRisk({ multiAccount: pageQuery }))?.clusters.records.find((cluster) => cluster.id === noteDraft.cluster.id);
      if (!latest) {
        setDraftError({ text: noLongerAllowed(latest), conflict: true });
        return;
      }
      setNoteDraft((current) => current ? { ...current, cluster: latest, changed: clusterChange(current.cluster, latest) } : current);
      setDraftError(null);
    } catch {
      setDraftError({ text: "加载最新失败，稍后再试。已填写的内容还在。", conflict: true });
    } finally {
      setReadingLatest(false);
    }
  };

  const saveWhitelistDraft = () => {
    if (!whitelistDraft) return;
    const cidr = whitelistDraft.cidr.trim();
    void submitDraft("whitelist", { kind: "whitelist-add", target: cidr, label: `添加 IP 允许名单 · ${cidr}`, operator, reason: whitelistDraft.reason.trim(), note: whitelistDraft.note.trim(), expireText: whitelistDraft.expireText }, () => setWhitelistDraft(null));
  };

  const addWl = () => {
    setDraftError(null);
    setWhitelistDraft({ ...(whitelistDrafts.get(ownerId, "new") ?? { cidr: "", note: "", expireText: "" }), reason: "" });
  };

  const rmWl = (cidr: string) => {
    ctx.openActionConfirm({ briefKind: "config",
      permissionDeniedDetail: missingPermissionText("多账户风险排查操作"),
      action: `移出允许名单 · ${cidr}`,
      title: "移出允许名单",
      facts: <Facts><Fact k="网段"><span data-mono="">{cidr}</span></Fact></Facts>,
      detail: "",
      statedBrief: { impact: "这个网段恢复按 IP 检测，下次检查可能重新成组：新组不能提现、新增收益锁定，账户不会自动冻结。移除不查覆盖率。", check: "确认网段和授权来源，理由写清工单号和处理依据。" },
      effect: IMMEDIATE_EFFECT,
      confirmLabel: "立即移除",
      reasonPlaceholder: "写清调整原因和依据",
      reasonMax: 200,
      run: (reason) => runRecord({ kind: "whitelist-remove", target: cidr, label: `移出允许名单 · ${cidr}`, operator, reason }),
    });
  };

  const overviewFailed = Boolean(ctx.contentError);
  const overviewReady = !overviewFailed && overview ? overview : null;
  /** 页头只写这个页签的数据时间（PG-16）。 */
  const shownReadAt = tab === "earnings" ? earningsReadAt : readAt;
  const pendingEntries = protectedEntries.filter((entry) => entry.bucket === "pending_review");
  const lockedEntries = protectedEntries.length - pendingEntries.length;
  const entriesAtLimit = protectedEntries.length >= PROTECTED_ENTRY_LIMIT;
  const anyWrite = canWrite || canFlag || canFreeze || canRelease || canClear;
  const filtered = layer !== "all" || clusterStatus !== "all" || clusterSort !== "strength_desc";
  const clearFilters = () => {
    setLayer("all");
    setClusterStatusFilter("all");
    setClusterSort("strength_desc");
    setClusterPage(1);
  };
  const sections: SectionNavItem[] = [
    { id: "risk", label: "风险判断标准" },
    { id: "registration", label: "注册防刷与新人礼" },
    { id: "earnings", label: "收益审核规则", alert: Boolean(overviewReady) && overviewReady?.releaseParams.length === 0 },
    { id: "whitelist", label: "IP 允许名单" },
  ];
  const nav = useSectionNav(sections, { ready: tab === "rules" && Boolean(overviewReady) });
  const reloadOverview = () => void ctx.reloadKRisk({ multiAccount: pageQuery }).catch(() => undefined);

  /** 一组现在能做的处置，放在选中区：并排时左表窄，行内放不下（DT-16）。止损的在前，放宽的在后。 */
  const clusterActions = (c: K1Cluster) => {
    const actions: { key: string; label: string; loosen: boolean; blocked?: string; run: () => void }[] = [];
    if (focusBlocksSelection) return actions;
    const blocked = blockedBy("cluster", c.id);
    if (c.status === "detected" && canFlag) actions.push({ key: "flag", label: "标记为可疑", loosen: false, blocked, run: () => openClusterConfirm("flag", c) });
    if (c.status === "flagged" && canFreeze) actions.push({ key: "freeze", label: "冻结关联账户", loosen: false, blocked, run: () => openClusterConfirm("freeze", c) });
    if (c.status === "detected" && canClear) actions.push({ key: "clear", label: "判定为正常", loosen: true, blocked, run: () => openClusterConfirm("clear", c) });
    if ((c.status === "frozen" || c.status === "flagged") && canRelease) actions.push({ key: "release", label: "解除误判", loosen: true, blocked, run: () => openClusterConfirm("release", c) });
    return actions;
  };

  const userRef = (code: string) => {
    const href = `/users/search/${encodeURIComponent(code)}`;
    return reach(href, "user_c1_read")
      ? <Link className="rd-link" href={`${href}?returnTo=${encodeURIComponent(`${window.location.pathname}${window.location.search}`)}`}>{code}</Link>
      : code;
  };

  // 结论只用接口的统计：监控中减去已冻结，就是待判定和可疑的组（DP-11）。
  const activeCount = Number(stats.activeClusters ?? 0);
  const frozenCount = Number(stats.frozenClusters ?? 0);
  const highCount = Number(stats.highClusters ?? 0);
  const openCount = activeCount - frozenCount;
  // 待审收益和账户组是两件事，但同一屏只留一条结论：收益写进结论第二行，按钮跟在结论右边（VS-23）。
  const earningsPendingCount = unfilteredEntries?.filter(entry => entry.bucket === "pending_review").length;
  const earningsTodo = earningsPendingCount ? ((unfilteredEntries?.length ?? 0) >= PROTECTED_ENTRY_LIMIT
    ? `已读到的 ${PROTECTED_ENTRY_LIMIT} 条里有 ${earningsPendingCount} 笔等人工审核，实际可能更多`
    : `${earningsPendingCount} 笔收益等人工审核`) : undefined;
  const earningsTip = <Explain label="待审核收益怎么处理" content="这些收益要人工放行，不会到期自动放行。" />;
  const earningsAction = <Button size="sm" onClick={() => setTab("earnings")}>{canRelease ? "去处理 →" : "去查看 →"}</Button>;
  const conclusionHint = (next?: string) => earningsTodo ? <>{next} {earningsTodo}{earningsTip}</> : next;
  const conclusionAction = earningsTodo ? earningsAction : undefined;
  const conclusion = !statKnown("activeClusters") || !statKnown("frozenClusters")
    ? <Conclusion state="unknown" hint={conclusionHint("统计没有读到，先看下面的列表。")} action={conclusionAction}>账户组数量暂时读不到</Conclusion>
    : openCount > 0
    ? <Conclusion state="warn" hint={conclusionHint("点下面一行看证据，再决定标记、冻结或判定为正常。")} action={conclusionAction}>有 <b>{openCount}</b> 组账户等判定{highCount > 0 ? `，${highCount} 组达到建议冻结的关联程度` : ""}</Conclusion>
    : frozenCount > 0
      ? <Conclusion state="neutral" hint={conclusionHint("已冻结的组核实是误判后可以解除。")} action={conclusionAction}>没有等判定的账户组，{frozenCount} 组已冻结</Conclusion>
      : earningsTodo
        ? <Conclusion state="neutral" hint={conclusionHint()} action={conclusionAction}>现在没有风险账户组</Conclusion>
        : <Conclusion state="ok" explain="这是系统检查的结果，不是读取失败。系统约每分钟检查一次，目前没有检出。结论只指账户组，不包括尚未接入的新人礼拦截数据。">现在没有待判定的风险账户组</Conclusion>;

  const overviewState = (
    overviewFailed
      ? <BlockState state="error" title={tab === "rules" ? "规则和名单读取失败" : "账户组读取失败"} detail={readFailureText(ctx.contentError)} onRetry={reloadOverview} retrying={ctx.contentLoading} />
      : <BlockState state="loading" title="多账户风险数据加载中" detail="请稍候" />
  );

  const selectedPanel = (c: K1Cluster) => {
    const [statusLabel, statusTone, statusExplain] = CLUSTER_ST[c.status];
    const hot = isHot(c);
    // 按结算顺序展示新增收益分流，解除误判或判定正常后仍须判断人数。
    const releaseValue = (key: string) => overview?.releaseParams.find((p) => p.key === key)?.value;
    const pendingFrom = releaseValue("duplicateAccountPendingFrom");
    const freezeFrom = releaseValue("duplicateAccountFreezeFrom");
    let impact: { label: string; tone: "danger" | "warn" | "ok" | "neutral"; desc: string } = { label: "尚未确认", tone: "neutral", desc: "收益审核规则暂时加载不出来，新增收益的处理方式尚未确认。" };
    if (["detected", "flagged", "frozen"].includes(c.status)) {
      impact = { label: "锁定奖励", tone: "danger", desc: `这组${statusLabel}：账户不能提现，新增收益直接记为锁定奖励。` };
    } else if (pendingFrom && freezeFrom) {
      impact = c.n >= Number(freezeFrom)
        ? { label: "锁定奖励", tone: "danger", desc: `同组 ${c.n} 个账号已达到收益锁定起点 ${freezeFrom}：这组账户不能提现，新增收益直接记为锁定奖励。` }
        : c.n >= Number(pendingFrom)
          ? { label: "须审核收益", tone: "warn", desc: `同组 ${c.n} 个账号已达到收益审核起点 ${pendingFrom}，新增收益须先人工审核。` }
          : { label: "可提现收益", tone: "ok", desc: "同组账号数未达到收益审核起点，新增收益记为可提现收益。" };
    }
    const ruleText = pendingFrom && freezeFrom
      ? `当前规则：账户组待判定、可疑、已冻结，或同组账号数达到 ${freezeFrom} 时，这组账户不能提现，新增收益锁定；其余情况下，账号数达到 ${pendingFrom} 时须审核，未达到时可提现。收益锁定与账户冻结是两种处理。`
      : "收益审核规则暂时加载不出来。";
    const restricted = c.nodes.filter((n) => isRestrictedStatus(n[5]) && !expectedFrozen(c, n)).length;
    const unknown = c.nodes.filter((n) => isUnknownStatus(n[5])).length;
    const shown = Math.min(c.nodes.length, 8);
    const hidden = Math.max(c.n - shown, 0);
    const openGifts = c.gifts.filter((g) => !giftHandled(g[2])).length;
    const issues = accountIssues(c);
    const missing = c.n - c.nodes.length;
    const actions = clusterActions(c);
    const primary = actions.find((action) => !action.loosen);
    const loosen = actions.find((action) => action.loosen);
    const rows: JudgmentRow[] = [
      {
        label: "关联程度",
        value: c.strength.toFixed(2),
        state: strengthTone(c.strength, freezeSuggestThreshold),
        reason: hot
          ? `达到建议冻结的关联程度 ${formatThreshold(freezeSuggestThreshold)}（0–1 分）。这只是建议，不会自动冻结。`
          : `建议冻结的关联程度 ${formatThreshold(freezeSuggestThreshold)}（0–1 分）`,
      },
      { label: "判读", value: c.note || "—" },
      {
        label: <Explain label="收益影响的规则" content={ruleText}>收益影响</Explain>,
        value: <span data-proof="k1-cluster-earning-impact">{impact.label}</span>,
        state: impact.tone,
        reason: impact.desc,
      },
    ];
    if (issues.length) rows.push({ label: "账户状态", value: [restricted && `${restricted} 个已受限`, unknown && `${unknown} 个未知`].filter(Boolean).join("，"), state: restricted ? "danger" : "warn", reason: "逐个账户的状态见账户明细。" });
    if (c.reviewNote) rows.push({ label: "复审备注", value: c.reviewNote });
    return (
      <Panel id={DETAIL_ID} title={`账户组 ${c.id}`} sub={`${c.layerLabel} · ${c.n} 个账户`} actions={<StatusTag tone={statusTone} explain={statusExplain}>{statusLabel}</StatusTag>}>
        <div className="rd-stack">
          {c.pendingApproval && <Notice tone="warn" title="这组已有待审批操作"><PendingClusterApproval approval={c.pendingApproval} />审批结束后才能再次处置或修改备注。</Notice>}
          {legacyProposals.length > 0 && <Notice tone="warn" title="原提交结果未知" action={canQueryProposal && <Button size="sm" loading={checking === c.id} onClick={() => void recoverLegacyProposal()}>找回提交结果</Button>}>这组账户的原提交结果仍待核对。状态变化不代表原操作已结束。{!canQueryProposal && "请有操作记录读取权限的同事核对。"}</Notice>}
          {(actions.length > 0 || canWrite) && (
            <Decision
              explain={actions.length > 0 ? "处置要提交审批，另一位超级管理员批准后才生效，批准前这组不变。" : undefined}
              others={<>
                {/* 「判定为正常」「解除误判」是判断不是止损，用次按钮：红描边只给不可撤销或直接动钱的入口（VS-25），放宽的资金风险在确认框里按覆盖率提示。 */}
                {loosen && <Button disabledReason={loosen.blocked} onClick={loosen.run}>{loosen.label}</Button>}
                {canWrite && <Button disabledReason={blockedBy("cluster", c.id)} onClick={() => { setDraftError(null); setNoteDraft({ cluster: c, reason: "" }); }}>人工复审备注</Button>}
              </>}
              primary={primary && <Button variant="primary" disabledReason={primary.blocked} onClick={primary.run}>{primary.label}</Button>}
            />
          )}
          <JudgmentPoints rows={rows} />
          <div className="rd-stack">
            <Fold inset title="关系图" explain={c.edges.length ? "线越粗、关联越强" : undefined} summary={c.edges.length ? `${shown} 个账户，${c.edges.length} 条关联${hidden ? `，${hidden} 个未画出` : ""}` : "暂无可展示关联边"}>
              <ClusterGraph c={c} />
            </Fold>
            <Fold inset title="账户明细"
              alert={restricted > 0 || unknown > 0}
              alertTone={restricted ? "danger" : "warn"}
              summary={`${c.nodes.length} 个账户${restricted ? `，${restricted} 个已受限` : ""}${unknown ? `，${unknown} 个状态未知` : ""}${missing > 0 ? `，${missing} 个读不到` : ""}`}>
              <RecordList label={`关联账户组 ${c.id} 的账户`} records={c.nodes.map((n) => ({
                id: n[0], value: userRef(n[0]), at: n[1],
                object: `累计入金 ${n[4]} · 邀请人 ${n[2]} · 新人礼${n[3] === "是" ? "已领" : n[3] === "否" ? "未领" : "未接入"}`,
                status: <StatusTag tone={isRestrictedStatus(n[5]) ? "danger" : isUnknownStatus(n[5]) ? "done" : "ok"}>{accountStatusLabel(n[5])}</StatusTag>,
              }))} />
            </Fold>
            <Fold inset title="新人礼重复发放检测"
              alert={!c.gifts.length || openGifts > 0}
              summary={c.gifts.length ? `${c.gifts.length} 条${openGifts ? `，${openGifts} 条要处理` : "，都已拦截或处置"}` : "读不到记录"}>
              {c.gifts.length
                ? <RecordList label="新人礼重复发放记录" records={c.gifts.map((g, index) => ({ id: `${g[0]}-${index}`, value: g[1], object: g[0], status: <StatusTag tone={giftHandled(g[2]) ? "ok" : "warn"}>{g[2]}</StatusTag> }))} />
                : <p className="rd-note">暂时无法读取这组账户的重复发放记录，不能据此认定没有重复发放。</p>}
            </Fold>
          </div>
        </div>
      </Panel>
    );
  };

  const paramAction = (name: string, blocked: string | undefined, onClick: () => void) => (describedBy: string | undefined) =>
    <Button size="sm" aria-label={`调整${name}`} aria-describedby={describedBy} disabledReason={blocked} onClick={onClick}>调整</Button>;

  return (
    <>
      <PageHeader pageId="K1" title="多账户风险排查" summary="找出可能是同一人的账户，判断后处置。" align="summary" guideContent={getCustomerPhonePageGuide("K1", customerFilter.mode)}
        meta={<span className="rd-toolbar">
          {shownReadAt && <span>{shownReadAt} 加载（{businessZone().label}）<Explain label="数据时间说明" content={tab === "earnings" ? "打开和点「刷新」时加载，不自动刷新。" : <>打开和点「刷新」时加载，不自动刷新。<br />上次成功检查 {overview?.lastSuccessfulCheckAt ? formatBusinessTimeCompact(overview.lastSuccessfulCheckAt, "—") : "暂无成功检查记录"}</>} /></span>}
          <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={ctx.contentLoading || protectedEntriesLoading} onClick={() => { reloadOverview(); void refreshProtectedEntries(); if (hasEarningsFilter) void refreshPendingEntries(); }}>刷新</Button>
        </span>}
        readOnly={anyWrite ? undefined : `你只能查看；修改需要「${permName("risk_k1_write")}」等权限`} />

      {focusClusterId && (
        <Notice tone={focusLookupState === "not-found" || focusLookupState === "error" ? "warn" : focusLookupState === "found" ? "ok" : "progress"}
          action={focusLookupState !== "found" ? <Button size="sm" onClick={exitFocusMode}>退出定位后手动查看</Button> : undefined}>
          从「篡改防御监控」跳转查看关联账户组 <b>{focusClusterId}</b>；
          {focusLookupState === "loading" && "正在查询全部分页中的关联账户组…"}
          {focusLookupState === "positioning" && "已找到这组账户，正在切换到对应分页…"}
          {focusLookupState === "found" && "已自动定位。"}
          {focusLookupState === "not-found" && "没找到这组账户，请返回「篡改防御监控」刷新后重试。"}
          {focusLookupState === "error" && "网络异常或关联账户数据持续变化，暂时无法定位；请稍后重试。"}
        </Notice>
      )}

      <FundRecoveryPanel settled={settled} onDismissSettled={key => setSettled(current => current.filter(item => item.key !== key))}
        link={canReadAudit && <Link className="rd-link" href={auditLink(pending.length === 1 ? pending[0].target : undefined)}>到操作记录与审批核对</Link>}
        rows={pending.map((record): FundRecoveryRow => {
          const blocked = retryBlocked(record);
          const expired = record.expiresAt <= Date.now();
          const outcome = investigationResults[record.commandKey];
          const approval = record.approval;
          const note = pendingNotes[record.kind === "cluster" ? record.commandKey : record.fingerprint];
          const absent = k1Recovery.state(record).conclusion === "not-found";
          // 审批单已经建了的（待审批、已建单），结果看审批单，不给解除。
          const rejected = !!k1Recovery.state(record).replayRejection && !record.clusterReceipt && !approval?.pendingTicketId && !approval?.acknowledged;
          // 已建单的放行金额用审批单快照，收益列表只用于告知当前读取状态。
          const observed = record.kind === "entry" ? entryApprovalDisplay(record) : undefined;
          const title = approvalTitle(record);
          // 审批单上的净额和确认时不同：行内一句写确认时的数（标题已是审批单上的），不判断能不能批。
          const confirmed = record.kind === "entry" ? confirmedDiffers(record) : undefined;
          const status = record.clusterReceipt ? record.clusterReceipt.pendingTicketId
            ? { tone: "warn" as const, label: "待审批", line: note || APPROVAL_LINE.pending }
            : { tone: "neutral" as const, label: "已建单", line: note || APPROVAL_LINE.created }
            : !approval ? replayRejectedStatus(rejected, outcome) : approval.pendingTicketId ? { tone: "warn" as const, label: "待审批", line: note || (confirmed ? `你确认时是 ${confirmed}，和审批单上的不同。` : APPROVAL_LINE.pending) }
            : approval.acknowledged ? { tone: "neutral" as const, label: "已建单", line: APPROVAL_LINE.created }
              : rejected ? replayRejectedStatus(rejected, outcome)
              : absent && !(outcome && "receipt" in outcome && outcome.receipt) ? expired ? { tone: "warn" as const, label: "已过期", line: EXPIRED_TEXT } : { tone: "warn" as const, label: "结果未知", line: APPROVAL_LINE.absent } : undefined;
          const current = record.kind === "release-param" ? overview?.releaseParams.find(param => param.key === record.target) : undefined;
          return { key: record.fingerprint, title, record, outcome, createdAt: record.createdAt, expired, canRetry: !blocked,
            ...(approval ? { canQuery: canQueryProposal } : {}), ...(status ? { status } : {}),
            actions: <>
              {(record.approval || record.kind === "cluster" && canQueryProposal) && !fundInvestigationAccess(record).canRead
                ? <Button size="sm" loading={checking === record.fingerprint} disabled={Boolean(retrying || checking)} onClick={() => void checkPending(record)}>{record.approval ? "查询原审批单" : "查询原操作"}</Button>
                : <FundCheckButtons record={record} outcome={investigationResults[record.commandKey]} expired={expired} busy={Boolean(retrying || checking)} checking={checking === record.fingerprint}
                  onCheck={() => void lookupPending(record)} onClose={() => setClosing(record)} />}
              {record.kind === "registration-param" && canReadAudit && <Link className="rd-link" href={auditLink(record.target)}>到操作记录与审批核对</Link>}
              {record.kind !== "registration-param" && !expired && !record.approval?.acknowledged && !record.clusterReceipt && !rejected && <Button size="sm" loading={retrying === record.fingerprint} disabled={Boolean(retrying || checking)} disabledReason={blocked} onClick={() => void retryPending(record)}>按原操作重试</Button>}
              {rejected && <VerifiedReleaseButton disabled={Boolean(retrying || checking || k1Recovery.state(record).busy)} onClick={() => verifiedRelease.ask({ operation: title, target: record.kind === "entry" ? <>收益记录 <span data-mono>{record.target}</span></> : undefined, getSnapshot: k1Recovery.releaseSnapshot(record), createdAt: record.createdAt,
                release: () => { const released = k1Recovery.releaseRejectedReplay(record); syncPending(); return released; } })} />}
            </>,
            detail: approval ? <>
              <p>{record.kind === "entry"
                ? <>收益记录 <span data-mono>{record.target}</span>{(() => {
                  const amount = entryAmountText(observed);
                  if (amount) return <>，{approval.acknowledged ? "审批单上的净额" : "提交时页面读到的净额"} {amount}{confirmed && <>，你确认时是 {confirmed}</>}</>;
                  // 升级前的记录查询后就有审批单上的数；审批单的字读不出时，给去看审批单的入口。
                  if (!(approval.acknowledged && approval.ticketBefore !== undefined)) return <>，金额以审批单为准，查询后显示</>;
                  return <>，金额以审批单为准，这里读不出{reach("/platform/audit", "platform_a2_read")
                    && <>（<Link className="rd-link" href={`/platform/audit?domain=K&object=${encodeURIComponent(record.target)}`}>看审批单</Link>）</>}</>;
                })()}{observed && <>，来源 {sourceName(observed.sourceType)}</>}。批准后这笔放行，能否提现还看账户组和其他提现条件。</>
                : <>申请把「{record.name ?? record.target}」改为 {record.value} 个账户{current ? `，现在是 ${current.value} 个账户` : ""}，批准后才生效。</>}</p>
              <p>提交人 <AdminIdentityInline identity={record.operatorIdentity} fallback={record.operator} />；理由：{record.reason}</p>
              {note && !status?.line.includes(note) && !(expired && note.includes("重试")) && <p><KeepText text={note} /></p>}
            </> : <>
              <p><KeepText text={expired ? EXPIRED_TEXT : `${RECOVERY_HINT[record.kind]}${rejected ? "" : blocked ?? ""}`} /></p>
              {note && !status?.line.includes(note) && <p><KeepText text={note} /></p>}
            </>,
            tech: approval ? approval.pendingTicketId ? `审批单 ${approval.pendingTicketId}` : undefined : `操作者 ${adminIdentityFullText(record.operatorIdentity, record.operator)} ｜ 理由 ${record.reason}` };
        })} />

      <PageTabs ids={tabIds} label="多账户风险排查内容" value={tab} onChange={setTab} items={[
        { value: "accounts", label: "账户组排查" },
        { value: "earnings", label: "收益审核", count: earningsPendingCount },
        { value: "rules", label: "规则与名单" },
      ]} />

      <div {...tabIds.panel(tab)} className="rd-tab-pane">
      {/* 放在页签下面：切页签时页签不跳。账户组页签写在结论里，这里只给没有结论的情况。 */}
      {earningsTodo && tab !== "earnings" && !(tab === "accounts" && overviewReady) && <Notice tone="warn" title={<>{earningsTodo}{earningsTip}</>} action={earningsAction} />}
      {tab === "accounts" && (
        <>
          {overviewReady && conclusion}
          {overviewReady && (
          <ListBand label="关联账户组概况" mode="summary" items={[
            {
              key: "activeClusters",
              label: "监控中的关联账户组",
              dot: "neutral",
              value: statText("activeClusters"),
              unit: "组",
              sub: `涉及 ${statText("flaggedAccounts")} 个账户`,
              explain: { label: "监控中的关联账户组的说明", content: "全部账户组里，还没判定为正常、也没解除的组。不随下面的筛选变。" },
            },
            {
              key: "highClusters",
              label: "高风险账户组",
              dot: Number(stats.highClusters) > 0 ? "warn" : "neutral",
              tone: Number(stats.highClusters) > 0 ? "warn" : "neutral",
              value: statText("highClusters"),
              unit: "组",
              sub: `建议冻结的关联程度 ${formatThreshold(freezeSuggestThreshold)}（0–1 分）`,
              explain: { label: "高风险账户组的说明", content: "待判定或可疑、达到建议冻结的关联程度的组。这只是建议，不会自动冻结。" },
            },
            {
              key: "frozenClusters",
              label: "已冻结账户组",
              dot: Number(stats.frozenClusters) > 0 ? "warn" : "neutral",
              tone: Number(stats.frozenClusters) > 0 ? "warn" : "neutral",
              value: statText("frozenClusters"),
              unit: "组",
              sub: `共 ${statText("frozenAccounts")} 个账户`,
            },
            {
              key: "giftBlockedUsd",
              label: "新人礼拦截",
              dot: "neutral",
              value: statKnown("giftBlockedUsd") ? `$${statText("giftBlockedUsd")}` : "—",
              sub: statKnown("giftBlockedCnt") ? `${statText("giftBlockedCnt")} 笔重复领取被拦下` : "还没有这项数据，不是 0",
              explain: statKnown("giftBlockedUsd") ? undefined : { label: "新人礼拦截的说明", content: "重复领取被拦下的新人礼金额和笔数，系统还没有这项统计；其他三个数是真实读到的。「异常套利与刷量排查」的「已拦截新人礼」数的是处置条数，不是同一个数。" },
            },
          ]} />
          )}

          {!overviewReady && (
          <FilterBar
            scope={<Segments label="关联依据筛选" value={layer} onChange={(value) => { setLayer(value); setClusterPage(1); }} items={[
              { value: "all", label: "全部" }, { value: "ip", label: "IP" }, { value: "device", label: "设备指纹" }, { value: "payment", label: "支付工具" },
            ]} />}
            onClear={clearFilters} canClear={filtered}
            sort={<FilterField><span className="rd-toolbar"><span className="rd-toolbar-note">排序</span><Select aria-label="关联账户组排序" value={clusterSort} onChange={(value) => { setClusterSort(value as K1ClusterSort); setClusterPage(1); }} options={[
              { value: "strength_desc", label: "关联程度" }, { value: "account_desc", label: "关联账户数" },
            ]} /></span></FilterField>}>
            <FilterField><Select aria-label="关联账户组状态" value={clusterStatus} onChange={(value) => { setClusterStatusFilter(value as K1ClusterStatusFilter); setClusterPage(1); }} options={[
              { value: "all", label: "全部状态" }, { value: "detected", label: "待判定" }, { value: "flagged", label: "可疑" }, { value: "frozen", label: "已冻结" }, { value: "released", label: "已解除" }, { value: "cleared", label: "正常" },
            ]} /></FilterField>
          </FilterBar>
          )}

          {overviewReady ? <div className={clusters.length ? "rd-split" : undefined} data-detail={clusters.length ? "" : undefined}>
            <Panel title="可能属于同一人的账户" explain={clusters.length ? "点一行看证据和处置" : undefined} flush>
              <FilterBar
                scope={<Segments label="关联依据筛选" value={layer} onChange={(value) => { setLayer(value); setClusterPage(1); }} items={[
                  { value: "all", label: "全部" }, { value: "ip", label: "IP" }, { value: "device", label: "设备指纹" }, { value: "payment", label: "支付工具" },
                ]} />}
                onClear={clearFilters} canClear={filtered}
                sort={<FilterField><span className="rd-toolbar"><span className="rd-toolbar-note">排序</span><Select aria-label="关联账户组排序" value={clusterSort} onChange={(value) => { setClusterSort(value as K1ClusterSort); setClusterPage(1); }} options={[
                  { value: "strength_desc", label: "关联程度" }, { value: "account_desc", label: "关联账户数" },
                ]} /></span></FilterField>}>
                <FilterField><Select aria-label="关联账户组状态" value={clusterStatus} onChange={(value) => { setClusterStatusFilter(value as K1ClusterStatusFilter); setClusterPage(1); }} options={[
                  { value: "all", label: "全部状态" }, { value: "detected", label: "待判定" }, { value: "flagged", label: "可疑" }, { value: "frozen", label: "已冻结" }, { value: "released", label: "已解除" }, { value: "cleared", label: "正常" },
                ]} /></FilterField>
              </FilterBar>
              <Table label="关联账户组列表">
                <thead>
                  <tr>
                    <Th>关联依据 · 注册时间跨度</Th>
                    <Th align="right" icon={Users} tone="users">账户数</Th>
                    <Th icon={ShieldAlert} tone="risk">关联程度</Th>
                    <Th>状态</Th>
                  </tr>
                </thead>
                <tbody>
                  {rowsStale && <TableLoading columns={4} rows={3} />}
                  {!rowsStale && clusters.map((c) => {
                    const [statusLabel, statusTone, statusExplain] = CLUSTER_ST[c.status];
                    return (
                      <Tr key={c.id} selected={c.id === cur?.id} aria-label={focusBlocksSelection ? undefined : `查看关联账户组 ${c.id} 详情`} onOpen={focusBlocksSelection ? undefined : () => { setSelId(c.id); revealDetail(); }}>
                        <Td><Cell mono main={c.key} sub={`${c.layerLabel} · ${c.span}`} title={`${c.key} · ${c.layerLabel} · ${c.span}`} /></Td>
                        <Td align="right"><Cell num main={c.n} /></Td>
                        <Td><Cell main={<InlineMeter value={c.strength} text={c.strength.toFixed(2)} tone={strengthTone(c.strength, freezeSuggestThreshold)} />} sub={isHot(c) ? <StatusTag tone="danger" icon={ShieldAlert}>建议冻结</StatusTag> : undefined} /></Td>
                        <Td><Cell main={<StatusTag tone={statusTone} explain={statusExplain}>{statusLabel}</StatusTag>} sub={c.pendingApproval && <StatusTag tone="warn">待审批</StatusTag>} /></Td>
                      </Tr>
                    );
                  })}
                  {!rowsStale && !clusters.length && <TableMessage columns={4} role="status">{layer !== "all" || clusterStatus !== "all" ? "当前条件下没有关联账户组。可调整筛选条件后重试。" : "同一 IP、设备或支付工具下的账户超过上限时，系统会列在这里。"}</TableMessage>}
                </tbody>
              </Table>
              {clusterPageData.total > 0 && <Pager label="关联账户组列表" total={clusterPageData.total} page={clusterPage} pageSize={clusterPageSize} sizes={CLUSTER_PAGE_SIZE_OPTIONS} loading={ctx.contentLoading}
                onPage={setClusterPage} onPageSize={(next) => { setClusterPageSize(next); setClusterPage(1); }} />}
            </Panel>
            {cur && !rowsStale ? selectedPanel(cur) : clusters.length > 0 && <BlockState state="loading" title={rowsStale ? "正在加载这些条件下的账户组" : "定位完成后显示这组的详情"} />}
          </div> : overviewState}
        </>
      )}

      {tab === "earnings" && (
        <Panel data-proof="k1-protected-earnings" title="待审核或已锁定的收益" flush
          sub={!earningsStale && protectedEntries.length ? `待审核 ${pendingEntries.length} 笔 · 已锁定 ${lockedEntries} 笔${entriesAtLimit ? ` · 最多显示 ${PROTECTED_ENTRY_LIMIT} 条` : ""} · 时间均为${businessZone().label}` : undefined}
          explain="人工放行要写理由，另一位超级管理员批准后才放行。追回过的，金额下面写原金额和已追回。">
          {earningsCustomerOn && <FilterBar onSubmit={() => {
            const next = customerFilter.validate();
            if (!next) return;
            customerFilter.apply(next);
            if (!customerFilter.changed) void refreshProtectedEntries();
          }} querying={protectedEntriesLoading}
            onClear={customerFilter.clear} canClear={!!customerFilter.value || customerFilter.changed}
            applied={customerFilterChip(customerFilter)}
            result={customerFilter.changed ? "条件未应用" : undefined}
            notice={customerFilter.notice ? <CustomerFilterNotice reason={customerFilter.notice} /> : undefined}>
            <CustomerFilterField list="K1_PROTECTED_EARNINGS" invalid={customerFilter.refused} value={customerFilter.draft} onChange={customerFilter.setDraft} />
          </FilterBar>}
          {protectedEntriesError && !earningsStale ? (
            <BlockState state="error" title="收益记录加载失败" detail={`${protectedEntriesError}当前不提供人工放行入口。`} onRetry={() => void refreshProtectedEntries()} retrying={protectedEntriesLoading} />
          ) : (
            <Table label="待审核或已锁定的收益">
              <thead>
                <tr>
                  <Th>收益记录号 · 生成时间</Th>
                  <Th icon={Users} tone="users">用户</Th>
                  <Th>关联账户组</Th>
                  <Th>来源</Th>
                  <Th>处理状态</Th>
                  <Th align="right" icon={Coins} tone="money">净额</Th>
                  <Th align="right">操作</Th>
                </tr>
              </thead>
              <tbody>
                {!earningsStale && protectedEntries.map((entry) => (
                  <Tr key={entry.entryNo}>
                    <Td><Cell mono full main={entry.entryNo} sub={<ListTime value={entry.createdAt} />} /></Td>
                    {/* 昵称 / 用户编码两行，悬停看手机号（PRD 第 4 条）；账户组号单独一列，用户格不超过两行（ST-04）。 */}
                    <Td><CustomerCell row={entry} href={entry.userNo && reach(`/users/search/${entry.userId}`, "user_c1hub_read") ? `/users/search/${entry.userId}` : undefined} /></Td>
                    <Td><Cell mono main={entry.clusterId} /></Td>
                    <Td><Cell main={sourceName(entry.sourceType)} sub={<span data-mono>{entry.sourceRef}</span>} /></Td>
                    <Td><Cell main={<StatusTag tone={entry.bucket === "bonus_locked" ? "danger" : "warn"} explain={entry.bucket === "bonus_locked" ? "这笔收益被锁定，不能提现。账户组解除后不会自动放行，要人工放行。" : "这笔收益等人工审核，不会到期自动放行。"}>{entry.bucket === "bonus_locked" ? "锁定奖励" : "审核中"}</StatusTag>}
                      sub={(() => {
                        // 审批单上的净额和这一行现在的不一样时，跟在「待审批」后面写出来，不判断能不能批。
                        const record = pending.find(item => item.kind === "entry" && item.target === entry.entryNo);
                        const ticket = record?.approval?.acknowledged ? entryAmountText(entryApprovalDisplay(record)) : undefined;
                        return pendingMark("entry", entry.entryNo, ticket && ticket !== `${netAmountText(entry)} ${nexGridBrandText(entry.asset)}` ? `审批单上 ${ticket}` : undefined);
                      })()} /></Td>
                    <Td align="right">{(() => {
                      const split = recoveredSplit(entry);
                      // 净额是往来的钱（06 VS-17）：数字青色，0 淡一档，币种弱色；悬停仍是整句。
                      const flow = (value: string) => <span className={`rd-cat-flow${/^-?0(\.0+)?$/.test(value) ? " rd-cat-zero" : ""}`}>{value}</span>;
                      return <Cell num full title={`${netAmountText(entry)} ${nexGridBrandText(entry.asset)}`} main={<>{flow(netAmountText(entry))} <span className="rd-weak">{nexGridBrandText(entry.asset)}</span></>}
                        sub={split ? <>原 {flow(exactAmountText(split.gross))} · 已追回 {flow(exactAmountText(split.recovered))}</> : undefined} />;
                    })()}</Td>
                    <Td align="right">{canRelease && <Button size="sm" disabledReason={blockedBy("entry", entry.entryNo, protectedEntriesLoading) ?? (overviewFailed ? "风险数据读取失败，恢复后才能放行" : undefined)} onClick={() => releaseProtectedEntry(entry)}>人工放行</Button>}
                      {releaseReadFailure?.entryNo === entry.entryNo && <span className="k1-release-failed" role="alert">{releaseReadFailure.text}</span>}</Td>
                  </Tr>
                ))}
                {!protectedEntriesLoading && !earningsStale && protectedEntries.length === 0 && <TableMessage columns={7} role="status">{customerFilter.value ? <>没有符合条件的收益记录。<Button size="sm" onClick={customerFilter.clear}>清除筛选</Button></> : "当前没有待审核或已锁定的收益。"}</TableMessage>}
                {protectedEntriesLoading && (earningsStale || protectedEntries.length === 0) && <TableMessage columns={7} role="status">正在加载收益记录…</TableMessage>}
              </tbody>
            </Table>
          )}
        </Panel>
      )}

      {tab === "rules" && (overviewReady ? (
        <>
        <div className="rd-config-layout">
          <div className="rd-config-grid">
            <div className="rd-config-rail">
              <SectionNav label="本页分组" items={sections} nav={nav} />
            </div>
            <div className="rd-config-groups">
              <Panel id={nav.anchor("risk")} title="风险判断标准"
                explain="决定哪些账户算同一组；成组后这组不能提现、新增收益锁定。这里的修改保存后立即生效，不走审批。">
                <ConfigList>
                  {params.map((p) => (
                    <ConfigRow key={p.key} name={riskParamName(p)} what={K1_PARAM_HELP[p.key]?.what ?? p.sub} when={K1_PARAM_HELP[p.key]?.when} effect={K1_PARAM_HELP[p.key]?.direction} value={riskValueText(p.key, p.value, p.unit)}
                      action={canWrite ? paramAction(riskParamName(p), blockedBy("param", p.key), () => adjParam(p)) : undefined} />
                  ))}
                </ConfigList>
              </Panel>

              <Panel id={nav.anchor("registration")} title="注册防刷与新人礼">
                {overviewReady.registrationParams.length ? <ConfigList>
                  {overviewReady.registrationParams.map((param) => <ConfigRow key={param.key} name={param.name} what={h5ParamDesc(param.desc, param.unit)} value={h5ParamValue(param.value, param.unit)}
                    action={param.writable ? paramAction(param.name, blockedBy("param", param.key), () => ctx.openActionConfirm({
                      briefKind: "config", action: `调整${param.name}`, title: `调整 ${param.name}`, detail: "",
                      permissionDeniedDetail: missingPermissionText("注册防刷与新人礼修改"),
                      statedBrief: { impact: `${h5ParamDesc(param.desc, param.unit)}。`, check: "核对参数、当前值和新值，理由写明调整依据。" },
                      edit: param.unit === "0/1"
                        ? { kind: "select", current: param.value, initialValue: paramDrafts.get(ownerId, `registration-param|${param.key}`), options: ["1", "0"], optionLabels: H5_SWITCH_LABELS, disallowCurrent: true }
                        : { kind: "number", current: param.value, initialValue: paramDrafts.get(ownerId, `registration-param|${param.key}`), unit: accountUnit(param.unit), min: param.min, max: param.max, step: 1, maxDecimals: 0, disallowCurrent: true, hint: `${param.min}–${param.max} 的整数` },
                      effect: IMMEDIATE_EFFECT, confirmLabel: "确认修改", reasonPlaceholder: "写清调整原因和依据", reasonMax: 200,
                      run: async (reason, value) => {
                        await runRecord({ kind: "registration-param", target: param.key, name: param.name, label: `调整 ${param.name}`, operator, reason, value, expectedValue: param.value });
                        paramDrafts.forget(ownerId, `registration-param|${param.key}`);
                      },
                    })) : undefined} />)}
                </ConfigList> : <p className="rd-note">暂无已配置的注册参数。</p>}
              </Panel>

              {/* 收益审核规则与账户组处置分开。 */}
              <Panel id={nav.anchor("earnings")} title="关联账户的收益审核规则" explain="决定新增收益怎么处理；人数达到锁定起点的组也不能提现。收紧保存后立即生效；放宽要另一位超级管理员批准后才生效。">
                {overviewReady.releaseParams.length > 0 ? (
                  <div className="rd-stack" data-proof="k1-risk-release-params">
                    <ConfigList>
                      {overviewReady.releaseParams.map((p) => {
                        // 前后关系卡死时没有别的值可填，不开框（OP-127）。
                        const limits = K1_RELEASE_PARAM_LIMITS[p.key];
                        const range = limits && releaseRange(p.key, limits, overviewReady.releaseParams);
                        const noRoom = range && range.max <= range.min ? `${range.problem}，现在只能是 ${p.value}。${range.next}` : undefined;
                        return (
                          <ConfigRow key={p.key} name={releaseParamName(p)} what={K1_PARAM_HELP[p.key]?.what ?? p.sub} when={K1_PARAM_HELP[p.key]?.when} effect={K1_PARAM_HELP[p.key]?.direction} value={`${releaseParamDisplay(p)}${limits ? ` ${releaseUnit(p)}` : ""}`}
                            sub={pendingMark("release-param", p.key, `申请改为 ${pending.find(item => item.kind === "release-param" && item.target === p.key)?.value ?? "—"} ${releaseUnit(p)}`) ?? (canRelease && noRoom ? "现在只有这一个可填" : undefined)}
                            action={!canRelease ? undefined : p.adjustable === false ? "不可调" : paramAction(releaseParamName(p), blockedBy("param", p.key) ?? noRoom, () => adjReleaseParam(p))} />
                        );
                      })}
                    </ConfigList>
                    <Fold inset title="处理规则" summary="从上往下判断，满足哪条就按哪条"
                      explain={<>收益锁定和账户冻结是两种处理，不用先冻结账户组。待审核收益<b>不会到期自动放行</b>，只能人工放行。前两条会让这组账户不能提现。放宽起点可能增加资金支出，写明依据。</>}>
                      <KeyValues rows={[
                        { key: "status", label: "1. 账户组待判定、可疑或已冻结", value: "锁定奖励" },
                        { key: "freeze", label: `2. 同组账号数达到 ${overviewReady.releaseParams.find((p) => p.key === "duplicateAccountFreezeFrom")?.value ?? "—"}`, value: "锁定奖励" },
                        { key: "pending", label: `3. 同组账号数达到 ${overviewReady.releaseParams.find((p) => p.key === "duplicateAccountPendingFrom")?.value ?? "—"}`, value: "须审核" },
                        { key: "else", label: "4. 其余情况", value: "可提现" },
                      ]} />
                    </Fold>
                  </div>
                ) : (
                  <BlockState state="error" title="收益审核规则暂时加载不出来，请稍后重试；现在不能调整。" onRetry={reloadOverview} retrying={ctx.contentLoading} />
                )}
              </Panel>

              <Panel id={nav.anchor("whitelist")} title="IP 允许名单" explain="名单内的网段不再按 IP 检测，设备和支付工具照常；已有的组不会自动解除。新增、重新启用或延长有效期时检查兑付覆盖率，低于红线或读不到时不能保存；移除不查。" flush
                actions={canWrite && <Button size="sm" onClick={addWl}>+ 添加允许名单</Button>}>
                <Table label="IP 允许名单" className="k1-whitelist">
                  <thead><tr><Th sticky="start">IP / 网段</Th><Th>备注</Th><Th>添加人</Th><Th>失效时间</Th><Th sticky="end" align="right">操作</Th></tr></thead>
                  <tbody>
                    {whitelist.map((w) => (
                      <Tr key={w.cidr}>
                        <Td sticky="start"><Cell mono main={w.cidr} /></Td>
                        <Td><Cell main={w.note} title={w.note} /></Td>
                        <Td><AdminIdentityCell identity={w.operatorIdentity} fallback={<Cell main={w.operator} />} /></Td>
                        <Td><Cell num main={w.expireText} /></Td>
                        <Td sticky="end" align="right">{canWrite && <Button size="sm" disabledReason={blockedBy("cidr", w.cidr)} onClick={() => rmWl(w.cidr)}>移除</Button>}</Td>
                      </Tr>
                    ))}
                    {!whitelist.length && <TableMessage columns={5} role="status">暂无允许名单</TableMessage>}
                  </tbody>
                </Table>
                {whitelistPageData.total > 0 && <Pager label="IP 允许名单" total={whitelistPageData.total} page={whitelistPage} pageSize={whitelistPageSize} sizes={WHITELIST_PAGE_SIZE_OPTIONS} loading={ctx.contentLoading}
                  onPage={setWhitelistPage} onPageSize={(next) => { setWhitelistPageSize(next); setWhitelistPage(1); }} />}
              </Panel>
            </div>
          </div>
        </div>
        </>
      ) : overviewState)}
      </div>

      {paramDraft && (() => {
        const { param, value, reason } = paramDraft;
        const limits = PARAM_LIMITS[param.key];
        const help = K1_PARAM_HELP[param.key];
        const numeric = Number(value);
        const typed = value.trim() !== "";
        const inRange = Number.isFinite(numeric) && numeric >= limits.min && numeric <= limits.max && (!limits.integer || Number.isInteger(numeric));
        const problem = !typed ? "填写新值" : !inRange ? `要填 ${limits.min}–${limits.max} 的${limits.integer ? "整数" : "数字"}` : numeric === Number(param.value) ? "和当前值一样，没有改动" : undefined;
        const update = (patch: Partial<ParamDraft>) => setParamDraft((current) => current ? { ...current, ...patch } : current);
        const busy = draftSubmitting === "param";
        const limitChange = limits.integer && !problem;
        return (
          <DraftModal title={`调整${riskParamName(param)}`} icon={SlidersHorizontal} effect={IMMEDIATE_EFFECT} explain={paramHelpRows(help, param.sub).filter((row) => row.k !== "怎么填")} busy={busy} saveLabel="确认修改" blocked={problem}
            reason={reason} placeholder="写清调整原因和依据" {...draftAttempt} policy={reasonPolicy} policyFailed={reasonPolicyFailed} error={draftError}
            onReason={(next) => update({ reason: next })} onClose={() => setParamDraft(null)} onSave={saveParamDraft}>
            {/* 现在值、新值输入、方向合成一块；范围只写在 hint。改了会怎样跟在下面，打字时输入框不跳（VS-103）。 */}
            <DiffField before={riskValueText(param.key, param.value)} unit={accountUnit(param.unit)} hint={`${limits.min}–${limits.max} 的${limits.integer ? "整数" : "数字"}`}
              state={problem ? undefined : numeric > Number(param.value) ? <StatusTag tone="warn" icon={LockOpen}>放宽</StatusTag> : <StatusTag tone="neutral" icon={Lock}>收紧</StatusTag>}
              note={!problem && <>
                {help?.whatIf?.(riskValueText(param.key, value))}
                {limitChange && (numeric > Number(param.value)
                  ? <span className="rd-diff-note" data-tone="warn"><AlertTriangle size={14} strokeWidth={1.9} aria-hidden /><span>调大上限时，保存会检查兑付覆盖率，低于红线或无法读取时不能保存。</span></span>
                  : "调小上限是收紧，不查覆盖率。")}
              </>}
              error={fieldError(problem, typed, "value")}>
              {(control) => <NumberInput {...control} unit={accountUnit(param.unit)} min={limits.min} max={limits.max} step={limits.step} disabled={busy} value={value} onChange={(event) => update({ value: event.target.value })} onBlur={() => touch("value")} />}
            </DiffField>
          </DraftModal>
        );
      })()}

      {releaseDraft && (() => {
        const { param, value, reason } = releaseDraft;
        const key = param.key;
        const limits = K1_RELEASE_PARAM_LIMITS[key];
        const range = limits && releaseRange(key, limits, overview?.releaseParams ?? []);
        const help = K1_PARAM_HELP[key];
        const isMode = key === "releaseMode";
        const isBool = key === "freeSlotRequiresBinding";
        const numeric = Number(value);
        const typed = value.trim() !== "";
        const problem = limits && range
          ? !typed ? "填写新值"
            : !Number.isInteger(numeric) || numeric < limits.min || numeric > limits.max ? `要填 ${range.min}–${range.max} 的整数`
              : numeric < range.min || numeric > range.max ? range.problem
                : numeric === Number(param.value) ? "和当前值一样，没有改动" : undefined
          : !(isMode ? (K1_RELEASE_MODE_VALUES as readonly string[]).includes(value) : isBool && (value === "true" || value === "false")) ? "新值不在范围内"
            : value === param.value ? "和当前值一样，没有改动" : undefined;
        const update = (patch: Partial<ParamDraft>) => setReleaseDraft((current) => current ? { ...current, ...patch } : current);
        const busy = draftSubmitting === "release";
        const valueText = (text: string) => isBool ? RELEASE_BOOL_LABELS[text] ?? text : isMode ? RELEASE_MODE_LABELS[text] ?? text : text;
        const loosening = !problem && isLooseningRelease(key, param.value, value);
        const approvalMode = releaseDraft.approvalRequired && loosening;
        const direction = problem || isMode ? undefined : loosening ? <StatusTag tone="warn" icon={LockOpen}>放宽</StatusTag> : <StatusTag tone="neutral" icon={Lock}>收紧</StatusTag>;
        return (
          <DraftModal title={`调整${releaseParamName(param)}`} icon={SlidersHorizontal} effect={loosening ? RELEASE_APPROVAL_EFFECT : IMMEDIATE_EFFECT} explain={paramHelpRows(help, param.sub).filter((row) => row.k !== "怎么填")} busy={busy} saveLabel={approvalMode ? "提交审批" : loosening ? "下一步" : "确认修改"} blocked={problem ?? (approvalMode && !canProposeRelease ? "这个账号没有发起这项审批的权限" : undefined)} dirty={value !== param.value}
            reason={reason} placeholder="写清调整原因和依据" {...draftAttempt} policy={reasonPolicy} policyFailed={reasonPolicyFailed} error={draftError}
            onReason={(next) => update({ reason: next })} onReadLatest={() => void readLatestReleaseParam()} onClose={() => setReleaseDraft(null)} onSave={saveReleaseDraft}>
            {/* 直接保存被判定要审批：框留着、值和理由都在，写清没保存、谁来批，运营再点一次「提交审批」（H-改走审批）。 */}
            {approvalMode && <Notice tone="warn" title="刚才没有保存：放宽要另一位超级管理员批准" />}
            {/* 现在值、新值输入、方向合成一块；数字用关键数字那一档，选项用 16 那一档（VS-103）。 */}
            <DiffField before={limits ? param.value : valueText(param.value)} unit={limits ? releaseUnit(param) : undefined} size={limits ? "key" : "body"} hint={range && `${range.min}–${range.max} 的整数`}
              state={direction}
              note={!problem && <>
                {help?.whatIf?.(value)}
                {loosening && !RELEASE_AFFECTS_EARNINGS.has(key) && "提交和批准时都检查兑付覆盖率，低于红线或读不到时不能通过。"}
                {/* 放大资金流出方向的告知:真正的拦截在服务端,本页没有覆盖率数据,不做客户端预检。不影响收益的几项写在上一句。 */}
                {loosening && RELEASE_AFFECTS_EARNINGS.has(key) && <span className="rd-diff-note" data-tone="warn" data-proof="k1-release-loosen-warning"><AlertTriangle size={14} strokeWidth={1.9} aria-hidden /><span>{key === "duplicateAccountFreezeFrom" ? "已有余额可能恢复提现，新增收益也可能不再锁定。" : "这项调整可能增加可提现收益。"}提交、批准时兑付覆盖率都不能低于红线。</span></span>}
              </>}
              error={limits ? fieldError(problem, typed, "value") : undefined}>
              {limits && range
                ? (control) => <NumberInput {...control} unit={releaseUnit(param)} min={range.min} max={range.max} step={limits.step} disabled={busy} value={value} onChange={(event) => update({ value: event.target.value })} onBlur={() => touch("value")} />
                // 可枚举值走下拉不手输(释放模式 / 开关);选项集合与 k-client 校验白名单同源。
                : <Select aria-label="新值（从下拉选择）" disabled={busy} value={value} onChange={(next) => update({ value: next })}
                  options={(isMode ? [...K1_RELEASE_MODE_VALUES] : ["true", "false"]).map((option) => ({ value: option, label: isMode ? RELEASE_MODE_LABELS[option] : RELEASE_BOOL_LABELS[option] }))} />}
            </DiffField>
            {loosening && <Facts>
              <Fact k="什么时候生效" tone="warn">{`批准后才生效；批准前仍按 ${param.value}${limits ? ` ${releaseUnit(param)}` : ""}`}</Fact>
              <Fact k="谁来批">另一位超级管理员，不能是提交人</Fact>
            </Facts>}
          </DraftModal>
        );
      })()}

      {noteDraft && (() => {
        const busy = draftSubmitting === "note";
        return (
          <DraftModal title="人工复审备注" icon={ShieldCheck} effect={IMMEDIATE_EFFECT} explain={[{ k: "影响", v: "只写备注，不改状态，会显示在账户组上，记入操作记录。" }]} busy={busy} saveLabel="保存备注" reasonLabel="复审备注"
            reason={noteDraft.reason} placeholder="写复审结论和依据，例如：合租办公网络，已电话核实不是同一人" {...draftAttempt} policy={reasonPolicy} policyFailed={reasonPolicyFailed} error={draftError}
            onReason={(next) => setNoteDraft((current) => current ? { ...current, reason: next } : current)} onReadLatest={() => void readLatestNote()} onClose={() => setNoteDraft(null)} onSave={saveNoteDraft}>
            {clusterFacts(noteDraft.cluster, { changed: noteDraft.changed })}
          </DraftModal>
        );
      })()}

      {whitelistDraft && (() => {
        const cidr = whitelistDraft.cidr.trim();
        const note = whitelistDraft.note.trim();
        const cidrProblem = isValidCidr(whitelistDraft.cidr) ? undefined : "要填 IPv4 网段，例如 203.0.113.0/24，每段数字前不补 0";
        const noteProblem = note.length < 2 ? "备注至少 2 个字" : note.length > 200 ? "备注不能超过 200 字" : undefined;
        const expiryProblem = futureIsoDate(whitelistDraft.expireText) ? undefined : "失效日期必须晚于今天";
        const update = (patch: Partial<WhitelistDraft>) => setWhitelistDraft((current) => current ? { ...current, ...patch } : current);
        const busy = draftSubmitting === "whitelist";
        return (
          <DraftModal title="添加 IP 允许名单" icon={ShieldCheck} effect={IMMEDIATE_EFFECT} explain={[{ k: "影响", v: "只影响之后的 IP 检测，设备和支付工具照常。已有的组不会自动解除，要到「账户组排查」处理。" }, { k: "生效时间", v: "保存后立即生效，系统约每分钟检查一次，到失效日期后恢复检测。" }]} busy={busy} busyLabel="提交中…" saveLabel="加入并立即生效"
            blocked={cidrProblem ?? noteProblem ?? expiryProblem ?? (pendingBlocks.has(`cidr:${cidr}`) ? "这个网段有结果未知的操作，先到页面上方处理" : undefined)}
            reason={whitelistDraft.reason} placeholder="写清调整原因和依据" {...draftAttempt} policy={reasonPolicy} policyFailed={reasonPolicyFailed} error={draftError}
            onReason={(next) => update({ reason: next })} onClose={() => setWhitelistDraft(null)} onSave={saveWhitelistDraft}>
            <Field label="IP / CIDR 网段" required error={fieldError(cidrProblem, Boolean(whitelistDraft.cidr), "cidr")}>
              {(control) => <Input {...control} disabled={busy} value={whitelistDraft.cidr} onChange={(event) => update({ cidr: event.target.value })} onBlur={() => touch("cidr")} placeholder="198.51.100.0/24" />}
            </Field>
            <Field label="备注" required error={fieldError(noteProblem, Boolean(whitelistDraft.note), "note")}>
              {(control) => <Input {...control} disabled={busy} maxLength={200} value={whitelistDraft.note} onChange={(event) => update({ note: event.target.value })} onBlur={() => touch("note")} placeholder="例如：已核验的办公出口网段" />}
            </Field>
            <Field label="失效日期" required error={fieldError(expiryProblem, Boolean(whitelistDraft.expireText), "expire")}>
              {(control) => <Input {...control} disabled={busy} type="date" value={whitelistDraft.expireText} onChange={(event) => update({ expireText: event.target.value })} onBlur={() => touch("expire")} />}
            </Field>
            <p className="rd-note">新增、重新启用或延长有效期时，保存会检查兑付覆盖率，低于红线或无法读取时不能保存。</p>
          </DraftModal>
        );
      })()}

      {weightDraft && (() => {
        const fields = [
          ["device", "设备指纹权重", "设备指纹 / 浏览器指纹 / 应用实例"],
          ["payment", "支付工具权重", "银行卡 / 钱包 / 收款工具"],
          ["ip", "IP 权重", "同出口 IP / 网段"],
        ] as const;
        const fieldProblem = (key: WeightKey) => {
          if (weightDraft.bad[key]) return "不是有效数字";
          if (!weightDraft[key].trim()) return "没有填，不填不算 0";
          const value = numberValue(weightDraft[key]);
          return value >= 0 && value <= 1 ? undefined : "要在 0 到 1 之间";
        };
        const firstProblem = fields.flatMap(([key, label]) => { const problem = fieldProblem(key); return problem ? [`${label}${problem}`] : []; })[0];
        // 合计和有没有改动都按实际发送的两位小数算，不按框里的原始数字。
        const sent = fields.map(([key]) => Number(numberValue(weightDraft[key]).toFixed(2)));
        const total = sent.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
        const totalOk = Math.abs(total - 1) <= 0.001;
        const current = parseLinkWeight(weightDraft.param.value);
        const changed = fields.some(([key], index) => sent[index] !== Number(current[key]));
        const updateDraft = (patch: Partial<WeightDraft>) => setWeightDraft((draft) => draft ? { ...draft, ...patch } : draft);
        const busy = draftSubmitting === "weight";
        const help = K1_PARAM_HELP.linkWeight;
        return (
          <DraftModal title={`调整${riskParamName(weightDraft.param)}`} icon={SlidersHorizontal} effect={IMMEDIATE_EFFECT} wide busy={busy} saveLabel="确认修改"
            explain={[{ k: "怎么算", v: "每种依据按同用账户数给分，乘权重后相加，取组里关联最强的一对账户。" }, { k: "怎么填", v: help.how }, { k: "生效时间", v: help.when }]}
            blocked={firstProblem ?? (!totalOk ? "三项合计必须等于 1.00" : !changed ? "保存值和当前值一样，没有改动" : undefined)}
            reason={weightDraft.reason} placeholder="例如：误判多来自同一网络，降低 IP 权重、提高设备指纹权重" {...draftAttempt} policy={reasonPolicy} policyFailed={reasonPolicyFailed} error={draftError}
            onReason={(next) => updateDraft({ reason: next })} onClose={() => setWeightDraft(null)} onSave={saveWeightDraft}>
            {/* 三个值都要填，现在值跟在字段名后面，输入框里是正在填的内容（VS-103）。 */}
            <div className="rd-form-grid" data-cols="3">
              {fields.map(([key, label, fieldHelp]) => (
                <Field key={key} label={label} explain={fieldHelp} hint={`现在 ${current[key]}`} error={fieldError(fieldProblem(key), true, key)}>
                  {(control) => <Input {...control} type="number" min={0} max={1} step={0.05} disabled={busy} value={weightDraft[key]} onChange={(event) => updateDraft({ [key]: event.target.value } as Partial<WeightDraft>)}
                    onInput={(event) => { const { badInput } = event.currentTarget.validity; setWeightDraft((draft) => draft && { ...draft, bad: { ...draft.bad, [key]: badInput } }); }} onBlur={() => { touch(key); touch("total"); }} placeholder="0.00 - 1.00" />}
                </Field>
              ))}
            </div>
            {!firstProblem && <p className={!totalOk && (touched.submit || touched.total) ? "rd-form-error" : "rd-note"}>合计 {total.toFixed(2)}，要等于 1.00</p>}
            {/* 改了会怎样写在块的最下面（VS-103），和允许名单框一个位置。 */}
            <p className="rd-note">系统下次检查时按新权重重算关联程度；只影响建议冻结的提示，不改账户组状态。</p>
          </DraftModal>
        );
      })()}

      {verifiedRelease.dialog}
      {closing && <FundClosureModal label={closing.label} createdAt={closing.createdAt} offer={eCommandClosureOffer(investigationResults[closing.commandKey], isRetryExpired(closing))}
        onClose={() => setClosing(null)} onSubmit={async evidence => { await checkInvestigation(closing, evidence); setClosing(null); }} />}
    </>
  );
}

"use client";

import { parseCustomerPhoneFields } from "@/lib/admin/customer-phone";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Coins, FileCheck2, HandCoins, Receipt, RotateCcw, Undo2 } from "lucide-react";
import {
  BlockState, Button, Cell, Change, ConfigList, ConfigRow, Decision, Drawer, Fact, Facts, Field, Fold, Input, IrreversibleTag, JudgmentPoints, KeyValues, Notice, Select, StatusTag, Steps,
  Table, Td, Textarea, Th, Tr,
} from "@/app/components/rd";
import type { KeyValueRow, StateTone } from "@/app/components/rd";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { adminAuthLifecycleEpoch, adminAuthActivityAllowed } from "@/lib/admin/auth-lifecycle";
import { d1PendingObjectReason, DOutcomeUnknownError, DRequestError, type D1RelatedObject } from "@/lib/admin/d-client";
import { ADMIN_ERROR_MESSAGES, displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { ConfirmReadConflict } from "@/lib/admin/h-conflict-review";
import { EXCEPTION_STATE as STATE, ExceptionPageInvalidError, feeApprovalStateLabel, REFUND_FEE_MODE as MODE, readRefundFeePolicy, readRefundFeeCases, exceptionChallengeId, exceptionCommand, exceptionFee, exceptionId, exceptionList, exceptionObject, exceptionRead, exceptionVersion, getCregisExceptionErrorMessage, getCregisRefundHoldReasons, getCregisUser, isCregisRefundInProgress, isExceptionId, parseCregisUser,
  type CregisUser, type ExceptionPage, type ExceptionRecord, type ExceptionRequestScope } from "@/lib/admin/cregis-exceptions";
import { d1UserIdFromInput } from "@/lib/admin/d1-user-identity";
import { compareEditDecimals, type OperatorBriefKind } from "../design-kit";
import type { DCtx } from "./types";
import { D1ErrorInfo, D1MakerInline, LongValue, d1MakerText, fixedCatAmount, usdt, zoneLabel, type LongValueKind } from "./d1-shared";
import { formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { D1AdvisorCell, D1AdvisorTh, D1UserBlock, D1UserCell, D1UserText, useAdvisorColumn } from "./d1-user";
import { useD1UserDetailHref } from "@/lib/nav/use-d1-user-detail-href";
import { amountDisplay } from "@/lib/format";

const caseSizes = (kind: CaseKind) => kind === "refund" ? [20, 50] : [20, 50, 100];
const EMPTY: ExceptionPage = { records: [], hasMore: false, nextBeforeId: null };
const ACTION: Record<string, string> = { REVERSE: "核实重组并冲正", RESTORE: "原入金恢复后还原账务", RELEASE_HOLD: "解除本事件误报冻结", COLLECT_DEBT: "追偿本事件欠款", UNFREEZE: "检查并解除本事件账户冻结" };
const label = (value: unknown) => value == null || value === "" ? "—" : String(value);
/** 金额按全站写法（amountDisplay）；读不到写「—」。 */
const amount = (value: unknown) => value == null || value === "" ? "—" : amountDisplay(String(value));
/** 地址、哈希按 TX-29 省略、能复制；没有值写「—」，事实区照常弱化。 */
const long = (value: unknown, kind: LongValueKind, name: string) => value == null || value === "" ? "—" : <LongValue value={String(value)} kind={kind} label={name} />;
const stateOf = (row: ExceptionRecord) => String(row.state ?? row.status);
const stateTone = (row: ExceptionRecord): StateTone => ["MAKER_DONE", "PROPOSED", "OPEN", "UNKNOWN", "DEBT_OPEN", "FAILED_NO_TRANSFER", "INVESTIGATING", "REVERSED_DEBT"].includes(stateOf(row)) ? "warn"
  : ["COMPLETED", "RESOLVED", "CREDITED", "REVERSED", "RELEASED", "RESTORED"].includes(stateOf(row)) ? "ok" : ["REJECTED", "CANCELLED", "CANCELLED_LATE_EVIDENCE"].includes(stateOf(row)) ? "done" : "progress";
const waitsReview = (row: ExceptionRecord) => ["MAKER_DONE", "PROPOSED"].includes(stateOf(row));
/** 已批准的退款被资金风险挡住、还没发出（B242、B252）。 */
const riskHeld = (row: ExceptionRecord) => stateOf(row) === "APPROVED" && row.lastError === "CREGIS_REFUND_DISPATCH_RISK_HOLD";
const feePolicyChanged = (row: ExceptionRecord, policy: ExceptionRecord) =>
  typeof row.expectedPolicyVersion === "number" && row.expectedPolicyVersion !== policy.version;
const isMaker = (row: ExceptionRecord, adminId: unknown) => String(row.makerId) === String(adminId);
const FEE_POLICY_STALE = "手续费规则在这条申请之后改过，这条申请已过期；请拒绝它，需要时重新申请";
const REFUND_REQUOTE_REJECTIONS = new Set([
  "CREGIS_REFUND_EVIDENCE_CHANGED",
]);
const REFUND_RESIGN_REJECTIONS = new Set([
  "CREGIS_EXCEPTION_CHALLENGE_INVALID_OR_EXPIRED", "CREGIS_EXCEPTION_EVIDENCE_EXPIRED",
  "CREGIS_EXCEPTION_EVIDENCE_CHANGED", "CREGIS_EXCEPTION_CHAIN_CHANGED", "CREGIS_EXCEPTION_SIGNATURE_INVALID",
]);
/** 原路退款被拒后，确认框里写下一步：先关掉框，再点抽屉里的哪个按钮（ISS-04、D1R2-01）。 */
const REFUND_NEXT_STEP = {
  "recheck-quote": "先关掉这个框，按原路退款抽屉里的提示重新核对报价。",
  "sign-again": "先关掉这个框，在原路退款抽屉里点「生成钱包签名原文」。",
  "source-blocked": "先关掉这个框，再按上面说的处理。",
} as const;
/** 被拒后刷新时手续费没读到：抽屉里生成、核对、提交都停了，确认框先叫人去重读手续费（accept4 Gate 4、review5 R5-01）。 */
const REFUND_FEE_UNREAD_NEXT_STEP = "手续费没读到：关掉这个框和抽屉，在「退款手续费」点重试，读到后再打开原路退款。";
/** 抽屉里这一步的标题，按 fix2 的三种恢复方式分开写（N02）。 */
const REFUND_STEP_TITLE = {
  "recheck-quote": "原报价已作废，要重新核对",
  "sign-again": "原签名证明已失效，要重新生成并签名",
  "source-blocked": "这笔现在不能原路退款",
} as const;
/** 这笔现在退不了：重新签名、重新核对都过不了，抽屉里不留能点的下一步（手续费没配置、净额不为正也在这里，uifix4 C01）。 */
const REFUND_SOURCE_REJECTIONS = new Set([
  "CREGIS_REFUND_FEE_NOT_CONFIGURED", "CREGIS_REFUND_NET_NOT_POSITIVE",
  "CREGIS_EXCEPTION_SOURCE_CHANGED", "CREGIS_EXCEPTION_SOURCE_MISSING", "CREGIS_REFUND_SOURCE_NOT_ELIGIBLE",
  "CREGIS_EXCEPTION_OWNER_CONFLICT", "CREGIS_EXCEPTION_SOURCE_ALREADY_ATTRIBUTED", "CREGIS_EXCEPTION_CHALLENGE_USED",
]);

/** 已批准的退款发送前，系统按这几项核对（后端 requireDispatchSafe，copy4 F01、F02）；底栏不承诺处理完哪一项就会发送。 */
const REFUND_RISK_HOLD_NOTE = "这张工单不用再操作。挡住它的风险都解除后，系统会自动重试发送。";
/** B252：后端给了本轮挡住发送的项时，详情逐项写是什么、去哪看（uifix6）；按这个顺序列，认不出的码单独一行。 */
const REFUND_HOLD_REASON: Record<string, string> = {
  OTHER_CRITICAL_ALERT: "有没解除的紧急告警，到「收款状态」点「查看最近对账与告警」看",
  TRANSPORT_NOT_CONFIGURED: "这个网络的出款未就绪，到「收款状态」看，联系值班人员核对接入",
  CRITICAL_DEPOSIT: "有入金在链重组调查中或和收款服务冲突，到「入金待人工处理」和「重组事件」看",
  DISPUTED_DELIVERY: "有失败、不符或冲突的回调，到「异常」列表看",
  OTHER_UNRESOLVED: "别的异常没处理完（含「系统处理中」），到「异常」列表看",
  OTHER_ACTIVE_REFUND: "别的退款在发送、等链确认或结果未知，到「退款工单」看",
  GATE_EMERGENCY: "USDT 已紧急停用，到「通道管理」看",
  GATE_BUSY: "系统正在创建收款地址，建完后会自动重新核对",
  GATE_MISSING: "收款开关设置缺失，联系值班人员",
};
/** 后端没给命中的项（旧后端，或还没重新核对）时，底栏问号列出全部可能和去向（review5 R5-04）。 */
const REFUND_RISK_HOLD_EXPLAIN = <>
  <p>有下面任一项，系统都先不发送：</p>
  {Object.values(REFUND_HOLD_REASON).map(line => <p key={line}>· {line}</p>)}
  <p>看不出是哪项，联系值班人员。</p>
</>;
/** 列出了挡住的项时，底栏问号只说这些项是什么时候核对的。 */
const REFUND_RISK_HOLD_LISTED_EXPLAIN = "上方「挡住发送」是系统最近一次核对的结果。系统会定时重新核对，刷新本页看最新的。";
/** 重新生成原文时链上记录还是对不上：这笔现在退不了，不再叫人重新生成（fix3 D1R3-03）。 */
const REFUND_CHAIN_STILL_CHANGED = "重新生成后链上记录仍和这笔入金对不上；联系值班人员核对。";

export function getCregisRefundRecovery(failure: unknown) {
  if (!(failure instanceof DRequestError) || (failure.status !== 409 && failure.code !== 409) || !failure.reasonCode) return undefined;
  if (REFUND_REQUOTE_REJECTIONS.has(failure.reasonCode)) return "recheck-quote";
  if (REFUND_RESIGN_REJECTIONS.has(failure.reasonCode)) return "sign-again";
  if (REFUND_SOURCE_REJECTIONS.has(failure.reasonCode)) return "source-blocked";
}
type RefundRecovery = keyof typeof REFUND_STEP_TITLE;
type ProofFailure = { step: "prepare" | "preview"; tone: "danger" | "warn"; unknown: boolean; text: string; recovery?: RefundRecovery };
type RefundSourceBlock = ProofFailure & { recovery: "source-blocked"; reasonCode: string };

const feeFormValues = (policy: ExceptionRecord) => ({
  mode: String(policy.mode),
  fee: policy.mode === "FIXED_USDT" ? String(policy.feeUsdt ?? "0") : "0",
});
type FeeFormValues = ReturnType<typeof feeFormValues>;

type ClaimAction = "LOW_AMOUNT_CREDIT" | "CLAIM_CREDIT" | "REFUND_ORIGIN";
export type ClaimSource = {
  sourceType: "EVENT" | "OBSERVATION"; sourceId: string; title: string; network: "BEP20" | "ERC20" | "TRC20" | null;
  allowedActions: readonly [ClaimAction, ...ClaimAction[]]; user: CregisUser | null; cid?: string;
};
export type RecoveredChallenge = { request: ExceptionRecord; challenge: ExceptionRecord };
type CaseKind = "claim" | "refund" | "incident" | "reorg";
const CASE_TITLE: Record<CaseKind, string> = { claim: "认领工单", refund: "退款工单", incident: "重组事件", reorg: "重组处置提案" };
const CASE_PATH: Record<CaseKind, string> = { claim: "/exception-claims", refund: "/refunds/cases", incident: "/reorg/incidents", reorg: "/reorg/proposals" };
type ExceptionReads = Record<CaseKind, ExceptionPage> & { fee: ExceptionRecord | null; feeCases: ExceptionRecord[] };
type ReadSection = keyof ExceptionReads;
const EMPTY_READS: ExceptionReads = { fee: null, feeCases: [], refund: EMPTY, claim: EMPTY, incident: EMPTY, reorg: EMPTY };

const sectionReaders: { [K in ReadSection]: (scope: ExceptionRequestScope, limit?: number) => Promise<ExceptionReads[K]> } = {
  fee: readRefundFeePolicy,
  feeCases: readRefundFeeCases,
  refund: (scope, limit) => exceptionList(CASE_PATH.refund, undefined, scope, limit),
  claim: (scope, limit) => exceptionList(CASE_PATH.claim, undefined, scope, limit),
  incident: (scope, limit) => exceptionList(CASE_PATH.incident, undefined, scope, limit),
  reorg: (scope, limit) => exceptionList(CASE_PATH.reorg, undefined, scope, limit),
};

async function readSection<K extends ReadSection>(section: K, scope: ExceptionRequestScope, limit?: number): Promise<{ value: ExceptionReads[K]; error?: string }> {
  try {
    return { value: await sectionReaders[section](scope, limit) };
  } catch (failure) {
    return { value: EMPTY_READS[section], error: displayAdminReadError(failure) };
  }
}

const CASE_AMOUNT_KEYS = new Set(["gross", "fee", "net", "debt"]);
function caseRows(row: ExceptionRecord): KeyValueRow[] {
  const userId = row.d1User === undefined ? row.userId ?? row.targetUserId ?? row.claimantUserId : row.d1User?.userId;
  const facts: Array<[string, string, unknown, LongValueKind?]> = [
    ["user", "用户", userId],
    ["gross", "毛额（USDT）", row.grossAmount], ["fee", "费用（USDT）", row.feeAmount], ["net", "净额（USDT）", row.netAmount],
    ["return", "原转出地址", row.returnAddress, "address"], ["cid", "收款服务订单编号", row.providerCid, "whole"],
    ["debt", "待追偿（USDT）", row.outstandingDebt], ["evidence", "证据摘要", row.evidenceHash, "hash"], ["reason", "理由", row.reason], ["error", "待核查原因", row.lastError],
  ];
  return facts.filter(([, , value], index) => index < 4 || value != null && value !== "").map(([key, name, value, kind]) => ({ key, label: name,
    // 毛额、费用、净额、待追偿四格按全站金额写法；ID、地址、证据、理由照原文（F06）。
    // 有用户信息时写「昵称 用户编码」（D1UserText），旧后端照旧写系统编号，没有用户写「—」。
    value: key === "user" && row.d1User ? <D1UserText row={row.d1User} /> : key === "error" ? <CaseFailure code={label(value)} /> : kind && value != null ? <LongValue value={label(value)} kind={kind} label={name} /> : CASE_AMOUNT_KEYS.has(key) ? amount(value) : label(value), mono: !!kind && value != null }));
}

function CaseFailure({ code, unknownHold = [] }: { code: string; unknownHold?: string[] }) {
  const message = getCregisExceptionErrorMessage(code) ?? "原因待核对，请联系值班人员。";
  return <>{message}<D1ErrorInfo label="核查说明" explanation="请核对工单和对应的转账记录。"
    raw={<><p>错误码 {code}</p>{unknownHold.length > 0 && <p>原因码 {unknownHold.join("、")}</p>}</>} /></>;
}

type OperationsProps = {
  canManage: boolean; openActionConfirm: DCtx["openActionConfirm"]; sources: ClaimSource[];
  claim: ClaimSource | null; onClaimClose: () => void; onLowAmountReview: (source: ClaimSource) => void;
  onChanged: () => void; onPendingChanged: () => void; reviewPending: boolean;
  onReadRefundCases: (records: ExceptionRecord[]) => void;
  lowAmountLookupNote?: string; lowAmountLookupBusy: boolean;
  recoveredChallenge?: RecoveredChallenge | null;
};
export function CregisExceptionOperations(props: OperationsProps) {
  const session = useAdminAuth(state => state.session), epoch = useAdminAuth(state => state.authEpoch);
  if (!session?.authorities.includes("finance_d1_read")) return null;
  return <OwnedExceptionOperations key={`${session.adminId}:${epoch}:${adminAuthLifecycleEpoch()}:${props.canManage}:${session.authorities.join("|")}`}
    {...props} owner={session.adminId} ownerEpoch={epoch} />;
}
function OwnedExceptionOperations({ canManage, openActionConfirm, sources, claim, onClaimClose, onLowAmountReview, onChanged, onPendingChanged, reviewPending, onReadRefundCases, lowAmountLookupNote, lowAmountLookupBusy, recoveredChallenge, owner, ownerEpoch }: OperationsProps & { owner: number; ownerEpoch: number }) {
  const session = useAdminAuth(state => state.session);
  const canRefund = canManage && (session?.authorities ?? []).includes("finance_d2_withdrawal_approve");
  const lifecycleEpoch = useRef(adminAuthLifecycleEpoch()).current;
  const live = useRef(true);
  const assertOwner = useCallback((write = false, refund = false) => {
    const current = useAdminAuth.getState();
    const rights = current.session?.authorities ?? [];
    if (!live.current || !current.isAuthenticated || current.session?.adminId !== owner || current.authEpoch !== ownerEpoch
        || adminAuthLifecycleEpoch() !== lifecycleEpoch || !adminAuthActivityAllowed()
        || !rights.includes("finance_d1_read") || write && (!canManage || !rights.includes("finance_d1_channel_manage"))
        || refund && !rights.includes("finance_d2_withdrawal_approve"))
      throw new Error("登录身份或权限已变化，请重新打开异常处置后核对");
  }, [owner, ownerEpoch, lifecycleEpoch, canManage]);
  const owns = useCallback(() => { try { assertOwner(); return true; } catch { return false; } }, [assertOwner]);
  const pageReads = useRef<AbortController | null>(null);
  const scopeFor = useCallback((write = false, refund = false): ExceptionRequestScope => ({
    authEpoch: lifecycleEpoch, assertOwner: () => assertOwner(write, refund),
    signal: write ? undefined : pageReads.current?.signal,
  }), [assertOwner, lifecycleEpoch]);
  const [data, setData] = useState(EMPTY_READS);
  const { fee: policy, feeCases: policyCases, refund: refunds, claim: claims, incident: incidents, reorg: reorgCases } = data;
  /** 六个读取各管各的：哪个失败只影响依赖它的部分，别的照常显示（D1-C95、S07）。 */
  const [errors, setErrors] = useState<Partial<Record<ReadSection, string>>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!loading && !errors.refund) onReadRefundCases(refunds.records);
  }, [errors.refund, loading, onReadRefundCases, refunds.records]);
  const [busy, setBusy] = useState(false);
  const [loadingMoreKind, setLoadingMoreKind] = useState<CaseKind | null>(null);
  const [opened, setOpened] = useState<{ kind: CaseKind; id: string } | null>(null);
  /** 四张处置表各自「加载更早」失败的原因，留在各自按钮旁，再点就是重试（ST-10，同入金复核工单）。 */
  const [moreErrors, setMoreErrors] = useState<Partial<Record<CaseKind, string>>>({});
  const refreshEpoch = useRef(0);
  const refreshing = useRef(false);
  const activeRetries = useRef(new Set<ReadSection>());
  const [retrying, setRetrying] = useState<ReadonlySet<ReadSection>>(() => new Set());
  const mutationLock = useRef(false);
  /** 最近一次整页刷新有没有读到退款手续费；退款被拒后确认框按它写下一步。 */
  const feeReadable = useRef(true);
  const feeFormKey = useRef(0);
  const userHref = useD1UserDetailHref();
  /** 四张表各自决定出不出「专属客服」列，只看这张表里有用户的行（没有用户的行不算旧后端）。 */
  const usersOf = (page: ExceptionPage) => page.records.map(getCregisUser).filter(user => user !== null);
  const advisorColumn: Record<CaseKind, ReturnType<typeof useAdvisorColumn>> = {
    claim: useAdvisorColumn(usersOf(claims)), refund: useAdvisorColumn(usersOf(refunds)),
    incident: useAdvisorColumn(usersOf(incidents)), reorg: useAdvisorColumn(usersOf(reorgCases)),
  };

  const ownsRead = useCallback((epoch: number) =>
    epoch === refreshEpoch.current && owns() && adminAuthLifecycleEpoch() === lifecycleEpoch, [owns, lifecycleEpoch]);

  const limits = useRef<Record<CaseKind, number>>({ claim: 20, refund: 20, incident: 20, reorg: 20 });
  const refresh = useCallback(async (readback = false) => {
    const scope = scopeFor(); scope.assertOwner();
    if (readback) scope.signal = undefined;
    const epoch = ++refreshEpoch.current;
    refreshing.current = true;
    setLoading(true); setError(""); setMoreErrors({});
    const [p, pc, rf, cl, ri, rc] = await Promise.all([
      readSection("fee", scope), readSection("feeCases", scope), readSection("refund", scope, limits.current.refund),
      readSection("claim", scope, limits.current.claim), readSection("incident", scope, limits.current.incident), readSection("reorg", scope, limits.current.reorg),
    ]);
    if (!ownsRead(epoch)) return;
    feeReadable.current = p.value !== null;
    setData({ fee: p.value, feeCases: pc.value, refund: rf.value, claim: cl.value, incident: ri.value, reorg: rc.value });
    setErrors({ fee: p.error, feeCases: pc.error, refund: rf.error, claim: cl.error, incident: ri.error, reorg: rc.error });
    refreshing.current = false;
    setLoading(false);
    if (p.value !== null && pc.error === undefined) return { policy: p.value, cases: pc.value };
  }, [scopeFor, ownsRead]);
  useEffect(() => {
    live.current = true;
    pageReads.current = new AbortController();
    void refresh();
    return () => { live.current = false; refreshEpoch.current++; pageReads.current?.abort(); };
  }, [refresh]);

  const retrySection = async (section: ReadSection, size?: number) => {
    if (refreshing.current || activeRetries.current.has(section) || !owns()) return;
    const epoch = refreshEpoch.current;
    activeRetries.current.add(section);
    setRetrying(new Set(activeRetries.current));
    try {
      const kind = section === "fee" || section === "feeCases" ? null : section;
      if (kind && size !== undefined) {
        if (!caseSizes(kind).includes(size)) return;
        limits.current[kind] = size;
        setMoreErrors(previous => ({ ...previous, [kind]: "" }));
      }
      const result = await readSection(section, scopeFor(), kind ? limits.current[kind] : undefined);
      if (!ownsRead(epoch)) return;
      setData(previous => ({ ...previous, [section]: result.value }));
      setErrors(previous => ({ ...previous, [section]: result.error }));
    } finally {
      activeRetries.current.delete(section);
      if (owns()) setRetrying(new Set(activeRetries.current));
    }
  };

  const mutate = async (path: string, body: ExceptionRecord, relatedObject?: D1RelatedObject, feeApprovalCaseId?: string) => {
    const scope = scopeFor(true, path.startsWith("/refunds")); scope.assertOwner();
    if (mutationLock.current) throw new Error("上一项操作仍在处理，请先核对结果");
    mutationLock.current = true; setBusy(true);
    let feeConflict: "approval" | "pending" | undefined;
    let refreshed: Awaited<ReturnType<typeof refresh>>;
    try {
      await exceptionCommand(path, body, scope, relatedObject); scope.assertOwner();
    } catch (failure) {
      if (failure instanceof DRequestError && feeApprovalCaseId && failure.reasonCode === "CREGIS_REFUND_STATE_CONFLICT") {
        feeConflict = "approval";
      } else if (failure instanceof DRequestError && failure.status === 409
        && path === "/refunds/fee-policy/cases" && failure.reasonCode === "CREGIS_REFUND_POLICY_CASE_PENDING") {
        feeConflict = "pending";
      } else {
        throw failure;
      }
    } finally {
      mutationLock.current = false;
      if (owns()) { setBusy(false); onChanged(); refreshed = await refresh(true); }
    }
    if (feeConflict === "pending") {
      const refreshNote = refreshed ? "页面已刷新，等那一条处理完再改" : "页面没刷新成功，请手动刷新后核对";
      throw new ConfirmReadConflict({
        readLatest: async () => { await refresh(true); },
        preserveReason: true,
        disabledReason: "已有待复核的手续费调整，等那一条处理完再改",
        renderNotice: () => <Notice tone="warn">已有待复核的手续费调整，这次没有提交；{refreshNote}</Notice>,
      });
    }
    if (feeConflict === "approval") {
      const proposal = refreshed?.cases.find(row => row.id === feeApprovalCaseId);
      const state = proposal && stateOf(proposal);
      let message = "这条申请没有通过；" + (refreshed ? "页面已刷新，请核对后再处理" : "页面没刷新成功，请手动刷新后核对");
      if (state === "RESOLVED" || state === "REJECTED" || state === "CANCELLED") {
        message = `这条申请已经被处理（${feeApprovalStateLabel(state)}），页面已刷新`;
      } else if (refreshed && proposal && waitsReview(proposal) && feePolicyChanged(proposal, refreshed.policy)) {
        message = "手续费规则已经变了，这条申请没有通过；页面已刷新，请看最新规则";
      }
      throw new ConfirmReadConflict(undefined, message, true);
    }
  };
  const readBlock = loading ? "正在加载最新数据" : busy ? "正在提交" : undefined;
  const approval = <StatusTag tone="progress" filled>另一位管理员复核后生效</StatusTag>;
  const confirm = (spec: { kind: OperatorBriefKind; action: string; title: string; path: string; body: ExceptionRecord; relatedObject?: D1RelatedObject; detail: string; confirmLabel: string; danger?: boolean; review?: boolean; facts?: React.ReactNode; completion?: string; feeApprovalCaseId?: string; onRefundRejected?: (error: unknown) => void }) => {
    const held = d1PendingObjectReason(`/cregis${spec.path}`, spec.body, spec.relatedObject);
    if (held) { setError(held); return; }
    openActionConfirm({ briefKind: spec.kind,
    action: spec.action, title: spec.title, detail: spec.detail, reasonMin: 10, reasonMax: 200, confirmLabel: spec.confirmLabel, confirmTone: spec.danger ? "danger" : "primary",
    effect: spec.review ? <><StatusTag tone="progress" filled>立即生效</StatusTag>{spec.danger && spec.kind === "funds" && spec.confirmLabel === "确认复核" && <IrreversibleTag />}</> : approval, facts: spec.facts,
    completionCopy: spec.completion ?? (spec.review ? "复核通过后系统会再次独立核验，再执行。" : "提交后需另一位管理员复核才执行。"),
    run: async reason => {
      try {
        await mutate(spec.path, { ...spec.body, reason }, spec.relatedObject, spec.feeApprovalCaseId);
      } catch (failure) {
        const recovery = spec.onRefundRejected && getCregisRefundRecovery(failure);
        if (spec.onRefundRejected && recovery) {
          if (owns()) spec.onRefundRejected(failure);
          const next = recovery !== "source-blocked" && !feeReadable.current ? REFUND_FEE_UNREAD_NEXT_STEP : REFUND_NEXT_STEP[recovery];
          throw new ConfirmReadConflict(undefined, `${displayAdminError(failure)}${next}`, true);
        }
        throw failure;
      }
    },
  }); };
  const rereadingCase = (kind: CaseKind) => loading || retrying.has(kind);
  const pageMore = async (kind: CaseKind, page: ExceptionPage) => {
    if (busy || rereadingCase(kind) || activeRetries.current.has(kind)) return;
    const scope = scopeFor(); scope.assertOwner();
    setBusy(true); setLoadingMoreKind(kind); setMoreErrors(previous => ({ ...previous, [kind]: "" }));
    try {
      const next = await exceptionList(CASE_PATH[kind], page.nextBeforeId ?? undefined, scope, limits.current[kind]);
      scope.assertOwner();
      setData(previous => ({ ...previous, [kind]: { ...next, records: [...page.records, ...next.records] } }));
    }
    catch (failure) {
      if (!owns()) return;
      // 更早的一批内容结构不对：这一块按读取失败处理，清掉已显示的行、停掉依赖它的操作（D1 PRD §6.1、ST-37，review5 R5-05）；没读到仍按续页失败处理（ST-10）。
      if (failure instanceof ExceptionPageInvalidError) {
        setData(previous => ({ ...previous, [kind]: EMPTY }));
        setErrors(previous => ({ ...previous, [kind]: displayAdminReadError(failure) }));
      } else setMoreErrors(previous => ({ ...previous, [kind]: displayAdminReadError(failure) }));
    }
    finally { if (owns()) { setBusy(false); setLoadingMoreKind(null); } }
  };
  const feeCasesPath = "/refunds/fee-policy/cases";
  const openFeeForm = (base: ExceptionRecord, review?: { before: FeeFormValues; draft: FeeFormValues }) => {
    const current = feeFormValues(base);
    openActionConfirm({
      formKey: ++feeFormKey.current,
      briefKind: "config", action: "提议异常退款费用规则", title: "配置退款手续费", confirmLabel: "提交审批", effect: approval,
      completionCopy: "提案提交后，须由另一位管理员复核才生效", detail: "另一位管理员复核后仅对新工单生效，已有工单保留原毛额、费用与净额快照。",
      reasonMin: 10, reasonMax: 200, businessForm: { kind: "multi-field", requireAnyChange: true, fields: [
        { key: "mode", label: "退款费用方式", inputKind: "select", current: current.mode, options: Object.keys(MODE), optionLabels: MODE, required: true, showDiff: true, help: `现在：${MODE[current.mode]}` },
        { key: "fee", label: "固定扣费（USDT）", current: current.fee, inputKind: "text", help: current.mode === "FIXED_USDT" ? `现在 ${amountDisplay(current.fee)} USDT` : "现在不扣固定费", visibleWhen: { key: "mode", equals: "FIXED_USDT" }, pattern: "^(0|[1-9][0-9]{0,11})(\\.[0-9]{1,6})?$", patternMessage: "填不小于 0 的数，最多六位小数", required: true },
      ] },
      getPendingBusinessValue: review ? () => review.draft : undefined,
      facts: review && <Facts>
        <Fact k="现在的退款费用方式"><Change from={MODE[review.before.mode]} to={MODE[current.mode]} /></Fact>
        <Fact k="现在的固定扣费（USDT）"><Change from={amountDisplay(review.before.fee)} to={amountDisplay(current.fee)} /></Fact>
      </Facts>,
      run: async (reason, _value, form) => {
        const mode = form?.mode ?? "";
        const fee = exceptionFee(mode, form?.fee ?? "");
        try {
          await mutate(feeCasesPath, { expectedVersion: exceptionVersion(base.version), mode, feeUsdt: fee, reason });
        } catch (failure) {
          if (!(failure instanceof DRequestError) || failure.status !== 409 || failure.reasonCode !== "CREGIS_REFUND_STATE_CONFLICT") throw failure;
          throw new ConfirmReadConflict({
            preserveReason: true,
            renderNotice: readLatest => <Notice tone="warn" action={<Button size="sm" onClick={readLatest}>加载最新</Button>}>
              手续费规则已经被别人改过，这次没有提交。
            </Notice>,
            readLatest: async () => {
              const scope = scopeFor(true, true);
              const latest = await readRefundFeePolicy(scope);
              scope.assertOwner();
              const next = feeFormValues(latest);
              const draft = {
                mode: mode === current.mode ? next.mode : mode,
                fee: mode === "FIXED_USDT" && compareEditDecimals(fee, current.fee) !== 0 ? fee : next.fee,
              };
              setData(previous => ({ ...previous, fee: latest }));
              setErrors(previous => ({ ...previous, fee: undefined }));
              openFeeForm(latest, { before: current, draft });
              return false;
            },
          });
        }
      },
    });
  };
  const configureFee = () => { if (policy) openFeeForm(policy); };
  const recover = (row: ExceptionRecord, path: string) => openActionConfirm({ briefKind: "record", action: "核对并恢复原退款单 CID", title: "核对原单 CID", confirmLabel: "确认核对", effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
    completionCopy: "只核对原退款单，不重新发送退款", detail: "只核对原业务号、返款地址及净额，不重新发送退款。",
    facts: <Facts><Fact k="退款工单"><span data-mono>#{label(row.id)}</span></Fact><Fact k="原转出地址">{long(row.returnAddress, "address", "原转出地址")}</Fact><Fact k="净额">{amount(row.netAmount)} USDT</Fact></Facts>,
    reasonMin: 10, reasonMax: 200, businessForm: { kind: "multi-field", fields: [{ key: "cid", label: "收款服务原单 CID", inputKind: "text", required: true, pattern: "^[1-9][0-9]{0,18}$", patternMessage: "CID 只能是数字", maxLength: 19 }] },
    run: (reason, _v, form) => mutate(path, { expectedVersion: exceptionVersion(row.version), providerCid: exceptionId(form?.cid), reason }),
  });
  const proposeReorg = async (row: ExceptionRecord, action: string, path: string) => {
    const scope = scopeFor(true); scope.assertOwner();
    setBusy(true); setError("");
    try {
      const proof = await exceptionRead(`/reorg/incidents/${exceptionId(row.id)}/evidence?action=${action}`, scope); scope.assertOwner();
      const incidentUser = getCregisUser(row);
      confirm({ kind: action === "UNFREEZE" ? "security" : "funds", action: ACTION[action], title: ACTION[action], confirmLabel: "提交审批", path,
        body: { action, expectedVersion: exceptionVersion(row.version), evidenceHash: proof.evidenceHash },
        facts: <Facts><Fact k="原净入账" lead tone="role-1" unit="USDT">{amount(row.netAmount)}</Fact><Fact k="事件"><span data-mono>#{label(row.id)}</span></Fact><Fact k="用户">{incidentUser ? <D1UserText row={incidentUser} /> : "—"}</Fact><Fact k="待追偿">{amount(row.outstandingDebt)} USDT</Fact><Fact k="证据摘要">{long(proof.evidenceHash, "hash", "证据摘要")}</Fact></Facts>,
        // 执行摘要的说明只写事实区没写的（VS-105）：用户、金额、证据摘要都在上面。
        detail: "只处置本事件，不自动重开资金开关。" });
    } catch (failure) { if (owns()) setError(displayAdminError(failure)); }
    finally { if (owns()) setBusy(false); }
  };

  /** 每类工单在抽屉底部能做什么；发起人看不到复核按钮（D1-A46～A50）。 */
  const caseActions = (kind: CaseKind, row: ExceptionRecord) => {
    const base = `${CASE_PATH[kind]}/${row.id}`;
    const path = kind === "incident" ? `${base}/proposals`
      : kind === "refund" && stateOf(row) === "UNKNOWN" ? `${base}/recover`
      : kind === "refund" && stateOf(row) === "FAILED_NO_TRANSFER" ? `${base}/retry` : `${base}/decision`;
    const relatedObject = kind === "reorg" && isExceptionId(row.incidentId) ? { incidentId: row.incidentId } : undefined;
    const own = isMaker(row, session?.adminId);
    const net = <Fact k="净额" lead tone="role-1" unit="USDT">{amount(row.netAmount)}</Fact>;
    const makerFacts = <>
      <Fact k="发起人"><D1MakerInline identity={row.makerIdentity} name={row.makerName} fallback={label(row.makerId)} own={own} /></Fact>
      {row.reason != null && row.reason !== "" && <Fact k="发起理由">{label(row.reason)}</Fact>}
    </>;
    const actions: { key: string; label: string; danger?: boolean; primary?: boolean; run: () => void }[] = [];
    if (kind === "claim" && canManage && waitsReview(row) && !own) {
      const target = getCregisUser(row);
      const facts = <Facts>{net}<Fact k="认领工单"><span data-mono>#{label(row.id)}</span></Fact><Fact k="目标用户">{target ? <D1UserText row={target} /> : "—"}</Fact><Fact k="证据摘要">{long(row.evidenceHash, "hash", "证据摘要")}</Fact>{makerFacts}</Facts>;
      actions.push({ key: "approve", label: "复核认领", primary: true, run: () => confirm({ kind: "funds", review: true, danger: true, action: "复核认领入账", title: "复核认领入账", confirmLabel: "确认复核", path, body: { expectedVersion: exceptionVersion(row.version), decision: "APPROVE" }, facts,
        detail: "系统将再次独立核验原资金及钱包归属。", completion: "确认后系统再次核验归属，通过后净额入账到目标用户钱包，不能撤销。" }) });
      actions.push({ key: "reject", label: "拒绝", danger: true, run: () => confirm({ kind: "record", review: true, action: "拒绝认领", title: "拒绝认领", confirmLabel: "确认拒绝", path, body: { expectedVersion: exceptionVersion(row.version), decision: "REJECT" }, facts,
        detail: "", completion: "拒绝后这笔入金留在异常里，不入账。" }) });
    }
    if (kind === "refund" && canRefund) {
      const claimant = getCregisUser(row);
      const refundFacts = <>{net}<Fact k="退款工单"><span data-mono>#{label(row.id)}</span></Fact>{claimant && <Fact k="用户"><D1UserText row={claimant} /></Fact>}<Fact k="原转出地址">{long(row.returnAddress, "address", "原转出地址")}</Fact><Fact k="毛额">{amount(row.grossAmount)} USDT</Fact><Fact k="费用">{amount(row.feeAmount)} USDT</Fact><Fact k="证据摘要">{long(row.evidenceHash, "hash", "证据摘要")}</Fact></>;
      const facts = <Facts>{refundFacts}</Facts>;
      if (waitsReview(row) && !own) {
        const decisionFacts = <Facts>{refundFacts}{makerFacts}</Facts>;
        actions.push({ key: "approve", label: "复核退款", primary: true, run: () => confirm({ kind: "funds", review: true, danger: true, action: "复核链上原路退款", title: "复核原路退款", confirmLabel: "确认复核", path, body: { expectedVersion: exceptionVersion(row.version), decision: "APPROVE" }, facts: decisionFacts,
          detail: "", completion: "确认后按净额原路退回到原转出地址，钱转出后不能撤销。" }) });
        actions.push({ key: "reject", label: "拒绝", danger: true, run: () => confirm({ kind: "funds", review: true, danger: true, action: "拒绝退款", title: "拒绝退款", confirmLabel: "确认拒绝", path, body: { expectedVersion: exceptionVersion(row.version), decision: "REJECT" }, facts: decisionFacts,
          detail: "", completion: "拒绝后不退款，这笔入金留在异常里。" }) });
      }
      if (stateOf(row) === "MAKER_DONE" && own) actions.push({ key: "cancel", label: "撤回提案", danger: true, run: () => confirm({ kind: "funds", review: true, danger: true, action: "撤回退款提案", title: "撤回退款提案", confirmLabel: "确认撤回", path, body: { expectedVersion: exceptionVersion(row.version), decision: "CANCEL" }, facts,
        detail: "撤回尚未批准的原退款提案并释放其资金占用。", completion: "撤回尚未批准的原退款提案并释放其资金占用。" }) });
      if (stateOf(row) === "UNKNOWN" && !row.providerCid) actions.push({ key: "recover", label: "核对原单 CID", primary: true, run: () => recover(row, path) });
      if (stateOf(row) === "FAILED_NO_TRANSFER") actions.push({ key: "retry", label: "重新提案", primary: true, run: () => confirm({ kind: "funds", action: "重新提交退款审核", title: "重新提交退款审核", confirmLabel: "提交审批", path, body: { expectedVersion: exceptionVersion(row.version) }, facts,
        detail: "仅在原单已确认未转出后申请新工单，仍须另一位管理员重新复核。" }) });
    }
    if (kind === "incident" && canManage && Array.isArray(row.allowedActions)) {
      row.allowedActions.filter(action => typeof action === "string" && action in ACTION).forEach((action, index) =>
        actions.push({ key: String(action), label: ACTION[String(action)], primary: index === 0, run: () => void proposeReorg(row, String(action), path) }));
    }
    if (kind === "reorg" && canManage && waitsReview(row) && !own) {
      // 复核框和发起框看到的一样：净额、事件号、用户都写出来；提案列表还没带净额时这一行写「—」（OP-47、OP-69、TX-31）。
      const reorgUser = getCregisUser(row);
      const facts = <Facts>{row.netAmount != null ? net : <Fact k="净额">—</Fact>}<Fact k="事件">{row.incidentId == null ? "—" : <span data-mono>#{String(row.incidentId)}</span>}</Fact><Fact k="用户">{reorgUser ? <D1UserText row={reorgUser} /> : "—"}</Fact><Fact k="处置">{ACTION[String(row.action)] ?? label(row.action)}</Fact><Fact k="证据摘要">{long(row.evidenceHash, "hash", "证据摘要")}</Fact>{makerFacts}</Facts>;
      actions.push({ key: "approve", label: "复核处置", primary: true, run: () => confirm({ kind: row.action === "UNFREEZE" ? "security" : "funds", review: true, danger: true, action: `复核：${ACTION[String(row.action)] ?? "重组处置"}`, title: "复核重组处置", confirmLabel: "确认复核", path, relatedObject, body: { expectedVersion: exceptionVersion(row.version), decision: "APPROVE" }, facts,
        detail: "只处置本事件，其他冻结和资金开关保持原规则。" }) });
      actions.push({ key: "reject", label: "拒绝", danger: true, run: () => confirm({ kind: "record", review: true, action: "拒绝重组处置", title: "拒绝重组处置", confirmLabel: "确认拒绝", path, relatedObject, body: { expectedVersion: exceptionVersion(row.version), decision: "REJECT" }, facts,
        detail: "", completion: "拒绝后这次处置不执行，事件保持原样。" }) });
    }
    const pendingProposal = kind === "incident" && actions.length > 0
      ? reorgCases.records.find(proposal => stateOf(proposal) === "MAKER_DONE" && String(proposal.incidentId) === String(row.id))
      : undefined;
    const disabledReason = pendingProposal ? `这个事件已有待复核的处置提案 #${label(pendingProposal.id)}，先复核或拒绝它`
      : actions.length ? d1PendingObjectReason(`/cregis${path}`, undefined, relatedObject) : undefined;
    // 已批准的退款被资金风险挡住：这张工单不用再操作，风险都解除后系统自动重试发送（accept2 失败 B、copy4 F02）。
    const riskHold = kind === "refund" && riskHeld(row);
    // B252 命中项；空数组（还没重新核对）和旧后端没有这个字段时照旧在问号里列全部可能。
    const holdReasons = riskHold ? getCregisRefundHoldReasons(row) ?? [] : [];
    const note = disabledReason ?? (waitsReview(row) && own ? "你发起的，等另一位管理员复核" : riskHold ? REFUND_RISK_HOLD_NOTE : actions.length === 0 ? (canManage ? "这一条现在没有要你做的事" : "没有修改权限，只能查看") : undefined);
    return { actions, note, disabledReason, holdReasons, explain: riskHold ? (holdReasons.length ? REFUND_RISK_HOLD_LISTED_EXPLAIN : REFUND_RISK_HOLD_EXPLAIN) : undefined };
  };
  // 只读了一批时，数字只说已加载的，不说「都已处理」（ST-07、ST-10，review4 R4-02）。
  const caseSummary = (page: ExceptionPage, waiting: number, held: number, inProgress: number) => {
    const parts = [waiting ? `${waiting} 条等处理` : "", held ? `${held} 条发送被挡住` : "", inProgress ? `${inProgress} 条等待发送或链确认` : ""].filter(Boolean).join("，");
    if (page.hasMore) return parts ? `已加载 ${page.records.length} 条，其中 ${parts}` : `已加载的 ${page.records.length} 条都已处理，更早的展开后加载`;
    return parts ? `${parts}，共 ${page.records.length} 条` : `共 ${page.records.length} 条，都已处理`;
  };
  const caseFold = (kind: CaseKind, icon: typeof Coins) => {
    const page = data[kind];
    const waiting = page.records.filter(row => {
      if (kind === "incident") {
        // 已冲正且无欠款时，RESTORE 要等原入金恢复的证据；仍待解冻的事件要计入。
        // 已读到同事件待复核的处置提案（比如已冲正事件的还原提案）也算待处理，和提案折叠一致（F12）。
        return ["INVESTIGATING", "REVERSED_DEBT"].includes(stateOf(row))
          || (Array.isArray(row.allowedActions) && row.allowedActions.includes("UNFREEZE"))
          || reorgCases.records.some(proposal => stateOf(proposal) === "MAKER_DONE" && String(proposal.incidentId) === String(row.id));
      }
      return waitsReview(row) || ["OPEN", "UNKNOWN", "FAILED_NO_TRANSFER", "DEBT_OPEN"].includes(stateOf(row));
    }).length;
    // 已批准但被资金风险挡住的单单独计数、标异常并默认展开，不混进正常等待（DP-04、OP-151，review5 R5-03）。
    const held = kind === "refund" ? page.records.filter(riskHeld).length : 0;
    const inProgress = kind === "refund" ? page.records.filter(row => ["APPROVED", "SUBMITTING", "SENT"].includes(stateOf(row))).length - held : 0;
    const failure = errors[kind];
    // 重读中卡片写「正在加载…」，摘要跟着写、不再标红（ST-30、ST-31）。
    const rereading = rereadingCase(kind);
    return <Fold key={kind} title={CASE_TITLE[kind]} icon={icon} tone="role-other" alert={waiting > 0 || held > 0 || !!failure} defaultOpen={held > 0} alertTone={failure ? (rereading ? "neutral" : "danger") : undefined} summary={failure ? (rereading ? "正在加载…" : "读取失败") : page.records.length === 0 ? "0 条" : caseSummary(page, waiting, held, inProgress)}>
      {failure ? <BlockState state="error" compact title={`${CASE_TITLE[kind]}加载失败`} detail={failure} retrying={rereading} onRetry={() => void retrySection(kind)} />
        : page.records.length === 0 ? <p className="rd-note">暂无记录</p> : <Table label={CASE_TITLE[kind]} className="d-num-gap">
        <thead><tr><Th>编号</Th><Th>用户</Th>{advisorColumn[kind] && <D1AdvisorTh account={advisorColumn[kind] === "account"} />}<Th align="right">净额（USDT）</Th><Th>状态</Th><Th sticky="end" align="right">操作</Th></tr></thead>
        <tbody>{page.records.map(row => { const user = getCregisUser(row); return <Tr key={String(row.id)} selected={opened?.kind === kind && opened.id === String(row.id)} onOpen={() => setOpened({ kind, id: String(row.id) })}>
          <Td><Cell mono main={`#${label(row.id)}`} sub={kind === "incident" || kind === "reorg" ? (ACTION[String(row.action)] ?? undefined) : undefined} /></Td>
          <Td className="d1-col-user"><D1UserCell row={user} href={user ? userHref(user) : undefined} /></Td>
          {advisorColumn[kind] && <Td className="d1-col-advisor"><D1AdvisorCell name={user?.supportAdvisorName} account={user?.supportAdvisorAccount} identity={user?.supportAdvisorIdentity} /></Td>}
          <Td align="right"><Cell num main={row.netAmount == null ? "—" : fixedCatAmount(String(row.netAmount), "flow")} /></Td>
          <Td><Cell main={<StatusTag tone={stateTone(row)}>{STATE[stateOf(row)] ?? "未知"}</StatusTag>} sub={waitsReview(row) && isMaker(row, session?.adminId) ? "你发起的" : kind === "refund" && riskHeld(row) ? "发送被挡住"
            : kind === "refund" && stateOf(row) === "APPROVED" && row.lastError === "CREGIS_REFUND_PAYOUT_GATE_CLOSED" ? "出款总闸已关闭" : undefined} /></Td>
          <Td sticky="end" align="right"><Button size="sm" variant="ghost" onClick={() => setOpened({ kind, id: String(row.id) })}>打开</Button></Td>
        </Tr>; })}</tbody>
      </Table>}
      {!failure && page.records.length > 0 && <div className="rd-pager d1-load-more">
        <div className="rd-pager-tools">
          {moreErrors[kind] && <span className="d1-load-more-error" role="alert">更早的{CASE_TITLE[kind]}加载失败：{moreErrors[kind]}</span>}
          <span className="rd-pager-size">
            <Select aria-label={`${CASE_TITLE[kind]}每页条数`} value={String(limits.current[kind])} disabled={busy || rereading} onChange={value => void retrySection(kind, Number(value))}
              options={caseSizes(kind).map(size => ({ value: String(size), label: `${size} 条/页` }))} />
          </span>
          {page.hasMore && <Button size="sm" disabled={busy || rereading} loading={loadingMoreKind === kind} loadingText="正在加载…" onClick={() => void pageMore(kind, page)}>{moreErrors[kind] ? "重试" : `加载更早${CASE_TITLE[kind]}`}</Button>}
        </div>
      </div>}
    </Fold>;
  };
  const openedRows = opened ? data[opened.kind].records : [];
  const openedIndex = opened ? openedRows.findIndex(row => String(row.id) === opened.id) : -1;
  const openedRow = openedIndex >= 0 ? openedRows[openedIndex] : null;
  const openedActions = opened && openedRow ? caseActions(opened.kind, openedRow) : null;
  const actionBlock = openedActions?.disabledReason ?? readBlock;
  // 挡住发送的每一项一行，不上状态色（阻断原因常显，DP-03、OP-151）；认不出的码只写项数，码放「技术信息」（TX-05）。
  const holdReasons = openedActions?.holdReasons ?? [];
  const unknownHold = holdReasons.filter(code => !Object.hasOwn(REFUND_HOLD_REASON, code));
  const holdLines = [...Object.keys(REFUND_HOLD_REASON).filter(code => holdReasons.includes(code)).map(code => REFUND_HOLD_REASON[code]),
    ...(unknownHold.length ? [`有 ${unknownHold.length} 项原因暂时无法识别，联系值班人员`] : [])];
  const openedUser = getCregisUser(openedRow);
  const policyWaiting = policyCases.filter(waitsReview);
  const pendingFee = policyWaiting.find(row => row.state === "MAKER_DONE");
  const pendingFeeReason = pendingFee ? `已有待复核的手续费调整 #${label(pendingFee.id)}，复核或拒绝后才能再改` : undefined;
  const feePending = d1PendingObjectReason(`/cregis${feeCasesPath}`);
  const feeReason = feePending ?? pendingFeeReason;
  // 这一块有结果未知的操作（配置或某条申请的复核）时摘要写出来、默认展开，原因不藏在收起的区块里（OP-126）。
  const feeUnknown = !!feePending || policyCases.some(row => !!d1PendingObjectReason(`/cregis${feeCasesPath}/${row.id}/decision`));
  const configureFeeBlock = feePending ?? readBlock ?? (errors.feeCases ? "申请列表没读到，刷新后再试" : pendingFeeReason);
  const sameSource = (row: ExceptionRecord) => !!claim && row.sourceType === claim.sourceType && row.sourceId === claim.sourceId;
  // FAILED_NO_TRANSFER keeps its reservation until the existing refund is re-proposed.
  const occupied = claim && (claims.records.find(row => sameSource(row) && waitsReview(row))
    ?? refunds.records.find(row => sameSource(row) && isCregisRefundInProgress(row)));

  const firstLoad = loading && Object.keys(errors).length === 0 && !policy;
  return <>
    {error && <Notice tone="warn">{error}</Notice>}
    {firstLoad ? <BlockState state="loading" title="正在核对费用规则与处置工单…" /> : <>
      {caseFold("claim", HandCoins)}
      {caseFold("refund", Undo2)}
      {caseFold("incident", RotateCcw)}
      {caseFold("reorg", FileCheck2)}
      {!policy ? <Fold title="退款手续费" icon={Receipt} tone="role-other" alert alertTone={loading || retrying.has("fee") ? "neutral" : "danger"} summary={loading || retrying.has("fee") ? "正在加载…" : "读取失败"} defaultOpen
        explain="异常入金原路退款时扣多少费用。读不到时原路退款先不能提交，认领照常。">
        <BlockState state="error" compact title="退款手续费加载失败" detail={errors.fee} retrying={loading || retrying.has("fee")} onRetry={() => void retrySection("fee")} />
      </Fold> : <Fold title="退款手续费" icon={Receipt} tone="role-other" alert={policy.mode === "UNCONFIGURED" || policyWaiting.length > 0 || !!errors.feeCases || feeUnknown} defaultOpen={policyWaiting.length > 0 || feeUnknown}
        summary={`${MODE[String(policy.mode)]}${policy.mode === "FIXED_USDT" ? ` ${amount(policy.feeUsdt)} USDT` : ""}${policyWaiting.length ? `，${policyWaiting.length} 个提案待复核` : ""}${feeUnknown ? "，上次操作结果未知" : ""}`}
        explain="异常入金原路退款时扣多少费用。另一位管理员复核后生效，只对新工单；待配置时不能退款。">
        <div className="rd-stack">
          {errors.feeCases && <BlockState state="error" compact title="费用规则提案加载失败" detail={errors.feeCases} retrying={loading || retrying.has("feeCases")} onRetry={() => void retrySection("feeCases")} />}
          <ConfigList label="退款手续费">
            <ConfigRow name="退款手续费" what="异常退款时扣多少费用" when="另一位管理员复核后生效，只对新工单" effect="待配置时不能退款"
              value={`${MODE[String(policy.mode)]}${policy.mode === "FIXED_USDT" ? ` ${amount(policy.feeUsdt)} USDT` : ""}`} sub={`版本 ${label(policy.version)}${feeReason ? ` · ${feeReason}` : ""}`}
              action={canRefund ? <Button size="sm" disabledReason={configureFeeBlock} onClick={configureFee}>配置退款手续费</Button> : undefined} />
          </ConfigList>
          {policyCases.length > 0 && <Table label="费用规则提案">
            <thead><tr><Th>提案</Th><Th>改成</Th><Th>状态</Th><Th sticky="end" align="right">操作</Th></tr></thead>
            <tbody>{policyCases.map(row => {
              const own = isMaker(row, session?.adminId);
              const makerText = d1MakerText(row.makerIdentity, row.makerName, label(row.makerId), own);
              const makerNode = <D1MakerInline identity={row.makerIdentity} name={row.makerName} fallback={label(row.makerId)} own={own} />;
              const stale = waitsReview(row) && feePolicyChanged(row, policy);
              const staleNote = canRefund && !own ? "手续费规则已改，请拒绝这条申请" : "手续费规则已改，这条申请已过期";
              const proposalTitle = stale ? staleNote : `发起人 ${makerText}`;
              const proposalNote = stale
                ? staleNote
                : row.makerIdentity
                  ? <span className="d1-sub-maker"><span>发起人{"\u00a0"}</span><D1MakerInline identity={row.makerIdentity} name={row.makerName} fallback={label(row.makerId)} own={own} clip wrap={false} showTitle={false} /></span>
                  : proposalTitle;
              const path = `${feeCasesPath}/${row.id}/decision`;
              const pending = d1PendingObjectReason(`/cregis${path}`);
              const decisionBlock = pending ?? readBlock;
              const facts = <Facts>
                <Fact k="费用方式"><Change from={MODE[String(policy.mode)]} to={MODE[String(row.mode)]} /></Fact>
                <Fact k="固定费"><Change from={`${policy.mode === "FIXED_USDT" ? amount(policy.feeUsdt) : "0"} USDT`} to={`${amount(row.feeUsdt)} USDT`} /></Fact>
                <Fact k="发起人">{makerNode}</Fact>
                <Fact k="申请理由">{label(row.reason)}</Fact></Facts>;
              return <tr key={label(row.id)}>
                <Td><Cell mono full={Boolean(!stale && row.makerIdentity)} main={`#${label(row.id)}`} sub={proposalNote} title={proposalTitle} /></Td>
                <Td><Cell main={MODE[String(row.mode)]} sub={`固定费 ${amount(row.feeUsdt)} USDT`} /></Td>
                {/* 「状态」列不认识的状态写「未知」（TX-40）；共用默认值「状态未知」留给提示句。 */}
                <Td><Cell main={<StatusTag tone={stateTone(row)}>{Object.hasOwn(STATE, stateOf(row)) ? feeApprovalStateLabel(stateOf(row)) : "未知"}</StatusTag>} sub={pending} /></Td>
                <Td sticky="end" align="right">{canRefund && waitsReview(row) && (own ? <span className="rd-note">{stale ? "等另一位管理员拒绝" : "等另一位管理员复核"}</span> : <span className="rd-row-actions">
                  <Button size="sm" disabledReason={decisionBlock ?? (stale ? FEE_POLICY_STALE : undefined)} onClick={() => {
                    const caseId = exceptionId(row.id);
                    confirm({ kind: "config", review: true, feeApprovalCaseId: caseId, action: "复核费用规则", title: "复核退款费用规则", confirmLabel: "确认复核", path: `/refunds/fee-policy/cases/${caseId}/decision`, body: { expectedVersion: exceptionVersion(row.version), decision: "APPROVE" }, facts, detail: `请独立核对费用规则 ${MODE[String(row.mode)]}、固定费用 ${amount(row.feeUsdt)} USDT。`, completion: "复核通过后立即生效，只对新工单。" });
                  }}>复核费用规则</Button>
                  <Button size="sm" variant="ghost" disabledReason={decisionBlock} onClick={() => confirm({ kind: "config", review: true, action: "拒绝费用规则", title: "拒绝退款费用规则", confirmLabel: "确认拒绝", path: `/refunds/fee-policy/cases/${exceptionId(row.id)}/decision`, body: { expectedVersion: exceptionVersion(row.version), decision: "REJECT" }, facts, detail: `费用规则 ${MODE[String(row.mode)]}、固定费用 ${amount(row.feeUsdt)} USDT。`, completion: "拒绝后现行费用规则不变。" })}>拒绝</Button>
                </span>)}</Td>
              </tr>;
            })}</tbody>
          </Table>}
        </div>
      </Fold>}
    </>}

    <Drawer open={!!openedRow} onClose={() => setOpened(null)} title={opened ? CASE_TITLE[opened.kind] : ""} sub={openedRow ? `#${label(openedRow.id)}` : undefined} icon={FileCheck2} tone="role-other" busy={busy}
      nav={{ hasPrev: openedIndex > 0, hasNext: openedIndex >= 0 && openedIndex < openedRows.length - 1, onPrev: () => opened && setOpened({ kind: opened.kind, id: String(openedRows[openedIndex - 1]?.id ?? opened.id) }), onNext: () => opened && setOpened({ kind: opened.kind, id: String(openedRows[openedIndex + 1]?.id ?? opened.id) }) }}
      footer={openedActions && <Decision note={openedActions.note} explain={openedActions.explain}
        danger={openedActions.actions.filter(item => item.danger).map(item => <Button key={item.key} variant="danger-outline" disabledReason={actionBlock} onClick={item.run}>{item.label}</Button>)}
        others={openedActions.actions.filter(item => !item.danger && !item.primary).map(item => <Button key={item.key} variant="ghost" disabledReason={actionBlock} onClick={item.run}>{item.label}</Button>)}
        primary={openedActions.actions.filter(item => item.primary).map(item => <Button key={item.key} variant="primary" disabledReason={actionBlock} onClick={item.run}>{item.label}</Button>)} />}>
      {openedRow && <>
        <JudgmentPoints rows={[
          { label: "状态", state: stateTone(openedRow) === "progress" ? undefined : stateTone(openedRow), value: STATE[stateOf(openedRow)] ?? "未知", reason: openedRow.makerId != null ? <>发起人 <D1MakerInline identity={openedRow.makerIdentity} name={openedRow.makerName} fallback={label(openedRow.makerId)} own={isMaker(openedRow, session?.adminId)} /></> : undefined },
          { label: "净额", icon: Coins, tone: "money", value: openedRow.netAmount == null ? "—" : `${usdt(String(openedRow.netAmount))} USDT`, reason: openedRow.grossAmount != null ? `毛额 ${usdt(String(openedRow.grossAmount))} · 费用 ${openedRow.feeAmount == null ? "—" : usdt(String(openedRow.feeAmount))}` : undefined },
          ...(openedRow.lastError ? [{ label: "待核查", state: "warn" as const, value: <CaseFailure code={label(openedRow.lastError)} unknownHold={unknownHold} /> }] : []),
          ...holdLines.map((line, index) => ({ label: index === 0 ? "挡住发送" : "", value: line })),
        ]} />
        {openedUser && <D1UserBlock row={openedUser} href={userHref(openedUser)} />}
        {/* 有用户块时，工单内容里不再重复「用户」一行（DT-12）；没有用户照旧写「用户 —」。 */}
        <Fold inset title="工单内容" summary={openedRow.evidenceHash ? "含证据摘要" : "工单各项"}><KeyValues rows={caseRows(openedRow).filter(item => !(openedUser && item.key === "user") && item.key !== "error")} /></Fold>
      </>}
    </Drawer>

    {claim && <ClaimDrawer key={`${claim.sourceType}:${claim.sourceId}`} source={claim} sources={sources} policyMode={policy ? String(policy.mode) : "UNREAD"} canRefund={canRefund}
      occupiedReason={occupied ? `这笔资金已有处理中的工单 #${occupied.id}，先处理完它` : undefined}
      recoveredChallenge={recoveredChallenge?.request.sourceType === claim.sourceType && recoveredChallenge.request.sourceId === claim.sourceId ? recoveredChallenge : null}
      onPendingChanged={onPendingChanged}
      scopeFor={scopeFor} owns={owns} busy={busy} onClose={onClaimClose}
      reviewPending={reviewPending} lowAmountLookupNote={lowAmountLookupNote} lowAmountLookupBusy={lowAmountLookupBusy}
      onLowAmountReview={() => onLowAmountReview(claim)}
      onPropose={(path, intent, body, facts, onRefundRejected) => confirm({ kind: "funds", action: intent === "CLAIM_CREDIT" ? "提交认领入账提案" : "提交原路退款提案", title: intent === "CLAIM_CREDIT" ? "提交认领入账提案" : "提交原路退款提案", confirmLabel: "提交审批",
        path, body, facts, relatedObject: { sourceType: claim.sourceType, sourceId: claim.sourceId },
        detail: "", completion: intent === "CLAIM_CREDIT" ? "复核通过后，净额入账到认领的用户钱包。" : "复核通过后，系统把净额退回原转出地址。", onRefundRejected })} />}
  </>;
}

export function getCregisRefundQuoteChange(previous: ExceptionRecord | null, current: ExceptionRecord | null) {
  if (!previous || !current) return undefined;
  const fee = compareEditDecimals(String(previous.feeAmount), String(current.feeAmount));
  const net = compareEditDecimals(String(previous.netAmount), String(current.netAmount));
  if ((fee !== undefined && fee !== 0) || (net !== undefined && net !== 0)) return "amount-changed";
  if (fee === 0 && net === 0 && previous.evidenceHash !== current.evidenceHash) return "evidence-refreshed";
}

export function useCregisExceptionEvidence() {
  const [evidence, setEvidence] = useState<ExceptionRecord | null>(null);
  const [rejectedRefundQuote, setRejectedRefundQuote] = useState<ExceptionRecord | null>(null);
  const invalidateRefundQuote = (quote: ExceptionRecord) => {
    setRejectedRefundQuote(quote);
    setEvidence(null);
  };
  const resetEvidence = () => {
    setEvidence(null);
    setRejectedRefundQuote(null);
  };
  const refundQuoteChange = getCregisRefundQuoteChange(rejectedRefundQuote, evidence);
  return { evidence, setEvidence, invalidateRefundQuote, resetEvidence, rejectedRefundQuote, refundQuoteChange };
}

/** 认领或原路退款：四步，换来源或方式清掉已生成的证明（D1-A43～A45）。 */
function ClaimDrawer({ source, sources, occupiedReason, policyMode, canRefund, scopeFor, owns, busy, onClose, reviewPending, lowAmountLookupNote, lowAmountLookupBusy, onLowAmountReview, onPropose, recoveredChallenge, onPendingChanged }: {
  source: ClaimSource; sources: ClaimSource[]; occupiedReason?: string; policyMode: string; canRefund: boolean;
  scopeFor: (write?: boolean, refund?: boolean) => ExceptionRequestScope; owns: () => boolean; busy: boolean; onClose: () => void;
  onLowAmountReview: () => void;
  reviewPending: boolean;
  lowAmountLookupNote?: string;
  lowAmountLookupBusy: boolean;
  onPropose: (path: string, intent: string, body: ExceptionRecord, facts: React.ReactNode, onRefundRejected?: (error: unknown) => void) => void;
  recoveredChallenge?: RecoveredChallenge | null;
  onPendingChanged: () => void;
}) {
  const recoveredAction = source.allowedActions.find(action => action === recoveredChallenge?.request.action);
  const [intent, setIntent] = useState<ClaimAction>(recoveredAction ?? source.allowedActions[0]);
  const [userInput, setUserInput] = useState(recoveredAction === "CLAIM_CREDIT" ? String(recoveredChallenge?.request.targetUserId ?? "") : "");
  const userId = useMemo(() => d1UserIdFromInput(userInput), [userInput]);
  /** 填错的提示等离开输入框再报（OP-15）：逐字输入 U00000006 时不在半截报错。 */
  const [userLeft, setUserLeft] = useState(false);
  const [signature, setSignature] = useState("");
  const [challenge, setChallenge] = useState<ExceptionRecord | null>(recoveredAction ? recoveredChallenge?.challenge ?? null : null);
  const { evidence, setEvidence, invalidateRefundQuote, resetEvidence, rejectedRefundQuote, refundQuoteChange } = useCregisExceptionEvidence();
  const [working, setWorking] = useState(false);
  /** 哪一步没做成：错误贴着出错的那一步写（OP-82）。确定被拒用红，结果未知和核对读回不对用橙黄（VS-107）。 */
  const [proofFailure, setStepFailure] = useState<ProofFailure | null>(null);
  const [refundSourceBlock, setRefundSourceBlock] = useState<RefundSourceBlock | null>(null);
  /** 签名填错也等离开输入框再报（OP-15），和「认领用户」一致。 */
  const [signatureLeft, setSignatureLeft] = useState(false);
  const selection = useRef(0);
  const clearProof = () => { selection.current++; setChallenge(null); resetEvidence(); setSignature(""); setSignatureLeft(false); setStepFailure(null); };
  const refund = intent === "REFUND_ORIGIN";
  // 退款手续费没配置时这笔现在退不了，和核对时后端回 FEE_NOT_CONFIGURED 同样写（accept3 Gate 6）。
  const feeSourceBlock: RefundSourceBlock | null = policyMode === "UNCONFIGURED" ? { step: "prepare", tone: "danger", unknown: false,
    text: ADMIN_ERROR_MESSAGES.CREGIS_REFUND_FEE_NOT_CONFIGURED, recovery: "source-blocked", reasonCode: "CREGIS_REFUND_FEE_NOT_CONFIGURED" } : null;
  const stepFailure = refund ? refundSourceBlock ?? feeSourceBlock ?? proofFailure : proofFailure;
  // 费用没读到时核对和提交都先停，写怎么恢复（review4 R4-01）。
  const feeBlock = refund && policyMode === "UNREAD" ? "手续费没读到；关掉抽屉，在「退款手续费」点重试" : undefined;
  const quoteChanged = refund && refundQuoteChange === "amount-changed" ? rejectedRefundQuote : null;
  const blockRefundSource = (reasonCode: string, text: string) => {
    clearProof();
    setRefundSourceBlock({ step: "prepare", tone: "danger", unknown: false, text, recovery: "source-blocked", reasonCode });
  };
  const recoverRefundProof = (failure: unknown, quote: ExceptionRecord | null) => {
    if (!(failure instanceof DRequestError) || !failure.reasonCode) return false;
    const recovery = getCregisRefundRecovery(failure);
    if (!recovery) return false;
    if (recovery === "source-blocked") {
      blockRefundSource(failure.reasonCode, displayAdminError(failure));
      return true;
    }
    if (recovery === "recheck-quote") {
      if (quote) invalidateRefundQuote(quote);
    } else {
      clearProof();
    }
    setStepFailure({ step: recovery === "recheck-quote" ? "preview" : "prepare", tone: "danger", unknown: false, text: displayAdminError(failure), recovery });
    return true;
  };
  const allowsLowAmountCredit = source.allowedActions.includes("LOW_AMOUNT_CREDIT");
  const reviewHoldRefund = source.sourceType === "EVENT" && !allowsLowAmountCredit;
  const userValid = isExceptionId(userId);
  const proposalPath = refund ? "/refunds/cases" : "/exception-claims";
  const sourceBlock = (reviewPending ? "这笔充值正在复核入账，请先处理入金复核工单" : undefined)
    ?? occupiedReason ?? d1PendingObjectReason(`/cregis${proposalPath}`, undefined, source)
    ?? (reviewHoldRefund ? d1PendingObjectReason("/cregis/review-cases", { cid: source.cid }, source) : undefined);
  // 这笔现在退不了（source-blocked）时，重新生成原文也过不了，不留能点的入口；原因在按钮下面的提示里（OP-126、uifix4 C01）。
  const prepareBlock = working || busy ? "正在处理" : sourceBlock
    ?? (refund && !canRefund ? "没有退款权限" : refund && policyMode === "UNREAD" ? "手续费没读到；关掉抽屉，在「退款手续费」点重试" : refund && policyMode === "UNCONFIGURED" ? "手续费还没配置，到「退款手续费」里配置" : !refund && allowsLowAmountCredit ? "这笔低额入金已有归属，仅支持原路退款" : !refund && !userValid ? (userInput ? "认领用户的格式不对，先改正" : "先填认领用户") : undefined)
    ?? (stepFailure?.recovery === "source-blocked" ? "这笔现在不能原路退款" : undefined);
  const previewPath = intent === "CLAIM_CREDIT" ? "/exception-claims/preview" : "/refunds/preview";
  const prepare = async () => {
    if (prepareBlock) return;
    const regenerating = stepFailure?.recovery === "sign-again";
    const scope = scopeFor(true, refund); scope.assertOwner();
    setWorking(true); setStepFailure(null); const epoch = ++selection.current;
    setChallenge(null); resetEvidence(); setSignature(""); setSignatureLeft(false);
    try {
      if (!sources.some(row => row.sourceType === source.sourceType && row.sourceId === source.sourceId)) throw new Error("请选择当前待处理的资金记录");
      const result = await exceptionCommand("/exception-ownership/challenges", { sourceType: source.sourceType,
        sourceId: exceptionId(source.sourceId), ...(allowsLowAmountCredit && source.cid ? { cid: source.cid } : {}),
        action: intent, targetUserId: intent === "CLAIM_CREDIT" ? exceptionId(userId) : null }, scope);
      scope.assertOwner();
      if (epoch === selection.current) setChallenge(result);
    } catch (failure) {
      if (epoch !== selection.current || !owns()) return;
      if (refund && failure instanceof DRequestError && failure.reasonCode) {
        const recovery = getCregisRefundRecovery(failure);
        if (recovery === "source-blocked" || (regenerating && recovery === "sign-again" && failure.reasonCode === "CREGIS_EXCEPTION_CHAIN_CHANGED")) {
          blockRefundSource(failure.reasonCode, failure.reasonCode === "CREGIS_EXCEPTION_CHAIN_CHANGED" ? REFUND_CHAIN_STILL_CHANGED : displayAdminError(failure));
          return;
        }
        if (recovery === "sign-again" && failure.reasonCode === "CREGIS_EXCEPTION_CHAIN_CHANGED") {
          recoverRefundProof(failure, null);
          return;
        }
      }
      setStepFailure({ step: "prepare", tone: failure instanceof DOutcomeUnknownError ? "warn" : "danger", unknown: failure instanceof DOutcomeUnknownError, text: displayAdminError(failure) });
    }
    finally { if (owns()) { setWorking(false); onPendingChanged(); } }
  };
  const preview = async () => {
    if ((reviewHoldRefund && prepareBlock) || feeBlock) return;
    const scope = scopeFor(true, refund); scope.assertOwner();
    if (!challenge) return;
    setWorking(true); setStepFailure(null); const epoch = selection.current;
    try {
      const targetUserId = intent === "CLAIM_CREDIT" ? exceptionId(userId) : undefined;
      const result = await exceptionCommand(previewPath, {
        challengeId: exceptionChallengeId(challenge.challengeId), signature, ...(targetUserId === undefined ? {} : { targetUserId }),
      }, scope);
      scope.assertOwner();
      if (epoch !== selection.current) return;
      if (targetUserId === undefined) {
        const reason = result.disabledReason;
        if (result.canPropose === false && (reason === "CREGIS_REFUND_FEE_NOT_CONFIGURED" || reason === "CREGIS_REFUND_NET_NOT_POSITIVE")) {
          blockRefundSource(reason, ADMIN_ERROR_MESSAGES[reason]);
        } else {
          setEvidence(result);
        }
      } else {
        const invalid = () => { throw new Error("收到的数据不完整，已停止显示"); };
        // 读回的目标和这次填的不一致是自相矛盾的回包：原因用 03 ST-37 统一的那句，后面补下一步（OP-152）。
        if (result.targetUserId !== targetUserId) throw new Error("收到的数据不完整，已停止显示。请重新点「核对归属与资金证据」。");
        setEvidence({ ...result, ...parseCustomerPhoneFields(result), d1User: parseCregisUser(result, targetUserId, invalid) });
      }
    } catch (failure) {
      if (epoch === selection.current && owns() && !(refund && recoverRefundProof(failure, null))) {
        setEvidence(null);
        setStepFailure({ step: "preview", tone: failure instanceof DRequestError ? "danger" : "warn", unknown: failure instanceof DOutcomeUnknownError, text: displayAdminError(failure) });
      }
    }
    finally { if (owns()) { setWorking(false); onPendingChanged(); } }
  };
  const signatureValid = /^0x[0-9a-fA-F]{130}$/.test(signature);
  const lowAmountCredit = intent === "LOW_AMOUNT_CREDIT";
  const lowAmountBlock = occupiedReason ?? (busy || working ? "正在处理" : !source.network || !source.cid ? "原充值的网络或 CID 待核实，请刷新异常列表"
    : d1PendingObjectReason("/cregis/review-cases?lowAmount=true", { cid: source.cid }, { sourceType: "EVENT", sourceId: source.sourceId }));
  const evidenceUser = getCregisUser(evidence);
  const step = evidence ? 3 : challenge ? (signatureValid ? 2 : 1) : 0;
  const proposeBlock = sourceBlock ?? (working || busy ? "正在处理" : stepFailure?.recovery === "source-blocked" ? "这笔现在不能原路退款，原因见上方" : feeBlock ? feeBlock : !challenge ? prepareBlock ?? "先生成钱包签名原文"
    : stepFailure?.recovery === "recheck-quote" ? "原报价已作废，先重新点「核对归属与资金证据」"
    : stepFailure?.step === "preview" && stepFailure.tone === "danger" ? "核对未通过，原因见上方，不能提交" : !evidence ? "先核对归属与资金证据" : refund && evidence.canPropose !== true ? "当前费用规则下不能提交退款，请核对净额及费用配置。" : undefined);
  const options = [
    { value: "LOW_AMOUNT_CREDIT", label: "低额充值人工入账" },
    { value: "CLAIM_CREDIT", label: "认领并入账" },
    ...(canRefund ? [{ value: "REFUND_ORIGIN", label: policyMode === "UNREAD" ? "原路退款（费用没读到）" : policyMode === "UNCONFIGURED" ? "原路退款（费用待配置）" : "原路退款", disabled: policyMode === "UNCONFIGURED" || policyMode === "UNREAD" }] : []),
  ].filter(option => source.allowedActions.some(action => action === option.value));
  const singleAction = options.length === 1;
  return <Drawer open onClose={onClose} title={reviewHoldRefund ? "原路退款" : allowsLowAmountCredit ? "处置低额入金" : "认领或退款"} sub={source.title} icon={HandCoins} tone="role-2" busy={working || busy}
    footer={lowAmountCredit ? <Decision note={lowAmountBlock ?? lowAmountLookupNote}
      primary={<Button variant="primary" disabledReason={lowAmountBlock} loading={lowAmountLookupBusy} onClick={onLowAmountReview}>{reviewPending ? "打开复核工单" : lowAmountLookupNote && !lowAmountLookupBusy ? "重试" : "核验原充值"}</Button>} />
      : <Decision note={proposeBlock}
      explain="由原转出钱包签名证明归属。交易所或合约不能提供该证明时，保留待核查并联系原平台补证；公开交易哈希不能代替签名。"
      primary={<Button variant="primary" disabledReason={proposeBlock} onClick={() => challenge && evidence && onPropose(proposalPath, intent, {
        challengeId: exceptionChallengeId(challenge.challengeId), signature, ...(intent === "CLAIM_CREDIT" ? { targetUserId: exceptionId(userId) } : {}), evidenceHash: evidence.evidenceHash,
      }, <Facts>
        <Fact k="净额" lead tone="role-1" unit="USDT">{quoteChanged ? <Change from={amount(quoteChanged.netAmount)} to={amount(evidence.netAmount)} /> : amount(evidence.netAmount)}</Fact>
        <Fact k="来源">{source.title}</Fact>
        {refund && source.user && <Fact k="用户"><D1UserText row={source.user} /></Fact>}
        <Fact k="方式">{refund ? "原路退款" : evidenceUser ? <>认领给用户 <D1UserText row={evidenceUser} /></> : `认领给用户 ${userId}`}</Fact>
        {refund && <><Fact k="原转出地址">{long(evidence.returnAddress, "address", "原转出地址")}</Fact><Fact k="毛额">{amount(evidence.grossAmount)} USDT</Fact>
          <Fact k="费用">{quoteChanged ? <Change from={`${amount(quoteChanged.feeAmount)} USDT`} to={`${amount(evidence.feeAmount)} USDT`} /> : `${amount(evidence.feeAmount)} USDT`}</Fact></>}
        <Fact k="证据摘要">{long(evidence.evidenceHash, "hash", "证据摘要")}</Fact>
      </Facts>, refund ? failure => { recoverRefundProof(failure, evidence); } : undefined)}>提交处置提案</Button>} />}>
    {!lowAmountCredit && <Steps label={reviewHoldRefund ? "原路退款进度" : "认领或退款进度"} items={[
      ...(singleAction ? [] : [{ label: "选方式", state: step > 0 ? "done" as const : "current" as const }]),
      { label: "生成签名原文", state: step > 0 ? "done" : singleAction ? "current" : "todo" },
      { label: "核对归属", state: step === 3 ? "done" : step > 0 ? "current" : "todo" },
      { label: "提交提案", state: step === 3 ? "current" : "todo" },
    ]} />}
    <Facts><Fact k="来源">{source.title}</Fact>{singleAction && <Fact k="方式">{options[0].value === "REFUND_ORIGIN" ? "原路退款" : options[0].label}</Fact>}</Facts>
    {(allowsLowAmountCredit || reviewHoldRefund) && <p className="rd-note">{lowAmountCredit ? "按原充值单核验，另一位管理员复核后入账到用户钱包。" : "退款退回原转出地址，需核对钱包签名和退款费用。"}</p>}
    {!singleAction && <Field label="处置方式" required>
      <Select aria-label="异常处置方式" value={intent} onChange={(value) => {
        const action = source.allowedActions.find(action => action === value);
        if (action) { setIntent(action); clearProof(); }
      }} disabled={working || lowAmountLookupBusy} options={options} />
    </Field>}
    {!lowAmountCredit && <>
    {intent === "CLAIM_CREDIT" && <Field label="认领用户" required error={userLeft && userInput && !userValid ? "要填用户编码或系统编号，比如 U00000006 或 6" : undefined}>
      <Input aria-label="认领用户的用户编码或系统编号" placeholder="用户编码或系统编号" value={userInput} disabled={working} onBlur={() => setUserLeft(true)} onChange={(event) => { setUserInput(event.target.value.trim()); clearProof(); }} />
    </Field>}
    <div><Button disabledReason={prepareBlock} loading={working && !challenge} onClick={() => void prepare()}>生成钱包签名原文</Button></div>
    {stepFailure?.step === "prepare" && <Notice tone={stepFailure.tone} title={stepFailure.unknown ? undefined : stepFailure.recovery ? REFUND_STEP_TITLE[stepFailure.recovery] : "这一步没有完成"}>{stepFailure.text}</Notice>}
    {challenge && <>
      {/* 有效期写到分钟并标北京时间，不露 T、Z（TX-26）。 */}
      <Field label="钱包签名原文" help={`有效期至 ${formatBusinessTimeCompact(challenge.expiresAt, "—")}（${zoneLabel()}）。请将以上原文交给原转出钱包签名，无须转账或提供私钥。`}>
        <Textarea aria-label="钱包签名原文" readOnly rows={6} value={label(challenge.message)} />
      </Field>
      <Field label="签名结果" required error={signatureLeft && signature && !signatureValid ? "签名是 0x 开头的 130 位十六进制" : undefined}>
        <Textarea aria-label="钱包签名结果" rows={3} value={signature} disabled={working} onBlur={() => setSignatureLeft(true)} onChange={(event) => { setSignature(event.target.value.trim()); resetEvidence(); }} />
      </Field>
      <div><Button disabledReason={working ? "正在处理" : (reviewHoldRefund ? prepareBlock : feeBlock) ?? d1PendingObjectReason(`/cregis${previewPath}`) ?? (signatureValid ? undefined : "先粘贴签名结果")} onClick={() => void preview()}>核对归属与资金证据</Button></div>
      {stepFailure?.step === "preview" && <Notice tone={stepFailure.tone} title={stepFailure.unknown ? undefined : stepFailure.recovery ? REFUND_STEP_TITLE[stepFailure.recovery] : "这一步没有完成"}>{stepFailure.text}</Notice>}
    </>}
    {evidence && <Fold inset defaultOpen title="归属与资金证据" summary={`净额 ${amount(evidence.netAmount)} USDT`}>
      {refund && refundQuoteChange === "evidence-refreshed" && <Notice tone="neutral" title="报价没变">
        上次被拒后重新核对了证据，费用和净额和上次一样；重新提交即可，理由在确认框里重新填写。
      </Notice>}
      {quoteChanged && <Notice tone="warn" title="报价和上次被拒的不一样">
        <Facts>
          <Fact k="费用"><Change from={`${amount(quoteChanged.feeAmount)} USDT`} to={`${amount(evidence.feeAmount)} USDT`} /></Fact>
          <Fact k="净额"><Change from={`${amount(quoteChanged.netAmount)} USDT`} to={`${amount(evidence.netAmount)} USDT`} /></Fact>
        </Facts>
        按新报价核对后再提交，理由在确认框里重新填写。
      </Notice>}
      <KeyValues rows={caseRows(refund ? { ...evidence, d1User: source.user } : evidence)} />
      {refund && evidence.canPropose === false && <p className="rd-note">当前费用规则下不能提交退款，请核对净额及费用配置。</p>}
    </Fold>}
    </>}
  </Drawer>;
}

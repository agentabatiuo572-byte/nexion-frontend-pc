"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { useReasonRule } from "@/lib/admin/use-reason-rule";
import { paymentReleaseRecords, pendingPaymentRelease, queryPaymentRelease, submitPaymentRelease, retryPaymentRelease, releaseRejectedPaymentRelease, isCompletePaymentRelease, PaymentPasswordApiError, type PaymentSecurityPort } from "@/lib/admin/payment-password-client";
import type { PaymentSecurityRecord, PaymentSecurityDetail as Detail, PaymentSecuritySummary, PaymentReleaseReceipt } from "@/lib/admin/payment-password-contract";
import { visibleReasonLength } from "@/lib/admin/a2-client";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { AdminIdentityInline, ListTime, BlockState, Button, Cell, Check, Decision, Drawer as RdDrawer, Modal as RdModal, Fact as RdFact, Facts as RdFacts, Field as RdField, Fold, JudgmentPoints, Notice, PageTabs, Pager, Panel, ReleaseBody, StatusTag, Table, TableLoading, TableMessage, Td, Textarea, Th, Timeline, Tr, useReleaseCheck, useTabIds, useRdSurface } from "@/app/components/rd";
import { ChevronLeft, ShieldAlert, ShieldCheck } from "lucide-react";
import { Modal, DataListPager } from "../domain-views/design-kit";
import "./payment-security.css";

const message = (failure: unknown) => failure instanceof Error ? failure.message : "支付安全信息未确认，请重新加载。";
const rejectedReleaseTitle = "原解除未执行";
const time = (value: string | null) => formatBusinessTimeCompact(value, "暂无记录");
/** 改版页面里的框用全站按钮，旧页面保持原样。 */
function PsButton({ primary, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return useRdSurface() ? <Button variant={primary ? "primary" : "secondary"} {...props} /> : <button className={primary ? "ps-button ps-primary" : "ps-button"} {...props} />;
}
export const paymentSecurityStateText = { ACTIVE: "当前异常", RELEASED: "已手动解除", EXPIRED: "自然到期", UNKNOWN: "状态未知" };
export function PaymentSecurityState({ record }: { record: PaymentSecurityRecord }) {
  const surface = useRdSurface();
  if (surface) return <StatusTag tone={record.state === "ACTIVE" || record.state === "UNKNOWN" ? "warn" : "done"}>{record.type === "UNSUPPORTED" ? "异常类型未确认" : paymentSecurityStateText[record.state]}</StatusTag>;
  if (record.type === "UNSUPPORTED") return <span className="ps-state ps-history">异常类型未确认</span>;
  return <span className={`ps-state ps-${record.state === "ACTIVE" ? "locked" : record.state === "RELEASED" ? "released" : "history"}`}>{record.state === "ACTIVE" && record.type === "PAYMENT_PASSWORD_EXCEPTION" ? "待核查" : paymentSecurityStateText[record.state]}</span>;
}
const auditActionText: Record<string, string> = { RELEASE_LOCK: "解除支付密码锁定", CLEAR_EXCEPTION: "解除支付密码异常", LOCKED: "触发支付密码锁定", PAYMENT_PASSWORD_LOCKED: "触发支付密码锁定", PAYMENT_PASSWORD_LOCK_RELEASED: "解除支付密码锁定", PAYMENT_PASSWORD_EXCEPTION_CLEARED: "解除支付密码异常" };
const actionText = (record: PaymentSecurityRecord) => record.type === "PAYMENT_PASSWORD_EXCEPTION" ? "解除异常标记" : "解除锁定";
/** 确认框标题写动作和对象（VS-101、OP-42）。 */
const confirmTitle = (record: PaymentSecurityRecord) => record.type === "PAYMENT_PASSWORD_EXCEPTION" ? "解除支付密码异常标记" : "解除支付密码锁定";
/** 解除是独立权限：没有就不给入口（OP-124）。有权限但这一条解除不了时才禁用写原因，后端 capability 和提交鉴权照旧。 */
const mayRelease = (session: { role?: string; authorities?: string[] } | null) => !!session?.authorities?.includes("user_c5_payment_password_release");
function Facts({ record }: { record: PaymentSecurityRecord }) {
  return <dl className="ps-facts"><div><dt>异常原因</dt><dd className={record.state === "ACTIVE" ? "ps-reason" : "ps-history"}>{record.reason}</dd></div>{record.lockedUntil && <div><dt>锁定到</dt><dd>{time(record.lockedUntil)}</dd></div>}</dl>;
}

/** Existing customer/profile surfaces inject their own scoped port; never fall back to global access. */
export function PaymentSecurityCard({ port, userLabel, compact = false, recoveryActions = false }: { port: PaymentSecurityPort; userLabel: string; compact?: boolean; recoveryActions?: boolean }) {
  const surface = useRdSurface();
  const session = useAdminAuth(state => state.session), epoch = useAdminAuth(state => state.authEpoch);
  const [summary, setSummary] = useState<PaymentSecuritySummary | null>(null), [error, setError] = useState(""), [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<{ id: string; release: boolean } | null>(null);
  const [pending, setPending] = useState(false);
  const generation = useRef(0);
  const owner = session?.adminId ?? 0;
  const load = useCallback(async () => {
    const id = ++generation.current; setSummary(null); setError(""); setLoading(true); setPending(!!pendingPaymentRelease(owner, port.userId));
    try { const next = await port.summary(); if (id === generation.current) setSummary(next); }
    catch (failure) { if (id === generation.current) setError(message(failure)); }
    finally { if (id === generation.current) setLoading(false); }
  }, [port, owner, epoch]);
  useEffect(() => { if (owner) void load(); const refresh = () => { void load(); }; window.addEventListener("nexion-payment-security-updated", refresh); return () => { generation.current++; window.removeEventListener("nexion-payment-security-updated", refresh); }; }, [load, owner]);
  if (!session) return null;
  const record = summary?.record;
  // 侧栏里没有异常时一行带过（DP-05）。有异常、读取失败、有待确认的解除都照常全展开。
  const quiet = compact && Boolean(summary) && !record && !pending;
  if (surface) return <Panel title="支付安全" icon={ShieldAlert} actions={<>{record && <Button size="sm" onClick={() => setSelected({ id: record.id, release: false })}>查看详情</Button>}{record && record.state === "ACTIVE" && mayRelease(session) && <Button size="sm" disabledReason={pending ? "先查询原操作" : !record.capabilities.releaseAllowed ? record.capabilities.disabledReason || "当前记录不可解除" : undefined} onClick={() => setSelected({ id: record.id, release: true })}>{actionText(record)}</Button>}<Button size="sm" disabled={loading} onClick={() => void load()}>刷新</Button></>}>
    {loading && <BlockState state="loading" title="正在加载支付安全信息" />}{error && <Notice tone="warn">{error}</Notice>}
    {summary && !record && <span>当前没有支付密码异常，历史处置记录仍保留。</span>}
    {summary && <RdFacts>{record && <><RdFact k="当前状态"><PaymentSecurityState record={record} /></RdFact><RdFact k="异常原因">{record.reason}</RdFact></>}<RdFact k="数据时间">{time(summary.observedAt)}（{businessZone().label}）</RdFact></RdFacts>}
    {pending && <Notice tone="warn" title="解除结果未知" action={<Button size="sm" onClick={() => { const row = pendingPaymentRelease(owner, port.userId); if (row) setSelected({ id: row.recordId, release: false }); }}>查询原操作</Button>}>原请求已保留，先查询原操作。</Notice>}
    {selected && <PaymentSecurityDetail key={`${port.key}:${owner}:${epoch}:${selected.id}`} port={port} recordId={selected.id} userLabel={userLabel} initialAction={selected.release} recoveryActions={recoveryActions} onClose={() => setSelected(null)} />}
  </Panel>;
  return <section className={`payment-security ps-card ${compact ? "ps-compact" : ""}`} data-quiet={quiet ? "" : undefined} aria-label="支付安全">
    <header className="ps-header"><h3 className="ps-payment">支付安全</h3>{record && <PaymentSecurityState record={record} />}</header>
    {!quiet && <p className="ps-description">支付密码仅用于钱包余额付款。银行卡支付和 USDT 链上直付无需支付密码，不受此锁定影响。</p>}
    {loading && <div className="ps-skeleton" role="status" aria-label="正在加载支付安全信息"><span /><span /></div>}
    {error && <p className="ps-reason" role="alert">{error}</p>}
    {record && <><Facts record={record} /><p className="ps-description">仅处理本条支付密码异常，登录状态不受影响。</p><div className="ps-actions"><button className="ps-button" onClick={() => setSelected({ id: record.id, release: false })}>查看详情</button>{record.state === "ACTIVE" && mayRelease(session) && <button className="ps-button ps-primary" disabled={!record.capabilities.releaseAllowed || pending} onClick={() => setSelected({ id: record.id, release: true })}>{actionText(record)}</button>}</div>{record.state === "ACTIVE" && !record.capabilities.releaseAllowed && <p className="ps-secondary">{record.capabilities.disabledReason}</p>}</>}
    {summary && !record && <p>当前没有支付密码异常。历史处置记录仍保留。</p>}
    {pending && <p className="ps-secondary">有一笔解除结果未知。<button className="ps-link" onClick={() => { const row = pendingPaymentRelease(owner, port.userId); if (row) setSelected({ id: row.recordId, release: false }); }}>查询原操作</button></p>}
    <div className="ps-card-footer">{!quiet && <span className="ps-secondary">{summary ? <>数据时间 <ListTime value={summary.observedAt} />（{businessZone().label}）</> : "信息尚未确认"}</span>}<button className="ps-link" disabled={loading} onClick={() => void load()}>{loading ? "正在加载…" : error ? "重试" : "刷新"}</button></div>
    {selected && <PaymentSecurityDetail key={`${port.key}:${owner}:${epoch}:${selected.id}`} port={port} recordId={selected.id} userLabel={userLabel} initialAction={selected.release} onClose={() => setSelected(null)} />}
  </section>;
}

/** 宿主帧：详情子页挂在宿主抽屉或弹窗里换内容，不再叠一层抽屉（BUG-826）。宿主给底栏的挂点，收回这几个状态。 */
export type PaymentSecurityFrame = { step: "detail" | "confirm"; busy: boolean; dirty: boolean; footer: boolean; title: string; /** 确认框开着（叠在宿主抽屉上的也算）：宿主这时不响应自己的关闭。 */ confirming: boolean };
export type PaymentSecurityHost = {
  /** 宿主底栏里的空位，决定按钮挂到这里（OP-150）。frame.footer 为 false 时宿主不放底栏。 */
  footer: HTMLElement | null;
  backLabel: string;
  onBack: () => void;
  /** 宿主本身是弹窗：确认这一步在同一个弹窗里换内容（PG-38）；否则确认框叠在宿主抽屉上。 */
  confirmInline?: boolean;
  onFrame: (frame: PaymentSecurityFrame) => void;
};

export function PaymentSecurityDetail({ port, recordId, userLabel, objectNoun = "用户", initialAction = false, recoveryActions = false, recoveryCommandKey, retryMissingRelease = false, writeBlockedReason, onWriteBusy, onClose, host }: { port: PaymentSecurityPort; recordId: string; userLabel: string; objectNoun?: "用户" | "客户"; initialAction?: boolean; recoveryActions?: boolean; recoveryCommandKey?: string; retryMissingRelease?: boolean; writeBlockedReason?: string; onWriteBusy?: (busy: boolean) => void; onClose: () => void; host?: PaymentSecurityHost }) {
  const session = useAdminAuth(state => state.session), epoch = useAdminAuth(state => state.authEpoch), owner = session?.adminId ?? 0;
  const [detail, setDetail] = useState<Detail | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [reviewing, setReviewing] = useState(false), [reason, setReason] = useState(""), [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false);
  const reasonRule = useReasonRule(reviewing);
  const surface = useRdSurface();
  const tabIds = useTabIds();
  const [attemptFailure, setAttemptFailure] = useState("");
  const [attemptDetail, setAttemptDetail] = useState<Detail["attempts"]["records"][number] | null>(null);
  const [reasonLeft, setReasonLeft] = useState(false);
  const [tab, setTab] = useState("info"), [receipt, setReceipt] = useState<PaymentReleaseReceipt | null>(null);
  const [pending, setPending] = useState(() => pendingPaymentRelease(owner, port.userId));
  const [missingReleaseKey, setMissingReleaseKey] = useState("");
  const [viewedCommandKey, setViewedCommandKey] = useState(recoveryCommandKey);
  const [localRelease, setLocalRelease] = useState(false);
  const releaseCheck = useReleaseCheck(localRelease);
  const generation = useRef(0), live = useRef(true), mutation = useRef(false), started = useRef(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const clearInaccessibleDetail = useCallback(() => {
    setDetail(null); setAttemptDetail(null); setReviewing(false); setConfirmed(false); setReason(""); setReasonLeft(false); setLocalRelease(false); setReceipt(null);
    announcePermissionDenied();
  }, []);
  const load = useCallback(async (reveal = false) => {
    const id = ++generation.current; setLoading(true); setError(""); setAttemptFailure(""); setAttemptDetail(null);
    setDetail(current => reveal && current?.record.id === recordId && current.record.userId === port.userId ? current : null);
    try {
      const next = await port.detail(recordId);
      if (live.current && id === generation.current) { setDetail(next); if (!started.current) { setReviewing(initialAction && next.record.capabilities.releaseAllowed && !pendingPaymentRelease(owner, port.userId)); started.current = true; } }
    } catch (failure) { if (live.current && id === generation.current) { setDetail(null); if (failure instanceof PaymentPasswordApiError && [401, 403, 404].includes(failure.status)) clearInaccessibleDetail(); setError(pendingPaymentRelease(owner, port.userId) && failure instanceof PaymentPasswordApiError && (failure.status === 403 || failure.status === 404 && failure.backendMessage === "SUPPORT_CUSTOMER_NOT_FOUND") ? "当前无权查看这个账户，原操作已保留，恢复权限后可查询。" : message(failure)); } }
    finally { if (live.current && id === generation.current) setLoading(false); }
  }, [port, recordId, initialAction, owner, epoch, clearInaccessibleDetail]);
  // 保留的详情抽屉重显时只恢复查看，不沿用上次勾选、理由和查无回执的结论。
  useLayoutEffect(() => {
    if (!started.current) return;
    setReviewing(false); setConfirmed(false); setReason(""); setReasonLeft(false);
    setLocalRelease(false); setMissingReleaseKey(""); setBusy(mutation.current);
    setPending(pendingPaymentRelease(owner, port.userId));
  }, [owner, port.userId]);
  useLayoutEffect(() => { live.current = true; void load(true); return () => { live.current = false; generation.current++; }; }, [load]);
  useEffect(() => {
    if (!busy && document.activeElement === document.body) contentRef.current?.closest<HTMLElement>('[role="dialog"]')?.focus();
  }, [busy, reviewing, pending]);
  const record = detail?.record;
  const frameStep = host?.confirmInline && reviewing && record ? "confirm" : "detail";
  const frameFooter = frameStep === "confirm" || record?.state === "ACTIVE" && mayRelease(session);
  const frameDirty = reviewing && (reason.trim().length > 0 || confirmed);
  const frameTitle = record ? confirmTitle(record) : "";
  const onFrame = host?.onFrame;
  const frameConfirming = reviewing && !!record;
  useEffect(() => { onFrame?.({ step: frameStep, busy, dirty: frameDirty, footer: !!frameFooter, title: frameTitle, confirming: frameConfirming }); }, [onFrame, frameStep, busy, frameDirty, frameFooter, frameTitle, frameConfirming]);
  // 进子页时焦点落在顶部「返回」上；从确认这一步回来也回到这里（OP-46，ST-56）。
  useEffect(() => { if (host && frameStep === "detail") backRef.current?.focus({ preventScroll: false }); }, [host ? 1 : 0, frameStep]); // eslint-disable-line react-hooks/exhaustive-deps
  const rejected = detail && viewedCommandKey ? paymentReleaseRecords(owner).find(row =>
    row.commandKey === viewedCommandKey && row.rejection && row.portKey === port.key && row.recordId === recordId) : undefined;
  const original = rejected || pending;
  const rejectionDetail = rejected && <>
    {rejected.currentVersion != null
      ? rejected.expectedVersion == null ? <>当前版本 {rejected.currentVersion}</> : <>按版本 {rejected.expectedVersion} 提交，当前版本 {rejected.currentVersion}。</>
      : rejected.rejection}
    {rejected.rejectionCode && <> · <span data-mono>{rejected.rejectionCode}</span></>}
  </>;
  const canRelease = !!record?.capabilities.releaseAllowed && mayRelease(session) && !pending && owner > 0;
  const canRetryMissingRelease = retryMissingRelease && pending && pending.commandKey === missingReleaseKey
    && pending.portKey === port.key && pending.recordId === recordId && isCompletePaymentRelease(pending)
    && pending.expiresAt > Date.now() && mayRelease(session);
  const reasonValid = reasonRule.ok(reason) && reason.trim().length >= 8 && reason.trim().length <= 200;
  async function execute(queryOnly: boolean, replay = false) {
    if (mutation.current || (!queryOnly && (loading || port.isRobot || writeBlockedReason)) || replay && !mayRelease(session) || !queryOnly && !replay && (!record || !canRelease || !reasonValid || !confirmed)) return;
    if (!queryOnly && !replay) setViewedCommandKey(undefined);
    mutation.current = true;
    if (!queryOnly) onWriteBusy?.(true);
    setBusy(true); setError(""); setReceipt(null); setMissingReleaseKey("");
    try {
      const next = queryOnly ? await queryPaymentRelease(owner, port) : replay ? await retryPaymentRelease(owner, port) : await submitPaymentRelease(owner, port, record!, reason.trim());
      if (!live.current) return;
      const rejected = next.status === "EXPLICIT_REJECTION" || next.status === "REJECTED";
      setViewedCommandKey(rejected ? next.commandKey : undefined);
      if (!rejected) setReceipt(next);
      setReviewing(false);
      if (rejected || next.status === "APPLIED") { await load(); setConfirmed(false); }
    } catch (failure) {
      if (!live.current) return;
      if (queryOnly && retryMissingRelease && pending && failure instanceof PaymentPasswordApiError
        && failure.status === 404 && failure.backendMessage === "PAYMENT_PASSWORD_COMMAND_NOT_FOUND") {
        setMissingReleaseKey(pending.commandKey);
        setError("没有查到原解除结果，原操作已保留。");
        return;
      }
      if (failure instanceof PaymentPasswordApiError && [401, 403, 404].includes(failure.status)) clearInaccessibleDetail();
      setError(message(failure));
    } finally { mutation.current = false; if (!queryOnly) onWriteBusy?.(false); if (live.current) { setBusy(false); const next = pendingPaymentRelease(owner, port.userId); setPending(next); if (next) setReviewing(false); window.dispatchEvent(new Event("nexion-payment-security-updated")); } }
  }
  async function attemptPage(next: number, size = detail?.attempts.pageSize ?? 10) {
    if (!detail || loading) return; const id = ++generation.current; setLoading(true); setError("");
    try { const attempts = await port.attempts(recordId, next, size); if (live.current && id === generation.current) setDetail({ ...detail, attempts }); }
    catch (failure) { if (live.current && id === generation.current) { if (failure instanceof PaymentPasswordApiError && [401, 403, 404].includes(failure.status)) clearInaccessibleDetail(); setError(message(failure)); setAttemptFailure(message(failure)); } }
    finally { if (live.current && id === generation.current) setLoading(false); }
  }
  if (!session) return null;
  if (surface) {
    const zone = `（${businessZone().label}）`;
    const opLabel = (operation: PaymentReleaseReceipt["operation"]) => operation === "RELEASE_LOCK" ? "解除支付密码锁定" : "解除支付密码异常";
    /** 查询后明确查不到原解除：说明并进待确认条，不另起一条错误（DT-12）。 */
    const notFound = !!pending && !!missingReleaseKey && pending.commandKey === missingReleaseKey;
    const retryOpen = canRetryMissingRelease || recoveryActions && !!original && !original.rejection && original.portKey === port.key && isCompletePaymentRelease(original) && original.expiresAt > Date.now();
    const waiting = !!pending && (receipt?.status === "PENDING" || receipt?.status === "NOT_FOUND");
    const pendingText = !original ? "" : original.rejection ? "" : notFound ? retryOpen ? "没有查到结果，原操作已保留，可以按原操作重试（同一对象、同一理由，24 小时内）。" : "没有查到结果，原操作已保留。"
      : waiting ? "还没有查到结果，原操作已保留，稍后再查询。" : original.expiresAt <= Date.now() ? "已过 24 小时，只能查询原操作。" : "不要重复提交，先查询原操作。";
    const notices = <>
      {loading && !detail && <BlockState state="loading" title="正在加载异常详情" />}
      {/* 详情没读到又有待确认时，读取失败和待确认并成一条：标题说待确认，正文先说为什么读不到，重新加载贴在正文下面；同一句「原操作已保留」不说两遍。 */}
      {/* 待确认条已经在说这件事时，不再另起一条（DT-12）；别的错误写进待确认条里。 */}
      {error && !pending && <Notice tone="danger" action={<Button size="sm" disabled={busy} onClick={() => void load()}>重新加载详情</Button>}>{error}</Notice>}
      {pending && !detail && <Notice tone="warn" title="解除结果未知" actionBelow action={error ? <Button size="sm" disabled={busy} onClick={() => void load()}>重新加载详情</Button> : undefined}>{error ? <><p>{error}</p>{!error.includes("原操作已保留") && <p>原操作已保留，详情读取成功后可查询。</p>}</> : "原操作已保留，详情读取成功后可查询。"}</Notice>}
      {/* 待确认条写原操作内容和时间，操作编号收进技术信息（OP-93 第 1 条、OP-154）。 */}
      {original && detail && <Notice tone={original.rejection ? "danger" : "warn"} title={original.rejection ? rejectedReleaseTitle : "解除结果未知"} actionBelow action={<>{!original.rejection && <Button size="sm" disabledReason={original.portKey !== port.key ? "请回原操作入口查询" : undefined} loading={busy} onClick={() => void execute(true)}>查询原操作</Button>}{retryOpen && <Button size="sm" disabledReason={!mayRelease(session) ? "当前缺少原操作权限" : busy ? "正在处理原操作" : writeBlockedReason} onClick={() => void execute(false, true)}>按原操作重试</Button>}{recoveryActions && original.portKey === port.key && original.rejection && <Button size="sm" disabled={busy} onClick={() => setLocalRelease(true)}>核实后解除</Button>}</>}>
        <p><span className="rd-keep">{opLabel(original.operation)}</span> · <span className="rd-keep"><ListTime value={original.createdAt} />{zone}</span>{pendingText && ` · ${pendingText}`}</p>
        {rejectionDetail && <p>{rejectionDetail}</p>}
        {error && !notFound && !/结果未知|原操作已保留/.test(error) && <p>{error}</p>}
        <Fold inset title="技术信息" summary="原操作的对象、理由、版本和编号"><RdFacts><RdFact k="原记录"><span data-mono>{original.recordId}</span></RdFact><RdFact k="原理由">{original.reason ?? "原记录没存这一项，只能查询原操作"}</RdFact><RdFact k="原版本">{original.expectedVersion ?? "原记录没存这一项，只能查询原操作"}</RdFact><RdFact k="操作编号"><span data-mono>{original.commandKey}</span></RdFact></RdFacts></Fold>
        {retryOpen && mayRelease(session) && !busy && writeBlockedReason && <p className="rd-toolbar-note">{writeBlockedReason}</p>}
      </Notice>}
      {/* 成功只写结果、操作者和时间；操作记录编号收进技术信息（OP-154）。 */}
      {receipt?.status === "APPLIED" && <><p className="ps-applied" role="status"><StatusTag tone="ok">已解除</StatusTag><span><AdminIdentityInline identity={receipt.changedByIdentity} fallback={receipt.changedBy} /> · {time(receipt.changedAt)}{zone}</span></p>
        <Fold inset title="技术信息" summary="这次解除的操作记录编号"><RdFacts><RdFact k="操作记录"><span data-mono>{receipt.auditId}</span></RdFact></RdFacts></Fold></>}
      {receipt && receipt.status !== "REJECTED" && receipt.status !== "APPLIED" && !pending && <Notice tone="warn" title="处理结果未知">稍后再查询原操作。</Notice>}
    </>;
    const content = record && detail && <>
      <JudgmentPoints rows={[{ label: "操作对象", value: userLabel }, { label: "当前状态", value: <PaymentSecurityState record={record} /> }, { label: "凭证类型", value: "支付密码" }, { label: "锁定到", value: record.lockedUntil ? `${time(record.lockedUntil)}${zone}` : "—" }]} />
      <PageTabs ids={tabIds} level={2} label="支付异常详情内容" value={tab} onChange={setTab} items={[{ value: "info", label: "异常信息" }, { value: "attempts", label: "近期验证记录" }, { value: "audit", label: "处置审计" }]} />
      <div {...tabIds.panel(tab)} className="rd-tab-pane">
        {tab === "info" && <RdFacts><RdFact k="异常原因">{record.reason}</RdFact><RdFact k="开始时间">{time(record.startedAt)}{zone}</RdFact><RdFact k="累计输错">{record.failedAttempts ?? "未确认"} 次</RdFact><RdFact k="错误统计窗口">{record.windowMinutes ?? "未确认"} 分钟</RdFact></RdFacts>}
        {tab === "attempts" && <><Table aria-label="异常关联验证记录" label="异常关联验证记录" className="c5-attempts"><thead><tr><Th>时间{zone}</Th><Th>用途</Th><Th>结果</Th><Th>来源</Th></tr></thead><tbody>{loading ? <TableLoading columns={4} /> : attemptFailure ? <TableMessage columns={4}>记录尚未确认，请重新加载详情</TableMessage> : detail.attempts.records.map(row => <Tr key={row.id} onOpen={() => setAttemptDetail(row)} selected={attemptDetail?.id === row.id}><Td><Cell num main={<ListTime value={row.occurredAt} />} /></Td><Td>{row.purpose === "PAYMENT" ? "确认购买或置换" : "修改支付密码"}</Td><Td>{{ SUCCEEDED: "验证通过", INCORRECT: "密码不正确", LOCKED: "暂时锁定", BUSINESS_REJECTED: "交易条件不满足，未计为输错" }[row.result]}</Td><Td>{row.channel}</Td></Tr>)}{!loading && !attemptFailure && !detail.attempts.records.length && <TableMessage columns={4}>暂无相关验证记录</TableMessage>}</tbody></Table>{!attemptFailure && <Pager label="异常关联验证记录" total={detail.attempts.total} page={detail.attempts.pageNum} pageSize={detail.attempts.pageSize} sizes={[10, 20, 50]} loading={loading} onPage={next => void attemptPage(next)} onPageSize={size => void attemptPage(1, size)} />}{attemptDetail && <RdFacts><RdFact k="时间">{time(attemptDetail.occurredAt)}{zone}</RdFact><RdFact k="访问地址（已脱敏）">{attemptDetail.clientIpMasked || "未记录"}</RdFact></RdFacts>}</>}
        {tab === "audit" && <Timeline entries={detail.audit.map(row => ({ id: row.id, action: auditActionText[row.action] ?? "支付安全操作", actor: row.operator, actorIdentity: row.operatorIdentity, at: row.occurredAt, detail: <>{row.reason}<span className="ps-audit-ref">审计编号 <span data-mono>{row.id}</span></span></> }))} />}
      </div>
      <Fold title="忘记支付密码时如何处理" summary="用户自行重设"><p>请用户在 App 或 H5 验证本人后自行重设。</p><p>运营不能查看或代设支付密码。</p></Fold>
    </>;
    const releaseShown = record?.state === "ACTIVE" && mayRelease(session);
    const releaseBlocked = busy ? "正在提交" : loading ? "正在加载" : pending ? notFound && retryOpen ? "有一笔解除结果未知，可以按原操作重试" : "有一笔解除结果未知，先查询原操作" : record && !record.capabilities.releaseAllowed ? record.capabilities.disabledReason || "当前记录不可解除" : writeBlockedReason;
    const releaseButton = releaseShown && record && <Button variant={host ? "primary" : undefined} disabledReason={releaseBlocked} onClick={() => { setReviewing(true); setConfirmed(false); }}>{actionText(record)}</Button>;
    const releaseNote = releaseShown && !busy && !loading && !pending && record?.capabilities.releaseAllowed ? writeBlockedReason : undefined;
    // 确认框按 OP-42：标题、生效标签、影响一句、对象和范围、勾选、操作理由、按钮。
    const confirmBlocked = !canRelease ? "当前记录不能解除" : !confirmed && !reasonValid ? `请先勾选核对，并写至少 ${reasonRule.min} 字的操作理由` : !confirmed ? "请先勾选核对" : !reasonValid ? reasonRule.hint(reason) || `请写至少 ${reasonRule.min} 字的操作理由` : writeBlockedReason;
    const confirmBody = record && <>
      <p className="ps-impact">{record.capabilities.effectDescription}只影响钱包余额付款，不改变登录状态，不修改支付密码，不会自动完成付款。</p>
      <RdFacts><RdFact k={objectNoun}>{userLabel}</RdFact><RdFact k="当前状态"><PaymentSecurityState record={record} /></RdFact><RdFact k="本次解除范围">{record.type === "PAYMENT_PASSWORD_EXCEPTION" ? "仅本条支付密码异常标记" : "仅本条支付密码锁定"}</RdFact><RdFact k="锁定到">{record.lockedUntil ? `${time(record.lockedUntil)}${zone}` : "—"}</RdFact></RdFacts>
      <Check checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.target.checked)} label="我已核对操作对象、异常信息和解除影响" />
      <RdField label="操作理由" required hint={`至少 ${reasonRule.min} 字`} error={reasonLeft && !reasonValid ? reasonRule.hint(reason) || `请写至少 ${reasonRule.min} 字的操作理由` : undefined}>{control => <Textarea {...control} disabled={busy} value={reason} onChange={event => setReason(event.target.value)} onBlur={() => setReasonLeft(true)} rows={3} count={`${visibleReasonLength(reason)}/${reasonRule.max}`} placeholder="写清工单号和处理依据" />}</RdField>
      {error && <Notice tone="danger">{error}</Notice>}
    </>;
    const confirmFooter = record && <Decision note={canRelease && reasonValid && confirmed && !busy ? writeBlockedReason : undefined} others={<Button disabled={busy} onClick={() => setReviewing(false)}>取消</Button>} primary={<Button variant="primary" loading={busy} loadingText="提交中…" disabledReason={confirmBlocked} onClick={() => void execute(false)}>确认{actionText(record)}</Button>} />;
    const confirmDirty = reviewing && (reason.trim().length > 0 || confirmed);
    const localReleaseModal = localRelease && recoveryActions && rejected && original && <RdModal title="解除原操作记录" icon={ShieldCheck} busy={busy} dirty={releaseCheck.verified} onClose={() => setLocalRelease(false)} footer={<Decision others={<Button onClick={() => setLocalRelease(false)}>返回</Button>} primary={<Button variant="primary" disabledReason={releaseCheck.reason} onClick={() => { releaseRejectedPaymentRelease(owner, port, original.commandKey); setLocalRelease(false); setError(""); }}>确认解除</Button>} />}><ReleaseBody label={userLabel + " · 原支付密码解除"} explain={original.rejection}>{releaseCheck.check}</ReleaseBody></RdModal>;
    const stackedConfirm = reviewing && record && !(host?.confirmInline) && <RdModal title={confirmTitle(record)} icon={ShieldAlert} sub={<StatusTag tone="progress" filled>立即生效</StatusTag>} busy={busy} dirty={confirmDirty} onClose={() => setReviewing(false)} footer={confirmFooter}><div className="ps-confirm">{confirmBody}</div></RdModal>;
    if (!host) return <RdDrawer open title="支付密码异常详情" icon={ShieldAlert} onClose={onClose} busy={busy} footer={<Decision note={releaseNote} others={<Button disabled={busy} onClick={onClose}>关闭</Button>} primary={releaseButton} />}>
      {notices}{content}{localReleaseModal}{stackedConfirm}
    </RdDrawer>;
    const inlineConfirm = !!host.confirmInline && reviewing && !!record;
    return <div ref={contentRef} className="ps-subpage" aria-busy={busy || undefined}>
      {inlineConfirm ? <div className="ps-confirm">{confirmBody}</div> : <>
        <button ref={backRef} type="button" className="ps-back" disabled={busy} onClick={host.onBack}><ChevronLeft size={16} aria-hidden />{host.backLabel}</button>
        <h3 className="ps-subpage-title">支付密码异常详情</h3>
        {notices}{content}
      </>}
      {localReleaseModal}{stackedConfirm}
      {host.footer && createPortal(inlineConfirm ? confirmFooter : <Decision note={releaseNote} primary={releaseButton} />, host.footer)}
    </div>;
  }
  return <div className="payment-security"><Modal className="payment-security" icon="shield" sub={reviewing ? <StatusTag tone="progress" filled>立即生效</StatusTag> : undefined} title={reviewing && record ? `解除支付密码${record.type === "PAYMENT_PASSWORD_EXCEPTION" ? "异常标记" : "锁定"}` : "支付密码异常详情"} onClose={onClose} busy={busy} wide footer={<><PsButton disabled={busy} onClick={() => reviewing ? setReviewing(false) : onClose()}>{reviewing ? "返回详情" : "关闭"}</PsButton>{reviewing ? <PsButton primary disabled={busy || !canRelease || !reasonRule.ok(reason) || !confirmed || !!writeBlockedReason} title={canRelease && reasonRule.ok(reason) && confirmed && !busy ? writeBlockedReason : undefined} onClick={() => void execute(false)}>{busy ? "正在提交…" : "确认解除"}</PsButton> : record?.state === "ACTIVE" && mayRelease(session) && <PsButton primary disabled={busy || loading || !canRelease || !!writeBlockedReason} title={!busy && !loading && canRelease ? writeBlockedReason : undefined} onClick={() => { setReviewing(true); setConfirmed(false); }}>{actionText(record)}</PsButton>}</>}>
    <div ref={contentRef} className="ps-modal-content">
      {loading && <div className="ps-skeleton" role="status" aria-label="正在加载异常详情"><span /><span /><span /></div>}
      {error && (surface
        ? <Notice tone={pending ? "warn" : "danger"} action={!busy && <button className="ps-link" onClick={() => void load()}>重新加载详情</button>}>{error}</Notice>
        : <p className="ps-reason" role="alert">{error} {!busy && <button className="ps-link" onClick={() => void load()}>重新加载详情</button>}</p>)}
      {pending && !detail && <div className="ps-pending" role="status"><p>解除结果未知。原操作已保留，详情读取成功后可查询。</p></div>}
      {pending && original && detail && <div className="ps-pending" role="status">{surface ? !error && <Notice tone="warn">解除结果未知，请查询原操作，不要重复提交。</Notice> : <p>解除结果未知，请查询原操作，不要重复提交。</p>}{surface && <Fold inset title="原解除操作" summary="对象、理由、版本与操作编号"><RdFacts><RdFact k="原记录"><span data-mono>{original.recordId}</span></RdFact><RdFact k="原理由">{original.reason ?? "原记录没存这一项，只能查询原操作"}</RdFact><RdFact k="原版本">{original.expectedVersion ?? "原记录没存这一项，只能查询原操作"}</RdFact><RdFact k="操作编号"><span data-mono>{original.commandKey}</span></RdFact></RdFacts></Fold>}<PsButton disabled={busy || pending.portKey !== port.key} onClick={() => void execute(true)}>{busy ? "正在查询…" : "查询本次结果"}</PsButton>{canRetryMissingRelease && <PsButton disabled={busy || !!writeBlockedReason} title={!busy ? writeBlockedReason : undefined} onClick={() => void execute(false, true)}>按原操作重试</PsButton>}{pending.portKey !== port.key && <p className="ps-secondary">请回原操作入口查询。</p>}</div>}
      {receipt?.status === "APPLIED" && <p role="status"><strong className="ps-released">解除已确认，审计记录已核对</strong><br /><span className="ps-secondary">{receipt.auditId} · <AdminIdentityInline identity={receipt.changedByIdentity} fallback={receipt.changedBy} /> · {time(receipt.changedAt)}</span></p>}
      {rejected && <p className="ps-reason" role="status">{rejectedReleaseTitle} · {rejectionDetail}<br /><span className="ps-secondary">{rejected.recordId} · 原版本 {rejected.expectedVersion ?? "未记录"} · {rejected.reason} · {rejected.commandKey}</span></p>}
      {(receipt?.status === "PENDING" || receipt?.status === "NOT_FOUND") && <p className="ps-secondary">处理结果未知，请稍后再查询本次结果。</p>}
      {record && <>
        <dl className="ps-facts"><div><dt>操作对象</dt><dd className="ps-user">{userLabel}</dd></div><div><dt>当前状态</dt><dd><PaymentSecurityState record={record} /></dd></div><div><dt>{reviewing ? "本次解除范围" : "凭证类型"}</dt><dd>{reviewing ? "仅本条" : ""}<span className="ps-payment">支付密码</span>{reviewing ? record.type === "PAYMENT_PASSWORD_EXCEPTION" ? "异常标记" : "锁定" : ""}</dd></div>{record.lockedUntil && <div><dt>锁定到</dt><dd>{time(record.lockedUntil)}</dd></div>}</dl>
        {reviewing ? <><p className="ps-description">{record.capabilities.effectDescription} 仅影响钱包余额付款的支付密码验证；银行卡支付和 USDT 链上直付不受此锁定影响。本次操作不改变登录状态，不修改支付密码，也不会自动完成付款。</p>{surface
          ? <RdField label="解除原因" required hint={`至少 ${reasonRule.min} 字`} error={reasonLeft ? reasonRule.hint(reason) || undefined : undefined}>{control => <Textarea {...control} disabled={busy} value={reason} onChange={event => setReason(event.target.value)} onBlur={() => setReasonLeft(true)} minLength={8} maxLength={200} rows={3} count={`${visibleReasonLength(reason)}/${reasonRule.max}`} placeholder="写清已核查的事实和解除依据" />}</RdField>
          : <label className="ps-field"><span>解除原因 <span className="ps-reason">*</span></span><textarea disabled={busy} value={reason} onChange={event => setReason(event.target.value)} minLength={8} maxLength={200} rows={3} placeholder="请输入已核查的事实和解除依据，至少8个字" /><span className="ps-secondary">{reasonRule.hint(reason) || `${reason.trim().length} / ${reasonRule.max} 字`}</span></label>}<label className="ps-check"><input disabled={busy} type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />我已核对操作对象、异常信息和解除影响，确认执行本次解除。</label></> : <>
          <div className="ps-tabs">{[["info", "异常信息"], ["attempts", "近期验证记录"], ["audit", "处置审计"]].map(([value, label]) => <button key={value} className="ps-tab" aria-pressed={tab === value} onClick={() => setTab(value)}>{label}</button>)}</div>
          {tab === "info" && <><Facts record={record} /><dl className="ps-facts"><div><dt>开始时间</dt><dd>{time(record.startedAt)}</dd></div><div><dt>累计输错</dt><dd>{record.failedAttempts ?? "未确认"} 次 / {record.windowMinutes ?? "未确认"} 分钟</dd></div></dl><p className="ps-description">登录安全与支付安全分别处理；解除后原异常与审计记录继续保留。</p>{!canRelease && mayRelease(session) && <p className="ps-secondary">{pending ? "请先查询上一笔解除结果。" : record.capabilities.disabledReason}</p>}</>}
          {tab === "attempts" && <><div className="ps-table-scroll"><table className="ps-table"><thead><tr><th>时间</th><th>用途</th><th>结果</th><th>来源</th></tr></thead><tbody>{detail.attempts.records.map(row => <tr key={row.id}><td><ListTime value={row.occurredAt} /></td><td>{row.purpose === "PAYMENT" ? "购买或置换" : "修改支付密码"}</td><td className={row.result === "INCORRECT" ? "ps-reason" : ""}>{{ SUCCEEDED: "验证通过", INCORRECT: "密码不正确", LOCKED: "暂时锁定", BUSINESS_REJECTED: "交易条件不满足" }[row.result]}</td><td>{row.channel}</td></tr>)}{!detail.attempts.records.length && <tr><td colSpan={4}>暂无相关验证记录</td></tr>}</tbody></table></div><DataListPager label="异常关联验证记录" page={detail.attempts.pageNum} pageSize={detail.attempts.pageSize} total={detail.attempts.total} onPageChange={next => void attemptPage(next)} onPageSizeChange={size => void attemptPage(1, size)} pageSizeOptions={[10, 20, 50]} /></>}
          {tab === "audit" && <div className="ps-audit">{detail.audit.map(row => <div key={row.id}><strong>{auditActionText[row.action] ?? "支付安全操作"}</strong><p>{row.reason}</p><p className="ps-secondary"><ListTime value={row.occurredAt} /> · <AdminIdentityInline identity={row.operatorIdentity} fallback={row.operator} /> · {row.id}</p></div>)}{!detail.audit.length && <p>暂无处置记录</p>}</div>}
        </>}
        {surface ? <Fold inset title="忘记支付密码时如何处理" summary="用户自己重设"><p className="ps-description">支付密码无法恢复，只能重置：引导用户在 App 或 H5 完成身份验证后重设。运营不能查看、代设或清除支付密码。</p></Fold> : <details className="ps-help"><summary>忘记支付密码时如何处理</summary><p>支付密码无法恢复，只能重置：引导用户在 App 或 H5 完成身份验证后重设。运营不能查看、代设或清除支付密码。</p></details>}
      </>}
    </div>
  </Modal></div>;
}

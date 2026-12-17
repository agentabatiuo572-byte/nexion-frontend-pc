"use client";

/**
 * C1「修改邀请人」弹窗（boards 05a–05d，B166）：第 1 步找新邀请人，第 2 步核对影响并提交审批，第 3 步是另一位超级管理员在「操作记录与审批」里批。
 * 找人、预览、提交和恢复走 lib/admin/c1-sponsor-change.ts。
 * 步骤只能顺着走：第 2 步回第 1 步用「上一步」（rd Steps 是只读进度，CP-47 的「可点已到达的步」没做）。
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { UserPen } from "lucide-react";
import {
  AdminIdentityInline, BlockState, Button, Change, Explain, Fact, Facts, Field, Input, Modal, Notice, ReleaseModal, Segments, StatusTag, Steps, Textarea,
} from "@/app/components/rd";
import type { InviterView } from "@/app/components/invitation/invitation-view";
import { fetchA2ReasonPolicy, visibleReasonLength } from "@/lib/admin/a2-client";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { businessStamp, businessZone } from "@/lib/admin/business-time";
import { isRetryExpired } from "@/lib/admin/pending-mutation-store";
import { isUsersRouteAbsent, UsersRequestError } from "@/lib/admin/user360-client";
import {
  fetchSponsorPreview, findSponsorCandidate, isSponsorPermissionDenied, sponsorAuditHref, SPONSOR_FIND_REJECT, SPONSOR_INCOMPLETE, SPONSOR_STALE,
  type SponsorFindBy, type SponsorFindInput, type SponsorLock, type SponsorParty, type SponsorPendingRecord, type SponsorPreview, type SponsorQueryState, type SponsorSubmitOutcome,
} from "@/lib/admin/c1-sponsor-change";
import { statusView } from "./c1-user-cells";
import { statusCell } from "./types";
import { fmtNum } from "@/lib/format";
import { SponsorAdvisorSplit, SponsorConsequences, SponsorCountNote, SponsorKeyFacts, SponsorParties, SponsorUndoFact, Who } from "./c1-sponsor-review";
import { TechInfo } from "../recovery-panel";
import { CustomerText } from "../customer-cell";

export interface SponsorSubject {
  userKey: string;
  userNo: string;
  nickname: string;
  /** 确认框对象行的手机号（PRD 第 5 条），按 C1 列表已读到的字段原样传。 */
  phoneFull?: string | null;
  phoneMasked?: string | null;
  status: unknown;
  vRank: string;
  inviter: InviterView | undefined;
}

// 生效标签本身不带虚线，解释放在旁边的问号里（VS-85、VS-106，boards 05b）。
const EFFECT = <>
  <StatusTag tone="progress" filled>批准后生效</StatusTag>
  <Explain label="批准后生效的说明" content={<><p>另一位超级管理员批准后才改，你自己不能批。</p><p>批准前邀请人和专属客服都不变；批准时系统重新核对，情况变了会驳回。</p></>} />
</>;
const REASON_FORMAT = "操作理由不能以 { 或 [ 开头，也不能带网址";
const PENDING_NOTE = "审批结果出来前不能再提交。";
const FIND_BY: { value: SponsorFindBy; label: string; placeholder: string }[] = [
  { value: "REFERRAL_CODE", label: "邀请码", placeholder: "比如 NX7K2Q9P" },
  { value: "USER_NO", label: "用户编码", placeholder: "比如 U00000077" },
  { value: "PHONE", label: "手机号", placeholder: "如 0912345678" },
];

/** 预览过期后读到的最新影响和上次比，只写两次回包里看得出的变化（影响人数、换专属客服的人数），不猜原因（OP-97）。 */
function changedText(before: SponsorPreview, after: SponsorPreview) {
  const count = (value: number | null | undefined) => value === null || value === undefined ? "—" : fmtNum(value);
  const parts = [
    before.affected.total !== after.affected.total && `影响人数 ${count(before.affected.total)} → ${count(after.affected.total)} 人`,
    before.advisor?.rebindTotal !== after.advisor?.rebindTotal && `换专属客服 ${count(before.advisor?.rebindTotal)} → ${count(after.advisor?.rebindTotal)} 人`,
  ].filter(Boolean);
  // 变了的人数在下面关键信息里已经写了「上次」，这里不再重复数字（DP-61）。
  return parts.length ? "下面写着「上次」的就是变了的人数。" : "人数没变，影响范围的其他内容有变化。";
}

/** 「账户状态」字段写「正常 · 团队等级 V3」；「状态和等级」字段已经写了等级，只写「正常 · V3」。未知写「未知」（TX-40）。 */
const statusLine = (status: unknown, vRank: string | null | undefined, rankNamed = false) => `${statusCell(statusView(status).label)} · ${rankNamed ? "" : "团队等级 "}${vRank ?? "—"}`;
const inviterLine = (view: InviterView | undefined) => {
  if (!view || view.kind === "none") return <span className="rd-weak">无</span>;
  if (view.kind === "deleted") return <><span data-mono>{view.userNo}</span> · 已删除</>;
  if (view.kind === "unknown") return "无法确认";
  return <>{view.nickname ?? ""}{view.nickname ? " · " : ""}<span data-mono>{view.userNo}</span></>;
};

type Lookup =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "found"; candidate: SponsorParty }
  | { state: "rejected"; message: string }
  | { state: "failed" };
type PreviewState =
  | { state: "loading" }
  | { state: "ready"; data: SponsorPreview }
  | { state: "failed"; message: string };
type Policy = { min: number; max: number } | "loading" | "failed";

export function SponsorChangeModal({ subject, onClose, onDone, submit, auditHref, onBlocked, onAccessLost, lockFor, initialFind }: {
  subject: SponsorSubject;
  onClose: () => void;
  /** 提交有了结果：成功（页面弹提示）或结果未知（页面挂待确认条）。弹窗由页面关掉。 */
  onDone: (outcome: Extract<SponsorSubmitOutcome, { kind: "ok" | "unknown" }>) => void;
  submit: (preview: SponsorPreview, reason: string, findInput: SponsorFindInput) => Promise<SponsorSubmitOutcome>;
  /** 「操作记录与审批」可达时的链接（ST-58），不可达不给。 */
  auditHref: string | null;
  onBlocked: () => void;
  onAccessLost: (cause: "permission" | "unavailable") => void;
  lockFor: (subjectUserNo: string, newSponsorUserNo: string) => SponsorLock | undefined;
  initialFind?: SponsorFindInput;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [by, setBy] = useState<SponsorFindBy>(initialFind?.by ?? "REFERRAL_CODE");
  const [value, setValue] = useState(initialFind?.value ?? "");
  const [country, setCountry] = useState(initialFind?.country ?? "");
  const [formatShown, setFormatShown] = useState(false);
  const [lookup, setLookup] = useState<Lookup>({ state: "idle" });
  const lookupSeq = useRef(0);
  const [preview, setPreview] = useState<PreviewState>({ state: "loading" });
  const previewSeq = useRef(0);
  /** 预览过期（409 SPONSOR_PREVIEW_STALE）后：stale 时框不关、等「读取最新」；读到后记下上次的样子，写出变了什么（OP-97）。 */
  const [stale, setStale] = useState(false);
  const [previous, setPrevious] = useState<SponsorPreview | null>(null);
  const [reason, setReason] = useState("");
  const [reasonTouched, setReasonTouched] = useState(false);
  const [policy, setPolicy] = useState<Policy>("loading");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [submitError, setSubmitError] = useState("");
  const [conflict, setConflict] = useState<Extract<SponsorSubmitOutcome, { kind: "pending" }>>();

  useEffect(() => {
    let alive = true;
    fetchA2ReasonPolicy().then((rule) => { if (alive) setPolicy({ min: Math.max(8, rule.minChars), max: Math.min(200, rule.maxChars) }); }, () => { if (alive) setPolicy("failed"); });
    return () => { alive = false; };
  }, []);

  // 第 1 步：改了找法或输入，找到的人作废，「下一步」不可用（ST-29）；晚到的结果丢掉（ST-27）。
  const accessFailure = (error: unknown) => {
    const cause = isSponsorPermissionDenied(error) ? "permission" : isUsersRouteAbsent(error) ? "unavailable" : null;
    if (!cause) return false;
    lookupSeq.current++;
    previewSeq.current++;
    onAccessLost(cause);
    return true;
  };
  const edit = (next: () => void) => { lookupSeq.current += 1; next(); setLookup({ state: "idle" }); };
  const trimmed = value.trim();
  const formatProblem = by === "PHONE"
    ? (!/^\+?\d{1,4}$/.test(country.trim()) || !/^\d+$/.test(trimmed) ? "国家码如 +84；号码只填数字。" : "")
    : by === "REFERRAL_CODE" && /^CS/i.test(trimmed) ? SPONSOR_FIND_REJECT.SPONSOR_CS_CODE_NOT_ALLOWED : "";
  const find = () => {
    setFormatShown(true);
    if (!trimmed || formatProblem) return;
    const seq = ++lookupSeq.current;
    setLookup({ state: "loading" });
    findSponsorCandidate(subject.userKey, by, by === "PHONE" ? value : trimmed, country).then((candidate) => {
      if (seq === lookupSeq.current) setLookup({ state: "found", candidate });
    }, (error) => {
      if (seq !== lookupSeq.current) return;
      if (accessFailure(error)) return;
      const code = error instanceof UsersRequestError ? error.code ?? "" : "";
      setLookup(SPONSOR_FIND_REJECT[code] ? { state: "rejected", message: SPONSOR_FIND_REJECT[code] } : { state: "failed" });
    });
  };

  const loadPreview = (keepPrevious?: SponsorPreview) => {
    if (lookup.state !== "found") return;
    const seq = ++previewSeq.current;
    setPreview({ state: "loading" });
    fetchSponsorPreview(subject.userKey, lookup.candidate.userNo).then((data) => {
      if (seq !== previewSeq.current) return;
      setPreview({ state: "ready", data });
      setPrevious(keepPrevious ?? null);
    }, (error) => {
      if (seq === previewSeq.current && !accessFailure(error)) setPreview({ state: "failed", message: displayAdminReadError(error) });
    });
  };
  const goStep2 = () => { setStep(2); setStale(false); setPrevious(null); setSubmitError(""); setConflict(undefined); loadPreview(); };
  const readLatest = () => {
    if (preview.state !== "ready") return;
    const before = preview.data;
    setStale(false);
    setReason(""); setReasonTouched(false);
    loadPreview(before);
  };

  // 理由：可见字符计数，和全后台同一种算法（OP-21）。
  const length = visibleReasonLength(reason);
  const rule = typeof policy === "object" ? policy : { min: 8, max: 200 };
  const reasonText = reason.trim();
  const reasonProblem = length > rule.max ? `最多 ${rule.max} 字，请删掉 ${length - rule.max} 字`
    : /^[{[]/.test(reasonText) || reasonText.includes("://") ? REASON_FORMAT
      : length < rule.min ? `还差 ${rule.min - length} 字` : "";
  const ready = preview.state === "ready" ? preview.data : null;
  const incomplete = ready?.completeness === "INCOMPLETE";
  const locked = step === 2 && ready ? conflict?.lock ?? lockFor(ready.subject.userNo, ready.newSponsor.userNo) : undefined;
  const blockedByPending = !!locked || !!conflict;
  const submitBlock = locked ? (locked.role === "SUBJECT" ? "这位用户已有待审批申请" : "新邀请人已有待审批申请")
    : conflict ? PENDING_NOTE
      : preview.state === "loading" ? "影响范围还没算出来"
      : preview.state === "failed" ? "影响范围计算失败，不能提交"
        : incomplete ? "影响范围不完整，不能提交"
          : stale ? "影响范围变了，先加载最新"
            : policy === "loading" ? "理由规则还没加载出来"
              : policy === "failed" ? "理由规则加载失败，暂时无法提交"
                : length < rule.min && !/^[{[]/.test(reasonText) ? `写至少 ${rule.min} 字的操作理由`
                  : reasonProblem || undefined;

  const send = async () => {
    if (sending.current) return;
    if (!ready || submitBlock) { setReasonTouched(true); return; }
    sending.current = true;
    setBusy(true);
    setSubmitError("");
    try {
      const outcome = await submit(ready, reasonText, { by, value, country });
      if (outcome.kind === "stale") setStale(true);
      else if (outcome.kind === "pending") {
        setConflict(outcome);
        if (outcome.lock) onBlocked();
      } else {
        onDone(outcome);
        if (outcome.kind === "unknown" && outcome.permissionDenied) onAccessLost("permission");
      }
    } catch (error) {
      if (!accessFailure(error)) setSubmitError(displayAdminError(error));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const steps = <Steps label="修改邀请人的步骤" items={[
    { label: "找新邀请人", state: step === 1 ? "current" : "done" },
    { label: "核对影响并提交", state: step === 2 ? "current" : "todo" },
    { label: "另一位超级管理员审批", state: "todo" },
  ]} />;
  const current = FIND_BY.find((item) => item.value === by)!;
  const fieldError = formatShown && formatProblem ? formatProblem : lookup.state === "rejected" ? lookup.message : undefined;

  const step1 = <>
    {steps}
    <Facts>
      <Fact k="用户"><CustomerText row={{ nickname: subject.nickname === subject.userNo ? undefined : subject.nickname, userNo: subject.userNo, phoneFull: subject.phoneFull, phoneMasked: subject.phoneMasked }} /></Fact>
      <Fact k="账户状态">{statusLine(subject.status, subject.vRank)}</Fact>
      <Fact k="现在的邀请人">{inviterLine(subject.inviter)}</Fact>
    </Facts>
    <Field label="怎么找新邀请人">
      <Segments label="怎么找新邀请人" value={by} onChange={(next) => edit(() => { setBy(next); setValue(""); setFormatShown(false); })}
        items={FIND_BY.map(({ value: item, label }) => ({ value: item, label }))} />
    </Field>
    <Field label={by === "PHONE" ? "国家码和号码" : current.label} required error={fieldError}>
      {(control) => <div className="c1sp-find">
        {by === "PHONE" && <Input className="c1sp-country" aria-label="国家码" placeholder="如 +84" value={country}
          aria-invalid={formatShown && !/^\+?\d{1,4}$/.test(country.trim()) ? true : undefined}
          onChange={(event) => edit(() => setCountry(event.target.value))} onKeyDown={(event) => { if (event.key === "Enter") find(); }} />}
        <Input {...control} placeholder={current.placeholder} value={value} autoComplete="off"
          onChange={(event) => edit(() => setValue(event.target.value))} onKeyDown={(event) => { if (event.key === "Enter") find(); }} />
        <Button loading={lookup.state === "loading"} loadingText="查找中…" onClick={find}>查找</Button>
      </div>}
    </Field>
    {lookup.state === "failed" && <Notice tone="warn" action={<Button size="sm" onClick={find}>重试</Button>}>查找失败，请稍后重试；一直失败请联系值班人员。</Notice>}
    {lookup.state === "found" && <section className="c1sp-found" aria-label="找到的人">
      <div className="c1sp-sub">找到的人</div>
      <Facts>
        <Fact k="新邀请人">{lookup.candidate.nickname} · <span data-mono>{lookup.candidate.userNo}</span></Fact>
        {lookup.candidate.referralCode && <Fact k="邀请码"><span data-mono>{lookup.candidate.referralCode}</span></Fact>}
        <Fact k="状态和等级">{statusLine(lookup.candidate.status, lookup.candidate.vRank, true)}</Fact>
        <Fact k="专属客服">{lookup.candidate.supportAdvisorName
          ? <AdminIdentityInline identity={lookup.candidate.supportAdvisorIdentity} fallback={lookup.candidate.supportAdvisorName} />
          : <span className="rd-weak">无</span>}</Fact>
      </Facts>
    </section>}
  </>;

  const lockedHref = blockedByPending && sponsorAuditHref(auditHref, locked?.lockedUserNo, locked?.operationId);
  const auditLink = lockedHref ? <Link className="rd-link" href={lockedHref} prefetch={false}>{locked ? "查看审批单 →" : "待审批"}</Link> : null;
  const step2 = <>
    {steps}
    {blockedByPending && <Notice tone="warn" title={locked?.role === "SUBJECT" ? "这位用户已有待审批的修改邀请人申请" : locked ? `新邀请人${ready?.newSponsor.nickname}已有待审批的修改邀请人申请` : undefined}>
      {PENDING_NOTE}{auditLink && <> {auditLink}</>}
    </Notice>}
    {stale && <Notice tone="warn" title="影响范围变了" action={<Button size="sm" onClick={readLatest}>加载最新</Button>}>影响范围已变化，这次没有提交。请看最新影响后重新提交。</Notice>}
    {previous && ready && <Notice tone="warn" title="最新影响和上次不同">
      {changedText(previous, ready)}理由已清空，核对后重新填写。
    </Notice>}
    {submitError && <Notice tone="danger">{submitError}</Notice>}
    {preview.state === "loading" && <BlockState state="loading" title="正在计算影响范围…" />}
    {preview.state === "failed" && <BlockState state="error" title="影响范围计算失败" detail={preview.message} onRetry={() => loadPreview()} />}
    {ready && incomplete && <>
      <Notice tone="warn" title="影响范围不完整，不能提交">
        <ul className="c1sp-reasons">{ready.incompleteReasons.map((code) => <li key={code}>{SPONSOR_INCOMPLETE[code] ?? "影响范围没算全"}</li>)}</ul>
        <p>请联系值班人员核对后再改。</p>
      </Notice>
      <Facts>
        <Fact k="影响人数（预览时）">—</Fact>
        <Fact k="邀请人"><Change from={ready.oldSponsor ? <Who party={ready.oldSponsor} /> : <span className="rd-weak">无</span>} to={<Who party={ready.newSponsor} />} /></Fact>
      </Facts>
    </>}
    {ready && !incomplete && <>
      <SponsorKeyFacts preview={ready} label={previous ? "影响人数（最新）" : "影响人数（预览时）"} before={previous ?? undefined}
        extra={blockedByPending || stale ? undefined : <SponsorUndoFact preview={ready} />} />
      <SponsorCountNote preview={ready} />
      {!blockedByPending && <>
        <SponsorParties id="c1sp-parties" preview={ready} title="三方现在的情况" advisor={!!ready.advisor} />
        {ready.advisor && <SponsorAdvisorSplit id="c1sp-advisor" preview={ready} title="专属客服怎么变" />}
        <SponsorConsequences preview={ready} title="批准后会怎样" showAdvisor={!!ready.advisor} />
        {policy === "failed"
          ? <Notice tone="warn">理由规则加载失败，暂时无法提交。请关闭弹窗后重试。</Notice>
          : <Field label="操作理由" required hint={`至少 ${rule.min} 字`} error={reasonTouched && reasonProblem ? reasonProblem : undefined}>
            <Textarea placeholder="写清工单号和处理依据" value={reason} disabled={busy} count={`${length}/${rule.max}`}
              onChange={(event) => setReason(event.target.value)} onBlur={() => setReasonTouched(true)} />
          </Field>}
      </>}
    </>}
  </>;

  return (
    <Modal title="修改邀请人" icon={UserPen} sub={EFFECT} onClose={onClose} busy={busy} inputScope={step} wide
      footer={step === 1 ? <>
        <Button onClick={onClose}>取消</Button>
        <Button variant="primary" disabledReason={lookup.state === "found" ? undefined : "先查找并确认新邀请人"} onClick={goStep2}>下一步：核对影响</Button>
      </> : <>
        <Button disabled={busy} onClick={onClose}>取消</Button>
        <Button disabled={busy} onClick={() => setStep(1)}>上一步</Button>
        <Button variant="primary" loading={busy} loadingText="提交中…" disabledReason={busy ? undefined : submitBlock} onClick={() => void send()}>提交审批</Button>
      </>}>
      {step === 1 ? step1 : step2}
    </Modal>
  );
}

/** 结果未知待确认条和它的后续（05d）。一条原操作一条；正文按查到的情况换一句，位置固定的按钮在右上。 */
export type SponsorBarPhase = "unknown" | SponsorQueryState | "expired-local" | "expired-absent";
const PHASE_TEXT: Record<Exclude<SponsorBarPhase, "unknown">, string> = {
  pending: "原操作已提交审批，等另一位超级管理员处理。",
  approved: "原操作已批准并生效。",
  rejected: "原操作已被驳回，邀请人没有改。",
  withdrawn: "原操作已撤回，邀请人没有改。",
  stale: "原操作在批准时核对发现情况变了，系统已驳回，邀请人没有改。要改请重新发起。",
  expired: "原操作已过期，没有执行。",
  absent: "没有查到原操作。24 小时内可以点「按原操作重试」。",
  error: "查询失败，原操作结果尚未确认，请稍后再点「查询原操作」。",
  "expired-local": "已超过 24 小时，不能再重试，请到「操作记录与审批」核对。",
  "expired-absent": "已超过 24 小时，原操作查不到。到「操作记录与审批」核实后，可以解除这条记录。",
};

/** 标题按查到的票状态写（codex F09）：查清之前都是「结果未知」。 */
const PHASE_TITLE: Partial<Record<SponsorBarPhase, string>> = {
  pending: "修改邀请人 · 待审批",
  approved: "修改邀请人 · 已生效",
  rejected: "修改邀请人 · 已驳回",
  withdrawn: "修改邀请人 · 已撤回",
  stale: "修改邀请人 · 批准时情况变了，已驳回",
  expired: "修改邀请人 · 已过期",
};

/** 合进一个面板时这一行的状态标签（visual-build-common「提示不能盖住正事」）。 */
const PHASE_TAG: Partial<Record<SponsorBarPhase, { text: string; tone: "warn" | "ok" | "done" }>> = {
  pending: { text: "待审批", tone: "warn" },
  approved: { text: "已生效", tone: "ok" },
  rejected: { text: "已驳回", tone: "done" },
  withdrawn: { text: "已撤回", tone: "done" },
  stale: { text: "已驳回", tone: "done" },
  expired: { text: "已过期", tone: "done" },
};

export function SponsorPendingBar({ record, phase: observedPhase, ticketId, querying, retrying, canRetry, replayRejection, staleReasons, auditHref, onQuery, onRetry, onRelease, onRestart, row }: {
  record: SponsorPendingRecord;
  phase: SponsorBarPhase;
  ticketId?: string;
  querying: boolean;
  retrying: boolean;
  canRetry: boolean;
  replayRejection?: { code: string; message: string };
  staleReasons?: readonly string[];
  auditHref: string | null;
  onQuery: () => void;
  onRetry: () => void;
  onRelease: () => void;
  /** 结案（驳回、撤回、批准时情况变了、过期）后带原来的查找方式重新发起；这位用户不在当前列表时不给。 */
  onRestart?: () => void;
  /** 和别的待确认记录合进一个面板时，画成一行：对象、状态标签、一句结论、位置固定的按钮；细节在技术信息里。 */
  row?: boolean;
}) {
  const [releasing, setReleasing] = useState(false);
  const [expired, setExpired] = useState(() => isRetryExpired(record));
  useEffect(() => {
    if (expired) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, record.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expired, record.expiresAt]);
  const phase = expired && observedPhase === "absent" ? "expired-absent"
    : expired && observedPhase === "unknown" ? "expired-local" : observedPhase;
  const resolved = ["approved", "rejected", "withdrawn", "stale", "expired"].includes(phase);
  const who = `${record.subject.nickname} ${record.subject.userNo}`;
  const target = `${record.newSponsor.nickname} ${record.newSponsor.userNo}`;
  // 按原操作重试被后台明确拒绝（codex F08）：写后台的原因，不再给重试，核实后可以解除（OP-93 第 8 条、OP-153）。
  const refused = !!replayRejection && !resolved;
  const reasons = phase === "stale" && staleReasons?.length ? staleReasons.map((code) => SPONSOR_STALE[code] ?? "情况变了").join("；") : "";
  const sentence = refused ? `按原操作重试被拒：${replayRejection!.message.replace(/[。.]$/, "")}。到「操作记录与审批」核实原操作的结果后，可以解除这条记录。`
    : phase === "unknown"
      ? `${who} 的邀请人改成${target}，${businessStamp(record.createdAt)}（${businessZone().label}）提交，结果尚未确认，可能已生成审批单；查清前不能再改。`
      : reasons ? `原操作在批准时核对发现情况变了，系统已驳回，邀请人没有改。原因：${reasons}。` : PHASE_TEXT[phase];
  const title = refused ? "修改邀请人 · 重试被拒" : PHASE_TITLE[phase] ?? "修改邀请人 · 结果未知";
  const tone = phase === "approved" ? "ok" : phase === "rejected" || phase === "withdrawn" || phase === "expired" ? "neutral" : "warn";
  const restart = onRestart && ["rejected", "withdrawn", "stale", "expired"].includes(phase);
  const actions = <>
    {!resolved && <span data-pair=""><Button size="sm" loading={querying} loadingText="查询中…" onClick={onQuery}>查询原操作</Button><Explain label="查询原操作的说明" content="只查结果，不会再提交。" /></span>}
    {phase === "absent" && !replayRejection && <span data-pair=""><Button size="sm" loading={retrying} loadingText="提交中…" disabledReason={canRetry ? undefined : "你的账号已没有修改邀请人的权限，只能查询。"} onClick={onRetry}>按原操作重试</Button><Explain label="按原操作重试的说明" content="按原来的内容和理由再提交一次，不会重复执行。" /></span>}
    {(phase === "expired-absent" || refused) && <Button size="sm" onClick={() => setReleasing(true)}>核实后解除</Button>}
    {restart && <span data-pair=""><Button size="sm" onClick={onRestart}>重新发起</Button><Explain label="重新发起的说明" content="打开修改邀请人，带上原来的查找方式；影响范围和理由要重新核对。" /></span>}
  </>;
  const release = releasing && <ReleaseModal label="修改邀请人" onCancel={() => setReleasing(false)} onConfirm={() => { setReleasing(false); onRelease(); }} />;
  const tech = <TechInfo commandKey={record.commandKey} rows={[
    { k: "对象", v: `${who} · 新邀请人 ${target}` },
    { k: "操作理由", v: record.reason },
  ]} />;
  if (row) {
    const tag = refused ? { text: "重试被拒", tone: "warn" as const } : PHASE_TAG[phase] ?? { text: "结果未知", tone: "warn" as const };
    const short = phase === "unknown" ? `改成${target}，${businessStamp(record.createdAt)} 提交，结果尚未确认。` : sentence;
    return <>
      <div className="c1-pend-row">
        <span className="c1-pend-what" title={`修改邀请人 · ${who}`}>修改邀请人 · {who}</span>
        <StatusTag tone={tag.tone}>{tag.text}</StatusTag>
        <span className="c1-pend-text">{short}{ticketId && auditHref && <> <Link className="rd-link" href={auditHref} prefetch={false}>查看审批单 →</Link></>}</span>
        <span className="c1-pend-actions">{actions}</span>
      </div>
      {tech}
      {release}
    </>;
  }
  return (
    <>
      <Notice tone={tone} title={title} actionBelow={phase === "absent" || phase === "expired-absent" || refused} action={actions}>
        <p>{sentence}</p>
        {ticketId && <p>审批单 <span data-mono>{ticketId}</span>{auditHref && <> · <Link className="rd-link" href={auditHref} prefetch={false}>查看审批单 →</Link></>}</p>}
        {tech}
      </Notice>
      {release}
    </>
  );
}

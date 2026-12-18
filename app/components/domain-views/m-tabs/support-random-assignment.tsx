"use client";
import { m1CustomerCode } from "./m1-customer-code";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { useEffect, useRef, useState } from "react";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { supportEnhancements, parseRandomResult, type RandomPreview, type RandomResult } from "@/lib/admin/m-support-enhancements";
import { supportClient, SupportClientError, findSupportPoolCustomer, type SupportBindingPoolItem } from "@/lib/admin/m-support-client";
import { createPendingMutationStore, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { canReplayGroupCommand } from "@/lib/admin/support-group-client";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { displayAdminError } from "@/lib/admin/error-messages";
import { formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { Modal, Button, Facts, Fact, Field, Textarea, Check, Notice, Fold, Table, Th, Td, Tr, Segments, StatusTag } from "@/app/components/rd";
import { useMOperationReason } from "./m-operation-reason";

type RandomPending = PendingMutationRecord & { actorId: number; payload: { previewId: string; expectedRulesVersion: number; reason: string }; customers: SupportBindingPoolItem[]; preview: RandomPreview };
function validCustomerId(id: unknown) {
  return typeof id === "string" && /^\d+$/.test(id) && Number.isSafeInteger(Number(id)) && Number(id) > 0;
}
export const randomAssignmentCommands = createPendingMutationStore<RandomPending>({
  storageKey: "nexion-support-random-assignment", retainExpiredRecords: true,
  isValidRecord: ({ actorId, payload, customers, preview }) => Number.isSafeInteger(actorId)
    && typeof payload?.previewId === "string" && !!payload.previewId && typeof payload.reason === "string"
    && Number.isSafeInteger(payload.expectedRulesVersion) && payload.expectedRulesVersion === preview?.rulesVersion
    && Array.isArray(customers) && customers.every(c => validCustomerId(c?.customerId) && (c.displayName === undefined || typeof c.displayName === "string"))
    && Array.isArray(preview?.customers) && preview.customers.every(c => validCustomerId(c?.id) && Number.isSafeInteger(c.poolVersion))
    && Array.isArray(preview.excluded) && preview.excluded.every(c => validCustomerId(c?.customerId) && typeof c.reason === "string" && !!c.reason.trim())
    && preview.count === preview.customers.length && typeof preview.expiresAt === "string" && Number.isFinite(Date.parse(preview.expiresAt)),
});
export const hasPendingRandomAssignment = (actorId: number) => randomAssignmentCommands.list().some(r => r.actorId === actorId);
const exclusionLabels: Record<string, string> = { ISOLATED_CUSTOMER: "已隔离", ALREADY_BOUND: "已有绑定", POOL_VERSION_CHANGED: "客户池版本已变化", REVIEW_REQUIRED: "历史归属需人工确认" };
/** 分段切换的选中键：方向键、Home、End、回车、空格。 */
const VIEW_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "Enter", " "]);
const resultLabels: Record<string, string> = { ASSIGNED: "已分配", NO_CANDIDATE: "无合格候选", CONFLICT: "资料冲突，需刷新", SKIPPED: "本次跳过" };

export function SupportRandomAssignment({ customers, canWrite, writeBlock, onClose, onDone }: { customers: SupportBindingPoolItem[]; canWrite: boolean; writeBlock?: string; onClose: () => void; onDone: () => void }) {
  const actorId = useAdminAuth(s => s.session?.adminId ?? 0), epoch = useAdminAuth(s => s.authEpoch);
  const [preview, setPreview] = useState<RandomPreview | null>(null), [reason, setReason] = useState(""), [ack, setAck] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [result, setResult] = useState<RandomResult | null>(null), [pending, setPending] = useState<RandomPending | null>(null), [notReceived, setNotReceived] = useState(false);
  const [list, setList] = useState("included"), [previewUnknown, setPreviewUnknown] = useState(false), [reasonLeft, setReasonLeft] = useState(false);
  const mounted = useRef(true), [draftOwner, setDraftOwner] = useState(0);
  const reasonRule = useMOperationReason(!!actorId && draftOwner === actorId && !pending && !result, reason);
  const reasonError = reasonLeft && !pending ? reasonRule.fieldError : undefined;
  const stamp = () => { const s = useAdminAuth.getState(); return `${s.authEpoch}:${s.session?.adminId}`; };
  const previewRead = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; previewRead.current?.abort(); };
  }, []);
  useEffect(() => {
    if (!actorId) return;
    try { setReason(sessionStorage.getItem(`nexion-random-reason:${actorId}`) ?? ""); } catch { setError("理由暂不能保留，请在本页完成核对。"); }
    setDraftOwner(actorId);
    const saved = randomAssignmentCommands.list().find(r => r.actorId === actorId);
    setPending(saved ?? null); setPreview(saved?.preview ?? null); setResult(null); setAck(false); setNotReceived(false);
    if (saved) { setReason(saved.payload.reason); setError("原分配结果未知，请先查询原操作，不能重新抽签。"); }
  }, [actorId, epoch]);
  useEffect(() => { if (draftOwner === actorId && actorId) { try { sessionStorage.setItem(`nexion-random-reason:${actorId}`, reason); } catch { setError("理由暂不能保留，请在本页完成核对。"); } } }, [reason, actorId, draftOwner]);
  async function generatePreview() {
    if (!canWrite || writeBlock || busy || hasPendingRandomAssignment(actorId) || !customers.length) return;
    const controller = new AbortController();
    previewRead.current = controller;
    const owner = stamp(); setBusy(true); setPreview(null); setAck(false); setError(""); setPreviewUnknown(false);
    let previewRequested = false;
    try {
      // A new snapshot always re-reads the original, exact list; old confirmations are invalidated first.
      const current = await Promise.all(customers.map(c => findSupportPoolCustomer(c.customerId, undefined, controller.signal)));
      // Stop the list probe on hide, never a preview or command already submitted.
      if (controller.signal.aborted || owner !== stamp()) return;
      // Keep departed customers in the request so the backend records their exclusion.
      previewRequested = true;
      const next = await supportEnhancements.randomPreview(customers.map((original, index) => ({ id: original.customerId, poolVersion: current[index]?.version ?? original.version })));
      if (mounted.current && owner === stamp()) { setPreview(next); if (current.some(c => c === null)) setError("原名单有客户已离开待分配池；请核对排除名单后确认其余客户。" ); }
    } catch (e) { if (mounted.current && owner === stamp()) { setPreviewUnknown(previewRequested); setError(previewRequested ? "预览结果未知。" + displayAdminError(e) : "原客户名单没读到，还没有生成新预览。" + displayAdminError(e)); } }
    finally { if (mounted.current && owner === stamp()) setBusy(false); }
  }
  useEffect(() => { if (!hasPendingRandomAssignment(actorId)) void generatePreview(); }, [customers, actorId, epoch]);
  function complete(record: RandomPending, next: RandomResult) {
    if (next.customers.length !== record.preview.count || new Set(next.customers.map(c => c.customerId)).size !== next.customers.length || record.preview.customers.some(c => !next.customers.some(v => v.customerId === c.id))) throw new Error("SUPPORT_RANDOM_RESULT_INCOMPLETE");
    randomAssignmentCommands.forget(record.fingerprint, record.commandKey); setPending(null); setResult(next); setError(""); onDone();
  }
  async function send(record: RandomPending, replay = false) {
    if (!canWrite || writeBlock || busy || replay && (!notReceived || !canReplayGroupCommand(record))) return;
    const owner = stamp(); setBusy(true); setError(""); setNotReceived(false);
    let acknowledged = false;
    try {
      const next = await supportEnhancements.randomConfirm(record.payload, record.commandKey); acknowledged = true;
      if (!mounted.current || owner !== stamp()) return;
      complete(record, next);
    } catch (e) {
      if (!mounted.current || owner !== stamp()) return;
      setError("随机分配结果未知，原名单、预览和理由已保留。" + displayAdminError(e));
      if (!acknowledged && !replay && isExplicitRejection(e)) { randomAssignmentCommands.forget(record.fingerprint, record.commandKey); setPending(null); setPreview(null); setPreviewUnknown(true); setError("本次分配被明确拒绝，请刷新原名单并生成新预览。" + displayAdminError(e)); }
    } finally { if (mounted.current && owner === stamp()) setBusy(false); }
  }
  async function confirm() {
    if (!canWrite || writeBlock || busy || pending || !preview?.count || !ack || !reasonRule.ok || Date.parse(preview.expiresAt) <= Date.now()) return;
    const fingerprint = `${actorId}:random`, commandKey = crypto.randomUUID();
    randomAssignmentCommands.remember(fingerprint, commandKey, { actorId, payload: { previewId: preview.id, expectedRulesVersion: preview.rulesVersion, reason: reason.trim() }, customers, preview });
    const record = randomAssignmentCommands.list().find(r => r.commandKey === commandKey)!;
    if (!randomAssignmentCommands.isDurablyStored(fingerprint, commandKey)) { randomAssignmentCommands.forget(fingerprint, commandKey); setError("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。"); return; }
    setPending(record); await send(record);
  }
  async function query() {
    if (!pending || busy) return;
    const record = pending, owner = stamp(); setBusy(true); setError(""); setNotReceived(false);
    try {
      const receipt = await supportClient.command(record.commandKey);
      if (!mounted.current || owner !== stamp()) return;
      if (receipt.status === "SUCCEEDED") complete(record, parseRandomResult(receipt.result));
      else if (receipt.status === "FAILED") { randomAssignmentCommands.forget(record.fingerprint, record.commandKey); setPending(null); setPreview(null); setPreviewUnknown(true); setError("原命令已确认失败；理由保留，请重新生成原名单的新预览。"); }
      else setError("原分配仍在处理中，原命令保持不变；请稍后查询。");
    } catch (e) {
      if (!mounted.current || owner !== stamp()) return;
      const absent = e instanceof SupportClientError && e.status === 404 && e.backendMessage === "SUPPORT_COMMAND_NOT_FOUND";
      setNotReceived(absent && canReplayGroupCommand(record));
      setError(absent && canReplayGroupCommand(record) ? "还没查到原结果，24 小时内可以按原操作重试。" : "暂时查不到原结果，原名单和内容仍保留。");
    } finally { if (mounted.current && owner === stamp()) setBusy(false); }
  }
  useEffect(() => { window.dispatchEvent(new Event("m1-pending-changed")); }, [pending]);
  const selected = pending?.customers ?? customers, expired = pending && !canReplayGroupCommand(pending);
  // 从本标签页恢复的理由这次没有打字，弹窗看不出填过：按实际有没有理由算，Esc 和点空白都不关（OP-46）。结果页和原操作待确认时理由已锁定，不算。
  return <Modal title={result ? "逐客随机分配结果" : "随机分配客户"} wide busy={busy} dirty={!result && !pending && reason.trim() !== ""} onClose={onClose} footer={<>
    <Button disabled={busy} onClick={onClose}>{result ? "关闭结果" : "取消"}</Button>
    {pending ? <>{canWrite && notReceived && !expired && <Button disabled={busy} disabledReason={writeBlock} onClick={() => void send(pending, true)}>按原操作重试</Button>}<Button variant="primary" loading={busy} onClick={() => void query()}>查询原操作</Button></> : canWrite && !result && <Button variant="primary" disabledReason={writeBlock} disabled={!preview?.count || !ack || !reasonRule.ok || busy || Date.parse(preview.expiresAt) <= Date.now()} onClick={() => void confirm()}>确认随机分配 {preview?.count ?? "—"} 位</Button>}
  </>}>
    <div className="m1-command-form">
    {pending && <Notice tone="warn">原操作结果未知，名单和理由已锁定，不能重新抽签。{expired && "已超过 24 小时，只能查询和核对，不能重新发送。"}</Notice>}
    {error && <Notice tone={pending || previewUnknown || preview ? "warn" : "danger"}>{error}</Notice>}
    <Facts><Fact k="原选中客户" lead unit="位">{result && preview ? preview.count + preview.excluded.length : selected.length}</Fact><Fact k="纳入 / 排除">{preview ? `${preview.count} / ${preview.excluded.length}` : "—"}</Fact>{preview && <Fact k="预览有效期至">{formatBusinessTimeCompact(preview.expiresAt)}（北京时间）</Fact>}</Facts>
    <p className="rd-note">只处理本次选中的客户。每位成功客户成为新继承段的起点，未选客户及已有团队成员保持原归属。</p>
    {result ? <Table label="逐客随机分配结果"><thead><Tr><Th>客户编号</Th><Th>结果</Th><Th>专属客服</Th><Th>原因</Th></Tr></thead><tbody>{result.customers.map(c => <Tr key={c.customerId}><Td><span data-mono>{m1CustomerCode(String(c.customerId))}</span></Td><Td><StatusTag tone={c.status === "ASSIGNED" ? "ok" : c.status === "CONFLICT" ? "warn" : "done"}>{resultLabels[c.status] ?? "未知"}</StatusTag></Td><Td>{c.agentAdminId == null ? <span className="rd-weak">—</span> : `账号 ${c.agentAdminId}`}</Td><Td>{/* 回执只有结果，没有单独的原因：写「—」，不复述结果（TX-40、ST-45）。 */resultLabels[c.status] ? <span className="rd-weak">—</span> : "请核对原结果"}</Td></Tr>)}</tbody></Table> : <>
      {/* 切名单只是换个视图，不算填了内容：选中事件不往上传给弹窗，Esc 照常关空框（OP-46，BUG-746 第 4 条）；Tab、Esc 照常传。 */}
      <div onPointerUp={e => e.stopPropagation()} onKeyDown={e => { if (VIEW_KEYS.has(e.key)) e.stopPropagation(); }}>
        <Segments label="随机预览名单" value={list} onChange={setList} items={[{ value: "included", label: "原选中名单" }, { value: "excluded", label: "排除名单" }]} />
      </div>
      {(list === "included" ? !selected.length : !preview?.excluded.length) ? <p className="rd-note" role="status">{list === "included" ? "原名单没有客户。" : !preview ? busy ? "正在生成预览…" : "还没有预览，生成后显示排除的客户。" : "这次没有排除的客户。"}</p> : <Table label="随机预览名单"><thead><Tr><Th>客户</Th><Th>编码</Th><Th>结果</Th></Tr></thead><tbody>{list === "included" ? selected.map(c => <Tr key={c.customerId}><Td>{operatorNicknameText(c.displayName || "") || <span className="rd-weak">—</span>}</Td><Td>{m1CustomerCode(c.customerId)}</Td><Td>{preview ? preview.customers.some(v => v.id === c.customerId) ? "纳入预览" : "已排除" : "待核对"}</Td></Tr>) : preview?.excluded.map(c => { const known = selected.find(item => String(item.customerId) === String(c.customerId)); return <Tr key={c.customerId}><Td>{known && operatorNicknameText(known.displayName || "") || <span className="rd-weak">—</span>}</Td><Td>{m1CustomerCode(String(c.customerId))}</Td><Td>{exclusionLabels[c.reason] ?? "当前不符合条件，请核对客户池"}</Td></Tr>; })}</tbody></Table>}
      {preview && <Fold inset title="技术信息" summary="规则版本与操作编号"><Facts><Fact k="规则版本">{preview.rulesVersion}</Fact>{pending && <Fact k="操作编号">{pending.commandKey}</Fact>}</Facts></Fold>}
      {!pending && (previewUnknown || !preview && error || preview && Date.parse(preview.expiresAt) <= Date.now()) && <Notice tone="warn" action={<Button disabled={busy || !canWrite} disabledReason={writeBlock} onClick={() => void generatePreview()}>{previewUnknown || preview ? "重新生成预览" : "刷新原名单"}</Button>}>刷新原名单后生成新快照，旧预览的确认作废；这会生成新的预览。</Notice>}
      <Field label="操作理由" required hint={!pending && reasonRule.ready ? reasonRule.hint : undefined} help={pending || reasonError || reasonRule.ready ? undefined : reasonRule.hint} error={reasonError}>{control => <Textarea {...control} rows={3} value={reason} count={reasonRule.ready ? reasonRule.count : undefined} disabled={busy || Boolean(pending)} onBlur={() => setReasonLeft(true)} onChange={e => setReason(e.target.value)} />}</Field>
      <Check checked={ack || Boolean(pending)} disabled={busy || Boolean(pending)} onChange={e => setAck(e.target.checked)} label="已核对人数、排除项和新继承段规则，只处理此名单。" />
    </>}
    </div>
  </Modal>;
}

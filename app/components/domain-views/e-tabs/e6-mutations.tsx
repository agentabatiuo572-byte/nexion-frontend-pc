"use client";
import { usePendingReplayDeadline } from "../design-kit";
import { eCommandClosureOffer } from "@/lib/admin/e-command-investigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { SearchCheck } from "lucide-react";
import Link from "next/link";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { roleLabel } from "@/lib/nav/console-nav";
import { A2OutcomeUncertainError, createA2CommandKey, createA2OperationProposal, fetchA2ProposalByKey, isA2OutcomeUncertainError, type A2OperationRow } from "@/lib/admin/a2-client";
import { createPendingRecovery, isRetryExpired, RETRY_EXPIRED_TEXT, hasPersistedPendingCommandOwner } from "@/lib/admin/pending-mutation-store";
import { explicitRejectionCode, isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { isDeterministicRejection, isIdempotencyOutcomeOpen } from "@/lib/admin/outcome-classification";
import { eDomainLegacyCommands as legacyCommands, e5LegacyCommands as legacyPhones } from "@/lib/admin/e-domain-commands";
import { e5Commands, type E5Command } from "@/lib/admin/e5-command";
import { e6Commands as commands, isE6ActiveRecord, isE6VerifiedDraft, type E6DeviceInput as DeviceInput, type E6Payload as Payload, type E6Pending, type E6Proposal, type E6Section } from "@/lib/admin/e6-command";
import { withLegacyReplayRejection, nextRecoveryDeadline, sendRecoveredDraft, canCreateRecoveryProposal, currentRecoveryActor, recoveryQueryConclusion } from "@/lib/admin/abe-recovery-access";
import { fetchDirectCommandReceipt } from "@/lib/admin/direct-command-receipt";
import { displayAdminError } from "@/lib/admin/error-messages";
import { parseBusinessTime } from "@/lib/admin/business-time";
import { phoneCalibrationProposalSummary } from "@/lib/admin/phone-calibration-client";
import type { E2YieldComparison } from "@/lib/admin/e2-client";
import { activateE5Device, deactivateE5Device, fetchE5Devices, setE5UserDevicesPaused } from "@/lib/admin/e5-client";
import { savePhoneRisk, fetchPhoneRisk, fetchPhoneRiskReceipt, type PhoneRiskReceipt, type PhoneRiskOverview, type PhoneRiskUpdate } from "@/lib/admin/phone-risk-client";
import { canInvestigateECommand, discoverECommand, investigateECommand, eCommandSettled, type ECommandEvidence, type ECommandInvestigation } from "@/lib/admin/e-command-investigation";
import { adminIdentityFullText, Button, Explain, Notice, Fold, ReleaseModal, StatusTag, Fact } from "@/app/components/rd";
import { CommandClosureModal, CommandOutcomeLine, commandOutcomeSummary, PROPOSAL_END, RECOVERY_LINE, RecoveryPanel, SettledLine, closureOpen, eReadError, recoveryTitle, type CommandOutcome, type RecoveryItem } from "./e-command-check";
import { useRecoveryDraftDiscard } from "../recovery-draft-discard";
import { SETTLED_REJECTED, businessCodeOf } from "../recovery-panel";
import type { ToastKind } from "@/lib/store/ui";

export type { E6Pending, E6Proposal, E6Section } from "@/lib/admin/e6-command";
export type E6WriteReceipt = {
  changedCount?: number;
  pendingDeactivate?: boolean;
  readbackFailed?: boolean;
  originalRiskResponse?: PhoneRiskOverview;
  currentRiskResponse?: PhoneRiskOverview;
  proposal?: { ticketId: string; status: A2OperationRow["status"] };
};
/** 换绑引导对比商品时写进审批单的审批人说明。 */
export const E6_SKU_BINDING_ROLE_GATE = "另一位有批准权限和手机算力配置查看权限的管理员";
type ProposalDraft = Omit<E6Proposal, "operator" | "operatorRole" | "sos" | "roleGate">;
const Context = createContext<ReturnType<typeof useMutations> | null>(null);
const isYieldSkuProposal = (payload: Payload) => payload.kind === "proposal" && payload.input.command.op === "e6_onboarding_yield_sku";

function matchesProposalObject(ticket: A2OperationRow, input: E6Proposal) {
  if (ticket.obj === input.obj) return true;
  const { op, params } = input.command;
  if (ticket.operationCode !== op) return false;
  // Old E6 envelopes used the task ID or numeric tier. The server's receipt uses a display name.
  if (op === "e2_phone_tier" && Number.isInteger(params.tier) && !params.configKey) {
    return input.obj === String(params.tier) && ticket.obj === "T" + params.tier;
  }
  if (params.poolCode !== "PHONE" || input.obj !== params.taskId) return false;
  if (op === "e2_task_update" && ticket.ruleTaskAction === "UPDATE") return ticket.obj === params.name;
  if (op === "e2_task_status" && (params.status === "active" || params.status === "inactive")) {
    const enabled = params.status === "active";
    const prefix = enabled ? "启用手机任务 · " : "停用手机任务 · ";
    return ticket.ruleTaskAction === (enabled ? "ENABLE" : "DISABLE") && input.action === prefix + ticket.obj;
  }
  return false;
}

function canWriteOriginal(record: E6Pending) {
  const session = currentRecoveryActor(record.owner);
  const rights = session?.authorities ?? [];
  const read = record.section === "tasks" || record.section === "tiers" ? "device_e2_read"
    : record.section === "phones" ? "device_e5_read" : "device_e6_read";
  if (!rights.includes(read)) return false;
  if (record.payload.kind === "risk") return rights.includes("device_e6_write");
  if (record.payload.kind === "device") return rights.includes("device_e5_write");
  if (!canCreateRecoveryProposal(rights)) return false;
  const { op, params } = record.payload.input.command;
  if (isYieldSkuProposal(record.payload)) return rights.includes("device_e6_write") && rights.includes("device_e1_read")
    && (rights.includes("platform_a2_read") || rights.includes("platform_a2_proposal_create"));
  if (op.startsWith("e2_task_")) return rights.includes("platform_a2_write") && rights.includes("device_e2_write");
  if (op === "e2_phone_tier") return rights.includes("device_e2_write")
    && rights.includes("platform_a2_write")
    && (params.dailyUsdt === undefined || rights.includes("device_e2_phone_tier_usdt"))
    && (params.dailyNex === undefined || rights.includes("device_e2_phone_tier_nex"));
  if (op === "e5_device_force_activate" || op === "e5_device_unbind") return rights.includes(op === "e5_device_unbind" ? "device_e5_device_unbind" : "device_e5_device_force_activate")
    || session?.role === "growth" && rights.includes("platform_a2_proposal_create");
  return rights.includes("device_e6_write");
}
const e6Recovery = createPendingRecovery({ ...commands, list: () => commands.list().map(withLegacyReplayRejection) }, {
  capability: record => record.payload.kind === "risk" && record.payload.receiptVersion !== 1 ? "readback" : "receipt",
  canReplay: record => !isE6VerifiedDraft(record) && !record.ticketId && !record.terminal && !record.retryRejection && canWriteOriginal(record),
  explicitRejectionCode,
});

type DraftEditor = { isOpen: boolean; open: (record: E6Pending, stillAvailable: () => boolean) => boolean | Promise<boolean> };
const draftAction = (payload: Payload) => payload.kind === "proposal" ? payload.input.command.op
  : payload.kind === "device" ? payload.input.action : "risk";
type RefreshYieldBinding = (fresh?: boolean) => Promise<E2YieldComparison[] | undefined>;
type RefreshSection = (section: E6Section) => Promise<boolean>;
const READBACK_FAILED = "当前数据没有重新读到，请重试。";

/** Read the recorded phone independently of the table's current search and page. */
export async function readE6CommandPhone(record: E6Pending) {
  const { payload, scope } = record;
  if (record.section !== "phones" || payload.kind === "risk") return;
  const phone = /^phone:([1-9]\d*):([1-9]\d*)$/.exec(scope);
  const deviceId = payload.kind === "device" ? payload.input.deviceId : Number(payload.input.command.params.deviceId);
  const userId = payload.kind === "device" ? String(payload.input.userId) : phone?.[2];
  const serial = payload.kind === "device" ? payload.input.serial : record.label.split(" · ").slice(1).join(" · ").trim();
  if (!Number.isSafeInteger(deviceId) || deviceId <= 0 || !userId || !/^[1-9]\d*$/.test(userId)) return;
  const userWide = payload.kind === "device" && (payload.input.action === "pause" || payload.input.action === "resume");
  if (scope !== (userWide ? `user:${userId}` : `phone:${deviceId}:${userId}`)) return;
  const latest = await fetchE5Devices({ userId, keyword: serial, pageNum: 1, pageSize: 10 }, true);
  return latest.records.find(item => item.deviceId === deviceId && item.userId === userId && (!serial || item.serial === serial));
}

function useMutations(refreshYieldBinding: RefreshYieldBinding, refreshSection: RefreshSection, phoneWriteBlock?: string) {
  const session = useAdminAuth(s => s.session), epoch = useAdminAuth(s => s.authEpoch);
  const owner = session!.adminId, rights = session!.authorities;
  const currentPhoneWriteBlock = useRef(phoneWriteBlock);
  currentPhoneWriteBlock.current = phoneWriteBlock;
  const [records, setRecords] = useState<E6Pending[]>([]);
  const pending = records.filter(isE6ActiveRecord);
  const [settledByKey, setSettledByKey] = useState<Record<string, { outcome: "succeeded" | "not-executed"; result?: E6WriteReceipt }>>({});
  const editors = useRef(new Map<string, DraftEditor>());
  const restoredDraft = useRef<E6Pending | undefined>(undefined);
  const preparingDraft = useRef(false);
  const registerDraftEditor = useCallback((key: string, editor: DraftEditor) => {
    editors.current.set(key, editor);
    return () => { editors.current.delete(key); };
  }, []);
  const clearDraftEditor = useCallback((operations: readonly string[]) => {
    if (restoredDraft.current && operations.includes(draftAction(restoredDraft.current.payload))) restoredDraft.current = undefined;
  }, []);
  const prepareDraft = async (record: E6Pending) => {
    const stillAvailable = () => (record.section !== "phones" || !currentPhoneWriteBlock.current)
      && canWriteOriginal(record) && !locked(record.scope) && [...editors.current.values()].every(editor => !editor.isOpen);
    if (preparingDraft.current || !stillAvailable()) return false;
    preparingDraft.current = true;
    try {
      if (!await editors.current.get(draftAction(record.payload))?.open(record, stillAvailable)) return false;
      restoredDraft.current = record;
      return true;
    } finally { preparingDraft.current = false; }
  };
  usePendingReplayDeadline(nextRecoveryDeadline(pending));
  const [devicePending, setDevicePending] = useState<E5Command[]>([]);
  const [legacy, setLegacy] = useState<ReturnType<typeof legacyCommands.list>>([]);
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [technicalErrors, setTechnicalErrors] = useState<Record<string, string>>({});
  useSyncExternalStore(e6Recovery.subscribe, e6Recovery.getRevision, () => 0);
  const [release, setRelease] = useState<E6Pending | null>(null);
  const active = useRef(true), sending = useRef(false);
  const inFlight = useRef(new Set<string>());
  const begin = (key: string) => {
    inFlight.current.add(key);
    setBusyKeys(new Set(inFlight.current));
  };
  const end = (key: string) => {
    inFlight.current.delete(key);
    if (active.current) setBusyKeys(new Set(inFlight.current));
  };
  const currentRecord = (key: string) => {
    const auth = useAdminAuth.getState();
    if (!active.current || auth.session?.adminId !== owner || auth.authEpoch !== epoch) return undefined;
    return commands.list().find(r => r.commandKey === key && r.owner === owner);
  };
  const sync = () => {
    const saved = commands.list().filter(r => r.owner === owner);
    setRecords(saved);
    setDevicePending(e5Commands.list().filter(r => r.actorId === String(owner) && !r.verifiedNotExecuted));
    return saved;
  };
  const canPropose = rights.some(r => ["platform_a2_write", "platform_a2_proposal_create"].includes(r));
  const canAudit = rights.includes("platform_a2_read");
  const showYieldSkuActions = canPropose && rights.includes("device_e6_write");
  const canBindYieldSku = showYieldSkuActions && rights.includes("device_e1_read")
    && (canAudit || rights.includes("platform_a2_proposal_create"));
  const visible = (section: E6Section) => rights.includes(section === "tasks" || section === "tiers" ? "device_e2_read" : section === "phones" ? "device_e5_read" : "device_e6_read");
  useEffect(() => {
    active.current = true;
    const restoredKeys = sync().filter(r => visible(r.section) && isYieldSkuProposal(r.payload) && !r.terminal)
      .map(r => r.commandKey);
    let cancelled = false;
    // Restore only this maker's unresolved binding proposals, including lost create receipts.
    void Promise.resolve().then(async () => {
      for (const key of restoredKeys) {
        if (cancelled) return;
        await check(key, "restore");
      }
    });
    if (hasPersistedPendingCommandOwner(String(owner))) setLegacy([...legacyCommands.list().filter(r => /^(e2_task_|e2_phone_tier|e6_compute_config|e6_phone_calibration|e5_device_)/.test(r.fingerprint)), ...legacyPhones.list()]);
    return () => { cancelled = true; active.current = false; };
  }, [owner, epoch]);
  const locked = (scope: string) => pending.some(r => r.scope === scope || scope.startsWith("phone:") && r.scope === `user:${scope.split(":")[2]}` || scope.startsWith("user:") && r.scope.startsWith("phone:") && r.scope.split(":")[2] === scope.slice(5))
    || legacy.some(r => { const [op,obj] = r.fingerprint.split("|"); return scope === "task:create" ? op === "e2_task_create" : scope.startsWith("task:") ? op.startsWith("e2_task_") && obj === scope.slice(5) : scope.startsWith("tier:") ? op === "e2_phone_tier" && obj === scope.slice(5) : scope === "calibration" ? op === "e6_phone_calibration" : scope.startsWith("param:") && op === "e6_compute_config" && obj === scope.slice(6); })
    || devicePending.some(r => scope.startsWith("user:") ? r.device.userId === scope.slice(5)
      : scope.startsWith("phone:") && (String(r.device.deviceId) === scope.split(":")[1]
        || r.device.userId === scope.split(":")[2] && ["pause", "resume"].includes(r.intent)));
  const allowed = canWriteOriginal;
  const canRetry = (record?: E6Pending) => !!record && (record.section !== "phones" || !phoneWriteBlock) && !e6Recovery.state(record).replayBlock;
  const assertSectionWritable = (section: E6Section) => {
    if (section === "phones" && currentPhoneWriteBlock.current) throw new Error(currentPhoneWriteBlock.current);
  };
  async function sendOriginal(record: E6Pending, retry: boolean): Promise<E6WriteReceipt | undefined> {
    if (sending.current || !allowed(record)) throw new Error("当前没有这项操作的提交权限。");
    assertSectionWritable(record.section);
    if (retry) {
      const current = currentRecord(record.commandKey);
      if (!current || isE6VerifiedDraft(current) || current.terminal || inFlight.current.has(current.commandKey)) {
        throw new Error("原操作仅可核查，不能重新发送。");
      }
      record = current;
    }
    record = { ...record, retryRejection: undefined, absent: false };
    commands.remember(record.fingerprint, record.commandKey, record);
    if (!commands.isDurablyStored(record.fingerprint, record.commandKey)) throw new Error(retry ? "浏览器没能记下这次操作，这次没有发出；之前发出的原操作结果仍未知，请先查询原操作。" : "浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");
    sending.current = true; begin(record.commandKey);
    try {
      if (record.payload.kind === "proposal") {
        const ticket = await createA2OperationProposal(record.payload.input, record.commandKey, true);
        if (!ticket.mine || !matchesProposalObject(ticket, record.payload.input)) throw new Error("原提案归属无法核实，请到操作记录核对。");
        commands.remember(record.fingerprint, record.commandKey, { ...record, absent: false, retryRejection: undefined, ticketId: ticket.id, proposalReceipt: { type: ticket.type, amplifies: ticket.amplifies } });
        if (active.current) {
          sync();
          setNotes(n => ({ ...n, [record.commandKey]: retry || ticket.status !== "pending" ? TICKET_UNREAD : "已提交，等待审批后执行。" }));
        }
        return { proposal: { ticketId: ticket.id, status: ticket.status } };
      }
      let writeResult: E6WriteReceipt | undefined;
      if (record.payload.kind === "device") {
        const i = record.payload.input;
        if (i.action === "activate") { const result = await activateE5Device(i.deviceId, false, i.reason, i.operator, record.commandKey); writeResult = { pendingDeactivate: result.pendingDeactivate }; }
        else if (i.action === "deactivate") { const result = await deactivateE5Device(i.deviceId, false, i.reason, i.operator, record.commandKey); writeResult = { pendingDeactivate: result.pendingDeactivate }; }
        else { const result = await setE5UserDevicesPaused(i.userId, i.action === "pause", i.reason, i.operator, record.commandKey); writeResult = { changedCount: result.changedCount }; }
        commands.forget(record.fingerprint, record.commandKey);
      } else {
        const originalRiskResponse = await savePhoneRisk(record.payload.revision, record.payload.input, record.commandKey);
        writeResult = { originalRiskResponse };
        commands.forget(record.fingerprint, record.commandKey);
      }
      // The write receipt settles this command before any independent readback.
      if (active.current) sync();
      try {
        if (record.payload.kind === "device") writeResult = { ...writeResult, readbackFailed: !await refreshSection("phones") };
        else writeResult = { ...writeResult, currentRiskResponse: await fetchPhoneRisk() };
      } catch {
        writeResult = { ...writeResult, readbackFailed: true };
      }
      if (active.current) { sync(); setNotes(n => ({ ...n, [record.commandKey]: "已提交成功，请刷新核对当前值。" })); }
      return writeResult;
    } catch (failure) {
      const response = failure as { status?: number; httpStatus?: number; apiCode?: number; backendMessage?: string };
      const firstRejection = !retry && !isA2OutcomeUncertainError(failure) && !!response.backendMessage
        && !isIdempotencyOutcomeOpen(response.backendMessage) && Number.isInteger(response.apiCode)
        && response.apiCode! < 500 && response.status !== undefined
        && isDeterministicRejection(response.httpStatus ?? response.status, response.apiCode);
      if (firstRejection) commands.forget(record.fingerprint, record.commandKey);
      if (active.current) {
        sync();
        setNotes(n => ({ ...n, [record.commandKey]: retry && isExplicitRejection(failure) ? "按原操作重试被明确拒绝，核实后可以解除这条记录。" : "原请求已保留，结果仍待核实。" }));
        setTechnicalErrors(n => ({ ...n, [record.commandKey]: JSON.stringify(failure instanceof Error ? { ...failure, name: failure.name, message: failure.message } : failure, null, 2) }));
        if (retry && isYieldSkuProposal(record.payload)
          && response.backendMessage === "ONBOARDING_COMPARISON_VERSION_CONFLICT") await refreshYieldBinding();
      }
      throw failure;
    } finally { sending.current = false; end(record.commandKey); }
  }
  async function send(original: E6Pending, retry: boolean) {
    assertSectionWritable(original.section);
    const result = retry
      ? await e6Recovery.replay(original, record => sendOriginal(record, true)).finally(sync)
      : await sendOriginal(original, false);
    if (result?.proposal && (retry || result.proposal.status !== "pending")) {
      const current = await check(original.commandKey, "after-submit");
      if (!current) throw new A2OutcomeUncertainError(TICKET_UNREAD, original.commandKey);
      return { ...result, readbackFailed: current.readbackFailed, proposal: { ticketId: current.id, status: current.status } };
    }
    return result;
  }
  async function start(scope: string, section: E6Section, label: string, payload: Payload) {
    if (sending.current) throw new Error("正在提交原操作，请等结果。");
    assertSectionWritable(section);
    if (isYieldSkuProposal(payload) && (!visible(section) || !canBindYieldSku)) throw new Error("当前没有这项操作的提交权限。");
    if (locked(scope)) throw new Error("这个对象有结果未知的原操作，请先核对原操作。");
    const commandKey = createA2CommandKey("e6"), fingerprint = `${owner}|${scope}`;
    const body = JSON.stringify(payload.kind === "risk" ? { ...payload.input, expectedRevision: payload.revision, confirmed: true } : payload.kind === "device" ? payload.input.action === "pause" || payload.input.action === "resume" ? { userId: payload.input.userId, reason: payload.input.reason, operator: payload.input.operator } : { reason: payload.input.reason, operator: payload.input.operator } : payload.input);
    commands.remember(fingerprint, commandKey, { owner, epoch, scope, section, label, payload: JSON.parse(JSON.stringify(payload)), body });
    if (!commands.isDurablyStored(fingerprint, commandKey)) { commands.forget(fingerprint, commandKey); throw new Error("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。"); }
    const saved = commands.list().find(r => r.commandKey === commandKey)!;
    const draft = records.find(record => record.commandKey === restoredDraft.current?.commandKey
      && record.scope === scope && isE6VerifiedDraft(record) && draftAction(record.payload) === draftAction(payload)
      && (payload.kind !== "proposal" || record.payload.kind === "proposal" && (record.payload.input.obj === payload.input.obj
        || section === "tiers" && payload.input.command.op === "e2_phone_tier"
        || section === "tasks" && scope !== "task:create")));
    sync();
    return sendRecoveredDraft(() => send(saved, false), () => commands.isDurablyStored(fingerprint, commandKey), draft && (() => {
      commands.forget(draft.fingerprint, draft.commandKey);
      if (restoredDraft.current?.commandKey === draft.commandKey) restoredDraft.current = undefined;
      sync();
    }));
  }
  async function proposal(scope: string, section: E6Section, input: ProposalDraft, evidence?: unknown) {
    return start(scope, section, input.action, { kind: "proposal", evidence, input: { ...input, operator: session!.operator || session!.username,
      operatorRole: roleLabel(session!.role), sos: false, roleGate: input.command.op === "e6_onboarding_yield_sku" ? E6_SKU_BINDING_ROLE_GATE : section === "tasks" ? "另一位有批准权限和任务池修改权限的管理员" : section === "tiers" ? "另一位有批准权限和对应手机收益权限的管理员" : section === "phones" ? "另一位有批准权限和对应设备处置权限的管理员" : "另一位有批准权限和手机配置读取权限的管理员" } });
  }
  async function check(key: string, mode: "manual" | "restore" | "after-submit" = "manual") {
    const record = currentRecord(key);
    if (!record || isE6VerifiedDraft(record) || record.payload.kind !== "proposal" || !visible(record.section) || inFlight.current.has(key)) return false;
    if (mode === "restore" && (record.terminal || !isYieldSkuProposal(record.payload))) return false;

    // A lookup may only update the original that was present when it started.
    const snapshot = JSON.stringify(record);
    const unchangedRecord = () => {
      const current = currentRecord(key);
      return current && JSON.stringify(current) === snapshot ? current : undefined;
    };
    begin(key);
    try {
      const result = await e6Recovery.query(record, async original => {
        if (original.payload.kind !== "proposal") throw new Error("INVESTIGATION_SCOPE_UNSUPPORTED");
        const ticket = await fetchA2ProposalByKey(key, true, "f");
        if ((!ticket && original.ticketId)
          || ticket && (!ticket.mine || !matchesProposalObject(ticket, original.payload.input) || original.ticketId && ticket.id !== original.ticketId
            || (ticket.operationCode ? ticket.operationCode !== original.payload.input.command.op : ticket.action !== original.payload.input.action))
          || original.terminal && ticket?.status !== original.terminal) {
          throw new A2OutcomeUncertainError("原提案归属无法核实，请到操作记录核对。", key);
        }
        return { ticket, conclusion: !ticket ? "not-found" : ticket.status === "pending" ? "unknown"
          : ticket.status === "approved" ? "succeeded" : "rejected" } as const;
      });
      const current = unchangedRecord();
      if (!result || !current) return false;
      const { ticket } = result;
      if (!ticket) {
        setNotes(n => ({ ...n, [key]: "刚查过：没有这张审批单。" }));
        return false;
      }
      const terminal = ticket.status === "pending" ? undefined : ticket.status;
      const ticketFacts = { ...current, absent: false, retryRejection: undefined, ticketId: ticket.id, proposalReceipt: { type: ticket.type, amplifies: ticket.amplifies } };
      commands.remember(current.fingerprint, key, ticketFacts);
      let readbackFailed = false;
      if (terminal) {
        try { readbackFailed = !(isYieldSkuProposal(record.payload) ? await refreshYieldBinding(true) : await refreshSection(record.section)); }
        catch { readbackFailed = true; }
        if (!currentRecord(key)) return false;
      }
      commands.remember(current.fingerprint, key, { ...ticketFacts, terminal });
      if (terminal) setSettledByKey(values => ({ ...values, [key]: { outcome: terminal === "approved" ? "succeeded" : "not-executed",
        result: { proposal: { ticketId: ticket.id, status: ticket.status }, readbackFailed } } }));
      sync();
      setNotes(n => ({ ...n, [key]: `审批单 ${ticket.id} ${({ pending: "还在等批准", approved: "已批准", rejected: "已驳回", withdrawn: "已撤回", expired: "已过期" } as Record<string,string>)[ticket.status] ?? "状态待核实"}${readbackFailed ? `；${READBACK_FAILED}` : ""}` }));
      return { ...ticket, readbackFailed };
    } catch (failure) {
      if (unchangedRecord()) setNotes(n => ({ ...n, [key]: record.ticketId ? TICKET_UNREAD : `这次没查到：${eReadError(failure)}` }));
      return false;
    } finally { end(key); }
  }
  const releaseRejected = (record: E6Pending) => {
    const released = e6Recovery.releaseRejectedReplay(record);
    sync();
    return released;
  };
  async function rereadApprovedPhone(record: E6Pending) {
    if (!visible("phones") || inFlight.current.has(record.commandKey)) return;
    begin(record.commandKey);
    try {
      const phone = await readE6CommandPhone(record);
      const current = currentRecord(record.commandKey);
      if (current?.terminal !== "approved" || !currentRecoveryActor(current.owner)?.authorities.includes("device_e5_read")) return;
      if (!phone) {
        setNotes(n => ({ ...n, [current.commandKey]: READBACK_FAILED }));
        return;
      }
      commands.forget(current.fingerprint, current.commandKey);
      sync();
      await refreshSection("phones");
    } catch (failure) {
      if (currentRecord(record.commandKey)?.terminal === "approved") {
        setNotes(n => ({ ...n, [record.commandKey]: eReadError(failure) }));
      }
    } finally { end(record.commandKey); }
  }
  async function settleDirect(record: E6Pending, conclusion: Parameters<typeof e6Recovery.settleFromQuery>[1], originalRiskResponse?: PhoneRiskOverview) {
    const current = currentRecord(record.commandKey);
    if (!current) return;
    if (conclusion === "not-executed" || conclusion === "rejected") {
      commands.remember(current.fingerprint, current.commandKey, { ...current, verifiedNotExecuted: true });
      setSettledByKey(values => ({ ...values, [record.commandKey]: { outcome: "not-executed" } }));
    } else if (conclusion === "succeeded") {
      const result: E6WriteReceipt = { originalRiskResponse };
      try {
        if (current.payload.kind === "risk") result.currentRiskResponse = await fetchPhoneRisk();
        else result.readbackFailed = !await refreshSection(current.section);
      } catch { result.readbackFailed = true; }
      if (!currentRecord(record.commandKey)) return;
      e6Recovery.settleFromQuery(current, conclusion);
      setSettledByKey(values => ({ ...values, [record.commandKey]: { outcome: "succeeded", result } }));
    }
    sync();
  }
  async function checkDirect(record: E6Pending, evidence?: ECommandEvidence) {
    if (!visible(record.section)) throw new Error("COMMAND_INVESTIGATION_FORBIDDEN");
    if (inFlight.current.has(record.commandKey)) return null;
    begin(record.commandKey);
    try {
      const result = await e6Recovery.query(record, async original => {
        const payload = original.payload;
        if (payload.kind === "proposal" || payload.kind === "risk" && payload.receiptVersion !== 1) {
          return { receipt: null, conclusion: "unknown" } as const;
        }
        const action = payload.kind === "device" ? payload.input.action : null;
        const scope = payload.kind === "risk" ? "E6_PHONE_RISK_SETTINGS"
          : action === "pause" || action === "resume" ? `E5_DEVICE_BATCH_${action.toUpperCase()}` : `E5_DEVICE_${action!.toUpperCase()}`;
        const locator = {
          commandKey: original.commandKey, originalAdminId: String(original.owner),
          originalMethod: payload.kind === "risk" ? "PUT" as const : "POST" as const,
          originalPath: payload.kind === "risk" ? "/api/admin/config/phone-calibration/risk"
            : action === "pause" || action === "resume" ? `/api/admin/devices/batch/${action}` : `/api/admin/devices/${payload.input.deviceId}/${action}`,
        };
        if (evidence) {
          const receipt = await investigateECommand(original, locator, evidence);
          return { receipt, conclusion: eCommandSettled(receipt) ? recoveryQueryConclusion(receipt.originalStatus) : "unknown" } as const;
        }
        const state = await fetchDirectCommandReceipt(scope, original.commandKey, original.owner);
        if (state === "NOT_FOUND") return { receipt: null, conclusion: "not-found" } as const;
        if (payload.kind === "risk") {
          const receipt = await fetchPhoneRiskReceipt(original.commandKey, original.owner);
          return { receipt, conclusion: recoveryQueryConclusion(receipt.status) } as const;
        }
        const receipt = await discoverECommand(locator);
        return { receipt, conclusion: receipt && eCommandSettled(receipt) ? recoveryQueryConclusion(receipt.originalStatus) : "unknown" } as const;
      });
      if (!result) return null;
      const originalRiskResponse = result.receipt && "originalResponse" in result.receipt ? result.receipt.originalResponse ?? undefined : undefined;
      await settleDirect(record, result.conclusion, originalRiskResponse);
      return result.receipt;
    } catch (failure) {
      if (active.current) setNotes(n => ({ ...n, [record.commandKey]: eReadError(failure) }));
      throw failure;
    } finally { if (active.current) sync(); end(record.commandKey); }
  }
  return { records, pending, settledByKey, registerDraftEditor, clearDraftEditor, prepareDraft, settleDirect, devicePending, legacy, busy: busyKeys.size > 0, isBusy: (key: string) => busyKeys.has(key), sending: sending.current,
    notes, technicalErrors, rejected: pending.filter(r => !!e6Recovery.state(r).replayRejection).map(r => r.commandKey), recovery: e6Recovery, release, setRelease, sync, locked, visible, allowed, canRetry, canPropose, canAudit, showYieldSkuActions, canBindYieldSku, proposal, start, check, releaseRejected, checkDirect, send, refreshYieldBinding, phoneWriteBlock, rereadApprovedPhone,
    canInvestigate: canInvestigateECommand("device_e5_read"),
    canInvestigateRisk: canInvestigateECommand("device_e6_read"),
    device: (scope: string, label: string, input: Omit<DeviceInput, "operator">) => start(scope, "phones", label, { kind: "device", input: { ...input, operator: session!.operator || session!.username } }),
    risk: (revision: number, input: PhoneRiskUpdate) => start("risk", "calibration", "保存机型风控设置", { kind: "risk", revision, input: { ...input, reason: input.reason.trim() }, receiptVersion: 1 }),
    legacyPhoneLocked: (serial: string, deviceId: number, userId: string) => legacy.some(r => r.fingerprint.startsWith(`e5-device:${deviceId}:`) || r.fingerprint.startsWith(`e5-user:${userId}:`) || r.fingerprint.startsWith("e5_device_") && r.fingerprint.endsWith(`|${serial}`)),
    pendingReason: (scope: string) => commands.list().find(r => r.owner === owner && r.scope === scope && isE6ActiveRecord(r))?.payload.input.reason,
    forget: (record: E6Pending) => { commands.forget(record.fingerprint, record.commandKey); sync(); },
  };
}
export function E6MutationProvider({ children, refreshYieldBinding, refreshSection, phoneWriteBlock }: { children: ReactNode; refreshYieldBinding: RefreshYieldBinding; refreshSection: RefreshSection; phoneWriteBlock?: string }) {
  const mutations = useMutations(refreshYieldBinding, refreshSection, phoneWriteBlock);
  return <Context.Provider value={mutations}>{children}</Context.Provider>;
}
export function useE6Mutations() { return useContext(Context)!; }
export function useE6DraftEditor(operations: string[], isOpen: boolean, open: DraftEditor["open"]) {
  const { registerDraftEditor, clearDraftEditor } = useE6Mutations();
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !isOpen) clearDraftEditor(operations);
    wasOpen.current = isOpen;
  }, [isOpen, operations, clearDraftEditor]);
  useEffect(() => {
    const unregister = operations.map(op => registerDraftEditor(op, { isOpen, open }));
    return () => unregister.forEach(remove => remove());
  }, [registerDraftEditor, operations, isOpen, open]);
}
const TICKET_UNREAD = "这次没查到审批进度；审批单已经建了，稍后再查，不会再建一张。";
const TICKET_TYPE: Record<string, string> = { sos: "应急", fund: "资金类", param: "参数类", acct: "账号/处置" };
/** The backend recomputes the ticket type and amplification; the local preview is not shown as the ticket's verdict. */
function TicketVerdict({ record }: { record: E6Pending }) {
  const receipt = record.proposalReceipt;
  if (!receipt) return null;
  return <span className="e6-ticket-verdict">系统判定：{TICKET_TYPE[receipt.type] ?? receipt.type} · {receipt.amplifies ? "会让平台多付钱，执行时检查兑付覆盖率" : "不会让平台多付钱"}</span>;
}
const RISK_STATUS: Partial<Record<PhoneRiskReceipt["status"], { tone: "progress" | "warn" | "neutral"; title: string; text: string }>> = {
  PROCESSING: { tone: "progress", title: "原保存仍在处理", text: "还在保存，稍后再查；不要重复保存。" },
  UNKNOWN: { tone: "warn", title: "结果仍未知", text: "原保存中途中断，再按原操作重试也是同样结果，需要按证据核查结案。" },
  FAILED: { tone: "neutral", title: "原保存以失败结束", text: "系统记录这次失败了；24 小时内按原操作重试不会做两遍，已做成的直接拿回结果。" },
};
const GENERIC_NOTES = ["原请求已保留，结果仍待核实。", "按原操作重试被明确拒绝，核实后可以解除这条记录。", "已提交，等待审批后执行。"];
export function E6PendingNotice({ section, calibrationTicket, matchingCalibrationOriginal, onRead, toast }: { section: E6Section; calibrationTicket?: A2OperationRow; matchingCalibrationOriginal?: boolean; onRead?: (result?: E6WriteReceipt) => void; toast: (message: string, kind?: ToastKind) => void }) {
  const m = useE6Mutations();
  const records = m.records.filter(r => r.section === section && m.visible(section));
  const remoteTicket = calibrationTicket && !matchingCalibrationOriginal && !records.some(r => r.ticketId === calibrationTicket.id) ? calibrationTicket : undefined;
  const remoteSubmittedAt = remoteTicket?.rawTs ? parseBusinessTime(remoteTicket.rawTs) : NaN;
  const calibrationChanges = calibrationTicket?.phoneCalibrationProposal
    ? phoneCalibrationProposalSummary(calibrationTicket.phoneCalibrationProposal) : undefined;
  // Only use legacy `after` text that has the submitted calibration summary format.
  const remoteChanges = calibrationChanges ?? (remoteTicket && /^Android \d+ 档 · iPhone (?:\d+ 个|沿用现行规则)；分界 \d[\d.e+-]*(?: \/ \d[\d.e+-]*){3}$/.test(remoteTicket.after)
    ? remoteTicket.after : "拟改值没读到，到审批记录核对");
  const [outcomes, setOutcomes] = useState<Record<string, CommandOutcome>>({});
  const discardRecovery = useRecoveryDraftDiscard();
  /** Records the lookup found settled: one light line each above the panel until dismissed. */
  const [settled, setSettled] = useState<{ key: string; label: string; text: string }[]>([]);
  const settle = (record: E6Pending, text: string) => setSettled(list => [...list.filter(item => item.key !== record.commandKey), { key: record.commandKey, label: record.label, text }]);
  // Another operator signing in on the same mount must not see the previous operator's settled lines.
  const operator = useAdminAuth(s => `${s.session?.adminId ?? ""}|${s.authEpoch}`);
  useEffect(() => { setSettled([]); }, [operator]);
  const [riskReceipts, setRiskReceipts] = useState<Record<string, PhoneRiskReceipt>>({});
  const [closing, setClosing] = useState<E6Pending | null>(null);
  // A later successful lookup supersedes the failure note an earlier lookup left on the same record.
  const [answered, setAnswered] = useState<Record<string, string | undefined>>({});
  const showDevice = (record: E6Pending, receipt: ECommandInvestigation | null) => {
    setAnswered(values => ({ ...values, [record.commandKey]: m.notes[record.commandKey] }));
    if (receipt && eCommandSettled(receipt)) {
      const status = receipt.originalStatus;
      settle(record, status === "CONFIRMED_REJECTED" ? SETTLED_REJECTED : status === "CONFIRMED_NOT_EXECUTED" ? "核查确认没有执行，记录已解除，可以重新发起。" : status === "CONFIRMED_SUCCEEDED" ? "核查确认已执行，记录已解除，不要再做一次。" : "原操作已执行，记录已解除，不要再做一次。");
    } else setOutcomes(values => ({ ...values, [record.commandKey]: { receipt } }));
  };
  const riskDone = (status: PhoneRiskReceipt["status"] | "RETRIED") => toast(status === "CONFIRMED_NOT_EXECUTED"
    ? "核查确认原保存没有执行，可以重新修改风控设置。" : "原保存已完成；设置已刷新，以「机型风控」显示的为准。", "success");
  const showRisk = (record: E6Pending, receipt: PhoneRiskReceipt | null) => {
    if (!receipt) return;
    setAnswered(values => ({ ...values, [record.commandKey]: m.notes[record.commandKey] }));
    if (["SUCCEEDED", "CONFIRMED_SUCCEEDED", "CONFIRMED_NOT_EXECUTED"].includes(receipt.status)) settle(record, receipt.status === "CONFIRMED_NOT_EXECUTED" ? "核查确认原保存没有执行，记录已解除，可以重新修改风控设置。" : "原保存已完成，记录已解除；设置以「机型风控」显示的为准。");
    else setRiskReceipts(values => ({ ...values, [record.commandKey]: receipt }));
  };
  const noteOf = (r: E6Pending) => m.notes[r.commandKey] && m.notes[r.commandKey] !== answered[r.commandKey] && !GENERIC_NOTES.includes(m.notes[r.commandKey]) ? m.notes[r.commandKey]
    : m.recovery.state(r).replayRejection ?? r.retryRejection;
  const technical = (r: E6Pending) => <div className="e6-fold-content"><p>操作编号：<code>{r.commandKey}</code></p><p>原对象：{r.label}</p>{r.payload.kind === "device" && <p>原状态：{r.payload.input.before}</p>}{businessCodeOf(outcomes[r.commandKey]) !== undefined && <p>业务码：<code>{businessCodeOf(outcomes[r.commandKey])}</code></p>}<pre className="e6-json">{JSON.stringify({ scope: r.scope, request: JSON.parse(r.body) }, null, 2)}</pre>{m.technicalErrors[r.commandKey] && <pre className="e6-json">{m.technicalErrors[r.commandKey]}</pre>}</div>;
  const items: RecoveryItem[] = [
    ...(remoteTicket ? [{ key: `waiting:${remoteTicket.id}`, object: remoteTicket.action,
      createdAt: Number.isFinite(remoteSubmittedAt) ? remoteSubmittedAt : undefined, tag: <StatusTag tone="warn">待审批</StatusTag>,
      line: `${remoteTicket.mine ? "" : `提交人 ${adminIdentityFullText(remoteTicket.operatorIdentity, remoteTicket.operator)}。`}${remoteChanges}。${RECOVERY_LINE.pending}`,
      detail: <p>审批单 {remoteTicket.id}。</p> }] : []),
    ...(section === "phones" ? m.devicePending.map(r => ({ key: r.commandKey, object: r.label, createdAt: r.createdAt, tag: <StatusTag tone="warn">待核对</StatusTag>,
      line: "原操作在设备管理，到那里查询和处理。", actions: <Link className="rd-link" href="/devices/ops">设备管理</Link>,
      detail: <p>原操作在设备管理保留；相关设备或用户先暂停新操作。</p> })) : []),
    ...records.map(r => {
      const recovery = m.recovery.state(r);
      const verified = isE6VerifiedDraft(r);
      const expired = recovery.expired, refused = m.rejected.includes(r.commandKey), waiting = !!r.ticketId && !r.terminal, end = r.terminal ? PROPOSAL_END[r.terminal] : undefined;
      const state = verified && !end ? { tag: "未执行", tone: "neutral" as const, line: "记录已解除，可以重新发起。", more: "" }
        : end ? { tag: end.tag, tone: end.tone, line: end.text, more: verified ? "可按「准备新变更」重新核对原草稿。" : "按「准备新变更」读取当前数据。" }
        : waiting ? m.notes[r.commandKey] === TICKET_UNREAD ? { tag: "进度没读到", tone: "warn" as const, line: RECOVERY_LINE.created, more: `审批单 ${r.ticketId} 已经建了，批没批准还没查到；点「查询审批结果」再查，不会再建一张。` }
          : { tag: "待审批", tone: "warn" as const, line: r.scope === "calibration" && r.payload.kind === "proposal"
            ? `${(calibrationTicket?.id === r.ticketId && calibrationChanges) || r.payload.input.afterValue}。${RECOVERY_LINE.pending}` : RECOVERY_LINE.pending, more: `审批单 ${r.ticketId}。` }
          : refused ? { tag: "重试被拒绝", tone: "danger" as const, line: RECOVERY_LINE.refused, more: "按原操作重试被明确拒绝；核实拒绝原因后，可以解除这条记录。" }
            : r.payload.kind === "proposal" ? { tag: "结果未知", tone: "warn" as const,
              line: expired ? RETRY_EXPIRED_TEXT : recovery.conclusion === "not-found" ? RECOVERY_LINE.absent : RECOVERY_LINE.unknown,
              more: expired ? "原记录继续保留。" : "重试只发原内容和原理由。" }
              : r.payload.kind === "risk" ? { tag: "结果未知", tone: "warn" as const, line: r.payload.receiptVersion !== 1 ? "旧记录查不到原结果，只能读取现在的设置。" : expired ? RETRY_EXPIRED_TEXT : "先查询原操作；重试不会重复保存。",
                more: "现在的设置一样，也不代表原保存成功了。" }
                : { tag: "结果未知", tone: "warn" as const, line: expired ? RETRY_EXPIRED_TEXT : RECOVERY_LINE.direct, more: expired ? "已超过 24 小时，不能再重试；现在的状态不代表原操作的结果。" : "重试只发原内容和原理由。" };
      const riskShown = r.payload.kind === "risk" && !outcomes[r.commandKey] && riskReceipts[r.commandKey] ? RISK_STATUS[riskReceipts[r.commandKey].status] : undefined;
      const note = <>
        {noteOf(r) && <span>{noteOf(r)}</span>}
        {(r.payload.kind === "device" || r.payload.kind === "risk" && outcomes[r.commandKey]) && <CommandOutcomeLine outcome={outcomes[r.commandKey]} expired={expired} summarized={!refused} canClose={r.payload.kind === "risk" ? m.canInvestigateRisk : m.canInvestigate} />}
        {riskShown && <div className="e-check-outcome"><StatusTag tone={riskShown.tone}>{riskShown.title}</StatusTag><p>{riskShown.text}</p></div>}
      </>;
      return { key: waiting ? `waiting:${r.commandKey}` : r.commandKey, object: r.label, createdAt: r.createdAt, tag: <StatusTag tone={state.tone}>{state.tag}</StatusTag>, line: state.line,
        result: (r.payload.kind === "device" || r.payload.kind === "risk") && !refused ? commandOutcomeSummary(outcomes[r.commandKey], expired, r.payload.kind === "risk" ? m.canInvestigateRisk : m.canInvestigate) : undefined,
        note: noteOf(r) || outcomes[r.commandKey] || riskShown || closureOpen(outcomes[r.commandKey], expired) ? note : undefined,
        noteKey: [noteOf(r) ?? "", outcomes[r.commandKey] ? JSON.stringify(outcomes[r.commandKey]) : "", riskReceipts[r.commandKey]?.status ?? ""].join("|").replace(/^\|+$/, ""),
        actions: verified ? <><Button size="sm" disabledReason={section === "phones" ? m.phoneWriteBlock : undefined} onClick={() => {
          void m.prepareDraft(r).then(opened => {
            if (!opened) toast("暂时不能打开原草稿，请核对当前编辑和对象状态。", "warn");
          }).catch(failure => toast(eReadError(failure), "warn"));
        }}>准备新变更</Button><Button size="sm" onClick={() => discardRecovery.ask(() => m.forget(r))}>放弃这份草稿</Button></> : <>
          {r.payload.kind === "proposal" && <Button size="sm" icon={<SearchCheck size={14} aria-hidden />} disabled={m.isBusy(r.commandKey)} onClick={() => { void m.check(r.commandKey).then(ticket => { if (ticket && ticket.status !== "pending" && section === "calibration") onRead?.(); }); }}>{waiting ? "查询审批结果" : "查询原操作"}</Button>}
          {r.payload.kind === "device" && <Button size="sm" icon={<SearchCheck size={14} aria-hidden />} disabled={!!m.busy} onClick={() => { void m.checkDirect(r).then(receipt => showDevice(r, receipt as ECommandInvestigation | null), () => { /* checkDirect keeps the query failure on the row. */ }).finally(() => onRead?.()); }}>查询原操作</Button>}
          {r.payload.kind === "risk" && <Button size="sm" icon={<SearchCheck size={14} aria-hidden />} disabled={!!m.busy} onClick={() => { void m.checkDirect(r).then(async receipt => {
            showRisk(r, receipt as PhoneRiskReceipt | null);
            if (r.payload.kind !== "risk" || r.payload.receiptVersion !== 1 || !receipt || ["SUCCEEDED", "CONFIRMED_SUCCEEDED", "CONFIRMED_NOT_EXECUTED"].includes((receipt as PhoneRiskReceipt).status)) return;
            try {
              const original = await discoverECommand({ commandKey: r.commandKey, originalMethod: "PUT", originalPath: "/api/admin/config/phone-calibration/risk", originalAdminId: String(r.owner) });
              if (eCommandSettled(original)) await m.settleDirect(r, recoveryQueryConclusion(original!.originalStatus));
              showDevice(r, original);
            } catch (failure) { setOutcomes(values => ({ ...values, [r.commandKey]: { error: eReadError(failure) } })); }
          }, () => { /* The row retains the query failure. */ }).finally(() => window.dispatchEvent(new Event("e6-read-risk"))); }}>{r.payload.receiptVersion === 1 ? "查询原操作" : "读取当前风控设置"}</Button>}
          {r.payload.kind === "device" && m.canInvestigate && closureOpen(outcomes[r.commandKey], expired) && <Button size="sm" variant="danger-outline" disabled={!!m.busy} onClick={() => setClosing(r)}>核查结案</Button>}
          {r.payload.kind === "risk" && r.payload.receiptVersion === 1 && m.canInvestigateRisk && closureOpen(outcomes[r.commandKey], expired) && <Button size="sm" variant="danger-outline" disabled={!!m.busy} onClick={() => setClosing(r)}>核查结案</Button>}
          {r.payload.kind !== "risk" && !r.ticketId && !expired && !refused && <Button size="sm" disabled={!m.canRetry(r) || m.busy} disabledReason={section === "phones" ? m.phoneWriteBlock : undefined} onClick={() => { void m.send(r, true).then(onRead).catch(() => { /* send has recorded the failure on the row. */ }); }}>按原操作重试</Button>}
          {r.payload.kind === "risk" && m.canRetry(r) && !refused && <Button size="sm" disabled={!!m.busy} onClick={() => { void m.send(r, true).then(result => { riskDone("RETRIED"); window.dispatchEvent(new Event("e6-read-risk")); onRead?.(result); }).catch(() => { /* send has recorded the failure on the row. */ }); }}>按原操作重试</Button>}
          {r.terminal && <Button size="sm" disabled={section === "phones" && m.isBusy(r.commandKey)} onClick={() => {
            if (section === "phones" && r.terminal === "approved") {
              void m.rereadApprovedPhone(r);
            } else { m.forget(r); onRead?.(); }
          }}>准备新变更</Button>}
          {(refused && !r.ticketId) && <Button size="sm" disabled={!refused && m.isBusy(r.commandKey)} onClick={() => m.setRelease(r)}>核实后解除</Button>}
        </>,
        detail: <><p>理由：{r.payload.input.reason}</p><p>{state.more}</p><TicketVerdict record={r} /></>, tech: <Fold inset title="技术信息" summary="操作编号、原对象和原请求">{technical(r)}</Fold> };
    }),
    ...m.legacy.filter(r => section === "tasks" ? r.fingerprint.startsWith("e2_task_") : section === "tiers" ? r.fingerprint.startsWith("e2_phone_tier") : section === "phones" ? r.fingerprint.startsWith("e5") : r.fingerprint.startsWith("e6_")).map(r => ({
      key: r.commandKey, object: "升级前的原提案", createdAt: r.createdAt, tag: <StatusTag tone="warn">缺完整原请求</StatusTag>,
      line: "旧记录缺原请求，不能重试或解除；到操作记录与审批核对。",
      // 命令号放第三层的「技术信息」折叠，和完整记录同一种样子（OP-154、DT-22）。
      tech: <Fold inset title="技术信息" summary="操作编号"><div className="e6-fold-content"><p>操作编号：<code>{r.commandKey}</code></p></div></Fold> })),
  ];
  const release = m.release?.section === section ? m.release : null;
  return <>
    {settled.map(item => <SettledLine key={item.key} label={item.label} text={item.text} onDismiss={() => setSettled(list => list.filter(other => other.key !== item.key))} />)}
    {discardRecovery.dialog}
    <RecoveryPanel title={recoveryTitle(items.length - items.filter(item => item.key.startsWith("waiting:")).length - records.filter(r => r.terminal || isE6VerifiedDraft(r)).length, items.filter(item => item.key.startsWith("waiting:")).length, records.filter(r => r.terminal || isE6VerifiedDraft(r)).length)} tone="warn"
      explain="原内容和理由都已保存；有结论前，这些对象不能提交新修改。点行首的箭头看说明和原请求。" foot={m.canAudit ? <Link className="rd-link" href="/platform/audit?domain=E">到操作记录与审批核对</Link> : undefined} items={items} />
    {closing && (closing.payload.kind === "device" || closing.payload.kind === "risk") && <CommandClosureModal label={closing.label} commandKey={closing.commandKey} createdAt={closing.createdAt}
      offer={eCommandClosureOffer(outcomes[closing.commandKey], isRetryExpired(closing))}
      facts={<>{closing.payload.kind === "device" && <Fact k="原状态">{closing.payload.input.before}</Fact>}<Fact k="原理由">{closing.payload.input.reason}</Fact></>}
      onClose={() => setClosing(null)} onSubmit={async evidence => {
        const receipt = await m.checkDirect(closing, evidence) as ECommandInvestigation | null;
        showDevice(closing, receipt);
        if (closing.payload.kind === "risk") {
          window.dispatchEvent(new Event("e6-read-risk"));
        }
        setClosing(null); onRead?.();
      }} />}
    {release && <ReleaseModal label={release.label} onCancel={() => m.setRelease(null)} onConfirm={() => {
      if (m.releaseRejected(release)) { m.setRelease(null); toast("已解除这条记录", "success"); }
    }} />}
  </>;
}

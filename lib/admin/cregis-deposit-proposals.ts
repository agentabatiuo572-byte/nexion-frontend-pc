import { useCallback, useEffect, useRef, useState } from "react";
import { createA2CommandKey, createA2OperationProposal, fetchA2ProposalByKey, isA2OutcomeUncertainError } from "./a2-client";
import { canCreateRecoveryProposal } from "./abe-recovery-access";
import { financeAdminRequest } from "./d-client";
import { displayAdminReadError } from "./error-messages";
import { createPendingMutationStore, type PendingMutationRecord } from "./pending-mutation-store";
import { depositPolicyUnits as units, parseDepositPolicy as parsePolicy, validDepositPolicy as valid, type DepositPolicy as Policy } from "./cregis-deposit-policy";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { amountDisplay } from "@/lib/format";

export type DepositProposalActivity = { unknown: number; awaitingApproval: number };
export const canSubmitCregisDepositPolicy = (authorities: readonly string[]) =>
  authorities.includes("finance_d1_channel_manage") && canCreateRecoveryProposal(authorities);

type ProposalInput = Parameters<typeof createA2OperationProposal>[0];
type PolicyValues = Omit<Policy, "version">;
type Pending = PendingMutationRecord & { owner: number; input: ProposalInput; beforePolicy?: PolicyValues; ticketId?: string; terminal?: string };
const RETRY_WINDOW_MS = 10 * 60 * 1000;
const RETRY_EXPIRED = "原请求已超过重试时间或本机时间异常，请通过操作记录继续核实。";
const CHECK_FIRST = "请先查询原提案。";
const retryDeadline = (pending: Pending) => Math.min(pending.expiresAt, pending.createdAt + RETRY_WINDOW_MS);
function retryWindowOpen(pending: Pending) {
  const now = Date.now();
  return now >= pending.createdAt && now < retryDeadline(pending);
}
const proposals = createPendingMutationStore<Pending>({ storageKey: "nexion-admin-cregis-deposit-policy-proposals-v1", retainExpiredRecords: true,
  isValidRecord: row => Number.isSafeInteger(row.owner) && !!row.input && !!row.input.command });

export function pendingBeforePolicy({ beforePolicy, input }: Pending): PolicyValues | undefined {
  if (beforePolicy) return beforePolicy;
  // Older originals only saved their before snapshot in the A2 description.
  const match = /^最低 (\S+) USDT；手续费 (\S+) USDT；确认数 (\d+)；版本 \d+$/.exec(input.beforeValue ?? "");
  if (!match) return undefined;
  const [, minDepositUsdt, feeUsdt, confirmations] = match;
  return { minDepositUsdt, feeUsdt, confirmations: Number(confirmations) };
}

export function pendingPolicyText(values?: Record<string, unknown>): string {
  const { minDepositUsdt, feeUsdt, confirmations } = values ?? {};
  if (typeof minDepositUsdt !== "string" || typeof feeUsdt !== "string" || typeof confirmations !== "number"
    || !valid(minDepositUsdt, feeUsdt, confirmations)) return "—";
  return `最低 ${amountDisplay(minDepositUsdt)} USDT；手续费 ${amountDisplay(feeUsdt)} USDT；确认数 ${confirmations}`;
}

export function useCregisDepositPolicy({ opened = true, owner, epoch, operator, canManage, onActivityChange, refreshTick }: {
  opened?: boolean; owner: number; epoch: number; operator: string; canManage: boolean; onActivityChange?: (activity: DepositProposalActivity) => void; refreshTick?: number;
}) {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [pending, setPending] = useState<Pending | null>(null), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [missingProposalKey, setMissingProposalKey] = useState<string | null>(null);
  const [, updateRetryWindow] = useState(0);
  const live = useRef(true), sequence = useRef(0), mutation = useRef(false);
  const owns = useCallback(() => live.current && useAdminAuth.getState().isAuthenticated && useAdminAuth.getState().session?.adminId === owner && useAdminAuth.getState().authEpoch === epoch, [owner, epoch]);
  const syncPending = useCallback(() => setPending(proposals.list().find(row => row.owner === owner) ?? null), [owner]);
  const policyRead = useRef<AbortController | null>(null);
  const refresh = useCallback(async (readback = false) => {
    policyRead.current?.abort();
    policyRead.current = readback ? null : new AbortController();
    const current = ++sequence.current; setLoading(true); setError(""); setPolicy(null);
    try {
      const next = parsePolicy(await financeAdminRequest<unknown>("/cregis/deposit-policy", { signal: policyRead.current?.signal }));
      if (owns() && current === sequence.current) setPolicy(next);
    } catch (failure) { if (owns() && current === sequence.current) setError(displayAdminReadError(failure)); }
    finally { if (owns() && current === sequence.current) setLoading(false); }
  }, [owns]);
  useEffect(() => {
    live.current = true;
    syncPending(); // The cross-area proposal reminder is local, independent of the policy GET.
    if (opened) void refresh();
    return () => { live.current = false; sequence.current++; policyRead.current?.abort(); };
  }, [opened, refresh, syncPending, refreshTick]);
  useEffect(() => {
    if (!pending || pending.ticketId || pending.terminal || !retryWindowOpen(pending)) return;
    const timer = window.setTimeout(() => updateRetryWindow(value => value + 1), retryDeadline(pending) - Date.now());
    return () => window.clearTimeout(timer);
  }, [pending]);
  const unknown = pending && !pending.terminal && !pending.ticketId ? 1 : 0;
  const awaitingApproval = pending && !pending.terminal && pending.ticketId ? 1 : 0;
  useEffect(() => { onActivityChange?.({ unknown, awaitingApproval }); }, [onActivityChange, unknown, awaitingApproval]);


  async function submit(current: Policy, reason: string, form?: Record<string, string>) {
    const min = current.minDepositUsdt, fee = form?.fee?.trim() ?? "", confirmations = form?.confirmations?.trim() ?? "";
    if (!/^\d+$/.test(confirmations) || !valid(min, fee, Number(confirmations))) throw new Error("规则填得不对，请按输入框下的提示改");
    if (units(fee) === units(current.feeUsdt) && Number(confirmations) === current.confirmations) throw new Error("和现在的规则一样，没有改动");
    const auth = useAdminAuth.getState().session;
    if (!owns() || !auth || !canSubmitCregisDepositPolicy(auth.authorities)) throw new Error("登录身份或权限已变化，请重新打开页面。");
    if (mutation.current || proposals.list().some(row => row.owner === owner)) throw new Error("已有提案待核实，请先查询原提案。");
    const before = `最低 ${current.minDepositUsdt} USDT；手续费 ${current.feeUsdt} USDT；确认数 ${current.confirmations}；版本 ${current.version}`;
    const after = `最低 ${min} USDT；手续费 ${fee} USDT；确认数 ${confirmations}`;
    mutation.current = true; setBusy(true); setError(""); setMessage("");
    const input: ProposalInput = { action: "调整 USDT BEP20 / ERC20 / TRC20 共同充值规则", obj: "current", beforeValue: before, afterValue: after,
      operator, operatorRole: "运营人员", type: "param", amplifies: true, sos: false, roleGate: "另一位有审批权的管理员", reason, sourceDomain: "D1",
      command: { domain: "D", op: "d_cregis_deposit_policy", params: { minDepositUsdt: min, feeUsdt: fee, confirmations: Number(confirmations), expectedVersion: current.version, reason } },
      target: { domain: "D", type: "cregis_deposit_policy", id: "current" } };
    const key = createA2CommandKey("cregis-deposit-policy"), fingerprint = `${owner}|${key}`;
    const beforePolicy = { minDepositUsdt: current.minDepositUsdt, feeUsdt: current.feeUsdt, confirmations: current.confirmations };
    const original = { owner, input, beforePolicy };
    proposals.remember(fingerprint, key, original);
    if (!proposals.isDurablyStored(fingerprint, key)) { proposals.forget(fingerprint, key); mutation.current = false; setBusy(false); throw new Error("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。"); }
    syncPending();
    try {
      const ticket = await createA2OperationProposal(input, key, true);
      proposals.remember(fingerprint, key, { ...original, ticketId: ticket.id });
      if (owns()) { syncPending(); setMessage("已提交，等待审批后执行。"); }
    } catch (failure) {
      if (!isA2OutcomeUncertainError(failure)) proposals.forget(fingerprint, key);
      if (owns()) syncPending();
      if (isA2OutcomeUncertainError(failure)) { if (owns()) setError(CHECK_FIRST); return; }
      throw failure;
    } finally { mutation.current = false; if (owns()) setBusy(false); }
  }

  async function check() {
    if (!pending || mutation.current || !owns()) return;
    mutation.current = true; setBusy(true); setError(""); setMessage(""); setMissingProposalKey(null);
    try {
      const result = await fetchA2ProposalByKey(pending.commandKey, true);
      if (!owns()) return;
      if (!result) {
        setMissingProposalKey(pending.commandKey);
        setMessage(retryWindowOpen(pending) ? "暂未查到原提案。可在首次提交后 10 分钟内使用原请求重试，或继续核实。" : RETRY_EXPIRED);
        return;
      }
      const status = result.status.toLowerCase();
      const terminal = ["approved", "rejected", "withdrawn", "expired"].includes(status) ? status : undefined;
      proposals.remember(pending.fingerprint, pending.commandKey, { owner, input: pending.input, beforePolicy: pending.beforePolicy, ticketId: result.id, terminal });
      if (terminal === "approved") await refresh(true);
      syncPending(); setMessage(terminal === "approved" ? "提案已批准，请刷新生效规则并核对。" : terminal ? "提案已结束，请核对审批记录。" : "提案仍待处理，尚未确认生效。");
    } catch { if (owns()) setError("查询提案失败，请稍后重试或前往操作记录与审批。"); }
    finally { mutation.current = false; if (owns()) setBusy(false); }
  }
  async function retry() {
    const auth = useAdminAuth.getState().session;
    if (!pending || pending.ticketId || pending.terminal || mutation.current || !owns() || !canManage
      || !auth || !canSubmitCregisDepositPolicy(auth.authorities)) return;
    if (!retryWindowOpen(pending)) { setError(RETRY_EXPIRED); return; }
    if (missingProposalKey !== pending.commandKey) { setError(CHECK_FIRST); return; }
    mutation.current = true; setBusy(true); setError(""); setMessage(""); setMissingProposalKey(null);
    try {
      const ticket = await createA2OperationProposal(pending.input, pending.commandKey, true);
      if (owns()) {
        proposals.remember(pending.fingerprint, pending.commandKey, { owner, input: pending.input, beforePolicy: pending.beforePolicy, ticketId: ticket.id });
        syncPending(); setMessage("原提案已提交，等待审批后执行。");
      }
    } catch (failure) {
      if (owns()) {
        const rejection = failure as { status?: number; backendMessage?: string } | null;
        if ((rejection?.status === 409 && rejection.backendMessage === "CREGIS_DEPOSIT_POLICY_VERSION_CONFLICT")
          || (rejection?.status === 422 && rejection.backendMessage === "CREGIS_DEPOSIT_POLICY_INVALID")) {
          proposals.forget(pending.fingerprint, pending.commandKey);
          syncPending();
          await refresh(true);
          if (owns()) setMessage("原提案未创建，请核对最新规则后重新提交。");
        } else setError("原提案结果仍待核实，请查询原提案；恢复记录已保留。");
      }
    } finally { mutation.current = false; if (owns()) setBusy(false); }
  }
  const clear = () => { if (pending?.terminal) { proposals.forget(pending.fingerprint, pending.commandKey); syncPending(); void refresh(true); } };
  const retryBlock = pending && (!retryWindowOpen(pending) ? RETRY_EXPIRED : missingProposalKey !== pending.commandKey ? CHECK_FIRST : undefined);
  return { policy, pending, busy, loading, error, message, refresh, submit, check, retry, clear, retryBlock };
}

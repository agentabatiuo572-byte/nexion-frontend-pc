"use client";

import { useReach } from "@/lib/nav/use-reach";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Scale } from "lucide-react";
import { BlockState, Button, ConfigList, ConfigRow, DiffList, Notice, Panel } from "@/app/components/rd";
import { createA2OperationProposal, fetchA2ProposalByKey } from "@/lib/admin/a2-client";
import { financeAdminRequest } from "@/lib/admin/d-client";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { createPendingMutationStore, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { validDepositPolicy as valid, parseDepositPolicy as parsePolicy, type DepositPolicy as Policy } from "@/lib/admin/cregis-deposit-policy";
import { businessStamp } from "@/lib/admin/business-time";
import { usdt, zoneLabel } from "./d1-shared";
import type { DCtx } from "./types";
import { amountDisplay } from "@/lib/format";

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

function pendingBeforePolicy({ beforePolicy, input }: Pending): PolicyValues | undefined {
  if (beforePolicy) return beforePolicy;
  // Older originals only saved their before snapshot in the A2 description.
  const match = /^最低 (\S+) USDT；手续费 (\S+) USDT；确认数 (\d+)；版本 \d+$/.exec(input.beforeValue ?? "");
  if (!match) return undefined;
  const [, minDepositUsdt, feeUsdt, confirmations] = match;
  return { minDepositUsdt, feeUsdt, confirmations: Number(confirmations) };
}

function pendingPolicyText(values?: Record<string, unknown>): string {
  const { minDepositUsdt, feeUsdt, confirmations } = values ?? {};
  if (typeof minDepositUsdt !== "string" || typeof feeUsdt !== "string" || typeof confirmations !== "number"
    || !valid(minDepositUsdt, feeUsdt, confirmations)) return "—";
  return `最低 ${amountDisplay(minDepositUsdt)} USDT；手续费 ${amountDisplay(feeUsdt)} USDT；确认数 ${confirmations}`;
}

/** 共同充值规则的批准人（决定 13）。 */
const APPROVAL_TEXT = "超级管理员批准后生效，超级管理员发起的由另一位超级管理员批准。批准前当前规则不变。已发现的交易保留原规则。";

export type DepositProposalActivity = { unknown: number; awaitingApproval: number };

export function CregisDepositPolicy({ canManage, openActionConfirm, onActivityChange }: { canManage: boolean; openActionConfirm: DCtx["openActionConfirm"]; onActivityChange?: (activity: DepositProposalActivity) => void }) {
  const session = useAdminAuth(s => s.session), epoch = useAdminAuth(s => s.authEpoch);
  if (!session) return null;
  return <Editor key={`${session.adminId}:${epoch}`} owner={session.adminId} epoch={epoch} operator={session.operator || session.username}
    canManage={canManage} openActionConfirm={openActionConfirm} onActivityChange={onActivityChange} />;
}

function Editor({ owner, epoch, operator, canManage, openActionConfirm, onActivityChange }: { owner: number; epoch: number; operator: string; canManage: boolean; openActionConfirm: DCtx["openActionConfirm"]; onActivityChange?: (activity: DepositProposalActivity) => void }) {
  const reach = useReach();
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [pending, setPending] = useState<Pending | null>(null), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [missingProposalKey, setMissingProposalKey] = useState<string | null>(null);
  const [, updateRetryWindow] = useState(0);
  const live = useRef(true), sequence = useRef(0), mutation = useRef(false);
  const owns = useCallback(() => live.current && useAdminAuth.getState().isAuthenticated && useAdminAuth.getState().session?.adminId === owner && useAdminAuth.getState().authEpoch === epoch, [owner, epoch]);
  const syncPending = useCallback(() => setPending(proposals.list().find(row => row.owner === owner) ?? null), [owner]);
  const refresh = useCallback(async () => {
    const current = ++sequence.current; setLoading(true); setError(""); setPolicy(null);
    try {
      const next = parsePolicy(await financeAdminRequest<unknown>("/cregis/deposit-policy"));
      if (owns() && current === sequence.current) setPolicy(next);
    } catch (failure) { if (owns() && current === sequence.current) setError(displayAdminReadError(failure)); }
    finally { if (owns() && current === sequence.current) setLoading(false); }
  }, [owns]);
  useEffect(() => { live.current = true; syncPending(); void refresh(); return () => { live.current = false; sequence.current++; }; }, [refresh, syncPending]);
  useEffect(() => {
    if (!pending || pending.ticketId || pending.terminal || !retryWindowOpen(pending)) return;
    const timer = window.setTimeout(() => updateRetryWindow(value => value + 1), retryDeadline(pending) - Date.now());
    return () => window.clearTimeout(timer);
  }, [pending]);
  const unknown = pending && !pending.terminal && !pending.ticketId ? 1 : 0;
  const awaitingApproval = pending && !pending.terminal && pending.ticketId ? 1 : 0;
  useEffect(() => { onActivityChange?.({ unknown, awaitingApproval }); }, [onActivityChange, unknown, awaitingApproval]);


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
      syncPending(); setMessage(terminal === "approved" ? "提案已批准，请重新读取生效规则并核对。" : terminal ? "提案已结束，请核对审批记录。" : "提案仍待处理，尚未确认生效。");
    } catch { if (owns()) setError("查询提案失败，请稍后重试或前往操作记录与审批。"); }
    finally { mutation.current = false; if (owns()) setBusy(false); }
  }
  async function retry() {
    const auth = useAdminAuth.getState().session;
    if (!pending || pending.ticketId || pending.terminal || mutation.current || !owns() || !canManage
      || !auth || !(auth.role === "superadmin" || auth.role === "super" || auth.authorities.includes("finance_d1_channel_manage"))) return;
    if (!retryWindowOpen(pending)) { setError(RETRY_EXPIRED); return; }
    if (missingProposalKey !== pending.commandKey) { setError(CHECK_FIRST); return; }
    mutation.current = true; setBusy(true); setError(""); setMessage(""); setMissingProposalKey(null);
    try {
      const ticket = await createA2OperationProposal(pending.input, pending.commandKey, true);
      if (owns()) {
        proposals.remember(pending.fingerprint, pending.commandKey, { owner, input: pending.input, beforePolicy: pending.beforePolicy, ticketId: ticket.id });
        syncPending(); setMessage("原提案已提交，尚未生效。等超级管理员批准。");
      }
    } catch (failure) {
      if (owns()) {
        const rejection = failure as { status?: number; backendMessage?: string } | null;
        if ((rejection?.status === 409 && rejection.backendMessage === "CREGIS_DEPOSIT_POLICY_VERSION_CONFLICT")
          || (rejection?.status === 422 && rejection.backendMessage === "CREGIS_DEPOSIT_POLICY_INVALID")) {
          proposals.forget(pending.fingerprint, pending.commandKey);
          syncPending();
          await refresh();
          if (owns()) setMessage("原提案未创建，请核对最新规则后重新提交。");
        } else setError("原提案结果仍待核实，请查询原提案；恢复记录已保留。");
      }
    } finally { mutation.current = false; if (owns()) setBusy(false); }
  }
  const retryBlock = pending && (!retryWindowOpen(pending) ? RETRY_EXPIRED : missingProposalKey !== pending.commandKey ? CHECK_FIRST : undefined);
  const audit = reach("/platform/audit", "platform_a2_read") && <Link className="rd-link" href="/platform/audit?domain=D">查看操作记录与审批</Link>;
  // 共同充值规则已搬到通道管理 ⑤，这里只读（画板 D8-40c）；原提案的核对和重试留在这里。// D8-E: 到 ⑤ 的深链和 ⑤ 的提交由下一阶段接。
  const toD8 = <Link className="rd-link" href="/finance/channels?tab=usdt" prefetch={false}>去通道管理调整 →</Link>;
  return <Panel icon={Scale} tone="role-4" title="USDT 共同充值规则" sub="已搬到通道管理，这里只读"
    explain={<><p>三个网络共用这三项，三项一起提交审批。TRC20 通道暂未开放。</p><p>{APPROVAL_TEXT}未入账交易仍须满足环境安全确认数下限，TRC20 还须通过固化区块核验。</p>{policy && <p>现在生效的是第 {policy.version} 版。</p>}</>}
    actions={<>
      <Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={loading} disabled={busy} onClick={() => void refresh()}>刷新</Button>
    </>}>
    <div className="rd-stack">
      {pending && <Notice tone={pending.terminal ? "done" : pending.ticketId ? "progress" : "warn"}
        title={pending.terminal ? "原提案已结束" : pending.ticketId ? "提案待超级管理员批准" : "提案提交结果待核实"}
        action={<>
          <Button size="sm" disabled={busy} onClick={() => void check()}>查询原提案</Button>
          {!pending.ticketId && !pending.terminal && canManage && <Button size="sm" disabled={busy} disabledReason={retryBlock ?? undefined} onClick={() => void retry()}>使用原请求重试</Button>}
          {pending.terminal && <Button size="sm" disabled={busy} onClick={() => { proposals.forget(pending.fingerprint, pending.commandKey); syncPending(); void refresh(); }}>核对完成，准备新变更</Button>}
        </>}>
        {businessStamp(pending.createdAt)}（{zoneLabel()}）提交。原提案：{pending.ticketId ?? "结果待核实"}。批准前当前规则不变。 {audit}
        <DiffList rows={[{ key: "change", label: "这次要改", before: pendingPolicyText(pendingBeforePolicy(pending)), after: pendingPolicyText(pending.input.command.params) }]} />
      </Notice>}
      {error && <Notice tone="warn">{error}</Notice>}
      {message && <Notice tone="progress">{message}</Notice>}
      {loading && !policy ? <BlockState state="loading" title="正在加载充值规则…" />
        : !policy ? <BlockState state="error" title="充值规则加载失败" detail={error} onRetry={() => void refresh()} />
          : <ConfigList label="USDT 共同充值规则">
            <ConfigRow name="最低充值额" what="USDT 充值的最低金额" when="超级管理员批准后生效" where="App 充值页 › USDT 链上「最低充值」" effect="低于它的到账不自动入账"
              value={`${usdt(policy.minDepositUsdt)} USDT`} action={toD8} />
            <ConfigRow name="固定手续费" what="USDT 充值每笔扣的手续费" when="超级管理员批准后生效" where="App 充值页 › USDT 链上「手续费」" effect="改成 1：每笔到账少入 1 USDT"
              value={`${usdt(policy.feeUsdt)} USDT`} action={toD8} />
            <ConfigRow name="链上确认数" what="到账前要等的区块确认数" when="超级管理员批准后生效" where="App 充值页 › USDT 链上「确认数」" effect="调大：到账更慢"
              value={`${policy.confirmations} 次`} action={toD8} />
          </ConfigList>}
    </div>
  </Panel>;
}

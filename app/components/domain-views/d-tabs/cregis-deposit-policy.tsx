"use client";

import { useReach } from "@/lib/nav/use-reach";
import { financeChannelHref } from "@/lib/nav/finance-channel-link";
import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { RefreshCw, Scale } from "lucide-react";
import { BlockState, Button, ConfigList, ConfigRow, DiffList, Fact, Facts, Notice, Panel, StatusTag } from "@/app/components/rd";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { depositPolicyUnits, type DepositPolicy as Policy } from "@/lib/admin/cregis-deposit-policy";
import { canSubmitCregisDepositPolicy, pendingBeforePolicy, pendingPolicyText, useCregisDepositPolicy, type DepositProposalActivity } from "@/lib/admin/cregis-deposit-proposals";
import { businessStamp } from "@/lib/admin/business-time";
import { usdt, zoneLabel } from "./d1-shared";
import type { DCtx } from "./types";
import { amountDisplay } from "@/lib/format";
import { ConfirmReadConflict } from "@/lib/admin/h-conflict-review";
import { displayAdminError } from "@/lib/admin/error-messages";

/** 共同充值规则的批准人（决定 13）。 */
const APPROVAL_TEXT = "超级管理员批准后生效，超级管理员发起的由另一位超级管理员批准。批准前当前规则不变。已发现的交易保留原规则。";

export type { DepositProposalActivity } from "@/lib/admin/cregis-deposit-proposals";
export type CregisDepositControls = ReturnType<typeof useCregisDepositPolicy> & { recovery: ReactNode; canSubmit: boolean; openEditor: () => void };
type Props = { opened?: boolean; canManage: boolean; openActionConfirm: DCtx["openActionConfirm"]; onActivityChange?: (activity: DepositProposalActivity) => void;
  channelView?: (controls: CregisDepositControls) => ReactNode; refreshTick?: number };

export function CregisDepositPolicy(props: Props) {
  const session = useAdminAuth(s => s.session), epoch = useAdminAuth(s => s.authEpoch);
  if (!session) return null;
  return <Editor key={`${session.adminId}:${epoch}`} owner={session.adminId} epoch={epoch} operator={session.operator || session.username} {...props} />;
}

function Editor({ opened, owner, epoch, operator, canManage, openActionConfirm, onActivityChange, channelView, refreshTick }: Props & { owner: number; epoch: number; operator: string }) {
  const reach = useReach();
  const controls = useCregisDepositPolicy({ opened, owner, epoch, operator, canManage, onActivityChange, refreshTick });
  const { policy, pending, busy, loading, error, message, refresh, retryBlock, clear, check, retry } = controls;
  const conflictDraft = useRef<Record<string, string> | undefined>(undefined);
  const canSubmit = canManage && canSubmitCregisDepositPolicy(useAdminAuth(state => state.session?.authorities ?? []));
  const audit = reach("/platform/audit", "platform_a2_read") && <Link className="rd-link" href="/platform/audit?domain=D">查看操作记录与审批</Link>;
  const recovery = <>
      {pending && <Notice tone={pending.terminal ? "done" : pending.ticketId ? "progress" : "warn"}
        title={pending.terminal ? "原提案已结束" : pending.ticketId ? "提案待超级管理员批准" : "提案提交结果待核实"}
        action={<>
          <Button size="sm" disabled={busy} onClick={() => void check()}>查询原提案</Button>
          {!pending.ticketId && !pending.terminal && canSubmit && <Button size="sm" disabled={busy} disabledReason={retryBlock ?? undefined} onClick={() => void retry()}>使用原请求重试</Button>}
          {pending.terminal && <Button size="sm" disabled={busy} onClick={clear}>核对完成，准备新变更</Button>}
        </>}>
        {businessStamp(pending.createdAt)}（{zoneLabel()}）提交。原提案：{pending.ticketId ?? "结果待核实"}。批准前当前规则不变。 {audit}
        <DiffList rows={[{ key: "change", label: "这次要改", before: pendingPolicyText(pendingBeforePolicy(pending)), after: pendingPolicyText(pending.input.command.params) }]} />
      </Notice>}
      {error && <Notice tone="warn">{error}</Notice>}
      {message && <Notice tone="progress">{message}</Notice>}
  </>;
  if (channelView) return channelView({ ...controls, recovery, canSubmit,
    openEditor: () => {
      if (!policy || !canSubmit || pending || busy || loading) return;
      const current = depositFields(policy);
      openDepositEditor(openActionConfirm, policy, { ...current, ...conflictDraft.current }, async (snapshot, reason, form) => {
        try {
          await controls.submit(snapshot, reason, form);
          conflictDraft.current = undefined;
        } catch (error) {
          if (!(error instanceof Error && "status" in error && error.status === 409
            && "backendMessage" in error && error.backendMessage === "CREGIS_DEPOSIT_POLICY_VERSION_CONFLICT")) throw error;
          conflictDraft.current = changedDepositFields(snapshot, form ?? {});
          void refresh(true);
          throw new ConfirmReadConflict(undefined, displayAdminError(error));
        }
      });
    },
  });
  const toD8 = (row: string) => reach("/finance/channels", "finance_d1_read")
    ? <Link className="rd-link" href={financeChannelHref("usdt-deposit", row)} prefetch={false}>去通道管理 →</Link> : undefined;
  return <Panel icon={Scale} tone="role-4" title="USDT 共同充值规则" sub="已搬到通道管理，这里只读"
    explain={<><p>三个网络共用这三项。最低充值额固定 0.01 USDT，不能修改；手续费和确认数一起提交审批。TRC20 通道暂未开放。</p><p>{APPROVAL_TEXT}未入账交易仍须满足环境安全确认数下限，TRC20 还须通过固化区块核验。</p>{policy && <p>现在生效的是第 {policy.version} 版。</p>}</>}
    actions={<>
      <Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={loading} disabled={busy} onClick={() => void refresh()}>刷新</Button>
    </>}>
    <div className="rd-stack">
      {recovery}
      {loading && !policy ? <BlockState state="loading" title="正在加载充值规则…" />
        : !policy ? <BlockState state="error" title="充值规则加载失败" detail={error} onRetry={() => void refresh()} />
          : <ConfigList label="USDT 共同充值规则">
            <ConfigRow name="最低充值额" what="USDT 充值的最低金额" when="固定，不能修改" where="App 充值页 › USDT 链上「最低充值」" effect="低于 0.01 USDT 的转入按粉尘自动结案，不入账"
              value={`${usdt(policy.minDepositUsdt)} USDT`} />
            <ConfigRow name="固定手续费" what="USDT 充值每笔扣的手续费" when="超级管理员批准后生效" where="App 充值页 › USDT 链上「手续费」" effect="改成 0.005：每笔到账少入 0.005 USDT"
              value={`${usdt(policy.feeUsdt)} USDT`} action={toD8("deposit-fee")} />
            <ConfigRow name="链上确认数" what="到账前要等的区块确认数" when="超级管理员批准后生效" where="App 充值页 › USDT 链上「确认数」" effect="调大：到账更慢"
              value={`${policy.confirmations} 次`} action={toD8("deposit-confirmations")} />
          </ConfigList>}
    </div>
  </Panel>;
}

function depositFields(policy: Policy): Record<string, string> {
  return { fee: policy.feeUsdt, confirmations: String(policy.confirmations) };
}

function changedDepositFields(policy: Policy, form: Record<string, string>) {
  const changed: Record<string, string> = {};
  if (depositPolicyUnits(form.fee?.trim() ?? "") !== depositPolicyUnits(policy.feeUsdt)) changed.fee = form.fee;
  if (Number(form.confirmations) !== policy.confirmations) changed.confirmations = form.confirmations;
  return changed;
}

function openDepositEditor(openActionConfirm: DCtx["openActionConfirm"], current: Policy, draft: Record<string, string>,
  submit: ReturnType<typeof useCregisDepositPolicy>["submit"]) {
    const changeCount = (form: Record<string, string>) => Object.keys(changedDepositFields(current, form)).length;
    openActionConfirm({ briefKind: "config", action: "提交 USDT BEP20 / ERC20 / TRC20 共同充值规则", title: "调整共同充值规则", confirmLabel: "提交审批",
      effect: <StatusTag tone="progress" filled>超级管理员批准后生效</StatusTag>,
      detail: `当前：最低 ${amountDisplay(current.minDepositUsdt)} USDT（固定，不能修改）；手续费 ${amountDisplay(current.feeUsdt)} USDT；确认数 ${current.confirmations}；版本 ${current.version}。提交后需审批，批准前不生效。`,
      completionCopy: APPROVAL_TEXT,
      getPendingBusinessValue: () => draft,
      facts: (_value, business) => {
        const fee = (business?.fee ?? "").trim();
        const units = depositPolicyUnits(fee), minimum = depositPolicyUnits(current.minDepositUsdt);
        const feeNow = units !== null && minimum !== null && units < minimum ? fee : current.feeUsdt;
        return <Facts>
          <Fact k="最低充值额">{amountDisplay(current.minDepositUsdt)} USDT（固定）</Fact>
          <Fact k="手续费">每笔到账扣 {amountDisplay(feeNow)} USDT</Fact>
          <Fact k="适用">批准后新发现的到账</Fact>
        </Facts>;
      },
      reasonMin: 10, reasonMax: 200,
      businessForm: { kind: "multi-field", requireAnyChange: form => changeCount(form) > 0,
        feedback: (form) => {
          const changed = changeCount(form);
          const count = { message: changed ? `改了 ${changed} 项` : "", invalid: false };
          const rawFee = form.fee?.trim() ?? "";
          if (!rawFee) return { message: "", invalid: false };
          const fee = depositPolicyUnits(rawFee), minimum = depositPolicyUnits(current.minDepositUsdt);
          if (fee === null) return { message: "", invalid: false };
          return minimum !== null && fee < minimum ? count : { field: "fee", message: `手续费要低于最低充值额 ${amountDisplay(current.minDepositUsdt)} USDT，最多六位小数`, invalid: true };
        },
        fields: [
          { key: "fee", label: "固定手续费（USDT）", inputKind: "text", current: current.feeUsdt, pattern: "^(0|[1-9]\\d{0,11})(\\.\\d{1,6})?$", patternMessage: "填不小于 0 的数，最多六位小数", showDiff: true, required: true, help: `现在 ${amountDisplay(current.feeUsdt)} USDT`,
            explain: `每笔到账扣的手续费，要低于最低充值额 ${amountDisplay(current.minDepositUsdt)} USDT。改成 0.005：每笔到账少入 0.005 USDT。显示位置：App 充值页 › USDT 链上「手续费」。` },
          { key: "confirmations", label: "链上确认数", inputKind: "number", current: String(current.confirmations), min: 15, max: 10000, step: 1, showDiff: true, required: true, help: `现在 ${current.confirmations} 次`,
            explain: "到账前要等的区块确认数，15–10000 的整数；环境下限更高时按提示调高。调大：到账更慢。显示位置：App 充值页 › USDT 链上「确认数」。" },
        ] },
      run: (reason, _value, form) => submit(current, reason, form),
    });
}

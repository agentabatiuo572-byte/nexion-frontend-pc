"use client";

/**
 * F1 全页的原操作恢复区：等级读取中、读取失败、还没建等级时也显示。
 * 三种原记录都只从本机保存的原内容拼：普通申请（ctx.f1Proposals）、门槛和奖励的修改（listF1PolicyOperations）、App 等级说明的保存（pendingF1RankHow）。
 * 查询只读。重试被明确拒绝后，人工核实才可以解除本地记录。
 */
import { usePendingReplayDeadline } from "../design-kit";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { CircleHelp, Clock3, Hourglass, RotateCcw } from "lucide-react";
import { Button, Change, Decision, Fact, Facts, KeepText, Modal, Notice, StatusTag, ListTime } from "@/app/components/rd";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { recoveryTitle } from "../recovery-panel";
import { businessStamp, businessZone } from "@/lib/admin/business-time";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { isRetryExpired, RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { rebaseFValues, useFReconfirmations } from "@/lib/admin/f-reconfirmation";
import { canSendF1Proposal, canRetryF1Proposal, f1ProposalRecovery, F1_PROPOSAL_LOOKUP_FIRST, isF1PayoutSlot } from "@/lib/admin/f1-approval";
import { canRetryF1PolicyProposal, f1ConditionLabels, formatF1ExactAmount, isF1PolicyInFlight, f1PolicyInitialForm, f1PolicyEdits, equalF1PolicyValue, originalF1Policy, listF1PolicyOperations, queryF1PolicyOperation, releaseF1PolicyProposal, type F1PolicyEditor, type F1PolicyDraft, type F1PolicyReward } from "@/lib/admin/f1-policy-change";
import { F1_BENEFIT_NAMES, isF1BenefitField, ratePct } from "@/lib/admin/f1-rank-benefit";
import { isF1RankHowInFlight, pendingF1RankHow, queryF1RankHow } from "@/lib/admin/f1-rank-how-save";
import type { FDomainAttempt } from "@/lib/admin/f2-approval";
import { f1RewardPolicyLabel } from "./f1-policy-confirm";
import { FReleaseButton } from "./f-release";
import { F1_RANK_HOW_MATCHED_PENDING_TEXT, f1QueryLine, type FQueryLine } from "./f-recovery-state";
import { SUPER_APPROVER, VRANK_APPROVER } from "./f1-shared";
import type { FViewCtx } from "./types";

type State = "unknown" | "received" | "pending" | "expired" | "settled";
type Row = { key: string; name: string; change: ReactNode; submittedAt?: number; state: State; direct?: boolean; canRetryProposal?: boolean; vrank?: boolean; actions: ReactNode };

/** 等级说明所在页签的名字，和 f1-vrank 的页签一致。 */
/** 恢复面板上的门槛名（新口径）；记进操作记录的名字仍用 f1ConditionLabels。 */
const CONDITION_NAME: Record<string, string> = { selfBuy: "自购算力点", teamGv: "团队算力点", directRefs: "一二级已购人数", legCount: "下级领导者人数", legRank: "下级领导者最低等级" };
const UNIT: Record<string, string> = { purchaseL1Rate: "%", purchaseL2Rate: "%", monthlySalaryUsdt: " USDT", selfBuy: " 点", teamGv: " 点", directRefs: " 人", legCount: " 个", legRank: "" };
const thresholdText = (field: string, raw: string | undefined) => raw === undefined || raw === "" ? "—" : raw === "NONE" ? "未设置" : `${formatF1ExactAmount(raw)}${UNIT[field] ?? ""}`;

/** 待审批写谁来批（OP-60、OP-67）：人工调整等级由有人工调级权限的管理员批，其余等级申请由另一位超级管理员批。 */
function stateTag(state: State, direct: boolean, canRetryProposal: boolean, vrank: boolean) {
  if (state === "settled") return <StatusTag tone="neutral">未执行</StatusTag>;
  if (state === "pending") return <StatusTag tone="warn" icon={Clock3} explain={`等${vrank ? `${VRANK_APPROVER}（还要有审批批准权限）` : SUPER_APPROVER}在「操作记录与审批」批准；批准前不生效。`}>待审批</StatusTag>;
  if (state === "received") return <StatusTag tone="warn" icon={CircleHelp} explain="原申请建过单，批没批准还没查到。继续查询原操作，不要重新提交。">已建单，未查到</StatusTag>;
  if (state === "expired") return <StatusTag tone="neutral" icon={Hourglass} explain={RETRY_EXPIRED_TEXT}>已过期</StatusTag>;
  return <StatusTag tone="warn" icon={CircleHelp} explain={direct
    ? "提交时没收到确定结果，可能已经保存。先查询原操作；有结论前不要换个办法重做。"
    : canRetryProposal ? "没查到原审批单，可以按原内容和理由重试。" : F1_PROPOSAL_LOOKUP_FIRST}>结果未知</StatusTag>;
}

/** 普通申请写成运营看得懂的名字和改动；配置键、原始 JSON 不上屏。 */
function ordinaryLabel(original: FDomainAttempt): { name: string; change: ReactNode } {
  const slot = original.fingerprint;
  const spec = original.spec;
  const id = slot.slice(slot.indexOf(":") + 1);
  if (slot === "f-config:F.vrank.permanent") return { name: "不降级保护", change: spec ? `改为${spec.after === "on" ? "开启" : spec.after === "off" ? "关闭" : spec.after}` : "原请求不完整，只能查询原操作" };
  if (slot === "f-config:F.prize.name") return { name: "奖品名称", change: spec ? `改为「${spec.after}」` : "原请求不完整，只能查询原操作" };
  if (slot === "f-config:F.vrank.titles") {
    let count = 0;
    try { count = Object.keys(JSON.parse(spec?.after ?? "{}") as object).length; } catch { /* 坏的原内容只显示不完整 */ }
    return { name: "各级头衔", change: spec && count ? `设置 ${count} 级头衔` : "原请求不完整，只能查询原操作" };
  }
  if (slot.startsWith("f-vrank-override:")) {
    const { direction, targetV } = spec?.command.params ?? {};
    const valid = (direction === "promote" || direction === "rollback") && typeof targetV === "string" && /^V[0-8]$/.test(targetV);
    return { name: `人工调整等级 · 用户 ${id}`, change: valid ? `${direction === "promote" ? "升级" : "降级"}到 ${targetV}` : "原请求不完整，只能查询原操作" };
  }
  if (isF1PayoutSlot(slot)) {
    const action = spec?.command.params.action;
    const clawback = spec?.command.params.usedVoucherClawback;
    const reissue = action === "reissue";
    const reverse = action === "reverse";
    const to = reissue ? "已重发" : typeof clawback === "boolean" ? `已冲正 · 已用券${clawback ? "扣回" : "不扣回"}` : "已冲正";
    return {
      name: `${reissue ? "重发奖励" : reverse ? "冲正奖励" : "处理奖励"} · 发放单 ${id}`,
      change: reissue || reverse ? <Change from={reissue ? "已冲正" : "现在的状态"} to={to} /> : "原请求不完整，只能查询原操作",
    };
  }
  if (slot.startsWith("f-vrank-bootstrap:")) return { name: "首次配置九级", change: spec ? <Change from="还没有会员等级" to="九级门槛" /> : "原请求不完整，只能查询原操作" };
  return { name: "等级设置的原申请", change: "原请求不完整，只能查询原操作" };
}

function rewardLabel(reward: F1PolicyReward | undefined, ctx: FViewCtx) {
  if (!reward) return "奖励";
  return f1RewardPolicyLabel({ id: "", type: reward.type, amountText: reward.amount, voucherId: reward.voucherId, skuId: reward.skuId, custom: reward.custom }, ctx);
}

export function F1RecoveryNotice({ ctx, onOpenPolicy, onRankHowChecked, continueOrdinary, policyLock }: { ctx: FViewCtx; onOpenPolicy: (editor: F1PolicyEditor, draft?: F1PolicyDraft) => void; onRankHowChecked: () => void; continueOrdinary: (record: FDomainAttempt) => void; policyLock: (rank: string) => string | undefined }) {
  const proposalDrafts = useFReconfirmations("F1");
  const policyDrafts = useFReconfirmations("f1-policy");
  const session = useAdminAuth((state) => state.session);
  const [retrying, setRetrying] = useState<{ original: FDomainAttempt; name: string; change: ReactNode } | null>(null);
  const [busy, setBusy] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  /** 查询原操作没成功：原因常显在这一行（OP-82、ST-57），下次查询前清掉。 */
  const [queryErrors, setQueryErrors] = useState<Record<string, FQueryLine | undefined>>({});
  const queryFailed = (key: string) => (error: unknown) => setQueryErrors(all => ({ ...all, [key]: f1QueryLine(error) }));
  usePendingReplayDeadline(retrying?.original.expiresAt);
  useSyncExternalStore(f1ProposalRecovery.subscribe, f1ProposalRecovery.getRevision, f1ProposalRecovery.getRevision);
  if (!session) return null;
  const owner = session.adminId;
  const toast = ctx.toast;
  const rows: Row[] = [];

  for (const original of ctx.f1Proposals) {
    if (proposalDrafts.some(row => row.commandKey === original.commandKey)) continue;
    const { name, change } = ordinaryLabel(original);
    const expired = isRetryExpired(original);
    const state: State = original.ticket?.status === "pending" ? "pending" : original.received ? "received" : expired ? "expired" : "unknown";
    const canRetry = canRetryF1Proposal(original);
    rows.push({
      key: original.commandKey, name, change, submittedAt: original.createdAt, state, canRetryProposal: canRetry, vrank: original.fingerprint.startsWith("f-vrank-override:"),
      actions: <>
        <Button size="sm" onClick={() => { setQueryErrors(all => ({ ...all, [original.commandKey]: undefined })); void ctx.recoverF1(original.fingerprint, "query").catch(queryFailed(original.commandKey)); }}>查询原操作</Button>
        {canRetry && <Button size="sm" onClick={() => { setRetryError(null); setRetrying({ original, name, change }); }}>按原操作重试</Button>}
        {original.replayRejection && <FReleaseButton label={name} toast={toast} onRelease={() => ctx.recoverF1(original.fingerprint, "release")} />}
      </>,
    });
  }

  let policyBroken = false;
  try {
    for (const record of listF1PolicyOperations(owner)) {
      if (isF1PolicyInFlight(record.commandKey)) continue;
      const { editor, form, values, approval } = record.original;
      const field = editor.field;
      const benefit = isF1BenefitField(field);
      const name = `${editor.row.v} · ${editor.action === "threshold" ? (benefit ? F1_BENEFIT_NAMES[field] : CONDITION_NAME[field!] ?? f1ConditionLabels[field!]) : editor.action === "reward_add" ? "添加奖励" : editor.action === "reward_remove" ? "移除奖励" : "编辑奖励"}`;
      const oldReward = editor.reward ? f1RewardPolicyLabel(editor.reward, ctx) : "奖励";
      const change: ReactNode = editor.action === "threshold" ? <Change from={thresholdText(field!, benefit && field !== "monthlySalaryUsdt" ? ratePct(editor.row[field]) : editor.row[field!])} to={thresholdText(field!, form.value?.trim())} />
        : editor.action === "reward_add" ? `添加 ${rewardLabel(values.reward, ctx)}`
          : editor.action === "reward_remove" ? `移除 ${oldReward}`
            : <Change from={oldReward} to={rewardLabel(values.reward, ctx)} />;
      const expired = record.expiresAt <= Date.now();
      const state: State = record.ticket?.status === "pending" ? "pending" : approval && record.received ? "received" : expired ? "expired" : "unknown";
      rows.push({
        key: record.commandKey, name, change, submittedAt: record.createdAt, state, direct: !approval,
        canRetryProposal: approval && canRetryF1PolicyProposal(record) && session.authorities.includes("network_f1_write"),
        actions: <>
          {record.ticket
            ? <Button size="sm" onClick={() => { setQueryErrors(all => ({ ...all, [record.commandKey]: undefined })); void queryF1PolicyOperation(owner, record.commandKey).then((result) => {
              if (result) toast(result.acknowledgement);
              if (result?.active) ctx.acceptF1PolicyOverview(result.active); else void ctx.refreshF1();
            }, queryFailed(record.commandKey)); }}>查询原操作</Button>
            : <Button size="sm" onClick={() => onOpenPolicy({ ...editor, recoveryCommandKey: record.commandKey })}>查看原操作</Button>}
          {record.replayRejection && <FReleaseButton label={name} toast={toast}
            onRelease={async () => { await releaseF1PolicyProposal(owner, record.commandKey); await ctx.refreshF1(); }} />}
        </>,
      });
    }
  } catch { policyBroken = true; }

  const ready = !ctx.f1Error && !ctx.f1Loading;
  for (const { original } of proposalDrafts) {
    const { name, change } = ordinaryLabel(original);
    const writable = ready && original.request && original.spec && canSendF1Proposal(original.spec, session.authorities)
      && !ctx.f1Proposals.some(row => row.fingerprint === original.fingerprint && row.commandKey !== original.commandKey)
      && (original.fingerprint === "f-vrank-bootstrap:current" ? ctx.vrankRows.length === 0 : ctx.vrankRows.length > 0);
    rows.push({ key: original.commandKey, name, change, submittedAt: original.createdAt, state: "settled",
      actions: writable ? <Button size="sm" onClick={() => continueOrdinary(original)}>继续修改</Button> : "请核对当前对象和操作权限",
    });
  }
  for (const { original: record } of policyDrafts) {
    try {
      const { original } = originalF1Policy(owner, record);
      const { editor } = original;
      const row = ctx.vrankRows.find(item => item.v === editor.row.v);
      const reward = editor.reward && ctx.rewards[editor.row.v]?.find(item => item.id === editor.reward!.id);
      const latest = row && (!editor.reward || reward) ? {
        ...editor, row, reward, valuation: ctx.f1RewardValuation, recoveryCommandKey: undefined, approvalRequired: false,
      } : undefined;
      const initial = (source: F1PolicyEditor) => {
        const form = f1PolicyInitialForm(source);
        if (source.field === "purchaseL1Rate" || source.field === "purchaseL2Rate") form.value = ratePct(source.row[source.field]) ?? "";
        return form;
      };
      const writable = ready && !!latest && session.authorities.includes("network_f1_write");
      const field = editor.field;
      const name = `${editor.row.v} · ${field ? isF1BenefitField(field) ? F1_BENEFIT_NAMES[field] : CONDITION_NAME[field] : "晋级奖励"}`;
      const change = field ? thresholdText(field, original.form.value) : rewardLabel(original.values.reward, ctx);
      rows.push({ key: record.commandKey, name, change, submittedAt: record.createdAt, state: "settled", direct: !original.approval,
        actions: writable && latest ? <Button size="sm" disabledReason={policyLock(editor.row.v)} onClick={() => onOpenPolicy(latest, {
          record, form: rebaseFValues(initial(editor), f1PolicyEdits(editor, original.form), initial(latest), equalF1PolicyValue),
        })}>继续修改</Button> : "请核对当前等级、奖励和操作权限",
      });
    } catch { policyBroken = true; }
  }

  const howSave = pendingF1RankHow(owner);
  if (howSave && !isF1RankHowInFlight(owner)) rows.push({
    key: howSave.commandKey, name: `App 等级说明 · ${howSave.document.status === "PUBLISHED" ? "发布" : "保存草稿"}`,
    // 1024 下这格窄：版本号和「· N 种语言」各自整段换行，不留两个字的孤行。
    change: <KeepText text={`版本号 ${howSave.document.version || "—"} · ${Object.keys(howSave.document.locales).length} 种语言`} phrases={[`版本号 ${howSave.document.version || "—"}`, `· ${Object.keys(howSave.document.locales).length} 种语言`]} />,
    submittedAt: howSave.createdAt, state: isRetryExpired(howSave) ? "expired" : "unknown", direct: true,
    actions: <Button size="sm" onClick={() => { setQueryErrors(all => ({ ...all, [howSave.commandKey]: undefined })); void queryF1RankHow(owner).then((result) => {
      if (!result.matched) setQueryErrors(all => ({ ...all, [howSave.commandKey]: { text: "和原提交对不上，保存结果仍未知；到「操作记录与审批」核对。", tone: "warn" } }));
      else if (pendingF1RankHow(owner)?.commandKey === howSave.commandKey) setQueryErrors(all => ({ ...all, [howSave.commandKey]: { text: F1_RANK_HOW_MATCHED_PENDING_TEXT, tone: "warn" } }));
      else if (!pendingF1RankHow(owner)) toast("已核对：现在的等级说明就是原提交的内容");
      onRankHowChecked();
    }, (error) => setQueryErrors(all => ({ ...all, [howSave.commandKey]: { text: `这次没读到现在的等级说明，原提交仍待核对，可以再读一次 · ${displayAdminReadError(error)}` } }))); }}>重新读取核对</Button>,
  });

  if (!rows.length && !policyBroken) return null;
  const open = rows.filter((row) => row.state !== "pending").length;
  const retry = async () => {
    if (!retrying || !canRetryF1Proposal(retrying.original)) return;
    setBusy(true); setRetryError(null);
    try { await ctx.recoverF1(retrying.original.fingerprint, "retry"); setRetrying(null); }
    catch (error) { setRetryError(displayAdminError(error)); }
    finally { setBusy(false); }
  };
  return <>
    <div className="f1-recovery-wrap"><Notice tone="warn" title={recoveryTitle(rows.filter((row) => row.state === "unknown" || row.state === "expired").length, rows.filter((row) => row.state === "pending").length, rows.filter((row) => row.state === "settled").length, 0, rows.filter((row) => row.state === "received").length) || "原操作内容不完整"}>
      {policyBroken && <p>有一条门槛或奖励的原操作内容不完整，请到「操作记录与审批」核对。</p>}
      {rows.length > 0 && <ul className="f1-recovery" aria-label="还没处理完的原操作">
        {rows.map((row) => <li key={row.key} data-recovery-state={row.state}>
          <span className="f1-recovery-name">{row.name}</span>
          <span className="f1-recovery-change">{row.change}</span>
          <span className="f1-recovery-time">{row.submittedAt !== undefined && <><ListTime value={row.submittedAt} /> 提交</>}</span>
          <span>{stateTag(row.state, !!row.direct, !!row.canRetryProposal, !!row.vrank)}</span>
          <span className="f1-recovery-actions">{row.actions}{row.state === "expired" && <span>{RETRY_EXPIRED_TEXT}</span>}</span>
          {queryErrors[row.key] && <span className="f1-recovery-line" data-tone={queryErrors[row.key]!.tone} role="alert">{queryErrors[row.key]!.text}</span>}
        </li>)}
      </ul>}
      {rows.some((row) => row.submittedAt !== undefined) && <p className="f1-recovery-zone">提交时间为{businessZone().label}</p>}
    </Notice></div>
    {retrying && <Modal title="按原操作重试" icon={RotateCcw} busy={busy} onClose={() => setRetrying(null)}
      footer={<Decision others={<Button disabled={busy} onClick={() => setRetrying(null)}>返回</Button>}
        primary={<Button variant="primary" loading={busy} disabledReason={canRetryF1Proposal(retrying.original) ? undefined : isRetryExpired(retrying.original) ? RETRY_EXPIRED_TEXT : "原操作当前无法重试。"} onClick={() => void retry()}>按原操作重试</Button>} />}>
      <div className="rd-stack">
        <Facts>
          <Fact k="原操作">{retrying.name}</Fact>
          <Fact k="改动">{retrying.change}</Fact>
          <Fact k="理由">{retrying.original.request?.reason ?? "—"}</Fact>
          <Fact k="提交时间">{businessStamp(retrying.original.createdAt)}（{businessZone().label}）</Fact>
        </Facts>
        <p>用原内容和原理由再提交一次，不能改，不会建第二张审批单。</p>
        {isRetryExpired(retrying.original) && <Notice tone="warn">{RETRY_EXPIRED_TEXT}</Notice>}
        {retryError && <Notice tone="danger" title="重试没有成功">{retryError}</Notice>}
      </div>
    </Modal>}
  </>;
}

import { acknowledgeFReconfirmation, settleFReconfirmation, type FReconfirmationLink } from "./f-reconfirmation";
import { activeRecoveryActor } from "./f-proposal-recovery";
import { fDirectReceiptConclusion } from "./f-direct-recovery";
import { A2OutcomeUncertainError, createA2CommandKey, createA2OperationProposal, fetchA2ProposalByKey, isA2OutcomeUncertainError, type A2OperationRow } from "./a2-client";
import { createPendingMutationStore, createPendingRecovery, type PendingMutationRecord } from "./pending-mutation-store";
import { fetchF1VRankOverview, writeF1VRankPolicy, type F1VRankRow } from "./f1-client";
import { isF1OutcomeUncertainError } from "./f1-stable-write";
import { explicitRejectionCode } from "./explicit-rejection";
import { isDeterministicRejection } from "./outcome-classification";
import { findHighOp } from "./high-ops-registry";
import { roleLabel } from "@/lib/nav/console-nav";
import { useAdminAuth, type AdminSession } from "@/lib/store/admin-auth";
import type { OpsVRankRewardItem, VRankRewardType } from "./platform-types";
import { fundCommandOrigin, fundCommandResult, type FundCommandOrigin, type FundCommandEvidence } from "./fund-command-investigation";
import { isOriginalCommandOrigin, queryOriginalCommand, type OriginalCommandRoute } from "./original-command-query";
import { compareDecimal, f1BenefitInputError, f1BenefitWriteValue, isF1BenefitField, type F1BenefitField } from "./f1-rank-benefit";
import { withF1ProposalLookupCopy } from "./f1-approval";

export type F1ConditionField = "selfBuy" | "teamGv" | "directRefs" | "legCount" | "legRank";
export type F1PolicyAction = "threshold" | "reward_add" | "reward_update" | "reward_remove";
export type F1PolicyForm = Record<string, string>;
export type F1PolicyReward = { type: VRankRewardType; amount?: string; voucherId?: string; skuId?: string; custom?: string };
export type F1PolicyValues = {
  rank: string; expectedRevision: string; action: F1PolicyAction;
  field?: F1ConditionField | F1BenefitField; value?: string; rewardId?: string; reward?: F1PolicyReward;
};
export type F1PolicyEditor = {
  row: F1VRankRow; action: F1PolicyAction; field?: F1ConditionField | F1BenefitField;
  reward?: OpsVRankRewardItem; valuation: string | null;
  recoveryCommandKey?: string;
  approvalRequired?: boolean;
};
type OriginalCommand = {
  editor: F1PolicyEditor; form: F1PolicyForm; values: F1PolicyValues; reason: string; operator: string;
  approval: boolean; proposal?: Parameters<typeof createA2OperationProposal>[0];
  directExpectedRevision?: string;
};

export type F1PolicyDraft = { record: F1PolicyRecord; form: F1PolicyForm };

export type F1PolicyRecord = PendingMutationRecord & FReconfirmationLink & { input: string; ticket?: A2OperationRow; received?: boolean; absent?: boolean; commandOrigin?: FundCommandOrigin };

const attempts = createPendingMutationStore<F1PolicyRecord>({
  storageKey: "nexion-admin-f1-policy-commands-v1", retainExpiredRecords: true,
  isValidRecord: (record) => typeof record.input === "string",
});
export const f1PolicyRecovery = createPendingRecovery(attempts, {
  capability: () => "receipt",
  canReplay: record => {
    const owner = Number(record.fingerprint.split(":")[0]);
    const actor = activeRecoveryActor(owner, "network_f1_read");
    if (!actor?.authorities.includes("network_f1_write") || record.received || record.ticket) return false;
    try {
      const { original } = originalF1Policy(owner, record);
      return !original.approval || !!original.proposal;
    } catch { return false; }
  },
  explicitRejectionCode,
});
export const canRetryF1PolicyProposal = (record: F1PolicyRecord) => !f1PolicyRecovery.state(record).replayBlock;

const inFlight = new Set<string>();
export const isF1PolicyInFlight = (commandKey: string) => inFlight.has(commandKey);
const MONEY = /^(0|[1-9]\d{0,11})(?:\.\d{1,6})?$/;
const DECIMAL = /^(0|[1-9]\d*)(?:\.\d+)?$/;
const ZERO = BigInt(0);
const SCALE = BigInt(1000000);

function amountUnits(value: string): bigint | null {
  if (!MONEY.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * SCALE + BigInt(fraction.padEnd(6, "0"));
}
export const formatF1ExactAmount = (value: string) => value.replace(/^\d+/, (whole) => whole.replace(/\B(?=(\d{3})+(?!\d))/g, ","));
export const isF1FundReward = (type: string | undefined) => type === "usdt" || type === "uvt";
export const f1ConditionLabels: Record<F1ConditionField, string> = {
  selfBuy: "自购算力点", teamGv: "团队算力点", directRefs: "直接邀请人数", legCount: "达标分支数", legRank: "分支最低等级",
};

export function f1PolicyInitialForm(editor: F1PolicyEditor): F1PolicyForm {
  if (editor.action === "threshold") return { value: editor.row[editor.field!] ?? "" };
  const reward = editor.reward;
  return { rtype: reward?.type ?? "uvt", amount: reward?.amountText ?? "", voucherId: reward?.voucherId ?? "", skuId: reward?.skuId ?? "", custom: reward?.custom ?? "" };
}

export function equalF1PolicyValue(left: string, right: string, key: string) {
  return left.trim() === right.trim() || (key === "value" || key === "amount") && compareDecimal(left.trim(), right.trim()) === 0;
}

function rewardValueKey(type: string) {
  return isF1FundReward(type) ? "amount" : type === "voucher" ? "voucherId" : type === "sku" ? "skuId" : "custom";
}

/** Compare the fields this command would actually write, including the selected reward type. */
export function f1PolicyHasChange(editor: F1PolicyEditor, form: F1PolicyForm) {
  const before = f1PolicyInitialForm(editor);
  if (editor.action === "threshold") return !equalF1PolicyValue(before.value, form.value ?? "", "value");
  if (editor.action !== "reward_update") return true;
  const key = rewardValueKey(form.rtype);
  return before.rtype !== form.rtype || !equalF1PolicyValue(before[key], form[key] ?? "", key);
}

export function f1PolicyEdits(editor: F1PolicyEditor, form: F1PolicyForm): Partial<F1PolicyForm> {
  if (editor.action === "threshold") return { value: form.value };
  if (editor.action === "reward_remove") return {};
  const key = rewardValueKey(form.rtype);
  return { rtype: form.rtype, [key]: form[key] };
}

/** 读不到当前金额或估值时的阻断，不是金额填错：确认框里常显（OP-126）。 */
export const F1_AMOUNT_INVALID = "金额须大于 0，整数最多 12 位，小数最多 6 位。";
export const F1_AMOUNT_UNAVAILABLE = "当前奖励精确金额不可用，请重新加载。";
export const F1_VALUATION_UNAVAILABLE = "UVT 估值价格暂不可用，无法切换资金币种。请重新加载后再试。";

/** 换币缺估值或当前精确金额读不到：独立于新金额是否合法的业务阻断，供确认框一直常显在组尾（OP-126）。 */
export function f1PolicyFundReadBlock(editor: F1PolicyEditor, form: F1PolicyForm): string | undefined {
  if (editor.action === "reward_remove" || editor.action === "threshold" || !isF1FundReward(form.rtype)) return undefined;
  if (isF1FundReward(editor.reward?.type) && amountUnits(editor.reward?.amountText ?? "") === null) return F1_AMOUNT_UNAVAILABLE;
  if (isF1FundReward(editor.reward?.type) && (amountUnits(editor.reward?.amountText ?? "") ?? ZERO) > ZERO && editor.reward!.type !== form.rtype
    && (!editor.valuation || !DECIMAL.test(editor.valuation) || !/[1-9]/.test(editor.valuation))) return F1_VALUATION_UNAVAILABLE;
  return undefined;
}

export function f1PolicyInputError(editor: F1PolicyEditor, form: F1PolicyForm, voucherOptions: string[], skuOptions: string[]): string | undefined {
  if (!editor.row.policyRevision || !/^[0-9a-f]{64}$/.test(editor.row.policyRevision)) return "当前等级版本不可用，请关闭弹窗并重新加载。";
  if (editor.action === "reward_remove") return undefined;
  if (editor.action === "threshold") {
    const value = form.value?.trim() ?? "";
    if (isF1BenefitField(editor.field)) {
      const field = editor.field;
      if (field === "monthlySalaryUsdt" && !/^V[2-8]$/.test(editor.row.v)) return "V2 起才有月薪。";
      const error = f1BenefitInputError(field, value);
      if (error) return error;
      const direction = compareDecimal(f1BenefitWriteValue(field, value), editor.row[field] ?? "");
      if (direction === undefined) return "当前等级权益读不到，请重新加载。";
      if (direction === 0) return "新值和现在一样，改了才能保存。";
      return undefined;
    }
    if (editor.field === "legRank") {
      if (value !== "NONE" && (!/^V[0-8]$/.test(value) || Number(value.slice(1)) >= Number(editor.row.v.slice(1)))) return "下级领导者最低等级须低于当前等级。";
    } else {
      const max = editor.field === "selfBuy" || editor.field === "teamGv" ? BigInt("9007199254740991") : BigInt("2147483647");
      if (!/^(0|[1-9]\d*)$/.test(value)) return "请填不小于 0 的整数。";
      if (BigInt(value) > max) return `这个数太大，存不下；最多填 ${max.toLocaleString("en-US")}。`;
    }
    return undefined;
  }
  if (!["usdt", "uvt", "voucher", "sku", "custom"].includes(form.rtype)) return "请选择奖励类型。";
  if (isF1FundReward(form.rtype)) {
    const amount = amountUnits(form.amount?.trim() ?? "");
    if (amount === null || amount <= ZERO) return F1_AMOUNT_INVALID;
    const readBlock = f1PolicyFundReadBlock(editor, form);
    if (readBlock) return readBlock;
  }
  if (form.rtype === "voucher" && !voucherOptions.includes(form.voucherId)) return "当前代金券不可用，请重新选择。";
  if (form.rtype === "sku" && !skuOptions.includes(form.skuId)) return "当前商品不可用，请重新选择。";
  if (form.rtype === "custom" && !form.custom?.trim()) return "请填写自定义奖励内容。";
  return undefined;
}

/** Mirrors the server's direction only; proposal and checker both re-evaluate authoritative B1 facts. */
export function f1PolicyNeedsApproval(editor: F1PolicyEditor, form: F1PolicyForm): boolean {
  if (editor.action === "reward_remove") return false;
  if (editor.approvalRequired) return true;
  if (editor.action === "threshold") {
    const field = editor.field!, oldValue = editor.row[field] ?? "", proposed = form.value?.trim() ?? "";
    if (isF1BenefitField(field)) return compareDecimal(f1BenefitWriteValue(field, proposed), oldValue) === 1;
    if (field !== "legCount" && field !== "legRank") {
      return /^\d+$/.test(proposed) && /^\d+$/.test(oldValue) && BigInt(proposed) < BigInt(oldValue);
    }
    const oldCount = BigInt(editor.row.legCount ?? "0");
    const newCount = field === "legCount" && /^\d+$/.test(proposed) ? BigInt(proposed) : oldCount;
    if (oldCount === ZERO) return false;
    if (newCount === ZERO) return true;
    const oldRank = editor.row.legRank ?? "NONE", newRank = field === "legRank" ? proposed : oldRank;
    if (!/^V[0-8]$/.test(newRank)) return false;
    return !/^V[0-8]$/.test(oldRank) || newCount < oldCount || Number(newRank.slice(1)) < Number(oldRank.slice(1));
  }
  if (!isF1FundReward(form.rtype)) return false;
  if (!isF1FundReward(editor.reward?.type)) return true;
  const before = amountUnits(editor.reward?.amountText ?? ""), after = amountUnits(form.amount?.trim() ?? "");
  if (before === null || after === null) return false;
  if (before === ZERO) return true;
  if (editor.reward!.type === form.rtype) return after > before;
  const price = editor.valuation;
  if (!price || !DECIMAL.test(price)) return false;
  const [whole, fraction = ""] = price.split(".");
  const coefficient = BigInt(whole + fraction), rateScale = BigInt(10) ** BigInt(fraction.length);
  const oldUsdt = before * (editor.reward!.type === "uvt" ? coefficient : rateScale);
  const newUsdt = after * (form.rtype === "uvt" ? coefficient : rateScale);
  return newUsdt > oldUsdt;
}

function slot(owner: number, editor: F1PolicyEditor) {
  return `${owner}:F1:${editor.row.v}:${editor.action}:${editor.field ?? editor.reward?.id ?? "new"}`;
}
function f1PolicyRoute(values: F1PolicyValues): OriginalCommandRoute {
  const base = `/api/admin/teams/ranks/${encodeURIComponent(values.rank)}`;
  return { originalMethod: values.action === "threshold" ? "PATCH" : values.action === "reward_add" ? "POST" : values.action === "reward_remove" ? "DELETE" : "PUT",
    originalPath: values.action === "threshold" ? `${base}/thresholds/${encodeURIComponent(values.field!)}` : `${base}/rewards${values.action === "reward_add" ? "" : `/${encodeURIComponent(values.rewardId!)}`}`,
    readAuthority: "network_f1_read" };
}
export function originalF1Policy(owner: number, record: F1PolicyRecord) {
  const original = JSON.parse(record.input) as OriginalCommand;
  if (!original.editor || slot(owner, original.editor) !== record.fingerprint || typeof original.reason !== "string"
    || !original.form || !original.values || typeof original.approval !== "boolean" || typeof original.operator !== "string"
    || original.values.rank !== original.editor.row.v || original.values.action !== original.editor.action
    || original.values.field !== original.editor.field || original.values.rewardId !== original.editor.reward?.id
    || original.directExpectedRevision !== undefined && (original.directExpectedRevision !== original.values.expectedRevision || !/^[0-9a-f]{64}$/.test(original.directExpectedRevision))
    || original.approval && !original.proposal
    || !original.approval && (!isOriginalCommandOrigin(record.commandOrigin, f1PolicyRoute(original.values))
      || record.commandOrigin && record.commandOrigin.originalAdminId !== String(owner))) throw new Error("原操作内容不完整，请到操作记录核对后处理。");
  return { ...record, original };
}
export function listF1PolicyOperations(owner: number) {
  return attempts.list().filter(record => record.fingerprint.startsWith(`${owner}:F1:`)).map(record => originalF1Policy(owner, record));
}
export function pendingF1Policy(owner: number, editor: F1PolicyEditor) {
  const record = attempts.list().find((item) => !item.ticket && item.fingerprint === slot(owner, editor));
  return record ? originalF1Policy(owner, record) : undefined;
}
export function pendingF1Removals(owner: number, rank: string) {
  return attempts.list().filter((record) => record.fingerprint.startsWith(`${owner}:F1:${rank}:reward_remove:`))
    .map((record) => {
      const original = originalF1Policy(owner, record);
      if (!original.original.values.rewardId || original.original.approval) throw new Error("原移除操作内容不完整，请到操作记录核对。");
      return original;
    });
}
export async function submitF1Policy(
  session: AdminSession, editor: F1PolicyEditor, form: F1PolicyForm, reason: string,
  mode: "submit" | "lookup" | "retry-original" = "submit",
  continuedFrom?: string,
) {
  const fingerprint = slot(session.adminId, editor);
  const auth = useAdminAuth.getState();
  if (!auth.isAuthenticated || auth.logoutPending || auth.session?.adminId !== session.adminId) throw new Error("ADMIN_PERMISSION_DENIED");
  if (mode !== "lookup" && !auth.session.authorities.includes("network_f1_write")) throw new Error("ADMIN_PERMISSION_DENIED");
  const records = listF1PolicyOperations(session.adminId).filter(item => item.fingerprint === fingerprint);
  let previous = editor.recoveryCommandKey ? records.find(item => item.commandKey === editor.recoveryCommandKey) : records.find(item => !item.ticket) ?? records[0];
  if (mode !== "submit" && !previous) throw new Error("原操作已处理，请关闭弹窗并刷新后再操作。");
  const unresolved = listF1PolicyOperations(session.adminId).find(item => !item.ticket && item.original.values.rank === editor.row.v);
  if (mode === "submit" && unresolved) {
    const copy = "这一级有结果未知的原操作，请先查询原操作。";
    const error = new A2OutcomeUncertainError(copy, unresolved.commandKey);
    throw unresolved.original.approval ? withF1ProposalLookupCopy(error, copy) : error;
  }
  if (previous?.ticket && mode === "submit" && f1PolicyNeedsApproval(editor, form)) {
    const copy = "这一级已有待审批申请，请先核对原申请。";
    throw withF1ProposalLookupCopy(new A2OutcomeUncertainError(copy, previous.commandKey), copy);
  }
  if (previous && !previous.ticket && mode === "submit") throw new A2OutcomeUncertainError("原操作结果未知，请按原内容核对。", previous.commandKey);
  if (mode === "submit" && previous?.ticket) previous = undefined;
  let original = previous?.original;
  const key = previous?.commandKey ?? createA2CommandKey("f1-rank-policy");
  if (!original) {
    const reward: F1PolicyReward = {
      type: form.rtype as VRankRewardType,
      ...(isF1FundReward(form.rtype) ? { amount: form.amount.trim() } : {}),
      ...(form.rtype === "voucher" ? { voucherId: form.voucherId } : {}),
      ...(form.rtype === "sku" ? { skuId: form.skuId } : {}),
      ...(form.rtype === "custom" ? { custom: form.custom.trim() } : {}),
    };
    const benefit = editor.action === "threshold" && isF1BenefitField(editor.field) ? editor.field : undefined;
    if (benefit) {
      const error = f1PolicyInputError(editor, form, [], []);
      if (error) throw new Error(error);
    }
    const values: F1PolicyValues = {
      rank: editor.row.v, expectedRevision: editor.row.policyRevision!, action: editor.action,
      ...(editor.action === "threshold" ? { field: editor.field, value: benefit ? f1BenefitWriteValue(benefit, form.value) : form.value.trim() } : {}),
      ...(editor.reward ? { rewardId: editor.reward.id } : {}),
      ...(editor.action === "reward_add" || editor.action === "reward_update" ? { reward } : {}),
    };
    const approval = f1PolicyNeedsApproval(editor, form), operator = session.operator || session.username;
    original = { editor, form, values, reason, operator, approval, ...(approval ? {} : { directExpectedRevision: values.expectedRevision }) };
    if (approval) {
      const definition = findHighOp("f1_rank_policy_change")!;
      original.proposal = {
        action: definition.action, obj: values.rank, beforeValue: "—", afterValue: "—", operator,
        operatorRole: roleLabel(session.role), type: "fund", amplifies: true, sos: false,
        roleGate: "超管", reason, sourceDomain: "F1", command: definition.buildCommand({ values }),
        target: definition.buildTarget({ rank: values.rank }),
      };
    }
    const route = !approval ? f1PolicyRoute(values) : undefined;
    attempts.remember(fingerprint, key, { input: JSON.stringify(original), continuedFrom,
      ...(route ? { commandOrigin: fundCommandOrigin(route.originalMethod, route.originalPath, route.readAuthority) } : {}) });
    if (!attempts.isDurablyStored(fingerprint, key)) {
      attempts.forget(fingerprint, key);
      throw new Error("浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");
    }
  }
  const record = () => attempts.list().find(item => item.commandKey === key)!;
  let posting = false;
  let readingProposal = false;
  let acknowledgement: string;
  if (mode === "submit") inFlight.add(key);
  try {
    if (original.approval) {
      const check = (ticket: A2OperationRow) => {
        if (!ticket.mine || ticket.obj !== original.values.rank || ticket.operationCode !== "f1_rank_policy_change") {
          throw new A2OutcomeUncertainError("原审批单对象或操作不符，请到操作记录核对。", key);
        }
      };
      if (mode !== "lookup" && !previous?.received && !previous?.ticket) {
        if (!attempts.isDurablyStored(fingerprint, key)) throw new Error("F1_PROPOSAL_ORIGINAL_INCOMPLETE");
        posting = true;
        const send = (record: F1PolicyRecord) => createA2OperationProposal(originalF1Policy(session.adminId, record).original.proposal!, record.commandKey, "proposal");
        const receipt = previous ? await f1PolicyRecovery.replay(previous, send) : await send(record());
        posting = false;
        attempts.remember(fingerprint, key, { ...record(), received: true, absent: false });
        check(receipt);
      }
      const query = await f1PolicyRecovery.query(record(), async saved => {
        readingProposal = true;
        const ticket = await fetchA2ProposalByKey(saved.commandKey, true, "f");
        readingProposal = false;
        if (!activeRecoveryActor(session.adminId, "network_f1_read")) throw new Error("ADMIN_PERMISSION_DENIED");
        if (!ticket && (saved.received || saved.ticket)) throw new A2OutcomeUncertainError("原申请建过单，批没批准还没查到，请继续查询。", key);
        if (ticket) check(ticket);
        return { ticket, conclusion: !ticket ? "not-found" as const : ticket.status === "pending" ? "unknown" as const
          : ticket.status === "approved" ? "succeeded" as const : ticket.status === "rejected" ? "rejected" as const : "not-executed" as const };
      });
      readingProposal = false;
      if (!query) throw new Error("PENDING_QUERY_UNAVAILABLE");
      if (!query.ticket) return null;
      const { ticket } = query;
      if (ticket.status === "pending") {
        attempts.remember(fingerprint, key, { ...record(), ticket, received: true, absent: false });
        acknowledgeFReconfirmation(record());
      }
      else settleFReconfirmation(f1PolicyRecovery, record(), query.conclusion, "f1-policy");
      const restoreDraft = query.conclusion === "rejected" || query.conclusion === "not-executed";
      const status = { pending: " · 等另一位超级管理员批准，当前配置未变", approved: " · 已批准", rejected: " · 已驳回", withdrawn: " · 已撤回", expired: " · 已过期" };
      acknowledgement = `审批单 ${ticket.id}${status[ticket.status]}`;
      return { active: await fetchF1VRankOverview().catch(() => null), resolved: true, acknowledgement, restoreDraft, pendingTicketId: ticket.status === "pending" ? ticket.id : undefined };

    } else {
      if (!previous?.received) {
        // Reading current configuration cannot establish an unknown command's outcome.
        if (mode === "lookup") {
          const result = await queryF1PolicyCommand(session.adminId, previous!);
          if (result.conclusion === "not-found") return null;
          const restoreDraft = result.conclusion === "not-executed" || result.conclusion === "rejected";
          return { active: await fetchF1VRankOverview().catch(() => null), resolved: result.settled, restoreDraft,
            acknowledgement: restoreDraft ? "已确认原操作未执行。请核对最新数据后重新确认。"
              : result.settled ? "原操作已执行，记录已解除，不要再做一次。"
                : "还没有原操作的确定结果，请保留原操作继续核对。" };

        }
        if (previous && previous.expiresAt <= Date.now()) throw new A2OutcomeUncertainError("原操作已过期，请到操作记录核对，勿重复提交。", key);
        if (!attempts.isDurablyStored(fingerprint, key)) throw new A2OutcomeUncertainError("原操作未能持久保存，当前不能重发。", key);
        posting = true;
        // Older saved values include the proposal revision, but their direct body never sent it.
        const send = (saved: F1PolicyRecord) => {
          const { original } = originalF1Policy(session.adminId, saved);
          return writeF1VRankPolicy(original.values, original.reason, original.operator, saved.commandKey, original.directExpectedRevision);
        };
        if (previous) await f1PolicyRecovery.replay(previous, send);
        else await send(record());
        posting = false;
        attempts.remember(fingerprint, key, { ...record(), received: true });
      }
      // A saved successful receipt settles the command even after its retry window.
      const saved = record();
      f1PolicyRecovery.settleAcknowledged(saved);
      acknowledgeFReconfirmation(saved);
      acknowledgement = original.editor.action === "threshold" ? isF1BenefitField(original.editor.field) ? "等级权益已更新，立即生效" : "晋升条件已更新，下一轮评估使用新值" : original.editor.action === "reward_remove" ? "奖励已移除，历史发放记录保留" : "奖励模板已更新，后续发放使用新值";
    }
  } catch (error) {
    const failure = error as { status?: number; httpStatus?: number; apiCode?: number; backendMessage?: string };
    // A lookup transport failure says nothing about the original submission. A missing
    // known ticket or a ticket mismatch is still an unresolved outcome after a read.
    if (mode === "lookup" && readingProposal && failure?.backendMessage !== "OPERATION_RESULT_UNKNOWN"
        && failure?.backendMessage !== "A2_MAKER_ID_UNVERIFIED") throw error;
    const saved = record();
    const rejected = posting && !previous && !isA2OutcomeUncertainError(error) && !isF1OutcomeUncertainError(error)
      && !failure.backendMessage?.startsWith("IDEMPOTENCY_")
      && isDeterministicRejection(failure.httpStatus ?? failure.status ?? 0, failure.apiCode);
    if (rejected) attempts.forget(fingerprint, key);
    else if (saved) {
      const uncertain = isA2OutcomeUncertainError(error) ? error
        : new A2OutcomeUncertainError(error instanceof Error ? error.message : "原操作结果未知，请查询原操作。", key);
      if (original.approval) throw withF1ProposalLookupCopy(uncertain,
        saved.received || saved.ticket ? "原申请已建单，当前结果还没读到，请继续查询。" : undefined);
      throw uncertain;
    }
    throw error;
  } finally {
    if (mode === "submit") inFlight.delete(key);
  }
  // The command's known result is independent of this subsequent read.
  const active = await fetchF1VRankOverview().catch(() => null);
  return { active, resolved: true, acknowledgement };
}

export async function queryF1PolicyCommand(owner: number, record: F1PolicyRecord, evidence?: FundCommandEvidence) {
  const scopes = { threshold: "F1_VRANK_THRESHOLD_UPDATE", reward_add: "F1_VRANK_REWARD_ADD",
    reward_update: "F1_VRANK_REWARD_UPDATE", reward_remove: "F1_VRANK_REWARD_REMOVE" };
  const result = await f1PolicyRecovery.query(record, async saved => {
    const original = originalF1Policy(owner, saved);
    if (original.original.approval) throw new Error("INVESTIGATION_SCOPE_UNSUPPORTED");
    if (!activeRecoveryActor(owner, "network_f1_read")) throw new Error("ADMIN_PERMISSION_DENIED");
    const receipt = await queryOriginalCommand(original, f1PolicyRoute(original.original.values), String(owner), evidence);
    const state = fundCommandResult(receipt);
    const conclusion = state === "SUCCEEDED" ? "succeeded" : state === "REJECTED" ? "rejected"
      : state === "NOT_EXECUTED" ? "not-executed" : evidence || receipt
        ? "unknown" : await fDirectReceiptConclusion(scopes[original.original.values.action], saved.commandKey, owner);
    return { receipt, conclusion };
  });
  if (!result) throw new Error("PENDING_QUERY_UNAVAILABLE");
  return { ...result, settled: settleFReconfirmation(f1PolicyRecovery, record, result.conclusion, "f1-policy") };
}

/** Refresh saved pending approvals without treating a failed read as a pending verdict. */
export async function queryF1PolicyOperation(owner: number, commandKey: string) {
  const saved = listF1PolicyOperations(owner).find(item => item.commandKey === commandKey);
  if (!saved) return null;
  const current = useAdminAuth.getState().session;
  if (current?.adminId !== owner) throw new Error("ADMIN_PERMISSION_DENIED");
  return submitF1Policy(current, { ...saved.original.editor, recoveryCommandKey: commandKey }, {}, "", "lookup");
}

export async function releaseF1PolicyProposal(owner: number, commandKey: string) {
  const saved = listF1PolicyOperations(owner).find(item => item.commandKey === commandKey);
  if (!saved || !activeRecoveryActor(owner, "network_f1_read") || !f1PolicyRecovery.releaseRejectedReplay(saved)) {
    throw new Error("PENDING_RELEASE_BLOCKED");
  }
}

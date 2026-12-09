"use client";

/**
 * F2 好友奖励政策：好友购买奖励的币种拆分和好友设备收益奖励是一组，一起提交审批、一起生效。
 * 草稿的编辑底稿随确认保留，直到显式读回成功。
 */
import { F_APPROVAL_PERMISSION_NAMES, fApprovalPermissionText } from "@/lib/admin/f-approval-names";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Clock3, HandCoins, ShoppingCart, Smartphone } from "lucide-react";
import { BlockState, Button, ConflictBar, DiffList, Explain, Field, Notice, NumberInput, Panel, RatioBar, Segments, StatusTag, type DiffRow } from "@/app/components/rd";
import type { FDomainAttempt } from "@/lib/admin/f2-approval";
import { directReferralAmplifies, directReferralDraftOf, directReferralHasChanges, directReferralSplitIssue, directReferralSummary, directReferralVersionMatches, F2DirectPolicyReadRequired, rebaseDirectReferralDraft, validateDirectReferralUpdate, type DirectReferralPolicy, type DirectReferralUpdate } from "@/lib/admin/direct-referral-policy";
import { compareDecimal } from "@/lib/admin/f1-rank-benefit";
import { f4Decimal } from "@/lib/admin/f4-money";
import { Fact, Facts, f2Ranked, f2StaleTitle, num, rangeText, type F2Confirm } from "./f2-shared";
import { ADMIN_ERROR_MESSAGES } from "@/lib/admin/error-messages";
import { ConfirmReadConflict } from "@/lib/admin/h-conflict-review";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { canAccessResolvedPath, resolveVisibleDomains } from "@/lib/nav/console-nav";
import { stamp } from "./f2-shared";
import type { FViewCtx } from "./types";
import { permName } from "@/lib/admin/rbac-labels";
import "./f2-direct-policy.css";

const pct = (value: number) => Number.isFinite(value) ? `${num(value)}%` : "未填";
const onOff = (on: boolean, off = "停用") => on ? "启用" : off;

/** 影响句按改后的开关、比例和改动方向写（B83）：只写这次改了的那一组，设备二级为 0 时写明只发一级。 */
function impactOf(before: DirectReferralPolicy, after: DirectReferralUpdate, splitChanged: boolean) {
  const parts: string[] = [];
  if (splitChanged) {
    const share = `USDT ${pct(after.purchaseSplit.usdtSharePct)}、UVT ${pct(100 - after.purchaseSplit.usdtSharePct)}`;
    parts.push(!after.purchaseSplit.enabled ? "之后的购买里第 1 层好友购买奖励改回全额发 USDT，另按旧系数加发 UVT"
      : before.purchaseSplit.enabled ? `之后的购买里第 1 层好友购买奖励改按 ${share} 拆` : `之后的购买里第 1 层好友购买奖励按 ${share} 拆，不再另加旧 UVT`);
  }
  const was = before.deviceEarning, now = after.deviceEarning;
  if (JSON.stringify(was) !== JSON.stringify(now)) {
    const level2 = now.level2RatePct === undefined ? "" : Number(now.level2RatePct) > 0 ? `、二级 ${num(now.level2RatePct)}%` : "，二级为 0 不发";
    parts.push(!now.enabled ? (was.enabled ? "之后的设备收益不再给好友发奖励" : "好友设备收益奖励仍是停用，改的设置启用后才用上")
      : `之后的设备收益按一级 ${pct(now.totalRatePct)}${level2}给好友发`);
  }
  return parts.join("；");
}

export function F2DirectPolicy({ ctx, openConfirm, continuation }: { ctx: FViewCtx; openConfirm: (spec: F2Confirm | null) => void; continuation?: { original: FDomainAttempt; value: DirectReferralUpdate } }) {
  const policy = ctx.f2DirectPolicy;
  const [baseline, setBaseline] = useState(policy);
  const [draft, setDraft] = useState<DirectReferralUpdate | null>(() => continuation?.value ?? (policy ? directReferralDraftOf(policy) : null));
  const [conflict, setConflict] = useState<F2DirectPolicyReadRequired>();
  const [previous, setPrevious] = useState<DirectReferralPolicy>();
  const level2Now = policy?.deviceEarning.level2RatePct;
  const hasLevel2 = level2Now !== undefined;
  const level2 = draft?.deviceEarning.level2RatePct;
  const ranked = f2Ranked(ctx);
  const range = ranked ? ctx.f2RankPurchaseRange : undefined;
  const canOpenF1 = useAdminAuth((state) => !!state.session && canAccessResolvedPath(resolveVisibleDomains(state.session), "/network/v-rank"));
  const submitted = !!ctx.f2PendingFor("f-direct-referral-policy");
  useEffect(() => {
    if (ctx.f2DirectPolicyDenied) {
      setBaseline(null);
      setDraft(null);
      setPrevious(undefined);
      setConflict(undefined);
    } else if (!draft && policy) {
      setBaseline(policy);
      setDraft(directReferralDraftOf(policy));
    }
  }, [ctx.f2DirectPolicyDenied, draft, policy]);
  const allowed = ctx.can("network_f2_royalty_rate");
  const canPropose = ctx.can("platform_a2_proposal_create") || ctx.can("platform_a2_write");
  const busy = ctx.f2DirectPolicyLoading || ctx.f2Loading;
  const stale = !!draft && !!policy && (!directReferralVersionMatches(policy, draft)
    || (ctx.f2SevenLayerRevision !== null && ctx.f2SevenLayerRevision !== policy.sevenLayerRevision));
  const invalid = draft && policy ? validateDirectReferralUpdate(draft) || directReferralSplitIssue(policy, draft) : null;
  const changed = !!draft && !!policy && directReferralHasChanges(policy, draft);
  const disabled = !!ctx.f2WriteBlocked("f-direct-referral-policy") || !allowed || !canPropose || busy || !!ctx.f2DirectPolicyError
    || !policy || !draft || !baseline || !!conflict || stale || !policy.sevenLayerEnabled;
  const reset = async () => {
    const latest = await ctx.refreshF2();
    if (!latest) return;
    setBaseline(latest);
    setDraft(directReferralDraftOf(latest));
    setPrevious(undefined);
    setConflict(undefined);
  };
  const readLatest = async (opened: DirectReferralPolicy, value: DirectReferralUpdate, code?: F2DirectPolicyReadRequired["conflict"]) => {
    const owner = useAdminAuth.getState().session?.adminId;
    const latest = await ctx.refreshF2();
    if (!latest || owner === undefined || useAdminAuth.getState().session?.adminId !== owner
      || (code === "DIRECT_REFERRAL_VERSION_CONFLICT" && latest.policyVersion <= value.expectedVersion)
      || (code === "SEVEN_LAYER_REVISION_CONFLICT" && latest.sevenLayerRevision <= value.expectedSevenLayerRevision)) {
      throw new Error("DIRECT_REFERRAL_POLICY_INVALID");
    }
    const merged = rebaseDirectReferralDraft(opened, value, latest);
    if (!merged) throw new Error("DIRECT_REFERRAL_POLICY_INVALID");
    setPrevious(opened);
    setBaseline(latest);
    setDraft(merged);
    setConflict(undefined);
  };
  const ref = policy?.sevenLayerReference;
  const rows = (before: DirectReferralPolicy, after: DirectReferralUpdate | DirectReferralPolicy): DiffRow[] => {
    const l2 = (value?: string) => value === undefined ? "—" : `${num(f4Decimal(value) ?? value)}%`;
    return [
      { key: "split", label: "好友购买奖励 · 币种拆分", before: onOff(before.purchaseSplit.enabled), after: onOff(after.purchaseSplit.enabled),
        note: before.purchaseSplit.enabled && !after.purchaseSplit.enabled ? `关闭后好友购买奖励改回全额发 USDT，另按旧系数加发 UVT；USDT 占比增加 ${100 - before.purchaseSplit.usdtSharePct} 个百分点。` : undefined },
      { key: "splitUsdt", label: "好友购买奖励 · USDT / UVT", before: `${pct(before.purchaseSplit.usdtSharePct)} / ${pct(100 - before.purchaseSplit.usdtSharePct)}`, after: `${pct(after.purchaseSplit.usdtSharePct)} / ${pct(100 - after.purchaseSplit.usdtSharePct)}` },
      { key: "device", label: "好友设备收益奖励", before: onOff(before.deviceEarning.enabled), after: onOff(after.deviceEarning.enabled) },
      { key: "deviceTotal", label: hasLevel2 ? "好友设备收益奖励 · 一级比例" : "好友设备收益奖励 · 总比例", before: pct(before.deviceEarning.totalRatePct), after: pct(after.deviceEarning.totalRatePct) },
      ...(before.deviceEarning.level2RatePct !== undefined || after.deviceEarning.level2RatePct !== undefined
        ? [{ key: "deviceL2", label: "好友设备收益奖励 · 二级比例", before: l2(before.deviceEarning.level2RatePct), after: l2(after.deviceEarning.level2RatePct) }] : []),
      { key: "deviceUsdt", label: "好友设备收益奖励 · USDT / UVT", before: `${pct(before.deviceEarning.usdtSharePct)} / ${pct(100 - before.deviceEarning.usdtSharePct)}`, after: `${pct(after.deviceEarning.usdtSharePct)} / ${pct(100 - after.deviceEarning.usdtSharePct)}` },
      { key: "deviceCool", label: "好友设备收益奖励 · 冷却", before: `${before.deviceEarning.coolingDays} 天`, after: `${after.deviceEarning.coolingDays} 天` },
    ];
  };
  const changes = baseline && previous ? [
    ...rows(previous, baseline),
    { key: "purchaseCooling", label: "购买冷却", before: num(previous.sevenLayerReference.coolingDays), after: num(baseline.sevenLayerReference.coolingDays) },
    { key: "legacyNex", label: "第 1 层另发 UVT", before: num(previous.sevenLayerReference.legacyNexPerUsd), after: num(baseline.sevenLayerReference.legacyNexPerUsd) },
    { key: "baseRate", label: "第 1 层比例", before: num(previous.sevenLayerReference.baseRatePct), after: num(baseline.sevenLayerReference.baseRatePct) },
    { key: "policyVersion", label: "好友奖励政策版本", before: String(previous.policyVersion), after: String(baseline.policyVersion) },
    { key: "sevenLayerRevision", label: "团队购买奖励规则版本", before: String(previous.sevenLayerRevision), after: String(baseline.sevenLayerRevision) },
  ].filter(row => row.before !== row.after) : [];
  const buildConfirm = (policy: DirectReferralPolicy, value: DirectReferralUpdate, baseline: DirectReferralPolicy): F2Confirm => {
    const reference = policy.sevenLayerReference, l2After = value.deviceEarning.level2RatePct;
    const l2Before = policy.deviceEarning.level2RatePct;
    const level2Changed = l2Before !== undefined && l2After !== undefined && compareDecimal(f4Decimal(l2After) ?? "", l2Before) !== 0;
    const splitChanged = JSON.stringify(value.purchaseSplit) !== JSON.stringify(policy.purchaseSplit);
    const amplify = directReferralAmplifies(policy, value);
    const facts = (range: FViewCtx["f2RankPurchaseRange"]) => <Facts>
      <Fact k="谁来批">另一位超级管理员</Fact>
      <Fact k="需有权限">{fApprovalPermissionText(F_APPROVAL_PERMISSION_NAMES.network_f2_royalty_rate)}</Fact>
      <Fact k="购买冷却">{reference.coolingDays === null ? "未配置" : `${reference.coolingDays} 天`}</Fact>
      <Fact k="第 1 层另发 UVT">{reference.legacyNexPerUsd === null ? "未配置" : `${num(reference.legacyNexPerUsd)} UVT / 1 USDT`}</Fact>
      {ranked ? <Fact k="好友购买奖励比例">{range ? `一级 ${rangeText(range.l1.min, range.l1.max)}、二级 ${rangeText(range.l2.min, range.l2.max)}，按受益人等级` : "按受益人等级"}</Fact>
        : <Fact k="第 1 层比例">{reference.baseRatePct === null ? "未配置" : `${num(reference.baseRatePct)}%`}</Fact>}
    </Facts>;
    const spec: F2Confirm = {
      draft: continuation?.original,
      slot: "f-direct-referral-policy",
      action: "好友奖励设置整组调整", title: "提交好友奖励政策", briefKind: "config", amplify, icon: "sliders", dialogClassName: "f2-confirm",
      effect: <StatusTag tone="progress" filled icon={Clock3} explain="另一位超级管理员在「操作记录与审批」批准后生效；好友购买奖励和设备收益奖励一起提交、一起生效，批准前按原政策执行。">批准后生效</StatusTag>,
      facts: facts(null),
      rankReview: ranked ? range => ({ facts: facts(range) }) : undefined,
      content: <div className="rd-stack">
        <DiffList rows={rows(policy, value)} restTitle="其余设置" />
        {level2Changed && <p className="f2-diff-note">{!(Number(l2After) > 0) ? "改后二级为 0：好友的好友的设备收益不另发奖励。" : value.deviceEarning.enabled ? `改后：好友的好友的设备每产生 100 USDT 收益，平台另给 ${l2After} USDT 等值，拆法和一级一样。` : `好友设备收益奖励${policy.deviceEarning.enabled ? "改后停用" : "仍停用"}，停用期间二级不发；启用后按 ${l2After}% 发。`}</p>}
      </div>,
      statedBrief: { impact: `另一位超级管理员批准后，${impactOf(policy, value, splitChanged)}；批准前按原政策执行，已经算好的不变。`, check: amplify ? "提交时和批准时各查一次兑付覆盖率，低于红线不能提交、批准时也不会执行；提交前重读政策，已被别人改过就不提交。" : "提交前重读一次政策，已被别人改过就不提交；批准时再核对一次。" },
      detail: `修改前：${directReferralSummary(policy)}。修改后：${directReferralSummary(value)}。（政策版本 ${policy.policyVersion}）`,
      coverageCheck: "提交时和批准时各查一次兑付覆盖率，低于红线不能提交、批准时也不会执行。", coverageLead: "这次修改会让平台多付好友奖励",
      submit: async (reason) => {
        try {
          const latest = await ctx.updateF2DirectPolicy(value, reason, amplify);
          if (latest) {
            openConfirm(buildConfirm(latest, value, baseline));
            throw new ConfirmReadConflict(undefined, "资金流出方向已变化，按最新情况核对后再确认。", false, true);
          }
        }
        catch (error) {
          if (!(error instanceof F2DirectPolicyReadRequired)) throw error;
          setConflict(error);
          openConfirm({ ...spec, conflictReview: <ConflictBar message={error.message} onRead={async () => {
            await readLatest(baseline, value, error.conflict);
            openConfirm(null);
          }} /> });
          throw error;
        }
      },
    };
    return spec;
  };
  const submit = () => {
    if (disabled || !draft || !policy || !baseline || invalid || !changed) return;
    openConfirm(buildConfirm(policy, structuredClone(draft), baseline));
  };
  const setRule = <K extends "purchaseSplit" | "deviceEarning">(key: K, patch: Partial<DirectReferralUpdate[K]>) => draft && setDraft({ ...draft, [key]: { ...draft[key], ...patch } });
  const numberOf = (raw: string) => raw === "" ? NaN : Number(raw);
  const lock = disabled || submitted;
  const lockReason = ctx.f2WriteBlocked("f-direct-referral-policy") ?? (!allowed ? `你只能查看；修改好友奖励政策需要「${permName("network_f2_royalty_rate")}」权限`
    : !canPropose ? ADMIN_ERROR_MESSAGES.ADMIN_PERMISSION_DENIED : busy ? "正在加载" : ctx.f2DirectPolicyError ? "政策没读到，先刷新" : !policy?.sevenLayerEnabled ? "整体结算启用后才能改"
      : (stale || conflict) ? ADMIN_ERROR_MESSAGES.DIRECT_REFERRAL_VERSION_CONFLICT : submitted ? "已提交，等另一位超级管理员批准" : invalid ?? (!changed ? "还没有改动" : undefined));

  const share = (key: "purchaseSplit" | "deviceEarning", label: string) => draft && <>
    <div className="f2-pair">
      <Field label="USDT 占比" help={key === "deviceEarning" ? "开启时大于 0 且小于 100" : "大于 0、小于 100"}>
        <NumberInput aria-label={label + "USDT 占比 (%)"} unit="%" min={0} max={100} step={0.01} disabled={lock}
          value={Number.isFinite(draft[key].usdtSharePct) ? draft[key].usdtSharePct : ""} onChange={(event) => setRule(key, { usdtSharePct: numberOf(event.target.value) })} />
      </Field>
      <div className="f2-share-uvt">
        <span className="f2-share-k">UVT 占比<Explain label="UVT 占比怎么算" content="自动算：100% 减 USDT 占比，不单独提交。" /></span>
        <output aria-label={label + "UVT 占比（只读）"}>{Number.isFinite(draft[key].usdtSharePct) ? `${num(100 - draft[key].usdtSharePct)}%` : "待填写"}</output>
      </div>
    </div>
    {Number.isFinite(draft[key].usdtSharePct) && draft[key].usdtSharePct >= 0 && draft[key].usdtSharePct <= 100 &&
      <RatioBar label={`${label}币种比例`} value={draft[key].usdtSharePct} total={100} tone="role-2" valueText={`USDT ${num(draft[key].usdtSharePct)}%，UVT ${num(100 - draft[key].usdtSharePct)}%`} quiet />}
  </>;
  const f1Link = canOpenF1 ? <Link className="rd-link" href="/network/v-rank" prefetch={false}>去团队等级晋升 →</Link> : null;

  return (
    <Panel id="f2-friend" aria-label="好友奖励设置" title={<span tabIndex={-1} data-section-focus="">好友奖励政策</span>} explainLabel="好友奖励政策" icon={HandCoins} tone="role-2"
      sub={policy ? policy.configured ? <>第 {policy.policyVersion} 版 · 生效于 <time dateTime={policy.effectiveAt!}>{stamp(policy.effectiveAt!)}</time></> : "还没设置" : undefined}
      explain={ranked ? "购买拆分（只影响第 1 层）和设备收益奖励一起提交审批、一起生效。购买奖励的比例按受益人等级，在团队等级晋升设置。"
        : "好友购买奖励怎么拆成 USDT 和 UVT、好友有设备收益时平台另给邀请人多少，这两项是一组：一起提交审批、批准后一起生效。只影响直接邀请的好友（第 1 层），L2–L7 不变。"}>
      {ctx.f2DirectPolicyDenied ? <BlockState state="denied" title="· 无权限" />
        : busy && !draft ? <BlockState state="loading" title="好友奖励政策读取中" />
        : ctx.f2DirectPolicyError && !draft ? <BlockState state="error" title="好友奖励政策没读到，这部分没有判断" detail={ctx.f2DirectPolicyError} onRetry={() => void ctx.refreshF2DirectPolicy()} />
          : <>
            <div className="f2-policy-notes">
              {ctx.f2DirectPolicyError && <Notice tone="danger" title={ctx.f2DirectPolicyReadAt === null ? "好友奖励政策没读到" : f2StaleTitle(ctx.f2DirectPolicyReadAt)}
                action={<Button size="sm" loading={busy} onClick={() => void ctx.refreshF2DirectPolicy()}>重试</Button>}>{ctx.f2DirectPolicyError} 已填的内容还在，可以刷新重试。</Notice>}
              {!allowed && <Notice tone="neutral" title="只能查看">{`修改好友奖励政策需要「${permName("network_f2_royalty_rate")}」权限，请联系超级管理员开通。`}</Notice>}
              {policy && !policy.sevenLayerEnabled && <Notice tone="neutral" title="整体结算启用后才能改">现在只能查看；启用后刷新页面即可修改。</Notice>}
              {policy && !policy.configured && <Notice tone="neutral" title="还没设置">下面的数字是默认占位，不代表正在生效；好友购买奖励现在不拆分，按第 1 层的 UVT 系数仍可能另发 UVT。</Notice>}
              {policy?.nexUsdtPrice === null && <Notice tone="warn" title="UVT 价格读不到">开了拆分的奖励，USDT 和 UVT 会一起等价格恢复后再算，不会先发 USDT。</Notice>}
              {(stale || conflict) && baseline && draft && <Notice tone="warn">
                <ConflictBar message={conflict?.message ?? ADMIN_ERROR_MESSAGES.DIRECT_REFERRAL_VERSION_CONFLICT}
                  onRead={() => readLatest(baseline, draft, conflict?.conflict)} />
              </Notice>}
              {changes.length > 0 && <DiffList rows={changes} restTitle="其余设置" />}
              {submitted && <Notice tone="warn" title={<>已提交，等另一位超级管理员批准<StatusTag tone="warn" icon={Clock3}>待审批</StatusTag></>}
                action={ctx.can("platform_a2_read") ? <Link className="rd-link" href="/platform/audit">去操作记录与审批查看 →</Link> : undefined}>
                批准前仍按原政策执行，批准后点页头「刷新」看新政策。这组在批准前锁住。
              </Notice>}
            </div>
            {draft && <div className="f2-policy-cards">
              <fieldset className="f2-policy-card" disabled={lock}>
                <legend><ShoppingCart size={16} aria-hidden />好友购买奖励</legend>
                {policy && !policy.purchaseSplitConfigured && <p className="f2-policy-hint">还没设置拆分，旧系数仍可能另发 UVT</p>}
                <div className="f2-mirror">
                  {ranked ? <>
                    <dl className="f2-policy-ref">
                      <div><dt>一级比例</dt><dd aria-label="好友购买奖励一级比例（只读）">{range ? rangeText(range.l1.min, range.l1.max) : "—"}</dd></div>
                      <div><dt>二级比例</dt><dd aria-label="好友购买奖励二级比例（只读）">{range ? rangeText(range.l2.min, range.l2.max) : "—"}</dd></div>
                    </dl>
                    <p className="f2-mirror-note">按受益人的等级取<Explain label="比例按等级取的说明" content="每一级的一级、二级比例在「团队等级晋升」里按级设置，这里只显示九级里最低到最高。受益人每次按自己当时的等级取比例。" />{f1Link}</p>
                  </> : <dl className="f2-policy-ref">
                    <div><dt>第 1 层比例</dt><dd aria-label="好友购买奖励 L1 奖励比例（只读）">{ctx.f2PurchaseBaseRateSource === null ? "—" : ref?.baseRatePct == null ? "未配置" : `${num(ref.baseRatePct)}%`}</dd></div>
                  </dl>}
                </div>
                <div className="f2-pair">
                  <Field label="币种拆分" explain="开启后第 1 层的好友购买奖励按比例发 USDT 和 UVT，不再另加旧 UVT；关闭后恢复原来的发法。">
                    <Segments label="好友购买奖励拆分启用状态" value={draft.purchaseSplit.enabled ? "enabled" : "disabled"}
                      items={[{ value: "disabled", label: "停用拆分" }, { value: "enabled", label: "启用" }]}
                      onChange={(next) => !lock && setRule("purchaseSplit", { enabled: next === "enabled" })} />
                  </Field>
                  <div className="f2-share-uvt">
                    <span className="f2-share-k">购买冷却<Explain label="购买冷却从哪来" content="在上面「总量和冷却」设置，这里不改。" /></span>
                    <output aria-label="好友购买奖励购买冷却天数（只读）">{ref?.coolingDays == null ? "未配置" : `${ref.coolingDays} 天`}</output>
                  </div>
                </div>
                {draft.purchaseSplit.enabled ? share("purchaseSplit", "好友购买奖励拆分")
                  : <p className="f2-split-off">{!policy ? "现在的拆分没读到；批准后按这里的设置执行" : policy.purchaseSplit.enabled ? "批准后基础奖励改回全发 USDT，原系数大于 0 时另发 UVT" : `${Number.isFinite(draft.purchaseSplit.usdtSharePct) ? `启用后按 USDT ${num(draft.purchaseSplit.usdtSharePct)}%、UVT ${num(100 - draft.purchaseSplit.usdtSharePct)}% 拆` : "启用后按填的比例拆"}；现在基础奖励全发 USDT，原系数大于 0 时另发 UVT`}</p>}
              </fieldset>
              <fieldset className="f2-policy-card" disabled={lock}>
                <legend><Smartphone size={16} aria-hidden />好友设备收益奖励</legend>
                <p className="f2-policy-hint">{hasLevel2 ? "平台另给一级、二级邀请人，不扣成员自己的收益" : "平台另给邀请人，不扣成员自己的收益"}</p>
                <div className="f2-pair">
                  <Field label="开关">
                    <Segments label="好友设备收益奖励启用状态" value={draft.deviceEarning.enabled ? "enabled" : "disabled"}
                      items={[{ value: "disabled", label: "停用" }, { value: "enabled", label: "启用" }]}
                      onChange={(next) => !lock && setRule("deviceEarning", { enabled: next === "enabled" })} />
                  </Field>
                  <Field label="冷却天数" help="0–365 的整数">
                    <NumberInput aria-label="好友设备收益奖励冷却天数" unit="天" min={0} max={365} step={1} disabled={lock}
                      value={Number.isFinite(draft.deviceEarning.coolingDays) ? draft.deviceEarning.coolingDays : ""} onChange={(event) => setRule("deviceEarning", { coolingDays: numberOf(event.target.value) })} />
                  </Field>
                </div>
                <div className="f2-pair">
                  <Field label={hasLevel2 ? "一级比例" : "总奖励比例"} help={hasLevel2 ? "0–100%" : "0–100%，开启时大于 0"}
                    explain={hasLevel2 ? "好友的设备每产生一笔收益，按这个比例给邀请人；开启时要大于 0。原来叫「总奖励比例」。" : undefined}>
                    <NumberInput aria-label={hasLevel2 ? "好友设备收益奖励一级比例 (%)" : "好友设备收益奖励总奖励比例 (%)"} unit="%" min={0} max={100} step={0.01} disabled={lock}
                      value={Number.isFinite(draft.deviceEarning.totalRatePct) ? draft.deviceEarning.totalRatePct : ""} onChange={(event) => setRule("deviceEarning", { totalRatePct: numberOf(event.target.value) })} />
                  </Field>
                  {hasLevel2 && <Field label="二级比例" help="0–100%" explain="好友的好友的设备每产生一笔收益，按这个比例给邀请人的邀请人。调高算平台多付钱，批准时检查兑付覆盖率。">
                    <NumberInput aria-label="好友设备收益奖励二级比例 (%)" unit="%" min={0} max={100} step={0.01} disabled={lock}
                      value={level2 ?? ""} onChange={(event) => setRule("deviceEarning", { level2RatePct: event.target.value })} />
                  </Field>}
                </div>
                {share("deviceEarning", "好友设备收益奖励")}
              </fieldset>
            </div>}
            <div className="rd-toolbar f2-policy-bar" data-end="">
              {draft && invalid && <span className="rd-toolbar-note" data-tone="warn">{invalid}</span>}
              <span className="f2-actions">
                {draft && policy && <Button disabled={busy} onClick={() => void reset()}>放弃修改并刷新</Button>}
                {allowed && <Button variant="primary" disabledReason={lockReason} onClick={submit}>提交审批</Button>}
              </span>
            </div>
          </>}
    </Panel>
  );
}

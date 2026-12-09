"use client";

/**
 * F2 团队奖励设置（改版，RdPage）。首屏回答：整体结算开着没有、一笔订单的钱怎么一层层分上去、
 * 每一层现在分多少、改哪一项会让平台多付钱。分组按运营的问题排：每层分多少、谁能拿到、总量和冷却、
 * 好友奖励政策、合作伙伴权益，旧档位和旧参数收起。所有修改都是提交审批，另一位超级管理员批准后才生效。
 * 读取、提交、结果未知的保存和恢复都走外壳 f-view 原来的函数，这里只排界面。
 */
import { permName } from "@/lib/admin/rbac-labels";
import { useEffect, useState } from "react";
import { businessClock, businessZone } from "@/lib/admin/business-time";
import { Archive, CircleHelp, Coins, PauseCircle, Power, PowerOff, RefreshCw, Users } from "lucide-react";
import { BlockState, Button, Conclusion, Explain, Fold, ListBand, PageHeader, SectionNav, useSectionNav, type SectionNavItem } from "@/app/components/rd";
import { parseF2DepthGateLayer, parseF2DepthGateRank } from "@/lib/admin/f2-depth-gate";
import { f2ProposalAuthority, F2_ACTIVATION_SLOT, F2_BOOTSTRAP_SLOT, F2_POLICY_SLOT, type FDomainAttempt } from "@/lib/admin/f2-approval";
import { rebaseFValues, useFReconfirmations } from "@/lib/admin/f-reconfirmation";
import { compareDecimal } from "@/lib/admin/f1-rank-benefit";
import { rebaseDirectReferralDraft, validateDirectReferralUpdate, type DirectReferralUpdate } from "@/lib/admin/direct-referral-policy";
import { emptyF2BootstrapDraft, type F2BootstrapDraft } from "./f2-bootstrap";
import { F2DirectPolicy } from "./f2-direct-policy";
import { f2ConfigDraftEditor, f2PartnerDraftValues, F2Layers, F2Legacy, F2Limits, F2Partner, F2Who } from "./f2-rates";
import { f2ActivationDraftEditor, F2RecoveryNotice, F2SevenLayerActivation } from "./f2-seven-layer-activation";
import { F2ConfirmModal, LAYERS, configuredValue, f2Ranked, f2StaleTitle, layerPauseState, num, type F2Confirm, type Layer } from "./f2-shared";
import type { FViewCtx } from "./types";
import { amountDisplay } from "@/lib/format";


export function F2Page({ ctx, coverage }: { ctx: FViewCtx; coverage?: { coverageRatio: number; redlinePct: number } }) {
  const [confirm, setConfirm] = useState<F2Confirm | null>(null);
  const drafts = useFReconfirmations("F2");
  const [bootDraft, setBootDraft] = useState<F2BootstrapDraft | null>(null);
  const [directDraft, setDirectDraft] = useState<{ original: FDomainAttempt; value: DirectReferralUpdate }>();
  useEffect(() => {
    setConfirm(current => {
      if (!current || current.conflictReview) return current;
      const original = ctx.f2ProposalRecord(current.slot);
      return original && !original.ticket ? current : null;
    });
  }, [ctx.f2ReadEpoch]);
  useEffect(() => {
    if (!ctx.f2DirectPolicyDenied) return;
    setDirectDraft(undefined);
    setConfirm(current => current?.slot === F2_POLICY_SLOT ? null : current);
  }, [ctx.f2DirectPolicyDenied]);

  const [legacyOpen, setLegacyOpen] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const readAt = ctx.f2RatesReadAt;
  const policy = ctx.f2DirectPolicy;
  const rates = ctx.f2Unilevel;
  const cv = (key: string) => configuredValue(ctx.f2ConfigValues[key]);
  const paused = (level: string) => layerPauseState(ctx.f2ConfigValues[`F.unilevel.${level}.paused`]);
  const ratesReady = readAt !== null && (!ctx.f2Loading || ctx.f2KeepReadData);
  const gate = cv("F.unilevel.depthGate"), rank = cv("F.unilevel.depthGateRank");
  const gateBad = ratesReady && (!gate || !rank || !parseF2DepthGateLayer(gate).legal || !parseF2DepthGateRank(rank).legal);
  const coolingRaw = cv("F.cooldown");
  const coolingBad = ratesReady && !!coolingRaw && !(/^[+-]?\d+$/.test(coolingRaw) && Number(coolingRaw) >= 0 && Number(coolingRaw) <= 90);
  // 没配的层结算按发放算（后端缺省 off），不算异常；只有存了认不出的值才标出来。
  const pauseBad = ratesReady && LAYERS.some((level) => paused(level) === "invalid");
  const pauseUnset = ratesReady && rates.length > 0 && LAYERS.some((level) => paused(level) === "unset");
  const sections: SectionNavItem[] = [
    { id: "layers", label: "每层分多少", alert: ratesReady && (rates.length === 0 || pauseBad) },
    { id: "who", label: "谁能拿到", alert: gateBad },
    { id: "limits", label: "总量和冷却", alert: coolingBad },
    { id: "friend", label: "好友奖励政策", alert: !!ctx.f2DirectPolicyError },
    { id: "partner", label: "合作伙伴权益" },
    { id: "legacy", label: "旧档位和旧参数" },
  ];
  const nav = useSectionNav(sections, { ready: !ctx.f2Loading, onReveal: (id) => { if (id === "legacy") setLegacyOpen(true); } });
  const canWrite = ctx.can("network_f2_royalty_rate") || ctx.can("network_f2_policy_amplify");

  const complete = LAYERS.every(level => rates.some(row => row.l === level && row.usdt !== null && row.usdt <= 100 && row.nex !== null));
  const activeSum = rates.filter((row) => paused(row.l) !== "on").reduce((sum, row) => sum + (row.usdt ?? 0), 0);
  const pending = ctx.f2ActivationPending;
  const ranked = f2Ranked(ctx);
  const attempt = ctx.f2ActivationAttempt;
  const followUp = attempt ? "上一次整体结算申请结果未知，先在下面的原申请列表里处理。"
    : pending ? "整体结算有申请在等另一位超级管理员批准，批准前状态不变。" : undefined;
  const conclusion = ctx.f2DirectPolicyDenied ? { state: "unknown" as const, icon: CircleHelp, text: "团队奖励：结算状态 · 无权限" }
    : ctx.f2DirectPolicyLoading && !policy ? { state: "unknown" as const, icon: CircleHelp, text: "团队奖励：读取中" }
    : !policy ? { state: "unknown" as const, icon: CircleHelp, text: "团队奖励：结算状态没读到，暂时无法判断", hint: "点页头「刷新」重试。" }
      : !policy.sevenLayerEnabled ? { state: "warn" as const, icon: PowerOff, text: ratesReady && rates.length === 0 ? "团队奖励：还没有配置团队购买奖励" : "团队奖励：七层结算还没启用",
        hint: followUp ?? (ratesReady && rates.length === 0 ? ctx.f2BootstrapPending ? "首次配置在等另一位超级管理员批准；批准后还要单独申请启用。" : "先在「每层分多少」做首次配置，之后单独申请启用才开始结算。" : ranked ? undefined : "启用前先看「整体结算」里要检查的三条。") }
        : policy.sevenLayerPaused ? { state: "warn" as const, icon: PauseCircle, text: "团队奖励：已暂停，新订单的奖励先不算", hint: followUp }
          : !ratesReady ? { state: (ctx.f2Error ? "warn" : "unknown") as "warn" | "unknown", icon: Power, text: ctx.f2Error ? "团队奖励：正常计算，但七层比例没读到" : "团队奖励：正常计算，七层比例读取中", hint: followUp ?? (ctx.f2Error ? "点页头「刷新」重试。" : undefined) }
            : { state: (complete ? "ok" : "warn") as "ok" | "warn", icon: Power, text: complete ? ranked ? "团队奖励：正常计算，第 1、2 层按受益人等级" : `团队奖励：正常计算，七层合计占订单 ${num(activeSum)}%` : rates.length ? "团队奖励：正常计算，但七层规则不完整" : "团队奖励：正常计算，但七层规则还没配置", hint: followUp ?? (pauseUnset ? "按层暂停还没配置，没配的层照常发放。" : undefined) };

  const metric = (id: string) => ctx.f2Metrics.find((row) => row.id === id);
  const usdt = metric("weeklyUsdtRoyalty"), uvt = metric("weeklyNexPayout"), l1 = metric("l1TriggerRate");
  // 金额原文本按全站写法（amountDisplay）：千分位，去掉末尾 0、整数不写小数点，不舍入；读不懂的原样写。
  const amount = (raw: string | null | undefined) => {
    const plain = raw ? raw.replace(/^\$/, "").replace(/,/g, "").trim() : "";
    return !raw ? "—" : /^\d+(?:\.\d+)?$/.test(plain) ? amountDisplay(plain) : raw;
  };
  const absent = "没有记录时没有这个数，这里写「—」，不是 0。";
  // 新后端给原始金额和按现在状态分的合计；旧后端没有这组数，金额是舍到两位的。
  const stats = ctx.f2PayoutStatistics;
  const payout = (currency: "USDT" | "UVT") => stats?.find(row => row.currency === currency);
  const statSub = (metricSub: string | undefined, currency: "USDT" | "UVT") => {
    const paid = payout(currency)?.paidAmountRaw;
    const records = metricSub?.replace(/ 笔.*$/, " 笔记录");
    return paid == null ? records : `${records ? `${records} · ` : ""}其中已提现 ${amount(paid)}`;
  };
  const statExplain = (currency: "USDT" | "UVT", found: boolean) => {
    const row = payout(currency);
    return <>
      <p>{stats ? "按记入时间统计近 7 天的全部奖励，含冷却中和冻结的，不是到账金额。" : "按记入时间统计近 7 天的全部奖励，含冷却中和冻结的，不是到账金额；已舍到两位小数。"}</p>
      {row?.paidAmountRaw != null && <p>{`「其中已提现」是这些奖励里现在状态为已提现的部分，加上已结清共 ${amount(row.paidOrSettledAmountRaw)} ${currency}；不是这 7 天到账多少。`}</p>}
      {!found && <p>{absent}</p>}
    </>;
  };

  const draftRows = drafts.map(({ original }) => {
    const slot = original.fingerprint;
    const spec = original.spec;
    const params = original.request?.command.params;
    if (!spec || !params || ctx.f2WriteBlocked(slot) || !ctx.can(f2ProposalAuthority(slot))
      || !ctx.can("platform_a2_proposal_create") && !ctx.can("platform_a2_write")) return { original };
    if (slot === F2_ACTIVATION_SLOT) {
      const editor = f2ActivationDraftEditor(ctx, params.action);
      return { original, edit: editor && (() => setConfirm({ ...editor, draft: original })) };
    }
    if (slot === F2_BOOTSTRAP_SLOT) {
      if (rates.length || !Array.isArray(params.layers) || params.layers.length !== LAYERS.length) return { original };
      const next = emptyF2BootstrapDraft();
      const seen = new Set<Layer>();
      for (const layer of params.layers) {
        const key = layer && Number.isInteger(layer.layerNo) ? LAYERS[layer.layerNo - 1] : undefined;
        if (!key || seen.has(key) || typeof layer.usdtPct !== "string" || typeof layer.nexPerUsd !== "string") return { original };
        seen.add(key);
        next.cells[key] = { usdt: String(layer.usdtPct), nex: String(layer.nexPerUsd) };
      }
      return { original, edit: () => { setBootDraft({ ...next, original }); nav.select("layers"); } };
    }
    if (slot === F2_POLICY_SLOT) {
      const baseline = "f2DirectBaseline" in original ? original.f2DirectBaseline : undefined;
      if (!("inputFingerprint" in original) || !baseline || !policy?.sevenLayerEnabled || !params.purchaseSplit || !params.deviceEarning) return { original };
      const desired = params as unknown as DirectReferralUpdate;
      if (validateDirectReferralUpdate(desired)) return { original };
      const value = rebaseDirectReferralDraft(baseline, desired, policy);
      if (!value) return { original };
      return { original, edit: () => {
        setDirectDraft({ original, value });
        nav.select("friend");
      } };
    }
    const editor = f2ConfigDraftEditor(ctx, slot);
    if (!editor) return { original };
    const equal = (a: string, b: string) => a === b || compareDecimal(a, b) === 0;
    if (editor.edit && typeof params.value === "string") {
      const wanted = params.value.replace(/%$/, "");
      const before = configuredValue(spec.before).replace(/%$/, "");
      const initialValue = equal(before, wanted) ? editor.edit.current : wanted;
      return { original, edit: () => setConfirm({ ...editor, draft: original, edit: { ...editor.edit!, initialValue } }) };
    }
    if (editor.businessForm?.kind === "multi-field") {
      const latest = Object.fromEntries(editor.businessForm.fields.map(field => [field.key, field.current ?? ""]));
      const pause = (key: string) => /^F\.unilevel\.(L[1-7])\.paused$/.exec(key)?.[1];
      const pairs = spec.before.split(" / ").flatMap(part => {
        const [key, value] = part.split("=");
        const level = pause(key);
        const state = layerPauseState(value);
        return level ? [[level, state === "on" || state === "off" ? state : ""]] : [];
      });
      const before = slot === "f-config-batch:F2" ? Object.fromEntries(pairs) : f2PartnerDraftValues(spec.before);
      const intended = slot === "f-config-batch:F2" && Array.isArray(params.changes) ? Object.fromEntries(params.changes.flatMap(item => {
        const level = typeof item?.key === "string" && pause(item.key);
        return level && (item.value === "on" || item.value === "off") ? [[level, item.value]] : [];
      })) : typeof params.value === "string" ? f2PartnerDraftValues(params.value) : {};
      if (!Object.keys(intended).length) return { original };
      const initial = rebaseFValues(before, intended, latest, equal);
      return { original, edit: () => setConfirm({ ...editor, draft: original, initial }) };
    }
    return { original };
  });
  // Keep the operator's input if the last read changes the baseline of an open layer editor.
  const latestLayerEditor = confirm && /^f-config:F\.unilevel\.(?:nex\.)?L[1-7]$/.test(confirm.slot)
    ? f2ConfigDraftEditor(ctx, confirm.slot) : undefined;
  const activeConfirm = confirm && latestLayerEditor?.edit
    ? { ...latestLayerEditor, draft: confirm.draft, edit: { ...latestLayerEditor.edit, initialValue: confirm.edit?.initialValue } }
    : confirm;
  return (
    <div className="f2-page">
      <PageHeader pageId="F2" title="团队奖励设置" summary="好友和好友的好友买设备时，奖励怎么一层层分上去。"
        meta={<span className="rd-toolbar">
          {ratesReady && <span>{`${businessClock(readAt)} 加载（${businessZone().label}）`}<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}
          <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={ctx.f2Loading || ctx.f2DirectPolicyLoading || ctx.f2ActivationPendingLoading} onClick={() => void ctx.refreshF2Page()}>刷新</Button>
        </span>}
        readOnly={canWrite ? undefined : `你只能查看；修改需要「${permName("network_f2_royalty_rate")}」等权限`} />
      {readAt !== null && ctx.f2Error && <BlockState state="error" title={f2StaleTitle(readAt)}
        detail={ctx.f2Error} onRetry={() => void ctx.refreshF2Rates()} retrying={ctx.f2Loading} />}
      <Conclusion state={conclusion.state} icon={conclusion.icon} hint={conclusion.hint}
        explain={ranked ? "第 1、2 层按受益人等级取比例，发放中的层合计看下面「每层分多少」。" : "整体结算的状态读自好友奖励设置；七层合计只算发放中的层，按比例算，不含影响分、活动倍率、等级门槛和总额上限。"}>{conclusion.text}</Conclusion>
      <F2RecoveryNotice ctx={ctx} recovering={recovering} setRecovering={setRecovering} drafts={draftRows} />
      {ratesReady && <ListBand label="近 7 天" mode="summary" items={[
        { key: "usdt", label: "近 7 天记入的 USDT 奖励", dot: "neutral", value: amount(usdt?.value), unit: usdt ? "USDT" : undefined, sub: statSub(usdt?.sub, "USDT"),
          explain: { label: "近 7 天 USDT 奖励说明", content: statExplain("USDT", !!usdt) } },
        { key: "uvt", label: "近 7 天记入的 UVT 奖励", dot: "neutral", value: amount(uvt?.value), unit: uvt ? "UVT" : undefined, sub: statSub(uvt?.sub, "UVT"),
          explain: { label: "近 7 天 UVT 奖励说明", content: statExplain("UVT", !!uvt) } },
        { key: "l1", label: "L1 成员占比", dot: "neutral", value: l1?.value ?? "—", sub: l1?.sub,
          explain: { label: "L1 成员占比说明", content: <><p>团队成员记录里第 1 层成员占全部成员的比例，不是奖励触发率。</p>{!l1 && <p>{absent}</p>}</> } },
      ]} />}
      <F2SevenLayerActivation ctx={ctx} openConfirm={setConfirm} recovering={recovering} />
      <div className="rd-config-layout"><div className="rd-config-grid">
        <div className="rd-config-rail"><SectionNav label="本页分组" items={sections} nav={nav} /></div>
        <div className="rd-config-groups">
          <div id={nav.anchor("layers")}><F2Layers ctx={ctx} openConfirm={setConfirm} bootDraft={bootDraft} setBootDraft={setBootDraft} onGoToDirectPolicy={() => nav.select("friend")} /></div>
          <div id={nav.anchor("who")}><F2Who ctx={ctx} openConfirm={setConfirm} /></div>
          <div id={nav.anchor("limits")}><F2Limits ctx={ctx} openConfirm={setConfirm} onGoToDirectPolicy={() => nav.select("friend")} /></div>
          <div id={nav.anchor("friend")}><F2DirectPolicy key={directDraft?.original.commandKey ?? "direct-policy"} continuation={directDraft} ctx={ctx} openConfirm={setConfirm} /></div>
          <div id={nav.anchor("partner")}><F2Partner ctx={ctx} openConfirm={setConfirm} /></div>
          <div id={nav.anchor("legacy")}>
            <Fold title="旧档位和旧参数" icon={Archive} open={legacyOpen} onOpenChange={setLegacyOpen}
              summary={!ratesReady && ctx.f2Error ? "没读到旧档位，点页头「刷新」重试" : `${ctx.f2RateTiers.length} 个旧档位，只读、已不生效`}
              explain="这些是旧版团队奖励留下的档位和参数，现在的结算不再读它们；这页只读，不能改。">
              <span id="royalty-history" />
              <F2Legacy ctx={ctx} />
            </Fold>
          </div>
        </div>
      </div></div>
      {activeConfirm && !(ctx.f2DirectPolicyDenied && activeConfirm.slot === F2_POLICY_SLOT) && <F2ConfirmModal key={activeConfirm.draft?.commandKey ?? activeConfirm.slot} spec={activeConfirm} ctx={ctx} coverage={coverage} toast={ctx.toast}
        onClose={() => setConfirm(null)} onGoToDirectPolicy={() => { setConfirm(null); nav.select("friend"); }} />}
    </div>
  );
}

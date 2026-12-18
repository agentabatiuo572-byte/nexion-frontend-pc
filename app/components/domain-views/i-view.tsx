"use client";
import { nexGridBrandText } from "@/lib/admin/brand-copy";

/**
 * I 内容与合规 — design_handoff_i_domain 设计稿 port(2026-06-11 重构;2026-06-15 客服 I8/I9 迁出至域 M 客服中心)。
 * 7 子页:I1 页面文案对比测试 / I2 Nova 消息推送 / I3 通知活动 /
 *   I4 信任中心 / I5 风险披露 / I6 多语言文案与课程管理。
 * 三类弹窗:OperationConfirmModal(操作确认,显式 edit 契约)/ KConfirmModal(普通确认,复用 K 域原语)。
 * 真写统一走后端 /content/* 接口;概览为空时保持空态,不在前端补业务样例。
 * amplifies 唯一流出方向 = 课程奖励上调(B1 红线核验,SPEC §4 注:拒绝码 V4 目标 422,B1 现行 403)。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./i-domain.css";
import { OperationConfirmModal, useToast } from "./design-kit";
import { DomainHeader, type DomainViewMeta } from "./domain-header";
import { fetchI6LearningOverview, fetchIContentOverviews, iContentActions, type IContentData, type IContentReadResult } from "@/lib/admin/i-client";
import { KConfirmModal } from "./k-tabs/confirm-modal";
import { tabs } from "./page-modules";
import type { ConfirmReq, ICtx, ActionConfirmReq } from "./i-tabs/types";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { i6DecimalCompare } from "@/lib/admin/i6-amount";
import { InlineRetry, RdPage } from "@/app/components/rd";

const { I1: I1CopyAb, I2: I2Nova, I3: I3Campaign, I4: I4Trust, I5: I5Disclosures, I6: I6I18n,
  I8: I8Website, I9: I9ImportantNotices } = tabs;
const FOLD: Record<string, string> = {
  I1: "I1",
  I2: "I2",
  I3: "I3",
  I4: "I4",
  I5: "I5",
  I6: "I6",
  I8: "I8",
  I9: "I9",
};



function countText(value?: number) {
  return Number(value ?? 0).toLocaleString();
}

function contentErrorForTab(tab: string, content: IContentData) {
  const key = tab === "I1"
    ? "copyAb"
    : tab === "I2"
      ? "nova"
      : tab === "I3"
        ? "campaigns"
        : tab === "I4" ? "trustDisclosure"
          : tab === "I5" ? "disclosures" : "i18nLearning";
  const error = content.errors?.[key];
  if (!error) return null;
  if (tab === "I5" && error === "I4 数据加载失败，请刷新重试") {
    return "I5 数据加载失败，请刷新重试";
  }
  return error;
}

// 页面上不显示 I1–I7 模块代号，只保留用户能看懂的原因。
function contentErrorText(error: string) {
  if (/^I\d 数据加载失败，请刷新重试$/.test(error)) return "暂时读不到，请稍后重试。";
  return error;
}

function liveFromBackend(tab: string, content: IContentData, loading: boolean, error: string | null) {
  if (loading || error) return "";
  if (tab === "I1") {
    const stats = content.copyAb?.stats;
    return stats ? `进行中测试 ${countText(stats.runningExps)} 个 · 文案 ${countText(stats.managedCopies)} 条` : "";
  }
  if (tab === "I2") {
    const stats = content.nova?.stats;
    return stats ? `点击率 ${stats.ctr} · 启用频道 ${countText(stats.onlineChannels)}/${countText(stats.totalChannels)}` : "";
  }
  if (tab === "I3") {
    const stats = content.campaigns?.stats;
    return stats ? `紧急通知发送中 ${countText(stats.criticalInflight)} 条 · 本月已发 ${stats.monthSent}` : "";
  }
  if (tab === "I4") {
    const stats = content.trustDisclosure?.stats;
    return stats ? `信任版块 ${countText(stats.managedSections)} 个` : "";
  }
  if (tab === "I5") {
    const stats = content.disclosures?.stats;
    if (!stats) return "";
    const coverage = stats.reackPct !== undefined
      ? `${stats.reackJurisdiction || "适用地区"} 已重新确认 ${stats.reackPct}% · 待确认 ${countText(stats.staleAckUsers)} 人`
      : `待确认 ${countText(stats.staleAckUsers)} 人`;
    return `${coverage} · 近 7 天拦截 ${countText(stats.weeklyGateBlocked)} 次`;
  }
  if (tab === "I6") {
    const stats = content.i18nLearning?.stats;
    return stats ? `词条 ${countText(stats.managedKeys)} 条 · 上线课程 ${countText(stats.coursesOnline)} 门 · 本周发放 ${nexGridBrandText(stats.weeklyNexPayout)}` : "";
  }
  return "";
}

export function IDomainView({ meta }: { meta: DomainViewMeta }) {
  const [toastNode, setToast] = useToast();
  const tab = useMemo(() => FOLD[meta.l2Id] ?? "I1", [meta.l2Id]);
  const [mc, setActionConfirm] = useState<ActionConfirmReq | null>(null);
  const [cf, setCf] = useState<ConfirmReq | null>(null);
  const [disclosureBlock, setDisclosureBlock] = useState<string>();
  const contentPermissionScope = useAdminAuth((state) => {
    const session = state.session;
    return [
      state.authEpoch,
      state.isAuthenticated,
      state.sessionResolution,
      state.operator,
      session?.adminId,
      session?.operator,
      session?.username,
      session?.role,
      ...(session?.authorities ?? []).slice().sort(),
    ].join("\u0000");
  });
  const scopeKey = [tab, contentPermissionScope].join("\u0000");
  const currentScope = useRef(scopeKey);
  currentScope.current = scopeKey;
  const latestContentRequest = useRef<{ scopeKey: string; result: Promise<IContentReadResult>; controller?: AbortController } | null>(null);
  const [contentSnapshot, setContentSnapshot] = useState<{
    data: IContentData;
    dataScope: string | null;
    loading: boolean;
    error: string | null;
    errorScope: string | null;
  }>({ data: {}, dataScope: null, loading: true, error: null, errorScope: null });
  const contentReadable = contentSnapshot.dataScope === scopeKey;
  const content = contentReadable ? contentSnapshot.data : {};
  const contentLoading = contentReadable ? contentSnapshot.loading : true;
  const contentError = contentSnapshot.errorScope === scopeKey ? contentSnapshot.error : null;

  const currentContent = useRef(content);
  currentContent.current = content;
  const reloadIContent = useCallback(async (section?: "i18nLearning" | "page"): Promise<IContentReadResult> => {
    if (currentScope.current !== scopeKey) return { ok: false, superseded: true };
    latestContentRequest.current?.controller?.abort();
    // Only page reads opt into cancellation. Commands and readbacks run to completion.
    const controller = section === "page" ? new AbortController() : undefined;
    setContentSnapshot((current) => ({ ...current, loading: true }));
    const previous = currentContent.current;
    const load = section === "i18nLearning"
      ? fetchI6LearningOverview().then(i18nLearning => ({ ...previous, i18nLearning, errors: { ...previous.errors, i18nLearning: undefined } }))
      : fetchIContentOverviews(tab, controller?.signal);
    const result = load.then(
      nextContent => {
        const nextError = contentErrorForTab(tab, nextContent);
        if (currentScope.current === scopeKey && latestContentRequest.current?.result === result) {
          if (nextContent.readDenied) {
            const legal = tab === "I5" && useAdminAuth.getState().session?.authorities.includes("content_legal_terms_read");
            announcePermissionDenied(legal ? { silent: true } : tab === "I4" ? "/content/trust" : "/content/disclosures");
          }
          setContentSnapshot(current => nextError && !nextContent.readDenied && current.dataScope === scopeKey
            ? { ...current, loading: false, error: nextError, errorScope: scopeKey }
            : { data: nextContent, dataScope: scopeKey, loading: false, error: nextError, errorScope: scopeKey });
        }
        return nextError ? { ok: false, reason: contentErrorText(nextError) } as const : { ok: true, data: nextContent } as const;
      },
      () => {
        const error = tab + " 数据加载失败，请刷新重试";
        if (currentScope.current === scopeKey && latestContentRequest.current?.result === result) {
          setContentSnapshot(current => ({ ...current, loading: false, error, errorScope: scopeKey }));
        }
        return { ok: false, reason: contentErrorText(error) } as const;
      },
    );
    latestContentRequest.current = { scopeKey, result, controller };
    let currentResult: Promise<IContentReadResult> = result;
    for (;;) {
      const outcome = await currentResult;
      const latest = latestContentRequest.current;
      if (currentScope.current !== scopeKey || !latest || latest.scopeKey !== scopeKey) return { ok: false, superseded: true };
      if (latest.result === currentResult) return outcome;
      currentResult = latest.result;
    }
  }, [scopeKey, tab]);

  useEffect(() => {
    // A completed request from the prior route or auth/permission generation
    // must not repopulate this scope before its own initial read starts.
    latestContentRequest.current = null;
    setActionConfirm(null);
    setCf(null);
  }, [scopeKey]);

  useEffect(() => {
    if (tab === "I8" || tab === "I9") return;
    void reloadIContent("page");
    return () => {
      if (latestContentRequest.current?.controller) {
        latestContentRequest.current.controller.abort();
        latestContentRequest.current = null;
      }
    };
  }, [reloadIContent, tab]);

  const actions = useMemo(
    () => ({
      ...iContentActions,
      reloadIContent,
    }),
    [reloadIContent],
  );

  const ctx: ICtx = {
    toast: setToast,
    openActionConfirm: setActionConfirm,
    activeActionConfirm: mc,
    closeActionConfirm: (request) => setActionConfirm(current => !request || current === request ? null : current),
    openConfirm: setCf,
    closeConfirm: (request) => setCf(current => !request || current === request ? null : current),
    content,
    actions,
    contentLoading,
    contentError,
  };

  const live = liveFromBackend(tab, content, contentLoading, contentError);
  const right = live ? <span className="f-live"><span className="dot" />{live}</span> : null;

  const courseRange = content.i18nLearning?.rewardRange;
  const courseRangeProblem = mc?.courseRange && (!courseRange || contentLoading || contentError)
    ? <>单课奖励范围{contentLoading ? "正在加载" : "没加载出来"}。<InlineRetry onRetry={() => void reloadIContent("i18nLearning")} retrying={contentLoading} /></> : undefined;
  const draftReward = typeof mc?.courseRange === "object" ? mc.courseRange.draftReward : undefined;
  const draftRangeProblem = draftReward?.trim() && courseRange && !mc?.getPendingRecovery?.()
    && (i6DecimalCompare(draftReward, courseRange.min) === -1 || i6DecimalCompare(draftReward, courseRange.max) === 1)
    ? `课程奖励须在 ${courseRange.min}–${courseRange.max} UVT 范围内，请修改奖励。` : undefined;
  const edit = mc?.courseRange === "reward" && mc.edit && courseRange ? {
    ...mc.edit, min: Number(courseRange.min), max: Number(courseRange.max), hint: `${courseRange.min}–${courseRange.max} UVT/人`,
    validate: (value: string) => i6DecimalCompare(value, courseRange.min) === -1 || i6DecimalCompare(value, courseRange.max) === 1
      ? `课程奖励须在 ${courseRange.min}–${courseRange.max} UVT 范围内，请修改奖励。` : undefined,
  } : mc?.edit;

  const overlays = (
    <>
      {mc && (
        <OperationConfirmModal key={mc.formKey} briefKind={mc.briefKind}
          action={mc.action}
          title={mc.title}
          detail={mc.detail}
          content={mc.content}
          amplifies={mc.amplifies}
          edit={edit}
          businessForm={mc.businessForm}
          completionCopy={mc.completionCopy}
          facts={mc.facts}
          reviewedFacts={mc.reviewedFacts}
          effect={mc.effect}
          confirmLabel={mc.confirmLabel}
          confirmTone={mc.confirmTone}
          statedBrief={mc.statedBrief}
          coverageLead={mc.coverageLead}
          coverageCheck={mc.coverageCheck}
          blockedReason={courseRangeProblem ?? draftRangeProblem ?? mc.blockedReason}
          buttonDisabledReason={tab === "I5" ? disclosureBlock ?? mc.buttonDisabledReason : mc.buttonDisabledReason}
          reasonPlaceholder={mc.reasonPlaceholder}
          validateReason={mc.validateReason}
          initialReason={mc.initialReason}
          getPendingReason={mc.getPendingReason}
          getPendingRecovery={mc.getPendingRecovery}
          getPendingBusinessValue={mc.getPendingBusinessValue}
          reasonMin={mc.reasonMin}
          reasonMax={mc.reasonMax}
          onBusinessSelectionChange={mc.onBusinessSelectionChange}
          onClose={() => setActionConfirm(current => current === mc ? null : current)}
          onConfirm={async (reason, newValue, businessValue) => {
            const succeeded = await mc.run(reason, newValue, businessValue);
            if (succeeded !== false) setActionConfirm(current => current === mc ? null : current);
          }}
        />
      )}
      {cf && <KConfirmModal req={cf} onClose={() => setCf(current => current === cf ? null : current)} />}
      {toastNode}
    </>
  );

  if (tab === "I1") {
    return (
      <RdPage className="idom i1-page">
        <I1CopyAb ctx={ctx} errorText={contentError ? contentErrorText(contentError) : null} />
        {overlays}
      </RdPage>
    );
  }

  if (tab === "I2") {
    return (
      <RdPage className="idom">
        <I2Nova ctx={{ ...ctx, contentError: contentError ? contentErrorText(contentError) : null }} />
        {overlays}
      </RdPage>
    );
  }

  if (tab === "I3") {
    return (
      <RdPage className="idom i3-page">
        <I3Campaign key={scopeKey} ctx={ctx} errorText={contentError ? contentErrorText(contentError) : null} />
        {overlays}
      </RdPage>
    );
  }

  if (tab === "I4") {
    return (
      <RdPage className="idom i4-page">
        <I4Trust key={scopeKey} ctx={ctx} errorText={contentError ? contentErrorText(contentError) : null} />
        {overlays}
      </RdPage>
    );
  }

  if (tab === "I6") {
    return (
      <RdPage className="idom i6-page">
        <I6I18n key={scopeKey} ctx={ctx} errorText={contentError ? contentErrorText(contentError) : null} />
        {overlays}
      </RdPage>
    );
  }

  if (tab === "I9") {
    return (
      <RdPage className="idom">
        <I9ImportantNotices key={scopeKey} toast={setToast} />
        {overlays}
      </RdPage>
    );
  }

  if (tab === "I8") {
    return (
      <RdPage className="idom i8-page">
        <I8Website key={scopeKey} openActionConfirm={setActionConfirm} />
        {overlays}
      </RdPage>
    );
  }

  if (tab === "I5") {
    return (
      <RdPage className="idom">
        <I5Disclosures key={scopeKey} ctx={ctx} onConfirmBlock={setDisclosureBlock} errorText={contentError ? contentErrorText(contentError) : null} />
        {overlays}
      </RdPage>
    );
  }

  return (
    <div className="dkpage idom">
      <DomainHeader {...meta} right={right} />

      {contentError && (
        <section className="l-card">
          <div className="l-h">
            <div className="itint danger">
              <b>内容数据加载失败</b> · {contentErrorText(contentError)}
            </div>
            <div className="r">
              <button className="l-btn" type="button" onClick={() => void reloadIContent()}>
                重新加载
              </button>
            </div>
          </div>
        </section>
      )}


      {overlays}
    </div>
  );
}

"use client";

/**
 * A 平台基础 — design_handoff_a_domain 设计稿 port(2026-06-11 重构)。
 * 4 子页(A5 有独立 page,不入 FOLD):A1 账号 RBAC / A2 审计操作确认中心 / A3 系统配置 / A4 事件中台。
 * A9 开发者访问审批复用本 shell，数据只来自服务端审批接口。
 * 三类弹窗:OperationConfirmModal(操作确认,显式 edit 契约)/ KConfirmModal(普通确认,复用 K 域原语)。
 * A1/A2/A3/A4 读写以各自后端 client 为准,本 shell 只负责弹窗与 toast。
 * A 域三铁律 server-canonical 承诺(UI 不变量,见 a-tabs/types.ts 文件头):
 *  ① 全员强制 2FA(不可关)② 新账号默认零写权 ③ 有效超管 ≥2(实时派生 OPERATORS.filter)
 *  ④ A2 append-only + reason-required + 确认即执行+防重复提交(Idempotency-Key 24h dedup)
 *  ⑤ A3 killswitch 操作面迁 J1/J2(本页只读);server time 统一来源 / 防重号仍是后端不变量(配置卡 2026-06-24 移除)
 *  ⑥ A4 资金/KPI 只认 is_server_authoritative=true + PII 禁入
 * amplifies 仅资金放大流出方向(A2 工单放行 fund 类 + amplifies 行)。
 */
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import "./a-domain.css";
import { RdPage } from "@/app/components/rd";
import { OperationConfirmModal, useToast } from "./design-kit";
import { DomainHeader, type DomainViewMeta } from "./domain-header";
import { KConfirmModal } from "./k-tabs/confirm-modal";
import { tabs } from "./page-modules";
import type { ACtx, ConfirmReq, A4ActionConfirmReq } from "./a-tabs/types";
import { fetchA1Overview } from "@/lib/admin/a1-client";
import { fetchA3Overview } from "@/lib/admin/a3-client";
import { fetchA4Overview } from "@/lib/admin/a4-client";
import { useBDomainDashboard } from "@/lib/admin/b-client";
import { B_DASHBOARD_READ_AUTHORITIES } from "@/lib/admin/shell-authorities";
import { useAdminAuth } from "@/lib/store/admin-auth";

const { A1: A1Accounts, A2: A2Audit, A3: A3Page, A4: A4Events, A9: A9DeveloperAccess } = tabs;
const FOLD: Record<string, string> = { A1: "A1", A2: "A2", A3: "A3", A4: "A4", A9: "A9" };
/** 已改版的页：包 RdPage，页头和统计由页面自己写，这里不再另读一次（A2-H06）。 */
const REDESIGNED = ["A1", "A2", "A3", "A4", "A9"];


export function ADomainView({ meta }: { meta: DomainViewMeta }) {
  const [toastNode, setToast] = useToast();
  const tab = useMemo(() => FOLD[meta.l2Id] ?? "A1", [meta.l2Id]);
  const [live, setLive] = useState("");
  const [actionConfirmReq, setActionConfirm] = useState<A4ActionConfirmReq | null>(null);
  const [cf, setCf] = useState<ConfirmReq | null>(null);
  const session = useAdminAuth(state => state.session);
  // A decision dialog captures the ticket, its diff and the permissions of that visit.
  useLayoutEffect(() => () => {
    if (tab === "A2") setActionConfirm(null);
  }, [tab]);
  const readsCoverage = tab === "A2" && B_DASHBOARD_READ_AUTHORITIES.every(authority => session?.authorities.includes(authority));
  const bDomain = useBDomainDashboard(readsCoverage);
  const coverage = bDomain.hasData && !bDomain.error && bDomain.ledger.valuationReliable
    ? { coverageRatio: bDomain.ledger.coverageRatio, redlinePct: bDomain.ledger.redlinePct, healthyPct: bDomain.ledger.healthyPct, redlineBreached: bDomain.ledger.redlineBreached }
    : undefined;
  const valuationUnreliable = !bDomain.loading && bDomain.hasData && !bDomain.error && !bDomain.ledger.valuationReliable;
  const h5CoverageBlock = bDomain.loading && bDomain.hasData ? "正在重新读取兑付覆盖率…"
    : bDomain.loading || !coverage || coverage.coverageRatio <= 0 || coverage.redlinePct <= 0
    // 读到了但 UVT 估值不可靠时覆盖率算不出，刷新也没用，和双账本页同一说法。
    ? valuationUnreliable ? "UVT 暂时无法估值，兑付覆盖率算不出，现在不能批准；恢复后再批，或驳回。" : "兑付覆盖率还没读到，刷新后才能批准。"
    // 是否突破红线以后端按原额比较的 redlineBreached 为准，两位百分比贴线时会四舍五入成「达线」。
    : coverage.redlineBreached || coverage.coverageRatio < coverage.redlinePct ? "兑付覆盖率低于红线，现在不能批准；恢复后再批，或驳回。" : undefined;

  const ctx: ACtx = {
    toast: setToast,
    openActionConfirm: setActionConfirm,
    closeActionConfirm: slot => setActionConfirm(current => !slot || current?.recoverySlot === slot ? null : current),
    actionConfirmOpen: !!actionConfirmReq || !!cf,
    openConfirm: setCf,
  };

  useEffect(() => {
    let cancelled = false;
    setLive("");
    const loadLive = async () => {
      try {
        if (REDESIGNED.includes(tab)) return;
        if (tab === "A1") {
          const overview = await fetchA1Overview();
          if (!cancelled) {
            setLive(`超级管理员 ${overview.stats?.effectiveSupers ?? 0} 人 · 启用账号 ${overview.stats?.activeAccounts ?? 0} 个`);
          }
          return;
        }
        if (tab === "A3") {
          const overview = await fetchA3Overview();
          if (!cancelled) {
            setLive(`紧急开关正常 ${overview.stats?.killGatesUp ?? 0}/${overview.stats?.killGates ?? 0} · 已开启功能 ${overview.stats?.flagOnCount ?? 0}`);
          }
          return;
        }
        if (tab === "A9") {
          return;
        }
        const overview = await fetchA4Overview();
        if (!cancelled) {
          setLive(`今日事件 ${overview.stats?.todayEvents ?? "0"} · 已接入模块 ${overview.stats?.registeredDomains ?? 0}`);
        }
      } catch {
        if (!cancelled) setLive("");
      }
    };
    void loadLive();
    return () => {
      cancelled = true;
    };
  }, [tab]);

  const right = live ? <span className="f-live"><span className="dot" />{live}</span> : null;

  const page = (
    <>
      {!REDESIGNED.includes(tab) && <DomainHeader {...meta} right={right} />}

      {tab === "A1" && <A1Accounts ctx={ctx} />}
      {tab === "A2" && <A2Audit ctx={ctx} coverage={coverage} coverageLoading={bDomain.loading} coverageUnavailable={readsCoverage && !coverage} h5CoverageBlock={h5CoverageBlock} refreshCoverage={bDomain.reload} />}
      {tab === "A3" && <A3Page ctx={ctx} />}
      {tab === "A4" && <A4Events ctx={ctx} />}
      {tab === "A9" && <A9DeveloperAccess />}

      {/* A1、A3、A4、A9 不传后面这几个属性，外观和原来一样。 */}
      {actionConfirmReq && (
        <OperationConfirmModal key={actionConfirmReq.formKey} briefKind={actionConfirmReq.briefKind}
          completionCopy={actionConfirmReq.completionCopy}
          action={actionConfirmReq.action}
          title={actionConfirmReq.title}
          detail={actionConfirmReq.detail}
          content={actionConfirmReq.content}
          amplifies={actionConfirmReq.amplifies}
          coverage={actionConfirmReq.requiresH5ApprovalCoverage ? h5CoverageBlock ? undefined : coverage : actionConfirmReq.coverage}
          coverageLead={actionConfirmReq.coverageLead}
          coverageCheck={actionConfirmReq.coverageCheck}
          edit={actionConfirmReq.edit}
          businessForm={actionConfirmReq.businessForm}
          reasonMin={actionConfirmReq.reasonMin}
          reasonMax={actionConfirmReq.reasonMax}
          requireReason={actionConfirmReq.requireReason}
          inputsFrozen={actionConfirmReq.inputsFrozen}
          effect={actionConfirmReq.effect}
          confirmLabel={actionConfirmReq.confirmLabel}
          confirmTone={actionConfirmReq.confirmTone}
          statedBrief={actionConfirmReq.statedBrief}
          facts={actionConfirmReq.facts}
          blockedReason={actionConfirmReq.approvalWriteBlock ?? actionConfirmReq.blockedReason ?? (actionConfirmReq.requiresH5ApprovalCoverage ? h5CoverageBlock : undefined)}
          buttonDisabledReason={actionConfirmReq.buttonDisabledReason}
          initialReason={actionConfirmReq.initialReason}
          getPendingReason={actionConfirmReq.getPendingReason}
          getPendingRecovery={actionConfirmReq.getPendingRecovery}
          getPendingBusinessValue={actionConfirmReq.getPendingBusinessValue}
          approval={actionConfirmReq.approval}
          inlineApproval={actionConfirmReq.inlineApproval}
          icon={actionConfirmReq.icon}
          onClose={() => setActionConfirm(null)}
          onConfirm={async (reason, newValue, businessValue) => {
            const result = await actionConfirmReq.run(reason, newValue, businessValue);
            if (result !== false) setActionConfirm(null);
          }}
        />
      )}
      {cf && <KConfirmModal req={cf} onClose={() => setCf(null)} />}
      {toastNode}
    </>
  );

  return REDESIGNED.includes(tab) ? <RdPage className="adom">{page}</RdPage> : <div className="dkpage adom">{page}</div>;
}

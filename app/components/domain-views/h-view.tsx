"use client";

/**
 * H 增长与活动 — design_handoff_h_domain port(2026-06-12 重构)。
 * H3 用户任务管理和 H4 活动中心来自高保真同页顶部分段,在控制台菜单层拆成两个独立入口。
 * PC 端只保留 H5 签到与里程碑页,不再暴露独立里程碑入口。
 * 三类弹窗:OperationConfirmModal(操作确认,显式 edit 契约)/ KConfirmModal(普通确认,复用 K 域原语)/ Drawer。
 * H1-H9 有效数据源统一走后端 /api/admin/growth/*,历史 platform-config 本地状态不再作为数据源。
 * H9 历史数据展示设置整组原子写；正式 App 对外事实另读服务端实测聚合。
 * amplifies 仅放大流出方向(放松 dial / 升奖励 / 升概率 / 升 NEX 奖励 / 降门槛 / 真实奖)。
 * 统一来源:后端 /api/admin/growth/* 读模型。
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import "./h-domain.css";
import { RdPage } from "@/app/components/rd";
import { OperationConfirmModal, useToast } from "./design-kit";
import { DomainHeader, type DomainViewMeta } from "./domain-header";
import { KConfirmModal } from "./k-tabs/confirm-modal";
import H1Phase from "./h-tabs/h1-phase";
import H2Trial from "./h-tabs/h2-trial";
import H3QuestTasks from "./h-tabs/h3-quest-tasks";
import H4LegacyCenter from "./h-tabs/h4-legacy-center";
import H5DailyMilestones from "./h-tabs/h5-daily-milestones";
import H7VoucherConfig from "./h-tabs/h7-voucher-config";
import H8ReferralRewards from "./h-tabs/h8-referral-rewards";
import H9PublicStats from "./h-tabs/h9-public-stats";
import H4Promotions from "./h-tabs/h4-promotions";
import type { ConfirmReq, HCtx, H6Ctx, ActionConfirmReq } from "./h-tabs/types";
import { describeH1Schedule, h6ReasonLength, type H1RhythmOverview } from "@/lib/admin/h-client";
import { h6Access } from "@/lib/admin/h6-contract";
import { displayAdminError } from "@/lib/admin/error-messages";
import { useAdminAuth } from "@/lib/store/admin-auth";

/** L2 映射:H3/H4 分别渲染高保真里的任务分段/活动分段;H5 承载签到与里程碑。 */
const FOLD: Record<string, string> = { H1: "H1", H2: "H2", H3: "H3", H4: "H4", H5: "H5", H6: "H6", H7: "H7", H8: "H8", H9: "H9" };

// ui-h6-list 接入时由 ./h-tabs/h6-gift-codes 同签名组件替换。
function H6GiftCodes({ ctx }: { ctx: H6Ctx }) {
  return ctx.access.read ? <div data-module="H6" /> : null;
}

export function HDomainView({ meta }: { meta: DomainViewMeta }) {
  const [toastNode, setToast] = useToast();
  const access = useAdminAuth(useShallow((state) => [state.authEpoch, state.session?.role, ...(state.session?.authorities ?? [])]));
  const tab = useMemo(() => FOLD[meta.l2Id] ?? "H1", [meta.l2Id]);
  const giftSession = useAdminAuth(state => tab === "H6" ? state.session : null);
  const [rhythm, setRhythm] = useState<H1RhythmOverview | null>(null);
  const [mc, setActionConfirm] = useState<ActionConfirmReq | null>(null);
  // 页签自己关框时记下来：框关了才需要轻提示，框开着错误就写在框里。
  const openConfirm = useRef<ActionConfirmReq | null>(null);
  openConfirm.current = mc;
  const [cf, setCf] = useState<ConfirmReq | null>(null);
  const can = useCallback((authority: string) => {
    return access[1] === "superadmin" || access[1] === "super" || access.slice(2).includes(authority);
  }, [access]);

  const ctx: HCtx = {
    toast: setToast,
    openActionConfirm: (req) => { openConfirm.current = req; setActionConfirm(req); },
    currentActionConfirm: () => openConfirm.current,
    confirmOpen: !!mc,
    openConfirm: setCf,
    closeConfirm: (req) => setCf(current => !req || current === req ? null : current),
    can,
  };

  const right = tab === "H1" && rhythm
    ? <span className="f-live"><span className="dot" />{`${rhythm.currentPhase} · 第 ${rhythm.currentMonth}/${rhythm.totalMonths} 月 · ${describeH1Schedule(rhythm.schedule)}`}</span>
    : null;

  const page = (
    <>
      {tab !== "H4" && tab !== "H2" && tab !== "H1" && tab !== "H3" && tab !== "H5" && tab !== "H6" && tab !== "H7" && tab !== "H8" && tab !== "H9" && <DomainHeader {...meta} right={right} />}


      {tab === "H1" && <H1Phase ctx={ctx} onRhythmChange={setRhythm} />}
      {tab === "H2" && <H2Trial ctx={ctx} />}
      {tab === "H3" && <H3QuestTasks ctx={ctx} />}
      {tab === "H4" && <H4Promotions ctx={ctx} legacy={(section, go) => <H4LegacyCenter ctx={ctx} section={section} onSection={go} />} />}
      {tab === "H5" && <H5DailyMilestones ctx={ctx} />}
      {tab === "H6" && <H6GiftCodes ctx={{
        access: h6Access(giftSession),
        toast: ctx.toast,
        openActionConfirm: ctx.openActionConfirm,
        confirmOpen: ctx.confirmOpen,
        currentActionConfirm: ctx.currentActionConfirm,
      }} />}
      {tab === "H7" && <H7VoucherConfig ctx={ctx} />}
      {tab === "H8" && <H8ReferralRewards ctx={ctx} />}
      {tab === "H9" && <H9PublicStats ctx={ctx} />}

      {mc && (
        <OperationConfirmModal key={mc.formKey} initialReason={mc.initialReason} initialRejection={mc.initialRejection} briefKind={mc.briefKind} icon={mc.icon}
          action={mc.action}
          title={mc.title}
          detail={mc.detail}
          amplifies={mc.amplifies}
          edit={mc.edit}
          businessForm={mc.businessForm}
          facts={mc.facts}
          content={mc.content}
          effect={mc.effect}
          confirmLabel={mc.confirmLabel}
          confirmLabelForValue={mc.confirmLabelForValue}
          confirmTone={mc.confirmTone}
          statedBrief={mc.statedBrief}
          coverageCheck={mc.coverageCheck}
          coverageLead={mc.coverageLead}
          reasonPlaceholder={mc.reasonPlaceholder}
          reasonPolicyOptional={mc.reasonPolicyOptional}
          inlineApproval={mc.inlineApproval}
          measureReason={tab === "H6" ? h6ReasonLength : undefined}
          reasonMin={mc.inlineApproval || tab === "H6" ? mc.reasonMin : undefined}
          reasonMax={mc.inlineApproval || tab === "H6" ? mc.reasonMax : undefined}
          getPendingReason={mc.inlineApproval || tab === "H4" || tab === "H6" || tab === "H9" ? mc.getPendingReason : undefined}
          getPendingRecovery={mc.getPendingRecovery}
          blockedReason={tab === "H2" || tab === "H4" || tab === "H6" || tab === "H9" ? mc.blockedReason : undefined}
          getPendingBusinessValue={tab === "H4" ? mc.getPendingBusinessValue : undefined}
          completionCopy={mc.inlineApproval ? mc.completionCopy : undefined}
          onClose={() => { mc.onDismiss?.(); setActionConfirm(current => current === mc ? null : current); }}
          onConfirm={async (reason, newValue, businessValue) => {
            try {
              await mc.run(reason, newValue, businessValue);
              setActionConfirm(current => current === mc ? null : current);
            } catch (error) {
              // 错误只写在框里，不再弹同一句（S01）；页签自己把框关了时才用轻提示告诉运营。
              if (tab !== "H2" && openConfirm.current !== mc) setToast(error instanceof Error ? displayAdminError(error) : "操作失败");
              throw error;
            }
          }}
        />
      )}
      {cf && <KConfirmModal key={cf.formKey} req={cf} onClose={() => setCf(current => current === cf ? null : current)} />}
      {toastNode}
    </>
  );
  if (tab === "H2" || tab === "H1" || tab === "H3" || tab === "H4" || tab === "H5" || tab === "H6" || tab === "H7" || tab === "H8" || tab === "H9") return <RdPage className="hdom">{page}</RdPage>;

  return <div className={tab === "H4" ? "hdom" : "dkpage hdom"}>{page}</div>;
}

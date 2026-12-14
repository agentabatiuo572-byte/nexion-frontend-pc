"use client";

import { useCallback, useMemo, useState } from "react";
import { useVerifiedRelease } from "../verified-release";
import type { H6ListHooks } from "./h6-gift-codes";
import { H6GiftCodesWorkspace } from "./h6-detail-controller";
import {
  H6CreateBanner,
  H6_CREATE_PENDING_LOCK_REASON,
  type H6CreateBannerState,
} from "./h6-create-banners";
import { H6CreateDrawer, type H6CreateSubmitPayload } from "./h6-create-drawer";
import type { H6Ctx } from "./types";

/**
 * H6「礼品码」建批宿主：将新建批次抽屉、提交审批确认框与顶部结果/未知横幅接到列表页的 H6ListHooks。
 * 写操作请求、本地待确认持久化（pending-mutation-store）、重放与查回结果判定均保留「待接线」占位，由后续 Codex 接线。
 */
export function H6CreateHost({
  ctx,
  hooks,
  initialBanner = null,
}: {
  ctx: H6Ctx;
  /** 外部（如并行的批次详情模块）可透传其余 hooks，与建批槽位合并。 */
  hooks?: H6ListHooks;
  /** 可选初始横幅状态（待接线：后续由 pending-mutation-store 初始化未确认建批记录）。 */
  initialBanner?: H6CreateBannerState | null;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [banner, setBanner] = useState<H6CreateBannerState | null>(initialBanner);
  const release = useVerifiedRelease(ctx.toast);

  const isCreateUnknown = banner?.kind === "unknown" || banner?.kind === "unknown-miss";
  const createPendingReason =
    hooks?.createPendingReason ?? (isCreateUnknown ? H6_CREATE_PENDING_LOCK_REASON : null);

  const handleOpenCreate = useCallback(() => {
    if (createPendingReason) return;
    setCreateOpen(true);
  }, [createPendingReason]);

  // 待接线：提交建批审批（发前 remember pending-mutation-store，调 createH6Batch，成功置 banner=submitted 并递增 refreshToken，网络/5xx 置 banner=unknown）。
  const handleSubmitBatch = useCallback(
    async (_payload: H6CreateSubmitPayload) => {
      ctx.toast("建批提交审批接口待接线", "info");
    },
    [ctx],
  );

  // 待接线：只读查询原建批操作（调 fetchA2ProposalByKey(commandKey, true, "metadata")，核实 mine/operationCode/obj/batchId/status 后切 unknown-found 或 unknown-miss）。
  const handleQueryOriginal = useCallback(
    (_commandKey: string) => {
      ctx.toast("查询原建批操作待接线", "info");
    },
    [ctx],
  );

  // OP-153：超过 24 小时且明确查无后打开核实弹窗，勾选「我已核实原操作的结果」才解除本标签页记录（不重发）。
  const handleRequestRelease = useCallback(
    (item: Extract<H6CreateBannerState, { kind: "unknown-miss" }>) => {
      release.ask({
        operation: "提交新批次审批",
        targetLabel: "批次内容",
        target: item.summary,
        expiredNotFound: true,
        createdAt: item.submittedAt,
        getSnapshot: () => item.commandKey,
        release: () => {
          // 待接线：从 pending-mutation-store 清除对应 commandKey 后清空 banner 解锁新建按钮。
          setBanner(null);
          return true;
        },
      });
    },
    [release],
  );

  const highlightedBatchId =
    hooks?.selectedBatchId
    ?? (banner && (banner.kind === "submitted" || banner.kind === "unknown-found")
      ? banner.batchId
      : null);

  const topNotice = useMemo(() => {
    if (hooks?.topNotice) return hooks.topNotice;
    if (!banner) return undefined;
    return (
      <H6CreateBanner
        banner={banner}
        onQueryOriginal={handleQueryOriginal}
        onRequestRelease={handleRequestRelease}
        onDismiss={
          banner.kind === "submitted" || banner.kind === "unknown-found"
            ? () => setBanner(null)
            : undefined
        }
      />
    );
  }, [hooks?.topNotice, banner, handleQueryOriginal, handleRequestRelease]);

  const mergedHooks: H6ListHooks = {
    ...hooks,
    onOpenCreate: hooks?.onOpenCreate ?? handleOpenCreate,
    createPendingReason,
    topNotice,
    selectedBatchId: highlightedBatchId,
  };

  return (
    <>
      <H6GiftCodesWorkspace ctx={ctx} externalHooks={mergedHooks} />
      <H6CreateDrawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        ctx={ctx}
        onSubmitBatch={handleSubmitBatch}
      />
      {release.dialog}
    </>
  );
}

"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useState } from "react";
import { useToast } from "@/app/components/domain-views/design-kit";
import { imToolLabel } from "@/app/components/domain-views/m-tabs/m-im-views";
import { useSelfInviteCode } from "@/app/components/domain-views/m-tabs/m1-invite-code";
import { m1CustomerCode } from "@/app/components/domain-views/m-tabs/m1-customer-code";
import { bulkPendingSummaries } from "@/app/components/domain-views/m-tabs/support-bulk-composer";
import { useSelfAvatarHost } from "@/app/components/shell/self-avatar-host";
import { fetchSelfProfile } from "@/lib/admin/a1-client";
import { avatarDrafts, selfAvatarCommands } from "@/lib/admin/account-avatar-pending";
import { businessListTime } from "@/lib/admin/business-time";
import { displayAdminError } from "@/lib/admin/error-messages";
import { pendingPaymentReleases } from "@/lib/admin/payment-password-client";
import { maintenanceCommands } from "@/lib/admin/support-maintenance-commands";
import { isSupportSelfAccountMismatch } from "@/lib/admin/support-self-contract";
import { checkSupportSelfSession, reportSupportSelfReadMismatch, SELF_READ_SESSION_CHANGED } from "@/lib/admin/support-self-session";
import { supportHomeM1Href } from "@/lib/nav/support-home";
import type { SupportHomeEntryProps } from "../home-context";
import { homeFailureDetail, useSupportRead, type SupportHomeScope } from "../use-support-read";
import type { PersonalInviteCodeData, PersonalProfileCardProps, PersonalRecoveryItem } from "./types";

function useInviteProps(model: ReturnType<typeof useSelfInviteCode>): PersonalInviteCodeData {
  const { pending, terminal, error, view, busy, reading } = model;
  const [replaying, setReplaying] = useState(false);
  const [checked, setChecked] = useState(false);
  const resetConfirmation = useEffectEvent(() => {
    model.setConfirming(false);
    model.verifiedRelease.inline?.cancel();
    if (model.canReplay) model.setError("");
    setChecked(false);
  });
  useLayoutEffect(() => { resetConfirmation(); }, []);
  if (model.denied) return { status: "denied", deniedReason: error };
  const rejection = pending?.replayRejection && !terminal && !pending.receiptAccountPending
    ? displayAdminError(pending.replayRejection) : undefined;
  if (pending) return {
    status: "pending", pendingReconciling: busy && !replaying, pendingReplaying: replaying,
    pendingLabel: terminal || pending.receiptAccountPending ? "待核对" : undefined,
    reconcileLabel: pending.receiptAccountPending ? "重新核对" : undefined,
    pendingMessage: rejection
      ? `按原操作重试已被拒绝。原操作结果仍需核实。${rejection}${error && error !== rejection ? ` ${error}` : ""}`
      : error || (pending.receiptAccountPending ? "已收到原操作结果，当前登录账号还没核对上。"
        : terminal === "SUCCEEDED" ? `邀请码已${model.inviteAction}，最新的邀请码暂时读不到。`
        : terminal === "FAILED" ? "原操作没有生效，当前邀请码暂时读不到。" : undefined),
    onReconcile: !terminal || pending.receiptAccountPending ? () => {
      setChecked(true);
      return model.reconcile();
    } : undefined,
    onRefresh: terminal && !pending.receiptAccountPending && !busy ? model.reconcile : undefined,
    onReplay: (checked && model.canReplay) || replaying ? async () => {
      setReplaying(true);
      try { await model.replay(); } finally { setReplaying(false); }
    } : undefined,
    onRelease: !busy && !terminal && pending.replayRejection ? () => model.releaseRejected(pending) : undefined,
  };
  if (model.readFailed) return { status: "error", errorMessage: "邀请码加载失败，请重试", retrying: reading, onRetry: () => model.setReload(n => n + 1) };
  if (!view) return { status: "loading" };
  const { code, link } = view;
  if (!code) return { status: "empty", generating: busy || reading, onGenerate: () => void model.issue() };
  return { status: "ready", code, shareUrl: link, qrDataUrl: model.qr, resetting: busy || reading,
    onCopyCode: () => model.copy(code, "邀请码"), onCopyLink: link ? () => model.copy(link, "邀请链接") : undefined,
    onDownloadQr: model.qr ? () => model.saveQr(code) : undefined,
    onReset: () => {
      if (document.activeElement instanceof HTMLButtonElement) model.resetButton.current = document.activeElement;
      model.setError(""); model.setConfirming(true);
    } };
}

async function readProfile(actor: number, signal: AbortSignal) {
  try {
    const result = await fetchSelfProfile(actor, signal);
    if (!await checkSupportSelfSession(actor, signal, SELF_READ_SESSION_CHANGED)) throw new Error("SUPPORT_READ_SCOPE_INVALID");
    return result;
  } catch (error) {
    if (!signal.aborted && isSupportSelfAccountMismatch(error)) reportSupportSelfReadMismatch();
    throw error;
  }
}

function PersonalAvatar(props: { name: string; onClose: () => void }) {
  return useSelfAvatarHost({ ...props, returnLabel: "返回今日概览" });
}

function locateCard() {
  const card = document.getElementById("sh-my-card");
  card?.focus({ preventScroll: true });
  card?.scrollIntoView({ block: "center" });
}

export function usePersonalProfile(scope: SupportHomeScope, session: SupportHomeEntryProps["session"]) {
  const [, toast] = useToast();
  const [, revision] = useState(0);
  const [editing, setEditing] = useState(false);
  const actor = session.adminId;
  const read = useSupportRead(scope.key, scope.refreshKey, signal => readProfile(actor, signal));
  const invite = useSelfInviteCode(toast, scope.refreshKey);
  const inviteCode = useInviteProps(invite);
  useEffect(() => {
    const changed = () => revision(n => n + 1);
    window.addEventListener("m1-pending-changed", changed);
    window.addEventListener("self-avatar-changed", read.onRetry);
    if (window.location.hash === "#sh-my-card") {
      // 定位一次就去掉锚点，切回这个标签时保留原来的滚动位置。
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      locateCard();
    }
    return () => {
      window.removeEventListener("m1-pending-changed", changed);
      window.removeEventListener("self-avatar-changed", read.onRetry);
    };
  }, [read.onRetry]);
  const errorMessage = !invite.pending && !invite.denied && !invite.confirming ? invite.error : undefined;
  const [imCopyFailed, setImCopyFailed] = useState(false);

  const recovery: PersonalRecoveryItem[] = [];
  const add = (record: { commandKey: string; createdAt: number }, title: string, detail: string, inCard = false, customerId?: string, known = false) => {
    const href = !inCard && supportHomeM1Href(scope.state, scope.reach, { view: "customers", customerId });
    recovery.push({ id: record.commandKey, commandKey: record.commandKey, submittedAt: businessListTime(record.createdAt),
      title, detail, tagLabel: known ? "待核对" : undefined, actionKind: "link",
      action: inCard ? { label: "去「我的名片」核对", onClick: locateCard } : href ? { label: "去「我的客户」核对", href } : undefined });
  };
  const saved = selfAvatarCommands.list().find(row => row.actorId === actor);
  const drafts = avatarDrafts.list().filter(row => row.actorId === actor && row.scope === "self" && (!row.asset || row.cancelKey));
  if (saved) add(saved, "更换本人头像", saved.acknowledged ? "头像已保存，请刷新核对。" : "先查询上次保存结果。", true, undefined, saved.acknowledged);
  for (const row of drafts) add({ commandKey: row.cancelKey ?? row.commandKey, createdAt: row.cancelCreatedAt ?? row.createdAt },
    row.cancelKey ? "取消头像草稿" : "准备本人头像", "请在更换本人头像时核对原图片。", true);
  if (invite.pending) add(invite.pending, invite.pending.label, inviteCode.pendingMessage ?? "核对前不能分享邀请码。", true, undefined, !!invite.terminal || !!invite.pending.receiptAccountPending);
  for (const row of maintenanceCommands.list()) if (row.actorId === actor) add(row,
    row.payload.enabled ? "恢复主动维护" : "暂停主动维护", `客户 ${m1CustomerCode(row.payload.customerId)} · 原客户和理由已保留。`, false, row.payload.customerId);
  for (const row of pendingPaymentReleases(actor)) if (row.portKey.startsWith("support:")) add(row,
    "支付安全", `客户 ${m1CustomerCode(row.userId)} · 请先核对原操作。`, false, row.userId);
  for (const row of bulkPendingSummaries(actor)) add(row, row.title, "请在「我的客户」中核对群发原操作。");

  const { avatar, im } = read.data ?? {};
  const name = session.operator || session.username;
  const avatarAction = { label: "更换本人头像", onClick: () => setEditing(true) };
  const profile: PersonalProfileCardProps = {
    status: "ready", agent: { name, account: session.username }, inviteCode,
    errorMessage: errorMessage || (imCopyFailed ? "自动复制失败，请手动选择 IM 链接复制。" : undefined),
    avatarVersion: avatar?.avatarVersion,
    avatarUrl: avatar?.assetId ? "/api/admin/platform/accounts/self/avatar/content" : undefined,
    avatarAction: saved || drafts.length ? undefined : avatarAction,
    avatarRecovery: saved || drafts.length ? { message: saved?.acknowledged ? "头像已保存，请刷新核对。" : "上次头像操作结果未知，请先核对。",
      action: { ...avatarAction, label: saved ? "核对保存结果" : "核对头像草稿" } } : undefined,
    im: { status: !read.data ? read.status : !im ? "error" : im.imTool ? "ready" : "empty",
      emptyHint: scope.dual ? "客户点重要消息弹窗的按钮时，打不开你的 IM。请找超级管理员在「服务规则与话术 › 客服接待」填写。" : undefined,
      errorMessage: homeFailureDetail("IM 工具和链接加载失败", read.errorDetail), retrying: read.retrying, onRetry: read.onRetry,
      toolLabel: im?.imTool ? imToolLabel(im.imTool) : undefined, link: im?.imLink ?? undefined,
      onCopyLink: im?.imLink ? async () => {
        try { await navigator.clipboard.writeText(im.imLink!); setImCopyFailed(false); return true; }
        catch { setImCopyFailed(true); return false; }
      } : undefined },
  };
  return { profile, avatarVersion: avatar?.avatarVersion, recovery, loading: read.retrying || invite.reading || invite.busy,
    dialogs: <>{invite.confirmBox}{!invite.denied && invite.verifiedRelease.dialog}
      {editing && <PersonalAvatar name={name} onClose={() => setEditing(false)} />}</> };
}

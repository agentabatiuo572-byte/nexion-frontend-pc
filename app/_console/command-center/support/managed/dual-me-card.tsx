"use client";

import "../shared.css";
import "./managed.css";
import { Copy, Headset, Link2, Loader2, QrCode, RefreshCw, RotateCcw } from "lucide-react";
import {
  SupportActionButton,
  SupportAvatarBadge,
  SupportBlockMessage,
  SupportIconTile,
  SupportInlineNote,
} from "../primitives";
import type { ManagedDualMeCardProps } from "./types";

/**
 * 6. 兼任主管常开卡片「我的名片」横卡（PRD §4.6 / §3.8）。
 * 仅兼任主管（同时拥有 MANAGED 与 PERSONAL）展示；三栏横排（本人身份 | 外部联系方式 | 我的邀请码）。
 * 所有动作严格由 props 控制，不内置请求或权限判断；同时提供可选插槽供 impl-sup 直接挂载现有设置组件。
 */
export function ManagedDualMeCard({
  status = "ready",
  agent,
  roleLabel = "专属客服",
  subtitle = "你也是专属客服",
  avatarTone = 0,
  avatarUrl,
  avatarAction,
  avatarSlot,
  imStatus = "ready",
  imTool,
  imLink,
  imEmptyHint = "客户点重要消息弹窗的按钮时，打不开你的 IM。请找超级管理员在「服务规则与话术 › 客服接待」填写。",
  imErrorDetail = "外部联系方式加载失败",
  onRetryIm,
  retryingIm,
  imCopyAction,
  imSlot,
  inviteStatus = "ready",
  inviteCode,
  inviteLink,
  inviteShareUnconfiguredText = "未配置分享地址",
  inviteErrorDetail = "邀请码加载失败",
  onRetryInvite,
  retryingInvite,
  inviteGenerateAction,
  inviteCopyCodeAction,
  inviteQrAction,
  inviteCopyLinkAction,
  inviteResetAction,
  inviteNotice,
  inviteSlot,
  errorTitle = "我的名片加载失败",
  errorDetail = "其余内容照常显示；重试只重新加载我的名片",
  onRetry,
  retrying,
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: ManagedDualMeCardProps) {
  const heading = (
    <div className="sh-hd">
      <h2 className="sh-hd-title">
        <SupportIconTile icon={Headset} tone="teal" />
        <span>我的名片</span>
      </h2>
      {subtitle && <span className="sh-hd-sub">{subtitle}</span>}
    </div>
  );

  if (status === "loading") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="我的名片" aria-busy="true">
        {heading}
        <div className="sh-skl" style={{ height: 84 }} />
        <div className="sh-load-row">
          <Loader2 size={14} className="rd-spin" aria-hidden />
          <span>正在加载…</span>
        </div>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="我的名片">
        {heading}
        <SupportBlockMessage
          kind="error"
          icon={Headset}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={110}
        />
      </section>
    );
  }

  if (status === "unavailable") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="我的名片">
        {heading}
        <SupportBlockMessage
          kind="unavailable"
          icon={Headset}
          tone="teal"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={100}
        />
      </section>
    );
  }

  const displayName = agent.alias?.trim() ? `${agent.name} · ${agent.alias.trim()}` : agent.name;
  const fullNameTitle = [agent.name, agent.alias?.trim(), agent.account?.trim()].filter(Boolean).join(" · ");

  // ── 中栏：外部联系方式 ──
  let imEl;
  if (imSlot) {
    imEl = <div className="sh-sup-me-im">{imSlot}</div>;
  } else if (imStatus === "loading") {
    imEl = (
      <div className="sh-sup-me-im" aria-busy="true">
        <div className="sh-skl" style={{ height: 64 }} />
      </div>
    );
  } else if (imStatus === "error") {
    imEl = (
      <div className="sh-sup-me-im">
        <SupportInlineNote tone="danger" message={imErrorDetail} onRetry={onRetryIm} retrying={retryingIm} />
      </div>
    );
  } else if (imStatus === "empty" || (!imTool && !imLink)) {
    imEl = (
      <div className="sh-sup-me-im">
        <span className="sh-hd-sub">{imEmptyHint}</span>
      </div>
    );
  } else {
    imEl = (
      <div className="sh-sup-me-im">
        <div className="sh-sup-kv">
          <span className="sh-sup-kv-k">IM 工具</span>
          <span className="sh-sup-kv-v">{imTool || <span className="sh-nil">—</span>}</span>
          <span />
        </div>
        <div className="sh-sup-kv">
          <span className="sh-sup-kv-k">IM 链接</span>
          <span className="sh-sup-kv-v" title={imLink ?? undefined}>
            {imLink || <span className="sh-nil">—</span>}
          </span>
          {imLink && imCopyAction ? (
            <SupportActionButton action={imCopyAction} defaultSize="sm" icon={<Copy size={12} aria-hidden />} />
          ) : (
            <span />
          )}
        </div>
      </div>
    );
  }

  // ── 右栏：我的邀请码 ──
  let inviteEl;
  if (inviteSlot) {
    inviteEl = <div className="sh-sup-icode">{inviteSlot}</div>;
  } else if (inviteStatus === "loading") {
    inviteEl = (
      <div className="sh-sup-icode" aria-busy="true">
        <div className="sh-skl" style={{ height: 56 }} />
      </div>
    );
  } else if (inviteStatus === "error") {
    inviteEl = (
      <div className="sh-sup-icode" role="alert">
        <div className="sh-sup-icode-row">
          <span className="sh-sup-icode-k">我的邀请码</span>
          <span className="sh-sup-icode-link">{inviteErrorDetail}</span>
          {onRetryInvite && (
            <div className="sh-sup-icode-acts">
              <button
                type="button"
                className="sh-btn"
                data-size="sm"
                disabled={retryingInvite}
                onClick={onRetryInvite}
              >
                <RefreshCw size={11} aria-hidden />
                <span>{retryingInvite ? "重试中…" : "重试"}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  } else if (inviteStatus === "unavailable") {
    inviteEl = (
      <div className="sh-sup-icode">
        <div className="sh-sup-icode-row">
          <span className="sh-sup-icode-k">我的邀请码</span>
          <span className="sh-soon">暂未开放</span>
        </div>
      </div>
    );
  } else if (inviteStatus === "empty" || !inviteCode) {
    inviteEl = (
      <div className="sh-sup-icode">
        <div className="sh-sup-icode-row">
          <span className="sh-sup-icode-k">我的邀请码</span>
          <span className="sh-sup-icode-link">还没有邀请码</span>
          {inviteGenerateAction && (
            <div className="sh-sup-icode-acts">
              <SupportActionButton action={{ variant: "primary", ...inviteGenerateAction }} defaultSize="sm" />
            </div>
          )}
        </div>
      </div>
    );
  } else {
    inviteEl = (
      <div className="sh-sup-icode">
        <div className="sh-sup-icode-row">
          <span className="sh-sup-icode-k">我的邀请码</span>
          <span className="sh-sup-icode-code">{inviteCode}</span>
          <div className="sh-sup-icode-acts">
            <SupportActionButton action={inviteCopyCodeAction} defaultSize="sm" icon={<Copy size={12} aria-hidden />} />
            <SupportActionButton action={inviteQrAction} defaultSize="sm" icon={<QrCode size={12} aria-hidden />} />
          </div>
        </div>
        <div className="sh-sup-icode-row">
          <span className="sh-sup-icode-link" title={inviteLink ?? inviteShareUnconfiguredText}>
            {inviteLink ?? inviteShareUnconfiguredText}
          </span>
          <div className="sh-sup-icode-acts">
            {inviteLink && (
              <SupportActionButton
                action={inviteCopyLinkAction}
                defaultSize="sm"
                icon={<Link2 size={12} aria-hidden />}
              />
            )}
            <SupportActionButton
              action={inviteResetAction ? { variant: "ghost", ...inviteResetAction } : undefined}
              defaultSize="sm"
              icon={<RotateCcw size={12} aria-hidden />}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label="我的名片">
      {heading}
      <div className="sh-sup-mes">
        <div className="sh-sup-me">
          <SupportAvatarBadge
            name={agent.name}
            toneIndex={avatarTone}
            size={56}
            avatarUrl={avatarUrl}
          />
          <div className="sh-sup-me-meta">
            <b className="sh-sup-me-name" title={fullNameTitle}>
              {displayName}
            </b>
            {agent.account && <span className="sh-code">{agent.account}</span>}
            <span className="sh-sup-me-role">
              <Headset size={12} aria-hidden />
              <span>{roleLabel}</span>
            </span>
          </div>
          {avatarSlot ? (
            <div className="sh-sup-me-act">{avatarSlot}</div>
          ) : (
            avatarAction && (
              <div className="sh-sup-me-act">
                <SupportActionButton action={avatarAction} defaultSize="md" />
              </div>
            )
          )}
        </div>
        {imEl}
        {inviteEl}
      </div>
      {inviteNotice && (
        <SupportInlineNote
          tone={inviteNotice.tone ?? "warn"}
          message={inviteNotice.message}
          onRetry={inviteNotice.onRetry}
          retrying={inviteNotice.retrying}
        />
      )}
    </section>
  );
}

"use client";

import "./personal.css";
import { useState } from "react";
import {
  AlertTriangle,
  Copy,
  Download,
  Headset,
  Link2,
  Loader2,
  QrCode,
  RefreshCw,
  RotateCw,
  Search,
} from "lucide-react";
import { Modal } from "@/app/components/rd";
import {
  SupportActionButton,
  SupportAvatarBadge,
  SupportBlockMessage,
  SupportIconTile,
  SupportInlineNote,
} from "../primitives";
import type {
  PersonalImContactState,
  PersonalInviteCodeData,
  PersonalProfileCardProps,
} from "./types";

function ProfileImBlock({ im }: { im: PersonalImContactState }) {
  const [copied, setCopied] = useState(false);

  if (im.status === "loading") {
    return (
      <div className="sh-load-row" aria-busy="true">
        <Loader2 size={13} className="rd-spin" aria-hidden />
        <span>正在加载 IM 工具和链接…</span>
      </div>
    );
  }

  if (im.status === "error") {
    return (
      <SupportInlineNote
        tone="danger"
        message={im.errorMessage ?? "IM 工具和链接加载失败"}
        onRetry={im.onRetry}
        retrying={im.retrying}
      />
    );
  }

  if (im.status === "unavailable") {
    return (
      <div className="shp-kv">
        <span className="shp-kv-k">IM 工具</span>
        <span className="sh-soon" style={{ justifySelf: "start" }}>
          暂未开放
        </span>
        <span />
      </div>
    );
  }

  if (im.status === "empty") {
    return (
      <div className="shp-im-empty" role="status">
        <span className="sh-tag" data-tone="warn">
          未填
        </span>
        <span>
          {im.emptyHint ??
            "客户点重要消息弹窗的按钮时，打不开你的 IM。请找负责你所在组的客服主管或超级管理员在「服务规则与话术 › 客服接待」填写。"}
        </span>
      </div>
    );
  }

  const handleCopy = async () => {
    if (await im.onCopyLink?.() === false) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="shp-im-list" aria-label="外部联系方式">
      <div className="shp-kv">
        <span className="shp-kv-k">IM 工具</span>
        <span className="shp-kv-v">{im.toolLabel ?? "—"}</span>
        <span />
      </div>
      <div className="shp-kv">
        <span className="shp-kv-k">IM 链接</span>
        <span className="shp-kv-v" title={im.link ?? undefined}>
          {im.link ?? "—"}
        </span>
        {im.link && im.onCopyLink && (
          <button
            type="button"
            className="sh-btn"
            data-size="sm"
            aria-label="复制 IM 链接"
            onClick={handleCopy}
          >
            <Copy size={12} aria-hidden />
            <span>{copied ? "已复制" : "复制链接"}</span>
          </button>
        )}
      </div>
    </div>
  );
}

function ProfileInviteBlock({ inviteCode }: { inviteCode: PersonalInviteCodeData }) {
  const [qrOpen, setQrOpen] = useState(false);
  const [copiedKind, setCopiedKind] = useState<"code" | "link" | null>(null);

  const markCopied = async (kind: "code" | "link", fn?: PersonalInviteCodeData["onCopyCode"]) => {
    if (await fn?.() === false) return;
    setCopiedKind(kind);
    window.setTimeout(() => setCopiedKind((cur) => (cur === kind ? null : cur)), 1400);
  };

  if (inviteCode.status === "loading") {
    return (
      <div className="shp-icode" aria-busy="true">
        <div className="shp-icode-row">
          <span className="shp-invite-k">我的邀请码</span>
          <span className="shp-icode-note">正在加载邀请码…</span>
        </div>
      </div>
    );
  }

  if (inviteCode.status === "denied") {
    return (
      <div className="shp-icode" role="alert">
        <span className="shp-invite-k">我的邀请码</span>
        <span className="shp-icode-note">
          {inviteCode.deniedReason ?? "当前账号没有有效的个人服务资格，不能管理邀请码"}
        </span>
      </div>
    );
  }

  if (inviteCode.status === "unavailable") {
    return (
      <div className="shp-icode">
        <div className="shp-icode-row">
          <span className="shp-invite-k">我的邀请码</span>
          <span className="sh-soon">暂未开放</span>
        </div>
      </div>
    );
  }

  if (inviteCode.status === "error") {
    return (
      <div className="shp-icode" role="alert">
        <div className="shp-icode-row">
          <span className="shp-invite-k">我的邀请码</span>
          <div className="shp-icode-acts">
            {inviteCode.onRetry && (
              <button
                type="button"
                className="sh-btn"
                data-size="sm"
                disabled={inviteCode.retrying}
                onClick={inviteCode.onRetry}
              >
                {inviteCode.retrying ? (
                  <Loader2 size={12} className="rd-spin" aria-hidden />
                ) : (
                  <RefreshCw size={12} aria-hidden />
                )}
                <span>{inviteCode.retrying ? "重试中…" : "重试"}</span>
              </button>
            )}
          </div>
        </div>
        <span className="shp-icode-note">
          {inviteCode.errorMessage ?? "暂时无法读取邀请码，请重试"}
        </span>
      </div>
    );
  }

  if (inviteCode.status === "pending") {
    return (
      <div className="shp-icode" data-pending="" role="status">
        <div className="shp-icode-row">
          <span className="shp-invite-k">我的邀请码</span>
          <span className="sh-tag" data-tone="warn">
            {inviteCode.pendingLabel ?? "结果未知"}
          </span>
        </div>
        <span className="shp-icode-note">
          {inviteCode.pendingMessage ??
            "上次操作邀请码结果未知；查到结果前不能复制，也不显示链接和二维码"}
        </span>
        <div className="shp-icode-row">
          {inviteCode.onReconcile && (
            <button
              type="button"
              className="sh-btn"
              data-size="sm"
              disabled={inviteCode.pendingReconciling || inviteCode.pendingReplaying}
              onClick={inviteCode.onReconcile}
            >
              <Search size={12} aria-hidden />
              <span>{inviteCode.pendingReconciling ? "查询中…" : inviteCode.reconcileLabel ?? "查询原操作"}</span>
            </button>
          )}
          {inviteCode.onReplay && (
            <button
              type="button"
              className="sh-btn"
              data-size="sm"
              disabled={inviteCode.pendingReplaying || inviteCode.pendingReconciling}
              onClick={inviteCode.onReplay}
            >
              <span>{inviteCode.pendingReplaying ? "重试中…" : "按原操作重试"}</span>
            </button>
          )}
          {inviteCode.onRefresh && (
            <button type="button" className="sh-btn" data-size="sm" onClick={inviteCode.onRefresh}>
              <RefreshCw size={12} aria-hidden />
              <span>刷新邀请码</span>
            </button>
          )}
          {inviteCode.onRelease && (
            <button
              type="button"
              className="sh-btn"
              data-size="sm"
              data-variant="ghost"
              onClick={inviteCode.onRelease}
            >
              <span>核实后解除</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (inviteCode.status === "empty" || !inviteCode.code) {
    return (
      <div className="shp-icode">
        <div className="shp-icode-row">
          <span className="shp-invite-k">我的邀请码</span>
          <div className="shp-icode-acts">
            {inviteCode.onGenerate && (
              <button
                type="button"
                className="sh-btn"
                data-size="sm"
                data-variant="primary"
                disabled={inviteCode.generating}
                aria-busy={inviteCode.generating || undefined}
                onClick={inviteCode.onGenerate}
              >
                {inviteCode.generating && <Loader2 size={12} className="rd-spin" aria-hidden />}
                <span>{inviteCode.generating ? "生成中…" : "生成邀请码"}</span>
              </button>
            )}
          </div>
        </div>
        <span className="shp-icode-note">生成后可以复制邀请码、链接或二维码发给新客户</span>
      </div>
    );
  }

  const hasShareUrl = Boolean(inviteCode.shareUrl);
  const handleQrClick = () => {
    if (inviteCode.onOpenQr) inviteCode.onOpenQr();
    else setQrOpen(true);
  };

  return (
    <>
      <div className="shp-icode" aria-label="我的邀请码">
        <div className="shp-icode-row">
          <span className="shp-invite-k">我的邀请码</span>
          <span className="shp-icode-cb">{inviteCode.code}</span>
          <div className="shp-icode-acts">
            {inviteCode.onCopyCode && (
              <button
                type="button"
                className="sh-btn"
                data-size="sm"
                onClick={() => markCopied("code", inviteCode.onCopyCode)}
              >
                <Copy size={12} aria-hidden />
                <span>{copiedKind === "code" ? "已复制" : "复制码"}</span>
              </button>
            )}
            {hasShareUrl && (inviteCode.onOpenQr || inviteCode.onDownloadQr || inviteCode.qrDataUrl) && (
              <button type="button" className="sh-btn" data-size="sm" onClick={handleQrClick}>
                <QrCode size={12} aria-hidden />
                <span>二维码</span>
              </button>
            )}
          </div>
        </div>

        <div className="shp-icode-row">
          {hasShareUrl ? (
            <span className="shp-icode-ln" title={inviteCode.shareUrl ?? undefined}>
              {inviteCode.shareUrl}
            </span>
          ) : (
            <span className="shp-icode-note">分享地址未配置，暂时只能复制邀请码</span>
          )}
          <div className="shp-icode-acts">
            {hasShareUrl && inviteCode.onCopyLink && (
              <button
                type="button"
                className="sh-btn"
                data-size="sm"
                onClick={() => markCopied("link", inviteCode.onCopyLink)}
              >
                <Link2 size={12} aria-hidden />
                <span>{copiedKind === "link" ? "已复制" : "复制链接"}</span>
              </button>
            )}
            {inviteCode.onReset && (
              <button
                type="button"
                className="sh-btn"
                data-size="sm"
                data-variant="ghost"
                disabled={inviteCode.resetting}
                onClick={inviteCode.onReset}
              >
                <RotateCw size={12} aria-hidden />
                <span>{inviteCode.resetting ? "重置中…" : "重置"}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {qrOpen && (
        <Modal onClose={() => setQrOpen(false)} title="我的邀请二维码" icon={QrCode}>
          <div className="shp-qr-modal-body">
            <div className="shp-qr-modal-box">
              {inviteCode.qrDataUrl ? (
                <img src={inviteCode.qrDataUrl} alt={`邀请二维码 ${inviteCode.code}`} width={164} height={164} />
              ) : (
                <QrCode size={112} strokeWidth={1.4} aria-hidden />
              )}
            </div>
            <span className="shp-icode-cb">{inviteCode.code}</span>
            {inviteCode.shareUrl && <span className="shp-icode-note">{inviteCode.shareUrl}</span>}
            {inviteCode.onDownloadQr && (
              <button type="button" className="sh-btn" data-variant="primary" onClick={inviteCode.onDownloadQr}>
                <Download size={13} aria-hidden />
                <span>保存二维码</span>
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

/**
 * 常开卡片 · 我的名片（PRD §3.8 / 附录 A.1）。
 * 包含本人头像与 A1 花名标识、外部联系方式（IM 工具与链接）、我的邀请码（生成 / 复制 / 二维码 / 重置 / 结果未知恢复）；
 * 同时支持常规卡片（layout="card"）与横条形态（layout="strip"）。
 */
export function PersonalProfileCard({
  status,
  title = "我的名片",
  subtitle,
  layout = "card",
  agent,
  avatarTone = 0,
  avatarUrl,
  avatarVersion,
  roleLabel = "专属客服",
  avatarAction,
  avatarRecovery,
  im,
  inviteCode,
  errorMessage,
  onRetry,
  retrying,
  errorTitle = "我的名片加载失败",
  errorDetail = "其余内容照常显示；重试只重新加载名片资料",
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: PersonalProfileCardProps) {
  const header = (
    <div className="sh-hd">
      <h2 className="sh-hd-title">
        <SupportIconTile icon={Headset} tone="teal" />
        <span>{title}</span>
      </h2>
      {subtitle && <span className="sh-hd-sub">{subtitle}</span>}
    </div>
  );

  if (status === "loading") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title} aria-busy="true">
        {header}
        <div className="sh-skl" style={{ height: 200 }} />
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="error"
          icon={Headset}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={180}
        />
      </section>
    );
  }

  if (status === "unavailable") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="unavailable"
          icon={Headset}
          tone="teal"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={180}
        />
      </section>
    );
  }

  const displayName = agent.alias ? `${agent.name} · ${agent.alias}` : agent.name;
  const fullNameTitle = [agent.name, agent.alias, agent.account].filter(Boolean).join(" · ");

  const identityEl = (
    <div className="shp-me">
      <SupportAvatarBadge name={agent.name} toneIndex={avatarTone} size={56} avatarUrl={avatarUrl} avatarVersion={avatarVersion} />
      <div className="shp-me-info">
        <b className="shp-me-name" title={fullNameTitle}>
          {displayName}
        </b>
        {agent.account && <span className="sh-code">{agent.account}</span>}
        <span className="sh-tag" data-tone="violet" style={{ alignSelf: "flex-start" }}>
          <Headset size={12} aria-hidden />
          <span>{roleLabel}</span>
        </span>
      </div>
      {avatarAction && (
        <div className="shp-me-act">
          <SupportActionButton action={avatarAction} defaultSize="sm" />
        </div>
      )}
    </div>
  );

  const recoveryEl = avatarRecovery && (
    <div className="shp-av-recov" data-tone={avatarRecovery.tone ?? "warn"} role="status">
      <div className="shp-av-recov-top">
        <AlertTriangle size={13} aria-hidden />
        <span>{avatarRecovery.message}</span>
      </div>
      {(avatarRecovery.action || avatarRecovery.secondaryAction) && (
        <div className="shp-av-recov-acts">
          <SupportActionButton action={avatarRecovery.action} defaultSize="sm" />
          <SupportActionButton action={avatarRecovery.secondaryAction} defaultSize="sm" />
        </div>
      )}
    </div>
  );

  if (layout === "strip") {
    return (
      <section id="sh-my-card" tabIndex={-1} className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        {recoveryEl}
        <div className="shp-me-strip">
          {identityEl}
          <ProfileImBlock im={im} />
          <ProfileInviteBlock inviteCode={inviteCode} />
        </div>
      </section>
    );
  }

  return (
    <section id="sh-my-card" tabIndex={-1} className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
      {header}
      {identityEl}
      {recoveryEl}
      <ProfileImBlock im={im} />
      <ProfileInviteBlock inviteCode={inviteCode} />
      {errorMessage && <SupportInlineNote tone="danger" message={errorMessage} />}
    </section>
  );
}

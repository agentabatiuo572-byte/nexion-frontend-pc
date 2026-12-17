"use client";

import "./personal.css";
import { useRef, useState, type KeyboardEvent } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Hourglass,
  Link2,
  Loader2,
  Monitor,
  Moon,
  QrCode,
  RefreshCw,
  UserPlus,
  Users,
  Volume2,
  Wrench,
} from "lucide-react";
import { Explain, Modal } from "@/app/components/rd";
import { fmtNum } from "@/lib/format";
import {
  SupportActionButton,
  SupportAvatarBadge,
  SupportBlockMessage,
  SupportIconTile,
  SupportInlineNote,
  SupportNavLink,
} from "../primitives";
import { SupportWaitLane } from "../wait-lane";
import type { SupportTodoReason } from "../types";
import type {
  PersonalInviteCodeData,
  PersonalTodoFilterKey,
  PersonalTodoPanelProps,
} from "./types";

const FILTER_META: readonly {
  key: PersonalTodoFilterKey;
  label: string;
  dotColor?: "reply" | "first" | "due";
}[] = [
  { key: "all", label: "全部" },
  { key: "reply", label: "待回复", dotColor: "reply" },
  { key: "first", label: "首次待联系", dotColor: "first" },
  { key: "due", label: "待维护", dotColor: "due" },
];

const REASON_META: Record<SupportTodoReason, { color: "reply" | "first" | "due"; label: string }> = {
  reply: { color: "reply", label: "待回复" },
  first: { color: "first", label: "首次待联系" },
  due: { color: "due", label: "待维护" },
};

function NewAdvisorInviteBox({ inviteCode }: { inviteCode: PersonalInviteCodeData }) {
  const [qrOpen, setQrOpen] = useState(false);

  if (inviteCode.status === "loading") {
    return (
      <div className="shp-invite" data-compact="" aria-busy="true">
        <div className="shp-invite-meta">
          <span className="shp-invite-k">我的邀请码</span>
          <span className="shp-invite-url">正在加载邀请码…</span>
        </div>
        <Loader2 size={16} className="rd-spin" aria-hidden />
      </div>
    );
  }

  if (inviteCode.status === "denied") {
    return (
      <div className="shp-invite" data-compact="" role="alert">
        <div className="shp-invite-meta">
          <span className="shp-invite-k">我的邀请码</span>
          <span className="shp-invite-url">
            {inviteCode.deniedReason ?? "当前账号没有有效的个人服务资格，不能管理邀请码"}
          </span>
        </div>
      </div>
    );
  }

  if (inviteCode.status === "unavailable") {
    return (
      <div className="shp-invite" data-compact="">
        <div className="shp-invite-meta">
          <span className="shp-invite-k">我的邀请码</span>
          <span className="sh-soon" style={{ alignSelf: "flex-start" }}>
            暂未开放
          </span>
        </div>
      </div>
    );
  }

  if (inviteCode.status === "error") {
    return (
      <div className="shp-invite" data-compact="" role="alert">
        <div className="shp-invite-meta">
          <span className="shp-invite-k">我的邀请码</span>
          <span className="shp-invite-url">
            {inviteCode.errorMessage ?? "暂时无法读取邀请码，请重试"}
          </span>
        </div>
        {inviteCode.onRetry && (
          <button
            type="button"
            className="sh-btn"
            data-size="sm"
            disabled={inviteCode.retrying}
            onClick={inviteCode.onRetry}
          >
            {inviteCode.retrying ? <Loader2 size={12} className="rd-spin" aria-hidden /> : <RefreshCw size={12} aria-hidden />}
            <span>{inviteCode.retrying ? "重试中…" : "重试"}</span>
          </button>
        )}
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
          {inviteCode.pendingMessage ?? "上次邀请码操作结果未知；查到结果前不能复制，也不显示链接和二维码"}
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
          {(inviteCode.onRefresh || inviteCode.onRelease) && (
            <button type="button" className="sh-btn" data-size="sm" onClick={inviteCode.onRefresh ?? inviteCode.onRelease}>
              <span>{inviteCode.onRefresh ? "刷新邀请码" : "核实后解除"}</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (inviteCode.status === "empty" || !inviteCode.code) {
    return (
      <div className="shp-invite" data-compact="">
        <div className="shp-invite-meta">
          <span className="shp-invite-k">我的邀请码</span>
          <span className="shp-invite-url">生成后可以复制邀请码、链接或二维码发给新客户</span>
        </div>
        {inviteCode.onGenerate && (
          <button
            type="button"
            className="sh-btn"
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
    );
  }

  const hasShareUrl = Boolean(inviteCode.shareUrl);
  const handleQrClick = () => {
    if (inviteCode.onOpenQr) inviteCode.onOpenQr();
    else setQrOpen(true);
  };

  return (
    <>
      <div className="shp-invite" data-compact={hasShareUrl ? undefined : ""}>
        {hasShareUrl && (
          <div className="shp-qr" aria-hidden={!inviteCode.qrDataUrl}>
            {inviteCode.qrDataUrl ? (
              <img src={inviteCode.qrDataUrl} alt={`邀请二维码 ${inviteCode.code}`} width={64} height={64} />
            ) : (
              <QrCode size={48} strokeWidth={1.5} aria-hidden />
            )}
          </div>
        )}
        <div className="shp-invite-meta">
          <span className="shp-invite-k">我的邀请码</span>
          <span className="shp-invite-code">{inviteCode.code}</span>
          {hasShareUrl ? (
            <span className="shp-invite-url" title={inviteCode.shareUrl ?? undefined}>
              {inviteCode.shareUrl}
            </span>
          ) : (
            <span className="shp-invite-url">分享地址未配置，暂时只能复制邀请码</span>
          )}
        </div>
        <div className="shp-invite-acts">
          {inviteCode.onCopyCode && (
            <button type="button" className="sh-btn" data-variant="primary" onClick={inviteCode.onCopyCode}>
              <Copy size={13} aria-hidden />
              <span>复制码</span>
            </button>
          )}
          {hasShareUrl && inviteCode.onCopyLink && (
            <button type="button" className="sh-btn" onClick={inviteCode.onCopyLink}>
              <Link2 size={13} aria-hidden />
              <span>复制链接</span>
            </button>
          )}
          {hasShareUrl && (inviteCode.onOpenQr || inviteCode.onDownloadQr || inviteCode.qrDataUrl) && (
            <button type="button" className="sh-btn" onClick={handleQrClick}>
              <QrCode size={13} aria-hidden />
              <span>二维码</span>
            </button>
          )}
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
 * 专属客服版 · 待处理（PRD §3.3）。
 * 会话类消息预览与等待时长按 PRD §6 写「读取于 HH:MM」，不写「截至」；
 * 等待轴直接复用 ui-shared 的 SupportWaitLane；所有操作入口由 props 控制（OP-133）。
 */
export function PersonalTodoPanel({
  status,
  title = "待处理",
  readAt,
  mode = "list",
  counts,
  activeFilter,
  onFilterChange,
  waitLane,
  alertSettings,
  timeoutPolicyError,
  staleNotice,
  reconnectNotice,
  rows,
  wideWait = false,
  dormantAction,
  inviteCode,
  viewAllLink,
  filterEmptyTitle = "这一类没有客户",
  filterEmptyDetail = "其他待办分类里还有客户，切到对应筛选查看",
  onRetry,
  retrying,
  errorTitle = "待办加载失败",
  errorDetail = "名单和人数都没有加载到，不代表没有客户在等",
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: PersonalTodoPanelProps) {
  const filterRef = useRef<HTMLDivElement>(null);

  const onFilterKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onFilterChange || status === "error" || status === "loading") return;
    const keys = FILTER_META.map((item) => item.key);
    const cur = keys.indexOf(activeFilter);
    if (cur < 0) return;
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (cur + 1) % keys.length;
    else if (event.key === "ArrowLeft") next = (cur - 1 + keys.length) % keys.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = keys.length - 1;
    if (next === null) return;
    event.preventDefault();
    onFilterChange(keys[next]);
    filterRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  const togglesEl = alertSettings && (
    <div className="shp-toggles">
      <button
        type="button"
        className="shp-tg"
        aria-pressed={alertSettings.soundEnabled}
        title="提示音"
        onClick={alertSettings.onToggleSound}
      >
        <Volume2 size={13} aria-hidden />
        <span>提示音</span>
      </button>
      <button
        type="button"
        className="shp-tg"
        aria-pressed={alertSettings.desktopEnabled}
        title={alertSettings.desktopHint ?? "桌面通知"}
        onClick={alertSettings.onToggleDesktop}
      >
        <Monitor size={13} aria-hidden />
        <span>桌面通知</span>
      </button>
    </div>
  );

  const timeLabel =
    status === "loading"
      ? null
      : status === "error"
        ? "当前 · —"
        : readAt
          ? `当前 · 读取于 ${readAt}`
          : "当前";

  const header = (
    <div className="sh-hd">
      <h2 className="sh-hd-title">
        <SupportIconTile icon={Hourglass} tone="warn" />
        <span>{title}</span>
      </h2>
      {togglesEl}
      <div className="sh-hd-end">{timeLabel && <span className="sh-asof">{timeLabel}</span>}</div>
    </div>
  );

  if (status === "loading") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title} aria-busy="true">
        {header}
        <div className="sh-skl" style={{ height: 32, width: 420, maxWidth: "100%" }} />
        <div className="sh-skl" style={{ height: 46 }} />
        <div className="sh-skl" style={{ height: 46 }} />
        <div className="sh-skl" style={{ height: 46 }} />
        <div className="sh-skl" style={{ height: 46 }} />
        <div className="sh-skl" style={{ height: 46 }} />
        <div className="sh-load-row">
          <Loader2 size={14} className="rd-spin" aria-hidden />
          <span>正在加载…</span>
        </div>
      </section>
    );
  }

  if (status === "unavailable") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        <SupportBlockMessage
          kind="unavailable"
          icon={Hourglass}
          tone="warn"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={160}
        />
      </section>
    );
  }

  /* ── 新客服：确证 0 绑定客户，突出我的邀请码（PRD §3.3） ── */
  const notices = <TodoNotices timeoutPolicyError={timeoutPolicyError} staleNotice={staleNotice} reconnectNotice={reconnectNotice} />;
  if (status === "ready" && mode === "newAdvisor") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        {notices}
        <div className="shp-newbie">
          <SupportBlockMessage
            kind="empty"
            icon={Users}
            tone="violet"
            title="还没有客户"
            detail="客户用你的邀请码注册，就会绑定到你名下"
            minHeight={96}
          />
          {inviteCode && <NewAdvisorInviteBox inviteCode={inviteCode} />}
        </div>
      </section>
    );
  }

  /* ── 全部待办为 0：自然收成 1 行安静确认条（DESIGN-CORE 铁律 3） ── */
  if ((status === "ready" && mode === "allClear") || (status === "empty" && mode === "allClear")) {
    const summary = counts?.due === null && counts.reply === 0 && counts.first === 0
      ? "待回复、首次待联系都是 0 · 未配置维护周期 · 当前"
      : "待回复、首次待联系、待维护都是 0 · 当前";
    const calmSub = readAt ? `${summary} · 读取于 ${readAt}` : summary;
    return (
      <section
        className={className ? `sh-panel ${className}` : "sh-panel"}
        data-compact="calm"
        aria-label={title}
        role="status"
      >
        {notices}
        <span className="shp-calm-ok" aria-hidden>
          <Check size={16} strokeWidth={2.2} />
        </span>
        <b className="shp-calm-title">没有客户在等你</b>
        <span className="sh-hd-sub">{calmSub}</span>
        <div className="shp-calm-end">
          {togglesEl}
          <SupportActionButton
            action={dormantAction}
            defaultSize="sm"
            defaultChevron="right"
            icon={<Moon size={13} aria-hidden />}
          />
        </div>
      </section>
    );
  }

  const countValue = (key: PersonalTodoFilterKey): string => {
    if (status === "error" || !counts) return "—";
    const v = counts[key];
    return v === null || v === undefined ? "—" : fmtNum(v);
  };

  const filterBar = (
    <div className="shp-filt">
      <div className="shp-filt-left">
        <div
          ref={filterRef}
          className="sh-seg shp-filt-seg"
          role="tablist"
          aria-label="待处理客户筛选"
          onKeyDown={onFilterKeyDown}
        >
          {FILTER_META.map((item) => {
            const selected = activeFilter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-pressed={selected}
                tabIndex={selected ? 0 : -1}
                disabled={status === "error" || !onFilterChange}
                onClick={() => onFilterChange?.(item.key)}
              >
                {item.dotColor && <i className="sh-sw" data-round="" data-color={item.dotColor} aria-hidden />}
                <span>{item.label}</span>
                <b>{countValue(item.key)}</b>
              </button>
            );
          })}
        </div>
        <Explain
          label="待处理人数说明"
          content="一位客户有几类待办只算一次，三类会重叠，不能相加"
        />
      </div>
      {status !== "error" && waitLane && (
        <div className="shp-filt-axis">
          <SupportWaitLane {...waitLane} />
        </div>
      )}
    </div>
  );

  if (status === "error") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {header}
        {filterBar}
        {notices}
        <SupportBlockMessage
          kind="error"
          icon={AlertTriangle}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={160}
        />
      </section>
    );
  }

  const visibleRows = rows.slice(0, 5);
  const showList = mode === "list" && status === "ready" && visibleRows.length > 0;

  let body;
  if (mode === "noCycle") {
    body = (
      <SupportBlockMessage
        kind="empty"
        icon={Wrench}
        tone="magenta"
        title="未配置维护周期"
        detail="配置维护周期后才能识别待维护客户，请联系管理员在「服务规则与话术」配置"
        minHeight={150}
      />
    );
  } else if (mode === "filterEmpty" || !showList) {
    body = (
      <SupportBlockMessage
        kind="empty"
        icon={UserPlus}
        tone="violet"
        title={filterEmptyTitle}
        detail={filterEmptyDetail}
        minHeight={150}
      />
    );
  } else {
    body = (
      <div className="shp-rows" data-wide-wait={wideWait ? "" : undefined}>
        {visibleRows.map((row, idx) => {
          const isLead = idx === 0;
          const { customer } = row;
          const preview = isLead ? row.latestMessagePreview : null;
          return (
            <div
              key={customer.customerId}
              className="shp-trow"
              data-lead={isLead ? "" : undefined}
              data-urgency={isLead ? row.waitUrgency : undefined}
              data-new={row.isNew ? "" : undefined}
            >
              <SupportAvatarBadge
                name={customer.name}
                toneIndex={customer.avatarTone ?? 0}
                size={30}
                avatarUrl={customer.avatarUrl}
              />
              <div className="shp-trow-who">
                {row.onOpenQuickView ? (
                  <button type="button" className="sh-cust-name" onClick={row.onOpenQuickView}>
                    {customer.name}
                  </button>
                ) : (
                  <span className="sh-cust-name">{customer.name}</span>
                )}
                {customer.code !== customer.name && <span className="sh-code" title={customer.code}>{customer.code}</span>}
                {preview && (
                  <span className="shp-trow-pv" data-user-content="" title={preview}>
                    {preview}
                  </span>
                )}
              </div>

              <span className="shp-trow-reasons">
                {row.reasons.map((reason) => {
                  const meta = REASON_META[reason];
                  return (
                    <span key={reason} className="shp-reason-item">
                      <i className="sh-sw" data-round="" data-color={meta.color} aria-hidden />
                      <span>{meta.label}</span>
                    </span>
                  );
                })}
              </span>

              <span className="shp-wait" data-urgency={row.waitUrgency}>
                <Hourglass size={12} aria-hidden />
                <span title={typeof row.waitText === "string" ? undefined : row.waitText.full ?? undefined}>
                  {typeof row.waitText === "string" ? row.waitText : row.waitText.short}
                </span>
              </span>

              <div className="sh-ops">
                <SupportActionButton action={row.primaryAction} defaultSize="sm" />
                {row.onOpenQuickView && (
                  <button
                    type="button"
                    className="sh-btn"
                    data-size="sm"
                    data-variant="ghost"
                    onClick={row.onOpenQuickView}
                  >
                    资料
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
      {header}
      {filterBar}
      {notices}
      {body}
      <div className="sh-foot">
        <span className="sh-foot-hint">
          按系统给的待办顺序：待回复在前{showList ? " · 露前 5 位" : ""}
        </span>
        <div className="sh-foot-end">
          <SupportNavLink link={viewAllLink} />
        </div>
      </div>
    </section>
  );
}

function TodoNotices({ timeoutPolicyError, staleNotice, reconnectNotice }:
  Pick<PersonalTodoPanelProps, "timeoutPolicyError" | "staleNotice" | "reconnectNotice">) {
  return (
    <>
      {timeoutPolicyError && (
        <SupportInlineNote
          tone="warn"
          message={timeoutPolicyError.message ?? "超时策略加载失败，等待时长照写、不按超时上色"}
          onRetry={timeoutPolicyError.onRetry}
          retrying={timeoutPolicyError.retrying}
        />
      )}

      {staleNotice && (
        <SupportInlineNote
          tone="warn"
          message={`自动刷新失败，下面是 ${staleNotice.readAt} 的数据`}
          onRetry={staleNotice.onRetry}
          retrying={staleNotice.retrying}
        />
      )}

      {reconnectNotice && (
        <div className="sh-note" role="status">
          {reconnectNotice.exhausted ? (
            <AlertTriangle size={13} aria-hidden />
          ) : (
            <Loader2 size={13} className="rd-spin" aria-hidden />
          )}
          <span>
            {reconnectNotice.exhausted
              ? "连接已断开；下面是最近一次的数据 · 每 30 秒自动刷新"
              : "连接已断开，正在重连；下面是最近一次的数据 · 每 30 秒自动刷新"}
          </span>
          {reconnectNotice.exhausted && reconnectNotice.onReconnect && (
            <span className="sh-note-end">
              <button
                type="button"
                className="sh-btn"
                data-size="sm"
                disabled={reconnectNotice.reconnecting}
                onClick={reconnectNotice.onReconnect}
              >
                <RefreshCw size={12} aria-hidden />
                <span>{reconnectNotice.reconnecting ? "重连中…" : "重新连接"}</span>
              </button>
            </span>
          )}
        </div>
      )}

    </>
  );
}

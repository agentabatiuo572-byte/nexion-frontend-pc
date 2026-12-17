"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Gift,
  Link2,
  Loader2,
  MessageSquare,
  Network,
  RefreshCw,
  Server,
  ShoppingCart,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Drawer } from "@/app/components/rd";
import { fmtNum } from "@/lib/format";
import {
  SupportActionButton,
  SupportAvatarBadge,
  SupportBlockMessage,
  SupportListTimeText,
  SupportMoney,
  SupportNavLink,
} from "./primitives";
import type {
  SupportListTimeValue,
  SupportMaintenanceStatus,
  SupportQuickViewDrawerProps,
  SupportQuickViewOrdersData,
  SupportQuickViewSection,
} from "./types";

const MAINTENANCE_LABEL: Record<SupportMaintenanceStatus, string> = {
  normal: "正常跟进",
  due: "待维护",
  stopped: "暂停主动维护",
  waiting: "等待后续活动",
};

function renderQvFieldNil(reason?: string) {
  if (!reason) {
    return (
      <span className="sh-nil">
        —
      </span>
    );
  }
  return (
    <span className="sh-qnil" title={reason}>
      <span className="sh-nil" data-has-reason="">
        —
      </span>
      <span className="sh-qnil-reason">{reason}</span>
    </span>
  );
}

function renderQvGridNil(reason?: string) {
  return (
    <>
      <span className="sh-nil" data-has-reason={reason ? "" : undefined} title={reason}>
        —
      </span>
      {reason && (
        <span className="sh-qgrid-reason" title={reason}>
          {reason}
        </span>
      )}
    </>
  );
}

function hasListTimeValue(value: SupportListTimeValue | null | undefined): value is SupportListTimeValue {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") {
    const t = value.trim();
    return Boolean(t && t !== "—");
  }
  const s = value.short.trim();
  return Boolean(s && s !== "—");
}

function QuickViewBand({
  label,
  icon: Icon,
  tone,
  section,
  errorLabel,
  extra,
  children,
}: {
  label: string;
  icon: LucideIcon;
  tone?: "gold" | "violet" | "teal";
  section?: SupportQuickViewSection<unknown> | null;
  errorLabel?: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  const hasSection = Boolean(section && section.status !== "forbidden");
  if (!hasSection && !extra) {
    return null;
  }

  let content: ReactNode = null;
  if (!hasSection || !section) {
    content = null;
  } else if (section.status === "loading") {
    content = <div className="sh-skl" style={{ height: 22, width: "70%" }} aria-busy="true" />;
  } else if (section.status === "error") {
    content = (
      <div className="sh-qline" role="alert">
        <b>—</b>
        <span className="sh-muted">{section.errorDetail ?? `${errorLabel ?? label}加载失败，其他行照常`}</span>
        {section.onRetry && (
          <button
            type="button"
            className="sh-btn"
            data-size="sm"
            style={{ marginLeft: "auto" }}
            disabled={section.retrying}
            onClick={section.onRetry}
          >
            {section.retrying ? <Loader2 size={12} className="rd-spin" aria-hidden /> : <RefreshCw size={12} aria-hidden />}
            <span>{section.retrying ? "重试中…" : "重试"}</span>
          </button>
        )}
      </div>
    );
  } else if (section.status === "pending") {
    content = (
      <div className="sh-qline" role="status">
        <span className="sh-tag" data-tone="progress">
          待统计
        </span>
        <span className="sh-muted">{section.pendingText ?? "统计正在生成，稍后刷新查看"}</span>
      </div>
    );
  } else if (section.status === "unavailable") {
    content = (
      <div className="sh-qline">
        <span className="sh-soon">{section.unavailableText ?? "暂未开放"}</span>
      </div>
    );
  } else if (section.status === "empty" || !section.data) {
    content = (
      <div className="sh-qline">
        <span className="sh-nil-val">无</span>
      </div>
    );
  } else {
    content = children;
  }

  const rawReadAt = section?.readAt?.trim();
  const timeText =
    section?.asOf?.trim() ||
    (rawReadAt ? (rawReadAt.startsWith("读取于") ? rawReadAt : `读取于 ${rawReadAt}`) : null);
  const hasLink = Boolean(section?.link && (section.link.href || section.link.onClick));

  return (
    <div className="sh-qrow" data-tone={tone}>
      <span className="sh-qk">
        <Icon size={13} aria-hidden />
        <span>{label}</span>
      </span>
      <div className="sh-qv">
        {content}
        {extra}
        {hasSection && section && section.status !== "loading" && (timeText || hasLink) && (
          <div className="sh-qmeta">
            {timeText && <span className="sh-asof">{timeText}</span>}
            {hasLink && (
              <span className="sh-qmeta-end">
                <SupportNavLink link={section.link} />
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * 客户速览抽屉（PRD §3.9，只读，复用 rd/Drawer 无暗遮罩与完整键盘焦点管理）。
 * 支持完整、部分行读失败（逐行重试）、整体加载/失败/暂未开放；
 * 资金行、团队行和底部动作严格由 props 决定出不出现，不在组件内判断权限。
 */
export function SupportQuickViewDrawer({
  open,
  onClose,
  status = "ready",
  data,
  sessionAction,
  profileAction,
  teamAction,
  errorTitle = "客户速览加载失败",
  errorDetail = "请稍后重试，其余页面内容照常显示",
  onRetry,
  retrying,
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: SupportQuickViewDrawerProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const advisorText = data?.advisor
    ? [data.advisor.name, data.advisor.alias, data.advisor.account].filter(Boolean).join(" · ")
    : null;

  const qvDisplayName = data ? (data.customer.name.trim() || data.customer.code.trim()) : "";
  const qvSubText = data
    ? [
        data.customer.code.trim() && data.customer.code.trim() !== qvDisplayName ? data.customer.code.trim() : null,
        "客户速览（只读）",
        advisorText ? `专属客服 ${advisorText}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  const titleNode = data ? (
    <span className="sh-qv-identity">
      <SupportAvatarBadge
        name={qvDisplayName}
        toneIndex={data.customer.avatarTone ?? 0}
        size={48}
        avatarUrl={data.customer.avatarUrl}
      />
      <span className="sh-qv-who">
        <span className="sh-qv-name">{qvDisplayName}</span>
        <span className="sh-qv-sub">{qvSubText}</span>
      </span>
    </span>
  ) : (
    "客户速览（只读）"
  );

  const hasFooterActions = Boolean(sessionAction || profileAction || teamAction);
  const footerNode =
    status === "ready" && data && hasFooterActions ? (
      <div className="sh-qv-foot">
        <SupportActionButton
          action={sessionAction}
          defaultSize="md"
          icon={<MessageSquare size={14} aria-hidden />}
        />
        <SupportActionButton action={profileAction} defaultSize="md" />
        <SupportActionButton action={teamAction} defaultSize="md" />
      </div>
    ) : undefined;

  let body: ReactNode;
  if (status === "loading") {
    body = (
      <div className="sh-qv-rows" aria-busy="true">
        <div className="sh-skl" style={{ height: 48 }} />
        <div className="sh-skl" style={{ height: 48 }} />
        <div className="sh-skl" style={{ height: 84 }} />
        <div className="sh-skl" style={{ height: 48 }} />
        <div className="sh-skl" style={{ height: 48 }} />
        <div className="sh-load-row">
          <Loader2 size={14} className="rd-spin" aria-hidden />
          <span>正在加载客户速览…</span>
        </div>
      </div>
    );
  } else if (status === "error") {
    body = (
      <SupportBlockMessage
        kind="error"
        icon={Users}
        title={errorTitle}
        detail={errorDetail}
        onRetry={onRetry}
        retrying={retrying}
        minHeight={220}
      />
    );
  } else if (status === "unavailable") {
    body = (
      <SupportBlockMessage
        kind="unavailable"
        icon={Users}
        tone="violet"
        title={unavailableTitle}
        detail={unavailableDetail}
        minHeight={200}
      />
    );
  } else if (!data) {
    body = <SupportBlockMessage kind="empty" icon={Users} tone="violet" title="暂无客户信息" minHeight={200} />;
  } else {
    const idData = data.identity?.data;
    const ownData = data.ownership?.data;
    const fundsData = data.funds?.data;
    const firstData = data.firstPayment?.data;
    const devData = data.devices?.data;
    const orderData = data.orders?.data;
    const teamData = data.team?.data;
    const hasVisibleFunds = Boolean(data.funds && data.funds.status !== "forbidden");
    const payableMarker = data.payableMarker;
    const renderPendingPaymentLine = (detail?: SupportQuickViewOrdersData["pendingPayment"]) => (
      <div className="sh-qline">
        <span className="sh-tag" data-tone="warn">
          有待付款单
        </span>
        {detail?.skuName && <span>{detail.skuName}</span>}
        {detail?.amountUsdt && <SupportMoney raw={detail.amountUsdt} />}
        {detail?.orderedAgo && (
          <span className="sh-muted">
            <SupportListTimeText value={detail.orderedAgo} />
          </span>
        )}
      </div>
    );
    let payableLine: ReactNode = null;
    if (payableMarker) {
      if (payableMarker.status === "ready" && payableMarker.data === true) {
        payableLine = renderPendingPaymentLine(orderData?.pendingPayment);
      } else if (payableMarker.status === "error") {
        payableLine = (
          <div className="sh-qline" role="alert">
            <span className="sh-muted">待付款情况这次没读出来</span>
            {payableMarker.onRetry && (
              <button
                type="button"
                className="sh-btn"
                data-size="sm"
                data-variant="ghost"
                style={{ marginLeft: "auto" }}
                disabled={payableMarker.retrying}
                onClick={payableMarker.onRetry}
              >
                {payableMarker.retrying ? (
                  <Loader2 size={12} className="rd-spin" aria-hidden />
                ) : (
                  <RefreshCw size={12} aria-hidden />
                )}
                <span>{payableMarker.retrying ? "重试中…" : "重试"}</span>
              </button>
            )}
          </div>
        );
      }
    } else if (orderData?.pendingPayment) {
      payableLine = renderPendingPaymentLine(orderData.pendingPayment);
    }

    body = (
      <div className="sh-qv-rows">
        <QuickViewBand label="身份" icon={Users} tone="violet" section={data.identity}>
          {idData && (
            <div className="sh-qline">
              <span>
                <span className="sh-qline-k">用户分层</span>
                {idData.userLevel ? <b>{idData.userLevel}</b> : renderQvFieldNil(idData.userLevelReason)}
              </span>
              <span>
                <span className="sh-qline-k">团队等级</span>
                {idData.vRank ? <b>{idData.vRank}</b> : renderQvFieldNil(idData.vRankReason)}
              </span>
              <span>
                <span className="sh-qline-k">最近登录</span>
                {hasListTimeValue(idData.lastLoginAt) ? (
                  <b>
                    <SupportListTimeText value={idData.lastLoginAt} unavailableReason={idData.lastLoginReason} />
                  </b>
                ) : (
                  renderQvFieldNil(idData.lastLoginReason)
                )}
              </span>
            </div>
          )}
        </QuickViewBand>

        <QuickViewBand label="归属" icon={Link2} section={data.ownership}>
          {ownData && (
            <div className="sh-qline">
              <span>
                <span className="sh-qline-k">语言</span>
                {ownData.language ? ownData.language : renderQvFieldNil(ownData.languageReason)}
              </span>
              <span>
                <span className="sh-qline-k">绑定来源</span>
                {ownData.bindingSource ? ownData.bindingSource : renderQvFieldNil(ownData.bindingSourceReason)}
              </span>
              <span>
                <span className="sh-qline-k">维护状态</span>
                {ownData.maintenanceStatus ? (
                  <span
                    className="sh-tag"
                    data-tone={ownData.maintenanceStatus === "due" ? "warn" : ownData.maintenanceStatus === "stopped" ? "neutral" : "teal"}
                  >
                    {MAINTENANCE_LABEL[ownData.maintenanceStatus]}
                  </span>
                ) : (
                  renderQvFieldNil(ownData.maintenanceReason)
                )}
              </span>
            </div>
          )}
        </QuickViewBand>

        <QuickViewBand label="资金" icon={Wallet} tone="gold" section={data.funds}>
          {fundsData && (
            <>
              <div className="sh-qgrid">
                <div className="sh-qgrid-cell">
                  <span className="sh-qgrid-k">可用余额</span>
                  {fundsData.availableUsdt ? (
                    <SupportMoney raw={fundsData.availableUsdt} bare size="section" />
                  ) : (
                    renderQvGridNil(fundsData.availableReason)
                  )}
                </div>
                <div className="sh-qgrid-cell">
                  <span className="sh-qgrid-k">累计充值</span>
                  {fundsData.depositUsdt ? (
                    <SupportMoney raw={fundsData.depositUsdt} bare size="section" />
                  ) : (
                    renderQvGridNil(fundsData.depositReason)
                  )}
                </div>
                <div className="sh-qgrid-cell">
                  <span className="sh-qgrid-k">累计提现</span>
                  {fundsData.withdrawUsdt ? (
                    <SupportMoney raw={fundsData.withdrawUsdt} bare size="section" />
                  ) : (
                    renderQvGridNil(fundsData.withdrawReason)
                  )}
                </div>
                <div className="sh-qgrid-cell">
                  <span className="sh-qgrid-k">提现中</span>
                  {fundsData.withdrawing === undefined ? (
                    renderQvGridNil(fundsData.withdrawingReason ?? "提现中暂时无法确认")
                  ) : fundsData.withdrawing === null ? (
                    <span className="sh-nil-val">无</span>
                  ) : (
                    <span>
                      <SupportMoney raw={fundsData.withdrawing.amountUsdt} bare size="section" />
                      <span className="sh-muted"> · {fmtNum(fundsData.withdrawing.count)} 笔</span>
                    </span>
                  )}
                </div>
              </div>
              <span className="sh-qv-note">{fundsData.note ?? "单位 USDT · 本人当前绑定客户才显示"}</span>
            </>
          )}
        </QuickViewBand>

        <QuickViewBand label="首充" icon={Gift} section={data.firstPayment}>
          {firstData && (
            <div className="sh-qline">
              {firstData.kind === "none" ? (
                <span className="sh-nil-val">无</span>
              ) : firstData.kind === "pending" ? (
                <>
                  <span className="sh-tag" data-tone="progress">
                    待统计
                  </span>
                  <span className="sh-muted">{firstData.pendingText ?? "首充统计正在生成"}</span>
                </>
              ) : firstData.kind === "unknown" ? (
                renderQvFieldNil(firstData.unknownReason ?? "首充记录暂不完整")
              ) : (
                <>
                  {hasListTimeValue(firstData.occurredAt) ? (
                    <b>
                      <SupportListTimeText value={firstData.occurredAt} unavailableReason={firstData.occurredAtReason} />
                    </b>
                  ) : (
                    renderQvFieldNil(firstData.occurredAtReason)
                  )}
                  {firstData.sourceLabel && <span>{firstData.sourceLabel}</span>}
                  {firstData.amountUsdt ? (
                    <SupportMoney raw={firstData.amountUsdt} unit={firstData.currency ?? "USDT"} />
                  ) : (
                    renderQvFieldNil(firstData.amountReason)
                  )}
                </>
              )}
            </div>
          )}
        </QuickViewBand>

        <QuickViewBand label="设备" icon={Server} tone="teal" section={data.devices}>
          {devData && (
            <>
              <div className="sh-qline">
                <span>
                  <span className="sh-qline-k">确认持有</span>
                  {devData.heldCount === null ? (
                    renderQvFieldNil(devData.heldReason)
                  ) : (
                    <>
                      <b>{fmtNum(devData.heldCount)}</b> 台
                    </>
                  )}
                </span>
                <span className="sh-muted">·</span>
                <span>
                  <span className="sh-qline-k">在网</span>
                  {devData.onlineCount === null ? (
                    renderQvFieldNil(devData.onlineReason)
                  ) : (
                    <>
                      <b>{fmtNum(devData.onlineCount)}</b> 台
                    </>
                  )}
                </span>
                {Boolean(devData.connectionUnknownCount && devData.connectionUnknownCount > 0) && (
                  <>
                    <span className="sh-muted">·</span>
                    <span>连接不明 {fmtNum(devData.connectionUnknownCount!)} 台</span>
                  </>
                )}
              </div>
              {Boolean(devData.unknownHoldingCount && devData.unknownHoldingCount > 0) && (
                <span className="sh-qv-note">另有 {fmtNum(devData.unknownHoldingCount!)} 台持有情况不明</span>
              )}
            </>
          )}
        </QuickViewBand>

        <QuickViewBand label="订单" icon={ShoppingCart} section={data.orders} extra={payableLine}>
          {orderData && (
            <>
              {orderData.recentOrder ? (
                <div className="sh-qline">
                  <span className="sh-qline-k">最近一单</span>
                  {orderData.recentOrder.skuName ? (
                    <span>{orderData.recentOrder.skuName}</span>
                  ) : (
                    renderQvFieldNil(orderData.recentOrder.skuReason)
                  )}
                  {orderData.recentOrder.amountUsdt ? (
                    <SupportMoney raw={orderData.recentOrder.amountUsdt} unit={orderData.recentOrder.currency ?? "USDT"} />
                  ) : (
                    renderQvFieldNil(orderData.recentOrder.amountReason)
                  )}
                  {orderData.recentOrder.statusLabel ? (
                    <span className="sh-tag" data-tone={orderData.recentOrder.statusTone ?? "ok"}>
                      {orderData.recentOrder.statusLabel}
                    </span>
                  ) : (
                    renderQvFieldNil(orderData.recentOrder.statusReason)
                  )}
                  {hasListTimeValue(orderData.recentOrder.orderedAt) ? (
                    <span className="sh-muted">
                      <SupportListTimeText
                        value={orderData.recentOrder.orderedAt}
                        unavailableReason={orderData.recentOrder.orderedAtReason}
                      />
                    </span>
                  ) : (
                    renderQvFieldNil(orderData.recentOrder.orderedAtReason)
                  )}
                </div>
              ) : orderData.recentOrder === undefined && orderData.recentOrderReason ? (
                <div className="sh-qline">
                  <span className="sh-qline-k">最近一单</span>
                  {renderQvFieldNil(orderData.recentOrderReason)}
                </div>
              ) : (
                <div className="sh-qline">
                  <span className="sh-nil-val">无</span>
                </div>
              )}
            </>
          )}
        </QuickViewBand>

        <QuickViewBand label="团队" icon={Network} tone="violet" section={data.team}>
          {teamData && (
            <>
              <div className="sh-qline">
                <span>
                  <span className="sh-qline-k">直接 · 间接</span>
                  {teamData.directCount !== null && teamData.indirectCount !== null ? (
                    <b>
                      {fmtNum(teamData.directCount)} · {fmtNum(teamData.indirectCount)}
                    </b>
                  ) : (
                    renderQvFieldNil(teamData.directIndirectReason)
                  )}
                </span>
                <span>
                  {teamData.paidCount !== null && teamData.totalCount !== null ? (
                    <>
                      付费 <b>{fmtNum(teamData.paidCount)}</b> / 共 {fmtNum(teamData.totalCount)} 人
                    </>
                  ) : (
                    <>
                      <span className="sh-qline-k">付费 / 团队人数</span>
                      {renderQvFieldNil(teamData.paidTotalReason)}
                    </>
                  )}
                </span>
                {teamData.new7dCount !== undefined && (
                  <span>
                    <span className="sh-qline-k">近 7 天新增</span>
                    {teamData.new7dCount === null ? (
                      renderQvFieldNil(teamData.new7dReason)
                    ) : (
                      <>
                        <b>{fmtNum(teamData.new7dCount)}</b> 人
                      </>
                    )}
                  </span>
                )}
              </div>
              <div className="sh-qline">
                <span className="sh-qline-k">团队订单额</span>
                {teamData.orderAmountUsdt ? (
                  <SupportMoney raw={teamData.orderAmountUsdt} />
                ) : (
                  renderQvFieldNil(teamData.orderAmountReason)
                )}
              </div>
            </>
          )}
        </QuickViewBand>

        {!hasVisibleFunds && data.fundsHiddenNote && <span className="sh-qv-note">{data.fundsHiddenNote}</span>}
      </div>
    );
  }

  return (
    <Drawer
      open={mounted && open}
      onClose={onClose}
      title={titleNode}
      footer={footerNode}
      className={className}
      aria-label="客户速览"
    >
      {body}
    </Drawer>
  );
}

/**
 * 客户已转出/不在范围时的收起提示条（PRD §3.9 / §7：关掉速览抽屉并说明）。
 * 使用双主题安全表面 token（浅色零黑块）。
 */
export function SupportQuickViewOutNotice({
  message = "客户不在你的范围，已关闭客户速览",
  onDismiss,
}: {
  message?: string;
  onDismiss?: () => void;
}) {
  return (
    <div className="sh-out-toast" role="status">
      <AlertTriangle size={15} className="sh-out-toast-icon" aria-hidden />
      <span>{message}</span>
      {onDismiss && (
        <button type="button" className="sh-btn" data-size="sm" data-variant="ghost" onClick={onDismiss}>
          知道了
        </button>
      )}
    </div>
  );
}

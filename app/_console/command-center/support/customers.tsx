"use client";

import { Loader2, Users } from "lucide-react";
import { fmtNum } from "@/lib/format";
import {
  SupportActionButton,
  SupportAgentName,
  SupportAvatarBadge,
  SupportBlockMessage,
  SupportIconTile,
  SupportInlineNote,
  SupportListTimeText,
  SupportMoney,
  SupportNavLink,
} from "./primitives";
import type {
  SupportActivityState,
  SupportCustomerListPreviewProps,
  SupportCustomerPreviewRow,
  SupportMaintenanceStatus,
  SupportTodoReason,
} from "./types";

const MAINTENANCE_LABEL: Record<SupportMaintenanceStatus, string> = {
  normal: "正常跟进",
  due: "待维护",
  stopped: "暂停主动维护",
  waiting: "等待后续活动",
};

const ACTIVITY_LABEL: Record<Exclude<SupportActivityState, "unknown">, string> = {
  active: "活跃",
  dormant: "沉睡",
};

const TODO_REASON_META: Record<SupportTodoReason, { color: string; label: string }> = {
  reply: { color: "reply", label: "待回复" },
  first: { color: "first", label: "首次待联系" },
  due: { color: "due", label: "待维护" },
};

function renderNil(reason?: string) {
  return (
    <span
      className="sh-nil"
      data-has-reason={reason ? "" : undefined}
      title={reason}
      aria-label={reason}
    >
      —
    </span>
  );
}

/**
 * 首页客户名单预览（PRD §3.10 本人 / §4.5 主管共用）。
 * 最多展示 10 行；四个预设列组合（服务 / 资金 / 裂变 / 设备，无「自定义」，PRD §8）；
 * 行内动作与底部「查看全部」严格由 props 控制，组件内不判权限（OP-133）。
 */
export function SupportCustomerListPreview({
  title,
  subtitle,
  status,
  asOf,
  combos,
  activeCombo,
  onComboChange,
  rows,
  showAdvisorColumn = false,
  fundsError,
  footerHint = "点名字开客户速览",
  viewAll,
  emptyText = "还没有绑定的客户，有了以后这里列出前 10 位",
  errorTitle,
  errorDetail = "其余内容照常显示；重试只重新加载名单预览",
  onRetry,
  retrying,
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: SupportCustomerListPreviewProps) {
  const titleBlock = (
    <>
      <h2 className="sh-hd-title">
        <SupportIconTile icon={Users} tone="violet" />
        <span>{title}</span>
      </h2>
      <span className="sh-hd-sub">{subtitle}</span>
    </>
  );

  if (status === "loading") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title} aria-busy="true">
        <div className="sh-hd">{titleBlock}</div>
        <div className="sh-skl" style={{ height: 34, width: 300, maxWidth: "100%" }} />
        <div className="sh-skl" style={{ height: 320 }} />
        <div className="sh-load-row">
          <Loader2 size={14} className="rd-spin" aria-hidden />
          <span>正在加载…</span>
        </div>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        {activeCombo === "devices" ? renderHeader() : <div className="sh-hd">{titleBlock}</div>}
        <SupportBlockMessage
          kind="error"
          icon={Users}
          title={errorTitle ?? `${title}加载失败`}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={220}
        />
      </section>
    );
  }

  if (status === "unavailable") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
        <div className="sh-hd">{titleBlock}</div>
        <SupportBlockMessage
          kind="unavailable"
          icon={Users}
          tone="violet"
          title={unavailableTitle}
          detail={unavailableDetail}
          minHeight={200}
        />
      </section>
    );
  }

  const visibleRows = rows.slice(0, 10);

  if (status === "empty" || visibleRows.length === 0) {
    return (
      <section
        className={className ? `sh-panel ${className}` : "sh-panel"}
        data-compact="calm"
        aria-label={title}
        role="status"
      >
        <SupportIconTile icon={Users} tone="violet" />
        <b className="sh-hd-title">{title}</b>
        <span className="sh-hd-sub">{emptyText}</span>
      </section>
    );
  }

  const isFundsFailed = activeCombo === "funds" && Boolean(fundsError);

  const columns: readonly { key: string; label: string; align?: "right"; width: number }[] =
    activeCombo === "funds"
      ? [
          { key: "bal", label: "可用余额（USDT）", align: "right", width: 128 },
          { key: "dep", label: "累计充值（USDT）", align: "right", width: 128 },
          { key: "wd", label: "累计提现（USDT）", align: "right", width: 128 },
          { key: "wip", label: "提现中（USDT）", align: "right", width: 154 },
        ]
      : activeCombo === "team"
        ? [
            { key: "dir", label: "团队 直接 · 间接", width: 128 },
            { key: "paid", label: "付费 / 团队人数", width: 156 },
            { key: "amt", label: "团队订单额（USDT）", align: "right", width: 140 },
          ]
        : activeCombo === "devices"
          ? [
              { key: "held", label: "持有设备", align: "right", width: 110 },
              { key: "online", label: "在网", align: "right", width: 110 },
            ]
          : [
              { key: "mt", label: "维护状态", width: 116 },
              { key: "act", label: "活跃状态", width: 84 },
              { key: "todo", label: "待办类型", width: 186 },
            ];

  const rowGridTemplate = [
    "minmax(160px, 1fr)",
    ...(showAdvisorColumn ? ["minmax(120px, 190px)"] : []),
    ...columns.map((col) => `${col.width}px`),
    "116px",
    "148px",
  ].join(" ");

  const renderDynamicCells = (row: SupportCustomerPreviewRow) => {
    if (activeCombo === "funds") {
      if (isFundsFailed) {
        return [
          <td key="bal" data-align="right">{renderNil("资金加载失败")}</td>,
          <td key="dep" data-align="right">{renderNil("资金加载失败")}</td>,
          <td key="wd" data-align="right">{renderNil("资金加载失败")}</td>,
          <td key="wip" data-align="right">{renderNil("资金加载失败")}</td>,
        ];
      }
      return [
        <td key="bal" data-align="right">
          <SupportMoney raw={row.availableUsdt} bare unavailableReason={row.fundsUnavailableReason} />
        </td>,
        <td key="dep" data-align="right">
          <SupportMoney raw={row.depositUsdt} bare unavailableReason={row.fundsUnavailableReason} />
        </td>,
        <td key="wd" data-align="right">
          <SupportMoney raw={row.withdrawUsdt} bare unavailableReason={row.fundsUnavailableReason} />
        </td>,
        <td key="wip" data-align="right">
          {row.withdrawing === undefined ? (
            renderNil(row.fundsUnavailableReason)
          ) : row.withdrawing === null ? (
            <span className="sh-muted">无</span>
          ) : (
            <>
              <SupportMoney raw={row.withdrawing.amountUsdt} bare />
              <span className="sh-muted"> · {fmtNum(row.withdrawing.count)} 笔</span>
            </>
          )}
        </td>,
      ];
    }

    if (activeCombo === "team") {
      const hasDir = row.teamDirect !== null && row.teamDirect !== undefined && row.teamIndirect !== null && row.teamIndirect !== undefined;
      const hasRatio = row.teamPaidCount !== null && row.teamPaidCount !== undefined && row.teamTotalCount !== null && row.teamTotalCount !== undefined;
      return [
        <td key="dir">
          {hasDir ? (
            <>
              <b>{fmtNum(row.teamDirect!)}</b> · {fmtNum(row.teamIndirect!)}
            </>
          ) : (
            renderNil(row.teamUnavailableReason)
          )}
        </td>,
        <td key="paid">
          {hasRatio ? (
            <>
              付费 <b>{fmtNum(row.teamPaidCount!)}</b> / 共 {fmtNum(row.teamTotalCount!)} 人
            </>
          ) : (
            renderNil(row.teamUnavailableReason)
          )}
        </td>,
        <td key="amt" data-align="right">
          <SupportMoney raw={row.teamOrderAmountUsdt} bare unavailableReason={row.teamUnavailableReason} />
        </td>,
      ];
    }

    if (activeCombo === "devices") {
      return [
        <td key="held" data-align="right">
          {row.deviceHeldCount === null || row.deviceHeldCount === undefined
            ? renderNil(row.deviceHeldReason)
            : `${fmtNum(row.deviceHeldCount)} 台`}
        </td>,
        <td key="online" data-align="right">
          {row.deviceOnlineCount === null || row.deviceOnlineCount === undefined
            ? renderNil(row.deviceOnlineReason)
            : `${fmtNum(row.deviceOnlineCount)} 台`}
        </td>,
      ];
    }

    // service combo
    const mt = row.maintenanceStatus;
    const act = row.activityState;
    return [
      <td key="mt">
        {mt ? (
          <span className={mt === "due" ? "sh-st-due" : mt === "stopped" ? "sh-muted" : undefined}>
            {MAINTENANCE_LABEL[mt]}
          </span>
        ) : (
          renderNil(row.maintenanceReason)
        )}
      </td>,
      <td key="act">
        {act && act !== "unknown" ? (
          <span className={act === "dormant" ? "sh-muted" : undefined}>{ACTIVITY_LABEL[act]}</span>
        ) : (
          renderNil(row.activityReason)
        )}
      </td>,
      <td key="todo">
        {row.todoReasons === undefined ? (
          renderNil(row.todoReasonUnavailable)
        ) : row.todoReasons === null || row.todoReasons.length === 0 ? (
          <span className="sh-muted">无</span>
        ) : (
          <span className="sh-dt-list">
            {row.todoReasons.map((reason) => {
              const meta = TODO_REASON_META[reason];
              return (
                <span key={reason} className="sh-dt">
                  <i className="sh-sw" data-round="" data-color={meta.color} aria-hidden />
                  <span>{meta.label}</span>
                </span>
              );
            })}
          </span>
        )}
      </td>,
    ];
  };

  function renderHeader() {
    return (
      <div className="sh-hd">
        {titleBlock}
        <div className="sh-hd-end">
          {combos.length > 0 && (
            <div className="sh-seg" role="radiogroup" aria-label="列组合">
              {combos.map((combo) => (
                <button
                  key={combo.key}
                  type="button"
                  role="radio"
                  aria-checked={!combo.unavailable && activeCombo === combo.key}
                  disabled={Boolean(combo.unavailable || !onComboChange)}
                  title={combo.unavailable ? (combo.unavailableReason ?? "暂未开放") : undefined}
                  onClick={() => {
                    if (!combo.unavailable) onComboChange?.(combo.key);
                  }}
                >
                  <span>{combo.label}</span>
                  {combo.unavailable && <span className="sh-soon">{combo.unavailableReason ?? "暂未开放"}</span>}
                </button>
              ))}
            </div>
          )}
          {asOf && <span className="sh-asof">{asOf}</span>}
        </div>
      </div>
    );
  }

  return (
    <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
      {renderHeader()}

      {isFundsFailed && fundsError && (
        <SupportInlineNote
          tone="warn"
          message={fundsError.message ?? "资金加载失败，其余列照常"}
          onRetry={fundsError.onRetry}
          retrying={fundsError.retrying}
        />
      )}

      <div className="sh-table-wrap">
        <table className="sh-ftab sh-grid-tab">
          <thead>
            <tr style={{ gridTemplateColumns: rowGridTemplate }}>
              <th>客户</th>
              {showAdvisorColumn && <th>专属客服</th>}
              {columns.map((col) => (
                <th key={col.key} data-align={col.align}>
                  {col.label}
                </th>
              ))}
              <th>最近登录</th>
              <th data-align="right">操作</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
              const { customer } = row;
              return (
                <tr key={customer.customerId} style={{ gridTemplateColumns: rowGridTemplate }}>
                  <td>
                    <div className="sh-cust">
                      <SupportAvatarBadge
                        name={customer.name}
                        toneIndex={customer.avatarTone ?? 0}
                        size={26}
                        avatarUrl={customer.avatarUrl}
                      />
                      <div className="sh-cust-meta">
                        {row.onOpenQuickView ? (
                          <button type="button" className="sh-cust-name" title={customer.name} onClick={row.onOpenQuickView}>
                            {customer.name}
                          </button>
                        ) : (
                          <span className="sh-cust-name" title={customer.name}>{customer.name}</span>
                        )}
                        {customer.code !== customer.name && <span className="sh-code" title={customer.code}>{customer.code}</span>}
                      </div>
                    </div>
                  </td>
                  {showAdvisorColumn && (
                    <td>
                      <SupportAgentName agent={row.advisor} />
                    </td>
                  )}
                  {renderDynamicCells(row)}
                  <td>
                    <SupportListTimeText value={row.lastLoginAt} unavailableReason={row.lastLoginReason} />
                  </td>
                  <td data-align="right">
                    <div className="sh-ops">
                      <SupportActionButton action={row.sessionAction} defaultSize="sm" />
                      {row.onOpenQuickView && (
                        <button type="button" className="sh-btn" data-size="sm" data-variant="ghost" onClick={row.onOpenQuickView}>
                          资料
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="sh-foot">
        <span className="sh-foot-hint">{footerHint}</span>
        <div className="sh-foot-end">
          <SupportNavLink link={viewAll} />
        </div>
      </div>
    </section>
  );
}

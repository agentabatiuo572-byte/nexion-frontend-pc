"use client";

import Link from "next/link";
import { useRef, type KeyboardEvent } from "react";
import { Loader2, Network, Users } from "lucide-react";
import { TableScroll } from "@/app/components/rd";
import { TEAM_GROWTH_REASONS } from "@/lib/admin/team-display";
import { fmtNum } from "@/lib/format";
import {
  SupportActionButton,
  SupportAgentName,
  SupportAvatarBadge,
  SupportBlockMessage,
  SupportIconTile,
  SupportListTimeText,
  SupportMoney,
  SupportNavLink,
} from "./primitives";
import type {
  SupportOpportunitiesProps,
  SupportOpportunityGrowthRow,
  SupportOpportunityPendingOrderRow,
  SupportOpportunityTabKey,
  SupportOpportunityTeamRow,
} from "./types";

const DEFAULT_SORT_HINTS: Record<SupportOpportunityTabKey, string> = {
  teamPaid: "带团队最好：团队付费人数从多到少",
  teamUnpaid: "团队待转化：未付费人数从多到少",
  paidNoInvites: "付费未邀请：按本人首次付款时间从近到远",
  pendingPayment: "待付款订单：按最近一笔还能付款的单排",
  growth7d: "近 7 天团队增长最快：近 7 天新增付费人数从多到少",
};

const DEFAULT_EMPTY_TITLES: Record<SupportOpportunityTabKey, string> = {
  teamPaid: "还没有团队里有付费成员的客户",
  teamUnpaid: "还没有团队里有未付费成员的客户",
  paidNoInvites: "还没有付费未邀请的客户",
  pendingPayment: "没有客户有待付款单",
  growth7d: "暂无符合条件的客户",
};

const DEFAULT_EMPTY_DETAILS: Partial<Record<SupportOpportunityTabKey, string>> = {
  pendingPayment: "客户下了还能付款的设备订单，就会出现在这里",
};

const DEFAULT_EMPTY_DETAIL = "名单按最近一次统计筛出，有客户符合条件就会出现在这里";

function renderNil(reason?: string) {
  return (
    <span className="sh-nil" data-has-reason={reason ? "" : undefined} title={reason}>
      —
    </span>
  );
}

/**
 * 裂变机会（PRD §3.7 本人 / §4.5 主管共用）。
 * 最多 5 个页签（顺序由调用方按画板顺序传入，无团队读权时调用方只传待付款订单）；
 * 只读 M3 时行上通过 sessionAction props 呈现「查看会话」，组件内不判权限。
 */
export function SupportOpportunities({
  title = "裂变机会",
  subtitle = "下一个该联系谁",
  status,
  asOf,
  tabs,
  activeTab,
  onTabChange,
  tabStatus,
  showAdvisorColumn = false,
  teamRows = [],
  pendingOrderTotal,
  pendingOrderRows = [],
  growthRows = [],
  sortHint,
  scopeNote,
  viewAll,
  emptyTitle,
  emptyDetail,
  errorTitle = "裂变机会加载失败",
  errorDetail = "其余内容照常显示；重试只重新加载裂变机会",
  onRetry,
  retrying,
  unavailableTitle = "暂未开放",
  unavailableDetail,
  className,
}: SupportOpportunitiesProps) {
  const tabListRef = useRef<HTMLDivElement>(null);
  const resolvedUnavailableDetail =
    unavailableDetail ??
    (tabs.length >= 5 && tabs.every((t) => t.unavailable)
      ? "五个客户名单将陆续开放显示"
      : "这个名单开放后显示");

  const onTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onTabChange || tabs.length <= 1) return;
    const keys = tabs.map((t) => t.key);
    const curIdx = keys.indexOf(activeTab);
    if (curIdx < 0) return;
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") nextIdx = (curIdx + 1) % keys.length;
    else if (event.key === "ArrowLeft") nextIdx = (curIdx - 1 + keys.length) % keys.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = keys.length - 1;
    if (nextIdx === null) return;
    event.preventDefault();
    const nextKey = keys[nextIdx];
    onTabChange(nextKey);
    tabListRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[nextIdx]?.focus();
  };

  const header = (
    <div className="sh-hd">
      <h2 className="sh-hd-title">
        <SupportIconTile icon={Network} tone="magenta" />
        <span>{title}</span>
      </h2>
      {subtitle && <span className="sh-hd-sub">{subtitle}</span>}
      <div className="sh-hd-end">{status !== "loading" && asOf && <span className="sh-asof">{asOf}</span>}</div>
    </div>
  );

  if (status === "loading") {
    return (
      <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title} aria-busy="true">
        {header}
        <div className="sh-skl" style={{ height: 36 }} />
        <div className="sh-skl" style={{ height: 260 }} />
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
        {header}
        <SupportBlockMessage
          kind="error"
          icon={Network}
          title={errorTitle}
          detail={errorDetail}
          onRetry={onRetry}
          retrying={retrying}
          minHeight={240}
        />
      </section>
    );
  }

  const activeTabItem = tabs.find((t) => t.key === activeTab) ?? tabs[0];
  const resolvedTabKey = activeTabItem?.key ?? activeTab;
  const resolvedPanelStatus = tabStatus ?? (activeTabItem?.unavailable ? "unavailable" : status);
  const resolvedEmptyTitle = emptyTitle ?? DEFAULT_EMPTY_TITLES[resolvedTabKey];
  const resolvedEmptyDetail = emptyDetail ?? DEFAULT_EMPTY_DETAILS[resolvedTabKey] ?? DEFAULT_EMPTY_DETAIL;

  const renderCustomerCell = (
    customer: SupportOpportunityTeamRow["customer"],
    onOpenQuickView?: () => void,
  ) => {
    const displayName = customer.name.trim() || customer.code.trim();
    const showCodeLine = Boolean(customer.code.trim() && customer.code.trim() !== displayName);
    return (
      <div className="sh-cust">
        <SupportAvatarBadge
          name={displayName}
          toneIndex={customer.avatarTone ?? 0}
          size={26}
          avatarUrl={customer.avatarUrl}
        />
        <div className="sh-cust-meta">
          {onOpenQuickView ? (
            <button type="button" className="sh-cust-name" title={displayName} onClick={onOpenQuickView}>
              {displayName}
            </button>
          ) : (
            <span className="sh-cust-name" title={displayName}>{displayName}</span>
          )}
          {showCodeLine && <span className="sh-code" title={customer.code}>{customer.code}</span>}
        </div>
      </div>
    );
  };

  let panelBody;
  if (resolvedPanelStatus === "loading") {
    panelBody = (
      <>
        <div className="sh-skl" style={{ height: 240 }} />
        <div className="sh-load-row">
          <Loader2 size={14} className="rd-spin" aria-hidden />
          <span>正在加载…</span>
        </div>
      </>
    );
  } else if (resolvedPanelStatus === "unavailable") {
    panelBody = (
      <SupportBlockMessage
        kind="unavailable"
        icon={Network}
        tone="magenta"
        title={unavailableTitle}
        detail={resolvedUnavailableDetail}
        minHeight={230}
      />
    );
  } else if (resolvedPanelStatus === "error") {
    panelBody = (
      <SupportBlockMessage
        kind="error"
        icon={Network}
        title={errorTitle}
        detail={errorDetail}
        onRetry={onRetry}
        retrying={retrying}
        minHeight={230}
      />
    );
  } else if (resolvedTabKey === "pendingPayment") {
    const rows = pendingOrderRows.slice(0, 5);
    if (resolvedPanelStatus === "empty" || rows.length === 0) {
      panelBody = (
        <SupportBlockMessage
          kind="empty"
          icon={Users}
          tone="magenta"
          title={resolvedEmptyTitle}
          detail={resolvedEmptyDetail}
          minHeight={230}
        />
      );
    } else {
      const pendingGridTemplate = [
        "minmax(150px, 1fr)",
        ...(showAdvisorColumn ? ["minmax(132px, clamp(132px, 100% - 722px, 210px))"] : []),
        "minmax(160px, 0.8fr)",
        "128px",
        "104px",
        "84px",
        "96px",
      ].join(" ");
      panelBody = (
        <>
          {pendingOrderTotal !== null && pendingOrderTotal !== undefined && (
            <div className="sh-zlab">
              <b className="sh-zlab-title">{fmtNum(pendingOrderTotal)} 位客户有待付款单</b>
            </div>
          )}
          <div className="sh-table-wrap">
            <table className="sh-ftab sh-grid-tab">
              <thead>
                <tr style={{ gridTemplateColumns: pendingGridTemplate }}>
                  <th>客户</th>
                  {showAdvisorColumn && <th>专属客服</th>}
                  <th>商品</th>
                  <th data-align="right">金额（USDT）</th>
                  <th className="sh-sortcol">下单</th>
                  <th>其他单</th>
                  <th data-align="right">操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row: SupportOpportunityPendingOrderRow) => (
                  <tr key={row.customer.customerId} style={{ gridTemplateColumns: pendingGridTemplate }}>
                    <td>{renderCustomerCell(row.customer, row.onOpenQuickView)}</td>
                    {showAdvisorColumn && (
                      <td>
                        <SupportAgentName agent={row.advisor} />
                      </td>
                    )}
                    <td title={row.productName}>
                      <span className="sh-cell-clip">{row.productName}</span>
                    </td>
                    <td data-align="right">
                      <SupportMoney raw={row.amountUsdt} bare />
                    </td>
                    <td className="sh-sortcol">
                      <SupportListTimeText value={row.orderedAgo} />
                    </td>
                    <td>{row.otherOrderCount > 0 ? `另 ${fmtNum(row.otherOrderCount)} 单` : <span className="sh-muted">—</span>}</td>
                    <td data-align="right">
                      <div className="sh-ops">
                        <SupportActionButton action={row.sessionAction} defaultSize="sm" />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      );
    }
  } else if (resolvedTabKey === "growth7d") {
    const rows = growthRows.slice(0, 5);
    if (resolvedPanelStatus === "empty" || rows.length === 0) {
      panelBody = (
        <SupportBlockMessage
          kind="empty"
          icon={Users}
          tone="magenta"
          title={resolvedEmptyTitle}
          detail={resolvedEmptyDetail}
          minHeight={230}
        />
      );
    } else {
      const growthGridTemplate = [
        "minmax(160px, 1fr)",
        ...(showAdvisorColumn ? ["minmax(120px, clamp(120px, 100% - 1000px, 210px))"] : []),
        "92px",
        "92px",
        "94px",
        "128px",
        "118px",
        "68px",
        "102px",
        "136px",
      ].join(" ");
      // 各列最小宽之和；面板比它窄时整表横向滚动，不压列。
      const growthMinWidth = showAdvisorColumn ? 1110 : 990;
      panelBody = (
        <TableScroll label="近 7 天团队增长最快">
          <table className="sh-ftab sh-grid-tab sh-growth-tab" style={{ minWidth: growthMinWidth }}>
            <thead>
              <tr style={{ gridTemplateColumns: growthGridTemplate }}>
                <th data-sticky="start">客户</th>
                {showAdvisorColumn && <th>专属客服</th>}
                <th className="sh-sortcol">近 7 天新增付费</th>
                <th>近 7 天新增成员</th>
                <th><span>团队 <span className="sh-th-nw">直接 · 间接</span></span></th>
                <th>付费 / 团队人数</th>
                <th data-align="right"><span><span className="sh-th-nw">团队订单额</span><span className="sh-th-nw">（USDT）</span></span></th>
                <th>本人付费</th>
                <th>最近登录</th>
                <th data-align="right" data-sticky="end">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row: SupportOpportunityGrowthRow) => {
                const canOpenNewMembers = Boolean(
                  row.newMembers7d && row.newMembers7d > 0 && (row.newMembersHref || row.onOpenNewMembers),
                );
                const newMembersCell =
                  row.newMembers7d === null || row.newMembers7d === undefined ? (
                    renderNil(row.newMembersReason && TEAM_GROWTH_REASONS[row.newMembersReason])
                  ) : canOpenNewMembers && row.newMembersHref ? (
                    <Link href={row.newMembersHref} prefetch={false} className="sh-num-lnk" onClick={row.onOpenNewMembers}>
                      {fmtNum(row.newMembers7d)} 人
                    </Link>
                  ) : canOpenNewMembers ? (
                    <button type="button" className="sh-num-lnk" onClick={row.onOpenNewMembers}>
                      {fmtNum(row.newMembers7d)} 人
                    </button>
                  ) : (
                    <span>{fmtNum(row.newMembers7d)} 人</span>
                  );
                return (
                  <tr key={row.customer.customerId} style={{ gridTemplateColumns: growthGridTemplate }}>
                    <td data-sticky="start">{renderCustomerCell(row.customer, row.onOpenQuickView)}</td>
                    {showAdvisorColumn && (
                      <td>
                        <SupportAgentName agent={row.advisor} />
                      </td>
                    )}
                    <td className="sh-sortcol">
                      {row.newPaid7d === null || row.newPaid7d === undefined ? renderNil() : <b>{fmtNum(row.newPaid7d)} 人</b>}
                    </td>
                    <td>{newMembersCell}</td>
                    <td>
                      {row.teamDirect === null || row.teamDirect === undefined || row.teamIndirect === null || row.teamIndirect === undefined ? (
                        renderNil()
                      ) : (
                        <span>
                          <b>{row.teamDirectHref && row.teamDirect > 0 ? (
                            <Link href={row.teamDirectHref} prefetch={false} className="sh-num-lnk">{fmtNum(row.teamDirect)}</Link>
                          ) : fmtNum(row.teamDirect)}</b> · {row.teamIndirectHref && row.teamIndirect > 0 ? (
                            <Link href={row.teamIndirectHref} prefetch={false} className="sh-num-lnk">{fmtNum(row.teamIndirect)}</Link>
                          ) : fmtNum(row.teamIndirect)}
                        </span>
                      )}
                    </td>
                    <td className="sh-cell-ratio">
                      {row.teamTotalCount !== null ? (
                        <span className="sh-team-ratio">
                          <span className="sh-team-ratio-part">
                            付费 <b>{row.teamPaidCount === null ? renderNil(row.teamPaidReason) : fmtNum(row.teamPaidCount)}</b> /
                          </span>
                          <span className="sh-team-ratio-part">
                            共 {row.teamTotalHref && row.teamTotalCount > 0 ? (
                              <Link href={row.teamTotalHref} prefetch={false} className="sh-num-lnk">{fmtNum(row.teamTotalCount)}</Link>
                            ) : fmtNum(row.teamTotalCount)} 人
                          </span>
                        </span>
                      ) : (
                        renderNil(row.teamPaidReason)
                      )}
                    </td>
                    <td data-align="right">
                      <SupportMoney raw={row.teamOrderAmountUsdt} bare unavailableReason={row.teamAmountReason} />
                    </td>
                    <td>
                      {row.selfPaid === null || row.selfPaid === undefined ? (
                        renderNil(row.selfPaidUnavailableReason)
                      ) : row.selfPaid ? (
                        <span className="sh-paid">已付费</span>
                      ) : (
                        <span className="sh-unpaid">未付费</span>
                      )}
                    </td>
                    <td>
                      <SupportListTimeText value={row.lastLoginAt} unavailableReason={row.lastLoginReason} />
                    </td>
                    <td data-align="right" data-sticky="end">
                      <div className="sh-ops">
                        <SupportActionButton action={row.sessionAction} defaultSize="sm" />
                        <SupportActionButton action={row.teamAction} defaultSize="sm" />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      );
    }
  } else {
    const rows = teamRows.slice(0, 5);
    const sortBySelfPaid = resolvedTabKey === "paidNoInvites";
    if (resolvedPanelStatus === "empty" || rows.length === 0) {
      panelBody = (
        <SupportBlockMessage
          kind="empty"
          icon={Users}
          tone="magenta"
          title={resolvedEmptyTitle}
          detail={resolvedEmptyDetail}
          minHeight={230}
        />
      );
    } else {
      const teamGridTemplate = [
        "minmax(160px, 1fr)",
        ...(showAdvisorColumn ? ["minmax(120px, clamp(120px, 100% - 842px, 210px))"] : []),
        "104px",
        "128px",
        "134px",
        "68px",
        "102px",
        "136px",
      ].join(" ");
      panelBody = (
        <div className="sh-table-wrap">
          <table className="sh-ftab sh-grid-tab">
            <thead>
              <tr style={{ gridTemplateColumns: teamGridTemplate }}>
                <th>客户</th>
                {showAdvisorColumn && <th>专属客服</th>}
                <th>团队 直接 · 间接</th>
                <th className={sortBySelfPaid ? undefined : "sh-sortcol"}>付费 / 团队人数</th>
                <th data-align="right">团队订单额（USDT）</th>
                <th className={sortBySelfPaid ? "sh-sortcol" : undefined}>本人付费</th>
                <th>最近登录</th>
                <th data-align="right">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row: SupportOpportunityTeamRow) => (
                <tr key={row.customer.customerId} style={{ gridTemplateColumns: teamGridTemplate }}>
                  <td>{renderCustomerCell(row.customer, row.onOpenQuickView)}</td>
                  {showAdvisorColumn && (
                    <td>
                      <SupportAgentName agent={row.advisor} />
                    </td>
                  )}
                  <td>
                    {row.teamDirect !== null && row.teamIndirect !== null ? (
                      <span>
                        <b>{row.teamDirectHref && row.teamDirect > 0 ? (
                          <Link href={row.teamDirectHref} prefetch={false} className="sh-num-lnk">{fmtNum(row.teamDirect)}</Link>
                        ) : fmtNum(row.teamDirect)}</b> · {row.teamIndirectHref && row.teamIndirect > 0 ? (
                          <Link href={row.teamIndirectHref} prefetch={false} className="sh-num-lnk">{fmtNum(row.teamIndirect)}</Link>
                        ) : fmtNum(row.teamIndirect)}
                      </span>
                    ) : (
                      renderNil(row.teamUnavailableReason)
                    )}
                  </td>
                  <td className={sortBySelfPaid ? "sh-cell-ratio" : "sh-sortcol sh-cell-ratio"}>
                    {row.teamTotalCount !== null ? (
                      <span className="sh-team-ratio">
                        <span className="sh-team-ratio-part">
                          付费 <b>{row.teamPaidCount === null ? renderNil(row.teamPaidReason ?? row.teamUnavailableReason) : fmtNum(row.teamPaidCount)}</b> /
                        </span>
                        <span className="sh-team-ratio-part">
                          共 {row.teamTotalHref && row.teamTotalCount > 0 ? (
                            <Link href={row.teamTotalHref} prefetch={false} className="sh-num-lnk">{fmtNum(row.teamTotalCount)}</Link>
                          ) : fmtNum(row.teamTotalCount)} 人
                        </span>
                      </span>
                    ) : (
                      renderNil(row.teamPaidReason ?? row.teamUnavailableReason)
                    )}
                  </td>
                  <td data-align="right">
                    <SupportMoney raw={row.teamOrderAmountUsdt} bare unavailableReason={row.teamAmountReason ?? row.teamUnavailableReason} />
                  </td>
                  <td className={sortBySelfPaid ? "sh-sortcol" : undefined}>
                    {row.selfPaid === null ? (
                      renderNil(row.selfPaidUnavailableReason)
                    ) : row.selfPaid ? (
                      <span className="sh-paid">已付费</span>
                    ) : (
                      <span className="sh-unpaid">未付费</span>
                    )}
                  </td>
                  <td>
                    <SupportListTimeText value={row.lastLoginAt} unavailableReason={row.lastLoginReason} />
                  </td>
                  <td data-align="right">
                    <div className="sh-ops">
                      <SupportActionButton action={row.sessionAction} defaultSize="sm" />
                      <SupportActionButton action={row.teamAction} defaultSize="sm" />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
  }

  const baseHint = resolvedPanelStatus === "unavailable" ? "" : (sortHint ?? DEFAULT_SORT_HINTS[resolvedTabKey]);
  const footerText = [baseHint, scopeNote].filter(Boolean).join(" · ");

  return (
    <section className={className ? `sh-panel ${className}` : "sh-panel"} aria-label={title}>
      {header}
      {tabs.length > 0 && (
        <div
          ref={tabListRef}
          className="sh-tabs"
          role="tablist"
          aria-label="裂变机会名单切换"
          onKeyDown={onTabKeyDown}
        >
          {tabs.map((tab) => {
            const selected = tab.key === resolvedTabKey;
            const hidePendingBadgeWhenSelected = selected && tab.key === "pendingPayment" && pendingOrderTotal !== undefined;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                className="sh-tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => onTabChange?.(tab.key)}
              >
                <span>{tab.label}</span>
                {tab.unavailable ? (
                  <span className="sh-soon">暂未开放</span>
                ) : !hidePendingBadgeWhenSelected && tab.count !== undefined && tab.count !== null ? (
                  <span className="sh-tab-count">{fmtNum(tab.count)}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
      <div role="tabpanel">{panelBody}</div>
      <div className="sh-foot">
        <span className="sh-foot-hint">{footerText}</span>
        <div className="sh-foot-end">
          {resolvedPanelStatus !== "unavailable" && <SupportNavLink link={viewAll} />}
        </div>
      </div>
    </section>
  );
}

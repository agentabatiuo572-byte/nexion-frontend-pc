"use client";

/**
 * 邀请名单抽屉（二期：已发布团队统计版本，team.mode === "PUBLISHED"）。
 * 版式与层次严格对齐原型 fission-list.html 与设计核心（DESIGN-CORE）：
 * - 头部：标题 + 动态排序说明（?）+ 根用户昵称与编码（客户移出范围时清空）；
 * - 根汇总条：第 2 层色阶舱（团队 / 付费 / 订单额 / 最深 + 统计截至时间与口径声明），不随页签与筛选变；
 * - 3 页签（直接邀请 / 间接邀请 / 全部，不带数字）+ 排序控件 + 分组选列（独立存储键 invitees-members-v2）；
 * - 筛选条：付费情况分段 + 关键字搜索（300ms 防抖 / Enter）+ 「更多筛选」弹层（精确层级、V0–V8）+ 清除筛选；
 * - 成员表：用户列固定首列（CustomerCell 悬停/聚焦看手机号），行不可点，仅可点成员名字链接打开资料；
 * - 6 个关键状态：加载中（首屏不放分页条）、0 人（含筛选空与无成员空）、只读到一部分（PARTIAL）、读取失败、无权查看、客户不在你的范围；
 * - 换版及资料往返由来源列表提供已应用的名单条件。
 */
import { useEffect, useId, useSyncExternalStore } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Clock3, Filter, Info, Lock, RefreshCw, Search, TriangleAlert, Users, X } from "lucide-react";
import {
  Button, ColumnPicker, Drawer, Notice, Pager, PageTabs, Segments, Select,
  Table, TableLoading, Td, Th, Tr, useTabIds,
} from "@/app/components/rd";
import { useTeamMembers, memberHref, inviterHref } from "./use-team-members";
import { CustomerCell } from "@/app/components/domain-views/customer-cell";
import {
  BalanceCell, LoginCell, StatusLevelCell, TotalsCell, UnfinishedCell,
} from "@/app/components/domain-views/c-tabs/c1-user-cells";
import { gapped, useEvenGaps } from "@/app/components/domain-views/even-gaps";
import {
  TEAM_FIRST_SEVEN_HEADER_TITLE, TEAM_INVITER_HEADER_TITLE,
  TEAM_SORT_LABELS, TeamAmountText, TeamDash, TeamMemberFirstPaidCell,
  TeamMemberGroupCell, TeamMemberInviterCell, TeamMemberPaymentCell,
  TeamPending, TeamSortControls, TeamSortMark, TeamTh,
} from "./team-cells";
import { teamStatsView } from "@/lib/admin/team-display";
import { INVITEE_PAGE_SIZES } from "@/lib/admin/invitees-client";
import { businessListTime, businessStamp, businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { useReach } from "@/lib/nav/use-reach";
import { fmtNum } from "@/lib/format";
import type { InviteesDrawerProps } from "./invitees-drawer";
import "./invitation-view.css";
import "./team-view.css";

const DRAWER_COLUMNS_ID = "invitees-members-v2";
const DRAWER_FUND_FAILED_REASON = "这一行资金加载失败，点上方「重试」再读一次。";
const DRAWER_ALL_FUNDS_FAILED_REASON = "这一页的资金都没读出来，点上方「重试」重新加载这一页。";
const DRAWER_FUNDS_OUT_OF_SCOPE_REASON = "不是你名下的客户，不显示资金。";
const DRAWER_FUNDS_OUT_OF_SCOPE_ARIA = "不显示资金：不是你名下的客户。";

function InviteeRegDate({ value }: { value: unknown }) {
  useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const time = businessListTime(value);
  if (!time.iso) return <span className="rd-list-time">{time.short}</span>;
  return <time className="rd-list-time" dateTime={time.iso} title={time.full}>{time.full.slice(0, 10)}</time>;
}

export function TeamMembersDrawer({
  open,
  subject,
  initialRelation,
  initialPage = 1,
  initialViewState,
  initialFocus,
  onViewStateChange,
  onProfileNavigate,
  scopedReader,
  teamUpdatedNotice,
  scope,
  canOpenUserDetail = true,
  returnTo,
  returnFocus,
  onClose,
  onCustomerMissing,
  onTeamReadFailure,
  onOpenCustomer,
}: InviteesDrawerProps) {
  const tabIds = useTabIds();
  const reach = useReach();
  const tableId = useId();
  const layerSelectId = useId();
  const vRankSelectId = useId();
  const zoneLabel = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone).label;

  const {
    relation, paymentStatus, draftKeyword, setDraftKeyword, layer, vRank,
    sortBy, sortDirection, page, setPage, pageSize, moreOpen,
    draftLayer, setDraftLayer, draftVRank, setDraftVRank, setLoading,
    rootIdentity, error, forbidden, outOfScope, data,
    hasMeta, fundsVisibility, showIp, pickerColumns,
    statusVisible, layerVisible, totalVisible, directIndirectVisible, selfPaymentVisible, firstPaidVisible,
    inviterVisible, firstSevenVisible, maxDepthVisible, fundsVisible, loginVisible, registeredVisible,
    colCount, switchRelation, handlePaymentChange, handleSortChange, handleDirectionToggle, openMorePopover,
    applyMoreFilters, clearFilters, refreshMembers, isRefreshing, isLoading, isFirstLoading, records,
    hasFilters, canClear, moreFilterCount, isEmpty, isPartialEmpty, showScopeHint,
    allFundsFailed, partialFundsFailed, fundsScopeNote, fresh, rootView, pagingTotal,
    showPager, lastReadablePage, pagerRangeLabel, layerOptions, vRankOptions, relationLabel,
    emptyFilterParts, changePage, changePageSize, submitKeyword, removeLayer, removeVRank,
    cancelMore, pendingFocusRef, freshNow, pagingView,
  } = useTeamMembers({
    open, subject, scope, initialRelation, initialPage, initialViewState, initialFocus, scopedReader,
    onViewStateChange, onTeamReadFailure, onCustomerMissing, tableKey: DRAWER_COLUMNS_ID,
  });

  const navigate = (member: string, column: "member" | "inviter") => {
    onProfileNavigate?.(member, column);
    onClose();
  };

  const handleClose = () => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest(".rd-drawer")) {
      const target = returnFocus?.();
      if (target?.isConnected) target.focus({ preventScroll: true });
    }
    onClose();
  };

  const readTime = data?.readAt ? businessListTime(data.readAt) : null;
  const readAtText = readTime?.iso
    ? (businessStamp(freshNow).slice(0, 10) === readTime.full.slice(0, 10) ? readTime.full.slice(11) : readTime.full)
    : null;
  const showReadAtLine = Boolean((fundsVisible || loginVisible) && readAtText && readTime?.iso);
  const readAtLabel = fundsVisible && loginVisible ? "资金与在线" : fundsVisible ? "资金" : "在线";

  // 从资料页返回抽屉恢复到原页后，一次性把焦点落回原成员或邀请人链接；那人已不在本页时留在抽屉（F02 / ST-56）。
  useEffect(() => {
    if (!open || !pendingFocusRef.current || isLoading || !data) return;
    const raf = window.requestAnimationFrame(() => {
      const target = pendingFocusRef.current;
      if (!target) return;
      pendingFocusRef.current = null;
      const table = document.getElementById(tableId);
      const drawer = table?.closest<HTMLElement>(".rd-drawer")
        ?? document.querySelector<HTMLElement>('.rd-drawer[data-state="open"]');
      const active = document.activeElement;
      if (active && active !== document.body && drawer && !drawer.contains(active)) return;
      const selector = target.column === "inviter"
        ? `[data-inviter-cell="${CSS.escape(target.member)}"] .c1-inviter-link`
        : `[data-member-cell="${CSS.escape(target.member)}"] .cust-cell-face[data-link]`;
      const link = table?.querySelector<HTMLElement>(selector);
      if (link) {
        link.focus();
        link.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (drawer && (!active || !drawer.contains(active))) {
        drawer.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, data, isLoading, tableId]);

  const displayName = rootIdentity?.name ?? (subject?.name.trim() || "");
  const displayUserNo = rootIdentity?.userNo ?? subject?.userNo ?? "";

  const drawerExplain = sortBy === "DEFAULT"
    ? "直接邀请为第 1 层，间接邀请为第 2 层及以下全部，全部含所有层。默认按层级从低到高、同层新注册在前、再按用户编码排列。"
    : `直接邀请为第 1 层，间接邀请为第 2 层及以下全部，全部含所有层。当前按「${TEAM_SORT_LABELS[sortBy]}」${sortDirection === "DESC" ? "从多到少" : "从少到多"}排列，缺值排在最后。`;

  const totalSortMark = sortBy !== "DEFAULT" && (
    sortBy === "TEAM_COUNT"
    || sortBy === "TEAM_PAID_COUNT"
    || sortBy === "TEAM_AMOUNT_USDT"
    || (sortBy === "DIRECT_PAID_COUNT" && !directIndirectVisible)
  ) ? <TeamSortMark sort={sortBy} direction={sortDirection} /> : undefined;

  const directSortMark = sortBy === "DIRECT_PAID_COUNT" && directIndirectVisible
    ? <TeamSortMark sort="DIRECT_PAID_COUNT" direction={sortDirection} />
    : undefined;

  useEvenGaps(tableId, [open, hasMeta, data, isLoading, colCount, pageSize, sortBy, sortDirection]);

  return (
    <Drawer
      wide
      open={open && Boolean(subject)}
      onClose={handleClose}
      title="邀请名单"
      icon={Users}
      tone="role-3"
      explain={drawerExplain}
      sub={!outOfScope && subject ? (
        <>
          {displayName && <span className="inv-drawer-who">{displayName}</span>}
          {displayName && <span aria-hidden>·</span>}
          <span data-mono="">{displayUserNo}</span>
        </>
      ) : undefined}
      footer={showPager && pagingTotal !== null ? (
        <div className="inv-drawer-footer">
          <Pager
            label="邀请名单"
            sizeLabel="邀请名单"
            total={pagingTotal}
            page={pagingView.page}
            pageSize={pagingView.pageSize}
            sizes={INVITEE_PAGE_SIZES}
            loading={isLoading}
            hideTotal
            rangeLabel={pagerRangeLabel}
            canNext={pagingView.page < lastReadablePage}
            onPage={changePage}
            onPageSize={changePageSize}
          />
        </div>
      ) : undefined}
    >
      <div className="tm-drawer-body">
        {outOfScope ? (
          <div className="tm-state-box" role="status">
            <div className="tm-state-title">客户不在你的范围</div>
            <p className="tm-state-detail">这位客户已转出你的查看范围，名单已关闭，之前读到的内容不再显示。</p>
            <div className="tm-state-actions">
              <Button size="sm" onClick={handleClose}>关闭</Button>
            </div>
          </div>
        ) : forbidden ? (
          <div className="tm-state-box" role="status">
            <div className="tm-state-title">
              <Lock size={16} strokeWidth={1.9} aria-hidden />
              无权查看
            </div>
            <p className="tm-state-detail">
              {forbidden === "support-team"
                ? "需要「客户资料 · 团队与互动」权限，请联系管理员在「角色管理」里开通。"
                : "当前账号没有查看团队统计和邀请名单的权限，请联系超级管理员。"}
            </p>
          </div>
        ) : (
          <>
            {/* 根汇总条：第 2 层色阶舱，首屏骨架、有数后常显且不随筛选与页签变。 */}
            {(isFirstLoading || rootView) && (
              <div className="tm-sum" aria-label="团队汇总">
                <div className="tm-sum-it">
                  <span className="tm-sum-k">团队</span>
                  {rootView ? (
                    <span className="tm-sum-v">
                      {rootView.total.count.value === null ? (
                        <TeamDash reason={rootView.total.count.reason} />
                      ) : (
                        <>{fmtNum(rootView.total.count.value)}<small>人</small></>
                      )}
                    </span>
                  ) : <span className="tm-sum-sk" />}
                </div>
                <div className="tm-sum-it">
                  <span className="tm-sum-k">付费</span>
                  {rootView ? (
                    <span className="tm-sum-v">
                      {rootView.total.paidCount.value === null ? (
                        <TeamDash reason={rootView.total.paidCount.reason} />
                      ) : (
                        <>{fmtNum(rootView.total.paidCount.value)}<small>人</small></>
                      )}
                    </span>
                  ) : <span className="tm-sum-sk" />}
                </div>
                <div className="tm-sum-it">
                  <span className="tm-sum-k">订单额</span>
                  {rootView ? (
                    <span className="tm-sum-v">
                      {rootView.total.amountUsdt.value === null ? (
                        <TeamDash reason={rootView.total.amountUsdt.reason} />
                      ) : (
                        <><TeamAmountText raw={rootView.total.amountUsdt.value} lead /><small>USDT</small></>
                      )}
                    </span>
                  ) : <span className="tm-sum-sk is-wide" />}
                </div>
                <div className="tm-sum-it" data-last="">
                  <span className="tm-sum-k">最深</span>
                  {rootView ? (
                    <span className="tm-sum-v">
                      {rootView.maxDepth.value === null ? (
                        rootView.maxDepth.reason ? <TeamDash reason={rootView.maxDepth.reason} /> : <span className="tm-plain-dash">—</span>
                      ) : (
                        <><small className="tm-sum-pre">第</small>{fmtNum(rootView.maxDepth.value)}<small>层</small></>
                      )}
                    </span>
                  ) : <span className="tm-sum-sk" />}
                </div>
                <div className="tm-sum-asof">
                  {rootView && fresh ? (
                    <>
                      <span className="tm-sum-a1" data-tone={fresh.state === "delayed" || fresh.state === "failed" ? "warn" : undefined}>
                        {fresh.state === "delayed" || fresh.state === "failed"
                          ? <TriangleAlert size={13} strokeWidth={2} aria-hidden />
                          : <Clock3 size={13} strokeWidth={1.9} aria-hidden />}
                        {!isFirstLoading && !error && fresh.state === "delayed" ? "统计延迟"
                          : !isFirstLoading && !error && fresh.state === "failed" ? "更新失败"
                            : fresh.text}
                      </span>
                      <span className="tm-sum-a2">按当前邀请关系统计，和奖励结算记录不一定一致</span>
                      {showReadAtLine && readTime?.iso && (
                        <span className="tm-sum-a2 tm-sum-readat">
                          {readAtLabel}读取于 <time dateTime={readTime.iso} title={readTime.full}>{readAtText}</time>（{zoneLabel}）
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="tm-sum-a2">正在读取团队统计…</span>
                  )}
                </div>
              </div>
            )}

            {/* Row A：三页签（不带数字）+ 排序 + 显示更多列 */}
            <div className="tm-row-a">
              <PageTabs
                label="邀请关系"
                ids={tabIds}
                value={relation}
                onChange={switchRelation}
                items={[
                  { value: "DIRECT", label: "直接邀请" },
                  { value: "INDIRECT", label: "间接邀请" },
                  { value: "ALL", label: "全部" },
                ]}
              />
              <div className="tm-row-a-right">
                <TeamSortControls
                  sort={sortBy}
                  direction={sortDirection}
                  disabled={isLoading}
                  label="邀请名单排序"
                  onSortChange={handleSortChange}
                  onDirectionToggle={handleDirectionToggle}
                />
                <ColumnPicker
                  columns={pickerColumns}
                  title="显示更多列"
                  sub="按账号记住你的选择；用户列不能关。"
                  groupHints={{ 更多列: "付款相关只显示，不能点" }}
                />
              </div>
            </div>

            {/* Row B：付费情况分段 + 关键字 + 更多筛选弹层 + 清除筛选 */}
            <div className="tm-fbar" role="search" aria-label="筛选邀请名单">
              <span className="tm-flab">付费情况</span>
              <Segments
                label="付费情况"
                value={paymentStatus}
                onChange={handlePaymentChange}
                items={[
                  { value: "ALL", label: "全部" },
                  { value: "PAID", label: "已付费" },
                  { value: "UNPAID", label: "未付费" },
                ]}
              />
              <div className="tm-search-wrap">
                <Search size={14} className="tm-search-ico" aria-hidden />
                <input
                  type="search"
                  className="tm-search-input"
                  aria-label="按编码、昵称或手机号搜索成员"
                  placeholder="编码、昵称或手机号"
                  value={draftKeyword}
                  onChange={(event) => setDraftKeyword(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      submitKeyword();
                    }
                  }}
                />
              </div>
              <Popover.Root open={moreOpen} onOpenChange={openMorePopover}>
                <Popover.Trigger asChild>
                  <Button icon={<Filter size={13} aria-hidden />} aria-expanded={moreOpen}>
                    更多筛选
                    {moreFilterCount > 0 && <span className="tm-filter-cnt">{moreFilterCount}</span>}
                  </Button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content className="rd-pop tm-filter-pop" align="start" sideOffset={6} collisionPadding={12}>
                    <h3>更多筛选</h3>
                    <p className="tm-filter-pop-sub">和上面的付费情况、关键字一起生效。</p>
                    <div className="tm-filter-pop-field">
                      <label htmlFor={layerSelectId}>层级</label>
                      <Select
                        id={layerSelectId}
                        aria-label="层级"
                        value={relation === "DIRECT" ? "" : draftLayer}
                        disabled={relation === "DIRECT"}
                        onChange={setDraftLayer}
                        options={layerOptions}
                      />
                      {relation === "DIRECT" && (
                        <p className="tm-filter-pop-hint">直接邀请页签没有这一项。</p>
                      )}
                    </div>
                    <div className="tm-filter-pop-field">
                      <label htmlFor={vRankSelectId}>团队等级</label>
                      <Select
                        id={vRankSelectId}
                        aria-label="团队等级"
                        value={draftVRank}
                        onChange={setDraftVRank}
                        options={vRankOptions}
                      />
                    </div>
                    <div className="tm-filter-pop-foot">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!draftLayer && !draftVRank}
                        onClick={() => { setDraftLayer(""); setDraftVRank(""); }}
                      >
                        清除这两项
                      </Button>
                      <div className="tm-filter-pop-actions">
                        <Button size="sm" onClick={cancelMore}>取消</Button>
                        <Button variant="primary" size="sm" onClick={applyMoreFilters}>应用</Button>
                      </div>
                    </div>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
              <Button variant="ghost" disabled={!canClear} onClick={clearFilters}>清除筛选</Button>
            </div>

            {moreFilterCount > 0 && (
              <div className="tm-chips">
                <span>已应用</span>
                {layer !== undefined && relation !== "DIRECT" && (
                  <span className="rd-chip">
                    层级 第 {layer} 层
                    <button
                      type="button"
                      className="rd-chip-x"
                      aria-label={`移除条件 层级 第 ${layer} 层`}
                      onClick={removeLayer}
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </span>
                )}
                {vRank && (
                  <span className="rd-chip">
                    团队等级 {vRank}
                    <button
                      type="button"
                      className="rd-chip-x"
                      aria-label={`移除条件 团队等级 ${vRank}`}
                      onClick={removeVRank}
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </span>
                )}
              </div>
            )}

            {/* 409 换版联动提示条与统计延迟 / 更新失败刷新提示条 */}
            {teamUpdatedNotice && (
              <Notice tone="ok">
                <b>统计已更新到 {teamUpdatedNotice.asOfText}。</b>按原来的页签、筛选和排序回到第 1 页重读，没有把两份统计拼在一张表里。
              </Notice>
            )}
            {!isFirstLoading && !error && fresh?.state === "delayed" && (
              <Notice
                tone="warn"
                action={(
                  <Button
                    size="sm"
                    icon={<RefreshCw size={13} aria-hidden />}
                    loading={isLoading}
                    onClick={refreshMembers}
                  >
                    刷新
                  </Button>
                )}
              >
                <b>{fresh.text}。</b>团队人数、付费人数和订单额停在这一刻，刷新只重读，不会触发重算。
              </Notice>
            )}
            {!isFirstLoading && !error && fresh?.state === "failed" && (
              <Notice
                tone="warn"
                action={(
                  <Button
                    size="sm"
                    icon={<RefreshCw size={13} aria-hidden />}
                    loading={isLoading}
                    onClick={refreshMembers}
                  >
                    刷新
                  </Button>
                )}
              >
                <b>{fresh.text}。</b>最近一次团队统计没有算完，下一份算好后刷新就能看到。
              </Notice>
            )}

            {/* 客服裁剪与查看范围提示 */}
            {showScopeHint && (
              <div className="tm-scope-hint">
                <Info size={14} strokeWidth={1.9} aria-hidden />
                <span>
                  <b>只筛你能查看的成员。</b>
                  带下划线的成员在你的查看范围内，可点开资料；其余只显示基本资料和团队人数，付款相关写「—」。
                  {fundsVisibility === "OWN_CUSTOMERS" ? "资金列只显示你名下的客户。" : ""}
                </span>
              </div>
            )}

            <div {...tabIds.panel(relation)} className="inv-drawer-pane">
              {error ? (
                <div className="tm-state-box" role="alert">
                  <div className="tm-state-title">邀请名单加载失败</div>
                  <p className="tm-state-detail">{error || "这次没读出名单和团队汇总，点「重试」再读一次。"}</p>
                  <div className="tm-state-actions">
                    <Button size="sm" loading={isRefreshing} onClick={refreshMembers}>重试</Button>
                  </div>
                </div>
              ) : (
                <>
                  {data?.status === "PARTIAL" && !isPartialEmpty && (
                    <Notice tone="warn" action={<Button size="sm" loading={isRefreshing} onClick={refreshMembers}>重试</Button>}>
                      <b>名单只读到一部分。</b>其余成员这次没读出来，只能翻已读到的部分；上方团队汇总来自完整统计，照常。
                    </Notice>
                  )}
                  {allFundsFailed && (
                    <Notice tone="warn" title="资金加载失败" action={<Button size="sm" loading={isRefreshing} onClick={refreshMembers}>重试</Button>}>
                      可用余额、提现中和累计数据加载失败，其余资料照常。点「重试」重新加载这一页。
                    </Notice>
                  )}
                  {partialFundsFailed && (
                    <Notice tone="neutral" action={<Button size="sm" loading={isRefreshing} onClick={refreshMembers}>重试</Button>}>
                      部分成员的资金暂时没读出来，其余资料照常。
                    </Notice>
                  )}

                  {isEmpty ? (
                    <div className="tm-state-box" role="status">
                      <div className="tm-state-title">
                        {hasFilters
                          ? "没有符合筛选的成员"
                          : relation === "DIRECT"
                            ? "暂无直接邀请成员"
                            : relation === "INDIRECT"
                              ? "暂无间接邀请成员"
                              : "暂无团队成员"}
                      </div>
                      <p className="tm-state-detail">
                        {hasFilters
                          ? `${relationLabel}里没有符合条件的成员（${emptyFilterParts.join("、")}）。上方团队汇总不随筛选变。`
                          : relation === "DIRECT"
                            ? "这位用户还没有直接邀请注册的成员。"
                            : relation === "INDIRECT"
                              ? "这位用户的直接邀请成员还没有继续邀请他人。"
                              : "这位用户还没有邀请注册的团队成员。"}
                      </p>
                      {hasFilters && (
                        <div className="tm-state-actions">
                          <Button size="sm" onClick={clearFilters}>清除筛选</Button>
                        </div>
                      )}
                    </div>
                  ) : isPartialEmpty ? (
                    <div className="tm-state-box" role="status">
                      <div className="tm-state-title">这一页的成员暂时读不到</div>
                      <p className="tm-state-detail">
                        {page > 1
                          ? "部分邀请关系暂时无法读取，可稍后重试，或回到第 1 页查看已读到的成员。"
                          : "部分邀请关系暂时无法读取，可稍后重试。"}
                      </p>
                      <div className="tm-state-actions">
                        <Button size="sm" loading={isRefreshing} onClick={refreshMembers}>重试</Button>
                        {page > 1 && (
                          <Button size="sm" onClick={() => { setLoading(true); setPage(1); }}>回到第 1 页</Button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="inv-drawer-table">
                      {isLoading && <span className="rd-sr-only" role="status">正在加载邀请名单…</span>}
                      <Table
                        id={tableId}
                        label={`${relationLabel}名单`}
                        density="compact"
                        className="inv-list-table"
                        aria-busy={isLoading}
                      >
                        <thead>
                          <Tr>{gapped("th", [
                            <Th key="user" sticky="start" className="inv-col-user">用户</Th>,
                            statusVisible && <Th key="status" className="inv-col-status">状态 · 等级</Th>,
                            layerVisible && <Th key="layer" className="inv-col-layer">层级</Th>,
                            totalVisible && (
                              <Th key="total" align="right" className="tm-col-num" title="这位成员自己的团队统计：上行付费与总人数，下行团队累计订单额（USDT），只显示，不能点。">
                                <TeamTh align="right" main="团队合计" sortMark={totalSortMark} sub="付费 / 共 · 订单额 USDT" />
                              </Th>
                            ),
                            directIndirectVisible && (
                              <Th key="direct" align="right" className="tm-col-num" title="这位成员的直接邀请（第 1 层）人数、付费人数和订单额（USDT），只显示，不能点。">
                                <TeamTh align="right" main="直接邀请" sortMark={directSortMark} sub="第 1 层" />
                              </Th>
                            ),
                            directIndirectVisible && (
                              <Th key="indirect" align="right" className="tm-col-num" title="这位成员的间接邀请（第 2 层及以下）人数、付费人数和订单额（USDT），只显示，不能点。">
                                <TeamTh align="right" main="间接邀请" sub="第 2 层及以下" />
                              </Th>
                            ),
                            selfPaymentVisible && (
                              <Th key="selfPayment" title="这位成员本人的付费状态、累计有效付款订单额（USDT）和单数，只显示，不能点。">
                                <TeamTh main="本人付费" sub="订单额 USDT · 单数" />
                              </Th>
                            ),
                            firstPaidVisible && (
                              <Th key="firstPaidAt" title="这位成员首笔有效付款订单的时间。">
                                <TeamTh main="首次付款时间" sub={zoneLabel} />
                              </Th>
                            ),
                            inviterVisible && (
                              <Th key="inviter" title={TEAM_INVITER_HEADER_TITLE}>
                                邀请人
                              </Th>
                            ),
                            firstSevenVisible && (
                              <Th key="firstSeven" align="right" className="tm-col-num" title={TEAM_FIRST_SEVEN_HEADER_TITLE}>
                                <TeamTh align="right" main="第 1–7 层" sub="付费 / 共 · 订单额 USDT" />
                              </Th>
                            ),
                            maxDepthVisible && (
                              <Th key="maxDepth" title="这位成员团队中最远一位未删除成员所在的层，没有成员写「—」。">
                                最深层级
                              </Th>
                            ),
                            fundsVisible && (
                              <Th key="balance" align="right" className="inv-col-num" title={`${fundsScopeNote}钱包里现在能用的钱：上面 USDT，下面 UVT。`}>
                                可用余额
                              </Th>
                            ),
                            fundsVisible && (
                              <Th key="unfinished" align="right" className="inv-col-num" title={`${fundsScopeNote}钱已从余额扣出、还没到账也没退回的提现，下面是笔数。`}>
                                <span className="inv-th-two">提现中<span>（USDT）</span></span>
                              </Th>
                            ),
                            fundsVisible && (
                              <Th key="totals" align="right" className="inv-col-num" title={`${fundsScopeNote}上面是已入账的充值，下面是已到账的提现本金，各带笔数；状态未确认时写「—」。`}>
                                <span className="inv-th-two">累计充值 / 提现<span>（USDT）</span></span>
                              </Th>
                            ),
                            loginVisible && (
                              <Th
                                key="login"
                                className="inv-col-login"
                                title={showIp
                                  ? "第一行是当前登录设备和在线情况；第二行是最近一次登录的时间和 IP。"
                                  : "第一行是当前登录设备和在线情况；第二行是最近一次登录的时间。"}
                              >
                                在线 · 最近登录
                              </Th>
                            ),
                            registeredVisible && (
                              <Th key="registered" className="inv-col-reg">
                                <TeamTh main="注册日期" sub={zoneLabel} />
                              </Th>
                            ),
                          ])}</Tr>
                        </thead>
                        <tbody inert={isRefreshing}>
                          {isLoading && !isRefreshing ? (
                            <TableLoading columns={colCount * 2 - 1} rows={Math.min(pageSize, 8)} />
                          ) : records.map((row) => {
                            const nickname = operatorNicknameText(row.nickname ?? "");
                            const target = memberHref(row, scope, canOpenUserDetail, returnTo);
                            const href = scope === "support" && target && !reach(target, ["service_m1_read", "service_m3_read"]) ? null : target;
                            const canOpenViaCallback = scope === "support" && row.navigable && row.customerId != null && Boolean(onOpenCustomer);
                            const stats = teamStatsView(row.teamStats);
                            const invTarget = inviterHref(row.inviter, scope, canOpenUserDetail, returnTo);
                            const invLink = scope === "support" && invTarget && !reach(invTarget, ["service_m1_read", "service_m3_read"]) ? null : invTarget;
                            return (
                              <Tr key={`${row.layer}:${row.userNo}`}>{gapped("td", [
                                <Td key="user" sticky="start" className="inv-col-user inv-td-user" data-member-cell={row.userNo}>
                                  <CustomerCell
                                    row={{
                                      nickname,
                                      userNo: row.userNo,
                                      ...(row.navigable && Object.hasOwn(row, "phoneFull") ? { phoneFull: row.phoneFull } : {}),
                                      ...(row.navigable && Object.hasOwn(row, "phoneMasked") ? { phoneMasked: row.phoneMasked } : {}),
                                    }}
                                    href={canOpenViaCallback ? undefined : href ?? undefined}
                                    onActivate={canOpenViaCallback ? () => onOpenCustomer?.(String(row.customerId)) : undefined}
                                    onNavigate={() => navigate(row.userNo, "member")}
                                  />
                                </Td>,
                                statusVisible && (
                                  <Td key="status" className="inv-col-status inv-td-status">
                                    <StatusLevelCell status={row.status} level={row.level} />
                                  </Td>
                                ),
                                layerVisible && (
                                  <Td key="layer" className="inv-col-layer inv-td-layer">
                                    <span className="inv-layer-text">第 {row.layer} 层</span>
                                  </Td>
                                ),
                                totalVisible && (
                                  <Td key="total" align="right" className="tm-col-num">
                                    <TeamMemberGroupCell
                                      group={stats.total}
                                      teamStatus={row.teamStatus}
                                      navigable={row.navigable}
                                      leadCount={sortBy === "TEAM_COUNT"}
                                      leadPaid={sortBy === "TEAM_PAID_COUNT"}
                                      leadAmount={sortBy === "TEAM_AMOUNT_USDT"}
                                      align="right"
                                    />
                                  </Td>
                                ),
                                directIndirectVisible && (
                                  <Td key="direct" align="right" className="tm-col-num">
                                    <TeamMemberGroupCell
                                      group={stats.direct}
                                      teamStatus={row.teamStatus}
                                      navigable={row.navigable}
                                      leadPaid={sortBy === "DIRECT_PAID_COUNT"}
                                      align="right"
                                    />
                                  </Td>
                                ),
                                directIndirectVisible && (
                                  <Td key="indirect" align="right" className="tm-col-num">
                                    <TeamMemberGroupCell
                                      group={stats.indirect}
                                      teamStatus={row.teamStatus}
                                      navigable={row.navigable}
                                      align="right"
                                    />
                                  </Td>
                                ),
                                selfPaymentVisible && (
                                  <Td key="selfPayment">
                                    <TeamMemberPaymentCell
                                      payment={stats.payment}
                                      teamStatus={row.teamStatus}
                                      navigable={row.navigable}
                                    />
                                  </Td>
                                ),
                                firstPaidVisible && (
                                  <Td key="firstPaidAt">
                                    <TeamMemberFirstPaidCell
                                      payment={stats.payment}
                                      teamStatus={row.teamStatus}
                                      navigable={row.navigable}
                                    />
                                  </Td>
                                ),
                                inviterVisible && (
                                  <Td key="inviter" data-inviter-cell={row.userNo}>
                                    <TeamMemberInviterCell
                                      inviter={row.inviter}
                                      href={invLink}
                                      onOpenCustomer={scope === "support" ? onOpenCustomer : undefined}
                                      onNavigate={() => navigate(row.userNo, "inviter")}
                                    />
                                  </Td>
                                ),
                                firstSevenVisible && (
                                  <Td key="firstSeven" align="right" className="tm-col-num">
                                    <TeamMemberGroupCell
                                      group={stats.firstSeven}
                                      teamStatus={row.teamStatus}
                                      navigable={row.navigable}
                                      align="right"
                                    />
                                  </Td>
                                ),
                                maxDepthVisible && (
                                  <Td key="maxDepth">
                                    {!row.navigable ? (
                                      <span className="tm-plain-dash">—</span>
                                    ) : row.teamStatus === "PENDING" ? (
                                      <TeamPending hideIcon />
                                    ) : stats.maxDepth.value !== null ? (
                                      <span className="inv-layer-text">第 {fmtNum(stats.maxDepth.value)} 层</span>
                                    ) : stats.maxDepth.reason ? (
                                      <TeamDash reason={stats.maxDepth.reason} />
                                    ) : (
                                      <span className="tm-plain-dash">—</span>
                                    )}
                                  </Td>
                                ),
                                fundsVisible && (
                                  <Td key="balance" align="right" className="inv-col-num inv-td-num">
                                    {row.fundsOutOfScope ? (
                                      <TeamDash
                                        reason={DRAWER_FUNDS_OUT_OF_SCOPE_REASON}
                                        tone="muted"
                                        ariaLabel={DRAWER_FUNDS_OUT_OF_SCOPE_ARIA}
                                      />
                                    ) : (
                                      <BalanceCell
                                        funds={row.funds}
                                        alone={!allFundsFailed}
                                        failedReason={allFundsFailed ? DRAWER_ALL_FUNDS_FAILED_REASON : DRAWER_FUND_FAILED_REASON}
                                      />
                                    )}
                                  </Td>
                                ),
                                fundsVisible && (
                                  <Td key="unfinished" align="right" className="inv-col-num inv-td-num">
                                    {row.fundsOutOfScope ? (
                                      <TeamDash
                                        reason={DRAWER_FUNDS_OUT_OF_SCOPE_REASON}
                                        tone="muted"
                                        ariaLabel={DRAWER_FUNDS_OUT_OF_SCOPE_ARIA}
                                      />
                                    ) : (
                                      <UnfinishedCell funds={row.funds} name={nickname || row.userNo} />
                                    )}
                                  </Td>
                                ),
                                fundsVisible && (
                                  <Td key="totals" align="right" className="inv-col-num inv-td-num">
                                    {row.fundsOutOfScope ? (
                                      <TeamDash
                                        reason={DRAWER_FUNDS_OUT_OF_SCOPE_REASON}
                                        tone="muted"
                                        ariaLabel={DRAWER_FUNDS_OUT_OF_SCOPE_ARIA}
                                      />
                                    ) : (
                                      <TotalsCell funds={row.funds} />
                                    )}
                                  </Td>
                                ),
                                loginVisible && (
                                  <Td key="login" className="inv-col-login inv-td-login">
                                    <LoginCell
                                      at={row.lastLoginAt}
                                      ip={row.lastLoginIp}
                                      showIp={showIp}
                                      presence={row.presenceLine}
                                      presenceSupported
                                    />
                                  </Td>
                                ),
                                registeredVisible && (
                                  <Td key="registered" className="inv-col-reg inv-td-reg">
                                    <InviteeRegDate value={row.registeredAt} />
                                  </Td>
                                ),
                              ])}</Tr>
                            );
                          })}
                        </tbody>
                      </Table>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Drawer>
  );
}

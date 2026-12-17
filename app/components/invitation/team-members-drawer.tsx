"use client";

/**
 * 邀请名单抽屉（二期：已发布团队统计版本，team.mode === "PUBLISHED"）。
 * 抽屉仅负责外壳（头部动态排序说明、根用户昵称与编码、根汇总条、无权/越界盒、焦点恢复、固定底栏分页）；
 * 工具条、筛选、提示、表格与分页内容复用 TeamMembersContent / TeamMembersPager。
 */
import { useSyncExternalStore } from "react";
import Link from "next/link";
import { businessListTime, businessStamp, businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { Clock3, Lock, TriangleAlert, Users } from "lucide-react";
import { Button, Drawer } from "@/app/components/rd";
import { useTeamMembers } from "./use-team-members";
import { TeamMembersContent, TeamMembersPager } from "./team-members-content";
import { TEAM_SORT_LABELS, TeamAmountText, TeamDash, TeamGrowthSummaryStrip } from "./team-cells";
import { fmtNum } from "@/lib/format";
import { focusAnalysisEntry, type InviteesDrawerProps } from "./invitees-drawer";
import "./invitation-view.css";
import "./team-view.css";

const DRAWER_COLUMNS_ID = "invitees-members-v2";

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
  analysisHref,
  focusAnalysis,
  onOpenAnalysis,
}: InviteesDrawerProps) {
  const zoneLabel = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone).label;
  const members = useTeamMembers({
    open, subject, scope, initialRelation, initialPage, initialViewState, initialFocus, scopedReader,
    onViewStateChange, onTeamReadFailure, onCustomerMissing, tableKey: DRAWER_COLUMNS_ID,
  });

  const {
    sortBy, sortDirection, rootIdentity, forbidden, outOfScope,
    isFirstLoading, fresh, rootView, error, data, freshNow, fundsVisible, loginVisible,
    teamWindow, changeTeamWindow, rootGrowth, growthEnabled, showRecentMembers,
  } = members;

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

  const displayName = rootIdentity?.name ?? (subject?.name.trim() || "");
  const displayUserNo = rootIdentity?.userNo ?? subject?.userNo ?? "";
  // 恢复时只有存下的定位键，等名单确认根仍在可读范围再开放入口。
  const confirmedRoot = !initialViewState || !!rootIdentity;

  const drawerExplain = sortBy === "DEFAULT"
    ? "直接邀请为第 1 层，间接邀请为第 2 层及以下全部，全部含所有层。默认按层级从低到高、同层新注册在前、再按用户编码排列。"
    : `直接邀请为第 1 层，间接邀请为第 2 层及以下全部，全部含所有层。当前按「${TEAM_SORT_LABELS[sortBy]}」${sortDirection === "DESC" ? "从多到少" : "从少到多"}排列，缺值排在最后。`;

  const footerNode = members.showPager && members.pagingTotal !== null
    ? <TeamMembersPager variant="drawer" members={members} />
    : undefined;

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
        <span className="inv-drawer-sub-row">
          <span className="inv-drawer-sub-id">
            {displayName && <span className="inv-drawer-who">{displayName}</span>}
            {displayName && <span aria-hidden>·</span>}
            <span data-mono="">{displayUserNo}</span>
          </span>
          {analysisHref && confirmedRoot && !forbidden && (
            <Link
              ref={focusAnalysis ? focusAnalysisEntry : undefined}
              href={analysisHref}
              prefetch={false}
              className="rd-btn inv-analysis-entry"
              data-variant="secondary"
              data-size="sm"
              onNavigate={onOpenAnalysis}
            >
              打开团队分析
            </Link>
          )}
        </span>
      ) : undefined}
      footer={footerNode}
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
                          {readAtLabel}加载于 <time dateTime={readTime.iso} title={readTime.full}>{readAtText}</time>（{zoneLabel}）
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="tm-sum-a2">正在读取团队统计…</span>
                  )}
                </div>
              </div>
            )}

            {((growthEnabled && isFirstLoading) || rootGrowth) && (
              <TeamGrowthSummaryStrip
                growth={rootGrowth}
                teamWindow={teamWindow}
                onWindowChange={growthEnabled ? changeTeamWindow : undefined}
                loading={isFirstLoading}
                subjectLabel={displayName || displayUserNo || "这位用户"}
                onOpenTotal={(count) => showRecentMembers("total", count)}
                onOpenDirect={(count) => showRecentMembers("direct", count)}
              />
            )}

            <TeamMembersContent
              variant="drawer"
              open={open}
              members={members}
              scope={scope}
              canOpenUserDetail={canOpenUserDetail}
              returnTo={returnTo}
              onOpenCustomer={onOpenCustomer}
              onProfileNavigate={navigate}
              teamUpdatedNotice={teamUpdatedNotice}
            />
          </>
        )}
      </div>
    </Drawer>
  );
}

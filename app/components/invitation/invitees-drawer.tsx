"use client";

/**
 * 邀请名单抽屉（共用件：C1 用户列表、M1「我的客户」、M1「客户统计」）。
 * 版式与层次对齐 M1 统计明细抽屉（Drawer wide + PageTabs + Table + Pager）：
 * - 标题带对象名字与用户编码；
 * - 「直接邀请 N」「间接邀请 N」两页签，点哪个数字就开哪个页签，切页签回第 1 页；
 * - 列序与 C1 用户列表对齐，窄屏抽屉内表格横向滚动、首列固定、两侧影子提示，分页固定在 Drawer 底栏；
 * - 完整覆盖加载、读取失败可重试、0 人、名单不全（PARTIAL）、客服无权（403 SUPPORT_TEAM_READ_FORBIDDEN）、资金范围、旧版响应与不可点行。
 */
import { useEffect, useEffectEvent, useId, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Users } from "lucide-react";
import {
  BlockState, Button, Cell, Drawer, Notice, Pager, PageTabs,
  StatusTag, Table, TableLoading, Td, Th, Tr, useTabIds,
} from "@/app/components/rd";
import {
  BalanceCell, LoginCell, StatusLevelCell, statusView, TotalsCell, UnfinishedCell,
} from "@/app/components/domain-views/c-tabs/c1-user-cells";
import { gapped, useEvenGaps } from "@/app/components/domain-views/even-gaps";
import {
  InvitationCountsCell, invitationCountsHeaderExplain, invitationCountsView,
} from "./invitation-counts-cell";
import { fetchInviteesForTeam, teamReadFailure, type TeamMembersPage } from "@/lib/admin/team-members-client";
import { teamMembersView } from "@/lib/admin/team-display";
import type { TeamContext, TeamDirection, TeamRelation, TeamSort, TeamWindow } from "@/lib/admin/team-statistics";
import { TeamMembersDrawer } from "./team-members-drawer";
import { businessListTime, businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { useReach } from "@/lib/nav/use-reach";
import { teamHref, teamSource } from "@/lib/nav/team-analysis";
import { forgetDrawerSource } from "@/lib/nav/team-drawer-trip";
import { displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import {
  DEFAULT_INVITEE_PAGE_SIZE,
  INVITEE_PAGE_SIZES,
  inviteesDenial,
  type InviteePageSize,
  type InviteeRecord,
  type InviteeRelation,
  type InviteesPage,
} from "@/lib/admin/invitees-client";
import { fmtNum } from "@/lib/format";
import "./invitation-view.css";

export interface InviteesSubject {
  /** 接口定位键：C1 为 userNo / userKey，客服为 customerId。 */
  targetId: string;
  team?: TeamContext;
  name: string;
  userNo: string;
  directCount?: number | null;
  indirectCount?: number | null;
}

export interface TeamMembersViewState {
  relation: TeamRelation;
  paymentStatus: "ALL" | "PAID" | "UNPAID";
  keyword: string;
  layer?: number;
  vRank: string;
  teamWindow?: TeamWindow;
  registeredWithin?: TeamWindow;
  sortBy: TeamSort;
  sortDirection: TeamDirection;
  page: number;
  pageSize: InviteePageSize;
}

export interface InviteesDrawerProps {
  open: boolean;
  subject: InviteesSubject | null;
  initialRelation: TeamRelation;
  /** 可选：初始页码，默认第 1 页。 */
  initialPage?: number;
  /** 外部恢复抽屉筛选、排序、分页状态（如 returnTo 往返）。 */
  initialViewState?: Partial<TeamMembersViewState>;
  /** 外部从资料页返回抽屉时恢复焦点到原成员或邀请人链接（F02）。 */
  initialFocus?: { member: string; column: "member" | "inviter" };
  /** 抽屉筛选、排序、分页状态变化通知。 */
  onViewStateChange?: (state: TeamMembersViewState) => void;
  onProfileNavigate?: (member: string, column: "member" | "inviter") => void;
  scopedReader?: boolean;
  /** 409 TEAM_STATISTICS_CHANGED 自动回到第 1 页重读后的联动提示条。 */
  teamUpdatedNotice?: { asOfText: string; onDismiss?: () => void } | null;
  scope: "c1" | "support";
  /** C1 中当前账号是否有权打开用户详情（user_c1hub_read）；无权时即使 navigable=true 也显示为纯文字。 */
  canOpenUserDetail?: boolean;
  /** 跳转详情页时携带的返回地址（ST-60）。 */
  returnTo?: string;
  /** 关闭抽屉后把焦点交回触发人数按钮（OP-46）。 */
  returnFocus?: () => HTMLElement | null;
  onClose: () => void;
  onTeamReadFailure?: (failure: ReturnType<typeof teamReadFailure>) => void;
  onCustomerMissing?: (customerId: string) => void;
  /** 客服工作台可选回调：点可点行时直接打开客户资料抽屉；不传时跳完整客户档案路由。 */
  onOpenCustomer?: (customerId: string) => void;
  /** 只有允许从这张表进入分析且能保存返回坐标的调用方才传 onOpenAnalysis。 */
  analysisHref?: string | null;
  focusAnalysis?: boolean;
  onOpenAnalysis?: () => void;
  /** 可选自定义分页加载函数（不传时默认调用 invitees-client 的请求）。 */
  loadPage?: (params: {
    targetId: string;
    scope: "c1" | "support";
    relation: InviteeRelation;
    pageNum: number;
    pageSize: InviteePageSize;
    signal: AbortSignal;
  }) => Promise<InviteesPage>;
}

/** 注册日期：按业务时区只显示 YYYY-MM-DD，悬停看完整时间（TX-26 / ST-04），时区由列头注明一次。 */
function InviteeRegDate({ value }: { value: unknown }) {
  useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const time = businessListTime(value);
  if (!time.iso) return <span className="rd-list-time">{time.short}</span>;
  return <time className="rd-list-time" dateTime={time.iso} title={time.full}>{time.full.slice(0, 10)}</time>;
}

/** 旧版响应（无等级字段）只显示账户状态，不画紫色「—」。 */
function LegacyStatusCell({ status }: { status: unknown }) {
  const key = String(status ?? "").toUpperCase();
  const view = statusView(status);
  return <StatusTag tone={view.tone} icon={view.icon} filled={key !== "ACTIVE"}>{view.label}</StatusTag>;
}

const DRAWER_RETRY_HINT = "点上方「重试」再读一次";
const DRAWER_FUND_FAILED_REASON = "这一行资金加载失败，点上方「重试」再读一次。";
const DRAWER_ALL_FUNDS_FAILED_REASON = "这一页的资金都没读出来，点上方「重试」重新加载这一页。";
const DRAWER_FUNDS_OUT_OF_SCOPE_REASON = "不是你名下的客户，不显示资金。";

type InviteesDisplayMeta = Pick<InviteesPage, "showFunds" | "fundsVisibility" | "hasMemberDetails" | "showIp">;

function tabCountValue(value: number | null | undefined): number | string {
  if (value === null || value === undefined) return "—";
  return value === 0 ? 0 : fmtNum(value);
}

function targetHref(
  row: InviteeRecord,
  scope: "c1" | "support",
  canOpenUserDetail: boolean,
  returnTo?: string,
): string | null {
  if (!row.navigable) return null;
  if (scope === "c1") {
    if (!canOpenUserDetail || !row.userNo) return null;
    const base = `/users/search/${encodeURIComponent(row.userNo)}`;
    return returnTo ? `${base}?${new URLSearchParams({ returnTo }).toString()}` : base;
  }
  if (row.customerId === undefined || row.customerId === null || String(row.customerId).trim() === "") return null;
  const base = `/service/customers/${encodeURIComponent(String(row.customerId))}`;
  const query = new URLSearchParams({ source: "M1" });
  if (returnTo) query.set("returnTo", returnTo);
  return `${base}?${query.toString()}`;
}

export function focusAnalysisEntry(link: HTMLAnchorElement | null) {
  // 抽屉通过 portal 挂载，等外框的初始聚焦完成后再交给入口。
  if (link) requestAnimationFrame(() => { if (link.isConnected) link.focus({ preventScroll: true }); });
}

export function InviteesDrawer(props: Omit<InviteesDrawerProps, "analysisHref" | "onOpenAnalysis"> & {
  onOpenAnalysis?: (tripId: string) => void;
}) {
  const reach = useReach();
  const { open, scope, subject, returnTo, onOpenAnalysis } = props;
  const source = open && onOpenAnalysis && teamSource(scope, returnTo ?? null, reach);
  // 链接先拿到编号，真正导航时才保存这次已应用的条件。
  const tripId = useMemo(() => open ? crypto.getRandomValues(new Uint32Array(4)).join("-") : "", [open, subject?.targetId]);
  const analysisHref = source && !source.detail && subject && subject.team?.mode !== "NO_ACCESS"
    ? teamHref(scope, scope === "support" ? subject.targetId : subject.userNo, reach, source.href, tripId) : null;
  const drawer: InviteesDrawerProps = {
    ...props, analysisHref, onOpenAnalysis: () => onOpenAnalysis?.(tripId),
    onClose: () => { forgetDrawerSource(); props.onClose(); },
    onViewStateChange: view => {
      const initial = props.initialViewState;
      // 名单读取成功也可能收回越界页码；主动翻页在翻页入口解绑。
      if (props.focusAnalysis && initial && (Object.keys(view) as (keyof TeamMembersViewState)[]).some(key => key !== "page" && initial[key] !== view[key])) {
        forgetDrawerSource();
      }
      props.onViewStateChange?.(view);
    },
  };
  if (subject?.team?.mode === "PUBLISHED" && !props.loadPage) {
    return <TeamMembersDrawer {...drawer} />;
  }
  return <LegacyInviteesDrawer {...drawer} />;
}

function LegacyInviteesDrawer({
  open,
  subject,
  initialRelation,
  initialPage = 1,
  initialViewState,
  onViewStateChange,
  focusAnalysis,
  scope,
  canOpenUserDetail = true,
  returnTo,
  returnFocus,
  onClose,
  onCustomerMissing,
  onTeamReadFailure,
  onOpenCustomer,
  analysisHref,
  onOpenAnalysis,
  loadPage,
}: InviteesDrawerProps) {
  const legacyInitialRelation: InviteeRelation = (initialViewState?.relation ?? initialRelation) === "INDIRECT" ? "INDIRECT" : "DIRECT";
  const startPage = initialViewState?.page ?? initialPage;
  const startSize = initialViewState?.pageSize ?? DEFAULT_INVITEE_PAGE_SIZE;
  const tabIds = useTabIds();
  const reach = useReach();
  const [relation, setRelation] = useState<InviteeRelation>(legacyInitialRelation);
  const [page, setPage] = useState(startPage);
  const [pageSize, setPageSize] = useState<InviteePageSize>(startSize);
  const [retryTick, setRetryTick] = useState(0);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<InviteesPage | TeamMembersPage | null>(null);
  const [lastMeta, setLastMeta] = useState<InviteesDisplayMeta | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState<"" | "support-team" | "generic">("");
  const [tabTotals, setTabTotals] = useState<{ direct: number | null; indirect: number | null }>({
    direct: subject?.directCount ?? null,
    indirect: subject?.indirectCount ?? null,
  });

  const team = subject?.team;
  const version = team?.mode === "PUBLISHED" ? team.teamVersion : team?.mode;
  const subjectKey = open && subject ? `${subject.targetId}:${initialRelation}:${initialPage}:${version}` : "";

  // 打开另一个对象或从另一列进入时，先重置查询，再发请求。
  const [activeKey, setActiveKey] = useState(subjectKey);
  useEffect(() => {
    setActiveKey(subjectKey);
    if (!open || !subject) return;
    setRelation(legacyInitialRelation);
    setPage(startPage);
    setPageSize(startSize);
    setData(null);
    setLastMeta(null);
    setError("");
    setForbidden("");
    setTabTotals({
      direct: subject.directCount ?? null,
      indirect: subject.indirectCount ?? null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectKey]);

  const notifyView = useEffectEvent((state: TeamMembersViewState) => onViewStateChange?.(state));
  useEffect(() => {
    if (subjectKey && activeKey === subjectKey) notifyView({ relation, page, pageSize, paymentStatus: "ALL",
      keyword: "", vRank: "", sortBy: "DEFAULT", sortDirection: "ASC" });
  }, [subjectKey, activeKey, relation, page, pageSize]);

  const reportFailure = useEffectEvent((failure: ReturnType<typeof teamReadFailure>) => onTeamReadFailure?.(failure));
  const customerMissing = useEffectEvent((customerId: string) => {
    onClose();
    onCustomerMissing?.(customerId);
  });
  const targetId = open && subject ? subject.targetId : "";

  useEffect(() => {
    if (!open || !targetId || activeKey !== subjectKey) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setForbidden("");

    const task = loadPage
      ? loadPage({ targetId, scope, relation, pageNum: page, pageSize, signal: controller.signal })
      : fetchInviteesForTeam(scope, targetId, { relation, pageNum: page, pageSize, signal: controller.signal }, team);

    void task.then(
      (result) => {
        if (controller.signal.aborted) return;
        if (result.status === "FAILED") {
          setData(null);
          setError("暂时没读出邀请名单，请稍后重试。");
          return;
        }
        setData(result);
        if (result.status === "UNAVAILABLE") {
          setError(teamMembersView(result).reason ?? "");
          return;
        }
        setLastMeta({
          showFunds: result.showFunds,
          fundsVisibility: result.fundsVisibility,
          hasMemberDetails: result.hasMemberDetails,
          showIp: result.showIp,
        });
        if ("team" in result && result.status === "PARTIAL") {
          const pages = teamMembersView(result).pageCount;
          if (pages !== null && page > Math.max(1, pages)) setPage(Math.max(1, pages));
        }
        if (result.status === "AVAILABLE" && result.total !== null) {
          setTabTotals((prev) => (
            relation === "DIRECT"
              ? { ...prev, direct: result.total }
              : { ...prev, indirect: result.total }
          ));
          const maxPage = Math.max(1, Math.ceil(result.total / pageSize));
          if (page > maxPage) {
            setPage(maxPage);
          }
        }
      },
      (cause) => {
        if (controller.signal.aborted) return;
        setData(null);
        const failure = teamReadFailure(cause);
        reportFailure(failure);
        if (failure.kind === "out-of-scope") {
          customerMissing(targetId);
          return;
        }
        const denial = inviteesDenial(cause);
        if (denial === "session") return;
        if (denial) {
          setForbidden(denial);
          announcePermissionDenied({ silent: true });
          return;
        }
        setError(supportContractReadError(cause) ?? displayAdminReadError(cause));
      },
    ).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });

    return () => controller.abort();
  }, [open, targetId, activeKey, subjectKey, scope, relation, page, pageSize, retryTick, team]);

  const switchRelation = (next: InviteeRelation) => {
    if (next === relation) return;
    setRelation(next);
    setPage(1);
    setData(null);
    setError("");
    setForbidden("");
    setLoading(true);
  };

  const retry = () => setRetryTick((tick) => tick + 1);

  const handleClose = () => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest(".rd-drawer")) {
      const target = returnFocus?.();
      if (target?.isConnected) target.focus({ preventScroll: true });
    }
    onClose();
  };

  const tableId = useId();
  const zoneLabel = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone).label;
  const showLayer = relation === "INDIRECT";
  const activeMeta = data ?? lastMeta;
  const hasMeta = activeMeta !== null;
  const showFunds = activeMeta?.showFunds ?? false;
  const fundsVisibility = activeMeta?.fundsVisibility ?? "NONE";
  const hasMemberDetails = activeMeta?.hasMemberDetails ?? false;
  const showIp = activeMeta?.showIp ?? false;
  const showDetailColumns = hasMemberDetails;
  const colCount = 3 + (showLayer ? 1 : 0) + (showDetailColumns ? 2 : 0) + (showFunds ? 3 : 0);
  const isLoading = loading || (!data && !error && !forbidden && Boolean(targetId));
  const isFirstLoading = isLoading && !hasMeta;
  // 二期按本次已读且命中的条数分页，根汇总不变。第一期仍用页签人数。
  const pagingTotal = data && "team" in data ? data.total : relation === "DIRECT" ? tabTotals.direct : tabTotals.indirect;
  const showPager = !forbidden && !error && data && data.status !== "FAILED";
  // 读取范围可能在翻页时缩小。确切人数只用于展示，不能据此继续请求不可读的页。
  const lastReadablePage = data?.total == null ? 1 : Math.max(1, Math.ceil(data.total / pageSize));
  const records = data?.records ?? [];
  const isEmpty = !isLoading && Boolean(data) && records.length === 0 && data?.status === "AVAILABLE";
  const isPartialEmpty = !isLoading && data?.status === "PARTIAL" && records.length === 0;
  const hasUnnavigable = scope === "support" && records.some((row) => !row.navigable);
  const fundsReadableRows = showFunds ? records.filter((row) => !row.fundsOutOfScope).length : 0;
  const fundErrorRows = showFunds ? records.filter((row) => !row.fundsOutOfScope && row.funds?.status === "ERROR").length : 0;
  const allFundsFailed = !isLoading && fundsReadableRows > 0 && fundErrorRows === fundsReadableRows;
  const partialFundsFailed = !isLoading && fundErrorRows > 0 && !allFundsFailed;
  const incompleteCountRows = !isLoading && showDetailColumns
    ? records.filter((row) => invitationCountsView(row.invitationCounts).kind === "unavailable").length
    : 0;
  const showPartialRetryNotice = !allFundsFailed && (partialFundsFailed || incompleteCountRows > 0);
  const partialRetryText = partialFundsFailed && incompleteCountRows > 0
    ? "部分成员的资金和邀请人数暂时没读全，其余资料照常。"
    : partialFundsFailed
      ? "部分成员的资金暂时没读出来，其余资料照常。"
      : "部分成员的邀请人数暂时没读全，其余资料照常。";
  const legacyNote = hasMeta && !hasMemberDetails && !isEmpty && !isPartialEmpty
    ? "成员的等级、人数和登录情况要等系统升级后才显示。"
    : "";
  const fundsScopeNote = fundsVisibility === "OWN_CUSTOMERS" ? "只显示你名下客户的资金。" : "";
  const scopeNote = hasUnnavigable
    ? (fundsVisibility === "OWN_CUSTOMERS"
      ? "带下划线的客户在你的查看范围内，可点开资料；其余仅显示基本资料。资金只显示你名下的客户，其余写「—」。"
      : "带下划线的客户在你的查看范围内，可点开资料；其余仅显示基本资料。")
    : (fundsVisibility === "OWN_CUSTOMERS" && !isLoading && records.length > 0
      ? "资金列只显示你名下客户的资金。"
      : "");
  const displayName = subject?.name.trim() || "";

  useEvenGaps(tableId, [open, hasMeta, data, isLoading, colCount, pageSize]);

  return (
    <Drawer
      wide
      open={open && Boolean(subject)}
      onClose={handleClose}
      title="邀请名单"
      icon={Users}
      tone="role-3"
      explain="直接邀请为第 1 层，间接邀请为第 2 层及以下全部；按层级从低到高、同层新注册在前排列。"
      sub={subject && (
        <span className="inv-drawer-sub-row">
          <span className="inv-drawer-sub-id">
            {displayName && <span className="inv-drawer-who">{displayName}</span>}
            {displayName && <span aria-hidden>·</span>}
            <span data-mono="">{subject.userNo}</span>
          </span>
          {analysisHref && !forbidden && (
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
      )}
      footer={showPager && pagingTotal !== null && pagingTotal > 0 ? (
        <div className="inv-drawer-footer">
          <Pager
            label="邀请名单"
            sizeLabel="邀请名单"
            total={pagingTotal}
            page={page}
            pageSize={pageSize}
            sizes={INVITEE_PAGE_SIZES}
            loading={isLoading}
            canNext={page < lastReadablePage}
            onPage={(nextPage) => {
              if (nextPage === page || (nextPage > page && nextPage > lastReadablePage)) return;
              forgetDrawerSource();
              setLoading(true);
              setPage(Math.min(nextPage, lastReadablePage));
            }}
            onPageSize={(size) => {
              const nextSize = size as InviteePageSize;
              if (nextSize === pageSize && page === 1) return;
              setLoading(true);
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </div>
      ) : undefined}
    >
      <div className="inv-drawer-content">
        <PageTabs
          label="邀请关系"
          ids={tabIds}
          value={relation}
          onChange={switchRelation}
          items={[
            { value: "DIRECT", label: "直接邀请", count: tabCountValue(tabTotals.direct), countTone: "neutral" },
            { value: "INDIRECT", label: "间接邀请", count: tabCountValue(tabTotals.indirect), countTone: "neutral" },
          ]}
        />

        <div {...tabIds.panel(relation)} className="inv-drawer-pane">
          {forbidden === "support-team" ? (
            <BlockState
              state="denied"
              title="没有查看团队成员名单的权限"
              detail="需要「客户资料 · 团队与互动」权限，请联系管理员在「角色管理」里开通。"
            />
          ) : forbidden === "generic" ? (
            <BlockState
              state="denied"
              title="没有查看邀请名单的权限"
              detail="当前账号无权查看这位用户的邀请名单，请联系超级管理员。"
            />
          ) : error ? (
            <BlockState
              state="error"
              title="邀请名单加载失败"
              detail={error}
              onRetry={retry}
            />
          ) : (isLoading || data) && (
            <>
              {data?.status === "PARTIAL" && !isPartialEmpty && (
                <Notice tone="warn" action={<Button size="sm" onClick={retry}>重试</Button>}>
                  部分成员暂时读不到，名单可能不全，可稍后重试
                </Notice>
              )}
              {data?.status === "UNKNOWN" && (
                <Notice tone="warn" action={<Button size="sm" onClick={retry}>重试</Button>}>
                  邀请关系数据暂时无法完整核对，当前名单可能不完整。
                </Notice>
              )}
              {allFundsFailed && (
                <Notice tone="warn" title="资金加载失败" action={<Button size="sm" onClick={retry}>重试</Button>}>
                  {incompleteCountRows > 0
                    ? "可用余额、提现中和累计数据加载失败，部分成员的邀请人数也没读全。点「重试」重新加载这一页。"
                    : "可用余额、提现中和累计数据加载失败，其余资料照常。点「重试」重新加载这一页。"}
                </Notice>
              )}
              {showPartialRetryNotice && (
                <Notice tone="neutral" action={<Button size="sm" onClick={retry}>重试</Button>}>
                  {partialRetryText}
                </Notice>
              )}
              {legacyNote && (
                <p className="inv-drawer-scope-note">{legacyNote}</p>
              )}
              {scopeNote && (
                <p className="inv-drawer-scope-note">{scopeNote}</p>
              )}
              {isFirstLoading ? (
                <BlockState state="loading" title="正在加载邀请名单…" />
              ) : isEmpty ? (
                <BlockState
                  state="empty"
                  title={relation === "DIRECT" ? "暂无直接邀请成员" : "暂无间接邀请成员"}
                  detail={relation === "DIRECT"
                    ? "这位用户还没有直接邀请注册的成员。"
                    : "这位用户的直接邀请成员还没有继续邀请他人。"}
                />
              ) : isPartialEmpty ? (
                <div className="rd-block-state inv-partial-empty" data-state="empty" role="status">
                  <div className="rd-block-state-body">
                    <div className="rd-block-state-title">这一页的成员暂时读不到</div>
                    <div className="rd-block-state-detail">
                      {page > 1
                        ? "部分邀请关系暂时无法读取，可稍后重试，或回到第 1 页查看已读到的成员。"
                        : "部分邀请关系暂时无法读取，可稍后重试。"}
                    </div>
                  </div>
                  <div className="rd-block-state-action inv-partial-actions">
                    <Button size="sm" onClick={retry}>重试</Button>
                    {page > 1 && (
                      <Button size="sm" onClick={() => { forgetDrawerSource(); setLoading(true); setPage(1); }}>回到第 1 页</Button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="inv-drawer-table">
                  {isLoading && <span className="rd-sr-only" role="status">正在加载邀请名单…</span>}
                  <Table
                    id={tableId}
                    label={relation === "DIRECT" ? "直接邀请名单" : "间接邀请名单"}
                    density="compact"
                    className="inv-list-table"
                    aria-busy={isLoading}
                  >
                    <thead>
                      <Tr>{gapped("th", [
                        <Th key="user" sticky="start" className="inv-col-user">用户</Th>,
                        <Th key="status" className="inv-col-status">{showDetailColumns ? "状态 · 等级" : "账户状态"}</Th>,
                        showLayer && <Th key="layer" className="inv-col-layer">层级</Th>,
                        showDetailColumns && (
                          <Th
                            key="invites"
                            align="right"
                            className="inv-col-invites"
                            title={invitationCountsHeaderExplain(false)}
                          >
                            邀请人数
                          </Th>
                        ),
                        showFunds && (
                          <Th
                            key="balance"
                            align="right"
                            className="inv-col-num"
                            title={`${fundsScopeNote}钱包里现在能用的钱：上面 USDT，下面 UVT。`}
                          >
                            可用余额
                          </Th>
                        ),
                        showFunds && (
                          <Th
                            key="unfinished"
                            align="right"
                            className="inv-col-num"
                            title={`${fundsScopeNote}钱已从余额扣出、还没到账也没退回的提现，下面是笔数。状态暂时无法确认的单另写，不算进金额。`}
                          >
                            <span className="inv-th-two">提现中<span>（USDT）</span></span>
                          </Th>
                        ),
                        showFunds && (
                          <Th
                            key="totals"
                            align="right"
                            className="inv-col-num"
                            title={`${fundsScopeNote}上面是已入账的充值，下面是已到账的提现本金，各带笔数；状态未确认时写「—」。`}
                          >
                            <span className="inv-th-two">累计充值 / 提现<span>（USDT）</span></span>
                          </Th>
                        ),
                        showDetailColumns && (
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
                        <Th key="reg" className="inv-col-reg">
                          <span className="inv-th-time">
                            注册日期
                            <small>{zoneLabel}</small>
                          </span>
                        </Th>,
                      ])}</Tr>
                    </thead>
                    <tbody>
                      {isLoading ? (
                        <TableLoading columns={colCount * 2 - 1} rows={Math.min(pageSize, 10)} />
                      ) : records.map((row) => {
                        const nickname = operatorNicknameText(row.nickname ?? "");
                        const who = nickname ? `${nickname} ${row.userNo}` : row.userNo;
                        const target = targetHref(row, scope, canOpenUserDetail, returnTo);
                        const href = scope === "support" && target && !reach(target, ["service_m1_read", "service_m3_read"]) ? null : target;
                        const canOpenViaCallback = scope === "support" && row.navigable && row.customerId != null && Boolean(onOpenCustomer);
                        const userTitle = (canOpenViaCallback || href)
                          ? `${who} · 点开看资料`
                          : (scope === "support" && !row.navigable ? `${who} · 不在你的客户范围内，不能打开资料` : who);
                        const userMain = canOpenViaCallback ? (
                          <button
                            type="button"
                            className="rd-cell-link inv-drawer-user-link"
                            onClick={() => onOpenCustomer?.(String(row.customerId))}
                          >
                            {nickname || <span data-mono="">{row.userNo}</span>}
                          </button>
                        ) : href ? (
                          <Link
                            className="rd-cell-link inv-drawer-user-link"
                            href={href}
                            prefetch={false}
                            onClick={onClose}
                          >
                            {nickname || <span data-mono="">{row.userNo}</span>}
                          </Link>
                        ) : (
                          <span className="inv-drawer-user-plain-name rd-cell-clip">
                            {nickname || <span data-mono="">{row.userNo}</span>}
                          </span>
                        );
                        const userSub = nickname
                          ? <span className="inv-drawer-user-sub" data-mono="">{row.userNo}</span>
                          : undefined;
                        return (
                          <Tr key={`${row.layer}:${row.userNo}`}>{gapped("td", [
                            <Td key="user" sticky="start" className="inv-col-user inv-td-user">
                              <Cell main={userMain} sub={userSub} title={userTitle} />
                            </Td>,
                            <Td key="status" className="inv-col-status inv-td-status">
                              {showDetailColumns
                                ? <StatusLevelCell status={row.status} level={row.level} />
                                : <LegacyStatusCell status={row.status} />}
                            </Td>,
                            showLayer && (
                              <Td key="layer" className="inv-col-layer inv-td-layer">
                                <span className="inv-layer-text">第 {row.layer} 层</span>
                              </Td>
                            ),
                            showDetailColumns && (
                              <Td key="invites" align="right" className="inv-col-invites inv-td-invites">
                                <InvitationCountsCell
                                  view={invitationCountsView(row.invitationCounts)}
                                  subjectName={nickname || row.userNo}
                                  unavailableHint={allFundsFailed ? "点上方「重试」重新加载这一页" : DRAWER_RETRY_HINT}
                                />
                              </Td>
                            ),
                            showFunds && (
                              <Td key="balance" align="right" className="inv-col-num inv-td-num">
                                <BalanceCell
                                  funds={row.funds}
                                  alone={!allFundsFailed}
                                  failedReason={allFundsFailed ? DRAWER_ALL_FUNDS_FAILED_REASON : DRAWER_FUND_FAILED_REASON}
                                  outOfScopeReason={row.fundsOutOfScope ? DRAWER_FUNDS_OUT_OF_SCOPE_REASON : undefined}
                                />
                              </Td>
                            ),
                            showFunds && (
                              <Td key="unfinished" align="right" className="inv-col-num inv-td-num">
                                {row.fundsOutOfScope ? (
                                  <span className="rd-weak">—</span>
                                ) : (
                                  <UnfinishedCell funds={row.funds} name={nickname || row.userNo} />
                                )}
                              </Td>
                            ),
                            showFunds && (
                              <Td key="totals" align="right" className="inv-col-num inv-td-num">
                                {row.fundsOutOfScope ? (
                                  <span className="rd-weak">—</span>
                                ) : (
                                  <TotalsCell funds={row.funds} />
                                )}
                              </Td>
                            ),
                            showDetailColumns && (
                              <Td key="login" className="inv-col-login inv-td-login">
                                <LoginCell
                                  at={row.lastLoginAt}
                                  ip={row.lastLoginIp}
                                  showIp={showIp}
                                  presence={row.presenceLine}
                                  presenceSupported={hasMemberDetails}
                                />
                              </Td>
                            ),
                            <Td key="reg" className="inv-col-reg inv-td-reg">
                              <InviteeRegDate value={row.registeredAt} />
                            </Td>,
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
      </div>
    </Drawer>
  );
}

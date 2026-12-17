"use client";

/**
 * 团队成员名单共用内容与分页（二期：抽屉与用户详情内嵌共用同一份工具条、筛选、提示、表格与分页）。
 * - variant="drawer"：保持 C1 邀请名单抽屉既有版式、对齐、文案和固定底栏分页不变；
 * - variant="embedded"：用户详情 / 客服完整资料内嵌态，名单随页撑开、整页单层滚动、翻页/改条件按需回滚名单标题、
 *   加载保持原高度、0 人/失败最少半屏、表头无横滚时原生吸顶且需横滚时保留滚动区与首列固定并同步镜像吸顶表头，
 *   同步落齐数值列右对齐、受限三列资金统一样式与读屏、当前邀请人 / 1–7 层列头说明、资金在线读取时点及返回焦点。
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import * as Popover from "@radix-ui/react-popover";
import { Filter, Info, RefreshCw, Search, X } from "lucide-react";
import {
  Button, ColumnPicker, Notice, Pager, PageTabs, Segments, Select,
  Table, TableLoading, Td, Th, Tr, useTabIds,
} from "@/app/components/rd";
import { inviterHref, memberHref, type useTeamMembers } from "./use-team-members";
import { CustomerCell, CustomerFilterNotice } from "@/app/components/domain-views/customer-cell";
import { prioritizeExplicitPageScroll } from "@/app/components/shell/use-page-tab-scroll";
import {
  BalanceCell, LoginCell, StatusLevelCell, TotalsCell, UnfinishedCell,
} from "@/app/components/domain-views/c-tabs/c1-user-cells";
import { gapped, useEvenGaps } from "@/app/components/domain-views/even-gaps";
import {
  TEAM_FIRST_SEVEN_HEADER_TITLE, TEAM_INVITER_HEADER_TITLE, TEAM_SORT_LABELS, TEAM_WINDOW_ZONE_NOTE,
  TeamDash, TeamMemberFirstPaidCell, TeamMemberGroupCell, TeamMemberInviterCell, TeamMemberPaymentCell,
  TeamPending, TeamSortControls, TeamSortMark, TeamTh,
} from "./team-cells";
import { teamGrowthView, teamMembersView, teamStatsView } from "@/lib/admin/team-display";
import { INVITEE_PAGE_SIZES } from "@/lib/admin/invitees-client";
import { businessListTime, businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { CUSTOMER_FILTER_NOT_RETAINED } from "@/lib/admin/customer-phone";
import { useReach } from "@/lib/nav/use-reach";
import { fmtNum } from "@/lib/format";
import type { MemberInviter, TeamMember } from "@/lib/admin/team-members-client";
import "./invitation-view.css";
import "./team-view.css";

export type TeamMembersController = ReturnType<typeof useTeamMembers>;
export type TeamMembersFocus = { member: string; column: "member" | "inviter" };

const FUND_FAILED_REASON = "这一行资金加载失败，点上方「重试」再读一次。";
const ALL_FUNDS_FAILED_REASON = "这一页的资金都没读出来，点上方「重试」重新加载这一页。";
const FUNDS_OUT_OF_SCOPE_REASON = "不是你名下的客户，不显示资金。";
const FUNDS_OUT_OF_SCOPE_ARIA = "不显示资金：不是你名下的客户。";

function InviteeRegDate({ value }: { value: unknown }) {
  useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const time = businessListTime(value);
  if (!time.iso) return <span className="rd-list-time">{time.short}</span>;
  return <time className="rd-list-time" dateTime={time.iso} title={time.full}>{time.full.slice(0, 10)}</time>;
}

function scrollBackToTitleIfNeeded(titleEl: HTMLElement | null) {
  if (!titleEl) return;
  const scroller = titleEl.closest<HTMLElement>("main");
  if (!scroller) return;
  const scrollerRect = scroller.getBoundingClientRect();
  const titleRect = titleEl.getBoundingClientRect();
  if (titleRect.top < scrollerRect.top + 4) {
    const nextTop = scroller.scrollTop + (titleRect.top - scrollerRect.top) - 12;
    scroller.scrollTo({ top: Math.max(0, nextTop), behavior: "auto" });
  }
}

export function TeamMembersPager({
  variant,
  analysisMode = false,
  members,
  loadingLabel,
  rangeLabelOverride,
  onPage,
  onPageSize,
}: {
  variant: "drawer" | "embedded";
  analysisMode?: boolean;
  members: TeamMembersController;
  loadingLabel?: ReactNode;
  rangeLabelOverride?: string | null;
  onPage?: (page: number) => void;
  onPageSize?: (size: number) => void;
}) {
  const { showPager, pagingTotal, pagingView: { page, pageSize }, isLoading, pagerRangeLabel, lastReadablePage } = members;
  if (!showPager || pagingTotal === null) return null;
  const isEmbedded = variant === "embedded";
  const label = analysisMode ? "成员表" : (isEmbedded ? "团队名单" : "邀请名单");
  const resolvedRangeLabel = rangeLabelOverride !== undefined ? (rangeLabelOverride ?? undefined) : pagerRangeLabel;
  return (
    <div className={isEmbedded ? "tm-embed-pager" : "inv-drawer-footer"}>
      <Pager
        label={label}
        sizeLabel={label}
        total={pagingTotal}
        page={page}
        pageSize={pageSize}
        sizes={INVITEE_PAGE_SIZES}
        loading={isLoading}
        loadingLabel={isEmbedded ? loadingLabel : undefined}
        hideTotal
        rangeLabel={resolvedRangeLabel}
        canNext={page < lastReadablePage}
        onPage={onPage ?? members.changePage}
        onPageSize={onPageSize ?? members.changePageSize}
      />
    </div>
  );
}

type LoadingIntent = "page" | "sort" | "query";

export function TeamMembersContent({
  variant,
  open = true,
  updating = false,
  members,
  scope,
  title,
  titleRef: externalTitleRef,
  canOpenUserDetail = true,
  returnTo,
  memberLink,
  inviterLink,
  onOpenCustomer,
  onProfileNavigate,
  teamUpdatedNotice,
  lostPhoneNotice = false,
  lostKeywordText,
  focusTarget,
  analysisMode = false,
  analysisAvailable = false,
  layerOriginNote,
  actionColumn,
  unavailableState,
  pagerRangeLabelOverride,
}: {
  variant: "drawer" | "embedded";
  open?: boolean;
  updating?: boolean;
  members: TeamMembersController;
  scope: "c1" | "support";
  title?: ReactNode;
  titleRef?: RefObject<HTMLElement | null>;
  canOpenUserDetail?: boolean;
  returnTo?: string;
  memberLink?: (row: TeamMember) => string | null;
  inviterLink?: (inviter: MemberInviter | undefined) => string | null;
  onOpenCustomer?: (customerId: string) => void;
  onProfileNavigate?: (member: string, column: "member" | "inviter") => void;
  teamUpdatedNotice?: { asOfText: string; onDismiss?: () => void } | null;
  lostPhoneNotice?: boolean;
  /** 分析页：网址里的昵称关键字没带过来时的提示，不传用手机号那句。 */
  lostKeywordText?: string;
  focusTarget?: TeamMembersFocus;
  /** 团队分析页专用：只调整分析页真实状态文案、紫底层级标签与操作列，不影响 C1 抽屉与用户详情内嵌名单。 */
  analysisMode?: boolean;
  analysisAvailable?: boolean;
  layerOriginNote?: ReactNode;
  actionColumn?: { header?: string; renderCell: (row: TeamMember) => ReactNode };
  unavailableState?: { title: string; detail: string; onRetry?: () => void; retryLabel?: string; retrying?: boolean } | null;
  pagerRangeLabelOverride?: string | null;
}) {
  const embedded = variant === "embedded";
  const tabIds = useTabIds();
  const reach = useReach();
  const tableId = useId();
  const layerSelectId = useId();
  const vRankSelectId = useId();
  const regWithinSelectId = useId();
  const zoneLabel = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone).label;

  const {
    relation, paymentStatus, draftKeyword, setDraftKeyword, layer, vRank,
    teamWindow, growthEnabled, registeredWithin, draftRegisteredWithin, setDraftRegisteredWithin, removeRegisteredWithin,
    sortBy, sortDirection, page, setPage, pageSize, moreOpen,
    draftLayer, setDraftLayer, draftVRank, setDraftVRank, setLoading,
    error, data, hasMeta, fundsVisibility, showIp, pickerColumns,
    statusVisible, layerVisible, totalVisible, directIndirectVisible, selfPaymentVisible, firstPaidVisible,
    inviterVisible, firstSevenVisible, maxDepthVisible, fundsVisible, loginVisible, registeredVisible,
    colCount, switchRelation, handlePaymentChange, handleSortChange, handleDirectionToggle, openMorePopover,
    applyMoreFilters, clearFilters, refreshMembers, isRefreshing, isLoading, isFirstLoading, records,
    hasFilters, canClear, moreFilterCount, isEmpty, isPartialEmpty, showScopeHint,
    allFundsFailed, partialFundsFailed, fundsScopeNote, lastReadablePage, pagerRangeLabel, layerOptions, vRankOptions,
    relationLabel, emptyFilterParts, changePage, changePageSize, submitKeyword, removeLayer, removeVRank,
    cancelMore, fresh, pendingFocusRef,
  } = members;

  const rootRef = useRef<HTMLDivElement>(null);
  const localTitleRef = useRef<HTMLDivElement>(null);
  const titleRef = externalTitleRef ?? localTitleRef;
  const stageRef = useRef<HTMLDivElement>(null);
  const tableWrapRef = useRef<HTMLDivElement>(null);
  const mirrorScrollRef = useRef<HTMLDivElement>(null);
  const mirrorTableRef = useRef<HTMLTableElement>(null);

  // 内嵌模式：记录换查询前的实际表区高度（含短页、空态与失败重试），加载中严格锁高不跳动；最少半屏仅用于最终 0 人与读取失败。
  const prevHeightRef = useRef<number>(0);
  const prevTheadHeightRef = useRef<number>(48);
  const [lockedHeight, setLockedHeight] = useState<number | null>(null);
  const [loadingIntent, setLoadingIntent] = useState<LoadingIntent>("query");
  const prevKeywordRef = useRef(members.view.keyword);
  const wasUpdatingRef = useRef(false);

  // 内嵌模式：动态检测是否需要横向滚动，以及需横滚时的镜像吸顶表头可见态与列宽。
  const [hasHScroll, setHasHScroll] = useState(false);
  const [mirrorStuck, setMirrorStuck] = useState(false);
  const [mirrorColWidths, setMirrorColWidths] = useState<number[]>([]);
  const [mirrorTableWidth, setMirrorTableWidth] = useState<number>(0);
  const [mirrorMoreStart, setMirrorMoreStart] = useState(false);
  const [mirrorMoreEnd, setMirrorMoreEnd] = useState(false);

  const captureBeforeQuery = (intent: LoadingIntent, shouldScroll = true) => {
    if (!embedded) return;
    if (!isLoading && !updating && stageRef.current) {
      const h = stageRef.current.getBoundingClientRect().height;
      if (h > 0) prevHeightRef.current = h;
      const thH = stageRef.current.querySelector("thead")?.getBoundingClientRect().height;
      if (thH && thH > 0) prevTheadHeightRef.current = thH;
    }
    setLoadingIntent(intent);
    if (prevHeightRef.current > 0) {
      setLockedHeight(prevHeightRef.current);
    }
    if (shouldScroll) scrollBackToTitleIfNeeded(titleRef.current);
  };

  useLayoutEffect(() => {
    if (!embedded) return;
    if (!isLoading && !updating) {
      if (stageRef.current) {
        const h = stageRef.current.getBoundingClientRect().height;
        if (h > 0) prevHeightRef.current = h;
        const thH = stageRef.current.querySelector("thead")?.getBoundingClientRect().height;
        if (thH && thH > 0) prevTheadHeightRef.current = thH;
      }
      setLockedHeight(null);
    } else if (lockedHeight === null && prevHeightRef.current > 0) {
      setLockedHeight(prevHeightRef.current);
    }
  }, [embedded, isLoading, updating, records.length, error, isEmpty, isPartialEmpty, pageSize, colCount, lockedHeight]);

  // 统计换版（UPDATING → READY）读完后照普通翻页规则：仅当标题滚出视口时回滚到标题下 12px，让「统计已更新」提示可见。
  useLayoutEffect(() => {
    if (!embedded) return;
    if (updating) {
      wasUpdatingRef.current = true;
      return;
    }
    if (wasUpdatingRef.current && !isLoading) {
      wasUpdatingRef.current = false;
      scrollBackToTitleIfNeeded(titleRef.current);
    }
  }, [embedded, updating, isLoading, titleRef]);

  // 关键字 300ms 防抖触发查询时同步检查是否需回滚标题与锁高度。
  useLayoutEffect(() => {
    if (!embedded) return;
    if (prevKeywordRef.current !== members.view.keyword) {
      prevKeywordRef.current = members.view.keyword;
      captureBeforeQuery("query", true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embedded, members.view.keyword]);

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
  }, [open, data, isLoading, tableId, pendingFocusRef]);

  // 内嵌模式返回焦点恢复（team.focus）。
  const consumedFocusRef = useRef<TeamMembersFocus | undefined>(undefined);
  useEffect(() => {
    if (!embedded || !focusTarget || isLoading || consumedFocusRef.current === focusTarget) return;
    consumedFocusRef.current = focusTarget;
    const container = rootRef.current;
    if (!container) return;
    const findControl = (key: string) => {
      const cell = container.querySelector<HTMLElement>(`[data-team-focus="${CSS.escape(key)}"]`);
      return cell?.querySelector<HTMLElement>("a[href], button, [tabindex='0']") ?? null;
    };
    if (analysisMode) prioritizeExplicitPageScroll(container);
    const primary = findControl(`${focusTarget.member}:${focusTarget.column}`);
    const fallback = !primary && focusTarget.column === "inviter" ? findControl(`${focusTarget.member}:member`) : null;
    const target = primary ?? fallback;
    if (target) {
      target.scrollIntoView({ block: "center", inline: "nearest" });
      target.focus({ preventScroll: true });
    } else if (titleRef.current) {
      titleRef.current.scrollIntoView({ block: "nearest" });
      titleRef.current.focus({ preventScroll: true });
    }
  }, [analysisMode, embedded, focusTarget, isLoading, records, titleRef]);

  const totalSortMark = sortBy !== "DEFAULT" && (
    sortBy === "TEAM_COUNT"
    || sortBy === "TEAM_PAID_COUNT"
    || sortBy === "TEAM_AMOUNT_USDT"
    || sortBy === "RECENT_TEAM_COUNT"
    || sortBy === "RECENT_TEAM_PAID_COUNT"
    || sortBy === "RECENT_TEAM_AMOUNT_USDT"
    || (sortBy === "DIRECT_PAID_COUNT" && !directIndirectVisible)
  ) ? <TeamSortMark sort={sortBy} direction={sortDirection} /> : undefined;

  const directSortMark = sortBy === "DIRECT_PAID_COUNT" && directIndirectVisible
    ? <TeamSortMark sort="DIRECT_PAID_COUNT" direction={sortDirection} />
    : undefined;

  const hasActionCol = Boolean(actionColumn);
  const totalColCount = colCount + (hasActionCol ? 1 : 0);

  useEvenGaps(tableId, [open, hasMeta, data, isLoading, totalColCount, pageSize, sortBy, sortDirection]);

  // 内嵌模式：监测横向溢出与主滚动区位置，在无横滚时用原生 sticky 表头，有横滚时保留原滚动区与固定首列并同步镜像吸顶表头。
  useLayoutEffect(() => {
    if (!embedded || error || unavailableState || isEmpty || isPartialEmpty) {
      setHasHScroll(false);
      setMirrorStuck(false);
      return;
    }
    const wrap = tableWrapRef.current;
    const realTable = document.getElementById(tableId);
    const scrollBox = wrap?.querySelector<HTMLElement>(":scope > .rd-table-scroll") ?? null;
    const scroller = wrap?.closest<HTMLElement>("main") ?? null;
    if (!wrap || !realTable || !scrollBox) return;

    let alive = true;
    const syncLayout = () => {
      if (!alive) return;
      const available = wrap.clientWidth;
      const needed = realTable.scrollWidth;
      const overflow = needed > available + 2;
      setHasHScroll(overflow);

      if (!overflow || !scroller) {
        setMirrorStuck(false);
        return;
      }

      const thead = realTable.querySelector<HTMLElement>(":scope > thead");
      if (!thead) {
        setMirrorStuck(false);
        return;
      }
      const mainRect = scroller.getBoundingClientRect();
      const theadRect = thead.getBoundingClientRect();
      const tableRect = realTable.getBoundingClientRect();
      const stuck = theadRect.top < mainRect.top - 1 && tableRect.bottom > mainRect.top + theadRect.height + 8;
      setMirrorStuck(stuck);

      if (stuck) {
        const ths = Array.from(thead.querySelectorAll<HTMLElement>(":scope > tr > th"));
        const widths = ths.map((th) => th.getBoundingClientRect().width);
        setMirrorColWidths(widths);
        setMirrorTableWidth(realTable.getBoundingClientRect().width);
        const max = scrollBox.scrollWidth - scrollBox.clientWidth;
        setMirrorMoreStart(scrollBox.scrollLeft > 1);
        setMirrorMoreEnd(scrollBox.scrollLeft < max - 1);
        if (mirrorScrollRef.current && mirrorScrollRef.current.scrollLeft !== scrollBox.scrollLeft) {
          mirrorScrollRef.current.scrollLeft = scrollBox.scrollLeft;
        }
      }
    };

    const syncScrollLeft = () => {
      if (!alive || !mirrorScrollRef.current) return;
      mirrorScrollRef.current.scrollLeft = scrollBox.scrollLeft;
      const max = scrollBox.scrollWidth - scrollBox.clientWidth;
      setMirrorMoreStart(scrollBox.scrollLeft > 1);
      setMirrorMoreEnd(scrollBox.scrollLeft < max - 1);
    };

    syncLayout();
    const frame = window.requestAnimationFrame(syncLayout);
    void document.fonts?.ready.then(() => { if (alive) syncLayout(); });
    const ro = new ResizeObserver(syncLayout);
    ro.observe(wrap);
    ro.observe(realTable);
    scrollBox.addEventListener("scroll", syncScrollLeft, { passive: true });
    scroller?.addEventListener("scroll", syncLayout, { passive: true });
    window.addEventListener("resize", syncLayout);
    return () => {
      alive = false;
      window.cancelAnimationFrame(frame);
      ro.disconnect();
      scrollBox.removeEventListener("scroll", syncScrollLeft);
      scroller?.removeEventListener("scroll", syncLayout);
      window.removeEventListener("resize", syncLayout);
    };
  }, [embedded, tableId, error, unavailableState, isEmpty, isPartialEmpty, data, isLoading, totalColCount, pageSize, sortBy, sortDirection]);

  // 同步刚进入 stuck 时的初始 scrollLeft。
  useLayoutEffect(() => {
    if (!embedded || !mirrorStuck) return;
    const scrollBox = tableWrapRef.current?.querySelector<HTMLElement>(":scope > .rd-table-scroll");
    if (scrollBox && mirrorScrollRef.current) {
      mirrorScrollRef.current.scrollLeft = scrollBox.scrollLeft;
    }
  }, [embedded, mirrorStuck, mirrorTableWidth]);

  const onRelationChange = (next: typeof relation) => {
    if (next === relation) return;
    captureBeforeQuery("query", true);
    switchRelation(next);
  };
  const onPaymentChange = (next: typeof paymentStatus) => {
    if (next === paymentStatus) return;
    captureBeforeQuery("query", true);
    handlePaymentChange(next);
  };
  const onSortChange = (next: typeof sortBy) => {
    captureBeforeQuery("sort", true);
    handleSortChange(next);
  };
  const onDirectionToggle = () => {
    captureBeforeQuery("sort", true);
    handleDirectionToggle();
  };
  const [manualRegWindow, setManualRegWindow] = useState<typeof registeredWithin>(undefined);
  useEffect(() => {
    if (!registeredWithin) setManualRegWindow(undefined);
  }, [registeredWithin]);
  const registeredFromRecent = Boolean(registeredWithin) && manualRegWindow !== registeredWithin;

  const onApplyMore = () => {
    if (draftRegisteredWithin !== registeredWithin) {
      setManualRegWindow(draftRegisteredWithin);
    }
    captureBeforeQuery("query", true);
    applyMoreFilters();
  };
  const onRemoveLayer = () => {
    captureBeforeQuery("query", true);
    removeLayer();
  };
  const onRemoveVRank = () => {
    captureBeforeQuery("query", true);
    removeVRank();
  };
  const onRemoveRegisteredWithin = () => {
    setManualRegWindow(undefined);
    captureBeforeQuery("query", true);
    removeRegisteredWithin();
  };
  const onClearFilters = () => {
    setManualRegWindow(undefined);
    captureBeforeQuery("query", true);
    clearFilters();
  };
  const onSubmitKeyword = () => {
    if (submitKeyword()) captureBeforeQuery("query", true);
  };
  const onPageChange = (nextPage: number) => {
    if (nextPage === page || (nextPage > page && nextPage > lastReadablePage)) return;
    captureBeforeQuery("page", true);
    changePage(nextPage);
  };
  const onPageSizeChange = (size: number) => {
    if (size === pageSize && page === 1) return;
    captureBeforeQuery("query", true);
    changePageSize(size);
  };
  const onRefreshMembers = () => {
    captureBeforeQuery("query", true);
    refreshMembers();
  };

  const loadingLabel = loadingIntent === "page"
    ? `正在读取第 ${page} / ${lastReadablePage} 页…`
    : loadingIntent === "sort"
      ? (sortBy === "DEFAULT"
        ? "正在按「默认顺序」重读…"
        : `正在按「${TEAM_SORT_LABELS[sortBy]} · ${sortDirection === "DESC" ? "从多到少" : "从少到多"}」重读…`)
      : (analysisMode ? "正在加载成员表…" : "正在重读团队名单…");

  const inviterHeaderTitle = embedded
    ? "当前直接邀请人（改过邀请人后显示新的上级）；能否点开取决于邀请人是否在你的查看范围内。"
    : TEAM_INVITER_HEADER_TITLE;

  const firstSevenHeaderTitle = embedded
    ? "这位成员团队的第 1–7 层人数、付费人数和订单额（USDT）。第 7 层以下超出 1–7 层统计范围；团队等级、七层奖励、对碰各按原规则计算，这里的数只用于观察。"
    : TEAM_FIRST_SEVEN_HEADER_TITLE;

  const renderHeaderCells = (mirror = false) => gapped("th", [
    <Th key="user" sticky="start" className="inv-col-user">用户</Th>,
    statusVisible && <Th key="status" className="inv-col-status">状态 · 等级</Th>,
    layerVisible && <Th key="layer" className="inv-col-layer">层级</Th>,
    totalVisible && (
      <Th
        key="total"
        align="right"
        className="tm-col-num"
        title={mirror ? undefined : "这位成员自己的团队统计：上行付费与总人数，下行团队累计订单额（USDT），只显示，不能点。"}
      >
        <TeamTh main="团队合计" align="right" sortMark={totalSortMark} sub="付费 / 共 · 订单额 USDT" />
      </Th>
    ),
    directIndirectVisible && (
      <Th
        key="direct"
        align="right"
        className="tm-col-num"
        title={mirror ? undefined : "这位成员的直接邀请（第 1 层）人数、付费人数和订单额（USDT），只显示，不能点。"}
      >
        <TeamTh main="直接邀请" align="right" sortMark={directSortMark} sub="第 1 层" />
      </Th>
    ),
    directIndirectVisible && (
      <Th
        key="indirect"
        align="right"
        className="tm-col-num"
        title={mirror ? undefined : "这位成员的间接邀请（第 2 层及以下）人数、付费人数和订单额（USDT），只显示，不能点。"}
      >
        <TeamTh main="间接邀请" align="right" sub="第 2 层及以下" />
      </Th>
    ),
    selfPaymentVisible && (
      <Th
        key="selfPayment"
        title={mirror ? undefined : "这位成员本人的付费状态、累计有效付款订单额（USDT）和单数，只显示，不能点。"}
      >
        <TeamTh main="本人付费" sub="订单额 USDT · 单数" />
      </Th>
    ),
    firstPaidVisible && (
      <Th key="firstPaidAt" title={mirror ? undefined : "这位成员首笔有效付款订单的时间。"}>
        <TeamTh main="首次付款时间" sub={zoneLabel} />
      </Th>
    ),
    inviterVisible && (
      <Th key="inviter" title={mirror ? undefined : inviterHeaderTitle}>
        邀请人
      </Th>
    ),
    firstSevenVisible && (
      <Th key="firstSeven" align="right" className="tm-col-num" title={mirror ? undefined : firstSevenHeaderTitle}>
        <TeamTh main="第 1–7 层" align="right" sub="付费 / 共 · 订单额 USDT" />
      </Th>
    ),
    maxDepthVisible && (
      <Th key="maxDepth" title={mirror ? undefined : "这位成员团队中最远一位未删除成员所在的层，没有成员写「—」。"}>
        最深层级
      </Th>
    ),
    fundsVisible && (
      <Th key="balance" align="right" className="inv-col-num" title={mirror ? undefined : `${fundsScopeNote}钱包里现在能用的钱：上面 USDT，下面 UVT。`}>
        可用余额
      </Th>
    ),
    fundsVisible && (
      <Th key="unfinished" align="right" className="inv-col-num" title={mirror ? undefined : `${fundsScopeNote}钱已从余额扣出、还没到账也没退回的提现，下面是笔数。`}>
        <span className="inv-th-two">提现中<span>（USDT）</span></span>
      </Th>
    ),
    fundsVisible && (
      <Th key="totals" align="right" className="inv-col-num" title={mirror ? undefined : `${fundsScopeNote}上面是已入账的充值，下面是已到账的提现本金，各带笔数；状态未确认时写「—」。`}>
        <span className="inv-th-two">累计充值 / 提现<span>（USDT）</span></span>
      </Th>
    ),
    loginVisible && (
      <Th
        key="login"
        className="inv-col-login"
        title={mirror ? undefined : showIp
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
    actionColumn && (
      <Th key="actions" sticky="end" className="tm-col-actions">
        {actionColumn.header ?? "操作"}
      </Th>
    ),
  ]);

  const activeLockedHeight = embedded && (isLoading || updating) ? lockedHeight : null;

  const skeletonRowCount = embedded
    ? (activeLockedHeight !== null
      ? Math.max(1, Math.floor((activeLockedHeight - prevTheadHeightRef.current) / 55.5))
      : Math.min(pageSize, 10))
    : Math.min(pageSize, 8);

  const renderEmbeddedSkeletonRows = () => Array.from({ length: skeletonRowCount }, (_, rowIdx) => (
    <Tr key={`sk-${rowIdx}`} className="tm-sk-row" aria-hidden>
      {gapped("td", [
        <Td key="user" sticky="start" className="inv-col-user inv-td-user">
          <span className="tm-sk-cell">
            <span className="tm-sk" style={{ width: rowIdx % 3 === 0 ? 86 : rowIdx % 3 === 1 ? 104 : 74 }} />
            <span className="tm-sk is-sub" style={{ width: 72 }} />
          </span>
        </Td>,
        statusVisible && (
          <Td key="status" className="inv-col-status inv-td-status">
            <span className="tm-sk" style={{ width: 64 }} />
          </Td>
        ),
        layerVisible && (
          <Td key="layer" className="inv-col-layer inv-td-layer">
            <span className="tm-sk" style={{ width: 44 }} />
          </Td>
        ),
        totalVisible && (
          <Td key="total" align="right" className="tm-col-num">
            <span className="tm-sk-cell" data-align="right">
              <span className="tm-sk" style={{ width: 108 }} />
              <span className="tm-sk is-sub" style={{ width: 72 }} />
            </span>
          </Td>
        ),
        directIndirectVisible && (
          <Td key="direct" align="right" className="tm-col-num">
            <span className="tm-sk-cell" data-align="right">
              <span className="tm-sk" style={{ width: 92 }} />
              <span className="tm-sk is-sub" style={{ width: 60 }} />
            </span>
          </Td>
        ),
        directIndirectVisible && (
          <Td key="indirect" align="right" className="tm-col-num">
            <span className="tm-sk-cell" data-align="right">
              <span className="tm-sk" style={{ width: 92 }} />
              <span className="tm-sk is-sub" style={{ width: 60 }} />
            </span>
          </Td>
        ),
        selfPaymentVisible && (
          <Td key="selfPayment">
            <span className="tm-sk-cell">
              <span className="tm-sk" style={{ width: 64 }} />
              <span className="tm-sk is-sub" style={{ width: 88 }} />
            </span>
          </Td>
        ),
        firstPaidVisible && (
          <Td key="firstPaidAt">
            <span className="tm-sk" style={{ width: 86 }} />
          </Td>
        ),
        inviterVisible && (
          <Td key="inviter">
            <span className="tm-sk-cell">
              <span className="tm-sk" style={{ width: 58 }} />
              <span className="tm-sk is-sub" style={{ width: 72 }} />
            </span>
          </Td>
        ),
        firstSevenVisible && (
          <Td key="firstSeven" align="right" className="tm-col-num">
            <span className="tm-sk-cell" data-align="right">
              <span className="tm-sk" style={{ width: 96 }} />
              <span className="tm-sk is-sub" style={{ width: 66 }} />
            </span>
          </Td>
        ),
        maxDepthVisible && (
          <Td key="maxDepth">
            <span className="tm-sk" style={{ width: 48 }} />
          </Td>
        ),
        fundsVisible && (
          <Td key="balance" align="right" className="inv-col-num inv-td-num">
            <span className="tm-sk-cell" data-align="right">
              <span className="tm-sk" style={{ width: 78 }} />
              <span className="tm-sk is-sub" style={{ width: 56 }} />
            </span>
          </Td>
        ),
        fundsVisible && (
          <Td key="unfinished" align="right" className="inv-col-num inv-td-num">
            <span className="tm-sk-cell" data-align="right">
              <span className="tm-sk" style={{ width: 64 }} />
              <span className="tm-sk is-sub" style={{ width: 42 }} />
            </span>
          </Td>
        ),
        fundsVisible && (
          <Td key="totals" align="right" className="inv-col-num inv-td-num">
            <span className="tm-sk-cell" data-align="right">
              <span className="tm-sk" style={{ width: 76 }} />
              <span className="tm-sk is-sub" style={{ width: 64 }} />
            </span>
          </Td>
        ),
        loginVisible && (
          <Td key="login" className="inv-col-login inv-td-login">
            <span className="tm-sk-cell">
              <span className="tm-sk" style={{ width: 96 }} />
              <span className="tm-sk is-sub" style={{ width: 82 }} />
            </span>
          </Td>
        ),
        registeredVisible && (
          <Td key="registered" className="inv-col-reg inv-td-reg">
            <span className="tm-sk" style={{ width: 78 }} />
          </Td>
        ),
        actionColumn && (
          <Td key="actions" sticky="end" className="tm-col-actions">
            <span className="tm-sk" style={{ width: 58 }} />
          </Td>
        ),
      ])}
    </Tr>
  ));

  // 内嵌模式：打开资金或在线列时，单独标明资金与在线的当次读取时间（PRD §3 P:61,151）。
  const readAtTime = embedded && (fundsVisible || loginVisible) && data?.readAt ? teamMembersView(data).readAt : null;
  const readAtSubject = fundsVisible && loginVisible ? "资金、在线" : fundsVisible ? "资金" : "在线与最近登录";

  const errorTitle = analysisMode
    ? "成员表加载失败"
    : (embedded ? "团队名单加载失败" : "邀请名单加载失败");
  const cleanAnalysisError = analysisMode
    ? error.trim().replace(/[。.;；，,]*请重试[。.;；]*$/, "").replace(/[。.;；]+$/, "").trim()
    : "";
  const errorDetail = analysisMode
    ? (() => {
      const lead = cleanAnalysisError ? `${cleanAnalysisError}。` : "";
      const rest = analysisAvailable
        ? "上面的汇总和逐层照常。点「重试」只重读成员表，页签、筛选和排序不变。"
        : "点「重试」只重读成员表，页签、筛选和排序不变。";
      return `${lead}${rest}`;
    })()
    : embedded
      ? (data?.status === "UNAVAILABLE" && error
        ? error
        : "这次没读出名单，上方团队汇总照常。点「重试」只重读名单，页签、筛选和排序不变。")
      : (error || "这次没读出名单和团队汇总，点「重试」再读一次。");

  const stageStyle = activeLockedHeight
    ? { height: activeLockedHeight, overflow: "hidden" as const }
    : undefined;

  const sortControl = (
    <TeamSortControls
      growthEnabled={members.growthEnabled}
      sort={sortBy}
      direction={sortDirection}
      disabled={isFirstLoading}
      label={analysisMode ? "成员表排序" : (embedded ? "团队名单排序" : "邀请名单排序")}
      onSortChange={onSortChange}
      onDirectionToggle={onDirectionToggle}
    />
  );

  return (
    <div ref={rootRef} className={embedded ? "tm-embed" : "tm-drawer-content"}>
      {/* Row A：页签 + 选列（抽屉与内嵌统一按 ST-15 / CP-61 将排序置于筛选条末尾） */}
      <div ref={externalTitleRef ? undefined : localTitleRef} tabIndex={embedded && !externalTitleRef ? -1 : undefined} className="tm-row-a">
        {title && <h4 className="tm-embed-title">{title}</h4>}
        <PageTabs
          label="邀请关系"
          ids={tabIds}
          value={relation}
          onChange={onRelationChange}
          items={[
            { value: "DIRECT", label: "直接邀请" },
            { value: "INDIRECT", label: "间接邀请" },
            { value: "ALL", label: "全部" },
          ]}
        />
        <div className="tm-row-a-right">
          <ColumnPicker
            columns={pickerColumns}
            title="显示更多列"
            sub={hasActionCol ? "按账号记住你的选择；用户和操作列不能关。" : "按账号记住你的选择；用户列不能关。"}
            groupHints={{ 更多列: "付款相关只显示，不能点" }}
          />
        </div>
      </div>

      {/* Row B：付费情况分段 + 关键字 + 更多筛选弹层 + 清除筛选 + 排序（抽屉与内嵌一致，ST-15） */}
      <div className="tm-fbar-host">
        <div className="tm-fbar" role="search" aria-label={analysisMode ? "筛选成员表" : (embedded ? "筛选团队名单" : "筛选邀请名单")}>
          <div className="tm-fbar-main">
            <span className="tm-flab">付费情况</span>
            <Segments
              label="付费情况"
              value={paymentStatus}
              onChange={onPaymentChange}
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
                    onSubmitKeyword();
                  }
                }}
              />
            </div>
          </div>
          <div className="tm-fbar-tail">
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
                  {growthEnabled && (
                    <div className="tm-filter-pop-field">
                      <label htmlFor={regWithinSelectId} title={TEAM_WINDOW_ZONE_NOTE}>注册日期</label>
                      <Select
                        id={regWithinSelectId}
                        aria-label="注册日期"
                        value={draftRegisteredWithin ?? ""}
                        onChange={(value) => setDraftRegisteredWithin(value === "7d" || value === "30d" ? value : undefined)}
                        options={[
                          { value: "", label: "全部注册日期" },
                          { value: "7d", label: "近 7 天" },
                          { value: "30d", label: "近 30 天" },
                        ]}
                      />
                    </div>
                  )}
                  <div className="tm-filter-pop-foot">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!draftLayer && !draftVRank && !draftRegisteredWithin}
                      onClick={() => { setDraftLayer(""); setDraftVRank(""); setDraftRegisteredWithin(undefined); }}
                    >
                      {growthEnabled ? "清除这三项" : "清除这两项"}
                    </Button>
                    <div className="tm-filter-pop-actions">
                      <Button size="sm" onClick={cancelMore}>取消</Button>
                      <Button variant="primary" size="sm" onClick={onApplyMore}>应用</Button>
                    </div>
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <Button variant="ghost" disabled={!canClear} onClick={onClearFilters}>清除筛选</Button>
            <span className="tm-fbar-sort">{sortControl}</span>
          </div>
        </div>
      </div>

      {(moreFilterCount > 0 || Boolean(layerOriginNote)) && (
        <div className="tm-chips">
          {moreFilterCount > 0 && <span>已应用</span>}
          {layer !== undefined && relation !== "DIRECT" && (
            <span className={analysisMode ? "rd-chip tm-chip-vio" : "rd-chip"}>
              {analysisMode ? `层级：第 ${layer} 层` : `层级 第 ${layer} 层`}
              <button
                type="button"
                className="rd-chip-x"
                aria-label={`移除条件 层级 第 ${layer} 层`}
                onClick={onRemoveLayer}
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
                onClick={onRemoveVRank}
              >
                <X size={12} aria-hidden />
              </button>
            </span>
          )}
          {registeredWithin && (
            <span className={registeredFromRecent ? "rd-chip tm-chip-vio" : "rd-chip"}>
              注册日期在近 {registeredWithin === "7d" ? 7 : 30} 天
              <button
                type="button"
                className="rd-chip-x"
                aria-label={`移除条件 注册日期在近 ${registeredWithin === "7d" ? 7 : 30} 天`}
                onClick={onRemoveRegisteredWithin}
              >
                <X size={12} aria-hidden />
              </button>
            </span>
          )}
          {layerOriginNote && <span className="tm-chip-origin">{layerOriginNote}</span>}
        </div>
      )}

      {teamUpdatedNotice && (
        <Notice tone="ok">
          <b>统计已更新到 {teamUpdatedNotice.asOfText}。</b>按原来的页签、筛选和排序回到第 1 页重读，没有把两份统计拼在一张表里。
        </Notice>
      )}

      {!embedded && !isFirstLoading && !error && fresh?.state === "delayed" && (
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
      {!embedded && !isFirstLoading && !error && fresh?.state === "failed" && (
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

      {(members.keywordProblem || (embedded && lostPhoneNotice)) && (
        <Notice tone="neutral">{members.canRetryPhone
          ? <CustomerFilterNotice reason={members.keywordProblem} />
          : members.keywordProblem || lostKeywordText || CUSTOMER_FILTER_NOT_RETAINED}</Notice>
      )}

      {showScopeHint && !unavailableState && (
        <div className="tm-scope-hint">
          <Info size={14} strokeWidth={1.9} aria-hidden />
          <span>
            <b>只筛你能查看的成员。</b>
            {analysisMode
              ? "带下划线的成员在你的查看范围内，可点开资料，符合条件的成员可点「看团队」；其余只显示基本资料和团队人数，付款相关写「—」。"
              : "带下划线的成员在你的查看范围内，可点开资料；其余只显示基本资料和团队人数，付款相关写「—」。"}
            {fundsVisibility === "OWN_CUSTOMERS" ? "资金列只显示你名下的客户。" : ""}
          </span>
        </div>
      )}

      {readAtTime && (
        <div className="tm-readat-note">
          <span>
            {readAtSubject}加载于 <time dateTime={readAtTime.iso || undefined} title={readAtTime.full}>{readAtTime.short}</time>（{zoneLabel}），与上方团队统计截至时间分开。
          </span>
        </div>
      )}

      <div {...tabIds.panel(relation)} className="inv-drawer-pane">
        {unavailableState ? (
          <div ref={stageRef} className={embedded ? "tm-embed-stage is-state" : undefined}>
            <div className="tm-state-box" role="status">
              <div className="tm-state-title">{unavailableState.title}</div>
              <p className="tm-state-detail">{unavailableState.detail}</p>
              {unavailableState.onRetry && (
                <div className="tm-state-actions">
                  <Button
                    size="sm"
                    icon={<RefreshCw size={13} aria-hidden />}
                    loading={unavailableState.retrying}
                    onClick={unavailableState.onRetry}
                  >
                    {unavailableState.retryLabel ?? "重读"}
                  </Button>
                </div>
              )}
            </div>
          </div>
        ) : error ? (
          <div ref={stageRef} className={embedded ? "tm-embed-stage is-state" : undefined}>
            <div className="tm-state-box" role="alert">
              <div className="tm-state-title">{errorTitle}</div>
              <p className="tm-state-detail">{errorDetail}</p>
              <div className="tm-state-actions">
                <Button
                  size="sm"
                  icon={embedded ? <RefreshCw size={13} aria-hidden /> : undefined}
                  loading={isRefreshing}
                  aria-label={analysisMode ? "重试读取成员表" : undefined}
                  onClick={onRefreshMembers}
                >
                  重试
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {data?.status === "PARTIAL" && !isPartialEmpty && (
              <Notice
                tone="warn"
                action={(
                  <Button
                    size="sm"
                    icon={embedded ? <RefreshCw size={13} aria-hidden /> : undefined}
                    loading={isRefreshing}
                    onClick={onRefreshMembers}
                  >
                    重试
                  </Button>
                )}
              >
                {analysisMode ? (
                  <>
                    <b>成员表只读到一部分{pagerRangeLabel ? `（${pagerRangeLabel}）` : ""}。</b>
                    {analysisAvailable
                      ? "其余成员这次没读出来，只能翻已读到的部分；上面的汇总和逐层来自完整统计，照常。"
                      : "其余成员这次没读出来，只能翻已读到的部分。"}
                  </>
                ) : (
                  <>
                    <b>名单只读到一部分{pagerRangeLabel ? `（${pagerRangeLabel}）` : ""}。</b>其余成员这次没读出来，只能翻已读到的部分；上方团队汇总来自完整统计，照常。
                  </>
                )}
              </Notice>
            )}
            {allFundsFailed && (
              <Notice
                tone="warn"
                title="资金加载失败"
                action={(
                  <Button
                    size="sm"
                    icon={embedded ? <RefreshCw size={13} aria-hidden /> : undefined}
                    loading={isRefreshing}
                    onClick={onRefreshMembers}
                  >
                    重试
                  </Button>
                )}
              >
                可用余额、提现中和累计数据加载失败，其余资料照常。点「重试」重新加载这一页。
              </Notice>
            )}
            {partialFundsFailed && (
              <Notice
                tone="neutral"
                action={(
                  <Button
                    size="sm"
                    icon={embedded ? <RefreshCw size={13} aria-hidden /> : undefined}
                    loading={isRefreshing}
                    onClick={onRefreshMembers}
                  >
                    重试
                  </Button>
                )}
              >
                部分成员的资金暂时没读出来，其余资料照常。
              </Notice>
            )}

            {isEmpty ? (
              <div ref={stageRef} className={embedded ? "tm-embed-stage is-state" : undefined}>
                <div className="tm-state-box" role="status">
                  <div className="tm-state-title">
                    {hasFilters
                      ? "没有符合筛选的成员"
                      : relation === "DIRECT"
                        ? "暂无直接邀请成员"
                        : relation === "INDIRECT"
                          ? "暂无间接邀请成员"
                          : (analysisMode ? "还没有团队成员" : "暂无团队成员")}
                  </div>
                  <p className="tm-state-detail">
                    {hasFilters
                      ? analysisMode
                        ? `${relationLabel}里没有符合条件的成员（${emptyFilterParts.join("、")}）。${analysisAvailable ? "上面的汇总和逐层不随筛选变。" : ""}`
                        : `${relationLabel}里没有符合条件的成员（${emptyFilterParts.join("、")}）。上方团队汇总不随筛选变。`
                      : relation === "DIRECT"
                        ? `${analysisMode && scope === "support" ? "这位客户" : "这位用户"}还没有直接邀请注册的成员。`
                        : relation === "INDIRECT"
                          ? `${analysisMode && scope === "support" ? "这位客户" : "这位用户"}的直接邀请成员还没有继续邀请他人。`
                          : (analysisMode
                            ? `${scope === "support" ? "这位客户" : "这位用户"}还没有邀请到人。有人用他的邀请码注册后，下一份统计里会出现在这里。`
                            : "这位用户还没有邀请注册的团队成员。")}
                  </p>
                  {hasFilters && (
                    <div className="tm-state-actions">
                      <Button size="sm" onClick={onClearFilters}>清除筛选</Button>
                    </div>
                  )}
                </div>
              </div>
            ) : isPartialEmpty ? (
              <div ref={stageRef} className={embedded ? "tm-embed-stage is-state" : undefined}>
                <div className="tm-state-box" role="status">
                  <div className="tm-state-title">
                    {data?.total === 0 && (analysisMode || registeredWithin)
                      ? (pagerRangeLabel ?? "已读到 0 人")
                      : "这一页的成员暂时读不到"}
                  </div>
                  <p className="tm-state-detail">
                    {data?.total === 0 && (analysisMode || registeredWithin)
                      ? `${analysisMode ? "成员表" : "名单"}只读到一部分（${pagerRangeLabel ?? "已读到 0 人"}），不能确认没有成员；可稍后重试。`
                      : page > 1
                        ? ((analysisMode || registeredWithin) && data?.total != null
                          ? `${analysisMode ? "成员表" : "名单"}只读到一部分（${pagerRangeLabel ?? `已读到 ${fmtNum(data.total)} 人`}），可稍后重试，或回到第 1 页查看已读到的成员。`
                          : "部分邀请关系暂时无法读取，可稍后重试，或回到第 1 页查看已读到的成员。")
                        : "部分邀请关系暂时无法读取，可稍后重试。"}
                  </p>
                  <div className="tm-state-actions">
                    <Button
                      size="sm"
                      icon={embedded ? <RefreshCw size={13} aria-hidden /> : undefined}
                      loading={isRefreshing}
                      onClick={onRefreshMembers}
                    >
                      重试
                    </Button>
                    {page > 1 && (
                      <Button
                        size="sm"
                        onClick={() => {
                          captureBeforeQuery("page", true);
                          setLoading(true);
                          setPage(1);
                        }}
                      >
                        回到第 1 页
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div ref={stageRef} className={embedded ? "tm-embed-stage" : undefined} style={stageStyle}>
                <div
                  ref={tableWrapRef}
                  className={embedded ? "inv-drawer-table tm-embed-table" : "inv-drawer-table"}
                  data-no-hscroll={embedded && !hasHScroll ? "" : undefined}
                >
                  {embedded && hasHScroll && (
                    <div className="tm-sticky-mirror" aria-hidden="true" data-stuck={mirrorStuck ? "" : undefined}>
                      <div
                        ref={mirrorScrollRef}
                        className="tm-sticky-mirror-scroll"
                        data-more-start={mirrorMoreStart ? "" : undefined}
                        data-more-end={mirrorMoreEnd ? "" : undefined}
                      >
                        {mirrorStuck && (
                          <table
                            ref={mirrorTableRef}
                            data-density="compact"
                            className="rd-table inv-list-table tm-embed-list tm-sticky-mirror-table"
                            style={mirrorTableWidth > 0 ? { width: mirrorTableWidth } : undefined}
                          >
                            {mirrorColWidths.length > 0 && (
                              <colgroup>
                                {mirrorColWidths.map((w, i) => (
                                  <col key={i} style={{ width: `${w}px` }} />
                                ))}
                              </colgroup>
                            )}
                            <thead>
                              <Tr>{renderHeaderCells(true)}</Tr>
                            </thead>
                          </table>
                        )}
                      </div>
                    </div>
                  )}
                  {(isLoading || updating) && (
                    <span className="rd-sr-only" role="status">
                      {analysisMode ? "正在加载成员表…" : `正在加载${embedded ? "团队" : "邀请"}名单…`}
                    </span>
                  )}
                  <Table
                    id={tableId}
                    label={analysisMode ? `${relationLabel}成员表` : `${relationLabel}名单`}
                    density="compact"
                    className={embedded ? "inv-list-table tm-embed-list" : "inv-list-table"}
                    aria-busy={isLoading || updating}
                  >
                    <thead>
                      <Tr>{renderHeaderCells(false)}</Tr>
                    </thead>
                    <tbody inert={isRefreshing}>
                      {(isLoading || updating) && !isRefreshing ? (
                        embedded ? renderEmbeddedSkeletonRows() : (
                          <TableLoading columns={totalColCount * 2 - 1} rows={skeletonRowCount} />
                        )
                      ) : records.map((row) => {
                        const nickname = operatorNicknameText(row.nickname ?? "");
                        const href = memberLink
                          ? memberLink(row)
                          : (() => {
                              const target = memberHref(row, scope, canOpenUserDetail, returnTo);
                              return scope === "support" && target && !reach(target, ["service_m1_read", "service_m3_read"]) ? null : target;
                            })();
                        const canOpenViaCallback = !embedded && scope === "support" && row.navigable && row.customerId != null && Boolean(onOpenCustomer);
                        const stats = teamStatsView(row.teamStats);
                        const invLink = inviterLink
                          ? inviterLink(row.inviter)
                          : (() => {
                              const invTarget = inviterHref(row.inviter, scope, canOpenUserDetail, returnTo);
                              return scope === "support" && invTarget && !reach(invTarget, ["service_m1_read", "service_m3_read"]) ? null : invTarget;
                            })();
                        return (
                          <Tr key={`${row.layer}:${row.userNo}`}>{gapped("td", [
                            <Td
                              key="user"
                              sticky="start"
                              className="inv-col-user inv-td-user"
                              data-member-cell={row.userNo}
                              data-team-focus={embedded ? `${row.userNo}:member` : undefined}
                            >
                              <CustomerCell
                                row={{
                                  nickname,
                                  userNo: row.userNo,
                                  ...(row.navigable && Object.hasOwn(row, "phoneFull") ? { phoneFull: row.phoneFull } : {}),
                                  ...(row.navigable && Object.hasOwn(row, "phoneMasked") ? { phoneMasked: row.phoneMasked } : {}),
                                }}
                                href={canOpenViaCallback ? undefined : href ?? undefined}
                                onActivate={canOpenViaCallback ? () => onOpenCustomer?.(String(row.customerId)) : undefined}
                                onNavigate={() => onProfileNavigate?.(row.userNo, "member")}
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
                                  align="right"
                                  leadCount={sortBy === "TEAM_COUNT"}
                                  leadPaid={sortBy === "TEAM_PAID_COUNT"}
                                  leadAmount={sortBy === "TEAM_AMOUNT_USDT"}
                                  teamWindow={teamWindow}
                                  growth={teamGrowthView(row, teamWindow)}
                                  leadRecentCount={sortBy === "RECENT_TEAM_COUNT"}
                                  leadRecentPaid={sortBy === "RECENT_TEAM_PAID_COUNT"}
                                />
                              </Td>
                            ),
                            directIndirectVisible && (
                              <Td key="direct" align="right" className="tm-col-num">
                                <TeamMemberGroupCell
                                  group={stats.direct}
                                  teamStatus={row.teamStatus}
                                  navigable={row.navigable}
                                  align="right"
                                  leadPaid={sortBy === "DIRECT_PAID_COUNT"}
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
                              <Td key="inviter" data-inviter-cell={row.userNo} data-team-focus={embedded ? `${row.userNo}:inviter` : undefined}>
                                <TeamMemberInviterCell
                                  inviter={row.inviter}
                                  href={invLink}
                                  onOpenCustomer={!embedded && scope === "support" ? onOpenCustomer : undefined}
                                  onNavigate={() => onProfileNavigate?.(row.userNo, "inviter")}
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
                                  <TeamDash reason={FUNDS_OUT_OF_SCOPE_REASON} tone="muted" ariaLabel={FUNDS_OUT_OF_SCOPE_ARIA} />
                                ) : (
                                  <BalanceCell
                                    funds={row.funds}
                                    alone={!allFundsFailed}
                                    failedReason={allFundsFailed ? ALL_FUNDS_FAILED_REASON : FUND_FAILED_REASON}
                                  />
                                )}
                              </Td>
                            ),
                            fundsVisible && (
                              <Td key="unfinished" align="right" className="inv-col-num inv-td-num">
                                {row.fundsOutOfScope ? (
                                  <TeamDash
                                    reason={FUNDS_OUT_OF_SCOPE_REASON}
                                    tone="muted"
                                    ariaLabel={FUNDS_OUT_OF_SCOPE_ARIA}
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
                                    reason={FUNDS_OUT_OF_SCOPE_REASON}
                                    tone="muted"
                                    ariaLabel={FUNDS_OUT_OF_SCOPE_ARIA}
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
                            actionColumn && (
                              <Td key="actions" sticky="end" className="tm-col-actions">
                                {actionColumn.renderCell(row)}
                              </Td>
                            ),
                          ])}</Tr>
                        );
                      })}
                    </tbody>
                  </Table>
                </div>
              </div>
            )}

            {embedded && (
              <TeamMembersPager
                variant="embedded"
                analysisMode={analysisMode}
                members={members}
                loadingLabel={members.changingVersion ? "正在按新统计重读第 1 页…" : loadingLabel}
                rangeLabelOverride={pagerRangeLabelOverride}
                onPage={onPageChange}
                onPageSize={onPageSizeChange}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

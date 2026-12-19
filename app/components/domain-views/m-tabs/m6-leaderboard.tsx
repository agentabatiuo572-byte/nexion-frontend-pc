"use client";

import { displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { isSupportSessionExpired, SupportClientError } from "@/lib/admin/m-support-client";
import { businessDay, businessZone } from "@/lib/admin/business-time";
import { nexGridBrandText } from "@/lib/admin/brand-copy";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Hourglass, MapPin, RefreshCw, UserRound } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCanSeeHome } from "@/app/components/shell/console-menu";
import { supportHomeReturnHref } from "@/lib/nav/support-home";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import { canAccessResolvedPath, defaultConsolePath, resolveVisibleDomains } from "@/lib/nav/console-nav";
import Link from "next/link";
import { acquireAvatar, avatarCacheKey } from "./support-avatar";
import { LEADERBOARD_RANGE_CONTRACT, LEADERBOARD_RANGE_MAX_DAYS, LeaderboardRangeDataStartUnavailable, LeaderboardUpgrading, bindLeaderboardQuery, boundLeaderboardSelectorError, fetchLeaderboardAvatar, locateLeaderboardSelf, supportLeaderboardClient, type LeaderboardDetail, type LeaderboardPage, type LeaderboardQuery } from "@/lib/admin/support-leaderboard-client";
import { supportPerformanceAnalyticsClient, type SupportAnalyticsMonth } from "@/lib/admin/support-analytics-client";
import { PERFORMANCE_DELAY_MINUTES, PERFORMANCE_UPDATE_NOTE } from "@/lib/admin/support-freshness";
import { AdminIdentityInline, BlockState, Button, Conclusion, Decision, Drawer, Explain, FilterBar, FilterField, Input, ListTime, Notice, PageHeader, PageTabs, RdPage, Segments, Select, useTabIds, WithReason } from "@/app/components/rd";
import { prioritizeExplicitPageScroll } from "@/app/components/shell/use-page-tab-scroll";
import { toast, useUI } from "@/lib/store/ui";
import type { SupportBoardKey, SupportBoardQuery, SupportBoardRow } from "./support-leaderboard";
import { BOARD_DEFINITION, BOARD_DEFINITION_RANGE, BOARD_LABEL, BoardPager, PerformanceBody, Podium, RankingPanel, RankingTable, agentAccount, amountPlaces, amountText, countText, referenceMonthNote } from "./m6-leaderboard-views";
import { PERF_UNAVAILABLE, type PerfTotals } from "./perf-view";
import { boardExtra, leaderboardPerf, leaderboardTotals, type BoardPerf } from "./perf-wiring";
import { UPGRADING_EXPORT_REASON, usePerformanceExportPorts, type ExportOptionsRead } from "./perf-export-ports";
import { supportContractMalformed } from "@/lib/admin/m-support-read-contract";
import { PerfExportDialog } from "./perf-export";
import { DEFAULT_RANGE, RANGE_PRESETS, rangeDates, rangeFromMonth, rangeProblem, rangeStart, readBoardAddress, recognizeRange, writeBoardAddress, type BoardRange, type RangePreset } from "./m6-leaderboard-range";
import "./m6-leaderboard.css";

function status(error: unknown): number | undefined {
  return error instanceof SupportClientError ? (error.status === 200 ? error.apiCode : error.status) : undefined;
}
function versionChanged(error: unknown): boolean {
  return error instanceof SupportClientError && status(error) === 409 && ["SUPPORT_LEADERBOARD_VERSION_CHANGED", "SUPPORT_LEADERBOARD_SCOPE_CHANGED", "AVATAR_STATE_CONFLICT"].includes(error.backendMessage ?? "");
}
function scopeChanged(error: unknown): boolean {
  return error instanceof SupportClientError && status(error) === 409 && error.backendMessage === "SUPPORT_LEADERBOARD_SCOPE_CHANGED";
}
function message(error: unknown): string {
  if (error instanceof LeaderboardUpgrading) return error.message;
  if (error instanceof LeaderboardRangeDataStartUnavailable) return "数据起点暂时无法读取，无法核对所选时间段。";
  if (error instanceof DOMException && error.name === "TimeoutError") return "榜单查询超时，请重试。";
  const contractError = supportContractReadError(error);
  if (contractError) return contractError;
  return status(error) === 403 ? "这个账号没有业绩榜的读取权限，需要时联系超级管理员。"
    : versionChanged(error) ? "榜单已更新，或你能看的范围变了，请从第一页重新加载。"
      : error instanceof SupportClientError ? displayAdminReadError(error) : "榜单加载失败，请重试。";
}
/** 起止日期「MM-DD 至 MM-DD」，列表里的短写法（TX-26）。 */
function rangeDays(from: string, to: string) { return from === to ? from.slice(5) : `${from.slice(5)} 至 ${to.slice(5)}`; }

function scopeValue(scope: string, groupId?: string) { return groupId ? `${scope}:${groupId}` : scope; }
const INVALID_ADDRESS = "网址中的榜单查询条件无效，已恢复默认值。";
/** 重读进行中，表内链接不可点时的原因（用 aria-disabled，焦点不掉，同 BUG-953 第 4 条）。 */
const REREADING_REASON = "正在刷新榜单，稍候再试";
const UNSUPPORTED_ADDRESS = "当前系统暂时无法查看链接中的时间段，已返回本月榜单。";
const SELECTOR_RECOVERING = "原来那一版榜单读不到了，正在从第一页加载最新一版…";
const SELECTOR_RECOVERED = "原来那一版榜单读不到了，已从第一页加载最新一版。";

function unboundFirstPage(query: LeaderboardQuery): LeaderboardQuery {
  return { ...query, pageNum: 1, expectedVersion: undefined, metricVersion: undefined };
}

/** Public aggregates have their own lifecycle; entering M6 never mounts the private M1/M3 hooks. */
export function M6Leaderboard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const home = useCanSeeHome() && supportHomeReturnHref(searchParams.get("returnTo"));
  // 页头「导出业绩」：有导出读写口才出现（接线前只有开发夹具给），框和我的数据、主管工作台是同一个（OP-41）。
  const [exportRead, setExportRead] = useState<ExportOptionsRead>("settled");
  const [exportRetry, setExportRetry] = useState(0);
  const { ports: exportsPorts, retryReason } = usePerformanceExportPorts(exportRetry, 0, setExportRead);
  const [exportOpen, setExportOpen] = useState(false);
  const session = useAdminAuth(state => state.session), epoch = useAdminAuth(state => state.authEpoch);
  const authenticated = useAdminAuth(state => state.isAuthenticated), logoutPending = useAdminAuth(state => state.logoutPending), logoutUnknown = useAdminAuth(state => state.logoutUnknown);
  const identity = adminShellSessionKey(session, epoch) + "|" + JSON.stringify(session?.menuNodes ?? null) + `|${authenticated}|${logoutPending}|${logoutUnknown}`;
  const domains = session ? resolveVisibleDomains(session) : [];
  const allowed = authenticated && !logoutPending && !logoutUnknown && !!session && !session.passwordChangeRequired
    && session.authorities.some(code => code === "service_m1_read" || code === "service_m3_read") && canAccessResolvedPath(domains, "/service/leaderboard");
  const privateRead = !!session?.authorities.includes("service_m1_read") && canAccessResolvedPath(domains, "/service/overview");
  const [query, setQuery] = useState<LeaderboardQuery>({ board: "netContribution", currency: "USDT", scope: "all", pageNum: 1, pageSize: 20 });
  const [addressIdentity, setAddressIdentity] = useState<string>();
  const [targetAgent, setTargetAgent] = useState<string>();
  const selectedMonth = useRef<string | undefined>(undefined);
  const [keyword, setKeyword] = useState("");
  /** 已应用的时间段和「自定义」里还没应用的起止日期。新打开页面默认「本月」（第 8 条）；去「当前绑定客户」再回来时这里不动，恢复原来的时间段。 */
  const [range, setRange] = useState<BoardRange>(DEFAULT_RANGE);
  const [rangeDraft, setRangeDraft] = useState<{ open: boolean; from: string; to: string }>({ open: false, from: "", to: "" });
  // 失败记在出错的那次读取上：换了查询、翻页或重读后，旧的失败和「榜单已更新」都不再算（BUG-650 复审 F03）。
  const [refresh, setRefresh] = useState(0), [failure, setFailure] = useState<{ key: string; text: string; conflict?: boolean; upgrading?: boolean; retain?: boolean }>(), [notice, setNotice] = useState<string>();
  const [deniedIdentity, setDeniedIdentity] = useState<string>();
  const enabled = allowed && deniedIdentity !== identity;
  const [lastGood, setLastGood] = useState<{ identity: string; data: LeaderboardPage }>();
  const [legacyOnly, setLegacyOnly] = useState(false);
  const rangeConfirmed = useRef(false);
  const [calendar, setCalendar] = useState<{ identity: string; oldest?: SupportAnalyticsMonth }>();
  const previous = enabled && lastGood?.identity === identity ? lastGood.data : undefined;
  const oldest = calendar?.identity === identity ? calendar.oldest : undefined;
  const timeZone = previous?.businessZone ?? oldest?.businessZone ?? businessZone().zoneId;
  const zoneLabel = timeZone === businessZone().zoneId ? businessZone().label : timeZone === "Asia/Shanghai" ? "北京时间" : timeZone;
  const rangeNeedsCalendar = !legacyOnly && query.board !== "customers" && (range.preset !== "thisMonth"
    || !!selectedMonth.current && (!previous || rangeConfirmed.current));
  const waitingCalendar = rangeNeedsCalendar && calendar?.identity !== identity;
  const keyForQuery = (query: LeaderboardQuery, agentId?: string) => identity + "|" + JSON.stringify({ query, range, refresh, waitingCalendar, legacyOnly, agentId });
  const requestKey = keyForQuery(query, targetAgent);
  const liveKey = useRef(requestKey); liveKey.current = enabled ? requestKey : "";
  const [result, setResult] = useState<{ key: string; data: LeaderboardPage; locatedId?: string }>();
  const [reread, setReread] = useState<{ identity: string; query: LeaderboardQuery; range: BoardRange; previousKey: string }>();
  const currentResult = result?.key === requestKey ? result : undefined;
  const currentFailure = failure?.key === requestKey ? failure : undefined;
  const reading = enabled && !currentResult && !currentFailure;
  // The reread belongs to the applied conditions that started it, even while the calendar is being read.
  const followup = reading && reread?.identity === identity && reread.query === query && reread.range === range;
  const retained = (followup || currentFailure?.retain) && result?.key === reread?.previousKey ? result : undefined;
  const rereading = reading && !!retained;
  const displayed = enabled ? currentResult ?? retained : undefined;
  const data = displayed?.data, displayKey = displayed?.key;
  const error = currentFailure?.text, conflict = !!currentFailure?.conflict;
  const retrying = followup && failure?.key === reread.previousKey && !failure.upgrading;
  const upgrading = failure?.key === requestKey && failure.upgrading;
  /** 这个账号和权限下最近一次读成的榜单：这次读取失败或还在读时，月份、币种、范围和榜单页签照它的选项继续可用（ST-15，复审 F02）；换账号、权限或被拒时清掉。 */
  const options = data ?? previous;
  const rangeAvailable = enabled && !legacyOnly && rangeConfirmed.current;
  const dataStart = oldest && !upgrading ? rangeStart(oldest.from, oldest.businessZone ?? timeZone) : undefined;
  // 旧链接的首月还在等起点时，保留 month 网址和所选月份，不把内部默认值当成用户选择。
  const filterRange = rangeAvailable && selectedMonth.current ? rangeFromMonth(selectedMonth.current, timeZone, dataStart?.day) ?? range : range;
  const period = rangeDates(filterRange, timeZone);
  const selectedRange = range.preset !== "thisMonth" || range.explicit === true;
  /** 后端说能看的范围变了，按新授权重读还没读成：旧的组目录不再给。 */
  const [scopeStale, setScopeStale] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const pendingLocate = useRef<{ identity: string; query: string; clearedSearch?: boolean; linked?: boolean } | undefined>(undefined);
  const locateToast = useRef<string | undefined>(undefined);
  const settledBlock = useRef<{ identity: string; reason?: string } | undefined>(undefined);
  const [photos, setPhotos] = useState<{ key: string; urls: Record<string, string> }>();
  const [detail, setDetail] = useState<{ version: string; agentId: string; data?: LeaderboardDetail; error?: string; retryBlocked?: boolean }>();
  const detailAbort = useRef<AbortController | null>(null), detailSequence = useRef(0);
  const closeDetail = () => { detailSequence.current++; detailAbort.current?.abort(); detailAbort.current = null; setDetail(undefined); };
  const resetFirstPage = (text: string) => { setResult(undefined); setPhotos(undefined); closeDetail(); setNotice(text); setQuery(unboundFirstPage); setRefresh(value => value + 1); };
  const rejectedVersion = useRef<string | undefined>(undefined);
  const selectorLost = (bound: LeaderboardQuery) => {
    liveKey.current = "";
    setLastGood(undefined);
    pendingLocate.current = undefined;
    if (rejectedVersion.current === bound.expectedVersion) {
      setResult(undefined); setPhotos(undefined); closeDetail(); setNotice(undefined);
      setFailure({ key: requestKey, text: "原来那一版榜单读不到了，请从第一页重新加载。", conflict: true });
      return;
    }
    rejectedVersion.current = bound.expectedVersion;
    resetFirstPage(SELECTOR_RECOVERING);
  };
  /** 后端明确说范围变了（409 SCOPE_CHANGED，复审 F02）：旧组目录立刻收起，范围回到全员榜，月份、币种、榜单、搜索和每页条数照旧，按新授权重读；版本更新照旧走「榜单已更新」。 */
  const scopeLost = (cause: unknown) => {
    setScopeStale(true); setResult(undefined); setLastGood(undefined); setPhotos(undefined); closeDetail(); setExportOpen(false);
    const fallback: LeaderboardQuery = { ...query, scope: "all", groupId: undefined, pageNum: 1, expectedVersion: undefined };
    if (JSON.stringify(fallback) === JSON.stringify(query)) { setNotice(current => current === "正在重新加载…" ? undefined : current); setFailure({ key: requestKey, text: message(cause) }); return; }
    setNotice("能看的范围变了，范围已回到全员榜，按新权限重读。");
    setQuery(fallback);
  };
  const deny = () => { setDeniedIdentity(identity); setResult(undefined); setLastGood(undefined); setPhotos(undefined); closeDetail(); setExportOpen(false); setFailure({ key: requestKey, text: "这个账号没有业绩榜的读取权限，需要时联系超级管理员。" }); };

  useLayoutEffect(() => {
    const pending = pendingLocate.current;
    if (!pending) return;
    if (!enabled || error || pending.identity !== identity || pending.query !== JSON.stringify(query)) { pendingLocate.current = undefined; return; }
    if (!data) return;
    pendingLocate.current = undefined;
    const row = containerRef.current?.querySelector<HTMLTableRowElement>(pending.linked ? 'tr[data-selected]' : 'tr[data-self="true"]');
    const name = row?.querySelector<HTMLButtonElement>(".sl-person-name button");
    if (!row || !name) return;
    prioritizeExplicitPageScroll(row);
    const text = pending.clearedSearch ? "已清除搜索，跳到你在完整榜单里的那一页。" : "已跳到你所在的那一页。";
    // 先滚动，滚动事件发完后下一帧聚焦，避免关掉姓名的全文气泡（ST-04、CP-35）；聚焦后用顶部提示报结果（CP-70），提示浮在页面上，不推动内容。
    let focusFrame: number | undefined;
    const scrollFrame = requestAnimationFrame(() => {
      if (liveKey.current !== requestKey) return;
      row.scrollIntoView({ block: "center", behavior: "auto" });
      focusFrame = requestAnimationFrame(() => {
        if (liveKey.current !== requestKey) return;
        name.focus({ preventScroll: true });
        if (!pending.linked) locateToast.current = toast.success(text);
      });
    });
    return () => {
      cancelAnimationFrame(scrollFrame);
      if (focusFrame !== undefined) cancelAnimationFrame(focusFrame);
    };
  }, [data, enabled, error, identity, query, requestKey]);

  useLayoutEffect(() => {
    const restore = (event?: PopStateEvent) => {
      if (window.location.pathname !== "/service/leaderboard") return;
      const params = new URLSearchParams(window.location.search);
      if (!allowed || !event && addressIdentity && addressIdentity !== identity) params.delete("agentId");
      const next = readBoardAddress(params);
      setTargetAgent(next.agentId);
      pendingLocate.current = undefined;
      setResult(undefined); setScopeStale(false); setFailure(undefined); setPhotos(undefined); closeDetail(); setKeyword("");
      selectedMonth.current = next.month;
      rejectedVersion.current = undefined;
      setRange(next.range); setRangeDraft({ open: false, from: "", to: "" }); setQuery(next.query);
      setNotice(next.invalidAgent ? "链接里的客服不对，已打开完整业绩榜" : next.invalid ? INVALID_ADDRESS : undefined);
      setAddressIdentity(identity);
      setRefresh(value => value + 1);
    };
    if (addressIdentity !== identity) {
      setLastGood(undefined); setLegacyOnly(false); rangeConfirmed.current = false;
      restore();
    } else {
      // 同网址重显：按已应用条件取最新快照，保留页码、搜索和未应用的日期。
      // 隐藏前还在读的请求会由下方 effect 重新发起，不再额外读一次。
      refreshBoard(true);
    }
    window.addEventListener("popstate", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      setTargetAgent(undefined);
      pendingLocate.current = undefined;
      setExportOpen(false);
      detailSequence.current++; detailAbort.current?.abort();
    };
    // The key includes account, permissions, explicit menus and logout state.
  }, [identity]);

  useEffect(() => {
    if (addressIdentity !== identity || window.location.pathname !== "/service/leaderboard") return;
    const url = new URL(window.location.href);
    if (!targetAgent) url.searchParams.delete("agentId");
    if (enabled) writeBoardAddress(url, query, range, selectedMonth.current);
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [enabled, addressIdentity, identity, query, range, rangeAvailable, data, targetAgent]);

  const needsCalendar = rangeAvailable || rangeNeedsCalendar;
  useEffect(() => {
    if (!enabled || addressIdentity !== identity || !needsCalendar || calendar?.identity === identity) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(3000)]);
    void supportPerformanceAnalyticsClient.months(signal).then(result => {
      if (!controller.signal.aborted) setCalendar({ identity, oldest: result.generation === "READY" ? result.months.at(-1) : undefined });
    }).catch(() => { if (!controller.signal.aborted) setCalendar({ identity }); });
    return () => controller.abort();
  }, [enabled, addressIdentity, identity, needsCalendar, calendar]);

  useEffect(() => {
    if (!enabled || addressIdentity !== identity || waitingCalendar || currentResult || currentFailure) return;
    const controller = new AbortController(); let active = true;
    if (!rereading) { setResult(undefined); closeDetail(); }
    if (!retrying) setFailure(undefined);
    const commitPage = (page: LeaderboardPage, key: string) => {
      // 旧链接的本月探测只负责换算时间段；直到目标财务榜（含指定页）读成才放开导出。
      if (page.leaderboardContract && page.board !== "customers") selectedMonth.current = undefined;
      setResult({ key, data: page });
      if (notice === SELECTOR_RECOVERING) setNotice(SELECTOR_RECOVERED);
    };
    const resetRange = (text: string) => {
      setRange(DEFAULT_RANGE); setRangeDraft({ open: false, from: "", to: "" });
      selectedMonth.current = undefined;
      resetFirstPage(text);
      setQuery(current => ({ ...current, month: undefined, from: undefined, to: undefined, leaderboardContract: undefined }));
    };
    const fallbackToMonths = () => {
      setLegacyOnly(true); setLastGood(undefined);
      resetRange(UNSUPPORTED_ADDRESS);
    };
    const readPage = async (request: LeaderboardQuery) => {
      const signal = request.from ? AbortSignal.any([controller.signal, AbortSignal.timeout(3000)]) : controller.signal;
      const next = await supportLeaderboardClient.page(request, signal, {
        dataStart: oldest?.from,
        negotiateRange: !rangeConfirmed.current && !legacyOnly,
        onRangeConfirmed: () => {
          if (active && !controller.signal.aborted && liveKey.current === requestKey) rangeConfirmed.current = true;
        },
      });
      if (!active || controller.signal.aborted || liveKey.current !== requestKey) return;
      if (next.self.row && next.self.row.id !== String(session?.adminId)) supportContractMalformed("leaderboard.selfIdentity");
      return next;
    };
    let boundQuery = query;
    const read = async () => {
      if (legacyOnly && selectedRange) {
        resetRange(UNSUPPORTED_ADDRESS);
        return;
      }
      if (range.preset === "custom" && rangeProblem(range.from, range.to, businessDay(0, timeZone), dataStart)) {
        resetRange(INVALID_ADDRESS);
        return;
      }
      const initial = !query.expectedVersion;
      let request = query;
      if (initial) {
        const contract = !legacyOnly && (!options || rangeAvailable) ? LEADERBOARD_RANGE_CONTRACT : undefined;
        request = { ...query, leaderboardContract: contract, from: undefined, to: undefined };
        if (contract && query.board !== "customers") {
          request.month = undefined;
          if (range.preset !== "thisMonth") {
            // Last month may start before the first available date. The month API still
            // works if that directory is unavailable, but cannot report effectiveFrom.
            if (range.preset === "lastMonth" && !dataStart) request.month = period.to.slice(0, 7);
            else {
              request.from = range.preset !== "custom" && dataStart && period.from < dataStart.day && dataStart.day <= period.to ? dataStart.day : period.from;
              request.to = period.to;
            }
          }
        }
      }
      const wantedPage = query.pageNum ?? 1;
      // The API requires a snapshot version for any page after the first.
      const next = await readPage(initial && wantedPage > 1 ? { ...request, pageNum: 1 } : request);
      if (!next || !active || controller.signal.aborted || liveKey.current !== requestKey) return;
      if (!next.leaderboardContract && selectedRange) { fallbackToMonths(); return; }
      // 第 1 页先返回了新的组授权时，不能在等目标页期间继续展示原组的人。
      if (rereading && JSON.stringify(data?.scopeOptions) !== JSON.stringify(next.scopeOptions)) {
        setResult(undefined); setPhotos(undefined); closeDetail(); setExportOpen(false);
        shownPager.current = undefined;
      }
      setLastGood({ identity, data: next }); setScopeStale(false);
      // 月榜没有 effectiveFrom。只有存在更早的开放月，才能在缺少目录时确认整月可用。
      const needsStart = (month: string) => !dataStart && !next.selectableMonths.some(value => value < month);
      if (next.leaderboardContract && range.preset === "lastMonth" && next.rankMonth && needsStart(next.rankMonth)) {
        throw new LeaderboardRangeDataStartUnavailable();
      }
      if (next.leaderboardContract && next.board !== "customers" && selectedMonth.current && !selectedRange) {
        const month = selectedMonth.current;
        const converted = next.selectableMonths.includes(month) ? rangeFromMonth(month, next.businessZone, dataStart?.day) : undefined;
        if (!converted) { resetRange(INVALID_ADDRESS); return; }
        if (converted.preset !== "thisMonth" && needsStart(month)) {
          throw new LeaderboardRangeDataStartUnavailable();
        }
        setRange(converted);
        return;
      }
      if (!next.leaderboardContract && initial && query.board !== "customers" && !request.month && selectedMonth.current) {
        const month = selectedMonth.current;
        if (!next.selectableMonths.includes(month)) {
          selectedMonth.current = undefined;
          setNotice(INVALID_ADDRESS);
          if (wantedPage > 1) { setQuery(current => ({ ...current, pageNum: 1 })); return; }
        } else if (month !== next.rankMonth) {
          setQuery(current => ({ ...current, month }));
          return;
        }
      }
      if (targetAgent) {
        // 只在同版分页的实际行里找。并列、待核和「我的成绩」都不能用来推断页码。
        const bound = bindLeaderboardQuery(next, query);
        let page = next;
        while (page.generation === "READY") {
          if (page.matched !== next.matched || page.rows.length !== Math.min(page.pageSize, page.matched - (page.pageNum - 1) * page.pageSize)) {
            supportContractMalformed("leaderboard.pageCoverage");
          }
          if (page.rows.some(row => row.id === targetAgent)) {
            const target = { ...bound, pageNum: page.pageNum };
            pendingLocate.current = { identity, query: JSON.stringify(target), linked: true };
            setTargetAgent(undefined); setNotice(undefined); setQuery(target);
            setLastGood({ identity, data: page });
            setResult({ key: keyForQuery(target), data: page, locatedId: targetAgent });
            return;
          }
          if (page.pageNum * page.pageSize >= next.matched) break;
          boundQuery = { ...bound, pageNum: page.pageNum + 1 };
          const following = await readPage(boundQuery);
          if (!following || !active || controller.signal.aborted || liveKey.current !== requestKey) return;
          page = following;
        }
        setTargetAgent(undefined);
        setNotice(next.generation === "READY" && next.candidateCoverage === "COMPLETE"
          ? "这位客服不在当前范围和统计期的业绩榜里" : "业绩榜还没统计完，暂时找不到这位客服");
        commitPage(next, keyForQuery(query));
        return;
      }
      if (initial && wantedPage > 1) {
        const pageNum = Math.min(wantedPage, Math.max(1, Math.ceil(next.matched / next.pageSize)));
        boundQuery = { ...bindLeaderboardQuery(next, query), pageNum };
        const page = pageNum === 1 ? next : await readPage(boundQuery);
        if (!page || !active || controller.signal.aborted || liveKey.current !== requestKey) return;
        // Commit the page number and its rows together, after the final read succeeds.
        if (pageNum !== wantedPage && notice !== "正在重新加载…") setNotice("网址中的页码超出榜单范围，已显示最后一页。");
        setLastGood({ identity, data: page });
        setQuery(boundQuery);
        commitPage(page, keyForQuery(boundQuery));
        return;
      }
      commitPage(next, requestKey);
    };
    const readWithVersionRetry = async () => {
      try { await read(); }
      catch (cause) {
        if (!targetAgent || status(cause) !== 409 || scopeChanged(cause)) throw cause;
        if (!active || controller.signal.aborted || liveKey.current !== requestKey) return;
        boundQuery = query;
        await read();
      }
    };
    void readWithVersionRetry().catch(cause => {
      if (!active || controller.signal.aborted || liveKey.current !== requestKey || isSupportSessionExpired(cause)) return;
      if (notice === SELECTOR_RECOVERING) setNotice(undefined);
      const scopeDenied = status(cause) === 403 && cause instanceof SupportClientError && cause.backendMessage === "SUPPORT_LEADERBOARD_SCOPE_DENIED";
      if (scopeDenied) setTargetAgent(undefined);
      if (targetAgent && status(cause) === 403 && !scopeDenied) {
        setTargetAgent(undefined); deny();
      }
      else if (targetAgent && scopeChanged(cause)) {
        setScopeStale(true); setLastGood(undefined); setExportOpen(false);
        setFailure({ key: requestKey, text: message(cause), conflict: true });
      }
      else if (scopeDenied && query.scope !== "all") {
        setScopeStale(true); setLastGood(undefined); setExportOpen(false);
        resetFirstPage("当前账号不能查看所选范围，已返回全员榜。");
        setQuery(current => ({ ...current, scope: "all", groupId: undefined }));
      }
      else if (status(cause) === 403) deny();
      else if (cause instanceof LeaderboardUpgrading && !cause.leaderboardContract && selectedRange) fallbackToMonths();
      else if (!rangeConfirmed.current && query.month && status(cause) === 422 && cause instanceof SupportClientError && cause.backendMessage === "SUPPORT_LEADERBOARD_MONTH_UNAVAILABLE") {
        selectedMonth.current = undefined;
        resetFirstPage(INVALID_ADDRESS);
        setQuery(current => ({ ...current, month: undefined }));
      }
      else if (status(cause) === 422 && cause instanceof SupportClientError && cause.backendMessage === "SUPPORT_LEADERBOARD_RANGE_OUT_OF_BOUNDS") resetRange(INVALID_ADDRESS);
      else if (boundLeaderboardSelectorError(cause, boundQuery)) selectorLost(boundQuery);
      else if (scopeChanged(cause)) scopeLost(cause);
      // 读失败时「正在重新加载…」不再留在错误卡旁边。
      else {
        const retain = rereading && !versionChanged(cause) && !(cause instanceof LeaderboardUpgrading);
        if (!retain) setResult(undefined);
        closeDetail(); setNotice(current => current === "正在重新加载…" ? undefined : current);
        setFailure({ key: requestKey, text: message(cause), conflict: versionChanged(cause), upgrading: cause instanceof LeaderboardUpgrading, retain });
      }
    });
    return () => { active = false; controller.abort(); };
  }, [enabled, addressIdentity, requestKey]);

  useEffect(() => {
    setPhotos(undefined);
    if (!data || !displayKey || epoch !== useAdminAuth.getState().authEpoch) return;
    const urls: Record<string, string> = {};
    const releases: Array<() => void> = [];
    let active = true, frame: number | undefined;
    const stop = () => {
      if (!active) return;
      active = false;
      if (frame !== undefined) cancelAnimationFrame(frame);
      releases.forEach(release => release());
    };
    const rows = new Map([...data.rows, ...(data.podium?.rows ?? []), ...(data.self.row ? [data.self.row] : [])].map(row => [row.id, row]));
    const q = bindLeaderboardQuery(data, query);
    for (const row of rows.values()) {
      const source = row.avatarUrl;
      if (!source) continue;
      // parseLeaderboardPage already checked every URL against the row, scope and snapshot.
      const lease = acquireAvatar(avatarCacheKey(epoch, `${source}&size=96`, row.avatarVersion), signal => fetchLeaderboardAvatar(source, row.id, q, data.viewVersion, signal));
      releases.push(lease.release);
      lease.result.then(url => {
        if (!active || !url) return;
        urls[row.id] = url;
        frame ??= requestAnimationFrame(() => {
          frame = undefined;
          setPhotos({ key: displayKey, urls: { ...urls } });
        });
      }).catch(cause => {
        if (!active || liveKey.current !== requestKey) return;
        if (status(cause) === 403) { stop(); deny(); }
        else if (boundLeaderboardSelectorError(cause, q)) { stop(); selectorLost(q); }
        else if (scopeChanged(cause)) { stop(); scopeLost(cause); }
        else if (versionChanged(cause)) { stop(); setResult(undefined); setPhotos(undefined); closeDetail(); setFailure({ key: requestKey, text: message(cause), conflict: true }); }
      });
    }
    return stop;
  }, [data, displayKey, epoch]);

  const changeQuery = (next: SupportBoardQuery) => {
    // 第一次就没读成、没有选项可核对时，只剩页签能换（ST-15）；读取中不换。
    if (!options && !readFailed) return;
    const [scope, groupId] = next.scope.split(":");
    if (options && (!scopeStale && !options.scopeOptions.some(option => option.scope === scope && (!groupId || option.groups.some(group => group.id === groupId)))
      || !options.currencies.includes(next.currency as "USDT" | "UVT") || !rangeAvailable && query.board !== "customers" && next.board !== "customers" && next.month && !options.selectableMonths.includes(next.month))) return;
    closeDetail(); setNotice(undefined);
    setTargetAgent(undefined);
    if (!rangeAvailable && next.month) selectedMonth.current = next.month;
    setQuery({ board: next.board, currency: next.currency as "USDT" | "UVT", scope: scope as LeaderboardQuery["scope"], groupId, month: rangeAvailable || next.board === "customers" ? undefined : next.month || undefined, keyword: query.keyword, pageNum: 1, pageSize: query.pageSize });
  };
  const openDetail = (agentId: string) => {
    if (!data || !enabled) return;
    const sourceRow = [...data.rows, ...(data.podium?.rows ?? []), ...(data.self.row ? [data.self.row] : [])].find(row => row.id === agentId);
    if (!sourceRow) { closeDetail(); return; }
    detailAbort.current?.abort(); const controller = new AbortController(); detailAbort.current = controller;
    const sequence = ++detailSequence.current, version = data.viewVersion;
    setDetail({ version, agentId, data: detail?.agentId === agentId ? detail.data : undefined });
    const bound = bindLeaderboardQuery(data, query);
    void supportLeaderboardClient.detail(agentId, bound, controller.signal).then(next => {
      if (next.sourceVersion !== data.sourceVersion || next.definitionVersion !== data.definitionVersion || next.asOf !== data.asOf || next.referenceMonth !== data.referenceMonth || next.state !== data.state || next.candidateCoverage !== data.candidateCoverage
        || next.businessZone !== data.businessZone || next.dateRange?.effectiveFrom !== data.dateRange?.effectiveFrom || next.dateRange?.effectiveTo !== data.dateRange?.effectiveTo) supportContractMalformed("leaderboard.detailSnapshot");
      if (JSON.stringify(next.row.extra) !== JSON.stringify(sourceRow.extra)) supportContractMalformed("leaderboard.detailExtraMismatch");
      // B259：同一版同一位客服，列表和详情的登录账号必须一致（都没有也算一致）。
      if (next.row.account !== sourceRow.account) supportContractMalformed("leaderboard.detailAccountMismatch");
      if (next.row.nameIdentity?.alias !== sourceRow.nameIdentity?.alias) supportContractMalformed("leaderboard.detailAliasMismatch");
      if (!controller.signal.aborted && sequence === detailSequence.current) setDetail({ version, agentId, data: next });
    }).catch(cause => {
      if (controller.signal.aborted || sequence !== detailSequence.current) return;
      if (isSupportSessionExpired(cause)) return;
      if (status(cause) === 403) deny();
      // The old snapshot's drawer can fail while the latest board is still being read.
      else if (!rereading && liveKey.current === requestKey && boundLeaderboardSelectorError(cause, bound)) selectorLost(bound);
      else if (liveKey.current === requestKey && scopeChanged(cause)) scopeLost(cause);
      else if (!rereading && liveKey.current === requestKey && versionChanged(cause)) {
        closeDetail(); setResult(undefined); setPhotos(undefined); setFailure({ key: requestKey, text: message(cause), conflict: true });
      }
      else setDetail({ version, agentId, error: message(cause), retryBlocked: rereading && status(cause) === 409 });
    });
  };
  const customers = (row: SupportBoardRow) => { if (enabled && privateRead && row.canViewCustomers) router.push(`/service/overview?agentId=${encodeURIComponent(row.id)}`); };
  const withPhoto = (row: SupportBoardRow): SupportBoardRow => ({ ...row, avatarUrl: photos && photos.key === displayKey ? photos.urls[row.id] : undefined, canViewCustomers: row.canViewCustomers && privateRead });
  const visibleDetail = data ? detail : undefined;
  // 上一版只提供选项目录；清除月份后，等待或失败都以业务本月为准。
  const today = businessDay(0, timeZone);
  const currentQuery: SupportBoardQuery = { board: query.board, currency: data?.currency ?? query.currency,
    month: data?.rankMonth ?? query.month ?? selectedMonth.current ?? (options && query.board !== "customers" ? today.slice(0, 7) : ""),
    scope: scopeValue(query.scope, query.groupId) };
  const scopeLabels = { all: "全员榜", ownGroup: "本组榜", managedGroups: "负责组榜" };
  const detailRow = visibleDetail?.data?.row;
  const board = query.board, ready = !!data;
  const denied = !allowed || deniedIdentity === identity;
  /** 看不到榜单时给一个去处（ST-38「返回有权限的页面」，和外壳的无权限页同一个落点）。 */
  const landing = session ? defaultConsolePath(session.role, domains, session.authorities, session.supportReadModes, session.supportScopedReader) : null;
  const refreshBoard = (resuming: boolean) => {
    if (!allowed || reading) return;
    rejectedVersion.current = undefined;
    setDeniedIdentity(undefined);
    // 切回时导出范围自己会重读；手动刷新只补读失败的范围。
    if (!resuming && exportRead === "failed") setExportRetry(value => value + 1);
    if (!oldest) setCalendar(undefined);
    const nextQuery = conflict ? unboundFirstPage(query) : { ...query, expectedVersion: undefined };
    if (!resuming) closeDetail();
    setReread({ identity, query: nextQuery, range, previousKey: displayKey ?? requestKey });
    setNotice("正在重新加载…");
    setQuery(nextQuery);
    setRefresh(value => value + 1);
  };
  const reload = () => refreshBoard(false);
  useEffect(() => {
    // 切回后抽屉留着：榜单换了一版，或离开时打断了读取，就按这一版重读这位客服；不在这一页了才关。
    if (currentResult && detail && (detail.version !== currentResult.data.viewVersion || !detail.error && detailAbort.current?.signal.aborted)) openDetail(detail.agentId);
  }, [currentResult]);
  const readFailed = !data && !denied && !!error;
  const rows = data?.rows.map(withPhoto) ?? [];
  const selfRow = data?.self.row ? withPhoto(data.self.row) : undefined;
  const podiumRows = data?.podium?.rows.map(withPhoto) ?? [];
  const provisional = data?.state === "PROVISIONAL";
  const currency = nexGridBrandText(data?.currency ?? query.currency ?? "USDT");
  const unit = board === "netContribution" ? currency : "人";
  const places = amountPlaces([...rows, ...podiumRows, ...(selfRow ? [selfRow] : [])].map(row => row.amount.coverage === "unavailable" ? null : row.amount.value));
  const groupName = (id?: string) => options?.scopeOptions.flatMap(option => option.groups).find(group => group.id === id)?.name;
  const scopeText = query.groupId ? groupName(query.groupId) ?? "所选组" : query.scope === "ownGroup" ? `${scopeLabels.ownGroup}（${options?.scopeOptions.find(option => option.scope === "ownGroup")?.groups[0]?.name ?? "本组"}）` : scopeLabels[query.scope];
  const groupScope = query.scope !== "all";
  const managedOption = scopeStale ? undefined : options?.scopeOptions.find(option => option.scope === "managedGroups");
  const tabs = useTabIds();
  const rankingRef = useRef<HTMLDivElement>(null);
  const locate = () => {
    if (!data || rereading) return;
    const target = locateLeaderboardSelf(data, bindLeaderboardQuery(data, query));
    if (!target) return;
    // 上一次定位的成功提示先收起，免得这次读取失败时和错误卡同屏，被当成这次的结果。
    if (locateToast.current) useUI.getState().dismissToast(locateToast.current);
    pendingLocate.current = { identity, query: JSON.stringify(target), clearedSearch: !!query.keyword };
    setKeyword("");
    closeDetail();
    setNotice(undefined);
    setQuery(target);
    setRefresh(value => value + 1);
  };
  const viewAll = () => {
    if (rereading) return;
    if (data) { setKeyword(""); closeDetail(); setQuery({ ...bindLeaderboardQuery(data, query), keyword: undefined, pageNum: 1 }); setRefresh(value => value + 1); }
    rankingRef.current?.scrollIntoView({ block: "start", behavior: "auto" }); rankingRef.current?.focus({ preventScroll: true });
  };
  const applySearch = (value?: string) => {
    setTargetAgent(undefined);
    closeDetail(); setNotice(undefined);
    setQuery(current => ({ ...(data ? bindLeaderboardQuery(data, current) : unboundFirstPage(current)), keyword: value, pageNum: 1 }));
  };
  const search = (event: React.FormEvent) => { event.preventDefault(); if (!enabled || rereading || keyword.length > 200 || /[\x00-\x1f\x7f-\x9f]/.test(keyword)) return; applySearch(keyword.trim() || undefined); };
  const clearSearch = () => { if (rereading) return; setKeyword(""); applySearch(); };
  // 新版数据的 self.gap 是本人和榜首（含并列第一）的差；旧版数据仍是和紧挨着的更高一档的差。
  const gap = data?.self.gap ?? null, legacyGap = data?.generation === "LEGACY";
  const pendingMonth = !!selectedMonth.current && (!previous || rangeAvailable);
  const boardBlock = upgrading ? UPGRADING_EXPORT_REASON
    : error || denied ? "榜单没读到，重试成功后才能导出"
    : data?.refreshFailed ? "最新一版没有发布成功，发布成功后才能导出"
    : data?.stale ? "榜单数据已过期，最新一版发布后才能导出"
    // 客户榜不读财务月份，链接带来的月份要回财务榜才核得了（复审 F6）：写出去哪核，不当成在途。
    : board === "customers" && pendingMonth ? `切到「${BOARD_LABEL.netContribution}」或「${BOARD_LABEL.firstPayment}」核对所选月份后才能导出` : undefined;
  // 导出被挡后要等读到健康的一版才恢复（OP-128、PRD B258）：读取中沿用上一次读完时的原因，换榜单也一样。
  if (!reading) settledBlock.current = { identity, reason: boardBlock };
  const lastBlock = settledBlock.current?.identity === identity ? settledBlock.current.reason : undefined;
  const verifyingMonth = pendingMonth || rangeNeedsCalendar && range.preset === "lastMonth" && !dataStart;
  const exportBlocked = retryReason ?? exportsPorts?.persona.exportBlocked ?? (reading
    ? lastBlock ?? (verifyingMonth ? "正在核对所选时间段…" : REREADING_REASON)
    : boardBlock ?? (exportRead === "reading" ? "正在加载导出内容…" : exportRead === "failed" ? "导出内容没加载出来，点页头「刷新」重试" : undefined));
  const gapText = gap === null ? "" : board === "netContribution" ? amountText(gap, places) : countText(gap) === "—" ? amountText(gap, 0) : countText(gap);
  const selfConfirmed = !!selfRow && selfRow.rankStatus === "confirmed" && selfRow.rank !== null;
  const rankRule = "名次按发布时的精确成绩从高到低排；成绩相同名次并列，下一名跳过（1、2、2、4）。"
    + (legacyGap ? "差距是和紧挨着你、成绩更好的那一位相差多少。" : "离榜首是和第 1 名（含并列第 1）相差多少。");
  /** 这一版各行的业绩额。新口径没有能用的数据时，业绩额榜整榜不排名次，另两个榜里的业绩额一列写「—」。 */
  const boardPerf: BoardPerf = data ? leaderboardPerf(data) : { kind: "unavailable", reason: PERF_UNAVAILABLE };
  const perfOf = (agentId: string): PerfTotals => {
    if (boardPerf.kind === "ready" && boardPerf.byAgent[agentId]) return boardPerf.byAgent[agentId];
    const missing = { state: "unavailable" as const, reason: boardPerf.kind === "unavailable" ? boardPerf.reason : PERF_UNAVAILABLE };
    return { amount: missing, inflow: missing, withdrawal: missing };
  };
  const extraOf = (agentId: string) => boardPerf.kind === "ready" ? boardPerf.extra[agentId] : undefined;
  const perfMissing = board === "netContribution" && !!data && boardPerf.kind === "unavailable";
  /** 当前版的列表、前三名或本人行带 B167 数据时，表头显示月度人数说明。 */
  const delivered = boardPerf.kind === "ready" && Object.keys(boardPerf.extra).length > 0;
  /** 「我的成绩」：同一版已排名次、没有已提交的搜索、本人在榜、本人不在当前页（M6 页规）；不算进分页，不改匹配人数。 */
  const mineRow = selfRow && selfConfirmed && !query.keyword && !rows.some(row => row.id === selfRow.id) ? selfRow : undefined;
  /* 时间段：快捷项点了立即生效；自定义要点「应用」（ST-16、ST-20）。起止颠倒、越界、超过 92 天时不应用，原因写在框下（ST-19、OP-15）。 */
  const rangeLabel = filterRange.preset === "custom" ? rangeDays(filterRange.from, filterRange.to) : RANGE_PRESETS.find(item => item.value === filterRange.preset)?.label ?? "本月";
  const draftProblem = rangeDraft.from && rangeDraft.to ? rangeProblem(rangeDraft.from, rangeDraft.to, today, dataStart) : undefined;
  const rangeBlocked = !rangeDraft.from || !rangeDraft.to ? "先选开始和结束日期" : draftProblem?.replace(/。$/, "");
  /** 列表现在用的起止日（跨过数据起点时从起点算）：打开「自定义」时先填好它，只改一头就能应用；和它一样不算未应用。 */
  const appliedFrom = dataStart && period.from < dataStart.day && dataStart.day <= period.to ? dataStart.day : period.from;
  const rangeUnapplied = rangeDraft.open && !(rangeDraft.from === appliedFrom && rangeDraft.to === period.to);
  const changeRange = (next: BoardRange) => {
    setTargetAgent(undefined);
    selectedMonth.current = undefined;
    closeDetail(); setNotice(undefined); setRange(next);
    setQuery(current => ({ ...current, month: undefined, from: undefined, to: undefined, pageNum: 1, expectedVersion: undefined }));
  };
  const pickRange = (preset: RangePreset) => {
    if (preset === "custom") { setRangeDraft({ open: true, from: appliedFrom, to: period.to }); return; }
    setRangeDraft(current => ({ ...current, open: false }));
    changeRange(preset === "thisMonth" ? { preset, explicit: true } : { preset });
  };
  const applyRange = () => {
    if (rangeBlocked) return;
    const next = recognizeRange(rangeDraft.from, rangeDraft.to, timeZone);
    if (next.preset !== "custom") setRangeDraft(current => ({ ...current, open: false }));
    changeRange(next);
  };
  const effectiveStart = data?.dateRange && dataStart ? rangeStart(data.dateRange.effectiveFrom, data.businessZone) : undefined;
  const clippedStart = effectiveStart && (effectiveStart.day > period.from || effectiveStart.day === period.from && !effectiveStart.text.endsWith("00:00"))
    ? effectiveStart : data && !data.dateRange && dataStart && data.rankMonth === oldest?.month && period.from <= dataStart.day ? dataStart : undefined;
  /** 当前绑定客户不分时间段，沿用日变化。 */
  const showMovement = !rangeAvailable || board === "customers" || range.preset === "thisMonth";
  /** 「清除筛选」可用：时间段不是「本月」（点过的「本月」也算默认）、范围不是全员榜、币种不是 USDT，或有已提交的搜索。当前绑定客户页签上时间段置灰，不算条件（ST-22）。 */
  const periodFiltered = rangeAvailable ? filterRange.preset !== "thisMonth" : !!currentQuery.month && currentQuery.month !== today.slice(0, 7);
  const filtered = board !== "customers" && periodFiltered || query.scope !== "all" || query.currency !== "USDT" || !!query.keyword;
  const clearDisabledReason = board === "customers" && periodFiltered
    ? rangeAvailable
      ? "当前绑定客户不分时间段，切回其他榜单可清除时间段"
      : "当前绑定客户不分月份，切回其他榜单可清除月份"
    : "当前已是默认筛选条件";
  const clearFilters = () => {
    setTargetAgent(undefined);
    closeDetail(); setNotice(undefined); setKeyword("");
    if (board !== "customers") {
      selectedMonth.current = undefined;
      setRange(DEFAULT_RANGE); setRangeDraft({ open: false, from: "", to: "" });
    }
    setQuery(current => ({ board: current.board, scope: "all", currency: "USDT", pageNum: 1, pageSize: current.pageSize }));
  };
  const definition = (rangeAvailable ? BOARD_DEFINITION_RANGE : BOARD_DEFINITION)[board];
  const referenceMonth = board === "customers" ? data?.referenceMonth : undefined;
  const definitionRows = referenceMonth ? definition.rows.map(row => row.k === "时间"
    ? { ...row, v: `${row.v}${referenceMonthNote(referenceMonth)}` } : row) : definition.rows;
  const excludedFirstPayments = data?.excludedFirstPaymentCustomerCount;
  const superAdmin = session?.role === "superadmin" || session?.role === "super";
  const exportMonth = rangeAvailable ? period.to.slice(0, 7) : currentQuery.month;
  const rangeHintId = `${tabs.panelId(board)}-range`;
  const locateAction = data && data.self.pageNum !== null ? <Button icon={<MapPin size={14} aria-hidden />} disabled={rereading} onClick={locate}>定位到我</Button> : undefined;
  const conclusion = !data
    ? denied ? <Conclusion state="unknown">业绩榜：这个账号看不到榜单</Conclusion>
      : upgrading ? <Conclusion state="unknown">{BOARD_LABEL[board]}：{error}，暂不排名次</Conclusion>
      : error ? <Conclusion state="unknown">业绩榜：暂时无法判断</Conclusion>
      : <Conclusion state="unknown">正在加载榜单…</Conclusion>
    : perfMissing ? <Conclusion state="unknown">{BOARD_LABEL[board]}：{boardPerf.kind === "unavailable" ? boardPerf.reason : PERF_UNAVAILABLE}，暂不排名次</Conclusion>
    : provisional ? <Conclusion state="unknown" icon={Hourglass} action={locateAction}
        explain="有数据还没核完时，这一版不排名次，也不评前三名；已经核完的业绩照常显示。">{BOARD_LABEL[board]}：这一版有数据没核完，暂不排名次</Conclusion>
    : selfConfirmed ? <Conclusion state="neutral" lead explain={rankRule} action={locateAction}>
        我排{selfRow.isTied ? "并列" : ""}第 <b>{selfRow.rank}</b> 名{selfRow.rank !== 1 && gapText ? `，${legacyGap ? "离前一名差" : "离榜首差"} ${gapText} ${unit}` : ""}
      </Conclusion>
    : <Conclusion state="neutral" explain={`你不在这一版榜单里：${data.self.reason || "当前账号未参榜"}。参榜要有客服资格，兼任客服的主管也算；看的是别的组、或${rangeAvailable ? "这段时间" : "这个月"}没有客服资格时不在榜上。`}
        hint={managedOption && query.scope === "all" ? "要看你负责的组，在「范围」里选负责组榜。" : undefined}
        action={managedOption && query.scope === "all" ? <Button onClick={() => changeQuery({ ...currentQuery, scope: "managedGroups" })}>看我负责的组</Button> : undefined}>
        {data.total === 0 ? `${scopeText}：暂无参榜客服` : `${scopeText}：${data.total} 人参榜`}；你不在这一版里（{data.self.reason || "当前账号未参榜"}）
      </Conclusion>;
  const scopeSelect = scopeStale ? [] : options?.scopeOptions ?? [];
  /** 已有数据时加载中照常显示分页器，页码不变、按钮禁用；读取失败、0 条时不显示（ST-13、CP-36）。加载中只沿用上一屏真的显示过的分页：读取失败、升级中、业绩额暂不可用时没有分页可留；组授权失效后旧组的人数也不再用（M6 §7）。 */
  const shownPager = useRef<{ identity: string; data: LeaderboardPage } | undefined>(undefined);
  useLayoutEffect(() => {
    if (data) shownPager.current = !perfMissing && data.matched > 0 ? { identity, data } : undefined;
    else if (error || scopeStale) shownPager.current = undefined;
  }, [data, identity, perfMissing, error, scopeStale]);
  const pagerData = data ?? (reading && !scopeStale && shownPager.current?.identity === identity ? shownPager.current.data : undefined);
  const pages = pagerData ? Math.max(1, Math.ceil(pagerData.matched / pagerData.pageSize)) : 1;
  const hasOtherPeriod = board !== "customers" && (rangeAvailable || (options?.selectableMonths.length ?? 0) > 1);
  // 空表说清什么时候会有人，再给一个下一步（ST-33、DP-42）：有筛选时就是「清除筛选」。
  // 参榜看时间段内有没有服务资格：还没结束的时间段才会有人在下一版出现，已结束的不承诺。
  const ongoing = board === "customers" || (rangeAvailable ? period.to >= today : !periodFiltered);
  const emptyWhen = ongoing ? "当前范围暂无参榜客服。有服务资格的客服会在下一版榜单发布后出现在这里。" : "当前范围没有参榜客服。";
  const emptyNext = filtered
    ? <span className="m6-empty"><span>没有符合条件的参榜客服。</span><WithReason reason={rereading ? REREADING_REASON : undefined}><button type="button" className="rd-link" aria-disabled={rereading || undefined} aria-describedby={rereading ? "m6-reread-why" : undefined} onClick={() => { if (!rereading) clearFilters(); }}>清除筛选</button></WithReason><span id="m6-reread-why" hidden>{REREADING_REASON}</span></span>
    : `${emptyWhen}${hasOtherPeriod ? `可换个${rangeAvailable ? "时间段" : "月份"}再看。` : ""}`;
  const emptyText = !data ? undefined : query.keyword
    ? <span className="m6-empty">{provisional ? "参榜名单待核，" : ""}没有匹配「{query.keyword}」的客服。{data?.generation === "LEGACY" ? "按显示名或完整的客服账号编号查找。" : "按客服显示名查找。"}<WithReason reason={rereading ? REREADING_REASON : undefined}><button type="button" className="rd-link" aria-disabled={rereading || undefined} aria-describedby={rereading ? "m6-reread-why" : undefined} onClick={clearSearch}>清除搜索</button></WithReason><span id="m6-reread-why" hidden>{REREADING_REASON}</span></span>
    : provisional ? "这一版参榜名单待核。" : emptyNext;
  const detailIndex = visibleDetail ? rows.findIndex(row => row.id === visibleDetail.agentId) : -1;
  // 抽屉副标题写「名字 · 账号」：账号在这个抽屉里只写这一处（DT-12），读取中和读取失败时也看得到。
  const detailAgent = visibleDetail ? detailRow ?? [...rows, ...podiumRows, ...(selfRow ? [selfRow] : [])].find(row => row.id === visibleDetail.agentId) : undefined;
  const detailAccount = detailAgent && agentAccount(detailAgent);
  return <RdPage className="m6-page">
    <div ref={containerRef} className="m6-body">
      <PageHeader pageId="M6" back={home ? <Link href={home} prefetch={false}><ArrowLeft size={14} aria-hidden /> 返回今日概览</Link> : undefined} align="summary" guideId={rangeAvailable ? "M6-range" : "M6"} title="业绩榜" summary={rangeAvailable ? "看客服团队这段时间谁做得好、我排第几。" : "看客服团队这个月谁做得好、我排第几。"}
        actions={<>
          {(retryReason || exportsPorts?.persona.canExport || exportsPorts?.persona.exportBlocked) && <>
            {exportBlocked && <span className="rd-toolbar-note">{exportBlocked}</span>}
            <Button disabledReason={exportBlocked} onClick={() => setExportOpen(true)}>导出业绩</Button>
          </>}
        </>}
        meta={<span className="rd-toolbar">
          {data && <span><span role="status">数据时间 <ListTime value={data.asOf} timeZone={rangeAvailable ? data.businessZone : undefined} />（{rangeAvailable ? zoneLabel : businessZone().label}）</span><Explain label="数据时间说明" content={`${PERFORMANCE_UPDATE_NOTE}打开、切回这页或点「刷新」只读取最近发布的榜单，页面不自动刷新。数据超过 ${PERFORMANCE_DELAY_MINUTES} 分钟未更新或最新一次发布失败时，暂时不能发起新导出。`} /></span>}
          {!denied && <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={reading || exportRead === "reading"} onClick={reload}>刷新</Button>}
        </span>} />
      <PageTabs label="榜单" ids={tabs} value={board} onChange={(next: SupportBoardKey) => changeQuery({ ...currentQuery, board: next })}
        items={(["netContribution", "firstPayment", "customers"] as const).map(key => ({ value: key, label: BOARD_LABEL[key], disabled: !options && !readFailed && key !== board }))} />
      <div {...tabs.panel(board)} className="m6-board">
        {rangeAvailable ? <FilterBar onSubmit={rangeDraft.open && board !== "customers" ? applyRange : undefined} action={<></>} onClear={clearFilters} canClear={filtered} clearDisabledReason={clearDisabledReason}
          sort={<span className="m6-board-line">{definition.line}<Explain label={`${BOARD_LABEL[board]}怎么算`} rows={definitionRows} /></span>}
          notice={rangeDraft.open && board !== "customers" && draftProblem ? `${draftProblem}这次没有查询。` : undefined}
          scope={board === "customers"
            ? <span className="m6-range" data-off="">
              <Segments<RangePreset | "none"> label="时间段" value="none" describedBy={rangeHintId} onChange={() => undefined} items={RANGE_PRESETS.map(item => ({ ...item, disabled: true }))} />
              <span id={rangeHintId} className="m6-range-note">不分时间段</span>
            </span>
            : <span className="m6-range">
              <Segments<RangePreset> label="时间段" value={rangeDraft.open ? "custom" : filterRange.preset} onChange={pickRange} items={RANGE_PRESETS} describedBy={rangeHintId} />
              <span id={rangeHintId} className="m6-range-note">{zoneLabel}</span>
            </span>}>
          {board !== "customers" && rangeDraft.open && <div className="rd-filter-line m6-range-custom">
            <span className="rd-filter-group">
              <label className="rd-note" htmlFor={`${rangeHintId}-from`}>开始</label>
              <Input id={`${rangeHintId}-from`} type="date" value={rangeDraft.from} min={dataStart?.day} max={today} aria-invalid={!!draftProblem || undefined}
                onChange={event => setRangeDraft({ ...rangeDraft, from: event.target.value })} />
            </span>
            <span className="rd-filter-group">
              <label className="rd-note" htmlFor={`${rangeHintId}-to`}>结束</label>
              <Input id={`${rangeHintId}-to`} type="date" value={rangeDraft.to} min={dataStart?.day} max={today} aria-invalid={!!draftProblem || undefined}
                onChange={event => setRangeDraft({ ...rangeDraft, to: event.target.value })} />
            </span>
            <span className="m6-range-rule">含起止两天 · 最长 {LEADERBOARD_RANGE_MAX_DAYS} 天</span>
            <Button type="submit" disabledReason={rangeBlocked}>应用</Button>
            {rangeUnapplied && <span className="rd-filter-unapplied m6-range-unapplied" role="status">条件未应用，列表仍是「{rangeLabel}」</span>}
          </div>}
          {/* 跨过数据起点：单独一行写在选择器下面，出现、消失都不挪动同一行的其他控件。 */}
          {board !== "customers" && clippedStart && <p className="rd-filter-line m6-range-start">数据从 {clippedStart.text} 起</p>}
          <FilterField><span className="rd-filter-group"><label className="rd-note" htmlFor={`${rangeHintId}-scope`}>范围</label><Select id={`${rangeHintId}-scope`} aria-label="范围" disabled={!scopeSelect.length} value={options && !scopeStale ? currentQuery.scope : ""} onChange={value => changeQuery({ ...currentQuery, scope: value })} placeholder={scopeStale ? readFailed ? "范围没读到，先重试" : "正在重读范围" : "加载后可选"}
            groups={[{ label: "榜单范围", options: scopeSelect.map(option => ({ value: option.scope, label: option.scope === "ownGroup" ? `${scopeLabels.ownGroup}（${option.groups[0]?.name ?? "本组"}）` : option.scope === "managedGroups" ? `${scopeLabels.managedGroups}（全部负责组）` : scopeLabels[option.scope] })) },
              ...(managedOption ? [{ label: "负责的单个组", options: managedOption.groups.map(group => ({ value: scopeValue("managedGroups", group.id), label: group.name })) }] : [])]} /></span></FilterField>
        </FilterBar>
        : <FilterBar onClear={clearFilters} canClear={filtered} clearDisabledReason={clearDisabledReason} sort={<span className="m6-board-line">{BOARD_DEFINITION[board].line}<Explain label={`${BOARD_LABEL[board]}怎么算`} rows={BOARD_DEFINITION[board].rows} /></span>}>
          <FilterField label="月份">{board === "customers"
            ? <Select aria-label="月份" disabled value="now" onChange={() => undefined} options={[{ value: "now", label: "不分月份" }]} />
            : <Select aria-label="月份" disabled={!options?.selectableMonths.length} value={options ? currentQuery.month : ""} onChange={value => changeQuery({ ...currentQuery, month: value })} options={(options?.selectableMonths ?? []).map(value => ({ value, label: value }))} placeholder="加载后可选" />}</FilterField>
          <FilterField label="范围"><Select aria-label="范围" disabled={!scopeSelect.length} value={options && !scopeStale ? currentQuery.scope : ""} onChange={value => changeQuery({ ...currentQuery, scope: value })} placeholder={scopeStale ? readFailed ? "范围没读到，先重试" : "正在重读范围" : "加载后可选"}
            groups={[{ label: "榜单范围", options: scopeSelect.map(option => ({ value: option.scope, label: option.scope === "ownGroup" ? `${scopeLabels.ownGroup}（${option.groups[0]?.name ?? "本组"}）` : option.scope === "managedGroups" ? `${scopeLabels.managedGroups}（全部负责组）` : scopeLabels[option.scope] })) },
              ...(managedOption ? [{ label: "负责的单个组", options: managedOption.groups.map(group => ({ value: scopeValue("managedGroups", group.id), label: group.name })) }] : [])]} /></FilterField>
        </FilterBar>}
        {board === "netContribution" && groupScope && <Notice tone="done">组榜按业绩发生时所在的组算：调组后以前的业绩仍算在原来的组，所以榜上可能有已经不在这个组的客服。</Notice>}
        {/* 榜单已更新（409）只在错误卡里说一次（ST-34、DT-12）。 */}
        {!conflict && notice && notice !== "正在重新加载…" && <Notice tone={notice === SELECTOR_RECOVERED || notice.startsWith("已") ? "ok" : "progress"}>{notice}</Notice>}
        {/* 最新一版没发布成功、上一版还没过时限时也提示（R12）：数据截至在页头。 */}
        {data && (error || data.stale || data.refreshFailed) && <Notice tone="warn" title={error ? <>以下是 <ListTime value={data.asOf} timeZone={rangeAvailable ? data.businessZone : undefined} />（{rangeAvailable ? zoneLabel : businessZone().label}）的数据，刷新失败</> : "当前显示上次发布的榜单"} action={<Button size="sm" loading={reading} onClick={reload}>{error ? "重试" : "重新加载"}</Button>}>{error ?? (data.refreshFailed ? "最新一版没有发布成功。" : "最新一版发布延迟。")}</Notice>}
        {!retrying && conclusion}
        {!data && denied ? <BlockState state="denied" title="这个账号不能查看业绩榜"
            detail={<>看榜要有客服工作台或专属会话的查看权限，并且是专属客服、客服主管或超级管理员；需要时联系超级管理员。{landing && landing !== "/service/leaderboard" && <> <Link className="rd-link" href={landing} prefetch={false}>返回有权限的页面</Link></>}</>}
            onRetry={allowed ? reload : undefined} retryLabel="重新核验" />
          : <>
            {/* 这一版不排名次（有数据没核完、或业绩额暂不可用）时不画前三名。 */}
            {data && !provisional && !perfMissing && <Podium rows={podiumRows} total={data?.podium?.total ?? 0} onOpen={openDetail} onViewAll={viewAll} viewAllDisabled={rereading} positiveOnly={rangeAvailable} board={board} participants={data.total}
              status={!data ? { kind: "loading" } : { kind: "ready" }} />}
            <div ref={rankingRef} tabIndex={-1} className="m6-ranking-anchor">
              <RankingPanel sub={rangeAvailable && board === "firstPayment" && query.scope === "all" && superAdmin && !!excludedFirstPayments ? `另有 ${excludedFirstPayments} 位客户历史不全，未计入` : undefined} search={<form className="m6-search" role="search" onSubmit={search}>
                  <Input aria-label="查找客服" data-search="" placeholder={options?.generation === "LEGACY" ? "显示名或完整客服账号编号" : "客服显示名，如 Lin Ruoxi"} value={keyword} maxLength={200} disabled={!enabled} onChange={event => setKeyword(event.target.value)} />
                  <Button type="submit" disabled={!enabled || rereading}>查询</Button>
                  {(keyword.trim() || undefined) !== query.keyword && <span className="rd-filter-unapplied" role="status">条件未应用</span>}
                  {!!query.keyword && <Button variant="ghost" stableReason disabledReason={rereading ? REREADING_REASON : undefined} onClick={clearSearch}>清除搜索</Button>}
                </form>}>
                {/* 读取失败时查询控件（月份、币种、范围、搜索）照常留着，失败只在榜单这一块写（ST-15、ST-34）。 */}
                {/* 数据升级中是单独一个状态，不写成「加载失败」；结论已写「数据正在升级」，这里只写下一步。 */}
                {upgrading ? <BlockState state="empty" title="名次和金额暂不显示" detail="升级完后点「刷新」查看新的一版。" onRetry={allowed ? reload : undefined} retryLabel="刷新" />
                  : readFailed || retrying ? <BlockState state="error" title="榜单加载失败" detail={error} onRetry={allowed ? reload : undefined} retrying={retrying} retryLabel="重试" />
                  : perfMissing ? <BlockState state="empty" title={PERF_UNAVAILABLE} detail="名次和金额暂不显示；首充人数、当前绑定客户两个榜照常看。" />
                  : <RankingTable board={board} movement={showMovement} perf={perfOf} extra={extraOf} delivered={delivered} mine={mineRow} openId={visibleDetail?.agentId ?? currentResult?.locatedId} mergedId={visibleDetail?.data ? visibleDetail.agentId : undefined} privateRead={privateRead} onOpen={openDetail}
                  onCustomers={customers}
                  state={data ? { kind: "ready", rows, selfId: selfRow?.id, empty: emptyText } : { kind: "loading" }} />}
                {pagerData && !perfMissing && pagerData.matched > 0 && <BoardPager page={pagerData.pageNum} pages={pages} total={pagerData.candidateCoverage === "COMPLETE" ? pagerData.matched : undefined} pageSize={pagerData.pageSize} loading={!data || rereading}
                  onPageSize={pageSize => { if (data && !rereading && [5, 10, 20].includes(pageSize)) { closeDetail(); setQuery({ ...bindLeaderboardQuery(data, query), pageNum: 1, pageSize }); } }}
                  onPage={pageNum => { if (data && !rereading && pageNum >= 1 && pageNum <= Math.ceil(data.matched / data.pageSize)) { closeDetail(); setQuery({ ...bindLeaderboardQuery(data, query), pageNum }); } }} />}
              </RankingPanel>
            </div>
          </>}
      </div>
      {visibleDetail && <Drawer open title="公开成绩" explain={`公开成绩只有合计，不含分渠道和客户明细。${board === "customers" && visibleDetail.data?.referenceMonth ? referenceMonthNote(visibleDetail.data.referenceMonth) : ""}`} sub={detailAgent ? <span><AdminIdentityInline identity={detailAgent.nameIdentity} fallback={detailAccount ? <>{detailAgent.name} · <span className="m6-sub-account">{detailAccount}</span></> : detailAgent.name} /> · {BOARD_LABEL[board]}榜</span> : `客服 · ${BOARD_LABEL[board]}榜`} icon={UserRound} onClose={closeDetail}
        nav={{ hasPrev: detailIndex > 0, hasNext: detailIndex >= 0 && detailIndex < rows.length - 1, onPrev: () => { if (detailIndex > 0) openDetail(rows[detailIndex - 1].id); }, onNext: () => { if (detailIndex >= 0 && detailIndex < rows.length - 1) openDetail(rows[detailIndex + 1].id); } }}
        footer={<Decision note={detailRow && !(privateRead && detailRow.canViewCustomers) ? "暂无这位客服的客户明细查看权限。" : undefined}
          others={<><Button onClick={closeDetail}>关闭</Button>{visibleDetail.error && !(visibleDetail.retryBlocked && rereading) && <Button onClick={() => openDetail(visibleDetail.agentId)}>重试</Button>}</>}
          primary={detailRow && privateRead && detailRow.canViewCustomers ? <Button variant="primary" onClick={() => customers(detailRow)}>查看当前绑定客户</Button> : undefined} />}>
        {!visibleDetail.data ? <Notice tone={visibleDetail.error ? "danger" : "progress"} title={visibleDetail.error ? "公开成绩加载失败" : undefined}>{visibleDetail.error ?? "正在加载成绩…"}</Notice>
          : detailRow && <PerformanceBody row={withPhoto(detailRow)} board={board} movement={showMovement} month={rangeAvailable && board !== "customers" ? rangeLabel : visibleDetail.data.referenceMonth ?? ""} perf={detailRow.performance ? leaderboardTotals(detailRow.performance) : perfOf(detailRow.id)}
            extra={boardExtra(detailRow.extra)} />}
      </Drawer>}
      {exportOpen && exportsPorts && <PerfExportDialog ports={exportsPorts} exportBlocked={exportBlocked} initialMonth={exportMonth} initialScope={query.groupId ? `GROUP:${query.groupId}` : query.scope === "all" ? "ALL" : "MANAGED_GROUPS"} onClose={() => setExportOpen(false)} onRecords={exportsPorts.persona.canReadMine && privateRead ? () => router.push("/service/overview?view=exports") : undefined} />}
    </div>
  </RdPage>;
}

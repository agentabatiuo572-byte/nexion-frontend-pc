"use client";

/**
 * 团队裂变统计第四期（近 7 / 30 天新增）开发预览页（/dev-preview/team-growth）。
 * 仅在 next dev 下出现，不发真实请求，不修改生产 B316 能力门。
 * 网址参数：
 * - ?state=peak|reasons|unsupported|partial-failed
 * - &theme=light|dark
 */
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import * as Popover from "@radix-ui/react-popover";
import { Clock3, Filter, Info, RefreshCw, Search, X } from "lucide-react";
import {
  BlockState, Button, ColumnPicker, Notice, PageHeader, PageTabs, Pager, Panel,
  RdPage, Segments, Select, Table, Td, Th, Tr,
  type TableColumn, type TableColumns,
} from "@/app/components/rd";
import { Sidebar } from "@/app/components/shell/sidebar";
import { TopBar } from "@/app/components/shell/topbar";
import { CONSOLE_NAV } from "@/lib/nav/console-nav";
import {
  TEAM_GROWTH_UNSUPPORTED_TABLE_NOTE, TEAM_SORT_LABELS, TEAM_WINDOW_ZONE_NOTE,
  TeamAmountText, TeamGrowthSummaryStrip, TeamListCell, TeamMemberGroupCell,
  TeamRecentAmountListCell, TeamRecentDirectPaidListCell, TeamSortControls, TeamSortMark,
  TeamTh, TeamWindowSwitch, teamWindowLabel,
} from "@/app/components/invitation/team-cells";
import { teamGrowthColumns } from "@/app/components/invitation/team-columns";
import { TeamAnalysisOverview } from "@/app/_console/users/search/[id]/team/team-analysis-overview";
import type { AnalysisBreakdown, AnalysisLayer } from "@/lib/admin/team-analysis-client";
import { teamGrowthSummaryView, teamGrowthView, teamStatsView } from "@/lib/admin/team-display";
import type { TeamDirection, TeamRow, TeamSort, TeamWindow } from "@/lib/admin/team-statistics";
import { fmtNum } from "@/lib/format";
import {
  previewGrowthAnalysis, previewGrowthFailure, previewGrowthRows, previewRestrictedMember,
  previewAnalysis, previewTeamPublication,
} from "./fixtures";
import "@/app/components/invitation/invitation-view.css";
import "@/app/components/invitation/team-view.css";
import "@/app/_console/users/search/[id]/team/team-analysis.css";
import "./preview.css";

const PREVIEW_STATES = ["peak", "compact", "reasons", "unsupported", "partial-failed"] as const;
type PreviewState = (typeof PREVIEW_STATES)[number];

const ALL_PREVIEW_SORTS = Object.keys(TEAM_SORT_LABELS) as TeamSort[];

function resolveState(raw: string | null): PreviewState {
  return PREVIEW_STATES.includes(raw as PreviewState) ? (raw as PreviewState) : "peak";
}

function compactBreakdown(count: number, week: number, month: number): AnalysisBreakdown {
  return {
    count,
    paidCount: count / 2,
    amountUsdt: String(count * 50),
    newMembers: { "7d": { value: week }, "30d": { value: month } },
  };
}

const COMPACT_LAYERS: AnalysisLayer[] = [
  compactBreakdown(600, 45, 180),
  compactBreakdown(1800, 140, 520),
  compactBreakdown(1200, 90, 340),
  compactBreakdown(600, 40, 160),
  compactBreakdown(300, 15, 60),
].map((row, index) => ({ ...row, layer: index + 1 }));

const COMPACT_GROWTH_ANALYSIS = previewAnalysis({
  root: { userNo: "U00002188", sandbox: false },
  team: previewTeamPublication,
  rootStatus: "READY",
  chain: { state: "NONE" },
  layers: COMPACT_LAYERS,
  summary: {
    maxDepth: 5,
    total: { count: 4500, paidCount: 2250, amountUsdt: "225000" },
    firstSeven: compactBreakdown(4500, 330, 1260),
    beyondSeven: {
      count: 0,
      paidCount: 0,
      amountUsdt: "0",
      newMembers: { "7d": { value: 0 }, "30d": { value: 0 } },
    },
    growth: {
      "7d": {
        total: { count: { value: 330 }, paidCount: { value: 210 }, amountUsdt: { value: "21000" } },
        direct: { count: { value: 45 }, paidCount: { value: 28 }, amountUsdt: { value: "2800" } },
      },
      "30d": {
        total: { count: { value: 1260 }, paidCount: { value: 780 }, amountUsdt: { value: "78000" } },
        direct: { count: { value: 180 }, paidCount: { value: 110 }, amountUsdt: { value: "11000" } },
      },
    },
  },
});

/** 构造预览用的受控列选择状态，不依赖 localStorage 或生产 B316 开关。 */
function usePreviewColumns(window: TeamWindow, supported: boolean): TableColumns {
  const definitions = useMemo<TableColumn[]>(() => [
    { key: "user", label: "用户", locked: "第一列不能关" },
    { key: "team", label: "团队", locked: "团队列不能关" },
    { key: "teamAmount", label: "团队订单额", extra: true, group: "团队" },
    { key: "directTeam", label: "直接邀请付费人数和订单额", extra: true, group: "团队" },
    ...teamGrowthColumns(window, supported ? "supported" : "unsupported"),
  ], [window, supported]);

  const [visibleExtra, setVisibleExtra] = useState<string[]>([
    "recentTeamAmount",
    "recentDirectAmount",
    "recentDirectPaidCount",
  ]);

  return useMemo<TableColumns>(() => {
    const isVisible = (key: string) => {
      const col = definitions.find((item) => item.key === key);
      if (!col) return false;
      if (col.unavailable) return false;
      if (!col.extra) return true;
      return visibleExtra.includes(key);
    };
    return {
      all: definitions,
      extraSelected: definitions.filter((c) => c.extra && !c.unavailable && isVisible(c.key)).length,
      isVisible,
      custom: false,
      setVisible: (keys) => setVisibleExtra([...keys]),
      toggle: (key) => {
        const col = definitions.find((item) => item.key === key);
        if (!col || col.locked || col.unavailable) return;
        setVisibleExtra((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
      },
      reset: () => setVisibleExtra(["recentTeamAmount", "recentDirectAmount", "recentDirectPaidCount"]),
    };
  }, [definitions, visibleExtra]);
}

interface PreviewTableRow {
  id: string;
  userNo: string;
  name: string;
  note: string;
  row: TeamRow;
}

const PEAK_TABLE_ROWS: readonly PreviewTableRow[] = [
  { id: "peak", userNo: "U00002120", name: "陈海峰", note: "峰值样本 · 9 层团队", row: previewGrowthRows.peak },
  { id: "oldFirstPayment", userNo: "U00002122", name: "林嘉怡", note: "老成员首付 · +0 人 / 新付费 1", row: previewGrowthRows.oldFirstPayment },
  { id: "repeat", userNo: "U00002123", name: "周明远", note: "老客复购 · +0 人 / 新付费 0 / 金额 > 0", row: previewGrowthRows.repeat },
  { id: "partialRefund", userNo: "U00002124", name: "许文博", note: "部分退款 · 当前净额 80.00", row: previewGrowthRows.partialRefund },
  { id: "zero", userNo: "U00002125", name: "沈静", note: "三项确切为 0 · 无新增", row: previewGrowthRows.zero },
  { id: "pending", userNo: "U00002126", name: "新注册用户", note: "待统计", row: previewGrowthRows.pending },
];

const REASON_TABLE_ROWS: readonly PreviewTableRow[] = [
  { id: "zero", userNo: "U00003001", name: "全零样本", note: "新增成员/新付费/金额均确切为 0", row: previewGrowthRows.zero },
  { id: "oldFirstPayment", userNo: "U00003002", name: "老成员首付", note: "窗口前注册，窗口内首次付款 100", row: previewGrowthRows.oldFirstPayment },
  { id: "repeat", userNo: "U00003003", name: "老客复购", note: "7d 仅复购 100；切 30d 含首付 1", row: previewGrowthRows.repeat },
  { id: "partialRefund", userNo: "U00003004", name: "部分退款", note: "窗口内付 100 后退 20 → 净额 80.00", row: previewGrowthRows.partialRefund },
  { id: "unknownRegistration", userNo: "U00003005", name: "注册时间未知", note: "仅新增成员写「—」，新付费/金额照常", row: previewGrowthRows.unknownRegistration },
  { id: "incompleteOrders", userNo: "U00003006", name: "订单没读全", note: "新付费和金额写「—」，人数照常", row: previewGrowthRows.incompleteOrders },
  { id: "onlyPending", userNo: "U00003007", name: "只有待确认单", note: "新付费「只有待确认单」，金额退款待确认", row: previewGrowthRows.onlyPending },
  { id: "unknownTime", userNo: "U00003008", name: "首付/付款时间未知", note: "首付时间未知 + 付款时间未知", row: previewGrowthRows.unknownTime },
  { id: "earlierPossible", userNo: "U00003009", name: "可能有更早的单", note: "7d 新付费「—」金额 100；30d 新付费 1 金额「—」", row: previewGrowthRows.earlierPossible },
  { id: "laterPending", userNo: "U00003010", name: "窗口外已付+窗口内待确认", note: "新付费确切 0，仅金额待确认", row: previewGrowthRows.laterPending },
  { id: "pending", userNo: "U00003011", name: "新注册待统计", note: "teamStatus=PENDING", row: previewGrowthRows.pending },
];

export function TeamGrowthPreview() {
  const searchParams = useSearchParams();
  const rawState = searchParams.get("state");
  const rawTheme = searchParams.get("theme");

  const [state, setState] = useState<PreviewState>(() => resolveState(rawState));
  const [theme, setTheme] = useState<"light" | "dark">(() => (rawTheme === "dark" ? "dark" : "light"));
  const [teamWindow, setTeamWindow] = useState<TeamWindow>("7d");
  const [sortBy, setSortBy] = useState<TeamSort>("RECENT_TEAM_COUNT");
  const [sortDir, setSortDir] = useState<TeamDirection>("DESC");
  const [drawerTab, setDrawerTab] = useState<"DIRECT" | "INDIRECT" | "ALL">("ALL");
  const [registeredWithin, setRegisteredWithin] = useState<TeamWindow | undefined>("7d");
  const [draftRegisteredWithin, setDraftRegisteredWithin] = useState<TeamWindow | undefined>("7d");
  const [regFromRecent, setRegFromRecent] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [selectedLayer, setSelectedLayer] = useState<number | null>(null);
  const [actionLog, setActionLog] = useState<string>("");

  useEffect(() => {
    setState(resolveState(rawState));
  }, [rawState]);

  useEffect(() => {
    if (rawTheme === "light" || rawTheme === "dark") setTheme(rawTheme);
  }, [rawTheme]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const switchState = (next: PreviewState) => {
    setState(next);
    const params = new URLSearchParams(window.location.search);
    params.set("state", next);
    params.set("theme", theme);
    window.history.replaceState(null, "", `?${params.toString()}`);
  };

  const switchTheme = (next: "light" | "dark") => {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    const params = new URLSearchParams(window.location.search);
    params.set("state", state);
    params.set("theme", next);
    window.history.replaceState(null, "", `?${params.toString()}`);
  };

  const supportedColumns = usePreviewColumns(teamWindow, true);
  const unsupportedColumns = usePreviewColumns(teamWindow, false);
  const winLabel = teamWindowLabel(teamWindow);

  const peakRootStats = teamStatsView(previewGrowthRows.peak.teamStats);
  const peakRootGrowth = teamGrowthSummaryView(previewGrowthRows.peak.teamStats?.growth, teamWindow);
  const restrictedGrowth = teamGrowthView(previewRestrictedMember, teamWindow);
  const restrictedStats = teamStatsView(previewRestrictedMember.teamStats);
  const zeroSummaryGrowth = teamGrowthSummaryView(previewGrowthRows.zero.teamStats?.growth, teamWindow);
  const unknownRegSummaryGrowth = teamGrowthSummaryView(previewGrowthRows.unknownRegistration.teamStats?.growth, teamWindow);
  const onlyPendingSummaryGrowth = teamGrowthSummaryView(previewGrowthRows.onlyPending.teamStats?.growth, teamWindow);
  const unsupportedGrowth = teamGrowthSummaryView(previewGrowthRows.unsupported.teamStats?.growth, teamWindow);
  const failedGrowth = teamGrowthSummaryView(previewGrowthRows.failed.teamStats?.growth, teamWindow);

  const unsupportedAnalysis = useMemo(() => {
    const { newMembers: _f, ...firstSeven } = previewGrowthAnalysis.summary.firstSeven;
    const { newMembers: _b, ...beyondSeven } = previewGrowthAnalysis.summary.beyondSeven;
    return {
      ...previewGrowthAnalysis,
      layers: previewGrowthAnalysis.layers.map(({ newMembers: _omit, ...rest }) => rest),
      summary: {
        ...previewGrowthAnalysis.summary,
        growth: undefined,
        firstSeven,
        beyondSeven,
      },
    };
  }, []);

  const sortDirectionLabels: readonly [string, string] = sortBy === "TEAM_AMOUNT_USDT" || sortBy === "RECENT_TEAM_AMOUNT_USDT"
    ? ["从高到低", "从低到高"]
    : ["从多到少", "从少到多"];

  return (
    <div className="tgp-shell" data-theme={theme}>
      <div style={{ gridColumn: 1, gridRow: "1 / span 2", minWidth: 0 }}>
        <Sidebar role="superadmin" domains={CONSOLE_NAV} collapsed={false} expanded={["C"]} servicePending={4} />
      </div>
      <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
        <TopBar role="superadmin" operator="林小雨" domains={CONSOLE_NAV} authorities={[]} servicePending={4} />
      </div>
      <main className="tgp-main">
        <div className="content-shell">
          <RdPage>
            <div className="tgp-stack">
              <PageHeader
                title={state === "unsupported" ? "团队裂变第四期 · 近期新增" : "团队裂变第四期 · 近 7 / 30 天新增"}
                summary="开发预览样张 · 复用真代码组件与 fixtures.ts，未修改生产 B316 能力门"
                actions={
                  <div className="tgp-bar-actions" data-hd-ignore="">
                    <Segments<PreviewState>
                      label="预览状态"
                      value={state}
                      onChange={switchState}
                      items={[
                        { value: "peak", label: "高峰主态" },
                        { value: "compact", label: "紧凑分析" },
                        { value: "reasons", label: "边界与原因" },
                        { value: "unsupported", label: "暂未开放" },
                        { value: "partial-failed", label: "部分读与失败" },
                      ]}
                    />
                    <Segments<"light" | "dark">
                      label="主题"
                      value={theme}
                      onChange={switchTheme}
                      items={[
                        { value: "light", label: "浅色" },
                        { value: "dark", label: "深色" },
                      ]}
                    />
                  </div>
                }
              />

              {actionLog && (
                <div className="tgp-log" role="status">
                  <span>操作回显：{actionLog}</span>
                  <Button size="sm" variant="ghost" onClick={() => setActionLog("")}>清除</Button>
                </div>
              )}

              {state === "peak" && (
                <>
                  {/* 1. 三张列表：团队格第三行 + 窗口切换 + 新排序 + 三个更多列 */}
                  <Panel
                    flush
                    title="1. 列表团队格 · 窗口切换 · 新排序 · 三个更多列"
                    sub={<>C1 用户列表 / M1 我的客户 / M1 客户统计共用外观 · 带<span className="tm-hint-u">下划线</span>的新增成员可点开名单，新付费和金额只显示</>}
                    actions={
                      <>
                        <TeamWindowSwitch
                          compact
                          value={teamWindow}
                          onChange={(next) => {
                            setTeamWindow(next);
                            setActionLog(`窗口切换 → ${teamWindowLabel(next)}`);
                          }}
                        />
                        <TeamSortControls
                          sort={sortBy}
                          direction={sortDir}
                          sorts={ALL_PREVIEW_SORTS}
                          directionLabels={sortDirectionLabels}
                          label="预览列表排序"
                          onSortChange={(next) => {
                            setSortBy(next);
                            setActionLog(`排序切换 → ${next}`);
                          }}
                          onDirectionToggle={() => setSortDir((d) => (d === "DESC" ? "ASC" : "DESC"))}
                        />
                        <ColumnPicker
                          columns={supportedColumns}
                          title="显示更多列"
                          sub="列名随窗口切换；金额固定 USDT。"
                          groupHints={{ 团队: "只显示，不能点" }}
                          showLockedAsNote
                        />
                      </>
                    }
                  >
                    <Table label="第四期列表团队格样张" density="compact">
                      <thead>
                        <Tr>
                          <Th sticky="start">用户 · 场景</Th>
                          <Th className="tgp-col-team">
                            <TeamTh
                              main="团队"
                              sortMark={
                                sortBy !== "DEFAULT" && (
                                  sortBy === "TEAM_COUNT"
                                  || sortBy === "TEAM_PAID_COUNT"
                                  || sortBy === "RECENT_TEAM_COUNT"
                                  || sortBy === "RECENT_TEAM_PAID_COUNT"
                                  || (sortBy === "RECENT_TEAM_AMOUNT_USDT" && !supportedColumns.isVisible("recentTeamAmount"))
                                ) ? <TeamSortMark sort={sortBy} direction={sortDir} directionLabels={sortDirectionLabels} /> : undefined
                              }
                              sub="统计截至 14:35"
                            />
                          </Th>
                          {supportedColumns.isVisible("recentTeamAmount") && (
                            <Th align="right" className="tgp-col-num">
                              <TeamTh
                                align="right"
                                main={`${winLabel} 新增订单额`}
                                sortMark={sortBy === "RECENT_TEAM_AMOUNT_USDT" ? <TeamSortMark sort="RECENT_TEAM_AMOUNT_USDT" direction={sortDir} directionLabels={["从高到低", "从低到高"]} compact /> : undefined}
                                sub="全部层 · USDT"
                              />
                            </Th>
                          )}
                          {supportedColumns.isVisible("recentDirectAmount") && (
                            <Th align="right" className="tgp-col-num">
                              <TeamTh align="right" main={`${winLabel} 直接新增订单额`} sub="第 1 层 · USDT" />
                            </Th>
                          )}
                          {supportedColumns.isVisible("recentDirectPaidCount") && (
                            <Th align="right" className="tgp-col-num">
                              <TeamTh align="right" main={`${winLabel} 直接新付费人数`} sub="第 1 层" />
                            </Th>
                          )}
                        </Tr>
                      </thead>
                      <tbody>
                        {PEAK_TABLE_ROWS.map((item) => (
                          <Tr key={item.id}>
                            <Td sticky="start">
                              <span className="tgp-scenario">
                                <strong>{item.name} · <span className="tm-mono">{item.userNo}</span></strong>
                                <span>{item.note}</span>
                              </span>
                            </Td>
                            <Td className="tgp-col-team">
                              <TeamListCell
                                row={item.row}
                                canReadList
                                subjectName={item.name}
                                triggerKey={item.userNo}
                                activeSort={sortBy}
                                teamWindow={teamWindow}
                                showGrowth
                                onOpen={(rel) => setActionLog(`打开 ${item.name} 的 ${rel} 累计名单`)}
                                onOpenRecent={(target, count) =>
                                  setActionLog(`打开 ${item.name} 的${winLabel}${target === "direct" ? "直接" : "全部"}新增成员名单（${fmtNum(count)} 人，带 registeredWithin=${teamWindow}）`)}
                              />
                            </Td>
                            {supportedColumns.isVisible("recentTeamAmount") && (
                              <Td align="right" className="tgp-col-num">
                                <TeamRecentAmountListCell
                                  row={item.row}
                                  group="total"
                                  teamWindow={teamWindow}
                                  lead={sortBy === "RECENT_TEAM_AMOUNT_USDT"}
                                />
                              </Td>
                            )}
                            {supportedColumns.isVisible("recentDirectAmount") && (
                              <Td align="right" className="tgp-col-num">
                                <TeamRecentAmountListCell row={item.row} group="direct" teamWindow={teamWindow} />
                              </Td>
                            )}
                            {supportedColumns.isVisible("recentDirectPaidCount") && (
                              <Td align="right" className="tgp-col-num">
                                <TeamRecentDirectPaidListCell row={item.row} teamWindow={teamWindow} />
                              </Td>
                            )}
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  </Panel>

                  {/* 2. 名单抽屉 / 用户详情团队名单：近期汇总 + 注册日期筛选 + 成员行（含受限成员） */}
                  <Panel
                    title="2. 名单抽屉 / 用户详情团队名单 · 近期汇总、注册日期筛选与成员行"
                    sub="标题区汇总下加近期新增（带窗口切换与弱化直接组）；更多筛选含「注册日期在近 7 / 30 天」；成员行第三行不可点，受限成员只写人数"
                  >
                    <div className="tgp-drawer-sim">
                      <div className="tm-sum" aria-label="团队汇总">
                        <div className="tm-sum-it">
                          <span className="tm-sum-k">团队</span>
                          <span className="tm-sum-v">{fmtNum(peakRootStats.total.count.value ?? 0)}<small>人</small></span>
                        </div>
                        <div className="tm-sum-it">
                          <span className="tm-sum-k">付费</span>
                          <span className="tm-sum-v">{fmtNum(peakRootStats.total.paidCount.value ?? 0)}<small>人</small></span>
                        </div>
                        <div className="tm-sum-it">
                          <span className="tm-sum-k">订单额</span>
                          <span className="tm-sum-v">
                            <TeamAmountText raw={peakRootStats.total.amountUsdt.value ?? "0"} lead />
                            <small>USDT</small>
                          </span>
                        </div>
                        <div className="tm-sum-it" data-last="">
                          <span className="tm-sum-k">最深</span>
                          <span className="tm-sum-v"><small className="tm-sum-pre">第</small>{fmtNum(peakRootStats.maxDepth.value ?? 0)}<small>层</small></span>
                        </div>
                        <div className="tm-sum-asof">
                          <span className="tm-sum-a1"><Clock3 size={13} strokeWidth={1.9} aria-hidden />统计截至 14:35</span>
                          <span className="tm-sum-a2">按当前邀请关系统计，和奖励结算记录不一定一致</span>
                        </div>
                      </div>

                      <TeamGrowthSummaryStrip
                        growth={peakRootGrowth}
                        teamWindow={teamWindow}
                        onWindowChange={setTeamWindow}
                        subjectLabel="陈海峰"
                        onOpenTotal={(count) => {
                          setDrawerTab("ALL");
                          setRegisteredWithin(teamWindow);
                          setDraftRegisteredWithin(teamWindow);
                          setRegFromRecent(true);
                          setActionLog(`名单切到「全部」+ 注册日期在${winLabel}（${fmtNum(count)} 人）`);
                        }}
                        onOpenDirect={(count) => {
                          setDrawerTab("DIRECT");
                          setRegisteredWithin(teamWindow);
                          setDraftRegisteredWithin(teamWindow);
                          setRegFromRecent(true);
                          setActionLog(`名单切到「直接邀请」+ 注册日期在${winLabel}（${fmtNum(count)} 人）`);
                        }}
                      />

                      <div className="tm-row-a">
                        <PageTabs
                          label="邀请关系"
                          value={drawerTab}
                          onChange={setDrawerTab}
                          items={[
                            { value: "DIRECT", label: "直接邀请" },
                            { value: "INDIRECT", label: "间接邀请" },
                            { value: "ALL", label: "全部" },
                          ]}
                        />
                      </div>

                      <div className="tm-fbar-host">
                        <div className="tm-fbar">
                          <div className="tm-fbar-main">
                            <span className="tm-flab">付费情况</span>
                            <Segments
                              label="付费情况"
                              value="ALL"
                              onChange={() => {}}
                              items={[
                                { value: "ALL", label: "全部" },
                                { value: "PAID", label: "已付费" },
                                { value: "UNPAID", label: "未付费" },
                              ]}
                            />
                            <div className="tm-search-wrap">
                              <Search size={14} className="tm-search-ico" aria-hidden />
                              <input type="search" className="tm-search-input" aria-label="搜索成员" placeholder="编码、昵称或手机号" readOnly />
                            </div>
                          </div>
                          <div className="tm-fbar-tail">
                            <Popover.Root open={moreOpen} onOpenChange={setMoreOpen}>
                              <Popover.Trigger asChild>
                                <Button icon={<Filter size={13} aria-hidden />} aria-expanded={moreOpen}>
                                  更多筛选
                                  {registeredWithin && <span className="tm-filter-cnt">1</span>}
                                </Button>
                              </Popover.Trigger>
                              <Popover.Portal>
                                <Popover.Content className="rd-pop tm-filter-pop" align="start" sideOffset={6} collisionPadding={12}>
                                  <h3>更多筛选</h3>
                                  <p className="tm-filter-pop-sub">和上面的付费情况、关键字一起生效。</p>
                                  <div className="tm-filter-pop-field">
                                    <label htmlFor="tgp-reg-within" title={TEAM_WINDOW_ZONE_NOTE}>注册日期</label>
                                    <Select
                                      id="tgp-reg-within"
                                      aria-label="注册日期"
                                      value={draftRegisteredWithin ?? ""}
                                      onChange={(v) => setDraftRegisteredWithin(v === "7d" || v === "30d" ? v : undefined)}
                                      options={[
                                        { value: "", label: "全部注册日期" },
                                        { value: "7d", label: "近 7 天" },
                                        { value: "30d", label: "近 30 天" },
                                      ]}
                                    />
                                  </div>
                                  <div className="tm-filter-pop-foot">
                                    <Button variant="ghost" size="sm" disabled={!draftRegisteredWithin} onClick={() => setDraftRegisteredWithin(undefined)}>
                                      清除筛选
                                    </Button>
                                    <div className="tm-filter-pop-actions">
                                      <Button size="sm" onClick={() => { setDraftRegisteredWithin(registeredWithin); setMoreOpen(false); }}>取消</Button>
                                      <Button variant="primary" size="sm" onClick={() => { setRegisteredWithin(draftRegisteredWithin); setRegFromRecent(false); setMoreOpen(false); }}>应用</Button>
                                    </div>
                                  </div>
                                </Popover.Content>
                              </Popover.Portal>
                            </Popover.Root>
                            <Button
                              variant="ghost"
                              disabled={!registeredWithin}
                              onClick={() => { setRegisteredWithin(undefined); setDraftRegisteredWithin(undefined); setRegFromRecent(false); }}
                            >
                              清除筛选
                            </Button>
                            <span className="tm-fbar-sort">
                              <TeamSortControls
                                sort={sortBy}
                                direction={sortDir}
                                sorts={ALL_PREVIEW_SORTS}
                                label="成员表排序"
                                onSortChange={setSortBy}
                                onDirectionToggle={() => setSortDir((d) => (d === "DESC" ? "ASC" : "DESC"))}
                              />
                            </span>
                          </div>
                        </div>
                      </div>

                      {registeredWithin && (
                        <div className="tm-chips">
                          <span>已应用</span>
                          <span className={regFromRecent ? "rd-chip tm-chip-vio" : "rd-chip"}>
                            注册日期在近 {registeredWithin === "7d" ? 7 : 30} 天
                            <button
                              type="button"
                              className="rd-chip-x"
                              aria-label={`移除条件 注册日期在近 ${registeredWithin === "7d" ? 7 : 30} 天`}
                              onClick={() => { setRegisteredWithin(undefined); setDraftRegisteredWithin(undefined); setRegFromRecent(false); }}
                            >
                              <X size={12} aria-hidden />
                            </button>
                          </span>
                        </div>
                      )}

                      <Table label="成员行团队合计第三行样张" density="compact" className="inv-list-table">
                        <thead>
                          <Tr>
                            <Th sticky="start">成员</Th>
                            <Th>层级</Th>
                            <Th align="right" className="tm-col-num">
                              <TeamTh main="团队合计" align="right" sub="付费 / 共 · 订单额 USDT · 近期新增" />
                            </Th>
                            <Th>注册日期</Th>
                          </Tr>
                        </thead>
                        <tbody>
                          <Tr>
                            <Td sticky="start">
                              <span className="tgp-scenario">
                                <strong>林嘉怡 · <span className="tm-mono">U00002122</span></strong>
                                <span>可读成员（老成员首付，成员行不可点）</span>
                              </span>
                            </Td>
                            <Td>第 1 层</Td>
                            <Td align="right" className="tm-col-num">
                              <TeamMemberGroupCell
                                group={teamStatsView(previewGrowthRows.oldFirstPayment.teamStats).total}
                                teamStatus="READY"
                                navigable
                                align="right"
                                teamWindow={teamWindow}
                                growth={teamGrowthView(previewGrowthRows.oldFirstPayment, teamWindow)}
                              />
                            </Td>
                            <Td>2026-12-15</Td>
                          </Tr>
                          <Tr>
                            <Td sticky="start">
                              <span className="tgp-scenario">
                                <strong>{previewRestrictedMember.nickname} · <span className="tm-mono">{previewRestrictedMember.userNo}</span></strong>
                                <span>受限成员（navigable=false · 只写近期新增人数，不写新付费与金额）</span>
                              </span>
                            </Td>
                            <Td>第 {previewRestrictedMember.layer} 层</Td>
                            <Td align="right" className="tm-col-num">
                              <TeamMemberGroupCell
                                group={restrictedStats.total}
                                teamStatus="READY"
                                navigable={false}
                                align="right"
                                teamWindow={teamWindow}
                                growth={restrictedGrowth}
                              />
                            </Td>
                            <Td>2026-12-15</Td>
                          </Tr>
                        </tbody>
                      </Table>
                    </div>
                  </Panel>

                  {/* 3. 团队分析页：近期新增汇总格 + 逐层新增列 */}
                  <div className="tgp-sec-hd">
                    <h2>3. 团队分析页 · 「近期新增」汇总格与逐层新增列</h2>
                    <span>9 层样本 · 每层新增人数可点，第 1–7 层小计与第 8 层及以后小计不可点</span>
                  </div>
                  <TeamAnalysisOverview
                    data={previewGrowthAnalysis}
                    selectedLayer={selectedLayer}
                    showGrowth
                    teamWindow={teamWindow}
                    growth={teamGrowthSummaryView(previewGrowthAnalysis.summary.growth, teamWindow)}
                    onTeamWindowChange={setTeamWindow}
                    onShowAll={() => {
                      setSelectedLayer(null);
                      setActionLog("分析页点击团队总人数 → 成员表全部");
                    }}
                    onShowRecentMembers={(target, count) => {
                      setSelectedLayer(null);
                      setActionLog(`分析页点击近期新增（${target === "direct" ? "直接" : "合计"}，${fmtNum(count)} 人）→ 成员表带 registeredWithin=${teamWindow}`);
                    }}
                    onPickLayer={(layer) => {
                      setSelectedLayer(layer);
                      setActionLog(`分析页点击第 ${layer} 层累计人数`);
                    }}
                    onPickLayerRecent={(layer, count) => {
                      setSelectedLayer(layer);
                      setActionLog(`分析页点击第 ${layer} 层${winLabel}新增（+${fmtNum(count)}）→ 成员表第 ${layer} 层 + registeredWithin=${teamWindow}`);
                    }}
                  />
                </>
              )}

              {state === "compact" && (
                <>
                  <div className="tgp-sec-hd">
                    <h2>团队分析页 · 紧凑版面（≤7 层）</h2>
                    <span>5 层样本 · 汇总四格横排，「近期新增」格占满一行，逐层表含每层新增列且无小计行</span>
                  </div>
                  <TeamAnalysisOverview
                    data={COMPACT_GROWTH_ANALYSIS}
                    selectedLayer={selectedLayer}
                    showGrowth
                    teamWindow={teamWindow}
                    growth={teamGrowthSummaryView(COMPACT_GROWTH_ANALYSIS.summary.growth, teamWindow)}
                    onTeamWindowChange={setTeamWindow}
                    onShowAll={() => {
                      setSelectedLayer(null);
                      setActionLog("紧凑分析页点击团队总人数 → 成员表全部");
                    }}
                    onShowRecentMembers={(target, count) => {
                      setSelectedLayer(null);
                      setActionLog(`紧凑分析页点击近期新增（${target === "direct" ? "直接" : "合计"}，${fmtNum(count)} 人）→ 成员表带 registeredWithin=${teamWindow}`);
                    }}
                    onPickLayer={(layer) => {
                      setSelectedLayer(layer);
                      setActionLog(`紧凑分析页点击第 ${layer} 层累计人数`);
                    }}
                    onPickLayerRecent={(layer, count) => {
                      setSelectedLayer(layer);
                      setActionLog(`紧凑分析页点击第 ${layer} 层${winLabel}新增（+${fmtNum(count)}）→ 成员表第 ${layer} 层 + registeredWithin=${teamWindow}`);
                    }}
                  />
                </>
              )}

              {state === "reasons" && (
                <>
                  <Panel
                    flush
                    title="三个数各自判 · 全零、老成员首付、复购、部分退款、全部「—」原因与待统计"
                    sub="悬停或键盘 Tab / Enter 聚焦任一虚线下划线「—」，均显示交接层中文原因（TEAM_GROWTH_REASONS）；切 7 天 / 30 天可验证两窗独立判定"
                    actions={
                      <TeamWindowSwitch compact value={teamWindow} onChange={setTeamWindow} />
                    }
                  >
                    <Table label="第四期边界与原因全量样张" density="compact">
                      <thead>
                        <Tr>
                          <Th sticky="start">场景样本</Th>
                          <Th className="tgp-col-team"><TeamTh main="团队（含第三行）" sub={winLabel} /></Th>
                          <Th align="right" className="tgp-col-num"><TeamTh align="right" main={`${winLabel} 新增订单额`} sub="全部层 · USDT" /></Th>
                          <Th align="right" className="tgp-col-num"><TeamTh align="right" main={`${winLabel} 直接新增订单额`} sub="第 1 层 · USDT" /></Th>
                          <Th align="right" className="tgp-col-num"><TeamTh align="right" main={`${winLabel} 直接新付费人数`} sub="第 1 层" /></Th>
                        </Tr>
                      </thead>
                      <tbody>
                        {REASON_TABLE_ROWS.map((item) => (
                          <Tr key={item.id}>
                            <Td sticky="start">
                              <span className="tgp-scenario">
                                <strong>{item.name}</strong>
                                <span>{item.note}</span>
                              </span>
                            </Td>
                            <Td className="tgp-col-team">
                              <TeamListCell
                                row={item.row}
                                canReadList
                                subjectName={item.name}
                                teamWindow={teamWindow}
                                showGrowth
                              />
                            </Td>
                            <Td align="right" className="tgp-col-num">
                              <TeamRecentAmountListCell row={item.row} group="total" teamWindow={teamWindow} />
                            </Td>
                            <Td align="right" className="tgp-col-num">
                              <TeamRecentAmountListCell row={item.row} group="direct" teamWindow={teamWindow} />
                            </Td>
                            <Td align="right" className="tgp-col-num">
                              <TeamRecentDirectPaidListCell row={item.row} teamWindow={teamWindow} />
                            </Td>
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  </Panel>

                  <div className="tgp-split-grid">
                    <Panel title="近期汇总条 · 全零与「—」原因态" sub="只有三项确切为 0 才写「无新增」，其余逐项独立带原因">
                      <div className="tgp-strip-stack">
                        <div>
                          <div className="tgp-subcap">全零（noGrowth=true）</div>
                          <TeamGrowthSummaryStrip growth={zeroSummaryGrowth} teamWindow={teamWindow} onWindowChange={setTeamWindow} />
                        </div>
                        <div>
                          <div className="tgp-subcap">注册时间未知（仅新增成员「—」，新付费与金额照常）</div>
                          <TeamGrowthSummaryStrip growth={unknownRegSummaryGrowth} teamWindow={teamWindow} onWindowChange={setTeamWindow} />
                        </div>
                        <div>
                          <div className="tgp-subcap">只有待确认单（新付费与金额各自带原因）</div>
                          <TeamGrowthSummaryStrip growth={onlyPendingSummaryGrowth} teamWindow={teamWindow} onWindowChange={setTeamWindow} />
                        </div>
                      </div>
                    </Panel>

                    <Panel title="受限成员行（navigable=false）" sub="只写近期新增人数，不写新付费与金额，也不从付款推断无新增">
                      <Table label="受限成员样张" density="compact" className="inv-list-table">
                        <thead>
                          <Tr>
                            <Th sticky="start">成员</Th>
                            <Th align="right" className="tm-col-num"><TeamTh main="团队合计" align="right" sub="受限成员只写人数" /></Th>
                          </Tr>
                        </thead>
                        <tbody>
                          <Tr>
                            <Td sticky="start">
                              <span className="tgp-scenario">
                                <strong>{previewRestrictedMember.nickname} · <span className="tm-mono">{previewRestrictedMember.userNo}</span></strong>
                                <span>范围外成员 · 第 {previewRestrictedMember.layer} 层</span>
                              </span>
                            </Td>
                            <Td align="right" className="tm-col-num">
                              <TeamMemberGroupCell
                                group={restrictedStats.total}
                                teamStatus="READY"
                                navigable={false}
                                align="right"
                                teamWindow={teamWindow}
                                growth={restrictedGrowth}
                              />
                            </Td>
                          </Tr>
                        </tbody>
                      </Table>
                    </Panel>
                  </div>
                </>
              )}

              {state === "unsupported" && (
                <>
                  <Panel
                    title="1. 列表与选列 · 未开放态"
                    sub={<>带<span className="tm-hint-u">下划线</span>的人数可点开名单，其余团队数和金额只显示 · {TEAM_GROWTH_UNSUPPORTED_TABLE_NOTE}</>}
                    actions={
                      <>
                        <TeamSortControls
                          sort="DEFAULT"
                          direction="ASC"
                          growthEnabled={false}
                          label="二期排序（不含近期排序）"
                          onSortChange={() => {}}
                          onDirectionToggle={() => {}}
                        />
                        <ColumnPicker
                          columns={unsupportedColumns}
                          title="显示更多列"
                          sub="按账号记住你的选择。"
                          groupHints={{ 团队: "只显示，不能点" }}
                          showLockedAsNote
                        />
                      </>
                    }
                  >
                    <div className="tgp-strip-stack">
                      <div className="tgp-picker-grid">
                        <div className="tgp-picker-card" aria-label="选列面板未开放示例">
                          <h3 className="rd-col-title">显示更多列（展开示意）</h3>
                          <p className="rd-col-sub">按账号记住你的选择；未开放列不可勾选。</p>
                          <div className="rd-col-group">
                            <div className="rd-col-group-hd">
                              <span>团队</span>
                              <span className="rd-col-group-hint">只显示，不能点</span>
                            </div>
                            {unsupportedColumns.all.filter((c) => c.group === "团队").map((col) => (
                              <label
                                key={col.key}
                                className="rd-col-option"
                                data-unavailable={col.unavailable ? "" : undefined}
                              >
                                <input type="checkbox" checked={false} disabled={Boolean(col.unavailable)} readOnly />
                                <span className="rd-col-option-label">{col.label}</span>
                                {col.unavailable && <span className="rd-col-soon">{typeof col.unavailable === "string" ? col.unavailable : "暂未开放"}</span>}
                              </label>
                            ))}
                          </div>
                        </div>

                        <div className="tgp-strip-stack">
                          <div>
                            <div className="tgp-subcap">名单抽屉 / 用户详情 · 汇总行说一次，成员行不画第三行</div>
                            <TeamGrowthSummaryStrip growth={unsupportedGrowth} teamWindow="7d" />
                          </div>
                          <Table label="未开放态成员行样张" density="compact" className="inv-list-table">
                            <thead>
                              <Tr>
                                <Th sticky="start">成员</Th>
                                <Th align="right" className="tm-col-num"><TeamTh main="团队合计" align="right" sub="付费 / 共 · 订单额 USDT" /></Th>
                              </Tr>
                            </thead>
                            <tbody>
                              <Tr>
                                <Td sticky="start">
                                  <span className="tgp-scenario">
                                    <strong>陈海峰 · <span className="tm-mono">U00002120</span></strong>
                                    <span>成员行团队合计不画第三行</span>
                                  </span>
                                </Td>
                                <Td align="right" className="tm-col-num">
                                  <TeamMemberGroupCell
                                    group={peakRootStats.total}
                                    teamStatus="READY"
                                    navigable
                                    align="right"
                                    teamWindow="7d"
                                    growth={teamGrowthView(previewGrowthRows.unsupported, "7d")}
                                  />
                                </Td>
                              </Tr>
                            </tbody>
                          </Table>
                        </div>
                      </div>

                      <div>
                        <div className="tgp-subcap">列表团队格不画第三行（上方说明只写一次，不逐行重复）</div>
                        <Table label="未开放态列表样张" density="compact">
                          <thead>
                            <Tr>
                              <Th sticky="start">用户</Th>
                              <Th className="tgp-col-team"><TeamTh main="团队" sub="统计截至 14:35" /></Th>
                            </Tr>
                          </thead>
                          <tbody>
                            <Tr>
                              <Td sticky="start">
                                <span className="tgp-scenario">
                                  <strong>陈海峰 · <span className="tm-mono">U00002120</span></strong>
                                  <span>累计团队照常显示</span>
                                </span>
                              </Td>
                              <Td className="tgp-col-team">
                                <TeamListCell
                                  row={previewGrowthRows.unsupported}
                                  canReadList
                                  subjectName="陈海峰"
                                  showGrowth
                                />
                              </Td>
                            </Tr>
                            <Tr>
                              <Td sticky="start">
                                <span className="tgp-scenario">
                                  <strong>林嘉怡 · <span className="tm-mono">U00002122</span></strong>
                                  <span>多行均不重复提示</span>
                                </span>
                              </Td>
                              <Td className="tgp-col-team">
                                <TeamListCell
                                  row={previewGrowthRows.unsupported}
                                  canReadList
                                  subjectName="林嘉怡"
                                  showGrowth
                                />
                              </Td>
                            </Tr>
                          </tbody>
                        </Table>
                      </div>
                    </div>
                  </Panel>

                  <div className="tgp-sec-hd">
                    <h2>2. 团队分析页 · 未开放态</h2>
                    <span>仅「近期新增」汇总格说一次，分层表不出近期新增列</span>
                  </div>
                  <TeamAnalysisOverview
                    data={unsupportedAnalysis}
                    showGrowth
                    teamWindow="7d"
                    growth={unsupportedGrowth}
                  />
                </>
              )}

              {state === "partial-failed" && (
                <>
                  <Panel
                    title="部分读（PARTIAL）· 从近期新增点进名单时保留原汇总数，并显示「已读到 n 人」"
                    sub="成员在发布后被删除等原因只读到一部分时，不补齐、不改汇总原数；含 0 人时复用 pagerRangeLabel"
                  >
                    <div className="tgp-drawer-sim">
                      <TeamGrowthSummaryStrip
                        growth={peakRootGrowth}
                        teamWindow="7d"
                        onWindowChange={setTeamWindow}
                        subjectLabel="陈海峰"
                      />
                      <div className="tm-chips">
                        <span>已应用</span>
                        <span className="rd-chip tm-chip-vio">
                          注册日期在近 7 天
                          <button type="button" className="rd-chip-x" aria-label="移除条件 注册日期在近 7 天" onClick={() => {}}>
                            <X size={12} aria-hidden />
                          </button>
                        </span>
                      </div>
                      <Notice tone="warn" action={<Button size="sm" icon={<RefreshCw size={13} aria-hidden />} onClick={() => setActionLog("重试读取部分名单")}>重试</Button>}>
                        <b>名单只读到一部分（已读到 4 人）。</b>其余成员这次没读出来，只能翻已读到的部分；上方团队汇总来自完整统计，照常。
                      </Notice>
                      <div className="tm-embed-pager">
                        <Pager
                          label="邀请名单"
                          sizeLabel="邀请名单"
                          total={4}
                          page={1}
                          pageSize={20}
                          sizes={[20, 50, 100]}
                          hideTotal
                          rangeLabel="已读到 4 人"
                          canNext={false}
                          onPage={() => {}}
                          onPageSize={() => {}}
                        />
                      </div>

                      <div className="tgp-subcap">部分读 0 人（不与「没有符合筛选的成员」混用）</div>
                      <div className="tm-state-box" role="status" style={{ padding: "28px 20px", background: "var(--rd-surface-subtle)", borderRadius: "var(--rd-r-tile)" }}>
                        <div className="tm-state-title">
                          <Info size={16} strokeWidth={1.9} aria-hidden />
                          已读到 0 人
                        </div>
                        <p className="tm-state-detail">名单只读到一部分（已读到 0 人），不能确认没有成员；可稍后重试。</p>
                        <div className="tm-state-actions">
                          <Button size="sm" icon={<RefreshCw size={13} aria-hidden />} onClick={() => setActionLog("重试读取 0 人部分名单")}>重试</Button>
                        </div>
                      </div>
                    </div>
                  </Panel>

                  <Panel
                    title="读取失败态（previewGrowthFailure）· 按现有失败写法，绝不与「暂未开放」混淆"
                    sub="后端声明支持但缺字段、403 或 5xx 时进入读取失败边界"
                  >
                    <div className="tgp-strip-stack">
                      <BlockState
                        state="error"
                        title="团队近期新增加载失败"
                        detail={previewGrowthFailure.error}
                        onRetry={() => setActionLog("点击失败卡片「重试」")}
                      />
                      <div>
                        <div className="tgp-subcap">行内汇总条 · failed 态</div>
                        <TeamGrowthSummaryStrip growth={failedGrowth} teamWindow="7d" />
                      </div>
                    </div>
                  </Panel>

                  <div className="tgp-sec-hd">
                    <h2>团队分析页 · 近期新增读取失败态</h2>
                  </div>
                  <TeamAnalysisOverview
                    data={unsupportedAnalysis}
                    showGrowth
                    teamWindow="7d"
                    growth={failedGrowth}
                  />
                </>
              )}
            </div>
          </RdPage>
        </div>
      </main>
    </div>
  );
}

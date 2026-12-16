"use client";

/**
 * L7「客户端与下载统计」（/analytics/client-downloads）。
 * 视觉契约：proto/l7.html（用户 2026-12-08 首看通过）。
 */
import { useEffect, useState, type ReactNode } from "react";
import { AppWindow, Download, Globe, LayoutGrid, RefreshCw, Smartphone, UserPlus } from "lucide-react";
import { BlockState, Button, Explain, Input, Notice, PageHeader, Panel, Segments } from "@/app/components/rd";
import { validateL7DateRange, type L7WebsiteCoverage } from "@/lib/admin/l7-contract";
import type { PageGuideContent } from "@/lib/admin/page-guides";
import { fmtNum } from "@/lib/format";
import { useReach } from "@/lib/nav/use-reach";
import type { LCtx } from "./types";
import { L7DistBar, L7LineChart, L7StackedBarChart, type L7SeriesDef } from "./l7-charts";
import { L7_EXPORT_PAGE_PATH, L7ExportNotices } from "./l7-export";
import { useL7Reads } from "./l7-read";
import { useL7Export } from "./use-l7-export";
import { L7DetailTable, L7_SLOT } from "./l7-table";
import {
  describeL7Range,
  formatInstantInZone,
  L7_GRANULARITY_LABEL,
  l7ZoneLabel,
  type L7BodyState,
  type L7ClientDownloadsData,
  type L7ClientDownloadsViewProps,
  type L7PendingExport,
} from "./l7-types";
import "./l7-client-downloads.css";

export const L7_PAGE_GUIDE: PageGuideContent = {
  purpose: "看 H5 和官网的下载点击、App 首次打开，以及各端注册，四组计数方式不同，分开查看。",
  tasks: [
    {
      title: "按日、周、月看下载和注册趋势",
      steps: [
        "在查询条点「按日」「按周」「按月」立即切换粒度",
        "需要改区间时填开始和结束日期再点「应用」，最晚选到今天、最长 366 天",
        "点卡片右上或指标旁的问号查看各组开始统计日期与口径",
      ],
    },
    {
      title: "核对逐日或逐期明细",
      steps: [
        "在下方明细表里看每个时段各端数字，最新时段排在最上",
        "带斜纹的「—」表示开始统计前，灰色的「0」表示覆盖后当天没有事件",
        "翻页和改每页条数直接在已读行里切片，不重新请求",
      ],
    },
    {
      title: "导出客户端与下载汇总",
      steps: [
        "有导出权限时点右上角「导出」，核对粒度和日期范围",
        "填写操作理由并提交，文件按提交时的数据生成（含整段范围，不受分页影响）",
        "提交成功后按提示到「数据导出与监管报告」下载 CSV",
      ],
    },
  ],
  terms: [
    { name: "H5 下载点击（按人数）", text: "同一用户同一业务日点同一目标只算 1 人，不含机器人和沙盒用户；按周/月合计时是每天的人数相加。" },
    { name: "官网下载点击（按次数）", text: "读官网后台统计，只数官网首页、页尾和导航栏下载按钮，独立下载页、扫码、复制链接不计；当天最多晚 1 小时。" },
    { name: "App 首次打开（按台数）", text: "新安装 App 首次打开按后台收到日计 1 次，升级不计，删除重装会再计；匿名上报，不排除沙盒，已包含官网下载用户。" },
    { name: "注册（按人数）", text: "不含沙盒、已删除和机器人账号，合计与今日概览「新注册」一致。" },
  ],
  more: "页面编号 L7；路径 /analytics/client-downloads；查看需 bi_l7_read，导出需 bi_l7_write。打开页面、切换粒度或日期、点「刷新」时重新读取，不自动刷新。官网局部失败时仅官网组显示失败和重试，其余三组与明细照常显示，仍可导出其余列的 CSV。",
};

const H5_SERIES: readonly L7SeriesDef[] = [
  { key: "ios", label: "iOS", color: L7_SLOT.ios, unit: "人" },
  { key: "android", label: "Android", color: L7_SLOT.android, unit: "人" },
  { key: "official", label: "去官网", color: L7_SLOT.official, unit: "人" },
];

const WEB_SERIES: readonly L7SeriesDef[] = [
  { key: "ios", label: "iOS", color: L7_SLOT.ios, unit: "次" },
  { key: "android", label: "Android", color: L7_SLOT.android, unit: "次" },
  { key: "webApp", label: "Web App", color: L7_SLOT.webApp, unit: "次" },
];

const FO_SERIES: readonly L7SeriesDef[] = [
  { key: "ios", label: "iOS", color: L7_SLOT.ios, unit: "台" },
  { key: "android", label: "Android", color: L7_SLOT.android, unit: "台" },
];

// DP-64 / ST-73：注册构成条和趋势叠柱只分 iOS、Android、H5 和「其他」（App 系统未知 + 来源未知）
const REG_STACK_SERIES: readonly [L7SeriesDef, L7SeriesDef, L7SeriesDef, L7SeriesDef] = [
  { key: "ios", label: "iOS", color: L7_SLOT.ios, unit: "人" },
  { key: "android", label: "Android", color: L7_SLOT.android, unit: "人" },
  { key: "h5", label: "H5", color: L7_SLOT.h5, unit: "人" },
  { key: "other", label: "其他", color: L7_SLOT.appUnknown, unit: "人" },
];

function KvItem({
  label,
  color,
  value,
  unit,
  isTotal,
}: {
  label: string;
  color?: string;
  value: number | null;
  unit: string;
  isTotal?: boolean;
}) {
  const preStart = value === null;
  const zero = value === 0;
  return (
    <div className={isTotal ? "l7-kv l7-kv-tot" : "l7-kv"}>
      <span className="l7-kv-k">
        {color && <i className="l7-sw" style={{ background: color }} aria-hidden />}
        {label}
      </span>
      <span
        className={preStart || zero ? "l7-kv-v l7-kv-zero" : "l7-kv-v"}
        aria-label={preStart ? `${label} 开始统计前` : undefined}
      >
        <b>{preStart ? "—" : fmtNum(value)}</b>
        {!preStart && <em>{unit}</em>}
      </span>
    </div>
  );
}

function CardHead({
  id,
  icon,
  title,
  unitPill,
  explain,
  rightHint,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  unitPill: string;
  explain?: ReactNode;
  rightHint?: ReactNode;
}) {
  return (
    <div className="l7-gc-hd">
      <div className="l7-gc-hd-l">
        <span className="l7-gi" aria-hidden>{icon}</span>
        <h2 id={id}>{title}</h2>
        <span className="l7-upill">{unitPill}</span>
        {explain}
      </div>
      {rightHint && <span className="l7-hint">{rightHint}</span>}
    </div>
  );
}

function exportDisabledReason(
  body: L7BodyState,
  refreshing: boolean | undefined,
  pendingExport: L7PendingExport | null | undefined,
): string | undefined {
  if (pendingExport) return "上一次导出结果未知，请先到页面上方查询原操作";
  if (body.kind === "loading") return "正在加载，稍候即可导出";
  if (body.kind === "error") return "客户端与下载统计没加载出来，暂时不能导出";
  if (refreshing) return "正在刷新，稍候即可导出";
  if (body.refreshFailed) return "刷新失败，数据可能不是最新的，暂时不能导出";
  return undefined;
}

function L7CardsGrid({
  data,
  websiteCoverage,
  today,
  refreshing,
  onRetry,
}: {
  data: L7ClientDownloadsData;
  websiteCoverage: L7WebsiteCoverage;
  today: string;
  refreshing?: boolean;
  onRetry: () => void;
}) {
  const { totals, rows, since, website, granularity, asOf, timezone, to } = data;
  const asOfClock = formatInstantInZone(asOf, timezone)?.clock ?? null;
  // 官网组「截至」单独使用 website.coveredUntil，不用页头 asOf
  const webCoveredClock = formatInstantInZone(website.coveredUntil, timezone)?.clock ?? null;
  // 只有官网数据没覆盖到所选范围的截止（页头 asOf 与结束日次日零点中较早的那个）时才单独写官网「截至」
  const webCoveredDate = formatInstantInZone(website.coveredUntil, timezone)?.date ?? null;
  const webCoveredPartial = !!website.coveredUntil && !!webCoveredDate && webCoveredDate <= to
    && Date.parse(website.coveredUntil) < Date.parse(asOf);

  const h5Values = rows.map((r) => (r.h5Clicks ? [r.h5Clicks.ios, r.h5Clicks.android, r.h5Clicks.official] : null));
  const webValues = rows.map((r) =>
    r.websiteClicks ? [r.websiteClicks.ios, r.websiteClicks.android, r.websiteClicks.webApp] : null,
  );
  const webNullReasons = rows.map((r) => websiteCoverage.rows[r.from]);
  const foValues = rows.map((r) => (r.firstOpens ? [r.firstOpens.ios, r.firstOpens.android] : null));

  const regOtherTotal = totals.registrations.appUnknown + totals.registrations.unknown;

  return (
    <div className="l7-g4">
      {/* 1. H5 下载点击 */}
      <section className="rd-panel l7-gc" aria-labelledby="l7-g-h5">
        <CardHead
          id="l7-g-h5"
          icon={<Smartphone size={15} strokeWidth={1.9} />}
          title="H5 下载点击"
          unitPill="按人数"
          explain={
            <Explain
              label="H5 下载点击怎么数"
              side="bottom"
              align="start"
              content={
                <>
                  <p>{since.h5Clicks ? `从 ${since.h5Clicks} 开始统计，之前显示「—」。` : "尚未开始统计，之前显示「—」。"}</p>
                  <p>同一用户同一天点同一个按钮只算 1 人，不含机器人和沙盒用户。</p>
                  <p>按周、按月看时，是每天的人数相加。</p>
                </>
              }
            />
          }
        />
        <div className="l7-gc-kv">
          <KvItem label="iOS" color={L7_SLOT.ios} value={totals.h5Clicks?.ios ?? null} unit="人" />
          <KvItem label="Android" color={L7_SLOT.android} value={totals.h5Clicks?.android ?? null} unit="人" />
          <KvItem label="去官网" color={L7_SLOT.official} value={totals.h5Clicks?.official ?? null} unit="人" />
        </div>
        {totals.h5Clicks && (
          <L7DistBar
            label="H5 下载点击"
            segments={[
              { key: "ios", label: "iOS", value: totals.h5Clicks.ios, color: L7_SLOT.ios },
              { key: "android", label: "Android", value: totals.h5Clicks.android, color: L7_SLOT.android },
              { key: "official", label: "去官网", value: totals.h5Clicks.official, color: L7_SLOT.official },
            ]}
            singleCategoryText={(seg) => (seg.key === "official" ? "本期 H5 下载点击全部是去官网" : `本期 H5 下载点击全部是 ${seg.label}`)}
          />
        )}
        <L7LineChart
          rows={rows}
          series={H5_SERIES}
          values={h5Values}
          granularity={granularity}
          today={today}
          sinceDate={since.h5Clicks}
          partialClock={asOfClock}
          groupName="H5 下载点击"
          ariaLabel="H5 下载点击趋势"
        />
      </section>

      {/* 2. 官网下载点击 */}
      <section className="rd-panel l7-gc" aria-labelledby="l7-g-web">
        <CardHead
          id="l7-g-web"
          icon={<Globe size={15} strokeWidth={1.9} />}
          title="官网下载点击"
          unitPill="按次数"
          explain={
            <Explain
              label="官网下载点击怎么数"
              side="bottom"
              align="start"
              content={
                <>
                  <p>{since.websiteClicks ? `从 ${since.websiteClicks} 开始统计，之前显示「—」。` : "尚未开始统计，之前显示「—」。"}</p>
                  <p>按点击次数，官网不记访客身份。</p>
                  <p>只数官网首页、页尾和导航栏里的下载按钮；独立下载页里的按钮、扫码、复制链接不计。</p>
                  <p>读官网后台的统计，当天的数最多晚 1 小时。</p>
                </>
              }
            />
          }
          rightHint={websiteCoverage.totals === "counted" && webCoveredClock && webCoveredPartial ? `截至 ${webCoveredClock}` : undefined}
        />
        {websiteCoverage.totals === "unavailable" ? (
          <div className="l7-gc-fail">
            <BlockState
              state="error"
              title="官网数据读取失败"
              detail="暂时无法获取官网后台的下载点击统计，其他三组照常显示。"
              onRetry={onRetry}
              retrying={refreshing}
              retryKey="l7-website"
            />
          </div>
        ) : websiteCoverage.totals === "not-yet-synced" ? (
          <>
            <div className="l7-gc-sync">
              <span className="l7-gc-sync-main">尚未同步</span>
              <span className="l7-gc-sync-sub">
                {webCoveredClock ? `官网数据截至 ${webCoveredClock}` : "官网数据尚未同步到所选时段"}
              </span>
            </div>
            <L7LineChart
              rows={rows}
              series={WEB_SERIES}
              values={webValues}
              nullReasons={webNullReasons}
              granularity={granularity}
              today={today}
              sinceDate={since.websiteClicks}
              partialClock={webCoveredClock}
              syncGap={webCoveredPartial}
              groupName="官网下载点击"
              ariaLabel="官网下载点击趋势"
            />
          </>
        ) : (
          <>
            <div className="l7-gc-kv">
              <KvItem label="iOS" color={L7_SLOT.ios} value={totals.websiteClicks?.ios ?? null} unit="次" />
              <KvItem label="Android" color={L7_SLOT.android} value={totals.websiteClicks?.android ?? null} unit="次" />
              <KvItem label="Web App" color={L7_SLOT.webApp} value={totals.websiteClicks?.webApp ?? null} unit="次" />
            </div>
            {totals.websiteClicks && (
              <L7DistBar
                label="官网下载点击"
                segments={[
                  { key: "ios", label: "iOS", value: totals.websiteClicks.ios, color: L7_SLOT.ios },
                  { key: "android", label: "Android", value: totals.websiteClicks.android, color: L7_SLOT.android },
                  { key: "webApp", label: "Web App", value: totals.websiteClicks.webApp, color: L7_SLOT.webApp },
                ]}
                singleCategoryText={(seg) => `本期官网下载点击全部是 ${seg.label}`}
              />
            )}
            <L7LineChart
              rows={rows}
              series={WEB_SERIES}
              values={webValues}
              nullReasons={webNullReasons}
              granularity={granularity}
              today={today}
              sinceDate={since.websiteClicks}
              partialClock={webCoveredClock}
              syncGap={webCoveredPartial}
              groupName="官网下载点击"
              ariaLabel="官网下载点击趋势"
            />
          </>
        )}
      </section>

      {/* 3. App 首次打开 */}
      <section className="rd-panel l7-gc l7-gc-two" aria-labelledby="l7-g-fo">
        <CardHead
          id="l7-g-fo"
          icon={<AppWindow size={15} strokeWidth={1.9} />}
          title="App 首次打开"
          unitPill="按台数"
          explain={
            <Explain
              label="App 首次打开怎么数"
              side="bottom"
              align="start"
              content={
                <>
                  <p>
                    {since.firstOpens
                      ? `从 ${since.firstOpens} 开始统计（首次打开接口上线日）。上线前已装新版的，上线后第一次打开 App 时补报，计在补报那天。`
                      : "尚未开始统计（首次打开接口上线后开始记录）。"}
                  </p>
                  <p>新安装的 App 第一次打开计 1 次，按后台收到的日子计；老用户升级不计；删除 App 或清除数据后再打开会再计 1 次。</p>
                  <p>已包含从官网下载的人。</p>
                </>
              }
            />
          }
        />
        <div className="l7-gc-kv">
          <KvItem label="iOS" color={L7_SLOT.ios} value={totals.firstOpens?.ios ?? null} unit="台" />
          <KvItem label="Android" color={L7_SLOT.android} value={totals.firstOpens?.android ?? null} unit="台" />
        </div>
        {totals.firstOpens && (
          <L7DistBar
            label="App 首次打开"
            segments={[
              { key: "ios", label: "iOS", value: totals.firstOpens.ios, color: L7_SLOT.ios },
              { key: "android", label: "Android", value: totals.firstOpens.android, color: L7_SLOT.android },
            ]}
            singleCategoryText={(seg) => `本期 App 首次打开全部是 ${seg.label}`}
          />
        )}
        <L7LineChart
          rows={rows}
          series={FO_SERIES}
          values={foValues}
          granularity={granularity}
          today={today}
          sinceDate={since.firstOpens}
          partialClock={asOfClock}
          groupName="App 首次打开"
          ariaLabel="App 首次打开趋势"
        />
      </section>

      {/* 4. 注册 */}
      <section className="rd-panel l7-gc l7-gc-reg" aria-labelledby="l7-g-reg">
        <CardHead
          id="l7-g-reg"
          icon={<UserPlus size={15} strokeWidth={1.9} />}
          title="注册"
          unitPill="按人数"
          rightHint="合计与今日概览「新注册」一致"
        />
        <div className="l7-gc-kv l7-gc-kv-reg">
          <KvItem label="合计" value={totals.registrations.total} unit="人" isTotal />
          <KvItem label="iOS" color={L7_SLOT.ios} value={totals.registrations.ios} unit="人" />
          <KvItem label="Android" color={L7_SLOT.android} value={totals.registrations.android} unit="人" />
          <KvItem label="H5" color={L7_SLOT.h5} value={totals.registrations.h5} unit="人" />
          <KvItem label="App（系统未知）" color={L7_SLOT.appUnknown} value={totals.registrations.appUnknown} unit="人" />
          <KvItem label="来源未知" color={L7_SLOT.unknown} value={totals.registrations.unknown} unit="人" />
        </div>
        <L7DistBar
          label="注册构成"
          segments={[
            { key: "ios", label: "iOS", value: totals.registrations.ios, color: L7_SLOT.ios },
            { key: "android", label: "Android", value: totals.registrations.android, color: L7_SLOT.android },
            { key: "h5", label: "H5", value: totals.registrations.h5, color: L7_SLOT.h5 },
            { key: "other", label: "其他", value: regOtherTotal, color: L7_SLOT.appUnknown },
          ]}
          singleCategoryText={(seg) => {
            const name =
              seg.key === "other"
                ? totals.registrations.appUnknown > 0 && totals.registrations.unknown === 0
                  ? "App（系统未知）"
                  : totals.registrations.unknown > 0 && totals.registrations.appUnknown === 0
                    ? "来源未知"
                    : "其他"
                : seg.label;
            return seg.key === "other" ? `本期新注册全部是${name === "来源未知" ? "「来源未知」" : name === "其他" ? " App（系统未知）和来源未知" : ` ${name}`}` : `本期新注册都来自 ${name}`;
          }}
        />
        <L7StackedBarChart
          rows={rows}
          series={REG_STACK_SERIES}
          granularity={granularity}
          today={today}
          partialClock={asOfClock}
          ariaLabel="注册趋势"
        />
      </section>
    </div>
  );
}

/**
 * 纯展示视图：全部状态由 props 决定，读取与操作由容器接入。
 */
export function L7ClientDownloadsView(props: L7ClientDownloadsViewProps) {
  const {
    title,
    summary,
    body,
    calendarBlocked,
    granularity,
    appliedFrom,
    appliedTo,
    draftFrom,
    draftTo,
    today,
    timezone,
    dateError,
    page,
    pageSize,
    refreshing,
    canExport,
    canReachL5,
    pendingExport,
    exportReceipt,
    exportFailure,
    canReleasePending,
    checkingPending,
    retryingPending,
    onGranularityChange,
    onDraftFromChange,
    onDraftToChange,
    onApplyDate,
    onClearFilters,
    onRefresh,
    onRetry,
    onPageChange,
    onPageSizeChange,
    onOpenExport,
    onCheckPending,
    onRetryPending,
    onReleasePending,
    onDismissReceipt,
    onDismissExportFailure,
    overlays,
  } = props;

  const activeZone = body.kind === "ready" ? body.data.timezone : timezone;
  const zoneLabel = l7ZoneLabel(activeZone);
  const asOfClock = body.kind === "ready" ? formatInstantInZone(body.data.asOf, activeZone)?.clock ?? null : null;
  const rangeInfo = describeL7Range(appliedFrom, appliedTo, today, activeZone);
  const draftChanged = draftFrom !== appliedFrom || draftTo !== appliedTo;
  const draftValidationError = validateL7DateRange(draftFrom, draftTo, today);
  const [dateTouched, setDateTouched] = useState(() => Boolean(draftValidationError));
  useEffect(() => {
    if (!draftValidationError) setDateTouched(false);
  }, [draftValidationError]);
  const visibleDateError = (dateTouched ? draftValidationError : null) ?? dateError ?? null;
  const applyBusy = Boolean(calendarBlocked) || body.kind === "loading" || Boolean(refreshing);
  const isDefaultFilters = granularity === "day" && rangeInfo.isDefault30d && !draftChanged && !draftValidationError && !dateError;
  const expDisabled = exportDisabledReason(body, refreshing, pendingExport);

  return (
    <>
      <PageHeader
        pageId="L7"
        useMenuName={false}
        title={title}
        summary={summary}
        guideContent={L7_PAGE_GUIDE}
        readOnly={
          !canExport
            ? "你只能查看；导出需要「客户端与下载统计-导出」权限"
            : body.kind === "error" && !pendingExport
              ? <span className="l7-head-note">数据加载成功后才能导出</span>
              : undefined
        }
        meta={
          <span className="l7-meta">
            {asOfClock && (
              <span className="l7-asof-t">
                数据截至 <b>{asOfClock}</b>
                <Explain
                  label="数据时间说明"
                  side="bottom"
                  align="end"
                  content={
                    <>
                      <p>打开页面、切换粒度或日期、点「刷新」时重新读取，不自动刷新。</p>
                      <p>{`按${zoneLabel}切日。注册不含沙盒、已删除和机器人账号，和今日概览「新注册」一致。`}</p>
                    </>
                  }
                />
              </span>
            )}
            <Button
              size="sm"
              variant="ghost"
              icon={<RefreshCw size={14} aria-hidden />}
              loading={refreshing}
              loadingText="刷新中…"
              onClick={onRefresh}
            >
              刷新
            </Button>
          </span>
        }
        actions={
          canExport ? (
            <Button
              icon={<Download size={14} aria-hidden />}
              disabledReason={expDisabled}
              onClick={onOpenExport}
            >
              导出
            </Button>
          ) : undefined
        }
      />

      <L7ExportNotices
        pendingExport={pendingExport}
        exportReceipt={exportReceipt}
        exportFailure={exportFailure}
        canExport={canExport}
        canReachL5={canReachL5}
        canReleasePending={canReleasePending}
        checkingPending={checkingPending}
        retryingPending={retryingPending}
        onCheckPending={onCheckPending}
        onRetryPending={onRetryPending}
        onReleasePending={onReleasePending}
        onDismissReceipt={onDismissReceipt}
        onDismissExportFailure={onDismissExportFailure}
      />

      {/* 查询条：加载、失败、刷新失败时始终保留（ST-15） */}
      <div className="l7-tb-wrap">
        <div className="l7-tb">
          <div className="l7-tb-l">
            <Segments
              label="粒度"
              value={granularity}
              onChange={onGranularityChange}
              describedBy={calendarBlocked ? "l7-calendar-why" : undefined}
              items={[
                { value: "day", label: L7_GRANULARITY_LABEL.day, disabled: Boolean(calendarBlocked) },
                { value: "week", label: L7_GRANULARITY_LABEL.week, disabled: Boolean(calendarBlocked) },
                { value: "month", label: L7_GRANULARITY_LABEL.month, disabled: Boolean(calendarBlocked) },
              ]}
            />
            <div className="l7-date-field">
            <div className="l7-date-group" role="group" aria-label="日期范围" aria-describedby={calendarBlocked ? "l7-calendar-why" : undefined}>
              <Input
                type="date"
                aria-label="开始日期"
                value={draftFrom}
                readOnly={Boolean(calendarBlocked)}
                max={today}
                aria-invalid={visibleDateError ? true : undefined}
                onChange={(e) => onDraftFromChange(e.target.value)}
                onBlur={() => {
                  if (draftValidationError) setDateTouched(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    if (draftValidationError) {
                      setDateTouched(true);
                      return;
                    }
                    if (!applyBusy) onApplyDate();
                  }
                }}
              />
              <span className="l7-date-sep" aria-hidden>至</span>
              <Input
                type="date"
                aria-label="结束日期"
                value={draftTo}
                readOnly={Boolean(calendarBlocked)}
                max={today}
                aria-invalid={visibleDateError ? true : undefined}
                onChange={(e) => onDraftToChange(e.target.value)}
                onBlur={() => {
                  if (draftValidationError) setDateTouched(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    if (draftValidationError) {
                      setDateTouched(true);
                      return;
                    }
                    if (!applyBusy) onApplyDate();
                  }
                }}
              />
              <Button
                size="sm"
                variant="primary"
                disabledReason={calendarBlocked ?? draftValidationError ?? (applyBusy ? "正在加载…" : undefined)}
                onBlockedClick={() => setDateTouched(true)}
                onClick={() => {
                  if (!draftValidationError) onApplyDate();
                }}
              >
                应用
              </Button>
              {draftChanged && !draftValidationError && !dateError && <span className="l7-unapplied">条件未应用</span>}
              {/* 日历没读到时粒度、日期、应用、清除都不可用：原因写在条件旁边，悬停和聚焦哪一项都看得到（DP-42、OP-126）；加载中只给读屏。 */}
              {calendarBlocked && <span className="l7-unapplied" id="l7-calendar-why" hidden={body.kind !== "error"}>{calendarBlocked}</span>}
            </div>
            {visibleDateError && (
              <p className="l7-date-error" role="alert">
                {`${visibleDateError}。这次没有查询。`}
              </p>
            )}
            </div>
            <span className="l7-tb-cell">
            <span className="l7-range">{rangeInfo.summary}</span>
            <Button
              size="sm"
              variant="ghost"
              disabledReason={calendarBlocked ?? (isDefaultFilters ? "已经是默认条件（按日、近 30 天）" : undefined)}
              onClick={() => {
                setDateTouched(false);
                onClearFilters();
              }}
            >
              清除筛选
            </Button>
            </span>
          </div>
          <span className="l7-sep-note">
            <LayoutGrid size={14} aria-hidden />
            四组计数方式不同，分开看，不相加
          </span>
        </div>
      </div>

      {body.kind === "ready" && body.refreshFailed && (
        <Notice
          tone="warn"
          title={`以下是 ${body.refreshFailed.atClock} 的数据，刷新失败`}
          action={
            <Button size="sm" loading={refreshing} loadingText="重试中…" onClick={onRefresh}>
              重试
            </Button>
          }
        >
          {`${body.refreshFailed.reason} 刷新成功前，导出暂时不可用。`}
        </Notice>
      )}

      {body.kind === "loading" && (
        <Panel>
          <BlockState state="loading" title="正在加载…" />
        </Panel>
      )}

      {body.kind === "error" && (
        <Panel>
          <BlockState
            state="error"
            title="客户端与下载统计加载失败"
            detail={body.reason}
            onRetry={onRetry}
            retrying={refreshing}
            retryKey="l7-main"
          />
        </Panel>
      )}

      {body.kind === "ready" && (
        <>
          <L7CardsGrid
            data={body.data}
            websiteCoverage={body.websiteCoverage}
            today={today}
            refreshing={refreshing}
            onRetry={onRetry}
          />
          <L7DetailTable
            rows={body.data.rows}
            granularity={body.data.granularity}
            today={today}
            asOf={body.data.asOf}
            timezone={body.data.timezone}
            websiteCoverage={body.websiteCoverage}
            page={page}
            pageSize={pageSize}
            hidePager={Boolean(body.refreshFailed)}
            refreshing={refreshing}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
          />
        </>
      )}

      {overlays}
    </>
  );
}

export function L7ClientDownloads({ ctx, title, summary }: { ctx: LCtx; title: string; summary: string }) {
  const reach = useReach();
  const read = useL7Reads();
  const exp = useL7Export(ctx, read.body, read.refreshing, read.today);

  return (
    <L7ClientDownloadsView
      title={title || "客户端与下载统计"}
      summary={summary || "看 H5 和官网的下载点击、App 首次打开，以及各端注册。"}
      body={read.body}
      calendarBlocked={read.calendarBlocked}
      granularity={read.query.granularity}
      appliedFrom={read.query.from}
      appliedTo={read.query.to}
      draftFrom={read.draft.from}
      draftTo={read.draft.to}
      today={read.today}
      timezone={read.timezone}
      dateError={read.dateError}
      page={read.page}
      pageSize={read.pageSize}
      refreshing={read.refreshing}
      canExport={Boolean(ctx.canExport)}
      canReachL5={reach(L7_EXPORT_PAGE_PATH, "bi_l5_read")}
      pendingExport={exp.pendingExport}
      exportReceipt={exp.receipt}
      exportFailure={exp.exportFailure}
      canReleasePending={exp.canReleasePending}
      checkingPending={exp.checking}
      retryingPending={exp.retrying}
      onGranularityChange={read.changeGranularity}
      onDraftFromChange={value => read.changeDraft("from", value)}
      onDraftToChange={value => read.changeDraft("to", value)}
      onApplyDate={read.applyDate}
      onClearFilters={read.clearFilters}
      onRefresh={read.refresh}
      onRetry={read.refresh}
      onPageChange={read.changePage}
      onPageSizeChange={read.changePageSize}
      onOpenExport={exp.openConfirm}
      onCheckPending={exp.checkOriginal}
      onRetryPending={exp.retryOriginal}
      onReleasePending={exp.releaseOriginal}
      onDismissReceipt={exp.dismissReceipt}
      onDismissExportFailure={exp.dismissExportFailure}
      overlays={exp.releaseDialog}
    />
  );
}

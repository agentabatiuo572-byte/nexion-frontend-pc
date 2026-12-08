"use client";

/**
 * L7「客户端与下载统计」明细表（分组表头 15 列 + 前端分页 10/20/50）。
 * - 新的日期在上，翻页不重读（ST-09、ST-13）。
 * - 开始统计前显示斜纹「—」（优先于读取失败）；覆盖后无事件显示弱化 0。
 * - 官网组读取失败时，该行官网三列合成一格写「读取失败」（弱红），表头旁加「读取失败」标签；尚未同步时合成一格写「尚未同步」（弱灰）。
 * - 同条件刷新失败时由父级传 hidePager 隐藏分页控件（ST-13）。
 */
import { useMemo } from "react";
import { Pager } from "@/app/components/rd";
import type { L7WebsiteCoverage } from "@/lib/admin/l7-contract";
import { fmtNum } from "@/lib/format";
import {
  formatInstantInZone,
  isCurrentPeriod,
  isMonday,
  isoWeekday,
  L7_TABLE_TITLE,
  shortMd,
  type L7Granularity,
  type L7Row,
} from "./l7-types";

export const L7_PAGE_SIZES = [10, 20, 50] as const;

export const L7_SLOT = {
  ios: "var(--rd-chart-3)",
  android: "var(--rd-chart-2)",
  h5: "var(--rd-chart-1)",
  official: "var(--rd-chart-other)",
  webApp: "var(--rd-chart-other)",
  appUnknown: "var(--rd-chart-other)",
  unknown: "var(--rd-chart-other-2)",
} as const;

function NumCell({ value, groupStart, total }: { value: number; groupStart?: boolean; total?: boolean }) {
  const zero = value === 0;
  const cls = [
    "l7-n",
    groupStart ? "l7-g" : "",
    total ? "l7-tot" : "",
    zero && !total ? "l7-z" : "",
  ].filter(Boolean).join(" ");
  return <td className={cls}>{fmtNum(value)}</td>;
}

function PreStartCell({ groupStart }: { groupStart?: boolean }) {
  return (
    <td className={groupStart ? "l7-n l7-na l7-g" : "l7-n l7-na"} aria-label="开始统计前">
      —
    </td>
  );
}

function WebsiteStatusCell({ kind }: { kind: "unavailable" | "not-yet-synced" }) {
  return (
    <td
      colSpan={3}
      className={kind === "unavailable" ? "l7-g l7-web-fail" : "l7-g l7-web-pending"}
    >
      {kind === "unavailable" ? "读取失败" : "尚未同步"}
    </td>
  );
}

function DateCell({
  row,
  granularity,
  today,
  asOfClock,
  showYear,
}: {
  row: L7Row;
  granularity: L7Granularity;
  today: string;
  asOfClock: string | null;
  showYear: boolean;
}) {
  const current = isCurrentPeriod(row, today);
  if (granularity === "day") {
    return (
      <td className="l7-dt">
        <span className="l7-d">{shortMd(row.from, showYear)}</span>
        <span className="l7-w">{isoWeekday(row.from)}</span>
        {current && asOfClock && <span className="l7-asof">截至 {asOfClock}</span>}
      </td>
    );
  }
  if (granularity === "month") {
    const ym = row.from.slice(0, 7);
    const [y, m] = ym.split("-").map(Number);
    const lastDay = String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0");
    const partialSpan = row.from !== `${ym}-01` || row.to !== `${ym}-${lastDay}`;
    return (
      <td className="l7-dt">
        <span className="l7-d">{ym}</span>
        {partialSpan && <span className="l7-w l7-w-line">{`${row.from.slice(5)}–${row.to.slice(5)}`}</span>}
        {/* 第二行已写起止时不再加「截至」（每格最多两行，表标题已写本月截至几点） */}
        {current && asOfClock && !partialSpan && <span className="l7-asof">截至 {asOfClock}</span>}
      </td>
    );
  }
  return (
    <td className="l7-dt">
      {showYear ? (
        <>
          <span className="l7-d">{shortMd(row.from, true)}</span>
          <span className="l7-w l7-w-line">{`至 ${shortMd(row.to, true)}`}</span>
        </>
      ) : (
        <span className="l7-d">{`${shortMd(row.from, false)} 至 ${shortMd(row.to, false)}`}</span>
      )}
      {current && asOfClock && !showYear && <span className="l7-asof">截至 {asOfClock}</span>}
    </td>
  );
}

export function L7DetailTable({
  rows,
  granularity,
  today,
  asOf,
  timezone,
  websiteCoverage,
  page,
  pageSize,
  hidePager,
  refreshing,
  onPageChange,
  onPageSizeChange,
}: {
  rows: readonly L7Row[];
  granularity: L7Granularity;
  today: string;
  asOf: string;
  timezone: string;
  websiteCoverage: L7WebsiteCoverage;
  page: number;
  pageSize: number;
  hidePager?: boolean;
  refreshing?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const tableTitle = L7_TABLE_TITLE[granularity];
  const asOfInfo = formatInstantInZone(asOf, timezone);
  const asOfClock = asOfInfo?.clock ?? null;
  const hasWebsiteUnavailable =
    websiteCoverage.totals === "unavailable" ||
    rows.some((row) => websiteCoverage.rows[row.from] === "unavailable");

  // 接口按时间正序，明细表新的日期在上（倒序切片）
  const ordered = useMemo(() => [...rows].reverse(), [rows]);
  const totalPages = Math.max(1, Math.ceil(ordered.length / Math.max(1, pageSize)));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const slice = useMemo(
    () => ordered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [ordered, safePage, pageSize],
  );

  const showYear = rows.length > 0 && rows[0].from.slice(0, 4) !== rows[rows.length - 1].to.slice(0, 4);
  const hasCurrent = rows.some((row) => isCurrentPeriod(row, today));
  const currentScopeLabel = granularity === "day" ? "今天" : granularity === "week" ? "当前周" : "当前月";
  const zeroLegendText = granularity === "day" ? "当天没有" : "当期没有";
  // 首列按最长的合法内容定宽（ST-75）：不满整月的起止、跨年的周止日换到第二行；跨年的按日带年份和星期放一行
  const dateColWidth = granularity === "week" ? 148 : granularity === "day" && showYear ? 140 : 112;
  // 14 个数字列按最长的合法内容定宽（ST-75）：表头，和本次读到的整段数据里最长的数（13px 等宽数字约 8.4px、逗号约 3.6px），
  // 含左右各 8px 内边距；表比这宽时，多出的宽度平均分给这 14 列，首列不分
  const numColWidths = useMemo(() => {
    const widths = [52, 74, 66, 52, 74, 82, 52, 74, 52, 74, 46, 90, 76, 46];
    const fit = (value: number | null | undefined, col: number) => {
      if (value == null) return;
      let text = 0;
      for (const ch of fmtNum(value)) text += ch === "," ? 3.6 : 8.4;
      widths[col] = Math.max(widths[col], Math.ceil(text) + 18);
    };
    for (const row of rows) {
      [row.h5Clicks?.ios, row.h5Clicks?.android, row.h5Clicks?.official,
        row.websiteClicks?.ios, row.websiteClicks?.android, row.websiteClicks?.webApp,
        row.firstOpens?.ios, row.firstOpens?.android,
        row.registrations.ios, row.registrations.android, row.registrations.h5,
        row.registrations.appUnknown, row.registrations.unknown, row.registrations.total,
      ].forEach(fit);
    }
    return widths;
  }, [rows]);
  const tableMinWidth = numColWidths.reduce((sum, w) => sum + w, dateColWidth);

  return (
    <section className="rd-panel l7-table-panel" aria-labelledby="l7-rows-title">
      <div className="l7-c-ti">
        <h2 id="l7-rows-title">{tableTitle}</h2>
        <span className="l7-cap">
          新的日期在上
          {hasCurrent && asOfClock ? ` · ${currentScopeLabel}截至 ${asOfClock}` : ""}
        </span>
        <span className="l7-lg">
          <span className="l7-lg-na" aria-hidden>—</span>
          开始统计前
        </span>
        <span className="l7-lg">
          <span className="l7-lg-z" aria-hidden>0</span>
          {zeroLegendText}
        </span>
      </div>

      <div className="l7-tw">
        <div className="l7-table-scroll" tabIndex={0} role="region" aria-label={tableTitle}>
          <table className="l7-table" aria-label={tableTitle} style={{ minWidth: `${tableMinWidth}px` }}>
            <colgroup>
              <col style={{ width: `${dateColWidth}px` }} />
              {numColWidths.map((w, i) => (
                <col key={i} style={{ width: `calc(${w}px + max(0px, (100cqw - ${tableMinWidth}px) / 14))` }} />
              ))}
            </colgroup>
            <thead>
              <tr className="l7-h1">
                <th rowSpan={2} className="l7-l">{granularity === "day" ? "日期" : "周期"}</th>
                <th colSpan={3} className="l7-grp">
                  H5 下载点击<span className="l7-u">人</span>
                </th>
                <th colSpan={3} className="l7-grp l7-g">
                  官网下载点击<span className="l7-u">次</span>
                  {hasWebsiteUnavailable && <span className="l7-grp-fail">读取失败</span>}
                </th>
                <th colSpan={2} className="l7-grp l7-g">
                  App 首次打开<span className="l7-u">台</span>
                </th>
                <th colSpan={6} className="l7-grp l7-g">
                  注册<span className="l7-u">人</span>
                </th>
              </tr>
              <tr className="l7-h2">
                <th className="l7-n"><i className="l7-sw" style={{ background: L7_SLOT.ios }} aria-hidden />iOS</th>
                <th className="l7-n"><i className="l7-sw" style={{ background: L7_SLOT.android }} aria-hidden />Android</th>
                <th className="l7-n"><i className="l7-sw" style={{ background: L7_SLOT.official }} aria-hidden />去官网</th>

                <th className="l7-n l7-g"><i className="l7-sw" style={{ background: L7_SLOT.ios }} aria-hidden />iOS</th>
                <th className="l7-n"><i className="l7-sw" style={{ background: L7_SLOT.android }} aria-hidden />Android</th>
                <th className="l7-n"><i className="l7-sw" style={{ background: L7_SLOT.webApp }} aria-hidden />Web App</th>

                <th className="l7-n l7-g"><i className="l7-sw" style={{ background: L7_SLOT.ios }} aria-hidden />iOS</th>
                <th className="l7-n"><i className="l7-sw" style={{ background: L7_SLOT.android }} aria-hidden />Android</th>

                <th className="l7-n l7-g"><i className="l7-sw" style={{ background: L7_SLOT.ios }} aria-hidden />iOS</th>
                <th className="l7-n"><i className="l7-sw" style={{ background: L7_SLOT.android }} aria-hidden />Android</th>
                <th className="l7-n"><i className="l7-sw" style={{ background: L7_SLOT.h5 }} aria-hidden />H5</th>
                <th className="l7-n l7-wrap">
                  <i className="l7-sw" style={{ background: L7_SLOT.appUnknown }} aria-hidden />
                  App
                  <br />
                  （系统未知）
                </th>
                <th className="l7-n"><i className="l7-sw" style={{ background: L7_SLOT.unknown }} aria-hidden />来源未知</th>
                <th className="l7-n">合计</th>
              </tr>
            </thead>
            <tbody>
              {slice.map((row) => {
                const weekEdge = granularity === "day" && isMonday(row.from);
                const rowClass = weekEdge ? "l7-r-day l7-wk-edge" : "l7-r-day";
                const h5 = row.h5Clicks;
                const web = row.websiteClicks;
                const webState = websiteCoverage.rows[row.from] ?? (web ? "counted" : "before-start");
                const fo = row.firstOpens;
                const reg = row.registrations;

                return (
                  <tr key={`${row.from}-${row.to}`} className={rowClass}>
                    <DateCell
                      row={row}
                      granularity={granularity}
                      today={today}
                      asOfClock={asOfClock}
                      showYear={showYear}
                    />

                    {h5 ? (
                      <>
                        <NumCell value={h5.ios} />
                        <NumCell value={h5.android} />
                        <NumCell value={h5.official} />
                      </>
                    ) : (
                      <>
                        <PreStartCell />
                        <PreStartCell />
                        <PreStartCell />
                      </>
                    )}

                    {webState === "counted" && web ? (
                      <>
                        <NumCell value={web.ios} groupStart />
                        <NumCell value={web.android} />
                        <NumCell value={web.webApp} />
                      </>
                    ) : webState === "unavailable" || webState === "not-yet-synced" ? (
                      <WebsiteStatusCell kind={webState} />
                    ) : (
                      <>
                        <PreStartCell groupStart />
                        <PreStartCell />
                        <PreStartCell />
                      </>
                    )}

                    {fo ? (
                      <>
                        <NumCell value={fo.ios} groupStart />
                        <NumCell value={fo.android} />
                      </>
                    ) : (
                      <>
                        <PreStartCell groupStart />
                        <PreStartCell />
                      </>
                    )}

                    <NumCell value={reg.ios} groupStart />
                    <NumCell value={reg.android} />
                    <NumCell value={reg.h5} />
                    <NumCell value={reg.appUnknown} />
                    <NumCell value={reg.unknown} />
                    <NumCell value={reg.total} total />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {!hidePager && ordered.length > 0 && (
          <div className="l7-pager-wrap">
            <Pager
              label={tableTitle}
              sizeLabel={tableTitle}
              total={ordered.length}
              page={safePage}
              pageSize={pageSize}
              sizes={L7_PAGE_SIZES}
              loading={refreshing}
              note="已读取所选日期范围的全部行，翻页不重新读取"
              onPage={onPageChange}
              onPageSize={(nextSize) => {
                onPageSizeChange(nextSize);
                onPageChange(1);
              }}
            />
          </div>
        )}
      </div>
    </section>
  );
}

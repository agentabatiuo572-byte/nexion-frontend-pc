"use client";

/**
 * 经营日报（B6，/overview/daily-report）的页面样子：页头、时间窗、按天明细和它的各种状态。
 * 只管样子，数据和动作由 page.tsx（真实页，Codex 接接口）或 /dev-preview/daily-report（样本）传进来。
 * 外卡、子舱、数字和首页 v3.1 同一套（全站 --rd-* token），活动色是冷石青蓝（daily-report.css）。
 */
import type { ReactNode } from "react";
import { CalendarDays, CalendarRange, Download, RefreshCw } from "lucide-react";
import { BlockState, Button, Explain, Fold, Input, Notice, PageHeader, RdPage, Segments } from "@/app/components/rd";
import { getB6PageGuide } from "@/lib/admin/page-guides";
import "@/app/_console/command-center/home.css";
import "./daily-report.css";
import type { Report } from "./model";
import { DailyTable, TableSkeleton, type BandActions } from "./table";

export type Preset = "month" | "last-month" | "30d" | "custom";

export type ReportBody =
  | { kind: "calendar-error"; reason: string }
  | { kind: "loading"; switching?: boolean }
  | { kind: "error"; reason: string; goMonth?: boolean }
  | { kind: "not-ready" }
  /** 整段不在统计范围：早于统计起点，或都在今天以后（只会从网址来）。 */
  | { kind: "empty"; chosen: { from: string; to: string }; statisticsStart: string; future?: boolean }
  /** refreshFailed：同条件刷新失败，表格留着上次成功的数（ST-36）。 */
  | { kind: "ready"; report: Report; refreshFailed?: boolean };

export type DailyReportViewProps = {
  /** 业务日历给的时区名（样本「北京时间」）；日历没读到时是 null，写「—」，不套默认时区。 */
  zoneLabel: string | null;
  /** 页头的加载时刻 HH:mm（业务时区）。 */
  loadedClock: string | null;
  preset: Preset;
  /** 自定义区间已应用时的所选起止（和回包的实际区间不同就写「你选的…」）。 */
  chosen?: { from: string; to: string };
  /** 自定义面板打开时的草稿；blocked 是「应用」不可点的原因。 */
  customDraft?: { from: string; to: string; min: string; max: string; blocked?: string } | null;
  body: ReportBody;
  refreshing?: boolean;
  /** 有导出权限（超级管理员 + overview_b6_export）才显示「导出」。 */
  canExport: boolean;
  /** 审计只读：页头写一句，气泡卡和抽屉里没有写入口。 */
  readOnly?: string;
  /** 上次导出结果未知等页面层的导出阻塞原因，优先于按数据状态算出的原因。 */
  exportBlocked?: string;
  /** 表格上方的提示条和待确认条（刷新失败、结果未知、读回失败、已删除）。 */
  notices?: ReactNode;
  /** 抽屉和确认框。 */
  overlays?: ReactNode;
  band: Omit<BandActions, "zoneLabel">;
  onPreset: (preset: Preset) => void;
  onCustomDraft: (draft: { from: string; to: string }) => void;
  onApplyCustom: () => void;
  onClear: () => void;
  onRefresh: () => void;
  onRetry: () => void;
  onGoMonth: () => void;
  onOpenRemarks: () => void;
  onExport: () => void;
};

const PRESET_LABEL: Record<Preset, string> = { month: "本月", "last-month": "上月", "30d": "近 30 天", custom: "自定义" };

/** 「导出」不可点的原因（OP-119、copy 第 3 节）。 */
export function exportBlockedReason(body: ReportBody): string | undefined {
  switch (body.kind) {
    case "calendar-error": return "业务日历没加载出来，暂时不能导出";
    case "loading": return body.switching ? "正在换日期，加载好后再导出" : "正在加载，稍候即可导出";
    case "error": return "数据没加载出来，暂时不能导出";
    case "not-ready": return "日报数据还在准备，暂时不能导出";
    case "empty": return "这段时间没有数据，不能导出";
    case "ready":
      if (body.refreshFailed) return "刷新失败，数据可能不是最新的，暂时不能导出";
      return body.report.days.length ? undefined : "这段时间没有数据，不能导出";
  }
}

/** 「添加活动备注」不可点的原因（copy 第 3 节）；编辑、删除共用刷新失败那一句。 */
export function writeBlockedReason(body: ReportBody): string | undefined {
  switch (body.kind) {
    case "calendar-error": return "业务日历没加载出来，暂时不能添加活动备注";
    case "loading": return "正在加载，稍候即可添加";
    case "error": return "经营日报没加载出来，暂时不能添加活动备注";
    case "ready": return body.refreshFailed ? "刷新失败，数据可能不是最新的，暂时不能添加活动备注" : undefined;
    default: return undefined;
  }
}

/** 同一个不可点原因按按钮的动作写：气泡卡「编辑或删除」，备注列表「添加、编辑或删除」，删除确认框「删除」；原因和判断不变。 */
export function blockedFor(reason: string | undefined, action: "编辑或删除" | "添加、编辑或删除" | "删除") {
  return reason?.replace("暂时不能添加活动备注", `暂时不能${action}活动备注`).replace(/稍候即可(保存|添加)$/, `稍候即可${action}`);
}

function RangeText({ props }: { props: DailyReportViewProps }) {
  const { body, zoneLabel, preset, chosen, customDraft } = props;
  const tz = `（${zoneLabel ?? "—"} · 含结束日）`;
  if (body.kind === "calendar-error") return <span className="dr-range">现在看：业务日历加载好后显示</span>;
  if (body.kind === "empty") {
    return (
      <span className="dr-range">你选的：<b>{body.chosen.from} 至 {body.chosen.to}</b><span className="dr-tz">{tz}</span>
        {body.future ? " · 这些日子还没到，没有数据" : " · 这段早于统计起点，没有数据"}</span>
    );
  }
  const draftNote = customDraft ? " · 日期还没应用" : "";
  if (body.kind === "ready" && body.report.from) {
    const { report } = body;
    const clipped = chosen && [chosen.from < report.from ? `统计从 ${report.statisticsStart} 开始` : null, chosen.to > report.to ? "今天以后还没有数据" : null].filter(Boolean).join("，");
    return (
      <span className="dr-range">现在看：<b>{report.from} 至 {report.to}</b><span className="dr-tz">{tz}</span>
        {clipped && ` · 你选的 ${chosen.from} 至 ${chosen.to}，${clipped}`}
        {draftNote}</span>
    );
  }
  return (
    <span className="dr-range">现在看：{preset === "custom" && chosen
      ? <>你选的 <b>{chosen.from} 至 {chosen.to}</b><span className="dr-tz">{tz}</span></>
      : <b>{PRESET_LABEL[preset]}</b>}{draftNote}</span>
  );
}

function Body({ props }: { props: DailyReportViewProps }) {
  const { body } = props;
  switch (body.kind) {
    case "calendar-error":
      return <Notice tone="danger" title="业务日历加载失败" action={<Button size="sm" onClick={props.onRetry}>重试</Button>}>{`${body.reason}日历加载前无法确定今天日期，日报暂未加载。`}</Notice>;
    case "loading":
      return <TableSkeleton />;
    case "error":
      // 失败和「没有数据」「正在准备」一眼分开：危险色提示条 + 重试（同活动备注列表加载失败，ST-34）
      return (
        <Notice tone="danger" title="经营日报加载失败"
          action={<Button size="sm" loading={props.refreshing} loadingText="重试中…" onClick={body.goMonth ? props.onGoMonth : props.onRetry}>{body.goMonth ? "看本月" : "重试"}</Button>}>
          {body.reason}
        </Notice>
      );
    case "not-ready":
      return <BlockState state="empty" title="日报数据正在准备，稍后再看" detail="历史日报数据正在汇总，完成后即可查看，未完成前不显示 0。" onRetry={props.onRefresh} retryLabel="刷新" retrying={props.refreshing} />;
    case "empty":
      return <BlockState state="empty" title="这段时间还没有数据" detail={body.future ? "还没到这些日子，没有日报。" : `统计从 ${body.statisticsStart} 开始，之前的日子没有日报。`} onRetry={props.onGoMonth} retryLabel="看本月" />;
    case "ready":
      return <DailyTable report={body.report} actions={{ ...props.band, zoneLabel: props.zoneLabel ?? "—" }} />;
  }
}

function caption(body: ReportBody) {
  if (body.kind === "loading") return "正在加载经营日报…";
  if (body.kind !== "ready") return null;
  const { report } = body;
  const unfinished = report.days.some((d) => d.coverage !== "full");
  return `金额单位 USDT · 新的日期在上${unfinished ? ` · 合计和小计截至 ${report.asOfDay === "yesterday" ? "昨天 " : ""}${report.asOfClock}` : ""}`;
}

export function DailyReportView(props: DailyReportViewProps) {
  const { body, zoneLabel, loadedClock, customDraft } = props;
  const exportReason = props.exportBlocked ?? exportBlockedReason(body);
  const selected: Preset = customDraft ? "custom" : props.preset;
  const cap = caption(body);
  return (
    <RdPage className="dr-page">
      <PageHeader
        pageId="B6"
        useMenuName={false}
        align="summary"
        title="经营日报"
        summary="按天看入金、提现、购机和首充，给活动时段做备注。"
        readOnly={props.readOnly}
        guideContent={getB6PageGuide(!props.readOnly, props.canExport)}
        guideExtra={({ B6_GUIDE_NOTES }) => (
          <>
            <Fold inset title="口径说明" summary={`${B6_GUIDE_NOTES.length} 项`}>
              <dl className="dr-guide-notes">{B6_GUIDE_NOTES.map((note) => <div key={note.title}><dt>{note.title}</dt><dd>{note.text}</dd></div>)}</dl>
            </Fold>
            <Fold inset title="技术信息" summary="页面编号、路径">
              <dl className="dr-guide-tech"><div><dt>页面编号</dt><dd>B6</dd></div><div><dt>路径</dt><dd>/overview/daily-report</dd></div></dl>
            </Fold>
          </>
        )}
        meta={(
          <span className="hm-meta">
            {loadedClock
              ? <span className="dr-loaded">{`${loadedClock} 加载（${zoneLabel ?? "—"}）`}
                <Explain label="数据时间说明" content={<><p>打开页面或点「刷新」时加载，页面不自动刷新。</p><p>今天这一行算到「截至」时间，约每分钟更新。</p><p>每笔按发生时的业务日历归日，不含测试号和机器人账号。</p></>} side="bottom" align="end" /></span>
              : <span className="dr-loaded" aria-label="还没有加载到数据">—</span>}
            <Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={props.refreshing} loadingText="刷新中…" onClick={props.onRefresh}>刷新</Button>
          </span>
        )}
        actions={(
          <>
            <Button icon={<CalendarRange size={15} aria-hidden />} onClick={props.onOpenRemarks}>查看活动备注</Button>
            {props.canExport && <Button icon={<Download size={15} aria-hidden />} disabledReason={exportReason} onClick={props.onExport}>导出</Button>}
          </>
        )}
      />
      {props.notices}
      <section className="hm-pn dr-panel" aria-labelledby="dr-title">
        <div className="dr-hd">
          <div className="dr-hd-l">
            <Segments label="时间窗" value={selected} onChange={props.onPreset} items={[
              { value: "month", label: "本月" },
              { value: "last-month", label: "上月" },
              { value: "30d", label: "近 30 天" },
              { value: "custom", label: <><CalendarDays size={13} aria-hidden />自定义</> },
            ]} />
            <RangeText props={props} />
          </div>
          <Button size="sm" variant="ghost" disabledReason={props.preset === "month" && !customDraft ? "已经是本月，没有要清除的条件" : undefined} onClick={props.onClear}>清除筛选</Button>
        </div>
        {customDraft && (
          <div className="dr-custom" role="group" aria-label="自定义日期">
            <span className="dr-custom-k">开始</span>
            <Input type="date" aria-label="开始日期" value={customDraft.from} min={customDraft.min} max={customDraft.max} onChange={(e) => props.onCustomDraft({ ...customDraft, from: e.target.value })} />
            <span aria-hidden>至</span>
            <Input type="date" aria-label="结束日期" value={customDraft.to} min={customDraft.min} max={customDraft.max} onChange={(e) => props.onCustomDraft({ ...customDraft, to: e.target.value })} />
            <span className="dr-custom-note">
              <Explain label="自定义日期能选多远" content={<><p>最早到统计起点（{customDraft.min}），最晚到今天；一次最多 366 天。</p><p>选的日子有一部分不在统计范围里时，按实际有数据的日期显示。</p></>}>最长 366 天</Explain>
            </span>
            <Button size="sm" variant="primary" disabledReason={customDraft.blocked} onClick={props.onApplyCustom}>应用</Button>
          </div>
        )}
        <div className="dr-ti">
          <h2 id="dr-title">按天明细</h2>
          {cap && <span className="dr-cap-t" role={body.kind === "loading" ? "status" : undefined}>{cap}</span>}
        </div>
        <div className="dr-tw"><Body props={props} /></div>
      </section>
      {props.overlays}
    </RdPage>
  );
}

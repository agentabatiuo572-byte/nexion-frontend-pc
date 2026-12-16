"use client";

/**
 * 全站共用进度条与柱状图弱化样张页（/dev-preview/charts）。
 * 只在开发环境出现（page.tsx 在生产 notFound，外壳在 shell-switch.tsx 只对开发环境放行）。
 * 网址参数：state=core|edge|pages，theme=light|dark。
 */
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import {
  BarList,
  Bars,
  Button,
  ChartReadout,
  ColumnChart,
  InlineMeter,
  LevelStrip,
  Modal,
  PageHeader,
  Panel,
  RatioBar,
  RdPage,
  ScaleBar,
  Segments,
  StatusDistributionBar,
  StatusTag,
  StepBar,
  ThresholdMeter,
  TierBand,
  type Level,
  type StateTone,
} from "@/app/components/rd";
import { Sidebar } from "@/app/components/shell/sidebar";
import { TopBar } from "@/app/components/shell/topbar";
import { CONSOLE_NAV } from "@/lib/nav/console-nav";
import { formatB3RefOption } from "@/lib/admin/b3-ref-display";
import type { E5SimState } from "@/lib/admin/e5-client";
import { operatorCopyText } from "@/lib/admin/operator-copy";
import { formatReserveCoverDays } from "@/lib/admin/treasury-cover-days";
import { E5_STATES } from "@/app/components/domain-views/e-tabs/e5-device-state";
import { F3PairBar } from "@/app/components/domain-views/f-tabs/f3-rule";
import { DayOneTimeline } from "@/app/components/domain-views/h-tabs/h3-quest-parts";
import { buildI2DistView, DistEditor, I2DistReadout, NO_SOURCE } from "@/app/components/domain-views/i-tabs/i2-parts";
import { StepFunnel, type FunnelRow } from "@/app/components/domain-views/l-tabs/l2-funnel-views";
import { DueBars, MaturityGroups, type MaturityGroup, type MaturityPart } from "@/app/components/domain-views/l-tabs/l3-finance-views";
import { L7DistBar, L7StackedBarChart, type L7SeriesDef } from "@/app/components/domain-views/l-tabs/l7-charts";
import { L7_SLOT } from "@/app/components/domain-views/l-tabs/l7-table";
import type { L7Row } from "@/app/components/domain-views/l-tabs/l7-types";
import "@/app/_console/overview/funnel/funnel.css";
import "@/app/_console/overview/rhythm/rhythm.css";
import "@/app/components/domain-views/c7/detail-tabs/rank.css";
import "@/app/components/domain-views/e-domain.css";
import "@/app/components/domain-views/f-domain.css";
import "@/app/components/domain-views/h-domain.css";
import "@/app/components/domain-views/i-domain.css";
import "@/app/components/domain-views/l-domain.css";
import "@/app/components/domain-views/l-tabs/l7-client-downloads.css";
import "./preview.css";

const STATES = ["core", "edge", "pages"] as const;
type StateName = (typeof STATES)[number];

const E1_LEVELS: readonly Level[] = [
  { key: "L1", label: "L1", name: "初级" },
  { key: "L2", label: "L2", name: "中级" },
  { key: "L3", label: "L3", name: "高级" },
  { key: "L4", label: "L4", name: "旗舰" },
];

const V_LEVELS: readonly Level[] = [
  { key: "V1", label: "V1" },
  { key: "V2", label: "V2" },
  { key: "V3", label: "V3" },
  { key: "V4", label: "V4" },
  { key: "V5", label: "V5" },
];

const C7_RANKS = ["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8"] as const;
const C7_CURRENT_RANK = "V3";
const E5_GROUP_STATES: Record<"waiting" | "other", readonly E5SimState[]> = {
  waiting: ["WAITING_ACTIVATION", "WAITING_INIT", "LEGACY_PENDING"],
  other: ["WAITING_CONFIG", "PAUSED", "CLOSING", "UNBOUND", "ERROR", "SIM_OFF"],
};

const B3_FIRST_BUYERS = [
  { channel: "REF-8W2M", count: 1192 },
  { channel: "direct", count: 681 },
  { channel: "system", count: 310 },
];
const B3_FIRST_BUYER_TOTAL = B3_FIRST_BUYERS.reduce((sum, row) => sum + row.count, 0);

const COVER_CAP_DAYS = 365;
const COVER_PLACEHOLDER_DAYS = 999;
const SAFETY_TIERS = [
  { key: "DANGER", label: "危险", tone: "danger", from: 0, to: 7 },
  { key: "WARNING", label: "预警", tone: "warn", from: 7, to: 15 },
  { key: "WATCH", label: "关注", tone: "warn", from: 15, to: 30 },
  { key: "NORMAL", label: "正常", tone: "ok", from: 30, to: COVER_CAP_DAYS },
] as const;

const fmtUsdt = (n: number) => `${n.toLocaleString("en-US")} USDT`;
const fmtSignals = (n: number) => `${n.toLocaleString("en-US")} 条`;
const fmtPeople = (n: number) => `${n.toLocaleString("en-US")} 人`;
const B5_DAILY_SIGNALS: readonly { day: string; count: number }[] = [
  { day: "12-01", count: 18 },
  { day: "12-02", count: 29 },
  { day: "12-03", count: 14 },
  { day: "12-04", count: 42 },
  { day: "12-05", count: 26 },
  { day: "12-06", count: 33 },
  { day: "12-07", count: 21 },
];

function D3SafetyBand({ current, coverDays, cumulativeDueUsdt, dailyAverageDueUsdt = cumulativeDueUsdt / 7 }: {
  current: (typeof SAFETY_TIERS)[number]["key"];
  coverDays: number;
  cumulativeDueUsdt: number;
  dailyAverageDueUsdt?: number;
}) {
  const noDue = cumulativeDueUsdt === 0;
  const coverComputable = cumulativeDueUsdt > 0
    && dailyAverageDueUsdt > 0
    && Number.isFinite(coverDays)
    && coverDays >= 0
    && coverDays !== COVER_PLACEHOLDER_DAYS;
  const coverValue = coverComputable ? Math.min(coverDays, COVER_CAP_DAYS) : null;
  const valueText = noDue
    ? formatReserveCoverDays(0, coverDays)
    : coverComputable
      ? formatReserveCoverDays(cumulativeDueUsdt, coverDays)
      : "覆盖天数不可计算";
  return (
    <TierBand
      label="资金安全等级"
      tiers={SAFETY_TIERS.map((tier) => ({
        ...tier,
        tone: (tier.key === "WATCH" && current !== "WATCH" ? "done" : tier.tone) satisfies StateTone,
      }))}
      current={current}
      value={coverValue}
      valueText={valueText}
      boundText={(value) => value === COVER_CAP_DAYS ? "1 年" : value === 0 ? "0" : `${value} 天`}
    />
  );
}

export function ChartsPreview() {
  const query = useSearchParams();
  const requestedState = query.get("state") ?? "";
  const urlState: StateName = (STATES as readonly string[]).includes(requestedState) ? (requestedState as StateName) : "core";
  const urlTheme = query.get("theme");
  const [state, setState] = useState<StateName>(urlState);

  useEffect(() => { setState(urlState); }, [urlState]);
  useEffect(() => {
    if (urlTheme === "light" || urlTheme === "dark") {
      document.documentElement.setAttribute("data-theme", urlTheme);
    }
  }, [urlTheme]);

  const switchState = (next: StateName) => {
    setState(next);
    const params = new URLSearchParams(window.location.search);
    params.set("state", next);
    window.history.replaceState(null, "", `?${params.toString()}`);
  };

  return (
    <div
      className="grid min-h-screen w-full"
      style={{ gridTemplateColumns: "var(--admin-sidebar-w) minmax(0, 1fr)", gridTemplateRows: "var(--admin-topbar-h) minmax(0, 1fr)", background: "var(--rd-bg)" }}
    >
      <div style={{ gridColumn: 1, gridRow: "1 / span 2", minWidth: 0 }}>
        <Sidebar role="superadmin" domains={CONSOLE_NAV} collapsed={false} expanded={["B"]} servicePending={15} />
      </div>
      <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
        <TopBar role="superadmin" operator="运营-林晓" domains={CONSOLE_NAV} authorities={[]} servicePending={15} />
      </div>
      <main style={{ gridColumn: 2, gridRow: 2, minWidth: 0, padding: "var(--admin-gutter)" }}>
        <div className="content-shell">
          <RdPage>
            <PageHeader
              title="共用图表与进度条样张"
              summary={state === "core"
                ? "常规主态：11 个共用组件与 4 处页面覆写（柱与分段淡渐变、单条淡实色、细轨道与多色相）"
                : state === "edge"
                  ? "边界与告警态：超红线、警戒危险、零值空心点、极小非零段、单类收口与非选中降色"
                  : "页面自画图：按现有导出引入 F3、H3、I2、L2、L3、L7 六页组件（B6 见 /dev-preview/daily-report）"}
              actions={(
                <Segments
                  label="样张状态"
                  value={state}
                  onChange={switchState}
                  items={[
                    { value: "core", label: "常规与多色相" },
                    { value: "edge", label: "告警与边界态" },
                    { value: "pages", label: "页面自画图" },
                  ]}
                />
              )}
            />
            {state === "core" ? <CoreSpecimens /> : state === "edge" ? <EdgeSpecimens /> : <PagesSpecimens />}
          </RdPage>
        </div>
      </main>
    </div>
  );
}

function CoreSpecimens() {
  const [e5State, setE5State] = useState<E5SimState | "all">("all");
  const [e5Group, setE5Group] = useState<keyof typeof E5_GROUP_STATES | null>(null);
  const e5Selected = e5State === "all" ? undefined : e5State === "RUNNING" ? "running"
    : e5State === "STOPPED" ? "stopped" : E5_GROUP_STATES.waiting.includes(e5State) ? "waiting" : "other";

  return (
    <div className="cp-grid">
      {/* 1. Bars */}
      <Panel title="Bars · 按日柱图" sub="单系列 14px / 双系列 12px · 悬停非选中列降色">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>单系列按日金额（slot 1 金）</b><span>单系列 14px · 悬停非选中列降色</span></div>
            <Bars
              label="近 7 天按日金额"
              height={96}
              series={[{ name: "按日金额", slot: 1 }]}
              rows={[
                { label: "12-08", values: [12400] },
                { label: "12-09", values: [8600] },
                { label: "12-10", values: [19200] },
                { label: "12-11", values: [23100] },
                { label: "12-12", values: [6400] },
                { label: "12-13", values: [15800] },
                { label: "12-14", values: [9300] },
              ]}
              format={fmtUsdt}
            />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>近 7 天流入与流出（slot 2 青 / slot 4 品红）</b><span>双系列 12px</span></div>
            <Bars
              label="近 7 天流入与流出"
              height={96}
              series={[{ name: "流入", slot: 2 }, { name: "流出", slot: 4 }]}
              rows={[
                { label: "12-01", values: [162050, 101870] },
                { label: "12-02", values: [98640, 131200] },
                { label: "12-03", values: [241300, 88150] },
                { label: "12-04", values: [120480, 139900] },
                { label: "12-05", values: [176210, 104600] },
                { label: "12-06", values: [205330, 112480] },
                { label: "12-07", values: [146930, 79102] },
              ]}
              format={fmtUsdt}
            />
          </div>
        </div>
      </Panel>

      {/* 2. ColumnChart */}
      <Panel title="ColumnChart · 单组与并排柱" sub="覆盖 slot 1/2/3/4/other · 悬停看逐值">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>每日风险信号（slot 3 紫 · 14px）</b><span>B5 用法</span></div>
            <ColumnChart
              label="近 7 个业务日每天的风险信号条数"
              height={120}
              quietTip
              series={[{ label: "风险信号", slot: 3 }]}
              data={B5_DAILY_SIGNALS.map((row) => ({ key: row.day, tick: row.day, values: [row.count] }))}
              format={fmtSignals}
              axisFormat={(value) => Number.isInteger(value) ? value.toLocaleString("en-US") : ""}
            />
            <ChartReadout
              label="近 7 个业务日每天的风险信号条数"
              items={B5_DAILY_SIGNALS.map((row) => ({
                key: row.day,
                name: row.day,
                value: fmtSignals(row.count),
                zero: row.count === 0,
              }))}
            />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>第 3–7 层占订单的比例</b><span>F2 · 第 1、2 层按受益人等级取比例</span></div>
            <ColumnChart
              label="第 3–7 层比例：现在和改后"
              height={120}
              series={[{ label: "现在", slot: "other" }, { label: "改后", slot: 4 }]}
              data={[
                { key: "L3", tick: "L3", values: [3, 4] },
                { key: "L4", tick: "L4", values: [2, 2] },
                { key: "L5", tick: "L5", values: [2, 2] },
                { key: "L6", tick: "L6", values: [1, 1] },
                { key: "L7", tick: "L7", values: [1, 1] },
              ]}
              format={(n) => `${n}%`}
            />
          </div>
        </div>
      </Panel>

      {/* 3. BarList */}
      <Panel title="BarList · 排序横条" sub="8→4px · 无轨道 + 淡实色（含 B3 翠绿）">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>应付款分项（slot 2 青）与角色分布（slot 3 紫）</b><span>L3 / A6 / J2 / K4 用法</span></div>
            <BarList
              label="应付款主要类别"
              slot={2}
              rows={[
                { key: "avail", label: "可提现余额", value: 312480, text: "312,480 USDT" },
                { key: "lock", label: "UVT 锁仓到期应付", value: 148210, text: "148,210 USDT" },
                { key: "stake", label: "USDT 质押锁定", value: 96305, text: "96,305 USDT" },
              ]}
            />
            <BarList
              label="风控命中来源"
              slot={3}
              rows={[
                { key: "dev", label: "同设备多账号", value: 84, text: "84 次" },
                { key: "ip", label: "高频注册段", value: 52, text: "52 次" },
                { key: "addr", label: "关联提现地址", value: 29, text: "29 次" },
              ]}
            />
            <BarList
              label="历史归档占比"
              slot="other"
              rows={[
                { key: "arc1", label: "常规巡检归档", value: 140, text: "140 条" },
                { key: "arc2", label: "人工备注归档", value: 64, text: "64 条" },
              ]}
            />
          </div>
          <div className="cp-case b3-page">
            <div className="cp-cap"><b>B3 首购用户从哪来（翠绿）</b><span>按注册时的渠道 · 共 {fmtPeople(B3_FIRST_BUYER_TOTAL)}</span></div>
            <div className="b3-bay b3-channels">
              <BarList
                label="首购渠道占比"
                slot={2}
                max={100}
                rows={B3_FIRST_BUYERS.map(({ channel, count }) => {
                  const share = count / B3_FIRST_BUYER_TOTAL * 100;
                  return { key: channel, label: formatB3RefOption(channel), value: share, text: `${share.toFixed(1)}% · ${fmtPeople(count)}` };
                })}
              />
            </div>
          </div>
        </div>
      </Panel>

      {/* 4. SegmentBar & StatusDistributionBar */}
      <Panel title="SegmentBar · StatusDistributionBar" sub="8→6px / 选中 12→10px · 规则 2 分段渐变">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>SegmentBar · 事件概率</b><span>I2 · 第二层展开五类明细</span></div>
            <I2DistReadout label="事件概率构成" items={i2Items(I2_DIST_VALUES)} />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>StatusDistributionBar · 用户设备状态</b><span>E5 · {e5State === "all" ? "全部状态" : `已筛选：${E5_STATES[e5State].label}`}</span></div>
            <StatusDistributionBar
              label="用户设备状态分布，共 2,620 台"
              selectedKey={e5Selected}
              segments={[
                { key: "running", label: "运行中", value: 1842, text: "1,842 台", tone: "ok", onSelect: () => setE5State("RUNNING") },
                { key: "waiting", label: "等待启动", value: 416, text: "416 台", tone: "progress", onSelect: () => setE5Group("waiting") },
                { key: "stopped", label: "已停用", value: 228, text: "228 台", tone: "done", onSelect: () => setE5State("STOPPED") },
                { key: "other", label: "其他", value: 134, text: "134 台", tone: "role-other", onSelect: () => setE5Group("other") },
              ]}
            />
            {e5Group && (
              <Modal title={`选择${e5Group === "waiting" ? "等待启动" : "其他"}状态`} onClose={() => setE5Group(null)}
                footer={<Button onClick={() => setE5Group(null)}>取消</Button>}>
                <div className="e5-group-choices">
                  {E5_GROUP_STATES[e5Group].map((key) => (
                    <Button key={key} onClick={() => { setE5State(key); setE5Group(null); }}>
                      <StatusTag tone={E5_STATES[key].tone} icon={E5_STATES[key].icon}>{E5_STATES[key].label}</StatusTag>
                      <ArrowUpRight size={14} aria-hidden />
                    </Button>
                  ))}
                </div>
              </Modal>
            )}
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>StatusDistributionBar · 风险级别 P0–P3（状态色）</b><span>B5 · 近 7 个业务日</span></div>
            <StatusDistributionBar
              label="告警按级别分布"
              segments={[
                { key: "P0", label: "P0 紧急", value: 6, text: "6 条", tone: "danger" },
                { key: "P1", label: "P1 严重", value: 19, text: "19 条", tone: "warn" },
                { key: "P2", label: "P2 警告", value: 42, text: "42 条", tone: "neutral" },
                { key: "P3", label: "P3 提示", value: 116, text: "116 条", tone: "role-other" },
              ]}
            />
          </div>
        </div>
      </Panel>

      {/* 5. ThresholdMeter & InlineMeter */}
      <Panel title="ThresholdMeter · InlineMeter" sub="8→5px / 6→4px · 单条淡实色 · 阈值线与状态文字保持实色">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>兑付覆盖率（正常达标 ok）</b><span>B1 / L3 / J1 用法</span></div>
            <ThresholdMeter
              label="兑付覆盖率与红线、健康线"
              rows={[{ key: "cov", label: "当前覆盖率", value: 186.4, text: "186.4%", tone: "ok" }]}
              marks={[
                { key: "red", text: "红线 120%", value: 120, tone: "danger" },
                { key: "ok", text: "健康线 150%", value: 150, tone: "ok" },
              ]}
            />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>提现压力（安全区间 ok）</b><span>B5 / L1 用法</span></div>
            <ThresholdMeter
              label="提现压力与提醒线、红线"
              rows={[{ key: "br", label: "24h 提现压力", value: 14.2, text: "14.2%", tone: "ok" }]}
              marks={[
                { key: "warn", text: "提醒线 20%", value: 20, tone: "warn" },
                { key: "red", text: "红线 40%", value: 40, tone: "danger" },
              ]}
            />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>InlineMeter · 表格内短尺（56×4px）</b><span>C2 / I5 / K1 用法</span></div>
            <ul className="cp-inline-list">
              <li><span>冷却剩余（C2）</span><InlineMeter value={0.65} text="剩 19 分钟" tone="progress" /></li>
              <li><span>条款确认（I5）<br />未确认 12 · 共 100 人</span><InlineMeter value={0.88} text="88.0%" tone="progress" /></li>
              <li><span>关联强度中（K1）</span><InlineMeter value={0.58} text="0.58" tone="warn" /></li>
              <li><span>关联强度高（K1）</span><InlineMeter value={0.86} text="0.86" tone="danger" /></li>
            </ul>
          </div>
        </div>
      </Panel>

      {/* 6. TierBand */}
      <Panel title="TierBand · 资金安全档位带" sub="10→6px · 当前档规则 2 渐变 · 指针与标签不变">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>资金安全等级 · 当前在「正常」档</b><span>D3 用法 · 指针 2px 实色</span></div>
            <D3SafetyBand current="NORMAL" coverDays={267} cumulativeDueUsdt={70000} />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>ColumnChart · 按天产出（USDT）</b><span>L4 · 入账收益，slot 1 金</span></div>
            <ColumnChart
              label="按天产出 USDT"
              height={110}
              series={[{ label: "产出", slot: 1 }]}
              data={[
                { key: "12-01", tick: "12-01", values: [3400] },
                { key: "12-02", tick: "12-02", values: [4100] },
                { key: "12-03", tick: "12-03", values: [3850] },
                { key: "12-04", tick: "12-04", values: [4600] },
                { key: "12-05", tick: "12-05", values: [4320] },
              ]}
              format={fmtUsdt}
              axisFormat={(n) => n.toLocaleString("en-US")}
            />
          </div>
        </div>
      </Panel>

      {/* 7. RatioBar */}
      <Panel title="RatioBar · 比例条" sub="8→5px / compact 6→4px · 单条淡实色 + 淡轨道 · 含 B4 覆写">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>全色相对照（role-1/2/3/4/other + 状态色）</b><span>E1 / F2 / G1 / H4 / I6 / K4 用法</span></div>
            <ul className="cp-ratio-list">
              <li><span>锁定本金（金）</span><RatioBar quiet label="锁定本金" value={72} total={100} valueText="72%" tone="role-1" /><span className="cp-ratio-val">72.0%</span></li>
              <li><span>启用任务（青）</span><RatioBar quiet label="启用任务" value={14} total={20} valueText="14/20" tone="role-2" /><span className="cp-ratio-val">14 / 20</span></li>
              <li><span>实验分流（紫）</span><RatioBar quiet label="实验分流" value={45} total={100} valueText="45%" tone="role-3" /><span className="cp-ratio-val">45.0%</span></li>
              <li><span>规则权重（品红）</span><RatioBar quiet label="规则权重" value={38} total={100} valueText="38%" tone="role-4" /><span className="cp-ratio-val">38.0%</span></li>
              <li><span>其他占比（灰）</span><RatioBar quiet label="其他占比" value={24} total={100} valueText="24%" tone="role-other" /><span className="cp-ratio-val">24.0%</span></li>
              <li><span>语种可上线（绿）</span><RatioBar quiet label="语种可上线" value={8} total={9} valueText="8/9" tone="ok" /><span className="cp-ratio-val">8 / 9</span></li>
              <li><span>任务计时（蓝）</span><RatioBar quiet compact label="任务耗时" value={28} total={45} valueText="28/45 分钟" tone="progress" /><span className="cp-ratio-val">28 / 45 分</span></li>
            </ul>
          </div>
          <div className="cp-case rhythmpage cp-override-bay">
            <div className="cp-cap"><b>B4 用户阶段分布覆写（.b4-dist-bay）</b><span>rhythm.css 翠绿 / 区间外灰</span></div>
            <div className="b4-dist-bay">
              <ul className="rd-barlist b4-bars">
                <li>
                  <span className="rd-barlist-label"><span className="b4-bar-name"><b>P1</b><span>第 1–3 月</span></span></span>
                  <span className="b4-track"><RatioBar quiet label="P1 占比" value={6120} total={10000} valueText="6,120 人" tone="role-3" /></span>
                  <span className="rd-barlist-text"><span>6,120 人</span><span className="b4-share">61.2%</span></span>
                </li>
                <li data-out="">
                  <span className="rd-barlist-label"><span className="b4-bar-name"><b>P2</b><span>尚未进入</span></span></span>
                  <span className="b4-track"><RatioBar quiet label="P2 占比" value={1480} total={10000} valueText="1,480 人" tone="role-other" /></span>
                  <span className="rd-barlist-text"><span>1,480 人</span><span className="b4-share">14.8%</span></span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </Panel>

      {/* 8. ScaleBar */}
      <Panel title="ScaleBar · 刻度条与分界色带" sub="区间/色带 8→6px · 轴、刻度、目标线、值点不变">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>已到账对预估区间（2px 实色读数线 + 6px 区间带）</b><span>E5 用法 · role-2</span></div>
            <div className="cp-scale-row">
              <ScaleBar
                quiet
                label="本月已到账与预估区间"
                valueText="已到账 442 USDT，预估 405 到 495 USDT"
                max={495}
                value={442}
                fill
                range={{ low: 405, high: 495 }}
                tone="role-2"
                ticks={[{ value: 0, text: "0" }, { value: 405, text: "405" }, { value: 495, text: "495" }]}
              />
              <span className="cp-scale-val">442 USDT</span>
            </div>
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>月收益目标与波动范围</b><span>E1 · slot 4 品红</span></div>
            <div className="cp-scale-row">
              <ScaleBar
                quiet
                label="月收益目标范围"
                valueText="目标 450 USDT/月，范围 405 至 495 USDT/月，允许波动 ±10%"
                min={225}
                max={675}
                target={450}
                range={{ low: 405, high: 495 }}
                tone="role-4"
              />
              <span className="cp-scale-val">450 USDT/月 · ±10%</span>
            </div>
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>五档算力分界（bands 6px · 金阶 5 档 + 开放箭头）</b><span>E6 / E3 用法</span></div>
            <ScaleBar
              quiet
              label="算力五档分界"
              valueText="T1 低于 1.2，T2 到 2.5，T3 到 4.8，T4 到 8，T5 及以上"
              max={8}
              bands={{
                labels: ["T1", "T2", "T3", "T4", "T5"],
                openEnd: true,
                marks: [{ value: 1.2, text: "1.2" }, { value: 2.5, text: "2.5" }, { value: 4.8, text: "4.8" }, { value: 8, text: "8" }],
              }}
            />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>平均任务时长（2px 轴 + 10px 实心读数点）</b><span>E2 用法 · role-2</span></div>
            <div className="cp-scale-row">
              <ScaleBar quiet label="平均时长" valueText="75 分钟，上限 120 分钟" max={120} value={75} tone="role-2" ticks={[{ value: 0, text: "0" }, { value: 60, text: "60" }, { value: 120, text: "120" }]} />
              <span className="cp-scale-val">75.0 分钟</span>
            </div>
          </div>
          <div className="cp-case rhythmpage">
            <div className="cp-cap"><b>B4 阶段进度覆写（.b4-stage-strip · 翠绿）</b><span>rhythm.css 跟随新规则</span></div>
            <dl className="b4-stage-strip">
              <div>
                <dt>当前阶段进度</dt>
                <dd>
                  <ScaleBar quiet label="阶段进度" valueText="阶段进度 64%" max={100} value={64} fill tone="role-3" ticks={[{ value: 0, text: "0%" }, { value: 100, text: "100%" }]} />
                </dd>
              </div>
              <div>
                <dt>下一个阶段</dt>
                <dd>
                  <strong className="b4-next-val">P2 成长阶段</strong>
                  <span className="b4-muted">第 4–6 月进入</span>
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </Panel>

      {/* 9. LevelStrip */}
      <Panel title="LevelStrip · 等级条" sub="8→5px / mini 6→4px · 选中格渐变 · 勾号与描边不变" className="cp-span-2">
        <div className="cp-grid">
          <div className="cp-case">
            <div className="cp-cap"><b>默认样式（描边未选 + 4 档金阶选中）</b><span>共享默认</span></div>
            <LevelStrip label="任务等级" levels={E1_LEVELS} selectedKeys={["L1", "L2", "L3"]} />
            <div className="cp-mini-row">
              <span className="cp-mini-item"><span>E2 迷你格（12×4px）：</span><LevelStrip variant="mini" quiet label="L3 档" levels={E1_LEVELS} selectedKeys={["L3"]} /></span>
              <span className="cp-mini-item"><span>五档迷你格：</span><LevelStrip variant="mini" quiet label="V4 档" levels={V_LEVELS} selectedKeys={["V1", "V2", "V3", "V4"]} /></span>
            </div>
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>E1 卡片等级格（.e1-product-levels）</b><span>共用 LevelStrip · --rd-soft-other 描边</span></div>
            <div className="e1-product-levels">
              <LevelStrip label="商品任务等级" levels={E1_LEVELS} selectedKeys={["L2", "L3"]} />
            </div>
          </div>
          <div className="cp-case cp-span-2">
            <div className="cp-cap"><b>C7 机器人团队等级覆写（.c7-rank-body · 角色三紫 chart-3）</b><span>rank.css 深色末端 100% 保对比</span></div>
            <div className="c7-rank-body">
              <LevelStrip quiet label="团队等级" levels={C7_RANKS.map((rank) => ({ key: rank, label: rank }))}
                selectedKeys={C7_RANKS.slice(0, C7_RANKS.indexOf(C7_CURRENT_RANK) + 1)} />
              <dl className="c7-rank-kv">
                <div><dt>当前等级</dt><dd><strong className="c7-rank-now">{C7_CURRENT_RANK}</strong></dd></div>
                <div><dt>等级来源</dt><dd>自动评估</dd></div>
              </dl>
            </div>
          </div>
        </div>
      </Panel>

      {/* 10. StepBar */}
      <Panel title="StepBar · 五档阶梯柱" sub="柱宽 24→14px · 0deg 底淡顶深金阶渐变 · 零轴与标记框不变" className="cp-span-2">
        <StepBar
          label="手机五档日收益"
          unit="USDT/天"
          items={[
            { key: "T1", label: "T1", name: "入门档", value: 0.12, valueText: "0.12", secondary: "4.0 UVT/天" },
            { key: "T2", label: "T2", name: "基础档", value: 0.24, valueText: "0.24", secondary: "8.0 UVT/天" },
            { key: "T3", label: "T3", name: "标准档", value: 0.36, valueText: "0.36", secondary: "12.5 UVT/天", mark: "当前引导档" },
            { key: "T4", label: "T4", name: "进阶档", value: 0.58, valueText: "0.58", secondary: "19.0 UVT/天" },
            { key: "T5", label: "T5", name: "旗舰档", value: 0.85, valueText: "0.85", secondary: "28.0 UVT/天" },
          ]}
        />
      </Panel>
    </div>
  );
}

function EdgeSpecimens() {
  const [alertSel, setAlertSel] = useState<string | null>("failed");

  return (
    <div className="cp-grid">
      {/* 1. ThresholdMeter 超红线 / 警戒 / 零值 */}
      <Panel title="ThresholdMeter · 超红线与零值" sub="单条淡实色（danger 用 --rd-rose-bar 混底）· 0 不画条">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>覆盖率跌破红线（danger）与警戒（warn）</b><span>B1 / B5 / J1 异常态</span></div>
            <ThresholdMeter
              label="覆盖率跌破红线与警戒对比"
              rows={[
                { key: "low", label: "跌破红线", value: 92.4, text: "92.4%", tone: "danger" },
                { key: "mid", label: "警戒区间", value: 132.0, text: "132.0%", tone: "warn" },
              ]}
              marks={[
                { key: "red", text: "红线 120%", value: 120, tone: "danger" },
                { key: "ok", text: "健康线 150%", value: 150, tone: "ok" },
              ]}
            />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>提现压力超红线（danger）与零值行</b><span>B5 告警 / 零值</span></div>
            <ThresholdMeter
              label="提现压力超红线与零值"
              rows={[
                { key: "over", label: "24h 压力超限", value: 46.8, text: "46.8%", tone: "danger" },
                { key: "warn", label: "超过提醒线", value: 26.5, text: "26.5%", tone: "warn" },
                { key: "zero", label: "昨日零提现", value: 0, text: "0.0%", tone: "ok" },
              ]}
              marks={[
                { key: "w", text: "提醒线 20%", value: 20, tone: "warn" },
                { key: "r", text: "红线 40%", value: 40, tone: "danger" },
              ]}
            />
          </div>
        </div>
      </Panel>

      {/* 2. TierBand 危险 / 关注 / 一年以上 */}
      <Panel title="TierBand · 危险、关注与一年以上" sub="当前档清晰区隔非当前标签底">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>危险档（可覆盖 5 天 · danger）</b><span>D3 告警态</span></div>
            <D3SafetyBand current="DANGER" coverDays={5} cumulativeDueUsdt={70000} />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>关注档（可覆盖 18 天 · warn）</b><span>D3 关注态</span></div>
            <D3SafetyBand current="WATCH" coverDays={18} cumulativeDueUsdt={70000} />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>正常档（可覆盖 1 年以上）</b><span>D3 封顶态</span></div>
            <D3SafetyBand current="NORMAL" coverDays={520} cumulativeDueUsdt={70000} />
          </div>
        </div>
      </Panel>

      {/* 3. Bars & ColumnChart 零值列与非选中降色 */}
      <Panel title="Bars · ColumnChart · 零值与非选中降色" sub="0 不画柱 · 规则 4 非选中辅助柱 ≥1.69:1">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>Bars · 含零值日（12-09、12-12、12-14 为 0）</b><span>单系列 14px</span></div>
            <Bars
              label="含零值的未来到期金额"
              height={88}
              series={[{ name: "到期应付", slot: 2 }]}
              rows={[
                { label: "12-08", values: [6800] },
                { label: "12-09", values: [0] },
                { label: "12-10", values: [4200] },
                { label: "12-11", values: [11500] },
                { label: "12-12", values: [0] },
                { label: "12-13", values: [3100] },
                { label: "12-14", values: [0] },
              ]}
              format={fmtUsdt}
            />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>ColumnChart · 每日资金流入与流出（万 USDT）</b><span>D3 · 12-02 无资金进出</span></div>
            <ColumnChart
              label="近 8 天资金流入和流出"
              height={112}
              series={[{ label: "流入", slot: 2 }, { label: "流出", slot: 4 }]}
              data={[
                { key: "12-01", tick: "12-01", values: [2.8, 1.9] },
                { key: "12-02", tick: "12-02", values: [0, 0] },
                { key: "12-03", tick: "12-03", values: [3.4, 2.2] },
                { key: "12-04", tick: "12-04", values: [4.6, 3.1] },
                { key: "12-05", tick: "12-05", values: [2.1, 1.65] },
                { key: "12-06", tick: "12-06", values: [3.9, 2.4] },
                { key: "12-07", tick: "12-07", values: [2.7, 1.8] },
                { key: "12-08", tick: "12-08", values: [3.2, 2.5] },
              ]}
              format={(n) => `${n.toFixed(2)} 万 USDT`}
              axisFormat={(n) => String(n)}
            />
          </div>
        </div>
      </Panel>

      {/* 4. SegmentBar / StatusDistributionBar / BarList 边界 */}
      <Panel title="构成条与排序条 · 极小段、零值与单类" sub="非零段 ≥4px · 0 与 null 不画条">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>StatusDistributionBar · 极小非零段 + 含 0 项 + 选中 danger</b><span>min-width: 4px</span></div>
            <StatusDistributionBar
              label="批次执行状态分布"
              selectedKey={alertSel}
              segments={[
                { key: "done", label: "已完成", value: 980, text: "980 批", tone: "done", onSelect: () => setAlertSel(alertSel === "done" ? null : "done") },
                { key: "pending", label: "待复核", value: 18, text: "18 批", tone: "warn", onSelect: () => setAlertSel(alertSel === "pending" ? null : "pending") },
                { key: "failed", label: "已失败", value: 2, text: "2 批", tone: "danger", onSelect: () => setAlertSel(alertSel === "failed" ? null : "failed") },
                { key: "cancel", label: "已取消", value: 0, text: "0 批", tone: "done" },
              ]}
            />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>StatusDistributionBar · 单一非零类自然收口</b><span>DP-62 / VS-49</span></div>
            <StatusDistributionBar
              label="单一状态收口"
              segments={[
                { key: "run", label: "运行中", value: 320, text: "320 台", tone: "ok" },
                { key: "stop", label: "已停用", value: 0, text: "0 台", tone: "done" },
              ]}
            />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>BarList · 极小值 / 0 / 样本过小 null</b><span>slot 4 品红</span></div>
            <BarList
              label="地区封锁命中"
              slot={4}
              rows={[
                { key: "r1", label: "高风险代理段", value: 640, text: "640 次" },
                { key: "r2", label: "异常 ASN 命中", value: 3, text: "3 次" },
                { key: "r3", label: "黑名单规则 B", value: 0, text: "0 次" },
                { key: "r4", label: "新启用地区 C", value: null, text: "样本过小" },
              ]}
            />
          </div>
        </div>
      </Panel>

      {/* 5. RatioBar & InlineMeter 告警与零值 */}
      <Panel title="RatioBar · InlineMeter · 告警、零值与满段" sub="0 只画淡轨道 · 单条淡实色（danger 用 --rd-rose-bar）">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>RatioBar 边界态（0% / 极小 / 警示 / 危险 / 满段 / 暂停）</b><span>F4 / G2 / H4 / K2 用法</span></div>
            <ul className="cp-ratio-list">
              <li><span>零使用（0/100）</span><RatioBar quiet label="零使用" value={0} total={100} valueText="0/100" tone="role-2" /><span className="cp-ratio-val">0 / 100</span></li>
              <li><span>极小值（1/200）</span><RatioBar quiet label="极小占比" value={1} total={200} valueText="1/200" tone="role-2" /><span className="cp-ratio-val">1 / 200</span></li>
              <li><span>临近上限（warn）</span><RatioBar quiet label="预算将尽" value={92} total={100} valueText="92%" tone="warn" /><span className="cp-ratio-val">92.0%</span></li>
              <li><span>高风险待处（danger）</span><RatioBar quiet label="高风险占比" value={76} total={100} valueText="76%" tone="danger" /><span className="cp-ratio-val">76.0%</span></li>
              <li><span>已满额（100%）</span><RatioBar quiet label="已用完" value={50} total={50} valueText="50/50" tone="ok" /><span className="cp-ratio-val">50 / 50</span></li>
              <li><span>已暂停（done）</span><RatioBar quiet label="暂停比例" value={35} total={100} valueText="35%" tone="done" /><span className="cp-ratio-val">35.0%</span></li>
            </ul>
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>InlineMeter · 0% / 100% / done / danger</b><span>表格行内状态</span></div>
            <ul className="cp-inline-list">
              <li><span>尚未开始</span><InlineMeter value={0} text="0%" tone="done" /></li>
              <li><span>条款确认（I5）<br />未确认 0 · 共 100 人</span><InlineMeter value={1} text="100.0%" tone="ok" /></li>
              <li><span>临期警示</span><InlineMeter value={0.94} text="0.94" tone="warn" /></li>
              <li><span>超限阻断</span><InlineMeter value={1} text="1.00" tone="danger" /></li>
            </ul>
          </div>
        </div>
      </Panel>

      {/* 6. ScaleBar 零值空心点 / 超区间 / 风险分三态 */}
      <Panel title="ScaleBar · 空心零点、超区间与风险分" sub="0 空心点 · 超上限满覆盖 · 两级分界">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>到账为 0（空心点）与超出预估上限（整段覆盖）</b><span>E5 边界态</span></div>
            <div className="cp-scale-row">
              <ScaleBar quiet label="零到账" valueText="已到账 0 USDT，预估 405 到 495" max={495} value={0} fill range={{ low: 405, high: 495 }} tone="role-2" ticks={[{ value: 0, text: "0" }, { value: 405, text: "405" }, { value: 495, text: "495" }]} />
              <span className="cp-scale-val">0 USDT</span>
            </div>
            <div className="cp-scale-row">
              <ScaleBar quiet label="超预估上限" valueText="已到账 560 USDT，预估 405 到 495" max={560} value={560} fill range={{ low: 405, high: 495 }} tone="role-2" ticks={[{ value: 0, text: "0" }, { value: 405, text: "405" }, { value: 495, text: "495" }, { value: 560, text: "560" }]} />
              <span className="cp-scale-val">560 USDT</span>
            </div>
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>风险分三态（ok / warn / danger）与 C6 两级锁定分界</b><span>K4 / C6 用法</span></div>
            <div className="cp-scale-row">
              <ScaleBar quiet compact label="常规风险分" valueText="22 分" max={100} value={22} fill tone="ok" />
              <span className="cp-scale-val">22 分 · 常规</span>
            </div>
            <div className="cp-scale-row">
              <ScaleBar quiet compact label="中风险分" valueText="64 分" max={100} value={64} fill tone="warn" />
              <span className="cp-scale-val">64 分 · 高优先</span>
            </div>
            <div className="cp-scale-row">
              <ScaleBar quiet compact label="高风险分" valueText="91 分" max={100} value={91} fill tone="danger" />
              <span className="cp-scale-val">91 分 · 加强审核</span>
            </div>
            <ScaleBar
              quiet
              label="注册锁定次数分界"
              valueText="正常 0 到 3，警告 3 到 6，封锁 6 到 10"
              max={10}
              bands={{ labels: ["正常", "警告", "封锁"], marks: [{ value: 3, text: "3 次" }, { value: 6, text: "6 次" }] }}
            />
          </div>
        </div>
      </Panel>

      {/* 7. LevelStrip & StepBar 边界 */}
      <Panel title="LevelStrip · StepBar · 未选、内舱覆写与含零档" sub="0 档不画柱、数字弱化 · 内舱淡面未选格" className="cp-span-2">
        <div className="cp-grid">
          <div className="cp-case">
            <div className="cp-cap"><b>LevelStrip · 全未选（合法描边）与全选 5 档</b><span>E1 / E2 边界</span></div>
            <LevelStrip label="未配置等级" levels={E1_LEVELS} selectedKeys={[]} />
            <LevelStrip label="全选等级" levels={V_LEVELS} selectedKeys={["V1", "V2", "V3", "V4", "V5"]} />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>E1 草稿预览内舱（.e1-draft-preview）</b><span>共用 LevelStrip · 内舱 ≥3:1 描边</span></div>
            <div className="e1-draft-preview">
              <LevelStrip label="草稿任务等级" levels={E1_LEVELS} selectedKeys={["L1", "L4"]} />
            </div>
          </div>
          <div className="cp-case cp-span-2">
            <div className="cp-cap"><b>StepBar · 4 档含零值档（L4 为 0 不画柱）</b><span>F4 / H5 边界态</span></div>
            <StepBar
              label="四档大使票数"
              unit="张"
              items={[
                { key: "A1", label: "L1", name: "初级", value: 120, valueText: "120", secondary: fmtPeople(48) },
                { key: "A2", label: "L2", name: "中级", value: 260, valueText: "260", secondary: fmtPeople(94), mark: "当前主档" },
                { key: "A3", label: "L3", name: "高级", value: 410, valueText: "410", secondary: fmtPeople(132) },
                { key: "A4", label: "L4", name: "旗舰", value: 0, valueText: "0", secondary: fmtPeople(0) },
              ]}
            />
          </div>
        </div>
      </Panel>
    </div>
  );
}

const I2_DIST_ITEMS = ([
  { key: "withdrawal", name: "提现到账" },
  { key: "genesis", name: "Genesis 成交" },
  { key: "vrank", name: "V 等级晋升" },
  { key: "newUsers", name: "每小时新增用户" },
  { key: "aiClient", name: "AI 客户消费" },
] as const).map(({ key, name }) => ({ key, name: operatorCopyText(name) }));

const I2_DIST_VALUES = { withdrawal: "34", genesis: "26", vrank: "18", newUsers: "13", aiClient: "9" };

function i2Items(values: Record<string, string>) {
  return I2_DIST_ITEMS.map(({ key, name }) => ({
    key,
    name,
    pct: Number(values[key] || 0),
  }));
}

const L2_FUNNEL_ROWS: readonly FunnelRow[] = [
  { stage: "注册完成", users: 12480, cvr: null, lc: "L1", color: "var(--rd-chart-3)" },
  { stage: "首次购机", users: 4120, cvr: 33.0, lc: "L2", color: "var(--rd-chart-3)" },
  { stage: "锁定计划", users: 988, cvr: 24.0, lc: "L3", color: "var(--rd-chart-3)" },
  { stage: "发起提现", users: 612, cvr: 61.9, lc: "L4", color: "var(--rd-chart-3)" },
];

const L3_PARTS: readonly MaturityPart[] = [
  { key: "withdraw", name: "待处理提现", slot: 2 },
  { key: "interest", name: "到期质押本息", slot: 3 },
  { key: "genesis", name: "创世节点收益", slot: 1 },
];

const L3_GROUPS: readonly MaturityGroup[] = [
  { key: "w1", label: "未来 1–7 天", days: 7, values: [48200, 62400, 29500] },
  { key: "w2", label: "未来 8–14 天", days: 7, values: [21500, 84100, 31200] },
  { key: "w3", label: "未来 15–21 天", days: 7, values: [12000, 51800, 28400] },
  { key: "w4", label: "未来 22–30 天", days: 9, values: [6800, 39200, 24100] },
];

const L3_EXPLAIN: Record<string, string> = {
  withdraw: "当前已提交待放行或处理中的提现本金。",
  interest: "未来 30 天内到期的质押本金与应付收益。",
  genesis: "未来 30 天内预计结算的创世节点收益。",
};

const L7_REG_SERIES: readonly [L7SeriesDef, L7SeriesDef, L7SeriesDef, L7SeriesDef] = [
  { key: "ios", label: "iOS", color: L7_SLOT.ios, unit: "人" },
  { key: "android", label: "Android", color: L7_SLOT.android, unit: "人" },
  { key: "h5", label: "H5", color: L7_SLOT.h5, unit: "人" },
  { key: "other", label: "其他", color: L7_SLOT.appUnknown, unit: "人" },
];

const L7_ROWS: readonly L7Row[] = [
  { from: "2026-12-01", to: "2026-12-01", h5Clicks: null, websiteClicks: null, firstOpens: null, registrations: { ios: 142, android: 196, h5: 84, appUnknown: 16, unknown: 12, total: 450 } },
  { from: "2026-12-02", to: "2026-12-02", h5Clicks: null, websiteClicks: null, firstOpens: null, registrations: { ios: 118, android: 164, h5: 62, appUnknown: 11, unknown: 9, total: 364 } },
  { from: "2026-12-03", to: "2026-12-03", h5Clicks: null, websiteClicks: null, firstOpens: null, registrations: { ios: 185, android: 238, h5: 94, appUnknown: 18, unknown: 14, total: 549 } },
  { from: "2026-12-04", to: "2026-12-04", h5Clicks: null, websiteClicks: null, firstOpens: null, registrations: { ios: 164, android: 210, h5: 76, appUnknown: 12, unknown: 10, total: 472 } },
  { from: "2026-12-05", to: "2026-12-05", h5Clicks: null, websiteClicks: null, firstOpens: null, registrations: { ios: 132, android: 175, h5: 68, appUnknown: 10, unknown: 8, total: 393 } },
  { from: "2026-12-06", to: "2026-12-06", h5Clicks: null, websiteClicks: null, firstOpens: null, registrations: { ios: 198, android: 262, h5: 108, appUnknown: 22, unknown: 15, total: 605 } },
  { from: "2026-12-07", to: "2026-12-07", h5Clicks: null, websiteClicks: null, firstOpens: null, registrations: { ios: 176, android: 228, h5: 92, appUnknown: 14, unknown: 11, total: 521 } },
  { from: "2026-12-08", to: "2026-12-08", h5Clicks: null, websiteClicks: null, firstOpens: null, registrations: { ios: 154, android: 202, h5: 80, appUnknown: 13, unknown: 9, total: 458 } },
  { from: "2026-12-09", to: "2026-12-09", h5Clicks: null, websiteClicks: null, firstOpens: null, registrations: { ios: 96, android: 134, h5: 48, appUnknown: 9, unknown: 6, total: 293 } },
];

function PagesSpecimens() {
  const [i2Values, setI2Values] = useState<Record<string, string>>(I2_DIST_VALUES);
  const [l2Selected, setL2Selected] = useState(2);
  const i2ReadoutItems = i2Items(i2Values);
  const i2View = buildI2DistView(i2ReadoutItems);
  const i2HasNoSourcePositive = i2ReadoutItems.some((item) => item.key === NO_SOURCE && item.pct > 0);
  const i2Caption = i2View.singleText
    ? "只有 1 类为正 · 不画构成条"
    : i2View.folded
      ? i2HasNoSourcePositive
        ? `前 ${i2View.keptCount} 类、其他 ${i2View.restCount} 类与无数据源 · 可展开明细`
        : `前 ${i2View.keptCount} 类与其他 ${i2View.restCount} 类 · 可展开明细`
      : i2View.positiveCount === 0
        ? "当前全部为 0%"
        : `${i2View.positiveCount} 类为正 · 直接具名，无「其他」`;

  return (
    <div className="cp-grid">
      {/* 1. F3 A/B 镜像配对 SVG 条 */}
      <Panel title="F3 · F3PairBar（A/B 镜像配对条）" sub="8→5px · 淡轨道 + 左右镜像青色渐变 · 保留匹配量、剩余与门槛线">
        <div className="f3-page cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>A 组小于 B 组（双边均过门槛 5,000）</b><span>A 8,400 / B 14,200 USDT</span></div>
            <div className="f3-pair-cell">
              <span className="f3-pair-num" data-small="">8,400</span>
              <F3PairBar a={8400} b={14200} max={14200} threshold={5000} label="A 组 8,400 USDT，B 组 14,200 USDT" />
              <span className="f3-pair-num">14,200</span>
            </div>
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>B 组未过门槛（门槛 5,000）</b><span>A 9,800 / B 3,200 USDT</span></div>
            <div className="f3-pair-cell">
              <span className="f3-pair-num">9,800</span>
              <F3PairBar a={9800} b={3200} max={9800} threshold={5000} label="A 组 9,800 USDT，B 组 3,200 USDT" />
              <span className="f3-pair-num" data-small="">3,200</span>
            </div>
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>两组相等（完全匹配）</b><span>A 6,500 / B 6,500 USDT</span></div>
            <div className="f3-pair-cell">
              <span className="f3-pair-num">6,500</span>
              <F3PairBar a={6500} b={6500} max={6500} threshold={5000} label="A 组 6,500 USDT，B 组 6,500 USDT" />
              <span className="f3-pair-num">6,500</span>
            </div>
          </div>
        </div>
      </Panel>

      {/* 2. I2 概率调节器 */}
      <Panel title="I2 · DistEditor（可拖概率调节器）" sub="16→10px · 5 槽位 SVG 渐变对齐 SegmentBar · 拖柄/焦点/键盘不变">
        <div className="cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>五类事件概率可拖条（slot 1/2/3/4/other）</b><span>合计 {I2_DIST_ITEMS.reduce((sum, item) => sum + Number(i2Values[item.key] || 0), 0)}% · 5 类可拖</span></div>
            <DistEditor items={I2_DIST_ITEMS} values={i2Values} onChange={setI2Values} />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>五类事件概率构成（SegmentBar）</b><span>{i2Caption}</span></div>
            <I2DistReadout label="五类事件概率概览" items={i2ReadoutItems} />
          </div>
        </div>
      </Panel>

      {/* 3. H3 首日奖励时长带 */}
      <Panel title="H3 · DayOneTimeline（首日奖励时长带）" sub="10→6px · 全额实色品红渐变 / 宽限 135° 品红斜纹 / 过期 6px 虚线" className="cp-span-2">
        <div className="h3-page cp-grid">
          <div className="cp-case">
            <div className="cp-cap"><b>三段：24h 全额 + 48h 宽限（共 72h）+ 过期</b><span>三段区分清晰</span></div>
            <DayOneTimeline triReward="120/60/0" eligibilityHours="72" />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>两段：24h 全额 + 过期（无宽限）</b><span>边界态</span></div>
            <DayOneTimeline triReward="120/60/0" eligibilityHours="24" />
          </div>
        </div>
      </Panel>

      {/* 4. L2 四步转化漏斗 */}
      <Panel title="L2 · StepFunnel（四步转化漏斗）" sub="32→14px 条 / 18px 淡轨道 · slot 3 紫色渐变 · 保留最低转化提示与选中态">
        <div className="l2-page">
          <StepFunnel
            funnel={L2_FUNNEL_ROWS}
            selected={l2Selected}
            onSelect={setL2Selected}
            disabled={false}
            lowest={2}
            panelId="cp-l2-panel"
          />
        </div>
      </Panel>

      {/* 5. L3 财务到期条 */}
      <Panel title="L3 · DueBars & MaturityGroups（到期分项与四段堆叠）" sub="12→6px · 淡轨道 · 单条淡实色 / 分段淡渐变 · slot 2/3/1">
        <div className="l3-page cp-stack">
          <div className="cp-case">
            <div className="cp-cap"><b>DueBars · 按类别到期金额</b><span>单条淡实色（65% 混轨道底）</span></div>
            <DueBars parts={L3_PARTS} values={[88500, 237500, 113200]} digits={0} explain={L3_EXPLAIN} />
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>MaturityGroups · 未来 30 天四段堆叠</b><span>Rule 2 分段渐变</span></div>
            <MaturityGroups parts={L3_PARTS} groups={L3_GROUPS} />
          </div>
        </div>
      </Panel>

      {/* 6. L7 构成条与注册叠柱 */}
      <Panel title="L7 · L7DistBar & L7StackedBarChart（构成条与注册叠柱）" sub="构成条 6px · 叠柱 14px · 未完整当天用斜纹区分" className="cp-span-2">
        <div className="cp-grid">
          <div className="cp-case">
            <div className="cp-cap"><b>L7DistBar · H5 / 官网 / 注册构成（slot 3/2/1/other）</b><span>Rule 2 渐变</span></div>
            <div className="cp-l7-bars">
              <L7DistBar
                label="H5 下载点击"
                segments={[
                  { key: "ios", label: "iOS", value: 1240, color: L7_SLOT.ios },
                  { key: "android", label: "Android", value: 1860, color: L7_SLOT.android },
                  { key: "official", label: "去官网", value: 420, color: L7_SLOT.official },
                ]}
              />
              <L7DistBar
                label="注册构成"
                segments={[
                  { key: "ios", label: "iOS", value: 1365, color: L7_SLOT.ios },
                  { key: "android", label: "Android", value: 1809, color: L7_SLOT.android },
                  { key: "h5", label: "H5", value: 702, color: L7_SLOT.h5 },
                  { key: "other", label: "其他", value: 229, color: L7_SLOT.appUnknown },
                ]}
              />
            </div>
          </div>
          <div className="cp-case">
            <div className="cp-cap"><b>L7StackedBarChart · 近 9 天分端注册（12-09 为未完整当天）</b><span>末柱 .l7-bar-today</span></div>
            <div className="cp-l7-chart">
              <L7StackedBarChart
                rows={L7_ROWS}
                series={L7_REG_SERIES}
                granularity="day"
                today="2026-12-09"
                partialClock="15:30"
                ariaLabel="近 9 天各端注册叠柱"
              />
            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
}

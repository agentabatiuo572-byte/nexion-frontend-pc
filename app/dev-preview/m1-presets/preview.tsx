"use client";

/**
 * M1 列组合按钮 & 「我的数据」合并期间业绩面板开发样张页（/dev-preview/m1-presets）。
 * 仅在 next dev 下可访问，不发任何真实请求。
 * 网址参数：
 * - theme=light|dark
 * - state=data|uvt|delayed|loading|error（控制下方期间业绩面板初始展示态）
 */
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Columns3, RotateCcw } from "lucide-react";
import {
  Button,
  PageHeader,
  Panel,
  RdPage,
  Segments,
  type SelectOption,
} from "@/app/components/rd";
import { Sidebar } from "@/app/components/shell/sidebar";
import { TopBar } from "@/app/components/shell/topbar";
import { CONSOLE_NAV } from "@/lib/nav/console-nav";
import { devicePreset } from "@/app/components/domain-views/m-tabs/m1-customer-columns";
import { previewDeviceCapability } from "../support-home/customer-device-fixtures";
import {
  CustomerPresets,
  type CustomerPresetActive,
  type CustomerPresetOption,
} from "@/app/components/domain-views/m-tabs/customer-presets";
import {
  MergedPeriodPerfPanel,
  type PeriodPerfCurrency,
  type PeriodPerfCurrentOverview,
  type PeriodPerfFirstSources,
} from "@/app/components/domain-views/m-tabs/period-perf-merged";
import type { PeriodPerf } from "@/app/components/domain-views/m-tabs/perf-view";
import "@/app/components/domain-views/m-domain.css";
import "./preview.css";

const PANEL_STATES = ["data", "uvt", "delayed", "loading", "error"] as const;
type PanelStateName = (typeof PANEL_STATES)[number];

const COLUMN_LABEL: Readonly<Record<string, string>> = {
  maintStatus: "维护状态",
  activeWindow: "近 30 天活跃",
  availableBalance: "可用余额",
  totalDeposit: "累计充值",
  totalWithdraw: "累计提现",
  withdrawing: "提现中",
  teamAmount: "团队订单额",
  directTeam: "直接邀请",
  indirectTeam: "间接邀请",
  firstSevenTeam: "第 1–7 层",
  selfPayment: "本人付费",
  heldDevices: "持有设备",
  onlineDevices: "在网设备",
};

/** 场景 1：当前两张 M1 表（「我的客户」、管理「客户」）——只有团队可选列，服务/资金做不出差别会自动不出现。 */
const FISSION_ONLY_CANDIDATES: readonly CustomerPresetOption[] = [
  { key: "service", label: "服务", columns: [] },
  { key: "funds", label: "资金", columns: [] },
  {
    key: "fission",
    label: "裂变",
    columns: ["teamAmount", "directTeam", "indirectTeam", "firstSevenTeam", "selfPayment"],
    title: "开启团队裂变 5 个可选列",
  },
  {
    ...devicePreset(previewDeviceCapability(true)),
    title: "设备可选列（持有设备、在网）等待后端 B311 交付后开放",
  },
];

/** 场景 2：未来扩展更多可选列后的多组合样本（4 个组合各有差别）。 */
const MULTI_PRESETS: readonly CustomerPresetOption[] = [
  { key: "service", label: "服务", columns: ["maintStatus", "activeWindow"] },
  { key: "funds", label: "资金", columns: ["availableBalance", "totalDeposit", "totalWithdraw", "withdrawing"] },
  {
    key: "fission",
    label: "裂变",
    columns: ["teamAmount", "directTeam", "indirectTeam", "firstSevenTeam", "selfPayment"],
  },
  devicePreset(previewDeviceCapability(false)),
];

/** 场景 3：自定义（手动增减列）的候选组合。 */
const CUSTOM_PRESETS: readonly CustomerPresetOption[] = [
  { key: "service", label: "服务", columns: ["maintStatus", "activeWindow"] },
  { key: "funds", label: "资金", columns: ["availableBalance", "totalDeposit", "totalWithdraw", "withdrawing"] },
  {
    key: "fission",
    label: "裂变",
    columns: ["teamAmount", "directTeam", "indirectTeam", "firstSevenTeam", "selfPayment"],
  },
];

/** 场景 4：多组合中「设备」暂未开放（B311 前）。 */
const DEVICES_UNAVAILABLE_PRESETS: readonly CustomerPresetOption[] = [
  { key: "service", label: "服务", columns: ["maintStatus", "activeWindow"] },
  { key: "funds", label: "资金", columns: ["availableBalance", "totalDeposit", "totalWithdraw", "withdrawing"] },
  {
    key: "fission",
    label: "裂变",
    columns: ["teamAmount", "directTeam", "indirectTeam", "firstSevenTeam", "selfPayment"],
  },
  {
    ...devicePreset(previewDeviceCapability(true)),
    title: "设备列等待后端 B311 交付后开放",
  },
];

const MONTH_OPTIONS: readonly SelectOption[] = [
  { value: "2026-12", label: "2026-12" },
  { value: "2026-11", label: "2026-11" },
  { value: "2026-10", label: "2026-10" },
];

interface MonthFixture {
  perf: PeriodPerf;
  firstSources: Record<PeriodPerfCurrency, PeriodPerfFirstSources>;
  asOf: string;
  delayedAsOf: string;
}

const MONTH_FIXTURES: Readonly<Record<string, MonthFixture>> = {
  "2026-12": {
    asOf: "2026-12-16T14:20:00+08:00",
    delayedAsOf: "2026-12-16T14:06:00+08:00",
    perf: {
      totals: {
        amount: { state: "complete", value: "18420.75" },
        inflow: { state: "complete", value: "31900" },
        withdrawal: { state: "complete", value: "13479.25" },
      },
      first: { state: "complete", value: 27 },
      firstSplit: { deposits: 18, purchases: 9 },
      inflow: [
        { label: "链上充值", value: { state: "complete", value: "19400" } },
        { label: "越南银行卡充值", value: { state: "complete", value: "7300" } },
        { label: "购机直接付款", value: { state: "complete", value: "5520" } },
        { label: "其中本期更正", value: { state: "complete", value: "-320" }, sub: true },
      ],
      withdrawals: [
        {
          label: "TRC20",
          walletDebited: { state: "complete", value: "10200" },
          fee: { state: "complete", value: "20.4" },
          received: { state: "complete", value: "10179.6" },
        },
        {
          label: "BEP20",
          walletDebited: { state: "complete", value: "3279.25" },
          fee: { state: "complete", value: "6.5" },
          received: { state: "complete", value: "3272.75" },
        },
      ],
    },
    firstSources: {
      USDT: {
        deposits: { confirmed: "16840.5", observed: "16840.5" },
        purchases: { confirmed: "9600", observed: "9600" },
      },
      UVT: {
        deposits: { confirmed: "4250", observed: "4250" },
        purchases: { confirmed: "1820.5", observed: "1820.5" },
      },
    },
  },
  "2026-11": {
    asOf: "2026-12-01T00:05:00+08:00",
    delayedAsOf: "2026-11-30T23:48:00+08:00",
    perf: {
      totals: {
        amount: { state: "complete", value: "14260.4" },
        inflow: { state: "complete", value: "25810.4" },
        withdrawal: { state: "complete", value: "11550" },
      },
      first: { state: "complete", value: 21 },
      firstSplit: { deposits: 14, purchases: 7 },
      inflow: [
        { label: "链上充值", value: { state: "complete", value: "15210.4" } },
        { label: "越南银行卡充值", value: { state: "complete", value: "6400" } },
        { label: "购机直接付款", value: { state: "complete", value: "4200" } },
        { label: "其中本期更正", value: { state: "complete", value: "0" }, sub: true },
      ],
      withdrawals: [
        {
          label: "TRC20",
          walletDebited: { state: "complete", value: "8950" },
          fee: { state: "complete", value: "17.9" },
          received: { state: "complete", value: "8932.1" },
        },
        {
          label: "BEP20",
          walletDebited: { state: "complete", value: "2600" },
          fee: { state: "complete", value: "5.2" },
          received: { state: "complete", value: "2594.8" },
        },
      ],
    },
    firstSources: {
      USDT: {
        deposits: { confirmed: "12480", observed: "12480" },
        purchases: { confirmed: "7200", observed: "7200" },
      },
      UVT: {
        deposits: { confirmed: "3120", observed: "3120" },
        purchases: { confirmed: "1200", observed: "1200" },
      },
    },
  },
  "2026-10": {
    asOf: "2026-11-01T00:05:00+08:00",
    delayedAsOf: "2026-10-31T23:50:00+08:00",
    perf: {
      totals: {
        amount: { state: "complete", value: "-2310.4" },
        inflow: { state: "complete", value: "9120" },
        withdrawal: { state: "complete", value: "11430.4" },
      },
      first: { state: "complete", value: 8 },
      firstSplit: { deposits: 5, purchases: 3 },
      inflow: [
        { label: "链上充值", value: { state: "complete", value: "5420" } },
        { label: "越南银行卡充值", value: { state: "complete", value: "1900" } },
        { label: "购机直接付款", value: { state: "complete", value: "1800" } },
        { label: "其中本期更正", value: { state: "complete", value: "0" }, sub: true },
      ],
      withdrawals: [
        {
          label: "TRC20",
          walletDebited: { state: "complete", value: "9230.4" },
          fee: { state: "complete", value: "18.4" },
          received: { state: "complete", value: "9212" },
        },
        {
          label: "BEP20",
          walletDebited: { state: "complete", value: "2200" },
          fee: { state: "complete", value: "4.4" },
          received: { state: "complete", value: "2195.6" },
        },
      ],
    },
    firstSources: {
      USDT: {
        deposits: { confirmed: "4800", observed: "4800" },
        purchases: { confirmed: "3600", observed: "3600" },
      },
      UVT: {
        deposits: { confirmed: "0", observed: "0" },
        purchases: { confirmed: "600", observed: "600" },
      },
    },
  },
};

const CURRENT_STOCK_FIXTURE: PeriodPerfCurrentOverview = {
  bound: { confirmed: 186, observed: 186 },
  active: { confirmed: 64, observed: 64 },
  activityWindowDays: 30,
  asOf: "2026-12-16T14:18:00+08:00",
};

function renderColumnTags(columns: readonly string[]) {
  if (columns.length === 0) {
    return <span className="m1pv-col-tag">仅固定列</span>;
  }
  return columns.map((key) => (
    <span key={key} className="m1pv-col-tag">
      {COLUMN_LABEL[key] ?? key}
    </span>
  ));
}

export function M1PresetsPreview() {
  const searchParams = useSearchParams();
  const rawTheme = searchParams.get("theme");
  const rawState = searchParams.get("state") ?? "";
  const urlState: PanelStateName = (PANEL_STATES as readonly string[]).includes(rawState)
    ? (rawState as PanelStateName)
    : "data";

  const [theme, setTheme] = useState<"light" | "dark">(rawTheme === "dark" ? "dark" : "light");
  const [panelState, setPanelState] = useState<PanelStateName>(urlState);
  const [month, setMonth] = useState("2026-12");
  const [currency, setCurrency] = useState<PeriodPerfCurrency>(urlState === "uvt" ? "UVT" : "USDT");

  // 4 个列组合样本各自的交互态
  const [onlyFissionActive, setOnlyFissionActive] = useState<CustomerPresetActive>("fission");
  const [multiActive, setMultiActive] = useState<CustomerPresetActive>("funds");
  const [customActive, setCustomActive] = useState<CustomerPresetActive>("custom");
  const [devicesUnavailActive, setDevicesUnavailActive] = useState<CustomerPresetActive>("fission");
  const [actionLog, setActionLog] = useState<string>("");

  useEffect(() => {
    if (rawTheme === "light" || rawTheme === "dark") {
      setTheme(rawTheme);
    }
  }, [rawTheme]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    setPanelState(urlState);
    if (urlState === "uvt") setCurrency("UVT");
    else if (urlState === "data") setCurrency("USDT");
  }, [urlState]);

  const switchTheme = (next: "light" | "dark") => {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    const params = new URLSearchParams(window.location.search);
    params.set("theme", next);
    window.history.replaceState(null, "", `?${params.toString()}`);
  };

  const switchPanelState = (next: PanelStateName) => {
    setPanelState(next);
    if (next === "uvt") setCurrency("UVT");
    else if (next === "data" || next === "delayed") setCurrency("USDT");
    const params = new URLSearchParams(window.location.search);
    params.set("state", next);
    params.set("theme", theme);
    window.history.replaceState(null, "", `?${params.toString()}`);
  };

  const fixture = MONTH_FIXTURES[month] ?? MONTH_FIXTURES["2026-12"];

  const activeMultiCols =
    MULTI_PRESETS.find((item) => item.key === multiActive)?.columns ?? [];
  const activeCustomCols =
    customActive === "custom"
      ? ["teamAmount", "directTeam", "withdrawing"]
      : (CUSTOM_PRESETS.find((item) => item.key === customActive)?.columns ?? []);
  const activeDevicesUnavailCols =
    DEVICES_UNAVAILABLE_PRESETS.find((item) => item.key === devicesUnavailActive)?.columns ?? [];

  return (
    <div className="m1pv-shell" data-theme={theme}>
      <div style={{ gridColumn: 1, gridRow: "1 / span 2", minWidth: 0 }}>
        <Sidebar
          role="superadmin"
          domains={CONSOLE_NAV}
          collapsed={false}
          expanded={["M"]}
          servicePending={6}
        />
      </div>
      <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
        <TopBar
          role="superadmin"
          operator="林小雨"
          domains={CONSOLE_NAV}
          authorities={[]}
          servicePending={6}
        />
      </div>
      <main className="m1pv-main">
        <div className="content-shell">
          <RdPage>
            <div className="m1pv-stack">
              <PageHeader
                title="M1 列组合按钮与期间业绩面板"
                summary="纯展示组件开发样张 · CustomerPresets（4 态）与 MergedPeriodPerfPanel（5 态）"
                actions={
                  <div className="m1pv-bar-actions" data-hd-ignore="">
                    <Segments
                      label="预览主题"
                      value={theme}
                      onChange={(next) => switchTheme(next as "light" | "dark")}
                      items={[
                        { value: "light", label: "暖纸浅色" },
                        { value: "dark", label: "曜石深色" },
                      ]}
                    />
                  </div>
                }
              />

              {/* 1. 列组合按钮：全部 4 态 */}
              <Panel
                title="列组合按钮 · CustomerPresets"
                icon={Columns3}
                tone="role-3"
                sub="仅切换表的可选列，不解锁固定列；无差别的组合自动不出现"
              >
                <div className="m1pv-preset-grid">
                  {/* 态 1：只有裂变 */}
                  <div className="m1pv-case">
                    <div className="m1pv-case-hd">
                      <b>1. 只有裂变（当前 M1 两张表真实态）</b>
                      <span>服务 / 资金无可选列差别，自动不出现</span>
                    </div>
                    <div className="m1pv-toolbar">
                      <CustomerPresets
                        showLabel
                        presets={FISSION_ONLY_CANDIDATES}
                        active={onlyFissionActive}
                        onApply={(preset) => {
                          setOnlyFissionActive((prev) => (prev === preset.key ? null : preset.key));
                          setActionLog(
                            `[只有裂变] onApply(${preset.key}) → 开启列：${preset.columns.join(", ")}`,
                          );
                        }}
                      />
                      <span className="m1pv-toolbar-meta">
                        显示更多列 · 已选 {onlyFissionActive === "fission" ? 5 : 0}
                      </span>
                    </div>
                    <div className="m1pv-cols-line">
                      <span>当前开启可选列：</span>
                      {renderColumnTags(
                        onlyFissionActive === "fission"
                          ? FISSION_ONLY_CANDIDATES[2].columns
                          : [],
                      )}
                    </div>
                  </div>

                  {/* 态 2：多个组合 */}
                  <div className="m1pv-case">
                    <div className="m1pv-case-hd">
                      <b>2. 多个组合（未来扩展列样本 · 可点击切换）</b>
                      <span>4 组各有不同可选列集合</span>
                    </div>
                    <div className="m1pv-toolbar">
                      <CustomerPresets
                        showLabel
                        presets={MULTI_PRESETS}
                        active={multiActive}
                        onApply={(preset) => {
                          setMultiActive(preset.key);
                          setActionLog(
                            `[多个组合] onApply(${preset.key}) → 开启列：${preset.columns.join(", ")}`,
                          );
                        }}
                      />
                      <span className="m1pv-toolbar-meta">
                        显示更多列 · 已选 {activeMultiCols.length}
                      </span>
                    </div>
                    <div className="m1pv-cols-line">
                      <span>当前开启可选列：</span>
                      {renderColumnTags(activeMultiCols)}
                    </div>
                  </div>

                  {/* 态 3：自定义 */}
                  <div className="m1pv-case">
                    <div className="m1pv-case-hd">
                      <b>3. 自定义（手动增减可选列）</b>
                      <span>
                        {customActive === "custom"
                          ? "无组合高亮，标「自定义」；点组合可切回"
                          : `已切回「${CUSTOM_PRESETS.find((p) => p.key === customActive)?.label ?? ""}」组合`}
                      </span>
                    </div>
                    <div className="m1pv-toolbar">
                      <CustomerPresets
                        showLabel
                        presets={CUSTOM_PRESETS}
                        active={customActive}
                        onApply={(preset) => {
                          setCustomActive(preset.key);
                          setActionLog(`[自定义样本] 点选组合 onApply(${preset.key})，退出自定义态`);
                        }}
                      />
                      {customActive !== "custom" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<RotateCcw size={13} aria-hidden />}
                          onClick={() => setCustomActive("custom")}
                        >
                          恢复自定义
                        </Button>
                      ) : (
                        <span className="m1pv-toolbar-meta">显示更多列 · 已选 3</span>
                      )}
                    </div>
                    <div className="m1pv-cols-line">
                      <span>当前开启可选列：</span>
                      {renderColumnTags(activeCustomCols)}
                    </div>
                  </div>

                  {/* 态 4：设备暂未开放 */}
                  <div className="m1pv-case">
                    <div className="m1pv-case-hd">
                      <b>4. 设备暂未开放（B311 交付前）</b>
                      <span>「设备」带「暂未开放」徽章且不可点</span>
                    </div>
                    <div className="m1pv-toolbar">
                      <CustomerPresets
                        showLabel
                        presets={DEVICES_UNAVAILABLE_PRESETS}
                        active={devicesUnavailActive}
                        onApply={(preset) => {
                          setDevicesUnavailActive(preset.key);
                          setActionLog(`[设备未开放样本] onApply(${preset.key})`);
                        }}
                      />
                      <span className="m1pv-toolbar-meta">
                        显示更多列 · 已选 {activeDevicesUnavailCols.length}
                      </span>
                    </div>
                    <div className="m1pv-cols-line">
                      <span>当前开启可选列：</span>
                      {renderColumnTags(activeDevicesUnavailCols)}
                    </div>
                  </div>
                </div>
              </Panel>

              {/* 2. 合并后的期间业绩面板：全部 5 态切换 */}
              <div className="m1pv-section-bar">
                <div className="m1pv-section-title">
                  <h2>合并后的期间业绩面板 · MergedPeriodPerfPanel</h2>
                  <span>「我的数据」PeriodPerfPanel + 原工作台 primarySummary 合成一块</span>
                </div>
                <div data-hd-ignore="">
                  <Segments
                    label="期间业绩面板状态"
                    value={panelState}
                    onChange={(next) => switchPanelState(next as PanelStateName)}
                    items={[
                      { value: "data", label: "有数据" },
                      { value: "uvt", label: "UVT" },
                      { value: "delayed", label: "延迟提示" },
                      { value: "loading", label: "加载" },
                      { value: "error", label: "失败" },
                    ]}
                  />
                </div>
              </div>

              <MergedPeriodPerfPanel
                perf={fixture.perf}
                month={month}
                monthOptions={MONTH_OPTIONS}
                onMonthChange={(nextMonth) => {
                  setMonth(nextMonth);
                  setActionLog(`[期间业绩] 切换自然月 → ${nextMonth}`);
                }}
                currency={currency}
                onCurrencyChange={(nextCurrency) => {
                  setCurrency(nextCurrency);
                  if (panelState === "data" && nextCurrency === "UVT") setPanelState("uvt");
                  else if (panelState === "uvt" && nextCurrency === "USDT") setPanelState("data");
                  setActionLog(`[期间业绩] 切换币种 → ${nextCurrency}`);
                }}
                asOf={panelState === "delayed" ? fixture.delayedAsOf : fixture.asOf}
                delayed={panelState === "delayed"}
                onRefresh={() => setActionLog("[期间业绩] 点击延迟提示里的「刷新」")}
                status={
                  panelState === "loading"
                    ? "loading"
                    : panelState === "error"
                      ? {
                          title: "期间业绩加载失败",
                          error: "统计服务暂时无法确认，请稍后重试。",
                          onRetry: () => {
                            setPanelState("data");
                            setActionLog("[期间业绩] 点击「重试」，已切回有数据态");
                          },
                        }
                      : undefined
                }
                onDetail={() => setActionLog(`[期间业绩] 打开业绩额明细抽屉（${month} · USDT）`)}
                firstSources={fixture.firstSources[currency]}
                onOpenFirstSource={(source) =>
                  setActionLog(
                    `[期间业绩] 打开首充来源明细抽屉：${source === "FIRST_DEPOSITS" ? "充值首充" : "付费购机首充"}（${month} · ${currency}）`,
                  )
                }
                current={CURRENT_STOCK_FIXTURE}
                onDrillBound={() =>
                  setActionLog("[三项钻取 1/3] 当前本人绑定 → 跳转我的客户（已绑定 · 全部）")
                }
                onDrillActive={() =>
                  setActionLog("[三项钻取 2/3] 近 30 天活跃 → 跳转活跃统计（当前统计期活跃）")
                }
                onDrillFirstCharge={() =>
                  setActionLog(`[三项钻取 3/3] 期间首充 → 跳转客户统计（${month} · 已首充）`)
                }
              />

              {actionLog && (
                <div className="m1pv-log" role="status">
                  <span>回调记录：{actionLog}</span>
                  <Button size="sm" variant="ghost" onClick={() => setActionLog("")}>
                    清除
                  </Button>
                </div>
              )}
            </div>
          </RdPage>
        </div>
      </main>
    </div>
  );
}

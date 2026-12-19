"use client";

/**
 * M1 客服工作台「数据」页签 · 客服经营数据开发预览页（/dev-preview/m1-data）。
 * 仅在 next dev 下出现，不发真实请求、不读生产权限。
 * 网址参数：?state=<状态名>&theme=light|dark
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CircleDollarSign } from "lucide-react";
import {
  Button,
  Drawer,
  Pager,
  RdPage,
  Segments,
  Select,
  Table,
  Td,
  Th,
  Tr,
} from "@/app/components/rd";
import { Sidebar } from "@/app/components/shell/sidebar";
import { TopBar } from "@/app/components/shell/topbar";
import { CONSOLE_NAV } from "@/lib/nav/console-nav";
import {
  defaultSortForSegment,
  M1AgentDataPanel,
  type M1AgentDataCapabilities,
  type M1AgentDataPanelProps,
  type M1AppliedChip,
  type M1DataSegment,
  type M1DataSortField,
  type M1DeviceStatusFilter,
  type M1FinanceBasis,
  type M1FinanceEventKind,
  type M1SortDirection,
} from "@/app/components/domain-views/m-tabs/m1-agent-data";
import {
  PREVIEW_AGENT_PICKER_OPTIONS,
  PREVIEW_AGENTS_MANAGED,
  PREVIEW_AGENTS_PARTIAL,
  PREVIEW_AGENTS_PEAK,
  PREVIEW_AGENTS_PROD_NOW,
  PREVIEW_AGENTS_UNKNOWN,
  PREVIEW_CURRENCIES,
  PREVIEW_DEVICES_ROWS,
  PREVIEW_FINANCE_ROWS,
  PREVIEW_FINANCE_ROWS_PARTIAL,
  PREVIEW_FINANCE_SUMMARY_FILTERED,
  PREVIEW_FINANCE_SUMMARY_MANAGED,
  PREVIEW_FINANCE_SUMMARY_PARTIAL,
  PREVIEW_FINANCE_SUMMARY_PEAK,
  PREVIEW_FINANCE_SUMMARY_PROD_NOW,
  PREVIEW_FUND_DRAWER_ROWS,
  PREVIEW_GROUPS_ALL,
  PREVIEW_GROUPS_MANAGED,
  PREVIEW_GROUPS_UNGROUPED,
  PREVIEW_HEADLINE_MANAGED,
  PREVIEW_HEADLINE_PARTIAL,
  PREVIEW_HEADLINE_PEAK,
  PREVIEW_HEADLINE_UNKNOWN,
  PREVIEW_MONTHS,
} from "./fixtures";
import "./preview.css";

export const M1_DATA_PREVIEW_STATES = [
  "agents-peak",
  "finance-peak",
  "devices-peak",
  "finance-filtered",
  "devices-filtered",
  "finance-pick",
  "finance-fold",
  "agents-sort",
  "help-open",
  "prod-now",
  "prod-now-finance",
  "managed",
  "managed-finance",
  "finance-current",
  "agents-pending",
  "finance-pending",
  "devices-pending",
  "agents-partial",
  "finance-partial",
  "stale",
  "loading",
  "cancelled",
  "error",
  "no-result",
  "finance-empty",
  "month-loading",
  "month-error",
  "no-groups",
  "denied",
  "fund-drawer",
  "cols-agents",
  "cols-finance",
  "cols-devices",
  "agents-unknown",
  "finance-agent-hint",
  "strip-error",
] as const;

export type M1DataPreviewState = (typeof M1_DATA_PREVIEW_STATES)[number];

const STATE_LABELS: Record<M1DataPreviewState, string> = {
  "agents-peak": "客服 · 主态 (agents-peak)",
  "finance-peak": "资金 · 主态 (finance-peak)",
  "devices-peak": "设备 · 主态 (devices-peak)",
  "finance-filtered": "资金 · 已筛选 (finance-filtered)",
  "devices-filtered": "设备 · 离线筛选 (devices-filtered)",
  "finance-pick": "资金 · 选客服弹层 (finance-pick)",
  "finance-fold": "资金 · 按订单展开 (finance-fold)",
  "agents-sort": "客服 · 排序展开 (agents-sort)",
  "help-open": "顶部 · 问号口径 (help-open)",
  "prod-now": "现网 · 未建分组 (prod-now)",
  "prod-now-finance": "现网 · 资金 (prod-now-finance)",
  managed: "主管 · 我的分组 (managed)",
  "managed-finance": "主管 · 资金 (managed-finance)",
  "finance-current": "资金 · 按现在客户 (finance-current)",
  "agents-pending": "客服 · B352未开放 (agents-pending)",
  "finance-pending": "资金 · B350未开放 (finance-pending)",
  "devices-pending": "设备 · B351未开放 (devices-pending)",
  "agents-partial": "客服 · 部分同步 (agents-partial)",
  "finance-partial": "资金 · 部分核完 (finance-partial)",
  stale: "顶部 · 刷新失败旧数据 (stale)",
  loading: "客服 · 加载中 (loading)",
  cancelled: "客服 · 已取消 (cancelled)",
  error: "客服 · 加载失败 (error)",
  "no-result": "客服 · 无结果 (no-result)",
  "finance-empty": "资金 · 本月空态 (finance-empty)",
  "month-loading": "资金 · 加载月份 (month-loading)",
  "month-error": "资金 · 月份失败 (month-error)",
  "no-groups": "阻断 · 无负责组 (no-groups)",
  denied: "阻断 · 无权限 (denied)",
  "fund-drawer": "资金 · 余额明细抽屉 (fund-drawer)",
  "cols-agents": "选列 · 客服+累计充值 (cols-agents)",
  "cols-finance": "选列 · 资金 (cols-finance)",
  "cols-devices": "选列 · 设备 (cols-devices)",
  "agents-unknown": "新增 · 活跃未知与部分总数 (agents-unknown)",
  "finance-agent-hint": "新增 · 发生时+选客服+B350关 (finance-agent-hint)",
  "strip-error": "新增 · 四数失败表正常 (strip-error)",
};

const ALL_CAPS: M1AgentDataCapabilities = {
  agentTodo: true,
  financeEnriched: true,
  deviceEnriched: true,
  deviceEarnings: true,
};

function resolveState(raw: string | null): M1DataPreviewState {
  return M1_DATA_PREVIEW_STATES.includes(raw as M1DataPreviewState)
    ? (raw as M1DataPreviewState)
    : "agents-peak";
}

function initialSegmentFor(state: M1DataPreviewState): M1DataSegment {
  if (
    state.startsWith("finance") ||
    state === "prod-now-finance" ||
    state === "managed-finance" ||
    state === "month-loading" ||
    state === "month-error" ||
    state === "fund-drawer" ||
    state === "cols-finance"
  ) {
    return "finance";
  }
  if (state.startsWith("devices") || state === "cols-devices") {
    return "devices";
  }
  return "agents";
}

export function M1DataPreview() {
  const searchParams = useSearchParams();
  const rawState = searchParams.get("state");
  const rawTheme = searchParams.get("theme");

  const initialState = resolveState(rawState);
  const initialSeg = initialSegmentFor(initialState);
  const initialSort = defaultSortForSegment(initialSeg);

  const [state, setState] = useState<M1DataPreviewState>(initialState);
  const [theme, setTheme] = useState<"light" | "dark">(() => (rawTheme === "dark" ? "dark" : "light"));

  const [segment, setSegment] = useState<M1DataSegment>(initialSeg);
  const [groupId, setGroupId] = useState("");
  const [sortField, setSortField] = useState<M1DataSortField>(initialSort.field);
  const [sortDirection, setSortDirection] = useState<M1SortDirection>(initialSort.direction);

  // Agents interactive state
  const [agentSearch, setAgentSearch] = useState(() => (initialState === "no-result" ? "阿杰" : ""));
  const [agentCurrency, setAgentCurrency] = useState("USDT");
  const [agentPage, setAgentPage] = useState(1);
  const [agentPageSize, setAgentPageSize] = useState(20);

  // Finance interactive state
  const [financeBasis, setFinanceBasis] = useState<M1FinanceBasis>(() =>
    initialState === "finance-current" ? "CURRENT_CUSTOMER" : "PERIOD_EVENT",
  );
  const [financeMonth, setFinanceMonth] = useState("2026-12");
  const [financeAgentId, setFinanceAgentId] = useState(() =>
    initialState === "finance-filtered" || initialState === "finance-agent-hint" ? "101" : "",
  );
  const [financeKind, setFinanceKind] = useState<M1FinanceEventKind | "">(() =>
    initialState === "finance-filtered" ? "DEPOSIT" : "",
  );
  const [financeSearch, setFinanceSearch] = useState("");
  const [financeCurrency, setFinanceCurrency] = useState("USDT");
  const [financePage, setFinancePage] = useState(1);
  const [financePageSize, setFinancePageSize] = useState(20);
  const [foldOpen, setFoldOpen] = useState(
    () => initialState === "finance-fold" || initialState === "finance-current",
  );

  // Devices interactive state
  const [deviceAgentId, setDeviceAgentId] = useState("");
  const [deviceStatus, setDeviceStatus] = useState<M1DeviceStatusFilter | "">(() =>
    initialState === "devices-filtered" ? "OFFLINE" : "",
  );
  const [deviceSearch, setDeviceSearch] = useState("");
  const [devicePage, setDevicePage] = useState(1);
  const [devicePageSize, setDevicePageSize] = useState(20);

  // Drawer & log state
  const [mounted, setMounted] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(() => initialState === "fund-drawer");
  const [drawerPage, setDrawerPage] = useState(1);
  const [actionLog, setActionLog] = useState("");

  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setState(resolveState(rawState));
  }, [rawState]);

  useEffect(() => {
    if (rawTheme === "light" || rawTheme === "dark") setTheme(rawTheme);
  }, [rawTheme]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // 每次切换预览态时把交互态复位到该样张定义
  useEffect(() => {
    const seg = initialSegmentFor(state);
    setSegment(seg);
    const defSort = defaultSortForSegment(seg);
    setSortField(defSort.field);
    setSortDirection(defSort.direction);
    setGroupId("");
    setAgentCurrency("USDT");
    setFinanceCurrency("USDT");
    setFinanceMonth("2026-12");
    setAgentPage(1);
    setFinancePage(1);
    setDevicePage(1);

    setAgentSearch(state === "no-result" ? "阿杰" : "");
    setFinanceBasis(state === "finance-current" ? "CURRENT_CUSTOMER" : "PERIOD_EVENT");
    setFinanceAgentId(state === "finance-filtered" || state === "finance-agent-hint" ? "101" : "");
    setFinanceKind(state === "finance-filtered" ? "DEPOSIT" : "");
    setFinanceSearch("");
    setFoldOpen(state === "finance-fold" || state === "finance-current");
    setDeviceAgentId("");
    setDeviceStatus(state === "devices-filtered" ? "OFFLINE" : "");
    setDeviceSearch("");
    setDrawerOpen(state === "fund-drawer");
    setActionLog("");
  }, [state]);

  // 自动展开原型的弹层样张（help-open / agents-sort / cols-* / *-pending），兼容 StrictMode 与全页截图时的 viewport resize
  useEffect(() => {
    const root = hostRef.current;
    if (!root) return;
    const ensureOpen = () => {
      if (state === "help-open") {
        const helpBtn = root.querySelector<HTMLButtonElement>('button[aria-label$="的说明"]');
        if (helpBtn && helpBtn.getAttribute("aria-expanded") !== "true") helpBtn.click();
      } else if (
        state === "cols-agents" ||
        state === "cols-finance" ||
        state === "cols-devices" ||
        state === "agents-pending" ||
        state === "finance-pending" ||
        state === "devices-pending"
      ) {
        const btns = [...root.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")];
        const colBtn = btns.find((b) => b.textContent?.includes("显示更多列"));
        if (colBtn && colBtn.getAttribute("aria-expanded") !== "true") colBtn.click();
      } else if (state === "agents-sort") {
        const sortBtn = root.querySelector<HTMLButtonElement>('button[aria-label="排序"]');
        if (sortBtn && sortBtn.getAttribute("aria-expanded") !== "true") {
          sortBtn.focus();
          sortBtn.dispatchEvent(
            new PointerEvent("pointerdown", {
              button: 0,
              pointerType: "mouse",
              ctrlKey: false,
              bubbles: true,
              cancelable: true,
            }),
          );
          if (sortBtn.getAttribute("aria-expanded") !== "true") {
            sortBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
          }
        }
      }
    };
    ensureOpen();
    const raf = window.requestAnimationFrame(ensureOpen);
    const onResize = () => {
      queueMicrotask(ensureOpen);
      window.requestAnimationFrame(ensureOpen);
    };
    if (state === "help-open" || state === "agents-sort") {
      window.addEventListener("resize", onResize);
      window.visualViewport?.addEventListener("resize", onResize);
    }
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
    };
  }, [state, segment]);

  const switchState = (next: M1DataPreviewState) => {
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

  const capabilities = useMemo<M1AgentDataCapabilities>(() => {
    if (state === "agents-pending") return { ...ALL_CAPS, agentTodo: false };
    if (state === "finance-pending" || state === "finance-agent-hint") {
      return { ...ALL_CAPS, financeEnriched: false };
    }
    if (state === "devices-pending") {
      return { ...ALL_CAPS, deviceEnriched: false, deviceEarnings: false };
    }
    return ALL_CAPS;
  }, [state]);

  const scopeMode =
    state === "managed" || state === "managed-finance" || state === "finance-empty"
      ? "managed"
      : "all";

  const groupOptions =
    scopeMode === "managed"
      ? PREVIEW_GROUPS_MANAGED
      : state === "prod-now" || state === "prod-now-finance"
        ? PREVIEW_GROUPS_UNGROUPED
        : PREVIEW_GROUPS_ALL;

  const panelState =
    state === "no-groups" ? "no-groups" : state === "denied" ? "denied" : "ready";

  const headline = useMemo(() => {
    const base =
      state === "strip-error"
        ? {
            ...PREVIEW_HEADLINE_PEAK,
            error: "范围汇总接口响应超时，请重试。",
            onRetry: () => setActionLog("重试读取顶部四数汇总"),
          }
        : state === "loading"
          ? { ...PREVIEW_HEADLINE_PEAK, loading: true }
          : state === "agents-partial"
            ? PREVIEW_HEADLINE_PARTIAL
            : state === "agents-unknown"
              ? PREVIEW_HEADLINE_UNKNOWN
              : scopeMode === "managed"
                ? PREVIEW_HEADLINE_MANAGED
                : PREVIEW_HEADLINE_PEAK;

    return {
      ...base,
      onOpenBoundCustomers: () => setActionLog("打开当前客户名单"),
      onOpenActiveCustomers: () => setActionLog("打开 30 天活跃客户名单"),
      onOpenFirstConfirmedCustomers: () => setActionLog("打开已首充客户名单"),
      onOpenDevices: () => {
        setSegment("devices");
        const d = defaultSortForSegment("devices");
        setSortField(d.field);
        setSortDirection(d.direction);
        setActionLog("切换到设备视角");
      },
    };
  }, [state, scopeMode]);

  const agentsRows = useMemo(() => {
    if (state === "loading" || state === "no-result" || state === "error" || state === "cancelled") {
      return [];
    }
    if (state === "prod-now") return PREVIEW_AGENTS_PROD_NOW;
    if (state === "managed") return PREVIEW_AGENTS_MANAGED;
    if (state === "agents-partial") return PREVIEW_AGENTS_PARTIAL;
    if (state === "agents-unknown") return PREVIEW_AGENTS_UNKNOWN;
    return PREVIEW_AGENTS_PEAK;
  }, [state]);

  const financeRows = useMemo(() => {
    if (state === "finance-empty") return [];
    if (state === "finance-partial") return PREVIEW_FINANCE_ROWS_PARTIAL;
    let list = PREVIEW_FINANCE_ROWS;
    // 提现记录要等 B350，没开放的样张里不出现。
    if (state === "finance-pending" || state === "finance-agent-hint") {
      list = list.filter((row) => row.eventKind !== "WITHDRAW");
    }
    if (financeAgentId) {
      list = list.filter((row) => String(row.owner?.adminId ?? "") === financeAgentId);
    }
    if (financeKind) {
      list = list.filter((row) => row.eventKind === financeKind);
    }
    return list;
  }, [state, financeAgentId, financeKind]);

  const devicesRows = useMemo(() => {
    let list = PREVIEW_DEVICES_ROWS;
    if (deviceAgentId) {
      list = list.filter((row) => String(row.owner?.adminId ?? "") === deviceAgentId);
    }
    if (deviceStatus === "OFFLINE") {
      list = list.filter(
        (row) => row.connectionStatus === "OFFLINE" && row.holdingStatus !== "DEACTIVATED",
      );
    } else if (deviceStatus === "ONLINE") {
      list = list.filter((row) => row.connectionStatus === "ONLINE");
    } else if (deviceStatus === "NO_HEARTBEAT") {
      list = list.filter((row) => row.connectionStatus === "NO_HEARTBEAT");
    } else if (deviceStatus === "DEACTIVATED") {
      list = list.filter((row) => row.holdingStatus === "DEACTIVATED");
    }
    return list;
  }, [deviceAgentId, deviceStatus]);

  const financeSummary = useMemo(() => {
    const base =
      state === "finance-partial"
        ? PREVIEW_FINANCE_SUMMARY_PARTIAL
        : state === "prod-now-finance"
          ? PREVIEW_FINANCE_SUMMARY_PROD_NOW
          : scopeMode === "managed"
            ? PREVIEW_FINANCE_SUMMARY_MANAGED
            : financeAgentId
              ? PREVIEW_FINANCE_SUMMARY_FILTERED
              : financeBasis === "CURRENT_CUSTOMER"
                ? {
                    ...PREVIEW_FINANCE_SUMMARY_PEAK,
                    showUnattributed: false,
                    showOrderBasisFold: true,
                    orderBasisNote: `${financeCurrency} · 注册以来，按现在名下的客户算，不分月份`,
                  }
                : PREVIEW_FINANCE_SUMMARY_PEAK;

    return {
      ...base,
      ...(financeBasis === "CURRENT_CUSTOMER"
        ? {
            showUnattributed: false,
            showOrderBasisFold: true,
            orderBasisNote: `${financeCurrency} · 注册以来，按现在名下的客户算，不分月份`,
          }
        : {}),
      orderBasisOpen: foldOpen,
      onOrderBasisOpenChange: setFoldOpen,
      onOpenFundDetail: (metric: string) => {
        setDrawerOpen(true);
        setActionLog(`打开资金明细抽屉：${metric}`);
      },
      onOpenOrderBasisDetail: (metric: string) => setActionLog(`打开按订单统计明细：${metric}`),
    };
  }, [state, scopeMode, financeAgentId, financeBasis, financeCurrency, foldOpen]);

  const agentChips = useMemo<readonly M1AppliedChip[]>(() => {
    const list: M1AppliedChip[] = [];
    if (agentSearch.trim()) {
      list.push({
        key: "search",
        label: `客服：${agentSearch.trim()}`,
        onRemove: () => setAgentSearch(""),
      });
    }
    if (agentCurrency !== "USDT") {
      list.push({
        key: "currency",
        label: `余额币种：${agentCurrency}`,
        onRemove: () => setAgentCurrency("USDT"),
      });
    }
    return list;
  }, [agentSearch, agentCurrency]);

  const financeChips = useMemo<readonly M1AppliedChip[]>(() => {
    const list: M1AppliedChip[] = [];
    if (financeAgentId) {
      const found = PREVIEW_AGENT_PICKER_OPTIONS.find((a) => a.id === financeAgentId);
      list.push({
        key: "agent",
        label: `专属客服：${found?.name ?? financeAgentId}`,
        onRemove: () => setFinanceAgentId(""),
      });
    }
    if (financeKind && capabilities.financeEnriched) {
      const labels: Record<M1FinanceEventKind, string> = {
        DEPOSIT: "充值",
        WITHDRAW: "提现",
        DEVICE_PURCHASE: "购机",
        DEVICE_REFUND: "购机退款",
        PAID_CONSUME: "付费消费",
      };
      list.push({
        key: "kind",
        label: `类型：${labels[financeKind]}`,
        onRemove: () => setFinanceKind(""),
      });
    }
    if (financeSearch.trim()) {
      list.push({
        key: "search",
        label: `客户：${financeSearch.trim()}`,
        onRemove: () => setFinanceSearch(""),
      });
    }
    if (financeCurrency !== "USDT") {
      list.push({
        key: "currency",
        label: `币种：${financeCurrency}`,
        onRemove: () => setFinanceCurrency("USDT"),
      });
    }
    return list;
  }, [financeAgentId, financeKind, financeSearch, financeCurrency, capabilities.financeEnriched]);

  const deviceChips = useMemo<readonly M1AppliedChip[]>(() => {
    const list: M1AppliedChip[] = [];
    if (deviceAgentId) {
      const found = PREVIEW_AGENT_PICKER_OPTIONS.find((a) => a.id === deviceAgentId);
      list.push({
        key: "agent",
        label: `专属客服：${found?.name ?? deviceAgentId}`,
        onRemove: () => setDeviceAgentId(""),
      });
    }
    if (deviceStatus && capabilities.deviceEnriched) {
      const labels: Record<M1DeviceStatusFilter, string> = {
        ONLINE: "在网",
        OFFLINE: "离线",
        NO_HEARTBEAT: "暂无心跳",
        DEACTIVATED: "已停用",
        NOT_APPLICABLE: "不适用",
        UNKNOWN: "未知",
      };
      list.push({
        key: "status",
        label: `状态：${labels[deviceStatus]}`,
        onRemove: () => setDeviceStatus(""),
      });
    }
    if (deviceSearch.trim()) {
      list.push({
        key: "search",
        label: `客户：${deviceSearch.trim()}`,
        onRemove: () => setDeviceSearch(""),
      });
    }
    return list;
  }, [deviceAgentId, deviceStatus, deviceSearch, capabilities.deviceEnriched]);

  const columnPreset = useMemo<M1AgentDataPanelProps["columnPreset"]>(() => {
    if (state === "cols-agents") {
      return { agents: ["firstConfirmed", "devices", "cumulativeDeposit"] };
    }
    if (state === "agents-peak" || state === "agents-pending" || state === "agents-partial") {
      return { agents: ["firstConfirmed", "devices"] };
    }
    if (state === "cols-finance" || state === "finance-peak") {
      return { finance: ["productOrder", "firstDepositTag"] };
    }
    if (state === "finance-pending" || state === "finance-agent-hint") {
      return { finance: ["productOrder"] };
    }
    if (state === "cols-devices" || state === "devices-peak" || state === "devices-pending") {
      return { devices: ["sourceActivated"] };
    }
    return undefined;
  }, [state]);

  return (
    <div className="m1dp-shell" data-theme={theme}>
      <div style={{ gridColumn: 1, gridRow: "1 / span 2", minWidth: 0 }}>
        <Sidebar
          role="superadmin"
          domains={CONSOLE_NAV}
          collapsed={false}
          expanded={["M"]}
          servicePending={8}
        />
      </div>
      <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
        <TopBar
          role="superadmin"
          operator="运营-林晓"
          domains={CONSOLE_NAV}
          authorities={[]}
          servicePending={8}
        />
      </div>
      <main className="m1dp-main">
        <div className="content-shell">
          <RdPage>
            <div className="m1dp-stack" ref={hostRef}>
              <div className="m1dp-bar" data-hd-ignore="">
                <div className="m1dp-bar-left">
                  <span className="m1dp-bar-title">M1 客服经营数据 · 开发预览</span>
                  <span className="m1dp-bar-sub">36 态样张 · 复用真组件，纯 props 驱动</span>
                </div>
                <div className="m1dp-bar-right">
                  <Select
                    aria-label="预览状态"
                    value={state}
                    onChange={(v) => switchState(v as M1DataPreviewState)}
                    options={M1_DATA_PREVIEW_STATES.map((s) => ({
                      value: s,
                      label: STATE_LABELS[s],
                    }))}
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
              </div>

              {actionLog && (
                <div className="m1dp-log" role="status" data-hd-ignore="">
                  <span>交互回调：{actionLog}</span>
                  <Button size="sm" variant="ghost" onClick={() => setActionLog("")}>
                    清除
                  </Button>
                </div>
              )}

              <M1AgentDataPanel
                key={state}
                panelState={panelState}
                scopeMode={scopeMode}
                updatedLabel={
                  state === "loading"
                    ? "正在更新"
                    : state === "stale"
                      ? "20:12 更新"
                      : state === "cancelled" || state === "error"
                        ? null
                        : "20:30 更新"
                }
                syncingNote={
                  state === "agents-partial" || state === "finance-partial" || state === "agents-unknown"
                    ? "数据仍在同步"
                    : null
                }
                refreshing={state === "loading"}
                onRefresh={() => setActionLog("刷新统计")}
                groupOptions={groupOptions}
                selectedGroupId={groupId}
                onGroupChange={(v) => {
                  setGroupId(v);
                  setActionLog(`切换负责组：${v || "全部"}`);
                }}
                staleBanner={
                  state === "stale"
                    ? {
                        timestampText: "12-19 20:12",
                        detail: "统计资料暂时无法确认，请重试。",
                        onRetry: () => setActionLog("重试刷新统计"),
                      }
                    : null
                }
                infoBanner={
                  state === "prod-now"
                    ? {
                        text: `还没有负责组，${agentsRows.length} 位客服都待分组。建好组、分好人以后，这里能按组看，主管也能看到自己组的数据。`,
                        actionLabel: "去客服与分组",
                        onAction: () => setActionLog("前往「客服与分组」"),
                      }
                    : null
                }
                capabilities={capabilities}
                headline={headline}
                segment={segment}
                onSegmentChange={(next) => {
                  setSegment(next);
                  const d = defaultSortForSegment(next);
                  setSortField(d.field);
                  setSortDirection(d.direction);
                }}
                sortField={sortField}
                sortDirection={sortDirection}
                onSortChange={(field, dir) => {
                  setSortField(field);
                  setSortDirection(dir);
                  setActionLog(`排序切换：${field} (${dir})`);
                }}
                tableIdPrefix={`m1-preview-${state}`}
                columnPreset={columnPreset}
                agents={{
                  searchDraft: agentSearch,
                  onSearchDraftChange: setAgentSearch,
                  appliedSearch: agentSearch,
                  currency: agentCurrency,
                  currencyOptions: PREVIEW_CURRENCIES,
                  onCurrencyChange: setAgentCurrency,
                  appliedChips: agentChips,
                  canClear: agentChips.length > 0,
                  onQuery: () => setActionLog(`查询客服：${agentSearch || "全部"}`),
                  onClear: () => {
                    setAgentSearch("");
                    setAgentCurrency("USDT");
                  },
                  rows: agentsRows,
                  loading: state === "loading",
                  onCancelLoad: () => setActionLog("取消加载"),
                  cancelled: state === "cancelled",
                  error: state === "error" ? "统计资料暂时无法确认，请重试。" : null,
                  onRetry: () => setActionLog("重试读取客服数据"),
                  pager: {
                    page: agentPage,
                    pageSize: agentPageSize,
                    sizes: [20, 50],
                    total:
                      state === "agents-partial"
                        ? null
                        : state === "agents-unknown"
                          ? null
                          : agentsRows.length,
                    observedCount: state === "agents-unknown" ? 24 : null,
                    currentPageCount: agentsRows.length,
                    versionState:
                      state === "agents-unknown"
                        ? "UNKNOWN"
                        : state === "agents-partial"
                          ? "PARTIAL"
                          : "READY",
                    canNext: false,
                    onPage: setAgentPage,
                    onPageSize: (sz) => {
                      setAgentPageSize(sz);
                      setAgentPage(1);
                    },
                  },
                  onOpenAgentCustomers: (row, preset) =>
                    setActionLog(`打开 ${row.name} 的客户名单（${preset ?? "all"}）`),
                  onOpenAgentTodo: (row, reason) =>
                    setActionLog(`打开 ${row.name} 的待办客户（${reason}）`),
                  onOpenAgentDevices: (row) => setActionLog(`打开 ${row.name} 的客户设备`),
                  onOpenAgentFinance: (row, focus) =>
                    setActionLog(`打开 ${row.name} 的资金视图（${focus ?? "balance"}）`),
                  onOpenAgentLeaderboard: (row) =>
                    setActionLog(`跳转 M6 业绩榜查看 ${row.name}`),
                }}
                finance={{
                  summary: financeSummary,
                  basis: financeBasis,
                  onBasisChange: (next) => {
                    setFinanceBasis(next);
                    setActionLog(`切换统计规则：${next}`);
                  },
                  month: financeMonth,
                  monthOptions: PREVIEW_MONTHS,
                  onMonthChange: setFinanceMonth,
                  monthsLoading: state === "month-loading",
                  monthsError:
                    state === "month-error" ? "统计资料暂时无法确认，请重试。" : null,
                  onRetryMonths: () => setActionLog("重试加载统计月份"),
                  agentPicker: {
                    value: financeAgentId,
                    options: PREVIEW_AGENT_PICKER_OPTIONS,
                    onChange: (id) => setFinanceAgentId(id),
                    defaultOpen: state === "finance-pick",
                    defaultQuery: state === "finance-pick" ? "lin" : "",
                  },
                  eventKind: financeKind,
                  onEventKindChange: setFinanceKind,
                  searchDraft: financeSearch,
                  onSearchDraftChange: setFinanceSearch,
                  currency: financeCurrency,
                  currencyOptions: PREVIEW_CURRENCIES,
                  onCurrencyChange: setFinanceCurrency,
                  appliedChips: financeChips,
                  canClear: financeChips.length > 0,
                  onQuery: () => setActionLog("查询资金记录"),
                  onClear: () => {
                    setFinanceAgentId("");
                    setFinanceKind("");
                    setFinanceSearch("");
                    setFinanceCurrency("USDT");
                  },
                  rows: financeRows,
                  pager: {
                    page: financePage,
                    pageSize: financePageSize,
                    sizes: [20, 50],
                    total:
                      state === "finance-partial"
                        ? null
                        : financeRows.length,
                    currentPageCount: financeRows.length,
                    versionState: state === "finance-partial" ? "PARTIAL" : "READY",
                    onPage: setFinancePage,
                    onPageSize: (sz) => {
                      setFinancePageSize(sz);
                      setFinancePage(1);
                    },
                  },
                  onOpenCustomerFinance: (row) =>
                    setActionLog(`打开 ${row.customerName ?? row.userNo} 的客户资金详情`),
                  onOpenCustomerDetail: (row) =>
                    setActionLog(`打开 ${row.customerName ?? row.userNo} 的客户资料`),
                }}
                devices={{
                  agentPicker: {
                    value: deviceAgentId,
                    options: PREVIEW_AGENT_PICKER_OPTIONS,
                    onChange: (id) => setDeviceAgentId(id),
                  },
                  statusFilter: deviceStatus,
                  onStatusFilterChange: setDeviceStatus,
                  searchDraft: deviceSearch,
                  onSearchDraftChange: setDeviceSearch,
                  appliedChips: deviceChips,
                  canClear: deviceChips.length > 0,
                  onQuery: () => setActionLog("查询客户设备"),
                  onClear: () => {
                    setDeviceAgentId("");
                    setDeviceStatus("");
                    setDeviceSearch("");
                  },
                  rows: devicesRows,
                  pager: {
                    page: devicePage,
                    pageSize: devicePageSize,
                    sizes: [20, 50],
                    total: devicesRows.length,
                    currentPageCount: devicesRows.length,
                    versionState: "READY",
                    onPage: setDevicePage,
                    onPageSize: (sz) => {
                      setDevicePageSize(sz);
                      setDevicePage(1);
                    },
                  },
                  onOpenCustomerDevices: (row) =>
                    setActionLog(`打开 ${row.customerName ?? row.userNo} 的客户设备详情`),
                  onOpenCustomerDetail: (row) =>
                    setActionLog(`打开 ${row.customerName ?? row.userNo} 的客户资料`),
                }}
              />

              <Drawer
                open={mounted && drawerOpen}
                onClose={() => setDrawerOpen(false)}
                className="m1dp-drawer-static"
                title="当前余额"
                sub="全部获准范围 · 截至 12-19 20:30"
                icon={CircleDollarSign}
                tone="role-1"
              >
                <p className="m1dp-drawer-desc">
                  按原筛选的当前客户逐人核对，不受月份筛选。未知表示缺少可核实金额。
                </p>
                <Table label="当前余额明细" className="m1dp-drawer-table">
                  <thead>
                    <Tr>
                      <Th style={{ width: "30%" }}>客户编号</Th>
                      <Th style={{ width: "38%" }}>客户名称</Th>
                      <Th align="right" style={{ width: "32%" }}>
                        当前余额（USDT）
                      </Th>
                    </Tr>
                  </thead>
                  <tbody>
                    {PREVIEW_FUND_DRAWER_ROWS.map((row) => (
                      <Tr key={row.userNo}>
                        <Td>
                          <span className="m1d-mono">{row.userNo}</span>
                        </Td>
                        <Td>
                          <span className="m1d-strong">{row.name}</span>
                        </Td>
                        <Td align="right">
                          {row.balance === null ? (
                            <span className="m1d-dash" title="余额资料暂不可用">
                              —
                            </span>
                          ) : row.balance === "0" ? (
                            <span className="m1d-zero">0</span>
                          ) : (
                            <span className="m1d-val m1d-gold">{row.balance}</span>
                          )}
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
                <Pager
                  label="当前余额明细"
                  total={3880}
                  page={drawerPage}
                  pageSize={10}
                  sizes={[10, 20]}
                  onPage={setDrawerPage}
                  onPageSize={() => {}}
                />
              </Drawer>
            </div>
          </RdPage>
        </div>
      </main>
    </div>
  );
}

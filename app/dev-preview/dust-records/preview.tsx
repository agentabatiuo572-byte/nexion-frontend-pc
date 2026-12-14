"use client";

/**
 * D1「粉尘记录」开发样张页（/dev-preview/dust-records）。
 * 只在开发环境出现（page.tsx 在生产 notFound，外壳在 shell-switch.tsx 只对开发环境放行）。
 * 网址参数：state 取下面 STATES 的名字，theme 分 light/dark。不发真实请求。
 */
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Notice,
  PageHeader,
  PageTabs,
  RdPage,
  Select,
  useTabIds,
  type SelectOption,
} from "@/app/components/rd";
import { Sidebar } from "@/app/components/shell/sidebar";
import { TopBar } from "@/app/components/shell/topbar";
import { CONSOLE_NAV } from "@/lib/nav/console-nav";
import {
  CregisDustRecordsView,
  EMPTY_DUST_FILTER,
  validateDustFilter,
  type CregisDustRecord,
  type CregisDustRecordsViewProps,
  type DustRecordsFilter,
} from "@/app/components/domain-views/d-tabs/cregis-dust-records";
import "@/app/components/domain-views/d-domain.css";
import "@/app/components/domain-views/advisor-scope.css";
import { DUST_RECORDS_FIXTURE, DUST_RECORDS_OLDER_FIXTURE } from "./fixtures";

export const STATES = [
  "data",
  "filtered",
  "loading",
  "unavailable",
  "error",
  "empty",
  "empty-filtered",
  "loading-more",
  "load-more-error",
  "refreshing",
  "switching",
  "drawer-auto",
  "drawer-manual",
] as const;

type StateName = (typeof STATES)[number];

const STATE_OPTIONS: readonly SelectOption[] = [
  { value: "data", label: "常规有数据" },
  { value: "filtered", label: "已应用筛选 + 条件未应用" },
  { value: "loading", label: "首次加载中" },
  { value: "unavailable", label: "还没开通" },
  { value: "error", label: "首页读取失败" },
  { value: "empty", label: "空态（无筛选）" },
  { value: "empty-filtered", label: "空态（有筛选）" },
  { value: "loading-more", label: "加载更早记录中" },
  { value: "load-more-error", label: "加载更早失败" },
  { value: "refreshing", label: "刷新保留旧数据（ST-32）" },
  { value: "switching", label: "换条件保留旧数据（ST-32）" },
  { value: "drawer-auto", label: "详情抽屉 · 自动结案" },
  { value: "drawer-manual", label: "详情抽屉 · 人工结案（无归属）" },
];

interface PreviewState {
  status: CregisDustRecordsViewProps["status"];
  items: readonly CregisDustRecord[];
  draft: DustRecordsFilter;
  applied: DustRecordsFilter;
  filterNotice?: string;
  dateInvalid?: boolean;
  error?: string;
  reloading?: CregisDustRecordsViewProps["reloading"];
  hasMore: boolean;
  loadingMore: boolean;
  loadMoreError?: string;
  selectedId: string | null;
}

function initialForState(name: StateName): PreviewState {
  const bepRows = DUST_RECORDS_FIXTURE.filter((row) => row.network === "BEP20");
  switch (name) {
    case "loading":
      return {
        status: "loading",
        items: [],
        draft: EMPTY_DUST_FILTER,
        applied: EMPTY_DUST_FILTER,
        hasMore: false,
        loadingMore: false,
        selectedId: null,
      };
    case "unavailable":
      return {
        status: "unavailable",
        items: [],
        draft: EMPTY_DUST_FILTER,
        applied: EMPTY_DUST_FILTER,
        hasMore: false,
        loadingMore: false,
        selectedId: null,
      };
    case "error":
      return {
        status: "error",
        items: [],
        draft: EMPTY_DUST_FILTER,
        applied: EMPTY_DUST_FILTER,
        error: "网络连接失败，请检查网络后重试。",
        hasMore: false,
        loadingMore: false,
        selectedId: null,
      };
    case "empty":
      return {
        status: "ready",
        items: [],
        draft: EMPTY_DUST_FILTER,
        applied: EMPTY_DUST_FILTER,
        hasMore: false,
        loadingMore: false,
        selectedId: null,
      };
    case "empty-filtered":
      return {
        status: "ready",
        items: [],
        draft: { network: "TRC20", from: "2026-12-01", to: "2026-12-05" },
        applied: { network: "TRC20", from: "2026-12-01", to: "2026-12-05" },
        hasMore: false,
        loadingMore: false,
        selectedId: null,
      };
    case "filtered":
      return {
        status: "ready",
        items: bepRows,
        draft: { network: "ERC20", from: "2026-12-06", to: "2026-12-14" },
        applied: { network: "BEP20", from: "2026-12-06", to: "2026-12-14" },
        hasMore: true,
        loadingMore: false,
        selectedId: null,
      };
    case "loading-more":
      return {
        status: "ready",
        items: DUST_RECORDS_FIXTURE,
        draft: EMPTY_DUST_FILTER,
        applied: EMPTY_DUST_FILTER,
        hasMore: true,
        loadingMore: true,
        selectedId: null,
      };
    case "load-more-error":
      return {
        status: "ready",
        items: DUST_RECORDS_FIXTURE,
        draft: EMPTY_DUST_FILTER,
        applied: EMPTY_DUST_FILTER,
        hasMore: true,
        loadingMore: false,
        loadMoreError: "服务响应超时，请稍后重试。",
        selectedId: null,
      };
    case "refreshing":
      return {
        status: "ready",
        items: DUST_RECORDS_FIXTURE,
        draft: EMPTY_DUST_FILTER,
        applied: EMPTY_DUST_FILTER,
        reloading: "refresh",
        hasMore: true,
        loadingMore: false,
        selectedId: null,
      };
    case "switching":
      return {
        status: "ready",
        items: DUST_RECORDS_FIXTURE,
        draft: { network: "ERC20", from: "2026-12-12", to: "2026-12-14" },
        applied: { network: "ERC20", from: "2026-12-12", to: "2026-12-14" },
        reloading: "filter",
        hasMore: false,
        loadingMore: false,
        selectedId: null,
      };
    case "drawer-auto":
      return {
        status: "ready",
        items: DUST_RECORDS_FIXTURE,
        draft: EMPTY_DUST_FILTER,
        applied: EMPTY_DUST_FILTER,
        hasMore: true,
        loadingMore: false,
        selectedId: "84",
      };
    case "drawer-manual":
      return {
        status: "ready",
        items: DUST_RECORDS_FIXTURE,
        draft: EMPTY_DUST_FILTER,
        applied: EMPTY_DUST_FILTER,
        hasMore: true,
        loadingMore: false,
        selectedId: "80",
      };
    case "data":
    default:
      return {
        status: "ready",
        items: DUST_RECORDS_FIXTURE,
        draft: EMPTY_DUST_FILTER,
        applied: EMPTY_DUST_FILTER,
        hasMore: true,
        loadingMore: false,
        selectedId: null,
      };
  }
}

export function DustRecordsPreview() {
  const query = useSearchParams();
  const requested = query.get("state") ?? "";
  const urlState: StateName = (STATES as readonly string[]).includes(requested)
    ? (requested as StateName)
    : "data";
  const urlTheme = query.get("theme");
  const [stateName, setStateName] = useState<StateName>(urlState);

  useEffect(() => {
    setStateName(urlState);
  }, [urlState]);

  useEffect(() => {
    if (urlTheme === "light" || urlTheme === "dark") {
      document.documentElement.setAttribute("data-theme", urlTheme);
    }
  }, [urlTheme]);

  const switchState = (next: StateName) => {
    setStateName(next);
    const params = new URLSearchParams(window.location.search);
    params.set("state", next);
    window.history.replaceState(null, "", `?${params.toString()}`);
  };

  return <PreviewSample key={stateName} name={stateName} onSwitchState={switchState} />;
}

function PreviewSample({
  name,
  onSwitchState,
}: {
  name: StateName;
  onSwitchState: (next: StateName) => void;
}) {
  const [state, setState] = useState<PreviewState>(() => initialForState(name));
  const [mounted, setMounted] = useState(false);
  const [switchedToExceptions, setSwitchedToExceptions] = useState(false);
  const subIds = useTabIds();

  useEffect(() => {
    setMounted(true);
  }, []);

  const previewUserHref = (user: { userId: string | number; userNo?: string }) =>
    `/users/search/${encodeURIComponent(user.userNo ?? user.userId)}`;

  const applyFilter = (next: DustRecordsFilter) => {
    const problem = validateDustFilter(next, state.items.length > 0);
    if (problem) {
      setState((current) => ({ ...current, dateInvalid: true, filterNotice: problem }));
      return;
    }
    const filtered = DUST_RECORDS_FIXTURE.filter((row) => !next.network || row.network === next.network);
    setState((current) => ({
      ...current,
      status: "ready",
      items: filtered,
      applied: next,
      draft: next,
      dateInvalid: false,
      filterNotice: undefined,
      reloading: null,
      loadMoreError: undefined,
      hasMore: !next.network && !next.from && !next.to,
    }));
  };

  return (
    <div
      className="grid min-h-screen w-full"
      style={{
        gridTemplateColumns: "var(--admin-sidebar-w) minmax(0, 1fr)",
        gridTemplateRows: "var(--admin-topbar-h) minmax(0, 1fr)",
        background: "var(--rd-bg)",
      }}
    >
      {/* 截图要稳定：预览里抽屉不播入场动画 */}
      <style>{".rd-drawer[data-state=open] { animation: none !important; }"}</style>
      <div style={{ gridColumn: 1, gridRow: "1 / span 2", minWidth: 0 }}>
        <Sidebar role="superadmin" domains={CONSOLE_NAV} collapsed={false} expanded={["D"]} servicePending={15} />
      </div>
      <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
        <TopBar role="superadmin" operator="林晓" domains={CONSOLE_NAV} authorities={[]} servicePending={15} />
      </div>
      <main style={{ gridColumn: 2, gridRow: 2, minWidth: 0, padding: "var(--admin-gutter)" }}>
        <div className="content-shell ddom">
          <RdPage>
            <PageHeader
              title="充值与收款对账 · USDT 充值"
              summary="D1 粉尘记录开发样张（样本数据，支持全状态与浅深双主题预览）"
              actions={
                <div data-hd-ignore="">
                  <Select
                    aria-label="样张状态"
                    value={name}
                    onChange={(value) => onSwitchState(value as StateName)}
                    options={STATE_OPTIONS}
                  />
                </div>
              }
            />

            <PageTabs
              ids={subIds}
              level={2}
              label="USDT 操作分区"
              value="dust"
              onChange={(tab) => {
                if (tab === "exceptions") setSwitchedToExceptions(true);
              }}
              items={[
                { value: "records", label: "收款记录" },
                { value: "exceptions", label: "异常处理", count: 2 },
                { value: "dust", label: "粉尘记录" },
                { value: "settings", label: "充值与地址设置" },
                { value: "funds", label: "归集与转入" },
              ]}
            />

            {switchedToExceptions && (
              <Notice tone="progress" action={<button type="button" className="rd-link rd-link-button" onClick={() => setSwitchedToExceptions(false)}>关闭提示</button>}>
                已触发「异常处理」页签切换回调（样张页仅保留在当前视图）。
              </Notice>
            )}

            <div {...subIds.panel("dust")} className="rd-tab-pane">
              <CregisDustRecordsView
                status={state.status}
                items={state.items}
                draft={state.draft}
                applied={state.applied}
                filterNotice={state.filterNotice}
                dateInvalid={state.dateInvalid}
                error={state.error}
                reloading={state.reloading}
                hasMore={state.hasMore}
                loadingMore={state.loadingMore}
                loadMoreError={state.loadMoreError}
                selectedId={mounted ? state.selectedId : null}
                resolveUserHref={previewUserHref}
                onDraftChange={(patch) =>
                  setState((current) => ({
                    ...current,
                    draft: { ...current.draft, ...patch },
                    dateInvalid: "from" in patch || "to" in patch ? false : current.dateInvalid,
                    filterNotice: "from" in patch || "to" in patch ? undefined : current.filterNotice,
                  }))
                }
                onApply={() => applyFilter(state.draft)}
                onClear={() => applyFilter(EMPTY_DUST_FILTER)}
                onRemoveFilter={(key) => {
                  const patch: Partial<DustRecordsFilter> = key === "network" ? { network: "" } : { from: "", to: "" };
                  applyFilter({ ...state.applied, ...patch });
                }}
                onLoadMore={() =>
                  setState((current) => ({
                    ...current,
                    items: [...current.items, ...DUST_RECORDS_OLDER_FIXTURE.filter((row) => !current.items.some((item) => item.observationId === row.observationId))],
                    hasMore: false,
                    loadingMore: false,
                    loadMoreError: undefined,
                  }))
                }
                onRetry={() => setState(initialForState("data"))}
                onRetryMore={() =>
                  setState((current) => ({
                    ...current,
                    items: [...current.items, ...DUST_RECORDS_OLDER_FIXTURE.filter((row) => !current.items.some((item) => item.observationId === row.observationId))],
                    hasMore: false,
                    loadingMore: false,
                    loadMoreError: undefined,
                  }))
                }
                onRefresh={() =>
                  setState((current) => ({
                    ...current,
                    status: current.status === "unavailable" ? "unavailable" : "ready",
                    reloading: null,
                  }))
                }
                onSelect={(observationId) => setState((current) => ({ ...current, selectedId: observationId }))}
                onOpenExceptions={() => setSwitchedToExceptions(true)}
              />
            </div>
          </RdPage>
        </div>
      </main>
    </div>
  );
}

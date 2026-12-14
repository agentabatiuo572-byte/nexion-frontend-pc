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
import { formatBusinessDateTimeInput } from "@/lib/admin/business-time";
import { DUST_RECORDS_FIXTURE } from "./fixtures";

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
  { value: "switching", label: "换条件加载中（ST-32）" },
  { value: "drawer-auto", label: "详情抽屉 · 自动结案" },
  { value: "drawer-manual", label: "详情抽屉 · 人工结案（已分配给用户）" },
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

const PAGE_SIZE = 20;

function readPage(name: StateName, applied: DustRecordsFilter, offset = 0) {
  const rows = name === "empty" || name === "unavailable" ? [] : DUST_RECORDS_FIXTURE.filter(row => {
    const day = formatBusinessDateTimeInput(Date.parse(row.observedAt)).slice(0, 10);
    return (!applied.network || row.network === applied.network)
      && (!applied.from || day >= applied.from) && (!applied.to || day <= applied.to);
  });
  return { items: rows.slice(offset, offset + PAGE_SIZE), hasMore: rows.length > offset + PAGE_SIZE };
}

function firstPage(name: StateName, applied: DustRecordsFilter, draft = applied): PreviewState {
  return {
    status: name === "unavailable" ? "unavailable" : "ready",
    ...readPage(name, applied),
    applied,
    draft,
    loadingMore: false,
    selectedId: null,
  };
}

function initialForState(name: StateName): PreviewState {
  const initial = firstPage(name, EMPTY_DUST_FILTER);
  switch (name) {
    case "loading":
    case "switching": {
      const applied: DustRecordsFilter = name === "switching"
        ? { network: "ERC20", from: "2026-12-12", to: "2026-12-14" } : EMPTY_DUST_FILTER;
      return { ...initial, status: "loading", items: [], hasMore: false, applied, draft: applied };
    }
    case "error":
      return { ...initial, status: "error", items: [], hasMore: false, error: "网络连接失败，请检查网络后重试。" };
    case "empty-filtered":
      return firstPage(name, { network: "TRC20", from: "2026-12-01", to: "2026-12-05" });
    case "filtered": {
      const applied: DustRecordsFilter = { network: "BEP20", from: "2026-12-06", to: "2026-12-14" };
      return firstPage(name, applied, { ...applied, network: "ERC20" });
    }
    case "loading-more":
      return { ...initial, loadingMore: true };
    case "load-more-error":
      return { ...initial, loadMoreError: "服务响应超时，请稍后重试。" };
    case "refreshing":
      return { ...initial, reloading: "refresh" };
    case "drawer-auto":
      return { ...initial, selectedId: "84" };
    case "drawer-manual":
      return { ...initial, selectedId: "80" };
    default:
      return initial;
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
    setState(firstPage(name, next));
  };

  const refresh = () => setState(current => ({
    ...firstPage(name, current.applied, current.draft),
    filterNotice: current.filterNotice,
    dateInvalid: current.dateInvalid,
  }));

  const loadMore = () => setState(current => {
    if (!current.hasMore || current.loadingMore || current.reloading) return current;
    const page = readPage(name, current.applied, current.items.length);
    return {
      ...current,
      items: [...current.items, ...page.items],
      hasMore: page.hasMore,
      loadMoreError: undefined,
    };
  });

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
              value={switchedToExceptions ? "exceptions" : "dust"}
              onChange={(tab) => {
                if (tab === "exceptions" || tab === "dust") setSwitchedToExceptions(tab === "exceptions");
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
              <div {...subIds.panel("exceptions")} className="rd-tab-pane">
                <Notice tone="progress" action={<button type="button" className="rd-link rd-link-button" onClick={() => setSwitchedToExceptions(false)}>返回粉尘记录</button>}>
                  已切换到「异常处理」页签（开发样张）。
                </Notice>
              </div>
            )}

            <div {...subIds.panel("dust")} hidden={switchedToExceptions} className="rd-tab-pane">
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
                  setState(current => ({
                    ...firstPage(name, { ...current.applied, ...patch }, { ...current.draft, ...patch }),
                    filterNotice: key === "date" ? undefined : current.filterNotice,
                    dateInvalid: key === "date" ? false : current.dateInvalid,
                  }));
                }}
                onLoadMore={loadMore}
                onRetry={refresh}
                onRetryMore={loadMore}
                onRefresh={refresh}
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

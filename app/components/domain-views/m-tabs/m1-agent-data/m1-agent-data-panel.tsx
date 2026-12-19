"use client";

import { useEffect, useId, useMemo, useRef, type FormEvent } from "react";
import {
  Headphones,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Users,
  Wallet,
  X,
} from "lucide-react";
import {
  Button,
  ColumnPicker,
  Input,
  Notice,
  PageTabs,
  Select,
  useTabIds,
  type PageTabItem,
} from "@/app/components/rd";
import { M1AgentPicker } from "./agent-picker";
import { AGENTS_COLUMN_GROUP_HINTS, M1AgentsTable, useAgentsTableColumns } from "./agents-table";
import { M1DataPager } from "./data-pager";
import { M1DevicesTable, useDevicesTableColumns } from "./devices-table";
import { M1FinanceSummary } from "./finance-summary";
import { M1FinanceTable, useFinanceTableColumns } from "./finance-table";
import {
  DEVICE_STATUS_OPTIONS,
  FINANCE_KIND_OPTIONS,
  sortOptionsForSegment,
} from "./format";
import { M1HeadlineExplain, M1HeadlineStrip } from "./headline-strip";
import type {
  M1AgentDataPanelProps,
  M1AgentSortField,
  M1AppliedChip,
  M1DataSegment,
  M1DataSortField,
  M1DeviceSortField,
  M1DeviceStatusFilter,
  M1FinanceEventKind,
  M1FinanceSortField,
  M1SortDirection,
} from "./types";
import "./m1-agent-data.css";

function AppliedChipsBar({
  chips,
  extraNote,
}: {
  chips?: readonly M1AppliedChip[];
  extraNote?: string | null;
}) {
  const hasChips = Boolean(chips && chips.length > 0);
  if (!hasChips && !extraNote) return null;
  return (
    <div className="m1d-chips">
      {hasChips && (
        <>
          <span>已应用</span>
          {chips!.map((chip) => (
            <span key={chip.key} className="rd-chip" title={chip.title}>
              {chip.label}
              <button
                type="button"
                className="rd-chip-x"
                aria-label={`移除条件 ${chip.label}`}
                onClick={chip.onRemove}
              >
                <X size={12} aria-hidden />
              </button>
            </span>
          ))}
        </>
      )}
      {extraNote && <span className="m1d-chips-note">{extraNote}</span>}
    </div>
  );
}

export function M1AgentDataPanel({
  panelState = "ready",
  panelStateMessage,
  title,
  scopeMode = "all",
  updatedLabel,
  updateNote,
  syncingNote,
  refreshing = false,
  onRefresh,
  groupOptions,
  selectedGroupId,
  onGroupChange,
  groupDisabled = false,
  staleBanner,
  infoBanner,
  capabilities,
  headline,
  segment,
  onSegmentChange,
  sortField,
  sortDirection,
  onSortChange,
  sortDisabled = false,
  agents,
  finance,
  devices,
  tableIdPrefix = "m1-data",
  columnPreset,
}: M1AgentDataPanelProps) {
  const panelTitle = title ?? (scopeMode === "managed" ? "我的分组数据" : "客服经营数据");
  const tabIds = useTabIds();
  const sortSelectId = useId();
  const sortFocusStateRef = useRef<"idle" | "pending" | "waiting">("idle");
  const sortFocusTimerRef = useRef<number | undefined>(undefined);

  const agentsColumns = useAgentsTableColumns(
    `${tableIdPrefix}-agents-v1`,
    capabilities,
    columnPreset?.agents,
  );
  const financeColumns = useFinanceTableColumns(
    `${tableIdPrefix}-finance-v1`,
    capabilities,
    finance.basis,
    columnPreset?.finance,
  );
  const devicesColumns = useDevicesTableColumns(
    `${tableIdPrefix}-devices-v1`,
    capabilities,
    columnPreset?.devices,
  );

  const activeColumns =
    segment === "agents" ? agentsColumns : segment === "finance" ? financeColumns : devicesColumns;

  const sortOptions = useMemo(
    () => sortOptionsForSegment(segment, capabilities),
    [segment, capabilities],
  );
  const sortValue = `${sortField}:${sortDirection}`;
  const activeSortValue = sortOptions.some((opt) => opt.value === sortValue)
    ? sortValue
    : (sortOptions[0]?.value ?? sortValue);

  const segmentItems = useMemo<readonly PageTabItem<M1DataSegment>[]>(
    () => [
      {
        value: "agents",
        label: (
          <>
            <span className="m1d-seg-icon" data-tone="violet" aria-hidden>
              <Headphones size={14} strokeWidth={1.9} />
            </span>
            客服
          </>
        ),
      },
      {
        value: "finance",
        label: (
          <>
            <span className="m1d-seg-icon" data-tone="gold" aria-hidden>
              <Wallet size={14} strokeWidth={1.9} />
            </span>
            资金
          </>
        ),
      },
      {
        value: "devices",
        label: (
          <>
            <span className="m1d-seg-icon" data-tone="teal" aria-hidden>
              <Server size={14} strokeWidth={1.9} />
            </span>
            设备
          </>
        ),
      },
    ],
    [],
  );

  const activeLoading =
    segment === "agents"
      ? Boolean(agents.loading)
      : segment === "finance"
        ? Boolean(finance.loading || finance.monthsLoading)
        : Boolean(devices.loading);

  const toolsDisabled = sortDisabled || activeLoading;

  useEffect(() => {
    sortFocusStateRef.current = "idle";
    if (sortFocusTimerRef.current !== undefined) {
      window.clearTimeout(sortFocusTimerRef.current);
      sortFocusTimerRef.current = undefined;
    }
  }, [segment]);

  useEffect(() => {
    if (toolsDisabled) {
      if (sortFocusStateRef.current === "pending") {
        sortFocusStateRef.current = "waiting";
        if (sortFocusTimerRef.current !== undefined) {
          window.clearTimeout(sortFocusTimerRef.current);
          sortFocusTimerRef.current = undefined;
        }
      }
      return;
    }
    if (sortFocusStateRef.current === "waiting") {
      sortFocusStateRef.current = "idle";
      const activeEl = document.activeElement;
      if (!activeEl || activeEl === document.body || activeEl === document.documentElement) {
        document.getElementById(sortSelectId)?.focus();
      }
    }
  }, [toolsDisabled, sortSelectId]);

  useEffect(() => () => {
    if (sortFocusTimerRef.current !== undefined) window.clearTimeout(sortFocusTimerRef.current);
  }, []);

  if (panelState === "no-groups") {
    return (
      <section className="rd-panel m1d-panel" aria-label={panelTitle}>
        <div className="m1d-state-box" role="status">
          <div className="m1d-nogroup-art" aria-hidden>
            <span className="m1d-nogroup-dot" />
            <span className="m1d-nogroup-dot" data-center="">
              <Users size={20} strokeWidth={1.8} />
            </span>
            <span className="m1d-nogroup-dot" />
          </div>
          <div className="m1d-state-title">
            {panelStateMessage?.title ?? "你还没有负责的客服组"}
          </div>
          <div className="m1d-state-detail">
            {panelStateMessage?.detail ?? "请超级管理员在「客服与分组」给你设置负责组。"}
          </div>
        </div>
      </section>
    );
  }

  if (panelState === "denied") {
    return (
      <section className="rd-panel m1d-panel" aria-label={panelTitle}>
        <div className="m1d-state-box" role="status">
          <span className="m1d-state-icon" data-tone="warn" aria-hidden>
            <Lock size={20} strokeWidth={1.9} />
          </span>
          <div className="m1d-state-title">{panelStateMessage?.title ?? "无权限访问"}</div>
          <div className="m1d-state-detail">
            {panelStateMessage?.detail ??
              "这个账号没有业绩统计的读取权限，需要时联系超级管理员。"}
          </div>
        </div>
      </section>
    );
  }

  const handleSortChange = (nextValue: string) => {
    const [field, dir] = nextValue.split(":");
    if (field && (dir === "ASC" || dir === "DESC")) {
      sortFocusStateRef.current = "pending";
      if (sortFocusTimerRef.current !== undefined) window.clearTimeout(sortFocusTimerRef.current);
      sortFocusTimerRef.current = window.setTimeout(() => {
        if (sortFocusStateRef.current === "pending") sortFocusStateRef.current = "idle";
        sortFocusTimerRef.current = undefined;
      }, 200);
      onSortChange(field as M1DataSortField, dir as M1SortDirection);
    }
  };

  const handleSubmit = (onQuery: () => void) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onQuery();
  };

  const financeEnriched = Boolean(capabilities?.financeEnriched);
  const deviceEnriched = Boolean(capabilities?.deviceEnriched);

  const financeAgentHint =
    segment === "finance" &&
    finance.basis === "PERIOD_EVENT" &&
    !financeEnriched &&
    Boolean(finance.agentPicker.value)
      ? "只列现在还在名下的客户"
      : null;

  return (
    <section className="rd-panel m1d-panel" aria-label={panelTitle}>
      {/* 1. 面板顶行 */}
      <div className="m1d-head">
        <h2 className="m1d-head-title">{panelTitle}</h2>
        <span className="m1d-meta">
          {updatedLabel && <span>{updatedLabel}</span>}
          {syncingNote && <span>· {syncingNote}</span>}
          {onRefresh && (
            <button
              type="button"
              className="m1d-icon-btn"
              aria-label="刷新统计"
              disabled={refreshing}
              onClick={onRefresh}
            >
              <RefreshCw
                size={12}
                strokeWidth={1.9}
                className={refreshing ? "rd-spin" : undefined}
                aria-hidden
              />
            </button>
          )}
        </span>
        <M1HeadlineExplain panelTitle={panelTitle} updateNote={updateNote} />
        <div className="m1d-head-right">
          <span className="m1d-flab">负责组</span>
          <Select
            aria-label="负责组范围"
            value={selectedGroupId}
            disabled={groupDisabled || !onGroupChange}
            onChange={(val) => onGroupChange?.(val)}
            options={groupOptions.map((g) => ({
              value: g.id,
              label: g.name,
              disabled: g.disabled,
            }))}
          />
        </div>
      </div>

      {/* 过时数据或待分组引导条 */}
      {staleBanner && (
        <div className="m1d-banner">
          <Notice
            tone="warn"
            action={
              staleBanner.onRetry && (
                <Button
                  size="sm"
                  loading={staleBanner.retrying}
                  loadingText="重试中…"
                  onClick={staleBanner.onRetry}
                >
                  重试
                </Button>
              )
            }
          >
            <strong>以下是 {staleBanner.timestampText} 的数据，刷新失败。</strong>
            {staleBanner.detail ?? "统计资料暂时无法确认，请重试。"}
          </Notice>
        </div>
      )}

      {infoBanner && (
        <div className="m1d-banner">
          <Notice
            tone="progress"
            action={
              infoBanner.actionLabel && infoBanner.onAction ? (
                <Button size="sm" onClick={infoBanner.onAction}>
                  {infoBanner.actionLabel}
                </Button>
              ) : undefined
            }
          >
            {infoBanner.text}
          </Notice>
        </div>
      )}

      {/* 2. 四数汇总条 */}
      <M1HeadlineStrip headline={headline} />

      {/* 3. 工具行：客服 / 资金 / 设备 + 排序 + 显示更多列 */}
      <div className="m1d-toolrow">
        <PageTabs<M1DataSegment>
          label="数据视角"
          value={segment}
          items={segmentItems}
          ids={tabIds}
          onChange={onSegmentChange}
        />
        <div className="m1d-toolrow-right">
          <span className="m1d-flab">排序</span>
          <Select
            id={sortSelectId}
            aria-label="排序"
            value={activeSortValue}
            disabled={toolsDisabled}
            onChange={handleSortChange}
            options={sortOptions.map((opt) => ({ value: opt.value, label: opt.label }))}
          />
          <ColumnPicker
            columns={activeColumns}
            title="显示更多列"
            sub="按账号记住你的选择。"
            groupHints={segment === "agents" ? AGENTS_COLUMN_GROUP_HINTS : undefined}
            showLockedAsNote
            disabled={toolsDisabled}
          />
        </div>
      </div>

      {/* 4. 当前视角面板 */}
      <div {...tabIds.panel(segment)}>
        {segment === "agents" && (
          <>
            <form className="m1d-fb" role="search" onSubmit={handleSubmit(agents.onQuery)}>
              <div className="m1d-search-wrap">
                <Search size={14} className="m1d-search-ico" aria-hidden />
                <Input
                  type="search"
                  aria-label="搜索客服"
                  placeholder="客服名字或登录名"
                  maxLength={200}
                  value={agents.searchDraft}
                  onChange={(e) => agents.onSearchDraftChange(e.target.value)}
                />
              </div>
              <span className="m1d-flab">余额币种</span>
              <Select
                aria-label="余额币种"
                value={agents.currency}
                onChange={agents.onCurrencyChange}
                options={agents.currencyOptions.map((c) => ({ value: c, label: c }))}
              />
              <Button type="submit" loading={agents.loading}>
                查询
              </Button>
              <Button
                variant="ghost"
                stableReason
                disabledReason={!agents.canClear ? "没有已应用的筛选条件" : undefined}
                onClick={agents.onClear}
              >
                清除筛选
              </Button>
            </form>

            <AppliedChipsBar chips={agents.appliedChips} />

            {agents.cancelled ? (
              <div className="m1d-state-box" role="status">
                <span className="m1d-state-icon" aria-hidden>
                  <RefreshCw size={20} strokeWidth={1.9} />
                </span>
                <div className="m1d-state-title">已取消加载，筛选条件不变。</div>
                <div className="m1d-state-detail">点「重试」从第一页重新读取。</div>
                {agents.onRetry && (
                  <div className="m1d-state-action">
                    <Button onClick={agents.onRetry}>重试</Button>
                  </div>
                )}
              </div>
            ) : agents.error ? (
              <div className="m1d-state-box" role="alert" data-module-health-state="error">
                <span className="m1d-state-icon" data-tone="danger" aria-hidden>
                  <ShieldAlert size={20} strokeWidth={1.9} />
                </span>
                <div className="m1d-state-title">统计数据加载失败</div>
                <div className="m1d-state-detail">{agents.error}</div>
                {agents.onRetry && (
                  <div className="m1d-state-action">
                    <Button loading={agents.retrying} loadingText="重试中…" onClick={agents.onRetry}>
                      重试
                    </Button>
                  </div>
                )}
              </div>
            ) : !agents.loading && agents.rows.length === 0 ? (
              <div className="m1d-state-box" role="status">
                <span className="m1d-state-icon" data-tone="violet" aria-hidden>
                  <Users size={20} strokeWidth={1.9} />
                </span>
                <div className="m1d-state-title">
                  {agents.emptyTitle ?? "没有符合条件的客服。"}
                </div>
                <div className="m1d-state-detail">
                  {agents.emptyDetail ?? "换个名字或登录名再查。"}
                </div>
                {agents.canClear && (
                  <div className="m1d-state-action">
                    <Button onClick={agents.onClear}>清除筛选</Button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <M1AgentsTable
                  rows={agents.rows}
                  columns={agentsColumns}
                  currency={agents.currency}
                  capabilities={capabilities}
                  sortField={sortField as M1AgentSortField}
                  sortDirection={sortDirection}
                  loading={agents.loading}
                  onOpenAgentCustomers={agents.onOpenAgentCustomers}
                  onOpenAgentTodo={agents.onOpenAgentTodo}
                  onOpenAgentDevices={agents.onOpenAgentDevices}
                  onOpenAgentFinance={agents.onOpenAgentFinance}
                  onOpenAgentLeaderboard={agents.onOpenAgentLeaderboard}
                />
                {agents.loading && agents.rows.length === 0 ? (
                  <div className="m1d-loadline" role="status">
                    <Loader2 size={14} className="rd-spin" aria-hidden />
                    <span>正在加载…</span>
                    {agents.onCancelLoad && (
                      <Button size="sm" onClick={agents.onCancelLoad}>
                        取消
                      </Button>
                    )}
                  </div>
                ) : (
                  <M1DataPager label="客服经营数据" pager={agents.pager} />
                )}
              </>
            )}
          </>
        )}

        {segment === "finance" && (
          <>
            {!finance.monthsLoading && !finance.monthsError && (
              <M1FinanceSummary summary={finance.summary} currency={finance.currency} basis={finance.basis} />
            )}

            <form className="m1d-fb" role="search" onSubmit={handleSubmit(finance.onQuery)}>
              <span className="m1d-flab">统计规则</span>
              <Select
                aria-label="统计规则"
                value={finance.basis}
                onChange={(val) =>
                  finance.onBasisChange(val === "CURRENT_CUSTOMER" ? "CURRENT_CUSTOMER" : "PERIOD_EVENT")
                }
                options={[
                  { value: "PERIOD_EVENT", label: "按发生时归属" },
                  { value: "CURRENT_CUSTOMER", label: "按现在的客户" },
                ]}
              />

              {finance.basis === "PERIOD_EVENT" && (
                <>
                  <span className="m1d-flab">月份</span>
                  <Select
                    aria-label="统计月份"
                    value={finance.monthsLoading || finance.monthsError ? "" : finance.month}
                    disabled={Boolean(finance.monthsLoading || finance.monthsError)}
                    placeholder={
                      finance.monthsLoading
                        ? "加载后可选"
                        : finance.monthsError
                          ? "月份不可用"
                          : "选择月份"
                    }
                    onChange={finance.onMonthChange}
                    options={finance.monthOptions.map((m) => ({ value: m, label: m }))}
                  />
                </>
              )}

              <M1AgentPicker
                {...finance.agentPicker}
                disabled={Boolean(finance.agentPicker.disabled || finance.monthsLoading || finance.monthsError)}
              />

              {financeEnriched && finance.onEventKindChange && (
                <Select
                  aria-label="资金类型"
                  value={finance.eventKind}
                  disabled={Boolean(finance.monthsLoading || finance.monthsError)}
                  onChange={(val) => finance.onEventKindChange?.(val as M1FinanceEventKind | "")}
                  options={FINANCE_KIND_OPTIONS}
                />
              )}

              <div className="m1d-search-wrap">
                <Search size={14} className="m1d-search-ico" aria-hidden />
                <Input
                  type="search"
                  aria-label="搜索客户"
                  placeholder="客户名称或用户编码"
                  maxLength={200}
                  value={finance.searchDraft}
                  onChange={(e) => finance.onSearchDraftChange(e.target.value)}
                />
              </div>

              <span className="m1d-flab">币种</span>
              <Select
                aria-label="资金币种"
                value={finance.currency}
                onChange={finance.onCurrencyChange}
                options={finance.currencyOptions.map((c) => ({ value: c, label: c }))}
              />

              <Button
                type="submit"
                loading={Boolean(finance.loading)}
                disabled={Boolean(finance.monthsLoading || finance.monthsError)}
              >
                查询
              </Button>
              <Button
                variant="ghost"
                stableReason
                disabledReason={!finance.canClear ? "没有已应用的筛选条件" : undefined}
                onClick={finance.onClear}
              >
                清除筛选
              </Button>
            </form>

            <AppliedChipsBar chips={finance.appliedChips} extraNote={financeAgentHint} />

            {finance.monthsLoading ? (
              <div className="m1d-state-box" role="status">
                <span className="m1d-state-icon" aria-hidden>
                  <Loader2 size={20} className="rd-spin" />
                </span>
                <div className="m1d-state-detail">正在加载统计月份…</div>
              </div>
            ) : finance.monthsError ? (
              <div className="m1d-state-box" role="alert" data-module-health-state="error">
                <span className="m1d-state-icon" data-tone="danger" aria-hidden>
                  <ShieldAlert size={20} strokeWidth={1.9} />
                </span>
                <div className="m1d-state-title">统计月份加载失败</div>
                <div className="m1d-state-detail">{finance.monthsError}</div>
                {finance.onRetryMonths && (
                  <div className="m1d-state-action">
                    <Button
                      loading={finance.monthsRetrying}
                      loadingText="重试中…"
                      onClick={finance.onRetryMonths}
                    >
                      重试
                    </Button>
                  </div>
                )}
              </div>
            ) : finance.cancelled ? (
              <div className="m1d-state-box" role="status">
                <span className="m1d-state-icon" aria-hidden>
                  <RefreshCw size={20} strokeWidth={1.9} />
                </span>
                <div className="m1d-state-title">已取消加载，筛选条件不变。</div>
                <div className="m1d-state-detail">点「重试」从第一页重新读取。</div>
                {finance.onRetry && (
                  <div className="m1d-state-action">
                    <Button onClick={finance.onRetry}>重试</Button>
                  </div>
                )}
              </div>
            ) : finance.error ? (
              <div className="m1d-state-box" role="alert" data-module-health-state="error">
                <span className="m1d-state-icon" data-tone="danger" aria-hidden>
                  <ShieldAlert size={20} strokeWidth={1.9} />
                </span>
                <div className="m1d-state-title">资金记录加载失败</div>
                <div className="m1d-state-detail">{finance.error}</div>
                {finance.onRetry && (
                  <div className="m1d-state-action">
                    <Button
                      loading={finance.retrying}
                      loadingText="重试中…"
                      onClick={finance.onRetry}
                    >
                      重试
                    </Button>
                  </div>
                )}
              </div>
            ) : !finance.loading && finance.rows.length === 0 ? (
              <div className="m1d-state-box" role="status">
                <span className="m1d-state-icon" data-tone="gold" aria-hidden>
                  <Wallet size={20} strokeWidth={1.9} />
                </span>
                <div className="m1d-state-title">
                  {finance.emptyTitle ??
                    (finance.basis === "PERIOD_EVENT" && finance.month && !finance.appliedChips?.length
                      ? `${finance.month} 还没有资金记录。`
                      : "没有符合条件的资金记录。")}
                </div>
                <div className="m1d-state-detail">
                  {finance.emptyDetail ??
                    (financeEnriched
                      ? "客户充值、购机、退款、付费消费或提现后，会显示在这里；也可以换个月份看。"
                      : "客户充值、购机、退款或付费消费后，会显示在这里；也可以换个月份看。")}
                </div>
                {finance.canClear && (
                  <div className="m1d-state-action">
                    <Button onClick={finance.onClear}>清除筛选</Button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <M1FinanceTable
                  rows={finance.rows}
                  columns={financeColumns}
                  basis={finance.basis}
                  currency={finance.currency}
                  timeZoneLabel={finance.timeZoneLabel}
                  capabilities={capabilities}
                  sortField={sortField as M1FinanceSortField}
                  sortDirection={sortDirection}
                  loading={finance.loading}
                  onOpenCustomerFinance={finance.onOpenCustomerFinance}
                  onOpenCustomerDetail={finance.onOpenCustomerDetail}
                />
                {finance.loading && finance.rows.length === 0 ? (
                  <div className="m1d-loadline" role="status">
                    <Loader2 size={14} className="rd-spin" aria-hidden />
                    <span>正在加载…</span>
                    {finance.onCancelLoad && (
                      <Button size="sm" onClick={finance.onCancelLoad}>
                        取消
                      </Button>
                    )}
                  </div>
                ) : (
                  <M1DataPager label="资金记录明细" pager={finance.pager} />
                )}
              </>
            )}
          </>
        )}

        {segment === "devices" && (
          <>
            <form className="m1d-fb" role="search" onSubmit={handleSubmit(devices.onQuery)}>
              <M1AgentPicker {...devices.agentPicker} />

              {deviceEnriched && devices.onStatusFilterChange && (
                <Select
                  aria-label="设备状态"
                  value={devices.statusFilter}
                  onChange={(val) =>
                    devices.onStatusFilterChange?.(val as M1DeviceStatusFilter | "")
                  }
                  options={DEVICE_STATUS_OPTIONS}
                />
              )}

              <div className="m1d-search-wrap">
                <Search size={14} className="m1d-search-ico" aria-hidden />
                <Input
                  type="search"
                  aria-label="搜索客户"
                  placeholder="客户名称或用户编码"
                  maxLength={200}
                  value={devices.searchDraft}
                  onChange={(e) => devices.onSearchDraftChange(e.target.value)}
                />
              </div>

              <Button type="submit" loading={devices.loading}>
                查询
              </Button>
              <Button
                variant="ghost"
                stableReason
                disabledReason={!devices.canClear ? "没有已应用的筛选条件" : undefined}
                onClick={devices.onClear}
              >
                清除筛选
              </Button>
            </form>

            <AppliedChipsBar chips={devices.appliedChips} />

            {devices.cancelled ? (
              <div className="m1d-state-box" role="status">
                <span className="m1d-state-icon" aria-hidden>
                  <RefreshCw size={20} strokeWidth={1.9} />
                </span>
                <div className="m1d-state-title">已取消加载，筛选条件不变。</div>
                <div className="m1d-state-detail">点「重试」从第一页重新读取。</div>
                {devices.onRetry && (
                  <div className="m1d-state-action">
                    <Button onClick={devices.onRetry}>重试</Button>
                  </div>
                )}
              </div>
            ) : devices.error ? (
              <div className="m1d-state-box" role="alert" data-module-health-state="error">
                <span className="m1d-state-icon" data-tone="danger" aria-hidden>
                  <ShieldAlert size={20} strokeWidth={1.9} />
                </span>
                <div className="m1d-state-title">设备列表加载失败</div>
                <div className="m1d-state-detail">{devices.error}</div>
                {devices.onRetry && (
                  <div className="m1d-state-action">
                    <Button
                      loading={devices.retrying}
                      loadingText="重试中…"
                      onClick={devices.onRetry}
                    >
                      重试
                    </Button>
                  </div>
                )}
              </div>
            ) : !devices.loading && devices.rows.length === 0 ? (
              <div className="m1d-state-box" role="status">
                <span className="m1d-state-icon" aria-hidden>
                  <Server size={20} strokeWidth={1.9} />
                </span>
                <div className="m1d-state-title">
                  {devices.emptyTitle ?? "没有符合条件的设备。"}
                </div>
                <div className="m1d-state-detail">
                  {devices.emptyDetail ??
                    (deviceEnriched
                      ? "换个状态、专属客服或用户编码再查。"
                      : "换个专属客服或用户编码再查。")}
                </div>
                {devices.canClear && (
                  <div className="m1d-state-action">
                    <Button onClick={devices.onClear}>清除筛选</Button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <M1DevicesTable
                  rows={devices.rows}
                  columns={devicesColumns}
                  earningsCurrency={devices.earningsCurrency}
                  capabilities={capabilities}
                  sortField={sortField as M1DeviceSortField}
                  sortDirection={sortDirection}
                  loading={devices.loading}
                  onOpenCustomerDevices={devices.onOpenCustomerDevices}
                  onOpenCustomerDetail={devices.onOpenCustomerDetail}
                />
                {devices.loading && devices.rows.length === 0 ? (
                  <div className="m1d-loadline" role="status">
                    <Loader2 size={14} className="rd-spin" aria-hidden />
                    <span>正在加载…</span>
                    {devices.onCancelLoad && (
                      <Button size="sm" onClick={devices.onCancelLoad}>
                        取消
                      </Button>
                    )}
                  </div>
                ) : (
                  <M1DataPager label="客户设备列表" pager={devices.pager} />
                )}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}

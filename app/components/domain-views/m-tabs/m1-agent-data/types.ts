import type { ReactNode } from "react";

/**
 * M1 客服工作台「数据」页签 · 客服经营数据面板契约类型。
 * 纯展示与回调契约：不发起请求，不直接依赖权限 store 或 API client，
 * 供接线层把 support-analytics-client 返回值直接映射到本面板。
 */

export type M1DataSegment = "agents" | "finance" | "devices";

export type M1FinanceBasis = "PERIOD_EVENT" | "CURRENT_CUSTOMER";

export type M1FinanceEventKind =
  | "DEPOSIT"
  | "WITHDRAW"
  | "DEVICE_PURCHASE"
  | "DEVICE_REFUND"
  | "PAID_CONSUME";

export type M1DeviceStatusFilter =
  | "ONLINE"
  | "OFFLINE"
  | "NO_HEARTBEAT"
  | "DEACTIVATED"
  | "NOT_APPLICABLE"
  | "UNKNOWN";

export type M1SortDirection = "ASC" | "DESC";

export type M1AgentSortField =
  | "BOUND_CUSTOMER_COUNT"
  | "ACTIVE_CUSTOMER_COUNT"
  | "WAITING_REPLY_COUNT"
  | "DUE_COUNT"
  | "FIRST_CONFIRMED_CUSTOMER_COUNT"
  | "DEVICE_COUNT"
  | "PERSONAL_DEPOSIT";

export type M1FinanceSortField = "SUCCEEDED_AT" | "AMOUNT";

export type M1DeviceSortField = "HASHRATE" | "LAST_ACTIVE_AT" | "DEVICE_COUNT";

export type M1DataSortField = M1AgentSortField | M1FinanceSortField | M1DeviceSortField;

/** 快照分页一致性状态：PARTIAL / UNKNOWN 时禁止越界或盲翻页。 */
export type M1VersionState = "READY" | "PARTIAL" | "UNKNOWN";

/**
 * 后端能力门（B350 / B351 / B352）。
 * 未传的项默认 false，只展示现网已可用字段并把其余列标「暂未开放」。
 */
export interface M1AgentDataCapabilities {
  /** B352：客服表「待回复 / 待维护」列与排序。 */
  agentTodo?: boolean;
  /** B350：资金表等级、专属客服与组、渠道、商品、首充标记及「类型」筛选。 */
  financeEnriched?: boolean;
  /** B351：设备表客户昵称/等级、专属客服与组、最近心跳、暂无心跳与「状态」筛选。 */
  deviceEnriched?: boolean;
  /** 设备表「累计收益」列；不传时跟随 deviceEnriched。 */
  deviceEarnings?: boolean;
}

/** 诚实计数：明确区分真实 0、部分已数到、读不到（带原因）与无权限。 */
export interface M1MeasuredCount {
  status: "EXACT" | "PARTIAL" | "UNKNOWN" | "DENIED";
  /** EXACT 时为准确数；PARTIAL 或 UNKNOWN 时可带已观察到的计数（如「已数到 140」）。 */
  value?: number | null;
  /** 非 EXACT 时的中文原因，显示在气泡与 aria-label 中。 */
  reason?: string | null;
}

/** 诚实金额：保留后端十进制字符串，不经 JS 浮点舍入。 */
export interface M1MeasuredMoney {
  status: "EXACT" | "PARTIAL" | "UNKNOWN" | "DENIED";
  /** 十进制原文（支持负号，如 "-1250.5"）。 */
  value?: string | null;
  currency?: string | null;
  reason?: string | null;
}

/** 诚实十进制指标（如设备算力）。 */
export interface M1MeasuredDecimal {
  status: "EXACT" | "PARTIAL" | "UNKNOWN" | "DENIED";
  value?: string | number | null;
  reason?: string | null;
}

export interface M1GroupOption {
  /** 空字符串 "" 表示「全部获准范围 / 全部负责组」。 */
  id: string;
  name: string;
  /** 可选固定色槽 1..6；不传时按 id 稳定映射。 */
  colorSlot?: 1 | 2 | 3 | 4 | 5 | 6;
  disabled?: boolean;
}

export interface M1AgentIdentity {
  adminId?: string | number;
  name: string;
  nickname?: string | null;
  username?: string | null;
  groupId?: string | number | null;
  groupName?: string | null;
  accountStatus?: "ACTIVE" | "DISABLED" | "UNKNOWN";
}

export interface M1AgentPickerOption {
  id: string;
  name: string;
  nickname?: string | null;
  username: string;
  groupId?: string | number | null;
  groupName?: string | null;
  accountStatus?: "ACTIVE" | "DISABLED" | "UNKNOWN";
}

export interface M1AgentPickerProps {
  /** 空字符串 "" 表示「全部专属客服」。 */
  value: string;
  /** 选中项详情（远程搜索场景下即使当前选项列表不含该项也能正确回显头像与名字）。 */
  selectedOption?: M1AgentPickerOption | null;
  /** 静态/当前已加载候选列表。 */
  options: readonly M1AgentPickerOption[];
  /** 可选远程搜索回调；不传时在 options 中按名字/花名/登录名/组名本地过滤。 */
  optionsFor?: (query: string, signal: AbortSignal) => Promise<readonly M1AgentPickerOption[]>;
  onChange: (agentId: string, option: M1AgentPickerOption | null) => void;
  disabled?: boolean;
  /** 仅开发预览或特定引导使用：初始展开弹层与默认输入词。 */
  defaultOpen?: boolean;
  defaultQuery?: string;
}

export interface M1AppliedChip {
  title?: string;
  key: string;
  label: string;
  onRemove: () => void;
}

export interface M1DataPagerState {
  page: number;
  pageSize: number;
  sizes: readonly number[];
  /** null 表示总数未知（部分同步或版本变化）。 */
  total: number | null;
  /** 当前已观察到的条数（total 为 null 时显示「已数到 N 条」或「已列出 M 条」）。 */
  observedCount?: number | null;
  /** 当前页实际返回的行数。 */
  currentPageCount: number;
  versionState?: M1VersionState;
  loading?: boolean;
  canNext?: boolean;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}

export interface M1HeadlineState {
  loading?: boolean;
  error?: string | null;
  retrying?: boolean;
  onRetry?: () => void;
  boundCustomers: M1MeasuredCount;
  activeCustomers: M1MeasuredCount;
  firstConfirmedCustomers: M1MeasuredCount;
  deviceCount: M1MeasuredCount;
  onOpenBoundCustomers?: () => void;
  onOpenActiveCustomers?: () => void;
  onOpenFirstConfirmedCustomers?: () => void;
  onOpenDevices?: () => void;
}

export interface M1AgentRow {
  adminId: string | number;
  name: string;
  nickname?: string | null;
  username: string;
  groupId?: string | number | null;
  groupName?: string | null;
  accountStatus: "ACTIVE" | "DISABLED" | "UNKNOWN";
  isSupervisor?: boolean;
  /** 停用但名下仍有客户需交接。 */
  needsHandover?: boolean;
  /** 可选列「专属客服资格」。 */
  isDedicatedQualified?: boolean | null;
  boundCustomers: M1MeasuredCount;
  monthlyNewCustomers: M1MeasuredCount;
  active30d: M1MeasuredCount;
  inactive30d: M1MeasuredCount;
  unknown30d?: M1MeasuredCount;
  waitingReply?: M1MeasuredCount;
  dueFollowup?: M1MeasuredCount;
  firstConfirmed: M1MeasuredCount;
  unconfirmed: M1MeasuredCount;
  deviceCount: M1MeasuredCount;
  customerBalance: M1MeasuredMoney;
  withdrawingAmount: M1MeasuredMoney;
  cumulativeDeposit?: M1MeasuredMoney;
  cumulativeDevicePurchase?: M1MeasuredMoney;
  completedWithdraw?: M1MeasuredMoney;
  /** 为 false 时隐藏「看业绩」入口。 */
  canOpenLeaderboard?: boolean;
}

export interface M1AgentsViewProps {
  searchDraft: string;
  onSearchDraftChange: (value: string) => void;
  appliedSearch?: string;
  currency: string;
  currencyOptions: readonly string[];
  onCurrencyChange: (currency: string) => void;
  appliedChips?: readonly M1AppliedChip[];
  canClear?: boolean;
  onQuery: () => void;
  onClear: () => void;
  rows: readonly M1AgentRow[];
  loading?: boolean;
  onCancelLoad?: () => void;
  cancelled?: boolean;
  error?: string | null;
  retrying?: boolean;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDetail?: string;
  pager: M1DataPagerState;
  onOpenAgentCustomers?: (
    row: M1AgentRow,
    preset?: "all" | "active30d" | "firstConfirmed" | "unconfirmed",
  ) => void;
  onOpenAgentTodo?: (row: M1AgentRow, reason: "waitingReply" | "dueFollowup") => void;
  onOpenAgentDevices?: (row: M1AgentRow) => void;
  onOpenAgentFinance?: (row: M1AgentRow, focus?: "balance" | "deposit") => void;
  onOpenAgentLeaderboard?: (row: M1AgentRow) => void;
}

export interface M1FinanceSummaryState {
  /** 仅超管、按发生时归属且未选定单个专属客服时展示左侧「没算给任何客服的业绩额」。 */
  showUnattributed?: boolean;
  unattributedPeriodLabel?: string;
  unattributedLoading?: boolean;
  unattributedError?: string | null;
  unattributedRetrying?: boolean;
  onRetryUnattributed?: () => void;
  unassignedPerformance?: M1MeasuredMoney;
  unknownOwnerPerformance?: M1MeasuredMoney;
  /** 右侧「当前客户资金」周期与范围注记（如「当前 · 不随月份变 · USDT」）。 */
  currentFundsScopeLabel?: ReactNode;
  currentFundsLoading?: boolean;
  currentFundsError?: string | null;
  currentFundsRetrying?: boolean;
  onRetryCurrentFunds?: () => void;
  currentBalance: M1MeasuredMoney;
  withdrawingAmount: M1MeasuredMoney;
  completedWithdrawAmount: M1MeasuredMoney;
  completedWithdrawNetAmount: M1MeasuredMoney;
  onOpenFundDetail?: (
    metric:
      | "currentBalance"
      | "withdrawingAmount"
      | "completedWithdrawAmount"
      | "completedWithdrawNetAmount",
  ) => void;
  /** 是否显示「按订单和付款记录统计」折叠行（默认两种统计规则都显示）。 */
  showOrderBasisFold?: boolean;
  orderBasisDefaultOpen?: boolean;
  orderBasisOpen?: boolean;
  onOrderBasisOpenChange?: (open: boolean) => void;
  orderBasisLoading?: boolean;
  orderBasisError?: string | null;
  orderBasisRetrying?: boolean;
  onRetryOrderBasis?: () => void;
  orderBasisNote?: string;
  firstPaidCustomers?: M1MeasuredCount;
  periodDeposit?: M1MeasuredMoney;
  periodDevicePurchase?: M1MeasuredMoney;
  cumulativeDeposit?: M1MeasuredMoney;
  onOpenOrderBasisDetail?: (
    metric: "firstPaidCustomers" | "periodDeposit" | "periodDevicePurchase" | "cumulativeDeposit",
  ) => void;
}

export interface M1FinanceRow {
  id: string;
  userId: string | number;
  userNo: string;
  customerName?: string | null;
  customerLevel?: string | null;
  ownerState?: "ASSIGNED" | "UNASSIGNED" | "UNKNOWN";
  owner?: M1AgentIdentity | null;
  eventKind: M1FinanceEventKind;
  channel?: string | null;
  isFirstDeposit?: boolean;
  /** 可选三态首充判定；UNKNOWN 时在类型旁展示「首充没查清」。 */
  firstDepositStatus?: "YES" | "NO" | "UNKNOWN";
  amount: M1MeasuredMoney;
  productSummary?: string | null;
  orderNo?: string | null;
  succeededAt?: string | null;
}

export interface M1FinanceViewProps {
  summary: M1FinanceSummaryState;
  basis: M1FinanceBasis;
  onBasisChange: (basis: M1FinanceBasis) => void;
  month: string;
  monthOptions: readonly string[];
  onMonthChange: (month: string) => void;
  monthsLoading?: boolean;
  monthsError?: string | null;
  monthsRetrying?: boolean;
  onRetryMonths?: () => void;
  agentPicker: M1AgentPickerProps;
  eventKind: M1FinanceEventKind | "";
  onEventKindChange?: (kind: M1FinanceEventKind | "") => void;
  searchDraft: string;
  onSearchDraftChange: (value: string) => void;
  currency: string;
  currencyOptions: readonly string[];
  onCurrencyChange: (currency: string) => void;
  appliedChips?: readonly M1AppliedChip[];
  canClear?: boolean;
  onQuery: () => void;
  onClear: () => void;
  rows: readonly M1FinanceRow[];
  timeZoneLabel?: string;
  loading?: boolean;
  onCancelLoad?: () => void;
  cancelled?: boolean;
  error?: string | null;
  retrying?: boolean;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDetail?: string;
  pager: M1DataPagerState;
  onOpenCustomerFinance?: (row: M1FinanceRow) => void;
  onOpenCustomerDetail?: (row: M1FinanceRow) => void;
}

export interface M1DeviceRow {
  id: string;
  deviceName: string;
  /** HARDWARE / MOBILE / CLOUD / CLOUD_SHARE / PHONE 等，自动映射到中文类型与图标。 */
  deviceType: string;
  userId: string | number;
  userNo: string;
  customerName?: string | null;
  customerLevel?: string | null;
  ownerState?: "ASSIGNED" | "UNASSIGNED" | "UNKNOWN";
  owner?: M1AgentIdentity | null;
  hashrate: M1MeasuredDecimal;
  lifecycleStatus?: string | null;
  holdingStatus?: "ACTIVE" | "DEACTIVATED" | "INACTIVE" | "UNKNOWN" | string | null;
  connectionStatus?: "ONLINE" | "OFFLINE" | "NO_HEARTBEAT" | "NOT_APPLICABLE" | "UNKNOWN" | string | null;
  deactivatedAt?: string | null;
  lastHeartbeatAt?: string | null;
  /** 可选已格式化的相对心跳时间（如「刚刚」「2 分钟前」）；不传时展示 ListTime。 */
  lastHeartbeatRelative?: string | null;
  source?: string | null;
  activatedAt?: string | null;
  cumulativeEarnings?: M1MeasuredMoney;
}

export interface M1DevicesViewProps {
  agentPicker: M1AgentPickerProps;
  statusFilter: M1DeviceStatusFilter | "";
  onStatusFilterChange?: (status: M1DeviceStatusFilter | "") => void;
  searchDraft: string;
  onSearchDraftChange: (value: string) => void;
  appliedChips?: readonly M1AppliedChip[];
  canClear?: boolean;
  onQuery: () => void;
  onClear: () => void;
  rows: readonly M1DeviceRow[];
  earningsCurrency?: string;
  loading?: boolean;
  onCancelLoad?: () => void;
  cancelled?: boolean;
  error?: string | null;
  retrying?: boolean;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDetail?: string;
  pager: M1DataPagerState;
  onOpenCustomerDevices?: (row: M1DeviceRow) => void;
  onOpenCustomerDetail?: (row: M1DeviceRow) => void;
}

export interface M1StaleBanner {
  timestampText: string;
  detail?: string;
  retrying?: boolean;
  onRetry?: () => void;
}

export interface M1InfoBanner {
  text: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
}

export interface M1AgentDataPanelProps {
  /** 面板级阻断态：无负责组 / 无业绩统计权限。 */
  panelState?: "ready" | "no-groups" | "denied";
  panelStateMessage?: { title?: string; detail?: string };
  /** 面板标题，默认按 scopeMode 取「客服经营数据」或「我的分组数据」。 */
  title?: string;
  scopeMode?: "all" | "managed";
  updatedLabel?: ReactNode;
  updateNote?: string;
  syncingNote?: string | null;
  refreshing?: boolean;
  onRefresh?: () => void;
  groupOptions: readonly M1GroupOption[];
  selectedGroupId: string;
  onGroupChange?: (groupId: string) => void;
  groupDisabled?: boolean;
  staleBanner?: M1StaleBanner | null;
  infoBanner?: M1InfoBanner | null;
  capabilities?: M1AgentDataCapabilities;
  headline: M1HeadlineState;
  segment: M1DataSegment;
  onSegmentChange: (segment: M1DataSegment) => void;
  sortField: M1DataSortField;
  sortDirection: M1SortDirection;
  onSortChange: (field: M1DataSortField, direction: M1SortDirection) => void;
  sortDisabled?: boolean;
  agents: M1AgentsViewProps;
  finance: M1FinanceViewProps;
  devices: M1DevicesViewProps;
  /** localStorage 选列键前缀，默认 "m1-data"。 */
  tableIdPrefix?: string;
  /** 可选临时列可见预设（不改写本地记忆，用于引导入口或开发预览）。 */
  columnPreset?: {
    agents?: readonly string[];
    finance?: readonly string[];
    devices?: readonly string[];
  };
}

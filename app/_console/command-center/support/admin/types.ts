import type {
  SupportAgentIdentity,
  SupportBindingSourceKey,
  SupportBindingsChartProps,
  SupportBlockStatus,
  SupportLinkSpec,
} from "../types";

/** 超管「客服」卡 · 本月各组的一行（M1 客户统计平台概览，只显示不可点，PRD §5）。 */
export interface AdminSupportGroupRow {
  groupId: string;
  name: string;
  /** 本月业绩额（USDT 十进制原值字符串，可为负；读不到传 null 写「—」）。 */
  performanceUsdt: string | null;
  performanceUnavailableReason?: string;
  /** 本月首充人数（读不到传 null 写「—」）。 */
  firstDepositCount: number | null;
  firstDepositUnavailableReason?: string;
}

/** 超管「客服」卡 · 个人排行的一行（业绩榜「业绩额 · 全员 · 本月」，只显示不可点，PRD §5）。 */
export interface AdminSupportPersonRow {
  staffId: string;
  /** 榜单原名次；整榜名次未定时传 null（写「—」，悬停「这一版榜单名次未定」）。 */
  rank: number | null;
  /** 是否并列（true 时写「并列第 N」，否则「第 N」）。 */
  tied?: boolean;
  agent: SupportAgentIdentity;
  avatarUrl?: string | null;
  avatarTone?: number;
  /** 业绩额（USDT 十进制原值字符串，可为负；读不到传 null 写「—」）。 */
  performanceUsdt: string | null;
  performanceUnavailableReason?: string;
  /** 成绩待核标记（true 时在金额下写「待核」）。 */
  pendingAudit?: boolean;
  /** 首充人数（读不到传 null 写「—」）。 */
  firstDepositCount: number | null;
  firstDepositUnavailableReason?: string;
}

/** 本月业绩 · 各组子区（独立加载/失败，失败时待分组客服照常显示）。 */
export interface AdminSupportGroupsSection {
  status: SupportBlockStatus;
  /** 数据截至时间，如「截至 13:00」；失败/未知时写「截至 —」。 */
  asOf?: string;
  /** 统计延迟等状态提示（如「统计更新延迟」）。 */
  statusNote?: string;
  rows: readonly AdminSupportGroupRow[];
  emptyText?: string;
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  unavailableTitle?: string;
  unavailableDetail?: string;
}

/** 本月业绩 · 待分组客服（或无组时的客服个人排行）子区。 */
export interface AdminSupportPeopleSection {
  status: SupportBlockStatus;
  /** 榜单截至时间，如「截至 13:00」。 */
  asOf?: string;
  /** 榜单延迟或更新失败标记提示（按 M6 回包）。 */
  statusNote?: string;
  /** 整榜名次未定（暂定）：为 true 时整表名次写「—」，悬停「这一版榜单名次未定」。 */
  provisional?: boolean;
  rows: readonly AdminSupportPersonRow[];
  /** 「查看全部 ›」入口（进业绩榜默认业绩额·全员·本月）；不传或无 href/onClick 时不出现（OP-133）。 */
  leaderboardLink?: SupportLinkSpec | null;
  emptyText?: string;
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  unavailableTitle?: string;
  unavailableDetail?: string;
}

/** 分区 1：本月业绩（各组 + 待分组客服；全平台无有效组时只剩个人排行前 9）。 */
export interface AdminSupportPerformanceSection {
  /** 整区加载中（如首次进页）；为 "loading" 时显示整区骨架。 */
  status?: "ready" | "loading";
  /** 月份标签，如「12 月」。 */
  monthLabel: string;
  /** 全平台是否存在有效客服组（按组目录判断，PRD §5）；false 时只显示「客服个人排行」前 9 和说明。 */
  hasGroups: boolean;
  groups?: AdminSupportGroupsSection;
  people: AdminSupportPeopleSection;
}

/** 分区 2：覆盖（当前五类互斥，不相加、不可点；B315 明确不支持时为 unavailable）。 */
export interface AdminSupportCoverageSection {
  status: SupportBlockStatus;
  /** 截至时间，如「当前 · 截至 13:05」。 */
  asOf?: string;
  /** 统计延迟提示。 */
  statusNote?: string;
  /** 五类互斥人数；读不到传 null 写「—」，不写 0。 */
  counts?: {
    boundWithGroup: number | null;
    boundWithoutGroup: number | null;
    groupPool: number | null;
    globalUnrouted: number | null;
    abnormal: number | null;
  };
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  emptyTitle?: string;
  unavailableTitle?: string;
  unavailableDetail?: string;
}

/** 全平台当前绑定来源单项（只显示不可点，0 的类不渲染）。 */
export interface AdminSupportSourceItem {
  key: SupportBindingSourceKey;
  label: string;
  count: number;
}

/** 分区 3 上半：当前绑定来源（B310 交付前为 unavailable）。 */
export interface AdminSupportSourcesSection {
  status: SupportBlockStatus;
  /** 截至时间，如「当前 · 截至 13:04」。 */
  asOf?: string;
  items: readonly AdminSupportSourceItem[];
  emptyText?: string;
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  unavailableDetail?: string;
}

/** 常开卡片「客服」（超管今日概览，PRD §5）。完全 props 驱动，不发请求、不判权限。 */
export interface AdminSupportCardProps {
  /** 副标题，默认「全平台」。 */
  scopeLabel?: string;
  /** 业绩榜最近发布时间（写入卡头唯一问号「客服卡怎么算」的新增绑定说明）。 */
  bindingsPublishedAt?: string;
  /** 正式统计起点（如「11-20」或「2026-11-20」，写入卡头问号说明）。 */
  statisticsStart?: string;
  /** 分区 1：本月业绩（不传时隐藏该分区）。 */
  performance?: AdminSupportPerformanceSection | null;
  /** 分区 2：覆盖（不传时隐藏该分区）。 */
  coverage?: AdminSupportCoverageSection | null;
  /** 分区 3 上半：来源（与 bindings 共同组成右列）。 */
  sources?: AdminSupportSourcesSection | null;
  /** 分区 3 下半：新增绑定柱图（直接透传给 ui-shared 的 SupportBindingsChart）。 */
  bindings?: SupportBindingsChartProps | null;
  className?: string;
}

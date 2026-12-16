import type { ReactNode } from "react";
import type {
  SupportActionSpec,
  SupportAgentIdentity,
  SupportBlockStatus,
  SupportCustomerIdentity,
  SupportLinkSpec,
  SupportListTimeValue,
  SupportTodoReason,
  SupportWaitLaneProps,
} from "../types";

export type PersonalRankBlockStatus = SupportBlockStatus | "upgrading" | "unranked";
export type PersonalPublishStatus = "fresh" | "stale" | "refreshFailed";
export type PersonalPerformancePeriod = "today" | "week" | "thisMonth" | "lastMonth";
export type PersonalTodoFilterKey = "all" | SupportTodoReason;
export type PersonalMaintenanceMetric =
  | "EXECUTION"
  | "SUCCESSFUL_CYCLE"
  | "SUCCESSFUL_CUSTOMER"
  | "STOPPED";

export interface PersonalRankMovement {
  direction: "up" | "down" | "same" | "new";
  places?: number;
}

/** Props for 本月名次 (PRD §3.4). */
export interface PersonalRankCardProps {
  status: PersonalRankBlockStatus;
  title?: string;
  boardTag?: string;
  /** Data cutoff time, e.g. "14:10". */
  asOf?: string | null;
  /** Publish timestamp folded into the hover tooltip of "截至 HH:MM" (keeps viewport ? <= 4). */
  publishedAt?: string | null;
  /** Optional business timezone label (defaults to configured businessZone().label). */
  timeZoneLabel?: string;
  publishStatus?: PersonalPublishStatus;
  publishDetail?: string;
  /** Whole-board provisional state: renders "—" with "名次未定" tooltip instead of a numeric rank. */
  provisional?: boolean;
  provisionalDetail?: string;
  rank: number | null;
  isTied?: boolean;
  totalCandidates?: number | null;
  /** Only passed for current month when baseline is comparable (M6 §7). */
  movement?: PersonalRankMovement | null;
  /** Distance to the next higher rank tier (USDT decimal string; null if rank 1 or unavailable). */
  gapToHigherUsdt?: string | null;
  gapStatus?: "ready" | "pending" | "unavailable";
  gapReason?: string;
  firstNote?: string;
  /** Personal rank text on 首充人数榜 (e.g. "第 6", "并列第 20", "待核", null -> "—"). */
  firstPaymentBoardRank?: string | null;
  /** Personal rank text on 当前绑定客户榜 (e.g. "第 3", "第 27", null -> "—"). */
  customersBoardRank?: string | null;
  leaderboardLink?: SupportLinkSpec;
  onRetry?: () => void;
  retrying?: boolean;
  errorTitle?: string;
  errorDetail?: string;
  unrankedTitle?: string;
  unrankedDetail?: string;
  emptyTitle?: string;
  emptyDetail?: string;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

export type PersonalFirstPaymentBreakdown =
  | { status: "ready"; depositCount: number | null; purchaseCount: number | null }
  | { status: "unavailable"; label?: string };

/** Props for 我的业绩 (PRD §3.5). */
export interface PersonalPerformanceCardProps {
  status: PersonalRankBlockStatus;
  title?: string;
  period: PersonalPerformancePeriod;
  onPeriodChange?: (period: PersonalPerformancePeriod) => void;
  asOf?: string | null;
  publishStatus?: PersonalPublishStatus;
  publishDetail?: string;
  /** Optional effective range notice when truncated by formal start date 2026-11-20. */
  rangeNote?: string | null;
  netContributionUsdt: string | null;
  netUnavailableReason?: string;
  depositUsdt: string | null;
  depositCustomerCount: number | null;
  depositCountReason?: string;
  depositUnavailableReason?: string;
  withdrawUsdt: string | null;
  withdrawCustomerCount: number | null;
  withdrawCountReason?: string;
  withdrawUnavailableReason?: string;
  firstPaymentCount: number | null;
  firstPaymentUnavailableReason?: string;
  /** Omit the deposit vs purchase breakdown until B313 is available. */
  firstPaymentBreakdown?: PersonalFirstPaymentBreakdown | null;
  newBoundCount: number | null;
  newBoundUnavailableReason?: string;
  leaderboardLink?: SupportLinkSpec;
  /** Only passed when account has 「我的数据」 tab (omitted for dual-self). */
  myDataLink?: SupportLinkSpec;
  onRetry?: () => void;
  retrying?: boolean;
  errorTitle?: string;
  errorDetail?: string;
  unrankedTitle?: string;
  unrankedDetail?: string;
  emptyTitle?: string;
  emptyDetail?: string;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

/** Shared invite-code state used by both 待处理 (new-advisor) and 我的名片 (PRD §3.3 / §3.8). */
export interface PersonalInviteCodeData {
  status: "loading" | "ready" | "empty" | "error" | "denied" | "pending" | "unavailable";
  code?: string | null;
  shareUrl?: string | null;
  qrDataUrl?: string | null;
  generating?: boolean;
  resetting?: boolean;
  retrying?: boolean;
  errorMessage?: string;
  deniedReason?: string;
  pendingMessage?: string;
  pendingLabel?: string;
  reconcileLabel?: string;
  pendingReconciling?: boolean;
  pendingReplaying?: boolean;
  onGenerate?: () => void;
  onCopyCode?: () => void | Promise<boolean>;
  onCopyLink?: () => void | Promise<boolean>;
  onOpenQr?: () => void;
  onDownloadQr?: () => void;
  onReset?: () => void;
  onRetry?: () => void;
  onReconcile?: () => void;
  onReplay?: () => void;
  onRefresh?: () => void;
  onRelease?: () => void;
}

export interface PersonalTodoCounts {
  all: number | null;
  reply: number | null;
  first: number | null;
  due: number | null;
}

export interface PersonalTodoRow {
  customer: SupportCustomerIdentity;
  reasons: readonly SupportTodoReason[];
  waitText: SupportListTimeValue;
  /** Caller supplies "normal" for non-reply reasons or when timeout policy is unavailable. */
  waitUrgency: "severe" | "warn" | "normal";
  /** Displayed on lead row (index 0) only when provided (omitted without M3 read). */
  latestMessagePreview?: string | null;
  /** Primary row action ("回复" / "联系维护" / "发起会话" / "查看会话"); omitted when absent. */
  primaryAction?: SupportActionSpec;
  /** Opens Customer Quick View drawer when clicking customer name or "资料". */
  onOpenQuickView?: () => void;
  /** Single entrance fade when a new customer arrives on poll. */
  isNew?: boolean;
}

export interface PersonalTodoAlertSettings {
  soundEnabled: boolean;
  desktopEnabled: boolean;
  onToggleSound?: () => void;
  onToggleDesktop?: () => void;
  desktopHint?: string;
}

/** Props for 待处理 (PRD §3.3). Session wait/preview uses "读取于 HH:MM" per PRD §6. */
export interface PersonalTodoPanelProps {
  status: SupportBlockStatus;
  title?: string;
  /** Read timestamp (HH:MM); rendered as "当前 · 读取于 HH:MM", never "截至". */
  readAt?: string | null;
  mode?: "list" | "allClear" | "newAdvisor" | "filterEmpty" | "noCycle";
  counts?: PersonalTodoCounts;
  activeFilter: PersonalTodoFilterKey;
  onFilterChange?: (filter: PersonalTodoFilterKey) => void;
  /** Shared wait axis from ui-shared (omitted without a readable snapshot). */
  waitLane?: SupportWaitLaneProps | null;
  /** Sound & desktop alert toggles (omitted without M3 read). */
  alertSettings?: PersonalTodoAlertSettings | null;
  timeoutPolicyError?: { message?: string; onRetry?: () => void; retrying?: boolean } | null;
  staleNotice?: { readAt: string; onRetry?: () => void; retrying?: boolean } | null;
  reconnectNotice?: { exhausted?: boolean; onReconnect?: () => void; reconnecting?: boolean } | null;
  rows: readonly PersonalTodoRow[];
  /** Widens wait duration column when multi-hour waits are present. */
  wideWait?: boolean;
  /** Optional "去联系沉睡客户" action in allClear state (only when dormant customers exist & reachable). */
  dormantAction?: SupportActionSpec;
  /** Shared invite-code state rendered in newAdvisor state. */
  inviteCode?: PersonalInviteCodeData | null;
  viewAllLink?: SupportLinkSpec;
  filterEmptyTitle?: string;
  filterEmptyDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  errorTitle?: string;
  errorDetail?: string;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

export interface PersonalRecoveryItem {
  id: string;
  tagLabel?: string;
  tagTone?: "warn" | "progress" | "danger" | "ok" | "neutral";
  title: string;
  submittedAt: SupportListTimeValue;
  detail: string;
  checkMessage?: string | null;
  commandKey?: string | null;
  onCopyCommandKey?: (key: string) => void;
  /** "query" renders Search icon for home reconciliation; "link" renders chevron for M1 navigation. */
  actionKind?: "query" | "link";
  action?: SupportActionSpec;
  secondaryAction?: SupportActionSpec;
}

/** Props for 页头下的结果未知面板 (PRD §3.1 item 3). */
export interface PersonalRecoveryPanelProps {
  status?: SupportBlockStatus;
  title?: string;
  subtitle?: string;
  explain?: string;
  timeZoneLabel?: string;
  items: readonly PersonalRecoveryItem[];
  defaultVisibleCount?: number;
  onRetry?: () => void;
  retrying?: boolean;
  errorTitle?: string;
  errorDetail?: string;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

export interface PersonalMaintenanceSummary {
  executionCount: number | null;
  successfulCycleCount: number | null;
  successfulCustomerCount: number | null;
  stoppedCustomerCount: number | null;
}

export interface PersonalMaintenanceDayPoint {
  day: string;
  label: string;
  executionCount: number;
  successfulCycleCount: number;
}

/** Props for 常开卡片 · 维护进展 (PRD §3.8). */
export interface PersonalMaintenanceCardProps {
  status: SupportBlockStatus;
  title?: string;
  mode?: "summary" | "daily";
  defaultMode?: "summary" | "daily";
  onModeChange?: (mode: "summary" | "daily") => void;
  periodText?: string | null;
  summary?: PersonalMaintenanceSummary | null;
  daily?: readonly PersonalMaintenanceDayPoint[] | null;
  onOpenDetail?: (target: { metric: PersonalMaintenanceMetric; day?: string }) => void;
  detailDrawer?: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  errorTitle?: string;
  errorDetail?: string;
  emptyTitle?: string;
  emptyDetail?: string;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

export interface PersonalRecentSessionItem {
  conversationNo: string;
  customerName: string;
  avatarTone?: number;
  avatarUrl?: string | null;
  lastMessagePreview?: string | null;
  lastMessageKind?: "TEXT" | "IMAGE" | "OTHER";
  previewStatus?: "ready" | "loading" | "error";
  lastTime: SupportListTimeValue;
  unreadCount?: number;
  isRobot?: boolean;
  href?: string;
  onClick?: () => void;
}

/** Props for 常开卡片 · 最近会话 (PRD §3.8). Uses "读取于 HH:MM" per PRD §6. */
export interface PersonalRecentSessionsCardProps {
  status: SupportBlockStatus;
  title?: string;
  readAt?: string | null;
  viewAllLink?: SupportLinkSpec;
  items: readonly PersonalRecentSessionItem[];
  staleMessage?: string;
  emptyText?: string;
  onRetry?: () => void;
  retrying?: boolean;
  errorTitle?: string;
  errorDetail?: string;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

export interface PersonalImContactState {
  status: "loading" | "ready" | "empty" | "error" | "unavailable";
  toolLabel?: string;
  link?: string;
  emptyHint?: string;
  readonlyHint?: string;
  errorMessage?: string;
  retrying?: boolean;
  onCopyLink?: () => void | Promise<boolean>;
  onRetry?: () => void;
}

export interface PersonalAvatarRecoveryNotice {
  tone?: "warn" | "danger";
  message: string;
  action?: SupportActionSpec;
  secondaryAction?: SupportActionSpec;
}

/** Props for 常开卡片 · 我的名片 (PRD §3.8). */
export interface PersonalProfileCardProps {
  status: SupportBlockStatus;
  title?: string;
  subtitle?: string;
  layout?: "card" | "strip";
  agent: SupportAgentIdentity;
  avatarTone?: number;
  avatarUrl?: string | null;
  roleLabel?: string;
  avatarAction?: SupportActionSpec;
  avatarRecovery?: PersonalAvatarRecoveryNotice | null;
  im: PersonalImContactState;
  inviteCode: PersonalInviteCodeData;
  errorMessage?: string;
  onRetry?: () => void;
  retrying?: boolean;
  errorTitle?: string;
  errorDetail?: string;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

import type { ReactNode } from "react";
import type { SupportOpportunity } from "@/lib/nav/support-home";
import type { homeGrowth7d } from "@/lib/admin/support-home-client";

/** Shared block lifecycle states (PRD §7: every block renders independently). */
export type SupportBlockStatus = "ready" | "loading" | "empty" | "error" | "unavailable";

/** Per-section status inside Customer Quick View: adds "pending" (待统计) and "forbidden" (omit entire band) per PRD §3.9 / §7. */
export type SupportQuickViewSectionStatus = SupportBlockStatus | "pending" | "forbidden";

/** Two-value list timestamp: short label in cell + full business-timezone stamp on hover (ST-76 / TX-26; matches BusinessListTime). */
export interface SupportListTime {
  /** Short display in list cell (e.g. "12-16 14:11" for current year, "2025-12-16 14:11" for earlier years). */
  short: string;
  /** Full business-timezone timestamp shown in hover title (e.g. "2026-12-16 14:11"). */
  full?: string | null;
  /** Optional ISO 8601 instant for <time dateTime>. */
  iso?: string;
}

/** Accepts structured { short, full, iso } (preferred) or legacy plain string for backward compatibility. */
export type SupportListTimeValue = string | SupportListTime;

/** Link or callback action. Component omits the trigger whenever both href and onClick are absent (OP-133). */
export interface SupportActionSpec {
  label: string;
  href?: string;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  disabledReason?: string;
  expanded?: boolean;
  loading?: boolean;
  /** Optional chevron style: "right" (default navigation), "up"/"down" (expand/collapse), or "none". */
  chevron?: "right" | "up" | "down" | "none";
}

/** Optional footer or header navigation link (omitted if neither href nor onClick is provided). */
export interface SupportLinkSpec {
  label: string;
  href?: string;
  onClick?: () => void;
}

/** Customer identity displayed in rows and quick-view header. */
export interface SupportCustomerIdentity {
  customerId: string;
  name: string;
  code: string;
  avatarTone?: number;
  avatarUrl?: string | null;
}

/** Support staff identity rendered in A1 alias format ("姓名 · 花名" + weak login account). */
export interface SupportAgentIdentity {
  name: string;
  alias?: string | null;
  account?: string | null;
}

export type SupportTodoReason = "reply" | "first" | "due";
export type SupportMaintenanceStatus = "normal" | "due" | "stopped" | "waiting";
/** "active" = 活跃；"dormant" = 沉睡；"unknown" / null = 缺值（写「—」+ 悬停原因，如管理表 INACTIVE 不等于沉睡）。 */
export type SupportActivityState = "active" | "dormant" | "unknown";
export type SupportCustomerCombo = "service" | "funds" | "team" | "devices";
export type SupportOpportunityTabKey = SupportOpportunity;
export type SupportBindingSourceKey = "INHERITED" | "ADVISOR_CODE" | "ASSIGNED" | "MIGRATED";
export type SupportBindingsRange = "7d" | "30d";

/** Single segment in a multi-condition supervisor conclusion banner (PRD §4.1). */
export interface SupportBannerSegment {
  id: string;
  text: string;
  action?: SupportActionSpec;
}

/** Props for the shared one-line conclusion banner (PRD §3.2 personal & §4.1 supervisor). */
export interface SupportConclusionBannerProps {
  tone: "danger" | "warn";
  /** Single-condition headline (personal overdue or read-failure warning). */
  headline?: string;
  /** Multi-condition segments (supervisor banner combining unassigned / group severe / self severe). */
  segments?: readonly SupportBannerSegment[];
  /** Secondary scope explanation shown alongside headline or trailing on supervisor banner. */
  sub?: string;
  /** Full tooltip text when sub is condensed. */
  subTitle?: string;
  /** Single trailing action (used with headline mode, e.g. "去回复最久的一位" / "查看会话" / "重试"). */
  action?: SupportActionSpec;
  className?: string;
}

/** Threshold mark drawn on the WaitLane axis. */
export interface SupportWaitMark {
  minutes: number;
  label: string;
  tone?: "warn" | "danger";
}

/** Props for the shared dot-plot wait axis (PRD §3.3 & §4.2). */
export interface SupportWaitLaneProps {
  status?: SupportBlockStatus;
  /** Deduplicated per-customer wait times in minutes. */
  waits: readonly number[];
  /** Threshold marks (empty when timeout policy failed). */
  marks?: readonly SupportWaitMark[];
  /** Band colors for each interval split by marks. Defaults to ["neutral","warn","danger"] for 2 marks or ["neutral","danger"] for 1 mark. */
  zoneTones?: readonly ("neutral" | "warn" | "danger")[];
  /** Explicit axis maximum in minutes; if omitted, auto-calculated >= 30 to cover all marks per ST-70. */
  maxMinutes?: number;
  /** Minute bucket width for stacking dots; auto-scaled with maxMinutes if omitted. */
  binMinutes?: number;
  /** Dot diameter in pixels (default 11). */
  dotSize?: number;
  /** Compact height variant. */
  mini?: boolean;
  /** Neutral mode when timeout policy is unavailable (gray dots, no color bands, neutral overflow box). */
  plain?: boolean;
  /** Optional left label lockup (used in personal todo filter bar). */
  label?: string;
  subLabel?: string;
  ariaLabel?: string;
  /** Error/empty/unavailable messaging. */
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  emptyText?: string;
  unavailableText?: string;
  className?: string;
}

/** Daily stacked bar item for new bindings (PRD §3.6 & §4.5). */
export interface SupportBindingsDay {
  /** Short business-timezone date label, e.g. "12-10". */
  dateLabel: string;
  /** Full date for tooltip, e.g. "2026-12-10". */
  fullDate?: string;
  /** Whether this column is today (rendered at full end saturation; earlier days muted per VS-46). */
  isToday?: boolean;
  advisorCode: number;
  inherited: number;
  other: number;
}

/** Props for the shared period new-bindings chart (PRD §3.6 & §4.5). */
export interface SupportBindingsChartProps {
  status: SupportBlockStatus;
  title?: string;
  subtitle?: string;
  range: SupportBindingsRange;
  onRangeChange?: (range: SupportBindingsRange) => void;
  days: readonly SupportBindingsDay[];
  /** Actual displayed start/end date text (e.g. "12-10", "12-16"). */
  rangeFrom?: string;
  rangeTo?: string;
  /** Optional business timezone label (defaults to configured businessZone().label). */
  timeZoneLabel?: string;
  /** Leaderboard publish stamp referenced in tooltip. */
  publishedAt?: string;
  /** Extra tooltip note (e.g. group attribution or 2026-11-20 truncation notice). */
  explainNote?: string;
  /** Hide the inline caption explain trigger when a parent header already carries the explanation. */
  hideExplain?: boolean;
  /** Use compact legend label ("其他") with parenthetical detail moved to the item's title attribute. */
  compactLegend?: boolean;
  emptyText?: string;
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

/** One binding source breakdown item (PRD §3.6). */
export interface SupportNetworkSourceItem {
  key: SupportBindingSourceKey;
  label: string;
  count: number;
  href?: string;
  onClick?: () => void;
}

/** One current-stock status cell (active, dormant, withdrawing). Supports independent error/retry per stat (PRD §3.6 / §7). */
export interface SupportNetworkStatItem {
  key: string;
  label: string;
  /** Independent item status (default "ready"); enables per-cell "loading" / "error" / "unavailable" (e.g. 提现中). */
  status?: SupportBlockStatus;
  count: number | null;
  unit?: string;
  dotTone: "ok" | "other" | "progress" | "warn";
  /** Reason shown in tooltip when count is null ("—") or unavailable. */
  unavailableReason?: string;
  /** Independent failure reason displayed inside the cell when status === "error". */
  errorDetail?: string;
  /** Independent retry callback for this stat only (e.g. re-read 提现中 without re-reading overview/devices). */
  onRetry?: () => void;
  retrying?: boolean;
  /** Optional per-stat timestamp (e.g. "截至 14:18") when different from overview. */
  asOf?: string;
  href?: string;
  onClick?: () => void;
}

/** Current devices summary under customer network (PRD §3.6). */
export interface SupportNetworkDevicesData {
  status: SupportBlockStatus;
  /** Optional device-source cutoff timestamp (e.g. "截至 14:16"). */
  asOf?: string;
  total: number | null;
  online: number | null;
  offline: number | null;
  connectionUnknown: number | null;
  /** 不适用连接状态的设备（如云份额），大于 0 才在图例里写，让各项加起来等于台数。 */
  notApplicable?: number | null;
  /** Number of devices with uncertain holding status; when > 0, prefixes total with "至少" and renders a note. */
  unknownHoldingCount?: number;
  href?: string;
  onClick?: () => void;
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  unavailableText?: string;
}

/** Props for the shared Customer Network block (PRD §3.6 & §4.5). */
export interface SupportCustomerNetworkProps {
  title: string;
  status: SupportBlockStatus;
  /** Independent overview-source status (defaults to `status`); when overview fails while devices/withdrawing succeed, already-loaded items stay visible (PRD §7). */
  overviewStatus?: SupportBlockStatus;
  overviewErrorDetail?: string;
  onRetryOverview?: () => void;
  retryingOverview?: boolean;
  /** Current stock timestamp label, e.g. "截至 14:18". */
  currentAsOf?: string;
  /** Header action link ("去「我的客户」" / "去「客户」"); omitted if absent or without href/onClick. */
  customersLink?: SupportLinkSpec;
  /** Bound customer total (null renders "—"). */
  boundTotal: number | null;
  boundUnavailableReason?: string;
  boundHref?: string;
  onBoundClick?: () => void;
  /** Binding source breakdown state & items (zero-count items are hidden per PRD §3.6). */
  sourcesStatus: SupportBlockStatus;
  sources: readonly SupportNetworkSourceItem[];
  sourcesExplain?: string;
  sourcesEmptyText?: string;
  sourcesErrorDetail?: string;
  onRetrySources?: () => void;
  retryingSources?: boolean;
  sourcesUnavailableText?: string;
  /** Status cells: personal passes 3 (active, dormant, withdrawing); supervisor passes 2 (active, dormant). */
  stats: readonly SupportNetworkStatItem[];
  /** Optional activity-verifying line below stats (PRD §3.6: "已核实活跃 N 位，另有 M 位活动数据还在核实"). */
  activityVerifying?: { verifiedActive: number; verifyingCount: number } | null;
  /** Devices summary cell. */
  devices: SupportNetworkDevicesData;
  /** Period new-bindings zone below current stock. */
  bindings: SupportBindingsChartProps;
  /** Whole-block failure/empty/unavailable messaging. */
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  emptyTitle?: string;
  emptyDetail?: string;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

/** Available column combo descriptor for the homepage customer preview table (PRD §3.10, §4.5, §8). */
export interface SupportCustomerComboOption {
  key: SupportCustomerCombo;
  label: string;
  /** Pre-backend unavailable flag (renders disabled button with "暂未开放" pill). */
  unavailable?: boolean;
  unavailableReason?: string;
}

/** One row in the homepage customer list preview (max 10 rows). */
export interface SupportCustomerPreviewRow {
  customer: SupportCustomerIdentity;
  advisor?: SupportAgentIdentity | null;
  /** 专属客服的后台账号 id，用来从名册补登录账号。 */
  advisorId?: string | null;
  /** Two-value list time ({ short, full, iso }) or legacy string; null renders "—" with lastLoginReason tooltip. */
  lastLoginAt: SupportListTimeValue | null;
  lastLoginReason?: string;
  /** Service combo fields. */
  maintenanceStatus?: SupportMaintenanceStatus | null;
  maintenanceReason?: string;
  activityState?: SupportActivityState | null;
  activityReason?: string;
  todoReasons?: readonly SupportTodoReason[] | null;
  todoReasonUnavailable?: string;
  /** Funds combo fields (USDT decimal strings; null renders "—"). */
  availableUsdt?: string | null;
  depositUsdt?: string | null;
  withdrawUsdt?: string | null;
  withdrawing?: { amountUsdt: string; count: number } | null;
  fundsUnavailableReason?: string;
  /** Fission/team combo fields. */
  teamDirect?: number | null;
  teamIndirect?: number | null;
  teamPaidCount?: number | null;
  teamTotalCount?: number | null;
  teamOrderAmountUsdt?: string | null;
  teamUnavailableReason?: string;
  /** Devices combo fields. */
  deviceHeldCount?: number | null;
  deviceHeldReason?: string;
  deviceOnlineCount?: number | null;
  deviceOnlineReason?: string;
  /** Row actions driven strictly by props (omitted if absent). */
  sessionAction?: SupportActionSpec;
  onOpenQuickView?: () => void;
}

/** Props for the shared Customer List Preview block (PRD §3.10 & §4.5). */
export interface SupportCustomerListPreviewProps {
  title: string;
  subtitle: string;
  status: SupportBlockStatus;
  asOf?: string;
  combos: readonly SupportCustomerComboOption[];
  activeCombo: SupportCustomerCombo;
  onComboChange?: (combo: SupportCustomerCombo) => void;
  rows: readonly SupportCustomerPreviewRow[];
  /** Show the "专属客服" column (supervisor view). */
  showAdvisorColumn?: boolean;
  /** Independent funds failure state: shows amber note + "—" in funds cells while other columns remain usable. */
  fundsError?: { message?: string; onRetry?: () => void; retrying?: boolean } | null;
  /** Footer left hint, default "点名字开客户速览". */
  footerHint?: string;
  /** Footer right link ("查看全部" / "查看全部 · 带上「裂变」这组列"); omitted when absent or lacking href/onClick. */
  viewAll?: SupportLinkSpec;
  emptyText?: string;
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

/** Descriptor for one opportunity tab (caller omits unpermitted tabs, e.g. team tabs when lacking team read). */
export interface SupportOpportunityTabItem {
  key: SupportOpportunityTabKey;
  label: string;
  count?: number | null;
  unavailable?: boolean;
}

/** Row for teamPaid / teamUnpaid / paidNoInvites tabs. */
export interface SupportOpportunityTeamRow {
  customer: SupportCustomerIdentity;
  advisor?: SupportAgentIdentity | null;
  teamDirect: number | null;
  teamIndirect: number | null;
  teamDirectHref?: string;
  teamIndirectHref?: string;
  teamTotalHref?: string;
  teamPaidReason?: string;
  teamAmountReason?: string;
  teamPaidCount: number | null;
  teamTotalCount: number | null;
  teamOrderAmountUsdt: string | null;
  selfPaid: boolean | null;
  lastLoginAt: SupportListTimeValue | null;
  lastLoginReason?: string;
  teamUnavailableReason?: string;
  selfPaidUnavailableReason?: string;
  onOpenQuickView?: () => void;
  sessionAction?: SupportActionSpec;
  teamAction?: SupportActionSpec;
}

/** Row for pendingPayment tab (PRD §3.7). */
export interface SupportOpportunityPendingOrderRow {
  customer: SupportCustomerIdentity;
  advisor?: SupportAgentIdentity | null;
  productName: string;
  amountUsdt: string | null;
  orderedAgo: SupportListTimeValue;
  otherOrderCount: number;
  onOpenQuickView?: () => void;
  sessionAction?: SupportActionSpec;
}

/** Row for growth7d tab (PRD §3.7 + Phase 4 team fission). */
export interface SupportOpportunityGrowthRow extends ReturnType<typeof homeGrowth7d> {
  customer: SupportCustomerIdentity;
  advisor?: SupportAgentIdentity | null;
  /** Clickable entry to member list when count > 0 and reachable per Phase 4 §5. */
  newMembersHref?: string;
  onOpenNewMembers?: () => void;
  teamDirect?: number | null;
  teamIndirect?: number | null;
  teamDirectHref?: string;
  teamIndirectHref?: string;
  teamTotalHref?: string;
  selfPaid?: boolean | null;
  selfPaidUnavailableReason?: string;
  teamPaidReason?: string;
  teamAmountReason?: string;
  teamPaidCount: number | null;
  teamTotalCount: number | null;
  teamOrderAmountUsdt: string | null;
  lastLoginAt: SupportListTimeValue | null;
  lastLoginReason?: string;
  onOpenQuickView?: () => void;
  sessionAction?: SupportActionSpec;
  teamAction?: SupportActionSpec;
}

/** Props for the shared Fission Opportunities block (PRD §3.7 & §4.5). */
export interface SupportOpportunitiesProps {
  title?: string;
  subtitle?: string;
  status: SupportBlockStatus;
  asOf?: string;
  tabs: readonly SupportOpportunityTabItem[];
  activeTab: SupportOpportunityTabKey;
  onTabChange?: (tab: SupportOpportunityTabKey) => void;
  /** Status of the currently active tab panel (defaults to block status). */
  tabStatus?: SupportBlockStatus;
  showAdvisorColumn?: boolean;
  /** Rows for teamPaid / teamUnpaid / paidNoInvites. */
  teamRows?: readonly SupportOpportunityTeamRow[];
  /** Rows and deduplicated customer total for pendingPayment tab. */
  pendingOrderTotal?: number | null;
  pendingOrderRows?: readonly SupportOpportunityPendingOrderRow[];
  /** Rows for growth7d tab. */
  growthRows?: readonly SupportOpportunityGrowthRow[];
  /** Footer sort explanation and optional scope note (e.g. "范围是负责组的已绑定客户"). */
  sortHint?: string;
  scopeNote?: string;
  viewAll?: SupportLinkSpec;
  emptyTitle?: string;
  emptyDetail?: string;
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

/** Independent status wrapper for each row inside Customer Quick View (PRD §3.9 / §6 / §7). */
export interface SupportQuickViewSection<T> {
  status: SupportQuickViewSectionStatus;
  data?: T | null;
  /** Per-section cutoff or read timestamp (e.g. "截至 14:18" or "读取于 14:20" for session/read-time sources per PRD §6). */
  asOf?: string | null;
  /** Convenience read-time stamp for session/live-read sources (auto-prefixed with "读取于 " when absent; ignored if asOf is set). */
  readAt?: string | null;
  /** Optional navigation link to the corresponding full page/section (omitted when absent or without href/onClick per OP-133). */
  link?: SupportLinkSpec | null;
  /** Explanation shown alongside the "待统计" tag when status === "pending" (PRD §7). */
  pendingText?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  unavailableText?: string;
}

export interface SupportQuickViewIdentityData {
  userLevel: string | null;
  userLevelReason?: string;
  vRank: string | null;
  vRankReason?: string;
  lastLoginAt: SupportListTimeValue | null;
  lastLoginReason?: string;
}

export interface SupportQuickViewOwnershipData {
  language: string | null;
  languageReason?: string;
  bindingSource: string | null;
  bindingSourceReason?: string;
  maintenanceStatus: SupportMaintenanceStatus | null;
  maintenanceReason?: string;
}

export interface SupportQuickViewFundsData {
  availableUsdt: string | null;
  availableReason?: string;
  depositUsdt: string | null;
  depositReason?: string;
  withdrawUsdt: string | null;
  withdrawReason?: string;
  /** null = confirmed none ("无"); undefined = unreadable ("—" + withdrawingReason, never disguised as "无"). */
  withdrawing?: { amountUsdt: string; count: number } | null;
  withdrawingReason?: string;
  note?: string;
}

export interface SupportQuickViewFirstPaymentData {
  /** "confirmed" shows timestamp + source + amount; "none" renders "无"; "unknown" renders "—" with reason; "pending" renders "待统计". */
  kind: "confirmed" | "none" | "unknown" | "pending";
  occurredAt?: SupportListTimeValue | null;
  occurredAtReason?: string;
  sourceLabel?: string | null;
  amountUsdt?: string | null;
  amountReason?: string;
  currency?: string;
  unknownReason?: string;
  pendingText?: string;
}

export interface SupportQuickViewDevicesData {
  heldCount: number | null;
  heldReason?: string;
  onlineCount: number | null;
  onlineReason?: string;
  unknownHoldingCount?: number;
  connectionUnknownCount?: number;
}

export interface SupportQuickViewOrdersData {
  recentOrder?: {
    skuName: string | null;
    skuReason?: string;
    amountUsdt: string | null;
    amountReason?: string;
    currency?: string;
    statusLabel: string | null;
    statusReason?: string;
    statusTone?: "ok" | "warn" | "danger" | "progress" | "neutral";
    orderedAt: SupportListTimeValue | null;
    orderedAtReason?: string;
  } | null;
  /** When recentOrder is undefined (unreadable, distinct from null = no orders), renders "—" + this reason. */
  recentOrderReason?: string;
  /** PRD §3.9: renders "有待付款单" row when present; optional details rendered only if supplied. */
  pendingPayment?: {
    skuName?: string;
    amountUsdt?: string | null;
    orderedAgo?: SupportListTimeValue;
  } | null;
}

export interface SupportQuickViewTeamData {
  directCount: number | null;
  indirectCount: number | null;
  directIndirectReason?: string;
  paidCount: number | null;
  totalCount: number | null;
  paidTotalReason?: string;
  new7dCount?: number | null;
  new7dReason?: string;
  orderAmountUsdt: string | null;
  orderAmountReason?: string;
}

export interface SupportQuickViewData {
  customer: SupportCustomerIdentity;
  advisor?: SupportAgentIdentity | null;
  /** Any section may be omitted (or given status: "forbidden") when caller lacks read authority; omitted sections leave no empty shell (PRD §3.9 / §7). */
  identity?: SupportQuickViewSection<SupportQuickViewIdentityData> | null;
  ownership?: SupportQuickViewSection<SupportQuickViewOwnershipData> | null;
  /** Omit when customer is not current personal bound customer (e.g. supervisor viewing another advisor's customer). */
  funds?: SupportQuickViewSection<SupportQuickViewFundsData> | null;
  fundsHiddenNote?: string;
  firstPayment?: SupportQuickViewSection<SupportQuickViewFirstPaymentData> | null;
  devices?: SupportQuickViewSection<SupportQuickViewDevicesData> | null;
  orders?: SupportQuickViewSection<SupportQuickViewOrdersData> | null;
  /** B312 单独读，读取失败不抹去已取得的最近一单。 */
  payableMarker?: SupportQuickViewSection<boolean>;
  /** Omit when caller has no team read authority. */
  team?: SupportQuickViewSection<SupportQuickViewTeamData> | null;
}

/** Props for the shared Customer Quick View Drawer (PRD §3.9). */
export interface SupportQuickViewDrawerProps {
  open: boolean;
  onClose: () => void;
  status?: SupportBlockStatus;
  data?: SupportQuickViewData | null;
  /** Footer actions strictly driven by props (omitted if absent). */
  sessionAction?: SupportActionSpec;
  profileAction?: SupportActionSpec;
  teamAction?: SupportActionSpec;
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

/** Props for the always-open cards container (PRD §3.8 & §4.6). */
export interface SupportCardsSectionProps {
  cards: readonly ReactNode[];
  ariaLabel?: string;
  className?: string;
}

/** Props for the extra operational blocks slot below support cards (PRD §2.2). */
export interface SupportExtraOpsSlotProps {
  title?: string;
  ariaLabel?: string;
  children?: ReactNode;
  className?: string;
}

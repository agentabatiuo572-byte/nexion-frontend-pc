import type { ReactNode } from "react";
import type {
  SupportActionSpec,
  SupportAgentIdentity,
  SupportBlockStatus,
  SupportCustomerIdentity,
  SupportLinkSpec,
  SupportWaitLaneProps,
} from "../types";

/** 兼任主管视角：负责组 | 我本人（PRD §2.1）。 */
export type ManagedViewKey = "managed" | "self";

/** 负责组下拉选项（来自服务端组目录）。 */
export interface ManagedGroupOption {
  id: string;
  name: string;
  memberCount?: number | null;
}

/** 1. 页头视角与负责组切换控件（PRD §2.1 / §4.1）。 */
export interface ManagedHeaderControlsProps {
  /** 仅兼任主管传入（同时有 MANAGED 与 PERSONAL）；非兼任传 null/undefined。 */
  viewSwitch?: {
    active: ManagedViewKey;
    onChange?: (view: ManagedViewKey) => void;
    disabled?: boolean;
  } | null;
  /** 组范围切换（无负责组或缺少组目录读权时传 null/undefined）。 */
  groupScope?: {
    status?: SupportBlockStatus;
    groups: readonly ManagedGroupOption[];
    /** null 表示「全部负责组」，非空字符串表示单组 ID。 */
    selectedGroupId: string | null;
    onSelectGroup?: (groupId: string | null) => void;
    allLabel?: string;
    allSubLabel?: string;
    allowAll?: boolean;
    errorDetail?: string;
    onRetry?: () => void;
    retrying?: boolean;
  } | null;
  className?: string;
}

/** 无负责组空态（PRD §4：不查全员）。 */
export interface ManagedNoGroupEmptyProps {
  title?: string;
  detail?: string;
  note?: string;
  className?: string;
}

/** 兼任提醒行（PRD §4.2：「现在」块下方，停在负责组视角且本人有待回复客户时出现）。 */
export interface ManagedSelfReminderProps {
  waitingCount: number;
  maxWaitMinutes: number;
  waitSeverity?: "normal" | "warn" | "danger";
  actionLabel?: string;
  href?: string;
  onClick?: () => void;
  className?: string;
}

/** 严重超时展开名单中的一行（PRD §4.1）。 */
export interface ManagedSevereWaitRow {
  customer: SupportCustomerIdentity;
  advisor: SupportAgentIdentity | null;
  waitMinutes: number;
  onOpenQuickView?: () => void;
  /** 「打开会话」或「查看会话」等动作；无 href/onClick 时不出现（OP-133）。 */
  sessionAction?: SupportActionSpec;
}

/** 横幅下方可展开的严重超时名单面板（PRD §4.1）。 */
export interface ManagedSevereWaitListProps {
  status: SupportBlockStatus;
  /** 会话索引读取时刻，按 PRD §6 渲染为「读取于 HH:MM」。 */
  readAt?: string | null;
  rows: readonly ManagedSevereWaitRow[];
  onClose?: () => void;
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  emptyText?: string;
  className?: string;
}

/** 2. 主管结论横幅与严重超时展开名单（PRD §4.1，底层复用 ui-shared SupportConclusionBanner）。 */
export interface ManagedBannerSectionProps {
  loading?: boolean;
  /** 会话索引和待跟进都没读到时的琥珀告警（PRD §4.1）。 */
  sessionFailure?: {
    headline?: string;
    action?: SupportActionSpec;
  } | null;
  /** 无人接待等待达到 M5 提醒时长（选单组或 M5 读不到时不传）。 */
  unassignedAlert?: {
    thresholdMinutes: number;
    action?: SupportActionSpec;
  } | null;
  /** 组内有客户等回复达到 M3 严重超时。 */
  groupSevereAlert?: {
    thresholdMinutes: number;
    expanded?: boolean;
    action?: SupportActionSpec;
  } | null;
  /** 兼任主管本人有客户严重超时。 */
  selfSevereAlert?: {
    action?: SupportActionSpec;
  } | null;
  sub?: string;
  subTitle?: string;
  /** 展开的严重超时客户名单。 */
  severeList?: (ManagedSevereWaitListProps & { open: boolean }) | null;
  className?: string;
}

/** 「现在」— 无人接待舱（仅 M3 读权传入；无 M3 读权时传 null/undefined，不显示、不报失败）。 */
export interface ManagedNowUnassignedData {
  status: SupportBlockStatus;
  count?: number | null;
  maxWaitMinutes?: number | null;
  /** M5 提醒时长已读到且最久等待达到阈值时标红提示。 */
  exceededThreshold?: boolean;
  lane?: SupportWaitLaneProps | null;
  /** M5 提醒时长加载失败时在等待轴下显示琥珀条（ST-34 / PRD §4.1）。 */
  thresholdError?: {
    message?: string;
    onRetry?: () => void;
    retrying?: boolean;
  } | null;
  actionLink?: SupportLinkSpec;
  unavailableTitle?: string;
  unavailableLines?: readonly string[];
  emptyTitle?: string;
  emptyDetail?: string;
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
}

/** 「现在」— 组内待回复舱（仅 M3 读权传入；无 M3 读权时传 null/undefined）。 */
export interface ManagedNowGroupReplyData {
  status: SupportBlockStatus;
  count?: number | null;
  /** null 表示超时策略未读到；0 表示「没有严重超时」；>0 显示「其中严重超时 N 位」。 */
  severeCount?: number | null;
  /** 严重超时胶囊动作（跳严重超时筛选；无权限或暂未开放时不传，胶囊不可点）。 */
  severeAction?: SupportActionSpec;
  lane?: SupportWaitLaneProps | null;
  policyError?: {
    message?: string;
    onRetry?: () => void;
    retrying?: boolean;
  } | null;
  actionLink?: SupportLinkSpec;
  emptyTitle?: string;
  emptyDetail?: string;
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
}

/** 「现在」— 右侧账本单项（待分配 / 待跟进）。 */
export interface ManagedNowLedgerCount {
  status?: SupportBlockStatus;
  count: number | null;
  /** 待分配池按 PRD §6 写「读取于 HH:MM」，待跟进写「截至 HH:MM」。 */
  timeLabel?: string | null;
  explain?: string;
  unavailableReason?: string;
  href?: string;
  onClick?: () => void;
  onRetry?: () => void;
  retrying?: boolean;
}

/** 「现在」— 可接待专属客服（接待名册 N / 共 M 位）。 */
export interface ManagedNowReceivableData {
  status?: SupportBlockStatus;
  available: number | null;
  total: number | null;
  /** 接待名册按 PRD §6 写「读取于 HH:MM」。 */
  readAt?: string | null;
  unavailableReason?: string;
  href?: string;
  onClick?: () => void;
  onRetry?: () => void;
  retrying?: boolean;
}

/** 3. 接待现场「现在」面板（PRD §4.2）。 */
export interface ManagedNowPanelProps {
  status: SupportBlockStatus;
  subtitle?: string;
  /** 会话索引读取时刻，按 PRD §6 渲染为「读取于 HH:MM」。 */
  sessionReadAt?: string | null;
  /** 会话索引整体失败（跨无人接待与组内待回复两格）。 */
  sessionError?: {
    title?: string;
    detail?: string;
    onRetry?: () => void;
    retrying?: boolean;
  } | null;
  unassigned?: ManagedNowUnassignedData | null;
  groupReply?: ManagedNowGroupReplyData | null;
  pendingAssign?: ManagedNowLedgerCount | null;
  pendingFollow?: ManagedNowLedgerCount | null;
  receivableStaff?: ManagedNowReceivableData | null;
  /** 会话推送断开重连提示（PRD §6）。 */
  reconnectingNotice?: {
    message?: string;
    action?: SupportActionSpec;
  } | null;
  /** 自动重读失败保留旧数据提示（PRD §6）。 */
  staleNotice?: {
    message: string;
    onRetry?: () => void;
    retrying?: boolean;
  } | null;
  /** 兼任主管本人有待回复客户时的提醒条（PRD §4.2）。 */
  selfReminder?: ManagedSelfReminderProps | null;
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

/** 组员接待轻名单单行（PRD §4.3，不画头像和色卡）。 */
export interface ManagedSeatWallRow {
  id: string;
  agent: SupportAgentIdentity;
  replyCount?: number | null;
  maxWaitMinutes?: number | null;
  replyUnavailableReason?: string;
  firstContactCount: number | null;
  firstContactUnavailableReason?: string;
  dueMaintenanceCount: number | null;
  dueMaintenanceUnavailableReason?: string;
  href?: string;
  onClick?: () => void;
}

/** 4. 组员接待轻名单面板（PRD §4.3）。 */
export interface ManagedSeatWallProps {
  status: SupportBlockStatus;
  rows: readonly ManagedSeatWallRow[];
  /** 无 M3 读权时传 false：省略待回复与最久等待、会话读取时间和超时图例，不报失败（PRD §2.2）。 */
  showReplyMetrics?: boolean;
  /** 会话索引读取时刻，按 PRD §6 渲染为「待回复 当前 · 读取于 HH:MM」。 */
  replyReadAt?: string | null;
  /** 会话索引失败：待回复和最久等待写「—」，首次待联系与待维护照常。 */
  replyLoadFailed?: boolean;
  /** M3 超时策略（未读到时传 null：最久等待不上色、底部不画超时图例）。 */
  timeoutPolicy?: {
    remindMinutes: number;
    severeMinutes: number;
  } | null;
  /** 未设维护周期时待维护全列写「—」（悬停「没设维护周期」），不写 0。 */
  noMaintenanceCycle?: boolean;
  /** 首次待联系数据截至时间（M1 客户统计）。 */
  firstContactAsOf?: string | null;
  /** 待维护数据截至时间（M1 客户统计）。 */
  dueMaintenanceAsOf?: string | null;
  /** 局部失败或未设周期行内提示条。 */
  notice?: {
    tone?: "warn" | "danger";
    message: string;
    onRetry?: () => void;
    retrying?: boolean;
  } | null;
  viewAll?: SupportLinkSpec;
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

/** 组业绩时段（PRD §4.4 / §3.5）。 */
export type ManagedPerfPeriod = "today" | "week" | "month" | "lastMonth";

/** 组业绩 — 组合计数据（负数照加，不截零；某项覆盖不全时单写 null -> 「—」）。 */
export interface ManagedPerfTotalData {
  netUsdt: string | null;
  netUnavailableReason?: string;
  depositUsdt: string | null;
  depositUnavailableReason?: string;
  withdrawUsdt: string | null;
  withdrawUnavailableReason?: string;
  firstChargeCount: number | null;
  firstChargeUnavailableReason?: string;
}

/** 组业绩 — 各组合计单行（全部负责组且 >=2 组时出现）。 */
export interface ManagedPerfGroupRow {
  groupId: string;
  groupName: string;
  /** 每个单组榜有独立的发布时间与延迟标记。 */
  asOf?: string;
  delay?: string;
  /** 某组业绩榜没读全时，整行写「这个组这次不写：业绩榜有一页加载失败」。 */
  incomplete?: boolean;
  incompleteMessage?: string;
  incompleteReason?: string;
  netUsdt: string | null;
  depositUsdt: string | null;
  withdrawUsdt: string | null;
  firstChargeCount: number | null;
  href?: string;
  onClick?: () => void;
  onRetry?: () => void;
  retrying?: boolean;
}

/** 组业绩 — 组员名次单行（按业绩额从高到低露前 8 位）。 */
export interface ManagedPerfMemberRow {
  id: string;
  agent: SupportAgentIdentity;
  avatarTone?: number;
  avatarUrl?: string | null;
  avatarVersion?: number;
  rank: number | null;
  tied?: boolean;
  /** 榜上单行待核状态。 */
  rankPending?: boolean;
  /** 较昨天名次变化（仅本月展示）：>0 上升 N 名，<0 下降 N 名，0 持平，null 写「—」。 */
  rankChange?: number | "new" | null;
  rankChangeReason?: string;
  netUsdt: string | null;
  depositUsdt: string | null;
  withdrawUsdt: string | null;
  firstChargeCount: number | null;
  newBindingsCount: number | null;
  href?: string;
  onClick?: () => void;
}

/** 5. 组业绩面板（PRD §4.4）。 */
export interface ManagedGroupPerformanceProps {
  status: SupportBlockStatus | "upgrading";
  period: ManagedPerfPeriod;
  onPeriodChange?: (period: ManagedPerfPeriod) => void;
  asOf?: string | null;
  /** 主榜发布延迟/更新失败标记提示（PRD §3.4 / §6）；有值时卡头显示「当前显示上次发布的榜单」胶囊。 */
  publishDelayNotice?: string | null;
  /** 各组子榜存在发布延迟/更新失败时的补充提示；仅部分组延迟时不显示主榜胶囊，由组行旁标签说明。 */
  groupPublishDelayNotice?: string | null;
  /** 整榜名次未定（暂定）：不写组合计和各组合计，组员名次全写「—」（悬停「名次未定」）。 */
  provisional?: boolean;
  total?: ManagedPerfTotalData | null;
  /** 非暂定但覆盖不全/某页失败导致不写组合计。 */
  totalHidden?: boolean;
  totalHiddenTitle?: string;
  totalHiddenReason?: string;
  onRetryTotal?: () => void;
  retryingTotal?: boolean;
  /** 仅在「全部负责组」且负责两个以上组时为 true。 */
  showGroupBreakdown?: boolean;
  groups?: readonly ManagedPerfGroupRow[];
  members: readonly ManagedPerfMemberRow[];
  /** 榜上负责组总人数（用于计算底部「另 N 位在业绩榜」）。 */
  totalMemberCount?: number;
  viewAll?: SupportLinkSpec;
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

/** 6. 兼任主管常开卡片「我的名片」横卡（PRD §4.6 / §3.8）。 */
export interface ManagedDualMeCardProps {
  status?: SupportBlockStatus;
  agent: SupportAgentIdentity;
  roleLabel?: string;
  subtitle?: string;
  avatarTone?: number;
  avatarUrl?: string | null;
  /** 「更换本人头像」按钮动作（由 props 控制出不出现）。 */
  avatarAction?: SupportActionSpec;
  /** 可选插槽，供 impl-sup 直接挂载现有头像编辑器组件。 */
  avatarSlot?: ReactNode;
  imStatus?: SupportBlockStatus;
  imTool?: string | null;
  imLink?: string | null;
  imEmptyHint?: string;
  imErrorDetail?: string;
  onRetryIm?: () => void;
  retryingIm?: boolean;
  imCopyAction?: SupportActionSpec;
  /** 可选插槽，供 impl-sup 直接挂载现有 SelfImBar。 */
  imSlot?: ReactNode;
  inviteStatus?: SupportBlockStatus;
  inviteCode?: string | null;
  inviteLink?: string | null;
  inviteShareUnconfiguredText?: string;
  inviteErrorDetail?: string;
  onRetryInvite?: () => void;
  retryingInvite?: boolean;
  inviteGenerateAction?: SupportActionSpec;
  inviteCopyCodeAction?: SupportActionSpec;
  inviteQrAction?: SupportActionSpec;
  inviteCopyLinkAction?: SupportActionSpec;
  inviteResetAction?: SupportActionSpec;
  inviteNotice?: {
    tone?: "warn" | "danger";
    message: string;
    onRetry?: () => void;
    retrying?: boolean;
  } | null;
  /** 可选插槽，供 impl-sup 直接挂载现有 SelfInviteCodeBar。 */
  inviteSlot?: ReactNode;
  errorTitle?: string;
  errorDetail?: string;
  onRetry?: () => void;
  retrying?: boolean;
  unavailableTitle?: string;
  unavailableDetail?: string;
  className?: string;
}

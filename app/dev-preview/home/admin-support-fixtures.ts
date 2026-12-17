import { parsePlatformCoverage } from "@/lib/admin/support-analytics-client";
import type { AdminSupportPendingInput } from "@/app/_console/command-center/pending";
import type { SupportBindingsDay, SupportBindingsRange } from "@/app/_console/command-center/support";
import type {
  AdminSupportCardProps,
  AdminSupportGroupRow,
  AdminSupportPersonRow,
  AdminSupportSourceItem,
} from "@/app/_console/command-center/support/admin";

/** 超管今日概览加客服情况的 9 个开发预览状态（视觉合同 proto/home-admin.html）。 */
export const ADMIN_SUPPORT_STATES = [
  "admin-peak",
  "admin-30d",
  "admin-zero",
  "admin-unknown",
  "admin-pre-backend",
  "admin-card-failed",
  "admin-no-groups",
  "admin-no-m3",
  "admin-loading",
] as const;

export type AdminSupportStateName = (typeof ADMIN_SUPPORT_STATES)[number];

export function isAdminSupportState(state: string): state is AdminSupportStateName {
  return (ADMIN_SUPPORT_STATES as readonly string[]).includes(state);
}

const GROUPS_SAMPLE: readonly AdminSupportGroupRow[] = [
  { groupId: "grp-vn-1", name: "越南一组", performanceUsdt: "48260.50", firstDepositCount: 46 },
  { groupId: "grp-vn-2", name: "FE 验收二组", performanceUsdt: "31904.25", firstDepositCount: 38 },
  { groupId: "grp-zh", name: "华语组", performanceUsdt: "18735.00", firstDepositCount: 21 },
  { groupId: "grp-new", name: "新人组", performanceUsdt: "6120.80", firstDepositCount: 12 },
  { groupId: "grp-night", name: "越南胡志明市夜班客服二组", performanceUsdt: "-2416.40", firstDepositCount: 3 },
];

const UNGROUPED_PEOPLE_SAMPLE: readonly AdminSupportPersonRow[] = [
  {
    staffId: "st-1",
    rank: 4,
    agent: { name: "陈思远", alias: "Ethan", account: "chen.sy" },
    performanceUsdt: "9860.20",
    firstDepositCount: 11,
  },
  {
    staffId: "st-2",
    rank: 9,
    agent: { name: "Tran Bao Ngoc", account: "tran.bn" },
    performanceUsdt: "6402.75",
    firstDepositCount: 7,
  },
  {
    staffId: "st-3",
    rank: 15,
    tied: true,
    agent: { name: "周雨桐", alias: "小桐", account: "zhou.yt" },
    performanceUsdt: "3120.00",
    firstDepositCount: 4,
  },
  {
    staffId: "st-4",
    rank: 15,
    tied: true,
    agent: { name: "黄志明", account: "huang.zm" },
    performanceUsdt: "3120.00",
    firstDepositCount: 2,
  },
  {
    staffId: "st-5",
    rank: 22,
    agent: { name: "Pham Nguyen Hoang Minh", alias: "Minh", account: "pham.nhm" },
    performanceUsdt: "1284.60",
    firstDepositCount: 1,
  },
];

const ALL_PEOPLE_NO_GROUPS_SAMPLE: readonly AdminSupportPersonRow[] = [
  {
    staffId: "all-1",
    rank: 1,
    agent: { name: "王嘉怡", alias: "Joy", account: "wang.jy" },
    performanceUsdt: "21480.00",
    firstDepositCount: 19,
  },
  {
    staffId: "all-2",
    rank: 2,
    agent: { name: "Le Hoang Nam", account: "le.hn" },
    performanceUsdt: "18905.40",
    firstDepositCount: 15,
  },
  {
    staffId: "all-3",
    rank: 3,
    agent: { name: "陈思远", alias: "Ethan", account: "chen.sy" },
    performanceUsdt: "9860.20",
    firstDepositCount: 11,
  },
  {
    staffId: "all-4",
    rank: 4,
    tied: true,
    agent: { name: "周雨桐", alias: "小桐", account: "zhou.yt" },
    performanceUsdt: "6402.75",
    firstDepositCount: 7,
  },
  {
    staffId: "all-5",
    rank: 4,
    tied: true,
    agent: { name: "Tran Bao Ngoc", account: "tran.bn" },
    performanceUsdt: "6402.75",
    firstDepositCount: 6,
  },
  {
    staffId: "all-6",
    rank: 6,
    agent: { name: "黄志明", account: "huang.zm" },
    performanceUsdt: "3120.00",
    firstDepositCount: 2,
  },
  {
    staffId: "all-7",
    rank: 7,
    agent: { name: "Pham Nguyen Hoang Minh", alias: "Minh", account: "pham.nhm" },
    performanceUsdt: "1284.60",
    firstDepositCount: 1,
  },
  {
    staffId: "all-8",
    rank: 8,
    agent: { name: "Nguyen Thi Lan", alias: "Lan", account: "nguyen.tl" },
    performanceUsdt: "415.00",
    firstDepositCount: 1,
  },
  {
    staffId: "all-9",
    rank: 9,
    agent: { name: "林可欣", alias: "可可", account: "lin.kx" },
    performanceUsdt: "-540.30",
    firstDepositCount: 0,
  },
];

const SOURCES_SAMPLE: readonly AdminSupportSourceItem[] = [
  { key: "INHERITED", label: "邀请继承", count: 4986 },
  { key: "ADVISOR_CODE", label: "客服邀请码", count: 2915 },
  { key: "ASSIGNED", label: "分配", count: 684 },
  { key: "MIGRATED", label: "历史迁移", count: 147 },
];

const DAYS_7D: readonly SupportBindingsDay[] = [
  { dateLabel: "12-01", fullDate: "2026-12-01", advisorCode: 38, inherited: 52, other: 6 },
  { dateLabel: "12-02", fullDate: "2026-12-02", advisorCode: 41, inherited: 47, other: 4 },
  { dateLabel: "12-03", fullDate: "2026-12-03", advisorCode: 0, inherited: 0, other: 0 },
  { dateLabel: "12-04", fullDate: "2026-12-04", advisorCode: 35, inherited: 61, other: 9 },
  { dateLabel: "12-05", fullDate: "2026-12-05", advisorCode: 44, inherited: 58, other: 3 },
  { dateLabel: "12-06", fullDate: "2026-12-06", advisorCode: 29, inherited: 40, other: 2 },
  { dateLabel: "12-07", fullDate: "2026-12-07", advisorCode: 12, inherited: 17, other: 1, isToday: true },
];

const DAYS_BEFORE_7D: readonly SupportBindingsDay[] = [
  { dateLabel: "11-20", fullDate: "2026-11-20", advisorCode: 24, inherited: 33, other: 8 },
  { dateLabel: "11-21", fullDate: "2026-11-21", advisorCode: 31, inherited: 39, other: 5 },
  { dateLabel: "11-22", fullDate: "2026-11-22", advisorCode: 28, inherited: 44, other: 4 },
  { dateLabel: "11-23", fullDate: "2026-11-23", advisorCode: 19, inherited: 27, other: 2 },
  { dateLabel: "11-24", fullDate: "2026-11-24", advisorCode: 35, inherited: 49, other: 7 },
  { dateLabel: "11-25", fullDate: "2026-11-25", advisorCode: 40, inherited: 51, other: 3 },
  { dateLabel: "11-26", fullDate: "2026-11-26", advisorCode: 37, inherited: 46, other: 6 },
  { dateLabel: "11-27", fullDate: "2026-11-27", advisorCode: 33, inherited: 55, other: 4 },
  { dateLabel: "11-28", fullDate: "2026-11-28", advisorCode: 42, inherited: 60, other: 5 },
  { dateLabel: "11-29", fullDate: "2026-11-29", advisorCode: 26, inherited: 38, other: 2 },
  { dateLabel: "11-30", fullDate: "2026-11-30", advisorCode: 21, inherited: 30, other: 3 },
];

const DAYS_30D: readonly SupportBindingsDay[] = [...DAYS_BEFORE_7D, ...DAYS_7D];

export interface AdminSupportPreviewRecovery {
  unassigned: boolean;
  severe: boolean;
  groups: boolean;
}

export function buildAdminSupportPendingInput(
  stateName: AdminSupportStateName,
  recovered: AdminSupportPreviewRecovery,
  onRecover: (key: keyof AdminSupportPreviewRecovery) => void,
): AdminSupportPendingInput | null {
  if (stateName === "admin-no-m3" || stateName === "admin-loading") return null;
  if (stateName === "admin-zero") {
    return {
      unassignedOverdue: { status: "ready", count: 0, href: "/service/sessions?tab=unassigned" },
      severeOverdue: {
        status: "ready",
        count: 0,
        href: "/service/overview?view=todo&filter=SEVERE_OVERDUE&entry=overview",
        inWaitingReplyFallback: false,
      },
    };
  }
  if (stateName === "admin-pre-backend") {
    return {
      unassignedOverdue: { status: "ready", count: 3, href: "/service/sessions?tab=unassigned" },
      severeOverdue: {
        status: "ready",
        count: 11,
        sub: "暂未开放",
        inWaitingReplyFallback: false,
      },
    };
  }
  if (stateName === "admin-unknown") {
    return {
      unassignedOverdue: recovered.unassigned
        ? { status: "ready", count: 3, href: "/service/sessions?tab=unassigned" }
        : { status: "unknown", reason: "提醒时长加载失败", onRetry: () => onRecover("unassigned") },
      severeOverdue: recovered.severe
        ? {
            status: "ready",
            count: 11,
            href: "/service/overview?view=todo&filter=SEVERE_OVERDUE&entry=overview",
            inWaitingReplyFallback: false,
          }
        : { status: "unknown", reason: "超时策略加载失败", onRetry: () => onRecover("severe") },
    };
  }
  return {
    unassignedOverdue: { status: "ready", count: 3, href: "/service/sessions?tab=unassigned" },
    severeOverdue: {
      status: "ready",
      count: 11,
      href: "/service/overview?view=todo&filter=SEVERE_OVERDUE&entry=overview",
      inWaitingReplyFallback: false,
    },
  };
}

export function buildAdminSupportCardProps(
  stateName: AdminSupportStateName,
  range: SupportBindingsRange,
  onRangeChange: (next: SupportBindingsRange) => void,
  recovered: AdminSupportPreviewRecovery,
  onRecover: (key: keyof AdminSupportPreviewRecovery) => void,
): AdminSupportCardProps {
  const isLoading = stateName === "admin-loading";
  const isPreBackend = stateName === "admin-pre-backend";
  const isNoGroups = stateName === "admin-no-groups";
  const isGroupsFailed = stateName === "admin-card-failed" && !recovered.groups;

  const is30d = range === "30d";

  return {
    scopeLabel: "全平台",
    bindingsPublishedAt: "12-07 13:00",
    statisticsStart: "11-20",
    performance: {
      status: isLoading ? "loading" : "ready",
      monthLabel: "12 月",
      hasGroups: !isNoGroups,
      groups: isNoGroups
        ? undefined
        : {
            status: isLoading ? "loading" : isGroupsFailed ? "error" : "ready",
            asOf: "截至 13:00",
            rows: GROUPS_SAMPLE,
            errorTitle: "各组加载失败",
            errorDetail: "客户统计加载失败；待分组客服照常",
            onRetry: () => onRecover("groups"),
          },
      people: {
        status: isLoading ? "loading" : "ready",
        asOf: "截至 13:00",
        rows: isNoGroups ? ALL_PEOPLE_NO_GROUPS_SAMPLE : UNGROUPED_PEOPLE_SAMPLE,
        leaderboardLink: { label: "查看全部", href: "/service/leaderboard" },
      },
    },
    coverage: {
      status: isLoading ? "loading" : isPreBackend ? "unavailable" : "ready",
      asOf: "当前 · 截至 13:05",
      counts: isLoading || isPreBackend ? undefined : parsePlatformCoverage({
        mode: "ALL", status: "AVAILABLE", total: 8876,
        platformCoverage: isNoGroups
          ? { boundWithGroup: 0, boundWithoutGroup: 8732, groupPool: 0, globalUnrouted: 137, abnormal: 7 }
          : { boundWithGroup: 8420, boundWithoutGroup: 312, groupPool: 96, globalUnrouted: 41, abnormal: 7 },
      }),
    },
    sources: {
      status: isLoading ? "loading" : isPreBackend ? "unavailable" : "ready",
      asOf: "当前 · 截至 13:04",
      items: SOURCES_SAMPLE,
    },
    bindings: {
      status: isLoading ? "loading" : isPreBackend ? "unavailable" : "ready",
      title: "新增绑定",
      subtitle: isLoading ? "期间 · 正在加载…" : "期间",
      range,
      onRangeChange,
      days: is30d ? DAYS_30D : DAYS_7D,
      rangeFrom: is30d ? "11-20" : "12-01",
      rangeTo: "12-07",
      publishedAt: "12-07 13:00",
      explainNote: is30d ? "正式统计从 2026-11-20 起，实际从 11-20 起" : undefined,
    },
  };
}

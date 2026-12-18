"use client";

/**
 * C1 查找用户与查看资料（列表页，PG-43）。
 * 列表、统计读 /api/admin/users/team-stats/profiles、/overview；导出走 /profiles/export，带幂等键，原操作先存会话存储再发（OP-92）。
 * 点一行进 /users/search/<userNo> 的用户详情；冻结、调余额、安全处理在 C2、C3、C5 和详情的处理入口。
 */
import { permName } from "@/lib/admin/rbac-labels";
import { userTeamQualification } from "@/lib/nav/console-nav";
import { claimDrawerSource, forgetDrawerSource } from "@/lib/nav/team-drawer-trip";
import Link from "next/link";
import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, CircleHelp, Download, Lock, RefreshCw, ShieldAlert, ShieldCheck, Snowflake, TriangleAlert, type LucideIcon } from "lucide-react";
import { AutoGloss } from "@/app/components/kit/gloss";
import { nextTabValue } from "@/app/components/kit/tab-group-keyboard";
import {
  BlockState, Button, Cell, Check, ColumnPicker, Decision, Explain, Fact, Facts, Field, FilterBar, FilterField, InlineRetry, Input, KeepText, ListTime, Modal, MoreMenu, Notice, PageHeader,
  Fold, Pager, Panel, ReleaseBody, Select, StatusTag, Table, TableLoading, TableMessage, Td, Textarea, Th, Tr,
  useReleaseCheck, type StateTone,
} from "@/app/components/rd";
import { INVITER_SCOPE_NOTE } from "@/app/components/invitation/invitation-view";
import { InvitationCountsCell, invitationCountsHeaderExplain, invitationCountsView } from "@/app/components/invitation/invitation-counts-cell";
import { InviteesDrawer } from "@/app/components/invitation/invitees-drawer";
import { recentMembersView } from "@/app/components/invitation/use-team-members";
import {
  GROWTH_FAILED_REASON, TEAM_FIRST_SEVEN_HEADER_TITLE, TEAM_GROWTH_UNSUPPORTED_TABLE_NOTE, TEAM_INVITER_HEADER_TITLE,
  TeamAmountListCell, TeamFirstSevenListCell, TeamListCell, TeamNoStatsCell, TeamPaidGroupListCell,
  TeamRecentAmountListCell, TeamRecentDirectPaidListCell, TeamSelfPaymentListCell,
  TeamSortControls, TeamSortMark, TeamTh, TeamWindowSwitch, teamWindowLabel,
} from "@/app/components/invitation/team-cells";
import { inviterView } from "@/app/components/invitation/wiring";
import { teamFreshness } from "@/lib/admin/team-display";
import { TEAM_GROWTH_COLUMNS, teamGrowthColumns, useTeamTableColumns } from "@/app/components/invitation/team-columns";
import { readTeamWindow } from "@/lib/admin/team-filter-url";
import { userDetail } from "../page-modules";
import { listKeyword, rememberTeamReturn, readTeamReturn, clearTeamReturn, teamResume, teamTriggerElement, type TeamDrawerEntry, type TeamResume, type TeamReturn } from "./c1-team-return";
import { useCapabilities } from "@/lib/admin/support-home-capabilities";
import { DEFAULT_TEAM_WINDOW, teamSorts, teamInvitationCounts, type TeamContext, type TeamDirection, type TeamSort, type TeamWindow } from "@/lib/admin/team-statistics";
import { teamReadFailure } from "@/lib/admin/team-members-client";
import { AdvisorShortCell, BalanceCell, InviterIconCell, LoginCell, StatusLevelCell, TotalsCell, UnfinishedCell } from "./c1-user-cells";
import { C1PresenceBar, type PresenceSummaryState } from "./c1-presence-bar";
import { C1FundsDrawer } from "./c1-funds-drawer";
import { SponsorChangeModal, SponsorPendingBar, type SponsorBarPhase } from "./c1-sponsor-change";
import {
  canProposeSponsorChange, listKnownSponsorTickets, listSponsorPending, querySponsorProposal, refreshKnownSponsorTickets,
  releaseSponsorChange, retrySponsorChange, sponsorAuditHref, sponsorReplayRejection, submitSponsorChange,
  type SponsorFindInput, type SponsorLock, type SponsorPendingRecord,
} from "@/lib/admin/c1-sponsor-change";
import { getC1PageGuide } from "@/lib/admin/page-guides";
import { gapped, useEvenGaps } from "../even-gaps";
import {
  exportUserProfilesCsv,
  canReadC1LoginIp,
  fetchC1Overview,
  fetchUserPresenceSummary,
  fetchUserProfilesPage,
  fetchC1TeamProfilesPage,
  UsersRequestError,
  type User360Profile,
  type C1TeamProfilesPage,
  type UserProfileExportOptions,
  type UserProfilePresenceQuery,
} from "@/lib/admin/user360-client";
import { parseUserPresenceFilter, userPresenceLine, type UserPresenceFilter } from "@/lib/admin/user-presence-contract";
import { ADMIN_ERROR_MESSAGES, displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { visibleReasonLength } from "@/lib/admin/a2-client";
import { useReasonRule } from "@/lib/admin/use-reason-rule";
import { businessClock, businessStamp, businessZone } from "@/lib/admin/business-time";
import { userNicknameText } from "@/lib/admin/brand-copy";
import { currentAdminOperator } from "@/lib/admin/current-operator";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { isDeterministicRejection, isIdempotencyOutcomeOpen } from "@/lib/admin/outcome-classification";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { createPendingMutationStore, RETRY_EXPIRED_TEXT, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { useReach } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";
import type { CCtx } from "./types";
import { TechInfo } from "../recovery-panel";
import { amountDisplay } from "@/lib/format";
import {
  c1KeywordQuery as keywordQuery, c1PhoneExportBlockedReason, canSearchCustomerPhone,
  CUSTOMER_FILTER_NOT_RETAINED, CUSTOMER_FILTER_URL_MARKER, CUSTOMER_PHONE_ACCESS_UNREAD, customerPhoneUnavailableReason,
  customerFilterMode, isPhoneKeyword, isPossibleCustomerPhone, type CustomerPhoneAccess,
} from "@/lib/admin/customer-phone";
import { useCustomerPhoneAccess } from "@/lib/admin/customer-phone-access";
import { CustomerCell, withCustomerNotice } from "../customer-cell";
import { ROBOT_EXPORT_NOTE, ROBOT_WRITE_BLOCKED, RobotAdminLink, RobotNamed } from "../c7/robot-badge";

type Seg = "all" | "frozen" | "highrisk";
type FilterKey = "presence" | "tier" | "vRank" | "referralCode" | "depositMin" | "depositMax" | "usdtMin" | "usdtMax" | "nexMin" | "nexMax" | "riskBand" | "joinedFrom" | "joinedTo";
type Filters = Record<FilterKey, string>;
/** 已应用的条件：列表、导出、网址都用这一份（ST-24、BUG-203）。团队排序不传导到导出（PRD 4.4）。 */
type Applied = {
  seg: Seg;
  keyword: string;
  keywordParams: ReturnType<typeof keywordQuery>;
  filters: Filters;
  includeRobots: boolean;
  usesFullPhoneSearch?: boolean;
  teamSort: TeamSort;
  teamDirection: TeamDirection;
  teamWindow?: TeamWindow;
};
type Overview = Awaited<ReturnType<typeof fetchC1Overview>>;
type ExportQuery = Omit<UserProfilePresenceQuery, "pageNum" | "pageSize" | "includeRobots">;
/** 导出的原操作：命令号、条件、理由、操作者都留着，重试只能原样（OP-94）。 */
type PendingExport = PendingMutationRecord & { query: ExportQuery; reason: string; operator: string; masked: boolean; advisorColumns: boolean; advisorAliasColumn: boolean };
type StoredExport = Omit<PendingExport, "masked" | "advisorColumns" | "advisorAliasColumn"> & { masked?: boolean; advisorColumns?: boolean; advisorAliasColumn?: boolean };
type Problem = { text: string; fields: readonly FilterKey[]; keyword?: boolean };
type TeamProblemNotice = { lead: string; detail: string };
type ListShape = { inviter: boolean; advisor: boolean; balance: boolean; device: boolean; funds: boolean };
const EMPTY_SHAPE: ListShape = { inviter: false, advisor: false, balance: false, device: false, funds: false };
const shapeStorageKey = (scope: string) => `nexion-admin-c1-shape-v1:${scope}`;
function readCachedShape(scope: string): ListShape {
  try {
    const raw = window.sessionStorage.getItem(shapeStorageKey(scope));
    if (!raw) return EMPTY_SHAPE;
    const parsed = JSON.parse(raw) as Partial<ListShape>;
    return {
      inviter: parsed.inviter === true,
      advisor: parsed.advisor === true,
      balance: parsed.balance === true,
      device: parsed.device === true,
      funds: parsed.funds === true,
    };
  } catch {
    return EMPTY_SHAPE;
  }
}
function writeCachedShape(scope: string, next: ListShape) {
  try {
    window.sessionStorage.setItem(shapeStorageKey(scope), JSON.stringify(next));
  } catch {
    // 会话存储不可用时只在本次内存生效。
  }
}
// 「近期增长」支不支持由后端版本决定，和账号无关。记住上次的结果，首次打开不用等能力结果回来再把列表读一遍；结果不一样时照旧按新结果重读。
const GROWTH_STORAGE_KEY = "nexion-admin-c1-growth-v1";
function growthSupportedBefore() {
  try { return window.localStorage.getItem(GROWTH_STORAGE_KEY) === "supported"; } catch { return false; }
}
function teamProblemNotice(kind: ReturnType<typeof teamReadFailure>["kind"]): TeamProblemNotice {
  if (kind === "user-forbidden") {
    return {
      lead: "无权查看：团队列和团队排序已收回。",
      detail: "当前账号没有查看团队统计和邀请名单的权限，请联系超级管理员。",
    };
  }
  if (kind === "support-forbidden") {
    return {
      lead: "无权查看：团队列和团队排序已收回。",
      detail: "需要「客户资料 · 团队与互动」权限，请联系管理员在「角色管理」里开通。",
    };
  }
  if (kind === "out-of-scope") {
    return {
      lead: "客户不在你的范围：",
      detail: "这位客户已转出你的查看范围，名单已关闭，之前读到的内容不再显示。",
    };
  }
  return {
    lead: "名单已关闭：",
    detail: "没有找到这位用户，可能已被删除。",
  };
}
type DialogNotice = { tone: "danger" | "warn"; title: string; text: string };
/** 导出框三种样子：新导出、原操作、解除待确认。解除在同一个框里换内容，不叠第二个框。 */
type Dialog = { mode: "new"; query: ExportQuery; total: number } | { mode: "pending" } | { mode: "release" };

const FILTER_KEYS: readonly FilterKey[] = ["presence", "tier", "vRank", "referralCode", "depositMin", "depositMax", "usdtMin", "usdtMax", "nexMin", "nexMax", "riskBand", "joinedFrom", "joinedTo"];
const EMPTY_FILTERS = Object.fromEntries(FILTER_KEYS.map((key) => [key, ""])) as Filters;
const AMOUNT_PAIRS = [["depositMin", "depositMax", "累计充值"], ["usdtMin", "usdtMax", "USDT 余额"], ["nexMin", "nexMax", "UVT 余额"]] as const;
const PRESENCE_FILTERS: Record<UserPresenceFilter, string> = {
  ONLINE: "在线",
  ONLINE_IOS: "在线 · iOS",
  ONLINE_ANDROID: "在线 · Android",
  ONLINE_H5: "在线 · H5",
  OFFLINE: "离线",
};
const INITIAL_PRESENCE_SUMMARY: PresenceSummaryState = { status: "loading" };
const TIERS = ["L0", "L1", "L2", "L3", "L4", "L5"];
const V_RANKS = Array.from({ length: 13 }, (_, value) => `V${value}`);
const RISK_BANDS: Record<string, string> = { LOW: "低风险", MEDIUM: "中风险", HIGH: "高风险" };
const PAGE_SIZES = [20, 50, 100, 200] as const;
const DEFAULT_PAGE_SIZE = 50;
/** 后端最多读 25 页 × 200 条，按系统编号倒序（OpsUserService.buildProfileExport）。 */
const EXPORT_MAX_ROWS = 5000;
const REASON_TOO_LONG = "理由太长，请删减到 200 字以内（表情等符号按 2 个字算）";
const REASON_FORMAT = "操作理由不能以 { 或 [ 开头，也不能带网址";
/** 后端按角色给列：这三个角色 15 列，含风险分、设备数和余额，其他能导出的账号 9 列（OpsUserService.exportProfileExcel）。 */
const FULL_EXPORT_ROLES = ["superadmin", "risk", "auditor"];
const CHIP_PREFIX: Record<FilterKey, string> = {
  presence: "在线状态", tier: "用户分层", vRank: "团队等级", referralCode: "邀请码", riskBand: "风险等级",
  depositMin: "累计充值 ≥", depositMax: "累计充值 ≤", usdtMin: "USDT 余额 ≥", usdtMax: "USDT 余额 ≤", nexMin: "UVT 余额 ≥", nexMax: "UVT 余额 ≤",
  joinedFrom: "注册日期起", joinedTo: "注册日期止",
};
/** 导出框里的条件和条件条一个叫法（DT-14）。 */
const EXPORT_PREFIX: Record<keyof Omit<ExportQuery, "presence">, string> = {
  tier: CHIP_PREFIX.tier, vRank: CHIP_PREFIX.vRank, referralCode: CHIP_PREFIX.referralCode, riskBand: CHIP_PREFIX.riskBand,
  depositMin: CHIP_PREFIX.depositMin, depositMax: CHIP_PREFIX.depositMax, usdtMin: CHIP_PREFIX.usdtMin, usdtMax: CHIP_PREFIX.usdtMax,
  nexMin: CHIP_PREFIX.nexMin, nexMax: CHIP_PREFIX.nexMax, joinedFrom: CHIP_PREFIX.joinedFrom, joinedTo: CHIP_PREFIX.joinedTo,
  keyword: "关键词", status: "账户状态", riskMin: "风险分 ≥", userId: "系统编号", phoneHash: "手机号加密编号", phoneMasked: "脱敏手机号",
};
const STATUS: Record<string, { label: string; tone: StateTone; icon: LucideIcon }> = {
  ACTIVE: { label: "正常", tone: "neutral", icon: CheckCircle2 },
  FROZEN: { label: "冻结", tone: "warn", icon: Snowflake },
  RESTRICTED: { label: "受限", tone: "warn", icon: Lock },
  BANNED: { label: "封禁", tone: "danger", icon: ShieldAlert },
};
const UNKNOWN_STATUS = { label: "状态未知", tone: "warn" as StateTone, icon: CircleHelp };
/** 搜索框说明按条件模式写（PRD 第 6、8、11 条）：能按手机号查时才说手机号；没交付、没读到能力时不提按手机号查。 */
const SEARCH_EXPLAIN_CODE = "可搜用户编码（U 加数字或系统编号）、昵称、邀请码、脱敏手机号（如 138****8010）或手机号加密编号。";
const SEARCH_EXPLAIN_NO_FULL = `${SEARCH_EXPLAIN_CODE} 你没有查看客户完整手机号的权限，不能按手机号查。`;
const SEARCH_EXPLAIN_PHONE = "可搜手机号（完整号或末尾至少 4 位）、用户编码、昵称、邀请码、脱敏手机号或手机号加密编号。纯数字同时按用户编码和手机号查。";
/** 列偏好 v4：继承同账号对原有列的选择，新增三列默认隐藏。 */
const COLUMNS_ID = "c1-users-v4";
const EXTRA_TEAM_COLS = ["teamAmount", "directTeam", "indirectTeam", "firstSevenTeam", "selfPayment", ...TEAM_GROWTH_COLUMNS] as const;
const RETRY_EXPLAIN = "按原操作重发。原操作已经生成过文件时，直接给回那个文件，不会再记一条导出。";

const exportStore = createPendingMutationStore<StoredExport>({
  storageKey: "nexion-admin-pending-c1-export-v1",
  // 过了 24 小时不能再用原号重试，记录留着核对（OP-96）。
  retainExpiredRecords: true,
  isValidRecord: (record) => typeof record.reason === "string" && typeof record.operator === "string"
    && (!Object.hasOwn(record, "masked") || typeof record.masked === "boolean")
    && !!record.query && typeof record.query === "object" && !Array.isArray(record.query),
});
/** 一个账号同时只有一条原导出。 */
const exportScope = (adminId: number | string | undefined) => `c1-user-export:${adminId ?? "anonymous"}`;

const statusOf = (value: unknown) => STATUS[String(value ?? "").toUpperCase()] ?? UNKNOWN_STATUS;
const countText = (value: number) => value.toLocaleString("en-US");
const present = (value: unknown) => value !== null && value !== undefined && value !== "";
const textOf = (value: unknown, fallback = "—") => present(value) ? String(value) : fallback;
const amountOk = (value: string) => value === "" || (Number.isFinite(Number(value)) && Number(value) >= 0);
/**
 * 理由规则（OP-20～22）：下限取后台理由政策和本入口 8 字的较大者、按可见字符数（OP-21）；政策读取中或失败时不能提交。
 * 另守后端的硬上限（OpsUserService：去首尾空白后 200 个 UTF-16 字符）和格式（containsRawJsonOrUrl），免得前端放行后端拒绝。
 */
const reasonProblem = (value: string, rule: { ready: boolean; error: string; hint: (reason: string) => string }) => {
  const reason = value.trim();
  if (rule.error) return rule.error;
  if (!rule.ready) return "正在加载，稍候即可提交。";
  const lengthHint = rule.hint(reason);
  if (lengthHint) return lengthHint;
  if (reason.length > 200) return REASON_TOO_LONG;
  return /^[{[]/.test(reason) || reason.includes("://") ? REASON_FORMAT : undefined;
};
const dateOk = (value: string) => {
  if (value === "") return true;
  const time = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value);
};

/** 列名已是「风险」，格子只写档：高红、中橙黄、低绿（TX-40、VS-17）；后端返回中文档名，也认英文码。 */
function riskOf(value: unknown): { label: string; tone: StateTone; icon: LucideIcon } | null {
  const band = typeof value === "string" ? value.trim() : "";
  if (!band) return null;
  const code = band.toUpperCase();
  if (code === "HIGH" || band.includes("高")) return { label: "高", tone: "danger", icon: ShieldAlert };
  if (code === "MEDIUM" || band.includes("中")) return { label: "中", tone: "warn", icon: ShieldAlert };
  if (code === "LOW" || band.includes("低")) return { label: "低", tone: "ok", icon: ShieldCheck };
  return { label: band, tone: "neutral", icon: ShieldCheck };
}

/** 余额原值的字符串，不经过舍入。读不到返回 null。 */
function rawAmount(value: unknown): string | null {
  if (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value.trim())) return value.trim();
  return null;
}

/** 金额按全站写法（amountDisplay）：千分位，有几位写几位，整数不写小数点，不舍入、不为对齐补零；第二个参数是旧的整列位数，不再使用。 */
function amountText(raw: string, _digits?: number) {
  return amountDisplay(raw);
}

function keywordAccepted(value: string, access: CustomerPhoneAccess | null, scoped = false) {
  try {
    keywordQuery(value, access, scoped);
    return true;
  } catch {
    return false;
  }
}

const optionalNumber = (value: string) => value === "" ? undefined : Number(value);

/** 分段和更多筛选合成一份接口条件；「高风险」分段就是 riskBand=HIGH（BUG-203）。 */
function exportQueryOf(applied: Applied, presence: UserPresenceFilter | undefined): ExportQuery {
  const { filters } = applied;
  return {
    ...applied.keywordParams,
    ...(presence ? { presence } : {}),
    tier: filters.tier || undefined,
    vRank: filters.vRank || undefined,
    referralCode: filters.referralCode || undefined,
    depositMin: optionalNumber(filters.depositMin),
    depositMax: optionalNumber(filters.depositMax),
    usdtMin: optionalNumber(filters.usdtMin),
    usdtMax: optionalNumber(filters.usdtMax),
    nexMin: optionalNumber(filters.nexMin),
    nexMax: optionalNumber(filters.nexMax),
    riskBand: filters.riskBand || undefined,
    joinedFrom: filters.joinedFrom || undefined,
    joinedTo: filters.joinedTo || undefined,
    ...(applied.seg === "frozen" ? { status: "FROZEN,BANNED,RESTRICTED" } : applied.seg === "highrisk" ? { riskBand: "HIGH" } : {}),
  };
}

const EXPORT_COUNT_FAILED = "导出人数加载失败，暂不能导出";

/** 导出回执文案：后端返回实际人数（X-Export-Row-Count，含 0）时写人数；旧版后端没有这个头时只写文件名，不猜人数（PRD）。 */
export function exportReceiptText(fileName: string, rowCount?: number | null): string {
  if (typeof rowCount === "number" && Number.isFinite(rowCount) && rowCount >= 0) {
    return `名单已生成，共 ${countText(rowCount)} 人，已发起下载 · ${fileName}`;
  }
  return `名单已生成，已发起下载 · ${fileName}`;
}

/** 导出框里一行一个条件，没有条件写「全部用户」。 */
function exportScopeLines({ presence, ...filters }: ExportQuery, hidePhoneKeyword = false) {
  const lines = [
    ...(presence ? [`在线状态 ${PRESENCE_FILTERS[presence]}`] : []),
    ...(Object.entries(filters) as [keyof typeof filters, unknown][])
      .filter(([, value]) => present(value))
      // 不能按手机号导出时不显示号码，但这一行留着，不让「筛选」一项空白（TX-31）。
      .map(([key, value]) => `${EXPORT_PREFIX[key]} ${hidePhoneKeyword && key === "keyword" ? "手机号（已隐藏）" : key === "riskBand"
        ? RISK_BANDS[String(value)] ?? String(value)
        : key === "status" ? String(value).split(",").map((status) => statusOf(status).label).join("、") : String(value)}`),
  ];
  return lines.length ? lines : ["全部用户"];
}

/** 进页时逐个校验网址参数，不合法的回默认；成对的反了两个都丢（ST-26）。 */
function readQuery(params: URLSearchParams, canReadRisk: boolean, canReadTeam: boolean, scoped: boolean) {
  const text = (value: string | null) => value?.trim() ?? "";
  const amount = (value: string | null) => amountOk(text(value)) ? text(value) : "";
  const date = (value: string | null) => dateOk(text(value)) ? text(value) : "";
  const rawSeg = text(params.get("seg"));
  const seg: Seg = rawSeg === "frozen" ? "frozen" : rawSeg === "highrisk" && canReadRisk ? "highrisk" : "all";
  const rawKeyword = text(params.get("q"));
  const safeKeyword = listKeyword(rawKeyword, scoped);
  const lostPhone = params.get("qPhone") === "1" || (safeKeyword === CUSTOMER_FILTER_URL_MARKER && rawKeyword !== safeKeyword);
  const q = !lostPhone && keywordAccepted(safeKeyword, null) ? safeKeyword : "";
  const tier = text(params.get("tier"));
  const vRank = text(params.get("vRank"));
  const riskBand = text(params.get("riskBand"));
  const filters: Filters = {
    presence: parseUserPresenceFilter(params.get("presence")) ?? "",
    tier: TIERS.includes(tier) ? tier : "",
    vRank: V_RANKS.includes(vRank) ? vRank : "",
    referralCode: text(params.get("referralCode")),
    depositMin: amount(params.get("depositMin")),
    depositMax: amount(params.get("depositMax")),
    usdtMin: amount(params.get("usdtMin")),
    usdtMax: amount(params.get("usdtMax")),
    nexMin: amount(params.get("nexMin")),
    nexMax: amount(params.get("nexMax")),
    // 没有风险读权的账号带着风险条件进来，后端会回 403，这里先丢掉；「高风险」分段带来的风险条件不重复记。
    riskBand: canReadRisk && seg !== "highrisk" && Object.hasOwn(RISK_BANDS, riskBand) ? riskBand : "",
    joinedFrom: date(params.get("joinedFrom")),
    joinedTo: date(params.get("joinedTo")),
  };
  for (const [min, max] of AMOUNT_PAIRS) {
    if (filters[min] && filters[max] && Number(filters[min]) > Number(filters[max])) filters[min] = filters[max] = "";
  }
  if (filters.joinedFrom && filters.joinedTo && filters.joinedFrom > filters.joinedTo) filters.joinedFrom = filters.joinedTo = "";
  const page = Number(text(params.get("page")));
  const pageSize = Number(text(params.get("pageSize")));
  const includeRobots = text(params.get("includeRobots")) === "true";
  const sort = teamSorts(true).find(value => value === params.get("teamSort"));
  const direction = params.get("teamDirection");
  const teamSort = canReadTeam && sort && (direction === "ASC" || direction === "DESC") ? sort : "DEFAULT";
  const teamDirection: TeamDirection = teamSort !== "DEFAULT" && direction === "DESC" ? "DESC" : "ASC";
  return {
    applied: { seg, keyword: q, keywordParams: keywordQuery(q), filters, includeRobots, teamSort, teamDirection,
      teamWindow: canReadTeam ? readTeamWindow(params) : undefined },
    lostPhone,
    page: !lostPhone && Number.isSafeInteger(page) && page > 0 ? page : 1,
    pageSize: PAGE_SIZES.some((size) => size === pageSize) ? pageSize : DEFAULT_PAGE_SIZE,
  };
}

function writeKeywordToParams(params: URLSearchParams, keyword: string, scoped: boolean) {
  const safe = listKeyword(keyword, scoped);
  if (safe === CUSTOMER_FILTER_URL_MARKER && keyword !== safe) {
    params.delete("q");
    params.set("qPhone", "1");
  } else {
    params.delete("qPhone");
    if (safe) params.set("q", safe);
    else params.delete("q");
  }
}

/** 写已应用的条件，替换方式，默认值不写，别的参数不动（ST-23）。可能是手机号的已应用值只写标记。 */
// 列表条件写进地址参数；地址栏和「返回列表」链接共用，免得两处带的条件不一样（ST-60）。
function writeQueryParams(params: URLSearchParams, applied: Applied, page: number, pageSize: number, scoped: boolean) {
  if (applied.seg === "all") params.delete("seg"); else params.set("seg", applied.seg);
  writeKeywordToParams(params, applied.keyword, scoped);
  if (page === 1) params.delete("page"); else params.set("page", String(page));
  if (pageSize === DEFAULT_PAGE_SIZE) params.delete("pageSize"); else params.set("pageSize", String(pageSize));
  for (const key of FILTER_KEYS) {
    if (applied.filters[key]) params.set(key, applied.filters[key]);
    else params.delete(key);
  }
  if (applied.includeRobots) params.set("includeRobots", "true");
  else params.delete("includeRobots");
  if (applied.teamWindow && applied.teamWindow !== DEFAULT_TEAM_WINDOW) params.set("teamWindow", applied.teamWindow);
  else params.delete("teamWindow");
  if (applied.teamSort === "DEFAULT") {
    params.delete("teamSort");
    params.delete("teamDirection");
  } else {
    params.set("teamSort", applied.teamSort);
    params.set("teamDirection", applied.teamDirection);
  }
}

function writeQuery(applied: Applied, page: number, pageSize: number, scoped: boolean) {
  const params = new URLSearchParams(window.location.search);
  writeQueryParams(params, applied, page, pageSize, scoped);
  const search = params.toString();
  if (window.location.search !== (search ? `?${search}` : "")) window.history.replaceState(null, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
}

/** 条件有误时不发请求（ST-19）：一次只说一处，出错的框描边。 */
function draftProblem(keyword: string, filters: Filters, badFields: readonly FilterKey[], access: CustomerPhoneAccess | null, scoped: boolean): Problem | null {
  if (!keywordAccepted(keyword, access, scoped)) {
    const reason = canSearchCustomerPhone(access, "C1_PROFILES")
      ? "请输入有效的手机号或用户编码" : customerPhoneUnavailableReason(access, "C1");
    return { text: `${reason}。`, fields: [], keyword: true };
  }
  const bad = FILTER_KEYS.filter((key) => badFields.includes(key) && !filters[key]);
  if (bad.length) return { text: bad.some((key) => key.startsWith("joined")) ? "注册日期有误：请选一个完整的日期。" : "金额要填数字。", fields: bad };
  const negative = AMOUNT_PAIRS.flatMap(([min, max]) => [min, max]).filter((key) => !amountOk(filters[key]));
  if (negative.length) return { text: "金额不能小于 0。", fields: negative };
  for (const [min, max, label] of AMOUNT_PAIRS) {
    if (filters[min] && filters[max] && Number(filters[min]) > Number(filters[max])) return { text: `${label}有误：下限不能大于上限。`, fields: [min, max] };
  }
  if (filters.joinedFrom && filters.joinedTo && filters.joinedFrom > filters.joinedTo) return { text: "注册日期有误：开始日期不能晚于结束日期。", fields: ["joinedFrom", "joinedTo"] };
  return null;
}

/** 新导出：后端明确拒绝的才算没导出，丢掉这次的编号；幂等层说还在处理、结果查不清的，和 5xx、断网一样算结果未知（OP-91）。 */
const exportRejected = (error: unknown) => error instanceof UsersRequestError
  && error.status !== 408 && isDeterministicRejection(error.status) && !isIdempotencyOutcomeOpen(error.code);

/**
 * 按原操作重试被拒后能不能「解除待确认」，只按共用的 isExplicitRejection（OP-153）：带原因码的 4xx 才算，
 * 401、403、408、425、429 和 IDEMPOTENCY_* 不算。UsersRequestError 的原因码字段叫 code，这里换成 reasonCode 交给它。
 */
const retryVerdict = (error: unknown) => isExplicitRejection(error instanceof UsersRequestError ? { status: error.status, reasonCode: error.code } : error);

/** 没有状态码（断网、请求没出去）、408、5xx：不知道这次有没有生效。 */
const outcomeUnknown = (error: unknown) => !(error instanceof UsersRequestError) || error.status === 0 || error.status === 408 || error.status >= 500;

/** 幂等层的码用这页的话说，通用句里的「稍后刷新」「重新发起」在原操作框里做不到。 */
const IDEMPOTENCY_CAUSE: Record<string, string> = {
  IDEMPOTENCY_KEY_PAYLOAD_MISMATCH: "这次重试和原操作对不上，没有执行",
  IDEMPOTENCY_REQUEST_IN_PROGRESS: "原操作还在处理",
  IDEMPOTENCY_RETRY_CONFLICT: "原操作还在处理",
  IDEMPOTENCY_RECLAIM_CONFLICT: "原操作还在处理",
  IDEMPOTENCY_RESULT_UNKNOWN: "系统也查不清原操作的结果",
  IDEMPOTENCY_SUCCESS_STATE_LOST: "系统没记下原操作的结果",
  IDEMPOTENCY_FAILURE_STATE_LOST: "系统没记下原操作的结果",
  IDEMPOTENCY_INVESTIGATION_CONFIRMED_SUCCEEDED: "人工核查确认原操作已经生效",
  IDEMPOTENCY_INVESTIGATION_CONFIRMED_NOT_EXECUTED: "人工核查确认原操作没有执行",
};

/**
 * 结果未知、重试失败时的原因，用这页自己的话（看图复查 2）。导出的结果页面查不到，筛选和理由也改不了，
 * 通用错误句里的「刷新确认是否已生效」「把输入恢复为首次提交时的内容」在这里做不到。普通业务拒绝照用接口的中文原因。
 */
function exportCause(error: unknown) {
  if (!(error instanceof UsersRequestError) || error.status === 0 || error.status === 408) return "网络断了或服务没有响应";
  if (error.status >= 500) return "服务暂时异常";
  if (error.code?.startsWith("IDEMPOTENCY_")) return IDEMPOTENCY_CAUSE[error.code] ?? "系统没有处理这次请求";
  if (error.status === 429) return "请求太频繁，这次没有处理";
  if (error.status === 401 || error.status === 403) return "这个账号现在没有这项权限，这次没有处理";
  return displayAdminError(error).replace(/[。；]$/, "");
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

export function C1Search({ ctx }: { ctx: CCtx }) {
  const router = useRouter();
  const reach = useReach();
  const searchParams = new URLSearchParams(useSearchParams().toString());
  const incomingTrip = searchParams.get("teamTrip");
  searchParams.delete("teamTrip");
  useLayoutEffect(claimDrawerSource, []);
  const session = useAdminAuth((state) => state.session);
  const authorities = session?.authorities ?? [];
  const canRead = session?.role === "superadmin" || authorities.includes("user_c1_read");
  const canReadRisk = session?.role === "superadmin" || authorities.includes("risk_k4_read");
  const canExport = authorities.includes("user_c1_export");
  const fullExport = FULL_EXPORT_ROLES.includes(session?.role ?? "");
  const canOpenDetail = reach("/users/search", "user_c1hub_read");
  const canOpenRobotAdmin = reach("/users/robots");
  const scope = exportScope(session?.adminId);
  const { access: phoneAccess, epoch: phoneEpoch } = useCustomerPhoneAccess();
  const phoneSearch = customerFilterMode(phoneAccess, "C1_PROFILES") === "phone-or-user-code";
  const scoped = session?.supportScopedReader ?? (session?.role === "support");

  const [deniedEpoch, setDeniedEpoch] = useState<number>();
  const teamQualified = session && userTeamQualification(session);
  const canReadTeam = canOpenDetail && teamQualified !== false && deniedEpoch !== phoneEpoch;
  const adminId = session?.adminId;
  const [initial, setInitial] = useState(() => {
    const query = readQuery(searchParams, canReadRisk, canReadTeam, scoped);
    const path = `/users/search${searchParams.size ? `?${searchParams}` : ""}`;
    const saved = adminId ? readTeamReturn(adminId, path, incomingTrip) : undefined;
    const keyword = saved?.scopedKeyword;
    if (scoped && keyword && !query.applied.keyword && !query.lostPhone && !listKeyword(keyword, true) && keywordAccepted(keyword, null, true)) {
      query.applied.keyword = keyword;
      query.applied.keywordParams = keywordQuery(keyword, null, true);
    }
    return { ...query, teamReturn: canReadTeam && saved ? { version: saved.version, resume: saved.resume } : undefined };
  });
  useEffect(() => {
    clearTeamReturn();
    setInitial(value => value.teamReturn ? { ...value, teamReturn: undefined } : value);
  }, [adminId]);
  const [applied, setApplied] = useState<Applied>(initial.applied);
  const [draftKeyword, setDraftKeyword] = useState(initial.applied.keyword);
  const [customerNotice, setCustomerNotice] = useState(initial.lostPhone ? CUSTOMER_FILTER_NOT_RETAINED : "");
  const [phoneQueryEpoch, setPhoneQueryEpoch] = useState(phoneEpoch);
  const [requiresQuery, setRequiresQuery] = useState(false);
  const appliedPhone = !!applied.keywordParams.keyword && isPossibleCustomerPhone(applied.keywordParams.keyword);
  const lostAppliedPhone = (appliedPhone && phoneEpoch !== phoneQueryEpoch) || (!!applied.usesFullPhoneSearch && !phoneSearch);
  const [draftFilters, setDraftFilters] = useState<Filters>(initial.applied.filters);
  // 「高风险」分段时风险等级下拉显示高风险；在下拉里改过再点查询，分段回到「全部」，用下拉的值（BUG-203）。
  const [riskTouched, setRiskTouched] = useState(false);
  const [badFields, setBadFields] = useState<FilterKey[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [page, setPage] = useState(initial.page);
  const [pageSize, setPageSize] = useState(initial.pageSize);

  const [list, setList] = useState<{ key: string; data: C1TeamProfilesPage } | null>(null);
  const [lastTeam, setLastTeam] = useState<{ scope: string; team: TeamContext } | null>(null);
  const [teamProblem, setTeamProblem] = useState<TeamProblemNotice | null>(null);
  const changingTeam = useRef(false);
  const pendingTeam = useRef<TeamReturn | null>(initial.teamReturn ?? null);
  const memberView = useRef<TeamResume["view"] | null>(null);
  const [teamUpdatedNotice, setTeamUpdatedNotice] = useState<{ asOfText: string } | null>(null);
  const [freshNow, setFreshNow] = useState(() => Date.now());
  const teamView = useRef<{ scope: string; epoch: typeof phoneEpoch; team: TeamContext } | null>(null);
  // 切回首页直接取最新统计；深页必须带版本，用原版本核对，换版仍走原来的冲突处理。
  const resumeTeamPage = useEffectEvent(() => {
    if (page === 1) teamView.current = null;
  });
  useEffect(() => { resumeTeamPage(); }, []);
  const [lastExportOptions, setLastExportOptions] = useState<{ scope: string; options: UserProfileExportOptions | undefined } | null>(null);
  const exportOptions = canRead && canExport && lastExportOptions?.scope === scope ? lastExportOptions.options : undefined;
  const [listFailure, setListFailure] = useState<unknown>(null);
  const listError = listFailure ? displayAdminReadError(listFailure) : "";
  const [listLoading, setListLoading] = useState(true);
  const [listReload, setListReload] = useState(0);
  const readsGrowth = canRead && canReadTeam && !!teamQualified;
  const { growth: growthRead } = useCapabilities("c1", readsGrowth, listReload);
  const [growthBefore] = useState(growthSupportedBefore);
  const growthCapability = growthRead ?? (readsGrowth && growthBefore ? "supported" : undefined);
  useEffect(() => {
    if (growthRead) try { window.localStorage.setItem(GROWTH_STORAGE_KEY, growthRead); } catch { /* 下次等能力结果再读列表。 */ }
  }, [growthRead]);
  // 能力接口只在会话带 C1 读权码时才读（readCapabilities），读不了就不等，按原降级直接读列表。
  const growthWaiting = readsGrowth && !growthCapability && (authorities.includes("user_c1_read") || authorities.includes("user_c1hub_read"));
  const growthEnabled = growthCapability === "supported";
  // 未决或读取失败只影响本次请求和排序标记，不改已应用条件和返回地址。
  const recentSort = !teamSorts(false).includes(applied.teamSort);
  const listTeamSort = !growthEnabled && recentSort ? "DEFAULT" : applied.teamSort;
  const dropGrowth = growthCapability === "unsupported" || !canReadTeam;
  const [presenceRead, setPresenceRead] = useState<{ scope: string; state: PresenceSummaryState; reading: boolean } | null>(null);
  const [presenceReload, setPresenceReload] = useState(0);
  const presenceSummaryState = presenceRead?.scope === scope ? presenceRead.state : INITIAL_PRESENCE_SUMMARY;
  const presenceReading = presenceRead?.scope === scope && presenceRead.reading;
  const presenceSupported = canRead && presenceSummaryState.status !== "unsupported";
  const selectedPresence = parseUserPresenceFilter(applied.filters.presence);
  // 带在线条件进页时，先辨认旧后端。已知接口读取失败仍允许按在线条件查名单。
  const presenceWaiting = !!selectedPresence && presenceSummaryState.status === "loading";
  const activePresence = presenceSupported && !presenceWaiting ? selectedPresence : undefined;
  const includeRobots = applied.includeRobots && !activePresence;
  const appliedQuery = exportQueryOf(applied, activePresence);
  const [exportCount, setExportCount] = useState<{ key: string; total: number } | null>(null);
  // 导出用的真人计数没读到时，只重读这个计数（ST-35）；重读中仍显示原因和转圈。
  const [exportCountReload, setExportCountReload] = useState(0);
  const [exportCountRetrying, setExportCountRetrying] = useState(false);
  const [exportCountError, setExportCountError] = useState("");
  const [exportCountLoading, setExportCountLoading] = useState(false);
  const [readAt, setReadAt] = useState<number | null>(null);
  // 后端按角色裁掉字段（UserProfileListView）：读到相应字段才显示列及选项；零行不推断可见，读取中沿用上一次。
  // 保留页重显也会重跑 effect；用读取时的账号和权限代次判断资格，不在重显时清掉它。
  const [inviteScope, setInviteScope] = useState<{ scope: string; epoch: typeof phoneEpoch } | null>(null);
  const [shape, setShape] = useState<ListShape>(EMPTY_SHAPE);
  useEffect(() => {
    setShape(canRead ? readCachedShape(scope) : EMPTY_SHAPE);
  }, [canRead, scope]);
  // 资金明细抽屉（boards 04）：从这一行「提现中」打开。
  const [fundsUser, setFundsUser] = useState<{ userKey: string; name: string; userNo: string } | null>(null);
  // 邀请名单抽屉：从这一行「团队」列的直接 / 间接 / 共 T 人按钮打开对应页签。
  const [inviteesView, setInviteesView] = useState<TeamDrawerEntry | null>(null);
  const inviteesTrigger = useRef<HTMLButtonElement | null>(null);
  // 修改邀请人（boards 05a–05d）：从这一行「⋯」打开弹窗。
  const [inviterFor, setInviterFor] = useState<User360Profile | null>(null);
  /** 待确认条上点「重新发起」时带上的原查找方式（codex F09）；从「⋯」打开时不带。 */
  const [restartFind, setRestartFind] = useState<SponsorFindInput | undefined>(undefined);
  // 按当前操作者恢复这个标签页中的原操作，已查到终态的回执继续显示到离开本页。
  const [sponsorAttempts, setSponsorPending] = useState<{
    record: SponsorPendingRecord; phase: SponsorBarPhase; ticketId?: string; staleReasons?: readonly string[];
    replayRejection?: ReturnType<typeof sponsorReplayRejection>; querying: boolean; retrying: boolean;
  }[]>([]);
  const [knownSponsor, setKnownSponsor] = useState<{ adminId?: number; tickets: ReturnType<typeof listKnownSponsorTickets> }>({ tickets: [] });
  const [sponsorAccessLost, setSponsorAccessLost] = useState<{ adminId?: number; cause: "permission" | "unavailable" } | null>(null);
  const sponsorPending = sponsorAttempts.filter(item => item.record.commandOwnerId === adminId);
  useEffect(() => {
    setSponsorPending(listSponsorPending().map(record => ({
      record, phase: "unknown", ticketId: record.ticketSeen,
      replayRejection: sponsorReplayRejection(record), querying: false, retrying: false,
    })));
    setKnownSponsor({ adminId, tickets: listKnownSponsorTickets(adminId) });
    void refreshKnownSponsorTickets(adminId).then(() => {
      if (useAdminAuth.getState().session?.adminId === adminId) setKnownSponsor({ adminId, tickets: listKnownSponsorTickets(adminId) });
    });
  }, [adminId]);

  useEffect(() => {
    setInviteesView(null);
    memberView.current = null;
    inviteesTrigger.current = null;
    setTeamUpdatedNotice(null);
  }, [phoneEpoch]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewFailed, setOverviewFailed] = useState(false);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewReload, setOverviewReload] = useState(0);
  const listRequest = useRef(0);
  const exportCountRequest = useRef(0);
  const overviewRequest = useRef(0);

  const [pending, setPending] = useState<StoredExport | null>(null);
  const pendingExportAdvisorColumns = typeof pending?.advisorColumns === "boolean" ? pending.advisorColumns : undefined;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const reasonRule = useReasonRule(dialog?.mode === "new", 8, 200);
  const releaseCheck = useReleaseCheck(dialog?.mode === "release");
  const [exportMasked, setExportMasked] = useState(true);
  const [maskingFallback, setMaskingFallback] = useState(false);
  const [exportDenialReason, setExportDenialReason] = useState("");
  const [reason, setReason] = useState("");
  const [reasonTouched, setReasonTouched] = useState(false);
  // 后端说理由不合格时理由框也标出来，改了就收起。
  const [reasonRejected, setReasonRejected] = useState("");
  const [exporting, setExporting] = useState(false);
  const [dialogNotice, setDialogNotice] = useState<DialogNotice | null>(null);
  const [retryRejected, setRetryRejected] = useState(false);
  const exportButton = useRef<HTMLButtonElement>(null);
  const segBandRef = useRef<HTMLDivElement>(null);
  const returnFocusAfterDenial = useRef(false);
  const releaseButton = useRef<HTMLButtonElement>(null);
  const exportingRef = useRef(false);
  const exportCooldownUntil = useRef(0);

  // Activity 重显时在绘制前关闭上一次的框；未完成的命令仍由各自的恢复条接管。
  useLayoutEffect(() => {
    setDialog(null);
    setInviterFor(null);
  }, [adminId]);

  const queryKey = JSON.stringify([applied, page, pageSize]);
  // 换版和越界也会调用 setPage；仅操作员翻页时解除来源绑定。
  const sourceFilters = JSON.stringify([applied, pageSize]);
  const sourceQuery = useRef(sourceFilters);
  useEffect(() => {
    if (sourceFilters !== sourceQuery.current) forgetDrawerSource();
    sourceQuery.current = sourceFilters;
  }, [sourceFilters]);
  useEffect(() => { if (canReadTeam) setTeamProblem(null); }, [queryKey, canReadTeam]);
  const listKey = JSON.stringify([scope, phoneEpoch, queryKey, activePresence, listTeamSort]);
  const exportCountKey = JSON.stringify(appliedQuery);
  useEffect(() => {
    if (!lostAppliedPhone) return;
    setApplied(current => ({ ...current, keyword: "", keywordParams: {}, usesFullPhoneSearch: undefined }));
    setDraftKeyword("");
    setPage(1);
    setRequiresQuery(true);
    setProblem(null);
    setCustomerNotice(phoneEpoch !== phoneQueryEpoch ? CUSTOMER_FILTER_NOT_RETAINED : customerPhoneUnavailableReason(phoneAccess, "C1"));
  }, [lostAppliedPhone, phoneAccess, phoneEpoch, phoneQueryEpoch]);

  useEffect(() => {
    if (!canRead) {
      setPresenceRead(null);
      return;
    }
    const controller = new AbortController();
    setPresenceRead(current => ({
      scope,
      state: current?.scope === scope ? current.state : INITIAL_PRESENCE_SUMMARY,
      reading: true,
    }));
    void fetchUserPresenceSummary(controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      const state: PresenceSummaryState = result.kind === "ready"
        ? { status: "ready", summary: result.summary }
        : { status: "unsupported" };
      setPresenceRead({ scope, state, reading: false });
    }, (error) => {
      if (controller.signal.aborted) return;
      const detail = displayAdminReadError(error);
      setPresenceRead(current => ({
        scope,
        state: current?.scope === scope && current.state.status === "unsupported"
          ? current.state
          : { status: "failed", detail },
        reading: false,
      }));
    });
    return () => controller.abort();
  }, [canRead, scope, queryKey, presenceReload]);

  const resetSort = () => {
    setApplied(current => current.teamSort === "DEFAULT" && (canReadTeam || !current.teamWindow) ? current : {
      ...current, teamSort: "DEFAULT", teamDirection: "ASC", teamWindow: canReadTeam ? current.teamWindow : undefined,
    });
  };

  const closeMembers = () => {
    memberView.current = null;
    setInviteesView(null);
  };

  const currentTeam = (): TeamResume | null => {
    if (!inviteesView || !memberView.current) return null;
    return teamResume(inviteesView, memberView.current);
  };

  const restartTeam = () => {
    const resume = currentTeam() ?? pendingTeam.current?.resume;
    pendingTeam.current = resume ? { resume: { ...resume, view: { ...resume.view, page: 1 } } } : null;
    changingTeam.current = true;
    teamView.current = null;
    setTeamUpdatedNotice(null);
    setLastTeam(null);
    setInviteScope(null);
    setList(null);
    setListLoading(true);
    closeMembers();
    setPage(1);
    setListReload(value => value + 1);
  };

  const handleTeamFailure = (failure: ReturnType<typeof teamReadFailure>) => {
    if (failure.kind === "changed") {
      restartTeam();
      return;
    }
    if (failure.kind !== "out-of-scope" && failure.kind !== "user-missing" && failure.kind !== "user-forbidden") return;
    pendingTeam.current = null;
    changingTeam.current = false;
    clearTeamReturn();
    closeMembers();
    inviteesTrigger.current = null;
    setTeamUpdatedNotice(null);
    setList(null);
    setListLoading(true);
    if (failure.kind === "user-forbidden") {
      setTeamProblem(teamProblemNotice("user-forbidden"));
      setDeniedEpoch(phoneEpoch ?? undefined);
      teamView.current = null;
      setLastTeam(null);
      setInviteScope(null);
      resetSort();
    } else {
      setTeamProblem(teamProblemNotice(failure.kind));
    }
    setListReload(value => value + 1);
  };

  // 列表请求期间抽屉可能已经打开或关闭，以冲突发生时仍在查看的对象为准。
  const onListTeamFailure = useEffectEvent(handleTeamFailure);

  useEffect(() => {
    if (!canReadTeam) {
      pendingTeam.current = null;
      closeMembers();
      resetSort();
    }
  }, [canReadTeam]);

  useEffect(() => {
    const requestId = ++listRequest.current;
    if (!canRead) {
      setList(null); setListLoading(false); setReadAt(null);
      setLastExportOptions(null);
      setLastTeam(null);
      setTeamUpdatedNotice(null);
      setInviteScope(null);
      setShape(EMPTY_SHAPE);
      teamView.current = null;
      setListFailure(new Error("ADMIN_PERMISSION_DENIED"));
      return;
    }
    if (lostAppliedPhone || requiresQuery) {
      setList(null); setListLoading(false); setListFailure(null); setReadAt(null);
      return;
    }
    if (presenceWaiting || growthWaiting) {
      setListLoading(true);
      setListFailure(null);
      return;
    }
    setListLoading(true);
    setListFailure(null);
    const previous = canReadTeam && teamView.current?.scope === scope && teamView.current.epoch === phoneEpoch ? teamView.current.team : undefined;
    if (!canReadTeam && applied.teamSort !== "DEFAULT") return;
    if (dropGrowth && (applied.teamWindow || recentSort)) {
      setApplied(current => ({ ...current, teamWindow: undefined,
        ...(recentSort ? { teamSort: "DEFAULT", teamDirection: "ASC" } as const : {}) }));
      if (recentSort) setPage(1);
      return;
    }
    void fetchC1TeamProfilesPage({
      ...appliedQuery,
      ...(includeRobots ? { includeRobots: true } : {}),
      teamSort: listTeamSort,
      teamDirection: listTeamSort === "DEFAULT" ? "ASC" : applied.teamDirection,
      teamWindow: growthEnabled ? applied.teamWindow : undefined, growthCapability,
      expectedTeamVersion: canReadTeam ? pendingTeam.current?.version : undefined,
      pageNum: page,
      pageSize,
    }, previous).then((data) => {
      if (requestId !== listRequest.current) return;
      teamView.current = { scope, epoch: phoneEpoch, team: data.team };
      setLastTeam({ scope, team: data.team });
      const published = canReadTeam && data.team.mode === "PUBLISHED";
      if (data.team.mode === "NO_ACCESS" && canReadTeam) {
        setDeniedEpoch(phoneEpoch ?? undefined);
        if (previous?.mode === "PUBLISHED") announcePermissionDenied({ silent: true });
      }
      if (!published) resetSort();
      const resume = pendingTeam.current?.resume;
      const firstPublication = published && resume?.analysisEntry && !pendingTeam.current?.version;
      pendingTeam.current = null;
      if (changingTeam.current && canReadTeam && data.team.mode === "PUBLISHED") {
        const stamp = data.team.teamAsOf.slice(0, 16);
        setTeamUpdatedNotice({ asOfText: businessStamp(Date.now()).slice(0, 10) === stamp.slice(0, 10) ? stamp.slice(11) : stamp });
      } else {
        setTeamUpdatedNotice(null);
      }
      changingTeam.current = false;
      if (published && resume) {
        if (resume.qPhone) ctx.toast(CUSTOMER_FILTER_NOT_RETAINED, "info");
        // 根不一定在新首页。只用原编码请求，由名单接口再次核对范围并返回最新名字和汇总。
        inviteesTrigger.current = null;
        setInviteesView({
          relation: resume.trigger,
          subject: { targetId: resume.root, userNo: resume.root, name: "", team: data.team },
          resume: firstPublication ? { ...resume, view: { ...resume.view, page: 1 } } : resume,
        });
      } else if (canReadTeam && resume?.analysisEntry && (data.team.mode === "LEGACY" || data.team.mode === "NO_STATS")) {
        // 一期名单不回根资料，从本次列表重新取得身份和两个页签的人数。
        const row = data.records.find(item => item.userNo === resume.root);
        const counts = row?.invitationCounts;
        if (row && !isRobotRow(row) && counts?.status === "AVAILABLE") {
          setInviteesView({ relation: resume.trigger, resume, subject: {
            targetId: resume.root, userNo: resume.root, team: data.team,
            name: userNicknameText(textOf(row.nickname, ""), row.phoneMasked),
            directCount: counts.direct, indirectCount: counts.indirect,
          } });
        }
      } else if (!published) {
        closeMembers();
      }
      setList({ key: listKey, data });
      setLastExportOptions({ scope, options: data.exportOptions });
      setReadAt(Date.now());
      setFreshNow(Date.now());
      // 新路由即使没有真人行也能判断资格。仅旧路由沿用人数投影探测。
      if (data.team.mode !== "LEGACY") {
        setInviteScope(data.team.mode === "NO_ACCESS" ? null : { scope, epoch: phoneEpoch });
      } else if (data.records.some(row => !isRobotRow(row))) {
        setInviteScope(data.records.some(row => row.invitationCounts !== undefined) ? { scope, epoch: phoneEpoch } : null);
      }
      if (data.records.length) {
        const nextShape: ListShape = {
          inviter: data.records.some((row) => row.inviter !== undefined),
          advisor: data.records.some((row) => row.supportAdvisor !== undefined),
          balance: data.records.some((row) => present(row.walletUsdt) || present(row.walletNex) || row.funds !== undefined),
          device: data.records.some((row) => present(row.deviceCount)),
          funds: data.records.some((row) => row.funds !== undefined),
        };
        setShape(nextShape);
        writeCachedShape(scope, nextShape);
      }
      const pages = Math.max(1, Math.ceil(data.total / pageSize));
      if (page > pages) setPage(pages);
    }, (error) => {
      if (requestId !== listRequest.current) return;
      setList(null);
      const failure = teamReadFailure(error);
      if (failure.kind === "changed" && !changingTeam.current) {
        onListTeamFailure(failure);
        return;
      }
      if (failure.kind === "user-forbidden" && canReadTeam) {
        announcePermissionDenied({ silent: true });
        onListTeamFailure(failure);
        return;
      }
      if (failure.code === "TEAM_SORT_INVALID" && listTeamSort !== "DEFAULT") {
        resetSort();
        return;
      }
      setListFailure(error);
    }).finally(() => {
      if (requestId === listRequest.current) setListLoading(false);
    });
    return () => { listRequest.current += 1; };
    // listKey 已含 applied、page、pageSize 和实际发给接口的 presence。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRead, canReadTeam, growthWaiting, growthEnabled, dropGrowth, listKey, listReload, scope, phoneEpoch, lostAppliedPhone, requiresQuery, presenceWaiting]);

  // 含机器人时，导出范围仍永远不含机器人（PRD §6.5、OP-116、OP-119）：用同一已应用条件另取不含机器人的权威总数。
  useEffect(() => {
    const requestId = ++exportCountRequest.current;
    if (!canRead || !canExport || !includeRobots || lostAppliedPhone || requiresQuery || presenceWaiting) {
      setExportCount(null);
      setExportCountError("");
      setExportCountLoading(false);
      setExportCountRetrying(false);
      return;
    }
    setExportCount((current) => (current?.key === exportCountKey ? current : null));
    setExportCountError("");
    setExportCountLoading(true);
    void fetchUserProfilesPage({ ...appliedQuery, includeRobots: false, pageNum: 1, pageSize: PAGE_SIZES[0] }).then((data) => {
      if (requestId !== exportCountRequest.current) return;
      setExportCount({ key: exportCountKey, total: data.total });
    }, (error) => {
      if (requestId !== exportCountRequest.current) return;
      setExportCount(null);
      setExportCountError(displayAdminReadError(error));
    }).finally(() => {
      if (requestId !== exportCountRequest.current) return;
      setExportCountLoading(false);
      setExportCountRetrying(false);
    });
    // exportCountKey 已含 appliedQuery 全部字段。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canRead, canExport, includeRobots, exportCountKey, listReload, exportCountReload, scope, phoneEpoch, lostAppliedPhone, requiresQuery, presenceWaiting]);

  useEffect(() => {
    const requestId = ++overviewRequest.current;
    if (!canRead) {
      setOverview(null); setOverviewFailed(true); setOverviewLoading(false);
      return;
    }
    setOverviewLoading(true);
    void fetchC1Overview().then((data) => {
      if (requestId !== overviewRequest.current) return;
      setOverview(data);
      setOverviewFailed(false);
    }, () => {
      if (requestId !== overviewRequest.current) return;
      setOverview(null);
      setOverviewFailed(true);
    }).finally(() => {
      if (requestId === overviewRequest.current) setOverviewLoading(false);
    });
    return () => { overviewRequest.current += 1; };
  }, [canRead, overviewReload]);

  useEffect(() => {
    writeQuery(lostAppliedPhone ? { ...applied, keyword: "", keywordParams: {} } : applied, page, pageSize, scoped);
  }, [applied, page, pageSize, lostAppliedPhone, scoped]);

  useEffect(() => {
    setPending(exportStore.list().find((record) => record.fingerprint === scope) ?? null);
  }, [scope]);

  // 搜索框停 300 毫秒查询，只改关键词，不带上更多筛选里没点查询的草稿（ST-16、ST-17）。
  useEffect(() => {
    if (draftKeyword.trim() === applied.keyword) {
      setProblem((current) => current?.keyword ? null : current);
      return;
    }
    const timer = window.setTimeout(() => {
      if (!keywordAccepted(draftKeyword, phoneAccess, scoped)) {
        setProblem(draftProblem(draftKeyword, draftFilters, badFields, phoneAccess, scoped));
        return;
      }
      setProblem(null);
      setRequiresQuery(false);
      setCustomerNotice("");
      setPhoneQueryEpoch(phoneEpoch);
      const keyword = draftKeyword.trim();
      setApplied((current) => ({
        ...current, keyword, keywordParams: keywordQuery(keyword, phoneAccess, scoped),
        usesFullPhoneSearch: phoneSearch && isPhoneKeyword(keyword) || undefined,
      }));
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
    // 只跟关键词走，筛选草稿在点查询时才校验。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKeyword, applied.keyword, phoneAccess, phoneEpoch, phoneSearch, scoped]);

  const syncPending = () => setPending(exportStore.list().find((record) => record.fingerprint === scope) ?? null);

  const submitFilters = () => {
    const found = draftProblem(draftKeyword, draftFilters, badFields, phoneAccess, scoped);
    setProblem(found);
    if (found) return;
    setRequiresQuery(false);
    setCustomerNotice("");
    setPhoneQueryEpoch(phoneEpoch);
    setApplied((current) => ({
      seg: riskTouched && current.seg === "highrisk" ? "all" : current.seg,
      keyword: draftKeyword.trim(),
      keywordParams: keywordQuery(draftKeyword, phoneAccess, scoped),
      usesFullPhoneSearch: phoneSearch && isPhoneKeyword(draftKeyword.trim()) || undefined,
      filters: { ...draftFilters, referralCode: draftFilters.referralCode.trim() },
      includeRobots: current.includeRobots,
      teamWindow: current.teamWindow,
      teamSort: current.teamSort,
      teamDirection: current.teamDirection,
    }));
    setDraftFilters((current) => ({ ...current, referralCode: current.referralCode.trim() }));
    setRiskTouched(false);
    setPage(1);
  };

  const changeSeg = (seg: Seg) => {
    setProblem(null);
    setRiskTouched(false);
    // 选「高风险」分段时清掉风险等级，两处是同一个条件。
    if (seg === "highrisk") setDraftFilters((current) => ({ ...current, riskBand: "" }));
    setApplied((current) => ({ ...current, seg, filters: seg === "highrisk" ? { ...current.filters, riskBand: "" } : current.filters }));
    setPage(1);
  };

  const removeFilter = (key: FilterKey) => {
    setProblem(null);
    setBadFields((current) => current.filter((item) => item !== key));
    setDraftFilters((current) => ({ ...current, [key]: "" }));
    setApplied((current) => ({ ...current, filters: { ...current.filters, [key]: "" } }));
    setPage(1);
  };

  const setIncludeRobots = (next: boolean) => {
    setProblem(null);
    setApplied((current) => (current.includeRobots === next ? current : { ...current, includeRobots: next }));
    setPage(1);
  };

  const clearAll = () => {
    setProblem(null);
    setRiskTouched(false);
    setBadFields([]);
    setDraftKeyword("");
    setCustomerNotice("");
    setRequiresQuery(false);
    setDraftFilters(EMPTY_FILTERS);
    setApplied((current) => ({
      seg: "all",
      keyword: "",
      keywordParams: {},
      filters: EMPTY_FILTERS,
      includeRobots: false,
      teamWindow: current.teamWindow,
      teamSort: current.teamSort,
      teamDirection: current.teamDirection,
    }));
    setPage(1);
  };

  const changeTeamSort = (next: TeamSort, teamWindow = applied.teamWindow) => {
    if (teamWindow === applied.teamWindow) setProblem(null);
    setApplied((current) => ({
      ...current,
      teamWindow,
      teamSort: next,
      teamDirection: next === "DEFAULT" ? "ASC" : (current.teamSort === "DEFAULT" ? "DESC" : current.teamDirection),
    }));
    setPage(1);
  };

  const toggleTeamDirection = () => {
    setProblem(null);
    setApplied((current) => ({
      ...current,
      teamDirection: current.teamDirection === "DESC" ? "ASC" : "DESC",
    }));
    setPage(1);
  };

  const rereadTeamList = () => {
    setListReload((value) => value + 1);
  };

  const editFilter = (key: FilterKey, value: string, badInput = false) => {
    setDraftFilters((current) => ({ ...current, [key]: value }));
    setBadFields((current) => badInput ? [...new Set([...current, key])] : current.filter((item) => item !== key));
    if (key === "riskBand") setRiskTouched(true);
  };

  const refresh = () => {
    setListReload((value) => value + 1);
    setPresenceReload((value) => value + 1);
    setOverviewReload((value) => value + 1);
    void refreshKnownSponsorTickets(adminId).then(syncSponsorTickets);
  };

  // replaceState 后路由可能还没提交，返回地址按当前条件重写一遍。
  const safeReturnTo = (params: URLSearchParams) => {
    writeQueryParams(params, lostAppliedPhone ? { ...applied, keyword: "", keywordParams: {} } : applied, page, pageSize, scoped);
    return `/users/search${params.size ? `?${params}` : ""}`;
  };
  const profileHref = (userNo: string, returnTo: string) =>
    `/users/search/${encodeURIComponent(userNo)}?returnTo=${encodeURIComponent(returnTo)}`;
  const shown = !lostAppliedPhone && !requiresQuery && !presenceWaiting && list?.key === listKey ? list.data : null;
  // 列表出来后再下载用户详情的代码，点开时不用等。
  const listShown = !!shown && canOpenDetail;
  useEffect(() => { if (listShown) void userDetail.preload().catch(() => {}); }, [listShown]);
  const listReturnTo = safeReturnTo(new URLSearchParams(searchParams.toString()));
  const drawerRoot = inviteesView && shown?.records.find(row => row.userNo === inviteesView.subject.userNo);
  const blockedRoot = drawerRoot && (drawerRoot.robot || drawerRoot.status?.toUpperCase() === "DELETED"
    || drawerRoot.isDeleted === true || drawerRoot.isDeleted === 1);
  const rememberListReturn = (resume?: TeamResume, tripId?: string) => {
    if (!adminId) return;
    const team = resume ? inviteesView?.subject.team : shown?.team;
    const version = canReadTeam && team?.mode === "PUBLISHED" ? team.teamVersion : undefined;
    const keyword = scoped && !listKeyword(applied.keyword, true) ? applied.keyword : undefined;
    rememberTeamReturn(adminId, listReturnTo, { version, resume }, keyword, tripId);
  };
  const openProfile = (profile: Pick<User360Profile, "userNo">) => {
    const userNo = textOf(profile.userNo, "");
    if (!userNo) {
      ctx.toast("该用户没有用户编码，无法打开详情", "warn");
      return;
    }
    rememberListReturn();
    router.push(profileHref(userNo, listReturnTo));
  };

  const total = shown?.total ?? 0;
  const exportTotal = includeRobots
    ? (exportCount?.key === exportCountKey ? exportCount.total : null)
    : shown ? total : null;
  const phoneExportBlocked = c1PhoneExportBlockedReason(appliedQuery.keyword, phoneAccess, scoped);
  const exportBlocked = !canRead ? "导出要先能查看用户名单，请管理员开通「查看用户资料」"
    : phoneExportBlocked ? phoneExportBlocked
    : listLoading && !shown ? "名单还在读取，读完再导出"
    : listError ? "用户列表加载失败，暂不能导出"
      : problem ? "查询条件有误，改好后再导出"
        : listLoading ? "名单还在读取，读完再导出"
          // 列表读到了、只是导出用的真人计数没读到：写清是导出条数，不说成列表加载失败（ST-34）。
          : includeRobots && (exportCountError || exportCountRetrying) ? EXPORT_COUNT_FAILED
            : includeRobots && exportCountLoading ? "名单还在读取，读完再导出"
              : exportTotal === null ? "名单还在读取，读完再导出"
                : exportTotal === 0 ? (includeRobots ? "当前条件下没有真实用户，不用导出" : "当前条件下没有用户，不用导出") : undefined;

  const pendingExpired = pending ? pending.expiresAt <= Date.now() : false;
  // 原操作按风险条件筛过，这个账号现在没有风险读权：不重发，也不能删掉风险条件再用原号发（F04）。
  const pendingNeedsRisk = !!pending && (present(pending.query.riskBand) || present(pending.query.riskMin));
  const retryMaskingBlock = pending?.masked === false
    ? listLoading ? "名单还在读取，读完再导出"
      // 这次没读到列表，就没读到现在的能力，不拿上次读到的放行完整手机号（ST-34）。
      : listError ? "用户列表加载失败，列表重新加载成功后再重试"
      : exportOptions?.maskingSelectable !== true ? "这个账号现在不能导出完整手机号，不能按原样重试" : undefined
    : undefined;
  // 原操作不能改条件重试，不说「去掉手机号条件」（OP-94）。
  const retryPhoneBlock = c1PhoneExportBlockedReason(pending?.query.keyword, phoneAccess, scoped) && "现在不能按手机号导出，不能按原样重试";
  const newExportPhoneBlock = dialog?.mode === "new" ? c1PhoneExportBlockedReason(dialog.query.keyword, phoneAccess, scoped) : undefined;
  const retryBlocked = !pending ? undefined
    : pendingExpired ? RETRY_EXPIRED_TEXT
      : pendingNeedsRisk && !canReadRisk ? "原操作按风险条件筛选，你的账号现在没有风险读权，不能按原操作重试，请到操作记录与审批核对"
        : retryPhoneBlock ?? retryMaskingBlock;
  const retryBlockedByMasking = !!retryMaskingBlock && retryBlocked === retryMaskingBlock;

  const closeDialog = () => {
    if (exporting) return;
    setDialog(null);
    setDialogNotice(null);
    setReasonTouched(false);
    setReasonRejected("");
  };

  /** 有原操作时只能打开原操作：结果没确认前不能换新编号另发一次（OP-94、OP-96）。 */
  const openExport = () => {
    returnFocusAfterDenial.current = false;
    setDialogNotice(null);
    setReasonTouched(false);
    setReasonRejected("");
    setRetryRejected(false);
    if (pending) {
      setDialog({ mode: "pending" });
      return;
    }
    if (exportBlocked || exportTotal === null) return;
    setExportMasked(exportOptions?.maskingSelectable !== true);
    setMaskingFallback(false);
    setExportDenialReason("");
    setReason("");
    setDialog({ mode: "new", query: appliedQuery, total: exportTotal });
  };

  const backToPending = () => {
    setDialog({ mode: "pending" });
    window.requestAnimationFrame(() => releaseButton.current?.focus());
  };

  const throttled = () => {
    if (exportingRef.current || Date.now() < exportCooldownUntil.current) {
      ctx.toast("正在生成用户名单，请稍候", "info");
      return true;
    }
    return false;
  };

  /**
   * 后端给回文件才清掉原操作：名单生成时后端就记了导出，浏览器有没有存下文件页面不知道，也不影响那条记录（F05）。
   */
  const send = async (record: Pick<PendingExport, "commandKey" | "query" | "reason" | "operator" | "masked">) => {
    const file = await exportUserProfilesCsv(record.query, record.commandKey, record.reason, record.masked, record.operator);
    downloadBlob(file.blob, file.fileName);
    if (!record.masked && file.masking !== "NONE") setMaskingFallback(true);
    exportStore.forget(scope, record.commandKey);
    syncPending();
    setDialog(null);
    setDialogNotice(null);
    setReason("");
    ctx.toast(exportReceiptText(file.fileName, file.rowCount), "success");
  };

  const handleExportPermissionDenial = (error: unknown) => {
    if (!(error instanceof UsersRequestError) || error.status !== 403) return false;
    const code = error.code;
    if (code !== "ADMIN_PERMISSION_DENIED" && code !== "C1_RISK_FILTER_FORBIDDEN" && code !== "C1_EXPORT_UNMASKED_FORBIDDEN") return false;
    setExportDenialReason(ADMIN_ERROR_MESSAGES[code] ? displayAdminError(code) : "这个账号没有这项权限，这次没有导出。");
    returnFocusAfterDenial.current = true;
    setDialog(null);
    setDialogNotice(null);
    setReason("");
    setReasonTouched(false);
    setReasonRejected("");
    setRetryRejected(false);
    announcePermissionDenied(code === "C1_EXPORT_UNMASKED_FORBIDDEN" ? "EXPORT_UNMASKED_FORBIDDEN" : undefined);
    listRequest.current += 1;
    setLastExportOptions(null);
    setListLoading(true);
    setListReload((value) => value + 1);
    return true;
  };

  /**
   * 新导出：先把原操作存进会话存储，存不下就不发（OP-92）。这时不能有别的原操作，有就转去原操作，不覆盖（F01）。
   * 明确拒绝丢掉这次的编号，权限拒绝关框（OP-132）；结果未知留着原操作，框转成原操作的样子（OP-93）。
   */
  const runNewExport = async () => {
    if (dialog?.mode !== "new" || newExportPhoneBlock || !canExport || exporting || throttled()) return;
    if (reasonProblem(reason, reasonRule)) {
      setReasonTouched(true);
      return;
    }
    if (exportStore.list().some((item) => item.fingerprint === scope)) {
      syncPending();
      setDialog({ mode: "pending" });
      return;
    }
    const commandKey = `c1-user-profile-export-${crypto.randomUUID()}`;
    const masked = exportOptions?.maskingSelectable === true ? exportMasked : true;
    const advisorColumns = exportOptions?.advisorColumns === true;
    const advisorAliasColumn = exportOptions?.advisorAliasColumn === true;
    const record = { query: dialog.query, reason: reason.trim(), operator: currentAdminOperator(), masked, advisorColumns, advisorAliasColumn };
    exportStore.remember(scope, commandKey, record);
    if (!exportStore.isDurablyStored(scope, commandKey)) {
      exportStore.forget(scope, commandKey);
      setDialogNotice({ tone: "danger", title: "名单没有导出", text: "浏览器存不下这次操作，换一个窗口再试。" });
      return;
    }
    exportingRef.current = true;
    setExporting(true);
    setDialogNotice(null);
    setReasonRejected("");
    try {
      await send({ commandKey, ...record });
    } catch (error) {
      if (exportRejected(error)) {
        exportStore.forget(scope, commandKey);
        syncPending();
        if (handleExportPermissionDenial(error)) return;
        if (isPermissionDenied(error)) {
          announcePermissionDenied();
          setDialog(null);
          return;
        }
        if (error instanceof UsersRequestError && error.code === "C1_EXPORT_REASON_INVALID") {
          setReasonRejected(displayAdminError(error));
          setDialogNotice({ tone: "danger", title: "名单没有导出", text: "操作理由没有通过检查，改好后再导出。" });
          return;
        }
        setDialogNotice({ tone: "danger", title: "名单没有导出", text: displayAdminError(error) });
        return;
      }
      syncPending();
      setDialog({ mode: "pending" });
      setDialogNotice({ tone: "warn", title: "导出结果未知", text: `${exportCause(error)}，不知道名单生成没有。可能已生成文件并记录导出，请先到操作记录与审批核对，或按原操作重试。` });
    } finally {
      exportCooldownUntil.current = Date.now() + 1_000;
      exportingRef.current = false;
      setExporting(false);
    }
  };

  /**
   * 按原操作重试：同编号、同条件、同理由、同脱敏选择（OP-94）。过期、没有风险读权了都不发（F04）。
   * 失败不管什么原因都不解除；只有 retryVerdict 认的明确拒绝才给「解除待确认」（F03）。
   */
  const retryExport = async () => {
    if (!pending || !canExport || exporting || throttled() || retryBlocked) return;
    // retryBlocked 是上次渲染时算的：框开着跨过 24 小时再点，要用现在的时间再判断一次，过期就不发，原记录照旧留着（F06）。
    if (pending.expiresAt <= Date.now()) {
      setDialogNotice({ tone: "warn", title: "不能再重试", text: `${RETRY_EXPIRED_TEXT}` });
      return;
    }
    if (!exportStore.isDurablyStored(pending.fingerprint, pending.commandKey)) {
      setDialogNotice({ tone: "warn", title: "没有重试", text: "浏览器里查不到这条记录，本次没有发送。记录继续保留，请到操作记录与审批核对。" });
      return;
    }
    exportingRef.current = true;
    setExporting(true);
    setDialogNotice(null);
    setRetryRejected(false);
    try {
      await send({ ...pending, masked: pending.masked ?? true });
    } catch (error) {
      // 重试的 403 只说明本次重试被拒，原操作仍待确认（OP-93）。
      if (handleExportPermissionDenial(error)) return;
      if (isPermissionDenied(error)) announcePermissionDenied();
      const verdict = retryVerdict(error);
      setRetryRejected(verdict);
      setDialogNotice(outcomeUnknown(error)
        ? { tone: "warn", title: "重试结果未知", text: `${exportCause(error)}，不知道这次重试生效没有。原操作继续保留，可以稍后再按原操作重试。` }
        : { tone: "warn", title: "重试没有成功", text: `${exportCause(error)}。原操作的结果仍不确定，${verdict ? "核实后可以解除原操作记录，再发起新导出。" : "继续保留，请到操作记录与审批核对。"}` });
    } finally {
      exportCooldownUntil.current = Date.now() + 1_000;
      exportingRef.current = false;
      setExporting(false);
    }
  };

  /** 解除只清本标签页的记录，不发请求，不进操作记录，后端那条导出记录不变。 */
  const releasePending = () => {
    exportStore.forget(scope);
    syncPending();
    setDialog(null);
    setDialogNotice(null);
    setRetryRejected(false);
    ctx.toast("已解除原操作记录，可以发起新导出", "success");
  };

  // ---- 显示 ----
  const rows = shown?.records ?? [];
  const activeTeam = shown?.team ?? (lastTeam?.scope === scope ? lastTeam.team : undefined);
  // 只有已确认团队资格的账号在首读中、首读失败时保留完整团队表头和控件。
  const teamUnresolved = canReadTeam && teamQualified === true && activeTeam === undefined;
  const showInviter = shape.inviter || rows.some(row => row.inviter !== undefined);
  const showInviteCounts = canReadTeam && (teamUnresolved || (inviteScope?.scope === scope && inviteScope.epoch === phoneEpoch));
  // 专属客服只发给超管和客服主管（B158）。列键一直留在偏好里（回包带了字段才显示列和列选项），免得读到数据前把用户关掉这列的选择当成坏记录清掉。
  const advisorAccount = session?.role === "superadmin" || Boolean(session?.supportReadModes?.includes("MANAGED"));
  const visibleFilterKeys = presenceSupported ? FILTER_KEYS : FILTER_KEYS.filter((key) => key !== "presence");
  const hasConditions = applied.seg !== "all" || applied.keyword !== "" || includeRobots || visibleFilterKeys.some((key) => applied.filters[key] !== "");
  const filtersChanged = riskTouched || visibleFilterKeys.some((key) => draftFilters[key] !== applied.filters[key]);
  const draftChanged = filtersChanged || (problem?.keyword === true && draftKeyword.trim() !== applied.keyword);
  const invalid = (key: FilterKey) => problem?.fields.includes(key) || undefined;
  const chips = visibleFilterKeys.filter((key) => applied.filters[key] !== "").map((key) => ({
    key,
    label: `${CHIP_PREFIX[key]} ${key === "riskBand" ? RISK_BANDS[applied.filters.riskBand] : key === "presence" && selectedPresence ? PRESENCE_FILTERS[selectedPresence] : applied.filters[key]}`,
    onRemove: () => removeFilter(key),
  }));

  const showBalance = shape.balance;
  const showDevice = shape.device;
  const showFunds = shape.funds;
  const showIp = canReadC1LoginIp(session?.role) && rows.some(row => Object.hasOwn(row, "lastLoginIp"));
  const isTeamPublished = activeTeam?.mode === "PUBLISHED" || teamUnresolved;
  const isTeamNoStats = activeTeam?.mode === "NO_STATS";
  const showTeamExtra = showInviteCounts && isTeamPublished;
  const teamColumnMode = isTeamPublished || isTeamNoStats;
  const teamFresh = activeTeam ? teamFreshness(activeTeam, freshNow) : null;
  useEffect(() => {
    if (activeTeam?.mode !== "PUBLISHED") return;
    const timer = window.setInterval(() => setFreshNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [activeTeam?.mode]);
  // 选列偏好：可切换的列一直留在偏好里（读到数据前不当成坏记录清掉，CP-85），没数据的不进列选择。
  const isRobotRow = (row: User360Profile) => row.robot === true;
  const robotAdminHref = (row: User360Profile) => {
    const code = textOf(row.userNo, "");
    return canOpenRobotAdmin && code ? `/users/robots/${encodeURIComponent(code)}` : null;
  };
  const showActionColumn = canOpenDetail || (canOpenRobotAdmin && rows.some((row) => isRobotRow(row) && !!robotAdminHref(row)));
  const generalGroup = showTeamExtra ? "资金与活跃" : undefined;
  const columns = useTeamTableColumns(COLUMNS_ID, [
    { key: "user", label: "用户", locked: "第一列不能关" },
    { key: "status", label: "状态 · 等级", locked: "状态和等级不能关" },
    ...(showInviter ? [{ key: "inviter", label: "邀请人", locked: "邀请人不能关" }] : []),
    // 「团队」列收进「显示更多列」，默认不显示（为 1440 放下专属客服的三段名字）。和其他团队列一样一直留在列定义里（CP-85），
    // 没有团队资格时只在列选择里拿掉；旧后端的「邀请人数」照旧固定显示。
    { key: "inviteCounts", label: teamColumnMode ? "团队" : "邀请人数", extra: true, group: showTeamExtra ? "团队" : undefined },
    { key: "teamAmount", label: "团队订单额", extra: true, group: "团队" },
    { key: "directTeam", label: "直接邀请付费人数和订单额", extra: true, group: "团队" },
    { key: "indirectTeam", label: "间接邀请付费人数和订单额", extra: true, group: "团队" },
    { key: "firstSevenTeam", label: "第 1–7 层人数和订单额", extra: true, group: "团队" },
    { key: "selfPayment", label: "本人付费订单额", extra: true, group: "团队" },
    ...teamGrowthColumns(applied.teamWindow, growthCapability, activeTeam),
    { key: "advisor", label: "专属客服", group: generalGroup },
    ...(canReadRisk ? [{ key: "risk", label: "风险", locked: "风险列不能关" }] : []),
    ...(showBalance ? [{ key: "balance", label: "可用余额", locked: "余额不能关" }] : []),
    ...(showFunds ? [{ key: "unfinished", label: "提现中", locked: "提现中不能关" }] : []),
    { key: "totals", label: "累计充值 / 提现", group: generalGroup },
    { key: "login", label: presenceSupported ? "在线 · 最近登录" : (showIp ? "最近登录 / IP" : "最近登录"), group: generalGroup },
    { key: "registered", label: "注册时间", extra: true, group: generalGroup },
    { key: "device", label: "设备", extra: true, group: generalGroup },
    ...(showActionColumn ? [{ key: "action", label: "操作", locked: "操作列不能关" }] : []),
  ]);
  const advisorData = advisorAccount && (shown ? rows.some(row => row.supportAdvisor !== undefined) : shape.advisor);
  // 新后端（B180）给了客服账号才在问号里说名字后面是什么；旧后端只有名字。
  const advisorAccounts = rows.some(row => row.supportAdvisor?.state === "BOUND" && row.supportAdvisor.agentAccount !== undefined);
  const teamAmountVisible = showTeamExtra && columns.isVisible("teamAmount");
  const directTeamVisible = showTeamExtra && columns.isVisible("directTeam");
  const indirectTeamVisible = showTeamExtra && columns.isVisible("indirectTeam");
  const firstSevenTeamVisible = showTeamExtra && columns.isVisible("firstSevenTeam");
  const selfPaymentVisible = showTeamExtra && columns.isVisible("selfPayment");
  const recentTeamAmountVisible = showTeamExtra && columns.isVisible("recentTeamAmount");
  const recentDirectAmountVisible = showTeamExtra && columns.isVisible("recentDirectAmount");
  const recentDirectPaidVisible = showTeamExtra && columns.isVisible("recentDirectPaidCount");
  // 按团队人数排，或按没显示的团队列排时，排序标记在「团队」列上，这一列就一直显示。
  const teamSortOnTeamColumn = isTeamPublished && (
    applied.teamSort === "TEAM_COUNT"
    || applied.teamSort === "TEAM_PAID_COUNT"
    || listTeamSort === "RECENT_TEAM_COUNT"
    || listTeamSort === "RECENT_TEAM_PAID_COUNT"
    || (applied.teamSort === "TEAM_AMOUNT_USDT" && !teamAmountVisible)
    || (applied.teamSort === "DIRECT_PAID_COUNT" && !directTeamVisible)
    || (listTeamSort === "RECENT_TEAM_AMOUNT_USDT" && !recentTeamAmountVisible)
  );
  const inviteCountsVisible = showInviteCounts && (!teamColumnMode || columns.isVisible("inviteCounts") || teamSortOnTeamColumn);
  const teamExtraCount = Number(teamAmountVisible) + Number(directTeamVisible) + Number(indirectTeamVisible)
    + Number(firstSevenTeamVisible) + Number(selfPaymentVisible)
    + Number(recentTeamAmountVisible) + Number(recentDirectAmountVisible) + Number(recentDirectPaidVisible);
  const activeTeamWindow: TeamWindow = applied.teamWindow ?? DEFAULT_TEAM_WINDOW;
  const activeWinLabel = teamWindowLabel(activeTeamWindow);
  const growthNote = growthCapability === "unsupported" ? TEAM_GROWTH_UNSUPPORTED_TABLE_NOTE
    : growthCapability === "failed" || shown?.records.some(row => row.teamStats?.growth === null) ? GROWTH_FAILED_REASON : undefined;
  const advisorVisible = advisorData && columns.isVisible("advisor");
  const totalsVisible = showFunds && columns.isVisible("totals");
  const loginVisible = columns.isVisible("login");
  const registeredVisible = columns.isVisible("registered");
  const deviceVisible = showDevice && columns.isVisible("device");
  // 回包没带的列不进列选择（选了也看不到）；偏好键照旧保留。
  const pickerColumns = {
    ...columns,
    isVisible: (key: string) => (key === "inviteCounts" && !teamColumnMode) || columns.isVisible(key),
    all: columns.all.map(column => column.key === "inviteCounts" && !teamColumnMode
      ? { ...column, extra: false, locked: "邀请人数不能关" } : column).filter(column =>
      (!EXTRA_TEAM_COLS.includes(column.key as (typeof EXTRA_TEAM_COLS)[number]) || showTeamExtra)
      && (column.key !== "inviteCounts" || showInviteCounts)
      && (column.key !== "advisor" || advisorData)
      && (column.key !== "totals" || showFunds)
      && (column.key !== "device" || showDevice)
    ),
  };
  const columnCount = 2 + Number(showInviter) + Number(inviteCountsVisible) + teamExtraCount + Number(advisorVisible) + (canReadRisk ? 1 : 0) + (showBalance ? 1 : 0) + (showFunds ? 1 : 0) + Number(totalsVisible)
    + Number(loginVisible) + Number(registeredVisible) + Number(deviceVisible) + (showActionColumn ? 1 : 0);
  // 用表头的名字，新手才对得上（DT-14）。
  const hidden = [
    !advisorAccount && "专属客服", !canReadRisk && "风险",
    ...(!showBalance ? ["可用余额", "提现中", "累计充值 / 提现"] : []),
    !canReadC1LoginIp(session?.role) && "最近登录 IP",
  ].filter(Boolean);
  // 列间隙均分：行、列变了重新量（层级表「通用写法」）。
  useEvenGaps("c1-users-table", [shown, columnCount, listError, listLoading, presenceSupported, applied.teamSort, applied.teamDirection]);
  const fundErrorRows = rows.filter(row => row.funds?.status === "ERROR").length;
  const sponsorAccess = sponsorAccessLost && sponsorAccessLost.adminId === adminId ? sponsorAccessLost.cause : undefined;
  const canChangeInviter = canProposeSponsorChange(session) && sponsorAccess !== "permission";
  const sponsorUnavailable = sponsorAccess === "unavailable";
  const knownTickets = knownSponsor.adminId === adminId ? knownSponsor.tickets : [];
  const syncSponsorTickets = () => {
    if (useAdminAuth.getState().session?.adminId === adminId) setKnownSponsor({ adminId, tickets: listKnownSponsorTickets(adminId) });
  };
  const lockFor = (subjectUserNo: string, newSponsorUserNo: string): SponsorLock | undefined => {
    const subject = knownTickets.find(ticket => ticket.lockedUserNos.includes(subjectUserNo));
    if (subject) return { role: "SUBJECT", lockedUserNo: subjectUserNo, operationId: subject.operationId };
    const sponsor = knownTickets.find(ticket => ticket.lockedUserNos.includes(newSponsorUserNo));
    if (sponsor) return { role: "NEW_SPONSOR", lockedUserNo: newSponsorUserNo, operationId: sponsor.operationId };
  };
  const loseSponsorAccess = (cause: "permission" | "unavailable") => {
    if (useAdminAuth.getState().session?.adminId !== adminId) return;
    setSponsorAccessLost({ adminId, cause });
    setInviterFor(null);
    if (cause === "permission") announcePermissionDenied();
  };
  /** 结案后「重新发起」：这位用户在当前列表里、账号还能改时才给，带上原来的查找方式，影响和理由重新核对。 */
  const restartFor = (record: (typeof sponsorPending)[number]["record"]) => {
    const row = rows.find(other => textOf(other.userNo, "") === record.subject.userNo);
    if (!row || isRobotRow(row) || !canChangeInviter || sponsorUnavailable) return undefined;
    return () => { setRestartFind(record.findInput ?? { by: "USER_NO", value: record.newSponsor.userNo, country: "" }); setInviterFor(row); };
  };
  const sponsorTerminal = (phase: SponsorBarPhase) => ["approved", "rejected", "withdrawn", "stale", "expired"].includes(phase);
  const patchSponsor = (key: string, patch: Partial<(typeof sponsorPending)[number]>) =>
    setSponsorPending(list => list.map(item => item.record.commandKey === key ? { ...item, ...patch } : item));
  const recoverSponsor = (item: (typeof sponsorPending)[number], retry: boolean) => {
    if (item.querying || item.retrying || retry && (!canChangeInviter || sponsorUnavailable)) return;
    const key = item.record.commandKey;
    patchSponsor(key, retry ? { retrying: true } : { querying: true });
    void (retry ? retrySponsorChange(item.record) : querySponsorProposal(item.record)).then(({ state, ticket, permissionDenied }) => {
      if (permissionDenied) loseSponsorAccess("permission");
      syncSponsorTickets();
      patchSponsor(key, {
        querying: false, retrying: false, phase: state, replayRejection: sponsorReplayRejection(item.record),
        ...(ticket ? { ticketId: ticket.id, staleReasons: ticket.sponsorChangeSnapshot?.staleReasons ?? undefined } : {}),
      });
    });
  };

  const riskValue = !overview ? "—" : overview.riskAuthorityAvailable && overview.highRisk !== null ? countText(overview.highRisk) : "暂无评分";
  const statFailed = overviewFailed && !overview;
  const auditHref = reach("/platform/audit", "platform_a2_read") ? "/platform/audit?domain=C" : null;
  const links = [
    reach("/users/actions", "user_c2_read") && <Link key="c2" className="rd-link" href="/users/actions">账户操作</Link>,
    reach("/users/assets", "user_c3_read") && <Link key="c3" className="rd-link" href="/users/assets">余额与资产调整</Link>,
    reach("/users/security", "user_c5_read") && <Link key="c5" className="rd-link" href="/users/security">安全与登录设备</Link>,
  ].filter(Boolean);
  const reasonError = reasonProblem(reason, reasonRule);
  // 导出内容（OP-116、B180）：新导出按这次的选择，原操作按当时存下的选择（旧记录没存，按脱敏重试）。
  const exportPhoneMasked = dialog?.mode === "pending" ? pending?.masked ?? true : exportOptions?.maskingSelectable === true ? exportMasked : true;
  // 权限范围的 15 / 9 列，专属客服另加 2 列，有花名列时加 3 列。
  // 原操作只看当时存下的客服列，不看现在的列表；升级前的旧记录没存（undefined），不承诺列数：
  // 重试带原号，后端生成过就取回那份文件，没生成过才按原筛选现在生成（OpsUserService.exportProfileExcel 的 idempotencyService.execute）。
  const exportAdvisorColumns = dialog?.mode === "pending" ? pendingExportAdvisorColumns : exportOptions?.advisorColumns;
  const exportAdvisorAliasColumn = exportAdvisorColumns && (dialog?.mode === "pending" ? pending?.advisorAliasColumn : exportOptions?.advisorAliasColumn) === true;
  const exportFile = !exportOptions && !exportAdvisorAliasColumn ? (fullExport ? "15 列脱敏 CSV，含风险分、设备数和余额" : "9 列脱敏 CSV")
    : exportAdvisorColumns === undefined ? "按原操作导出，生成过的取回当时那份文件"
    : `${(fullExport ? 15 : 9) + (exportAdvisorAliasColumn ? 3 : exportAdvisorColumns ? 2 : 0)} 列 CSV${fullExport ? "，含风险分、设备数和余额" : ""}`;
  const auditLink = auditHref ? <Link className="rd-link" href={auditHref}>操作记录与审批</Link> : "操作记录与审批";
  const readOnly = canExport || canChangeInviter ? undefined : `你只能查看；导出需要「${permName("user_c1_export")}」权限`;
  const segTabs: readonly Seg[] = canReadRisk ? ["all", "frozen", "highrisk"] : ["all", "frozen"];
  const onSegKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = nextTabValue(segTabs, applied.seg, event.key);
    if (next === null) return;
    event.preventDefault();
    changeSeg(next);
    segBandRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[segTabs.indexOf(next)]?.focus();
  };
  const userGroupCols = 2 + Number(showInviter) + Number(inviteCountsVisible) + teamExtraCount + Number(advisorVisible);
  const financeGroupCols = Number(canReadRisk) + Number(showBalance) + Number(showFunds) + Number(totalsVisible);
  const activityGroupCols = Number(loginVisible) + Number(registeredVisible) + Number(deviceVisible);
  const tableGroups: { key: string; label: string; cols: number }[] = [
    { key: "user", label: "用户与归属", cols: userGroupCols },
    ...(financeGroupCols > 0 ? [{ key: "finance", label: canReadRisk && (showBalance || showFunds || totalsVisible) ? "风险与资金" : canReadRisk ? "风险" : "资金", cols: financeGroupCols }] : []),
    ...(activityGroupCols > 0 ? [{ key: "activity", label: deviceVisible ? "活跃与设备" : registeredVisible ? "登录与注册" : presenceSupported ? "在线与登录" : "最近登录", cols: activityGroupCols }] : []),
  ];
  const tableExplain = (showFunds || hidden.length > 0) ? (
    <>
      {showFunds && (
        <>
          <p>提现中：钱已从余额扣出、还没到账也没退回的提现（状态未确认的单另写，不算进金额），点金额看资金明细。</p>
          <p>累计充值 / 提现：上为已入账充值，下为已到账提现本金，各带笔数；与「更多筛选」的累计充值算法不同。</p>
        </>
      )}
      {hidden.length > 0 && <p>{hidden.length > 1 ? "你的账号看不到这几列，已隐藏：" : "你的账号看不到这一列，已隐藏："}{hidden.join("、")}</p>}
    </>
  ) : undefined;
  const searchHint = phoneSearch ? SEARCH_EXPLAIN_PHONE : phoneAccess?.status === "ready" && !phoneAccess.full ? SEARCH_EXPLAIN_NO_FULL : SEARCH_EXPLAIN_CODE;

  return <>
    <PageHeader pageId="C1" align="summary" title="查找用户与查看资料" summary={<AutoGloss>{phoneSearch ? "按手机号、用户编码、昵称或邀请码找用户，点一行看完整资料。" : "按用户编码、昵称或邀请码找用户，点一行看完整资料。"}</AutoGloss>}
      guideExtra={!canExport ? <p>「技术信息」里的导出步骤不适用。{canOpenDetail ? "" : "你的账号也不能打开用户详情。"}</p> : canOpenDetail ? undefined : <p>你的账号不能打开用户详情。</p>}
      guideContent={getC1PageGuide({ funds: showFunds, sponsor: canChangeInviter && !sponsorUnavailable, phone: phoneSearch })}
      meta={canRead && <span className="rd-toolbar">
        {readAt && <span title="打开和点「刷新」时加载，不自动刷新。">{`${businessClock(readAt)} 加载（${businessZone().label}）`}</span>}
        <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={listLoading && !!shown} onClick={refresh}>刷新</Button>
      </span>}
      readOnly={readOnly}
      actions={canExport ? (<>
        {/* 按手机号查的结果不能导出：原因常显在按钮左边（OP-126），改草稿时也不收起，不和「条件未应用」挤一处。 */}
        {!pending && phoneExportBlocked && <span className="rd-toolbar-note" data-proof="c1-export-phone-blocked">{phoneExportBlocked}</span>}
        {/* 列表勾了「含机器人」时，导出仍只给真实用户：常显在按钮左边，不等打开导出框才知道（PRD §6.5、OP-116）。 */}
        {includeRobots && <span className="rd-toolbar-note">{ROBOT_EXPORT_NOTE}</span>}
        {!pending && exportBlocked === EXPORT_COUNT_FAILED && <span className="rd-toolbar-note">{EXPORT_COUNT_FAILED} <InlineRetry retrying={exportCountRetrying} onRetry={() => { setExportCountRetrying(true); setExportCountReload((value) => value + 1); }} /></span>}
        <Button ref={exportButton} icon={<Download size={14} aria-hidden />} disabledReason={pending ? undefined : exportBlocked} onClick={openExport}>
          {pending ? (retryBlocked ? "查看原导出" : "继续原导出") : "导出名单"}
        </Button>
      </>) : undefined} />

    {/* 要了完整手机号、文件仍是脱敏的（系统还不支持）：成功提示之后留一条，点「知道了」或再开导出时收起。不是失败（OP-81、ST-57）。 */}
    {maskingFallback && (
      <Notice tone="warn" title="这次导出的仍是脱敏名单" action={<Button size="sm" onClick={() => setMaskingFallback(false)}>知道了</Button>}>
        系统还不支持导出完整手机号。
      </Notice>
    )}
    {/* 权限拒绝关框后仍留原因（OP-81），点「知道了」或再开新导出时收起。 */}
    {exportDenialReason && (
      <Notice tone="danger" title="名单没有导出" action={<Button size="sm" onClick={() => setExportDenialReason("")}>知道了</Button>}>
        {exportDenialReason}
      </Notice>
    )}

    {(() => {
      // 导出和修改邀请人的待确认同时有两条以上时，收成一个面板：一行一条，通用的那句只说一次（visual-build-common「提示不能盖住正事」）。
      const grouped = (pending ? 1 : 0) + sponsorPending.length >= 2;
      const exportNext = !pending ? null : !canExport ? <><span className="rd-keep">你的账号现在不能导出名单，</span><span className="rd-keep">请到{auditLink}核对。</span></>
        : pendingExpired ? <><KeepText text="已超过 24 小时，不能再重试，" /><span className="rd-keep">请到{auditLink}核对。</span></>
          : retryBlocked ? <><KeepText text={retryBlockedByMasking || retryPhoneBlock ? `${retryBlocked}，` : "你的账号现在没有风险读权，不能按原操作重试，"} /><span className="rd-keep">请到{auditLink}核对。</span></>
            : <><span className="rd-keep">点右上角「继续原导出」按原操作重试，</span><span className="rd-keep">或到{auditLink}核对。</span></>;
      const exportTech = pending && <TechInfo commandKey={pending.commandKey} rows={[{ k: "操作者", v: pending.operator }, { k: "理由", v: pending.reason }]} />;
      const bars = sponsorPending.map(item => (
        <SponsorPendingBar key={item.record.commandKey} record={item.record} phase={item.phase} ticketId={item.ticketId} row={grouped}
          querying={item.querying} retrying={item.retrying} canRetry={canChangeInviter && !sponsorUnavailable}
          replayRejection={item.replayRejection} staleReasons={item.staleReasons}
          auditHref={sponsorAuditHref(auditHref, item.record.subject.userNo, item.ticketId, sponsorTerminal(item.phase) || item.record.ticketSeenTerminal)}
          onQuery={() => recoverSponsor(item, false)} onRetry={() => recoverSponsor(item, true)}
          onRelease={() => {
            if (releaseSponsorChange(item.record)) setSponsorPending(list => list.filter(other => other.record.commandKey !== item.record.commandKey));
          }}
          onRestart={restartFor(item.record)} />
      ));
      if (!grouped) return <>
        {pending && (
          <Notice tone="warn" title="导出用户名单 · 结果未知">
            {/* 按逗号、句号分段整段换行，不在「24 小 / 时」「原操 / 作」这种词中间断开；链接放进句子里只写一遍。 */}
            <KeepText text={`${businessStamp(pending.createdAt)}（${businessZone().label}）发起，可能已生成文件并记录导出，确认前不能发起新导出。`} />
            {exportNext}
            {exportTech}
          </Notice>
        )}
        {bars}
      </>;
      const rows = [
        ...(pending ? [<li key="export">
          <div className="c1-pend-row">
            <span className="c1-pend-what">导出用户名单</span>
            <StatusTag tone="warn">结果未知</StatusTag>
            <span className="c1-pend-text"><KeepText text={`${businessStamp(pending.createdAt)} 发起，可能已生成文件并记录导出。`} />{exportNext}</span>
            <span className="c1-pend-actions" />
          </div>
          {exportTech}
        </li>] : []),
        ...bars.map((bar, index) => <li key={sponsorPending[index].record.commandKey}>{bar}</li>),
      ];
      return (
        <Notice tone="warn" title={`${rows.length} 条操作待确认`}>
          <p>{`结果没查清的，对应用户不能再改邀请人${pending ? "，名单也不能再导出" : ""}；时间为${businessZone().label}。`}</p>
          <ul className="c1-pend-list">{rows.slice(0, 3)}</ul>
          {rows.length > 3 && <Fold inset title="其余待确认" summary={`${rows.length - 3} 条`}><ul className="c1-pend-list">{rows.slice(3)}</ul></Fold>}
        </Notice>
      );
    })()}

    {/* 没有用户资料读权：整页写缺什么、找谁开，不发列表和汇总请求，也不显示成「没有找到用户」（N03）。 */}
    {!canRead ? <BlockState state="denied" title="你的账号不能查找用户" detail="需要「查看用户资料」的权限，请管理员在「运营账号与权限」里开通。" /> : <>
    {/* 列表样板分组统计带（M-01）：去掉方形图标贴片，统计格即状态快捷筛选入口。 */}
    <section className="rd-panel c1-band-panel" aria-label="用户汇总">
      <div ref={segBandRef} className="c1-band" data-cols={canReadRisk ? "3" : "2"} role="tablist" aria-label="用户状态快捷筛选" onKeyDown={onSegKeyDown}>
        <div className="c1-gtab" data-tone="all" data-selected={applied.seg === "all" ? "" : undefined}>
          <button type="button" role="tab" className="c1-gtab-hit" aria-selected={applied.seg === "all"} tabIndex={applied.seg === "all" ? 0 : -1}
            aria-label="全部注册用户" onClick={() => changeSeg("all")} />
          <span className="c1-gtab-hd"><i className="c1-gdot c1-gdot-all" aria-hidden />注册用户</span>
          <span className="c1-gtab-v">
            <b data-zero={!overview || overview.totalUsers === 0 ? "" : undefined}>{overview ? countText(overview.totalUsers) : "—"}</b>
            {overview && <span>人</span>}
          </span>
          <span className="c1-gtab-s">
            {statFailed
              ? <>统计读取失败 <InlineRetry retrying={overviewLoading} onRetry={() => setOverviewReload((value) => value + 1)} /></>
              : includeRobots ? "不含机器人 · 点此看全部" : "全部注册账户，不随下方筛选变"}
          </span>
        </div>

        <div className="c1-gtab" data-tone="warn" data-selected={applied.seg === "frozen" ? "" : undefined}>
          <button type="button" role="tab" className="c1-gtab-hit" aria-selected={applied.seg === "frozen"} tabIndex={applied.seg === "frozen" ? 0 : -1}
            aria-label="筛选冻结、受限、封禁账户" onClick={() => changeSeg("frozen")} />
          <span className="c1-gtab-hd">
            <i className="c1-gdot c1-gdot-warn" aria-hidden />冻结账户
            <span className="c1-gtab-q">
              <Explain label="冻结账户的口径" content="统计只算状态是冻结的账户，不含受限和封禁；点此卡片可筛选冻结、受限、封禁账户。" side="top" align="start" />
            </span>
          </span>
          <span className="c1-gtab-v">
            <b data-zero={!overview || overview.frozen === 0 ? "" : undefined}>{overview ? countText(overview.frozen) : "—"}</b>
            {overview && <span>人</span>}
          </span>
          <span className="c1-gtab-s">仅计冻结 · 点此筛冻结、受限、封禁</span>
        </div>

        {canReadRisk && (
          <div className="c1-gtab" data-tone="danger" data-selected={applied.seg === "highrisk" ? "" : undefined}>
            <button type="button" role="tab" className="c1-gtab-hit" aria-selected={applied.seg === "highrisk"} tabIndex={applied.seg === "highrisk" ? 0 : -1}
              aria-label="筛选高风险用户" onClick={() => changeSeg("highrisk")} />
            <span className="c1-gtab-hd"><i className="c1-gdot c1-gdot-danger" aria-hidden />高风险用户</span>
            <span className="c1-gtab-v">
              <b data-words={riskValue === "暂无评分" ? "" : undefined} data-zero={riskValue === "—" || riskValue === "0" ? "" : undefined}>{riskValue}</b>
              {riskValue !== "—" && riskValue !== "暂无评分" && <span>人</span>}
            </span>
            <span className="c1-gtab-s">
              {overview?.riskAuthorityAvailable && overview.highRiskThreshold !== null
                ? `风险分 ≥ ${overview.highRiskThreshold} · 近 24 小时`
                : overview && !overview.riskAuthorityAvailable
                  ? "规则未生效或近 24 小时无评分"
                  : "近 24 小时达到高风险分数线"}
            </span>
          </div>
        )}
      </div>
    </section>

    {/* 全站当前在线存量条：物理分域于下方随筛选变化的列表（DESIGN-CORE 一.2）；后端未交付时不渲染。 */}
    <C1PresenceBar
      state={canRead ? presenceSummaryState : { status: "unsupported" }}
      refreshing={presenceReading || (listLoading && !!shown)}
      retrying={presenceReading}
      onRetry={() => setPresenceReload((value) => value + 1)}
    />

    {/* 整页资金都没加载出来（每行资金块都是 ERROR）：表格上方一条提示，格子里只写弱字（ST-34、ST-40，决定 11）。 */}
    {rows.length > 0 && fundErrorRows === rows.length && (
      <Notice tone="warn" title="资金加载失败" action={<Button size="sm" onClick={() => setListReload((value) => value + 1)}>重试</Button>}>
        可用余额、提现中和累计数据加载失败，其余资料照常。点「重试」重新加载这一页。
      </Notice>
    )}

    <Panel flush className="c1-list-panel" title="用户"
      sub={inviteCountsVisible && isTeamPublished ? (
        <>带<span className="tm-hint-u">下划线</span>的人数可点开名单，其余团队数和金额只显示 · 时间为{businessZone().label}{growthNote && ` · ${growthNote}`}</>
      ) : inviteCountsVisible && isTeamNoStats ? (
        <>新注册的在前 · 带<span className="tm-hint-u">下划线</span>的人数可点开名单 · 时间为{businessZone().label}</>
      ) : showTeamExtra ? (
        `${listTeamSort === "DEFAULT" ? "新注册的在前 · " : ""}${teamExtraCount > 0 && teamFresh?.text ? `${teamFresh.text} · ` : ""}时间为${businessZone().label}${growthNote ? ` · ${growthNote}` : ""}`
      ) : `新注册的在前 · 时间为${businessZone().label}`}
      explain={tableExplain}
      actions={(
        <>
          {showTeamExtra && growthEnabled && (
            <TeamWindowSwitch
              compact
              value={activeTeamWindow}
              disabled={listLoading}
              onChange={(next) => changeTeamSort(applied.teamSort, next)}
            />
          )}
          {showTeamExtra && (
            <TeamSortControls
              growthEnabled={growthEnabled}
              sort={listTeamSort}
              direction={applied.teamDirection}
              disabled={listLoading}
              label="用户列表团队排序"
              onSortChange={changeTeamSort}
              onDirectionToggle={toggleTeamDirection}
            />
          )}
          <ColumnPicker
            columns={pickerColumns}
            title={showTeamExtra ? "显示更多列" : undefined}
            sub={showTeamExtra ? "按账号记住你的选择，不影响导出。" : undefined}
            groupHints={showTeamExtra ? { 团队: "「团队」列的人数可点开名单，其余只显示" } : undefined}
            showLockedAsNote={showTeamExtra}
          />
        </>
      )}>
      {/* 筛选条放进表格面板，作为第 2 层浅色色阶舱（M-01）。 */}
      <FilterBar
        scope={<FilterField><Check label={activePresence ? <span title="选了在线状态时，结果不含机器人">含机器人</span> : "含机器人"} checked={applied.includeRobots} disabled={!!activePresence}
          title={activePresence ? "选了在线状态时，结果不含机器人" : undefined}
          onChange={(event) => setIncludeRobots(event.target.checked)} /></FilterField>}
        onSubmit={submitFilters}
        querying={listLoading}
        onClear={clearAll}
        canClear={hasConditions || draftChanged || draftKeyword !== ""}
        moreCount={chips.length}
        more={<>
          {presenceSupported && (
            <FilterField label={<span title="「离线」包括已登录但不在线、未登录和没有任何会话记录的用户；选择「全部在线状态」以外的项时，机器人不出现在结果里。">在线状态</span>}>
              <Select aria-label="在线状态" value={draftFilters.presence} onChange={(value) => editFilter("presence", value)}
                options={[{ value: "", label: "全部在线状态" }, ...Object.entries(PRESENCE_FILTERS).map(([value, label]) => ({ value, label }))]} />
            </FilterField>
          )}
          <FilterField label={<span title="L0–L5，只在后台用，用户在 App 里看不到。">用户分层</span>}>
            <Select aria-label="用户分层" value={draftFilters.tier} onChange={(value) => editFilter("tier", value)}
              options={[{ value: "", label: "全部用户分层" }, ...TIERS.map((tier) => ({ value: tier, label: tier }))]} />
          </FilterField>
          <FilterField label={<span title="现行团队等级是 V0–V8，V9–V12 只用来查历史用户。">团队等级</span>}>
            <Select aria-label="团队等级" value={draftFilters.vRank} onChange={(value) => editFilter("vRank", value)}
              options={[{ value: "", label: "全部团队等级" }, ...V_RANKS.map((rank) => ({ value: rank, label: rank }))]} />
          </FilterField>
          {canReadRisk && (
            <FilterField label={<span title="按最近 24 小时内的风险分分档。在这里改了再点「查询」，「高风险」快捷分段会取消。">风险等级</span>}>
              <Select aria-label="风险等级" value={applied.seg === "highrisk" && !riskTouched ? "HIGH" : draftFilters.riskBand} onChange={(value) => editFilter("riskBand", value)}
                options={[{ value: "", label: "全部风险等级" }, ...Object.entries(RISK_BANDS).map(([value, label]) => ({ value, label }))]} />
            </FilterField>
          )}
          <FilterField label="邀请码">
            <Input aria-label="邀请码" value={draftFilters.referralCode} onChange={(event) => editFilter("referralCode", event.target.value)} />
          </FilterField>
          <FilterField label={<span title="按确认、已入账、成功三种状态的充值单金额合计。">累计充值</span>}>
            <span className="rd-filter-range">
              <Input aria-label="累计充值下限" aria-invalid={invalid("depositMin")} type="number" min="0" step="any" inputMode="decimal" placeholder="下限" value={draftFilters.depositMin}
                onChange={(event) => editFilter("depositMin", event.target.value, event.target.validity.badInput)} />
              <span aria-hidden>–</span>
              <Input aria-label="累计充值上限" aria-invalid={invalid("depositMax")} type="number" min="0" step="any" inputMode="decimal" placeholder="上限" value={draftFilters.depositMax}
                onChange={(event) => editFilter("depositMax", event.target.value, event.target.validity.badInput)} />
            </span>
          </FilterField>
          <FilterField label={<span title="钱包可用余额。">USDT 余额</span>}>
            <span className="rd-filter-range">
              <Input aria-label="USDT 余额下限" aria-invalid={invalid("usdtMin")} type="number" min="0" step="any" inputMode="decimal" placeholder="下限" value={draftFilters.usdtMin}
                onChange={(event) => editFilter("usdtMin", event.target.value, event.target.validity.badInput)} />
              <span aria-hidden>–</span>
              <Input aria-label="USDT 余额上限" aria-invalid={invalid("usdtMax")} type="number" min="0" step="any" inputMode="decimal" placeholder="上限" value={draftFilters.usdtMax}
                onChange={(event) => editFilter("usdtMax", event.target.value, event.target.validity.badInput)} />
            </span>
          </FilterField>
          <FilterField label={<span title="钱包可用余额。">UVT 余额</span>}>
            <span className="rd-filter-range">
              <Input aria-label="UVT 余额下限" aria-invalid={invalid("nexMin")} type="number" min="0" step="any" inputMode="decimal" placeholder="下限" value={draftFilters.nexMin}
                onChange={(event) => editFilter("nexMin", event.target.value, event.target.validity.badInput)} />
              <span aria-hidden>–</span>
              <Input aria-label="UVT 余额上限" aria-invalid={invalid("nexMax")} type="number" min="0" step="any" inputMode="decimal" placeholder="上限" value={draftFilters.nexMax}
                onChange={(event) => editFilter("nexMax", event.target.value, event.target.validity.badInput)} />
            </span>
          </FilterField>
          <FilterField wide label={<span title="开始日期从当天 0 点算起，结束日期含当天。">注册日期（{businessZone().label}）</span>}>
            <span className="rd-filter-range">
              <Input aria-label="注册日期起" aria-invalid={invalid("joinedFrom")} type="date" value={draftFilters.joinedFrom}
                onChange={(event) => editFilter("joinedFrom", event.target.value, event.target.validity.badInput)} />
              <span aria-hidden>–</span>
              <Input aria-label="注册日期止" aria-invalid={invalid("joinedTo")} type="date" value={draftFilters.joinedTo}
                onChange={(event) => editFilter("joinedTo", event.target.value, event.target.validity.badInput)} />
            </span>
          </FilterField>
        </>}
        applied={includeRobots ? [...chips, { key: "includeRobots", label: "含机器人", onRemove: () => setIncludeRobots(false) }] : chips}
        result={draftChanged ? "条件未应用" : undefined}
        notice={(() => {
          const reason = customerNotice || (phoneAccess?.status === "failed" ? CUSTOMER_PHONE_ACCESS_UNREAD : "");
          const refused = problem && <span data-proof="c1-filter-refused">{problem.text}这次没有查询。{!listError && shown ? "下面仍是上次的结果。" : ""}</span>;
          // 被拒的原因就是能力没读到那句时只写一行，「重试」跟在这一行后面，同一句不出现两次。
          return problem && reason && problem.text === `${reason}。` ? withCustomerNotice(null, refused) : withCustomerNotice(refused, reason);
        })()}
      >
        <FilterField grow>
          <Input data-search aria-label="检索用户" title={searchHint} aria-invalid={problem?.keyword} placeholder={phoneSearch ? "手机号 / 用户编码 / 昵称 / 邀请码" : "用户编码 / 昵称 / 邀请码 / 脱敏手机号"} value={draftKeyword}
            onChange={(event) => setDraftKeyword(event.target.value)} />
        </FilterField>
      </FilterBar>

      {/* 权限收回、客户移出查看范围等团队读取异常提示条（V3：与统计延迟同款 Notice tone="warn"）。 */}
      {teamProblem && (
        <div className="c1-team-notice">
          <Notice tone="warn">
            <b>{teamProblem.lead}</b>{teamProblem.detail}
          </Notice>
        </div>
      )}

      {/* 团队统计新鲜度与换版提示条（置于筛选条和表格之间，与原型 delayed/failed/nostats/updated 对齐）。 */}
      {showInviteCounts && teamUpdatedNotice && (
        <div className="c1-team-notice">
          <Notice tone="ok">
            <b>统计已更新到 {teamUpdatedNotice.asOfText}。</b>按原来的筛选和排序回到第 1 页重读，没有把两份统计拼在一张表里。
          </Notice>
        </div>
      )}
      {showInviteCounts && teamFresh?.state === "delayed" && (
        <div className="c1-team-notice">
          <Notice tone="warn" action={<Button size="sm" icon={<RefreshCw size={13} aria-hidden />} loading={listLoading} onClick={rereadTeamList}>刷新</Button>}>
            <b>{teamFresh.text}。</b>团队人数、付费人数和订单额停在这一刻，刷新只重读，不会触发重算。
          </Notice>
        </div>
      )}
      {showInviteCounts && teamFresh?.state === "failed" && (
        <div className="c1-team-notice">
          <Notice tone="warn" action={<Button size="sm" icon={<RefreshCw size={13} aria-hidden />} loading={listLoading} onClick={rereadTeamList}>刷新</Button>}>
            <b>{teamFresh.text}。</b>最近一次团队统计没有算完，下一份算好后刷新就能看到。
          </Notice>
        </div>
      )}
      {showInviteCounts && teamFresh?.state === "unavailable" && (
        <div className="c1-team-notice">
          <Notice tone="warn" action={<Button size="sm" loading={listLoading} onClick={rereadTeamList}>重读</Button>}>
            <b>团队统计暂不可用。</b>首份团队统计还没算出来，现在只显示直接、间接人数，可点开名单；付费人数、订单额和团队排序等统计出来后才有。
          </Notice>
        </div>
      )}

      {/* C1 这张表列多：单元格用紧凑档（6/5），1440 不横滚（ST-03、ST-75）；字号按 ST-76 主次分档。 */}
      <Table id="c1-users-table" label="用户列表" aria-busy={listLoading} data-page-module-loading={!shown && (listLoading || overviewLoading) ? "" : undefined} data-page-refreshing={shown && overviewLoading ? "" : undefined} density="compact" className="c1-list">
        <thead>
          <tr className="c1-grp-row">
            {tableGroups.flatMap((group, index) => {
              if (index === 0) {
                const restSpan = (group.cols - 1) * 2;
                return [
                  <th key={`grp-${group.key}-pin`} data-g={group.key} data-sticky="start" scope="colgroup">{group.label}</th>,
                  ...(restSpan > 0 ? [<th key={`grp-${group.key}-rest`} colSpan={restSpan} data-g={group.key} data-g-cont="" aria-hidden />] : []),
                ];
              }
              return [
                <th key={`ggap-${group.key}`} className="c1-grp-gap" aria-hidden />,
                <th key={`grp-${group.key}`} colSpan={group.cols * 2 - 1} data-g={group.key} scope="colgroup">{group.label}</th>,
              ];
            })}
            {showActionColumn && <><th className="c1-grp-gap" aria-hidden /><th className="c1-grp-empty" data-sticky="end" aria-hidden /></>}
          </tr>
          <tr>{gapped("th", [
            <Th key="user" sticky="start" className="c1-col-user">用户</Th>,
            <Th key="status" className="c1-col-short">状态 · 等级</Th>,
            showInviter && (
              <Th key="inviter" className="c1-col-inviter" title={TEAM_INVITER_HEADER_TITLE}>
                {isTeamPublished || isTeamNoStats ? <TeamTh main="邀请人" sub="当前直接邀请人" /> : "邀请人"}
              </Th>
            ),
            inviteCountsVisible && (
              isTeamPublished ? (
                <Th
                  key="inviteCounts"
                  className="c1-col-invites"
                  title="直接邀请为第 1 层，间接邀请为第 2 层及以下全部；带下划线的人数可点开邀请名单，付费人数和金额只显示。"
                >
                  <TeamTh
                    main="团队"
                    sortMark={
                      teamSortOnTeamColumn && listTeamSort !== "DEFAULT" ? <TeamSortMark sort={listTeamSort} direction={applied.teamDirection} /> : undefined
                    }
                    sub={teamFresh?.state === "delayed" ? "统计延迟" : teamFresh?.state === "failed" ? "更新失败" : teamFresh?.text ?? "统计截至 —"}
                    subTone={teamFresh?.state === "delayed" || teamFresh?.state === "failed" ? "warn" : undefined}
                  />
                </Th>
              ) : isTeamNoStats ? (
                <Th key="inviteCounts" className="c1-col-invites" title={invitationCountsHeaderExplain(true)}>
                  <TeamTh main="团队" sub="团队统计暂不可用" subTone="warn" />
                </Th>
              ) : (
                <Th key="inviteCounts" align="right" className="c1-col-invites" title={invitationCountsHeaderExplain(true)}>邀请人数</Th>
              )
            ),
            teamAmountVisible && (
              <Th key="teamAmount" align="right" className="c1-col-num" title="团队累计有效付款订单额（USDT），只显示，不能点。">
                <TeamTh
                  align="right"
                  main="团队订单额"
                  sortMark={applied.teamSort === "TEAM_AMOUNT_USDT" ? <TeamSortMark sort="TEAM_AMOUNT_USDT" direction={applied.teamDirection} /> : undefined}
                  sub="累计 · USDT"
                />
              </Th>
            ),
            directTeamVisible && (
              <Th key="directTeam" align="right" className="c1-col-num" title="直接邀请（第 1 层）付费人数和累计订单额（USDT），只显示，不能点。">
                <TeamTh
                  align="right"
                  main="直接邀请"
                  sortMark={applied.teamSort === "DIRECT_PAID_COUNT" ? <TeamSortMark sort="DIRECT_PAID_COUNT" direction={applied.teamDirection} /> : undefined}
                  sub="付费人数 · 订单额 USDT"
                />
              </Th>
            ),
            indirectTeamVisible && (
              <Th key="indirectTeam" align="right" className="c1-col-num" title="间接邀请（第 2 层及以下）付费人数和累计订单额（USDT），只显示，不能点。">
                <TeamTh align="right" main="间接邀请" sub="付费人数 · 订单额 USDT" />
              </Th>
            ),
            firstSevenTeamVisible && (
              <Th key="firstSevenTeam" align="right" className="c1-col-num" title={TEAM_FIRST_SEVEN_HEADER_TITLE}>
                <TeamTh align="right" main="第 1–7 层" sub="人数 · 订单额 USDT" />
              </Th>
            ),
            selfPaymentVisible && (
              <Th key="selfPayment" align="right" className="c1-col-num" title="该用户本人的累计有效付款订单额（USDT）和单数，只显示，不能点。">
                <TeamTh align="right" main="本人付费" sub="累计 · USDT" />
              </Th>
            ),
            recentTeamAmountVisible && (
              <Th key="recentTeamAmount" align="right" className="c1-col-num" title={`团队成员${activeWinLabel}有效付款净订单额（USDT），只显示，不能点。`}>
                <TeamTh
                  align="right"
                  main={`${activeWinLabel} 新增订单额`}
                  sortMark={applied.teamSort === "RECENT_TEAM_AMOUNT_USDT" ? <TeamSortMark sort="RECENT_TEAM_AMOUNT_USDT" direction={applied.teamDirection} compact /> : undefined}
                  sub="全部层 · USDT"
                />
              </Th>
            ),
            recentDirectAmountVisible && (
              <Th key="recentDirectAmount" align="right" className="c1-col-num" title={`直接邀请（第 1 层）成员${activeWinLabel}有效付款净订单额（USDT），只显示，不能点。`}>
                <TeamTh align="right" main={`${activeWinLabel} 直接新增订单额`} sub="第 1 层 · USDT" />
              </Th>
            ),
            recentDirectPaidVisible && (
              <Th key="recentDirectPaidCount" align="right" className="c1-col-num" title={`直接邀请（第 1 层）成员${activeWinLabel}首次有效付款人数，只显示，不能点。`}>
                <TeamTh align="right" main={`${activeWinLabel} 直接新付费人数`} sub="第 1 层" />
              </Th>
            ),
            advisorVisible && <Th key="advisor" className="c1-col-advisor" title={advisorAccounts ? "现在负责这位用户的专属客服，名字后面是客服账号；下面一行是怎么分到的。" : "现在负责这位用户的专属客服，下面一行是怎么分到的。"}>专属客服</Th>,
            canReadRisk && <Th key="risk" className="c1-col-short" title="上面是风险档，下面是风险分，取最近 24 小时内的评分；没有评分写「—」。">风险</Th>,
            showBalance && <Th key="balance" align="right" className="c1-col-num" title={showFunds ? "钱包里现在能用的钱：上面 USDT，下面 UVT。" : "钱包里现在能用的钱：上面 USDT，下面 UVT。提现中和累计数据要等系统升级后才显示。"}>可用余额</Th>,
            showFunds && <Th key="unfinished" align="right" className="c1-col-num" title="钱已从余额扣出、还没到账也没退回的提现，下面是笔数。状态暂时无法确认的单另写，不算进金额。点金额看资金明细。"><span className="c1-th-two">提现中<span>（USDT）</span></span></Th>,
            totalsVisible && <Th key="totals" align="right" className="c1-col-num" title="上面是已入账的充值，下面是已到账的提现本金，各带笔数；状态未确认时写「—」。"><span className="c1-th-two">累计充值 / 提现<span>（USDT）</span></span></Th>,
            loginVisible && (
              <Th
                key="login"
                className="c1-col-login"
                data-presence={presenceSupported ? "" : undefined}
                title={presenceSupported
                  ? (showIp ? "第一行是当前登录设备和在线情况；第二行是最近一次登录的时间和 IP。" : "第一行是当前登录设备和在线情况；第二行是最近一次登录的时间。")
                  : (showIp ? "最近一次登录的时间和 IP。" : "最近一次登录的时间。")}
              >
                {presenceSupported ? "在线 · 最近登录" : (showIp ? "最近登录 / IP" : "最近登录")}
              </Th>
            ),
            registeredVisible && <Th key="registered" className="c1-col-short">注册时间</Th>,
            deviceVisible && <Th key="device" align="right" title="上面是设备总数，下面是活跃的台数。活跃算在线、忙碌、已激活、运行中的设备。">设备</Th>,
            showActionColumn && <Th key="action" sticky="end">操作</Th>,
          ])}</tr>
        </thead>
        <tbody inert={listLoading && !!shown} onClickCapture={(event) => {
          if (listLoading) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          // 昵称、编码、邀请人链接都直接走 Link，不经过整行的 openProfile。
          if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey &&
              event.target instanceof Element && event.target.closest('a[href^="/users/search/"]')) rememberListReturn();
        }}>
          {listError ? (
            <TableMessage columns={columnCount * 2 - 1} role="alert" title="用户列表加载失败">
              <span data-proof="c1-list-failed">不显示旧数据：{listError}</span> <Button size="sm" onClick={() => setListReload((value) => value + 1)}>重试</Button>
            </TableMessage>
          ) : !shown && listLoading ? (
            <TableLoading columns={columnCount * 2 - 1} rows={Math.min(pageSize, 10)} />
          ) : rows.length === 0 ? (
            <TableMessage columns={columnCount * 2 - 1} role="status">
              {teamProblem
                ? (hasConditions
                  ? <>当前条件下没有可查看的用户 <Button size="sm" onClick={clearAll}>清除筛选</Button></>
                  : "当前没有可查看的用户")
                : hasConditions
                  ? <>没有找到用户，换个关键词或筛选条件试试 <Button size="sm" onClick={clearAll}>清除筛选</Button></>
                  : "暂无注册用户"}
            </TableMessage>
          ) : rows.map((row, index) => {
            const userNo = textOf(row.userNo, "");
            const nickname = present(row.nickname) ? userNicknameText(String(row.nickname), row.phoneMasked) : "";
            const risk = riskOf(row.riskBand);
            const funds = row.funds;
            const inviter = row.inviter;
            const inviterHref = inviter?.state === "PRESENT" && inviter.userNo && canOpenDetail && inviter.navigable === true ? profileHref(inviter.userNo, listReturnTo) : undefined;
            const inviterBlocked = !canOpenDetail ? "你的账号不能打开用户详情" : inviter?.navigable === undefined ? "系统升级后才能点开" : INVITER_SCOPE_NOTE;
            const status = row.status?.toUpperCase();
            const deleted = status === "DELETED" || row.isDeleted === true || row.isDeleted === 1;
            const sponsorLocked = sponsorPending.some(item => !sponsorTerminal(item.phase)
              && (item.record.subject.userNo === userNo || item.record.newSponsor.userNo === userNo));
            const robotHref = isRobotRow(row) ? robotAdminHref(row) : null;
            const inviteCounts = isRobotRow(row) ? undefined
              : shown?.team.mode === "PUBLISHED" ? teamInvitationCounts(row.teamStats) : row.invitationCounts;
            return (
              <Tr key={userNo || textOf(row.id, String(index))} selected={(fundsUser !== null && fundsUser.userKey === userNo) || (inviteesView !== null && inviteesView.subject.targetId === userNo)}
                onOpen={canOpenDetail ? () => openProfile(row) : robotHref ? () => router.push(robotHref) : undefined}>
                {gapped("td", [
                <Td key="user" sticky="start" className="c1-col-user">
                  {/* 主档：对象（ST-76）。昵称 / 用户编码，悬停和聚焦看手机号，能打开详情时整格可点（customer-cell.tsx）。 */}
                  <RobotNamed robot={isRobotRow(row)}>
                    <CustomerCell row={{ nickname, userNo: userNo || undefined, ...(Object.hasOwn(row, "phoneFull") ? { phoneFull: row.phoneFull } : {}), ...(Object.hasOwn(row, "phoneMasked") ? { phoneMasked: row.phoneMasked } : {}) }}
                      href={canOpenDetail && userNo ? profileHref(userNo, listReturnTo) : robotHref ?? undefined} />
                  </RobotNamed>
                </Td>,
                <Td key="status"><StatusLevelCell status={row.status} level={`${textOf(row.userLevel)} · ${textOf(row.vRank)}`} /></Td>,
                showInviter && <Td key="inviter" className="c1-col-inviter"><InviterIconCell view={inviterView(row.inviter)} href={inviterHref} blockedNote={inviterBlocked}
                  unknownNote={inviter?.state === "UNKNOWN" && inviter.reason === "DANGLING_SPONSOR" ? "原记录里的邀请人已不存在。" : undefined} /></Td>,
                inviteCountsVisible && (
                  shown?.team.mode === "PUBLISHED" ? (
                    <Td key="inviteCounts" className="c1-col-invites">
                      <TeamListCell
                        row={row}
                        canReadList={canOpenDetail && Boolean(userNo)}
                        subjectName={nickname || userNo}
                        triggerKey={userNo || undefined}
                        activeSort={listTeamSort}
                        teamWindow={activeTeamWindow}
                        showGrowth={growthEnabled}
                        onOpen={userNo ? (relation, trigger) => {
                          setTeamProblem(null);
                          inviteesTrigger.current = trigger;
                          setFundsUser(null);
                          setInviteesView({
                            relation,
                            subject: {
                              targetId: userNo,
                              team: shown.team,
                              name: nickname,
                              userNo,
                              directCount: inviteCounts?.status === "AVAILABLE" ? inviteCounts.direct : null,
                              indirectCount: inviteCounts?.status === "AVAILABLE" ? inviteCounts.indirect : null,
                            },
                          });
                        } : undefined}
                        onOpenRecent={userNo ? (target, count, trigger) => {
                          const next = recentMembersView(target, count, activeTeamWindow, growthEnabled && canOpenDetail && Boolean(userNo));
                          if (!next) return;
                          setTeamProblem(null);
                          inviteesTrigger.current = trigger;
                          setFundsUser(null);
                          setInviteesView({
                            relation: next.relation,
                            initialViewState: next,
                            subject: {
                              targetId: userNo,
                              team: shown.team,
                              name: nickname,
                              userNo,
                              directCount: inviteCounts?.status === "AVAILABLE" ? inviteCounts.direct : null,
                              indirectCount: inviteCounts?.status === "AVAILABLE" ? inviteCounts.indirect : null,
                            },
                          });
                        } : undefined}
                      />
                    </Td>
                  ) : shown?.team.mode === "NO_STATS" ? (
                    <Td key="inviteCounts" className="c1-col-invites">
                      <TeamNoStatsCell
                        view={invitationCountsView(inviteCounts)}
                        subjectName={nickname || userNo}
                        triggerKey={userNo || undefined}
                        onOpen={userNo ? (relation, trigger) => {
                          setTeamProblem(null);
                          inviteesTrigger.current = trigger;
                          setFundsUser(null);
                          setInviteesView({
                            relation,
                            subject: {
                              targetId: userNo,
                              team: shown.team,
                              name: nickname,
                              userNo,
                              directCount: inviteCounts?.status === "AVAILABLE" ? inviteCounts.direct : null,
                              indirectCount: inviteCounts?.status === "AVAILABLE" ? inviteCounts.indirect : null,
                            },
                          });
                        } : undefined}
                      />
                    </Td>
                  ) : (
                    <Td key="inviteCounts" align="right" className="c1-col-invites">
                      <InvitationCountsCell
                        view={invitationCountsView(inviteCounts)}
                        subjectName={nickname || userNo}
                        triggerKey={userNo || undefined}
                        onOpen={userNo ? (relation, trigger) => {
                          setTeamProblem(null);
                          inviteesTrigger.current = trigger;
                          setFundsUser(null);
                          setInviteesView({
                            relation,
                            subject: {
                              targetId: userNo,
                              team: shown?.team,
                              name: nickname,
                              userNo,
                              directCount: inviteCounts?.status === "AVAILABLE" ? inviteCounts.direct : null,
                              indirectCount: inviteCounts?.status === "AVAILABLE" ? inviteCounts.indirect : null,
                            },
                          });
                        } : undefined}
                      />
                    </Td>
                  )
                ),
                teamAmountVisible && (
                  <Td key="teamAmount" align="right" className="c1-col-num">
                    <TeamAmountListCell row={row} lead={applied.teamSort === "TEAM_AMOUNT_USDT"} />
                  </Td>
                ),
                directTeamVisible && (
                  <Td key="directTeam" align="right" className="c1-col-num">
                    <TeamPaidGroupListCell row={row} group="direct" leadPaid={applied.teamSort === "DIRECT_PAID_COUNT"} />
                  </Td>
                ),
                indirectTeamVisible && (
                  <Td key="indirectTeam" align="right" className="c1-col-num">
                    <TeamPaidGroupListCell row={row} group="indirect" />
                  </Td>
                ),
                firstSevenTeamVisible && (
                  <Td key="firstSevenTeam" align="right" className="c1-col-num">
                    <TeamFirstSevenListCell row={row} />
                  </Td>
                ),
                selfPaymentVisible && (
                  <Td key="selfPayment" align="right" className="c1-col-num">
                    <TeamSelfPaymentListCell row={row} />
                  </Td>
                ),
                recentTeamAmountVisible && (
                  <Td key="recentTeamAmount" align="right" className="c1-col-num">
                    <TeamRecentAmountListCell row={row} group="total" teamWindow={activeTeamWindow} lead={applied.teamSort === "RECENT_TEAM_AMOUNT_USDT"} />
                  </Td>
                ),
                recentDirectAmountVisible && (
                  <Td key="recentDirectAmount" align="right" className="c1-col-num">
                    <TeamRecentAmountListCell row={row} group="direct" teamWindow={activeTeamWindow} />
                  </Td>
                ),
                recentDirectPaidVisible && (
                  <Td key="recentDirectPaidCount" align="right" className="c1-col-num">
                    <TeamRecentDirectPaidListCell row={row} teamWindow={activeTeamWindow} />
                  </Td>
                ),
                advisorVisible && <Td key="advisor" className="c1-col-advisor">{row.supportAdvisor ? <AdvisorShortCell advisor={row.supportAdvisor} /> : <span className="rd-weak">—</span>}</Td>,
                canReadRisk && (
                  <Td key="risk">
                    {/* 机器人不进风控（PRD §6.5）：风险列写「—」，不显示档位和分数（TX-31）。 */}
                    {!isRobotRow(row) && (risk || present(row.riskScore))
                      ? <Cell main={risk ? <span className={risk.tone === "ok" || risk.tone === "neutral" ? "c1-risk-calm" : undefined}><StatusTag tone={risk.tone} icon={risk.icon}>{risk.label}</StatusTag></span> : "—"} sub={present(row.riskScore) ? `${row.riskScore} 分` : undefined} />
                      : <span className="rd-weak">—</span>}
                  </Td>
                ),
                showBalance && <Td key="balance" align="right"><BalanceCell funds={funds} alone={fundErrorRows < rows.length} legacy={funds ? undefined : { usdt: rawAmount(row.walletUsdt), uvt: rawAmount(row.walletNex) }} /></Td>,
                showFunds && <Td key="unfinished" align="right"><UnfinishedCell funds={funds} name={nickname || userNo}
                  onOpen={() => { setInviteesView(null); setFundsUser({ userKey: userNo, name: nickname, userNo }); }} /></Td>,
                totalsVisible && <Td key="totals" align="right"><TotalsCell funds={funds} /></Td>,
                loginVisible && (
                  <Td key="login" className="c1-col-login" data-presence={presenceSupported ? "" : undefined}>
                    <LoginCell
                      at={row.lastLoginAt}
                      ip={row.lastLoginIp}
                      showIp={showIp}
                      presenceSupported={presenceSupported}
                      presence={presenceSupported ? userPresenceLine(row, readAt ?? Date.now()) : undefined}
                    />
                  </Td>
                ),
                registeredVisible && <Td key="registered" className="c1-aux"><ListTime value={row.registeredAt} /></Td>,
                deviceVisible && <Td key="device" align="right"><Cell num main={textOf(row.deviceCount)} sub={present(row.activeDeviceCount) ? `活跃 ${row.activeDeviceCount}` : undefined} /></Td>,
                showActionColumn && (
                  // 表格显示「团队」列或「专属客服」列时较挤（1440 放不下），按用户要求把「查看资料」收进「⋯」；两列都不显示时「查看资料」照规范写在行尾，「⋯」只在有「修改邀请人」时出现（ST-06、OP-05、CP-31）。没有 C1 详情读权但有 C7 读权的机器人行仍保留去机器人管理入口（PRD §6.5）。
                  <Td key="action" sticky="end" data-fit="">
                    {canOpenDetail ? (() => {
                      const inviterAction = canChangeInviter ? [{
                        key: "inviter", label: "修改邀请人",
                        disabledReason: isRobotRow(row) ? ROBOT_WRITE_BLOCKED
                          : deleted ? "这位用户已删除或已注销，不能修改邀请人。"
                          : status === "DISABLED" ? "已注销的用户不能修改邀请人"
                            : sponsorUnavailable ? "暂不可用"
                              : lockFor(userNo, "") ? "这位用户已有待审批的修改邀请人申请"
                                : sponsorLocked ? "先查清上一次修改邀请人的结果" : undefined,
                        onSelect: () => { if (isRobotRow(row)) return; setRestartFind(undefined); setInviterFor(row); },
                      }] : [];
                      return (
                        <span className="c1-ops">
                          {inviteCountsVisible || advisorVisible ? (
                            <MoreMenu
                              label={`更多操作 ${userNo || "未生成"}`}
                              items={[
                                { key: "profile", label: "查看资料", onSelect: () => openProfile(row) },
                                ...inviterAction,
                              ]}
                            />
                          ) : (
                            <>
                              <Button size="sm" aria-label={`查看用户详情 ${userNo || "未生成"}`} onClick={() => openProfile(row)}>查看资料</Button>
                              {inviterAction.length > 0 && <MoreMenu label={`更多操作 ${userNo || "未生成"}`} items={inviterAction} />}
                            </>
                          )}
                        </span>
                      );
                    })() : robotHref ? (
                      <span className="c1-ops"><RobotAdminLink href={robotHref} /></span>
                    ) : <span className="rd-weak">—</span>}
                  </Td>
                ),
                ])}
              </Tr>
            );
          })}
        </tbody>
      </Table>
      {/* 服务端分页：总数只在这里写一次（DP-61），换条件时暂留上一次的总数（ST-32）。 */}
      {!listError && list && list.data.total > 0 && (
        <Pager label="用户列表" total={list.data.total} page={page} pageSize={pageSize} sizes={PAGE_SIZES} loading={listLoading}
          onPage={next => { forgetDrawerSource(); setPage(next); }} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
      )}
    </Panel>
    <C1FundsDrawer user={fundsUser} onClose={() => setFundsUser(null)}
      onOpenDetail={canOpenDetail && fundsUser ? () => openProfile(fundsUser) : undefined} />
    <InviteesDrawer
      open={showInviteCounts && inviteesView !== null}
      subject={showInviteCounts ? inviteesView?.subject ?? null : null}
      initialRelation={inviteesView?.relation ?? "DIRECT"}
      scope="c1"
      canOpenUserDetail={canOpenDetail}
      returnTo={listReturnTo}
      teamUpdatedNotice={inviteesView?.resume ? teamUpdatedNotice : null}
      scopedReader={scoped}
      initialViewState={inviteesView?.resume?.view ?? inviteesView?.initialViewState}
      initialFocus={inviteesView?.resume?.focus}
      focusAnalysis={inviteesView?.resume?.analysisEntry}
      onOpenAnalysis={blockedRoot ? undefined : tripId => {
        const resume = currentTeam();
        if (resume) rememberListReturn({ ...resume, analysisEntry: true }, tripId);
      }}
      onViewStateChange={view => { memberView.current = view; }}
      onProfileNavigate={(member, column) => {
        const resume = currentTeam();
        if (resume) rememberListReturn({ ...resume, focus: { member, column } });
      }}
      onTeamReadFailure={handleTeamFailure}
      returnFocus={() => {
        if (inviteesTrigger.current?.isConnected) return inviteesTrigger.current;
        return inviteesView ? teamTriggerElement(inviteesView) : null;
      }}
      onClose={closeMembers}
    />

    {links.length > 0 && (
      <nav className="rd-links" aria-label="相关页面">
        <span>相关页面</span>
        {links}
      </nav>
    )}
    </>}

    {dialog?.mode === "release" ? (
      // 解除在同一个框里换内容（PG-38）：「返回」回到原操作，× 关掉整个框。
      <Modal title="解除原操作记录" icon={ShieldCheck} dirty={releaseCheck.verified} onClose={closeDialog} footer={<>
        <Button autoFocus onClick={backToPending}>返回</Button>
        <Button variant="primary" disabledReason={releaseCheck.reason} onClick={releasePending}>确认解除</Button>
      </>}>
        <ReleaseBody label="导出用户名单" explain="先到操作记录与审批核对这次导出有没有记下。">{releaseCheck.check}</ReleaseBody>
      </Modal>
    ) : dialog && (
      <Modal title="导出用户名单" icon={Download} sub={<StatusTag tone="progress" filled>立即生效</StatusTag>} busy={exporting}
        dirty={dialog.mode === "new" && reason.trim() !== ""} onClose={closeDialog}
        returnFocus={() => {
          if (!returnFocusAfterDenial.current) return null;
          const button = exportButton.current;
          // 列表重读时禁用原因会重建按钮。用现有可聚焦的列表区域承接，读完再次重画也不丢焦点（OP-46）。
          return button && button.getAttribute("aria-disabled") !== "true" ? button
            : document.getElementById("c1-users-table")?.closest<HTMLElement>(".rd-table-scroll") ?? null;
        }}
        footer={dialog.mode === "new" ? (
          <Decision
            others={<Button disabled={exporting} onClick={closeDialog}>取消</Button>}
            primary={<Button variant="primary" loading={exporting} loadingText="生成中…" disabledReason={newExportPhoneBlock ?? reasonError}
              onBlockedClick={() => setReasonTouched(true)} onClick={() => void runNewExport()}>确认并导出</Button>} />
        ) : (
          <Decision
            explain={<><p>按原操作重试：{RETRY_EXPLAIN}</p><p>原操作有结果前不能发起新导出。重试被明确拒绝后，核实原操作的结果，可以解除原操作记录。</p></>}
            others={<>
              <Button disabled={exporting} onClick={closeDialog}>稍后处理</Button>
              {retryRejected && <Button ref={releaseButton} disabled={exporting} onClick={() => setDialog({ mode: "release" })}>核实后解除</Button>}
            </>}
            primary={<Button variant="primary" loading={exporting} loadingText="生成中…" disabledReason={retryBlocked}
              onClick={() => void retryExport()}>按原操作重试</Button>} />
        )}>
        <div className="rd-stack">
          {dialogNotice && !retryBlockedByMasking ? <Notice tone={dialogNotice.tone} title={dialogNotice.title}><KeepText text={dialogNotice.text} /></Notice>
            // 不能重试的原因写在框里，不只藏在灰按钮的悬停里（建议 3）。
            : dialog.mode === "pending" && retryBlocked && <Notice tone="warn" title={retryBlockedByMasking && (listLoading || listError) ? "暂时不能重试" : "不能再重试"}><KeepText text={`${retryBlocked}。`} /></Notice>}
          <Facts>
            {dialog.mode === "new" && dialog.total > EXPORT_MAX_ROWS ? <>
              {/* 最大的数写这次实际导出多少（VS-102），符合条件的人数放下一行。 */}
              <Fact k="导出人数" lead unit="人">{countText(EXPORT_MAX_ROWS)}</Fact>
              <Fact k="符合条件">{countText(dialog.total)} 人</Fact>
              <Fact k="导出上限" tone="warn">超过上限，只导出最新注册的，其余请缩小范围</Fact>
            </> : dialog.mode === "new" ? <>
              <Fact k="名单人数" lead unit="人">{countText(dialog.total)}</Fact>
              {/* 每次导出都写人数上限（TX-18），不只在超出时写。 */}
              <Fact k="导出上限">最多 {countText(EXPORT_MAX_ROWS)} 人，超过只导出最新注册的</Fact>
            </> : pending && <>
              <Fact k="发起时间">{businessStamp(pending.createdAt)}（{businessZone().label}）</Fact>
              <Fact k="导出上限">最多 {countText(EXPORT_MAX_ROWS)} 人</Fact>
            </>}
            {(() => {
              const query = dialog.mode === "new" ? dialog.query : pending?.query ?? {};
              return (
                <>
                  <Fact k={dialog.mode === "new" ? "本次导出筛选" : "原操作筛选"}>
                    {[...exportScopeLines(query, !!(dialog.mode === "new" ? newExportPhoneBlock : retryPhoneBlock)),
                      // 列表勾了「含机器人」，文件仍只有真实用户（PRD §6.5、OP-116）。
                      ...(dialog.mode === "new" && includeRobots ? ["不含机器人"] : [])].map((line, index) => <Fragment key={line}>{index > 0 && <br />}{line}</Fragment>)}
                  </Fact>
                  {query.presence && (
                    <Fact k="生成时机" tone="warn">按提交时的在线状态生成，人数可能和这里不同</Fact>
                  )}
                </>
              );
            })()}
            {/* 原操作的理由只读，写成事实行，不放一个看着能填的框（VS-104）。 */}
            {dialog.mode === "pending" && pending && <Fact k="操作理由">{pending.reason}</Fact>}
            {/* 两件事各一行，520 宽的框里一句话折行会剩下「出过。」这类孤字。 */}
            <Fact k="导出内容">
              {exportFile}
              {exportAdvisorColumns && <><br />{exportAdvisorAliasColumn ? "专属客服昵称、花名和账号各一列" : "专属客服昵称和账号各一列"}</>}
              <br />{exportPhoneMasked ? "手机号只显示脱敏号" : "手机号是完整号码"}
            </Fact>
            <Fact k="去向">浏览器直接下载</Fact>
            <Fact k="记录">名单生成时记入操作记录。<br />浏览器没存下文件也算导出过。</Fact>
          </Facts>
          {/* 只有超管能选（exportOptions.maskingSelectable，B180），每次打开新导出默认「完整号码」，可改选「脱敏」；不能选的角色和旧后端不出这一组、一律脱敏（CP-59 单选，fieldset + legend）。 */}
          {dialog.mode === "new" && exportOptions?.maskingSelectable === true && (
            <fieldset className="rd-check-group c1-export-phone">
              <legend>手机号</legend>
              <div className="rd-check-grid">
                <div className="rd-check-item">
                  <input type="radio" className="rd-check" id="c1-export-masked" name="c1-export-phone" checked={exportMasked} disabled={exporting} onChange={() => setExportMasked(true)} />
                  <label htmlFor="c1-export-masked">脱敏</label>
                </div>
                <div className="rd-check-item">
                  <input type="radio" className="rd-check" id="c1-export-full" name="c1-export-phone" checked={!exportMasked} disabled={exporting}
                    aria-describedby={exportMasked ? undefined : "c1-export-full-note"} onChange={() => setExportMasked(false)} />
                  <label htmlFor="c1-export-full">完整号码</label>
                </div>
              </div>
              {/* 选了完整号码的后果，跟在这一组下面，橙黄带图标（VS-103、VS-107）；「完整号码」已写在事实和选项里，这里只写要注意什么。 */}
              {!exportMasked && <p id="c1-export-full-note" className="c1-export-warn"><TriangleAlert size={14} aria-hidden />文件含用户隐私，注意保管，不要外传。</p>}
            </fieldset>
          )}
          {dialog.mode === "new" && (
            <Field label="操作理由" required hint={reasonRule.ready || reasonRule.error ? `至少 ${reasonRule.min} 字` : "正在加载，稍候即可提交。"} error={reasonRejected || reasonRule.error || (reasonTouched ? reasonError : undefined)}>
              {(control) => (
                <Textarea {...control} aria-label="导出用户名单理由" placeholder="写清导出用途和接收人" rows={3}
                  value={reason} disabled={exporting} count={`${visibleReasonLength(reason)}/${reasonRule.max}`} onBlur={() => setReasonTouched(true)}
                  onChange={(event) => { setReason(event.target.value); setReasonRejected(""); }} />
              )}
            </Field>
          )}
        </div>
      </Modal>
    )}
    {inviterFor && !isRobotRow(inviterFor) && canChangeInviter && !sponsorUnavailable && (
      <SponsorChangeModal subject={{ userKey: textOf(inviterFor.userNo, ""), userNo: textOf(inviterFor.userNo, ""),
        nickname: present(inviterFor.nickname) ? userNicknameText(String(inviterFor.nickname), inviterFor.phoneMasked) : textOf(inviterFor.userNo, ""),
        phoneFull: inviterFor.phoneFull, phoneMasked: inviterFor.phoneMasked,
        status: inviterFor.status, vRank: textOf(inviterFor.vRank), inviter: inviterView(inviterFor.inviter) }}
        auditHref={auditHref} onClose={() => setInviterFor(null)} onAccessLost={loseSponsorAccess} initialFind={restartFind}
        onBlocked={() => { syncSponsorTickets(); void refreshKnownSponsorTickets(adminId).then(syncSponsorTickets); }}
        lockFor={lockFor} submit={(preview, text, findInput) => submitSponsorChange(preview, text, findInput, adminId)}
        onDone={(outcome) => {
          if (useAdminAuth.getState().session?.adminId !== adminId) return;
          setInviterFor(null);
          syncSponsorTickets();
          if (outcome.kind === "ok") ctx.toast(`已提交，等待审批后执行 · 审批单 ${outcome.ticketId.replace(/-/g, "\u2060-\u2060")}。批准后团队等级会稍后更新。`, "success");
          else setSponsorPending((list) => [...list, { record: outcome.record, phase: "unknown", ticketId: outcome.record.ticketSeen, querying: false, retrying: false }]);
        }} />
    )}
  </>;
}

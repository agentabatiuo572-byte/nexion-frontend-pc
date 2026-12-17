"use client";

/**
 * 用户详情（PG-50，详情页样板）。/users/search/{用户编码} 和客服的 /service/customers/{id} 共用这一页，
 * 读取范围分开：客服走 support-workbench，隐藏处理入口和写动作，支付安全解除是唯一例外（W05）。
 * 页面只消费后端聚合的 360 画像和操作接口，缺的区块不显示，权限裁剪不靠前端补造（C1-P10）。
 */
import { GIFT_CODE_TRIAL, GIFT_CODE_TRIAL_NAME, GIFT_CODE_TRIAL_REASON, isGiftCodeTrial } from "@/lib/admin/device-source";
import { permName } from "@/lib/admin/rbac-labels";
import { PageTabDetailRead } from "@/app/components/shell/use-page-tabs";
import { tabPath } from "@/lib/nav/page-tab-record";
import { Fragment, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, ChevronRight, Cpu, FileClock, Gift, Lock, Network, RefreshCcw, RefreshCw, ShieldAlert, ShieldCheck, Snowflake, User, UserCog, Wallet, type LucideIcon } from "lucide-react";
import {
  fetchTeamProfile,
  readC1LedgerSummary,
  fetchUserPaymentMethods,
  executeUserDeviceTradein,
  notifyUserPaymentMethodRebind,
  resetUserNickname,
  unbindUserPaymentMethod,
  UsersOutcomeUnknownError,
  UsersRequestError,
  type JsonRecord,
  type UserPaymentMethod,
  type UserPaymentMethodPage,
  type User360AuditRow,
  type User360Profile,
  type User360Section,
  type User360Summary,
} from "@/lib/admin/user360-client";
import { withDetailTeam, type TeamProfile } from "@/lib/admin/user360-team";
import { teamReadFailure } from "@/lib/admin/team-members-client";
import { inviteesDenial } from "@/lib/admin/invitees-client";
import { createTeamVisit } from "./detail-team-visit";
import { teamTabType } from "@/lib/nav/team-analysis";
import { supportHomeReturnHref } from "@/lib/nav/support-home";
import { useCanSeeHome } from "@/app/components/shell/console-menu";
import { returnFromProfile } from "./team/analysis-visit";
import { detailSection, useDetailTeam } from "./use-detail-team";
import { useDetailLedger } from "./use-detail-ledger";
import { DetailTeamSection } from "./detail-team-section";
import { withdrawalRecordLabel } from "@/lib/admin/withdrawal-status";
import { OperationConfirmModal, type OperatorBriefKind } from "@/app/components/domain-views/design-kit";
import { CustomerPhone } from "@/app/components/domain-views/customer-cell";
import { formatUniformAmount } from "@/app/components/domain-views/c-tabs/c1-user-cells";
import { nextTabValue } from "@/app/components/kit/tab-group-keyboard";
import { ListTime, KeepText,
  BlockState, Button, Cell, Change, Check, Conclusion, Decision, Drawer, Explain, Fact, Facts, Fold, IconTile, InlineRetry, IrreversibleTag, Notice, PageHeader, Pager,
  RdPage, ReleaseModal, Segments, StatusTag, Table, Td, Th, Timeline, Tr, useTabIds, type StateTone, type TimelineEntry,
} from "@/app/components/rd";
import { useReach } from "@/lib/nav/use-reach";
import { formatD4Subtype } from "@/lib/admin/d4-ledger-display";
import { businessClock, businessZone, formatBusinessTimeCompact, formatBusinessTimeFull, parseBusinessTime, businessStamp } from "@/lib/admin/business-time";
import { platformSessionDeviceText, userNicknameText, nexGridBrandText, operatorNicknameText, datacenterNameText } from "@/lib/admin/brand-copy";
import { fmtNum, amountDisplay } from "@/lib/format";
import { toast } from "@/lib/store/ui";
import { createPendingMutationStore, hasPersistedPendingCommandOwner, type PendingMutationExtra, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { queryUserDetailCommand, userDetailCommandOrigin, userDetailCommandRoute } from "@/lib/admin/user-detail-command-query";
import { isOriginalCommandOrigin } from "@/lib/admin/original-command-query";
import type { FundCommandEvidence, FundCommandOrigin, FundInvestigationOutcome } from "@/lib/admin/fund-command-investigation";
import { canInvestigateECommand } from "@/lib/admin/e-command-investigation";
import { FAILED_EXPIRED_LINE, FundClosureModal, PROCESSING_LINE, UNKNOWN_LINE, closureKnown } from "@/app/components/domain-views/fund-command-check";
import { currentGrowthCapability, readGrowthCapability, useCapabilities } from "@/lib/admin/support-home-capabilities";
import { roleLabel, userTeamQualification, type AdminRole } from "@/lib/nav/console-nav";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { ADMIN_ERROR_MESSAGES, displayAdminError, displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { SupportClientError, supportCustomerNotFound } from "@/lib/admin/m-support-client";
import { supportEnhancements } from "@/lib/admin/m-support-enhancements";
import { canReadC1Funds, canReadC1LoginIp, fetchC1FundSummary, isUsersRouteAbsent, usersErrorStatus } from "@/lib/admin/user360-client";
import { fundReasonText, type SupportFundCurrencySummary, type SupportFundSummary } from "@/lib/admin/support-funds";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import { currentAdminOperator } from "@/lib/admin/current-operator";
import { AUDIT_ACTION_NAMES } from "@/lib/admin/audit-action-names";
import { paymentSecurityPorts } from "@/lib/admin/payment-password-client";
import {
  formatC1DeviceStatus,
  formatC1DeviceTier,
  formatC1NotificationType,
  formatC1PushStatus,
  formatC1ReadFlag,
  formatC1RuntimeStatus,
  formatC1SessionStatus,
  riskBandFromScore,
  riskBandTone,
} from "@/lib/admin/c1-detail-display";
import { NotificationTimeEvidenceDrawer, pendingCorrections, type PendingCorrection } from "./notification-time-evidence";
import {
  AcquisitionBlock,
  LoginDevicesBlock,
  OnlineSessionCountValue,
  SessionStatusCell,
  formatSessionClient,
  resolveOnlineSessionSummary,
  type LoginListView,
} from "./login-security-sections";
import { changeLoginDevicesPage, loginDevicesPagination, setLoginDevicesPagination, useLoginDevices } from "./use-login-devices";
import { RecoveryPanel, SETTLED_REJECTED, receiptExplain, receiptFact, receiptRejected, recoveryTitle, type RecoveryItem } from "@/app/components/domain-views/recovery-panel";
import { PaymentSecurityBlock, type PaymentSecurityState } from "@/app/components/payment-security/payment-security-block";
import { COUNT_LABELS, CountsExplain, CountsFacts, CountsNotice, countText, useCountsRetryFocus, type CountsView, type InviterView } from "@/app/components/invitation/invitation-view";
import { SupportAdvisorValue } from "@/app/components/support-advisor-view";
import { ROBOT_ADMIN_LINK, ROBOT_WRITE_BLOCKED, RobotAdminLink, RobotBadge } from "@/app/components/domain-views/c7/robot-badge";
import { inviterDetailView, referralCountsView } from "@/app/components/invitation/wiring";
import "./user-detail.css";

const STALE_PROFILE_WRITE_BLOCK = "资料没有刷新成功，刷新成功后再操作";
/** 同一次重读在途时，各写入口的原因都用这一句；读失败后才换成上面那句（R30）。 */
const PROFILE_REREAD_BLOCK = "正在刷新，读完再操作";
/** 整页读取重试读到后，焦点落在页头下面第一块内容（结论句，或第一块面板的标题），不落到整页外框（BUG-710）。 */
const PROFILE_FIRST_BLOCK = { get current() { return detailSection(".rd-conclusion, .rd-panel-title"); } };
/** 和整页同一次读取的区块没有单独的读取，失败卡的按钮写实「刷新整页」（ST-35、OP-09、BUG-710 N05）。 */
const WHOLE_PAGE_RETRY = { onRetry: () => window.location.reload(), label: "刷新整页" };
/** 结果未知面板在资料没刷新成功时的常显原因：只点名这时真被挡住的按钮，说清什么时候能点、查询不受影响（OP-126）。 */
const recoveryStaleNote = (buttons: readonly string[]) => `资料没有刷新成功，刷新成功后再${buttons.map((name) => `「${name}」`).join("或")}；「查询原操作」照常可用。`;

/**
 * C1 用户详情的写动作（昵称重置、支付方式解绑、换绑通知、回收并记录置换和回收）共用一张表，槽位分命名空间。
 * 槽位带用户 ID 和目标 ID：命令号跨刷新存活，不带目标就会在切到下一个用户时复用上一个目标的号。
 * 原操作内容一起存，结果未知时只能原样重试（OP-94）。
 */
type C1CommandKind = "nickname" | "unbind" | "rebind" | "replace" | "recycle";
type C1Command = PendingMutationRecord & {
  commandOrigin?: FundCommandOrigin;
  kind: C1CommandKind;
  label: string;
  adminKey: string;
  userId: string;
  reason: string;
  operator: string;
  nickname?: string;
  methodId?: number;
  version?: number;
  deviceId?: number;
  deviceStatus?: string;
  sourceChannel?: string;
  /** 重试被后端明确拒绝过，只有这时才给「解除待确认」（OP-93 第 8 条）。存在记录里，刷新和过期后还在。 */
  rejection?: { status: number; reasonCode?: string; backendMessage?: string };
  /** 改版前留下的记录：只有命令号和目标，没存理由，不能原样重试（OP-94），但原操作可能已经生效，要留着核对。 */
  legacy?: boolean;
  inputFingerprint?: string;
};
type C1CommandInput = PendingMutationExtra<C1Command>;
const LEGACY_SLOT = /^(nickname-reset|payment-unbind|payment-rebind|device-replace|device-recycle)\|([^|]+)(?:\|(\d+))?$/;
const LEGACY_COMMAND: Record<string, readonly [C1CommandKind, string]> = {
  "nickname-reset": ["nickname", "重置昵称"],
  "payment-unbind": ["unbind", "解绑支付方式"],
  "payment-rebind": ["rebind", "发送换绑通知"],
  "device-replace": ["replace", "回收并记录置换"],
  "device-recycle": ["recycle", "设备回收"],
};
const c1UserCommands = createPendingMutationStore<C1Command>({
  storageKey: "nexion-admin-c1-user-detail-commands-v1",
  // 过期不能重试，记录也不删（OP-96）：到期不等于原操作没生效，对象继续锁着。
  retainExpiredRecords: true,
  isValidRecord: (record) => typeof record.kind === "string" && typeof record.userId === "string" && typeof record.reason === "string" && record.reason.length > 0
    && isOriginalCommandOrigin(record.commandOrigin, userDetailCommandRoute(record))
    && (record.commandOrigin === undefined || record.commandOrigin.originalAdminId === record.adminKey)
    || typeof record.inputFingerprint === "string" && LEGACY_SLOT.test(record.fingerprint),
});
/** 旧记录读出来补上目标，缺的理由不补（C1-H04）。 */
const c1Command = (record: C1Command): C1Command => {
  if (record.kind) return record;
  const [, action, userId, target] = LEGACY_SLOT.exec(record.fingerprint) ?? [];
  const [kind, name] = LEGACY_COMMAND[action];
  const targetId = Number(target);
  return { ...record, kind, legacy: true, userId, adminKey: "", reason: "", operator: "",
    label: kind === "nickname" ? name : `${name} · 编号 ${target}`,
    methodId: kind === "unbind" || kind === "rebind" ? targetId : undefined,
    deviceId: kind === "replace" || kind === "recycle" ? targetId : undefined };
};
const nicknameSlot = (userId: string | number) => `nickname-reset|${userId}`;
const paymentSlot = (action: "unbind" | "rebind", userId: string | number, methodId: number) =>
  `payment-${action}|${userId}|${methodId}`;
const deviceSlot = (action: "replace" | "recycle", userId: string | number, deviceId: number) =>
  `device-${action}|${userId}|${deviceId}`;
const commandSlot = (command: C1CommandInput) => command.kind === "nickname"
  ? nicknameSlot(command.userId)
  : command.kind === "unbind" || command.kind === "rebind"
    ? paymentSlot(command.kind, command.userId, command.methodId ?? 0)
    : deviceSlot(command.kind, command.userId, command.deviceId ?? 0);
/** 设备回收、回收并记录置换的标签是「动作 · 设备名 · 尾号」：拆成动作和设备身份；不是设备操作，或旧记录的写法对不上时，整条当身份。 */
const deviceLabel = (command: { kind: C1CommandKind; label: string }) => {
  const action = command.kind === "replace" ? "回收并记录置换" : command.kind === "recycle" ? "设备回收" : "";
  return { action, identity: action && command.label.startsWith(`${action} · `) ? command.label.slice(action.length + 3) : command.label };
};
const COMMAND_PREFIX: Record<C1CommandKind, string> = {
  nickname: "c1-nickname-reset",
  unbind: "c1-payment-unbind",
  rebind: "c1-payment-rebind",
  replace: "c2-device",
  recycle: "c2-device",
};
const COMMAND_FAILURE: Record<C1CommandKind, string> = {
  nickname: "昵称重置失败",
  unbind: "支付方式解绑失败",
  rebind: "换绑通知失败",
  replace: "设备操作失败",
  recycle: "设备操作失败",
};
const outcomeUnknown = (cause: unknown) => cause instanceof UsersOutcomeUnknownError || cause instanceof UsersRequestError && cause.code === "IDEMPOTENCY_RESULT_UNKNOWN";

/** C1 画像「登录安全」默认每页条数：后端下发最近最多 50 条会话，首屏只渲染最近一页。 */
type SessionStatusFilter = "ALL" | "ACTIVE" | "REVOKED" | "EXPIRED";
const C1_SESSION_STATUS_FILTERS: ReadonlyArray<readonly [SessionStatusFilter, string]> = [
  ["ALL", "全部"],
  ["ACTIVE", "活跃"],
  ["REVOKED", "已撤销"],
  ["EXPIRED", "已过期"],
];
const FINAL_DEVICE_STATUS = ["RECYCLED", "DEACTIVATED", "INACTIVE", "RETIRED"];
const DEVICE_SOURCES: Record<string, string> = { ORDER: "购买", TRADE_IN: "置换", TRIAL: "试用转正", PROMOTION_GIFT: "赠送", [GIFT_CODE_TRIAL]: GIFT_CODE_TRIAL_NAME };
const deviceSource = (row: JsonRecord) => isGiftCodeTrial(row.sourceChannel) ? GIFT_CODE_TRIAL_NAME
  : asText(row.sourceChannel, "").toUpperCase() === "TRIAL" ? "试用转正" : "";
const deviceSourceDetail = (row: JsonRecord) => {
  const raw = asText(row.sourceChannel, "").trim().toUpperCase();
  return raw ? DEVICE_SOURCES[raw] ?? "" : "";
};
const phoneDevice = (row: JsonRecord) => ["PHONE", "MOBILE"].includes(asText(row.productTier, "").toUpperCase()) || ["phone", "mobile"].includes(asText(row.productCode, "").toLowerCase());
/** 后台「设备回收」的设备仍归原用户，可以到设备运行管理申请撤销回收；App 升级置换的归属已变，后台「回收并记录置换」的撤销后也不派单，手机后台没有撤销入口，都不开放。 */
const restorableDevice = (row: JsonRecord) => asText(row.status, "").toUpperCase() === "RECYCLED" && asText(row.ownershipStatus, "") === "OWNED"
  && asText(row.pausedReason, "").trim().toLowerCase() !== "replace" && !phoneDevice(row);

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "正常",
  FROZEN: "冻结",
  BANNED: "封禁",
  RESTRICTED: "受限",
};

/** 冻结和受限不是等待，默认的钟读起来像处理中。 */
const STATUS_ICON: Record<string, LucideIcon> = { FROZEN: Snowflake, RESTRICTED: Lock };

/** 提现状态的叫法和提现审核页同一份（withdrawalRecordLabel）。颜色按这页的用途：等人处理的橙黄，计入结论的「等待处理」；失败和异常红。旧码跟后端对应的新码同色。 */
const WITHDRAWAL_TONE: Record<string, "ok" | "warn" | "danger" | "progress" | "done"> = {
  SUBMITTED: "progress", PENDING: "progress", REVIEW_PENDING: "warn", REVIEWING: "warn", EXTENDED_HOLD: "warn", DELAYED: "warn", FROZEN: "warn",
  REVIEW_PASSED: "progress", PENDING_CHAIN: "progress", PROCESSING: "progress", SENT: "progress", CHAIN_SUBMITTED: "progress", CONFIRMED: "ok", SUCCESS: "ok",
  REVIEW_REJECTED: "danger", REJECTED: "danger", ADDRESS_INVALID: "danger", TX_FAILED: "danger", FAILED: "danger", TX_ORPHANED: "danger", DEAD: "danger", REFUNDED: "done",
};
const ORDER_STATE: Record<string, readonly [string, "ok" | "warn" | "danger" | "progress" | "done"]> = {
  placed: ["待付款", "warn"], paid: ["已付款", "progress"], provisioning: ["设备开通中", "progress"], activated: ["已开通", "ok"], payment_failed: ["付款失败", "danger"],
  expired: ["已过期", "done"], provisioning_failed: ["开通失败", "danger"], cancelled: ["已取消", "done"], refunded: ["已退款", "done"], chargeback: ["已拒付", "danger"],
};
/** 充值状态码按后端充值流水的三组上色（OpsFinanceService TOPUP_FLOW_STATUSES），最近一笔的银行卡订单状态按银行卡订单页分组：待确认、待付款是处理中，异常和待核对是要核对的；已入账和不认识的码不上色。 */
const DEPOSIT_TONE: Record<string, "progress" | "danger"> = Object.fromEntries([
  ...["CREATED", "PENDING", "CONFIRMING", "WAITING_CONFIRMATION", "CREATING", "AWAITING_PAYMENT", "FUNDS_CONFIRMED", "PROCESSING", "RETURN_PENDING", "OPEN"].map((code) => [code, "progress"] as const),
  ...["UNKNOWN", "SUBMIT_UNKNOWN", "RECEIPT_REVIEW", "MISMATCH_REVIEW", "LATE_REVIEW", "MANUAL_REVIEW"].map((code) => [code, "danger"] as const),
  ...["FAILED", "DECLINED", "EXPIRED", "REJECTED", "ABNORMAL", "CHARGEBACK", "DISPUTED", "CHARGEBACK_REVIEW", "CHARGEBACK_REFUNDED", "CHARGEBACK_RECOVERED", "CHARGEBACK_PARTIAL"].map((code) => [code, "danger"] as const),
]);
/** 最近一笔充值的来源，叫法和充值与收款对账页一致。 */
const DEPOSIT_SOURCE: Record<string, string> = {
  DEPOSIT_ORDER: "USDT 链上充值", PAYMENT_RECORD: "国际卡刷卡", CARD_ADMISSION: "国际卡刷卡",
  HDPAY: "银行卡支付", VIETQR: "银行转账", VIETQR_RECONCILIATION: "银行转账回单",
  DIRECT_PURCHASE: "直付购机",
};
/** 最近一笔充值只带状态码，叫法和充值与收款对账页、银行卡订单一致；认不出的不写原码。 */
const DEPOSIT_STATUS: Record<string, string> = {
  SUCCESS: "已成功", CONFIRMED: "已确认", CREDITED: "已入账", PAID: "已付款", DELIVERED: "已完成",
  FUNDS_CONFIRMED: "已收款待完成", SUBMIT_UNKNOWN: "创建结果未知", REFUNDED: "已退款",
  CREATED: "已创建", PENDING: "待确认", CONFIRMING: "确认中",
  WAITING_CONFIRMATION: "待确认", PROCESSING: "处理中", FAILED: "处理失败", DECLINED: "支付被拒绝", EXPIRED: "已过期", REJECTED: "已拒绝",
  ABNORMAL: "账务异常", CHARGEBACK: "拒付待处理", DISPUTED: "拒付争议中", CHARGEBACK_REVIEW: "拒付复核中", CHARGEBACK_REFUNDED: "拒付已退款",
  CHARGEBACK_RECOVERED: "拒付已追回", CHARGEBACK_PARTIAL: "拒付部分追回", CREATING: "创建中", AWAITING_PAYMENT: "待付款", UNKNOWN: "结果未知",
  CANCELLED: "已取消", RETURNED: "已退回", RECEIPT_REVIEW: "回单待核对", MISMATCH_REVIEW: "信息不一致待核对", LATE_REVIEW: "逾期回单待核对",
  RETURN_PENDING: "退回处理中", MANUAL_REVIEW: "待人工核对", OPEN: "转账待对账",
};
const DIRECTION: Record<string, string> = { IN: "收入", OUT: "支出" };
const EXPIRED_TEXT = "已超过 24 小时，不能再重试，请到操作记录与审批核对";
const CHECK_RESULT_FIRST = "请先查询原操作";
const isDeviceCommand = (command: C1Command) => command.kind === "replace" || command.kind === "recycle";
const withdrawalTone = (row: JsonRecord) => WITHDRAWAL_TONE[asText(row.status, "").toUpperCase()];
const withdrawalLabel = (row: JsonRecord) => withdrawalRecordLabel({ status: asText(row.status, ""), chain: asText(row.chain, "") });
const depositTone = (row: JsonRecord) => DEPOSIT_TONE[asText(row.status, "").toUpperCase()];
const orderTone = (row: JsonRecord) => ORDER_STATE[asText(row.state, "").toLowerCase()]?.[1];
const deviceAbnormal = (row: JsonRecord) => asText(row.status, "").toUpperCase() === "FAULT" || asText(row.runtimeStatus, "").toUpperCase() === "ERROR";

function asText(value: unknown, fallback = "—") {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "是" : "否";
  return fallback;
}

function asNumber(value: unknown, fallback = 0) {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function asArray<T extends JsonRecord = JsonRecord>(value: unknown): T[] {
  return Array.isArray(value)
    ? value.filter((row): row is T => !!row && typeof row === "object" && !Array.isArray(row))
    : [];
}

function replaceLoginSecurityFields<T extends JsonRecord>(current: T, fields: JsonRecord): T {
  const updated = Object.assign({}, current, fields);
  for (const field of Object.keys(fields)) {
    if (fields[field] === undefined) delete updated[field];
  }
  return updated;
}

function numberLabel(value: unknown) {
  const number = asNumber(value, NaN);
  return Number.isFinite(number) ? fmtNum(number) : "—";
}

/** 金额按全站写法（amountDisplay）：接口原值去掉末尾 0、整数不写小数点、千分位，不舍入，非零不会变成 0。读不到写「—」，不当成 0。 */
function amountValue(value: unknown) {
  const raw = typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" ? value.trim() : "";
  return raw === "" ? "—" : amountDisplay(raw, 20);
}

function assetText(value: unknown) {
  const asset = nexGridBrandText(asText(value, ""));
  return asset === "NEX" ? "UVT" : asset;
}

function amountText(value: unknown, asset: unknown = "USDT") {
  const amount = amountValue(value);
  // 越南盾写整数加 ₫（TX-19、TX-20），和「最近一笔」卡片一致。
  if (amount !== "—" && asText(asset, "").toUpperCase() === "VND") return `${formatUniformAmount(String(value).trim(), 0).text} ₫`;
  const unit = assetText(asset);
  return amount === "—" || !unit ? amount : `${amount} ${unit}`;
}

/** 列表格子里的金额统一 2 位小数，完整未舍入原值放 title 和 aria-label；中性墨色、0 用零值色（DESIGN-CORE 红线 3 / M-04）。 */
function catAmount(kind: "hold" | "flow", value: unknown, asset: unknown = "USDT") {
  const raw = typeof value === "number" && Number.isFinite(value) ? String(value) : typeof value === "string" ? value.trim() : "";
  const unit = assetText(asset);
  if (!raw) return <span className="rd-weak">—</span>;
  const fmt = formatUniformAmount(raw, 2);
  const fullLabel = unit ? `${fmt.full} ${unit}` : fmt.full;
  return (
    <span title={fullLabel} aria-label={fullLabel}>
      <span className={`rd-cat-${kind}${fmt.zero ? " rd-cat-zero" : ""}`}>{fmt.text}</span>
      {unit && <span className="rd-weak"> {unit}</span>}
    </span>
  );
}

/** 纯十进制字符串解析为正数缩放值（不走浮点 Number，避免极小非零判成 0 或大数丢精度，review F08）。 */
function parsePositiveDecimal(raw: string | null | undefined): { digits: bigint; scale: number } | null {
  if (typeof raw !== "string") return null;
  const match = /^([+-]?)(\d+)(?:\.(\d*))?$/.exec(raw.trim());
  if (!match || match[1] === "-") return null;
  const fracPart = match[3] ?? "";
  const combined = `${match[2]}${fracPart}`.replace(/^0+(?=\d)/, "");
  const digits = BigInt(combined || "0");
  return digits > BigInt(0) ? { digits, scale: fracPart.length } : null;
}

/** 用原十进制 BigInt 算两类入金是否非零及比例权重（ST-64、DP-62）。 */
function decimalPairWeights(aRaw: string | null | undefined, bRaw: string | null | undefined): { aPos: boolean; bPos: boolean; aWeight: number; bWeight: number } {
  const a = parsePositiveDecimal(aRaw);
  const b = parsePositiveDecimal(bRaw);
  if (!a || !b) return { aPos: Boolean(a), bPos: Boolean(b), aWeight: a ? 1 : 0, bWeight: b ? 1 : 0 };
  const maxScale = Math.max(a.scale, b.scale);
  const aScaled = a.digits * BigInt(`1${"0".repeat(maxScale - a.scale)}`);
  const bScaled = b.digits * BigInt(`1${"0".repeat(maxScale - b.scale)}`);
  const total = aScaled + bScaled;
  const scaleBps = BigInt(10000);
  const aBps = Number((aScaled * scaleBps) / total);
  const bBps = Number((bScaled * scaleBps) / total);
  return { aPos: true, bPos: true, aWeight: Math.max(1, aBps), bWeight: Math.max(1, bBps) };
}

/** 资料卡里的邀请人（照 archetype-detail.html:460，look F9）：只给名字加下划线链接，后面「· UV…」用等宽弱色。 */
function DetailInviterValue({ view }: { view: InviterView }) {
  if (view.kind === "none") return <span className="rd-weak">无</span>;
  if (view.kind === "unknown") {
    return (
      <span className="ud-inv">
        <StatusTag tone="warn" icon={AlertTriangle}>无法确认</StatusTag>
        <Explain label="邀请人为什么无法确认" content={view.note} />
      </span>
    );
  }
  if (view.kind === "deleted") {
    return <span className="ud-inv"><span className="ud-mono">{view.userNo}</span><span className="ud-inv-sep" aria-hidden>·</span><span className="rd-weak">已删除</span></span>;
  }
  const name = view.nickname?.trim();
  const full = name ? `${name} · ${view.userNo}` : view.userNo;
  return (
    <span className="ud-inv" title={full}>
      {name ? (
        <>
          {view.href
            ? <Link className="ud-lnk" href={view.href} prefetch={false}>{name}</Link>
            : <span className="ud-inv-name">{name}</span>}
          <span className="ud-inv-sep" aria-hidden>·</span>
          <span className="ud-mono rd-weak ud-inv-code">{view.userNo}</span>
        </>
      ) : (
        view.href
          ? <Link className="ud-lnk ud-mono" href={view.href} prefetch={false}>{view.userNo}</Link>
          : <span className="ud-mono">{view.userNo}</span>
      )}
      {!view.href && view.scopeNote && <Explain label="为什么不能点" content={view.scopeNote} />}
    </span>
  );
}

/** 详情卡与键值条里的大/中数字（照 archetype-detail.html）：整/小数分档、统一 2 位小数、完整未舍入原值放 title 与 aria-label。 */
function SplitAmount({ value, unit, size = "26", placeholder }: {
  value: unknown;
  unit?: string;
  size?: "44" | "26" | "22" | "18";
  placeholder?: string;
}) {
  if (placeholder === "无权限" || placeholder === "—") {
    return <span className={`ud-num ud-n${size} ud-num-zero`}><span className={placeholder === "无权限" ? "ud-words" : "i"}>{placeholder}</span></span>;
  }
  const raw = typeof value === "number" && Number.isFinite(value) ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!raw || raw === "—" || raw === "无权限") {
    const text = raw || "—";
    return <span className={`ud-num ud-n${size} ud-num-zero`}><span className={text === "无权限" ? "ud-words" : "i"}>{text}</span></span>;
  }
  const fmt = formatUniformAmount(raw, 2);
  const fullLabel = unit ? `${fmt.full} ${unit}` : fmt.full;
  if (fmt.tiny) {
    return (
      <span className={`ud-num ud-n${size}`} title={fullLabel} aria-label={fullLabel}>
        <span className="lt">{fmt.text}</span>
        {unit && <span className="u">{unit}</span>}
      </span>
    );
  }
  const dot = fmt.text.indexOf(".");
  const intStr = dot >= 0 ? fmt.text.slice(0, dot) : fmt.text;
  const decStr = dot >= 0 ? fmt.text.slice(dot) : "";
  return (
    <span className={`ud-num ud-n${size}${fmt.zero ? " ud-num-zero" : ""}`} title={fullLabel} aria-label={fullLabel}>
      <span className="i">{intStr}</span>
      {decStr && <span className="d">{decStr}</span>}
      {unit && <span className="u">{unit}</span>}
    </span>
  );
}

/** 「状态」列和字段里写「未知」，不写「状态未知」「未知状态」（05 TX-40）；前面没有「状态」二字的地方照旧写全。 */
const inStatusField = (label: string) => (label === "状态未知" || label === "未知状态" ? "未知" : label);

function statusLabel(value: unknown) {
  const key = asText(value).toUpperCase();
  return STATUS_LABEL[key] ?? "状态未知";
}

function statusTone(value: unknown) {
  const key = asText(value).toUpperCase();
  if (key === "ACTIVE") return "ok" as const;
  if (key === "FROZEN" || key === "RESTRICTED") return "warn" as const;
  if (key === "BANNED") return "danger" as const;
  return "done" as const;
}

const shortTime = (value: unknown) => formatBusinessTimeCompact(value, "—");
/** 抽屉里写到分钟，悬停看到秒，对账用。 */
const detailTime = (value: unknown) => <span title={formatBusinessTimeFull(value, "") || undefined}>{shortTime(value)}</span>;
const yesNo = (value: unknown, on = "是", off = "否") => value == null ? "—" : value ? on : off;
// 客服入口叫客户，用户详情叫用户，和同页其他文字一致（TX-03）。
const CUSTOMER_READ_DENIED = "你没有查看这位客户的权限";
const USER_READ_DENIED = "你没有查看这个用户的权限";

function sectionFailed(section: User360Section | null | undefined) {
  return ["ERROR", "UNKNOWN", "UNAVAILABLE"].includes(asText(section?.sourceStatus, "READY").toUpperCase());
}

function referralHeading() {
  return detailSection("#hub-referral");
}

const ACCOUNT_STATUS_AUDIT_EVENTS = new Set(["C2_USER_STATUS_CHANGED", "C2_USER_STATUS_CHANGED_BY_K1", "C2_USER_STATUS_RESTORED_BY_K1"]);
const auditEventCode = (row: JsonRecord) => asText(row.action, "").toUpperCase().replace(/^ADMIN\./, "");

function auditDetail(row: JsonRecord) {
  const detail = row.detailJson;
  if (typeof detail === "string" && detail.trim()) {
    try {
      const parsed = JSON.parse(detail) as Record<string, unknown>;
      const reason = asText(parsed.reason, "");
      const fromStatus = asText(parsed.fromStatus, "");
      const toStatus = asText(parsed.toStatus, "");
      const accountStatus = ACCOUNT_STATUS_AUDIT_EVENTS.has(auditEventCode(row));
      if (reason && fromStatus && toStatus && accountStatus) return `${statusLabel(fromStatus)} → ${statusLabel(toStatus)} · ${reason}`;
      if (reason) return reason;
    } catch {
      return detail;
    }
  }
  return asText(row.result, "");
}

function auditRole(row: JsonRecord): AdminRole | undefined {
  const raw = asText(row.operatorRole ?? row.actorRole ?? row.role ?? row.roleGate, "").toLowerCase();
  if (!raw) return undefined;
  if (raw.includes("superadmin") || raw.includes("超管") || raw.includes("总管理员")) return "superadmin";
  if (raw.includes("finance") || raw.includes("财务")) return "finance";
  if (raw.includes("config") || raw.includes("配置")) return "config";
  if (raw.includes("risk") || raw.includes("风控")) return "risk";
  if (raw.includes("content") || raw.includes("内容")) return "content";
  if (raw.includes("growth") || raw.includes("增长")) return "growth";
  if (raw.includes("support") || raw.includes("客服")) return "support";
  if (raw.includes("auditor") || raw.includes("audit") || raw.includes("审计")) return "auditor";
  return undefined;
}

/** 时间线行沿用页面的事件名称。 */
const AUDIT_EVENT: Record<string, string> = {
  USER_PROFILE_VIEWED: "查看了用户资料", USER_PROFILE_SEARCHED: "搜索了用户", USER_LIST_EXPORTED: "导出了用户列表", USER_PAYMENT_METHOD_LIST: "查看了支付方式",
  USER_PAYMENT_METHOD_UNBIND: "解绑支付方式", USER_PAYMENT_METHOD_REBIND_NOTICE: "发送换绑通知", USER_NICKNAME_RESET: "重置昵称", USER_NOTIFICATION_TIME_CORRECTED: "校正通知时间",
  PAYMENT_METHOD_PROVIDER_REVOKE_FAILED: "支付商撤销失败",
  C2_USER_STATUS_CHANGED: "修改账户状态", C2_USER_STATUS_CHANGED_BY_K1: "风控修改账户状态", C2_USER_STATUS_RESTORED_BY_K1: "风控恢复账户状态", C2_USER_SESSIONS_REVOKED: "强制登出全部设备",
  C2_USER_IMPERSONATION_STARTED: "打开用户数据只读视图", C2_USER_IMPERSONATION_TERMINATED: "结束用户数据只读视图", C2_ACCOUNT_LIST_UPSERTED: "更新账户名单", C2_ACCOUNT_LIST_REMOVED: "移出账户名单",
  C3_ASSET_ADJUSTMENT_CREATED: "创建余额调整", C3_ASSET_ADJUSTMENT_EXECUTED: "执行余额调整", C3_ASSET_ADJUSTMENT_REVERSED: "冲正余额调整", C3_ASSET_ADJUSTMENT_WITHDRAWN: "撤回余额调整", C3_LARGE_ADJUSTMENT_REQUESTED: "申请大额余额调整",
  C5_TWO_FACTOR_DISABLED: "关闭两步验证", C5_PASSWORD_RESET_REQUESTED: "发起重置密码", C5_USER_UNLOCKED: "解锁账号", C5_SESSION_REVOKED: "撤销一条登录", C5_ALL_SESSIONS_REVOKED: "撤销全部登录",
};
const auditEvent = (row: JsonRecord) => AUDIT_EVENT[auditEventCode(row)] ?? "后台操作";

const AUDIT_RESULT: Record<string, string> = {
  SUCCESS: "成功", SUCCEEDED: "成功", FAILED: "失败", REJECTED: "已拒绝", DENIED: "已拒绝", BLOCKED: "已拦截",
  MANUAL_REVIEW: "待人工复核", REVIEW_REQUIRED: "待人工复核",
};

function auditExplanation(row: JsonRecord) {
  const code = auditEventCode(row);
  const event = AUDIT_EVENT[code] ?? AUDIT_ACTION_NAMES[code] ?? "后台操作";
  const result = AUDIT_RESULT[asText(row.result, "").toUpperCase()] ?? "待核对";
  let detail: JsonRecord | undefined;
  if (typeof row.detailJson === "string" && row.detailJson.trim()) {
    try {
      const parsed: unknown = JSON.parse(row.detailJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) detail = parsed as JsonRecord;
    } catch { /* 旧记录无法读取时只显示已知的事件与结果。 */ }
  }
  const facts: string[] = [];
  if (code === "H2_TRIAL_STARTED") {
    const days = /(?:^|,)trialDays=(\d+)(?=,|$)/.exec(asText(detail?.policySnapshot, ""))?.[1];
    if (days) facts.push(`试用期 ${days} 天`);
    const claimNo = asText(detail?.claimNo, "");
    if (/^TRIAL-[A-Z0-9-]+$/i.test(claimNo)) facts.push(`试用单号 ${claimNo}`);
  }
  if (ACCOUNT_STATUS_AUDIT_EVENTS.has(code)) {
    const from = STATUS_LABEL[asText(detail?.fromStatus, "").toUpperCase()];
    const to = STATUS_LABEL[asText(detail?.toStatus, "").toUpperCase()];
    if (from && to) facts.push(`账户状态 ${from} → ${to}`);
  }
  const reason = asText(detail?.reason, "");
  if (reason && !/^[{\[]|\b\w+\s*=|^[A-Z0-9]+(?:_[A-Z0-9]+)+$/i.test(reason)) facts.push(`原因 ${reason}`);
  return { event, details: facts.join("\n") || "暂无可读明细", result };
}

function toAuditEntries(rowsValue: User360AuditRow[] | null | undefined): TimelineEntry[] {
  return asArray<User360AuditRow>(rowsValue).map((row, index) => {
    const role = auditRole(row);
    const failed = asText(row.result, "").toUpperCase() === "FAILED";
    const note = auditDetail(row);
    const explanation = auditExplanation(row);
    return {
      id: asText(row.id, `${index}`),
      actorIdentity: row.actorIdentity,
      actor: /^system$/i.test(asText(row.actorUsername, "")) ? "系统" : asText(row.actorUsername, "系统"),
      role: role ? roleLabel(role) : undefined,
      action: <Explain label="操作说明" content={<><p className="rd-pre">{explanation.event}</p><p className="rd-pre">{explanation.details}</p><p>结果：{explanation.result}</p></>}>{auditEvent(row)}{failed ? " · 失败" : ""}</Explain>,
      // 成功是常态不写，只留理由和前后状态，一条两行（VS-109）。
      detail: /^success$/i.test(note) ? undefined : note || undefined,
      at: asText(row.createdAt, ""),
      ip: asText(row.clientIp, "—"),
      tone: failed ? "danger" : undefined,
    };
  });
}

/** 风险标记后端给的是码。账户状态在身份行、案件数在风险案件，这里不重复，有别的标记才写。 */
function riskFlagList(flags: unknown, showsCases: boolean) {
  return (Array.isArray(flags) ? flags : []).map((flag) => {
    const text = asText(flag, "");
    const cases = /^OPEN_RISK_CASES:(\d+)$/.exec(text);
    if (cases) return showsCases ? "" : `${cases[1]} 个风险案件未关闭`;
    return text in STATUS_LABEL ? "" : text;
  }).filter(Boolean);
}

/** 支付商撤销状态的显示名（BUG-762，02 OP-85、05 TX-32）。后端只写 PENDING、CONFIRMED、FAILED；没见过的值不猜，「支付商撤销状态」字段里写「未知」（03 ST-45、05 TX-40）。 */
const PSP_REVOKE_TEXT: Record<string, string> = { PENDING: "等待支付商确认", CONFIRMED: "支付商已确认撤销", FAILED: "撤销失败" };
const pspRevokeText = (value: unknown) => { const code = asText(value, "").trim().toUpperCase(); return code ? PSP_REVOKE_TEXT[code] ?? "未知" : "—"; };

const revokeUnfinished = (method: UserPaymentMethod) => method.status !== "BOUND" && !!method.pspRevokeStatus && !/^(revoked|confirmed|success|succeeded|done|completed)$/i.test(method.pspRevokeStatus);

/** width 是这一列占表格的比例，列多、内容短的表给，空白不挤到一列后面（rubric 31）。time 是时间列：一张表的第一个时间列列头写时区，每块只写一次，跟业务时区（TX-25）。 */
interface Column { label: string; align?: "right"; end?: boolean; width?: string; time?: boolean; explain?: string; cell: (row: JsonRecord) => ReactNode }

const statusCell = (table: Record<string, readonly [string, "ok" | "warn" | "danger" | "progress" | "done"]>, value: string, unknown: string) => {
  const hit = table[value];
  return hit ? <StatusTag tone={hit[1]}>{hit[0]}</StatusTag> : unknown;
};
const withdrawalStatus = (row: JsonRecord) => {
  const tone = withdrawalTone(row);
  const label = inStatusField(withdrawalLabel(row));
  return tone ? <StatusTag tone={tone}>{label}</StatusTag> : label;
};
/** 已入账照旧写字，待确认和异常才用标签。 */
const depositStatus = (row: JsonRecord) => {
  const tone = depositTone(row);
  return tone ? <StatusTag tone={tone}>{asText(row.statusLabel)}</StatusTag> : asText(row.statusLabel);
};
const orderStatus = (row: JsonRecord) => statusCell(ORDER_STATE, asText(row.state, "").toLowerCase(), "未知");
const deviceTag = (row: JsonRecord) => {
  const status = asText(row.status, "").toUpperCase();
  const tone = deviceAbnormal(row) ? "danger" : FINAL_DEVICE_STATUS.includes(status) ? "done" : ["ONLINE", "RUNNING", "ACTIVE"].includes(status) ? "ok" : "neutral";
  return <StatusTag tone={tone}>{inStatusField(formatC1DeviceStatus(status))}</StatusTag>;
};
const sessionTag = (row: JsonRecord) => <StatusTag tone={asText(row.status, "").toUpperCase() === "ACTIVE" ? "ok" : "done"}>{inStatusField(formatC1SessionStatus(row.status))}</StatusTag>;
const paymentTag = (row: JsonRecord) => <StatusTag tone={row.status === "BOUND" ? "ok" : "done"}>{row.status === "BOUND" ? (row.isDefault ? "已绑定 · 默认" : "已绑定") : "已解绑"}</StatusTag>;
/** 「推送」列和字段里写「失败」「待发送」，「已读」写「未知」，不重复列名（05 TX-40）；共用的显示函数不改。 */
const pushText = (row: JsonRecord) => {
  const code = asText(row.pushStatus, "").toUpperCase();
  return code === "FAILED" ? <StatusTag tone="danger">失败</StatusTag>
    : code === "PENDING" ? "待发送"
      : formatC1PushStatus(row.pushStatus);
};
const readText = (row: JsonRecord) => (formatC1ReadFlag(row.readFlag) === "已读状态未知" ? "未知" : formatC1ReadFlag(row.readFlag));

const sessionStatusCell = (row: JsonRecord) => <SessionStatusCell tag={sessionTag(row)} online={row.online} />;

const SESSION_COLUMNS: Column[] = [
  { label: "设备", cell: (row) => <Cell main={platformSessionDeviceText(asText(row.deviceName))} /> },
  { label: "客户端", cell: (row) => <Cell main={formatSessionClient(row.client, row.model)} /> },
  { label: "IP", cell: (row) => <Cell mono main={asText(row.clientIpMasked)} /> },
  { label: "状态", cell: sessionStatusCell },
  { label: "签发时间", time: true, explain: "令牌续期也会新增一条记录；用户最近一次登录见资料卡「最近登录」", cell: (row) => <Cell num main={<ListTime value={row.issuedAt} />} /> },
  { label: "过期时间", time: true, cell: (row) => <Cell num main={<ListTime value={row.expiresAt} />} /> },
];
const DEPOSIT_COLUMNS: Column[] = [
  { label: "充值单号", width: "34%", cell: (row) => <Cell mono full main={asText(row.depositNo)} /> },
  { label: "金额 · 渠道", align: "right", width: "23%", cell: (row) => <Cell num main={catAmount("flow", row.amount, row.asset)} sub={asText(row.channel)} /> },
  { label: "状态", width: "28%", cell: (row) => <Cell main={asText(row.statusLabel)} /> },
  { label: "确认时间", time: true, cell: (row) => <Cell num main={<ListTime value={row.confirmedAt} />} /> },
];
const WITHDRAWAL_COLUMNS: Column[] = [
  { label: "提现单号", width: "34%", cell: (row) => <Cell mono full main={asText(row.withdrawalNo)} /> },
  { label: "金额 · 链", align: "right", width: "23%", cell: (row) => <Cell num main={catAmount("flow", row.amount, row.asset)} sub={asText(row.chain)} /> },
  { label: "状态 · 风险分", width: "28%", cell: (row) => <Cell main={withdrawalStatus(row)} sub={row.riskScore == null || row.riskScore === "" ? "—" : `${asText(row.riskScore)} 分`} /> },
  { label: "创建时间", time: true, cell: (row) => <Cell num main={<ListTime value={row.createdAt} />} /> },
];
const EARNING_COLUMNS: Column[] = [
  { label: "业务单号", cell: (row) => <Cell mono full main={asText(row.bizNo)} /> },
  { label: "类型 · 方向", cell: (row) => <Cell main={formatD4Subtype(row.bizType)} sub={DIRECTION[asText(row.direction, "").toUpperCase()] ?? "—"} /> },
  { label: "金额 · 余额", align: "right", cell: (row) => <Cell num main={catAmount("flow", row.amount, row.asset)} sub={catAmount("hold", row.balanceAfter, row.asset)} /> },
  { label: "时间", time: true, cell: (row) => <Cell num main={<ListTime value={row.createdAt} />} /> },
];
/** 币种写进列头，格子只写数（TX-19）；时区由 RecordTable 写进第一个时间列的列头（TX-25）。 */
const MEMBER_COLUMNS: Column[] = [
  { label: "成员编码", width: "18%", cell: (row) => <Cell mono main={asText(row.memberNo)} /> },
  { label: "昵称", width: "22%", cell: (row) => <Cell main={operatorNicknameText(asText(row.nickname))} /> },
  { label: "团队等级", width: "14%", cell: (row) => asText(row.vRank) === "—" ? <span className="rd-weak">—</span> : <span className="rd-cat-level">{asText(row.vRank)}</span> },
  { label: "相隔邀请次数", align: "right", width: "14%", cell: (row) => <Cell num main={asText(row.level)} /> },
  { label: "贡献额（USDT）", align: "right", width: "16%", cell: (row) => <Cell num main={catAmount("flow", row.volume, "")} /> },
  { label: "加入时间", time: true, cell: (row) => <Cell num main={<ListTime value={row.createdAt} />} /> },
];
const ENGAGEMENT_COLUMNS: Column[] = [
  { label: "项目", cell: (row) => <Cell main={asText(row.name)} /> },
  { label: "状态", cell: (row) => asText(row.status) },
  { label: "进度", cell: (row) => asText(row.progress) },
  { label: "更新时间", time: true, cell: (row) => <Cell num main={<ListTime value={row.updatedAt} />} /> },
];
const EXCHANGE_COLUMNS: Column[] = [
  { label: "业务单号", cell: (row) => <Cell mono full main={asText(row.bizNo)} /> },
  { label: "类型 · 方向", cell: (row) => <Cell main={formatD4Subtype(row.bizType)} sub={DIRECTION[asText(row.direction, "").toUpperCase()] ?? "—"} /> },
  { label: "金额", align: "right", cell: (row) => <Cell num main={catAmount("flow", row.amount, row.asset)} /> },
  { label: "时间", time: true, cell: (row) => <Cell num main={<ListTime value={row.createdAt} />} /> },
];
const ORDER_COLUMNS: Column[] = [
  { label: "订单号", width: "34%", cell: (row) => <Cell mono full main={asText(row.orderNo)} /> },
  { label: "商品 · 机房", width: "22%", cell: (row) => <Cell main={asText(row.skuName)} sub={datacenterNameText(asText(row.dcLocation))} /> },
  { label: "金额（USDT）", align: "right", width: "10%", cell: (row) => <Cell num main={catAmount("flow", row.amount, "")} /> },
  { label: "状态", width: "19%", cell: orderStatus },
  { label: "下单时间", time: true, cell: (row) => <Cell num main={<ListTime value={row.orderedAt} />} /> },
];

/** 后端把审核表单拼在说明后面，这里只取中文说明，原因码留给提现审核。 */
const withdrawalReason = (row: JsonRecord) => {
  const note = asText(row.failureReason, "").split(" | ")[0].trim();
  return /[\u4e00-\u9fa5]/.test(note) ? note : "";
};

/** 单条记录抽屉：表格放不下或要查证的字段都在这里（PG-50）。对象写在副标题，这里不再写一遍；决定要用的金额和状态排最前（DP-16）。 */
type RecordKind = "session" | "payment" | "deposit" | "topup" | "withdrawal" | "device" | "earning" | "member" | "engagement" | "exchange" | "notification" | "order";
/** 刷新后按原记录找位置，不把同一行号的新记录放进旧抽屉。流水必须同时匹配 id 和业务号（B301）。 */
function sameRecord(kind: RecordKind, prior: JsonRecord, row: JsonRecord) {
  if (prior === row) return true;
  if (kind === "earning" || kind === "exchange") return prior.id != null && row.id === prior.id && row.bizNo === prior.bizNo;
  const key = ["id", "sessionId", "depositNo", "withdrawalNo", "instanceNo", "memberNo", "notificationId", "orderNo"].find(field => prior[field] != null);
  return key ? row[key] === prior[key] : JSON.stringify(row) === JSON.stringify(prior);
}
const mono = (value: unknown) => <span data-mono>{asText(value)}</span>;
/** 充值记录和不在列表里的那笔最近充值（待确认、失败的）共用一个抽屉。 */
const DEPOSIT_RECORD = { title: "充值记录", sub: (row: JsonRecord) => mono(row.depositNo), facts: (row: JsonRecord) => [
  ["金额", amountText(row.amount, row.asset)], ["状态", depositStatus(row)], ["渠道", asText(row.channel)], ["币种", assetText(row.asset) || "—"],
  ["发起时间", detailTime(row.createdAt)], ["确认时间", detailTime(row.confirmedAt)],
] as const };
/** 最近一笔入金（可能不在下面的列表里）：后端只给来源、金额、状态和发起时间，没有确认时间。用户付的币种和入账币种不同时两个都写。 */
const LATEST_DEPOSIT_RECORD = { title: "最近一笔入金", sub: (row: JsonRecord) => mono(row.depositNo), facts: (row: JsonRecord) => [
  [row.sourceType === "DIRECT_PURCHASE" ? "实付本金" : "充值金额", amountText(row.amount, row.asset)],
  ...(row.paymentCurrency != null && asText(row.paymentCurrency, "") !== asText(row.asset, "")
    ? [["用户付款", row.paymentAmount == null ? `${assetText(row.paymentCurrency)}，这里看不到付款金额` : amountText(row.paymentAmount, row.paymentCurrency)] as const] : []),
  ["状态", depositStatus(row)], ["来源", asText(row.channel)], ["发起时间", detailTime(row.createdAt)],
] as const };
const RECORD: Record<RecordKind, { title: string; sub: (row: JsonRecord) => ReactNode; facts: (row: JsonRecord) => readonly (readonly [string, ReactNode])[] }> = {
  session: { title: "登录记录", sub: (row) => platformSessionDeviceText(asText(row.deviceName)), facts: (row) => [
    ["客户端", formatSessionClient(row.client, row.model)], ["状态", sessionStatusCell(row)], ["IP", asText(row.clientIpMasked)], ["签发时间", detailTime(row.issuedAt)], ["过期时间", detailTime(row.expiresAt)],
  ] },
  payment: { title: "支付方式", sub: (row) => `${asText(row.brand)} ···· ${asText(row.last4)}`, facts: (row) => [
    ["状态", paymentTag(row)], ["提供商", asText(row.provider)], ["有效期", asText(row.expiryLabel, "无")],
    ["历史试用关联", row.trialGuard ? `历史试用记录 · ${asText(row.trialRefId, "关联试用")}` : "否"],
    ["解绑时间", shortTime(row.unboundAt)], ["支付商撤销状态", pspRevokeText(row.pspRevokeStatus)], ["撤销请求编号", asText(row.revokeCommandNo)],
    ["重试次数", asText(row.revokeAttempts)], ["撤销时限", shortTime(row.revokeDeadlineAt)], ["最近错误", row.revokeLastError ? displayAdminError(String(row.revokeLastError)) : "—"],
  ] },
  deposit: DEPOSIT_RECORD,
  topup: LATEST_DEPOSIT_RECORD,
  withdrawal: { title: "提现记录", sub: (row) => mono(row.withdrawalNo), facts: (row) => [
    ["金额", amountText(row.amount, row.asset)], ["状态", withdrawalStatus(row)], ...(withdrawalReason(row) ? [["原因", withdrawalReason(row)] as const] : []),
    // 最近一笔提现不带风险分和链，不写成「—」冒充读不到。
    ...(row.sourceType === "WITHDRAWAL" ? [] : [["风险分", asText(row.riskScore)] as const]), ["币种", assetText(row.asset) || "—"],
    ...(row.sourceType === "WITHDRAWAL" ? [] : [["链", asText(row.chain)] as const]), ["创建时间", detailTime(row.createdAt)],
  ] },
  device: { title: "设备明细", sub: (row) => mono(row.instanceNo), facts: (row) => [
    ["状态", deviceTag(row)], ["运行状态", formatC1RuntimeStatus(row.runtimeStatus)], ["名称", asText(row.name)], ["规格", formatC1DeviceTier(row.productTier)],
    ...(deviceSourceDetail(row) ? [["来源", isGiftCodeTrial(row.sourceChannel) ? <StatusTag tone="neutral" icon={Gift}>{GIFT_CODE_TRIAL_NAME}</StatusTag> : deviceSourceDetail(row)] as const] : []),
    ["设定日收益 USDT", amountValue(row.dailyUsdt)], ["设定日收益 UVT", amountValue(row.dailyNex)],
  ] },
  earning: { title: "收益明细", sub: (row) => mono(row.bizNo), facts: (row) => [
    ["金额", amountText(row.amount, row.asset)], ["余额", amountText(row.balanceAfter, row.asset)], ["类型", formatD4Subtype(row.bizType)],
    ["方向", DIRECTION[asText(row.direction, "").toUpperCase()] ?? "—"], ["币种", assetText(row.asset) || "—"], ["时间", detailTime(row.createdAt)],
  ] },
  member: { title: "推荐团队成员", sub: (row) => mono(row.memberNo), facts: (row) => [
    ["昵称", operatorNicknameText(asText(row.nickname))], ["团队等级", asText(row.vRank)], ["相隔邀请次数", asText(row.level)], ["贡献额", amountText(row.volume)], ["加入时间", detailTime(row.createdAt)],
  ] },
  engagement: { title: "互动与参与", sub: (row) => asText(row.name), facts: (row) => [
    ["状态", asText(row.status)], ["进度", asText(row.progress)], ["更新时间", detailTime(row.updatedAt)],
  ] },
  exchange: { title: "兑换记录", sub: (row) => mono(row.bizNo), facts: (row) => [
    ["金额", amountText(row.amount, row.asset)], ["类型", formatD4Subtype(row.bizType)], ["方向", DIRECTION[asText(row.direction, "").toUpperCase()] ?? "—"], ["币种", assetText(row.asset) || "—"], ["时间", detailTime(row.createdAt)],
  ] },
  notification: { title: "通知", sub: (row) => mono(row.notificationId), facts: (row) => [
    ["标题", nexGridBrandText(asText(row.title))], ["类型", formatC1NotificationType(row.type)], ["推送", pushText(row)], ["已读", ({ 已读: "是", 未读: "否" } as Record<string, string>)[readText(row)] ?? readText(row)], ["创建时间", detailTime(row.createdAt)],
  ] },
  order: { title: "商城订单", sub: (row) => mono(row.orderNo), facts: (row) => [
    ["金额", amountText(row.amount)], ["状态", orderStatus(row)], ["商品", asText(row.skuName)], ["机房", datacenterNameText(asText(row.dcLocation))], ["下单时间", detailTime(row.orderedAt)],
  ] },
};

/** 只使用这条记录已有的状态给出下一步，不推断未知字段。颜色跟这句话说的事走（VS-107）。 */
function recordConclusion(kind: RecordKind, row: JsonRecord): { tone: StateTone; text: string } | undefined {
  if (kind === "payment") return row.status !== "BOUND" && row.pspRevokeStatus && !/^(revoked|confirmed|success|succeeded|done|completed)$/i.test(String(row.pspRevokeStatus))
    ? { tone: "warn", text: "账户已解绑，支付商撤销尚未完成，仍需核对扣款风险。" }
    : row.trialGuard ? { tone: "neutral", text: "这张卡有历史试用关联记录，暂时不能解绑。" }
    : row.status === "BOUND" ? { tone: "neutral", text: "这张卡仍绑定在账户上，可在支付方式列表办理解绑。" } : { tone: "neutral", text: "账户已解绑；支付商的撤销结果请看下方。" };
  if (kind === "withdrawal") return withdrawalTone(row) === "danger" ? { tone: "danger", text: "这笔提现被拒绝或有异常，请到提现审核核对原因。" }
    : withdrawalTone(row) === "warn" ? { tone: "warn", text: "这笔提现等待审核或复查，请到提现审核处理。" }
    : withdrawalTone(row) === "ok" ? { tone: "ok", text: "这笔提现已到账，无需重复放行。" }
    : withdrawalTone(row) === "progress" ? { tone: "progress", text: "这笔提现正在处理中，请到提现审核跟进原单。" } : undefined;
  if (kind === "device" && isGiftCodeTrial(row.sourceChannel)) return { tone: "neutral", text: "不能回收、置换或撤销回收；需要止损到「账户操作」冻结账号。" };
  if (kind === "device") return deviceAbnormal(row) ? { tone: "danger", text: "这台设备有异常，请到设备运行管理核对。" }
    : restorableDevice(row) ? { tone: "neutral", text: "这台设备已被运营回收，仍归这位用户。回收错了可以到设备运行管理申请撤销回收，另一位超级管理员批准后生效。" }
    : FINAL_DEVICE_STATUS.includes(String(row.status).toUpperCase()) ? { tone: "neutral", text: "这台设备已回收或停用，不能再回收或记录置换。" } : undefined;
  if (kind === "order") return orderTone(row) === "danger" ? { tone: "danger", text: "这笔订单付款、开通或拒付有异常，请到订单进度核对。" }
    : orderTone(row) === "ok" ? { tone: "ok", text: "这笔订单已开通，无需重复开通。" } : undefined;
  if (kind === "deposit" || kind === "topup") return depositTone(row) === "danger" ? { tone: "danger", text: row.sourceType === "DIRECT_PURCHASE" ? "这笔直付购机没有完成或有异常，请到充值与收款对账核对。" : "这笔充值没有到账或有异常，请到充值与收款对账核对。" }
    : depositTone(row) === "progress" ? { tone: "progress", text: ["CREATING", "AWAITING_PAYMENT"].includes(asText(row.status, "").toUpperCase()) ? "用户还没付款，没有到账。" : row.sourceType === "DIRECT_PURCHASE" ? "这笔直付购机已收款，还在等待完成。" : "这笔充值还在等待确认，还没有到账。" }
    : row.sourceType === "DIRECT_PURCHASE" && asText(row.status, "").toUpperCase() === "DELIVERED" ? { tone: "ok", text: "这笔直付购机已完成；按用户折后实付本金计入累计入金，不含折扣与支付手续费。" }
    : row.confirmedAt ? { tone: "ok", text: "这笔充值已有确认记录；需要查账时按充值单号核对。" } : undefined;
  if (kind === "session") return row.status === "REVOKED" || row.status === "EXPIRED" ? { tone: "neutral", text: "这次登录已失效，无需再次撤销。" } : undefined;
  if (kind === "notification") return row.readFlag === true || row.readFlag === 1 ? { tone: "neutral", text: "这条通知已读；时间有疑问时可查看时间证据。" } : row.readFlag === false || row.readFlag === 0 ? { tone: "neutral", text: "这条通知尚未读，不能据此判断推送失败。" } : undefined;
}

function RecordTable({ label, rows, columns, empty = "暂无记录", selected, onOpen }: {
  label: string;
  rows: JsonRecord[];
  columns: readonly Column[];
  empty?: string;
  selected?: number;
  onOpen: (index: number) => void;
}) {
  if (rows.length === 0) return <p className="rd-detail-empty">{empty}</p>;
  // 最后一列收到内容宽、贴右边线，空白交给前面的列（PRD §5A 两端对齐）。
  const last = columns.length - 1;
  const timeColumn = columns.findIndex((column) => column.time);
  return (
    <Table label={label}>
      {columns.some((column) => column.width) && <colgroup>{columns.map((column) => <col key={column.label} style={column.width ? { width: column.width } : undefined} />)}</colgroup>}
      <thead><tr>{columns.map((column, index) => (
        <Th key={column.label} align={column.align} sticky={column.end ? "end" : undefined} fit={index === last}>
          {index === timeColumn ? `${column.label}（${businessZone().label}）` : column.label}
          {column.explain && <Explain label={`${column.label}说明`} content={column.explain} side="top" align="start" />}
        </Th>
      ))}</tr></thead>
      <tbody>
        {rows.map((row, index) => (
          <Tr key={row.id != null && row.bizNo != null ? `${row.id}:${row.bizNo}` : `${asText(row.id ?? row.bizNo ?? row.orderNo ?? row.depositNo ?? row.withdrawalNo ?? row.instanceNo, "row")}-${index}`} selected={selected === index} onOpen={() => onOpen(index)}>
            {columns.map((column, index) => <Td key={column.label} align={column.align} sticky={column.end ? "end" : undefined} fit={index === last}>{column.cell(row)}</Td>)}
          </Tr>
        ))}
      </tbody>
    </Table>
  );
}

/** 分区页签内的一块：缺的不显示，读取失败只替换这一块（C1-V02、C1-S04）；照详情样板平铺排，不再套一层折叠壳。 */
function Block({ id, title, sub, note, noteTitle, section, actions, failure, failureRetry, sectionRetry, issue, issueTone = "warn", reloading, live, span2, side, children }: {
  id?: string;
  title: string;
  sub?: ReactNode;
  note?: ReactNode;
  noteTitle?: string;
  section: User360Section | null | undefined;
  actions?: ReactNode;
  failure?: ReactNode;
  failureRetry?: { onRetry: () => void; retrying?: boolean; label?: string };
  sectionRetry?: { detail: string; onRetry: () => void; retrying: boolean };
  issue?: string;
  issueTone?: StateTone;
  reloading?: boolean;
  live?: ReactNode;
  span2?: boolean;
  side?: boolean;
  children: ReactNode;
}) {
  if (!section) return null;
  const failed = !!failure || sectionFailed(section);
  const body = failure
    ? <BlockState state="error" compact title={`${title}加载失败`} detail={failure} onRetry={failureRetry?.onRetry} retrying={failureRetry?.retrying} retryLabel={failureRetry?.label} />
    : sectionFailed(section)
      ? sectionRetry
        ? <BlockState state="error" compact title={`${title}加载失败`} detail={sectionRetry.detail}
            onRetry={() => { if (!sectionRetry.retrying) sectionRetry.onRetry(); }} retrying={reloading} />
        : <BlockState state="error" compact title={`${title}加载失败`} onRetry={WHOLE_PAGE_RETRY.onRetry} retryLabel={WHOLE_PAGE_RETRY.label} />
      : <>{children}{note && <p className="ud-note" title={noteTitle}>{note}</p>}</>;
  const cls = ["ud-blk", span2 && "ud-span2", side && "ud-side"].filter(Boolean).join(" ");
  return (
    <section id={id} className={cls} aria-busy={reloading || undefined}>
      <div className="ud-blk-hd">
        <h3>{title}</h3>
        {!reloading && failed && <StatusTag tone="danger">加载失败</StatusTag>}
        {!reloading && !failed && issue && <StatusTag tone={issueTone}>{issue}</StatusTag>}
        {!failed && !reloading && sub && <span className="ud-blk-sub">{sub}</span>}
        {actions && <span className="ud-blk-end">{actions}</span>}
      </div>
      {body}
      {live}
    </section>
  );
}

/** 资产流向舱底部的「最近一笔」行（照 archetype-detail.html .recent）：金额统一两位小数（完整原值放 title / aria-label），时间永不收缩截断，超长状态折到下一行弱显示（look F1）；资金页签与下表同笔时只留状态与入口（DP-61 / review F07）。 */
function RecentRow({ label, rawAmount, asset, time, status, tone, openLabel, scopeTitle, hideAmount, onOpen, note }: {
  label: string;
  rawAmount?: unknown;
  asset?: unknown;
  time?: ReactNode;
  status?: ReactNode;
  tone?: StateTone;
  openLabel?: string;
  scopeTitle?: string;
  hideAmount?: boolean;
  onOpen?: () => void;
  note?: string;
}) {
  if (note !== undefined) {
    return (
      <div className="ud-recent">
        <span className="ud-rk" title={scopeTitle}>{label}</span>
        <span className="rd-weak">{note}</span>
      </div>
    );
  }
  const vnd = String(asset ?? "USDT").toUpperCase() === "VND";
  const unit = vnd ? "₫" : assetText(asset ?? "USDT");
  const raw = typeof rawAmount === "number" && Number.isFinite(rawAmount) ? String(rawAmount) : typeof rawAmount === "string" ? rawAmount.trim() : "";
  const fmt = raw ? formatUniformAmount(raw, vnd ? 0 : 2) : null;
  const fullLabel = fmt ? (unit ? `${fmt.full} ${unit}` : fmt.full) : "—";
  return (
    <button type="button" className="ud-recent ud-recent-btn" aria-label={openLabel} onClick={onOpen}>
      <span className="ud-recent-body">
        <span className="ud-recent-main">
          <span className="ud-rk" title={scopeTitle}>{label}</span>
          {hideAmount ? (
            <span className="ud-recent-ref" title={fullLabel !== "—" ? `同下方明细（${fullLabel}），点此查看单笔详情` : "同下方明细，点此查看单笔详情"}>见下方明细</span>
          ) : (
            <span className="ud-tn" title={fullLabel} aria-label={fullLabel}>
              {fmt ? fmt.text : "—"}
              {fmt && unit && <> <span className="ud-tu">{unit}</span></>}
            </span>
          )}
          <span className="ud-rt">{time}</span>
        </span>
        {status && <span className="ud-recent-st"><StatusTag tone={tone ?? "done"}>{status}</StatusTag></span>}
      </span>
      <span className="ud-chev" aria-hidden><ChevronRight size={14} /></span>
    </button>
  );
}

/** 页签内成对的小汇总（照 archetype-detail.html .vals）：第 2 层浅色无框条 + 内部竖向细分隔线。 */
function Values({ rows }: { rows: readonly (readonly [ReactNode, ReactNode])[] }) {
  return <dl className="ud-vals">{rows.map(([label, value], index) => <div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

type DetailTabId = "security" | "funds" | "devices" | "team" | "records";
const DETAIL_TABS: readonly DetailTabId[] = ["security", "funds", "devices", "team", "records"];
const DETAIL_ANCHOR_TABS = new Map<string, DetailTabId>([
  ["hub-payment-methods", "security"],
  ["hub-deposit", "funds"],
  ["hub-withdrawal", "funds"],
  ["hub-devices", "devices"],
  ["hub-referral", "team"],
  ["hub-engagement", "team"],
  ["hub-orders", "records"],
]);
function parseDetailTab(value: string | null | undefined): DetailTabId | null {
  return value && (DETAIL_TABS as readonly string[]).includes(value) ? value as DetailTabId : null;
}

function supportReturnPath(value: string) {
  if (!value.startsWith("/service/")) return;
  const url = new URL(value, "https://console.invalid");
  if (url.origin === "https://console.invalid" && url.pathname.startsWith("/service/")) {
    return url.pathname + url.search + url.hash;
  }
}

export default function UserDetailPage() {
  const session = useAdminAuth((state) => state.session);
  const authEpoch = useAdminAuth((state) => state.authEpoch);
  const pathname = usePathname();
  const supportScope = pathname?.startsWith("/service/customers/") === true;
  const canReadNotificationEvidence = !supportScope && (session?.role === "superadmin"
    || (!!session?.authorities.includes("user_c1hub_read") && !!session?.authorities.includes("platform_a4_read")));
  const [notificationEvidence, setNotificationEvidence] = useState<{ userKey: string; authEpoch: number; id: number } | null>(null);
  const hasC1Write = session?.role === "superadmin" || !!session?.authorities.includes("user_c1hub_write");
  const hasC2Write = session?.role === "superadmin" || !!session?.authorities.includes("user_c2_write");
  const canWriteC1 = !supportScope && hasC1Write;
  const canCorrectNotificationTime = canReadNotificationEvidence && canWriteC1
    && (session?.role === "superadmin" || !!session?.authorities.includes("platform_a4_write"));
  const canWriteC2 = !supportScope && hasC2Write;
  const canProposeRestore = !!session?.authorities.includes("device_e5_write") && !!session?.authorities.includes("platform_a2_proposal_create");
  const canReleasePayment = session?.role === "superadmin" || !!session?.authorities.includes("user_c5_payment_password_release");
  const reach = useReach();
  const canReadC2 = reach("/users/actions", "user_c2_read");
  const canReadC3 = reach("/users/assets", "user_c3_read");
  const canReadC5 = reach("/users/security", "user_c5_read");
  const canReadC6 = reach("/users/reg-risk", "user_c6_read");
  const canReadD2 = reach("/finance/withdrawals");
  const canReadD4 = reach("/finance/ledger", "finance_d4_read");
  const canReadK4 = reach("/risk/scoring");
  const canReadA2 = reach("/platform/audit", "platform_a2_read");
  const canOpenRobotAdmin = reach("/users/robots");
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const userKey = params?.id?.trim() ?? "";
  const requestedReturnTo = searchParams?.get("returnTo") ?? "";
  const conversationNo = searchParams?.get("conversationNo")?.trim() ?? "";
  const returnPath = requestedReturnTo.split(/[?#]/, 1)[0];
  const sourceReturnLabel = returnPath === "/overview/risk-radar" && reach(returnPath) ? "返回风险提醒"
    : returnPath === "/risk/scoring" && canReadK4 ? "返回风险评分规则"
    : returnPath === "/finance/recon" && reach(returnPath, "finance_d1_read") ? "返回充值与收款对账" : null;
  const parentRoute = (supportScope ? /^\/service\/customers\/\d+$/ : /^\/users\/search\/U?\d+$/i).test(returnPath);
  const parentDetail = parentRoute && reach(returnPath, supportScope ? ["service_m1_read", "service_m3_read"] : "user_c1hub_read");
  const analysisRoute = teamTabType(returnPath);
  const fromAnalysis = analysisRoute === (supportScope ? "customerTeam" : "userTeam") && reach(returnPath);
  const canSeeHome = useCanSeeHome();
  const home = supportScope && canSeeHome && !conversationNo && supportHomeReturnHref(requestedReturnTo);
  const returnTo = home || (fromAnalysis ? requestedReturnTo
    : parentRoute || analysisRoute ? parentDetail ? requestedReturnTo : supportScope ? "/service/overview" : "/users/search"
    : supportScope ? conversationNo ? `/service/sessions?conversationNo=${encodeURIComponent(conversationNo)}` : supportReturnPath(requestedReturnTo) ?? "/service/overview"
    : sourceReturnLabel || returnPath === "/users/search" || returnPath.startsWith("/users/search/") ? requestedReturnTo : "/users/search");
  const returnLabel = home ? "返回今日概览" : fromAnalysis ? "返回团队分析" : parentDetail ? supportScope ? "返回完整客户档案" : "返回用户详情"
    : supportScope ? conversationNo && !parentRoute ? "返回原会话" : "返回工作台" : sourceReturnLabel ?? "返回用户列表";
  const back = returnTo === "/service/overview" && !reach(returnTo, "service_m1_read") ? undefined
    : <Link href={returnTo} prefetch={false} onNavigate={fromAnalysis && session
    ? () => returnFromProfile(session.adminId, pathname, returnTo) : undefined}><ArrowLeft size={14} aria-hidden /> {returnLabel}</Link>;
  const pageName = supportScope ? "完整客户档案" : "用户详情";
  const selectedTab = parseDetailTab(searchParams?.get("tab") ?? searchParams?.get("section"));
  const readKey = `${adminShellSessionKey(session, authEpoch)}|${supportScope}|${userKey}`;
  const currentReadKey = useRef(readKey), requestGeneration = useRef(0), loadedKey = useRef("");
  currentReadKey.current = readKey;
  const displayRequest = useRef<AbortController | null>(null);
  const visitGeneration = useRef(0);
  const [detailKey, setDetailKey] = useState("");
  const [detail, setDetail] = useState<TeamProfile | null>(null);
  const scoped = supportScope || (session?.supportScopedReader ?? session?.role === "support");
  // 切换页签或改名单条件不重新消费来源。账号、权限、入口、用户变化才开启另一次查看。
  const teamEligible = scoped ? !!session?.authorities.includes("service_customer_team_read") : !!session && userTeamQualification(session) !== false;
  const growthEligible = teamEligible && (scoped || !!session && userTeamQualification(session) === true);
  const teamRoute = `${pathname}${searchParams?.size ? `?${searchParams}` : ""}`;
  const visit = useMemo(() => createTeamVisit(session?.adminId ?? 0, scoped, teamRoute),
    [readKey, session?.adminId, scoped, pathname, requestedReturnTo]);
  const growthScope = supportScope ? "support" : "c1";
  const { growth: growthCapability } = useCapabilities(growthScope, !!userKey && growthEligible && !visit.revoked);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [writeResult, setWriteResult] = useState<{ key: string; text: string; tone: StateTone } | null>(null);
  const writeResultRef = useRef<HTMLDivElement>(null);
  const shownWriteResult = useRef<typeof writeResult>(null);
  useEffect(() => {
    if (writeResult?.key !== readKey || shownWriteResult.current === writeResult) return;
    // 等确认框把焦点还给入口后，再把结果带进视口。切回时不再定位上次的结果。
    const timer = window.setTimeout(() => {
      shownWriteResult.current = writeResult;
      writeResultRef.current?.scrollIntoView({ block: "center" });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [writeResult, readKey]);
  const [denied, setDenied] = useState(false);
  /** 最近一次读用户资料是否被拒（403 等）：写成功后回读失败时，提示要按页面实际给的入口写。 */
  const readDenied = useRef(false);
  const referralRequest = useRef<AbortController | null>(null);
  const loginSecurityRequest = useRef<AbortController | null>(null);
  const [loginSecurityRetrying, setLoginSecurityRetrying] = useState(false);
  const referralTopBeforeRetry = useRef<number | null>(null);
  const [referralRetrying, setReferralRetrying] = useState(false);
  const [referralError, setReferralError] = useState<string | null>(null);
  const [readAt, setReadAt] = useState<number | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [actionPending, setActionPending] = useState<string | null>(null);
  const [paymentWriteBusy, setPaymentWriteBusy] = useState(false);
  const [notificationWriteBusy, setNotificationWriteBusy] = useState(false);
  const writeBusy = actionPending !== null || paymentWriteBusy || notificationWriteBusy;
  const [paymentMethods, setPaymentMethods] = useState<UserPaymentMethodPage | null>(null);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [includeUnbound, setIncludeUnbound] = useState(false);
  const [paymentPageSize, setPaymentPageSize] = useState(10);
  const [paymentPage, setPaymentPage] = useState(1);
  const [sessionPageSize, setSessionPageSize] = useState(5);
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionStatusFilter, setSessionStatusFilter] = useState<SessionStatusFilter>("ALL");
  const [loginListChoice, setLoginListChoice] = useState<{ key: string; view: LoginListView }>({ key: "", view: "devices" });
  const chosenLoginListView = loginListChoice.key === readKey ? loginListChoice.view : undefined;
  const { pageNum: loginDevicesPage, pageSize: loginDevicesPageSize } = loginDevicesPagination(searchParams);
  const [requestedEarningsPage, setEarningsPage] = useState(1);
  const [earningsPageSize, setEarningsPageSize] = useState(20);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  // 撤销告警按全部支付方式算（含已解绑、含别的页），不跟着列表的筛选和翻页走。
  const [revokeScan, setRevokeScan] = useState<UserPaymentMethod[] | null>(null);
  const [revokeScanFailed, setRevokeScanFailed] = useState(false);
  const paymentReadSeq = useRef(0);
  // 表里现在画的是哪个条件读到的行：换了条件、新的还在读时，表格先占位，不显示旧条件的行（03 ST-32）。
  const [paymentShownKey, setPaymentShownKey] = useState("");
  const [paymentSecurity, setPaymentSecurity] = useState<{ state: PaymentSecurityState; pending: boolean; reading: boolean }>({ state: "loading", pending: false, reading: true });
  const tabListRef = useRef<HTMLDivElement>(null);
  const tabIds = useTabIds();
  /** 后台操作记录展开全部时记下是哪个用户、哪个账号的，换人后回到前 5 条。 */
  const [auditAllKey, setAuditAllKey] = useState("");
  const [selection, setRecord] = useState<{ kind: RecordKind; row: JsonRecord; latest?: boolean } | null>(null);
  const [pendingCommands, setPendingCommands] = useState<C1Command[]>([]);
  const [pendingNotes, setPendingNotes] = useState<Record<string, string>>({});
  /** 最近一次查询原操作查到的结论，收起时就写在这一行（RecoveryItem.result）。 */
  const [pendingFound, setPendingFound] = useState<Partial<Record<string, "checking" | "error" | "none" | "PROCESSING" | "FAILED" | "UNKNOWN" | "REJECTED" | "PROCESSED">>>({});
  const [, refreshDeviceRetryWindow] = useState(0);
  /** 最近一次查到的原回包：结案框按它给结论（closureKnown）。 */
  const [pendingOutcomes, setPendingOutcomes] = useState<Record<string, FundInvestigationOutcome>>({});
  const [closingCommand, setClosingCommand] = useState<C1Command | null>(null);
  const [corrections, setCorrections] = useState<PendingCorrection[]>([]);
  const [releasing, setReleasing] = useState<C1Command | null>(null);
  const [actionConfirm, setActionConfirm] = useState<null | {
    kind: C1CommandKind;
    briefKind: OperatorBriefKind;
    action: string;
    /** 框上的短标题，对象写在 facts 里；action 照旧记进操作记录（VS-101）。 */
    title: string;
    detail: string;
    amplifies?: boolean;
    facts: ReactNode;
    confirmLabel: string;
    confirmTone?: "danger";
    /** 提交后这里收不回来：标题下再加「不能撤销」（VS-106）。 */
    irreversible?: boolean;
    statedBrief: { impact: string; check: string };
    run: (reason: string) => Promise<void>;
  }>(null);

  const onPaymentSecurity = useCallback((state: PaymentSecurityState, pending: boolean, _summary: string, reading: boolean) => setPaymentSecurity({ state, pending, reading }), []);

  const stopReferralRetry = useCallback(() => {
    referralRequest.current?.abort();
    referralRequest.current = null;
    setReferralRetrying(false);
  }, []);
  const stopLoginSecurityRetry = useCallback(() => {
    loginSecurityRequest.current?.abort();
    loginSecurityRequest.current = null;
    setLoginSecurityRetrying(false);
  }, []);
  const denyRead = useCallback((message: string) => {
    requestGeneration.current++;
    visitGeneration.current++;
    paymentReadSeq.current++;
    displayRequest.current?.abort();
    visit.clear();
    loadedKey.current = "";
    stopReferralRetry();
    stopLoginSecurityRetry();
    setReferralError(null);
    setDetailKey(readKey);
    setDetail(null);
    setReadAt(null);
    setFundRead(null);
    setPendingCommands([]); setCorrections([]);
    setPaymentMethods(null); setPaymentError(null); setRevokeScan(null); setRevokeScanFailed(false);
    setActionConfirm(null); setNotificationEvidence(null); setRecord(null);
    setClosingCommand(null); setReleasing(null); setWriteResult(null);
    readDenied.current = true;
    setDenied(true);
    setError(message);
    setLoading(false);
  }, [readKey, stopReferralRetry, stopLoginSecurityRetry, visit]);
  const denyLoginDevicesRead = useCallback(() => denyRead(supportScope ? CUSTOMER_READ_DENIED : USER_READ_DENIED), [denyRead, supportScope]);
  const revokeTeam = useCallback(() => {
    visit.clear();
    visit.revoked = true;
    setDetail(current => current && withDetailTeam(current, { mode: "NO_ACCESS" }));
    setNotificationEvidence(null);
    setRecord(null);
    announcePermissionDenied("无权查看");
  }, [visit]);
  const restartTeam = useCallback(() => {
    visit.resetPage();
    setDetail(current => current && withDetailTeam(current, { mode: "UPDATING" }));
  }, [visit]);
  const readProfile = useCallback(async (active: () => boolean, signal?: AbortSignal) => {
    let next: TeamProfile;
    const growth = growthEligible && !visit.revoked ? currentGrowthCapability(growthScope) : undefined;
    signal?.throwIfAborted();
    try {
      next = await fetchTeamProfile(userKey, supportScope, teamEligible && !visit.revoked ? visit.version : undefined, signal, growth);
    } catch (error) {
      const { kind } = teamReadFailure(error);
      if (!active()) throw error;
      if (growth && (kind === "support-forbidden" || kind === "user-forbidden")) {
        revokeTeam();
        next = await fetchTeamProfile(userKey, supportScope, undefined, signal);
      } else {
        if (kind !== "changed" || visit.changing) throw error;
        restartTeam();
        next = await fetchTeamProfile(userKey, supportScope, undefined, signal, growth);
      }
    }
    if (!active()) return next;
    // 名单拒读后，整档重核期间仍不能靠旧权限或旧投影重新打开。
    if (visit.revoked || !teamEligible) {
      next = withDetailTeam(next, { mode: "NO_ACCESS" });
    }
    const projection = next.detailTeam;
    if (projection.mode === "NO_ACCESS" || projection.mode === "OUT_OF_SCOPE") {
      if (projection.mode === "NO_ACCESS" && visit.version && loadedKey.current === readKey && !visit.revoked) {
        announcePermissionDenied("无权查看");
      }
      visit.clear();
    }
    if (projection.mode !== "ERROR") {
      visit.version = "publication" in projection ? projection.publication.teamVersion ?? undefined : undefined;
      visit.updated = visit.changing && projection.mode === "READY";
      visit.changing = false;
    }
    return next;
  }, [userKey, supportScope, teamEligible, growthEligible, growthScope, visit, restartTeam, revokeTeam, readKey]);
  const handleProfileDenial = useCallback((error: unknown) => {
    const failure = teamReadFailure(error);
    if (failure.kind === "out-of-scope") {
      denyRead("客户不在你的范围");
      return true;
    }
    if (failure.kind === "user-missing" || !supportScope && (failure.status === 200 ? failure.apiCode : failure.status) === 404) {
      denyRead(failure.kind === "user-missing" ? ADMIN_ERROR_MESSAGES.USER_NOT_FOUND : displayAdminReadError(error));
      setDenied(false);
      return true;
    }
    const denial = inviteesDenial(error);
    if (denial === "session") return true;
    if (!denial) return false;
    announcePermissionDenied({ silent: true });
    denyRead(supportScope ? CUSTOMER_READ_DENIED : displayAdminReadError(error));
    return true;
  }, [supportScope, denyRead]);

  const load = useCallback(async (source: "entry" | "refresh" | "verify" = "refresh") => {
    if (currentReadKey.current !== readKey) return;
    displayRequest.current?.abort();
    // 写后核对独立发出，不绑定显示周期。切回时各区块的 effect 本身会重连，不再用 reloadTick 读第二次。
    displayRequest.current = source === "verify" ? null : new AbortController();
    const signal = displayRequest.current?.signal;
    const generation = ++requestGeneration.current;
    const active = () => generation === requestGeneration.current && currentReadKey.current === readKey && !signal?.aborted;
    stopReferralRetry();
    stopLoginSecurityRetry();
    setLoading(true);
    setError(null);
    setDenied(false);
    readDenied.current = false;
    setActionConfirm(null); setClosingCommand(null); setReleasing(null);
    if (source !== "entry" || loadedKey.current !== readKey || supportScope) {
      setNotificationEvidence(null); setRecord(null);
    }
    // 换用户、换账号先清旧资料（C1-H02）。同一份档案重显不重置各区块的页码和筛选。
    if (loadedKey.current !== readKey) {
      setPaymentPage(1); setSessionPage(1); setEarningsPage(1);
      setReferralError(null);
      setDetail(null);
      paymentReadSeq.current++;
      setPaymentMethods(null); setPaymentLoading(false); setPaymentError(null);
      setRevokeScan(null); setRevokeScanFailed(false);
      setPaymentSecurity({ state: "loading", pending: false, reading: true });
    }
    setDetailKey(readKey);
    if (!userKey) {
      setDetail(null);
      setError("用户标识缺失，已停止加载");
      setLoading(false);
      return false;
    }
    // 首开与信号并行；主动重读才重试失败的信号，成功的结果沿用到权限变化。
    if (source !== "entry" && growthEligible && !visit.revoked && currentGrowthCapability(growthScope) === "failed") {
      void readGrowthCapability(growthScope, true);
    }
    try {
      const next = await readProfile(active, signal);
      if (active()) {
        loadedKey.current = readKey;
        setDetail(next);
        setReferralError(null);
        setReadAt(Date.now());
        if (source !== "entry") setReloadTick((tick) => tick + 1);
        return true;
      }
    } catch (err) {
      if (active()) {
        if (handleProfileDenial(err)) return false;
        if (loadedKey.current === readKey && source !== "verify" && !supportScope) {
          if (visit.changing) setDetail(current => current && withDetailTeam(current, { mode: "ERROR" }));
          setError(displayAdminReadError(err));
        } else if (supportScope && visit.changing && loadedKey.current === readKey) {
          setDetail(current => current && withDetailTeam(current, { mode: "ERROR" }));
          setReferralError(displayAdminReadError(err));
        } else {
          loadedKey.current = "";
          setDetail(null);
          setReferralError(null);
          setPaymentMethods(null);
          setError(displayAdminReadError(err));
        }
      }
    } finally {
      if (active()) setLoading(false);
    }
    return false;
  }, [userKey, readKey, readProfile, handleProfileDenial, visit, stopReferralRetry, stopLoginSecurityRetry, growthEligible, growthScope, supportScope]);

  const retryLoginSecurity = async () => {
    if (loading || referralRequest.current || loginSecurityRequest.current || loadedKey.current !== readKey) return;
    const controller = new AbortController();
    loginSecurityRequest.current = controller;
    const active = () => loginSecurityRequest.current === controller && currentReadKey.current === readKey && !controller.signal.aborted;
    setLoginSecurityRetrying(true);
    try {
      const next = await readProfile(active, controller.signal);
      if (!active()) return;
      if (next.detailTeam.mode === "NO_ACCESS") { setNotificationEvidence(null); setRecord(null); }
      else setRecord((current) => current?.kind === "session" || current?.kind === "member" ? null : current);
      setDetail((current) => current && replaceLoginSecurityFields(withDetailTeam(current, next.detailTeam, next), {
        sessions: next.sessions,
        sessionsStatus: next.sessionsStatus,
        acquisitionStatus: next.acquisitionStatus,
        acquisition: next.acquisition,
        summary: replaceLoginSecurityFields(current.summary ?? {}, {
          activeSessionCount: next.summary?.activeSessionCount,
          onlineSessionCount: next.summary?.onlineSessionCount,
          onlineSessionCountStatus: next.summary?.onlineSessionCountStatus,
        }),
      }));
    } catch (error) {
      if (!active()) return;
      if (!handleProfileDenial(error) && visit.changing) {
        setDetail(current => current && withDetailTeam(current, { mode: "ERROR" }));
        setReferralError(displayAdminReadError(error));
      }
    } finally {
      if (active()) stopLoginSecurityRetry();
    }
  };

  const retryReferral = async (changed = false) => {
    if (loading || (!changed && writeBusy) || referralRequest.current || loadedKey.current !== readKey) return;
    stopLoginSecurityRetry();
    const controller = new AbortController();
    if (changed) restartTeam();
    referralRequest.current = controller;
    const generation = requestGeneration.current;
    const active = () => generation === requestGeneration.current && currentReadKey.current === readKey && !controller.signal.aborted;
    setReferralRetrying(true);
    try {
      const next = await readProfile(active, controller.signal);
      if (!active()) return;
      referralTopBeforeRetry.current = referralHeading()?.getBoundingClientRect().top ?? null;
      setRecord(current => current?.kind === "member" ? null : current);
      if (next.detailTeam.mode === "NO_ACCESS") { setNotificationEvidence(null); setRecord(null); }
      setDetail(current => current && withDetailTeam(current, next.detailTeam, next));
      setReferralError(null);
    } catch (error) {
      if (!active() || handleProfileDenial(error)) return;
      if (detail?.detailTeam.mode !== "LEGACY" || visit.changing) {
        setDetail(current => current && withDetailTeam(current, { mode: "ERROR" }));
      }
      setReferralError(displayAdminReadError(error));
    } finally {
      if (active()) {
        referralRequest.current = null;
        setReferralRetrying(false);
      }
    }
  };

  // 基础档案先显示。只有尚未带增长读取的已发布团队需要同版补读，不重启资金、登录等整档读取。
  const supplementTeam = useEffectEvent(() => { void retryReferral(); });
  useEffect(() => {
    if (growthCapability !== "supported" || detailKey !== readKey || loading || writeBusy || referralRetrying || loginSecurityRetrying) return;
    if (detail?.detailTeam.mode === "READY" && detail.detailTeam.publication.growthCapability !== "supported") supplementTeam();
  }, [growthCapability, detailKey, readKey, detail, loading, writeBusy, referralRetrying, loginSecurityRetrying]);

  useLayoutEffect(() => {
    // Activity 重显：先锁住写入口。原命令留存，但上次的「查无」和结案依据不能跨次使用。
    setPendingFound({}); setPendingOutcomes({}); setPendingNotes({});
    void load("entry");
    return () => {
      // 再显示的第一轮 effect 就要等待档案的团队版本，不能先按旧版本发一次名单请求。
      setLoading(true);
      visitGeneration.current++;
      displayRequest.current?.abort();
      referralRequest.current?.abort();
      loginSecurityRequest.current?.abort();
      paymentReadSeq.current++;
    };
  }, [load]);

  useEffect(() => {
    if (!supportScope) return;
    const revoke = (event: Event) => {
      const detail = (event as CustomEvent<{ customerId?: string; conversationNo?: string }>).detail ?? {};
      if (detail.customerId && detail.customerId !== userKey || !detail.customerId && detail.conversationNo && detail.conversationNo !== conversationNo) return;
      denyRead(CUSTOMER_READ_DENIED);
    };
    window.addEventListener("support-scope-invalidated", revoke);
    return () => window.removeEventListener("support-scope-invalidated", revoke);
  }, [supportScope, userKey, conversationNo, denyRead]);

  const profile: User360Profile | null = detail?.profile ?? null;
  const isRobot = Boolean(detail?.robot || profile?.robot);
  const paymentMethodsApplicable = !supportScope && !isRobot;
  const summary: User360Summary = detail?.summary ?? {};
  const userId = profile?.id ?? summary.userId;
  const c3UserId = typeof userId === "string" || (typeof userId === "number" && Number.isSafeInteger(userId)) ? String(userId) : "";
  const userNo = asText(profile?.userNo ?? summary.userNo);
  const robotAdminHref = canOpenRobotAdmin && userNo !== "—" ? `/users/robots/${encodeURIComponent(userNo)}` : null;
  const nickname = asText(profile?.nickname, "用户详情");
  const displayNickname = userNicknameText(nickname, profile?.phoneMasked);
  const reportTabRead = useContext(PageTabDetailRead);
  useEffect(() => {
    if (!pathname) return;
    const path = tabPath(pathname);
    if (detailKey !== readKey || loading) reportTabRead(path, { state: "loading" });
    else if (denied) reportTabRead(path, { state: "denied" });
    else if (error || !profile || !c3UserId) reportTabRead(path, { state: "error" });
    else reportTabRead(path, { state: "ready", objectId: c3UserId, code: userNo,
      nickname: profile.nickname?.trim() ? displayNickname : undefined });
  }, [pathname, detailKey, readKey, loading, denied, error, c3UserId, userNo, profile, displayNickname, reportTabRead]);
  const hasDetail = detail !== null;
  const staleWriteReason = error || sectionFailed(profile) || (detail?.detailTeam.mode === "LEGACY" && referralError) ? STALE_PROFILE_WRITE_BLOCK : undefined;
  const profileWriteBlockedReason = loading || referralRetrying ? PROFILE_REREAD_BLOCK : staleWriteReason;
  const paymentSecurityPort = useMemo(() => {
    if (detailKey !== readKey || !hasDetail || !c3UserId || isRobot) return null;
    return supportScope ? paymentSecurityPorts.support(c3UserId) : paymentSecurityPorts.global(c3UserId);
  }, [detailKey, readKey, hasDetail, c3UserId, supportScope, isRobot]);
  // P13：资金权限独立于 /360 的旧账单和资金记录权限。
  const [fundReadState, setFundRead] = useState<{ key: string; summary?: SupportFundSummary; absent?: true; denied?: true; error?: string } | null>(null);
  const canReadFunds = detailKey === readKey && hasDetail && !isRobot && (supportScope
    ? Boolean(c3UserId && detail?.financial)
    : userNo !== "—" && canReadC1Funds(session?.role ?? "", session?.authorities ?? []));
  const fundKey = `${readKey}|${c3UserId}|${userNo}`;
  const [fundReload, setFundReload] = useState(0);
  const [fundLoading, setFundLoading] = useState(false);
  useLayoutEffect(() => {
    if (!canReadFunds) return;
    const controller = new AbortController();
    setFundLoading(true);
    (supportScope ? supportEnhancements.fundSummary(c3UserId, controller.signal) : fetchC1FundSummary(userNo, controller.signal))
      .then(summary => { if (!controller.signal.aborted) setFundRead(summary ? { key: fundKey, summary } : { key: fundKey, absent: true }); })
      .catch(error => {
        if (controller.signal.aborted) return;
        if (!supportScope && isUsersRouteAbsent(error)) { setFundRead({ key: fundKey, absent: true }); return; }
        const { kind } = teamReadFailure(error);
        if (supportScope ? supportCustomerNotFound(error) : kind === "out-of-scope" || kind === "user-missing") {
          setFundRead(null);
          denyRead(supportScope ? CUSTOMER_READ_DENIED : USER_READ_DENIED);
          return;
        }
        const status = error instanceof UsersRequestError ? usersErrorStatus(error)
          : error instanceof SupportClientError ? error.status === 200 ? error.apiCode : error.status : undefined;
        if (status === 403) { setFundRead({ key: fundKey, denied: true }); return; }
        setFundRead({ key: fundKey, error: supportContractReadError(error) ?? displayAdminReadError(error) });
      }).finally(() => { if (!controller.signal.aborted) setFundLoading(false); });
    return () => controller.abort();
  }, [canReadFunds, supportScope, c3UserId, fundKey, reloadTick, fundReload, denyRead, userNo]);
  // 只用这位客户、这次授权读到的概要，换客户、换账号时不先露出上一位的数。
  const fundRead = canReadFunds && fundReadState?.key === fundKey ? fundReadState : null;
  const status = asText(profile?.status ?? summary.status, "UNKNOWN").toUpperCase();
  // 机器人不进风控（PRD §6.5）：详情不显示风险分、风险档和风险案件，区块只叫「资产」（copy.md 15b）。
  const shownRisk = isRobot ? undefined : detail?.risk;
  const riskAuthorityReady = shownRisk?.sourceStatus === "READY";
  const rawRiskScore = riskAuthorityReady ? shownRisk?.effectiveScore : null;
  const hasRiskScore = rawRiskScore !== null && rawRiskScore !== undefined && rawRiskScore !== "";
  const riskScore = asNumber(rawRiskScore);
  const riskBand = riskAuthorityReady
    ? asText(shownRisk?.bandLabel, hasRiskScore ? riskBandFromScore(riskScore) : "—")
    : "—";
  // 风险档以后端的档为准，档位线可配置，前端不用分数重算；后端没给档时的兜底和账户操作页共用。
  const riskTone = riskBandTone(riskBand);
  const nonActive = status !== "ACTIVE" && status !== "UNKNOWN";
  const adminKey = String(session?.adminId ?? "");

  const syncPending = useCallback(() => {
    // 存储层只给出当前账号提交的记录，换人不清。
    const live = c3UserId ? c1UserCommands.list().map(c1Command).filter((command) => command.userId === c3UserId
      && (command.legacy ? hasPersistedPendingCommandOwner(adminKey) : command.adminKey === adminKey)) : [];
    setPendingCommands(live);
    setCorrections(adminKey ? pendingCorrections(adminKey, [userKey, c3UserId, profile?.userNo ?? ""]) : []);
  }, [c3UserId, adminKey, userKey, profile?.userNo]);
  useEffect(() => { syncPending(); }, [syncPending]);
  useEffect(() => {
    const now = Date.now();
    const timers = pendingCommands.filter(command => !command.legacy
      && pendingFound[command.commandKey] === "none" && command.expiresAt > now)
      .map(command => window.setTimeout(() => refreshDeviceRetryWindow(value => value + 1), command.expiresAt - now));
    return () => timers.forEach(timer => window.clearTimeout(timer));
  }, [pendingCommands, pendingFound]);

  const loadPaymentMethods = useCallback(async (verify = false) => {
    if (!paymentMethodsApplicable || detailKey !== readKey || !userId) return;
    // 连着切筛选会并发读：只认最后一次，旧回包不覆盖当前条件、不提前结束加载（03 ST-27、ST-32）。
    const seq = ++paymentReadSeq.current;
    setPaymentLoading(true);
    // 任一读取明确说用户不存在或已移出范围，不等另一条读取结束。
    const readPage = (unbound: boolean, page: number, size: number) => fetchUserPaymentMethods(userId, unbound, page, size).catch(error => {
      const { kind } = teamReadFailure(error);
      if (seq === paymentReadSeq.current && (kind === "out-of-scope" || kind === "user-missing")) handleProfileDenial(error);
      throw error;
    });
    const scan = async () => {
      const all: UserPaymentMethod[] = [];
      for (let page = 1; ; page += 1) {
        const next = await readPage(true, page, 50);
        if (!verify && seq !== paymentReadSeq.current) return [];
        all.push(...next.items);
        if (next.items.length === 0 || all.length >= next.total) return all;
      }
    };
    const [listed, scanned] = await Promise.allSettled([readPage(includeUnbound, paymentPage, paymentPageSize), scan()]);
    if (seq !== paymentReadSeq.current) return;
    if (listed.status === "fulfilled") {
      setPaymentMethods(listed.value); setPaymentShownKey(`${userId}|${includeUnbound}|${paymentPage}|${paymentPageSize}`); setPaymentError(null);
    } else {
      setPaymentMethods(null); setPaymentError(displayAdminReadError(listed.reason));
    }
    setRevokeScan(scanned.status === "fulfilled" ? scanned.value : null);
    setRevokeScanFailed(scanned.status === "rejected");
    setPaymentLoading(false);
  }, [includeUnbound, paymentPage, paymentPageSize, userId, paymentMethodsApplicable, detailKey, readKey, handleProfileDenial]);

  useLayoutEffect(() => { void loadPaymentMethods(); }, [loadPaymentMethods, reloadTick]);

  const canReadSessions = detailKey === readKey && Array.isArray(detail?.sessions);
  const sessions = useMemo(() => asArray(detail?.sessions), [detail?.sessions]);
  const loginDevices = useLoginDevices({
    scope: canReadSessions ? readKey : null,
    userKey,
    pageNum: loginDevicesPage,
    pageSize: loginDevicesPageSize,
    reloadTick,
    onOutOfScope: denyLoginDevicesRead,
  });
  // 后端下发最近最多 50 条会话样本（含 REVOKED）。默认只渲染最近一页，筛选或换用户回第 1 页。
  const filteredSessions = useMemo(() => {
    if (sessionStatusFilter === "ALL") return sessions;
    return sessions.filter((row) => asText(row.status, "").toUpperCase() === sessionStatusFilter);
  }, [sessionStatusFilter, sessions]);
  const sessionPageCount = Math.max(1, Math.ceil(filteredSessions.length / sessionPageSize));
  // 会话重读后条数变少时，页码收回到现有末页（ST-13），表体和分页用同一个页码。
  const currentSessionPage = Math.min(sessionPage, sessionPageCount);
  const visibleSessions = useMemo(
    () => filteredSessions.slice((currentSessionPage - 1) * sessionPageSize, currentSessionPage * sessionPageSize),
    [filteredSessions, currentSessionPage, sessionPageSize],
  );
  const earningsRecords = useMemo(() => asArray(detail?.earnings?.records), [detail?.earnings?.records]);
  const auditEntries = useMemo(() => toAuditEntries(detail?.audit), [detail?.audit]);
  // 超过 5 条只先列最近 5 条，其余收在「查看全部」后面（VS-109）；和时间线同样按时间排，再取前 5 条。
  const auditRecent = useMemo(() => [...auditEntries].sort((a, b) => parseBusinessTime(b.at) - parseBusinessTime(a.at)).slice(0, 5), [auditEntries]);
  // 不看 paymentLoading：换条件后的第一帧读取还没开始，也不能画旧条件的行。
  const paymentConditionStale = paymentShownKey !== `${userId}|${includeUnbound}|${paymentPage}|${paymentPageSize}`;
  const methods = useMemo(() => paymentConditionStale ? [] : paymentMethods?.items ?? [], [paymentConditionStale, paymentMethods]);
  const unfinishedRevokes = useMemo(() => (revokeScan ?? []).filter(revokeUnfinished), [revokeScan]);
  const devices = useMemo(() => asArray(detail?.devices?.records), [detail?.devices?.records]);
  const deposits = useMemo(() => asArray(detail?.deposits?.records), [detail?.deposits?.records]);
  const withdrawals = useMemo(() => asArray(detail?.withdrawals?.records), [detail?.withdrawals?.records]);
  const members = useMemo(() => asArray(detail?.referral?.members), [detail?.referral?.members]);
  const engagement = useMemo(() => asArray(detail?.engagement?.records), [detail?.engagement?.records]);
  const exchangeRows = useMemo(() => asArray(detail?.financial?.exchangeRows), [detail?.financial?.exchangeRows]);
  const notifications = useMemo(() => asArray(detail?.notifications?.records), [detail?.notifications?.records]);
  const orders = useMemo(() => asArray(detail?.commerce?.orders), [detail?.commerce?.orders]);
  // Aliases feed the existing detail facts. No confirmation time, chain or risk facts are invented.
  const latestDeposit: JsonRecord | null = detail?.latestDepositStatus === "READY" && detail.latestDeposit ? {
    ...detail.latestDeposit, depositNo: detail.latestDeposit.bizNo, asset: detail.latestDeposit.currency,
    channel: DEPOSIT_SOURCE[detail.latestDeposit.sourceType] ?? "其他充值", statusLabel: DEPOSIT_STATUS[asText(detail.latestDeposit.status, "").toUpperCase()] ?? "状态待核实",
  } : null;
  const latestWithdrawal: JsonRecord | null = detail?.latestWithdrawalStatus === "READY" && detail.latestWithdrawal ? {
    ...detail.latestWithdrawal, withdrawalNo: detail.latestWithdrawal.bizNo, asset: detail.latestWithdrawal.currency,
  } : null;

  /** 结果未知时转成页面上方的待确认条，这个对象在确认前不能再操作（OP-93）。做法同提现审核的 sendCommand。 */
  /** 结果提示里的设备写「设备名 · 尾号」（BUG-643，复审 F06）：按 deviceId 从这次读到的设备明细取；取不到时用标签，旧记录的标签存的是完整编号，只写尾号。 */
  const deviceSourceBlock = (deviceId?: number, sourceChannel?: string) =>
    isGiftCodeTrial(sourceChannel) || isGiftCodeTrial(devices.find(row => asNumber(row.id) === deviceId)?.sourceChannel)
      ? GIFT_CODE_TRIAL_REASON : undefined;
  const deviceResult = (command: C1CommandInput) => {
    const row = devices.find((item) => asNumber(item.id) === command.deviceId);
    const instance = asText(row?.instanceNo, "");
    if (row && instance && instance !== "—") return [asText(row.name, ""), `尾号 ${instance.slice(-6)}`].filter((text) => text && text !== "—").join(" · ");
    const { identity } = deviceLabel(command);
    return identity === "—" || identity.includes("尾号 ") || command.legacy ? identity : `尾号 ${identity.slice(-6)}`;
  };
  /** 查询原操作、核查结案的结论提示用的对象：设备操作写「动作 · 设备名 · 尾号」，旧记录也不露完整编号；其余照存的标签。 */
  const resultLabel = (command: C1CommandInput) => command.kind === "replace" || command.kind === "recycle" ? `${deviceLabel(command).action} · ${deviceResult(command)}` : command.label;
  const busyReason = loading || referralRetrying ? PROFILE_REREAD_BLOCK : actionPending ? `正在执行：${actionPending}` : undefined;
  const paymentRereading = paymentLoading || !paymentError && paymentConditionStale;
  const paymentReadBlock = paymentRereading ? "正在加载支付方式，读完再操作"
    : paymentError || revokeScanFailed || !paymentMethods || !revokeScan ? STALE_PROFILE_WRITE_BLOCK : undefined;
  const commandBlock = (kind: C1CommandKind) => busyReason ?? staleWriteReason ?? (
    kind === "unbind" || kind === "rebind" ? paymentReadBlock
      : (kind === "replace" || kind === "recycle") && (!detail?.devices || sectionFailed(detail.devices)) ? STALE_PROFILE_WRITE_BLOCK : undefined
  );
  const execute = async (command: C1CommandInput) => {
    if (isRobot) return;
    if (String(useAdminAuth.getState().session?.adminId) !== command.adminKey) throw new Error("COMMAND_INVESTIGATION_FORBIDDEN");
    const blocked = commandBlock(command.kind);
    if (blocked) throw new Error(blocked);
    if (command.kind === "replace" || command.kind === "recycle") {
      const block = deviceSourceBlock(command.deviceId, command.sourceChannel);
      if (block) throw new Error(block);
    }
    const slot = commandSlot(command);
    const saved = c1UserCommands.list().find(record => record.fingerprint === slot && record.adminKey === command.adminKey);
    const retained = saved?.commandKey;
    const commandKey = retained ?? `${COMMAND_PREFIX[command.kind]}-${crypto.randomUUID()}`;
    c1UserCommands.remember(slot, commandKey, { ...command, rejection: undefined,
      commandOrigin: retained ? saved?.commandOrigin : userDetailCommandOrigin(command) });
    if (!c1UserCommands.isDurablyStored(slot, commandKey)) {
      if (!retained) c1UserCommands.forget(slot, commandKey);
      throw new Error("浏览器存不下这次操作，没有提交。换一个窗口再试。");
    }
    setActionPending(command.label);
    try {
      let nextNickname = "";
      try {
        if (command.kind === "nickname") nextNickname = (await resetUserNickname(command.userId, command.nickname ?? "", command.reason, command.operator, commandKey)).nickname;
        if (command.kind === "unbind") await unbindUserPaymentMethod(command.userId, command.methodId ?? 0, command.version ?? 0, command.reason, command.operator, commandKey);
        if (command.kind === "rebind") await notifyUserPaymentMethodRebind(command.userId, command.methodId ?? 0, command.version ?? 0, command.reason, command.operator, commandKey);
        if (command.kind === "replace" || command.kind === "recycle") await executeUserDeviceTradein(command.userId, command.deviceId ?? 0, command.kind, command.reason, command.operator, commandKey, command.sourceChannel);
      } catch (cause) {
        const unknown = outcomeUnknown(cause);
        // 新号被明确拒绝才丢号。结果未知必须保号；重试的是原命令时，明确失败也证明不了原命令的结果，继续保留。
        if (!unknown && !retained) c1UserCommands.forget(slot, commandKey);
        syncPending();
        if (unknown) {
          toast.warn("结果未知，不要重复操作", "到页面上方查询原操作，或按原操作重试。");
          return;
        }
        if (isPermissionDenied(cause)) throw cause;
        const message = `${COMMAND_FAILURE[command.kind]}：${displayAdminError(cause)}`;
        if (cause instanceof Error) {
          cause.message = message;
          throw cause;
        }
        throw new Error(message);
      }
      c1UserCommands.forget(slot, commandKey);
      syncPending();
      const text = command.kind === "nickname" ? `昵称已重置为 ${userNicknameText(nextNickname, profile?.phoneMasked)}`
        : command.kind === "unbind" ? "支付方式已从 UVEL 账户解绑"
        : command.kind === "rebind" ? "换绑通知已进入推送队列"
        : `${deviceLabel(command).action}已执行：${deviceResult(command)}`;
      setWriteResult({ key: readKey, text, tone: "ok" });
      if (command.kind === "unbind") {
        if (!includeUnbound) { setIncludeUnbound(true); setPaymentPage(1); } else await loadPaymentMethods(true);
      } else if (command.kind === "rebind") await loadPaymentMethods(true);
      // 无权限页没有「重试」，被拒时只说现在看不了（复审 I01-403）。
      else if (!await load("verify") && currentReadKey.current === readKey) setWriteResult({ key: readKey, text: readDenied.current ? `${text}。这个账号现在没有查看${supportScope ? "这位客户" : "这个用户"}的权限，资料没有刷新。` : `${text}。资料刷新失败，点「重试」后核对。`, tone: "warn" });
    } finally {
      setActionPending(null);
    }
  };

  // 先查原结果，明确查不到才开放「按原操作重试」（OP-93 第 7 条），设备和账户操作一样。
  const pendingRetryBlock = (command: C1Command) => {
    if (isDeviceCommand(command) && deviceSourceBlock(command.deviceId, command.sourceChannel)) return GIFT_CODE_TRIAL_REASON;
    if (isExplicitRejection(command.rejection)) return "重试被明确拒绝";
    const result = pendingFound[command.commandKey];
    // 已经查到的说清是哪种情况，不把「查到了别的结论」说成「还没查」。
    return result === undefined ? CHECK_RESULT_FIRST : result === "checking" ? "正在查询原操作" : result === "error" ? "查询失败，稍后再查"
      : result === "PROCESSING" ? "原操作还在执行，稍后再查" : result === "none" ? undefined : "已查到原结果，按这一行的说明处理";
  };
  const clearPendingFound = (commandKey: string) => {
    setPendingFound(current => ({ ...current, [commandKey]: undefined }));
  };

  /** 按原操作重试：同命令号、同内容、同理由，不接受新输入（OP-94）。只有成功才解除待确认。过期和查不到都不解除（OP-96、OP-153）。 */
  const retryPending = async (command: C1Command) => {
    if (isRobot || command.legacy || command.expiresAt <= Date.now() || commandBlock(command.kind) || pendingRetryBlock(command)) return;
    if (isDeviceCommand(command) ? !canWriteC2 : !canWriteC1) return;
    if (!c1UserCommands.isDurablyStored(command.fingerprint, command.commandKey)) {
      setPendingNotes((current) => ({ ...current, [command.fingerprint]: "本机存储里查不到原操作，这次没有发送。到操作记录与审批核对，原记录继续保留。" }));
      return;
    }
    clearPendingFound(command.commandKey);
    try {
      await execute(command);
    } catch (cause) {
      setPendingNotes((current) => ({ ...current, [command.fingerprint]: `重试没有成功：${cause instanceof Error ? cause.message : "原因未知"} 这说明不了原操作的结果，原记录继续保留。` }));
      const refusal = isExplicitRejection(cause) ? cause as { status: number; reasonCode?: string; backendMessage?: string } : undefined;
      c1UserCommands.remember(command.fingerprint, command.commandKey, { ...command,
        rejection: refusal && { status: refusal.status, reasonCode: refusal.reasonCode, backendMessage: refusal.backendMessage } });
      syncPending();
    }
  };

  /** 重试被拒后，人核实过原操作的结果才解除。只放开这个对象的本地锁，不发请求，后端仍按现在的状态校验。 */
  const releasePending = (command: C1Command) => {
    if (profileWriteBlockedReason) return;
    c1UserCommands.forget(command.fingerprint, command.commandKey);
    syncPending();
    setReleasing(null);
    toast.success("已解除原操作记录，后台的结果和锁定不变");
  };

  /** 先按原请求查原结果，查到确定结论才解除并告诉运营结果；查不出结论再读回现在的值，变了也可能是别人改的，待确认保留（OP-93、OP-95）。 */
  const verifyPending = async (command: C1Command) => {
    if (busyReason || pendingFound[command.commandKey] === "checking") return;
    const generation = visitGeneration.current;
    setPendingFound(current => ({ ...current, [command.commandKey]: "checking" }));
    const result = await queryUserDetailCommand(command).catch(() => null);
    if (generation !== visitGeneration.current) return;
    if (String(useAdminAuth.getState().session?.adminId) !== (command.adminKey || adminKey)) {
      clearPendingFound(command.commandKey);
      return;
    }
    if (result?.settled) {
      clearPendingFound(command.commandKey);
      c1UserCommands.forget(command.fingerprint, command.commandKey);
      syncPending(); setActionConfirm(null); setReleasing(null);
      const status = result.receipt?.originalStatus;
      toast.success(resultLabel(command), status === "CONFIRMED_NOT_EXECUTED" ? "核查确认没有执行，记录已解除，可以重新发起。"
        : status === "CONFIRMED_SUCCEEDED" ? "核查确认已执行，记录已解除，不要再做一次。" : status === "CONFIRMED_REJECTED" ? SETTLED_REJECTED : "原操作已执行，记录已解除，不要再做一次。");
      await load("verify"); await loadPaymentMethods(true);
      return;
    }
    const refreshed = await load();
    if (generation !== visitGeneration.current) return;
    const status = result?.receipt?.originalStatus;
    const found = !result ? "error" : !result.receipt ? "none" : status === "PROCESSING" || status === "FAILED" || status === "UNKNOWN" ? status
      : receiptRejected(result.receipt) ? "REJECTED" : "PROCESSED";
    setPendingFound((current) => ({ ...current, [command.commandKey]: found }));
    if (result) setPendingOutcomes((current) => ({ ...current, [command.commandKey]: { receipt: result.receipt } }));
    if (refreshed) setPendingNotes((current) => ({ ...current, [command.fingerprint]: "已重读现在的值，记录继续保留。" }));
  };

  /** 核查结案：按原请求号交后端核对证据（同 A3、A4、D7）；结了案才解除，没结案的按新查到的结论显示。 */
  const closePending = async (command: C1Command, evidence: FundCommandEvidence) => {
    if (isRobot) return;
    if (profileWriteBlockedReason) throw new Error(profileWriteBlockedReason);
    const generation = visitGeneration.current;
    const result = await queryUserDetailCommand(command, evidence);
    if (String(useAdminAuth.getState().session?.adminId) !== (command.adminKey || adminKey)) return;
    if (generation !== visitGeneration.current && !result.settled) return;
    setPendingOutcomes((current) => ({ ...current, [command.commandKey]: { receipt: result.receipt } }));
    setClosingCommand(null);
    if (result.settled) {
      c1UserCommands.forget(command.fingerprint, command.commandKey);
      syncPending();
      const status = result.receipt?.originalStatus;
      toast.success(resultLabel(command), status === "CONFIRMED_NOT_EXECUTED" ? "核查确认没有执行，记录已解除，可以重新发起。"
        : status === "CONFIRMED_REJECTED" ? SETTLED_REJECTED : "核查确认已执行，记录已解除，不要再做一次。");
      await load("verify"); await loadPaymentMethods(true);
      return;
    }
    const status = result.receipt?.originalStatus;
    setPendingFound((current) => ({ ...current, [command.commandKey]: !result.receipt ? "none" : status === "PROCESSING" || status === "FAILED" || status === "UNKNOWN" ? status
      : receiptRejected(result.receipt) ? "REJECTED" : "PROCESSED" }));
  };

  const nicknameBlock = pendingCommands.some((command) => command.kind === "nickname") ? "重置昵称的结果未知，先到页面上方核对" : busyReason ?? staleWriteReason;
  const methodBlock = (method: UserPaymentMethod) => pendingCommands.some((command) => command.methodId === method.id)
    ? "这张卡有结果未知的操作，先到页面上方核对"
    : commandBlock("unbind");
  const deviceBlock = (deviceId: number) => deviceSourceBlock(deviceId) ?? (pendingCommands.some((command) => command.deviceId === deviceId) ? "这台设备有结果未知的操作，先到页面上方核对" : commandBlock("recycle"));

  const openNicknameReset = () => {
    if (isRobot || nicknameBlock) return;
    setActionConfirm({ kind: "nickname", briefKind: "record",
    action: `重置昵称 · ${displayNickname}`,
    title: "重置昵称",
    detail: "系统会生成一个不含手机号等个人信息的新昵称，替换当前昵称。",
    amplifies: false,
    facts: <Facts><Fact k="操作对象">{displayNickname} · <span data-mono>{userNo}</span></Fact><Fact k="昵称"><Change from={displayNickname} to="系统生成的新昵称，提交后才知道" /></Fact></Facts>,
    confirmLabel: "确认重置，立即生效",
    statedBrief: { impact: "立即替换这个用户的昵称，结果会记录在操作记录中。", check: "核对操作对象，理由写清依据或工单号。" },
    run: (reason) => execute({ kind: "nickname", label: `重置昵称 · ${displayNickname}`, adminKey, userId: c3UserId, reason, operator: currentAdminOperator(), nickname }),
  });
  };
  const openUnbind = (method: UserPaymentMethod) => {
    if (isRobot || methodBlock(method) || method.trialGuard) return;
    setActionConfirm({ kind: "unbind", briefKind: "record",
    action: `解绑支付方式 · 尾号 ${method.last4}`,
    title: "解绑支付方式",
    detail: "解绑后立即停止作为默认支付方式；若它是默认卡，系统会改用其他已绑定方式作默认。",
    amplifies: false,
    facts: <Facts><Fact k="操作对象">{displayNickname} · <span data-mono>{userNo}</span></Fact><Fact k="支付方式">{method.brand} ···· {method.last4} · {method.provider}</Fact><Fact k="默认卡">{method.isDefault ? "是，系统会改用其他已绑定方式作默认" : "否"}</Fact></Facts>,
    confirmLabel: "确认解绑，立即生效",
    confirmTone: "danger",
    irreversible: true,
    statedBrief: { impact: "立即解绑，这张卡要用户自己重新绑定。支付商那边的撤销另外处理，完成前这张卡仍可能被扣款。", check: "核对卡的尾号和用户，理由写清依据或工单号。" },
    run: (reason) => execute({ kind: "unbind", label: `解绑支付方式 · 尾号 ${method.last4}`, adminKey, userId: c3UserId, reason, operator: currentAdminOperator(), methodId: method.id, version: method.version }),
  });
  };
  const openDeviceAction = (device: JsonRecord, operation: "replace" | "recycle") => {
    if (isRobot || isGiftCodeTrial(device.sourceChannel)) return;
    const deviceId = asNumber(device.id);
    if (deviceBlock(deviceId)) return;
    const instance = asText(device.instanceNo);
    // 结果提示和「正在执行」写「动作 · 设备名 · 尾号」，不露 PG- 这类前缀（TX-05、BUG-643）；待确认条对象格只写其中的设备名和尾号，动作写进同一行的结论（见 recoveryItems）。完整编号在悬停里。只改新写入的记录，旧记录照原样显示。
    const deviceText = [asText(device.name, ""), instance && instance !== "—" ? `尾号 ${instance.slice(-6)}` : ""].filter((text) => text && text !== "—").join(" · ") || "—";
    setActionConfirm({ kind: operation, briefKind: "record",
      action: operation === "replace" ? `回收并记录置换 · ${asText(device.instanceNo)}` : `设备回收 · ${asText(device.instanceNo)}`,
      title: operation === "replace" ? "回收并记录置换" : "设备回收",
      detail: operation === "replace"
        ? "这台设备回收并离线，同时记一张已完成的置换单。不发新设备，不退钱，也不给用户发通知。"
        : "这台设备回收并离线，不留置换单。不退钱，也不给用户发通知。",
      amplifies: false,
      facts: <Facts>
        <Fact k="操作对象">{displayNickname} · <span data-mono>{userNo}</span></Fact>
        {/* 和设备明细表同一套取值：设备名和规格、编号尾号，完整编号在悬停里（TX-05，不露 PG- 这类前缀）；确认框值列窄，来源不写，一行放得下。 */}
        <Fact k="设备"><span title={instance || undefined}>{[asText(device.name, ""), formatC1DeviceTier(device.productTier)].filter((text) => text && text !== "—").join(" · ") || "—"}{instance && <> · 编号尾号 <span data-mono>{instance.slice(-6)}</span></>}</span></Fact>
        <Fact k="状态"><Change from={formatC1DeviceStatus(device.status)} to="已回收，离线" /></Fact>
        {operation === "replace" && <Fact k="置换单">新增一张已完成的，只作记录</Fact>}
        <Fact k="收益">正在跑的任务作废、不发收益，已到账的不扣回</Fact>
        <Fact k="资金和新设备">不退款，不发新设备</Fact>
        <Fact k="用户通知">不发通知</Fact>
      </Facts>,
      confirmLabel: operation === "replace" ? "确认回收并记录置换，立即生效" : "确认回收，立即生效",
      confirmTone: "danger",
      irreversible: operation === "replace" || phoneDevice(device),
      statedBrief: { impact: operation === "replace" ? "和设备回收的差别：多记一张已完成的置换单，留下这次置换的记录；回收后不能撤销。部分设备有任务没结束时系统会拒绝，按提示处理。" : phoneDevice(device) ? "和回收并记录置换的差别：不留置换单。这是手机，后台不提供手机的撤销回收，回收后不能撤销。部分设备有任务没结束时系统会拒绝，按提示处理。" : "和回收并记录置换的差别：不留置换单；回收错了可以申请撤销回收。部分设备有任务没结束时系统会拒绝，按提示处理。", check: "核对设备编号尾号和用户，理由写清依据或工单号。" },
      run: (reason) => execute({ kind: operation, label: `${operation === "replace" ? "回收并记录置换" : "设备回收"} · ${deviceText}`, adminKey, userId: c3UserId, reason, operator: currentAdminOperator(), deviceId, deviceStatus: asText(device.status), sourceChannel: asText(device.sourceChannel, "") }),
    });
  };

  const selectTab = useCallback((next: DetailTabId) => {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  }, []);
  const locate = useCallback((group: DetailTabId, anchor?: string) => {
    selectTab(group);
    window.requestAnimationFrame(() => {
      if (window.location.pathname === pathname) detailSection(`#${anchor ?? "ud-sec-panel"}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [selectTab, pathname]);

  const withdrawalExceptions = withdrawals.filter((row) => withdrawalTone(row) === "danger").length;
  const withdrawalsWaiting = withdrawals.filter((row) => withdrawalTone(row) === "warn").length;
  const orderExceptions = orders.filter((row) => orderTone(row) === "danger").length;
  const deviceExceptions = devices.filter(deviceAbnormal).length;
  const securityPresent = !!detail?.sessions || !!paymentSecurityPort || paymentMethodsApplicable;
  const fundsPresent = !!(detail?.deposits || detail?.withdrawals || detail?.account || detail?.financial);
  const devicesPresent = !!(detail?.devices || detail?.earnings);
  const teamPresent = !!(detail?.referral || detail?.engagement || detail?.vrank);
  const recordsPresent = !!(detail?.notifications || detail?.commerce || detail?.audit);
  const tabPresent = { security: securityPresent, funds: fundsPresent, devices: devicesPresent, team: teamPresent, records: recordsPresent };
  const activeTab = selectedTab && tabPresent[selectedTab] ? selectedTab : DETAIL_TABS.find((id) => tabPresent[id]) ?? null;
  const rawLedger = detail?.ledger as JsonRecord | null | undefined;
  const ledger = useMemo(() => detailKey === readKey && !supportScope && !isRobot && detail?.financial
    ? readC1LedgerSummary(userKey, userNo, rawLedger, detail.earnings) : undefined,
    [detailKey, readKey, supportScope, isRobot, userKey, userNo, detail?.financial, rawLedger, detail?.earnings]);
  const ledgerUnread = !!detail?.financial && !ledger && (rawLedger?.view === "SUMMARY" || !Array.isArray(rawLedger?.rows));
  const earningsTotal = ledger?.earningsTotal ?? earningsRecords.length;
  const earningsPage = ledger ? Math.min(requestedEarningsPage, Math.max(1, Math.ceil(earningsTotal / earningsPageSize))) : requestedEarningsPage;
  const earningsRead = useDetailLedger(ledger, "EARNINGS", activeTab === "devices" && !!detail?.earnings && !sectionFailed(detail.earnings),
    handleProfileDenial, readKey, earningsPage, earningsPageSize);
  const exchangeRead = useDetailLedger(ledger, "EXCHANGE", activeTab === "funds" && !sectionFailed(detail?.financial),
    handleProfileDenial, readKey);
  const earningsUnread = ledgerUnread || earningsRead.failed;
  const exchangeUnread = ledgerUnread || exchangeRead.failed;
  const visibleEarnings = ledger ? earningsRead.rows : earningsRecords.slice((earningsPage - 1) * earningsPageSize, earningsPage * earningsPageSize);
  const exchanges = ledger ? exchangeRead.rows : exchangeRows;
  const stakingTotal = ledger?.stakingTotal ?? (Array.isArray(detail?.financial?.stakingLedgerRows) ? detail.financial.stakingLedgerRows.length : undefined);
  const recordRows: Record<RecordKind, JsonRecord[]> = {
    session: visibleSessions, payment: methods, deposit: deposits, topup: latestDeposit ? [latestDeposit] : [], withdrawal: withdrawals, device: devices,
    earning: earningsRead.previous ?? visibleEarnings, exchange: exchangeRead.previous ?? exchanges,
    member: members, engagement, notification: notifications, order: orders,
  };
  const selectedRows = selection?.latest ? (latestWithdrawal ? [latestWithdrawal] : []) : selection ? recordRows[selection.kind] : [];
  const index = selection ? selectedRows.findIndex(row => sameRecord(selection.kind, selection.row, row)) : -1;
  const record = selection && index >= 0 ? { ...selection, index } : null;
  if (selection && !record) setRecord(null);
  // 有明确的页签或分区时用网址参数。工单锚点只在首次进入时使用，等支付方式读完再定位（C1-L07）。
  const layoutReady = detailKey === readKey && !!detail && (!paymentMethodsApplicable || !!paymentMethods || !!paymentError);
  useEffect(() => {
    if (!layoutReady) return;
    const { searchParams: params, hash } = new URL(window.location.href);
    if (params.has("tab") || params.has("section")) return;
    const anchor = hash.slice(1);
    const group = DETAIL_ANCHOR_TABS.get(anchor);
    if (group && detailSection(`#${anchor}`)) locate(group, anchor);
  }, [layoutReady, readKey, searchParams, locate]);
  const failedSection = (...sections: (User360Section | null | undefined)[]) => sections.some(sectionFailed);
  // 能看登录安全的角色 sessions 总在，这时 security 是空就是这一项读失败了，后端把它写成 false，不能当没问题（DP-65）。
  const securityUnread = !!detail?.sessions && detail.security == null;
  // 登录记录没读到（后端 sessionsStatus=FAILED，B271）：写读取失败，不画「暂无登录记录」，在线登录设备也不写 0（ST-34）。
  const sessionsFailed = !!detail?.sessions && detail.sessionsStatus === "FAILED";
  const securityAlert = paymentSecurity.state === "exception" || paymentSecurity.pending || summary.locked === true || unfinishedRevokes.length > 0;
  // 支付方式重读在途时不算失败（03 ST-30）：读完仍失败才回到失败。
  const paymentFailed = !!paymentError && !paymentLoading;
  const revokeFailed = revokeScanFailed && !paymentLoading;
  const onlineCountStatus = canReadSessions ? summary.onlineSessionCountStatus : undefined;
  const onlineCount = canReadSessions ? summary.onlineSessionCount : undefined;
  const onlineSummary = resolveOnlineSessionSummary({
    status: onlineCountStatus,
    count: onlineCount,
    // 旧版后端没给全量在线数时，登录记录又没读到（B271）就不写样本数。
    legacyCountText: sessionsFailed ? "—" : numberLabel(summary.activeSessionCount),
  });
  const onlineCountFailed = Boolean(detail?.sessions && onlineSummary.failed);
  const securityFailed = !!paymentSecurityPort && paymentSecurity.state === "failed" || paymentFailed || revokeFailed || securityUnread || sessionsFailed || onlineCountFailed;
  const latestFundsFailed = detail?.latestDepositStatus === "ERROR" || detail?.latestWithdrawalStatus === "ERROR";
  const fundsFailed = failedSection(detail?.deposits, detail?.withdrawals, detail?.financial, detail?.account) || exchangeUnread || latestFundsFailed;
  const fundsAlert = withdrawalExceptions + withdrawalsWaiting > 0;
  const devicesFailed = failedSection(detail?.devices, detail?.earnings) || earningsUnread && !!detail?.earnings;
  const devicesAlert = deviceExceptions > 0;
  const referralRetry = { onRetry: () => { referralFocus.arm(); void retryReferral(); }, retrying: referralRetrying || loading || writeBusy, rereading: referralRetrying };
  const team = useDetailTeam({
    visit, route: teamRoute, projection: detailKey === readKey ? detail?.detailTeam : undefined, selected: activeTab === "team",
    pending: loading || referralRetrying, identity: readKey, userKey, userNo, nickname, support: supportScope, scoped, growthCapability,
    onFailure(failure) {
      if (currentReadKey.current !== readKey || loadedKey.current !== readKey) return;
      if (failure.kind === "changed") {
        void retryReferral(true);
      } else if (failure.kind === "out-of-scope") {
        if (supportScope) {
          visit.clear();
          setDetail(current => current && withDetailTeam(current, { mode: "OUT_OF_SCOPE" }));
        } else denyRead("客户不在你的范围");
      } else if (failure.kind === "user-missing") {
        denyRead(ADMIN_ERROR_MESSAGES.USER_NOT_FOUND);
        setDenied(false);
      } else if (failure.kind === "support-forbidden" || failure.kind === "user-forbidden") {
        revokeTeam();
        void load();
      }
    },
  });
  const legacyTeam = team.mode === "LEGACY";
  const referralSourceFailed = legacyTeam ? sectionFailed(detail?.referral) : team.mode === "ERROR";
  const counts: CountsView = referralSourceFailed ? { kind: "absent" }
    : legacyTeam && referralError ? { kind: "failed", reason: referralError, ...referralRetry }
    : team.counts?.status === "PARTIAL" ? { kind: "partial", ...referralRetry }
    : team.counts && team.counts.status !== "AVAILABLE" ? { kind: "failed", reason: ADMIN_ERROR_MESSAGES.INVITATION_RESPONSE_INVALID, ...referralRetry }
    : referralCountsView(detail?.referral, referralRetry);
  const countsAlert = team.mode === "RELATION_ERROR" || team.mode === "OUT_OF_SCOPE" || counts.kind === "anomaly" || counts.kind === "partial" || counts.kind === "failed";
  const referralFocus = useCountsRetryFocus(referralRetrying, counts.kind === "ready");
  const inviter = inviterDetailView(detail?.profile?.inviter, supportScope, reach);
  const teamFailed = referralSourceFailed || team.canList && !!team.members.error || failedSection(detail?.engagement, detail?.vrank);
  const recordsFailed = failedSection(detail?.notifications, detail?.commerce);
  const failedPushCount = asNumber(detail?.notifications?.failedPushCount);
  const recordsAlert = failedPushCount > 0 || orderExceptions > 0 || corrections.length > 0;
  useLayoutEffect(() => {
    const previousTop = referralTopBeforeRetry.current;
    referralTopBeforeRetry.current = null;
    if (previousTop === null) return;
    const heading = referralHeading();
    const scroller = heading?.closest("main");
    if (heading && scroller) scroller.scrollTop += heading.getBoundingClientRect().top - previousTop;
  }, [detail]);

  const notice = error && detail && readAt !== null
    ? { tone: "warn" as const, text: `以下是 ${businessStamp(readAt)}（${businessZone().label}）的数据，刷新失败。${error}` }
    : writeResult?.key === readKey ? writeResult : null;
  const writeResultNotice = notice && <div ref={writeResultRef}><Notice tone={notice.tone}>{notice.text}</Notice></div>;
  if (detailKey !== readKey || loading && !detail) {
    return (
      <RdPage>
        <PageHeader title={pageName} back={back} />
        {/* 和下面失败时同一个 key：重试时这一块不卸下重挂，焦点留在这一块（BUG-710）。 */}
        <BlockState key="profile-read" state="loading" title="正在加载…" />
        {writeResultNotice}
      </RdPage>
    );
  }

  if (error && !detail) {
    return (
      <RdPage>
        <PageHeader title={pageName} back={back} />
        {writeResultNotice}
        {/* 无权限卡也用同一个 key：重试回 403 时这一块不卸下，焦点留在这张卡上，不掉到整页外框（BUG-746）。 */}
        {denied
          ? <BlockState key="profile-read" state="denied" title="无权限访问" detail={error} />
          : <BlockState key="profile-read" retryKey="page-1330" state="error" title={`${supportScope ? "客户资料" : "用户详情"}加载失败`} detail={error} onRetry={() => void load()} afterRetryFocus={PROFILE_FIRST_BLOCK} />}
      </RdPage>
    );
  }

  if (!profile || !detail) {
    return (
      <RdPage>
        <PageHeader title={pageName} back={back} />
        <BlockState retryKey="page-1339" state="error" title="客户资料加载失败，请重新加载。" onRetry={() => void load()} />
      </RdPage>
    );
  }

  /** 汇总是后端能核对到的小计，不保证覆盖全部历史（后端 fieldStatuses 写 PARTIAL）。第二行放最近一笔，「已核对小计」收进问号。 */
  const usdtTotals = asArray(detail.financial?.byCurrency).find((row) => row.currency === "USDT")?.fieldStatuses as JsonRecord | undefined;
  const fundTotalValue = (field: string, value: unknown) => {
    const status = usdtTotals?.[field];
    const amount = amountValue(value);
    if (status !== undefined && status !== "READY" && status !== "PARTIAL") return "—";
    // The display projection confirms a zero with a decimal string and a READY field.
    return amount === "0" && (typeof value !== "string" || status !== "READY") ? "—" : amount;
  };
  const requestedWithdrawal = fundTotalValue("processingWithdrawalPrincipalTotal", summary.withdrawRequestedUsd);
  /** 客服范围：USDT 的资金概要（B153）。读不准、没读到时写「—」，原因进问号（F01）。 */
  const fundUsdt: SupportFundCurrencySummary | undefined = fundRead?.summary?.currencies.find((row) => row.currency === "USDT");
  /** 资金用新口径（B153 / B164 单客概要）：客服入口一直是；非客服入口读到新接口时是，旧后端（接口不存在）退回原口径。 */
  const newFunds = canReadFunds && (supportScope || !fundRead?.absent);
  const showFundSummary = Boolean(fundRead?.summary);
  const fundUvt = fundRead?.summary?.currencies.find((row) => row.currency === "UVT");
  const fundKnown = (...keys: string[]) => Boolean(fundUsdt) && keys.every((key) => fundUsdt!.fieldStatuses[key] === "READY" || fundUsdt!.fieldStatuses[key] === "PARTIAL");
  /** 单项无权限写「无权限」（ST-39，VS-11 不带数字的文字档），不写「—」、不另说原因。 */
  const fundMoney = (value: string | null | undefined, ...keys: string[]) => fundKnown(...keys) && value != null ? amountDisplay(value) : fundRead?.denied || keys.some((key) => fundUsdt?.fieldStatuses[key] === "FORBIDDEN") ? "无权限" : "—";
  /** 单项原值（用于统一 2 位小数展示与完整精度 title）；无权限或读不到时走 placeholder。 */
  const fundRaw = (value: string | null | undefined, ...keys: string[]) => fundKnown(...keys) && value != null ? value : null;
  const fundPlaceholder = (value: string | null | undefined, ...keys: string[]) => fundKnown(...keys) && value != null ? undefined : fundRead?.denied || keys.some((key) => fundUsdt?.fieldStatuses[key] === "FORBIDDEN") ? "无权限" : "—";
  const fundWhy = (...keys: string[]) => !fundRead ? "正在加载资金…" : fundRead.absent ? "这里暂时看不到资金。" : fundRead.error ? `资金没有加载出来：${fundRead.error}` : !fundUsdt ? "暂时无法确认。" : fundReasonText(keys.map((key) => fundUsdt.reasons[key]).find(Boolean));
  const supportDeposit = fundMoney(fundUsdt?.deposit.total, "deposit.total", "deposit.count");
  const hasDepositSplit = newFunds && fundUsdt?.deposit.walletTotal != null && fundUsdt?.deposit.directPurchaseTotal != null;
  const supportWalletDeposit = hasDepositSplit ? fundMoney(fundUsdt?.deposit.walletTotal, "deposit.total", "deposit.count") : "—";
  const supportDirectPurchase = hasDepositSplit ? fundMoney(fundUsdt?.deposit.directPurchaseTotal, "deposit.total", "deposit.count") : "—";
  const supportWithdrawal = fundMoney(fundUsdt?.withdrawal.principal, "withdrawal.principal", "withdrawal.count");
  const supportUnfinished = fundMoney(fundUsdt?.unfinished.principal, "unfinished.count", "unfinished.principal");
  const unknownWithdrawals = fundUsdt?.unfinished.unknownCount ?? 0;
  /** 提现中第二行：笔数和「另 n 笔状态未知」；只有状态未知的单时写「n 笔状态未知」；确证 0 不写（V20）。 */
  const unfinishedLine = !fundUsdt || supportUnfinished === "无权限" ? undefined : supportUnfinished !== "—"
    ? fundUsdt.unfinished.count === 0 && unknownWithdrawals === 0 ? undefined : `${fmtNum(fundUsdt.unfinished.count ?? 0)} 笔${unknownWithdrawals > 0 ? ` · 另 ${fmtNum(unknownWithdrawals)} 笔状态未知` : ""}`
    : unknownWithdrawals > 0 ? `${fmtNum(unknownWithdrawals)} 笔状态未知` : undefined;
  /** 这一项的状态是 UNKNOWN：值写「—」，问号里先说这一项暂时无法核对，不猜原因（R12）；整份读取失败照旧用页面上方的提示。 */
  const unknownNote = (field: string) => usdtTotals?.[field] === "UNKNOWN" && <p>这一项暂时无法核对。</p>;
  const depositLatestScope = "最近一笔：按发起时间取最新的一笔充值或直付购机，链上、银行卡支付、银行转账、直付购机和国际卡都算，待付款和失败的也算。";
  const withdrawalLatestScope = "最近一笔：按创建时间取最新的一笔提现，各种状态都算，不受下面列表条数限制。";
  const depositIsPartial = !newFunds && usdtTotals?.creditedDepositTotal === "PARTIAL";
  const withdrawalIsPartial = !newFunds && usdtTotals?.successfulWithdrawalPrincipalTotal === "PARTIAL";
  const depositExplainTitle = newFunds
    ? [
        supportDeposit === "—" ? fundWhy("deposit.total", "deposit.count") : "已入账的累计入金合计，包含钱包充值和外部直付购机（直付购机按用户折后实付本金计算，不含折扣与支付手续费）。",
        detail.deposits ? depositLatestScope : "",
      ].filter(Boolean).join("\n")
    : [
        usdtTotals?.creditedDepositTotal === "UNKNOWN" ? "这一项暂时无法核对。" : "",
        "能核对到的已确认充值与直付购机小计（直付购机按用户折后实付本金计算，不含折扣与支付手续费），不保证覆盖这个用户的全部历史，也不是下面列出的那些相加。读不到时写「—」，不算 0。",
        depositIsPartial ? "这次只核对到一部分，这是已核对的小计。" : "",
        detail.deposits ? depositLatestScope : "",
      ].filter(Boolean).join("\n");
  const withdrawalExplainTitle = newFunds
    ? [
        supportWithdrawal !== "—"
          ? "已到账的提现本金合计。"
          : fundUsdt?.reasons["withdrawal.principal"] === "WITHDRAWAL_STAGE_UNKNOWN" || fundUsdt?.reasons["withdrawal.count"] === "WITHDRAWAL_STAGE_UNKNOWN"
            ? "有提现单的状态暂时无法确认，确认后显示累计提现和笔数。"
            : fundWhy("withdrawal.principal", "withdrawal.count"),
        detail.withdrawals ? withdrawalLatestScope : "",
      ].filter(Boolean).join("\n")
    : [
        usdtTotals?.successfulWithdrawalPrincipalTotal === "UNKNOWN" ? "这一项暂时无法核对。" : "",
        "能核对到的成功提现本金小计，不保证覆盖这个用户的全部历史，也不是下面列出的那些相加。读不到时写「—」，不算 0。",
        withdrawalIsPartial ? "这次只核对到一部分，这是已核对的小计。" : "",
        detail.withdrawals ? withdrawalLatestScope : "",
      ].filter(Boolean).join("\n");
  const sameText = (a: unknown, b: unknown) => {
    const sa = asText(a, "");
    const sb = asText(b, "");
    return sa !== "" && sa === sb;
  };
  const sameMoney = (a: unknown, b: unknown) => {
    const sa = amountValue(a);
    const sb = amountValue(b);
    return sa !== "—" && sa === sb;
  };
  const latestDepositInTable = activeTab === "funds" && !!latestDeposit && deposits.some((row) =>
    sameText(row.depositNo, latestDeposit.depositNo)
    || (sameMoney(row.amount, latestDeposit.amount) && sameText(row.createdAt, latestDeposit.createdAt)),
  );
  const latestWithdrawalInTable = activeTab === "funds" && !!latestWithdrawal && withdrawals.some((row) =>
    sameText(row.withdrawalNo, latestWithdrawal.withdrawalNo)
    || (sameMoney(row.amount, latestWithdrawal.amount) && sameText(row.createdAt, latestWithdrawal.createdAt)),
  );
  const latestDepositTone: StateTone | undefined = !latestDeposit ? undefined
    : depositTone(latestDeposit) ?? (["CREDITED", "CONFIRMED", "SUCCESS", "DELIVERED"].includes(asText(latestDeposit.status, "").toUpperCase()) ? "ok" : "done");
  const depositRecent = <RecentRow label="最近一笔" openLabel="查看最近一笔入金" scopeTitle={depositLatestScope}
    hideAmount={latestDepositInTable}
    note={detail.latestDepositStatus === "ERROR" ? "暂时读不到" : detail.latestDepositStatus !== "READY" ? "—" : latestDeposit ? undefined : "无"}
    rawAmount={latestDeposit?.amount} asset={latestDeposit?.asset} time={<ListTime value={latestDeposit?.createdAt} />}
    status={asText(latestDeposit?.statusLabel)} tone={latestDepositTone}
    onOpen={() => latestDeposit && setRecord({ kind: "topup", row: latestDeposit })} />;
  const withdrawalRow = latestWithdrawal;
  const withdrawalRecent = <RecentRow label="最近一笔" openLabel="查看最近一笔提现" scopeTitle={withdrawalLatestScope}
    hideAmount={latestWithdrawalInTable}
    note={detail.latestWithdrawalStatus === "ERROR" ? "暂时读不到" : detail.latestWithdrawalStatus !== "READY" ? "—" : withdrawalRow ? undefined : "无"}
    rawAmount={withdrawalRow?.amount} asset={withdrawalRow?.asset} time={<ListTime value={withdrawalRow?.createdAt} />}
    status={withdrawalRow && withdrawalLabel(withdrawalRow)} tone={withdrawalRow ? withdrawalTone(withdrawalRow) : undefined}
    onOpen={() => withdrawalRow && setRecord({ kind: "withdrawal", row: withdrawalRow, latest: true })} />;
  const walletUsdtRaw = newFunds && !fundRead?.absent ? fundRaw(fundUsdt?.available, "available") : (summary.walletUsdt ?? profile.walletUsdt);
  const walletUsdtPlaceholder = newFunds && !fundRead?.absent ? fundPlaceholder(fundUsdt?.available, "available") : (amountValue(summary.walletUsdt ?? profile.walletUsdt) === "—" ? "—" : undefined);
  const uvtAvailableForbidden = newFunds && !fundRead?.absent && (fundRead?.denied || fundUvt?.fieldStatuses.available === "FORBIDDEN");
  const walletUvtRaw = newFunds && !fundRead?.absent
    ? (uvtAvailableForbidden ? null : fundUvt?.available)
    : (summary.walletNex ?? profile.walletNex);
  const walletUvtPlaceholder = uvtAvailableForbidden ? "无权限" : (amountValue(walletUvtRaw) === "—" ? "—" : undefined);
  const depositTotalRaw = newFunds ? fundRaw(fundUsdt?.deposit.total, "deposit.total", "deposit.count") : (fundTotalValue("creditedDepositTotal", summary.depositedUsd) === "—" ? null : summary.depositedUsd);
  const depositTotalPlaceholder = newFunds ? fundPlaceholder(fundUsdt?.deposit.total, "deposit.total", "deposit.count") : (fundTotalValue("creditedDepositTotal", summary.depositedUsd) === "—" ? "—" : undefined);
  const withdrawalTotalRaw = newFunds ? fundRaw(fundUsdt?.withdrawal.principal, "withdrawal.principal", "withdrawal.count") : (fundTotalValue("successfulWithdrawalPrincipalTotal", summary.withdrawnUsd) === "—" ? null : summary.withdrawnUsd);
  const withdrawalTotalPlaceholder = newFunds ? fundPlaceholder(fundUsdt?.withdrawal.principal, "withdrawal.principal", "withdrawal.count") : (fundTotalValue("successfulWithdrawalPrincipalTotal", summary.withdrawnUsd) === "—" ? "—" : undefined);
  const depositSplitReady = hasDepositSplit && supportDeposit !== "—" && supportDeposit !== "无权限";
  const depositTotalReadable = newFunds
    ? Boolean(fundUsdt) && !fundRead?.denied && !fundRead?.error && supportDeposit !== "—" && supportDeposit !== "无权限"
    : depositTotalRaw !== null;
  const depositSplitWeights = depositSplitReady ? decimalPairWeights(fundUsdt?.deposit.walletTotal, fundUsdt?.deposit.directPurchaseTotal) : null;
  const walletDepositFmt = depositSplitReady && fundUsdt?.deposit.walletTotal != null ? formatUniformAmount(fundUsdt.deposit.walletTotal, 2) : null;
  const directPurchaseFmt = depositSplitReady && fundUsdt?.deposit.directPurchaseTotal != null ? formatUniformAmount(fundUsdt.deposit.directPurchaseTotal, 2) : null;
  const depositFullCountReady = newFunds && Boolean(fundUsdt) && fundKnown("deposit.total", "deposit.count");
  const fundReadFailed = Boolean(fundRead?.error || fundRead?.summary?.evaluatedAt === null);
  const casesSource = shownRisk?.casesSourceStatus;
  const showRiskCases = casesSource === "READY" || casesSource === "UNAVAILABLE"
    || (casesSource === undefined && shownRisk?.cases !== undefined);
  const reportedCaseCount = asNumber(shownRisk?.openCaseCount, NaN);
  // Older C1 replies collapse an unreadable case source to an empty list. A nonempty legacy list still proves a read.
  const riskCasesRead = casesSource === "READY" || (casesSource === undefined && asArray(shownRisk?.cases).length > 0);
  const openCases = riskCasesRead && Number.isSafeInteger(reportedCaseCount) && reportedCaseCount >= 0 ? reportedCaseCount : null;
  const riskCasesOpen = openCases !== null && openCases > 0;
  // 风险档以后端的档为准：客服只拿到档、没有分数，也要算（R04）。
  const riskHigh = riskAuthorityReady && riskTone === "danger";
  // 数字在下面的区块里，这里只写有什么事，不重复（DP-61）。
  // 按钮写会落到哪一块，不写「首项」：排在最前的风险档没有入口时，按钮去的是后面那件（DT-19）。
  const issues: { key: string; text: string; danger?: boolean; go?: () => void; goLabel?: string }[] = [
    summary.locked === true && { key: "locked", text: "账号已锁定", go: () => locate("security"), goLabel: "查看安全信息" },
    paymentSecurityPort && paymentSecurity.state === "exception" && { key: "payment", text: "支付密码有异常", go: () => locate("security"), goLabel: "查看安全信息" },
    paymentSecurityPort && paymentSecurity.pending && { key: "release", text: "有一笔解除结果未知", go: () => locate("security"), goLabel: "查看安全信息" },
    unfinishedRevokes.length > 0 && { key: "revoke", text: "有已解绑的卡仍可能被扣款", danger: true, go: () => locate("security", "hub-payment-methods"), goLabel: "查看支付方式" },
    riskHigh && { key: "risk", text: "风险档是高风险", danger: true },
    riskCasesOpen && { key: "cases", text: "有未关闭的风险案件" },
    withdrawalExceptions > 0 && { key: "withdrawal", text: "有提现异常", danger: true, go: () => locate("funds", "hub-withdrawal"), goLabel: "查看提现记录" },
    withdrawalsWaiting > 0 && { key: "waiting", text: "有提现等待处理", go: () => locate("funds", "hub-withdrawal"), goLabel: "查看提现记录" },
    deviceExceptions > 0 && { key: "device", text: "有设备异常", go: () => locate("devices", "hub-devices"), goLabel: "查看设备明细" },
    orderExceptions > 0 && { key: "order", text: "有订单异常", go: () => locate("records", "hub-orders"), goLabel: "查看商城订单" },
    failedPushCount > 0 && { key: "push", text: "有通知推送失败", go: () => locate("records"), goLabel: "查看通知记录" },
  ].filter((value) => !!value).sort((a, b) => Number(!!b.danger) - Number(!!a.danger));
  const unreadable = [
    securityUnread && "账号锁定和两步验证",
    paymentSecurityPort && paymentSecurity.state === "failed" && "支付安全",
    paymentFailed && "支付方式",
    !paymentError && revokeFailed && "支付方式的撤销状态",
    (exchangeUnread || earningsUnread) && "账单流水",
    (failedSection(detail.deposits, detail.withdrawals, detail.financial, detail.account) || latestFundsFailed) && "资金",
    (fundRead?.error || fundRead?.summary?.evaluatedAt === null
      || fundRead?.summary?.currencies.some((row) => Object.values(row.fieldStatuses).includes("ERROR"))) && "资金汇总",
    failedSection(detail.devices, detail.earnings) && "设备与收益",
    (teamFailed || counts.kind === "failed") && !referralRetrying && "团队与互动",
    recordsFailed && "记录",
    detail.financial?.totalsStatus === "ERROR" && "累计金额",
    shownRisk && !riskAuthorityReady && !supportScope && "风险分",
    showRiskCases && openCases === null && "风险案件",
  ].filter((value): value is string => !!value);
  const paymentScopeNote = paymentSecurityPort && paymentSecurity.state === "denied" ? "支付安全无权限，不在本次核对范围。" : "";
  const checked = [
    "账户状态",
    riskAuthorityReady && "风险档",
    openCases !== null && "最近 20 条风险案件",
    detail.sessions && !securityUnread && "账号锁定",
    paymentSecurityPort && (paymentSecurity.state === "clear" || paymentSecurity.state === "exception") && "支付安全",
    paymentMethodsApplicable && !!revokeScan && "全部支付方式的撤销状态",
    detail.withdrawals && "提现记录列出的最多 30 条（风险档高的排在前，同档新的在前，所以不一定是最近 30 条）",
    detail.devices && "设备状态",
    detail.commerce && "最近 50 单订单",
    detail.notifications && "通知推送失败",
  ].filter((value): value is string => !!value);
  const checking = paymentSecurityPort && (paymentSecurity.state === "loading" || paymentSecurity.state === "reloading")
    || paymentMethodsApplicable && (paymentRereading || !paymentMethods && !paymentFailed || !revokeScan && !revokeFailed)
    || canReadFunds && !fundRead || referralRetrying;
  const firstIssue = issues.find((issue) => issue.go);
  const firstGo = firstIssue?.go;
  // 去处理的页面从这里来，要回到同一个页签，本页的返回地址跟着（SPM-03）。
  const selfQuery = new URLSearchParams({ returnTo });
  if (activeTab) selfQuery.set("tab", activeTab);
  if (canReadSessions) setLoginDevicesPagination(selfQuery, loginDevicesPage, loginDevicesPageSize);
  const selfHref = `${pathname ?? ""}?${selfQuery}`;
  // 去 C2 的入口对机器人不可用（PRD §6.5）。
  // 处理入口虽然跳到别页，操作对象和资料仍取自本页；先等相应的读取完成。
  const entryBlock = isRobot ? ROBOT_WRITE_BLOCKED : profileWriteBlockedReason;
  const accountBlock = entryBlock ?? (sectionFailed(detail.account) || status === "UNKNOWN" ? STALE_PROFILE_WRITE_BLOCK : undefined);
  const balanceBlock = entryBlock ?? (canReadFunds && (fundLoading || !fundRead) ? PROFILE_REREAD_BLOCK
    : fundReadFailed || fundRead?.denied || fundRead?.summary?.currencies.some(row => row.fieldStatuses.available === "ERROR" || row.fieldStatuses.available === "FORBIDDEN")
      || (!newFunds && sectionFailed(detail.financial)) ? STALE_PROFILE_WRITE_BLOCK : undefined);
  const loginLoading = loginSecurityRetrying || loginDevices.refreshing || loginDevices.loadingPage || loginDevices.state.status === "loading";
  const loginBlock = entryBlock ?? (loginLoading ? PROFILE_REREAD_BLOCK
    : securityUnread || sessionsFailed || onlineCountFailed || loginDevices.state.status === "error"
      || loginDevices.state.status === "hidden" && loginDevices.state.forbidden ? STALE_PROFILE_WRITE_BLOCK : undefined);
  const refreshing = loading || referralRetrying || loginLoading || canReadFunds && fundLoading || paymentMethodsApplicable && paymentLoading
    || !!paymentSecurityPort && paymentSecurity.reading || earningsRead.loading || exchangeRead.loading || activeTab === "team" && team.canList && team.members.isLoading;
  const c2Link = !canReadC2 || supportScope || isRobot ? undefined
    : accountBlock ? <Button size="sm" disabledReason={accountBlock}>去账户操作 →</Button>
    : <Link className="rd-btn" data-variant="secondary" data-size="sm" href={{ pathname: "/users/actions", query: { userCode: userNo, source: "C1", returnTo: selfHref } }} prefetch={false}><span className="rd-btn-face">去账户操作 →</span></Link>;
  const k4Link = canReadK4 && !supportScope
    ? <Link className="rd-btn" data-variant="secondary" data-size="sm" href={{ pathname: "/risk/scoring", query: { userCode: userNo, returnTo: selfHref } }} prefetch={false}><span className="rd-btn-face">去风险评分规则 →</span></Link>
    : undefined;
  const unreadText = unreadable.length > 0 ? `${unreadable.join("、")}暂时无法确认` : "";
  const unreadCount = unreadable.length > 0 ? `${unreadable.length} 组资料加载失败` : "";
  // 最重要的两件写出来，其余写数量（DP-10）；危险的排在前面。
  const issueText = [issues.slice(0, 2).map((issue) => issue.text).join("，") + (issues.length > 2 ? `，还有 ${issues.length - 2} 件` : ""), unreadText, paymentScopeNote].filter(Boolean).join("；");
  const scopeNote = "这个账号看不到的区块不在内";
  const checkedExplain = <p>核对了：{checked.join("、")}。{scopeNote}。</p>;
  const okCheckedExplain = <><p>核对了：{checked.join("、")}。</p><p>这只说明这些项目没发现问题，不代表全部没事：{scopeNote}。</p></>;
  const scopeTrigger = (content: ReactNode) => <Explain label="核对范围" content={content}><span className="ud-concl-scope">核对范围</span></Explain>;
  const pendingCount = pendingCommands.length + corrections.length;
  const conclusion = nonActive
    ? <Conclusion state={status === "BANNED" ? "danger" : "warn"} icon={ShieldAlert} hint={issueText || undefined} action={<>{scopeTrigger(checkedExplain)}{c2Link}</>}>账户状态：{inStatusField(statusLabel(status))}，提现和交易可能受限。</Conclusion>
    : issues.length > 0
      ? <Conclusion state={issues.some((issue) => issue.danger) ? "danger" : "warn"} hint={issueText} action={<>{scopeTrigger(checkedExplain)}{firstGo ? <Button size="sm" onClick={firstGo}>{firstIssue?.goLabel}</Button> : (riskHigh || riskCasesOpen) ? k4Link : undefined}</>}>有 <b>{issues.length}</b> 件事要处理{unreadCount && `，${unreadCount}`}</Conclusion>
      : status === "UNKNOWN"
        ? <Conclusion state="unknown" hint={[unreadText, paymentScopeNote].filter(Boolean).join("；") || undefined} action={scopeTrigger(checkedExplain)}>账户状态未确认，暂时无法判断</Conclusion>
        : unreadable.length > 0
          ? <Conclusion state="unknown" hint={`${unreadText}，这部分没有判断。${paymentScopeNote}`} action={scopeTrigger(checkedExplain)}>{unreadCount}</Conclusion>
          : checking
            ? <Conclusion state="unknown" hint={paymentScopeNote || undefined}>{paymentSecurity.state === "reloading" ? "已读到的项目没发现问题，正在重新加载支付安全…" : "已读到的项目没发现问题，正在核对其余项目…"}</Conclusion>
            // 结果未确认在下面的提示里写一次，这里不写「没发现问题」，也不再说一遍（VS-105）。
            : pendingCount > 0
              ? paymentScopeNote ? <Conclusion state="unknown" action={scopeTrigger(checkedExplain)}>{paymentScopeNote}</Conclusion> : null
              : <Conclusion state="ok" icon={ShieldCheck} hint={paymentScopeNote || undefined} action={scopeTrigger(okCheckedExplain)}>账户正常，已核对的项目没发现问题</Conclusion>;

  const hasEntries = !supportScope;
  const c2EntryLabel = status === "ACTIVE" && session?.authorities.includes("user_c2_account_freeze") ? "冻结账户" : "账户操作";
  const inPageWrites = [canWriteC1 && "重置昵称、解绑支付方式", canWriteC2 && "设备回收、回收并记录置换", canReleasePayment && "解除支付密码异常"].filter(Boolean).join("、");
  const otherPageWrites = [canReadC3 && /^[1-9]\d*$/.test(c3UserId) && "调整余额", canReadC5 && "安全与登录设备", canReadC2 && c2EntryLabel].filter(Boolean).join("、");
  const crossLinks = [
    canReadC6 && ["注册与登录风险", "/users/reg-risk"],
    canReadD2 && ["提现审核", "/finance/withdrawals"],
    canReadD4 && ["账本与账单核对", "/finance/ledger"],
    canReadK4 && ["风险评分规则", "/risk/scoring"],
    canReadA2 && ["操作记录与审批", "/platform/audit"],
  ].filter((item): item is [string, string] => Array.isArray(item))
    // 机器人不进风控、提现审核和账本（PRD §6.5、决策 9.5），只留操作记录与审批（copy.md 15b）。
    .filter(([, target]) => !isRobot || target === "/platform/audit");

  /** 结果未知的操作收成一个面板（和资金页同一个样子）：每条一行，通用说明只在标题问号里说一次；按钮和可用条件照旧。 */
  // 哪些行有只因资料没刷新成功才点不了的「按原操作重试」「核查结案」：面板那句常显原因只点名这些按钮，一个都没有就不写。
  const staleButtons = new Set<string>();
  const recoveryItems: RecoveryItem[] = [
    ...pendingCommands.map((command): RecoveryItem => {
      const expired = command.expiresAt <= Date.now();
      // 重试和普通入口一样看现在的入口和权限（OP-123）。没权限只留核对，提示和记录都留着。
      const device = isDeviceCommand(command);
      // 对象列只有 280px（共用）：设备操作这一格只写「设备名 · 尾号」，动作写进同一行的结论，尾号不被截掉（尾号 > 动作 > 设备名）。
      const { action, identity } = deviceLabel(command);
      const said = (text: string) => action ? `${action}：${text}` : text;
      const deviceNo = device ? asText(devices.find((row) => asNumber(row.id) === command.deviceId)?.instanceNo, "") : "";
      // 旧版界面存的标签是「动作 · 完整编号」（BUG-643）：对象照样写「设备名 · 尾号」或只写尾号，完整编号只放悬停。
      const fullNo = deviceNo && deviceNo !== "—" ? deviceNo : device && !command.legacy && identity !== "—" && !identity.includes("尾号 ") ? identity : "";
      const writable = device ? canWriteC2 : canWriteC1;
      const hasWrite = device ? hasC2Write : hasC1Write;
      const refused = writable && !command.legacy && isExplicitRejection(command.rejection);
      const lookup = pendingFound[command.commandKey];
      const checkingResult = lookup === "checking";
      const retryBlock = pendingRetryBlock(command);
      const canClose = canInvestigateECommand(userDetailCommandRoute(command).readAuthority);
      // 能在这里核查结案的，过期后不再指去操作记录与审批。
      const nextStep = expired ? canClose ? "已超过 24 小时，不能再重试。" : `${EXPIRED_TEXT}。` : command.legacy
        ? "这是升级前发出的操作，没有存下原理由，不能重试，先核对原操作有没有生效。"
        : !writable
          ? hasWrite ? "客服入口不能重试，到用户详情处理。" : "这个账号现在没有这项操作的权限，不能重试，请有权限的同事处理。"
          : retryBlock ? `${retryBlock}。` : "按原操作重试只重发原请求，不会重复执行。";
      // 查到的结论和资金页同一个说法。有调查权限的超级管理员（也是原操作人，数据层只让原操作人查）在这里核查结案：
      // 仍未知随时可以，查到已处理、后台拒绝、记为失败的过了 24 小时才可以；其余指向操作记录与审批。
      const retryable = writable && !command.legacy && !expired && !retryBlock;
      const found = refused || lookup === "checking" ? undefined : lookup;
      const outcome = refused ? undefined : pendingOutcomes[command.commandKey];
      const receipt = outcome && "receipt" in outcome ? outcome.receipt : null;
      const closable = canClose && !!receipt && (receipt.originalStatus === "UNKNOWN" || expired && (receipt.originalStatus === "SUCCEEDED" || receipt.originalStatus === "FAILED"));
      if (retryable) staleButtons.add("按原操作重试");
      if (closable) staleButtons.add("核查结案");
      const elsewhere = expired && canClose ? "已过 24 小时，请核查结案。" : "到操作记录与审批核对。";
      const shown: { tone: StateTone; label: string; line: string } | undefined = found && {
        error: { tone: "danger" as const, label: "查询失败", line: "这不代表没执行，记录保留，稍后再查。" },
        none: { tone: "warn" as const, label: "没有查到", line: retryable ? "按原操作重试只重发原请求，不会重复执行。"
          : expired ? `${EXPIRED_TEXT}。` : "查不到不等于没执行，先到操作记录与审批核对，不要另做一次。" },
        PROCESSING: { tone: "progress" as const, label: "还在执行", line: expired ? "稍后再查，执行完才有结论。" : PROCESSING_LINE },
        FAILED: { tone: "neutral" as const, label: "记为失败", line: retryable ? "系统记录这次失败了；按原操作重试不会做两遍，已做成的直接拿回结果。"
          : expired && canClose ? FAILED_EXPIRED_LINE : "系统记录这次失败了，到操作记录与审批核对后再决定要不要重新发起。" },
        UNKNOWN: { tone: "warn" as const, label: "仍未知", line: !canClose ? "系统也没有结果，到操作记录与审批核对。"
          : expired ? "系统也没有结果；已过 24 小时，请核查结案。" : UNKNOWN_LINE },
        REJECTED: { tone: "warn" as const, label: "后台拒绝", line: `后台拒绝了，不保证没有改动；${retryable ? "按原操作重试可看原因，不会重复执行。" : elsewhere}` },
        PROCESSED: { tone: "warn" as const, label: "已处理", line: `后台已处理，看不出成没成；${retryable ? "按原操作重试可确认，不会重复执行。" : elsewhere}` },
      }[found];
      const more = found === "REJECTED" || found === "PROCESSED" ? receiptExplain(receipt) : undefined;
      return {
        key: command.fingerprint, object: device ? <span title={fullNo ? `设备编号 ${fullNo}` : undefined}>{deviceResult(command)}</span> : identity, createdAt: command.createdAt,
        tag: <StatusTag tone={refused ? "danger" : "warn"}>{refused ? "重试被拒绝" : expired ? "已过期" : "结果未知"}</StatusTag>,
        result: shown && { tag: <StatusTag tone={shown.tone}>{shown.label}</StatusTag>, line: said(shown.line) },
        line: said(refused ? "重试被明确拒绝；核实原操作后可以解除。" : expired ? "超过 24 小时不能再重试，先查询原操作。" : command.legacy ? "升级前的记录不能重试，先查询原操作。" : !writable ? hasWrite ? "可能已经生效，到用户详情查询原操作或重试。" : "可能已经生效，这个账号只能查询原操作。" : "可能已经生效，先查询原操作。"),
        note: pendingNotes[command.fingerprint],
        actions: <>
          <Button size="sm" disabled={!!busyReason || checkingResult} onClick={() => void verifyPending(command)}>查询原操作</Button>
          {closable && <Button size="sm" variant="danger-outline" disabled={!!busyReason} disabledReason={busyReason ? undefined : staleWriteReason} onClick={() => setClosingCommand(command)}>核查结案</Button>}
          {writable && !command.legacy && <Button size="sm" disabledReason={expired ? EXPIRED_TEXT : busyReason ?? retryBlock ?? commandBlock(command.kind)} onClick={() => void retryPending(command)}>按原操作重试</Button>}
          {refused && <Button size="sm" disabledReason={busyReason ?? staleWriteReason} onClick={() => setReleasing(command)}>核实后解除</Button>}
          {supportScope && hasWrite && <Link className="rd-link" href={`/users/search/${encodeURIComponent(userNo)}`} prefetch={false}>到用户详情</Link>}
        </>,
        // 收起那一行已经写了「可能已经生效，先查询原操作」的（没查过、没过期、不是旧记录、没被拒），展开不再写这两句（DT-12）。
        detail: (() => {
          const lead = found === "FAILED" || !shown && !refused && !expired && !command.legacy ? "" : "可能已经生效，不要重复操作。";
          // 行上（或查到的结论）已经说了过了 24 小时的，展开只补去哪核对，不再说一遍（DT-12）。
          const rowSaysExpired = expired && !refused && (!shown || shown.line.includes("24 小时"));
          const step = rowSaysExpired ? canClose || shown?.line.includes("操作记录与审批") ? "" : "请到操作记录与审批核对。"
            : !shown && nextStep === `${CHECK_RESULT_FIRST}。` ? "" : nextStep;
          return lead || step || more ? <>{(lead || step) && <p>{lead}{step}</p>}{more && <p>{more}</p>}</> : undefined;
        })(),
        // 技术信息和商品管理、设备管理等页同一种样子：底部折叠，摘要不露编号（OP-154、DT-22）。
        tech: <Fold inset title="技术信息" summary={command.legacy ? "操作编号" : "操作编号、操作者和理由"}><Facts>
          <Fact k="操作编号"><span data-mono>{command.commandKey}</span></Fact>
          {command.legacy ? <Fact k="操作者和理由">升级前的记录，没有存</Fact> : <><Fact k="操作者">{command.operator}</Fact><Fact k="理由">{command.reason}</Fact></>}
        </Facts></Fold>,
      };
    }),
    ...corrections.map((command): RecoveryItem => {
      const expired = command.expiresAt <= Date.now();
      const id = command.preview.notificationId;
      return {
        key: command.fingerprint, object: `校正通知 ${id} 的时间`, createdAt: command.createdAt,
        tag: <StatusTag tone="warn">{expired ? "已过期" : "结果未知"}</StatusTag>,
        line: expired ? "超过 24 小时不能再重试，打开时间证据核对。" : "可能已经生效，在时间证据里按原操作重试。",
        actions: canReadNotificationEvidence && <Button size="sm" onClick={() => setNotificationEvidence({ userKey, authEpoch, id })}>打开时间证据</Button>,
        // 行上已经写了「超过 24 小时不能再重试」，展开只补去哪核对（DT-12）。
        detail: expired ? <p>可能已经生效，不要重复操作；也可以到操作记录与审批核对。</p> : undefined,
        tech: <Fold inset title="技术信息" summary="操作编号和理由"><Facts><Fact k="操作编号"><span data-mono>{command.commandKey}</span></Fact><Fact k="理由">{command.reason}</Fact></Facts></Fold>,
      };
    }),
  ];
  const openCount = pendingCommands.filter((command) => !isExplicitRejection(command.rejection) && ["FAILED", "REJECTED", "PROCESSED"].includes(pendingFound[command.commandKey] ?? "")).length;
  // 资料没刷新成功时，各行按钮上的原因只在悬停和聚焦时看得到：面板标题下常显一句，一处只说一次；同一次重读在途时和各写入口同一个说法（R30）。
  const staleBlocked = ["按原操作重试", "核查结案"].filter((name) => staleButtons.has(name));
  const recoveryNote = staleBlocked.length && profileWriteBlockedReason ? loading || referralRetrying ? PROFILE_REREAD_BLOCK : recoveryStaleNote(staleBlocked) : undefined;
  const recoveryPanel = <RecoveryPanel title={recoveryTitle(recoveryItems.length - openCount, 0, 0, openCount)} explainLabel="结果未知怎么处理" note={recoveryNote}
    explain="这些操作发出后没收到明确结果，可能已经生效。先查询原操作；按原操作重试不会重复执行。有结果前，相关对象不能再操作。"
    foot={canReadA2 ? <Link className="rd-link" href={{ pathname: "/platform/audit", query: { userCode: userNo, returnTo: selfHref } }} prefetch={false}>到操作记录与审批核对</Link> : undefined}
    items={recoveryItems} />;

  const current = record && selectedRows[record.index];
  const currentDevice = record?.kind === "device" && current ? current : null;
  const currentDeviceWritable = !!currentDevice && canWriteC2 && asNumber(currentDevice.id) > 0 && !FINAL_DEVICE_STATUS.includes(asText(currentDevice.status, "").toUpperCase());
  const currentNotificationId = record?.kind === "notification" && current ? Number(current.notificationId) : 0;
  // 机器人的设备回收错了也不在这里撤销（PRD §6.5），结论不提「申请撤销回收」。
  const conclusionOf = record && current ? (isRobot && record.kind === "device" && restorableDevice(current)
    ? { tone: "neutral" as const, text: "这台设备已被运营回收，仍归这位用户。请在机器人管理中操作。" }
    : recordConclusion(record.kind, current)) : undefined;
  // 写了「请到…核对」就要走得到（DT-06、DT-23）：没有那页权限时只留这句话。
  // 机器人的记录不在提现审核、对账这些页，设备和订单页默认也不含机器人：不给这些入口（ST-62、PRD §6.5）。
  const goTarget = isRobot ? undefined : record?.kind === "withdrawal" && current && canReadD2 && withdrawalTone(current) !== "ok" ? { label: "去提现审核 →", pathname: "/finance/withdrawals", query: { group: "all", q: asText(current.withdrawalNo, ""), returnTo: selfHref } }
    : record?.kind === "device" && current && deviceAbnormal(current) && reach("/devices/ops") ? { label: "去设备运行管理 →", pathname: "/devices/ops", query: { returnTo: selfHref } }
    : record?.kind === "device" && current && !isGiftCodeTrial(current.sourceChannel) && restorableDevice(current) && canProposeRestore && reach("/devices/ops", "device_e5_read") ? { label: "去撤销回收 →", pathname: "/devices/ops", query: { keyword: asText(current.instanceNo, ""), returnTo: selfHref } }
    : record?.kind === "order" && current && orderTone(current) === "danger" && reach("/devices/orders") ? { label: "去订单进度 →", pathname: "/devices/orders", query: { returnTo: selfHref } }
    : record?.kind === "topup" && current && current.sourceType === "DIRECT_PURCHASE" && reach("/finance/recon") ? { label: "去订单付款核对 →", pathname: "/finance/recon", query: { section: "payments", returnTo: selfHref } }
    : (record?.kind === "deposit" || record?.kind === "topup") && current && depositTone(current) === "danger" && reach("/finance/recon") ? { label: "去充值与收款对账 →", pathname: "/finance/recon", query: { returnTo: selfHref } }
    : undefined;
  const goLink = goTarget && <Link className="rd-btn" data-variant="secondary" data-size="md" href={{ pathname: goTarget.pathname, query: goTarget.query }} prefetch={false}><span className="rd-btn-face">{goTarget.label}</span></Link>;
  const robotAdminFooterLink = isRobot && robotAdminHref && <Link className="rd-btn" data-variant="secondary" data-size="md" href={robotAdminHref} prefetch={false}><span className="rd-btn-face">{ROBOT_ADMIN_LINK}</span></Link>;
  const restoreReason = (row: JsonRecord) => isRobot ? ROBOT_WRITE_BLOCKED : isGiftCodeTrial(row.sourceChannel) ? GIFT_CODE_TRIAL_REASON : commandBlock("recycle");
  const restoreBlock = currentDevice && restorableDevice(currentDevice) && canProposeRestore && reach("/devices/ops", "device_e5_read")
    ? restoreReason(currentDevice)
    : undefined;
  const recordProps = (kind: RecordKind) => ({ selected: record?.kind === kind && !record.latest ? record.index : undefined, onOpen: (index: number) => setRecord({ kind, row: recordRows[kind][index] }) });
  const deviceColumns: Column[] = [
    // 第一行设备名和规格，第二行编号尾号，完整编号在悬停和抽屉里（TX-05，不露 PG-、NEX-ORD-、TRIAL-DEV- 这类前缀）。
    // 试用转正的设备叫法和设备运行管理同一个（来源 TRIAL）。操作列是「回收并记录置换」加「设备回收」，五列在 1024 放不下（DT-16）。
    { label: "设备 · 编号尾号", cell: (row) => {
      const instance = asText(row.instanceNo, "");
      const source = deviceSource(row);
      return <Cell main={[asText(row.name, ""), formatC1DeviceTier(row.productTier)].filter((text) => text && text !== "—").join(" · ") || "—"}
        sub={instance ? <>{source && `${source} · `}<span data-mono>{instance.slice(-6)}</span></> : source || "—"} title={instance || undefined} />;
    } },
    { label: "状态", cell: (row) => <Cell main={deviceTag(row)} sub={formatC1RuntimeStatus(row.runtimeStatus)} /> },
    { label: "设定日收益", align: "right", cell: (row) => <Cell num main={catAmount("hold", row.dailyUsdt, "USDT")} sub={catAmount("hold", row.dailyNex, "UVT")} /> },
    ...(canWriteC2 ? [{ label: "操作", align: "right" as const, end: true, cell: (row: JsonRecord) => {
      const deviceId = asNumber(row.id);
      if (deviceId && restorableDevice(row) && canProposeRestore && reach("/devices/ops", "device_e5_read")) return restoreReason(row) ? <Cell full main={<Button size="sm" disabledReason={restoreReason(row)}>撤销回收</Button>} sub={!isRobot && isGiftCodeTrial(row.sourceChannel) ? GIFT_CODE_TRIAL_REASON : undefined} /> : <Link className="rd-btn" data-variant="secondary" data-size="sm" href={{ pathname: "/devices/ops", query: { keyword: asText(row.instanceNo, ""), returnTo: selfHref } }} prefetch={false}><span className="rd-btn-face">撤销回收 →</span></Link>;
      if (!deviceId || FINAL_DEVICE_STATUS.includes(asText(row.status, "").toUpperCase())) return "—";
      return <Cell full main={<span className="rd-row-actions">
        <Button size="sm" disabledReason={isRobot ? ROBOT_WRITE_BLOCKED : deviceBlock(deviceId)} onClick={() => openDeviceAction(row, "replace")}>回收并记录置换</Button>
        <Button size="sm" variant="danger-outline" disabledReason={isRobot ? ROBOT_WRITE_BLOCKED : deviceBlock(deviceId)} onClick={() => openDeviceAction(row, "recycle")}>设备回收</Button>
      </span>} sub={deviceBlock(deviceId)} />;
    } }] : []),
  ];
  const notificationColumns: Column[] = [
    { label: "通知编号", cell: (row) => {
      const id = Number(row.notificationId);
      return canReadNotificationEvidence && Number.isSafeInteger(id) && id > 0
        ? <button type="button" className="rd-link rd-link-button" aria-label={`查看通知 ${id} 的时间证据`} onClick={() => setNotificationEvidence({ userKey, authEpoch, id })}>{id}</button>
        : asText(row.notificationId);
    } },
    { label: "标题", cell: (row) => <Cell main={nexGridBrandText(asText(row.title))} title={asText(row.title)} /> },
    { label: "类型", cell: (row) => formatC1NotificationType(row.type) },
    // 用户打开通知时推送状态也写成 READ：第一行已是「已读」，第二行不再写一遍（TX-40）。
    { label: "推送 · 已读", cell: (row) => <Cell main={pushText(row)} sub={asText(row.pushStatus, "").toUpperCase() === "READ" && readText(row) === "已读" ? undefined : readText(row)} /> },
    { label: "创建时间", time: true, cell: (row) => <Cell num main={<ListTime value={row.createdAt} />} /> },
  ];
  const paymentColumns: Column[] = [
    { label: "支付方式", cell: (row) => <Cell main={`${asText(row.brand)} ···· ${asText(row.last4)}`} sub={[asText(row.provider), asText(row.expiryLabel, "")].filter(Boolean).join(" · ")} /> },
    { label: "状态", cell: (row) => <Cell full
      main={paymentTag(row)}
      sub={row.trialGuard ? `历史试用记录 · ${asText(row.trialRefId, "关联试用")}` : row.status !== "BOUND" && row.unboundAt ? <>解绑时间：<ListTime value={row.unboundAt} /></> : undefined} /> },
    ...(canWriteC1 ? [{ label: "操作", align: "right" as const, end: true, cell: (row: JsonRecord) => {
      const method = row as UserPaymentMethod;
      if (method.status !== "BOUND") return "—";
      const visibleBlock = methodBlock(method);
      const trialBlock = method.trialGuard ? "这张卡有历史试用关联记录，暂时不能解绑。" : undefined;
      return <Cell full sub={visibleBlock} main={<Button size="sm" disabledReason={isRobot ? ROBOT_WRITE_BLOCKED : visibleBlock ?? trialBlock} onClick={() => openUnbind(method)}>解绑</Button>} />;
    } }] : []),
  ];

  const paymentCount = paymentError || paymentRereading ? null : paymentMethods?.total ?? null;
  const joined = (items: unknown[]) => items.filter(Boolean).join(" · ");
  const securityRisk = joined([
    summary.locked === true && "账号已锁定",
    paymentSecurity.state === "exception" && "支付密码有异常",
    paymentSecurity.pending && "支付密码解除结果未知",
    unfinishedRevokes.length > 0 && `${unfinishedRevokes.length} 张卡仍可能被扣款`,
  ]);
  const securityText = securityFailed
    ? joined([
      securityUnread && "账号锁定和两步验证暂时无法确认",
      sessionsFailed && "登录记录加载失败",
      paymentSecurity.state === "failed" && "支付安全暂时无法确认",
      paymentFailed && "支付方式加载失败",
      !paymentError && revokeFailed && "撤销状态加载失败",
      securityRisk,
      onlineCountFailed && onlineSummary.text,
    ])
    : securityAlert
      ? securityRisk
      : joined([
        detail.sessions && onlineSummary.text,
        // 客服范围看不到两步验证时不写成「关闭」（F04）。
        detail.sessions && (supportScope ? `两步验证 ${yesNo(summary.twoFactorEnabled, "开启", "关闭")}` : `两步验证${summary.twoFactorEnabled ? "开启" : "关闭"}`),
        paymentSecurityPort && (paymentSecurity.state === "clear" ? "支付密码无异常" : (paymentSecurity.state === "loading" || paymentSecurity.state === "reloading") && "正在加载…"),
        paymentMethodsApplicable && paymentCount !== null && `支付方式 ${paymentCount} 张`,
      ]);
  const fundsIssue = joined([withdrawalExceptions > 0 && `${withdrawalExceptions} 笔提现异常`, withdrawalsWaiting > 0 && `${withdrawalsWaiting} 笔提现等待处理`]);
  const fundsText = fundsFailed
    ? exchangeUnread ? "账单流水加载失败" : "有区块加载失败"
    : fundsAlert
      ? fundsIssue
      : joined([
        detail.deposits && `充值 ${numberLabel(detail.deposits.total)} 笔`,
        detail.withdrawals && `提现 ${numberLabel(detail.withdrawals.total)} 笔`,
        detail.financial && `兑换 ${numberLabel(ledger?.exchangeTotal ?? exchanges.length)} 笔`,
        !detail.deposits && !detail.withdrawals && !detail.financial && `账户${statusLabel(status)}`,
      ]);
  const devicesText = devicesFailed
    ? earningsUnread ? "账单流水加载失败，收益不可用" : "有区块加载失败"
    : devicesAlert
      ? `${deviceExceptions} 台设备异常`
      : joined([
        detail.devices && `在线 ${numberLabel(detail.devices.onlineCount)} / 活跃 ${numberLabel(detail.devices.activeCount)}`,
        detail.earnings && `收益合计 ${amountText(detail.earnings.totalUsdt)}`,
      ]);
  // 仅旧版摘要用一期人数和等级金额。新版的一个金额位与推荐块共用全层统计；NO_STATS 仅确认人数可读时加「人数照常」（probe §6）。
  const countsHead = counts.kind === "anomaly" ? "人数暂不显示" : counts.kind === "partial" ? "人数没有读全" : counts.kind === "failed" ? "人数加载失败" : null;
  const countsPhrase = (key: "total" | "direct") => `${COUNT_LABELS[key]} ${counts.kind === "ready" ? `${counts[key]} 人` : "—"}`;
  const teamAmount = team.stats?.total.amountUsdt.value;
  const teamFreshNotice = team.mode === "READY" && (team.members.fresh?.state === "delayed" || team.members.fresh?.state === "failed")
    ? team.members.fresh.text
    : null;
  const teamSummaryReason = team.mode === "NO_STATS"
    ? (team.counts?.status === "AVAILABLE" ? "团队统计暂不可用，人数照常" : "团队统计暂不可用")
    : team.mode === "RELATION_ERROR"
      ? "邀请关系数据异常"
      : team.mode === "UPDATING"
        ? "正在更新统计…"
        : team.reason;
  const teamSummaryParts: { text: string; nowrap?: boolean }[] = !legacyTeam ? [
    ...(team.stats ? [{ text: `全部团队成员 ${numberLabel(team.stats.total.count.value)} 人`, nowrap: true }] : []),
    { text: `团队订单额 ${teamAmount == null ? "—" : `${formatUniformAmount(teamAmount, 2).text} USDT`}`, nowrap: true },
    ...(teamFreshNotice ? [{ text: teamFreshNotice, nowrap: teamFreshNotice.length <= 22 }] : []),
    ...(teamSummaryReason ? [{ text: teamSummaryReason, nowrap: teamSummaryReason.length <= 16 }] : []),
    ...(team.mode === "READY" && failedSection(detail.engagement, detail.vrank) ? [{ text: "部分区块加载失败", nowrap: true }] : []),
  ] : [];
  const teamText = !legacyTeam ? joined(teamSummaryParts.map((part) => part.text)) : referralSourceFailed ? "推荐团队加载失败" : teamFailed ? "有区块加载失败" : joined([
    detail.referral && (countsHead ?? joined([countsPhrase("total"), countsPhrase("direct")])),
    !detail.referral && detail.vrank && `团队订单额 ${amountText(detail.vrank.teamVolumeUsd)}`,
  ]);
  const teamSumNode: ReactNode = !legacyTeam && teamSummaryParts.length > 0
    ? teamSummaryParts.map((part, index) => (
      <Fragment key={index}>
        {index > 0 && " · "}
        {part.nowrap ? <span className="ud-tb-nw">{part.text}</span> : part.text}
      </Fragment>
    ))
    : (teamText || "推荐团队和互动参与");
  const teamSumTitle = !legacyTeam && teamAmount != null
    ? joined([
        team.stats && `全部团队成员 ${numberLabel(team.stats.total.count.value)} 人`,
        `团队订单额 ${formatUniformAmount(teamAmount, 2).full} USDT`,
        teamFreshNotice,
        teamSummaryReason,
      ])
    : (teamText || undefined);
  const teamTabAlert = countsAlert || (!legacyTeam && (
    team.mode === "NO_STATS"
    || team.members.fresh?.state === "delayed"
    || team.members.fresh?.state === "failed"
  ));
  const recordsText = recordsFailed
    ? "有区块加载失败"
    : recordsAlert
      ? joined([failedPushCount > 0 && `${failedPushCount} 条通知推送失败`, orderExceptions > 0 && `${orderExceptions} 单订单异常`, corrections.length > 0 && "通知校正结果未知"])
      : joined([
        detail.notifications && `未读通知 ${numberLabel(detail.notifications.unreadCount)} 条`,
        detail.commerce && `订单 ${numberLabel(detail.commerce.total)} 单`,
        detail.audit && `操作记录 ${auditEntries.length} 条`,
      ]);
  const hiddenNote = [
    !detail.sessions && !supportScope && "登录安全",
    !fundsPresent && "资金",
    !devicesPresent && "设备与收益",
    !teamPresent && "团队与互动",
    !recordsPresent && "记录",
    !detail.risk && !isRobot && "风险",
  ].filter(Boolean).join("、");
  const securityValue = (value: unknown, on = "是", off = "否") => securityUnread ? "暂时无法确认" : yesNo(value, on, off);
  const flags = shownRisk?.flags !== undefined ? riskFlagList(shownRisk.flags, showRiskCases || casesSource === "HIDDEN") : null;
  const showAssetsCard = Boolean(detail.financial || showFundSummary || detail.deposits || detail.withdrawals || fundReadFailed);
  const showQuickStrip = Boolean(detail.devices);
  const hasRightCol = Boolean(shownRisk || hasEntries);
  const deviceCountDisplay = sectionFailed(detail.devices) ? "—" : numberLabel(summary.deviceCount);
  const deviceCountZero = deviceCountDisplay === "—" || deviceCountDisplay === "0";
  const quickStrip = showQuickStrip && (
    <section className="rd-panel ud-card ud-quick-strip" aria-label="设备概览">
      <button type="button" className="ud-quick-tile" aria-label="查看设备明细"
        title="这个用户的全部设备记录，含已回收和已停用的，最多读 200 台。现在还能运行的看下面的活跃数。"
        onClick={() => locate("devices", "hub-devices")}>
        <span className="ud-qk-head">
          <IconTile tone="devices" icon={Cpu} size={22} />
          <span>设备数</span>
        </span>
        <span className="ud-qk-val">
          <span className={`ud-num ud-n22${deviceCountZero ? " ud-num-zero" : ""}`}>
            <span className="i">{deviceCountDisplay}</span>
            {deviceCountDisplay !== "—" && <span className="u">台</span>}
          </span>
          <ChevronRight size={14} className="ud-kpi-chev" aria-hidden />
        </span>
      </button>
    </section>
  );
  const hasLeftEntryButtons = Boolean((canReadC3 && /^[1-9]\d*$/.test(c3UserId)) || canReadC5 || canWriteC1);
  const acquisitionStatus = canReadSessions && !isRobot ? detail.acquisitionStatus : undefined;
  const acquisitionData = acquisitionStatus ? detail.acquisition : undefined;
  const showAcquisitionBlock = acquisitionStatus !== undefined;
  const showLoginDevicesBlock = loginDevices.state.status !== "hidden";
  const hasNewLoginSecurityBlocks = showAcquisitionBlock || showLoginDevicesBlock;
  const selectLoginListView = (view: LoginListView) => {
    setLoginListChoice({ key: readKey, view });
    if (view !== "sessions" && record?.kind === "session") setRecord(null);
  };
  const sessionFilterControl = (
    <Segments<SessionStatusFilter> label="登录状态筛选" value={sessionStatusFilter} onChange={value => { setSessionStatusFilter(value); setSessionPage(1); }} items={C1_SESSION_STATUS_FILTERS.map(([value, label]) => ({ value, label }))} />
  );
  // 登录记录没读到（后端 sessionsStatus=FAILED，B271）：写读取失败，不画「暂无登录记录」（ST-34）。
  const sessionRecordsBody = sessionsFailed ? (
    <BlockState state="error" compact retryKey="c1-login-sessions" title="登录记录加载失败"
      detail="最近的登录记录这次没读到，不是没有登录记录。"
      onRetry={() => { setLoginListChoice({ key: readKey, view: "sessions" }); void retryLoginSecurity(); }} retrying={loading || loginSecurityRetrying} retryLabel="重试" />
  ) : (
    <>
      <RecordTable label="登录记录" rows={visibleSessions} columns={SESSION_COLUMNS} empty={sessionStatusFilter === "ALL" ? "暂无登录记录" : "当前筛选下没有登录记录"} {...recordProps("session")} />
      {filteredSessions.length > 0 && <Pager label="登录记录" total={filteredSessions.length} page={currentSessionPage} pageSize={sessionPageSize} sizes={[5, 20, 50, 100]} onPage={(page) => { setRecord(null); setSessionPage(Math.min(sessionPageCount, Math.max(1, page))); }} onPageSize={size => { setRecord(null); setSessionPageSize(size); setSessionPage(1); }} />}
    </>
  );
  const sessionListContent = (
    <>
      {sessionFilterControl}
      {sessionRecordsBody}
    </>
  );
  const sessionSub = sessionsFailed || filteredSessions.length > 0 ? "最近 50 条登录记录" : `最近 50 条登录记录 · 筛选后 ${filteredSessions.length} 条`;
  const sessionNote = "这是最近最多 50 条样本，不是全部历史，没有记录不能证明没登录过。";
  const securitySumTitle = !securityFailed && !securityAlert && detail.sessions ? onlineSummary.title : undefined;
  const detailTabs: { id: DetailTabId; label: string; desc: string; sum: ReactNode; sumTitle?: string; icon: LucideIcon; tone: "users" | "money" | "devices" | "system"; failed: boolean; alert: boolean; retryOnline?: boolean }[] = [
    ...(securityPresent ? [{ id: "security" as const, label: "安全", desc: "登录、支付安全和支付方式", sum: securityText || "登录、支付安全和支付方式", sumTitle: securitySumTitle, icon: ShieldCheck, tone: "users" as const, failed: securityFailed, alert: securityAlert, retryOnline: onlineCountFailed }] : []),
    ...(fundsPresent ? [{ id: "funds" as const, label: "资金", desc: "充值、提现、兑换和账户状态", sum: fundsText || "充值、提现、兑换和账户状态", icon: Wallet, tone: "money" as const, failed: fundsFailed, alert: fundsAlert }] : []),
    ...(devicesPresent ? [{ id: "devices" as const, label: "设备与收益", desc: "设备、回收和置换、收益", sum: devicesText || "设备、回收和置换、收益", icon: Cpu, tone: "devices" as const, failed: devicesFailed, alert: devicesAlert }] : []),
    ...(teamPresent ? [{ id: "team" as const, label: "团队与互动", desc: "推荐团队和互动参与", sum: teamSumNode, sumTitle: teamSumTitle, icon: Network, tone: "users" as const, failed: teamFailed && !referralRetrying, alert: teamTabAlert }] : []),
    ...(recordsPresent ? [{ id: "records" as const, label: "记录", desc: "通知、订单和后台操作", sum: recordsText || "通知、订单和后台操作", icon: FileClock, tone: "system" as const, failed: recordsFailed, alert: recordsAlert }] : []),
  ];
  const onTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!activeTab) return;
    const ids = detailTabs.map((tab) => tab.id);
    const next = nextTabValue(ids, activeTab, event.key);
    if (next === null) return;
    event.preventDefault();
    selectTab(next);
    tabListRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[ids.indexOf(next)]?.focus();
  };

  return (
    <RdPage className="ud-page">
      <PageHeader pageId={supportScope ? "C1S" : "C1D"} useMenuName={false} title={displayNickname}
        back={back}
        status={<><StatusTag tone={statusTone(status)} icon={STATUS_ICON[status]} filled>{statusLabel(status)}</StatusTag>{isRobot && <RobotBadge />}</>}
        level={<span className="ud-lvl">用户分层 <b>{asText(profile.userLevel)}</b><i aria-hidden />团队等级 <b>{asText(profile.vRank)}</b></span>}
        meta={<span className="rd-toolbar">
          {readAt !== null && <span title="打开和点「刷新」时加载，不自动刷新。">{`${businessClock(readAt)} 加载（${businessZone().label}）`}</span>}
          <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={refreshing} loadingText="正在加载…" onClick={() => void load()}>刷新</Button>
        </span>}
        readOnly={!supportScope && !canWriteC1 && !canWriteC2 && !canReleasePayment ? `你只能查看；修改需要「${permName("user_c1hub_write")}」等权限` : undefined}
        guideExtra={hiddenNote ? <p>这个账号看不到的区块不显示：{hiddenNote}。</p> : undefined} />

      {/* 机器人只读：原因只在这里说一次，下面的写按钮灰掉，悬停看同一句（OP-126、OP-127，画板 15b）。 */}
      {isRobot && <Notice tone="neutral" title={ROBOT_WRITE_BLOCKED} action={<RobotAdminLink href={robotAdminHref} />}>这页的写入口对机器人都不可用，下面灰掉的按钮都是这个原因。</Notice>}
      {conclusion}
      {recoveryPanel}
      {writeResultNotice}

      {/* 资金无权限仍是页顶中性提示；资金读取失败改为「资产与余额」卡内统一错误卡（look F3 / ST-34 / ST-40）。 */}
      {fundRead?.denied && <Notice tone="neutral" title="无权查看资金">你的账号看不到用户的资金，需要时联系超级管理员。</Notice>}

      {/* 详情样板上方两栏（M-02）：左栏「资产与余额」+「资料」，右栏「风险」+「处理入口」，各自按内容高度堆叠。 */}
      <div className={hasRightCol ? "ud-grid" : "ud-grid ud-grid-single"}>
        <div className="ud-col">
          {showAssetsCard && (
            <section className="rd-panel ud-card" aria-label="资产与余额">
              <header className="ud-c-hd">
                <IconTile tone="money" icon={Wallet} size={22} />
                <h2>资产与余额</h2>
              </header>
              {fundReadFailed && (
                <BlockState state="error" compact retryKey="c1-fund-summary" title="资金加载失败" detail={fundRead?.error ?? "资金汇总这次没有算出来，已读到的明细照常显示。"}
                  onRetry={() => setFundReload((value) => value + 1)} />
              )}
              {(detail.financial || showFundSummary) && (
                <div className="ud-focal">
                  <div className="ud-f-main">
                    <div className="ud-f-k">
                      钱包可用余额<span className="ud-now">当前</span>
                      <Explain label="钱包可用余额的口径" content="钱包里现在能用的 USDT。实际能提多少、能不能提，以用户提现页的检查为准。" side="top" align="start" />
                    </div>
                    {detail.deposits ? (
                      <button type="button" className="ud-kpi-btn ud-kpi-btn-focal" aria-label="查看钱包可用余额明细" onClick={() => locate("funds", "hub-deposit")}>
                        <SplitAmount value={walletUsdtRaw} placeholder={walletUsdtPlaceholder} unit="USDT" size="44" />
                        <ChevronRight size={16} className="ud-kpi-chev" aria-hidden />
                      </button>
                    ) : (
                      <SplitAmount value={walletUsdtRaw} placeholder={walletUsdtPlaceholder} unit="USDT" size="44" />
                    )}
                  </div>
                  <div className="ud-f-side">
                    <span className="ud-lk">UVT 余额<span className="ud-now">当前</span></span>
                    <SplitAmount value={walletUvtRaw} placeholder={walletUvtPlaceholder} unit="UVT" size="22" />
                  </div>
                </div>
              )}
              {(detail.deposits || detail.withdrawals || showFundSummary) && (
                <div className="ud-flows">
                  {(detail.deposits || showFundSummary) && (
                    <div className="ud-flow">
                      {detail.deposits ? (
                        <button type="button" className="ud-fl-top ud-kpi-btn" aria-label="查看累计入金明细" onClick={() => locate("funds", "hub-deposit")}>
                          <span className="ud-fl-k" title={depositExplainTitle}>
                            <i className="ud-sw ud-sw-in" aria-hidden />累计入金
                            {depositIsPartial && <span className="ud-now ud-now-subtle">已核对小计</span>}
                            {depositFullCountReady && fundUsdt && <span className="ud-fl-cnt">{numberLabel(fundUsdt.deposit.count)} 笔</span>}
                          </span>
                          <span className="ud-fl-val">
                            <SplitAmount value={depositTotalRaw} placeholder={depositTotalPlaceholder} unit="USDT" size="26" />
                            <ChevronRight size={14} className="ud-kpi-chev" aria-hidden />
                          </span>
                        </button>
                      ) : (
                        <div className="ud-fl-top">
                          <span className="ud-fl-k" title={depositExplainTitle}>
                            <i className="ud-sw ud-sw-in" aria-hidden />累计入金
                            {depositIsPartial && <span className="ud-now ud-now-subtle">已核对小计</span>}
                            {depositFullCountReady && fundUsdt && <span className="ud-fl-cnt">{numberLabel(fundUsdt.deposit.count)} 笔</span>}
                          </span>
                          <SplitAmount value={depositTotalRaw} placeholder={depositTotalPlaceholder} unit="USDT" size="26" />
                        </div>
                      )}
                      {depositSplitReady && depositSplitWeights ? (
                        depositSplitWeights.aPos && depositSplitWeights.bPos ? (
                          <>
                            <div className="ud-split" role="img" aria-label={`钱包充值 ${walletDepositFmt?.full ?? supportWalletDeposit} USDT，直付购机 ${directPurchaseFmt?.full ?? supportDirectPurchase} USDT`}>
                              <span className="ud-split-a" style={{ flex: depositSplitWeights.aWeight }} />
                              <span className="ud-split-b" style={{ flex: depositSplitWeights.bWeight }} />
                            </div>
                            <div className="ud-fl-leg">
                              <span>
                                <i className="ud-sw ud-sw-in" aria-hidden />钱包充值{" "}
                                <span className="ud-tn" title={`${walletDepositFmt?.full ?? supportWalletDeposit} USDT`} aria-label={`${walletDepositFmt?.full ?? supportWalletDeposit} USDT`}>
                                  {walletDepositFmt?.text ?? supportWalletDeposit} <span className="ud-tu">USDT</span>
                                </span>
                                {fundUsdt?.deposit.walletCount != null && <span className="ud-fl-leg-cnt">· {numberLabel(fundUsdt.deposit.walletCount)} 笔</span>}
                              </span>
                              <span>
                                <i className="ud-sw ud-sw-in-soft" aria-hidden />直付购机{" "}
                                <span className="ud-tn" title={`${directPurchaseFmt?.full ?? supportDirectPurchase} USDT`} aria-label={`${directPurchaseFmt?.full ?? supportDirectPurchase} USDT`}>
                                  {directPurchaseFmt?.text ?? supportDirectPurchase} <span className="ud-tu">USDT</span>
                                </span>
                                {fundUsdt?.deposit.directPurchaseCount != null && <span className="ud-fl-leg-cnt">· {numberLabel(fundUsdt.deposit.directPurchaseCount)} 笔</span>}
                              </span>
                            </div>
                          </>
                        ) : (
                          <p className="ud-split-note">
                            {depositSplitWeights.aPos
                              ? "全部为钱包充值，无直付购机。"
                              : depositSplitWeights.bPos
                                ? "全部为直付购机，无钱包充值。"
                                : "暂无钱包充值与直付购机入账。"}
                          </p>
                        )
                      ) : depositTotalReadable ? (
                        <p className="ud-split-note">暂时无法显示入金构成</p>
                      ) : null}
                      {detail.deposits && depositRecent}
                    </div>
                  )}
                  {(detail.withdrawals || showFundSummary) && (
                    <div className="ud-flow">
                      {detail.withdrawals ? (
                        <button type="button" className="ud-fl-top ud-kpi-btn" aria-label="查看累计提现明细" onClick={() => locate("funds", "hub-withdrawal")}>
                          <span className="ud-fl-k" title={withdrawalExplainTitle}>
                            <i className="ud-sw ud-sw-out" aria-hidden />累计提现
                            {withdrawalIsPartial && <span className="ud-now ud-now-subtle">已核对小计</span>}
                          </span>
                          <span className="ud-fl-val">
                            <SplitAmount value={withdrawalTotalRaw} placeholder={withdrawalTotalPlaceholder} unit="USDT" size="26" />
                            <ChevronRight size={14} className="ud-kpi-chev" aria-hidden />
                          </span>
                        </button>
                      ) : (
                        <div className="ud-fl-top">
                          <span className="ud-fl-k" title={withdrawalExplainTitle}>
                            <i className="ud-sw ud-sw-out" aria-hidden />累计提现
                            {withdrawalIsPartial && <span className="ud-now ud-now-subtle">已核对小计</span>}
                          </span>
                          <SplitAmount value={withdrawalTotalRaw} placeholder={withdrawalTotalPlaceholder} unit="USDT" size="26" />
                        </div>
                      )}
                      {(detail.financial || showFundSummary) && (
                        <div className="ud-pend">
                          {newFunds ? (
                            <>
                              <span className="ud-lk2">
                                <Explain label="提现中金额的口径" content={<>{supportUnfinished === "—" && <p>{fundWhy("unfinished.count", "unfinished.principal")}</p>}<p>钱已从余额扣出、还没到账也没退回的提现本金合计。状态暂时无法确认的单不算在里面。</p></>}>提现中金额</Explain>
                                <span className="ud-now ud-now-subtle">当前</span>
                              </span>
                              <span className="ud-lv">
                                <SplitAmount value={fundRaw(fundUsdt?.unfinished.principal, "unfinished.count", "unfinished.principal")} placeholder={fundPlaceholder(fundUsdt?.unfinished.principal, "unfinished.count", "unfinished.principal")} unit="USDT" size="18" />
                                {unfinishedLine && <small>{unfinishedLine}</small>}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="ud-lk2">
                                <Explain label="提现申请额的口径" content={<>{unknownNote("processingWithdrawalPrincipalTotal")}<p>能核对到的处理中提现本金小计，不是已到账的钱，也不保证覆盖全部历史。</p></>}>提现申请额</Explain>
                              </span>
                              <span className="ud-lv">
                                <SplitAmount value={requestedWithdrawal === "—" ? null : summary.withdrawRequestedUsd} placeholder={requestedWithdrawal === "—" ? "—" : undefined} unit="USDT" size="18" />
                              </span>
                            </>
                          )}
                        </div>
                      )}
                      {detail.withdrawals && withdrawalRecent}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          <section className="rd-panel ud-card" aria-label="资料">
            <header className="ud-c-hd">
              <IconTile tone="users" icon={User} size={22} />
              <h2>资料</h2>
            </header>
            <dl className="ud-ledger">
              <div><dt>用户编码</dt><dd className="ud-mono">{userNo}</dd></div>
              {inviter && <div><dt>邀请人</dt><dd><DetailInviterValue view={inviter} /></dd></div>}
              {profile.supportAdvisor && <div><dt>专属客服</dt><dd><SupportAdvisorValue advisor={profile.supportAdvisor} /></dd></div>}
              <div><dt>手机号</dt><dd><CustomerPhone row={profile} /></dd></div>
              <div><dt>注册时间</dt><dd className="ud-tn">{shortTime(profile.registeredAt)}</dd></div>
              <div>
                <dt>最近登录</dt>
                <dd className="ud-tn">
                  {canReadC1LoginIp(session?.role) && Object.hasOwn(profile, "lastLoginIp") ? (
                    <span className="ud-login-line">
                      <ListTime value={profile.lastLoginAt} primary />
                      <span className="ud-inv-sep" aria-hidden>·</span>
                      {profile.lastLoginIp
                        ? <span className="ud-mono ud-ip" title={profile.lastLoginIp}>{profile.lastLoginIp}</span>
                        : <Explain label="IP —，这次登录没有记下能确认的 IP。" content="这次登录没有记下能确认的 IP。"><span className="rd-weak">IP —</span></Explain>}
                    </span>
                  ) : <ListTime value={profile.lastLoginAt} primary />}
                </dd>
              </div>
            </dl>
          </section>
          {!hasRightCol && quickStrip}
        </div>

        {hasRightCol && (
          <div className="ud-col">
            {shownRisk && (
              <section className="rd-panel ud-card" aria-label="风险">
                <header className="ud-c-hd">
                  <IconTile tone="risk" icon={ShieldAlert} size={22} />
                  <h2>风险</h2>
                  {!supportScope && <span className="ud-c-sub">来自风险评分规则，这页只显示、不重算</span>}
                </header>
                <div className="ud-rk-body">
                  <div className="ud-rk-score" data-tone={hasRiskScore || riskBand !== "—" ? riskTone : "neutral"}>
                    <span className="ud-rk-k">{hasRiskScore || !riskAuthorityReady ? "风险分" : "风险档"}</span>
                    <div className="ud-rk-fig">
                      {hasRiskScore ? (
                        <>
                          <span className="ud-num ud-n44"><span className="i">{riskScore}</span></span>
                          <span className="ud-band" data-tone={riskTone}>{riskBand}</span>
                        </>
                      ) : riskBand === "—" ? (
                        <span className="ud-num ud-n44 ud-num-zero"><span className="i">—</span></span>
                      ) : (
                        <span className="ud-band" data-tone={riskTone}>{riskBand.replace(/风险$/, "")}</span>
                      )}
                    </div>
                  </div>
                  {(flags !== null || showRiskCases) && (
                    <dl className="ud-rk-rows">
                      {flags !== null && (
                        <div>
                          <dt>风险标记</dt>
                          <dd>
                            {flags.length > 0
                              ? flags.map((flag) => <span key={flag} className="ud-flag">{flag}</span>)
                              : <span className="rd-weak">无</span>}
                          </dd>
                        </div>
                      )}
                      {showRiskCases && (
                        <div>
                          <dt>
                            风险案件
                            <Explain label="风险案件的口径" content={openCases === null ? "最近 20 条风险案件暂时无法确认。" : "未关闭的案件数按最近 20 条案件计算。"} side="top" align="end" />
                          </dt>
                          <dd>{openCases === null ? <span className="rd-weak">—</span> : <><b className="ud-tn">{numberLabel(openCases)}</b> 个未关闭</>}</dd>
                        </div>
                      )}
                    </dl>
                  )}
                </div>
              </section>
            )}

            {hasEntries && (
              <section className="rd-panel ud-card" aria-label="处理入口">
                <header className="ud-c-hd">
                  <IconTile tone="system" icon={UserCog} size={22} />
                  <h2>处理入口</h2>
                  <span className="ud-c-sub">{isRobot ? "机器人在这页只能查看，修改请到机器人管理" : "到对应页面办，办完回来点「刷新」"}</span>
                </header>
                <div className="ud-act-row">
                  {canReadC3 && /^[1-9]\d*$/.test(c3UserId) && (balanceBlock ? <Button size="sm" disabledReason={balanceBlock}>调整余额</Button> : <Link className="rd-btn" data-variant="secondary" data-size="sm" href={{ pathname: "/users/assets", query: { userCode: userNo, userId: c3UserId, returnTo: selfHref } }} prefetch={false}><span className="rd-btn-face">调整余额</span></Link>)}
                  {canReadC5 && (loginBlock ? <Button size="sm" disabledReason={loginBlock}>安全与登录设备</Button> : <Link className="rd-btn" data-variant="secondary" data-size="sm" href={{ pathname: "/users/security", query: { userCode: userNo, returnTo: selfHref } }} prefetch={false}><span className="rd-btn-face">安全与登录设备</span></Link>)}
                  {canWriteC1 && <Button size="sm" disabledReason={isRobot ? ROBOT_WRITE_BLOCKED : !c3UserId ? "读不到用户号，刷新后再试" : nicknameBlock} onClick={openNicknameReset}>重置昵称</Button>}
                  {hasLeftEntryButtons && canReadC2 && <span className="ud-act-gap" aria-hidden />}
                  {/* 照详情样板（archetype-detail.html:5,487）与 rollout F05：去 C2 的跳转入口放右侧单独隔开，用次按钮样式，真正冻结在 C2 执行。 */}
                  {canReadC2 && (accountBlock
                    ? <Button size="sm" icon={status === "ACTIVE" && session?.authorities.includes("user_c2_account_freeze") ? <Snowflake size={13} aria-hidden /> : undefined} disabledReason={accountBlock}>{status === "ACTIVE" && session?.authorities.includes("user_c2_account_freeze") ? "冻结账户" : "账户操作"}</Button>
                    : <Link className="rd-btn" data-variant="secondary" data-size="sm" href={{ pathname: "/users/actions", query: { userCode: userNo, source: "C1", returnTo: selfHref } }} prefetch={false}>
                        <span className="rd-btn-face">{c2EntryLabel === "冻结账户" && <Snowflake size={13} aria-hidden />}{c2EntryLabel} →</span>
                      </Link>)}
                </div>
                {canWriteC1 && nicknameBlock && <p className="rd-toolbar-note">{nicknameBlock}</p>}
                {!isRobot && (
                  <dl className="ud-inpage">
                    <div><dt>这页能直接改</dt><dd>{inPageWrites || "这个账号在这页不能改任何内容"}</dd></div>
                    <div><dt>到对应页面办</dt><dd>{otherPageWrites || "无"}</dd></div>
                  </dl>
                )}
                {crossLinks.length > 0 && (
                  <div className="ud-xlinks">
                    <span>去查</span>
                    {crossLinks.map(([label, target]) => <Link key={target} href={{ pathname: target, query: { userCode: userNo, returnTo: selfHref } }} prefetch={false}>{label}</Link>)}
                  </div>
                )}
              </section>
            )}
            {quickStrip}
          </div>
        )}
      </div>

      {/* 单卡大页签（M-02）：多分区用一条大页签；只有一个页签（如机器人用户）时不画页签条，直接显示内容（look F6）。 */}
      {detailTabs.length > 0 && activeTab && (
        <section id="ud-sec-panel" className="rd-panel ud-sec" aria-label="本页分区">
          {detailTabs.length > 1 ? (
            <div ref={tabListRef} className="ud-tabs" data-cols={detailTabs.length} role="tablist" aria-label="本页分区" onKeyDown={onTabKeyDown}>
              {detailTabs.map((tab) => {
                const selected = tab.id === activeTab;
                const showTabRetry = !selected && tab.retryOnline;
                return (
                  <div key={tab.id} className="ud-tab-slot">
                    <button type="button" role="tab" id={tabIds.tab(tab.id)} aria-controls={tabIds.panelId(tab.id)}
                      aria-selected={selected} tabIndex={selected ? 0 : -1} data-alert={tab.failed ? "danger" : tab.alert ? "warn" : undefined}
                      title={!selected ? tab.sumTitle : undefined}
                      onClick={() => selectTab(tab.id)}>
                      <IconTile tone={tab.tone} icon={tab.icon} size={22} />
                      <span className="ud-tb-tx">
                        <b>{tab.label}</b>
                        {selected ? <small className="ud-tb-desc">{tab.desc}</small> : <small className="ud-tb-sum" title={tab.sumTitle}>{tab.sum}</small>}
                      </span>
                    </button>
                    {showTabRetry && (
                      <span className="ud-tab-retry">
                        <InlineRetry onRetry={() => void retryLoginSecurity()} retrying={loading || loginSecurityRetrying} aria-label="重试读取在线登录设备数" />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <header className="ud-c-hd ud-sec-single-hd">
              <IconTile tone={detailTabs[0].tone} icon={detailTabs[0].icon} size={22} />
              <h2 id={tabIds.tab(detailTabs[0].id)}>{detailTabs[0].label}</h2>
              <span className="ud-c-sub">{detailTabs[0].desc}</span>
            </header>
          )}

          {securityPresent && (
            <div className="ud-tp" {...tabIds.panel("security")} hidden={activeTab !== "security"}>
              <div className="ud-tp-grid">
                {detail.sessions && (
                  <>
                    <Block span2 title="登录安全" section={{ sourceStatus: "READY" }} issue={summary.locked === true ? "账号已锁定" : undefined}
                      sub={!hasNewLoginSecurityBlocks ? sessionSub : undefined}
                      note={!hasNewLoginSecurityBlocks ? sessionNote : undefined}>
                      <Values rows={[
                        ["在线登录设备", <OnlineSessionCountValue key="active" status={onlineCountStatus} count={onlineCount} legacyCountText={sessionsFailed ? "—" : numberLabel(summary.activeSessionCount)} onRetry={() => void retryLoginSecurity()} retrying={loading || loginSecurityRetrying} />],
                        ["两步验证", securityValue(summary.twoFactorEnabled, "开启", "关闭")],
                        ["锁定", summary.locked ? <StatusTag tone="warn">是</StatusTag> : securityValue(summary.locked)],
                      ]} />
                      {securityUnread && (
                        <BlockState state="error" compact retryKey="c1-login-security" title="登录安全状态加载失败"
                          detail="账号锁定、两步验证和需重置密码这次没读到，不是没有问题。"
                          onRetry={() => void load()} retrying={loading} retryLabel="刷新整页" />
                      )}
                      {!hasNewLoginSecurityBlocks && sessionListContent}
                    </Block>
                    <AcquisitionBlock status={acquisitionStatus} acquisition={acquisitionData} onRetry={() => void retryLoginSecurity()} retrying={loading || loginSecurityRetrying} />
                    {showLoginDevicesBlock ? (
                      <LoginDevicesBlock
                        // 登录记录没读到（B271）且没手动切过时，默认停在登录记录，让失败卡一打开就看得到。
                        view={chosenLoginListView ?? (sessionsFailed ? "sessions" : "devices")}
                        onViewChange={selectLoginListView}
                        state={loginDevices.state}
                        onPage={(page) => changeLoginDevicesPage(page, loginDevicesPageSize)}
                        onPageSize={(size) => changeLoginDevicesPage(1, size)}
                        onRetry={loginDevices.retry}
                        retrying={loginDevices.retrying}
                        loadingPage={loginDevices.loadingPage}
                        refreshing={loginDevices.refreshing}
                        sessionSub={sessionSub}
                        sessionNote={sessionNote}
                        sessionFilter={sessionFilterControl}
                        sessionBody={sessionRecordsBody}
                        sessionFailed={sessionsFailed}
                      />
                    ) : showAcquisitionBlock && (
                      <Block span2 title="登录记录" section={{ sourceStatus: "READY" }} sub={sessionSub} note={sessionNote}>
                        {sessionListContent}
                      </Block>
                    )}
                  </>
                )}
                {paymentSecurityPort && (
                  <PaymentSecurityBlock flat key={`${readKey}|${paymentSecurityPort.key}`} port={paymentSecurityPort} userLabel={`${displayNickname} · ${userNo}`} reloadKey={reloadTick} canRelease={canReleasePayment} writeBlockedReason={isRobot ? ROBOT_WRITE_BLOCKED : profileWriteBlockedReason} onWriteBusy={setPaymentWriteBusy}
                    onState={onPaymentSecurity} />
                )}
                {paymentMethodsApplicable && (
                  <Block id="hub-payment-methods" title="支付方式" section={{ sourceStatus: "READY" }} failure={paymentError} failureRetry={{ onRetry: () => { void loadPaymentMethods(); }, retrying: paymentLoading }} reloading={paymentRereading}
                    sub={paymentMethods && paymentMethods.total > 0 ? `${paymentMethods.total} 条` : undefined}
                    issue={unfinishedRevokes.length > 0 ? `${unfinishedRevokes.length} 张卡仍可能被扣款` : undefined} issueTone="danger"
                    actions={<>
                      <Check label="显示已解绑" checked={includeUnbound} onChange={(event) => { setIncludeUnbound(event.target.checked); setPaymentPage(1); setRecord(null); }} />
                      <Button variant="ghost" size="sm" aria-label="刷新支付方式" icon={<RefreshCcw size={13} aria-hidden />} loading={paymentLoading} onClick={() => { void loadPaymentMethods(); }}>刷新</Button>
                    </>}>
                    {revokeScanFailed && (paymentLoading ? <p className="rd-note" role="status">正在刷新撤销状态…</p> : <Notice tone="warn">撤销状态读取失败：已解绑的卡有没有撤销完暂时无法确认，点这一行的「刷新」重读。</Notice>)}
                    {unfinishedRevokes.map((method) => (
                      <Notice key={method.id} tone={method.revokeDeadlineAt && new Date(method.revokeDeadlineAt).getTime() < Date.now() ? "danger" : "warn"} title={`${method.brand} ···· ${method.last4}`}>
                        我们这边已解绑，但支付商那边{method.pspRevokeStatus === "FAILED" ? "撤销失败" : method.pspRevokeStatus === "PENDING" ? "还在处理" : "的撤销状态未知"}，这张卡仍可能被扣款，还不算彻底解绑。
                        {method.revokeDeadlineAt && new Date(method.revokeDeadlineAt).getTime() < Date.now() ? " 已超时，请立即联系主管。" : ""}
                        <Explain label="撤销详情" content={[method.revokeCommandNo && `命令 ${method.revokeCommandNo}`, method.revokeAttempts && `已重试 ${method.revokeAttempts} 次`, method.revokeLastError && displayAdminError(method.revokeLastError)].filter(Boolean).join(" · ") || "暂无更多信息"}>撤销详情</Explain>
                      </Notice>
                    ))}
                    <RecordTable label="支付方式" rows={methods} columns={paymentColumns} empty={paymentLoading || paymentConditionStale ? "正在加载支付方式…" : "该用户暂无支付方式"} {...recordProps("payment")} />
                    {!!paymentMethods && paymentMethods.total > 0 && <Pager label="支付方式" total={paymentMethods.total} page={paymentMethods.page} pageSize={paymentMethods.pageSize} sizes={[10, 20, 50]} loading={paymentLoading} onPage={(page) => { setRecord(null); setPaymentPage(page); }} onPageSize={size => { setRecord(null); setPaymentPageSize(size); setPaymentPage(1); }} />}
                  </Block>
                )}
              </div>
            </div>
          )}

          {fundsPresent && (
            <div className="ud-tp" {...tabIds.panel("funds")} hidden={activeTab !== "funds"}>
              <div className="ud-tp-grid">
                <Block id="hub-deposit" title="充值与直付入金" section={detail.deposits}
                  sub={`充值流水最多 30 条 · 共 ${numberLabel(detail.deposits?.total)} 笔`}
                  note={newFunds
                    ? "累计入金包含钱包充值和外部直付购机（直付购机按用户折后实付本金计算，不含折扣与支付手续费）。下表只列已确认的链上充值和停用前的国际卡充值，最多 30 条，银行卡充值和直付购机明细在「充值与收款对账」核对。"
                    : "下表只列已确认的链上充值和停用前的国际卡充值，最多 30 条，银行卡充值和直付购机不在这里。上方累计入金是能核对到的已确认小计，含银行卡充值和直付购机（按折后实付本金），不保证覆盖全部历史，也不是这些行相加。"}
                  noteTitle={newFunds
                    ? undefined
                    : `下表只列已确认的链上充值和停用前的国际卡充值，最多 30 条，银行卡充值和直付购机不在这里。确认总额 ${amountText(detail.deposits?.confirmedUsd)} 是能核对到的小计，含银行卡充值和直付购机（按折后实付本金），不保证覆盖全部历史，也不是这些行相加。`}>
                  <RecordTable label="充值记录" rows={deposits} columns={DEPOSIT_COLUMNS} {...recordProps("deposit")} />
                </Block>
                <Block id="hub-withdrawal" title="提现记录" section={detail.withdrawals} sub={`最多 30 条 · 共 ${numberLabel(detail.withdrawals?.total)} 笔`}
                  issue={fundsAlert ? fundsIssue : undefined} issueTone={withdrawalExceptions > 0 ? "danger" : "warn"}
                  note={newFunds
                    ? "这里最多列 30 条，不是近 30 天；累计提现与提现中金额以上方为准。"
                    : "这里最多列 30 条，不是近 30 天；上方累计提现为能核对到的成功提现本金小计，提现申请额为能核对到的处理中提现本金小计，都不保证覆盖全部历史。"}
                  noteTitle={newFunds
                    ? undefined
                    : `这里最多列 30 条，不是近 30 天。完成总额 ${amountText(detail.withdrawals?.completedUsd)}：能核对到的成功提现本金小计。申请总额 ${amountText(detail.withdrawals?.requestedUsd)}：能核对到的处理中提现本金小计。都不保证覆盖全部历史。`}>
                  <RecordTable label="提现记录" rows={withdrawals} columns={WITHDRAWAL_COLUMNS} {...recordProps("withdrawal")} />
                </Block>
                <Block title="兑换记录" section={detail.financial} failure={exchangeUnread && "账单流水读不到，兑换记录暂时无法确认，不是没有记录。"} failureRetry={WHOLE_PAGE_RETRY}
                  sub={stakingTotal !== undefined ? `质押记录 ${numberLabel(stakingTotal)} 条` : undefined}>
                  <RecordTable label="兑换记录" rows={exchanges} columns={EXCHANGE_COLUMNS} empty={exchangeRead.loading ? "正在加载…" : "暂无兑换记录"} {...recordProps("exchange")} />
                </Block>
                <Block title="账户状态" section={detail.account} note={detail.sessions ? "两步验证在「安全」里看。" : undefined}>
                  <Values rows={[
                    ...(!detail.sessions ? [["两步验证", securityValue(summary.twoFactorEnabled, "开启", "关闭")] as const] : []),
                    ["需重置密码", securityValue(summary.passwordResetRequired)],
                  ]} />
                </Block>
              </div>
            </div>
          )}

          {devicesPresent && (
            <div className="ud-tp" {...tabIds.panel("devices")} hidden={activeTab !== "devices"}>
              <div className="ud-tp-grid ud-g-dev">
                <Block span2 id="hub-devices" title="设备明细" section={detail.devices} sub="最多 200 台"
                  issue={deviceExceptions > 0 ? `${deviceExceptions} 台设备异常` : undefined} issueTone="danger"
                  note="日收益是设定值，不是今天实际到账的收益；在线、活跃和合计都按这里列出的设备算。回收和置换都让设备离线、不退钱；置换会多记一张不能撤销的置换单。">
                  <Values rows={[
                    ["在线 / 活跃", <span key="devact" className="ud-num ud-n18"><span className="i">{numberLabel(detail.devices?.onlineCount)}</span><span className="u">/</span><span className="i" style={{ marginLeft: 5 }}>{numberLabel(detail.devices?.activeCount)}</span></span>],
                    ["设定日收益合计（含已停用设备）", <span key="devrev" className="ud-val-pair"><SplitAmount value={detail.devices?.dailyUsdt} unit="USDT" size="18" /><span className="ud-sep">·</span><SplitAmount value={detail.devices?.dailyNex} unit="UVT" size="18" /></span>],
                  ]} />
                  <RecordTable label="设备明细" rows={devices} columns={deviceColumns} {...recordProps("device")} />
                </Block>
                <Block side title="收益明细" section={detail.earnings ? { sourceStatus: asText(detail.earnings.sourceStatus, "READY") } : undefined} failure={earningsUnread && "账单流水读不到，收益暂时无法确认，不是没有收益。"} failureRetry={WHOLE_PAGE_RETRY}
                  sub={`共 ${numberLabel(detail.earnings?.total)} 条`}
                  note="收益合计按这次读到的账单流水算，不承诺是全部历史。">
                  <Values rows={[
                    ["收益合计", <span key="earntot" className="ud-val-pair"><SplitAmount value={detail.earnings?.totalUsdt} unit="USDT" size="18" /><span className="ud-sep">·</span><SplitAmount value={detail.earnings?.totalNex} unit="UVT" size="18" /></span>],
                    ...(detail.devices ? [] : [["设定日收益合计（含已停用设备）", <span key="earndaily" className="ud-val-pair"><SplitAmount value={detail.earnings?.deviceDailyUsdt} unit="USDT" size="18" /><span className="ud-sep">·</span><SplitAmount value={detail.earnings?.deviceDailyNex} unit="UVT" size="18" /></span>] as const]),
                  ]} />
                  <RecordTable label="收益明细" rows={visibleEarnings} columns={EARNING_COLUMNS} empty={earningsRead.loading ? "正在加载…" : undefined} {...recordProps("earning")} />
                  {earningsTotal > 10 && <Pager label="收益明细" total={earningsTotal} page={earningsPage} pageSize={earningsPageSize} sizes={[10, 20, 50]} onPage={(page) => { setRecord(null); setEarningsPage(page); }} onPageSize={(size) => { setRecord(null); setEarningsPageSize(size); setEarningsPage(1); }} />}
                </Block>
              </div>
            </div>
          )}

          {teamPresent && (() => {
            const deleted = status === "DELETED" || profile.isDeleted === true || profile.isDeleted === 1;
            const teamAnalysisHref = isRobot || deleted ? null : team.analysisHref;
            return (
            <div className="ud-tp" {...tabIds.panel("team")} hidden={activeTab !== "team"}>
              <div className="ud-tp-grid">
                {legacyTeam ? (
                  <Block span2 id="hub-referral" title="推荐团队" section={detail.referral}
                    sub="成员最多 20 位"
                    actions={teamAnalysisHref ? (
                      <Link href={teamAnalysisHref} onNavigate={team.onOpenAnalysis} prefetch={false} className="rd-btn ud-team-analysis-btn" data-variant="secondary" data-size="sm">
                        打开团队分析
                      </Link>
                    ) : undefined}
                    issue={counts.kind === "failed" ? countsHead ?? undefined : undefined}
                    reloading={referralRetrying} live={<span role="status" className="rd-sr-only">{referralFocus.status}</span>}
                    sectionRetry={{ detail: referralError ?? displayAdminReadError(undefined), ...referralRetry }}
                    note="下面最多列 20 位成员，是注册时记下的样本，不是完整名单；上面的人数另算，对不上是正常的。">
                    {referralError && !referralSourceFailed && !referralRetrying && <p className="rd-toolbar-note" data-tone="warn">以下是 {readAt !== null && businessStamp(readAt)}（{businessZone().label}）的数据，刷新失败</p>}
                    <Values rows={[
                      [COUNT_LABELS.direct, countText(counts, "direct")],
                      [<>{COUNT_LABELS.within}<CountsExplain /></>, countText(counts, "within")],
                      [COUNT_LABELS.beyond, countText(counts, "beyond")],
                      [COUNT_LABELS.total, countText(counts, "total")],
                      ["团队订单额", <SplitAmount key="teamvol" value={detail.referral?.teamVolumeUsd} unit="USDT" size="18" />],
                    ]} />
                    {counts.kind === "failed" ? <CountsFacts view={counts} /> : <CountsNotice view={counts} />}
                    <RecordTable label="推荐团队" rows={members} columns={MEMBER_COLUMNS} {...recordProps("member")} />
                  </Block>
                ) : detail.detailTeam && (
                  <DetailTeamSection
                    projection={detail.detailTeam}
                    team={team}
                    counts={counts}
                    supportScope={supportScope}
                    active={activeTab === "team"}
                    readAt={readAt}
                    referralError={referralError}
                    referralRetry={referralRetry}
                    analysisHref={teamAnalysisHref}
                    onOpenAnalysis={team.onOpenAnalysis}
                    live={<span role="status" className="rd-sr-only">{referralFocus.status}</span>}
                  />
                )}
                <Block span2={Boolean(detail.referral && !sectionFailed(detail.vrank))} id="hub-engagement" title="互动与参与" section={detail.engagement ? { sourceStatus: asText(detail.engagement.sourceStatus, "READY") } : undefined}>
                  <RecordTable label="互动与参与" rows={engagement} columns={ENGAGEMENT_COLUMNS} {...recordProps("engagement")} />
                </Block>
                {/* 用户分层和团队等级已在页头展示（look F11 / DP-61）：仅在无推荐团队投影或 vrank 读取失败时渲染非重复字段/失败态。 */}
                {detail.vrank && (!detail.referral || sectionFailed(detail.vrank)) && (
                  <Block title="团队等级" section={detail.vrank}>
                    <Values rows={[
                      [COUNT_LABELS.total, countText(counts, "total")],
                      [COUNT_LABELS.direct, countText(counts, "direct")],
                      ["团队订单额", <SplitAmount key="vrankvol" value={detail.vrank?.teamVolumeUsd} unit="USDT" size="18" />],
                    ]} />
                  </Block>
                )}
              </div>
            </div>
            );
          })()}

          {recordsPresent && (
            <div className="ud-tp" {...tabIds.panel("records")} hidden={activeTab !== "records"}>
              <div className="ud-tp-grid">
                <Block span2 title="参与与通知" section={detail.notifications} sub="最多 20 条" issue={failedPushCount > 0 ? `${failedPushCount} 条推送失败` : undefined} issueTone="danger"
                  note="未读、待发送和失败是另外算的总数，不是这些行相加。点通知编号看时间证据。">
                  <Values rows={[
                    ["未读", <span key="nu" className={`ud-num ud-n18${asNumber(detail.notifications?.unreadCount) === 0 ? " ud-num-zero" : ""}`}><span className="i">{numberLabel(detail.notifications?.unreadCount)}</span><span className="u">条</span></span>],
                    ["待发送", <span key="np" className={`ud-num ud-n18${asNumber(detail.notifications?.pendingPushCount) === 0 ? " ud-num-zero" : ""}`}><span className="i">{numberLabel(detail.notifications?.pendingPushCount)}</span><span className="u">条</span></span>],
                    ["失败", failedPushCount > 0 ? <StatusTag key="failed" tone="danger">{numberLabel(failedPushCount)} 条</StatusTag> : <span key="nf" className="ud-num ud-n18 ud-num-zero"><span className="i">{numberLabel(detail.notifications?.failedPushCount)}</span><span className="u">条</span></span>],
                  ]} />
                  <RecordTable label="参与与通知" rows={notifications} columns={notificationColumns} {...recordProps("notification")} />
                </Block>
                <Block span2 id="hub-orders" title="商城订单" section={detail.commerce ? { sourceStatus: asText(detail.commerce.sourceStatus, "READY") } : undefined} sub="最多 50 单" issue={orderExceptions > 0 ? `${orderExceptions} 单异常` : undefined} issueTone="danger"
                  note="订单总数和活跃订单按这里列出的订单算。">
                  <Values rows={[
                    ["订单总数", <span key="ot" className={`ud-num ud-n18${asNumber(detail.commerce?.total) === 0 ? " ud-num-zero" : ""}`}><span className="i">{numberLabel(detail.commerce?.total)}</span><span className="u">单</span></span>],
                    ["活跃订单", <span key="oa" className={`ud-num ud-n18${asNumber(detail.commerce?.activeOrderCount) === 0 ? " ud-num-zero" : ""}`}><span className="i">{numberLabel(detail.commerce?.activeOrderCount)}</span><span className="u">单</span></span>],
                  ]} />
                  <RecordTable label="商城订单" rows={orders} columns={ORDER_COLUMNS} {...recordProps("order")} />
                </Block>
                {detail.audit && (
                  <section className="ud-blk ud-span2" aria-label="后台操作记录">
                    <div className="ud-blk-hd">
                      <h3>后台操作记录</h3>
                      <span className="ud-blk-sub">最多 20 条 · 这里有 {auditEntries.length} 条</span>
                      {auditEntries.length > 5 && (
                        <span className="ud-blk-end">
                          <Button size="sm" variant="ghost" onClick={() => setAuditAllKey(auditAllKey === readKey ? "" : readKey)}>
                            {auditAllKey === readKey ? "收起" : `查看全部 ${auditEntries.length} 条`}
                          </Button>
                        </span>
                      )}
                    </div>
                    <Timeline entries={auditAllKey === readKey ? auditEntries : auditRecent} label="后台操作记录" />
                  </section>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      <Drawer open={!!current && !!record} onClose={() => setRecord(null)} title={record ? RECORD[record.kind].title : ""} sub={record && current ? RECORD[record.kind].sub(current) : undefined}
        nav={record ? {
          hasPrev: record.index > 0,
          hasNext: record.index < recordRows[record.kind].length - 1,
          onPrev: () => setRecord({ kind: record.kind, row: recordRows[record.kind][record.index - 1] }),
          onNext: () => setRecord({ kind: record.kind, row: recordRows[record.kind][record.index + 1] }),
        } : undefined}
        footer={currentDevice && currentDeviceWritable
          ? <Decision note={isRobot ? ROBOT_WRITE_BLOCKED : deviceBlock(asNumber(currentDevice.id))}
              explain={isRobot || isGiftCodeTrial(currentDevice.sourceChannel) ? undefined : "两个操作都让设备回收并离线，不退钱，不发新设备。回收并记录置换多记一张已完成的置换单，不能撤销；设备回收不留单，回收错了可以到设备运行管理申请撤销回收，另一位超级管理员批准后生效；手机不能撤销。"}
              danger={<Button variant="danger-outline" disabledReason={isRobot ? ROBOT_WRITE_BLOCKED : deviceBlock(asNumber(currentDevice.id))} onClick={() => openDeviceAction(currentDevice, "recycle")}>设备回收</Button>}
              others={<>{robotAdminFooterLink}{goLink}<Button disabledReason={isRobot ? ROBOT_WRITE_BLOCKED : deviceBlock(asNumber(currentDevice.id))} onClick={() => openDeviceAction(currentDevice, "replace")}>回收并记录置换</Button></>} />
          : restoreBlock
            ? <Decision note={restoreBlock} others={<>{robotAdminFooterLink}<Button disabledReason={restoreBlock}>撤销回收</Button></>} />
          : canReadNotificationEvidence && Number.isSafeInteger(currentNotificationId) && currentNotificationId > 0
            ? <Decision primary={<Button onClick={() => { setRecord(null); setNotificationEvidence({ userKey, authEpoch, id: currentNotificationId }); }}>查看时间证据</Button>} />
            : goLink ? <Decision primary={goLink} /> : undefined}>
        {record && current && conclusionOf && <Notice tone={conclusionOf.tone}>{conclusionOf.text}</Notice>}
        {record && current && <Facts>{RECORD[record.kind].facts(current).map(([label, value]) => <Fact key={label} k={label}>{value}</Fact>)}</Facts>}
      </Drawer>

      {actionConfirm && (
        <OperationConfirmModal briefKind={actionConfirm.briefKind}
          action={actionConfirm.action}
          title={actionConfirm.title}
          detail={actionConfirm.detail}
          amplifies={actionConfirm.amplifies ?? false}
          facts={actionConfirm.facts}
          effect={<><StatusTag tone="progress" filled>立即生效</StatusTag>{actionConfirm.irreversible && <IrreversibleTag />}</>}
          confirmLabel={actionConfirm.confirmLabel}
          confirmTone={actionConfirm.confirmTone}
          statedBrief={actionConfirm.statedBrief}
          blockedReason={commandBlock(actionConfirm.kind)}
          reasonMax={200}
          onClose={() => setActionConfirm(null)}
          onConfirm={async (reason) => {
            const blocked = commandBlock(actionConfirm.kind);
            if (blocked) throw new Error(blocked);
            await actionConfirm.run(reason);
            setActionConfirm(null);
          }}
        />
      )}
      {closingCommand && <FundClosureModal label={resultLabel(closingCommand)} createdAt={closingCommand.createdAt} known={closureKnown(pendingOutcomes[closingCommand.commandKey])} blockedReason={profileWriteBlockedReason}
        facts={<Fact k="系统记录">{receiptFact(((outcome) => outcome && "receipt" in outcome ? outcome.receipt : null)(pendingOutcomes[closingCommand.commandKey]), "记录保留")}</Fact>}
        onClose={() => setClosingCommand(null)} onSubmit={(evidence) => closePending(closingCommand, evidence)} />}
      {releasing && <ReleaseModal label={resultLabel(releasing)} onCancel={() => setReleasing(null)} onConfirm={() => releasePending(releasing)}
        explain={`${releasing.legacy ? "这条记录是升级前留下的，不能重试" : "重试被拒说明不了原操作的结果"}，先到操作记录确认原操作有没有生效。这个对象可能仍被锁住。`} />}
      {notificationEvidence && canReadNotificationEvidence
        && notificationEvidence.userKey === userKey && notificationEvidence.authEpoch === authEpoch && (
        <NotificationTimeEvidenceDrawer key={`${userKey}:${authEpoch}:${notificationEvidence.id}`}
          userKey={userKey} notificationId={notificationEvidence.id} actorKey={session?.adminId == null ? undefined : String(session.adminId)}
          canCorrect={canCorrectNotificationTime && !isRobot} writeBlockedReason={profileWriteBlockedReason} onWriteBusy={setNotificationWriteBusy} onPendingChange={syncPending} onCorrected={() => {
            const text = `通知 ${notificationEvidence.id} 已按投递事实校正时间，已读状态保持不变。`;
            setWriteResult({ key: readKey, text, tone: "ok" });
            void load("verify").then(refreshed => {
              if (!refreshed && currentReadKey.current === readKey) setWriteResult({ key: readKey, text: readDenied.current ? `${text}这个账号现在没有查看这个用户的权限，资料没有刷新。` : `${text}资料刷新失败，点「重试」后核对。`, tone: "warn" });
            });
          }} onClose={() => { setNotificationEvidence(null); syncPending(); }} />
      )}
    </RdPage>
  );
}

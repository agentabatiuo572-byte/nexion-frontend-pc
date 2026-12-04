"use client";

/**
 * 免费试用设置（配置页样板，PG-46）：先看试用现在开着没、用得怎么样，再改常用参数；
 * 其他参数进「高级设置」，别处决定的值进「只读项」，试用记录收起，单条详情用抽屉。
 * 修改权 growth_h2_write、取消权 growth_h2_session_cancel、扣款权 growth_h2_session_charge 各判各的，没有就不显示按钮（OP-124）。
 * 强制取消提交审批，批准后执行；强制扣款已退役，历史申请仍可查询。参数修改直接生效，结果未知时保留原操作。
 */
import { APPROVAL_REPLAY_RELEASE, canReadOwnRecoveryProposal, currentRecoveryActor, withLegacyReplayRejection } from "@/lib/admin/abe-recovery-access";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { operatorCopyText } from "@/lib/admin/operator-copy";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Ban, Coins, Copy, History, Lock, RefreshCw, Settings2, SlidersHorizontal, Ticket, TrendingUp, Users } from "lucide-react";
import { KeepText, BlockState, Button, Cell, Change, Conclusion, ConfigList, ConfigRow, Decision, Drawer, Explain, Fact, Facts, Fold, IconButton, IrreversibleTag, JudgmentPoints, Modal, Notice, PageHeader, Pager, Panel, RecordList, ReleaseModal, SectionNav, Stat, StatBand, StatusTag, Table, TableMessage, Td, Th, Tr, useSectionNav, type SectionNavItem, type StateTone } from "@/app/components/rd";
import {
  createH2CommandKey,
  fetchH2TrialParamReceipt,
  fetchH2Trials,
  isH2OutcomeUnknown,
  updateH2TrialBuyList,
  updateH2TrialParam,
} from "@/lib/admin/h-client";
import { fetchA8PermissionDetail } from "@/lib/admin/a8-client";
import { currentAdminSession } from "@/lib/admin/auth-client";
import { buyProductReason, H2_BUY_LIST_ACTION, H2_BUY_LIST_OBJECT, isBuyListVersion, nonBlank, readH2SessionProducts, readH2TrialPurchase, validBuyPricingItems, type BuyList, type BuyListWrite, type TrialTarget } from "@/lib/admin/h2-trial-purchase";
import { usePropose } from "@/lib/admin/use-propose";
import { canRetryH2Cancellation, releaseRejectedH2Cancellation, finishRetiredH2TrialChargeLookup, H2_TRIAL_ACTIONS, pendingH2TrialApprovals, submitH2TrialApproval, type H2TrialApprovalMode } from "@/lib/admin/h2-trial-approval";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { findHighOp } from "@/lib/admin/high-ops-registry";
import { createA2CommandKey, fetchA2ProposalByKey, isA2OutcomeUncertainError, type A2OperationRow } from "@/lib/admin/a2-client";
import { businessClock, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { ADVANCED_TRIAL_GROUPS, COMMON_TRIAL_PARAMS, PRICING_DEFAULT_GROUP, TRIAL_PARAM_HELP, TRIAL_STATE_HELP, trialParamHelp } from "@/lib/admin/config-help/h2-trial";
import { displayAdminError, displayAdminReadError, formatAdminApiError } from "@/lib/admin/error-messages";
import { explicitRejectionCode } from "@/lib/admin/explicit-rejection";
import { ConfirmReadConflict, PendingConfirmRejected } from "@/lib/admin/h-conflict-review";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { getH2PageGuide } from "@/lib/admin/page-guides";
import { createPendingMutationStore, isPendingCommandOwnedBy, isRetryExpired, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import type { ProposeSpec } from "@/lib/admin/propose-or-execute";
import { useReach } from "@/lib/nav/use-reach";
import type { EditSpec } from "../design-kit";
import { AlertTriangle } from "lucide-react";
import { BUY_CONFLICT, BUY_PENDING_NOTE, BUY_READ_FIRST, BUY_READ_INVALID, BUY_REPLAY_NOTE, BUY_SAVED, BuyListPendingNotice, EDIT_LOCKED, UNKNOWN_TOAST, BuySection, buyListRejection, buyReplayEdits, type BuyListDraft, type BuyListPending, type BuyListSubmitResult, type ReviewBuyReplay } from "./h2-trial-buy";
import type { HCtx } from "./types";
import type { LeaveIntent } from "@/lib/nav/leave-navigation";
import { TechInfo } from "../recovery-panel";

/** 整页读取失败后按「重试」读到了：焦点落在第一块的标题，不落到整页外框（BUG-710）。 */
const H2_FIRST_SECTION = { get current() { return document.querySelector<HTMLElement>("[data-section-focus]"); } };

type TrialParam = {
  key: string;
  name: string;
  sub?: string;
  cur: string;
  hot?: boolean | number;
  section?: "newonly" | "live" | "pricing";
  serverOnly?: boolean | number;
  readOnly?: boolean;
  businessDate?: string;
};

type TrialSession = {
  sid: string;
  userId?: number;
  displayName?: string | null;
  state: string;
  shadow: string;
  claimedAt?: string;
  expiresAt?: string;
  cancelledAt?: string;
  chargedAt?: string;
  pendingApproval?: { action?: string | null; submittedBy?: string | null; submittedAt?: string | null } | null;
};

/** 列表格里只留「待审批」，动作、提交人和时间写在抽屉里（PG-43 每格最多两行）。动作名后面带的记录编号抽屉标题下已有，这里去掉，一行放得下。 */
function trialApprovalMeta(approval: NonNullable<TrialSession["pendingApproval"]>, sid: string) {
  const bare = sid.replace(/^trial-/, "");
  return [approval.action?.split(" · ").filter((part) => !part.endsWith(bare)).join(" · "), approval.submittedBy, approval.submittedAt && formatBusinessTimeCompact(approval.submittedAt, "—")].filter(Boolean).join(" · ");
}

type TrialState = { key: string; label: string; tone: string };

type TrialProduct = {
  productNo: string;
  name: string;
  priceUsdt?: number | string;
  stock?: number | string | null;
  status?: string;
  productType?: string;
  inventoryMode?: string;
  selectable?: boolean;
  unavailableReason?: string;
};

// 候选商品都是限量库存，库存一定有数；万一没给，写「—」不写成 0。
const stockText = (product: Pick<TrialProduct, "stock">) => product.stock === null || product.stock === undefined || product.stock === ""
  ? "库存 —"
  : `库存 ${product.stock}`;

type H2Model = {
  stats?: Record<string, any>;
  params: TrialParam[];
  gates: Array<{ gate: string; note?: string }>;
  states: TrialState[];
  sessions: TrialSession[];
  trialProducts?: TrialProduct[];
  j1TrialGate?: { enabled?: boolean };
  modelA?: Record<string, any>;
  serverOnlyFields?: string[];
  sessionsPage?: { total: number; pageNum: number; pageSize: number };
  buyList?: BuyList | "invalid";
  /** 读取带「支持按设备优惠」标识（B125）。 */
  pricing?: boolean;
  trialTarget?: TrialTarget | "invalid";
  writePermissionName?: string;
};

function buyPricingDefaults(params: TrialParam[]) {
  const valueOf = (key: string) => params.find((param) => param.key === key)?.cur;
  return { rate: valueOf("discountRate"), cap: valueOf("discountCapUSD"), early: valueOf("earlyPurchaseDiscountUSD") };
}

const H2_WRITE_PERMISSION = "growth_h2_write";
const H2_READ_PERMISSION = "growth_h2_read";
const OFFSET_CAP = "trialOffsetCapUSD";
const PARAM_CHANGED = "TRIAL_PARAM_CHANGED";
/** 试用目标商品的商城状态；没列的状态只看上架判定，不显示原始值。 */
const TARGET_STATUS: Record<string, string | undefined> = { ON_SALE: "在售", ACTIVE: "在售", PENDING: "草稿", OFF_SALE: "已下架" };

/** 系统或别处决定的值：只读，不给修改入口（PCM-36）。 */
const READ_ONLY_KEYS = ["phaseOpen", "trialPriceUSD", "chargeFailRate"];
const TERMINAL_STATES = ["cancelled", "redeemed", "failed"];
const STATE_TONE: Record<string, StateTone> = { dim: "done", ok: "ok", warn: "warn", bad: "danger" };

/** 读取中不能依据旧数据写入（ST-32）。 */
const READING = "正在加载最新数据，读完再操作";
const LOCKED = "这条记录有一次操作结果未知，先到页面上方处理";
const APPROVAL_SENT = "已提交审批，超级管理员批准后执行，进度到「操作记录与审批」看。";
// 后端的强制扣款走已退役的入口，固定回 410 TRIAL_EXPLICIT_PURCHASE_REQUIRED（AppTrialLifecycleService.redeemOnce）。
const CHARGE_RESULT = "强制扣款已停用，用户要买请到 App 或 H5 试用页确认";
const NO_WRITE = "这个账号已没有这项权限，请有权限的同事处理";
const OWNER_UNKNOWN = "用户信息暂不可用";
const NOT_STORED = "浏览器存不下这次操作，没有提交。换一个窗口再试。";
const ORIGINAL_UNREADABLE = "浏览器里读不到原操作，这次没有发送。记录继续保留，请到操作记录与审批核对。";
const RELEASED = "已解除原操作记录，后台的结果和锁定不变";
// 每个审批框都一样的话，收进生效标签的提示图标（N09）。发起人不能批自己的单（后端 A2_MAKER_CHECKER_REQUIRED）。
const APPROVAL_NOTE = "超级管理员批准后才执行，批准前这条记录不变。发起人不能批自己提交的单。";
const PROPOSAL_STATUS: Record<string, string> = { pending: "待审批", approved: "已批准", rejected: "已驳回", withdrawn: "已撤回", expired: "已过期" };

/** 一次写操作的全部内容。结果未知时原样保存，重试只能发这一份（OP-92、OP-94）。 */
type TrialProposal = { kind: "cancel" | "charge"; sid: string; owner: string; before: string; reason: string; label: string };
type TrialParamCommand = { kind: "param"; paramKey: string; value: string; expectedValue?: string; name: string; reason: string; label: string };
type TrialCommand = TrialProposal | TrialParamCommand;
type PendingCommand = PendingMutationRecord & TrialCommand;
type PendingParam = PendingMutationRecord & TrialParamCommand;
type ParamReview = { record: PendingParam; rejection?: string };
type RetiredCharge = { adminId: number } & (
  | { source: "legacy"; record: ReturnType<typeof pendingH2TrialApprovals>[number] }
  | { source: "redesign"; record: PendingCommand & TrialProposal }
);

const pendingCommands = createPendingMutationStore<PendingCommand>({
  storageKey: "nexion-admin-h2-trial-commands-v1",
  // 过了 24 小时不能再用原号重试，但记录和对象的锁都留着，到操作记录核对（OP-96）。
  retainExpiredRecords: true,
  isValidRecord: (record) => {
    const filled = (...values: unknown[]) => values.every((value) => typeof value === "string" && value.length > 0);
    if (!filled(record.reason, record.label)) return false;
    if (record.kind === "cancel" || record.kind === "charge") return filled(record.sid, record.owner, record.before);
    return record.kind === "param" && filled(record.paramKey, record.name) && typeof record.value === "string"
      && (record.expectedValue === undefined || typeof record.expectedValue === "string");
  },
});

const pendingBuyLists = createPendingMutationStore<BuyListPending>({
  storageKey: "nexion-admin-h2-buy-list-commands-v2",
  retainExpiredRecords: true,
  isValidRecord: (record) => record.fingerprint === H2_BUY_LIST_OBJECT
    && record.requestNo === record.commandKey && record.confirmedActorId === record.commandOwnerId
    && isBuyListVersion(record.version) && nonBlank(record.reason)
    && [record.productNos, record.added, record.removed, record.nextNames]
      .every((values) => Array.isArray(values) && values.every(nonBlank))
    && (record.items === undefined || validBuyPricingItems(record.items, record.productNos)
      && [record.priced?.changed, record.priced?.lines].every((values) => Array.isArray(values) && values.every(nonBlank))),
});

const BUY_VERSION_CONFLICT = "TRIAL_OPTIONS_VERSION_CONFLICT";
const isBuyReplayConflict = (record: BuyListPending) => record.replayRejection === BUY_VERSION_CONFLICT;
const listBuyRecords = () => pendingBuyLists.list().map(withLegacyReplayRejection).reverse();

function forgetBuyConflicts() {
  for (const record of listBuyRecords().filter(isBuyReplayConflict)) {
    pendingBuyLists.forget(record.fingerprint, record.commandKey);
  }
}

function buyListWrite({ items, productNos, version, reason, requestNo, confirmedActorId }: BuyListPending): BuyListWrite {
  const confirmation = { version, reason, requestNo, confirmedActorId };
  return items === undefined ? { productNos, ...confirmation } : { items, ...confirmation };
}

async function checkBuyListOwner(ownerId: number) {
  const auth = await currentAdminSession();
  if (!auth) return "unauthenticated";
  const local = useAdminAuth.getState();
  if (auth.session.adminId !== ownerId || local.session?.adminId !== ownerId) return "mismatch";
  const { role, authorities, passwordChangeRequired } = auth.session;
  if (!local.isAuthenticated || local.logoutPending || local.logoutUnknown || passwordChangeRequired
    || (role !== "superadmin" && role !== "super" && !authorities.includes(H2_WRITE_PERMISSION))) return "forbidden";
  return "ready";
}

const commandScope = (item: TrialCommand) => item.kind === "param" ? `param|${item.paramKey}` : `${item.kind}|${item.sid}`;
const isProposal = (item: TrialCommand): item is TrialProposal => item.kind === "cancel" || item.kind === "charge";
/** label 是进后端提案的 action，不改；页面上统一叫「强制扣款」。 */
const commandTitle = (item: TrialCommand) => (item.kind === "charge" ? `强制扣款 · ${item.sid}` : item.label);

function proposalSpec(item: TrialProposal): ProposeSpec {
  const charge = item.kind === "charge";
  const def = findHighOp(charge ? "h2_trial_charge" : "h2_trial_cancel")!;
  return {
    action: item.label,
    obj: `${item.owner} · ${item.sid}`,
    before: ({ idle: "待启动", active: "试用中", grace: "宽限中", extended: "已延长", cancelled: "已取消", redeemed: "已购买", failed: "扣款失败" } as Record<string, string>)[item.before] ?? item.before,
    after: charge ? "已扣款" : "已取消",
    type: charge ? "fund" : "sos",
    amplifies: charge,
    gate: { roles: [] },
    gateLabel: def.gateLabel,
    reason: item.reason,
    sourceDomain: "H2",
    command: def.buildCommand({ sid: item.sid }),
    target: def.buildTarget({ sid: item.sid }),
  };
}

function text(value: unknown, fallback = "—") {
  if (value == null || value === "") return fallback;
  return String(value);
}

function knownTrialOwner(session: TrialSession): boolean {
  return typeof session.userId === "number" && Number.isSafeInteger(session.userId) && session.userId > 0;
}

function trialOwnerLabel(session: TrialSession): string {
  if (!knownTrialOwner(session)) return OWNER_UNKNOWN;
  const name = typeof session.displayName === "string" ? operatorNicknameText(session.displayName.trim()) : "";
  return `用户编号 ${session.userId}${name ? ` · ${name}` : ""}`;
}

function trialProductReason(reason: string | undefined) {
  return formatAdminApiError(reason, "请到「商品管理与上架条件」核对商品状态");
}

/** 时区只写第一条（TX-25）。 */
function sessionTime(value: string | undefined, zoned = false) {
  return value ? `${formatBusinessTimeCompact(value, "—")}${zoned ? `（${businessZone().label}）` : ""}` : "—";
}

/** 中间省略，全值在悬停和复制里（ST-04）。编号开头都一样，留开头分不出谁是谁。 */
function shortSid(sid: string) {
  return sid.length > 24 ? `${sid.slice(0, 6)}…${sid.slice(-12)}` : sid;
}

/** 接口给「USDT 数 + UVT 数 UVT」，前一个数补上单位。 */
/** 金额有几位写几位，不补零（TX-20）。 */
function shadowText(value: string) {
  return operatorCopyText(text(value)).replace(/^([\d.,]+) \+ /, "$1 USDT + ").replace(/(\.\d*?)0+(?=\D|$)/g, "$1").replace(/\.(?=\D|$)/g, "");
}

function stateTone(state: TrialState | undefined): StateTone {
  // 宽限中、已延长都是还在走的正常状态，不用人处理，不用橙黄（VS-107）。
  if (state?.key === "active" || state?.key === "grace" || state?.key === "extended") return "progress";
  if (state?.key === "idle") return "neutral";
  // 扣款失败是历史结果，这条不用处理，不标红（DT-13）。
  if (state?.key === "failed") return "done";
  return STATE_TONE[state?.tone ?? ""] ?? "neutral";
}

function paramName(param: TrialParam) {
  return TRIAL_PARAM_HELP[param.key]?.label ?? operatorCopyText(param.name);
}

/** 页面上的值。接口存的单位和页面不同时按 scale 换算，比如毫秒写成秒。 */
function paramInput(param: TrialParam) {
  const scale = TRIAL_PARAM_HELP[param.key]?.scale;
  return scale ? String(Number(param.cur) / scale) : text(param.cur, "");
}

/** 金额带千分位，不舍入。 */
function usdt(value: unknown) {
  return `${Number(value).toLocaleString("en-US", { maximumFractionDigits: 6 })} USDT`;
}

function paramValue(param: TrialParam, product: { name: string | null } | undefined) {
  const unit = TRIAL_PARAM_HELP[param.key]?.input?.unit;
  if (param.key === "trialOffsetCapUSD" && text(param.cur, "").trim() === "") return "不设上限";
  if (param.key === "trialProductId") return product?.name ?? text(param.cur);
  if (param.key === "trialPriceUSD") return usdt(param.cur);
  if (param.serverOnly) return operatorCopyText(text(param.cur));
  if (unit === "%") return `减 ${text(param.cur)}%`;
  return unit ? `${paramInput(param)} ${unit}` : text(param.cur);
}

/** 改默认值时其他可购买设备里有几款跟着变（按所改的那一组数），清单读不到时是 unreadable。 */
type DefaultScope = { group: "折扣" | "立减"; follow: number; custom: number } | { group: "折扣" | "立减"; unreadable: true };

function ParamRow({ ctx, param, trialProducts, trialTarget, send, reach, blocked, seatsLeft, buyListNos, hasBuyList, pricing, scope, readLatest, review, clearReview }: {
  ctx: HCtx;
  param: TrialParam;
  trialProducts: TrialProduct[];
  trialTarget?: TrialTarget | "invalid";
  send: (item: TrialCommand) => Promise<void>;
  reach: ReturnType<typeof useReach>;
  blocked?: string;
  /** 今日实际剩余。修改框盖住了页面，不能让人回头看，直接写数字。 */
  seatsLeft?: string;
  /** 「其他可购买设备」的商品编号；读到了才传。换试用目标商品时，旧目标不在里面要提醒一句。 */
  buyListNos?: string[];
  hasBuyList: boolean;
  /** 读取带「支持按设备优惠」标识：三项按默认值的说法写。 */
  pricing?: boolean;
  scope?: DefaultScope;
  readLatest: (key: string) => Promise<TrialParam>;
  review?: ParamReview;
  clearReview: () => void;
}) {
  const { openActionConfirm } = ctx;
  const help = trialParamHelp(param.key, hasBuyList, pricing);
  const name = pricing && help?.label ? help.label : paramName(param);
  const isOffsetCap = param.key === OFFSET_CAP;
  const isProduct = param.key === "trialProductId";
  const current = paramInput(param);
  const currentProduct = isProduct ? trialProducts.find((product) => product.productNo === current) : undefined;
  const currentTarget = isProduct && trialTarget !== "invalid" && trialTarget?.productNo === current ? trialTarget : undefined;
  const targetStatusUnknown = isProduct && trialTarget !== undefined && !currentTarget;
  const currentDisplayProduct = currentTarget ?? currentProduct;
  const when = help?.when ?? (param.section === "newonly" ? "立即生效，只影响新试用" : "立即生效");
  const productHref = `/devices/pricing?sku=${encodeURIComponent(current)}`;

  const formSequence = useRef(0);

  const hasOtherProduct = isProduct && trialProducts.some((product) => product.selectable && product.productNo !== current);
  // 没有别的可选时没什么好改，不开框。当前商品可选就写「只有这一个」，也不可选就写「没有可选商品」。
  const deadEndLead = !isProduct || hasOtherProduct ? undefined : currentProduct?.selectable ? "现在只有这一个可选" : "没有可选商品";
  const productDeadEnd = deadEndLead && `${deadEndLead}。要换，先到「商品管理与上架条件」给别的在售商品开「允许试用」`;
  // 商品退出「允许试用」后不会出现在候选列表里，这里读不到它（REV2-03）。
  const productMissing = isProduct && !currentProduct;

  const capConflict = (opened: TrialParam, draft: string) => new ConfirmReadConflict({
    preserveReason: true,
    readLatest: async () => {
      const latest = await readLatest(OFFSET_CAP);
      open(latest, { draft, prior: opened });
      return false;
    },
    renderNotice: (read) => <Notice tone="warn" action={<Button size="sm" onClick={read}>读取最新</Button>}>
      {formatAdminApiError(PARAM_CHANGED, PARAM_CHANGED)}
    </Notice>,
  });

  const open = (baseline: TrialParam, recovery?: { draft: string; prior?: TrialParam; reason?: string; rejection?: ConfirmReadConflict | PendingConfirmRejected }) => {
    const current = paramInput(baseline);
    const displayCurrent = paramValue(baseline, currentDisplayProduct);
    const submit = async (reason: string, value?: string) => {
      const normalizedValue = (value ?? "").trim();
      const rejected = help?.reject?.(normalizedValue);
      if (rejected) throw new Error(rejected);
      try {
        await send({
          kind: "param", paramKey: param.key,
          value: help?.scale ? String(Math.round(Number(normalizedValue) * help.scale)) : normalizedValue,
          expectedValue: isOffsetCap ? baseline.cur : undefined,
          name, reason, label: `调整试用参数 · ${name}`,
        });
      } catch (cause) {
        if (isOffsetCap && explicitRejectionCode(cause) === PARAM_CHANGED) throw capConflict(baseline, normalizedValue);
        throw cause;
      }
    };
    // 怎么填留一句单位和范围，其余进提示图标。
    const hint = (hintText: string | undefined, more: string | undefined) => (hintText || more) && <>{hintText}{more && <Explain label={`${name}怎么填`} content={more} />}</>;
    const offsetClear = isOffsetCap && current ? "要清空点「不设上限」。" : "";
    const seatsNote = param.key === "seatsLeftToday" ? (seatsLeft === undefined ? "今日实际剩余读不到。" : `今日还可领取试用 ${seatsLeft} 人。`) : "";
    const edit: EditSpec | undefined = isProduct ? {
      kind: "select",
      label: "换成",
      options: trialProducts.map((product) => product.productNo),
      optionLabels: Object.fromEntries(trialProducts.map((product) => [product.productNo, (
        <span className="h2-product-option" key={product.productNo}>
          <span className="h2-product-dot" aria-hidden />
          <span className="h2-product-name">{product.name}{product.productNo === current && <small>当前</small>}</span>
          <span className="h2-product-meta">{stockText(product)} · {usdt(product.priceUsdt)}</span>
          {!product.selectable && <span className="h2-product-reason">不可选：{trialProductReason(product.unavailableReason)}</span>}
        </span>
      )])),
      // 当前商品在列表里只标「当前」，不能再选；不传 current，当前值就只出现这一处。
      disabledOptions: trialProducts.filter((product) => !product.selectable || product.productNo === current).map((product) => product.productNo),
    } : {
      kind: help?.input ? "number" : "text",
      current: isOffsetCap && !current ? "不设上限" : current,
      disallowCurrent: true,
      ...help?.input,
      emptyOption: isOffsetCap && current ? "不设上限" : undefined,
      hint: hint(help?.how && `${help.how}${offsetClear}${seatsNote}`, help?.howMore),
      preview: help?.whatIf && ((value) => {
        const rejected = help.reject?.(value);
        return rejected ? <span className="h2-field-warn">{rejected}</span> : help.whatIf!(value);
      }),
    };
    if (edit && recovery) edit.initialValue = recovery.draft;
    openActionConfirm({
      formKey: --formSequence.current,
      initialReason: recovery?.reason,
      initialRejection: recovery?.rejection,
      briefKind: "config",
      action: `调整试用参数 · ${operatorCopyText(param.name)}`,
      title: <>调整{name}<Explain label={`${name}的说明`} rows={[{ k: "这是什么", v: help?.what ?? operatorCopyText(param.sub ?? "") }, { k: "显示位置", v: help?.where }]} /></>,
      detail: (
        <>
          <b>{name}</b> · 当前 <span className="mono">{displayCurrent}</span>。
          {param.serverOnly ? "这个值只由系统使用，页面不显示。" : ""}
          {isProduct && currentProduct && !currentProduct.selectable ? (
            <span className="rd-form-error">试用目标商品不可用 · {stockText(currentProduct)} · {trialProductReason(currentProduct.unavailableReason)}</span>
          ) : null}
        </>
      ),
      amplifies: false,
      edit,
      facts: !isProduct && scope ? <Facts>
        {recovery?.prior && recovery.prior.cur !== baseline.cur && <Fact k={name}><Change from={paramValue(recovery.prior, undefined)} to={displayCurrent} /></Fact>}
        {"unreadable" in scope ? <>
          <Fact k="一起变">用户本人的试用设备</Fact>
          <Fact k="其他可购买设备">暂时读不到</Fact>
        </> : <>
          <Fact k="一起变">用户本人的试用设备{scope.follow > 0 && ` · 其他可购买设备 ${scope.follow} 款`}</Fact>
          {scope.custom > 0 && <Fact k="不变">其他可购买设备 {scope.custom} 款（单独设了{scope.group}）</Fact>}
        </>}
      </Facts> : isProduct ? <Facts>
        <Fact k="现在">{currentProduct?.name ?? (current || "未设置")}{productMissing && "，不在可选列表"}<Explain label="可选条件和商品编号" content={<>
          <p>{help?.howMore}</p>
          <RecordList label="可选商品编号" records={trialProducts.map((product) => ({ id: product.productNo, value: product.name, reference: product.productNo }))} />
        </>} /></Fact>
      </Facts> : recovery?.prior && recovery.prior.cur !== baseline.cur ? <Facts>
        <Fact k={name}><Change from={paramValue(recovery.prior, undefined)} to={displayCurrent} /></Fact>
      </Facts> : undefined,
      ...(isProduct && buyListNos && !buyListNos.includes(current) ? { facts: <>
        <Facts>
          <Fact k="现在">{currentProduct?.name ?? (current || "未设置")}{productMissing && "，不在可选列表"}<Explain label="可选条件和商品编号" content={<>
            <p>{help?.howMore}</p>
            <RecordList label="可选商品编号" records={trialProducts.map((product) => ({ id: product.productNo, value: product.name, reference: product.productNo }))} />
          </>} /></Fact>
        </Facts>
        <p className="h2-target-note"><AlertTriangle size={14} strokeWidth={1.9} aria-hidden /><span>换掉后，{currentProduct?.name ?? current} 不在其他可购买设备里，新领取的用户不能用试用抵扣金买它</span></p>
      </> } : {}),
      reasonPlaceholder: "写清调整原因和依据",
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      confirmLabel: "确认修改，立即生效",
      // 标题行写影响谁（OP-48）。这是什么和显示位置在标题旁的提示图标里。
      statedBrief: { impact: help?.impact ?? help?.what ?? operatorCopyText(param.sub ?? ""), check: "核对新值和生效范围，理由写清调整原因和依据。" },
      run: submit,
    });
  };

  useEffect(() => {
    if (!review || !ctx.can(H2_WRITE_PERMISSION)) return;
    const { record, rejection } = review;
    const draft = help?.scale ? String(Number(record.value) / help.scale) : record.value;
    if (rejection === PARAM_CHANGED && isOffsetCap && record.expectedValue !== undefined) {
      const prior = { ...param, cur: record.expectedValue };
      open(prior, { draft, reason: record.reason, rejection: capConflict(prior, draft) });
    } else {
      open(param, { draft, reason: record.reason,
        rejection: new PendingConfirmRejected(formatAdminApiError(rejection ?? "", "原申请没有执行，核对拟改的内容后重新确认。")) });
    }
    clearReview();
  }, [review, clearReview]); // The retained command triggers one new confirmation.

  const targetStatus = currentTarget?.status ? TARGET_STATUS[currentTarget.status] : undefined;
  const statusExplainsBlock = currentTarget?.unavailableReason === "PRODUCT_NOT_AVAILABLE"
    && (currentTarget.status === "PENDING" || currentTarget.status === "OFF_SALE");
  // 名称这一列只放名称和提示图标（PG-46）；库存、阻断原因和入口是值的补充，排在值后面。
  const listingBlocked = currentTarget?.listingAllowed === false;
  const productLine = [
    targetStatusUnknown ? "商城状态暂时无法判断" : typeof targetStatus === "string" && (!listingBlocked || statusExplainsBlock) && targetStatus,
    !targetStatusUnknown && !listingBlocked && currentDisplayProduct && stockText(currentDisplayProduct),
    listingBlocked && !statusExplainsBlock && buyProductReason(currentTarget.unavailableReason, currentTarget.status),
    productMissing && "不在可选列表",
    // 阻断原因要看得见，不只放在灰按钮的提示里（OP-126）。
    deadEndLead,
  ].filter(Boolean).join(" · ");
  const productLink = isProduct && reach(productHref) && <Link className="rd-link" href={productHref} prefetch={false}>到商品管理与上架条件查看</Link>;

  return (
    <ConfigRow
      name={name}
      what={help?.what ?? operatorCopyText(param.sub ?? "")}
      when={when}
      where={help?.where}
      note={[currentDisplayProduct && `商品编号 ${currentDisplayProduct.productNo}`, productDeadEnd, pricing && help?.who].filter(Boolean).join("。") || undefined}
      value={paramValue(param, currentDisplayProduct)}
      sub={productLine || productLink ? <>{productLine}{productLine && productLink && " · "}{productLink}</> : undefined}
      action={ctx.can(H2_WRITE_PERMISSION) ? (describedBy) => <Button size="sm" aria-label={`调整 ${name}`} aria-describedby={describedBy} disabledReason={blocked ?? productDeadEnd} onClick={() => open(param)}>调整</Button> : undefined}
    />
  );
}

function ReadOnlyRow({ param, action }: { param: TrialParam; action?: ReactNode }) {
  const help = TRIAL_PARAM_HELP[param.key];
  return <ConfigRow name={paramName(param)} what={help?.what ?? operatorCopyText(param.sub ?? "")} when={help?.when} value={paramValue(param, undefined)} action={action ?? "只读"} />;
}

export function H2Trial({ ctx }: { ctx: HCtx }) {
  const { toast, openActionConfirm } = ctx;
  const canWrite = ctx.can(H2_WRITE_PERMISSION);
  const canReadPermissionName = ctx.can("platform_a8_read");
  const canCancel = ctx.can("growth_h2_session_cancel");
  const canCharge = ctx.can("growth_h2_session_charge");
  const adminSession = useAdminAuth((state) => state.session);
  const [legacyApprovals, setLegacyApprovals] = useState<ReturnType<typeof pendingH2TrialApprovals>>([]);
  const propose = usePropose();
  const reach = useReach();
  const [model, setModel] = useState<H2Model | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [readAt, setReadAt] = useState("");
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionPageSize, setSessionPageSize] = useState(20);
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  const [currentSid, setCurrentSid] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingCommand[]>([]);
  const [recovering, setRecovering] = useState("");
  const [pendingNotes, setPendingNotes] = useState<Record<string, string>>({});
  const [releasing, setReleasing] = useState<PendingCommand | null>(null);
  const [legacyReleaseKey, setLegacyReleaseKey] = useState<string | null>(null);
  const [queryMissing, setQueryMissing] = useState<string[]>([]);
  const [retiredCharge, setRetiredCharge] = useState<RetiredCharge | null>(null);
  const [chargeLookup, setChargeLookup] = useState<{ missing?: boolean; ticket?: A2OperationRow; error?: string }>({});
  const [chargeLookupBusy, setChargeLookupBusy] = useState(false);
  const [buyRecords, setBuyRecords] = useState<BuyListPending[]>([]);
  const [retryingBuyList, setRetryingBuyList] = useState(false);
  const [buyRetryDenied, setBuyRetryDenied] = useState<string>();
  const [releasingBuyList, setReleasingBuyList] = useState<string>();
  const [paramReview, setParamReview] = useState<ParamReview>();
  const clearParamReview = useCallback(() => setParamReview(undefined), []);
  const reviewBuyReplay = useRef<ReviewBuyReplay | null>(null);
  const [buyReadError, setBuyReadError] = useState<string>();
  const [buyLoading, setBuyLoading] = useState(false);
  const [catalogWritePermissionName, setCatalogWritePermissionName] = useState<string>();
  const ownedBuyRecords = buyRecords.filter(record => adminSession && isPendingCommandOwnedBy(record, adminSession.adminId));
  const buyPending = ownedBuyRecords.find(record => !isBuyReplayConflict(record));
  const buyReplayConflict = ownedBuyRecords.find(isBuyReplayConflict);
  // 重试被拒只认存储层的 replayRejection；更早写进 retryRejection 的记录读出时并过来。
  const syncBuyPending = useCallback(() => setBuyRecords(listBuyRecords()), []);
  const reloadEpochRef = useRef(0);
  const buyLeaveGuard = useRef<((next: () => void, intent?: LeaveIntent) => void) | null>(null);
  const fullReadInProgress = useRef(true);
  const readsAllowParamWrite = useRef(false);
  const buyReadEpochRef = useRef(0);
  const latestBuyList = useRef<BuyList>(undefined);
  const syncPending = useCallback(() => setPending(pendingCommands.list()), []);
  const notePending = (record: PendingCommand, note: string) => setPendingNotes((current) => ({ ...current, [record.commandKey]: note }));

  const reload = useCallback(async () => {
    const requestEpoch = ++reloadEpochRef.current;
    ++buyReadEpochRef.current;
    fullReadInProgress.current = true;
    readsAllowParamWrite.current = false;
    latestBuyList.current = undefined;
    setBuyLoading(false);
    setLoading(true);
    try {
      const raw = await fetchH2Trials(sessionPage, sessionPageSize);
      if (requestEpoch !== reloadEpochRef.current) return;
      const nextModel = { ...raw, ...readH2TrialPurchase(raw) } as H2Model;
      readsAllowParamWrite.current = true;
      latestBuyList.current = nextModel.buyList === "invalid" ? undefined : nextModel.buyList;
      setBuyReadError(undefined);
      setModel(nextModel);
      setReadAt(businessClock(Date.now()));
      setError(null);
      return nextModel;
    } catch (err) {
      if (requestEpoch !== reloadEpochRef.current) return;
      setError(displayAdminReadError(err));
    } finally {
      if (requestEpoch === reloadEpochRef.current) {
        fullReadInProgress.current = false;
        setLoading(false);
      }
    }
  }, [sessionPage, sessionPageSize]);

  const readLatestParam = async (key: string) => {
    const latest = (await reload())?.params?.find(param => param.key === key);
    if (!latest || typeof latest.cur !== "string") throw new Error(BUY_READ_INVALID);
    return latest;
  };

  const reloadBuyList = useCallback(async (requireList = false) => {
    if (fullReadInProgress.current) throw new Error(READING);
    const attempt = ++buyReadEpochRef.current;
    latestBuyList.current = undefined;
    setBuyLoading(true);
    try {
      const raw = await fetchH2Trials(sessionPage, sessionPageSize);
      if (attempt !== buyReadEpochRef.current) throw new Error(READING);
      const { buyList, pricing, trialTarget } = readH2TrialPurchase(raw);
      const params = Array.isArray(raw.params) ? raw.params as TrialParam[] : undefined;
      const defaults = pricing ? params?.filter((param) => Object.hasOwn(PRICING_DEFAULT_GROUP, param?.key)) ?? [] : [];
      const pricingDefaults = pricing ? buyPricingDefaults(defaults) : undefined;
      const refreshTarget = buyList !== undefined && buyList !== "invalid";
      const trialProducts = Array.isArray(raw.trialProducts) ? raw.trialProducts as TrialProduct[] : undefined;
      if (refreshTarget && (!params || !trialProducts || (pricingDefaults && !Object.values(pricingDefaults).every(nonBlank)))) {
        throw new Error(BUY_READ_INVALID);
      }
      const targetParam = refreshTarget ? params?.find((param) => param?.key === "trialProductId") : undefined;
      const refreshedParams = targetParam ? [...defaults, targetParam] : defaults;
      setModel((previous) => previous && {
        ...previous, buyList, pricing,
        ...(refreshTarget ? { trialTarget, trialProducts } : {}),
        params: defaults.length || refreshTarget ? [
          ...previous.params.filter(({ key }) => !(defaults.length && Object.hasOwn(PRICING_DEFAULT_GROUP, key))
            && !(refreshTarget && key === "trialProductId")),
          ...refreshedParams,
        ] : previous.params,
      });
      if (buyList === "invalid" || (requireList && !buyList)) throw new Error(BUY_READ_INVALID);
      latestBuyList.current = buyList;
      setBuyReadError(undefined);
      return { list: buyList, pricing: pricingDefaults, trialTargetNo: targetParam?.cur };
    } catch (cause) {
      if (attempt === buyReadEpochRef.current) setBuyReadError(displayAdminReadError(cause));
      throw cause;
    } finally {
      if (attempt === buyReadEpochRef.current) setBuyLoading(false);
    }
  }, [sessionPage, sessionPageSize]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => syncPending(), [syncPending]);
  useEffect(() => syncBuyPending(), [adminSession?.adminId, syncBuyPending]);
  useEffect(() => { setLegacyApprovals(adminSession ? pendingH2TrialApprovals(adminSession.adminId) : []); }, [adminSession]);
  const showBuySection = model?.buyList !== undefined;
  useEffect(() => {
    setCatalogWritePermissionName(undefined);
    if (!showBuySection || model?.writePermissionName || canWrite || !canReadPermissionName) return;
    let active = true;
    void fetchA8PermissionDetail(H2_WRITE_PERMISSION).then((permission) => {
      if (active && permission?.permissionCode === H2_WRITE_PERMISSION && nonBlank(permission.permissionName)) {
        setCatalogWritePermissionName(permission.permissionName);
      }
    }).catch(() => { /* H2's existing read-only sentence is the fallback. */ });
    return () => { active = false; };
  }, [adminSession?.adminId, showBuySection, model?.writePermissionName, canWrite, canReadPermissionName]);
  const writePermissionName = model?.writePermissionName ?? (showBuySection && canReadPermissionName ? catalogWritePermissionName : undefined);

  // 后端仍返回旧邀请配置和延长参数，先过滤再分区，避免展示、计数或进入保存流程。
  const params = useMemo(() => (model?.params ?? []).filter((param) => param.key !== "autoChargeAtEnd" && ![
    "autoPushEnabled",
    "autoPushDelayMs",
    "autoPushCooldownHours",
    "autoPushMaxPerSession",
    "extensionDays",
    "highQualityThresholdUSD",
  ].includes(param.key)), [model?.params]);
  const states = useMemo(() => new Map((model?.states ?? []).map((state) => [state.key, state])), [model?.states]);
  const paramOf = (key: string) => params.find((param) => param.key === key);
  const isReadOnly = (param: TrialParam) => !!param.readOnly || READ_ONLY_KEYS.includes(param.key);
  const stats = model?.stats ?? {};
  const trialProducts = model?.trialProducts ?? [];
  const seats = paramOf("actualSeatsLeftToday");
  const seatsKnown = !!seats && seats.cur !== "UNKNOWN";
  const productNo = paramOf("trialProductId")?.cur;
  const product = trialProducts.find((item) => item.productNo === productNo);
  const phaseClosed = paramOf("phaseOpen")?.cur === "关闭";
  // 找不到也算不可用：商品退出「允许试用」后不在候选列表里，用户开始试用会被拒（REV2-03）。
  const productBlocked = !product || !product.selectable;
  const target = model?.trialTarget;
  // 目标在候选里可选，但没过上架条件时，开始试用同样会被拒。
  const blockedTarget = !productBlocked && target && target !== "invalid" && target.productNo === productNo && !target.listingAllowed ? target : undefined;
  const j1Closed = model?.j1TrialGate?.enabled === false;

  const commonParams = COMMON_TRIAL_PARAMS.flatMap((key) => paramOf(key) ?? []);
  const readOnlyParams = params.filter((param) => param.key !== "actualSeatsLeftToday" && isReadOnly(param));
  const advancedGroups = [
    ...ADVANCED_TRIAL_GROUPS.map((group) => ({ title: group.title as string, params: (group.keys as readonly string[]).flatMap((key) => paramOf(key) ?? []).filter((param) => !isReadOnly(param)) })),
    { title: "其他", params: params.filter((param) => !isReadOnly(param) && !(COMMON_TRIAL_PARAMS as readonly string[]).includes(param.key) && !ADVANCED_TRIAL_GROUPS.some((group) => (group.keys as readonly string[]).includes(param.key))) },
  ].filter((group) => group.params.length > 0);
  const advancedCount = advancedGroups.reduce((sum, group) => sum + group.params.length, 0);

  // 读取结果里没有这块数据时整块不显示，导航也没有这一项。
  const buyRead = model?.buyList;
  const buyList = buyRead === "invalid" ? undefined : buyRead;
  const buyInvalid = buyRead === "invalid" || !!buyReadError;
  // 读取带「支持按设备优惠」标识时：三项是默认值，可购买设备显示「优惠」列和单独设置（B125）。
  const pricingOn = !!model?.pricing && showBuySection;
  const pricingDefaults = pricingOn ? buyPricingDefaults(params) : undefined;
  const scopeOf = (key: string): DefaultScope | undefined => {
    const group = PRICING_DEFAULT_GROUP[key];
    if (!pricingOn || !group) return;
    if (!buyList?.pricing || buyInvalid) return { group, unreadable: true };
    const follow = buyList.items.filter((item) => group === "折扣" ? item.pricing?.discountRate === null : item.pricing?.earlyPurchaseDiscountUSD === null).length;
    return { group, follow, custom: buyList.items.length - follow };
  };
  const buyBlock = loading || buyLoading ? READING : buyPending ? EDIT_LOCKED : buyReadError || buyReplayConflict ? BUY_READ_FIRST : undefined;
  const sessionsRead = model?.sessions ?? [];
  const sessionsInvalid = sessionsRead.some((session) => readH2SessionProducts(session) === "invalid");
  const sections: SectionNavItem[] = [
    { id: "common", label: "常改参数", alert: productBlocked || !!blockedTarget },
    ...(showBuySection ? [{ id: "buy", label: "可购买设备", alert: buyInvalid || !!buyPending || !!buyReplayConflict }] : []),
    { id: "advanced", label: "高级设置" },
    { id: "readonly", label: "只读项", alert: phaseClosed },
    { id: "records", label: "试用记录", alert: pending.length > 0 || sessionsInvalid },
  ];
  const nav = useSectionNav(sections, { ready: !!model, onReveal: (id) => setFolds((current) => ({ ...current, [id]: true })) });

  const sessions = sessionsInvalid ? [] : sessionsRead;
  const currentIndex = sessions.findIndex((session) => session.sid === currentSid);
  const current = currentIndex >= 0 ? sessions[currentIndex] : null;

  /**
   * 四种写操作共用一条路，做法同提现审核：先把原操作存好再发（OP-92）。确定失败丢号，留在确认框；
   * 结果未知保号，关框，转成页面上方的待确认，同一对象确认前不能再操作（OP-93）。
   * 重试的是保留下来的原命令时，确定失败也证明不了原命令的结果，继续保留。
   */
  const sendCommand = async (item: TrialCommand) => {
    if (item.kind === "charge") throw new Error(CHARGE_RESULT);
    const scope = commandScope(item);
    const retained = pendingCommands.get(scope);
    if (item.kind === "param" && !retained && !readsAllowParamWrite.current) throw new Error(READING);
    const key = retained ?? (item.kind === "param" ? createH2CommandKey("h2-param") : createA2CommandKey("h2-trial-session"));
    pendingCommands.remember(scope, key, item);
    if (!pendingCommands.isDurablyStored(scope, key)) {
      if (!retained) pendingCommands.forget(scope, key);
      throw new Error(NOT_STORED);
    }
    try {
      if (item.kind === "param") await updateH2TrialParam(item.paramKey, item.value, item.reason, key, item.expectedValue);
      else await propose(() => undefined, { ...proposalSpec(item), commandKey: key });
    } catch (cause) {
      const unknown = isProposal(item) ? isA2OutcomeUncertainError(cause) : isH2OutcomeUnknown(cause);
      if (!unknown && !retained) pendingCommands.forget(scope);
      syncPending();
      if (!unknown) throw cause;
      setCurrentSid(null);
      toast(UNKNOWN_TOAST, "warn");
      return;
    }
    pendingCommands.forget(scope);
    syncPending();
    if (isProposal(item)) {
      toast(APPROVAL_SENT, "success");
      await reload();
      return;
    }
    await reload();
    toast(`${item.name} 已更新`, "success");
  };

  const handleBuySessionStop = (kind: "unauthenticated" | "forbidden" | "mismatch", ownerId: number, message?: string) => {
    if (kind === "unauthenticated") {
      const auth = useAdminAuth.getState();
      if (auth.session?.adminId === ownerId) auth.signOut();
    } else {
      announcePermissionDenied(kind === "mismatch" ? "当前登录账号已变更，这次没有发送。" : message);
    }
  };

  const submitBuyList = async (draft: BuyListDraft): Promise<BuyListSubmitResult> => {
    const ownerId = adminSession?.adminId;
    if (!ownerId || !canWrite) throw new Error("ADMIN_PERMISSION_DENIED");
    const session = await checkBuyListOwner(ownerId);
    if (session !== "ready") {
      handleBuySessionStop(session, ownerId);
      return { kind: "stopped" };
    }
    const latest = latestBuyList.current;
    if (!latest) throw new Error(READING);
    if (latest.version !== draft.version || latest.pricing !== (draft.items !== undefined)) return { kind: "conflict" };
    const records = listBuyRecords();
    if (records.some(record => !isBuyReplayConflict(record))) {
      syncBuyPending();
      throw new Error(EDIT_LOCKED);
    }
    if (records.some(isBuyReplayConflict)) throw new Error(BUY_READ_FIRST);
    const commandKey = createH2CommandKey("h2-buy-list");
    pendingBuyLists.remember(H2_BUY_LIST_OBJECT, commandKey, { ...draft, requestNo: commandKey, confirmedActorId: ownerId });
    const record = pendingBuyLists.list().find((item) => item.commandKey === commandKey);
    if (!record || record.commandOwnerId !== ownerId || !pendingBuyLists.isDurablyStored(H2_BUY_LIST_OBJECT, commandKey)) {
      pendingBuyLists.forget(H2_BUY_LIST_OBJECT, commandKey);
      throw new Error(NOT_STORED);
    }
    try {
      const outcome = await updateH2TrialBuyList(buyListWrite(record));
      if (outcome.kind !== "unknown") pendingBuyLists.forget(H2_BUY_LIST_OBJECT, commandKey);
      // 首发就被账号核对拒绝：后端没有执行，不留待确认。
      if (outcome.kind === "accountMismatch") {
        announcePermissionDenied(outcome.message);
        return { kind: "stopped" };
      }
      if (outcome.kind === "forbidden" || outcome.kind === "unauthenticated") {
        if (outcome.kind === "forbidden" || !useAdminAuth.getState().logoutPending) {
          handleBuySessionStop(outcome.kind, ownerId);
        }
        return { kind: "stopped" };
      }
      return outcome;
    } finally {
      syncBuyPending();
    }
  };

  const retryBuyList = async (record: BuyListPending) => {
    if (isRetryExpired(record)) { syncBuyPending(); return; }
    const ownerId = record.commandOwnerId;
    if (!ownerId || !canWrite || retryingBuyList || record.replayRejection || buyRetryDenied === record.commandKey
      || !isPendingCommandOwnedBy(record, adminSession?.adminId)) return;
    if (!pendingBuyLists.isDurablyStored(record.fingerprint, record.commandKey)) {
      toast(ORIGINAL_UNREADABLE, "warn");
      return;
    }
    setRetryingBuyList(true);
    try {
      const session = await checkBuyListOwner(ownerId);
      if (session !== "ready") {
        if (session === "forbidden") setBuyRetryDenied(record.commandKey);
        handleBuySessionStop(session, ownerId);
        return;
      }
      if (isRetryExpired(record)) return;
      const outcome = await updateH2TrialBuyList(buyListWrite(record));
      switch (outcome.kind) {
        case "saved":
          pendingBuyLists.forget(record.fingerprint, record.commandKey);
          forgetBuyConflicts();
          await reloadBuyList().catch(() => undefined);
          toast(BUY_SAVED, "success");
          break;
        case "conflict":
          pendingBuyLists.markReplayRejected(record.fingerprint, record.commandKey, BUY_VERSION_CONFLICT);
          latestBuyList.current = undefined;
          break;
        case "rejected":
          pendingBuyLists.markReplayRejected(record.fingerprint, record.commandKey, buyListRejection(outcome, record.review?.before ?? [], record.review?.added ?? []));
          break;
        // A refusal about who is asking says nothing about the original operation: the record stays, with no release.
        case "accountMismatch":
        case "forbidden":
          setBuyRetryDenied(record.commandKey);
          handleBuySessionStop("forbidden", ownerId, outcome.kind === "accountMismatch" ? outcome.message : undefined);
          break;
        case "unauthenticated":
          if (!useAdminAuth.getState().logoutPending) handleBuySessionStop(outcome.kind, ownerId);
          break;
        case "unknown":
          toast(UNKNOWN_TOAST, "warn");
          break;
      }
    } catch (cause) {
      toast(`重试没有成功：${displayAdminError(cause)} 原操作结果仍未知，记录继续保留。`, "warn");
    } finally {
      syncBuyPending();
      setRetryingBuyList(false);
    }
  };

  /** 按原操作重试：同命令号、同内容、同理由，不接受新输入（OP-94）。只有成功才解除待确认。 */
  const retryPending = async (record: PendingCommand) => {
    if (recovering || isRetryExpired(record) || record.replayRejection) return;
    if (record.kind === "charge") { notePending(record, CHARGE_RESULT); return; }
    if (!(record.kind === "cancel" ? canCancel : canWrite)) { notePending(record, NO_WRITE); return; }
    if (record.kind === "cancel") {
      const actor = currentRecoveryActor(adminSession?.adminId);
      if (!actor || !canRetryH2Cancellation(actor.authorities)) return;
    } else {
      const actor = currentRecoveryActor(record.commandOwnerId);
      if (!actor?.authorities.includes(H2_WRITE_PERMISSION)) return;
    }
    if (!queryMissing.includes(record.commandKey)) return;
    setQueryMissing(current => current.filter(key => key !== record.commandKey));
    // 要在 list() 之前查：list() 会从内存副本恢复已删除的记录，那样就成了换号重发。
    if (!pendingCommands.isDurablyStored(record.fingerprint, record.commandKey)) {
      notePending(record, ORIGINAL_UNREADABLE);
      return;
    }
    notePending(record, "");
    setRecovering(record.commandKey);
    try {
      await sendCommand(record);
    } catch (cause) {
      const rejection = explicitRejectionCode(cause);
      if (record.kind === "param" && record.paramKey === OFFSET_CAP && rejection === PARAM_CHANGED) {
        pendingCommands.forget(record.fingerprint, record.commandKey);
        syncPending();
        setParamReview({ record, rejection });
        return;
      }
      if (record.kind === "param" && isPermissionDenied(cause)) announcePermissionDenied();
      notePending(record, `重试没有成功：${displayAdminError(cause)} 原操作结果仍未知，记录继续保留。`);
      if (rejection) {
        pendingCommands.markReplayRejected(record.fingerprint, record.commandKey, rejection);
        syncPending();
      }
    } finally {
      setRecovering("");
    }
  };

  const checkParam = async (record: PendingParam) => {
    const actor = currentRecoveryActor(record.commandOwnerId);
    if (recovering || !actor?.authorities.includes(H2_READ_PERMISSION)) return;
    setRecovering(record.commandKey);
    setQueryMissing(current => current.filter(key => key !== record.commandKey));
    try {
      const receipt = await fetchH2TrialParamReceipt(record.paramKey, record.commandKey, actor.adminId);
      if (receipt.state === "NOT_FOUND") {
        setQueryMissing(current => [...current, record.commandKey]);
        notePending(record, formatAdminApiError("SUPPORT_COMMAND_NOT_FOUND", UNKNOWN_TOAST));
        return;
      }
      if (receipt.state !== "SUCCEEDED" && receipt.state !== "REJECTED" && receipt.state !== "NOT_EXECUTED") {
        notePending(record, UNKNOWN_TOAST);
        return;
      }
      const currentActor = currentRecoveryActor(actor.adminId);
      if (!currentActor) return;
      pendingCommands.forget(record.fingerprint, record.commandKey);
      syncPending();
      if (receipt.state === "SUCCEEDED") {
        toast(`${record.name} 已更新`, "success");
        await reload();
      } else if (currentActor.authorities.includes(H2_WRITE_PERMISSION)) {
        setParamReview({ record, rejection: receipt.state === "REJECTED" ? receipt.businessMessage : undefined });
      }
    } catch (cause) {
      if (isPermissionDenied(cause)) announcePermissionDenied();
      notePending(record, `查询没有成功：${displayAdminReadError(cause)} 记录继续保留。`);
    } finally {
      setRecovering("");
    }
  };

  /** 按命令号查原提案。查到就有了结果，可以解除；查不到说明不了没提交，继续保留（OP-95）。 */
  const checkPending = async (record: PendingCommand) => {
    setRecovering(record.commandKey);
    setQueryMissing((current) => current.filter(key => key !== record.commandKey));
    try {
      const original = await fetchA2ProposalByKey(record.commandKey, true);
      if (!original) {
        setQueryMissing((current) => [...current, record.commandKey]);
        notePending(record, "没查到原审批单，结果仍未知，记录继续保留。");
        return;
      }
      pendingCommands.forget(record.fingerprint, record.commandKey);
      syncPending();
      toast(`已找回原审批单 ${original.id}，${PROPOSAL_STATUS[original.status]}。结果到「操作记录与审批」看。`, "success");
      await reload();
    } catch (cause) {
      notePending(record, `查询没有成功：${displayAdminReadError(cause)} 记录继续保留。`);
    } finally {
      setRecovering("");
    }
  };

  /** 重试被拒后，人核实过原操作的结果才解除。不发请求，后端仍按这条现在的状态校验。 */
  const releasePending = (record: PendingCommand) => {
    if (!pendingCommands.list().some(row => row.commandKey === record.commandKey && row.replayRejection)) return;
    pendingCommands.forget(record.fingerprint, record.commandKey);
    syncPending();
    setReleasing(null);
    toast(RELEASED, "success");
  };

  const openSessionCancel = (session: TrialSession, stateLabel: string) => {
    openActionConfirm({ briefKind: "record",
      action: `强制取消试用 · ${session.sid}`,
      title: "强制取消试用",
      facts: <Facts>
        <Fact k="用户">{trialOwnerLabel(session)}</Fact>
        <Fact k="试用"><span data-mono="" title={session.sid}>{shortSid(session.sid)}</span></Fact>
        <Fact k="状态变化"><Change from={stateLabel} to="已取消" /></Fact>
      </Facts>,
      detail: "重复提交不会重复处理。",
      amplifies: false,
      confirmTone: "danger",
      effect: <><StatusTag tone="progress" filled explain={APPROVAL_NOTE}>批准后生效</StatusTag><IrreversibleTag /></>,
      confirmLabel: "提交审批",
      statedBrief: {
        impact: "这次试用结束，用户要等冷却期过去才能再试用",
        check: "核对用户和试用记录编号，理由写清依据或工单号。",
      },
      run: (reason) => sendCommand({ kind: "cancel", sid: session.sid, owner: trialOwnerLabel(session), before: session.state, reason, label: `强制取消试用 · ${session.sid}` }),
    });
  };

  const guideExtra = model && (
    <>
      <section className="rd-guide-section">
        <h3>开始试用前系统检查什么</h3>
        <ol>
          <li>
            <b>都通过才能开始试用，这些检查这页改不了</b>
            <ol>
              <li>紧急停用开关和当前运营阶段都开着</li>
              <li>用户没有被风控判定为循环试用</li>
              <li>用户没有进行中的试用，试用也没转成过购买</li>
              <li>以前领过的，上次试用已取消或扣款失败，并过了冷却期</li>
              <li>目标商品是允许试用且已上架的可用实物商品</li>
              <li>今天还有免费名额，用户的实物设备位够</li>
              <li>用户带了支付方式时，这个方式要可用；不要求先绑卡</li>
            </ol>
          </li>
        </ol>
        {/* 后台门禁表不控制领取（闸门 2 第 33 条）：没有记录时不提它，有记录时写明只做记录。 */}
        {model.gates.length > 0 && <>
          <p>后台另外记着下面这些检查项，只做记录，不影响领取：</p>
          <dl>{model.gates.map((gate) => <div key={gate.gate}><dt>{gate.gate}：</dt><dd>只做记录{gate.note ? `，${gate.note}` : ""}</dd></div>)}</dl>
        </>}
      </section>
      <section className="rd-guide-section">
        <h3>试用流程的七种状态</h3>
        <p>状态由系统自动更新。</p>
        <dl>{model.states.map((state) => <div key={state.key}><dt><StatusTag tone={stateTone(state)}>{state.label}</StatusTag></dt> <dd>{TRIAL_STATE_HELP[state.key] ?? ""}</dd></div>)}</dl>
      </section>
    </>
  );

  const header = () => (
    <PageHeader
      pageId="H2"
      title="免费试用设置"
      summary="设置试用商品、时长和优惠，查看试用记录。"
      guideExtra={guideExtra}
      guideContent={getH2PageGuide(showBuySection, canWrite, canCancel, !!model?.pricing && showBuySection)}
      meta={model ? <span className="rd-toolbar">
        {readAt ? <span>{readAt} 加载（{businessZone().label}）<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span> : null}
        <Button variant="ghost" size="sm" loading={loading} icon={<RefreshCw size={14} aria-hidden />} data-h2-editor-leave onClick={() => { const refresh = () => void reload(); if (buyLeaveGuard.current) buyLeaveGuard.current(refresh, "refresh"); else refresh(); }}>刷新</Button>
      </span> : undefined}
      readOnly={model && !canWrite ? (writePermissionName ? `你只能查看；修改需要「${writePermissionName}」权限。` : "你只能查看；修改试用设置要有这页的修改权限。") : undefined}
    />
  );

  const canQuery = canReadOwnRecoveryProposal(adminSession?.authorities ?? []);
  const auditHref = "/platform/audit";
  const recoverLegacy = async (record: (typeof legacyApprovals)[number], mode: H2TrialApprovalMode) => {
    if (!adminSession || useAdminAuth.getState().session?.adminId !== adminSession.adminId) return;
    if (mode === "retry") {
      const actor = currentRecoveryActor(adminSession.adminId);
      if (!actor || !canRetryH2Cancellation(actor.authorities) || record.replayRejection
        || record.expiresAt <= Date.now() || !queryMissing.includes(record.commandKey)) return;
    }
    setQueryMissing((current) => current.filter(key => key !== record.commandKey));
    setRecovering(record.commandKey);
    try {
      const ticket = await submitH2TrialApproval(adminSession, record, "", mode);
      if (!ticket) {
        setQueryMissing((current) => [...current, record.commandKey]);
        toast("没查到原审批单，记录继续保留。", "warn");
        return;
      }
      setLegacyApprovals(pendingH2TrialApprovals(adminSession.adminId));
      toast(`已找回原审批单 ${ticket.id}，${PROPOSAL_STATUS[ticket.status]}。`, "success");
      await reload();
    } catch (cause) {
      setLegacyApprovals(pendingH2TrialApprovals(adminSession.adminId));
      if (mode !== "retry" || !explicitRejectionCode(cause)) toast(displayAdminError(cause), "error");
    } finally {
      setRecovering("");
    }
  };

  const finishChargeLookup = (charge: RetiredCharge) => {
    if (charge.source === "legacy") finishRetiredH2TrialChargeLookup(charge.adminId, charge.record.sid, charge.record.commandKey);
    else pendingCommands.forget(charge.record.fingerprint, charge.record.commandKey);
    setLegacyApprovals(pendingH2TrialApprovals(charge.adminId));
    syncPending();
  };

  const queryRetiredCharge = async () => {
    if (!retiredCharge || !canCharge || adminSession?.adminId !== retiredCharge.adminId) return;
    setChargeLookupBusy(true);
    setChargeLookup({});
    try {
      const ticket = retiredCharge.source === "legacy"
        ? await submitH2TrialApproval(adminSession, retiredCharge.record, "", "lookup")
        : await fetchA2ProposalByKey(retiredCharge.record.commandKey, true);
      if (useAdminAuth.getState().session?.adminId !== retiredCharge.adminId) return;
      if (ticket && retiredCharge.source === "redesign" && (!ticket.mine
          || ticket.obj !== `${retiredCharge.record.owner} · ${retiredCharge.record.sid}`
          || ticket.action !== retiredCharge.record.label
          || ticket.operationCode !== "h2_trial_charge" || ticket.retiredOperation !== true)) {
        throw new Error("查到的审批单和原申请对不上，记录继续保留，请到操作记录核对。");
      }
      if (ticket) finishChargeLookup(retiredCharge);
      setChargeLookup(ticket ? { ticket } : { missing: true });
      if (ticket) await reload();
    } catch (cause) {
      setChargeLookup({ error: `暂时查不到原申请，记录继续保留。${displayAdminError(cause)}` });
    } finally {
      setChargeLookupBusy(false);
    }
  };

  const retiredChargeModal = retiredCharge && adminSession?.adminId === retiredCharge.adminId && canCharge && (
    <Modal title="核对旧扣款申请" busy={chargeLookupBusy} onClose={() => setRetiredCharge(null)} footer={<>
      <Button disabled={chargeLookupBusy} onClick={() => setRetiredCharge(null)}>关闭</Button>
      {chargeLookup.missing && <Button disabled={chargeLookupBusy} onClick={() => {
        if (useAdminAuth.getState().session?.adminId !== retiredCharge.adminId) return;
        finishChargeLookup(retiredCharge);
        setRetiredCharge(null);
      }}>结束这条核对</Button>}
      {!chargeLookup.ticket && <Button variant="primary" loading={chargeLookupBusy} onClick={() => void queryRetiredCharge()}>查询原申请</Button>}
    </>}>
      <Facts>
        <Fact k="原试用记录">{retiredCharge.source === "legacy" ? retiredCharge.record.obj : `${retiredCharge.record.owner} · ${retiredCharge.record.sid}`}</Fact>
        <Fact k="原操作理由"><span className="rd-pre">{retiredCharge.record.reason}</span></Fact>
      </Facts>
      <p>强制扣款已停用，这里只查原申请，不会新建或执行扣款。</p>
      {chargeLookup.error && <p role="alert" className="rd-form-error">{chargeLookup.error}</p>}
      {chargeLookup.missing && <p role="status">没找到原申请，旧扣款入口已停用，不能重新提交。可以结束这条核对，后台记录不会删除。</p>}
      {chargeLookup.ticket && <p role="status">已找到原审批单 {chargeLookup.ticket.id} · {{ pending: "待审批，已停用，不会执行", approved: "历史已执行", rejected: "历史已取消", withdrawn: "历史已撤回", expired: "已过期" }[chargeLookup.ticket.status]}。处理结果到操作记录看。</p>}
      {reach(auditHref, "platform_a2_read") && <Link className="rd-link" href={`${auditHref}?domain=H&object=${encodeURIComponent(retiredCharge.record.sid)}`} prefetch={false}>到操作记录与审批核对</Link>}
      <TechInfo commandKey={retiredCharge.record.commandKey} />
    </Modal>
  );

  // 待确认常显，读取失败时也在（OP-93）。
  const pendingNotices = [
    ...legacyApprovals.map((record) => record.op === "h2_trial_charge" ? (
      <Notice key={record.commandKey} tone="warn" title={`强制扣款 · ${record.sid} · 结果未知`}
        action={adminSession && canCharge && <Button size="sm" disabled={!!recovering} onClick={() => { setChargeLookup({}); setRetiredCharge({ adminId: adminSession.adminId, source: "legacy", record }); }}>核对旧申请</Button>}>
        试用记录 {record.obj}，原理由 {record.reason}。强制扣款已停用，只能核对原申请。
      </Notice>
    ) : <Notice key={record.commandKey} tone="warn" title={`${H2_TRIAL_ACTIONS[record.op]} · ${record.sid} · 结果未知`}
      action={<>
        {canQuery && <Button size="sm" disabled={!!recovering} onClick={() => void recoverLegacy(record, "lookup")}>查询原操作</Button>}
        {record.expiresAt > Date.now() && <Button size="sm" disabled={!!recovering}
          disabledReason={!canRetryH2Cancellation(adminSession?.authorities ?? []) ? NO_WRITE : record.replayRejection ? "重试已被拒绝，请核实后解除" : !queryMissing.includes(record.commandKey) ? "先查询原操作，查不到才能重试" : undefined}
          onClick={() => void recoverLegacy(record, "retry")}>按原操作重试</Button>}
        {record.replayRejection && <Button size="sm" disabled={!!recovering} onClick={() => setLegacyReleaseKey(record.commandKey)}>核实后解除</Button>}
      </>}>试用记录 {record.obj}，原理由 {record.reason}。查询和重试都按原操作，不会重复提交；有结果前这条试用不能再操作。{record.expiresAt <= Date.now() && "已超过 24 小时，只能核对原审批单。"}{record.replayRejection && <p>重试没有成功：{displayAdminError(new Error(record.replayRejection))} {APPROVAL_REPLAY_RELEASE}</p>}</Notice>),
    ...pending.map((record) => {
    if (record.kind === "charge") return (
      <Notice key={record.fingerprint} tone="warn" title={`${commandTitle(record)} · 结果未知`}
        action={adminSession && canCharge && <Button size="sm" disabled={!!recovering} onClick={() => { setChargeLookup({}); setRetiredCharge({ adminId: adminSession.adminId, source: "redesign", record }); }}>核对旧申请</Button>}>
        试用记录 {record.owner} · {record.sid}，原理由 {record.reason}。强制扣款已停用，只能核对原申请。
      </Notice>
    );
    const proposal = isProposal(record);
    const expired = record.expiresAt <= Date.now();
    const object = proposal ? record.sid : record.paramKey;
    const canRetry = record.kind === "cancel" ? canRetryH2Cancellation(adminSession?.authorities ?? []) : canWrite;
    const canCheck = proposal ? canQuery : !!adminSession?.authorities.includes(H2_READ_PERMISSION);
    const needQuery = !queryMissing.includes(record.commandKey);
    const retryBlock = !canRetry ? NO_WRITE : record.replayRejection ? "重试已被拒绝，请核实后解除"
      : proposal && !canQuery ? "这个账号查不了原审批单" : needQuery ? "先查询原操作，查不到才能重试" : undefined;
    return (
      <Notice key={record.fingerprint} tone="warn" title={`${commandTitle(record)} · 结果未知`} action={<>
        {canCheck && <Button size="sm" disabled={!!recovering} onClick={() => void (record.kind === "param" ? checkParam(record) : checkPending(record))}>查询原操作</Button>}
        {!expired && <Button size="sm" disabled={!!recovering} disabledReason={retryBlock} onClick={() => void retryPending(record)}>按原操作重试</Button>}
        {record.replayRejection && <Button size="sm" disabled={!!recovering} onClick={() => setReleasing(record)}>核实后解除</Button>}
      </>}>
        {formatBusinessTimeCompact(new Date(record.createdAt).toISOString(), "—")}（{businessZone().label}）发出，
        <KeepText text={proposal ? "审批可能已经提交，批准前不会执行；有结果前这条记录不能再操作。" : "可能已经生效，有结果前这项不能再改。"} />
        {proposal && !canQuery ? " 这个账号查不了原审批单，请能看操作记录的同事核查。" : ""}
        <KeepText text={expired ? " 已超过 24 小时，不能再重试，请到操作记录与审批核对。" : !canRetry ? " 这个账号已没有这项权限，不能重试。" : needQuery ? " 先查询原操作，查不到再按原操作重试。" : " 按原操作重试不会重复执行。"} />
        {reach(auditHref, "platform_a2_read") && <> <Link className="rd-link" href={`${auditHref}?domain=H&object=${encodeURIComponent(object)}`} prefetch={false}>到操作记录与审批核对</Link></>}
        {(!proposal || !expired || record.replayRejection) && pendingNotes[record.commandKey] && <div><KeepText text={pendingNotes[record.commandKey]} /></div>}
        <TechInfo commandKey={record.commandKey} rows={[proposal ? { k: "用户", v: record.owner } : { k: "新值", v: record.value || "空" }, { k: "理由", v: record.reason }]} />
      </Notice>
    );
  })];
  const canRecoverBuyList = canWrite && !!buyPending && buyRetryDenied !== buyPending.commandKey;
  if (buyPending) pendingNotices.push(
    <BuyListPendingNotice key={buyPending.commandKey} record={buyPending} canWrite={canRecoverBuyList} retrying={retryingBuyList}
      onRetry={() => void retryBuyList(buyPending)}
      onRelease={() => setReleasingBuyList(buyPending.commandKey)}
      auditLink={reach(auditHref, "platform_a2_read") && <Link className="rd-link" href={`${auditHref}?${new URLSearchParams({ domain: "H", action: H2_BUY_LIST_ACTION, object: buyPending.requestNo })}`} prefetch={false}>到操作记录与审批核对</Link>} />,
  );
  if (buyReplayConflict && !buyPending) {
    const edits = buyReplayEdits(buyReplayConflict);
    pendingNotices.push(
      <Notice key="buy-list-conflict" tone="warn" title={BUY_CONFLICT}
        action={edits && canWrite && <Button size="sm" disabled={loading || buyLoading || !!error || !showBuySection}
          onClick={() => void reloadBuyList(true).then(latest => {
            if (!latest.list || !reviewBuyReplay.current) return;
            reviewBuyReplay.current(edits, latest.list, latest.pricing, latest.trialTargetNo);
            pendingBuyLists.forget(buyReplayConflict.fingerprint, buyReplayConflict.commandKey);
            syncBuyPending();
          }).catch(() => undefined)}>读取最新</Button>}>
        {edits ? "请读取最新清单后再调整。" : <>
          请到操作记录与审批核对。
          {reach(auditHref, "platform_a2_read") && <> <Link className="rd-link" href={`${auditHref}?${new URLSearchParams({ domain: "H", action: H2_BUY_LIST_ACTION, object: buyReplayConflict.requestNo })}`} prefetch={false}>到操作记录与审批核对</Link></>}
          <TechInfo commandKey={buyReplayConflict.commandKey} rows={[{ k: "改后清单", v: buyReplayConflict.productNos.join("、") || "空" }, { k: "理由", v: buyReplayConflict.reason }]} />
        </>}
      </Notice>,
    );
  }
  const releaseBuyListModal = canRecoverBuyList && buyPending?.replayRejection && releasingBuyList === buyPending.commandKey && (
    <ReleaseModal label="调整其他可购买设备" onCancel={() => setReleasingBuyList(undefined)}
      onConfirm={() => {
        pendingBuyLists.forget(buyPending.fingerprint, buyPending.commandKey);
        setReleasingBuyList(undefined);
        syncBuyPending();
        toast(RELEASED, "success");
      }} />
  );
  const legacyReleasing = legacyApprovals.find(record => record.commandKey === legacyReleaseKey);
  const releaseModal = releasing ? (
    <ReleaseModal label={commandTitle(releasing)} onCancel={() => setReleasing(null)} onConfirm={() => releasePending(releasing)}
      explain="重试被拒不代表原操作没生效，先到操作记录确认。后台可能仍锁着这一项。" />
  ) : legacyReleasing && adminSession && <ReleaseModal label={`强制取消试用 · ${legacyReleasing.sid}`} explain={APPROVAL_REPLAY_RELEASE}
    onCancel={() => setLegacyReleaseKey(null)} onConfirm={() => {
      if (!releaseRejectedH2Cancellation(adminSession.adminId, legacyReleasing.commandKey)) return;
      setLegacyApprovals(pendingH2TrialApprovals(adminSession.adminId));
      setLegacyReleaseKey(null);
      toast(RELEASED, "success");
    }} />;

  if (loading && !model) {
    return <>{header()}{pendingNotices}<BlockState state="loading" title="正在加载试用数据…" />{releaseModal}{releaseBuyListModal}{retiredChargeModal}</>;
  }

  if (error || !model) {
    return <>{header()}{pendingNotices}<BlockState retryKey="h2-trial-1040" state="error" title="试用数据加载失败" detail={error ?? "没有收到数据，请重试；一直失败请联系值班人员。"} onRetry={() => void reload()} retrying={loading} afterRetryFocus={H2_FIRST_SECTION} />{releaseModal}{releaseBuyListModal}{retiredChargeModal}</>;
  }

  const phaseHref = "/growth/phase";
  const pricingHref = `/devices/pricing?sku=${encodeURIComponent(productNo ?? "")}`;
  const j1Href = "/emergency/kill-switch";
  const issues: Array<{ key: string; tone: StateTone; title: string; body: ReactNode }> = [];
  if (j1Closed) issues.push({ key: "j1", tone: "danger", title: "试用已被紧急停用开关关闭", body: <>用户现在不能开始试用。{reach(j1Href) && <Link className="rd-link" href={j1Href} prefetch={false}>去紧急停用开关 →</Link>}</> });
  if (productBlocked) issues.push({ key: "product", tone: "danger", title: "试用目标商品不可用", body: product
    ? <>{stockText(product)} · {trialProductReason(product.unavailableReason)}</>
    : <>商品编号 {productNo || "未设置"} 不在可选列表，用户现在不能开始试用。{reach(pricingHref) && <Link className="rd-link" href={pricingHref} prefetch={false}>到商品管理与上架条件核对「允许试用」</Link>}</> });
  if (blockedTarget) issues.push({ key: "product", tone: "danger", title: "试用目标商品不可用", body: <>{buyProductReason(blockedTarget.unavailableReason, blockedTarget.status)}，用户现在不能开始试用。{reach(pricingHref) && <Link className="rd-link" href={pricingHref} prefetch={false}>到商品管理与上架条件查看</Link>}</> });
  if (phaseClosed) issues.push({ key: "phase", tone: "warn", title: "当前运营阶段不开放试用", body: <>用户现在不能开始试用。{reach(phaseHref) && <Link className="rd-link" href={phaseHref} prefetch={false}>去运营阶段设置 →</Link>}</> });
  if (!seatsKnown) issues.push({ key: "seats", tone: "warn", title: "今日实际剩余名额读不到", body: "请稍后刷新；读到之前，不能按这里判断用户今天还能不能领。" });
  else if (Number(seats?.cur) === 0 && Number(paramOf("seatsLeftToday")?.cur) === 0) issues.push({ key: "seats", tone: "warn", title: "每日免费名额上限是 0", body: `用户不能开始试用，次日也不会恢复。${canWrite ? "要开放试用，调高「每日免费名额上限」。" : ""}` });
  else if (Number(seats?.cur) === 0) issues.push({ key: "seats", tone: "warn", title: "今日免费名额已用完", body: `用户今天不能开始试用，次日恢复。${canWrite ? "要今天多放名额，调高「每日免费名额上限」。" : ""}` });

  const lockedSids = new Set([...pending.flatMap((record) => isProposal(record) ? [record.sid] : []), ...legacyApprovals.map((record) => record.sid)]);
  const lockedParams = new Set(pending.flatMap((record) => record.kind === "param" ? [record.paramKey] : []));
  const paramBlock = (key: string) => loading ? READING : lockedParams.has(key) ? EDIT_LOCKED : undefined;
  const reviewForParam = (key: string) => paramReview?.record.paramKey === key &&
    isPendingCommandOwnedBy(paramReview.record, adminSession?.adminId) ? paramReview : undefined;
  const rows = sessions.map((session) => {
    const state = states.get(session.state);
    return { session, state, label: state?.label ?? session.state, tone: stateTone(state), terminal: TERMINAL_STATES.includes(session.state), owner: knownTrialOwner(session) };
  });
  const currentRow = current ? rows[currentIndex] : null;
  const sessionProducts = readH2SessionProducts(current);
  const sessionButtons = (row: (typeof rows)[number], variant: "row" | "drawer") => {
    const reason = row.session.pendingApproval ? "这条试用已有待审批操作，审批结束后才能再次处理" : lockedSids.has(row.session.sid) ? LOCKED : loading ? READING : row.owner ? undefined : OWNER_UNKNOWN;
    return {
      cancel: canCancel && <Button variant="danger-outline" size={variant === "row" ? "sm" : "md"} disabledReason={reason} onClick={() => openSessionCancel(row.session, row.label)}>强制取消</Button>,
    };
  };
  const total = model.sessionsPage?.total ?? sessions.length;
  const canHandle = canCancel;

  return (
    <>
      {header()}

      {pendingNotices}

      {/* 一切正常时一句话、不放大，和其他页的结论条一个样子（VS-23）；有异常时下面的提示条就是结论。 */}
      {loading
        ? <Conclusion state="unknown">{READING}</Conclusion>
        : issues.length === 0 && pending.length === 0 && legacyApprovals.length === 0 && (buyInvalid || buyPending || buyReplayConflict)
          ? buyInvalid && <Conclusion state="unknown">试用正常开放；其他可购买设备暂时无法判断</Conclusion>
        : issues.length === 0 && pending.length === 0 && legacyApprovals.length === 0 && <Conclusion state="ok">{Number(stats.activeSessions) > 0 ? "试用正常开放，进行中的试用由系统自动结束，没有要处理的事" : "试用正常开放，没有要处理的事"}</Conclusion>}

      {issues.map((issue) => <Notice key={issue.key} tone={issue.tone} title={issue.title}>{issue.body}</Notice>)}

      <StatBand label="试用经营摘要">
        <Stat tone="role-3" icon={Users} label="进行中的试用" value={stats.activeSessions == null ? "—" : Number(stats.activeSessions).toLocaleString()} unit="人"
          sub={`试用中 ${text(stats.inTrial)} · 宽限 ${text(stats.inGrace)} · 延长 ${text(stats.inExtended)}`}
          explain="试用中、宽限中和已延长的人数，每人只算最近一次试用，算的是全部记录。" />
        <Stat tone="role-4" icon={TrendingUp} label="试用转购买率" value={text(stats.trialBuyRate)}
          sub={`提前购买率 ${text(stats.earlyBuyRate)}`}
          explain={<><p>转购买率：开始过试用的人里买下设备的比例，每人只算最近一次。</p><p>{pricingOn ? "提前购买率：开始过试用的人里，按专享立减买下的比例；看每笔购买适用的立减，为 0 的不算。" : "提前购买率：开始过试用的人里，按提前购买立减买下的比例；立减设为 0 时的购买不算。"}</p><p>算不出时显示「—」，不是 0。绑卡环节已停用，不再算绑卡转化。</p></>} />
        <Stat tone="role-2" icon={Ticket} label="今日实际剩余免费名额" value={seatsKnown ? text(seats?.cur) : "—"} unit={seatsKnown ? "人" : undefined}
          sub={seats?.businessDate && seats.businessDate !== "UNKNOWN" ? `日期 ${seats.businessDate}` : undefined}
          explain="今天最多还能开始试用的人数，和 App 一致。「每日免费名额上限」是设的上限，这里是减掉今天已领后的剩余。" />
        <Stat tone="role-other" icon={Ban} label="拦截反复薅试用" value={text(stats.k2Blocked)} unit="人"
          explain="被风控判定为反复试用的人数，这些用户不能再试用。" />
      </StatBand>

      <div className="rd-config-layout">
        <div className="rd-config-grid">
          <div className="rd-config-rail">
            <SectionNav label="本页分组" items={sections} nav={nav} />
          </div>

          <div className="rd-config-groups">
            <div id={nav.anchor("common")}>
              <Panel title={<span tabIndex={-1} data-section-focus="">常改参数</span>} explainLabel="常改参数" icon={SlidersHorizontal} tone="role-4"
                explain={<>
                  <p>每项是什么、显示在哪、什么时候生效，看名称旁的提示；改一项存一项。</p>
                  {pricingOn ? <>
                    <p>三种优惠可以叠加：实付 = 售价 − 试用期折扣 − 试用抵扣金 − 专享立减，最低 0。售价指用户所选设备的售价。</p>
                    <p>专享立减只在试用期内有。默认值在高级设置里改，按设备的在「可购买设备」里改。</p>
                  </> : showBuySection ? <>
                    <p>三种优惠可以叠加：实付 = 售价 − 购买减价 − 试用抵扣金 − 提前购买立减，最低 0。售价指用户所选设备的售价。</p>
                    <p>提前购买立减只在试用期内有，在高级设置里改。</p>
                  </> : <p>三种优惠可以叠加：实付 = 售价 − 购买减价 − 试用收益抵扣 − 提前购买立减，最低 0。提前购买立减只在试用期内有，在高级设置里改。</p>}
                </>}>
                <ConfigList>
                  {commonParams.map((param) => <ParamRow key={param.key} ctx={ctx} param={param} trialProducts={trialProducts} trialTarget={model.trialTarget} send={sendCommand} reach={reach} blocked={paramBlock(param.key)} readLatest={readLatestParam} review={reviewForParam(param.key)} clearReview={clearParamReview} seatsLeft={seatsKnown ? seats?.cur : undefined} buyListNos={buyList?.items.map((item) => item.productNo)} hasBuyList={showBuySection} pricing={pricingOn} scope={scopeOf(param.key)} />)}
                </ConfigList>
              </Panel>
            </div>

            {showBuySection && (
              <div id={nav.anchor("buy")}>
                <BuySection ctx={ctx} list={buyList} readError={buyReadError} trialTargetNo={productNo} reach={reach}
                  blocked={buyBlock} blockedNote={buyPending ? BUY_PENDING_NOTE : buyReplayConflict ? BUY_REPLAY_NOTE : undefined} reading={buyLoading} leaveGuard={buyLeaveGuard} replayReview={reviewBuyReplay} pricing={pricingDefaults} onReload={reloadBuyList} onSubmit={submitBuyList} />
              </div>
            )}

            <div id={nav.anchor("advanced")}>
              <Fold title="高级设置" icon={Settings2} tone="role-other" summary={`${advancedCount} 项：${advancedGroups.map((group) => group.title).join("、")}`} open={!!folds.advanced} onOpenChange={(open) => setFolds((state) => ({ ...state, advanced: open }))}>
                {advancedGroups.map((group) => (
                  <div className="rd-config-group" key={group.title}>
                    <h3 className="rd-config-group-title">{group.title}</h3>
                    <ConfigList>
                      {group.params.map((param) => <ParamRow key={param.key} ctx={ctx} param={param} trialProducts={trialProducts} send={sendCommand} reach={reach} blocked={paramBlock(param.key)} readLatest={readLatestParam} review={reviewForParam(param.key)} clearReview={clearParamReview} hasBuyList={showBuySection} pricing={pricingOn} scope={scopeOf(param.key)} />)}
                    </ConfigList>
                  </div>
                ))}
              </Fold>
            </div>

            <div id={nav.anchor("readonly")}>
              <Fold title="只读项" icon={Lock} tone="role-other" summary={phaseClosed ? "当前阶段不开放试用" : `${readOnlyParams.length} 项，由别处决定`} alert={phaseClosed} open={folds.readonly ?? phaseClosed} onOpenChange={(open) => setFolds((state) => ({ ...state, readonly: open }))}>
                <ConfigList>
                  {readOnlyParams.map((param) => (
                    <ReadOnlyRow key={param.key} param={param} action={
                      param.key === "phaseOpen" ? (reach(phaseHref) ? <Link className="rd-link" href={phaseHref} prefetch={false}>去修改 →</Link> : undefined)
                        : param.key === "trialPriceUSD" ? (reach(pricingHref) ? <Link className="rd-link" href={pricingHref} prefetch={false}>去修改 →</Link> : undefined)
                          : param.key === "chargeFailRate" ? "系统只读" : undefined
                    } />
                  ))}
                </ConfigList>
              </Fold>
            </div>

            <div id={nav.anchor("records")}>
              <Fold title="试用记录" icon={History} tone="role-3" summary={sessionsInvalid ? "试用记录加载失败" : `共 ${total} 条，平时不用处理`} alert={sessionsInvalid} open={!!folds.records} onOpenChange={(open) => setFolds((state) => ({ ...state, records: open }))}
                explain={<>宽限中是正常状态：到期系统自动结束，不扣款，不用处理。{canHandle && "强制取消只在怀疑刷试用时用，要提交审批。强制扣款已停用。"}</>}>
                {canCharge && <Notice tone="neutral">{CHARGE_RESULT}。</Notice>}
                {sessionsInvalid ? <BlockState retryKey="h2-trial-1164" state="error" title="试用记录加载失败" detail={BUY_READ_INVALID} retrying={loading} onRetry={() => void reload()} /> : <>
                <Table label="试用记录">
                  <thead>
                    <tr>
                      <Th icon={Users} tone="users">账户 · 试用记录编号</Th>
                      <Th>状态</Th>
                      <Th align="right" icon={Coins} tone="money">试用期累计收益</Th>
                      {canHandle && <Th sticky="end">操作</Th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const buttons = sessionButtons(row, "row");
                      return (
                        <Tr key={row.session.sid} selected={row.session.sid === currentSid} onOpen={loading ? undefined : () => setCurrentSid(row.session.sid)}>
                          <Td><Cell main={trialOwnerLabel(row.session)} sub={<span data-mono="">{shortSid(row.session.sid)}</span>} title={row.session.sid} full /></Td>
                          <Td><Cell main={<StatusTag tone={row.tone} explain={TRIAL_STATE_HELP[row.session.state]}>{row.label}</StatusTag>} sub={row.session.pendingApproval && <StatusTag tone="warn">待审批</StatusTag>} /></Td>
                          <Td align="right"><Cell num main={shadowText(row.session.shadow)} /></Td>
                          {canHandle && <Td sticky="end">{row.terminal ? "—" : <span className="rd-row-actions">{buttons.cancel}</span>}</Td>}
                        </Tr>
                      );
                    })}
                    {rows.length === 0 && <TableMessage columns={canHandle ? 4 : 3}>暂无试用记录；用户开始试用后会显示在这里</TableMessage>}
                  </tbody>
                </Table>
                {rows.length > 0 && (
                  <Pager label="试用记录" total={total} page={model.sessionsPage?.pageNum ?? sessionPage} pageSize={model.sessionsPage?.pageSize ?? sessionPageSize} sizes={[10, 20, 50]} loading={loading} note={loading ? READING : undefined}
                    onPage={(next) => { reloadEpochRef.current += 1; setCurrentSid(null); setSessionPage(next); }}
                    onPageSize={(next) => { reloadEpochRef.current += 1; setCurrentSid(null); setSessionPage(1); setSessionPageSize(next); }} />
                )}
                </>}
              </Fold>
            </div>
          </div>
        </div>
      </div>

      <Drawer open={!!currentRow} onClose={() => setCurrentSid(null)} title="试用记录" icon={History} tone="role-3"
        sub={currentRow && <><span title={currentRow.session.sid}>{shortSid(currentRow.session.sid)}</span> <IconButton aria-label="复制试用记录编号" data-size="sm" onClick={() => void navigator.clipboard?.writeText(currentRow.session.sid).then(() => toast("已复制试用记录编号", "success"), () => toast("复制失败，请手动选择编号", "error"))}><Copy size={13} aria-hidden /></IconButton></>}
        nav={{ hasPrev: !loading && currentIndex > 0, hasNext: !loading && currentIndex >= 0 && currentIndex < sessions.length - 1, onPrev: () => setCurrentSid(sessions[currentIndex - 1].sid), onNext: () => setCurrentSid(sessions[currentIndex + 1].sid) }}
        footer={currentRow && !currentRow.terminal && canHandle ? (
          <Decision explain="强制取消只在怀疑刷试用时用，要提交审批，超级管理员批准后才执行。强制扣款已停用，用户要购买只能自己确认。" others={sessionButtons(currentRow, "drawer").cancel} />
        ) : undefined}>
        {currentRow && sessionProducts !== "invalid" && (
          <>
            <JudgmentPoints rows={[
              { label: "状态", value: <StatusTag tone={currentRow.tone}>{currentRow.label}</StatusTag>, reason: TRIAL_STATE_HELP[currentRow.session.state] },
              ...(currentRow.session.pendingApproval ? [{ label: "审批", value: <StatusTag tone="warn">待审批</StatusTag>, reason: <>{trialApprovalMeta(currentRow.session.pendingApproval, currentRow.session.sid)}<br />审批进度看「操作记录与审批」。{currentRow.session.pendingApproval.action?.startsWith(H2_TRIAL_ACTIONS.h2_trial_charge) && "这是强制扣款停用前提交的申请，批准也不会扣款，只能按原权限取消或撤回。"}</> }] : []),
              { label: "账户", value: trialOwnerLabel(currentRow.session), state: currentRow.owner ? undefined : "warn" },
              { label: "累计收益", value: shadowText(currentRow.session.shadow) },
              { label: "能不能处理", reason: canCharge && !currentRow.terminal ? `${CHARGE_RESULT}。` : undefined, value: currentRow.session.pendingApproval ? "等待审批结果，审批结束后才能再次处理" : currentRow.terminal ? "已结束，不能再取消" : lockedSids.has(currentRow.session.sid) ? LOCKED : !currentRow.owner ? "用户信息暂不可用，不能取消" : canCancel ? "平时不用处理，确要干预才提交强制取消审批" : "这个账号只能查看" },
            ]} />
            <Facts>
              {sessionProducts.trialProductName !== undefined && <Fact k="试用设备">{sessionProducts.trialProductName}</Fact>}
              {sessionProducts.purchasedProductName !== undefined && <Fact k="购买设备">{sessionProducts.purchasedProductName}</Fact>}
              <Fact k="开始时间">{sessionTime(currentRow.session.claimedAt, true)}</Fact>
              <Fact k="到期时间">{sessionTime(currentRow.session.expiresAt, !currentRow.session.claimedAt)}</Fact>
            </Facts>
          </>
        )}
      </Drawer>

      {releaseModal}
      {releaseBuyListModal}
      {retiredChargeModal}
    </>
  );
}

export default H2Trial;

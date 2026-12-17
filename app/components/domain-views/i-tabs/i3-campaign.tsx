"use client";

/**
 * 通知活动（列表页 + 宽抽屉编辑）。给一批 App 用户写一条站内通知：三语内容、优先级、类型、点了去哪、发给谁、预算记录；
 * 估算人数，排期，已排期的立即发送或取消，草稿和已取消的删除；每位用户各优先级最多保留几条提交审批。
 * 发送是真的写进用户的通知列表；预算只记录，不扣款、不发奖。
 * 写入先保存原请求；未知结果冻结并按原号恢复，当前列表独立重读。
 * 统一来源:后端 /content/campaigns/overview;空库时以后端初始化结果为准。
 * critical 档锁定 = 不渲染调整按钮。amplifies = false(I3 通知体系不动钱,不碰 B1 红线)。
 */
import { permName } from "@/lib/admin/rbac-labels";
import { isA2OutcomeUncertainError } from "@/lib/admin/a2-client";
import { englishCopyHint, isEnglishCopy, mapContentTitleBody, type LocalizedTitleBody } from "@/lib/admin/content-language-rules";
import { getRequiredContentLanguages, OPERATING_LANGUAGE_CODES, type OperatingLanguageCode } from "@/lib/admin/platform-experience-client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { Bell, CalendarClock, FilePen, Layers, Plus, RefreshCw, Route, Send, Trash2, Users } from "lucide-react";
import { BlockState, Button, Change, Check, Conclusion, Decision, Drawer, Explain, Fact, Facts, Field, FilterBar, Fold, Input, IrreversibleTag, ListBand, LocaleTabs, Modal, Notice, NumberInput, PageHeader, Panel, Segments, Select, StatusTag, Table, Td, Textarea, Th, Tr } from "@/app/components/rd";
import { PaginationExemptionList } from "../design-kit";
import type { ActionConfirmReq, ConfirmReq, ICtx } from "./types";
import { pendingI3Commands, queryI3Command, retryI3Command, i3Recovery, i3RetryBlockedReason, i3DraftRetryBlockedReason, isI3DraftCommand, parseI3Json, fetchI3CampaignOverview, I3_WALLET_CTA, I3_RETIRED_WALLET_CTA, type NotificationCampaignOverview, type I3Command, type NotificationAudienceTarget, type NotificationCampaignRow } from "@/lib/admin/i-client";
import { fundCommandSettled, type FundInvestigationOutcome } from "@/lib/admin/fund-command-investigation";
import { isConfirmedNonExecution, rebaseTerminalDraft, useTerminalDrafts } from "@/lib/admin/use-terminal-drafts";
import { useRecoveryQueryErrors } from "@/lib/admin/use-recovery-query-errors";
import { canQueryI3Cap, i3CapPermission, i3CapRecovery, i3CapRetryBlockedReason, pendingI3CapCommands, proposeI3Cap, queryI3CapCommand, retryI3CapCommand, type I3CapCommand } from "@/lib/admin/i3-cap-commands";
import { isOutcomeUnknownError } from "@/lib/admin/outcome-classification";
import { isIConflictRejection, useIConflictReview } from "@/lib/admin/i-conflict-review";
import { PendingConfirmRejected } from "@/lib/admin/h-conflict-review";
import { conflictRow, IConflictModal, IConflictPending, inGroup, useIConflictView, type IConflictRow } from "./i-conflict";
import { isRetryExpired, RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { canInvestigateECommand, eCommandClosureOffer } from "@/lib/admin/e-command-investigation";
import { FundClosureModal, fundRecoveryStatus, settledText } from "../fund-command-check";
import { TechInfo, receiptFact, receiptOf } from "../recovery-panel";
import { CLOSURE_KEPT_TEXT } from "../direct-recovery-copy";
import { replayRejectedStatus, useVerifiedRelease, VerifiedReleaseButton } from "../verified-release";
import { frozenNextStep, frozenTitle, RETRY_REJECTED_NEXT, RETRY_REJECTED_STATUS } from "@/lib/admin/retry-rejected";
import { displayAdminError, formatAdminApiError } from "@/lib/admin/error-messages";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { operatorCopyText } from "@/lib/admin/operator-copy";
import { businessClock, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { useReach } from "@/lib/nav/use-reach";
import { BODY_SENT, campaignQuantity, CampaignCard, CampaignStatusTag, CapCard, chars, I3PendingCapNotice, I3RecoveryNotice, LANG_NAME, NotificationPreview, quantityText, reachLabel, ScheduleItem, sentWindow, deliveryGap, splitBody, TIER, TITLE_SENT, whenText, type CampaignRow, type I3RecoveryRow, type Lang, type TierK } from "./i3-parts";
import { amountDisplay } from "@/lib/format";
import { LeaveDialog } from "./i5-writes";
import { compareH3Decimal, h3Decimal } from "@/lib/admin/h3-contract";

type StFlt = "all" | "scheduled" | "sent" | "draft" | "failed" | "cancelled";
const ST_FLT: [StFlt, string][] = [
  ["all", "全部"],
  ["scheduled", "已排期"],
  ["sent", "已发送"],
  ["draft", "草稿"],
  ["failed", "发送失败"],
  ["cancelled", "已取消"],
];

const TIER_OPTS: TierK[] = ["critical", "high", "normal", "low"];
const I3_TIER_STATE: Record<TierK, [label: string, tone: string]> = {
  critical: ["紧急", "danger"],
  high: ["高", "warn"],
  normal: ["普通", "cyan"],
  low: ["低", "dim"],
};
type NewForm = {
  name: string;
  titleZh: string;
  titleVi: string;
  titleEn: string;
  bodyZh: string;
  bodyVi: string;
  bodyEn: string;
  kind: string;
  ctaHref: string;
  tier: TierK;
  phaseMin: string;
  phaseMax: string;
  language: NotificationAudienceTarget["language"];
  registrationDaysMin: string;
  budget: string;
};
type DraftAttempt = { form: NewForm; formBase: NewForm; editing: CampaignRow | null };

const FORM_INIT: NewForm = {
  name: "",
  titleZh: "",
  titleVi: "",
  titleEn: "",
  bodyZh: "",
  bodyVi: "",
  bodyEn: "",
  kind: "system",
  ctaHref: "",
  tier: "normal",
  phaseMin: "P1",
  phaseMax: "P6",
  language: "all",
  registrationDaysMin: "0",
  budget: "",
};

function splitNotificationBody(value: string): { title: string; body: string } {
  const [title = "", ...body] = value.split("\n");
  return { title, body: body.join("\n") };
}

function formFromCampaign(campaign: Omit<NotificationCampaignRow, "status">, required: readonly OperatingLanguageCode[]): NewForm {
  const zh = splitNotificationBody(campaign.bodyZh);
  const vi = splitNotificationBody(campaign.bodyVi);
  const en = splitNotificationBody(campaign.bodyEn);
  return {
    name: campaign.name,
    ...mapContentTitleBody({ titleZh: zh.title, bodyZh: zh.body, titleVi: vi.title, bodyVi: vi.body, titleEn: en.title, bodyEn: en.body }, required, "edit"),
    kind: campaign.kind || "system",
    ctaHref: campaign.ctaHref || "",
    tier: campaign.tier,
    phaseMin: campaign.audienceTarget?.phaseMin ?? "P1",
    phaseMax: campaign.audienceTarget?.phaseMax ?? "P6",
    language: campaign.audienceTarget?.language ?? "all",
    registrationDaysMin: String(campaign.audienceTarget?.registrationDaysMin ?? 0),
    budget: campaign.budget == null ? "" : String(campaign.budget),
  };
}

function targetFromForm(form: NewForm): NotificationAudienceTarget {
  return {
    phaseMin: form.phaseMin,
    phaseMax: form.phaseMax,
    language: form.language,
    registrationDaysMin: Math.max(0, Number(form.registrationDaysMin || 0)),
  };
}

function draftCopy(form: NewForm, required: readonly OperatingLanguageCode[]) {
  return mapContentTitleBody({
    titleEn: form.titleEn.trim(), bodyEn: form.bodyEn.trim(), titleZh: form.titleZh.trim(), bodyZh: form.bodyZh.trim(),
    titleVi: form.titleVi.trim(), bodyVi: form.bodyVi.trim(),
  }, required, "submit");
}

function sameDraft(form: NewForm, original: NewForm, required: readonly OperatingLanguageCode[]) {
  const budget = form.budget.trim(), originalBudget = original.budget.trim();
  const decimalBudget = (value: string) => /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ? h3Decimal(value) : null;
  const a = decimalBudget(budget), b = decimalBudget(originalBudget);
  return form.name.trim() === original.name.trim()
    && form.kind === original.kind && form.tier === original.tier && form.ctaHref === original.ctaHref
    && JSON.stringify(targetFromForm(form)) === JSON.stringify(targetFromForm(original))
    && JSON.stringify(draftCopy(form, required)) === JSON.stringify(draftCopy(original, required))
    && (budget === originalBudget || (a !== null && b !== null && compareH3Decimal(a, b) === 0));
}

/** 没设「点了去哪」时 App 按类型去的默认位置（后端 AppNotificationService.canonicalRoute）。质押类型没有默认位置了（cd7514d1）。 */
const KIND_DEFAULT_ROUTE: Record<string, string> = {
  commission: I3_WALLET_CTA,
  team: "/pages/team/team",
  market: "/pages/market/market",
  genesis: "/pages/genesis/marketplace",
};
/**
 * 已退出投递目录的去向。App 历史通知只对退役的质押链接隐藏按钮。
 */
const RETIRED_WALLET_LABEL = "已退役的链接";
const RETIRED_CTA: Record<string, string> = {
  "/pages/staking/staking": "赚取 · 质押",
  "/staking": "赚取 · 质押",
  [I3_RETIRED_WALLET_CTA]: RETIRED_WALLET_LABEL,
};
const retiredCta = (href?: string) => (href ? RETIRED_CTA[href.trim()] : undefined);
const retiredWalletCta = (href: string) => href.trim() === I3_RETIRED_WALLET_CTA;
const RETIRED_CTA_NOTE = "这个页面已下线，点了不会跳转";
const RETIRED_SCHEDULE_STATUS = "到点不会发出：按钮链接已退役";
/**
 * c822ec33：排期和立即发送会校验已存去向，定时派发也在认领前拒绝退役去向。
 * 草稿能编辑改选；已排期的可以取消。
 */
const RETIRED_CTA_FIX: Partial<Record<CampaignRow["st"], string>> = {
  draft: "「点了去哪」的页面已停用：先编辑换一个，再排期",
  scheduled: "到点不会发出：按钮链接已退役。取消排期后新建一条",
};
const blockedSchedule = (row: CampaignRow) => row.st === "scheduled" && !!retiredCta(row.ctaHref);
/** 一组里默认显示几张卡，多的点「显示全部」切到这个状态。 */
const GROUP_PREVIEW = 6;
const AUDIT_HREF = "/platform/audit?domain=I";
/**
 * 预算对照（F01、RF04）：有没有改按原文「数 USD」比，和原来一样；两边只读文字里的金额按全站写法显示。
 * 原文判为不同、格式化后却一样时，两边都照原文写，看得出差在哪（同 A2 的 a2Pair）。输入和提交值不经过这里。
 */
const budgetConflictRow = (left: string | undefined, right: string | undefined): IConflictRow => {
  const shown = (text: string | undefined) => text === undefined ? undefined : text.replace(/^(\S+) USD$/, (_, amount: string) => `${amountDisplay(amount)} USD`);
  const raw = conflictRow("预算", left, right), formatted = conflictRow("预算", shown(left), shown(right));
  return raw.changed && formatted.left === formatted.right ? raw : { ...formatted, changed: raw.changed };
};

export function I3Campaign({ ctx, errorText }: { ctx: ICtx; errorText: string | null }) {
  const { toast, actions, content, contentLoading } = ctx;
  const reach = useReach();
  const session = useAdminAuth((state) => state.session);
  const scheduleDrafts = useTerminalDrafts<string>();
  const campaignDrafts = useTerminalDrafts<DraftAttempt>();
  const capQuery = useRecoveryQueryErrors();
  const release = useVerifiedRelease(toast);
  const isSuperadmin = session?.role === "superadmin";
  const authorities = session?.authorities ?? [];
  const canWriteI3 = isSuperadmin || authorities.includes("content_i3_write");
  const capPermission = i3CapPermission();
  const canAdjustI3Cap = !capPermission;
  /** 有保留上限调整权、缺提交审批权：按钮灰着并写原因。 */
  const showCapAdjust = canAdjustI3Cap || authorities.includes("content_i3_cap_adjust");
  const canReadI3 = isSuperadmin || authorities.includes("content_i3_read");
  const canSendCriticalI3 = isSuperadmin || authorities.includes("content_i3_critical_send");
  const canSendCampaign = (campaign: CampaignRow) =>
    canWriteI3 && (campaign.tier !== "critical" || canSendCriticalI3);
  const [stFlt, setStFlt] = useState<StFlt>("all");
  const [newOpen, setNewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editing, setEditing] = useState<CampaignRow | null>(null);
  const [form, setForm] = useState<NewForm>(FORM_INIT);
  const [formBase, setFormBase] = useState<NewForm>(FORM_INIT);
  const [leaving, setLeaving] = useState(false);
  const [draftSaveError, setDraftSaveError] = useState<string>();
  const [requiredLanguages, setRequiredLanguages] = useState<readonly OperatingLanguageCode[]>(OPERATING_LANGUAGE_CODES);
  const [formLang, setFormLang] = useState<Lang>("zh");
  const [estimatedAudience, setEstimatedAudience] = useState<number | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [estimatedAt, setEstimatedAt] = useState<number | null>(null);
  const [scheduleRow, setScheduleRow] = useState<CampaignRow | null>(null);
  const [scheduledAt, setScheduledAt] = useState("");
  const [scheduleReason, setScheduleReason] = useState("");
  const [scheduleVerified, setScheduleVerified] = useState(false);
  const [detail, setDetail] = useState<CampaignRow | null>(null);
  const [detailLang, setDetailLang] = useState<Lang>("zh");
  const [pending, setPending] = useState<I3Command[]>([]);
  const [pendingCaps, setPendingCaps] = useState<I3CapCommand[]>([]);
  const [drawerPendingKey, setDrawerPendingKey] = useState<string | null>(null);
  const [schedulePendingKey, setSchedulePendingKey] = useState<string | null>(null);
  const [recovering, setRecovering] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, FundInvestigationOutcome>>({});
  const [closing, setClosing] = useState<I3Command | null>(null);
  useSyncExternalStore(i3Recovery.subscribe, i3Recovery.getRevision, i3Recovery.getRevision);
  useSyncExternalStore(i3CapRecovery.subscribe, i3CapRecovery.getRevision, i3CapRecovery.getRevision);
  const [requiresReload, setRequiresReload] = useState(false);
  const recoveryInFlight = useRef(false);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [readAt, setReadAt] = useState<number | null>(null);
  const data = content.campaigns;
  const conflictReview = useIConflictReview<NotificationCampaignOverview, {
    reason: string; value?: string; business?: Record<string, string>; form?: NewForm; formBase?: NewForm;
    editing?: CampaignRow | null; scheduleRow?: CampaignRow | null; scheduledAt?: string;
  }, I3Command | I3CapCommand>();
  const conflictView = useIConflictView(conflictReview.review);
  /** 核对冲突后重开确认框时带回的理由和新值，只给紧接着打开的那一个框用。 */
  const prefill = useRef<{ reason: string; value?: string } | null>(null);
  const capDrafts = useRef(new Map<string, string>());
  const capDraftKey = (tier: string) => `${session?.adminId}:${tier}`;
  const reviewConflict = (error: unknown, requested: NonNullable<typeof conflictReview.review>["requested"], readLatest?: NotificationCampaignOverview) =>
    conflictReview.reject(error, requested, async () => {
      const latest = readLatest ?? await fetchI3CampaignOverview();
      readLatest = undefined;
      await actions.reloadIContent();
      return latest;
    });
  const I3_STATS = data?.stats ?? { monthCampaigns: 0, monthSent: 0, monthScheduled: 0, monthDraft: 0, criticalInflight: 0, avgReadRate: "—", weeklySwipe: "—" };
  // 新后端的本月统计按活动创建时间分组（stats.basis，后端 f0a25fa4）；旧后端没有 basis，统计卡照旧。
  const statsBasis = I3_STATS.basis;
  const zoneLabel = businessZone().label;
  // basis 里的界限是存储时钟、可能不带秒（LocalDateTime.toString），补上秒再按业务时区写。
  const basisDay = (value: string | undefined) => formatBusinessTimeCompact(value && /T\d{2}:\d{2}$/.test(value) ? `${value}:00` : value, "—").slice(0, 10);
  const monthStart = basisDay(statsBasis?.monthFrom);
  const weekStart = basisDay(statsBasis?.weekFrom);
  const CAMPAIGNS: CampaignRow[] = (data?.campaigns ?? []).map((row) => ({
    ...row,
    st: row.status,
  }));
  const CAP_TIERS = data?.capRules ?? [];
  const AUDIENCE_CATALOG = data?.audienceCatalog;
  const DELIVERY_CATALOG = data?.deliveryCatalog;
  /** 前面已有「类型」「通知类型」字样的地方传 "未知"，不再写「类型未知」（05 TX-40）。 */
  const kindLabel = (kind: string, unknown = "类型未知") => DELIVERY_CATALOG?.kinds.find((option) => option.value === kind)?.label ?? unknown;
  const SWIPE_ROWS = data?.swipeRoutes ?? [];
  const readBarrier = useRef(data);
  const latestRead = useRef(data);
  latestRead.current = data;
  const newMutationReason = conflictReview.blockedReason() ?? (!data || errorText || contentLoading || requiresReload ? "最新数据没读到" : undefined);
  const newMutationBlocked = useRef(newMutationReason);
  newMutationBlocked.current = newMutationReason;
  const syncPending = () => { setPending(pendingI3Commands()); setPendingCaps(pendingI3CapCommands()); };
  useEffect(syncPending, [session?.adminId]);
  useEffect(() => {
    const next = [...pending, ...pendingCaps].filter((row) => !isRetryExpired(row)).reduce((at, row) => Math.min(at, row.expiresAt), Infinity);
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(syncPending, Math.max(1, next - Date.now()));
    return () => clearTimeout(timer);
  }, [pending, pendingCaps]);
  useEffect(() => {
    if (data && !contentLoading && !errorText) {
      setReadAt(Date.now());
      if (data !== readBarrier.current) setRequiresReload(false);
      // Current ticket reads can both establish and revoke this page's local pending observation.
      if (canQueryI3Cap()) void Promise.allSettled(pendingI3CapCommands().map(record => readCapOriginal(record))).then(syncPending);
    }
  }, [data, contentLoading, errorText]);
  const lockReason = (id: string) => newMutationReason || (!canWriteI3 ? "当前账号没有这项操作权限，请查询原操作。" : undefined)
    || (pending.some((row) => !row.original || row.target === id) ? "此对象有结果未知的原操作，请先到页面上方核对。" : undefined);
  const requireNewMutation = (openedData = data) => {
    if (conflictReview.blockedReason()) throw new Error(conflictReview.blockedReason());
    if (newMutationBlocked.current || latestRead.current !== openedData) throw new Error(newMutationBlocked.current ?? "数据已更新，请重新核对原操作。");
  };
  const recoveryConfirm = useRef<{ key: () => string | undefined; close: () => void; draft?: DraftAttempt; resume?: () => void } | null>(null);
  const recoveryEditors = useRef({ drawer: drawerPendingKey, schedule: schedulePendingKey });
  recoveryEditors.current = { drawer: drawerPendingKey, schedule: schedulePendingKey };
  const refreshAfterMutation = async (record?: I3Command | I3CapCommand) => {
    if (!active.current) return;
    readBarrier.current = latestRead.current;
    newMutationBlocked.current = "最新数据没读到";
    setRequiresReload(true);
    if (record) {
      const confirmation = recoveryConfirm.current;
      if (confirmation?.key() === record.commandKey) confirmation.close();
      if (recoveryEditors.current.drawer === record.commandKey) { setNewOpen(false); setEditing(null); setDrawerPendingKey(null); }
      if (recoveryEditors.current.schedule === record.commandKey) { setScheduleRow(null); setSchedulePendingKey(null); }
    } else {
      ctx.closeActionConfirm(); ctx.closeConfirm();
      setNewOpen(false); setEditing(null); setDrawerPendingKey(null);
      setScheduleRow(null); setSchedulePendingKey(null);
    }
    syncPending();
    return actions.reloadIContent();
  };
  const reportReadback = (message: string, read: Awaited<ReturnType<typeof refreshAfterMutation>>) => {
    if (active.current && read && !read.superseded) toast(read.ok ? message : `${message}；当前状态读取失败。请刷新通知数据。${read.reason}`, read.ok ? "success" : "warn");
  };
  const capStatusMessage = (ticket: NonNullable<Awaited<ReturnType<typeof queryI3CapCommand>>>) =>
    ticket.status === "pending" ? "已提交，等待审批后执行" : `审批单${I3_TICKET[ticket.status]}`;
  function observeCap(record: I3CapCommand, ticket: NonNullable<Awaited<ReturnType<typeof queryI3CapCommand>>>) {
    capQuery.clear(record.commandKey);
    if (ticket.status !== "pending" && ticket.status !== "approved" && record.request) capDrafts.current.set(capDraftKey(record.tier), record.after);
  }
  async function readCapOriginal(record: I3CapCommand, announce = false) {
    const ticket = await capQuery.read(record.commandKey, () => queryI3CapCommand(record));
    if (ticket) {
      observeCap(record, ticket);
      if (ticket.status !== "pending") {
        const read = await refreshAfterMutation(record);
        if (announce || read && !read.ok) reportReadback(capStatusMessage(ticket), read);
      } else if (announce) toast(capStatusMessage(ticket));
    }
    return ticket;
  }
  const runBackend = async (task: Promise<void>, ok: string) => {
    await task;
    reportReadback(ok, await refreshAfterMutation());
    return true;
  };
  const replayReadProblem = (record: I3Command | I3CapCommand) => {
    const data = latestRead.current;
    if (newMutationBlocked.current || !data) return newMutationBlocked.current ?? "最新数据没读到";
    if ("tier" in record ? !data.capRules.some(row => row.tier === record.tier)
      : record.action !== "create" && !data.campaigns.some(row => row.id === record.target)) return "请先读到原操作对象的当前数据";
  };
  const capRetryProblem = (record: I3CapCommand) => replayReadProblem(record) ?? i3CapRetryBlockedReason(record);
  const campaignRetryProblem = (record: I3Command) => replayReadProblem(record) ?? i3RetryBlockedReason(record);
  const replay = async (record: I3Command | I3CapCommand) => {
    const blocked = "tier" in record ? capRetryProblem(record) : campaignRetryProblem(record);
    if (blocked) throw new Error(blocked);
    let message: string;
    try {
      if ("tier" in record) {
        const ticket = await retryI3CapCommand(record, observeCap).catch(error => {
          if (pendingI3CapCommands().some(row => row.commandKey === record.commandKey && row.receiptKnown)) capQuery.fail(record.commandKey, error);
          throw error;
        });
        message = capStatusMessage(ticket);
      } else {
        if (isI3DraftCommand(record) && !i3DraftRetryBlockedReason(record)) {
          setOutcomes(all => { const next = { ...all }; delete next[record.commandKey]; return next; });
        }
        await retryI3Command(record);
        message = `${I3_ACTION[record.action]} · ${record.name}已写入`;
      }
    } catch (error) {
      syncPending();
      const retained = [...pendingI3Commands(), ...pendingI3CapCommands()].some((row) => row.commandKey === record.commandKey);
      if (!retained) {
        toast(displayAdminError(error), "warn");
        await refreshAfterMutation(record);
      }
      throw new Error(displayAdminError(error));
    }
    reportReadback(message, await refreshAfterMutation(record));
    return true;
  };
  const openActionConfirm = (req: ActionConfirmReq, restored?: I3Command | I3CapCommand, cap = false,
    draftAttempt?: DraftAttempt) => {
    if (!restored) { try { requireNewMutation(); } catch (error) { toast(displayAdminError(error)); return; } }
    let openedData = data;
    let key = restored?.commandKey;
    const original = () => (cap ? pendingI3CapCommands() : pendingI3Commands()).find((row) => row.commandKey === key);
    const carried = restored ? null : prefill.current;
    prefill.current = null;
    const confirmation: ActionConfirmReq = { ...req, getPendingReason: () => original()?.reason, initialReason: carried?.reason,
      getPendingRecovery: cap ? () => {
        const record = pendingI3CapCommands().find(row => row.commandKey === key);
        if (!record) return;
        const state = i3CapRecovery.state(record);
        return { state, expiresAt: state.expiresAt, blockedReason: capRetryProblem(record),
          subscribe: i3CapRecovery.subscribe, getRevision: i3CapRecovery.getRevision,
          query: canQueryI3Cap() ? () => query(record, true) : undefined };
      } : () => {
        const record = pendingI3Commands().find(row => row.commandKey === key);
        if (!record) return req.getPendingRecovery?.();
        const state = i3Recovery.state(record);
        return { state, expiresAt: state.expiresAt, blockedReason: campaignRetryProblem(record),
          subscribe: i3Recovery.subscribe, getRevision: i3Recovery.getRevision,
          query: canReadI3 ? () => query(record, true) : undefined };
      },
      edit: req.edit && restored && "after" in restored ? { ...req.edit, initialValue: restored.after } : req.edit && carried?.value ? { ...req.edit, initialValue: carried.value } : req.edit,
      run: async (reason, value, business) => {
        if (key) {
          const record = original();
          if (!record) { ctx.closeActionConfirm(); return false; }
          return replay(record);
        }
        try {
          requireNewMutation(openedData);
          return await req.run(reason, value, business);
        } catch (error) {
          const candidate = (error as { commandKey?: string }).commandKey;
          key = (cap ? pendingI3CapCommands() : pendingI3Commands()).find((row) => row.commandKey === candidate)?.commandKey;
          if (draftAttempt && key) setDrawerPendingKey(key);
          if (await reviewConflict(error, { ...draftAttempt, reason, value, business })) ctx.closeActionConfirm();
          syncPending();
          throw new Error(key && isA2OutcomeUncertainError(error) ? error.queryMessage ?? displayAdminError(error) : displayAdminError(error));
        }
      },
    };
    recoveryConfirm.current = { key: () => key, close: () => ctx.closeActionConfirm(confirmation), draft: draftAttempt,
      resume: () => { key = undefined; openedData = latestRead.current; } };
    ctx.openActionConfirm(confirmation);
  };
  const openConfirm = (req: ConfirmReq, restored?: I3Command) => {
    if (!restored) { try { requireNewMutation(); } catch (error) { toast(displayAdminError(error)); return; } }
    const openedData = data;
    let key = restored?.commandKey;
    const original = () => pendingI3Commands().find((row) => row.commandKey === key);
    const carried = restored ? null : prefill.current;
    prefill.current = null;
    const confirmation: ConfirmReq = { ...req, initialReason: carried?.reason, initialInputValue: carried?.value, errorHandled: false, freezePendingInput: true, replayPendingInput: true, getPendingBlockReason: () => req.blockedReason, getPendingReason: () => original()?.reason,
      getPendingRecovery: () => {
        const record = original();
        if (!record) return;
        const state = i3Recovery.state(record);
        return { state, expiresAt: state.expiresAt, blockedReason: campaignRetryProblem(record),
          subscribe: i3Recovery.subscribe, getRevision: i3Recovery.getRevision,
          query: canReadI3 ? () => query(record, true) : undefined };
      },
      run: async (reason, value) => {
        if (key) {
          const record = original();
          if (!record) { ctx.closeConfirm(); return false; }
          return replay(record);
        }
        try { requireNewMutation(openedData); return await req.run(reason, value); }
        catch (error) { const candidate = (error as { commandKey?: string }).commandKey; key = pendingI3Commands().find((row) => row.commandKey === candidate)?.commandKey; if (await reviewConflict(error, { reason, value })) ctx.closeConfirm(); syncPending(); throw new Error(displayAdminError(error)); }
      },
    };
    recoveryConfirm.current = { key: () => key, close: () => ctx.closeConfirm(confirmation) };
    ctx.openConfirm(confirmation);
  };

  useEffect(() => {
    if (!newOpen || drawerPendingKey) return;
    let active = true;
    setEstimating(true); setEstimatedAudience(null); setEstimatedAt(null);
    const timer = window.setTimeout(() => {
      actions.estimateI3Audience(targetFromForm(form))
        .then((result) => { if (active) { setEstimatedAudience(result.estimatedUsers); setEstimatedAt(Date.now()); } })
        .catch(() => { if (active) setEstimatedAudience(null); })
        .finally(() => { if (active) setEstimating(false); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [newOpen, drawerPendingKey, form.phaseMin, form.phaseMax, form.language, form.registrationDaysMin, actions]);

  const liveSt = (c: CampaignRow): CampaignRow["st"] => {
    return c.st;
  };
  const liveCap = (tier: string, cap: string): string => (tier === "critical" ? "∞ 永不淘汰" : cap);
  const liveCampaign = (c: CampaignRow): CampaignRow => c;
  const liveBudget = (id: string): string | undefined => {
    const row = CAMPAIGNS.find((c) => c.id === id);
    return row?.budget === undefined ? undefined : String(row.budget);
  };

  const filtered = useMemo(() => {
    return CAMPAIGNS.filter((c) => {
      if (stFlt === "all") return true;
      const st = liveSt(c);
      return st === stFlt;
    });
  }, [stFlt, CAMPAIGNS]);

  /* ---------- actions ---------- */

  const retainSchedule = (record: I3Command) => {
    if (record.action !== "schedule" || !record.original) return;
    const { schedule } = parseI3Json(record.original.body) as { schedule?: string };
    if (typeof schedule === "string") scheduleDrafts.remember(record.original.owner, record.target, schedule);
  };

  const sendCmp = (c: CampaignRow) => {
    if (lockReason(c.id) || !canSendCampaign(c)) return;
    setSchedulePendingKey(null);
    setScheduleRow(c);
    setScheduledAt(scheduleDrafts.get(session?.adminId, c.id) ?? "");
    setScheduleReason("");
    setScheduleVerified(false);
  };

  const openNew = async () => {
    if (lockReason("create")) return;
    setRequiredLanguages(await getRequiredContentLanguages());
    setDraftSaveError(undefined); setDrawerPendingKey(null); setEditing(null); setForm(campaignDrafts.get(session?.adminId, "create")?.form ?? FORM_INIT); setFormBase(FORM_INIT); setFormLang("zh"); setNewOpen(true);
  };

  const editDraft = async (c: CampaignRow) => {
    if (lockReason(c.id)) return;
    const required = await getRequiredContentLanguages();
    setRequiredLanguages(required);
    setDraftSaveError(undefined); setDrawerPendingKey(null);
    const next = formFromCampaign(c, required);
    const recovered = campaignDrafts.get(session?.adminId, c.id);
    const merged = recovered && rebaseTerminalDraft(recovered.formBase, recovered.form, next);
    if (merged?.others.length) toast(`别人改过：${merged.others.join("、")}。请核对当前内容和保留的拟改值。`, "warn");
    setEditing(c);
    setForm(merged?.value ?? next);
    setFormBase(next);
    setFormLang("zh");
    setNewOpen(true);
  };

  const deleteDraft = (c: CampaignRow, restored?: I3Command) => openConfirm({ briefKind: "record",
    action: <>删除通知草稿 · {c.id}</>,
    title: c.st === "cancelled" ? "删除已取消的通知" : "删除通知草稿",
    detail: <>只有草稿和已取消的能删。删除后这页上找不回来；用户手里的通知不变。</>,
    effect: <><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag>页面上不能恢复</IrreversibleTag></>,
    content: (
      <Facts>
        <Fact k="通知">{c.name}</Fact>
        <Fact k="状态">{STATUS_TEXT[c.st]}</Fact>
        <Fact k="编号"><span data-mono="">{c.id}</span></Fact>
      </Facts>
    ),
    statedBrief: { impact: "从列表里删掉这条活动；它没有发出过，用户手里的通知不受影响。", check: "删除后页面上不能恢复，操作记录里还查得到；要再发就新建一条。" },
    confirmTone: "danger",
    reasonPlaceholder: "例如：重复建了一条、内容作废",
    reason: true,
    okLabel: restored ? "按原操作重试" : "确认删除",
    run: (reason) => runBackend(actions.deleteI3Campaign(c.id, c.revision, reason, { ...c, status: c.st }), `${c.id} 已删除`),
  }, restored);

  const sendNow = (c: CampaignRow, restored?: I3Command) => openActionConfirm({ briefKind: "content",
    action: <>立即发送 · {c.name}</>,
    title: "立即发送通知",
    detail: (
      <>
        不等排期，马上发给现在符合条件的用户；发出后撤不回。
      </>
    ),
    effect: <><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag>发出后撤不回</IrreversibleTag></>,
    facts: (
      <Facts>
        <Fact k="预计" lead unit="人">{quantityText(c.reach)}</Fact>
        <Fact k="通知">{c.name}</Fact>
        <Fact k="发给谁">{c.audience}</Fact>
        <Fact k="优先级" tone={c.tier === "critical" ? "danger" : undefined}>{`${I3_TIER_STATE[c.tier]?.[0] ?? "未知"}${c.tier === "critical" ? "（不看用户的通知设置）" : ""}`}</Fact>
        <Fact k="原定时间">{`${whenText(c)}（${businessZone().label}）`}</Fact>
        {retiredCta(c.ctaHref) && <Fact k="点了去哪" tone="warn">{`${retiredCta(c.ctaHref)}（已停用）`}</Fact>}
      </Facts>
    ),
    statedBrief: {
      impact: c.tier === "critical"
        ? "马上写进现在符合条件的全部用户的通知列表；发出后撤不回。"
        : "马上写进现在符合条件、没关掉这类通知的用户的通知列表；发出后撤不回。",
      check: "预计人数是保存草稿时的估算；实际人数以发出后的送达为准，可能更少。",
    },
    confirmTone: "danger",
    confirmLabel: restored ? "按原操作重试" : "确认立即发送",
    reasonPlaceholder: "例如：活动提前开始，需要马上通知",
    amplifies: false,
    run: (reason) => {
      return runBackend(actions.sendI3CampaignNow(c.id, c.revision, reason, { ...c, status: c.st }), `已发送 · ${c.name}`);
    },
  }, restored);

  const cancelScheduled = (c: CampaignRow, restored?: I3Command) => openConfirm({ briefKind: "record",
    action: <>取消排期 · {c.id}</>,
    title: "取消排期",
    detail: (
      <>
        还没发出才能取消。取消后不能再编辑或排期，只能删除或新建一条。
      </>
    ),
    effect: <><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag>取消后不能恢复</IrreversibleTag></>,
    content: (
      <Facts>
        <Fact k="通知">{c.name}</Fact>
        <Fact k="原定时间">{`${whenText(c)}（${businessZone().label}）`}</Fact>
        <Fact k="状态"><StatusChange from="已排期" to="已取消" /></Fact>
      </Facts>
    ),
    statedBrief: { impact: "这条不会再发出。已经开始发送的取消不了，用户已收到的也撤不回。", check: "取消后不能改回草稿，要再发就新建一条。" },
    reasonPlaceholder: "例如：活动改期，不再按原时间发送",
    reason: true,
    okLabel: restored ? "按原操作重试" : "确认取消",
    run: (reason) => {
      return runBackend(actions.cancelI3Campaign(c.id, c.revision, reason, { ...c, status: c.st }), `${c.id} 已取消`);
    },
  }, restored);

  const adjustCap = (tier: TierK, cap: string, restored?: I3CapCommand) => openActionConfirm({ briefKind: "config",
    action: <>调整通知保留数量 · {I3_TIER_STATE[tier]?.[0] ?? "未知"}</>,
    title: `调整${I3_TIER_STATE[tier]?.[0] ?? "未知"}优先级保留上限`,
    // 现在值和本档调高调低的后果在改值块里；批准后清理对所有档位一起跑，范围和 48 小时规则写在常显的影响句里（VS-105）。
    detail: "",
    effect: <StatusTag tone="progress" filled explain="另一位超级管理员在「操作记录与审批」批准后才执行；批准前上限不变。">批准后生效</StatusTag>,
    completionCopy: "另一位超级管理员在「操作记录与审批」批准后执行；批准前上限不变。",
    statedBrief: {
      impact: "批准执行时，按各档上限（这一档用新值）把所有用户的通知清理一遍，不只这一档：没锁定的档位超出上限的旧通知立刻删除，低优先级超过 48 小时的也删，未读的也删。收益通知不按档位上限删：收益到账每人另外只留最新 30 条，收益提醒也不按 48 小时删。",
      check: "会删多少条这页读不到。",
    },
    facts: (
      <Facts>
        <Fact k="谁来批">另一位超级管理员（需有通知保留上限调整权限和审批批准权限），不能是提交人</Fact>
        <Fact k="提交人需有">提交审批权限和通知保留上限调整权限</Fact>
      </Facts>
    ),
    confirmLabel: restored ? "按原操作重试" : "提交审批",
    reasonPlaceholder: "例如：用户反馈普通通知太多，调低保留数量",
    amplifies: false,
    edit: {
      kind: "number",
      current: cap.match(/\d+/)?.[0] ?? "",
      initialValue: restored ? undefined : capDrafts.current.get(capDraftKey(tier)),
      unit: "条",
      min: 1,
      max: 10000,
      step: 1,
      disallowCurrent: true,
      hint: "1–10000 的整数",
      preview: (value) => capPreview(tier, cap.match(/\d+/)?.[0] ?? "", value),
    },
    run: async (reason, v) => {
      if (!v) return false;
      let original: I3CapCommand | undefined;
      const ticket = await proposeI3Cap(tier, cap, v, reason, (record, row) => {
        original = record;
        observeCap(record, row);
      }).catch(error => {
        const key = (error as { commandKey?: string }).commandKey;
        if (key && pendingI3CapCommands().some(row => row.commandKey === key && row.receiptKnown)) capQuery.fail(key, error);
        throw error;
      });
      if (ticket.status === "pending" || ticket.status === "approved") capDrafts.current.delete(capDraftKey(tier));
      syncPending();
      if (original) reportReadback(capStatusMessage(ticket), await refreshAfterMutation(original));
      return true;
    },
  }, restored, true);

  /* ---------- 刚被别人改过：看最新的和自己填的，确认后按最新的重建表单或确认框 ---------- */
  const conflictUi = (() => {
    const conflict = conflictReview.review;
    if (!conflict) return null;
    const requested = conflict.requested;
    const rejected = conflict.rejectedCommand;
    const campaignCommand = rejected && "target" in rejected ? rejected : undefined;
    const capCommand = rejected && "tier" in rejected ? rejected : undefined;
    const latestRows = conflict.latest?.campaigns ?? [];
    const ready = !!conflict.latest;
    const path = campaignCommand?.original?.path ?? "";
    let subject: ReactNode = "这一项";
    let rows: IConflictRow[] = [];
    let columns: [string, string] = ["你打开时", "现在"];
    let gone: string | undefined;
    let note: ReactNode;
    let rebuildLabel = "按最新的重新确认";
    let rebuild: (() => void) | undefined;
    let lead: string | undefined;
    const reopen = (task: () => void, value?: string) => () => { prefill.current = { reason: requested.reason, value }; task(); prefill.current = null; };
    const stateText = (row?: { status?: string; st?: string; schedule: string }, unknown = "状态未知") => row ? `${STATUS_TEXT[(row.status ?? row.st) as CampaignRow["st"]] ?? unknown}${row.schedule ? ` · ${row.schedule}` : ""}` : "没有了";
    const campaignId = requested.editing?.id ?? requested.scheduleRow?.id ?? campaignCommand?.target ?? "";
    const now = latestRows.find((row) => row.id === campaignId);
    const live = CAMPAIGNS.find((row) => row.id === campaignId);
    if (capCommand) {
      const tier = capCommand.tier as TierK;
      const capRow = (conflict.latest?.capRules ?? []).find((row) => row.tier === tier);
      subject = <>{TIER[tier]?.label ?? tier}优先级保留上限</>;
      rows = [conflictRow("上限", capCommand.before ? `${capCommand.before.replace(/\s*条$/, "")} 条` : "—", capRow?.cap)];
      lead = "别人先改了，这次没提交审批。";
      note = <>你填的新上限 {capCommand.after} 条和理由会带回确认框。</>;
      rebuild = capRow ? reopen(() => adjustCap(tier, capRow.cap), capCommand.after) : undefined;
      if (ready && !capRow) gone = "这一档在最新读取里没有了。";
    } else {
      subject = <>通知「{now?.name ?? live?.name ?? (campaignId || "—")}」</>;
      if (ready && campaignId && !now) gone = "这条通知在最新读取里没有了，不能按最新的重做。";
      if (requested.editing && requested.form && requested.formBase) {
        const { form, formBase } = requested;
        columns = ["现在", "你填的"];
        rebuildLabel = "按最新的重新填写";
        const part = (value?: string) => value === undefined ? { title: undefined, body: undefined } : splitNotificationBody(value);
        const routeName = (href: string) => retiredCta(href) ? `${retiredCta(href)}（已停用）` : DELIVERY_CATALOG?.ctaRoutes.find((option) => option.value === href)?.label ?? href;
        const languageName = (value: string) => AUDIENCE_CATALOG?.languages.find((option) => option.value === value)?.label ?? value;
        rows = [...inGroup("基本信息", [conflictRow("状态", stateText(now, "未知"), "草稿"), conflictRow("名称", now?.name, form.name),
          conflictRow("通知类型", now ? kindLabel(now.kind, "未知") : undefined, kindLabel(form.kind, "未知")),
          conflictRow("优先级", now ? TIER[now.tier].label : undefined, TIER[form.tier].label),
          conflictRow("点了去哪", now && routeName(now.ctaHref), routeName(form.ctaHref)),
          conflictRow("按钮文字", now?.ctaLabel, DELIVERY_CATALOG?.ctaRoutes.find((option) => option.value === form.ctaHref)?.label),
          budgetConflictRow(now?.budget === null || now?.budget === undefined ? undefined : `${now.budget} USD`, form.budget.trim() ? `${form.budget.trim()} USD` : undefined)]),
          ...inGroup("发给谁", [conflictRow("P 阶段从", now?.audienceTarget.phaseMin, form.phaseMin),
            conflictRow("P 阶段到", now?.audienceTarget.phaseMax, form.phaseMax),
            conflictRow("语言", now && languageName(now.audienceTarget.language), languageName(form.language)),
            conflictRow("注册超过", now && `${now.audienceTarget.registrationDaysMin} 天`, `${targetFromForm(form).registrationDaysMin} 天`)]),
          ...inGroup("三语内容", [conflictRow("中文标题", part(now?.bodyZh).title, form.titleZh), conflictRow("中文正文", part(now?.bodyZh).body, form.bodyZh),
            conflictRow("越南语标题", part(now?.bodyVi).title, form.titleVi), conflictRow("越南语正文", part(now?.bodyVi).body, form.bodyVi),
            conflictRow("英语标题", part(now?.bodyEn).title, form.titleEn), conflictRow("英语正文", part(now?.bodyEn).body, form.bodyEn)])];
        rows[0].changed = !!now && now.status !== "draft";
        if (!gone && now && now.status !== "draft") gone = `这条通知现在是${stateText(now)}，不能再改草稿。`;
        note = "没改过的项已换成最新值，改过的保留你填的；对照下面各项，核对后再提交。";
        rebuild = now?.status === "draft" ? () => {
          const latest = formFromCampaign(now, requiredLanguages);
          const merged = Object.fromEntries((Object.keys(latest) as (keyof NewForm)[]).map(key =>
            [key, form[key] === formBase[key] ? latest[key] : form[key]],
          )) as NewForm;
          setEditing({ ...now, st: now.status });
          setFormBase(latest);
          setForm(merged);
        } : undefined;
      } else if (requested.scheduleRow) {
        columns = ["现在", "你填的"];
        rebuildLabel = "按最新的重新填写";
        rows = [conflictRow("状态", stateText(now, "未知"), "草稿"), conflictRow("发送时间", now?.schedule, requested.scheduledAt?.replace("T", " ")),
          conflictRow("中文内容", now?.bodyZh, requested.scheduleRow.bodyZh)];
        rows[0].changed = !!now && now.status !== "draft";
        if (!gone && now && now.status !== "draft") gone = `这条通知现在是${stateText(now)}，不能再排期。`;
        lead = "别人先改了，这次没排期。";
        note = "发送时间和理由留着；「已核对」要重新勾。";
        rebuild = live ? () => { setScheduleRow(live); setScheduleVerified(false); } : undefined;
      } else if (live) {
        const opened = campaignCommand?.snapshot;
        const routeName = (href?: string) => href === undefined ? undefined : retiredCta(href) ? `${retiredCta(href)}（已停用）` : DELIVERY_CATALOG?.ctaRoutes.find((option) => option.value === href)?.label ?? href;
        const budget = (row?: NotificationCampaignRow) => row?.budget === null || row?.budget === undefined ? undefined : `${row.budget} USD`;
        // 别人改的可能是名称、预算这些，不只状态和正文；只比两项会出现「两边一样」却被拒。
        rows = [conflictRow("状态", opened ? stateText(opened, "未知") : "—", stateText(now, "未知")), conflictRow("名称", opened?.name, now?.name),
          conflictRow("通知类型", opened && kindLabel(opened.kind, "未知"), now && kindLabel(now.kind, "未知")),
          conflictRow("优先级", opened && TIER[opened.tier]?.label, now && TIER[now.tier]?.label),
          conflictRow("发给谁", opened?.audience, now?.audience), conflictRow("点了去哪", routeName(opened?.ctaHref), routeName(now?.ctaHref)),
          budgetConflictRow(budget(opened), budget(now)), conflictRow("中文内容", opened?.bodyZh, now?.bodyZh),
          conflictRow("越南语内容", opened?.bodyVi, now?.bodyVi), conflictRow("英语内容", opened?.bodyEn, now?.bodyEn)];
        rows[0].changed = !opened || stateText(opened) !== stateText(now);
        rebuild = path.endsWith("/send-now") ? reopen(() => sendNow(live))
          : path.endsWith("/cancel") ? reopen(() => cancelScheduled(live))
            : campaignCommand?.original?.method === "DELETE" ? reopen(() => deleteDraft(live)) : undefined;
        lead = path.endsWith("/send-now") ? "别人先改了，这次没发送。" : path.endsWith("/cancel") ? "别人先改了，这次没取消排期。" : "别人先改了，这次没删除。";
        if (rebuild) note = "你填的理由会带回确认框。";
      }
    }
    if (!rebuild && !gone) { rebuildLabel = "知道了"; note = "最新的已经读到页面上，关掉后重新打开要做的操作。"; }
    const finish = (task?: () => void) => {
      if (!conflictReview.confirm(conflict, () => undefined)) return;
      conflictView.show();
      if (task) window.setTimeout(task, 0);
    };
    return conflictView.open
      ? <IConflictModal review={conflict} subject={subject} lead={lead} rows={rows} columns={columns} gone={gone} note={note} rebuildLabel={rebuildLabel}
          onReread={() => void conflictReview.reread()} onClose={conflictView.hide} onRebuild={() => finish(rebuild)}
          onDiscard={() => finish(() => { if (requested.editing) { setNewOpen(false); setEditing(null); setForm(FORM_INIT); } if (requested.scheduleRow) setScheduleRow(null); })} />
      : <IConflictPending subject={subject} onOpen={conflictView.show} />;
  })();

  /* ---------- new campaign drawer 提交 ---------- */
  const submitNew = async () => {
    if (submitting || draftSaveBlocked) return;
    if (drawerPendingKey) {
      const original = pendingI3Commands().find((row) => row.commandKey === drawerPendingKey);
      if (!original) { setNewOpen(false); setDrawerPendingKey(null); return; }
      if (i3DraftRetryBlockedReason(original)) return;
      setSubmitting(true);
      try { await replay(original); } catch (error) { toast(displayAdminError(error)); } finally { setSubmitting(false); }
      return;
    }
    try { requireNewMutation(); } catch (error) { toast(displayAdminError(error)); return; }
    const trimmedName = form.name.trim();
    if (!trimmedName) {
      toast("请填写 通知活动名称");
      return;
    }
    setSubmitting(true);
    setDraftSaveError(undefined);
    try {
      const required = await getRequiredContentLanguages();
      setRequiredLanguages(required);
      if (editing && sameDraft(form, formBase, required)) return;
      const copy = draftCopy(form, required);
      const missing = OPERATING_LANGUAGE_CODES.flatMap(lang => campaignCopyMissing(copy, lang));
      if (missing.length) { toast(`缺：${missing.join("；")}。`); return; }
      // Match delivery's split-before-trim contract as well as the existing authoring limit.
      const textTooLong = form.name.trim().length > 160 || (["zh", "vi", "en"] as const).some(language => {
        const title = copy[TITLE_KEY[language]].trim(), body = copy[BODY_KEY[language]].trim();
        if (title.length > SAVE_TITLE_MAX || body.length > SAVE_BODY_MAX) return true;
        const combined = title + "\n" + body, newline = combined.indexOf("\n");
        const deliveredTitle = combined.slice(0, newline).trim() || (language === "en" ? "UVEL notification" : form.name.trim());
        return chars(deliveredTitle).length > TITLE_SENT || chars(combined.slice(newline + 1).trim()).length > BODY_SENT;
      });
      if (textTooLong) { toast(formatAdminApiError("NOTIFICATION_CAMPAIGN_TEXT_TOO_LONG", "CONTENT_API_422")); return; }
      const minIndex = AUDIENCE_CATALOG?.phases.findIndex((item) => item.value === form.phaseMin) ?? -1;
      const maxIndex = AUDIENCE_CATALOG?.phases.findIndex((item) => item.value === form.phaseMax) ?? -1;
      if (minIndex < 0 || maxIndex < 0 || minIndex > maxIndex) {
        toast("P 阶段范围不正确");
        return;
      }
      const ctaLabel = CTA_LABELS_EN[form.ctaHref];
      if (form.ctaHref && !ctaLabel) {
        toast("这个跳转页面没有可用的按钮文案，请重新选择点击后跳转的页面。");
        return;
      }
      const englishOverride = editing?.translations?.en;
      const payload = {
        name: trimmedName,
        ...copy,
        kind: form.kind,
        ctaHref: form.ctaHref,
        ...(ctaLabel ? { ctaLabel } : {}),
        ...(englishOverride?.ctaLabel ? { translations: { ...editing?.translations, en: { ...englishOverride, ctaLabel: ctaLabel ?? "" } } } : {}),
        tier: form.tier,
        audienceTarget: targetFromForm(form),
        budget: form.budget.trim() || null,
      };
      const originalForm = AUDIENCE_CATALOG && DELIVERY_CATALOG ? { audienceCatalog: AUDIENCE_CATALOG, deliveryCatalog: DELIVERY_CATALOG, estimatedAudience, estimatedAt } : undefined;
      const draftChanges = editing ? (() => {
        const audienceLanguage = (value: string) => AUDIENCE_CATALOG?.languages.find(option => option.value === value)?.label ?? value;
        const budget = (value: string | number | null | undefined) => value == null ? "" : `${amountDisplay(value)} USD`;
        const changes: Array<[string, string, string]> = [
          ["名称", editing.name, payload.name],
          ["通知类型", kindLabel(editing.kind, "未知"), kindLabel(payload.kind, "未知")],
          ["优先级", TIER[editing.tier].label, TIER[payload.tier].label],
          ["点了去哪", ctaLabelOf(editing.ctaHref), ctaLabelOf(payload.ctaHref)],
          ["按钮文字", editing.ctaLabel, payload.ctaLabel ?? ""],
          ["P 阶段从", editing.audienceTarget.phaseMin, payload.audienceTarget.phaseMin],
          ["P 阶段到", editing.audienceTarget.phaseMax, payload.audienceTarget.phaseMax],
          ["语言", audienceLanguage(editing.audienceTarget.language), audienceLanguage(payload.audienceTarget.language)],
          ["注册超过", `${editing.audienceTarget.registrationDaysMin} 天`, `${payload.audienceTarget.registrationDaysMin} 天`],
          ["预算", budget(editing.budget), budget(payload.budget)],
        ];
        for (const language of OPERATING_LANGUAGE_CODES) {
          const old = splitNotificationBody(language === "zh" ? editing.bodyZh : language === "vi" ? editing.bodyVi : editing.bodyEn);
          changes.push([`${LANG_NAME[language]}标题`, old.title, copy[TITLE_KEY[language]]], [`${LANG_NAME[language]}正文`, old.body, copy[BODY_KEY[language]]]);
        }
        return changes.filter(([, before, after]) => before !== after);
      })() : undefined;
      openActionConfirm({
        briefKind: "content",
        action: `保存草稿 · ${trimmedName}`,
        title: "保存草稿",
        effect: <StatusTag tone="neutral" filled>保存为草稿，不发送</StatusTag>,
        facts: <Facts><Fact k="草稿">{trimmedName}</Fact></Facts>,
        detail: "还没排期，不会发给任何人。",
        statedBrief: { impact: "只保存为草稿：不会发给任何人，用户现在看到的内容不变。", check: "核对标题、正文、受众和预算。" },
        reviewedFacts: draftChanges?.length ? <Facts>{!draftChanges.some(([label]) => label === "名称") && <Fact k="草稿">{trimmedName}</Fact>}{draftChanges.map(([label, before, after]) =>
          <Fact key={label} k={label}><Change from={before || "—"} to={after || "—"} /></Fact>)}</Facts> : undefined,
        confirmLabel: "保存草稿",
        run: async reason => {
          const task = editing
            ? actions.updateI3CampaignDraft(editing.id, payload, editing.revision, reason, { ...editing, status: editing.st }, originalForm)
            : actions.createI3Campaign(payload, reason, originalForm);
          await runBackend(task, editing ? `${editing.id} 草稿已保存` : `通知草稿已创建 · ${trimmedName}`);
          campaignDrafts.forget(session?.adminId, editing?.id ?? "create");
          setForm(FORM_INIT);
        },
      }, undefined, false, { form, formBase, editing });
    } catch (error) {
      toast(displayAdminError(error));
    } finally {
      setSubmitting(false);
    }
  };

  const submitSchedule = async () => {
    if (!scheduleRow || submitting) return;
    setSubmitting(true);
    try {
      if (schedulePendingKey) {
        const original = pendingI3Commands().find((row) => row.commandKey === schedulePendingKey);
        if (original) await replay(original);
        else { setScheduleRow(null); setSchedulePendingKey(null); }
        return;
      }
      requireNewMutation();
      if (!canSendCampaign(scheduleRow)) throw new Error("排期、发送和取消紧急通知要有紧急通知发送权限");
      const saved = await runBackend(
        actions.scheduleI3Campaign(scheduleRow.id, scheduledAt, scheduleRow.revision, scheduleReason.trim(), { ...scheduleRow, status: scheduleRow.st }),
        `${scheduleRow.id} 已进入排期`,
      );
      if (saved) {
        scheduleDrafts.forget(session?.adminId, scheduleRow.id);
        setScheduleRow(null);
      }
    } catch (error) {
      if (isOutcomeUnknownError(error)) setSchedulePendingKey((error as { commandKey?: string }).commandKey ?? null);
      await reviewConflict(error, { reason: scheduleReason, scheduleRow, scheduledAt });
      setScheduleVerified(false);
      syncPending();
      toast(displayAdminError(error));
    } finally {
      setSubmitting(false);
    }
  };

  /* ---------- render helpers ---------- */
  const ctaLabelOf = (href: string) => retiredCta(href) ? `${retiredCta(href)}（已停用）` : DELIVERY_CATALOG?.ctaRoutes.find((option) => option.value === href)?.label ?? (href === I3_WALLET_CTA ? "我的 · 钱包" : href);
  const NO_CRITICAL = "排期、发送和取消紧急通知要有紧急通知发送权限";

  const renderActions = (c: CampaignRow, size: "sm" | "md" = "sm"): ReactNode => {
    const st = liveSt(c);
    if (!canWriteI3) return null;
    if (st === "draft") {
      return (
        <>
          <Button size={size} variant={size === "md" ? "primary" : undefined} icon={<CalendarClock size={14} aria-hidden />} aria-label={`排期 ${c.name}`} disabledReason={lockReason(c.id) || (canSendCampaign(c) ? undefined : NO_CRITICAL) || (retiredCta(c.ctaHref) ? RETIRED_CTA_FIX.draft : undefined)} onClick={() => sendCmp(c)}>排期</Button>
          <Button size={size} icon={<FilePen size={14} aria-hidden />} aria-label={`编辑 ${c.name}`} disabledReason={lockReason(c.id)} onClick={() => { setDetail(null); editDraft(c); }}>编辑</Button>
          <Button size={size} icon={<Trash2 size={14} aria-hidden />} aria-label={`删除 ${c.name}`} disabledReason={lockReason(c.id)} onClick={() => deleteDraft(c)}>删除</Button>
        </>
      );
    }
    if (st === "scheduled") {
      return (
        <>
          <Button size={size} variant="danger-outline" icon={<Send size={14} aria-hidden />} aria-label={`立即发送 ${c.name}`} disabledReason={lockReason(c.id) || (canSendCampaign(c) ? undefined : NO_CRITICAL) || (retiredCta(c.ctaHref) ? RETIRED_CTA_FIX.scheduled : undefined)} onClick={() => sendNow(c)}>立即发送</Button>
          <Button size={size} aria-label={`取消排期 ${c.name}`} disabledReason={lockReason(c.id) || (canSendCampaign(c) ? undefined : NO_CRITICAL)} onClick={() => cancelScheduled(c)}>取消排期</Button>
        </>
      );
    }
    if (st === "sent" && size === "sm") {
      return <Button size={size} aria-label={`查看 ${c.name}`} onClick={() => setDetail(c)}>查看</Button>;
    }
    if (st === "cancelled") {
      return <Button size={size} icon={<Trash2 size={14} aria-hidden />} aria-label={`删除 ${c.name}`} disabledReason={lockReason(c.id)} onClick={() => deleteDraft(c)}>删除</Button>;
    }
    return null;
  };

  const draftAttemptFromRecord = (record: I3Command): DraftAttempt | undefined => {
    if (!record.original || record.action === "draft" && !record.snapshot) return;
    const input = parseI3Json(record.original.body) as NewForm & { audienceTarget: NotificationAudienceTarget };
    const form: NewForm = { name: input.name, ...mapContentTitleBody(input, requiredLanguages, "edit"),
      kind: input.kind, ctaHref: input.ctaHref, tier: input.tier,
      phaseMin: input.audienceTarget.phaseMin, phaseMax: input.audienceTarget.phaseMax, language: input.audienceTarget.language,
      registrationDaysMin: String(input.audienceTarget.registrationDaysMin), budget: input.budget == null ? "" : String(input.budget) };
    const editing = record.snapshot ? { ...record.snapshot, st: record.snapshot.status } : null;
    return { form, formBase: editing ? formFromCampaign(editing, requiredLanguages) : FORM_INIT, editing };
  };
  const openDraftAttempt = (attempt: DraftAttempt, record: I3Command, pendingKey?: string) => {
    setEditing(attempt.editing); setForm(attempt.form); setFormBase(attempt.formBase); setFormLang("zh");
    setDrawerPendingKey(pendingKey ?? null);
    setEstimating(false); setEstimatedAudience(record.formSnapshot?.estimatedAudience ?? null); setEstimatedAt(record.formSnapshot?.estimatedAt ?? null);
    setNewOpen(true);
  };
  const restore = (record: I3Command) => {
    if (!record.original || replayReadProblem(record) || i3DraftRetryBlockedReason(record)) return;
    if (isI3DraftCommand(record)) {
      const attempt = draftAttemptFromRecord(record);
      if (attempt) { setDraftSaveError(undefined); openDraftAttempt(attempt, record, record.commandKey); }
      return;
    }
    if (!record.snapshot) return;
    const input = parseI3Json(record.original.body) as { schedule: string };
    const originalRow = { ...record.snapshot, st: record.snapshot.status };
    if (record.action === "schedule") {
      setScheduleRow(originalRow); setScheduledAt(input.schedule); setScheduleReason(record.reason); setScheduleVerified(true);
      setSchedulePendingKey(record.commandKey);
    } else if (record.action === "send-now") sendNow(originalRow, record);
    else if (record.action === "cancel") cancelScheduled(originalRow, record);
    else if (record.action === "delete") deleteDraft(originalRow, record);
  };
  const retainCampaignDraft = (record: I3Command) => {
    if (!isI3DraftCommand(record) || !record.original) return;
    const matching = recoveryConfirm.current?.key() === record.commandKey ? recoveryConfirm.current.draft : undefined;
    const attempt = matching ?? draftAttemptFromRecord(record);
    if (attempt) campaignDrafts.remember(record.original.owner, record.action === "create" ? "create" : record.target, attempt);
  };
  const recoverDraftRejection = async (record: I3Command, rejection: PendingConfirmRejected) => {
    retainCampaignDraft(record);
    toast(displayAdminError(rejection), "warn");
    await refreshAfterMutation(record);
  };
  /** 查过原结果的直接操作这一行怎么说：共用面板的标签和句子（查询失败的原因放标签问号里）。 */
  const i3Status = (record: I3Command, outcome: FundInvestigationOutcome | undefined) => {
    const shown = fundRecoveryStatus({ outcome, expired: isRetryExpired(record), canQuery: true, canClose: canInvestigateECommand("content_i3_read"),
      canRetry: !campaignRetryProblem(record), status: replayRejectedStatus(!!i3Recovery.state(record).replayRejection, outcome) });
    return { ...shown, more: shown.more ?? (outcome && "error" in outcome ? outcome.error : undefined) };
  };
  const query = async (record: I3Command | I3CapCommand, fromConfirm = false) => {
    if (recoveryInFlight.current) return;
    recoveryInFlight.current = true; setRecovering(record.commandKey);
    try {
      if ("tier" in record) {
        const ticket = await readCapOriginal(record, true);
        if (ticket === null) {
          toast("没有查到原审批单，原操作记录继续保留。");
        }
      } else {
        let outcome: FundInvestigationOutcome;
        try {
          const result = await queryI3Command(record);
          if (result.rejection) {
            await recoverDraftRejection(record, result.rejection);
            return;
          }
          outcome = { receipt: result.receipt };
        } catch (error) {
          if (error instanceof PendingConfirmRejected) throw error;
          outcome = { error: displayAdminError(error) };
        }
        setOutcomes(all => ({ ...all, [record.commandKey]: outcome }));
        if ("receipt" in outcome && fundCommandSettled(outcome.receipt)) {
          if (isConfirmedNonExecution(outcome.receipt)) { retainSchedule(record); retainCampaignDraft(record); }
          reportReadback(settledText({ status: outcome.receipt!.originalStatus }), await refreshAfterMutation(record));
          return;
        }
        await fetchI3CampaignOverview();
        await actions.reloadIContent();
        if (fromConfirm || !("receipt" in outcome) || outcome.receipt) {
          const shown = i3Status(record, outcome);
          toast(`${shown.label}：${shown.line}`);
        }
      }
      syncPending();
    } catch (error) {
      if (fromConfirm && error instanceof PendingConfirmRejected) throw error;
      toast(displayAdminError(error));
    }
    finally { recoveryInFlight.current = false; setRecovering(null); }
  };
  const campaignOperation = (row: I3Command) => row.action === "delete" && row.snapshot?.status === "cancelled" ? "删除已取消的通知" : I3_ACTION[row.action];
  const capRejected = (row: I3CapCommand) => !!i3CapRecovery.state(row).replayRejection;
  const recoveryRows: I3RecoveryRow[] = [
    // 新建和编辑草稿记下的变更是优先级代码和受众原文，不给运营看；这两类只写动作和通知名。
    ...pending.map((row) => ({ key: row.commandKey, name: campaignOperation(row), object: row.name, change: row.action === "create" || row.action === "draft" ? undefined : row.change,
      submittedAt: row.createdAt, expired: isRetryExpired(row),
      status: i3Status(row, outcomes[row.commandKey]), note: <>{i3Status(row, outcomes[row.commandKey]).line} <TechInfo commandKey={row.commandKey} receipt={receiptOf(outcomes[row.commandKey])} /></>,
      actions: <>
        <Button size="sm" loading={recovering === row.commandKey} disabledReason={canReadI3 ? undefined : "缺少通知活动读取权限"} onClick={() => void query(row)}>查询原操作</Button>
        {canInvestigateECommand("content_i3_read") && eCommandClosureOffer(outcomes[row.commandKey], isRetryExpired(row)).conclusions.length > 0 && <Button size="sm" variant="danger-outline" disabled={!!recovering} onClick={() => setClosing(row)}>核查结案</Button>}
        {!isRetryExpired(row) && !i3Recovery.state(row).replayRejection && <Button size="sm" disabledReason={campaignRetryProblem(row)} onClick={() => restore(row)}>按原操作重试</Button>}
        {i3Recovery.state(row).replayRejection && <VerifiedReleaseButton disabled={!!recovering || !!i3Recovery.state(row).busy} onClick={() => release.ask({ operation: campaignOperation(row), target: <>{row.name}{row.action !== "create" && row.action !== "draft" && row.change && ` · ${row.change}`}</>, getSnapshot: i3Recovery.releaseSnapshot(row), createdAt: row.createdAt, release: () => {
          const released = i3Recovery.releaseRejectedReplay(row);
          if (released && recoveryEditors.current.drawer === row.commandKey) { setNewOpen(false); setEditing(null); setDrawerPendingKey(null); }
          if (released && recoveryEditors.current.schedule === row.commandKey) { setScheduleRow(null); setSchedulePendingKey(null); }
          syncPending();
          return released;
        } })} />}
      </> })),
    ...pendingCaps.filter((row) => row.ticketStatus !== "pending").map((row) => ({ key: row.commandKey, name: "调整通知保留数量", object: `${TIER[row.tier as TierK].label}优先级`,
      change: `${row.before} → ${row.after} 条`, submittedAt: row.createdAt, expired: isRetryExpired(row), submitted: !!row.receiptKnown,
      status: capRejected(row) && !row.receiptKnown ? RETRY_REJECTED_STATUS : undefined,
      note: row.receiptKnown ? ["审批单已经建了，点「查询原操作」看状态。", capQuery.errors[row.commandKey]].filter(Boolean).join(" ")
        : capQuery.errors[row.commandKey] ?? (capRejected(row) ? RETRY_REJECTED_NEXT : isRetryExpired(row) ? RETRY_EXPIRED_TEXT
          : i3CapRecovery.state(row).conclusion === "not-found" ? "按原请求查不到这张审批单，24 小时内可以按原操作重试。" : undefined),
      actions: <>
        <Button size="sm" loading={recovering === row.commandKey} disabledReason={canQueryI3Cap() ? undefined : "缺少审批单查询权限"} onClick={() => void query(row)}>查询原操作</Button>
        {!isRetryExpired(row) && !row.receiptKnown && !capRejected(row) && <Button size="sm" disabledReason={capRetryProblem(row)} onClick={() => adjustCap(row.tier as TierK, row.before, row)}>按原操作重试</Button>}
        {capRejected(row) && !row.receiptKnown && <VerifiedReleaseButton disabled={!!recovering || !!i3CapRecovery.state(row).busy} onClick={() => release.ask({ operation: "调整通知保留数量", target: `${TIER[row.tier as TierK].label}优先级 · ${row.before} → ${row.after} 条`, getSnapshot: i3CapRecovery.releaseSnapshot(row), createdAt: row.createdAt,
          release: () => { const released = i3CapRecovery.releaseRejectedReplay(row); syncPending(); return released; } })} />}
      </> })),
  ];
  const pendingCapRows = pendingCaps.filter((row) => row.ticketStatus === "pending").map((row) => ({ key: row.commandKey, tier: `${TIER[row.tier as TierK].label}优先级`,
    change: `${row.before} → ${row.after} 条`, submittedAt: row.createdAt,
    note: capQuery.errors[row.commandKey],
    actions: <Button size="sm" loading={recovering === row.commandKey} disabledReason={canQueryI3Cap() ? undefined : "缺少审批单查询权限"} onClick={() => void query(row)}>查询原操作</Button> }));
  const drawerOriginal = pending.find((row) => row.commandKey === drawerPendingKey);
  const draftSaveBlocked = submitting ? "正在保存…" : drawerPendingKey ? drawerOriginal && (replayReadProblem(drawerOriginal) ?? i3DraftRetryBlockedReason(drawerOriginal))
    : lockReason(editing?.id ?? "create") ?? (!AUDIENCE_CATALOG ? "受众目录没读到，不能保存；刷新页面后再试"
      : estimating ? "正在估算人数，估完再保存" : editing && sameDraft(form, formBase, requiredLanguages) ? "没有改动" : undefined);
  const scheduleOriginal = pending.find((row) => row.commandKey === schedulePendingKey);
  const scheduleRetryReason = scheduleOriginal ? campaignRetryProblem(scheduleOriginal) : undefined;

  const readStamp = readAt ? `${businessClock(readAt)} 加载（${businessZone().label}）` : "";
  const header = (
    <PageHeader
      pageId="I3"
      align="summary"
      title="通知活动"
      summary="给一批 App 用户发站内通知，排期或立即发送。"
      meta={<span className="rd-toolbar">
        {readAt ? <span>{readStamp}<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span> : null}
        <Button variant="ghost" size="sm" loading={contentLoading} icon={<RefreshCw size={14} aria-hidden />} onClick={() => void actions.reloadIContent("page")}>刷新</Button>
      </span>}
      actions={canWriteI3 && data ? <Button variant="primary" icon={<Plus size={14} aria-hidden />} disabledReason={lockReason("create")} onClick={openNew}>新建通知</Button> : undefined}
      readOnly={!canWriteI3 ? `你只能查看；修改需要「${permName("content_i3_write")}」权限` : undefined}
    />
  );

  const scheduled = CAMPAIGNS.filter((c) => c.st === "scheduled" && !blockedSchedule(c));
  const blockedSchedules = CAMPAIGNS.filter(blockedSchedule);
  const upcoming = filtered.filter((c) => (c.st === "scheduled" && !blockedSchedule(c)) || c.st === "sending")
    .sort((a, b) => (a.st === "sending" ? 0 : 1) - (b.st === "sending" ? 0 : 1) || a.schedule.localeCompare(b.schedule));
  const nextScheduled = scheduled.sort((a, b) => a.schedule.localeCompare(b.schedule))[0];
  const sendingN = CAMPAIGNS.filter((c) => c.st === "sending").length;
  const failedN = CAMPAIGNS.filter((c) => c.st === "failed").length;
  const waitingN = scheduled.length + sendingN;
  const criticalWaitingN = I3_STATS.criticalInflight - blockedSchedules.filter((c) => c.tier === "critical").length;
  // The overview has the monthly status aggregate, but no per-row creation time.
  const monthScheduledLabel = blockedSchedules.length > 0 ? "已排期或发送中" : "等着发";
  const countOf = (key: StFlt) => key === "all" ? CAMPAIGNS.length : CAMPAIGNS.filter((c) => c.st === key).length;
  const auditReachable = reach(AUDIT_HREF, "platform_a2_read");
  const shownDetail = detail ? CAMPAIGNS.find((c) => c.id === detail.id) ?? null : null;
  const detailRow = shownDetail ?? (detail ? liveCampaign(detail) : null);

  const conclusion = CAMPAIGNS.length === 0
    ? <Conclusion state="neutral" icon={Bell} hint={canWriteI3 ? "点右上角「新建通知」写第一条。" : undefined}>还没有通知活动</Conclusion>
    : <Conclusion state={failedN > 0 || blockedSchedules.length > 0 ? "warn" : waitingN > 0 ? "neutral" : "ok"} icon={failedN > 0 ? undefined : CalendarClock}
      hint={failedN > 0 ? "发送失败的不能重发，要发请新建一条。" : undefined}
      explain={<>
        <p>等着发是可发送的已排期活动和发送中的活动。时间是北京时间。到点后后台每 30 秒检查一次，排队多时会晚。</p>
        <p>保留上限的修改要批准后才生效。这页只查得到你在这个浏览器标签页提交的申请，别人提交的到「操作记录与审批」看。</p>
      </>}
      action={auditReachable && pendingCapRows.length === 0 ? <Link className="rd-link" href={AUDIT_HREF} prefetch={false}>看等批准的上限修改</Link> : undefined}>
      {waitingN > 0
        ? <><b>{waitingN}</b>{" 条等着发"}{nextScheduled && <>，<span className="rd-keep">{`最近一条 ${whenText(nextScheduled)}`}</span></>}{sendingN > 0 && <>，<span className="rd-keep">{`${sendingN} 条正在发送`}</span></>}</>
        : "没有等着发的通知"}
      {failedN > 0 && <>；<span className="rd-keep">{`${failedN} 条发送失败`}</span></>}
    </Conclusion>;

  const group = (key: Exclude<StFlt, "all">, title: string, rows: CampaignRow[], icon: typeof Bell) => {
    if (rows.length === 0) return null;
    const limited = stFlt === "all" && rows.length > GROUP_PREVIEW;
    return (
      <section className="i3-group" aria-labelledby={`i3-group-${key}`} key={key}>
        <h3 className="i3-group-title" id={`i3-group-${key}`}>{iconOf(icon)}{title}<span className="i3-group-count">{`${rows.length} 条`}</span></h3>
        <div className="i3-cards">
          {(limited ? rows.slice(0, GROUP_PREVIEW) : rows).map((row) => (
            <CampaignCard key={row.id} row={row} kindLabel={kindLabel(row.kind)} selected={row.id === detail?.id} onOpen={() => setDetail(row)} actions={renderActions(row)} alert={retiredCta(row.ctaHref) ? RETIRED_CTA_FIX[liveSt(row)] : undefined} />
          ))}
        </div>
        {limited && <Button variant="ghost" size="sm" onClick={() => setStFlt(key)}>{`显示全部 ${rows.length} 条`}</Button>}
      </section>
    );
  };

  const listEmpty = filtered.length === 0;

  return (
    <div className="i3-page-body">
      {header}
      {data && errorText && <Notice tone="warn" title="数据没有读到最新" action={<Button size="sm" loading={contentLoading} onClick={() => void actions.reloadIContent("page")}>重新加载</Button>}>{`${errorText} 下面是上次读到的内容。`}</Notice>}
      <I3RecoveryNotice rows={recoveryRows} />
      {release.dialog}
      {closing && <FundClosureModal label={`${I3_ACTION[closing.action]} · ${closing.name}`} createdAt={closing.createdAt}
        offer={eCommandClosureOffer(outcomes[closing.commandKey], isRetryExpired(closing))}
        facts={<Fact k="系统记录">{receiptFact(((outcome) => outcome && "receipt" in outcome ? outcome.receipt : null)(outcomes[closing.commandKey]), "记录保留")}</Fact>}
        onClose={() => setClosing(null)} onSubmit={async evidence => {
          const record = closing;
          const { receipt, rejection } = await queryI3Command(record, evidence);
          setOutcomes(all => ({ ...all, [record.commandKey]: { receipt } }));
          setClosing(null); syncPending();
          if (rejection) await recoverDraftRejection(record, rejection);
          else if (fundCommandSettled(receipt)) {
            if (isConfirmedNonExecution(receipt)) { retainSchedule(record); retainCampaignDraft(record); }
            reportReadback(settledText({ status: receipt!.originalStatus }), await refreshAfterMutation(record));
          }
          else toast(CLOSURE_KEPT_TEXT, "warn");
        }} />}
      {conflictUi}
      <I3PendingCapNotice rows={pendingCapRows} link={auditReachable ? <Link className="rd-link" href={AUDIT_HREF} prefetch={false}>到操作记录与审批看</Link> : undefined} />
      {!data ? contentLoading ? <BlockState state="loading" title="正在加载通知活动…" /> : <BlockState state="error" title="通知活动加载失败" detail={errorText ?? "暂时读不到，请稍后重试。"} onRetry={() => void actions.reloadIContent("page")} /> : <>
      {conclusion}

      <ListBand label="通知活动概况" items={statsBasis ? [
        {
          key: "month-campaigns",
          label: "本月新建的活动",
          dot: "progress",
          value: String(I3_STATS.monthCampaigns),
          unit: "个",
          sub: `${monthStart} 起，按创建时间`,
          explain: {
            label: "本月新建的活动的口径",
            content: <>
              <p>{`${monthStart} 起（${zoneLabel}）新建、没删除的活动个数，到现在为止。是活动个数，不是发出去的通知条数。`}</p>
              <p>上个月建、这个月才发的活动不算在这里。</p>
            </>,
          },
        },
        {
          key: "month-sent",
          label: "其中已发送",
          dot: "ok",
          value: String(I3_STATS.monthSent),
          unit: "个",
          sub: `${monthScheduledLabel} ${I3_STATS.monthScheduled} · 草稿 ${I3_STATS.monthDraft}`,
          explain: { label: "其中已发送的口径", content: "本月新建的活动按当前状态统计：已发送、已排期或发送中、草稿。按钮链接已退役的活动在取消前仍是已排期。" },
        },
        {
          key: "critical-waiting",
          label: "等着发的紧急活动",
          dot: criticalWaitingN > 0 ? "warn" : "neutral",
          value: String(criticalWaitingN),
          unit: "个",
          sub: "不限月份",
          explain: { label: "等着发的紧急活动的口径", content: "所有可发送的已排期活动和发送中的活动里，紧急优先级的条数，不限月份。" },
        },
        {
          key: "avg-read-rate",
          label: "已读率",
          dot: "neutral",
          value: I3_STATS.avgReadRate ?? "—",
          sub: I3_STATS.avgReadRate == null ? statsBasis.deliveryFactsComplete ? "还没有送达记录" : "送达记录不全，算不出" : statsBasis.weeklyReadAvailable && statsBasis.weeklyReadCount != null ? `本周已读 ${statsBasis.weeklyReadCount.toLocaleString("en-US")} 条` : "本周已读算不出",
          explain: {
            label: "已读率的口径",
            content: <>
              <p>所有已发送活动：用户读了的通知 ÷ 送达的通知。用户在 App 里读了就算进来，刷新这页看最新。只算还留在用户通知里的。</p>
              <p>{`本周从 ${weekStart} 起（${zoneLabel}）。`}</p>
              {!statsBasis.deliveryFactsComplete && <p>{`有活动的送达记录不全，已读率先不算。能核对到的：送达 ${statsBasis.knownSentCount.toLocaleString("en-US")} 条，已读 ${statsBasis.knownReadCount.toLocaleString("en-US")} 条。`}</p>}
              {statsBasis.deliveryFactsComplete && !statsBasis.weeklyReadAvailable && <p>{`有 ${statsBasis.undatedReadCount.toLocaleString("en-US")} 条已读没记下读的时间，本周已读算不出。`}</p>}
            </>,
          },
        },
      ] : [
        {
          key: "scheduled",
          label: monthScheduledLabel,
          dot: "progress",
          value: String(I3_STATS.monthScheduled),
          unit: "条",
          sub: `其中紧急 ${I3_STATS.criticalInflight} 条`,
          explain: { label: `${monthScheduledLabel}的口径`, content: "已排期和发送中的活动。紧急指紧急优先级的活动条数。" },
        },
        {
          key: "draft",
          label: "草稿",
          dot: "neutral",
          value: String(I3_STATS.monthDraft),
          unit: "条",
          explain: { label: "草稿的口径", content: "还没排期，不会发给任何人。" },
        },
        {
          key: "sent",
          label: "已发送",
          dot: "ok",
          value: String(I3_STATS.monthSent),
          unit: "条",
          sub: `活动共 ${I3_STATS.monthCampaigns} 条`,
          explain: { label: "已发送的口径", content: "全部没删除的活动，不分月份。" },
        },
        {
          key: "read-rate",
          label: "已读率（活动记录）",
          dot: "neutral",
          value: I3_STATS.avgReadRate ?? "—",
          sub: `左滑推算 ${I3_STATS.weeklySwipe ?? "—"}`,
          explain: {
            label: "已读率（活动记录）的口径",
            content: <>
              <p>已读率：已发送活动的已读数 ÷ 送达数。</p>
              <p>左滑推算：已读数 × 3.1%，不是实际左滑次数，也不分本周。</p>
            </>,
          },
        },
      ]} />

      <Panel title="通知活动" data-proof="i3-campaign-list" sub={`${filtered.length} 条 · 时间为${businessZone().label}`}
        explain="按状态分组；除了等着发的，其余按建立时间，新的在前。点卡片看内容和详情。">
        <FilterBar scope={<Segments label="按状态筛选" value={stFlt} onChange={setStFlt} items={ST_FLT.map(([value, label]) => ({ value, label, count: countOf(value) }))} />}
          sort={<span className="rd-filter-result">等着发的按时间排，最近的在前</span>} />
        {listEmpty
          ? <BlockState state="empty" title={CAMPAIGNS.length === 0 ? "新建的通知会显示在这里" : "这个状态下没有通知"} detail={CAMPAIGNS.length === 0 ? (canWriteI3 ? undefined : "有修改权限的同事新建后会显示在这里。") : "换一个状态看看。"} />
          : <div className="i3-groups">
            {upcoming.length > 0 && (
              <section className="i3-group" aria-labelledby="i3-group-upcoming">
                <h3 className="i3-group-title" id="i3-group-upcoming">{iconOf(CalendarClock)}等着发<span className="i3-group-count">{`${upcoming.length} 条`}</span></h3>
                <ol className="i3-rail" aria-label="排期时间线">
                  {upcoming.map((row, index) => (
                    <ScheduleItem key={row.id} row={row} first={index === 0 || (index === 1 && upcoming[0].st === "sending" && row.st === "scheduled")}>
                      <CampaignCard row={row} kindLabel={kindLabel(row.kind)} selected={row.id === detail?.id} onOpen={() => setDetail(row)} actions={renderActions(row)} alert={retiredCta(row.ctaHref) ? RETIRED_CTA_FIX[liveSt(row)] : undefined} />
                    </ScheduleItem>
                  ))}
                </ol>
              </section>
            )}
            {group("scheduled", "排期不会发出", filtered.filter(blockedSchedule), CalendarClock)}
            {group("draft", "草稿", filtered.filter((c) => c.st === "draft"), FilePen)}
            {group("failed", "发送失败", filtered.filter((c) => c.st === "failed"), Send)}
            {group("sent", "已发送", filtered.filter((c) => c.st === "sent"), Send)}
            {group("cancelled", "已取消", filtered.filter((c) => c.st === "cancelled"), Trash2)}
          </div>}
      </Panel>

      <Panel title="每位用户最多保留几条" data-proof="i3-cap-rules"
        sub={`${CAP_TIERS.length} 档`}
        explain="按优先级分别算：每位用户每种优先级只留最新的几条，超出的删掉，未读的也删；清理在发送通知、执行调整或用户读通知时进行。调整要提交审批，批准执行时立刻对全体用户清理一次；调高不会恢复已删的。这是保留条数，不是发送数量。">
        {CAP_TIERS.length === 0
          ? <BlockState state="empty" title="没有读到保留规则" />
          : <div className="i3-caps">
            {CAP_TIERS.map((row) => {
              const tier = row.tier as TierK;
              const cap = liveCap(tier, row.cap);
              return (
                <CapCard key={tier} tier={tier} cap={row.cap} policy={operatorCopyText(row.policy)} locked={row.locked}
                  pending={(() => { const item = pendingCaps.find((p) => p.tier === tier && p.ticketStatus === "pending"); return item ? `${item.after} 条` : undefined; })()}
                  action={!row.locked && showCapAdjust ? <Button size="sm" aria-label={`调整${TIER[tier].label}优先级保留上限`} disabledReason={capPermission || newMutationReason || (pendingCaps.some((item) => item.tier === tier) ? (pendingCaps.some((item) => item.tier === tier && item.ticketStatus === "pending") ? "这一档有申请等另一位批准，批准或驳回后才能再调。" : pendingCaps.some((item) => item.tier === tier && item.receiptKnown) ? "这一档的申请已提交，审批状态还没查到；先点「查询原操作」。" : "这一档有结果未知的申请，先点「查询原操作」。") : undefined)} onClick={() => adjustCap(tier, cap)}>调整</Button> : undefined} />
              );
            })}
          </div>}
      </Panel>

      <Fold title="点了和左滑去哪" icon={Route} tone="role-other" summary={`App 实际规则 · 系统登记的说明 ${SWIPE_ROWS.length} 行`}
        explain="App 里点通知的按钮或左滑通知会跳到哪里。这页不跳转、不改用户的通知。">
        <div className="i3-route">
          <section aria-labelledby="i3-route-real">
            <h4 className="i3-sub-title" id="i3-route-real">App 实际怎么跳</h4>
            <p className="i3-route-lead">设了「点了去哪」：点按钮去那里，左滑也去（系统通知左滑不跳）。没设：点了只标已读，左滑按下表。</p>
            <Table label="没设跳转时左滑去哪" className="i3-route-table">
              <thead><tr><Th>通知类型</Th><Th>没设「点了去哪」时左滑去</Th></tr></thead>
              <tbody>
                {Object.entries(KIND_DEFAULT_ROUTE).map(([kind, href]) => (
                  <Tr key={kind}><Td>{kindLabel(kind, "未知")}</Td><Td grow>{ctaLabelOf(href)}</Td></Tr>
                ))}
                <Tr><Td>{kindLabel("staking", "未知")}</Td><Td grow><span className="i3-weak">不跳转（质押页已下线）</span></Td></Tr>
                <Tr><Td>{kindLabel("system", "未知")}</Td><Td grow><span className="i3-weak">不跳转（系统通知）</span></Td></Tr>
              </tbody>
            </Table>
          </section>
          <section aria-labelledby="i3-route-catalog">
            <h4 className="i3-sub-title" id="i3-route-catalog">系统登记的说明<Explain label="系统登记的说明是什么" content="系统登记各通知类型的默认左滑去向。设了按钮去向时，按上面的实际规则跳转。" /></h4>
            <Table label="系统登记的左滑说明" className="i3-route-table">
              <thead><tr><Th>通知类型</Th><Th>写的跳转</Th><Th>说明</Th></tr></thead>
              <tbody>
                {SWIPE_ROWS.map((r) => {
                  const route = r.to.trim();
                  const destination = ctaLabelOf(route);
                  return (
                    <Tr key={r.kind}>
                      <Td>{DELIVERY_CATALOG?.kinds.find((option) => option.value === r.kind)?.label ?? "未知"}</Td>
                      <Td>{!route || route === "-" || route.startsWith("—") ? <span className="i3-weak">不跳转</span>
                        : <span data-mono="">{destination === route ? "待核对" : destination.replace(/\bGenesis\b/g, "创世节点")}</span>}</Td>
                      <Td grow>{operatorCopyText(r.note).replace(/\s*-\s*system kind\s*/i, "：系统通知").replace(/\s*->\s*/g, " → ")}</Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </section>
        </div>
      </Fold>

      <PaginationExemptionList
        items={[
          {
            label: "通知活动",
            kind: "reference-catalog",
            maxRows: GROUP_PREVIEW,
            reason: "后端一次返回全部活动、不分页；全部视图每个状态组先显示 6 条，其余点「显示全部」按状态筛出",
          },
          {
            label: "系统登记的左滑说明",
            maxRows: 5,
            reason: "系统固定的五行说明",
          },
        ]}
      />

      </>}

      {/* ===== 新建 / 编辑：左边填，右边是 App 里的样子 ===== */}
      {newOpen && (canWriteI3 || !!drawerPendingKey) && (
        <CampaignFormDrawer
          editing={editing}
          form={form}
          setForm={setForm}
          lang={formLang}
          requiredLanguages={requiredLanguages}
          setLang={setFormLang}
          submitting={submitting}
          frozen={!!drawerPendingKey}
          blocked={draftSaveBlocked}
          saveError={draftSaveError}
          estimating={estimating}
          estimatedAudience={estimatedAudience}
          estimatedAt={estimatedAt}
          audienceCatalog={drawerOriginal?.formSnapshot?.audienceCatalog ?? AUDIENCE_CATALOG}
          deliveryCatalog={drawerOriginal?.formSnapshot?.deliveryCatalog ?? DELIVERY_CATALOG}
          tierOptions={TIER_OPTS}
          kindLabel={drawerOriginal?.formSnapshot ? (kind) => drawerOriginal.formSnapshot!.deliveryCatalog.kinds.find((option) => option.value === kind)?.label ?? kind : kindLabel}
          onSubmit={submitNew}
          onClose={() => {
            if (submitting) return;
            if (!drawerPendingKey && JSON.stringify(form) !== JSON.stringify(formBase)) { setLeaving(true); return; }
            setNewOpen(false); setEditing(null);
          }}
        />
      )}
      <LeaveDialog guard={{ asking: leaving, stay: () => setLeaving(false), startSave: () => { setLeaving(false); return () => {}; },
        discard: () => { setLeaving(false); setNewOpen(false); setEditing(null); } }}
        saveLabel="保存草稿" saveBlocked={draftSaveBlocked} onSave={() => void submitNew()} />

      {/* ===== 排期 ===== */}
      {scheduleRow && (canSendCampaign(scheduleRow) || !!schedulePendingKey) && (
        <Modal title="排期发送" icon={CalendarClock}
          sub={<><StatusTag tone={retiredCta(scheduleRow.ctaHref) ? "warn" : "progress"} filled>{retiredCta(scheduleRow.ctaHref) ? RETIRED_SCHEDULE_STATUS : "到点自动发送"}</StatusTag></>}
          busy={submitting} dirty={!!(scheduledAt || scheduleReason || scheduleVerified)}
          onClose={() => { if (!submitting) setScheduleRow(null); }}
          footer={<>
            <Button disabled={submitting} onClick={() => setScheduleRow(null)}>取消</Button>
            <Button variant="primary" loading={submitting}
              disabledReason={schedulePendingKey ? scheduleRetryReason : lockReason(scheduleRow.id) || (!scheduledAt ? "还没选发送时间" : !scheduleVerified ? "还没勾选已核对" : scheduleReason.trim().length < 8 ? "操作理由至少 8 字" : scheduleReason.trim().length > 200 ? "操作理由最多 200 字" : undefined)}
              onClick={() => void submitSchedule()}>{schedulePendingKey ? "按原操作重试" : "确认排期"}</Button>
          </>}>
          <Facts>
            <Fact k="预计" lead unit="人">{quantityText(scheduleRow.reach)}</Fact>
            <Fact k="通知">{scheduleRow.name}</Fact>
            <Fact k="发给谁">{scheduleRow.audience}</Fact>
            {retiredCta(scheduleRow.ctaHref) && <Fact k="点了去哪" tone="warn">{`${retiredCta(scheduleRow.ctaHref)}（已停用）`}</Fact>}
            <Fact k="优先级" tone={scheduleRow.tier === "critical" ? "danger" : undefined}>{`${I3_TIER_STATE[scheduleRow.tier][0]}${scheduleRow.tier === "critical" ? "（不看用户的通知设置）" : ""}`}</Fact>
            <Fact k="能否撤销" tone="warn">发出前可以取消，取消后不能再排期；发出后撤不回</Fact>
          </Facts>
          {scheduleRow.reach.trim() === "0" && <Notice tone="warn">保存时估算是 0 人。排期时会重新估算，还是 0 人就排不上。</Notice>}
          <Field label={`发送时间（${businessZone().label}）`} required help="要晚于现在。到点后自动发出，排队多时会晚；按那时符合条件的用户发送。">
            {(control) => <Input {...control} disabled={!!schedulePendingKey} type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />}
          </Field>
          <Check label="我已核对中文、越南语、英语的标题和正文，以及发给谁" checked={scheduleVerified} disabled={!!schedulePendingKey} onChange={(e) => setScheduleVerified(e.target.checked)} />
          <Field label="操作理由" required hint="至少 8 字">
            {(control) => <Textarea {...control} disabled={!!schedulePendingKey} rows={3} maxLength={200} value={scheduleReason} count={`${scheduleReason.trim().length}/200`} placeholder="例如：11 月活动开始当天上午提醒" onChange={(e) => setScheduleReason(e.target.value)} />}
          </Field>
        </Modal>
      )}

      {/* ===== 详情：列表那一行的快照 ===== */}
      <Drawer open={!!detailRow} onClose={() => setDetail(null)} title="通知活动详情" sub={detailRow?.name} icon={Bell} tone="role-3"
        explain="内容来自打开页面或刷新时读到的列表，不是另读一次。"
        footer={shownDetail && !errorText && canWriteI3 ? <Decision others={renderActions(shownDetail, "md")} /> : undefined}>
        {detailRow && (() => {
          const c = detailRow;
          const lang = splitBody(detailLang === "zh" ? c.bodyZh : detailLang === "vi" ? c.bodyVi : c.bodyEn);
          const enMissing = !splitBody(c.bodyEn).title.trim() && !splitBody(c.bodyEn).body.trim();
          const budget = liveBudget(c.id);
          const fallbackRoute = KIND_DEFAULT_ROUTE[c.kind];
          return <>
            <div className="rd-toolbar i3-detail-read">
              <span>{readStamp || "—"}</span>
              <Button variant="ghost" size="sm" loading={contentLoading} icon={<RefreshCw size={14} aria-hidden />} onClick={() => void actions.reloadIContent("page")}>刷新</Button>
            </div>
            {!shownDetail && <Notice tone="warn">刷新后的列表里没有这条了，可能已被删除。下面是之前读到的内容。</Notice>}
            {retiredCta(c.ctaHref) && RETIRED_CTA_FIX[liveSt(c)] && <Notice tone="warn">{`${RETIRED_CTA_FIX[liveSt(c)]}。`}</Notice>}
            <Facts>
              <Fact k={reachLabel(c)} lead unit={campaignQuantity(c, "reach") === "—" ? undefined : "人"}>{campaignQuantity(c, "reach")}</Fact>
              <Fact k="状态"><CampaignStatusTag st={liveSt(c)} /></Fact>
              <Fact k="发送">{c.st === "scheduled" || c.st === "sent" && c.deliveryFacts?.complete ? `${whenText(c)}（${businessZone().label}）` : whenText(c)}</Fact>
              <Fact k="发给谁">{c.audience}</Fact>
              <Fact k="优先级"><StatusTag tone={TIER[c.tier].tone} icon={TIER[c.tier].icon}>{TIER[c.tier].label}</StatusTag></Fact>
              <Fact k="类型">{kindLabel(c.kind, "未知")}</Fact>
            </Facts>
            <section className="i3-detail-block" aria-label="通知内容">
              <div className="i3-detail-head">
                <h3 className="i3-sub-title">App 里的样子</h3>
                <LocaleTabs label="查看语言" value={detailLang} onChange={setDetailLang} items={[
                  { value: "zh", label: "中文" },
                  { value: "vi", label: "越南语" },
                  { value: "en", label: "英语", missing: enMissing },
                ]} />
              </div>
              <NotificationPreview lang={detailLang} title={lang.title} body={lang.body} ctaLabel={c.ctaHref && (retiredWalletCta(c.ctaHref) || !retiredCta(c.ctaHref)) ? (c.ctaLabel || ctaLabelOf(c.ctaHref)) : ""} tier={c.tier} kindLabel={kindLabel(c.kind)}
                missing={detailLang === "en" && enMissing} fallback="英语没填：英语用户收到系统默认的英文；其他语言有译文用译文，没有也用默认英文。" />
            </section>
            <Facts>
              <Fact k="送达 / 已读">{c.st === "sent" ? `${campaignQuantity(c, "sent")} / ${campaignQuantity(c, "read")}` : "—"}</Fact>
              {deliveryGap(c) && <Fact k="原因">{deliveryGap(c)}</Fact>}
              {deliveryGap(c) && c.deliveryFacts?.sentCount != null && <Fact k="已核对到的">{`送达 ${c.deliveryFacts.sentCount.toLocaleString("en-US")} 人 · ${sentWindow(c.deliveryFacts.firstSentAt, c.deliveryFacts.lastSentAt, c.deliveryFacts.sentCount)}（${businessZone().label}）`}</Fact>}
              {deliveryGap(c) && /^\d+$/.test(c.sent.trim()) && <Fact k="活动记录写的">{`${Number(c.sent.trim()).toLocaleString("en-US")} 人，不是实际送达数`}</Fact>}
              {retiredWalletCta(c.ctaHref)
                ? <Fact k="点了去哪" tone="warn">{RETIRED_WALLET_LABEL}</Fact>
                : retiredCta(c.ctaHref) && RETIRED_CTA_FIX[liveSt(c)]
                ? <Fact k="点了去哪" tone="warn">{`${retiredCta(c.ctaHref)}（已停用）`}</Fact>
                : retiredCta(c.ctaHref)
                ? <Fact k="点了去哪" tone="warn">{`${retiredCta(c.ctaHref)}：${RETIRED_CTA_NOTE}`}<Explain label="已下线的去向" content="App 里不再显示这个按钮，点通知只标已读。原来存的去向照原样留在这条活动里。" /></Fact>
                : <Fact k="点了去哪">{c.ctaHref ? ctaLabelOf(c.ctaHref) : "无（点了只标已读）"}</Fact>}
              <Fact k="左滑">{c.kind === "system" ? "不跳转（系统通知）" : retiredWalletCta(c.ctaHref) ? RETIRED_WALLET_LABEL : retiredCta(c.ctaHref) ? "不跳转（设的页面已下线）" : c.ctaHref ? `去「${ctaLabelOf(c.ctaHref)}」` : fallbackRoute ? `去「${ctaLabelOf(fallbackRoute)}」（按类型默认）` : c.kind === "staking" ? "不跳转（质押页已下线）" : "不跳转"}</Fact>
              <Fact k="预算">{budget === undefined || budget === "null" ? "—" : `${amountDisplay(budget)} USD（只记录，不扣款、不发奖）`}</Fact>
            </Facts>
            {c.tier === "critical" && <Notice tone="neutral">紧急通知不看用户的通知设置，也不按保留上限清理。</Notice>}
            <Fold title="技术信息" tone="role-other" inset summary="编号、版本和原始设置">
              <Facts>
                <Fact k="编号"><span data-mono="">{c.id}</span></Fact>
                <Fact k="版本">{String(c.revision)}</Fact>
                <Fact k="后端的发送文字">{c.schedule || "—"}</Fact>
                <Fact k="旧的跳转设置">{c.swipeTo && c.swipeTo !== "-" ? c.swipeTo : "—（不代表实际跳转）"}</Fact>
              </Facts>
            </Fold>
          </>;
        })()}
      </Drawer>
    </div>
  );
}

const STATUS_TEXT: Record<CampaignRow["st"], string> = { draft: "草稿", scheduled: "已排期", sending: "发送中", sent: "已发送", failed: "发送失败", cancelled: "已取消" };

function iconOf(Icon: typeof Bell) {
  return <Icon size={16} aria-hidden className="i3-group-icon" />;
}

function StatusChange({ from, to }: { from: string; to: string }) {
  return <span className="i3-change">{from}<span aria-hidden> → </span><b>{to}</b></span>;
}

/** 调整保留上限：改了会怎样，随输入变。 */
function capPreview(tier: TierK, now: string, value: string): ReactNode {
  const next = Number(value);
  const current = Number(now);
  if (!value || !Number.isInteger(next) || !Number.isFinite(current)) return undefined;
  const name = `${TIER[tier].label}优先级`;
  if (next < current) return `调低到 ${next} 条：每位用户的${name}通知（收益通知另算）只留最新 ${next} 条，多出的在批准执行时删除。`;
  if (next > current) return `调高到 ${next} 条：每位用户的${name}通知（收益通知另算）以后最多留 ${next} 条，已经删掉的不会恢复。`;
  return "和现在一样，提交会被拒绝。";
}

type FormProps = {
  editing: CampaignRow | null;
  form: NewForm;
  setForm: (next: NewForm) => void;
  lang: Lang;
  requiredLanguages: readonly OperatingLanguageCode[];
  setLang: (next: Lang) => void;
  submitting: boolean;
  frozen: boolean;
  blocked?: string;
  saveError?: string;
  estimating: boolean;
  estimatedAudience: number | null;
  estimatedAt: number | null;
  audienceCatalog: NonNullable<ICtx["content"]["campaigns"]>["audienceCatalog"] | undefined;
  deliveryCatalog: NonNullable<ICtx["content"]["campaigns"]>["deliveryCatalog"] | undefined;
  tierOptions: TierK[];
  kindLabel: (kind: string) => string;
  onSubmit: () => void;
  onClose: () => void;
};

const CTA_LABELS_EN: Readonly<Partial<Record<string, string>>> = {
  [I3_WALLET_CTA]: "Wallet",
  "/pages/team/team": "Team",
  "/pages/market/market": "Market",
  "/pages/genesis/marketplace": "Genesis",
};
const TITLE_KEY: Record<Lang, "titleZh" | "titleVi" | "titleEn"> = { zh: "titleZh", vi: "titleVi", en: "titleEn" };
const BODY_KEY: Record<Lang, "bodyZh" | "bodyVi" | "bodyEn"> = { zh: "bodyZh", vi: "bodyVi", en: "bodyEn" };
const campaignCopyMissing = (copy: LocalizedTitleBody, lang: Lang) =>
  [!copy[TITLE_KEY[lang]].trim() && `${LANG_NAME[lang]}标题`, !copy[BODY_KEY[lang]].trim() && `${LANG_NAME[lang]}正文`].filter(Boolean);

const I3_TICKET = { pending: "待审批", approved: "已批准", rejected: "已驳回", withdrawn: "已撤回", expired: "已过期" };
const I3_ACTION: Record<I3Command["action"], string> = { create: "新建通知", draft: "编辑通知草稿", schedule: "排期发送", "send-now": "立即发送通知", cancel: "取消排期", delete: "删除通知草稿" };
const SAVE_TITLE_MAX = 160;
const SAVE_BODY_MAX = 4000;
/** 只给提示用：去掉末尾的 0 后小数超过两位。提交时的检查在 i-client 里，不靠它。 */
const budgetPlacesOver = (value: string) => /^\s*-?\d*\.\d*[1-9]\d*\s*$/.test(value) && (value.trim().split(".")[1] ?? "").replace(/0+$/, "").length > 2;

/** 新建、编辑的宽抽屉：左边填，右边是通知列表里和点开后的样子。提交沿用页面的 submitNew。 */
function CampaignFormDrawer({ editing, form, setForm, lang, setLang, requiredLanguages, submitting, frozen, blocked, saveError, estimating, estimatedAudience, estimatedAt, audienceCatalog, deliveryCatalog, tierOptions, kindLabel, onSubmit, onClose }: FormProps) {
  const set = (key: keyof NewForm, value: string) => { if (!frozen) setForm({ ...form, [key]: value }); };
  const setKind = (kind: string) => {
    if (frozen) return;
    const defaultWallet = !editing && !form.ctaHref && kind === "commission"
      && deliveryCatalog?.ctaRoutes.some((option) => option.value === I3_WALLET_CTA);
    setForm({ ...form, kind, ctaHref: defaultWallet ? I3_WALLET_CTA : form.ctaHref });
  };
  const title = form[TITLE_KEY[lang]];
  const body = form[BODY_KEY[lang]];
  const titleLen = chars(title.trim()).length;
  const bodyLen = chars(body.trim()).length;
  const required = requiredLanguages.includes(lang);
  const copy = mapContentTitleBody(form, requiredLanguages, "submit");
  const missing = [
    !form.name.trim() && "名称",
    ...OPERATING_LANGUAGE_CODES.flatMap(locale => campaignCopyMissing(copy, locale)),
  ].filter(Boolean) as string[];
  const langMissing = (locale: Lang) => campaignCopyMissing(copy, locale).length > 0;
  const over = OPERATING_LANGUAGE_CODES.filter(locale => chars(copy[TITLE_KEY[locale]].trim()).length > TITLE_SENT || chars(copy[BODY_KEY[locale]].trim()).length > BODY_SENT);
  const selectedCta = deliveryCatalog?.ctaRoutes.find((option) => option.value === form.ctaHref);
  const copied = lang !== "en" && required && isEnglishCopy({ title: form.titleEn, body: form.bodyEn }, { title, body });
  // 字数按字算（表情算 1 个）；保存上限 160 另按长度算，表情多的标题会先碰到它。
  const lengthHelp = (len: number, sent: number, raw: string, saveMax: number) => len > sent
    ? `${len}/${sent} 字：多了 ${len - sent} 字，不能保存、排期或发送`
    : raw.length > saveMax ? `${len}/${sent} 字：表情等特殊字符太多，超过保存上限，不能保存` : undefined;

  return (
    <Drawer open wide data-i3-form="" busy={submitting} onClose={onClose} title={editing ? "编辑通知草稿" : "新建通知"} sub={editing ? editing.name : "保存为草稿，不会发给任何人"} icon={FilePen} tone="role-3"
      explain="左边填，右边看 App 里的样子。保存后是草稿；之后在卡片上点「排期」或「立即发送」才会发出。"
      footer={<Decision note={missing.length ? `还缺：${missing.join("、")}` : over.length ? `${over.map((l) => LANG_NAME[l]).join("、")}的内容超长，删减后才能保存` : undefined}
        primary={<Button variant="primary" loading={submitting} disabledReason={blocked} onClick={onSubmit}>{frozen ? "按原操作重试" : "保存草稿"}</Button>}
        others={<Button disabled={submitting} onClick={onClose}>取消</Button>} />}>
      <div className="rd-split i3-form-split" data-detail="" data-preview="">
        <div className="i3-form">
          {frozen && <Notice tone="warn" title={frozenTitle(blocked, "结果未知")}>原请求已锁定，不能再改。{frozenNextStep(blocked, "先在页面上方查询原操作")}</Notice>}
          {saveError && <Notice tone="danger" title="草稿没有保存">{saveError}</Notice>}
          <section className="i3-form-section" aria-labelledby="i3-f-base">
            <h3 id="i3-f-base" className="i3-sub-title">基本信息</h3>
            <Field label="名称" required help="只给后台看，最多 160 字。">
              {(control) => <Input {...control} disabled={frozen} value={form.name} placeholder="如：11 月费率说明" onChange={(e) => set("name", e.target.value)} />}
            </Field>
            <Field label="优先级" required help={form.tier === "critical" ? "紧急：不看用户的通知设置，不按保留上限清理；排期和发送要有紧急通知发送权限。" : "决定按哪一档保留上限清理，见页面下方。"}>
              <Segments label="优先级" value={form.tier} onChange={(next) => set("tier", next)} items={tierOptions.map((t) => ({ value: t, label: TIER[t].label, disabled: frozen }))} />
            </Field>
            <div className="rd-form-grid" data-cols="2" data-dense="">
              <Field label="通知类型" required help="用户能按类型关掉，紧急除外。">
                {(control) => <Select {...control} aria-label="通知类型" value={form.kind} disabled={frozen || !deliveryCatalog} onChange={setKind}
                  options={(deliveryCatalog?.kinds ?? []).map((option) => ({ value: option.value, label: option.label }))} />}
              </Field>
              <Field label="点了去哪" error={retiredCta(form.ctaHref) ? "已停用，换一个才能保存。" : undefined}
                help={retiredCta(form.ctaHref) ? undefined : form.ctaHref ? (form.kind === "system" ? "通知里出现按钮，点按钮去这里；系统通知左滑不跳。" : "通知里出现按钮，点按钮和左滑都去这里。") : form.kind === "system" ? "没有按钮，点了只标已读；系统通知左滑不跳。" : form.kind === "staking" ? "没有按钮，点了只标已读；质押页已下线，左滑不跳。" : `没有按钮，点了只标已读；左滑仍按类型去默认页。`}>
                {(control) => <Select {...control} aria-label="点了去哪" value={form.ctaHref} disabled={frozen || !deliveryCatalog} onChange={(next) => set("ctaHref", next)}
                  options={[...(deliveryCatalog?.ctaRoutes ?? []).map((option) => ({ value: option.value, label: option.label })),
                    ...(retiredCta(form.ctaHref) ? [{ value: form.ctaHref, label: `${retiredCta(form.ctaHref)}（已停用）`, disabled: true }] : [])]} />}
              </Field>
            </div>
          </section>

          <section className="i3-form-section" aria-labelledby="i3-f-text">
            <div className="i3-form-head">
              <h3 id="i3-f-text" className="i3-sub-title">通知内容<Explain label="字数怎么算" content={<><p>标题最多 128 字、正文最多 512 字，一个表情也算 1 字；超了不能保存、排期或发送。</p><p>标题另有保存上限 160，表情等特殊字符按 2 个算，表情很多时可能没到 128 字就超了。</p></>} /></h3>
              <LocaleTabs label="内容语言" value={lang} onChange={setLang} items={[
                { value: "zh", label: "中文", missing: langMissing("zh") },
                { value: "vi", label: "越南语", missing: langMissing("vi") },
                { value: "en", label: "英语", missing: langMissing("en") },
              ]} />
            </div>
            <Field label={`${LANG_NAME[lang]}标题`} required={required} help={lengthHelp(titleLen, TITLE_SENT, title.trim(), SAVE_TITLE_MAX) ? undefined : `${titleLen}/${TITLE_SENT} 字`} error={lengthHelp(titleLen, TITLE_SENT, title.trim(), SAVE_TITLE_MAX)}>
              {(control) => <Input {...control} disabled={frozen} value={title} placeholder={lang === "vi" ? "Dòng đầu tiên" : lang === "en" ? "First line in the list" : "通知列表里的第一行"} onChange={(e) => set(TITLE_KEY[lang], e.target.value)} />}
            </Field>
            <Field label={`${LANG_NAME[lang]}正文`} required={required} help={lengthHelp(bodyLen, BODY_SENT, body.trim(), SAVE_BODY_MAX) ? undefined : copied ? englishCopyHint(lang) : !required ? "没带 * 的中文、越南语选填：标题和正文都不填时 App 显示英文；填了其中一项，另一项也要填。" : "{name} 这类占位符三种语言要一致。"} error={lengthHelp(bodyLen, BODY_SENT, body.trim(), SAVE_BODY_MAX)}>
              {(control) => <Textarea {...control} disabled={frozen} rows={6} value={body} count={`${bodyLen}/${BODY_SENT}`} placeholder={lang === "vi" ? "Nội dung thông báo" : lang === "en" ? "Notification body" : "点开后看到的正文"} onChange={(e) => set(BODY_KEY[lang], e.target.value)} />}
            </Field>
          </section>

          <section className="i3-form-section" aria-labelledby="i3-f-who">
            <h3 id="i3-f-who" className="i3-sub-title">发给谁<Explain label="受众怎么算" content={<>
              <p>条件要同时满足。P 阶段比的是全平台现在所处的阶段，不是每个用户自己的；现在的阶段不在范围内时估算为 0。</p>
              <p>注册天数是严格大于 N 天。</p>
              <p>到点发送时按那时的用户重新算，以后注册的用户不补发。</p>
            </>} /></h3>
            <div className="rd-form-grid" data-cols="2" data-dense="">
              <Field label="P 阶段从" required>
                {(control) => <Select {...control} aria-label="P 阶段从" value={form.phaseMin} disabled={frozen || !audienceCatalog} onChange={(next) => set("phaseMin", next)}
                  options={(audienceCatalog?.phases ?? []).map((item) => ({ value: item.value, label: item.label }))} />}
              </Field>
              <Field label="到" required>
                {(control) => <Select {...control} aria-label="P 阶段到" value={form.phaseMax} disabled={frozen || !audienceCatalog} onChange={(next) => set("phaseMax", next)}
                  options={(audienceCatalog?.phases ?? []).map((item) => ({ value: item.value, label: item.label }))} />}
              </Field>
              <Field label="语言" required>
                {(control) => <Select {...control} aria-label="语言" value={form.language} disabled={frozen || !audienceCatalog} onChange={(next) => set("language", next)}
                  options={(audienceCatalog?.languages ?? []).map((item) => ({ value: item.value, label: item.label }))} />}
              </Field>
              <Field label="注册超过" required help="0–36500 的整数，严格大于">
                {(control) => <NumberInput {...control} disabled={frozen} unit="天" min={0} step={1} value={form.registrationDaysMin} onChange={(e) => set("registrationDaysMin", e.target.value)} />}
              </Field>
            </div>
            <div className="i3-estimate" role="status" aria-live="polite">
              <span className="i3-estimate-label">预计</span>
              {frozen && estimatedAudience === null
                ? <span className="i3-estimate-num" data-words="">—</span>
                : estimating
                ? <span className="i3-estimate-num" data-words="">估算中…</span>
                : estimatedAudience === null
                  ? <span className="i3-estimate-num" data-words="">暂时估不出</span>
                  : <><span className="i3-estimate-num">{estimatedAudience.toLocaleString("en-US")}</span><span className="i3-estimate-unit">人</span></>}
              <span className="i3-estimate-note">
                {frozen && estimatedAudience === null ? "原记录没存提交时的估算" : estimatedAudience === null && !estimating ? "估算请求失败，改一下条件会重新估" : `${estimatedAt ? `${businessClock(estimatedAt)} 估算（${businessZone().label}）` : ""}，发出时可能更少`}
                <Explain label="估算和实际差多少" content={<>
                  <p>按估算那一刻的平台阶段和活跃用户数算，不看用户的通知设置。</p>
                  <p>发出时去掉关了这类通知的用户（紧急通知不去），所以实际送达可能更少，甚至是 0。</p>
                </>} />
              </span>
            </div>
          </section>

          <section className="i3-form-section" aria-labelledby="i3-f-budget">
            <h3 id="i3-f-budget" className="i3-sub-title">预算记录</h3>
            <Field label="预算" hint="选填" help={budgetPlacesOver(form.budget) ? undefined : "只记录，不扣款、不发奖；不填就不记。最多两位小数。"} error={budgetPlacesOver(form.budget) ? "最多两位小数，多了不能保存" : undefined}>
              {(control) => <NumberInput {...control} disabled={frozen} unit="USD" value={form.budget} onChange={(e) => set("budget", e.target.value)} />}
            </Field>
          </section>
        </div>

        <aside className="i3-form-preview" aria-label="App 里的样子">
          <div className="i3-detail-head">
            <h3 className="i3-sub-title">App 里的样子</h3>
            <span className="i3-weak">{LANG_NAME[lang]}</span>
          </div>
          <NotificationPreview lang={lang} title={copy[TITLE_KEY[lang]].trim()} body={copy[BODY_KEY[lang]].trim()} ctaLabel={selectedCta?.value ? CTA_LABELS_EN[selectedCta.value] ?? "" : ""} tier={form.tier} kindLabel={kindLabel(form.kind)}
            missing={langMissing(lang)} />
          <p className="i3-weak">示意图，实际样式以 App 为准。</p>
        </aside>
      </div>
    </Drawer>
  );
}

"use client";

/**
 * 法律条款与风险披露（版本发布页样板，PG-47）。三个页签发布路径不同：
 * - 风险披露：草稿直接保存；发布、切换生效、地区启停、受限动作都提交审批，批准后才生效；发布只封存内容，切换生效才要求用户重新确认。
 * - 法律条款、隐私政策：填理由后立即生效（Q-08），见 i5-legal、i5-privacy。
 * 披露和条款的读取权限独立：页签按权限给，一边读不到不影响另一边。
 * 内容账号没有提交审批的权限（EX-17），审批类入口按真实权限隐藏，不留一点就 403 的按钮。
 */
import { permName } from "@/lib/admin/rbac-labels";
import { blankCopiedContentLanguage, englishCopyHint, fillBlankContentLanguage, isEnglishCopy } from "@/lib/admin/content-language-rules";
import { getRequiredContentLanguages, OPERATING_LANGUAGE_CODES, type OperatingLanguageCode } from "@/lib/admin/platform-experience-client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import { Copy, FilePen, FileText, Globe2, History, ListChecks, MapPinned, Plus, RefreshCw, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import { AdminIdentityCell, AdminIdentityInline, adminIdentityFullText, BlockState, Button, Cell, Change, Conclusion, ConfigList, ConfigRow, Decision, Drawer, Explain, Fact, Facts, Field, Fold, IconButton, Input, InlineMeter, InlineRetry, IrreversibleTag, JudgmentPoints, ListBand, ListTime, LocaleTabs, Modal, MoreMenu, Notice, PageHeader, PageTabs, Panel, RecordList, Select, StatusTag, Steps, Table, TableMessage, Td, Textarea, Th, Tr, type JudgmentRow, type StateTone, useTabIds } from "@/app/components/rd";
import { fetchA2Operations, type A2OperationRow } from "@/lib/admin/a2-client";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { businessClock, businessDay, businessStamp, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { disclosurePublicationIssue, hasStoredDisclosureEnglish } from "@/lib/admin/disclosure-publication-diagnostic";
import { findHighOp } from "@/lib/admin/high-ops-registry";
import type { DisclosureChapterView, DisclosureJurisdictionOption, DisclosureJurisdictionView, DisclosureVersionItemView } from "@/lib/admin/i-client";
import { fetchLegalTermsAdmin } from "@/lib/admin/legal-terms-client";
import { fetchPrivacyPolicyAdmin } from "@/lib/admin/published-content-client";
import type { ProposeSpec } from "@/lib/admin/propose-or-execute";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { useReach } from "@/lib/nav/use-reach";
import type { BusinessFormSpec } from "../design-kit";
import { LegalTab } from "./i5-legal";
import { PrivacyTab } from "./i5-privacy";
import { LeaveDialog, MergeNotice, mergeEdits, useI5Writes, useLeaveGuard, withConflict, WRITE_LOCKED, type EditorSwitch, type I5Writes, type MergeReport } from "./i5-writes";
import type { ICtx } from "./types";

type TabKey = "disclosure" | "legal" | "privacy";
/** 每个页签自己读数据，页头写当前页签的读取时间和刷新（PG-13）。failed 时区块里已有重试，页头不再放一个。 */
export type TabHead = { readAt: string; busy: boolean; disabled?: boolean; refresh: () => void };
type Lang = "zh" | "vi" | "en";
type Editor = {
  mode: "create" | "edit";
  editing?: DisclosureVersionItemView;
  version: string;
  jurisdiction: string;
  languageScope: string;
  /** 新建时底稿的语言范围超出中、越、英：表单改用三语，这里记原范围，控件下写一句（决定 32）。 */
  narrowedFrom?: string;
  effectiveDate: string;
  zh: string;
  vi: string;
  en: string;
  chapters: Pick<DisclosureChapterView, "no" | "zh" | "vi" | "en" | "zhBody" | "viBody" | "enBody">[];
  /** 「读取最新」后的最新内容，编辑器把没改过的字段换成它（OP-97）。 */
  rebase?: Editor;
};

function disclosureLanguageGroup(editor: Editor, language: Lang) {
  return {
    text: editor[language],
    titles: editor.chapters.map(chapter => chapter[language]),
    bodies: editor.chapters.map(chapter => chapter[`${language}Body`]),
  };
}

function mapDisclosureLanguages(editor: Editor, required: readonly OperatingLanguageCode[], mode: "edit" | "submit"): Editor {
  const map = mode === "edit" ? blankCopiedContentLanguage : fillBlankContentLanguage;
  const en = disclosureLanguageGroup(editor, "en");
  const zh = map(required, "zh", en, disclosureLanguageGroup(editor, "zh"));
  const vi = map(required, "vi", en, disclosureLanguageGroup(editor, "vi"));
  return {
    ...editor, zh: zh.text, vi: vi.text,
    chapters: editor.chapters.map((chapter, index) => ({
      ...chapter, zh: zh.titles[index], zhBody: zh.bodies[index], vi: vi.titles[index], viBody: vi.bodies[index],
    })),
  };
}

function disclosureLanguageMissing(editor: Editor, language: Lang) {
  return !editor[language].trim() || editor.chapters.some(chapter => !chapter[language].trim() || !chapter[`${language}Body`].trim());
}

const TAB_LABEL: Record<TabKey, string> = { disclosure: "风险披露", legal: "法律条款", privacy: "隐私政策" };
const READING = "正在加载最新数据，读完再操作";
const STALE = "数据没有读到最新，刷新后再操作";
const IN_APPROVAL = "这一项有审批中的操作，批准或驳回后再提交";
const APPROVER = "另一位超级管理员（需有审批批准权限）";
const LANGUAGE_NAME: Record<string, string> = { zh: "中文", vi: "越南语", en: "英语", id: "印尼语", ms: "马来语", fil: "菲律宾语", ru: "俄语", kk: "哈萨克语", uz: "乌兹别克语" };
const DEFAULT_LANGUAGE_SCOPES = ["zh+vi+en"];
const ENGLISH_REQUIRED = "英语必填：App 另外六种语言（印尼、马来、菲律宾、俄、哈萨克、乌兹别克语）的用户都看英语。";
const EDITABLE_LANGUAGES = ["zh", "vi", "en"];
/** 这里只有中、越、英三种语言的输入框，范围超过这三种的选了也填不了（M14）。 */
const scopeTooWide = (scope: string) => scope.split("+").some((code) => !EDITABLE_LANGUAGES.includes(code));
const SCOPE_TOO_WIDE = "这里只能写中文、越南语和英语。";
const LEGAL_LOCALE: Record<string, string> = { en: "英文", zh: "中文", vi: "越南语" };
const LEGAL_STATUS: Record<string, string> = { DRAFT: "草稿", PUBLISHED: "生效中", SUPERSEDED: "历史版本", REVOKED: "已撤回" };
const PRIVACY_STATUS: Record<string, string> = { DRAFT: "草稿", PUBLISHED: "已发布", UNPUBLISHED: "已撤下公开版本" };
/** 审批单的 action 是操作记录的原文，页面上写人话。 */
const queueTitle = (action: string) => action.replace("披露适用地区版本矩阵", "生效版本设置").replace("披露适用地区", "适用范围");
const STATUS_TEXT: Record<string, string> = { published: "已发布", draft: "草稿", archived: "已归档", superseded: "已取代", pending: "待处理", active: "已启用", disabled: "已停用", pending_review: "待发布复核" };
const statusZh = (status?: string) => STATUS_TEXT[(status ?? "").toLowerCase()] ?? "未知状态";
/** 「状态」列和字段里的写法：前面已有「状态」二字，读不出的只写「未知」（05 TX-40）。statusZh 还写进审批单的改前原文，那里不改。 */
const statusCell = (status?: string) => STATUS_TEXT[(status ?? "").toLowerCase()] ?? "未知";
const languageText = (scope?: string, format: "compact" | "full" = "compact") => {
  const names = (scope ?? "").split("+").filter(Boolean).map((code) => LANGUAGE_NAME[code] ?? code);
  if (!names.length) return "—";
  return format === "compact" && names.length > 3 ? `${names.slice(0, 3).join(" / ")} 等 ${names.length} 种语言` : names.join(" / ");
};
const count = (value: number) => value.toLocaleString("en-US");
const ackText = (value: number) => `${value.toFixed(1)}%`;
/** 少于 5 人不显示人数和比例（ST-44）。 */
const SMALL_SAMPLE = "样本过小";
const isSmall = (value: number) => value > 0 && value < 5;
const people = (value: number) => isSmall(value) ? SMALL_SAMPLE : `${count(value)} 人`;
/** 列表时间按业务时区（TX-26）；只有日期的（2026-11-04、11-04）不换算。 */
const timeText = (value?: string) => !value ? "—" : /^\d{4}-\d{2}-\d{2}[T ]\d/.test(value) ? formatBusinessTimeCompact(value, value) : value;
/** 列表里的时间（ST-76）：带时刻的用列表短格式；只有日期或旧文字的照原样写，不补时刻。 */
const listTime = (value?: string) => !value ? "—" : /^\d{4}-\d{2}-\d{2}[T ]\d/.test(value) ? <ListTime value={value} /> : value;
const pendingAckOf = (j: DisclosureJurisdictionView) => j.pendingAck ?? Math.max(0, Math.round(j.affected * (100 - j.ackProgress) / 100));
const ackedOf = (j: DisclosureJurisdictionView) => j.acked ?? Math.max(0, j.affected - pendingAckOf(j));
const operatorText = (value?: string) => !value ? "—" : value.startsWith("migration:") ? "系统迁移" : value;
const versionKey = (row: Pick<DisclosureVersionItemView, "jurisdiction" | "version">) => `${row.jurisdiction}\u0000${row.version}`;

function compareVersionsDesc(left: string, right: string): number {
  const leftParts = left.replace(/^v/i, "").split(".").map(Number);
  const rightParts = right.replace(/^v/i, "").split(".").map(Number);
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const delta = (rightParts[index] ?? 0) - (leftParts[index] ?? 0);
    if (delta !== 0) return delta;
  }
  return right.localeCompare(left);
}

function readTab(allowed: readonly TabKey[]): TabKey {
  const wanted = new URLSearchParams(window.location.search).get("tab");
  return allowed.find((item) => item === wanted) ?? allowed[0];
}

/** 页面入口：页签、待确认条和三个页签的权限。 */
export function I5Disclosures({ ctx, errorText, onConfirmBlock }: { ctx: ICtx; errorText: string | null; onConfirmBlock: (reason?: string) => void }) {
  const session = useAdminAuth((state) => state.session);
  const isSuperadmin = session?.role === "superadmin";
  const has = useCallback((code: string) => isSuperadmin || !!session?.authorities.includes(code), [isSuperadmin, session?.authorities]);
  const tabs = useMemo(() => [
    ...(has("content_i5_read") ? ["disclosure" as const] : []),
    ...(has("content_legal_terms_read") ? ["legal" as const, "privacy" as const] : []),
  ], [has]);
  const tabIds = useTabIds();
  const [tab, setTab] = useState<TabKey | null>(null);
  const [visited, setVisited] = useState<TabKey[]>([]);
  const [legalNonce, setLegalNonce] = useState(0);
  const [privacyNonce, setPrivacyNonce] = useState(0);
  const [queueNonce, setQueueNonce] = useState(0);
  const [legalFocus, setLegalFocus] = useState<{ locale: string; jurisdiction: string; nonce: number } | null>(null);
  const [heads, setHeads] = useState<Partial<Record<TabKey, TabHead>>>({});
  const reportHead = useCallback((key: TabKey, head: TabHead) => setHeads((current) => ({ ...current, [key]: head })), []);

  const choose = useCallback((next: TabKey) => {
    setTab(next);
    setVisited((current) => current.includes(next) ? current : [...current, next]);
    const url = new URL(window.location.href);
    if (next === tabs[0]) url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [tabs]);
  useEffect(() => {
    if (!tabs.length) return;
    const initial = readTab(tabs);
    setTab(initial);
    setVisited((current) => current.includes(initial) ? current : [...current, initial]);
  }, [tabs]);

  const [queueFailed, setQueueFailed] = useState(false);
  const disclosureBlock = queueFailed || errorText ? STALE : undefined;
  useEffect(() => {
    onConfirmBlock(tab === "disclosure" ? disclosureBlock : undefined);
  }, [tab, disclosureBlock, onConfirmBlock]);
  const writes = useI5Writes({
    disclosureBlock,
    actions: ctx.actions,
    toast: ctx.toast,
    has,
    onSettled: async ({ op }) => {
      if (op.kind === "legal-save" || op.kind === "legal-transition") setLegalNonce((value) => value + 1);
      else if (op.kind === "privacy") setPrivacyNonce((value) => value + 1);
      else {
        setQueueNonce((value) => value + 1);
        await ctx.actions.reloadIContent();
      }
    },
    onReadBack: async ({ op }) => {
      if (op.kind === "privacy") {
        choose("privacy");
        setPrivacyNonce((value) => value + 1);
        const document = await fetchPrivacyPolicyAdmin();
        // 去掉 default- 后和发出的版本一样、原值却不同时写原值，不然像是已经改成功。
        const shown = document.version.replace(/^default-/, "");
        const version = shown === op.document.version.replace(/^default-/, "") && document.version !== op.document.version ? document.version : shown;
        return `查到隐私政策现在${PRIVACY_STATUS[document.status] ? `是${PRIVACY_STATUS[document.status]}` : "状态未知"}，正文版本 ${version}。`;
      }
      if (op.kind !== "legal-save" && op.kind !== "legal-transition") return "这条操作查不到结果。";
      // 查证的是原操作的语言、地区和版本，不是页面现在选的范围（REV2-02）。
      const { locale, jurisdiction, version } = op.kind === "legal-save" ? op.body : op.row;
      choose("legal");
      setLegalFocus((current) => ({ locale, jurisdiction, nonce: (current?.nonce ?? 0) + 1 }));
      setLegalNonce((value) => value + 1);
      const found = (await fetchLegalTermsAdmin(locale, jurisdiction)).find((row) => row.version === version);
      return `查到 ${LEGAL_LOCALE[locale] ?? locale} · ${jurisdiction} ${version}：${found ? (LEGAL_STATUS[found.status] ? `现在是${LEGAL_STATUS[found.status]}` : "现在状态未知") : "这个范围没有这个版本"}。`;
    },
  });

  if (!tabs.length) {
    return <>
      <PageHeader pageId="I5" align="summary" title="法律条款与风险披露" summary="管风险披露、法律条款和隐私政策的版本。" />
      <BlockState state="denied" title="没有这个页面的查看权限" detail="这个账号读不了风险披露和法律条款，需要超级管理员开通。" />
    </>;
  }

  const canDraft = has("content_i5_write");
  const canPropose = has("platform_a2_write") || has("platform_a2_proposal_create");
  const legalWrite = has("content_legal_terms_write");
  const legalPublish = has("content_legal_terms_publish");
  const disclosureViewOnly = !canDraft && !(canPropose && (has("content_i5_disclosure_publish") || has("content_i5_gate_adjust")));
  const readOnly = tab === "disclosure"
    ? disclosureViewOnly ? `你只能查看；修改需要「${permName("content_i5_write")}」等权限` : undefined
    : tab && !legalWrite && !legalPublish ? `你只能查看；修改需要「${permName("content_legal_terms_write")}」等权限` : undefined;
  const permissionNote = tab === "disclosure" && !disclosureViewOnly && !canPropose
    ? "你可以写草稿和维护适用范围名称；发布、切换版本要提交审批，这个账号不能提交。" : undefined;

  return <>
    <DisclosureHeader tab={tab} head={tab ? heads[tab] : undefined} readOnly={readOnly} guideExtra={permissionNote ? <p>{permissionNote}</p> : undefined} />
    {writes.notices}
    {tabs.length > 1 && tab && <PageTabs ids={tabIds} label="法律条款与风险披露内容" value={tab} onChange={choose} items={tabs.map((value) => ({ value, label: TAB_LABEL[value] }))} />}
    {visited.includes("disclosure") && <div {...tabIds.panel("disclosure")} hidden={tab !== "disclosure"} className="rd-tab-pane"><DisclosureTab ctx={ctx} errorText={errorText} writes={writes} has={has} queueNonce={queueNonce} queueFailed={queueFailed} setQueueFailed={setQueueFailed} onHead={reportHead} /></div>}
    {visited.includes("legal") && <div {...tabIds.panel("legal")} hidden={tab !== "legal"} className="rd-tab-pane"><LegalTab ctx={ctx} writes={writes} canWrite={legalWrite} canPublish={legalPublish} nonce={legalNonce} focus={legalFocus} onHead={reportHead} /></div>}
    {visited.includes("privacy") && <div {...tabIds.panel("privacy")} hidden={tab !== "privacy"} className="rd-tab-pane"><PrivacyTab ctx={ctx} writes={writes} canWrite={legalWrite} canPublish={legalPublish} nonce={privacyNonce} onHead={reportHead} /></div>}
    {writes.releaseModal}
  </>;
}

function DisclosureHeader({ tab, head, readOnly, guideExtra }: { tab: TabKey | null; head?: TabHead; readOnly?: string; guideExtra?: ReactNode }) {
  return (
    <PageHeader pageId="I5" align="summary" title="法律条款与风险披露" summary="管风险披露、法律条款和隐私政策的版本。" readOnly={readOnly} guideExtra={guideExtra}
      meta={head && <span className="rd-toolbar">
        {head.readAt && <span>{head.readAt} 加载（{businessZone().label}）{tab === "disclosure" ? <> · 每 10 秒更新<Explain label="数据时间说明" content="打开和点「刷新」时加载；页面开着时每 10 秒自动加载一次。" /></> : <Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" />}</span>}
        <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={head.busy} disabled={head.disabled} onClick={head.refresh}>刷新</Button>
      </span>} />
  );
}

function DisclosureTab({ ctx, errorText, writes, has, queueNonce, queueFailed, setQueueFailed, onHead }: { ctx: ICtx; errorText: string | null; writes: I5Writes; has: (code: string) => boolean; queueNonce: number; queueFailed: boolean; setQueueFailed: (failed: boolean) => void; onHead: (key: TabKey, head: TabHead) => void }) {
  const { toast, openActionConfirm, actions, content, contentLoading } = ctx;
  const reach = useReach();
  const data = content.disclosures;
  const canDraft = has("content_i5_write");
  const canPropose = has("platform_a2_write") || has("platform_a2_proposal_create");
  const canPublish = has("content_i5_disclosure_publish") && canPropose;
  const canAdjustGate = has("content_i5_gate_adjust") && canPropose;
  const canQueue = has("platform_a2_read");

  const [refreshing, setRefreshing] = useState(false);
  const [readAt, setReadAt] = useState("");
  const [queue, setQueue] = useState<A2OperationRow[]>([]);
  const [queueReadAt, setQueueReadAt] = useState("");
  const [queueLoading, setQueueLoading] = useState(false);
  const [autoFailed, setAutoFailed] = useState(false);
  const queueRequest = useRef(0);
  const [jurCode, setJurCode] = useState<string | null>(null);
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [detailLang, setDetailLang] = useState<Lang>("zh");
  /** 「草稿和待审批」里一条发布审批的改动对照（BUG-473）。 */
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [requiredLanguages, setRequiredLanguages] = useState<readonly OperatingLanguageCode[]>(OPERATING_LANGUAGE_CODES);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [rebaseWanted, setRebaseWanted] = useState(false);
  const editorSwitch = useRef<EditorSwitch | null>(null);
  /** 替换或盖住编辑器的入口都走这里，未保存时先问（OP-29）。 */
  const leaveEditor = (next: () => void) => { if (editorSwitch.current) editorSwitch.current.attempt(next); else next(); };
  const closeEditor = useCallback(() => setEditor(null), []);

  const loadQueue = useCallback(async (automatic = false) => {
    if (!canQueue) return;
    const request = ++queueRequest.current;
    setQueueLoading(true);
    try {
      const overview = await fetchA2Operations({ domain: "I", status: "pending" });
      if (request !== queueRequest.current) return;
      setQueue(overview.operationQueue.filter((row) => row.status === "pending" && /披露|受限动作/.test(row.action)));
      setQueueReadAt(businessStamp(Date.now()));
      setQueueFailed(false);
    } catch (cause) {
      if (request !== queueRequest.current) return;
      const status = (cause as { status?: number })?.status;
      if (status === 401 || status === 403 || isPermissionDenied(cause)) {
        setQueue([]);
        setQueueReadAt("");
        if (status !== 401) announcePermissionDenied({ silent: true });
      }
      setAutoFailed(automatic);
      setQueueFailed(true);
    } finally {
      if (request === queueRequest.current) setQueueLoading(false);
    }
  }, [canQueue, setQueueFailed]);
  useEffect(() => { void loadQueue(); }, [loadQueue, queueNonce]);

  useEffect(() => {
    const poll = () => {
      if (document.visibilityState !== "visible") return;
      void actions.reloadIContent("page");
      void loadQueue(true);
    };
    const timer = window.setInterval(poll, 10_000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [actions, loadQueue]);

  const refresh = useCallback(async (readback = false) => {
    setRefreshing(true);
    try {
      await Promise.all([actions.reloadIContent(readback ? undefined : "page"), loadQueue()]);
    } finally {
      setRefreshing(false);
    }
  }, [actions, loadQueue]);
  useEffect(() => { if (data) setReadAt(businessClock(Date.now())); }, [data]);
  useEffect(() => { onHead("disclosure", { readAt, busy: refreshing, refresh: () => void refresh() }); }, [onHead, readAt, refreshing, refresh]);

  const jurisdictions = useMemo(() => data?.jurisdictions ?? [], [data]);
  const versions = useMemo(() => data?.disclosureVersionItems ?? [], [data]);
  const catalog = useMemo(() => data?.jurisdictionCatalog ?? [], [data]);
  const gates = (data?.gatedActions ?? []).map((gate) => ({ ...gate, retired: gate.key === "staking" || gate.key === "withdraw" }));
  const nameOf = (code: string, fallback = code) => catalog.find((item) => item.code === code)?.name ?? fallback;
  const activeCatalog = catalog.filter((item) => item.status.toLowerCase() === "active");
  const isActive = (code: string) => activeCatalog.some((item) => item.code === code);
  const regionOption = (item: DisclosureJurisdictionOption) => ({ value: item.code, label: `${item.code} · ${item.name}` });
  const publishedVersionsByJurisdiction = versions.reduce<Record<string, string[]>>((map, row) => {
    if (!["published", "superseded"].includes(row.status.toLowerCase()) || !hasStoredDisclosureEnglish(row)) return map;
    const list = map[row.jurisdiction] ?? [];
    if (!list.includes(row.version)) map[row.jurisdiction] = [...list, row.version].sort(compareVersionsDesc);
    return map;
  }, {});
  const issues = new Map(jurisdictions.flatMap((j) => {
    const issue = contentLoading ? null : disclosurePublicationIssue({ code: j.code, version: j.version, status: j.status }, versions);
    return issue ? [[j.code, issue] as const] : [];
  }));
  const drafts = versions.filter((row) => row.status.toLowerCase() === "draft");
  // 已发布只是封存：比生效版本新、又还没切过去的，用户还看不到（I5-C03）。
  const unswitched = versions.filter((row) => {
    if (row.status.toLowerCase() !== "published") return false;
    const mapping = jurisdictions.find((item) => item.code === row.jurisdiction);
    return !!mapping && mapping.status.toLowerCase() !== "archived" && mapping.version !== row.version;
  });
  const unmapped = activeCatalog.filter((item) => !item.hasActiveMapping);
  // 归档的设置只是历史记录，不算在生效。
  const effectiveCount = jurisdictions.filter((j) => j.status.toLowerCase() === "published").length;
  const inApproval = (code: string) => queue.some((row) => row.obj === code);
  const gateInApproval = queue.some((row) => row.action.includes("受限动作"));
  /** 待审批里的发布单：改后是提交时的版本号，按适用范围找到这份草稿和现在已发布的版本，给审批人看改动（BUG-473）。 */
  const publishReview = (row: A2OperationRow) => {
    if (!row.action.startsWith("发布披露新版")) return undefined;
    const target = versions.find((item) => item.jurisdiction === row.obj && item.version === row.after);
    return target && { target, current: versions.find((item) => item.jurisdiction === row.obj && item.status.toLowerCase() === "published") };
  };

  /** 写入口不能点的原因：读取中、数据旧、结果未确认、审批中，按这个顺序（ST-32、OP-93）。 */
  const blocked = (target?: string, approvalBusy = false) => refreshing ? READING : errorText || queueFailed ? STALE : target && writes.isLocked(target) ? WRITE_LOCKED : approvalBusy ? IN_APPROVAL : undefined;
  const regionBlocked = (code: string) => blocked(`jur:${code}`, inApproval(code));

  const submit = (target: string, spec: Omit<ProposeSpec, "gate" | "sourceDomain" | "type" | "gateLabel"> & { gateLabel: string }) =>
    writes.send({ target, label: queueTitle(spec.action), op: { kind: "a2", spec: { ...spec, type: "param", gate: { roles: [] }, sourceDomain: "I5" } } });

  /** 谁批、批准前怎样每次都一样，收进标签的提示图标（VS-105）。 */
  const approvalTag = <StatusTag tone="progress" filled explain={`提交到「操作记录与审批」，由${APPROVER}批准，批准前不变。`}>批准后生效</StatusTag>;
  const approvalProps = {
    effect: approvalTag,
    amplifies: false,
  };
  /** 批准后收不回来的：删除、归档映射、发布封存（VS-106）。 */
  const irreversibleApproval = <>{approvalTag}<IrreversibleTag /></>;

  const activeGates = gates.filter((gate) => gate.active && !gate.retired);
  const exchangeRestricted = activeGates.some((gate) => gate.key === "exchange");
  const confirmationGates = activeGates.filter((gate) => gate.key !== "exchange").map((gate) => gate.name);
  const exchangeGateEffect = "兑换纳入受限时，全平台的新兑换和处理排队都会被拒绝；获批移出后解除这道限制。";
  const gateEffect = activeGates.length ? [
    exchangeRestricted ? exchangeGateEffect : "",
    confirmationGates.length ? `没确认的用户做${confirmationGates.join("、")}时会被拦下。` : "",
  ].filter(Boolean).join(" ") : "现在没有受限动作，不确认也不影响用户使用。";

  // ---------- 地区 ----------
  const editJurisdiction = (current?: DisclosureJurisdictionOption) => openActionConfirm({ briefKind: "config",
    action: <>{current ? "编辑" : "新增"}披露适用地区</>,
    title: `${current ? "编辑" : "新增"}披露适用范围`,
    detail: <>版本和国家在生效版本设置里单独管理。</>,
    amplifies: false,
    effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
    confirmLabel: current ? "保存名称" : "确认新增",
    statedBrief: current
      ? { impact: "适用范围名称立即更新，后台列表和 App 披露页都显示新名称（CN 在 App 里固定写中国大陆）。已生效的披露版本不变。", check: "核对新名称，理由写清依据或工单号。" }
      : { impact: "新的适用范围立即出现在目录里，状态是已停用。启用后才能新建版本，配置生效版本后用户才看得到。", check: "核对代码和名称，理由写清依据或工单号。" },
    facts: current && <Facts><Fact k="现在的名称">{current.name}</Fact></Facts>,
    businessForm: { kind: "disclosure-jurisdiction", mode: current ? "edit" : "create", code: current?.code, name: current?.name, revision: current?.revision },
    run: async (reason, _value, form) => {
      const code = form?.code?.trim().toUpperCase() || "";
      const name = form?.name?.trim() || "";
      if (!code || !name) return false;
      const target = `jur:${current?.code ?? code}`;
      const result = await writes.send(current
        ? { target, label: `编辑适用范围 · ${current.code}`, op: { kind: "content", call: { fn: "updateI5Jurisdiction", args: [current.code, { name, expectedRevision: current.revision }, reason] } } }
        : { target, label: `新增适用范围 · ${code}`, op: { kind: "content", call: { fn: "createI5Jurisdiction", args: [{ code, name }, reason] } } });
      if (result === "done") toast(current ? "适用范围名称已更新" : "适用范围已新增", "success");
    },
  });

  const changeLifecycle = (item: DisclosureJurisdictionOption, action: "enable" | "disable" | "archive") => {
    const labels = { enable: "启用", disable: "停用", archive: "归档" } as const;
    const statuses = { enable: "ACTIVE", disable: "DISABLED", archive: "ARCHIVED" } as const;
    const effects = {
      enable: "批准后这个适用范围可以新建披露版本和配置生效版本。",
      disable: "批准后不能再为这个适用范围新建披露版本或绑定版本，历史版本和操作记录保留。",
      archive: "批准后这个适用范围不再出现在可选列表里，不能再启用或改名，之后只能删除。历史版本和操作记录保留。",
    } as const;
    openActionConfirm({ briefKind: "content", ...approvalProps,
      ...(action === "archive" ? { confirmTone: "danger" as const, effect: irreversibleApproval } : {}),
      action: <>{labels[action]}适用地区 · {item.code}</>,
      title: `${labels[action]}适用范围`,
      confirmLabel: `提交${labels[action]}审批`,
      detail: <>{effects[action]}</>,
      statedBrief: { impact: effects[action], check: "核对适用范围和状态，理由写清依据或工单号。" },
      facts: <Facts><Fact k="适用范围">{item.code} · {item.name}</Fact><Fact k="状态"><Change from={statusCell(item.status)} to={statusCell(statuses[action])} /></Fact></Facts>,
      run: async (reason) => {
        const def = findHighOp("i5_jurisdiction_status")!;
        await submit(`jur:${item.code}`, {
          action: `${labels[action]}披露适用地区 · ${item.code}`, obj: item.code, before: item.status, after: statuses[action], amplifies: false, gateLabel: def.gateLabel, reason,
          command: def.buildCommand({ jurisdiction: item.code, status: statuses[action], expectedRevision: item.revision }),
          target: def.buildTarget({ jurisdiction: item.code }),
        });
      },
    });
  };

  const deleteJurisdiction = (item: DisclosureJurisdictionOption) => openActionConfirm({ briefKind: "config", ...approvalProps,
    action: <>删除未使用适用地区 · {item.code}</>,
    title: "删除未使用的适用范围",
    detail: <>只有已归档、且没有任何披露版本用到的适用范围可以删除。</>,
    confirmTone: "danger",
    effect: irreversibleApproval,
    confirmLabel: "提交审批",
    statedBrief: { impact: `批准后这个适用范围从目录删除，代码 ${item.code} 不能再次使用。`, check: "确认这个适用范围不再需要，理由写清依据或工单号。" },
    facts: <Facts><Fact k="适用范围">{item.code} · {item.name}</Fact><Fact k="状态">{statusCell(item.status)}</Fact></Facts>,
    run: async (reason) => {
      const def = findHighOp("i5_jurisdiction_delete")!;
      await submit(`jur:${item.code}`, {
        action: `删除未使用披露适用地区 · ${item.code}`, obj: item.code, before: `${item.name} · ${item.status}`, after: "删除", amplifies: false, gateLabel: def.gateLabel, reason,
        command: def.buildCommand({ jurisdiction: item.code, expectedRevision: item.revision }),
        target: def.buildTarget({ jurisdiction: item.code }),
      });
    },
  });

  // ---------- 生效版本 ----------
  const mappableOptions = activeCatalog.filter((item) => !item.hasActiveMapping && (publishedVersionsByJurisdiction[item.code]?.length ?? 0) > 0).map(regionOption);
  const newMappingBlocked = blocked() ?? (activeCatalog.length === 0 ? "暂无启用的适用范围，请先维护适用范围目录"
    : unmapped.length === 0 ? "启用的适用范围都已配置生效版本，要换版本点行里的「调整生效版本」"
      : mappableOptions.length === 0 ? "没配置的适用范围还没有已发布版本，先新建并发布版本" : undefined);

  const configMatrix = (current?: DisclosureJurisdictionView, targetVersion?: string) => {
    const mappableRows = versions.filter((row) => (current ? row.jurisdiction === current.code : mappableOptions.some((item) => item.value === row.jurisdiction)) && ["published", "superseded"].includes(row.status.toLowerCase()) && hasStoredDisclosureEnglish(row));
    const spec: BusinessFormSpec = {
      kind: "disclosure-matrix",
      mode: current ? "edit" : "create",
      jurisdictionCode: current?.code,
      jurisdictionName: current?.name,
      version: targetVersion ?? (current && publishedVersionsByJurisdiction[current.code]?.includes(current.version) ? current.version : undefined),
      countryCodes: current?.countryCodes ?? [],
      // 已选的在前，其余按代码排（VS-105）。
      countryOptions: [...(data?.countryOptions ?? [])].sort((left, right) => Number(current?.countryCodes.includes(right.code)) - Number(current?.countryCodes.includes(left.code)) || left.code.localeCompare(right.code)).map((item) => ({ value: item.code, label: `${item.code} · ${item.name}` })),
      jurisdictionOptions: current ? activeCatalog.filter((item) => item.code === current.code).map(regionOption) : mappableOptions,
      publishedVersionsByJurisdiction,
      unchanged: current ? { version: current.version, countryCodes: current.countryCodes } : undefined,
      affected: current ? current.affected : undefined,
    };
    openActionConfirm({ briefKind: "config", ...approvalProps,
      action: <>{current ? "编辑" : "新增"}适用地区 × 版本映射</>,
      title: current ? "调整生效版本" : "设置生效版本",
      confirmLabel: `提交${current ? "调整" : "新增"}审批`,
      detail: <>{gateEffect}</>,
      statedBrief: { impact: "批准后，所选国家的用户改用这个版本；新旧国家的用户原来的确认失效，并收到紧急级通知。", check: "核对适用范围、版本和适用国家，理由写清版本依据。" },
      facts: <div className="rd-stack">{current && <Facts><Fact k="适用范围">{current.code} · {nameOf(current.code, current.name)}</Fact><Fact k="当前">{current.version} · {current.countryCodes.join("、") || "未配置国家"}</Fact></Facts>}
        <Fold inset title="各版本的生效日期" summary={`${mappableRows.length} 个版本`}>
          <RecordList label="可选的披露版本" records={mappableRows.map((row) => ({
            id: versionKey(row), value: row.version, object: `${row.jurisdiction} · 生效日期 ${row.effectiveDate || "—"}`,
            status: current && compareVersionsDesc(row.version, current.version) > 0 ? <StatusTag tone="warn">旧版本，选了用户会看回旧内容</StatusTag> : undefined,
          }))} />
        </Fold></div>,
      businessForm: spec,
      run: async (reason, _value, form) => {
        const jurisdictionCode = form?.jurisdictionCode?.trim().toUpperCase() || "";
        if (!jurisdictionCode) return false;
        const countryCodes = (form?.countryCodes || "").split(",").map((code) => code.trim()).filter(Boolean);
        const version = form?.version || "";
        if (!publishedVersionsByJurisdiction[jurisdictionCode]?.includes(version)) throw new Error("DISCLOSURE_EN_REQUIRED_FOR_SCOPE");
        const def = findHighOp("i5_matrix_configure")!;
        const snapshot = jurisdictions.find((item) => item.code === jurisdictionCode);
        await submit(`jur:${jurisdictionCode}`, {
          action: `${current ? "调整" : "新增"}披露适用地区版本矩阵 · ${jurisdictionCode}`, obj: jurisdictionCode,
          before: current ? `${current.version} · ${current.countryCodes.join("、")}` : "未配置", after: `${version} · ${countryCodes.join("、")}`, amplifies: false, gateLabel: def.gateLabel, reason,
          command: def.buildCommand({
            jurisdictionCode,
            jurisdictionName: catalog.find((item) => item.code === jurisdictionCode)?.name ?? "",
            countryCodes,
            version,
            expectedVersion: snapshot?.version ?? "",
            expectedStatus: snapshot?.status ?? "ABSENT",
            expectedCountryCodes: snapshot?.countryCodes ?? [],
          }),
          target: def.buildTarget({ jurisdictionCode }),
        });
      },
    });
  };

  const archiveMatrix = (j: DisclosureJurisdictionView) => openActionConfirm({ briefKind: "record", ...approvalProps,
    action: <>归档适用地区版本映射 · {j.code}</>,
    title: "归档生效版本设置",
    detail: <>历史版本和操作记录仍保留。</>,
    confirmTone: "danger",
    effect: irreversibleApproval,
    confirmLabel: "提交归档审批",
    statedBrief: { impact: "批准后这个适用范围不再有生效版本，归档的设置不能恢复，要用时重新新增。", check: "核对适用范围和版本，理由写清依据或工单号。" },
    facts: <Facts><Fact k="涉及用户" lead={j.affected > 0} unit={j.affected > 0 && !isSmall(j.affected) ? "人" : undefined}>{isSmall(j.affected) ? SMALL_SAMPLE : j.affected > 0 ? count(j.affected) : "无"}</Fact><Fact k="适用范围">{j.code} · {nameOf(j.code, j.name)}</Fact><Fact k="生效版本"><Change from={j.version} to="无" /></Fact><Fact k="后果" tone="danger">这个适用范围的用户读不到披露</Fact></Facts>,
    run: async (reason) => {
      const def = findHighOp("i5_matrix_archive")!;
      await submit(`jur:${j.code}`, {
        action: `归档披露适用地区版本矩阵 · ${j.code}`, obj: j.code, before: `${j.version} · ${statusZh(j.status)}`, after: "已归档", amplifies: false, gateLabel: def.gateLabel, reason,
        command: def.buildCommand({ jurisdiction: j.code, expectedVersion: j.version, expectedStatus: j.status }),
        target: def.buildTarget({ jurisdiction: j.code }),
      });
    },
  });

  // ---------- 版本 ----------
  const editorFrom = (snapshot: DisclosureVersionItemView | undefined, jurisdiction: string, version: string, mode: Editor["mode"], editing?: DisclosureVersionItemView): Editor => {
    // 这一轮只交付中、越、英（决定 32）：新建时底稿更宽就改用三语，旧版本和已有草稿不动。
    const baseScope = snapshot?.languageScope ?? "";
    const narrowed = mode === "create" && !!baseScope && scopeTooWide(baseScope);
    return {
      mode, editing, version, jurisdiction,
      languageScope: !narrowed && baseScope.split("+").includes("en") ? baseScope : "zh+vi+en",
      ...(narrowed ? { narrowedFrom: baseScope } : {}),
      // 新版本不带旧版的日期，不然没改也写着一个过去的日子（M15）。
      effectiveDate: mode === "create" ? businessDay() : snapshot?.effectiveDate ?? "",
      zh: snapshot?.zh ?? "", vi: snapshot?.vi ?? "", en: snapshot?.en ?? "",
      chapters: snapshot?.chapters?.length === 7
        ? snapshot.chapters.map(({ no, zh, vi, en, zhBody, viBody, enBody }) => ({ no, zh, vi, en, zhBody, viBody, enBody }))
        : Array.from({ length: 7 }, (_, index) => ({ no: String(index + 1).padStart(2, "0"), zh: "", vi: "", en: "", zhBody: "", viBody: "", enBody: "" })),
    };
  };
  const nextVersionFor = (jurisdiction: string) => data?.nextVersionByJurisdiction?.[jurisdiction] ?? data?.nextDisclosureVersionByJurisdiction?.[jurisdiction] ?? data?.nextDisclosureVersion ?? "";
  const firstRegion = activeCatalog[0]?.code ?? "";
  const newVersionBlocked = blocked() ?? (!firstRegion ? "暂无启用的适用范围，请先在适用范围目录新增或启用" : !nextVersionFor(firstRegion) ? "暂时拿不到新版本号，请刷新后再新建" : undefined);
  const openNewVersion = () => {
    const base = versions.find((row) => row.jurisdiction === firstRegion && row.status.toLowerCase() === "published");
    leaveEditor(() => { void openEditor(base, firstRegion, nextVersionFor(firstRegion), "create"); });
  };
  const openEditor = async (snapshot: DisclosureVersionItemView | undefined, jurisdiction: string, version: string, mode: Editor["mode"]) => {
    const required = await getRequiredContentLanguages();
    setRequiredLanguages(required);
    setDetailKey(null);
    setEditor(mapDisclosureLanguages(editorFrom(snapshot, jurisdiction, version, mode, mode === "edit" ? snapshot : undefined), required, "edit"));
  };
  const loadRegionBase = async (jurisdiction: string): Promise<Editor> => {
    const current = jurisdictions.find((row) => row.code === jurisdiction)?.version ?? "";
    let snapshot = versions.find((row) => row.jurisdiction === jurisdiction && row.version === current);
    if (!snapshot && current) {
      try {
        snapshot = await actions.fetchI5DisclosureVersion(jurisdiction, current);
      } catch {
        toast("适用范围加载失败，请刷新后重试", "error");
      }
    }
    return mapDisclosureLanguages(editorFrom(snapshot, jurisdiction, nextVersionFor(jurisdiction), "create"), requiredLanguages, "edit");
  };

  /** 「读取最新」：重读后把最新内容交给编辑器，自己改过的字段留着（OP-97）。 */
  const readLatest = () => { void refresh(true).then(() => setRebaseWanted(true)); };
  useEffect(() => {
    // 读失败时等下一次读到再合并，表单一直留着，这期间写入口是灰的。
    if (!rebaseWanted || errorText) return;
    setRebaseWanted(false);
    setEditor((current) => {
      const row = current?.editing && versions.find((item) => versionKey(item) === versionKey(current.editing!));
      return current && row ? { ...current, rebase: mapDisclosureLanguages(editorFrom(row, row.jurisdiction, row.version, "edit", row), requiredLanguages, "edit") } : current;
    });
  });
  const saveEditor = (form: Editor, after?: () => void) => {
    const { editing, jurisdiction, version } = form;
    openActionConfirm(withConflict(ctx, { briefKind: "config",
      action: <>{editing ? "编辑披露草稿" : "新建披露版本"} · 风控提交</>,
      title: editing ? "编辑披露草稿" : "新建披露版本",
      detail: "",
      amplifies: false,
      effect: <StatusTag tone="neutral" filled>保存草稿，App 不变</StatusTag>,
      confirmLabel: "保存草稿",
      statedBrief: { impact: "只保存草稿，用户看到的内容不变。之后还要发布并切换生效版本，用户才看得到。", check: "核对适用范围、语言范围和七章内容，理由写清修改依据。" },
      facts: <Facts><Fact k="适用范围">{jurisdiction} · {nameOf(jurisdiction)}</Fact><Fact k="版本">{version}</Fact><Fact k="语言">{languageText(form.languageScope)}</Fact><Fact k="生效日期">{form.effectiveDate}{form.effectiveDate < businessDay() ? "（早于今天）" : ""}</Fact>{!editing && !form.narrowedFrom && sameDisclosure(form, editorFrom(versions.find((row) => row.jurisdiction === jurisdiction && row.status.toLowerCase() === "published"), jurisdiction, version, "create")) && <Fact k="内容" tone="warn">和当前已发布版本相同</Fact>}</Facts>,
      reasonPlaceholder: "例如：监管要求更新第 3 章",
      run: async (reason) => {
        const required = await getRequiredContentLanguages();
        setRequiredLanguages(required);
        const completed = mapDisclosureLanguages(form, required, "submit");
        if (OPERATING_LANGUAGE_CODES.some(language => disclosureLanguageMissing(completed, language))) throw new Error("DISCLOSURE_CHAPTER_FIELDS_REQUIRED");
        const payload = {
          jurisdiction,
          languageScope: form.languageScope,
          effectiveDate: form.effectiveDate,
          requiresReack: true,
          zh: completed.zh.trim(), vi: completed.vi.trim(), en: completed.en.trim(),
          chapters: completed.chapters.map(({ no, zh, vi, en, zhBody, viBody, enBody }) => ({ no, zhTitle: zh, viTitle: vi, enTitle: en, zhBody, viBody, enBody })),
          ...(editing ? { expectedRevision: editing.revision, expectedContentHash: editing.contentHash } : {}),
        };
        const result = await writes.send(editing
          ? { target: `jur:${jurisdiction}`, label: `编辑披露草稿 · ${jurisdiction} ${version}`, op: { kind: "content", call: { fn: "updateI5DisclosureVersion", args: [jurisdiction, version, payload, reason] } } }
          : { target: `jur:${jurisdiction}`, label: `新建披露版本 · ${jurisdiction} ${version}`, op: { kind: "content", call: { fn: "createI5DisclosureVersion", args: [jurisdiction, payload, reason] } } })
          // 被拒就作废要去的地方：之后的普通关闭只关这个编辑器。
          .catch((cause: unknown) => { after = undefined; throw cause; });
        setEditor(null);
        if (result === "done") { toast("草稿已保存，App 内容不变", "success"); after?.(); }
      },
    }, readLatest));
  };

  const deleteDraft = (row: DisclosureVersionItemView) => openActionConfirm({ briefKind: "record",
    action: <>删除披露草稿 · {row.jurisdiction} {row.version}</>,
    title: "删除披露草稿",
    detail: "",
    amplifies: false,
    confirmTone: "danger",
    effect: <><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag /></>,
    confirmLabel: "确认删除草稿",
    statedBrief: { impact: "草稿立即删除。已发布和生效的版本不受影响。", check: "确认这个草稿不再需要，理由写清依据。" },
    facts: <Facts><Fact k="适用范围">{row.jurisdiction} · {nameOf(row.jurisdiction)}</Fact><Fact k="草稿">{row.version}</Fact></Facts>,
    run: async (reason) => {
      if (row.revision == null || !row.contentHash) throw new Error("草稿信息不全，请刷新后重试");
      const result = await writes.send({ target: `jur:${row.jurisdiction}`, label: `删除披露草稿 · ${row.jurisdiction} ${row.version}`, op: { kind: "content", call: { fn: "deleteI5DisclosureVersion", args: [row.jurisdiction, row.version, row.revision, row.contentHash, reason] } } });
      setDetailKey(null);
      if (result === "done") toast("披露草稿已删除", "success");
    },
  });

  const publishVersion = (row: DisclosureVersionItemView) => {
    const j = jurisdictions.find((item) => item.code === row.jurisdiction);
    const current = versions.find((item) => item.jurisdiction === row.jurisdiction && item.status.toLowerCase() === "published");
    const affected = row.affected ?? j?.affected ?? 0;
    const pendingAck = row.pendingAck ?? j?.pendingAck ?? Math.max(0, Math.round(affected * (100 - (j?.ackProgress ?? 0)) / 100));
    const scopeChanged = !!current && current.languageScope !== row.languageScope;
    const change = disclosureChange(current, row);
    openActionConfirm({ briefKind: "config", ...approvalProps,
      action: <>发布已存披露草稿 · {row.jurisdiction}</>,
      title: "发布披露草稿",
      detail: <>发布的是已保存的草稿。</>,
      confirmTone: "danger",
      effect: irreversibleApproval,
      confirmLabel: "提交发布审批",
      statedBrief: { impact: catalog.some((item) => item.code === row.jurisdiction && item.hasActiveMapping)
        ? "批准后用户还看当前版本；「调整生效版本」换成这版后，用户原来的确认失效，之后也能切回旧版本或归档生效设置。这个版本封存，不能再改或删除。"
        : "批准后用户还读不到披露，「设置生效版本」选了这版才显示。这个版本封存，不能再改或删除。", check: change.onlySummary ? "这次只改了总文，核对总文的新旧对照，理由写清版本依据。" : `核对总文和七章的${languageNames(row.languageScope)}内容，理由写清版本依据。` },
      facts: <>
        <Facts><Fact k="适用范围">{row.jurisdiction} · {nameOf(row.jurisdiction)}</Fact><Fact k="版本"><Change from={current?.version ?? j?.version ?? "无"} to={row.version} /></Fact><Fact k="语言">{scopeChanged ? <Change from={languageText(current?.languageScope)} to={languageText(row.languageScope)} /> : languageText(row.languageScope)}</Fact><Fact k="切换后确认失效">{isSmall(affected) ? SMALL_SAMPLE : `${count(affected)} 人，现在未确认 ${count(pendingAck)} 人`}，近 7 天拦截 {count(row.blocked ?? j?.blocked ?? 0)} 次 <Explain label="不确认会怎样" content={confirmationGates.length ? `切换后没确认的用户做${confirmationGates.join("、")}时会被拦下。` : exchangeRestricted ? "现在没有要先确认才能做的操作，不确认也不影响使用；兑换的阻断和确认无关。" : "现在没有受限动作，不确认也不影响使用。"} /></Fact><Fact k="改动" tone={change.onlySummary ? "warn" : undefined}>{change.headline}</Fact></Facts>
        <PublishDiff current={current} target={row} />
      </>,
      businessForm: {
        kind: "multi-field",
        fields: [
          { key: "jurisdictionConfirmed", label: `确认发布的适用范围是 ${row.jurisdiction}`, inputKind: "checkbox", wide: true },
          { key: "bilingualConfirmed", label: `已核对总文和七章${languageNames(row.languageScope)}内容，与监管要求一致`, inputKind: "checkbox", wide: true },
        ],
      },
      run: async (reason) => {
        if (!hasStoredDisclosureEnglish(row)) throw new Error("DISCLOSURE_EN_REQUIRED_FOR_SCOPE");
        const def = findHighOp("i5_disclosure_publish")!;
        await submit(`jur:${row.jurisdiction}`, {
          action: `发布披露新版 · ${row.jurisdiction}`, obj: row.jurisdiction, before: current?.version ?? j?.version ?? "无生效版", after: row.version, amplifies: false, gateLabel: def.gateLabel, reason,
          command: def.buildCommand({ jurisdiction: row.jurisdiction, version: row.version, expectedRevision: row.revision, contentHash: row.contentHash }),
          target: def.buildTarget({ jurisdiction: row.jurisdiction }),
        });
      },
    });
  };

  const toggleGate = (gate: typeof gates[number]) => {
    const on = gate.active;
    const nextScope = gates.filter((item) => (item.key === gate.key ? !on : item.active)).map((item) => item.name).join(" + ") || "无";
    const exchangeImpact = on ? "批准前兑换仍被阻断；批准后解除风险披露限制。" : "批准后全平台停兑换，获批移出后才解除；排队的单留在队列。";
    openActionConfirm({ briefKind: "record", ...approvalProps,
      action: <>{on ? "移出" : "纳入"}受限动作 · {gate.name}</>,
      title: `${on ? "移出" : "纳入"}受限动作`,
      confirmLabel: `提交${on ? "移出" : "纳入"}审批`,
      detail: gate.key === "exchange"
        ? on
          ? <>移出后，风险披露闸门不再阻断 <b>{gate.name}</b>；兑换开关、额度、地区等其他检查照常。</>
          : <>纳入后，全平台的新兑换和处理排队都会被拒绝，<span className="rd-keep">不看用户有没有确认披露。</span></>
        : on
          ? <>移出后，没确认当前披露的用户做 <b>{gate.name}</b> 也不会被拦下。这是放松合规拦截，理由写清依据。</>
          : <>纳入后，没确认当前披露的用户做 <b>{gate.name}</b> 会被拦下。</>,
      amplifies: on, // 移出受限范围 = 放松合规拦截；纳入 = 收紧
      coverageLead: "这项操作放松合规拦截",
      statedBrief: { impact: gate.key === "exchange" ? exchangeImpact : `${on ? "批准后用户做这个操作不用先确认披露" : "批准后还没确认当前披露的用户会被拦下"}。`, check: "核对操作名称，理由写清合规依据。" },
      facts: <Facts><Fact k="操作">{gate.name}</Fact><Fact k="受限范围"><Change from={data?.gateScope || "无"} to={nextScope} /></Fact></Facts>,
      run: async (reason) => {
        const def = findHighOp("i5_gate_adjust")!;
        await submit("gate", {
          action: `${on ? "移出" : "纳入"}受限动作 · ${gate.name}`, obj: gate.name, before: on ? "受限内" : "已移出", after: on ? "已移出" : "受限内", amplifies: on, gateLabel: def.gateLabel, reason,
          command: def.buildCommand({ scope: nextScope, expectedScope: data?.gateScope ?? "" }),
          target: def.buildTarget({}),
        });
      },
    });
  };

  // ---------- 读取状态 ----------
  if (content.readDenied) return <BlockState state="denied" title="没有查看权限" detail={errorText} />;
  if (contentLoading && !data) return <BlockState state="loading" title="正在加载风险披露数据…" />;
  if (!data) return <BlockState state="error" title="风险披露加载失败" detail={errorText ?? "暂时读不到，请稍后重试。"} onRetry={() => void refresh()} retrying={refreshing} />;

  /** 同一个版本全页一个词一个颜色（VS-23）：映射已发布、版本可读、引用没有异常才写生效中，其余写真实状态；封存但没切换的写已发布。 */
  const versionState = (row: DisclosureVersionItemView, unknown = "状态未知"): { text: string; tone: StateTone } => {
    const status = row.status.toLowerCase();
    const mapping = jurisdictions.find((item) => item.code === row.jurisdiction);
    if (mapping?.status.toLowerCase() === "published" && mapping.version === row.version && ["published", "superseded"].includes(status) && !issues.has(row.jurisdiction)) return { text: "生效中", tone: "ok" };
    return { text: STATUS_TEXT[status] ?? unknown, tone: status === "draft" ? "neutral" : status === "published" ? "progress" : "done" };
  };
  const stats = data.stats;
  const jur = jurCode ? jurisdictions.find((item) => item.code === jurCode) ?? null : null;
  const detail = detailKey ? versions.find((row) => versionKey(row) === detailKey) ?? null : null;
  const reviewRow = reviewId ? queue.find((row) => row.id === reviewId) : undefined;
  const reviewing = reviewRow && publishReview(reviewRow);
  const detailIndex = detail ? versions.indexOf(detail) : -1;
  const jurIndex = jur ? jurisdictions.indexOf(jur) : -1;
  const regionHistory = jur ? versions.filter((row) => row.jurisdiction === jur.code) : [];
  const auditHref = "/platform/audit?domain=I";
  const auditReachable = reach(auditHref, "platform_a2_read");
  const openVersion = (row: DisclosureVersionItemView) => leaveEditor(() => { setJurCode(null); setDetailKey(versionKey(row)); setDetailLang("zh"); });
  const openRegion = (code: string) => leaveEditor(() => { setDetailKey(null); setJurCode(code); });

  // ---------- 待处理 ----------
  const todoCount = drafts.length + unswitched.length + queue.length;
  const headActions = canDraft ? <Button variant="primary" icon={<Plus size={15} aria-hidden />} disabledReason={newVersionBlocked} onClick={openNewVersion}>新建版本</Button> : undefined;
  const todoHint = [drafts.length && `${drafts.length} 个草稿待发布`, unswitched.length && `${unswitched.length} 个版本已发布未切换`, queue.length && `${queue.length} 个操作待审批`].filter(Boolean).join(" · ") || undefined;
  // 审批看不到或没读到时只说能确定的，不把未知当成没有（T09）。
  const queueUnknown = !canQueue || queueFailed || !queueReadAt;
  const queueLimit = !canQueue ? "这个账号看不到待审批" : queueReadAt ? undefined : queueFailed ? "待审批没读到" : "待审批还在读取";
  // 兑换受限是全平台阻断，比版本状态要紧：写进结论，版本状态挪到第二行（VS-23）。
  const exchangeAlso = exchangeRestricted ? "风险披露闸门也在阻断兑换" : undefined;
  const versionNote = unmapped.length ? `${unmapped.length} 个启用的适用范围还没有生效版本：${unmapped.map((item) => item.code).join("、")}` : effectiveCount === 0 ? "还没有适用范围配置生效版本" : undefined;
  // 结果未知只在页面上方的恢复面板说（OP-93 第 1 项），结论句按版本状态写，不再写一遍（DT-12）。
  const conclusion = issues.size
    ? <Conclusion state="danger" icon={ShieldAlert} action={headActions} hint={[todoHint, exchangeAlso].filter(Boolean).join(" · ") || undefined}><b>{issues.size}</b> 个适用范围的生效版本有问题，App 可能读不到披露</Conclusion>
    : exchangeRestricted
    ? <Conclusion state="warn" icon={ShieldAlert} action={headActions}
        hint={[versionNote, todoHint, queueLimit, "到下面「受限动作」移出兑换，批准后解除风险披露限制"].filter(Boolean).join(" · ")}
        explain={<>
          <p>兑换在受限动作里：全平台的新兑换和处理排队都会被拒绝，不看用户有没有确认披露。</p>
          <p>这和「紧急停用开关」里的兑换开关是两道闸，两道都放开才能兑换；「兑换额度与规则」页分开显示。</p>
        </>}>风险披露闸门已阻断兑换，全平台的新兑换和处理排队都会被拒绝</Conclusion>
    : unmapped.length
      ? <Conclusion state="warn" action={headActions} hint={todoHint}><b>{unmapped.length}</b> 个启用的适用范围还没有生效版本：{unmapped.map((item) => item.code).join("、")}</Conclusion>
      : todoCount
        ? <Conclusion state="neutral" icon={ListChecks} action={headActions} hint={[todoHint, queueLimit].filter(Boolean).join(" · ")}>有 {todoCount} 件事要处理</Conclusion>
        : effectiveCount === 0
          ? <Conclusion state="neutral" action={headActions}>还没有适用范围配置生效版本</Conclusion>
          : <Conclusion state={queueUnknown ? "neutral" : "ok"} icon={ShieldCheck} action={headActions} hint={queueLimit}>{queueUnknown ? "启用的适用范围都有生效版本，没有草稿" : "启用的适用范围都有生效版本，没有要处理的版本"}</Conclusion>;

  const hasToken = (row: DisclosureVersionItemView) => row.revision != null && Boolean(row.contentHash);
  const publishBlocked = (row: DisclosureVersionItemView) => regionBlocked(row.jurisdiction)
    ?? (!hasToken(row) ? "版本信息不完整，请刷新"
      : !hasStoredDisclosureEnglish(row) ? "缺英文"
        : !isActive(row.jurisdiction) ? "须先启用适用范围" : undefined);
  const editBlocked = (row: DisclosureVersionItemView) => regionBlocked(row.jurisdiction) ?? (!hasToken(row) ? "版本信息不完整，请刷新" : undefined);
  const catalogStatus = (code: string) => catalog.find((item) => item.code === code)?.status.toLowerCase() ?? "";
  const draftActions = (row: DisclosureVersionItemView) => {
    const canEdit = canDraft && catalogStatus(row.jurisdiction) !== "archived";
    const items = [
      ...(canEdit ? [{ key: "edit", label: "编辑版本", disabledReason: editBlocked(row), onSelect: () => leaveEditor(() => { void openEditor(row, row.jurisdiction, row.version, "edit"); }) }] : []),
      ...(canDraft ? [{ key: "delete", label: "删除草稿", danger: true, disabledReason: editBlocked(row), onSelect: () => leaveEditor(() => deleteDraft(row)) }] : []),
    ];
    return <span className="rd-row-actions">
      {canPublish && <Button size="sm" disabledReason={publishBlocked(row)} onClick={() => publishVersion(row)}>发布</Button>}
      {items.length > 0 && <MoreMenu label={`${row.jurisdiction} ${row.version} 的更多操作`} items={items} />}
    </span>;
  };
  const switchBlocked = (code: string) => regionBlocked(code) ?? (!isActive(code) ? "适用范围未启用，先到适用范围目录启用" : undefined);

  return <>
    {errorText && <Notice tone="warn" title="数据没有读到最新" action={<Button size="sm" loading={refreshing} onClick={() => void refresh()}>重试</Button>}>{errorText} 下面是上次读到的内容，现在不能修改。</Notice>}
    {conclusion}
    <ListBand label="风险披露关键数字" items={[
      { key: "stale-ack", label: "当前版本未确认用户", dot: "neutral", value: count(stats.staleAckUsers), unit: "人", explain: { label: "当前版本未确认用户的口径", content: "用户自己在 App 里确认，不是运营待办。" } },
      { key: "effective", label: "生效的适用范围", dot: "ok", value: effectiveCount, unit: "个", explain: { label: "生效的适用范围的口径", content: "已发布、正在生效的适用范围数，已归档的不算。" } },
    ]} />

    {queueFailed && <Notice tone="warn" title="待审批读取失败" action={<InlineRetry onRetry={() => void loadQueue()} retrying={queueLoading} />}>{!queueReadAt ? "审批中的操作这里看不到，到「操作记录与审批」核对。" : autoFailed ? `自动刷新失败，下面是 ${queueReadAt} 的数据` : `以下是 ${queueReadAt} 的数据，刷新失败`}</Notice>}
    {todoCount > 0 && <Panel title="草稿和待审批" sub={`时间为${businessZone().label}`} flush>
        <Table label="草稿和待审批" className="i5-queue-table">
          <thead><tr><Th>内容</Th><Th>状态</Th><Th>变更 / 下一步</Th><Th align="right">操作</Th></tr></thead>
          <tbody>
            {queue.map((row) => (
              <Tr key={row.id}>
                <Td><Cell full={Boolean(row.operatorIdentity)} main={queueTitle(row.action)} sub={<AdminIdentityInline identity={row.operatorIdentity} fallback={<>{row.operator} · {listTime(row.rawTs)}</>} clip wrap={false} after={<>{"\u00a0·\u00a0"}{listTime(row.rawTs)}</>} showTitle={false} />} title={row.operatorIdentity ? (row.reason ? `${adminIdentityFullText(row.operatorIdentity, row.operator)} · ${row.reason}` : adminIdentityFullText(row.operatorIdentity, row.operator)) : row.reason} /></Td>
                <Td><StatusTag tone="warn" explain="已提交，还没批准。批准前用户看到的内容不变。">待审批</StatusTag></Td>
                <Td><Change from={row.before} to={row.after} /></Td>
                <Td align="right"><span className="rd-row-actions">{publishReview(row) && <Button size="sm" onClick={() => setReviewId(row.id)}>看改动</Button>}{auditReachable ? <Link className="rd-link" href={`${auditHref}&object=${encodeURIComponent(row.obj)}`} prefetch={false}>查看审批</Link> : !publishReview(row) && "—"}</span></Td>
              </Tr>
            ))}
            {drafts.map((row) => (
              <Tr key={versionKey(row)} selected={detail === row} onOpen={() => openVersion(row)}>
                <Td><Cell main={`${row.jurisdiction} ${row.version}`} sub={<>{languageText(row.languageScope)} · {listTime(row.updatedAt || row.effectiveDate)}</>} /></Td>
                <Td><StatusTag tone="neutral" explain="只有后台能看到，用户看不到。">草稿</StatusTag></Td>
                <Td>{canPublish ? "核对改动后发布" : "等有审批提交权限的同事发布"}</Td>
                <Td align="right">{draftActions(row)}</Td>
              </Tr>
            ))}
            {unswitched.map((row) => {
              const mapping = jurisdictions.find((item) => item.code === row.jurisdiction)!;
              return (
                <Tr key={versionKey(row)} selected={detail === row} onOpen={() => openVersion(row)}>
                  <Td><Cell main={`${row.jurisdiction} ${row.version}`} sub={`当前生效 ${mapping.version}`} /></Td>
                  <Td><StatusTag tone="progress" explain="内容已封存，用户还在看旧版本。切换生效后才换成新版本，用户原来的确认失效。">已发布，未切换</StatusTag></Td>
                  <Td>切换生效版本</Td>
                  <Td align="right">{canPublish ? <Button size="sm" disabledReason={switchBlocked(row.jurisdiction)} onClick={() => configMatrix(mapping, row.version)}>切换生效</Button> : "—"}</Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
    </Panel>}
    {data.draft?.version && data.draft.zh && data.draft.vi && (
      <div data-proof="disclosure-draft-preview">
        <Fold title="草稿预览" icon={FilePen} tone="role-1" summary={`${data.draft.jurisdiction ?? ""} ${data.draft.version} · ${languageText(data.draft.languageScope ?? "zh+vi")}`}>
          <Facts>
            <Fact k="生效日期">{data.draft.effectiveDate ?? "—"}</Fact>
            <Fact k="重新确认">{data.draft.requiresReack === false ? "否" : "是"}</Fact>
            <Fact k="中文">{data.draft.zh}</Fact>
            <Fact k="越南语">{data.draft.vi}</Fact>
            {data.draft.en && <Fact k="英语">{data.draft.en}</Fact>}
          </Facts>
        </Fold>
      </div>
    )}

    <Panel title="各适用范围生效版本" flush explain="用户现在看的版本。适用范围可以是地区或监管机构；适用国家决定哪些用户使用这个版本。确认进度不是运营待办。" actions={canPublish ? <Button size="sm" disabledReason={newMappingBlocked} onClick={() => configMatrix()}>设置生效版本</Button> : undefined}>
      {[...issues].map(([code, issue]) => (
        <div className="rd-panel-line" key={code} data-proof="disclosure-publication-issue"><Notice tone="danger" title={`${code} 生效版本有问题`}>{issue}</Notice></div>
      ))}
      <Table label="各适用范围生效版本" className={canPublish ? "i5-region-table" : undefined}>
        <thead><tr><Th>适用范围</Th><Th>当前版本</Th><Th>状态</Th><Th>确认进度</Th>{canPublish && <Th align="right">操作</Th>}</tr></thead>
        <tbody>
          {jurisdictions.map((j) => {
            const archived = j.status.toLowerCase() === "archived";
            const pendingAck = pendingAckOf(j);
            return (
              <Tr key={j.code} selected={j.code === jurCode} onOpen={() => openRegion(j.code)}>
                <Td><Cell main={`${j.code} · ${nameOf(j.code, j.name)}`} sub={j.countryCodes?.join() === j.code ? undefined : `适用 ${j.countryCodes?.join("、") || "未配置"}`} /></Td>
                <Td><Cell num main={j.version} sub={listTime(j.publishedAt)} /></Td>
                <Td>{issues.has(j.code) ? <StatusTag tone="danger">版本有问题</StatusTag> : <StatusTag tone={archived ? "done" : "ok"}>{archived ? statusCell(j.status) : "生效中"}</StatusTag>}</Td>
                <Td>{j.affected === 0 ? <Cell main={<span className="rd-weak">无适用用户</span>} /> : isSmall(j.affected) ? <Cell main={SMALL_SAMPLE} />
                  : <Cell main={<InlineMeter value={j.ackProgress / 100} text={ackText(j.ackProgress)} tone={pendingAck > 0 ? "progress" : "ok"} />} sub={`未确认 ${count(pendingAck)} · 共 ${count(j.affected)} 人`} />}</Td>
                {canPublish && <Td align="right">{archived ? <span className="rd-note">要用时重新新增</span> : <span className="rd-row-actions">
                  <Button size="sm" disabledReason={switchBlocked(j.code)} onClick={() => configMatrix(j)}>调整生效版本</Button>
                  <MoreMenu label={`${j.code} 的更多操作`} items={[{ key: "archive", label: "归档", danger: true, disabledReason: regionBlocked(j.code), onSelect: () => archiveMatrix(j) }]} />
                </span>}</Td>}
              </Tr>
            );
          })}
          {jurisdictions.length === 0 && <TableMessage columns={canPublish ? 5 : 4}>还没有适用范围配置生效版本。{canPublish ? "发布版本后点「设置生效版本」。" : ""}</TableMessage>}
        </tbody>
      </Table>
    </Panel>

    <Fold title="披露版本列表" icon={History} tone="role-3" summary={`${versions.length} 个版本`}>
      <Table label="披露版本列表">
        <thead><tr><Th>版本</Th><Th>状态</Th><Th>语言</Th><Th>生效/更新（{businessZone().label}）</Th><Th sticky="end" align="right">操作</Th></tr></thead>
        <tbody>
          {versions.map((row) => {
            const isDraft = row.status.toLowerCase() === "draft";
            return (
              <Tr key={versionKey(row)} selected={detail === row} onOpen={() => openVersion(row)}>
                <Td><Cell main={`${row.jurisdiction} ${row.version}`} sub={`${row.chapters.length} / 7 章`} /></Td>
                <Td><StatusTag tone={versionState(row).tone}>{versionState(row, "未知").text}</StatusTag></Td>
                <Td>{languageText(row.languageScope, "full")}</Td>
                <Td><Cell num main={listTime(row.publishedAt || row.updatedAt || row.effectiveDate)} sub={row.operator ? operatorText(row.operator) : undefined} /></Td>
                <Td sticky="end" align="right"><span className="rd-row-actions"><Button size="sm" onClick={() => openVersion(row)}>查看全文</Button>{isDraft && draftActions(row)}</span></Td>
              </Tr>
            );
          })}
          {versions.length === 0 && <TableMessage columns={5}>暂无披露版本。</TableMessage>}
        </tbody>
      </Table>
    </Fold>

    <Fold title="适用范围目录" icon={Globe2} tone="role-2" summary={`${catalog.length} 个适用范围 · ${activeCatalog.length} 个已启用`}
      actions={canDraft ? <Button size="sm" disabledReason={blocked()} onClick={() => editJurisdiction()}>新增适用范围</Button> : undefined}>
      <Table label="适用范围目录">
        <thead><tr><Th>适用范围</Th><Th>状态</Th><Th align="right"><Explain label="版本数怎么算" content="这个适用范围用过的版本都算，删掉的草稿也算，所以可能比版本列表多。不是 0 就不能删除。">版本数</Explain></Th><Th>当前生效设置</Th><Th>最后操作（{businessZone().label}）</Th>{(canDraft || canPublish) && <Th sticky="end" align="right">操作</Th>}</tr></thead>
        <tbody>
          {catalog.map((item) => {
            const status = item.status.toLowerCase();
            const canDelete = status === "archived" && item.referencedVersionCount === 0 && !item.hasActiveMapping;
            const lock = regionBlocked(item.code);
            const menu = canPublish ? [
              ...(status === "active" ? [{ key: "disable", label: "停用", disabledReason: lock ?? (item.hasActiveMapping ? "请先归档下方当前生效设置，再停用适用范围" : undefined), onSelect: () => changeLifecycle(item, "disable") }] : []),
              ...(status === "disabled" ? [{ key: "enable", label: "启用", disabledReason: lock, onSelect: () => changeLifecycle(item, "enable") }] : []),
              ...(status !== "archived" ? [{ key: "archive", label: "归档", danger: true, disabledReason: lock ?? (item.hasActiveMapping ? "请先归档下方当前生效设置，再归档适用范围" : undefined), onSelect: () => changeLifecycle(item, "archive") }] : []),
              { key: "delete", label: "删除", danger: true, disabledReason: lock ?? (canDelete ? undefined : "要先归档，且没有版本和生效设置才能删除"), onSelect: () => deleteJurisdiction(item) },
            ] : [];
            return (
              <Tr key={item.code}>
                <Td><Cell main={`${item.code} · ${item.name}`} /></Td>
                <Td><StatusTag tone={status === "active" ? "ok" : status === "disabled" ? "warn" : "done"}>{statusCell(item.status)}</StatusTag></Td>
                <Td align="right"><Cell num main={item.referencedVersionCount} /></Td>
                <Td>{item.hasActiveMapping ? "已配置" : "未配置"}</Td>
                <Td><AdminIdentityCell identity={item.lastOperatorIdentity} sub={<ListTime value={item.updatedAt} />} fallback={<Cell main={operatorText(item.lastOperator)} sub={<ListTime value={item.updatedAt} />} title={item.lastOperator} />} /></Td>
                {(canDraft || canPublish) && <Td sticky="end" align="right"><span className="rd-row-actions">
                  {canDraft && status !== "archived" && <Button size="sm" disabledReason={lock} onClick={() => editJurisdiction(item)}>编辑</Button>}
                  {menu.length > 0 && <MoreMenu label={`${item.code} 的更多操作`} items={menu} />}
                </span></Td>}
              </Tr>
            );
          })}
          {catalog.length === 0 && <TableMessage columns={canDraft || canPublish ? 6 : 5}>暂无适用范围，请先新增适用范围。</TableMessage>}
        </tbody>
      </Table>
    </Fold>

    <Fold title="受限动作" icon={ShieldCheck} tone="role-4" explain={<><p>{gateEffect}</p><p>兑换不看用户有没有确认；其他操作只拦没重新确认的用户，相当于让用户重新签一次条款。</p><p>改受限动作要审批。监管要求马上停业务，去「紧急停用开关」。</p></>} summary={activeGates.length ? `${activeGates.length} 项受限${exchangeRestricted ? "，兑换被全平台阻断" : "，未确认的用户会被拦下"}` : "当前没有受限动作"}>
      {!gates.length && <p className="rd-note">现在没有受限动作。</p>}
      <ConfigList label="受限动作">
        {gates.map((gate) => (
          <ConfigRow key={gate.key} name={gate.name}
            value={gate.retired ? <StatusTag tone="done" explain="已移出，不能再纳入。">不再纳入</StatusTag> : <StatusTag tone={!gate.active ? "done" : gate.key === "exchange" ? "warn" : "ok"} explain={gate.key === "exchange" ? exchangeGateEffect : gate.sub}>{gate.active ? "受限内" : "已移出"}</StatusTag>}
            action={canAdjustGate && !gate.retired ? <Button size="sm" disabledReason={blocked("gate", gateInApproval)} onClick={() => toggleGate(gate)}>{gate.active ? "移出" : "纳入"}</Button> : undefined} />
        ))}
        <ConfigRow name="未确认被拦截（近 7 天）" what="历史记录，可能包含已经确认过的用户。" value={`${count(stats.weeklyGateBlocked)} 次`} />
      </ConfigList>
    </Fold>

    <nav className="rd-links" aria-label="相关页面">
      <span>相关页面</span>
      {reach("/content/notifications") && <Link className="rd-link" href="/content/notifications" prefetch={false}>通知活动</Link>}
      {reach("/emergency/kill-switch") && <Link className="rd-link" href="/emergency/kill-switch" prefetch={false}>紧急停用开关</Link>}
      {auditReachable && <Link className="rd-link" href={auditHref} prefetch={false}>操作记录与审批</Link>}
    </nav>

    <Drawer open={!!jur} onClose={() => setJurCode(null)} title="适用范围" sub={jur ? `${jur.code}（${nameOf(jur.code, jur.name)}）` : undefined} icon={MapPinned} tone="role-2" explain="用户账号的国家/地区在适用国家里，就看这个版本。"
      nav={{ hasPrev: jurIndex > 0, hasNext: jurIndex >= 0 && jurIndex < jurisdictions.length - 1, onPrev: () => setJurCode(jurisdictions[jurIndex - 1].code), onNext: () => setJurCode(jurisdictions[jurIndex + 1].code) }}
      footer={jur && canPublish && jur.status.toLowerCase() !== "archived" ? <Decision
        danger={<Button variant="danger-outline" disabledReason={regionBlocked(jur.code)} onClick={() => archiveMatrix(jur)}>归档</Button>}
        primary={<Button variant="primary" disabledReason={switchBlocked(jur.code)} onClick={() => configMatrix(jur)}>调整生效版本</Button>} /> : undefined}>
      {jur && <>
        <JudgmentPoints rows={regionPoints(jur, issues.get(jur.code), confirmationGates)} />
        <Fold inset title="版本历史" summary={`${regionHistory.length} 个版本`}>
          <RecordList label="这个适用范围的版本" records={regionHistory.map((row) => ({
            id: versionKey(row), value: <button type="button" className="rd-link rd-link-button" onClick={() => openVersion(row)}>{row.version}</button>,
            at: row.publishedAt || row.updatedAt || undefined,
            object: `${row.publishedAt || row.updatedAt ? "" : `${row.effectiveDate || "日期未提供"} · `}${languageText(row.languageScope)}`,
            status: <StatusTag tone={versionState(row).tone}>{versionState(row).text}</StatusTag>,
          }))} />
        </Fold>
        {auditReachable && <Link className="rd-link" href={`${auditHref}&object=${encodeURIComponent(jur.code)}`} prefetch={false}>查看操作记录与审批</Link>}
      </>}
    </Drawer>

    <Drawer open={!!detail} onClose={() => setDetailKey(null)} title="披露版本" sub={detail ? `${detail.jurisdiction} ${detail.version}` : undefined} icon={FileText} tone="role-3"
      nav={{ hasPrev: detailIndex > 0, hasNext: detailIndex >= 0 && detailIndex < versions.length - 1, onPrev: () => setDetailKey(versionKey(versions[detailIndex - 1])), onNext: () => setDetailKey(versionKey(versions[detailIndex + 1])) }}
      footer={detail && detail.status.toLowerCase() === "draft" && (canDraft || canPublish) ? <Decision
        danger={canDraft ? <Button variant="danger-outline" disabledReason={editBlocked(detail)} onClick={() => deleteDraft(detail)}>删除草稿</Button> : undefined}
        others={canDraft && catalogStatus(detail.jurisdiction) !== "archived" ? <Button disabledReason={editBlocked(detail)} onClick={() => leaveEditor(() => { void openEditor(detail, detail.jurisdiction, detail.version, "edit"); })}>编辑版本</Button> : undefined}
        primary={canPublish ? <Button variant="primary" disabledReason={publishBlocked(detail)} onClick={() => publishVersion(detail)}>发布</Button> : undefined} /> : undefined}>
      {detail && <>
        <Steps label="披露版本进度" items={versionSteps(detail, jurisdictions.find((item) => item.code === detail.jurisdiction))} />
        <JudgmentPoints title="版本要点" rows={[
          { label: "状态", value: versionState(detail, "未知").text },
          { label: "语言", value: languageText(detail.languageScope, "full") },
          { label: "章节", value: `${detail.chapters.length} / 7`, state: detail.chapters.length === 7 ? undefined : "warn" },
          { label: "生效日期", value: detail.effectiveDate || "—" },
        ]} />
        <LocaleTabs label="查看语言" value={detailLang} onChange={setDetailLang} items={[{ value: "zh", label: "中文" }, { value: "vi", label: "越南语" }, ...(detail.chapters.some((chapter) => chapter.en) ? [{ value: "en" as const, label: "英语" }] : [])]} />
        <div className="rd-doc">
          {detail[detailLang] && <section><h3>总文</h3><p>{detail[detailLang]}</p></section>}
          {detail.chapters.map((chapter) => (
            <section key={chapter.no}>
              <h3>第 {chapter.no} 章 · {chapter[detailLang] || "未填写标题"}</h3>
              <p>{chapter[`${detailLang}Body`] || "未填写正文"}</p>
            </section>
          ))}
        </div>
        <Fold inset title="技术信息" summary={detail.operator ? "修订号、操作者和内容校验值" : "修订号和内容校验值"}>
          <Facts>
            <Fact k="修订号">{detail.revision == null ? "—" : String(detail.revision)}</Fact>
            {detail.operator && <Fact k="操作者">{operatorText(detail.operator)}</Fact>}
            <Fact k="内容校验值"><span data-mono="">{detail.contentHash || "—"}</span>{detail.contentHash && <IconButton aria-label="复制内容校验值" onClick={() => void navigator.clipboard.writeText(detail.contentHash!).then(() => toast("已复制内容校验值", "success"), () => toast("复制失败，请手动选择", "error"))}><Copy size={14} aria-hidden /></IconButton>}</Fact>
          </Facts>
        </Fold>
      </>}
    </Drawer>

    {reviewRow && reviewing && <Modal wide title="发布审批的改动" sub={reviewRow.operatorIdentity ? <>{reviewing.target.jurisdiction} · 提交人 <AdminIdentityInline identity={reviewRow.operatorIdentity} fallback={reviewRow.operator} /></> : `${reviewing.target.jurisdiction} · 提交人 ${reviewRow.operator}`} icon={ListChecks} onClose={() => setReviewId(null)}
      footer={<>{auditReachable && <Link className="rd-link" href={`${auditHref}&object=${encodeURIComponent(reviewRow.obj)}`} prefetch={false}>到操作记录与审批处理</Link>}<Button onClick={() => setReviewId(null)}>关闭</Button></>}>
      <div className="rd-stack">
        <Facts><Fact k="适用范围">{reviewing.target.jurisdiction} · {nameOf(reviewing.target.jurisdiction)}</Fact><Fact k="版本"><Change from={reviewRow.before} to={reviewing.target.version} /></Fact><Fact k="改动" tone={disclosureChange(reviewing.current, reviewing.target).onlySummary ? "warn" : undefined}>{disclosureChange(reviewing.current, reviewing.target).headline}</Fact></Facts>
        <PublishDiff current={reviewing.current} target={reviewing.target} />
      </div>
    </Modal>}
    {editor && <VersionEditor key={`${editor.mode}|${editor.editing ? versionKey(editor.editing) : ""}`} initial={editor} requiredLanguages={requiredLanguages} switcher={editorSwitch} regions={editor.mode === "edit" ? catalog.filter((item) => item.code === editor.jurisdiction).map(regionOption) : activeCatalog.map(regionOption)} languageScopes={data.languageScopes?.length ? data.languageScopes : DEFAULT_LANGUAGE_SCOPES} loadRegionBase={loadRegionBase} onSave={saveEditor} onClose={closeEditor} blockedFor={(code) => regionBlocked(code)} />}
  </>;
}

/** 映射归档后 version 还留着，只是历史，不算生效（REV2-04）。 */
const isLive = (jur: DisclosureJurisdictionView | undefined, version: string) => !!jur && jur.version === version && jur.status.toLowerCase() !== "archived";

function regionPoints(jur: DisclosureJurisdictionView, issue: string | undefined, gatedActions: readonly string[]): JudgmentRow[] {
  const pendingAck = pendingAckOf(jur);
  const archived = jur.status.toLowerCase() === "archived";
  // 有没有人被拦看受限动作，不是看有没有人待确认。App 打开时不提示，用户自己进「风险披露」才会确认（M2）。
  const who = isSmall(jur.affected) ? "有用户未确认" : `${count(pendingAck)} 人未确认`;
  const todo = gatedActions.length ? `${who}，用户做${gatedActions.join("、")}时会被拦下确认` : `${who}，现在没有操作会要求这些用户确认`;
  return [
    archived
      ? { label: "生效版本", value: `无，${jur.version} 已归档，这个适用范围的用户读不到披露` }
      : { label: "生效版本", value: `${jur.version} · ${timeText(jur.publishedAt)} 起`, state: issue ? "danger" : undefined, reason: issue },
    ...(jur.countryCodes?.join() === jur.code ? [] : [{ label: "适用国家/地区", value: jur.countryCodes?.join("、") || "未配置" }]),
    { label: "用户", value: jur.affected === 0 ? "无" : isSmall(jur.affected) ? SMALL_SAMPLE : `共 ${count(jur.affected)} 人，已确认 ${count(ackedOf(jur))} 人（${ackText(jur.ackProgress)}）` },
    { label: "未确认被拦截", value: `${count(jur.blocked)} 次（近 7 天）` },
    { label: "要不要处理", value: archived ? "归档的设置不用处理，要用时重新新增" : isSmall(jur.affected) || pendingAck > 0 ? todo : "没有未确认的用户" },
  ];
}

function versionSteps(row: DisclosureVersionItemView, mapping: DisclosureJurisdictionView | undefined): { label: string; state: "done" | "current" | "todo" }[] {
  const status = row.status.toLowerCase();
  if (status === "draft") return [{ label: "写草稿", state: "current" }, { label: "发布封存", state: "todo" }, { label: "切换生效", state: "todo" }];
  if (isLive(mapping, row.version)) return [{ label: "写草稿", state: "done" }, { label: "发布封存", state: "done" }, { label: "切换生效", state: "done" }];
  return [{ label: "写草稿", state: "done" }, { label: "发布封存", state: "done" }, { label: "切换生效", state: status === "published" ? "current" : "todo" }];
}

const LANGUAGES = [["zh", "中文"], ["vi", "越南语"], ["en", "英语"]] as const;
/** 这个范围里能录入的语言，写进勾选句和核对说明，不写草稿没有的语言（M13）。 */
const languageNames = (scope?: string) => {
  const codes = (scope ?? "").split("+");
  return LANGUAGES.filter(([code]) => codes.includes(code)).map(([, name]) => name).join("、");
};
const sameDisclosure = (left: Editor, right: Editor) => JSON.stringify([left.zh, left.vi, left.en, left.chapters]) === JSON.stringify([right.zh, right.vi, right.en, right.chapters]);

type DisclosureChange = {
  /** 总文有改动的语言（只算两边都有的语言）。 */
  summary: (typeof LANGUAGES)[number][];
  chapters: { chapter: DisclosureChapterView; languages: (typeof LANGUAGES)[number][] }[];
  same: DisclosureChapterView[];
  onlySummary: boolean;
  headline: string;
};

/** 发布核对的改动：总文和七章分开算，只比两边都有的语言，语言范围的变化在上面单独写（M13、BUG-473）。 */
export function disclosureChange(current: DisclosureVersionItemView | undefined, target: DisclosureVersionItemView): DisclosureChange {
  const targetCodes = (target.languageScope ?? "").split("+");
  const currentCodes = (current?.languageScope ?? target.languageScope ?? "").split("+");
  const compared = LANGUAGES.filter(([code]) => targetCodes.includes(code) && currentCodes.includes(code));
  const chapterOf = (no: string) => current?.chapters.find((chapter) => chapter.no === no);
  const summary = compared.filter(([code]) => !current || current[code] !== target[code]);
  const chapters = target.chapters.map((chapter) => {
    const before = chapterOf(chapter.no);
    return { chapter, languages: compared.filter(([code]) => !before || before[code] !== chapter[code] || before[`${code}Body`] !== chapter[`${code}Body`]) };
  }).filter((item) => item.languages.length > 0);
  const same = target.chapters.filter((chapter) => !chapters.some((item) => item.chapter === chapter));
  const onlySummary = !!current && summary.length > 0 && chapters.length === 0;
  const summaryNames = summary.map(([, name]) => name).join("、");
  const headline = !current ? "这个适用范围第一次发布，没有旧版本可对照"
    : onlySummary ? "只改了总文，七章没变"
    : summary.length ? `总文（${summaryNames}）和 ${chapters.length} 章有改动`
    : chapters.length ? `${chapters.length} 章有改动，总文没变`
    : "和当前版本内容相同";
  return { summary, chapters, same, onlySummary, headline };
}

/** 新旧两段只标中间改过的那一段：前后相同的字照常显示，改后的用 ins、原来的用 del，审批人一眼看到改了哪里。 */
export function ChangedText({ before, after, side }: { before: string; after: string; side: "after" | "before" }) {
  const old = Array.from(before);
  const next = Array.from(after);
  let head = 0;
  while (head < old.length && head < next.length && old[head] === next[head]) head += 1;
  let tail = 0;
  while (tail < old.length - head && tail < next.length - head && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
  const text = side === "after" ? next : old;
  const middle = text.slice(head, text.length - tail).join("");
  // 改动两头的空格不画线：下划线从第一个改了的字开始。
  const core = middle.trim() || middle;
  const lead = core === middle ? "" : middle.slice(0, middle.indexOf(core));
  const trail = middle.slice(lead.length + core.length);
  return <>{text.slice(0, head).join("")}{lead}{core && (side === "after" ? <ins>{core}</ins> : <del>{core}</del>)}{trail}{text.slice(text.length - tail).join("")}</>;
}

/**
 * 发布核对：总文和改过的章合成一个折叠，点开只放改过的语言，每段先写改后、再写现在；没改的总文和章收进另一个折叠。改几章框都一样高，打开时理由框在一屏里（DP-06）。
 * frozen：A2 审批单冻结的两版对照，前后写「本版／上一版」（单结束后旧版不再是「现在」），无变化的内容只放两版都有的语言。I5 自己不传。
 */
export function PublishDiff({ current, target, scope, frozen }: { current?: DisclosureVersionItemView; target: DisclosureVersionItemView; scope?: string; frozen?: boolean }) {
  const change = disclosureChange(current, target);
  const [afterLabel, beforeLabel] = frozen ? ["本版", "上一版"] : ["改后", "现在"];
  const currentCodes = (current?.languageScope ?? "").split("+");
  const shown = LANGUAGES.filter(([code]) => (target.languageScope ?? "").split("+").includes(code) && (!frozen || !current || currentCodes.includes(code)));
  const chapterOf = (no: string) => current?.chapters.find((chapter) => chapter.no === no);
  // 第一次发布没有旧版本，折叠里是全部内容，不叫差异。
  const parts = !current ? ["总文", `${target.chapters.length} 章`] : [change.summary.length > 0 && `总文（${change.summary.map(([, name]) => name).join("、")}）`, change.chapters.length > 0 && `第 ${change.chapters.map((item) => item.chapter.no).join("、")} 章`].filter(Boolean);
  const summarySame = change.summary.length === 0;
  return <div data-business-form="disclosure-publish-review" className="rd-form-stack">
    {parts.length > 0 && <Fold inset title={`${scope ? `${scope} · ` : ""}${current ? "版本差异" : "全部内容"}`} summary={parts.join("、")}>
      <div className="rd-doc">
        {change.summary.map(([code, name]) => <section key={`summary-${code}`}>
          <h3>总文 · {name}</h3>
          <p>{current && `${afterLabel}：`}{!target[code] ? "空" : current ? <ChangedText before={current[code]} after={target[code]} side="after" /> : target[code]}</p>
          {current && <p className="rd-weak">{beforeLabel}：{current[code] ? <ChangedText before={current[code]} after={target[code]} side="before" /> : "空"}</p>}
        </section>)}
        {change.chapters.flatMap(({ chapter, languages }) => languages.map(([code, name]) => {
          const before = chapterOf(chapter.no);
          return <section key={`${chapter.no}-${code}`}>
            <h3>第 {chapter.no} 章 · {name} · {chapter[code]}</h3>
            <p>{before ? <>{afterLabel}：<ChangedText before={before[`${code}Body`]} after={chapter[`${code}Body`]} side="after" /></> : chapter[`${code}Body`]}</p>
            {before && <p className="rd-weak">{beforeLabel}：{before[code]} <ChangedText before={before[`${code}Body`]} after={chapter[`${code}Body`]} side="before" /></p>}
          </section>;
        }))}
      </div>
    </Fold>}
    {(summarySame || change.same.length > 0) && <Fold inset title={`${scope ? `${scope} · ` : ""}无变化的内容`} summary={[summarySame && "总文", change.same.length > 0 && `${change.same.length} 章`].filter(Boolean).join("、")}>
      <div className="rd-doc">
        {summarySame && <section>
          <h3>总文</h3>
          {shown.map(([code, name]) => <p key={code}>{name}：{target[code] || "空"}</p>)}
        </section>}
        {change.same.map((chapter) => <section key={chapter.no}>
          <h3>第 {chapter.no} 章 · {chapter.zh}</h3>
          {shown.map(([code, name]) => <p key={code}>{name}：{chapter[code]} {chapter[`${code}Body`]}</p>)}
        </section>)}
      </div>
    </Fold>}
  </div>;
}

/** 新建和编辑披露版本：抽屉里按语言切换，切语言不动别的语言（CP-64）。理由在保存时的确认框里填（OP-24）。 */
function VersionEditor({ initial, requiredLanguages, switcher, regions, languageScopes, loadRegionBase, onSave, onClose, blockedFor }: {
  initial: Editor;
  requiredLanguages: readonly OperatingLanguageCode[];
  switcher: RefObject<EditorSwitch | null>;
  regions: readonly { value: string; label: string }[];
  languageScopes: readonly string[];
  loadRegionBase: (jurisdiction: string) => Promise<Editor>;
  onSave: (form: Editor, after?: () => void) => void;
  onClose: () => void;
  /** 按表单当前的地区判断，换地区后跟着变。 */
  blockedFor: (jurisdiction: string) => string | undefined;
}) {
  const [form, setForm] = useState(initial);
  const [baseline, setBaseline] = useState(initial);
  const [lang, setLang] = useState<Lang>("zh");
  const [loadingRegion, setLoadingRegion] = useState(false);
  const [pendingRegion, setPendingRegion] = useState<string | null>(null);
  const [merged, setMerged] = useState<MergeReport | null>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline);
  const guard = useLeaveGuard(dirty, onClose, switcher);
  useEffect(() => {
    if (!initial.rebase) return;
    const latest = initial.rebase;
    const next = mergeEdits(baseline, form, latest);
    setForm(next.value);
    setBaseline(latest);
    setMerged(next.report);
    // 只在「读取最新」时合并一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.rebase]);

  const fieldName = (path: string[]) => {
    if (path[0] === "chapters") return path[1] ? `第 ${path[1]} 章${path[2]?.endsWith("Body") ? "正文" : path[2] ? "标题" : ""}` : "七章内容";
    return { languageScope: "语言范围", effectiveDate: "生效日期", zh: "中文总文", vi: "越南语总文", en: "英语总文" }[path[0]] ?? null;
  };
  const completed = mapDisclosureLanguages(form, requiredLanguages, "submit");
  const langMissing = (code: Lang) => disclosureLanguageMissing(completed, code);
  const required = requiredLanguages.includes(lang);
  const copyHint = lang !== "en" && required && isEnglishCopy(disclosureLanguageGroup(form, "en"), disclosureLanguageGroup(form, lang))
    ? englishCopyHint(lang) : undefined;
  const missing = [
    !form.effectiveDate && "生效日期",
    langMissing("zh") && "中文内容",
    langMissing("vi") && "越南语内容",
    langMissing("en") && "英语内容",
  ].filter(Boolean);
  const saveBlocked = blockedFor(form.jurisdiction) ?? (loadingRegion ? "正在加载该适用范围的版本内容" : missing.length ? `还缺：${missing.join("、")}` : form.mode === "edit" && !dirty ? "没有改动" : undefined);
  const setChapter = (index: number, patch: Partial<Editor["chapters"][number]>) => setForm((current) => ({ ...current, chapters: current.chapters.map((chapter, itemIndex) => itemIndex === index ? { ...chapter, ...patch } : chapter) }));
  const switchRegion = async (jurisdiction: string) => {
    setPendingRegion(null);
    setLoadingRegion(true);
    const next = await loadRegionBase(jurisdiction);
    setForm(next);
    setBaseline(next);
    setLoadingRegion(false);
  };
  const close = guard.askClose;
  const langName = LANGUAGE_NAME[lang];

  return <>
    <Drawer open wide onClose={close} onInteractOutside={guard.keepDraftForLeaveLink} title={initial.mode === "edit" ? "编辑披露草稿" : "新建披露版本"} sub={initial.mode === "edit" ? `${form.jurisdiction} ${form.version}` : undefined} explain={initial.mode === "create" ? "内容已带入这个适用范围当前的已发布版本，切换生效版本后，用户原来的确认失效。" : undefined} icon={FilePen} tone="role-1"
      footer={<Decision explain="保存草稿不改变 App 内容。" others={<Button onClick={close}>取消</Button>} primary={<Button variant="primary" disabledReason={saveBlocked} onClick={() => onSave(form)}>保存草稿</Button>} />}>
      <div data-business-form="version-authoring" className="rd-form-stack">
        <MergeNotice report={merged} name={fieldName} />
        {initial.mode === "create" && !!form.zh.trim() && !form.narrowedFrom && sameDisclosure(form, baseline) && <Notice tone="progress">内容和当前已发布版本相同，改完再保存，不改也能存成新草稿。</Notice>}
        <div className="rd-form-grid i5-form-grid">
          <Field label="披露版本"><div className="rd-form-static">{form.version}<Explain label="版本号怎么来的" content="系统自动编号，不能手填。" /></div></Field>
          <Field label="适用范围">{initial.mode === "edit" ? <div className="rd-form-static">{regions[0]?.label ?? form.jurisdiction}</div>
            : <Select aria-label="适用范围" value={form.jurisdiction} options={regions} disabled={loadingRegion} onChange={(next) => { if (next === form.jurisdiction) return; if (dirty) setPendingRegion(next); else void switchRegion(next); }} />}</Field>
          <Field label="语言范围" explain={<><p>{ENGLISH_REQUIRED}</p><p>{SCOPE_TOO_WIDE}</p></>} help={form.narrowedFrom ? `原版本的另外 ${form.narrowedFrom.split("+").filter((code) => !EDITABLE_LANGUAGES.includes(code)).length} 种语言这里不能录入，新版本只含中文、越南语和英语。` : undefined}><Select aria-label="语言范围" value={form.languageScope} options={[...new Set([...languageScopes, "zh+vi+en", form.languageScope])].filter((scope) => !scopeTooWide(scope) || scope === form.languageScope).map((scope) => ({ value: scope, label: !scope.split("+").includes("en") ? `${languageText(scope)}（缺少英语，不可选）` : scopeTooWide(scope) ? `${scope.split("+").length} 种语言（暂不能录入）` : languageText(scope), disabled: scopeTooWide(scope) || !scope.split("+").includes("en") }))} onChange={(next) => setForm((current) => ({ ...current, languageScope: next }))} /></Field>
          <Field label="生效日期" required explain="写在披露上给用户看。切换生效版本批准后才换版本，不是到这一天自动生效。" help={form.effectiveDate && form.effectiveDate < businessDay() ? `早于今天（${businessDay()}），确认是要写这个日子` : undefined}>{(control) => <Input {...control} type="date" value={form.effectiveDate} onChange={(event) => setForm((current) => ({ ...current, effectiveDate: event.target.value }))} />}</Field>
        </div>
        <LocaleTabs label="正文语言" value={lang} onChange={setLang} items={[
          { value: "zh", label: "中文", missing: langMissing("zh") },
          { value: "vi", label: "越南语", missing: langMissing("vi") },
          { value: "en", label: "英语", missing: langMissing("en") },
        ]} />
        <Field label="总文" required={required} help={copyHint}>{(control) => <Textarea {...control} aria-label={`${langName}总文`} rows={4} value={form[lang]} onChange={(event) => setForm((current) => ({ ...current, [lang]: event.target.value }))} />}</Field>
        <h3 className="rd-form-group-title">章节 · {form.chapters.length} 章</h3>
        {form.chapters.map((chapter, index) => (
          <Fold key={`${chapter.no}|${lang}`} inset title={`第 ${chapter.no} 章${chapter[lang] ? ` · ${chapter[lang]}` : "（未填标题）"}`} summary={chapter[`${lang}Body`] ? `${chapter[`${lang}Body`].length} 字` : "未填写"} defaultOpen={!chapter[lang].trim() || !chapter[`${lang}Body`].trim()}>
            <div className="rd-form-stack">
              <Field label="标题" required={required}>{(control) => <Input {...control} aria-label={`第 ${chapter.no} 章${langName}标题`} value={chapter[lang]} onChange={(event) => setChapter(index, { [lang]: event.target.value })} />}</Field>
              <Field label="正文" required={required}>{(control) => <Textarea {...control} aria-label={`第 ${chapter.no} 章${langName}正文`} rows={3} value={chapter[`${lang}Body`]} onChange={(event) => setChapter(index, { [`${lang}Body`]: event.target.value })} />}</Field>
            </div>
          </Fold>
        ))}
      </div>
    </Drawer>
    {pendingRegion && (
      <Modal title="换适用范围会覆盖已填内容" icon={ShieldCheck} onClose={() => setPendingRegion(null)} footer={<>
        <Button onClick={() => setPendingRegion(null)}>继续编辑</Button>
        <Button variant="primary" onClick={() => void switchRegion(pendingRegion)}>换适用范围，放弃已填内容</Button>
      </>}><p>换成 {pendingRegion} 后，表单改成这个适用范围当前已发布版本的内容，已填内容不会保留。</p></Modal>
    )}
    <LeaveDialog guard={guard} saveLabel="保存草稿" saveBlocked={saveBlocked} onSave={(saved) => onSave(form, saved)} />
  </>;
}

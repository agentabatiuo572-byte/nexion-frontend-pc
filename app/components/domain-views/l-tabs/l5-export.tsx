"use client";

/**
 * L5 · 数据导出与监管报告（改版，rd）— 全平台数据出口。
 * 一句结论 → 三个数 → 导出任务（一张表，8 条一页）
 * → 新建导出三张卡（汇总、当前披露快照、8 类账单，去向不同）→ 参考页签（导出规则、字段脱敏、导出记录）。
 * 读取、筛选、翻页、四种提交和下载的请求沿用改版前的写法（请求逐字节不变），这里只换界面。
 * 明文敏感字段导出保持服务端阻断。
 */
import { useListSize } from "@/app/components/rd/use-list-size";
import { permName } from "@/lib/admin/rbac-labels";
import { useEffect, useRef, useState, type ReactNode, useMemo } from "react";
import Link from "next/link";
import {
  Ban, Download, FilePlus2, FileSpreadsheet, Files, Inbox, ListChecks, LockKeyhole, ReceiptText, RefreshCw, RotateCcw,
  ScrollText, ShieldCheck, ShieldQuestion,
} from "lucide-react";
import {
  BlockState, Button, Cell, Conclusion, Explain, Fact, Facts, Fold, ListBand, Notice, PageHeader, PageTabs, Panel,
  Segments, StatusTag, Table, TableLoading, TableMessage, Td, Th, Tr, useTabIds,
} from "@/app/components/rd";
import { operatorCopyText } from "@/lib/admin/operator-copy";
import { displayAdminError, displayAdminReadError, formatAdminApiError } from "@/lib/admin/error-messages";
import { currentAdminOperator } from "@/lib/admin/current-operator";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { isDeterministicRejection, OutcomeUnknownError } from "@/lib/admin/outcome-classification";
import { isRetryExpired, RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import {
  financeRerunMaskingConflict, financeRerunState, isFinanceDetailTask, l5TaskCommands, l5TaskCommandOrigin, lReportReadAuthority,
  matchesFinanceRerunSnapshot, queryL5TaskCommand, taskMaskingPolicy, type PendingL5Task,
} from "@/lib/admin/l5-task-commands";
import { fundCommandCanConcludeRejected, fundCommandResult } from "@/lib/admin/fund-command-investigation";
import { eCommandRollbackConfirmed } from "@/lib/admin/e-command-investigation";
import { RETRY_REJECTED_LABEL, RETRY_REJECTED_TEXT } from "@/lib/admin/retry-rejected";
import { VerifiedReleaseButton } from "../verified-release";
import { useExportReplayRelease } from "./use-export-replay-release";
import { downloadL4NetworkSnapshot, l4NetworkDownloadModeBlock, l4NetworkGrantRecovery } from "@/lib/admin/l4-network-export";
import { toast as notify } from "@/lib/store/ui";
import { num, rec, rows, str } from "./live-data";
import {
  fetchL5ExportAudits,
  fetchL5ExportTask,
  fetchL5ExportTasks,
  fetchL5RegulatoryOptions,
  findL5ReadyFinanceTaskInList,
  isL4NetworkMaskingPolicy,
  isLOutcomeUnknownError,
  createL5SummaryReport,
  L5TaskRerunMaskingConflictError,
  lBiActions,
  submitL5TaskRerun,
  type AdminPage,
  type L2FunnelQuery,
  type LExportAuditRow,
  type LExportTask,
  type LRegulatoryOptions,
} from "@/lib/admin/l-client";
import { downloadD4BillsCsv } from "@/lib/admin/d-client";
import { adminAuthActivityAllowed } from "@/lib/admin/auth-lifecycle";
import { assertFinanceExportSession, captureFinanceExportSession, FinanceExportModeError, isUnmaskedFinanceExportForbidden } from "@/lib/admin/finance-export-masking";
import { l3DetailCommands } from "@/lib/admin/l3-detail-export";
import { defaultFinanceExportMaskingChoice, useFinanceExportMasking } from "../use-finance-export-masking";
import { createMaskingChoice, ExportMaskingFallbackNotice, FULL_EXPORT_WARNING, MaskingText } from "@/app/components/export-masking-choice";
import { businessZone, formatBusinessTimeCompact, businessClock } from "@/lib/admin/business-time";
import { useReach } from "@/lib/nav/use-reach";
import type { LCtx } from "./types";
import { clampL5Page, l5PageCount } from "./l5-pagination";
import { isL5KpiExport, l5KpiRange } from "./l5-kpi-range";
import { allowedAggregateExportOptions, canAccessBiReportType } from "./l1-l2-live-data";
import { l2ScopeText } from "./l2-scope-text";
import {
  AuditTable, L5RecoveryNotice, MaskRuleTable, requestedPolicyText, taskMaskText, RouteFacts, TaskStatusTag, pageName, rowsText, taskSource, taskStatus, taskTitle,
  type L5RecoveryItem, type MaskRule,
} from "./l5-export-views";
import { L7_GRANULARITY_LABEL, parseL7Scope } from "@/lib/admin/l7-contract";

const SCOPE_PERIOD: Record<string, string> = { day: "近 24 小时", week: "近 7 天", month: "近 30 天", custom: "自定义日期" };
const SCOPE_WINDOW: Record<string, string> = { "1d": "近 24 小时", "7d": "近 7 天", "30d": "近 30 天" };
const COHORT_GROUP: Record<string, string> = { registration_week: "按注册周", registration_month: "按注册月" };
const COHORT_SLICE: Record<string, string> = { cohort: "注册周", phase: "运营阶段", locale: "语言", ref: "渠道" };

type ScopeParts = { main: string; sub?: string; raw?: string };

/** 关键指标按注册批次导出时，后端存「L1 granularity=… asOf=… window=… cohort=… phase=… locale=… ref=」。 */
function cohortScope(value: string): ScopeParts {
  const fields = Object.fromEntries(value.slice(3).split(" ").map((part) => [part.slice(0, part.indexOf("=")), part.slice(part.indexOf("=") + 1)]));
  const dates = /^(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/.exec(fields.window ?? "");
  const range = dates ? `${dates[1]} 至 ${dates[2]}` : SCOPE_WINDOW[fields.window ?? ""];
  const asOf = /T.*Z$/.test(fields.asOf ?? "") ? formatBusinessTimeCompact(fields.asOf, "") : "";
  const group = COHORT_GROUP[fields.granularity ?? ""];
  if (!range || !asOf || !group) return { main: "范围读不出", raw: value };
  const slices = Object.keys(COHORT_SLICE).filter((key) => fields[key]).map((key) => `${COHORT_SLICE[key]} ${fields[key]}`);
  return { main: `${range}${dates ? " " : ""}注册 · ${group}`, sub: [`数据截至 ${asOf}`, ...slices].join(" · ") };
}

/**
 * 用户转化与留存导出存「时间范围；切片=全部」或「时间范围；切片={cohort=…, phase=…, locale=…, ref=}」（OpsBiService.reportScope）。
 * 这类导出不按时间筛，时间范围只是记下来的说明：L2 页写的两句不重复，只写哪批用户；别处手填的时间照留。
 */
const FUNNEL_BASE: Record<string, string> = { "当前同批用户时段": "", "按需导出": "", "当前数据": "全部数据，不带筛选" };
function funnelScope(value: string): ScopeParts | undefined {
  const match = /^(.*)；切片=(?:全部|\{(.*)\})$/.exec(value);
  if (!match) return undefined;
  const filters: Record<string, string> = {};
  for (const part of (match[2] ?? "").split(",")) {
    const split = part.indexOf("=");
    if (split > 0 && part.slice(split + 1).trim()) filters[part.slice(0, split).trim()] = part.slice(split + 1).trim();
  }
  if (Object.keys(filters).some((key) => !["cohort", "phase", "locale", "ref"].includes(key))) return { main: "范围读不出", raw: value };
  // 后端建任务时已校验过这四项（validateL2Filters），这里只换说法。
  const who = l2ScopeText(filters as L2FunnelQuery);
  const base = match[1].trim();
  const fixed = FUNNEL_BASE[base];
  if (fixed === undefined) return { main: base || who, sub: base ? who : undefined };
  return { main: fixed && !Object.keys(filters).length ? fixed : who };
}

function reportScopeParts(value: string, reportType?: string): ScopeParts {
  if (reportType?.trim().toUpperCase() === "CLIENT_DOWNLOADS") {
    const range = parseL7Scope(value);
    if (!range) return { main: "范围读不出", raw: value };
    return { main: `${L7_GRANULARITY_LABEL[range.granularity]} · ${range.from} 至 ${range.to}` };
  }
  if (value.startsWith("L1 granularity=")) return cohortScope(value);
  const funnel = funnelScope(value);
  if (funnel) return funnel;
  // 资金明细的范围是「开始日期/结束日期」。
  const dates = /^(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/.exec(value);
  if (dates) return { main: `${dates[1]} 至 ${dates[2]}` };
  const main = legacyScopeText(value);
  // 认不出的「键=值」写法不摆给运营看，原文放技术信息。
  return /[A-Za-z]=/.test(main) ? { main: "范围读不出", raw: value } : { main };
}

/** 任务表的范围格：读不出的写「范围读不出」，原文收进问号里的技术信息。 */
function ScopeCell({ scope, reportType }: { scope: string; reportType: string }) {
  const parts = reportScopeParts(scope, reportType);
  if (parts.raw) return <span className="l5-scope-unread">范围读不出<Explain label="技术信息" content={<><p>技术信息：排查时把下面这段发给技术同事。</p><p data-mono="">{parts.raw}</p></>} /></span>;
  return <Cell main={parts.main} sub={parts.sub} title={reportScopeText(scope, reportType)} />;
}

function reportScopeText(value: string, reportType?: string): string {
  const parts = reportScopeParts(value, reportType);
  return parts.sub ? `${parts.main} · ${parts.sub}` : parts.main;
}

function legacyScopeText(value: string): string {
  // 运营汇总和团队树明细存的是「period=week;depth=3」这种写法，翻成人话。
  if (/^[a-z]+=[^;]*(?:;[a-z]+=[^;]*)*$/i.test(value)) {
    return value.split(";").map((part) => {
      const [key, raw] = [part.slice(0, part.indexOf("=")), part.slice(part.indexOf("=") + 1)];
      if (key === "period") return SCOPE_PERIOD[raw] ?? raw;
      if (key === "depth") return `向下追溯 ${raw} 次`;
      if (key === "phase") return raw === "ALL" ? "全部阶段" : raw;
      if (key === "from") return `从 ${raw}`;
      if (key === "to") return `到 ${raw}`;
      return `${key}：${raw}`;
    }).join(" · ");
  }
  const scope = /^(L[1-4]) \{(.*)\}$/.exec(value);
  if (!scope) return value.replace(/ \/ platform$/, " / 平台汇总").replace(/ \/ user$/, " / 用户明细");
  const labels: Record<string,string> = {stage:"转化步骤",window:"统计窗口",from:"开始日期",to:"结束日期",cohort:"注册用户组",phase:"运营阶段",locale:"语言",ref:"推荐渠道"};
  const parts = scope[2].split(",").map(part => {
    const split = part.indexOf("=");
    if (split < 0) return part.trim();
    const key = part.slice(0,split).trim(), raw = part.slice(split+1).trim();
    if (!raw) return "";
    const label = key === "window" ? ({...SCOPE_WINDOW,custom:"自定义日期"} as Record<string,string>)[raw] ?? raw : raw;
    return `${labels[key] ?? key}：${label}`;
  }).filter(Boolean);
  // L1–L4 是内部页码，不显示；其他写法的前半段是真实说明，照留。
  return /^L[1-4]$/.test(scope[1]) ? parts.join(" · ") || "默认范围" : `${scope[1]} · ${parts.join(" · ") || "默认范围"}`;
}

type ExportParam = { k: string; v: string; fixed?: boolean; cur?: string; s: string };

const L5_TASK_FILTERS = [
  { value: "", label: "全部" },
  { value: "GENERATING", label: "生成中" },
  { value: "READY", label: "已就绪" },
] as const;
type L5TaskFilter = typeof L5_TASK_FILTERS[number]["value"];
const isNetworkTree = (task: LExportTask) => task.reportType.trim().toUpperCase() === "NETWORK_TREE";
/** 团队关系明细的列名按文件里的叫法翻：V-Rank 是会员等级，团队GMV 是关系记录上的累计量，不是已支付成交额；部分脱敏另有一行写。 */
const fieldsText = (task: LExportTask) => isNetworkTree(task)
  ? task.fields.replace(/（部分脱敏）/g, "").replace(/V-Rank/g, "会员等级").replace(/团队GMV/g, "关系累计量")
  // 完整任务的列名沿用提交时的字段名「用户编码（脱敏）」，显示时去掉，模式另写在下一行。
  : operatorCopyText(task.maskingPolicy === "NONE" ? task.fields.replace(/（脱敏）/g, "") : task.fields);

const LEDGER_PAGE = "/finance/ledger";
const L3_PAGE = "/analytics/financial";
const L4_PAGE = "/analytics/operations";
const I5_PAGE = "/content/disclosures";
const AUDIT_PAGE = "/platform/audit";

function downloadBlob(blob: Blob, fileName: string) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}

/** 导出记录里后端写的类型名，换成任务表的叫法。 */
const AUDIT_LABEL: Record<string, string> = { "KPI 聚合": "关键指标汇总", "漏斗聚合": "转化与留存汇总", "财务聚合": "财务汇总", "运营聚合": "运营汇总" };

function exportTypeText(value: string) { return value.replace(/^KPI/, "关键指标").replaceAll("聚合", "汇总"); }

/** 这个账号能导的汇总类型，按全站页名写；提交仍用原 label（协议依赖）。 */
const AGGREGATE_NAME: Record<string, string> = { "KPI 序列": "关键指标", "漏斗序列": "转化与留存", "财务聚合": "财务", "运营聚合": "运营" };
function aggregateNames(types: readonly string[]) { return types.map((type) => AGGREGATE_NAME[type] ?? exportTypeText(type)).join("、"); }

type Outcome =
  | { kind: "summary-done"; text: string }
  | { kind: "summary-unknown" }
  | { kind: "reg-done"; text: string }
  | { kind: "reg-unknown"; text: string }
  | { kind: "rerun-ended"; reportId: string; rejected: boolean };

const RETRY_QUERY_REQUIRED = "先查询原操作，明确查不到才能重试";
const QUERY_STATUS = {
  "not-found": "未查到原操作",
  rejected: "后台拒绝",
  "rejected-needs-check": "后台拒绝",
  processing: "原操作正在处理",
  unresolved: "原操作结果仍未确认",
  "read-error": "查询原操作失败",
} as const;

type RefTab = "tasks" | "rules" | "masks" | "audit";

export function L5Export({ ctx, title, summary }: { ctx: LCtx; title: ReactNode; summary: string }) {
  const { toast } = ctx;
  const reach = useReach();
  const [filterStatus, setFilterStatus] = useState<L5TaskFilter>("");
  const taskSize = useListSize(8, () => setTaskPageNum(1));
  const [taskPageNum, setTaskPageNum] = useState(1);
  const [taskPageResult, setTaskPage] = useState<{
    source: unknown; status: string; pageNum: number; page: AdminPage<LExportTask>;
  } | null>(null);
  const [taskLoading, setTaskLoading] = useState(false);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [ledgerExporting, setLedgerExporting] = useState(false);
  const [ledgerMaskingResult, setLedgerMaskingResult] = useState<Awaited<ReturnType<typeof downloadD4BillsCsv>>>();
  const ledgerReasonDraft = useRef<string | undefined>(undefined);
  const [taskDownloadMasking, setTaskDownloadMasking] = useState<Record<string, FinanceExportModeError["maskingStatus"]>>({});
  const [regulatoryOptions, setRegulatoryOptions] = useState<LRegulatoryOptions | null>(null);
  const [regulatoryLoading, setRegulatoryLoading] = useState(false);
  const [regulatoryError, setRegulatoryError] = useState<string | null>(null);
  const [auditRows, setAuditRows] = useState<LExportAuditRow[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  // 以下只管界面：页上方的结果条、行内按钮转圈、参考页签。
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busyTask, setBusyTask] = useState<string | null>(null);
  const [refTab, setRefTab] = useState<RefTab>("tasks");
  const refIds = useTabIds();
  const createRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const session = useAdminAuth((state) => state.session);
  const authActive = useAdminAuth(state => state.isAuthenticated && !state.logoutPending);
  const owner = session ? String(session.adminId) : "";
  const { canSelectMasking, readMaskingChoice, refreshMaskingOptions } = useFinanceExportMasking(owner, "D4_BILLS");
  const currentContext = useRef(ctx);
  currentContext.current = ctx;
  const actionBusy = useRef(false);
  const rerunReasons = useRef<Record<string, string>>({});
  const refreshRequired = useRef(false);
  const [pendingCommands, setPendingCommands] = useState<PendingL5Task[]>([]);
  const [recoveryQueries, setRecoveryQueries] = useState<Partial<Record<string, keyof typeof QUERY_STATUS>>>({});
  const release = useExportReplayRelease(l5TaskCommands, toast);
  const setRecoveryQuery = (key: string, result?: keyof typeof QUERY_STATUS) => setRecoveryQueries(current => ({ ...current, [key]: result }));
  const syncCommands = () => setPendingCommands(l5TaskCommands.list().filter(record => record.owner === owner));
  const currentTaskCommand = (record: PendingL5Task) => l5TaskCommands.list().find(saved =>
    saved.owner === record.owner && saved.commandKey === record.commandKey && saved.fingerprint === record.fingerprint,
  );
  const rememberRerunMaskingConflict = (record: PendingL5Task, policy: PendingL5Task["rerunMaskingConflict"]) => {
    if (!policy) return;
    const saved = currentTaskCommand(record);
    if (!saved || saved.rerunMaskingConflict) return;
    l5TaskCommands.remember(saved.fingerprint, saved.commandKey, { ...saved, rerunMaskingConflict: policy });
    syncCommands();
  };
  useEffect(() => { syncCommands(); }, [owner]);
  useEffect(() => {
    const next = pendingCommands.filter(record => !isRetryExpired(record)).sort((a, b) => a.expiresAt - b.expiresAt)[0];
    if (!next) return;
    const timer = setTimeout(syncCommands, Math.max(0, next.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [pendingCommands]);

  const taskAccessBlock = (task: LExportTask) => {
    const { session: current, isAuthenticated } = useAdminAuth.getState();
    const policy = taskMaskingPolicy(task);
    if (!current || String(current.adminId) !== owner || !isAuthenticated || !adminAuthActivityAllowed()) return "SESSION_INACTIVE";
    if (!task.supported || policy === "DECRYPTED") return "RETIRED";
    if (!canAccessBiReportType(undefined, current.authorities, task.reportType, task.pii)) return "EXPORT_PERMISSION_REQUIRED";
    if (task.pii && policy === "NONE" && current.role.toLowerCase() !== "superadmin") return "SUPERADMIN_REQUIRED";
    const downloadMasking = taskDownloadMasking[task.id];
    if (downloadMasking === "conflict") return "MASKING_CONFLICT";
    if (isFinanceDetailTask(task)) {
      const retained = l3DetailCommands.list().find(record => record.owner === owner && record.reportId === task.id)?.masking;
      if (retained?.downloadBlocked || retained?.maskingStatus === "conflict") return "MASKING_CONFLICT";
      if (retained?.maskingStatus === "unconfirmed" || policy !== "NONE" && policy !== "MASKED") return "MASKING_UNCONFIRMED";
    } else if (isNetworkTree(task)) {
      const modeBlock = l4NetworkDownloadModeBlock(task.id);
      if (modeBlock === "conflict") return "MASKING_CONFLICT";
      if (modeBlock === "unconfirmed" || !isL4NetworkMaskingPolicy(policy)) return "MASKING_UNCONFIRMED";
    } else if (task.pii && policy === undefined) return "MASKING_UNCONFIRMED";
    if (downloadMasking === "unconfirmed") return "MASKING_UNCONFIRMED";
  };
  /** 行上不能下载、不能重新发起时常显的一句（OP-126）；每个原因都要有一句，少了 tsc 报错。 */
  const accessText: Record<NonNullable<ReturnType<typeof taskAccessBlock>>, (verb: string) => string> = {
    SESSION_INACTIVE: () => "登录状态变了，刷新页面再试",
    RETIRED: (verb) => `只能看记录，不能${verb}`,
    EXPORT_PERMISSION_REQUIRED: (verb) => `没有这类导出的权限，不能${verb}`,
    SUPERADMIN_REQUIRED: (verb) => `完整文件只有超级管理员能${verb}`,
    MASKING_UNCONFIRMED: (verb) => `没确认是完整还是脱敏，暂不能${verb}`,
    MASKING_CONFLICT: (verb) => `文件模式和申请不符，不能${verb}`,
  };
  const taskActionAvailability = (task: LExportTask) => {
    const access = taskAccessBlock(task);
    const grant = isNetworkTree(task) && task.acts.includes("download") ? l4NetworkGrantRecovery(task.id) : undefined;
    const snapshotBlock = task.snapshotAvailable ? undefined : "NO_SNAPSHOT";
    const financeRerun = financeRerunState(l5TaskCommands.list().find(record =>
      record.owner === owner && record.task.id === task.id), task);
    const financeRerunBlock = financeRerun?.block;
    const downloadBlock = access ?? financeRerunBlock ?? snapshotBlock
      ?? (!task.acts.includes("download") ? "TASK_STATE" : grant && !grant.downloadToken ? "GRANT_UNKNOWN" : undefined);
    const maskingStatus = access === "MASKING_CONFLICT" || financeRerunBlock === "MASKING_CONFLICT" ? "conflict"
      : access === "MASKING_UNCONFIRMED" ? "unconfirmed"
      : grant?.maskingStatus;
    const rerunBlock = access ?? financeRerunBlock ?? snapshotBlock ?? (!task.acts.includes("retry") ? "TASK_STATE"
      : pendingCommands.some(record => record.task.id === task.id) ? "RERUN_PENDING" : undefined);
    return {
      access,
      grant,
      financeRerun,
      financeRerunBlock,
      download: { allowed: downloadBlock === undefined, reason: downloadBlock, maskingStatus },
      rerun: { allowed: rerunBlock === undefined, reason: rerunBlock },
    };
  };

  const data = ctx.biData?.l5;
  const readAt = useMemo(() => (data ? businessClock(Date.now()) : ""), [data]);
  useEffect(() => { if (data) refreshRequired.current = false; }, [data]);
  function requireNewExport(kind: "summary" | "regulatory" | "ledger", exportType?: string) {
    const auth = useAdminAuth.getState().session;
    const superAdmin = auth?.role?.toLowerCase() === "superadmin";
    const allowed = auth && (kind === "summary"
      ? allowedAggregateExportOptions(auth.role, auth.authorities).some(option => option.label === exportType)
      : kind === "regulatory" ? superAdmin || auth.authorities.includes("bi_l5_regulatory_generate")
        : superAdmin || auth.authorities.includes("finance_d4_export") && auth.authorities.some(code => ["finance_d4_read", "finance_d4_user_read"].includes(code)));
    if (!auth || String(auth.adminId) !== owner || !allowed) throw new Error(formatAdminApiError("PERMISSION_DENIED", "PERMISSION_DENIED"));
    const latest = currentContext.current;
    if (refreshRequired.current || !data || latest.biData?.l5 !== data || latest.biLoading || latest.biError) {
      throw new Error(formatAdminApiError("L5_TASK_STATE_CHANGED", "L5_TASK_STATE_CHANGED"));
    }
  }
  const taskPage = taskPageResult && taskPageResult.source === data
    && taskPageResult.status === filterStatus && taskPageResult.pageNum === taskPageNum && taskPageResult.page.pageSize === taskSize.pageSize
    ? taskPageResult.page : null;
  const financeRecoveryState = (record: PendingL5Task) => financeRerunState(
    record, taskPage?.records.find(task => task.id === record.task.id),
  );
  useEffect(() => {
    if (!data) {
      setTaskPage(null);
      setTaskLoading(false);
      return;
    }
    let alive = true;
    const isCurrent = captureFinanceExportSession();
    setTaskPage(null);
    setTaskLoading(true);
    setTaskError(null);
    fetchL5ExportTasks(filterStatus, taskPageNum, taskSize.pageSize)
      .then((page) => {
        if (!alive || !isCurrent()) return;
        for (const record of l5TaskCommands.list()) {
          if (record.owner !== owner || record.rerunMaskingConflict || !isFinanceDetailTask(record.task)) continue;
          const task = page.records.find(item => item.id === record.task.id);
          if (task) rememberRerunMaskingConflict(record, financeRerunMaskingConflict(record.task, task));
        }
        const clampedPage = clampL5Page(taskPageNum, page.total, page.pageSize);
        if (clampedPage !== taskPageNum) {
          setTaskPage(null);
          setTaskPageNum(clampedPage);
          return;
        }
        setTaskPage({ source: data, status: filterStatus, pageNum: taskPageNum, page });
      })
      .catch((error) => {
        if (alive) setTaskError(error instanceof Error ? displayAdminReadError(error) : "导出任务加载失败");
      })
      .finally(() => {
        if (alive) setTaskLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [filterStatus, taskPageNum, taskSize.pageSize, data, owner]);
  useEffect(() => {
    if (!data) {
      setRegulatoryOptions(null);
      setAuditRows([]);
      return;
    }
    let alive = true;
    setRegulatoryLoading(true);
    setRegulatoryError(null);
    void fetchL5RegulatoryOptions()
      .then((value) => { if (alive) setRegulatoryOptions(value); })
      .catch((error) => { if (alive) setRegulatoryError(error instanceof Error ? displayAdminReadError(error) : "当前披露快照选项加载失败"); })
      .finally(() => { if (alive) setRegulatoryLoading(false); });
    setAuditLoading(true);
    setAuditError(null);
    void fetchL5ExportAudits()
      .then((value) => { if (alive) setAuditRows(value); })
      .catch((error) => { if (alive) setAuditError(error instanceof Error ? displayAdminReadError(error) : "导出记录加载失败"); })
      .finally(() => { if (alive) setAuditLoading(false); });
    return () => { alive = false; };
  }, [data]);

  /* ---------------- 页头、结果条：读到数据之前也要有 ---------------- */
  const exportTypes = ctx.availableAggregateExportTypes ?? [];
  const canExportSummary = Boolean(ctx.canExport) && exportTypes.length > 0;
  const canCreateSomething = canExportSummary || Boolean(ctx.canGenerateRegulatory) || Boolean(ctx.canExportLedger);
  const createBlocked = ctx.biLoading ? "正在加载导出概览，读完才能新建导出。"
    : ctx.biError || !data ? "没有读到导出概览。请重新加载后再新建导出。" : undefined;
  // 整页都不能写（不能新建，任务也都不能下载、重新发起）才在页头写只读（OP-125、PG-18）；只是缺某一种权限时，那个按钮不显示（OP-124）。
  const canUseSomeTask = authActive && !!session && (
    ["KPI_SERIES", "FUNNEL_COHORT", "FINANCE_AGG", "OPERATIONS_AGG", "REGULATORY", "NETWORK_TREE", "CLIENT_DOWNLOADS"]
      .some(type => canAccessBiReportType(undefined, session.authorities, type))
    || canAccessBiReportType(undefined, session.authorities, "FINANCE_AGG", true));
  const readOnly = !canCreateSomething && !canUseSomeTask
    ? `你只能查看；导出需要「${permName("bi_l5_write")}」等权限` : undefined;
  const scrollTo = (target: HTMLElement | null) => {
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
    target?.querySelector<HTMLElement>("[data-l5-focus]")?.focus({ preventScroll: true });
  };
  const header = (
    <PageHeader
      pageId="L5"
      title={title}
      summary={summary}
      align="summary"
      actions={canCreateSomething ? <Button icon={<FilePlus2 size={14} aria-hidden />} disabledReason={createBlocked} onClick={() => { setRefTab("tasks"); requestAnimationFrame(() => scrollTo(createRef.current)); }}>新建导出</Button> : undefined}
      meta={<span className="rd-toolbar">
        {readAt && <span>{readAt} 加载（{businessZone().label}）<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}
        <Button variant="ghost" size="sm" loading={ctx.biLoading} icon={<RefreshCw size={14} aria-hidden />} onClick={() => void ctx.reloadBi?.()}>刷新</Button>
      </span>}
      readOnly={readOnly}
    />
  );
  const listLink = <button type="button" className="rd-link l5-inline-link" onClick={() => { setFilterStatus(""); setTaskPageNum(1); setRefTab("tasks"); requestAnimationFrame(() => scrollTo(listRef.current)); }}>到下面任务列表</button>;
  // 要了完整的 8 类账单却不是完整文件：成功提示之后留一条（OP-81、ST-57）。
  const ledgerFallback = ledgerMaskingResult?.maskingFallback && (
    <ExportMaskingFallbackNotice what="账单" columns="用户编码和业务编号" confirmedMasked={ledgerMaskingResult.maskingPolicy === "MASKED"} onDismiss={() => setLedgerMaskingResult(undefined)} />
  );
  const outcomeNotice = outcome && (() => {
    const close = <Button size="sm" onClick={() => setOutcome(null)}>知道了</Button>;
    if (outcome.kind === "summary-done") return (
      <Notice tone="ok" title="已生成汇总数据" action={close}>{outcome.text}。{listLink}下载。</Notice>
    );
    if (outcome.kind === "summary-unknown") return (
      <Notice tone="warn" title="汇总导出结果未知" action={close} actionBelow>
        可能已经生成。先{listLink}看有没有这一份，没有再重新导出。
      </Notice>
    );
    if (outcome.kind === "reg-done") return (
      <Notice tone="ok" title="已生成当前披露快照" action={close}>{outcome.text}。{listLink}下载。</Notice>
    );
    if (outcome.kind === "rerun-ended") return (
      <Notice tone="danger" title={outcome.rejected ? "核查确认是后台拒绝" : "重新发起没有执行"} action={close}>{outcome.reportId} · 看一下任务现在的状态，需要的话再点「重新发起」，上次填的理由会带上。</Notice>
    );
    return (
      <Notice tone="warn" title="当前披露快照生成结果未知" action={close} actionBelow>
        <p>{outcome.text}</p>
        <p>报告可能已经生成。先{listLink}看有没有这一份，没有再重新生成。</p>
      </Notice>
    );
  })();
  const replayBlock = (record: PendingL5Task) => {
    if (taskAccessBlock(record.task)) return formatAdminApiError("PERMISSION_DENIED", "PERMISSION_DENIED");
    if (financeRecoveryState(record)?.block === "MASKING_CONFLICT") return formatAdminApiError("L5_TASK_STATE_CHANGED", "L5_TASK_STATE_CHANGED");
    if (isRetryExpired(record)) return RETRY_EXPIRED_TEXT;
    if (record.replayRejection) return RETRY_REJECTED_TEXT;
    const authority = lReportReadAuthority(record.task.reportType);
    const query = recoveryQueries[record.commandKey];
    if (!authority || !useAdminAuth.getState().session?.authorities.includes(authority)
      || (query !== "not-found" && query !== "rejected")) return RETRY_QUERY_REQUIRED;
    return undefined;
  };
  const releaseTaskAfterReview = (record: PendingL5Task, label: string) => {
    const isCurrent = captureFinanceExportSession();
    release.ask(record, `重新发起「${label}」`, saved => {
      rerunReasons.current[saved.task.id] = saved.request.reason;
      setRecoveryQuery(saved.commandKey);
      syncCommands();
    }, record.task.id, saved => {
      if (!isCurrent() || actionBusy.current || saved.owner !== owner) return false;
      return !!saved.replayRejection && !taskAccessBlock(saved.task) && financeRecoveryState(saved)?.block !== "MASKING_CONFLICT";
    });
  };
  const sendTaskRerun = async (task: LExportTask, reason: string, original?: PendingL5Task) => {
    if (actionBusy.current) throw new Error(formatAdminApiError("L5_TASK_BUSY", "L5_TASK_BUSY"));
    const isCurrent = captureFinanceExportSession();
    if (taskAccessBlock(task)) {
      throw new Error(formatAdminApiError("PERMISSION_DENIED", "PERMISSION_DENIED"));
    }
    let record = l5TaskCommands.list().find(item => item.owner === owner && item.task.id === task.id);
    if (original) {
      if (record?.commandKey !== original.commandKey) {
        ctx.closeActionConfirm?.();
        throw new Error(formatAdminApiError("L5_TASK_ALREADY_SETTLED", "L5_TASK_ALREADY_SETTLED"));
      }
      const blocked = replayBlock(record);
      if (blocked) throw new Error(blocked);
      setRecoveryQuery(record.commandKey);
    } else {
      if (record) throw new Error(formatAdminApiError("L5_TASK_PENDING", "L5_TASK_PENDING"));
      const latest = currentContext.current;
      if (refreshRequired.current || !data || latest.biData?.l5 !== data || latest.biLoading || latest.biError
        || !taskActionAvailability(task).rerun.allowed) {
        throw new Error(formatAdminApiError("L5_TASK_STATE_CHANGED", "L5_TASK_STATE_CHANGED"));
      }
      const action = "rerun";
      const request = { includeSensitive: task.pii, includeDecrypted: false as const, reason: reason.trim(), operator: currentAdminOperator() };
      const fingerprint = JSON.stringify({ reportId: task.id, action, request });
      const commandKey = `l5-task-${crypto.randomUUID()}`;
      l5TaskCommands.remember(fingerprint, commandKey, { owner, action, request, task, commandOrigin: l5TaskCommandOrigin(task) });
      record = l5TaskCommands.list().find(item => item.commandKey === commandKey);
    }
    if (!record || !l5TaskCommands.isDurablyStored(record.fingerprint, record.commandKey)) {
      if (record && !original) l5TaskCommands.forget(record.fingerprint, record.commandKey);
      syncCommands();
      throw new Error(formatAdminApiError("L5_TASK_STORAGE_UNAVAILABLE", "L5_TASK_STORAGE_UNAVAILABLE"));
    }
    syncCommands();
    actionBusy.current = true;
    setBusyTask(task.id);
    try {
      try {
        const expectedPolicy = taskMaskingPolicy(record.task);
        await submitL5TaskRerun(record.task.id, record.request, record.commandKey, expectedPolicy);
      } catch (error) {
        if (!isCurrent()) return;
        if (error instanceof L5TaskRerunMaskingConflictError && isFinanceDetailTask(record.task)) {
          rememberRerunMaskingConflict(record, error.actualPolicy);
          ctx.closeActionConfirm?.();
          return;
        }
        const modeForbidden = isUnmaskedFinanceExportForbidden(error);
        if (modeForbidden) {
          ctx.closeActionConfirm?.();
          refreshMaskingOptions(isCurrent);
        }
        const failure = error as { httpStatus?: number; apiCode?: number; reasonCode?: string };
        const rejected = modeForbidden || (original || isNetworkTree(task) ? isExplicitRejection(error)
          : !failure.reasonCode?.startsWith("IDEMPOTENCY_") && isDeterministicRejection(failure.httpStatus ?? 0, failure.apiCode));
        if (rejected) {
          if (original) l5TaskCommands.markReplayRejected(record.fingerprint, record.commandKey, displayAdminError(error));
          else if (!currentTaskCommand(record)?.rerunMaskingConflict) l5TaskCommands.forget(record.fingerprint, record.commandKey);
          syncCommands();
          if (original) {
            refreshRequired.current = true;
            ctx.closeActionConfirm?.();
            await currentContext.current.reloadBi?.();
          }
          throw error;
        }
        // Keep the structured rejection's Chinese reason (including a replay
        // 403); retaining the original command does not turn it into success.
        // The client's own unknown-result error already carries this sentence; do not show it twice.
        const shown = displayAdminError(error);
        const unknown = formatAdminApiError("L5_TASK_OUTCOME_UNKNOWN", "L5_TASK_OUTCOME_UNKNOWN");
        throw new OutcomeUnknownError(shown === unknown ? unknown : `${shown} ${unknown}`);
      }
      if (!isCurrent()) return;
      if (currentTaskCommand(record)?.rerunMaskingConflict) {
        ctx.closeActionConfirm?.();
        return;
      }
      refreshRequired.current = true;
      l5TaskCommands.forget(record.fingerprint, record.commandKey);
      syncCommands();
      ctx.closeActionConfirm?.();
      await currentContext.current.reloadBi?.();
      toast(`${record.task.id} 已重新发起 · 当前状态看任务列表`);
    } finally {
      actionBusy.current = false;
      setBusyTask(null);
    }
  };
  const queryTask = async (record: PendingL5Task) => {
    const isCurrent = captureFinanceExportSession();
    const auth = useAdminAuth.getState().session;
    const authority = lReportReadAuthority(record.task.reportType);
    if (actionBusy.current || !isCurrent() || !auth || String(auth.adminId) !== record.owner
      || !authority || !auth.authorities.includes(authority)) return;
    actionBusy.current = true;
    setBusyTask(record.task.id);
    setRecoveryQuery(record.commandKey);
    try {
      const { receipt, settled } = await queryL5TaskCommand(record);
      if (!isCurrent()) return;
      const rolledBack = eCommandRollbackConfirmed(receipt);
      if (settled || rolledBack) {
        if (fundCommandResult(receipt) === "SUCCEEDED" && isFinanceDetailTask(record.task)) {
          const task = await fetchL5ExportTask(record.task.id);
          if (!isCurrent()) return;
          rememberRerunMaskingConflict(record, financeRerunMaskingConflict(record.task, task));
          if (!matchesFinanceRerunSnapshot(record.task, task)) {
            setRecoveryQuery(record.commandKey, "unresolved");
            return;
          }
          const listedTask = await findL5ReadyFinanceTaskInList(record.task.id);
          if (!isCurrent()) return;
          if (listedTask) rememberRerunMaskingConflict(record, financeRerunMaskingConflict(record.task, listedTask));
          if (!listedTask || !matchesFinanceRerunSnapshot(record.task, listedTask)) {
            setRecoveryQuery(record.commandKey, "unresolved");
            return;
          }
        }
        // A list response can record a conflict while recovery reads are in flight.
        const saved = currentTaskCommand(record);
        if (!saved || saved.rerunMaskingConflict) return;
        l5TaskCommands.forget(saved.fingerprint, saved.commandKey);
        syncCommands(); refreshRequired.current = true; ctx.closeActionConfirm?.();
        const status = rolledBack ? "CONFIRMED_NOT_EXECUTED" : receipt?.originalStatus;
        if (status === "CONFIRMED_REJECTED" || status === "CONFIRMED_NOT_EXECUTED") {
          rerunReasons.current[record.task.id] = record.request.reason;
          setOutcome({ kind: "rerun-ended", reportId: record.task.id, rejected: status === "CONFIRMED_REJECTED" });
        } else notify.success(record.task.id, status === "CONFIRMED_SUCCEEDED" ? "核查确认已执行，记录已解除，不要再做一次。" : "原操作已执行，记录已解除，不要再做一次。");
        await currentContext.current.reloadBi?.();
        return;
      }
      setRecoveryQuery(record.commandKey, !receipt ? "not-found" : fundCommandCanConcludeRejected(receipt) ? "rejected"
        : fundCommandResult(receipt) === "REJECTED" ? "rejected-needs-check"
          : receipt.originalStatus === "PROCESSING" ? "processing" : "unresolved");
    } catch (error) {
      if (!isCurrent()) return;
      setRecoveryQuery(record.commandKey, "read-error");
      toast(displayAdminReadError(error), "error");
    } finally {
      actionBusy.current = false;
      setBusyTask(null);
    }
  };
  const recoveryRows: L5RecoveryItem[] = pendingCommands.map(record => {
    const expired = isRetryExpired(record);
    const authority = lReportReadAuthority(record.task.reportType);
    const canRead = authActive && !!authority && session?.authorities.includes(authority);
    const financeRerun = financeRecoveryState(record);
    const canWrite = taskAccessBlock(record.task) === undefined && financeRerun?.block !== "MASKING_CONFLICT";
    const query = recoveryQueries[record.commandKey];
    const rejected = query === "rejected" || query === "rejected-needs-check";
    const replayRejected = !!record.replayRejection;
    const canRelease = authActive && canWrite && replayRejected;
    const canOpenAudit = financeRerun?.outcome !== "MASKING_CONFLICT" && rejected && reach(AUDIT_PAGE, "platform_a2_read");
    const label = taskTitle(record.task, exportTypeText);
    return {
      key: record.commandKey, reportId: record.task.id, title: label, submittedAt: record.createdAt,
      financeRerun,
      returnedPolicy: record.rerunMaskingConflict,
      expired: expired && !rejected && !replayRejected,
      status: replayRejected ? RETRY_REJECTED_LABEL : query ? QUERY_STATUS[query] : undefined,
      explanation: replayRejected ? `${record.replayRejection} ${RETRY_REJECTED_TEXT}` : rejected
        ? `后台拒绝了原操作。${expired ? `${RETRY_EXPIRED_TEXT} ` : ""}请核实原操作结果。` : undefined,
      actions: <>
        {canRead && <Button size="sm" loading={busyTask === record.task.id} onClick={() => void queryTask(record)}>查询原操作</Button>}
        {canOpenAudit && <Link className="rd-link" href={`${AUDIT_PAGE}?domain=L`}>到操作记录与审批核对</Link>}
        {!expired && canWrite && !replayRejected && <Button size="sm" disabled={busyTask === record.task.id} disabledReason={replayBlock(record)}
          onClick={() => void sendTaskRerun(record.task, record.request.reason, record).catch(error => toast(displayAdminError(error), "error"))}>按原操作重试</Button>}
        {canRelease && <VerifiedReleaseButton disabled={busyTask !== null} onClick={() => releaseTaskAfterReview(record, label)} />}
      </>,
    };
  });
  const recoveryIds = new Set(recoveryRows.map((row) => row.reportId));

  const downloadLedger = async (reason: string, masked?: boolean) => {
    requireNewExport("ledger");
    const isCurrent = captureFinanceExportSession();
    setLedgerExporting(true);
    setLedgerMaskingResult(undefined);
    try {
      const result = await downloadD4BillsCsv({}, reason, masked);
      setLedgerMaskingResult(result);
      ledgerReasonDraft.current = undefined;
      // 按这次回来的实际模式写；要了完整却没确认时不说「已隐藏」也不说完整，页面上另有一条提示（OP-83）。
      toast(result.maskingPolicy === "NONE" ? "8 类账单明细已下载（最多 10 万行，用户编码和业务编号是完整的）"
        : masked === false && result.maskingPolicy !== "MASKED" ? "8 类账单明细已下载（最多 10 万行）" : "8 类账单明细已下载（最多 10 万行，已隐藏隐私）");
    } catch (error) {
      if (isUnmaskedFinanceExportForbidden(error) && isCurrent()) {
        ledgerReasonDraft.current = reason;
        ctx.closeActionConfirm?.();
        refreshMaskingOptions(isCurrent);
      }
      throw error;
    } finally {
      setLedgerExporting(false);
    }
  };
  const ledgerName = pageName(LEDGER_PAGE, "账本与账单核对");
  // 超级管理员每次新开都默认完整（OP-121）：选择是业务表单的 masked 字段，文件名和隐藏规则跟着它写；不能选时框和原来一样。
  const requestLedgerDownload = () => { const choice = canSelectMasking ? createMaskingChoice() : undefined; ctx.openActionConfirm({ briefKind: "export",
    action: choice ? "导出八类账单明细" : "导出八类账单脱敏明细",
    title: "导出 8 类账单明细",
    detail: choice ? <>导出 8 类账单，最多 10 万行，留导出记录。</> : <>导出 8 类账单；用户编码会隐藏部分字符，最多 10 万行，导出原因和范围都有记录。</>,
    effect: <StatusTag tone="progress" filled>直接下载 CSV</StatusTag>,
    statedBrief: {
      impact: "马上生成并下载一个 CSV 文件，不进任务列表，也没有下载链接；不改余额和账单。",
      check: `这里不能缩小范围：全平台所有时间的 8 类账单，超过 10 万行会被拒；要按日期、用户筛，到「${ledgerName}」导出。`,
    },
    facts: (
      <Facts>
        <Fact k="范围">全平台、所有时间、各种状态的 8 类账单<Explain label="8 类是哪些" content="兑换、充值、提现、收益、团队奖励、退款、奖励、购买。按创建时间从新到旧，不限已结算。" /></Fact>
        {choice ? <>
          <Fact k="文件"><MaskingText choice={choice}
            full={<>d4-bills.csv，11 列<Explain label="11 列是什么" content="账单号、用户编码、类型、子类型、资产、方向、金额、变动后余额、状态、业务编号、创建时间。金额是原币原值，不换算、不舍入。" /></>}
            masked={<>d4-bills-masked.csv，11 列<Explain label="11 列是什么" content="账单号、用户编码（脱敏）、类型、子类型、资产、方向、金额、变动后余额、状态、业务编号、创建时间。金额是原币原值，不换算、不舍入。" /></>} /></Fact>
          <Fact k="导出内容"><MaskingText choice={choice} full="用户编码和业务编号写原值，不导出昵称、备注"
            masked={<>用户编码只留首 1 位和末 2 位<Explain label="脱敏到什么程度" content="2 位以内的编号整个写成 **。业务编号里代表这位用户的那段同样隐藏，其余部分和账单号原样；不导出昵称、备注。" /></>} /></Fact>
        </> : <>
          <Fact k="文件">d4-bills-masked.csv，11 列<Explain label="11 列是什么" content="账单号、用户编码（脱敏）、类型、子类型、资产、方向、金额、变动后余额、状态、业务编号、创建时间。金额是原币原值，不换算、不舍入。" /></Fact>
          <Fact k="脱敏" tone="warn">用户编码只留首 1 位和末 2 位<Explain label="脱敏到什么程度" content="2 位以内的编号整个写成 **。业务编号里代表这位用户的那段同样隐藏，其余部分和账单号原样；不导出昵称、备注。" /></Fact>
        </>}
        <Fact k="上限">最多 100,000 行，超过会被拒</Fact>
        <Fact k="怎么拿到">浏览器直接下载，不进任务列表，也没有下载链接</Fact>
        <Fact k="留什么记录">每次导出写进导出记录</Fact>
      </Facts>
    ),
    confirmLabel: "确认导出",
    reasonPlaceholder: "写这份账单给谁、做什么用，例如：月度对账工单号",
    reasonMin: 8,
    reasonMax: 200,
    businessForm: choice && {
      kind: "multi-field",
      fields: [{
        key: "masked", label: "用户编码和业务编号", inputKind: "select", segments: true, wide: true,
        options: ["true", defaultFinanceExportMaskingChoice], optionLabels: { true: "脱敏", [defaultFinanceExportMaskingChoice]: "完整" }, current: defaultFinanceExportMaskingChoice,
        warning: (value) => value.masked === defaultFinanceExportMaskingChoice ? FULL_EXPORT_WARNING : undefined,
      }],
      onFieldChange: (key, next) => { if (key === "masked") choice.set(next.masked === "true"); return next; },
    },
    initialReason: ledgerReasonDraft.current,
    run: (reason, _newValue, businessValue) => downloadLedger(reason, readMaskingChoice(businessValue?.masked)),
  }); };
  const newExport = () => ctx.openActionConfirm({ briefKind: "export",
    action: "导出汇总数据",
    title: "导出汇总数据",
    detail: <>能导：{aggregateNames(exportTypes)}</>,
    effect: <StatusTag tone="progress" filled>立即生成</StatusTag>,
    statedBrief: {
      impact: "按所选类型生成一份汇总 CSV，创建这一刻取数，以后下载还是这一刻的数；不改任何业务数据。",
      check: "核对类型和时间范围；只有关键指标按所选时间取数，其他三类见「时间范围怎么算」。",
    },
    facts: (
      <Facts>
        <Fact k="时间范围怎么算">只有关键指标按所选时间取数<Explain label="时间范围怎么算" content={<><p>关键指标：按所选的近 1、7、30 天或自选日期（{businessZone().label}业务日，最长 400 天，不含未来）。</p><p>转化与留存：时间范围只记在任务里，不按它筛日期。</p><p>财务：取导出那一刻的数，不按时间筛。</p><p>运营：时间范围要写成「period=week;phase=ALL」这种格式，否则按近一周、全部阶段算。</p></>} /></Fact>
        <Fact k="去哪下载">生成后在任务列表下载</Fact>
      </Facts>
    ),
    confirmLabel: "确认导出",
    reasonPlaceholder: "写这份汇总给谁、做什么用，例如：周报分析",
    reasonMin: 8,
    reasonMax: 200,
    businessForm: {
      kind: "export-wizard",
      mode: "aggregate-only",
      kpiStructuredRange: true,
      exportTypes: [...exportTypes],
      piiLevels: ["无隐私信息"],
      maskPolicies: ["无需脱敏（仅聚合）"],
    },
    run: async (reason, _v, bv) => {
      requireNewExport("summary", String(bv?.exportType ?? ""));
      const range = isL5KpiExport(String(bv?.exportType ?? ""))
        ? l5KpiRange(bv ?? {}) : { timeRange: String(bv?.timeRange ?? "ON_DEMAND") };
      const summary = `${bv?.exportType} · ${range.timeRange} · 汇总项[${bv?.fields || "默认汇总项"}] · 用途 ${bv?.recipient}`;
      try {
        await createL5SummaryReport({
          exportType: String(bv?.exportType ?? "后台导出报表"),
          ...range,
          fields: String(bv?.fields || "聚合指标"),
          piiLevel: String(bv?.piiLevel ?? "无隐私信息"),
          maskPolicy: "NONE",
          recipient: String(bv?.recipient ?? "未指定"),
          ticket: String(bv?.ticket ?? "L5-EXPORT"),
        }, reason);
      } catch (error) {
        // 结果未知仍交给外壳关框、重读、提示（l-view）；这里只在页面上方留一条核对提示（决定 B4-PD02，不做 R1）。
        if (isLOutcomeUnknownError(error)) setOutcome({ kind: "summary-unknown" });
        throw error;
      }
      await ctx.reloadBi?.();
      ctx.toast(`已生成：${summary} · 可在下方任务列表下载`);
      setOutcome({ kind: "summary-done", text: `${exportTypeText(String(bv?.exportType ?? ""))} · ${range.timeRange} · 用途 ${bv?.recipient}` });
    },
  });
  const i5Name = pageName(I5_PAGE, "法律条款与风险披露");
  const requestRegulatoryReport = () => {
    const templates = regulatoryOptions?.templates ?? [];
    const disclosures = regulatoryOptions?.disclosures ?? [];
    if (templates.length === 0 || disclosures.length === 0) {
      toast(regulatoryError || `「${i5Name}」里还没有 7 章齐全的当前版本`);
      return;
    }
    const disclosureValues = disclosures.map((item) => `${item.jurisdictionCode}|${item.disclosureVersion}`);
    ctx.openActionConfirm({ briefKind: "export",
      action: "生成当前披露快照",
      title: "生成当前披露快照",
      detail: <>按模板汇总所选地区的数据生成报告，不含单个用户明细；所选版本要是当前生效、7 章齐全的。</>,
      effect: <StatusTag tone="progress" filled>立即生成</StatusTag>,
      statedBrief: {
        impact: "生成一份汇总报告放进任务列表，立即可下载；不改披露版本、不通知用户、不改业务数据。",
        check: "核对地区和版本是不是要报送的那一份；报告期间只写进报告的说明行，不按它筛数据。",
      },
      facts: (
        <Facts>
          <Fact k="报告里有什么">所选地区当前版本的七章完整性、确认进度、拦截数，加模板对应的汇总<Explain label="报告里有什么" content={<><p>三个模板共有：披露章节、影响用户、确认进度、被拦截用户、此前的报表导出次数（操作记录里的，不等于这页任务列表）、应急预案执行数。</p><p>提现发放、反洗钱模板：再加储备、应付款、覆盖率、24 小时净流量、提现队列和账单行数。</p><p>适用地区专项模板：再加设备、算力任务、团队关系、佣金和以旧换新，按本月、全部阶段算。</p><p>财务和账单是全平台的数，不按地区和报告期间筛。缺的数在文件里写 UNAVAILABLE，不估算。</p></>} /></Fact>
        <Fact k="个人信息">不含单个用户明细</Fact>
        <Fact k="地区和版本">「{i5Name}」当前生效的设置<Explain label="地区和版本" content="生成时所选版本已不是当前版本，或不再 7 章齐全，会被拒。" /></Fact>
        <Fact k="去哪下载">下面任务列表，生成后立即可下载</Fact>
      </Facts>
    ),
    confirmLabel: "确认生成",
    reasonPlaceholder: "写报送对象和依据，例如：季度监管报送工单号",
      reasonMin: 8,
      reasonMax: 200,
      businessForm: {
        kind: "multi-field",
        fields: [
          { key: "templateCode", label: "报告模板", inputKind: "select", current: templates[0].code, options: templates.map((item) => item.code), optionLabels: Object.fromEntries(templates.map((item) => [item.code, item.label])) },
          { key: "jurisdictionVersion", label: "适用地区 / 披露版本", inputKind: "select", wide: true, current: disclosureValues[0], options: disclosureValues, optionLabels: Object.fromEntries(disclosures.map((item) => [`${item.jurisdictionCode}|${item.disclosureVersion}`, `${item.jurisdictionName} (${item.jurisdictionCode}) · ${item.disclosureVersion} · ${item.chapterCount}章`])) },
          { key: "period", label: "报告期间", placeholder: "如 2026-07 / 2026-Q3", explain: "只写进报告的说明行，不按它筛财务、运营和账单数据。" },
          { key: "recipient", label: "接收机构 / 用途", placeholder: "如 合规团队 / 监管报送", explain: "会写进操作记录。" },
          { key: "ticket", label: "业务工单", placeholder: "如 99105-L5-REG-001", explain: "会写进操作记录。" },
        ],
      },
      run: async (reason, _value, business) => {
        requireNewExport("regulatory");
        const [jurisdictionCode, disclosureVersion] = String(business?.jurisdictionVersion ?? "").split("|", 2);
        const shown = `${templates.find((item) => item.code === String(business?.templateCode ?? ""))?.label ?? String(business?.templateCode ?? "")} · ${jurisdictionCode} ${disclosureVersion} · 期间 ${String(business?.period ?? "")}`;
        try {
          await lBiActions.createRegulatoryReport({
            templateCode: String(business?.templateCode ?? ""),
            period: String(business?.period ?? ""),
            jurisdictionCode,
            disclosureVersion,
            recipient: String(business?.recipient ?? ""),
            ticket: String(business?.ticket ?? ""),
          }, reason);
        } catch (error) {
          // 结果未知仍交给外壳关框、重读、提示；页面上方留一条核对提示（决定 B4-PD02）。
          if (isLOutcomeUnknownError(error)) setOutcome({ kind: "reg-unknown", text: shown });
          throw error;
        }
        await ctx.reloadBi?.();
        toast("当前披露快照已生成，可在下方任务列表下载");
        setOutcome({ kind: "reg-done", text: shown });
      },
    });
  };

  /* ---------------- 新建导出：三种去向不同的出口 ---------------- */
  // 没有权限不显示按钮（OP-124、ST-39）；有权限但现在做不了才禁用并写原因（OP-126）。
  const disclosures = regulatoryOptions?.disclosures ?? [];
  const regulatoryBlocked = createBlocked ?? (regulatoryLoading ? "正在加载可用的披露版本"
    : regulatoryError ? "披露版本读取失败，暂时不能生成"
    : disclosures.length === 0 ? `「${i5Name}」里还没有 7 章齐全的当前版本` : undefined);
  const linkTo = (path: string, fallback: string) => reach(path)
    ? <Link className="rd-link" href={path}>{pageName(path, fallback)}</Link>
    : <>「{pageName(path, fallback)}」</>;
  const createPanel = (
    <div ref={createRef} className="l5-anchor">
      <Panel title={<span tabIndex={-1} data-l5-focus="">新建导出</span>} explainLabel="新建导出" sub="三种出口，去向不同"
        explain={<><p>汇总和当前披露快照生成后进上面的任务列表，直接可下载；8 类账单确认后浏览器直接下载，不进任务列表。三种都要填理由并写进记录。</p><p>{canSelectMasking ? "8 类账单可以选完整或脱敏，脱敏时隐藏用户编码，业务编号里代表这位用户的那段也隐藏，其余原样。" : "8 类账单隐藏用户编码，业务编号里代表这位用户的那段也隐藏，其余原样。"}</p><p>资金明细在 {linkTo(L3_PAGE, "财务报表")} 提交，团队关系明细在 {linkTo(L4_PAGE, "设备、任务与团队报表")} 提交，提交后都能在任务列表下载。</p></>}>
        <div className="l5-create">
          <article className="l5-create-card" aria-labelledby="l5-create-agg">
            <div className="l5-create-head"><h3 id="l5-create-agg">汇总数据</h3><Explain label="汇总数据是什么" content="关键指标、转化与留存、财务、运营四类汇总，不含个人信息。创建那一刻取数，以后下载还是那一刻的数。" /></div>
            <RouteFacts rows={[["进任务列表", "进"], ["拿到文件", "生成后在任务列表下载", true]]} />
            {canExportSummary && <p className="l5-create-types">这个账号能导：{aggregateNames(exportTypes)}</p>}
            {canExportSummary && createBlocked && <p className="l5-create-types">{createBlocked}</p>}
            {canExportSummary && <div className="l5-create-foot"><Button icon={<FileSpreadsheet size={14} aria-hidden />} disabledReason={createBlocked} onClick={newExport}>导出汇总数据</Button></div>}
          </article>
          <article className="l5-create-card" aria-labelledby="l5-create-reg">
            <div className="l5-create-head"><h3 id="l5-create-reg">当前披露快照</h3><Explain label="当前披露快照是什么" content={`按「${i5Name}」当前生效的版本，生成给监管看的汇总报告，不含单个用户明细。`} /></div>
            <RouteFacts rows={[["进任务列表", "进"], ["拿到文件", "生成后在任务列表下载", true]]} />
            {ctx.canGenerateRegulatory && createBlocked && <p className="l5-create-types">{createBlocked}</p>}
            {!createBlocked && regulatoryLoading && <BlockState compact state="loading" title="正在加载可用的地区和版本…" />}
            {!createBlocked && !regulatoryLoading && regulatoryError && <BlockState compact state="error" title="披露版本加载失败" detail={regulatoryError} onRetry={() => void ctx.reloadBi?.()} />}
            {!createBlocked && !regulatoryLoading && !regulatoryError && disclosures.length === 0 && <p className="l5-create-types">还没有 7 章齐全的当前版本，到「{i5Name}」发布后再来</p>}
            {!createBlocked && !regulatoryLoading && !regulatoryError && disclosures.length > 0 && (
              <Fold inset title="可用地区" summary={`${disclosures.length} 个`}>
                <ul className="l5-disclosures" aria-label="可用的地区和版本">
                  {disclosures.map((item) => (
                    <li key={`${item.jurisdictionCode}-${item.disclosureVersion}`}>
                      <span className="l5-strong">{item.jurisdictionName} ({item.jurisdictionCode})</span>
                      <span data-mono="">{item.disclosureVersion}</span>
                      <span className="l5-weak">{item.chapterCount} 章 · 适用 {item.countryCodes.join(" / ") || "地区级"} · 发布 {item.publishedAt || "见「风险披露」"}</span>
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
            {ctx.canGenerateRegulatory && <div className="l5-create-foot"><Button icon={<ScrollText size={14} aria-hidden />} disabledReason={regulatoryBlocked} onClick={requestRegulatoryReport}>生成当前披露快照</Button></div>}
          </article>
          <article className="l5-create-card" aria-labelledby="l5-create-ledger">
            <div className="l5-create-head"><h3 id="l5-create-ledger">8 类账单明细</h3><Explain label="8 类账单明细是什么" content={<><p>兑换、充值、提现、收益、团队奖励、退款、奖励、购买，全平台所有时间。</p><p>{canSelectMasking ? "可以选完整或脱敏，默认完整：完整时用户编码和业务编号写原值；脱敏时用户编码只保留首尾字符，业务编号里代表这位用户的那段也一样。" : "用户编码只保留首尾字符，业务编号里代表这位用户的那段也一样。"}不导出昵称、备注。要按日期、用户筛，到「{ledgerName}」导出。</p></>} /></div>
            <RouteFacts rows={[["进任务列表", "不进"], ["拿到文件", "确认后直接下载 CSV，最多 10 万行", true]]} />
            {ctx.canExportLedger && createBlocked && <p className="l5-create-types">{createBlocked}</p>}
            {ctx.canExportLedger && <div className="l5-create-foot"><Button icon={<ReceiptText size={14} aria-hidden />} disabledReason={createBlocked} loading={ledgerExporting} loadingText="正在导出…" onClick={requestLedgerDownload}>导出 8 类账单明细</Button></div>}
          </article>
        </div>
      </Panel>
    </div>
  );

  if (!data) return (
    <>
      {header}
      {outcomeNotice}
      {ledgerFallback}
      <L5RecoveryNotice rows={recoveryRows} />
      {release.dialog}
      <Conclusion state="unknown" icon={ShieldQuestion}>{ctx.biLoading ? "导出任务：正在加载" : ctx.biError ? "导出任务：读取失败，暂时看不到任务状态" : "导出任务：没有读到数据"}</Conclusion>
      {ctx.biLoading
        ? <BlockState state="loading" title="正在加载导出任务、统计和规则…" detail={canCreateSomething ? createBlocked : undefined} />
        : ctx.biError
          ? <BlockState state="error" title="导出数据加载失败" detail={`${ctx.biError} 创建和下载先关着。`} onRetry={() => void ctx.reloadBi?.()} />
          : <BlockState state="empty" title="这次没有读到导出数据" detail="请重新加载；仍然没有，请把情况告诉技术同事。" onRetry={() => void ctx.reloadBi?.()} />}
      {canCreateSomething && createPanel}
    </>
  );

  const summaryRaw = rec(data.summary);
  const L5_STATS = {
    total: num(summaryRaw.totalReports, rows<LExportTask>(data.exportTasks).length),
    ready: num(summaryRaw.readyReports),
    sensitive: num(summaryRaw.sensitiveReports),
    pending: num(summaryRaw.pendingConfirm),
    legacyReadyWithoutSnapshot: num(summaryRaw.legacyReadyWithoutSnapshot),
  };
  const EXPORT_TASKS = taskPage?.records ?? [];
  const MASK_RULES = rows<MaskRule>(data.maskRules);
  const EXPORT_PARAMS = rows<ExportParam>(data.exportParams);
  // 只换显示：「名称 / 范围」的名称用任务表的叫法，范围按任务表同一种写法翻成人话。
  const AUDIT_ROWS = auditLoading || auditError ? [] : auditRows.map((row) => ({ ...row, what: row.what.replace(/^(.+?) \/ (.+)$/, (_, label: string, scope: string) => `${label === "财务聚合" && row.pii ? row.maskingPolicy === "NONE" || row.maskingPolicy === "DECRYPTED" ? "资金明细" : "脱敏资金明细" : AUDIT_LABEL[label] ?? label} / ${reportScopeText(scope)}`) }));
  const CROSS_MODULE_BLOCKERS = rows<{ code: string; label: string; status: string; reason: string }>(data.crossModuleBlockers);
  const effSt = (t: LExportTask): string => t.st.toUpperCase();
  const effActs = (t: LExportTask): LExportTask["acts"] => t.acts;
  const visibleTasks = EXPORT_TASKS;
  const taskPageSize = taskPage?.pageSize ?? taskSize.pageSize;
  const taskTotal = taskPage?.total ?? visibleTasks.length;
  const taskPages = l5PageCount(taskTotal, taskPageSize);
  // 重新发起由操作者填理由（OP-115 L5-A05），理由原样传进请求；结果未知后「按原操作重试」沿用已存的那条命令，不再问理由（OP-94）。
  // 上次重新发起被拒、或查到没执行而解除记录时，再开确认框带上上次填的理由（只在这个页面里记着）。
  const requestRetry = (t: LExportTask) => ctx.openActionConfirm({ briefKind: "export",
    action: "重新发起导出任务",
    title: `重新发起 · ${taskTitle(t, exportTypeText)}`,
    detail: "",
    effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
    statedBrief: {
      impact: "用原来那份文件把这份任务改回可下载，不重新取数。",
      check: "核对任务和范围是不是要重新发起的那一份。",
    },
    facts: (
      <Facts>
        <Fact k="任务">{taskTitle(t, exportTypeText)}</Fact>
        <Fact k="任务号"><span data-mono="">{t.id}</span></Fact>
        <Fact k="范围">{reportScopeText(t.scope, t.reportType)}</Fact>
        <Fact k="现在">{taskStatus(t).label}</Fact>
        {/* 重新发起用原来那份快照，模式也跟原文件走，不在这里选；要换模式请新建导出（PRD 通则「原操作和原文件」）。 */}
        {t.pii && <Fact k="个人信息">含隐私 · {taskMaskText(t)}，沿用原文件的模式</Fact>}
      </Facts>
    ),
    initialReason: rerunReasons.current[t.id],
    confirmLabel: "确认重新发起",
    reasonPlaceholder: "写为什么要重新发起，例如：原文件过期，周报还要用",
    reasonMin: 8,
    reasonMax: 200,
    run: async (reason) => {
      try {
        await sendTaskRerun(t, reason);
        delete rerunReasons.current[t.id];
      } catch (error) {
        // 结果未知不是失败：不在框里写成红色错误（VS-107），关框，由页面上方「结果未知」那一条接着管（OP-81、OP-93）。
        if (!(error instanceof OutcomeUnknownError)) {
          rerunReasons.current[t.id] = reason;
          throw error;
        }
        ctx.closeActionConfirm?.();
        toast(displayAdminError(error));
      }
    },
  });
  const l3Name = pageName(L3_PAGE, "财务报表");
  const downloadTask = async (t: LExportTask) => {
    const isCurrent = captureFinanceExportSession();
    const availability = taskActionAvailability(t);
    if (!availability.download.allowed) {
      const error = availability.access ? "PERMISSION_DENIED" : availability.download.reason === "GRANT_UNKNOWN" ? "L4_TREE_GRANT_UNKNOWN" : "L5_TASK_STATE_CHANGED";
      throw new Error(formatAdminApiError(error, error));
    }
    const policy = taskMaskingPolicy(t);
    const financePolicy = isFinanceDetailTask(t) && (policy === "MASKED" || policy === "NONE") ? policy : undefined;
    let file: { blob: Blob; fileName: string } | undefined;
    try {
      if (financePolicy) {
        const detail = await fetchL5ExportTask(t.id);
        assertFinanceExportSession(isCurrent);
        if (financeRerunMaskingConflict(t, detail)) {
          throw new FinanceExportModeError("conflict", formatAdminApiError("L5_DOWNLOAD_MASKING_CONFLICT", "L5_DOWNLOAD_MASKING_CONFLICT"));
        }
        if (!matchesFinanceRerunSnapshot(t, detail)) {
          throw new Error(formatAdminApiError("L5_TASK_STATE_CHANGED", "L5_TASK_STATE_CHANGED"));
        }
      }
      file = isNetworkTree(t)
        ? await downloadL4NetworkSnapshot(t.id, isL4NetworkMaskingPolicy(policy) ? policy : undefined)
        : await ctx.biActions?.downloadReport(t.id, financePolicy);
    } catch (error) {
      if (!isCurrent()) return;
      if (isUnmaskedFinanceExportForbidden(error)) refreshMaskingOptions(isCurrent);
      if (error instanceof FinanceExportModeError) setTaskDownloadMasking(current => ({ ...current, [t.id]: error.maskingStatus }));
      throw error;
    }
    assertFinanceExportSession(isCurrent);
    if (!file || !file.blob.type.toLowerCase().includes("text/csv")) throw new Error(formatAdminApiError("L5_DOWNLOAD_RESPONSE_INVALID", "L5_DOWNLOAD_RESPONSE_INVALID"));
    setTaskDownloadMasking(current => {
      const next = { ...current };
      delete next[t.id];
      return next;
    });
    downloadBlob(file.blob, file.fileName);
    toast(`${t.id} 开始下载`);
  };
  /* ---------------- 结论和四个数 ---------------- */
  const pending = L5_STATS.pending;
  const selectedFilter = L5_TASK_FILTERS.find(item => item.value === filterStatus)!;
  const readyFilterSelected = filterStatus === "READY";
  const selectFilter = (next: L5TaskFilter) => {
    setFilterStatus(next);
    setTaskPageNum(1);
    toast(`任务列表筛选:${L5_TASK_FILTERS.find(item => item.value === next)?.label}`);
  };
  const toggleReadyFilter = () => {
    selectFilter(filterStatus === "READY" ? "" : "READY");
    setRefTab("tasks");
    requestAnimationFrame(() => scrollTo(listRef.current));
  };
  // 旧后端没有失败总数，才从概览任务里数，没读全时写「至少」。
  const overviewTasks = rows<LExportTask>(data.exportTasks);
  const failedTasks = overviewTasks.filter((t) => t.supported && t.st === "FAILED");
  const overviewTotal = num(rec(data.reports).total, overviewTasks.length);
  const reportedFailed = typeof summaryRaw.failedReports === "number" ? summaryRaw.failedReports : undefined;
  const failedCount = reportedFailed ?? failedTasks.length;
  const showLowerBound = reportedFailed === undefined && overviewTotal > overviewTasks.length;
  // 和任务表一样：有这类报表的权限才看得到「重新发起」。
  const failedRetry = failedTasks.filter(t => taskActionAvailability(t).rerun.allowed).length;
  // 数据导出不审批：改规则前提交、后端还没放行的旧任务只说明，不要人处理（B173 交付后不再出现）。
  const conclusion = failedCount > 0
    ? <Conclusion state="danger"
        hint={failedCount !== failedTasks.length ? "在下方任务列表查看失败任务和可用操作。"
          : failedRetry === failedTasks.length ? "原文件还在，在下面任务列表点「重新发起」。"
            : failedRetry === 0 ? "不能重新发起，要重新导出一份。"
            : "有「重新发起」的用原文件改回可下载，其余要重新导出一份。"}
        explainTitle="为什么是「至少」"
        explain={showLowerBound ? `页面只读到 ${overviewTasks.length} 份任务（共 ${overviewTotal} 份），其中 ${failedTasks.length} 份生成失败，没读到的可能还有。` : undefined}>
        {showLowerBound ? "至少" : ""}有 {failedCount} 份导出生成失败
      </Conclusion>
    : pending > 0
    ? <Conclusion state="neutral" icon={Inbox} hint="系统升级后自动变成可下载，不用处理。">
        有 {pending} 份改规则前提交的导出等待系统放行
      </Conclusion>
    : <Conclusion state="ok" icon={ShieldCheck}>没有要处理的导出</Conclusion>;
  const stats = (
    <ListBand label="导出任务统计" mode="summary" items={[
      {
        key: "ready",
        label: "可下载",
        dot: L5_STATS.ready > 0 ? "ok" : "neutral",
        value: String(L5_STATS.ready),
        unit: "份",
        sub: [
          readyFilterSelected ? "已筛选" : undefined,
          L5_STATS.legacyReadyWithoutSnapshot > 0 ? `另有 ${L5_STATS.legacyReadyWithoutSnapshot} 份没有文件` : undefined,
        ].filter(Boolean).join(" · ") || undefined,
        explain: { label: "可下载的说明", content: "已生成、有文件的任务。链接只给你用，签发后 24 小时内有效。点这格只看已就绪的任务（含没有文件的）。" },
        onSelect: toggleReadyFilter,
        openLabel: `可下载 ${L5_STATS.ready} 份，点击只看已就绪`,
        selected: readyFilterSelected,
      },
      {
        key: "sensitive",
        label: "含隐私任务",
        dot: "neutral",
        value: String(L5_STATS.sensitive),
        unit: "份",
        explain: { label: "含隐私任务的说明", content: "文件里有用户编码这类个人信息（资金明细、团队关系明细）。系统开放完整导出后，只有超级管理员能选完整，其他角色导出的都是脱敏的。" },
      },
      {
        key: "total",
        label: "累计导出任务",
        dot: "neutral",
        value: String(L5_STATS.total),
        unit: "份",
        explain: { label: "累计导出任务的说明", content: "七类导出任务的总数，不分谁创建的；不含 8 类账单直接下载（那个不进任务列表）。" },
      },
    ]} />
  );

  /* ---------------- 导出任务：一张表 ---------------- */
  const rowActions = (t: LExportTask) => {
    const availability = taskActionAvailability(t);
    const acts = availability.financeRerunBlock ? effActs(t).filter(action => action !== "download") : effActs(t);
    const st = effSt(t);
    const canAccessTask = availability.access === undefined;
    const busy = busyTask === t.id;
    const grant = availability.grant;
    const out: ReactNode[] = [];
    if (!t.supported) out.push(<span key="closed" className="l5-weak">这类导出已停用</span>);
    // 有下载或重新发起、但这个账号现在不能做：写为什么（停用的上一行已写）。
    const blockedVerb = acts.includes("download") ? acts.includes("retry") ? "下载或重新发起" : "下载" : acts.includes("retry") ? "重新发起" : undefined;
    const accessBlock = availability.access && taskAccessBlock(t);
    // 模式不符：原任务一直挡着，下一步是到来源页再导出一份（OP-153）。
    if (t.supported && accessBlock && blockedVerb) out.push(<span key="access" className="l5-weak">{accessText[accessBlock](blockedVerb)}{accessBlock === "MASKING_CONFLICT" && `，要文件请到「${isNetworkTree(t) ? pageName(L4_PAGE, "设备、任务与团队报表") : l3Name}」再导出`}</span>);
    // 资金明细重新发起还没核对完：下载收起，就地写原因和下一步（OP-126）；权限原因优先，和 download.reason 同一顺序。
    if (t.supported && !accessBlock && availability.financeRerunBlock && effActs(t).includes("download")) out.push(
      <span key="rerun" className="l5-weak">{availability.financeRerun?.outcome === "MASKING_CONFLICT" ? `重新发起后模式不符，要文件请到「${l3Name}」再导出` : "重新发起结果未知，先在页面上方查询原操作"}</span>,
    );
    if (t.supported && ["READY", "EXPIRED", "FAILED"].includes(st) && !t.snapshotAvailable) out.push(<span key="nofile" className="l5-weak">没有文件，不能下载</span>);
    if (acts.includes("download") && canAccessTask) out.push(
      <Button key="download" size="sm" icon={<Download size={14} aria-hidden />} loading={busy} loadingText="正在下载…"
        disabledReason={grant && !grant.downloadToken ? formatAdminApiError("L4_TREE_GRANT_UNKNOWN", "L4_TREE_GRANT_UNKNOWN") : undefined}
        onClick={() => { setBusyTask(t.id); void downloadTask(t).catch((error) => toast(error instanceof Error ? displayAdminError(error) : "下载失败",
          // 模式不符是没有交付（错误），没确认是这次没下、稍后再试（提醒），CP-70。其余照旧按文字判断。
          error instanceof FinanceExportModeError ? error.maskingStatus === "conflict" ? "error" : "warn" : undefined)).finally(() => setBusyTask(null)); }}>下载</Button>,
    );
    if (acts.includes("retry") && canAccessTask) out.push(
      <Button key="retry" size="sm" icon={<RotateCcw size={14} aria-hidden />} loading={busy} loadingText="正在发起…"
        disabledReason={!recoveryIds.has(t.id) ? undefined : availability.financeRerun?.outcome === "MASKING_CONFLICT" ? "重新发起后模式不符，不能再重新发起" : "结果未知，先在页面上方查询原操作"}
        onClick={() => requestRetry(t)}>重新发起</Button>,
    );
    if (out.length === 0) out.push(<span key="none" className="l5-weak">—</span>);
    return <span className="l5-row-actions">{out}</span>;
  };
  const listState = taskLoading || (!taskPage && !taskError) ? "loading" : taskError ? "error" : "ready";
  const taskPanel = (
    <div ref={listRef} className="l5-anchor">
      <Panel title={<span tabIndex={-1} data-l5-focus="">导出任务</span>} explainLabel="导出任务"
        sub={taskPage ? `共 ${taskTotal} 份 · 每页 8 份${visibleTasks.some((t) => reportScopeParts(t.scope, t.reportType).sub) ? ` · 时间为${businessZone().label}` : ""}` : undefined}
        explain={<>
          <p>各报表页和这页创建的导出都在这里，提交后就能下载。</p>
          <p>资金明细在「{l3Name}」提交，在这里下载。团队关系明细在「{pageName(L4_PAGE, "设备、任务与团队报表")}」提交，当场下载，这里也能下载。</p>
          <p>失败或过期的任务有原文件时可以「重新发起」：用原来那份文件，不重新取数。</p>
        </>}>
        <div className="l5-list-tools">
          <Segments<L5TaskFilter> label="导出任务状态筛选" value={filterStatus} items={L5_TASK_FILTERS} onChange={selectFilter} />
        </div>
        {taskError && <BlockState state="error" title="导出任务加载失败，不显示旧列表" detail={`${taskError} 可以换个状态再读，或点页头「刷新」。`} />}
        {!taskError && (
          <>
            <Table label="导出任务" data-tight="">
              <thead><tr><Th>导出内容</Th><Th>范围</Th><Th>内容和脱敏</Th><Th align="right">行数</Th><Th>状态</Th><Th align="right" sticky="end">操作</Th></tr></thead>
              <tbody>
                {listState === "loading" && <TableLoading columns={6} rows={4} />}
                {listState === "ready" && visibleTasks.map((t) => {
                  // 资金明细重新发起还没核对完：名字和模式按冻结的申请写，列表上的模式不作数（和页面上方那一行同名）。
                  const rerun = taskActionAvailability(t).financeRerun;
                  // 创建后被挡的（模式没确认或不符）：模式没确认的名字和模式列都不写死脱敏（DT-14）。
                  const block = taskActionAvailability(t).access;
                  const held = block === "MASKING_CONFLICT" || block === "MASKING_UNCONFIRMED" ? block : undefined;
                  const title = rerun ? taskTitle({ ...t, maskingPolicy: rerun.requestedPolicy }, exportTypeText) : taskTitle(t, exportTypeText, held === "MASKING_UNCONFIRMED");
                  return (
                    <Tr key={t.id}>
                      <Td><Cell main={title} sub={<span data-mono="">{t.id}</span>} title={`${title} · ${t.id} · ${taskSource(t)}`} /></Td>
                      <Td className="l5-scope"><ScopeCell scope={t.scope} reportType={t.reportType} /></Td>
                      <Td grow><Cell main={fieldsText(t)} sub={`${t.pii ? "含隐私 · " : ""}${rerun ? requestedPolicyText(rerun.requestedPolicy) : held === "MASKING_UNCONFIRMED" ? "模式未确认" : taskMaskText(t)}`} title={fieldsText(t)} /></Td>
                      <Td align="right"><Cell num main={rowsText(t.rows)} /></Td>
                      <Td><TaskStatusTag task={t} unknown={recoveryIds.has(t.id)} rerun={rerun?.outcome} held={held} /></Td>
                      <Td align="right" sticky="end" data-fit="">{rowActions(t)}</Td>
                    </Tr>
                  );
                })}
                {listState === "ready" && visibleTasks.length === 0 && (
                  <TableMessage columns={6}>{filterStatus === "" ? "还没有导出任务" : `没有「${selectedFilter.label}」的任务`}</TableMessage>
                )}
              </tbody>
            </Table>
          </>
        )}
        {taskPage && (
          <div className="rd-pager" data-list-pager="" data-list-label="导出任务管理">
            <span className="rd-pager-range">第 {taskPageNum} / {taskPages} 页 · 共 {taskTotal} 条</span>
            <div className="rd-pager-tools">
              <Button size="sm" aria-label="导出任务 上一页" disabled={!taskPage || taskPageNum <= 1 || taskLoading} onClick={() => setTaskPageNum((p) => Math.max(1, p - 1))}>上一页</Button>
              <Button size="sm" aria-label="导出任务 下一页" disabled={!taskPage || taskPageNum >= taskPages || taskLoading} onClick={() => setTaskPageNum((p) => Math.min(taskPages, p + 1))}>下一页</Button>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );

  /* ---------------- 参考：导出规则、字段脱敏、导出记录 ---------------- */
  const refTabs = [
    { value: "tasks" as const, label: "导出任务" },
    { value: "rules" as const, label: "导出规则" },
    { value: "masks" as const, label: "脱敏规则" },
    // 页签上的数是记录总数，不是要处理的事：弱色，不用橙黄（PG-52、VS-26）。
    { value: "audit" as const, label: "导出记录", count: auditLoading ? undefined : auditError ? "—" : AUDIT_ROWS.length, countTone: "neutral" as const },
  ];
  const reference = (
    <div className="l5-ref">
      <PageTabs<RefTab> label="导出任务、规则和记录" value={refTab} items={refTabs} onChange={setRefTab} ids={refIds} />
      {refTab === "tasks" && <div {...refIds.panel("tasks")} className="l5-ref-main">{taskPanel}{createPanel}</div>}
      {refTab === "rules" && (
        <Panel {...refIds.panel("rules")} title="导出规则" sub="固定规则，不能在这页改">
          <dl className="l5-params">
            {EXPORT_PARAMS.map((p) => (
              <div key={p.k}>
                <dt>{p.k}</dt>
                <dd><span className="l5-strong">{operatorCopyText(p.v)}</span><Explain label={`${p.k}的说明`} content={p.s} /></dd>
              </div>
            ))}
            {CROSS_MODULE_BLOCKERS.map((item) => (
              <div key={item.code}>
                <dt>{item.label}</dt>
                <dd><StatusTag tone={item.status === "BLOCKED" ? "danger" : "warn"} icon={Ban}>{item.status === "BLOCKED" ? "已禁止" : "暂未开放"}</StatusTag><span className="l5-weak">{item.reason}</span></dd>
              </div>
            ))}
          </dl>
          {CROSS_MODULE_BLOCKERS.length === 0 && <Notice tone="warn" title="禁止项没有读到">解密导出一律按关闭处理。</Notice>}
        </Panel>
      )}
      {refTab === "masks" && (
        <Panel {...refIds.panel("masks")} title="脱敏规则" sub={`${MASK_RULES.length} 项信息 · 固定规则`}
          explain="手机号、银行卡、地址和证件这些原文都不能导出，也没有审批解密的办法。">
          <MaskRuleTable rules={MASK_RULES} />
        </Panel>
      )}
      {refTab === "audit" && (
        <Panel {...refIds.panel("audit")} title="导出记录" sub={`最近 50 条 · 时间为${businessZone().label}`}
          explain={<><p>系统记下的导出：汇总、当前披露快照、8 类账单、团队树明细和用户名单导出，和「{pageName(AUDIT_PAGE, "操作记录与审批")}」是同一份记录。</p><p>只读，这页不写核查结果；「下载」一列只说明已记录，不能从这里下载文件。每次下载文件的记录不在这里，到「{pageName(AUDIT_PAGE, "操作记录与审批")}」查。</p></>}
          actions={auditError ? <Button size="sm" icon={<RefreshCw size={14} aria-hidden />} onClick={() => void ctx.reloadBi?.()}>重新加载</Button> : undefined}>
          <AuditTable rows={AUDIT_ROWS} loading={auditLoading} error={auditError} />
        </Panel>
      )}
    </div>
  );

  return (
    <>
      {header}
      {outcomeNotice}
      {ledgerFallback}
      <L5RecoveryNotice rows={recoveryRows} />
      {release.dialog}
      {conclusion}
      {stats}
      {reference}
    </>
  );
}

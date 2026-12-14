"use client";
import { permName } from "@/lib/admin/rbac-labels";
import { eCommandClosureOffer, eCommandClosureRequests } from "@/lib/admin/e-command-investigation";

/**
 * J3 · 篡改防御监控（看板页）。安全和风控同事在这页看系统拦下了多少次篡改请求、集中在哪些接口、
 * 哪些账户达到告警阈值、告警有没有送到风险评分（K4）和风险提醒（B5）。处置不在本页：账户行只跳
 * C2 账户操作和 K1 多账户风险排查。本页的写入口是导出脱敏报表（带审计的只读导出）和修改告警设置（直接生效）。
 * 配置和报表各自保存原请求；报表恢复不锁告警设置。
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import {
  ArrowDown, ArrowUp, CalendarDays, ChartColumn, Check, CircleHelp, CircleSlash, Download, Gauge, ListChecks,
  RefreshCw, Route, ShieldAlert, ShieldCheck, SlidersHorizontal, TriangleAlert, UsersRound,
} from "lucide-react";
import {
  BarList, BlockState, Button, Cell, ChartReadout, ColumnChart, Conclusion, DiffField, Explain, Fact, Facts, Field, FilterBar, Fold, ListBand, ListTime, Modal,
  Notice, NumberInput, PageHeader, Pager, Panel, Segments, StatusTag, Table, TableMessage, Td, Textarea, Th, Tr, type ListBandItem,
} from "@/app/components/rd";
import type { JCtx } from "./types";
import { isConfirmedNonExecution, rebaseTerminalDraft, useTerminalDrafts, type TerminalDraft } from "@/lib/admin/use-terminal-drafts";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { useReach } from "@/lib/nav/use-reach";
import {
  getJ3LegacyCommand, getJ3PendingCommand, getJ3ReportAttempt, getJ3ReportReleaseSnapshot, isEmergencyOutcomeUncertain,
  isJ3ExportMaskingForbidden, isJ3ExportSessionCurrent, jEmergencyRecovery, jEmergencyRetryBlocked, J3ReportMaskingConflictError,
  queryJ3Command, releaseJ3ReportAfterReview, retryJ3Command, retryJ3Report, settleJ3LegacyCommand,
} from "@/lib/admin/j-client";
import { fetchExportMaskingOptions, type ExportMasking } from "@/lib/admin/export-masking";
import { announcePermissionDenied, isPermissionDenied } from "@/lib/admin/operation-confirm-error";
import { checkFundCommand, fundCommandSettled, fundInvestigationAccess, type FundCommandRecord, type FundInvestigationOutcome } from "@/lib/admin/fund-command-investigation";
import { FundRecoveryPanel, fundRecoveryStatus, RECOVERY_INTRO, type FundRecoveryRow } from "../fund-command-check";
import { rejectedTag, replayRejectedStatus, useVerifiedRelease, VerifiedReleaseButton } from "../verified-release";
import { frozenNextStep, frozenTitle, RETRY_REJECTED_STATUS, RETRY_REJECTED_TEXT } from "@/lib/admin/retry-rejected";
import { createMaskingChoice, ExportMaskingChoiceField, ExportMaskingFallbackNotice, MaskingText } from "@/app/components/export-masking-choice";
import { SettledLine, receiptFact, recoveryTitle } from "../recovery-panel";
import { CommandClosureModal, } from "../e-tabs/e-command-check";
import { SETTLED_OTHER, SETTLED_TEXT, processedStatus } from "./j-recovery-copy";
import type { J3PendingCommand, TamperAccount, TamperAlertConfig, TamperOverview, TamperReport } from "@/lib/admin/j-client";
import { downloadJ3ReportFile } from "@/lib/admin/j3-report-download";
import { createSlotAttemptStore, isRetryExpired, RETRY_EXPIRED_TEXT, type SlotAttemptRecord } from "@/lib/admin/pending-mutation-store";
import { displayAdminError } from "@/lib/admin/error-messages";
import { businessClock, businessStamp, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";

/** Old page records lack expected values: retain them for read-only investigation, never resend them. */
const commandAttempt = createSlotAttemptStore({
  storageKey: "nexion-admin-j3-tamper-commands-v1",
  retainExpiredRecords: true,
});
const ALERT_CONFIG_SLOT = "alert-config";

type J3Window = "24h" | "7d" | "30d";
const WINDOWS: readonly J3Window[] = ["24h", "7d", "30d"];
/** 时间范围在页面上的叫法：标题、统计和导出都用这一套。 */
const WINDOW_TEXT: Record<J3Window, string> = { "24h": "近 24 小时", "7d": "近 7 天", "30d": "近 30 天" };
const WINDOW_SPAN: Record<J3Window, string> = { "24h": "24 小时", "7d": "7 天", "30d": "30 天" };
const PREVIOUS_SPAN: Record<J3Window, string> = { "24h": "前一个 24 小时", "7d": "前一个 7 天", "30d": "前一个 30 天" };

/** 后端登记的 10 类拦截接口（TamperCoverageRegistry）。接口返回的中文名优先，这张表只给还没有拦截记录的接口配中文。 */
const PATH_NAMES: Record<string, string> = {
  free_trial_state: "试用状态篡改",
  risk_disclosure_ack: "风险披露确认篡改",
  two_factor_state: "两步验证状态篡改",
  product_phase_override: "产品阶段覆盖",
  device_slot_cap: "设备槽位上限篡改",
  dev_seed_state: "设备开发种子篡改",
  otp_verification: "验证码校验绕过",
  bill_client_push: "客户端账单伪造",
  client_minted_id: "客户端业务 ID 伪造",
  charge_fail_rate: "扣款成功率篡改",
};

const num = (value: number | null) => value?.toLocaleString("en-US") ?? "—";
/** 报表实际是哪种：完整只认 NONE；要了完整却没确认的不写模式（PRD 通则「核对实际结果」）。没要完整时报表本身已校验是脱敏。 */
const reportModeText = (report: TamperReport) => report.masking === "NONE" ? "完整" : report.maskingFallback && report.masking !== "MASKED" ? "" : "脱敏";

function j3ErrorText(error: unknown) {
  return error instanceof Error ? displayAdminError(error) : "操作失败，请刷新页面后重试。";
}

type SavedConfig = { threshold: number; feedK4: boolean; reason: string; createdAt: number; expiresAt: number; command?: J3PendingCommand; legacy?: { record: SlotAttemptRecord; store: "emergency" | "page" } };

function readSavedConfig(): SavedConfig | null {
  const command = getJ3PendingCommand();
  if (command) return { ...command.tamper.input, createdAt: command.createdAt, expiresAt: command.expiresAt, command };
  const emergencyRecord = getJ3LegacyCommand();
  const record = emergencyRecord ?? commandAttempt.list().find((row) => row.fingerprint === ALERT_CONFIG_SLOT);
  if (!record) return null;
  try {
    const input = JSON.parse(record.inputFingerprint) as { threshold?: unknown; feedK4?: unknown; reason?: unknown };
    if (typeof input.threshold !== "number" || typeof input.feedK4 !== "boolean") return null;
    return { threshold: input.threshold, feedK4: input.feedK4, reason: typeof input.reason === "string" ? input.reason : "", createdAt: record.createdAt, expiresAt: record.expiresAt,
      legacy: { record, store: emergencyRecord ? "emergency" : "page" } };
  } catch {
    return null;
  }
}

const feedText = (feedK4: boolean) => (feedK4 ? "计入" : "不计入");

/** 恢复列表的一行：有原来的值写「从…改成…」，旧记录没存原来的值只写改成什么。 */
function savedChange(saved: SavedConfig) {
  const input = saved.command?.tamper.input;
  if (!input) return `告警阈值改成 ${saved.threshold} 次 / 24 小时，风险评分${feedText(saved.feedK4)}（原来的值没存）`;
  const parts = [
    input.expectedThreshold !== input.threshold ? `告警阈值 ${input.expectedThreshold} → ${input.threshold} 次 / 24 小时` : `告警阈值仍是 ${input.threshold} 次 / 24 小时`,
    input.expectedFeedK4 !== input.feedK4 ? `风险评分${feedText(input.expectedFeedK4)} → ${feedText(input.feedK4)}` : `风险评分仍${feedText(input.feedK4)}`,
  ];
  return parts.join("，");
}

/** 恢复面板一行的标题：只写改了的那一项。 */
function savedTitle(saved: SavedConfig) {
  const input = saved.command?.tamper.input;
  if (!input) return `告警设置 · 阈值改成 ${saved.threshold} 次`;
  const parts = [
    input.expectedThreshold !== input.threshold ? `阈值 ${input.expectedThreshold} → ${input.threshold} 次` : "",
    input.expectedFeedK4 !== input.feedK4 ? `风险评分${feedText(input.expectedFeedK4)} → ${feedText(input.feedK4)}` : "",
  ].filter(Boolean);
  return `告警设置 · ${parts.join("，") || "阈值和风险评分不变"}`;
}

/** 查询、结案都按原记录的出处定位；升级期间没存出处的完整记录按当前账号查，和 queryJ3Command 一致。 */
function investigationRecord(command: J3PendingCommand, adminId: string): FundCommandRecord {
  return { ...command, commandOrigin: command.tamper.commandOrigin
    ?? { originalMethod: "PUT", originalPath: "/api/admin/emergency/tamper/alert-config", readAuthority: "emergency_j3_read", originalAdminId: adminId } };
}

type J3Settled = { key: string; label: string; status: string };

/** 修改框里「查询原操作」没有结论时的一句。 */
function outcomeText(outcome: FundInvestigationOutcome) {
  if ("error" in outcome) return `原结果没查到：${outcome.error}`;
  const status = outcome.receipt?.originalStatus;
  return !status ? "没有查到原修改的记录，查不到不等于没执行。"
    : status === "SUCCEEDED" ? ""
    : status === "PROCESSING" ? "原修改还在执行，稍后再查。"
      : status === "FAILED" ? "系统记录原修改失败了。"
        : "系统也没有结果，需要有调查权限的超级管理员核查结案。";
}

/** 后端小时桶「2026-11-13 14:00」、日桶「2026-11-13」，横轴只写时分或月日。 */
const tickOf = (label: string) => (/^\d{4}-\d{2}-\d{2} /.test(label) ? label.slice(11) : /^\d{4}-/.test(label) ? label.slice(5) : label);
/** 图外读数：近 24 小时保留月日和小时（12-09 16:00），同钟点跨两日分得开；按天保留月日（12-09）。 */
const readoutOf = (label: string) => (/^\d{4}-/.test(label) ? label.slice(5) : label);

export function J3Tamper({ ctx }: { ctx: JCtx }) {
  const { toast, actions, emergency } = ctx;
  const authorities = useAdminAuth((state) => state.session?.authorities ?? []);
  const reach = useReach();
  const canExport = authorities.includes("emergency_j3_export");
  const exportAdminId = useAdminAuth((state) => state.session?.adminId);
  const exportAuthEpoch = useAdminAuth((state) => state.authEpoch);
  const isExportSessionCurrent = () => isJ3ExportSessionCurrent(exportAdminId, exportAuthEpoch);
  const [exportMaskingCapability, setExportMaskingCapability] = useState<{ adminId: number; selectable: boolean; failed?: boolean }>();
  const [exportMaskingRead, setExportMaskingRead] = useState(0);
  const exportMaskingRefreshing = exportMaskingRead > 0 && exportMaskingCapability === undefined;
  const canSelectExportMasking = canExport && exportMaskingCapability?.adminId === exportAdminId && exportMaskingCapability?.selectable === true;
  const exportMaskingAvailable = useRef(canSelectExportMasking);
  exportMaskingAvailable.current = canSelectExportMasking;
  const exportMasked = useRef(false);
  const setExportMasked = (masked: boolean) => { exportMasked.current = masked; };
  const [exportResult, setExportResult] = useState<{
    adminId: number; masking: ExportMasking | undefined; recordMasked: boolean | undefined; maskingFallback: boolean;
  }>();
  useEffect(() => {
    if (!canExport || exportAdminId === undefined) return;
    let active = true;
    void fetchExportMaskingOptions().then(
      options => { if (active) setExportMaskingCapability({ adminId: exportAdminId, selectable: options.has("J3_TAMPER_REPORT") }); },
      () => { if (active) setExportMaskingCapability({ adminId: exportAdminId, selectable: false, failed: true }); },
    );
    return () => { active = false; };
  }, [canExport, exportAdminId, exportMaskingRead]);
  const canConfigure = authorities.includes("emergency_j3_alert_config");
  const canViewK1 = reach("/risk/multi-account", "risk_k1_read");
  const canFreezeC2 = reach("/users/actions", "user_c2_read") && authorities.includes("user_c2_account_freeze");
  const data = emergency.tamper;
  const alert = data?.alertConfig;
  const alertUnavailable = alert?.threshold === null ? j3ErrorText(new Error(alert.unknownReason)) : undefined;
  const window = data?.window ?? "24h";
  const hasData = data?.hasData ?? false;
  const configDrafts = useTerminalDrafts<TerminalDraft<Pick<J3PendingCommand["tamper"]["input"], "threshold" | "feedK4">>>();
  const [configOpen, setConfigOpen] = useState<null | { original: SavedConfig | null }>(null);
  const [exporting, setExporting] = useState(false);
  const [pendingReport, setPendingReport] = useState<{ adminId: number; authEpoch: number; report: TamperReport } | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  useSyncExternalStore(jEmergencyRecovery.subscribe, jEmergencyRecovery.getRevision, jEmergencyRecovery.getRevision);
  const [saved, setSaved] = useState<SavedConfig | null>(null);
  const release = useVerifiedRelease(toast);
  const adminId = useAdminAuth((state) => String(state.session?.adminId ?? ""));
  const [outcomes, setOutcomes] = useState<Record<string, FundInvestigationOutcome>>({});
  const [settled, setSettled] = useState<J3Settled[]>([]);
  const [checking, setChecking] = useState(false);
  const [closing, setClosing] = useState(false);
  const [readAt, setReadAt] = useState<number | null>(null);
  const accountsRef = useRef<HTMLDivElement>(null);
  const originalReport = getJ3ReportAttempt();
  const originalReportRecovery = originalReport ? jEmergencyRecovery.state(originalReport) : undefined;
  const originalReportRetryBlocked = originalReport ? jEmergencyRetryBlocked(originalReport) : undefined;
  const originalReportAuditHref = reach("/platform/audit", "platform_a2_read")
    ? "/platform/audit?domain=J&action=J3_TAMPER_REPORT_EXPORTED" : undefined;
  const [, setReportExpiryTick] = useState(0);
  const originalReportExpiresAt = originalReport?.expiresAt;
  useEffect(() => {
    if (originalReportExpiresAt === undefined || isRetryExpired({ expiresAt: originalReportExpiresAt })) return;
    const timer = setTimeout(() => setReportExpiryTick(tick => tick + 1), originalReportExpiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [originalReportExpiresAt]);
  const retryableReport = canExport && pendingReport?.authEpoch === exportAuthEpoch
    && pendingReport.adminId === exportAdminId && pendingReport.report.window === window
    ? pendingReport.report : null;

  const syncSaved = useCallback(() => setSaved(readSavedConfig()), []);
  useEffect(() => { syncSaved(); }, [syncSaved]);
  useEffect(() => { if (data) setReadAt(Date.now()); }, [data]);
  useEffect(() => {
    if (!saved || isRetryExpired(saved)) return;
    const timer = setTimeout(syncSaved, saved.expiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [saved?.expiresAt, syncSaved]);
  useEffect(() => {
    if (configOpen && !configOpen.original && (ctx.contentLoading || ctx.contentError || alert?.threshold == null || accountLoading)) setConfigOpen(null);
  }, [configOpen, ctx.contentLoading, ctx.contentError, alert, accountLoading]);

  const abandonPendingReport = () => {
    setPendingReport(null);
    toast("已放弃这份报表；下次导出会重新生成。", "info");
  };
  const runReportRequest = async (send: () => Promise<TamperReport>) => {
    setExporting(true);
    let report: TamperReport;
    try {
      report = await send();
    } catch (error) {
      if (!isExportSessionCurrent()) return;
      if (error instanceof J3ReportMaskingConflictError) {
        toast("文件模式和申请不符，这份报表没有交付。原操作留在页面上方，核实后解除。", "warn");
        return;
      }
      if (isJ3ExportMaskingForbidden(error)) {
        exportMaskingAvailable.current = false;
        setExportMaskingCapability(undefined);
        setExportResult(undefined);
        setExportMaskingRead((value) => value + 1);
      }
      if (isEmergencyOutcomeUncertain(error)) {
        toast("没收到确定结果，导出结果未知。原操作留在页面上方，可以按原操作重试。", "warn");
        return;
      }
      throw error;
    } finally {
      setExporting(false);
    }
    if (exportAdminId === undefined || !isExportSessionCurrent()) return;
    setExportResult({ adminId: exportAdminId, masking: report.masking, recordMasked: report.masked, maskingFallback: report.maskingFallback });
    // 服务端已生成报表，后续只重试下载该文件。
    setPendingReport({ adminId: exportAdminId, authEpoch: exportAuthEpoch, report });
    try {
      downloadJ3ReportFile(report);
      setPendingReport(null);
      toast(`报表已生成，开始下载${WINDOW_TEXT[report.window]}的${reportModeText(report)}报表 · ${num(report.eventCount)} 次拦截`, "success");
    } catch (error) {
      toast(`报表已生成，但浏览器没下载成功。可以点「重新下载」，或放弃这份报表 · ${j3ErrorText(error)}`, "error");
    }
  };
  const retryOriginalReport = () => {
    const original = getJ3ReportAttempt();
    if (!original || exporting || !isExportSessionCurrent() || jEmergencyRetryBlocked(original)) return;
    void runReportRequest(() => retryJ3Report(original)).catch(error => {
      if (!isExportSessionCurrent()) return;
      if (isJ3ExportMaskingForbidden(error)) announcePermissionDenied("EXPORT_UNMASKED_FORBIDDEN");
      else if (isPermissionDenied(error)) announcePermissionDenied();
      else toast(j3ErrorText(error), "error");
    });
  };
  const releaseOriginalReport = () => {
    const original = getJ3ReportAttempt();
    if (!original) return;
    const getSnapshot = () => getJ3ReportReleaseSnapshot(original);
    if (!getSnapshot()) return;
    const conflict = !!original.maskingConflict;
    release.ask({
      operation: "导出篡改拦截报表",
      target: conflict ? `${WINDOW_TEXT[original.input.window]}，用户编码脱敏` : WINDOW_TEXT[original.input.window],
      targetLabel: conflict ? "申请的报表" : "时间范围",
      maskingConflict: conflict,
      canReadAudit: !!originalReportAuditHref,
      createdAt: original.createdAt,
      getSnapshot,
      release: () => releaseJ3ReportAfterReview(original),
    });
  };
  const downloadReport = () => {
    if (exporting || !isExportSessionCurrent()) return;
    if (retryableReport) {
      try {
        downloadJ3ReportFile(retryableReport);
        setPendingReport(null);
        toast(`已重新开始下载${WINDOW_TEXT[retryableReport.window]}的${reportModeText(retryableReport)}报表`, "success");
      } catch (error) {
        toast(`报表已生成，但浏览器还是没下载成功。可以再点「重新下载」，或放弃这份报表 · ${j3ErrorText(error)}`, "error");
      }
      return;
    }
    if (getJ3ReportAttempt() || exportMaskingRefreshing || ctx.contentLoading || ctx.contentError || !hasData || alertUnavailable) return;
    setExportMasked(false);
    setExportResult(undefined);
    // 超级管理员每次新开都默认完整（OP-121）；不能选时不出这一组，事实照旧写脱敏规则。
    const choice = canSelectExportMasking ? createMaskingChoice(setExportMasked) : undefined;
    const maskedText = "用户编码只留首字符和末 4 位，比如 U****1234；不含昵称、手机号";
    ctx.openActionConfirm({ briefKind: "export",
      action: `导出 ${window} 报表`,
      title: "导出篡改拦截报表",
      detail: choice ? <>导出{WINDOW_TEXT[window]}的篡改拦截报表，导出会留操作记录。</> : <>导出{WINDOW_TEXT[window]}的篡改拦截报表，用户编码脱敏，导出会留操作记录。</>,
      // 导出不改业务数据，但生成文件、留记录，算写操作（VS-106）。
      effect: <StatusTag tone="progress" filled>直接下载 CSV</StatusTag>,
      facts: (
        <Facts>
          <Fact k="时间范围">{WINDOW_TEXT[window]}（从生成报表的时刻往前算）</Fact>
          <Fact k="内容">各入口的拦截汇总，和这个范围内全部达到告警阈值的账户（不只是当前页）</Fact>
          {choice
            ? <Fact k="导出内容"><MaskingText choice={choice} full="告警账户的用户编码写原值；不含昵称、手机号" masked={maskedText} /></Fact>
            : <Fact k="脱敏">{maskedText}</Fact>}
          <Fact k="上限">达到告警阈值的账户超过 10,000 个时不能导出，请换短一点的时间范围</Fact>
          <Fact k="文件">CSV 文件，确认后由浏览器下载，没有下载链接</Fact>
        </Facts>
      ),
      content: choice && <ExportMaskingChoiceField choice={choice} name="j3-export-masking" legend="告警账户的用户编码" />,
      statedBrief: {
        impact: `只生成一份${choice ? "" : "脱敏"}报表并下载，不改账户、风险评分和告警设置；导出会写一条操作记录。`,
        check: "核对时间范围；理由写清用途或工单号。",
      },
      confirmLabel: "确认导出",
      reasonPlaceholder: "例如：工单号、报表用途",
      reasonMax: 200,
      run: async (reason) => {
        if (!isExportSessionCurrent() || exportMaskingRefreshing || getJ3ReportAttempt()) return false;
        const masked = canSelectExportMasking && exportMaskingAvailable.current ? exportMasked.current : undefined;
        const exportKey = `j3-report-${crypto.randomUUID()}`;
        try {
          await runReportRequest(() => actions.createJ3Report(window, reason, exportKey, masked));
        } catch (error) {
          if (!isExportSessionCurrent()) return false;
          if (!isJ3ExportMaskingForbidden(error)) throw error;
          setExportMasked(false);
          ctx.openActionConfirm(null);
          announcePermissionDenied("EXPORT_UNMASKED_FORBIDDEN");
          return false;
        }
        if (!isExportSessionCurrent()) return false;
      },
    });
  };

  const reload = () => void actions.reloadJEmergency().catch(() => undefined);
  /** 只记下查到的结论给运营看；解除与否由 queryJ3Command 按后端结论决定。 */
  const recordOutcome = (command: J3PendingCommand, outcome: FundInvestigationOutcome, label: string) => {
    setOutcomes((current) => ({ ...current, [command.commandKey]: outcome }));
    if ("receipt" in outcome && fundCommandSettled(outcome.receipt)) {
      if (command.commandOwnerId !== undefined && isConfirmedNonExecution(outcome.receipt)) {
        const { threshold, feedK4, expectedThreshold, expectedFeedK4 } = command.tamper.input;
        configDrafts.remember(command.commandOwnerId, ALERT_CONFIG_SLOT, { before: { threshold: expectedThreshold, feedK4: expectedFeedK4 }, desired: { threshold, feedK4 } });
      }
      setSettled((current) => [...current.filter((item) => item.key !== command.commandKey), { key: command.commandKey, label, status: outcome.receipt!.originalStatus }]);
    }
  };
  const queryOriginal = async () => {
    if (saved?.command) {
      const command = saved.command;
      setChecking(true);
      try {
        const receipt = await queryJ3Command(command);
        recordOutcome(command, { receipt }, savedTitle(saved));
        if (fundCommandSettled(receipt)) {
          setConfigOpen(null);
          syncSaved();
          await actions.reloadJEmergency().catch(() => undefined);
          return;
        }
      } catch (error) {
        // An auxiliary lookup failure must not prevent the current-settings read.
        recordOutcome(command, { error: j3ErrorText(error) }, savedTitle(saved));
      } finally { setChecking(false); }
    }
    if (saved?.legacy) {
      const { record, store } = saved.legacy;
      setChecking(true);
      try {
        if (record.commandOwnerId !== Number(adminId)) throw new Error("无法确认原操作者");
        const receipt = await checkFundCommand({ ...record, commandOrigin: {
          originalMethod: "PUT", originalPath: "/api/admin/emergency/tamper/alert-config",
          originalAdminId: adminId, readAuthority: "emergency_j3_read",
        } });
        setOutcomes(current => ({ ...current, [record.commandKey]: { receipt } }));
        if (fundCommandSettled(receipt)) {
          if (store === "emergency") settleJ3LegacyCommand(record, receipt!);
          else commandAttempt.forget(record.fingerprint, record.commandKey);
          setSettled(current => [...current.filter(row => row.key !== record.commandKey),
            { key: record.commandKey, label: savedTitle(saved), status: receipt!.originalStatus }]);
          syncSaved();
        }
      } catch (error) {
        setOutcomes(current => ({ ...current, [record.commandKey]: { error: j3ErrorText(error) } }));
      } finally { setChecking(false); }
    }
    void actions.reloadJEmergency().then((next) => {
      const now = next.tamper?.alertConfig;
      if (now?.threshold === null) toast("现在读到：告警阈值读不出。这是现在的状态，不能据此判断原修改成没成。", "info");
      else if (now) toast(`现在读到：告警阈值 ${now.threshold} 次 / 24 小时，风险评分${feedText(now.feedK4)}。这是现在的值，不能据此判断原修改成没成。`, "info");
    }).catch(() => undefined);
  };
  const closeConfig = () => { setConfigOpen(null); syncSaved(); };
  const readBlocked = ctx.contentLoading || ctx.contentError || accountLoading || alert?.threshold == null ? j3ErrorText(new Error("J3_LATEST_OVERVIEW_REQUIRED")) : undefined;
  const configBlocked = saved ? j3ErrorText(new Error("J3_ORIGINAL_CONFIG_PENDING"))
    : ctx.contentLoading || ctx.contentError || accountLoading ? j3ErrorText(new Error("J3_LATEST_OVERVIEW_REQUIRED")) : alertUnavailable ? "读不出现在的阈值，修好前不能修改" : undefined;

  const exportEmptyReason = `${WINDOW_TEXT[window]}没有拦截记录，不用导出空报表`;
  const exportDisabledReason = exporting ? undefined
    : retryableReport ? undefined
      : originalReport?.maskingConflict ? "上次导出的文件模式和申请不符，先在页面上方核实后解除"
        : originalReportRecovery?.replayRejection ? "上次导出重试被拒绝，先在页面上方核实后解除"
          : originalReportRecovery?.expired ? "上次导出已超过 24 小时、结果没确认，请到「操作记录与审批」核对"
            : originalReport ? "导出有一次结果未知，先到页面上方处理"
        : !data || exportMaskingRefreshing || ctx.contentLoading || ctx.contentError ? "数据还没读到，读到后才能导出"
          : alertUnavailable ? "告警阈值读不出，报表里的告警账户算不出来" : !hasData ? exportEmptyReason : undefined;

  const header = (
    <PageHeader pageId="J3" align="summary" title="篡改防御监控"
      summary="看系统拦下了多少次篡改请求、打在哪里、哪些账户要处理。"
      actions={<>
        {canExport && (
          <Button icon={<Download size={14} aria-hidden />} loading={exporting} loadingText="生成中…" disabledReason={exportDisabledReason}
            onClick={downloadReport}>
            {retryableReport ? `重新下载${WINDOW_TEXT[window]}报表` : `导出${WINDOW_TEXT[window]}报表`}
          </Button>
        )}
        {canConfigure && alert && (
          <Button icon={<SlidersHorizontal size={14} aria-hidden />} disabledReason={configBlocked}
            onClick={() => openCurrentConfig()}>修改告警设置</Button>
        )}
      </>}
      meta={<span className="rd-toolbar">
        {readAt && <span>{businessClock(readAt)} 加载（{businessZone().label}）<Explain label="数据时间说明" content="打开页面、切换时间范围、翻页和点「刷新」时加载，不自动刷新。" /></span>}
        <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={ctx.contentLoading} disabled={accountLoading} onClick={reload}>刷新</Button>
      </span>}
      readOnly={!canExport && !canConfigure ? `你只能查看；修改需要「${permName("emergency_j3_alert_config")}」或「${permName("emergency_j3_export")}」权限`
        : canExport && exportDisabledReason === exportEmptyReason ? exportEmptyReason : undefined}
      guideExtra={<>
        <p>这个账号：{canExport ? "能导出报表" : "不能导出报表"}，{canConfigure ? "能改告警设置" : "不能改告警设置"}。</p>
        <p>处理账户：{canFreezeC2 ? "能去账户操作" : "不能去账户操作"}，{canViewK1 ? "能去多账户排查" : "不能去多账户排查"}。</p>      </>} />
  );

  const command = saved?.command;
  const expired = !!saved && isRetryExpired(saved);
  const record = command ? investigationRecord(command, adminId) : null;
  const outcomeKey = command?.commandKey ?? saved?.legacy?.record.commandKey;
  const outcome = outcomeKey ? outcomes[outcomeKey] : undefined;
  const receipt = outcome && "receipt" in outcome ? outcome.receipt : null;
  const canSubmit = !!record && fundInvestigationAccess(record).canSubmit;
  const processed = receipt?.originalStatus === "SUCCEEDED";
  const rejected = !!command && !!jEmergencyRecovery.state(command).replayRejection;
  const canClose = canSubmit && eCommandClosureRequests(receipt, expired).conclusions.length > 0;
  const retry = canConfigure && !readBlocked && !expired && !!command && !jEmergencyRetryBlocked(command);
  const processedView = processed && (command || expired) ? processedStatus({
    expired, canRetry: retry, canClose, canRelease: rejected, canReachAudit: reach("/platform/audit", "platform_a2_read"), closable: !saved?.legacy, legacy: !!saved?.legacy, receipt,
  }) : undefined;
  const recoveryRows: FundRecoveryRow[] = saved ? [{
    key: outcomeKey ?? "j3-legacy",
    title: savedTitle(saved),
    record: record ?? undefined,
    outcome,
    createdAt: saved.createdAt,
    expired,
    canRetry: retry,
    canQuery: true,
    status: processedView ?? (saved.legacy ? expired
      ? { tone: "neutral", label: "已过期", line: RETRY_EXPIRED_TEXT }
      : { tone: "warn", label: "结果未知", line: outcome && "error" in outcome ? outcome.error : "改版前的旧记录可核对原号和现在的设置。" }
      : replayRejectedStatus(rejected, outcome)),
    actions: <>
      <Button size="sm" loading={checking || ctx.contentLoading} disabled={closing} onClick={queryOriginal}>查询原操作</Button>
      {canClose && <Button size="sm" variant="danger-outline" disabled={checking} onClick={() => setClosing(true)}>核查结案</Button>}
      {canConfigure && !expired && !!command && !rejected && <Button size="sm" disabled={checking} disabledReason={readBlocked ?? jEmergencyRetryBlocked(command)} onClick={() => setConfigOpen({ original: saved })}>按原操作重试</Button>}
      {command && rejected && <VerifiedReleaseButton disabled={checking || !!jEmergencyRecovery.state(command).busy} onClick={() => release.ask({ operation: "修改告警设置", target: savedChange(saved), targetLabel: "改动", getSnapshot: jEmergencyRecovery.releaseSnapshot(command), createdAt: command.createdAt,
        release: () => { const released = jEmergencyRecovery.releaseRejectedReplay(command); if (released) setConfigOpen(null); syncSaved(); return released; } })} />}
    </>,
    detail: <p>{savedChange(saved)}。</p>,
  }] : [];
  // 报表导出只有幂等、查不了原结果（OP-95 乙档）：行上只给按原操作重试；被明确拒绝后核实再解除，过期后停重试、保留记录（OP-93、OP-153）。
  // 第一次提交还在路上时不出这一行；只有按原操作重试时行上才显示进行中。
  if (originalReport && originalReportRecovery && (!exporting || originalReportRecovery.busy)) {
    const state = originalReportRecovery;
    const conflict = !!originalReport.maskingConflict;
    recoveryRows.push({
      key: originalReport.commandKey,
      title: `导出篡改拦截报表 · ${WINDOW_TEXT[originalReport.input.window]}`,
      createdAt: originalReport.createdAt,
      expired: state.expired,
      canRetry: canExport && !originalReportRetryBlocked,
      canQuery: false,
      // 文件模式和申请不符：结果已知、没有交付，不能重试，核实后解除；和是否过期无关，排在最前。警示图标，不用默认的时钟（DT-14）。
      status: conflict ? { tone: "warn", icon: TriangleAlert, label: "模式不符", line: "申请脱敏，没有交付；不能按原操作重试，核实后解除。" }
        : state.replayRejection ? RETRY_REJECTED_STATUS
        : state.expired ? { tone: "neutral", label: "已过期", line: RETRY_EXPIRED_TEXT }
          : state.busy ? { tone: "progress", label: "正在重试", line: "正按原编号重发，等这次的结果。" }
            // 原操作只存在本人这个标签页里，别人看不到：不叫别人重试，权限恢复后自己重试，或去核对。
            : !canExport ? { tone: "warn", label: "结果未知", line: "可能已经生成；这个账号现在不能导出，权限恢复后再按原操作重试，或到「操作记录与审批」核对。" }
              : state.replayBlock ? { tone: "warn", label: "结果未知", line: "浏览器里的原操作不完整，不能重试，请到「操作记录与审批」核对。" }
                : { tone: "warn", label: "结果未知", line: "可能已经生成。按原操作重试用原编号重发，不会再生成一份。" },
      actions: <>
        {canExport && !conflict && !state.replayRejection && !state.expired && <Button size="sm" loading={state.busy === "replay"} loadingText="重试中…"
          disabledReason={state.replayBlock && !state.busy ? "浏览器里的原操作不完整，不能重试" : undefined} onClick={retryOriginalReport}>按原操作重试</Button>}
        {(conflict || state.replayRejection) && <VerifiedReleaseButton disabled={!!state.busy} onClick={releaseOriginalReport} />}
      </>,
      detail: <>
        <p>{conflict ? "申请的内容：用户编码脱敏" : `导出内容：${originalReport.input.masked === false ? "告警账户的用户编码是完整值" : "用户编码已脱敏"}`}</p>
        <p>理由：{originalReport.input.reason}</p>
      </>,
      tech: [{ k: "操作编号", v: originalReport.commandKey }, { k: "操作者", v: originalReport.input.operator }],
    });
  }
  const recoveryAuditHref = originalReport ? originalReportAuditHref : saved?.legacy && reach("/platform/audit", "platform_a2_read") ? "/platform/audit?domain=J" : undefined;
  // 报表模式不符不是「结果未知」：面板标题另写；同时有告警设置那一行时，它照面板的默认分法写（还没结案三档，其余算结果未知）。
  const configLabel = saved && originalReport?.maskingConflict && recoveryRows.length > 1 ? fundRecoveryStatus(recoveryRows[0]).label : undefined;
  const recoveryHeading = !originalReport?.maskingConflict || !recoveryRows.some(row => row.key === originalReport.commandKey) ? undefined
    : [configLabel === undefined ? "" : ["后台拒绝", "已处理", "记为失败"].includes(configLabel) ? recoveryTitle(0, 0, 0, 1) : recoveryTitle(1),
      "1 项导出文件模式和申请不符"].filter(Boolean).join("，");
  // 问号和读屏名跟标题一起走：只有模式不符时不叫结果未知；和告警设置那一行混着时两样都说（DT-14）。
  const conflictHelp = "申请脱敏，系统给的是完整，文件没有交付。重试结果也一样，所以不给重试；核实后解除，就能重新导出。";
  const recoveryAbout = recoveryHeading === undefined ? undefined : configLabel === undefined
    ? { label: "模式不符怎么处理", content: conflictHelp, list: "模式不符的操作" }
    : { label: "结果未知和模式不符怎么处理", content: <><p>{RECOVERY_INTRO}</p><p>{conflictHelp}</p></>, list: "结果未知和模式不符的操作" };

  const savedNotice = <>
    {settled.map((item) => <SettledLine key={item.key} label={item.label} text={SETTLED_TEXT[item.status] ?? SETTLED_OTHER}
      onDismiss={() => setSettled((current) => current.filter((row) => row.key !== item.key))} />)}
    <FundRecoveryPanel rows={recoveryRows} heading={recoveryHeading} about={recoveryAbout} link={recoveryAuditHref ? <Link className="rd-link" href={recoveryAuditHref}>到操作记录与审批核对</Link> : undefined} />
    {closing && command && record && <CommandClosureModal label="修改告警设置" commandKey={command.commandKey} createdAt={command.createdAt} offer={eCommandClosureOffer(outcome, isRetryExpired(command))}
      facts={<>
        <Fact k="改动">{savedChange(saved!)}</Fact>
        <Fact k="系统记录">{receiptFact(receipt, "原修改还锁着")}</Fact>
        {receipt?.investigation && <Fact k="上次核查">{formatBusinessTimeCompact(receipt.investigation.investigatedAt, "—")}，记为「{receipt.investigation.conclusion === "SUCCEEDED" ? "已执行" : receipt.investigation.conclusion === "NOT_EXECUTED" ? "未执行" : "仍未知"}」</Fact>}
      </>}
      onClose={() => setClosing(false)}
      onSubmit={async (evidence) => {
        const next = await queryJ3Command(command, evidence);
        recordOutcome(command, { receipt: next }, savedTitle(saved!));
        setClosing(false);
        if (fundCommandSettled(next)) {
          syncSaved();
          await actions.reloadJEmergency().catch(() => undefined);
        }
      }} />}
    {release.dialog}
  </>;

  const fallbackNotice = exportResult && exportResult.adminId === exportAdminId && exportResult.maskingFallback && (
    <ExportMaskingFallbackNotice what="报表" columns="用户编码" confirmedMasked={exportResult.masking === "MASKED"} onDismiss={() => setExportResult(undefined)} />
  );
  const reportNotice = retryableReport && (
    <Notice tone="warn" title="报表已生成，还没下载到本机"
      action={<>
        <Button size="sm" disabled={exporting} onClick={downloadReport}>重新下载</Button>
        <Button size="sm" variant="ghost" disabled={exporting} onClick={abandonPendingReport}>放弃这份报表</Button>
      </>}>
      {WINDOW_TEXT[retryableReport.window]}的报表只存在这个页面里，刷新就没了。重新下载不会再生成，也不多记一次导出。
    </Notice>
  );

  const configContext = configOpen?.original?.command?.tamper.context ?? (alert?.threshold != null ? alert : null);
  const savedDraft = configDrafts.get(Number(adminId), ALERT_CONFIG_SLOT);
  const rebased = savedDraft?.before && alert?.threshold != null ? rebaseTerminalDraft(savedDraft.before, savedDraft.desired, { threshold: alert.threshold, feedK4: alert.feedK4 }) : undefined;
  const openCurrentConfig = () => {
    if (readSavedConfig()) { syncSaved(); return; }
    if (alert?.threshold == null || readBlocked) return;
    if (rebased?.others.length && savedDraft?.before) {
      const label = { threshold: "告警阈值", feedK4: "计入风险评分" };
      const current = { threshold: alert.threshold, feedK4: alert.feedK4 };
      const describe = (fields: typeof rebased.mine, to: typeof current) => fields.map(field => `${label[field]} ${String(savedDraft.before![field])} → ${String(to[field])}`).join("、");
      toast(`别人改过：${describe(rebased.others, current)}。你的拟改：${describe(rebased.mine, savedDraft.desired) || "无"}。请按最新值核对。`, "warn");
    }
    setConfigOpen({ original: null });
  };
  const modal = configOpen && configContext && (
    <J3ConfigModal ctx={ctx} original={configOpen.original} context={configContext} onClose={closeConfig}
      receiptStatus={configOpen.original?.command?.commandKey === command?.commandKey ? processedView : undefined}
      draft={configOpen.original ? undefined : rebased?.value} readBlocked={readBlocked}
      onSaved={() => configDrafts.forget(Number(adminId), ALERT_CONFIG_SLOT)}
      onOutcome={(pending, result) => recordOutcome(pending, result, configOpen.original ? savedTitle(configOpen.original) : "修改告警设置")}
      onPending={() => { const next = readSavedConfig(); setSaved(next); if (next?.command) setConfigOpen({ original: next }); }} />
  );

  if (ctx.contentError) {
    return <div className="j3-page">
      {header}
      {savedNotice}
      {reportNotice}
      {fallbackNotice}
      <BlockState state="error" title="当前无法确认最新状态" detail={`${ctx.contentError} 统计和告警账户先不显示，读到后再判断。`} onRetry={reload} retrying={ctx.contentLoading} />
      {modal}
    </div>;
  }
  if (!data) {
    return <div className="j3-page">
      {header}
      {savedNotice}
      {ctx.contentLoading
        ? <BlockState state="loading" title="篡改防御数据加载中" detail="正在加载拦截统计和告警账户" />
        : <BlockState state="empty" title="暂无篡改防御数据" detail="请稍后点「刷新」。" />}
      {modal}
    </div>;
  }

  return <div className="j3-page">
    {header}
    {savedNotice}
    {reportNotice}
    {fallbackNotice}
    <J3Board data={data} ctx={ctx} accountLoading={accountLoading || ctx.contentLoading} setAccountLoading={setAccountLoading} accountsRef={accountsRef}
      canViewK1={canViewK1} canFreezeC2={canFreezeC2} reach={reach} />
    {modal}
  </div>;
}

function J3Board({ data, ctx, accountLoading, setAccountLoading, accountsRef, canViewK1, canFreezeC2, reach }: {
  data: TamperOverview;
  ctx: JCtx;
  accountLoading: boolean;
  setAccountLoading: (loading: boolean) => void;
  accountsRef: RefObject<HTMLDivElement | null>;
  canViewK1: boolean;
  canFreezeC2: boolean;
  reach: ReturnType<typeof useReach>;
}) {
  const win = data.window;
  const TAMPER_TREND = data.trend;
  const TAMPER_PATHS = data.paths;
  const TAMPER_ACCTS = data.accounts;
  const d = TAMPER_TREND[win];
  const totalPath = TAMPER_PATHS.reduce((s, p) => s + p.ct, 0);
  const total7d = TAMPER_TREND["7d"].pts.reduce((s, p) => s + p, 0);
  const [pageFailure, setPageFailure] = useState<{ source: TamperOverview; page: number; size: number; detail: string } | null>(null);
  const accountFailure = pageFailure?.source === data ? pageFailure : null;
  const accountPager = data.accountPage;
  const accountTotal = accountPager.total === null ? null : Number(data.stats.highFrequencyAccounts ?? accountPager.total);
  const alertUnavailable = data.alertConfig.threshold === null ? j3ErrorText(new Error(data.alertConfig.unknownReason)) : undefined;
  const statNumber = (...keys: string[]) => {
    for (const key of keys) {
      const raw = data.stats[key];
      if (raw === null || raw === undefined || raw === "") continue;
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return parsed;
    }
    return null;
  };
  const deltaPrevPct = statNumber("deltaPrevPct");
  const alertThreshold = data.alertConfig.effectiveThreshold;
  const loadAccountPage = (nextPage: number, size = accountPager.pageSize) => {
    if (accountLoading || accountPager.pages === null) return;
    const targetPage = Math.max(1, Math.min(nextPage, Math.max(1, accountPager.pages)));
    if (targetPage === accountPager.page && size === accountPager.pageSize) return;
    setAccountLoading(true);
    ctx.actions.loadJ3TamperPage(win, targetPage, size)
      .then(() => setPageFailure(null))
      .catch(error => setPageFailure({ source: data, page: targetPage, size, detail: j3ErrorText(error) }))
      .finally(() => setAccountLoading(false));
  };
  const loadWindow = (nextWindow: J3Window) => {
    if (accountLoading || nextWindow === win) return;
    setAccountLoading(true);
    ctx.actions.loadJ3TamperPage(nextWindow, 1, accountPager.pageSize)
      .catch((error) => ctx.toast(`时间范围切换失败 · ${j3ErrorText(error)}`, "error"))
      .finally(() => setAccountLoading(false));
  };
  const fedCount = TAMPER_ACCTS.filter((account) => account.fedToK4).length;
  const b5Count = TAMPER_ACCTS.filter((account) => account.b5Triggered).length;
  const coverageComplete = data.coverage.status === "complete";
  const zone = businessZone().label;
  const W = WINDOW_TEXT[win];
  const pathName = (key: string) => TAMPER_PATHS.find((path) => path.id === key)?.nm || PATH_NAMES[key] || key;

  // 并列峰值取最后一个（和旧页面一致）。
  const peakIndex = d.pts.reduce((best, value, index) => (value >= (d.pts[best] ?? -1) ? index : best), 0);
  const peakLabel = d.labels[peakIndex];
  const peakShort = peakLabel ? readoutOf(peakLabel) : "—";
  const trendBuckets = d.labels.map((label, index) => ({ label, count: d.pts[index] ?? 0 }));
  const activeBuckets = trendBuckets.filter((bucket) => bucket.count > 0);
  const activePaths = TAMPER_PATHS.filter((path) => path.ct > 0);
  const foldReadout = d.labels.length > 12;
  const scrollToAccounts = () => accountsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  const deltaText = deltaPrevPct === null ? `${PREVIOUS_SPAN[win]}为 0，无法比较`
    : `比${PREVIOUS_SPAN[win]} ${deltaPrevPct > 0 ? "+" : ""}${deltaPrevPct}%`;
  const conclusionExplain = <>
    <p>拦截次数是{W}里系统已经处理完的拦截事件之和，只统计已登记的 {data.coverage.registeredCount} 类入口；还没处理完的事件不算在内。</p>
    <p>{alertUnavailable ? "告警阈值读不出，所以算不出哪些账户达到阈值；拦截次数、走势和入口照常统计。" : `账户达到告警阈值：${W}内被拦次数 ≥ ${num(alertThreshold)} 次（每 24 小时 ${data.alertConfig.threshold} 次 × ${win === "24h" ? 1 : win === "7d" ? 7 : 30}）。`}</p>
  </>;

  const userRef = (code: string) => {
    const href = `/users/search/${encodeURIComponent(code)}`;
    return reach(href, "user_c1_read")
      ? <Link className="rd-link" href={`${href}?returnTo=${encodeURIComponent(`${globalThis.location.pathname}${globalThis.location.search}`)}`}>{code}</Link>
      : code;
  };

  return <>
    {accountTotal !== null && accountTotal > 0
      ? <Conclusion state="warn" lead icon={TriangleAlert} explain={conclusionExplain}
          hint="逐个去账户操作或多账户排查处理；本页不冻结账户。"
          action={<Button size="sm" onClick={scrollToAccounts}>查看这些账户</Button>}>
          {W}有 <b>{num(accountTotal)}</b> 个账户达到告警阈值
        </Conclusion>
      : totalPath > 0 && alertUnavailable
        ? <Conclusion state="warn" icon={CircleHelp} explain={conclusionExplain} hint="阈值要请技术值班修复，这页改不了。">
          {W}有拦截，告警阈值读不出，暂时列不出要处理的账户
        </Conclusion>
      : totalPath > 0
        ? <Conclusion state="ok" icon={ShieldCheck} explain={conclusionExplain}>{W}有拦截，没有账户达到告警阈值</Conclusion>
        : <Conclusion state="ok" icon={ShieldCheck} explain={conclusionExplain}>{W}没有拦截记录</Conclusion>}

    {!coverageComplete && (
      <Notice tone="warn" title={`还有 ${data.coverage.registeredCount - data.coverage.activeCount} 类入口没接入拦截统计`}>
        这些入口被篡改时不会出现在这页，「没有拦截」只说明已接入的 {data.coverage.activeCount} 类入口：{data.coverage.missingPaths.map((key) => PATH_NAMES[key] ?? key).join("、")}。
      </Notice>
    )}

    <FilterBar
      scope={<Segments<J3Window> label="篡改趋势时间范围" value={win}
        items={WINDOWS.map((value) => ({ value, label: WINDOW_TEXT[value], disabled: accountLoading && value !== win }))}
        onChange={loadWindow} />}
      sort={<span className="rd-filter-result">时间范围管拦截次数、走势、入口、告警账户和导出</span>} />

    <ListBand label="篡改拦截统计" items={([
      { key: "window", label: `${W}拦截`, dot: "progress", value: num(totalPath), unit: "次", sub: win === "7d" ? `${deltaText} · 日均约 ${num(Math.round(total7d / 7))} 次` : deltaText, explain: { label: `${W}拦截的口径`, content: `和紧挨着的${PREVIOUS_SPAN[win]}比。前一段为 0 而这段有拦截时没法算百分比。` } },
      { key: "7d", label: "近 7 天拦截", dot: "neutral", value: num(total7d), unit: "次", sub: `日均约 ${num(Math.round(total7d / 7))} 次`, explain: { label: "近 7 天拦截的口径", content: "固定看近 7 天，不随时间范围变。日均是 7 天合计除以 7 后四舍五入。" } },
      { key: "threshold", label: "告警阈值", dot: "neutral", value: data.alertConfig.threshold?.toString() ?? "读不出", unit: data.alertConfig.threshold === null ? undefined : "次 / 24 小时", sub: `风险评分：${feedText(data.alertConfig.feedK4)}`, explain: { label: "告警阈值的口径", content: <>
        <p>一个账户 24 小时内被拦到这个次数就进告警名单；看 7 天、30 天时门槛按 7 倍、30 倍算。</p>
        <p>「风险评分：计入」表示新的篡改事件会给账户加风险分；不计入时风险提醒照常收到。</p>
        <p>「紧急停用开关」页的篡改告警激增规则读的也是这个阈值，那条规则只在这页统计账户，不发通知、不自动关停。</p>
      </> } },
    ] satisfies ListBandItem[]).filter((item) => !(win === "7d" && item.key === "7d"))} />

    <div className="rd-split" data-even="">
      <Panel title="拦截走势" sub={`${W} · ${win === "24h" ? "按小时" : "按天"} · ${zone}`}
        explain="只画有拦截的时段，没有拦截的时段不占位，所以柱子之间的间隔不代表时间长短。都是已被拦下的请求。">
        {!data.hasData || d.pts.length === 0 || activeBuckets.length === 0
          ? <BlockState state="empty" title={`${W}没有拦截记录`} detail={coverageComplete ? undefined : "没接入的入口不在统计里。"} />
          : activeBuckets.length === 1
            ? <p className="j3-single">{`${W}的拦截都在 ${readoutOf(activeBuckets[0].label)} ${win === "24h" ? "这一小时" : "这一天"}`}</p>
            : (() => {
              const readout = (
                <ChartReadout
                  label={`${W}各时段拦截次数`}
                  wide={win === "24h"}
                  items={d.labels.map((label, index) => {
                    const count = d.pts[index] ?? 0;
                    return { key: label, name: readoutOf(label), value: `${num(count)} 次`, zero: count === 0, title: label };
                  })}
                />
              );
              return (
                <>
                  <ColumnChart label={`${W}每${win === "24h" ? "小时" : "天"}的拦截次数`} height={220} format={(value) => `${num(value)} 次`} axisFormat={num} quietTip
                    series={[{ label: "拦截次数", slot: 2 }]}
                    data={d.labels.map((label, index) => ({ key: label, tick: tickOf(label), values: [d.pts[index] ?? 0], detail: label }))} />
                  {foldReadout ? (
                    <div className="j3-readout-fold">
                      <Fold
                        key={win}
                        inset
                        title={`${win === "24h" ? "逐小时读数" : "逐日读数"} · ${d.labels.length} 项`}
                        summary={peakLabel ? `最多 ${peakShort}` : "—"}
                      >
                        <div className="rd-fold-flush">{readout}</div>
                      </Fold>
                    </div>
                  ) : (
                    <>
                      {readout}
                      <p className="j3-peak">最多 {peakShort}</p>
                    </>
                  )}
                </>
              );
            })()}
      </Panel>

      <Panel title="被拦最多的入口" sub={W}
        explain="按入口统计被拦下的篡改请求，从多到少排。中文名后面是入口的编号；账户数是被拦过的不同账户。">
        {TAMPER_PATHS.length === 0 || activePaths.length === 0
          ? <BlockState state="empty" title={`${W}没有篡改记录`} />
          : activePaths.length === 1
            ? <p className="j3-single">{`${W}的拦截都来自${activePaths[0].nm || PATH_NAMES[activePaths[0].id] || activePaths[0].id}`}（<span data-mono>{activePaths[0].id}</span>），{num(activePaths[0].acct)} 个账户</p>
            : <BarList label={`${W}各入口的拦截次数`} slot={2}
                rows={TAMPER_PATHS.map((path) => ({
                  key: path.id,
                  label: <span className="j3-path" title={path.desc || undefined}>
                    <span className="j3-path-name">{path.nm || PATH_NAMES[path.id] || path.id}</span>
                    <span className="j3-path-sub"><span data-mono>{path.id}</span> · {num(path.acct)} 个账户</span>
                  </span>,
                  value: path.ct,
                  text: <>{num(path.ct)} 次<span className="j3-path-share">{totalPath > 0 ? `${Math.round((path.ct / totalPath) * 1000) / 10}%` : "—"}</span></>,
                }))} />}
      </Panel>
    </div>

    <div ref={accountsRef} className="j3-accounts">
      <Panel title="达到告警阈值的账户" flush
        sub={alertUnavailable ? `${W} · 阈值读不出` : `${W} · 门槛 ≥ ${num(alertThreshold)} 次 · 共 ${num(accountPager.total)} 个`}
        explain={<>
          <p>{W}内被拦次数达到门槛的账户，按次数从多到少排。本页不冻结账户，处理请去账户操作或多账户排查。</p>
          <p>风险评分：这个范围里的拦截事件有没有计入风险评分，写的是这些事件加了多少分（分数到上限时可能是 0），不是账户现在的总分。风险提醒：有没有送进「风险提醒」页的最近风险信号，在那里显示为「篡改风险」。</p>
        </>}>
        {accountFailure ? <BlockState state="error" title="告警账户加载失败" detail={accountFailure.detail}
          retrying={accountLoading} onRetry={() => loadAccountPage(accountFailure.page, accountFailure.size)} /> : <>
        {TAMPER_ACCTS.length > 0 && (
          <p className="j3-feed">
            本页 {TAMPER_ACCTS.length} 个账户：风险评分已计入 <b>{fedCount}</b> 个，风险提醒已送到 <b>{b5Count}</b> 个
            <Explain label="送达统计说明" content={`只算这一页的账户。新的篡改事件现在${data.alertConfig.feedK4 ? "会" : "不会"}计入风险评分。`} />
          </p>
        )}
        <Table label={`${W}达到告警阈值的账户`} data-loading={accountLoading ? "" : undefined}>
          <thead>
            <tr>
              <Th>用户编码</Th>
              <Th align="right">拦截次数（次）· 最近一次（{zone}）</Th>
              <Th>集中在</Th>
              <Th>告警送达</Th>
              <Th sticky="end">下一步</Th>
            </tr>
          </thead>
          <tbody>
            {TAMPER_ACCTS.length === 0
              ? <TableMessage columns={5} role="status">{alertUnavailable ? "阈值读不出，暂时列不出达到阈值的账户。" : `${W}没有账户达到告警阈值。`}</TableMessage>
              : TAMPER_ACCTS.map((a) => (
                <J3AccountRow key={a.userCode} account={a} feedK4={data.alertConfig.feedK4} userRef={userRef} pathName={pathName}
                  canViewK1={canViewK1} canFreezeC2={canFreezeC2} />
              ))}
          </tbody>
        </Table>
        </>}
        {!accountFailure && TAMPER_ACCTS.length > 0 && accountPager.total !== null && (
          <Pager label="告警账户" total={accountPager.total} page={accountPager.page} pageSize={accountPager.pageSize} sizes={[5, 20, 50]} loading={accountLoading}
            onPage={(next) => loadAccountPage(next)} onPageSize={(size) => loadAccountPage(1, size)} />
        )}
      </Panel>
    </div>

    <Fold title="统计范围" icon={ListChecks} tone="role-other"
      summary={`已登记 ${data.coverage.registeredCount} 类入口，${data.coverage.activeCount} 类在统计里 · 数据来源：系统实际拦截记录`}
      explain="已登记的是系统发布时登记的拦截入口，不是实时探测；统计只算已经处理完的拦截事件。">
      <ul className="j3-coverage" aria-label="已登记的拦截入口">
        {data.coverage.registeredPaths.map((key) => {
          const active = data.coverage.activePaths.includes(key);
          const name = pathName(key);
          return (
            <li key={key}>
              <span className="j3-coverage-name">{/\p{Script=Han}/u.test(name) ? name : PATH_NAMES[key] ?? "未命名入口"}</span>
              <span data-mono className="j3-coverage-key" aria-hidden="true">&nbsp;</span>
              {active ? <StatusTag tone="ok" icon={Check}>在统计里</StatusTag> : <StatusTag tone="warn" icon={CircleSlash}>没接入</StatusTag>}
            </li>
          );
        })}
      </ul>
    </Fold>
  </>;
}

function J3AccountRow({ account: a, feedK4, userRef, pathName, canViewK1, canFreezeC2 }: {
  account: TamperAccount;
  feedK4: boolean;
  userRef: (code: string) => ReactNode;
  pathName: (key: string) => string;
  canViewK1: boolean;
  canFreezeC2: boolean;
}) {
  const alerting = a.alertState === "flagged" || a.alertState === "escalated";
  const names = a.paths.map(pathName);
  const k4 = a.fedToK4
    ? Number(a.k4) > 0
      ? <StatusTag tone="ok" icon={Check}>风险评分 {a.k4} 分</StatusTag>
      : <StatusTag tone="neutral" icon={Check} explain="风险评分已收到这些事件，但没有加分（比如账户分数已到上限）。">风险评分已计入 · 未加分</StatusTag>
    : <StatusTag tone={feedK4 ? "warn" : "neutral"} icon={feedK4 ? CircleHelp : CircleSlash} explain={`这个时间范围里这个账户的拦截都没有计入风险评分。告警设置现在是「${feedText(feedK4)}」；事件当时计没计入，以风险评分记录为准。`}>风险评分未计入</StatusTag>;
  const b5 = a.b5Triggered
    ? <StatusTag tone="ok" icon={Check}>风险提醒已送到</StatusTag>
    : <StatusTag tone="warn" icon={CircleHelp} explain="这个时间范围里这个账户的拦截没有一条进入风险提醒的风险信号。">风险提醒没送到</StatusTag>;
  return (
    <Tr>
      <Td><Cell mono main={userRef(a.userCode)} sub={a.cluster ? <>关联组 <span data-mono>{a.cluster}</span></> : "无关联组"} /></Td>
      <Td align="right"><Cell num main={num(a.cnt)} sub={<span className="j3-last"><ListTime value={a.lastOccurredAt} /></span>} /></Td>
      <Td grow><Cell main={names.length ? names.join("、") : "—"} title={a.paths.length ? a.paths.map((key) => `${pathName(key)}（${key}）`).join("、") : undefined} /></Td>
      <Td><span className="j3-feed-tags">{k4}{b5}</span></Td>
      <Td sticky="end">
        <span className="j3-next">
          {canFreezeC2 && alerting
            ? <Link className="rd-link" href={{ pathname: "/users/actions", query: { userCode: a.userCode, source: "J3" } }} title={`${a.userCode} · 去账户操作冻结或解冻`}>去账户操作处理 →</Link>
            : <span className="j3-off" aria-disabled="true" title="这个账号没有账户操作的冻结权限">去账户操作处理</span>}
          {a.cluster && (canViewK1 && alerting
            ? <Link className="rd-link" href={{ pathname: "/risk/multi-account", query: { focusClusterId: a.cluster, source: "J3" } }} title={`${a.cluster} · 查看关联账户组`}>去多账户排查 →</Link>
            : <span className="j3-off" aria-disabled="true" title="这个账号没有多账户风险排查的权限">去多账户排查</span>)}
        </span>
      </Td>
    </Tr>
  );
}

/** Recovery facts and requests come only from the submission-time record, including after a failed overview read. */
function J3ConfigModal({ ctx, original, context, draft, readBlocked, receiptStatus, onClose, onSaved, onPending, onOutcome }: {
  ctx: JCtx; original: SavedConfig | null; context: TamperAlertConfig; draft?: Pick<J3PendingCommand["tamper"]["input"], "threshold" | "feedK4">;
  readBlocked?: string; receiptStatus?: ReturnType<typeof processedStatus>; onClose: () => void; onSaved: () => void; onPending: () => void;
  onOutcome: (pending: J3PendingCommand, outcome: FundInvestigationOutcome) => void }) {
  const [current] = useState(context);
  const sevenDayAlertAccounts = current.sevenDayAlertAccounts;
  const [thresholdText, setThresholdText] = useState(String(original?.threshold ?? draft?.threshold ?? current.threshold));
  const threshold = Number(thresholdText);
  const [feedK4, setFeedK4] = useState(original?.feedK4 ?? draft?.feedK4 ?? current.feedK4);
  const [reason, setReason] = useState(original?.reason ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(original?.command ?? null);
  useSyncExternalStore(jEmergencyRecovery.subscribe, jEmergencyRecovery.getRevision, jEmergencyRecovery.getRevision);
  const unknownAt = pending?.createdAt ?? null;
  const [readBack, setReadBack] = useState<ReactNode>(null);
  const changed = threshold !== current.threshold || feedK4 !== current.feedK4;
  const reasonLength = reason.trim().length;
  const targetSevenDayAccounts = current.sevenDayPreviewByThreshold[String(threshold)];
  const previewAvailable = Number.isInteger(targetSevenDayAccounts) && targetSevenDayAccounts >= 0;
  const thresholdValid = Number.isInteger(threshold) && threshold >= 1 && threshold <= 100;
  const valid = changed && thresholdValid && previewAvailable && reasonLength >= 8 && reasonLength <= 200;
  const thresholdChanged = thresholdValid && threshold !== current.threshold;
  const feedChanged = feedK4 !== current.feedK4;
  const locked = unknownAt !== null || submitting;
  const submit = async () => {
    if (submitting || readBlocked || (pending ? !!jEmergencyRetryBlocked(pending) : !valid)) return;
    if (!useAdminAuth.getState().session?.authorities.includes("emergency_j3_alert_config")) {
      ctx.toast(j3ErrorText(new Error("ACCESS_DENIED")), "error");
      return;
    }
    if (pending && isRetryExpired(pending)) {
      ctx.toast(RETRY_EXPIRED_TEXT, "warn");
      return;
    }
    if (!pending && (readSavedConfig() || ctx.contentLoading || ctx.contentError || ctx.emergency.tamper?.alertConfig.threshold == null)) {
      ctx.toast(j3ErrorText(new Error("J3_LATEST_OVERVIEW_REQUIRED")), "warn");
      return;
    }
    setSubmitting(true);
    try {
      if (pending) await retryJ3Command(pending);
      else await ctx.actions.updateJ3AlertConfig(
        threshold, feedK4, current.threshold, current.feedK4, reason.trim(), `j3-config-${crypto.randomUUID()}`, current,
      );
    } catch (error) {
      const retained = getJ3PendingCommand();
      if (retained) {
        setPending(retained);
        onPending();
      }
      setSubmitting(false);
      if (!isEmergencyOutcomeUncertain(error)) ctx.toast(`修改没有成功 · ${j3ErrorText(error)}`, "error");
      // An original retry has ended only after the client removed it on a definite backend verdict.
      if (pending && !retained) {
        onClose();
        await ctx.actions.reloadJEmergency().catch(() => undefined);
      }
      return;
    }
    onSaved();
    onClose();
    try {
      await ctx.actions.reloadJEmergency();
      ctx.toast(pending ? "原修改已生效；页面显示的是现在的设置" : "告警设置已生效", "success");
    } catch {
      ctx.toast(pending ? "原修改已生效，但页面刷新失败，请手动刷新核对现在的设置。" : "告警设置已生效，但页面刷新失败，请手动刷新核对。", "warn");
    } finally {
      setSubmitting(false);
    }
  };
  const queryOriginal = async () => {
    setReadBack("正在加载…");
    let found = "";
    if (pending) {
      try {
        const receipt = await queryJ3Command(pending);
        onOutcome(pending, { receipt });
        if (fundCommandSettled(receipt)) {
          onClose();
          await ctx.actions.reloadJEmergency().catch(() => undefined);
          return;
        }
        found = outcomeText({ receipt });
      } catch (error) {
        // Preserve the original and continue with the existing read-only fallback.
        onOutcome(pending, { error: j3ErrorText(error) });
        found = outcomeText({ error: j3ErrorText(error) });
      }
    }
    void ctx.actions.reloadJEmergency().then((next) => {
      const now = next.tamper?.alertConfig;
      const currentText = now?.threshold === null ? j3ErrorText(new Error(now.unknownReason))
        : now ? `现在读到：告警阈值 ${now.threshold} 次 / 24 小时，风险评分${feedText(now.feedK4)}。这是现在的值，不能据此判断原修改成没成。` : "没读到告警设置，请稍后再查。";
      setReadBack(<>{found && <>{found}<br /></>}{currentText}</>);
    }).catch((error) => setReadBack(`${found ? `${found} ` : ""}读取失败 · ${j3ErrorText(error)}`));
  };

  const canRetry = useAdminAuth((state) => state.session?.authorities.includes("emergency_j3_alert_config") ?? false);
  const blocked = pending ? readBlocked ?? (!canRetry ? j3ErrorText(new Error("ACCESS_DENIED")) : jEmergencyRetryBlocked(pending))
    : !changed ? "告警阈值和风险评分都没改"
    : !thresholdValid ? "告警阈值要填 1–100 的整数"
      : !previewAvailable ? "暂时算不出这个阈值的影响，不能提交。"
        : reasonLength < 8 ? "操作理由至少 8 字"
          : reasonLength > 200 ? "操作理由最多 200 字" : undefined;
  const thresholdError = touched && !thresholdValid ? "要填 1–100 的整数" : undefined;
  const reasonError = touched && reasonLength < 8 ? `至少 8 字，还差 ${8 - reasonLength} 字` : undefined;

  return (
    <Modal title="修改告警设置" icon={SlidersHorizontal} busy={submitting} dirty={changed || reason.length > 0}
      sub={receiptStatus ? <StatusTag tone={receiptStatus.tone}>{receiptStatus.label}</StatusTag>
        : unknownAt !== null ? blocked === RETRY_REJECTED_TEXT ? rejectedTag() : <StatusTag tone="warn" icon={CircleHelp}>结果未知</StatusTag> : <StatusTag tone="progress" filled>立即生效</StatusTag>}
      onClose={() => { if (!submitting) onClose(); }}
      footer={unknownAt !== null ? <>
        <Button disabled={submitting} onClick={onClose}>取消</Button>
        <Button disabled={submitting} onClick={queryOriginal}>查询原操作</Button>
        <Button variant="primary" loading={submitting} loadingText="提交中…" disabledReason={blocked} onClick={() => { setTouched(true); void submit(); }}>按原操作重试</Button>
      </> : <>
        <Button disabled={submitting} onClick={onClose}>取消</Button>
        <Button variant="primary" loading={submitting} loadingText="提交中…" disabledReason={blocked} onBlockedClick={() => setTouched(true)}
          onClick={() => { setTouched(true); void submit(); }}>确认修改</Button>
      </>}>
      {unknownAt !== null && (
        <Notice tone="warn" title={receiptStatus?.label ?? frozenTitle(blocked, "这次修改结果未知")}>
          <p>{businessStamp(unknownAt)}（{businessZone().label}）提交后没收到确定结果，可能已经生效。下面是这次提交的内容，不能再改。</p>
          <p>{receiptStatus?.line ?? frozenNextStep(blocked)}</p>
          {readBack && <p>{readBack}</p>}
        </Notice>
      )}
      <DiffField before={String(current.threshold)} unit="次 / 24 小时" beforeLabel="告警阈值" label="改成" hint="1–100 的整数" error={thresholdError}
        explain="一个账户 24 小时内被拦到这个次数就进告警名单；看 7 天、30 天时按 7 倍、30 倍算。保存后立即生效。"
        state={thresholdChanged ? threshold < current.threshold
          ? <StatusTag tone="neutral" icon={ArrowDown}>调低：告警账户不会变少</StatusTag>
          : <StatusTag tone="neutral" icon={ArrowUp}>调高：告警账户不会变多</StatusTag> : undefined}
        note={thresholdChanged ? previewAvailable
          ? <>按近 7 天的记录重算，达到告警的账户 {num(sevenDayAlertAccounts)} 个 → <b>{num(targetSevenDayAccounts)}</b> 个；24 小时、7 天、30 天的门槛变成 {num(threshold)}、{num(threshold * 7)}、{num(threshold * 30)} 次。</>
          : "暂时算不出这个阈值的影响，不能提交。" : undefined}>
        {(control) => <NumberInput {...control} unit="次" min={1} max={100} step={1} value={thresholdText} disabled={locked}
          onChange={(event) => setThresholdText(event.target.value)} onBlur={() => setTouched(true)} />}
      </DiffField>
      <DiffField before={feedText(current.feedK4)} beforeLabel="新事件计入风险评分" label="改成" size="body"
        explain="新的篡改事件要不要给账户加风险分（风险评分规则里的篡改分）。保存后立即生效。"
        state={feedChanged ? feedK4
          ? <StatusTag tone="neutral" icon={ArrowUp}>开始计入</StatusTag>
          : <StatusTag tone="warn" icon={CircleSlash}>停止计入</StatusTag> : undefined}
        note={feedChanged ? feedK4
          ? "之后处理的篡改事件按次数给账户加风险分；不计入期间处理过的事件不补加。"
          : "之后处理的篡改事件不再加风险分（提交前发生、提交后才处理的也算），风险提醒照常收到；已经加的分不撤回。" : undefined}>
        {() => <Segments<"on" | "off"> label="新的篡改事件计入风险评分" value={feedK4 ? "on" : "off"}
          items={[{ value: "on", label: "计入", disabled: locked && !feedK4 }, { value: "off", label: "不计入", disabled: locked && feedK4 }]}
          onChange={(value) => { if (!locked) setFeedK4(value === "on"); }} />}
      </DiffField>
      {changed && (
        <Facts>
          {thresholdChanged && <Fact k="已在名单里的账户">名单不单独保存，每次打开都按新阈值重新筛；已经加的风险分、已经送到风险提醒的不撤回</Fact>}
          {thresholdChanged && <Fact k="紧急停用开关">篡改告警激增规则读同一个阈值，打开那页就显示新值；它只统计，不发通知、不自动关停</Fact>}
          <Fact k="留痕">写一条操作记录；超级管理员随后收到提醒</Fact>
        </Facts>
      )}
      <Field label="操作理由" required hint="至少 8 字" error={reasonError}>
        {(control) => <Textarea {...control} value={reason} maxLength={200} rows={3} disabled={locked} placeholder="例如：工单号、调整依据"
          count={`${reasonLength}/200`} onChange={(event) => setReason(event.target.value)} onBlur={() => setTouched(true)} />}
      </Field>
    </Modal>
  );
}


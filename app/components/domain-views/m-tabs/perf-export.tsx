"use client";
/**
 * 导出业绩的确认框（画板 5a–5h）：业绩榜、我的数据、主管工作台三处同一个框（OP-41）。
 * 用共用的 OperationConfirmModal：理由规则、提交中锁定、失败留表单都在它里面；这里只给月份、范围、导出内容和按钮上的字。
 * 读写都走 PerfExportPorts。
 */
import { canAccessResolvedPath, resolveVisibleDomains } from "@/lib/nav/console-nav";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AdminIdentityInline, Button, Decision, Explain, Fact, Facts, Field, Fold, InlineRetry, Modal, Notice, Select, StatusTag, CheckGroup } from "@/app/components/rd";
import { OperationConfirmModal } from "@/app/components/domain-views/design-kit";
import { businessZone } from "@/lib/admin/business-time";
import { EXPORT_LABEL, EXPORT_PARTIAL_RECEIPT, EXPORT_TASK_MASKING_CONFLICT, ExportOutcomeUnknownError, exportDownloadMessage, exportVisibleReceiptSummary, exportPreviousReceipt, exportReceiptSummary, exportStatus, type ExportColumns, type ExportDialogData, type ExportDownload, type ExportItem, type ExportSubmitted, type ExportType, type PerfExportPorts } from "./perf-view";
import { exportPreviewChanged, isExportPermissionDenied, isExportUnmaskedForbidden, useExportClock } from "./perf-export-ports";
import { isSupportSessionExpired } from "@/lib/admin/m-support-client";
import { AdminAuthEpochChangedError } from "@/lib/admin/auth-lifecycle";
import "./m1-export.css";
import { ExportMaskingRadios, M1_FULL_EXPORT_WARNING, MASKING_CONFLICT_TAG, maskingFallbackCopy, maskingLabel } from "@/app/components/export-masking-choice";

const num = (n: number) => n.toLocaleString("en-US");
const DETAIL_TYPES: readonly ExportType[] = ["CUSTOMER_DETAIL", "TRANSACTION_DETAIL"];

/** 「查看 N 个列名」：预检回来的（导出框）或提交时冻结的（审批）真实列名，按组排。 */
export function ExportColumnsFold({ columns, summary }: { columns: ExportColumns; summary: string }) {
  return <Fold title={`查看 ${columns.total} 个列名`} summary={summary} inset>
    <dl className="m1-export-cols">{columns.groups.map(group => <div key={group.name}><dt>{group.name}</dt><dd>{group.columns.map(column => <span key={column} className="m1-export-col">{column}</span>)}</dd></div>)}</dl>
  </Fold>;
}

export function ExportAuditLink() {
  const session = useAdminAuth(state => state.session);
  return session && canAccessResolvedPath(resolveVisibleDomains(session), "/platform/audit")
    ? <a className="rd-link" href="/platform/audit">操作记录与审批</a>
    : <span>没有那一页的权限时，请有权限的管理员核对这次操作。</span>;
}

export function PerfExportDialog({ ports, exportBlocked, initialMonth, initialScope, onClose, onRecords }: {
  ports: PerfExportPorts; exportBlocked?: string; initialMonth?: string; initialScope?: string; onClose: () => void; onRecords?: () => void;
}) {
  const [initial] = useState({ month: initialMonth, scope: initialScope });
  const [data, setData] = useState<ExportDialogData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [month, setMonth] = useState("");
  const [scope, setScope] = useState("");
  const [items, setItems] = useState<ExportItem[]>([]);
  const [selected, setSelected] = useState<ExportType[]>([]);
  const [masked, setMasked] = useState(false);
  /** 勾着时没加载出来、后来取消勾选的项：写「这次不导出」。 */
  const [dropped, setDropped] = useState<ExportType[]>([]);
  const [result, setResult] = useState<ExportSubmitted[] | null>(null);
  const [downloadFailed, setDownloadFailed] = useState<{ taskId: string; outcome: Exclude<ExportDownload, { kind: "downloaded" }> } | null>(null);
  /** 提交没收到结果：选择和理由都锁住，只给「查询原操作」（OP-91–96）。 */
  const [original, setOriginal] = useState(() => ports.pendingSubmit());
  /** 提交时后端说这一版数据换了（409 EXPORT_PREVIEW_CHANGED）：这次没提交，条件没变时也要在框里说清楚。 */
  const [versionChanged, setVersionChanged] = useState(false);
  const [confirmationRevision, setConfirmationRevision] = useState(0);
  const unknown = !!original;
  const canSelectMasking = !unknown && data?.canSelectMasking === true && selected.includes("CUSTOMER_DETAIL");
  const previewMasked = data?.previewMasked;
  const expired = useExportClock([original]) >= (original?.expiresAt ?? Infinity);
  const [lookupText, setLookupText] = useState<string | null>(null);
  const [querying, setQuerying] = useState(false);
  const [queriedScopeLabel, setQueriedScopeLabel] = useState<string | null>();
  const [found, setFound] = useState(false);
  const [confirmedNotExecuted, setConfirmedNotExecuted] = useState(false);
  const [preview, setPreview] = useState<"checking" | "ready" | "failed">("checking");
  const checkGeneration = useRef(0);
  const previewGate = useRef<AbortController | null>(null);
  const editedConditions = useRef(false);
  const zone = businessZone().label;
  const permissionLost = (refreshShell = true) => {
    checkGeneration.current++;
    if (refreshShell) announcePermissionDenied();
    onClose();
    ports.invalidateAccess();
  };

  const applyData = (next: ExportDialogData) => {
    setData(next); setMonth(next.month); setScope(next.scope); setItems(next.items); setSelected(next.selected);
    if (next.recoveredMasked !== undefined) setMasked(next.recoveredMasked);
    setLoadError(""); setPreview("ready");
  };

  const load = () => {
    const signal = previewGate.current?.signal;
    if (signal?.aborted && !unknown) return;
    editedConditions.current = false;
    setData(null);
    setLoadError("");
    setPreview("checking");
    const generation = ++checkGeneration.current;
    ports.open(initial, masked, signal).then(next => {
      if (generation !== checkGeneration.current) return;
      applyData(next);
    }, error => {
      if (generation !== checkGeneration.current || isSupportSessionExpired(error) || error instanceof AdminAuthEpochChangedError) return;
      if (isExportUnmaskedForbidden(error)) { permissionLost(false); return; }
      if (isExportPermissionDenied(error)) { permissionLost(); return; }
      setLoadError(displayAdminReadError(error)); setPreview("failed");
    });
  };
  useEffect(() => { load(); return () => { checkGeneration.current++; }; }, [ports.open]);

  /** 用户自己点整框「重试」或「刷新」：上一次的「这次没有提交」不再挂着。 */
  const retryLoad = () => { setVersionChanged(false); load(); };
  const restoreDraft = () => {
    setOriginal(undefined);
    setItems([]);
    setConfirmationRevision(value => value + 1);
    load();
  };

  /** 重新检查这几项（只读）。只认最后一次检查的结果；没查到的这一项写没加载出来。 */
  const recheck = (types: readonly ExportType[], next = { month, scope }, edited = false, nextMasked = masked) => {
    if (edited) editedConditions.current = true;
    const signal = previewGate.current?.signal;
    // 换了条件或重新检查后，「这次没有提交」那句只说上一次，不再挂着。
    setVersionChanged(false);
    const generation = ++checkGeneration.current;
    setPreview("checking");
    setData(previous => previous && { ...previous, asOf: "—", blocked: undefined });
    const permitted = data?.scopes.find(choice => choice.value === next.scope)?.types;
    setItems(rows => rows.filter(row => permitted?.includes(row.type)).map(row => ({
      ...row, columns: { total: 0, summary: "", groups: [] }, check: { state: "checking" },
    })));
    if (signal?.aborted) return;
    ports.check({ month: next.month, scope: next.scope, types: [...types], masked: nextMasked }, editedConditions.current, signal).then(found => {
      if (generation !== checkGeneration.current) return;
      setItems(found.items);
      setData(previous => previous && {
        ...previous, asOf: found.asOf, blocked: found.blocked, restoration: found.restoration,
        canSelectMasking: found.canSelectMasking, previewMasked: found.previewMasked,
      });
      setPreview("ready");
    }, error => {
      if (generation !== checkGeneration.current || isSupportSessionExpired(error) || error instanceof AdminAuthEpochChangedError) return;
      if (isExportUnmaskedForbidden(error)) { permissionLost(false); return; }
      if (isExportPermissionDenied(error)) { permissionLost(); return; }
      setPreview("failed");
      setItems(rows => rows.map(row => ({ ...row, check: { state: "failed", text: "没加载出来。" } })));
    });
  };
  // 只暂停新导出的预检，不打断已提交的操作、原操作查询或下载。
  const pausePreview = !!exportBlocked && !unknown && !result;
  useLayoutEffect(() => {
    if (pausePreview) {
      checkGeneration.current++;
      previewGate.current ??= new AbortController();
      previewGate.current.abort();
      return;
    }
    const resume = previewGate.current?.signal.aborted;
    previewGate.current = new AbortController();
    if (resume && !unknown && !result) {
      if (data) recheck(selected);
      else load();
    }
  }, [pausePreview]);
  const changeMasking = (value: boolean) => {
    if (!canSelectMasking || value === masked) return;
    setMasked(value);
    recheck(selected, { month, scope }, false, value);
  };
  const toggle = (item: ExportItem) => {
    const on = selected.includes(item.type);
    const next = on ? selected.filter(type => type !== item.type) : [...selected, item.type];
    setSelected(next);
    if (on && item.check.state === "failed") setDropped(rows => [...rows, item.type]);
    if (!on) setDropped(rows => rows.filter(type => type !== item.type));
    // 取消勾选没加载出来的一项后，马上对剩下勾着的重新检查，用这次的结果提交（5h）。
    recheck(next, { month, scope }, true);
  };
  const changeScope = (value: string) => {
    const types = data?.scopes.find(choice => choice.value === value)?.types;
    const next = selected.filter(type => types?.includes(type));
    setSelected(next); setScope(value); setDropped([]);
    recheck(next, { month, scope: value }, true);
  };
  const changeMonth = (value: string) => { setMonth(value); setDropped([]); recheck(selected, { month: value, scope }, true); };

  /** 只有选项读回并核过原范围后，才显示原选择和理由。 */
  const originalHidden = unknown && (querying || !data || data.originalHidden === true || queriedScopeLabel === null);
  const hiddenSettled = confirmedNotExecuted && data?.recoveredReason === undefined;
  if (result) {
    const pending = result.some(row => row.state === "PENDING_APPROVAL");
    const scopeLost = result.some(row => row.scopeLost);
    const resultScopeLabel = scopeLost ? "—" : found ? queriedScopeLabel ?? "—" : data?.scopes.find(row => row.value === scope)?.label ?? "—";
    const resultMonth = scopeLost ? "—" : found ? queriedScopeLabel == null ? "—" : original?.selection.month ?? "—"
      : !data || data.asOf === "—" ? month : `${month}（截至 ${data.asOf}，${zone}）`;
    const download = (taskId: string) => {
      setDownloadFailed(null);
      const generation = checkGeneration.current;
      void ports.download(taskId).then(outcome => {
        if (generation !== checkGeneration.current || outcome.kind === "downloaded" || outcome.sessionExpired) return;
        if (outcome.permissionDenied) { permissionLost(outcome.permissionDenied === true); return; }
        setDownloadFailed({ taskId, outcome });
        setResult(rows => rows?.map(row => row.taskId !== taskId ? row : {
          ...row, ...outcome.task, state: outcome.task?.state ?? (outcome.kind === "expired" ? "EXPIRED" : row.state),
          canDownload: outcome.kind === "unconfirmed" ? outcome.task?.canDownload : outcome.kind === "retry",
          rows: outcome.task ? outcome.task.rows : outcome.kind === "forbidden" ? null : row.rows,
          ...(outcome.kind === "masking-conflict" ? EXPORT_TASK_MASKING_CONFLICT : {}),
        }) ?? null);
      });
    };
    return <Modal title={`已提交 ${result.length} 项导出`} onClose={onClose}
      footer={<Decision others={onRecords && <Button onClick={onRecords}>去导出记录 →</Button>} primary={<Button variant="primary" onClick={onClose}>知道了</Button>} />}>
      <Facts>
        <Fact k="范围">{resultScopeLabel}</Fact>
        <Fact k="月份">{resultMonth}</Fact>
      </Facts>
      {found && <Notice tone="ok">{exportReceiptSummary(result)}</Notice>}
      {(() => {
        // 要了完整的客户明细却不是完整文件：和其他导出同一句（OP-121、PRD 通则「核对实际结果」）。
        const fallback = result.find(row => row.maskingFallback);
        if (!fallback) return null;
        const copy = maskingFallbackCopy("客户明细", "客户昵称", fallback.masking === "MASKED");
        return <Notice tone="warn" title={copy.title}>{copy.text}</Notice>;
      })()}
      {/* 模式不符：写清申请和文件各是什么、没有交付、去哪看这条任务；行上已写「文件模式和申请不符」，这里不重复（B186 补充 §5、OP-153）。 */}
      {downloadFailed && <Notice tone="warn" title="下载没有完成" actionBelow action={downloadFailed.outcome.kind === "retry" && <Button size="sm" onClick={() => download(downloadFailed.taskId)}>重新获取下载链接</Button>}>{downloadFailed.outcome.kind === "masking-conflict"
        ? "申请的客户昵称是脱敏，文件却是完整的，没有交付。到「导出记录」看这条任务，要文件请重新导出。"
        : exportDownloadMessage(downloadFailed.outcome.kind)}</Notice>}
      <ul className="m1-export-results">{result.map(row => {
        const status = exportStatus(row);
        return <li key={row.taskId} className="m1-export-result">
        <div className="m1-export-result-main">
          <div className="m1-export-result-head"><span className="m1-export-result-name">{EXPORT_LABEL[row.type]}</span>{row.maskingConflict ? MASKING_CONFLICT_TAG : <StatusTag tone={status.tone}>{status.label}</StatusTag>}</div>
          {/* 申请脱敏、文件却是完整的：写明不能下载，查询原操作在导出记录的待确认区（B186 补充 §5）。 */}
          <div className="m1-export-result-sub">{row.maskingConflict ? "文件模式和申请不符，不能下载" : row.state === "READY" && row.canDownload ? `${row.rows === null ? "—" : num(row.rows)} 行 · CSV` : status.line}
            {/* 客户明细写实际模式：按回执，没有就写「—」。 */}
            {row.type === "CUSTOMER_DETAIL" && !row.scopeLost && row.masking && ` · 客户昵称${maskingLabel(row.masking)}`}</div>
        </div>
        {row.state === "READY" && row.canDownload && downloadFailed?.taskId !== row.taskId && <Button size="sm" onClick={() => download(row.taskId)}>下载</Button>}
      </li>;
      })}</ul>
      {pending && <p className="rd-note">明细已提交，系统升级后自动生成，生成后在「导出记录」下载。</p>}
      <Fold title="技术信息" summary="任务编号">{result.map(row => <p key={row.taskId} data-mono="">{EXPORT_LABEL[row.type]} · 任务编号 {row.taskId}</p>)}</Fold>
    </Modal>;
  }

  const selectable = items.filter(item => item.check.state === "ok");
  // 现在的范围之外还有更小的合法范围：全部范围下有别的选项，或全部负责组下有单个组。
  const narrower = scope === "ALL" ? (data?.scopes.length ?? 0) > 1 : scope === "MANAGED_GROUPS" && !!data?.scopes.some(choice => choice.value.startsWith("GROUP:"));
  const chosen = items.filter(item => selected.includes(item.type));
  const hasSummary = selected.includes("SUMMARY"), hasDetail = selected.some(type => DETAIL_TYPES.includes(type));
  const confirmLabel = "提交导出";
  const notReady = chosen.find(item => item.check.state !== "ok");
  // 要人处理的才出橙黄提示条：页面那一版刷新没成功、提交结果未知（VS-107）。
  const differences = data?.restoration?.differences.map(change => {
    // 恢复原申请时条件变了：逐项写原来是什么、现在差在哪；组名看得到就写名字，看不到写个数。
    if (change.field === "month") return { k: "原月份", v: `${change.original}，现在不能选` };
    if (change.field === "types") return { k: "去掉的内容", v: `${change.removed.map(type => EXPORT_LABEL[type]).join("、")}，现在不能导出` };
    const before = change.original.groupIds ?? [], after = change.current?.groupIds ?? [];
    const groupName = (id: string) => data?.scopes.find(choice => choice.value === `GROUP:${id}`)?.label;
    const removed = before.filter(id => !after.includes(id)), added = after.filter(id => !before.includes(id));
    const names = (ids: string[]) => ids.map(groupName).every(Boolean) ? ids.map(groupName).join("、") : `${ids.length} 个组`;
    const kind = ({ SELF: "本人", MANAGED_GROUPS: "负责组", ALL: "全部范围" } as const)[change.original.kind];
    return { k: "原范围", v: [before.length ? `${kind}（${names(before)}）` : kind, removed.length ? `少了 ${names(removed)}` : "", added.length ? `多了 ${names(added)}` : "", !removed.length && !added.length ? "现在不能选" : ""].filter(Boolean).join("；") };
  });
  const blockedReason = hiddenSettled ? "这次提交没有执行"
    : original?.acceptedRequestId ? EXPORT_PARTIAL_RECEIPT
    : unknown ? "提交后没收到结果，原来的选择和理由已保存。先查询原操作，不要再点提交。"
    : exportBlocked ?? data?.blocked;
  // 空、没勾选、正在检查、勾着的项没加载出来：那一项自己在内容区写清楚，这里只写进确认按钮的灰色原因，不另出提示条（VS-107，一件事只说一处）。
  const quietReason = blockedReason ? undefined
    : preview === "checking" ? "正在检查…"
    : preview === "failed" || !data ? "导出内容没加载出来"
    : data.catalogState === "no-months" ? "暂无可导出月份"
    : differences?.length ? "先在上面选好这次要用的条件"
    : !selectable.length && !notReady ? items[0]?.check.state === "empty" ? "这个月还没有记录" : "没有能导出的内容"
    : notReady ? notReady.check.state === "checking" ? "正在检查…" : notReady.check.state === "failed" ? `${EXPORT_LABEL[notReady.type]}没加载出来，先重试或取消这一项` : `${EXPORT_LABEL[notReady.type]}这次不能导出，先取消这一项`
    : (!chosen.length || chosen.length !== selected.length) ? "还没勾选导出内容" : chosen.some(item => item.check.state === "ok" && item.check.rows === null) ? "行数暂时无法确认" : undefined;
  // 没有能提交的项时不要求填理由，也不显示理由框（5f、5g）。
  const requireReason = !originalHidden && !hiddenSettled && (unknown || !data || (!data.blocked && (selectable.length > 0 || notReady?.check.state === "failed" || notReady?.check.state === "checking")));
  const scopeLabel = (unknown ? queriedScopeLabel : undefined) ?? data?.scopes.find(row => row.value === scope)?.label ?? "—";
  const monthEditable = !!data && (data.months.length > 1 || !month && !!data.restoration);
  const scopeEditable = !!data && (data.scopes.length > 1 || !scope && !!data.restoration);

  const recovery = unknown && <div className="m1-export-recover"><Button size="sm" loading={querying} loadingText="正在查询…" onClick={() => {
        setQuerying(true); setLookupText(null); setQueriedScopeLabel(null);
        ports.lookupSubmit().then(outcome => {
          const verified = outcome.originalView;
          setQueriedScopeLabel(verified?.scopes.find(choice => choice.value === verified.scope)?.label ?? null);
          if (verified && (outcome.kind === "pending" || outcome.kind === "partial")) {
            checkGeneration.current++;
            applyData(verified);
          }
          if (outcome.kind === "check-failed") {
            setLookupText("这次查询失败。");
            return;
          }
          if (outcome.kind === "pending") {
            setLookupText(original?.acceptedRequestId ? "这次没查到看得到的结果。" + exportPreviousReceipt(outcome.previous)
              : outcome.expired ? RETRY_EXPIRED_TEXT : "还没查到这次提交的结果，先保持锁定，稍后再查。");
            return;
          }
          if (outcome.kind === "partial") {
            setOriginal(ports.pendingSubmit());
            setLookupText(exportVisibleReceiptSummary(outcome.rows));
            return;
          }
          if (outcome.kind === "missing") { setLookupText("找不到本浏览器标签页保存的原操作。"); return; }
          if (outcome.kind === "cleared") {
            // 原范围已经不能选：只说结论，不把原来的月份、范围和理由铺回表单（和导出记录的待确认区一样）。
            setConfirmedNotExecuted(true);
            if (!verified) {
              checkGeneration.current++;
              setOriginal(undefined);
              return;
            }
            restoreDraft();
            return;
          }
          setFound(true);
          setResult(outcome.rows);
        }, error => {
          if (isSupportSessionExpired(error) || error instanceof AdminAuthEpochChangedError) return;
          if (isExportPermissionDenied(error)) { permissionLost(); return; }
          setLookupText(original?.acceptedRequestId ? "这次查询没连上，暂时无法核对当前可见结果。" : "这次查询没连上，原操作还没确定。稍后再点「查询原操作」。");
        }).finally(() => setQuerying(false));
      }}>查询原操作</Button>{lookupText && lookupText !== RETRY_EXPIRED_TEXT && <span role="status">{lookupText}</span>}{expired && <span role="status">{RETRY_EXPIRED_TEXT} <ExportAuditLink /></span>}</div>;
  // 读取失败要说出来并给重试，不让「未执行」的结论或「查询原操作」把它盖住（ST-34、ST-35）。
  const loadRetry = <Button size="sm" onClick={retryLoad} loading={preview === "checking"}>重试</Button>;
  const content = hiddenSettled ? <><Notice tone="done">这次提交没有执行。</Notice>
      {loadError && <Notice tone="danger" action={loadRetry}>原来填的内容没读回来，读到后才能重新确认。{loadError}</Notice>}</>
    : unknown && (!data || querying) ? <>{loadError && !querying && <Notice tone="danger" action={loadRetry}>原来的导出范围没读到，原填写内容先不显示。{loadError}</Notice>}{recovery}</>
    : originalHidden ? <><Notice tone="neutral">暂时无法确认你仍能查看原来的导出范围。可以查询原操作的结果。</Notice>{recovery}</>
    : loadError
    ? <Notice tone="danger" action={<Button size="sm" onClick={retryLoad} loading={preview === "checking"}>重试</Button>}>导出内容没加载出来，月份、范围和已填的理由都还在。{loadError}</Notice>
    // 没有已发布的一版：不是失败，写原因，给「刷新」重新读目录。
    : !unknown && data?.catalogState === "no-months"
    ? <Notice tone="done" title="暂无可导出月份" action={<Button size="sm" onClick={retryLoad} loading={preview === "checking"}>刷新</Button>}>业绩数据还没发布第一版，发布后才能导出。</Notice>
    : !data ? <p className="m1-export-loading" role="status">正在加载导出内容…</p>
    : <div className="m1-export">
      {recovery}
      {differences?.length ? <Notice tone="warn" title="原来的条件和现在不同，请重新选择"><dl className="m1-export-diff">{differences.map(row => <div key={row.k}><dt>{row.k}</dt><dd>{row.v}</dd></div>)}</dl></Notice>
        : versionChanged && data.recoveredReason !== undefined ? <Notice tone="warn" title="这次没有提交">业绩数据刚更新了一版，已按原来的月份、范围和内容重新核对，理由也保留着。核对无误后再点确认。</Notice> : null}
      {/* 能改的月份、范围是字段；只有一个选项时是只读事实，和统计截至同一行、弱标签加值（VS-54、VS-104）。 */}
      {(monthEditable || scopeEditable) && <div className="m1-export-scope">
        {monthEditable && <Field label="月份" help={data.since}>{control => <Select {...control} aria-label="月份" value={month} options={data.months} onChange={changeMonth} disabled={unknown} placeholder="选择这次的月份" />}</Field>}
        {scopeEditable && <Field label="范围">{control => <Select {...control} aria-label="范围" value={scope} options={unknown && queriedScopeLabel != null
            ? data.scopes.map(choice => choice.value === scope ? { ...choice, label: queriedScopeLabel } : choice) : data.scopes} onChange={changeScope} disabled={unknown} placeholder="选择这次的范围" />}</Field>}
      </div>}
      <p className="m1-export-fixed">
        {!monthEditable && <span><em>月份</em>{month}{data.since ? ` · ${data.since}` : ""}</span>}
        {!scopeEditable && <span><em>范围</em>{scopeLabel}</span>}
        <span><em>统计截至</em>{data.asOf === "—" ? "—" : `${data.asOf}（${zone}）`}</span>
        <span><em>币种</em>USDT，越南盾只作参考列</span>
        <span><em>下载人</em><AdminIdentityInline identity={data.downloaderIdentity} fallback={data.downloader} /></span>
      </p>
      {!items.length && preview === "checking" && <p className="m1-export-loading" role="status">正在检查…</p>}
      {!items.length && preview === "failed" && <Notice tone="danger" action={<Button size="sm" onClick={() => recheck(selected)}>重试</Button>}>导出内容没加载出来。</Notice>}
      <CheckGroup legend="导出内容" summary={`已选 ${selected.length} 项`}>
        <div className="m1-export-items">{items.map(item => {
          const on = selected.includes(item.type), label = EXPORT_LABEL[item.type], check = item.check;
          const rows = check.state === "ok" || check.state === "stale" ? check.rows : null;
          const meta = check.state === "empty" || check.state === "unchecked" ? item.grain
            : check.state === "checking" ? `${item.grain} · 正在检查…`
            : `${item.grain}${rows !== null ? ` · ${num(rows)} 行` : ""} · 上限 ${num(item.limit)} 行（拟设）`;
          const showColumns = check.state === "ok" || check.state === "stale";
          return <div key={item.type} className="m1-export-item" data-state={check.state}>
            <input type="checkbox" className="rd-check" aria-label={label} checked={on} disabled={unknown || (!on && check.state !== "ok" && check.state !== "unchecked")} onChange={() => toggle(item)} />
            <div className="m1-export-item-main">
              <div className="m1-export-item-head"><span className="m1-export-item-name">{label}</span>
                {check.state === "ok" && <StatusTag tone="neutral">提交后就能下载</StatusTag>}</div>
              <div className="m1-export-item-meta">{meta}
                {showColumns && <span className="m1-export-item-cols">{item.columns.total} 列<Explain label={`${label}有哪些列`} content={item.columns.summary} /></span>}</div>
              {check.state === "ok" && check.rows === null && <p className="m1-export-item-note">新的一版还没核完，行数要等核完才知道。</p>}
              {check.state === "ok" && check.note && <p className="m1-export-item-note">{check.note}</p>}
              {check.state === "empty" && <p className="m1-export-item-note">{check.text}</p>}
              {/* 整框已写不能导出的原因时（升级中、更新延迟），各项不再重复。 */}
              {check.state === "unavailable" && !data.blocked && <p className="m1-export-item-note">{check.text}</p>}
              {check.state === "ok" && item.anonymous && <p className="m1-export-item-note">含 1 行匿名小计：归属不明或你看不到的客户合在这一行。</p>}
              {/* 超限：行数或文件大小，再给现有控件做得到的下一步（有更小的范围才提示换范围）。 */}
              {check.state === "over" && <p className="m1-export-item-note" data-tone="warn">{check.text}{narrower ? "换成更小的范围再导出。" : "这个月暂时不能导出这一项。"}</p>}
              {check.state === "failed" && <p className="m1-export-item-error" role="alert">
                {on ? `${check.text}点「重试」，或取消勾选。` : dropped.includes(item.type) ? "没加载出来，这次不导出。" : check.text}
                <InlineRetry onRetry={() => recheck(selected)} />
              </p>}
              {/* 列名展开只给勾着的项：打开时不用滚就看得到理由框（FP-5）；没勾的项看「N 列」的问号。 */}
              {check.state === "ok" && on && <ExportColumnsFold columns={item.columns} summary="这次检查的列" />}
            </div>
          </div>;
        })}</div>
      </CheckGroup>
      {/* 只有超级管理员、勾了客户明细时出（OP-121）；默认完整，改选会重新检查这次的导出内容。 */}
      {canSelectMasking && !unknown && selected.includes("CUSTOMER_DETAIL") && <ExportMaskingRadios name="m-export-masking" warning={M1_FULL_EXPORT_WARNING}
        legend={data.recoveredMasked === undefined ? "客户明细的客户昵称" : `客户明细的客户昵称（原申请选的${data.recoveredMasked ? "脱敏" : "完整"}）`} masked={masked} onChange={changeMasking} />}
      {/* 原操作只读写当时的选择；升级前的记录没存，那时一律脱敏。 */}
      {unknown && original?.selection.types.includes("CUSTOMER_DETAIL") && (
        <p className="m1-export-fixed"><span><em>客户昵称</em>{original.selection.masked === false ? "完整" : "脱敏"}</span></p>
      )}
    </div>;

  const effect = hasSummary || hasDetail ? <StatusTag tone="progress" filled>立即生成</StatusTag> : undefined;
  const hideOriginal = originalHidden || hiddenSettled;
  const draftSource = unknown ? originalHidden ? "hidden" : original.operationId : data?.recoveredReason !== undefined ? "recovered" : "new";
  return <OperationConfirmModal key={`${confirmationRevision}:${draftSource}`} briefKind="export" title="导出业绩" action="导出客服业绩" detail={hideOriginal ? "原操作" : `${month} · ${scopeLabel}`}
    effect={hideOriginal ? undefined : effect} content={content} initialReason={hideOriginal ? undefined : original?.reason ?? data?.recoveredReason} reasonReadOnly={unknown} reasonMin={data?.minReasonChars} reasonMax={data?.maxReasonChars} confirmLabel={hideOriginal ? "提交导出" : confirmLabel} blockedReason={blockedReason} requireReason={requireReason}
    // 共用框没有「只灰按钮、不出提示条」的属性：借多字段表单的跨字段校验，field 指向页面自己画的「导出内容」，
    // 共用框不在别处再写这句，只把它放进确认按钮的灰色原因。表单本身没有字段，页面样式里收起（m1-export.css）。
    // businessFormRevision 让共用框每次重读这份表单（原因跟着勾选、检查结果变）。
    businessForm={{ kind: "multi-field", fields: [], feedback: () => quietReason ? { invalid: true, message: quietReason, field: "items" } : { invalid: false, message: "" } }} businessFormRevision={0}
    reasonPlaceholder="写清导出用途和接收人，例如：对账工单号、发给谁"
    onClose={onClose}
    onConfirm={async reason => {
      setVersionChanged(false);
      try {
        setResult(await ports.submit({ month, scope, types: selected, masked: previewMasked }, reason));
      } catch (error) {
        if (isSupportSessionExpired(error) || error instanceof AdminAuthEpochChangedError) return;
        if (isExportUnmaskedForbidden(error)) { permissionLost(false); return; }
        if (isExportPermissionDenied(error)) {
          ports.invalidateAccess();
          throw error;
        }
        if (exportPreviewChanged(error)) {
          setVersionChanged(true);
          restoreDraft();
          return;
        }
        if (!(error instanceof ExportOutcomeUnknownError)) {
          recheck(selected);
          throw error;
        }
        setConfirmedNotExecuted(false);
        setQueriedScopeLabel(undefined);
        setOriginal(ports.pendingSubmit());
        load();
      }
    }} />;
}

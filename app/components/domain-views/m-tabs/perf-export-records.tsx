"use client";
/**
 * 客服工作台「导出记录」页签：导出列表、详情抽屉、下载失败后重新获取、提交导出结果未知的待确认。读写都走 PerfExportPorts。
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AdminIdentityInline, ListTime, BlockState, Button, Cell, Decision, Drawer, Fact, Facts, Fold, Notice, Pager, Panel, StatusTag, Steps, Table, Td, Th, Tr } from "@/app/components/rd";
import { RecoveryPanel, SettledLine, TechInfo, recoveryTitle, type RecoveryItem } from "@/app/components/domain-views/recovery-panel";
import { RETRY_EXPIRED_TEXT } from "@/lib/admin/pending-mutation-store";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { businessStamp, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { ExportAuditLink } from "./perf-export";
import { MASKING_CONFLICT_TAG, maskingLabel } from "@/app/components/export-masking-choice";
import { EXPORT_LABEL, EXPORT_PARTIAL_RECEIPT, EXPORT_TASK_MASKING_CONFLICT, exportDownloadMessage, exportVisibleReceiptSummary, exportPreviousReceipt, exportReceiptSummary, exportStatus, type ExportDownload, type ExportSubmitted, type ExportTask, type PendingSubmit, type PerfExportPorts } from "./perf-view";
import { exportTaskHidden, isExportPermissionDenied, useExportClock } from "./perf-export-ports";
import { isSupportSessionExpired } from "@/lib/admin/m-support-client";
import { AdminAuthEpochChangedError } from "@/lib/admin/auth-lifecycle";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import "./m1-export.css";

const DETAIL = (task: ExportTask) => task.type !== "SUMMARY";
const REFRESHING = "正在刷新导出记录，请稍候";

const EXPORT_SIZES = [10, 20, 50, 100];
function exportListSize() {
  if (typeof window === "undefined") return 10;
  const params = new URLSearchParams(window.location.search);
  if (params.getAll("exportView").length !== 1 || params.get("exportView") !== "MINE" || params.getAll("pageSize").length !== 1) return 10;
  return EXPORT_SIZES.find(size => String(size) === params.get("pageSize")) ?? 10;
}
function exportListPage(): number {
  if (typeof window === "undefined") return 1;
  const params = new URLSearchParams(window.location.search);
  if (params.getAll("exportView").length !== 1 || params.get("exportView") !== "MINE") return 1;
  const requested = params.get("page") ?? "";
  const page = /^[1-9]\d*$/.test(requested) && params.getAll("page").length === 1 ? Number(requested) : 1;
  return Number.isSafeInteger(page) && (page - 1) * exportListSize() <= 2_147_483_647 ? page : 1;
}

export function PerfExportRecords({ ports, refreshKey = 0, onRefreshingChange, recoveryOnly = false }: {
  ports: PerfExportPorts;
  refreshKey?: number;
  onRefreshingChange?: (refreshing: boolean) => void;
  recoveryOnly?: boolean;
}) {
  const persona = ports.persona;
  const zone = businessZone().label;
  const [rows, setRows] = useState<ExportTask[] | null>(null);
  const [readError, setReadError] = useState("");
  const [page, setPage] = useState(exportListPage), [pageSize, setPageSize] = useState(exportListSize);
  const [pager, setPager] = useState<{ total: number; page: number; pageSize: number } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const listQuery = useMemo(() => ({ read: ports.tasks, page, pageSize }), [ports.tasks, page, pageSize]);
  const lastListQuery = useRef<typeof listQuery | null>(null);
  const canReadList = !recoveryOnly && persona.canReadMine;
  const [taskRefresh, setTaskRefresh] = useState(0);
  const [detail, setDetail] = useState<ExportTask | null>(null);
  const [detailStatus, setDetailStatus] = useState<"loading" | "error" | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [downloadFailed, setDownloadFailed] = useState<{ taskId: string; outcome: Exclude<ExportDownload, { kind: "downloaded" }> } | null>(null);
  // 待确认面板：本标签页存着的提交导出原操作。
  const [pendingSubmit, setPendingSubmit] = useState(() => ports.pendingSubmit());
  /** 原范围这次没读到：遮着的同时要说出来，并给重读（ST-34、ST-35）。 */
  const [visibilityFailed, setVisibilityFailed] = useState(false);
  const [visibilityRetry, setVisibilityRetry] = useState(0);
  const visibilityRead = useMemo(() => pendingSubmit && { selection: pendingSubmit.selection, read: ports.canShowOriginalSubmit },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pendingSubmit, ports.canShowOriginalSubmit, refreshKey, visibilityRetry]);
  const [visibleSubmit, setVisibleSubmit] = useState<typeof visibilityRead>();
  const [receiptVisibility, setReceiptVisibility] = useState<{ key: string; refreshKey: number; retry: number; visible: boolean }>();
  const [answers, setAnswers] = useState<Record<string, { tag: ReactNode; line: string; receipt?: readonly ExportSubmitted[] }>>({});
  const [querying, setQuerying] = useState<string | null>(null);
  const [settled, setSettled] = useState<{ key: string; label: string; text: string; taskId?: string; mine?: boolean; receipt?: readonly ExportSubmitted[] }[]>([]);
  const verifiedReceipt = receiptVisibility && receiptVisibility.key === pendingSubmit?.operationId && receiptVisibility.refreshKey === refreshKey && receiptVisibility.retry === visibilityRetry
    ? receiptVisibility : undefined;
  const hidePendingScope = !pendingSubmit || querying === pendingSubmit.operationId
    || (verifiedReceipt ? !verifiedReceipt.visible : !visibilityRead || visibleSubmit !== visibilityRead);
  const now = useExportClock([pendingSubmit]);

  useEffect(() => {
    if (!visibilityRead) return;
    const controller = new AbortController();
    void visibilityRead.read(visibilityRead.selection, controller.signal).then(visible => {
      if (controller.signal.aborted) return;
      setVisibilityFailed(false);
      if (visible) setVisibleSubmit(visibilityRead);
    }, () => { if (!controller.signal.aborted) setVisibilityFailed(true); /* 没读到当前权限：继续遮着原操作内容。 */ });
    return () => controller.abort();
  }, [visibilityRead]);

  useEffect(() => {
    const applyConflict = (task: ExportTask) => task.type === "CUSTOMER_DETAIL" && task.mine && !task.maskingConflict
      && ports.downloadBlock(task.taskId) === "MASKING_CONFLICT" ? { ...task, ...EXPORT_TASK_MASKING_CONFLICT } : task;
    const sync = () => {
      setPendingSubmit(ports.pendingSubmit());
      setRows(current => current?.map(applyConflict) ?? null);
      setDetail(current => current && applyConflict(current));
      setDownloadFailed(current => {
        if (current?.outcome.kind !== "retry" || ports.downloadBlock(current.taskId) !== "MASKING_CONFLICT") return current;
        const task = current.outcome.task;
        return { taskId: current.taskId, outcome: { kind: "masking-conflict", task: task && applyConflict(task) } };
      });
    };
    const unsubscribe = ports.subscribePending(sync);
    sync();
    return unsubscribe;
  }, [ports.pendingSubmit, ports.subscribePending, ports.downloadBlock]);
  useEffect(() => {
    if (!canReadList) return;
    const url = new URL(window.location.href);
    url.searchParams.set("view", "exports");
    url.searchParams.set("exportView", "MINE");
    url.searchParams.set("page", String(page));
    if (pageSize === 10) url.searchParams.delete("pageSize");
    else url.searchParams.set("pageSize", String(pageSize));
    window.history.replaceState(null, "", url);
  }, [page, pageSize, canReadList]);

  const clearPrivateRead = () => {
    setRows(null); setPager(null); setDetail(null); setOpenId(null); setDownloadFailed(null);
  };
  const permissionLost = (refreshShell = true) => {
    clearPrivateRead();
    if (refreshShell) announcePermissionDenied();
    ports.invalidateAccess();
  };
  const forgetTaskRead = (taskId: string) => {
    setRows(list => list?.filter(row => row.taskId !== taskId) ?? null);
    if (openId === taskId) { setDetail(null); setOpenId(null); }
    setRefresh(value => value + 1);
  };

  useEffect(() => {
    if (!canReadList) {
      lastListQuery.current = null;
      setRefreshing(false);
      return;
    }
    const controller = new AbortController();
    const sameConditions = lastListQuery.current === listQuery;
    lastListQuery.current = listQuery;
    if (!sameConditions) setRows(null);
    setReadError("");
    setRefreshing(sameConditions);
    onRefreshingChange?.(sameConditions);
    const { read, page, pageSize } = listQuery;
    read(page, pageSize, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      const lastPage = Math.max(1, Math.ceil(result.total / pageSize));
      if (page > lastPage) { setRows(null); setPage(lastPage); return; }
      setRows(result.rows); setPager({ total: result.total, page, pageSize });
    }, error => {
      if (controller.signal.aborted || isSupportSessionExpired(error)) return;
      if (isExportPermissionDenied(error)) { permissionLost(); return; }
      setRows(null); setPager(null);
      setReadError(displayAdminReadError(error) || "导出记录没加载出来，请重试。");
    }).finally(() => {
      if (controller.signal.aborted) return;
      setRefreshing(false);
      onRefreshingChange?.(false);
    });
    return () => { controller.abort(); onRefreshingChange?.(false); };
  }, [canReadList, listQuery, refresh, refreshKey, onRefreshingChange]);

  // 同一任务重读时保留抽屉，禁用下载；失败不留旧内容（ST-32、ST-36）。
  useEffect(() => {
    setDetail(current => current?.taskId === openId && !recoveryOnly ? current : null);
    if (!openId || recoveryOnly) { setDetailStatus(null); return; }
    const controller = new AbortController();
    setDetailStatus("loading");
    ports.task(openId, controller.signal).then(task => {
      if (!controller.signal.aborted) { setDetail(task); setDetailStatus(null); }
    }, error => {
      if (controller.signal.aborted || isSupportSessionExpired(error)) return;
      setDetail(null);
      if (isExportPermissionDenied(error)) { permissionLost(); return; }
      if (exportTaskHidden(error)) { forgetTaskRead(openId); return; }
      setDetailStatus("error");
    });
    return () => controller.abort();
  }, [openId, ports.task, taskRefresh, refreshKey, recoveryOnly]);

  const download = (task: ExportTask) => {
    setDownloadFailed(null);
    void ports.download(task.taskId).then(outcome => {
      if (outcome.kind === "downloaded" || outcome.sessionExpired) return;
      if (outcome.permissionDenied) { permissionLost(outcome.permissionDenied === true); return; }
      setDownloadFailed({ taskId: task.taskId, outcome });
      setRows(list => list?.flatMap(row => row.taskId !== task.taskId ? [row] : outcome.task ? [outcome.task] : []) ?? null);
      if (outcome.task) {
        setDetail(outcome.task); setOpenId(task.taskId);
      } else {
        setDetail(null); setOpenId(null);
        setSettled(list => [{ key: `download:${task.taskId}`, label: "下载没有完成", text: exportDownloadMessage(outcome.kind) },
          ...list.filter(row => row.key !== `download:${task.taskId}`)]);
      }
    });
  };
  const stillUnknown = (key: string, line: string) => setAnswers(map => ({ ...map, [key]: { tag: <StatusTag tone="warn">{line === RETRY_EXPIRED_TEXT ? "已过期" : "仍未知"}</StatusTag>, line } }));
  const querySubmit = (original: PendingSubmit) => {
    const key = original.operationId;
    setQuerying(key);
    setReceiptVisibility({ key, refreshKey, retry: visibilityRetry, visible: false });
    setAnswers(map => {
      const next = { ...map };
      delete next[key];
      return next;
    });
    ports.lookupSubmit().then(found => {
      const visible = found.originalView !== undefined;
      setReceiptVisibility({ key, refreshKey, retry: visibilityRetry, visible });
      if (found.kind === "matched") {
        setSettled(list => [{ key, label: "提交导出", text: exportReceiptSummary(found.rows), mine: true, receipt: found.rows }, ...list]);
        setRefresh(value => value + 1);
        // 只有待确认区的页面（没有负责组）：查到申请后重读一次能看什么，页面换成「我的申请」。
        if (recoveryOnly) ports.invalidateAccess();
      } else if (found.kind === "partial") {
        setAnswers(map => ({ ...map, [key]: { tag: acceptedTag, line: EXPORT_PARTIAL_RECEIPT + exportVisibleReceiptSummary(found.rows), receipt: found.rows } }));
        setRefresh(value => value + 1);
        if (recoveryOnly && found.rows.length) ports.invalidateAccess();
      } else if (found.kind === "check-failed" || found.kind === "pending" && original.acceptedRequestId) {
        const line = found.kind === "check-failed" ? "这次查询失败。" : "这次没查到看得到的结果。" + exportPreviousReceipt(found.previous);
        if (original.acceptedRequestId) setAnswers(map => ({ ...map, [key]: { tag: acceptedTag, line: EXPORT_PARTIAL_RECEIPT + line } }));
        else stillUnknown(key, line);
      } else if (found.kind === "cleared") setSettled(list => [{ key, label: "提交导出",
        text: visible ? "这次提交没有执行，原理由已保留，可以重新导出。" : "这次提交没有执行。", mine: visible }, ...list]);
      else if (!original.acceptedRequestId) stillUnknown(key, found.kind === "missing" ? "找不到本浏览器标签页保存的原操作。"
        : found.expired ? "还没查到这次提交的结果。" : "还没查到这次提交的结果，先保持锁定，稍后再查。");
    }, error => {
      if (isSupportSessionExpired(error) || error instanceof AdminAuthEpochChangedError) return;
      if (isExportPermissionDenied(error)) { permissionLost(); return; }
      if (!original.acceptedRequestId) stillUnknown(key, "这次查询没连上，原操作还没确定。稍后再点「查询原操作」。");
    }).finally(() => setQuerying(null));
  };
  const queryButton = (key: string, onClick: () => void) => <Button size="sm" loading={querying === key} loadingText="正在查询…" disabledReason={querying && querying !== key ? "等上一条查完" : undefined} onClick={onClick}>查询原操作</Button>;
  const unknownTag = <StatusTag tone="warn">结果未知</StatusTag>;
  const acceptedTag = <StatusTag tone="progress">已受理</StatusTag>;
  // 过期后发出时间照样写着，原操作和查询入口都留着（OP-153）。
  // 过期后照样查得了：这次查询的反馈（不含申请内容）接在过期句后面。
  const expiredResult = (at: string, answer?: { line: string }) => ({ tag: <StatusTag tone="warn">已过期</StatusTag>,
    line: `${at} 发出；${RETRY_EXPIRED_TEXT}${answer && answer.line !== RETRY_EXPIRED_TEXT ? `这次查询：${answer.line}` : ""}` });
  const scopeNoted = <T extends { line: string }>(shown: T | undefined) => shown && visibilityFailed ? { ...shown, line: `${shown.line}原来的导出范围没读到，原填写内容先不显示。` } : shown;
  const recovery: RecoveryItem[] = [
    ...(pendingSubmit ? [{
      key: pendingSubmit.operationId, createdAt: pendingSubmit.createdAt, object: hidePendingScope ? "提交导出" : `提交导出 · ${pendingSubmit.query.month} · ${pendingSubmit.query.types.map(type => EXPORT_LABEL[type]).join("、")}`,
      tag: pendingSubmit.acceptedRequestId ? acceptedTag : unknownTag,
      line: `${pendingSubmit.acceptedRequestId ? EXPORT_PARTIAL_RECEIPT : `${businessStamp(pendingSubmit.createdAt)} 发出后没收到结果；先查询原操作，不要再点提交。`}${visibilityFailed ? "原来的导出范围没读到，原填写内容先不显示。" : ""}`,
      // 有查询结果时面板只显示结果那一行：原范围没读到的说明跟过去，不被盖掉。
      result: scopeNoted(!pendingSubmit.acceptedRequestId && now >= pendingSubmit.expiresAt ? expiredResult(businessStamp(pendingSubmit.createdAt), answers[pendingSubmit.operationId]) : answers[pendingSubmit.operationId]),
      actions: <>{queryButton(pendingSubmit.operationId, () => querySubmit(pendingSubmit))}{visibilityFailed && <Button size="sm" onClick={() => setVisibilityRetry(value => value + 1)}>重读原范围</Button>}</>,
      detail: !hidePendingScope && <p>理由：{pendingSubmit.reason}</p>, tech: <TechInfo commandKey={pendingSubmit.operationId} />,
    }] : []),
  ];
  const acceptedOriginals = pendingSubmit?.acceptedRequestId ? 1 : 0;
  const anyExpired = now >= (pendingSubmit?.expiresAt ?? Infinity);
  const sub = rows && pager ? `本人提交的 · ${pager.total} 条` : undefined;
  const open = detail?.taskId === openId ? detail : null;

  const recoveryPanel = <>
    <RecoveryPanel title={recoveryTitle(recovery.length - acceptedOriginals, 0, 0, acceptedOriginals)} label={`导出操作：${recoveryTitle(recovery.length - acceptedOriginals, 0, 0, acceptedOriginals)}`} items={recovery}
      explain="提交导出没收到结果时，原操作和理由存在这个浏览器标签页里。先按原操作查询，查到之前不要重做；关掉标签页这些记录就没了。"
      foot={anyExpired ? <ExportAuditLink /> : undefined} />
    {settled.map(row => <SettledLine key={row.key} label={row.label} text={row.text}
      action={recoveryOnly ? undefined : row.taskId ? <Button size="sm" variant="ghost" onClick={() => setOpenId(row.taskId!)}>查看</Button>
        : row.mine && persona.canReadMine ? <Button size="sm" variant="ghost" onClick={() => { setOpenId(null); setPage(1); setRefresh(value => value + 1); }}>看我的导出</Button> : undefined}
      onDismiss={() => setSettled(list => list.filter(item => item.key !== row.key))} />)}
  </>;
  if (recoveryOnly) return recoveryPanel;

  return <>
    {recoveryPanel}
    <Panel title="导出记录" sub={sub} explain="提交后就能下载；下载链接每次获取后 24 小时内有效。">
      {readError ? <BlockState state="error" title="导出记录加载失败" detail={readError} onRetry={() => setRefresh(value => value + 1)} />
        : !rows ? <BlockState state="loading" title="正在加载…" />
        : !rows.length ? <BlockState state="empty" title="暂无导出记录"
          detail={persona.canExport ? "点页头「导出业绩」提交后，会显示在这里。" : "提交过的业绩导出会显示在这里。"} />
        : <>
          {rows.some(row => row.scopeLost) && <p className="m1-export-lost">这些导出的范围和行数现在看不到。</p>}
          <Table label="导出记录" className="m1-export-table"><thead><Tr>
            <Th>导出内容</Th><Th>范围 · 月份</Th><Th>状态</Th><Th>提交时间（{zone}）</Th><Th align="right">行数</Th><Th sticky="end" fit>操作</Th>
          </Tr></thead><tbody>{rows.map(task => {
            const status = exportStatus(task);
            // 申请脱敏、文件却是完整的客户明细：常显原因，不归到权限上（B186 补充 §5、OP-126）；昵称写申请的模式，不写成没有值（ST-45）。
            const conflict = ports.downloadBlock(task.taskId) === "MASKING_CONFLICT";
            return <Tr key={task.taskId} selected={openId === task.taskId} onOpen={refreshing ? undefined : () => setOpenId(task.taskId)}>
              <Td><Cell main={task.type === "CUSTOMER_DETAIL" ? <>{EXPORT_LABEL[task.type]}<span className="rd-weak"> · 昵称 {conflict ? "申请脱敏" : maskingLabel(task.masking)}</span></> : EXPORT_LABEL[task.type]} sub={<span data-mono="">编号 {task.taskId}</span>} /></Td>
              <Td>{task.scopeLost ? "—" : <Cell main={task.scope ?? "—"} sub={task.month ?? "—"} />}</Td>
              <Td><Cell main={conflict && task.state === "READY" ? MASKING_CONFLICT_TAG : <StatusTag tone={status.tone}>{status.label}</StatusTag>} sub={conflict ? "系统给的是完整，没有交付" : status.line} /></Td>
              <Td><span className="sa-nowrap"><ListTime value={task.requestedAt} /></span></Td>
              <Td align="right"><Cell num main={task.rows === null ? "—" : task.rows.toLocaleString("en-US")} /></Td>
              <Td sticky="end" fit>{task.state === "READY"
                ? <Button size="sm" disabledReason={conflict ? "文件模式和申请不符，不能下载" : task.canDownload ? refreshing ? REFRESHING : undefined : "你现在不能下载"} onClick={() => download(task)}>下载</Button>
                : <Button size="sm" disabledReason={refreshing ? REFRESHING : undefined} onClick={() => setOpenId(task.taskId)}>查看</Button>}</Td>
            </Tr>;
          })}</tbody></Table>
        </>}
      {canReadList && !readError && pager && <Pager label="导出记录" sizeLabel="导出记录每页条数" {...pager} loading={!rows || refreshing} sizes={EXPORT_SIZES} onPage={setPage} onPageSize={size => { setPageSize(size); setPage(1); }} />}
    </Panel>

    {openId && !open && detailStatus && <Drawer open title="导出记录" onClose={() => setOpenId(null)}>
      <BlockState state={detailStatus} title={detailStatus === "loading" ? "正在加载…" : "导出记录加载失败"} onRetry={detailStatus === "error" ? () => setTaskRefresh(value => value + 1) : undefined} />
    </Drawer>}
    {open && <TaskDrawer task={open} zone={zone} rows={rows ?? []} refreshing={refreshing || detailStatus === "loading"} conflict={ports.downloadBlock(open.taskId) === "MASKING_CONFLICT"}
      downloadFailed={downloadFailed?.taskId === open.taskId ? downloadFailed.outcome : undefined}
      onNav={setOpenId} onClose={() => setOpenId(null)} onDownload={() => download(open)} onReread={() => setTaskRefresh(value => value + 1)} />}
  </>;
}

function TaskDrawer({ task, zone, rows, refreshing, conflict, downloadFailed, onNav, onClose, onDownload, onReread }: {
  task: ExportTask; zone: string; rows: ExportTask[];
  refreshing: boolean;
  conflict: boolean;
  downloadFailed?: Exclude<ExportDownload, { kind: "downloaded" }>;
  onNav: (id: string) => void; onClose: () => void; onDownload: () => void;
  /** 只重读这一条任务（GET），不重发、不解除。 */
  onReread: () => void;
}) {
  const status = exportStatus(task);
  const generating = task.state === "PENDING_GENERATION" || task.state === "APPROVED";
  const label = EXPORT_LABEL[task.type];
  const index = rows.findIndex(row => row.taskId === task.taskId);
  // 数据导出不审批：只有改规则前已经批准、驳回或撤回的明细，详情里才留「审批」这一步（历史照旧能看）。
  const decided = DETAIL(task) && (!!task.decidedAt || task.state === "WITHDRAWN" || task.state === "REJECTED" || task.state === "APPROVED");
  const submitted = <ListTime value={task.requestedAt} />;
  const steps = [
    { label: "提交", sub: submitted, state: "done" as const },
    // 撤回的申请停在审批前：这一步写「已撤回」，不算走完。
    ...(decided ? [{ label: "审批", sub: task.state === "WITHDRAWN" ? "已撤回" : task.decidedAt ? <span className="sa-nowrap"><ListTime value={task.decidedAtRaw ?? task.decidedAt} /> {task.state === "REJECTED" ? "驳回" : "批准"}</span> : "—", state: task.state === "WITHDRAWN" ? "todo" as const : task.state === "REJECTED" ? "failed" as const : "done" as const }] : []),
    { label: "生成文件", sub: task.state === "READY" || task.state === "EXPIRED" ? DETAIL(task) ? "已生成" : submitted : task.state === "FAILED" ? "没生成" : generating ? task.failure ? "没生成" : "进行中" : task.state === "PENDING_APPROVAL" ? "系统升级后" : task.state === "REJECTED" || task.state === "WITHDRAWN" ? "不生成" : "—", state: task.state === "FAILED" || generating && task.failure ? "failed" as const : generating ? "current" as const : task.state === "READY" || task.state === "EXPIRED" ? "done" as const : "todo" as const },
    { label: "下载", sub: conflict ? "不能下载" : task.mine ? "你本人" : "提交人", state: task.state === "READY" && !conflict ? "current" as const : "todo" as const },
  ];
  const month = task.month ? `${task.month}（截至 ${task.asOf ? formatBusinessTimeCompact(task.asOf, "—") : "—"}，${zone}）` : "—";
  const content = `${label}（${task.rows?.toLocaleString("en-US") ?? "—"} 行，${task.columns.total} 列）`;
  // 底部常显：现在为什么不能下载。
  const note = task.state === "PENDING_APPROVAL" ? "改规则前提交的明细，系统升级后自动生成，生成后就能下载。"
    : task.failure === "SCOPE_HIDDEN" ? "文件没生成；你现在的范围看不到原因。请超级管理员在「客服与分组」恢复负责组，或在「运营账号与权限」恢复导出权限。"
    : (task.state === "APPROVED" || task.state === "FAILED") && task.failure === "SCOPE_LOST_BEFORE_GENERATE" ? task.decidedAt ? "已批准，但生成前你已没有这个范围的权限，文件没有生成。要导出请先恢复权限，再重新导出。" : "生成前你已没有这个范围的权限，文件没有生成。要导出请先恢复权限，再重新导出。"
    : (task.state === "APPROVED" || task.state === "FAILED") && task.failure ? task.decidedAt ? "文件没生成出来，不能下载。批准记录还在；请重新导出。" : "文件没生成出来，不能下载。请重新导出。"
    : task.state === "APPROVED" ? "还不能下载：已批准，文件还在生成。生成好会变成「可下载」。"
    : task.state === "PENDING_GENERATION" ? "文件还在等待生成。"
    : task.state === "READY" && conflict ? <>文件模式和申请不符，没有交付：申请的客户昵称是脱敏，文件却是完整的。<span className="rd-keep">要文件请重新导出。</span></>
    : task.state === "READY" && !task.canDownload ? "文件还在，但你现在没有这个范围的权限，不能下载。恢复权限、文件还在保留期内时，可以下载同一份。"
    : task.state === "REJECTED" ? "已驳回，不会生成文件。要用请重新导出。"
    : task.state === "EXPIRED" ? "文件已过保留期，不能再下载，也不能重新获取。要用请重新导出。"
    : undefined;
  // 模式不符的任务原申请已归档，页面上方没有它的记录：核对就在这条任务上，只读（OP-153）。
  const conflictNote = task.state === "READY" && conflict;
  const footer = <Decision note={note} explain={conflictNote ? "「刷新这条任务」只刷新这一条，不重发导出，也不解除模式不符。" : undefined}
        others={<>{conflictNote && <Button disabledReason={refreshing ? REFRESHING : undefined} onClick={onReread}>刷新这条任务</Button>}<Button onClick={onClose}>关闭</Button></>}
        primary={task.state === "READY" && task.canDownload && !downloadFailed ? <Button variant="primary" disabledReason={refreshing ? REFRESHING : undefined} onClick={onDownload}>下载</Button> : undefined} />;

  return <Drawer open title={`${label}导出`} sub={conflictNote ? MASKING_CONFLICT_TAG : <StatusTag tone={status.tone}>{status.label}</StatusTag>} onClose={onClose}
    nav={{ onPrev: () => onNav(rows[index - 1].taskId), onNext: () => onNav(rows[index + 1].taskId), hasPrev: index > 0, hasNext: index >= 0 && index < rows.length - 1 }}
    footer={footer}>
    {/* 模式不符时底部那句已经写了不能下载和下一步，不再另出一条（DT-12）。 */}
    {downloadFailed && !(downloadFailed.kind === "masking-conflict" && conflictNote) && <Notice tone="warn" title="下载没有完成" actionBelow action={downloadFailed.kind === "retry" && <Button size="sm" disabledReason={refreshing ? REFRESHING : undefined} onClick={onDownload}>重新获取下载链接</Button>}>{exportDownloadMessage(downloadFailed.kind)}</Notice>}
    <Steps label="导出进度" items={steps} />
    <Facts>
      {task.scopeLost ? <>
        <Fact k="内容">{label}</Fact>
        <Fact k="提交时间">{formatBusinessTimeCompact(task.requestedAt, "—")}（{zone}）</Fact>
        <Fact k="范围、月份和行数">—</Fact>
      </> : <>
        {(!task.mine || task.hasRequesterName) && <Fact k="提交人"><AdminIdentityInline identity={task.requesterIdentity} fallback={task.requester} />{task.requesterIdentity && task.requesterRole ? ` · ${task.requesterRole}` : null}</Fact>}
        {(task.decidedBy || task.decidedAt) && <Fact k={task.state === "REJECTED" ? "谁驳回的" : "谁批的"}>{task.decidedBy ? <AdminIdentityInline identity={task.reviewerIdentity} fallback={task.decidedBy} /> : null}{task.decidedBy && task.decidedAt ? " · " : null}{task.decidedAt}</Fact>}
        {decided && task.state !== "REJECTED" && task.state !== "WITHDRAWN" ? <Fact k="批准理由">{task.decisionReason ?? "—"}</Fact> : null}
        {task.state === "REJECTED" && <Fact k="驳回理由">{task.decisionReason ?? "—"}</Fact>}
        {/* 旧后端撤回时把理由写进同一个 decision_reason；看不到他人理由的精简视图给空，写「—」。 */}
        {task.state === "WITHDRAWN" && <Fact k="撤回理由">{task.decisionReason ?? "—"}</Fact>}
        {task.state === "READY" && <><Fact k="文件">{label}（{task.rows?.toLocaleString("en-US") ?? "—"} 行，{task.columns.total} 列，CSV）</Fact>{!conflict && <Fact k="下载链接">每次获取后 24 小时内有效</Fact>}</>}
        <Fact k="范围">{task.scope ?? "—"}</Fact>
        <Fact k="月份">{month}</Fact>
        {task.state !== "READY" && <Fact k="内容">{content}</Fact>}
        {/* 客户明细按任务记录写实际模式，没有就写「—」（OP-121）。 */}
        {task.type === "CUSTOMER_DETAIL" && <Fact k="客户昵称">{conflictNote ? "申请脱敏，系统给的是完整，没有交付" : maskingLabel(task.masking)}</Fact>}
        {task.state === "PENDING_APPROVAL" && <Fact k="数据覆盖">{task.coverage ?? "—"}</Fact>}
        <Fact k="导出理由">{task.requestReason}</Fact>
      </>}
    </Facts>
    <Fold title="技术信息" summary="任务编号">
      <p data-mono="">任务编号 {task.taskId}</p>
    </Fold>
  </Drawer>;
}

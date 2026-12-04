"use client";

import { permName } from "@/lib/admin/rbac-labels";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import {
  BlockState, Button, Check, Decision, Drawer, Explain, Fact, Facts, Field, Input, Notice, PageHeader, Panel,
  RdPage, Select, StatusTag, Table, Td, Th, Tr,
} from "@/app/components/rd";
import { createA2CommandKey, createA2OperationProposal, fetchA2ProposalByKey, type A2OperationRow } from "@/lib/admin/a2-client";
import { SKU_SERIES_CODES, SKU_SERIES_NAMES } from "@/lib/admin/device-monthly-target";
import { displayAdminError } from "@/lib/admin/error-messages";
import { isExplicitRejection } from "@/lib/admin/explicit-rejection";
import { createPendingMutationStore, isRetryExpired, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { fetchProductSeries, PRODUCT_SERIES_OPERATION, type ProductSeries, type ProductSeriesCatalog } from "@/lib/admin/product-series";
import { roleLabel } from "@/lib/nav/console-nav";
import { businessClock, businessZone } from "@/lib/admin/business-time";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { OperationConfirmModal } from "../design-kit";

const SLOT = "e1-product-series";
type Proposal = Parameters<typeof createA2OperationProposal>[0];
type Receipt = PendingMutationRecord & { request: Proposal; ticketId?: string; verifiedMissing?: boolean };
const operations = createPendingMutationStore<Receipt>({
  storageKey: "nexion-admin-e1-product-series",
  retainExpiredRecords: true,
  isValidRecord: row => row.fingerprint === SLOT && row.request?.command?.op === PRODUCT_SERIES_OPERATION
    && row.request?.command?.domain === "E" && row.request?.target?.type === "catalog_product_series",
});
const errors: Record<string, string> = {
  PRODUCT_SERIES_UNAVAILABLE: "系列清单暂时无法读取，请刷新后重试。",
  PRODUCT_SERIES_INVALID: "系列名称、编码、适用规则或排序有误。",
  PRODUCT_SERIES_DUPLICATE_NAME: "已有同名系列，或系列数量已达上限。",
  PRODUCT_SERIES_REVISION_CONFLICT: "系列清单已有更新，请刷新后重新核对。",
  PRODUCT_SERIES_FAMILY_LOCKED: "系列的产能与任务规则创建后不能更改。",
  // accept() 查到的审批单不是这次的系列修改时抛；A2 读不出回包时抛的是带中文的 A2OutcomeUncertainError，不会落到这里。
  A2_RESPONSE_UNREADABLE: "按原操作查到的审批单不是这次的系列修改，原记录已保留；请到「操作记录与审批」核对。",
};
function seriesError(cause: unknown) {
  const message = cause instanceof Error ? cause.message : "";
  const code = (cause as { backendMessage?: string } | null)?.backendMessage ?? message;
  return errors[code] ?? displayAdminError(cause);
}

type Edit = { original?: ProductSeries; series: ProductSeries; revision: number };

export function ProductSeriesPage({ onBack }: { onBack: () => void }) {
  const session = useAdminAuth(s => s.session);
  const owner = session?.adminId;
  const authorities = session?.authorities ?? [];
  const canRead = authorities.includes("device_e1_read");
  const canWrite = canRead && authorities.includes("device_e1_write")
    && authorities.some(a => a === "platform_a2_proposal_create" || a === "platform_a2_write");
  const [catalog, setCatalog] = useState<ProductSeriesCatalog | null>(null);
  const [readAt, setReadAt] = useState<number | null>(null);
  useEffect(() => { if (catalog) setReadAt(Date.now()); }, [catalog]);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState("");
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<Edit | null>(null);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [pending, setPending] = useState<Receipt>();
  const [recovering, setRecovering] = useState(false);
  const checkingCommand = useRef<string | null>(null);
  const [missingKey, setMissingKey] = useState<string>();
  const activeReceipt = () => operations.list().find(row => !row.verifiedMissing);

  const reload = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    setFailure("");
    try {
      setCatalog(await fetchProductSeries());
    } catch (cause) {
      setCatalog(null);
      setFailure(seriesError(cause));
    } finally {
      setLoading(false);
    }
  }, [canRead]);
  const ownsCurrentSession = useCallback(() => {
    const auth = useAdminAuth.getState();
    return !!owner && auth.session?.adminId === owner && auth.isAuthenticated && !auth.logoutPending;
  }, [owner]);

  const accept = useCallback((record: Receipt, ticket: A2OperationRow) => {
    if (!ownsCurrentSession() || !ticket.mine || ticket.obj !== record.request.obj || ticket.operationCode !== PRODUCT_SERIES_OPERATION)
      throw new Error("A2_RESPONSE_UNREADABLE");
    if (activeReceipt()?.commandKey !== record.commandKey) return;
    if (ticket.status === "pending") {
      operations.remember(SLOT, record.commandKey, { request: record.request, ticketId: ticket.id });
      setPending(activeReceipt());
    } else {
      operations.forget(SLOT, record.commandKey);
      setPending(undefined);
      setMessage(ticket.status === "approved" ? "系列变更已批准并生效。" : "原审批已结束，请核对最新清单。");
    }
  }, [ownsCurrentSession]);

  const recover = useCallback(async (record: Receipt, retry = false, releaseMissing = false) => {
    if (!ownsCurrentSession() || checkingCommand.current === record.commandKey) return;
    checkingCommand.current = record.commandKey;
    setRecovering(true);
    setMessage("");
    setMissingKey(undefined);
    try {
      const ticket = await fetchA2ProposalByKey(record.commandKey, true, "metadata");
      if (!ownsCurrentSession()) return;
      if (ticket) accept(record, ticket);
      else if (!record.ticketId && isRetryExpired(record)) {
        if (releaseMissing) {
          operations.remember(SLOT, record.commandKey, { request: record.request, verifiedMissing: true });
          setPending(activeReceipt());
          setMessage("已核实原操作未建单，可以重新提交。");
        } else {
          setMissingKey(record.commandKey);
          setMessage("已查不到原审批，原号已过重试期限。可以再次核实后解除。");
        }
      } else if (retry && canWrite && !record.ticketId) {
        try {
          accept(record, await createA2OperationProposal(record.request, record.commandKey, "proposal"));
        } catch (err) {
          if (!ownsCurrentSession() || !isExplicitRejection(err)) throw err;
          operations.forget(SLOT, record.commandKey);
          setPending(undefined);
          throw err;
        }
      } else setMessage("还没有查到审批，请按原操作重试或到审批页核对。");
    } catch (cause) {
      if (ownsCurrentSession()) setMessage(seriesError(cause));
    } finally {
      if (ownsCurrentSession()) await reload();
      if (checkingCommand.current === record.commandKey) {
        checkingCommand.current = null;
        setRecovering(false);
      }
    }
  }, [accept, canWrite, ownsCurrentSession, reload]);

  const refresh = useCallback(() => {
    const receipt = activeReceipt();
    return receipt ? recover(receipt) : reload();
  }, [recover, reload]);

  useEffect(() => {
    setDraft(null);
    setReasonOpen(false);
    setMessage("");
    setMissingKey(undefined);
    setPending(activeReceipt());
    void refresh();
  }, [refresh]);

  const sorted = catalog?.series ?? [];
  const editBlock = pending || recovering ? "请先核对原审批" : !catalog ? "读取清单后才能修改" : undefined;
  const start = (row?: ProductSeries, stop = false) => {
    if (!catalog || editBlock) return;
    setMessage("");
    setDraft({ revision: catalog.revision, original: row, series: row
      ? { ...row, enabled: stop ? false : row.enabled }
      : { code: "", name: "", ruleFamily: "S1", enabled: true, showInLadder: true, sortOrder: 0 } });
  };
  const patch = (change: Partial<ProductSeries>) => setDraft(current => current ? { ...current, series: { ...current.series, ...change } } : null);
  const series = draft?.series;
  const valid = !!series && /^[A-Z][A-Z0-9_]{0,31}$/.test(series.code) && !!series.name.trim()
    && [...series.name.trim()].length <= 64 && Number.isInteger(series.sortOrder) && series.sortOrder >= 0 && series.sortOrder <= 9999
    && !sorted.some(row => row.code !== draft?.original?.code && (row.code === series.code
      || row.name.toLowerCase() === series.name.trim().toLowerCase()));
  const action = !draft?.original ? "新增系列" : draft.original.enabled && !series?.enabled ? "停用系列" : "编辑系列";

  return <RdPage>
    <PageHeader pageId="E1" useMenuName={false} title="系列管理" summary="管理商品系列的名称、启用和排序。"
      back={<button type="button" id="series-back" className="rd-link" onClick={onBack}><ArrowLeft size={14} aria-hidden />返回商品管理与上架条件</button>}
      readOnly={canRead && !canWrite ? `你只能查看；修改需要「${permName("device_e1_write")}」等权限` : undefined}
      meta={canRead && <span className="rd-toolbar">
        {readAt !== null && <span>{`${businessClock(readAt)} 加载（${businessZone().label}）`}<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}
        <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={loading || recovering} onClick={() => void refresh()}>刷新</Button>
      </span>}
      actions={canRead && canWrite ? <Button variant="primary" disabledReason={editBlock} onClick={() => start()}>+ 新增系列</Button> : undefined} />
    {!canRead ? <BlockState state="denied" title="没有商品系列读取权限" /> : <>
      {pending && <Notice tone={pending.ticketId ? "progress" : "warn"}
        title={pending.ticketId ? "系列修改等待审批" : "原操作结果未知"}
        action={<><Button size="sm" disabled={recovering} onClick={() => void recover(pending)}>查询原操作</Button>
          {!pending.ticketId && canWrite && !isRetryExpired(pending) && <Button size="sm" disabled={recovering} onClick={() => void recover(pending, true)}>按原操作重试</Button>}
          {missingKey === pending.commandKey && <Button size="sm" disabled={recovering} onClick={() => void recover(pending, false, true)}>再次核实并解除</Button>}
          <Link className="rd-link" href="/platform/audit?domain=E">操作记录与审批</Link></>}>{pending.ticketId ?? "查询原操作后可以继续核对。"}</Notice>}
      {message && <p role="status">{message}</p>}
      {failure ? <BlockState state="error" title="系列清单加载失败" detail={failure} retryKey="e1-product-series-read" onRetry={recovering ? undefined : () => void refresh()} />
        : !catalog ? <BlockState state="loading" title="正在读取系列…" />
        : <Panel title="商品系列" flush>
          <Table label="商品系列">
            <thead><tr><Th>系列名称</Th><Th>系列编码</Th><Th>适用产能与任务规则</Th><Th>算力阶梯</Th>
              <Th align="right">排序</Th><Th>状态</Th><Th>操作</Th></tr></thead>
            <tbody>{sorted.map(row => <Tr key={row.code}>
              <Td>{row.name}</Td><Td>{row.code}</Td><Td>{SKU_SERIES_NAMES[row.ruleFamily]}</Td>
              <Td>{row.showInLadder ? "展示" : "—"}</Td><Td align="right">{row.sortOrder}</Td>
              <Td><StatusTag tone={row.enabled ? "ok" : "neutral"}>{row.enabled ? "已启用" : "已停用"}</StatusTag></Td>
              <Td>{canWrite ? <span className="rd-row-actions"><Button size="sm" disabledReason={editBlock} onClick={() => start(row)}>编辑</Button>
                {row.enabled && <Button size="sm" disabledReason={editBlock} onClick={() => start(row, true)}>停用</Button>}</span> : "—"}</Td>
            </Tr>)}</tbody>
          </Table>
        </Panel>}
    </>}
    {draft && series && <Drawer open title={action} onClose={() => setDraft(null)}
      footer={<Decision primary={<Button variant="primary" disabledReason={valid ? undefined : "请核对系列名称、编码和排序"} onClick={() => setReasonOpen(true)}>提交确认</Button>}
        others={<Button onClick={() => setDraft(null)}>取消</Button>} />}>
      <div className="rd-form-grid">
        <Field label="系列名称" required><Input value={series.name} maxLength={64} onChange={e => patch({ name: e.target.value })} /></Field>
        <Field label="系列编码" required explain="使用大写字母、数字或下划线，创建后固定。"><Input value={series.code} maxLength={32}
          readOnly={!!draft.original} onChange={e => patch({ code: e.target.value.toUpperCase() })} /></Field>
        <Field label="适用产能与任务规则" required explain="新系列沿用所选的现有规则。"><Select aria-label="适用产能与任务规则" value={series.ruleFamily} disabled={!!draft.original}
          onChange={value => patch({ ruleFamily: value as ProductSeries["ruleFamily"] })}
          options={SKU_SERIES_CODES.map(code => ({ value: code, label: SKU_SERIES_NAMES[code] }))} /></Field>
        <Field label="阶梯排序" required explain="从阶梯底部向上，数字小的在下方。"><Input type="number" min={0} max={9999}
          value={Number.isNaN(series.sortOrder) ? "" : series.sortOrder}
          onChange={e => patch({ sortOrder: e.target.value === "" ? NaN : Number(e.target.value) })} /></Field>
        <Check label="启用系列" checked={series.enabled} onChange={e => patch({ enabled: e.target.checked })} />
        <Check label="在算力阶梯显示" checked={series.showInLadder} onChange={e => patch({ showInLadder: e.target.checked })} />
      </div>
    </Drawer>}
    {reasonOpen && draft && series && <OperationConfirmModal briefKind="config" action={action} title={action + " · " + series.name}
      detail="另一位有商品修改和审批权限的超级管理员批准后生效。停用后，已有商品保留原系列，SKU 下拉框停止提供该系列，算力阶梯隐藏该行。"
      facts={<Facts><Fact k="原名称">{draft.original?.name ?? "未创建"}</Fact><Fact k="新名称">{series.name}</Fact>
        <Fact k="规则">{SKU_SERIES_NAMES[series.ruleFamily]}</Fact><Fact k="状态">{series.enabled ? "启用" : "停用"}</Fact>
        <Fact k="阶梯">{series.showInLadder ? "展示" : "隐藏"}</Fact><Fact k="排序">{series.sortOrder}</Fact></Facts>}
      confirmLabel="提交审批" onClose={() => setReasonOpen(false)} onConfirm={async reason => {
        if (!session || !canWrite || !valid || !ownsCurrentSession())
          throw new Error("当前不能提交，请核对账号与权限。");
        if (activeReceipt()) throw new Error("先核对原操作。");
        const key = createA2CommandKey(SLOT);
        const request: Proposal = {
          action: action + " · " + series.name.trim(), obj: series.code,
          beforeValue: draft.original?.name ?? "未创建", afterValue: series.name.trim(),
          operator: session.operator || session.username, operatorRole: roleLabel(session.role),
          type: "param", amplifies: false, sos: false, roleGate: "另一位有商品修改和审批权限的超级管理员",
          reason, sourceDomain: "E1", target: { domain: "E", type: "catalog_product_series", id: series.code },
          command: { domain: "E", op: PRODUCT_SERIES_OPERATION, params: {
            expectedRevision: draft.revision, series: { ...series, name: series.name.trim() },
          } },
        };
        operations.remember(SLOT, key, { request });
        const record = operations.list().find(row => row.commandKey === key);
        if (!record || !operations.isDurablyStored(SLOT, key)) {
          operations.forget(SLOT, key);
          throw new Error("浏览器无法保存原请求，这次没有提交。");
        }
        setPending(record);
        try {
          const ticket = await createA2OperationProposal(request, key, "proposal");
          accept(record, ticket);
          if (ticket.status !== "pending") await reload();
        } catch (cause) {
          if (!ownsCurrentSession()) return;
          if (isExplicitRejection(cause)) {
            operations.forget(SLOT, key);
            setPending(undefined);
            throw new Error(seriesError(cause));
          }
          setMessage("没有收到确定结果，请查询原操作。");
        }
        setReasonOpen(false);
        setDraft(null);
      }} />}
  </RdPage>;
}

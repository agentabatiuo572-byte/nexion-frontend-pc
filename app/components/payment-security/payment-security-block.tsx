"use client";

/**
 * 改版页面里的支付安全，用户详情和专属会话共用。数据和详情弹窗沿用 PaymentSecurityDetail，这里只换外观：
 * 没事时收成一行，有异常、读取失败、有待确认的解除时展开并上色（DP-05、DP-04）。
 * 「有没有异常」交给页面，首屏的结论句和折叠组的摘要都要用（DP-03、PG-53）。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { RefreshCcw } from "lucide-react";
import { ListTime, BlockState, Button, Fact, Facts, Fold, Notice, StatusTag } from "@/app/components/rd";
import { PaymentSecurityDetail, paymentSecurityStateText } from "./payment-security-card";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { PaymentPasswordApiError, pendingPaymentRelease, type PaymentSecurityPort } from "@/lib/admin/payment-password-client";
import type { PaymentSecurityRecord, PaymentSecuritySummary } from "@/lib/admin/payment-password-contract";
import { useAdminAuth } from "@/lib/store/admin-auth";

/** reloading：读失败后正在重读，结果回来前不算失败也不算没事，页面结论和分区导航写在途（ST-30、ST-31，BUG-746）。 */
export type PaymentSecurityState = "loading" | "reloading" | "failed" | "denied" | "clear" | "exception";

const message = (failure: unknown) => failure instanceof Error ? failure.message : "支付安全信息未确认，请重新加载。";
const actionText = (record: PaymentSecurityRecord) => record.type === "PAYMENT_PASSWORD_EXCEPTION" ? "解除异常标记" : "解除锁定";
const stateText = (record: PaymentSecurityRecord) => record.type === "UNSUPPORTED" ? "异常类型未确认"
  : record.state === "ACTIVE" && record.type === "PAYMENT_PASSWORD_EXCEPTION" ? "待核查" : paymentSecurityStateText[record.state];

function stateTag(record: PaymentSecurityRecord) {
  if (record.type === "UNSUPPORTED") return <StatusTag tone="done">{stateText(record)}</StatusTag>;
  if (record.state === "ACTIVE") return <StatusTag tone="warn">{stateText(record)}</StatusTag>;
  return <StatusTag tone={record.state === "RELEASED" ? "ok" : "done"}>{stateText(record)}</StatusTag>;
}

/** 判断要点、折叠摘要用的一句：锁定写「支付密码已锁定」，异常标记写「支付密码待核查」，其余照状态词。 */
const summaryText = (record: PaymentSecurityRecord) => record.state === "ACTIVE" && record.type === "PAYMENT_PASSWORD_LOCK" ? "支付密码已锁定" : record.state === "ACTIVE" && record.type === "PAYMENT_PASSWORD_EXCEPTION" ? "支付密码待核查" : stateText(record);

export function PaymentSecurityBlock({ port, userLabel, reloadKey = 0, canRelease, retryMissingRelease, writeBlockedReason, onWriteBusy, onState, onRetry, onOpenDetail, group = false, flat = false }: {
  port: PaymentSecurityPort;
  userLabel: string;
  /** 页面刷新时变，这一块跟着重读。 */
  reloadKey?: number | string;
  /** 有独立解除权限才给入口（OP-124）。能不能解除这一条还看后端 capability。 */
  canRelease: boolean;
  retryMissingRelease?: boolean;
  writeBlockedReason?: string;
  onWriteBusy?: (busy: boolean) => void;
  /** summary：这一块的一句话（同折叠摘要），页面的判断要点可以直接用。 */
  onState?: (state: PaymentSecurityState, pending: boolean, summary: string, reading: boolean) => void;
  /** 点了失败卡的「重试」或块里的「刷新」：页面可以让这一块所在的折叠组读到后也保持展开（焦点不被收起藏掉）。 */
  onRetry?: () => void;
  /** 宿主自己放详情（同一抽屉、同一弹窗里换内容，BUG-826）：传了就交给宿主，不再开详情抽屉。 */
  onOpenDetail?: (selected: { id: string; release: boolean }) => void;
  /** 和旁边的折叠组同一种外观（带边的块，DT-22）：标题行不放按钮，「刷新」放进块内和「查看详情」同一行。不传时样子不变。 */
  group?: boolean;
  /** v3.1 详情页签内平铺块：无折叠外壳，标题 + 键值条，按详情样板展示。 */
  flat?: boolean;
}) {
  const session = useAdminAuth((state) => state.session), epoch = useAdminAuth((state) => state.authEpoch);
  const [summary, setSummary] = useState<PaymentSecuritySummary | null>(null);
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [selected, setSelected] = useState<{ id: string; release: boolean } | null>(null);
  const generation = useRef(0);
  const owner = session?.adminId ?? 0;
  /** 上次读到的摘要是哪个用户、哪个会话的：同一个时重读（「刷新」、页头刷新、更新事件）保留它，换了才清。 */
  const shownFor = useRef("");
  const box = useRef<HTMLDivElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  /** 在「刷新」上按下后这次重读失败或变成无权限：「刷新」跟着摘掉，焦点交给这一块的失败卡（ST-56）。 */
  const handBack = useRef(false);
  const displayRead = useRef<AbortController | null>(null);
  const load = useCallback(async (readback = false) => {
    const id = ++generation.current;
    displayRead.current?.abort();
    const controller = !readback && port.surface === "support" ? new AbortController() : null;
    displayRead.current = controller;
    const identity = `${port.key}:${owner}:${epoch}`;
    // 同条件重读：上次的事实和这一组的开合都留着，写「正在重新加载」，解除先不能点；读到新结果再换（ST-32，BUG-746 F09）。
    // 失败卡在重读期间留着写「重试中…」，结果回来再换：先清掉错误会卸下失败卡，焦点掉到页面上（BUG-710）。
    if (shownFor.current !== identity) setSummary(null);
    setLoading(true); setPending(!!pendingPaymentRelease(owner, port.userId));
    try {
      const next = await port.summary(controller?.signal);
      if (id === generation.current) { setSummary(next); setError(""); setDenied(false); shownFor.current = identity; }
    } catch (failure) {
      if (id === generation.current) {
        // 重读失败不留旧事实，只留失败卡（ST-34、ST-36）。
        handBack.current = document.activeElement === refreshButton.current;
        setSummary(null);
        shownFor.current = "";
        if (failure instanceof PaymentPasswordApiError && failure.status === 403) {
          setSelected(null);
          setError("");
          setDenied(true);
        } else setError(message(failure));
      }
    } finally {
      if (id === generation.current) setLoading(false);
    }
  }, [port, owner, epoch]);
  useEffect(() => {
    if (owner) void load();
    const refresh = () => { void load(true); };
    window.addEventListener("nexion-payment-security-updated", refresh);
    return () => { generation.current++; displayRead.current?.abort(); window.removeEventListener("nexion-payment-security-updated", refresh); };
  }, [load, owner, reloadKey]);
  const record = summary?.record;
  /** 同条件重读在途：上次的摘要还在。 */
  const refreshing = loading && !!summary;
  // 状态未确认的记录不算没事。同条件重读时按上次读到的事实报，结论、导航和组的开合都不变（ST-32）。
  const state: PaymentSecurityState = error ? loading ? "reloading" : "failed" : denied ? "denied" : loading && !summary ? "loading" : record?.state === "UNKNOWN" ? "failed" : record?.state === "ACTIVE" ? "exception" : "clear";
  useLayoutEffect(() => {
    if (!handBack.current || loading || !(error || denied)) return;
    handBack.current = false;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    const card = box.current?.querySelector<HTMLElement>(".rd-block-state");
    (card?.querySelector<HTMLElement>("button") ?? card)?.focus({ preventScroll: true });
  }, [loading, error, denied]);
  const showPending = pending && !denied;
  // 重试在途只有「重试中…」一种状态，摘要先不写「加载失败」（ST-30、ST-31）。
  const line = error ? loading ? "" : "加载失败" : denied ? "· 无权限" : loading && !summary ? "正在加载…" : record ? summaryText(record) : "支付密码无异常";
  const reading = flat && loading;
  useEffect(() => { onState?.(state, showPending, line, reading); }, [onState, state, showPending, line, reading]);
  const open = (next: { id: string; release: boolean }) => onOpenDetail ? onOpenDetail(next) : setSelected(next);
  const pendingRow = showPending ? pendingPaymentRelease(owner, port.userId) : null;
  // 折叠标题的摘要：有待确认的解除时说这件事（注意色），不在「无异常」上标橙（DT-13）；页面拿到的 line 不变。
  const foldLine = showPending && summary ? record?.state === "ACTIVE" ? `${line} · 有一笔解除结果未知` : "有一笔解除结果未知" : line;
  const refresh = !denied && !error && <Button ref={refreshButton} variant={flat ? "ghost" : "secondary"} size="sm" aria-label="刷新支付安全" icon={<RefreshCcw size={13} aria-hidden />} loading={loading} onClick={() => { onRetry?.(); void load(); }}>刷新</Button>;
  if (!session) return null;
  if (flat) {
    return (
      <>
        <section className="ud-blk" aria-label="支付安全">
          <div className="ud-blk-hd">
            <h3>支付安全</h3>
            {summary && <span className="ud-blk-sub" role="status">数据时间 <ListTime value={summary.observedAt} />（{businessZone().label}）{refreshing && " · 正在重新加载…"}</span>}
            {refresh && <span className="ud-blk-end">{refresh}</span>}
          </div>
          <div ref={box} className="rd-detail-block">
            {error ? <BlockState retryKey="payment-security-block-87" state={loading ? "loading" : "error"} compact title={loading ? "正在重新加载支付安全…" : "支付安全加载失败"} detail={loading ? undefined : error} onRetry={() => { onRetry?.(); void load(); }} retrying={loading} />
              : denied ? <BlockState state="denied" compact title="无权限" />
              : loading && !summary ? <dl className="ud-vals"><div><dt>当前状态</dt><dd className="rd-weak">正在加载…</dd></div></dl>
              : record ? (
                <>
                  <dl className="ud-vals">
                    <div><dt>当前状态</dt><dd>{stateTag(record)}</dd></div>
                    <div><dt>异常原因</dt><dd>{record.reason}</dd></div>
                    {record.lockedUntil && <div><dt>锁定到</dt><dd>{formatBusinessTimeCompact(record.lockedUntil, "暂无记录")}</dd></div>}
                  </dl>
                  <div className="rd-toolbar">
                    <Button size="sm" data-ps-detail="" onClick={() => open({ id: record.id, release: false })}>查看详情</Button>
                    {record.state === "ACTIVE" && canRelease && <Button size="sm"
                      disabledReason={pending ? "有一笔解除结果未知，先查询原操作" : refreshing ? "正在重新加载支付安全，读到后再解除" : record.capabilities.releaseAllowed ? writeBlockedReason : record.capabilities.disabledReason || "现在不能解除"}
                      onClick={() => open({ id: record.id, release: true })}>{actionText(record)}</Button>}
                  </div>
                  {record.state === "ACTIVE" && canRelease && !pending && (!record.capabilities.releaseAllowed || writeBlockedReason) && <p className="rd-toolbar-note">{!record.capabilities.releaseAllowed ? record.capabilities.disabledReason || "现在不能解除" : writeBlockedReason}</p>}
                </>
              ) : summary ? (
                <dl className="ud-vals"><div><dt>当前状态</dt><dd><StatusTag tone="ok">支付密码无异常</StatusTag></dd></div></dl>
              ) : null}
            {pendingRow && <Notice tone="warn" title="解除结果未知" actionBelow
              action={<Button size="sm" onClick={() => open({ id: pendingRow.recordId, release: false })}>查询原操作</Button>}>
              <p><span className="rd-keep">{pendingRow.operation === "RELEASE_LOCK" ? "解除支付密码锁定" : "解除支付密码异常"}</span> · <span className="rd-keep"><ListTime value={pendingRow.createdAt} />（{businessZone().label}）</span> · 不要重复提交，先查询原操作。</p>
              <Fold inset title="技术信息" summary="原操作的对象、理由、版本和编号"><Facts><Fact k="原记录"><span data-mono>{pendingRow.recordId}</span></Fact><Fact k="原理由">{pendingRow.reason ?? "原记录没存这一项，只能查询原操作"}</Fact><Fact k="原版本">{pendingRow.expectedVersion ?? "原记录没存这一项，只能查询原操作"}</Fact><Fact k="操作编号"><span data-mono>{pendingRow.commandKey}</span></Fact></Facts></Fold>
            </Notice>}
            {!denied && !error && (
              <p className="ud-note">支付密码仅用于钱包余额付款。银行卡支付和 USDT 链上直付无需支付密码，不受此锁定影响。{record ? " 解除只处理本条支付密码异常，登录状态不受影响。" : summary ? " 历史处置记录仍保留。" : ""}</p>
            )}
          </div>
        </section>
        {selected && <PaymentSecurityDetail key={`${port.key}:${owner}:${epoch}:${selected.id}`} port={port} recordId={selected.id} userLabel={userLabel} initialAction={selected.release} retryMissingRelease={retryMissingRelease}
          writeBlockedReason={writeBlockedReason ?? (loading ? "正在重新加载支付安全，读到后再解除"
            : record?.id !== selected.id ? "支付安全信息未确认，请重新加载。"
            : !record.capabilities.releaseAllowed ? record.capabilities.disabledReason || "现在不能解除" : undefined)}
          onWriteBusy={onWriteBusy} onClose={() => { setSelected(null); setPending(!!pendingPaymentRelease(owner, port.userId)); }} />}
      </>
    );
  }
  return (
    <>
      <Fold inset={!group} title="支付安全" alert={state === "exception" || state === "failed" || showPending} alertTone={error ? "danger" : "warn"} summary={foldLine}
        explain={<><p>支付密码仅用于钱包余额付款。银行卡支付和 USDT 链上直付无需支付密码，不受此锁定影响。</p>{record && <p>解除只处理本条支付密码异常，登录状态不受影响。</p>}</>}
        actions={group ? undefined : refresh}>
        <div ref={box} className="rd-detail-block">
          {/* 重读在途按加载中画（不是红字失败），同一块不卸下，焦点留在「重试中…」（ST-30、ST-31，BUG-746）。 */}
          {error ? <BlockState retryKey="payment-security-block-87" state={loading ? "loading" : "error"} compact title={loading ? "正在重新加载支付安全…" : "支付安全加载失败"} detail={loading ? undefined : error} onRetry={() => { onRetry?.(); void load(); }} retrying={loading} /> : denied && <BlockState state="denied" compact title="无权限" />}
          {record && <>
            <Facts>
              <Fact k="当前状态">{stateTag(record)}</Fact>
              <Fact k="异常原因">{record.reason}</Fact>
              {record.lockedUntil && <Fact k="锁定到">{formatBusinessTimeCompact(record.lockedUntil, "暂无记录")}</Fact>}
            </Facts>
            <div className="rd-toolbar">
              <Button size="sm" data-ps-detail="" onClick={() => open({ id: record.id, release: false })}>查看详情</Button>
              {record.state === "ACTIVE" && canRelease && <Button size="sm"
                disabledReason={pending ? "有一笔解除结果未知，先查询原操作" : refreshing ? "正在重新加载支付安全，读到后再解除" : record.capabilities.releaseAllowed ? writeBlockedReason : record.capabilities.disabledReason || "现在不能解除"}
                onClick={() => open({ id: record.id, release: true })}>{actionText(record)}</Button>}
              {group && refresh}
            </div>
            {/* 不能解除的原因常显在按钮下（OP-126）：后端不让解除优先，其次是资料正在重读；结果未知由下面的提示条说。 */}
            {record.state === "ACTIVE" && canRelease && !pending && (!record.capabilities.releaseAllowed || writeBlockedReason) && <p className="rd-toolbar-note">{!record.capabilities.releaseAllowed ? record.capabilities.disabledReason || "现在不能解除" : writeBlockedReason}</p>}
          </>}
          {summary && !record && <p className="rd-detail-empty">历史处置记录仍保留。</p>}
          {group && summary && !record && refresh && <div className="rd-toolbar">{refresh}</div>}
          {summary && <p className="rd-toolbar-note" role="status">数据时间 <ListTime value={summary.observedAt} />（{businessZone().label}）{refreshing && " · 正在重新加载…"}</p>}
          {/* 待确认条写原操作内容和时间，操作编号收进技术信息（OP-93 第 1 条、OP-154）。 */}
          {pendingRow && <Notice tone="warn" title="解除结果未知" actionBelow
            action={<Button size="sm" onClick={() => open({ id: pendingRow.recordId, release: false })}>查询原操作</Button>}>
            <p><span className="rd-keep">{pendingRow.operation === "RELEASE_LOCK" ? "解除支付密码锁定" : "解除支付密码异常"}</span> · <span className="rd-keep"><ListTime value={pendingRow.createdAt} />（{businessZone().label}）</span> · 不要重复提交，先查询原操作。</p>
            <Fold inset title="技术信息" summary="原操作的对象、理由、版本和编号"><Facts><Fact k="原记录"><span data-mono>{pendingRow.recordId}</span></Fact><Fact k="原理由">{pendingRow.reason ?? "原记录没存这一项，只能查询原操作"}</Fact><Fact k="原版本">{pendingRow.expectedVersion ?? "原记录没存这一项，只能查询原操作"}</Fact><Fact k="操作编号"><span data-mono>{pendingRow.commandKey}</span></Fact></Facts></Fold>
          </Notice>}
        </div>
      </Fold>
      {selected && <PaymentSecurityDetail key={`${port.key}:${owner}:${epoch}:${selected.id}`} port={port} recordId={selected.id} userLabel={userLabel} initialAction={selected.release} retryMissingRelease={retryMissingRelease} writeBlockedReason={writeBlockedReason} onWriteBusy={onWriteBusy} onClose={() => { setSelected(null); setPending(!!pendingPaymentRelease(owner, port.userId)); }} />}
    </>
  );
}

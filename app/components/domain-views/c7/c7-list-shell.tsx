"use client";

/**
 * 机器人管理外框（/users/robots，画板 01 页头、02b 只读）：页头（标题、这页怎么用、一句说明；右上数据时间、刷新、「新建机器人」；只读一句）、
 * 列表主体（list/list-body.tsx，ui-c7list 做），待确认条由外框给、主体摆位置，新建抽屉由外框挂。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button, PageHeader, RdPage } from "@/app/components/rd";
import { requestPageRefresh } from "@/lib/nav/leave-navigation";
import { C7PendingBar } from "./c7-pending-bar";
import { useC7PendingItems } from "./c7-pending-source";
import { useC7CreateEntry } from "./c7-create-entry";
import { C7LoadedMeta, useC7CanWrite } from "./c7-shell-parts";
import { C7_LIST_PATH, C7_TEXT } from "./c7-text";
import type { RobotStatusResult } from "@/lib/admin/robots-api";
import type { C7Original, C7Reopen } from "./c7-command";
import { readC7CommandData } from "./c7-recovery-read";
import type { C7StatusReplay } from "./list/batch-status";
import { C7ListBody } from "./list/list-body";
import { C7NoAccess } from "./c7-no-access";
import "./c7.css";

export function C7ListShell() {
  const canWrite = useC7CanWrite();
  const [loaded, setLoaded] = useState<{ at: number | null; loading: boolean; failed: boolean }>({ at: null, loading: true, failed: false });
  const readBlocked = loaded.failed ? C7_TEXT.listStaleCreate : loaded.loading ? "正在加载…" : undefined;
  const listReturnTo = useRef(C7_LIST_PATH);
  const onReturnTo = useCallback((href: string) => { listReturnTo.current = href; }, []);
  const create = useC7CreateEntry(readBlocked, () => listReturnTo.current);
  const [reloadKey, setReloadKey] = useState(0);
  const readWaiters = useRef<((read: boolean) => void)[]>([]);
  useEffect(() => () => {
    readWaiters.current.splice(0).forEach((resolve) => resolve(false));
  }, []);
  const reread = () => new Promise<boolean>((resolve) => {
    readWaiters.current.push(resolve);
    setReloadKey((key) => key + 1);
  });
  const [recovery, setRecovery] = useState<C7Reopen<"STATUS">>();
  const [replayed, setReplayed] = useState<C7StatusReplay>();
  const pending = useC7PendingItems({ page: "list" }, {
    onReadback: async (original, value) => (await Promise.all([readC7CommandData(original, "succeeded", value), reread()])).every(Boolean),
    onRejected: async () => { await reread(); return undefined; },
    retryBlocked: loaded.failed ? C7_TEXT.retryStale : readBlocked,
    onRetryRead: reread,
    onReopen: (request) => {
      if (request.original.kind === "CREATE") create.reopen({ ...request, original: request.original });
      if (request.original.kind === "STATUS") setRecovery({ ...request, original: request.original });
    },
    onReplay: (original, value, key) => {
      if (original.kind === "STATUS") setReplayed({ original: original as C7Original<"STATUS">, result: value as RobotStatusResult, key });
    },
  });
  const onLoaded = useCallback((at: number | null, loading: boolean) => {
    setLoaded((value) => ({ at: at ?? value.at, loading, failed: !loading && at === null }));
    if (loading) return;
    const read = at !== null;
    readWaiters.current.splice(0).forEach((resolve) => resolve(read));
  }, []);
  const [denied, setDenied] = useState(false);
  const onDenied = useCallback(() => setDenied(true), []);
  if (denied) return <C7NoAccess />;
  return (
    <RdPage className="c7-page">
      <PageHeader pageId="C7" align="summary" title={C7_TEXT.listTitle} summary={C7_TEXT.listSummary}
        meta={<C7LoadedMeta loadedAt={loaded.at} loading={loaded.loading} onRefresh={() => requestPageRefresh(() => {
          setReloadKey((key) => key + 1);
          void pending.refreshRetries();
        })} />}
        actions={canWrite ? <Button variant="primary" disabledReason={create.blockedReason} icon={<Plus size={14} aria-hidden />} onClick={() => create.openCreate()}>{C7_TEXT.create}</Button> : undefined}
        readOnly={canWrite ? undefined : C7_TEXT.readOnly} />
      <C7ListBody reloadKey={reloadKey} onLoaded={onLoaded} onDenied={onDenied} onReturnTo={onReturnTo} canWrite={canWrite} openCreate={create.openCreate}
        originals={pending.originals} recovery={recovery} replayed={replayed}
        pendingSlot={<C7PendingBar items={pending.items} canWrite={canWrite} onAction={pending.onAction} />} />
      {create.drawer}
    </RdPage>
  );
}

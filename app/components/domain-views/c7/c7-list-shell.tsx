"use client";

/**
 * 机器人管理外框（/users/robots，画板 01 页头、02b 只读）：页头（标题、这页怎么用、一句说明；右上数据时间、刷新、「新建机器人」；只读一句）、
 * 列表主体（list/list-body.tsx，ui-c7list 做），待确认条由外框给、主体摆位置，新建抽屉由外框挂。
 */
import { useCallback, useState } from "react";
import { Plus } from "lucide-react";
import { Button, PageHeader, RdPage } from "@/app/components/rd";
import { requestPageRefresh } from "@/lib/nav/leave-navigation";
import { C7PendingBar } from "./c7-pending-bar";
import { useC7PendingItems } from "./c7-pending-source";
import { useC7CreateEntry } from "./c7-create-entry";
import { C7LoadedMeta, useC7CanWrite } from "./c7-shell-parts";
import { C7_TEXT } from "./c7-text";
import { C7ListBody } from "./list/list-body";
import { C7NoAccess } from "./c7-no-access";
import "./c7.css";

export function C7ListShell() {
  const canWrite = useC7CanWrite();
  const create = useC7CreateEntry();
  const pending = useC7PendingItems({ page: "list" });
  const [reloadKey, setReloadKey] = useState(0);
  const [loaded, setLoaded] = useState<{ at: number | null; loading: boolean }>({ at: null, loading: false });
  const onLoaded = useCallback((at: number | null, loading: boolean) => setLoaded((value) => ({ at: at ?? value.at, loading })), []);
  const [denied, setDenied] = useState(false);
  const onDenied = useCallback(() => setDenied(true), []);
  if (denied) return <C7NoAccess />;
  return (
    <RdPage className="c7-page">
      <PageHeader pageId="C7" title={C7_TEXT.listTitle} summary={C7_TEXT.listSummary}
        meta={<C7LoadedMeta loadedAt={loaded.at} loading={loaded.loading} onRefresh={() => requestPageRefresh(() => setReloadKey((key) => key + 1))} />}
        actions={canWrite ? <Button variant="primary" icon={<Plus size={14} aria-hidden />} onClick={() => create.openCreate()}>{C7_TEXT.create}</Button> : undefined}
        readOnly={canWrite ? undefined : C7_TEXT.readOnly} />
      <C7ListBody reloadKey={reloadKey} onLoaded={onLoaded} onDenied={onDenied} canWrite={canWrite} openCreate={create.openCreate}
        pendingSlot={<C7PendingBar items={pending.items} canWrite={canWrite} onAction={pending.onAction} />} />
      {create.drawer}
    </RdPage>
  );
}

"use client";

/**
 * 机器人待处理外框（/users/robots/pending，画板 12 上半部）：页头（返回、标题、这页怎么用、一句说明、数据时间和刷新）、
 * 待确认条插槽、两个页签（提现、区域大使申请，各带数量，超过 99 写 99+，PG-06）、当前页签。
 * 数量打开时读一次，点「刷新」重读，页签按 reloadKey 重读自己的列表。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader, PageTabs, RdPage, useTabIds } from "@/app/components/rd";
import { requestPageDeparture, requestPageRefresh } from "@/lib/nav/leave-navigation";
import { fetchRobotPendingCounts, type RobotPendingCounts } from "@/lib/admin/robots-api";
import { completeC7Readback } from "./c7-command";
import { C7PendingBar } from "./c7-pending-bar";
import { useC7PendingItems } from "./c7-pending-source";
import { C7LoadedMeta, useC7CanWrite } from "./c7-shell-parts";
import { C7_LIST_PATH, C7_TEXT, c7Count } from "./c7-text";
import { C7PendingWithdrawalsTab } from "./pending-tabs/withdrawals";
import { C7PendingAmbassadorsTab } from "./pending-tabs/ambassadors";
import { C7NoAccess } from "./c7-no-access";
import { UsersRequestError, usersErrorStatus } from "@/lib/admin/user360-client";
import "./c7.css";

type PendingTab = "withdrawals" | "ambassadors";

function readPendingTab(search: string): PendingTab {
  return new URLSearchParams(search).get("tab") === "ambassadors" ? "ambassadors" : "withdrawals";
}

function writePendingTab(tab: PendingTab) {
  const params = new URLSearchParams(window.location.search);
  if (tab === "withdrawals") params.delete("tab"); else params.set("tab", tab);
  const search = params.toString();
  const next = `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`;
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(window.history.state, "", next);
  }
}

export function C7PendingShell() {
  const canWrite = useC7CanWrite();
  const searchParams = useSearchParams();
  const searchStr = searchParams.toString();
  const [tab, setTab] = useState<PendingTab>(() => readPendingTab(searchStr));
  const [counts, setCounts] = useState<RobotPendingCounts | "error" | "denied" | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const tabIds = useTabIds();
  const countsSeq = useRef(0);
  const countsController = useRef<AbortController | null>(null);
  const lastWrittenTab = useRef<PendingTab | null>(null);
  const prevSearchStr = useRef(searchStr);

  useEffect(() => {
    writePendingTab(tab);
  }, [tab]);

  useEffect(() => {
    if (prevSearchStr.current === searchStr) return;
    prevSearchStr.current = searchStr;
    const nextTab = readPendingTab(searchStr);
    if (lastWrittenTab.current === nextTab) {
      lastWrittenTab.current = null;
      return;
    }
    setTab(nextTab);
  }, [searchStr]);

  const loadCounts = useCallback(async () => {
    countsController.current?.abort();
    const controller = new AbortController();
    countsController.current = controller;
    const seq = ++countsSeq.current;
    setLoading(true);
    try {
      const next = await fetchRobotPendingCounts(controller.signal);
      if (controller.signal.aborted || seq !== countsSeq.current) return false;
      setCounts(next);
      setLoadedAt(Date.now());
      completeC7Readback((row) => row.origin.page === "pending");
      return true;
    } catch (error) {
      if (controller.signal.aborted || seq !== countsSeq.current) return false;
      // 数量读不到写「—」（PageTabs），页签内容照常各自读取（ST-40）；接口拒绝查看时整页换成画板 17。
      setCounts(error instanceof UsersRequestError && usersErrorStatus(error) === 403 ? "denied" : "error");
      return false;
    } finally {
      if (!controller.signal.aborted && seq === countsSeq.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadCounts();
    return () => { countsController.current?.abort(); };
  }, [loadCounts]);

  const selectTab = useCallback((next: PendingTab) => {
    if (next === tab) return;
    requestPageDeparture(() => {
      lastWrittenTab.current = next;
      setTab(next);
      writePendingTab(next);
    }, "leave");
  }, [tab]);

  const pending = useC7PendingItems({ page: "pending" }, {
    onReadback: () => { setReloadKey((key) => key + 1); return loadCounts(); },
  });

  if (counts === "denied") return <C7NoAccess />;
  const count = (value: number | undefined) => counts === "error" ? "—" : c7Count(value);
  const tabProps = { reloadKey, canWrite, onDecided: () => void loadCounts() };
  return (
    <RdPage className="c7-page">
      <PageHeader pageId="C7P" useMenuName={false} title={C7_TEXT.pendingTitle} summary={C7_TEXT.pendingSummary}
        back={<Link href={C7_LIST_PATH} prefetch={false}><ArrowLeft size={14} aria-hidden /> {C7_TEXT.back}</Link>}
        meta={<C7LoadedMeta loadedAt={loadedAt} loading={loading} onRefresh={() => requestPageRefresh(() => { setReloadKey((key) => key + 1); void loadCounts(); })} />}
        readOnly={canWrite ? undefined : C7_TEXT.readOnly} />
      <C7PendingBar items={pending.items} canWrite={canWrite} onAction={pending.onAction} />
      <PageTabs label="待处理类型" value={tab} onChange={selectTab} ids={tabIds} items={[
        { value: "withdrawals", label: "提现", count: counts === null ? undefined : count(counts === "error" ? undefined : counts.withdrawals) },
        { value: "ambassadors", label: "区域大使申请", count: counts === null ? undefined : count(counts === "error" ? undefined : counts.ambassadorApplications) },
      ]} />
      <div className="c7-tabpanel" role="tabpanel" id={tabIds.panelId(tab)} aria-labelledby={tabIds.tab(tab)}>
        {tab === "withdrawals" ? <C7PendingWithdrawalsTab {...tabProps} /> : <C7PendingAmbassadorsTab {...tabProps} />}
      </div>
    </RdPage>
  );
}

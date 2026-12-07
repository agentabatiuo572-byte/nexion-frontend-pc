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
import { fetchPendingRobotAmbassadorApplications, fetchPendingRobotWithdrawals, fetchRobotPendingCounts, type RobotPendingCounts } from "@/lib/admin/robots-api";
import { completeC7Readback, updateC7Rejection, type C7Original, type C7Reopen } from "./c7-command";
import { C7PendingBar } from "./c7-pending-bar";
import { useC7PendingItems } from "./c7-pending-source";
import { C7LoadedMeta, useC7CanWrite } from "./c7-shell-parts";
import { C7_LIST_PATH, C7_TEXT, c7Count, c7DetailPath } from "./c7-text";
import { C7PendingWithdrawalsTab } from "./pending-tabs/withdrawals";
import { C7PendingAmbassadorsTab } from "./pending-tabs/ambassadors";
import type { C7QueueReadback } from "./pending-tabs/queue";
import { C7_DECIDE_TEXT } from "./detail-tabs/withdrawals/decide";
import { C7_AMBASSADOR_TEXT } from "./detail-tabs/applications/confirm";
import { C7NoAccess } from "./c7-no-access";
import { UsersRequestError, usersErrorStatus } from "@/lib/admin/user360-client";
import "./c7.css";

type PendingTab = "withdrawals" | "ambassadors";

function decidedLine(tab: PendingTab) {
  return tab === "withdrawals" ? C7_DECIDE_TEXT.decided : C7_AMBASSADOR_TEXT.decided;
}

/** 「重新确认」时原单已不在待处理里（别人处理掉了）：写清这一点，行上给去这个机器人详情对应页签的入口（OP-152）。 */
const MISSING_LINE: Record<PendingTab, string> = {
  withdrawals: "这笔提现已被处理，不在待处理里了。",
  ambassadors: "这份申请已被处理，不在待处理里了。",
};
const DETAIL_TAB: Record<PendingTab, string> = { withdrawals: "withdrawals", ambassadors: "applications" };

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
  const [reopen, setReopen] = useState<C7Reopen>();
  const queueReadback = useRef<C7QueueReadback | null>(null);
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

  const selectTab = useCallback((next: PendingTab, request?: C7Reopen) => {
    if (next === tab) {
      if (request) setReopen(request);
      return;
    }
    requestPageDeparture(() => {
      setReopen(request);
      lastWrittenTab.current = next;
      setTab(next);
      writePendingTab(next);
    }, "leave");
  }, [tab]);

  const readCommand = async (original: C7Original, succeeded: boolean) => {
    if (original.origin.page !== "pending") return false;
    const target = original.origin.tab;
    const fetchQueue = target === "withdrawals" ? fetchPendingRobotWithdrawals : fetchPendingRobotAmbassadorApplications;
    const readList = target === tab && queueReadback.current
      ? queueReadback.current(original, succeeded)
      : fetchQueue({ pageNum: 1, pageSize: 20 }).then(() => true, () => false);
    const [listRead, countsRead] = await Promise.all([readList, loadCounts()]);
    if (listRead && countsRead) {
      completeC7Readback((row) => row.commandKey === original.commandKey);
      return true;
    }
    return false;
  };
  const [detailLinks, setDetailLinks] = useState<Record<string, string>>({});
  const onReopenMissing = useCallback((original: C7Original) => {
    if (original.origin.page !== "pending") return;
    const pendingTab = original.origin.tab;
    const robot = original.targets[0];
    updateC7Rejection(original, MISSING_LINE[pendingTab]);
    if (robot) setDetailLinks((links) => ({ ...links, [original.commandKey]: `${c7DetailPath(robot.userNo)}?tab=${DETAIL_TAB[pendingTab]}` }));
  }, []);
  const pending = useC7PendingItems({ page: "pending" }, {
    onReadback: (original) => readCommand(original, true),
    onRejected: async (original, receipt) => {
      await readCommand(original, false);
      if (original.origin.page === "pending" && receipt.businessMessage === "ROBOT_PENDING_ALREADY_DECIDED") {
        return decidedLine(original.origin.tab);
      }
    },
    onReopen: (request) => {
      if (request.original.origin.page !== "pending") return;
      selectTab(request.original.origin.tab, request);
    },
  });

  if (counts === "denied") return <C7NoAccess />;
  const count = (value: number | undefined) => counts === "error" ? "—" : c7Count(value);
  const tabProps = {
    reloadKey, canWrite, onDecided: () => void loadCounts(),
    readback: queueReadback, reopen: reopen?.original.origin.page === "pending" && reopen.original.origin.tab === tab ? reopen : undefined,
    onReopenMissing,
  };
  return (
    <RdPage className="c7-page">
      <PageHeader pageId="C7P" useMenuName={false} title={C7_TEXT.pendingTitle} summary={C7_TEXT.pendingSummary}
        back={<Link href={C7_LIST_PATH} prefetch={false}><ArrowLeft size={14} aria-hidden /> {C7_TEXT.back}</Link>}
        meta={<C7LoadedMeta loadedAt={loadedAt} loading={loading} onRefresh={() => requestPageRefresh(() => { setReloadKey((key) => key + 1); void loadCounts(); })} />}
        readOnly={canWrite ? undefined : C7_TEXT.readOnly} />
      <C7PendingBar items={pending.items} canWrite={canWrite} onAction={pending.onAction} links={detailLinks} />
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

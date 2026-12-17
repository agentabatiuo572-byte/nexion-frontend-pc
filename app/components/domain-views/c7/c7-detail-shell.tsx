"use client";

/**
 * 机器人详情外框（/users/robots/{用户编码}，PG-50，画板 04 上半部、14 ①、04 ⑫ 只读、18 定位不到）。
 * 从上到下：页头（返回、名字、状态、团队等级、这页怎么用、一句说明；右上数据时间和刷新；只读一句；身份事实）、
 * 待确认条插槽、号码提醒插槽、汇总带（USDT 余额、UVT 余额、活动槽位、团队）、页签条、当前页签。
 * 读取只做最简单的一次：打开时读，点「刷新」重读（防迟到响应、网址里的页签由 impl-c7read 接）。
 */
import { useCallback, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft, CircleCheck, Copy, Server, TriangleAlert, UsersRound, Wallet } from "lucide-react";
import { AdminIdentityInline, BlockState, Button, IconButton, Notice, PageHeader, PageTabs, Panel, RdPage, Stat, StatBand, StatusTag, useTabIds } from "@/app/components/rd";
import { PageTabDetailRead } from "@/app/components/shell/use-page-tabs";
import { requestPageDeparture, requestPageRefresh } from "@/lib/nav/leave-navigation";
import { tabPath } from "@/lib/nav/page-tab-record";
import { useReach } from "@/lib/nav/use-reach";
import { fetchRobotDetail, type Device, type RobotBackfillResult, type RobotDetail, type RobotOrder, type RobotStatusResult, type Withdrawal } from "@/lib/admin/robots-api";
import { UsersRequestError, usersErrorStatus } from "@/lib/admin/user360-client";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { businessClock, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { amountDisplay, fmtNum } from "@/lib/format";
import { toast } from "@/lib/store/ui";
import { C7DetailContext, type C7DetailReloadOptions, type C7DetailTab, type C7RecoveryTarget } from "./c7-detail-context";
import { C7_DETAIL_TABS } from "./detail-tabs/registry";
import { C7PendingBar } from "./c7-pending-bar";
import { handleC7AccessDenied, markC7ReopenMissing, type C7Reopen } from "./c7-command";
import { FUNDS_TEXT, balanceRejectedLine } from "./detail-tabs/funds/text";
import { C7_AMBASSADOR_TEXT } from "./detail-tabs/applications/confirm";
import { C7_DEVICES_TEXT } from "./detail-tabs/devices/text";
import { C7_ORDERS_TEXT } from "./detail-tabs/orders";
import { C7_OVERVIEW_TEXT } from "./detail-tabs/overview/text";
import { C7_DECIDE_TEXT } from "./detail-tabs/withdrawals/decide";
import { C7_PAYOUT_TEXT } from "./detail-tabs/withdrawals/payout";
import { useC7StatusFlow } from "./list/batch-status";
import { takeC7RoutedReopen, useC7PendingItems } from "./c7-pending-source";
import { locateC7RecoveryTarget, readC7CommandData } from "./c7-recovery-read";
import { C7PhoneNotice } from "./c7-phone-notice";
import { useC7CreateEntry } from "./c7-create-entry";
import { C7LoadedMeta, C7StateCard, useC7CanWrite } from "./c7-shell-parts";
import { C7NoAccess } from "./c7-no-access";
import { C7_LIST_PATH, C7_TEXT, c7Count } from "./c7-text";
import "./c7.css";

type Read =
  | { kind: "loading" }
  | { kind: "ready"; detail: RobotDetail; at: number; stale: boolean; staleLine?: string }
  | { kind: "missing" }
  | { kind: "denied" }
  | { kind: "error"; message: string };

const DETAIL_TAB_IDS = new Set<string>(C7_DETAIL_TABS.map((entry) => entry.id));

function readDetailTab(search: string): C7DetailTab {
  const value = new URLSearchParams(search).get("tab") ?? "";
  return DETAIL_TAB_IDS.has(value) ? (value as C7DetailTab) : "overview";
}

function writeDetailTab(tab: C7DetailTab) {
  const params = new URLSearchParams(window.location.search);
  if (tab === "overview") params.delete("tab"); else params.set("tab", tab);
  const search = params.toString();
  const next = `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`;
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(window.history.state, "", next);
  }
}

/** ST-60：返回地址只接受后台内部路径，不接受 // 开头。 */
function safeListReturnTo(search: string): string {
  const raw = new URLSearchParams(search).get("returnTo") ?? "";
  if (!raw.startsWith("/") || raw.startsWith("//")) return C7_LIST_PATH;
  return raw.split(/[?#]/, 1)[0] === C7_LIST_PATH ? raw : C7_LIST_PATH;
}

function CopyValue({ label, value }: { label: string; value: string }) {
  const copy = () => {
    void navigator.clipboard?.writeText(value).then(() => toast.success(`已复制${label}`), () => toast.error(`复制失败，请手动选择${label}`));
  };
  return <span className="c7-copy"><span data-mono="">{value}</span><IconButton aria-label={`复制${label}`} onClick={copy}><Copy size={16} aria-hidden /></IconButton></span>;
}

export function C7DetailShell({ userNo }: { userNo: string }) {
  const canWrite = useC7CanWrite();
  const reach = useReach();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchStr = searchParams.toString();
  const reportTabRead = useContext(PageTabDetailRead);
  const [read, setRead] = useState<Read>({ kind: "loading" });
  const [reloading, setReloading] = useState(false);
  const [tab, setTab] = useState<C7DetailTab>(() => readDetailTab(searchStr));
  const backHref = safeListReturnTo(searchStr);
  const tabIds = useTabIds();
  const [recovery, setRecovery] = useState<C7Reopen>();
  const [recoveryDevice, setRecoveryDevice] = useState<Device>();
  const [recoveryOrder, setRecoveryOrder] = useState<C7RecoveryTarget<RobotOrder>>();
  const [recoveryWithdrawal, setRecoveryWithdrawal] = useState<C7RecoveryTarget<Withdrawal>>();
  const clearRecovery = () => {
    setRecovery(undefined);
    setRecoveryDevice(undefined);
    setRecoveryOrder(undefined);
    setRecoveryWithdrawal(undefined);
  };
  const [backfillReplay, setBackfillReplay] = useState<RobotBackfillResult>();
  const [deviceRefreshKey, setDeviceRefreshKey] = useState(0);
  const loadSeq = useRef(0);
  const loadController = useRef<AbortController | null>(null);
  const lastWrittenTab = useRef<C7DetailTab | null>(null);
  const prevSearchStr = useRef(searchStr);

  useEffect(() => {
    writeDetailTab(tab);
  }, [tab]);

  useEffect(() => {
    if (prevSearchStr.current === searchStr) return;
    prevSearchStr.current = searchStr;
    const nextTab = readDetailTab(searchStr);
    if (lastWrittenTab.current === nextTab) {
      lastWrittenTab.current = null;
      return;
    }
    setTab(nextTab);
  }, [searchStr]);

  const readDetail = useCallback(async (options?: C7DetailReloadOptions): Promise<RobotDetail | null> => {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    const seq = ++loadSeq.current;
    setReloading(true);
    try {
      const detail = await fetchRobotDetail(userNo, controller.signal);
      if (controller.signal.aborted || seq !== loadSeq.current) return null;
      setRead({ kind: "ready", detail, at: Date.now(), stale: false });
      return detail;
    } catch (error) {
      if (controller.signal.aborted || seq !== loadSeq.current) return null;
      const status = error instanceof UsersRequestError ? usersErrorStatus(error) : undefined;
      if (status === 404) setRead({ kind: "missing" });
      else if (status === 403) setRead({ kind: "denied" });
      else {
        const message = displayAdminReadError(error);
        // 首次读取失败整页换成错误卡；刷新或写后重读失败保留上次 detail 并标为旧数据（ST-36）。
        setRead((prev) => prev.kind === "ready"
          ? { ...prev, stale: true, staleLine: options?.staleLine }
          : { kind: "error", message });
      }
      return null;
    } finally {
      if (!controller.signal.aborted && seq === loadSeq.current) setReloading(false);
    }
  }, [userNo]);
  const load = useCallback(async (options?: C7DetailReloadOptions) => !!await readDetail(options), [readDetail]);

  useEffect(() => {
    setRead({ kind: "loading" });
    void load();
    return () => { loadController.current?.abort(); };
  }, [load]);

  const selectTab = useCallback((next: C7DetailTab) => {
    if (next === tab) return;
    requestPageDeparture(() => {
      lastWrittenTab.current = next;
      setTab(next);
      writeDetailTab(next);
    }, "leave");
  }, [tab]);

  useEffect(() => {
    if (!pathname) return;
    const path = tabPath(pathname);
    if (read.kind === "loading") reportTabRead(path, { state: "loading" });
    else if (read.kind === "denied") reportTabRead(path, { state: "denied" });
    else if (read.kind !== "ready") reportTabRead(path, { state: "error" });
    else reportTabRead(path, { state: "ready", objectId: String(read.detail.userId), code: read.detail.userNo, nickname: read.detail.nickname });
  }, [pathname, read, reportTabRead]);

  const detail = read.kind === "ready" ? read.detail : null;
  const staleReason = read.kind === "ready" && read.stale ? C7_TEXT.staleBlocked : undefined;
  const readBlocked = staleReason ?? (reloading ? "正在加载…" : undefined);
  const status = useC7StatusFlow({ canWrite, readBlocked, onRefresh: () => { void load(); }, onSettled: () => { void load(); } });
  const create = useC7CreateEntry(readBlocked);
  async function reopen(request: C7Reopen) {
    const { original } = request;
    if (original.kind === "CREATE") {
      create.reopen({ ...request, original });
      return;
    }
    if (original.kind === "STATUS" && original.origin.page === "list") {
      status.reopen({ ...request, original });
      return;
    }
    if (original.origin.page !== "detail") return;
    try {
      const located = await locateC7RecoveryTarget(original);
      if (located === null) {
        const line = original.kind === "ORDER_REFUND" ? C7_ORDERS_TEXT.rejectedText
          : original.kind === "DEVICE_DAILY_EARNING" ? C7_DEVICES_TEXT.deviceMissing
          : original.kind === "AMBASSADOR_APPROVE" || original.kind === "AMBASSADOR_REJECT" ? C7_AMBASSADOR_TEXT.decided
          : C7_DECIDE_TEXT.decided;
        markC7ReopenMissing(original, line);
        return;
      }
      setRecoveryDevice(located && "deviceId" in located.row ? located.row : undefined);
      setRecoveryOrder(located && "orderNo" in located.row ? { row: located.row, pageNum: located.pageNum } : undefined);
      setRecoveryWithdrawal(located && "withdrawalNo" in located.row ? { row: located.row, pageNum: located.pageNum } : undefined);
      setRecovery(request);
      selectTab(original.origin.tab);
    } catch (error) {
      if (!handleC7AccessDenied(error)) toast.error(C7_TEXT.reopenFailed);
    }
  }
  const reopenRouted = useEffectEvent((path: string) => {
    const request = takeC7RoutedReopen(path);
    if (request) void reopen(request);
  });
  useEffect(() => { if (pathname && detail) reopenRouted(pathname); }, [pathname, detail?.userId]);

  const pending = useC7PendingItems({ page: "detail", userId: detail?.userId ?? 0 }, {
    onReadback: async (original, value) => {
      const visible = load();
      if (original.kind === "STATUS" || original.kind === "CREATE") {
        return (await Promise.all([visible, readC7CommandData(original, "succeeded", value)])).every(Boolean);
      }
      return readC7CommandData(original, "succeeded", value, { detail: visible });
    },
    retryBlocked: readBlocked,
    onRetryRead: load,
    onRejected: async (original, receipt, reason) => {
      const code = receipt.businessMessage;
      if (original.kind === "BALANCE" && code === "ROBOT_BALANCE_INSUFFICIENT") {
        const draft = original.args.body;
        const fresh = await readDetail({ staleLine: FUNDS_TEXT.staleAfterReceipt });
        return balanceRejectedLine(draft, (draft.asset === "USDT" ? fresh?.usdt : fresh?.uvt) ?? null);
      }
      if (original.kind === "EARNINGS_BACKFILL") {
        const fresh = load().then((ok) => {
          if (!ok) setDeviceRefreshKey((key) => key + 1);
          return ok;
        });
        const checked = await readC7CommandData(original, "rejected", undefined, { detail: fresh }).catch(() => false);
        const line = C7_DEVICES_TEXT.backfillRejected(reason, original.args.body.days, receipt.backfillSummary?.creditedDays);
        return checked ? line : `${line}${C7_TEXT.staleContinue}`;
      }
      await readDetail();
      if (code === "ROBOT_PENDING_ALREADY_DECIDED") {
        if (original.kind === "WITHDRAWAL_ARRIVE" || original.kind === "WITHDRAWAL_RETURN") return C7_DECIDE_TEXT.decided;
        if (original.kind === "AMBASSADOR_APPROVE" || original.kind === "AMBASSADOR_REJECT") return C7_AMBASSADOR_TEXT.decided;
      }
      if (original.kind === "ORDER_REFUND" && code === "ROBOT_ORDER_NOT_REFUNDABLE") return C7_ORDERS_TEXT.rejectedText;
      if (original.kind === "PHONE_REASSIGN" && code === "ROBOT_PHONE_RANGE_EXHAUSTED") return C7_OVERVIEW_TEXT.rangeExhausted.text;
      if (code === "ROBOT_PAYOUT_ACCOUNT_IN_USE") {
        if (original.kind === "PAYOUT_ADDRESS") return C7_PAYOUT_TEXT.addressInUseRejected(original.args.network);
        if (original.kind === "PAYOUT_BANK_CARD") return C7_PAYOUT_TEXT.cardInUseRejected;
      }
    },
    onReopen: (request) => { void reopen(request); },
    onReplay: (original, value, key) => {
      if (original.kind === "STATUS" && original.origin.page === "list") {
        status.showReplay({ original, result: value as RobotStatusResult, key });
      }
      if (original.kind === "EARNINGS_BACKFILL") {
        clearRecovery();
        setBackfillReplay(value as RobotBackfillResult);
        selectTab("devices");
      }
    },
  });
  const writeBlocked = readBlocked ?? (pending.locked ? C7_TEXT.writeLocked : undefined);
  const refresh = () => { void load(); void pending.refreshRetries(); };
  const back = <Link href={backHref} prefetch={false}><ArrowLeft size={14} aria-hidden /> {C7_TEXT.back}</Link>;

  if (read.kind === "denied") return <C7NoAccess />;
  if (!detail) {
    const body = read.kind === "loading" ? <BlockState state="loading" title="正在加载…" />
      : read.kind === "missing" ? <C7StateCard title={C7_TEXT.notFoundTitle} detail={C7_TEXT.notFoundDetail(userNo)} actions={<>
          <Link className="rd-btn" data-variant="secondary" data-size="md" href={backHref} prefetch={false}><span className="rd-btn-face">{C7_TEXT.back}</span></Link>
          {reach("/users/search") && <Link className="rd-btn" data-variant="secondary" data-size="md" href="/users/search" prefetch={false}><span className="rd-btn-face">{C7_TEXT.toC1}</span></Link>}
        </>} />
      : <BlockState state="error" title="机器人详情加载失败" detail={read.kind === "error" ? read.message : undefined} onRetry={() => void load()} retrying={reloading} />;
    return (
      <RdPage className="c7-page">
        <PageHeader pageId="C7D" useMenuName={false} title={C7_TEXT.detailTitle} summary={C7_TEXT.detailSummary} back={back} />
        <Panel title="机器人">{body}</Panel>
      </RdPage>
    );
  }

  const inventory = detail.inventoryCount ?? 0;
  const ActivePanel = (C7_DETAIL_TABS.find((entry) => entry.id === tab) ?? C7_DETAIL_TABS[0]).Panel;
  return (
    <RdPage className="c7-page">
      <PageHeader pageId="C7D" title={detail.nickname} summary={C7_TEXT.detailSummary} back={back}
        status={detail.status === "ENABLED"
          ? <StatusTag tone="neutral" icon={CircleCheck} filled>已启用</StatusTag>
          : <StatusTag tone="warn" icon={TriangleAlert} filled>已停用</StatusTag>}
        level={`团队等级 ${detail.rank} · ${detail.rankSource === "MANUAL" ? "手动设定" : "自动评估"}`}
        meta={<C7LoadedMeta loadedAt={read.kind === "ready" ? read.at : null} loading={reloading} onRefresh={() => requestPageRefresh(refresh)} />}
        readOnly={canWrite ? undefined : C7_TEXT.readOnly}
        facts={[
          { label: "用户编码", value: <span data-mono="">{detail.userNo}</span> },
          { label: "手机号", value: detail.phoneFull ? <CopyValue label="手机号" value={`+84 ${detail.phoneFull}`} /> : <span className="rd-weak">无</span> },
          { label: "固定验证码", value: <CopyValue label="固定验证码" value={detail.fixedOtp} /> },
          { label: "邀请码", value: <CopyValue label="邀请码" value={detail.inviteCode} /> },
          { label: "上级", value: detail.sponsor ? <>{detail.sponsor.nickname} <span data-mono="">{detail.sponsor.userNo}</span></> : <span className="rd-weak">无</span> },
          { label: "专属客服", value: <AdminIdentityInline identity={detail.supportAgent.nameIdentity} fallback={detail.supportAgent.name} /> },
          { label: "注册时间", value: formatBusinessTimeCompact(detail.registeredAt) },
        ]} />
      <C7PendingBar items={pending.items} canWrite={canWrite} onAction={(item, action) => action === "open-logs" ? selectTab("logs") : pending.onAction(item, action)} />
      <C7PhoneNotice detail={detail} canWrite={canWrite} writeBlocked={writeBlocked} reload={load} />
      {read.kind === "ready" && read.stale && (
        <Notice tone="warn" title={C7_TEXT.staleTitle(businessClock(read.at))}
          action={<Button size="sm" loading={reloading} loadingText="重试中…" onClick={refresh}>{C7_TEXT.retry}</Button>}>
          {read.staleLine || undefined}
        </Notice>
      )}
      <StatBand label="机器人汇总">
        <Stat label="USDT 余额" value={amountDisplay(detail.usdt)} unit="USDT" tone="role-1" icon={Wallet} />
        <Stat label="UVT 余额" value={amountDisplay(detail.uvt)} unit="UVT" tone="role-1" icon={Wallet} />
        <Stat label="活动槽位" value={String(detail.slots.used)} unit={`/ ${detail.slots.cap}`} tone="role-2" icon={Server}
          sub={detail.deviceCount === 0 ? C7_DEVICES_TEXT.empty : `共 ${fmtNum(detail.deviceCount)} 台${inventory > 0 ? ` · ${fmtNum(inventory)} 台在库存` : ""}`} />
        <Stat label="团队" value={fmtNum(detail.descendantCount)} unit="人" tone="role-3" icon={UsersRound} sub={`直推 ${fmtNum(detail.directCount)}`} />
      </StatBand>
      <PageTabs label="机器人详情" value={tab} onChange={selectTab} ids={tabIds}
        items={C7_DETAIL_TABS.map((entry) => ({ value: entry.id, label: entry.label, count: entry.count ? c7Count(entry.count(detail)) : undefined }))} />
      <div className="c7-tabpanel" role="tabpanel" id={tabIds.panelId(tab)} aria-labelledby={tabIds.tab(tab)}>
        <C7DetailContext.Provider value={{
          detail, loadedAt: read.kind === "ready" ? read.at : Date.now(), stale: read.kind === "ready" && read.stale,
          staleLine: read.kind === "ready" ? read.staleLine : undefined,
          canWrite, writeBlocked, reload: load, reloading, readBlocked,
          recovery, recoveryDevice, recoveryOrder, recoveryWithdrawal, clearRecovery,
          backfillReplay, clearBackfillReplay: () => setBackfillReplay(undefined), deviceRefreshKey,
          openTab: selectTab, openCreate: create.openCreate,
        }}>
          <ActivePanel />
        </C7DetailContext.Provider>
      </div>
      {create.drawer}
      {status.node}
    </RdPage>
  );
}

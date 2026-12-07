"use client";

/**
 * 机器人详情外框（/users/robots/{用户编码}，PG-50，画板 04 上半部、14 ①、04 ⑫ 只读、18 定位不到）。
 * 从上到下：页头（返回、名字、状态、团队等级、这页怎么用、一句说明；右上数据时间和刷新；只读一句；身份事实）、
 * 待确认条插槽、号码提醒插槽、汇总带（USDT 余额、UVT 余额、活动槽位、团队）、页签条、当前页签。
 * 读取只做最简单的一次：打开时读，点「刷新」重读（防迟到响应、网址里的页签由 impl-c7read 接）。
 */
import { useCallback, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, CircleCheck, Copy, Server, TriangleAlert, UsersRound, Wallet } from "lucide-react";
import { BlockState, IconButton, PageHeader, PageTabs, Panel, RdPage, Stat, StatBand, StatusTag, useTabIds } from "@/app/components/rd";
import { PageTabDetailRead } from "@/app/components/shell/use-page-tabs";
import { tabPath } from "@/lib/nav/page-tab-record";
import { useReach } from "@/lib/nav/use-reach";
import { fetchRobotDetail, type RobotDetail } from "@/lib/admin/robots-api";
import { UsersRequestError, usersErrorStatus } from "@/lib/admin/user360-client";
import { formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { amountDisplay } from "@/lib/format";
import { toast } from "@/lib/store/ui";
import { C7DetailContext, type C7DetailTab } from "./c7-detail-context";
import { C7_DETAIL_TABS } from "./detail-tabs/registry";
import { C7PendingBar, c7PendingLocks } from "./c7-pending-bar";
import { useC7PendingItems } from "./c7-pending-source";
import { C7PhoneNotice } from "./c7-phone-notice";
import { useC7CreateEntry } from "./c7-create-entry";
import { C7LoadedMeta, C7StateCard, useC7CanWrite } from "./c7-shell-parts";
import { C7_LIST_PATH, C7_TEXT, c7Count } from "./c7-text";
import "./c7.css";

type Read =
  | { kind: "loading" }
  | { kind: "ready"; detail: RobotDetail; at: number }
  | { kind: "missing" }
  | { kind: "denied" }
  | { kind: "error"; message: string };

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
  const reportTabRead = useContext(PageTabDetailRead);
  const [read, setRead] = useState<Read>({ kind: "loading" });
  const [reloading, setReloading] = useState(false);
  const [tab, setTab] = useState<C7DetailTab>("overview");
  const tabIds = useTabIds();
  const create = useC7CreateEntry();

  const load = useCallback(async () => {
    setReloading(true);
    try {
      const detail = await fetchRobotDetail(userNo);
      setRead({ kind: "ready", detail, at: Date.now() });
    } catch (error) {
      const status = error instanceof UsersRequestError ? usersErrorStatus(error) : undefined;
      setRead(status === 404 ? { kind: "missing" } : status === 403 ? { kind: "denied" } : { kind: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setReloading(false);
    }
  }, [userNo]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!pathname) return;
    const path = tabPath(pathname);
    if (read.kind === "loading") reportTabRead(path, { state: "loading" });
    else if (read.kind === "denied") reportTabRead(path, { state: "denied" });
    else if (read.kind !== "ready") reportTabRead(path, { state: "error" });
    else reportTabRead(path, { state: "ready", objectId: String(read.detail.userId), code: read.detail.userNo, nickname: read.detail.nickname });
  }, [pathname, read, reportTabRead]);

  const detail = read.kind === "ready" ? read.detail : null;
  const pending = useC7PendingItems({ page: "detail", userId: detail?.userId ?? 0 });
  const back = <Link href={C7_LIST_PATH} prefetch={false}><ArrowLeft size={14} aria-hidden /> {C7_TEXT.back}</Link>;

  if (!detail) {
    const body = read.kind === "loading" ? <BlockState state="loading" title="正在加载…" />
      : read.kind === "missing" ? <C7StateCard title={C7_TEXT.notFoundTitle} detail={C7_TEXT.notFoundDetail(userNo)} actions={<>
          <Link className="rd-btn" data-variant="secondary" data-size="md" href={C7_LIST_PATH} prefetch={false}><span className="rd-btn-face">{C7_TEXT.back}</span></Link>
          {reach("/users/search") && <Link className="rd-btn" data-variant="secondary" data-size="md" href="/users/search" prefetch={false}><span className="rd-btn-face">{C7_TEXT.toC1}</span></Link>}
        </>} />
      : read.kind === "denied" ? <BlockState state="denied" title="没有这个页面的查看权限" detail="你的账号没有开通「机器人管理」，要用这页请联系超级管理员。" />
      : <BlockState state="error" title="机器人详情加载失败" detail={read.kind === "error" ? read.message : undefined} onRetry={() => void load()} retrying={reloading} />;
    return (
      <RdPage className="c7-page">
        <PageHeader pageId="C7D" useMenuName={false} title={C7_TEXT.detailTitle} summary={C7_TEXT.detailSummary} back={back} />
        <Panel title="机器人">{body}</Panel>
      </RdPage>
    );
  }

  const locked = c7PendingLocks(pending.items);
  const inventory = Math.max(0, detail.deviceCount - detail.slots.used);
  const ActivePanel = (C7_DETAIL_TABS.find((entry) => entry.id === tab) ?? C7_DETAIL_TABS[0]).Panel;
  return (
    <RdPage className="c7-page">
      <PageHeader pageId="C7D" title={detail.nickname} summary={C7_TEXT.detailSummary} back={back}
        status={detail.status === "ENABLED"
          ? <StatusTag tone="neutral" icon={CircleCheck} filled>已启用</StatusTag>
          : <StatusTag tone="warn" icon={TriangleAlert} filled>已停用</StatusTag>}
        level={`团队等级 ${detail.rank} · ${detail.rankSource === "MANUAL" ? "手动设定" : "自动评估"}`}
        meta={<C7LoadedMeta loadedAt={read.kind === "ready" ? read.at : null} loading={reloading} onRefresh={() => void load()} />}
        readOnly={canWrite ? undefined : C7_TEXT.readOnly}
        facts={[
          { label: "用户编码", value: <span data-mono="">{detail.userNo}</span> },
          { label: "手机号", value: detail.phoneFull ? <CopyValue label="手机号" value={`+84 ${detail.phoneFull}`} /> : <span className="rd-weak">无</span> },
          { label: "固定验证码", value: <CopyValue label="固定验证码" value={detail.fixedOtp} /> },
          { label: "邀请码", value: <CopyValue label="邀请码" value={detail.inviteCode} /> },
          { label: "上级", value: detail.sponsor ? <>{detail.sponsor.nickname} <span data-mono="">{detail.sponsor.userNo}</span></> : <span className="rd-weak">无</span> },
          { label: "专属客服", value: detail.supportAgent.name },
          { label: "注册时间", value: formatBusinessTimeCompact(detail.registeredAt) },
        ]} />
      <C7PendingBar items={pending.items} canWrite={canWrite} onAction={(item, action) => action === "open-logs" ? setTab("logs") : pending.onAction(item, action)} />
      <C7PhoneNotice detail={detail} canWrite={canWrite} writeBlocked={locked ? C7_TEXT.writeLocked : undefined} reload={() => void load()} />
      <StatBand label="机器人汇总">
        <Stat label="USDT 余额" value={amountDisplay(detail.usdt)} unit="USDT" tone="role-1" icon={Wallet} />
        <Stat label="UVT 余额" value={amountDisplay(detail.uvt)} unit="UVT" tone="role-1" icon={Wallet} />
        <Stat label="活动槽位" value={String(detail.slots.used)} unit={`/ ${detail.slots.cap}`} tone="role-2" icon={Server}
          sub={`共 ${detail.deviceCount} 台${inventory > 0 ? ` · ${inventory} 台在库存` : ""}`} />
        <Stat label="团队" value={String(detail.descendantCount)} unit="人" tone="role-3" icon={UsersRound} sub={`直推 ${detail.directCount}`} />
      </StatBand>
      <PageTabs label="机器人详情" value={tab} onChange={setTab} ids={tabIds}
        items={C7_DETAIL_TABS.map((entry) => ({ value: entry.id, label: entry.label, count: entry.count ? c7Count(entry.count(detail)) : undefined }))} />
      <div className="c7-tabpanel" role="tabpanel" id={tabIds.panelId(tab)} aria-labelledby={tabIds.tab(tab)}>
        <C7DetailContext.Provider value={{
          detail, canWrite, writeBlocked: locked ? C7_TEXT.writeLocked : undefined, reload: () => void load(), reloading,
          openTab: setTab, openCreate: create.openCreate,
        }}>
          <ActivePanel />
        </C7DetailContext.Provider>
      </div>
      {create.drawer}
    </RdPage>
  );
}


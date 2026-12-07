"use client";

/** 三页页头共用的小件：数据时间和刷新（PG-16，画板「10:30 加载（北京时间）」「刷新」），整块状态卡。 */
import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/app/components/rd";
import { businessClock, businessZone } from "@/lib/admin/business-time";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { C7_TEXT } from "./c7-text";
import "./c7.css";

/** 这个账号能不能改机器人（机器人管理 · 操作）。只管显示，后端照样校验（OP-132）。 */
export function useC7CanWrite() {
  return useAdminAuth((state) => !!state.session?.authorities.includes("user_c7_write"));
}

export function C7LoadedMeta({ loadedAt, loading, onRefresh }: { loadedAt: number | null; loading: boolean; onRefresh: () => void }) {
  return (
    <span className="rd-toolbar">
      {loadedAt !== null && <span>{`${businessClock(loadedAt)} 加载（${businessZone().label}）`}</span>}
      <Button variant="ghost" icon={<RefreshCw size={14} aria-hidden />} loading={loading} loadingText="正在加载…" onClick={onRefresh}>{C7_TEXT.refresh}</Button>
    </span>
  );
}

/** 整块状态卡（画板 18）：标题、一句原因、下面一排按钮。rd 的 BlockState 没有按钮位，这里照它的类排。 */
export function C7StateCard({ title, detail, actions }: { title: ReactNode; detail?: ReactNode; actions?: ReactNode }) {
  return (
    <div tabIndex={-1} className="rd-block-state" data-state="empty" role="status">
      <div className="rd-block-state-title">{title}</div>
      {detail && <div className="rd-block-state-detail">{detail}</div>}
      {actions && <div className="c7-state-actions">{actions}</div>}
    </div>
  );
}

"use client";

/**
 * C1 列表「提现中」打开的资金明细（boards 04）：和 M1 同一个只读资金视图（M1CustomerFunds），按 userKey 读 B164 §2 的两个接口。
 * 这里只多 C1 自己的三种结局：账号无资金权、用户不存在或不在范围内、系统还没有这个接口（旧后端）。
 */
import { useState } from "react";
import { Wallet } from "lucide-react";
import { BlockState, Drawer } from "@/app/components/rd";
import { M1CustomerFunds, type FundsReader } from "../m-tabs/m1-customer-funds";
import type { SupportFundFlowsGroup, SupportFundSummary } from "@/lib/admin/support-funds";

type Ending = "denied" | "missing" | "absent";
const ENDINGS: Record<Ending, { title: string; detail: string }> = {
  denied: { title: "无权查看资金", detail: "你的账号看不到用户的资金，需要时联系超级管理员。" },
  missing: { title: "看不到这位用户的资金", detail: "这位用户可能已删除，或不在你能查看的范围内。" },
  absent: { title: "这里暂时看不到资金明细", detail: "系统升级后可以看；可用余额在列表里照常显示。" },
};

class C1FundsReadError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

/**
 * TODO(hd-impl): 占位读取，不校验。接逻辑时换成按 B164 §2 校验过的读取（回包和 support-workbench 的 fund-summary、flows 一样，
 * 复用 m-support-enhancements 里的校验），用户代理 app/api/admin/users/[...path]/route.ts 的白名单加这两条 GET（PLAN §3.1）。
 */
async function readJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/admin/users/profiles/${path}`, { credentials: "same-origin", signal });
  const body = await response.json().catch(() => null) as { code?: number; message?: string; data?: unknown } | null;
  if (!response.ok || !body || body.code !== 0) throw new C1FundsReadError(response.status, String(body?.message ?? ""));
  return body.data as T;
}
const c1FundsReader: FundsReader = {
  fundSummary: (userKey, signal) => readJson<SupportFundSummary>(`${encodeURIComponent(userKey)}/fund-summary`, signal),
  fundFlows: (userKey, ask, signal) => {
    const query = new URLSearchParams(Object.entries({ pageNum: ask.pageNum, pageSize: 10, currency: ask.currency, kind: ask.kind, group: ask.group, from: ask.from, to: ask.to })
      .filter(([, value]) => value !== undefined && value !== "").map(([key, value]) => [key, String(value)]));
    return readJson<SupportFundFlowsGroup>(`${encodeURIComponent(userKey)}/flows?${query}`, signal);
  },
};
/** 用户详情（非客服入口）的资金概要占位读取（P13）：旧后端没有这个接口时给 null。TODO(hd-impl): 同上，换成校验过的读取。 */
export async function readC1FundSummary(userKey: string, signal?: AbortSignal): Promise<SupportFundSummary | null> {
  try {
    return await c1FundsReader.fundSummary(userKey, signal);
  } catch (error) {
    if (endingOf(error) === "absent") return null;
    throw error;
  }
}

/** TODO(hd-impl): 按 B164 §2 的真实拒绝码判定（客服读者组外、转出、不存在、软删同一个拒绝；旧后端是路由不存在的 404 RESOURCE_NOT_FOUND）。 */
function endingOf(error: unknown): Ending | null {
  if (!(error instanceof C1FundsReadError)) return null;
  if (error.status === 403) return "denied";
  if (error.status === 404) return error.code === "RESOURCE_NOT_FOUND" ? "absent" : "missing";
  return null;
}

export function C1FundsDrawer({ user, onClose }: { user: { userKey: string; name: string; userNo: string } | null; onClose: () => void }) {
  const [ending, setEnding] = useState<{ key: string; kind: Ending } | null>(null);
  const shown = user && ending?.key === user.userKey ? ENDINGS[ending.kind] : null;
  return (
    <Drawer open={user !== null} onClose={() => { setEnding(null); onClose(); }} title="资金明细" icon={Wallet} tone="role-1" wide
      sub={user && <>{user.name && <>{user.name} · </>}<span data-mono>{user.userNo}</span></>}>
      {user && (shown
        ? <div className="m1-funds"><BlockState state={ending?.kind === "absent" ? "empty" : "denied"} title={shown.title} detail={shown.detail} /></div>
        : <M1CustomerFunds key={user.userKey} customerId={user.userKey} reader={c1FundsReader}
          onDenied={(error) => { const kind = endingOf(error); if (kind) setEnding({ key: user.userKey, kind }); return kind !== null; }} />)}
    </Drawer>
  );
}

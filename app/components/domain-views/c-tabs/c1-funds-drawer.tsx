"use client";

/**
 * C1 列表「提现中」打开的资金明细（boards 04）：和 M1 同一个只读资金视图（M1CustomerFunds），按 userKey 读 B164 §2 的两个接口。
 * 这里只多 C1 自己的三种结局：账号无资金权、用户不存在或不在范围内、系统还没有这个接口（旧后端）。
 */
import { useState } from "react";
import { Wallet } from "lucide-react";
import { BlockState, Button, Decision, Drawer } from "@/app/components/rd";
import { M1CustomerFunds, type FundsReader } from "../m-tabs/m1-customer-funds";
import { fetchC1FundFlows, fetchC1FundSummary, isUsersRouteAbsent, usersErrorStatus, UsersRequestError } from "@/lib/admin/user360-client";

type Ending = "denied" | "missing" | "absent";
const ENDINGS: Record<Ending, { title: string; detail: string }> = {
  denied: { title: "无权查看资金", detail: "你的账号看不到用户的资金，需要时联系超级管理员。" },
  missing: { title: "看不到这位用户的资金", detail: "这位用户可能已删除，或不在你能查看的范围内。" },
  absent: { title: "这里暂时看不到资金明细", detail: "系统升级后可以看；可用余额在列表里照常显示。" },
};

const c1FundsReader: FundsReader = { fundSummary: fetchC1FundSummary, fundFlows: fetchC1FundFlows };

function endingOf(error: unknown): Ending | null {
  if (!(error instanceof UsersRequestError)) return null;
  if (isUsersRouteAbsent(error)) return "absent";
  const status = usersErrorStatus(error);
  if (status === 404) return "missing";
  if (status === 403) return "denied";
  return null;
}

/** 宽度和其他详情抽屉一样 540（VS-64、boards 04）；底栏「查看资料」只在账号能打开用户详情时给（onOpenDetail）。 */
export function C1FundsDrawer({ user, onClose, onOpenDetail }: { user: { userKey: string; name: string; userNo: string } | null; onClose: () => void; onOpenDetail?: () => void }) {
  const [ending, setEnding] = useState<{ key: string; kind: Ending } | null>(null);
  const shown = user && ending?.key === user.userKey ? ENDINGS[ending.kind] : null;
  return (
    <Drawer open={user !== null} onClose={() => { setEnding(null); onClose(); }} title="资金明细" icon={Wallet} tone="role-1"
      footer={onOpenDetail && <Decision others={<Button onClick={onOpenDetail}>查看资料</Button>} />}
      sub={user && <>{user.name && <>{user.name} · </>}<span data-mono>{user.userNo}</span></>}>
      {user && (shown
        ? <div className="m1-funds"><BlockState state={ending?.kind === "absent" ? "empty" : "denied"} title={shown.title} detail={shown.detail} /></div>
        : <M1CustomerFunds key={user.userKey} customerId={user.userKey} reader={c1FundsReader}
          onDenied={(error) => { const kind = endingOf(error); if (kind) setEnding({ key: user.userKey, kind }); return kind !== null; }} />)}
    </Drawer>
  );
}

"use client";

import Link from "next/link";
import { User } from "lucide-react";
import { useRef } from "react";
import { AdminIdentityCell, AdminIdentityInline, Cell, Th } from "@/app/components/rd";
import type { AdminIdentity } from "@/lib/admin/admin-identity";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import type { D1UserIdentity } from "@/lib/admin/d1-user-identity";
import { AdvisorCell, AdvisorName, AdvisorNone } from "@/app/components/support-advisor-view";
import { SupportAvatar } from "../m-tabs/support-avatar";
import { useAdvisorScope } from "../advisor-scope";
import { CustomerCell, useCustomerIdentity } from "../customer-cell";

/** D1 四个列表和四个抽屉共用的用户格、专属客服列和抽屉用户块（B178），USDT 异常处理也用（B179）。键不存在 = 旧后端，照旧只写用户号。
 *  unreadable：这一行的用户信息读出来不对，只剩系统编号（cregis-exceptions.ts），照旧后端的样子写编号，旁边说一句没读到。 */
export type D1UserRow = D1UserIdentity & { userId: string | number; unreadable?: boolean };

/** 用户信息没读到时的那句弱提示，照 03 ST-34「{对象}加载失败」；不写成「没有昵称」「无专属客服」。 */
const UNREADABLE = "用户信息加载失败";

/** 昵称只在这里整理一次：纯空格当作没有昵称（只影响显示）。 */
const nickOf = (row: D1UserIdentity) => row.nickname?.trim() || undefined;
/** 没有昵称写弱化的「—」（TX-31），看得见但不和真实昵称一样重。 */
export const NoNick = () => <span className="d1-none">—</span>;

/** 旁边有名字，读屏不读头像（CP-51）；只读展示：读不到图只露首字，不出重试。没有昵称时圆里放人形图标，不拿「用户」两字的首字充数。 */
function UserAvatar({ row, size }: { row: D1UserRow; size: number }) {
  const nick = nickOf(row);
  return <span className="d1-user-avatar"><SupportAvatar readOnly name={nick || "用户"} path={row.avatarRef ?? undefined} size={size}
    placeholder={nick ? undefined : <User aria-hidden size={Math.round(size * 0.5)} strokeWidth={1.75} />} /></span>;
}

/** 有一行带专属客服的键就是新后端，整列出现；旧后端整列不出（同 D4）。 */
const hasAdvisor = (rows: readonly D1UserIdentity[]) => rows.some((row) => row.supportAdvisorName !== undefined);

/** 列表读取时行会先清空：沿用上一次有行时的结论，表头不在每次刷新、筛选、翻页时少一列再多一列。
 *  false：旧后端，不出这一列；"name"：只给客服名字（B178、B179）；"account"：名字带客服账号（B181），表头问号多说一句账号。
 *  本人范围的客服，列表里都是自己的客户，不出这一列（F10，同 D2）；主管照出。 */
export function useAdvisorColumn(rows: readonly D1UserIdentity[]) {
  const { scope } = useAdvisorScope();
  const shown = useRef<false | "name" | "account">(false);
  if (rows.length) shown.current = !hasAdvisor(rows) ? false : rows.some((row) => row.supportAdvisorAccount !== undefined) ? "account" : "name";
  return scope === "personal" ? false : shown.current;
}

/** 列表用户格：头像 + 昵称（主）/ 用户编码（次，等宽），悬停和聚焦看手机号，能进用户详情时整格可点（customer-cell.tsx，同 D2）。
 *  row 为 null：这一行没有用户，写弱化的「—」。旧后端（没有 userNo）和用户信息没读到的行照旧写系统编号。 */
export function D1UserCell({ row, href }: { row: D1UserRow | null; href?: string }) {
  if (!row) return <Cell main={<NoNick />} />;
  if (row.userNo === undefined) {
    const id = String(row.userId);
    return <Cell mono main={href ? <Link className="rd-link" href={href} prefetch={false}>{id}</Link> : id} sub={row.unreadable ? UNREADABLE : undefined} />;
  }
  return <span className="d1-user"><CustomerCell row={row} href={href} lead={<UserAvatar row={row} size={32} />} /></span>;
}

export function D1AdvisorTh({ account }: { account?: boolean }) {
  return <Th className="d1-col-advisor"><span title={account ? "现在负责这位用户的专属客服，名字后面是客服账号；没有写「无」。" : "现在负责这位用户的专属客服；没有写「无」。"}>专属客服</span></Th>;
}

/** 名字一行、账号下面一行弱色（照列表样板），只在末尾省略，悬停看全文（ST-04、look-d1c）。
 *  name 是 undefined（这一行没有用户，或用户信息没读到）写「—」，不说成「无」（TX-31）。 */
export function D1AdvisorCell({ name, account, identity }: { name?: string | null; account?: string | null; identity?: AdminIdentity | null }) {
  if (name === undefined) return <Cell main={<NoNick />} />;
  if (!name) return <Cell main={<AdvisorNone />} />;
  return <AdminIdentityCell identity={identity} fallback={<AdvisorCell name={name} account={account} />} />;
}

/** 确认框和别处一行写用户：新后端「昵称 手机号 · 用户编码」（PRD 第 5 条，同 D2），旧后端用户号；编号一律等宽（TX-28）。
 *  用户信息没读到时跟一句弱文字，和表格、用户块、下拉同一说法，不只露一个数字。 */
export function D1UserText({ row }: { row: D1UserRow }) {
  const identity = useCustomerIdentity(row);
  if (row.userNo === undefined) return <><span className="d1-mono" data-mono>{String(row.userId)}</span>
    {row.unreadable && <span className="d1-unreadable">（{UNREADABLE}）</span>}</>;
  const nick = nickOf(row);
  const phone = identity.kind === "full" || identity.kind === "masked" ? identity.value : undefined;
  return <>{nick ? `${operatorNicknameText(nick)} ` : ""}{phone && <><span className="d1-mono" data-mono>{phone}</span>{" · "}</>}<span className="d1-mono" data-mono>{row.userNo}</span></>;
}

/** 抽屉用户块：标题行右侧「查看用户详情」（VS-06），头像 + 昵称 / 用户编码 / 专属客服（单起一行：标签弱、名字正文色、账号弱，ST-76）。 */
export function D1UserBlock({ row, href }: { row: D1UserRow; href?: string }) {
  // 本人范围的客服不写专属客服这一行（同列表）。
  const { scope } = useAdvisorScope();
  // 手机号按 PRD 第 2–5 条：完整号或脱敏号写在用户编码前面，没有就只写用户编码。
  const identity = useCustomerIdentity(row);
  const phone = identity.kind === "full" || identity.kind === "masked" ? identity.value : undefined;
  return <section className="d1-user-block" aria-label="用户">
    <div className="d1-user-block-head">
      <h3 className="d1-user-block-title">用户</h3>
      {href && <Link className="rd-link d1-user-block-link" href={href} prefetch={false}>查看用户详情</Link>}
    </div>
    {row.userNo === undefined
      ? <span className="d1-user-block-text"><span className="d1-user-block-id" data-mono>{String(row.userId)}</span>
        {row.unreadable && <span className="d1-user-block-sub">{UNREADABLE}</span>}</span>
      : <div className="d1-user-block-body">
        <UserAvatar row={row} size={40} />
        {/* 昵称和第二行同一块：昵称是文字本身，第二行是块里的说明（同判断要点的值和原因），不是两个独立块。 */}
        <span className="d1-user-block-text">{nickOf(row) ? operatorNicknameText(nickOf(row)!) : <NoNick />}
          <span className="d1-user-block-sub">{phone && <><span data-mono>{phone}</span>{" · "}</>}<span data-mono>{row.userNo}</span>
            {/* 专属客服在编码下面单起一行，放在同一个第二行块里（不是并排的独立块）；名字折行时留在标签右边。 */}
            {scope !== "personal" && row.supportAdvisorName !== undefined && <span className="d1-user-block-advisor">{row.supportAdvisorName
              ? <><span className="d1-user-block-label">专属客服</span><AdminIdentityInline identity={row.supportAdvisorIdentity} fallback={<AdvisorName name={row.supportAdvisorName} account={row.supportAdvisorAccount} />} /></>
              : <><span className="d1-user-block-label">专属客服</span><AdvisorNone /></>}</span>}</span>
        </span>
      </div>}
  </section>;
}

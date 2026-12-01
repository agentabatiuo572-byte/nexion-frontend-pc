"use client";

import Link from "next/link";
import { useRef } from "react";
import { Cell, Explain, Th } from "@/app/components/rd";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import type { D1UserIdentity } from "@/lib/admin/d1-user-identity";
import { SupportAvatar } from "../m-tabs/support-avatar";

/** D1 四个列表和四个抽屉共用的用户格、专属客服列和抽屉用户块（B178）。键不存在 = 旧后端，照旧只写用户号。 */
export type D1UserRow = D1UserIdentity & { userId: string | number };

const nicknameText = (nickname?: string | null) => nickname ? operatorNicknameText(nickname) : "—";

/** 旁边有名字，读屏不读头像（CP-51）；读不到图时 SupportAvatar 露首字。 */
function UserAvatar({ row, size }: { row: D1UserRow; size: number }) {
  return <span className="d1-user-avatar" aria-hidden><SupportAvatar name={row.nickname || "用户"} path={row.avatarRef ?? undefined} size={size} /></span>;
}

/** 有一行带专属客服的键就是新后端，整列出现；旧后端整列不出（同 D4）。 */
const hasAdvisor = (rows: readonly D1UserIdentity[]) => rows.some((row) => row.supportAdvisorName !== undefined);

/** 列表读取时行会先清空：沿用上一次有行时的结论，表头不在每次刷新、筛选、翻页时少一列再多一列。 */
export function useAdvisorColumn(rows: readonly D1UserIdentity[]) {
  const shown = useRef(false);
  if (rows.length) shown.current = hasAdvisor(rows);
  return shown.current;
}

/** 列表用户格：头像 + 昵称（主）/ 用户编码（次，等宽，能进用户详情时可点，同 D2）。 */
export function D1UserCell({ row, href }: { row: D1UserRow; href?: string }) {
  if (row.userNo === undefined) {
    const id = String(row.userId);
    return <Cell mono main={href ? <Link className="rd-link" href={href} prefetch={false}>{id}</Link> : id} />;
  }
  const name = nicknameText(row.nickname);
  return <span className="d1-user">
    <UserAvatar row={row} size={32} />
    <Cell title={row.nickname ? `${name} · ${row.userNo}` : row.userNo} main={<span className="rd-cell-clip">{name}</span>}
      sub={href ? <Link className="rd-link" data-mono="" href={href} prefetch={false}>{row.userNo}</Link> : <span data-mono>{row.userNo}</span>} />
  </span>;
}

export function D1AdvisorTh() {
  return <Th className="d1-col-advisor">专属客服<Explain label="专属客服的说明" content="现在负责这位用户的专属客服；没有写「暂无专属客服」。" /></Th>;
}

/** 客服名放不下时中间省略，留最后一个词（同 D4）；悬停和聚焦看全文。 */
export function D1AdvisorCell({ name }: { name?: string | null }) {
  if (!name) return <Cell main={<span className="d1-aux">暂无专属客服</span>} />;
  const cut = name.trim().lastIndexOf(" ");
  return <Cell title={name} main={cut <= 0 ? name
    : <span className="d1-mid"><span className="d1-mid-head rd-cell-clip">{name.slice(0, cut)}{"\u00a0"}</span><span className="d1-mid-tail">{name.slice(cut + 1).trim()}</span></span>} />;
}

/** 确认框和别处一行写用户：新后端「昵称 用户编码」（同 D2），旧后端用户号。 */
export function D1UserText({ row }: { row: D1UserRow }) {
  if (row.userNo === undefined) return <>{String(row.userId)}</>;
  return <>{row.nickname ? `${operatorNicknameText(row.nickname)} ` : ""}<span data-mono>{row.userNo}</span></>;
}

/** 抽屉用户块：标题行右侧「查看用户详情」（VS-06），头像 + 昵称 / 用户编码 · 专属客服。 */
export function D1UserBlock({ row, href }: { row: D1UserRow; href?: string }) {
  return <section className="d1-user-block" aria-label="用户">
    <div className="d1-user-block-head">
      <h3 className="d1-user-block-title">用户</h3>
      {href && <Link className="rd-link d1-user-block-link" href={href} prefetch={false}>查看用户详情</Link>}
    </div>
    {row.userNo === undefined
      ? <span className="d1-user-block-id" data-mono>{String(row.userId)}</span>
      : <div className="d1-user-block-body">
        <UserAvatar row={row} size={40} />
        {/* 昵称和第二行同一块：昵称是文字本身，第二行是块里的说明（同判断要点的值和原因），不是两个独立块。 */}
        <span className="d1-user-block-text">{nicknameText(row.nickname)}
          <span className="d1-user-block-sub"><span data-mono>{row.userNo}</span>
            {row.supportAdvisorName !== undefined && <> · {row.supportAdvisorName ? `专属客服 ${row.supportAdvisorName}` : "暂无专属客服"}</>}</span>
        </span>
      </div>}
  </section>;
}

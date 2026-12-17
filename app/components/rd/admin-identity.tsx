"use client";

/**
 * 后台账号身份共用显示组件（PRD《A1 后台账号花名》4.1，规范 03 ST-04「写到具体人」例外）。
 *
 * 两种排版：
 * 1. 两行表格格（AdminIdentityCell）：
 *    - 有花名：第一行「显示名 · 花名」，第二行弱色等宽登录名（显示名与登录名相同时只写一次「alex.c · 阿杰」）。
 *    - 没花名：第一行「显示名」，第二行弱色等宽登录名且登录名完整显示不截断。
 *    - 传了 sub（第二行已有绑定来源、角色等）：第一行写「显示名 · 花名 · 登录名」，不变成三行。
 * 2. 单行／行内（AdminIdentityInline）：
 *    - 默认写「显示名 · 花名 · 登录名」，登录名次要档（辅助字号、弱色）。
 *    - clip 时：有花名按「显示名（中间省略留末词，到 2em）→ 登录名 → 显示名末词 → 花名末尾」省略，花名绝不先于显示名被切；
 *      没花名时登录名完整显示不截断，允许换行时整段换到第二行（每格最多两行）。
 *    - compact 时只写「显示名 · 花名」（如顶栏按钮），悬停看三段全文。
 *
 * 兼容旧后端与无权／认不出：
 * - identity 为 undefined 或 null 时原样返回 fallback，不包多余节点，一个像素都不变。
 *
 * 纯文字写法：
 * - adminIdentityFullText：确认框对象、悬停与读屏全文（三段）。
 * - adminIdentityToastText：操作成功提示、顶栏按钮短名（「显示名 · 花名」）。
 */
import type { ReactNode } from "react";
import type { AdminIdentity } from "@/lib/admin/admin-identity";
import { Cell } from "./table";

interface NormalizedIdentity {
  displayName: string;
  alias: string | null;
  account: string | null;
}

function normalizeIdentity(identity: AdminIdentity): NormalizedIdentity {
  const rawDisplay = identity.displayName.trim();
  const rawAccount = identity.account.trim();
  const displayName = rawDisplay || rawAccount;
  const alias = identity.alias?.trim() || null;
  const account = rawAccount && rawAccount !== displayName ? rawAccount : null;
  return { displayName, alias, account };
}

/** 名字前段估算不到 2em（「一个字 + 省略号」，汉字按 1em、其余按 0.6em）时不单独裁剪前段，避免露出半个省略号。 */
function shortHead(text: string): boolean {
  return [...text].reduce((width, char) => width + ((char.codePointAt(0) ?? 0) > 0x2e7f ? 1 : 0.6), 0) <= 2;
}

/** 纯文字全文（确认框对象、悬停提示、读屏、选择器选项）：「显示名 · 花名 · 登录名」；identity 为空时返回 fallback。 */
export function adminIdentityFullText(identity: AdminIdentity | null | undefined, fallback = ""): string {
  if (!identity) return fallback;
  const { displayName, alias, account } = normalizeIdentity(identity);
  return [displayName, alias, account].filter(Boolean).join(" · ");
}

/** 纯文字短名（成功提示、顶栏按钮）：「显示名 · 花名」；无花名时只写显示名；identity 为空时返回 fallback。 */
export function adminIdentityToastText(identity: AdminIdentity | null | undefined, fallback = ""): string {
  if (!identity) return fallback;
  const { displayName, alias } = normalizeIdentity(identity);
  return [displayName, alias].filter(Boolean).join(" · ");
}

function ClippedDisplayName({ text, keepFull }: { text: string; keepFull?: boolean }) {
  if (keepFull) return <span className="rd-aid-keep">{text}</span>;
  const cut = text.lastIndexOf(" ");
  if (cut > 0) {
    const head = text.slice(0, cut);
    const tail = text.slice(cut + 1);
    const headShort = shortHead(head);
    return (
      <>
        <span className={headShort ? "rd-aid-head-short" : "rd-aid-head rd-cell-clip"}>{head}{"\u00a0"}</span>
        <span className="rd-aid-tail rd-cell-clip">{tail}</span>
      </>
    );
  }
  return <span className={shortHead(text) ? "rd-aid-head-short" : "rd-aid-head rd-cell-clip"}>{text}</span>;
}

export interface AdminIdentityInlineProps {
  identity: AdminIdentity | null | undefined;
  /** identity 为 undefined 或 null 时原样渲染，不增加任何包裹节点。 */
  fallback: ReactNode;
  /** 是否在窄容器里按优先级省略（表格单行格、顶栏按钮等）；默认 false（全文展开）。 */
  clip?: boolean;
  /** 仅 clip 且无花名时有效：放不下时登录名整段换到第二行（默认 true）；第二行已有别的内容时传 false。 */
  wrap?: boolean;
  /** 只写「显示名 · 花名」（省略登录名，如顶栏按钮、抽屉主标题）；悬停仍看三段全文。 */
  compact?: boolean;
  /** 行内登录名是否用等宽字体；默认 false（次要档正文字体，ST-76）。 */
  monoAccount?: boolean;
  /** 末尾紧跟的短标记（如 A1 的「你」），不参与省略。 */
  after?: ReactNode;
  /** 独立使用（不在 Cell 里）且需要悬停看三段全文时自动挂原生 title；默认在 clip 或 compact 时开启。 */
  showTitle?: boolean;
}

export function AdminIdentityInline({
  identity,
  fallback,
  clip = false,
  wrap = true,
  compact = false,
  monoAccount = false,
  after,
  showTitle,
}: AdminIdentityInlineProps) {
  if (!identity) return <>{fallback}</>;
  const { displayName, alias, account } = normalizeIdentity(identity);
  const fullText = adminIdentityFullText(identity);
  const shownAccount = compact ? null : account;
  const titleAttr = (showTitle ?? (clip || compact)) ? fullText : undefined;

  if (!clip) {
    return (
      <span className="rd-aid-inline" title={titleAttr}>
        <span className="rd-aid-name">{displayName}</span>
        {alias && <span className="rd-aid-alias rd-aid-dot">{alias}</span>}
        {shownAccount && (
          <span className="rd-aid-account rd-aid-dot" data-mono={monoAccount ? "" : undefined}>
            {shownAccount}
          </span>
        )}
        {after && <span className="rd-aid-after">{after}</span>}
      </span>
    );
  }

  // 无花名且允许换行：登录名完整不截断，放不下时整段换到第二行且行首不留孤立的「·」（ST-04）。
  if (!alias && shownAccount && wrap) {
    return (
      <span className="rd-aid-wrap" title={titleAttr}>
        <span className="rd-aid-wrap-main">
          <ClippedDisplayName text={displayName} />
          {after && <span className="rd-aid-after">{after}</span>}
        </span>
        <span className="rd-aid-wrap-account" data-mono={monoAccount ? "" : undefined}>
          {shownAccount}
        </span>
      </span>
    );
  }

  // 单行裁切：有花名时「显示名 → 登录名 → 显示名末词 → 花名末尾」；无花名时「显示名」可裁、登录名完整不裁。
  const keepDisplayFull = !alias && !account;
  return (
    <span className="rd-aid-line" data-has-alias={alias ? "" : undefined} title={titleAttr}>
      <ClippedDisplayName text={displayName} keepFull={keepDisplayFull} />
      {alias && (
        <span className="rd-aid-alias rd-cell-clip">{"\u00a0·\u00a0"}{alias}</span>
      )}
      {shownAccount && (
        <span
          className={alias ? "rd-aid-account rd-cell-clip" : "rd-aid-account rd-aid-keep"}
          data-mono={monoAccount ? "" : undefined}
        >
          {"\u00a0·\u00a0"}{shownAccount}
        </span>
      )}
      {after && <span className="rd-aid-after">{after}</span>}
    </span>
  );
}

export interface AdminIdentityCellProps {
  identity: AdminIdentity | null | undefined;
  /** identity 为 undefined 或 null 时原样渲染，一个像素都不变。 */
  fallback: ReactNode;
  /** 第二行已有别的信息（如 C1 绑定来源、A2 发起人角色）时传入：第一行自动写「显示名 · 花名 · 登录名」，守住最多两行。 */
  sub?: ReactNode;
  /** 第一行末尾紧跟的短标记（如 A1 的「你」）。 */
  after?: ReactNode;
  /** 悬停全文要带上身份以外的信息（如 M5 名册的岗位、邮箱）时传入，默认是三段全文。 */
  title?: string;
}

export function AdminIdentityCell({ identity, fallback, sub, after, title }: AdminIdentityCellProps) {
  if (!identity) return <>{fallback}</>;
  const { displayName, alias, account } = normalizeIdentity(identity);
  const fullText = title ?? adminIdentityFullText(identity);
  const hasExternalSub = sub !== undefined && sub !== null;

  if (hasExternalSub) {
    return (
      <Cell
        full={!alias && Boolean(account)}
        title={fullText}
        main={<AdminIdentityInline identity={identity} fallback={fallback} clip wrap={false} after={after} showTitle={false} />}
        sub={sub}
      />
    );
  }

  const mainNode = (
    <AdminIdentityInline
      identity={identity}
      fallback={fallback}
      clip
      compact
      after={after}
      showTitle={false}
    />
  );

  // 无花名时登录名完整显示不截断（ST-04）；有花名时第二行登录名放不下可末尾省略并在悬停／聚焦看全文。
  const subNode = account ? (
    <span className={alias ? "rd-aid-sub-account rd-cell-clip" : "rd-aid-sub-account rd-aid-keep"} data-mono="">
      {account}
    </span>
  ) : undefined;

  return (
    <span className="rd-aid-cell" data-no-alias={!alias ? "" : undefined}>
      <Cell full title={fullText} main={mainNode} sub={subNode} />
    </span>
  );
}

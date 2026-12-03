"use client";

// PLACEHOLDER(tabs-logic): 走查用的最小客户端状态，只够把标签栏的各种样子显示出来（路径变了就加一个标签、点了切过去、× 关掉）。
// Codex 接真实逻辑时整份换掉：按 adminId 存本次会话、离开保护续作和同址重开（RC01）、滚动恢复、权限过滤和撤权提示、
// 详情名字读回和合并、落地页更替、自动关闭的真实规则、退出清空，都不在这里。组件要的数据和回调见 page-tabs.tsx 的 PageTabsProps。
import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LayoutGrid, type LucideIcon } from "lucide-react";
import { create } from "zustand";
import { CONSOLE_NAV, type NavDomain } from "@/lib/nav/console-nav";
import { requestPageNavigation, requestPageRefresh } from "@/lib/nav/leave-navigation";
import { useUI } from "@/lib/store/ui";
import { DOMAIN_TONE, type DomainTone } from "@/app/components/rd/tone";
import { PAGE_TABS_TEXT, type PageTabItem, type PageTabOutcome, type PageTabsProps } from "./page-tabs";

type DetailRead = { state: "loading" | "ok" | "error" | "denied"; code?: string; nickname?: string };
type Entry = {
  key: string;
  href: string;
  seen: number;
  busy?: boolean;
  /** PLACEHOLDER(tabs-logic): 详情读回的结果，走查时用下面的入口造。 */
  detail?: DetailRead;
  /** PLACEHOLDER(tabs-logic): 走查长名字用的假设改名（现有菜单名最长 10 个字）。 */
  walkLabel?: string;
};
type Pending = { remove: string[]; target: string; resolve: (outcome: PageTabOutcome) => void };
type Store = { entries: Entry[]; pending?: Pending };

const LIMIT = 10;
export const usePageTabsPlaceholder = create<Store>(() => ({ entries: [] }));

// PLACEHOLDER(tabs-logic): 走查入口，只给浏览器走查造状态（详情读取中、读到、失败、被拒，刷新中，长名字）。Codex 换掉整份文件时一起删。
if (typeof window !== "undefined") (window as unknown as { __pageTabsPlaceholder?: typeof usePageTabsPlaceholder }).__pageTabsPlaceholder = usePageTabsPlaceholder;

const USER_CODE = /^U\d+$/;
type Resolved = { label: string; domainName: string; icon: LucideIcon; tone: DomainTone; userCode?: string; kind?: "user" | "customer" };

function domainOf(domains: NavDomain[], code: string) {
  const domain = domains.find((item) => item.code === code) ?? CONSOLE_NAV.find((item) => item.code === code);
  return domain ? { domainName: domain.name, icon: domain.icon, tone: DOMAIN_TONE[domain.code] ?? "system" } : undefined;
}

/** 只认菜单页、今日概览和两种详情页；别的路径不进标签。 */
function resolve(path: string, domains: NavDomain[]): Resolved | undefined {
  if (path === "/") return { label: "今日概览", ...(domainOf(domains, "B") ?? { domainName: "", tone: "system" as const }), icon: LayoutGrid, tone: "system" };
  const user = path.match(/^\/users\/search\/([^/]+)$/);
  if (user) {
    const domain = domainOf(domains, "C");
    return domain && { label: PAGE_TABS_TEXT.userDetail, ...domain, kind: "user", userCode: USER_CODE.test(user[1]) ? user[1] : undefined };
  }
  if (/^\/service\/customers\/[^/]+$/.test(path)) {
    const domain = domainOf(domains, "M");
    return domain && { label: PAGE_TABS_TEXT.customerProfile, ...domain, kind: "customer" };
  }
  for (const domain of domains) {
    const page = domain.l2.find((item) => item.path === path);
    if (page) return { label: page.name, domainName: domain.name, icon: domain.icon, tone: DOMAIN_TONE[domain.code] ?? "system" };
  }
}

export function usePageTabsPlaceholderProps({ domains, landingPath, denied }: { domains: NavDomain[]; landingPath: string; denied: boolean }): PageTabsProps {
  const pathname = usePathname();
  const router = useRouter();
  const entries = usePageTabsPlaceholder((s) => s.entries);
  const set = usePageTabsPlaceholder.setState;
  const routerRef = useRef(router);
  routerRef.current = router;

  // 路径变了：完成等着的关闭，再加一个标签或切过去；能关的超过 10 个就关最久没看的，提示一句。
  useEffect(() => {
    const { pending } = usePageTabsPlaceholder.getState();
    if (pending) {
      set((s) => ({ pending: undefined, entries: pending.target === pathname ? s.entries.filter((entry) => !pending.remove.includes(entry.key)) : s.entries }));
      pending.resolve(pending.target === pathname ? "done" : "cancelled");
    }
    if (denied || !resolve(pathname, domains)) return;
    const href = pathname + window.location.search;
    set((s) => {
      const now = Date.now();
      const has = s.entries.some((entry) => entry.key === pathname);
      let next = has ? s.entries.map((entry) => (entry.key === pathname ? { ...entry, href, seen: now } : entry)) : [...s.entries, { key: pathname, href, seen: now }];
      const closable = next.filter((entry) => entry.key !== landingPath);
      if (closable.length > LIMIT) {
        const oldest = closable.filter((entry) => entry.key !== pathname).sort((a, b) => a.seen - b.seen)[0];
        next = next.filter((entry) => entry !== oldest);
        const name = resolve(oldest.key, domains);
        if (name) useUI.getState().pushToast({ kind: "info", title: PAGE_TABS_TEXT.limitClosed(name.userCode ? `${name.label} · ${name.userCode}` : name.label), oneLine: true });
      }
      return { entries: next };
    });
  }, [pathname, denied, domains, landingPath, set]);

  const pinnedEntry: Entry = entries.find((entry) => entry.key === landingPath) ?? { key: landingPath, href: landingPath, seen: 0 };
  const ordered = [pinnedEntry, ...entries.filter((entry) => entry.key !== landingPath)];
  const tabs: PageTabItem[] = ordered.flatMap((entry) => {
    const page = resolve(entry.key, domains);
    if (!page) return [];
    const read = entry.detail;
    const code = page.kind === "user" ? page.userCode : page.kind === "customer" && read?.state === "ok" ? read.code : undefined;
    return [{
      key: entry.key,
      href: entry.href,
      label: entry.walkLabel ?? page.label,
      code,
      nickname: read?.state === "ok" ? read.nickname : undefined,
      domainName: page.domainName,
      icon: page.icon,
      tone: page.tone,
      pinned: entry.key === landingPath || undefined,
      busy: entry.busy,
    }];
  });
  const currentKey = denied ? undefined : tabs.find((tab) => tab.key === pathname)?.key;

  /** 关的里面有当前页：先去目标页，路径真的变了才删（离开确认里选继续编辑就不删）。 */
  const closeSet = (remove: string[], target: string): Promise<PageTabOutcome> => {
    if (!currentKey || !remove.includes(currentKey)) {
      set((s) => ({ entries: s.entries.filter((entry) => !remove.includes(entry.key)) }));
      return Promise.resolve("done");
    }
    const href = tabs.find((tab) => tab.key === target)?.href ?? target;
    return new Promise((resolveOutcome) => {
      usePageTabsPlaceholder.getState().pending?.resolve("cancelled");
      set({ pending: { remove, target, resolve: resolveOutcome } });
      requestPageNavigation(href, routerRef.current);
    });
  };
  const closable = tabs.filter((tab) => !tab.pinned).map((tab) => tab.key);

  return {
    tabs,
    currentKey,
    onOpen: (key) => {
      const tab = tabs.find((item) => item.key === key);
      if (tab) requestPageNavigation(tab.href, routerRef.current);
    },
    onClose: (key) => {
      const index = tabs.findIndex((tab) => tab.key === key);
      return closeSet([key], (tabs[index + 1] ?? tabs[index - 1]).key);
    },
    onCloseOthers: (key) => closeSet(closable.filter((item) => item !== key), key),
    onCloseRight: (key) => closeSet(tabs.slice(tabs.findIndex((tab) => tab.key === key) + 1).map((tab) => tab.key), key),
    onCloseAll: () => closeSet(closable, landingPath),
    onRefresh: (key) => {
      requestPageRefresh(() => {
        set((s) => ({ entries: s.entries.map((entry) => (entry.key === key ? { ...entry, busy: true } : entry)) }));
        routerRef.current.refresh();
        window.setTimeout(() => set((s) => ({ entries: s.entries.map((entry) => (entry.key === key ? { ...entry, busy: false } : entry)) })), 1200);
      });
    },
  };
}

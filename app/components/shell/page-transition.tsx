"use client";

import { Activity, memo, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { motion, useReducedMotion } from "framer-motion";
import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
// 隐藏页的导航 hooks 要读自己的地址；升级 Next 时核对模块路径、三个 Context 以及开发模式优先读取的导航 Promise。
import { NavigationPromisesContext, PathnameContext, PathParamsContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { registerPageReveal } from "@/lib/nav/leave-navigation";
import { findByPath, type NavDomain, type NavL2 } from "@/lib/nav/console-nav";
import { DomainModuleBoundary, DomainModuleLoading } from "../domain-views/domain-module-state";
import { ConsoleMenuContext } from "./console-menu";

// 只登记能由 RetainedDomain 按路径直接挂载的页面入口。显式路由参数为空，通用路由传 [domain]/[module]。
const RETAINED_ROUTES = new Map<string, Record<string, string>>([
  ["/", {}],
  ["/users/search", {}],
  ["/platform/audit", { domain: "platform", module: "audit" }],
  ["/finance/withdrawals", {}],
  ["/finance/recon", { domain: "finance", module: "recon" }],
  ["/service/sessions", { domain: "service", module: "sessions" }],
  ["/service/leaderboard", {}],
  ["/devices/orders", { domain: "devices", module: "orders" }],
]);
const PAGE_LIMIT = 5; // 含当前页；淘汰内容不关闭标签。
const loadRetained = () => import("../domain-views/registry").then(m => m.RetainedDomain);
// 会话核对期间就开始下载，首次打开少等一次往返。
if (typeof window !== "undefined") void loadRetained().catch(() => {});
const RetainedDomain = dynamic(loadRetained, { loading: DomainModuleLoading });
type Jump = { from: string; url: URL; replace?: boolean };

// React has changed Activity visibility by the layout phase. Update the address
// before the revealed page reconnects effects which read or replace location.
function CommitAddress({ jump }: { jump: Jump }) {
  useLayoutEffect(() => {
    if (jump.replace) history.replaceState(null, "", jump.url);
    else history.pushState(null, "", jump.url);
  }, [jump]);
  return null;
}

type RestoreScroll = () => void | (() => void);

export function PageTransition({ children, domains, denied, restoreScroll }: {
  children: React.ReactNode; domains: NavDomain[]; denied: boolean; restoreScroll: RestoreScroll;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  const { rememberedHrefs, canSeeHome } = useContext(ConsoleMenuContext);
  const [jump, setJump] = useState<Jump | null>(null);
  if (jump && pathname !== jump.from) setJump(null);
  useLayoutEffect(() => {
    if (!jump) return;
    // 连点回原页时 CommitAddress 已写回原网址；后退时由浏览器写回。两者都可能让 Next 的路径根本没变。
    if (jump.url.pathname === jump.from) { setJump(null); return; }
    const onPop = () => { if (location.pathname === jump.from) setJump(null); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [jump]);
  const active = jump?.url.pathname ?? pathname;
  const query = (jump?.url.searchParams ?? search).toString();
  const retained = !denied && RETAINED_ROUTES.has(active);
  const [recent, setRecent] = useState<string[]>([]);
  const open = recent.filter(path => path === active || rememberedHrefs?.has(path));
  if (retained && open.at(-1) !== active) {
    setRecent([...open.filter(path => path !== active), active].slice(-PAGE_LIMIT));
  } else if (!retained && open.length >= PAGE_LIMIT) {
    setRecent(open.slice(1 - PAGE_LIMIT));
  } else if (open.length !== recent.length) setRecent(open);

  useLayoutEffect(() => registerPageReveal((href, replace) => {
    const url = new URL(href, location.origin);
    if (active === url.pathname || !open.includes(url.pathname) || rememberedHrefs?.get(url.pathname) !== href) return false;
    flushSync(() => setJump({ from: pathname, url, replace }));
    return true;
  }));

  return <>
    {jump && <CommitAddress jump={jump} />}
    {[...RETAINED_ROUTES].map(([path, segments]) => open.includes(path) && <PageSlot key={path} path={path} segments={segments} canSeeHome={canSeeHome} restoreScroll={restoreScroll}
      menu={findByPath(path, domains)?.l2} query={active === path ? query : null} />)}
    {!retained && <PageTransitionInner key={pathname}>{children}</PageTransitionInner>}
  </>;
}

// Don't retain Next's children: the layout router follows the latest RSC tree.
// Each slot instead owns the same domain entry point and its navigation hooks.
const PageSlot = memo(function PageSlot({ path, segments, query, menu, canSeeHome, restoreScroll }: {
  path: string; segments: Record<string, string>; query: string | null; menu?: NavL2; canSeeHome: boolean; restoreScroll: RestoreScroll;
}) {
  const visible = query !== null;
  const traversal = useRef(false);
  useLayoutEffect(() => {
    traversal.current = false;
    if (!visible) return;
    const onPop = () => { traversal.current = location.pathname === path && new URLSearchParams(location.search).toString() !== query; };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [path, query, visible]);
  const [visit, setVisit] = useState({ visible, query: query ?? "", revision: 0 });
  if (visible !== visit.visible || (visible && visit.query !== query)) {
    // In-page filters already replaced the URL. A different incoming URL
    // must initialize the page afresh, not let old filters write themselves back.
    const incoming = visible && visit.query !== query && (!visit.visible || traversal.current || new URLSearchParams(location.search).toString() !== query);
    setVisit({ visible, query: query ?? visit.query, revision: visit.revision + Number(incoming) });
  }
  const shownRevision = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!visible) return;
    if (shownRevision.current === visit.revision) return restoreScroll();
    shownRevision.current = visit.revision;
  }, [visible, visit.revision, restoreScroll]);
  const params = useMemo(() => new URLSearchParams(visit.query), [visit.query]);
  const page = useMemo(() => (
    <ConsoleMenuContext value={{ current: menu, canSeeHome }}>
      <PageTransitionInner key={visit.revision}>
        <DomainModuleBoundary><RetainedDomain path={path} /></DomainModuleBoundary>
      </PageTransitionInner>
    </ConsoleMenuContext>
  ), [menu, canSeeHome, path, visit.revision]);
  return <Activity mode={visible ? "visible" : "hidden"}>
    <PathnameContext value={path}>
      <SearchParamsContext value={params}>
        <PathParamsContext value={segments}>
          <NavigationPromisesContext value={null}>{page}</NavigationPromisesContext>
        </PathParamsContext>
      </SearchParamsContext>
    </PathnameContext>
  </Activity>;
});

function PageTransitionInner({ children }: { children: React.ReactNode }) {
  const prefersReduced = useReducedMotion();
  const [entered, setEntered] = useState(false);
  if (prefersReduced) return <>{children}</>;
  return (
    <motion.div
      data-page-entering={entered ? undefined : ""}
      onAnimationComplete={() => setEntered(true)}
      initial={entered ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] as const }}
    >
      {children}
    </motion.div>
  );
}

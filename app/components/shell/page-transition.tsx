"use client";

import { Activity, memo, useContext, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { motion, useReducedMotion } from "framer-motion";
import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import { PathnameContext, PathParamsContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { findByPath, type NavDomain, type NavL2 } from "@/lib/nav/console-nav";
import { DomainModuleBoundary, DomainModuleLoading } from "../domain-views/domain-module-state";
import { ConsoleMenuContext } from "./console-menu";

const PILOTS = ["/users/search", "/finance/withdrawals", "/service/sessions"];
const RETAINED_PAGE_LIMIT = 3; // Includes the visible pilot, independent of the tab limit.
const RetainedDomain = dynamic(() => import("../domain-views/registry").then(m => m.RetainedDomain), { loading: DomainModuleLoading });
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

export function PageTransition({ children, reveal, domains, denied }: {
  children: React.ReactNode; domains: NavDomain[]; denied: boolean;
  reveal: RefObject<((href: string, replace?: boolean) => boolean) | null>;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  const { rememberedHrefs, canSeeHome } = useContext(ConsoleMenuContext);
  const [jump, setJump] = useState<Jump | null>(null);
  if (jump && pathname !== jump.from) setJump(null);
  const active = jump?.url.pathname ?? pathname;
  const query = (jump?.url.searchParams ?? search).toString();
  const pilot = !denied && PILOTS.includes(active);
  const [recent, setRecent] = useState<string[]>([]);
  const open = recent.filter(path => path === active || rememberedHrefs?.has(path));
  if (pilot && open.at(-1) !== active) {
    setRecent([...open.filter(path => path !== active), active].slice(-RETAINED_PAGE_LIMIT));
  } else if (open.length !== recent.length) setRecent(open);

  useImperativeHandle(reveal, () => (href, replace) => {
    const url = new URL(href, location.origin);
    if (jump || !open.includes(url.pathname) || rememberedHrefs?.get(url.pathname) !== href) return false;
    flushSync(() => setJump({ from: pathname, url, replace }));
    return true;
  });

  return <>
    {jump && <CommitAddress jump={jump} />}
    {PILOTS.map(path => open.includes(path) && <PageSlot key={path} path={path} canSeeHome={canSeeHome}
      menu={findByPath(path, domains)?.l2} query={active === path ? query : null} />)}
    {!pilot && <PageTransitionInner key={pathname}>{children}</PageTransitionInner>}
  </>;
}

// Don't retain Next's children: the layout router follows the latest RSC tree.
// Each slot instead owns the same domain entry point and its navigation hooks.
const PageSlot = memo(function PageSlot({ path, query, menu, canSeeHome }: {
  path: string; query: string | null; menu?: NavL2; canSeeHome: boolean;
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
  const params = useMemo(() => new URLSearchParams(visit.query), [visit.query]);
  const segments = useMemo(() => path === "/service/sessions" ? { domain: "service", module: "sessions" } : {}, [path]);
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
        <PathParamsContext value={segments}>{page}</PathParamsContext>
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

"use client";

import { createContext, useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { SHELL_REFRESH_EVENT } from "@/lib/admin/shell-reads";
import { limitOverviewReads } from "@/lib/admin/overview-read-scheduling";
import { LayoutGrid } from "lucide-react";
import { canAccessResolvedPath, CONSOLE_NAV, findByPath, type NavDomain } from "@/lib/nav/console-nav";
import { pageNavigation, requestPageDeparture, requestPageRefresh } from "@/lib/nav/leave-navigation";
import {
  detailTabType, ROBOT_PENDING_PATH, tabPath, tabUserCode, updatePageTabRecord, usePageTabRecord, type PageTabRecord,
} from "@/lib/nav/page-tab-record";
import { TEAM_TITLES } from "@/lib/nav/team-analysis";
import { useUI } from "@/lib/store/ui";
import { DOMAIN_TONE } from "@/app/components/rd/tone";
import { PAGE_TABS_TEXT, type PageTabItem, type PageTabOutcome, type PageTabsProps } from "./page-tabs";
import { usePageTabScroll } from "./use-page-tab-scroll";

const LIMIT = 10;
const NO_ENTRIES: PageTabRecord[] = [];
const HOME_LABEL = "今日概览";

type View = { adminId: number; href: string; key?: string; previousKey?: string };
let view: View | undefined;
let pendingNavigation: { adminId: number; sourceHref: string; target: string; remove: string[]; finish: (outcome: PageTabOutcome) => void } | undefined;

const address = () => window.location.pathname + window.location.search + window.location.hash;

export function isPageTabPath(path: string) {
  return path === "/" || path === ROBOT_PENDING_PATH || !!detailTabType(path) || !!findByPath(path);
}

function domainInfo(domain: NavDomain) {
  return { domainName: domain.name, icon: domain.icon, tone: DOMAIN_TONE[domain.code] ?? "system" };
}

function describe(path: string, domains: NavDomain[]) {
  if (path === "/") return { label: HOME_LABEL, domainName: HOME_LABEL, icon: LayoutGrid, tone: "system" as const };
  const kind = detailTabType(path);
  if (kind || path === ROBOT_PENDING_PATH) {
    const code = kind === "customer" || kind === "customerTeam" ? "M" : "C";
    const domain = domains.find(item => item.code === code) ?? CONSOLE_NAV.find(item => item.code === code)!;
    const label = {
      user: PAGE_TABS_TEXT.userDetail,
      customer: PAGE_TABS_TEXT.customerProfile,
      robot: PAGE_TABS_TEXT.robotDetail,
      ...TEAM_TITLES,
    };
    return { label: kind ? label[kind] : PAGE_TABS_TEXT.robotPending, ...domainInfo(domain) };
  }
  const match = findByPath(path, domains) ?? findByPath(path);
  if (match) return { label: match.l2.name, ...domainInfo(match.domain) };
}

function codeFor(entry: PageTabRecord) {
  const path = tabPath(entry.href);
  const kind = detailTabType(path);
  if (!kind) return;
  const routeCode = tabUserCode(path.split("/").at(kind === "userTeam" ? -2 : -1));
  return (entry.read === "ready" ? entry.code : undefined) ?? routeCode ?? entry.lastCode;
}

function notify(title: string) {
  useUI.getState().pushToast({ kind: "info", title, oneLine: true });
}

function enforceLimit(entries: PageTabRecord[], landingPath: string | null, current?: string, previous?: string) {
  const counted = entries.filter(entry => entry.key !== landingPath && !entry.revoked
    && entry.read !== "loading" && entry.read !== "denied");
  const overflow = counted.length - LIMIT;
  if (overflow <= 0) return entries;
  const evicted = counted.filter(entry => entry.key !== current && entry.key !== previous)
    .sort((a, b) => a.seen - b.seen).slice(0, overflow);
  if (!evicted.length) return entries;
  const first = evicted[0];
  const code = codeFor(first);
  notify(PAGE_TABS_TEXT.limitClosed(code ? `${first.label} · ${code}` : first.label));
  return entries.filter(entry => !evicted.includes(entry));
}

function tabAllowed(path: string, domains: NavDomain[], canSeeHome: boolean) {
  if (path === "/") return canSeeHome;
  if (detailTabType(path) || path === ROBOT_PENDING_PATH) return canAccessResolvedPath(domains, path);
  return !!findByPath(path, domains);
}

export type DetailTabRead = { state: "loading" | "error" | "denied" }
  | { state: "ready"; objectId: string; code?: string; nickname?: string };

export const PageTabDetailRead = createContext<(path: string, result: DetailTabRead) => void>(() => {});

export function usePageTabs({
  adminId, pathname, domains, landingPath, canSeeHome, denied, main,
}: {
  adminId?: number; pathname: string; domains: NavDomain[]; landingPath: string | null;
  canSeeHome: boolean; denied: boolean; main: RefObject<HTMLElement | null>;
}) {
  const router = useRouter();
  const entries = usePageTabRecord(state => adminId !== undefined && state.account?.adminId === adminId ? state.account.entries : NO_ENTRIES);
  const [reloadRevision, setReloadRevision] = useState(0);
  const [reopening, setReopening] = useState<string>();
  const currentAddress = useRef<{
    adminId: number; key: string; href: string; scroll?: number; visit: number;
  } | undefined>(undefined);
  const [visit, setVisit] = useState(0);
  const scroll = usePageTabScroll(main, currentAddress, adminId, visit, reloadRevision, () => setReopening(undefined));
  const latest = useRef({ adminId, pathname, domains, landingPath, canSeeHome, denied });
  latest.current = { adminId, pathname, domains, landingPath, canSeeHome, denied };

  function syncAddress() {
    const { adminId, pathname, domains, landingPath, canSeeHome, denied } = latest.current;
    if (adminId === undefined || tabPath(window.location.pathname) !== pathname) return;
    const href = address();
    const previous = view?.adminId === adminId ? view : undefined;
    const entering = previous?.key === undefined || tabPath(previous.href) !== pathname;
    if (entering) scroll.remember(false);
    if (pendingNavigation && pendingNavigation.adminId !== adminId) {
      pendingNavigation.finish("cancelled");
      pendingNavigation = undefined;
    }
    const operation = pendingNavigation?.sourceHref !== href ? pendingNavigation : undefined;
    if (operation) pendingNavigation = undefined;

    updatePageTabRecord(adminId, (old) => {
      let next = operation?.target === pathname ? old.filter(item => !operation.remove.includes(item.key)) : old;
      const revoked: string[] = [];
      next = next.flatMap<PageTabRecord>(entry => {
        const path = tabPath(entry.href);
        const isCurrent = path === pathname;
        if (entry.read === "denied" && !isCurrent) return [];
        const accessible = tabAllowed(path, domains, canSeeHome || landingPath === "/") && !(isCurrent && denied);
        if (accessible) {
          const label = describe(path, domains)?.label ?? entry.label;
          return [{ ...entry, label, revoked: undefined }];
        }
        if (isCurrent && !(path === "/" && !canSeeHome)) return [{ ...entry, revoked: true, nickname: undefined, code: undefined, lastCode: undefined }];
        if (!entry.revoked && !isCurrent) revoked.push(entry.label);
        return [];
      });
      const firstRevoked = revoked[0];
      if (firstRevoked) notify(revoked.length === 1
        ? PAGE_TABS_TEXT.revoked(firstRevoked) : PAGE_TABS_TEXT.revokedMany(firstRevoked, revoked.length));

      // Keep a fixed tab in the record at its original position when it is later demoted.
      if (landingPath && !next.some(entry => entry.key === landingPath)) {
        const page = describe(landingPath, domains);
        if (page) next.unshift({ key: landingPath, href: landingPath, label: page.label, seen: 0 });
      }

      let current = next.find(entry => tabPath(entry.href) === pathname)
        ?? next.find(entry => entry.key === pathname || entry.detailAliases?.includes(pathname));
      const page = !denied && landingPath && tabAllowed(pathname, domains, canSeeHome || landingPath === "/") ? describe(pathname, domains) : undefined;
      if (current && !entering && current.href !== href) {
        current.href = href;
        current.scroll = undefined;
      } else if (page && entering) {
        const seen = Math.max(Date.now(), ...next.map(entry => entry.seen + 1));
        if (!current) {
          current = { key: pathname, href, label: page.label, seen, read: detailTabType(pathname) ? "loading" : undefined };
          next.push(current);
        } else {
          if (current.href !== href) current.scroll = undefined;
          current.href = href;
          current.seen = seen;
          if (detailTabType(pathname)) {
            current.code = undefined;
            current.nickname = undefined;
          }
        }
      }
      const previousKey = entering ? previous?.key : previous?.previousKey;
      view = { adminId, href, key: current?.key, previousKey };
      const active = currentAddress.current;
      if (current && (!active || active.adminId !== adminId || entering)) {
        currentAddress.current = { adminId, key: current.key, href, scroll: current.scroll, visit: (active?.visit ?? 0) + 1 };
        setVisit(currentAddress.current.visit);
      } else if (current && active) {
        active.key = current.key;
        active.href = href;
      } else {
        currentAddress.current = undefined;
      }
      return enforceLimit(next, landingPath, current?.key, previousKey);
    });
    operation?.finish(operation.target === pathname ? "done" : "cancelled");
  }

  const sync = useRef(syncAddress);
  sync.current = syncAddress;
  useLayoutEffect(() => {
    if (adminId === undefined) {
      scroll.remember(false);
      // Each route owns a shell instance. Its bootstrap gate can mount between
      // the source's approved close and the destination's confirmed session.
      if (!usePageTabRecord.getState().account) {
        view = undefined;
        pendingNavigation?.finish("cancelled");
        pendingNavigation = undefined;
      }
      currentAddress.current = undefined;
      return;
    }
    sync.current();
  }, [adminId, pathname, domains, landingPath, canSeeHome, denied]);

  // Warm only the empty C1 route for an open, authorized tab. Its data still loads on entry.
  const warmC1 = !denied && (pathname === "/" || pathname === "/users/search")
    && entries.some(tab => tab.href === "/users/search" && !tab.revoked)
    && tabAllowed("/users/search", domains, canSeeHome);
  useLayoutEffect(() => {
    if (warmC1) router.prefetch("/users/search");
  }, [adminId, pathname, router, warmC1]);
  useLayoutEffect(() => {
    if (warmC1 && pathname === "/") {
      return limitOverviewReads(() => pendingNavigation?.adminId === adminId && pendingNavigation?.target === "/users/search");
    }
  }, [adminId, pathname, warmC1]);

  useLayoutEffect(() => {
    const onAddress = (event: Event) => {
      // 在 Next 确认前退回来源，pathname 不一定会变化，仍需结束这次导航。
      if (event.type === "popstate" && pendingNavigation?.sourceHref === address()) {
        pendingNavigation.finish("cancelled");
        pendingNavigation = undefined;
      }
      sync.current();
    };
    const events = ["nexion-address-changed", "popstate", "hashchange"];
    for (const event of events) window.addEventListener(event, onAddress);
    return () => { for (const event of events) window.removeEventListener(event, onAddress); };
  }, []);

  function reportDetail(readPath: string, read: DetailTabRead) {
    const { adminId, landingPath } = latest.current;
    const active = view;
    if (adminId === undefined || active?.adminId !== adminId || tabPath(active.href) !== readPath || !detailTabType(readPath)) return;
    updatePageTabRecord(adminId, entries => {
      const current = entries.find(entry => entry.key === active.key);
      if (!current || current.revoked) return entries;
      let next = entries;
      let target = current;
      if (read.state === "ready") {
        const kind = detailTabType(readPath);
        const match = entries.find(entry => entry !== current && detailTabType(tabPath(entry.href)) === kind && entry.objectId === read.objectId);
        if (match) {
          next = entries.filter(entry => entry !== current);
          target = match;
        }
      }
      const code = read.state === "ready" ? tabUserCode(read.code) : undefined;
      const updated: PageTabRecord = {
        ...target, href: current.href, seen: current.seen, scroll: current.scroll, read: read.state,
        detailAliases: target === current ? current.detailAliases : [...new Set([
          ...target.detailAliases ?? [], tabPath(target.href),
          ...current.detailAliases ?? [], tabPath(current.href),
        ])],
        objectId: read.state === "ready" ? read.objectId : current.objectId,
        code,
        lastCode: read.state === "denied" ? undefined : code ?? target.lastCode,
        nickname: read.state === "ready" ? read.nickname : undefined,
      };
      view = { ...active, key: updated.key };
      if (currentAddress.current) currentAddress.current.key = updated.key;
      return enforceLimit(next.map(entry => entry === target ? updated : entry), landingPath, updated.key, active.previousKey);
    });
  }
  const report = useRef(reportDetail);
  report.current = reportDetail;
  const detailRead = useCallback((path: string, result: DetailTabRead) => report.current(path, result), []);

  const tabs = entries.flatMap((entry): PageTabItem[] => {
    const page = describe(tabPath(entry.href), domains);
    if (!page) return [];
    return [{ ...page, key: entry.key, href: entry.href, label: entry.label,
      code: codeFor(entry), nickname: entry.nickname, pinned: entry.key === landingPath, busy: entry.key === reopening }];
  });
  const fixed = tabs.find(tab => tab.pinned);
  const ordered = fixed ? [fixed, ...tabs.filter(tab => tab !== fixed)] : tabs;
  const currentKey = tabs.find(tab => tabPath(tab.href) === pathname)?.key;
  const closable = ordered.filter(tab => !tab.pinned).map(tab => tab.key);
  const navigate = (target: PageTabItem, remove: string[] = []): Promise<PageTabOutcome> => {
    if (adminId === undefined) return Promise.resolve("cancelled");
    const sourceHref = address();
    if (sourceHref === target.href) return Promise.resolve("done");
    return new Promise(finish => {
      requestPageDeparture(replace => {
        scroll.remember();
        pendingNavigation?.finish("cancelled");
        pendingNavigation = { adminId, sourceHref, target: tabPath(target.href), remove, finish };
        if (warmC1 && remove.length === 0 && sourceHref === "/users/search" && target.href === "/") {
          router.prefetch("/users/search");
        }
        pageNavigation(router, target.href)(replace);
      }, "leave", () => finish("cancelled"));
    });
  };

  const close = (remove: string[], target?: PageTabItem): Promise<PageTabOutcome> => {
    if (adminId === undefined || !remove.length) return Promise.resolve("cancelled");
    if (!currentKey || !remove.includes(currentKey)) {
      updatePageTabRecord(adminId, entries => entries.filter(entry => !remove.includes(entry.key)));
      return Promise.resolve("done");
    }
    return target ? navigate(target, remove) : Promise.resolve("cancelled");
  };

  const props: PageTabsProps = {
    tabs: ordered, currentKey,
    onOpen: key => {
      const tab = ordered.find(item => item.key === key);
      return tab ? navigate(tab) : Promise.resolve("cancelled");
    },
    onClose: key => {
      const index = ordered.findIndex(tab => tab.key === key && !tab.pinned);
      return index < 0 ? Promise.resolve("cancelled") : close([key], ordered[index + 1] ?? ordered[index - 1]);
    },
    onCloseOthers: key => close(closable.filter(item => item !== key), ordered.find(tab => tab.key === key)),
    onCloseRight: key => close(ordered.slice(ordered.findIndex(tab => tab.key === key) + 1).filter(tab => !tab.pinned).map(tab => tab.key), ordered.find(tab => tab.key === key)),
    onCloseAll: () => close(closable, fixed),
    onRefresh: key => {
      if (key !== currentKey) return Promise.resolve("cancelled");
      return new Promise(finish => {
        requestPageRefresh(() => {
          scroll.remember();
          if (currentAddress.current) currentAddress.current.scroll = main.current?.scrollTop;
          window.dispatchEvent(new Event(SHELL_REFRESH_EVENT));
          setReopening(key);
          setReloadRevision(old => old + 1);
          finish("done");
        }, () => finish("cancelled"));
      });
    },
  };
  return { props, reloadRevision, detailRead, restoreRetained: scroll.restoreRetained, rememberedHrefs: new Map(tabs.map(tab => [tabPath(tab.href), tab.href])) };
}

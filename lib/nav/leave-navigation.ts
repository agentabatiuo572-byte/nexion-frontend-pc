type PageRouter = { push: (path: string) => void; replace: (path: string) => void };
export type PageNavigation = (replace?: boolean) => void;
export type PageDeparture = (() => void) & { cancel?: () => void };
export function cancelPageDeparture(resume?: PageDeparture | null) {
  resume?.cancel?.();
}

export function departureAfterSave(resume?: PageDeparture | null) {
  const take = () => {
    const departure = resume;
    resume = undefined;
    return departure;
  };
  return {
    complete: () => take()?.(),
    cancel: () => cancelPageDeparture(take()),
  };
}
/** 离开确认按触发写：导航离开写「放弃改动并离开」，刷新写「放弃改动并刷新」（OP-29 增补）。 */
export type LeaveIntent = "leave" | "refresh";
type NavigationGuard = (navigate: PageNavigation, intent?: LeaveIntent, cancel?: () => void) => void;

let guard: { ask: NavigationGuard; modalBlocksNavigation: () => boolean } | undefined;

/** In-page navigation can use the same confirmation as a captured link click. */
export function registerNavigationGuard(ask: NavigationGuard, modalBlocksNavigation: () => boolean) {
  guard = { ask, modalBlocksNavigation };
  return () => { guard = undefined; };
}

export function isPageNavigationBlockedByModal() {
  return guard?.modalBlocksNavigation() ?? false;
}

/** Guards can allow a navigation request without allowing another modal to open (PG-38). */
export function isCommandPaletteBlockedByModal() {
  return !!document.querySelector('dialog:modal, [aria-modal="true"]:not([data-state="closed"]), [data-slot="dialog-content"][data-state="open"]');
}

// 命令面板、标签和被离开保护拦下的链接，都在放行后才尝试显示保留页。
let reveal: ((href: string, replace?: boolean) => boolean) | undefined;

export function registerPageReveal(handler: NonNullable<typeof reveal>) {
  reveal = handler;
  return () => { reveal = undefined; };
}

export function revealPage(href: string, replace?: boolean) {
  return reveal?.(href, replace) ?? false;
}

export function pageNavigation(router: PageRouter, path: string): PageNavigation {
  return (replace) => {
    if (revealPage(path, replace)) return;
    if (replace) router.replace(path);
    else router.push(path);
  };
}

/** 标签菜单「刷新」：有未保存修改时先走这页的离开确认，用刷新的说法（OP-29、OP-30）。 */
export function requestPageRefresh(refresh: () => void, cancel?: () => void) {
  requestPageDeparture(() => refresh(), "refresh", cancel);
}

export function requestPageDeparture(navigate: PageNavigation, intent: LeaveIntent, cancel?: () => void) {
  if (!guard) { navigate(); return; }
  let pending = true;
  guard.ask(replace => {
    if (!pending) return;
    pending = false;
    navigate(replace);
  }, intent, () => {
    if (!pending) return;
    pending = false;
    cancel?.();
  });
}

export function requestPageNavigation(path: string, router: PageRouter) {
  if (new URL(path, window.location.href).href === window.location.href) return;
  const navigate = pageNavigation(router, path);
  requestPageDeparture(navigate, "leave");
}

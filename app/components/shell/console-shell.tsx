"use client";

/**
 * ConsoleShell — 后台框架外壳(唯一 client 边界)。
 * CSS Grid:[侧栏跨两行 | 顶栏 / 主区]。主区独立滚动。
 *
 * mounted 门控:后台权限不从 localStorage 恢复,每次挂载先向服务端 session 端点校验。
 * 服务端会话确认前只渲染校验壳,避免登录框或默认角色后台闪现。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast, useUI } from "@/lib/store/ui";
import { usePathname, useRouter } from "next/navigation";
import { ShieldOff } from "lucide-react";
import { ADMIN_SESSION_REFRESH_EVENT, currentAdminSession, recordAdminActivity, AdminActivityIdentityChangedError, type LoginResult } from "@/lib/admin/auth-client";
import { createAdminActivityTracker } from "@/lib/admin/admin-activity";
import { AdminAuthEpochChangedError, adminAuthLifecycleEpoch, installAdminAuthFetchLifecycle } from "@/lib/admin/auth-lifecycle";
import { adminShellSessionKey } from "@/lib/admin/shell-authorities";
import { permName } from "@/lib/admin/rbac-labels";
import { missingPermissionText, PERMISSION_DENIED_EVENT, PERMISSION_DENIED_TEXT } from "@/lib/admin/operation-confirm-error";
import { displayAdminError } from "@/lib/admin/error-messages";
import { requestAdminLogout } from "@/lib/admin/logout-request";
import { ADMIN_SESSION_EXPIRED_EVENT, resetAdminSession } from "@/lib/admin/auth-session";
import { B0_SUPPORT_TODO_PATH, b0Blocks, b0HasAnyBlock } from "@/lib/admin/b0-access";
import { B5_PATH } from "@/lib/admin/risk-feed";
import { canAccessResolvedPath, defaultConsolePath, effectiveMenuPageName, findByPath, isRedesignedPath, resolveVisibleDomains, staticMenuPageName } from "@/lib/nav/console-nav";
import { teamPageName } from "@/lib/nav/team-analysis";
import { useAdminTheme } from "@/app/components/rd/theme-switch";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { useAdminUi, useSidebarGroups } from "@/lib/store/admin-ui";
import { Sidebar } from "./sidebar";
import { TopBar } from "./topbar";
import { PageTransition } from "./page-transition";
import { PageTabs } from "./page-tabs";
import { isPageTabPath, PageTabDetailRead, usePageTabs } from "./use-page-tabs";
import { ConsoleMenuContext } from "./console-menu";
import { tabPath } from "@/lib/nav/page-tab-record";
import { LoginGate } from "./login-entry";
import { ServicePendingCount, useServicePendingCount } from "./use-service-badges";
import { Button } from "@/app/components/rd/button";
import { RdPage } from "@/app/components/rd/surface";
import { readShellCalendar, readShellFlags, SHELL_REFRESH_EVENT } from "@/lib/admin/shell-reads";
import { businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";

const SESSION_REFRESH_MS = 60_000;
type AdminBootstrapState = "checking" | "authenticated" | "anonymous" | "error";

/** 这一页里服务端已确认、还没退出的会话。 */
function confirmedSessionOpen() {
  const auth = useAdminAuth.getState();
  return auth.sessionResolution === "authenticated" && auth.isAuthenticated && !!auth.session && !auth.logoutPending && !auth.logoutUnknown;
}

installAdminAuthFetchLifecycle(resetAdminSession);

function AdminLogoutGate() {
  return (
    <div
      aria-busy="true"
      className="rd-gate"
    >
      正在安全退出…
    </div>
  );
}

function AdminRouteRedirectGate() {
  return (
    <div
      aria-busy="true"
      className="rd-gate"
    >
      正在进入有权限的页面…
    </div>
  );
}

function AdminSessionBootstrapGate() {
  return (
    <div
      aria-busy="true"
      className="rd-gate"
    >
      正在验证登录状态…
    </div>
  );
}

function AdminSessionRecoveryGate({ onRetry, onLogout, noAccess = false, error }: { onRetry: () => void; onLogout?: () => void; noAccess?: boolean; error?: string }) {
  return (
    <div
      role="alert"
      className="rd-gate rd-gate-recovery"
    >
      <strong>{noAccess ? "当前账号没有可访问的后台页面" : "登录状态校验失败"}</strong>
      <span>{error || (noAccess ? "请刷新权限，或退出后切换账号。" : "暂时无法确认登录状态，请重试。")}</span>
      <Button variant="primary" onClick={onRetry}>{noAccess ? "刷新权限" : "重新校验"}</Button>
      {onLogout && <Button variant="ghost" onClick={onLogout}>退出登录</Button>}
    </div>
  );
}

/** 直接打开无权页面时主区显示这个，外壳和菜单都还在（PG-22、CP-73）。业务内容不挂载，也就不发请求。 */
function AdminNoAccessPage({ pathname, landingPath, pageName }: { pathname: string; landingPath: string; pageName?: string }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => titleRef.current?.focus(), [pathname]);
  return (
    <RdPage>
      <div className="rd-no-access">
        <span className="rd-no-access-icon"><ShieldOff size={20} aria-hidden /></span>
        <h1 ref={titleRef} tabIndex={-1}>没有这个页面的查看权限</h1>
        <p>{pathname === "/content/trust" ? missingPermissionText(permName("content_i4_read"))
          : pathname === "/content/disclosures" ? `缺「${permName("content_i5_read")}」或「${permName("content_legal_terms_read")}」权限，开通其中一项即可查看，请联系超级管理员。`
          : <>你的账号没有开通{pageName ? `「${pageName}」` : "这个页面"}，要用这页请联系超级管理员。</>}</p>
        <Link className="rd-btn" data-variant="primary" data-size="md" href={landingPath} prefetch={false}><span className="rd-btn-face">返回有权限的页面</span></Link>
      </div>
    </RdPage>
  );
}

/** 确认框收到 403 后框已关，权限读回一变外壳里面还会重挂，所以提示单独放（OP-81、OP-132）。 */
function PermissionDeniedToast() {
  useEffect(() => {
    const onDenied = (event: Event) => {
      if (event instanceof CustomEvent && event.detail?.silent === true) return;
      useUI.getState().dismissTimedToasts();
      const detail = event instanceof CustomEvent && typeof event.detail === "string" ? event.detail : undefined;
      // 读取时被拒、这一页整页换成无权限页的（事件带的就是当前页）：页面已经写了没有权限，不再弹同一句（DT-12）。
      if (detail === window.location.pathname) return;
      // 写操作被拒时显示调用方提供的权限说明或原因；路径仍使用通用提示。
      toast.warn(detail && !detail.startsWith("/") ? displayAdminError(detail) : PERMISSION_DENIED_TEXT);
    };
    window.addEventListener(PERMISSION_DENIED_EVENT, onDenied);
    return () => window.removeEventListener(PERMISSION_DENIED_EVENT, onDenied);
  }, []);
  return null;
}


/** 只有后台页面挂外壳（会话校验、续会话和外壳的读取都在里面）；404 等非后台路径原样透传。 */
export function ConsoleShell({ children }: { children: React.ReactNode }) {
  const path = tabPath(usePathname() ?? "/");
  if (!isPageTabPath(path)) return <>{children}</>;
  return <ConsoleShellFrame>{children}</ConsoleShellFrame>;
}

function ConsoleShellFrame({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  const [bootstrapState, setBootstrapState] = useState<AdminBootstrapState>("checking");
  const bootstrapStateRef = useRef(bootstrapState);
  bootstrapStateRef.current = bootstrapState;
  const [narrow, setNarrow] = useState(false);
  const bootstrapAttemptRef = useRef(0);
  const bootstrapReadRef = useRef<{ epoch: number } | null>(null);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const onSessionExpired = () => useAdminAuth.getState().beginLogout();
    window.addEventListener(ADMIN_SESSION_EXPIRED_EVENT, onSessionExpired);
    return () => window.removeEventListener(ADMIN_SESSION_EXPIRED_EVENT, onSessionExpired);
  }, []);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 640px)");
    const update = () => setNarrow(media.matches);
    update(); media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const pathname = tabPath(usePathname() ?? "/");
  const router = useRouter();

  const isAuthenticated = useAdminAuth((s) => s.isAuthenticated);
  const authRole = useAdminAuth((s) => s.role);
  const session = useAdminAuth((s) => s.session);
  const sessionResolution = useAdminAuth((s) => s.sessionResolution);
  const authEpoch = useAdminAuth((s) => s.authEpoch);
  const [readDenied, setReadDenied] = useState<{ pathname: string; authEpoch: number }>();
  // 外壳不随切页重挂：每进一页都重新读，读取被拒只留在当次进入的那一页。
  useEffect(() => setReadDenied(undefined), [pathname]);
  const logoutPending = useAdminAuth((s) => s.logoutPending);
  const logoutUnknown = useAdminAuth((s) => s.logoutUnknown);
  const logoutError = useAdminAuth((s) => s.logoutError);
  const signIn = useAdminAuth((s) => s.signIn);
  const signOut = useAdminAuth((s) => s.signOut);
  const authorities = session?.authorities ?? [];
  const sessionKey = adminShellSessionKey(session, authEpoch);
  // 登录后按这个账号记住的主题切换；登录前用本机最近一次的选择。
  useAdminTheme(session?.adminId);
  const observedAuthEpochRef = useRef(authEpoch);
  const [justLoggedIn, setJustLoggedIn] = useState(false);
  const enterAfterLogin = () => {
    setJustLoggedIn(true);
    setBootstrapState("authenticated");
  };

  const confirmAdminSession = useCallback((auth: LoginResult) => {
    const { authEpoch: confirmedEpoch } = useAdminAuth.getState();
    signIn(auth);
    if (auth.session.authorities.includes("overview_b5_read")) {
      setReadDenied(denial => denial?.pathname === B5_PATH && denial.authEpoch === confirmedEpoch ? undefined : denial);
    }
  }, [signIn]);

  /**
   * background：切页时的再确认。外壳正显示已确认的后台时不换成校验门：会话没了去登录门，读取出错时保留当前界面
   * （和 60 秒刷新一样，页面上的草稿不被卸掉，接口仍由服务端把关）。外壳不在已登录状态时照常走校验门。
   */
  const restoreAdminSession = useCallback(async (signal?: AbortSignal, background = false) => {
    if (useAdminAuth.getState().logoutPending) return;
    const attempt = ++bootstrapAttemptRef.current;
    const read = { epoch: adminAuthLifecycleEpoch() };
    bootstrapReadRef.current = read;
    const quiet = background && bootstrapStateRef.current === "authenticated" && confirmedSessionOpen();
    if (!quiet) setBootstrapState("checking");
    try {
      const auth = await currentAdminSession({ signal });
      if (signal?.aborted || attempt !== bootstrapAttemptRef.current) return;
      if (read.epoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
      bootstrapReadRef.current = null;
      if (auth) {
        confirmAdminSession(auth);
        setBootstrapState("authenticated");
      } else {
        // 页面接口 401 已经开始退出：由退出那条路径交给登录门，这里不提前清掉退出状态。
        if (quiet && useAdminAuth.getState().logoutPending) return;
        signOut(useAdminAuth.getState().logoutUnknown);
        setBootstrapState("anonymous");
      }
    } catch (error) {
      if (signal?.aborted || attempt !== bootstrapAttemptRef.current) return;
      if (useAdminAuth.getState().logoutPending || (quiet && !(error instanceof AdminAuthEpochChangedError))) return;
      // Do not turn transport failures or malformed 200s into an anonymous
      // session. Protected content and the login form both stay closed.
      setBootstrapState("error");
    } finally {
      if (bootstrapReadRef.current === read) bootstrapReadRef.current = null;
    }
  }, [confirmAdminSession, signOut]);

  async function logoutWithoutAccess(): Promise<void> {
    const auth = useAdminAuth.getState();
    if (auth.logoutPending) return;
    auth.beginLogout();
    try {
      await requestAdminLogout();
      signOut(true);
    } catch {
      auth.beginLogoutVerification();
      try {
        const verified = await currentAdminSession();
        if (verified) {
          auth.cancelLogout(verified);
          setBootstrapState("authenticated");
        } else signOut(true);
      } catch {
        auth.failLogoutUnknown("退出结果暂无法确认，请重新校验登录状态。");
      }
    }
  }

  useEffect(() => {
    if (!mounted) return;
    const invalidate = () => void restoreAdminSession();
    window.addEventListener("support-scope-invalidated", invalidate);
    return () => window.removeEventListener("support-scope-invalidated", invalidate);
  }, [mounted, restoreAdminSession]);

  useEffect(() => {
    if (!logoutPending) return;
    // 取消退出后，退出前的切页校验也不能再把当前页切到错误门。
    bootstrapAttemptRef.current += 1;
    bootstrapReadRef.current = null;
  }, [logoutPending]);

  useEffect(() => {
    if (observedAuthEpochRef.current === authEpoch) return;
    observedAuthEpochRef.current = authEpoch;
    if (sessionResolution === "anonymous") {
      bootstrapAttemptRef.current += 1;
      bootstrapReadRef.current = null;
      setBootstrapState("anonymous");
      return;
    }
    const read = bootstrapReadRef.current;
    if (read && read.epoch !== adminAuthLifecycleEpoch()) void restoreAdminSession();
  }, [authEpoch, restoreAdminSession, sessionResolution]);

  useEffect(() => {
    if (!mounted) return;
    const controller = new AbortController();
    window.localStorage.removeItem("nexion-admin-auth-v2");
    // 清理退役的本地业务态;平台配置、券、奖励、审计不得从浏览器持久层恢复。
    window.localStorage.removeItem("nexion-admin-platform-v1");
    // 每次切页（含浏览器后退、前进）再确认一次会话；首次进入和校验门开着时照常挡住。
    void restoreAdminSession(controller.signal, true);
    return () => {
      controller.abort();
      bootstrapAttemptRef.current += 1;
    };
  }, [mounted, pathname, restoreAdminSession]);

  useEffect(() => {
    if (!mounted) return;
    const revalidate = () => void restoreAdminSession();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) revalidate();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [mounted, restoreAdminSession]);

  // 退出核对由退出流程单独读取；取消退出后重新启动外壳读取。
  const readsEnabled = mounted && bootstrapState === "authenticated" && isAuthenticated && !logoutPending && !logoutUnknown;
  // R-1: focus and manual refresh always check the zone; navigation may reuse a recent read.
  useEffect(() => {
    if (!readsEnabled) return;
    const refresh = () => { void readShellCalendar(true).catch(() => undefined); };
    void readShellCalendar().catch(() => undefined);
    window.addEventListener("focus", refresh);
    window.addEventListener(SHELL_REFRESH_EVENT, refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener(SHELL_REFRESH_EVENT, refresh);
    };
  }, [readsEnabled, pathname, sessionKey]);
  // Time labels and day / month cuts are computed during render (some once at mount): remount the page when the zone changes.
  const [zoneKey, setZoneKey] = useState(() => businessZone().zoneId);
  useEffect(() => subscribeBusinessZone(() => setZoneKey(businessZone().zoneId)), []);

  // A6/A7 changes must reach an already-open console without requiring a full reload.
  // Focus refresh handles operators returning to the tab; the interval closes the long-open-tab gap.
  useEffect(() => {
    if (!readsEnabled) return;
    let disposed = false;
    let refreshing = false;
    let canRefreshAfterReadDenial = true;
    const refreshSession = async () => {
      if (disposed || refreshing || useAdminAuth.getState().logoutPending) return;
      refreshing = true;
      try {
        const auth = await currentAdminSession();
        if (disposed || useAdminAuth.getState().logoutPending) return;
        if (auth) confirmAdminSession(auth);
        else {
          signOut();
          setBootstrapState("anonymous");
        }
      } catch {
        // Keep the current session on transient network errors; protected APIs remain server-authoritative.
      } finally {
        refreshing = false;
      }
    };
    const revalidateSession = () => {
      canRefreshAfterReadDenial = true;
      void refreshSession();
    };
    const onDenied = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === "string" && event.detail.startsWith("/")) {
        setReadDenied({ pathname: event.detail, authEpoch });
        // A second denial after remount waits for the usual focus or interval refresh.
        if (event.detail === B5_PATH) {
          if (!canRefreshAfterReadDenial) return;
          canRefreshAfterReadDenial = false;
        }
      }
      void refreshSession();
    };
    window.addEventListener("focus", revalidateSession);
    window.addEventListener(ADMIN_SESSION_REFRESH_EVENT, revalidateSession);
    window.addEventListener(PERMISSION_DENIED_EVENT, onDenied);
    const timer = window.setInterval(revalidateSession, SESSION_REFRESH_MS);
    return () => {
      disposed = true;
      window.removeEventListener("focus", revalidateSession);
      window.removeEventListener(ADMIN_SESSION_REFRESH_EVENT, revalidateSession);
      window.removeEventListener(PERMISSION_DENIED_EVENT, onDenied);
      window.clearInterval(timer);
    };
  }, [authEpoch, confirmAdminSession, readsEnabled, signOut]);

  useEffect(() => {
    if (!mounted || bootstrapState !== "authenticated" || !isAuthenticated || logoutPending || logoutUnknown || !session) return;
    let disposed = false;
    const activity = createAdminActivityTracker({
      eligible: () => !disposed && document.visibilityState === "visible",
      touch: async () => {
        try {
          const auth = await recordAdminActivity(session.adminId);
          if (disposed || useAdminAuth.getState().logoutPending) return false;
          if (!auth) {
            activity.stop();
            signOut();
            setBootstrapState("anonymous");
            return false;
          }
          signIn(auth);
          return true;
        } catch (error) {
          if (!disposed && !useAdminAuth.getState().logoutPending && error instanceof AdminActivityIdentityChangedError) {
            activity.stop();
            void restoreAdminSession();
          }
          return false;
        }
      },
    });
    const onInput = (event: Event) => void activity.input(event);
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const event of events) window.addEventListener(event, onInput, { passive: true });
    return () => {
      disposed = true;
      activity.stop();
      for (const event of events) window.removeEventListener(event, onInput);
    };
  }, [authEpoch, bootstrapState, isAuthenticated, logoutPending, logoutUnknown, mounted, session?.adminId, signIn, signOut, restoreAdminSession]);

  const role = mounted ? authRole : "auditor";
  const domains = useMemo(() => resolveVisibleDomains({
    role,
    roleCode: session?.roleCode,
    menuCodes: session?.menuCodes,
    menuNodes: session?.menuNodes,
    authorities: session?.authorities ?? [],
    supportReadModes: session?.supportReadModes,
    supportScopedReader: session?.supportScopedReader,
  }), [role, session?.roleCode, session?.authorities, session?.menuCodes, session?.menuNodes, session?.supportReadModes, session?.supportScopedReader]);
  const landingPath = defaultConsolePath(role, domains, authorities, session?.supportReadModes, session?.supportScopedReader);
  // 落地规则只在登录后用一次（Q-20）。刷新、书签直达、点侧栏都留在 /，一块都看不到的账号除外（PG-22）。
  const blocks = b0Blocks(authorities, role, canAccessResolvedPath(domains, B0_SUPPORT_TODO_PATH), session?.supportReadModes, session?.supportScopedReader);
  const canSeeHome = b0HasAnyBlock(blocks);
  const canStayHome = !justLoggedIn && canSeeHome;
  const shouldRedirectHome = pathname === "/" && landingPath !== null && landingPath !== "/" && !canStayHome;
  const denied = !canAccessResolvedPath(domains, pathname)
    || readDenied?.authEpoch === authEpoch && readDenied.pathname === pathname;
  const redirecting = isAuthenticated && landingPath !== null && shouldRedirectHome;
  const confirmedAccount = readsEnabled ? session?.adminId : undefined;

  useEffect(() => {
    if (!mounted || bootstrapState !== "authenticated" || !isAuthenticated || landingPath === null) return;
    if (shouldRedirectHome) router.replace(landingPath);
    else setJustLoggedIn(false);
  }, [
    isAuthenticated,
    mounted,
    bootstrapState,
    domains,
    landingPath,
    router,
    shouldRedirectHome,
  ]);

  function sessionGate() {
    if (logoutPending) return <AdminLogoutGate />;
    if (logoutUnknown) return <AdminSessionRecoveryGate error={logoutError ?? undefined} onRetry={() => void restoreAdminSession()} />;
    if (sessionResolution === "anonymous") return <LoginGate onAuthenticated={enterAfterLogin} />;
    if (!mounted || bootstrapState === "checking") return <AdminSessionBootstrapGate />;
    if (bootstrapState === "error") return <AdminSessionRecoveryGate error={logoutError ?? undefined} onRetry={() => void restoreAdminSession()} onLogout={() => void logoutWithoutAccess()} />;
    if (bootstrapState === "anonymous") return <LoginGate onAuthenticated={enterAfterLogin} />;
    if (!isAuthenticated) return <LoginGate onAuthenticated={enterAfterLogin} />;
    if (landingPath === null) return <AdminSessionRecoveryGate noAccess error={logoutError ?? undefined} onRetry={() => void restoreAdminSession()} onLogout={() => void logoutWithoutAccess()} />;
    if (redirecting) return <AdminRouteRedirectGate />;
    return null;
  }

  const gate = sessionGate();
  return (
    <>
      {gate}
      <SessionShell key={sessionKey} sessionKey={sessionKey} hidden={!!gate} narrow={narrow} zoneKey={zoneKey} supportHome={!!blocks.supportHome}
        tabs={{ adminId: confirmedAccount, pathname, domains, landingPath, canSeeHome, denied }}>
        {children}
      </SessionShell>
      {/* 权限变化和页面重开后仍保留提示。 */}
      {!gate && <PermissionDeniedToast />}
    </>
  );
}

// 会话校验留在外层；身份或授权变化时连同页签的滚动监听一起重建，切页不重挂。
function SessionShell({ sessionKey, hidden, narrow, zoneKey, tabs, children, supportHome }: {
  sessionKey: string; hidden: boolean; narrow: boolean; zoneKey: string; supportHome: boolean;
  tabs: Omit<Parameters<typeof usePageTabs>[0], "main">; children: React.ReactNode;
}) {
  const { pathname, domains, landingPath, canSeeHome, denied } = tabs;
  const main = useRef<HTMLElement>(null);
  const pageTabs = usePageTabs({ ...tabs, main });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  useEffect(() => setMobileNavOpen(false), [pathname, narrow]);
  const collapsedRaw = useAdminUi((s) => s.sidebarCollapsed);
  const collapsed = narrow ? !mobileNavOpen : collapsedRaw;
  const expanded = useSidebarGroups((s) => s.expandedGroups);
  const role = useAdminAuth((s) => s.role);
  const operator = useAdminAuth((s) => s.operator);
  const session = useAdminAuth((s) => s.session);
  const authorities = session?.authorities ?? [];
  const canReadMContent = supportHome || authorities.includes("service_m1_read") || role === "superadmin" || role === "super";
  // 会话写明没有客服读取范围（supportReadModes 为空）时不读待办数，和首页客服待跟进块同一口径（ST-39）。
  const servicePending = useServicePendingCount(tabs.adminId !== undefined && canReadMContent && session?.supportReadModes?.length !== 0, sessionKey);
  // 只在同一会话内切页、A3 改动后重读时保留原提示。新会话从关闭开始。
  const canReadA3 = tabs.adminId !== undefined && authorities.includes("platform_a3_read");
  const [maintenanceBanner, setMaintenanceBanner] = useState(false);
  useEffect(() => {
    if (!canReadA3) {
      setMaintenanceBanner(false);
      return;
    }
    let disposed = false;
    const refreshRuntimeFlags = async (force = false) => {
      try {
        const flags = await readShellFlags(force);
        if (!disposed) setMaintenanceBanner(flags.configured && flags.maintenanceBanner);
      } catch {
        if (!disposed) setMaintenanceBanner(false);
      }
    };
    const onChanged = () => void refreshRuntimeFlags(true);
    void refreshRuntimeFlags();
    window.addEventListener(SHELL_REFRESH_EVENT, onChanged);
    window.addEventListener("a3:runtime-flags-changed", onChanged);
    return () => {
      disposed = true;
      window.removeEventListener(SHELL_REFRESH_EVENT, onChanged);
      window.removeEventListener("a3:runtime-flags-changed", onChanged);
    };
  }, [canReadA3, pathname]);

  if (hidden || landingPath === null) return null;
  const menu = findByPath(pathname, domains)?.l2;
  // 还没迁移的页面内容区保持深色，侧栏和顶栏跟主题走（06 VS-95）。
  const legacyPage = !isRedesignedPath(pathname);

  return (
    <ConsoleMenuContext.Provider value={{ canSeeHome, current: menu, rememberedHrefs: pageTabs.rememberedHrefs }}>
    <div
      className="grid h-screen w-screen overflow-clip"
      data-royalty-shell={pathname === "/network/royalty" ? "" : undefined}
      style={{
        gridTemplateColumns: `${narrow ? "var(--admin-sidebar-w-collapsed)" : collapsed ? "var(--admin-sidebar-w-collapsed)" : "var(--admin-sidebar-w)"} 1fr`,
        gridTemplateRows: "var(--admin-topbar-h) var(--admin-tabbar-h) minmax(0, 1fr)",
        background: "var(--rd-bg)",
        transition: "grid-template-columns 200ms ease",
      }}
    >
      {narrow && mobileNavOpen && <button type="button" aria-label="关闭侧栏" onClick={() => setMobileNavOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 39, border: 0, background: "var(--rd-scrim)" }} />}
      <div style={{ gridColumn: 1, gridRow: "1 / span 3", minWidth: 0, ...(narrow && mobileNavOpen ? { position: "fixed" as const, inset: "0 auto 0 0", width: 252, zIndex: 40 } : {}) }}>
        <Sidebar
          role={role}
          domains={domains}
          collapsed={collapsed}
          expanded={expanded}
          servicePending={servicePending}
          mobile={narrow}
          onMobileOpenChange={setMobileNavOpen}
        />
      </div>
      <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
        <TopBar
          role={role}
          operator={operator}
          identity={session?.operatorIdentity}
          domains={domains}
          authorities={authorities}
          servicePending={servicePending}
        />
      </div>
      <div style={{ gridColumn: 2, gridRow: 2, minWidth: 0 }}>
        <PageTabs {...pageTabs.props} />
      </div>
      <main
        ref={main}
        className={legacyPage && !denied ? "rd-legacy" : undefined}
        data-theme={legacyPage && !denied ? "dark" : undefined}
        style={{
          gridColumn: 2,
          gridRow: 3,
          minWidth: 0,
          overflowY: "auto",
          padding: "var(--admin-gutter)",
        }}
      >
        <div className="content-shell">
          {canReadA3 && maintenanceBanner && (
            <div role="status" className="rd-maintenance">
              <b>平台维护提示已开启</b> · 当前后台可能正在进行维护操作，请谨慎提交高风险变更。
            </div>
          )}
          <ServicePendingCount.Provider value={servicePending}>
            <PageTabDetailRead.Provider value={pageTabs.detailRead}>
              <PageTransition key={`${sessionKey}|${zoneKey}|${pageTabs.reloadRevision}|${denied}`}
                domains={domains} denied={denied} restoreScroll={pageTabs.restoreRetained}>
                {denied ? <AdminNoAccessPage pathname={pathname} landingPath={landingPath} pageName={teamPageName(pathname) ?? menu?.name ?? effectiveMenuPageName(pathname, session?.menuNodes) ?? staticMenuPageName(pathname)} /> : children}
              </PageTransition>
            </PageTabDetailRead.Provider>
          </ServicePendingCount.Provider>
        </div>
      </main>
    </div>
    </ConsoleMenuContext.Provider>
  );
}

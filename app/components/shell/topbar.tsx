"use client";

/**
 * 顶栏 — 面包屑 + UTC 时钟 + 主题开关 + 当前登录账号菜单。
 */
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Gauge, Headset, LogOut, Search, UserRound, UserRoundPen } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { canAccessResolvedPath, findByPath, roleLabel, type AdminRole, type NavDomain } from "@/lib/nav/console-nav";
import { isCommandPaletteBlockedByModal } from "@/lib/nav/leave-navigation";
import { useReach } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { Breadcrumb } from "./breadcrumb";
import { UtcClock } from "./utc-clock";
import Link from "next/link";
import { fmtPct } from "@/lib/format";
import { NotificationBell } from "./notification-bell";
import { preloadPage } from "../domain-views/page-modules";
import { palette, useIdleOverlays } from "./shell-overlays";
import { useShellDashboard } from "@/lib/admin/shell-reads";
import { displayAdminError, guardedFetch } from "@/lib/admin/error-messages";
import type { SupportPendingCount } from "./use-service-badges";
import { useSupportUnreadTotal } from "@/lib/admin/support-alerts";
import { B_DASHBOARD_READ_AUTHORITIES } from "@/lib/admin/shell-authorities";
import { requestAdminLogout } from "@/lib/admin/logout-request";
import { selfAvatarCommands } from "@/lib/admin/account-avatar-pending";
import { currentAdminSession } from "@/lib/admin/auth-client";
import { supportIdentityLabel } from "@/lib/admin/session-role";
import { ThemeToggle } from "@/app/components/rd/theme-switch";
import { AdminIdentityInline, adminIdentityFullText } from "@/app/components/rd";
import type { AdminIdentity } from "@/lib/admin/admin-identity";
import { B0_SUPPORT_TODO_PATH, b0Blocks, b0HasAnyBlock } from "@/lib/admin/b0-access";
import "./topbar.css";

// 只在点了「更换本人头像」时才加载抽屉和确认框。
const ShellSelfAvatar = dynamic(() => import("./self-avatar-host"), { ssr: false });

function RoleSwitcher({ role, operator, identity }: { role: AdminRole; operator: string; identity?: AdminIdentity | null }) {
  const supportReadModes = useAdminAuth((s) => s.session?.supportReadModes);
  const supportLabel = supportIdentityLabel(role, supportReadModes);
  const identityLabel = (supportLabel && role !== "support" ? `${roleLabel(role)} · ${supportLabel}` : supportLabel) ?? roleLabel(role);
  const hasAlias = Boolean(identity?.alias);
  const fullIdentityText = identity ? adminIdentityFullText(identity, operator) : operator;
  const [open, setOpen] = useState(false);
  // 后端只给有专属客服或客服主管资格的账号换本人头像（客服或超管角色，PERSONAL、MANAGED 两种读法就是这两种资格）；只有 ALL 的超管不显示入口（OP-124）。
  const canChangeAvatar = supportReadModes?.some((mode) => mode === "PERSONAL" || mode === "MANAGED") ?? false;
  const [avatarOpen, setAvatarOpen] = useState(false);
  // 菜单跟随编辑器的原保存记录，区分结果未知和已保存待核对。
  const adminId = useAdminAuth((s) => s.session?.adminId);
  const [avatarPending, setAvatarPending] = useState<string | null>(null);
  useEffect(() => {
    if (!canChangeAvatar) return;
    const read = () => {
      const record = selfAvatarCommands.list().find((row) => row.actorId === adminId);
      setAvatarPending(record ? record.acknowledged ? "已保存待核对" : "结果未知" : null);
    };
    read();
    window.addEventListener("m1-pending-changed", read);
    return () => window.removeEventListener("m1-pending-changed", read);
  }, [canChangeAvatar, adminId, open]);
  const [loggingOut, setLoggingOut] = useState(false);
  const logoutAttemptRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const logoutError = useAdminAuth((s) => s.logoutError);
  const beginLogout = useAdminAuth((s) => s.beginLogout);
  const cancelLogout = useAdminAuth((s) => s.cancelLogout);
  const beginLogoutVerification = useAdminAuth((s) => s.beginLogoutVerification);
  const failLogoutUnknown = useAdminAuth((s) => s.failLogoutUnknown);
  const signOut = useAdminAuth((s) => s.signOut);

  useEffect(() => {
    if (logoutError) setOpen(true);
  }, [logoutError]);

  async function handleSignOut() {
    if (logoutAttemptRef.current) return;
    logoutAttemptRef.current = true;
    setLoggingOut(true);
    beginLogout();
    try {
      await requestAdminLogout();
      signOut(true);
    } catch {
      beginLogoutVerification();
      try {
        const auth = await currentAdminSession();
        if (auth) cancelLogout(auth);
        else {
          signOut(true);
        }
      } catch {
        failLogoutUnknown("退出结果暂无法确认，已停止进入后台。");
      }
    } finally {
      logoutAttemptRef.current = false;
      setLoggingOut(false);
    }
  }

  return (
    <>
    <div
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        triggerRef.current?.focus();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`当前登录账号 ${fullIdentityText}，打开账号菜单`}
        title={identity ? fullIdentityText : undefined}
        className="admin-topbar-account rd-top-item flex items-center gap-2 whitespace-nowrap"
      >
        <span className="admin-topbar-operator hidden sm:inline" data-has-alias={hasAlias ? "" : undefined} title={fullIdentityText}>
          {hasAlias ? <AdminIdentityInline identity={identity} fallback={operator} compact clip showTitle={false} /> : operator}
        </span>
        <UserRound className="admin-topbar-account-icon" size={17} aria-hidden />
        <span className="admin-topbar-account-role rd-role">{identityLabel}</span>
        <ChevronDown size={13} aria-hidden />
      </button>

      {open && (
        <>
          <div
            aria-hidden
            className="fixed inset-0 cursor-default"
            style={{ zIndex: "var(--admin-z-topbar)" }}
            onClick={() => setOpen(false)}
          />
          <div className="rd-account-menu absolute right-0 top-full mt-2 w-56 overflow-hidden" style={{ zIndex: "calc(var(--admin-z-topbar) + 1)" }}>
            <p className="rd-account-caption">当前登录账号</p>
            <div className="rd-account-who">
              <div className="whitespace-normal break-words">
                <AdminIdentityInline identity={identity} fallback={operator} />
              </div>
              <span className="rd-role">{identityLabel}</span>
            </div>
            {canChangeAvatar && (
              <button type="button" onClick={() => { setOpen(false); setAvatarOpen(true); }} className="rd-account-action">
                <UserRoundPen size={14} aria-hidden />
                更换本人头像
                {avatarPending && <span className="rd-account-pending">{avatarPending}</span>}
              </button>
            )}
            <button type="button" onClick={handleSignOut} disabled={loggingOut} className="rd-account-action">
              <LogOut size={14} aria-hidden />
              {loggingOut ? "正在退出登录…" : "退出登录"}
            </button>
            {logoutError && (
              <p className="rd-account-error" role="alert">
                {logoutError}
              </p>
            )}
          </div>
        </>
      )}
    </div>
    {avatarOpen && <ShellSelfAvatar name={operator} onClose={() => { setAvatarOpen(false); triggerRef.current?.focus(); }} />}
    </>
  );
}

const COVERAGE_PATH = "/overview/dual-ledger";

// 顶栏兑付覆盖率；目标页可达时可打开双账本。
function CoveragePill({ enabled, destinationName }: { enabled: boolean; destinationName?: string }) {
  const bDomain = useShellDashboard(enabled);
  const reach = useReach();
  const cov = bDomain.ledger.coverageRatio;
  const redline = bDomain.ledger.redlinePct;
  const healthy = bDomain.ledger.healthyPct;
  const unavailable = !bDomain.hasData || !!bDomain.error || !bDomain.ledger.valuationReliable;
  // 读不到不等于危险（VS-107）：未知值用中性色，不上状态底。
  const zone = unavailable
    ? "neutral"
    : cov < redline
      ? "danger"
      : cov < healthy
        ? "warn"
        : "ok";
  const label = unavailable ? "—" : fmtPct(cov);
  const statusLabel = bDomain.loading && !bDomain.hasData ? "正在加载" : unavailable ? "暂不可用" : label;
  const title = unavailable ? "兑付覆盖率暂不可用" : "兑付覆盖率 = 可用储备 ÷ 应付款";
  const pillProps = {
    className: "admin-topbar-coverage rd-top-item inline-flex shrink-0 items-center gap-2 whitespace-nowrap",
    "data-tone": zone,
    "data-zone": zone,
  };
  const content = (
    <>
      <span className="admin-topbar-coverage-label hidden xl:inline">兑付覆盖率</span>
      <Gauge className="admin-topbar-coverage-icon" size={17} aria-hidden />
      <span className="admin-topbar-coverage-value font-mono-tabular">{label}</span>
    </>
  );
  if (!reach(COVERAGE_PATH) || !destinationName) return <span {...pillProps} title={title}>{content}</span>;
  return (
    <Link {...pillProps} href={COVERAGE_PATH} prefetch={false}
      title={`${title}，点击查看${destinationName}`}
      aria-label={`兑付覆盖率：${statusLabel}，查看${destinationName}`}
    >
      {content}
    </Link>
  );
}

// 全局命令面板触发器(设计稿顶栏签名元素)。点击或 ⌘K/Ctrl+K 打开 shadcn(cmdk)命令面板,
// 跳转到任意运营模块(消费 IA 统一来源 visibleDomains)。真实可再接 A4 事件流 / userId 检索。
function SearchBox({ domains, showHome }: { domains: NavDomain[]; showHome: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const CommandPalette = palette.usePanel(open, () => {
    setOpen(false);
    triggerRef.current?.focus();
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!open && isCommandPaletteBlockedByModal()) return;
        setQuery("");
        setOpen(!open);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => { if (!isCommandPaletteBlockedByModal()) { setQuery(""); setOpen(true); } }}
        aria-label="打开查找功能页面"
        aria-keyshortcuts="Meta+K Control+K"
        className="admin-topbar-search rd-top-item inline-flex shrink-0 items-center gap-2 text-left"
      >
        <Search size={15} aria-hidden />
        <span className="admin-topbar-search-label min-w-0 flex-1 truncate">
          搜索功能页面…
        </span>
        <kbd className="admin-topbar-search-shortcut font-mono-tabular">⌘K</kbd>
      </button>
      {/* Take focus immediately on a cold shortcut. Native input keeps text, paste and IME off the page draft. */}
      {open && !CommandPalette && <input autoFocus className="sr-only" aria-label="查找功能页面"
        value={query} onChange={event => setQuery(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") event.preventDefault();
          if (event.key === "Escape") { setOpen(false); triggerRef.current?.focus(); }
        }} />}
      {CommandPalette && <CommandPalette domains={domains} showHome={showHome} open={open} onOpenChange={setOpen}
        query={query} onQueryChange={setQuery} triggerRef={triggerRef} />}
    </>
  );
}

// 客服中心快捷入口（M-24）：未读消息数进会话台，待办客户数进客服版首页或原工作台，两个数字分开显示。
// 未读来自客服页已加载的会话（不在客服页时不显示）；待办来自 M1 TODO 分页的服务端 total，按客户去重。
function SupportInboxPill({ pending, pendingHref, sessionsReachable }: { pending: SupportPendingCount; pendingHref: string; sessionsReachable: boolean }) {
  const unread = useSupportUnreadTotal();
  const openOverview = () => {
    const { authEpoch, session } = useAdminAuth.getState();
    if (!session?.supportReadModes?.includes("ALL") || location.pathname === "/service/overview") return;
    // Another click or Back can supersede the navigation before the chunk arrives.
    const navigation = new AbortController();
    const cancel = () => navigation.abort();
    const options = { capture: true, once: true, signal: navigation.signal };
    window.addEventListener("click", cancel, options);
    window.addEventListener("popstate", cancel, options);
    window.addEventListener("support-scope-invalidated", cancel, options);
    window.setTimeout(cancel, 2000);
    void import("../domain-views/m-tabs/m1-analytics-workbench")
      .then(module => module.beginOverviewOpening(authEpoch, navigation.signal))
      .catch(error => console.warn("M1 entry will load on arrival", error));
  };
  return (
    <span className="admin-topbar-support rd-top-item relative inline-flex items-center gap-2">
      {sessionsReachable && <Link href="/service/sessions" prefetch={true} title="专属会话 · 未读消息" aria-label={unread > 0 ? `专属会话，${unread} 条未读` : "专属会话"} className="rd-top-link inline-flex items-center gap-1.5">
        <Headset size={14} aria-hidden />
        <span className="hidden md:inline">客服</span>
        {unread > 0 && <span className="admin-topbar-support-count rd-top-count font-mono-tabular inline-flex items-center justify-center">{unread}</span>}
      </Link>}
      {pending ? (
        <Link href={pendingHref} prefetch={true} onNavigate={pendingHref === B0_SUPPORT_TODO_PATH ? openOverview : undefined} title="待办客户：待回复、待首次联系、待维护" aria-label={pending === "—" ? undefined : `${pending} 位待办客户`} className="rd-top-link hidden md:inline-flex items-center gap-1">
          待办 <span className="rd-top-count font-mono-tabular" data-unknown={pending === "—" ? "" : undefined}>{pending}</span>
        </Link>
      ) : null}
    </span>
  );
}

export function TopBar({
  role,
  operator,
  identity,
  domains,
  authorities,
  servicePending,
}: {
  role: AdminRole;
  operator: string;
  identity?: AdminIdentity | null;
  domains: NavDomain[];
  authorities: string[];
  servicePending: SupportPendingCount;
}) {
  useIdleOverlays();
  const supportOnly = role === "support";
  const session = useAdminAuth((s) => s.session);
  const adminId = session?.adminId;
  const workbenchReachable = canAccessResolvedPath(domains, B0_SUPPORT_TODO_PATH);
  const blocks = b0Blocks(authorities, role, workbenchReachable, session?.supportReadModes, session?.supportScopedReader);
  const canReadBDomain = B_DASHBOARD_READ_AUTHORITIES.every((authority) => authorities.includes(authority));
  const coverageDestinationName = findByPath(COVERAGE_PATH, domains)?.l2.name;
  const sessionsReachable = canAccessResolvedPath(domains, "/service/sessions");
  const pending = blocks.supportHome || workbenchReachable ? servicePending : undefined;
  // Warm the authorized route and its code together, without starting any M1 reads.
  const router = useRouter();
  const warmOverview = servicePending === undefined && session?.supportReadModes?.includes("ALL")
    && authorities.includes("service_m1_read") && workbenchReachable;
  useEffect(() => {
    if (warmOverview && location.pathname !== B0_SUPPORT_TODO_PATH) {
      router.prefetch(B0_SUPPORT_TODO_PATH);
      preloadPage("M1");
    }
  }, [router, warmOverview]);
  return (
    <header
      className="admin-topbar rd-top flex items-center justify-between gap-4 px-3 sm:px-5"
      style={{ height: "var(--admin-topbar-h)" }}
    >
      <div className="admin-topbar-location flex min-w-0 flex-1 items-center gap-4">
        <Breadcrumb domains={domains} />
        <SearchBox domains={domains} showHome={b0HasAnyBlock(blocks)} />
      </div>
      <div className="admin-topbar-actions flex shrink-0 items-center gap-2 whitespace-nowrap">
        {!supportOnly && canReadBDomain && <CoveragePill enabled destinationName={coverageDestinationName} />}
        <span className="admin-topbar-clock hidden xl:block"><UtcClock /></span>
        <ThemeToggle adminId={adminId} />
        {sessionsReachable || pending ? <SupportInboxPill pending={pending} pendingHref={blocks.supportHome ? "/" : B0_SUPPORT_TODO_PATH} sessionsReachable={sessionsReachable} /> : null}
        {!supportOnly && <NotificationBell />}
        <RoleSwitcher role={role} operator={operator} identity={identity} />
      </div>
    </header>
  );
}

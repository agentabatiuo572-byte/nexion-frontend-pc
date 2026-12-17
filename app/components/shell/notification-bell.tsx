"use client";

/**
 * 顶栏消息入口(设计稿 admin-shell 的 bell → Drawer 侧滑抽屉,非下拉)。
 * 右侧滑入、整高,两段:风险与应急告警 + 操作确认 待确认(A2);底部 CTA「查看全部操作记录」。
 * 告警取 B 域与 J 域真实接口;A2 待办取审计待确认队列。
 * 只放要处理的事(DP-65):覆盖率正常、风险结论行这类正常状态不进列表。铃铛数字 = 列表里的告警 + 待确认,两边一致。
 */
import { useReach } from "@/lib/nav/use-reach";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, AlertTriangle, ChevronRight } from "lucide-react";
import { InlineRetry } from "@/app/components/rd/block-state";
import { Fold } from "@/app/components/rd/fold";
import { Drawer } from "@/app/components/rd/overlay";
import { ListTime } from "@/app/components/rd/list-time";
import { ADMIN_AUDIT_WRITE_EVENT } from "@/lib/admin/auth-lifecycle";
import { readShellApprovals, SHELL_REFRESH_EVENT, useShellDashboard } from "@/lib/admin/shell-reads";
import { readBellGrantNames, type A2OperationRow } from "@/lib/admin/a2-client";
import { businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { opsAlertHref, type OpsDashboardAlert, useC2HighRiskAlerts, useJ1DutyAlerts, useJ2GeoAlerts, useJ3TamperConfigAlerts } from "@/lib/admin/ops-dashboard-client";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { roleLabel, type AdminRole } from "@/lib/nav/console-nav";
import { fmtConfigPct, fmtNum, fmtPct } from "@/lib/format";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { approvalChangeSummary } from "@/lib/admin/a2-approval-summary";
import { approvalActionName, isActivePendingApproval } from "@/lib/admin/a2-approval-text";
import { isRiskConclusion, riskBellHref, riskFeedTitle } from "@/lib/admin/risk-feed";
import { B_DASHBOARD_READ_AUTHORITIES, canReadC2HighRiskAlerts } from "@/lib/admin/shell-authorities";

type AlertLevel = "high" | "mid" | "low";
interface ShellAlert {
  id: string;
  level: AlertLevel;
  text: string;
  href: string;
  occurredAt?: string;
}

const LEVEL: Record<AlertLevel, { tone: "danger" | "warn" | "done"; label: string }> = {
  high: { tone: "danger", label: "高危" },
  mid: { tone: "warn", label: "关注" },
  low: { tone: "done", label: "正常" },
};

function severityLevel(sev: string): AlertLevel {
  if (sev === "p0" || sev === "p1") return "high";
  if (sev === "p2") return "mid";
  return "low";
}

function roleForA2Operation(row: A2OperationRow): AdminRole | null {
  const gate = `${row.roleGate} ${row.operatorRole}`.toLowerCase();
  if (gate.includes("财务") || gate.includes("finance")) return "finance";
  if (gate.includes("风控") || gate.includes("risk")) return "risk";
  if (gate.includes("内容") || gate.includes("content")) return "content";
  if (gate.includes("增长") || gate.includes("growth")) return "growth";
  if (gate.includes("客服") || gate.includes("support")) return "support";
  if (gate.includes("审计") || gate.includes("auditor")) return "auditor";
  if (row.type === "fund") return "finance";
  if (row.type === "sos") return "risk";
  return null;
}

/** 补充铃铛目标的专用读权。其余目标按默认读权表判断。 */
const ALERT_READ: Record<string, string> = {
  "/emergency/geo-block": "emergency_j2_read",
  "/users/actions": "user_c2_read",
  "/users/security": "user_c5_read",
};

function toShellAlert(alert: OpsDashboardAlert): ShellAlert {
  return {
    id: `ops-${alert.id}`,
    level: alert.level,
    text: [alert.title, alert.hint].filter(Boolean).join(" · "),
    href: opsAlertHref(alert),
    occurredAt: alert.occurredAt,
  };
}

function accountAlertSummary(alerts: ShellAlert[]) {
  const highCount = alerts.filter((alert) => alert.level === "high").length;
  const midCount = alerts.length - highCount;
  if (highCount > 0 && midCount > 0) {
    return `${fmtNum(alerts.length)} 条 · ${fmtNum(highCount)} 条高危，${fmtNum(midCount)} 条关注`;
  }
  if (highCount > 0) {
    return `${fmtNum(highCount)} 条高危`;
  }
  return `${fmtNum(midCount)} 条关注`;
}

/** 告警不能隐藏（DP-03）：目标页进不去时这一行照样显示，只是不能点（X03）。 */
function AlertRow({ href, tone, onClose, children }: { href?: string; tone?: string; onClose: () => void; children: ReactNode }) {
  return href
    ? <Link href={href} prefetch={false} onClick={onClose} className="rd-alert" data-tone={tone}>{children}</Link>
    : <div className="rd-alert" data-tone={tone}>{children}</div>;
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [pendingOperations, setPendingOperations] = useState<A2OperationRow[] | null>(null);
  const [a2Error, setA2Error] = useState<string | null>(null);
  const [a2Loading, setA2Loading] = useState(false);
  const a2Read = useRef<Promise<A2OperationRow[]> | null>(null);
  const session = useAdminAuth((state) => state.session);
  const pathname = usePathname();
  const authorities = session?.authorities ?? [];
  const hasAdminSession = session != null;
  const isSuperAdmin = session?.role === "superadmin";
  const canReadA2 = authorities.includes("platform_a2_read");
  const canReadBDomain = B_DASHBOARD_READ_AUTHORITIES.every((authority) => authorities.includes(authority));
  const canReadC2Alerts = canReadC2HighRiskAlerts(session);
  const canReadJ2Alerts = isSuperAdmin && authorities.includes("emergency_j2_read");
  const canReadJ3Alerts = authorities.includes("emergency_j3_alert_config");
  const { alerts: opsAlerts, error: opsAlertError } = useJ1DutyAlerts(hasAdminSession);
  const { alerts: j2Alerts, error: j2AlertError } = useJ2GeoAlerts(canReadJ2Alerts);
  const { alerts: j3Alerts, error: j3AlertError } = useJ3TamperConfigAlerts(canReadJ3Alerts);
  const { alerts: c2Alerts, error: c2AlertError } = useC2HighRiskAlerts(canReadC2Alerts);
  const loadA2 = useCallback((force: boolean) => {
    if (!canReadA2) return;
    const read = readShellApprovals(force);
    if (a2Read.current === read) return;
    a2Read.current = read;
    setA2Loading(true);
    read.then(rows => {
      if (a2Read.current !== read) return;
      setPendingOperations(rows.filter(isActivePendingApproval));
      setA2Error(null);
    }).catch((error: unknown) => {
      if (a2Read.current !== read) return;
      setPendingOperations(null);
      setA2Error(displayAdminReadError(error));
    }).finally(() => {
      if (a2Read.current === read) setA2Loading(false);
    });
  }, [canReadA2]);
  const refreshA2 = useCallback(() => loadA2(true), [loadA2]);
  useEffect(() => {
    if (!canReadA2) {
      setPendingOperations(null);
      setA2Error(null);
      setA2Loading(false);
      return;
    }
    window.addEventListener(ADMIN_AUDIT_WRITE_EVENT, refreshA2);
    window.addEventListener(SHELL_REFRESH_EVENT, refreshA2);
    return () => {
      a2Read.current = null;
      window.removeEventListener(ADMIN_AUDIT_WRITE_EVENT, refreshA2);
      window.removeEventListener(SHELL_REFRESH_EVENT, refreshA2);
    };
  }, [canReadA2, refreshA2]);
  useEffect(() => loadA2(false), [loadA2, pathname]);
  const [named, setNamed] = useState<{ source: A2OperationRow[]; rows: A2OperationRow[] }>();
  useEffect(() => {
    if (!open || !canReadA2 || a2Loading || !pendingOperations) return;
    const controller = new AbortController();
    const { signal } = controller;
    readBellGrantNames(pendingOperations, signal)?.then(rows => {
      if (!signal.aborted) setNamed({ source: pendingOperations, rows });
    });
    return () => controller.abort();
  }, [open, canReadA2, a2Loading, pendingOperations]);
  const drawerOperations = named && named.source === pendingOperations ? named.rows : pendingOperations;
  const bDomain = useShellDashboard(canReadBDomain);
  // 外壳不随切页重挂：页面换了就收起抽屉（经离开确认放行的跳转不会走链接自己的关闭回调）。
  useEffect(() => setOpen(false), [pathname]);
  const bAlerts: ShellAlert[] = (() => {
    if (bDomain.error) {
      return [{ id: "b-sync", level: "high", text: `风险提醒加载失败：${bDomain.error}`, href: "/overview/risk-radar" }];
    }
    if (!bDomain.hasData) return [];
    const { coverageRatio, redlinePct, healthyPct } = bDomain.ledger;
    const coverage: ShellAlert[] = coverageRatio < redlinePct
      ? [{ id: "b-coverage", level: "high", text: `兑付覆盖率 ${fmtPct(coverageRatio)} 已跌破红线 ${fmtConfigPct(redlinePct)}`, href: "/overview/dual-ledger" }]
      : coverageRatio < healthyPct
        ? [{ id: "b-coverage", level: "mid", text: `兑付覆盖率 ${fmtPct(coverageRatio)} 低于健康线 ${fmtConfigPct(healthyPct)}`, href: "/overview/dual-ledger" }]
        : [];
    return [
      ...coverage,
      ...bDomain.riskRadar.feed.filter((item) => !isRiskConclusion(item)).slice(0, 5).map((item, index) => ({
        id: `b-feed-${index}-${item.sev}`,
        level: severityLevel(item.sev),
        // 达到自动升级线一档和首页、类型列表、风险评分规则同名（VR-06）。
        text: item.band === "AUTO_REPORT" ? `达到自动升级线 ${fmtNum(item.count)} 个账户` : riskFeedTitle(item.t),
        href: riskBellHref(item),
      })),
    ];
  })();
  const opsStatusAlerts: ShellAlert[] = [...opsAlerts, ...j2Alerts, ...j3Alerts].map(toShellAlert);
  // 读取失败一行：来源加原因，中间用「 · 」，原因去掉句尾句号（TX-15），和上面告警的「标题 · 说明」同一个写法。
  const failedText = (source: string, reason: string) => `${source}加载失败 · ${reason.replace(/。$/, "")}`;
  if (opsAlertError) {
    opsStatusAlerts.push({
      id: "ops-dashboard-sync",
      level: "high",
      text: failedText("紧急开关告警", opsAlertError),
      href: "/emergency/kill-switch",
    });
  }
  if (j2AlertError) {
    opsStatusAlerts.push({
      id: "j2-alert-sync",
      level: "high",
      text: failedText("地区访问限制告警", j2AlertError),
      href: "/emergency/geo-block",
    });
  }
  if (j3AlertError) {
    opsStatusAlerts.push({
      id: "j3-alert-sync",
      level: "high",
      text: failedText("篡改监控告警", j3AlertError),
      href: "/emergency/tamper",
    });
  }
  if (c2AlertError) {
    opsStatusAlerts.push({
      id: "c2-alert-sync",
      level: "high",
      text: failedText("高风险账户告警", c2AlertError),
      href: "/users/actions",
    });
  }
  const directAlerts = [...opsStatusAlerts, ...bAlerts].filter((a) => a.level !== "low");
  // C2/C5 账户操作与安全记录按事件逐条送达（最多 30 条），默认收进折叠组避免刷屏，计数仍计入铃铛和抽屉副标题（PG-09）。
  const accountAlerts = c2Alerts.map(toShellAlert).filter((a) => a.level !== "low");
  const totalAlertCount = directAlerts.length + accountAlerts.length;
  const badge = totalAlertCount + (canReadA2 ? pendingOperations?.length ?? 0 : 0);
  return (
    <>
      <button
        type="button"
        onClick={() => { if (!open) window.dispatchEvent(new Event(SHELL_REFRESH_EVENT)); setOpen(true); }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`告警和待审批的申请${badge > 0 ? ` · ${fmtNum(badge)} 条` : ""}`}
        className="rd-top-item rd-bell"
      >
        <Bell size={16} aria-hidden />
        {/* 写真实合计，和抽屉副标题对得上（PG-09）；位数多时按钮跟着变宽，不截成「9+」。 */}
        {badge > 0 && <span className="rd-top-count font-mono-tabular">{fmtNum(badge)}</span>}
      </button>
      <NotificationDrawer open={open} directAlerts={directAlerts} accountAlerts={accountAlerts} alertsLoading={bDomain.loading && !bDomain.hasData} canReadA2={canReadA2} pendingOperations={drawerOperations}
        a2WaitingForFirstRead={canReadA2 && pendingOperations === null && !a2Error}
        a2Error={a2Error} a2Loading={a2Loading} onRetryA2={refreshA2} onClose={() => setOpen(false)} />
    </>
  );
}

function NotificationDrawer({
  open,
  directAlerts,
  accountAlerts,
  alertsLoading,
  canReadA2,
  pendingOperations,
  a2WaitingForFirstRead,
  a2Error,
  a2Loading,
  onRetryA2,
  onClose,
}: {
  open: boolean;
  directAlerts: ShellAlert[];
  accountAlerts: ShellAlert[];
  alertsLoading: boolean;
  canReadA2: boolean;
  pendingOperations: A2OperationRow[] | null;
  a2WaitingForFirstRead: boolean;
  a2Error: string | null;
  a2Loading: boolean;
  onRetryA2: () => void;
  onClose: () => void;
}) {
  const reach = useReach();
  const canOpenAudit = reach("/platform/audit", "platform_a2_read");
  const zone = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const [accountAlertsOpen, setAccountAlertsOpen] = useState(false);
  useEffect(() => {
    if (!open) setAccountAlertsOpen(false);
  }, [open]);
  const totalAlertCount = directAlerts.length + accountAlerts.length;
  const accountHighCount = accountAlerts.filter((alert) => alert.level === "high").length;
  const hasOccurrenceTime = directAlerts.some((alert) => alert.occurredAt)
    || (accountAlertsOpen && accountAlerts.some((alert) => alert.occurredAt));
  const renderAlert = (a: ShellAlert) => {
    const lv = LEVEL[a.level];
    const reachable = reach(a.href, ALERT_READ[a.href.split(/[?#]/, 1)[0]]);
    return (
      <AlertRow key={a.id} href={reachable ? a.href : undefined} tone={lv.tone} onClose={onClose}>
        <AlertTriangle className="rd-alert-icon" size={14} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="rd-alert-text">{a.text}{a.occurredAt && <> · <ListTime value={a.occurredAt} /></>}</span>
          <span className="rd-alert-level">{lv.label}</span>
        </span>
        {reachable && <ChevronRight className="rd-alert-go" size={14} aria-hidden />}
      </AlertRow>
    );
  };
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="告警和待审批的申请"
      sub={`${totalAlertCount} 条告警${canReadA2 ? ` · ${pendingOperations?.length ?? "—"} 项待审批` : ""}`}
      aria-label="告警和待审批的申请"
      footer={canOpenAudit ? (
        <Link href="/platform/audit" prefetch={false} onClick={onClose} className="rd-btn rd-alert-cta" data-variant="primary">
          <span className="rd-btn-face">查看全部操作记录 <ChevronRight size={14} aria-hidden /></span>
        </Link>
      ) : undefined}
    >
      {/* 风险与应急告警 */}
      <h3 className="rd-alert-heading">风险与应急告警{hasOccurrenceTime && ` · ${zone.label}`}</h3>
      {(totalAlertCount === 0 || directAlerts.length > 0) && (
        <div className="rd-alert-list">
          {totalAlertCount === 0 && <div className="rd-alert-empty">{alertsLoading ? "正在加载告警…" : "现在没有要处理的告警。"}</div>}
          {directAlerts.map(renderAlert)}
        </div>
      )}
      {accountAlerts.length > 0 && (
        <Fold
          inset
          title="账户操作与安全"
          summary={accountAlertSummary(accountAlerts)}
          icon={AlertTriangle}
          tone={accountHighCount > 0 ? "danger" : "warn"}
          alert
          alertTone={accountHighCount > 0 ? "danger" : "warn"}
          open={accountAlertsOpen}
          onOpenChange={setAccountAlertsOpen}
        >
          <div className="rd-alert-list rd-fold-flush">
            {accountAlerts.map(renderAlert)}
          </div>
        </Fold>
      )}

      {canReadA2 && <>
        <h3 className="rd-alert-heading">待审批的申请</h3>
        <div className="rd-alert-list">
          {a2Error && (
            <AlertRow tone="danger" onClose={onClose}>
              <span className="min-w-0 flex-1">
                <span className="rd-alert-text">待审批操作加载失败</span>
                <span className="rd-alert-note">{a2Error}{" "}<InlineRetry onRetry={onRetryA2} retrying={a2Loading} /></span>
              </span>
            </AlertRow>
          )}
          {a2WaitingForFirstRead && <div className="rd-alert-empty">正在加载告警…</div>}
          {pendingOperations?.length === 0 && <div className="rd-alert-empty">现在没有待审批的申请。</div>}
          {pendingOperations?.map((a) => {
            const operationRole = roleForA2Operation(a);
            return (
              <AlertRow key={a.id} href={canOpenAudit ? "/platform/audit" : undefined} onClose={onClose}>
                <span className="min-w-0 flex-1">
                  <span className="rd-alert-text">{approvalActionName(a)}</span>
                  <span className="rd-alert-note">{approvalChangeSummary(a)}</span>
                </span>
                {operationRole && <span className="rd-role">{roleLabel(operationRole)}</span>}
              </AlertRow>
            );
          })}
        </div>
      </>}
    </Drawer>
  );
}

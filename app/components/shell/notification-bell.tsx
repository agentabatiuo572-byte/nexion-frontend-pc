"use client";

/**
 * 顶栏消息入口(设计稿 admin-shell 的 bell → Drawer 侧滑抽屉,非下拉)。
 * 右侧滑入、整高,两段:风险与应急告警 + 操作确认 待确认(A2);底部 CTA「查看全部操作记录」。
 * 告警取 B 域与 J 域真实接口;A2 待办取审计待确认队列。
 * 只放要处理的事(DP-65):覆盖率正常、风险结论行这类正常状态不进列表。铃铛数字 = 列表里的告警 + 待确认,两边一致。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { notifications } from "./shell-overlays";
import { usePathname } from "next/navigation";
import { ADMIN_AUDIT_WRITE_EVENT } from "@/lib/admin/auth-lifecycle";
import { useShellApprovals, SHELL_REFRESH_EVENT, useShellDashboard } from "@/lib/admin/shell-reads";
import { opsAlertHref, refreshActiveAlerts, type OpsDashboardAlert, useC2HighRiskAlerts, useJ1DutyAlerts, useJ2GeoAlerts, useJ3TamperConfigAlerts } from "@/lib/admin/ops-dashboard-client";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { fmtConfigPct, fmtNum, fmtPct } from "@/lib/format";
import { formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { isRiskConclusion, riskBellHref, riskFeedTitle } from "@/lib/admin/risk-feed";
import { B_DASHBOARD_READ_AUTHORITIES, canReadC2HighRiskAlerts } from "@/lib/admin/shell-authorities";

type AlertLevel = "high" | "mid" | "low";
export interface ShellAlert {
  id: string;
  level: AlertLevel;
  text: string;
  href: string;
  occurredAt?: string;
  staleAt?: string;
  /** 读取失败行，不算进告警合计。 */
  failed?: boolean;
  onRetry?: () => void;
  retrying?: boolean;
}

function severityLevel(sev: string): AlertLevel {
  if (sev === "p0" || sev === "p1") return "high";
  if (sev === "p2") return "mid";
  return "low";
}

function toShellAlert(alert: OpsDashboardAlert): ShellAlert {
  return {
    id: `ops-${alert.id}`,
    level: alert.level,
    text: [alert.title, alert.hint].filter(Boolean).join(" · "),
    href: opsAlertHref(alert),
    occurredAt: alert.occurredAt,
  };
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const drawer = useRef(false);
  const closeDrawer = useCallback(() => {
    drawer.current = false;
    setOpen(false);
  }, []);
  const NotificationDrawer = notifications.usePanel(open, closeDrawer);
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
  const { lastSuccess: j1, error: opsAlertError } = useJ1DutyAlerts(hasAdminSession);
  const { lastSuccess: j2, error: j2AlertError } = useJ2GeoAlerts(canReadJ2Alerts);
  const { lastSuccess: j3, error: j3AlertError } = useJ3TamperConfigAlerts(canReadJ3Alerts);
  const { lastSuccess: c2, error: c2AlertError } = useC2HighRiskAlerts(canReadC2Alerts);
  // 外壳不随切页重挂，先收起抽屉，让新页面只读摘要。
  useEffect(closeDrawer, [pathname, closeDrawer]);
  const { data: approvals, error: a2Error, loading: a2Loading, reload: refreshA2 } = useShellApprovals(canReadA2, { pathname, drawer });
  const pendingOperations = approvals?.rows ?? null;
  useEffect(() => {
    if (!canReadA2) return;
    window.addEventListener(ADMIN_AUDIT_WRITE_EVENT, refreshA2);
    window.addEventListener(SHELL_REFRESH_EVENT, refreshA2);
    return () => {
      window.removeEventListener(ADMIN_AUDIT_WRITE_EVENT, refreshA2);
      window.removeEventListener(SHELL_REFRESH_EVENT, refreshA2);
    };
  }, [canReadA2, refreshA2]);
  const bDomain = useShellDashboard(canReadBDomain);
  const [retryingOps, setRetryingOps] = useState(false);
  const retryOps = async () => {
    if (retryingOps) return;
    setRetryingOps(true);
    try { await refreshActiveAlerts(); } finally { setRetryingOps(false); }
  };
  // Dashboard reads clear the error at start. Keep the failed row during its own retry.
  const [retryingRisk, setRetryingRisk] = useState<string | null>(null);
  const riskError = bDomain.error ?? retryingRisk;
  const retryRisk = async () => {
    if (retryingRisk || !bDomain.error) return;
    setRetryingRisk(bDomain.error);
    try { await bDomain.reload(false); } finally { setRetryingRisk(null); }
  };
  const bAlerts: ShellAlert[] = (() => {
    if (riskError) {
      return [{ id: "b-sync", level: "high", failed: true, text: `风险提醒加载失败：${riskError}`, href: "/overview/risk-radar",
        onRetry: retryRisk, retrying: !!retryingRisk }];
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
  // 读取失败一行：来源加原因，中间用「 · 」，原因去掉句尾句号（TX-15），和上面告警的「标题 · 说明」同一个写法。
  // 读成功过的来源再失败时保留上次的告警，失败行写在它上面并注明数据时间（ST-36、ST-51）。
  const failedRow = (id: string, source: string, reason: string, href: string, snapshot: typeof j1): ShellAlert => {
    let status = "加载失败";
    if (snapshot) {
      const time = formatBusinessTimeCompact(snapshot.at, "—");
      const location = id === "c2-alert-sync" ? "「账户操作与安全」里" : "下面";
      status = snapshot.alerts.some(alert => alert.level !== "low")
        ? `自动刷新失败，${location}是 ${time} 的数据`
        : `自动刷新失败，${time} 读到时没有告警`;
    }
    return { id, level: "high", href, failed: true, staleAt: snapshot?.at, onRetry: retryOps, retrying: retryingOps,
      text: `${source}${status} · ${reason.replace(/。$/, "")}` };
  };
  const opsSource = (snapshot: typeof j1, error: string | null, row: [id: string, source: string, href: string]) => [
    ...(error ? [failedRow(row[0], row[1], error, row[2], snapshot)] : []),
    ...(snapshot?.alerts ?? []).map(toShellAlert),
  ];
  const opsStatusAlerts: ShellAlert[] = [
    ...opsSource(j1, opsAlertError, ["ops-dashboard-sync", "紧急开关告警", "/emergency/kill-switch"]),
    ...opsSource(j2, j2AlertError, ["j2-alert-sync", "地区访问限制告警", "/emergency/geo-block"]),
    ...opsSource(j3, j3AlertError, ["j3-alert-sync", "篡改监控告警", "/emergency/tamper"]),
    ...(c2AlertError ? [failedRow("c2-alert-sync", "高风险账户告警", c2AlertError, "/users/actions", c2)] : []),
  ];
  const directAlerts = [...opsStatusAlerts, ...bAlerts].filter((a) => a.level !== "low");
  // C2/C5 账户操作与安全记录按事件逐条送达（最多 30 条），默认收进折叠组避免刷屏，计数仍计入铃铛和抽屉副标题（PG-09）。
  const accountAlerts = (c2?.alerts ?? []).map(toShellAlert).filter((a) => a.level !== "low");
  // 合计只数真实告警，不数失败行；某一路读不到又没有旧数据时，依赖它的合计写「—」，不用其余来源加总（ST-40）。
  const alertsMissing = [[opsAlertError, j1], [j2AlertError, j2], [j3AlertError, j3], [c2AlertError, c2]].some(([error, snapshot]) => error && !snapshot) || !!riskError;
  const pendingMissing = canReadA2 && !!a2Error && !approvals;
  const alertCount = directAlerts.filter((a) => !a.failed).length + accountAlerts.length;
  const summary = {
    totalAlertCount: directAlerts.length + accountAlerts.length,
    alertCountText: alertsMissing ? "—" : String(alertCount),
    incomplete: Boolean(opsAlertError || j2AlertError || j3AlertError || c2AlertError || riskError || a2Error),
  };
  const badge = alertsMissing || pendingMissing ? "—" : fmtNum(alertCount + (canReadA2 ? approvals?.total ?? 0 : 0));
  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (open) return;
          // 同步刷新早于下一次渲染，先登记抽屉需要完整队列。
          drawer.current = true;
          window.dispatchEvent(new Event(SHELL_REFRESH_EVENT));
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={open && !!NotificationDrawer}
        aria-label={`告警和待审批的申请${badge === "—" ? " · 部分来源读取失败，合计未知" : badge !== "0" ? ` · ${badge} 条${summary.incomplete ? "，部分来源读取失败" : ""}` : summary.incomplete ? " · 部分来源读取失败" : ""}`}
        className="rd-top-item rd-bell"
      >
        <Bell size={16} aria-hidden />
        {/* 写真实合计，和抽屉副标题对得上（PG-09）；位数多时按钮跟着变宽，不截成「9+」。 */}
        {badge !== "0" && <span className="rd-top-count font-mono-tabular">{badge}</span>}
      </button>
      {NotificationDrawer && <NotificationDrawer open={open} summary={summary} directAlerts={directAlerts} accountAlerts={accountAlerts} alertsLoading={bDomain.loading && !bDomain.hasData} canReadA2={canReadA2} pendingOperations={pendingOperations}
        pendingTotal={approvals?.total} a2WaitingForFirstRead={canReadA2 && pendingOperations === null && !a2Error}
        a2Error={a2Error} a2Loading={a2Loading} onRetryA2={refreshA2} onClose={closeDrawer} />}
    </>
  );
}

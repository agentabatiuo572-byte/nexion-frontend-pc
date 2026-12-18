"use client";

/**
 * 顶栏消息入口(设计稿 admin-shell 的 bell → Drawer 侧滑抽屉,非下拉)。
 * 右侧滑入、整高,两段:风险与应急告警 + 操作确认 待确认(A2);底部 CTA「查看全部操作记录」。
 * 告警取 B 域与 J 域真实接口;A2 待办取审计待确认队列。
 * 只放要处理的事(DP-65):覆盖率正常、风险结论行这类正常状态不进列表。铃铛数字 = 列表里的告警 + 待确认,两边一致。
 */
import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { notifications } from "./shell-overlays";
import { usePathname } from "next/navigation";
import { ADMIN_AUDIT_WRITE_EVENT } from "@/lib/admin/auth-lifecycle";
import { useShellApprovals, SHELL_REFRESH_EVENT, useShellDashboard } from "@/lib/admin/shell-reads";
import { opsAlertHref, type OpsDashboardAlert, useC2HighRiskAlerts, useJ1DutyAlerts, useJ2GeoAlerts, useJ3TamperConfigAlerts } from "@/lib/admin/ops-dashboard-client";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { fmtConfigPct, fmtNum, fmtPct } from "@/lib/format";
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
  const NotificationDrawer = notifications.usePanel(open, () => setOpen(false));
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
  const { data: pendingOperations, error: a2Error, loading: a2Loading, reload: refreshA2 } = useShellApprovals(canReadA2, { pathname });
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
  const opsStatusAlerts: ShellAlert[] = [j1, j2, j3].flatMap(source => source?.alerts ?? []).map(toShellAlert);
  // 读取失败一行：来源加原因，中间用「 · 」，原因去掉句尾句号（TX-15），和上面告警的「标题 · 说明」同一个写法。
  const failedText = (source: string, reason: string) => `${source}加载失败 · ${reason.replace(/。$/, "")}`;
  if (opsAlertError) {
    opsStatusAlerts.push({
      id: "ops-dashboard-sync",
      staleAt: j1?.at,
      level: "high",
      text: failedText("紧急开关告警", opsAlertError),
      href: "/emergency/kill-switch",
    });
  }
  if (j2AlertError) {
    opsStatusAlerts.push({
      id: "j2-alert-sync",
      staleAt: j2?.at,
      level: "high",
      text: failedText("地区访问限制告警", j2AlertError),
      href: "/emergency/geo-block",
    });
  }
  if (j3AlertError) {
    opsStatusAlerts.push({
      id: "j3-alert-sync",
      staleAt: j3?.at,
      level: "high",
      text: failedText("篡改监控告警", j3AlertError),
      href: "/emergency/tamper",
    });
  }
  if (c2AlertError) {
    opsStatusAlerts.push({
      id: "c2-alert-sync",
      staleAt: c2?.at,
      level: "high",
      text: failedText("高风险账户告警", c2AlertError),
      href: "/users/actions",
    });
  }
  const directAlerts = [...opsStatusAlerts, ...bAlerts].filter((a) => a.level !== "low");
  // C2/C5 账户操作与安全记录按事件逐条送达（最多 30 条），默认收进折叠组避免刷屏，计数仍计入铃铛和抽屉副标题（PG-09）。
  const accountAlerts = (c2?.alerts ?? []).map(toShellAlert).filter((a) => a.level !== "low");
  const summary = {
    totalAlertCount: directAlerts.length + accountAlerts.length,
    incomplete: Boolean(opsAlertError || j2AlertError || j3AlertError || c2AlertError || bDomain.error || a2Error),
  };
  const badge = summary.totalAlertCount + (canReadA2 ? pendingOperations?.length ?? 0 : 0);
  return (
    <>
      <button
        type="button"
        onClick={() => { if (!open) window.dispatchEvent(new Event(SHELL_REFRESH_EVENT)); setOpen(true); }}
        aria-haspopup="dialog"
        aria-expanded={open && !!NotificationDrawer}
        aria-label={`告警和待审批的申请${badge > 0 ? ` · ${fmtNum(badge)} 条` : ""}`}
        className="rd-top-item rd-bell"
      >
        <Bell size={16} aria-hidden />
        {/* 写真实合计，和抽屉副标题对得上（PG-09）；位数多时按钮跟着变宽，不截成「9+」。 */}
        {badge > 0 && <span className="rd-top-count font-mono-tabular">{fmtNum(badge)}</span>}
      </button>
      {NotificationDrawer && <NotificationDrawer open={open} summary={summary} directAlerts={directAlerts} accountAlerts={accountAlerts} alertsLoading={bDomain.loading && !bDomain.hasData} canReadA2={canReadA2} pendingOperations={pendingOperations}
        a2WaitingForFirstRead={canReadA2 && pendingOperations === null && !a2Error}
        a2Error={a2Error} a2Loading={a2Loading} onRetryA2={refreshA2} onClose={() => setOpen(false)} />}
    </>
  );
}

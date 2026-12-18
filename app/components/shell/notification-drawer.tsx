"use client";
import { useReach } from "@/lib/nav/use-reach";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { readBellGrantNames, type A2OperationRow } from "@/lib/admin/a2-client";
import type { ShellAlert } from "./notification-bell";
import { fmtNum } from "@/lib/format";
import { InlineRetry } from "@/app/components/rd/block-state";
import { Fold } from "@/app/components/rd/fold";
import { Drawer } from "@/app/components/rd/overlay";
import { ListTime } from "@/app/components/rd/list-time";
import { businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { roleLabel, type AdminRole } from "@/lib/nav/console-nav";
import { approvalChangeSummary } from "@/lib/admin/a2-approval-summary";
import { approvalActionName } from "@/lib/admin/a2-approval-text";

const LEVEL: Record<ShellAlert["level"], { tone: "danger" | "warn" | "done"; label: string }> = {
  high: { tone: "danger", label: "高危" },
  mid: { tone: "warn", label: "关注" },
  low: { tone: "done", label: "正常" },
};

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

export default function NotificationDrawer({
  open,
  summary,
  directAlerts,
  accountAlerts,
  alertsLoading,
  canReadA2,
  pendingOperations,
  pendingTotal,
  a2WaitingForFirstRead,
  a2Error,
  a2Loading,
  onRetryA2,
  onClose,
}: {
  open: boolean;
  summary: { totalAlertCount: number; alertCountText: string; incomplete: boolean };
  directAlerts: ShellAlert[];
  accountAlerts: ShellAlert[];
  alertsLoading: boolean;
  canReadA2: boolean;
  pendingOperations: A2OperationRow[] | null;
  pendingTotal: number | undefined;
  a2WaitingForFirstRead: boolean;
  a2Error: string | null;
  a2Loading: boolean;
  onRetryA2: () => void;
  onClose: () => void;
}) {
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
  const reach = useReach();
  const canOpenAudit = reach("/platform/audit", "platform_a2_read");
  const zone = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const [accountAlertsOpen, setAccountAlertsOpen] = useState(false);
  useEffect(() => {
    if (!open) setAccountAlertsOpen(false);
  }, [open]);
  const { totalAlertCount, alertCountText, incomplete } = summary;
  const accountHighCount = accountAlerts.filter((alert) => alert.level === "high").length;
  const hasOccurrenceTime = directAlerts.some((alert) => alert.occurredAt)
    || (accountAlertsOpen && accountAlerts.some((alert) => alert.occurredAt));
  const renderAlert = (a: ShellAlert) => {
    const lv = LEVEL[a.level];
    // 带重试的失败行不做成链接（链接里不能再放按钮），和下面「待审批操作加载失败」一行同一写法（ST-51）。
    const reachable = !a.onRetry && reach(a.href, ALERT_READ[a.href.split(/[?#]/, 1)[0]]);
    return (
      <AlertRow key={a.id} href={reachable ? a.href : undefined} tone={lv.tone} onClose={onClose}>
        <AlertTriangle className="rd-alert-icon" size={14} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="rd-alert-text">{a.text}{a.occurredAt && <> · <ListTime value={a.occurredAt} /></>}</span>
          <span className="rd-alert-level">{lv.label}</span>
          {a.onRetry && <span className="rd-alert-note"><InlineRetry onRetry={a.onRetry} retrying={!!a.retrying} /></span>}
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
      sub={`${alertCountText} 条告警${canReadA2 ? ` · ${pendingTotal ?? "—"} 项待审批` : ""}${incomplete ? " · 部分来源读取失败" : ""}`}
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
          {drawerOperations?.map((a) => {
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

"use client";

/**
 * 经营日报的开发预览：用原型的样本数渲染真实页面组件，切每个状态和浅深主题，供和原型同宽截图对比。
 * 只在开发环境出现（page.tsx 在生产 notFound，外壳在 shell-switch.tsx 只对开发环境放行这条路径）。
 * 网址参数：state 取下面 STATES 的名字，theme 分 light/dark。保存、删除、登记都不发请求，只切样子。
 * remark-leave 是编辑草稿没保存时点了取消、返回列表或切页面标签后的离开确认框（真实页由 i5-writes 的离开保护弹出）。
 */
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Notice } from "@/app/components/rd";
import { Sidebar } from "@/app/components/shell/sidebar";
import { TopBar } from "@/app/components/shell/topbar";
import { CONSOLE_NAV, resolveVisibleDomains, type NavAccessSnapshot } from "@/lib/nav/console-nav";
import { blockedFor, DailyReportView, writeBlockedReason, type DailyReportViewProps, type Preset, type ReportBody } from "@/app/_console/overview/daily-report/view";
import { DeleteRemarkModal, OperatorName, PendingBar, RemarksDrawer, type RemarkDraft, type RemarksDrawerState } from "@/app/_console/overview/daily-report/remarks";
import { ExportModal } from "@/app/_console/overview/daily-report/export";
import { LeaveDialog } from "@/app/components/domain-views/i-tabs/i5-writes";
import type { Remark } from "@/app/_console/overview/daily-report/model";
import { REMARK_DOUBLE12, REMARK_DOUBLE12_LATEST, REMARKS_ALL, REPORT_BAND_SINGLE, REPORT_MIDNIGHT, REPORT_OPEN_BOTTOM, REPORT_TODAY, REPORT_TWO_REMARKS } from "./fixtures";

export const STATES = [
  "data", "loading", "switching", "error", "not-ready", "empty", "refresh-failed", "calendar-error", "midnight", "custom-open", "no-export", "audit", "two-remarks", "band-single", "band-open-bottom",
  "band-open", "remarks-list", "remark-add", "remark-overlap", "remark-edit-conflict", "remark-leave", "remark-deleted", "remark-delete", "remark-delete-conflict", "remark-unknown", "remark-saved-readfail",
  "export", "export-unknown", "export-redownload",
] as const;
type StateName = (typeof STATES)[number];

const ZONE = "北京时间";
const NET_FAIL = "网络连接失败，请检查网络后重试。";
const EXPORT_NO = "B6-EXP-3f9a2c7e5b1d4086a9e2c4f7d1b8e605";
const AUDIT_AUTHORITIES = ["platform_a2_read", "finance_d1_read", "finance_d2_read"];
const AUDIT_ACCOUNT = { role: "auditor", menuCodes: ["A2", "B6", "D1", "D2"], authorities: AUDIT_AUTHORITIES } satisfies NavAccessSnapshot;
const AUDIT_NAV = resolveVisibleDomains(AUDIT_ACCOUNT);
const REMARK_LIST_TWO_REMARKS = [...REMARKS_ALL, ...REPORT_TWO_REMARKS.remarks.filter(remark =>
  !REMARKS_ALL.some(entry => entry.id === remark.id))].sort((a, b) => b.startDate.localeCompare(a.startDate));
const toDraft = (r: Remark): RemarkDraft => ({ name: r.name, startDate: r.startDate, endDate: r.endDate, description: r.description ?? "" });

function initial(state: StateName) {
  const body: ReportBody =
    state === "loading" ? { kind: "loading" }
    : state === "switching" ? { kind: "loading", switching: true }
    : state === "error" ? { kind: "error", reason: NET_FAIL }
    : state === "not-ready" ? { kind: "not-ready" }
    : state === "empty" ? { kind: "empty", chosen: { from: "2026-05-01", to: "2026-05-31" }, statisticsStart: "2026-07-01" }
    : state === "calendar-error" ? { kind: "calendar-error", reason: NET_FAIL }
    : { kind: "ready", report: state === "midnight" ? REPORT_MIDNIGHT
      : state === "two-remarks" ? REPORT_TWO_REMARKS
        : state === "band-single" ? REPORT_BAND_SINGLE
        : state === "band-open-bottom" ? REPORT_OPEN_BOTTOM
        : state === "remark-deleted" ? { ...REPORT_TODAY, remarks: [] } : REPORT_TODAY, refreshFailed: state === "refresh-failed" };
  let drawer: RemarksDrawerState | null = null;
  if (state === "remarks-list") drawer = { view: "list", status: "ready", remarks: REMARKS_ALL };
  if (state === "remark-add") drawer = { view: "form", mode: "add", fromList: true, draft: { name: "双十二返场·老用户回流", startDate: "2026-12-15", endDate: "2026-12-21", description: "12-15 起老用户充值满 300 USDT 返 2%，返利次日到账。" } };
  if (state === "remark-overlap") drawer = { view: "form", mode: "add", fromList: true, draft: { name: "双十二返场·老用户回流", startDate: "2026-12-10", endDate: "2026-12-16", description: "12-15 起老用户充值满 300 USDT 返 2%，返利次日到账。" },
    overlap: { name: REMARK_DOUBLE12.name, startDate: REMARK_DOUBLE12.startDate, endDate: REMARK_DOUBLE12.endDate, canOpen: true } };
  if (state === "remark-leave") drawer = { view: "form", mode: "edit", fromList: true, draft: { ...toDraft(REMARK_DOUBLE12), name: "双十二预热·首充加赠返利" }, original: toDraft(REMARK_DOUBLE12) };
  if (state === "remark-edit-conflict") drawer = { view: "form", mode: "edit", fromList: false, draft: toDraft(REMARK_DOUBLE12_LATEST), original: toDraft(REMARK_DOUBLE12_LATEST),
    conflict: { by: REMARK_DOUBLE12_LATEST.updatedBy, atText: "2026-12-07 13:09", what: "说明", mine: { ...toDraft(REMARK_DOUBLE12), name: "双十二预热·首充加赠返利" }, changed: ["name"] } };
  return {
    body,
    preset: (state === "empty" ? "custom" : "month") as Preset,
    chosen: state === "empty" ? { from: "2026-05-01", to: "2026-05-31" } : undefined,
    customDraft: (state === "custom-open" ? { from: "2026-11-20", to: "", min: "2026-07-01", max: "2026-12-07", blocked: "还没选结束日期" } : null) as DailyReportViewProps["customDraft"],
    drawer,
    openRemarkId: state === "band-open" ? REMARK_DOUBLE12.id : null,
    deleting: state === "remark-delete" ? REMARK_DOUBLE12 : state === "remark-delete-conflict" ? REMARK_DOUBLE12_LATEST : null,
    exporting: state === "export",
    leaving: state === "remark-leave",
    reason: state === "export" ? "周一例会要看 12 月第一周的经营数据" : "",
  };
}

export function DailyReportPreview() {
  const query = useSearchParams();
  const requested = query.get("state") ?? "";
  const name = (STATES as readonly string[]).includes(requested) ? requested as StateName : "data";
  const theme = query.get("theme") === "dark" ? "dark" : "light";
  useEffect(() => { document.documentElement.setAttribute("data-theme", theme); }, [theme]);
  return <PreviewSample key={name} name={name} />;
}

function PreviewSample({ name }: { name: StateName }) {
  const [s, setS] = useState(() => initial(name));
  // 共享的 Modal 在渲染时读 document，服务端渲染不能一上来就开着；水合后再挂抽屉和确认框。
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const set = (patch: Partial<typeof s>) => setS((cur) => ({ ...cur, ...patch }));
  const audit = name === "audit";
  const role = audit ? AUDIT_ACCOUNT.role : "superadmin";
  const domains = audit ? AUDIT_NAV : CONSOLE_NAV;
  const remarks = name === "two-remarks" ? REMARK_LIST_TWO_REMARKS
    : name === "remark-deleted" ? REMARKS_ALL.filter(remark => remark.id !== REMARK_DOUBLE12.id) : REMARKS_ALL;
  const canWrite = !audit;
  const calendarFailed = s.body.kind === "calendar-error";
  const writeBlocked = writeBlockedReason(s.body);
  const remarkUnknown = name === "remark-unknown";
  const exportUnknown = name === "export-unknown";
  const locked = remarkUnknown ? [REMARK_DOUBLE12.id] : [];
  const ready = s.body.kind === "ready" ? s.body.report : null;
  const cutoffDay = ready?.days.find(day => day.coverage === "partial")?.date;

  const notices: ReactNode[] = [];
  if (s.body.kind === "ready" && s.body.refreshFailed) {
    notices.push(
      <Notice key="refresh" tone="warn" title={`以下是 13:05 的数据，刷新失败`} action={<Button size="sm" onClick={() => set({ body: { kind: "ready", report: REPORT_TODAY } })}>重试</Button>}>
        网络连接失败，请检查网络后重试。刷新成功前，导出和添加、编辑、删除活动备注先停用。
      </Notice>,
    );
  }
  if (remarkUnknown) {
    notices.push(
      <PendingBar key="remark" title={`编辑活动备注「${REMARK_DOUBLE12.name}」尚未确认`} opId="b6r-7d41c2e9-5a0f-4b8e-9c13-2f6a8e1d0b57" onRetry={() => undefined}
        text="保存结果尚未确认，可能已经保存。点「按原操作重试」会原样重发，不会存两份。"
        meta={<><OperatorName op={{ name: "林晓", account: "linxiao" }} /> · 12-07 13:12 提交 · 改了名称：双十二预热·首充加赠返利 · 记在这个浏览器标签页，关掉抽屉、刷新页面都还在</>} />,
    );
  }
  if (exportUnknown) {
    notices.push(
      <PendingBar key="export" title="导出经营日报（2026-12-01 至 2026-12-07）尚未确认" opId="b6x-1c9e5f27-8a3d-4e60-b2f4-7d0c6a9e3b18" onRetry={() => undefined}
        text="登记结果尚未确认，可能已经登记。点「按原操作重试」会按确认时冻结的内容原样重发，不会登记两次；确认登记成功后才生成文件。"
        meta={<><OperatorName op={{ name: "林晓", account: "linxiao" }} /> · 12-07 13:16 提交 · 7 天，截至 13:05，含活动备注 · 记在这个浏览器标签页，关掉确认框、刷新页面都还在</>} />,
    );
  }
  if (name === "export-redownload") {
    notices.push(
      <Notice key="redownload" tone="warn" title={`已登记导出（编号 ${EXPORT_NO}），文件没有下载成功。`} action={<Button size="sm">重新下载</Button>}>
        点「重新下载」拿同一个文件，不会重新登记。
      </Notice>,
    );
  }
  if (name === "remark-saved-readfail") {
    notices.push(<Notice key="readfail" tone="warn" action={<Button size="sm">刷新</Button>}>已保存，最新内容暂时加载不到，请刷新核对。</Notice>);
  }
  if (name === "remark-deleted") {
    notices.push(<Notice key="deleted" tone="warn">这段备注已被删除</Notice>);
  }

  const openEdit = (remark: Remark) => set({ openRemarkId: null, drawer: { view: "form", mode: "edit", fromList: s.drawer?.view === "list", draft: toDraft(remark), original: toDraft(remark) } });
  const openDelete = (remark: Remark) => set({ openRemarkId: null, deleting: remark });

  const overlays = mounted && (
    <>
      {/* 截图要稳定：预览里抽屉、确认框不播入场动画 */}
      <style>{".rd-drawer[data-state=open], .rd-modal[data-state=open] { animation: none !important; }"}</style>
      {s.drawer && (
        <RemarksDrawer state={s.drawer} zoneLabel={calendarFailed ? null : ZONE} today={calendarFailed ? null : "2026-12-07"} statisticsStart="2026-07-01"
          canWrite={canWrite} writeBlocked={blockedFor(writeBlocked, "添加、编辑或删除")} lockedIds={locked}
          onClose={() => set({ drawer: null })}
          onAdd={() => set({ drawer: { view: "form", mode: "add", fromList: true, draft: { name: "", startDate: "", endDate: "", description: "" } } })}
          onEdit={openEdit} onDelete={openDelete}
          onBack={() => set({ drawer: { view: "list", status: "ready", remarks } })}
          onDraft={(draft) => s.drawer?.view === "form" && set({ drawer: { ...s.drawer, draft, overlap: undefined } })}
          onSave={() => set({ drawer: null })}
          onOpenOverlap={() => openEdit(REMARK_DOUBLE12)}
          onRetryList={() => set({ drawer: { view: "list", status: "ready", remarks } })} />
      )}
      <LeaveDialog saveName="保存并立即生效" onSave={() => set({ leaving: false, drawer: null })}
        guard={{ asking: s.leaving, stay: () => set({ leaving: false }), discard: () => set({ leaving: false, drawer: null }), startSave: () => () => {} }} />
      {s.deleting && (
        <DeleteRemarkModal remark={s.deleting} zoneLabel={ZONE} conflictBy={name === "remark-delete-conflict" ? REMARK_DOUBLE12_LATEST.updatedBy : undefined}
          onCancel={() => set({ deleting: null })} onConfirm={() => set({ deleting: null })} />
      )}
      {s.exporting && ready && (
        <ExportModal zoneLabel={ZONE} reason={s.reason} minChars={8} rules="ready"
          frozen={{ from: ready.from, to: ready.to, days: ready.days.length, subtotals: ready.remarks.length, remarks: ready.remarks.length,
            asOfText: cutoffDay ? `${cutoffDay} ${ready.asOfClock}` : undefined }}
          onReason={(reason) => set({ reason })} onCancel={() => set({ exporting: false })} onSubmit={() => set({ exporting: false })} />
      )}
    </>
  );

  return (
    <div className="grid h-screen w-screen overflow-clip" style={{ gridTemplateColumns: "var(--admin-sidebar-w) 1fr", gridTemplateRows: "var(--admin-topbar-h) minmax(0, 1fr)", background: "var(--rd-bg)" }}>
      <div style={{ gridColumn: 1, gridRow: "1 / span 2", minWidth: 0 }}>
        <Sidebar role={role} domains={domains} collapsed={false} expanded={["B"]} servicePending={15} />
      </div>
      <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
        <TopBar role={role} operator="林晓" domains={domains} authorities={audit ? AUDIT_AUTHORITIES : []} servicePending={15} />
      </div>
      <main style={{ gridColumn: 2, gridRow: 2, minWidth: 0, overflowY: "auto", padding: "var(--admin-gutter)" }}>
        <div className="content-shell">
          <DailyReportView
            zoneLabel={calendarFailed ? null : ZONE}
            loadedClock={s.body.kind === "ready" || s.body.kind === "empty" ? (ready === REPORT_MIDNIGHT ? "00:03" : "13:05") : null}
            preset={s.preset} chosen={s.chosen} customDraft={s.customDraft} body={s.body}
            canExport={name !== "no-export" && !audit}
            readOnly={audit ? "你只能查看；审计账号不能添加、编辑或删除活动备注。" : undefined}
            exportBlocked={exportUnknown ? "上次导出的结果尚未确认，请先在待确认条里处理" : undefined}
            notices={notices.length ? notices : undefined}
            overlays={overlays}
            band={{
              openRemarkId: s.openRemarkId, onOpenRemark: (id) => set({ openRemarkId: id }),
              onEditRemark: canWrite ? openEdit : undefined, onDeleteRemark: canWrite ? openDelete : undefined,
              writeBlocked: blockedFor(writeBlocked, "编辑或删除"),
              lockedRemarkIds: locked,
            }}
            onPreset={(preset) => {
              if (preset === "custom") { set({ customDraft: { from: "", to: "", min: "2026-07-01", max: "2026-12-07", blocked: "还没选开始日期" } }); return; }
              set({ preset, customDraft: null, body: { kind: "loading", switching: true } });
              window.setTimeout(() => set({ body: { kind: "ready", report: REPORT_TODAY } }), 700);
            }}
            onCustomDraft={(draft) => s.customDraft && set({ customDraft: { ...s.customDraft, ...draft,
              blocked: !draft.from ? "还没选开始日期" : !draft.to ? "还没选结束日期" : draft.from > draft.to ? "开始日期不能晚于结束日期" : undefined } })}
            onApplyCustom={() => set({ customDraft: null })}
            onClear={() => set({ preset: "month", customDraft: null, chosen: undefined })}
            onRefresh={() => set({ body: { kind: "ready", report: REPORT_TODAY } })}
            onRetry={() => set({ body: { kind: "ready", report: REPORT_TODAY } })}
            onGoMonth={() => set({ preset: "month", chosen: undefined, body: { kind: "ready", report: REPORT_TODAY } })}
            onOpenRemarks={() => set({ drawer: { view: "list", status: "ready", remarks } })}
            onExport={() => set({ exporting: true })}
          />
        </div>
      </main>
    </div>
  );
}

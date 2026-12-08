"use client";

/**
 * 经营日报（B6）真实页。样子和状态都在 view.tsx、table.tsx、remarks.tsx、export.tsx，开发预览 /dev-preview/daily-report 能切每个状态。
 *
 * PLACEHOLDER(codex)：下面还没接数据和动作，页面一直停在加载中。要接的点（PRD 5、6、7）：
 * - 读业务日历（fetchBusinessCalendar）→ zoneLabel、今天；读不到时 body = calendar-error，不按默认时区算日期。
 * - 时间窗和网址参数（本月 / 上月 / 近 30 天 / 自定义，replace 历史）→ preset、chosen、customDraft；不合法的参数回本月。
 * - GET /api/admin/overview/daily-report?from&to（转发层已有 app/api/admin/overview/daily-report/route.ts）→ 校验后组装 model.ts 的 Report：
 *   asOf 换成 asOfClock、asOfDay，备注的 updatedAt 换成 updatedAtText；503 DAILY_REPORT_NOT_READY → not-ready；
 *   整段不在统计范围 → empty；同条件刷新失败 → ready + refreshFailed，换条件时 loading + switching，迟到的旧结果丢弃。
 * - 活动备注：GET/POST/PUT/DELETE /api/admin/overview/daily-report/remarks（转发层还没有）→ RemarksDrawer 的 state、onSave、onDelete；
 *   409 OVERLAP → overlap，409 VERSION_CONFLICT → conflict，404 → 「这段备注已被删除」；结果未知 → PendingBar 和 lockedIds（幂等键存本标签页）。
 * - 导出：POST /api/admin/overview/daily-report/exports（转发层还没有）→ ExportModal；冻结数据、Excel 生成、重新下载、结果未知的 PendingBar。
 * - 权限：canExport（超级管理员 + overview_b6_export）、审计只读（readOnly、band 不传 onEditRemark/onDeleteRemark）、403 三种结果。
 */
import { DailyReportView } from "./view";

const noop = () => undefined;

export default function DailyReportPage() {
  return (
    <DailyReportView
      zoneLabel={null}
      loadedClock={null}
      preset="month"
      body={{ kind: "loading" }}
      canExport={false}
      band={{ openRemarkId: null, onOpenRemark: noop }}
      onPreset={noop}
      onCustomDraft={noop}
      onApplyCustom={noop}
      onClear={noop}
      onRefresh={noop}
      onRetry={noop}
      onGoMonth={noop}
      onOpenRemarks={noop}
      onExport={noop}
    />
  );
}

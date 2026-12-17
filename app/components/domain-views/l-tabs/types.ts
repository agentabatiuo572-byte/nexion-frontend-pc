/**
 * L 域视图层契约。ActionConfirmReq = 视图构造的操作确认请求(操作确认 显式 edit 契约:调参传 edit,处置/纯动作不传);
 * L 域写动作仅导出/监管报告/排程模板类,真写落 L.report.* / L.export.* / L.regulatory.* / L.param.*;
 * 聚合导出仍需操作确认(confirm + logAudit 落 admin.report_exported 语义);视图参数普通确认批不落 store。
 */
import type { ReactNode } from "react";
import type { OperatorBriefKind, EditSpec, BusinessFormSpec, BusinessFormValue } from "../design-kit";
import type { L2FunnelQuery, L3FinanceQuery, L4OperationsQuery, LBiActions, LBiData } from "@/lib/admin/l-client";
import type { ToastKind } from "@/lib/store/ui";

export type ActionConfirmReq = {
  /** 框上写的短标题，只写动作和对象；action 照旧是记进操作记录的名字（VS-101）。 */
  title?: ReactNode;
  briefKind: OperatorBriefKind;
  action: ReactNode;
  detail: ReactNode;
  amplifies?: boolean;
  reasonMin?: number;
  reasonMax?: number;
  requireReason?: boolean;
  measureReason?: (reason: string) => number;
  edit?: EditSpec;
  businessForm?: BusinessFormSpec;
  completionCopy?: string;
  confirmLabel?: string;
  /** 不能撤回、放出高敏数据的确认传 danger：确认按钮危险色、标题前红底图标。 */
  confirmTone?: "primary" | "danger";
  /** 生效标签，只在 RdPage 里显示。 */
  effect?: ReactNode;
  /** 理由框的占位，按场景写（TX-11）。 */
  reasonPlaceholder?: string;
  initialReason?: string;
  statedBrief?: { impact: string; check: string };
  /** 做决定要核对的事实，常显在理由上面。 */
  facts?: ReactNode;
  /** 传了以后提交中锁住理由，保证显示的就是提交的。 */
  getPendingReason?: () => string | undefined;
  getPendingBusinessValue?: () => BusinessFormValue | undefined;
  run: (reason: string, newValue?: string, businessValue?: BusinessFormValue) => void | Promise<void>;
};

export type LCtx = {
  toast: (s: string, kind?: ToastKind) => void;
  openActionConfirm: (req: ActionConfirmReq) => void;
  closeActionConfirm?: () => void;
  biData?: LBiData | null;
  biLoading?: boolean;
  biError?: string | null;
  l2ReadAt?: number;
  reloadBi?: (purpose?: "keepL2Snapshot" | "readback") => Promise<void>;
  biActions?: LBiActions;
  canExport?: boolean;
  canExportFinanceDetail?: boolean;
  canExportLedger?: boolean;
  canExportNetworkTree?: boolean;
  canGenerateRegulatory?: boolean;
  availableAggregateExportTypes?: readonly string[];
  canAccessReportType?: (reportType: string, containsPii?: boolean) => boolean;
  l2Query?: L2FunnelQuery;
  setL2Query?: (query: L2FunnelQuery) => void;
  l2SliceExportable?: boolean;
  setL2SliceExportable?: (value: boolean) => void;
  l3Query?: L3FinanceQuery;
  setL3Query?: (query: L3FinanceQuery) => void;
  l4Query?: L4OperationsQuery;
  setL4Query?: (query: L4OperationsQuery) => void;
};

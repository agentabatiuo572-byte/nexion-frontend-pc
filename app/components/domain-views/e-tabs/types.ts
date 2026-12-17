import type { useCustomerFilter } from "@/lib/admin/use-customer-filter";
import type { ReactNode } from "react";
import type { OperatorBriefKind, BusinessFormSpec, EditSpec } from "../design-kit";
import type { AdvisorOptionsState, ScopeFilter } from "../advisor-scope";
import type { E4Query } from "./data";
import type { E1BundleDiscount, E1GenerationGateData, E1GenerationGateInput, E1InvalidSku } from "@/lib/admin/e1-client";
import type { E2OnboardingYieldConfig, E2PhoneTier, E2YieldComparison } from "@/lib/admin/e2-client";
import type { useE3Proposals } from "./e3-proposals";
import type { E3OperationMetric, E3Stats } from "@/lib/admin/e3-client";
import type { E4Order, E4OrderDetail } from "@/lib/admin/e4-client";
import type { PendingMutationRecord, PendingRecoveryState } from "@/lib/admin/pending-mutation-store";
import type { FundCommandOrigin, FundCommandEvidence, FundCommandInvestigation, FundInvestigationAccess, FundInvestigationOutcome } from "@/lib/admin/fund-command-investigation";
import type { ProposeSpec } from "@/lib/admin/propose-or-execute";
import type { createA2OperationProposal } from "@/lib/admin/a2-client";
import type { E5Device, E5Overview } from "@/lib/admin/e5-client";
import type { E6ComputeConfigView } from "@/lib/admin/e6-client";
import type { OpsSku, OpsTask } from "@/lib/admin/platform-types";
import type { ToastKind } from "@/lib/store/ui";

export type E6SkuCandidates =
  | { status: "forbidden" | "loading" }
  | { status: "error"; error: string }
  | { status: "ready"; skus: OpsSku[] };

/**
 * E 域子视图共享类型。
 * shell(e-view.tsx)持有全部 store 接线 + 抽屉(SKU/任务/订单详情)+ OperationConfirmModal,
 * 子视图通过 ctx 回调触发写入 —— 真写落点单一来源在 shell,保证 store 接线不散。
 *
 * Mc 显式 edit 契约(2026-06 跨域硬化):调参传 edit{kind,current,unit};处置/纯动作不传 edit。
 */
export type EOp =
  | "sku-save"        // 新增/编辑 SKU(shell 读 form 状态)→ E1 后端 API
  | "sku-delete"      // 删除 SKU(需破坏性理由 + 影响确认)
  | "sku-status"      // 上/下架(真后端 status)
  | "bundle-discount" // App 组合购阶梯折扣(E1 真后端 CAS 配置)
  | "task-status"
  | "task-save"       // 任务全参数编辑(抽屉读 taskForm)→ E2 后端 API
  | "task-create"     // 新增任务(原 submitTask 直调,批6 补 modal)→ E2 后端 API
  | "phone-tier"      // 手机算力档位收益 → E2 后端 API
  | "yield-comparison" // Onboarding 收益对比 → E2 后端 API
  | "param"           // 自由值调参 → E1/E3 后端配置接口;未接后端的 key 直接失败,不写本地 store
  | "param-multi"     // 多字段调参 → businessForm:{kind:"multi-field"} + paramKeys[];逐字段写后端 config
  | "early-access"    // E1 置换侧抢先购专用命令（权限/审计归 E1）
  | "param-fixed"     // 固定值写入 → E1/E3 后端配置接口;不出编辑框
  | "phase-save"      // E1 阶段新增/编辑
  | "phase-archive"   // E1 阶段归档
  | "generation-gate-save"    // E1 代际门新增/编辑
  | "generation-gate-force"   // E1 代际门强制提前开放/撤销
  | "generation-gate-archive" // E1 代际门归档
  | "order-state"     // E4 订单状态推进/回滚
  | "order-refund"    // 退款(放大流出)
  | "order-cancel"    // 取消订单
  | "order-terminal"  // 补建终态(select)
  | "device-activate" // E5 设备激活
  | "device-deactivate" // E5 设备取消激活/解绑
  | "device-batch"    // E5 按用户批量暂停/恢复
;

export interface McSpec {
  briefKind: OperatorBriefKind;
  name: string;             // 确认弹窗标题(动作名)
  op: EOp;
  detail?: string;          // 副文案(覆盖默认)
  content?: ReactNode;
  amplify?: boolean;        // 放大资金流出 → OperationConfirmModal amplifies={true} → B1 覆盖率护栏
  edit?: EditSpec;          // 显式 edit 契约:仅自由值/select 调参传
  businessForm?: BusinessFormSpec;
  paramKey?: string;
  paramKeys?: { key: string; paramKey: string }[];  // param-multi:businessForm 字段 key → param key 映射
  fixedVal?: string;        // param-fixed / 处置固定写入值
  target?: string;          // 稳定实体 ID(sku-status / sku-delete 等)
  isNew?: boolean;          // sku-save:新增 vs 编辑
  hasImg?: boolean;         // sku-save:含商品媒体(商品主图或商品视频)
  status?: string;          // sku-status:"on"|"off"
  taskId?: string;          // PHONE 任务 id
  phoneTier?: number;
  phoneField?: "dailyUsdt" | "dailyNex";
  comparisonKey?: string;
  comparisonField?: "label" | "dailyUsdt" | "dailyNex";
  phaseId?: string;
  generationGateId?: string;
  generationGate?: E1GenerationGateInput;
  orderId?: string;         // 退款 / 取消 / 补建终态目标订单
  refundFacts?: { originalAmountUsdt: string | null; wholeOrderTerminal: true; promotionRecovery: "WHOLE_ORDER"; coveragePreview: "FULL_REFUND" };
  title?: ReactNode;        // 框上的短标题；name 照旧记进操作记录
  effect?: ReactNode;       // E4 确认框：生效标签、确认按钮文字、要核对的事实
  confirmLabel?: string;
  confirmTone?: "primary" | "danger";
  coverageLead?: ReactNode;
  facts?: ReactNode;
  statedBrief?: { impact: string; check: string };
  reasonPlaceholder?: string;
  deviceId?: number;        // E5 后端设备主键
  deviceNo?: string;        // E5 展示编号(instanceNo)
  deviceAction?: "activate" | "force-activate" | "deactivate" | "unbind";
  userId?: number;
}
export type Mc = McSpec | null;

/** E4 结果未确认的提案。原内容、理由和命令号一起存，重试只能原样发（OP-94）。 */
export type E4PendingCommand = PendingMutationRecord & { label: string; orderNo: string; spec: ProposeSpec; commandOrigin?: FundCommandOrigin; request?: Parameters<typeof createA2OperationProposal>[0]; receivedTicketId?: string; creationConfirmed?: boolean; verifiedNotExecuted?: true; proposalStatus?: "pending" | "approved" | "rejected" | "withdrawn" | "expired" };

/** 订单行(队列 / 状态机派生)。 */
export type EOrder = Omit<E4Order, "orderedAt"> & { orderedAt?: string };

/** 子视图上下文:派生读 + 打开抽屉/操作确认 + toast。全部由 shell 注入,子视图无自有 store。 */
export interface EViewCtx {
  pE: (k: string) => string;
  openActionConfirm: (m: McSpec) => void;
  toast: (msg: string, kind?: ToastKind) => void;
  // E1 商品目录 & 上架门
  canWriteE1: boolean;
  skus: OpsSku[];
  /** 被逐行判定拒绝的 SKU(字段不合规)。页面必须具名展示,不得静默丢弃。 */
  e1InvalidSkus: E1InvalidSku[];
  e1Loading: boolean;
  e1Error: string | null;
  e1Gates: E1GenerationGateData | null;
  e1BundleDiscount: E1BundleDiscount | null;
  phaseCur: string;                              // 当前 Phase,仅来自 E1 后端 generation-gates
  refreshE1: () => Promise<void>;
  openSku: (skuId?: string, unlockPhase?: string) => void; // 打开 SKU 抽屉;可预选当前解锁阶段
  delSku: (skuId: string, displayName: string) => void;
  // E6 手机任务、档位与引导收益沿用原 E2 权限。
  canReadE2: boolean;
  canWriteE2: boolean;
  tasks: OpsTask[];
  phoneTiers: E2PhoneTier[];
  yieldComparisons: E2YieldComparison[];
  e6SkuCandidates: E6SkuCandidates;
  refreshE6SkuCandidates: () => Promise<boolean>;
  e2Loading: boolean;
  e2Error: string | null;
  e2TaskCatalogReady: boolean;
  e2TaskLoading: boolean;
  e2TasksReadAt?: number;
  e2TiersReadAt?: number;
  e2RhythmRevision: number;
  refreshE2Tasks: () => Promise<boolean>;
  refreshE2Tiers: () => Promise<E2OnboardingYieldConfig | undefined>;
  refreshE2: (fresh?: boolean) => Promise<{ taskCatalogReady: boolean; phone?: E2OnboardingYieldConfig }>;
  openAddTask: () => void;
  openEditTask: (t: OpsTask) => void;        // 编辑任务全字段(预填抽屉)
  // E3 生命周期 & Trade-in(配置/指标/tx 监控均走后端 API)
  canWriteE3: boolean;
  e3Proposals: ReturnType<typeof useE3Proposals>;
  e3Ready: boolean;
  e3Loading: boolean;
  e3Error: string | null;
  e3Stats: E3Stats | null;
  e3Operations: E3OperationMetric[];
  refreshE3: () => Promise<void>;
  // E4 订单状态机
  canWriteE4: boolean;
  canRefundE4: boolean;
  orders: EOrder[];
  e4Loading: boolean;
  e4Refreshing: boolean;
  e4Error: string | null;
  e4ReadBlock?: string;
  e4OrderWriteBlock: (operation: string, retry?: E4PendingCommand) => string | undefined;
  e4Total: number;
  e4Query: E4Query;
  e4KeywordInput: string;
  e4Counts: Record<string, number> | null;
  e4CountsFailed: boolean;
  e4ReadAt: string;
  e4Scope: ScopeFilter;
  e4Advisors: AdvisorOptionsState;
  e4CustomerFilter: ReturnType<typeof useCustomerFilter>;
  updateE4Query: (patch: Partial<E4Query>) => void;
  setE4KeywordInput: (keyword: string) => void;
  clearE4Filters: () => void;
  refreshE4: () => Promise<unknown>;
  orderState: (o: EOrder) => string;
  e4Pending: E4PendingCommand[];
  e4ReceiptAttempts: { fingerprint: string; commandKey: string; orderNo: string; createdAt: number }[];
  checkE4Receipt: (record: EViewCtx["e4ReceiptAttempts"][number]) => Promise<void>;
  e4PendingNotes: Record<string, string>;
  e4InvestigationResults: Record<string, FundInvestigationOutcome>;
  e4InvestigationAccess: (record: E4PendingCommand) => FundInvestigationAccess;
  checkE4Investigation: (record: E4PendingCommand, evidence?: FundCommandEvidence) => Promise<FundCommandInvestigation | null>;
  e4RecoveryState: (record: E4PendingCommand) => PendingRecoveryState;
  e4Retrying: string;
  retryE4Pending: (record: E4PendingCommand) => Promise<void>;
  checkE4Pending: (record: E4PendingCommand) => Promise<void>;
  canQueryE4: boolean;
  releaseE4Pending: (record: E4PendingCommand) => void;
  selOrder: EOrder | null;
  e4Detail: E4OrderDetail | null;
  e4DetailLoading: boolean;
  e4DetailError: string | null;
  openOrder: (o: EOrder) => void;
  closeOrder: () => void;
  // E5 设备管理（E6 手机复用相同动作和权限）
  canReadE5: boolean;
  canWriteE5: boolean;
  canForceActivateE5: boolean;
  canUnbindE5: boolean;
  runE5DeviceAction: (deviceId: number, action: "activate" | "deactivate", reason: string) => Promise<void>;
  runE5UserBatch: (userId: number, paused: boolean, reason: string) => Promise<void>;
  e5Devices: E5Device[];
  e5Overview: E5Overview | null;
  e5Loading: boolean;
  e5PhoneReadAt?: number;
  e5PhoneSnapshotReady?: boolean;
  /** 设备库存这一面自己的失败态:表体只以它为准,不被概览的故障连坐(zentao #44)。 */
  e5DeviceError: string | null;
  /** 概览面的失败态;单独呈现,不隐藏设备行。 */
  e5OverviewError: string | null;
  e5Page: number;
  e5PageSize: number;
  e5Total: number;
  e5Keyword: string;
  e5StateFilter: string;
  e5SourceFilter: string;
  e5ProductFilter: string;
  setE5Keyword: (value: string) => void;
  setE5StateFilter: (value: string) => void;
  setE5SourceFilter: (value: string) => void;
  setE5ProductFilter: (value: string) => void;
  setE5Page: (page: number) => void;
  setE5PageSize: (pageSize: number) => void;
  refreshE5: () => Promise<boolean>;
  // E6 算力与设备配置(开关/系数/显卡映射/下载内容均走后端 config API,聚合视图)
  canReadE6: boolean;
  canWriteE6: boolean;
  canToggleE6: boolean;
  e6Config: E6ComputeConfigView | null;
  e6Loading: boolean;
  e6ReadAt?: number;
  e6Error: string | null;
  refreshE6: (fresh?: boolean) => Promise<boolean>;
}

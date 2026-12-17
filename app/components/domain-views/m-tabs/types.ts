/**
 * 客服中心域 M 视图层契约 —— 由 I8/I9 迁出重组:
 *  - ActionConfirmReq = 操作确认(顾问推送调参 / 受众圈定传 edit;类别启停 / 话术发布 / 模板发布 /
 *    工单升级 / 主动发起 / 互转等处置不传 —— 显式 edit 契约同全域);
 *  - ConfirmReq = 普通确认;
 *  - 真写键前缀沿用 I.support.* / I.session.* 作为后端 adapter key,与 nav 域 code M 解耦。
 */

export type { ActionConfirmReq, ConfirmReq, ConfirmChip } from "../k-tabs/types";
import type { ToastKind } from "@/lib/store/ui";
import type { MCommandRecord } from "@/lib/admin/m-pending-commands";
import type { MSupportAgent } from "@/lib/admin/m-client";
import type { PendingRecoveryState } from "@/lib/admin/pending-mutation-store";

export type SupportScopeNotice = string | { text: string; page: "M1" | "M3" };
export type MWriteFailure = { kind: "failed" | "blocked" | "unknown"; message: string };
export type MWriteFailureHandler = (message: string, failure: MWriteFailure) => void;
export type MActionConfirmReq = import("../k-tabs/types").ActionConfirmReq & { m3DraftKey?: string };
export type M1LiveSource = "conversations" | "roster";

export type MCtx = {
  openingWorkbench?: boolean;
  pget: (k: string) => string | undefined;
  params: Record<string, string>;
  setParam: (k: string, v: string, meta: { action: string; reason: string; idempotencyKey?: string; commandKey?: string; onBackendResult?: (result: unknown) => void; /** 传了就把失败原因交给调用方，写在确认框里，不弹 toast。 */ onFailure?: MWriteFailureHandler }) => Promise<boolean>;
  refreshConversations: (options?: { manualRetry?: true }) => Promise<void>;
  refreshConversation: (no: string, receipt?: unknown) => void;
  refreshContent: () => Promise<void>;
  refreshLiveSource: (source: M1LiveSource) => Promise<void>;
  liveSourceRefreshing: Partial<Record<M1LiveSource, boolean>>;
  refreshM5Roster: (fresh: boolean, isCurrent: () => boolean) => Promise<MSupportAgent[]>;
  /** A full content load is running; availability flags are not final yet. */
  contentLoading: boolean;
  /** Re-reads only the knowledge base. A full refresh rebuilds the open conversation and would close the picker. */
  refreshKnowledge: () => Promise<import("./data").SupportFaq[]>;
  refreshTemplates: (isCurrent?: () => boolean, signal?: AbortSignal) => Promise<void>;
  loadConversationDetail: (no: string, signal?: AbortSignal, includeCustomerProfile?: boolean) => Promise<import("./data").SessionConvo | undefined>;
  /** notice 是权限失效时给人看的话，放在这页顶部，不随会话和本组件重置。 */
  invalidateScope: (conversationNo?: string, customerId?: string, notice?: SupportScopeNotice, changedAssignmentKey?: string) => void;
  scopeNotice?: { text: string; dismiss: () => void };
  /** 原操作重试被拒绝或已过期时，给现有确认框提供禁用原因。 */
  commandReplayBlockReason: (prefix: string) => string | undefined;
  sharedWriteRecoveries: () => { record: MCommandRecord; objects: string[]; state: PendingRecoveryState; queryError?: string; failed?: boolean }[];
  sharedWriteBlockReason: (...paths: string[]) => string | undefined;
  querySharedWrite: (record: MCommandRecord) => Promise<"succeeded" | "not-executed" | undefined>;
  retrySharedWrite: (record: MCommandRecord, onFailure?: MWriteFailureHandler) => Promise<boolean>;
  /** 核实后解除：只清这一条已标记拒绝的原记录，不发请求。记录已变化时返回 false。 */
  sharedWriteReleaseSnapshot: (record: MCommandRecord) => string | undefined;
  releaseSharedWrite: (record: MCommandRecord) => boolean;
  releaseRejectedSharedWrite: (record: MCommandRecord) => boolean;
  annotationReplayed?: MCommandRecord;
  addCustomerTag: (convoId: string, tag: string) => Promise<boolean>;
  removeCustomerTag: (convoId: string, tag: string) => Promise<boolean>;
  addCustomerNote: (convoId: string, text: string) => Promise<boolean>;
  removeCustomerNote: (convoId: string, noteId: string, reason?: string, onFailure?: (message: string) => void) => Promise<boolean>;
  toast: (s: string, kind?: ToastKind) => void;
  /** M5 未绑定策略的「等待分配提醒」分钟数；未读到时按 5 分钟。 */
  unboundAlertMinutes?: number;
  openActionConfirm: (req: MActionConfirmReq & { briefKind: import("../design-kit").OperatorBriefKind }) => void;
  closeActionConfirm?: (request: import("../k-tabs/types").ActionConfirmReq) => void;
  actionConfirm?: import("../k-tabs/types").ActionConfirmReq | null;
  openConfirm: (req: import("../k-tabs/types").ConfirmReq) => void;
};

/** One M5 block can complete its own validated read independently. */
export type M5ReadHandle = { refresh: () => Promise<boolean> };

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

export type SupportScopeNotice = string | { text: string; page: "M1" | "M3" };

export type MCtx = {
  pget: (k: string) => string | undefined;
  params: Record<string, string>;
  setParam: (k: string, v: string, meta: { action: string; reason: string; idempotencyKey?: string; commandKey?: string; onBackendResult?: (result: unknown) => void; /** 传了就把失败原因交给调用方，写在确认框里，不弹 toast。 */ onFailure?: (message: string) => void }) => Promise<boolean>;
  refreshConversations: (options?: { manualRetry?: true }) => Promise<void>;
  refreshConversation: (no: string, receipt?: unknown) => void;
  refreshContent: () => Promise<void>;
  /** M5 recovery needs a fresh authoritative snapshot before another edit. */
  refreshM5Content?: () => Promise<void>;
  /** A full content load is running; availability flags are not final yet. */
  contentLoading: boolean;
  /** Re-reads only the knowledge base. A full refresh rebuilds the open conversation and would close the picker. */
  refreshKnowledge: () => Promise<import("./data").SupportFaq[]>;
  refreshTemplates: () => Promise<void>;
  loadConversationDetail: (no: string, signal?: AbortSignal, includeCustomerProfile?: boolean) => Promise<import("./data").SessionConvo | undefined>;
  /** notice 是权限失效时给人看的话，放在这页顶部，不随会话和本组件重置。 */
  invalidateScope: (conversationNo?: string, customerId?: string, notice?: SupportScopeNotice, changedAssignmentKey?: string) => void;
  scopeNotice?: { text: string; dismiss: () => void };
  /** 原操作重试被拒绝或已过期时，给现有确认框提供禁用原因。 */
  commandReplayBlockReason: (prefix: string) => string | undefined;
  /** 共用写入按原操作重试被明确拒绝、还没解除的记录（只有本人的），objects 是它锁住的对象（OP-93 第 2、8 条）。 */
  rejectedSharedWrites: () => { record: MCommandRecord; objects: string[] }[];
  /** 写这个地址会不会被上面某条记录锁住；和发送前的判断同一套对象。 */
  sharedWriteLocked: (path: string) => boolean;
  /** 核实后解除：只清这一条已标记拒绝的原记录，不发请求。记录已变化时返回 false。 */
  releaseRejectedSharedWrite: (record: MCommandRecord) => boolean;
  addCustomerTag: (convoId: string, tag: string) => Promise<boolean>;
  removeCustomerTag: (convoId: string, tag: string) => Promise<boolean>;
  addCustomerNote: (convoId: string, text: string) => Promise<boolean>;
  removeCustomerNote: (convoId: string, noteId: string, reason?: string, onFailure?: (message: string) => void) => Promise<boolean>;
  toast: (s: string, kind?: ToastKind) => void;
  /** M5 未绑定策略的「等待分配提醒」分钟数；未读到时按 5 分钟。 */
  unboundAlertMinutes?: number;
  openActionConfirm: (req: import("../k-tabs/types").ActionConfirmReq & { briefKind: import("../design-kit").OperatorBriefKind }) => void;
  closeActionConfirm?: (request: import("../k-tabs/types").ActionConfirmReq) => void;
  actionConfirm?: import("../k-tabs/types").ActionConfirmReq | null;
  openConfirm: (req: import("../k-tabs/types").ConfirmReq) => void;
};

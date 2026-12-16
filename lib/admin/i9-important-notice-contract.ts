import type { AdminIdentity } from "./admin-identity";

/** 重要消息弹窗模板：接口形状、字段路径和字数上限（后端 docs/PRD/B303-重要消息弹窗.md，产品规则见 PRD §3、§6.1）。 */
export const NOTICE_LANGUAGES = ["zh", "en", "vi"] as const;
export type NoticeLanguage = (typeof NOTICE_LANGUAGES)[number];

export const NOTICE_TEXT_FIELDS = ["title", "reward", "body", "note", "buttonLabel"] as const;
export type NoticeTextField = (typeof NOTICE_TEXT_FIELDS)[number];
export type NoticeText = Record<NoticeTextField, string>;
export type NoticeContent = Record<NoticeLanguage, NoticeText>;

export const NOTICE_EVENT_KEYS = [
  "VRANK_V1", "VRANK_V2", "VRANK_V3", "VRANK_V4", "VRANK_V5", "VRANK_V6", "VRANK_V7", "VRANK_V8",
  "FIRST_PURCHASE", "FIRST_WITHDRAWAL", "WITHDRAWAL_FROZEN", "PURCHASE_REVIEW",
] as const;
export type NoticeEventKey = (typeof NOTICE_EVENT_KEYS)[number];

export type NoticeTargetType = "IM" | "SUPPORT_CHAT" | "PAGE";
export type SupportImTool = "TELEGRAM" | "WHATSAPP" | "OTHER";

/** 运营能改的部分，也是保存时整套提交的内容。 */
export interface NoticeDraft {
  content: NoticeContent;
  targetType: NoticeTargetType;
  imTool: SupportImTool | null;
  imLink: string | null;
  pageRoute: string | null;
  validDays: number;
}

export interface NoticeTemplate extends NoticeDraft {
  eventKey: NoticeEventKey;
  category: "CONGRATS" | "FUNDS";
  enabled: boolean;
  version: number;
  enabledAt: string | null;
  updatedAt: string | null;
  updatedBy: number | null;
  updatedByName: string | null;
  updatedByUsername: string | null;
  updatedByIdentity?: AdminIdentity | null;
  generatedUsers: number;
  shownUsers: number;
  actedUsers: number;
}

export interface NoticeOverview {
  templates: NoticeTemplate[];
  /** 有服务资格、账号有效但没填 IM 链接的专属客服人数。 */
  missingImCount: number;
  pages: { value: string; label: string }[];
  requiredLanguages: NoticeLanguage[];
}

export interface NoticeSaveRequest extends NoticeDraft {
  enabled: boolean;
  expectedVersion: number;
  reason: string;
}

/** 后端 data.field 的取值，界面按它把错误放到对应的栏。 */
export type NoticeFieldPath = `content.${NoticeLanguage}.${NoticeTextField}` | "targetType" | "imTool" | "imLink" | "pageRoute" | "validDays";

/** 按 UTF-16 计长。 */
export const noticeTextLimit = (field: NoticeTextField, language: NoticeLanguage): number =>
  ({ title: 14, reward: 16, body: 40, note: 40, buttonLabel: 12 })[field] * (language === "zh" ? 1 : 2);

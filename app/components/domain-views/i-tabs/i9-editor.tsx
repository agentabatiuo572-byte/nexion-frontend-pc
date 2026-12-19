"use client";

/**
 * 重要消息弹窗 · 编辑/查看抽屉（受控组件，不发请求、不读登录态）。
 * 负责三语五项并排输入、去向与兜底 IM/站内页面、有效天数及右侧 360px App 静帧预览。
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent } from "react";
import { AlertTriangle, Award, ChevronRight, Gift, Info, Lock, Wallet, type LucideIcon } from "lucide-react";
import {
  AdminIdentityInline,
  Button,
  Drawer,
  Explain,
  Input,
  Notice,
  NumberInput,
  Segments,
  Select,
  type DrawerNav,
  type SelectOption,
} from "@/app/components/rd";
import { businessZone, parseBusinessTime } from "@/lib/admin/business-time";
import {
  NOTICE_EVENT_KEYS,
  NOTICE_LANGUAGES,
  noticeTextLimit,
  type NoticeContent,
  type NoticeDraft,
  type NoticeEventKey,
  type NoticeFieldPath,
  type NoticeLanguage,
  type NoticeTargetType,
  type NoticeTemplate,
  type NoticeTextField,
  type SupportImTool,
} from "@/lib/admin/i9-important-notice-contract";
import { I9Preview } from "./i9-preview";

export interface I9EventMeta {
  readonly eventKey: NoticeEventKey;
  readonly shortName: string;
  readonly fullName: string;
  readonly group: "rank" | "milestone" | "funds";
  readonly category: "CONGRATS" | "FUNDS";
  readonly icon: LucideIcon;
}

export const I9_EVENT_META: Readonly<Record<NoticeEventKey, I9EventMeta>> = {
  VRANK_V1: { eventKey: "VRANK_V1", shortName: "V1", fullName: "等级晋升 V1", group: "rank", category: "CONGRATS", icon: Award },
  VRANK_V2: { eventKey: "VRANK_V2", shortName: "V2", fullName: "等级晋升 V2", group: "rank", category: "CONGRATS", icon: Award },
  VRANK_V3: { eventKey: "VRANK_V3", shortName: "V3", fullName: "等级晋升 V3", group: "rank", category: "CONGRATS", icon: Award },
  VRANK_V4: { eventKey: "VRANK_V4", shortName: "V4", fullName: "等级晋升 V4", group: "rank", category: "CONGRATS", icon: Award },
  VRANK_V5: { eventKey: "VRANK_V5", shortName: "V5", fullName: "等级晋升 V5", group: "rank", category: "CONGRATS", icon: Award },
  VRANK_V6: { eventKey: "VRANK_V6", shortName: "V6", fullName: "等级晋升 V6", group: "rank", category: "CONGRATS", icon: Award },
  VRANK_V7: { eventKey: "VRANK_V7", shortName: "V7", fullName: "等级晋升 V7", group: "rank", category: "CONGRATS", icon: Award },
  VRANK_V8: { eventKey: "VRANK_V8", shortName: "V8", fullName: "等级晋升 V8", group: "rank", category: "CONGRATS", icon: Award },
  FIRST_PURCHASE: { eventKey: "FIRST_PURCHASE", shortName: "首次购买成功", fullName: "首次购买成功", group: "milestone", category: "CONGRATS", icon: Gift },
  FIRST_WITHDRAWAL: { eventKey: "FIRST_WITHDRAWAL", shortName: "首次提现到账", fullName: "首次提现到账", group: "milestone", category: "CONGRATS", icon: Gift },
  WITHDRAWAL_FROZEN: { eventKey: "WITHDRAWAL_FROZEN", shortName: "提现已暂停", fullName: "提现已暂停", group: "funds", category: "FUNDS", icon: Wallet },
  PURCHASE_REVIEW: { eventKey: "PURCHASE_REVIEW", shortName: "付款确认中", fullName: "付款确认中", group: "funds", category: "FUNDS", icon: Wallet },
};

export const I9_LANG_LABELS: Readonly<Record<NoticeLanguage, string>> = {
  zh: "中文",
  en: "英文",
  vi: "越南语",
};

export const I9_FIELD_LABELS: Readonly<Record<NoticeTextField, string>> = {
  title: "标题",
  reward: "奖励",
  body: "正文",
  note: "说明",
  buttonLabel: "按钮文字",
};

export const I9_TARGET_LABELS: Readonly<Record<NoticeTargetType, string>> = {
  IM: "顾问 IM",
  SUPPORT_CHAT: "站内专属客服",
  PAGE: "站内页面",
};

export const I9_IM_TOOL_META: Readonly<Record<SupportImTool, { label: string; help: string; placeholder: string }>> = {
  TELEGRAM: {
    label: "Telegram",
    help: "https:// 开头，域名是 t.me，后面要有内容，例如 https://t.me/uvel_vip 或 https://t.me/+84901234567",
    placeholder: "例如：https://t.me/uvel_vip",
  },
  WHATSAPP: {
    label: "WhatsApp",
    help: "https:// 开头，域名是 wa.me，后面要有号码，例如 https://wa.me/84901234567",
    placeholder: "例如：https://wa.me/84901234567",
  },
  OTHER: {
    label: "其他",
    help: "https:// 开头的任意链接，例如 https://zalo.me/84901234567",
    placeholder: "例如：https://zalo.me/84901234567",
  },
};

export function formatI9MonthDay(iso: string | null | undefined): string {
  if (!iso || !iso.trim()) return "";
  const ts = parseBusinessTime(iso.trim());
  if (!Number.isFinite(ts)) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: businessZone().zoneId,
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(ts);
  const mm = parts.find((p) => p.type === "month")?.value ?? "";
  const dd = parts.find((p) => p.type === "day")?.value ?? "";
  return mm && dd ? `${mm}-${dd}` : "";
}

export function formatI9ShortDateTime(iso: string | null | undefined): string {
  if (!iso || !iso.trim()) return "";
  const ts = parseBusinessTime(iso.trim());
  if (!Number.isFinite(ts)) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: businessZone().zoneId,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ts);
  const mm = parts.find((p) => p.type === "month")?.value ?? "";
  const dd = parts.find((p) => p.type === "day")?.value ?? "";
  const hh = parts.find((p) => p.type === "hour")?.value ?? "";
  const mi = parts.find((p) => p.type === "minute")?.value ?? "";
  return mm && dd && hh && mi ? `${mm}-${dd} ${hh}:${mi}` : "";
}

export function formatI9Modifier(template: Pick<NoticeTemplate, "updatedBy" | "updatedByName" | "updatedByUsername" | "updatedByIdentity">): {
  primary: string;
  updatedByIdentity?: NoticeTemplate["updatedByIdentity"];
  account: string | null;
} | null {
  const name = template.updatedByName?.trim() || "";
  const username = template.updatedByUsername?.trim() || "";
  if (name) {
    return { primary: name, account: username && username !== name ? username : null, updatedByIdentity: template.updatedByIdentity };
  }
  if (username) {
    return { primary: username, account: null, updatedByIdentity: template.updatedByIdentity };
  }
  if (template.updatedBy !== null) {
    return { primary: "账号已删除", account: null, updatedByIdentity: template.updatedByIdentity };
  }
  return null;
}

export function isI9TemplateContentEmpty(content: NoticeContent): boolean {
  return NOTICE_LANGUAGES.every((lang) => {
    const t = content[lang];
    return !t.title.trim() && !t.reward.trim() && !t.body.trim() && !t.note.trim() && !t.buttonLabel.trim();
  });
}

export function isI9DraftEqual(a: NoticeDraft, b: NoticeDraft): boolean {
  if (
    a.targetType !== b.targetType
    || a.imTool !== b.imTool
    || (a.imLink ?? null) !== (b.imLink ?? null)
    || (a.pageRoute ?? null) !== (b.pageRoute ?? null)
    || a.validDays !== b.validDays
  ) {
    return false;
  }
  for (const lang of NOTICE_LANGUAGES) {
    const la = a.content[lang];
    const lb = b.content[lang];
    if (
      la.title !== lb.title
      || la.reward !== lb.reward
      || la.body !== lb.body
      || la.note !== lb.note
      || la.buttonLabel !== lb.buttonLabel
    ) {
      return false;
    }
  }
  return true;
}

function getPlaceholders(
  eventKey: NoticeEventKey,
  category: "CONGRATS" | "FUNDS",
  targetType: NoticeTargetType,
): Record<NoticeLanguage, Record<NoticeTextField, string>> {
  if (category === "FUNDS") {
    const isFrozen = eventKey === "WITHDRAWAL_FROZEN";
    return {
      zh: {
        title: isFrozen ? "例如：提现已暂停" : "例如：付款正在确认中",
        reward: "",
        body: isFrozen ? "例如：款项暂不可用，客服可以帮你核查。" : "例如：请勿再次付款。需要帮助可以联系客服。",
        note: "例如：需要帮助可以随时联系客服。",
        buttonLabel: "例如：联系客服",
      },
      en: {
        title: isFrozen ? "e.g. Withdrawal paused" : "e.g. Confirming your payment",
        reward: "",
        body: isFrozen ? "e.g. Support can help review this." : "e.g. Please do not pay again.",
        note: "e.g. Contact support any time.",
        buttonLabel: "e.g. Contact support",
      },
      vi: {
        title: isFrozen ? "VD: Lệnh rút đang tạm dừng" : "VD: Đang xác nhận thanh toán",
        reward: "",
        body: isFrozen ? "VD: Bộ phận hỗ trợ có thể kiểm tra giúp bạn." : "VD: Vui lòng không thanh toán lại.",
        note: "VD: Liên hệ hỗ trợ bất cứ lúc nào.",
        buttonLabel: "VD: Liên hệ hỗ trợ",
      },
    };
  }

  const byAdvisor = targetType === "IM";
  const page = targetType === "PAGE";
  const button = {
    zh: byAdvisor ? "例如：联系专属顾问" : page ? "例如：去看看" : "例如：联系专属客服",
    en: byAdvisor ? "e.g. Contact your advisor" : page ? "e.g. Take a look" : "e.g. Contact support",
    vi: byAdvisor ? "VD: Liên hệ cố vấn" : page ? "VD: Xem ngay" : "VD: Liên hệ hỗ trợ",
  };
  const advisorBody = {
    zh: "例如：请联系你的专属顾问，领取奖励。",
    en: "e.g. Contact your advisor to claim your reward.",
    vi: "VD: Liên hệ cố vấn để nhận thưởng.",
  };
  if (eventKey === "FIRST_PURCHASE") {
    return {
      zh: {
        title: "例如：首次购买成功",
        reward: "例如：新人购机礼",
        body: byAdvisor ? advisorBody.zh : "例如：设备已经发放到你的账户。",
        note: byAdvisor ? "例如：顾问还能帮你解决设备离线、账单和资金等问题。" : "例如：有问题可以随时联系客服。",
        buttonLabel: page ? "例如：查看我的设备" : button.zh,
      },
      en: {
        title: "e.g. First purchase complete",
        reward: "e.g. New buyer gift",
        body: byAdvisor ? advisorBody.en : "e.g. Your device has been added.",
        note: byAdvisor ? "e.g. Your advisor can also help with billing." : "e.g. Contact support any time.",
        buttonLabel: page ? "e.g. View my devices" : button.en,
      },
      vi: {
        title: "VD: Mua hàng lần đầu thành công",
        reward: "VD: Quà cho người mua mới",
        body: byAdvisor ? advisorBody.vi : "VD: Thiết bị đã vào tài khoản.",
        note: byAdvisor ? "VD: Cố vấn cũng hỗ trợ về hóa đơn." : "VD: Liên hệ hỗ trợ bất cứ lúc nào.",
        buttonLabel: page ? "VD: Xem thiết bị của tôi" : button.vi,
      },
    };
  }

  if (eventKey === "FIRST_WITHDRAWAL") {
    return {
      zh: {
        title: "例如：首次提现已到账",
        reward: "例如：首提加赠礼包",
        body: byAdvisor ? advisorBody.zh : page ? "例如：首笔提现已完成。" : "例如：首笔提现已完成，有疑问可以随时找专属客服。",
        note: byAdvisor ? "例如：顾问还能帮你解决设备离线、账单和资金等问题。" : "例如：有疑问可以随时找专属客服。",
        buttonLabel: button.zh,
      },
      en: {
        title: "e.g. First withdrawal complete",
        reward: "e.g. First withdrawal gift",
        body: byAdvisor ? advisorBody.en : "e.g. Your first withdrawal is complete.",
        note: "e.g. Reach out any time.",
        buttonLabel: button.en,
      },
      vi: {
        title: "VD: Rút tiền lần đầu thành công",
        reward: "VD: Quà rút tiền lần đầu",
        body: byAdvisor ? advisorBody.vi : "VD: Lệnh rút đầu tiên đã hoàn tất.",
        note: "VD: Liên hệ bất cứ khi nào bạn cần.",
        buttonLabel: button.vi,
      },
    };
  }

  const level = eventKey.replace("VRANK_", "");
  return {
    zh: {
      title: `例如：恭喜成为 ${level} 用户`,
      reward: `例如：${level} 升级礼包`,
      body: byAdvisor ? `例如：请联系你的专属顾问，领取 ${level} 升级奖励。` : `例如：你已经升到 ${level}。`,
      note: byAdvisor ? "例如：顾问还能帮你解决设备离线、账单和资金等问题。" : "例如：有问题可以随时联系客服。",
      buttonLabel: button.zh,
    },
    en: {
      title: `e.g. You've reached ${level}`,
      reward: `e.g. ${level} upgrade gift pack`,
      body: byAdvisor ? advisorBody.en : `e.g. You are now ${level}.`,
      note: byAdvisor ? "e.g. Your advisor can also help with billing." : "e.g. Contact support any time.",
      buttonLabel: button.en,
    },
    vi: {
      title: `VD: Chúc mừng bạn đã đạt ${level}`,
      reward: `VD: Gói quà nâng cấp ${level}`,
      body: byAdvisor ? advisorBody.vi : `VD: Bạn đã lên ${level}.`,
      note: byAdvisor ? "VD: Cố vấn cũng hỗ trợ về hóa đơn." : "VD: Liên hệ hỗ trợ bất cứ lúc nào.",
      buttonLabel: button.vi,
    },
  };
}

function stripNewlines(raw: string): string {
  return raw.replace(/\r\n|\r|\n/g, " ");
}

function AutoTextArea({
  value,
  onChange,
  multi,
  placeholder,
  ariaLabel,
  invalid,
  readOnly,
  maxLengthLimit,
  fieldKey,
}: {
  value: string;
  onChange: (next: string) => void;
  multi?: boolean;
  placeholder: string;
  ariaLabel: string;
  invalid?: boolean;
  readOnly?: boolean;
  maxLengthLimit: number;
  fieldKey: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const len = value.length;
  const over = len > maxLengthLimit;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(multi ? 52 : 32, el.scrollHeight)}px`;
  }, [value, multi, placeholder]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      el.style.height = "auto";
      el.style.height = `${Math.max(multi ? 52 : 32, el.scrollHeight)}px`;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [multi]);

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (readOnly) return;
    const text = event.clipboardData.getData("text");
    if (!/[\r\n]/.test(text)) return;
    event.preventDefault();
    const cleaned = stripNewlines(text);
    const el = event.currentTarget;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    onChange(`${value.slice(0, start)}${cleaned}${value.slice(end)}`);
  };

  return (
    <div className="i9-cbox">
      <textarea
        ref={ref}
        data-i9-field={fieldKey}
        className={`i9-ta${multi ? " i9-ta--multi" : ""}`}
        rows={multi ? 2 : 1}
        aria-label={ariaLabel}
        aria-invalid={invalid ? true : undefined}
        placeholder={placeholder}
        readOnly={readOnly}
        value={value}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
        }}
        onPaste={handlePaste}
        onChange={(event) => {
          if (readOnly) return;
          onChange(stripNewlines(event.target.value));
        }}
      />
      <span className="i9-cnt" data-over={over ? "" : undefined}>
        {len}/{maxLengthLimit}
      </span>
    </div>
  );
}

export interface I9EditorBanner {
  tone: "warn" | "danger" | "progress";
  title: string;
  detail: string;
}

export interface I9EditorLockedAction {
  note: string;
  primaryLabel: string;
  onPrimary: () => void;
  primaryLoading?: boolean;
}

export interface I9EditorState {
  eventKey: NoticeEventKey;
  baseline: NoticeTemplate;
  draft: NoticeDraft;
  /** 有效天数原始输入串（用于保留空串、0、小数等中间输入，不静默改回有效值）。 */
  validDaysInput?: string;
  /** 按 NoticeFieldPath 定位的字段错误（前端规则校验或后端 422 data.field 映射）。 */
  fieldErrors?: Partial<Record<NoticeFieldPath, string>>;
  /** 抽屉内容区顶部横幅（如页面不可选失败、内容不同、结果未知、暂未查到原操作）。 */
  banner?: I9EditorBanner | null;
  /** 覆盖底栏禁止保存的说明；不传且未改时默认提示「还没有改动，不能保存」。 */
  saveBlockedReason?: string | null;
  /** 结果未知、冲突待刷新、内容不同等锁定态，输入控件只读。 */
  locked?: boolean;
  /** 锁定态的底栏替代动作（如「查询原操作」「按原操作重试」）。 */
  lockedAction?: I9EditorLockedAction | null;
  /** 受控预览语言；不传时由抽屉内部状态管理，默认中文。 */
  previewLanguage?: NoticeLanguage;
  /** 所选站内页面已不在 pages 清单时，展示给运营的原页面名称；缺省时展示「原页面已不可选」。 */
  unavailablePageLabel?: string | null;
  unavailablePageRoute?: string;
  /** 草稿是否已改动；不传时按 draft 与 baseline 对比计算。 */
  dirty?: boolean;
  /** 操作者自己改过才算，只带出默认文案不算；决定离开和点页面其它控件时拦不拦。 */
  edited?: boolean;
}

export interface I9EditorProps {
  editor: I9EditorState;
  pages: readonly { value: string; label: string }[];
  requiredLanguages: readonly NoticeLanguage[];
  missingImCount: number;
  canWrite: boolean;
  canViewServiceRoster?: boolean;
  serviceRosterHref?: string;
  onOpenServiceRoster?: () => void;
  timeZoneLabel?: string;
  busy?: boolean;
  /** 是否在确认框之上，需要阻止抽屉外点击关闭。 */
  keepOnControls?: boolean;
  onClose: () => void;
  onNavigateTemplate?: (eventKey: NoticeEventKey) => void;
  onDraftChange: (next: NoticeDraft, meta?: { validDaysInput?: string }) => void;
  onFieldBlur?: (path: NoticeFieldPath) => void;
  onPreviewLanguageChange?: (lang: NoticeLanguage) => void;
  onRequestSave: () => void;
  previewTheme?: "light" | "dark";
}

export function I9Editor({
  editor,
  pages,
  requiredLanguages,
  missingImCount,
  canWrite,
  canViewServiceRoster = false,
  serviceRosterHref = "/service/scripts?tab=roster",
  onOpenServiceRoster,
  timeZoneLabel,
  busy = false,
  keepOnControls = false,
  onClose,
  onNavigateTemplate,
  onDraftChange,
  onFieldBlur,
  onPreviewLanguageChange,
  onRequestSave,
  previewTheme,
}: I9EditorProps) {
  const { eventKey, baseline, draft, fieldErrors = {}, banner, locked = false, lockedAction, unavailablePageLabel } = editor;
  const meta = I9_EVENT_META[eventKey];
  const isFunds = baseline.category === "FUNDS";
  const readOnly = !canWrite;
  const inputsReadOnly = readOnly || locked;
  const zoneLabel = timeZoneLabel ?? businessZone().label;

  const [localPreviewLang, setLocalPreviewLang] = useState<NoticeLanguage>(editor.previewLanguage ?? "zh");
  const previewLang = editor.previewLanguage ?? localPreviewLang;
  const setPreviewLang = (next: NoticeLanguage) => {
    setLocalPreviewLang(next);
    onPreviewLanguageChange?.(next);
  };

  const eventIndex = NOTICE_EVENT_KEYS.indexOf(eventKey);
  const nav: DrawerNav | undefined = onNavigateTemplate
    ? {
        hasPrev: eventIndex > 0,
        hasNext: eventIndex >= 0 && eventIndex < NOTICE_EVENT_KEYS.length - 1,
        onPrev: () => {
          if (eventIndex > 0) onNavigateTemplate(NOTICE_EVENT_KEYS[eventIndex - 1]);
        },
        onNext: () => {
          if (eventIndex >= 0 && eventIndex < NOTICE_EVENT_KEYS.length - 1) {
            onNavigateTemplate(NOTICE_EVENT_KEYS[eventIndex + 1]);
          }
        },
        prevLabel: "上一套",
        nextLabel: "下一套",
        firstReason: "已经是第一套",
        lastReason: "已经是最后一套",
      }
    : undefined;

  const modifier = formatI9Modifier(baseline);
  const modTime = formatI9ShortDateTime(baseline.updatedAt);
  const enabledDay = baseline.enabled ? formatI9MonthDay(baseline.enabledAt) : "";

  const effectiveTarget: NoticeTargetType = isFunds ? "SUPPORT_CHAT" : draft.targetType;
  const placeholders = useMemo(() => getPlaceholders(eventKey, baseline.category, effectiveTarget), [eventKey, baseline.category, effectiveTarget]);

  const optionalLangs = NOTICE_LANGUAGES.filter((lang) => lang !== "en" && !requiredLanguages.includes(lang));
  const textFields: readonly NoticeTextField[] = isFunds
    ? ["title", "body", "note", "buttonLabel"]
    : ["title", "reward", "body", "note", "buttonLabel"];

  const updateText = (lang: NoticeLanguage, field: NoticeTextField, val: string) => {
    onDraftChange({
      ...draft,
      content: {
        ...draft.content,
        [lang]: { ...draft.content[lang], [field]: val },
      },
    });
  };

  const updateTarget = (nextTarget: NoticeTargetType) => {
    if (inputsReadOnly || isFunds) return;
    if (nextTarget === "IM") {
      onDraftChange({ ...draft, targetType: "IM", pageRoute: null });
    } else if (nextTarget === "PAGE") {
      onDraftChange({ ...draft, targetType: "PAGE", imTool: null, imLink: null });
    } else {
      onDraftChange({ ...draft, targetType: "SUPPORT_CHAT", imTool: null, imLink: null, pageRoute: null });
    }
  };

  const imOptions: readonly SelectOption[] = useMemo(
    () =>
      (["TELEGRAM", "WHATSAPP", "OTHER"] as const).map((tool) => ({
        value: tool,
        label: (
          <span className="i9-im-opt">
            <span className="i9-im-opt-name">{I9_IM_TOOL_META[tool].label}</span>
            <span className="i9-im-opt-desc">{I9_IM_TOOL_META[tool].help}</span>
          </span>
        ),
      })),
    [],
  );

  const selectedPageExists = !draft.pageRoute || pages.some((p) => p.value === draft.pageRoute);
  const pageOptions: readonly SelectOption[] = useMemo(() => {
    const base: SelectOption[] = pages.map((p) => ({ value: p.value, label: p.label }));
    const route = draft.pageRoute ?? editor.unavailablePageRoute;
    if (route && !pages.some(p => p.value === route)) {
      const staleLabel = unavailablePageLabel ? `${unavailablePageLabel}（已不可选）` : "原页面已不可选";
      return [{ value: route, label: staleLabel, disabled: true }, ...base];
    }
    return base;
  }, [pages, draft.pageRoute, editor.unavailablePageRoute, unavailablePageLabel]);

  const pageError =
    fieldErrors.pageRoute
    ?? (!onFieldBlur && effectiveTarget === "PAGE" && draft.pageRoute && !selectedPageExists
      ? unavailablePageLabel
        ? `「${unavailablePageLabel}」已不可选，换一个页面或改去向`
        : "原页面已不可选，换一个页面或改去向"
      : undefined);

  const validDaysText = editor.validDaysInput !== undefined ? editor.validDaysInput : String(draft.validDays);
  const daysError = fieldErrors.validDays;

  const dirty = editor.dirty !== undefined ? editor.dirty : !isI9DraftEqual(draft, baseline);
  const hasFieldError = Object.values(fieldErrors).some(Boolean) || Boolean(pageError);
  const effectiveSaveBlocked = readOnly
    ? undefined
    : editor.saveBlockedReason !== undefined
      ? editor.saveBlockedReason || undefined
      : hasFieldError
        ? "请先修正标出的问题，才能保存"
        : !dirty
          ? "还没有改动，不能保存"
          : undefined;

  const textRuleContent = (
    <div className="i9-pop-content">
      <b className="i9-pop-title">弹窗文字的规则</b>
      <ul>
        <li>汉字、字母、数字、空格都算 1 个字符，一个表情算 2 个。</li>
        <li>标题、正文、说明不能换行，粘贴进来的换行会变成空格。</li>
        <li>英文和越南语里不能有中文字；不能写 {"{level}"} 这种花括号内容，系统不会替换。</li>
        <li>英文总是必填；中文、越南语是否必填，在「系统配置 › 应用体验配置 › 界面语言」里设。</li>
        <li>选填的语言整份可以不填，填了就要填齐标题、正文和按钮文字；整份不填时用户看到英文。</li>
      </ul>
    </div>
  );

  const daysRuleContent = (
    <div className="i9-pop-content">
      <b className="i9-pop-title">有效天数怎么算</b>
      <p>从事件发生时算起，过了这么多天就不再自动弹出。</p>
      <p>改天数只影响以后生成的弹窗，已经生成的按原来的天数到期。</p>
    </div>
  );

  const footer = readOnly ? (
    <div className="i9-dr-foot">
      <span className="i9-dr-foot-note" data-tone="block">
        只读：修改需要「重要消息弹窗-修改」权限
      </span>
      <div className="i9-dr-foot-actions">
        <Button variant="primary" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  ) : locked && lockedAction ? (
    <div className="i9-dr-foot">
      <span className="i9-dr-foot-note" data-tone="block">
        {lockedAction.note}
      </span>
      <div className="i9-dr-foot-actions">
        <Button onClick={onClose} disabled={lockedAction.primaryLoading}>
          关闭
        </Button>
        <Button
          variant="primary"
          loading={lockedAction.primaryLoading}
          onClick={lockedAction.onPrimary}
        >
          {lockedAction.primaryLabel}
        </Button>
      </div>
    </div>
  ) : (
    <div className="i9-dr-foot">
      {effectiveSaveBlocked ? (
        <span className="i9-dr-foot-note" data-tone="block">
          {effectiveSaveBlocked}
        </span>
      ) : (
        <span className="i9-dr-foot-note">
          {baseline.enabled
            ? "保存后立即生效：用户下次打开时看到新内容，已在屏上的弹窗不变。"
            : "保存后仍是停用的，要到列表里启用。"}
        </span>
      )}
      <div className="i9-dr-foot-actions">
        <Button onClick={onClose} disabled={busy}>
          取消
        </Button>
        <Button
          variant="primary"
          disabledReason={effectiveSaveBlocked}
          onBlockedClick={busy ? undefined : onRequestSave}
          loading={busy}
          onClick={onRequestSave}
        >
          保存
        </Button>
      </div>
    </div>
  );

  return (
    <Drawer
      open
      wide
      className="i9-drawer"
      busy={busy}
      keepOnControls={keepOnControls}
      onClose={onClose}
      icon={meta.icon}
      tone={isFunds ? "warn" : "role-other"}
      title={`${readOnly ? "查看" : "编辑"} · ${meta.fullName}`}
      sub={
        <span className="i9-dr-sub">
          <span className="i9-pill" data-tone={isFunds ? "fund" : "pos"}>
            {isFunds ? "资金类" : "祝贺类"}
          </span>
          {baseline.enabled ? (
            <span className="i9-pill" data-tone="pos">
              <span className="i9-pill-dot" />
              已启用{enabledDay ? ` · ${enabledDay} 起` : ""}
            </span>
          ) : (
            <span className="i9-pill">已停用</span>
          )}
          <span className="i9-dr-mod">
            最近修改{" "}
            {modifier ? (
              <>
                <AdminIdentityInline
                  identity={modifier.updatedByIdentity}
                  fallback={
                    <>
                      {modifier.primary}
                      {modifier.account && <span className="i9-acct" title={modifier.account}>{modifier.account}</span>}
                    </>
                  }
                />
                {modTime ? ` ${modTime}（${zoneLabel}）` : ""}
              </>
            ) : (
              "—"
            )}
          </span>
        </span>
      }
      nav={nav}
      footer={footer}
    >
      {banner ? (
        <Notice tone={banner.tone} title={banner.title}>
          {banner.detail}
        </Notice>
      ) : !inputsReadOnly && isI9TemplateContentEmpty(baseline.content) && (
        <Notice tone="progress" title="已带出默认文案，还没保存">
          {effectiveTarget === "IM"
            ? "核对文字，补上兜底 IM 后保存。"
            : "去向已改，检查正文、说明和按钮，不要再写「专属顾问」。"}
          奖励要由顾问兑现；不发奖励，就清空奖励并改正文。
        </Notice>
      )}

      <div className="i9-dr-grid">
        <div className="i9-form">
          {isFunds && !readOnly && (
            <div className="i9-funds-tip" role="status">
              <Wallet size={14} aria-hidden />
              <span>只写状态和联系客服，不写原因、金额、奖励和站外联系方式。</span>
            </div>
          )}

          {/* 弹窗文字：三语五项（资金类四项）并排输入 */}
          <section className="i9-fs" aria-label="弹窗文字">
            <div className="i9-tg">
              <div className="i9-tg-corner">
                <span>弹窗文字</span>
                <Explain label="弹窗文字的规则" content={textRuleContent} side="bottom" align="start" />
              </div>

              {NOTICE_LANGUAGES.map((lang) => {
                const isReq = lang === "en" || requiredLanguages.includes(lang);
                return (
                  <div key={lang} className="i9-tg-col">
                    <span>{I9_LANG_LABELS[lang]}</span>
                    {isReq ? (
                      <span className="i9-pill" data-tone="req">必填</span>
                    ) : (
                      <span className="i9-pill">选填 · 留空显示英文</span>
                    )}
                  </div>
                );
              })}

              {textFields.map((field) => {
                const isRequiredField = field === "title" || field === "body" || field === "buttonLabel";
                const isMulti = field === "body" || field === "note";
                return (
                  <div key={field} style={{ display: "contents" }}>
                    <div className="i9-tg-rl">
                      {I9_FIELD_LABELS[field]}
                      {!readOnly && isRequiredField && (
                        <i className="i9-req" aria-label="必填">*</i>
                      )}
                    </div>

                    {NOTICE_LANGUAGES.map((lang) => {
                      const path: NoticeFieldPath = `content.${lang}.${field}`;
                      const value = draft.content[lang][field];
                      const err = fieldErrors[path];
                      const limit = noticeTextLimit(field, lang);
                      const cellLabel = `${I9_LANG_LABELS[lang]}${I9_FIELD_LABELS[field]}`;
                      return (
                        <div key={path} className="i9-tg-cell" onBlur={() => onFieldBlur?.(path)}>
                          {readOnly ? (
                            <div
                              className="i9-ro-txt"
                              data-empty={!value.trim() ? "" : undefined}
                              aria-label={cellLabel}
                            >
                              {value.trim() ? value : "—"}
                            </div>
                          ) : (
                            <AutoTextArea
                              fieldKey={path}
                              value={value}
                              multi={isMulti}
                              placeholder={placeholders[lang][field]}
                              ariaLabel={cellLabel}
                              invalid={Boolean(err)}
                              readOnly={inputsReadOnly}
                              maxLengthLimit={limit}
                              onChange={(next) => updateText(lang, field, next)}
                            />
                          )}
                          {err && <p className="i9-err" role="alert">{err}</p>}
                        </div>
                      );
                    })}

                    {field === "reward" && !readOnly && (
                      <div className="i9-tg-hint" data-tone="warn">
                        <AlertTriangle size={14} aria-hidden />
                        <span>奖励由顾问发放，系统不会发放；写了就要兑现，怎么领写在正文里。已填写的语言要么都填奖励，要么都不填。</span>
                      </div>
                    )}

                    {field === "buttonLabel" && !readOnly && !isFunds && (
                      <div className="i9-tg-hint">
                        <Info size={14} aria-hidden />
                        <span>不要写具体工具名，每位用户去的工具可能不同。</span>
                      </div>
                    )}

                    {field === "buttonLabel" && !readOnly && optionalLangs.length > 0 && (
                      <div className="i9-tg-hint">
                        <Info size={14} aria-hidden />
                        <span>
                          {optionalLangs.map((l) => I9_LANG_LABELS[l]).join("、")}选填：整份可以不填，填了就要填齐标题、正文和按钮文字。
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 按钮去向 */}
          <section className="i9-fs" aria-label="按钮去向">
            <div className="i9-tgt-row" onBlur={() => onFieldBlur?.("targetType")}>
              <h3 className="i9-fs-h">按钮去向</h3>
              {isFunds ? (
                <div className="i9-fixed">
                  <Lock size={14} aria-hidden />
                  <b>站内专属客服</b>
                  <span>资金类固定，不引到站外</span>
                </div>
              ) : (
                <>
                  {readOnly ? <div className="i9-ro-txt">{I9_TARGET_LABELS[effectiveTarget]}</div> : <Segments<NoticeTargetType>
                    label="按钮去向"
                    value={effectiveTarget}
                    onChange={updateTarget}
                    items={[
                      { value: "IM", label: "顾问 IM", disabled: inputsReadOnly },
                      { value: "SUPPORT_CHAT", label: "站内专属客服", disabled: inputsReadOnly },
                      { value: "PAGE", label: "站内页面", disabled: inputsReadOnly },
                    ]}
                  />}
                  {effectiveTarget === "IM" && (
                    <ol className="i9-chain" aria-label="点按钮时去哪">
                      <li><b>1</b>用户的专属客服自己的 IM 链接</li>
                      <li className="i9-chain-ar" aria-hidden="true"><ChevronRight size={12} /></li>
                      <li><b>2</b>没有就用兜底 IM</li>
                    </ol>
                  )}
                </>
              )}
            </div>

            {!isFunds && effectiveTarget === "IM" && (
              <>
                {missingImCount > 0 && (
                  <div className="i9-missing-im-bar" role="status">
                    <Info size={14} aria-hidden />
                    <div className="i9-missing-im-text">
                      <b>有 {missingImCount} 位专属客服未填 IM 链接，</b>
                      他们的客户会用兜底 IM。
                    </div>
                    {canViewServiceRoster && (
                      <a
                        className="i9-missing-im-link"
                        href={serviceRosterHref}
                        onClick={
                          onOpenServiceRoster
                            ? (event) => {
                                event.preventDefault();
                                onOpenServiceRoster();
                              }
                            : undefined
                        }
                      >
                        去客服接待查看
                        <ChevronRight size={12} aria-hidden />
                      </a>
                    )}
                  </div>
                )}

                <div className="i9-fb">
                  <div className="i9-fb-l">
                    兜底 IM
                    {!readOnly && <i className="i9-req" aria-label="必填">*</i>}
                  </div>
                  <div className="i9-fb-tool" onBlur={() => onFieldBlur?.("imTool")}>
                    {readOnly ? <div className="i9-ro-txt" data-empty={!draft.imTool ? "" : undefined}>{draft.imTool ? I9_IM_TOOL_META[draft.imTool].label : "未填"}</div> : <Select
                      aria-label="兜底 IM 工具"
                      value={draft.imTool ?? ""}
                      placeholder="选择工具"
                      required
                      disabled={inputsReadOnly}
                      aria-invalid={fieldErrors.imTool ? true : undefined}
                      options={imOptions}
                      onChange={(next) => {
                        if (inputsReadOnly) return;
                        const tool = (next || null) as SupportImTool | null;
                        onDraftChange({ ...draft, imTool: tool });
                      }}
                    />}
                    {fieldErrors.imTool && <p className="i9-err" role="alert">{fieldErrors.imTool}</p>}
                  </div>
                  <div className="i9-fb-link">
                    {readOnly ? (
                      <div className="i9-ro-txt" data-empty={!draft.imLink?.trim() ? "" : undefined}>
                        {draft.imLink?.trim() || "—"}
                      </div>
                    ) : (
                      <Input
                        aria-label="兜底 IM 链接"
                        onBlur={() => onFieldBlur?.("imLink")}
                        value={draft.imLink ?? ""}
                        disabled={inputsReadOnly || !draft.imTool}
                        aria-invalid={fieldErrors.imLink ? true : undefined}
                        placeholder={draft.imTool ? I9_IM_TOOL_META[draft.imTool].placeholder : "先选工具"}
                        onChange={(event) => {
                          if (inputsReadOnly) return;
                          onDraftChange({ ...draft, imLink: event.target.value });
                        }}
                      />
                    )}
                    {fieldErrors.imLink ? (
                      <p className="i9-err" role="alert">{fieldErrors.imLink}</p>
                    ) : !readOnly && draft.imTool ? (
                      <p className="i9-help-s">{I9_IM_TOOL_META[draft.imTool].help}。最多 500 个字符。</p>
                    ) : null}
                  </div>
                </div>
              </>
            )}

            {!isFunds && effectiveTarget === "SUPPORT_CHAT" && (
              <p className="i9-tgt-note">
                <Info size={14} aria-hidden />
                <span>点按钮进站内专属客服会话；还没分配客服的用户也能进。</span>
              </p>
            )}

            {!isFunds && effectiveTarget === "PAGE" && (
              <div className="i9-fb">
                <div className="i9-fb-l">
                  站内页面
                  {!readOnly && <i className="i9-req" aria-label="必填">*</i>}
                </div>
                <div className="i9-fb-page" onBlur={() => onFieldBlur?.("pageRoute")}>
                  {readOnly ? <div className="i9-ro-txt" data-empty={!draft.pageRoute ? "" : undefined}>{pageOptions.find((option) => option.value === draft.pageRoute)?.label ?? "未填"}</div> : <Select
                    aria-label="站内页面"
                    value={draft.pageRoute ?? ""}
                    placeholder="选择站内页面"
                    required
                    disabled={inputsReadOnly}
                    aria-invalid={pageError ? true : undefined}
                    options={pageOptions}
                    onChange={(next) => {
                      if (inputsReadOnly) return;
                      onDraftChange({ ...draft, pageRoute: next || null });
                    }}
                  />}
                  {pageError ? (
                    <p className="i9-err" role="alert">{pageError}</p>
                  ) : !readOnly ? (
                    <p className="i9-help-s">只列 App 里现在能打开的页面</p>
                  ) : null}
                </div>
              </div>
            )}

            {fieldErrors.targetType && <p className="i9-err" role="alert">{fieldErrors.targetType}</p>}
          </section>

          {/* 自动弹出有效天数 */}
          <section className="i9-fs" aria-label="自动弹出有效天数">
            <div className="i9-days">
              <span className="i9-days-l">
                自动弹出有效天数
                {!readOnly && <i className="i9-req" aria-label="必填">*</i>}
              </span>
              <Explain label="有效天数怎么算" content={daysRuleContent} side="top" align="start" />
              {readOnly ? (
                <span className="i9-days-unit-ro">
                  <span>{draft.validDays}</span>
                  <span>天</span>
                </span>
              ) : (
                <NumberInput
                  aria-label="自动弹出有效天数"
                  onBlur={() => onFieldBlur?.("validDays")}
                  unit="天"
                  min={1}
                  max={30}
                  step={1}
                  disabled={inputsReadOnly}
                  aria-invalid={daysError ? true : undefined}
                  value={validDaysText}
                  onChange={(event) => {
                    if (inputsReadOnly) return;
                    const raw = event.target.value;
                    const parsed = Number(raw);
                    const nextDays = raw.trim() !== "" && Number.isInteger(parsed) ? parsed : draft.validDays;
                    onDraftChange({ ...draft, validDays: nextDays }, { validDaysInput: raw });
                  }}
                />
              )}
              <span className="i9-days-help">1–30 天</span>
              {daysError && <p className="i9-err i9-days-err" role="alert">{daysError}</p>}
            </div>
          </section>
        </div>

        {/* 右侧 360px 预览栏 */}
        <aside className="i9-pv" aria-label="App 里的样子">
          <div className="i9-pv-hd">
            <h3>App 里的样子</h3>
            <span className="i9-pv-w">360 宽手机</span>
            <div className="i9-pv-lang">
              <Segments<NoticeLanguage>
                label="预览语言"
                value={previewLang}
                onChange={setPreviewLang}
                items={[
                  { value: "zh", label: "中文" },
                  { value: "en", label: "英文" },
                  { value: "vi", label: "越南语" },
                ]}
              />
            </div>
          </div>
          <I9Preview
            eventKey={eventKey}
            content={draft.content}
            language={previewLang}
            requiredLanguages={requiredLanguages}
            targetType={effectiveTarget}
            imTool={draft.imTool}
            theme={previewTheme}
          />
        </aside>
      </div>
    </Drawer>
  );
}

import type {
  NoticeContent,
  NoticeDraft,
  NoticeEventKey,
  NoticeLanguage,
  NoticeOverview,
  NoticeTemplate,
  NoticeText,
} from "@/lib/admin/i9-important-notice-contract";

export const I9_PREVIEW_STATES = [
  "peak",
  "help-text",
  "help-days",
  "im-tools",
  "list",
  "list-q",
  "first",
  "first-edit",
  "first-edit-days",
  "confirm-open",
  "open-blocked",
  "funds",
  "target-page",
  "target-support",
  "reward-empty",
  "reward-max",
  "lang-empty",
  "err-partial",
  "err-reward",
  "err-chinese",
  "err-rule",
  "err-fallback",
  "err-fallback-link",
  "err-im",
  "err-length",
  "confirm-leave",
  "leave-refresh",
  "confirm-close",
  "save-reason",
  "reason-short",
  "submitting",
  "reason-rejected",
  "conflict",
  "conflict-review",
  "mismatch",
  "unknown",
  "unknown-notfound",
  "unknown-list",
  "save-failed",
  "saved-stale",
  "readonly-list",
  "readonly-drawer",
  "loading",
  "error",
  "stale",
  "reason-policy-error",
  "storage-blocked",
  "denied",
] as const;

export type I9PreviewStateName = (typeof I9_PREVIEW_STATES)[number];

export const SAMPLE_PAGES: readonly { value: string; label: string }[] = [
  { value: "/pages/me/devices", label: "我的 · 设备仓库" },
  { value: "/pages/store/genesis", label: "商城 · Genesis" },
  { value: "/pages/store/market", label: "商城 · 市场" },
  { value: "/pages/earn/team", label: "赚取 · 团队" },
];

export const SAMPLE_PAGES_NO_GENESIS: readonly { value: string; label: string }[] = SAMPLE_PAGES.filter(
  (p) => p.value !== "/pages/store/genesis",
);

export function emptyText(): NoticeText {
  return { title: "", reward: "", body: "", note: "", buttonLabel: "" };
}

export function emptyContent(): NoticeContent {
  return { zh: emptyText(), en: emptyText(), vi: emptyText() };
}

export function cloneDraft(t: NoticeDraft): NoticeDraft {
  return {
    content: {
      zh: { ...t.content.zh },
      en: { ...t.content.en },
      vi: { ...t.content.vi },
    },
    targetType: t.targetType,
    imTool: t.imTool,
    imLink: t.imLink,
    pageRoute: t.pageRoute,
    validDays: t.validDays,
  };
}

export const V1_BASELINE_CONTENT: NoticeContent = {
  zh: {
    title: "恭喜成为 V1 用户",
    reward: "V1 升级礼包",
    body: "请联系你的专属顾问，领取 V1 升级奖励。",
    note: "顾问还能帮你解决设备离线、账单和资金等问题。",
    buttonLabel: "联系顾问领取",
  },
  en: {
    title: "You've reached V1",
    reward: "V1 upgrade gift pack",
    body: "Contact your dedicated advisor to claim your V1 upgrade reward.",
    note: "Your advisor can also help with offline devices, billing and funds.",
    buttonLabel: "Claim with your advisor",
  },
  vi: {
    title: "Chúc mừng bạn đã đạt V1",
    reward: "Gói quà nâng cấp V1",
    body: "Hãy liên hệ cố vấn riêng của bạn để nhận phần thưởng nâng cấp V1.",
    note: "Cố vấn cũng giúp bạn xử lý sự cố thiết bị ngoại tuyến, hóa đơn và giao dịch.",
    buttonLabel: "Nhận quà cùng cố vấn",
  },
};

export const V1_PEAK_CONTENT: NoticeContent = {
  zh: { ...V1_BASELINE_CONTENT.zh, buttonLabel: "联系专属顾问" },
  en: { ...V1_BASELINE_CONTENT.en, buttonLabel: "Contact your advisor" },
  vi: { ...V1_BASELINE_CONTENT.vi, buttonLabel: "Liên hệ cố vấn của bạn" },
};

export const V2_CONTENT: NoticeContent = {
  zh: {
    title: "恭喜成为 V2 用户",
    reward: "",
    body: "Genesis 系列还在发售，可以去商城看看。",
    note: "",
    buttonLabel: "看看 Genesis",
  },
  en: {
    title: "You've reached V2",
    reward: "",
    body: "Genesis is still on sale. Take a look in the store.",
    note: "",
    buttonLabel: "Explore Genesis",
  },
  vi: {
    title: "Chúc mừng bạn đã đạt V2",
    reward: "",
    body: "Genesis vẫn đang mở bán. Hãy ghé cửa hàng xem nhé.",
    note: "",
    buttonLabel: "Xem Genesis",
  },
};

export const V3_CONTENT: NoticeContent = {
  zh: {
    title: "恭喜成为 V3 用户",
    reward: "V3 升级礼包",
    body: "请联系你的专属顾问，领取 V3 升级奖励。",
    note: "顾问还能帮你解决设备离线、账单和资金等问题。",
    buttonLabel: "联系专属顾问",
  },
  en: {
    title: "You've reached V3",
    reward: "V3 upgrade gift pack",
    body: "Contact your dedicated advisor to claim your V3 upgrade reward.",
    note: "Your advisor can also help with offline devices, billing and funds.",
    buttonLabel: "Contact your advisor",
  },
  vi: {
    title: "Chúc mừng bạn đã đạt V3",
    reward: "Gói quà nâng cấp V3",
    body: "Hãy liên hệ cố vấn riêng của bạn để nhận phần thưởng nâng cấp V3.",
    note: "Cố vấn cũng giúp bạn xử lý sự cố thiết bị ngoại tuyến, hóa đơn và giao dịch.",
    buttonLabel: "Liên hệ cố vấn của bạn",
  },
};

export const V4_CONTENT_NO_ZH: NoticeContent = {
  zh: emptyText(),
  en: {
    title: "You've reached V4",
    reward: "V4 upgrade gift pack",
    body: "Contact your dedicated advisor to claim your V4 upgrade reward.",
    note: "",
    buttonLabel: "Contact your advisor",
  },
  vi: {
    title: "Chúc mừng bạn đã đạt V4",
    reward: "Gói quà nâng cấp V4",
    body: "Hãy liên hệ cố vấn riêng của bạn để nhận phần thưởng nâng cấp V4.",
    note: "",
    buttonLabel: "Liên hệ cố vấn của bạn",
  },
};

export const V5_NO_VI_CONTENT: NoticeContent = {
  zh: {
    title: "恭喜成为 V5 用户",
    reward: "88 USDT 升级奖励",
    body: "请联系你的专属顾问，领取 V5 升级奖励。",
    note: "顾问还能帮你解决设备离线、账单和资金等问题。",
    buttonLabel: "联系专属顾问",
  },
  en: {
    title: "You've reached V5",
    reward: "88 USDT upgrade reward",
    body: "Contact your dedicated advisor to claim your V5 upgrade reward.",
    note: "Your advisor can also help with offline devices, billing and funds.",
    buttonLabel: "Contact your advisor",
  },
  vi: emptyText(),
};

export const V8_MAX_CONTENT: NoticeContent = {
  zh: {
    title: "恭喜您成为尊贵的 V8 用户",
    reward: "V8 至尊礼遇和专属顾问贴心服务",
    body: "请联系你的专属顾问，领取 V8 升级奖励。",
    note: "顾问还能帮你解决设备离线、账单和资金等问题。",
    buttonLabel: "联系专属顾问",
  },
  en: {
    title: "MOMENTOUS DAY: WELCOME TO V8",
    reward: "V8 elite perks and a VIP advisor",
    body: "Contact your dedicated advisor to claim your V8 upgrade reward.",
    note: "Your advisor can also help with offline devices, billing and funds.",
    buttonLabel: "Contact your advisor",
  },
  vi: {
    title: "Chúc mừng bạn đã lên hạng V8",
    reward: "Đặc quyền V8 và cố vấn riêng VIP",
    body: "Hãy liên hệ cố vấn riêng của bạn để nhận phần thưởng nâng cấp V8.",
    note: "Cố vấn cũng giúp bạn xử lý sự cố thiết bị ngoại tuyến, hóa đơn và giao dịch.",
    buttonLabel: "Liên hệ cố vấn của bạn",
  },
};

export const FIRST_PURCHASE_CONTENT: NoticeContent = {
  zh: {
    title: "首次购买成功",
    reward: "",
    body: "设备已经发放到你的账户。",
    note: "",
    buttonLabel: "查看我的设备",
  },
  en: {
    title: "First purchase complete",
    reward: "",
    body: "Your device has been added to your account.",
    note: "",
    buttonLabel: "View my devices",
  },
  vi: {
    title: "Mua hàng lần đầu thành công",
    reward: "",
    body: "Thiết bị đã vào tài khoản của bạn.",
    note: "",
    buttonLabel: "Xem thiết bị của tôi",
  },
};

export const FIRST_WITHDRAWAL_CONTENT: NoticeContent = {
  zh: {
    title: "首次提现已到账",
    reward: "",
    body: "首笔提现已完成，有疑问可以随时找专属客服。",
    note: "",
    buttonLabel: "联系专属客服",
  },
  en: {
    title: "First withdrawal complete",
    reward: "",
    body: "Your first withdrawal is complete. Reach out to support any time.",
    note: "",
    buttonLabel: "Contact support",
  },
  vi: {
    title: "Rút tiền lần đầu thành công",
    reward: "",
    body: "Lệnh rút đầu tiên đã hoàn tất. Liên hệ hỗ trợ bất cứ khi nào bạn cần.",
    note: "",
    buttonLabel: "Liên hệ hỗ trợ riêng",
  },
};

export const FUNDS_FROZEN_DEFAULT: NoticeContent = {
  zh: {
    title: "提现已暂停",
    reward: "",
    body: "款项暂不可用，客服可以帮你核查。",
    note: "",
    buttonLabel: "联系客服",
  },
  en: {
    title: "Withdrawal paused",
    reward: "",
    body: "These funds are temporarily unavailable. Support can help review this.",
    note: "",
    buttonLabel: "Contact support",
  },
  vi: {
    title: "Lệnh rút đang tạm dừng",
    reward: "",
    body: "Khoản tiền tạm thời chưa khả dụng. Bộ phận hỗ trợ có thể kiểm tra giúp bạn.",
    note: "",
    buttonLabel: "Liên hệ hỗ trợ",
  },
};

export const FUNDS_REVIEW_DEFAULT: NoticeContent = {
  zh: {
    title: "付款正在确认中",
    reward: "",
    body: "请勿再次付款。需要帮助可以联系客服。",
    note: "",
    buttonLabel: "联系客服",
  },
  en: {
    title: "Confirming your payment",
    reward: "",
    body: "Please do not pay again. Contact support if you need help.",
    note: "",
    buttonLabel: "Contact support",
  },
  vi: {
    title: "Đang xác nhận thanh toán",
    reward: "",
    body: "Vui lòng không thanh toán lại. Liên hệ hỗ trợ nếu bạn cần giúp đỡ.",
    note: "",
    buttonLabel: "Liên hệ hỗ trợ",
  },
};

export function createStandardOverview(opts?: {
  requiredLanguages?: NoticeLanguage[];
  pages?: readonly { value: string; label: string }[];
}): NoticeOverview {
  const templates: NoticeTemplate[] = [
    {
      eventKey: "VRANK_V1",
      category: "CONGRATS",
      enabled: true,
      version: 5,
      enabledAt: "2026-12-08T10:00:00+08:00",
      updatedAt: "2026-12-14T18:20:00+08:00",
      updatedBy: 101,
      updatedByName: "林晓",
      updatedByUsername: "linxiao@uvel.io",
      generatedUsers: 1284,
      shownUsers: 1102,
      actedUsers: 436,
      content: cloneDraft({ content: V1_BASELINE_CONTENT, targetType: "IM", imTool: "TELEGRAM", imLink: "https://t.me/uvel_vip", pageRoute: null, validDays: 5 }).content,
      targetType: "IM",
      imTool: "TELEGRAM",
      imLink: "https://t.me/uvel_vip",
      pageRoute: null,
      validDays: 5,
    },
    {
      eventKey: "VRANK_V2",
      category: "CONGRATS",
      enabled: true,
      version: 3,
      enabledAt: "2026-12-08T10:02:00+08:00",
      updatedAt: "2026-12-08T10:02:00+08:00",
      updatedBy: 101,
      updatedByName: "林晓",
      updatedByUsername: "linxiao@uvel.io",
      generatedUsers: 862,
      shownUsers: 790,
      actedUsers: 301,
      content: cloneDraft({ content: V2_CONTENT, targetType: "PAGE", imTool: null, imLink: null, pageRoute: "/pages/store/genesis", validDays: 7 }).content,
      targetType: "PAGE",
      imTool: null,
      imLink: null,
      pageRoute: "/pages/store/genesis",
      validDays: 7,
    },
    {
      eventKey: "VRANK_V3",
      category: "CONGRATS",
      enabled: true,
      version: 2,
      enabledAt: "2026-12-09T14:40:00+08:00",
      updatedAt: "2026-12-09T14:40:00+08:00",
      updatedBy: 102,
      updatedByName: "王敏",
      updatedByUsername: "wangmin@uvel.io",
      generatedUsers: 415,
      shownUsers: 377,
      actedUsers: 122,
      content: cloneDraft({ content: V3_CONTENT, targetType: "IM", imTool: "WHATSAPP", imLink: "https://wa.me/84901234567", pageRoute: null, validDays: 7 }).content,
      targetType: "IM",
      imTool: "WHATSAPP",
      imLink: "https://wa.me/84901234567",
      pageRoute: null,
      validDays: 7,
    },
    {
      eventKey: "VRANK_V4",
      category: "CONGRATS",
      enabled: false,
      version: 2,
      enabledAt: null,
      updatedAt: "2026-12-13T16:05:00+08:00",
      updatedBy: 102,
      updatedByName: "王敏",
      updatedByUsername: "wangmin@uvel.io",
      generatedUsers: 0,
      shownUsers: 0,
      actedUsers: 0,
      content: cloneDraft({ content: V4_CONTENT_NO_ZH, targetType: "IM", imTool: "TELEGRAM", imLink: "https://t.me/uvel_vip", pageRoute: null, validDays: 7 }).content,
      targetType: "IM",
      imTool: "TELEGRAM",
      imLink: "https://t.me/uvel_vip",
      pageRoute: null,
      validDays: 7,
    },
    ...(["VRANK_V5", "VRANK_V6", "VRANK_V7", "VRANK_V8"] as const).map<NoticeTemplate>((eventKey) => ({
      eventKey,
      category: "CONGRATS",
      enabled: false,
      version: 1,
      enabledAt: null,
      updatedAt: null,
      updatedBy: null,
      updatedByName: null,
      updatedByUsername: null,
      generatedUsers: 0,
      shownUsers: 0,
      actedUsers: 0,
      content: emptyContent(),
      targetType: "IM",
      imTool: null,
      imLink: null,
      pageRoute: null,
      validDays: 7,
    })),
    {
      eventKey: "FIRST_PURCHASE",
      category: "CONGRATS",
      enabled: true,
      version: 2,
      enabledAt: "2026-12-05T10:12:00+08:00",
      updatedAt: "2026-12-05T10:12:00+08:00",
      updatedBy: 102,
      updatedByName: "王敏",
      updatedByUsername: "wangmin@uvel.io",
      generatedUsers: 2031,
      shownUsers: 1887,
      actedUsers: 912,
      content: cloneDraft({ content: FIRST_PURCHASE_CONTENT, targetType: "PAGE", imTool: null, imLink: null, pageRoute: "/pages/me/devices", validDays: 14 }).content,
      targetType: "PAGE",
      imTool: null,
      imLink: null,
      pageRoute: "/pages/me/devices",
      validDays: 14,
    },
    {
      eventKey: "FIRST_WITHDRAWAL",
      category: "CONGRATS",
      enabled: false,
      version: 2,
      enabledAt: null,
      updatedAt: "2026-12-13T15:30:00+08:00",
      updatedBy: 102,
      updatedByName: "王敏",
      updatedByUsername: "wangmin@uvel.io",
      generatedUsers: 0,
      shownUsers: 0,
      actedUsers: 0,
      content: cloneDraft({ content: FIRST_WITHDRAWAL_CONTENT, targetType: "SUPPORT_CHAT", imTool: null, imLink: null, pageRoute: null, validDays: 7 }).content,
      targetType: "SUPPORT_CHAT",
      imTool: null,
      imLink: null,
      pageRoute: null,
      validDays: 7,
    },
    {
      eventKey: "WITHDRAWAL_FROZEN",
      category: "FUNDS",
      enabled: true,
      version: 2,
      enabledAt: "2026-12-04T09:30:00+08:00",
      updatedAt: "2026-12-04T09:30:00+08:00",
      updatedBy: 101,
      updatedByName: "林晓",
      updatedByUsername: "linxiao@uvel.io",
      generatedUsers: 47,
      shownUsers: 41,
      actedUsers: 29,
      content: cloneDraft({ content: FUNDS_FROZEN_DEFAULT, targetType: "SUPPORT_CHAT", imTool: null, imLink: null, pageRoute: null, validDays: 3 }).content,
      targetType: "SUPPORT_CHAT",
      imTool: null,
      imLink: null,
      pageRoute: null,
      validDays: 3,
    },
    {
      eventKey: "PURCHASE_REVIEW",
      category: "FUNDS",
      enabled: true,
      version: 2,
      enabledAt: "2026-12-04T09:32:00+08:00",
      updatedAt: "2026-12-04T09:32:00+08:00",
      updatedBy: 101,
      updatedByName: "林晓",
      updatedByUsername: "linxiao@uvel.io",
      generatedUsers: 133,
      shownUsers: 120,
      actedUsers: 88,
      content: cloneDraft({ content: FUNDS_REVIEW_DEFAULT, targetType: "SUPPORT_CHAT", imTool: null, imLink: null, pageRoute: null, validDays: 3 }).content,
      targetType: "SUPPORT_CHAT",
      imTool: null,
      imLink: null,
      pageRoute: null,
      validDays: 3,
    },
  ];

  return {
    templates,
    missingImCount: 3,
    pages: [...(opts?.pages ?? SAMPLE_PAGES)],
    requiredLanguages: opts?.requiredLanguages ?? ["zh", "en", "vi"],
  };
}

export function createFactoryDayOneOverview(): NoticeOverview {
  const congratsKeys: readonly NoticeEventKey[] = [
    "VRANK_V1", "VRANK_V2", "VRANK_V3", "VRANK_V4", "VRANK_V5", "VRANK_V6", "VRANK_V7", "VRANK_V8",
    "FIRST_PURCHASE", "FIRST_WITHDRAWAL",
  ];
  const templates: NoticeTemplate[] = [
    ...congratsKeys.map<NoticeTemplate>((eventKey) => ({
      eventKey,
      category: "CONGRATS",
      enabled: false,
      version: 1,
      enabledAt: null,
      updatedAt: null,
      updatedBy: null,
      updatedByName: null,
      updatedByUsername: null,
      generatedUsers: 0,
      shownUsers: 0,
      actedUsers: 0,
      content: emptyContent(),
      targetType: "IM",
      imTool: null,
      imLink: null,
      pageRoute: null,
      validDays: 7,
    })),
    {
      eventKey: "WITHDRAWAL_FROZEN",
      category: "FUNDS",
      enabled: false,
      version: 1,
      enabledAt: null,
      updatedAt: null,
      updatedBy: null,
      updatedByName: null,
      updatedByUsername: null,
      generatedUsers: 0,
      shownUsers: 0,
      actedUsers: 0,
      content: cloneDraft({ content: FUNDS_FROZEN_DEFAULT, targetType: "SUPPORT_CHAT", imTool: null, imLink: null, pageRoute: null, validDays: 7 }).content,
      targetType: "SUPPORT_CHAT",
      imTool: null,
      imLink: null,
      pageRoute: null,
      validDays: 7,
    },
    {
      eventKey: "PURCHASE_REVIEW",
      category: "FUNDS",
      enabled: false,
      version: 1,
      enabledAt: null,
      updatedAt: null,
      updatedBy: null,
      updatedByName: null,
      updatedByUsername: null,
      generatedUsers: 0,
      shownUsers: 0,
      actedUsers: 0,
      content: cloneDraft({ content: FUNDS_REVIEW_DEFAULT, targetType: "SUPPORT_CHAT", imTool: null, imLink: null, pageRoute: null, validDays: 7 }).content,
      targetType: "SUPPORT_CHAT",
      imTool: null,
      imLink: null,
      pageRoute: null,
      validDays: 7,
    },
  ];
  return {
    templates,
    missingImCount: 3,
    pages: [...SAMPLE_PAGES],
    requiredLanguages: ["zh", "en", "vi"],
  };
}

export function findTemplate(overview: NoticeOverview, eventKey: NoticeEventKey): NoticeTemplate {
  const found = overview.templates.find((t) => t.eventKey === eventKey);
  if (!found) throw new Error(`Missing fixture template ${eventKey}`);
  return found;
}

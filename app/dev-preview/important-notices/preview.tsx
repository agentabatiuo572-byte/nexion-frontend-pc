"use client";

/**
 * 重要消息弹窗（I9）开发预览宿主：
 * 用样例状态驱动真实 <I9View /> 组件（45 个设计稿状态 + 3 个补全状态 = 48 态，浅/深双主题）。
 * 仅在此开发入口拦截 OperationConfirmModal 的理由规则读取（fetchA2ReasonPolicy），不改动生产组件。
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RdPage } from "@/app/components/rd";
import { Sidebar } from "@/app/components/shell/sidebar";
import { TopBar } from "@/app/components/shell/topbar";
import { CONSOLE_NAV, type NavDomain } from "@/lib/nav/console-nav";
import type { NoticeDraft, NoticeEventKey, NoticeFieldPath, NoticeOverview, NoticeTemplate } from "@/lib/admin/i9-important-notice-contract";
import { noticeDraft, noticeFormValidation, noticeReasonError, noticeStartDraft, validateNoticeChange } from "@/lib/admin/i9-important-notice-client";
import {
  I9View,
  type I9ConfirmState,
  type I9ConflictState,
  type I9EditorState,
  type I9LeaveGuardState,
  type I9OpenBlockedState,
  type I9PendingRecord,
  type I9SavedStaleState,
} from "@/app/components/domain-views/i-tabs/i9-view";
import {
  I9_PREVIEW_STATES,
  SAMPLE_PAGES_NO_GENESIS,
  V1_PEAK_CONTENT,
  V5_NO_VI_CONTENT,
  V8_MAX_CONTENT,
  cloneDraft,
  createFactoryDayOneOverview,
  createStandardOverview,
  findTemplate,
  type I9PreviewStateName,
} from "./fixtures";

/** 仅在开发预览壳体里临时展示 I9 导航项（不改生产 lib/nav/console-nav.ts）。 */
const PREVIEW_DOMAINS: NavDomain[] = CONSOLE_NAV.map((domain) =>
  domain.code !== "I"
    ? domain
    : {
        ...domain,
        l2: domain.l2.some((item) => item.id === "I9")
          ? domain.l2
          : [
              ...domain.l2,
              {
                id: "I9",
                name: "重要消息弹窗",
                path: "/content/important-notices",
                prdAnchor: "I9",
                batch: "V4",
                status: "flagship",
              },
            ],
      },
);

type LeaveTarget = "close" | "refresh" | NoticeEventKey | { eventKey: NoticeEventKey; enabled: boolean };

interface ScenarioModel {
  overview: NoticeOverview | null;
  loading: boolean;
  error: string | null;
  denied: boolean;
  loadedAtText: string | null;
  staleReason: string | null;
  savedStale: I9SavedStaleState | null;
  canWrite: boolean;
  canViewServiceRoster: boolean;
  pendingRecords: I9PendingRecord[];
  unavailablePageLabels?: Record<string, string>;
  editor: (I9EditorState & { touched?: Partial<Record<NoticeFieldPath, boolean>>; submitted?: boolean }) | null;
  confirm: I9ConfirmState | null;
  openBlocked: I9OpenBlockedState | null;
  leaveTarget?: LeaveTarget;
  afterSave?: LeaveTarget;
  conflict: I9ConflictState | null;
  deferred?: boolean;
}

function makePeakDraft(base: NoticeDraft): NoticeDraft {
  return {
    ...cloneDraft(base),
    content: {
      zh: { ...V1_PEAK_CONTENT.zh },
      en: { ...V1_PEAK_CONTENT.en },
      vi: { ...V1_PEAK_CONTENT.vi },
    },
    validDays: 7,
  };
}

function withTemplate(overview: NoticeOverview, template: NoticeTemplate): NoticeOverview {
  return { ...overview, templates: overview.templates.map(t => t.eventKey === template.eventKey ? template : t) };
}

function reviewConflict(model: ScenarioModel): ScenarioModel {
  if (!model.editor || !model.overview) return model;
  const { baseline, draft: mine, eventKey } = model.editor;
  const latest: NoticeTemplate = {
    ...baseline,
    version: baseline.version + 1,
    updatedAt: "2026-12-16T13:12:00+08:00",
    updatedBy: 102,
    updatedByName: "王敏",
    updatedByUsername: "wangmin@uvel.io",
    imTool: "WHATSAPP",
    imLink: "https://wa.me/84901234567",
  };
  return {
    ...model, overview: withTemplate(model.overview, latest), deferred: false,
    conflict: { step: "review", eventKey, baseline, latest, mine, savedAtText: "13:12" },
  };
}

function leaveEditor(model: ScenarioModel, target: LeaveTarget): ScenarioModel {
  const next = { ...model, editor: null, conflict: null, leaveTarget: undefined, afterSave: undefined, deferred: false };
  if (target === "refresh") return { ...next, staleReason: null, savedStale: null };
  if (target === "close" || !model.overview) return next;
  if (typeof target === "object") {
    const { eventKey, enabled } = target;
    const template = findTemplate(model.overview, eventKey);
    const kind = enabled ? "enable" : "disable";
    const errors = validateNoticeChange(template, { action: kind }, model.overview);
    if (enabled && Object.keys(errors).length) {
      const openBlocked = eventKey === "VRANK_V4" && errors["content.zh.title"]
        ? buildScenario("open-blocked").openBlocked : { eventKey, summary: Object.values(errors)[0]! };
      return { ...next, openBlocked };
    }
    return { ...next, confirm: { kind, eventKey, template, validateReason: noticeReasonError } };
  }
  const baseline = findTemplate(model.overview, target);
  return { ...next, editor: { eventKey: target, baseline, draft: model.canWrite ? noticeStartDraft(baseline) : noticeDraft(baseline) } };
}

function buildScenario(state: I9PreviewStateName): ScenarioModel {
  const baseModel = (overview: NoticeOverview | null): ScenarioModel => ({
    overview,
    loading: false,
    error: null,
    denied: false,
    loadedAtText: "13:05",
    staleReason: null,
    savedStale: null,
    canWrite: true,
    canViewServiceRoster: true,
    pendingRecords: [],
    editor: null,
    confirm: null,
    openBlocked: null,
    conflict: null,
  });

  if (state === "denied") {
    return { ...baseModel(null), denied: true, loadedAtText: null, canWrite: false, canViewServiceRoster: false };
  }
  if (state === "loading") {
    return { ...baseModel(null), loading: true, loadedAtText: null };
  }
  if (state === "error") {
    return {
      ...baseModel(null),
      error: "暂时无法加载 12 套模板，请稍后重试；一直失败请联系值班人员。",
      loadedAtText: "13:05",
    };
  }

  if (state === "first" || state === "first-edit" || state === "first-edit-days" || state === "confirm-open") {
    const overview = createFactoryDayOneOverview();
    const model = baseModel(overview);
    if (state === "first-edit") {
      const v1 = findTemplate(overview, "VRANK_V1");
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: noticeStartDraft(v1),
        dirty: false,
      };
    } else if (state === "first-edit-days") {
      const v1 = findTemplate(overview, "VRANK_V1");
      const draft = makePeakDraft(v1);
      draft.imTool = "TELEGRAM";
      draft.imLink = "https://t.me/uvel_vip";
      draft.validDays = 0;
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft,
        validDaysInput: "0",
        fieldErrors: { validDays: "要填 1–30 的整数" },
        saveBlockedReason: "有效天数要在 1–30 之间，改好才能保存",
        dirty: true,
      };
    } else if (state === "confirm-open") {
      const frozen = findTemplate(overview, "WITHDRAWAL_FROZEN");
      model.confirm = {
        kind: "enable",
        eventKey: "WITHDRAWAL_FROZEN",
        template: frozen,
        scopeKey: "preview-confirm-open",
      };
    }
    return model;
  }

  const optionalVi = state === "lang-empty" || state === "err-partial";
  const overview = createStandardOverview({
    requiredLanguages: optionalVi ? ["zh", "en"] : ["zh", "en", "vi"],
    pages: state === "save-failed" ? SAMPLE_PAGES_NO_GENESIS : undefined,
  });
  const model = baseModel(overview);
  if (state === "save-failed") {
    model.unavailablePageLabels = { "/pages/store/genesis": "商城 · Genesis" };
  }

  const v1 = findTemplate(overview, "VRANK_V1");
  const peakDraft = makePeakDraft(v1);

  switch (state) {
    case "list":
    case "list-q":
      return model;

    case "readonly-list":
      model.canWrite = false;
      model.canViewServiceRoster = false;
      return model;

    case "readonly-drawer":
      model.canWrite = false;
      model.canViewServiceRoster = false;
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: cloneDraft(v1),
        dirty: false,
      };
      return model;

    case "stale":
      model.staleReason = "refresh-failed";
      return model;

    case "saved-stale":
      model.savedStale = { eventKey: "VRANK_V1" };
      return model;

    case "open-blocked":
      model.openBlocked = {
        eventKey: "VRANK_V4",
        summary: "中文现在是必填语言，已保存的内容里中文还没填。",
        detail: "启用按已保存的整套内容检查。先编辑补上中文并保存，再回来启用。",
      };
      return model;

    case "confirm-close": {
      const review = findTemplate(overview, "PURCHASE_REVIEW");
      model.confirm = {
        kind: "disable",
        eventKey: "PURCHASE_REVIEW",
        template: review,
        initialReason: "资金类先停，等客服排班调整后再开",
        scopeKey: "preview-confirm-close",
      };
      return model;
    }

    case "peak":
    case "help-text":
    case "help-days":
    case "im-tools":
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: peakDraft,
        dirty: true,
      };
      return model;

    case "funds": {
      const frozen = findTemplate(overview, "WITHDRAWAL_FROZEN");
      model.editor = {
        eventKey: "WITHDRAWAL_FROZEN",
        baseline: frozen,
        draft: cloneDraft(frozen),
      };
      return model;
    }

    case "target-page": {
      const fp = findTemplate(overview, "FIRST_PURCHASE");
      model.editor = {
        eventKey: "FIRST_PURCHASE",
        baseline: fp,
        draft: cloneDraft(fp),
      };
      return model;
    }

    case "target-support": {
      const fw = findTemplate(overview, "FIRST_WITHDRAWAL");
      model.editor = {
        eventKey: "FIRST_WITHDRAWAL",
        baseline: fw,
        draft: cloneDraft(fw),
      };
      return model;
    }

    case "reward-empty": {
      const d = cloneDraft(peakDraft);
      d.content.zh.reward = "";
      d.content.en.reward = "";
      d.content.vi.reward = "";
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: d,
        dirty: true,
      };
      return model;
    }

    case "reward-max": {
      const v8 = findTemplate(overview, "VRANK_V8");
      const d = cloneDraft(v8);
      d.content = {
        zh: { ...V8_MAX_CONTENT.zh },
        en: { ...V8_MAX_CONTENT.en },
        vi: { ...V8_MAX_CONTENT.vi },
      };
      d.imTool = "TELEGRAM";
      d.imLink = "https://t.me/uvel_vip";
      model.editor = {
        eventKey: "VRANK_V8",
        baseline: v8,
        draft: d,
        previewLanguage: "en",
        dirty: true,
      };
      return model;
    }

    case "lang-empty": {
      const v5 = findTemplate(overview, "VRANK_V5");
      const d = cloneDraft(v5);
      d.content = {
        zh: { ...V5_NO_VI_CONTENT.zh },
        en: { ...V5_NO_VI_CONTENT.en },
        vi: { ...V5_NO_VI_CONTENT.vi },
      };
      d.imTool = "TELEGRAM";
      d.imLink = "https://t.me/uvel_vip";
      model.editor = {
        eventKey: "VRANK_V5",
        baseline: v5,
        draft: d,
        previewLanguage: "vi",
        dirty: true,
      };
      return model;
    }

    case "err-partial": {
      const v5 = findTemplate(overview, "VRANK_V5");
      const d = cloneDraft(v5);
      d.content = {
        zh: { ...V5_NO_VI_CONTENT.zh },
        en: { ...V5_NO_VI_CONTENT.en },
        vi: {
          title: "Chúc mừng bạn đã đạt V5",
          reward: "Thưởng nâng cấp 88 USDT",
          body: "",
          note: "",
          buttonLabel: "",
        },
      };
      d.imTool = "TELEGRAM";
      d.imLink = "https://t.me/uvel_vip";
      model.editor = {
        eventKey: "VRANK_V5",
        baseline: v5,
        draft: d,
        previewLanguage: "vi",
        fieldErrors: {
          "content.vi.body": "还要填正文，或把越南语整份清空",
          "content.vi.buttonLabel": "还要填按钮文字，或把越南语整份清空",
        },
        saveBlockedReason: "越南语只填了一部分：补上正文和按钮文字，或整份清空",
        dirty: true,
      };
      return model;
    }

    case "err-reward": {
      const d = cloneDraft(peakDraft);
      d.content.en.reward = "";
      d.content.vi.reward = "";
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: d,
        fieldErrors: {
          "content.en.reward": "补上这一种，或清空所有奖励",
          "content.vi.reward": "补上这一种，或清空所有奖励",
        },
        saveBlockedReason: "奖励只填了中文：补上英文、越南语，或清空所有奖励",
        dirty: true,
      };
      return model;
    }

    case "err-chinese": {
      const d = cloneDraft(peakDraft);
      d.content.vi.title = "Chúc mừng 升级 V1";
      d.content.en.buttonLabel = "Contact 顾问";
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: d,
        fieldErrors: {
          "content.vi.title": "越南语里不能有中文字",
          "content.en.buttonLabel": "英文里不能有中文字",
        },
        saveBlockedReason: "英文按钮文字、越南语标题里有中文字，改掉才能保存",
        dirty: true,
      };
      return model;
    }

    case "err-rule": {
      const d = cloneDraft(peakDraft);
      d.content.zh.body = "请联系你的专属顾问，领取 {level} 升级奖励。";
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: d,
        fieldErrors: {
          "content.zh.body": "这一项不符合内容规则：不能用变量",
        },
        saveBlockedReason: "中文正文不符合内容规则，改好才能保存",
        dirty: true,
      };
      return model;
    }

    case "err-fallback": {
      const d = cloneDraft(peakDraft);
      d.imTool = null;
      d.imLink = "";
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: d,
        fieldErrors: { imTool: "兜底 IM 未填，不能保存" },
        saveBlockedReason: "先选兜底 IM 工具并填链接，才能保存",
        dirty: true,
      };
      return model;
    }

    case "err-fallback-link": {
      const d = cloneDraft(peakDraft);
      d.imTool = "TELEGRAM";
      d.imLink = "";
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: d,
        fieldErrors: { imLink: "兜底 IM 未填，不能保存" },
        saveBlockedReason: "填上兜底 IM 链接，才能保存",
        dirty: true,
      };
      return model;
    }

    case "err-im": {
      const d = cloneDraft(peakDraft);
      d.imTool = "TELEGRAM";
      d.imLink = "https://telegram.me/uvel_vip";
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: d,
        fieldErrors: { imLink: "域名要是 t.me，现在是 telegram.me" },
        saveBlockedReason: "兜底 IM 链接格式不对，改好才能保存",
        dirty: true,
      };
      return model;
    }

    case "err-length": {
      const d = cloneDraft(peakDraft);
      d.content.zh.buttonLabel = "立即联系我的专属顾问领取奖励";
      d.content.vi.body = "Hãy liên hệ cố vấn riêng của bạn để nhận phần thưởng nâng cấp V1 ngay trong hôm nay nhé.";
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: d,
        fieldErrors: {
          "content.zh.buttonLabel": "多了 2 个字符",
          "content.vi.body": "多了 8 个字符",
        },
        saveBlockedReason: "中文按钮文字、越南语正文超长，删减后才能保存",
        dirty: true,
      };
      return model;
    }

    case "confirm-leave":
    case "leave-refresh":
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: peakDraft,
        dirty: true,
      };
      model.leaveTarget = state === "leave-refresh" ? "refresh" : "close";
      return model;

    case "save-reason":
    case "reason-short":
    case "submitting":
    case "reason-rejected":
    case "reason-policy-error":
    case "storage-blocked":
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: peakDraft,
        dirty: true,
      };
      model.confirm = {
        kind: "save",
        eventKey: "VRANK_V1",
        template: v1,
        nextDraft: peakDraft,
        initialReason:
          state === "reason-short"
            ? "改按钮"
            : state === "reason-rejected"
              ? "按钮改字，天数改回 7"
              : "按钮去掉「领取」，有效期改回 7 天",
        reasonError: state === "reason-rejected" ? "操作理由没有通过，请改写后再确认。" : null,
        rejectedReason: state === "reason-rejected" ? "按钮改字，天数改回 7" : undefined,
        scopeKey: `preview-${state}`,
      };
      return model;

    case "conflict":
    case "conflict-review":
      model.editor = { eventKey: "VRANK_V1", baseline: v1, draft: peakDraft };
      model.conflict = { step: "notice", eventKey: "VRANK_V1" };
      return state === "conflict-review" ? reviewConflict(model) : model;

    case "mismatch":
      model.pendingRecords = [
        {
          id: "rec-mismatch-v1",
          eventKey: "VRANK_V1",
          action: "save",
          summary: "按钮文字、有效天数",
          submittedAtText: "13:20",
          status: "mismatch",
        },
      ];
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: peakDraft,
        locked: true,
        banner: {
          tone: "danger",
          title: "没有保存",
          detail: "这次提交和原操作内容不同，没有按这次内容保存。请先核对原操作。",
        },
        lockedAction: {
          note: "核对原操作前不能再保存这一套",
          primaryLabel: "查询原操作",
          onPrimary: () => undefined,
        },
        dirty: true,
      };
      return model;

    case "unknown":
      model.pendingRecords = [
        {
          id: "rec-unknown-v1",
          eventKey: "VRANK_V1",
          action: "save",
          summary: "按钮文字、有效天数",
          submittedAtText: "13:20",
          status: "unknown",
        },
      ];
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: peakDraft,
        locked: true,
        banner: {
          tone: "warn",
          title: "保存结果还没确认",
          detail: "提交后没有收到明确结果，不知道是否已保存。内容已锁定，先查询原操作；暂未查到原操作时，才能按原操作重试。关掉抽屉后也可以在列表上方继续查询。",
        },
        lockedAction: {
          note: "结果确认前不能修改这一套",
          primaryLabel: "查询原操作",
          onPrimary: () => undefined,
        },
        dirty: true,
      };
      return model;

    case "unknown-notfound":
      model.pendingRecords = [
        {
          id: "rec-notfound-v1",
          eventKey: "VRANK_V1",
          action: "save",
          summary: "按钮文字、有效天数",
          submittedAtText: "13:20",
          status: "not_found",
          canRetry: true,
        },
      ];
      model.editor = {
        eventKey: "VRANK_V1",
        baseline: v1,
        draft: peakDraft,
        locked: true,
        banner: {
          tone: "warn",
          title: "暂未查到原操作",
          detail: "可以按原操作重试：内容和理由都和 13:20（北京时间）提交的一样。",
        },
        lockedAction: {
          note: "重试用的是原来的内容，不能修改",
          primaryLabel: "按原操作重试",
          onPrimary: () => undefined,
        },
        dirty: true,
      };
      return model;

    case "unknown-list":
      model.pendingRecords = [
        {
          id: "rec-v1",
          eventKey: "VRANK_V1",
          action: "save",
          summary: "按钮文字、有效天数",
          submittedAtText: "13:20",
          status: "unknown",
        },
        {
          id: "rec-review",
          eventKey: "PURCHASE_REVIEW",
          action: "disable",
          submittedAtText: "13:24",
          status: "unknown",
        },
      ];
      return model;

    case "save-failed": {
      const v2 = findTemplate(overview, "VRANK_V2");
      model.editor = {
        eventKey: "VRANK_V2",
        baseline: v2,
        draft: cloneDraft(v2),
        unavailablePageLabel: "商城 · Genesis",
        banner: {
          tone: "danger",
          title: "没有保存",
          detail: "所选的站内页面「商城 · Genesis」已不可选。填的内容都还在；这一套仍可以在列表里停用。",
        },
        fieldErrors: {
          pageRoute: "「商城 · Genesis」已不可选，换一个页面或改去向",
        },
        saveBlockedReason: "换一个站内页面或改去向后才能保存",
        dirty: true,
      };
      return model;
    }
  }
}

export function ImportantNoticesPreview() {
  const query = useSearchParams();
  const rawState = query.get("state") ?? "";
  const stateName: I9PreviewStateName = (I9_PREVIEW_STATES as readonly string[]).includes(rawState)
    ? (rawState as I9PreviewStateName)
    : "peak";
  const theme: "light" | "dark" = query.get("theme") === "dark" ? "dark" : "light";

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  return <PreviewHost key={`${stateName}:${theme}`} stateName={stateName} theme={theme} />;
}

let previewReasonPolicyMode: "ok" | "error" | null = null;
let originalWindowFetch: typeof window.fetch | null = null;

function installPreviewReasonPolicyFetch(mode: "ok" | "error") {
  previewReasonPolicyMode = mode;
  if (typeof window === "undefined") return;
  if (!originalWindowFetch) {
    originalWindowFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (previewReasonPolicyMode && url.includes("/api/admin/platform/audit/reason-policy")) {
        if (previewReasonPolicyMode === "error") {
          return Promise.resolve(
            new Response(
              JSON.stringify({ code: 503, message: "A2_REASON_POLICY_UNAVAILABLE", data: null }),
              { status: 503, headers: { "Content-Type": "application/json" } },
            ),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              code: 0,
              message: "OK",
              data: { minChars: 8, maxChars: 200, sourceKey: "admin.a2.reason_min_chars" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      return originalWindowFetch!(input, init);
    };
  }
}

function PreviewHost({ stateName, theme }: { stateName: I9PreviewStateName; theme: "light" | "dark" }) {
  const [model, setModel] = useState<ScenarioModel>(() => buildScenario(stateName));
  const [hydrated, setHydrated] = useState(false);
  const triggeredRef = useRef(false);

  // 仅在此开发入口拦截 A2 理由规则请求（probe-i9 第六节），确保生产 OperationConfirmModal 正常运作。
  // 同步安装拦截器，避免 OperationConfirmModal 首次挂载时请求晚一帧而停留在「正在加载」。
  if (typeof window !== "undefined") {
    installPreviewReasonPolicyFetch(stateName === "reason-policy-error" ? "error" : "ok");
  }

  useLayoutEffect(() => {
    installPreviewReasonPolicyFetch(stateName === "reason-policy-error" ? "error" : "ok");
    setHydrated(true);
    return () => {
      previewReasonPolicyMode = null;
    };
  }, [stateName]);

  // 针对内部非受控弹层（Explain / Select）和 OperationConfirmModal 提交/报错状态，通过真实 DOM 交互触发展开。
  useEffect(() => {
    if (!hydrated || triggeredRef.current) return;
    let cancelled = false;
    let attempts = 0;

    const tryTrigger = () => {
      if (cancelled || triggeredRef.current) return;
      attempts++;

      if (stateName === "help-text") {
        const btn = document.querySelector<HTMLButtonElement>('[aria-label="弹窗文字的规则"]');
        if (btn) {
          triggeredRef.current = true;
          btn.click();
          return;
        }
      } else if (stateName === "help-days") {
        const btn = document.querySelector<HTMLButtonElement>('[aria-label="有效天数怎么算"]');
        if (btn) {
          triggeredRef.current = true;
          btn.click();
          return;
        }
      } else if (stateName === "list-q") {
        const btn = document.querySelector<HTMLButtonElement>('[aria-label="等级晋升规则与人数说明"]');
        if (btn) {
          triggeredRef.current = true;
          btn.click();
          return;
        }
      } else if (stateName === "im-tools") {
        const trigger = document.querySelector<HTMLButtonElement>('button.rd-select[aria-label="兜底 IM 工具"]');
        if (trigger) {
          triggeredRef.current = true;
          trigger.focus();
          trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
          return;
        }
      } else if (stateName === "target-page") {
        const trigger = document.querySelector<HTMLButtonElement>('button.rd-select[aria-label="站内页面"]');
        if (trigger) {
          triggeredRef.current = true;
          trigger.focus();
          trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
          return;
        }
      } else if (stateName === "reason-short" || stateName === "reason-rejected") {
        const ta = document.querySelector<HTMLTextAreaElement>(".rd-reason-field textarea");
        const submitBtn = document.querySelector<HTMLButtonElement>('.rd-modal-foot button[data-variant="primary"]');
        const readyHint = document.querySelector(".rd-reason-field .rd-form-hint");
        if (ta && submitBtn && readyHint?.textContent?.includes("至少")) {
          triggeredRef.current = true;
          submitBtn.click();
          return;
        }
      } else if (stateName === "submitting" || stateName === "storage-blocked") {
        const submitBtn = document.querySelector<HTMLButtonElement>(
          '.rd-modal-foot button[data-variant="primary"]:not([aria-disabled="true"])',
        );
        if (submitBtn) {
          triggeredRef.current = true;
          submitBtn.click();
          return;
        }
      } else {
        triggeredRef.current = true;
        return;
      }

      if (attempts < 40) {
        window.setTimeout(tryTrigger, 50);
      }
    };

    const timer = window.setTimeout(tryTrigger, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [hydrated, stateName]);

  const role = model.canWrite ? "superadmin" : "auditor";
  const writable = model.canWrite && !model.staleReason && !model.savedStale;
  const editor = model.editor && { ...model.editor };
  if (editor && model.overview && model.canWrite && !editor.locked) {
    const validation = noticeFormValidation(editor, model.overview);
    editor.dirty = validation.dirty;
    editor.edited = validation.edited;
    editor.fieldErrors ??= validation.fieldErrors;
    editor.saveBlockedReason ??= validation.saveBlockedReason;
    if (model.conflict) {
      const refresh = model.conflict.step === "notice";
      editor.locked = true;
      editor.saveBlockedReason = "先刷新，加载到最新内容再操作";
      editor.lockedAction = {
        note: "刚被别人改过", primaryLabel: refresh ? "刷新" : "核对差别",
        onPrimary: () => setModel(cur => refresh ? reviewConflict(cur) : { ...cur, deferred: false }),
      };
    }
  }

  const leave = (target: LeaveTarget) => {
    const edited = editor?.edited && (!editor.locked || model.conflict);
    setModel(cur => edited ? { ...cur, leaveTarget: target } : leaveEditor(cur, target));
  };
  const requestSave = (afterSave?: LeaveTarget) => {
    if (!writable || !editor || editor.locked) return;
    if (editor.saveBlockedReason || !editor.dirty) {
      setModel(cur => ({ ...cur, editor: cur.editor && { ...cur.editor, submitted: true } }));
      return;
    }
    setModel(cur => ({
      ...cur, leaveTarget: undefined, afterSave,
      confirm: {
        kind: "save", eventKey: editor.eventKey, template: editor.baseline,
        nextDraft: noticeDraft(editor.draft), validateReason: noticeReasonError,
      },
    }));
  };
  const target = model.leaveTarget;
  const leaveGuard: I9LeaveGuardState | null = target ? {
    intent: target === "refresh" ? "refresh" : "leave",
    saveBlocked: editor?.saveBlockedReason ?? undefined,
    onStay: () => setModel(cur => ({ ...cur, leaveTarget: undefined })),
    onDiscard: () => setModel(cur => leaveEditor(cur, target)),
    onSaveAndContinue: () => requestSave(target),
  } : null;

  const confirmSubmitHandler = useMemo(() => {
    if (stateName === "submitting") {
      return () => new Promise<void>(() => {});
    }
    if (stateName === "storage-blocked") {
      return async () => {
        throw new Error("浏览器存不下这次的记录，没有提交；请检查浏览器的存储设置后重试。");
      };
    }
    return () => {
      setModel(cur => {
        if (!cur.confirm || !cur.overview) return cur;
        const { template, kind, nextDraft } = cur.confirm;
        const saved = {
          ...template, ...nextDraft, version: template.version + 1,
          enabled: kind === "save" ? template.enabled : kind === "enable",
          enabledAt: kind === "enable" ? new Date().toISOString() : template.enabledAt,
        };
        const next = { ...cur, confirm: null, overview: withTemplate(cur.overview, saved) };
        return kind === "save" ? leaveEditor(next, cur.afterSave ?? "close") : next;
      });
    };
  }, [stateName]);

  const hasOverlay = Boolean(
    hydrated && (model.editor || model.confirm || model.openBlocked || leaveGuard || model.conflict),
  );

  return (
    <div
      className={hasOverlay ? "grid h-screen w-screen overflow-clip" : "grid min-h-screen w-full"}
      style={{
        gridTemplateColumns: "var(--admin-sidebar-w) minmax(0, 1fr)",
        gridTemplateRows: "var(--admin-topbar-h) minmax(0, 1fr)",
        background: "var(--rd-bg)",
      }}
    >
      <style>
        {".rd-drawer[data-state=open], .rd-modal[data-state=open], .rd-pop[data-state=open], .rd-select-content[data-state=open] { animation: none !important; }"}
      </style>
      <div style={{ gridColumn: 1, gridRow: "1 / span 2", minWidth: 0 }}>
        <Sidebar role={role} domains={PREVIEW_DOMAINS} collapsed={false} expanded={["I"]} servicePending={15} />
      </div>
      <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
        <TopBar role={role} operator="运营-林晓" domains={PREVIEW_DOMAINS} authorities={[]} servicePending={15} />
      </div>
      <main
        style={{
          gridColumn: 2,
          gridRow: 2,
          minWidth: 0,
          overflowY: hasOverlay ? "hidden" : undefined,
          padding: "var(--admin-gutter)",
        }}
      >
        <div className="content-shell">
          <RdPage>
            <I9View
              overview={model.overview}
              loading={model.loading}
              error={model.error}
              denied={model.denied}
              loadedAtText={model.loadedAtText}
              staleReason={model.staleReason}
              savedStale={model.savedStale}
              canWrite={model.canWrite}
              canViewServiceRoster={model.canViewServiceRoster}
              pendingRecords={model.pendingRecords}
              unavailablePageLabels={model.unavailablePageLabels}
              editor={hydrated ? editor : null}
              confirm={hydrated ? model.confirm : null}
              openBlocked={hydrated ? model.openBlocked : null}
              leaveGuard={hydrated ? leaveGuard : null}
              conflict={hydrated && !model.deferred ? model.conflict : null}
              previewTheme={theme}
              onRefresh={() => leave("refresh")}
              onRetry={() => setModel(buildScenario("list"))}
              onOpenTemplate={leave}
              onToggleTemplate={(eventKey, enabled) => { if (writable) leave({ eventKey, enabled }); }}
              onCloseEditor={() => leave("close")}
              onNavigateTemplate={leave}
              onFieldBlur={path => setModel(cur => ({
                ...cur, editor: cur.editor && { ...cur.editor, touched: { ...cur.editor.touched, [path]: true } },
              }))}
              onDraftChange={(next, meta) =>
                setModel((cur) =>
                  cur.editor
                    ? {
                        ...cur,
                        editor: {
                          ...cur.editor,
                          draft: next,
                          validDaysInput: meta?.validDaysInput !== undefined ? meta.validDaysInput : cur.editor.validDaysInput,
                          fieldErrors: undefined, saveBlockedReason: undefined,
                          submitted: cur.editor.submitted || !!cur.editor.fieldErrors,
                        },
                      }
                    : cur,
                )
              }
              onPreviewLanguageChange={(lang) =>
                setModel((cur) =>
                  cur.editor ? { ...cur, editor: { ...cur.editor, previewLanguage: lang } } : cur,
                )
              }
              onRequestSave={() => requestSave()}
              onConfirmSubmit={confirmSubmitHandler}
              onConfirmCancel={() => setModel((cur) => ({ ...cur, confirm: null, afterSave: undefined }))}
              onCloseOpenBlocked={() => setModel((cur) => ({ ...cur, openBlocked: null }))}
              onEditFromBlocked={(eventKey) => {
                setModel(cur => {
                  const next = leaveEditor({ ...cur, openBlocked: null }, eventKey);
                  return { ...next, editor: next.editor && { ...next.editor, submitted: true } };
                });
              }}
              onConflictStay={() => setModel(cur => ({ ...cur, deferred: true }))}
              onConflictRefresh={() => setModel(reviewConflict)}
              onConflictDefer={() => setModel(cur => ({ ...cur, deferred: true }))}
              onConflictDiscard={() => setModel(cur => cur.conflict?.step === "review" ? leaveEditor(cur, cur.conflict.eventKey) : cur)}
              onConflictApplyMerged={(draft, baseline) => setModel(cur => ({
                ...cur, conflict: null, editor: { eventKey: baseline.eventKey, baseline, draft },
              }))}
              onQueryPending={() => undefined}
              onRetryPending={() => undefined}
            />
          </RdPage>
        </div>
      </main>
    </div>
  );
}

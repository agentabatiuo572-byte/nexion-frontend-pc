"use client";

/**
 * I9 重要消息弹窗 · 纯受控展示视图（不发请求、不读登录态）。
 * 包含三张转置矩阵、待确认操作找回区、编辑/查看抽屉、启用/停用/保存确认框、
 * 离开保护、版本冲突两步核对，以及加载、空读、错误、刷新失败、无权限态。
 */
import { useMemo, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, Award, Eye, Gift, History, Info, Lock, Pencil, RefreshCw, Wallet } from "lucide-react";
import {
  AdminIdentityCell,
  AdminIdentityInline,
  adminIdentityToastText,
  BlockState,
  Button,
  DiffList,
  Explain,
  Fact,
  Facts,
  Fold,
  IrreversibleTag,
  Modal,
  Notice,
  PageHeader,
  Panel,
  StatusTag,
  type DiffRow,
} from "@/app/components/rd";
import { OperationConfirmModal, PaginationExemption } from "@/app/components/domain-views/design-kit";
import { LeaveDialog } from "@/app/components/domain-views/i-tabs/i5-writes";
import { businessZone, parseBusinessTime } from "@/lib/admin/business-time";
import { mergeNoticeDraft, noticeStartDraft } from "@/lib/admin/i9-important-notice-client";
import {
  NOTICE_LANGUAGES,
  type NoticeDraft,
  type NoticeEventKey,
  type NoticeLanguage,
  type NoticeOverview,
  type NoticeTemplate,
  type NoticeTextField,
  type SupportImTool,
} from "@/lib/admin/i9-important-notice-contract";
import {
  I9Editor,
  I9_EVENT_META,
  I9_FIELD_LABELS,
  I9_IM_TOOL_META,
  I9_LANG_LABELS,
  I9_TARGET_LABELS,
  formatI9Modifier,
  formatI9MonthDay,
  formatI9ShortDateTime,
  isI9TemplateContentEmpty,
  type I9EditorState,
  type I9EditorProps,
} from "./i9-editor";
import "./i9.css";

export type { I9EditorBanner, I9EditorLockedAction, I9EditorState } from "./i9-editor";
export { I9_EVENT_META, isI9DraftEqual, isI9TemplateContentEmpty } from "./i9-editor";

export interface I9PendingRecord {
  id: string;
  eventKey: NoticeEventKey;
  action: "save" | "enable" | "disable";
  /** 简短改动项摘要，例如「按钮文字、有效天数」。 */
  summary?: string;
  /** 业务时区下的提交时刻，例如「13:20」。 */
  submittedAtText: string;
  status: "unknown" | "checking" | "not_found" | "mismatch" | "expired" | "failed";
  /** 可覆盖默认行尾状态文案（默认按 status 显示「结果未确认」/「暂未查到原操作」等）。 */
  statusLabel?: string;
  /** 是否允许「按原操作重试」（由外层按 NOT_FOUND、未过期、本人有写权计算）。 */
  canRetry?: boolean;
  /** 重试遭明确业务拒绝时显示人工核实解除入口。 */
  canRelease?: boolean;
  retrying?: boolean;
}

export interface I9ConfirmState {
  kind: "save" | "enable" | "disable";
  eventKey: NoticeEventKey;
  /** 作为基线与展示信息的已保存模板。 */
  template: NoticeTemplate;
  /** kind="save" 时必传：待保存草稿，用于与 template 计算前后差异表。 */
  nextDraft?: NoticeDraft;
  /** 可选预填操作理由（例如预览或拒后保留）。 */
  initialReason?: string;
  /** 理由本身被拒时的就地报错（显示在理由框下，改写后自动消除）。 */
  reasonError?: string | null;
  validateReason?: (reason: string) => string | undefined;
  /** 与 reasonError 绑定的被拒原文；运营改写后不再报错。 */
  rejectedReason?: string;
  /** 阻止提交的顶部橙黄提示（如策略/前置门禁）。 */
  blockedReason?: string | null;
  /** 确认框步骤重置键。 */
  scopeKey?: string;
}

export interface I9OpenBlockedState {
  eventKey: NoticeEventKey;
  summary: string;
  detail?: string;
}

export interface I9LeaveGuardState {
  intent: "leave" | "refresh";
  saveBlocked?: string;
  onStay: () => void;
  onDiscard: () => void;
  onSaveAndContinue?: () => void;
}

export interface I9ConflictReviewRow {
  key: string;
  label: string;
  latestText: ReactNode;
  mineText: ReactNode;
  winner: "mine" | "latest";
  winnerHint: string;
  loserHint?: string;
}

export type I9ConflictState =
  | {
      step: "notice";
      eventKey: NoticeEventKey;
      refreshing?: boolean;
      refreshError?: string | null;
    }
  | {
      step: "review";
      eventKey: NoticeEventKey;
      baseline: NoticeTemplate;
      latest: NoticeTemplate;
      mine: NoticeDraft;
      /** 别人保存的时刻，例如「13:12」；缺省按 latest.updatedAt 自动格式化。 */
      savedAtText?: string;
      /** 可直接传入已整理好的差异行；不传则由组件按 baseline/latest/mine 自动三方合并计算。 */
      rows?: readonly I9ConflictReviewRow[];
    };

export interface I9SavedStaleState {
  eventKey: NoticeEventKey;
  originalOnly?: boolean;
}

export interface I9ViewProps {
  overview: NoticeOverview | null;
  loading?: boolean;
  refreshing?: boolean;
  error?: string | null;
  denied?: boolean;
  /** 最近一次加载（或加载失败）时刻，如「13:05」。 */
  loadedAtText?: string | null;
  /** 业务时区显示名，默认取 businessZone().label（北京时间）。 */
  timeZoneLabel?: string;
  /** 有快照时刷新失败的提示语；非空即锁定全部开关与编辑按钮。 */
  staleReason?: string | null;
  staleKeys?: readonly NoticeEventKey[];
  /** 已保存成功但随后列表重读失败；非空即锁定全部开关与编辑按钮。 */
  savedStale?: I9SavedStaleState | null;
  canWrite: boolean;
  /** 是否展示「去客服接待查看」跳转链接（由接入层按 M5 可达与管理权限计算）。 */
  canViewServiceRoster?: boolean;
  serviceRosterHref?: string;
  onOpenServiceRoster?: () => void;
  /** 本浏览器标签页内该操作人未结清的原操作记录。 */
  pendingRecords?: readonly I9PendingRecord[];
  /** 已记住的已下架站内页面名称（key 为 pageRoute），用于在列表/抽屉/确认框里避免裸露路由。 */
  unavailablePageLabels?: Readonly<Record<string, string>>;
  /** 打开中的编辑/查看抽屉受控态。 */
  editor?: I9EditorState | null;
  /** 启用/停用/保存确认弹窗受控态。 */
  confirm?: I9ConfirmState | null;
  /** 启用校验未通过弹窗受控态。 */
  openBlocked?: I9OpenBlockedState | null;
  /** 未保存离开/刷新保护弹窗受控态。 */
  leaveGuard?: I9LeaveGuardState | null;
  /** 版本冲突两步弹窗受控态。 */
  conflict?: I9ConflictState | null;
  /** 可选主题覆盖（仅传给右侧 App 静帧预览）。 */
  previewTheme?: "light" | "dark";
  /** 可选扩展浮层槽位（如人工核实解除弹窗）。 */
  extraOverlays?: ReactNode;
  onRefresh: () => void;
  onRetry?: () => void;
  onOpenTemplate: (eventKey: NoticeEventKey) => void;
  onToggleTemplate: (eventKey: NoticeEventKey, nextEnabled: boolean) => void;
  onCloseEditor: () => void;
  onNavigateTemplate?: (eventKey: NoticeEventKey) => void;
  onDraftChange: I9EditorProps["onDraftChange"];
  onFieldBlur?: I9EditorProps["onFieldBlur"];
  onPreviewLanguageChange?: (lang: NoticeLanguage) => void;
  onRequestSave: () => void;
  onConfirmSubmit?: (reason: string) => void | Promise<void>;
  onConfirmCancel?: () => void;
  onCloseOpenBlocked?: () => void;
  onEditFromBlocked?: (eventKey: NoticeEventKey) => void;
  onConflictStay?: () => void;
  onConflictRefresh?: () => void;
  onConflictDefer?: () => void;
  onConflictDiscard?: () => void;
  onConflictApplyMerged?: (mergedDraft: NoticeDraft, latestBaseline: NoticeTemplate) => void;
  onQueryPending?: (record: I9PendingRecord) => void;
  onRetryPending?: (record: I9PendingRecord) => void;
  onReleasePending?: (record: I9PendingRecord) => void;
}

const RANK_KEYS: readonly NoticeEventKey[] = [
  "VRANK_V1", "VRANK_V2", "VRANK_V3", "VRANK_V4", "VRANK_V5", "VRANK_V6", "VRANK_V7", "VRANK_V8",
];
const MILESTONE_KEYS: readonly NoticeEventKey[] = ["FIRST_PURCHASE", "FIRST_WITHDRAWAL"];
const FUNDS_KEYS: readonly NoticeEventKey[] = ["WITHDRAWAL_FROZEN", "PURCHASE_REVIEW"];

const SKELETON_ROWS = ["按钮去向", "有效天数", "累计生成", "累计自动弹出", "累计点按钮", "最近修改"] as const;
const SKELETON_WIDTHS = ["70%", "40%", "55%", "50%", "45%", "65%"] as const;

function fmtCount(n: number): string {
  return n.toLocaleString("en-US");
}

function pageLabelFor(
  route: string | null,
  pages: readonly { value: string; label: string }[],
  unavailableLabels?: Readonly<Record<string, string>>,
): { label: string; missing: boolean } {
  if (!route) return { label: "未选择", missing: true };
  const found = pages.find((p) => p.value === route);
  if (found) return { label: found.label, missing: false };
  const remembered = unavailableLabels?.[route];
  return { label: remembered ? `${remembered}（已不可选）` : "原页面已不可选", missing: true };
}

function formatClockOnly(iso: string | null | undefined): string {
  if (!iso || !iso.trim()) return "";
  const ts = parseBusinessTime(iso.trim());
  if (!Number.isFinite(ts)) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: businessZone().zoneId,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(ts);
}

function enableImpactCopy(eventKey: NoticeEventKey): string {
  if (eventKey === "WITHDRAWAL_FROZEN") return "启用后，从现在起暂停的提现会生成弹窗；启用前暂停的不补发。";
  if (eventKey === "PURCHASE_REVIEW") return "启用后，从现在起进入付款确认的订单会生成弹窗；启用前的不补发。";
  if (eventKey === "FIRST_PURCHASE") return "启用后，从现在起首次购买成功的用户会生成弹窗；此前购买的不补发。";
  if (eventKey === "FIRST_WITHDRAWAL") return "启用后，从现在起首次提现到账的用户会生成弹窗；此前到账的不补发。";
  return `启用后，从现在起首次升到「${I9_EVENT_META[eventKey].shortName}」的用户会生成弹窗；此前已升级的不补发。`;
}

function summarizeLanguages(template: NoticeTemplate): string {
  const isFactoryFunds = template.category === "FUNDS" && template.updatedBy === null && template.generatedUsers === 0;
  const filled = NOTICE_LANGUAGES.filter((lang) => {
    const t = template.content[lang];
    return Boolean(t.title.trim() || t.reward.trim() || t.body.trim() || t.note.trim() || t.buttonLabel.trim());
  });
  if (isFactoryFunds && filled.length === 3) return "默认文案，三语都有";
  if (filled.length === 3) return "中、英、越三语已填";
  const missing = NOTICE_LANGUAGES.filter((l) => !filled.includes(l)).map((l) => I9_LANG_LABELS[l]);
  return `${filled.map((l) => I9_LANG_LABELS[l]).join("、")}已填（${missing.join("、")}留空）`;
}

function formatTargetSummary(
  draft: NoticeDraft,
  category: "CONGRATS" | "FUNDS",
  pages: readonly { value: string; label: string }[],
  unavailableLabels?: Readonly<Record<string, string>>,
): string {
  if (category === "FUNDS") return "站内专属客服（固定）";
  if (draft.targetType === "SUPPORT_CHAT") return "站内专属客服";
  if (draft.targetType === "PAGE") {
    const p = pageLabelFor(draft.pageRoute, pages, unavailableLabels);
    return `站内页面 · ${p.label}`;
  }
  const toolLabel = draft.imTool ? I9_IM_TOOL_META[draft.imTool].label : "未选工具";
  return draft.imLink ? `顾问 IM（兜底 ${toolLabel}）` : `顾问 IM（兜底 ${toolLabel}，未填链接）`;
}

export function buildSaveDiffRows(
  baseline: NoticeTemplate,
  nextDraft: NoticeDraft,
  pages: readonly { value: string; label: string }[],
  unavailableLabels?: Readonly<Record<string, string>>,
): DiffRow[] {
  const rows: DiffRow[] = [];
  const isFunds = baseline.category === "FUNDS";
  const fields: readonly NoticeTextField[] = isFunds
    ? ["title", "body", "note", "buttonLabel"]
    : ["title", "reward", "body", "note", "buttonLabel"];

  for (const field of fields) {
    for (const lang of NOTICE_LANGUAGES) {
      const before = baseline.content[lang][field].trim() || "（留空）";
      const after = nextDraft.content[lang][field].trim() || "（留空）";
      rows.push({
        key: `${field}.${lang}`,
        label: `${I9_LANG_LABELS[lang]}${I9_FIELD_LABELS[field]}`,
        before,
        after,
      });
    }
  }

  if (!isFunds) {
    rows.push({
      key: "targetType",
      label: "按钮去向",
      before: I9_TARGET_LABELS[baseline.targetType],
      after: I9_TARGET_LABELS[nextDraft.targetType],
    });
    const beforeIm =
      baseline.targetType === "IM"
        ? baseline.imTool
          ? `${I9_IM_TOOL_META[baseline.imTool].label} · ${baseline.imLink || "未填"}`
          : "未填"
        : "—";
    const afterIm =
      nextDraft.targetType === "IM"
        ? nextDraft.imTool
          ? `${I9_IM_TOOL_META[nextDraft.imTool].label} · ${nextDraft.imLink || "未填"}`
          : "未填"
        : "—";
    if (baseline.targetType === "IM" || nextDraft.targetType === "IM") {
      rows.push({ key: "fallbackIm", label: "兜底 IM", before: beforeIm, after: afterIm });
    }
    const beforePage = baseline.targetType === "PAGE" ? pageLabelFor(baseline.pageRoute, pages, unavailableLabels).label : "—";
    const afterPage = nextDraft.targetType === "PAGE" ? pageLabelFor(nextDraft.pageRoute, pages, unavailableLabels).label : "—";
    if (baseline.targetType === "PAGE" || nextDraft.targetType === "PAGE") {
      rows.push({ key: "pageRoute", label: "站内页面", before: beforePage, after: afterPage });
    }
  }

  rows.push({
    key: "validDays",
    label: "有效天数",
    before: `${baseline.validDays} 天`,
    after: `${nextDraft.validDays} 天`,
  });

  return rows;
}

function formatImPairDisplay(tool: SupportImTool | null, link: string | null): ReactNode {
  if (!tool && !link) return "未填";
  const tName = tool ? I9_IM_TOOL_META[tool].label : "未选工具";
  if (!link) return tName;
  return (
    <>
      {tName}
      <br />
      {link}
    </>
  );
}

function computeThreeWayConflict(
  baseline: NoticeTemplate,
  latest: NoticeTemplate,
  mine: NoticeDraft,
  pages: readonly { value: string; label: string }[],
  unavailableLabels?: Readonly<Record<string, string>>,
): { merged: NoticeDraft; rows: I9ConflictReviewRow[] } {
  const isFunds = latest.category === "FUNDS";
  const fields: readonly NoticeTextField[] = isFunds
    ? ["title", "body", "note", "buttonLabel"]
    : ["title", "reward", "body", "note", "buttonLabel"];

  const start = noticeStartDraft(baseline).content;
  const rows: I9ConflictReviewRow[] = [];
  if (baseline.enabled !== latest.enabled) {
    rows.push({
      key: "enabled",
      label: "现在的状态",
      latestText: latest.enabled ? "已启用" : "已停用",
      mineText: baseline.enabled ? "已启用" : "已停用",
      winner: "latest",
      winnerHint: latest.enabled
        ? "保存后立即生效：用户下次打开时看到新内容，已在屏上的弹窗不变。"
        : "保存后仍是停用的，要到列表里启用。",
      loserHint: "打开时的状态",
    });
  }

  for (const field of fields) {
    for (const lang of NOTICE_LANGUAGES) {
      const bVal = start[lang][field];
      const lVal = latest.content[lang][field].trim();
      const mVal = mine.content[lang][field].trim();
      const userChanged = mVal !== bVal;
      if (mVal !== lVal) {
        rows.push({
          key: `${field}.${lang}`,
          label: `${I9_LANG_LABELS[lang]}${I9_FIELD_LABELS[field]}`,
          latestText: lVal || "（留空）",
          mineText: mVal || "（留空）",
          winner: userChanged ? "mine" : "latest",
          winnerHint: userChanged ? "保留你的" : "用最新的",
          loserHint: userChanged ? undefined : "你没改这一项",
        });
      }
    }
  }

  if (!isFunds) {
    const userChangedTarget =
      mine.targetType !== baseline.targetType
      || mine.imTool !== baseline.imTool
      || (mine.imLink ?? null) !== (baseline.imLink ?? null)
      || (mine.pageRoute ?? null) !== (baseline.pageRoute ?? null);
    const otherChangedTarget =
      latest.targetType !== baseline.targetType
      || latest.imTool !== baseline.imTool
      || (latest.imLink ?? null) !== (baseline.imLink ?? null)
      || (latest.pageRoute ?? null) !== (baseline.pageRoute ?? null);

    const sameTargetType = mine.targetType === latest.targetType;
    if (sameTargetType && mine.targetType === "IM") {
      const imDiff = mine.imTool !== latest.imTool || (mine.imLink ?? null) !== (latest.imLink ?? null);
      if (imDiff && (userChangedTarget || otherChangedTarget)) {
        rows.push({
          key: "fallbackIm",
          label: "兜底 IM",
          latestText: formatImPairDisplay(latest.imTool, latest.imLink),
          mineText: formatImPairDisplay(mine.imTool, mine.imLink),
          winner: userChangedTarget ? "mine" : "latest",
          winnerHint: userChangedTarget ? "保留你的（工具和链接一起留）" : "用最新的（工具和链接一起换）",
          loserHint: userChangedTarget ? undefined : "你没改这一项",
        });
      }
    } else if (sameTargetType && mine.targetType === "PAGE") {
      if ((mine.pageRoute ?? null) !== (latest.pageRoute ?? null) && (userChangedTarget || otherChangedTarget)) {
        rows.push({
          key: "pageRoute",
          label: "站内页面",
          latestText: pageLabelFor(latest.pageRoute, pages, unavailableLabels).label,
          mineText: pageLabelFor(mine.pageRoute, pages, unavailableLabels).label,
          winner: userChangedTarget ? "mine" : "latest",
          winnerHint: userChangedTarget ? "保留你的" : "用最新的",
          loserHint: userChangedTarget ? undefined : "你没改这一项",
        });
      }
    } else if (!sameTargetType && (userChangedTarget || otherChangedTarget)) {
      rows.push({
        key: "targetBundle",
        label: "按钮去向",
        latestText: formatTargetSummary(latest, latest.category, pages, unavailableLabels),
        mineText: formatTargetSummary(mine, latest.category, pages, unavailableLabels),
        winner: userChangedTarget ? "mine" : "latest",
        winnerHint: userChangedTarget ? "保留你的" : "用最新的",
        loserHint: userChangedTarget ? undefined : "你没改这一项",
      });
    }
  }

  const userChangedDays = mine.validDays !== baseline.validDays;
  const otherChangedDays = latest.validDays !== baseline.validDays;
  if (mine.validDays !== latest.validDays && (userChangedDays || otherChangedDays)) {
    rows.push({
      key: "validDays",
      label: "有效天数",
      latestText: `${latest.validDays} 天`,
      mineText: `${mine.validDays} 天`,
      winner: userChangedDays ? "mine" : "latest",
      winnerHint: userChangedDays ? "保留你的" : "用最新的",
      loserHint: userChangedDays ? undefined : "你没改这一项",
    });
  }

  return { merged: mergeNoticeDraft(baseline, mine, latest).draft, rows };
}

function MatrixHelp({ lead }: { lead?: string }) {
  return (
    <div className="i9-pop-content">
      <b className="i9-pop-title">说明</b>
      {lead && <p>{lead}</p>}
      <p className={lead ? "i9-pop-h" : undefined}>人数怎么算</p>
      <p>按每套模板的用户去重，停用或到期不清零。</p>
      <ul>
        <li><b>累计生成</b>启用期间触发并生成弹窗的人数。</li>
        <li><b>累计自动弹出</b>在 App 或 H5 Lite 自动弹出过的人数，不含从通知点开。</li>
        <li><b>累计点按钮</b>点主按钮并成功打开的人数，含从通知点开后点的，不含点「稍后」，不代表已经联系上。</li>
      </ul>
    </div>
  );
}

function MatrixSkeletonCard({
  title,
  categoryLabel,
  categoryTone,
  icon,
  columns,
}: {
  title: string;
  categoryLabel: string;
  categoryTone: "pos" | "fund";
  icon: ReactNode;
  columns: number;
}) {
  const firstCol = columns === 8 ? "9.5%" : "22%";
  return (
    <Panel className="i9-card" aria-busy="true">
      <div className="i9-card-hd">
        <span className="i9-card-ic" data-tone={categoryTone}>{icon}</span>
        <h2 className="i9-card-title">{title}</h2>
        <span className="i9-pill" data-tone={categoryTone}>{categoryLabel}</span>
      </div>
      <div className="i9-sk-grid" style={{ gridTemplateColumns: `${firstCol} repeat(${columns}, minmax(0, 1fr))` }}>
        <div className="i9-sk-lab">
          {SKELETON_ROWS.map((row) => <span key={row}>{row}</span>)}
        </div>
        {Array.from({ length: columns }).map((_, colIdx) => (
          <div key={colIdx} className="i9-sk-col">
            <i className="i9-sk i9-sk-h" />
            {SKELETON_WIDTHS.map((w, rIdx) => (
              <i key={rIdx} className="i9-sk" style={{ width: w }} />
            ))}
          </div>
        ))}
      </div>
    </Panel>
  );
}

function TemplateMatrixPanel({
  id,
  title,
  tableLabel,
  cornerLabel,
  categoryLabel,
  categoryTone,
  subtitle,
  helpLead,
  icon,
  templates,
  pages,
  unavailablePageLabels,
  canWrite,
  listLocked,
  pendingByEvent,
  selectedEventKey,
  zoneLabel,
  onOpenTemplate,
  onToggleTemplate,
}: {
  id: string;
  title: string;
  tableLabel: string;
  cornerLabel: string;
  categoryLabel: string;
  categoryTone: "pos" | "fund";
  subtitle?: string;
  helpLead?: string;
  icon: ReactNode;
  templates: readonly NoticeTemplate[];
  pages: readonly { value: string; label: string }[];
  unavailablePageLabels?: Readonly<Record<string, string>>;
  canWrite: boolean;
  listLocked: (key: NoticeEventKey) => boolean;
  pendingByEvent: ReadonlyMap<NoticeEventKey, I9PendingRecord>;
  selectedEventKey: NoticeEventKey | null;
  zoneLabel: string;
  onOpenTemplate: (eventKey: NoticeEventKey) => void;
  onToggleTemplate: (eventKey: NoticeEventKey, nextEnabled: boolean) => void;
}) {
  const isRank = templates.length === 8;
  const enabledCount = templates.filter((t) => t.enabled).length;
  const firstColWidth = isRank ? "9.5%" : "22%";
  const dataColWidth = isRank ? "11.31%" : "39%";

  return (
    <Panel className="i9-card" aria-labelledby={id}>
      <div className="i9-card-hd">
        <span className="i9-card-ic" data-tone={categoryTone}>{icon}</span>
        <h2 id={id} className="i9-card-title">{title}</h2>
        <span className="i9-pill" data-tone={categoryTone}>{categoryLabel}</span>
        {subtitle && <span className="i9-card-sub">{subtitle}</span>}
        <Explain
          label={`${title}规则与人数说明`}
          content={<MatrixHelp lead={helpLead} />}
          side="bottom"
          align="start"
        />
        <span className="i9-card-right">
          已启用 <b>{enabledCount}</b> 套
        </span>
      </div>

      <PaginationExemption
        kind="fixed-matrix"
        label={title}
        reason="固定业务事件模板矩阵，按列展示全部事件，无分页。"
        maxRows={templates.length}
      />

      <div className="i9-matrix-wrap">
        <table className={`i9-lt${isRank ? "" : " i9-lt--pair"}`} aria-label={tableLabel}>
          <thead>
            <tr>
              <th scope="col" style={{ width: firstColWidth }}>
                <div className="i9-lt-corner">{cornerLabel}</div>
              </th>
              {templates.map((t) => {
                const meta = I9_EVENT_META[t.eventKey];
                const pending = pendingByEvent.get(t.eventKey);
                const empty = isI9TemplateContentEmpty(t.content);
                const isFactoryFunds = t.category === "FUNDS" && t.updatedBy === null && !t.enabled && t.generatedUsers === 0;
                const enabledDay = t.enabled ? formatI9MonthDay(t.enabledAt) : "";
                const selected = selectedEventKey === t.eventKey;

                let switchDisabledReason: string | undefined;
                if (listLocked(t.eventKey)) switchDisabledReason = "先刷新，加载到最新内容再操作";
                else if (pending) switchDisabledReason = "结果确认前不能操作";
                else if (!t.enabled && empty) switchDisabledReason = "先点「编辑」核对默认文案、补上兜底 IM 并保存，再启用";

                return (
                  <th
                    key={t.eventKey}
                    scope="col"
                    style={{ width: dataColWidth }}
                    data-on={t.enabled ? "" : undefined}
                    data-off={!t.enabled ? "" : undefined}
                    data-sel={selected ? "" : undefined}
                  >
                    <div className="i9-lt-h">
                      <span className="i9-lt-name" data-long={isRank ? undefined : ""}>
                        {meta.shortName}
                      </span>
                      {canWrite && (
                        <button
                          type="button"
                          className="i9-sw"
                          role="switch"
                          aria-checked={t.enabled}
                          aria-label={`${meta.fullName} 开关`}
                          aria-disabled={switchDisabledReason ? "true" : undefined}
                          title={switchDisabledReason}
                          onClick={() => {
                            if (switchDisabledReason) return;
                            onToggleTemplate(t.eventKey, !t.enabled);
                          }}
                        >
                          <i aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {t.enabled ? (
                      <div className="i9-lt-st" data-st="on">
                        <span className="i9-pill-dot" />
                        <span>已启用{enabledDay ? " ·" : ""}</span>
                        {enabledDay && <span>{enabledDay} 起</span>}
                      </div>
                    ) : empty ? (
                      <div className="i9-lt-st" data-st="empty"><span>已停用 ·</span><span>{canWrite ? "文案待确认" : "文字未填"}</span></div>
                    ) : isFactoryFunds ? (
                      <div className="i9-lt-st" data-st="off"><span>已停用 ·</span><span>默认文案</span></div>
                    ) : (
                      <div className="i9-lt-st" data-st="off">已停用</div>
                    )}

                    {pending && (
                      <div className="i9-lt-lock">
                        <Lock size={12} aria-hidden />
                        <span>{pending.status === "not_found" ? "暂未查到原操作" : "结果未确认"}</span>
                      </div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {/* 按钮去向 */}
            <tr>
              <th scope="row"><div>按钮去向</div></th>
              {templates.map((t) => {
                const selected = selectedEventKey === t.eventKey;
                const isFunds = t.category === "FUNDS";
                return (
                  <td
                    key={t.eventKey}
                    data-on={t.enabled ? "" : undefined}
                    data-off={!t.enabled ? "" : undefined}
                    data-sel={selected ? "" : undefined}
                  >
                    <div>
                      <div className="i9-cv">
                        {isFunds ? (
                          <b>
                            <span>站内专属客服</span>
                            <Lock size={12} aria-hidden />
                          </b>
                        ) : t.targetType === "IM" ? (
                          <>
                            <b>顾问 IM</b>
                            {t.imTool && t.imLink?.trim() ? (
                              <span title={`兜底 ${I9_IM_TOOL_META[t.imTool].label}`}>兜底 {I9_IM_TOOL_META[t.imTool].label}</span>
                            ) : (
                              <span data-tone="warn">兜底 IM 未填</span>
                            )}
                          </>
                        ) : t.targetType === "PAGE" ? (
                          (() => {
                            const p = pageLabelFor(t.pageRoute, pages, unavailablePageLabels);
                            return (
                              <>
                                <b>站内页面</b>
                                <span data-tone={p.missing ? "warn" : undefined} title={p.label}>{p.label}</span>
                              </>
                            );
                          })()
                        ) : (
                          <b>站内专属客服</b>
                        )}
                      </div>
                    </div>
                  </td>
                );
              })}
            </tr>

            {/* 有效天数 */}
            <tr>
              <th scope="row"><div>有效天数</div></th>
              {templates.map((t) => (
                <td
                  key={t.eventKey}
                  data-on={t.enabled ? "" : undefined}
                  data-off={!t.enabled ? "" : undefined}
                  data-sel={selectedEventKey === t.eventKey ? "" : undefined}
                >
                  <div><span className="i9-cfg">{t.validDays} 天</span></div>
                </td>
              ))}
            </tr>

            {/* 累计生成 */}
            <tr className="i9-lt-gap">
              <th scope="row"><div>累计生成</div></th>
              {templates.map((t) => (
                <td
                  key={t.eventKey}
                  data-on={t.enabled ? "" : undefined}
                  data-off={!t.enabled ? "" : undefined}
                  data-sel={selectedEventKey === t.eventKey ? "" : undefined}
                >
                  <div>
                    <span className="i9-cnum" data-z={t.generatedUsers === 0 ? "" : undefined}>
                      {fmtCount(t.generatedUsers)}<small>人</small>
                    </span>
                  </div>
                </td>
              ))}
            </tr>

            {/* 累计自动弹出 */}
            <tr>
              <th scope="row"><div>累计自动弹出</div></th>
              {templates.map((t) => (
                <td
                  key={t.eventKey}
                  data-on={t.enabled ? "" : undefined}
                  data-off={!t.enabled ? "" : undefined}
                  data-sel={selectedEventKey === t.eventKey ? "" : undefined}
                >
                  <div>
                    <span className="i9-cnum" data-z={t.shownUsers === 0 ? "" : undefined}>
                      {fmtCount(t.shownUsers)}<small>人</small>
                    </span>
                  </div>
                </td>
              ))}
            </tr>

            {/* 累计点按钮 */}
            <tr>
              <th scope="row"><div>累计点按钮</div></th>
              {templates.map((t) => (
                <td
                  key={t.eventKey}
                  data-on={t.enabled ? "" : undefined}
                  data-off={!t.enabled ? "" : undefined}
                  data-sel={selectedEventKey === t.eventKey ? "" : undefined}
                >
                  <div>
                    <span className="i9-cnum" data-k="act" data-z={t.actedUsers === 0 ? "" : undefined}>
                      {fmtCount(t.actedUsers)}<small>人</small>
                    </span>
                  </div>
                </td>
              ))}
            </tr>

            {/* 最近修改 */}
            <tr className="i9-lt-gap">
              <th scope="row">
                <div>
                  最近修改
                  <small>{zoneLabel}</small>
                </div>
              </th>
              {templates.map((t) => {
                const mod = formatI9Modifier(t);
                const modTime = formatI9ShortDateTime(t.updatedAt);
                return (
                  <td
                    key={t.eventKey}
                    data-on={t.enabled ? "" : undefined}
                    data-off={!t.enabled ? "" : undefined}
                    data-sel={selectedEventKey === t.eventKey ? "" : undefined}
                  >
                    <div>
                      <div className="i9-mod">
                        {mod ? (
                          <>
                            <span className="i9-mod-n">
                              <AdminIdentityCell
                                identity={mod.updatedByIdentity}
                                fallback={
                                  <>
                                    <span>{mod.primary}</span>
                                    {mod.account && <span className="i9-acct" title={mod.account}>{mod.account}</span>}
                                  </>
                                }
                              />
                            </span>
                            {modTime && <span className="i9-mod-t">{modTime}</span>}
                          </>
                        ) : (
                          <span className="i9-mod-n">—</span>
                        )}
                      </div>
                    </div>
                  </td>
                );
              })}
            </tr>

            {/* 操作行 */}
            <tr>
              <th scope="row"><div><span className="rd-sr-only">操作</span></div></th>
              {templates.map((t) => {
                const pending = pendingByEvent.get(t.eventKey);
                let editDisabledReason: string | undefined;
                if (canWrite) {
                  if (listLocked(t.eventKey)) editDisabledReason = "先刷新，加载到最新内容再操作";
                  else if (pending) editDisabledReason = "结果确认前不能编辑";
                }
                return (
                  <td
                    key={t.eventKey}
                    data-on={t.enabled ? "" : undefined}
                    data-off={!t.enabled ? "" : undefined}
                    data-sel={selectedEventKey === t.eventKey ? "" : undefined}
                  >
                    <div>
                      <Button
                        size="sm"
                        icon={canWrite ? <Pencil size={13} aria-hidden /> : <Eye size={13} aria-hidden />}
                        disabledReason={editDisabledReason}
                        onClick={() => onOpenTemplate(t.eventKey)}
                      >
                        {canWrite ? "编辑" : "查看"}
                      </Button>
                    </div>
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function I9View({
  overview,
  loading = false,
  refreshing = false,
  error = null,
  denied = false,
  loadedAtText = null,
  timeZoneLabel,
  staleReason = null,
  staleKeys = [],
  savedStale = null,
  canWrite,
  canViewServiceRoster = false,
  serviceRosterHref = "/service/scripts?tab=roster",
  onOpenServiceRoster,
  pendingRecords = [],
  unavailablePageLabels,
  editor = null,
  confirm = null,
  openBlocked = null,
  leaveGuard = null,
  conflict = null,
  previewTheme,
  extraOverlays,
  onRefresh,
  onRetry,
  onOpenTemplate,
  onToggleTemplate,
  onCloseEditor,
  onNavigateTemplate,
  onDraftChange,
  onFieldBlur,
  onPreviewLanguageChange,
  onRequestSave,
  onConfirmSubmit,
  onConfirmCancel,
  onCloseOpenBlocked,
  onEditFromBlocked,
  onConflictStay,
  onConflictRefresh,
  onConflictDefer,
  onConflictDiscard,
  onConflictApplyMerged,
  onQueryPending,
  onRetryPending,
  onReleasePending,
}: I9ViewProps) {
  const zoneLabel = timeZoneLabel ?? businessZone().label;
  const listLocked = (key: NoticeEventKey) => Boolean(refreshing || savedStale || staleReason || staleKeys.includes(key));

  const templateMap = useMemo(() => {
    const map = new Map<NoticeEventKey, NoticeTemplate>();
    if (overview) {
      for (const tpl of overview.templates) map.set(tpl.eventKey, tpl);
    }
    return map;
  }, [overview]);

  const rankTemplates = useMemo(
    () => RANK_KEYS.map((k) => templateMap.get(k)).filter((v): v is NoticeTemplate => Boolean(v)),
    [templateMap],
  );
  const milestoneTemplates = useMemo(
    () => MILESTONE_KEYS.map((k) => templateMap.get(k)).filter((v): v is NoticeTemplate => Boolean(v)),
    [templateMap],
  );
  const fundsTemplates = useMemo(
    () => FUNDS_KEYS.map((k) => templateMap.get(k)).filter((v): v is NoticeTemplate => Boolean(v)),
    [templateMap],
  );

  const pendingByEvent = useMemo(() => {
    const map = new Map<NoticeEventKey, I9PendingRecord>();
    for (const rec of pendingRecords) {
      if (!map.has(rec.eventKey)) map.set(rec.eventKey, rec);
    }
    return map;
  }, [pendingRecords]);

  // 上线第一天：全部未修改、全部停用、全部未生成过
  const isInitialFactoryState = useMemo(() => {
    if (!overview || overview.templates.length === 0) return false;
    return overview.templates.every((t) => !t.enabled && t.generatedUsers === 0 && t.updatedBy === null);
  }, [overview]);

  // 构造确认弹窗的内容
  const confirmDiffRows = useMemo(() => {
    if (!confirm || confirm.kind !== "save" || !confirm.nextDraft || !overview) return [];
    return buildSaveDiffRows(confirm.template, confirm.nextDraft, overview.pages, unavailablePageLabels);
  }, [confirm, overview, unavailablePageLabels]);

  // 构造三方冲突核对
  const conflictReviewData = useMemo(() => {
    if (!conflict || conflict.step !== "review" || !overview) return null;
    const computed = computeThreeWayConflict(
      conflict.baseline,
      conflict.latest,
      conflict.mine,
      overview.pages,
      unavailablePageLabels,
    );
    return {
      merged: computed.merged,
      rows: conflict.rows ?? computed.rows,
    };
  }, [conflict, overview, unavailablePageLabels]);

  const headerMeta: ReactNode = denied
    ? undefined
    : loading && !overview
      ? (
        <span className="i9-head-load">
          <span className="i9-spin" aria-hidden="true" />
          <span>正在加载…</span>
        </span>
      )
      : error && !overview
        ? `${loadedAtText ? `${loadedAtText} ` : ""}加载失败（${zoneLabel}）`
        : loadedAtText
          ? `${loadedAtText} 加载（${zoneLabel}）`
          : undefined;

  const headerActions: ReactNode = denied || (error && !overview)
    ? undefined
    : (
      <Button
        variant="ghost"
        icon={<RefreshCw size={14} aria-hidden />}
        disabled={loading || refreshing}
        onClick={onRefresh}
      >
        刷新
      </Button>
    );

  const headerReadOnly: ReactNode = !denied && overview && !canWrite
    ? (
      <span className="i9-ro-line">
        <Eye size={14} aria-hidden />
        <b>只读</b>
        <span>修改需要「重要消息弹窗-修改」权限</span>
      </span>
    )
    : undefined;

  const hasModalAboveEditor = Boolean(confirm || openBlocked || leaveGuard || conflict);

  return (
    <div className="i9-page">
      <PageHeader
        pageId="I9"
        title="重要消息弹窗"
        summary="12 套模板，符合条件时生成、用户下次可以展示时弹出。"
        meta={headerMeta}
        actions={headerActions}
        readOnly={headerReadOnly}
      />

      {denied ? (
        <Panel>
          <BlockState
            state="denied"
            title="没有这个页面的查看权限"
            detail={<>你的账号没有开通「重要消息弹窗」，要用这页请联系超级管理员。 <Link className="rd-link" href="/" prefetch={false}>返回有权限的页面</Link></>}
          />
        </Panel>
      ) : loading && !overview ? (
        <>
          <MatrixSkeletonCard
            title="等级晋升"
            categoryLabel="祝贺类"
            categoryTone="pos"
            icon={<Award size={16} aria-hidden />}
            columns={8}
          />
          <div className="i9-row2">
            <MatrixSkeletonCard
              title="首次购买 · 首次提现"
              categoryLabel="祝贺类"
              categoryTone="pos"
              icon={<Gift size={16} aria-hidden />}
              columns={2}
            />
            <MatrixSkeletonCard
              title="提现暂停 · 付款确认"
              categoryLabel="资金类"
              categoryTone="fund"
              icon={<Wallet size={16} aria-hidden />}
              columns={2}
            />
          </div>
        </>
      ) : error && !overview ? (
        <Panel>
          <BlockState
            state="error"
            title="重要消息弹窗加载失败"
            detail={error || "暂时无法加载 12 套模板，请稍后重试；一直失败请联系值班人员。"}
            onRetry={onRetry ?? onRefresh}
            retryLabel="重试"
          />
        </Panel>
      ) : overview ? (
        <>
          {/* 已保存但列表重读失败 */}
          {savedStale && (
            <Notice
              tone="progress"
              title={savedStale.originalOnly ? "原操作已保存" : `已保存「${I9_EVENT_META[savedStale.eventKey].fullName}」`}
              action={
                <Button size="sm" loading={refreshing} onClick={onRefresh}>
                  刷新
                </Button>
              }
            >
              {`最新列表暂时没加载到，下面还是 ${loadedAtText ?? "上次"} 的内容。开关和编辑先锁住，点「刷新」加载最新的。`}
            </Notice>
          )}

          {/* 普通刷新失败，保留上次快照 */}
          {!savedStale && staleReason && (
            <Notice
              tone="warn"
              title="刷新失败"
              action={
                <Button size="sm" loading={refreshing} onClick={onRefresh}>
                  刷新
                </Button>
              }
            >
              {staleReason === "refresh-failed"
                ? `下面是 ${loadedAtText ?? "上次"} 加载的内容，开关和编辑先锁住。点「刷新」再试一次。`
                : staleReason}
            </Notice>
          )}

          {/* 上线第一天：12 套全停用且未生成过 */}
          {!savedStale && !staleReason && isInitialFactoryState && (
            <div className="i9-quiet-notice" role="status">
              <Info size={14} aria-hidden />
              <span>12 套都已停用，还没有生成过弹窗。祝贺类点「编辑」会带出默认文案，补上兜底 IM 并保存后再启用；资金类两套核对后启用。</span>
            </div>
          )}

          {/* 未结清原操作找回区 */}
          {pendingRecords.length > 0 && (
            <Panel className="i9-rcv" aria-labelledby="i9-rcv-title">
              <div className="i9-card-hd">
                <span className="i9-card-ic" data-tone="warn"><History size={16} aria-hidden /></span>
                <h2 id="i9-rcv-title" className="i9-card-title">
                  有 {pendingRecords.length} 个操作结果还没确认
                </h2>
              </div>

              {pendingRecords.map((rec) => {
                const verb = rec.action === "enable" ? "启用" : rec.action === "disable" ? "停用" : "保存";
                const statusText =
                  rec.statusLabel
                  ?? (rec.status === "not_found"
                    ? "暂未查到原操作"
                    : rec.status === "expired"
                      ? "已超重试时限"
                      : rec.status === "checking"
                        ? "查询中…"
                        : "结果未确认");
                return (
                  <div key={rec.id} className="i9-rcv-row">
                    <div className="i9-rcv-main">
                      <b>{verb}「{I9_EVENT_META[rec.eventKey].fullName}」</b>
                      <span>
                        {rec.summary ? `${rec.summary} · ` : ""}
                        {rec.submittedAtText} 提交（{zoneLabel}）
                      </span>
                    </div>
                    <span className="i9-rcv-status">{statusText}</span>
                    <div className="i9-rcv-actions">
                      {rec.canRetry && onRetryPending ? (
                        <Button
                          size="sm"
                          variant="primary"
                          loading={rec.retrying}
                          onClick={() => onRetryPending(rec)}
                        >
                          按原操作重试
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          loading={rec.status === "checking"}
                          onClick={() => onQueryPending?.(rec)}
                        >
                          查询原操作
                        </Button>
                      )}
                      {rec.canRelease && onReleasePending && (
                        <Button size="sm" onClick={() => onReleasePending(rec)}>
                          核实后解除
                        </Button>
                      )}
                    </div>
                    <div className="i9-rcv-tech">
                      <Fold inset title="技术信息" summary="操作编号">
                        <Facts><Fact k="操作编号"><span data-mono>{rec.id}</span></Fact></Facts>
                      </Fold>
                    </div>
                  </div>
                );
              })}

              <p className="i9-rcv-note">
                确认前，这{pendingRecords.length === 1 ? "套" : ` ${pendingRecords.length} 套`}模板的开关和编辑先锁住；暂未查到原操作时，才能按原操作重试。
              </p>
            </Panel>
          )}

          {/* 卡片 1：等级晋升 V1–V8 */}
          <TemplateMatrixPanel
            id="i9-h-rank"
            title="等级晋升"
            tableLabel="等级晋升 V1 到 V8"
            cornerLabel="等级"
            categoryLabel="祝贺类"
            categoryTone="pos"
            subtitle="每级一套，首次升到这一级才会生成"
            helpLead="系统晋升和后台改等级都算；升级时已到过更高等级的不生成。"
            icon={<Award size={16} aria-hidden />}
            templates={rankTemplates}
            pages={overview.pages}
            unavailablePageLabels={unavailablePageLabels}
            canWrite={canWrite}
            listLocked={listLocked}
            pendingByEvent={pendingByEvent}
            selectedEventKey={editor?.eventKey ?? null}
            zoneLabel={zoneLabel}
            onOpenTemplate={onOpenTemplate}
            onToggleTemplate={onToggleTemplate}
          />

          {/* 卡片 2 & 3：首次里程碑 + 资金类 */}
          <div className="i9-row2">
            <TemplateMatrixPanel
              id="i9-h-milestone"
              title="首次购买 · 首次提现"
              tableLabel="首次购买和首次提现"
              cornerLabel="事件"
              categoryLabel="祝贺类"
              categoryTone="pos"
              icon={<Gift size={16} aria-hidden />}
              templates={milestoneTemplates}
              pages={overview.pages}
              unavailablePageLabels={unavailablePageLabels}
              canWrite={canWrite}
              listLocked={listLocked}
              pendingByEvent={pendingByEvent}
              selectedEventKey={editor?.eventKey ?? null}
              zoneLabel={zoneLabel}
              onOpenTemplate={onOpenTemplate}
              onToggleTemplate={onToggleTemplate}
            />

            <TemplateMatrixPanel
              id="i9-h-funds"
              title="提现暂停 · 付款确认"
              tableLabel="资金类模板"
              cornerLabel="事件"
              categoryLabel="资金类"
              categoryTone="fund"
              subtitle="按钮固定去站内专属客服"
              helpLead="每张提现单或付款单只生成一条。"
              icon={<Wallet size={16} aria-hidden />}
              templates={fundsTemplates}
              pages={overview.pages}
              unavailablePageLabels={unavailablePageLabels}
              canWrite={canWrite}
              listLocked={listLocked}
              pendingByEvent={pendingByEvent}
              selectedEventKey={editor?.eventKey ?? null}
              zoneLabel={zoneLabel}
              onOpenTemplate={onOpenTemplate}
              onToggleTemplate={onToggleTemplate}
            />
          </div>
        </>
      ) : null}

      {/* 编辑/查看抽屉 */}
      {editor && overview && (
        <I9Editor
          editor={editor}
          pages={overview.pages}
          requiredLanguages={overview.requiredLanguages}
          missingImCount={overview.missingImCount}
          canWrite={canWrite}
          canViewServiceRoster={canViewServiceRoster}
          serviceRosterHref={serviceRosterHref}
          onOpenServiceRoster={onOpenServiceRoster}
          timeZoneLabel={zoneLabel}
          keepOnControls={hasModalAboveEditor || (editor.edited ?? editor.dirty)}
          onClose={onCloseEditor}
          onNavigateTemplate={onNavigateTemplate}
          onDraftChange={onDraftChange}
          onFieldBlur={onFieldBlur}
          onPreviewLanguageChange={onPreviewLanguageChange}
          onRequestSave={onRequestSave}
          previewTheme={previewTheme}
        />
      )}

      {/* 启用 / 停用 / 保存 共用操作确认弹窗（理由规则由 OperationConfirmModal 从 A2 获取） */}
      {confirm && overview && (
        <OperationConfirmModal
          className="i9-confirm"
          action={
            confirm.kind === "enable"
              ? `启用「${I9_EVENT_META[confirm.eventKey].fullName}」`
              : confirm.kind === "disable"
                ? `停用「${I9_EVENT_META[confirm.eventKey].fullName}」`
                : `保存「${I9_EVENT_META[confirm.eventKey].fullName}」`
          }
          detail=""
          briefKind="content"
          icon={confirm.kind === "save" ? "sliders" : confirm.kind === "disable" ? "alert" : "shield"}
          wide={confirm.kind === "save"}
          confirmTone={confirm.kind === "disable" ? "danger" : "primary"}
          confirmLabel={
            confirm.kind === "enable"
              ? "确认启用"
              : confirm.kind === "disable"
                ? "确认停用"
                : "确认保存"
          }
          effect={
            confirm.kind === "disable" ? (
              <>
                <StatusTag tone="progress" filled>立即生效</StatusTag>
                <IrreversibleTag />
              </>
            ) : (
              <StatusTag tone="progress" filled>立即生效</StatusTag>
            )
          }
          statedBrief={
            confirm.kind === "enable"
              ? {
                  impact: enableImpactCopy(confirm.eventKey),
                  check: "核对模板文字、按钮去向和有效天数后填写操作理由。",
                }
              : confirm.kind === "disable"
                ? {
                    impact: "停用后，这套模板下还没处理的弹窗全部作废，重新启用也不会恢复。",
                    check: "确认不再继续向用户生成此类弹窗后填写操作理由。",
                  }
                : {
                    impact: confirm.template.enabled
                      ? "保存后，文字和去向在用户下次打开时更新，已在屏上的弹窗不变；有效天数只影响以后生成的弹窗。"
                      : "保存后仍是停用的，要到列表里启用。",
                    check: "核对上面变动前后的各项内容后填写操作理由。",
                  }
          }
          facts={
            confirm.kind === "save" ? (
              <DiffList
                named
                rows={confirmDiffRows}
                restTitle="其余内容"
              />
            ) : confirm.kind === "enable" ? (
              <Facts>
                <Fact k="模板">
                  {I9_EVENT_META[confirm.eventKey].fullName} · {confirm.template.category === "FUNDS" ? "资金类" : "祝贺类"}
                </Fact>
                <Fact k="文字">{summarizeLanguages(confirm.template)}</Fact>
                <Fact k="按钮去向">
                  {formatTargetSummary(confirm.template, confirm.template.category, overview.pages, unavailablePageLabels)}
                </Fact>
                <Fact k="有效天数">{confirm.template.validDays} 天</Fact>
              </Facts>
            ) : (
              <Facts>
                <Fact k="模板">
                  {I9_EVENT_META[confirm.eventKey].fullName} · {confirm.template.category === "FUNDS" ? "资金类" : "祝贺类"}
                </Fact>
                <Fact k="停用后">不再生成新弹窗；累计人数照旧保留</Fact>
              </Facts>
            )
          }
          reasonPlaceholder={
            confirm.kind === "enable"
              ? "例如：默认文案已核对，三端都已上线"
              : confirm.kind === "disable"
                ? "例如：资金类先停，等客服排班调整后再开"
                : "例如：按运营要求调整按钮文字，补兜底 IM 链接"
          }
          initialReason={confirm.initialReason}
          blockedReason={confirm.blockedReason ?? undefined}
          validateReason={(reason) => {
            if (confirm.reasonError && reason.trim() === (confirm.rejectedReason ?? confirm.initialReason ?? "")) {
              return confirm.reasonError;
            }
            if (confirm.validateReason) return confirm.validateReason(reason);
            if (reason.trim().length > 200) return "操作理由不能超过 200 个字符。";
          }}
          inputScope={confirm.scopeKey ?? `${confirm.kind}:${confirm.eventKey}:${confirm.template.version}`}
          onConfirm={(reason) => onConfirmSubmit?.(reason)}
          onClose={() => onConfirmCancel?.()}
        />
      )}

      {/* 启用校验被挡弹窗 */}
      {openBlocked && (
        <Modal
          title={`启用「${I9_EVENT_META[openBlocked.eventKey].fullName}」`}
          icon={AlertTriangle}
          onClose={() => onCloseOpenBlocked?.()}
          footer={
            <>
              <Button onClick={() => onCloseOpenBlocked?.()}>取消</Button>
              <Button variant="primary" icon={<Pencil size={14} aria-hidden />} onClick={() => onEditFromBlocked?.(openBlocked.eventKey)}>
                去编辑
              </Button>
            </>
          }
        >
          <Notice tone="warn" title="不能启用">
            {openBlocked.summary}
          </Notice>
          <p>{openBlocked.detail ?? "启用按已保存的整套内容检查。先编辑补齐并保存，再回来启用。"}</p>
        </Modal>
      )}

      {/* 有未保存的修改（离开 / 刷新） */}
      {leaveGuard && (
        <LeaveDialog
          intent={leaveGuard.intent === "refresh" ? "refresh" : "leave"}
          description={leaveGuard.intent === "refresh" ? "刷新后这次的修改不会保留。" : "离开后这次的修改不会保留。"}
          saveName={editor?.baseline.enabled ? "保存并立即生效" : "保存修改后继续"}
          saveBlocked={leaveGuard.saveBlocked}
          onSave={leaveGuard.onSaveAndContinue ? () => leaveGuard.onSaveAndContinue?.() : undefined}
          guard={{
            asking: true,
            stay: leaveGuard.onStay,
            discard: leaveGuard.onDiscard,
            startSave: () => () => {},
          }}
        />
      )}

      {/* 版本冲突第 1 步：提示刚被别人改过 */}
      {conflict && conflict.step === "notice" && (
        <Modal
          title="刚被别人改过"
          icon={History}
          busy={conflict.refreshing}
          onClose={() => onConflictStay?.()}
          footer={
            <>
              <Button disabled={conflict.refreshing} onClick={() => onConflictStay?.()}>
                先留在这里
              </Button>
              <Button variant="primary" icon={<RefreshCw size={14} aria-hidden />} loading={conflict.refreshing} onClick={() => onConflictRefresh?.()}>
                刷新
              </Button>
            </>
          }
        >
          {editor?.eventKey === conflict.eventKey ? (
            <>
              <p>「{I9_EVENT_META[conflict.eventKey].fullName}」在你打开后被别人保存过，这次没有保存，你的修改都还在。</p>
              <ul className="i9-conflict-list">
                <li><b>刷新：</b>加载最新内容并列出差别。你改过的项保留，没改过的换成最新的；操作理由要重新填。</li>
                <li><b>先留在这里：</b>回到抽屉看自己填的内容，刷新前不能保存。</li>
              </ul>
            </>
          ) : (
            <p>「{I9_EVENT_META[conflict.eventKey].fullName}」在你打开后被别人保存过，这次的开关没有改。刷新后看最新内容，再决定要不要操作。</p>
          )}
          {conflict.refreshError && <Notice tone="warn">{conflict.refreshError}</Notice>}
        </Modal>
      )}

      {/* 版本冲突第 2 步：刷新后三方核对差别 */}
      {conflict && conflict.step === "review" && conflictReviewData && (() => {
        const latestMod = formatI9Modifier(conflict.latest);
        const authorShort = latestMod ? adminIdentityToastText(latestMod.updatedByIdentity, latestMod.primary) : "别人";
        const savedClock = conflict.savedAtText ?? formatClockOnly(conflict.latest.updatedAt);
        return (
          <Modal
            wide
            title="刚被别人改过"
            icon={History}
            sub={
              <span className="i9-dr-sub">
                <span>
                  {latestMod ? (
                    <AdminIdentityInline
                      identity={latestMod.updatedByIdentity}
                      fallback={
                        <>
                          {latestMod.primary}
                          {latestMod.account && <span className="i9-acct" style={{ marginLeft: 6 }}>{latestMod.account}</span>}
                        </>
                      }
                    />
                  ) : (
                    "其他管理员"
                  )}
                  {savedClock ? ` ${savedClock} 保存（${zoneLabel}）` : ""}
                </span>
              </span>
            }
            onClose={() => onConflictDefer?.()}
            footer={
              <>
                <Button onClick={() => onConflictDefer?.()}>稍后</Button>
                <Button onClick={() => onConflictDiscard?.()}>放弃这次修改</Button>
                <Button
                  variant="primary"
                  onClick={() => onConflictApplyMerged?.(conflictReviewData.merged, conflict.latest)}
                >
                  用这些内容继续编辑
                </Button>
              </>
            }
          >
            <p>你改过的项保留，没改过的已换成最新的。核对后继续编辑，保存时重新填操作理由。</p>
            <table className="i9-cmp2" aria-label="冲突差别核对">
              <thead>
                <tr>
                  <th scope="col" style={{ width: "22%" }}>项目</th>
                  <th scope="col">现在（{authorShort}改后）</th>
                  <th scope="col">你填的</th>
                </tr>
              </thead>
              <tbody>
                {conflictReviewData.rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.label}</th>
                    <td data-use={row.winner === "latest" ? "" : undefined}>
                      {row.latestText}
                      {row.winner === "latest" && <span className="i9-cmp2-use">{row.winnerHint}</span>}
                      {row.winner === "mine" && row.loserHint && <span className="i9-cmp2-weak">{row.loserHint}</span>}
                    </td>
                    <td data-use={row.winner === "mine" ? "" : undefined}>
                      {row.mineText}
                      {row.winner === "mine" && <span className="i9-cmp2-use">{row.winnerHint}</span>}
                      {row.winner === "latest" && row.loserHint && <span className="i9-cmp2-weak">{row.loserHint}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Modal>
        );
      })()}

      {extraOverlays}
    </div>
  );
}

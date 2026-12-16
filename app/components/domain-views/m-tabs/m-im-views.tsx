"use client";

/**
 * M5 客服接待名册、客服接待设置弹窗与 M1 客服工作台本人栏的 IM 工具和链接纯展示组件。
 * 只负责界面与本地展示态，不发请求、不改数据；读写与权限收紧由调用方接入。
 */
import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Copy, Eraser, Loader2, Lock, Undo2 } from "lucide-react";
import { Button, Explain, Input, Notice, Segments, StatusTag } from "@/app/components/rd";

export type MSupportImTool = "TELEGRAM" | "WHATSAPP" | "OTHER";

export const IM_TOOL_ITEMS: readonly { value: MSupportImTool; label: string }[] = [
  { value: "TELEGRAM", label: "Telegram" },
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "OTHER", label: "其他" },
];

export const IM_EXPLAIN_TEXT = "重要消息弹窗的按钮去「顾问 IM」时，打开这位客服的链接；未填就用模板的兜底 IM。";
export const IM_SELF_READONLY_REASON = "不能改自己的 IM 工具和链接，请另一位超级管理员改。";
export const IM_OTHER_READONLY_REASON = "你不能修改这位客服的 IM 工具和链接，请联系超级管理员核对。";
export const IM_CLEAR_NOTICE_TEXT = "保存后清除 IM 工具和链接。之后这类弹窗的按钮改用模板的兜底 IM。";
export const IM_CONFLICT_NOTICE_TEXT = "这项刚被别人改过。「现在」是最新的值，你填的还在；核对后重新填写操作理由再保存。";

export function imToolLabel(tool: MSupportImTool): string {
  if (tool === "TELEGRAM") return "Telegram";
  if (tool === "WHATSAPP") return "WhatsApp";
  return "其他";
}

/** 名册「IM 链接」列第二行短链：去协议后最多展示 21 个 Unicode 码点，超出加省略号。 */
export function formatShortImLink(link: string): string {
  const stripped = link.replace(/^https?:\/\//i, "");
  const chars = Array.from(stripped);
  return chars.length > 21 ? `${chars.slice(0, 21).join("")}…` : stripped;
}

export function imLinkPlaceholder(tool: MSupportImTool | null): string {
  if (tool === "TELEGRAM") return "例如：https://t.me/uvel_support";
  if (tool === "WHATSAPP") return "例如：https://wa.me/84901234567";
  if (tool === "OTHER") return "例如：https://zalo.me/84901234567";
  return "先选 IM 工具";
}

export function imLinkHelp(tool: MSupportImTool | null): string | undefined {
  if (tool === "TELEGRAM") return "以 https://t.me/ 开头，后面不能为空，例如用户名，或 + 加国际格式号码。最多 500 个字符。";
  if (tool === "WHATSAPP") return "以 https://wa.me/ 开头，后面不能为空，例如不带 + 的国际格式号码。最多 500 个字符。";
  if (tool === "OTHER") return "以 https:// 开头的完整链接，Zalo、LINE 用这一项。最多 500 个字符。";
  return undefined;
}

export type MImValidationResult = {
  valid: boolean;
  /** 链接格式或长度问题，贴在链接框下面。 */
  fieldError?: string;
  /** 选了工具未填链接等成对问题，贴在整组下面。 */
  groupError?: string;
  /** 弹窗底栏禁用原因短句。 */
  footerReason?: string;
};

function parseStrictHttpsUri(raw: string): URL | null {
  // 禁止空白、反斜杠、控制字符与非法百分号转义（避免浏览器 URL 自动修补后放行）
  if (!raw || /[\s\\\u0000-\u001f\u007f]/.test(raw)) return null;
  if (!/^https:\/\//i.test(raw)) return null;
  if (/%(?![0-9a-fA-F]{2})/.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port) {
      const portNum = Number(parsed.port);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function hasNonEmptyPresetPath(parsed: URL): boolean {
  try {
    const decoded = decodeURIComponent(parsed.pathname);
    return decoded.replace(/\//g, "").trim().length > 0;
  } catch {
    return false;
  }
}

/** 前端纯展示校验：与后端 SupportAgentIm 口径对齐，接线时可共用或替换。 */
export function validateImDraft(tool: MSupportImTool | null, link: string, hasSaved: boolean): MImValidationResult {
  if (!tool && link === "") return { valid: true };
  if (tool && link.trim() === "") {
    return {
      valid: false,
      groupError: `选了 ${imToolLabel(tool)} 就要填 IM 链接；不设置就点「${hasSaved ? "清除" : "清空"}」。`,
      footerReason: "IM 工具和链接要一起填",
    };
  }
  if (!tool && link.trim() !== "") {
    return {
      valid: false,
      groupError: "填了 IM 链接就要选 IM 工具。",
      footerReason: "IM 工具和链接要一起填",
    };
  }
  if (Array.from(link).length > 500) {
    return {
      valid: false,
      fieldError: "超过 500 个字符，请缩短。",
      footerReason: "IM 链接格式不对",
    };
  }
  const parsed = parseStrictHttpsUri(link);
  if (tool === "TELEGRAM") {
    if (!parsed || parsed.hostname.toLowerCase() !== "t.me" || !hasNonEmptyPresetPath(parsed)) {
      return {
        valid: false,
        fieldError: "要以 https://t.me/ 开头，后面不能为空。",
        footerReason: "IM 链接格式不对",
      };
    }
    return { valid: true };
  }
  if (tool === "WHATSAPP") {
    if (!parsed || parsed.hostname.toLowerCase() !== "wa.me" || !hasNonEmptyPresetPath(parsed)) {
      return {
        valid: false,
        fieldError: "要以 https://wa.me/ 开头，后面不能为空。",
        footerReason: "IM 链接格式不对",
      };
    }
    return { valid: true };
  }
  if (!parsed) {
    return {
      valid: false,
      fieldError: "要以 https:// 开头的完整链接。",
      footerReason: "IM 链接格式不对",
    };
  }
  return { valid: true };
}

/* ── 1. M5 名册「IM 链接」单元格 ─────────────────────────────────────── */

export type RosterImCellProps = {
  tool?: MSupportImTool | null;
  link?: string | null;
};

/** 名册表 IM 链接格：只写纯文字工具名与去协议短链，不画图标、不放复制或打开按钮。 */
export function RosterImCell({ tool, link }: RosterImCellProps) {
  if (!tool || !link) {
    return <span className="m5-im-none" aria-label="IM 链接未填">未填</span>;
  }
  const toolName = imToolLabel(tool);
  const shortLink = formatShortImLink(link);
  return (
    <div className="m5-im-cell" title={`${toolName} · ${link}`} aria-label={`IM 工具 ${toolName}，IM 链接 ${link}`}>
      <span className="m5-im-tool">{toolName}</span>
      <span className="m5-im-link">{shortLink}</span>
    </div>
  );
}

/* ── 2. M5 档案弹窗「IM 工具和链接」区 ─────────────────────────────────── */

export type AgentProfileImSectionProps = {
  /** 已保存（或提交前）的 IM 工具。 */
  savedTool: MSupportImTool | null;
  /** 已保存（或提交前）的 IM 链接。 */
  savedLink: string | null;
  /** 当前草稿（或待核原请求）选中的 IM 工具。 */
  draftTool: MSupportImTool | null;
  /** 当前草稿（或待核原请求）输入的 IM 链接。 */
  draftLink: string;
  /** 是否处于「保存后清除」草稿或「结果未知清除」态。 */
  clearPending: boolean;
  /** 是否只读（本人或接口返回 imEditable=false）；只读时不画灰表单。 */
  readOnly?: boolean;
  /** 只读原因文案：默认按 isSelf 区分。 */
  readOnlyReason?: string;
  /** 是否在编辑操作者本人（决定默认只读说明文案）。 */
  isSelf?: boolean;
  /** 是否因结果未知锁定为原请求展示。 */
  locked?: boolean;
  /** 保存中或其它整体禁用态。 */
  disabled?: boolean;
  /** 版本冲突且该项确被他人改过时为 true，展示橙黄提醒条。 */
  conflict?: boolean;
  /** 链接格式或超长错误（橙黄，显示在链接输入框下方）。 */
  fieldError?: string;
  /** 两项缺一等整组错误（橙黄，显示在整组下方）。 */
  groupError?: string;
  /** 选择 IM 工具回调。 */
  onToolChange?: (tool: MSupportImTool) => void;
  /** 输入 IM 链接回调。 */
  onLinkChange?: (link: string) => void;
  /** 链接框失焦回调（用于控制首次失焦后显示校验错误）。 */
  onLinkBlur?: () => void;
  /** 未保存过时的「清空」回调。 */
  onResetDraft?: () => void;
  /** 已保存过时的「清除」回调。 */
  onClear?: () => void;
  /** 「撤销清除」回调。 */
  onUndoClear?: () => void;
};

export function AgentProfileImSection({
  savedTool,
  savedLink,
  draftTool,
  draftLink,
  clearPending,
  readOnly = false,
  readOnlyReason,
  isSelf = false,
  locked = false,
  disabled = false,
  conflict = false,
  fieldError,
  groupError,
  onToolChange,
  onLinkChange,
  onLinkBlur,
  onResetDraft,
  onClear,
  onUndoClear,
}: AgentProfileImSectionProps) {
  const sectionId = useId();
  const hasSaved = Boolean(savedTool && savedLink);
  const hasDraftInput = draftTool !== null || draftLink !== "";
  const effectiveReadOnlyReason = readOnlyReason ?? (isSelf ? IM_SELF_READONLY_REASON : IM_OTHER_READONLY_REASON);
  const helpText = imLinkHelp(draftTool);
  const hasError = Boolean(fieldError || groupError);
  const linkErrorId = fieldError ? `${sectionId}-field-err` : undefined;
  const groupErrorId = groupError ? `${sectionId}-group-err` : undefined;
  const helpId = !hasError && helpText ? `${sectionId}-help` : undefined;
  const describedBy = [linkErrorId, groupErrorId, helpId].filter(Boolean).join(" ") || undefined;

  return (
    <section className="m5-im-section" aria-label="IM 工具和链接">
      <div className="m5-im-head">
        <span className="m5-im-title">IM 工具和链接</span>
        <Explain label="IM 工具和链接的说明" content={IM_EXPLAIN_TEXT} side="top" align="start" />
        {!readOnly && (
          <span className="m5-im-was">
            {locked ? "提交前" : "现在"}{" "}
            {hasSaved && savedTool ? (
              <>
                <b>{imToolLabel(savedTool)}</b>{" "}
                <span className="m5-im-was-link">{savedLink}</span>
              </>
            ) : (
              <b>未填</b>
            )}
          </span>
        )}
        {!readOnly && !locked && (
          <span className="m5-im-act">
            {clearPending ? (
              <Button size="sm" icon={<Undo2 size={14} aria-hidden />} disabled={disabled} onClick={onUndoClear}>
                撤销清除
              </Button>
            ) : hasSaved ? (
              <Button size="sm" variant="ghost" icon={<Eraser size={14} aria-hidden />} disabled={disabled} onClick={onClear}>
                清除
              </Button>
            ) : hasDraftInput ? (
              <Button size="sm" variant="ghost" icon={<Eraser size={14} aria-hidden />} disabled={disabled} onClick={onResetDraft}>
                清空
              </Button>
            ) : null}
          </span>
        )}
      </div>

      {readOnly ? (
        <div className="m5-im-ro">
          {hasSaved && savedTool ? (
            <>
              <div className="m5-im-ro-row">
                <span>IM 工具</span>
                <b>{imToolLabel(savedTool)}</b>
              </div>
              <div className="m5-im-ro-row">
                <span>IM 链接</span>
                <span className="m5-im-ro-link">{savedLink}</span>
              </div>
            </>
          ) : (
            <div className="m5-im-ro-row">
              <span>IM 工具和链接</span>
              <b>未填</b>
            </div>
          )}
          <div className="m5-im-ro-why">
            <Lock size={14} aria-hidden />
            <span>{effectiveReadOnlyReason}</span>
          </div>
        </div>
      ) : locked ? (
        clearPending ? (
          <div className="m5-im-lock-row">
            <span className="m5-im-sublabel">本次提交：</span>
            <b>清除 IM 工具和链接</b>
          </div>
        ) : (
          <>
            <div className="m5-im-ctl is-locked">
              <span className="m5-im-sublabel">本次提交</span>
              <span className="m5-im-segs">
                <Segments
                  label="IM 工具"
                  value={draftTool ?? ""}
                  onChange={() => {}}
                  items={IM_TOOL_ITEMS.map((item) => ({ ...item, disabled: true }))}
                />
              </span>
              <span className="m5-im-frozen" role="textbox" aria-readonly="true" aria-multiline="true" aria-label="IM 链接">
                {draftLink}
              </span>
            </div>
            {helpText && <div className="m5-im-help">{helpText}</div>}
          </>
        )
      ) : clearPending ? (
        <div className="m5-im-inote" role="status">
          <AlertCircle size={15} aria-hidden />
          <span>{IM_CLEAR_NOTICE_TEXT}</span>
        </div>
      ) : (
        <>
          {conflict && (
            <div className="m5-im-inote" role="status">
              <AlertCircle size={15} aria-hidden />
              <span>{IM_CONFLICT_NOTICE_TEXT}</span>
            </div>
          )}
          <div className="m5-im-ctl">
            <span className="m5-im-segs">
              <Segments
                label="IM 工具"
                value={draftTool ?? ""}
                describedBy={groupErrorId}
                onChange={(next) => {
                  if (next === "TELEGRAM" || next === "WHATSAPP" || next === "OTHER") {
                    onToolChange?.(next);
                  }
                }}
                items={IM_TOOL_ITEMS.map((item) => ({ ...item, disabled }))}
              />
            </span>
            <div className="m5-im-link-col">
              <Input
                type="url"
                className={hasError ? "m5-im-input is-warn" : "m5-im-input"}
                aria-label="IM 链接"
                aria-invalid={hasError ? true : undefined}
                aria-describedby={describedBy}
                placeholder={imLinkPlaceholder(draftTool)}
                value={draftTool ? draftLink : ""}
                disabled={disabled || !draftTool}
                onChange={(event) => onLinkChange?.(event.target.value)}
                onBlur={onLinkBlur}
              />
              {fieldError && (
                <div id={linkErrorId} className="m5-im-err" role="alert">
                  <AlertCircle size={14} aria-hidden />
                  <span>{fieldError}</span>
                </div>
              )}
            </div>
          </div>
          {groupError && (
            <div id={groupErrorId} className="m5-im-err" role="alert">
              <AlertCircle size={14} aria-hidden />
              <span>{groupError}</span>
            </div>
          )}
          {!hasError && helpText && (
            <div id={helpId} className="m5-im-help">{helpText}</div>
          )}
        </>
      )}
    </section>
  );
}

/* ── 3. M1 客服工作台本人栏「我的 IM 工具和链接」条 ────────────────────── */

export type SelfImState =
  | { status: "loading" }
  | { status: "error"; message: string; retrying?: boolean }
  | { status: "empty" }
  | { status: "ready"; tool: MSupportImTool; link: string };

export type SelfImBarProps = {
  state: SelfImState;
  /** agent = 普通专属客服；supervisor = 兼任客服的客服主管 */
  role?: "agent" | "supervisor";
  /** 点击「复制链接」时触发，由外层负责剪贴板与提示条反馈。 */
  onCopy?: (link: string) => void;
  /** 点击「重试」时触发（仅加载失败态）。 */
  onRetry?: () => void;
  /** 仅开发预览强制展开长链全文气泡，正式页面不传。 */
  previewFullTipOpen?: boolean;
};

export function SelfImBar({ state, role = "agent", onCopy, onRetry, previewFullTipOpen = false }: SelfImBarProps) {
  const urlRef = useRef<HTMLSpanElement>(null);
  const [truncated, setTruncated] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  const isSupervisor = role === "supervisor";
  const readyLink = state.status === "ready" ? state.link : "";

  useEffect(() => {
    const el = urlRef.current;
    if (state.status !== "ready" || !el) {
      setTruncated(false);
      return;
    }
    const measure = () => {
      setTruncated(el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [state.status, readyLink]);

  if (state.status === "loading") {
    return (
      <div className="m1-im" role="status" aria-label="我的 IM 工具和链接">
        <div className="m1-im-line">
          <Loader2 size={14} className="rd-spin m1-im-spin" aria-hidden />
          <p className="m1-im-say">正在加载 IM 工具和链接…</p>
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="m1-im-error" aria-label="我的 IM 工具和链接">
        <Notice
          tone="danger"
          variant="bordered"
          title="IM 工具和链接加载失败"
          action={
            <Button size="sm" loading={state.retrying} loadingText="重试中…" onClick={onRetry}>
              重试
            </Button>
          }
        >
          <p>{state.message}</p>
        </Notice>
      </div>
    );
  }

  if (state.status === "empty") {
    return (
      <div className="m1-im" role="group" aria-label="我的 IM 工具和链接">
        <div className="m1-im-line">
          <StatusTag tone="warn" icon={AlertCircle}>未填</StatusTag>
          <p className="m1-im-say">
            {isSupervisor
              ? "客户点重要消息弹窗的按钮时，打不开你的 IM。请找超级管理员在「服务规则与话术 › 客服接待」填写。"
              : "客户点重要消息弹窗的按钮时，打不开你的 IM。请找负责你所在组的客服主管或超级管理员在「服务规则与话术 › 客服接待」填写。"}
          </p>
        </div>
      </div>
    );
  }

  const showFullTip = previewFullTipOpen || (truncated && tipOpen);
  return (
    <div className="m1-im m1-im-ok" role="group" aria-label="我的 IM 工具和链接">
      <div className="m1-im-field">
        <span className="m1-im-k">IM 工具</span>
        <span className="m1-im-tool">{imToolLabel(state.tool)}</span>
      </div>
      <div className="m1-im-field">
        <span className="m1-im-k">IM 链接</span>
        <div
          className="m1-im-val"
          onMouseEnter={() => { if (truncated) setTipOpen(true); }}
          onMouseLeave={() => setTipOpen(false)}
        >
          <span
            ref={urlRef}
            className={showFullTip ? "m1-im-url is-hovered" : "m1-im-url"}
            title={state.link}
            tabIndex={truncated || previewFullTipOpen ? 0 : undefined}
            onFocus={() => { if (truncated) setTipOpen(true); }}
            onBlur={() => setTipOpen(false)}
          >
            {state.link}
          </span>
          {showFullTip && (
            <span className="m1-im-tip" role="tooltip">
              {state.link}
            </span>
          )}
          <Button
            size="sm"
            icon={<Copy size={13} aria-hidden />}
            aria-label="复制 IM 链接"
            onClick={() => onCopy?.(state.link)}
          >
            复制链接
          </Button>
        </div>
      </div>
      <span className="m1-im-note">
        {isSupervisor
          ? "只能查看，有误请找超级管理员修改"
          : "只能查看，有误请找负责你所在组的客服主管或超级管理员修改"}
      </span>
    </div>
  );
}

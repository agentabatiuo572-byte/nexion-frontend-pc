"use client";

/**
 * PageGuide「这页怎么用」（CP-89，TX-37）。PageHeader 按 pageId 自动放入口，内容写在
 * lib/admin/page-guides/，没有内容的页不显示入口。
 *
 * 第一次来时入口的书本图标上有一个进行中蓝的小圆点，悬停和聚焦时提示「第一次来，可以先看这里」，读屏从 aria-describedby 读到；
 * 不抢焦点、不自动打开、不盖住内容。打开一次抽屉后按账号和页面记住，不再出现；读不到记忆时当已看过，不反复打扰。
 * 提示气泡受控：圆点不在时不打开（Radix 打开时会把气泡的 id 拼进 aria-describedby，气泡不渲染就成了空引用）；
 * 气泡开着时读屏读气泡，关着时读 hidden 的那句，不读两遍，也不在按钮后面按顺序再读一遍。
 *
 * 层级照 Ant Design Typography：三个分区（这页管什么、最常做的三件事、用到的术语）是 16/600 的 h3，
 * 每件事的小标题是 14/500 的 h4，步骤是正文。技术信息收在折叠里，是第三层。
 */
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import { ArrowDown, BookOpen } from "lucide-react";
import { getPageGuide, type PageGuideBlock, type PageGuideContent, type PageGuideLongSection, type PageGuideWidth } from "@/lib/admin/page-guides";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { Fold } from "./fold";
import { Drawer } from "./overlay";
import { KeepText } from "./keep-text";

function seenKey(adminId: number | undefined, pageId: string) {
  return `nexion-admin-page-guide-seen-v1:${adminId ?? "anonymous"}:${pageId}`;
}

function renderLongBlock(block: PageGuideBlock, keep: readonly string[], key: number) {
  if (block.kind === "paragraph") {
    return <p key={key}><KeepText text={block.text} phrases={keep} /></p>;
  }
  if (block.kind === "list") {
    const ListTag = block.ordered ? "ol" : "ul";
    return (
      <ListTag key={key}>
        {block.items.map((item, idx) => (
          <li key={idx}>
            {typeof item === "string"
              ? <KeepText text={item} phrases={keep} />
              : <><b>{item.lead}</b>：<KeepText text={item.text} phrases={keep} /></>}
          </li>
        ))}
      </ListTag>
    );
  }
  if (block.kind === "flow") {
    return (
      <ol key={key} className="rd-guide-flow" aria-label={block.ariaLabel}>
        {block.steps.map((step, idx) => (
          <li key={idx} className="rd-guide-fitem">
            {idx > 0 && <div className="rd-guide-farrow" aria-hidden="true"><ArrowDown size={14} /></div>}
            <div className="rd-guide-fstep">
              <span className="rd-guide-fno" aria-hidden="true">{idx + 1}</span>
              <span className="rd-guide-ftx">
                <b>{step.title}</b>
                {step.detail && <span><KeepText text={step.detail} phrases={keep} /></span>}
              </span>
            </div>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <div key={key} className="rd-guide-table-wrap">
      <table className="rd-guide-table">
        <thead>
          <tr>
            {block.columns.map((col, idx) => (
              <th key={idx} scope="col" style={col.width ? { width: col.width } : undefined}>{col.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rIdx) => (
            <tr key={rIdx}>
              {row.map((cell, cIdx) => {
                const text = typeof cell === "string" ? cell : cell.text;
                const tone = typeof cell === "string" ? undefined : cell.tone;
                if (cIdx === 0) return <th key={cIdx} scope="row">{text}</th>;
                return <td key={cIdx} data-tone={tone}>{text}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LongGuideSections({ sections, keep }: { sections: readonly PageGuideLongSection[]; keep: readonly string[] }) {
  return (
    <div className="rd-guide-long">
      {sections.map((section, idx) => (
        <section key={idx}>
          <h3>{section.title}</h3>
          {section.blocks.map((block, bIdx) => renderLongBlock(block, keep, bIdx))}
        </section>
      ))}
    </div>
  );
}

export function PageGuide({
  pageId,
  guideId = pageId,
  extra,
  content,
  open: controlledOpen,
  onOpenChange,
  title,
  subtitle,
  width,
  body,
}: {
  pageId: string;
  guideId?: string;
  extra?: ReactNode;
  content?: PageGuideContent;
  /** 可选受控开关：供空态「先看运营指南」与页头共用同一个抽屉开关。 */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 可选抽屉标题；不传取 content.title 或默认「这页怎么用」。 */
  title?: ReactNode;
  /** 可选抽屉副标题；不传取 content.subtitle。 */
  subtitle?: ReactNode;
  /** 可选抽屉宽度："default"（540）或 "long" / 640（640，DP-34 长文破例）。 */
  width?: PageGuideWidth | 640;
  /** 可选整段替换长文内容（可放流程图和表格）；传了就整段替换标准三段正文。 */
  body?: ReactNode;
}) {
  const guide = content ?? getPageGuide(guideId);
  const adminId = useAdminAuth((state) => state.session?.adminId);
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = useCallback((next: boolean) => {
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  }, [isControlled, onOpenChange]);
  const [hint, setHint] = useState(false);
  const [tip, setTip] = useState(false);
  const hintId = useId();
  useEffect(() => {
    try {
      setHint(window.localStorage.getItem(seenKey(adminId, pageId)) === null);
    } catch {
      setHint(false);
    }
  }, [adminId, pageId]);
  const dismissHint = useCallback(() => {
    setHint(false);
    try {
      window.localStorage.setItem(seenKey(adminId, pageId), "1");
    } catch {
      // 存不下时下次再提示一次。
    }
  }, [adminId, pageId]);
  // 无论从页头入口还是空态「先看运营指南」打开，看过一次就收起首次提示点。
  useEffect(() => {
    if (open) dismissHint();
  }, [open, dismissHint]);
  const standardGuide = guide && guide.mode !== "replace" ? guide : null;
  const hasReplacement = body !== undefined || guide?.mode === "replace";
  if (!guide && body === undefined) return null;
  // 一句一行：技术信息是查证时才看的，不能是一整段（DT-08、VS-51）。
  const more = guide?.more?.split(/(?<=[。；])/).map((line) => line.trim()).filter(Boolean);
  const drawerTitle = title ?? guide?.title ?? "这页怎么用";
  const drawerSub = subtitle ?? guide?.subtitle;
  const resolvedWidth = width ?? guide?.width ?? "default";
  const isLongWidth = resolvedWidth === "long" || resolvedWidth === 640;
  const keep = guide?.keep ?? [];
  const replaceNode = body !== undefined
    ? body
    : guide?.mode === "replace"
      ? (guide.body ?? (guide.sections ? <LongGuideSections sections={guide.sections} keep={keep} /> : null))
      : null;
  return (
    <>
      <Tooltip.Provider delayDuration={100}>
        <Tooltip.Root open={hint && tip} onOpenChange={setTip}>
          <Tooltip.Trigger asChild>
            <button type="button" className="rd-guide-entry" aria-describedby={hint && !tip ? hintId : undefined} onClick={() => { dismissHint(); setOpen(true); }}>
              <BookOpen size={14} aria-hidden /> 这页怎么用
              {hint && <span className="rd-guide-dot" aria-hidden />}
            </button>
          </Tooltip.Trigger>
          {hint && <Tooltip.Portal><Tooltip.Content className="rd-tip" sideOffset={6} collisionPadding={12} aria-hidden>第一次来，可以先看这里</Tooltip.Content></Tooltip.Portal>}
        </Tooltip.Root>
      </Tooltip.Provider>
      {hint && <span id={hintId} hidden>第一次来，可以先看这里</span>}
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={drawerTitle}
        sub={drawerSub}
        icon={BookOpen}
        size={isLongWidth ? "long" : undefined}
        data-guide-long={hasReplacement || isLongWidth ? "" : undefined}
      >
        {hasReplacement ? (
          <>
            {replaceNode}
            {extra}
            {more && <Fold key={guideId} inset title="技术信息" summary={`${more.length} 条`}><ul className="rd-guide-more">{more.map((line) => <li key={line}><KeepText text={line} phrases={keep} /></li>)}</ul></Fold>}
          </>
        ) : standardGuide && (
          <>
            <section className="rd-guide-section">
              <h3>这页管什么</h3>
              <p>{standardGuide.purpose}</p>
            </section>
            <section className="rd-guide-section">
              <h3>最常做的三件事</h3>
              <ol>{standardGuide.tasks.map((task) => <li key={task.title}><h4>{task.title}</h4><ol>{task.steps.map((step) => <li key={step}><KeepText text={step} phrases={keep} /></li>)}</ol></li>)}</ol>
            </section>
            {standardGuide.terms.length > 0 && (
              <section className="rd-guide-section">
                <h3>用到的术语</h3>
                <dl>{standardGuide.terms.map((term) => <div key={term.name}><dt>{term.name}：</dt><dd><KeepText text={term.text} phrases={keep} /></dd></div>)}</dl>
              </section>
            )}
            {extra}
            {more && <Fold key={guideId} inset title="技术信息" summary={`${more.length} 条`}><ul className="rd-guide-more">{more.map((line) => <li key={line}><KeepText text={line} phrases={keep} /></li>)}</ul></Fold>}
          </>
        )}
      </Drawer>
    </>
  );
}

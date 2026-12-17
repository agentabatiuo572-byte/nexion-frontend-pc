"use client";

/**
 * 层级照 Ant Design Typography：三个分区（这页管什么、最常做的三件事、用到的术语）是 16/600 的 h3，
 * 每件事的小标题是 14/500 的 h4，步骤是正文。技术信息收在折叠里，是第三层。
 */
import { ArrowDown, BookOpen } from "lucide-react";
import type { PageGuideContent, PageGuideExtra } from "@/lib/admin/page-guides";
import type { PageGuideBlock, PageGuideLongSection } from "@/lib/admin/page-guides/content";
import * as guides from "@/lib/admin/page-guides/content";
import { Fold } from "./fold";
import { Drawer } from "./overlay";
import { KeepText } from "./keep-text";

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

export default function GuideDrawer({ guideId, content, extra: supplement, open, onClose }: {
  guideId: string;
  content?: PageGuideContent;
  extra?: PageGuideExtra;
  open: boolean;
  onClose: () => void;
}) {
  const guide = typeof content === "function" ? content(guides) : content ?? guides.getPageGuide(guideId);
  const extra = typeof supplement === "function" ? supplement(guides) : supplement;
  const standardGuide = guide && guide.mode !== "replace" ? guide : null;
  const hasReplacement = guide?.mode === "replace";
  if (!guide) return null;
  // 一句一行：技术信息是查证时才看的，不能是一整段（DT-08、VS-51）。
  const more = guide?.more?.split(/(?<=[。；])/).map((line) => line.trim()).filter(Boolean);
  const drawerTitle = guide.title ?? "这页怎么用";
  const drawerSub = guide.subtitle;
  const resolvedWidth = guide.width ?? "default";
  const isLongWidth = resolvedWidth === "long";
  const keep = guide?.keep ?? [];
  return (
      <Drawer
        open={open}
        onClose={onClose}
        title={drawerTitle}
        sub={drawerSub}
        icon={BookOpen}
        size={isLongWidth ? "long" : undefined}
        data-guide-long={hasReplacement || isLongWidth ? "" : undefined}
      >
        {hasReplacement ? (
          <>
            <LongGuideSections sections={guide.sections} keep={keep} />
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
  );
}

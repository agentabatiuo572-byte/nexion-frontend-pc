"use client";

/**
 * PageHeader 页头（CP-22，PG-13）。全站只有这一种。
 *
 * <PageHeader pageId="D3" title="资金储备与应付款" summary="看平台的钱够不够付，要不要补储备。"
 *   actions={<Button variant="primary">登记储备注入</Button>}
 *   meta="09:21 读取 · 打开时读取" readOnly="当前账号只能查看这页" back={<Link …>返回用户列表</Link>} />
 *
 * - h1，全页只有一个。域名只留在面包屑，这里不放域名和编号。
 * - summary 一句话，不超过 30 字，长说明进 lib/admin/page-guides（DP-17）。
 * - actions 放右侧：次按钮在前，主按钮最后，主按钮最多一个；危险操作不紧挨主按钮（PG-15）。
 * - meta 是数据时间和刷新方式，全页读同一份数据时才放这里（PG-16）。readOnly 写法见 OP-125。
 * - back 只在带来源进入时传（PG-17）。
 * - guideId 可按当前权限指定「这页怎么用」的内容，默认读 pageId。
 * - guideExtra 是「这页怎么用」里随数据变的内容，比如接口返回的检查项，写在技术信息前面。
 * - 左边放标题行和一句说明；右边是 meta（数据时间、刷新）和 actions 同一行，readOnly 在它下面（PG-13）。
 *   默认右列和标题/姓名行垂直居中（详情、配置样板），放不下时整列折到下一行，仍贴右。
 *   列表、日报这类「标题 + 说明」页传 align="summary"：有说明行时右列底对齐到说明行（列表、日报样板），带 readOnly 时提示落在按钮下一行、按钮不挪行。
 * - 详情页（PG-50，PRD §5A 方案一）传 status、level、facts：标题行是名字、状态标签、等级弱字和「这页怎么用」；
 *   facts 另起一行，标签在上、值在下，按项数等分占满一行，项多时列数跟着项数走（后加的事实自然排进去）。
 */
import type { ReactNode } from "react";
import type { PageGuideContent, PageGuideWidth } from "@/lib/admin/page-guides";
import { useConsoleMenuTitle } from "@/app/components/shell/console-menu";
import { PageGuide } from "./page-guide";

export function PageHeader({ title, summary, pageId, useMenuName = true, guideId = pageId, actions, meta, readOnly, back, guideExtra, guideContent, guideOpen, onGuideOpenChange, guideTitle, guideSubtitle, guideWidth, guideBody, status, level, facts, align }: {
  title: ReactNode;
  summary?: ReactNode;
  pageId?: string;
  useMenuName?: boolean;
  guideId?: string;
  actions?: ReactNode;
  meta?: ReactNode;
  readOnly?: ReactNode;
  back?: ReactNode;
  guideExtra?: ReactNode;
  guideContent?: PageGuideContent;
  /** 可选受控指南开关，让页头入口与空态「先看运营指南」共用同一个开关。 */
  guideOpen?: boolean;
  onGuideOpenChange?: (open: boolean) => void;
  /** 可选指南抽屉标题、副标题、宽度和整段替换正文（DP-34 破例页，如 H6）。 */
  guideTitle?: ReactNode;
  guideSubtitle?: ReactNode;
  guideWidth?: PageGuideWidth | 640;
  guideBody?: ReactNode;
  /** 详情页：标题后的状态标签。 */
  status?: ReactNode;
  /** 详情页：状态后的等级，弱字。 */
  level?: ReactNode;
  /** 详情页的身份事实。传了就用详情排法。 */
  facts?: readonly { label: ReactNode; value: ReactNode }[];
  /** 列表、日报页：右列底对齐到说明行。 */
  align?: "summary";
}) {
  const detail = facts !== undefined;
  const menuTitle = useConsoleMenuTitle(useMenuName && !detail && typeof title === "string" ? pageId : undefined);
  return (
    <header className="rd-head" data-layout={detail ? "detail" : undefined} data-align={align}>
      {back && <div className="rd-head-back">{back}</div>}
      <div className="rd-head-main">
        <div className="rd-head-titles">
          <div className="rd-head-row">
            <h1 className="rd-head-title">{menuTitle ?? title}</h1>
            {status}
            {level && <span className="rd-head-level">{level}</span>}
            {pageId && (
              <PageGuide
                pageId={pageId}
                guideId={guideId}
                extra={guideExtra}
                content={guideContent}
                open={guideOpen}
                onOpenChange={onGuideOpenChange}
                title={guideTitle}
                subtitle={guideSubtitle}
                width={guideWidth}
                body={guideBody}
              />
            )}
          </div>
          {summary && <p className="rd-head-summary">{summary}</p>}
        </div>
        {(actions || meta || readOnly) && (
          <div className="rd-head-side">
            {(meta || actions) && <div className="rd-head-actions">{meta && <span className="rd-head-time">{meta}</span>}{actions}</div>}
            {readOnly && <span className="rd-head-readonly">{readOnly}</span>}
          </div>
        )}
      </div>
      {detail && facts.length > 0 && (
        <dl className="rd-head-facts">
          {facts.map((fact, index) => <div key={index}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}
        </dl>
      )}
    </header>
  );
}

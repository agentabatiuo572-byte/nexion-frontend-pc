"use client";

/**
 * 筛选条（CP-61、CP-86）。从左到右固定：范围控件 → 搜索框 → 其他筛选 → 更多筛选 → 查询 → 清除筛选 → 排序（ST-15）。
 *
 * <FilterBar
 *   scope={<Segments … />}                        范围控件，选中立即查询，不等「查询」
 *   onSubmit={query} querying={loading}           Enter 等于查询；查询中只禁「查询」，条件照常能改
 *   action={<Button …>刷新指标</Button>}           换掉「查询」的位置，报表页的重读用这个，Enter 仍走 onSubmit
 *   onClear={clearAll} canClear={hasFilters}      没有条件时禁用
 *   more={<>…更多筛选里的字段…</>} moreCount={2}    数量只算已应用的条件
 *   onClearMore={clearMore}                       局部清除，只有 D2 这类页面传
 *   sort={<Select … />}
 *   result="共 128 条"                             「条件未应用」写在「查询」旁（ST-18）；后面跟的「 · 已应用：…」和其余结果写在第二行
 *   end="涉及 15 个账户"                           贴在第一行最右端的结果数；不传时样子不变
 *   applied={[{ key: "min", label: "金额 ≥ 1000", onRemove: … }]}
 *   notice="最低风险分须为 0–100 的整数。这次没有查询。"   条件不合法时写在这里，更多筛选收着也看得到（ST-19）
 * >
 *   <FilterField grow><Input aria-label="搜索提现" placeholder="输入提现单号、用户编号或昵称" … /></FilterField>
 * </FilterBar>
 *
 * 成对的上下限放一个字段，不拆成两格（折行时一对不会被拆到两行）：
 *   <FilterField label="USDT 余额"><span className="rd-filter-range"><Input aria-label="USDT 余额下限" placeholder="下限" … /><span aria-hidden>–</span><Input aria-label="USDT 余额上限" placeholder="上限" … /></span></FilterField>
 *   日期一对放不进一列，传 wide 占两列。
 *
 * - 默认露 3 个：范围控件、搜索框、普通筛选都算，按钮和排序不算（DP-14）。
 * - 查询区在加载、空、失败时都不消失，失败只换表格内容。
 * - 更多筛选收起时内容留在页面上，已填的值不丢；条件条在收起时也看得到。
 * - 网址读写由页面做（ST-23），组件不碰。
 */
import { forwardRef, useId, useState, type FormEvent, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { Filter, X } from "lucide-react";
import { Button } from "./button";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} {...rest} className={className ? `rd-input ${className}` : "rd-input"} />;
});

/** count 是写在框角的字数，比如「12/200」：字数只写这一处，不再在字段下面重复（VS-105）。 */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { count?: ReactNode }>(function Textarea({ className, count, ...rest }, ref) {
  const area = <textarea ref={ref} {...rest} className={className ? `rd-input rd-textarea ${className}` : "rd-input rd-textarea"} />;
  return count === undefined ? area : <div className="rd-reason-box">{area}<span className="rd-reason-count">{count}</span></div>;
});

/** wide：在「更多筛选」里占两列，放日期这类一对放不进一列的范围（下限、上限包 <span className="rd-filter-range">）。 */
export function FilterField({ label, grow, wide, children }: { label?: ReactNode; grow?: boolean; wide?: boolean; children: ReactNode }) {
  return (
    <div data-cp="filter" className={grow ? "rd-filter-grow" : undefined} data-wide={wide ? "" : undefined}>
      {label ? <label className="rd-field">{label}{children}</label> : children}
    </div>
  );
}

const UNAPPLIED = "条件未应用";

export function FilterBar({ scope, children, more, moreCount = 0, onClearMore, onSubmit, querying = false, onClear, canClear = false, clearLabel = "清除筛选", clearDisabledReason, action, sort, result, end, applied, notice }: {
  scope?: ReactNode;
  children?: ReactNode;
  more?: ReactNode;
  moreCount?: number;
  onClearMore?: () => void;
  onSubmit?: () => void;
  querying?: boolean;
  onClear?: () => void;
  canClear?: boolean;
  clearLabel?: string;
  /** 没有筛选条件时的禁用原因（如「没有筛选条件」）：传了后「清除」按钮保持可聚焦，悬停与键盘都能读到原因（OP-126）。不传时沿用原生 disabled。 */
  clearDisabledReason?: ReactNode;
  /** 换掉「查询」这个位置的按钮。报表页的重读不读草稿，放在这里；Enter 仍走 onSubmit。 */
  action?: ReactNode;
  sort?: ReactNode;
  result?: ReactNode;
  /** 第一行最右端的结果数，比如「涉及 15 个账户」：和筛选在同一行，不另起一行。 */
  end?: ReactNode;
  applied?: readonly { key: string; label: ReactNode; onRemove: () => void }[];
  notice?: ReactNode;
}) {
  const moreId = useId();
  // 草稿和已应用的条件不一致时，「条件未应用」紧跟在「查询」后面（ST-18）；条件有误时仍和原因排在一行。
  // 调用方写成「条件未应用 · 已应用：…」的，「查询」旁只放「条件未应用」，已应用的条件长短不定，放第二行，不挤按钮行。
  const unappliedText = !notice && typeof result === "string" && result.startsWith(UNAPPLIED) ? result : undefined;
  const unapplied = unappliedText !== undefined;
  const appliedNote = unappliedText?.slice(UNAPPLIED.length).replace(/^\s*·\s*/, "") ?? "";
  const rowResult = result && !notice && !unapplied ? result : appliedNote || undefined;
  const [moreOpen, setMoreOpen] = useState(false);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!querying) onSubmit?.();
  };
  return (
    <form className="rd-filter" onSubmit={submit} role="search">
      <div className="rd-filter-row">
        {scope}
        {children}
        {more && (
          <Button icon={<Filter size={14} aria-hidden />} aria-expanded={moreOpen} aria-controls={moreId} onClick={() => setMoreOpen((open) => !open)}>
            {moreCount > 0 ? `更多筛选 · ${moreCount}` : "更多筛选"}
          </Button>
        )}
        {action ?? (onSubmit && <Button type="submit" disabled={querying}>查询</Button>)}
        {unapplied && <span className="rd-filter-unapplied" role="status">{UNAPPLIED}</span>}
        {onClear && (
          <Button
            variant="ghost"
            disabled={!canClear && !clearDisabledReason}
            disabledReason={!canClear ? clearDisabledReason : undefined}
            stableReason={Boolean(clearDisabledReason)}
            onClick={onClear}
          >
            {clearLabel}
          </Button>
        )}
        {sort && <span className="rd-filter-sort">{sort}</span>}
        {end && <span className="rd-filter-count" role="status">{end}</span>}
      </div>
      {more && (
        <div id={moreId} className="rd-filter-more" hidden={!moreOpen}>
          {more}
          {onClearMore && <div className="rd-filter-more-clear"><Button variant="ghost" onClick={onClearMore}>清除更多筛选</Button></div>}
        </div>
      )}
      {(Boolean(applied?.length) || rowResult) && (
        <div className="rd-filter-row">
          {Boolean(applied?.length) && (
            <div className="rd-filter-chips">
              {applied?.map((item) => (
                <span key={item.key} className="rd-chip">
                  {item.label}
                  <button type="button" className="rd-chip-x" aria-label={`移除条件 ${typeof item.label === "string" ? item.label : item.key}`} onClick={item.onRemove}><X size={12} aria-hidden /></button>
                </span>
              ))}
            </div>
          )}
          {rowResult && <span className="rd-filter-result" role="status">{rowResult}</span>}
        </div>
      )}
      {/* 条件有误时「条件未应用」和原因排在一行，不各占一行。 */}
      {notice && (
        <div className="rd-filter-row">
          <p className="rd-filter-notice" role="alert">{notice}</p>
          {result && <span className="rd-filter-result" role="status">{result}</span>}
        </div>
      )}
    </form>
  );
}

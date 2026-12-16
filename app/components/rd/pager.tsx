"use client";

/**
 * Pager 分页（CP-36，ST-13、ST-14）。放在表格下面，有数据才渲染：total 为 0 时自己不渲染（加载中也不，没有数据就没有页可翻）；读取失败时页面不要渲染它。
 *
 * <Pager label="提现单" sizeLabel="提现队列" total={rows.total} page={page} pageSize={pageSize} sizes={[10, 20, 50]}
 *   loading={loading} onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} note="已收起 …" />
 *
 * - 文字「第 {page} / {totalPages} 页 · 共 {total} 条」，单页也显示，按钮禁用。
 * - 按钮文字固定「上一页」「下一页」，读屏名带列表名。加载中翻页和「每页条数」都禁用，分页条本身不消失。
 * - 「共 N 条」按千分位写（TX-22）。
 * - sizes 只有一档时不渲染「每页条数」下拉：列表都给条数下拉，档位按接口上限（ST-14）。
 * - 「每页条数」只有原生 disabled：加载中它被禁用时焦点会掉到页面上，读完把焦点还给它（BUG-746 同一类）。
 * - 加载中和到首页、末页时用 aria-disabled，不用原生 disabled：键盘在「下一页」上按回车后焦点留在这个按钮上，读完也在（ST-56，BUG-746）。
 * - 改每页条数回第 1 页、页码写网址都由页面做（ST-23）。
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { fmtNum } from "@/lib/format";
import { Button } from "./button";
import { Select } from "./select";

function validateJump(draft: string, pages: number): { target: number | null; error: string | null } {
  const raw = draft.trim();
  if (!raw) return { target: null, error: null };
  if (!/^\d+$/.test(raw)) {
    return { target: null, error: `请输入 1–${fmtNum(pages)} 之间的整数页码` };
  }
  const target = Number(raw);
  if (!Number.isSafeInteger(target) || target < 1 || target > pages) {
    return { target: null, error: `页码超出范围，请输入 1–${fmtNum(pages)} 之间的整数` };
  }
  return { target, error: null };
}

export function Pager({
  label,
  sizeLabel,
  total,
  page,
  pageSize,
  sizes,
  loading = false,
  loadingLabel,
  canNext,
  note,
  unit = "条",
  showRange = false,
  rangeLabel,
  jump = false,
  hideTotal = false,
  onPage,
  onPageSize,
}: {
  label: string;
  sizeLabel?: string;
  total: number;
  page: number;
  pageSize: number;
  sizes: readonly number[];
  loading?: boolean;
  /** 可选：读取中附加在原页码范围后的提示（如「正在读取第 3 / 18 页…」），不传时只显示原页码文字。 */
  loadingLabel?: ReactNode;
  /** 可选：服务端部分可读时由调用方显式控制下一页是否可用，不传时按 page < pages 判断。 */
  canNext?: boolean;
  note?: ReactNode;
  /** 可选计数单位，默认「条」（如「批」「张」）。影响「共 N {unit}」和「{size} {unit}/页」。 */
  unit?: string;
  /** 是否附加当前页起止范围（如「第 1–100 张」）；不传时不显示。 */
  showRange?: boolean;
  /** 可选自定义起止范围显示（如「序号 1–10」）；传入时自动附加在规范分页文字后。 */
  rangeLabel?: ReactNode | ((range: { from: number; to: number; total: number; unit: string }) => ReactNode);
  /** 可选有界跳页（输入页码，校验 1..totalPages，越界明确提示，不静默取整）。 */
  jump?: boolean;
  /** 页面别处已显示总数时不再写「共 N」（DP-61 同屏每个数只出现一次）。 */
  hideTotal?: boolean;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}) {
  const sizeBox = useRef<HTMLSpanElement>(null);
  /** 焦点在「每页条数」上时开始读取：读完把焦点还回去。只在焦点因为禁用掉到页面上时才还，人自己移走的不管。 */
  const sizeFocused = useRef(false);
  const loadingNow = useRef(loading);
  loadingNow.current = loading;
  const [jumpDraft, setJumpDraft] = useState("");
  const [jumpTouched, setJumpTouched] = useState(false);
  const [jumpAttempted, setJumpAttempted] = useState(false);
  const jumpId = useId();
  const jumpErrorId = useId();
  const jumpStatusId = useId();
  const safeSize = Math.max(1, pageSize);
  const pages = Math.max(1, Math.ceil(total / safeSize));

  useEffect(() => {
    if (loading || !sizeFocused.current) return;
    const active = document.activeElement;
    if (!active || active === document.body) sizeBox.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    // 这次读完焦点在哪就记哪：焦点已经去了别处时清掉标记，下次读取结束不会把焦点抢回来。
    sizeFocused.current = !!sizeBox.current?.contains(document.activeElement);
  }, [loading]);

  useEffect(() => {
    setJumpDraft("");
    setJumpTouched(false);
    setJumpAttempted(false);
  }, [page, pages]);

  if (total <= 0) return null;

  const from = Math.min(total, (Math.max(1, page) - 1) * safeSize + 1);
  const to = Math.min(total, Math.max(1, page) * safeSize);
  const extraRange = rangeLabel !== undefined
    ? (typeof rangeLabel === "function" ? rangeLabel({ from, to, total, unit }) : rangeLabel)
    : showRange
      ? `第 ${fmtNum(from)}–${fmtNum(to)} ${unit}`
      : null;

  const jumpLocked = loading || pages <= 1;
  const jumpLockReason = loading ? "正在加载，暂不能跳转" : pages <= 1 ? "当前只有 1 页" : null;
  const trimmedJump = jumpDraft.trim();
  const hasJumpDraft = trimmedJump.length > 0;
  const jumpValidation = validateJump(jumpDraft, pages);
  const jumpInvalid = hasJumpDraft && jumpValidation.error !== null;
  const emptyJumpError = `请输入 1–${fmtNum(pages)} 之间的整数页码`;
  const shownJumpError = jumpLocked
    ? null
    : jumpInvalid && (jumpTouched || jumpAttempted)
      ? jumpValidation.error
      : !hasJumpDraft && jumpAttempted
        ? emptyJumpError
        : null;
  const jumpButtonReason = jumpLockReason
    ?? (jumpInvalid ? jumpValidation.error : !hasJumpDraft ? "请先输入页码" : undefined);

  const submitJump = () => {
    if (jumpLocked) return;
    if (!hasJumpDraft || jumpValidation.error !== null || jumpValidation.target === null) {
      setJumpAttempted(true);
      return;
    }
    setJumpDraft("");
    setJumpTouched(false);
    setJumpAttempted(false);
    if (jumpValidation.target !== page) onPage(jumpValidation.target);
  };

  const handleBlockedJump = () => {
    if (jumpLocked) return;
    setJumpAttempted(true);
  };
  const nextDisabled = loading || page >= pages || canNext === false;

  return (
    <div className="rd-pager" data-list-pager="" data-list-label={label}>
      <span className="rd-pager-range">
        第 {page} / {pages} 页{!hideTotal && <> · 共 {fmtNum(total)} {unit}</>}
        {extraRange !== null && extraRange !== undefined && extraRange !== false && (
          <span className="rd-pager-items"> · {extraRange}</span>
        )}
        {loading && loadingLabel && (
          <span className="rd-pager-loading"> · {loadingLabel}</span>
        )}
      </span>
      {note && <span className="rd-pager-note">{note}</span>}
      <div className="rd-pager-tools">
        {sizes.length > 1 && <span ref={sizeBox} className="rd-pager-size" onFocus={() => { sizeFocused.current = true; }} onBlur={() => { if (!loadingNow.current) sizeFocused.current = false; }}>
          <Select aria-label={`${sizeLabel ?? label}每页${unit}数`} value={String(pageSize)} disabled={loading} onChange={(value) => onPageSize(Number(value))}
            options={sizes.map((size) => ({ value: String(size), label: `${size} ${unit}/页` }))} />
        </span>}
        <Button size="sm" aria-label={`${label} 上一页`} stableReason disabledReason={loading ? loadingLabel ?? "正在加载" : page <= 1 ? "已经是第一页" : undefined} onClick={() => onPage(page - 1)}>上一页</Button>
        <Button size="sm" aria-label={`${label} 下一页`} stableReason disabledReason={nextDisabled ? loading ? loadingLabel ?? "正在加载" : page >= pages ? "已经是最后一页" : "后面几页暂时读不到" : undefined} onClick={() => onPage(page + 1)}>下一页</Button>
        {jump && (
          <span className="rd-pager-jump">
            <label htmlFor={jumpId} className="rd-pager-jump-label">跳至</label>
            <input
              id={jumpId}
              type="text"
              inputMode="numeric"
              className="rd-input rd-pager-jump-input"
              aria-label={`${label} 跳转页码，范围 1 到 ${pages}`}
              aria-invalid={shownJumpError ? true : undefined}
              aria-disabled={jumpLocked || undefined}
              aria-describedby={shownJumpError ? jumpErrorId : jumpLockReason ? jumpStatusId : undefined}
              readOnly={jumpLocked}
              value={jumpDraft}
              onChange={(event) => {
                if (jumpLocked) return;
                const next = event.target.value;
                setJumpDraft(next);
              }}
              onBlur={() => {
                if (!jumpLocked && jumpDraft.trim().length > 0) setJumpTouched(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  submitJump();
                }
              }}
            />
            {jumpLockReason && <span id={jumpStatusId} hidden>{jumpLockReason}</span>}
            <span className="rd-pager-jump-unit" aria-hidden>页</span>
            <Button
              size="sm"
              stableReason
              aria-label={`${label} 跳转`}
              disabledReason={jumpButtonReason}
              onBlockedClick={handleBlockedJump}
              onClick={submitJump}
            >
              跳转
            </Button>
          </span>
        )}
      </div>
      {jump && shownJumpError && (
        <span id={jumpErrorId} className="rd-pager-jump-error" role="alert">{shownJumpError}</span>
      )}
    </div>
  );
}

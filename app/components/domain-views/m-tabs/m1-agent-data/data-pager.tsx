"use client";

import { Button, Pager, Select } from "@/app/components/rd";
import { fmtNum } from "@/lib/format";
import type { M1DataPagerState } from "./types";

const VERSION_UNKNOWN_NOTE = "这份数据还在变，暂时不能翻页；请刷新后重试。";

export function M1DataPager({
  label,
  pager,
}: {
  label: string;
  pager: M1DataPagerState;
}) {
  const versionState = pager.versionState ?? "READY";

  if (pager.total !== null && versionState === "READY") {
    if (pager.total <= 0) return null;
    return (
      <div className="m1d-pager-wrap">
        <Pager
          label={label}
          total={pager.total}
          page={pager.page}
          pageSize={pager.pageSize}
          sizes={pager.sizes}
          loading={pager.loading}
          canNext={pager.canNext}
          onPage={pager.onPage}
          onPageSize={pager.onPageSize}
        />
      </div>
    );
  }

  if (pager.currentPageCount <= 0 && (pager.observedCount ?? 0) <= 0 && (pager.total ?? 0) <= 0) {
    return null;
  }

  const lockedByVersion = versionState === "UNKNOWN";
  const safeSize = Math.max(1, pager.pageSize);
  const pages = pager.total !== null ? Math.max(1, Math.ceil(pager.total / safeSize)) : null;

  const rangeText =
    pager.total !== null && pages !== null
      ? `第 ${pager.page} / ${pages} 页 · 共 ${fmtNum(pager.total)} 条`
      : pager.observedCount !== null && pager.observedCount !== undefined
        ? `第 ${pager.page} 页 · 已数到 ${fmtNum(pager.observedCount)} 条 · 共 — 条`
        : `已列出 ${fmtNum(pager.currentPageCount)} 条 · 共 — 条`;

  const prevReason = lockedByVersion
    ? VERSION_UNKNOWN_NOTE
    : pager.loading
      ? "正在加载"
      : pager.page <= 1
        ? "已经是第一页"
        : undefined;

  const nextReason = lockedByVersion
    ? VERSION_UNKNOWN_NOTE
    : pager.loading
      ? "正在加载"
      : pager.canNext === true
        ? undefined
        : "后面几页暂时读不到";

  return (
    <div className="m1d-pager-wrap">
      <div className="rd-pager" data-list-pager="" data-list-label={label}>
        <span className="rd-pager-range">{rangeText}</span>
        {lockedByVersion && (
          <span className="m1d-pager-note" role="status">
            {VERSION_UNKNOWN_NOTE}
          </span>
        )}
        <div className="rd-pager-tools">
          {pager.sizes.length > 1 && (
            <span className="rd-pager-size">
              <Select
                aria-label={`${label}每页条数`}
                value={String(pager.pageSize)}
                disabled={Boolean(pager.loading) || lockedByVersion}
                onChange={(v) => pager.onPageSize(Number(v))}
                options={pager.sizes.map((size) => ({ value: String(size), label: `${size} 条/页` }))}
              />
            </span>
          )}
          <Button
            size="sm"
            aria-label={`${label} 上一页`}
            stableReason
            disabledReason={prevReason}
            onClick={() => pager.onPage(pager.page - 1)}
          >
            上一页
          </Button>
          <Button
            size="sm"
            aria-label={`${label} 下一页`}
            stableReason
            disabledReason={nextReason}
            onClick={() => pager.onPage(pager.page + 1)}
          >
            下一页
          </Button>
        </div>
      </div>
    </div>
  );
}

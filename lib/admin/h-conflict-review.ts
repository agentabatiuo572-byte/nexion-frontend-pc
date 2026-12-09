import type { ReactNode } from "react";

export type HConflictField = {
  path: string; opened: unknown; latest: unknown; mine: unknown;
  changedByOther: boolean; changedByMe: boolean;
};

/** Keep all three exact values; the view decides how the comparison is presented. */
export function hConflictFields(opened: object, latest: object, mine: object,
  equal: (path: string, left: unknown, right: unknown) => boolean = (_path, left, right) => Object.is(left, right)): HConflictField[] {
  const fields: HConflictField[] = [];
  const walk = (path: string, before: unknown, current: unknown, draft: unknown) => {
    const values = [before, current, draft];
    if (values.some(value => value !== null && typeof value === "object")) {
      const keys = new Set(values.flatMap(value => value !== null && typeof value === "object" ? Object.keys(value) : []));
      for (const key of keys) walk(path ? `${path}.${key}` : key,
        (before as Record<string, unknown> | null | undefined)?.[key],
        (current as Record<string, unknown> | null | undefined)?.[key],
        (draft as Record<string, unknown> | null | undefined)?.[key]);
      return;
    }
    fields.push({ path, opened: before, latest: current, mine: draft,
      changedByOther: !equal(path, before, current), changedByMe: !equal(path, before, draft) });
  };
  walk("", opened, latest, mine);
  return fields;
}

/** Require review of current data before another submission. */
export class ConfirmReadConflict extends Error {
  constructor(public readonly review?: {
    readLatest: () => Promise<boolean | void>;
    renderNotice: (readLatest: () => void) => ReactNode;
    preserveReason?: boolean;
    /** 读取失败时，先隐藏依赖这份数据的对照。 */
    hideComparison?: boolean;
    /** 确认按钮灰着时的原因；不传写「请先读取最新」。 */
    disabledReason?: string;
  }, message = "H4_REFRESH_REQUIRED", /** 对象状态变了或已不在：框里只留提示和「取消」，不再显示过期的改动和理由框。 */ public readonly final = false,
    /** 最新对照已显示，可以保留输入并直接重新确认。 */ public readonly latestShown = false) {
    super(message);
  }
}

/** A receipt established that the retained write did not take effect. */
export class PendingConfirmRejected extends Error {
  constructor(message: string, public readonly reasonCode?: string, public readonly status = 409) {
    super(message);
  }
}

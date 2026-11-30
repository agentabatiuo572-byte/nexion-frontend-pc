"use client";

/**
 * B154 预览夹具：只在预览构建（NEXT_PUBLIC_B154_PREVIEW=1）里生效，生产构建里 B154_PREVIEW 是 false，整段走不到。
 * 网址带 ?tab=courses&b154=<状态> 打开学习课程页签的对应状态，样本数字照画板 README「样本数字」。
 * TODO(hd-impl-b154): 接上逻辑后删掉这个文件和页面里读它的几行。
 */
import type { OutsideCourse, RangeCourseNotice, RangeDraft, RangeRow, RangeValue, RewardRangeView } from "./i6-reward-range";

export const B154_PREVIEW = process.env.NEXT_PUBLIC_B154_PREVIEW === "1";
export type RangeConfirmPreview = "tighten" | "widen" | "mixed" | "env" | "unknown-direct" | "unknown-proposal" | "outside" | "conflict";
export type RangePreview = {
  range?: RangeValue; view?: RewardRangeView; drawer?: { current?: RangeValue; draft: RangeDraft }; confirm?: RangeConfirmPreview;
  courseNotice?: { courseId: string; notice: RangeCourseNotice; tab?: "versions" }; canReadA2?: boolean; canPropose?: boolean; extraCourseRow?: boolean;
};

const R = (min: string, max: string): RangeValue => ({ min, max });
const BASE = R("1", "200");
const AT = "2026-11-30 15:20";
const OUTSIDE: OutsideCourse[] = [
  { courseId: "device-daily-check", title: "做好每天的设备检查", version: "v3", rewardNex: "180" },
  { courseId: "wallet-safety", title: "保护好你的钱包", version: "v1", rewardNex: "175.5" },
  { courseId: "wallet-safety", title: "保护好你的钱包", version: "v1", rewardNex: "160" },
  { courseId: "learn-earn-basics", title: "怎样用设备赚 UVT", version: "v3", rewardNex: "155" },
];
const view = (card: RewardRangeView["card"], rows: RangeRow[] = []): RewardRangeView => ({ card, rows });
const draft = (min: string, max: string, notices: RangeDraft["notices"] = [], touched = false): RangeDraft => ({ min, max, touched, notices });
const pendingRow: RangeRow = { kind: "pending", from: BASE, to: R("1", "300"), at: AT };
const receipt = (status: Extract<RangeRow, { kind: "receipt" }>["status"], note: string, from = BASE, to = R("1", "300")): RangePreview =>
  ({ view: view({ kind: "editable" }, [{ kind: "receipt", status, from, to, at: "2026-12-01 10:12", note }]) });

const PREVIEWS: Record<string, RangePreview> = {
  // 01 页面和卡片
  page: { view: view({ kind: "pending", to: R("1", "300") }, [pendingRow]), extraCourseRow: true },
  "card-readonly": { view: view({ kind: "readonly" }) },
  "card-editable": { view: view({ kind: "editable" }) },
  "card-approved": { range: R("1", "300"), view: view({ kind: "editable" }) },
  "card-legacy": { range: R("10", "50"), view: view({ kind: "legacy" }) },
  "card-readback": { range: R("1", "150"), view: view({ kind: "readback-failed" }) },
  // 待处理面板 A～E-2（卡片 ③ ⑥ ⑥-2 ⑥-3 ⑥-4 同屏）
  "row-a": { view: view({ kind: "pending", to: R("1", "300") }, [pendingRow]) },
  "row-b": { canReadA2: false, view: view({ kind: "pending", to: R("1", "300") }, [{ ...pendingRow, mine: true }] as RangeRow[]) },
  "row-c": { view: view({ kind: "unknown-direct", to: R("1", "150") }, [{ kind: "unknown-direct", from: BASE, to: R("1", "150"), at: AT, commandKey: "rr-7f3a91c2" }]) },
  "row-d": { view: view({ kind: "expired-direct", to: R("1", "150") }, [{ kind: "expired-direct", from: BASE, to: R("1", "150"), at: "2026-11-29 09:40", commandKey: "rr-2c81d0e4" }]) },
  "row-d2": { canReadA2: false, view: view({ kind: "expired-direct", to: R("1", "150") }, [{ kind: "expired-direct", from: BASE, to: R("1", "150"), at: "2026-11-29 09:40", commandKey: "rr-2c81d0e4" }]) },
  "row-e1": { view: view({ kind: "unknown-proposal", to: R("1", "300"), queried: false }, [{ kind: "unknown-proposal", from: BASE, to: R("1", "300"), at: AT, commandKey: "rr-5b1e07aa", queried: false }]) },
  "row-e2": { view: view({ kind: "unknown-proposal", to: R("1", "300"), queried: true }, [{ kind: "unknown-proposal", from: BASE, to: R("1", "300"), at: AT, commandKey: "rr-5b1e07aa", queried: true }]) },
  "receipt-rejected": receipt("rejected", "没有执行，范围还是 1–200 UVT。驳回理由：下月再放宽，先把在等调奖的课批完。"),
  "receipt-withdrawn": receipt("withdrawn", "没有执行，范围还是 1–200 UVT。撤回理由：上限填错了，重新提。"),
  "receipt-outside": receipt("review-rejected", "没有执行，范围还是 1–200 UVT。复核未通过：批准时有课的奖励不在 5–300 UVT 里。", BASE, R("5", "300")),
  "receipt-changed": { range: BASE, ...receipt("review-rejected", "没有执行。复核未通过：批准前范围已变化，按最新范围重新调整。", R("10", "50"), R("1", "300")) },
  "receipt-noreason": receipt("rejected", "没有执行，范围还是 1–200 UVT。当前看不到处理原因。"),
  "receipt-expired": receipt("expired", "没有执行，范围还是 1–200 UVT。"),
  "draft-kept": { view: view({ kind: "editable" }, [{ kind: "draft-kept", from: BASE, to: R("1", "150"), at: "2026-11-30 15:24", outside: 3 }]) },
  // 02 编辑抽屉
  "drawer-open": { drawer: { draft: draft("1", "200") } },
  "drawer-tighten": { drawer: { draft: draft("1", "150") } },
  "drawer-widen": { drawer: { draft: draft("1", "300") } },
  "drawer-mixed": { drawer: { draft: draft("5", "300") } },
  "drawer-noperm": { canPropose: false, drawer: { draft: draft("1", "300", [{ kind: "no-proposal-permission" }]) } },
  "drawer-locked": { drawer: { draft: draft("1", "150", [{ kind: "locked" }]) } },
  "drawer-locked-noa2": { canReadA2: false, drawer: { draft: draft("1", "150", [{ kind: "locked" }]) } },
  "drawer-err1": { drawer: { draft: draft("0", "150.1234567", [], true) } },
  "drawer-err2": { drawer: { draft: draft("80", "50", [], true) } },
  "drawer-err3": { drawer: { draft: draft("", "1000000000000", [], true) } },
  "drawer-max": { drawer: { draft: draft("999999999999.999999", "999999999999.999999") } },
  // 04 超出课程
  "drawer-outside": { drawer: { draft: draft("1", "150", [{ kind: "outside", courses: OUTSIDE }]) } },
  "drawer-outside-missing": { drawer: { draft: draft("1", "150", [{ kind: "outside-missing" }]) } },
  "drawer-returned": { drawer: { draft: draft("1", "150", [{ kind: "returned-unchanged", current: BASE }]) } },
  "course-online": { courseNotice: { courseId: "device-daily-check", notice: { kind: "online", reward: "180", next: R("1", "150"), canAct: true } } },
  "course-draft": { courseNotice: { courseId: "wallet-safety", notice: { kind: "draft", reward: "175.5", next: R("1", "150"), canAct: true } } },
  "course-version-draft": { courseNotice: { courseId: "learn-earn-basics", notice: { kind: "version-draft", version: "v3", reward: "155", next: R("1", "150"), canAct: true } } },
  "course-moved": { courseNotice: { courseId: "device-daily-check", notice: { kind: "moved", version: "v4", reward: "140", listed: "v3", next: R("1", "150") }, tab: "versions" } },
  // 05 冲突重建
  "rebuilt-max": { range: R("5", "180"), drawer: { current: R("5", "180"), draft: draft("5", "150", [{ kind: "rebuilt", opened: BASE, latest: R("5", "180"), kept: "max" }]) } },
  "rebuilt-both": { range: R("5", "180"), drawer: { current: R("5", "180"), draft: draft("10", "150", [{ kind: "rebuilt", opened: BASE, latest: R("5", "180"), kept: "both" }]) } },
  "rebuilt-widen": { range: R("1", "120"), drawer: { current: R("1", "120"), draft: draft("1", "150", [{ kind: "rebuilt", opened: BASE, latest: R("1", "120"), kept: "max" }]) } },
  // 03 确认框
  "confirm-tighten": { drawer: { draft: draft("1", "150") }, confirm: "tighten" },
  "confirm-widen": { drawer: { draft: draft("1", "300") }, confirm: "widen" },
  "confirm-mixed": { drawer: { draft: draft("5", "300") }, confirm: "mixed" },
  "confirm-env": { drawer: { draft: draft("1", "150") }, confirm: "env" },
  "confirm-unknown-direct": { drawer: { draft: draft("1", "150") }, confirm: "unknown-direct" },
  "confirm-unknown-proposal": { drawer: { draft: draft("1", "300") }, confirm: "unknown-proposal" },
  "confirm-outside": { drawer: { draft: draft("1", "150") }, confirm: "outside" },
  "confirm-conflict": { drawer: { draft: draft("1", "150") }, confirm: "conflict" },
};

export function readRangePreview(): RangePreview | null {
  if (!B154_PREVIEW || typeof window === "undefined") return null;
  const key = new URLSearchParams(window.location.search).get("b154");
  return key ? PREVIEWS[key] ?? null : null;
}

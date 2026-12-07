/**
 * C7 机器人管理三页共用的文字和路径（文字照画板 copy.md 原样，页签 worker 直接引用，不重打）。
 */
export const C7_LIST_PATH = "/users/robots";
export const C7_PENDING_PATH = "/users/robots/pending";
export const c7DetailPath = (userNo: string) => `${C7_LIST_PATH}/${encodeURIComponent(userNo)}`;

export const C7_TEXT = {
  listTitle: "机器人管理",
  listSummary: "管测试、演示和培训用的机器人：钱、设备和团队。",
  detailTitle: "机器人详情",
  detailSummary: "这个机器人的资料、钱、设备和团队。",
  pendingTitle: "机器人待处理",
  pendingSummary: "处理机器人审核中的提现和区域大使申请，结果同步到 App。",
  back: "返回机器人管理",
  /** OP-125：整页只有读权时页头这一句（画板 02b、04 ⑫）。 */
  readOnly: "你只能查看；修改需要「机器人管理 · 操作」权限",
  create: "新建机器人",
  refresh: "刷新",
  /** 有一项操作结果未知时，这个机器人的修改按钮都停用，按钮旁写这一句（画板 05 ⑩、14 ①，OP-93 第 2 条）。 */
  writeLocked: "上一次操作的结果还没确认",
  effectNow: "立即生效",
  noteLabel: "操作备注",
  noteOptional: "选填",
  notePlaceholder: "写进操作记录，不给用户看",
  cancel: "取消",
  /** 结果未知（OP-81、OP-93）：框里和待确认条第一行用同一句。 */
  unknownTag: "结果未知",
  unknownLine: "可能已经生效，先查询原操作。",
  notFoundTitle: "找不到这个机器人",
  notFoundDetail: (userNo: string) => `${userNo} 不存在或不是机器人。`,
  toC1: "去查找用户与查看资料 →",
} as const;

/** 操作备注最多 200 个字（PRD 第 9 节、02 EX-19）。 */
export const C7_NOTE_MAX = 200;

/** 页签和角标上的数：超过 99 写 99+（PG-06）；0 不显示数。 */
export function c7Count(value: number | undefined): number | string | undefined {
  if (value === undefined || value <= 0) return undefined;
  return value > 99 ? "99+" : value;
}

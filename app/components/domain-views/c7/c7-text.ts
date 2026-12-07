/**
 * C7 机器人管理三页共用的文字和路径（文字照画板 copy.md 原样，页签 worker 直接引用，不重打）。
 */
import { permName } from "@/lib/admin/rbac-labels";

export const C7_LIST_PATH = "/users/robots";
export const C7_PENDING_PATH = "/users/robots/pending";
export const c7DetailPath = (userNo: string) => `${C7_LIST_PATH}/${encodeURIComponent(userNo)}`;
export const c7DetailHref = (userNo: string, returnTo?: string) => !returnTo || returnTo === C7_LIST_PATH
  ? c7DetailPath(userNo)
  : `${c7DetailPath(userNo)}?returnTo=${encodeURIComponent(returnTo)}`;

export const C7_TEXT = {
  listTitle: "机器人管理",
  listSummary: "管测试、演示和培训用的机器人：钱、设备和团队。",
  detailTitle: "机器人详情",
  detailSummary: "这个机器人的资料、钱、设备和团队。",
  pendingTitle: "机器人待处理",
  pendingSummary: "处理机器人审核中的提现和区域大使申请，结果同步到 App。",
  back: "返回机器人管理",
  /** OP-125：整页只有读权时页头这一句（画板 02b、04 ⑫）。 */
  readOnly: `你只能查看；修改需要「${permName("user_c7_write")}」权限`,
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
  /** 详情重读失败、页面按旧数据显示：外框汇总带上方的提示条，所有页签共用（ST-36，画板 05 ⑤⑨⑬）。 */
  staleTitle: (clock: string) => `以下是 ${clock} 的数据，刷新失败`,
  /** 旧数据时各写入口的停用原因（OP-126、OP-128）；提示条已写时间，这里不重复。资金页签用自己的一句（画板 05 ⑤）。 */
  staleBlocked: "最新数据没读到，在上方重试成功后才能修改",
  /** 列表没读到：新建按钮、停用恢复的停用原因（列表区块里有「重试」）。 */
  listStaleCreate: "机器人列表没读到，重试成功后才能新建",
  listStale: "机器人列表没读到，重试成功后才能继续",
  /** 待确认条「按原操作重试」要用的最新数据没读到；条上有「重试」。 */
  retryStale: "最新数据没读到，重新读到后才能按原操作重试",
  /** 详情页按旧数据显示时，补历史收益被拒那句后面接的半句（提示条在页面上方）。 */
  staleContinue: "最新数据没读到，在页面上方重试成功后才能继续。",
  /** 「重新确认」时原对象没读到。 */
  reopenFailed: "最新数据没读到，没能打开原操作；请稍后再点「重新确认」。",
  retry: "重试",
  /** 密码类结果未知后「按原操作重试」的重填框（画板 14 ⑪⑫，OP-94）。 */
  retryTitle: (object: string) => `按原操作重试：${object}`,
  retryConfirm: "按原操作重试",
  tech: "技术信息",
  commandKey: "操作编号",
  /** 待处理页「重新确认」时原单已不在待处理里：行上给去这个机器人详情的入口（TX-07、ST-62）。 */
  toDetail: "去机器人详情 →",
} as const;

/** 这几种停用原因都是「最新数据没读到」，待确认条和批量重试据此给「重试」。 */
export const c7IsStale = (reason?: string) => reason === C7_TEXT.staleBlocked || reason === C7_TEXT.listStale
  || reason === C7_TEXT.listStaleCreate || reason === C7_TEXT.retryStale;

/** 操作备注最多 200 个字（PRD 第 9 节、02 EX-19）。 */
export const C7_NOTE_MAX = 200;

/** 页签和角标上的数：超过 99 写 99+（PG-06）；0 不显示数。 */
export function c7Count(value: number | undefined): number | string | undefined {
  if (value === undefined || value <= 0) return undefined;
  return value > 99 ? "99+" : value;
}

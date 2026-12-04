// 相对 + 显式 .ts:node --experimental-strip-types 直跑测试解析不了 `@/` 别名与无扩展名导入。
import { ADMIN_ERROR_MESSAGES, displayAdminError } from "./error-messages.ts";

const OPERATION_CONFIRM_FALLBACK =
  "提交未完成，当前输入已保留，请根据页面提示处理后重试。";

const PERMISSION_DENIED_CODES = new Set(["ADMIN_PERMISSION_DENIED", "ACCESS_DENIED", "WITHDRAWAL_ROLE_NOT_ALLOWED"]);
const PERMISSION_DENIED_MESSAGES = new Set([ADMIN_ERROR_MESSAGES.ADMIN_PERMISSION_DENIED, ADMIN_ERROR_MESSAGES.ACCESS_DENIED]);
export const PERMISSION_DENIED_EVENT = "nexion-admin-permission-denied";
export const PERMISSION_DENIED_TEXT = "这个账号没有这项权限";

/** 权限层拒绝优先按错误码识别。旧客户端只返回译文时保留原判断（OP-132）。 */
export function isPermissionDenied(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { reasonCode, backendMessage, apiCode, code, status, httpStatus } = error as Error & {
    reasonCode?: string;
    backendMessage?: string;
    apiCode?: number;
    code?: number;
    status?: number;
    httpStatus?: number;
  };
  const reason = reasonCode || backendMessage;
  // 方法级权限拒绝由业务码和后端原文共同标识。
  if ((apiCode ?? code) === 403 && reason === "无权限访问") return true;
  if ((httpStatus ?? status) === 403 && (!reason || reason === "无权限访问")) return true;
  return reason ? PERMISSION_DENIED_CODES.has(reason)
    : PERMISSION_DENIED_CODES.has(error.message) || PERMISSION_DENIED_MESSAGES.has(error.message);
}

/**
 * 外壳重读权限，页面上的按钮随之收起；框由调用方关。
 * 整页被拒传当前路径；区块已就地提示时传 { silent: true }，仍重读权限。
 * 写操作被拒可以传权限说明或原因码，未提供说明时用通用提示。
 */
export function announcePermissionDenied(detail?: string | { silent: true }) {
  window.dispatchEvent(new CustomEvent(PERMISSION_DENIED_EVENT, { detail }));
}

export function missingPermissionText(...permissions: string[]): string {
  return `缺${permissions.map(permission => `「${permission}」`).join("和")}权限，请联系超级管理员开通。`;
}

/** 各域「结果未知」错误族(A2/K1/K6/F1/H8…)统一鸭型:name 以 OutcomeUncertainError 结尾 + 携带命令号。 */
function outcomeUncertainDetail(error: unknown): { commandKey: string; isA2: boolean } | null {
  if (!(error instanceof Error) || !error.name.endsWith("OutcomeUncertainError")) return null;
  const commandKey = (error as Error & { commandKey?: unknown }).commandKey;
  if (typeof commandKey !== "string" || !commandKey.trim()) return null;
  return { commandKey: commandKey.trim(), isA2: error.name === "A2OutcomeUncertainError" };
}

export function operationConfirmErrorMessage(error: unknown): string {
  const uncertain = outcomeUncertainDetail(error);
  const text = operationConfirmPlainMessage(error);
  // 页面自己的 confirmCopy 原样给；其余结果未知的句子末尾带上命令号，共用确认框会把它收进「技术信息」。
  return uncertain && (uncertain.isA2 || text !== ownConfirmCopy(error)) ? `${text}命令号：${uncertain.commandKey}` : text;
}

/** 有自己恢复入口的页面可以在错误上带一句 confirmCopy（只改这页的说法）。 */
function ownConfirmCopy(error: unknown): string | undefined {
  const own = (error as Error & { confirmCopy?: unknown }).confirmCopy;
  return typeof own === "string" && own ? own : undefined;
}

/** 不带「命令号：…」的同一句话：给轻提示和页面提示用，它们没有「技术信息」可收编号（全站-标识外露）。 */
export function operationConfirmPlainMessage(error: unknown): string {
  const uncertain = outcomeUncertainDetail(error);
  if (uncertain?.isA2) return ownConfirmCopy(error) ?? "结果未知，可能已经提交成功。不要关框、不要改内容，按原操作重试，或到「操作记录与审批」核对。";
  if (uncertain) {
    // 没带 confirmCopy 的照旧指向操作记录与审批。
    // 刻意不承诺「系统会复用同一命令号自动去重」:携带命令号的错误族里,只有走持久 store 的面
    // (F1 直写 / H8 / K1 / K6 …)真会复用,A3 等仍是每次现铸 —— 对它们做这个承诺就是骗运营去重试。
    // 「保留输入原样重试」对所有域都成立;是否去重交由运营核对审计后决定。
    return ownConfirmCopy(error) ?? "结果未知，可能已经生效。先到「操作记录与审批」核对，再决定要不要重试；重试时不要改内容。";
  }
  if (error instanceof Error) {
    // 弹窗 alertbar 也是展示边界:非空 message 必须过咽喉,裸机器码不得原样上屏。
    const detail = error.message.trim();
    if (detail) return displayAdminError(error);
  }
  return OPERATION_CONFIRM_FALLBACK;
}

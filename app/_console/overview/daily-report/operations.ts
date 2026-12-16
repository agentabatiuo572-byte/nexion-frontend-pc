import { adminIdentityFromParts } from "@/lib/admin/admin-identity";
import { currentAdminSession } from "@/lib/admin/auth-client";
import { DAILY_REPORT_PATH, type DailyReportMutationRequest } from "@/lib/admin/daily-report-client";
import { createPendingMutationStore, isRetryExpired, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { canAccessResolvedPath, resolveVisibleDomains } from "@/lib/nav/console-nav";
import { useAdminAuth, type AdminSession } from "@/lib/store/admin-auth";
import type { DailyReportSnapshot, Operator, Remark } from "@/lib/admin/daily-report-types";
import { daysBetween } from "./model";
import type { RemarkDraft } from "./remarks";

export const writeDenied = "你没有添加、编辑或删除活动备注的权限";
export const exportDenied = "你没有导出经营日报的权限";
export const storeFailed = "浏览器存不下这次操作，没有提交。请允许浏览器保存网站数据后重试。";
/** 拼进「导出没有登记成功：{原因}；文件没有下载。」的那半句：没登记、没下载框里已经写了，这里只写原因和怎么办。 */
export const storeFailedReason = "浏览器存不下这次操作，请允许浏览器保存网站数据后重试";

export function canReadReport(session: AdminSession | null) {
  return !!session && !session.passwordChangeRequired && canAccessResolvedPath(resolveVisibleDomains(session), DAILY_REPORT_PATH);
}
export const canWriteRemarks = (session: AdminSession | null) => canReadReport(session) && session?.role !== "auditor";
export const canExportReport = (session: AdminSession | null) => canReadReport(session)
  && session?.role === "superadmin" && session.authorities.includes("overview_b6_export");

export async function rereadReportSession(adminId: number) {
  const before = useAdminAuth.getState();
  if (before.session?.adminId !== adminId || before.logoutPending || before.logoutUnknown) return null;
  const next = await currentAdminSession();
  const current = useAdminAuth.getState();
  if (current.authEpoch !== before.authEpoch || current.logoutPending || current.logoutUnknown) return null;
  if (!next || next.session.adminId !== adminId) {
    current.signOut();
    return null;
  }
  return next;
}

type RemarkAction = "add" | "edit" | "delete";
type RemarkIntent = {
  action: RemarkAction;
  snapshot?: never;
  remark?: Remark;
  draft?: RemarkDraft;
  fromList: boolean;
};
type ExportIntent = { action: "export"; snapshot?: DailyReportSnapshot };
export type Intent = (RemarkIntent | ExportIntent) & { request: DailyReportMutationRequest };
export type ReportAttempt = PendingMutationRecord & Intent & { actor: Operator };

export const reportAttempts = createPendingMutationStore<ReportAttempt>({
  storageKey: "nexion-admin-b6-commands-v1",
  retainExpiredRecords: true,
  isValidRecord: (value) => !!value.actor && typeof value.actor.name === "string" && typeof value.actor.account === "string"
    && ["add", "edit", "delete", "export"].includes(value.action) && !!value.request && typeof value.request.path === "string"
    && ["POST", "PUT", "DELETE"].includes(value.request.method),
});

export function captureAttempt(intent: Intent, session: AdminSession & { alias?: string | null }) {
  const fingerprint = intent.action === "export" ? "export" : intent.remark ? `remark:${intent.remark.id}`
    : `add:${intent.draft?.startDate}:${intent.draft?.endDate}`;
  if (reportAttempts.get(fingerprint)) return;
  const key = `b6-${crypto.randomUUID()}`;
  const { operator: name, username: account, alias } = session;
  const nameIdentity = adminIdentityFromParts(name, account, alias);
  reportAttempts.remember(fingerprint, key, { ...intent, actor: { name, account, alias, nameIdentity } });
  if (!reportAttempts.isDurablyStored(fingerprint, key)) {
    reportAttempts.forget(fingerprint, key);
    return;
  }
  return reportAttempts.list().find((attempt) => attempt.commandKey === key);
}

export function clearFrozenAttempts() {
  for (const attempt of reportAttempts.list()) {
    if (attempt.action === "export" && attempt.snapshot) {
      reportAttempts.updateMetadata(attempt.fingerprint, attempt.commandKey, { snapshot: undefined });
    }
  }
}

export function lockedByReportAttempt(attempts: readonly ReportAttempt[], dates: Pick<RemarkDraft, "startDate" | "endDate">, id?: number) {
  return attempts.some((attempt) => {
    if (attempt.action === "export") return false;
    if (attempt.remark?.id !== undefined && attempt.remark.id === id) return true;
    return attempt.action === "add" && !!attempt.draft
      && attempt.draft.startDate <= dates.endDate && dates.startDate <= attempt.draft.endDate;
  });
}

export function canReplay(attempt: ReportAttempt) {
  return !attempt.replayRejection && !isRetryExpired(attempt)
    && reportAttempts.isDurablyStored(attempt.fingerprint, attempt.commandKey);
}

export const emptyDraft: RemarkDraft = { name: "", description: "", startDate: "", endDate: "" };

export function draftFrom(remark: Remark): RemarkDraft {
  return { name: remark.name, description: remark.description ?? "", startDate: remark.startDate, endDate: remark.endDate };
}

export type RemarkField = "name" | "dates" | "description";

export function differentFields(a: RemarkDraft, b: RemarkDraft): RemarkField[] {
  const fields: RemarkField[] = [];
  if (a.name !== b.name) fields.push("name");
  if (a.startDate !== b.startDate || a.endDate !== b.endDate) fields.push("dates");
  if (a.description !== b.description) fields.push("description");
  return fields;
}

export function nextYear(today: string) {
  const year = Number(today.slice(0, 4)) + 1;
  const suffix = today.slice(4);
  const end = suffix === "-02-29" ? "-02-28" : suffix;
  return `${year}${end}`;
}

export function remarkDateProblem(draft: RemarkDraft, statisticsStart: string, latest: string) {
  if (!draft.startDate || !draft.endDate) return "请选择开始和结束日期";
  if (draft.startDate > draft.endDate) return "开始日期不能晚于结束日期";
  if (draft.startDate < statisticsStart) return `${statisticsStart} 之前的日子不能选（统计从这天开始）`;
  if (draft.endDate > latest) return `结束日最晚到 ${latest}（今天起一年内）`;
  const days = daysBetween(draft.startDate, draft.endDate) + 1;
  if (days > 366) return `一段活动最长 366 天，现在 ${days} 天`;
}

export function remarkIntent(action: RemarkAction, fromList: boolean, remark?: Remark, draft?: RemarkDraft): Intent {
  const path = remark ? `/remarks/${remark.id}` : "/remarks";
  const version = remark?.version;
  const values = draft && { ...draft, name: draft.name.trim(), description: draft.description.trim() };
  return { action, remark, draft, fromList, request: action === "delete"
    ? { method: "DELETE", path: `${path}?version=${version}` }
    : { method: action === "edit" ? "PUT" : "POST", path, body: JSON.stringify({ ...values, version }) } };
}

export function exportIntent(snapshot: DailyReportSnapshot, reason: string): Intent {
  return { action: "export", snapshot, request: { method: "POST", path: "/exports",
    body: JSON.stringify({ from: snapshot.from, to: snapshot.to, asOf: snapshot.asOf, rowCount: snapshot.days.length, reason }) } };
}

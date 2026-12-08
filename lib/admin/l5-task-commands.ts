import { createPendingMutationStore, type PendingMutationRecord } from "./pending-mutation-store";
import type { LExportTask, L5TaskActionRequest } from "./l-client";
import { fundCommandOrigin, fundCommandSettled, type FundCommandOrigin, type FundCommandEvidence } from "./fund-command-investigation";
import { isOriginalCommandOrigin, queryOriginalCommand } from "./original-command-query";

export type PendingL5Task = PendingMutationRecord & {
  owner: string;
  action: "rerun";
  request: L5TaskActionRequest;
  task: LExportTask;
  commandOrigin?: FundCommandOrigin;
  rerunMaskingConflict?: NonNullable<LExportTask["maskingPolicy"]>;
};

export const isFinanceDetailTask = (task: LExportTask) => task.pii && task.reportType.trim().toUpperCase() === "FINANCE_AGG";

export function taskMaskingPolicy(task: LExportTask) {
  return task.maskingPolicy ?? (task.mask === "masked" ? "MASKED" : task.mask === "partial" ? "PARTIAL" : task.mask === "decrypted" ? "DECRYPTED" : undefined);
}

export function financeRerunMaskingConflict(original: LExportTask, current: LExportTask) {
  const expected = taskMaskingPolicy(original);
  const actual = taskMaskingPolicy(current);
  return (expected === "MASKED" || expected === "NONE") && actual !== expected ? actual : undefined;
}

export function financeRerunState(record: PendingL5Task | undefined, current?: LExportTask) {
  if (!record || !isFinanceDetailTask(record.task)) return;
  const requestedPolicy = taskMaskingPolicy(record.task);
  const conflict = record.rerunMaskingConflict ?? (current && financeRerunMaskingConflict(record.task, current));
  return {
    block: conflict ? "MASKING_CONFLICT" as const : "RERUN_PENDING" as const,
    outcome: record.rerunMaskingConflict ? "MASKING_CONFLICT" as const : "RESULT_UNKNOWN" as const,
    requestedPolicy: requestedPolicy === "MASKED" || requestedPolicy === "NONE" ? requestedPolicy : undefined,
  };
}

export function matchesFinanceRerunSnapshot(original: LExportTask, current: LExportTask) {
  const expected = taskMaskingPolicy(original);
  return (expected === "MASKED" || expected === "NONE") && taskMaskingPolicy(current) === expected
    && current.id === original.id && isFinanceDetailTask(current) && current.supported
    && current.st === "READY" && current.snapshotAvailable && original.snapshotAvailable
    && current.scope === original.scope && current.fields === original.fields && current.rows === original.rows;
}

export function lReportReadAuthority(reportType: string) {
  const authorities = { KPI_SERIES: "bi_l1_read", FUNNEL_COHORT: "bi_l2_read", FINANCE_AGG: "bi_l3_read", OPERATIONS_AGG: "bi_l4_read", NETWORK_TREE: "bi_l4_read", REGULATORY: "bi_l5_read", CLIENT_DOWNLOADS: "bi_l7_read" } as const;
  return authorities[reportType.trim().toUpperCase() as keyof typeof authorities] ?? null;
}

function taskRoute(task: LExportTask) {
  const readAuthority = lReportReadAuthority(task.reportType);
  if (!readAuthority) throw new Error("L5_EXPORT_TYPE_NOT_AVAILABLE");
  return { originalMethod: "POST", originalPath: `/api/admin/bi/reports/${encodeURIComponent(task.id)}/rerun`, readAuthority } as const;
}

export function l5TaskCommandOrigin(task: LExportTask) {
  const route = taskRoute(task);
  return fundCommandOrigin(route.originalMethod, route.originalPath, route.readAuthority);
}

export async function queryL5TaskCommand(record: PendingL5Task, evidence?: FundCommandEvidence) {
  const receipt = await queryOriginalCommand(record, taskRoute(record.task), record.owner, evidence);
  return { receipt, settled: fundCommandSettled(receipt) };
}

// The exact body and its original task facts belong to one store, including
// expired evidence. A task read on its own never settles an earlier command.
export const l5TaskCommands = createPendingMutationStore<PendingL5Task>({
  storageKey: "nexion-admin-l5-task-commands-v1",
  retainExpiredRecords: true,
  isRetiredRecord: record => (record as { action?: string } | null)?.action === "approve",
  isValidRecord(record) {
    const { request, task } = record;
    return typeof record.owner === "string" && record.owner.length > 0
      && record.action === "rerun"
      && !!request && typeof request === "object" && !Array.isArray(request)
      && typeof request.includeSensitive === "boolean" && request.includeDecrypted === false
      && typeof request.reason === "string" && request.reason.trim().length > 0
      && typeof request.operator === "string" && request.operator.trim().length > 0
      && !!task && typeof task === "object" && !Array.isArray(task)
      && [task.id, task.type, task.reportType, task.scope, task.fields, task.rows, task.st, task.chain]
        .every(value => typeof value === "string" && value.length > 0)
      && typeof task.pii === "boolean" && typeof task.supported === "boolean"
      && typeof task.snapshotAvailable === "boolean"
      && ["masked", "partial", "decrypted", "—"].includes(task.mask)
      && (record.rerunMaskingConflict === undefined || ["MASKED", "NONE", "PARTIAL", "DECRYPTED"].includes(record.rerunMaskingConflict))
      && Array.isArray(task.acts) && task.acts.every(action => ["approve", "download", "retry"].includes(action))
      && record.fingerprint === JSON.stringify({ reportId: task.id, action: record.action, request })
      && (record.commandOrigin === undefined || !!lReportReadAuthority(task.reportType)
        && isOriginalCommandOrigin(record.commandOrigin, taskRoute(task)) && record.commandOrigin.originalAdminId === record.owner);
  },
});

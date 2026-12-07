import { createA2CommandKey } from "./a2-client";
import { adminAuthActivityAllowed, adminAuthLifecycleEpoch, AdminAuthEpochChangedError } from "./auth-lifecycle";
import { explicitRejectionCode } from "./explicit-rejection";
import { downloadF5RedactedCsv, type F5CommissionAuditOverview, type F5CommissionEvent, type F5CommissionQuery } from "./f1-client";
import { fDirectCommands } from "./f1-stable-write";
import { activeRecoveryActor } from "./f-proposal-recovery";
import { createPendingRecovery } from "./pending-mutation-store";

const slot = "f5-export";
const canExport = (adminId: number | undefined) => activeRecoveryActor(adminId, "network_f5_read")?.authorities.includes("network_f5_export");
export const pendingF5Export = () => fDirectCommands.list().find(row => row.fingerprint === slot);

export function isF5UnmaskedExportForbidden(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { status, backendMessage } = error as Error & { status?: number; backendMessage?: string };
  return status === 403 && backendMessage === "EXPORT_UNMASKED_FORBIDDEN";
}

const exportRejectionCode = (error: unknown) =>
  isF5UnmaskedExportForbidden(error) ? "EXPORT_UNMASKED_FORBIDDEN" : explicitRejectionCode(error);

export const f5ExportRecovery = createPendingRecovery(fDirectCommands, {
  capability: record => record.f5ExportRequest ? "replay" : "readback",
  canReplay: record => !!record.f5ExportRequest && !!canExport(record.commandOwnerId),
  explicitRejectionCode: exportRejectionCode,
});

export function f5ExportFilters(query: F5CommissionQuery): F5CommissionQuery {
  return {
    kind: query.kind?.trim() || undefined,
    currency: query.currency?.trim() || undefined,
    userId: query.userId?.trim() || undefined,
    cohort: query.cohort?.trim() || undefined,
    status: query.status?.trim() || undefined,
  };
}

const F5_STATUS_LABEL_BY_CODE: Record<string, string> = {
  pending: "等发放",
  cooling: "冷却中",
  unlocked: "已解锁",
  withdrawn: "已提现",
  frozen: "已冻结",
  reversed: "已冲正",
  recovery_pending: "待追回",
};

/** 导出永远不含机器人（PRD §6.5、OP-119）：按不含机器人的口径算可导出数，避免含机器人筛出机器人行时误放行空导出。 */
export function f5ExportableTotal(
  overview: Pick<F5CommissionAuditOverview, "total" | "nextCursor" | "commissionEvents" | "statusDistribution" | "commissionKinds">,
  query: F5CommissionQuery,
  loadedEvents: readonly F5CommissionEvent[] = overview.commissionEvents,
): number {
  if (!query.includeRobots) return overview.total;
  const loadedHumans = loadedEvents.filter((row) => !row.robot).length;
  if (!overview.nextCursor) return loadedHumans;
  const nonRobotAll = overview.statusDistribution.reduce((sum, item) => sum + Number(item.ct || 0), 0);
  if (nonRobotAll === 0) return 0;
  const kindRow = query.kind ? overview.commissionKinds.find((item) => item.key === query.kind) : undefined;
  if (kindRow && kindRow.count === 0) return 0;
  const statusLabel = query.status ? F5_STATUS_LABEL_BY_CODE[query.status] : undefined;
  const statusRow = statusLabel ? overview.statusDistribution.find((item) => item.nm === statusLabel) : undefined;
  if (statusRow && Number(statusRow.ct || 0) === 0) return 0;
  if (!query.kind && !query.currency && !query.userId && !query.cohort && !query.status) return nonRobotAll;
  if (query.kind && !query.currency && !query.userId && !query.cohort && !query.status && kindRow?.count !== undefined) return kindRow.count;
  if (query.status && !query.kind && !query.currency && !query.userId && !query.cohort && statusRow) return Number(statusRow.ct || 0);
  const loadedRobots = loadedEvents.filter((row) => row.robot === true).length;
  return Math.max(loadedHumans, Math.max(0, overview.total - loadedRobots));
}

export function f5ExportReadBlock(filters: F5CommissionQuery, read: { query?: F5CommissionQuery; total?: number; nonRobotTotal?: number; loading?: boolean }) {
  if (read.loading) return "奖励记录正在更新，暂不能导出";
  const exportTotal = read.nonRobotTotal ?? read.total;
  if (!read.query || exportTotal === undefined) return "奖励记录未成功读取，重试后才能导出";
  if (JSON.stringify(f5ExportFilters(filters)) !== JSON.stringify(f5ExportFilters(read.query))) return "请先按原筛选条件重新查询奖励记录";
  return exportTotal === 0 ? "当前结果没有可导出的奖励记录" : undefined;
}

export async function submitF5Export(adminId: number | undefined, query: F5CommissionQuery, reason: string,
  blocked: (filters: F5CommissionQuery) => string | undefined, originalKey?: string, onRemember?: (key: string | undefined) => void, masked?: boolean) {
  if (!canExport(adminId)) throw new Error("ADMIN_PERMISSION_DENIED");
  const requestEpoch = adminAuthLifecycleEpoch();
  const sessionCurrent = () => requestEpoch === adminAuthLifecycleEpoch() && adminAuthActivityAllowed();
  const settle = (original: NonNullable<ReturnType<typeof pendingF5Export>>) => {
    if (!sessionCurrent()) throw new AdminAuthEpochChangedError();
    f5ExportRecovery.settleAcknowledged(original);
  };
  const original = pendingF5Export();
  if (original) {
    if (originalKey !== original.commandKey) throw new Error("PENDING_REPLAY_BLOCKED");
    const result = await f5ExportRecovery.replay(original, record => {
      const request = record.f5ExportRequest!;
      const issue = blocked(request.filters);
      if (issue) throw new Error(issue);
      return downloadF5RedactedCsv(request.filters, request.reason, record.commandKey, request.masked);
    });
    settle(original);
    return result;
  }
  if (originalKey) throw new Error("PENDING_REPLAY_BLOCKED");
  const filters = f5ExportFilters(query);
  const issue = blocked(filters);
  if (issue) throw new Error(issue);
  const key = createA2CommandKey(slot);
  fDirectCommands.remember(slot, key, {
    inputFingerprint: JSON.stringify(masked === undefined ? [filters] : [filters, masked]),
    f5ExportRequest: { filters, reason, masked },
  });
  const saved = pendingF5Export();
  if (!saved || saved.commandKey !== key || !fDirectCommands.isDurablyStored(slot, key)) {
    fDirectCommands.forget(slot, key);
    throw new Error("F5_OPERATION_STORAGE_UNAVAILABLE");
  }
  onRemember?.(key);
  try {
    const result = await downloadF5RedactedCsv(filters, reason, key, masked);
    settle(saved);
    return result;
  } catch (error) {
    if (sessionCurrent() && exportRejectionCode(error)) {
      fDirectCommands.forget(slot, key);
      onRemember?.(undefined);
    }
    throw error;
  }
}

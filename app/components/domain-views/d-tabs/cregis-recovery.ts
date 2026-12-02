import type { D1PendingCommand } from "@/lib/admin/d-client";
import { adminAuthLifecycleEpoch, AdminAuthEpochChangedError } from "@/lib/admin/auth-lifecycle";
import { AUTO_STATES, autoForwardPage, autoForwardStatus } from "@/lib/admin/cregis-auto-forward";
import {
  EXCEPTION_STATE, REFUND_FEE_MODE, exceptionList, feeApprovalStateLabel, exceptionRead, readRefundFeeCases, readRefundFeePolicy,
  type ExceptionPage, type ExceptionRecord,
} from "@/lib/admin/cregis-exceptions";
import { amountDisplay } from "@/lib/format";

const kept = "状态可能是别人改的，记录继续保留。";
const amount = (value: unknown) => value == null || value === "" ? "—" : amountDisplay(String(value));
const state = (row: ExceptionRecord) => EXCEPTION_STATE[String(row.state ?? row.status)] ?? "状态未知";
const fee = (row: ExceptionRecord) => row.mode === "FIXED_USDT" ? `扣除固定费用 ${amount(row.feeUsdt)} USDT` : REFUND_FEE_MODE[String(row.mode)] ?? "费用方式未知";

async function findRow(read: (beforeId?: string) => Promise<ExceptionPage>, matches: (row: ExceptionRecord) => boolean) {
  let beforeId: string | undefined;
  do {
    const page = await read(beforeId);
    const row = page.records.find(matches);
    if (row) return row;
    beforeId = page.hasMore ? page.nextBeforeId ?? undefined : undefined;
  } while (beforeId);
}

const caseNames: Record<string, string> = {
  "/exception-claims": "认领工单", "/refunds/cases": "退款工单",
  "/reorg/incidents": "重组事件", "/reorg/proposals": "重组处置提案",
};

/** 有原工单号按编号读；新提案没有返回编号时，只核对同一来源当前的工单。 */
export function cregisExceptionReader(record: D1PendingCommand): (() => Promise<string>) | undefined {
  const [path, query] = record.path.slice("/cregis".length).split("?");
  const authEpoch = adminAuthLifecycleEpoch();
  const scope = { authEpoch, assertOwner() {
    if (authEpoch !== adminAuthLifecycleEpoch()) throw new AdminAuthEpochChangedError();
  } };
  const match = /^(\/exception-claims|\/refunds\/cases|\/reorg\/incidents|\/reorg\/proposals)(?:\/(\d+)\/(?:decision|recover|retry|proposals))?$/.exec(path);
  if (match) {
    const [, list, id] = match;
    const source = record.relatedObject && "sourceId" in record.relatedObject ? record.relatedObject : undefined;
    if (!id && !source) return undefined;
    return async () => {
      const row = await findRow(before => exceptionList(list, before, scope), item => id ? item.id === id
        : !!source && item.sourceType === source.sourceType && item.sourceId === source.sourceId);
      const name = caseNames[list];
      if (!row) return `读取结果：${name}列表里没找到${id ? ` #${id}` : "该来源的工单"}，请到操作记录核对；记录继续保留。`;
      const fact = list === "/reorg/incidents" ? `待追偿 ${amount(row.outstandingDebt)} USDT`
        : list === "/reorg/proposals" ? `关联事件 #${row.incidentId ?? "—"}` : `净额 ${amount(row.netAmount)} USDT`;
      return `读取结果：${id ? "" : "该来源最近的"}${name} #${row.id} 现在是「${state(row)}」，${fact}。${kept}`;
    };
  }
  if (path === "/refunds/fee-policy/cases") return async () => {
    const policy = await readRefundFeePolicy(scope);
    return `读取结果：退款费用规则现在是「${fee(policy)}」，第 ${policy.version} 版。${kept}`;
  };
  const feeCase = /^\/refunds\/fee-policy\/cases\/(\d+)\/decision$/.exec(path);
  if (feeCase) return async () => {
    const row = (await readRefundFeeCases(scope)).find(item => String(item.id) === feeCase[1]);
    return row ? `读取结果：费用规则提案 #${row.id} 现在是「${feeApprovalStateLabel(String(row.state ?? row.status))}」，拟改为「${fee(row)}」。${kept}`
      : `读取结果：费用规则提案列表里没找到 #${feeCase[1]}，请到操作记录核对；记录继续保留。`;
  };
  const network = new URLSearchParams(query).get("network") ?? "BEP20";
  if (network !== "BEP20" && network !== "ERC20" && network !== "TRC20") return undefined;
  const suffix = network === "BEP20" ? "" : `?network=${network}`;
  if (path === "/auto-forward/policy") return async () => {
    const row = autoForwardStatus(await exceptionRead(`/auto-forward/status${suffix}`, scope), network);
    return `读取结果：${network} 自动归集${row.collectionEnabled ? "开启" : "关闭"}，自动转入${row.paymentEnabled ? "开启" : "关闭"}，第 ${row.version} 版。${kept}`;
  };
  const task = /^\/auto-forward\/tasks\/(\d+)\/recover$/.exec(path);
  if (task) return async () => {
    const row = await findRow(async before => autoForwardPage(await exceptionList(`/auto-forward/tasks${suffix}`, before, scope), network),
      item => item.id === task[1]);
    if (!row) return `读取结果：${network} 自动任务列表里没找到 #${task[1]}，请到操作记录核对；记录继续保留。`;
    return `读取结果：${network} 自动任务 #${row.id} 现在是「${AUTO_STATES[String(row.state)] ?? "状态未知"}」，归集全额 ${amount(row.grossAmount)} USDT，转入净额 ${amount(row.netAmount)} USDT。${kept}`;
  };
}

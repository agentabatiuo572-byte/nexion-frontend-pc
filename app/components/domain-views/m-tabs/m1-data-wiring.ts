import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { GIFT_CODE_TRIAL, GIFT_CODE_TRIAL_NAME } from "@/lib/admin/device-source";
import { ADMIN_ERROR_MESSAGES, displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import { isSupportSessionExpired, SupportClientError } from "@/lib/admin/m-support-client";
import {
  supportPerformanceAnalyticsClient as analytics,
  type SupportAnalyticsAgent, type SupportAnalyticsDeviceRow, type SupportAnalyticsFinanceRow,
  type SupportAnalyticsMonth, type SupportAnalyticsQuery, type SupportAnalyticsResponse,
} from "@/lib/admin/support-analytics-client";
import type { PerformanceTotals } from "@/lib/admin/support-performance-contract";
import type {
  M1AgentPickerOption, M1AgentRow, M1DeviceRow, M1FinanceRow, M1HeadlineState, M1MeasuredCount, M1MeasuredMoney,
} from "./m1-agent-data";
import { m1CustomerCode } from "./m1-customer-code";
import { fundAmount } from "./m1-statistic-details";

type Groups = SupportAnalyticsResponse["scopeSummary"]["groups"];
type Agent = Extract<SupportAnalyticsResponse, { view: "AGENTS" }>["records"][number];
type Count = Agent["current"]["firstConfirmed"];

function dataReadError(cause: unknown) {
  if (cause instanceof SupportClientError) {
    const status = cause.status >= 200 && cause.status < 300 ? cause.apiCode : cause.status;
    if (status === 403) return ADMIN_ERROR_MESSAGES.SUPPORT_SCOPE_FORBIDDEN;
    if (status === 404 && cause.backendMessage === "SUPPORT_AGENT_NOT_FOUND") return ADMIN_ERROR_MESSAGES.SUPPORT_AGENT_NOT_FOUND;
  }
  return supportContractReadError(cause) || displayAdminReadError(cause);
}

async function readFirstVersion<T>(read: () => Promise<T>, signal: AbortSignal) {
  try { return await read(); }
  catch (cause) {
    if (!signal.aborted && cause instanceof SupportClientError && (cause.status === 409 || cause.apiCode === 409)) return read();
    throw cause;
  }
}

function assertScope(result: SupportAnalyticsResponse, scope: SupportAnalyticsResponse) {
  if (result.scopeSummary.mode !== scope.scopeSummary.mode) throw new SupportClientError(403, undefined, "SUPPORT_SCOPE_FORBIDDEN");
}

// Neither summary borrows the table's version, retry counter or cancellation signal.
function useSummary(scope: SupportAnalyticsResponse | null, query: SupportAnalyticsQuery | null, onFailure: (cause: unknown) => void) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    query: SupportAnalyticsQuery; scope: SupportAnalyticsResponse; revision: number;
    data?: SupportAnalyticsResponse; error?: string;
  }>();
  const failed = useEffectEvent(onFailure);
  useEffect(() => {
    if (!scope || !query) { setResult(undefined); return; }
    const controller = new AbortController();
    const { signal } = controller;
    const read = () => analytics.query({ ...query, signal }, scope.generation);
    void readFirstVersion(read, signal).then(data => {
      if (signal.aborted) return;
      assertScope(data, scope);
      if (query.view === "OVERVIEW" && (!data.performance?.attribution?.unassigned || !data.performance.attribution.unknown)) {
        throw new Error("SUPPORT_CONTRACT_MALFORMED:performance.attribution");
      }
      setResult({ query, scope, revision, data });
    }).catch(cause => {
      if (signal.aborted || isSupportSessionExpired(cause)) return;
      failed(cause);
      setResult({ query, scope, revision, error: dataReadError(cause) });
    });
    return () => controller.abort();
  }, [scope, query, revision]);
  const current = result && result.query === query && result.scope === scope ? result : undefined;
  const loading = !!query && !!scope && current?.revision !== revision;
  return { data: current?.data, error: current?.error, loading, retrying: loading && !!current?.error, onRetry: () => setRevision(n => n + 1) };
}

export function useDataSources(scope: SupportAnalyticsResponse | null, groupId: SupportAnalyticsQuery["groupId"],
  period: SupportAnalyticsMonth | undefined, onFailure: (cause: unknown) => void, blockTotals: boolean) {
  const totals = useMemo<SupportAnalyticsQuery>(() => ({
    view: "CUSTOMERS", basis: "CURRENT_CUSTOMER_HISTORY", category: "BOUND", groupId,
    pageNum: 1, pageSize: 1, visiblePaging: 1,
  }), [groupId]);
  const buckets = useMemo<SupportAnalyticsQuery | null>(() => period ? {
    view: "OVERVIEW", basis: "PERIOD_EVENT", from: period.from, to: period.to, currency: "USDT", pageNum: 1, pageSize: 1,
  } : null, [period]);
  const headline = useSummary(blockTotals ? null : scope, totals, onFailure);
  const unattributed = useSummary(scope, buckets, onFailure);
  const optionsFor = useCallback(async (keyword: string, signal: AbortSignal, agentId?: string) => {
    if (!scope) return [];
    const read = async () => {
      const options: M1AgentPickerOption[] = [];
      let expectedVersion: string | undefined;
      for (let pageNum = 1; ; pageNum++) {
        const page = await analytics.query({ view: "AGENTS", basis: "CURRENT_CUSTOMER_HISTORY", groupId, agentId,
          keyword, pageNum, pageSize: 100, visiblePaging: 1, expectedVersion, signal }, scope.generation);
        signal.throwIfAborted();
        assertScope(page, scope);
        if (page.view !== "AGENTS" || page.total === null) throw new Error("SUPPORT_CONTRACT_MALFORMED:analytics.agents");
        // 带 agentId 的名册仍可能包含兼任主管，不能把第一条当作目标账号。
        if (agentId) {
          const match = page.records.find(row => row.accountId === agentId);
          if (match) return [agentOption(match, scope.scopeSummary.groups)];
        } else options.push(...page.records.map(row => agentOption(row, scope.scopeSummary.groups)));
        if (!page.canContinue) return options;
        expectedVersion = page.queryVersion ?? undefined;
      }
    };
    try {
      return await readFirstVersion(read, signal);
    } catch (cause) {
      if (signal.aborted || isSupportSessionExpired(cause)) return [];
      throw new Error(dataReadError(cause));
    }
  }, [scope, groupId]);
  return { headline, unattributed, optionsFor };
}

function exact(value: number | null | undefined): M1MeasuredCount {
  return value == null ? { status: "UNKNOWN" } : { status: "EXACT", value };
}

export function measuredCount(count?: Count, ...coverage: Count["status"][]): M1MeasuredCount {
  if (!count) return exact(null);
  const states = [count.status, ...coverage];
  if (states.every(state => state === "AVAILABLE")) return exact(count.confirmed);
  if (states.includes("FAILED") || states.includes("UNAVAILABLE")) return { status: "UNKNOWN", reason: "资料暂不可用" };
  return { status: count.observed !== null && states.includes("PARTIAL") ? "PARTIAL" : "UNKNOWN", value: count.observed };
}

// 首充分类中还有未知客户时，已核人数只是已数到的部分；不能据此标成精确 0 或画占比。
function firstCount(count?: Count, incomplete = false): M1MeasuredCount {
  if (!incomplete || count?.status !== "AVAILABLE") return measuredCount(count);
  return count.confirmed ? { status: "PARTIAL", value: count.confirmed } : exact(null);
}

export function headlineValues(data?: SupportAnalyticsResponse): M1HeadlineState {
  const current = data?.selectedCurrent;
  const activity = current?.activity;
  return {
    boundCustomers: exact(data?.scopeSummary.bound),
    activeCustomers: activity ? measuredCount(activity.active, activity.status, activity.window.status) : exact(null),
    firstConfirmedCustomers: firstCount(current?.firstConfirmed, !!data?.firstCoverage && data.firstCoverage.status !== "COMPLETE"),
    deviceCount: measuredCount(current?.devices.held),
  };
}

export function measuredMoney(amount?: { confirmed: string | null; observed: string | null; status?: Count["status"] }): M1MeasuredMoney {
  if (amount?.confirmed != null && (!amount.status || amount.status === "AVAILABLE")) return { status: "EXACT", value: amount.confirmed };
  if (amount?.observed != null) return { status: "PARTIAL", value: amount.observed };
  return { status: "UNKNOWN" };
}

export function bucketMoney(amount?: PerformanceTotals["amount"]): M1MeasuredMoney {
  return { ...measuredMoney(amount && { confirmed: amount.value, observed: amount.observed }), currency: "USDT" };
}

function agentOption(row: SupportAnalyticsAgent, groups: Groups): M1AgentPickerOption {
  const { account, displayNameIdentity: identity } = row;
  return {
    id: row.accountId, name: identity?.displayName || row.displayName || `客服 ${row.accountId}`,
    nickname: identity?.alias, username: identity?.account ?? "", groupId: account.groupId,
    groupName: groups.find(group => group.groupId === account.groupId)?.name ?? (account.memberState === "UNGROUPED" ? null : "组名未同步"),
    accountStatus: account.accountState === "ENABLED" ? "ACTIVE" : account.accountState,
  };
}

export function agentRow(row: Agent, groups: Groups, currency: string, month: string): M1AgentRow {
  const { account, current, funds, periodPerformance } = row;
  const { id, accountStatus, ...identity } = agentOption(row, groups);
  const { activity, firstConfirmed, firstNone, firstUnknown } = current;
  const parts = [firstConfirmed, firstNone, firstUnknown];
  const bound = funds.customerCount ?? (parts.every(x => x.status === "AVAILABLE" && x.confirmed !== null)
    ? parts.reduce((n, x) => n + x.confirmed!, 0) : null);
  const added = periodPerformance?.window.month === month ? periodPerformance.newlyBound : undefined;
  const lifetime = current.ownLifetime.find(entry => entry.currency === currency);
  return {
    ...identity, adminId: id, accountStatus: accountStatus!,
    isSupervisor: account.supervisorAccount && account.serviceAccount, needsHandover: account.handoverRequired,
    isDedicatedQualified: account.serviceQualification === "UNKNOWN" ? null : account.serviceQualification === "ENABLED",
    boundCustomers: exact(bound),
    monthlyNewCustomers: added?.status === "COMPLETE" ? exact(added.value) : {
      status: added?.status === "PARTIAL" ? "PARTIAL" : "UNKNOWN", value: added?.observed,
      reason: added?.reasons.includes("SOURCE_INCOMPLETE") ? "本月新增数据还在同步" : "本月新增暂时无法确认",
    },
    active30d: measuredCount(activity.active, activity.status, activity.window.status),
    inactive30d: measuredCount(activity.inactive, activity.status, activity.window.status),
    unknown30d: measuredCount(activity.unknown, activity.status, activity.window.status),
    firstConfirmed: firstCount(firstConfirmed, firstUnknown.confirmed !== 0),
    unconfirmed: firstCount(firstNone, firstUnknown.confirmed !== 0), deviceCount: measuredCount(current.devices.held),
    customerBalance: measuredMoney(fundAmount(funds, "balance", currency)),
    withdrawingAmount: measuredMoney(fundAmount(funds, "processingPrincipal", currency)),
    completedWithdraw: measuredMoney(fundAmount(funds, "successPrincipal", currency)),
    cumulativeDeposit: measuredMoney(lifetime?.deposits), cumulativeDevicePurchase: measuredMoney(lifetime?.purchases),
  };
}

export function financeRow(row: SupportAnalyticsFinanceRow, index: number): M1FinanceRow {
  return {
    id: `${row.customerId}:${row.orderNo}:${row.succeededAt}:${index}`, userId: row.customerId,
    userNo: row.customerNo || m1CustomerCode(row.customerId), customerName: operatorNicknameText(row.nickname ?? ""),
    eventKind: row.kind === "DEVICE_PURCHASE_REFUND" ? "DEVICE_REFUND" : row.kind === "CONSUMPTION" ? "PAID_CONSUME" : row.kind,
    amount: { status: row.amount === null ? "UNKNOWN" : "EXACT", value: row.amount, currency: row.currency },
    orderNo: row.orderNo, succeededAt: row.succeededAt,
  };
}

export function deviceRow(row: SupportAnalyticsDeviceRow): M1DeviceRow {
  const type = row.displayType || row.deviceType;
  const paid = row.acquisition === "PAID_PURCHASE";
  const source = row.acquisition === GIFT_CODE_TRIAL ? GIFT_CODE_TRIAL_NAME
    : row.sourceChannel === "TRIAL" ? (paid ? "试用转正" : "试用来源")
    : row.sourceChannel === "TRADE_IN" ? "以旧换新" : paid ? "付费购买"
    : row.sourceChannel === "ONBOARDING" && type === "MOBILE" ? "手机接入"
    : row.sourceChannel === "ORDER" ? "订单来源" : "未知";
  return {
    id: row.deviceId, userId: row.customerId, userNo: m1CustomerCode(row.customerId), deviceName: row.deviceName?.trim() || "未知",
    deviceType: type === "SHARE" || type === "CLOUD_SHARE" ? "CLOUD_SHARE" : type === "MOBILE" ? "MOBILE"
      : type === "DEVICE" ? "HARDWARE" : type === "SERVER" ? "服务器" : "未知",
    hashrate: { status: row.hashrate === null ? "UNKNOWN" : "EXACT", value: row.hashrate },
    source, activatedAt: row.activatedAt, deactivatedAt: row.deactivatedAt,
    holdingStatus: row.holdingStatus, lifecycleStatus: row.lifecycleStatus, connectionStatus: row.connectionStatus,
  };
}

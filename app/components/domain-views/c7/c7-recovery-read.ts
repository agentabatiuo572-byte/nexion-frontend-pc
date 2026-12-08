import {
  fetchPendingRobotAmbassadorApplications, fetchPendingRobotWithdrawals, fetchRobotAmbassadorApplications,
  fetchRobotBills, fetchRobotDetail, fetchRobotDevices, fetchRobotLogs, fetchRobotOrders, fetchRobotPayoutAccounts,
  fetchRobotPendingCounts, fetchRobots, fetchRobotTeam, fetchRobotTeamTree, fetchRobotWithdrawals,
  type RobotBankCardRequest, type RobotDetail, type RobotPage, type RobotPageQuery, type RobotRef, type RobotStatusResult,
} from "@/lib/admin/robots-api";
import type { C7Original } from "./c7-command";

type Mode = "succeeded" | "retry" | "rejected";
type PageReader<Row> = (query: RobotPageQuery) => Promise<RobotPage<Row>>;
const firstPage = { pageNum: 1, pageSize: 20 };

export async function findC7Record<Row>(read: PageReader<Row>, matches: (row: Row) => boolean, pageSize = 100) {
  for (let pageNum = 1; ; pageNum++) {
    const page = await read({ pageNum, pageSize });
    const row = page.records.find(matches);
    if (row) return { row, pageNum };
    if (pageNum * pageSize >= page.total) return null;
  }
}

export function locateC7RecoveryTarget(original: C7Original, pageSize = 20) {
  const robot = original.targets[0];
  if (!robot) return undefined;
  switch (original.kind) {
    case "DEVICE_DAILY_EARNING":
      return findC7Record(async (query) => (await fetchRobotDevices(robot.userId, query)).page,
        (row) => row.deviceId === original.args.deviceId, pageSize);
    case "ORDER_REFUND":
      return findC7Record((query) => fetchRobotOrders(robot.userId, query),
        (row) => row.orderNo === original.args.orderNo, pageSize);
    case "WITHDRAWAL_ARRIVE":
    case "WITHDRAWAL_RETURN":
      return findC7Record((query) => fetchRobotWithdrawals(robot.userId, query),
        (row) => row.withdrawalNo === original.args.withdrawalNo, pageSize);
  }
}

let onCreateUnmatched: ((commandKey: string) => void) | undefined;

export function registerC7CreateUnmatched(handler: (commandKey: string) => void) {
  onCreateUnmatched = handler;
}

async function readCreatedRobot(original: C7Original<"CREATE">, replayed?: RobotDetail): Promise<"found" | "unmatched" | "failed"> {
  if (replayed) {
    return (await fetchRobotDetail(replayed.userId)).userId === replayed.userId ? "found" : "failed";
  }
  const { nickname, sponsorUserId } = original.args.body;
  // A receipt only carries the state. Match the creation log before trusting a nickname match.
  const found = await findC7Record(async (query) => {
    const page = await fetchRobots({ ...query, keyword: nickname });
    const candidates = page.records.filter((row) => row.nickname === nickname && row.sponsor?.userId === sponsorUserId);
    const matches = await Promise.all(candidates.map(async (robot) => {
      const created = await findC7Record((params) => fetchRobotLogs(robot.userId, params),
        (log) => log.action === "CREATE" && log.commandKey === original.commandKey);
      return created ? robot : null;
    }));
    return { ...page, records: matches.filter((row) => row !== null) };
  }, () => true);
  if (!found) return "unmatched";
  return (await fetchRobotDetail(found.row.userId)).userId === found.row.userId ? "found" : "failed";
}

async function readStatusTargets(original: C7Original<"STATUS">, result?: RobotStatusResult) {
  const ids = new Set(original.targets.map(({ userId }) => userId));
  const request = original.args.body;
  for (const userId of request.userIds ?? []) ids.add(userId);
  if (request.scope === "TREE") {
    ids.add(request.rootUserId);
    // Earlier originals listed the actionable subset separately from the skipped preview rows.
    const preview = original.draft as { already?: RobotRef[] } | undefined;
    for (const { userId } of preview?.already ?? []) ids.add(userId);
    const tree = await fetchRobotTeamTree(request.rootUserId, 7);
    for (const { userId } of tree.nodes) ids.add(userId);
  }
  for (const row of [...result?.succeeded ?? [], ...result?.skipped ?? [], ...result?.failed ?? []]) ids.add(row.userId);
  const targets = await Promise.all([...ids].map(async (id) => (await fetchRobotDetail(id)).userId === id));
  return targets.length > 0 && targets.every(Boolean);
}

/** Read the facts this command affects, independently of the currently mounted tab or its filters. */
export async function readC7CommandData(original: C7Original, mode: Mode, replayed?: unknown, reads?: {
  detail?: Promise<boolean>;
  queue?: Promise<boolean>;
}) {
  if (original.kind === "STATUS") {
    const [targets, queue] = await Promise.all([readStatusTargets(original, replayed as RobotStatusResult | undefined), reads?.queue ?? true]);
    return targets && queue;
  }
  if (original.kind === "CREATE" && mode === "succeeded") {
    const parent = original.args.body.sponsorUserId;
    const [created, queue] = await Promise.all([
      readCreatedRobot(original, replayed as RobotDetail | undefined),
      reads?.queue ?? true,
      parent === undefined ? undefined : fetchRobotTeam(parent),
    ]);
    if (!queue || created === "failed") return false;
    if (created === "unmatched") onCreateUnmatched?.(original.commandKey);
    return true;
  }

  const { userId } = original.targets[0] ?? {};
  if (userId === undefined) return original.kind === "CREATE";
  const detail = reads?.detail ?? fetchRobotDetail(userId).then((row) => row.userId === userId);
  const related = readCommandResource(original, userId, mode);
  const queue = reads?.queue ?? (original.origin.page === "pending" ? readC7PendingLists(original.origin.tab) : true);
  const [hasDetail, hasResource, hasQueue] = await Promise.all([detail, related, queue]);
  return hasDetail && hasResource && hasQueue;
}

export async function readC7PendingLists(tab: "withdrawals" | "ambassadors", includeCounts = true) {
  await Promise.all([
    tab === "withdrawals" ? fetchPendingRobotWithdrawals(firstPage) : fetchPendingRobotAmbassadorApplications(firstPage),
    includeCounts ? fetchRobotPendingCounts() : undefined,
  ]);
  return true;
}

export async function verifyC7BankCardReadback(userId: number, body: RobotBankCardRequest) {
  const { bankCard } = await fetchRobotPayoutAccounts(userId);
  return !!bankCard && bankCard.bankCode === body.bankCode
    && bankCard.accountName === body.accountName && bankCard.accountNo === body.accountNo;
}

async function readCommandResource(original: C7Original, userId: number, mode: Mode) {
  const { kind, args } = original;
  switch (kind) {
    case "BALANCE":
      await fetchRobotBills(userId, { ...firstPage, asset: args.body.asset });
      break;
    case "ORDER_REFUND": {
      const order = await findC7Record((query) => fetchRobotOrders(userId, query), (row) => row.orderNo === args.orderNo);
      return !!order && (mode !== "succeeded" || order.row.status === "REFUNDED");
    }
    case "WITHDRAWAL_ARRIVE":
    case "WITHDRAWAL_RETURN": {
      const withdrawal = await findC7Record((query) => fetchRobotWithdrawals(userId, query), (row) => row.withdrawalNo === args.withdrawalNo);
      return !!withdrawal && (mode !== "succeeded" || withdrawal.row.status === (kind === "WITHDRAWAL_RETURN" ? "RETURNED" : "ARRIVED"));
    }
    case "EARNINGS_BACKFILL":
    case "DEVICES_GRANT":
      await fetchRobotDevices(userId, firstPage);
      break;
    case "DEVICE_DAILY_EARNING":
      return !!await findC7Record(async (query) => (await fetchRobotDevices(userId, query)).page, (row) => row.deviceId === args.deviceId);
    case "PAYOUT_BANK_CARD":
      if (mode === "succeeded" && args.body.bankCode) return verifyC7BankCardReadback(userId, args.body);
      await fetchRobotPayoutAccounts(userId);
      break;
    case "PAYOUT_ADDRESS":
      await fetchRobotPayoutAccounts(userId);
      break;
    case "SPONSOR":
    case "F3_LEG":
      await fetchRobotTeam(userId);
      break;
    case "AMBASSADOR_APPROVE":
    case "AMBASSADOR_REJECT": {
      const applications = await fetchRobotAmbassadorApplications(userId);
      const row = applications.records.find(({ applicationId }) => applicationId === args.applicationId);
      return !!row && (mode !== "succeeded" || row.status === (kind === "AMBASSADOR_APPROVE" ? "APPROVED" : "REJECTED"));
    }
  }
  return true;
}

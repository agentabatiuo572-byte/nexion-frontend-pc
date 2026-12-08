// Local B264 preview. Point the Next BFF at http://127.0.0.1:8157 and sign in as
// bank-new or bank-legacy with any nonempty password. All data stays in this process.
import http from "node:http";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const mockRoot = process.env.NEXION_C7_MOCK_ROOT ?? fileURLToPath(new URL("../../nexion-local/robot-accounts/mock/", import.meta.url));
const { createSession, getSession, deleteSession, buildMeForSession } = await import(pathToFileURL(join(mockRoot, "lib/session-store.mjs")));
const { handleRobotsApi } = await import(pathToFileURL(join(mockRoot, "lib/robots-api.mjs")));

const banks = [
  ["VCB", "Vietcombank"], ["CTG", "VietinBank"], ["BIDV", "BIDV"], ["AGR", "Agribank"],
  ["TCB", "Techcombank"], ["MB", "MB Bank"], ["ACB", "ACB"], ["VPB", "VPBank"],
  ["STB", "Sacombank"], ["TPB", "TPBank"], ["HDB", "HDBank"], ["VIB", "VIB"],
  ["SHB", "SHB"], ["MSB", "MSB"], ["SEAB", "SeABank"], ["OCB", "OCB"], ["EIB", "Eximbank"],
  ["LVB", "LPBank"], ["NAB", "Nam A Bank"], ["BAB", "Bac A Bank"], ["ABB", "ABBANK"],
  ["VCAPB", "BVBank"], ["NCB", "NCB"], ["KLB", "KienlongBank"], ["VAB", "VietABank"],
  ["VIETB", "Vietbank"], ["PGB", "PGBank"], ["SGB", "Saigonbank"], ["SCB", "SCB"],
  ["BVB", "BaoViet Bank"], ["GPB", "GPBank"], ["OJB", "OceanBank"], ["DAB", "DongA Bank"],
  ["YOLO", "VPDirect"], ["SHBVN", "Shinhan Bank"], ["WOO", "Woori Bank"], ["UOB", "UOB"],
  ["HLB", "Hong Leong Bank"], ["CIMB", "CIMB"], ["PBVN", "Public Bank"], ["IVB", "Indovina Bank"], ["VRB", "VRB"],
].map(([code, name]) => ({ code, name }));

const baseSession = {
  adminId: 17, operator: "本地预览", role: "SUPER_ADMIN", roleCode: "SUPER_ADMIN",
  authorities: ["finance_d2_read"], effectiveMenus: ["C", "D", "D2"],
  effectiveMenuNodes: [
    { menuCode: "C", menuName: "用户", sortOrder: 3 },
    { menuCode: "D", menuName: "财务", sortOrder: 4 },
    { menuCode: "D2", menuName: "提现审核", parentCode: "D", routePath: "/finance/withdrawals", sortOrder: 2 },
  ],
};
const at = "2026-12-08T10:00:00+07:00";
const bankPreviewAuthorities = ["finance_d2_withdrawal_approve", "finance_d5_read"];
const bankNew = (session) => session.username === "bank-new";
const previewMe = (session) => buildMeForSession({
  ...baseSession, username: session.username,
  authorities: bankNew(session) ? [...baseSession.authorities, ...bankPreviewAuthorities] : baseSession.authorities,
}, session);

const withdrawalLimits = {
  version: 1, dailyLimitCount: 3, balanceMaxRatio: 1, minUsdt: 10,
  networkConfirmFeeUsd: { trc20: 1, bep20: 1, erc20: 1 },
  networkEnabled: { trc20: true, bep20: true, erc20: true },
  nexFeeOffsetRate: 1, smallAmountThresholdUsd: 50, payoutSlaHours: 24,
  cooldownDays: 0, complianceHoldEnabled: false, currentPhase: "phase1", currentMonth: 1,
  coverageRatio: 1.2, redlinePct: 1, coverageReliable: true,
  sourceByField: {
    dailyLimitCount: "d5", balanceMaxRatio: "d5", minUsdt: "d5", networkConfirmFeeUsd: "d5", networkEnabled: "d5",
    nexFeeOffsetRate: "d5", smallAmountThresholdUsd: "d5", payoutSlaHours: "d5",
    cooldownDays: "phase-h1", complianceHoldEnabled: "phase-h1",
  },
};

function seedBankPreview(session) {
  const { payoutAccountsByUser, withdrawals } = session.data;
  // A legacy card with no pending withdrawals, for the bank-only PUT and readback.
  payoutAccountsByUser.set(80012360, {
    addresses: [], bankCard: { accountName: "Nguyễn  Văn Đức", accountNo: "9704000000008866", effectiveAt: at },
  });
  if (!bankNew(session)) return;

  // Reuse the two bank orders in review, one per robot. Keep the other
  // bank snapshots in history and leave the shared on-chain samples alone.
  const hongLeong = { bankCode: "HLB", bankName: "Hong Leong Bank" };
  const bankSnapshots = {
    W20261206153020: { bankCode: "", bankName: null, feeUsdt: "1.5" },
    W20261207091530: { ...hongLeong, feeUsdt: "1" },
    W20261128093000: { bankCode: "ACCOUNT_ROUTED", bankName: null, feeUsdt: "1" },
  };
  for (const order of withdrawals) {
    const snapshot = bankSnapshots[order.withdrawalNo];
    if (snapshot) Object.assign(order, snapshot, { feeUvt: "0" });
  }
  Object.assign(payoutAccountsByUser.get(80012340).bankCard, hongLeong, { effectiveAt: "2026-12-07T08:00:00+08:00" });
  withdrawals.push({
    withdrawalNo: "W20261206153100", userId: 80012340, rail: "BANK",
    accountName: "WITHDRAW TEST", accountNo: "9704150088426789",
    bankCode: "VCB", bankName: "Vietcombank",
    amountUsdt: "100", feeUsdt: "1", feeUvt: "0", status: "ARRIVED",
    submittedAt: "2026-12-06T15:31:00+08:00", finishedAt: "2026-12-06T16:40:00+08:00",
  });
}

function projectWithdrawalBank(data, withdrawals) {
  if (data?.rail !== "BANK") return;
  const order = withdrawals.find((row) => row.withdrawalNo === data.withdrawalNo);
  if (order?.bankCode !== undefined) Object.assign(data, { bankCode: order.bankCode, bankName: order.bankName });
}

const cases = [
  { no: "WD-BANK-SELECTED", bankCode: "VCB", bankName: "Vietcombank", reasonCode: null },
  { no: "WD-BANK-MISSING", bankCode: "", bankName: null, reasonCode: "BANK_CODE_MISSING" },
  { no: "WD-BANK-ROUTED", bankCode: "", bankName: "ACCOUNT_ROUTED", reasonCode: null },
];
const orders = cases.map(({ no }, index) => ({
  id: index + 1, userId: 76830001 + index, userNo: `U${76830001 + index}`, nickname: "本地样本",
  status: "REVIEW_PENDING", chain: "BANK-VND", asset: "USDT", targetAddress: "****4567", userStatus: "ACTIVE",
  withdrawalNo: no, withdrawalCount24h: 1, createdAt: at, updatedAt: at, riskScore: 12, routingPriority: "LOW", addressVerificationRequired: false,
  amount: 100, fee: 1, networkFeeRate: 0.01, networkFeeMin: 1, networkFeeMax: 5, networkFee: 1,
  penaltyFeeRate: 0, grossFee: 1, nexBurned: 0, nexFeeOffsetRate: 0, feeWaived: 0, actualFee: 1, netReceive: 99,
}));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname;
  const reply = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const ok = (data) => reply(200, { code: 0, data });
  const reject = (status, message) => reply(status, { code: status, message, data: null });
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const rawBuffer = Buffer.concat(chunks);
  let body;
  try { body = rawBuffer.length ? JSON.parse(rawBuffer) : null; }
  catch { return reject(400, "INVALID_JSON"); }

  if (path === "/api/admin/auth/login" && req.method === "POST") {
    if (!["bank-new", "bank-legacy"].includes(body?.username)) return reject(401, "ADMIN_CREDENTIAL_INVALID");
    const session = createSession(body.username);
    session.adminId = baseSession.adminId;
    seedBankPreview(session);
    return ok({ accessToken: session.token, tokenType: "Bearer", session: previewMe(session) });
  }
  const session = getSession(req.headers.authorization?.slice("Bearer ".length));
  if (!session) return reject(401, "ADMIN_AUTH_REQUIRED");
  if (path === "/api/admin/auth/me") return ok(previewMe(session));
  if (path === "/api/admin/auth/logout") { deleteSession(session.token); return ok(null); }
  if (req.method === "GET" && path === "/api/admin/platform/audit/reason-policy") {
    return ok({ minChars: 8, maxChars: 200, sourceKey: "admin.a2.reason_min_chars" });
  }

  const prefix = "/api/admin/users/robots";
  if (path === prefix || path.startsWith(`${prefix}/`)) {
    const subPath = path.slice(prefix.length);
    const selectedBankMode = bankNew(session);
    const bankWrite = req.method === "PUT" && subPath.endsWith("/payout-accounts/bank-card");
    const userId = Number(subPath.split("/")[1]);
    const newBank = bankWrite && selectedBankMode ? banks.find(({ code }) => code === body?.bankCode) : undefined;
    if (bankWrite && selectedBankMode && !newBank) return reject(422, "BANK_CODE_INVALID");
    if (bankWrite && selectedBankMode && !/^[A-Z ]{2,100}$/.test(body?.accountName ?? "")) return reject(422, "ROBOT_PAYOUT_ACCOUNT_INVALID");
    const previousBank = session.data.payoutAccountsByUser.get(userId)?.bankCard;
    const { response } = handleRobotsApi({ session, method: req.method, url, subPath, headers: req.headers, body, rawBuffer });
    const data = response.body.data;
    if (subPath === "/options" && selectedBankMode) data.banks = banks;
    if (newBank && data?.bankCard && previousBank !== session.data.payoutAccountsByUser.get(userId)?.bankCard) {
      const bank = { bankCode: newBank.code, bankName: newBank.name };
      Object.assign(session.data.payoutAccountsByUser.get(userId).bankCard, bank);
      Object.assign(data.bankCard, bank);
      const log = session.data.logsByUser.get(userId)[0];
      if (log.before) Object.assign(log.before, { bankCode: previousBank.bankCode ?? "", bankName: previousBank.bankName ?? null });
      Object.assign(log.after, bank);
    }
    if (data?.bankCard && req.method === "GET" && selectedBankMode) {
      Object.assign(data.bankCard, { bankCode: previousBank.bankCode ?? "", bankName: previousBank.bankName ?? null });
    }
    if (selectedBankMode) {
      const rows = data?.records ?? [data];
      for (const row of rows) projectWithdrawalBank(row, session.data.withdrawals);
    }
    return reply(response.status, response.body);
  }

  if (req.method === "GET" && path === "/api/admin/withdraw/limits" && bankNew(session)) return ok(withdrawalLimits);

  const withdrawals = "/api/admin/finance/withdrawals";
  if (req.method === "GET" && path === withdrawals) {
    const pageNum = Number(url.searchParams.get("pageNum") || 1);
    const pageSize = Number(url.searchParams.get("pageSize") || 10);
    const status = url.searchParams.get("status");
    const rows = orders.filter((row) => !status || row.status === status);
    return ok({ total: rows.length, pageNum, pageSize, records: rows.slice((pageNum - 1) * pageSize, pageNum * pageSize) });
  }
  if (path.startsWith(`${withdrawals}/`)) {
    const [no, child] = path.slice(withdrawals.length + 1).split("/");
    const order = orders.find((row) => row.withdrawalNo === no);
    const bankCase = cases.find((row) => row.no === no);
    if (order && req.method === "POST" && child === "review") {
      if (!bankNew(session)) return reject(403, "ADMIN_PERMISSION_DENIED");
      if (body?.action !== "APPROVE") return reject(422, "PREVIEW_ROUTE_NOT_FOUND");
      // Let the confirmation open, but never dispatch a payment from this preview.
      return reject(422, bankCase.reasonCode ?? "BANK_PAYOUT_APPROVAL_SNAPSHOT_UNAVAILABLE");
    }
    if (order && req.method === "GET" && !child) return ok(order);
    if (order && req.method === "GET" && child === "bank") {
      const { bankCode, bankName, reasonCode } = bankCase;
      return ok({
        withdrawalNo: no, provider: "HDPAY", state: "READY", version: 0, canRequery: false,
        quote: { bankCode, bankName, maskedAccount: order.targetAddress, amountVnd: 2475000, rateVnd: 25000, feeUsdt: 1, netUsdt: 99 },
        beneficiaryEligibility: { canWithdraw: reasonCode === null, reasonCode },
      });
    }
  }
  return reject(404, "PREVIEW_ROUTE_NOT_FOUND");
});
const port = Number(process.env.BANK_CODE_PREVIEW_PORT ?? 8157);
server.listen(port, "127.0.0.1", () => console.log(`Bank code fixture ready on ${port}`));

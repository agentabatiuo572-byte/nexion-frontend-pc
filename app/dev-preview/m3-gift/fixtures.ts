import type {
  M3GiftAttemptRecord,
  M3GiftClaimRecord,
  M3GiftClaimRewards,
} from "@/app/components/domain-views/m-tabs/m3-gift-codes";

/**
 * 仅用于 /dev-preview/m3-gift 开发样张，严禁在业务组件中引用。
 * 样本数据严格自洽：
 * 1. 所有领取单号与批次号均为真实长度（GC- + 32 位十六进制），实例编号为 GCT- + 领取单号。
 * 2. 同一批次号对应的奖励配置完全一致。
 * 3. 兑换记录与最近兑换失败均按时间严格倒序，失败记录均在最近 30 天内。
 * 4. 所有「兑换锁定中」样例在 1 小时内有 10 次计错，第 10 次起锁定 1 小时。
 */

export const FIXTURE_EVALUATED_AT = "2026-12-15T16:52:00+08:00";
export const FIXTURE_LOCKED_UNTIL = "2026-12-15T17:42:00+08:00";
export const FIXTURE_LOCKED_CROSS_DAY = "2026-12-16T00:15:00+08:00";
export const CROSS_DAY_EVALUATED_AT = "2026-12-15T23:25:00+08:00";
export const CROSS_YEAR_EVALUATED_AT = "2027-01-05T10:30:00+08:00";
export const FIXTURE_NET_ERROR = "网络连接失败，请检查网络后重试。";

export const BATCH_IDS = {
  comboA: "GC-a14b8e20f6c349d2817e5b0a3c6d92f1",
  trialS100_7d: "GC-b27c4f19e8a540d3961b2e7c4a8d05e2",
  usdt100: "GC-c39d7a51b4e248f6a0c8d1e3b5f724a3",
  trialS300_30d: "GC-d41e9b62c7f345a8b2d0e4f6a9c137b4",
  usdt10: "GC-e52f0c73d8a441b9c3e1f5a7b0d248c5",
  uvt150Tickets5: "GC-f63a1d84e9b542cad4f2a6b8c1e359d6",
  usdt50Uvt200: "GC-174b2e95f0c643dbe5a3b7c9d2f460e7",
} as const;

export const PEAK_CLAIMS: readonly M3GiftClaimRecord[] = [
  {
    claimNo: "GC-7d2f9a4c1e8b43a6b0c5d9e2f4a71b38",
    claimedAt: "2026-12-14T20:31:00+08:00",
    maskedCode: "K7QM****************R2PX",
    batchId: BATCH_IDS.comboA,
    rewards: {
      usdt: { amount: "25.500000", status: "CREDITED" },
      uvt: { amount: "300.00", status: "CREDITED" },
      tickets: { granted: 3, used: 1 },
    },
  },
  {
    claimNo: "GC-c41e0b9d7a2f4e85b3d6a1f08e92c7d4",
    claimedAt: "2026-12-08T21:04:00+08:00",
    maskedCode: "T4WN****************8HKD",
    batchId: BATCH_IDS.trialS100_7d,
    rewards: {
      trialDevice: {
        productName: "S100",
        instanceNo: "GCT-GC-c41e0b9d7a2f4e85b3d6a1f08e92c7d4",
        state: "ACTIVE",
        plannedEndAt: "2026-12-15T21:04:00+08:00",
      },
    },
  },
  {
    claimNo: "GC-5b8e3f1a9c6d42e0a7f4b2c9d1e63a85",
    claimedAt: "2026-12-02T10:15:00+08:00",
    maskedCode: "M9XC****************4FJT",
    batchId: BATCH_IDS.usdt100,
    enteredReviewAtClaim: true,
    rewards: {
      usdt: { amount: "100", status: "RELEASED" },
    },
  },
  {
    claimNo: "GC-e2a9d6c3b0f74185a9c2e7d4b6f01a39",
    claimedAt: "2026-11-20T14:40:00+08:00",
    maskedCode: "P2HV****************Q7KN",
    batchId: BATCH_IDS.trialS300_30d,
    rewards: {
      trialDevice: {
        productName: "S300",
        instanceNo: "GCT-GC-e2a9d6c3b0f74185a9c2e7d4b6f01a39",
        state: "ENDED",
        plannedEndAt: "2026-12-20T14:40:00+08:00",
        endedAt: "2026-11-27T09:12:00+08:00",
        endReason: "USER_STOPPED",
      },
    },
  },
  {
    claimNo: "GC-9f1c7e4a2d8b46c3a0e5f9b7d2c18e64",
    claimedAt: "2026-11-03T19:22:00+08:00",
    maskedCode: "W6RD****************J3KA",
    batchId: BATCH_IDS.trialS100_7d,
    rewards: {
      trialDevice: {
        productName: "S100",
        instanceNo: "GCT-GC-9f1c7e4a2d8b46c3a0e5f9b7d2c18e64",
        state: "ENDED",
        plannedEndAt: "2026-11-10T19:22:00+08:00",
        endedAt: "2026-11-10T19:22:00+08:00",
        endReason: "EXPIRED",
      },
    },
  },
];

/** 含「待审核」与「两币同一次领取时待审核」及「已用 0 张」的补充样本。 */
export const PENDING_REVIEW_CLAIMS: readonly M3GiftClaimRecord[] = [
  {
    claimNo: "GC-3a8d5f1c7e2b49a48d6f0c1e9b3a72d5",
    claimedAt: "2026-12-15T15:20:00+08:00",
    maskedCode: "Q8VN****************6WRC",
    batchId: BATCH_IDS.usdt50Uvt200,
    enteredReviewAtClaim: true,
    rewards: {
      usdt: { amount: "50", status: "PENDING_REVIEW" },
      uvt: { amount: "200", status: "PENDING_REVIEW" },
    },
  },
  {
    claimNo: "GC-6f2c9d4e8a1b43f79e5a2c8d0b4f16e8",
    claimedAt: "2026-12-14T18:05:00+08:00",
    maskedCode: "N3KP****************5YHT",
    batchId: BATCH_IDS.comboA,
    rewards: {
      usdt: { amount: "25.500000", status: "CREDITED" },
      uvt: { amount: "300.00", status: "CREDITED" },
      tickets: { granted: 3, used: 0 },
    },
  },
  // 跨日锁样张读取时，21:04 到期的试用已收回。
  {
    ...PEAK_CLAIMS[1],
    rewards: {
      trialDevice: {
        ...PEAK_CLAIMS[1].rewards.trialDevice!,
        state: "ENDED",
        endedAt: PEAK_CLAIMS[1].rewards.trialDevice!.plannedEndAt,
        endReason: "EXPIRED",
      },
    },
  },
  ...PEAK_CLAIMS.slice(2, 4),
];

/** 第 2 页（共 23 笔中的第 21–23 笔），严格倒序且同批次奖励一致。 */
export const PAGE2_CLAIMS: readonly M3GiftClaimRecord[] = [
  {
    claimNo: "GC-1a6f3c9e7b2d45f8a0c4e6b9d3f72a15",
    claimedAt: "2026-08-21T09:40:00+08:00",
    maskedCode: "H8DZ****************N5QR",
    batchId: BATCH_IDS.usdt10,
    rewards: {
      usdt: { amount: "10", status: "CREDITED" },
    },
  },
  {
    claimNo: "GC-8c3b1e7f5a9d42c6b0e8f3a1d7c95b24",
    claimedAt: "2026-08-02T18:12:00+08:00",
    maskedCode: "F3YK****************2WMB",
    batchId: BATCH_IDS.uvt150Tickets5,
    rewards: {
      uvt: { amount: "150", status: "CREDITED" },
      tickets: { granted: 5, used: 5 },
    },
  },
  {
    claimNo: "GC-4e9a2d6c8f1b47e3a5c0d9b2f6e81c37",
    claimedAt: "2026-07-15T11:27:00+08:00",
    maskedCode: "B7TS****************X9GE",
    batchId: BATCH_IDS.trialS100_7d,
    rewards: {
      trialDevice: {
        productName: "S100",
        instanceNo: "GCT-GC-4e9a2d6c8f1b47e3a5c0d9b2f6e81c37",
        state: "ENDED",
        plannedEndAt: "2026-07-22T11:27:00+08:00",
        endedAt: "2026-07-22T11:27:00+08:00",
        endReason: "EXPIRED",
      },
    },
  },
];

/** 供 23 笔样例交互切回第 1 页时使用的前 20 笔（与 PAGE2_CLAIMS 严格衔接、倒序、同批次奖励一致）。 */
const MIDDLE_15_CLAIMS: readonly M3GiftClaimRecord[] = Array.from({ length: 15 }, (_, index): M3GiftClaimRecord => {
  const seq = (index + 1).toString(16).padStart(2, "0");
  const codeChar = "23456789ABCDEFG"[index];
  const claimNo = `GC-2026${seq}a4c1e8b43a6b0c5d9e2f4a71${seq}`;
  const isUsdt = index % 2 === 0;
  const day = String(30 - index).padStart(2, "0");
  const month = index < 10 ? "10" : "09";
  const batchId = isUsdt ? BATCH_IDS.usdt10 : BATCH_IDS.uvt150Tickets5;
  const rewards: M3GiftClaimRewards = isUsdt
    ? { usdt: { amount: "10", status: "CREDITED" } }
    : { uvt: { amount: "150", status: "CREDITED" }, tickets: { granted: 5, used: 5 } };
  return {
    claimNo,
    claimedAt: `2026-${month}-${day}T15:${String(45 - index * 2).padStart(2, "0")}:00+08:00`,
    maskedCode: `C7${codeChar}M****************R8${codeChar}K`,
    batchId,
    rewards,
  };
});

export const ALL_23_CLAIMS: readonly M3GiftClaimRecord[] = [
  ...PEAK_CLAIMS,
  ...MIDDLE_15_CLAIMS,
  ...PAGE2_CLAIMS,
];

/**
 * 正锁着（高峰主态 / 兑换记录失败 / 重试中 / 复制态）：
 * 16:22–16:42 一小时内共 10 次计错（第 10 次在 16:42 触发 1 小时锁至 17:42），
 * 16:51 锁定期间再次尝试被拒但不延长解锁时间；另附更早几条代表性失败原因，共 15 条，严格倒序。
 */
export const ATTEMPTS_LOCKED_PEAK: readonly M3GiftAttemptRecord[] = [
  { id: "att-101", attemptedAt: "2026-12-15T16:51:00+08:00", category: "RATE_LIMITED" },
  { id: "att-102", attemptedAt: "2026-12-15T16:42:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-103", attemptedAt: "2026-12-15T16:40:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-104", attemptedAt: "2026-12-15T16:38:00+08:00", category: "CODE_VOIDED" },
  { id: "att-105", attemptedAt: "2026-12-15T16:36:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-106", attemptedAt: "2026-12-15T16:34:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-107", attemptedAt: "2026-12-15T16:31:00+08:00", category: "ALREADY_CLAIMED_BY_OTHER" },
  { id: "att-108", attemptedAt: "2026-12-15T16:29:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-109", attemptedAt: "2026-12-15T16:27:00+08:00", category: "CODE_EXPIRED" },
  { id: "att-110", attemptedAt: "2026-12-15T16:25:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-111", attemptedAt: "2026-12-15T16:22:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-112", attemptedAt: "2026-12-13T11:05:00+08:00", category: "USER_BATCH_LIMIT_EXCEEDED" },
  { id: "att-113", attemptedAt: "2026-12-09T08:47:00+08:00", category: "DEVICE_SLOT_FULL" },
  { id: "att-114", attemptedAt: "2026-12-01T22:16:00+08:00", category: "ACCOUNT_INELIGIBLE" },
  { id: "att-115", attemptedAt: "2026-11-22T13:30:00+08:00", category: "OTHER" },
];

/** 23:06–23:15 计错 10 次，23:16 锁内再试，仍在次日 00:15 解锁。 */
export const ATTEMPTS_LOCKED_CROSS_DAY = ATTEMPTS_LOCKED_PEAK.map((attempt, index) =>
  index < 11 ? { ...attempt, attemptedAt: `2026-12-15T23:${String(16 - index).padStart(2, "0")}:00+08:00` } : attempt,
);

/** 没兑换过 · 正锁着：16:28–16:42 一小时内 10 次计错触发 17:42 解锁 + 16:51 锁定期间再试，共 11 条。 */
export const ATTEMPTS_EMPTY_LOCKED: readonly M3GiftAttemptRecord[] = [
  { id: "att-201", attemptedAt: "2026-12-15T16:51:00+08:00", category: "RATE_LIMITED" },
  { id: "att-202", attemptedAt: "2026-12-15T16:42:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-203", attemptedAt: "2026-12-15T16:40:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-204", attemptedAt: "2026-12-15T16:39:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-205", attemptedAt: "2026-12-15T16:37:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-206", attemptedAt: "2026-12-15T16:36:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-207", attemptedAt: "2026-12-15T16:35:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-208", attemptedAt: "2026-12-15T16:33:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-209", attemptedAt: "2026-12-15T16:31:00+08:00", category: "ALREADY_CLAIMED_BY_OTHER" },
  { id: "att-210", attemptedAt: "2026-12-15T16:30:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-211", attemptedAt: "2026-12-15T16:28:00+08:00", category: "CODE_EXPIRED" },
];

/** 未锁常规样本（用于 page2 与收起态右栏）：不含无前置计错的锁定行，严格倒序。 */
export const ATTEMPTS_UNLOCKED_SHORT: readonly M3GiftAttemptRecord[] = [
  { id: "att-301", attemptedAt: "2026-12-13T11:05:00+08:00", category: "USER_BATCH_LIMIT_EXCEEDED" },
  { id: "att-302", attemptedAt: "2026-12-09T08:47:00+08:00", category: "DEVICE_SLOT_FULL" },
  { id: "att-303", attemptedAt: "2026-12-01T22:16:00+08:00", category: "ACCOUNT_INELIGIBLE" },
  { id: "att-304", attemptedAt: "2026-11-22T13:30:00+08:00", category: "OTHER" },
];

/**
 * 已解锁 · 失败满 20 条（覆盖全部 12 类 + OTHER）：
 * 14:15–14:31 一小时内 10 次计错触发 15:31 解锁，14:52 期间再试一次；
 * 当前 16:52 锁已过期（lockedUntil = null），历史记录保留在列表内，满 20 条。
 */
export const ATTEMPTS_UNLOCKED_CAP: readonly M3GiftAttemptRecord[] = [
  { id: "att-401", attemptedAt: "2026-12-15T14:52:00+08:00", category: "RATE_LIMITED" },
  { id: "att-402", attemptedAt: "2026-12-15T14:31:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-403", attemptedAt: "2026-12-15T14:30:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-404", attemptedAt: "2026-12-15T14:28:00+08:00", category: "ALREADY_CLAIMED_BY_OTHER" },
  { id: "att-405", attemptedAt: "2026-12-15T14:26:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-406", attemptedAt: "2026-12-15T14:25:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-407", attemptedAt: "2026-12-15T14:22:00+08:00", category: "CODE_EXPIRED" },
  { id: "att-408", attemptedAt: "2026-12-15T14:20:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-409", attemptedAt: "2026-12-15T14:19:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-410", attemptedAt: "2026-12-15T14:17:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-411", attemptedAt: "2026-12-15T14:15:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-412", attemptedAt: "2026-12-14T20:40:00+08:00", category: "SELF_ALREADY_CLAIMED" },
  { id: "att-413", attemptedAt: "2026-12-12T09:03:00+08:00", category: "CODE_NOT_YET_ACTIVE" },
  { id: "att-414", attemptedAt: "2026-12-11T15:44:00+08:00", category: "FEATURE_PAUSED" },
  { id: "att-415", attemptedAt: "2026-12-10T21:18:00+08:00", category: "TRIAL_DEVICE_UNAVAILABLE" },
  { id: "att-416", attemptedAt: "2026-12-09T08:47:00+08:00", category: "DEVICE_SLOT_FULL" },
  { id: "att-417", attemptedAt: "2026-12-06T10:31:00+08:00", category: "USER_BATCH_LIMIT_EXCEEDED" },
  { id: "att-418", attemptedAt: "2026-12-03T19:55:00+08:00", category: "CODE_VOIDED" },
  { id: "att-419", attemptedAt: "2026-12-01T22:16:00+08:00", category: "ACCOUNT_INELIGIBLE" },
  { id: "att-420", attemptedAt: "2026-11-28T13:30:00+08:00", category: "OTHER" },
];

/** 跨年样例（读取时刻 2027-01-05）：兑换记录含当年当日、当年跨日及上一年记录，验证跨年时间只在日期与时刻间折行（R06）。 */
export const CROSS_YEAR_CLAIMS: readonly M3GiftClaimRecord[] = [
  {
    claimNo: "GC-9a4e1c7b2d8f40a39e5c1b7d3f8a20e1",
    claimedAt: "2027-01-05T09:15:00+08:00",
    maskedCode: "V4KP****************9MTR",
    batchId: BATCH_IDS.comboA,
    rewards: {
      usdt: { amount: "25.500000", status: "CREDITED" },
      uvt: { amount: "300.00", status: "CREDITED" },
      tickets: { granted: 3, used: 1 },
    },
  },
  {
    claimNo: "GC-6c2d8f4a1e9b47c58a3f0d2e6b9c41f2",
    claimedAt: "2027-01-02T14:20:00+08:00",
    maskedCode: "R8NJ****************3HXD",
    batchId: BATCH_IDS.trialS100_7d,
    rewards: {
      trialDevice: {
        productName: "S100",
        instanceNo: "GCT-GC-6c2d8f4a1e9b47c58a3f0d2e6b9c41f2",
        state: "ACTIVE",
        plannedEndAt: "2027-01-09T14:20:00+08:00",
      },
    },
  },
  {
    claimNo: "GC-2b7f4a9c6e1d48e39b5a0c7f2d8e63a4",
    claimedAt: "2026-12-28T20:31:00+08:00",
    maskedCode: "K7QM****************R2PX",
    batchId: BATCH_IDS.usdt100,
    enteredReviewAtClaim: true,
    rewards: {
      usdt: { amount: "100", status: "RELEASED" },
    },
  },
  {
    claimNo: "GC-4f8a2c6e9b1d43a78c5e0f2b9d6a14c8",
    claimedAt: "2026-12-10T14:40:00+08:00",
    maskedCode: "P2HV****************Q7KN",
    batchId: BATCH_IDS.trialS300_30d,
    rewards: {
      trialDevice: {
        productName: "S300",
        instanceNo: "GCT-GC-4f8a2c6e9b1d43a78c5e0f2b9d6a14c8",
        state: "ENDED",
        plannedEndAt: "2027-01-09T14:40:00+08:00",
        endedAt: "2026-12-22T09:12:00+08:00",
        endReason: "USER_STOPPED",
      },
    },
  },
  {
    claimNo: "GC-8d3b5e1f7a2c49d6a0b4e8f1c3d792e5",
    claimedAt: "2026-11-18T19:22:00+08:00",
    maskedCode: "W6RD****************J3KA",
    batchId: BATCH_IDS.trialS100_7d,
    rewards: {
      trialDevice: {
        productName: "S100",
        instanceNo: "GCT-GC-8d3b5e1f7a2c49d6a0b4e8f1c3d792e5",
        state: "ENDED",
        plannedEndAt: "2026-11-25T19:22:00+08:00",
        endedAt: "2026-11-25T19:22:00+08:00",
        endReason: "EXPIRED",
      },
    },
  },
];

/** 跨年样例失败记录（最近 30 天内，含 2027-01 与 2026-12 记录，严格倒序）。 */
export const ATTEMPTS_CROSS_YEAR: readonly M3GiftAttemptRecord[] = [
  { id: "att-501", attemptedAt: "2027-01-05T09:42:00+08:00", category: "CODE_NOT_FOUND" },
  { id: "att-502", attemptedAt: "2027-01-03T18:15:00+08:00", category: "CODE_EXPIRED" },
  { id: "att-503", attemptedAt: "2026-12-30T22:22:00+08:00", category: "ALREADY_CLAIMED_BY_OTHER" },
  { id: "att-504", attemptedAt: "2026-12-28T16:40:00+08:00", category: "USER_BATCH_LIMIT_EXCEEDED" },
  { id: "att-505", attemptedAt: "2026-12-19T11:05:00+08:00", category: "DEVICE_SLOT_FULL" },
  { id: "att-506", attemptedAt: "2026-12-11T08:47:00+08:00", category: "ACCOUNT_INELIGIBLE" },
];

const effectiveAt = "2026-12-01T08:00:00+08:00";
const asOf = "2026-12-04T12:00:00+08:00";
const rewards = { "newcomer.usdt": "2.5", "newcomer.nex": "8", "inviter.nex": "5" };

function settlement(settlementNo, invitedUserId, legs, createdAt, manual = false) {
  return {
    settlementNo, invitedUserId, inviterUserId: legs === "NEWCOMER" ? null : invitedUserId - 1000, legs, createdAt,
    newcomerUsdt: legs === "INVITER" ? 0 : Number(rewards["newcomer.usdt"]),
    newcomerNex: legs === "INVITER" ? 0 : Number(rewards["newcomer.nex"]),
    inviterNex: legs === "NEWCOMER" ? 0 : Number(rewards["inviter.nex"]),
    status: "SETTLED",
    trigger: manual ? "MANUAL" : "AUTO",
    frozenCount: legs === "INVITER" ? 0 : 1,
    // Real manual-row values from the backend acceptance walk (accept2), kept as long-value samples.
    proposerName: manual ? "Walkthrough · Growth Ops" : null,
    proposerAccount: manual ? "walk_growth" : null,
    approverName: manual ? "Local Backup Admin" : null,
    approverAccount: manual ? "ops_backup" : null,
  };
}

function overview(version, delays, automatic, firstPurchase, recentSettlements, counts) {
  return {
    version, effectiveAt, enabled: true, rewardSnapshotHash: String(version).repeat(64),
    params: {
      ...rewards, enabled: true, "autoSettle.enabled": automatic, "newcomer.lockMode": "direct",
      "newcomer.delayHours": delays.newcomer, "inviter.delayHours": delays.inviter,
    },
    effectiveRewards: rewards, rhythmMonth: 1, newcomerMultiplier: 1, inviterMultiplier: 1,
    ...counts, blockedByK2: 0, recentSettlements,
    settlementPageSize: 20, settlementHasMore: false, settlementNextCursor: "",
    autoSettle: {
      minAgeHours: 24, pendingObserving: 0,
      lastRun: automatic ? { at: asOf, status: "COMPLETED", reason: null, settled: 1, skipped: 0 } : null,
    },
    freezeGiftOnRegistration: firstPurchase,
    source: "nx_user.sponsor_user_id", settlementMode: "REAL_WALLET_LEDGER",
  };
}

const sameTime = [
  settlement("H8-BOTH-51001", 51001, "BOTH", "2026-12-04T11:58:00+08:00"),
  settlement("H8-BOTH-51002", 51002, "BOTH", "2026-12-04T10:00:00+08:00"),
  settlement("H8-BOTH-51003", 51003, "BOTH", "2026-12-04T09:00:00+08:00", true),
];
const split = [
  settlement("H8-GIFT-52001", 52001, "NEWCOMER", "2026-12-04T11:30:00+08:00"),
  settlement("H8-INVITE-52002", 52002, "INVITER", "2026-12-04T11:00:00+08:00"),
  settlement("H8-GIFT-52002", 52002, "NEWCOMER", "2026-12-04T09:00:00+08:00"),
  settlement("H8-BOTH-52003", 52003, "BOTH", "2026-12-03T12:00:00+08:00", true),
];

export const h8TimingOverviews = {
  default: overview(4, { newcomer: 0, inviter: 0 }, true, true, sameTime, {
    pending: 4, settled: 3, legs: {
      newcomer: { pending: 4, waiting: 0, settled: 3 },
      inviter: { pending: 3, waiting: 0, settled: 3 },
    },
  }),
  split: overview(5, { newcomer: 0, inviter: 2 }, true, true, split, {
    pending: 4, settled: 3, legs: {
      newcomer: { pending: 3, waiting: 0, settled: 3 },
      inviter: { pending: 3, waiting: 2, settled: 2 },
    },
  }),
  "manual-24h": overview(6, { newcomer: 24, inviter: 24 }, false, false, sameTime.map(row => ({
    ...row,
    // The first row is the longest sample: a 24-character English full name and a 32-character login.
    trigger: "MANUAL", proposerName: row.invitedUserId === 51001 ? "Alexandra Montgomery-Lee" : "Walkthrough · Growth Ops",
    proposerAccount: row.invitedUserId === 51001 ? "ops.settlement.reviewer.backup01" : "walk_growth",
    approverName: "Local Backup Admin", approverAccount: "ops_backup",
  })), {
    pending: 4, settled: 3, legs: {
      newcomer: { pending: 4, waiting: 3, settled: 3 },
      inviter: { pending: 3, waiting: 2, settled: 3 },
    },
  }),
};

const readableNewcomer = {
  effectiveAt, configReady: true, walletPresent: true, riskBlocked: false,
  freezeGift: true, newcomerSettled: true, willFreeze: false,
};

export const h8SplitEligibility = {
  // The inviter reward is still waiting for automatic payment, but manual approval can settle it now.
  52001: {
    ...readableNewcomer, invitedUserId: 52001, registeredAt: "2026-12-04T11:29:00+08:00",
    settled: false, inviterSettled: false, legsToSettle: ["INVITER"], giftSettlementNo: "H8-GIFT-52001",
    eligible: true, releasePossible: false, firstPaidOrder: false, frozenGiftCount: 1, reason: "ELIGIBLE",
  },
  52002: {
    ...readableNewcomer, invitedUserId: 52002, registeredAt: "2026-12-04T08:59:00+08:00",
    riskBlocked: null,
    settled: true, inviterSettled: true, legsToSettle: [], giftSettlementNo: "H8-GIFT-52002",
    eligible: false, releasePossible: true, firstPaidOrder: true, frozenGiftCount: 1, reason: "ALREADY_SETTLED_GIFT_RELEASABLE",
  },
  // Nothing settled yet; the newcomer gift will be frozen until the first paid order.
  52004: {
    ...readableNewcomer, invitedUserId: 52004, registeredAt: "2026-12-04T11:40:00+08:00",
    newcomerSettled: false, willFreeze: true,
    settled: false, inviterSettled: false, legsToSettle: ["NEWCOMER", "INVITER"], giftSettlementNo: null,
    eligible: true, releasePossible: false, firstPaidOrder: false, frozenGiftCount: 0, reason: "ELIGIBLE",
  },
  // This inviter was active when the reward was paid and has since been disabled.
  52003: {
    ...readableNewcomer, invitedUserId: 52003, registeredAt: "2026-12-03T08:59:00+08:00",
    riskBlocked: null,
    settled: true, inviterSettled: true, legsToSettle: [], giftSettlementNo: "H8-BOTH-52003",
    eligible: false, releasePossible: false, firstPaidOrder: false, frozenGiftCount: 1, reason: "ALREADY_SETTLED",
  },
};

/** Install before opening the H8 page in a local Playwright preview. */
export async function installH8TimingPreview(page, scenario = "default") {
  if (!Object.hasOwn(h8TimingOverviews, scenario)) throw new Error(`Unknown H8 preview: ${scenario}`);
  const overview = h8TimingOverviews[scenario];
  await page.route(/\/api\/admin\/growth\/referral-rewards(?:\/[^?]*)?(?:\?.*)?$/, async route => {
    const request = route.request();
    if (request.method() !== "GET") return route.fulfill({ status: 403, json: { code: 403, message: "ACCESS_DENIED" } });
    const url = new URL(request.url());
    if (url.pathname.endsWith("/settlements/eligibility")) {
      const invitedUserId = Number(url.searchParams.get("invitedUserId"));
      const history = scenario !== "split" ? overview.recentSettlements.find(row => row.invitedUserId === invitedUserId && row.legs === "BOTH") : undefined;
      const settledEligibility = history && {
        ...readableNewcomer, invitedUserId, registeredAt: "2026-12-03T08:00:00+08:00", riskBlocked: null,
        settled: true, inviterSettled: true, legsToSettle: [], giftSettlementNo: history.settlementNo,
        eligible: false, releasePossible: false, firstPaidOrder: false, frozenGiftCount: history.frozenCount, reason: "ALREADY_SETTLED",
      };
      const data = (scenario === "split" ? h8SplitEligibility[invitedUserId] : settledEligibility) ?? {
        invitedUserId, effectiveAt, configReady: true, registeredAt: null, walletPresent: null, settled: null,
        freezeGift: null, frozenGiftCount: null, firstPaidOrder: null, riskBlocked: null,
        eligible: false, willFreeze: false, releasePossible: false, reason: "USER_NOT_FOUND",
        newcomerSettled: null, inviterSettled: null, legsToSettle: [], giftSettlementNo: null,
      };
      return route.fulfill({ json: { code: 0, data } });
    }
    return route.fulfill({ json: { code: 0, data: overview } });
  });
  await page.route(/\/api\/admin\/platform\/audit\/operations(?:\?.*)?$/, route => {
    const request = route.request();
    if (request.method() === "POST" && request.postDataJSON()?.sourceDomain === "H8") {
      return route.fulfill({ status: 403, json: { code: 403, message: "ACCESS_DENIED" } });
    }
    return route.fallback();
  });
}

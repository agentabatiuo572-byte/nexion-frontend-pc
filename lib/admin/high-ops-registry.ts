import { fConfigBatchTargetType } from "./f-config-batch";
import { accountAvatarFields } from "./account-avatar-contract.ts";
import type { E2YieldComparison } from "./e2-onboarding-yield-contract";
export type DomainCode = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J" | "K" | "L" | "M";

export interface ReplayCommand {
  domain: string;
  op: string;
  params: Record<string, unknown>;
}
export interface LockTarget {
  domain: string;
  type: string;
  id: string;
}
export interface HighOpDef {
  op: string;
  domain: DomainCode;
  action: string;
  amplifies: boolean;
  type: "fund" | "param" | "acct" | "sos";
  gateLabel: string;
  targetType: string; // 锁目标 type
  buildCommand: (ctx: Record<string, unknown>) => ReplayCommand;
  buildTarget: (ctx: Record<string, unknown>) => LockTarget;
  buildTargets?: (ctx: Record<string, unknown>) => LockTarget[]; // 多锁(batch_kill/emergency_block 用)
}

function canonicalE1SkuParams(ctx: Record<string, unknown>): Record<string, unknown> {
  const {
    dailyEarnNEX, phoneDailyEarnNEX, unlock, sold: _sold, seriesLocked: _seriesLocked,
    seriesCode, taglineTranslations,
    updatedAt,
    // 媒体预览链接是带时效的预签名 URL,每次拉目录都会重新续签 —— 它既不是运营编辑的商品属性
    // (后端认 assetId / objectKey,展示时按 assetId 重新签发),又会让「业务输入一字未改的重试」
    // 变成另一个 payload:后端幂等是 payload-bound,同命令号 + 变了的 URL = 409「内容已变化」。
    // ⚠ 待后端仓到位后确认:A2 replay 的 SKU upsert 对「缺该列」是跳过还是置 null —— 若是后者
    //   且前台直读该列,需改为由后端按 assetId 回填(见 docs/changes 记档)。
    imagePreviewUrl: _imagePreviewUrl,
    monthlyTargetUsdt, monthlyTargetBandPct, clearMonthlyTarget,
    derivedDailyEarnUsdt: _derivedDailyEarnUsdt,
    derivedShareYieldMinPct: _derivedShareYieldMinPct,
    derivedShareYieldMaxPct: _derivedShareYieldMaxPct,
    purchaseQuotaHeld: _purchaseQuotaHeld,
    purchaseQuotaRemaining: _purchaseQuotaRemaining,
    ...rest
  } = ctx;
  const hasTarget = monthlyTargetUsdt != null;
  return {
    ...rest,
    seriesCode,
    ...(taglineTranslations === undefined ? {} : { taglineTranslations }),
    monthlyTargetUsdt, monthlyTargetBandPct, clearMonthlyTarget: clearMonthlyTarget === true ? true : undefined,
    dailyEarn: hasTarget ? undefined : ctx.dailyEarn,
    shareYieldMin: hasTarget ? undefined : ctx.shareYieldMin,
    shareYieldMax: hasTarget ? undefined : ctx.shareYieldMax,
    dailyEarnNex: dailyEarnNEX,
    phoneDailyEarnNex: phoneDailyEarnNEX,
    unlockPhase: unlock,
    expectedUpdatedAt: updatedAt,
    // 内部兼容列不能通过库存编辑重置；新建仍沿用既有默认值。
    generation: ctx.generation ?? 1,
  };
}

const E6_ONBOARDING_YIELD_SKU: HighOpDef = {
  op: "e6_onboarding_yield_sku",
  domain: "E",
  action: "更换引导对比商品",
  amplifies: false,
  type: "param",
  gateLabel: "另一位有批准权限和手机算力配置查看权限的管理员",
  targetType: "onboarding_yield_comparison",
  buildCommand: ({ configKey, productNo, expectedRevision }) => ({
    domain: "E", op: "e6_onboarding_yield_sku", params: { configKey, productNo, expectedRevision },
  }),
  buildTarget: ({ configKey }) => ({ domain: "E", type: "onboarding_yield_comparison", id: String(configKey) }),
};

export function buildE6OnboardingYieldSkuProposal(
  row: Pick<E2YieldComparison, "configKey" | "bindingRevision">,
  productNo: string,
) {
  const { configKey, bindingRevision } = row;
  if (bindingRevision == null || !["s1", "pro", "rack"].includes(configKey)) return null;
  const params = { configKey, productNo, expectedRevision: bindingRevision };
  return {
    obj: configKey,
    sourceDomain: "E6",
    type: E6_ONBOARDING_YIELD_SKU.type,
    amplifies: E6_ONBOARDING_YIELD_SKU.amplifies,
    command: E6_ONBOARDING_YIELD_SKU.buildCommand(params),
    target: E6_ONBOARDING_YIELD_SKU.buildTarget(params),
  };
}

const E3_CONFIG_TARGET_IDS: Readonly<Record<string, string>> = {
  "E.device.capacity.band1DeltaPct": "capacityBand1DeltaPct",
  "E.device.capacity.band2DeltaPct": "capacityBand2DeltaPct",
  "E.device.capacity.band3DeltaPct": "capacityBand3DeltaPct",
  "E.device.stageEarlyEnd": "stageEarlyEnd",
  "E.device.stageMidEnd": "stageMidEnd",
  "E.device.cycleMonths": "cycleMonths",
  "E.device.capacity.floorPct": "capacityFloorPct",
  "E.device.capacity.subsidyDays": "capacitySubsidyDays",
  "E.device.capacity.applyTo.phone": "capacityApplyToPhone",
  "E.device.capacity.applyTo.cloud-share": "capacityApplyToCloudShare",
  "E.device.capacity.applyTo.pc-gpu": "capacityApplyToPcGpu",
  "E.device.capacity.applyTo.stellarbox-s1": "capacityApplyToS1",
  "E.device.capacity.applyTo.stellarbox-pro": "capacityApplyToPro",
  "E.device.capacity.applyTo.stellarbox-pro-v2": "capacityApplyToProV2",
  "E.device.capacity.applyTo.stellarrack-p1": "capacityApplyToRackP1",
  "E.device.capacity.applyTo.stellarrack-p2": "capacityApplyToRackP2",
  "E.device.taskLock.s1": "taskLockS1",
  "E.device.taskLock.pro": "taskLockPro",
  "E.device.taskLock.rack": "taskLockRack",
  "E.tradein.enabled": "tradeinEnabled",
  "E.tradein.ladder.cut1": "tradeinLadderCut1",
  "E.tradein.ladder.cut2": "tradeinLadderCut2",
  "E.tradein.ladder.cut3": "tradeinLadderCut3",
  "E.tradein.ladder.cut4": "tradeinLadderCut4",
  "E.tradein.ladder.credit1": "tradeinLadderCredit1",
  "E.tradein.ladder.credit2": "tradeinLadderCredit2",
  "E.tradein.ladder.credit3": "tradeinLadderCredit3",
  "E.tradein.ladder.credit4": "tradeinLadderCredit4",
  "E.tradein.ladder.credit5": "tradeinLadderCredit5",
  "E.tradein.requireHigherPrice": "tradeinRequireHigherPrice",
  "E.tradein.maxDevicesPerOrder": "tradeinMaxDevicesPerOrder",
  "E.tradein.eligibility": "eligibility",
  "E.tradein.promoMult": "promoMult",
  "E.tradein.promo.cooldownDays": "promoCooldownDays",
  "E.tradein.promo.maxPerSession": "promoMaxPerSession",
  "E.tradein.promo.delaySec": "promoDelaySeconds",
  "E.tradein.promo.minAgeDays": "promoMinAgeDays",
  "E.tradein.promo.routes": "promoRoutes",
  "E.tradein.inventorySoftMax": "inventorySoftMax",
  "E.release.earlyAccess.enabled": "earlyAccessEnabled",
  "E.release.earlyAccess.leadDays": "earlyAccessLeadDays",
};

/**
 * A2 对象锁必须与 OpsDeviceService.normalizeE3Key 后的查询键完全一致。
 * command 仍保留页面键供回放归一化；只有 target.id 使用后端 canonical key。
 */
export function canonicalE3ConfigTargetId(rawKey: unknown): string {
  const key = String(rawKey ?? "").trim();
  return E3_CONFIG_TARGET_IDS[key] ?? key;
}

/** 批 0:D2 提现放行/解冻。其余域 HIGH 动作分批补登记。 */
export const HIGH_OPS: HighOpDef[] = [
  {
    op: "d2_withdraw_approve",
    domain: "D",
    action: "放行提现",
    amplifies: true,
    type: "fund",
    gateLabel: "财务 / 超管",
    targetType: "withdrawal",
    buildCommand: (ctx) => ({
      domain: "D",
      op: "d2_withdraw_approve",
      params: { withdrawalNo: ctx.withdrawalNo, action: "APPROVE" },
    }),
    buildTarget: (ctx) => ({ domain: "D", type: "withdrawal", id: String(ctx.withdrawalNo) }),
  },
  {
    op: "d2_withdraw_unfreeze",
    domain: "D",
    action: "解冻提现",
    amplifies: true,
    type: "fund",
    gateLabel: "财务 / 超管",
    targetType: "withdrawal",
    buildCommand: (ctx) => ({
      domain: "D",
      op: "d2_withdraw_unfreeze",
      params: { withdrawalNo: ctx.withdrawalNo, action: "UNFREEZE" },
    }),
    buildTarget: (ctx) => ({ domain: "D", type: "withdrawal", id: String(ctx.withdrawalNo) }),
  },
  // —— A 域账号治理(批 1) ——
  {
    op: "a1_account_create",
    domain: "A",
    action: "新建运营账号",
    amplifies: false,
    type: "acct",
    gateLabel: "超管",
    targetType: "account",
    buildCommand: (ctx) => ({
      domain: "A",
      op: "a1_account_create",
      params: {
        username: ctx.username,
        displayName: ctx.displayName,
        email: ctx.email ?? null,
        ...accountAvatarFields(ctx, true),
        role: ctx.role,
        // B-3: the server always issues a one-time temporary password; operators never choose another person's password.
      },
    }),
    buildTarget: (ctx) => ({ domain: "A", type: "account", id: String(ctx.username) }),
  },
  {
    op: "a1_account_status_update",
    domain: "A",
    action: "启用/禁用账号",
    amplifies: false,
    type: "acct",
    gateLabel: "超管",
    targetType: "account",
    buildCommand: (ctx) => ({
      domain: "A",
      op: "a1_account_status_update",
      params: { accountId: String(ctx.accountId), status: ctx.status, expectedVersion: ctx.expectedVersion },
    }),
    buildTarget: (ctx) => ({ domain: "A", type: "account", id: String(ctx.accountId) }),
  },
  {
    op: "a1_account_change_role",
    domain: "A",
    action: "变更角色",
    amplifies: false,
    type: "acct",
    gateLabel: "超管",
    targetType: "account",
    buildCommand: (ctx) => ({
      domain: "A",
      op: "a1_account_change_role",
      params: { accountId: String(ctx.accountId), role: ctx.role, expectedVersion: ctx.expectedVersion },
    }),
    buildTarget: (ctx) => ({ domain: "A", type: "account", id: String(ctx.accountId) }),
  },
  {
    op: "a1_account_reset_2fa",
    domain: "A",
    action: "重置双因子",
    amplifies: false,
    type: "acct",
    gateLabel: "超管",
    targetType: "account",
    buildCommand: (ctx) => ({
      domain: "A",
      op: "a1_account_reset_2fa",
      params: { accountId: String(ctx.accountId), expectedVersion: ctx.expectedVersion },
    }),
    buildTarget: (ctx) => ({ domain: "A", type: "account", id: String(ctx.accountId) }),
  },
  {
    op: "a1_account_delete",
    domain: "A",
    action: "删除账号",
    amplifies: false,
    type: "acct",
    gateLabel: "超管",
    targetType: "account",
    buildCommand: (ctx) => ({
      domain: "A",
      op: "a1_account_delete",
      params: { accountId: String(ctx.accountId) },
    }),
    buildTarget: (ctx) => ({ domain: "A", type: "account", id: String(ctx.accountId) }),
  },
  {
    op: "a1_account_update_profile",
    domain: "A",
    action: "编辑账号资料",
    amplifies: false,
    type: "acct",
    gateLabel: "超管",
    targetType: "account",
    buildCommand: (ctx) => ({
      domain: "A",
      op: "a1_account_update_profile",
      params: {
        accountId: String(ctx.accountId),
        username: ctx.username,
        displayName: ctx.displayName,
        email: ctx.email ?? null,
        ...accountAvatarFields(ctx, false),
        expectedVersion: ctx.expectedVersion,
      },
    }),
    buildTarget: (ctx) => ({ domain: "A", type: "account", id: String(ctx.accountId) }),
  },
  {
    op: "a1_account_force_logout",
    domain: "A",
    action: "强制登出",
    amplifies: false,
    type: "acct",
    gateLabel: "超管",
    targetType: "account",
    buildCommand: (ctx) => ({
      domain: "A",
      op: "a1_account_force_logout",
      params: { accountId: String(ctx.accountId), expectedVersion: ctx.expectedVersion },
    }),
    buildTarget: (ctx) => ({ domain: "A", type: "account", id: String(ctx.accountId) }),
  },
  {
    op: "a1_security_baseline_update",
    domain: "A",
    action: "调整安全基线",
    amplifies: false,
    type: "param",
    gateLabel: "超管",
    targetType: "baseline",
    buildCommand: (ctx) => ({
      domain: "A",
      op: "a1_security_baseline_update",
      params: {
        baselineKey: String(ctx.baselineKey),
        value: String(ctx.value),
        expectedValue: String(ctx.expectedValue),
      },
    }),
    buildTarget: (ctx) => ({ domain: "A", type: "baseline", id: String(ctx.baselineKey) }),
  },
  // —— C 域用户操作(批 2) ——
  {
    op: "c5_2fa_disable",
    domain: "C",
    action: "关闭 2FA",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "user",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c5_2fa_disable",
      params: { userId: Number(ctx.userId) },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "user", id: String(ctx.userId) }),
  },
  {
    op: "c5_password_reset",
    domain: "C",
    action: "密码重置",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "user",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c5_password_reset",
      params: { userId: Number(ctx.userId) },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "user", id: String(ctx.userId) }),
  },
  {
    op: "c5_user_unlock",
    domain: "C",
    action: "解除锁定",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "user",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c5_user_unlock",
      params: { userId: Number(ctx.userId) },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "user", id: String(ctx.userId) }),
  },
  {
    op: "c2_account_freeze",
    domain: "C",
    action: "冻结账户",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "user",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c2_account_freeze",
      params: { userId: Number(ctx.userId), status: "FROZEN", reasonCode: ctx.reasonCode },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "user", id: String(ctx.userId) }),
  },
  {
    op: "c2_account_unfreeze",
    domain: "C",
    action: "恢复账户",
    amplifies: true,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "user",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c2_account_unfreeze",
      params: { userId: Number(ctx.userId), status: "ACTIVE" },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "user", id: String(ctx.userId) }),
  },
  {
    op: "c2_session_revoke_all",
    domain: "C",
    action: "全部踢线",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "user",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c2_session_revoke_all",
      params: { userId: Number(ctx.userId) },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "user", id: String(ctx.userId) }),
  },
  {
    op: "c5_session_revoke_one",
    domain: "C",
    action: "踢线(单会话)",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "session",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c5_session_revoke_one",
      params: { refreshTokenId: String(ctx.refreshTokenId) },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "session", id: String(ctx.refreshTokenId) }),
  },
  {
    op: "c2_impersonate_terminate",
    domain: "C",
    action: "终止用户数据只读视图",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "impersonation",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c2_impersonate_terminate",
      params: { sessionNo: String(ctx.sessionNo) },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "impersonation", id: String(ctx.sessionNo) }),
  },
  {
    op: "c2_impersonate_start",
    domain: "C",
    action: "发起用户数据只读视图",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "user",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c2_impersonate_start",
      params: {
        userId: Number(ctx.userId),
        ttlMinutes: Number(ctx.ttlMinutes ?? 15),
        reasonCode: ctx.reasonCode,
      },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "user", id: String(ctx.userId) }),
  },
  {
    op: "c3_adjust_approve",
    domain: "C",
    action: "通过资产调整",
    amplifies: false,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "adjustment",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c3_adjust_approve",
      params: { adjustmentNo: String(ctx.adjustmentNo) },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "adjustment", id: String(ctx.adjustmentNo) }),
  },
  {
    op: "c3_adjust_reject",
    domain: "C",
    action: "驳回资产调整",
    amplifies: false,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "adjustment",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c3_adjust_reject",
      params: { adjustmentNo: String(ctx.adjustmentNo) },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "adjustment", id: String(ctx.adjustmentNo) }),
  },
  {
    op: "c3_adjust_create",
    domain: "C",
    action: "创建资产调整",
    amplifies: false,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "user",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c3_adjust_create",
      params: {
        userId: Number(ctx.userId),
        asset: ctx.asset,
        direction: ctx.direction,
        amount: String(ctx.amount),
        referenceType: ctx.referenceType ?? null,
        referenceId: ctx.referenceId ?? null,
      },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "user", id: String(ctx.userId) }),
  },
  {
    op: "c2_blocklist_upsert",
    domain: "C",
    action: "名单信任/禁入",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "accountlist",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c2_blocklist_upsert",
      params: { userId: Number(ctx.userId), kind: ctx.kind, expiresAt: ctx.expiresAt ?? null },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "accountlist", id: String(ctx.userId) }),
  },
  {
    op: "c2_blocklist_remove",
    domain: "C",
    action: "移出账户名单",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "accountlist",
    buildCommand: (ctx) => ({
      domain: "C",
      op: "c2_blocklist_remove",
      params: { userId: Number(ctx.userId) },
    }),
    buildTarget: (ctx) => ({ domain: "C", type: "accountlist", id: String(ctx.userId) }),
  },
  // —— K 域风控(批 3) ——
  {
    op: "k1_release_param",
    domain: "K",
    action: "放宽收益审核规则",
    amplifies: true,
    type: "fund",
    gateLabel: "超管",
    targetType: "release_param",
    buildCommand: (ctx) => ({ domain: "K", op: "k1_release_param", params: { values: {
      key: String(ctx.key), value: String(ctx.value), expectedVersion: Number(ctx.expectedVersion),
    } } }),
    buildTarget: (ctx) => ({ domain: "K", type: "release_param", id: String(ctx.key) }),
  },
  {
    op: "k1_earnings_release",
    domain: "K",
    action: "人工放行收益",
    amplifies: true,
    type: "fund",
    gateLabel: "超管",
    targetType: "earnings_release",
    buildCommand: (ctx) => ({ domain: "K", op: "k1_earnings_release", params: { values: { entryNo: String(ctx.entryNo) } } }),
    buildTarget: (ctx) => ({ domain: "K", type: "earnings_release", id: String(ctx.entryNo) }),
  },
  {
    op: "k1_cluster_freeze",
    domain: "K",
    action: "批量冻结关联账户",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "cluster",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k1_cluster_freeze",
      params: { clusterId: String(ctx.clusterId), expectedVersion: Number(ctx.expectedVersion) },
    }),
    buildTarget: (ctx) => ({ domain: "K", type: "cluster", id: String(ctx.clusterId) }),
  },
  {
    op: "k1_cluster_release",
    domain: "K",
    action: "解除误判",
    amplifies: true,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "cluster",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k1_cluster_release",
      params: { clusterId: String(ctx.clusterId), expectedVersion: Number(ctx.expectedVersion) },
    }),
    buildTarget: (ctx) => ({ domain: "K", type: "cluster", id: String(ctx.clusterId) }),
  },
  {
    op: "k1_cluster_cleared",
    domain: "K",
    action: "判定为正常",
    amplifies: true,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "cluster",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k1_cluster_cleared",
      params: { clusterId: String(ctx.clusterId), expectedVersion: Number(ctx.expectedVersion) },
    }),
    buildTarget: (ctx) => ({ domain: "K", type: "cluster", id: String(ctx.clusterId) }),
  },
  {
    op: "k1_cluster_flag",
    domain: "K",
    action: "标记可疑账户簇",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "cluster",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k1_cluster_flag",
      params: { clusterId: String(ctx.clusterId), expectedVersion: Number(ctx.expectedVersion) },
    }),
    buildTarget: (ctx) => ({ domain: "K", type: "cluster", id: String(ctx.clusterId) }),
  },
  {
    op: "k2_row_flag",
    domain: "K",
    action: "标记套利账户",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "arbitrage_row",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k2_row_flag",
      params: { rowId: String(ctx.rowId), expectedVersion: Number(ctx.expectedVersion) },
    }),
    buildTarget: (ctx) => ({ domain: "K", type: "arbitrage_row", id: String(ctx.rowId) }),
  },
  {
    op: "k2_row_blockgift",
    domain: "K",
    action: "拦截新人礼",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "arbitrage_row",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k2_row_blockgift",
      params: { rowId: String(ctx.rowId), expectedVersion: Number(ctx.expectedVersion) },
    }),
    buildTarget: (ctx) => ({ domain: "K", type: "arbitrage_row", id: String(ctx.rowId) }),
  },
  {
    op: "k2_row_boardflag",
    domain: "K",
    action: "标记刷榜账户",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "arbitrage_row",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k2_row_boardflag",
      params: { rowId: String(ctx.rowId), expectedVersion: Number(ctx.expectedVersion) },
    }),
    buildTarget: (ctx) => ({ domain: "K", type: "arbitrage_row", id: String(ctx.rowId) }),
  },
  {
    op: "k2_row_freeze",
    domain: "K",
    action: "冻结关联账户",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "arbitrage_row",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k2_row_freeze",
      params: {
        rowId: String(ctx.rowId),
        expectedVersion: Number(ctx.expectedVersion),
        clusterExpectedVersion: Number(ctx.clusterExpectedVersion),
      },
    }),
    buildTarget: (ctx) => ({ domain: "K", type: "arbitrage_row", id: String(ctx.rowId) }),
  },
  {
    op: "k2_otp_initial_config",
    domain: "K",
    action: "首次配置验证码设置",
    amplifies: true,
    type: "fund",
    gateLabel: "超管",
    targetType: "k2_otp_param",
    buildCommand: (ctx) => ({ domain: "K", op: "k2_otp_initial_config", params: {
      values: { key: String(ctx.key), value: String(ctx.value), expectedVersion: Number(ctx.expectedVersion) },
    } }),
    buildTarget: (ctx) => ({ domain: "K", type: "k2_otp_param", id: String(ctx.key) }),
  },
  {
    op: "k3_rule_create",
    domain: "K",
    action: "新建提现风控规则",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "rule",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k3_rule_create",
      params: {
        dimension: ctx.dimension,
        conditionText: ctx.conditionText,
        action: ctx.action,
      },
    }),
    // 语义键:与后端 createWithdrawRule 归一化后的 dimension+":"+condition 一致
    // (前端 businessForm 产出的 condition 已是归一化格式)
    buildTarget: (ctx) => ({
      domain: "K",
      type: "rule",
      id: String(ctx.dimension) + ":" + String(ctx.conditionText),
    }),
  },
  {
    op: "k3_rule_toggle",
    domain: "K",
    action: "启用/停用规则",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "rule",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k3_rule_toggle",
      params: { ruleId: String(ctx.ruleId), state: String(ctx.state) },
    }),
    buildTarget: (ctx) => ({ domain: "K", type: "rule", id: String(ctx.ruleId) }),
  },
  {
    op: "k3_rule_archive",
    domain: "K",
    action: "归档规则",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "rule",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k3_rule_archive",
      params: { ruleId: String(ctx.ruleId) },
    }),
    buildTarget: (ctx) => ({ domain: "K", type: "rule", id: String(ctx.ruleId) }),
  },
  {
    op: "k4_user_override",
    domain: "K",
    action: "人工覆盖评分",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "score_user",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k4_user_override",
      params: { userNo: String(ctx.userNo), score: Number(ctx.score) },
    }),
    buildTarget: (ctx) => ({ domain: "K", type: "score_user", id: String(ctx.userNo) }),
  },
  {
    op: "k4_user_recompute",
    domain: "K",
    action: "重算回模型分",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "score_user",
    buildCommand: (ctx) => ({
      domain: "K",
      op: "k4_user_recompute",
      params: { userNo: String(ctx.userNo) },
    }),
    buildTarget: (ctx) => ({ domain: "K", type: "score_user", id: String(ctx.userNo) }),
  },
  // J1 为单人确认后立即执行，不进入 A2 提案 registry；A2 仅消费其审计记录。
  {
    op: "j2_country_manage",
    domain: "J",
    action: "国家管控",
    amplifies: false, // 默认封锁不放大;前端调用时按 status=allowed 覆盖为 true(解除方向)
    type: "param",
    gateLabel: "门槛者",
    targetType: "country",
    buildCommand: (ctx) => ({
      domain: "J",
      op: "j2_country_manage",
      params: { countryCode: String(ctx.countryCode), status: String(ctx.status) },
    }),
    buildTarget: (ctx) => ({ domain: "J", type: "country", id: String(ctx.countryCode) }),
  },
  {
    op: "j2_emergency_block",
    domain: "J",
    action: "应急批量封锁",
    amplifies: false,
    type: "sos",
    gateLabel: "门槛者",
    targetType: "country",
    buildCommand: (ctx) => ({
      domain: "J",
      op: "j2_emergency_block",
      params: { countries: (ctx.countries as string[]) ?? [] },
    }),
    buildTargets: (ctx) =>
      ((ctx.countries as string[]) ?? []).map((c) => ({ domain: "J", type: "country", id: String(c) })),
    buildTarget: (ctx) => ({ domain: "J", type: "country", id: String(((ctx.countries as string[]) ?? [""])[0]) }),
  },
  {
    op: "j3_alert_config",
    domain: "J",
    action: "篡改告警阈值配置",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "alert_config",
    buildCommand: (ctx) => ({
      domain: "J",
      op: "j3_alert_config",
      params: { threshold: Number(ctx.threshold), feedK4: Boolean(ctx.feedK4) },
    }),
    buildTarget: () => ({ domain: "J", type: "alert_config", id: "default" }),
  },
  {
    op: "j4_playbook_execute",
    domain: "J",
    action: "执行应急剧本",
    amplifies: false,
    type: "sos",
    gateLabel: "门槛者",
    targetType: "playbook",
    buildCommand: (ctx) => ({
      domain: "J",
      op: "j4_playbook_execute",
      params: { code: String(ctx.code), emergency: Boolean(ctx.emergency ?? false) },
    }),
    buildTarget: (ctx) => ({ domain: "J", type: "playbook", id: String(ctx.code) }),
  },
  {
    op: "j4_playbook_rollback",
    domain: "J",
    action: "回滚剧本执行",
    amplifies: false,
    type: "sos",
    gateLabel: "门槛者",
    targetType: "playbook_execution",
    buildCommand: (ctx) => ({
      domain: "J",
      op: "j4_playbook_rollback",
      params: { code: String(ctx.code), executionId: String(ctx.executionId), emergency: false },
    }),
    buildTarget: (ctx) => ({ domain: "J", type: "playbook_execution", id: String(ctx.executionId) }),
  },
  // —— G 域 NEX 市场(批 5) ——
  {
    op: "g1_staking_pool_param",
    domain: "G",
    action: "质押池参数调整",
    amplifies: true, // 默认 apy↑/penalty↓ 放大;前端 adjMin 中性可覆盖
    type: "param",
    gateLabel: "门槛者",
    targetType: "staking_pool",
    buildCommand: (ctx) => ({ domain: "G", op: "g1_staking_pool_param",
      params: { tierKey: String(ctx.tierKey), paramKey: String(ctx.paramKey), value: String(ctx.value) } }),
    buildTarget: (ctx) => ({ domain: "G", type: "staking_pool", id: String(ctx.tierKey) }),
  },
  {
    op: "g1_staking_pool_sale_status",
    domain: "G",
    action: "质押池开/停售",
    amplifies: false, // 默认停售不放大;前端按 enabled=true(开售)覆盖为 true(放大方向)
    type: "fund",
    gateLabel: "门槛者",
    targetType: "staking_pool",
    buildCommand: (ctx) => ({ domain: "G", op: "g1_staking_pool_sale_status",
      params: { tierKey: String(ctx.tierKey), enabled: Boolean(ctx.enabled) } }),
    buildTarget: (ctx) => ({ domain: "G", type: "staking_pool", id: String(ctx.tierKey) }),
  },
  {
    op: "g1_staking_pool_kill_status",
    domain: "G",
    action: "质押池熔断/解除",
    amplifies: false, // 默认熔断不放大;前端按 killed=false(解除)覆盖为 true(放大方向)
    type: "sos",
    gateLabel: "门槛者",
    targetType: "staking_pool",
    buildCommand: (ctx) => ({ domain: "G", op: "g1_staking_pool_kill_status",
      params: { tierKey: String(ctx.tierKey), killed: Boolean(ctx.killed) } }),
    buildTarget: (ctx) => ({ domain: "G", type: "staking_pool", id: String(ctx.tierKey) }),
  },
  {
    op: "g2_exchange_param",
    domain: "G",
    action: "兑换参数调整",
    amplifies: true, // 默认 cap↑/fee↓ 放大
    type: "fund",
    gateLabel: "门槛者",
    targetType: "exchange_param",
    buildCommand: (ctx) => ({ domain: "G", op: "g2_exchange_param",
      params: { paramKey: String(ctx.paramKey), value: String(ctx.value),
        ...(ctx.expectedValue === undefined ? {} : { expectedValue: String(ctx.expectedValue) }) } }),
    buildTarget: (ctx) => ({ domain: "G", type: "exchange_param", id: String(ctx.paramKey) }),
  },
  {
    op: "g2_exchange_swap_status",
    domain: "G",
    action: "兑换交易熔断/恢复",
    amplifies: false, // 默认熔断不放大;前端按 enabled=true(恢复)覆盖为 true(放大方向)
    type: "sos",
    gateLabel: "门槛者",
    targetType: "exchange_swap",
    buildCommand: (ctx) => ({ domain: "G", op: "g2_exchange_swap_status",
      params: { enabled: Boolean(ctx.enabled) } }),
    buildTarget: () => ({ domain: "G", type: "exchange_swap", id: "exchange" }),
  },
  {
    op: "g2_exchange_cancel_queue",
    domain: "G",
    action: "取消排队兑换单",
    amplifies: false, // 取消=退款收缩
    type: "fund",
    gateLabel: "门槛者",
    targetType: "exchange_order",
    buildCommand: (ctx) => ({ domain: "G", op: "g2_exchange_cancel_queue",
      params: { exchangeNo: String(ctx.exchangeNo) } }),
    buildTarget: (ctx) => ({ domain: "G", type: "exchange_order", id: String(ctx.exchangeNo) }),
  },
  {
    op: "g3_curve_update",
    domain: "G",
    action: "更新周曲线",
    amplifies: true, // 默认 peak↑ 放大负债
    type: "fund",
    gateLabel: "门槛者",
    targetType: "nex_market_curve",
    buildCommand: (ctx) => ({ domain: "G", op: "g3_curve_update",
      params: { frames: (ctx.frames as Array<Record<string, unknown>>) ?? [] } }),
    buildTarget: () => ({ domain: "G", type: "nex_market_curve", id: "weekly" }),
  },
  {
    op: "g3_curve_advance",
    domain: "G",
    action: "推进曲线帧",
    amplifies: true, // 推更高价帧
    type: "param",
    gateLabel: "门槛者",
    targetType: "nex_market_curve",
    buildCommand: () => ({ domain: "G", op: "g3_curve_advance", params: {} }),
    buildTarget: () => ({ domain: "G", type: "nex_market_curve", id: "weekly" }),
  },
  {
    op: "g3_curve_control",
    domain: "G",
    action: "调整曲线引擎控制",
    amplifies: false, // 引擎编排非直接资金
    type: "param",
    gateLabel: "门槛者",
    targetType: "nex_market_control",
    buildCommand: (ctx) => ({ domain: "G", op: "g3_curve_control",
      params: { controlKey: String(ctx.controlKey), value: String(ctx.value) } }),
    buildTarget: (ctx) => ({ domain: "G", type: "nex_market_control", id: String(ctx.controlKey) }),
  },
  {
    op: "g3_override",
    domain: "G",
    action: "覆盖市场即时状态",
    amplifies: true, // 默认 currentPrice↑/resume 放大;前端 paused→pause 覆盖为 false(收缩方向)
    type: "fund",
    gateLabel: "门槛者",
    targetType: "nex_market_override",
    buildCommand: (ctx) => ({ domain: "G", op: "g3_override",
      params: { overrideKey: String(ctx.overrideKey), value: String(ctx.value) } }),
    buildTarget: (ctx) => ({ domain: "G", type: "nex_market_override", id: String(ctx.overrideKey) }),
  },
  {
    op: "g4_genesis_param",
    domain: "G",
    action: "创世参数调整",
    amplifies: true, // 默认 supply↑/price↑/dividend↑ 放大
    type: "fund",
    gateLabel: "门槛者",
    targetType: "genesis_param",
    buildCommand: (ctx) => ({ domain: "G", op: "g4_genesis_param",
      params: { paramKey: String(ctx.paramKey), value: String(ctx.value),
        ...(ctx.expectedValue === undefined ? {} : { expectedValue: String(ctx.expectedValue) }),
        ...(ctx.expectedRevision === undefined ? {} : { expectedRevision: String(ctx.expectedRevision) }),
        ...(ctx.decisionRef === undefined ? {} : { decisionRef: String(ctx.decisionRef) }) } }),
    buildTarget: (ctx) => ({ domain: "G", type: "genesis_param", id: String(ctx.paramKey) }),
  },
  {
    op: "g4_genesis_market_status",
    domain: "G",
    action: "创世市场开/关",
    amplifies: false, // 默认关市不放大;前端按 enabled=true(开市)覆盖为 true(放大方向)
    type: "sos",
    gateLabel: "门槛者",
    targetType: "genesis_market",
    buildCommand: (ctx) => ({ domain: "G", op: "g4_genesis_market_status",
      params: { enabled: Boolean(ctx.enabled) } }),
    buildTarget: () => ({ domain: "G", type: "genesis_market", id: "genesis" }),
  },
  {
    op: "g4_genesis_rerun_dividend",
    domain: "G",
    action: "重跑创世节点收益释放批次",
    amplifies: true, // 硬=true,直接资金 postLedgerEntry
    type: "fund",
    gateLabel: "门槛者",
    targetType: "genesis_dividend_batch",
    buildCommand: (ctx) => ({ domain: "G", op: "g4_genesis_rerun_dividend",
      params: { batchNo: String(ctx.batchNo),
        ...(ctx.decisionRef === undefined ? {} : { decisionRef: String(ctx.decisionRef) }),
        ...(ctx.expectedRevision === undefined ? {} : { expectedRevision: String(ctx.expectedRevision) }) } }),
    buildTarget: (ctx) => ({ domain: "G", type: "genesis_dividend_batch", id: String(ctx.batchNo) }),
  },
  {
    op: "g7_repurchase_param",
    domain: "G",
    action: "回购参数调整",
    amplifies: true, // 默认 apy↑/nurture↑ 放大
    type: "fund",
    gateLabel: "门槛者",
    targetType: "repurchase_param",
    buildCommand: (ctx) => ({ domain: "G", op: "g7_repurchase_param",
      params: { paramKey: String(ctx.paramKey), value: String(ctx.value),
        ...(ctx.expectedValue === undefined ? {} : { expectedValue: String(ctx.expectedValue) }) } }),
    buildTarget: (ctx) => ({ domain: "G", type: "repurchase_param", id: String(ctx.paramKey) }),
  },
  // —— E 域设备(批 6) ——
  // E1 目录(e1 sku/review/phase/gate)
  {
    op: "e1_bundle_discount",
    domain: "E",
    action: "调整 App 组合购阶梯折扣",
    amplifies: true,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "store_bundle_discount",
    buildCommand: (ctx) => ({
      domain: "E",
      op: "e1_bundle_discount",
      params: {
        twoItemsPct: Number(ctx.twoItemsPct),
        threeItemsPct: Number(ctx.threeItemsPct),
        fourPlusItemsPct: Number(ctx.fourPlusItemsPct),
        expectedVersion: Number(ctx.expectedVersion),
      },
    }),
    buildTarget: () => ({ domain: "E", type: "store_bundle_discount", id: "canonical" }),
  },
  {
    op: "e1_sku_create",
    domain: "E",
    action: "新建设备 SKU",
    amplifies: false,
    type: "param",
    gateLabel: "另一位有批准权限和商品业务权限的管理员",
    targetType: "device_sku_create",
    // A2 derives amplification from approved before/after target bounds; client metadata is not a decision.
    // Response-only estimates are omitted; explicit clearing retains the manual earnings in this request.
    buildCommand: ({ id: _id, skuId: _skuId, ...ctx }) => ({ domain: "E", op: "e1_sku_create", params: canonicalE1SkuParams(ctx) }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_sku_create", id: String(ctx.createRequestId) }),
  },
  {
    op: "e1_sku_update",
    domain: "E",
    action: "更新设备 SKU",
    amplifies: false,
    type: "param",
    gateLabel: "另一位有批准权限和商品业务权限的管理员",
    targetType: "device_sku",
    // A2 derives amplification from approved before/after target bounds; client metadata is not a decision.
    buildCommand: (ctx) => ({ domain: "E", op: "e1_sku_update", params: canonicalE1SkuParams(ctx) }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_sku", id: String(ctx.skuId) }),
  },
  {
    op: "e1_sku_status",
    domain: "E",
    action: "调整 SKU 上下架",
    amplifies: false,
    type: "param",
    gateLabel: "另一位有批准权限和商品业务权限的管理员",
    targetType: "device_sku",
    buildCommand: (ctx) => ({ domain: "E", op: "e1_sku_status",
      params: { skuId: String(ctx.skuId), status: String(ctx.status), expectedUpdatedAt: String(ctx.updatedAt ?? "") } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_sku", id: String(ctx.skuId) }),
  },
  {
    op: "e1_sku_delete",
    domain: "E",
    action: "删除设备 SKU",
    amplifies: false,
    type: "sos",
    gateLabel: "另一位有批准权限和商品业务权限的管理员",
    targetType: "device_sku",
    buildCommand: (ctx) => ({ domain: "E", op: "e1_sku_delete",
      params: { skuId: String(ctx.skuId), expectedUpdatedAt: String(ctx.updatedAt ?? "") } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_sku", id: String(ctx.skuId) }),
  },
  {
    op: "e1_phase_create",
    domain: "E",
    action: "新建生命周期阶段",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_phase",
    buildCommand: (ctx) => ({ domain: "E", op: "e1_phase_create",
      params: { phaseId: String(ctx.phaseId), label: String(ctx.label), meta: String(ctx.meta),
        skus: String(ctx.skus), sortOrder: ctx.sortOrder, status: String(ctx.status) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_phase", id: String(ctx.label) }),
  },
  {
    op: "e1_phase_patch",
    domain: "E",
    action: "更新生命周期阶段",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_phase",
    buildCommand: (ctx) => ({ domain: "E", op: "e1_phase_patch",
      params: { phaseId: String(ctx.phaseId), label: String(ctx.label), meta: String(ctx.meta),
        skus: String(ctx.skus), sortOrder: ctx.sortOrder, status: String(ctx.status) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_phase", id: String(ctx.phaseId) }),
  },
  {
    op: "e1_phase_archive",
    domain: "E",
    action: "归档生命周期阶段",
    amplifies: false,
    type: "sos",
    gateLabel: "门槛者",
    targetType: "device_phase",
    buildCommand: (ctx) => ({ domain: "E", op: "e1_phase_archive",
      params: { phaseId: String(ctx.phaseId) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_phase", id: String(ctx.phaseId) }),
  },
  {
    op: "e1_gate_create",
    domain: "E",
    action: "新建上架门",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_generation_gate",
    buildCommand: (ctx) => ({ domain: "E", op: "e1_gate_create",
      params: { skuId: String(ctx.skuId), name: String(ctx.name), releaseMonth: ctx.releaseMonth,
        phase: String(ctx.phase), eligibility: Boolean(ctx.eligibility),
        phaseOffset: ctx.phaseOffset, forceUnlock: Boolean(ctx.forceUnlock), status: String(ctx.status) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_generation_gate", id: String(ctx.skuId) }),
  },
  {
    op: "e1_gate_patch",
    domain: "E",
    action: "更新上架门",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_generation_gate",
    buildCommand: (ctx) => ({ domain: "E", op: "e1_gate_patch",
      params: { skuId: String(ctx.skuId), name: String(ctx.name), releaseMonth: ctx.releaseMonth,
        phase: String(ctx.phase), eligibility: Boolean(ctx.eligibility),
        phaseOffset: ctx.phaseOffset, forceUnlock: Boolean(ctx.forceUnlock), status: String(ctx.status) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_generation_gate", id: String(ctx.skuId) }),
  },
  {
    op: "e1_gate_archive",
    domain: "E",
    action: "归档上架门",
    amplifies: false,
    type: "sos",
    gateLabel: "门槛者",
    targetType: "device_generation_gate",
    buildCommand: (ctx) => ({ domain: "E", op: "e1_gate_archive",
      params: { skuId: String(ctx.skuId) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_generation_gate", id: String(ctx.skuId) }),
  },
  {
    op: "e1_gate_field",
    domain: "E",
    action: "调整上架门字段",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_generation_gate",
    // 锁 id 取复合 key:后端 updateE1GenerationGate 经 normalizeE1GateKey 解析为 key[0](generationId)再查锁
    buildCommand: (ctx) => ({ domain: "E", op: "e1_gate_field",
      params: { key: String(ctx.key), value: String(ctx.value) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_generation_gate", id: String(ctx.key) }),
  },
  {
    op: "e1_early_access_update",
    domain: "E",
    action: "调整置换侧抢先购",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_release_early_access",
    buildCommand: (ctx) => ({ domain: "E", op: "e1_early_access_update", params: {
      enabled: Boolean(ctx.enabled),
      leadDays: Number(ctx.leadDays),
    } }),
    buildTarget: () => ({ domain: "E", type: "device_release_early_access", id: "trade-in" }),
  },
  E6_ONBOARDING_YIELD_SKU,
  // E2 收益(e2 phone_tier/task)
  {
    op: "e2_phone_tier",
    domain: "E",
    action: "调整手机 tier 日产奖励",
    amplifies: true, // 日产发放率↑放大负债
    type: "fund",
    gateLabel: "门槛者",
    targetType: "phone_tier",
    buildCommand: (ctx) => ({ domain: "E", op: "e2_phone_tier",
      params: ctx.configKey
        ? { configKey: String(ctx.configKey), label: String(ctx.label), dailyUsdt: ctx.dailyUsdt,
          dailyNex: ctx.dailyNex, expectedRevision: Number(ctx.expectedRevision) }
        : { tier: ctx.tier, dailyUsdt: ctx.dailyUsdt, dailyNex: ctx.dailyNex,
          expectedRevision: Number(ctx.expectedRevision) } }),
    buildTarget: (ctx) => ctx.configKey
      ? ({ domain: "E", type: "onboarding_yield_comparison", id: String(ctx.configKey) })
      : ({ domain: "E", type: "phone_tier", id: String(ctx.tier) }),
  },
  {
    op: "e2_task_create",
    domain: "E",
    action: "新建设备任务",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_task",
    buildCommand: (ctx) => ({ domain: "E", op: "e2_task_create", params: { poolCode: "PHONE", name: String(ctx.name), taskClass: String(ctx.taskClass), simulation: ctx.simulation } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_task", id: String(ctx.taskId) }),
  },
  {
    op: "e2_task_update",
    domain: "E",
    action: "更新设备任务",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_task",
    buildCommand: (ctx) => ({ domain: "E", op: "e2_task_update", params: { poolCode: "PHONE", taskId: String(ctx.taskId), name: String(ctx.name), taskClass: String(ctx.taskClass), simulation: ctx.simulation } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_task", id: String(ctx.taskId) }),
  },
  {
    op: "e2_task_price",
    domain: "E",
    action: "调整任务单价",
    amplifies: true, // 单价↑放大(前端可覆盖)
    type: "fund",
    gateLabel: "门槛者",
    targetType: "device_task",
    buildCommand: (ctx) => ({ domain: "E", op: "e2_task_price",
      params: { taskId: String(ctx.taskId), price: ctx.price } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_task", id: String(ctx.taskId) }),
  },
  {
    op: "e2_task_status",
    domain: "E",
    action: "调整任务状态",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_task",
    buildCommand: (ctx) => ({ domain: "E", op: "e2_task_status",
      params: { poolCode: "PHONE", taskId: String(ctx.taskId), status: String(ctx.status) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_task", id: String(ctx.taskId) }),
  },
  {
    op: "e2_task_delete",
    domain: "E",
    action: "删除设备任务",
    amplifies: false,
    type: "sos",
    gateLabel: "门槛者",
    targetType: "device_task",
    buildCommand: (ctx) => ({ domain: "E", op: "e2_task_delete",
      params: { taskId: String(ctx.taskId) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_task", id: String(ctx.taskId) }),
  },
  // E3 生命周期(e3 config/tradein/restore)
  {
    op: "e3_config",
    domain: "E",
    action: "更新升级置换设置",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_e3_config",
    buildCommand: (ctx) => ({ domain: "E", op: "e3_config",
      params: { key: String(ctx.key), value: String(ctx.value) } }),
    buildTarget: (ctx) => ({
      domain: "E",
      type: "device_e3_config",
      id: canonicalE3ConfigTargetId(ctx.key),
    }),
  },
  {
    op: "e3_config_batch",
    domain: "E",
    action: "批量更新升级置换设置",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_e3_config",
    buildCommand: (ctx) => ({ domain: "E", op: "e3_config_batch", params: { values: ctx.values } }),
    buildTargets: (ctx) =>
      Object.keys((ctx.values as Record<string, unknown>) ?? {})
        .sort()
        .map((key) => ({
          domain: "E",
          type: "device_e3_config",
          id: canonicalE3ConfigTargetId(key),
        })),
    buildTarget: (ctx) => ({
      domain: "E",
      type: "device_e3_config",
      id: canonicalE3ConfigTargetId(
        Object.keys((ctx.values as Record<string, unknown>) ?? {}).sort()[0] ?? "__E3_BATCH__",
      ),
    }),
  },
  {
    op: "e3_tradein",
    domain: "E",
    action: "升级置换/处置设备",
    amplifies: true, // 默认 recycle/replace 补偿放大;前端按 operation=deactivate 覆盖为 false(收缩方向)
    type: "fund",
    gateLabel: "门槛者",
    targetType: "device",
    buildCommand: (ctx) => ({ domain: "E", op: "e3_tradein",
      params: { operation: String(ctx.operation), deviceId: ctx.deviceId } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device", id: String(ctx.deviceId) }),
  },
  {
    op: "e3_restore",
    domain: "E",
    action: "恢复设备计息",
    amplifies: true, // 恢复计息放大负债
    type: "fund",
    gateLabel: "门槛者",
    targetType: "device",
    buildCommand: (ctx) => ({ domain: "E", op: "e3_restore",
      params: { deviceId: ctx.deviceId } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device", id: String(ctx.deviceId) }),
  },
  // E4 订单(e4 refund/cancel/terminal/state)
  {
    op: "e4_order_refund",
    domain: "E",
    action: "退款设备订单",
    amplifies: true, // 硬=true,直接资金 postLedgerEntry REFUND IN
    type: "fund",
    gateLabel: "门槛者",
    targetType: "device_order",
    buildCommand: (ctx) => ({ domain: "E", op: "e4_order_refund",
      params: { orderNo: String(ctx.orderNo), refundChannel: String(ctx.refundChannel ?? "WALLET"),
        ...(ctx.refundAmountUsdt === undefined ? {} : { refundAmountUsdt: String(ctx.refundAmountUsdt) }),
        ...(ctx.refundReasonCode ? { refundReasonCode: String(ctx.refundReasonCode) } : {}) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_order", id: String(ctx.orderNo) }),
  },
  {
    op: "e4_order_cancel",
    domain: "E",
    action: "取消设备订单",
    amplifies: false, // 取消=退款收缩
    type: "fund",
    gateLabel: "门槛者",
    targetType: "device_order",
    buildCommand: (ctx) => ({ domain: "E", op: "e4_order_cancel",
      params: { orderNo: String(ctx.orderNo),
        ...(ctx.closeReasonCode ? { closeReasonCode: String(ctx.closeReasonCode) } : {}) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_order", id: String(ctx.orderNo) }),
  },
  {
    op: "e4_order_terminal",
    domain: "E",
    action: "终止设备订单",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_order",
    buildCommand: (ctx) => ({ domain: "E", op: "e4_order_terminal",
      params: { orderNo: String(ctx.orderNo), terminalState: String(ctx.terminalState),
        ...(ctx.closeReasonCode ? { closeReasonCode: String(ctx.closeReasonCode) } : {}) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_order", id: String(ctx.orderNo) }),
  },
  {
    op: "e4_order_state",
    domain: "E",
    action: "更新订单状态",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device_order",
    buildCommand: (ctx) => ({ domain: "E", op: "e4_order_state",
      params: { orderNo: String(ctx.orderNo), state: String(ctx.state) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device_order", id: String(ctx.orderNo) }),
  },
  // E5 设备管理
  {
    op: "e5_device_activate",
    domain: "E",
    action: "激活库存设备",
    amplifies: true,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device",
    buildCommand: (ctx) => ({ domain: "E", op: "e5_device_activate",
      params: { deviceId: Number(ctx.deviceId) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device", id: String(ctx.deviceId) }),
  },
  {
    op: "e5_device_force_activate",
    domain: "E",
    action: "强制激活设备",
    amplifies: false,
    type: "sos",
    gateLabel: "负责人",
    targetType: "device",
    buildCommand: (ctx) => ({ domain: "E", op: "e5_device_force_activate",
      params: { deviceId: Number(ctx.deviceId) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device", id: String(ctx.deviceId) }),
  },
  {
    op: "e5_device_deactivate",
    domain: "E",
    action: "取消激活设备",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "device",
    buildCommand: (ctx) => ({ domain: "E", op: "e5_device_deactivate",
      params: { deviceId: Number(ctx.deviceId) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device", id: String(ctx.deviceId) }),
  },
  {
    op: "e5_device_unbind",
    domain: "E",
    action: "解绑设备资产",
    amplifies: false,
    type: "sos",
    gateLabel: "负责人",
    targetType: "device",
    buildCommand: (ctx) => ({ domain: "E", op: "e5_device_unbind",
      params: { deviceId: Number(ctx.deviceId) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "device", id: String(ctx.deviceId) }),
  },
  {
    op: "e5_device_batch_pause",
    domain: "E",
    action: "按用户批量暂停设备",
    amplifies: false,
    type: "sos",
    gateLabel: "运维",
    targetType: "user_device_batch",
    buildCommand: (ctx) => ({ domain: "E", op: "e5_device_batch_pause",
      params: { userId: Number(ctx.userId) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "user_device_batch", id: String(ctx.userId) }),
  },
  {
    op: "e5_device_batch_resume",
    domain: "E",
    action: "按用户批量恢复设备",
    amplifies: false,
    type: "param",
    gateLabel: "运维",
    targetType: "user_device_batch",
    buildCommand: (ctx) => ({ domain: "E", op: "e5_device_batch_resume",
      params: { userId: Number(ctx.userId) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "user_device_batch", id: String(ctx.userId) }),
  },
  // E6 算力(e6 compute_config)
  {
    op: "e6_phone_calibration", domain: "E", action: "发布手机校准规则", amplifies: true,
    type: "param", gateLabel: "另一位有审批权的管理员", targetType: "phone_calibration_policy",
    buildCommand: (ctx) => ({ domain: "E", op: "e6_phone_calibration", params: ctx }),
    buildTarget: () => ({ domain: "E", type: "phone_calibration_policy", id: "phone-calibration" }),
  },
  {
    op: "e6_compute_config",
    domain: "E",
    action: "更新算力配置参数",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "e6_compute_config",
    buildCommand: (ctx) => ({ domain: "E", op: "e6_compute_config",
      params: { paramKey: String(ctx.paramKey), value: String(ctx.value), ...(ctx.expectedPolicyVersion === undefined ? {} : { expectedPolicyVersion: ctx.expectedPolicyVersion }) } }),
    buildTarget: (ctx) => ({ domain: "E", type: "e6_compute_config", id: String(ctx.paramKey) }),
  },
  {
    op: "e6_compute_config_batch",
    domain: "E",
    action: "批量更新算力配置参数",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "e6_compute_config",
    buildCommand: (ctx) => ({ domain: "E", op: "e6_compute_config_batch", params: { values: ctx.values, ...(ctx.expectedPolicyVersion === undefined ? {} : { expectedPolicyVersion: ctx.expectedPolicyVersion }) } }),
    buildTargets: (ctx) =>
      Object.keys((ctx.values as Record<string, unknown>) ?? {})
        .sort()
        .map((key) => ({ domain: "E", type: "e6_compute_config", id: key })),
    buildTarget: (ctx) => ({
      domain: "E",
      type: "e6_compute_config",
      id: Object.keys((ctx.values as Record<string, unknown>) ?? {}).sort()[0] ?? "__E6_BATCH__",
    }),
  },
  // —— H 域增长(批 7) ——
  {
    op: "h3_quest_config", domain: "H", action: "放大用户任务奖励配置", amplifies: true, type: "fund",
    gateLabel: "另一位超级管理员", targetType: "h3_quest_config",
    buildCommand: (ctx) => ({ domain: "H", op: "h3_quest_config", params: { values: {
      configKey: String(ctx.configKey), value: String(ctx.value), expectedValue: String(ctx.expectedValue),
    } } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h3_quest_config", id: String(ctx.configKey) }),
  },
  {
    op: "h3_mission_create", domain: "H", action: "新建带奖励的任务", amplifies: true, type: "fund",
    gateLabel: "另一位超级管理员", targetType: "h3_mission",
    buildCommand: (ctx) => ({ domain: "H", op: "h3_mission_create", params: { values: {
      missionCode: String(ctx.missionCode), missionName: String(ctx.missionName), missionType: String(ctx.missionType),
      rewardPoints: Number(ctx.rewardPoints), category: String(ctx.category), actionRoute: String(ctx.actionRoute),
    } } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h3_mission", id: String(ctx.missionCode) }),
  },
  {
    op: "h3_weekly_region_policy",
    domain: "H",
    action: "调整每周任务地区映射",
    amplifies: true,
    type: "acct",
    gateLabel: "需要审批（发起人和审批人不能是同一人）",
    targetType: "config",
    buildCommand: (ctx) => ({ domain: "H", op: "h3_weekly_region_policy", params: {
      expectedRevision: ctx.expectedRevision, mappings: ctx.mappings,
      ...(ctx.expectedRevision === 0 ? { effectiveFrom: ctx.effectiveFrom, lastLegacyInstanceKey: ctx.lastLegacyInstanceKey } : {}),
    } }),
    buildTarget: () => ({ domain: "H", type: "config", id: "growth.h3.weekly-region-policy" }),
  },
  {
    op: "h1_phase_dial",
    domain: "H",
    action: "Phase 月度旋钮放大",
    amplifies: true,
    type: "param",
    gateLabel: "超管",
    targetType: "growth_phase_dial",
    buildCommand: (ctx) => ({ domain: "H", op: "h1_phase_dial",
      params: { month: Number(ctx.month), dialKey: String(ctx.dialKey), value: String(ctx.value) } }),
    buildTarget: (ctx) => ({ domain: "H", type: "growth_phase_dial", id: `${String(ctx.month)}:${String(ctx.dialKey)}` }),
  },
  // H1 phase 控制(control/override)
  {
    op: "h1_phase_control",
    domain: "H",
    action: "Phase 切换控制",
    amplifies: false, // 配置/状态变更,不动资金
    type: "param",
    gateLabel: "门槛者",
    targetType: "growth_phase_control",
    buildCommand: (ctx) => ({ domain: "H", op: "h1_phase_control",
      params: { controlKey: String(ctx.controlKey), value: String(ctx.value) } }),
    buildTarget: (ctx) => ({ domain: "H", type: "growth_phase_control", id: String(ctx.controlKey) }),
  },
  {
    op: "h1_phase_override",
    domain: "H",
    action: "撤销 Phase override",
    amplifies: false, // 配置标记,不动资金
    type: "param",
    gateLabel: "门槛者",
    targetType: "growth_phase_override",
    buildCommand: (ctx) => ({ domain: "H", op: "h1_phase_override",
      params: { overrideId: String(ctx.overrideId), disabled: Boolean(ctx.disabled) } }),
    buildTarget: (ctx) => ({ domain: "H", type: "growth_phase_override", id: String(ctx.overrideId) }),
  },
  // H2 trial 会话(cancel/charge 共享 trial_session:{sid} 互斥锁)
  {
    op: "h2_trial_cancel",
    domain: "H",
    action: "强制取消试用会话",
    amplifies: false, // 状态变更,不动资金
    type: "sos",
    gateLabel: "门槛者",
    targetType: "trial_session",
    buildCommand: (ctx) => ({ domain: "H", op: "h2_trial_cancel",
      params: { sid: String(ctx.sid) } }),
    buildTarget: (ctx) => ({ domain: "H", type: "trial_session", id: String(ctx.sid) }),
  },
  {
    op: "h2_trial_charge",
    domain: "H",
    action: "强制触发试用扣款",
    amplifies: true, // 硬=true,直接动 USDT 台账(postLedgerEntry OUT,金额由 trialChargeAmount() 实时算)
    type: "fund",
    gateLabel: "门槛者",
    targetType: "trial_session",
    buildCommand: (ctx) => ({ domain: "H", op: "h2_trial_charge",
      params: { sid: String(ctx.sid) } }),
    buildTarget: (ctx) => ({ domain: "H", type: "trial_session", id: String(ctx.sid) }),
  },
  // H5 checkin 规则(ruleKey 短形式:baseline/bonus7/p15/p2/broken;后端 raw=canonical,normalizeCheckInRuleKey 有别名但 op 表用短形式)
  {
    op: "h5_checkin_rule",
    domain: "H",
    action: "签到规则调整",
    amplifies: false, // 配置变更,不动资金
    type: "param",
    gateLabel: "门槛者",
    targetType: "checkin_rule",
    buildCommand: (ctx) => ({ domain: "H", op: "h5_checkin_rule",
      params: {
        ruleKey: String(ctx.ruleKey),
        value: String(ctx.value),
        expectedValue: String(ctx.expectedValue),
      } }),
    buildTarget: (ctx) => ({ domain: "H", type: "checkin_rule", id: String(ctx.ruleKey) }),
  },
  {
    op: "h5_streak_milestone", domain: "H", action: "放宽连签里程碑奖励", amplifies: true, type: "fund",
    gateLabel: "另一位超级管理员", targetType: "h5_streak_milestone",
    buildCommand: (ctx) => ({ domain: "H", op: "h5_streak_milestone", params: { values: {
      milestoneId: Number(ctx.milestoneId), reward: String(ctx.reward), expectedReward: String(ctx.expectedReward),
    } } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h5_streak_milestone", id: String(ctx.milestoneId) }),
  },
  {
    op: "h5_power_up_config", domain: "H", action: "放宽连签权益", amplifies: true, type: "fund",
    gateLabel: "另一位超级管理员", targetType: "h5_power_up",
    buildCommand: (ctx) => ({ domain: "H", op: "h5_power_up_config", params: { values: {
      powerUpId: Number(ctx.powerUpId), day: Number(ctx.day), note: String(ctx.note), expectedDay: Number(ctx.expectedDay), expectedNote: String(ctx.expectedNote),
    } } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h5_power_up", id: String(ctx.powerUpId) }),
  },
  {
    op: "h5_earn_milestone", domain: "H", action: "放宽收益里程碑", amplifies: true, type: "fund",
    gateLabel: "另一位超级管理员", targetType: "h5_earn_milestone",
    buildCommand: (ctx) => ({ domain: "H", op: "h5_earn_milestone", params: { values: {
      milestoneKey: String(ctx.milestoneKey), thresholdUsd: String(ctx.thresholdUsd), rewardNex: String(ctx.rewardNex),
      expectedThresholdUsd: String(ctx.expectedThresholdUsd), expectedRewardNex: String(ctx.expectedRewardNex),
    } } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h5_earn_milestone", id: String(ctx.milestoneKey) }),
  },
  {
    op: "h8_reward_param_change",
    domain: "H",
    action: "放宽新人礼与邀请奖励",
    amplifies: true,
    type: "fund",
    gateLabel: "另一位具备 A2 审批权限的超管",
    targetType: "h8_reward_policy",
    buildCommand: (ctx) => ({ domain: "H", op: "h8_reward_param_change", params: { values: {
      key: String(ctx.key), value: String(ctx.value), expectedVersion: ctx.expectedVersion,
    } } }),
    buildTarget: () => ({ domain: "H", type: "h8_reward_policy", id: "current" }),
  },
  {
    op: "h8_referral_settlement",
    domain: "H",
    action: "执行邀请奖励真实结算",
    amplifies: true,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "referral_settlement_batch",
    buildCommand: (ctx) => ({ domain: "H", op: "h8_referral_settlement",
      params: {
        limit: Number(ctx.limit),
        expectedH8Version: Number(ctx.expectedH8Version),
        expectedRhythmMonth: Number(ctx.expectedRhythmMonth),
        rewardSnapshotHash: String(ctx.rewardSnapshotHash),
      } }),
    buildTarget: () => ({ domain: "H", type: "referral_settlement_batch", id: "pending" }),
  },
  {
    op: "h8_referral_settlement_user",
    domain: "H",
    action: "执行指定新人邀请奖励结算",
    amplifies: true,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "referral_settlement_batch",
    buildCommand: (ctx) => {
      const invitedUserId = Number(ctx.invitedUserId);
      if (!/^[1-9]\d*$/.test(String(ctx.invitedUserId)) || !Number.isSafeInteger(invitedUserId)) {
        throw new Error("请填写有效的新人用户 ID");
      }
      return { domain: "H", op: "h8_referral_settlement_user", params: {
        invitedUserId,
        expectedH8Version: Number(ctx.expectedH8Version),
        expectedRhythmMonth: Number(ctx.expectedRhythmMonth),
        rewardSnapshotHash: String(ctx.rewardSnapshotHash),
      } };
    },
    // 与批量结算共用审批锁，避免两个待审批方案交叉发奖。
    buildTarget: () => ({ domain: "H", type: "referral_settlement_batch", id: "pending" }),
  },
  // —— I 域内容(批 8) ——
  // buildCommand params 严格对齐后端 OpsTrustDisclosureService.replay(委托架构:I3/I7 委托另 2 service)。
  // I3 CAP: only A2 replay calls updateApprovedCapRule (0e301ad5); direct PATCH is rejected.
  {
    op: "i3_cap_adjust",
    domain: "I",
    action: "调整通知优先级 CAP",
    amplifies: false, // 容量配置,不动资金
    type: "param",
    gateLabel: "门槛者",
    targetType: "notification_cap",
    buildCommand: (ctx) => ({ domain: "I", op: "i3_cap_adjust",
      params: {
        tier: String(ctx.tier),
        cap: String(ctx.cap),
        expectedCap: String(ctx.expectedCap),
      } }),
    buildTarget: (ctx) => ({ domain: "I", type: "notification_cap", id: String(ctx.tier) }),
  },
  // I4 信任版块 publish/rollback/archive 共享 trust_section:{sectionKey} 锁(1 op + action 分发,replay switch action)
  {
    op: "i4_trust_section_manage",
    domain: "I",
    action: "信任版块发布/回滚/下架",
    amplifies: false, // 对外内容,不动账本
    type: "param",
    gateLabel: "门槛者",
    targetType: "trust_section",
    buildCommand: (ctx) => ({ domain: "I", op: "i4_trust_section_manage",
      params: {
        sectionKey: String(ctx.sectionKey),
        action: String(ctx.action),
        version: ctx.version != null ? String(ctx.version) : null, // publish 用
        expectedRevision: ctx.expectedRevision != null ? Number(ctx.expectedRevision) : null,
        expectedVersion: ctx.expectedVersion != null ? String(ctx.expectedVersion) : null,
        expectedStatus: ctx.expectedStatus != null ? String(ctx.expectedStatus) : null,
        targetVersion: ctx.targetVersion != null ? String(ctx.targetVersion) : null, // rollback 用
        dataSourceStatement: String(ctx.dataSourceStatement ?? ""),
        bilingualConfirmed: ctx.bilingualConfirmed === true,
      } }),
    buildTarget: (ctx) => ({ domain: "I", type: "trust_section", id: String(ctx.sectionKey) }),
  },
  // I5 披露发布(publishDisclosure · 法域 jurisdiction 锁 · amplifies false)
  {
    op: "i5_disclosure_publish",
    domain: "I",
    action: "发布披露新版",
    amplifies: false, // 条款重签非熔断,不动账本
    type: "param",
    gateLabel: "门槛者",
    targetType: "disclosure_jurisdiction",
    buildCommand: (ctx) => ({ domain: "I", op: "i5_disclosure_publish",
      params: {
        jurisdiction: String(ctx.jurisdiction),
        version: String(ctx.version),
        expectedRevision: ctx.expectedRevision == null ? null : Number(ctx.expectedRevision),
        expectedContentHash: String(ctx.contentHash ?? ""),
      } }),
    buildTarget: (ctx) => ({ domain: "I", type: "disclosure_jurisdiction", id: String(ctx.jurisdiction) }),
  },
  {
    op: "i5_matrix_configure",
    domain: "I",
    action: "配置披露法域版本矩阵",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "disclosure_jurisdiction",
    buildCommand: (ctx) => ({ domain: "I", op: "i5_matrix_configure", params: {
      jurisdictionCode: String(ctx.jurisdictionCode),
      jurisdictionName: String(ctx.jurisdictionName),
      countryCodes: Array.isArray(ctx.countryCodes) ? ctx.countryCodes.map(String) : [],
      version: String(ctx.version),
      status: "DRAFT",
      expectedVersion: String(ctx.expectedVersion ?? ""),
      expectedStatus: String(ctx.expectedStatus ?? ""),
      expectedCountryCodes: Array.isArray(ctx.expectedCountryCodes) ? ctx.expectedCountryCodes.map(String) : [],
    } }),
    buildTarget: (ctx) => ({ domain: "I", type: "disclosure_jurisdiction", id: String(ctx.jurisdictionCode) }),
  },
  {
    op: "i5_matrix_archive",
    domain: "I",
    action: "归档披露法域版本矩阵",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "disclosure_jurisdiction",
    buildCommand: (ctx) => ({ domain: "I", op: "i5_matrix_archive", params: {
      jurisdiction: String(ctx.jurisdiction),
      expectedVersion: String(ctx.expectedVersion ?? ""),
      expectedStatus: String(ctx.expectedStatus ?? ""),
    } }),
    buildTarget: (ctx) => ({ domain: "I", type: "disclosure_jurisdiction", id: String(ctx.jurisdiction) }),
  },
  {
    op: "i5_jurisdiction_status",
    domain: "I",
    action: "调整披露法域状态",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "disclosure_jurisdiction",
    buildCommand: (ctx) => ({ domain: "I", op: "i5_jurisdiction_status", params: {
      jurisdiction: String(ctx.jurisdiction),
      status: String(ctx.status),
      expectedRevision: Number(ctx.expectedRevision),
    } }),
    buildTarget: (ctx) => ({ domain: "I", type: "disclosure_jurisdiction", id: String(ctx.jurisdiction) }),
  },
  {
    op: "i5_jurisdiction_delete",
    domain: "I",
    action: "删除未使用披露法域",
    amplifies: false,
    type: "param",
    gateLabel: "门槛者",
    targetType: "disclosure_jurisdiction",
    buildCommand: (ctx) => ({ domain: "I", op: "i5_jurisdiction_delete", params: {
      jurisdiction: String(ctx.jurisdiction),
      expectedRevision: Number(ctx.expectedRevision),
    } }),
    buildTarget: (ctx) => ({ domain: "I", type: "disclosure_jurisdiction", id: String(ctx.jurisdiction) }),
  },
  // I5 受限动作范围调整(updateGateScope · 全仓单例锁 restricted-actions · amplifies 放松资金类合规拦截)
  {
    op: "i5_gate_adjust",
    domain: "I",
    action: "调整披露受限动作范围",
    amplifies: true, // 移出范围 = 放松合规拦截;前端按纳入方向可覆盖为 false
    type: "param",
    gateLabel: "门槛者",
    targetType: "disclosure_gate",
    buildCommand: (ctx) => ({ domain: "I", op: "i5_gate_adjust",
      params: {
        scope: String(ctx.scope),
        expectedScope: String(ctx.expectedScope ?? ""),
      } }),
    buildTarget: () => ({ domain: "I", type: "disclosure_gate", id: "restricted-actions" }),
  },
  // I7 课程奖励调整(updateCourseReward · courseId 锁 · amplifies 放大未来 NEX 流出,B1 红线前置)
  {
    op: "i7_course_first_publish", domain: "I", action: "首次发布奖励课程", amplifies: true, type: "fund", gateLabel: "超管", targetType: "learning_course_activation",
    buildCommand: (ctx) => ({ domain: "I", op: "i7_course_first_publish", params: {
      courseId: ctx.courseId, version: ctx.version, expectedRevision: ctx.expectedRevision,
      expectedCurrentVersion: ctx.expectedCurrentVersion, expectedCurrentRevision: ctx.expectedCurrentRevision,
      expectedCurrentStatus: ctx.expectedCurrentStatus,
    } }),
    buildTarget: (ctx) => ({ domain: "I", type: "learning_course_activation", id: String(ctx.courseId) }),
  },
  {
    op: "i7_course_version_publish", domain: "I", action: "发布奖励课程版本", amplifies: true, type: "fund", gateLabel: "超管", targetType: "learning_course_activation",
    buildCommand: (ctx) => ({ domain: "I", op: "i7_course_version_publish", params: {
      courseId: ctx.courseId, version: ctx.version, expectedRevision: ctx.expectedRevision,
      expectedCurrentVersion: ctx.expectedCurrentVersion, expectedCurrentRevision: ctx.expectedCurrentRevision,
      expectedCurrentStatus: ctx.expectedCurrentStatus,
    } }),
    buildTarget: (ctx) => ({ domain: "I", type: "learning_course_activation", id: String(ctx.courseId) }),
  },
  {
    op: "i7_course_version_rollback", domain: "I", action: "回滚至有奖励的课程版本", amplifies: true, type: "fund", gateLabel: "超管", targetType: "learning_course_activation",
    buildCommand: (ctx) => ({ domain: "I", op: "i7_course_version_rollback", params: {
      courseId: ctx.courseId, version: ctx.version, expectedRevision: ctx.expectedRevision,
      expectedCurrentVersion: ctx.expectedCurrentVersion, expectedCurrentRevision: ctx.expectedCurrentRevision,
      expectedCurrentStatus: ctx.expectedCurrentStatus,
    } }),
    buildTarget: (ctx) => ({ domain: "I", type: "learning_course_activation", id: String(ctx.courseId) }),
  },
  {
    op: "h4_event_rule_enable", domain: "H", action: "启用活动或放宽转盘资金护栏", amplifies: true, type: "fund", gateLabel: "超管", targetType: "h4_event_rule",
    buildCommand: (ctx) => ({ domain: "H", op: "h4_event_rule_enable", params: { values: ctx } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h4_event_rule", id: String(ctx.eventCode) }),
  },
  {
    op: "h4_genesis_raffle_open", domain: "H", action: "启用活动或放宽转盘资金护栏", amplifies: true, type: "fund", gateLabel: "超管", targetType: "h4_genesis_raffle",
    buildCommand: (ctx) => ({ domain: "H", op: "h4_genesis_raffle_open", params: { values: ctx } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h4_genesis_raffle", id: String(ctx.id) }),
  },
  {
    op: "h4_wheel_guard_create", domain: "H", action: "启用活动或放宽转盘资金护栏", amplifies: true, type: "fund", gateLabel: "超管", targetType: "h4_wheel_guard",
    buildCommand: (ctx) => ({ domain: "H", op: "h4_wheel_guard_create", params: { values: ctx } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h4_wheel_guard", id: String(ctx.guardKey) }),
  },
  {
    op: "h4_wheel_guard_update", domain: "H", action: "启用活动或放宽转盘资金护栏", amplifies: true, type: "fund", gateLabel: "超管", targetType: "h4_wheel_guard",
    buildCommand: (ctx) => ({ domain: "H", op: "h4_wheel_guard_update", params: { values: ctx } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h4_wheel_guard", id: String(ctx.guardKey) }),
  },
  {
    op: "h4_legacy_event_open", domain: "H", action: "开放旧活动资金奖励", amplifies: true, type: "fund", gateLabel: "超管", targetType: "h4_legacy_event",
    buildCommand: (ctx) => ({ domain: "H", op: "h4_legacy_event_open", params: { values: ctx } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h4_legacy_event", id: String(ctx.eventCode) }),
  },
  {
    op: "h4_legacy_event_reward_update", domain: "H", action: "提高旧活动奖励", amplifies: true, type: "fund", gateLabel: "超管", targetType: "h4_legacy_event",
    buildCommand: (ctx) => ({ domain: "H", op: "h4_legacy_event_reward_update", params: { values: ctx } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h4_legacy_event", id: String(ctx.eventCode) }),
  },
  {
    op: "h4_wheel_tier_create", domain: "H", action: "新增转盘奖项", amplifies: true, type: "fund", gateLabel: "超管", targetType: "h4_wheel_pool",
    buildCommand: (ctx) => ({ domain: "H", op: "h4_wheel_tier_create", params: { values: ctx } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h4_wheel_pool", id: "ACTIVE_POOL" }),
  },
  {
    op: "h4_wheel_tier_update", domain: "H", action: "放宽转盘奖项配置", amplifies: true, type: "fund", gateLabel: "超管", targetType: "h4_wheel_pool",
    buildCommand: (ctx) => ({ domain: "H", op: "h4_wheel_tier_update", params: { values: ctx } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h4_wheel_pool", id: "ACTIVE_POOL" }),
  },
  {
    op: "h4_wheel_tier_delete", domain: "H", action: "删除转盘奖项并提高安慰奖", amplifies: true, type: "fund", gateLabel: "超管", targetType: "h4_wheel_pool",
    buildCommand: (ctx) => ({ domain: "H", op: "h4_wheel_tier_delete", params: { values: ctx } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h4_wheel_pool", id: "ACTIVE_POOL" }),
  },
  {
    op: "h4_wheel_probabilities_update", domain: "H", action: "提高转盘奖项概率", amplifies: true, type: "fund", gateLabel: "超管", targetType: "h4_wheel_pool",
    buildCommand: (ctx) => ({ domain: "H", op: "h4_wheel_probabilities_update", params: { values: ctx } }),
    buildTarget: (ctx) => ({ domain: "H", type: "h4_wheel_pool", id: "ACTIVE_POOL" }),
  },
  {
    op: "i7_course_reward_adjust",
    domain: "I",
    action: "课程奖励调整",
    amplifies: true, // rewardNex↑ 放大 NEX 流出
    type: "fund",
    gateLabel: "门槛者",
    targetType: "learning_course",
    buildCommand: (ctx) => ({ domain: "I", op: "i7_course_reward_adjust",
      params: { courseId: String(ctx.courseId), rewardNex: ctx.rewardNex } }),
    buildTarget: (ctx) => ({ domain: "I", type: "learning_course", id: String(ctx.courseId) }),
  },
  {
    op: "i7_course_reward_range_adjust",
    domain: "I",
    action: "放宽课程奖励范围",
    amplifies: true, // 任一边放宽：课程能填的奖励变多（B154）
    type: "fund",
    gateLabel: "超管",
    targetType: "learning_reward_range",
    buildCommand: (ctx) => ({ domain: "I", op: "i7_course_reward_range_adjust",
      params: { min: ctx.min, max: ctx.max, expectedRevision: ctx.expectedRevision } }),
    buildTarget: () => ({ domain: "I", type: "learning_reward_range", id: "active" }),
  },
  // —— F 域网络(批 9) ——
  {
    op: "f_seven_layer_activation",
    domain: "F",
    action: "团队购买奖励结算状态调整",
    amplifies: true,
    type: "fund",
    gateLabel: "另一位审批管理员",
    targetType: "seven_layer_activation",
    buildCommand: (ctx) => ({ domain: "F", op: "f_seven_layer_activation", params: {
      action: ctx.action, expectedSevenLayerRevision: ctx.expectedSevenLayerRevision, expectedPolicyVersion: ctx.expectedPolicyVersion,
    } }),
    buildTarget: () => ({ domain: "F", type: "seven_layer_activation", id: "current" }),
  },
  {
    op: "f_direct_referral_policy",
    domain: "F",
    action: "好友奖励设置整组调整",
    amplifies: true,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "direct_referral_policy",
    buildCommand: (ctx) => ({ domain: "F", op: "f_direct_referral_policy", params: {
      schemaVersion: 2,
      expectedVersion: ctx.expectedVersion,
      expectedSevenLayerRevision: ctx.expectedSevenLayerRevision,
      purchaseSplit: ctx.purchaseSplit, deviceEarning: ctx.deviceEarning,
    } }),
    buildTarget: () => ({ domain: "F", type: "direct_referral_policy", id: "current" }),
  },
  // 4 polymorphic op:后端 OpsTeamService 单端点 /commissions/config/{key} 按 key 分发,
  // replay switch 4 op 全部 params {key, value}(commit afe51f2)。锁 target id 从 key 派生(对齐后端查锁 countActiveByTarget)。
  // f_config: ACTIVE_KEYS 数值政策(directRoyaltyPct/binary-rate/pool-ratio 等)。amplifies true(资金类政策放大佣金流出)。
  {
    op: "f_config",
    domain: "F",
    action: "团队奖励参数调整",
    amplifies: true, // 资金类政策放大(royalty/match/pool)
    type: "fund",
    gateLabel: "门槛者",
    targetType: "team_config",
    buildCommand: (ctx) => ({ domain: "F", op: "f_config",
      params: { key: String(ctx.key), value: String(ctx.value) } }),
    // 后端查锁 countActiveByTarget("F","team_config",key) → id = key
    buildTarget: (ctx) => ({ domain: "F", type: "team_config", id: String(ctx.key) }),
  },
  {
    op: "f_config_batch",
    domain: "F",
    action: "网络参数整批原子调整",
    amplifies: true,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "ui_config",
    buildCommand: (ctx) => ({ domain: "F", op: "f_config_batch", params: { changes: ctx.changes } }),
    buildTarget: (ctx) => ({ domain: "F", type: "ui_config", id: `batch:${String(ctx.sourceDomain ?? "F")}` }),
    buildTargets: (ctx) => (Array.isArray(ctx.changes) ? ctx.changes : []).map((item) => {
      const change = item as { key?: unknown };
      return { domain: "F", type: fConfigBatchTargetType(String(change.key ?? "")), id: String(change.key ?? "") };
    }),
  },
  // f_ui_config: UI keys toggle/文案(F.vrank.permanent/F.binary.paused/F.leaderboard.paused 等)。amplifies false。
  {
    op: "f_ui_config",
    domain: "F",
    action: "网络 UI 开关/文案配置",
    amplifies: false, // toggle/文案,不动资金
    type: "param",
    gateLabel: "门槛者",
    targetType: "ui_config",
    buildCommand: (ctx) => ({ domain: "F", op: "f_ui_config",
      params: { key: String(ctx.key), value: String(ctx.value),
        ...(ctx.expectedVersion === undefined ? {} : { expectedMonthlyQuota: Number(ctx.expectedVersion) }),
        ...(ctx.expectedMaterialRevision === undefined ? {} : { expectedMaterialRevision: Number(ctx.expectedMaterialRevision) }) } }),
    // 大使处置锁原申请；其他参数继续锁 ui_config/key，与后端特化目标保持一致。
    buildTarget: (ctx) => {
      const applicationId = String(ctx.key).match(/^F\.ambassador\.(\d+)\.status$/)?.[1];
      return { domain: "F", type: applicationId ? "ambassador_application" : "ui_config", id: applicationId ?? String(ctx.key) };
    },
  },
  // 6cda1e99: bootstrap is one approved command, never fourteen single-field updates.
  {
    op: "f_unilevel_bootstrap",
    domain: "F",
    action: "首次配置 L1–L7 团队购买奖励",
    amplifies: true,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "unilevel_rule",
    buildCommand: (ctx) => ({ domain: "F", op: "f_unilevel_bootstrap",
      params: { expectedVersion: 0, layers: ctx.layers } }),
    buildTarget: () => ({ domain: "F", type: "unilevel_rule", id: "bootstrap" }),
  },
  // f_unilevel_rule: F.unilevel.L{n}(usdtRate) / F.unilevel.nex.L{n}(nexPerUsd)。amplifies true(费率放大佣金流出)。
  {
    op: "f_unilevel_rule",
    domain: "F",
    action: "L1–L7 奖励比例调整",
    amplifies: true, // 费率放大佣金流出
    type: "fund",
    gateLabel: "门槛者",
    targetType: "unilevel_rule",
    buildCommand: (ctx) => ({ domain: "F", op: "f_unilevel_rule",
      params: { key: String(ctx.key), value: String(ctx.value) } }),
    // 后端查锁 countActiveByTarget("F","unilevel_rule","L"+layerNo) → id 从 key 解析 L+layerNo
    // F.unilevel.L3 → "L3", F.unilevel.nex.L3 → "L3"(对齐后端 unilevelLayerNo(key)+"L")
    buildTarget: (ctx) => {
      const m = String(ctx.key).match(/F\.unilevel\.(?:nex\.)?L(\d+)/);
      return { domain: "F", type: "unilevel_rule", id: m ? "L" + m[1] : String(ctx.key) };
    },
  },
  // f_commission_status: F.commission.{eventId}.status(state)。amplifies true ⚠ 动资金 postLedgerEntry(解锁放大可提余额)。
  {
    op: "f_commission_status",
    domain: "F",
    action: "奖励记录处置",
    amplifies: true, // 硬=true,动资金 postLedgerEntry(解锁方向 IN/PENDING 放大可提余额)
    type: "fund",
    gateLabel: "门槛者",
    targetType: "commission_event",
    buildCommand: (ctx) => ({ domain: "F", op: "f_commission_status",
      params: { key: String(ctx.key), value: String(ctx.value), expectedVersion: Number(ctx.expectedVersion) } }),
    // 后端查锁 countActiveByTarget("F","commission_event",eventId) → id 从 key 解析 eventId
    // F.commission.{eventId}.status → eventId(对齐后端 commissionStatusEventId(key))
    buildTarget: (ctx) => {
      const key = String(ctx.key);
      const prefix = "F.commission.";
      const suffix = ".status";
      let id = key;
      if (key.startsWith(prefix) && key.endsWith(suffix)) {
        id = key.substring(prefix.length, key.length - suffix.length);
      }
      return { domain: "F", type: "commission_event", id };
    },
  },
  {
    op: "f5_commission_reverse",
    domain: "F",
    action: "冲正奖励记录",
    amplifies: false,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "commission_event",
    buildCommand: (ctx) => ({ domain: "F", op: "f5_commission_reverse", params: {
      commissionId: String(ctx.commissionId), refundRef: String(ctx.refundRef),
    } }),
    buildTarget: (ctx) => ({ domain: "F", type: "commission_event", id: String(ctx.commissionId) }),
  },
  {
    op: "f5_commission_reissue",
    domain: "F",
    action: "批量补发奖励",
    amplifies: true,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "commission_event",
    buildCommand: (ctx) => ({ domain: "F", op: "f5_commission_reissue", params: {
      commissionIds: ctx.commissionIds,
    } }),
    buildTargets: (ctx) => [...new Set((ctx.commissionIds as string[]).map(String))]
      .sort().map((id) => ({ domain: "F", type: "commission_event", id })),
    buildTarget: (ctx) => ({ domain: "F", type: "commission_event", id: String((ctx.commissionIds as string[])[0] ?? "") }),
  },
  {
    op: "f5_commission_suspension",
    domain: "F",
    action: "暂停或恢复用户奖励",
    amplifies: false,
    type: "acct",
    gateLabel: "门槛者",
    targetType: "commission_user_kind",
    buildCommand: (ctx) => ({ domain: "F", op: "f5_commission_suspension", params: {
      userId: Number(ctx.userId), kinds: ctx.kinds, suspended: Boolean(ctx.suspended),
    } }),
    buildTarget: (ctx) => ({
      domain: "F", type: "commission_user_kind",
      id: `${String(ctx.userId)}:${[...(ctx.kinds as string[])].map(String).sort().join(",")}`,
    }),
  },
  {
    op: "f_vrank_bootstrap",
    domain: "F",
    action: "首次配置 V0–V8 会员等级",
    amplifies: true,
    type: "param",
    gateLabel: "门槛者",
    targetType: "vrank_bootstrap",
    buildCommand: (ctx) => ({ domain: "F", op: "f_vrank_bootstrap", params: { ranks: ctx.ranks } }),
    buildTarget: () => ({ domain: "F", type: "vrank_bootstrap", id: "current" }),
  },
  {
    op: "f1_rank_policy_change",
    domain: "F",
    action: "放宽晋升条件或增加资金奖励",
    amplifies: true,
    type: "fund",
    gateLabel: "超管",
    targetType: "vrank_policy",
    buildCommand: (ctx) => ({ domain: "F", op: "f1_rank_policy_change", params: { values: ctx.values } }),
    buildTarget: (ctx) => ({ domain: "F", type: "vrank_policy", id: String(ctx.rank) }),
  },
  {
    // C1 修改邀请人（B166）：只给超级管理员发起和审批，审批人不能是提交人；对象锁由后端从 U、Q 派生，这里的 target 只作页面上的显示。
    op: "c1_user_sponsor_change",
    domain: "C",
    action: "修改邀请人",
    amplifies: false,
    type: "acct",
    gateLabel: "超级管理员",
    targetType: "sponsor_change",
    buildCommand: (ctx) => ({ domain: "C", op: "c1_user_sponsor_change", params: {
      subjectUserNo: String(ctx.subjectUserNo),
      newSponsorUserNo: String(ctx.newSponsorUserNo),
      previewVersion: String(ctx.previewVersion),
    } }),
    buildTarget: (ctx) => ({ domain: "C", type: "sponsor_change", id: String(ctx.subjectUserNo) }),
  },
  {
    op: "f_vrank_override",
    domain: "F",
    action: "V-Rank 手动晋升/降级",
    amplifies: true,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "vrank_override",
    buildCommand: (ctx) => ({ domain: "F", op: "f_vrank_override", params: {
      userId: Number(ctx.userId),
      targetV: String(ctx.targetV),
      direction: String(ctx.direction),
    } }),
    buildTarget: (ctx) => ({ domain: "F", type: "vrank_override", id: String(ctx.userId) }),
  },
  {
    op: "f_reward_payout_action",
    domain: "F",
    action: "V-Rank 奖励派发处置",
    amplifies: true,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "vrank_reward_payout",
    buildCommand: (ctx) => ({ domain: "F", op: "f_reward_payout_action", params: {
      payoutId: String(ctx.payoutId),
      action: String(ctx.action),
      ...(ctx.action === "reverse" && typeof ctx.usedVoucherClawback === "boolean" ? { usedVoucherClawback: ctx.usedVoucherClawback } : {}),
    } }),
    buildTarget: (ctx) => ({ domain: "F", type: "vrank_reward_payout", id: String(ctx.payoutId) }),
  },
  {
    op: "f4_pool_settle",
    domain: "F",
    action: "团队激励池提前结算",
    amplifies: true,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "leadership_pool_settlement",
    buildCommand: () => ({ domain: "F", op: "f4_pool_settle", params: {} }),
    buildTarget: (ctx) => ({
      domain: "F",
      type: "leadership_pool_settlement",
      id: String(ctx.weekKey || "current-week"),
    }),
  },
  {
    op: "f4_leaderboard_period_payout",
    domain: "F",
    action: "排行榜周期奖池派发",
    amplifies: true,
    type: "fund",
    gateLabel: "门槛者",
    targetType: "leaderboard_settlement",
    buildCommand: (ctx) => ({ domain: "F", op: "f4_leaderboard_period_payout", params: {
      period: String(ctx.period),
      ...(ctx.periodKey === undefined ? {} : { periodKey: String(ctx.periodKey) }),
    } }),
    buildTarget: (ctx) => ({
      domain: "F",
      type: "leaderboard_settlement",
      id: String(ctx.period),
    }),
  },
  // —— L 域 BI(批 9) ——
  // l5_task_approve: OpsBiService.reportAction(reportId,"APPROVE")。锁 report/reportId。amplifies false(状态推进非资金)。
  {
    op: "l5_task_approve",
    domain: "L",
    action: "审批放行导出/监管报告",
    amplifies: false, // 状态推进非资金
    type: "param",
    gateLabel: "门槛者",
    targetType: "report",
    buildCommand: (ctx) => ({ domain: "L", op: "l5_task_approve",
      params: { reportId: String(ctx.reportId) } }),
    buildTarget: (ctx) => ({ domain: "L", type: "report", id: String(ctx.reportId) }),
  },
];

export function findHighOp(op: string): HighOpDef | undefined {
  return HIGH_OPS.find((o) => o.op === op);
}

/**
 * F 域 UI key 资金放大判定(对齐后端 OpsTeamService.loosensPayoutControlUiKey 的 key 白名单)。
 *
 * 后端 loosensPayoutControlUiKey 运行时按 old/new 值方向性兜底(费率/比例上调=放大;threshold 下调=放大);
 * 前端 A2 提案按 key 标记 amplifies=true,使 A2 队列行与 OperationConfirmModal 一致显「🔥 放大流出」,
 * 避免「弹窗显 🔥 但 A2 队列丢 🔥」的前后端映射分裂(验收 5.12 缺口 ②)。
 *
 * F.unilevel.L{n} / F.unilevel.nex.L{n}(版税费率)由 resolveFOp 路由到 f_unilevel_rule(amplifies=true),不在此静态集,
 * 但 isFFundAmplifyingKey 一并覆盖,保单源真值。
 */
export const F_FUND_AMPLIFYING_UI_KEYS: ReadonlySet<string> = new Set([
  "F.cooldown",              // F2 佣金冷却缩短 → 放大未来可提余额释放
  "F.binary.matchRate",      // F3 平衡匹配比例上调 → 放大佣金流出
  "F.binary.threshold",      // F3 两轨结算门槛下调 → 放大(更低门槛触发更多结算)
  "F.pool.ratio",            // F4 领导池比例上调 → 放大池子流出
  "F.pool.top1MaxPct",       // F4 Top1 集中度上限上调 → 放大头部虹吸
  "F.pool.top5MaxPct",       // F4 Top5 集中度上限上调 → 放大头部虹吸
  "F.pool.periodPrize",      // F4 4 周期榜单奖池上调 → 放大奖池流出
  "F.promo.weekMultiplier",  // F2 promo 周倍率上调 → 放大佣金
  "F.peer.rate",             // F2 peer 平级比例上调 → 放大佣金
]);

/** 给定 F 域 config key,返回是否为「资金放大」类(对齐后端 loosensPayoutControlUiKey)。 */
export function isFFundAmplifyingKey(key: string): boolean {
  if (!key) return false;
  if (F_FUND_AMPLIFYING_UI_KEYS.has(key)) return true;
  // F.unilevel.L{n} / F.unilevel.nex.L{n}(版税费率,放大佣金流出)→ resolveFOp 路由到 f_unilevel_rule(amplifies=true)
  return /^F\.unilevel\.(?:nex\.)?L\d+$/.test(key);
}

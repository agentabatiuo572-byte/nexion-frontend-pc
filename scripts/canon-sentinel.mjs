#!/usr/bin/env node
/**
 * L3d/L5 canon-number sentinel.
 *
 * Reads docs/remediation/canon-numbers.json, then extracts the same business
 * constants from Admin, UniApp and backend sources. The gate fails on numeric drift,
 * so a display copy update cannot silently fork core economics.
 *
 * 2026-06-26: H5 reference workspace retired.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveNexionAppRoot, resolveNexionBackendRoot } from "./lib/nexion-workspace-paths.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// 与 verify 的预检共用同一个解析器，避免预检认出 NX1.0-UniApp、齿轮却仍硬读旧目录名。
const UNI_ROOT = resolveNexionAppRoot({ adminRoot: ROOT });
const BACKEND_ROOT = resolveNexionBackendRoot({ adminRoot: ROOT });
const CANON_PATH = path.join(ROOT, "docs", "remediation", "canon-numbers.json");

function read(file) {
  return fs.readFileSync(file, "utf8");
}

function readIfExists(file) {
  return fs.existsSync(file) ? read(file) : null;
}

function numberFrom(raw) {
  const n = Number(String(raw).replace(/_/g, ""));
  if (!Number.isFinite(n)) throw new Error(`Cannot parse number: ${raw}`);
  return n;
}

function approxEqual(a, b, tolerance = 1e-9) {
  return Math.abs(Number(a) - Number(b)) <= tolerance;
}

function extractConstNumber(src, name) {
  const re = new RegExp(`(?:export\\s+)?const\\s+${name}\\s*=\\s*(-?[0-9][0-9_]*(?:\\.[0-9]+)?)`);
  const match = src.match(re);
  return match ? numberFrom(match[1]) : null;
}

function extractRecord(src, name) {
  const start = src.search(new RegExp(`(?:export\\s+)?const\\s+${name}\\s*[:=]`));
  if (start < 0) return null;
  const after = src.slice(start);
  const open = after.indexOf("{");
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < after.length; i += 1) {
    const ch = after[i];
    if (ch === "{") depth += 1;
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) return after.slice(open + 1, i);
    }
  }
  return null;
}

function parseNumberRecord(src, name) {
  const body = extractRecord(src, name);
  if (!body) return null;
  const out = {};
  for (const match of body.matchAll(/([A-Za-z0-9_]+)\s*:\s*(-?[0-9][0-9_]*(?:\.[0-9]+)?)/g)) {
    out[match[1]] = numberFrom(match[2]);
  }
  return out;
}

function extractArrayItemByField(src, arrayName, field, value) {
  const start = src.search(new RegExp(`(?:export\\s+)?const\\s+${arrayName}\\s*[:=]`));
  if (start < 0) return null;
  const arrayStart = src.indexOf("[", start);
  if (arrayStart < 0) return null;
  const needle = `${field}: "${value}"`;
  const valueAt = src.indexOf(needle, arrayStart);
  if (valueAt < 0) return null;
  const itemStart = src.lastIndexOf("{", valueAt);
  let depth = 0;
  for (let i = itemStart; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === "{") depth += 1;
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) return src.slice(itemStart, i + 1);
    }
  }
  return null;
}

function extractFieldNumber(block, field) {
  if (!block) return null;
  const match = block.match(new RegExp(`${field}\\s*:\\s*(-?[0-9][0-9_]*(?:\\.[0-9]+)?)`));
  return match ? numberFrom(match[1]) : null;
}

function collectProductValues(src) {
  const values = {};
  for (const id of Object.keys(canon.products)) {
    const block = extractArrayItemByField(src, "PRODUCTS", "id", id);
    if (!block) {
      values[id] = null;
      continue;
    }
    values[id] = {
      price: extractFieldNumber(block, "price"),
      dailyEarn: extractFieldNumber(block, "dailyEarn"),
      dailyEarnNEX: extractFieldNumber(block, "dailyEarnNEX"),
    };
  }
  return values;
}

function pushCheck(checks, id, ok, details, evidence = []) {
  checks.push({ id, status: ok ? "passed" : "failed", details, evidence });
}

const canon = JSON.parse(read(CANON_PATH));
const checks = [];
const failures = [];

function expectNumber(id, actual, expected, evidence, tolerance = 1e-9) {
  const ok = actual !== null && approxEqual(actual, expected, tolerance);
  pushCheck(checks, id, ok, `${actual} expected ${expected}`, evidence);
  if (!ok) failures.push(`${id}: ${actual} expected ${expected}`);
}

function expectPattern(id, source, pattern, details, evidence) {
  const ok = source !== null && pattern.test(source);
  pushCheck(checks, id, ok, details, evidence);
  if (!ok) failures.push(`${id}: ${details}`);
}

function readWithdrawalMigration(file) {
  const sql = readIfExists(path.join(BACKEND_ROOT, file));
  if (sql === null) return null;
  // Keep quoted text intact. Blank comments without joining tokens or changing line boundaries.
  // MySQL treats two dashes as a comment only before whitespace or a control character.
  const tokens = /'(?:\\[\s\S]|''|[^'\\])*'|"(?:\\[\s\S]|""|[^"\\])*"|`(?:``|[^`])*`|(\/\*[\s\S]*?(?:\*\/|$)|--(?=[\x00-\x20\x7f])[^\r\n]*)/g;
  return sql.replace(tokens, (token, comment) => comment ? comment.replace(/[^\r\n]/g, " ") : token);
}

function pendingMigrationBody(id, source, file, pendingVariable) {
  const control = source?.match(/^INSERT INTO nx_schema_migration_state \(migration_key, phase\)\s+VALUES \('([^']+)', '([^']+)'\)\s+ON DUPLICATE KEY UPDATE migration_key = migration_key;\s+SELECT phase = '([^']+)' INTO @(\w+)\s+FROM nx_schema_migration_state\s+WHERE migration_key = '([^']+)' FOR UPDATE;/m);
  const [, insertedKey, initialPhase, guardPhase, variable, guardedKey] = control ?? [];
  const key = path.basename(file, ".sql");
  const ok = insertedKey === key && guardedKey === key && initialPhase === "PENDING"
    && guardPhase === initialPhase && variable === pendingVariable;
  const expected = `insert ${key} as 'PENDING', then read its phase = 'PENDING' into @${pendingVariable}`;
  const details = control
    ? `inserted ${insertedKey} as '${initialPhase}', guard reads ${guardedKey} with phase = '${guardPhase}' into @${variable}; expected to ${expected}`
    : `missing ordered state insert and phase guard; expected to ${expected}`;
  pushCheck(checks, id, ok, details, [file]);
  if (!ok) {
    failures.push(`${id}: ${details}`);
    return null;
  }
  return source.slice(control.index + control[0].length);
}

function requireSqlStep(id, source, pattern, details, file) {
  const match = source?.match(pattern);
  pushCheck(checks, id, Boolean(match), details, [file]);
  if (!match) {
    failures.push(`${id}: ${details}`);
    return null;
  }
  return source.slice(match.index + match[0].length);
}

const uniStaking = readIfExists(path.join(UNI_ROOT, "src", "store", "staking.ts"));
// 2026-07-02 admin 4fdb080:g-tabs/data.ts(USDT_TIERS/GENESIS mock)随 server-canonical 化删除,
// 原 if (adminG) 分支自此静默跳过——正是本文件自己警告的「空集全过」假绿形态。现改响亮真锚:
// APY/罚金数值由 G1 真接口下发(本仓无字面量,值检查退役,uni 侧仍逐项锚 canon);本仓可静态
// 证明的是 canon.adminUsdtTierByTerm 的每个档位 id 仍在 g1-staking CANONICAL_USDT_TIERS 控制面。
const adminG1 = readIfExists(path.join(ROOT, "app", "components", "domain-views", "g-tabs", "g1-staking.tsx")) ?? "";
const adminTierIds = [...(adminG1.match(/CANONICAL_USDT_TIERS\s*=\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(/"([a-z0-9]+)"/g)].map((m) => m[1]);

if (!uniStaking) {
  failures.push("sibling UniApp staking source missing; cannot prove cross-end canon");
} else {
  const uniApy = parseNumberRecord(uniStaking, "STAKING_APY");
  const uniPenalty = parseNumberRecord(uniStaking, "STAKING_PENALTY");
  for (const [term, expected] of Object.entries(canon.staking.usdtApy)) {
    expectNumber(`staking.uni.apy.${term}`, uniApy?.[term] ?? null, expected, ["../Nexion-uniapp/src/store/staking.ts"]);
    const tierId = canon.staking.adminUsdtTierByTerm[term];
    const tierWired = adminTierIds.includes(tierId);
    pushCheck(checks, `staking.admin.tierWired.${term}`, tierWired, tierWired ? `${tierId} in CANONICAL_USDT_TIERS` : `${tierId} missing in CANONICAL_USDT_TIERS`, ["app/components/domain-views/g-tabs/g1-staking.tsx"]);
    if (!tierWired) failures.push(`staking.admin.tierWired.${term}: canon 档位 ${tierId} 不在 g1-staking CANONICAL_USDT_TIERS 控制面`);
  }
  for (const [term, expected] of Object.entries(canon.staking.usdtPenalty)) {
    expectNumber(`staking.uni.penalty.${term}`, uniPenalty?.[term] ?? null, expected, ["../Nexion-uniapp/src/store/staking.ts"]);
  }
}

const uniGenesis = readIfExists(path.join(UNI_ROOT, "src", "store", "genesis.ts"));
if (!uniGenesis) {
  failures.push("sibling UniApp Genesis source missing; cannot prove Genesis canon");
} else {
  for (const [label, src, evidence] of [
    ["uni", uniGenesis, "../Nexion-uniapp/src/store/genesis.ts"],
  ]) {
    expectNumber(`genesis.${label}.totalSlots`, extractConstNumber(src, "TOTAL_SLOTS"), canon.genesis.totalSlots, [evidence]);
    // 分红延期改造:单一 unitPriceUSDT($9,999) → GENESIS_TIERS 3 档阶梯,unitPriceUSDT 变 computed(当前档)。
    // 2026-07-10 uniapp aee5f3c(FEAT-GEN09/GEN10):阶梯运营可配化,默认档位字面量迁至叶子文件
    // genesis-config.ts(GENESIS_TIERS_DEFAULT);锚点价仍 = 公售 t1 档 priceUSDT,改从该文件抽取。
    const uniGenesisConfig = readIfExists(path.join(UNI_ROOT, "src", "store", "genesis-config.ts")) ?? "";
    const t1Match = uniGenesisConfig.match(/id:\s*"t1"[^}]*priceUSDT:\s*(\d+)/);
    expectNumber(`genesis.${label}.unitPriceAnchor`, t1Match ? Number(t1Match[1]) : null, canon.genesis.unitPriceUSDT, ["../Nexion-uniapp/src/store/genesis-config.ts"]);
    expectNumber(`genesis.${label}.seedSoldSlots`, extractFieldNumber(src, "soldSlots"), canon.genesis.seedSoldSlots, [evidence]);
  }
  // 版税是可运营调整的服务端参数；App 只投影当前值，不能把默认 2.5% 写回三语文案。
  // 数值基线锚定 Java 参数定义，App 则逐语言检查模板和未知态，避免任一端静默伪造费率。
  const backendGenesisMarket = readIfExists(path.join(
    BACKEND_ROOT,
    "src",
    "main",
    "java",
    "ffdd",
    "opsconsole",
    "market",
    "application",
    "OpsNexMarketService.java",
  ));
  const defaultRoyalty = backendGenesisMarket?.match(
    /case "royalty"\s*->\s*new GenesisParamDef\(\s*key,\s*"nx_genesis_series\.royalty_bps",\s*"NUMBER",\s*"(\d+(?:\.\d+)?)"/s,
  );
  expectNumber(
    "genesis.backend.defaultRoyaltyRate",
    defaultRoyalty ? Number(defaultRoyalty[1]) / 100 : null,
    canon.genesis.royaltyRate,
    ["../nexion-backend/src/main/java/ffdd/opsconsole/market/application/OpsNexMarketService.java"],
  );
  for (const locale of ["zh", "en", "vi"]) {
    const localeMessages = readIfExists(path.join(UNI_ROOT, "src", "i18n", "messages", `${locale}.ts`));
    const evidence = [`../Nexion-uniapp/src/i18n/messages/${locale}.ts`];
    expectPattern(
      `genesis.uni.royaltyTemplate.${locale}`,
      localeMessages,
      /marketplace:\s*\{[\s\S]{0,12000}royaltyFooter:\s*"(?![^"]*\d+(?:\.\d+)?\s*%)[^"]*\{royalty\}/,
      "royaltyFooter must interpolate the server-projected rate",
      evidence,
    );
    expectPattern(
      `genesis.uni.royaltyUnavailable.${locale}`,
      localeMessages,
      /marketplace:\s*\{[\s\S]{0,12000}royaltyUnavailable:\s*"[^"]+"/,
      "royaltyUnavailable must explain an unavailable server rate",
      evidence,
    );
  }
  const marketplace = readIfExists(path.join(UNI_ROOT, "src", "pages", "genesis", "marketplace.vue"));
  expectPattern(
    "genesis.uni.royaltyRemoteProjection",
    uniGenesis,
    /remoteRoyaltyPct\.value\s*=\s*state\.series\.royaltyPct/,
    "Genesis store must project state.series.royaltyPct",
    ["../Nexion-uniapp/src/store/genesis.ts"],
  );
  expectPattern(
    "genesis.uni.royaltyMarketplaceFallback",
    marketplace,
    /presentGenesisRoyalty\(genesis\.remoteRoyaltyPct\)[\s\S]{0,180}royaltyUnavailable[\s\S]{0,180}royaltyFooter/,
    "marketplace must show unknown state instead of a local royalty fallback",
    ["../Nexion-uniapp/src/pages/genesis/marketplace.vue"],
  );
  // 2026-07-02 4fdb080:g-tabs GENESIS mock 删除,genesis.admin 数值(totalSlots/unitPrice/royalty/
  // perSlot/floor)改由 G4 真接口下发,本仓无字面量 → 值检查退役(原 if (adminGenesis) 已静默跳过
  // 多时);uni 侧 + canon 仍逐项对账,canon 里这批键继续作为权威台账保留。本仓仅存的 admin 侧
  // 数字表征 = g4-genesis 排放率徽标「基准 0.1%/日」display copy,锚它 ↔ canon.dividendShareRate。
  const adminG4 = readIfExists(path.join(ROOT, "app", "components", "domain-views", "g-tabs", "g4-genesis.tsx")) ?? "";
  const dividendBadge = adminG4.match(/基准\s*([\d.]+)%\/日/);
  expectNumber("genesis.admin.dividendShareCopy", dividendBadge ? Number(dividendBadge[1]) / 100 : null, canon.genesis.dividendShareRate, ["app/components/domain-views/g-tabs/g4-genesis.tsx"]);
}

const uniLifecycle = readIfExists(path.join(UNI_ROOT, "src", "store", "device-lifecycle.ts"));
const adminE3Path = "app/components/domain-views/e-tabs/e3-lifecycle.tsx";
const adminE3 = readIfExists(path.join(ROOT, adminE3Path)) ?? "";
const adminE3NamesPath = "lib/admin/e3-config-names.ts";
// 置换阶梯仍有调参弹窗 placeholder。E3 产能数字以服务端配置为准。
const adminPlaceholder = (key) => {
  const match = adminE3.match(new RegExp(`paramKey:\\s*"${key.replaceAll(".", "\\.")}"[^}]*placeholder:\\s*"(-?[0-9.]+)"`));
  return match ? numberFrom(match[1]) : null;
};
const capacityMigrationPath = "scripts/migrations/20261120_lc_e3_capacity_defaults.sql";
const capacityMigration = readIfExists(path.join(BACKEND_ROOT, capacityMigrationPath));
const capacityDefaults = capacityMigration?.match(/FROM\s*\(([\s\S]*?)\)\s+defaults\b/)?.[1] ?? "";
const adminE3ClientPath = "lib/admin/e3-client.ts";
const adminE3Client = readIfExists(path.join(ROOT, adminE3ClientPath)) ?? "";
const adminCapacityKeys = extractRecord(adminE3Client, "BACKEND_TO_FRONTEND_KEY") ?? "";
const lifecyclePhases = [
  ["early", "capacityBand1DeltaPct", "E.device.capacity.band1DeltaPct", "early"],
  ["middle", "capacityBand2DeltaPct", "E.device.capacity.band2DeltaPct", "mid"],
  ["late", "capacityBand3DeltaPct", "E.device.capacity.band3DeltaPct", "null"],
];
const lifecycleCanon = canon.deviceLifecycle.degradationPerMonth;
if (Object.keys(lifecycleCanon).length !== lifecyclePhases.length) {
  failures.push("lifecycle canon must contain the three server phases: early, middle, late");
}
for (const [name, serverKey, adminKey, expected] of [
  ...lifecyclePhases.map(([phase, serverKey, adminKey]) => [phase, serverKey, adminKey, lifecycleCanon[phase]]),
  ["minEfficiency", "capacityFloorPct", "E.device.capacity.floorPct", canon.deviceLifecycle.minEfficiency],
]) {
  const row = capacityDefaults.match(new RegExp(`\\bSELECT\\s+'${serverKey}'(?:\\s+AS\\s+config_key)?,\\s*'(-?\\d+(?:\\.\\d+)?)'(?:\\s+AS\\s+config_value)?,\\s*'NUMBER'`));
  expectNumber(`lifecycle.backend.${name}`, row ? numberFrom(row[1]) / 100 : null, expected,
    [`../nexion-backend/${capacityMigrationPath}`]);
  const mapping = new RegExp(`\\b${serverKey}:\\s*"${adminKey.replaceAll(".", "\\.")}"`);
  const wired = mapping.test(adminCapacityKeys) && adminE3.includes(`"${adminKey}"`);
  pushCheck(checks, `lifecycle.admin.${name}`, wired, `${serverKey} → ${adminKey}`,
    [adminE3ClientPath, adminE3Path]);
  if (!wired) failures.push(`lifecycle.admin.${name}: missing ${serverKey} → ${adminKey} in the E3 control surface`);
}
expectPattern("lifecycle.admin.bandRead", adminE3,
  /const key = \x60E\.device\.capacity\.band\$\{band\}DeltaPct\x60[\s\S]{0,350}signed\(pE\(key\)\)/,
  "E3 must render the live values for the three capacity bands", [adminE3Path]);
expectPattern("lifecycle.admin.floorRead", adminE3, /const floor = pE\("E\.device\.capacity\.floorPct"\)/,
  "E3 must read the live capacity floor", [adminE3Path]);
if (!uniLifecycle) {
  failures.push("sibling UniApp lifecycle source missing; cannot prove lifecycle canon");
} else {
  // App installs the server curve over its initial local values.
  const uniLifecyclePath = "../Nexion-uniapp/src/store/device-lifecycle.ts";
  const installer = uniLifecycle.match(/^export function installCanonicalLifecycleConfig\b[\s\S]*?^\}/m)?.[0] ?? "";
  const installedBands = installer.match(/const bands\s*=\s*\[([\s\S]*?)\];[\s\S]*?TASK_CAPACITY_BANDS\s*=\s*bands;/)?.[1] ?? "";
  const uniBandRe = /\{\s*throughMonth:\s*(early|mid|null)\s*,\s*monthlyDeltaPct:\s*requiredNumber\(config,\s*"(\w+)"\)\s*\}/g;
  const uniBands = [...installedBands.matchAll(uniBandRe)];
  if (uniBands.length !== lifecyclePhases.length) {
    failures.push(`lifecycle.uni installed band count ${uniBands.length} ≠ canon phase count ${lifecyclePhases.length} (${uniLifecyclePath})`);
  } else {
    lifecyclePhases.forEach(([phase, serverKey, , throughMonth], i) => {
      const [, actualMonth, actualKey] = uniBands[i];
      const wired = actualMonth === throughMonth && actualKey === serverKey;
      const details = `${actualMonth}/${actualKey} expected ${throughMonth}/${serverKey}`;
      pushCheck(checks, `lifecycle.uni.${phase}`, wired, details, [uniLifecyclePath]);
      if (!wired) failures.push(`lifecycle.uni.${phase}: ${details}`);
    });
  }
  const uniAppStore = readIfExists(path.join(UNI_ROOT, "src", "store", "app.ts"));
  expectPattern("lifecycle.uni.installServerCurve", uniAppStore,
    /\binstallCanonicalLifecycleConfig\(fleet\.capacitySchedule\)/,
    "the remote fleet must install the server capacity schedule", ["../Nexion-uniapp/src/store/app.ts"]);
  const uniFloorMatch = uniLifecycle.match(/CAPACITY_FLOOR\s*=\s*(\d+(?:\.\d+)?)/);
  expectNumber("lifecycle.uni.minEfficiency", uniFloorMatch ? Number(uniFloorMatch[1]) : null, canon.deviceLifecycle.minEfficiency, ["../Nexion-uniapp/src/store/device-lifecycle.ts"]);

  // FEAT-DEV01 新防线:新机补贴天数三端 + 豁免集(uniapp 字面量 ↔ canon ↔ admin applyTo)镜像。
  const uniSubsidyMatch = uniLifecycle.match(/SUBSIDY_DAYS\s*=\s*(\d+)/);
  expectNumber("lifecycle.uni.subsidyDays", uniSubsidyMatch ? Number(uniSubsidyMatch[1]) : null, canon.deviceLifecycle.subsidyDays, ["../Nexion-uniapp/src/store/device-lifecycle.ts"]);
  // lifecycle.admin.subsidyDays 数值检查退役(2026-07-02 4fdb080 server-canonical 化):本仓已无
  // 该数字的任何字面量(调参行无 placeholder,渲染值纯后端下发)。uni 侧 SUBSIDY_DAYS 仍锚 canon;
  // admin 键接线(subsidyDays 在页面 + e3-client 映射中存在)由 capacity-ladder-sentinel 保证。
  const canonExempt = [...canon.deviceLifecycle.exemptKinds].sort();
  const uniExemptMatch = uniLifecycle.match(/CAPACITY_EXEMPT_KINDS[^=]*=\s*\[([^\]]*)\]/);
  const uniExempt = uniExemptMatch ? [...uniExemptMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort() : [];
  if (JSON.stringify(uniExempt) !== JSON.stringify(canonExempt)) {
    failures.push(`lifecycle.uni.exemptKinds [${uniExempt.join(",")}] ≠ canon [${canonExempt.join(",")}] (../Nexion-uniapp/src/store/device-lifecycle.ts)`);
  }
  // applyTo 免/参与的默认布尔已随 server-canonical 化离仓(渲染值来自后端)。本仓可静态证明的收窄为:
  // canon 豁免的每个 SKU 必须仍是 e3-config-names APPLY_TO_SKUS 控制面里的可控行,防 canon 与控制面脱钩。
  // 圈定 APPLY_TO_SKUS 数组体再抽 kind,防同文件无关 kind:(如 AdjMulti 的 "multi-field")混入假过。
  const applyToBody = (readIfExists(path.join(ROOT, adminE3NamesPath)) ?? "").match(/APPLY_TO_SKUS[^=]*=\s*\[([\s\S]*?)\]\s*;/)?.[1] ?? "";
  const adminApplyToKinds = [...applyToBody.matchAll(/kind:\s*"([a-z0-9-]+)"/g)].map((m) => m[1]);
  for (const kind of canonExempt) {
    const wired = adminApplyToKinds.includes(kind);
    pushCheck(checks, `lifecycle.admin.applyToWired.${kind}`, wired, wired ? "in APPLY_TO_SKUS" : "missing in APPLY_TO_SKUS", [adminE3NamesPath]);
    if (!wired) failures.push(`lifecycle.admin.applyToWired.${kind}: canon 豁免 SKU 不在 e3-config-names APPLY_TO_SKUS 控制面`);
  }

  // FEAT-DEV02 (2026-07-06): 置换阶梯三端对账 —— uniapp TRADEIN_CREDIT_LADDER 字面量
  // ↔ canon.tradeInLadder ↔ admin E.tradein.ladder.* 参数。界点 = uniapp 行的 maxRatioPct
  // (末行开区间 null 不对界点,只对 credit)。
  const uniTradein = readIfExists(path.join(UNI_ROOT, "src", "mock", "tradein-config.ts"));
  if (!uniTradein) {
    failures.push("sibling UniApp tradein-config source missing; cannot prove trade-in ladder canon");
  } else {
    const ladderRowRe = /\{\s*minRatioPct:\s*(\d+(?:\.\d+)?)\s*,\s*maxRatioPct:\s*(\d+(?:\.\d+)?|null)\s*,\s*creditPct:\s*(\d+(?:\.\d+)?)\s*\}/g;
    const uniRows = [...uniTradein.matchAll(ladderRowRe)].map((m) => ({ max: m[2] === "null" ? null : Number(m[2]), credit: Number(m[3]) }));
    const canonCuts = canon.tradeInLadder.cutsPct;
    const canonCredits = canon.tradeInLadder.creditsPct;
    if (uniRows.length !== canonCredits.length) {
      failures.push(`tradein.uni ladder rows ${uniRows.length} ≠ canon credits ${canonCredits.length} (../Nexion-uniapp/src/mock/tradein-config.ts)`);
    } else {
      uniRows.forEach((r, i) => {
        expectNumber(`tradein.uni.credit${i + 1}`, r.credit, canonCredits[i], ["../Nexion-uniapp/src/mock/tradein-config.ts"]);
        if (i < canonCuts.length) expectNumber(`tradein.uni.cut${i + 1}`, r.max, canonCuts[i], ["../Nexion-uniapp/src/mock/tradein-config.ts"]);
      });
    }
    // 阶梯数值 server-canonical 化后,本仓仅存数字 = e3-lifecycle 调参弹窗 placeholder(运营在
    // 输入框里看到的默认提示)。锚 placeholder ↔ canon,防展示层与权威阶梯漂移;真实生效值由
    // 后端下发,uni 侧字面量已在上方逐项对账。
    canonCuts.forEach((cut, i) => {
      expectNumber(`tradein.admin.cut${i + 1}`, adminPlaceholder(`E.tradein.ladder.cut${i + 1}`), cut, ["app/components/domain-views/e-tabs/e3-lifecycle.tsx"]);
    });
    canonCredits.forEach((credit, i) => {
      expectNumber(`tradein.admin.credit${i + 1}`, adminPlaceholder(`E.tradein.ladder.credit${i + 1}`), credit, ["app/components/domain-views/e-tabs/e3-lifecycle.tsx"]);
    });
  }
}

const uniProducts = readIfExists(path.join(UNI_ROOT, "src", "mock", "products.ts"));
if (!uniProducts) {
  failures.push("sibling UniApp products source missing; cannot prove product canon");
} else {
  for (const [label, values, evidence] of [
    ["uni", collectProductValues(uniProducts), "../Nexion-uniapp/src/mock/products.ts"],
  ]) {
    for (const [id, expected] of Object.entries(canon.products)) {
      const actual = values[id];
      expectNumber(`product.${label}.${id}.price`, actual?.price ?? null, expected.price, [evidence]);
      expectNumber(`product.${label}.${id}.dailyEarn`, actual?.dailyEarn ?? null, expected.dailyEarn, [evidence]);
      expectNumber(`product.${label}.${id}.dailyEarnNEX`, actual?.dailyEarnNEX ?? null, expected.dailyEarnNEX, [evidence]);
    }
  }
}

// ---- Withdrawal fee model canon (仅活跃面 uniapp + admin;H5 冻结保留旧模型,故排除) ----
// FEAT-WD02(2026-08-02):费用 = 按网络固定确认费 networkConfirmFeeUsd;旧 penaltyFeeRateByPhase
// 已随惩罚费模型删除(uniapp PHASES 不再有 withdrawPenaltyFeeRate 字段,canon 同步删键)。
// 🔴 offset 匹配从 penalty 上解耦:老正则以 withdrawPenaltyFeeRate 为锚,字段删除后 uniByPhase
// 变空集 → offset 检查静默消失(哨兵假绿的经典形态),现改为直接锚 nexFeeOffsetRate。
// 单源:canon.withdrawal ↔ uniapp product-phase.PHASES(offset)/真实 withdrawal policy 契约
// ↔ backend 增量迁移(confirm fee) ↔ admin d-client D5_NETWORK_CONFIRM_FEE_DEFAULT。
const uniPhase = readIfExists(path.join(UNI_ROOT, "src", "store", "product-phase.ts"));
const withdrawalApiPath = "src/api/withdrawal-api.ts";
const uniWithdrawalApi = readIfExists(path.join(UNI_ROOT, withdrawalApiPath));
const adminDClient = readIfExists(path.join(ROOT, "lib", "admin", "d-client.ts")) ?? "";
const wd = canon.withdrawal || {};
if (!uniPhase) {
  failures.push("uniapp product-phase.ts missing; cannot prove withdrawal canon");
} else if (wd.nexFeeOffsetRateUSDPerNex == null || !wd.networkConfirmFeeUsd) {
  failures.push("canon.withdrawal missing nexFeeOffsetRateUSDPerNex / networkConfirmFeeUsd");
} else {
  // uniapp PHASES: 每 phase 的 nexFeeOffsetRate(直接锚字段本身,不再借道已删除的 penalty 字段)
  const uniOffsetByPhase = {};
  for (const m of uniPhase.matchAll(/id:\s*"(P\d)"[\s\S]*?nexFeeOffsetRate:\s*([\d.]+)/g)) {
    uniOffsetByPhase[m[1]] = numberFrom(m[2]);
  }
  const phaseCount = Object.keys(uniOffsetByPhase).length;
  if (phaseCount !== 6) {
    failures.push(`withdraw.uni.offset coverage: expected 6 phases, got ${phaseCount}(正则或 PHASES 结构漂移 —— 空集全过是哨兵假绿,显式拦)`);
  }
  for (const [phase, offset] of Object.entries(uniOffsetByPhase)) {
    expectNumber(`withdraw.uni.offset.${phase}`, offset, wd.nexFeeOffsetRateUSDPerNex, ["../Nexion-uniapp/src/store/product-phase.ts"]);
  }
  // 提现页使用 policy 下发的费用。离线兼容值不参与上线默认值对账。
  const withdrawalApiEvidence = [`../Nexion-uniapp/${withdrawalApiPath}`];
  const policyRequest = /const policyPath\s*=\s*"\/api\/withdrawals\/policy";[\s\S]*?const policy\s*=\s*shareRead\(async path => parsePolicy\(await client\.request\(\{ method: "GET", path \}\)\)\);[\s\S]*?policy:\s*\(\)\s*=>\s*policy\(policyPath\)/;
  expectPattern("withdraw.uni.policyRequest", uniWithdrawalApi, policyRequest,
    "withdrawalApi.policy must read GET /api/withdrawals/policy and parse the response", withdrawalApiEvidence);
  const policyFees = /const networkFees\s*=\s*record\(row\?\.networkConfirmFeeUsd\);\s*const trc20\s*=\s*number\(networkFees\?\.trc20\);\s*const bep20\s*=\s*number\(networkFees\?\.bep20\);\s*const erc20\s*=\s*number\(networkFees\?\.erc20\);[\s\S]*?networkConfirmFeeUsd:\s*\{ trc20, bep20, erc20 \}/;
  expectPattern("withdraw.uni.policyFees", uniWithdrawalApi, policyFees,
    "parsePolicy must return all three network fees from the response", withdrawalApiEvidence);
  const withdrawalPagePath = "src/pages/me/wallet-withdraw.vue";
  const withdrawalPage = readIfExists(path.join(UNI_ROOT, withdrawalPagePath));
  expectPattern("withdraw.uni.policyFeeRead", withdrawalPage,
    /const policy = await withdrawalApi\.policy\(\);[\s\S]*?withdrawalPolicy\.value = policy;[\s\S]*?policy\.networkConfirmFeeUsd\[NETWORK_FEE_KEY\[network\.value\]\]/,
    "the withdrawal page must use the policy fee for the selected network", [`../Nexion-uniapp/${withdrawalPagePath}`]);

  // Normal fresh install: the fee seed and active D5 revision precede the B142 cutover.
  const startupPath = "scripts/apply_startup_schema_migrations.ps1";
  const seedName = "20260807_nexion_hard_blockers.sql";
  const revisionName = "20261121_lc2_fin.sql";
  const launchName = "20261127_b142_finance_launch_defaults.sql";
  const seedPath = `scripts/migrations/${seedName}`;
  const revisionPath = `scripts/migrations/${revisionName}`;
  const launchPath = `scripts/migrations/${launchName}`;
  const startup = readIfExists(path.join(BACKEND_ROOT, startupPath));
  const migrationList = startup?.match(/^\$migrations\s*=\s*@\(([\s\S]*?)^\)/m)?.[1] ?? "";
  const registered = [...migrationList.matchAll(/^\s*\(Join-Path \$root "scripts\\migrations\\([^"]+\.sql)"\),?\s*$/gm)]
    .map((entry) => entry[1]);
  const seedIndex = registered.indexOf(seedName);
  const revisionIndex = registered.indexOf(revisionName);
  const launchIndex = registered.indexOf(launchName);
  const ordered = seedIndex >= 0 && revisionIndex > seedIndex && launchIndex > revisionIndex;
  const migrationOrder = `startup must register ${seedName}, ${revisionName}, then ${launchName}`;
  pushCheck(checks, "withdraw.backend.migrationOrder", ordered, migrationOrder, [startupPath]);
  if (!ordered) failures.push(`withdraw.backend.migrationOrder: ${migrationOrder}`);

  const seed = readWithdrawalMigration(seedPath);
  const revision = readWithdrawalMigration(revisionPath);
  const launch = readWithdrawalMigration(launchPath);
  const revisionPending = pendingMigrationBody("withdraw.backend.lc2Pending", revision, revisionPath, "lc2_fin_pending");
  const afterRevisionSeed = requireSqlStep("withdraw.backend.d5RevisionSeed", revisionPending,
    /^INSERT INTO nx_config_item \(config_key, config_value, value_type, config_group, visibility, remark\)\s+SELECT 'withdrawal\.d5\.version', '\d+', 'NUMBER', 'wallet', 'ADMIN', '[^']*'\s+WHERE @lc2_fin_pending\s+ON DUPLICATE KEY UPDATE config_key = nx_config_item\.config_key;/m,
    "LC2 must seed a numeric D5 version under @lc2_fin_pending after reading its phase", revisionPath);
  const launchPending = pendingMigrationBody("withdraw.backend.b142Pending", launch, launchPath, "b142_pending");
  const afterVersionRead = requireSqlStep("withdraw.backend.b142VersionRead", launchPending,
    /^SET @b142_d5_version = NULL;\s+SELECT config_value INTO @b142_d5_version FROM nx_config_item\s+WHERE config_key = 'withdrawal\.d5\.version' AND status = 1 AND is_deleted = 0\s+AND @b142_pending FOR UPDATE;/m,
    "B142 must read an active D5 version under @b142_pending after reading its phase", launchPath);
  const afterLaunchOpen = requireSqlStep("withdraw.backend.b142Open", afterVersionRead,
    /^SET @b142_d5_open = @b142_d5_version REGEXP '\^\[0-9\]\+\$' AND NOT EXISTS \(\s*SELECT 1 FROM nx_audit_object_lock\s+WHERE target_domain = 'D' AND target_type = 'withdrawal_limits'\s+AND target_id = 'current' AND is_deleted = 0\s*\);/m,
    "after reading the D5 version, B142 must require a valid version and no active approval lock", launchPath);

  const launchFee = afterLaunchOpen?.match(/^UPDATE nx_config_item SET config_value = '(\d+(?:\.\d+)?)'\s+WHERE @b142_d5_open AND config_key = 'withdrawal\.network_confirm_fee_usd\.erc20'\s+AND status = 1 AND is_deleted = 0 AND BINARY config_value = '(\d+(?:\.\d+)?)';/m);
  if (!launchFee) failures.push(`withdraw.backend.confirmFee.erc20: cannot reach the B142 ERC20 assignment with its old-value condition in ${launchPath}`);
  const launchApplies = ordered && afterRevisionSeed !== null && Boolean(launchFee);
  const seedInserts = /^INSERT INTO nx_config_item\s+\(config_key,config_value,value_type,config_group,visibility,remark,status,is_deleted\)\s+VALUES([\s\S]*?)\s+ON DUPLICATE KEY UPDATE/gm;
  const seedRows = [...(seed ?? "").matchAll(seedInserts)].map((entry) => entry[1]).join("\n");
  for (const network of ["trc20", "bep20", "erc20"]) {
    const row = seedRows.match(new RegExp(`^\\s*\\('withdrawal\\.network_confirm_fee_usd\\.${network}',\\s*'(\\d+(?:\\.\\d+)?)',\\s*'NUMBER',\\s*'wallet',\\s*'ADMIN',\\s*'[^']*',\\s*1,\\s*0\\)`, "m"));
    let value = row?.[1] ?? null;
    const evidence = [seedPath];
    if (network === "erc20") {
      evidence.push(startupPath, revisionPath, launchPath);
      // BINARY compares the stored string with the old value before applying the new one.
      if (launchFee && value !== launchFee[2]) {
        failures.push(`withdraw.backend.confirmFee.erc20: B142 requires old value ${launchFee[2]}, seed is ${value}`);
      }
      value = launchApplies && value === launchFee[2] ? launchFee[1] : null;
    }
    expectNumber(`withdraw.backend.confirmFee.${network}`, value === null ? null : numberFrom(value),
      wd.networkConfirmFeeUsd[network], evidence);
  }
  // admin D5 兜底种子(d-client D5_NETWORK_CONFIRM_FEE_DEFAULT)↔ canon 三键
  const adminSeed = adminDClient.match(/D5_NETWORK_CONFIRM_FEE_DEFAULT = \{ trc20: ([\d.]+), bep20: ([\d.]+), erc20: ([\d.]+) \}/);
  expectNumber("withdraw.admin.confirmFee.trc20", adminSeed ? numberFrom(adminSeed[1]) : null, wd.networkConfirmFeeUsd.trc20, ["lib/admin/d-client.ts"]);
  expectNumber("withdraw.admin.confirmFee.bep20", adminSeed ? numberFrom(adminSeed[2]) : null, wd.networkConfirmFeeUsd.bep20, ["lib/admin/d-client.ts"]);
  expectNumber("withdraw.admin.confirmFee.erc20", adminSeed ? numberFrom(adminSeed[3]) : null, wd.networkConfirmFeeUsd.erc20, ["lib/admin/d-client.ts"]);
  // withdraw.admin.offset 值检查退役:d-tabs/data.ts 已随 server-canonical 化删除(旧「存在才对账」
  // 条件自此静默跳过),D5 NEX 抵扣率由 d-client 真接口下发、d5-params 运行时渲染,本仓无默认字面量。
  // uni 侧 offset 已按 6 个 phase 逐项锚 canon;admin 侧确认费种子 D5_NETWORK_CONFIRM_FEE_DEFAULT 在上方对账。
}

// ---- FEAT-DEV02b:置换侧抢先购三端对账(uniapp TRADEIN_EARLY_ACCESS ↔ admin E.release.earlyAccess.* ↔ canon)----
if (uniPhase) {
  const earlyBlock = uniPhase.match(/TRADEIN_EARLY_ACCESS\s*=\s*\{([\s\S]*?)\}\s*as const/)?.[1] ?? "";
  const uniEnabled = /enabled:\s*(true|false)/.exec(earlyBlock)?.[1] ?? null;
  const uniLead = /leadDays:\s*(\d+)/.exec(earlyBlock)?.[1] ?? null;
  const ea = canon.tradeInEarlyAccess;
  if (uniEnabled === null) failures.push("earlyAccess.uni.enabled missing (../Nexion-uniapp/src/store/product-phase.ts TRADEIN_EARLY_ACCESS)");
  else if ((uniEnabled === "true") !== ea.enabled) failures.push(`earlyAccess.uni.enabled ${uniEnabled} ≠ canon ${ea.enabled} (../Nexion-uniapp/src/store/product-phase.ts)`);
  expectNumber("earlyAccess.uni.leadDays", uniLead === null ? null : Number(uniLead), ea.leadDays, ["../Nexion-uniapp/src/store/product-phase.ts"]);
  // 2026-07-02 4fdb080 server-canonical 化:enabled/leadDays 默认值随 E_PARAM_DEFAULTS 离仓。
  // enabled 值检查退役(uni 侧 TRADEIN_EARLY_ACCESS.enabled 在上方仍锚 canon);admin 侧改验
  //「控制面可表达 canon」:canon.leadDays 必须同时是 e1-catalog 下拉可选项和 e1-page 提交白名单成员,
  // 防 canon 演化出运营控制面选不出来的值。
  const adminE1Catalog = readIfExists(path.join(ROOT, "app", "components", "domain-views", "e-tabs", "e1-catalog.tsx")) ?? "";
  const adminE1Page = readIfExists(path.join(ROOT, "app", "components", "domain-views", "e-tabs", "e1-page.tsx")) ?? "";
  const leadOptions = [...(adminE1Catalog.match(/key:\s*"leadDays"[^}]*options:\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(/"(\d+)"/g)].map((m) => Number(m[1]));
  const earlySubmit = adminE1Page.match(/else if \(mc\.op === "early-access" && business && earlyReady\) \{([\s\S]*?)\n\s*\} else/)?.[1] ?? "";
  const leadAllowlist = [...(earlySubmit.match(/!\[([^\]]*)\]\.includes\(business\.leadDays\)/)?.[1] ?? "").matchAll(/"(\d+)"/g)].map((m) => Number(m[1]));
  const leadOffered = leadOptions.includes(ea.leadDays) && leadAllowlist.includes(ea.leadDays);
  pushCheck(checks, "earlyAccess.admin.leadDaysOffered", leadOffered, `canon ${ea.leadDays} · options=[${leadOptions.join(",")}] · allow=[${leadAllowlist.join(",")}]`, ["app/components/domain-views/e-tabs/e1-catalog.tsx", "app/components/domain-views/e-tabs/e1-page.tsx"]);
  if (!leadOffered) failures.push(`earlyAccess.admin.leadDaysOffered: canon leadDays ${ea.leadDays} 不在 admin 控制面(options=[${leadOptions.join(",")}] allow=[${leadAllowlist.join(",")}])`);
}

// ---- 旧 2% 提现费指纹哨兵:防 max(1,min(20,amt*0.02)) clamp 复发(新模型 = penaltyFeeRate × 金额 − NEX 抵扣)----
function walkTsCanon(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!["node_modules", ".next", ".trash"].includes(e.name)) walkTsCanon(p, out); }
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}
const OLD_FEE_FP = /Math\.max\(\s*1\s*,\s*Math\.min\(\s*20\b/; // 旧提现费 clamp $1–$20 签名
for (const d of ["app", "lib"].map((x) => path.join(ROOT, x)).filter((x) => fs.existsSync(x))) {
  for (const f of walkTsCanon(d)) {
    if (OLD_FEE_FP.test(read(f))) failures.push(`withdraw.oldFeeFingerprint: ${path.relative(ROOT, f)} 含旧 2% 提现费 clamp max(1,min(20,…));新模型应 penaltyFeeRate × 金额 − NEX 抵扣`);
  }
}

const result = {
  status: failures.length === 0 ? "passed" : "failed",
  canonVersion: canon.version,
  checkCount: checks.length,
  failureCount: failures.length,
  failures,
  checks,
};

// 通过时压成单行(verify/l5 按 exit code 判定,stdout 只进日志);失败保留完整 JSON 便于定位。
if (failures.length > 0) {
  console.log(JSON.stringify(result, null, 2));
  process.exit(1);
}
console.log(`canon sentinel PASS — ${result.checkCount} checks · canon ${result.canonVersion}`);

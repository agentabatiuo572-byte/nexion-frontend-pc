#!/usr/bin/env node
/**
 * D2 提现字段契约门。从 PC 请求和解码代码取字段名，在每张 PRD 面
 * 核对单笔主键、批量入参以及逐笔冲突的标识和原因。整棵非快照文档树
 * 的错名仍逐处检查，允许有明确语境的兼容字段和旧名说明。
 *
 * 用法:node scripts/withdrawal-key-parity.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveNexionPrdRoot } from "./lib/nexion-workspace-paths.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_ROOT = path.resolve(HERE, "..");
// 红测通过显式环境变量把实现真源切到一次性临时副本；默认执行仍只读正式实现。
const D_CLIENT = path.resolve(
  process.env.NEXION_D2_CLIENT_PATH?.trim()
    || path.join(ADMIN_ROOT, "lib", "admin", "d-client.ts"),
);

let PRD_ROOT;
try {
  PRD_ROOT = resolveNexionPrdRoot({ adminRoot: ADMIN_ROOT });
} catch (e) {
  // 缺工作区文档面 = 判据无法执行。verify 用这句话的特征把本齿标成 SKIPPED 并继续
  //(不是放宽:跳过会进收尾台账,且退出码非零 —— 单跑时它就是失败)。
  console.error(`❌ ${e.message}`);
  process.exit(1);
}

const fail = [];
const client = fs.readFileSync(D_CLIENT, "utf8");

function interfaceBody(name) {
  return client.match(new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
}

// 单笔地址、响应载荷、批量请求体和冲突解码分别核对。带 withdrawal 前缀
// 的其他字段与内部 id 都不能替代实际用来寻址的单号。
const detail = client.match(
  /export async function fetchD2WithdrawalDetail\((\w+):\s*string\)[\s\S]{0,240}?`\/withdrawals\/\$\{encodeURIComponent\((\w+)\)\}`/,
);
const KEY = detail && detail[1] === detail[2] ? detail[1] : null;
const reviewKey = client.match(
  /export async function reviewD2Withdrawal\([\s\S]*?\n\)\s*\{\s*const response = await apiRequest<unknown>\("finance",\s*`\/withdrawals\/\$\{encodeURIComponent\((\w+)\)\}\/review`/,
)?.[1];
const batch = client.match(/export async function reviewD2WithdrawalsBatch\(([\s\S]*?)\)\s*\{([\s\S]*?)\n\}/);
const BATCH_PARAM = batch?.[1].match(/\b(withdrawal\w*)\s*:\s*string\[\]/)?.[1];
const batchBody = batch?.[2].match(/"\/withdrawals\/batch"[\s\S]*?body:\s*JSON\.stringify\(\{([^}]*)\}\)/)?.[1];
const conflictShape = interfaceBody("D2BatchResult").match(/\bconflicts:\s*Array<\{([^}]*)\}>/)?.[1] ?? "";
const conflictFields = new Set([...conflictShape.matchAll(/(\w+)\s*:\s*string\b/g)].map(([, field]) => field));
const CONFLICT_MEMBER = [...conflictFields].find(field => field.startsWith("withdrawal"));
const CONFLICT_REASON = "reason";
const conflictDecoder = batch?.[2].match(/conflicts:\s*row\.conflicts\.map\([\s\S]*?return\s*\{([^}]*)\}/)?.[1] ?? "";
const decodedFields = new Set([...conflictDecoder.matchAll(/(\w+)\s*:\s*d2String\(conflict\.(\w+),/g)]
  .filter(([, field, source]) => field === source).map(([, field]) => field));

const d2Fields = new Set([...interfaceBody("D2Withdrawal").matchAll(/^\s*(\w+)\s*:\s*string\b/gm)]
  .map(([, field]) => field));
if (!KEY || KEY !== reviewKey || !d2Fields.has(KEY)
  || !BATCH_PARAM || !batchBody?.split(",").some(field => field.trim() === BATCH_PARAM)
  || !CONFLICT_MEMBER || !conflictFields.has(CONFLICT_REASON)
  || !decodedFields.has(CONFLICT_MEMBER) || !decodedFields.has(CONFLICT_REASON)) {
  console.error("❌ D2 实现契约核对失败:无法确认单笔寻址和详情字段、批量请求字段或逐笔冲突解码");
  console.error(`   单笔详情 ${KEY} / 审核 ${reviewKey} / 批量 ${BATCH_PARAM} / 冲突 ${[...conflictFields].join(", ")}`
    + ` / 实际解码 ${[...decodedFields].join(", ")}`);
  process.exit(1);
}
const CONFLICT_FIELDS = new Set([CONFLICT_MEMBER, CONFLICT_REASON]);

/**
 * 主键族 = 三个真名的后缀 + 各自的单复数近似拼写。
 * 这样 `withdrawalNos`(把批量入参"改正"成主键复数)这类新变体不用补正则就会落进扫描面,
 * 而 `withdrawalIntentId` / `withdrawalEvaluationFactsHash` 这些**别的字段**不会被误伤。
 */
const variants = new Set();
for (const n of [KEY, BATCH_PARAM, CONFLICT_MEMBER]) {
  const s = n.slice("withdrawal".length);
  variants.add(s);
  variants.add(s.endsWith("s") ? s.slice(0, -1) : `${s}s`);
}
const TOKEN = new RegExp(`withdrawal(?:${[...variants].sort((a, b) => b.length - a.length).join("|")})\\b`, "g");

// ── 分类器:每个 token 必须落进四类之一,否则就是"指代主键却没用真名" ──────────
const NEGATION = ["不是", "而非", "不随", "不叫", "旧名", "已更正", "错的", "写错", "≠", "↔"];
const WINDOW = 28;

/** @returns {"key"|"batch"|"conflict"|"note"|null} null = 不合格 */
function classify(line, token, idx) {
  if (token === KEY) return "key";
  const before = line.slice(Math.max(0, idx - WINDOW), idx);
  const after = line.slice(idx + token.length, idx + token.length + WINDOW);
  // 批量端点入参:结构特征 = 这一行在讲批量端点
  if (token === BATCH_PARAM && (line.includes("/batch") || line.includes("批量"))) return "batch";
  // conflicts 回传项成员:结构特征 = 紧邻上文就是 conflicts 容器
  if (token === CONFLICT_MEMBER && before.includes("conflicts")) return "conflict";
  // 明确的否定式说明("不是 X" / "发 X 而非 Y" / "X↔Y" / "写的 X 是错的")。
  // 🔴 光有否定词不够,同一行还必须点出真名:否则「`withdrawalId` 不是可选字段」这种
  //   跟命名无关的否定句会白白开一个口子,真漂移从那儿溜过去。全仓现有的说明句无一例外
  //   都是"不是 A,是 B"的形状,所以这条只收紧不误伤。
  if (line.includes(KEY) && NEGATION.some((n) => before.includes(n) || after.includes(n))) return "note";
  return null;
}

// 分类器探针:光证明"文件在"不算数,判据得真有判别力 —— 合法行必须放行,漂移行必须抓住。
const probeGood = classify(`| \`${KEY}\` | string | 单笔主键 |`, KEY, 3);
const probeBad = classify(`| \`${CONFLICT_MEMBER}\` | string | 是 | 服务端生成 |`, CONFLICT_MEMBER, 3);
if (probeGood !== "key" || probeBad !== null) {
  console.error(`❌ 分类器探针失效(合法行判成 ${probeGood} / 漂移行判成 ${probeBad}),以下结论作废`);
  process.exit(1);
}

/**
 * 逐处核对批量入参的数组形状与冲突对象的成员名。
 * 🔴 只靠 token 分类不够:把 `conflicts[].withdrawalId` 改成 `conflicts[].withdrawalNo`,
 *   token 变成主键真名就被放行了 —— 而它恰恰是错的(那是批量端点自有真名)。所以这两个
 *   形状单独按**结构**抓出来逐个比对,名字同样派生自 d-client.ts。
 */
const CONFLICT_SHAPE = /conflicts\[\]\.([A-Za-z0-9_]+)/g;
const ARRAY_PARAM_SHAPE = /(withdrawal[A-Za-z0-9]*)\s*:\s*\[\s*\]/g;

/**
 * 一棵文档树里的所有 .md。
 * 排除 `_bak*` 备份、点目录、以及 **snapshot 目录** —— 快照是按定义冻结的(h9 那道门就靠它
 * 不变),把它一起锁住等于要求"修改一份不许修改的东西"。
 */
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name.startsWith("_bak") || e.name === "node_modules") continue;
    if (e.isDirectory() && /snapshot/i.test(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".md")) out.push(p);
  }
  return out;
}

/**
 * 默认权威面就是本仓 docs/PRD。只有显式 NEXION_PRD_ROOT 指向另一棵 PRD 时，才把
 * 本仓 docs/PRD 当第二张镜像一起扫描；相同物理目录绝不能重复计数。
 */
const DOCS_ROOT = process.env.NEXION_ADMIN_DOCS_ROOT?.trim() || path.join(ADMIN_ROOT, "docs");
const DOCS_PRD_ROOT = path.join(DOCS_ROOT, "PRD");
const samePath = (left, right) => path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase();
const FACES = [
  { label: "权威 PC PRD", dir: PRD_ROOT },
  ...(samePath(PRD_ROOT, DOCS_PRD_ROOT) ? [] : [{ label: "admin 仓镜像", dir: DOCS_PRD_ROOT }]),
];

// 按 D2 正文中声明的用途查找，允许正文搬家或删掉别处的重复用词。
const D2_MAIN = /^#{1,6}\s+[^\n]*\[D2\]\s+提现审核\s*$/;
const D2_INTERACTION = /^#{1,6}\s+[^\n]*\bD2\s+提现放行/;
const D2_RECEIPT = /^#{1,6}\s+[^\n]*\bD2\s+完整性/;
const DECLARATIONS = [
  ["单笔主键", /单笔主键\s*(?:为|是|=|：|:)\s*(\w+)/g, KEY],
  ["批量入参", /批量(?:接口)?入参\s*(?:保持|为|：|:)\s*(\w+)\s*:\s*\[\s*\]/g, BATCH_PARAM],
  ["冲突标识", /冲突回传\s*(?:保持|为|：|:)\s*conflicts\[\]\.(\w+)/g, CONFLICT_MEMBER],
];

function recordDeclarations(section, line, location, found) {
  const text = line.replace(/[`*]/g, "");
  if (section === "main") {
    for (const [role, pattern, expected] of DECLARATIONS) {
      for (const [, field] of text.matchAll(pattern)) {
        if (field === expected) found.add(role);
        else fail.push(`${location} D2 ${role}声明为 \`${field}\`，应为 \`${expected}\``);
      }
    }
  } else if (section === "interaction" && /^\s*(?:Follow-up\s+\d+\s*·\s*)?批量明细\s*[:：]/.test(text)) {
    for (const [, field] of text.matchAll(CONFLICT_SHAPE)) {
      if (field === CONFLICT_REASON) found.add("冲突原因");
    }
  } else if (section === "receipt" && /^D2 数据投影/.test(text)) {
    const projection = text.match(/conflicts\s*:\s*\{([^}]+)\}\s*\[\]/)?.[1] ?? "";
    const fields = new Set(projection.split(",").map(field => field.trim()));
    if (fields.size !== CONFLICT_FIELDS.size || ![...CONFLICT_FIELDS].every(field => fields.has(field))) {
      fail.push(`${location} D2 冲突投影必须同时声明 \`${CONFLICT_MEMBER}\` 和 \`${CONFLICT_REASON}\``);
    } else found.add("冲突原因");
  }
}

const files = FACES.flatMap(({ label, dir }) => walk(dir).map((abs) => ({ abs, label, dir })));
const tally = { key: 0, batch: 0, conflict: 0, note: 0 };
const perFace = new Map(FACES.map((f) => [f.label, 0]));
const declarations = new Map(FACES.map((f) => [f.label, new Set()]));
let hitFiles = 0, tokens = 0;

for (const { abs, label, dir } of files) {
  perFace.set(label, perFace.get(label) + 1);
  const rel = `${label}:${path.relative(dir, abs).replace(/\\/g, "/")}`;
  const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
  let fileTokens = 0;
  let section = null;
  let sectionLevel = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const heading = line.match(/^(#{1,6}) /)?.[1].length;
    if (heading) {
      const next = D2_MAIN.test(line) ? "main" : D2_INTERACTION.test(line) ? "interaction" : D2_RECEIPT.test(line) ? "receipt" : null;
      if (next || heading <= sectionLevel) {
        section = next;
        sectionLevel = heading;
      }
    }
    const location = `${rel}:${i + 1}`;
    if (section) recordDeclarations(section, line, location, declarations.get(label));
    TOKEN.lastIndex = 0;
    let m;
    while ((m = TOKEN.exec(line)) !== null) {
      fileTokens += 1;
      tokens += 1;
      const verdict = classify(line, m[0], m.index);
      if (verdict) {
        tally[verdict] += 1;
        continue;
      }
      fail.push(`${location} 用 \`${m[0]}\` 指代提现单主键,线上真名是 \`${KEY}\``
        + `(要保留旧名请写成否定式说明,或落进批量端点 / conflicts 结构)`);
    }
    CONFLICT_SHAPE.lastIndex = 0;
    while ((m = CONFLICT_SHAPE.exec(line)) !== null) {
      if (!CONFLICT_FIELDS.has(m[1])) {
        fail.push(`${location} 冲突回传项写成 \`conflicts[].${m[1]}\`，实现成员为 \`${CONFLICT_MEMBER}\` 和 \`${CONFLICT_REASON}\``);
      }
    }
    ARRAY_PARAM_SHAPE.lastIndex = 0;
    while ((m = ARRAY_PARAM_SHAPE.exec(line)) !== null) {
      if (m[1] !== BATCH_PARAM) {
        fail.push(`${location} 批量入参数组写成 \`${m[1]}:[]\`,实现真名是 \`${BATCH_PARAM}\``);
      }
    }
  }
  if (fileTokens > 0) hitFiles += 1;
}

// ── 禁空集假绿:扫不到东西一律不许当通过 ──────────────────────────────────────
for (const [label, n] of perFace) if (n === 0) fail.push(`「${label}」这张消费面一份 .md 都没扫到 —— 判据失效`);
if (tokens === 0) fail.push("整棵 PRD 树里一个主键族 token 都没命中 —— 判据失效,不是通过");
if (tally.key === 0) fail.push(`一处 \`${KEY}\` 都没有 —— 主键真名在文档里已彻底消失`);

for (const [label, found] of declarations) {
  for (const [role, , expected] of [...DECLARATIONS, ["冲突原因", null, CONFLICT_REASON]]) {
    if (!found.has(role)) fail.push(`「${label}」D2 契约缺少${role}声明 \`${expected}\``);
  }
}

// ── 收尾:PASS 必须打实测样本量,0 样本报绿等于判据静默跳过 ────────────────────
if (fail.length) {
  console.log("❌ 提现单主键 parity 不通过:\n" + fail.map((f) => "  · " + f).join("\n"));
  process.exit(1);
}
console.log(`✅ 提现单主键 parity 通过 —— 线上真名 \`${KEY}\``
  + `(批量入参 \`${BATCH_PARAM}\` / 冲突项 \`conflicts[].${CONFLICT_MEMBER}\`、\`conflicts[].${CONFLICT_REASON}\`)`);
console.log(`   扫描 ${files.length} 份文档(${[...perFace].map(([l, n]) => `${l} ${n}`).join(" + ")}),`
  + `其中 ${hitFiles} 份命中主键族,共 ${tokens} 处:`
  + ` 主键点 ${tally.key} · 批量入参 ${tally.batch} · conflicts 成员 ${tally.conflict} · 否定式说明 ${tally.note}`);
console.log(`   D2 语义声明:`
  + [...declarations].map(([label, found]) => `${label} ${[...found].join(" / ")}`).join(" · "));

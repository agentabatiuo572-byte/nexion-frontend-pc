#!/usr/bin/env node
/**
 * D2 提现字段契约门。核对后端、PC 实际收发字段和每张 PRD 面的
 * 单笔主键、批量入参及逐笔冲突标识和原因。整棵非快照文档树
 * 的错名仍逐处检查，允许有明确语境的兼容字段和旧名说明。
 *
 * 用法:node scripts/withdrawal-key-parity.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { resolveNexionBackendRoot, resolveNexionPrdRoot } from "./lib/nexion-workspace-paths.mjs";
import { stripComments } from "./lib/strip-comments.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_ROOT = path.resolve(HERE, "..");
// 红测通过显式环境变量把实现真源切到一次性临时副本；默认执行仍只读正式实现。
const D_CLIENT = path.resolve(
  process.env.NEXION_D2_CLIENT_PATH?.trim()
    || path.join(ADMIN_ROOT, "lib", "admin", "d-client.ts"),
);

let PRD_ROOT, BACKEND_ROOT;
try {
  PRD_ROOT = resolveNexionPrdRoot({ adminRoot: ADMIN_ROOT });
  BACKEND_ROOT = resolveNexionBackendRoot({ adminRoot: ADMIN_ROOT });
} catch (e) {
  // verify uses the resolver diagnostics to identify a missing checkout.
  console.error(`❌ ${e.message}`);
  process.exit(1);
}

const fail = [];
const KEY = "withdrawalNo";
const BATCH_PARAM = "withdrawalIds";
const CONFLICT_MEMBER = "withdrawalId";
const CONFLICT_REASON = "reason";
const CONFLICT_FIELDS = new Set([CONFLICT_MEMBER, CONFLICT_REASON]);
const D_CLIENT_REL = path.relative(ADMIN_ROOT, D_CLIENT);
const RECEIPT_CLIENT_REL = "lib/admin/e-command-investigation.ts";
const BE_PACKAGE = path.join(BACKEND_ROOT, "src/main/java/ffdd/opsconsole");

function readBackend(file) {
  return stripComments(fs.readFileSync(path.join(BE_PACKAGE, file), "utf8"));
}

function check(condition, source, message) {
  if (!condition) fail.push(`${source} ${message}`);
}

function sameFields(actual, expected) {
  return actual.length === expected.size && actual.every(name => expected.has(name))
    && new Set(actual).size === expected.size;
}

function readTs(file) {
  return ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
}

function findNodes(root, matches) {
  const results = [];
  function visit(node) {
    if (matches(node)) results.push(node);
    ts.forEachChild(node, visit);
  }
  if (root) visit(root);
  return results;
}

const one = (nodes) => nodes.length === 1 ? nodes[0] : undefined;
const identifier = (node) => node && ts.isIdentifier(node) ? node.text : undefined;
const literal = (node) => node && ts.isStringLiteralLike(node) ? node.text : undefined;
const nameOf = (node) => node && ts.isComputedPropertyName(node)
  ? literal(node.expression) : identifier(node) ?? literal(node);
const functionNamed = (source, name) => source.statements.find(node => ts.isFunctionDeclaration(node) && identifier(node.name) === name);
const callNamed = (root, name) => one(findNodes(root, node => ts.isCallExpression(node) && identifier(node.expression) === name));

function member(node) {
  if (node && ts.isPropertyAccessExpression(node)) return { receiver: node.expression, name: node.name.text };
  if (node && ts.isElementAccessExpression(node)) return { receiver: node.expression, name: literal(node.argumentExpression) };
  return {};
}

function callMember(root, receiverName, method) {
  return one(findNodes(root, node => {
    if (!ts.isCallExpression(node)) return false;
    const access = member(node.expression);
    return access.name === method && identifier(access.receiver) === receiverName;
  }));
}

function objectValue(node, key) {
  if (!node || !ts.isObjectLiteralExpression(node)) return;
  const property = one(node.properties.filter(item => nameOf(item.name) === key));
  if (property && ts.isPropertyAssignment(property)) return property.initializer;
  if (property && ts.isShorthandPropertyAssignment(property)) return property.name;
}

function returnedValue(body) {
  if (!body || !ts.isBlock(body)) return body;
  return one(body.statements.filter(ts.isReturnStatement))?.expression;
}

function boundResult(call) {
  const parent = call?.parent;
  const consumer = parent && ts.isAwaitExpression(parent) ? parent.parent : undefined;
  return consumer && ts.isVariableDeclaration(consumer) ? identifier(consumer.name) : undefined;
}

function decodedString(node, receiverName) {
  if (!node || !ts.isCallExpression(node) || identifier(node.expression) !== "d2String") return;
  const access = member(node.arguments[0]);
  if (receiverName && identifier(access.receiver) === receiverName) return access.name;
}

function requestRoute(request, fn, prefix) {
  const base = literal(request?.arguments[0]);
  const url = request?.arguments[1];
  if (!base || !url || !prefix) return;
  if (ts.isStringLiteralLike(url)) return prefix + base + url.text;
  if (!ts.isTemplateExpression(url) || url.templateSpans.length !== 1) return;
  const [span] = url.templateSpans;
  const encoder = span.expression;
  const target = fn?.parameters[0]?.name;
  if (!ts.isCallExpression(encoder) || identifier(encoder.expression) !== "encodeURIComponent"
    || !identifier(target) || identifier(encoder.arguments[0]) !== identifier(target)) return;
  return prefix + base + url.head.text + "{key}" + span.literal.text;
}

function javaMethod(code, name) {
  return code.match(new RegExp(`^    (?:public|private) [^\\n]+\\b${name}\\s*\\(([\\s\\S]*?)^    \\}`, "m"))?.[1] ?? "";
}

function javaRecordFields(code, recordName, type) {
  const header = code.match(new RegExp(`\\brecord ${recordName}\\s*\\(([\\s\\S]*?)\\)\\s*\\{`))?.[1] ?? "";
  return [...header.matchAll(new RegExp(
    `(?:^|,)\\s*(?:@JsonProperty\\(\\s*(?:value\\s*=\\s*)?"(\\w+)"\\s*\\)\\s*)?${type}\\s+(\\w+)\\s*(?=,|$)`, "g",
  ))].map(([, wireName, localName]) => ({ wireName: wireName ?? localName, localName }));
}

function javaRoute(controller, method, verb, single = false) {
  // Nearest Spring mapping on the specific controller method. A renamed Java
  // parameter may still bind the same path variable via an explicit annotation.
  const mappings = [...controller.matchAll(/@(Get|Post|Put|Patch|Delete)Mapping\("([^"]+)"\)([\s\S]*?)(?=@(?:Get|Post|Put|Patch|Delete)Mapping|$)/g)];
  const mapping = mappings.find(([, , , body]) => javaMethod(body, method));
  if (!mapping || mapping[1] !== verb) return;
  const [, , route, methodCode] = mapping;
  if (!single) return route;
  const placeholder = /\{(\w+)\}/.exec(route)?.[1];
  const binding = javaMethod(methodCode, method).match(/@PathVariable\s*(?:\(\s*(?:(?:name|value)\s*=\s*)?"(\w+)"\s*\)\s*)?String\s+(\w+)/);
  if (placeholder && placeholder === (binding?.[1] ?? binding?.[2])) return route.replace(`{${placeholder}}`, "{key}");
}

function conflictWriters(code, receiver) {
  if (!receiver) return [];
  return [...code.matchAll(new RegExp(`\\b${receiver}\\.add\\(\\s*Map\\.of\\(([\\s\\S]*?)\\)\\s*\\);\\s*`, "g"))]
    .map(([, args]) => args.split(",").map(arg => arg.trim()));
}

const controllerRel = "finance/web/OpsFinanceController.java";
const orderViewRel = "finance/domain/WithdrawalOrderView.java";
const detailViewRel = "finance/dto/WithdrawalReviewView.java";
const batchDtoRel = "finance/dto/WithdrawalBatchReviewRequest.java";
const financeRel = "finance/application/OpsFinanceService.java";
const investigationRel = "shared/idempotency/AdminCommandInvestigationService.java";
const controller = readBackend(controllerRel);
const bePrefix = readBackend("common/api/OpsAdminApi.java").match(/\bADMIN_PREFIX\s*=\s*"([^"]+)"/)?.[1];
const beBase = controller.match(/@RequestMapping\(OpsAdminApi\.ADMIN_PREFIX\s*\+\s*"([^"]+)"\)/)?.[1];
const beDetailPath = javaRoute(controller, "withdrawalDetail", "Get", true);
const beReviewPath = javaRoute(controller, "reviewWithdrawal", "Post", true);
const beBatchPath = javaRoute(controller, "reviewWithdrawalsBatch", "Post");
const beRoute = (route) => bePrefix && beBase && route ? bePrefix + beBase + route : undefined;
check(beRoute(beDetailPath) && beRoute(beReviewPath) && beRoute(beBatchPath), controllerRel,
  "缺少实际 D2 单笔详情 GET、审核 POST 或批量 POST 绑定");

const beOrderFields = javaRecordFields(readBackend(orderViewRel), "WithdrawalOrderView", "String");
const beDetailFields = readBackend(detailViewRel).match(/record WithdrawalReviewView\s*\(([\s\S]*?)\)\s*\{/m)?.[1] ?? "";
check(one(beOrderFields.filter(field => field.wireName === KEY))
  && /(?:^|,)\s*@JsonUnwrapped\s+WithdrawalOrderView\s+\w+/.test(beDetailFields)
  && /ApiResult<WithdrawalReviewView>\s+withdrawalDetail\(/.test(controller)
  && /ApiResult<WithdrawalOrderView>\s+reviewWithdrawal\(/.test(controller), orderViewRel,
  `和 ${detailViewRel} 必须在 D2 单笔回包顶层输出 ${KEY}`);

const beBatchArray = one(javaRecordFields(readBackend(batchDtoRel), "WithdrawalBatchReviewRequest", "List\\s*<\\s*String\\s*>"));
const finance = readBackend(financeRel);
check(beBatchArray?.wireName === BATCH_PARAM
  && new RegExp(`\\bWithdrawalBatchReviewRequest\\s+(\\w+)\\)\\s*\\{[\\s\\S]*?\\1\\.${beBatchArray.localName}\\(\\)\\.stream\\(`)
  .test(javaMethod(finance, "reviewWithdrawalsBatch"))
  && /@RequestBody(?:\([^)]*\))?\s+WithdrawalBatchReviewRequest\s+\w+/.test(javaMethod(controller, "reviewWithdrawalsBatch")), batchDtoRel,
  `和批量控制器、执行入口必须按 ${BATCH_PARAM} 接收提现单号数组`);

const beBatchResult = javaMethod(finance, "executeD2Batch");
const conflictCollection = beBatchResult.match(/\b\w+\.put\("conflicts",\s*(\w+)\);/)?.[1];
// Derive the current withdrawal from the input loop, then check each known
// rejection branch. All three writers use strings for both JSON fields.
const batchItem = beBatchResult.match(/\bList<String>\s+(\w+)\s*\)\s*\{[\s\S]*?\bfor\s*\(String\s+(\w+)\s*:\s*\1\s*\)\s*\{/)?.[2];
const locked = beBatchResult.match(/\bif\s*\(isWithdrawalLockedByA2\(\s*(\w+)\s*\)\)\s*\{([^{}]*)\}/);
const missing = beBatchResult.match(/\bWithdrawalOrderView\s+(\w+)\s*=\s*withdrawalRepository\.findByWithdrawalNo\(\s*(\w+)\s*\)\.orElse\(null\);\s*if\s*\(\1\s*==\s*null\)\s*\{([^{}]*)\}/);
const rejected = beBatchResult.match(/\bApiResult<WithdrawalOrderView>\s+(\w+)\s*=\s*executeD2Review\(\s*(\w+)\s*,[^;]*;\s*if\s*\(\1\.getCode\(\)\s*==\s*0\)\s*\{[^{}]*\}\s*else\s*\{([^{}]*)\}/);
const conflictBranches = [
  ["A2 对象锁", locked?.[1], locked?.[2], '"OBJECT_LOCKED_BY_A2"'],
  ["提现单查无", missing?.[2], missing?.[3], '"WITHDRAWAL_NOT_FOUND"'],
  ["单笔审核拒绝", rejected?.[2], rejected?.[3], rejected && `${rejected[1]}.getMessage()`],
];

check(conflictWriters(beBatchResult, conflictCollection).length === conflictBranches.length,
  financeRel, "executeD2Batch 的 conflicts 写入须对应三个已核对的拒绝分支");
for (const [branch, target, body, expectedReason] of conflictBranches) {
  const source = `${financeRel}#executeD2Batch ${branch}分支`;
  const args = one(conflictWriters(body ?? "", conflictCollection));
  const fields = args?.filter((_, i) => i % 2 === 0).map(arg => /^"(\w+)"$/.exec(arg)?.[1]) ?? [];
  if (!args || args.length !== CONFLICT_FIELDS.size * 2 || !sameFields(fields, CONFLICT_FIELDS)) {
    check(false, source, `conflicts 输出必须包含 ${CONFLICT_MEMBER} 和 ${CONFLICT_REASON}`);
    continue;
  }
  const id = args[fields.indexOf(CONFLICT_MEMBER) * 2 + 1];
  const reason = args[fields.indexOf(CONFLICT_REASON) * 2 + 1];
  check(batchItem && target === batchItem && id === batchItem, source,
    `conflicts.${CONFLICT_MEMBER} 应取本次处理的单号 ${batchItem ?? "（无法识别）"}，当前为 ${id}`);
  check(expectedReason && reason === expectedReason, source,
    `conflicts.${CONFLICT_REASON} 应取 ${expectedReason ?? "该笔审核的拒绝原因"}，当前为 ${reason}`);
}

const investigation = readBackend(investigationRel);
const beProjection = javaMethod(investigation, "batchSplit");
const projectionCollection = beProjection.match(/\b\w+\.put\("conflicts",\s*(\w+)\);/)?.[1];
const projectionWriters = conflictWriters(beProjection, projectionCollection);
const projectionItem = beProjection.match(/for\s*\(var\s+(\w+)\s*:\s*\w+\.path\("conflicts"\)\)/)?.[1];
check(/record Receipt\([\s\S]*?Map<String,\s*Object>\s+batch\s*,/.test(investigation)
  && /\bbatchSplit\(/.test(javaMethod(investigation, "receipt"))
  && projectionItem && projectionWriters.length && projectionWriters.every(args => {
    const fields = args.filter((_, i) => i % 2 === 0).map(arg => /^"(\w+)"$/.exec(arg)?.[1]);
    return args.length === CONFLICT_FIELDS.size * 2 && sameFields(fields, CONFLICT_FIELDS)
      && fields.every((field, i) => args[i * 2 + 1] === `${projectionItem}.path("${field}").asText()`);
  }), investigationRel, `D2 原命令回执批量冲突投影必须同名读写 ${CONFLICT_MEMBER} 和 ${CONFLICT_REASON}`);

const client = readTs(D_CLIENT);
const detailFn = functionNamed(client, "fetchD2WithdrawalDetail");
const reviewFn = functionNamed(client, "reviewD2Withdrawal");
const batchFn = functionNamed(client, "reviewD2WithdrawalsBatch");
const pcDetail = callNamed(detailFn, "apiRequest");
const pcReview = callNamed(reviewFn, "apiRequest");
const pcBatch = callNamed(batchFn, "apiRequest");

const transport = functionNamed(client, "apiRequest");
const sender = one(findNodes(transport, node => ts.isVariableDeclaration(node)
  && node.initializer && ts.isConditionalExpression(node.initializer)
  && identifier(node.initializer.whenTrue) === "fetchAdminReadWithLocalAuth"
  && identifier(node.initializer.whenFalse) === "guardedFetch"));
const senderName = identifier(sender?.name);
const sendUrl = senderName ? callNamed(transport, senderName)?.arguments[0] : undefined;
const routingParams = transport?.parameters.slice(0, 2).map(param => identifier(param.name));
const pcPrefix = sendUrl && ts.isTemplateExpression(sendUrl) && sendUrl.templateSpans.length === 2
  && sendUrl.templateSpans.every((span, i) => identifier(span.expression) === routingParams[i] && span.literal.text === "")
  ? sendUrl.head.text : undefined;
for (const [fn, call, expectedVerb, backendPath] of [
  [detailFn, pcDetail, "GET", beRoute(beDetailPath)],
  [reviewFn, pcReview, "POST", beRoute(beReviewPath)],
  [batchFn, pcBatch, "POST", beRoute(beBatchPath)],
]) {
  const route = requestRoute(call, fn, pcPrefix);
  const options = call?.arguments[2];
  const method = options ? literal(objectValue(options, "method")) : "GET";
  check(route && route === backendPath && method === expectedVerb, D_CLIENT_REL,
    `${fn?.name?.text ?? "D2 请求"} 路径或方法不符后端：PC ${method ?? "无法识别"} ${route ?? "无法识别"}，后端 ${expectedVerb} ${backendPath ?? "无法识别"}`);
}

const normalizer = functionNamed(client, "normalizeWithdrawal");
const resultName = identifier(returnedValue(normalizer?.body));
const result = resultName && one(findNodes(normalizer,
  node => ts.isVariableDeclaration(node) && identifier(node.name) === resultName))?.initializer;
const withdrawalRow = boundDecoderInput(normalizer, identifier(normalizer?.parameters[0]?.name));
const observedKey = decodedString(objectValue(result, KEY), withdrawalRow);
check(observedKey === KEY, D_CLIENT_REL,
  `normalizeWithdrawal 单笔回包应读取 ${KEY}，当前读取 ${observedKey ?? "无法识别"}`);
const detailDecoder = callNamed(detailFn, "normalizeWithdrawal")?.arguments[0];
const reviewDecoder = callNamed(reviewFn, "normalizeWithdrawal")?.arguments[0];
check(detailDecoder && ts.isAwaitExpression(detailDecoder) && detailDecoder.expression === pcDetail
  && boundResult(pcReview) && identifier(reviewDecoder) === boundResult(pcReview), D_CLIENT_REL,
  "单笔详情及审核回包必须经过 normalizeWithdrawal");

function boundDecoderInput(root, inputName) {
  if (!inputName) return;
  const call = one(findNodes(root, node => ts.isCallExpression(node) && identifier(node.expression) === "d2Object"
    && identifier(node.arguments[0]) === inputName && ts.isVariableDeclaration(node.parent)));
  return identifier(call?.parent.name);
}

const jsonBody = objectValue(pcBatch?.arguments[2], "body");
const serializer = jsonBody && ts.isCallExpression(jsonBody) ? member(jsonBody.expression) : {};
const batchBody = serializer.name === "stringify" && identifier(serializer.receiver) === "JSON"
  ? jsonBody.arguments[0] : undefined;
const serializedArray = identifier(objectValue(batchBody, BATCH_PARAM));
const arrayParameter = one(batchFn?.parameters.filter(param => param.type && ts.isArrayTypeNode(param.type)
  && param.type.elementType.kind === ts.SyntaxKind.StringKeyword) ?? []);
check(serializedArray && serializedArray === identifier(arrayParameter?.name), D_CLIENT_REL,
  `reviewD2WithdrawalsBatch 必须将提现单号数组序列化为 ${BATCH_PARAM}`);

const batchDecoder = callNamed(batchFn, "readWriteResult")?.arguments[1];
const batchReturn = batchDecoder && ts.isArrowFunction(batchDecoder) ? returnedValue(batchDecoder.body) : undefined;
const pcBatchRow = boundDecoderInput(batchDecoder, boundResult(pcBatch));
const normalConflicts = objectValue(batchReturn, "conflicts");
const mapAccess = normalConflicts && ts.isCallExpression(normalConflicts) ? member(normalConflicts.expression) : {};
const conflictArray = member(mapAccess.receiver);
const decodeConflict = mapAccess.name === "map" && conflictArray.name === "conflicts"
  && pcBatchRow && identifier(conflictArray.receiver) === pcBatchRow ? normalConflicts.arguments[0] : undefined;
const conflictResult = decodeConflict && ts.isArrowFunction(decodeConflict) ? returnedValue(decodeConflict.body) : undefined;
const conflictRow = boundDecoderInput(decodeConflict, identifier(decodeConflict?.parameters[0]?.name));
for (const field of CONFLICT_FIELDS) {
  const observed = decodedString(objectValue(conflictResult, field), conflictRow);
  check(observed === field, D_CLIENT_REL,
    `reviewD2WithdrawalsBatch 的 conflicts 回包应读取 ${field}，当前读取 ${observed ?? "无法识别"}`);
}

const receiptClient = readTs(path.join(ADMIN_ROOT, RECEIPT_CLIENT_REL));
const receipt = functionNamed(receiptClient, "parseReceipt");
const receiptValue = identifier(receipt?.parameters[0]?.name);
const receiptRow = one(findNodes(receipt, node => ts.isVariableDeclaration(node) && node.initializer
  && ts.isAsExpression(node.initializer) && identifier(node.initializer.expression) === receiptValue));
const receiptRowName = identifier(receiptRow?.name);
const batchProperty = one(findNodes(receipt, node => ts.isVariableDeclaration(node)
  && node.initializer && ts.isAsExpression(node.initializer) && member(node.initializer.expression).name === "batch"
  && receiptRowName && identifier(member(node.initializer.expression).receiver) === receiptRowName));
const batchName = identifier(batchProperty?.name);
const pcProjectionArray = findNodes(receipt, node => {
  if (!batchName || !ts.isCallExpression(node)) return false;
  const method = member(node.expression);
  const list = member(method.receiver);
  return list.name === "conflicts" && identifier(list.receiver) === batchName
    && ["some", "map"].includes(method.name);
});
const guard = one(pcProjectionArray.filter(call => member(call.expression).name === "some"))?.arguments[0];
const mapper = one(pcProjectionArray.filter(call => member(call.expression).name === "map"))?.arguments[0];
const guardItem = guard && ts.isArrowFunction(guard) ? identifier(guard.parameters[0]?.name) : undefined;
const trimmedFields = findNodes(guard, node => ts.isCallExpression(node) && member(node.expression).name === "trim")
  .map(call => member(member(call.expression).receiver)).filter(access => identifier(access.receiver) === guardItem).map(access => access.name);
const checkedTypes = findNodes(guard, node => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken
  && ts.isTypeOfExpression(node.left) && literal(node.right) === "string")
  .map(node => member(node.left.expression)).filter(access => identifier(access.receiver) === guardItem).map(access => access.name);
const mappedReceiptKey = mapper && ts.isArrowFunction(mapper) ? member(returnedValue(mapper.body)) : {};
check(batchProperty && guardItem && sameFields(checkedTypes, CONFLICT_FIELDS) && sameFields(trimmedFields, CONFLICT_FIELDS)
  && mappedReceiptKey.name === CONFLICT_MEMBER && identifier(mappedReceiptKey.receiver) === identifier(mapper.parameters[0]?.name),
  RECEIPT_CLIENT_REL, `parseReceipt 的 batch.conflicts 必须校验 ${CONFLICT_MEMBER} 和 ${CONFLICT_REASON}，并按 ${CONFLICT_MEMBER} 核对批次成员`);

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
 *   形状单独按**结构**抓出来逐个比对。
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

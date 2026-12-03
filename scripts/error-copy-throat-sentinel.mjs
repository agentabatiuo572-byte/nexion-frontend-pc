#!/usr/bin/env node
/**
 * 错误文案咽喉哨兵(2026-08-06 专项落地)。
 *
 * 防的坑(专项开工时的实测存量):
 *   ① 31 个 client 的 fetch 无网络异常捕获 → 断网时运营屏幕上是英文 "Failed to fetch";
 *   ② 百余处工程机器码沿 `error.message` 直达页面 → 运营看见 `H8_RESPONSE_INVALID:recentSettlements`。
 * 治法:网络层唯一入口 `guardedFetch`,展示层唯一通道 `displayAdminError`(均在 lib/admin/error-messages.ts)。
 *
 * 三道判据:
 *   A. 客户端侧代码里的裸 `fetch(` = 红，保留既有传输层例外及本地鉴权读取的单个回退调用。
 *   B. `x instanceof Error ? x.message : "MACHINE_CODE"` 形态 = 红。
 *      这是本专项修掉 30+ 次的缺陷原型:非 Error 时把机器码原样糊上屏,
 *      Error 时把未过咽喉的原文糊上屏。结果未知异常的构造参数仍是内部状态，展示时由 C 检查。
 *   C. 裸 `x.message`（含 `instanceof Error` 三元）直进展示 setter(setToast/setError/toast/…) = 红。
 *      来源明确是页面文案或已格式化的结果时，允许传递该消息。
 *
 * 🔴 rawFetch 调用点必须为 0(判据 D):它是导出的白名单锚点,一旦有人开始用,
 *    判据 A 的「裸 fetch 清零」就会退化成「看得见的清零」。
 *
 * 红测方式:把任一被治文件改回旧写法(例如给某 client 换回裸 fetch、或把某 setError 换回三元机器码),
 * 本哨兵必须报红;还原用内容恢复,禁 git checkout(会连带冲掉同工作树的其它改动)。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// 客户端侧取材面:运营浏览器里跑的代码。app/api/** 是服务端代理(自管超时与 5xx 转译),不在此面。
const SCAN_DIRS = ["lib/admin", "app/components", "app/_console"];
const EXTS = new Set([".ts", ".tsx"]);

/** 判据 A 白名单:允许出现裸 fetch 的位置,每条必须写清为什么不会有英文上屏。 */
const BARE_FETCH_ALLOW = [
  {
    file: "lib/admin/error-messages.ts",
    why: "guardedFetch 自身的实现,它就是那道包装,不能自我包装",
  },
  {
    file: "lib/admin/auth-session.ts",
    why: "登出发完即忘:`.catch(() => undefined)` 吞掉 rejection 后无条件 reload,无任何展示路径",
  },
  {
    file: "lib/admin/use-conversation-stream.ts",
    why: "SSE 断线后的只读 session 探测仅按状态决定是否重连;网络异常被 catch 吞掉并转入有限重试,没有错误文案展示路径",
  },
  {
    // 2026-08-06 main 合流带入:M 内容请求自管 AbortController + 超时语义,
    // AbortError 必须保持原始形态供上游静默取消(guardedFetch 会把它翻成「网络失败」误报);
    // 展示出口经 MContentReadError → formatAdminApiError / displayAdminError,仍全量咽喉化。
    file: "lib/admin/m-client.ts",
    why: "自管 timeout/abort 语义,取消不得被翻成网络失败;展示出口已过咽喉(MContentReadError → displayAdminError)",
  },
];

/**
 * 判据 E 台账:抛出后**没有表内中文条目**的机器码,只减不增。
 *
 * 这些码经 displayAdminError 会落中性兜底(不裸露、不冤枉运营输入,已安全),但运营看不到具体原因。
 * 本台账是**棘轮**:新增一个没写文案的码 = 红;台账里的码补了文案 = 也红(提示把它从台账划掉),
 * 两个方向都焊,否则台账会随代码演进静默失真。
 *
 * why 存在:2026-08-06 独立验收查出 L1/L2 报表页的协议码没条目、被旧兜底说成「请检查输入内容」——
 * 而 L1 是只读报表页,运营根本没有输入可检查。兜底文案已改中性,但「有码没文案」这件事
 * 原来两条判据都不看(B 只看三元兜底形态、C 只看展示 setter),属共同盲区,故补此判据。
 */
const UNMAPPED_THROWN_CODES = [
  "A5_DATA_INTEGRITY_ERROR",
  "A6_DELETE_PROPOSAL_CONTRACT_INVALID", "A6_GRANTS_PROPOSAL_CONTRACT_INVALID",
  "A6_ROLE_PERMISSION_DIFF_INCOMPLETE", "A6_STATUS_PROPOSAL_CONTRACT_INVALID",
  "A8_CATALOG_DUPLICATE_PAGE", "A8_CATALOG_INCOMPLETE", "A8_CATALOG_TOO_LARGE", "A8_CATALOG_TRUNCATED",
  "ADMIN_SESSION_INVALID", "B5_BANKRUN_EMPTY_RESPONSE",
  "B_ALERT_ACK_EMPTY_RESPONSE", "B_DOMAIN_FIELD_INVALID", "B_DOMAIN_FIELD_REQUIRED",
  "E1_GENERATION_GATE_INVALID", "F_BACKEND_ROUTE_MISSING", "F_CONFIRM_SHAPE_UNKNOWN", "F_OP_NOT_FOUND",
  "G4_COMMAND_RESPONSE_INVALID", "J_DOMAIN_FIELD_REQUIRED",
  "L2_CROSS_PROTOCOL_ERROR", "L2_RETENTION_CURVE_PROTOCOL_ERROR", "L2_RETENTION_PROTOCOL_ERROR",
  "M2_TICKET_ESCALATION_PAYLOAD_INVALID",
  "M2_TICKET_INTERNAL_NOTE_PAYLOAD_INVALID", "M3_ARCHIVE_BATCH_PAYLOAD_INVALID",
  "M3_TICKET_CONVERSION_PAYLOAD_INVALID", "M3_TICKET_CONVERSION_SNAPSHOT_MISSING",
  "M_BACKEND_ROUTE_MISSING",
  "M_LOAD_CONFIG_BACKEND_SNAPSHOT_MISSING", "PENDING_MUTATION_STORE_REQUIRES_STORAGE_KEY",
];

/** 判据 B 白名单:机器码字符串喂给自家标记类/数据结构,不是展示出口(最终仍过 displayAdminError)。 */
const MARKER_CLASS_ALLOW = [
  { file: "lib/admin/a2-client.ts", why: "A2OutcomeUncertainError 构造参数,展示时过咽喉" },
  { file: "lib/admin/k-client.ts", why: "K1OutcomeUncertainError 构造参数与协议校验中间值,展示时过咽喉" },
  { file: "lib/admin/j-client.ts", why: "allSettled 结果结构里的 error 字段,渲染前过咽喉" },
  { file: "app/components/domain-views/c-tabs/c1-search.tsx", why: "只喂 includes 判据,不上屏(出口已过咽喉)" },
  { file: "app/components/domain-views/d-tabs/d5-params.tsx", why: "同上" },
];

const BARE_FETCH_RE = /(^|[^a-zA-Z.$_])fetch\s*\(/;
// 判据 C 按「形状」匹配,不枚举 setter 名单。
// why:初版硬编码了 7 个名字(setToast/setError/…),独立验收实测全仓有 59 个错误类 setter,
// 覆盖率仅 12% —— setQueryError / setDrillError / setPublishError 这类全漏,
// 用别的写法回归会静默通过。判据要构造性,不要枚举(同一个教训在咽喉的英文正则上已经栽过一次)。
const DISPLAY_SINK = /^(?:set[A-Za-z0-9_]*(?:Error|Toast|Msg|Message)|toast|showToast|notify)$/;
const RAW_FETCH_CALL_RE = /\brawFetch\s*\(/;
const THROWN_CODE_RE = /throw new Error\(\s*[`"]([A-Z][A-Z0-9_]{4,})(?::|[`"])/g;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(rel, out);
    else if (EXTS.has(path.extname(entry.name))) out.push(rel);
  }
  return out;
}

const files = SCAN_DIRS.flatMap((dir) => walk(dir));
const trees = new Map();
const violations = [];
let scanned = 0;

function parse(rel) {
  if (!trees.has(rel)) {
    trees.set(rel, ts.createSourceFile(rel, fs.readFileSync(path.join(ROOT, rel), "utf8"), ts.ScriptTarget.Latest, true));
  }
  return trees.get(rel);
}

function visit(node, callback) {
  callback(node);
  ts.forEachChild(node, (child) => visit(child, callback));
}

function calledName(node) {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
}

function localDeclaration(name, use) {
  for (let scope = use.parent; scope; scope = scope.parent) {
    if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue;
    for (const statement of scope.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) return statement;
      if (statement.pos >= use.pos || !ts.isVariableStatement(statement)) continue;
      if (!(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
      const result = statement.declarationList.declarations.find((declaration) =>
        ts.isIdentifier(declaration.name) && declaration.name.text === name);
      if (result) return result;
    }
  }
}

function namedImport(name, tree) {
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    const binding = bindings.elements.find((item) => item.name.text === name);
    if (!binding) continue;
    const specifier = statement.moduleSpecifier.text;
    const from = specifier.startsWith("@/") ? specifier.slice(2)
      : specifier.startsWith(".") ? path.posix.join(path.posix.dirname(tree.fileName), specifier) : specifier;
    return { name: binding.propertyName?.text ?? name, from: from.replace(/\.tsx?$/, "") };
  }
}

function declaration(identifier) {
  const local = localDeclaration(identifier.text, identifier);
  if (local) return local;
  const tree = identifier.getSourceFile();
  const imported = namedImport(identifier.text, tree);
  if (!imported) return;
  const rel = [`${imported.from}.ts`, `${imported.from}.tsx`].find((file) => fs.existsSync(path.join(ROOT, file)));
  if (!rel) return;
  const target = parse(rel);
  return localDeclaration(imported.name, target.endOfFileToken);
}

function valueOf(identifier) {
  const binding = declaration(identifier);
  return binding && ts.isVariableDeclaration(binding) ? binding.initializer : binding;
}

function returnsFrom(fn) {
  if (!fn || !ts.isFunctionLike(fn) || !fn.body) return [];
  if (!ts.isBlock(fn.body)) return [fn.body];
  const returns = [];
  function collect(node) {
    if (ts.isReturnStatement(node)) returns.push(node.expression);
    else if (!ts.isFunctionLike(node)) ts.forEachChild(node, collect);
  }
  collect(fn.body);
  return returns;
}

function preparedText(expr) {
  if (!expr) return false;
  if (ts.isStringLiteralLike(expr)) return /\p{Script=Han}/u.test(expr.text);
  if (ts.isTemplateExpression(expr)) {
    return /\p{Script=Han}/u.test(expr.head.text)
      && expr.templateSpans.every(({ expression }) => ts.isPropertyAccessExpression(expression) && expression.name.text !== "message");
  }
  if (ts.isConditionalExpression(expr)) return preparedText(expr.whenTrue) && preparedText(expr.whenFalse);
  if (ts.isIdentifier(expr)) {
    const value = valueOf(expr);
    return !!value && ts.isStringLiteralLike(value) && preparedText(value);
  }
  if (!ts.isCallExpression(expr) || !ts.isIdentifier(expr.expression)) return false;
  const imported = namedImport(expr.expression.text, expr.getSourceFile());
  return imported?.from === "lib/admin/error-messages"
    && ["displayAdminError", "displayAdminReadError"].includes(imported.name);
}

function resultHasPreparedMessage(receiver) {
  const value = valueOf(receiver);
  if (!value || !ts.isAwaitExpression(value) || !ts.isCallExpression(value.expression)
    || !ts.isIdentifier(value.expression.expression)) return false;
  const values = returnsFrom(valueOf(value.expression.expression));
  let sawMessage = false;
  const prepared = values.every((result) => {
    if (!result || !ts.isObjectLiteralExpression(result)) return false;
    if (result.properties.some((prop) => !prop.name || ts.isComputedPropertyName(prop.name))) return false;
    const message = result.properties.find((prop) => prop.name.text === "message");
    if (!message) return true;
    sawMessage = true;
    return ts.isPropertyAssignment(message) && preparedText(message.initializer);
  });
  return prepared && sawMessage;
}

function ancestor(node, predicate) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (predicate(parent)) return parent;
  }
}

function sameIdentifier(left, right) {
  return !!left && !!right && ts.isIdentifier(left) && ts.isIdentifier(right) && left.text === right.text;
}

function receiptMessageIsPrepared(expr) {
  // A stored rejection uses `receipt && h4ReceiptRejection(receipt)` in the recovery list.
  if (expr && ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) expr = expr.right;
  if (!expr || !ts.isCallExpression(expr) || !ts.isIdentifier(expr.expression)) return;
  const imported = namedImport(expr.expression.text, expr.getSourceFile());
  if (imported?.from !== "lib/admin/h4-mutations" || imported.name !== "h4ReceiptRejection") return;
  const results = returnsFrom(valueOf(expr.expression)).filter(Boolean);
  return results.length > 0 && results.every((result) => ts.isNewExpression(result)
    && calledName(result.expression) === "PendingConfirmRejected" && preparedText(result.arguments?.[0]));
}

function isPendingReceiptMessage(receiver) {
  const fn = ancestor(receiver, ts.isFunctionLike);
  const owner = fn?.parent;
  if (!owner || !ts.isVariableDeclaration(owner) || !ts.isIdentifier(owner.name)) return false;
  const index = fn.parameters.findIndex((param) => sameIdentifier(param.name, receiver)
    && param.type?.getText() === "PendingConfirmRejected");
  if (index < 0) return false;
  const scope = ancestor(owner, ts.isBlock);
  if (!scope) return false;

  // Follow the receipt argument at each use of the local recovery callback.
  const references = [];
  visit(scope, (node) => {
    if (node !== owner.name && sameIdentifier(node, owner.name)) references.push(node);
  });
  const callsArePrepared = references.every((reference) => {
    const call = reference.parent;
    const argument = ts.isCallExpression(call) && call.expression === reference && call.arguments[index];
    return argument && ts.isIdentifier(argument) && receiptMessageIsPrepared(valueOf(argument)) === true;
  });
  return references.length > 0 && callsArePrepared;
}

function isFinalRecoveryNarrative(receiver) {
  // The H4 recovery callback emits local Chinese reasons for terminal read conflicts.
  // Other ConfirmReadConflict branches can carry a code and must still go through the display boundary.
  const caught = ancestor(receiver, ts.isCatchClause);
  if (!caught || !sameIdentifier(caught.variableDeclaration?.name, receiver)) return false;
  const guard = caught.block.statements[0]?.getText().replace(/\s+/g, "");
  const tried = caught.parent.tryBlock.statements;
  const name = receiver.text;
  return guard === `if(!(${name}instanceofConfirmReadConflict&&${name}.final))throw${name};`
    && tried.length === 1 && /^await\s+recoverRejectedCommand\(/.test(tried[0].getText());
}

function displaysMessage(expr, matchesReceiver, followValueBranches = false) {
  const follow = (part) => displaysMessage(part, matchesReceiver, followValueBranches);
  const followStringPart = (part) => displaysMessage(part, matchesReceiver, true);
  if (ts.isParenthesizedExpression(expr)) return follow(expr.expression);
  if (followValueBranches && ts.isConditionalExpression(expr)) {
    return follow(expr.whenTrue) || follow(expr.whenFalse);
  }
  if (ts.isBinaryExpression(expr)) {
    const operator = expr.operatorToken.kind;
    if (operator === ts.SyntaxKind.PlusToken) return followStringPart(expr.left) || followStringPart(expr.right);
    // Keep the existing sink checks outside concatenations. JSX receipt checks already follow value branches.
    if (!followValueBranches) return follow(expr.left);
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken) return follow(expr.right);
    if (operator === ts.SyntaxKind.QuestionQuestionToken || operator === ts.SyntaxKind.BarBarToken) return follow(expr.left) || follow(expr.right);
    return false;
  }
  if (ts.isTemplateExpression(expr)) {
    return expr.templateSpans.some(({ expression }) => followStringPart(expression));
  }
  if (ts.isPropertyAccessExpression(expr) && expr.name.text === "message" && ts.isIdentifier(expr.expression)) {
    return matchesReceiver(expr.expression);
  }
  if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression) && expr.arguments.length) {
    const imported = namedImport(expr.expression.text, expr.getSourceFile());
    // This transport formatter can return raw input. The display formatters stop the walk.
    if (imported?.from === "lib/admin/error-messages" && imported.name === "formatAdminApiError") {
      return follow(expr.arguments[0]);
    }
  }
  return false;
}

function isLocalValidationMessage(receiver) {
  const error = localDeclaration(receiver.text, receiver)?.initializer;
  if (!error || !ts.isNewExpression(error) || !ts.isIdentifier(error.expression) || error.expression.text !== "Error") return false;
  const message = error.arguments?.[0];
  return !!message && ts.isStringLiteralLike(message) && preparedText(message);
}

function checksErrorInstance(expr) {
  return ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword
    && ts.isIdentifier(expr.right) && expr.right.text === "Error";
}

function isUnknownOutcomeMarker(conditional) {
  const marker = conditional.parent;
  if (!ts.isNewExpression(marker) || marker.arguments?.[0] !== conditional || !ts.isIdentifier(marker.expression)) return false;
  const imported = namedImport(marker.expression.text, marker.getSourceFile());
  if (imported?.from !== "lib/admin/outcome-classification" || imported.name !== "OutcomeUnknownError") return false;
  const use = marker.parent;
  if (ts.isThrowStatement(use)) return true;
  if (!ts.isVariableDeclaration(use)) return false;
  const statement = use.parent.parent;
  const block = statement.parent;
  return ts.isBlock(block) && block.statements.some((next) => next.pos > statement.pos && ts.isThrowStatement(next)
    && sameIdentifier(next.expression, use.name));
}

function checkMessageFlows(rel, tree, lines) {
  const report = (tag, node, instruction) => {
    const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line;
    violations.push(`[${tag}] ${rel}:${line + 1} —— ${instruction}\n    ${lines[line].trim()}`);
  };
  visit(tree, (node) => {
    if (ts.isCallExpression(node) && DISPLAY_SINK.test(calledName(node.expression) ?? "") && node.arguments.length) {
      let argument = node.arguments[0];
      while (ts.isParenthesizedExpression(argument)) argument = argument.expression;
      const narrowedRawMessage = ts.isConditionalExpression(argument) && checksErrorInstance(argument.condition)
        && displaysMessage(argument.whenTrue, (receiver) => sameIdentifier(receiver, argument.condition.left));
      if (narrowedRawMessage || displaysMessage(argument, (receiver) => !isLocalValidationMessage(receiver)
        && !resultHasPreparedMessage(receiver) && receiptMessageIsPrepared(valueOf(receiver)) !== true
        && !isPendingReceiptMessage(receiver) && !isFinalRecoveryNarrative(receiver))) {
        report("C 裸 message 上屏", node, "未过展示边界,改用 displayAdminError(x)");
      }
    }
    if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
      && displaysMessage(node.expression, (receiver) => receiptMessageIsPrepared(valueOf(receiver)) === false, true)) {
      report("C 裸 message 上屏", node, "回执消息直接渲染,改用 displayAdminError(x)");
    }
    if (ts.isConditionalExpression(node) && checksErrorInstance(node.condition) && /\.message\b/.test(node.whenTrue.getText(tree))
      && ts.isStringLiteral(node.whenFalse) && /^[A-Z][A-Z0-9_]*$/.test(node.whenFalse.text)
      && !MARKER_CLASS_ALLOW.some((entry) => entry.file === rel) && !isUnknownOutcomeMarker(node)) {
      report("B 机器码兜底", node, "机器码或原始消息未过展示边界,改用 displayAdminError(x)");
    }
  });
}

for (const rel of files) {
  scanned += 1;
  const source = fs.readFileSync(path.join(ROOT, rel), "utf8");
  const lines = source.split(/\r?\n/);
  if (/\.message\b/.test(source)) checkMessageFlows(rel, parse(rel), lines);
  lines.forEach((line, idx) => {
    const at = `${rel}:${idx + 1}`;
    const code = line.replace(/\/\/.*$/, "");
    if (BARE_FETCH_RE.test(code) && !/guardedFetch|rawFetch/.test(code)) {
      // This fetch is the fallback of the transport used by the D1 client, which handles the rejection.
      const localAuthFallback = rel === "lib/admin/auth-lifecycle.ts"
        && code.trim() === "return nativeFetch && adminReadPath(input, init) ? guardedAdminRead(nativeFetch, input, init, undefined) : fetch(input, init);";
      if (!localAuthFallback && !BARE_FETCH_ALLOW.some((a) => a.file === rel)) {
        violations.push(`[A 裸 fetch] ${at} —— 网络异常会以英文冒泡上屏,改用 guardedFetch\n    ${line.trim()}`);
      }
    }
    if (RAW_FETCH_CALL_RE.test(code) && rel !== "lib/admin/error-messages.ts") {
      violations.push(`[D rawFetch 调用] ${at} —— 白名单已清空(见 HANDOFF §3.1),网络层一律 guardedFetch\n    ${line.trim()}`);
    }
  });
}

// 判据 E:抛出的机器码是否有表内中文条目(棘轮,两个方向都焊)。
{
  const { displayAdminError } = await import("../lib/admin/error-messages.ts");
  const NEUTRAL = displayAdminError(new Error("ZZ_SENTINEL_PROBE_NOT_IN_TABLE"));
  const thrown = new Map();
  for (const rel of files) {
    const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
    for (const hit of text.matchAll(THROWN_CODE_RE)) if (!thrown.has(hit[1])) thrown.set(hit[1], rel);
  }
  const ledger = new Set(UNMAPPED_THROWN_CODES);
  const unmappedNow = [...thrown].filter(([code]) => displayAdminError(new Error(code)) === NEUTRAL);
  for (const [code, rel] of unmappedNow) {
    if (!ledger.has(code)) {
      violations.push(
        `[E 机器码没文案] ${rel} 抛的 ${code} 没有表内条目,运营只会看到中性兜底、不知道出了什么事\n` +
          `    修法:在 lib/admin/error-messages.ts 的 ADMIN_ERROR_MESSAGES 里补一条运营中文`,
      );
    }
  }
  const nowSet = new Set(unmappedNow.map(([code]) => code));
  for (const code of ledger) {
    if (!nowSet.has(code)) {
      violations.push(
        `[E 台账失真] ${code} 已经有表内条目(或已不再被抛出),请把它从本脚本的 UNMAPPED_THROWN_CODES 里删掉\n` +
          `    (棘轮只减不增:不清理的话台账会慢慢变成一张过期名单,失去拦截力)`,
      );
    }
  }
}

// 台账失真兜底:白名单条目指向的文件若被删/改名,判据会静默缩小取材面。
for (const entry of [...BARE_FETCH_ALLOW, ...MARKER_CLASS_ALLOW]) {
  if (!fs.existsSync(path.join(ROOT, entry.file))) {
    violations.push(`[台账失真] 白名单条目指向不存在的文件:${entry.file}(${entry.why})——请删掉该条或修正路径`);
  }
}

// 判据失效兜底:取材面为空 = 扫了个寂寞,必须报错而不是全绿。
if (scanned === 0) {
  console.error("error-copy-throat-sentinel: 取材面为空(SCAN_DIRS 是否被改坏?),判据失效");
  process.exit(1);
}

if (violations.length) {
  console.error(`error-copy-throat-sentinel FAIL(扫描 ${scanned} 个文件,命中 ${violations.length} 处):\n`);
  for (const v of violations) console.error(`  ${v}\n`);
  console.error("修法:网络层 guardedFetch(lib/admin/error-messages.ts),展示层 displayAdminError(同文件)。");
  console.error("确属例外的,在本脚本的白名单里补一条并写清为什么不会有英文/机器码上屏。");
  process.exit(1);
}

console.log(
  `error-copy-throat-sentinel PASS —— 扫描 ${scanned} 个客户端文件,` +
    `裸 fetch/机器码兜底/裸 message 上屏/rawFetch 调用 均为 0(白名单 ${BARE_FETCH_ALLOW.length + MARKER_CLASS_ALLOW.length} 条);` +
    `无文案机器码台账 ${UNMAPPED_THROWN_CODES.length} 条(棘轮,只减不增)`,
);

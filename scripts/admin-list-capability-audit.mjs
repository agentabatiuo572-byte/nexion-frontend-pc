import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const strictRuntime = process.argv.includes("--runtime");

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function assertContains(rel, needles, failures) {
  const body = read(rel);
  for (const needle of needles) {
    if (!body.includes(needle)) failures.push(`${rel} missing ${needle}`);
  }
}

function staticTruthiness(node) {
  if (ts.isParenthesizedExpression(node)) return staticTruthiness(node.expression);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword || node.kind === ts.SyntaxKind.NullKeyword) return false;
  if (ts.isStringLiteralLike(node)) return node.text.length > 0;
  if (ts.isNumericLiteral(node)) return Number(node.text) !== 0;
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    const operand = staticTruthiness(node.operand);
    return operand === undefined ? undefined : !operand;
  }
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.BarBarToken) {
      const shortCircuit = operator === ts.SyntaxKind.BarBarToken;
      const left = staticTruthiness(node.left);
      if (left === shortCircuit) return left;
      const right = staticTruthiness(node.right);
      if (left !== undefined || right === shortCircuit) return right;
    }
  }
}

function findActiveSyntax(node, matches, rendered = false) {
  if (!node || ts.isFunctionLike(node)) return;
  if (matches(node)) return node;
  const find = (child) => findActiveSyntax(child, matches, rendered);
  if (ts.isConditionalExpression(node)) {
    const condition = staticTruthiness(node.condition);
    if (condition !== undefined) return find(condition ? node.whenTrue : node.whenFalse);
  }
  if (ts.isIfStatement(node)) {
    const condition = staticTruthiness(node.expression);
    if (condition !== undefined) return find(condition ? node.thenStatement : node.elseStatement);
  }
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind;
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.BarBarToken) {
      const shortCircuit = operator === ts.SyntaxKind.BarBarToken;
      // A truthy left operand of && can run a call, but its value cannot render.
      const left = (!rendered || shortCircuit) ? find(node.left) : undefined;
      if (left || staticTruthiness(node.left) === shortCircuit) return left;
      return find(node.right);
    }
  }
  return ts.forEachChild(node, find);
}

function variableDeclarations(block) {
  return block?.statements.filter(ts.isVariableStatement).flatMap((statement) => statement.declarationList.declarations) ?? [];
}

function isCall(node, name) {
  return !!node && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name;
}

const failures = [];

assertContains("app/components/domain-views/design-kit.tsx", [
  "export function useDataListPager",
  "export function DataListPager",
  "data-list-pager=\"true\"",
  "export function PaginationExemption",
  "data-pagination-exempt=\"true\"",
  "data-pagination-reason",
  "data-pagination-max-rows",
], failures);

// D2 服务端分页仍在页内实现。
assertContains("app/components/domain-views/d-tabs/d2-withdrawals.tsx", [
  "setPageSize",
  "服务端分页总数",
  "上一页",
  "下一页",
], failures);

// D4 全平台账单走 ST-08：共享 Pager 更新查询页码。余额核对是 ST-09，本地切片。
const d4Path = "app/components/domain-views/d-tabs/d4-ledger.tsx";
const d4 = ts.createSourceFile(d4Path, read(d4Path), ts.ScriptTarget.Latest, true);
const ledgerBody = d4.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "D4Ledger")?.body;
const bindings = variableDeclarations(ledgerBody);
const globalPane = bindings.find((declaration) => declaration.name.getText() === "globalPane")?.initializer;
const mounted = ledgerBody?.statements.filter(ts.isReturnStatement).some((statement) =>
  findActiveSyntax(statement.expression, (node) => ts.isConditionalExpression(node)
    && node.condition.getText() === 'tab === "all"' && node.whenTrue.getText() === "globalPane", true));
const globalPager = findActiveSyntax(globalPane, (node) =>
  (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText() === "Pager", true);
const pagerProp = (name) => globalPager?.attributes.properties.find((prop) =>
  ts.isJsxAttribute(prop) && prop.name.getText() === name)?.initializer;
const label = pagerProp("label");
const boundProp = (name) => {
  const value = pagerProp(name);
  return value && ts.isJsxExpression(value) ? value.expression?.getText() : undefined;
};
if (!mounted || !label || !ts.isStringLiteral(label) || label.text !== "全平台账单"
  || boundProp("total") !== "bills.total" || boundProp("page") !== "page" || boundProp("pageSize") !== "pageSize") {
  failures.push(`${d4Path} missing shared Pager using server totals in the all-platform bills tab`);
}
const hasPageState = bindings.some((declaration) => declaration.name.getText() === "[page, setPage]" && isCall(declaration.initializer, "useState"));
const fetchesPage = ledgerBody?.statements.some((statement) => {
  if (!ts.isExpressionStatement(statement) || !isCall(statement.expression, "useEffect")) return false;
  const [callback, dependencies] = statement.expression.arguments;
  if (!callback || !ts.isArrowFunction(callback) || !ts.isBlock(callback.body)
    || !dependencies || !ts.isArrayLiteralExpression(dependencies)) return false;
  const keys = dependencies.elements.map((element) => element.getText());
  if (!keys.includes("page") || !keys.includes("pageSize")) return false;
  const query = variableDeclarations(callback.body).find((declaration) => declaration.name.getText() === "query")?.initializer;
  if (!query || !ts.isObjectLiteralExpression(query)) return false;
  const withPage = query.properties.some((prop) => ts.isPropertyAssignment(prop)
    && prop.name.getText() === "pageNum" && prop.initializer.getText() === "page");
  const withPageSize = query.properties.some((prop) => ts.isShorthandPropertyAssignment(prop) && prop.name.text === "pageSize");
  return withPage && withPageSize && findActiveSyntax(callback.body, (node) =>
    isCall(node, "fetchD4Bills") && node.arguments[0]?.getText() === "query");
});
if (boundProp("onPage") !== "setPage" || !hasPageState || !fetchesPage) {
  failures.push(`${d4Path} all-platform bills Pager onPage must trigger fetchD4Bills with the new page`);
}
assertContains("app/components/rd/index.ts", ['export { Pager } from "./pager"'], failures);
assertContains("app/components/rd/pager.tsx", [
  "onClick={() => onPage(page - 1)}>上一页",
  "onClick={() => onPage(page + 1)}>下一页",
], failures);

assertContains("app/components/domain-views/g-tabs/g1-staking.tsx", [
  "<PaginationExemption",
  "maxRows={4}",
  "reason=",
], failures);

// 2026-08-03:g4 节点列表升级为服务端分页(fetchG4GenesisOverview(page, pageSize)),豁免声明随之退役,改锚分页真身。
assertContains("app/components/domain-views/g-tabs/g4-genesis.tsx", [
  "fetchG4GenesisOverview(page, pageSize)",
  "setNodePageSize",
], failures);

assertContains("app/components/archetypes/list-archetype.tsx", [
  "useDataListPager(filtered",
  "<DataListPager",
  "<PaginationExemption",
], failures);

assertContains("lib/admin/module-content.ts", [
  "paginationExempt?:",
  "reason: string",
  "maxRows: number",
], failures);

function parseNdjson(rel) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").trim().split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
}

const runtimeFindings = [];
if (strictRuntime) {
  const rows = parseNdjson("docs/audit/shards/ad-04-runtime.ndjson");
  const byRoute = new Map(rows.map((row) => [row.route, row]));
  const requirePager = ["/finance/withdrawals", "/finance/ledger"];
  const requirePagerOrExempt = ["/finance-products/staking", "/finance-products/genesis"];

  for (const route of requirePager) {
    const row = byRoute.get(route);
    const baseline = row?.evidence?.runtime?.listBaseline;
    if (row?.status !== "captured" || !baseline?.pagination || Number(baseline?.paginationPagerCount || 0) < 1) {
      runtimeFindings.push({ route, issue: "missing-runtime-pager", baseline: baseline ?? null });
    }
  }

  for (const route of requirePagerOrExempt) {
    const row = byRoute.get(route);
    const baseline = row?.evidence?.runtime?.listBaseline;
    if (row?.status !== "captured" || (!baseline?.pagination && !baseline?.paginationExempt)) {
      runtimeFindings.push({ route, issue: "missing-runtime-pager-or-valid-exemption", baseline: baseline ?? null });
      continue;
    }
    const invalid = (baseline?.paginationExemptions ?? []).filter((item) => !item.valid);
    if (invalid.length > 0) runtimeFindings.push({ route, issue: "invalid-pagination-exemption", invalid });
  }
}

if (runtimeFindings.length > 0) {
  failures.push(`runtime AD-04 unexempted list-capability findings: ${JSON.stringify(runtimeFindings)}`);
}

const result = {
  status: failures.length === 0 ? "passed" : "failed",
  checkedRequired: 7,
  runtimeStrict: strictRuntime,
  unexemptedP1: runtimeFindings.length,
  failures,
};

console.log(JSON.stringify(result, null, 2));
if (failures.length > 0) process.exit(1);

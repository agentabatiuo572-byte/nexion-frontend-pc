// 守住已退役的 Maker-Checker 弹窗、独立收件箱和旧端点。
// 现行 A2 审批与业务复核按 OP-58、OP-66 和 OP-67 各自的权限规则执行。
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = new Set(["node_modules", ".next", ".git", ".trash", ".claude", "screenshots", "videos", "traces", "docs"]);
const CODE_EXT = new Set([".ts", ".tsx", ".mjs", ".json"]);
const TEXT_EXT = new Set([".sh", ".html"]);
const INLINE_TAGS = new Set(["a", "abbr", "b", "bdi", "bdo", "cite", "code", "del", "em", "i", "ins", "kbd", "label", "mark", "q", "s", "samp", "small", "span", "strong", "sub", "sup", "time", "u", "var"]);

const retiredSymbol = /\b(?:MakerChecker\w*|ApprovalInbox\w*|ApprovalTicket)\b/;
const retiredRoute = /(?:^|[/"'`\s])(?:maker-checker|approval-inbox)(?=$|[./?"'`\s])|\/api\/admin\/approvals(?=$|[/?#"'\s])/i;
const retiredCopy = /双签|双审(?!核)|审批收件箱|Maker[ -]Checker|Maker\s*已提交|Checker\s*[:：]|待\s*Checker|第二角色确认|工单\s*TTL/i;

function retiredWorkflow(value) {
  const ticket = /待确认工单|工单(?:时限|有效期)/.test(value);
  const handoff = /发起\s*(?:→|->)\s*(?:另一|第二)(?:个)?角色.{0,8}确认/.test(value);
  const expires = /(?:超时|到期)自动作废/.test(value);
  return (ticket && (handoff || expires)) || (handoff && expires);
}

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(file));
    else if (CODE_EXT.has(path.extname(file)) || TEXT_EXT.has(path.extname(file))) files.push(file);
  }
  return files;
}

// Keep separate blocks and unknown expressions apart. Inline markup and JSX comments do not break a sentence.
function* jsxTextParts(children) {
  for (const child of children) {
    if (ts.isJsxText(child)) yield child;
    else if (ts.isJsxFragment(child) || (
      ts.isJsxElement(child) && ts.isIdentifier(child.openingElement.tagName)
      && INLINE_TAGS.has(child.openingElement.tagName.text)
    )) yield* jsxTextParts(child.children);
    else if (!ts.isJsxExpression(child) || child.expression) yield null;
  }
}

function scanSource(file, source) {
  const hits = new Set();
  if (!file.endsWith(".tsx") && !retiredSymbol.test(source) && !retiredRoute.test(source) && !retiredCopy.test(source) && !retiredWorkflow(source)) return hits;
  const lines = source.split(/\r?\n/);
  const report = (kind, line) => hits.add(`FAIL [${kind}] ${file}:${line + 1}: ${lines[line].trim()}`);

  const inspectText = (value, line) => {
    if (retiredSymbol.test(value) || retiredRoute.test(value)) report("旧组件或端点", line);
    if (retiredCopy.test(value) || retiredWorkflow(value)) report("旧流程文案", line);
  };

  if (!CODE_EXT.has(path.extname(file))) {
    const content = file.endsWith(".html")
      ? source.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\r\n]/g, ""))
      : source;
    content.split(/\r?\n/).forEach((line, index) => {
      if (!file.endsWith(".sh") || !line.trimStart().startsWith("#")) inspectText(line, index);
    });
    return hits;
  }

  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  const inspectAdjacentJsxText = (children) => {
    let parts = [];
    const inspect = () => {
      if (parts.length > 1 && !parts.some((part) => retiredWorkflow(part.text))) {
        const joined = parts.map((part) => part.text.replace(/[ \t]*\r?\n[ \t]*/g, "")).join("");
        if (retiredWorkflow(joined)) {
          report("旧流程文案", tree.getLineAndCharacterOfPosition(parts[0].getStart(tree)).line);
        }
      }
      parts = [];
    };
    for (const part of jsxTextParts(children)) {
      if (part) parts.push(part);
      else inspect();
    }
    inspect();
  };
  const visit = (node) => {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      inspectAdjacentJsxText(node.children);
    } else if (ts.isIdentifier(node) && retiredSymbol.test(node.text)) {
      report("旧组件或端点", tree.getLineAndCharacterOfPosition(node.getStart(tree)).line);
    } else if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) {
      const position = ts.isJsxText(node) ? node.getFullStart() : node.getStart(tree);
      const start = tree.getLineAndCharacterOfPosition(position).line;
      const textLines = node.text.split(/\r?\n/);
      textLines.forEach((line, index) => inspectText(line, start + index));
      if (textLines.length > 1 && retiredWorkflow(node.text) && !textLines.some(retiredWorkflow)) {
        report("旧流程文案", start + textLines.findIndex((line) => line.trim()));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return hits;
}

// 常设自检走同一源码扫描入口，避免现行文案和退役流程再次共用判据。
const workflowCopy = "待确认工单：发起 → 另一角色确认，超时自动作废";
const activeExamples = [
  ["app/components/domain-views/a-tabs/a2-audit.tsx", 'const approval = "待审批 · 另一位管理员批准后生效"'],
  ["app/components/domain-views/d-tabs/cregis-auto-forward.tsx", "const review = <p>待复核提案：请另一位管理员复核。</p>"],
  ["app/components/domain-views/h-tabs/h4-promotion-policies.tsx", 'const policy = { separateMakerChecker: "审核与发布分人执行" }'],
];
for (const [file, sample] of activeExamples) {
  const active = scanSource(file, sample);
  assert.equal(active.size, 0, `FAIL [常设自检] ${file}: 在役样例应通过\n${[...active].join("\n")}`);
  const regression = scanSource(file, `${sample}\nconst old = <MakerCheckerModal title="${workflowCopy}" />`);
  for (const kind of ["旧组件或端点", "旧流程文案"]) {
    assert.ok([...regression].some((hit) => hit.startsWith(`FAIL [${kind}]`)), `FAIL [常设自检] ${file}: 旧流程样例缺少 ${kind} 告警`);
  }
}

const hits = [];
for (const file of ["app", "lib", "scripts"].flatMap((dir) => walk(path.join(ROOT, dir)))) {
  const rel = path.relative(ROOT, file);
  if (rel === path.join("scripts", "no-double-sign-terms.mjs")) continue;
  hits.push(...scanSource(rel, fs.readFileSync(file, "utf8")));
}

if (hits.length) {
  console.log(`✗ 旧确认机制残留 ${hits.length} 处:`);
  console.log(hits.slice(0, 80).join("\n"));
  if (hits.length > 80) console.log(`  … 另 ${hits.length - 80} 处`);
  process.exit(1);
}

console.log("✓ 旧确认机制残留 0");

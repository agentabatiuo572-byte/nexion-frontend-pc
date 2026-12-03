// 守住已退役的 Maker-Checker 弹窗、独立收件箱和旧端点。
// 现行 A2 审批与业务复核按 OP-58、OP-66 和 OP-67 各自的权限规则执行。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP = new Set(["node_modules", ".next", ".git", ".trash", ".claude", "screenshots", "videos", "traces", "docs"]);
const CODE_EXT = new Set([".ts", ".tsx", ".mjs", ".json"]);
const TEXT_EXT = new Set([".sh", ".html"]);

const retiredSymbol = /\b(?:MakerChecker\w*|ApprovalInbox\w*|ApprovalTicket)\b/;
const retiredRoute = /(?:^|[/"'`\s])(?:maker-checker|approval-inbox)(?=$|[./?"'`\s])|\/api\/admin\/approvals(?=$|[/?#"'\s])/i;
const retiredCopy = /双签|双审(?!核)|审批收件箱|Maker[ -]Checker|Maker\s*已提交|Checker\s*[:：]|待\s*Checker|第二角色确认|工单\s*TTL/i;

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

const hits = new Set();
for (const file of ["app", "lib", "scripts"].flatMap((dir) => walk(path.join(ROOT, dir)))) {
  const rel = path.relative(ROOT, file);
  if (rel === path.join("scripts", "no-double-sign-terms.mjs")) continue;
  const source = fs.readFileSync(file, "utf8");
  if (!retiredSymbol.test(source) && !retiredRoute.test(source) && !retiredCopy.test(source)) continue;
  const lines = source.split(/\r?\n/);
  const report = (kind, line) => hits.add(`FAIL [${kind}] ${rel}:${line + 1}: ${lines[line].trim()}`);

  const inspectText = (value, line) => {
    if (retiredSymbol.test(value) || retiredRoute.test(value)) report("旧组件或端点", line);
    if (retiredCopy.test(value)) report("旧流程文案", line);
  };

  if (!CODE_EXT.has(path.extname(file))) {
    const content = file.endsWith(".html")
      ? source.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\r\n]/g, ""))
      : source;
    content.split(/\r?\n/).forEach((line, index) => {
      if (!file.endsWith(".sh") || !line.trimStart().startsWith("#")) inspectText(line, index);
    });
    continue;
  }

  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
  const visit = (node) => {
    if (ts.isIdentifier(node) && retiredSymbol.test(node.text)) {
      report("旧组件或端点", tree.getLineAndCharacterOfPosition(node.getStart(tree)).line);
    } else if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node) || ts.isJsxText(node)) {
      const position = ts.isJsxText(node) ? node.getFullStart() : node.getStart(tree);
      const start = tree.getLineAndCharacterOfPosition(position).line;
      node.text.split(/\r?\n/).forEach((line, index) => inspectText(line, start + index));
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
}

if (hits.size) {
  console.log(`✗ 旧确认机制残留 ${hits.size} 处:`);
  console.log([...hits].slice(0, 80).join("\n"));
  if (hits.size > 80) console.log(`  … 另 ${hits.size - 80} 处`);
  process.exit(1);
}

console.log("✓ 旧确认机制残留 0");

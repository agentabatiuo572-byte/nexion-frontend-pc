// Current customer conversations and the retired-ticket boundary.
// Authority: uvel-docs handoffs/2026-10-28/backend/05-support-customer-chain.md.
// This source-contract gate does not claim a deployed customer-message proof.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveNexionAppRoot, resolveNexionBackendRoot } from "./lib/nexion-workspace-paths.mjs";
import { collectActiveNavLeaves } from "./lib/ops-actions-reverse-coverage.mjs";
import { stripComments } from "./lib/strip-comments.mjs";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BACKEND_CONTENT = "src/main/java/ffdd/opsconsole/content";
export const supportSourceFiles = {
  nav: ["admin", "lib/nav/console-nav.ts"],
  registry: ["admin", "lib/admin/registry/m.ts"],
  view: ["admin", "app/components/domain-views/m-view.tsx"],
  dispatch: ["admin", "app/components/domain-views/registry.tsx"],
  pageModules: ["admin", "app/components/domain-views/page-modules.ts"],
  chat: ["admin", "app/components/domain-views/m-tabs/m3-dedicated-chat.tsx"],
  journal: ["admin", "app/components/domain-views/m-tabs/m-message-journal.ts"],
  client: ["admin", "lib/admin/m-support-client.ts"],
  knowledge: ["admin", "app/components/domain-views/m-tabs/m4-kb-sla.tsx"],
  serviceRulesPage: ["admin", "app/components/domain-views/m-tabs/m5-page.tsx"],
  proxy: ["admin", "app/api/admin/content/[...path]/route.ts"],
  pipeline: ["admin", "scripts/verify.mjs"],
  appApi: ["app", "src/api/support-api.ts"],
  appStore: ["app", "src/store/conversations.ts"],
  controller: ["backend", "src/main/java/ffdd/opsconsole/content/web/AppSupportController.java"],
  service: ["backend", "src/main/java/ffdd/opsconsole/content/application/AppSupportService.java"],
  retired: ["backend", "src/main/java/ffdd/opsconsole/content/web/RetiredSupportTickets.java"],
  timeoutStatus: ["admin", "lib/admin/customer-conversations.ts"],
  idleScheduler: ["backend", "src/main/java/ffdd/opsconsole/content/application/ConversationIdleTimeoutScheduler.java"],
};

function retiredIdleCalls(backendRoot) {
  const root = path.join(backendRoot, BACKEND_CONTENT);
  const revivedCalls = [];
  // Only the old conversation timeout mapper calls are forbidden. Reception
  // expiry uses SupportReceptionMapper to release the hold on sending.
  const retiredCall = /\.\s*(closeIfStillIdle|selectDue(?:Warning|Close)Candidates|pendingRepliesCurrent)\s*\(/;
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".java")) continue;
    const file = path.join(entry.parentPath, entry.name);
    const match = stripComments(fs.readFileSync(file, "utf8")).match(retiredCall);
    if (match) revivedCalls.push(`${path.relative(root, file)}: ${match[1]}`);
  }
  return revivedCalls.sort();
}

export function loadSupportSources({ adminRoot = ROOT, appRoot, backendRoot }) {
  const roots = { admin: adminRoot, app: appRoot, backend: backendRoot };
  return {
    ...Object.fromEntries(Object.entries(supportSourceFiles).map(([key, [scope, file]]) => {
      try { return [key, fs.readFileSync(path.join(roots[scope], file), "utf8")]; }
      catch { return [key, ""]; }
    })),
    appTicketStoreExists: fs.existsSync(path.join(appRoot, "src/store/tickets.ts")),
    retiredIdleCalls: retiredIdleCalls(backendRoot),
  };
}

/** The old App ticket capability is a blocked, observed boundary, never a built write. */
export function validateRetiredTicketAction(manifest) {
  const row = manifest.rows?.find(item => item.id === "OPS-M-26");
  const problems = [];
  if (manifest.activeLeafCoverage?.M2 !== undefined) problems.push("retired M2 must not claim an active navigation capability");
  if (!row || row.status !== "readonly" || !/工单/.test(row.reason ?? "")
    || !/退役|下线/.test(row.reason ?? "") || !/410/.test(row.reason ?? "")) {
    problems.push("OPS-M-26 must be readonly with the approved ticket retirement and 410 reason");
  }
  if (row && (row.storeAction || row.restAction || row.restActions || row.serviceDelegations || row.runtimeConsumerContract)) {
    problems.push("OPS-M-26 must not claim a ticket write action or pending implementation");
  }
  for (const type of ["pc-runtime", "uniapp-runtime", "backend-runtime"]) {
    if (!row?.runtimeEvidence?.some(item => item.type === type)) problems.push("OPS-M-26 missing " + type + " retirement evidence");
  }
  return problems;
}

/** Reply deadlines remain visible; the retired idle closer must not terminate threads. */
export function auditReplyTimeoutBoundary({ timeoutStatus = "", idleScheduler = "", retiredIdleCalls = [] }) {
  const failures = [];
  for (const regex of [/export function replyTimeout\(/, /已超时 · 待处理/, /严重超时 · 待处理/]) {
    if (!regex.test(timeoutStatus)) failures.push("timeoutStatus: missing " + regex);
  }
  if (/closeConversation\(|transferConversation\(/.test(timeoutStatus)) failures.push("timeoutStatus: reply-time display must not close or transfer the conversation");
  const scheduler = stripComments(idleScheduler);
  if (scheduler && (!/@Deprecated/.test(scheduler) || /@(?:Scheduled|Component|Service)\b/.test(scheduler)
    || !/sweep\(\)\s*\{\s*return new SweepResult\(0,\s*0\);\s*\}/.test(scheduler))) failures.push("idleScheduler: retired automatic closer must remain disabled");
  for (const call of retiredIdleCalls) failures.push(`idleScheduler: retired idle close sweep revived in ${call}`);
  return failures;
}

function hasServiceRulesMount(source) {
  const tree = ts.createSourceFile("m5-page.tsx", stripComments(source), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const page = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === "M5Page");
  if (!page?.body) return false;

  const declarations = page.body.statements.filter(ts.isVariableStatement)
    .flatMap(statement => [...statement.declarationList.declarations]);
  const initializer = name => declarations.find(declaration => declaration.name.getText(tree) === name)?.initializer;
  if (!/^permission\s*!==\s*["']agent["']$/.test(initializer("manager")?.getText(tree) ?? "")) return false;
  const realTabState = declarations.some(declaration => /^\[\s*tab\s*,\s*setTab\s*\]$/.test(declaration.name.getText(tree))
    && declaration.initializer && ts.isCallExpression(declaration.initializer)
    && declaration.initializer.expression.getText(tree) === "useState");
  const shownTab = initializer("shownTab");
  const followsSelectedTab = shownTab?.getText(tree) === "tab"
    || shownTab && ts.isConditionalExpression(shownTab)
    && ts.isBinaryExpression(shownTab.condition)
    && shownTab.condition.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    && shownTab.condition.left.getText(tree) === "!manager"
    && shownTab.whenFalse.getText(tree) === "tab";

  // Evaluate only the known permission and selection checks for a manager on the rules tab.
  function rulesCondition(node) {
    if (!node) return undefined;
    if (ts.isParenthesizedExpression(node)) return rulesCondition(node.expression);
    const condition = node.getText(tree);
    if (condition === "manager") return true;
    if (condition === "!manager") return false;
    const selection = condition.match(/^(tab|shownTab)\s*(===|!==)\s*["']rules["']$/);
    if (selection && realTabState && (selection[1] === "tab" || followsSelectedTab)) return selection[2] === "===";
    return undefined;
  }

  function visit(node, inRulesPanel = false, managerGuard = false) {
    if (!node) return false;
    if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node)) {
      return visit(node.expression, inRulesPanel, managerGuard);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      return rulesCondition(node.left) === true
        && visit(node.right, inRulesPanel, managerGuard || /^\(*\s*manager\s*\)*$/.test(node.left.getText(tree)));
    }
    if (ts.isJsxFragment(node)) return node.children.some(child => visit(child, inRulesPanel, managerGuard));
    if (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node)) return false;

    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const attributes = opening.attributes.properties;
    const hidden = attributes.find(attribute => ts.isJsxAttribute(attribute) && attribute.name.getText(tree) === "hidden");
    if (hidden && (!hidden.initializer || !ts.isJsxExpression(hidden.initializer)
      || (hidden.initializer.expression?.kind !== ts.SyntaxKind.FalseKeyword
        && rulesCondition(hidden.initializer.expression) !== false))) return false;

    const rulesPanel = inRulesPanel || attributes.some(attribute => ts.isJsxSpreadAttribute(attribute)
      && /^ids\.panel\(\s*["']rules["']\s*\)$/.test(attribute.expression.getText(tree)));
    if (opening.tagName.getText(tree) === "M5ServiceRules") {
      return managerGuard && rulesPanel && attributes.some(attribute => ts.isJsxAttribute(attribute)
        && attribute.name.getText(tree) === "permission"
        && attribute.initializer && ts.isJsxExpression(attribute.initializer)
        && attribute.initializer.expression?.getText(tree) === "permission");
    }
    return ts.isJsxElement(node) && node.children.some(child => visit(child, rulesPanel, managerGuard));
  }

  const returned = page.body.statements.find(ts.isReturnStatement)?.expression;
  const rendered = returned && ts.isCallExpression(returned) && returned.expression.getText(tree) === "edit.provide"
    ? returned.arguments[0] : returned;
  return visit(rendered);
}

export function auditSupportSurface(sources) {
  const callable = (source, name, owner) => {
    const tree = ts.createSourceFile("support.ts", source ?? "", ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    let found = "";
    const visit = node => {
      if (ts.isPropertyAssignment(node) && node.name.getText(tree) === name) {
        const declaration = node.parent.parent;
        if (!owner || ts.isVariableDeclaration(declaration) && declaration.name.getText(tree) === owner) found = node.getText(tree);
      }
      if (!owner && ts.isFunctionDeclaration(node) && node.name?.text === name) found = node.getText(tree);
      ts.forEachChild(node, visit);
    };
    visit(tree); return found;
  };
  sources = { ...sources,
    clientReply: callable(sources.client, "sendConversationReply", "supportClient"),
    clientCommand: callable(sources.client, "command", "supportClient"),
    clientQueryMessage: callable(sources.client, "querySupportMessage"),
    clientJson: callable(sources.client, "json"),
    clientRequest: callable(sources.client, "request"),
    appReply: callable(sources.appApi, "replyConversation"),
    backendReply: stripComments(sources.service ?? "").match(/\bpublic[^\n]*\breplyConversation\([\s\S]*?(?=\r?\n    (?:public|private|protected)\b)/)?.[0] ?? "",
  };
  const failures = [];
  function check(key, required, forbidden = []) {
    const source = sources[key] ?? "";
    if (!source) { failures.push(key + ": required source missing"); return; }
    const code = stripComments(source);
    for (const regex of required) if (!regex.test(code)) failures.push(key + ": missing " + regex);
    for (const regex of forbidden) if (regex.test(source)) failures.push(key + ": retired or unsafe contract " + regex);
  }
  const expectedRoutes = ["/service/overview", "/service/sessions", "/service/leaderboard", "/service/kb-sla", "/service/scripts"];
  const routes = collectActiveNavLeaves(sources.nav ?? "").filter(leaf => leaf.path.startsWith("/service/")).map(leaf => leaf.path).sort();
  if (JSON.stringify(routes) !== JSON.stringify([...expectedRoutes].sort())) failures.push("nav: active service routes must be the five live customer-service capabilities");
  check("nav", [/code:\s*"M"/, /slug:\s*"service"/], [/path:\s*"\/service\/tickets"/, /path:\s*"\/content\/(?:support|conversation-center)"/]);
  // The registry can retain a historical route description. Active IA/rendering grants the entry.
  check("registry", expectedRoutes.map(route => new RegExp(route.replaceAll("/", "\\/"))));
  check("view", [
    /tab\s*===\s*"M2"\s*&&\s*<p>工单服务已下线/,
    /tab\s*===\s*"M3"\s*&&\s*<M3DedicatedChat\s+ctx=\{ctx\}/,
    /tab\s*===\s*"M4"\s*&&\s*<M4KbSla\b[^\r\n]*\sctx=\{ctx\}/,
    /tab\s*===\s*"M5"\s*&&\s*<M5Page\b/,
  ], [/<M2Tickets\b/, /from\s*["'][^"']*m2-tickets["']/]);
  check("serviceRulesPage", [
    /import \{ M5ServiceRules\b[^\r\n]*from "\.\/m5-service-rules"/,
  ]);
  if (!hasServiceRulesMount(sources.serviceRulesPage ?? "")) {
    failures.push("serviceRulesPage: M5ServiceRules must be mounted in the M5 allocation rules panel");
  }
  check("pageModules", [
    /M5:\s*part\(\(\) => import\("\.\/m-tabs\/m5-page"\)\.then\(m => m\.M5Page\)\)/,
    /M:\s*part\(\(\) => import\("\.\/m-view"\)\.then\(m => m\.MDomainView\)\)/,
    /M6:\s*part\(\(\) => import\("\.\/m-tabs\/m6-leaderboard"\)\.then\(m => m\.M6Leaderboard\)\)/,
  ]);
  check("dispatch", [/domains\[code\]/, /meta\.l2Id\s*===\s*"M6"[\s\S]{0,60}<tabs\.M6\b/]);
  check("chat", [
    /supportClient\.sendConversationReply\(record\.conversationId,\s*input,\s*record\.key\)/,
    /supportClient\.startConversation\(/,
    /await querySupportMessage\(row\.commandKey,\s*customerId,\s*locator\.conversationId\)/,
    /result\.customerId !== customerId \|\| result\.idempotencyKey !== row\.commandKey \|\| result\.clientMessageId !== locator\.clientMessageId/,
    /result\.operation !== \(locator\.conversationId \? "M3_CONVERSATION_REPLY" : "M3_CONVERSATION_INITIATE"\)/,
    /const slot = firstPendingKey\(adminId, record\.customerId\);/,
    /const slot = retry \? activeEntry!\.row\.fingerprint : replySlot\(adminId, customerIdOf\(selected\)\);/,
    /const stored = retryFirst \? pendingMessages\.isDurablyStored\(slot, record\.key\) : rememberPending\(slot, record\.key, record\);\s*if \(!stored\) \{[^\r\n]*return; \}[\s\S]*?await supportClient\.startConversation\(\{[^\r\n]*\}, record\.key\)/,
    /const stored = retry \? sendJournal\(slot\)\.isDurablyStored\(slot, record\.key\) : rememberPending\(slot, record\.key, record\);\s*if \(!stored\) \{[^\r\n]*return; \}[\s\S]*?await supportClient\.sendConversationReply\(record\.conversationId, input, record\.key\)/,
    /expectedAssignmentId:\s*record\.expectedAssignmentId/,
    /expectedVersion:\s*record\.expectedVersion/,
    /const late = \(row: SessionConvo\) => timeoutPolicy \? replyTimeout\(row\.pendingReplySince,\s*timeoutNow,\s*timeoutPolicy\.warnMinutes,\s*timeoutPolicy\.closeMinutes\)/,
    /const timeoutLabel = late\(convo\);/,
    /<StatusTag\b[^\r\n]*>\{timeoutLabel \|\| replyLabel\}<\/StatusTag>/,
  ], [/data-proof=["']session-to-ticket["']/, /supportClient\.(?:createTicket|convertToTicket)\(/]);
  check("journal", [
    /const replySlot = \(adminId: number, customerId: string\) => `\$\{pendingKey\(adminId\)\}:\$\{customerId\}`/,
    /const firstPendingKey = \(adminId: number, customerId: string\) => `nexion-m3-first-pending:\$\{adminId\}:\$\{customerId\}`/,
    /const rememberPending = [^\r\n]*=>\s*\{\s*pendingMessages\.remember\(slot, commandKey, \{ payload: JSON\.stringify\(value\) \}\);\s*return pendingMessages\.isDurablyStored\(slot, commandKey\);/,
  ]);
  check("clientCommand", [/request\(`\/support-workbench\/commands\/\$\{encodeURIComponent\(key\)\}`/]);
  check("clientQueryMessage", [
    /await supportClient\.command\(key\)/,
    /receipt\.messageOperation !== expectedOperation/,
    /\(customerId && customerId !== target\) \|\| \(conversationNo && conversationNo !== conversation\)/,
  ]);
  check("client", [/"Idempotency-Key":\s*key/]);
  check("clientJson", [/headers:\s*keyHeader\(key\)/, /body:\s*JSON\.stringify\(body\)/]);
  check("clientRequest", [
    /const \{ transformResponseText, \.\.\.requestInit \} = init;/,
    /const headers = new Headers\(init\.headers\)/,
    /guardedFetch\([^\n]*\{\s*\.\.\.requestInit,\s*headers,/,
  ]);
  check("clientReply", [
    /sendConversationReply:\s*\(/,
    /\/replies\x60[\s\S]{0,100}json\("POST"/,
    /expectedStatus:\s*input\.expectedStatus/,
    /expectedVersion:\s*count\(input\.expectedVersion/,
    /expectedAssignmentId:\s*wireId\(input\.expectedAssignmentId/,
    /\},\s*idempotencyKey,\s*signal\)\)\s*$/,
  ], [/\bidempotencyKey\s*=(?!=|>)/]);
  check("knowledge", [/data-proof="support-faq-save"/, /I\.support\.faqs/, /filter\(faq\s*=>\s*faq\.surface\s*!==\s*"Ticket Create"\)/], [/data-proof="support-sla-category"/, /setParam\(\s*["']I\.support\.sla/]);
  check("proxy", [/["']conversations["']/, /ADMIN_TOKEN_COOKIE/, /Authorization:\s*\x60Bearer \$\{token\}\x60/, /headers\.set\(IDEMPOTENCY_KEY_HEADER,\s*idempotencyKey\)/, /method:\s*request\.method/, /cache:\s*"no-store"/]);
  check("pipeline", [/admin-support-surface-audit\.mjs/]);
  if (sources.appTicketStoreExists) failures.push("app: retired tickets store must stay absent");
  check("appApi", [
    /async function allConversations\(/,
    /parseConversationPage\(await client\.request/,
    /supportPath\("\/conversations\/cursor"\)/,
    /SUPPORT_CONVERSATION_PAGE_INCOMPLETE/,
  ], [/\b(?:createTicket|replyTicket|closeTicket|allTickets)\s*[:(]/, /supportPath\(["'\x60]\/tickets/]);
  check("appReply", [/\/replies/, /idempotencyKey:\s*requiredKey\(key\)/, /clientMessageId:\s*key/, /expectedStatus:\s*conversation\.status\.toUpperCase\(\)/, /expectedVersion:\s*conversation\.version/], [/\bkey\s*=(?!=|>)/]);
  check("appStore", [
    /supportApi\.conversations\(\)/,
    /supportApi\.conversation\(/,
    /supportApi\.startConversation\(/,
    /supportApi\.replyConversation\(/,
    /supportApi\.commandResult\(/,
    /persistSupportPending/,
  ], [/@\/mock\/(?:tickets|conversations)/, /\buseTickets\(/]);
  check("controller", [
    /@RequestMapping\("\/api\/app\/support"\)/,
    /@GetMapping\("\/conversations\/cursor"\)/,
    /@PostMapping\("\/conversations\/\{conversationNo\}\/replies"\)/,
    /service\.replyConversation\(/,
  ], [/@(?:Get|Post|Patch)Mapping\("\/tickets/]);
  check("backendReply", [
    /String requestHash = hash\(conversationNo, request\);/,
    /idempotent\(REPLY_SCOPE_PREFIX \+ userId,\s*idempotencyKey,\s*requestHash,/,
    /if \(!matches\(conversation\.status\(\),\s*conversation\.version\(\),\s*request\.expectedStatus\(\),\s*request\.expectedVersion\(\)\)\) \{\s*return replyRejection\(409, "CONVERSATION_CONFLICT", userId, conversationNo, idempotencyKey, requestHash, request\);/,
    /if \(!conversationRepository\.replyAsUser\([^\r\n]*\)\) \{[\s\S]*?if \(claimed\) \{/,
    /throw new AdminCommandBusinessRejection\(409, "CONVERSATION_CONFLICT",\s*replyRejectionResponse\(409, "CONVERSATION_CONFLICT", userId, conversationNo,\s*idempotencyKey, requestHash, request\.clientMessageId\(\)\)\);/,
    /throw new BizException\(409, "CONVERSATION_CONFLICT"\);\s*\}\s*return replyRejection\(409, "CONVERSATION_CONFLICT", userId, conversationNo, idempotencyKey, requestHash, request\);/,
    /return currentConversationResult\(userId, retained\);/,
  ]);
  check("service", [
    /REPLY_SCOPE_PREFIX\s*=\s*"APP_CONVERSATION_REPLY:";/,
    /idempotencyService\.executeRetained\(scope, key\.trim\(\), requestHash,/,
  ], [/idempotent\("APP_SUPPORT_TICKET_CREATE:/, /ticketRepository\.createTicket\(/]);
  check("retired", [/class RetiredSupportTickets\b/,
    /public boolean preHandle\([^\{]*\{\s*if\s*\(!retired\(request\.getServletPath\(\)\)\)\s*return true;\s*response\.setStatus\(410\);/,
    /json\.writeValue\([^;]*ApiResult\.fail\(410,\s*"SUPPORT_TICKETS_RETIRED"\)\);\s*return false;/,
  ]);
  // Only the reviewed Java predicate grammar is interpreted. Unknown control
  // flow fails closed rather than treating every matching string as reachable.
  const retired = sources.retired ?? "";
  const predicate = retired.match(/public static boolean retired\(String path\)\s*\{([\s\S]*?)\r?\n    \}/)?.[1]?.replace(/\/\/[^\r\n]*/g, "").trim() ?? "";
  const flow = predicate.match(/^if\s*\(((?:path\.equals\("[^"]*"\)\s*(?:\|\|\s*)?)+)\)\s*return false;\s*return\s+((?:path\.matches\("[^"]*"\)\s*(?:\|\|\s*)?)+);$/);
  if (!flow) failures.push("retired: predicate control flow changed and needs an explicit contract review");
  const patterns = [...(flow?.[2] ?? "").matchAll(/path\.matches\("([^"]*)"\)/g)].map(match => new RegExp("^(?:" + match[1] + ")$"));
  const exceptions = [...(flow?.[1] ?? "").matchAll(/path\.equals\("([^"]*)"\)/g)].map(match => match[1]);
  const blocked = route => !exceptions.includes(route) && patterns.some(regex => regex.test(route));
  for (const route of [
    "/api/app/support/tickets", "/api/app/support/acceptance/tickets/TK-1",
    "/api/admin/content/tickets/TK-1/replies", "/api/admin/content/support/acceptance/tickets/TK-1",
    "/api/app/support/conversations/CV-1/ticket", "/api/admin/content/conversations/CV-1/ticket",
    "/api/app/support/sla-targets", "/api/admin/content/knowledge/sla/technical",
  ]) if (!blocked(route)) failures.push("retired: missing 410 path coverage " + route);
  for (const route of ["/api/admin/content/tickets/load-config", "/api/admin/content/tickets/load-config/rebalance", "/api/app/support/conversations/CV-1/replies"]) {
    if (blocked(route)) failures.push("retired: live customer-service route blocked " + route);
  }
  if (!/if\s*\(path\.equals[\s\S]*?\)\s*return false;/.test(retired)) failures.push("retired: seat-capacity exceptions must stay explicit");
  failures.push(...auditReplyTimeoutBoundary(sources));
  return failures;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const appRoot = resolveNexionAppRoot({ adminRoot: ROOT });
  const backendRoot = resolveNexionBackendRoot({ adminRoot: ROOT });
  const failures = auditSupportSurface(loadSupportSources({ appRoot, backendRoot }));
  if (failures.length) {
    console.error("admin-support-surface-audit failed\n" + failures.map(failure => "- " + failure).join("\n"));
    process.exitCode = 1;
  } else console.log("admin-support-surface-audit passed: live conversations + FAQ + five routes + ticket 410 retirement");
}

// Static guard for SPEC-L2a01: semantic business actions must not regress to
// reason-only or free-text-only modal shells.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "./lib/strip-comments.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const a6GrantDiffCount = "permDiff.added.length + permDiff.removed.length + menuDiff.added.length + menuDiff.removed.length";

const required = [
  {
    file: "app/components/domain-views/design-kit.tsx",
    snippets: [
      'kind: "role-select"',
      'kind: "permission-matrix"',
      'kind: "copy-edit"',
      'kind: "course-authoring"',
      'kind: "campaign-edit"',
      'kind: "version-authoring"',
      'kind: "destructive-reason"',
      "businessMissing.length === 0",
      'data-proof="permission-diff-preview"',
    ],
  },
  {
    // A1-A06 (BUG-918): one confirmation — choose the role inside it, preview its permission changes, then submit.
    file: "app/components/domain-views/a-tabs/a1-accounts.tsx",
    snippets: [
      "confirmRoleChange(op, op.role)",
      /businessForm: \{\s*kind: "multi-field",[\s\S]*?key: "role", label: "新角色", inputKind: "select", current: initialPicked,/,
      'openOperation((picked = "") => ({ kind: "role", account: op, picked })',
      'data-proof="role-perm-diff-confirm"',
      "permissionDiff",
    ],
  },
  {
    // A1-A06 (BUG-918): the role picker lives in that confirmation; same-role blocks submit and shows no change.
    file: "app/components/domain-views/a-tabs/a1-accounts.tsx",
    label: "A1 改角色确认框里选角色",
    snippets: [
      'if (picked === op.role) return { message: "先选一个新角色", invalid: true, field: "role" };',
      "options: allowedRoles.map((role) => role.key),",
      "run: async (reason, picked) => {",
      "const change = picked ? changes[picked] : undefined;",
    ],
  },
  {
    // A6-A08: structured permission and menu changes go through confirmation and the grants endpoint.
    file: "app/components/domain-views/a-tabs/a6-roles.tsx",
    label: "A6 授权确认（含恢复草稿无改动禁用）",
    snippets: [
      "<GrantsEditorDrawer detail={detail}",
      "expectedPermissionCodes: detail.permissionCodes, expectedMenuIds: detail.menuIds,",
      'openGrants({ kind: "a6-grants", role: detail, input: grantsEditor.input',
      "const d = original.role, payload = original.input,",
      "const permDiff = setDiff(d.permissionCodes, payload.permissionCodes);",
      "const menuDiff = setDiff(d.menuIds, payload.menuIds);",
      `const nothing = ${a6GrantDiffCount} === 0;`,
      "openGrants(next, undefined, original.role, record);",
      /blockedReason:\s*\(draft\s*\|\|\s*previousRole\)\s*&&\s*nothing\s*\?\s*"[^"]+"\s*:\s*undefined,/,
      "<OperationConfirmModal briefKind={confirmReq.briefKind}",
      "blockedReason={confirmReq.blockedReason ?? (!recoveryRecord ? readReason : undefined)}",
      "if (view.blockedReason) throw new Error(view.blockedReason);",
      "await confirmReq.run(reason)",
      "await commands.send(record, retry)",
    ],
  },
  {
    // OP-18 / ST-55 / RT-013: both groups must be compared to the current grants.
    file: "app/components/domain-views/a-tabs/a6-grants.tsx",
    label: "A6「核对并提交」无改动禁用",
    snippets: [
      "const permSet = useMemo(() => new Set(input.permissionCodes), [input.permissionCodes]);",
      "const menuSet = useMemo(() => new Set(input.menuIds), [input.menuIds]);",
      "const permDiff = setDiff(input.expectedPermissionCodes, input.permissionCodes);",
      "const menuDiff = setDiff(input.expectedMenuIds, input.menuIds);",
      /const was = new Set\(before\);\s*const now = new Set\(after\);\s*return \{ added: after\.filter\(\(item\) => !was\.has\(item\)\), removed: before\.filter\(\(item\) => !now\.has\(item\)\) \};/,
      `const changed = ${a6GrantDiffCount} > 0;`,
      /primary=\{<Button\s+[^{}>]*\bdisabledReason=\{conflict\s*\?\s*conflict\.message\s*:\s*submissionProblem\s*\?\s*displayAdminError\(new Error\(submissionProblem\)\)\s*:\s*!changed\s*\?\s*"[^"]+"\s*:\s*undefined\}\s+onClick=\{onSubmit\}>核对并提交<\/Button>\}/,
    ],
  },
  {
    file: "lib/admin/a6a7-mutations.ts",
    snippets: ['case "a6-grants": return { path: `/roles/${original.role.id}/grants`, method: "PUT"'],
  },
  {
    // E1-A14: the live catalog's delete entry opens the destructive confirmation.
    file: "app/components/domain-views/e-tabs/e1-catalog.tsx",
    snippets: ["afterMenu(() => ctx.delSku(s.id, s.name))"],
  },
  {
    file: "app/components/domain-views/e-tabs/e1-page.tsx",
    snippets: [
      /delSku: \(id, name\) => openConfirm\(\{[^\n]+op: "sku-delete"[^\n]+businessForm: \{ kind: "destructive-reason"/,
      "<E1Catalog ctx={ctx}",
      "<OperationConfirmModal action={mc.name}",
      "businessForm={mc.businessForm",
      "reasonMin={8} reasonMax={200}",
      "await confirm(...args)",
    ],
  },
  {
    file: "app/components/domain-views/e-view.tsx",
    snippets: ['tab === "E1" ? <E1Area />', 'tab === "E2" && <E2Tasks ctx={ctx}'],
  },
  {
    file: "app/components/domain-views/e-tabs/hosting-centers.tsx",
    snippets: ["<E1Page onOpenHosting="],
  },
  {
    // Legacy catalog deletion was retired (E2-BE-02 / I210). DEVICE task disable has its own impact gate.
    file: "app/components/domain-views/e-tabs/e2-tasks.tsx",
    snippets: [
      'onClick={() => open("status", false)}',
      'if (kind === "status" && !enabled) void readImpact(target)',
      "!dialog.enabled && (!impact || impactLoading || impactError)",
      "disabledReason={formBlock}",
      "impact.productsLosingAllTasks",
      '<Field label="操作理由" required',
    ],
  },
  {
    // 2026-08-03 追平 I 域重写:草稿字段 camelCase 化并补越南语(draft.zh → draftZh 等)。
    file: "app/components/domain-views/i-tabs/i1-copy-ab.tsx",
    snippets: ['kind: "copy-edit"', "draftZh", "draftEn", "draftVi", "draftAudience", "draftTrafficSplit", "draftNote"],
  },
  {
    // I3-A07: cap adjustment remains a numeric edit backed by an A2 proposal.
    file: "app/components/domain-views/i-tabs/i3-campaign.tsx",
    snippets: [
      "const data = content.campaigns",
      "<CampaignFormDrawer",
      "actions.updateI3CampaignDraft(editing.id, payload, editing.revision, reason,",
      "scheduledAt", "budget", "liveCampaign",
      "onClick={() => adjustCap(tier, cap)}",
      "const adjustCap = (tier: TierK, cap: string, restored?: I3CapCommand) => openActionConfirm(",
      /edit: \{\s*kind: "number",[^}]+min: 1,\s*max: 10000,/,
      "const ticket = await proposeI3Cap(tier, cap, v, reason,",
    ],
  },
  {
    file: "lib/admin/i-client.ts",
    snippets: ['apiRequest<unknown>("/campaigns/overview")'],
  },
  {
    file: "lib/admin/i3-cap-commands.ts",
    snippets: [
      'findHighOp("i3_cap_adjust")',
      "await send(original, false)",
      "await createA2OperationProposal(original.request, original.commandKey, true)",
    ],
  },
  {
    // 2026-08-03 追平披露中心重写:草稿对象改 draftDisclosure/draftEditor,字段名去 draft. 前缀。
    file: "app/components/domain-views/i-tabs/i5-disclosures.tsx",
    snippets: ['data-business-form="version-authoring"', "VersionEditor", "effectiveDate", "requiresReack", "languageScope"],
  },
  {
    // I6 copy and course edits use structured editors, followed by the shared confirmation.
    file: "app/components/domain-views/i-tabs/i6-i18n.tsx",
    snippets: [
      "copyFormMissing(sm.placeholders ?? [], copyEditor, requiredLanguages)",
      "fixIntegrity(copyEditor.issue, copyEditor) : editKeyDraft(copyEditor)",
      /const editKeyDraft[^\n]+\n\s+confirmI6\(`message:/,
      "actions.saveI6LocalizedDraft(",
      "actions.fixI6Integrity(",
      "<CourseEditor rangeProblem={",
      "onSave={(form) => courseEditor?.save(form, requiredLanguages)}",
      /save: \(form\) => confirmI6\(`course:/,
      "actions.createI6Course(",
      "actions.updateI7CourseDraft(",
      "actions.createI7CourseVersion(",
      "actions.updateI7CourseVersion(",
      "openActionConfirm(confirmation)",
      'publishState: "draft"',
    ],
  },
  {
    file: "app/components/domain-views/i-tabs/i6-parts.tsx",
    snippets: [
      "placeholders.forEach((ph) =>",
      "courseFormMissing(spec, completed)",
      "const save = () => onSave(form)",
      'value={form[`title${F}`]',
      'value={form[`body${F}`]',
      'value={form.duration ?? ""}',
    ],
  },
  {
    file: "app/components/domain-views/i-view.tsx",
    snippets: ["<I3Campaign key={scopeKey}", "<I6I18n key={scopeKey}", "const succeeded = await mc.run(reason, newValue, businessValue)"],
  },
];

const forbidden = [
  { file: "app/components/domain-views/a-tabs/a1-accounts.tsx", pattern: /edit:\s*\{\s*kind:\s*"text"[\s\S]{0,120}role\[/, reason: "role change cannot be free-text edit" },
  { file: "app/components/domain-views/a-tabs/a1-accounts.tsx", pattern: /edit:\s*\{\s*kind:\s*"text"[\s\S]{0,160}M\/C\/R\/- × 7/, reason: "permission matrix cannot be free-text edit" },
  { file: "app/components/domain-views/i-tabs/i1-copy-ab.tsx", pattern: /editDraftV8\s*=\s*\(\)\s*=>\s*openConfirm/, reason: "copy draft edit must use businessForm" },
  { file: "app/components/domain-views/i-tabs/i3-campaign.tsx", pattern: /editDraft\s*=\s*\([^)]*\)\s*=>\s*openConfirm/, reason: "campaign draft edit must use businessForm" },
  { file: "app/components/domain-views/i-tabs/i6-i18n.tsx", pattern: /editKeyDraft\s*=\s*\(\)\s*=>\s*\n\s*openConfirm/, reason: "i18n draft edit must use businessForm" },
  { file: "app/components/domain-views/i-tabs/i6-i18n.tsx", pattern: /newCrs\s*=\s*\(\)\s*=>\s*\n\s*openConfirm/, reason: "course create must use businessForm" },
  { file: "app/components/domain-views/e-view.tsx", pattern: /const delSku\s*=\s*async[\s\S]{0,260}confirm\(/, reason: "SKU delete must use operation modal with destructive-reason" },
  { file: "app/components/domain-views/e-view.tsx", pattern: /const delTask\s*=\s*async[\s\S]{0,260}confirm\(/, reason: "task down must use operation modal with destructive-reason" },
  { file: "app/components/domain-views/e-tabs/e2-tasks.tsx", codeOnly: true, pattern: /\bctx\.delTask\s*\(/, reason: "E2 retired catalog delete cannot be mounted" },
  { file: "app/components/domain-views/e-view.tsx", codeOnly: true, pattern: /\bconst\s+delTask\s*=|\bop\s*:\s*["']task-down["']/, reason: "E2 retired catalog delete cannot open a confirmation" },
  { file: "app/components/domain-views/e-view.tsx", codeOnly: true, pattern: /\bfindHighOp\(\s*["']e2_task_delete["']\s*\)|\bop\s*:\s*["']e2_task_delete["']/, reason: "E2 retired catalog delete cannot send a write command" },
];

const failures = [];

for (const item of required) {
  const content = stripComments(read(item.file));
  for (const snippet of item.snippets) {
    if (!(typeof snippet === "string" ? content.includes(snippet) : snippet.test(content))) {
      const prefix = item.label ? `${item.label}: ` : "";
      failures.push({ file: item.file, reason: `${prefix}missing required snippet: ${snippet}` });
    }
  }
}

for (const item of forbidden) {
  const source = read(item.file);
  const content = item.codeOnly ? stripComments(source) : source;
  if (item.pattern.test(content)) failures.push({ file: item.file, reason: item.reason });
}

if (failures.length) {
  console.error(JSON.stringify({ status: "failed", failures }, null, 2));
  process.exit(1);
}

console.log(JSON.stringify({ status: "passed", checkedRequired: required.length, checkedForbidden: forbidden.length }, null, 2));

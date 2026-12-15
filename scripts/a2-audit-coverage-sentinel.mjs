#!/usr/bin/env node
// 守住 PC 现行高敏动作的 A2 发起路径，以及明确要求直写或只读的入口。
// E1、E4、H1 后端直写约束由 B195 跟进。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "./lib/strip-comments.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p, "utf8");
};
const count = (source, token) => source.split(token).length - 1;
const failures = [];
const A2 = "app/components/domain-views/a-tabs/a2-audit.tsx";
const A1 = "app/components/domain-views/a-tabs/a1-accounts.tsx";
const EVIEW = "app/components/domain-views/e-view.tsx";
const E1 = "app/components/domain-views/e-tabs/e1-page.tsx";
const H1 = "app/components/domain-views/h-tabs/h1-phase.tsx";
const I6 = "app/components/domain-views/i-tabs/i6-i18n.tsx";

function requireSnippets(file, source, label, snippets) {
  if (source == null) {
    failures.push(`${file} 未找到`);
    return;
  }
  for (const snippet of snippets) {
    if (!(typeof snippet === "string" ? source.includes(snippet) : snippet.test(source))) {
      failures.push(`${file}: ${label} 缺少 ${snippet}`);
    }
  }
}

const readCode = (file) => {
  const source = read(file);
  return source == null ? null : stripComments(source);
};

// 限定到组件内的处理函数，避免同页的其它动作替目标动作通过。
function handler(source, name) {
  const start = source.indexOf(`\n  const ${name} = `);
  if (start < 0) return "";
  const next = source.indexOf("\n  const ", start + 1);
  return source.slice(start, next < 0 ? undefined : next);
}

function confirmationBranches(source) {
  const starts = [...source.matchAll(/(?:if|else if) \(\(*mc\.op === "([^"]+)"/g)];
  return new Map(starts.map((match, index) => [
    match[1],
    source.slice(match.index, starts[index + 1]?.index ?? match.index + 900),
  ]));
}

// ── A. A2 审计页必须读取并处置真实后端工单 ──
const a2 = read(A2);
if (a2 == null) failures.push(`${A2} 未找到`);
else {
  for (const api of ["fetchA2Overview", "approveA2Operation", "rejectA2Operation", "exportA2Audit"]) {
    if (!a2.includes(api)) failures.push(`${A2}: 缺真实后端动作 ${api}`);
  }
}

// ── B. A1 账号治理读取真实后端，并由统一执行入口承接高敏动作 ──
const a1 = readCode(A1);
if (a1 == null) failures.push(`${A1} 未找到`);
else {
  requireSnippets(A1, a1, "A1 账号治理", [
    "await fetchA1Overview()",
    "confirmRoleChange(op, op.role)",
    "onSubmit={(form) => editAccount(editAccountTarget, form)}",
    "onSubmit={createAccount}",
  ]);
  requireSnippets(A1, handler(a1, "accountActions"), "A1 行操作", [
    "onSelect: () => changeRole(op)", "onSelect: () => reset2fa(op)", "onSelect: () => kickAllSessions(op)",
    "onSelect: () => disableAcct(op)", "onSelect: () => enableAcct(op)", "setEditAccountTarget(op)",
  ]);
  requireSnippets(A1, handler(a1, "propose"), "A1 统一提案", ['await submitRequest({ kind: "proposal", input: {', "command: spec.command"]);
  requireSnippets(A1, handler(a1, "submitRequest"), "A1 提案发送", ["return executeOriginal(record, false)"]);
  requireSnippets(A1, handler(a1, "executeOriginal"), "A1 提案执行入口", ["sendA1Pending(record)"]);
  const proposalCalls = [...a1.matchAll(/\b(?:void|await) propose\(toast, \{/g)].length;
  const proposalSources = count(a1, 'sourceDomain: "A1"');
  if (proposalCalls < 7 || proposalCalls !== proposalSources) {
    failures.push(`${A1}: A1 高敏动作数 ${proposalCalls} 与来源标记数 ${proposalSources} 不一致或少于 7,账号动作可能绕过 A2`);
  }
  for (const [name, operation, ...direction] of [
    ["confirmRoleChange", "a1_account_change_role"],
    ["reset2fa", "a1_account_reset_2fa"],
    ["editAccount", "a1_account_update_profile"],
    ["disableAcct", "a1_account_status_update", 'status: "disabled"'],
    ["enableAcct", "a1_account_status_update", 'status: "enabled"'],
    ["kickAllSessions", "a1_account_force_logout"],
    ["createAccount", "a1_account_create", "approval: true", 'await submitRequest({ kind: "create"'],
  ]) {
    requireSnippets(A1, handler(a1, name), name, [
      `findHighOp("${operation}")`, "await propose(toast, {", 'sourceDomain: "A1"', ...direction,
    ]);
  }
}
const aView = "app/components/domain-views/a-view.tsx";
requireSnippets(aView, readCode(aView), "A1 页面入口", ['tab === "A1" && <A1Accounts']);
const a1Pending = "lib/admin/a1-pending.ts";
requireSnippets(a1Pending, readCode(a1Pending), "A1 后端提案", [
  'case "proposal": return { kind: "proposal" as const, ticket: await createA2OperationProposal(request.input, key, true, true)',
]);

// ── C. E1、E5、E6 独立页面；E3、E4 通过 E 域外壳确认 ──
const e1Ops = [
  ["phase-save", ['op = mc.phaseId ? "e1_phase_patch" : "e1_phase_create"'], ["openPhaseEditor()", "openPhaseEditor(ph)"]],
  ["phase-archive", ['op = "e1_phase_archive"'], ["archivePhase(ph)"]],
  ["generation-gate-save", ['op = mc.generationGateId ? "e1_gate_patch" : "e1_gate_create"'], ["openGateEditor()", "openGateEditor(g)"]],
  ["generation-gate-force", ['op = "e1_gate_field"', "forceUnlock"], ["genForceUnlock(g)", "genForceLock(g)"]],
  ["generation-gate-archive", ['op = "e1_gate_archive"'], ["archiveGate(g)"]],
];
const e4Ops = [
  ["order-state", "e4_order_state"], ["order-refund", "e4_order_refund"],
  ["order-cancel", "e4_order_cancel"], ["order-terminal", "e4_order_terminal"],
];
const ev = readCode(EVIEW);
if (ev == null) failures.push(`${EVIEW} 未找到`);
else {
  if (!ev.includes("usePropose")) failures.push(`${EVIEW}: E 域高敏动作未接统一提案入口`);
  requireSnippets(EVIEW, ev, "E 域页面入口", [
    'tab === "E1" ? <E1Area />', 'tab === "E3" && <E3Lifecycle ctx={ctx}', 'tab === "E4" && <E4Orders ctx={ctx}',
    'tab === "E5" && <E5Ops ctx={ctx}', 'tab === "E6" && <E6ComputeConfigComp ctx={ctx}',
  ]);
  const branches = confirmationBranches(ev.slice(ev.indexOf("<OperationConfirmModal")));
  // param-fixed 与两个旧 E5 操作分支已无入口。现行 E5 的确认分流在 E5DeviceActions。
  requireSnippets(EVIEW, branches.get("param") ?? "", "E3 单项确认", ["await proposeParam(mc.paramKey, v, before, reason"]);
  requireSnippets(EVIEW, branches.get("param-multi") ?? "", "E3 批量配置确认", [
    'findHighOp(isE6Batch ? "e6_compute_config_batch" : "e3_config_batch")', "await propose(ctx.toast, {",
    'sourceDomain: isE6Batch ? "E6" : "E3"', "command: def.buildCommand({ values })",
  ]);
  requireSnippets(EVIEW, handler(ev, "proposeParam"), "E3 单项配置提案", [
    "if (isE3ParamKey(paramKey))", 'findHighOp("e3_config")', "command: def.buildCommand({ key: paramKey, value: canonicalValue })",
  ]);
  requireSnippets(EVIEW, handler(ev, "propose"), "E3 后端提案入口", [
    'if (spec.sourceDomain === "E3")', "await e3Proposals.submit(spec, { ...e3Params })",
  ]);
  const e4Orders = "app/components/domain-views/e-tabs/e4-orders.tsx";
  const orders = readCode(e4Orders);
  for (const [op, command] of e4Ops) {
    requireSnippets(e4Orders, orders, "E4 确认入口", [`op: "${op}"`]);
    requireSnippets(EVIEW, branches.get(op) ?? "", `onConfirm 分支 "${op}"`, [
      `findHighOp("${command}")`, "await sendE4Proposal({", 'sourceDomain: "E4"', "command: def.buildCommand(",
    ]);
  }
  requireSnippets(e4Orders, orders, "E4 实退金额字段", [
    "<E4OrderDrawer ctx={ctx}", 'const amountField = { key: "refundAmountUsdt"',
    'e4RefundAmountError(value.refundAmountUsdt ?? "", o.amt)',
    /businessForm: channel\s+\? \{ kind: "multi-field", fields: \[amountField, reasonField\], feedback: amountFeedback \}\s+: \{ kind: "multi-field", [^\n]+fields: \[\s+amountField,/,
  ]);
  requireSnippets(EVIEW, ev, "E4 确认传入表单值", [
    "businessForm={mc.businessForm}", "onConfirm={async (reason, newValue, businessValue) => {",
  ]);
  requireSnippets(EVIEW, branches.get("order-refund") ?? "", "E4 实退金额提案", [
    'const refundAmountUsdt = businessValue?.refundAmountUsdt ?? ""',
    "e4RefundAmountError(refundAmountUsdt, mc.refundFacts?.originalAmountUsdt ?? null)",
    "command: def.buildCommand({ orderNo: mc.orderId, refundChannel, refundReasonCode, refundAmountUsdt })",
  ]);
  requireSnippets(EVIEW, handler(ev, "sendE4Proposal"), "E4 后端提案", [
    "const request = retained ? retained.request : {",
    "command: spec.command", "spec, request,",
    "createA2OperationProposal(original.request!, original.commandKey, true, true)",
    ": await createA2OperationProposal(request, key, true, true)",
  ]);
}
const e3Lifecycle = "app/components/domain-views/e-tabs/e3-lifecycle.tsx";
requireSnippets(e3Lifecycle, readCode(e3Lifecycle), "E3 单项与批量修改入口", [
  "ctx.openActionConfirm(spec)", 'const single = (s: Single) => open({', 'op: "param", paramKey: s.key',
  'const multi = (m: Multi) => open({', 'op: "param-multi"',
  'action={adjust(["E.device.capacity.floorPct"], () => single(',
  'action={adjust(["E.device.stageEarlyEnd", "E.device.stageMidEnd", "E.device.cycleMonths"], () => multi(',
]);
const e3Proposals = "app/components/domain-views/e-tabs/e3-proposals.ts";
requireSnippets(e3Proposals, readCode(e3Proposals), "E3 后端提案", [
  "await send(record, false)", "createA2OperationProposal(original.input, original.commandKey, true)",
]);
const e4Registry = "lib/admin/high-ops-registry.ts";
requireSnippets(e4Registry, readCode(e4Registry), "E4 最终序列化的提案参数保留实退金额", [
  /buildCommand: \(ctx\) => \(\{ domain: "E", op: "e4_order_refund",\s+params: \{ orderNo: String\(ctx\.orderNo\), refundChannel: String\(ctx\.refundChannel \?\? "WALLET"\),\s+\.\.\.\(ctx\.refundAmountUsdt === undefined \? \{\} : \{ refundAmountUsdt: String\(ctx\.refundAmountUsdt\) \}\),\s+\.\.\.\(ctx\.refundReasonCode \? \{ refundReasonCode: String\(ctx\.refundReasonCode\) \} : \{\}\)\s*\}\s*\}\),/,
]);
const confirmKit = "app/components/domain-views/design-kit.tsx";
requireSnippets(confirmKit, readCode(confirmKit), "E4 共用表单传值", [
  "<BusinessFormBlock spec={activeBusinessForm} value={businessValue} attempted={attempted} onChange={setBusinessValue}",
  "activeBusinessForm ? businessValue : undefined",
]);

const e5Ops = "app/components/domain-views/e-tabs/e5-ops.tsx";
requireSnippets(e5Ops, readCode(e5Ops), "E5 设备页入口", ["return <E5DevicePage ctx={ctx} />"]);
const e5Page = "app/components/domain-views/e-tabs/e5-device-page.tsx";
requireSnippets(e5Page, readCode(e5Page), "E5 设备操作入口", [
  "<E5CommandScope ctx={ctx} refresh={refresh} readBack={readBack}",
  "<E5DeviceActions device={d} ctx={ctx} />", "<E5DeviceActions device={selected} ctx={ctx} inline />",
]);
const e5Actions = "app/components/domain-views/e-tabs/e5-device-actions.tsx";
const e5ActionSource = readCode(e5Actions);
requireSnippets(e5Actions, e5ActionSource, "E5 设备确认入口", [
  "onSelect: () => setAction(intent)", "items={options}", "onClick={option.onSelect}",
  'add("activate",', 'add("force-activate",', 'add("deactivate",', 'add("unbind",', 'add(d.opsPaused ? "resume" : "pause",',
  "await sendE5Command(record, retry)",
]);
const e5Confirm = e5ActionSource?.match(/\{action && <OperationConfirmModal[\s\S]*?onConfirm=\{async reason => \{([\s\S]*?)\n      \}\} \/>\}/)?.[1] ?? "";
requireSnippets(e5Actions, e5Confirm, "E5 确认与提案、直发分流", [
  'if (action === "force-activate" || action === "unbind") {',
  /if \(action === "force-activate" \|\| action === "unbind"\) \{\s+const def = findHighOp\(action === "unbind" \? "e5_device_unbind" : "e5_device_force_activate"\)!;\s+path = "\/api\/admin\/platform\/audit\/operations";/,
  "command: def.buildCommand({ deviceId: d.deviceId })",
  /\} else if \(action === "restore"\) \{\s+const def = findHighOp\("e3_restore"\)!;\s+path = "\/api\/admin\/platform\/audit\/operations";/,
  'path = action === "pause" || action === "resume" ? `/api/admin/devices/batch/${action}` : `/api/admin/devices/${d.deviceId}/${action}`;',
]);
// 保留确认分支选定的地址，后续只通过同一份持久化请求发出。
if ([...e5Confirm.matchAll(/\bpath\s*=(?!=)/g)].length !== 4) {
  failures.push(`${e5Actions}: E5 确认后的发送地址必须来自提案（强制激活和解绑、撤销回收）、旧任务或普通设备操作分支，不得另行改写`);
}
requireSnippets(e5Actions, e5Confirm, "E5 确认保存并发送同一地址", [
  /e5Commands\.remember\(fingerprint, commandKey, \{ actorId: String\(session.adminId\), authEpoch: epoch, intent: action, label: LABELS\[action\], device: d, reason: normalized, path, method: "POST", body: JSON\.stringify\(body\), \.\.\.\(action === "legacy" && candidate \? \{ proof: candidate \} : \{\}\) \}\);/,
  "const record = e5Commands.list().find(row => row.commandKey === commandKey)!",
  "() => state.execute(record, false)",
]);
const e5Command = "lib/admin/e5-command.ts";
requireSnippets(e5Command, readCode(e5Command), "E5 原请求发送", [
  "if (!retry) return sendOriginal(record, false)", "await guardedFetch(record.path, {",
  "method: record.method, body: record.body,",
]);

const e6Config = "app/components/domain-views/e-tabs/e6-compute-config.tsx";
requireSnippets(e6Config, readCode(e6Config), "E6 在役单项与批量确认", [
  /<PhoneReplacementPolicyPanel\s*\/>/, "<E6Estimates ctx={ctx}",
  "onClick={()=>setEdit({key:e6YieldKey(p.key)", "{edit&&<E6ConfirmModal",
  'findHighOp("e6_compute_config")!,params={paramKey:edit.key,value}',
  'await m.proposal(scope,"calibration",', "command:def.buildCommand(params)",
]);
const e6Mutations = "app/components/domain-views/e-tabs/e6-mutations.tsx";
requireSnippets(e6Mutations, readCode(e6Mutations), "E6 单项配置后端提案", [
  'return start(scope, section, input.action, { kind: "proposal"', "await sendOriginal(original, false)",
  "await createA2OperationProposal(record.payload.input, record.commandKey, true)",
]);
const e6Policy = "app/components/domain-views/e-tabs/phone-replacement-policy-panel.tsx";
// 换机面板独立读取策略。没有有效版本时，按钮和离开页面时的保存入口都不能进入确认。
requireSnippets(e6Policy, readCode(e6Policy), "E6 批量配置后端提案", [
  /setPolicy\(null\);\s*try\s*\{\s*const response = await fetchE6ComputeConfig\(\)/,
  "const next = parsePhonePolicy(response.phoneBinding)", "setPolicy(next)",
  "const blocked = loading || busy || !!confirm || !!activePending || !canWrite || !policy?.policyVersion || denied",
  /const previewBlock = activePending \? "[^"]+" : blocked\s*\? "[^"]+" : draftError/,
  /async function submit\(reason: string\)\s*\{\s*if \(mutation\.current \|\| !confirm \|\| !ack \|\| reason\.trim\(\)\.length < 8 \|\| reason\.trim\(\)\.length > 200 \|\| !canWrite \|\| activePending\)\s*return;/,
  "disabledReason={previewBlock} onClick={() => preview()}", "saveBlocked={previewBlock} onSave={preview}",
  /function preview\([^)]*\)\s*\{\s*if \(previewBlock \|\| !policy\?\.policyVersion\) \{ cancelPageDeparture\(afterSubmitted\); return; \}\s*setConfirm\(\{ values: phonePolicyValues\(allow, values\), version: policy\.policyVersion,/,
  "onConfirm={submit}", 'findHighOp("e6_compute_config_batch")',
  "command: def.buildCommand({ values: confirm.values, expectedPolicyVersion: confirm.version })",
  "await createA2OperationProposal(input, key, true)",
]);
const e1Host = "app/components/domain-views/e-tabs/hosting-centers.tsx";
requireSnippets(e1Host, readCode(e1Host), "E1 页面入口", ["<E1Page onOpenHosting="]);
const e1Source = readCode(E1);
if (e1Source == null) failures.push(`${E1} 未找到`);
else {
  const e1 = e1Source.slice(e1Source.indexOf("export function E1Page("));
  requireSnippets(E1, e1, "E1 确认入口", [
    "openActionConfirm: openConfirm", "<E1Catalog ctx={ctx}", "<OperationConfirmModal action={mc.name}", "await confirm(...args)",
  ]);
  const confirm = handler(e1, "confirm");
  const branches = confirmationBranches(confirm);
  const e1Catalog = "app/components/domain-views/e-tabs/e1-catalog.tsx";
  const catalog = readCode(e1Catalog);
  for (const [op, commands, actions] of e1Ops) {
    requireSnippets(e1Catalog, catalog, `E1 动作 "${op}"`, [`op: "${op}"`, ...actions]);
    requireSnippets(E1, branches.get(op) ?? "", `onConfirm 分支 "${op}"`, commands);
  }
  requireSnippets(E1, confirm, "E1 确认后发起提案", [
    "const def = findHighOp(op)", "await submit({ action: mc.name", 'sourceDomain: "E1"', "command: def.buildCommand(context)",
  ]);
  requireSnippets(E1, handler(e1, "submit"), "E1 提案发送", ["() => send(replacement, false)"]);
  requireSnippets(E1, handler(e1, "send"), "E1 后端提案", [
    "return createA2OperationProposal({", "command: spec.command", "post(record)",
  ]);
}

// ── D. 焦点动作接真实 A2；J1 即时关停，恢复走 A2 ──
const J1_IMMEDIATE = "app/components/domain-views/j-tabs/j1-killswitch.tsx";
const j1 = read(J1_IMMEDIATE);
if (j1 == null) {
  failures.push(`${J1_IMMEDIATE} 未找到`);
} else {
  if (!j1.includes("actions.toggleJ1KillSwitch(command.gate, false") || !j1.includes("actions.emergencyDisableJ1")) {
    failures.push(`${J1_IMMEDIATE}: J1 熔断/批量熔断未直连业务接口`);
  }
  if (j1.includes("actions.toggleJ1KillSwitch(command.gate, true") || !j1.includes('op: "j1_gate_resume"')
      || !j1.includes("createA2OperationProposal(input, key, true)") || !j1.includes("fetchA2ProposalByKey(key)")) {
    failures.push(`${J1_IMMEDIATE}: J1 恢复应提交 A2 并可按原命令号核对`);
  }
}

const hView = "app/components/domain-views/h-view.tsx";
requireSnippets(hView, readCode(hView), "H1 页面入口", ['tab === "H1" && <H1Phase']);
const h1 = readCode(H1);
if (h1 == null) failures.push(`${H1} 未找到`);
else {
  requireSnippets(H1, h1, "H1 确认入口", [
    "onClick={() => openDial(row,", "onClick={() => openControl(control)}", "onClick={() => openRevoke(row)}", "await confirm.run(reason,",
  ]);
  const direction = h1.match(/^function amplifies\([\s\S]*?^\}/m)?.[0] ?? "";
  requireSnippets(H1, direction, "H1 到账审查窗口放大方向", [
    'return key === "withdrawCooldownDays" ? Number(after) < Number(before) : Number(after) > Number(before)',
  ]);
  requireSnippets(H1, direction, "H1-A09 加强合规审查方向", [
    'if (key === "complianceHoldEnabled") return before === "是" && after === "否"',
  ]);
  requireSnippets(H1, handler(h1, "openDial"), "H1 月参数方向分流", [
    "const before = text(row.dials[dial.key])",
    /const approvalFor = \(value: string\) => amplifies\(dial.key,\s+before,\s+value\)/,
    /approvalFor\(value\),/,
    /const amplified = amplifies\(dial.key,\s+before,\s+value\);/, 'const request = amplified ? proposal("h1_phase_dial",',
    ": patch(dial.key,", "await submit(scope,", "[request]",
  ]);
  requireSnippets(H1, handler(h1, "openControl"), "H1 阶段控制提案", [
    "await submit(scope,", '[proposal("h1_phase_control",',
  ]);
  requireSnippets(H1, handler(h1, "openRevoke"), "H1 撤销覆盖提案", [
    "run: async (reason) => submit(scope,", '[proposal("h1_phase_override",',
  ]);
  requireSnippets(H1, handler(h1, "proposal"), "H1 提案请求", ['return h1Request("proposal",']);
  requireSnippets(H1, handler(h1, "submit"), "H1 提案发送", ["await afterWrite(row)"]);
  requireSnippets(H1, handler(h1, "afterWrite"), "H1 执行入口", ["await executeH1(row,"]);
}
const h1Mutations = "lib/admin/h1-mutations.ts";
requireSnippets(h1Mutations, readCode(h1Mutations), "H1 后端提案与直写", [
  'if (request.kind === "proposal") {', "await createA2OperationProposal(input, request.commandKey, true)",
  "await sendH1StoredPatch(request.path, request.body, request.commandKey)",
]);

const iView = "app/components/domain-views/i-view.tsx";
requireSnippets(iView, readCode(iView), "I6 页面入口", ["<I6I18n key={scopeKey}"]);
const i6 = readCode(I6);
if (i6 == null) failures.push(`${I6} 未找到`);
else {
  requireSnippets(I6, i6, "I6 确认入口", [
    "onClick={() => pubCrs(c)}", "onClick={() => adjRwd(c)}",
    "onClick={() => publishCourseVersion(versionCourse, row)}", "onClick={() => rollbackCourseVersion(versionCourse, row)}",
    'activateCourse(c, "first_publish", reason, target)', 'activateCourse(c, "version_publish", reason, row)',
    'activateCourse(c, "version_rollback", reason, row)', "<RewardRangeDrawer open current={rangeCurrent} draft={rangeDrawerDraft}", "onSubmit={submitRange}",
  ]);
  requireSnippets(I6, handler(i6, "activateCourse"), "I6 正奖励课程激活提案", [
    'const rawReward = independent ? target.payload.rewardNex : target.rewardNex',
    "if (Number(rawReward) > 0) {",
    'await submitHIRewardCommand(scope, { kind: "proposal", input: hiRewardProposal(session, `i7_course_${kind}`',
  ]);
  requireSnippets(I6, handler(i6, "adjRwd"), "I6 线上课程调奖提案", [
    'hiRewardProposal(session, "i7_course_reward_adjust"',
    'return submitHIRewardCommand(hiCourseRewardScope(c.id), { kind: "proposal"',
  ]);
  requireSnippets(I6, handler(i6, "submitRange"), "I6 奖励范围方向分流", [
    'const approval = direction === "widen" || direction === "mixed"',
    "if (approval) { await proposed(await submitRangeProposal(",
    "await submitRangeDirect(from, next, opened.revision, reason)",
  ]);
}
const i6RangeDrawer = "app/components/domain-views/i-tabs/i6-reward-range.tsx";
requireSnippets(i6RangeDrawer, readCode(i6RangeDrawer), "I6 精确范围方向与按钮", [
  "const SCALE = 6", 'const [whole, fraction = ""] = value.trim().split(".")',
  'return BigInt(whole || "0") * BigInt(`1${"0".repeat(SCALE)}`) + BigInt((fraction + "0".repeat(SCALE)).slice(0, SCALE) || "0")',
  "const x = scaled(a); const y = scaled(b); return x === y ? 0 : x < y ? -1 : 1",
  "const low = cmp(next.min.trim(), current.min)", "const high = cmp(next.max.trim(), current.max)",
  "const widen = low < 0 || high > 0", "const tighten = low > 0 || high < 0",
  'return widen && tighten ? "mixed" : widen ? "widen" : tighten ? "tighten" : "same"',
  'const direction = problems.any ? "same" : rangeDirection(current, draft)',
  'const needsApproval = direction === "widen" || direction === "mixed"', "onSubmit(direction);",
]);
const i6Course = "lib/admin/hi-reward-commands.ts";
requireSnippets(i6Course, readCode(i6Course), "I6 课程后端提案", [
  'if (payload.kind === "proposal" && payload.input.command.domain === "I") {',
  "await sendI6CourseProposal(draft, false)",
  'await guardedFetch("/api/admin/platform/audit/operations", { method: "POST"',
]);
const i6Range = "lib/admin/i6-reward-range-commands.ts";
requireSnippets(i6Range, readCode(i6Range), "I6 奖励范围后端提案与直写", [
  'RANGE_OP = "i7_course_reward_range_adjust"', 'const record = save("proposal", from, to, expectedRevision, reason)',
  "await sendProposal(record, false)", "const envelope = await send(record, retry)",
  'const direct = record.kind === "direct"',
  'await guardedFetch(direct ? "/api/admin/content/i18n-learning/reward-range" : "/api/admin/platform/audit/operations", {',
  'method: direct ? "PATCH" : "POST"',
]);
const a2Client = "lib/admin/a2-client.ts";
requireSnippets(a2Client, readCode(a2Client), "共用后端提案端点", [
  /await a2Request<BackendTicket>\("\/operations", \{\s+method: "POST",[\s\S]*?body: JSON\.stringify\(input\)/,
  /await guardedFetch\(`\/api\/admin\/platform\/audit\$\{path\}`, \{\s+\.\.\.init,/,
]);

const g1 = read("app/components/domain-views/g-tabs/g1-staking.tsx");
if (g1 == null) {
  failures.push("g1-staking: 退役产品的只读页面未找到");
} else {
  if (g1.includes("usePropose")) {
    failures.push("g1-staking: T04 退役只读页不得提交写操作提案");
  }
  for (const command of ["updateG1StakingPoolParam", "updateG1StakingPoolSaleStatus", "updateG1StakingPoolKillStatus", "updateG1StakingVisibility"]) {
    if (g1.includes(command)) failures.push(`g1-staking: T04 退役只读页仍含写命令 ${command}`);
  }
}
const d2 = read("app/components/domain-views/d-tabs/d2-withdrawals.tsx");
if (d2 != null) {
  if (d2.includes("usePropose")) {
    failures.push("d2-withdrawals: 当前 D2 PRD 要求理由确认后即时执行,不得回退到待审批队列");
  }
  for (const command of ["openActionConfirm", "reviewD2Withdrawal", "reviewD2WithdrawalsBatch"]) {
    if (!d2.includes(command)) failures.push(`d2-withdrawals: 缺少确认或直接业务命令 ${command}`);
  }
  // 改版在入口和失败回读后拦截覆盖率，数字放在事实区，不再依赖通用确认框的 amplifies 标签。
  for (const gate of [
    "d5.coverageRatio < d5.redlinePct",
    "const approveGateReason = approveGateText(withdrawGate, d5)",
    'if (action === "APPROVE" && approveGateReason) return approveGateReason',
    "const blocked = blockedReason(row, action)",
    'disabledReason={batchAction === "APPROVE" ? approveGateReason : undefined}',
    'action === "APPROVE" ? approveGateText(gateRef.current, d5Ref.current)',
  ]) {
    if (!d2.includes(gate)) failures.push(`d2-withdrawals: 放行资金流出未经过 B1 覆盖率确认门 ${gate}`);
  }
  for (const idempotency of ["pendingKeys", "operationKey"]) {
    if (!d2.includes(idempotency)) failures.push(`d2-withdrawals: 缺少稳定幂等保护 ${idempotency}`);
  }
}
const result = {
  status: failures.length === 0 ? "passed" : "failed",
  checked: {
    a2BackendWorkflow: A2,
    a1BackendWorkflow: A1,
    eviewGapBranches: `${EVIEW} (E3 单项及批量、E4 ${e4Ops.length} 项)`,
    e1GapBranches: `${E1} (${e1Ops.length} ops)`,
    e5DeviceWorkflow: e5Actions,
    e6ConfigWorkflow: `${e6Config} + ${e6Policy}`,
    focalProposalCardinality: "A1 >= 7, G1 retired-readonly (0 write commands), D2 immediate-with-required-audit, D2 approve coverage gate",
    pendingRealtime: `${A2} backend tickets + J1 restore + H1 / I6 proposals`,
  },
  failureCount: failures.length,
  failures,
};
console.log(JSON.stringify(result, null, 2));
if (failures.length > 0) process.exit(1);

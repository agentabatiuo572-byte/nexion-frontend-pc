"use client";

import { fApprovalPermissionText } from "@/lib/admin/f-approval-names";
import { Fact, Facts, Field, Fold, Input, Notice, Table, Th, Tr, Td, Cell } from "@/app/components/rd";
import { formatF4AmbassadorBucketTitle } from "@/lib/admin/f4-ambassador-display";
import type { F4AmbassadorPolicy, F4AmbassadorPolicyUpdate } from "@/lib/admin/f1-client";
import { isF1OutcomeUncertainError } from "@/lib/admin/f1-stable-write";
import { isA2OutcomeUncertainError } from "@/lib/admin/a2-client";
import { compareEditDecimals, multiFieldIssues, type BusinessFormSpec, type BusinessFormValue } from "../design-kit";
import { decimalText, moneyText } from "./f4-shared";
import type { FViewCtx, McSpec } from "./types";
import type { F4ConfirmationSnapshot } from "@/lib/admin/f4-approval";

export function f4PolicyValues(policy: F4AmbassadorPolicy): BusinessFormValue {
  return {
    policyVersion: policy.policyVersion, defaultBudgetUsdt: String(policy.defaultBudgetUsdt),
    ...Object.fromEntries(policy.buckets.flatMap(bucket => [
      [`${bucket.id}.title`, bucket.title], [`${bucket.id}.rule`, bucket.rule], [`${bucket.id}.range`, bucket.range],
      [`${bucket.id}.min`, String(bucket.minBudgetUsdt)], [`${bucket.id}.max`, String(bucket.maxBudgetUsdt)],
    ])),
  };
}

const isAmount = (key: string) => key === "defaultBudgetUsdt" || /\.(min|max)$/.test(key);
export const equalF4PolicyValue = (a: string, b: string, key: string) => a.trim() === b.trim()
  || isAmount(key) && compareEditDecimals(a, b) === 0;

export function f4PolicyConfirmation(ctx: FViewCtx, policy: F4AmbassadorPolicy, conflict?: F4ConfirmationSnapshot["policyConflict"]): McSpec {
  let baselineReady = true;
  type Field = Extract<BusinessFormSpec, { kind: "multi-field" }>["fields"][number];
  // 金额按十进制原文比较，和服务端一致：转成 Number 会把 99.999999999999999 当成 100。
  const amount = (raw?: string) => /^[0-9]+(?:\.[0-9]+)?$/.test(raw?.trim() ?? "") ? raw!.trim() : undefined;
  const below = (a: string, b: string) => compareEditDecimals(a, b)! < 0;
  // 接口去掉末尾的 0 后最多收六位小数；分类上下限原来就超过六位的，没改可以原样交回（kept），默认预算没有这个例外。
  const budget = (label: string, kept?: string) => ({ label, inputKind: "number", min: 100, max: 10_000,
    validate: (raw: string) => {
      const value = amount(raw);
      return value === undefined ? "预算须填写十进制金额" : below(value, "100") || below("10000", value) ? `${label}要填 100–10,000 USDT`
        : /\.\d{6}\d*[1-9]/.test(value) && (kept === undefined || compareEditDecimals(value, kept) !== 0) ? `${label}最多 6 位小数` : undefined;
    } } as const);
  const mainFields: Field[] = [
    { key: "policyVersion", label: "规则版本", current: policy.policyVersion, pattern: "^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$" },
    { key: "defaultBudgetUsdt", current: String(policy.defaultBudgetUsdt), ...budget("默认预算") },
  ];
  const bucketRows = policy.buckets.map((bucket) => {
    const name = formatF4AmbassadorBucketTitle(bucket.id, bucket.title);
    const fields: Field[] = [
      { key: `${bucket.id}.title`, label: `${name} 名称`, current: bucket.title, maxLength: 80 },
      { key: `${bucket.id}.rule`, label: `${name} 申请条件`, current: bucket.rule, maxLength: 500 },
      { key: `${bucket.id}.range`, label: `${name} 显示的金额范围`, current: bucket.range, maxLength: 80 },
      { key: `${bucket.id}.min`, current: String(bucket.minBudgetUsdt), ...budget(`${name} 最低预算`, String(bucket.minBudgetUsdt)) },
      { key: `${bucket.id}.max`, current: String(bucket.maxBudgetUsdt), ...budget(`${name} 最高预算`, String(bucket.maxBudgetUsdt)) },
    ];
    return { bucket, name, fields };
  });
  const limits = () => [
    { key: "defaultBudgetUsdt", label: "默认预算", before: policy.defaultBudgetUsdt },
    ...policy.buckets.map(bucket => ({ key: `${bucket.id}.max`, label: `${formatF4AmbassadorBucketTitle(bucket.id, bucket.title)} · 最高预算`, before: bucket.maxBudgetUsdt })),
  ];
  const changedLimits = (values: BusinessFormValue) => limits().flatMap((limit) => {
    const after = values[limit.key]?.trim();
    return after && compareEditDecimals(after, String(limit.before)) ? [{ ...limit, after }] : [];
  });
  const requiresApproval = (changes: ReturnType<typeof changedLimits>) => changes.some(({ before, after }) => below(String(before), after));
  const formatAmount = (value: string | number) => `${decimalText(value)} USDT`;
  const baseline = f4PolicyValues(policy);
  const changed = (values: BusinessFormValue) => Object.keys(baseline).some(key => !equalF4PolicyValue(values[key] ?? "", baseline[key], key));
  const allFields = [...mainFields, ...bucketRows.flatMap(({ fields }) => fields)];
  const fieldIssues = (values: BusinessFormValue) => multiFieldIssues({ kind: "multi-field", fields: allFields }, values);
  /** 几项之间的错误，按写在哪一组下面分（OP-15）。相关的项各自填对了才比，有一项没填好时先改那一项。 */
  const relationIssues = (values: BusinessFormValue) => {
    const issues = fieldIssues(values);
    const found: Record<string, { keys: string[]; message: string }> = {};
    const value = (key: string) => values[key]?.trim() && !issues[key] ? values[key].trim() : undefined;
    const ranges = bucketRows.map(({ bucket: { id }, name }) => ({ id, name, keys: [`${id}.min`, `${id}.max`], min: value(`${id}.min`), max: value(`${id}.max`) }));
    for (const { id, name, keys, min, max } of ranges) if (min && max && below(max, min)) found[id] = { keys, message: `${name} 最高预算不能低于最低预算` };
    const budgetValue = value("defaultBudgetUsdt");
    if (budgetValue && ranges.every(({ id, min, max }) => min && max && !found[id]) && !ranges.some(({ min, max }) => !below(budgetValue, min!) && !below(max!, budgetValue)))
      found.main = { keys: ["defaultBudgetUsdt", ...ranges.flatMap(({ keys }) => keys)], message: "默认预算要落在某一类的预算范围里" };
    return found;
  };
  const show = (key: string, value: string) => value === "" ? "—" : isAmount(key) ? formatAmount(value) : value;
  const conflictNotice = (values: BusinessFormValue) => {
    if (!conflict) return null;
    const openedWith = typeof conflict === "object" ? conflict : {};
    const diff = allFields.flatMap(({ key, label }) => {
      const latest = baseline[key];
      const draft = (values[key] ?? "").trim();
      const opened = openedWith[key];
      const changedByOther = opened !== undefined && !equalF4PolicyValue(opened, latest, key);
      if (!changedByOther && equalF4PolicyValue(draft, latest, key)) return [];
      return [{ key, label, latest, draft, previous: changedByOther ? `他人修改前：${show(key, opened)}` : undefined }];
    });
    return <Notice tone="warn" title="版本已变化，草稿已保留">
      <p>{changed(values) ? "有人先改了规则。请核对你在最新规则上改动的项目，重新填写理由。" : "最新规则已包含草稿的改动，无需提交。"}</p>
      {diff.length > 0 && <Table label="最新内容和草稿对比">
        <thead><tr><Th>项目</Th><Th>最新</Th><Th>你的草稿</Th></tr></thead>
        <tbody>{diff.map(({ key, label, latest, draft, previous }) => <Tr key={key}>
          <Td>{label}</Td><Td><Cell num={isAmount(key)} main={show(key, latest)} sub={previous} /></Td><Td><Cell num={isAmount(key)} main={show(key, draft)} /></Td>
        </Tr>)}</tbody>
      </Table>}
    </Notice>;
  };

  return { briefKind: "config",
    name: "调整区域大使申请规则",
    title: "调整大使申请规则",
    businessForm: { kind: "multi-field", fields: allFields, amplifies: values => requiresApproval(changedLimits(values)),
      feedback: values => { const relation = Object.values(relationIssues(values))[0]; return { message: relation?.message ?? "", invalid: !!relation }; },
      requireAnyChange: changed },
    statedBrief: {
      impact: "保存后 App 的大使申请页下次打开或刷新就用新规则；已经提交的申请不按新规则改金额。",
      check: "只改文字、调低预算或调高最低预算时直接保存；调高默认预算或任一类的最高预算要另一位超级管理员批准。",
    },
    detail: "四类的编号固定不能改。已知的四类在 PC 和 App 上显示内置的中文名称和条件，自定义的名称和条件文字不一定显示给用户。",
    completionCopy: "填写理由后即时保存，不经审批。",
    teamApproval: {
      source: "F4",
      resolve: (values) => {
        const changes = changedLimits(values);
        if (!requiresApproval(changes)) return undefined;
        return {
          heading: "提高预算 · 另一位超级管理员批准后生效",
          completionCopy: "批准前 App 继续用现在的规则。提交和批准时都会检查兑付覆盖率。",
          comparison: <div className="f4-policy-diff">
            <Facts><Fact k="批准人要有">{fApprovalPermissionText()}</Fact></Facts>
            <Table label="预算变更对比">
              <thead><tr><Th>预算</Th><Th align="right">现在</Th><Th align="right">改后</Th></tr></thead>
              <tbody>{changes.map(({ key, label, before, after }) => <Tr key={key}>
                <Td>{label}</Td><Td align="right"><Cell num main={formatAmount(before)} /></Td><Td align="right"><Cell num main={formatAmount(after)} /></Td>
              </Tr>)}</tbody>
            </Table>
          </div>,
        };
      },
      renderForm: (values, change, locked, _approval, shown, check) => {
        const issues = fieldIssues(values), relations = relationIssues(values);
        const errorOf = (field: Field) => {
          const issue = check.shows(field.key) ? issues[field.key] : undefined;
          if (issue) shown(issue);
          return issue ?? check.empty(field.key);
        };
        // 离开改的那一项就报，不等到没碰过的另一项；另一项正在改时先不报，填一半的数不算错。
        const relationError = (group: string) => {
          const relation = relations[group];
          if (!relation) return undefined;
          const edited = relation.keys.filter(key => !equalF4PolicyValue(values[key] ?? "", baseline[key], key));
          if (!(edited.length ? edited.every(key => check.shows(key)) : relation.keys.some(key => check.shows(key)))) return undefined;
          shown(relation.message);
          return relation.message;
        };
        const groupError = (id: string, message: string | undefined) => message && <div id={id} className="rd-form-error f4-policy-rule" role="alert">{message}</div>;
        // relatedId：这一项牵涉的组内错误，读屏回到控件时一起读出来（CP-52）。
        const input = (field: Field, control: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }, relatedId?: string) => <Input {...control} name={field.key}
          aria-describedby={[control["aria-describedby"], relatedId].filter(Boolean).join(" ") || undefined} aria-invalid={control["aria-invalid"] ?? (relatedId ? true : undefined)}
          aria-label={field.label} type={field.inputKind ?? "text"} min={field.min} max={field.max}
          step={field.inputKind === "number" ? "any" : undefined} maxLength={field.maxLength}
          title={field.inputKind !== "number" ? values[field.key] : undefined}
          value={values[field.key] ?? ""} disabled={locked} required
          onChange={(event) => change({ ...values, [field.key]: event.target.value })} />;
        const mainErrors = mainFields.map(errorOf), mainRelated = relationError("main"), mainRelatedId = check.id("main-relation");
        return <div className="f4-policy-form">
          {conflictNotice(values)}
          <div className="f4-policy-main">
            <Field id={check.id(mainFields[0].key)} label="规则版本" required explain="3–64 位，可用字母、数字、点、横线和下划线。" error={mainErrors[0]}>{(control) => input(mainFields[0], control)}</Field>
            <Field id={check.id(mainFields[1].key)} label="默认预算（USDT）" required explain="100–10,000 USDT，最多 6 位小数，要落在某一类的预算范围里。" error={mainErrors[1]}>{(control) => input(mainFields[1], control, mainRelated && mainRelatedId)}</Field>
            {groupError(mainRelatedId, mainRelated)}
          </div>
          {bucketRows.map(({ bucket, name, fields }) => {
            const bucketErrors = fields.map(errorOf), related = relationError(bucket.id), relatedId = check.id(`${bucket.id}-relation`), wrong = [...bucketErrors, related].filter(Boolean);
            return <Fold key={bucket.id} inset alert={wrong.length > 0} closedReason={wrong.map(message => message!.replace(`${name} `, "")).join("；") || undefined} title={name} summary={`${moneyText(values[`${bucket.id}.min`] ?? "")}–${moneyText(values[`${bucket.id}.max`] ?? "")} USDT`}>
              <fieldset className="f4-policy-bucket" aria-label={`${name}（${bucket.id}）`}>
              <Field id={check.id(fields[0].key)} label="名称" required hint="≤ 80 字" error={bucketErrors[0]}>{(control) => input(fields[0], control)}</Field>
              <Field id={check.id(fields[2].key)} label="显示范围" required hint="≤ 80 字" error={bucketErrors[2]}>{(control) => input(fields[2], control)}</Field>
              <Field id={check.id(fields[3].key)} label="最低预算（USDT）" required error={bucketErrors[3]}>{(control) => input(fields[3], control, related && relatedId)}</Field>
              <Field id={check.id(fields[4].key)} label="最高预算（USDT）" required error={bucketErrors[4]}>{(control) => input(fields[4], control, related && relatedId)}</Field>
              {groupError(relatedId, related)}
              <div className="f4-policy-rule"><Field id={check.id(fields[1].key)} label="申请条件" required hint="≤ 500 字" error={bucketErrors[1]}>{(control) => input(fields[1], control)}</Field></div>
              </fieldset>
            </Fold>;
          })}
        </div>;
      },
    },
    run: async (reason, values) => {
      if (!values) throw new Error("请填写完整");
      if (!baselineReady) {
        await ctx.refreshF4PolicyBaseline(policy, values);
        throw new Error("版本已变化，草稿已保留，请核对后再保存。");
      }
      if (!changed(values)) throw new Error("现行规则已包含拟改值，无需提交。");
      const payload: F4AmbassadorPolicyUpdate = {
        policyVersion: values.policyVersion.trim(),
        expectedRevision: policy.revision,
        defaultBudgetUsdt: values.defaultBudgetUsdt.trim(),
        buckets: policy.buckets.map(({ id }) => ({
          id,
          title: values[`${id}.title`].trim(),
          rule: values[`${id}.rule`].trim(),
          range: values[`${id}.range`].trim(),
          minBudgetUsdt: values[`${id}.min`].trim(),
          maxBudgetUsdt: values[`${id}.max`].trim(),
        })),
      };
      if (payload.buckets.some(({ minBudgetUsdt, maxBudgetUsdt }) => below(maxBudgetUsdt, minBudgetUsdt))) {
        throw new Error("最低预算不能高于最高预算");
      }
      if (!payload.buckets.some(({ minBudgetUsdt, maxBudgetUsdt }) => !below(payload.defaultBudgetUsdt, minBudgetUsdt) && !below(maxBudgetUsdt, payload.defaultBudgetUsdt))) {
        throw new Error("默认预算须落在至少一个分类的预算范围内");
      }
      try {
        if (requiresApproval(changedLimits(values))) {
          await ctx.submitTeamApproval("F4", payload, reason);
        } else {
          if (await ctx.updateF4AmbassadorPolicy(payload, reason)) ctx.toast("区域大使申请规则已更新");
        }
      } catch (error) {
        if (!isF1OutcomeUncertainError(error) && !isA2OutcomeUncertainError(error)
          && (error as { backendMessage?: string }).backendMessage === "AMBASSADOR_POLICY_VERSION_CONFLICT") {
          baselineReady = false;
          await ctx.refreshF4PolicyBaseline(policy, values);
        }
        throw error;
      }
    },
  };
}

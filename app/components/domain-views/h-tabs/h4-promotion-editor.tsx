"use client";
import { cancelPageDeparture } from "@/lib/nav/leave-navigation";
import { englishCopyHint, isEnglishCopy } from "@/lib/admin/content-language-rules";
import { getRequiredContentLanguages, OPERATING_LANGUAGE_CODES, type OperatingLanguageCode } from "@/lib/admin/platform-experience-client";
import { H4DateTimeField } from './h4-date-time-field';
import { nexGridBrandText } from "@/lib/admin/brand-copy";
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { AudiencePreview, Catalog, Draft, DraftAudience, DraftPurchaseRule, DraftRewardSpec, Limit, PolicyRef, Promotion, Template } from '@/lib/admin/promotion-types';
import { PromotionApiError, promotionRead } from '@/lib/admin/promotion-client';
import { promotionDraftChanges } from '@/lib/admin/promotion-conflict';
import { PromotionSaveConflict } from './h4-promotion-conflict';
import { StatusTag } from '@/app/components/rd';
import { Eye, LayoutTemplate, SlidersHorizontal, Trash2 } from 'lucide-react';
import { PromotionRightsDialog } from './h4-promotion-policies';
import { PromotionBanner } from './h4-promotion-banner';
import { Amount, EditorSummary } from './h4-promotion-board';
import { LeaveDialog, useNavigationLeaveGuard } from '../i-tabs/i5-writes';
import type { LeaveIntent } from '@/lib/nav/leave-navigation';
import { newPurchaseRule, changeRewardType, promotionRewardTypes, changeTemplate, dateInput, limitText, policyKey, policyLabel, policyRef, utcInput, parsePromotionNumericInput, promotionInputText, promotionChoiceError, promotionBudgetComparison, promotionDraftForRequest, promotionPublicText, type PromotionNumericKind } from '@/lib/admin/promotion-form';
import { uploadRestoreMemory, Button, Card, ConfirmCommand, Dialog, Field, Notice, PromotionSteps, ReadError, Summary, Table, TEMPLATE_LABELS, text, labelState, rewardText, promotionAssetText, formatTime, countCell, weakDash, zoneLabel } from './h4-promotion-ui';
import { permName } from '@/lib/admin/rbac-labels';
function dayRangeText(range?: { minDays?: number | null; maxDays?: number | null } | null) {
    const min = range?.minDays, max = range?.maxDays;
    if (min == null && max == null) return '未配置';
    if (min != null && max != null) return `${min}–${max} 天`;
    return min != null ? `至少 ${min} 天` : `最多 ${max} 天`;
}
function shortagePolicyLabel(value?: Draft['shortagePolicy'] | null) {
    return value === 'RULE_STOP' ? '停止该规则新增预留' : value === 'ACTIVITY_PAUSE' ? '暂停整个活动' : '未配置';
}
function ReadOnlyPolicy({ refValue, catalog, kind }: { refValue: PolicyRef | null | undefined; catalog: Catalog; kind: string }) {
    const [rightsOpen, setRightsOpen] = useState(false);
    const matched = catalog.policies.find(p => policyKey(p) === policyKey(refValue));
    if (!refValue) return <>未配置</>;
    if (!matched) return <>原引用当前不可用（尾号 {refValue.policyId.slice(-8)}）</>;
    return <>
        <span>{policyLabel(matched, catalog)} · v{matched.version} · {matched.state === 'APPROVED' ? '已批准' : '当前不可用'}</span>
        {kind === 'DEVICE_RIGHTS' && <> <a className="btn link" href="#" aria-haspopup="dialog" onClick={e => { e.preventDefault(); setRightsOpen(true); }}>查看权益详情</a></>}
        {rightsOpen && <PromotionRightsDialog policy={matched} catalog={catalog} onClose={() => setRightsOpen(false)}/>}
    </>;
}
type NumericInputs = Record<string, string>;
type NumericBinding = {raw?: string; onRaw: (raw: string) => void};
type ExitTarget = 'detail' | 'review' | { resume: () => void; intent?: LeaveIntent };
function NumericField({label, kind, value, binding, onChange, hint, inline = false}: {
    label: string; kind: PromotionNumericKind; value: string | number | null | undefined;
    binding: NumericBinding; onChange: (value: string | number | null) => void; hint?: ReactNode; inline?: boolean;
}) {
    const id = useId(), raw = binding.raw ?? promotionInputText(value), result = parsePromotionNumericInput(raw, kind);
    const help = result.error ? <span className="input-error" role="alert">{result.error}</span> : hint;
    const input = <input type="text" inputMode={kind === 'amount' ? 'decimal' : 'numeric'} value={raw} aria-label={inline ? label : undefined} aria-describedby={inline && help ? id : undefined} aria-invalid={!!result.error} onChange={e => { const next = e.target.value; binding.onRaw(next); const parsed = parsePromotionNumericInput(next, kind); if (!parsed.error) onChange(parsed.value); }}/>;
    return inline ? <>{input}{help && <small id={id}>{help}</small>}</> : <Field label={label} hint={help}>{input}</Field>;
}
function focusFormatError() {
    if (typeof document !== 'undefined') [...document.querySelectorAll('dialog[open], .rd-modal')].at(-1)?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}
function invalidNumbers(fields: Array<[string, PromotionNumericKind, string | number | null | undefined]>, inputs: NumericInputs) {
    return fields.some(([key, kind, value]) => !!parsePromotionNumericInput(inputs[key] ?? promotionInputText(value), kind).error);
}
export function LimitField({ label, value, onChange, numeric }: {
    label: string;
    value: Limit | null | undefined;
    onChange: (v: Limit | null) => void;
    numeric: NumericBinding;
}) {
    const [mode, setMode] = useState(value?.mode || (numeric.raw ? 'LIMITED' : '')), modeHint = useId();
    const choiceError = promotionChoiceError(mode, ['LIMITED', 'UNLIMITED']);
    useEffect(() => { if (value)
        setMode(value.mode); }, [value]);
    return <div className="rd-form-field h4-field"><span className="rd-form-label">{label}</span><select className="rd-input" aria-label={label + '设置方式'} aria-invalid={!!choiceError} aria-describedby={choiceError ? modeHint : undefined} value={mode} onChange={e => { setMode(e.target.value); numeric.onRaw(''); onChange(e.target.value === 'UNLIMITED' ? { mode: 'UNLIMITED' } : null); }}><option value="">未配置</option><option value="LIMITED">设置上限</option><option value="UNLIMITED">无限制</option></select>{choiceError && <small id={modeHint} className="input-error" role="alert">{choiceError}</small>}{mode === 'LIMITED' && <NumericField inline label={label} kind="limit" value={value?.mode === 'LIMITED' ? value.value : null} binding={numeric} onChange={v => onChange(v === null ? null : {mode: 'LIMITED', value: v as number})}/>}</div>;
}
export function PolicySelect({ label, kind, value, catalog, onChange, asset, productNo }: {
    label: string;
    kind: string;
    value: PolicyRef | null | undefined;
    catalog: Catalog;
    onChange: (v: PolicyRef | null) => void;
    asset?: string;
    productNo?: string | null;
}) {
    const [rightsOpen, setRightsOpen] = useState(false);
    const options = catalog.policies.filter(p => p.content.kind === kind && (!asset || ('asset' in p.content && p.content.asset === asset)) && (!productNo || ('productNo' in p.content && p.content.productNo === productNo)));
    const selected = options.find(p => policyKey(p) === policyKey(value));
    return <><Field label={label} hint={selected ? <><span>{selected.fixture ? '仅限隔离范围使用 · ' : ''}版本 {selected.version} · {selected.state === 'APPROVED' ? '已批准' : '当前不可用'}</span><span title={selected.policyId}> · 引用尾号 {selected.policyId.slice(-8)}</span>{kind === 'DEVICE_RIGHTS' && <a className="btn link" href="#" aria-haspopup="dialog" onClick={e => {e.preventDefault(); setRightsOpen(true);}}>查看权益详情</a>}</> : '从已批准政策选择；未配置会阻止提交审核。'}><select value={policyKey(value)} onChange={e => { const p = options.find(p => policyKey(p) === e.target.value); onChange(p ? policyRef(p) : null); }}><option value="">请选择已批准政策</option>{value && !selected && <option value={policyKey(value)} disabled>原引用当前不可用</option>}{options.map(p => <option key={policyKey(p)} value={policyKey(p)} disabled={p.state !== 'APPROVED'}>{policyLabel(p,catalog)} · v{p.version}{p.state === 'APPROVED' ? ' · 已批准' : ' · 不可用'}</option>)}</select></Field>{rightsOpen && selected && <PromotionRightsDialog policy={selected} catalog={catalog} onClose={() => setRightsOpen(false)}/>}</>;
}
function RewardFields({ role, value, onChange, catalog, inputs, onInput, prefix }: {
    role: 'BUYER' | 'DIRECT_INVITER';
    value: DraftRewardSpec | null | undefined;
    onChange: (v: DraftRewardSpec | null) => void;
    catalog: Catalog;
    inputs: NumericInputs;
    onInput: (key: string, raw: string) => void;
    prefix: string;
}) {
    const [typeChange, setTypeChange] = useState<DraftRewardSpec['type'] | null>(null);
    const binding = (field: string): NumericBinding => ({raw: inputs[`${prefix}.${field}`], onRaw: raw => onInput(`${prefix}.${field}`, raw)});
    return <fieldset className="form-section"><legend>{role === 'BUYER' ? '购买者奖励' : '直接邀请人奖励'}</legend><Field label="奖励类型 *" hint={promotionChoiceError(value?.type, promotionRewardTypes(role)) || undefined}><select aria-invalid={!!promotionChoiceError(value?.type, promotionRewardTypes(role))} value={value?.type || ''} onChange={e => { if (!e.target.value) {
        onChange(null);
        return;
    } const next = e.target.value as DraftRewardSpec['type']; if (value && value.type !== next)
        setTypeChange(next);
    else
        onChange(changeRewardType(value, next, role)); }}><option value="">未配置</option><option value="DEVICE">设备赠礼</option><option value="USDT">USDT</option><option value="UVT">UVT</option>{role === 'BUYER' && <option value="DISCOUNT_USDT">订单立减（USDT）</option>}</select></Field>
    {typeChange && <Notice title="切换奖励类型" kind="warn">原金额、赠品和对应政策会清空，奖励身份保留。<div className="actions"><Button onClick={() => setTypeChange(null)}>保留原类型</Button><Button onClick={() => { onChange(changeRewardType(value, typeChange, role)); setTypeChange(null); }}>确认切换</Button></div></Notice>}
    {value?.type === 'DEVICE' && <div className="grid2"><Field label="赠送设备 *" hint={promotionChoiceError(value.giftProductNo, catalog.skus.map(s => s.productNo)) || undefined}><select aria-invalid={!!promotionChoiceError(value.giftProductNo, catalog.skus.map(s => s.productNo))} value={value.giftProductNo || ''} onChange={e => onChange({ ...value, giftProductNo: e.target.value || null, deviceRightsProfile: null })}><option value="">请选择赠送设备</option>{catalog.skus.map(s => <option key={s.productNo} value={s.productNo} disabled={!s.available || !s.giftEligible}>{(text(s.name))}{!s.available || !s.giftEligible ? ' · 不可赠送' : ''}</option>)}</select></Field><NumericField label="每组赠送数量 *" kind="quantity" value={value.quantity} binding={binding('quantity')} onChange={v => onChange({...value, quantity: v as number | null})}/><PolicySelect label="设备权益引用 *" kind="DEVICE_RIGHTS" value={value.deviceRightsProfile} catalog={catalog} productNo={value.giftProductNo} onChange={p => onChange({ ...value, deviceRightsProfile: p })}/></div>}
    {value && (value.type === 'USDT' || value.type === 'UVT') && <div className="grid2"><NumericField label={`每组 ${nexGridBrandText(value.type)} 奖励金额 *`} kind="amount" value={value.amount} binding={binding('amount')} hint="固定精确金额，最多 6 位小数。" onChange={v => onChange({...value, amount: v as string | null})}/><PolicySelect label={`${nexGridBrandText(value.type)} 资产政策 *`} kind="ASSET" value={value.assetPolicy} catalog={catalog} asset={value.type} onChange={p => onChange({ ...value, assetPolicy: p })}/></div>}
    {value?.type === 'DISCOUNT_USDT' && <NumericField label="每组订单立减金额（USDT） *" kind="amount" value={value.amount} binding={binding('amount')} hint="直接减少订单应付，最多 6 位小数；立减不能超过对应商品扣除已有优惠后的应付金额，整单实付须大于 0。" onChange={v => onChange({...value, amount: v as string | null})}/>}
  </fieldset>;
}
function RuleEditor({ initial, catalog, dual, readOnly, onClose, onSave }: {
    initial: DraftPurchaseRule;
    catalog: Catalog;
    dual: boolean;
    readOnly: boolean;
    onClose: () => void;
    onSave: (r: DraftPurchaseRule) => void;
}) {
    const [rule, setRule] = useState(() => structuredClone(initial));
    const [inputs, setInputs] = useState<NumericInputs>({});
    const patch = (value: Partial<DraftPurchaseRule>) => setRule({ ...rule, ...value });
    const onInput = (key: string, raw: string) => setInputs(current => ({...current, [key]: raw}));
    const binding = (key: string): NumericBinding => ({raw: inputs[key], onRaw: raw => onInput(key, raw)});
    const rewardFields = (prefix: string, reward: DraftRewardSpec | null | undefined): Array<[string, PromotionNumericKind, string | number | null | undefined]> => reward?.type === 'DEVICE' ? [[prefix+'.quantity', 'quantity', reward.quantity]] : reward ? [[prefix+'.amount', 'amount', reward.amount]] : [];
    const formatInvalid = invalidNumbers([['minBuyQty', 'quantity', rule.minBuyQty], ['priority', 'priority', rule.priority], ['maxGroups', 'limit', rule.maxGroups?.mode === 'LIMITED' ? rule.maxGroups.value : null], ['maxGroupsPerPerson', 'limit', rule.maxGroupsPerPerson?.mode === 'LIMITED' ? rule.maxGroupsPerPerson.value : null], ...rewardFields('buyer', rule.buyerReward), ...(dual ? rewardFields('inviter', rule.inviterReward) : [])], inputs);
    const choicesInvalid = !!promotionChoiceError(rule.productNo, catalog.skus.map(s => s.productNo)) || !!promotionChoiceError(rule.repeatMode, ['PER_GROUP', 'ONCE_PER_ORDER']) || [rule.maxGroups, rule.maxGroupsPerPerson].some(limit => !!promotionChoiceError(limit?.mode, ['LIMITED', 'UNLIMITED'])) || [rule.buyerReward, dual ? rule.inviterReward : null].some((reward, index) => !!promotionChoiceError(reward?.type, promotionRewardTypes(index === 0 ? 'BUYER' : 'DIRECT_INVITER')) || reward?.type === 'DEVICE' && !!promotionChoiceError(reward.giftProductNo, catalog.skus.map(s => s.productNo)));
    const changeReward = (prefix: 'buyer' | 'inviter', reward: DraftRewardSpec | null) => {
        const key = prefix === 'buyer' ? 'buyerReward' : 'inviterReward';
        if (reward?.type !== rule[key]?.type) setInputs(current => Object.fromEntries(Object.entries(current).filter(([name]) => !name.startsWith(prefix+'.'))));
        patch({[key]: reward});
    };
    if (readOnly) {
        const skuName = (productNo?: string | null) => text(catalog.skus.find(s => s.productNo === productNo)?.name);
        const rewardRows = (roleLabel: string, value: DraftRewardSpec | null | undefined): Array<[string, ReactNode]> => {
            if (!value) return [[roleLabel, '未配置']];
            if (value.type === 'DEVICE') return [
                [roleLabel, `设备赠礼 · ${skuName(value.giftProductNo)} × ${value.quantity ?? '未配置'}`],
                [`${roleLabel}权益引用`, <ReadOnlyPolicy key={roleLabel} refValue={value.deviceRightsProfile} catalog={catalog} kind="DEVICE_RIGHTS"/>],
            ];
            if (value.type === 'DISCOUNT_USDT') return [[roleLabel, `订单立减 ${value.amount ?? '未配置'} USDT`]];
            return [
                [roleLabel, `${value.amount ?? '未配置'} ${nexGridBrandText(value.type)}`],
                [`${roleLabel}资产政策`, <ReadOnlyPolicy key={roleLabel} refValue={value.assetPolicy} catalog={catalog} kind="ASSET"/>],
            ];
        };
        return <Dialog title="查看购买规则" icon={SlidersHorizontal} wide onClose={onClose} footer={<Button onClick={onClose}>关闭</Button>}>
            <Summary rows={[
                ['购买设备', skuName(rule.productNo)],
                ['每组购买数量', rule.minBuyQty != null ? `${rule.minBuyQty} 台` : '未配置'],
                ['计奖方式', rule.repeatMode === 'PER_GROUP' ? '每满一组发放' : rule.repeatMode === 'ONCE_PER_ORDER' ? '每笔订单仅一次' : '未配置'],
                ['每单最大计奖组数', limitText(rule.maxGroups)],
                ['活动内每人最大计奖组数', limitText(rule.maxGroupsPerPerson)],
                ['规则优先级', rule.priority ?? '未配置'],
                ...rewardRows('购买者奖励', rule.buyerReward),
                ...(dual ? rewardRows('直接邀请人奖励', rule.inviterReward) : []),
            ]}/>
        </Dialog>;
    }
    return <Dialog title={initial.productNo ? '编辑购买规则' : '添加购买设备'} icon={SlidersHorizontal} wide onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" disabled={readOnly} onClick={() => { if (formatInvalid || choicesInvalid) { focusFormatError(); return; } onSave({ ...rule, ...(!dual ? { inviterReward: null } : {}) }); }}>保留到草稿</Button></>}><p>订单立减直接减少购买者应付金额；设备与资产奖励按各自规则发放。提交审核前须填写完整配置。</p><fieldset disabled={readOnly}><div className="grid2"><Field label="购买设备 *" hint={promotionChoiceError(rule.productNo, catalog.skus.map(s => s.productNo)) || (initial.productNo ? '已有规则的购买设备不能直接改选；请移除原规则，再添加新设备，保留原设备的累计记录。' : undefined)}><select disabled={!!initial.productNo} aria-invalid={!!promotionChoiceError(rule.productNo, catalog.skus.map(s => s.productNo))} value={rule.productNo || ''} onChange={e => patch({ productNo: e.target.value || null })}><option value="">请选择购买设备</option>{catalog.skus.map(s => <option key={s.productNo} value={s.productNo} disabled={!s.available}>{(text(s.name))}{!s.available ? ' · 暂不可用' : ''}</option>)}</select></Field><NumericField label="每组购买数量 *" kind="quantity" value={rule.minBuyQty} binding={binding('minBuyQty')} onChange={v => patch({minBuyQty: v as number | null})}/></div><fieldset className="form-section"><legend>计奖方式与组数上限</legend><div className="form-grid"><Field label="计奖方式 *" hint={promotionChoiceError(rule.repeatMode, ['PER_GROUP', 'ONCE_PER_ORDER']) || undefined}><select aria-invalid={!!promotionChoiceError(rule.repeatMode, ['PER_GROUP', 'ONCE_PER_ORDER'])} value={rule.repeatMode || ''} onChange={e => patch({ repeatMode: e.target.value as DraftPurchaseRule['repeatMode'] || null })}><option value="">请选择</option><option value="PER_GROUP">每满一组发放</option><option value="ONCE_PER_ORDER">每笔订单仅一次</option></select></Field><LimitField label="每单最大计奖组数" numeric={binding('maxGroups')} value={rule.maxGroups} onChange={v => patch({ maxGroups: v })}/><LimitField label="活动内每人最大计奖组数" numeric={binding('maxGroupsPerPerson')} value={rule.maxGroupsPerPerson} onChange={v => patch({ maxGroupsPerPerson: v })}/><NumericField label="规则优先级 *" kind="priority" value={rule.priority} binding={binding('priority')} onChange={v => patch({priority: v as number | null})}/></div><p className="help">按账户与受益角色累计，改版不重置；未配置不等于无限制。</p></fieldset><div className={dual ? 'beneficiaries' : ''}><RewardFields role="BUYER" value={rule.buyerReward} onChange={v => changeReward('buyer', v)} catalog={catalog} inputs={inputs} onInput={onInput} prefix="buyer"/>{dual && <RewardFields role="DIRECT_INVITER" value={rule.inviterReward} onChange={v => changeReward('inviter', v)} catalog={catalog} inputs={inputs} onInput={onInput} prefix="inviter"/>}</div></fieldset></Dialog>;
}
function CombinationEditor({draft, catalog, readOnly, onChange, onClose}: {
    draft: Draft; catalog: Catalog; readOnly: boolean; onChange: (value: Partial<Draft>) => void; onClose: () => void;
}) {
    const [inputs, setInputs] = useState<NumericInputs>({}), rules = draft.rules || [];
    const skuChoices = catalog.skus.map(s => s.productNo);
    const choiceError = promotionChoiceError(draft.combinationMatch, ['ALL', 'ANY']);
    const formatInvalid = invalidNumbers(rules.map(r => [r.ruleId, 'quantity', r.minBuyQty]), inputs);
    const choicesInvalid = !!choiceError || rules.some(r => !!promotionChoiceError(r.productNo, skuChoices));
    const name = (productNo: string | null | undefined) => (text(catalog.skus.find(s => s.productNo === productNo)?.name)) || '未配置';
    const reward = (value: DraftRewardSpec | null | undefined) => {
        const ref = value?.type === 'DEVICE' ? value.deviceRightsProfile : value && value.type !== 'DISCOUNT_USDT' ? value.assetPolicy : null;
        const policy = catalog.policies.find(p => p.policyId === ref?.policyId && p.version === ref.version && p.contentHash === ref.contentHash);
        return <>{rewardText(value, value?.type === 'DEVICE' ? name(value.giftProductNo) : undefined)}<small>{value?.type === 'DISCOUNT_USDT' ? '直接抵扣订单应付，沿用活动批准政策' : policy ? policyLabel(policy, catalog) : '政策尚未确认'}</small></>;
    };
    if (readOnly) {
        return <Dialog title="查看组合购买条件" icon={SlidersHorizontal} wide onClose={onClose} footer={<Button onClick={onClose}>关闭</Button>}>
            <Summary rows={[
                ['组合购买匹配', draft.combinationMatch === 'ALL' ? '同时满足全部购买项' : draft.combinationMatch === 'ANY' ? '满足任一购买项' : '未配置'],
                ...rules.flatMap((r, i) => [
                    [`购买设备 ${i + 1} · ${name(r.productNo)}`, `每组 ${r.minBuyQty ?? '未配置'} 台 · ${r.repeatMode === 'PER_GROUP' ? '每满一组发放' : r.repeatMode === 'ONCE_PER_ORDER' ? '每笔订单仅一次' : '计奖方式未配置'} · 每单 ${limitText(r.maxGroups)} 组 · 每人累计 ${limitText(r.maxGroupsPerPerson)} 组`],
                    [`购买者奖励 ${i + 1}`, reward(r.buyerReward)],
                    ...(r.inviterReward ? [[`直接邀请人奖励 ${i + 1}`, reward(r.inviterReward)] as [string, ReactNode]] : [])
                ] as Array<[string, ReactNode]>)
            ]}/>
        </Dialog>;
    }
    return <Dialog title="编辑组合购买条件" icon={SlidersHorizontal} wide onClose={onClose} footer={<Button disabled={readOnly} onClick={() => { if (readOnly) return; if (formatInvalid || choicesInvalid) { focusFormatError(); return; } onClose(); }}>保留到草稿</Button>}><p>每个购买设备仍按对应规则分别计奖；组合匹配随当前草稿一起保存。</p><fieldset disabled={readOnly} className="form-section"><legend>组合购买项</legend>{rules.map((item, i) => <div className="grid2" key={item.ruleId}><Field label={'购买设备 ' + (i + 1)} hint={promotionChoiceError(item.productNo, skuChoices) || '购买设备请在规则中配置；如需换设备，先移除原规则再添加新设备。'}><input readOnly value={name(item.productNo)}/></Field><NumericField label={'最低数量 ' + (i + 1)} kind="quantity" value={item.minBuyQty} binding={{raw: inputs[item.ruleId], onRaw: raw => setInputs(current => ({...current, [item.ruleId]: raw}))}} onChange={value => onChange({rules: rules.map(r => r.ruleId === item.ruleId ? {...r, minBuyQty: value as number | null} : r)})}/></div>)}<Field label="组合购买匹配 *" hint={choiceError || '多型号组合至少添加两种购买设备。'}><select aria-invalid={!!choiceError} value={draft.combinationMatch || ''} onChange={e => onChange({combinationMatch: (e.target.value || null) as Draft['combinationMatch']})}><option value="">请选择</option><option value="ALL">同时满足全部购买项</option><option value="ANY">满足任一购买项</option></select></Field><p className="help">至少配置两种购买设备；未填写完整仍可保留草稿，不能提交审核或发布。</p></fieldset><Summary rows={rules.flatMap((r, i) => [
        [`购买设备 ${i + 1} · ${name(r.productNo)}`, `每组 ${r.minBuyQty ?? '未配置'} 台 · ${r.repeatMode === 'PER_GROUP' ? '每满一组发放' : r.repeatMode === 'ONCE_PER_ORDER' ? '每笔订单仅一次' : '计奖方式未配置'} · 每单 ${limitText(r.maxGroups)} 组 · 每人累计 ${limitText(r.maxGroupsPerPerson)} 组`],
        [`购买者奖励 ${i + 1}`, reward(r.buyerReward)],
        ...(r.inviterReward ? [[`直接邀请人奖励 ${i + 1}`, reward(r.inviterReward)] as [string, ReactNode]] : [])
    ] as Array<[string, ReactNode]>)}/></Dialog>;
}
function AudienceFields({ label, value, onChange, catalog, readOnly, firstPurchase, onFirstPurchase, primary = false }: {
    label: string;
    value: DraftAudience | null | undefined;
    onChange: (v: DraftAudience) => void;
    catalog: Catalog;
    readOnly: boolean;
    firstPurchase?: PolicyRef | null;
    onFirstPurchase?: (value: PolicyRef | null) => void;
    primary?: boolean;
}) {
    const audience = value || { registrationAge: { minDays: null, maxDays: null }, lastValidPurchaseAge: { minDays: null, maxDays: null }, rankIds: [], markets: [], deviceAudiencePolicy: null }, [rankMode, setRankMode] = useState('set'), [rankMin, setRankMin] = useState(''), [rankMax, setRankMax] = useState(''), [extraOpen,setExtraOpen]=useState(false);
    const patch = (p: Partial<DraftAudience>) => onChange({ ...audience, ...p });
    const range = (lo: string, hi: string) => { setRankMin(lo); setRankMax(hi); const from = catalog.ranks.findIndex(r => r.id === lo), to = catalog.ranks.findIndex(r => r.id === hi); if (from >= 0 && to >= from)
        patch({ rankIds: catalog.ranks.slice(from, to + 1).map(r => r.id) }); };
    const dayFields=(key:'registrationAge'|'lastValidPurchaseAge')=><div className="grid2"><Field label={key==='registrationAge'?'注册至少（天）':'最短购机间隔（天）'} hint={key==='lastValidPurchaseAge'?'按最近一次有效购机计；取消和退款订单不计入。':undefined}><input type="number" min={0} step={1} value={audience[key]?.minDays??''} onChange={e=>patch({[key]:{maxDays:audience[key]?.maxDays??null,minDays:e.target.value?Number(e.target.value):null}})}/></Field><Field label={key==='registrationAge'?'注册最多（天）':'最长购机间隔（天，可不设）'} hint={key==='lastValidPurchaseAge'?'可不设上限；上限不能小于最短间隔。':undefined}><input type="number" min={0} step={1} value={audience[key]?.maxDays??''} onChange={e=>patch({[key]:{minDays:audience[key]?.minDays??null,maxDays:e.target.value?Number(e.target.value):null}})}/></Field></div>;
    const sponsorText = audience.sponsor === 'ANY' ? '不限邀请关系' : audience.sponsor === 'REQUIRED' ? '须有直接邀请人' : audience.sponsor === 'ABSENT' ? '没有直接邀请人' : '未配置';
    const neverPurchasedText = audience.neverPurchased === undefined ? '未配置' : audience.neverPurchased ? '仅从未有效购机' : '不额外排除历史购机';
    const marketsText = audience.markets?.length ? audience.markets.map(id => text(catalog.markets.find(m => m.id === id)?.name) || id).join('、') : '不限市场';
    // 补充条件与政策一项一行，不拼成一句（VS-109）；没配的写「未配置」。只读和可编辑的页面摘要用同一份，名称和写法和设置对话框的字段一样（DT-14）。
    const extraRows: Array<[string, ReactNode]> = [
        ['邀请关系', sponsorText],
        ['历史购机排除', neverPurchasedText],
        ['注册时长', dayRangeText(audience.registrationAge)],
        ['适用市场', marketsText],
        ...(audience.devicePresence && audience.devicePresence !== 'ANY' ? [['设备判断政策', <ReadOnlyPolicy key="dev" refValue={audience.deviceAudiencePolicy} catalog={catalog} kind="DEVICE_AUDIENCE"/>] as [string, ReactNode]] : []),
        ...(onFirstPurchase ? [['首购认定政策', <ReadOnlyPolicy key="fp" refValue={firstPurchase} catalog={catalog} kind="FIRST_PURCHASE"/>] as [string, ReactNode]] : []),
    ];
    if (readOnly) {
        const purchaseHistoryText = audience.purchaseHistory === 'ANY' ? '全部账户' : audience.purchaseHistory === 'NEVER_PAID' ? '首次合格购机' : audience.purchaseHistory === 'HAS_VALID_PURCHASE' ? '复购账户' : '未配置';
        const devicePresenceText = audience.devicePresence === 'ANY' ? '不限持有情况' : audience.devicePresence === 'NONE' ? '当前无符合条件的设备' : audience.devicePresence === 'HAS_QUALIFYING_DEVICE' ? '持有符合条件的设备' : '未配置';
        const rankText = audience.rankIds?.length ? audience.rankIds.map(id => text(catalog.ranks.find(r => r.id === id)?.name) || id).join('、') : '不限等级';
        return <>
            <div className={primary ? '' : 'form-section'}>
                {!primary && <h3>{label}</h3>}
                <Summary rows={[
                    ['参与人群', purchaseHistoryText],
                    ['设备条件', devicePresenceText],
                    ['条件组合', '同时满足以上条件'],
                    ['账户等级', rankText],
                    ['复购 / 召回购机间隔', dayRangeText(audience.lastValidPurchaseAge)],
                ]}/>
            </div>
            {/* 只读时摘要已经一项一行写全，不再放打开同样内容的「查看」对话框（DT-12）。 */}
            <div className="h4-value-action"><Summary rows={[['补充条件与政策', <Summary rows={extraRows}/>]]}/></div>
        </>;
    }
    return <><fieldset disabled={readOnly} className={primary?'':'form-section'}>{!primary&&<legend>{label}</legend>}<div className="grid2"><Field label="参与人群 *"><select value={audience.purchaseHistory||''} onChange={e=>patch({purchaseHistory:(e.target.value||undefined) as DraftAudience['purchaseHistory']})}><option value="">未配置</option><option value="ANY">全部账户</option><option value="NEVER_PAID">首次合格购机</option><option value="HAS_VALID_PURCHASE">复购账户</option></select></Field><Field label="设备条件 *"><select value={audience.devicePresence||''} onChange={e=>patch({devicePresence:(e.target.value||undefined) as DraftAudience['devicePresence']})}><option value="">未配置</option><option value="ANY">不限持有情况</option><option value="NONE">当前无符合条件的设备</option><option value="HAS_QUALIFYING_DEVICE">持有符合条件的设备</option></select></Field><Field label="条件组合 *"><select value="ALL" onChange={()=>undefined}><option value="ALL">同时满足以上条件</option></select></Field><Field label="等级选择方式"><select value={rankMode} onChange={e=>{setRankMode(e.target.value);if(e.target.value==='all')patch({rankIds:[]});}}><option value="set" disabled={!catalog.ranks.length}>选择等级集合</option><option value="range" disabled={!catalog.ranks.length}>选择等级区间</option><option value="all">全部现有等级</option></select></Field></div>
    <fieldset className="form-section"><legend>账户等级 · 现有等级目录</legend>{rankMode==='set'&&<div className="rank-options">{catalog.ranks.map(r=><label key={r.id} title={text(r.name)}><input type="checkbox" checked={audience.rankIds?.includes(r.id)||false} onChange={e=>patch({rankIds:e.target.checked?[...(audience.rankIds||[]),r.id]:(audience.rankIds||[]).filter(v=>v!==r.id)})}/>{text(r.name)}</label>)}</div>}{rankMode==='range'&&<div className="grid2"><Field label="最低等级"><select value={rankMin} onChange={e=>range(e.target.value,rankMax)}><option value="">请选择</option>{catalog.ranks.map(r=><option key={r.id} value={r.id}>{text(r.name)}</option>)}</select></Field><Field label="最高等级"><select value={rankMax} onChange={e=>range(rankMin,e.target.value)}><option value="">请选择</option>{catalog.ranks.map(r=><option key={r.id} value={r.id}>{text(r.name)}</option>)}</select></Field></div>}<p className="help">{!catalog.ranks.length?'当前目录无可选等级，可保留不限等级。':'只能选择现有等级；不勾选表示不限等级。区间完整且最高不低于最低才应用。'}</p></fieldset><fieldset className="form-section"><legend>复购 / 召回专属条件</legend>{dayFields('lastValidPurchaseAge')}</fieldset></fieldset>
    <div className="h4-value-action"><Summary rows={[['补充条件与政策', <Summary rows={extraRows}/>]]}/><Button aria-haspopup="dialog" onClick={()=>setExtraOpen(true)}>设置补充条件与政策</Button></div>
    {extraOpen&&<Dialog title="设置补充条件与政策" sub={label} icon={SlidersHorizontal} wide onClose={()=>setExtraOpen(false)} footer={readOnly ? undefined : <Button onClick={()=>setExtraOpen(false)}>保留到草稿</Button>}><fieldset disabled={readOnly}><div className="grid2"><Field label="邀请关系 *"><select value={audience.sponsor||''} onChange={e=>patch({sponsor:(e.target.value||undefined) as DraftAudience['sponsor']})}><option value="">未配置</option><option value="ANY">不限邀请关系</option><option value="REQUIRED">须有直接邀请人</option><option value="ABSENT">没有直接邀请人</option></select></Field><Field label="历史购机排除 *"><select value={audience.neverPurchased===undefined?'':String(audience.neverPurchased)} onChange={e=>patch({neverPurchased:e.target.value?e.target.value==='true':undefined})}><option value="">未配置</option><option value="false">不额外排除历史购机</option><option value="true">仅从未有效购机</option></select></Field></div><fieldset className="form-section"><legend>注册时长</legend>{dayFields('registrationAge')}</fieldset><fieldset className="form-section"><legend>适用市场 · 不勾选表示不限</legend><div className="rank-options">{catalog.markets.map(m=><label key={m.id}><input type="checkbox" checked={audience.markets?.includes(m.id)||false} onChange={e=>patch({markets:e.target.checked?[...(audience.markets||[]),m.id]:(audience.markets||[]).filter(v=>v!==m.id)})}/>{text(m.name)}</label>)}</div></fieldset>{audience.devicePresence&&audience.devicePresence!=='ANY'&&<PolicySelect label="设备判断政策" kind="DEVICE_AUDIENCE" value={audience.deviceAudiencePolicy} onChange={v=>patch({deviceAudiencePolicy:v})} catalog={catalog}/>} {onFirstPurchase&&<PolicySelect label="首购认定政策" kind="FIRST_PURCHASE" value={firstPurchase} catalog={catalog} onChange={onFirstPurchase}/>}</fieldset></Dialog>}</>;
}
function editablePromotionDraft(draft: Draft, required: readonly OperatingLanguageCode[]): Draft {
    const mapped = promotionPublicText(draft, required, 'edit');
    return { ...draft, title: draft.title == null ? draft.title : mapped.title, terms: draft.terms == null ? draft.terms : mapped.terms };
}

export default function PromotionEditor({ activity: requestedActivity, catalog, can, onSaved, onBack, onReview, step, onStep, onDiscardNavigation, pageReadOnly }: {
    activity: Promotion;
    /** 页头已写明整页只读和所需权限（DT-12：同一个原因只说一次），编辑区只补版本锁原因。 */
    pageReadOnly?: boolean;
    catalog: Catalog;
    can: (v: string) => boolean;
    onSaved: (nextStep?: number) => Promise<Promotion | undefined>;
    onBack: () => void;
    onReview: () => void;
    step: number;
    onStep: (step: number) => void;
    onDiscardNavigation: () => void;
}) {
    const [activity, setActivity] = useState(requestedActivity);
    const [requiredLanguages, setRequiredLanguages] = useState<readonly OperatingLanguageCode[]>(OPERATING_LANGUAGE_CODES);
    const [conflict, setConflict] = useState<{ error: PromotionApiError; latest: Promotion | null } | null>(null);
    const [removeRule,setRemoveRule]=useState<DraftPurchaseRule|null>(null), [limitsOpen,setLimitsOpen]=useState(false), [combinationOpen,setCombinationOpen]=useState(false), [policiesOpen,setPoliciesOpen]=useState(false), [nextStep,setNextStep]=useState<number|null>(null);
    const version = activity.current!, [draft, setDraft] = useState<Draft>(() => structuredClone(version.draft)), [language, setLanguage] = useState<'zh' | 'en' | 'vi'>('zh'), [rule, setRule] = useState<DraftPurchaseRule | null>(null), [saving, setSaving] = useState(false), [template, setTemplate] = useState<Template | null>(null), [preview, setPreview] = useState<AudiencePreview | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<unknown>(null), [budgetOpen, setBudgetOpen] = useState(false), [publicOpen, setPublicOpen] = useState(false), [exitTarget, setExitTarget] = useState<ExitTarget | null>(null);
    const [buyerLimit, setBuyerLimit] = useState<Limit | null>(version.draft.perPersonLimit?.buyer || null), [inviterLimit, setInviterLimit] = useState<Limit | null>(version.draft.perPersonLimit?.directInviter || null);
    const [templatePickerOpen, setTemplatePickerOpen] = useState(false), [limitInputs, setLimitInputs] = useState<NumericInputs>({});
    const [bannerUpload, setBannerUpload] = useState<'uploading' | 'failed' | 'unknown'>(), bannerUploading = bannerUpload === 'uploading';
    // 上传被拒时不能保存，免得以为新图一起存了（CP-63）；结果未知时图片要去恢复原上传，别的改动照样能存，只写明不含它。
    const bannerFailedReason = bannerUpload === 'failed' ? '宣传图没有上传成功，先重新上传或放弃这张图片' : undefined;
    const bannerRestore = useRef(uploadRestoreMemory()); // 宣传图字段只在第一步挂着，它的恢复记录跟着编辑器走
    const discardRequest = useRef<object | null>(null);
    useEffect(() => () => { discardRequest.current = null; }, [exitTarget]);
    useEffect(() => { void getRequiredContentLanguages().then(setRequiredLanguages); }, []);
    const limitBinding = (key: string): NumericBinding => ({raw: limitInputs[key], onRaw: raw => setLimitInputs(current => ({...current, [key]: raw}))});
    const limitFields: Array<[string, string, Limit | null | undefined]> = [['buyer', '购买者活动参与上限', buyerLimit], ['inviter', '直接邀请人活动参与上限', inviterLimit], ['activity', '全活动参与订单上限', draft.activityLimit], ['order', '每单奖励义务上限', draft.maxRewardUnitsPerOrder]];
    const limitErrors = limitFields.flatMap(([key, label, value]) => {
        const error = promotionChoiceError(value?.mode, ['LIMITED', 'UNLIMITED']) || parsePromotionNumericInput(limitInputs[key] ?? (value?.mode === 'LIMITED' ? promotionInputText(value.value) : ''), 'limit').error;
        return error ? [label + '：' + error] : [];
    });
    const limitsFormatInvalid = limitErrors.length > 0;
    const limitsIncomplete = !!buyerLimit !== !!inviterLimit;
    const [initialDraft, setInitialDraft] = useState(version.draft);
    const dirty = !!conflict || bannerUploading || bannerUpload === 'failed' || limitsFormatInvalid || JSON.stringify(draft) !== JSON.stringify(initialDraft);
    useNavigationLeaveGuard(dirty || saving, ({ resume, cancel, intent }) => {
        if (bannerUploading || saving || exitTarget) { cancel(); return; }
        // 「设置参与角色与每单上限」开着时先关掉再问，模态不叠模态（PG-38、CP-66）：改的值已在草稿里，和点「保留到草稿」一样不丢；继续编辑后焦点由弹窗交回打开它的按钮。
        setLimitsOpen(false);
        setExitTarget({ resume, intent });
    }, { allowOverModal: () => limitsOpen && !exitTarget && !saving });
    const localPreview = promotionPublicText(draft, requiredLanguages, 'submit');
    const currLanguageRequired = requiredLanguages.includes(language);
    const englishCopy = language !== 'en' && currLanguageRequired && isEnglishCopy(
        { title: draft.title?.en ?? '', terms: draft.terms?.en ?? '' },
        { title: draft.title?.[language] ?? '', terms: draft.terms?.[language] ?? '' },
    );
    const deleted = conflict?.error.reasonCode === 'PROMOTION_RESOURCE_NOT_FOUND';
    const reviewedVersion = conflict?.latest?.current;
    const reviewCanSave = !deleted && !!reviewedVersion && reviewedVersion.version === version.version && reviewedVersion.state === 'DRAFT'
        && conflict?.latest?.draftVersion === version.version && !conflict.latest.deleted && !['ENDED', 'ARCHIVED'].includes(conflict.latest.state);
    const changes = reviewedVersion ? promotionDraftChanges(version.draft, reviewedVersion.draft, draft) : [];
    const latestState = conflict?.latest;
    const blocked = deleted || latestState?.deleted ? { reason: '这个活动已被删除', next: '你填的不会保存；点「不保存，返回活动」离开。' } : !latestState || reviewCanSave ? undefined
        : latestState.state === 'ENDED' || latestState.state === 'ARCHIVED' ? { reason: `活动${labelState(latestState.state)}`, next: '你填的不会保存；点「不保存，返回活动」看现在的情况。' }
        : !reviewedVersion || reviewedVersion.version !== version.version || latestState.draftVersion !== version.version ? { reason: '你编辑的这一版已经发布，或换成了新的改版草稿', next: '回到活动，打开现在的草稿再改。' }
        : reviewedVersion.state === 'APPROVED' ? { reason: '已批准的候选不能修改', next: '发布后可准备新版本；先点「不保存，返回活动」。' }
        : { reason: `这一版现在是「${labelState(reviewedVersion.state)}」，不能再改`, next: '撤回审核后才能再编辑；先点「不保存，返回活动」。' };
    const conflictView = conflict && <PromotionSaveConflict stage={blocked ? 'blocked' : !latestState ? 'locked' : 'reviewed'} blocked={blocked} changes={changes} opened={version.draft} latest={reviewedVersion?.draft} mine={draft} catalog={catalog}/>;
    useEffect(() => {
        if (dirty || saving || rule || budgetOpen || limitsOpen || combinationOpen || policiesOpen || template) return;
        setActivity(requestedActivity);
        setPreview(null);
        setLimitInputs({});
        const editable = editablePromotionDraft(requestedActivity.current!.draft, requiredLanguages);
        setDraft(editable);
        setInitialDraft(editable);
        setBuyerLimit(requestedActivity.current!.draft.perPersonLimit?.buyer || null);
        setInviterLimit(requestedActivity.current!.draft.perPersonLimit?.directInviter || null);
    }, [requestedActivity, requiredLanguages]);
    useEffect(() => { if (limitsOpen && limitsFormatInvalid) focusFormatError(); }, [limitsOpen, limitsFormatInvalid]);
    const leave = (target: 'detail' | 'review') => { if (bannerUploading || saving || exitTarget) return; if (dirty)
        setExitTarget(target);
    else
        target === 'detail' ? onBack() : onReview(); };
    const cancelExit = () => {
        if (exitTarget && typeof exitTarget === 'object') cancelPageDeparture(exitTarget.resume);
        setExitTarget(null);
    };
    const cancelPageExit = () => { if (exitTarget && typeof exitTarget === 'object') cancelExit(); };
    const finishExit = (target: ExitTarget | null) => {
        if (target === 'review') onReview();
        else if (target === 'detail') onBack();
        else if (target) {
            setExitTarget(null);
            target.resume();
        }
    };
    const discardAndLeave = async (target = exitTarget) => {
        if (busy || !target) return;
        if (typeof target === 'object') {
            finishExit(target);
            onDiscardNavigation();
            return;
        }
        setBusy(true);
        const request = {};
        discardRequest.current = request;
        try {
            // The existing discard exit must reopen the latest persisted draft, not the stale parent read.
            await onSaved();
            if (discardRequest.current !== request) return;
            setExitTarget(null);
            finishExit(target);
        } catch (cause) { setError(cause); }
        finally { setBusy(false); }
    };
    const canEdit = can('growth_promotion_edit');
    const activityClosed = ['ENDED', 'ARCHIVED'].includes(activity.state);
    const versionLocked = !activityClosed && version.state !== 'DRAFT';
    const stateLocked = activityClosed || versionLocked;
    const readOnly = !canEdit || stateLocked;
    const stateLockReason = activityClosed
        ? `当前活动${labelState(activity.state)}，配置只能查看`
        : versionLocked
            ? `当前候选版本（v${version.version}）为「${labelState(version.state)}」，只有草稿版本可以编辑`
            : undefined;
    const templateBlockedReason = !canEdit
        ? undefined
        : activityClosed
            ? `当前活动${labelState(activity.state)}，不能切换模板`
            : versionLocked
                ? `当前版本为「${labelState(version.state)}」，只有草稿版本可切换模板`
                : undefined;
    const requestSave = () => { if (readOnly || bannerUploading || bannerFailedReason) return; if (limitsFormatInvalid || limitsIncomplete) { setLimitsOpen(true); focusFormatError(); return; } setSaving(true); };
    const limitFormatNotice = limitsFormatInvalid && <Notice title="上限格式尚未通过" kind="bad"><p>{limitErrors.join('；')}</p><Button aria-haspopup="dialog" onClick={() => setLimitsOpen(true)}>设置参与角色与每单上限</Button></Notice>;
    const moveStep = (target: number) => {
        if (saving || bannerUploading || bannerFailedReason || target === step) return;
        if (readOnly) { onStep(target); return; }
        if (limitsFormatInvalid || limitsIncomplete) { setLimitsOpen(true); focusFormatError(); return; }
        if (!dirty) { onStep(target); return; }
        const invalid = Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('.prm fieldset input, .prm fieldset select, .prm fieldset textarea')).find(field => !field.disabled && !field.checkValidity());
        if (invalid) { invalid.reportValidity(); return; }
        setNextStep(target); requestSave();
    };
    const patch = (p: Partial<Draft>) => { setDraft(current => ({ ...current, ...p, ...(p.policies ? { policies: { firstPurchase: null, ...p.policies } } : {}) })); setPreview(null); };
    const previewAudience = async () => { setBusy(true); setError(null); try {
        setPreview(await promotionRead<AudiencePreview>(`/promotions/${activity.activityId}/audience-preview`, undefined, { method: 'POST', body: JSON.stringify({ draft }) }));
    }
    catch (e) {
        setError(e);
    }
    finally {
        setBusy(false);
    } };
    const zone = draft.displayTimezone || 'UTC', sku = (id: string | null | undefined) => (text(catalog.skus.find(s => s.productNo === id)?.name));
    const budgetRows = draft.budgets || [];
    const selectedStacking=catalog.policies.find(p=>policyKey(p)===policyKey(draft.policies?.stacking))?.content;
    const stacking=selectedStacking?.kind==='STACKING'?selectedStacking:null;
    const permitted=(value:string|undefined)=>!value?'政策未配置':value==='ALLOW'?'允许叠加':'不允许叠加';
    const stackingFields:Array<[string,string]>=[['同类促销',stacking?'同一购买台互斥':'政策未配置'],['优惠券',permitted(stacking?.voucher)],['组合折扣',permitted(stacking?.bundleDiscount)],['试用优惠','当前政策未定义'],['现有邀请奖励',permitted(stacking?.existingReferral)],['新人礼',permitted(stacking?.existingH8)]];
    const selectedPolicies=[draft.policies?.settlement,draft.policies?.stacking,draft.policies?.refund,draft.policies?.quote,draft.policies?.authorization];
    const approvedCount=selectedPolicies.filter(ref=>catalog.policies.some(p=>policyKey(p)===policyKey(ref)&&p.state==='APPROVED')).length;
    const policySummary='所需政策已批准 '+approvedCount+' / 5'+(approvedCount<5?' · 缺项不可提交审核':'');

    return <><PromotionSteps step={step ?? 0} onStep={moveStep} disabled={saving || bannerUploading || !!bannerFailedReason}/><EditorSummary draft={draft} preview={preview} catalog={catalog} previewBlocked={bannerFailedReason} onPreview={() => moveStep(1)}/>
    {!canEdit && !pageReadOnly && <Notice title="当前为只读">你只能查看；修改需要「{permName('growth_promotion_edit')}」权限。{stateLockReason ? `${stateLockReason}。` : ''}</Notice>}
    {!canEdit && pageReadOnly && stateLockReason && <Notice title="当前不能编辑">{stateLockReason}。</Notice>}
    {canEdit && stateLocked && <Notice title={activityClosed ? `当前活动${labelState(activity.state)}，不能编辑` : `当前版本（v${version.version}）不能编辑`} kind="warn">{activityClosed ? '活动已结束或归档，配置只能查看。' : version.state === 'PENDING_APPROVAL' ? '当前候选版本正在等待审核，只有草稿版本可以编辑；如需修改，请先撤回审核。' : version.state === 'APPROVED' ? '当前候选版本已批准，不能直接修改；发布后可准备新版本。' : `当前候选版本为「${labelState(version.state)}」，只有草稿版本可以编辑。`}</Notice>}
    {step === 0 && <><Card title="活动信息" body>{readOnly ? <>
        <Summary rows={[
            ['活动名称', draft.name || '未配置'],
            ['活动类别', draft.category === 'REFERRAL' ? '邀请推广' : '促销'],
            ['活动模板', TEMPLATE_LABELS[draft.template] || draft.template],
            ['显示时区', draft.displayTimezone ? zoneLabel(draft.displayTimezone) : '未配置'],
            ['投放位置', draft.placement === 'home.purchase-promotion' ? '首页购机推广' : '不投放首页'],
            ['开始时间', draft.startsAt ? formatTime(draft.startsAt, zone) : '未配置'],
            ['结束时间', draft.endsAt ? formatTime(draft.endsAt, zone) : '未配置'],
        ]}/>
        {templateBlockedReason && <div className="h4-template-blocked"><Button disabledReason={templateBlockedReason}>选择活动模板</Button><span className="h4-inline-reason">{templateBlockedReason}</span></div>}
    </> : <fieldset><div className="grid2"><Field label="活动名称 *" wide hint="仅用于后台识别，不改变活动身份。"><input maxLength={200} value={draft.name || ''} onChange={e => patch({ name: e.target.value || null })}/></Field><Field label="活动类别 *"><select value={draft.category} onChange={e => patch({ category: e.target.value as Draft['category'] })}><option value="PROMOTION">促销</option><option value="REFERRAL">邀请推广</option></select></Field><div className="h4-field-action"><Field label="活动模板 *"><select value={draft.template} onChange={e => setTemplate(e.target.value as Template)}>{Object.entries(TEMPLATE_LABELS).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field><Button aria-haspopup="dialog" onClick={() => setTemplatePickerOpen(true)}>选择活动模板</Button></div><Field label="显示时区 *"><select value={draft.displayTimezone || ''} onChange={e => patch({ displayTimezone: e.target.value || null })}><option value="">请选择时区</option><option value="Asia/Tokyo">日本时间 · UTC+9</option><option value="UTC">协调世界时 · UTC</option><option value="Asia/Ho_Chi_Minh">越南时间 · UTC+7</option>{draft.displayTimezone && !['Asia/Tokyo', 'UTC', 'Asia/Ho_Chi_Minh'].includes(draft.displayTimezone) && <option>{draft.displayTimezone}</option>}</select></Field><Field label="投放位置"><select value={draft.placement || ''} onChange={e => patch({ placement: e.target.value ? 'home.purchase-promotion' : null })}><option value="">不投放首页</option><option value="home.purchase-promotion">首页购机推广</option></select></Field>{(['startsAt', 'endsAt'] as const).map((key, i) => <H4DateTimeField key={key} label={`${i ? '结束' : '开始'}时间 *`} hint={draft[key] ? undefined : '先选择时区，再填写日期'} disabled={!draft.displayTimezone} timeZone={zone} value={dateInput(draft[key], zone)} onChange={value => { try {
        patch({ [key]: utcInput(value, zone) });
        setError(null);
    }
    catch (f) {
        setError(f);
    } }}/>)}</div></fieldset>}</Card><Card title="公开说明" body action={<Button onClick={() => setPublicOpen(true)}>公开说明预览</Button>}><PromotionBanner target={{ kind: "banner", objectId: activity.activityId, version: version.version, revision: version.revision, position: "bannerAssetId" }} assetId={draft.bannerAssetId} readOnly={readOnly} onChange={bannerAssetId => { patch({ bannerAssetId }); setBannerUpload(undefined); }} upload={bannerUpload} onUpload={setBannerUpload} memory={bannerRestore}/><div className="tabs">{(['zh', 'en', 'vi'] as const).map((l, i) => <button key={l} className={language === l ? 'active' : ''} onClick={() => setLanguage(l)}>{['中文', '英语', '越南语'][i]}</button>)}</div>{readOnly ? <Summary rows={[
        ['展示标题', draft.title?.[language] || '未填写'],
        ['活动规则', <span key="terms" className="h4-pre-text">{draft.terms?.[language] || '未填写'}</span>],
        ['客户端范围', draft.minimumClientCapabilities ? '仅向支持促销报价、购买数量及奖励清单的客户端开放' : '不限客户端版本'],
    ]}/> : <fieldset><div className="grid2"><Field label={currLanguageRequired ? "展示标题 *" : "展示标题"} wide><input value={draft.title?.[language] || ''} onChange={e => patch({ title: { ...draft.title, [language]: e.target.value } })}/></Field><Field label={currLanguageRequired ? "活动规则 *" : "活动规则"} wide hint={englishCopy ? englishCopyHint(language) : undefined}><textarea value={draft.terms?.[language] || ''} onChange={e => patch({ terms: { ...draft.terms, [language]: e.target.value } })}/></Field></div><p className="help">英文和运营区域语言必填。首页推广固定进入商城并筛选适用商品。</p><label className="evidence-choice"><input type="checkbox" checked={!!draft.minimumClientCapabilities} onChange={e => patch({ minimumClientCapabilities: e.target.checked ? ['PROMOTION_QUOTE_V1', 'ORDER_ITEM_QUANTITIES_V1', 'PROMOTION_REWARDS_V1'] : null })}/>仅向支持促销报价、购买数量及奖励清单的客户端开放</label></fieldset>}</Card></>}
    {step === 1 && <><Card title="参与资格" body><AudienceFields primary label="购买者条件" readOnly={readOnly} value={draft.buyerAudience} onChange={v => patch({ buyerAudience: v })} catalog={catalog} firstPurchase={draft.policies?.firstPurchase} onFirstPurchase={v=>patch({policies:{...draft.policies,firstPurchase:v}})}/>{draft.template === 'DIRECT_REFERRAL' && <AudienceFields label="直接邀请人条件" readOnly={readOnly} value={draft.inviterAudience} onChange={v => patch({ inviterAudience: v })} catalog={catalog}/>}</Card><Card title="人群预览" body action={can('growth_promotion_simulate') ? <Button kind="primary" disabled={busy} onClick={previewAudience}>{busy ? '正在预览…' : '重新预览'}</Button> : undefined}>{preview ? <><Table headers={['样本分组', '数量', '依据']} right={[1]} rows={[['符合条件', countCell(preview.matched), '当前条件命中'], ['不符合条件', countCell(preview.rejected), '已确认事实未满足'], ['事实未知', countCell(preview.unknown), '当前资料尚未确认']]}/>{preview.reasonCounts.map((r, i) => <p className="help" key={i}>{text(r.message)} · {r.count ?? '—'}</p>)}<p className="help">统计时刻：{formatTime(preview.asOf)}。条件变更后须重新预览；此结果不占资格或预算。</p>{can('user_c1_read') && preview.samples.length > 0 && <details><summary>查看授权样本</summary>{preview.samples.map(s => <p key={s.accountId}>{s.accountId} · {s.reasons.map(r => text(r.message)).join('；')}</p>)}</details>}</> : <Notice title="预览尚未生成">填写参与条件后可预览；修改条件会清除旧结果。</Notice>}</Card></>}
    {step === 2 && <><Card title="购买条件与权益" action={(canEdit || draft.template === 'MULTI_PRODUCT') ? <div className="actions">{canEdit && <Button kind="primary" disabledReason={stateLockReason} onClick={() => setRule(newPurchaseRule())}>添加购买设备</Button>}{draft.template === 'MULTI_PRODUCT' && <Button onClick={() => setCombinationOpen(true)}>{readOnly ? '查看组合' : '编辑组合'}</Button>}</div> : undefined}><Table headers={['购买设备', '计算方式', '受益人', '每组奖励', '规则组数上限', '操作']} rows={(draft.rules || []).map(r => [<><b>{sku(r.productNo)}</b><small>购买 {r.minBuyQty ?? '未配置'} 台为一组</small></>, r.repeatMode === 'PER_GROUP' ? '每组发放' : r.repeatMode === 'ONCE_PER_ORDER' ? '每单一次' : '未配置', r.inviterReward ? '购买者与直接邀请人' : '购买者', <>{rewardText(r.buyerReward)}{r.inviterReward && <small>{rewardText(r.inviterReward)}</small>}</>, <>每单 {limitText(r.maxGroups)} 组<small>每人累计 {limitText(r.maxGroupsPerPerson)} 组</small></>, <div className="actions">{readOnly ? <Button kind="link" onClick={() => setRule(r)}>查看</Button> : <><Button kind="link" onClick={() => setRule(r)}>编辑</Button><Button kind="link" onClick={()=>setRemoveRule(r)}>移除</Button></>}</div>])}/>{!draft.rules?.length && <div className="blank"><h2>还没有购买规则</h2><p>从可用商品目录选择购买设备，再为每名受益人配置一种固定奖励。</p></div>}<div className="card-body"><Notice title="按每个设备单独计奖">每个设备与受益人的奖励分别计奖。</Notice>{draft.template === 'MULTI_PRODUCT' && <Summary rows={[['组合购买匹配', draft.combinationMatch === 'ALL' ? '同时满足全部购买项' : draft.combinationMatch === 'ANY' ? '满足任一购买项' : '未配置']]}/>}</div></Card><Card title="权益与资产政策" body><Summary rows={(draft.rules || []).flatMap(r => [r.buyerReward, r.inviterReward].filter((v): v is DraftRewardSpec => !!v).map(v => [`${sku(r.productNo)} · ${v.beneficiaryRole === 'BUYER' ? '购买者' : '直接邀请人'}`, <>{rewardText(v)}<small> · {v.type === 'DISCOUNT_USDT' ? '直接抵扣订单应付，沿用活动批准政策' : policyKey(v.type === 'DEVICE' ? v.deviceRightsProfile : v.assetPolicy) || '政策尚未选择'}</small></>] as [
        string,
        React.ReactNode
    ]))}/></Card></>}
    {step === 3 && <><Card title="参与和规则上限" action={<Button aria-haspopup="dialog" onClick={()=>setLimitsOpen(true)}>{readOnly ? '查看参与角色与每单上限' : '设置参与角色与每单上限'}</Button>} body><div className="grid2 h4-limit-facts"><Summary rows={[['购买者活动参与上限', limitText(buyerLimit)], ['直接邀请人活动参与上限', limitText(inviterLimit)]]}/><Summary rows={[['全活动参与订单上限', limitText(draft.activityLimit)], ['每单奖励义务上限', limitText(draft.maxRewardUnitsPerOrder)]]}/></div></Card>{limitsIncomplete && !readOnly && <Notice title="参与上限尚未成组" kind="warn">两个受益角色须分别明确上限或无限制；点「设置参与角色与每单上限」补齐后才能保存。</Notice>}<Card title="预算与赠品额度" action={canEdit ? <Button disabledReason={stateLockReason} onClick={() => setBudgetOpen(true)}>编辑预算</Button> : undefined}><Table headers={['权益 / 赠品', '总额度', '已承诺额度', '待付款订单预留', '可用']} right={[1, 2, 3, 4]} rows={budgetRows.map(b => { const current = activity.impact.budgets.find(v => v.asset === b.asset && (b.asset !== 'DEVICE' || v.productNo === b.productNo)); return [b.asset === 'DEVICE' ? sku(b.productNo) : promotionAssetText(b.asset), b.total == null ? '未配置' : <Amount value={b.total}/>, <>{current?.committed == null ? weakDash : <Amount value={current.committed}/>}{b.asset === 'DISCOUNT_USDT' && <small>已用立减</small>}</>, current?.reserved == null ? weakDash : <Amount value={current.reserved}/>, current?.available == null ? weakDash : <Amount value={current.available}/>]; })}/><div className="card-body"><small>资产奖励、订单立减与每种赠品分别核算。发放失败的原奖励继续占用，实际追回前不恢复额度。</small></div></Card><Card title="叠加与额度不足处理" action={<Button aria-haspopup="dialog" onClick={()=>setPoliciesOpen(true)}>{readOnly ? '查看批准政策' : '设置批准政策'}</Button>} body><div className="h4-stack"><div className="grid2"><Summary rows={stackingFields.slice(0, 4)}/><Summary rows={[...stackingFields.slice(4), ['互斥组与优先级', stacking ? '同一购买台互斥 · 规则优先级 '+(draft.rules||[]).map(r=>r.priority??'未配置').join(' / ') : '政策未配置']]}/></div>{readOnly ? <Summary rows={[['额度不足后', shortagePolicyLabel(draft.shortagePolicy)]]}/> : <div className="grid2"><Field label="额度不足后 *" hint="不能静默换奖；已成立承诺继续履行。"><select value={draft.shortagePolicy||''} onChange={e=>patch({shortagePolicy:(e.target.value||null) as Draft['shortagePolicy']})}><option value="">请选择处理方式</option><option value="RULE_STOP">停止该规则新增预留</option><option value="ACTIVITY_PAUSE">暂停整个活动</option></select></Field></div>}<p className="help">{policySummary}</p></div></Card></>}
    {combinationOpen && <CombinationEditor draft={draft} catalog={catalog} readOnly={readOnly} onChange={patch} onClose={() => setCombinationOpen(false)}/>}
    {limitsOpen&&<Dialog title={readOnly ? '参与角色与每单上限' : '设置参与角色与每单上限'} icon={SlidersHorizontal} wide onClose={()=>setLimitsOpen(false)} footer={readOnly ? <Button onClick={()=>setLimitsOpen(false)}>关闭</Button> : <Button onClick={()=>setLimitsOpen(false)}>保留到草稿</Button>}>{readOnly ? <><Summary rows={[['购买者活动参与上限', limitText(buyerLimit)], ['直接邀请人活动参与上限', limitText(inviterLimit)], ['全活动参与订单上限', limitText(draft.activityLimit)], ['每单奖励义务上限', limitText(draft.maxRewardUnitsPerOrder)]]}/><p className="help">按账户与受益角色独立累计，改版不重置。</p></> : <fieldset><div className="grid2"><LimitField label="购买者活动参与上限" numeric={limitBinding('buyer')} value={buyerLimit} onChange={v => { setBuyerLimit(v); patch({ perPersonLimit: v && inviterLimit ? { buyer: v, directInviter: inviterLimit } : null }); }}/><LimitField label="直接邀请人活动参与上限" numeric={limitBinding('inviter')} value={inviterLimit} onChange={v => { setInviterLimit(v); patch({ perPersonLimit: v && buyerLimit ? { directInviter: v, buyer: buyerLimit } : null }); }}/><LimitField label="全活动参与订单上限" numeric={limitBinding('activity')} value={draft.activityLimit} onChange={v => patch({ activityLimit: v })}/><LimitField label="每单奖励义务上限" numeric={limitBinding('order')} value={draft.maxRewardUnitsPerOrder} onChange={v => patch({ maxRewardUnitsPerOrder: v })}/></div><p className="help">按账户与受益角色独立累计，改版不重置。</p></fieldset>}</Dialog>}
    {policiesOpen&&<Dialog title={readOnly ? '批准政策' : '设置批准政策'} icon={SlidersHorizontal} wide onClose={()=>setPoliciesOpen(false)} footer={readOnly ? <Button onClick={()=>setPoliciesOpen(false)}>关闭</Button> : <Button onClick={()=>setPoliciesOpen(false)}>保留到草稿</Button>}>{readOnly ? <Summary rows={[['结算与成熟政策', <ReadOnlyPolicy key="settlement" refValue={draft.policies?.settlement} catalog={catalog} kind="SETTLEMENT"/>], ['优惠叠加政策', <ReadOnlyPolicy key="stacking" refValue={draft.policies?.stacking} catalog={catalog} kind="STACKING"/>], ['售后追回政策', <ReadOnlyPolicy key="refund" refValue={draft.policies?.refund} catalog={catalog} kind="REFUND"/>], ['报价与付款期限政策', <ReadOnlyPolicy key="quote" refValue={draft.policies?.quote} catalog={catalog} kind="QUOTE"/>], ['审核发布授权政策', <ReadOnlyPolicy key="authorization" refValue={draft.policies?.authorization} catalog={catalog} kind="AUTHORIZATION"/>], ['额度不足后', shortagePolicyLabel(draft.shortagePolicy)]]}/> : <fieldset><div className="grid2"><PolicySelect label="结算与成熟政策 *" kind="SETTLEMENT" value={draft.policies?.settlement} catalog={catalog} onChange={v => patch({ policies: { ...draft.policies, settlement: v } })}/><PolicySelect label="优惠叠加政策 *" kind="STACKING" value={draft.policies?.stacking} catalog={catalog} onChange={v => patch({ policies: { ...draft.policies, stacking: v } })}/><PolicySelect label="售后追回政策 *" kind="REFUND" value={draft.policies?.refund} catalog={catalog} onChange={v => patch({ policies: { ...draft.policies, refund: v } })}/><PolicySelect label="报价与付款期限政策 *" kind="QUOTE" value={draft.policies?.quote} catalog={catalog} onChange={v => patch({ policies: { ...draft.policies, quote: v } })}/><PolicySelect label="审核发布授权政策 *" kind="AUTHORIZATION" value={draft.policies?.authorization} catalog={catalog} onChange={v => patch({ policies: { ...draft.policies, authorization: v } })}/><Field label="额度不足后 *"><select value={draft.shortagePolicy || ''} onChange={e => patch({ shortagePolicy: (e.target.value || null) as Draft['shortagePolicy'] })}><option value="">请选择处理方式</option><option value="RULE_STOP">停止该规则新增预留</option><option value="ACTIVITY_PAUSE">暂停整个活动</option></select></Field></div></fieldset>}</Dialog>}
    {limitFormatNotice}{!!error && <ReadError target="当前草稿输入或人群预览" retryLabel="继续修改" error={error} retry={() => setError(null)}/>}<div className="footerbar">{conflict ? <span className="h4-conflict-hint"><StatusTag tone="warn">没有保存</StatusTag>{blocked ? '这份草稿已经不能保存，点「返回活动」查看。' : '别人改过这个活动，点「保存草稿」核对差别。'}{!blocked && bannerUpload === 'unknown' && '宣传图的上传结果还没确认，现在保存不含它。'}</span> : !canEdit ? <small>当前账号只有查看权限，不能保存改动。</small> : stateLocked ? <small>{stateLockReason}</small> : bannerUpload === 'unknown' ? <small>宣传图的上传结果还没确认，现在保存不含它。</small> : <small>草稿尚未提交的输入会保留；保存成功后显示已保存版本。</small>}<div className="actions"><Button disabled={bannerUploading} onClick={() => leave('detail')}>返回活动</Button>{step > 0 && <Button disabled={bannerUploading} onClick={() => moveStep(step - 1)}>上一步</Button>}{canEdit && <Button disabled={bannerUploading || limitsIncomplete || limitsFormatInvalid} disabledReason={stateLockReason ?? bannerFailedReason} onClick={requestSave}>保存草稿</Button>}{step < 3 ? <Button kind="primary" disabled={bannerUploading} disabledReason={bannerFailedReason} onClick={() => moveStep(step + 1)}>下一步</Button> : <Button kind="primary" disabled={bannerUploading} onClick={() => leave('review')}>试算与审核</Button>}</div></div>
    {removeRule&&<Dialog title="移除草稿购买规则" icon={Trash2} onClose={()=>setRemoveRule(null)} footer={<><Button onClick={()=>setRemoveRule(null)}>取消</Button><Button kind="danger" onClick={()=>{patch({rules:(draft.rules||[]).filter(r=>r.ruleId!==removeRule.ruleId)});setRemoveRule(null);}}>确认移除</Button></>}><Summary rows={[['购买设备',sku(removeRule.productNo)],['受益人',removeRule.inviterReward?'购买者与直接邀请人':'购买者'],['影响','仅从当前草稿移除；已发布规则与历史奖励不改变。']]}/></Dialog>}
    {rule && <RuleEditor initial={rule} catalog={catalog} dual={draft.template === 'DIRECT_REFERRAL'} readOnly={readOnly} onClose={() => setRule(null)} onSave={r => { const list = draft.rules || [], exists = list.some(v => v.ruleId === r.ruleId); patch({ rules: exists ? list.map(v => v.ruleId === r.ruleId ? r : v) : [...list, r] }); setRule(null); }}/>}
    {saving && !limitsFormatInvalid && <ConfirmCommand conflictReview={conflict ? { reloadNeeded: !reviewCanSave, view: conflictView, final: !!blocked, error: reviewCanSave ? null : conflict.error } : undefined} confirmLabel={conflict ? '按我填的保存' : '保存草稿'} extraAction={commandBusy => conflict && <Button kind={blocked ? 'primary' : ''} disabled={busy || commandBusy} onClick={() => { setSaving(false); setNextStep(null); cancelExit(); void discardAndLeave('detail'); }}>不保存，返回活动</Button>} onVersionConflict={error => setConflict({ error, latest: null })} onReload={async () => {
        const latest = await promotionRead<Promotion>(`/promotions/${encodeURIComponent(activity.activityId)}`);
        setConflict(current => current ? { ...current, latest } : current);
        if (!latest.current || latest.current.version !== version.version || latest.current.state !== 'DRAFT') throw new Error('PROMOTION_VERSION_NOT_CURRENT');
        return null;
    }} writeAllowed={!readOnly && !bannerUploading && !bannerFailedReason && !limitsIncomplete && (!conflict?.latest || reviewCanSave)} title="保存活动草稿" intent={{ operation: 'saveDraft', targetId: activity.activityId, path: `/promotions/${activity.activityId}/draft`, method: 'PUT' }} body={{ expectedVersion: reviewCanSave ? reviewedVersion!.version : version.version, expectedRevision: reviewCanSave ? reviewedVersion!.revision : version.revision, draft: promotionDraftForRequest(draft) }} onClose={() => { cancelPageExit(); setSaving(false); setNextStep(null); }} onSaveInterrupted={cancelPageExit} onSuccess={async (_result, isCurrent) => { const saved = await onSaved(isCurrent() ? nextStep??undefined : undefined); if (!isCurrent()) return; if (saved?.current) { setConflict(null); setActivity(saved); const editable = editablePromotionDraft(saved.current.draft, requiredLanguages); setDraft(editable); setInitialDraft(editable); setBuyerLimit(saved.current.draft.perPersonLimit?.buyer || null); setInviterLimit(saved.current.draft.perPersonLimit?.directInviter || null); setLimitInputs({}); setPreview(null); } setNextStep(null); setSaving(false); finishExit(exitTarget); }}><Summary rows={[['活动', draft.name || '未命名草稿'], ['候选版本', `v${version.version}`], ['影响', '仅保存候选配置，已发布规则不变']]}/></ConfirmCommand>}
    {templatePickerOpen && <Dialog title="选择活动模板" icon={LayoutTemplate} onClose={() => setTemplatePickerOpen(false)} footer={<Button onClick={() => setTemplatePickerOpen(false)}>取消</Button>}><p>模板只创建配置结构，业务金额、资格、预算与政策均由运营明确填写。</p><div className="actions" style={{marginTop: 18}}>{Object.entries(TEMPLATE_LABELS).map(([value, label]) => <Button key={value} disabled={readOnly} onClick={() => { setTemplatePickerOpen(false); if (value !== draft.template) setTemplate(value as Template); }}>{label}</Button>)}</div></Dialog>}
    {template && <Dialog title="切换活动模板" onClose={() => setTemplate(null)} footer={<><Button onClick={() => setTemplate(null)}>取消</Button><Button kind="primary" onClick={() => { setDraft(changeTemplate(draft, template)); setBuyerLimit(null); setInviterLimit(null); setLimitInputs({}); setPreview(null); setTemplate(null); }}>确认清空并切换</Button></>}><Notice title="不兼容配置将清空" kind="warn">人群、购买规则、奖励、限额、预算与政策需重新选择。名称、时间和公开说明保留。</Notice></Dialog>}
    {/* 离开确认用共用框（OP-29、CP-69）；保存沿原来的「保存草稿」确认，保存成功后再继续。 */}
    <LeaveDialog guard={{ asking: !!exitTarget && !saving, stay: cancelExit, discard: () => void discardAndLeave(), startSave: () => () => {} }}
        intent={typeof exitTarget === 'object' && exitTarget ? exitTarget.intent : undefined}
        description={`${typeof exitTarget === 'object' && exitTarget?.intent === 'refresh' ? '刷新' : '离开'}后这次的修改不会保留。${conflict ? '别人改过这个活动，再编辑时打开的是别人保存的内容。' : exitTarget === 'review' ? '试算和审核用的是已保存的版本。' : ''}`}
        saveName="保存草稿后继续" saveBlocked={!canEdit ? '当前账号只有查看权限' : stateLockReason ?? bannerFailedReason ?? (bannerUploading ? '横幅图片还在上传' : limitsIncomplete ? '购买者和直接邀请人的参与上限要一起填' : limitsFormatInvalid ? limitErrors.join('；') : undefined)}
        onSave={() => requestSave()}/>
    {publicOpen && <Dialog title="公开说明预览" icon={Eye} onClose={() => setPublicOpen(false)}><h2>{localPreview.title[language] || '尚未填写标题'}</h2><p style={{ whiteSpace: 'pre-wrap', marginTop: 16 }}>{localPreview.terms[language] || '尚未填写规则'}</p></Dialog>}
    {budgetOpen && <BudgetEditor draft={draft} catalog={catalog} activity={activity} onClose={() => setBudgetOpen(false)} onSave={budgets => { patch({ budgets }); setBudgetOpen(false); }}/>}
  </>;
}
function BudgetEditor({ draft, catalog, activity, onClose, onSave }: {
    draft: Draft;
    catalog: Catalog;
    activity: Promotion;
    onClose: () => void;
    onSave: (v: Draft['budgets']) => void;
}) {
    const gifts = [...new Set((draft.rules || []).flatMap(r => [r.buyerReward, r.inviterReward]).filter((v): v is Extract<DraftRewardSpec, {
            type: 'DEVICE';
        }> => v?.type === 'DEVICE').map(r => r.giftProductNo).filter((v): v is string => !!v))];
    const [budgets, setBudgets] = useState<NonNullable<Draft['budgets']>>(() => [...(['USDT', 'UVT', 'DISCOUNT_USDT'] as const).map(asset => draft.budgets?.find(v => v.asset === asset) || { asset, total: null }), ...gifts.map(productNo => draft.budgets?.find(v => v.asset === 'DEVICE' && v.productNo === productNo) || { asset: 'DEVICE' as const, productNo, total: null })]);
    const [inputs, setInputs] = useState<NumericInputs>({});
    const formatInvalid = invalidNumbers(budgets.map((b, i) => [String(i), b.asset === 'DEVICE' ? 'device-budget' : 'amount', b.total]), inputs);
    return <Dialog title="编辑预算" icon={SlidersHorizontal} wide onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" onClick={() => { if (formatInvalid) { focusFormatError(); return; } onSave(budgets.filter(b => b.total !== null && b.total !== undefined)); }}>保留到草稿</Button></>}><Notice title="立减、资产与赠品分别填写">空值不设置该资产额度；有对应奖励时必须填写。保存草稿不会释放既有义务；发布时额度须覆盖实际占用。</Notice><div className="grid2">{budgets.map((b, i) => {
        const occupied = activity.impact.budgets.find(v => v.asset === b.asset && (b.asset !== 'DEVICE' || v.productNo === b.productNo)), kind = b.asset === 'DEVICE' ? 'device-budget' : 'amount';
        const comparison = promotionBudgetComparison(inputs[i] ?? promotionInputText(b.total), kind, occupied);
        const hint = comparison.minimum === null ? '当前占用尚未确认；草稿可保留，发布前须确认当前占用。' : comparison.status === 'below' ? <span className="input-error" role="status">低于当前已用和有效预留合计 {comparison.minimum} {b.asset === 'DEVICE' ? '台' : promotionAssetText(b.asset)}；可保留草稿，发布时需重新核验。</span> : `当前已用和有效预留合计 ${comparison.minimum} ${b.asset === 'DEVICE' ? '台' : promotionAssetText(b.asset)}；发布前须再次核对占用。`;
        return <NumericField key={i} label={`${b.asset === 'DEVICE' ? (text(catalog.skus.find(s => s.productNo === b.productNo)?.name)) : promotionAssetText(b.asset)} 总额度`} kind={kind} value={b.total} hint={hint} binding={{raw: inputs[i], onRaw: raw => setInputs(current => ({...current, [i]: raw}))}} onChange={value => setBudgets(current => current.map((v, j) => i !== j ? v : v.asset === 'DEVICE' ? {...v, total: value as number | null} : {...v, total: value as string | null}))}/>;
    })}</div></Dialog>;
}

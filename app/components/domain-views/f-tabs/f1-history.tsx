"use client";

/**
 * F1 的两份历史：晋升记录、奖励发放记录。各自筛选、各自往前翻（游标），点一行看全部字段。
 * 查询、翻页、重发、冲正都调旧页面现成的 ctx 函数，筛选条件和请求参数不变。
 */
import { useState } from "react";
import { ArrowRight, Cpu, History, ReceiptText, RotateCcw, Undo2, UserCog } from "lucide-react";
import {
  AdminIdentityInline, adminIdentityFullText, BlockState, Button, Cell, Change, Drawer, Fact, Facts, FilterBar, FilterField, Fold, Input, KeyValues, Panel, Select, StatusTag, Table, TableLoading,
  TableMessage, Td, Th, Tr, ListTime,
} from "@/app/components/rd";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import type { F1PromotionRecord, F1RewardPayout, F1VRankRow } from "@/lib/admin/f1-client";
import { F1_VOUCHER_REISSUE, F1_VOUCHER_REISSUE_UNAVAILABLE, F1_VOUCHER_REVERSE_KEEP } from "@/lib/admin/config-help/f1-voucher";
import type { FViewCtx } from "./types";
import { teamUserId } from "@/lib/admin/f-overview-contract";
import { userCode } from "./f5-shared";
import { Cat } from "./f-cat";
import { SUPER_APPROVER, PAYOUT_STATUS, PAYOUT_TYPES, payoutReward, rewardKind, type F1Confirm } from "./f1-shared";

const dash = (value: string) => value || "—";
const EMPTY_PROMOTION = { userId: "", v: "", cohort: "", from: "", to: "" };
const EMPTY_PAYOUT = { type: "", v: "", status: "", userId: "" };
const hasFilter = (values: Record<string, string>) => Object.values(values).some((value) => value.trim() !== "");
/** 自动评估记下的触发原因是后端代码（VRankPromotionContext.TriggerType），翻成业务话；人工调整写的是运营理由，原样显示。新代码要补进这里。 */
const TRIGGER_REASON: Record<string, string> = {
  SYSTEM_EVALUATION: "系统定时评估",
  ORDER_PAID: "订单付款后评估",
  MANUAL_OPERATION: "人工触发评估",
  OTHER: "其他事件触发评估",
};
const reasonText = (value: string) => TRIGGER_REASON[value.trim()] ?? dash(value);
const snapshotText = (snapshot: unknown) => {
  if (snapshot == null || snapshot === "") return "";
  if (typeof snapshot === "string") return snapshot;
  try { return JSON.stringify(snapshot, null, 2); } catch { return ""; }
};

export function F1PromotionHistory({ ctx, rows, canPromote, onOverride }: { ctx: FViewCtx; rows: F1VRankRow[]; canPromote: boolean; onOverride: () => void }) {
  const [filters, setFilters] = useState(EMPTY_PROMOTION);
  const [applied, setApplied] = useState(EMPTY_PROMOTION);
  const [openId, setOpenId] = useState<string | null>(null);
  const set = (key: keyof typeof filters, value: string) => setFilters((current) => ({ ...current, [key]: value }));
  const records = ctx.promotionRecords;
  const current = records.find((record) => record.id === openId) ?? null;
  const at = current ? records.indexOf(current) : -1;
  const moreCount = [filters.cohort, filters.from || filters.to].filter(Boolean).length;
  return (
    <>
    <Panel title="晋升记录" icon={History} tone="role-3" flush
      sub={`${hasFilter(applied) ? "当前筛选" : "共"} ${ctx.promotionTotal.toLocaleString("en-US")} 条`}
      explain="自动评估和人工调整都会留一条；按记录先后倒序，每次读 100 条。自动评估每次最多升一级、最高到 V7，V8 由运营审核后人工升级；人工调整可以一次跨几级。"
      actions={canPromote ? <Button size="sm" icon={<UserCog size={14} aria-hidden />}
        disabledReason={ctx.f1Loading || ctx.f1Error ? "请先成功刷新会员等级。" : undefined} onClick={onOverride}>人工调整等级</Button> : undefined}>
      <div className="f-panel-filter">
        <FilterBar onSubmit={() => { setApplied(filters); void ctx.queryPromotions({ ...filters, userId: teamUserId(filters.userId) ?? filters.userId.trim() }); }} querying={ctx.f1PromotionLoading}
          canClear={hasFilter(filters) || hasFilter(applied)} onClear={() => { setFilters(EMPTY_PROMOTION); setApplied(EMPTY_PROMOTION); void ctx.queryPromotions(EMPTY_PROMOTION); }}
          more={<>
            <FilterField label="用户批次"><Input aria-label="晋升批次" value={filters.cohort} onChange={(event) => set("cohort", event.target.value)} placeholder="设备批次，包含即可" /></FilterField>
            <FilterField label="日期" wide><span className="rd-filter-range">
              <Input aria-label="晋升开始日期" type="date" value={filters.from} onChange={(event) => set("from", event.target.value)} />
              <span aria-hidden>–</span>
              <Input aria-label="晋升结束日期" type="date" value={filters.to} onChange={(event) => set("to", event.target.value)} />
            </span></FilterField>
          </>} moreCount={moreCount}>
          <FilterField grow><Input aria-label="晋升用户编码或系统编号" value={filters.userId} onChange={(event) => set("userId", event.target.value)} placeholder="用户编码或系统编号" /></FilterField>
          <FilterField><Select aria-label="晋升涉及等级" value={filters.v} onChange={(value) => set("v", value)}
            options={[{ value: "", label: "全部等级" }, ...rows.map((row) => ({ value: row.v, label: row.v }))]} /></FilterField>
        </FilterBar>
      </div>
      <Table label="晋升记录" className="f1-table">
        <colgroup><col className="f1-col-user" /><col className="f1-col-change" /><col className="f1-col-way" /><col className="f1-col-reason" /><col className="f1-col-time" /></colgroup>
        <thead><tr><Th>用户</Th><Th>等级变化</Th><Th>方式</Th><Th>触发原因</Th><Th>时间（{businessZone().label}）</Th></tr></thead>
        <tbody>
          {ctx.f1PromotionError ? <TableMessage columns={5} role="alert" title="晋升记录加载失败">晋升记录读取失败 · {ctx.f1PromotionError}</TableMessage>
            : records.length === 0 ? ctx.f1PromotionLoading ? <TableLoading columns={5} /> : hasFilter(applied) ? <TableMessage columns={5}>没有符合条件的晋升记录 <Button size="sm" onClick={() => { setFilters(EMPTY_PROMOTION); setApplied(EMPTY_PROMOTION); void ctx.queryPromotions(EMPTY_PROMOTION); }}>清除筛选</Button></TableMessage>
              : <TableMessage columns={5}>还没有晋升记录；自动评估和人工调整等级后会各记一条</TableMessage>
              : records.map((record) => (
                <Tr key={record.id} selected={record.id === openId} onOpen={() => setOpenId(record.id)}>
                  <Td><Cell main={operatorNicknameText(record.nickname || "—")} sub={<span data-mono="">{userCode(record.userId)}</span>} title={record.nickname || undefined} /></Td>
                  <Td><span className="f1-change"><Cat kind="level" value={dash(record.fromCode)} /><ArrowRight size={13} aria-label="到" /><Cat kind="level" value={dash(record.toCode)} /></span></Td>
                  <Td><Cell main={record.isManual ? <StatusTag tone="progress" icon={UserCog}>人工</StatusTag> : <StatusTag tone="neutral" icon={Cpu}>自动</StatusTag>}
                    full={record.isManual && Boolean(record.operatorIdentity && !record.operatorIdentity.alias)}
                    title={record.isManual && record.operatorIdentity ? adminIdentityFullText(record.operatorIdentity, dash(record.operator)) : undefined}
                    sub={record.isManual
                      ? record.operatorIdentity
                        ? <AdminIdentityInline identity={record.operatorIdentity} fallback={dash(record.operator)} clip wrap={false} showTitle={false} />
                        : dash(record.operator)
                      : record.cohort ? `批次 ${record.cohort}` : undefined} /></Td>
                  <Td grow><Cell main={reasonText(record.reason)} title={TRIGGER_REASON[record.reason.trim()] ? undefined : record.reason || undefined} /></Td>
                  <Td><Cell main={<ListTime value={record.createdAt} />} num /></Td>
                </Tr>
              ))}
        </tbody>
      </Table>
      {ctx.promotionNextCursor && <div className="f1-more">
        <Button size="sm" loading={ctx.f1PromotionLoading} onClick={() => void ctx.queryPromotions({ ...applied, userId: teamUserId(applied.userId) ?? applied.userId.trim(), cursor: ctx.promotionNextCursor }, true)}>加载更早记录</Button>
      </div>}
      <Drawer open={!!current} onClose={() => setOpenId(null)} title="晋升记录" sub={current ? userCode(current.userId) : undefined}
        nav={{ onPrev: () => setOpenId(records[at - 1]?.id ?? null), onNext: () => setOpenId(records[at + 1]?.id ?? null), hasPrev: at > 0, hasNext: at >= 0 && at < records.length - 1 }}>
        {current && <PromotionDetail record={current} />}
      </Drawer>
    </Panel>
    </>
  );
}

function PromotionDetail({ record }: { record: F1PromotionRecord }) {
  const snapshot = snapshotText(record.snapshot);
  return <>
    <KeyValues rows={[
      { key: "user", label: "用户", value: <>{operatorNicknameText(record.nickname || "—")} · <span data-mono="">{userCode(record.userId)}</span></> },
      { key: "change", label: "等级变化", value: `${dash(record.fromCode)} → ${dash(record.toCode)}` },
      { key: "way", label: "方式", value: record.isManual ? "人工调整" : "自动评估" },
      { key: "operator", label: "操作者", value: <AdminIdentityInline identity={record.operatorIdentity} fallback={dash(record.operator)} /> },
      { key: "cohort", label: "用户批次", value: dash(record.cohort), explain: "这位用户最近使用的设备批次，不一定是这次晋升当时的批次。" },
      { key: "reason", label: "触发原因", value: reasonText(record.reason), explain: TRIGGER_REASON[record.reason.trim()] ? `系统记录的原因代码 ${record.reason.trim()}` : undefined },
      { key: "event", label: "触发事件", value: dash(record.triggerEventId), mono: !!record.triggerEventId },
      { key: "audit", label: "审计编号", value: dash(record.auditNo), mono: !!record.auditNo },
      { key: "at", label: `时间（${businessZone().label}）`, value: formatBusinessTimeCompact(record.createdAt, "—") },
    ]} />
    <Fold inset title="当时的达标情况" summary={snapshot ? "评估时记下的原始数据" : "没有记录"}>
      {snapshot ? <pre className="f1-json">{snapshot}</pre> : <p className="f1-empty">这条记录没有达标快照。</p>}
    </Fold>
  </>;
}

export function f1PayoutConfirmation(ctx: FViewCtx, record: F1RewardPayout, action: "reissue" | "reverse"): F1Confirm {
    const kind = rewardKind(record.rewardType);
    const reward = payoutReward(record);
    const rewardText = reward.unit ? `${reward.main} ${reward.unit}` : reward.main;
    const from = PAYOUT_STATUS[record.status]?.label ?? "未知";
    const voucherReverse = action === "reverse" && kind === "voucher";
    const impact = action === "reissue"
      ? kind === "fund" ? `批准后按原发放单重新记一笔 ${rewardText} 应付：付给邀请人的立即可用，付给本人的先进冷却期。批准时检查兑付覆盖率。`
        : kind === "sku" ? "批准后恢复原商品的履约和权益，并核对库存；库存不够或状态变了会被拒。"
          : kind === "voucher" ? F1_VOUCHER_REISSUE
            : "只更新这笔发放记录的状态，不会补发或收回自定义奖品。"
      : kind === "fund" ? record.commissionEventId
        ? `批准后收回这笔 ${rewardText}：已到账的从用户余额扣回并记账，余额不够会失败；还在冷却期的取消这笔待入账，不扣余额。`
        : "这笔没有关联的奖励记录，批准后只把状态改成已冲正，不动账。"
        : kind === "sku" ? "批准后取消对应的履约、收回权益，按履约状态退回库存。"
          : "只更新这笔发放记录的状态，不会补发或收回自定义奖品。";
    const voucherNote = kind === "voucher" && action === "reissue" ? F1_VOUCHER_REISSUE_UNAVAILABLE : "";
    const check = "核对发放单、用户和奖励；理由写清依据或工单号。";
    return {
      proposalSlot: `f-payout-action:${record.payoutId}`,
      action: `${action === "reissue" ? "重新发放" : "冲正"}奖励`,
      title: action === "reissue" ? "重发奖励" : "冲正奖励",
      briefKind: "funds",
      amplify: action === "reissue",
      confirmTone: action === "reverse" ? "danger" : "primary",
      confirmLabel: "提交审批",
      coverageLead: kind === "fund" ? "重发会让平台再付一次这笔钱" : kind === "sku" ? "重发会恢复商品履约，按会让平台多付钱的操作检查"
        : kind === "voucher" ? "重发可能给用户新发一张券，按会让平台多付钱的操作检查" : "按会让平台多付钱的操作检查；这笔实际不会补发",
      coverageCheck: "提交时先检查兑付覆盖率；资金奖励在批准执行时再检查一次。",
      effect: <StatusTag tone="progress" filled explain={`${SUPER_APPROVER}在「操作记录与审批」批准后才执行；批准前这笔记录不变。`}>批准后生效</StatusTag>,
      facts: <Facts>
        {kind === "fund" ? <Fact k="奖励" lead tone="role-2" unit={reward.unit}>{reward.main}</Fact> : <Fact k="奖励">{rewardText}</Fact>}
        <Fact k="发放单">{record.payoutId}</Fact>
        <Fact k="用户">{userCode(record.userId)} · {dash(record.rankCode)}</Fact>
        {action === "reissue" && kind === "fund" && <Fact k="收款人">{record.sponsorUserId ? `邀请人 ${record.sponsorUserId}（原单）` : "用户本人（原单没有邀请人）"}</Fact>}
        <Fact k="状态"><Change from={from} to={action === "reissue" ? "已重发" : "已冲正"} /></Fact>
      </Facts>,
      statedBrief: (values) => ({
        impact: `${!voucherReverse ? impact
          : values.usedVoucherClawback === "true" ? "最近一轮的券没用过会作废。用过的按实际抵扣额从 USDT 可用余额扣回并记账。"
            : values.usedVoucherClawback === "false" ? F1_VOUCHER_REVERSE_KEEP
              : "只处理最近一轮发的券。没用过的作废；用过的按下面的选择处理。"}不改奖励模板，也不改用户等级。`,
        check,
      }),
      businessForm: voucherReverse ? {
        kind: "multi-field",
        requireAnyChange: false,
        // 两个选项各自的后果写在选项下面；选了扣回再补扣款的细则，选了不扣回上面的影响已经说完。
        feedback: (values) => ({
          invalid: false,
          message: values.usedVoucherClawback === "true" ? "比例券也按实际抵扣额扣回。余额不足时，USDT 可用余额会扣成负数，记为用户欠款。没有抵扣记录的旧券只改发放记录。"
            : values.usedVoucherClawback === "false" ? ""
              : "扣回按实际抵扣额扣 USDT 并记账。不扣回只改发放记录。",
        }),
        fields: [{
          key: "usedVoucherClawback",
          label: "如果这张券已经用过",
          inputKind: "select",
          segments: true,
          options: ["true", "false"],
          optionLabels: { true: "扣回", false: "不扣回" },
          required: true,
          mustChoose: true,
        }],
      } : undefined,
      detail: `${action === "reissue" ? `只有已冲正的奖励可以重新发放${kind === "fund" ? "，平台会再付一次这笔钱" : ""}。` : "只有已发放、已重发或待发放的奖励可以冲正。"}${voucherNote}提交后需批准才生效。`,
      submit: async (reason, values) => {
        const choice = values?.usedVoucherClawback;
        await ctx.proposePayoutAction(record, action, reason,
          voucherReverse && (choice === "true" || choice === "false") ? choice === "true" : undefined);
      },
    };
}

export function F1PayoutHistory({ ctx, rows, canReissue, canReverse, openConfirm }: {
  ctx: FViewCtx; rows: F1VRankRow[]; canReissue: boolean; canReverse: boolean; openConfirm: (confirm: F1Confirm) => void;
}) {
  const [filters, setFilters] = useState(EMPTY_PAYOUT);
  const [applied, setApplied] = useState(EMPTY_PAYOUT);
  const [openId, setOpenId] = useState<string | null>(null);
  const readPayouts = (criteria: typeof applied, cursor?: string) => void ctx.queryPayouts({
    ...criteria, userId: teamUserId(criteria.userId) ?? criteria.userId.trim(), cursor,
  }, Boolean(cursor));
  // An append failure retains its cursor. A first-page failure clears it.
  const retryPayoutRead = () => readPayouts(applied, ctx.payoutNextCursor || undefined);
  const clearPayouts = () => { setFilters(EMPTY_PAYOUT); setApplied(EMPTY_PAYOUT); void ctx.queryPayouts(EMPTY_PAYOUT); };
  const set = (key: keyof typeof filters, value: string) => setFilters((current) => ({ ...current, [key]: value }));
  const records = ctx.payoutRecords;
  const current = records.find((record) => record.payoutId === openId) ?? null;
  const at = current ? records.indexOf(current) : -1;
  const canAct = canReissue || canReverse;
  const cols = canAct ? 5 : 4;
  const allowed = (record: F1RewardPayout) => ({
    reissue: canReissue && record.status === "REVERSED",
    reverse: canReverse && ["GRANTED", "REISSUED", "PENDING_GRANT"].includes(record.status),
  });

  const openAction = (record: F1RewardPayout, action: "reissue" | "reverse") => openConfirm(f1PayoutConfirmation(ctx, record, action));

  const actions = (record: F1RewardPayout, size: "sm" | "md" = "sm") => {
    const can = allowed(record);
    if (!can.reissue && !can.reverse) return null;
    return <span className="f1-row-actions">
      {can.reissue && <Button size={size} icon={<RotateCcw size={14} aria-hidden />} aria-label={`重发 ${record.payoutId}`} onClick={() => openAction(record, "reissue")}>重发</Button>}
      {can.reverse && <Button size={size} variant="danger-outline" icon={<Undo2 size={14} aria-hidden />} aria-label={`冲正 ${record.payoutId}`} onClick={() => openAction(record, "reverse")}>冲正</Button>}
    </span>;
  };

  return (
    <>
    <Panel title="奖励发放记录" icon={ReceiptText} tone="role-2" flush
      sub={`${hasFilter(applied) ? "当前筛选" : "共"} ${ctx.f1PayoutError && !ctx.payoutNextCursor ? "—" : ctx.payoutTotal.toLocaleString("en-US")} 条`}
      explain="每次有人升级、按模板发出的每一项奖励各一条。已冲正的可以重发，已发放、已重发、待发放的可以冲正，都要提交审批；发放失败的这页没有重试入口。">
      <div className="f-panel-filter">
        <FilterBar onSubmit={() => { setApplied(filters); readPayouts(filters); }} querying={ctx.f1PayoutLoading}
          canClear={hasFilter(filters) || hasFilter(applied)} onClear={clearPayouts}
          more={<FilterField label="奖励类型"><Select aria-label="奖励类型" value={filters.type} onChange={(value) => set("type", value)}
            options={[{ value: "", label: "全部奖励" }, ...PAYOUT_TYPES.map((item) => ({ value: item.value, label: item.label }))]} /></FilterField>}
          moreCount={filters.type ? 1 : 0}>
          <FilterField grow><Input aria-label="发放用户编码或系统编号" value={filters.userId} onChange={(event) => set("userId", event.target.value)} placeholder="用户编码或系统编号" /></FilterField>
          <FilterField><Select aria-label="发放等级" value={filters.v} onChange={(value) => set("v", value)}
            options={[{ value: "", label: "全部等级" }, ...rows.map((row) => ({ value: row.v, label: row.v }))]} /></FilterField>
          <FilterField><Select aria-label="发放状态" value={filters.status} onChange={(value) => set("status", value)}
            options={[{ value: "", label: "全部状态" }, ...Object.entries(PAYOUT_STATUS).map(([value, item]) => ({ value, label: item.label }))]} /></FilterField>
        </FilterBar>
      </div>
      <Table label="奖励发放记录" className="f1-table">
        <colgroup><col className="f1-col-payout" /><col className="f1-col-reward" /><col className="f1-col-status" /><col className="f1-col-time" />{canAct && <col className="f1-col-act" />}</colgroup>
        <thead><tr><Th>发放单</Th><Th>等级 · 奖励</Th><Th>状态</Th><Th>时间（{businessZone().label}）</Th>{canAct && <Th align="right" sticky="end">操作</Th>}</tr></thead>
        <tbody>
          {ctx.f1PayoutError && records.length === 0 ? <TableMessage columns={cols} role="alert"><BlockState retryKey="f1-payouts" state="error" title="发放记录加载失败" detail={ctx.f1PayoutError} onRetry={retryPayoutRead} retrying={ctx.f1PayoutLoading} /></TableMessage>
            : records.length === 0 ? ctx.f1PayoutLoading ? <TableLoading columns={cols} /> : hasFilter(applied) ? <TableMessage columns={cols}>没有符合条件的发放记录 <Button size="sm" onClick={clearPayouts}>清除筛选</Button></TableMessage>
              : <TableMessage columns={cols}>还没有发放记录；配了晋级奖励、有人升级后，每一项奖励各记一条</TableMessage>
              : records.map((record) => {
                const reward = payoutReward(record);
                const status = PAYOUT_STATUS[record.status];
                return (
                  <Tr key={record.payoutId} selected={record.payoutId === openId} onOpen={() => setOpenId(record.payoutId)}>
                    <Td><Cell main={<span data-mono>{record.payoutId}</span>} sub={<span data-mono="">{userCode(record.userId)}</span>} /></Td>
                    <Td><Cell main={<span title={reward.raw}>{reward.unit ? <Cat kind="flow" value={reward.main} /> : reward.main}{reward.unit && <small className="f1-unit"> {reward.unit}</small>}</span>} sub={<><Cat kind="level" value={dash(record.rankCode)} />{kindLabel(record.rewardType) && ` · ${kindLabel(record.rewardType)}`}</>} /></Td>
                    <Td>{status ? <StatusTag tone={status.tone} icon={status.icon}>{status.label}</StatusTag> : <StatusTag tone="warn">未知</StatusTag>}</Td>
                    <Td><Cell main={<ListTime value={record.reversedAt || record.grantedAt} />} sub={record.reversedAt ? "冲正" : record.grantedAt ? "发放" : undefined} num /></Td>
                    {canAct && <Td align="right" sticky="end" data-fit="">{actions(record) ?? <span className="f1-weak">—</span>}</Td>}
                  </Tr>
                );
              })}
        </tbody>
      </Table>
      {records.length > 0 && (ctx.payoutNextCursor || ctx.f1PayoutError) && <div className="f1-more">
        {ctx.f1PayoutError && <span className="f1-more-error" role="alert">下一批读取失败 · {ctx.f1PayoutError}</span>}
        <Button size="sm" loading={ctx.f1PayoutLoading} onClick={retryPayoutRead}>{ctx.f1PayoutError ? "重试" : "加载更早记录"}</Button>
      </div>}
      <Drawer open={!!current} onClose={() => setOpenId(null)} title="奖励发放" sub={current?.payoutId}
        nav={{ onPrev: () => setOpenId(records[at - 1]?.payoutId ?? null), onNext: () => setOpenId(records[at + 1]?.payoutId ?? null), hasPrev: at > 0, hasNext: at >= 0 && at < records.length - 1 }}
        footer={current && actions(current, "md") ? <div className="rd-toolbar" data-end="">{actions(current, "md")}</div> : undefined}>
        {current && <PayoutDetail record={current} />}
      </Drawer>
    </Panel>
    </>
  );
}

/** 第二行的奖励类型：资金看单位、券和商品看第一行的前缀就知道，不再写（05 TX-40 第二行不重复第一行）；自定义奖品和没认出的类型才写。 */
function kindLabel(rewardType: string) {
  const type = rewardType.toUpperCase();
  if (type === "USDT" || type === "UVT" || type === "VOUCHER" || type === "SKU") return null;
  return PAYOUT_TYPES.find((item) => item.value === type)?.label ?? dash(rewardType);
}

function PayoutDetail({ record }: { record: F1RewardPayout }) {
  const reward = payoutReward(record);
  const status = PAYOUT_STATUS[record.status];
  return <KeyValues rows={[
    { key: "reward", label: "奖励", value: <span title={reward.raw}>{reward.main}{reward.unit && ` ${reward.unit}`}</span> },
    { key: "status", label: "状态", value: status ? <StatusTag tone={status.tone} icon={status.icon}>{status.label}</StatusTag> : "未知",
      explain: record.status === "FAILED" ? "发放失败的这页没有重试入口。" : undefined },
    { key: "user", label: "用户", value: userCode(record.userId), mono: true },
    { key: "rank", label: "等级", value: dash(record.rankCode) },
    { key: "sponsor", label: "邀请人", value: dash(record.sponsorUserId), explain: "晋级 UVT 发给本人；以前的记录可能发给了邀请人。" },
    { key: "bill", label: "账单", value: dash(record.billId), mono: !!record.billId },
    { key: "event", label: "奖励记录", value: dash(record.commissionEventId), mono: !!record.commissionEventId, explain: "资金奖励对应的奖励记录；券、商品、自定义奖品没有。" },
    { key: "trigger", label: "触发事件", value: dash(record.triggerEventId), mono: !!record.triggerEventId },
    { key: "operator", label: "操作者", value: <AdminIdentityInline identity={record.operatorIdentity} fallback={dash(record.operator)} /> },
    { key: "reason", label: "原因", value: dash(record.reason) },
    { key: "granted", label: `发放时间（${businessZone().label}）`, value: formatBusinessTimeCompact(record.grantedAt, "—") },
    { key: "reversed", label: `冲正时间（${businessZone().label}）`, value: formatBusinessTimeCompact(record.reversedAt, "—") },
  ]} />;
}

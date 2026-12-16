"use client";

/**
 * 全球网络：8 个中心的占比、延迟和吞吐。一张八行的对照表，每行带占比条，合计是不是 100% 写在表尾。
 * 和主配置同一个版本：单独保存只是把这一块的草稿合进已保存的全量值提交，不带别的块的草稿。
 */
import { useEffect, useImperativeHandle, useState, type Ref, type RefObject } from "react";
import { Globe2, RefreshCw } from "lucide-react";
import { BlockState, Button, Change, Explain, Fact, Field, ListTime, Notice, NumberInput, Panel, RatioBar, StatusTag, Table, Td, Th, Tr, type DiffRow } from "@/app/components/rd";
import { parseGlobeDisplay, type GlobeDisplayConfig } from "@/lib/admin/globe-display-config";
import { prepareH9PublicStats, updateH9PublicStats, type H9PublicStatsOverview } from "@/lib/admin/h9-client";
import { pendingH9Command, type H9Command } from "@/lib/admin/h9-command";
import { formatAdminApiError } from "@/lib/admin/error-messages";
import { h9DraftNumber } from "@/lib/admin/h9-validation";
import { departureAfterSave, type PageDeparture } from "@/lib/nav/leave-navigation";
import type { HCtx } from "./types";
import type { H9ModuleEditor } from "./h9-parts";
import { businessZone } from "@/lib/admin/business-time";
import { ConfirmFacts, confirmDiscardChanges, ModuleToolbar, count, type AppDisplayRead } from "./h9-parts";

type ScalarKey = "intervalMs" | "throughputMin" | "throughputMax" | "latencyJitterMs";
type Draft = Record<ScalarKey, string> & { centers: { id: string; sharePct: string; latencyMs: string }[] };
const FIELDS: { key: ScalarKey; label: string; unit: string; scale?: number; hint: string; what: string }[] = [
  { key: "intervalMs", label: "数据变化间隔", unit: "秒", scale: 1000, hint: "1–86,400 秒，最多三位小数", what: "App 全球网络页的模拟数字每隔这么久变一次。" },
  { key: "throughputMin", label: "每任务小时处理量下限", unit: "个", hint: "0–10,000，最多六位小数", what: "每小时任务量 = 该中心分到的全球作业数 × 下限到上限之间的一个波动值。" },
  { key: "throughputMax", label: "每任务小时处理量上限", unit: "个", hint: "0–10,000，最多六位小数，不小于下限", what: "每小时任务量 = 该中心分到的全球作业数 × 下限到上限之间的一个波动值。" },
  { key: "latencyJitterMs", label: "延迟浮动上限", unit: "毫秒", hint: "0–60,000 的整数", what: "App 上的延迟 = 基础延迟 + 0 到这个数之间的波动，只往上浮。" },
];
const CENTER_NAMES: Record<string, string> = { sg: "新加坡", jp: "东京", vn: "胡志明市", uk: "伦敦", fr: "巴黎", de: "法兰克福", "us-ny": "纽约", "us-sj": "圣何塞" };
/** 各中心在线节点读不到的原因（GrowthPublicStatsService.appDisplay 的 unavailable，ae9783f7）。 */
const CENTER_REASON: Record<string, string> = {
  APP_GLOBE_DISPLAY_UNAVAILABLE: "8 个中心的占比都是 0，App 分不出各中心的数",
  HOME_DISPLAY_SNAPSHOT_UNAVAILABLE: "首页在线设备这一刻没有数，分不出各中心",
  HOME_DISPLAY_SANDBOX_UNAVAILABLE: "测试环境不生成首页在线设备，分不出各中心",
};
const hasShares = (config: GlobeDisplayConfig) => config.centers.every(center => center.sharePct !== undefined);
/** 后端还没下发分布比例时,按现有节点数换算一份参考比例,只读展示。 */
function shareText(config: GlobeDisplayConfig, center: GlobeDisplayConfig["centers"][number]): string {
  if (center.sharePct !== undefined) return String(center.sharePct);
  const total = config.centers.reduce((sum, row) => sum + (row.nodes ?? 0), 0);
  return total > 0 ? ((center.nodes ?? 0) / total * 100).toFixed(2) : "";
}
function draftsFrom(config: GlobeDisplayConfig): Draft {
  return { ...Object.fromEntries(FIELDS.map(field => [field.key, String(config[field.key] / (field.scale ?? 1))])),
    centers: config.centers.map(center => ({ id: center.id, sharePct: shareText(config, center), latencyMs: String(center.latencyMs) })) } as Draft;
}

export type H9GlobeEditor = H9ModuleEditor & { reset: (config: GlobeDisplayConfig | undefined) => void };

export function H9GlobeDisplay({ ctx, data, appDisplay, onRetryAppDisplay, refreshing, blocked, ready, onPending, onSaved, onRefresh, onIssue, onDirty, leaveEditor, requestRefresh }: {
  ctx: HCtx; data: H9PublicStatsOverview; refreshing: boolean; onSaved: (next: H9PublicStatsOverview) => void;
  onDirty: (dirty: boolean) => void; leaveEditor: Ref<H9GlobeEditor>;
  requestRefresh: (dirty: boolean, run: (discardDraft?: boolean) => void) => void;
  /** App 此刻显示的数：各中心在线节点由服务端按 App 同一算法分好，这里只照写。 */
  appDisplay: AppDisplayRead;
  /** 只重读 App 显示的数，不重读主配置。 */
  onRetryAppDisplay: () => void;
  blocked: boolean; ready: RefObject<boolean>; onPending: () => void;
  onRefresh: (options?: { fresh?: boolean; resetGlobe?: boolean }) => Promise<H9PublicStatsOverview | undefined>;
  /** 保存没得到明确结果时交给页面，写进页面上方的提醒。 */
  onIssue: (cause: unknown, change: string) => void;
}) {
  const saved = data.values.globeDisplay;
  const savedKey = JSON.stringify(saved);
  const [baseline, setBaseline] = useState(saved);
  const [draft, setDraft] = useState<Draft | null>(saved ? draftsFrom(saved) : null);
  const [saving, setSaving] = useState(false);
  const dirty = !!baseline && !!draft && JSON.stringify(draft) !== JSON.stringify(draftsFrom(baseline));
  const conflict = dirty && JSON.stringify(baseline) !== savedKey;
  useEffect(() => { if (!dirty) { setBaseline(saved); setDraft(saved ? draftsFrom(saved) : null); } }, [savedKey, dirty]);
  const accept = (config: GlobeDisplayConfig | undefined) => { setBaseline(config); setDraft(config ? draftsFrom(config) : null); };
  const canWrite = ctx.can("growth_h9_write");
  const locked = !canWrite || saving || refreshing || blocked;
  const sharesSupported = !!saved && hasShares(saved);
  // 不再编辑的字段(节点数、节点浮动、任务占比)按当前已保存值原样回传;后端未支持前不提交分布比例。
  const next = draft && saved ? parseGlobeDisplay({
    ...saved,
    ...Object.fromEntries(FIELDS.map(field => [field.key, field.scale
      ? /^\d+(?:\.\d{1,3})?$/.test(draft[field.key].trim()) ? Math.round(h9DraftNumber(draft[field.key]) * field.scale) : NaN
      : h9DraftNumber(draft[field.key])])),
    centers: draft.centers.map(center => ({ ...saved.centers.find(row => row.id === center.id)!, latencyMs: h9DraftNumber(center.latencyMs),
      ...(sharesSupported ? { sharePct: h9DraftNumber(center.sharePct) } : {}) })),
  }) : undefined;
  const shareTotal = draft ? draft.centers.reduce((sum, center) => sum + Math.round(h9DraftNumber(center.sharePct) * 100), 0) / 100 : Number.NaN;
  const shareError = sharesSupported && shareTotal !== 100
    ? `8 个中心的分布比例合计要等于 100%，现在是 ${Number.isFinite(shareTotal) ? shareTotal.toFixed(2) : "—"}%` : "";

  const diffRows = (target: GlobeDisplayConfig): DiffRow[] => {
    const before = saved!;
    const rows: DiffRow[] = FIELDS.map(field => ({ key: field.key, label: field.label,
      before: `${count(before[field.key] / (field.scale ?? 1))} ${field.unit}`, after: `${count(target[field.key] / (field.scale ?? 1))} ${field.unit}` }));
    for (const center of target.centers) {
      const old = before.centers.find(row => row.id === center.id)!;
      if (sharesSupported) rows.push({ key: `${center.id}-share`, label: `${CENTER_NAMES[center.id]} · 占比`, before: `${old.sharePct}%`, after: `${center.sharePct}%` });
      rows.push({ key: `${center.id}-latency`, label: `${CENTER_NAMES[center.id]} · 基础延迟`, before: `${count(old.latencyMs)} 毫秒`, after: `${count(center.latencyMs)} 毫秒` });
    }
    return rows;
  };

  const save = (afterSaved?: PageDeparture) => {
    const departure = departureAfterSave(afterSaved);
    if (locked || conflict || !next || !dirty) { departure.cancel(); return; }
    const { registeredUsersAnchorAt: _anchor, ...current } = data.values;
    const rows = diffRows(next);
    const changed = rows.filter(row => row.before !== row.after);
    const change = changed.slice(0, 2).map(row => `${row.label} ${row.before} → ${row.after}`).join("；") + (changed.length > 2 ? `；等 ${changed.length} 项` : "");
    let command: H9Command | undefined;
    ctx.openActionConfirm({ briefKind: "config",
      getPendingReason: () => command && pendingH9Command("main")?.commandKey === command.commandKey ? command.original?.reason : undefined,
      action: "保存全球网络展示", reasonMin: 8, reasonMax: 200,
      title: "保存全球网络",
      effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      confirmLabel: "确认保存",
      statedBrief: { impact: "保存后 App 全球网络页按新的占比、延迟和吞吐模拟展示；首页数字、注册人数和设备排名不变。", check: "核对改动和 8 个中心的占比合计，理由写清调整依据。" },
      reasonPlaceholder: "例如：运营活动安排、工单号",
      facts: <ConfirmFacts rows={rows} rest="没改的项" facts={<>
        <Fact k="改的是">全球网络{sharesSupported ? "（占比、" : "（"}每小时任务量与延迟）</Fact>
        <Fact k="主配置版本"><Change from={`v${data.version}`} to={`v${data.version + 1}`} /></Fact>
        <Fact k="操作记录">记一条高风险操作记录（不走审批）</Fact>
      </>} />,
      detail: "只用于模拟展示，不改变真实设备、任务、收益或资金。别的块没保存的草稿不会带上。",
      onDismiss: departure.cancel,
      run: async reason => {
        const recovering = !!command && pendingH9Command("main")?.commandKey === command.commandKey;
        if (!recovering && !ready.current) { departure.cancel(); throw new Error("H9_CURRENT_READ_REQUIRED"); }
        try {
          command ??= prepareH9PublicStats({ ...current, globeDisplay: next }, data, reason, {
            module: "globe", title: "保存全球网络", action: "保存全球网络展示",
            objectLabel: `全球网络${sharesSupported ? "（占比、" : "（"}每小时任务量与延迟）`,
            impact: "保存后 App 全球网络页按新的占比、延迟和吞吐模拟展示；首页数字、注册人数和设备排名不变。", change,
            rows: rows.map(row => ({ key: String(row.key), label: String(row.label), before: String(row.before), after: String(row.after) })),
          });
          ready.current = false;
          setSaving(true);
          const result = await updateH9PublicStats(command, recovering);
          if (recovering) {
            ctx.openActionConfirm(null);
            await onRefresh({ fresh: true, resetGlobe: true });
          } else {
            onSaved(result);
            if (result.values.globeDisplay) accept(result.values.globeDisplay);
          }
          ctx.toast("全球网络展示已保存", "success");
          departure.complete();
        } catch (cause) {
          departure.cancel();
          if (!command) throw cause;
          onIssue(cause, change);
          if (!pendingH9Command("main")) {
            command = undefined;
            if (recovering) { ctx.openActionConfirm(null); await onRefresh(); }
          }
          throw cause;
        } finally { setSaving(false); onPending(); }
      },
    });
  };

  const saveBlock = blocked ? formatAdminApiError(pendingH9Command("main") ? "H9_ORIGINAL_UNRESOLVED" : "H9_CURRENT_READ_REQUIRED", "H9_SAVE_FAILED") : refreshing ? "正在加载最新数据，读完再保存" : saving ? "正在保存" : conflict ? "这块已被别人改过，先刷新这一块" : !dirty ? "没有改动" : shareError ? "8 个中心的占比合计要等于 100%" : !next ? "有填错的项，按提示改" : undefined;
  useEffect(() => { onDirty(canWrite && dirty); }, [canWrite, dirty, onDirty]);
  useImperativeHandle(leaveEditor, () => ({
    save,
    saveBlocked: saveBlock,
    discard: () => { if (saved) accept(saved); },
    reset: accept,
  }));
  const refreshBlock = () => requestRefresh(dirty, discardDraft => void onRefresh({ resetGlobe: discardDraft }));
  const note = refreshing ? "正在加载…" : !canWrite ? "只能查看" : !dirty ? "没有改动" : shareError || !next ? "有要改的地方" : "有改动，还没保存";
  const jitter = draft ? h9DraftNumber(draft.latencyJitterMs) : Number.NaN;
  const shareGap = Number((100 - shareTotal).toFixed(2));
  // 各中心在线节点是 App 显示用的推算（APP_DISPLAY_SIMULATION），合计等于首页在线设备；读不到写「—」并说原因，不当 0。
  const app = appDisplay.state === "ready" ? appDisplay.data : null;
  const centerNodes = app?.centerNodes ?? null;
  const nodesOf = (id: string) => centerNodes?.find(row => row.id === id)?.onlineNodes ?? null;
  const nodesTotal = centerNodes && app?.homeDisplay ? app.homeDisplay.onlineDevices : null;
  const nodesReason = app?.unavailable.find(item => item.field === "centerNodes[].onlineNodes")?.reason;
  const nodesNote = appDisplay.state === "loading" ? "正在加载 App 显示的在线节点…"
    : appDisplay.state === "error" ? undefined
      : app!.centerNodesSource === undefined ? "各中心的在线节点现在没有"
        : nodesTotal == null ? `App 显示的在线节点读不到：${CENTER_REASON[nodesReason ?? ""] ?? "原因不明"}`
          : <>App 显示的在线节点 · 取样 <ListTime value={app!.capturedAt} />（{businessZone().label}）{app!.sourceEnvironment === "SANDBOX" ? " · 测试环境" : ""}</>;

  return <section aria-label="全球网络展示">
    <Panel title="全球网络 · 8 个中心" icon={Globe2} tone="role-2" sub={`主配置 v${data.version}`}
      explain={<>
        <p>App「全球网络」页的模拟展示。在线节点总数就是首页数字增长里的在线设备，进行中任务总数就是赚取页任务中心显示的全球作业数（从全球作业基座起算的展示数，不含真实作业），两项都按下面的占比分到 8 个中心。</p>
        <p>占比只决定这两个总数怎么分到 8 个中心，各中心加起来正好等于总数；每小时任务量和延迟按下面的参数模拟。这些都不是实测遥测。</p>
      </>}>
      {conflict && <Notice tone="warn" title="这块已被别人改过" action={<Button size="sm" disabled={saving || refreshing} onClick={refreshBlock}>刷新这一块</Button>}>
        你填的内容还在。刷新会读最新值并放弃这一块没保存的改动，再按最新值重新改。
      </Notice>}
      {!draft ? <Notice tone="warn" title="全球网络还没有配置">这一块暂时读不到，刷新后再看；仍没有就联系值班人员。</Notice> : <>
        {!sharesSupported && <Notice tone="warn" title="占比暂时只读">旧格式的配置没有占比，下表的比例按各中心节点数换算，只供参考，不能改；其他参数照常保存。</Notice>}
        <div className="h9-globe-fields">{FIELDS.map(field => <Field key={field.key} label={field.label} hint={field.hint} explain={field.what}>
          {(control) => <NumberInput {...control} aria-label={`全球网络${field.label}`} unit={field.unit} min={0} inputMode="decimal" value={draft[field.key]} disabled={locked}
            onChange={event => setDraft({ ...draft, [field.key]: event.target.value })} />}
        </Field>)}</div>
        <Table label="8 个中心的占比和延迟" className="h9-centers">
          <thead><tr><Th>中心</Th><Th>占比</Th><Th align="right">App 显示的在线节点<Explain label="App 显示的在线节点" content="按已保存的占比把首页在线设备分到 8 个中心，是 App 显示用的推算，不是节点台账。改了占比，保存后才变。" /></Th><Th>基础延迟</Th><Th align="right">App 上的延迟</Th></tr></thead>
          <tbody>
            {draft.centers.map((center, index) => {
              const share = h9DraftNumber(center.sharePct);
              const base = h9DraftNumber(center.latencyMs);
              return <Tr key={center.id}>
                <Td>{CENTER_NAMES[center.id]}</Td>
                <Td><span className="h9-share">
                  {Number.isFinite(share) && share >= 0 && share <= 100 && <RatioBar compact quiet label="占比" value={share} total={100} valueText={`占 ${share}%`} tone="role-2" />}
                  <NumberInput aria-label={`${CENTER_NAMES[center.id]}${"分布比例"}`} unit="%" min={0} max={100} inputMode="decimal" value={center.sharePct}
                    disabled={locked || !sharesSupported}
                    onChange={event => setDraft({ ...draft, centers: draft.centers.map((row, i) => i === index ? { ...row, sharePct: event.target.value } : row) })} />
                </span></Td>
                <Td align="right">{nodesOf(center.id) == null ? "—" : `${count(nodesOf(center.id))} 台`}</Td>
                <Td><NumberInput aria-label={`${CENTER_NAMES[center.id]}${"基础延迟"}`} unit="毫秒" min={0} max={60000} inputMode="numeric" value={center.latencyMs} disabled={locked}
                  onChange={event => setDraft({ ...draft, centers: draft.centers.map((row, i) => i === index ? { ...row, latencyMs: event.target.value } : row) })} /></Td>
                <Td align="right">{Number.isFinite(base) && Number.isFinite(jitter) ? `${count(base)}–${count(base + jitter)} 毫秒` : "—"}</Td>
              </Tr>;
            })}
            <Tr>
              <Td><b>合计</b></Td>
              <Td><span className="h9-share-total">
                <b>{Number.isFinite(shareTotal) ? `${shareTotal.toFixed(2)}%` : "—"}</b>
                {!sharesSupported ? <StatusTag tone="neutral">按节点数换算</StatusTag>
                  : shareTotal === 100 ? <StatusTag tone="ok">等于 100%</StatusTag>
                    : Number.isFinite(shareTotal) ? <StatusTag tone="warn">{shareGap > 0 ? `还差 ${shareGap}%` : `多了 ${-shareGap}%`}</StatusTag> : null}
              </span></Td>
              <Td align="right"><b>{nodesTotal == null ? "—" : `${count(nodesTotal)} 台`}</b></Td>
              <Td />
              <Td />
            </Tr>
          </tbody>
        </Table>
        {appDisplay.state === "error"
          ? <BlockState compact state="error" title="App 显示的在线节点加载失败" detail={appDisplay.message} onRetry={onRetryAppDisplay} retryKey="h9-app-display-globe" />
          : <p className="h9-chart-note">{nodesNote}</p>}
        <p className="h9-band-rule">占比 0–100%、最多两位小数，8 个中心合计 100%；基础延迟 0–60,000 的整数毫秒。</p>
        {!next && !shareError && <Notice tone="warn">请检查填写范围、整数要求以及上下限顺序。</Notice>}
      </>}
      <ModuleToolbar note={note} tone={dirty && (!!shareError || !next) ? "warn" : undefined}>
        <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} disabled={saving || refreshing} onClick={refreshBlock}>刷新这一块</Button>
        {canWrite && <>
          <Button size="sm" disabled={!dirty || locked} onClick={() => saved && confirmDiscardChanges(() => accept(saved))}>放弃改动</Button>
          <Button variant="primary" size="sm" loading={saving} loadingText="保存中…" disabledReason={saving ? undefined : saveBlock} onClick={() => save()}>保存全球网络展示</Button>
        </>}
      </ModuleToolbar>
    </Panel>
  </section>;
}


"use client";
import { useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { E6ConfirmModal } from "./e6-confirm-modal";
import { E6ReadTime, E6RefreshButton } from "./e6-section-refresh";
import { BlockState, Button, ConfigList, ConfigRow, Decision, Drawer, Field, Fold, Notice, NumberInput, Panel, RatioBar, Select, Table, Td, Th, Tr, Facts, Fact } from "@/app/components/rd";
import { joinRead } from "@/lib/admin/join-read";
import { explicitRejectionCode } from "@/lib/admin/explicit-rejection";
import { rebaseRecoveryFields } from "@/lib/admin/abe-recovery-access";
import { formatAdminApiError } from "@/lib/admin/error-messages";
import { businessListTime, businessZone } from "@/lib/admin/business-time";
import { phonePlatformLabel as platformLabel } from "@/lib/admin/phone-replacement-contract";
import { RISK_CHECKS, RISK_CODE_LABELS, RISK_MODE_LABELS, fetchPhoneRisk, riskModeError, type PhoneRiskOverview, type PhoneRiskUpdate, type PhoneRiskMode } from "@/lib/admin/phone-risk-client";
import { useE6DraftEditor, useE6Mutations, type E6WriteReceipt } from "./e6-mutations";
import { eReadError } from "./e-command-check";
const draftOf=({settings:s}:PhoneRiskOverview):PhoneRiskUpdate=>({installModelLock:s.installModelLock,osVersion:s.osVersion,screenScale:s.screenScale,screenSize:s.screenSize,missingSignals:s.missingSignals,accountModelChurn:s.accountModelChurn,churnWindowDays:s.churnWindowDays,churnModelCount:s.churnModelCount,reason:""});
export function PhoneRiskSection({canWrite,toast}:{canWrite:boolean;toast:(message:string,kind?:"warn")=>void}) {
  const m=useE6Mutations();
  const [overview,setOverview]=useState<PhoneRiskOverview|null>(null),[draft,setDraft]=useState<PhoneRiskUpdate|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[editor,setEditor]=useState(false),[confirming,setConfirming]=useState(false);
  const [readAt, setReadAt] = useState<number>();
  const live = useRef(true);
  const inFlight = useRef<Promise<PhoneRiskOverview | null> | null>(null);
  const baseline = useRef<PhoneRiskOverview | null>(null);
  const [needsLatest, setNeedsLatest] = useState(false);
  const conflictCode = "PHONE_RISK_SETTINGS_VERSION_CONFLICT";
  const conflictMessage = formatAdminApiError(conflictCode, conflictCode);
  function load() {
    return joinRead(inFlight, async () => {
      setBusy(true);
      setError("");
      try {
        const next = await fetchPhoneRisk();
        if (!live.current) return null;
        const previous = baseline.current;
        if (previous && previous.settings.revision !== next.settings.revision) {
          setDraft(current => current && rebaseRecoveryFields(draftOf(previous), current, draftOf(next)));
          baseline.current = next;
          setConfirming(false);
          toast(conflictMessage, "warn");
        }
        setOverview(next);
        setReadAt(Date.now());
        setNeedsLatest(false);
        return next;
      } catch (failure) {
        if (live.current) setError(eReadError(failure));
        return null;
      } finally {
        if (live.current) setBusy(false);
      }
    });
  }
  useEffect(() => {
    live.current = true;
    void load();
    const read = () => void load();
    window.addEventListener("e6-read-risk", read);
    return () => { live.current = false; window.removeEventListener("e6-read-risk", read); };
  }, []);
  const readBlock = busy ? "正在加载风控设置" : needsLatest ? conflictMessage
    : !overview || error ? "先读取当前风控设置" : undefined;
  const startEditor = (input?: PhoneRiskUpdate) => {
    if (!canWrite || !overview || inFlight.current || readBlock) return false;
    baseline.current = overview;
    setDraft(input ?? draftOf(overview));
    setEditor(true);
    return true;
  };
  const closeEditor = () => {
    baseline.current = null;
    setEditor(false);
    setConfirming(false);
  };
  useE6DraftEditor(["risk"], editor || confirming, record => {
    if (record.scope !== "risk" || record.payload.kind !== "risk") return false;
    return startEditor({ ...record.payload.input, reason: "" });
  });
  const saved = overview ? draftOf(overview) : null;
  const savedDraft = baseline.current ? draftOf(baseline.current) : null;
  const validation = draft ? riskModeError(draft) : null;
  const changes=draft&&savedDraft?[...RISK_CHECKS.filter(c=>draft[c.key]!==savedDraft[c.key]).map(c=>({label:c.label,before:RISK_MODE_LABELS[savedDraft[c.key]],after:RISK_MODE_LABELS[draft[c.key]]})),...(draft.churnWindowDays!==savedDraft.churnWindowDays?[{label:"多机型统计窗口",before:`${savedDraft.churnWindowDays} 天`,after:`${draft.churnWindowDays} 天`}]:[]),...(draft.churnModelCount!==savedDraft.churnModelCount?[{label:"多机型数量阈值",before:`${savedDraft.churnModelCount} 个`,after:`${draft.churnModelCount} 个`}]:[])]:[];
  const bypass=(s:PhoneRiskUpdate)=>s.missingSignals!=="ENFORCE"&&(s.osVersion==="ENFORCE"||s.screenScale==="ENFORCE");
  const blocked=m.locked("risk");
  const original=m.pending.find(r=>r.scope==="risk");
  async function finishSave(result?: E6WriteReceipt) {
    closeEditor();
    const current = await load();
    if (result?.readbackFailed || !current) toast("已提交成功，但页面没能刷新，请刷新核对。", "warn");
    else toast("机型风控设置已生效");
  }
  /** Reconcile the original receipt with a current read before displaying the revision. */
  async function finishRetry(result?: E6WriteReceipt) {
    closeEditor();
    const current = await load();
    const original = result?.originalRiskResponse;
    const completed = `原保存已完成。${original ? `原保存完成后的版本是 ${original.settings.revision}。` : ""}`;
    if (!current) toast(`${completed}当前设置读取失败，请刷新核对。`, "warn");
    else toast(`${completed}当前读到版本 ${current.settings.revision}，以页面显示的设置为准。`);
  }
  async function confirmSave(reason: string) {
    const base = baseline.current;
    if (!base || !draft || inFlight.current || readBlock || base.settings.revision !== overview?.settings.revision) {
      throw new Error(readBlock ?? conflictMessage);
    }
    try {
      await finishSave(await m.risk(base.settings.revision, { ...draft, reason }));
    } catch (failure) {
      if (explicitRejectionCode(failure) === conflictCode) {
        setNeedsLatest(true);
        setConfirming(false);
        toast(conflictMessage, "warn");
      }
      throw failure;
    }
  }
  return <Panel title="机型风控" icon={ShieldCheck} tone="role-3" sub={overview ? "保存后立即生效" : undefined} explain={<>观察只记录命中；拦截使本次校准进入待核验，不分配算力、不能激活。已激活手机和历史结算不受影响。{overview?.settings.updatedAt&&<p>最近保存：{businessListTime(overview.settings.updatedAt).full}（{businessZone().label}） · {overview.settings.reason??"未提供理由"}</p>}</>} actions={<><E6ReadTime at={readAt}/><E6RefreshButton id="e6-risk-refresh" loading={busy} onClick={() => void load()}/>{canWrite&&<Button size="sm" disabledReason={readBlock ?? (blocked ? "原保存结果待核查，不能重复保存" : undefined)} onClick={() => startEditor()}>修改风控设置</Button>}</>}>
    {!overview || error?<BlockState state={busy?"loading":"error"} title={busy?"正在加载风控设置…":"机型风控设置读取失败"} detail={error} onRetry={busy?undefined:()=>void load()}/>:<>
      {saved&&bypass(saved)&&<Notice tone="warn">「缺少系统或屏幕信息」为{RISK_MODE_LABELS[saved.missingSignals]}：不上报系统或屏幕的请求不会被系统版本、屏幕倍率的拦截挡下。新版 App 普及后再核对是否收紧。</Notice>}
      <ConfigList label="机型风控当前设置">{RISK_CHECKS.map(c=><ConfigRow key={c.key} name={c.label} what={c.detail} when="保存后立即用于后续校准" value={RISK_MODE_LABELS[overview.settings[c.key]]} action={canWrite?<Button size="sm" disabledReason={readBlock ?? (blocked ? "原保存结果待核查" : undefined)} onClick={() => startEditor()}>调整</Button>:undefined}/>)}<ConfigRow name="多机型统计窗口" value={`${overview.settings.churnWindowDays} 天`} what="判断同账号多机型的回看天数" when="保存后用于后续校准" action={canWrite?<Button size="sm" disabledReason={readBlock ?? (blocked ? "原保存结果待核查" : undefined)} onClick={() => startEditor()}>调整</Button>:undefined}/><ConfigRow name="多机型数量阈值" value={`${overview.settings.churnModelCount} 个`} what="同账号达到几种机型算命中" when="保存后用于后续校准" action={canWrite?<Button size="sm" disabledReason={readBlock ?? (blocked ? "原保存结果待核查" : undefined)} onClick={() => startEditor()}>调整</Button>:undefined}/></ConfigList>
      <Fold title={`风控统计 · 最近 ${overview.stats.days} 天`} summary={overview.stats.checks.length?`${overview.stats.checks.length} 项检查统计`:"暂无检查统计"} inset>
        {!overview.stats.checks.length?<BlockState state="empty" title="暂无检查统计"/>:<Table label="风控检查统计"><thead><tr><Th>检查项</Th><Th align="right">命中次数</Th><Th align="right">拦截次数</Th><Th align="right">账号数</Th><Th>拦截 / 命中</Th></tr></thead><tbody>{overview.stats.checks.map(s=><Tr key={s.code}><Td>{RISK_CODE_LABELS[s.code]??s.code}</Td><Td align="right">{s.flagged}</Td><Td align="right">{s.held}</Td><Td align="right">{s.accounts}</Td><Td>{s.held>s.flagged?"统计数据异常":s.flagged===0?"没有命中":<RatioBar label={`${RISK_CODE_LABELS[s.code]??s.code}拦截占比`} value={s.held} total={s.flagged} valueText={`拦截 ${s.held} / 命中 ${s.flagged}`} tone="role-3"/>}</Td></Tr>)}</tbody></Table>}
        {!!overview.stats.models.length&&<Fold title={`命中较多的机型（最近 ${overview.stats.days} 天，最多 50 组）`} summary={`${overview.stats.models.length} 组`} inset><Table label="命中较多的机型"><thead><tr><Th>检查项</Th><Th>平台</Th><Th>上报机型</Th><Th align="right">命中</Th><Th align="right">拦截</Th></tr></thead><tbody>{overview.stats.models.map((r,i)=><Tr key={i}><Td>{RISK_CODE_LABELS[r.code]??r.code}</Td><Td>{platformLabel(r.platform)}</Td><Td>{r.model??"未上报"}</Td><Td align="right">{r.flagged}</Td><Td align="right">{r.held}</Td></Tr>)}</tbody></Table><p>被拦下的正常用户由客服在「用户 · 手机绑定与换机特批」中核对后解除机型锁。</p></Fold>}
      </Fold>
    </>}
    {editor&&draft&&overview&&<Drawer open title="修改机型风控设置" icon={ShieldCheck} busy={!!m.busy} onClose={closeEditor} onPointerDownOutside={event => {
      const target = event.detail.originalEvent.target;
      if (target instanceof Element && target.closest("#e6-risk-refresh")) event.preventDefault();
    }} footer={<Decision primary={<Button variant="primary" disabledReason={readBlock ?? (blocked ? "原保存结果待核查" : validation ?? (!changes.length ? "没有修改" : undefined))} onClick={() => { if (!inFlight.current) setConfirming(true); }}>保存并生效</Button>} others={<><Button disabled={!changes.length} onClick={() => { if (savedDraft) setDraft(savedDraft); }}>撤销修改</Button><Button onClick={closeEditor}>取消</Button></>}/>}>
      <Notice tone="neutral"><p>保存后立即用于后续校准，无需审批。</p><p>已激活手机和历史结算不变。</p></Notice>
      <div className="e6-form-grid">{RISK_CHECKS.map(c=><Field key={c.key} label={`${c.label}的处理方式`} explain={c.detail} help={c.key==="missingSignals"?"拦截时转入待核验。":undefined}><Select aria-label={`${c.label}的处理方式`} value={draft[c.key]} disabled={!!readBlock} onChange={v=>setDraft({...draft,[c.key]:v as PhoneRiskMode})} options={c.modes.map(v=>({value:v,label:RISK_MODE_LABELS[v]}))}/></Field>)}<Field label="多机型统计窗口" help="1–365 整数天" error={validation?.startsWith("统计窗口")?validation:undefined}><NumberInput value={Number.isFinite(draft.churnWindowDays)?String(draft.churnWindowDays):""} min={1} max={365} step={1} unit="天" disabled={!!readBlock} onChange={e=>setDraft({...draft,churnWindowDays:e.target.value?Number(e.target.value):NaN})}/></Field><Field label="多机型数量阈值" help="2–20 整数" error={validation?.startsWith("机型数上限")?validation:undefined}><NumberInput value={Number.isFinite(draft.churnModelCount)?String(draft.churnModelCount):""} min={2} max={20} step={1} unit="个" disabled={!!readBlock} onChange={e=>setDraft({...draft,churnModelCount:e.target.value?Number(e.target.value):NaN})}/></Field></div>
      {validation&&!validation.startsWith("统计窗口")&&!validation.startsWith("机型数上限")&&<Notice tone="warn">{validation}</Notice>}{bypass(draft)&&<Notice tone="warn">缺少系统或屏幕信息为{RISK_MODE_LABELS[draft.missingSignals]}，上报不完整的请求不会被系统版本或倍率检查拦下。</Notice>}
    </Drawer>}
    {confirming&&draft&&overview&&<E6ConfirmModal scope="risk" briefKind="config" statedBrief={{impact:"保存后立即用于之后校准，不走审批；已激活手机和历史结算不变。",check:"核对全部模式、两项阈值和理由。结果未知时可查询原操作，或按原操作重试。"}} action="保存机型风控设置" detail="立即用于之后校准；已激活手机和历史结算不受影响。结果未知时按原操作重试，不会重复保存。" reasonMin={8} reasonMax={200} completionCopy="保存成功后立即生效。" facts={<Facts>{changes.map(c=><Fact key={c.label} k={c.label}>{c.before} → {c.after}</Fact>)}</Facts>} content={<Fold inset title="技术信息" summary="提交时核对有没有被别人改过"><Facts><Fact k="修改序号">{baseline.current?.settings.revision}</Fact></Facts></Fold>} blockedReason={readBlock ?? (blocked&&!m.canRetry(original)?"原保存结果未知，这条记录不能重试。请关闭本框，在上方结果未知的原记录里核对。":undefined)} onClose={()=>setConfirming(false)} onRecovered={finishRetry} onConfirm={confirmSave}/>}
  </Panel>;
}

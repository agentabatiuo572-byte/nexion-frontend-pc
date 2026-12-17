"use client";
import { useListSize } from "@/app/components/rd/use-list-size";
import { useCallback,useEffect,useRef,useState } from "react";
import { ArrowRightLeft, RefreshCw } from "lucide-react";
import { BlockState, Button, Cell, Change, ConfigList, ConfigRow, Decision, Drawer, Fact, Facts, Fold, JudgmentPoints, KeyValues, Notice, Panel, Segments, Select, StatusTag, Table, Td, Th, Tr } from "@/app/components/rd";
import type { StateTone } from "@/app/components/rd";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { adminAuthActivityAllowed,adminAuthLifecycleEpoch } from "@/lib/admin/auth-lifecycle";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { FUNDS_NETWORKS,exceptionRead,exceptionList,exceptionCommand,exceptionId,exceptionVersion,type ExceptionRecord,type ExceptionPage } from "@/lib/admin/cregis-exceptions";
import { d1PendingObjectReason } from "@/lib/admin/d-client";
import { autoForwardStatus,autoForwardPage,AUTO_STATES,AUTO_ERRORS,type AutoNetwork } from "@/lib/admin/cregis-auto-forward";
import { autoForwardFlagOn, opensTrc20AutoForward, TRC20_CLOSED } from "@/lib/admin/trc20-closed";
import { usePageRead } from "../use-page-read";
import { D1MakerInline, LongValue, SwitchTag, catAmount, usdt, useD1Network } from "./d1-shared";
import type { DCtx } from "./types";
type Props={canManage:boolean;openActionConfirm:DCtx["openActionConfirm"];onChanged?:()=>void};
const ROOT="/auto-forward",EMPTY:ExceptionPage={records:[],hasMore:false,nextBeforeId:null};
const taskTone=(state:string):StateTone=>state==="COMPLETED"?"ok":/_(UNKNOWN|FAILED)$/.test(state)?"warn":"progress";
export function CregisAutoForward(props:Props){
  const [network,setNetwork]=useD1Network("forwardNetwork",FUNDS_NETWORKS);
  const auth=useAdminAuth(s=>s.session),epoch=useAdminAuth(s=>s.authEpoch);
  if(!auth?.authorities.includes("finance_d1_read"))return null;
  return <Owned network={network} onNetworkChange={setNetwork} key={`${network}:${auth.adminId}:${epoch}:${adminAuthLifecycleEpoch()}:${props.canManage}:${auth.authorities.join("|")}`} {...props} owner={auth.adminId} epoch={epoch}/>;
}
function Owned({canManage,openActionConfirm,onChanged,owner,epoch,network,onNetworkChange}:Props&{owner:number;epoch:number;network:AutoNetwork;onNetworkChange:(network:AutoNetwork)=>void}){
  const networkQuery=network==="BEP20"?"":`?network=${network}`;
  const lifecycle=useRef(adminAuthLifecycleEpoch()).current,live=useRef(true),mutation=useRef(false);
  const statusRead=useRef(0),taskRead=useRef(0);
  const taskSize = useListSize(20, undefined, [20, 50]);
  const [status,setStatus]=useState<ExceptionRecord|null>(null),[page,setPage]=useState<ExceptionPage>(EMPTY);
  const [statusLoading,setStatusLoading]=useState(true),[tasksLoading,setTasksLoading]=useState(true);
  const [statusError,setStatusError]=useState(""),[tasksError,setTasksError]=useState(""),[moreError,setMoreError]=useState("");
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[selected,setSelected]=useState<string|null>(null);
  const session=useAdminAuth(s=>s.session);
  const canWrite=canManage&&!!session?.authorities.includes("finance_d1_channel_manage")&&!!session?.authorities.includes("finance_d2_withdrawal_approve");
  const assertOwner=useCallback((write=false)=>{
    const now=useAdminAuth.getState(),rights=now.session?.authorities??[];
    if(!live.current||!now.isAuthenticated||now.session?.adminId!==owner||now.authEpoch!==epoch||adminAuthLifecycleEpoch()!==lifecycle
      ||!adminAuthActivityAllowed()||!rights.includes("finance_d1_read")||write&&(!canManage||!rights.includes("finance_d1_channel_manage")||!rights.includes("finance_d2_withdrawal_approve")))
      throw new Error("登录身份或权限已变化，请重新打开自动资金流程");
  },[owner,epoch,lifecycle,canManage]);
  const owns=useCallback(()=>{try{assertOwner();return true;}catch{return false;}},[assertOwner]);
  const scope=useCallback((write=false)=>({authEpoch:lifecycle,assertOwner:()=>assertOwner(write)}),[lifecycle,assertOwner]);
  const statusRequest=usePageRead(), tasksRequest=usePageRead();
  const loadStatus=useCallback(async(readback=false)=>{
    const request={...scope(),signal:statusRequest.start(readback)},at=++statusRead.current;
    const current=()=>owns()&&at===statusRead.current;
    setStatusLoading(true);setStatusError("");
    try {
      const config=autoForwardStatus(await exceptionRead(`${ROOT}/status${networkQuery}`,request),network);
      if(current())setStatus(config);
    }catch(failure){if(current()){setStatus(null);setStatusError(displayAdminReadError(failure));}}
    finally{if(current())setStatusLoading(false);}
  },[scope,owns,network,networkQuery,statusRequest]);
  const loadTasks=useCallback(async(readback=false)=>{
    const request={...scope(),signal:tasksRequest.start(readback)},at=++taskRead.current;
    const current=()=>owns()&&at===taskRead.current;
    setTasksLoading(true);setTasksError("");setMoreError("");
    try {
      const next=autoForwardPage(await exceptionList(`${ROOT}/tasks${networkQuery}`,undefined,request,taskSize.pageSize),network);
      if(current())setPage(next);
    }catch(failure){if(current()){setPage(EMPTY);setTasksError(displayAdminReadError(failure));}}
    finally{if(current())setTasksLoading(false);}
  },[scope,owns,network,networkQuery,taskSize.pageSize,tasksRequest]);
  const refresh=useCallback(async(readback=false)=>{
    setError("");
    await Promise.all([loadStatus(readback),loadTasks(readback)]);
  },[loadStatus,loadTasks]);
  useEffect(()=>{live.current=true;void refresh();return()=>{live.current=false;statusRead.current++;taskRead.current++;};},[refresh]);
  const command=async(path:string,body:ExceptionRecord)=>{
    const request=scope(true);request.assertOwner();if(mutation.current)throw new Error("上一项操作尚未完成，请先刷新核对");
    mutation.current=true;setBusy(true);
    try{await exceptionCommand(`${ROOT}${path}${networkQuery}`,body,request);request.assertOwner();}
    finally{mutation.current=false;onChanged?.();if(owns()){setBusy(false);await refresh(true);}}
  };
  const approval=<StatusTag tone="progress" filled>另一位管理员复核后生效</StatusTag>;
  const trc20=network==="TRC20";
  const readinessBlock=!status?.configured?"地址与运行权限核实后才能启用。":!status.runtimeApproved?"本环境的运行总开关没开，不能开启自动流程":undefined;
  // 已有开关为开时，executionEnabled 同时反映出款风控和对账是否允许发送。
  const trc20TargetOnBlock=readinessBlock??(status&&(status.collectionEnabled===true||status.paymentEnabled===true)
    &&status.executionEnabled===false?"当前不发送自动转账":undefined);
  // TRC20 开着的开关碰上地址撤回、运行总开关没开、出款暂停：后端只在留着开启项时核对能不能运行，两项都关的提案照收（CregisAutoForwardService.policy）。
  const trc20On=trc20&&!!status&&(status.collectionEnabled===true||status.paymentEnabled===true);
  const trc20Cause=!status?undefined:!status.configured?"收款地址或运行权限已撤回":!status.runtimeApproved?"本环境的运行总开关没开（BEP20、ERC20、TRC20 共用）":"TRC20 链上出款现在不可用";
  // 框里和待复核提案后面用短说法，原因的长句在页面提示里说过（DT-12）。
  const trc20CauseShort=!status?undefined:!status.configured?"地址配置已撤回":!status.runtimeApproved?"运行总开关没开":"TRC20 链上出款不可用";
  const trc20KeepOn=trc20TargetOnBlock&&`${trc20CauseShort??trc20TargetOnBlock}：保留开启项会被拒绝，两项都选「关」才能提交`;
  const trc20Opens=trc20&&!!status&&opensTrc20AutoForward(status);
  const pendingOn=status&&(autoForwardFlagOn(status.pendingCollection)||autoForwardFlagOn(status.pendingPayment));
  const approvalBlock=pendingOn&&status.runtimeApproved===false?"本环境的运行总开关没开，开启类提案现在复核不会通过"
    :trc20Opens?TRC20_CLOSED:trc20&&pendingOn
      ?trc20TargetOnBlock&&`${trc20CauseShort??trc20TargetOnBlock}：留着开启项的提案不能复核通过`:undefined;
  const policyPending = (action: string) => d1PendingObjectReason(`/cregis${ROOT}/policy${networkQuery}`, { action });
  const taskPending = (id: string) => d1PendingObjectReason(`/cregis${ROOT}/tasks/${id}/recover${networkQuery}`);
  const policy=(action:"PROPOSE"|"APPROVE"|"CANCEL"|"PAUSE")=>{
    try{assertOwner(true);if(!status)throw new Error("请刷新配置");
      const held=policyPending(action);if(held)throw new Error(held);
      const current=status,expectedVersion=exceptionVersion(current.version);
      // 发起人自己收回是「撤回」，别人终止是「取消」（OP-72、OP-73）；后端同一个 CANCEL。
      const cancelName=String(current.makerId)===String(owner)?"撤回自动流程开关提案":"取消自动流程开关提案";
      const title=action==="PAUSE"?"暂停本网络自动资金流程":action==="PROPOSE"?"调整自动流程开关":action==="APPROVE"?"复核自动流程开关":cancelName;
      const pendingFacts=<Facts>
        <Fact k="网络">{network}</Fact>
        <Fact k="自动归集到 Cregis"><Change from={current.collectionEnabled?"现在开":"现在关"} to={autoForwardFlagOn(current.pendingCollection)?"开":"关"}/></Fact>
        <Fact k="自动 Cregis 转平台收款钱包"><Change from={current.paymentEnabled?"现在开":"现在关"} to={autoForwardFlagOn(current.pendingPayment)?"开":"关"}/></Fact>
        <Fact k="发起人"><D1MakerInline identity={current.makerIdentity} name={current.makerName} fallback={String(current.makerId)} own={String(current.makerId)===String(owner)}/></Fact>
      </Facts>;
      const proposalReadiness=(collect:boolean,pay:boolean)=>trc20&&(collect||pay)?trc20KeepOn:undefined;
      openActionConfirm({ briefKind: "config",action:action==="PAUSE"?"暂停本网络自动资金流程":action==="PROPOSE"?"提交自动流程开关提案":action==="APPROVE"?"复核自动流程开关":cancelName,
        title,confirmLabel:action==="PAUSE"?"确认暂停本网络":action==="PROPOSE"?"提交审批":action==="APPROVE"?"确认复核":String(current.makerId)===String(owner)?"确认撤回":"确认取消",confirmTone:action==="PAUSE"?"danger":"primary",
        effect:action==="PROPOSE"?approval:<StatusTag tone="progress" filled>立即生效</StatusTag>,
        facts:action==="APPROVE"||action==="CANCEL"?pendingFacts:<Facts><Fact k="网络">{network}</Fact><Fact k="自动归集到 Cregis">{current.collectionEnabled?"开":"关"}</Fact><Fact k="自动 Cregis 转平台收款钱包">{current.paymentEnabled?"开":"关"}</Fact></Facts>,
        detail:action==="PAUSE"?"停止本网络新的自动资金流程，原单仍继续只读核对。":action==="PROPOSE"?trc20?`TRC20 ${TRC20_CLOSED}，只能关掉开着的开关，不能新开。`:"开启还要本环境的运行总开关已打开。":`理由 ${String(current.reason)}`,
        completionCopy:action==="PAUSE"?"确认后立即停止本网络新的自动资金流程，已发送的原单继续只读核对。"
          :action==="PROPOSE"?"复核通过后，本网络之后的入账按所选开关自动归集、转入；已发送的原单照旧只读核对。"
            :action==="APPROVE"?"复核通过后按新开关生效，本网络之后的入账照新开关处理。":`${String(current.makerId)===String(owner)?"撤回":"取消"}后这个提案作废，开关保持现在的样子。`,
        businessForm:action==="PROPOSE"?{kind:"multi-field",requireAnyChange:true,
          feedback:trc20&&trc20TargetOnBlock?form=>{const message=proposalReadiness(form.collect==="true",form.pay==="true");return {message:message??"",invalid:!!message,live:true};}:undefined,
          fields:[
          {key:"collect",label:"自动归集到 Cregis",inputKind:"select",options:trc20&&current.collectionEnabled!==true?["false"]:["true","false"],optionLabels:{true:"开",false:"关"},current:String(current.collectionEnabled===true),showDiff:true,explain:"入账后把充值全额归集到 Cregis 钱包。"},
          {key:"pay",label:"自动 Cregis 转平台收款钱包",inputKind:"select",options:trc20&&current.paymentEnabled!==true?["false"]:["true","false"],optionLabels:{true:"开",false:"关"},current:String(current.paymentEnabled===true),showDiff:true,explain:"归集确认后，按用户入账净额转入平台收款钱包。"},
        ]}:undefined,
        reasonMin:10,reasonMax:300,run:(reason,_value,form)=>{
          const collectionEnabled=action==="PROPOSE"?form?.collect==="true":current.collectionEnabled===true;
          const paymentEnabled=action==="PROPOSE"?form?.pay==="true":current.paymentEnabled===true;
          const blocked=action==="PROPOSE"?proposalReadiness(collectionEnabled,paymentEnabled):action==="APPROVE"?approvalBlock:undefined;
          if(blocked)throw new Error(blocked);
          return command("/policy",{action,expectedVersion,collectionEnabled,paymentEnabled,reason});
        }});
    }catch(failure){setError(displayAdminError(failure));}
  };
  const recover=(row:ExceptionRecord,retry:boolean)=>{
    try{assertOwner(true);const id=exceptionId(row.id);
      const held=taskPending(id);if(held)throw new Error(held);
      const stage=String(row.state).startsWith("COLLECTION")?"COLLECTION":"PAYMENT",expectedVersion=exceptionVersion(row.version);
      openActionConfirm({ briefKind: retry ? "funds" : "record",action:retry?"申请重试明确拒绝的自动任务":"核对自动任务原 CID",title:retry?"申请重试明确拒绝的任务":"核对原 CID",
        confirmLabel:retry?"提交申请":"确认核对",effect:<StatusTag tone="progress" filled>立即生效</StatusTag>,
        facts:<Facts><Fact k="网络">{network}</Fact><Fact k="任务">{id}</Fact><Fact k="阶段">{stage==="COLLECTION"?"归集":"Cregis 转平台收款钱包"}</Fact><Fact k="金额">{usdt(String(stage==="COLLECTION"?row.grossAmount:row.netAmount))} USDT</Fact></Facts>,
        detail:retry?`任务 ${id} · 仅限没有 CID 的明确创建拒绝；未知请求不能重试。发送仍受全部开关和证据约束。`:`任务 ${id}。仅绑定收款服务核实的原单，不创建新转账。`,
        completionCopy:retry?"发送仍受全部开关和证据约束，不会绕过任何检查。":"仅绑定收款服务核实的原单，不创建新转账。",
        businessForm:retry?undefined:{kind:"multi-field",fields:[{key:"cid",label:"收款服务原单 CID",inputKind:"text",required:true,pattern:"^[1-9][0-9]{0,18}$",patternMessage:"CID 只能是数字",maxLength:19}]},
        reasonMin:10,reasonMax:300,run:(reason,_value,form)=>command(`/tasks/${id}/recover`,{expectedVersion,stage,cid:retry?"":exceptionId((form?.cid??"").trim()),retry,reason})});
    }catch(failure){setError(displayAdminError(failure));}
  };
  const more=async()=>{
    const request={...scope(),signal:tasksRequest.start()};request.assertOwner();const at=++taskRead.current;setTasksLoading(true);setMoreError("");
    try{const next=await exceptionList(`${ROOT}/tasks${networkQuery}`,page.nextBeforeId??undefined,request,taskSize.pageSize);request.assertOwner();if(at===taskRead.current){const checked=autoForwardPage(next,network);setPage({...checked,records:[...page.records,...checked.records]});}}
    catch(failure){if(owns()&&at===taskRead.current)setMoreError(displayAdminReadError(failure));}
    finally{if(owns()&&at===taskRead.current)setTasksLoading(false);}
  };
  const block=statusLoading?"正在加载最新数据":busy?"正在提交":undefined;
  const taskBlock=tasksLoading?"正在加载最新数据":busy?"正在提交":undefined;
  const trc20Off=trc20&&status?.collectionEnabled!==true&&status?.paymentEnabled!==true;
  const pendingProposal = policyPending("PROPOSE");
  // 已有待复核提案时「调整」不可用，原因写在值旁常显（OP-126），本人写撤回、别人写取消（OP-72/73）。
  const waitingNote = status?.makerId!=null ? (String(status.makerId)===String(owner)?"你的提案还在待复核，先撤回或等另一位管理员复核":"有待复核的提案，先复核或取消") : undefined;
  const pendingApproval = policyPending("APPROVE");
  const proposeBlock=block??(trc20Off?TRC20_CLOSED:undefined)??pendingProposal??(!trc20?readinessBlock:undefined)??(status?.makerId!==null?waitingNote:undefined);
  const records=page.records,index=records.findIndex(row=>String(row.id)===selected),task=index>=0?records[index]:null;
  const taskActions=(row:ExceptionRecord)=>{
    const state=String(row.state),stage=state.startsWith("COLLECTION")?"collection":"payment";
    if(!canWrite||!/_(UNKNOWN|FAILED)$/.test(state))return [];
    return [{key:"cid",label:"核对原 CID",run:()=>recover(row,false)},
      ...(state.endsWith("FAILED")&&!row[`${stage}Cid`]&&row.lastError==="CREGIS_AUTO_CREATE_REJECTED"?[{key:"retry",label:"申请重试明确拒绝任务",run:()=>recover(row,true)}]:[])];
  };
  const waiting=records.filter(row=>/_(UNKNOWN|FAILED)$/.test(String(row.state))).length;
  return <Panel icon={ArrowRightLeft} tone="role-2" title="自动资金流程"
    explain={`充值核实入账 → 自动归集到 Cregis（充值全额）→ 链上确认 → 自动 Cregis 转平台收款钱包（用户入账净额）。充值手续费留在 Cregis 归集钱包，${String(status?.gasSymbol??({BEP20:"BNB",ERC20:"ETH",TRC20:"TRX"}[network]))} 链上手续费由平台另付；不重复入账或扣用户余额。仅处理首次启用水位之后的充值事件，暂停和恢复不会重置水位；已发送单在关闭后仍继续只读核对。`}
    actions={<>
      <Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden/>} loading={statusLoading||tasksLoading} disabled={busy} onClick={()=>void refresh()}>刷新</Button>
      {canWrite&&status&&<Button size="sm" variant="danger-outline" disabledReason={policyPending("PAUSE") ?? block} onClick={()=>policy("PAUSE")}>暂停本网络自动资金流程</Button>}
    </>}>
    <div className="rd-stack">
    <Segments label="自动资金流程网络" value={network} onChange={onNetworkChange} items={(["BEP20","ERC20","TRC20"] as const).map(value=>({value,label:value}))}/>
    {error&&<Notice tone="warn">{error}</Notice>}
    <div className="rd-stack">
    {statusLoading&&!status?<BlockState state="loading" title="正在加载自动资金流程…"/>
      :!status?<BlockState retryKey="cregis-auto-forward-158" state="error" title="自动资金流程状态加载失败" detail={statusError} onRetry={()=>void loadStatus()}/>
        :<>
          {/* 实际发送状态和「不能新开」分两行写：TRC20 开着的照常发送，通道暂未开放只管能不能开（F04）。 */}
          <p className="rd-note">{network} · {status.executionEnabled?"自动发送已开放":status.configured?"新转账未开放":"地址未配置"}</p>
          {trc20&&<p className="rd-note">{`TRC20 ${TRC20_CLOSED}：${trc20On?"开着的归集和转出开关只能关，不能新开":"不能开启"}。`}</p>}
          {trc20On&&trc20KeepOn&&<Notice tone="warn" title="当前不发送自动转账">{`${trc20Cause}。仍可提交两项都关的提案，保留任一项开着的会被拒绝；「暂停本网络自动资金流程」和下面的自动任务核对一直可用。`}</Notice>}
          {!trc20&&!status.configured&&<Notice tone="warn">地址与运行权限核实后才能启用。</Notice>}
          {!trc20&&!status.runtimeApproved&&<Notice tone="neutral" title="当前不发送自动转账">本环境的运行总开关没开（BEP20、ERC20、TRC20 共用一个）。启用前须确认收款服务的自动审批/签名及套餐权益、绑定钱包和 {String(status.gasSymbol)} 手续费安排，再由技术负责人在部署配置里打开总开关，并由另一位管理员复核下面的归集和转出开关。</Notice>}
          {status.makerId!==null&&<Notice tone="progress" title="有一个开关提案待复核"
            action={canWrite?<>
              <Button size="sm" disabledReason={String(status.makerId)===String(owner)?"发起人不能复核自己的提案":approvalBlock??pendingApproval??block} onClick={()=>policy("APPROVE")}>复核自动流程开关</Button>
              <Button size="sm" variant="ghost" disabledReason={policyPending("CANCEL") ?? block} onClick={()=>policy("CANCEL")}>{String(status.makerId)===String(owner)?"撤回自动流程开关提案":"取消自动流程开关提案"}</Button>
            </>:undefined}>
            待复核提案：归集 {autoForwardFlagOn(status.pendingCollection)?"开":"关"} · 付款 {autoForwardFlagOn(status.pendingPayment)?"开":"关"} · 发起人 <D1MakerInline identity={status.makerIdentity} name={status.makerName} fallback={String(status.makerId)} own={String(status.makerId)===String(owner)}/> · 理由 {String(status.reason)}{trc20Opens?` · TRC20 ${TRC20_CLOSED}，不能复核通过`:approvalBlock&&` · ${approvalBlock}`}{canWrite&&pendingApproval&&` · ${pendingApproval}`}
          </Notice>}
          <ConfigList label="自动流程开关">
            <ConfigRow name="运行总开关" what="本环境部署时设定，一个开关同时管 BEP20、ERC20、TRC20" when="改部署配置后生效，后台不能改"
              note="开着也不一定会发送：收款服务要处于正式对接模式，这条网络的地址要配好、要允许出款，下面的归集或转出开关也要打开。"
              value={<SwitchTag on={status.runtimeApproved===true}>{status.runtimeApproved?"已开启":"关闭"}</SwitchTag>}/>
            <ConfigRow name="自动归集到 Cregis" what="入账后归集到 Cregis 钱包" when="另一位管理员复核后生效" value={<SwitchTag on={status.collectionEnabled===true}>{status.collectionEnabled?"开启":"关闭"}</SwitchTag>}
              sub={canWrite ? pendingProposal ?? waitingNote : undefined} action={canWrite?<Button size="sm" disabledReason={proposeBlock} onClick={()=>policy("PROPOSE")}>调整</Button>:undefined}/>
            <ConfigRow name="自动 Cregis 转平台收款钱包" what="归集后转入平台收款钱包" when="另一位管理员复核后生效" value={<SwitchTag on={status.paymentEnabled===true}>{status.paymentEnabled?"开启":"关闭"}</SwitchTag>}/>
            <ConfigRow name="Cregis 归集钱包 / 转出来源" value={status.platformAddress==null?"未配置":<LongValue value={String(status.platformAddress)} kind="wallet-summary" label="Cregis 归集钱包地址"/>}/>
            <ConfigRow name="平台收款钱包" value={status.counterpartyAddress==null?"未配置":<LongValue value={String(status.counterpartyAddress)} kind="wallet-summary" label="平台收款钱包地址"/>}/>
            <ConfigRow name="处理范围" value={status.startEventId===null?"尚未首次启用，不会处理历史充值。":"仅处理首次启用水位之后的充值事件。"}/>
          </ConfigList>
        </>}
        {tasksLoading&&records.length===0?<BlockState state="loading" title="正在加载自动任务…"/>
          :tasksError?<BlockState retryKey="cregis-auto-forward-186" state="error" title="自动任务加载失败" detail={tasksError} onRetry={()=>void loadTasks()}/>
          :
          <Fold inset title="自动任务与原单跟踪" alert={waiting>0} summary={records.length?`${waiting?`${waiting} 个待核查，`:""}共 ${records.length} 个`:"0 个"}>
            {records.length===0?<p className="rd-note">暂无自动任务。关闭状态不会创建任务或发送资金。</p>:<Table label="自动任务">
              <thead><tr><Th>任务</Th><Th align="right">归集全额 · 转入净额（USDT）</Th><Th>状态</Th><Th sticky="end" align="right">操作</Th></tr></thead>
              <tbody>{records.map(row=>{const id=String(row.id),state=String(row.state),actions=taskActions(row);
                const pending = actions.length ? taskPending(id) : undefined;
                return <Tr key={id} selected={id===selected} onOpen={()=>setSelected(id)}>
                <Td><Cell mono main={`#${id}`} sub={`充值事件 ${String(row.eventId)}`}/></Td>
                <Td align="right"><Cell num main={catAmount(usdt(String(row.grossAmount)), "flow")} sub={catAmount(usdt(String(row.netAmount)), "flow")}/></Td>
                <Td><Cell main={<StatusTag tone={taskTone(state)}>{AUTO_STATES[state]??"未知"}</StatusTag>} sub={pending ?? (row.lastError?AUTO_ERRORS[String(row.lastError)]??"任务条件待核实，请联系管理员":undefined)}/></Td>
                <Td sticky="end" align="right">{actions[0]?<Button size="sm" disabledReason={pending ?? taskBlock} onClick={actions[0].run}>{actions[0].label}</Button>:<Button size="sm" variant="ghost" onClick={()=>setSelected(id)}>查看详情</Button>}</Td>
              </Tr>;})}</tbody>
            </Table>}
            {moreError&&<Notice tone="warn">{moreError}</Notice>}
            {records.length>0&&<div className="rd-pager"><div className="rd-pager-tools"><span className="rd-pager-size"><Select aria-label="自动任务每页条数" value={String(taskSize.pageSize)} disabled={busy||tasksLoading} onChange={value=>taskSize.onPageSize(Number(value))} options={taskSize.sizes.map(size=>({value:String(size),label:`${size} 条/页`}))}/></span>{page.hasMore&&<Button size="sm" disabled={busy||tasksLoading} onClick={()=>void more()}>加载更早自动任务</Button>}</div></div>}
          </Fold>}
    </div>
    </div>
    <Drawer open={!!task} onClose={()=>setSelected(null)} title="自动任务" sub={task?`任务 ${String(task.id)}`:undefined} icon={ArrowRightLeft} tone="role-2" busy={busy}
      nav={{hasPrev:index>0,hasNext:index>=0&&index<records.length-1,onPrev:()=>setSelected(String(records[index-1]?.id??selected)),onNext:()=>setSelected(String(records[index+1]?.id??selected))}}
      footer={task&&(()=>{const actions=taskActions(task), reason=taskPending(String(task.id)) ?? taskBlock;return actions.length?<Decision note={reason} primary={actions.map((action,i)=><Button key={action.key} variant={i===0?"primary":"secondary"} disabledReason={reason} onClick={action.run}>{action.label}</Button>)}/>:undefined;})()}>
      {task&&<>
        <JudgmentPoints rows={[
          {label:"状态",state:taskTone(String(task.state))==="progress"?undefined:taskTone(String(task.state)),value:AUTO_STATES[String(task.state)]??"未知",reason:task.lastError?AUTO_ERRORS[String(task.lastError)]??"任务条件待核实，请联系管理员":undefined},
          {label:"归集",value:`${usdt(String(task.grossAmount))} USDT`,reason:`平台收款钱包 ${usdt(String(task.netAmount))} USDT · 留存手续费 ${usdt(String(task.feeAmount))} USDT`},
        ]}/>
        <Fold inset title="原单和地址" summary={`付款业务号 ${String(task.paymentKey)}`}>
          <KeyValues rows={[
            {key:"from",label:"来源",value:<LongValue value={String(task.sourceAddress)} kind="address" label="来源地址"/>,mono:true},
            {key:"platform",label:"Cregis 归集钱包",value:<LongValue value={String(task.platformAddress)} kind="address" label="Cregis 归集钱包地址"/>,mono:true},
            {key:"to",label:"平台收款钱包",value:<LongValue value={String(task.counterpartyAddress)} kind="address" label="平台收款钱包地址"/>,mono:true},
            {key:"ccid",label:"归集 CID",value:task.collectionCid==null?"—":<LongValue value={String(task.collectionCid)} kind="whole" label="归集 CID" />,mono:true},
            {key:"pcid",label:"付款 CID",value:task.paymentCid==null?"—":<LongValue value={String(task.paymentCid)} kind="whole" label="付款 CID" />,mono:true},
            ...(task.collectionTxid?[{key:"ctx",label:"归集交易",value:<LongValue value={String(task.collectionTxid)} kind="hash" label="归集交易哈希"/>,mono:true}]:[]),
            ...(task.paymentTxid?[{key:"ptx",label:"付款交易",value:<LongValue value={String(task.paymentTxid)} kind="hash" label="付款交易哈希"/>,mono:true}]:[]),
          ]}/>
        </Fold>
      </>}
    </Drawer>
  </Panel>;
}

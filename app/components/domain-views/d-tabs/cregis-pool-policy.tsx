"use client";
import Link from "next/link";
import { financeChannelHref } from "@/lib/nav/finance-channel-link";
import { useReach } from "@/lib/nav/use-reach";
import { useCallback, useEffect, useRef, useState } from "react";
import { MapPin, RefreshCw } from "lucide-react";
import { BlockState, Button, ConfigList, ConfigRow, Notice, Panel, StatusTag } from "@/app/components/rd";
import { usePageRead } from "../use-page-read";
import { d1PendingObjectReason, financeAdminRequest } from "@/lib/admin/d-client";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { SwitchTag } from "./d1-shared";
import type { DCtx } from "./types";

type Policy={enabled:boolean;target:number;lowWatermark:number;batchSize:number;concurrency:number;version:number};
export function parsePoolPolicy(value:unknown):Policy {
  const p=value as Policy;
  if(!p || typeof p.enabled!=="boolean" || [p.target,p.lowWatermark,p.batchSize,p.concurrency,p.version].some(n=>!Number.isSafeInteger(n))
    || p.target<10 || p.target>100000 || p.lowWatermark<1 || p.lowWatermark>=p.target || p.batchSize<1 || p.batchSize>100
    || p.concurrency<1 || p.concurrency>10 || p.concurrency>p.batchSize || p.version<0) throw new Error("地址池配置无效，请刷新核对");
  return p;
}
const NUMBERS = [
  ["target", "备用地址目标", "每个网络要备多少地址", "10–100,000 的整数", 10, 100000],
  ["lowWatermark", "补充触发阈值", "低于这个数开始补", "1 到目标减 1 的整数", 1, 99999],
  ["batchSize", "每批补充数量", "一批补多少地址", "1–100 的整数", 1, 100],
  ["concurrency", "建址并发上限", "同时创建多少地址", "1–10 的整数，不超过每批数量", 1, 10],
] as const;

export function CregisPoolPolicy({canManage,openActionConfirm,onChanged,trc20DepositOn}:{canManage:boolean;openActionConfirm:DCtx["openActionConfirm"];onChanged?:()=>void;trc20DepositOn?:boolean}) {
  const reach = useReach();
  const switchHref = financeChannelHref("usdt-switches", "cregis-TRC20");
  const [saved,setSaved]=useState<Policy|null>(null);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  const sequence=useRef(0),live=useRef(true),owner=useAdminAuth(s=>s.session?.adminId),epoch=useAdminAuth(s=>s.authEpoch);
  const owns=useCallback(()=>live.current && useAdminAuth.getState().isAuthenticated
    && useAdminAuth.getState().session?.adminId===owner && useAdminAuth.getState().authEpoch===epoch,[owner,epoch]);
  const policyRead=usePageRead();
  const refresh=useCallback(async(readback=false)=>{
    const at=++sequence.current;setLoading(true);setError("");
    try {const next=parsePoolPolicy(await financeAdminRequest<unknown>("/cregis/addresses/policy",{signal:policyRead.start(readback)}));
      if(owns() && at===sequence.current)setSaved(next);}
    catch(e){if(owns() && at===sequence.current){setSaved(null);setError(displayAdminReadError(e));}}
    finally{if(owns() && at===sequence.current)setLoading(false);}
  },[owns,policyRead]);
  useEffect(()=>{live.current=true;void refresh();return()=>{live.current=false;sequence.current++;};},[refresh]);
  const save=()=>{
    if(!saved || busy || !canManage || !owns() || d1PendingObjectReason("/cregis/addresses/policy"))return;
    const current=saved;
    openActionConfirm({ briefKind: "config",action:"保存地址池补充配置",title:"调整地址池补充",confirmLabel:"确认保存",
      effect:<StatusTag tone="progress" filled>立即生效</StatusTag>,
      detail:`现在：备用目标 ${current.target}，低于 ${current.lowWatermark} 触发补充，每批 ${current.batchSize}，建址并发 ${current.concurrency}；自动补充${current.enabled?"开启":"关闭"}。`,
      reasonMin:10,reasonMax:255,completionCopy:"保存后按新配置补充地址，已有用户地址保持绑定",
      // 自动补充只给充值开关开着的网络补地址：TRC20 开着就会补，只提醒，不拦提交（F09）。
      content:trc20DepositOn?<Notice tone="warn" action={reach(switchHref, "finance_d1_read") ? <Link className="rd-link" href={switchHref}>去通道管理 →</Link> : undefined}>TRC20 充值开关还开着，自动补充开着时也会给 TRC20 补地址。TRC20 客户端未开放，先在通道管理关掉 TRC20 充值。</Notice>:undefined,
      businessForm:{kind:"multi-field",requireAnyChange:true,
        feedback:(form)=>{
          const target=Number(form.target),low=Number(form.lowWatermark),batch=Number(form.batchSize),concurrency=Number(form.concurrency);
          const changed=[form.enabled!==String(current.enabled),...NUMBERS.map(([key])=>form[key]!==String(current[key]))].filter(Boolean).length;
          const count={message:changed?`改了 ${changed} 项`:"",invalid:false};
          if([target,low,batch,concurrency].some(n=>!Number.isFinite(n)))return count;
          if(low>=target)return {field:"lowWatermark",message:"补充触发阈值要低于备用地址目标",invalid:true};
          if(concurrency>batch)return {field:"concurrency",message:"建址并发上限不能超过每批补充数量",invalid:true};
          return count;
        },
        fields:[
          {key:"enabled",label:"自动补充",inputKind:"select",options:["true","false"],optionLabels:{true:"开启",false:"关闭"},current:String(current.enabled),showDiff:true,help:`现在${current.enabled?"开启":"关闭"}`,explain:"库存低时自动补地址。"},
          ...NUMBERS.map(([key,label,what,hint,min,max])=>({key,label,inputKind:"number" as const,current:String(current[key]),min,max,step:1,showDiff:true,required:true,help:`现在 ${current[key].toLocaleString("en-US")} 个`,explain:`${what}。${hint}。用户看不到，只影响地址库存。`})),
        ]},
      run:async(reason,_value,form)=>{
        if(!owns() || !useAdminAuth.getState().session?.authorities.includes("finance_d1_channel_manage"))throw new Error("登录身份或权限已变化，请重新打开页面");
        const selected=parsePoolPolicy({enabled:form?.enabled==="true",target:Number(form?.target),lowWatermark:Number(form?.lowWatermark),batchSize:Number(form?.batchSize),concurrency:Number(form?.concurrency),version:current.version});
        setBusy(true);
        try{const next=parsePoolPolicy(await financeAdminRequest<unknown>("/cregis/addresses/policy",{method:"POST",body:JSON.stringify({...selected,reason}),idempotencyPrefix:"cregis-pool-policy"}));
          if(owns())setSaved(next);}
        catch(e){if(owns())void refresh(true);throw e;}
        finally{if(owns())setBusy(false);onChanged?.();}
      }});
  };
  const block=loading?"正在加载最新数据":busy?"正在提交":!saved?"地址池配置没读到，刷新后再试":d1PendingObjectReason("/cregis/addresses/policy");
  return <Panel icon={MapPin} tone="role-4" title="专属充值地址 · 库存与自动补充"
    explain={`首次进入充值页时分配专属地址，后续重复使用。BEP20、ERC20 与 TRC20 分别计算库存，共用以下补充目标；TRC20 通道暂未开放，不能手动补充。低于补充阈值后，分批补至目标库存；已分配地址不计入备用库存。保存后直接生效；收款服务限流或额度不足时延后补充。${saved?` 现在是第 ${saved.version} 版。`:""}`}
    actions={<>
      <Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden/>} loading={loading} disabled={busy} onClick={()=>void refresh()}>刷新</Button>
      {canManage && <Button size="sm" disabledReason={block} onClick={save}>调整</Button>}
    </>}>
    {loading && !saved ? <BlockState state="loading" title="正在加载地址池配置…"/>
      : !saved ? <BlockState state="error" title="地址池配置加载失败" detail={error} onRetry={()=>void refresh()}/>
        : <ConfigList label="地址池补充">
          <ConfigRow name="自动补充" what="库存低时自动补地址" when="保存后立即生效" value={<SwitchTag on={saved.enabled}>{saved.enabled?"开启":"关闭"}</SwitchTag>}/>
          {NUMBERS.map(([key,label,what,hint])=><ConfigRow key={key} name={label} what={what} when="保存后立即生效" effect={`${hint}。用户看不到，只影响地址库存`} value={`${saved[key].toLocaleString("en-US")} 个`}/>)}
        </ConfigList>}
  </Panel>;
}

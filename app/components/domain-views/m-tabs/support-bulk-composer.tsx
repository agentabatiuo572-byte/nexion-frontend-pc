"use client";
import { avatarFileHash } from "@/lib/admin/account-avatar-pending";
import { userNicknameText } from "@/lib/admin/brand-copy";

import { nexGridBrandText } from "@/lib/admin/brand-copy";
import { useEffect, useInsertionEffect, useLayoutEffect, useRef, useState } from "react";
import { useM1Resume } from "./m1-refresh";
import { BellRing } from "lucide-react";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { supportEnhancements, bulkCandidateSizes, parseBulkJob, type BulkFilters, type BulkCandidatePage, type BulkPreview, type BulkContent, type BulkJob, type BulkRecipient, type SupportProfile } from "@/lib/admin/m-support-enhancements";
import { supportClient, SupportClientError, supportStrongReminderRejection, isSupportScopeDenial, isSupportSessionExpired } from "@/lib/admin/m-support-client";
import { RETRY_EXPIRED_TEXT, createPendingMutationStore, isRetryExpired, type PendingMutationRecord } from "@/lib/admin/pending-mutation-store";
import { explicitRejectionCode, isExplicitRejection, SUPPORT_STRONG_REMINDER_NOT_ALLOWED } from "@/lib/admin/explicit-rejection";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { isSupportAccessFailure, isSupportWriteBeforeAuthFailure, refreshSupportAccess } from "@/lib/admin/support-self-session";
import { mConversationObject } from "@/lib/admin/m-shared-write-recovery";
import { Modal } from "../design-kit";
import { useNavigationLeaveGuard } from "@/lib/nav/use-leave-guard";
import { BlockState, Button, Check, Explain, Fact, Facts, Field, Fold, Input, Notice, Pager, RecordList, Select, StatusTag, Steps, Table, Td, Textarea, Th, Tr } from "@/app/components/rd";
import { visibleReasonLength } from "@/lib/admin/a2-client";
import { useReasonRule } from "@/lib/admin/use-reason-rule";
import { businessOffsetMinutes, businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { SupportContentTools, type SelectedSupportContent } from "./support-content-tools";
import { blocksNewSend, parseConversations, pendingSendCustomers } from "./m-message-journal";
import { useVerifiedRelease, VerifiedReleaseButton } from "../verified-release";
import { mFocusTarget } from "./m-release";
import { beijing } from "./m1-statistic-details";
import type { MCtx } from "./types";
import "./m-support-workbench.css";
type Stored = PendingMutationRecord & { actorId:number; payload:BulkContent; recipientIds?:string[]; recipientAssignments?:Record<string,string>; batchId?:string; readOnlyRecovery?:boolean; action?:"cancel"|"retry"; mutation?:{expectedVersion:number;reason:string} };
type ReadBulkJob = BulkJob & { readAt: string };
type FrozenBulkPreview = BulkPreview & { localExclusions: ReadonlyMap<string, string> };
type PreviewIntent = { input: Parameters<typeof supportEnhancements.bulkPreview>[0]; advance: boolean };
type UploadPending = PendingMutationRecord & { actorId: number; clientUploadId: string; hash: string; fileName: string; fileMime: string; assetExpiresAt?: number };
const uploads = createPendingMutationStore<UploadPending>({ storageKey: "nexion-support-bulk-attachment-v1", retainExpiredRecords: true, isValidRecord: r => Number.isSafeInteger(r.actorId) && typeof r.clientUploadId === "string" && typeof r.hash === "string" && typeof r.fileName === "string" && typeof r.fileMime === "string" });
const commands=createPendingMutationStore<Stored>({storageKey:"nexion-support-bulk-pending",retainExpiredRecords:true,isValidRecord:r=>Number.isSafeInteger(r.actorId)&&Boolean(r.payload?.selectionId)&&(r.payload.strongReminder===undefined||r.payload.strongReminder===true)});
const mutationLabel = (action: Stored["action"]) => action === "cancel" ? "取消未提交项" : "核对并重试失败项";
const replayFailure = (record: Stored) => {
  const why = record.replayRejection === SUPPORT_STRONG_REMINDER_NOT_ALLOWED ? "只有纯文字能设强提醒。" : displayAdminError(record.replayRejection);
  return `「${record.action ? mutationLabel(record.action) : "提交群发"}」的同号重试被拒绝。${/[。！？]$/.test(why) ? why : `${why}。`}原操作结果仍需核实。`;
};
const isBulkAccessFailure = (error: unknown) => isSupportScopeDenial(error) || isSupportSessionExpired(error) || isSupportAccessFailure(error);
const queryOnly="原操作结果仍未知，只能查询原操作，不要另发。";
const bulkUnknown="发送结果仍未知，请稍后再查询原操作。";
const firstUnknown="发送结果未知，可能已经提交。先查询原操作，不要重新群发；确认没发出再按原操作重试。";
const mutationUnknown="操作结果未知，可能已经执行。先查询原操作，不要重复操作；确认没执行再按原操作重试。";
/** 群发上的「强提醒」：带底中性标签，和 M3 单发、持续接待小窗同一形态（04 CP-38）。 */
const StrongTag=()=><span className="m-bulk-strong"><BellRing size={12} strokeWidth={1.9} aria-hidden/>强提醒</span>;
const conversationReasonText:Record<string,string>={
  // Kept for batches created before closed conversations were included (D-6); customer threads are now resumed.
  CONVERSATION_CLOSED:"原会话已结束，本次未发送（旧批次记录）。现在重新圈选会在该客户的会话中继续发送。",
  CONVERSATION_TRANSFERRED:"原会话正在转接，本次不发送。请等待接待归属确定后重新圈选。",
  CONVERSATION_ARCHIVED:"原会话已归档，本次不发送。请查看原会话并核对归档状态，恢复为可发送状态后重新圈选。",
  CONVERSATION_CONVERTED:"原会话已转工单，本次不发送。请查看原会话并继续处理关联工单。",
  CONVERSATION_NOT_WRITABLE:"原会话正在转接或不可发送，本次不发送。请查看原会话，确认有可发送会话后重新圈选。",
  SUPPORT_BULK_CONVERSATION_CHANGED:"客户会话已变化，本次不发送。请核对当前会话后重新圈选。",
};
const reasonText:Record<string,string>={...conversationReasonText,PENDING_MESSAGE:"上条消息结果未知",STOPPED:"不再维护",MAINTENANCE_STOPPED:"不再维护",NOT_CURRENT_CUSTOMER:"当前非本人客户",EXPLICITLY_EXCLUDED:"手动排除",FILTER_MISMATCH:"不符合筛选",ACTIVITY_UNKNOWN:"活动状态未知",LEVEL_UNKNOWN:"等级未知",MAINTENANCE_UNKNOWN:"维护状态未知",REGISTRATION_UNKNOWN:"注册时间未知",FINANCE_UNKNOWN:"资金来源未知",FINANCE_ERROR:"资金加载失败"};
const stateText:Record<string,string>={QUEUED:"等待执行",RUNNING:"正在执行",COMPLETED:"执行结束",CANCELLED:"已取消剩余",PENDING:"待处理",SENT:"已提交",FAILED:"失败",SKIPPED:"跳过"};
// 日期框按业务时区算当天 0 点，全站时间口径一致。
const dayStart=(v:string)=>v?new Date(Date.parse(v+"T00:00:00Z")-businessOffsetMinutes()*60000).toISOString():undefined;
const dayOf=(v:unknown)=>typeof v==="string"?new Date(Date.parse(v)+businessOffsetMinutes()*60000).toISOString().slice(0,10):"";
const recipientTone=(r:BulkRecipient)=>r.resultCertainty==="UNKNOWN"?"warn" as const:r.state==="SENT"?"ok" as const:r.state==="FAILED"?"danger" as const:r.state==="PENDING"?"progress" as const:"done" as const;
const bulkPreviewError = (error: unknown) => error instanceof SupportClientError
  && error.status === 403 && error.backendMessage === "SUPPORT_AGENT_UNAVAILABLE"
  ? "当前账号没有可用的专属客服资格，暂不能圈选群发。请联系客服主管核对接待资格，再由可接待的专属客服账号操作。"
  : error instanceof SupportClientError && error.status === 403 && error.backendMessage === "SUPPORT_SCOPE_FORBIDDEN"
  ? "你没有权限查看这位专属客服的客户名单。群发只能发给你当前本人的客户，请由对应的专属客服操作；主管可以继续查看会话。"
  : error instanceof SupportClientError && error.status === 403 && error.backendMessage === "SUPPORT_WRITE_FORBIDDEN"
  ? "当前账号的群发操作权限已失效，已清除原客户名单和选择。请由具有群发权限的专属客服操作。"
  : displayAdminError(error);
/** 首页只列本人的待核操作，不转交群发内容、理由或附件信息。 */
export function bulkPendingSummaries(actorId: number) {
  return [
    ...commands.list().filter(row => row.actorId === actorId).map(({ commandKey, createdAt, action }) =>
      ({ commandKey, createdAt, title: action ? mutationLabel(action) : "群发消息" })),
    ...uploads.list().filter(row => row.actorId === actorId).map(({ commandKey, createdAt }) =>
      ({ commandKey, createdAt, title: "上传群发图片" })),
  ];
}
export const hasBulkPending=(actorId:number)=>commands.list().some(r=>r.actorId===actorId) || uploads.list().some(r=>r.actorId===actorId);
export function SupportBulkComposer({ctx,onClose,createBlocked,workbench}:{ctx:MCtx;onClose:()=>void;createBlocked?:string;workbench?:boolean}) {
  const session=useAdminAuth(s=>s.session),epoch=useAdminAuth(s=>s.authEpoch),actorId=session?.adminId??0;
  const canWrite=session?.role==="super"||session?.role==="superadmin"||Boolean(session?.authorities.includes("service_m3_write"));
  const canSubmit=canWrite&&!createBlocked;
  const scopeKey=`${epoch}:${actorId}:${session?.role}:${session?.authorities.join(",")}`, [scopeOwner,setScopeOwner]=useState(scopeKey);
  const [historyOpen,setHistoryOpen]=useState(Boolean(createBlocked)),[previewList,setPreviewList]=useState("included");
  // 提交被明确拒绝（不是结果未知）时第 3 步画成没走成；换步或再次提交就清掉（CP-47 只用现有失败状态）。
  const [submitFailed,setSubmitFailed]=useState(false);
  // 重进后查实未发出的原因独立于第 1 步的名单加载、筛选和重试。
  const [restoredFailure,setRestoredFailure]=useState("");
  const [step,setStep]=useState(1),[filters,setFilters]=useState<BulkFilters>({}),[storedQuery,setQuery]=useState<(BulkCandidatePage & {requestKey:string})|null>(null),[selection,setSelection]=useState<FrozenBulkPreview|null>(null);
  useEffect(()=>setSubmitFailed(false),[step]);
  const [selected,setSelected]=useState<Set<string>>(new Set()),[page,setPage]=useState(1),[profiles,setProfiles]=useState<Record<string,SupportProfile>>({});
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[retry,setRetry]=useState(0),[filterDraft,setFilterDraft]=useState<BulkFilters>({});
  const [candidateError,setCandidateError]=useState("");
  const [previewUnknown,setPreviewUnknown]=useState(false),[notReceived,setNotReceived]=useState(false);
  const [previewIntent,setPreviewIntent]=useState<PreviewIntent|null>(null);
  const [previewDenied,setPreviewDenied]=useState(false),[identities,setIdentities]=useState<Record<string,{nickname:string;userNo:string}>>({});
  const [text,setText]=useState(""),[intent,setIntent]=useState<"SERVICE"|"MAINTENANCE">("SERVICE"),[choice,setChoice]=useState<SelectedSupportContent|null>(null),[reason,setReason]=useState(""),[reasonLeft,setReasonLeft]=useState(false),[ack,setAck]=useState(false);
  const [draftOwner,setDraftOwner]=useState(0);
  // 强提醒只对本次群发生效，不随文案草稿恢复。
  const [strongReminder,setStrongReminder]=useState(false);
  const [strongNotice,setStrongNotice]=useState("");
  const [image,setImage]=useState<{file:File;url:string;id:string;key:string;hash:string;assetId?:string;ttlSeconds:number|null;assetExpiresAt?:number}|null>(null),[uploading,setUploading]=useState(false),[uploadError,setUploadError]=useState("");
  const [candidatePageSize, setCandidatePageSize] = useState(10);
  const [candidatePager, setCandidatePager] = useState<{total:number;page:number;pageSize:number;scope:string}|null>(null);
  const [jobsPageSize, setJobsPageSize] = useState(10);
  const [job,setJob]=useState<ReadBulkJob|null>(null),[jobs,setJobs]=useState<ReadBulkJob[]|null>(null),[jobsPager,setJobsPager]=useState<{total:number;page:number;pageSize:number;scope:string}|null>(null),[jobsPage,setJobsPage]=useState(1),[jobsError,setJobsError]=useState("");
  const [recoveryBatchId,setRecoveryBatchId]=useState<string|null>(null),[mutationFailure,setMutationFailure]=useState("");
  const [batchReadsRequired,setBatchReadsRequired]=useState<Record<string,{after:number;reason:string}>>({});
  const [recipientPager, setRecipientPager] = useState<{total:number;page:number;pageSize:number;batchId:string;scope:string}|null>(null);
  const [recipientsLoading, setRecipientsLoading] = useState(false);
  const [recipientsError, setRecipientsError] = useState<{ message: string; retry: () => void } | null>(null);
  const [recipientPageSize, setRecipientPageSize] = useState(10);
  const [recipients,setRecipients]=useState<BulkRecipient[]|null>(null),[recipientPage,setRecipientPage]=useState(1),[resultRetry,setResultRetry]=useState(0),[jobsRetry,setJobsRetry]=useState(0),[resultError,setResultError]=useState("");
  const [pending,setPending]=useState<Stored|null>(null),[mutationAction,setMutationAction]=useState<"cancel"|"retry"|null>(null),[mutationReason,setMutationReason]=useState("");
  const verifiedRelease = useVerifiedRelease(ctx.toast);
  // 「核实后解除」在同一个群发框里换成解除内容（PG-38），群发内容收起但不卸下；只认还在待核实的那条原操作。
  const releaseView=pending?.replayRejection?verifiedRelease.inline:null,releaseOpen=Boolean(releaseView),releaseVerified=releaseView?.verified??false;
  const [releaseEscHint,setReleaseEscHint]=useState(false);
  const releaseFrom=useRef<HTMLElement|null>(null),releaseBox=useRef<HTMLElement>(null),wasReleasing=useRef(false);
  const generation=useRef(0),stamp=useRef("");stamp.current=`${scopeKey}:${generation.current}`;
  const resultReadSequence=useRef(0),recipientsScope=useRef<string|null>(null);
  const queryKey=JSON.stringify([scopeKey,filters,page,candidatePageSize]),requestKey=useRef(queryKey);requestKey.current=queryKey;
  const query=storedQuery?.requestKey===queryKey?storedQuery:null;
  const imageRef=useRef(image);imageRef.current=image;
  const imageSelection=useRef(0);
  const composerRef=useRef<HTMLTextAreaElement>(null);
  // 在编写内容里选模板、知识库、商品、链接时，同一个框里换成选择面板（PG-38），编写区收起但不卸下：草稿和输入框的光标位置都留着。
  const [picking,setPicking]=useState(false);
  // 面板开着时，群发框的 ×、「取消」先收起面板回到编写内容（F01）。
  const closePicker=useRef<(()=>void)|null>(null);
  // 离开会丢的：名单、推荐、图片、理由。文案和用途存在本标签页（nexion-bulk-draft），关了还在；原操作待确认、已在看结果时没有要丢的。
  const lost=pending||step===4?[]:[...(selected.size||selection?["已选客户"]:[]),...(choice?[choice.kind==="SKU"?"推荐商品":"页面链接"]:[]),...(image?["图片"]:[]),...(strongReminder?["强提醒勾选"]:[]),...(reason.trim()?["操作理由"]:[])];
  // 有要丢的内容时先在同一个框里问（OP-29；框上不再叠框，PG-38）：继续编辑、放弃改动，或走原来的提交路径「提交群发后继续」。
  const [leaving,setLeaving]=useState<{action:string;then:()=>void;cancel?:()=>void;returnTo:()=>HTMLElement|null}|null>(null);
  const asking=lost.length?leaving:null;
  const stayButton=useRef<HTMLButtonElement>(null),submitButton=useRef<HTMLButtonElement>(null),cancelButton=useRef<HTMLButtonElement>(null),reasonRef=useRef<HTMLTextAreaElement>(null),wasAsking=useRef<typeof asking>(null);
  // 内容不全时不能进第 3 步；「下一步：确认名单」和离开提示的「提交群发后继续」用同一个原因。
  // 与 SupportHumanMessageService 的 Java String.trim() 一致，保留不换行空格。
  const content=text.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g,"");
  const contentBlocked=workbench && createBlocked ? createBlocked : content.length>2000?"发送文案最多 2,000 字，请删减后再继续":uploading?"图片正在上传，上传完再继续":uploads.list().some(r=>r.actorId===actorId)?"先核对原图片上传结果":(image?!image.assetId:!content)?(image?"先上传图片":"先写发送内容"):undefined;
  // 「提交群发后继续」不直接发送：第 2 步内容齐了先进第 3 步确认，第 3 步回到确认；名单还没确定或内容不全时不能点（OP-29）。
  const selectionExpired=Boolean(selection&&Date.parse(selection.expiresAt)<=Date.now());
  const leaveSubmitBlocked=step===1?"名单还没确定":selectionExpired?"名单已过期，请返回选人重新核对":contentBlocked;
  // 选了「提交群发后继续」时记下原来的离开动作，提交成功拿到批次才做；没做成就作废。
  const afterSubmit=useRef<{then:()=>void;cancel?:()=>void;returnTo:()=>HTMLElement|null;submitted?:boolean}|null>(null);
  useNavigationLeaveGuard(scopeOwner===scopeKey&&(lost.length>0||busy||uploading), ({resume,cancel,intent}) => {
    const from=document.activeElement;
    setLeaving({action:intent==="refresh"?"放弃改动并刷新":"放弃改动并离开",then:()=>{onClose();resume();},cancel,returnTo:()=>from instanceof HTMLElement&&from.isConnected?from:cancelButton.current});
    afterSubmit.current?.cancel?.();
    afterSubmit.current=null;
  }, {allowOverModal:()=>!asking&&!busy&&!uploading&&!releaseView});
  // 下一次画完后焦点要去的地方（按顺序取第一个看得见、能用的）。
  const focusNext=useRef<(()=>(HTMLElement|null)[])|null>(null);
  // 问的时候焦点落在「提交群发后继续」，现在不能提交时落在「继续编辑」；继续编辑后回到点的那个按钮（CP-69、OP-46）。
  useLayoutEffect(()=>{const before=wasAsking.current;wasAsking.current=asking;if(asking&&!before)(leaveSubmitBlocked?stayButton:submitButton).current?.focus();else if(!asking&&before)before.returnTo()?.focus();},[asking]);
  useLayoutEffect(()=>{const want=focusNext.current;if(!want)return;focusNext.current=null;mFocusTarget(...want())?.focus();});
  // 提交成功（拿到批次）才做原来的离开：关群发框或打开所选批次。第 3 步返回、取消、提交失败或结果未知时作废，留在群发框（OP-29）。
  useLayoutEffect(()=>{const next=afterSubmit.current;if(!next)return;
    if(step===4&&job&&!pending&&next.submitted){afterSubmit.current=null;focusNext.current=()=>[next.returnTo(),cancelButton.current];ctx.toast(strongNotice||"已提交群发，结果在「圈选群发 › 已提交批次」查看。",strongNotice?"warn":"success");next.then();return;}
    if(step!==3||submitFailed||(pending&&!busy)){next.cancel?.();afterSubmit.current=null;}
  },[step,job,pending,busy,submitFailed,strongNotice]);
  // 问的时候按 Esc 就是继续编辑（框填过内容时弹窗自己不接 Esc）；开着「提交群发后继续」的原因气泡时先交给气泡（CP-66）。
  const cancelLeave=()=>{asking?.cancel?.();setLeaving(null);};
  useEffect(()=>{if(!asking)return;const esc=(event:KeyboardEvent)=>{if(event.key!=="Escape"||event.isComposing||document.querySelector('[data-radix-popper-content-wrapper] > :not([data-state="closed"])'))return;event.preventDefault();event.stopPropagation();cancelLeave();};window.addEventListener("keydown",esc,true);return()=>window.removeEventListener("keydown",esc,true);},[asking]);
  // 解除内容打开时焦点进这块；取消回到点的「核实后解除」，解除后那个按钮不在了，交给「取消」（OP-46）。
  useLayoutEffect(()=>{const before=wasReleasing.current;wasReleasing.current=releaseOpen;if(releaseOpen&&!before)releaseBox.current?.focus();else if(!releaseOpen&&before)mFocusTarget(releaseFrom.current,cancelButton.current)?.focus();},[releaseOpen]);
  // 原操作已不在待核实（换了身份、查到了结论）就收起解除内容，不留着旧的。
  const releaseAsked=Boolean(verifiedRelease.inline),releasable=Boolean(pending?.replayRejection);
  useEffect(()=>{if(releaseAsked&&!releasable)verifiedRelease.inline?.cancel();},[releaseAsked,releasable]);
  // 没勾选时 Esc 回到原位置；勾选后 Esc 不关（OP-46）。上面开着按钮提示这类浮层时先交给它（CP-66）。
  useEffect(()=>{if(!releaseView)return;const back=releaseView.cancel,esc=(event:KeyboardEvent)=>{if(event.key!=="Escape"||event.isComposing||document.querySelector('[data-radix-popper-content-wrapper] > :not([data-state="closed"])'))return;event.preventDefault();event.stopPropagation();
    // 勾选了核实就算填过（OP-46）：Esc 不返回，提示留在解除视图里；没勾时 Esc 返回群发内容。
    if(releaseVerified){setReleaseEscHint(true);return;}back();};window.addEventListener("keydown",esc,true);return()=>window.removeEventListener("keydown",esc,true);},[releaseOpen,releaseVerified]);
  useEffect(()=>{setReleaseEscHint(false);},[releaseOpen,releaseVerified]);
  const fileRef=useRef<HTMLInputElement>(null);
  useEffect(() => {
    const handle = (event: Event) => {
      const { customerId, conversationNo, cleared } = (event as CustomEvent<{ customerId?: string; conversationNo?: string; cleared?: { assignmentId?: string } }>).detail ?? {};
      if (!customerId && conversationNo) return;
      const assignmentId = cleared?.assignmentId;
      if (assignmentId === "") return;
      let activeRecordAffected = false;
      for (const record of commands.list()) {
        if (record.actorId !== actorId || customerId && record.recipientIds && !record.recipientIds.includes(customerId)) continue;
        const original = customerId && record.recipientAssignments?.[customerId];
        if (assignmentId && original && original !== assignmentId) continue;
        commands.remember(record.fingerprint, record.commandKey, { ...record, readOnlyRecovery: true });
        if (record.commandKey === pending?.commandKey) activeRecordAffected = true;
      }
      if (customerId) {
        const frozen = selection?.customers.find(row => row.id === customerId);
        const affected = selection ? frozen && (!assignmentId || frozen.expectedAssignmentId === assignmentId) : !pending && selected.has(customerId);
        setRetry(value => value + 1);
        setProfiles(old => { const next = { ...old }; delete next[customerId]; return next; });
        setIdentities(old => { const next = { ...old }; delete next[customerId]; return next; });
        if (!activeRecordAffected && !affected) return;
      }
      generation.current++;
      stamp.current = `${scopeKey}:${generation.current}`;
      try { sessionStorage.removeItem(`nexion-bulk-draft:${actorId}`); } catch { /* The editor is cleared below. */ }
      setDraftOwner(0); setPending(null); setSelected(new Set()); setIdentities({}); setProfiles({});
      setSelection(null); setQuery(null); setText(""); setChoice(null); setJob(null); setRecipients(null); onClose();
    };
    window.addEventListener("support-scope-invalidated", handle);
    window.addEventListener("m3-assignment-invalidated", handle);
    return () => {
      window.removeEventListener("support-scope-invalidated", handle);
      window.removeEventListener("m3-assignment-invalidated", handle);
    };
  }, [actorId, scopeKey, selected, selection, pending, onClose]);
  useEffect(()=>{if(scopeOwner===scopeKey)return;setScopeOwner(scopeKey);setStrongReminder(false);setStrongNotice("");setPreviewIntent(null);setSelected(new Set());setIdentities({});setProfiles({});setSelection(null);setQuery(null);setJob(null);setRecoveryBatchId(null);setMutationFailure("");setBatchReadsRequired({});setRecipients(null);setJobs(null);setPending(null);setStep(1);setBusy(false);setUploading(false);setFilters({});setFilterDraft({});setPage(1);setChoice(null);setReason("");setAck(false);setUploadError("");imageSelection.current++;if(imageRef.current)URL.revokeObjectURL(imageRef.current.url);setImage(null);},[scopeKey]);
  const restoredScope = useRef<string | null>(null);
  useEffect(()=>{
    if (restoredScope.current === scopeKey) return;
    restoredScope.current = scopeKey;
    setRestoredFailure("");setError("");setNotReceived(false);
    const old=commands.list().find(r=>r.actorId===actorId);
    if(!old)return;
    setPending(old);
    if(old.replayRejection&&old.batchId&&old.action){
      setRecoveryBatchId(old.batchId);setMutationFailure(replayFailure(old));setStep(4);
    }else{
      setStep(3);setError(old.replayRejection ? replayFailure(old) : isRetryExpired(old) ? RETRY_EXPIRED_TEXT : old.readOnlyRecovery ? queryOnly : "原操作结果仍未知，请先查询原操作，不要另发。");
    }
  },[scopeKey]);
  useEffect(()=>{if(!actorId)return;try{const saved=JSON.parse(sessionStorage.getItem(`nexion-bulk-draft:${actorId}`)??"{}");setText(typeof saved.text==="string"?saved.text:"");setIntent(saved.intent==="MAINTENANCE"?"MAINTENANCE":"SERVICE");}catch{setError("群发草稿暂不能恢复，请在本页核对。");}setDraftOwner(actorId);},[actorId,epoch]);
  useEffect(()=>{if(!actorId||draftOwner!==actorId)return;try{sessionStorage.setItem(`nexion-bulk-draft:${actorId}`,JSON.stringify({text,intent}));}catch{setError("群发草稿无法保存在浏览器里，请在本页一次完成。");}},[actorId,draftOwner,text,intent]);
  // Activity 隐藏会断开普通 effect，但不会卸下 insertion effect。只在真正卸载时释放图片、作废在途工作。
  useInsertionEffect(() => () => {
    stamp.current = `unmounted:${++generation.current}`;
    imageSelection.current++;
    if (imageRef.current) URL.revokeObjectURL(imageRef.current.url);
    imageRef.current = null;
  }, []);
  const closeForAccessFailure = (error: unknown) => {
    onClose();
    refreshSupportAccess(error);
  };
  useEffect(()=>{
    if(!canSubmit)return;
    const controller=new AbortController(),saved=queryKey,owner=stamp.current;setQuery(null);setCandidateError("");setPreviewDenied(false);
    supportEnhancements.bulkCandidates(filters,page,controller.signal,candidatePageSize).then(v=>{
      if(controller.signal.aborted||saved!==requestKey.current||owner!==stamp.current)return;
      if(v.actorId!==actorId)throw new SupportClientError(403,403,"SUPPORT_SCOPE_FORBIDDEN");
      const lastPage=Math.max(1,Math.ceil(v.total/v.pageSize));
      if(page>lastPage){setPage(lastPage);return;}
      setCandidatePager({total:v.total,page:v.pageNum,pageSize:v.pageSize,scope:scopeKey});
      setQuery({...v,requestKey:saved});
      setIdentities(old=>({...old,...Object.fromEntries(v.records.map(c=>[c.id,{nickname:c.nickname,userNo:c.userNo}]))}));
    }).catch(e=>{
      if(controller.signal.aborted||saved!==requestKey.current||owner!==stamp.current)return;
      if(isBulkAccessFailure(e)){
        setPreviewDenied(true);setSelected(new Set());setIdentities({});setProfiles({});setSelection(null);
        refreshSupportAccess(e);
      }
      setCandidatePager(null);
      setCandidateError(bulkPreviewError(e));
    });
    return()=>controller.abort();
  },[filters,page,candidatePageSize,retry,scopeKey,canSubmit]);
  useEffect(() => { window.dispatchEvent(new Event("m1-pending-changed")); }, [pending]);
  const reasonRule=useReasonRule(step>=3&&!pending);
  const moreCount=(["level","currency","registeredFrom","registeredTo","activityFrom","activityTo","depositMin","depositMax","withdrawalMin","withdrawalMax"] as const).filter(key=>filters[key]!==undefined&&filters[key]!=="").length+(filters.tagIds?.length?1:0)+(filters.includeUnknown?1:0);
  const pageRows=query?.records??[];
  useEffect(()=>{
    if(!query)return;const controller=new AbortController(),owner=stamp.current;
    Promise.allSettled(pageRows.map(c=>supportEnhancements.profile(c.id,controller.signal))).then(results=>{if(controller.signal.aborted||owner!==stamp.current)return;setProfiles(old=>{const next={...old};results.forEach((r,i)=>{if(r.status==="fulfilled")next[pageRows[i].id]=r.value;else delete next[pageRows[i].id];});return next;});});
    return()=>controller.abort();
  },[query,scopeKey]);
  useEffect(()=>{
    const controller=new AbortController(),owner=stamp.current;setJobs(null);setJobsError("");
    supportEnhancements.bulkJobs(jobsPage,controller.signal,jobsPageSize).then(p=>{if(!controller.signal.aborted&&owner===stamp.current){const readAt=new Date().toISOString();setJobs(p.records.map(row=>({...row,readAt})));setJobsPager({total:p.total,page:jobsPage,pageSize:jobsPageSize,scope:scopeKey});}}).catch(e=>{
      if(controller.signal.aborted||owner!==stamp.current)return;
      setJobsPager(null);
      if(isBulkAccessFailure(e))refreshSupportAccess(e);
      setJobsError(displayAdminReadError(e));
    });
    return()=>controller.abort();
  },[jobsPage,jobsPageSize,resultRetry,jobsRetry,scopeKey]);
  const resultBatchId=recoveryBatchId??job?.batchId;
  useM1Resume(() => {
    if (!workbench || busy) return;
    setNotReceived(false); setAck(false); setMutationAction(null);
    if (step === 3 && !pending && selection) void refreshPreview(selection);
    if (job) setBatchReadsRequired(current => ({ ...current, [job.batchId]: {
      after: resultReadSequence.current, reason: "正在读取批次最新状态",
    } }));
  });
  const batchReadBlock=job ? batchReadsRequired[job.batchId]?.reason : undefined;
  useEffect(()=>{
    if(!resultBatchId)return;const controller=new AbortController(),owner=stamp.current;let timer:ReturnType<typeof setTimeout>|undefined;
    const recipientKey=JSON.stringify([scopeKey,resultBatchId,recipientPage,recipientPageSize]);
    let keepRecipients=batchReadsRequired[resultBatchId]!==undefined&&recipientsScope.current===recipientKey;
    const read=async(onlyRecipients=false)=>{
      if(controller.signal.aborted||owner!==stamp.current)return;
      const resumePolling=onlyRecipients && timer!==undefined;
      if(timer)clearTimeout(timer);
      timer=undefined;
      const sequence=++resultReadSequence.current;
      setRecipientsLoading(true); setRecipientsError(null);
      const [batch,items]=await Promise.allSettled([
        onlyRecipients ? null : supportEnhancements.bulkJob(resultBatchId,controller.signal).then(row => ({ ...row, readAt: new Date().toISOString() })),
        supportEnhancements.bulkRecipients(resultBatchId,recipientPage,controller.signal,recipientPageSize),
      ]);
      if(controller.signal.aborted||owner!==stamp.current)return;
      setRecipientsLoading(false);
      // 两次读取各自按当时的权限查。同轮有拒绝就丢弃整份结果，批次编号只保留给只读刷新。
      const denials = [batch, items].filter((result): result is PromiseRejectedResult =>
        result.status === "rejected" && isBulkAccessFailure(result.reason));
      if(denials.length){
        keepRecipients=false;
        recipientsScope.current=null;
        setJob(null);setRecoveryBatchId(resultBatchId);
        setRecipients(null);setRecipientPager(null);
        setMutationAction(null);setMutationReason("");
        setResultError("没有查看这个批次的权限。");
        refreshSupportAccess(denials.find(result => isSupportSessionExpired(result.reason))?.reason ?? denials[0].reason);
        return;
      }
      const currentBatch=batch.status==="fulfilled"&&batch.value?.batchId===resultBatchId?batch.value:null;
      if(onlyRecipients){
        if(resumePolling)timer=setTimeout(()=>void read(),3000);
      }else if(currentBatch){
        setResultError("");
        setJob(currentBatch);
        setBatchReadsRequired(current=>{
          // An in-flight read started before the refusal cannot unlock this batch.
          const block=current[resultBatchId];
          if(!block||sequence<=block.after)return current;
          const next={...current};
          delete next[resultBatchId];
          return next;
        });
        if(["QUEUED","RUNNING"].includes(currentBatch.state))timer=setTimeout(()=>void read(),3000);
      }else{
        setResultError(batch.status==="rejected"?displayAdminReadError(batch.reason):"批次资料与当前查询不一致，请重试。");
        setBatchReadsRequired(current=>({...current,[resultBatchId]:{
          after:sequence,reason:"批次最新状态读取失败，当前显示上次核对值。请刷新原批次后再操作。",
        }}));
      }
      if(items.status==="fulfilled"){
        recipientsScope.current=recipientKey;
        setRecipients(items.value.records);setRecipientPager({total:items.value.total,page:recipientPage,pageSize:recipientPageSize,batchId:resultBatchId,scope:scopeKey});
      }else{
        // 暂时读失败且批次可见范围没变时，才沿用已有逐客行。
        if(!keepRecipients||currentBatch?.contentRestricted)setRecipients(null);
        setRecipientPager(null);
        setRecipientsError({message:displayAdminReadError(items.reason),retry:()=>void read(true)});
      }
      if(currentBatch)keepRecipients=false;
    };
    if(!keepRecipients)setRecipients(null);
    void read();return()=>{controller.abort();if(timer)clearTimeout(timer);};
  },[resultBatchId,recipientPage,recipientPageSize,resultRetry,scopeKey]);
  // 逐客结果只给客户编号，名字用已有资料，缺的按这一页去读。
  useEffect(()=>{
    const missing=(recipients??[]).map(r=>r.customerId).filter(id=>!identities[id]);if(!missing.length)return;
    const controller=new AbortController(),owner=stamp.current;
    Promise.allSettled(missing.map(id=>supportEnhancements.profile(id,controller.signal))).then(results=>{if(controller.signal.aborted||owner!==stamp.current)return;setIdentities(old=>{const next={...old};results.forEach((r,i)=>{const data=r.status==="fulfilled"?r.value.identity.data:null;if(data?.userNo)next[missing[i]]={nickname:String(data.nickname??"客户"),userNo:String(data.userNo)};});return next;});});
    return()=>controller.abort();
  },[recipients,scopeKey]);
  const setFilter=(key:keyof BulkFilters,value:unknown)=>setFilterDraft(f=>({...f,[key]:value===""?undefined:value}));
  const levels=[...new Set(Object.values(profiles).flatMap(p=>typeof p.identity.data?.level==="string"?[p.identity.data.level]:[]))];
  const currencies=[...new Set(Object.values(profiles).flatMap(p=>Array.isArray(p.finance.data?.byCurrency)?p.finance.data.byCurrency.map((v:Record<string,unknown>)=>v.currency).filter((v):v is string=>typeof v==="string"):[]))];
  const insert=(value:string)=>{const start=composerRef.current?.selectionStart??text.length,end=composerRef.current?.selectionEnd??start;setText(text.slice(0,start)+value+text.slice(end));requestAnimationFrame(()=>{composerRef.current?.focus();composerRef.current?.setSelectionRange(start+value.length,start+value.length);});};
  function readRecipientLocks() {
    const conversations = parseConversations(ctx.pget("I.session.convos"));
    const messages = pendingSendCustomers(actorId, conversations);
    const lockedObjects = new Set(ctx.sharedWriteRecoveries().flatMap(entry => entry.failed ? [] : entry.objects));
    const shared = new Map<string, string>();
    for (const row of conversations) {
      // Bulk delivery can reply in an advisor thread or resume a human thread for this recipient.
      if (!row.customerId || row.type === "ai" || shared.has(row.customerId)) continue;
      const object = mConversationObject(row.id);
      const block = lockedObjects.has(object) ? ctx.sharedWriteBlockReason(object) : undefined;
      if (block) shared.set(row.customerId, block);
    }
    const reason = (id: string) => shared.get(id) ?? (blocksNewSend(messages, id) ? reasonText.PENDING_MESSAGE : undefined);
    const forRecipients = (ids?: readonly string[]) => ids
      ? ids.map(reason).find(Boolean)
      : shared.values().next().value ?? (messages.size ? reasonText.PENDING_MESSAGE : undefined);
    return { shared, reason, forRecipients };
  }

  const candidateLocks = readRecipientLocks();
  const retryRecipientBlock = pending && !pending.action ? candidateLocks.forRecipients(pending.recipientIds) : undefined;
  const candidateRows = pageRows.map(row => ({
    ...row, block: row.reason ? reasonText[row.reason] ?? "不符合当前范围" : candidateLocks.reason(row.id),
  }));
  const selectableCount = query && query.total <= query.pageSize
    ? candidateRows.filter(row => !row.block).length : query?.selectableCount ?? 0;

  function refreshPreview(previous: BulkPreview) {
    const customerIds = [...previous.customers, ...previous.excluded].map(c => c.id);
    return generatePreview({ input: { filters: { ...filters, keyword: undefined }, customerIds, excludedIds: [], selectionMode: "CROSS_PAGE" }, advance: true }, previous);
  }
  async function generatePreview(intent: PreviewIntent, previous?: BulkPreview) {
    if (busy || previewDenied || pending) return;
    const saved = stamp.current;
    setBusy(true); setError(""); setRestoredFailure(""); setAck(false); setPreviewUnknown(false);
    if (!previous) { setSelection(null); setPreviewIntent(intent); }
    let previewRequested = false;
    try {
      const current = await supportEnhancements.bulkCandidates(intent.input.filters, 1);
      if (current.actorId !== actorId) throw new SupportClientError(403, 403, "SUPPORT_SCOPE_FORBIDDEN");
      if (saved !== stamp.current) return;
      // Freeze exclusions on the server: creation only accepts the immutable selectionId.
      const locks = readRecipientLocks();
      const blocked = intent.advance ? new Map<string, string>() : locks.shared;
      if (intent.advance) {
        for (const id of intent.input.customerIds) {
          const reason = locks.reason(id);
          if (reason) blocked.set(id, reason);
        }
      }
      const excludedIds = [...new Set([...intent.input.excludedIds, ...blocked.keys()])];
      previewRequested = true;
      const next = await supportEnhancements.bulkPreview({ ...intent.input, excludedIds });
      if (saved !== stamp.current) return;
      if (next.actorId !== actorId) throw new SupportClientError(403, 403, "SUPPORT_SCOPE_FORBIDDEN");
      setPreviewIntent(null);
      setIdentities(old => ({ ...old, ...Object.fromEntries(next.customers.filter(c => c.userNo).map(c => [c.id, { nickname: c.nickname ?? "客户", userNo: c.userNo! }])) }));
      if (!intent.advance) {
        const currentLocks = readRecipientLocks();
        const available = next.customers.filter(c => !currentLocks.reason(c.id)).map(c => c.id);
        setSelected(old => new Set([...old, ...available]));
        return;
      }
      setSelection({ ...next, localExclusions: blocked });
      if (!next.count) setStep(1);
      if (!next.count) { setError("所选客户均被排除，请核对名单。已保留选择，可逐项移除或清空。"); return; }
      setStep(previous ? 3 : 2);
    } catch (e) {
      if (saved !== stamp.current) return;
      if (isBulkAccessFailure(e)) { closeForAccessFailure(e); return; }
      if (previous) { setSelection(null); setStep(1); setPreviewIntent(intent); }
      setError(bulkPreviewError(e)); setPreviewUnknown(previewRequested);
    } finally { if (saved === stamp.current) setBusy(false); }
  }
  async function selectAll() {
    if (!query) return;
    await generatePreview({ input: { filters: { ...filters }, customerIds: [], excludedIds: [], selectionMode: "ALL_FILTERED" }, advance: false });
  }
  async function freeze() {
    if (!selected.size) return;
    await generatePreview({ input: { filters: { ...filters, keyword: undefined }, customerIds: [...selected], excludedIds: [], selectionMode: "CROSS_PAGE" }, advance: true });
  }
  async function chooseFile(file?: File) {
    if (!file || busy || uploading) return;
    const chosen = ++imageSelection.current, saved = stamp.current; setUploadError("");
    try {
      const original = uploads.list().find(r => r.actorId === actorId);
      if (original && (isRetryExpired(original) || original.assetExpiresAt === undefined || Date.now() >= original.assetExpiresAt)) throw new Error("原图片上传已超过图片有效期或 24 小时，不能重新上传；请联系管理员核对。");
      const policy = await supportClient.attachmentPolicy();
      if (saved !== stamp.current || chosen !== imageSelection.current) return;
      if (!policy.available || !policy.allowedMimeTypes.includes(file.type as "image/png" | "image/jpeg") || policy.maxBytes !== null && file.size > policy.maxBytes) throw new Error("请选择符合当前格式及大小要求的图片。");
      const decoded = await createImageBitmap(file); const pixels = decoded.width * decoded.height; decoded.close();
      if (policy.maxPixels !== null && pixels > policy.maxPixels) throw new Error("图片像素超过当前上限。");
      const hash = await avatarFileHash(file);
      if (saved !== stamp.current || chosen !== imageSelection.current) return;
      if (original && (original.hash !== hash || original.fileMime !== file.type)) throw new Error("原上传结果未知，请选择第一次上传的同一张图片，不能换图重发。");
      const exactFile = original ? new File([file], original.fileName, { type: original.fileMime }) : file;
      if (imageRef.current) URL.revokeObjectURL(imageRef.current.url); setChoice(null);
      setStrongReminder(false);
      setImage({ file: exactFile, url: URL.createObjectURL(exactFile), id: original?.clientUploadId ?? crypto.randomUUID(), key: original?.commandKey ?? crypto.randomUUID(), hash, ttlSeconds: policy.ttlSeconds, assetExpiresAt: original?.assetExpiresAt });
    } catch (e) {
      if (saved !== stamp.current || chosen !== imageSelection.current) return;
      if (isBulkAccessFailure(e)) closeForAccessFailure(e);
      else setUploadError(e instanceof Error && /^(原|图片|请选择)/.test(e.message) ? e.message : displayAdminError(e));
    }
  }
  async function upload() {
    if (!image || uploading || image.assetId) return;
    const saved = stamp.current, current = image, fingerprint = `bulk-attachment:${actorId}`;
    const old = uploads.list().find(r => r.actorId === actorId);
    if (old && (old.commandKey !== current.key || isRetryExpired(old) || old.assetExpiresAt === undefined || Date.now() >= old.assetExpiresAt)) { setUploadError("原上传结果仍未知或图片已过有效期，不能另外上传；请联系管理员核对。"); return; }
    if (!old && current.ttlSeconds === null) { setUploadError("图片有效期没读到，请重读发送规则后再上传。"); return; }
    const assetExpiresAt = old?.assetExpiresAt ?? Date.now() + current.ttlSeconds! * 1000;
    uploads.remember(fingerprint, current.key, { actorId, clientUploadId: current.id, hash: current.hash, fileName: current.file.name, fileMime: current.file.type, assetExpiresAt });
    if (!uploads.isDurablyStored(fingerprint, current.key)) { if (!old) uploads.forget(fingerprint, current.key); setUploadError(old ? "浏览器没能记下这次操作，这次没有发出；之前那次上传结果仍未知，允许本站保存数据后，用同一张图片重试。" : "浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。"); return; }
    setUploading(true); setUploadError("");
    try {
      const asset = await supportEnhancements.bulkUpload(current.file, current.id, current.key);
      if (saved !== stamp.current || imageRef.current?.id !== current.id) return;
      uploads.forget(fingerprint, current.key); setImage({ ...current, assetId: asset.assetId, assetExpiresAt });
    } catch (e) {
      if (saved !== stamp.current) return;
      if (!old && (isExplicitRejection(e) || isSupportWriteBeforeAuthFailure(e))) uploads.forget(fingerprint, current.key);
      if (isBulkAccessFailure(e)) closeForAccessFailure(e);
      else setUploadError("图片上传结果未知，原图片已保留。" + displayAdminError(e));
    }
    finally { if (saved === stamp.current) setUploading(false); }
  }
  const kind=image?"IMAGE":choice?.kind??"TEXT";
  const strongBlocked=kind!=="TEXT", strongOn=strongReminder&&!strongBlocked;
  const input:BulkContent|undefined=selection?{selectionId:selection.selectionId,intent,kind,content,skuId:choice?.kind==="SKU"?choice.skuId:undefined,linkTarget:choice?.kind==="LINK"?choice.linkTarget:undefined,assetId:image?.assetId,reason:reason.trim(),...(strongOn&&{strongReminder:true})}:undefined;
  const ready=Boolean(!contentBlocked&&input&&selection?.count&&Date.parse(selection.expiresAt)>Date.now()&&reasonRule.ok(reason)&&ack&&(!image||image.assetExpiresAt!==undefined&&Date.now()<image.assetExpiresAt));
  function rejectSubmission(record:Stored, reason:string, replayRefusal?: string) {
    if(replayRefusal)commands.markReplayRejected(record.fingerprint,record.commandKey,replayRefusal);
    else commands.forget(record.fingerprint,record.commandKey);
    setPending(replayRefusal ? {...record,replayRejection:replayRefusal} : null);setNotReceived(false);
    if(record.action&&record.batchId){
      const batchId=record.batchId,failedAfter=resultReadSequence.current;
      setBatchReadsRequired(current=>({...current,[batchId]:{after:failedAfter,reason:"正在读取批次最新状态"}}));
      setMutationFailure(replayRefusal ? replayFailure({...record,replayRejection:replayRefusal}) : `${mutationLabel(record.action)}失败。${reason}`);
      if(job?.batchId!==record.batchId){
        setJob(null);setRecoveryBatchId(record.batchId);setRecipientPage(1);
      }
      setError("");setResultError("");setHistoryOpen(false);setStep(4);setResultRetry(n=>n+1);
      return;
    }
    if(!record.action&&!replayRefusal&&!selection){
      setRestoredFailure(reason);
      setStep(1);
      return;
    }
    setSubmitFailed(true);setError(replayRefusal ? replayFailure({...record,replayRejection:replayRefusal}) : reason);
  }
  function releaseRejected(record: Stored) {
    const currentRecord = () => commands.list().find(row => row.commandKey === record.commandKey && row.actorId === actorId && row.replayRejection);
    verifiedRelease.ask({
      operation: record.action ? mutationLabel(record.action) : "提交群发", target: record.batchId, targetLabel: "原批次", createdAt: record.createdAt,
      getSnapshot: () => {
        const current = currentRecord();
        return current && JSON.stringify(current);
      },
      release: () => {
        commands.forget(record.fingerprint, record.commandKey);
        if (currentRecord()) return false;
        setPending(null);setMutationFailure("");setError("");setNotReceived(false);
        // 从存储恢复的原提交没有名单：解除后回到圈选，不留空的第 3 步（DP-42）。
        if (!record.action && !selection) setStep(1);
        return true;
      },
    });
  }
  const askRelease=(record:Stored)=>{releaseFrom.current=document.activeElement instanceof HTMLElement?document.activeElement:null;releaseRejected(record);};

  async function submit(recover=false,replay=false,original?:Stored){
    if(!recover&&!original&&image?.assetId&&image.assetExpiresAt!==undefined&&Date.now()>=image.assetExpiresAt){setError("图片已过有效期，请返回编写内容移除旧图并重新准备。");return;}
    if(busy||replay&&pending?.replayRejection||!recover&&!original?.action&&!ready)return;
    if (!recover && !original && selection) {
      const locks = readRecipientLocks();
      if (selection.customers.some(c => locks.reason(c.id))) {
        await refreshPreview(selection);
        return;
      }
    }
    const record=original??pending??(input?{fingerprint:`${actorId}:create`,commandKey:crypto.randomUUID(),createdAt:Date.now(),expiresAt:Date.now()+86400000,actorId,payload:input,recipientIds:selection?.customers.map(c=>c.id),recipientAssignments:selection && Object.fromEntries(selection.customers.map(c=>[c.id,c.expectedAssignmentId])) || undefined}:null);if(!record)return;
    commands.remember(record.fingerprint,record.commandKey,{actorId:record.actorId,payload:record.payload,recipientIds:record.recipientIds,recipientAssignments:record.recipientAssignments,batchId:record.batchId,action:record.action,mutation:record.mutation,readOnlyRecovery:record.readOnlyRecovery});setPending(record);if(!commands.isDurablyStored(record.fingerprint,record.commandKey)){setError(recover ? "浏览器没能记下这次操作，这次没有发出；之前发出的原操作结果仍未知，请先查询原操作。" : "浏览器没能记下这次操作，这次没有发出；请关闭无痕模式或允许本站保存数据后再试。");return;}setBusy(true);setError("");setSubmitFailed(false);const saved=stamp.current;
    const requestedStrong=!record.action&&record.payload.strongReminder===true;
    setNotReceived(false);
    let submitted=false;
    try{
      const recovered=recover?await supportClient.command(record.commandKey).catch(e=>{if(e instanceof SupportClientError&&(e.status===200?e.apiCode:e.status)===404&&e.backendMessage==="SUPPORT_COMMAND_NOT_FOUND")return null;throw e;}):null;
      if(saved!==stamp.current)return;
      if(record.replayRejection&&recovered?.status!=="SUCCEEDED"&&recovered?.status!=="FAILED"){
        (record.action ? setMutationFailure : setError)(replayFailure(record)+(recovered?"已查到原操作，仍未取得结论。":"暂时查不到原结果。"));
        return;
      }
      if(recovered&&recovered.status!=="SUCCEEDED"&&recovered.status!=="FAILED"){setError(bulkUnknown);return;}
      if(record.readOnlyRecovery&&recovered?.status!=="SUCCEEDED"&&recovered?.status!=="FAILED"){setError(queryOnly);return;}
      if(recovered?.status==="FAILED"){
        // 创建失败由服务端按本人和原键核实后返回，取消和重试没有这组字段。
        if(!record.action){
          const {businessCode,failureCode,reason}=recovered;
          if(!failureCode||businessCode==null||businessCode<400||businessCode>=500){
            setError(bulkUnknown);
            return;
          }
          if(failureCode===SUPPORT_STRONG_REMINDER_NOT_ALLOWED){
            if(requestedStrong&&businessCode===422&&reason==="NOT_TEXT"){
              rejectSubmission(record,"上次群发未发出。只有纯文字能设强提醒，请重新核对名单和内容。");
            }else setError(bulkUnknown);
            return;
          }
        }
        rejectSubmission(record,record.action?"请核对原批次的最新状态后再操作。"
          :selection?"原操作确认失败，输入已保留，请重新核对。"
          :displayAdminError(recovered.failureCode));
        return;
      }
      const block = !recovered && recover && !record.action ? readRecipientLocks().forRecipients(record.recipientIds) : undefined;
      if(recover&&!recovered&&!replay){setNotReceived(!isRetryExpired(record));setError(isRetryExpired(record)?RETRY_EXPIRED_TEXT:!canSubmit?queryOnly:block??"还没查到原结果，原名单和内容仍保留；24 小时内可以按原操作重试。");return;}
      if(!recovered&&isRetryExpired(record)){setError(RETRY_EXPIRED_TEXT);return;}
      if(!recovered&&!canSubmit){setError("原操作结果未知；这个账号没有群发资格，只能查询原操作，不能重新发送。");return;}
      if (block) { setError(block); return; }
      if(!recovered)submitted=true;
      const next=recovered?parseBulkJob(recovered.result):record.action&&record.batchId&&record.mutation?await supportEnhancements.bulkMutate(record.batchId,record.action,record.mutation,record.commandKey):await supportEnhancements.bulkCreate(record.payload,record.commandKey);
      if(saved!==stamp.current)return;
      // 批次 key 是创建键，不是取消或重试的操作号。后续刷新也不能重新推断创建结果。
      if(!record.action&&(next.actorId!==record.actorId||next.key!==record.commandKey||next.batchId!==record.payload.selectionId)){
        setError(recover?bulkUnknown:firstUnknown);
        return;
      }
      setStrongReminder(false);
      setStrongNotice(!requestedStrong||next.strongReminder===true?"":next.strongReminder===false
        ?"本批没有设成强提醒，已按普通消息提交，不会触发强提醒弹窗。"
        :"系统暂不支持群发强提醒，本批已按普通消息提交，不会触发强提醒弹窗。");
      if(!recover&&!record.action&&afterSubmit.current)afterSubmit.current.submitted=true;
      commands.forget(record.fingerprint,record.commandKey);setPending(null);setJob({...next,readAt:new Date().toISOString()});setRecoveryBatchId(null);setMutationFailure("");setStep(4);setHistoryOpen(false);setRecipientPage(1);setMutationAction(null);setMutationReason("");setResultRetry(n=>n+1);window.dispatchEvent(new Event("support-todo-changed"));
    }catch(e){
      if(saved!==stamp.current)return;
      const status = e instanceof SupportClientError ? e.status === 200 ? e.apiCode : e.status : undefined;
      // 创建、同号重试和批次变更都先提交，再读取详情。读权被拒不能证明写入未执行。
      if(status===403 && e instanceof SupportClientError && e.backendMessage==="SUPPORT_READ_FORBIDDEN"){
        const retained={...record,readOnlyRecovery:true};
        commands.remember(record.fingerprint,record.commandKey,retained);
        setPending(retained);
        setError(displayAdminReadError(e)+queryOnly);
        announcePermissionDenied({silent:true});
        return;
      }
      if(submitted ? isSupportSessionExpired(e) || status === 403 : isBulkAccessFailure(e)){
        if (submitted && status === 403) {
          if (recover) commands.markReplayRejected(record.fingerprint, record.commandKey, "ADMIN_PERMISSION_DENIED");
          else commands.forget(record.fingerprint, record.commandKey);
          setDraftOwner(0);
          setText(""); setReason(""); setMutationReason("");
          try { sessionStorage.removeItem(`nexion-bulk-draft:${actorId}`); } catch { /* The editor is cleared before closing. */ }
        } else if(submitted&&!recover&&isSupportWriteBeforeAuthFailure(e))commands.forget(record.fingerprint,record.commandKey);
        closeForAccessFailure(e);
        return;
      }
      // The create endpoint can only reject a missing attachment before queueing.
      // SUPPORT_BULK_NOT_FOUND can also come from its post-write batch readback.
      const missingAttachment = submitted && !record.action && status === 404
        && e instanceof SupportClientError && e.backendMessage === "ATTACHMENT_NOT_FOUND";
      if(submitted&&e instanceof SupportClientError&&e.backendMessage===SUPPORT_STRONG_REMINDER_NOT_ALLOWED){
        if(!requestedStrong||supportStrongReminderRejection(e)!=="NOT_TEXT"){
          setError(recover?bulkUnknown:firstUnknown);
          return;
        }
        // 同号重试的拒绝仅作核实依据，不能代替原操作回执。
        const retained=!recover&&input===record.payload;
        rejectSubmission(record,"本次群发未发出。只有纯文字能设强提醒，请返回修改后再提交"+(retained?" · 内容已保留":"。"),recover?SUPPORT_STRONG_REMINDER_NOT_ALLOWED:undefined);
        return;
      }
      const refusal = missingAttachment ? "ATTACHMENT_NOT_FOUND" : submitted && status !== 404 ? explicitRejectionCode(e) : undefined;
      // 批次版本冲突：读到最新版本后要重新核对，旧理由不带到新版本（OP-97）。
      if(refusal&&record.action&&status===409)setMutationReason("");
      if(refusal&&(!recover||record.action&&record.batchId||missingAttachment))rejectSubmission(record,displayAdminError(e),recover?refusal:undefined);
      else if(record.replayRejection)(record.action ? setMutationFailure : setError)(replayFailure(record)+displayAdminReadError(e));
      else if(submitted&&e instanceof Error&&e.message==="SUPPORT_BULK_RESPONSE_INVALID")setError(displayAdminReadError(e)+bulkUnknown);
      else if(!submitted)setError(displayAdminReadError(e));
      // 已发出、又不是明确拒绝：结果未知，只引导查询原操作，不引导刷新或重发（OP-91、OP-93）。
      else setError(recover?bulkUnknown:record.action?mutationUnknown:firstUnknown);
    }finally{if(saved===stamp.current)setBusy(false);}
  }
  async function mutate(){if(!job||!mutationAction||mutationBlocked||!reasonRule.ok(mutationReason)||busy||pending)return;setMutationFailure("");const payload={selectionId:"result",intent:"SERVICE" as const,kind:"TEXT" as const,content:"",reason:mutationReason.trim()};const record:Stored={fingerprint:`${actorId}:${job.batchId}:${mutationAction}`,commandKey:crypto.randomUUID(),createdAt:Date.now(),expiresAt:Date.now()+86400000,actorId,payload,batchId:job.batchId,action:mutationAction,mutation:{expectedVersion:job.version,reason:mutationReason.trim()}};commands.remember(record.fingerprint,record.commandKey,{actorId,payload,batchId:record.batchId,action:record.action,mutation:record.mutation});setPending(record);if(!commands.isDurablyStored(record.fingerprint,record.commandKey)){setError("浏览器存不下这次操作，没有提交；请允许浏览器保存网站数据后查询原操作。");return;}await submit(false,false,record);}

  const customerName=(id:string)=>identities[id]?`${userNicknameText(identities[id].nickname,undefined)} · ${identities[id].userNo}`:`系统编号 ${id}`;
  const userCode=(id:string)=>identities[id]?.userNo??`U${id.padStart(8,"0")}`;
  const listName=(id:string)=>identities[id]?userNicknameText(identities[id].nickname,undefined):`系统编号 ${id}`;
  const recipientRecords=(preview:BulkPreview)=>preview.customers.map(c=>{const p=profiles[c.id];return {
    id:c.id, value:userNicknameText(String(c.nickname??identities[c.id]?.nickname??p?.identity.data?.nickname??"客户"),p?.identity.data?.phoneMasked),
    reference:String(p?.identity.data?.userNo??userCode(c.id)),
  };});
  const excluded=(preview:FrozenBulkPreview)=>preview.excluded.length>0&&<Fold inset title="排除的客户" open={previewList === "excluded"} onOpenChange={open=>setPreviewList(open ? "excluded" : "")} summary={`${preview.excluded.length} 位`}><RecordList label="排除的客户" records={preview.excluded.map(c=>({id:c.id,value:listName(c.id),object:preview.localExclusions.get(c.id)??reasonText[c.reason]??"资料或资格不符，需核对",reference:userCode(c.id)}))}/></Fold>;
  if(scopeOwner!==scopeKey)return <Modal title="圈选客户群发" icon="users" onClose={onClose}><p role="status">正在核对当前身份…</p></Modal>;
  const dateFields=[["registeredFrom","注册起日"],["registeredTo","注册止日（不含）"],["activityFrom","活动起日"],["activityTo","活动止日（不含）"]] as const;
  const moneyFields=[["depositMin","累计充值至少"],["depositMax","累计充值至多"],["withdrawalMin","累计提现至少"],["withdrawalMax","累计提现至多"]] as const;
  const uploadPending = uploads.list().find(r => r.actorId === actorId);
  const cancelBlocked=job&&(job.actorId!==actorId?"只有发起人能操作这个批次":!canWrite?"当前账号只能查看":batchReadBlock??(!job.counts.pending?"没有未提交的客户":pending?"先查询原操作":undefined));
  // 逐客明细分页、可见范围也可能受限：只有读齐全部失败项才能断定不可重试。
  const noRetryableFailures=job && !job.counts.unknown && recipientPager?.batchId===job.batchId
    && recipientPager.scope===scopeKey && recipients?.filter(row=>row.state==="FAILED" && !row.retryable).length===job.counts.failed;
  const retryBlocked=job&&(job.actorId!==actorId?"只有发起人能操作这个批次":!canWrite?"当前账号只能查看":batchReadBlock??(!(job.counts.failed||job.counts.unknown)?"没有失败或结果未知的客户":noRetryableFailures?"没有可重试的客户":pending?"先查询原操作":undefined));
  const mutationBlocked=mutationAction==="cancel"?cancelBlocked:retryBlocked;
  // 业务阻断原因常显在按钮下（OP-126）；待查原操作由上方提示条说。
  const blockNote=(label:string,reason:string|null|undefined|false)=>reason&&reason!=="先查询原操作"?label+"："+reason:"";
  const mutationNotes=cancelBlocked&&cancelBlocked===retryBlocked?(cancelBlocked!=="先查询原操作"?[cancelBlocked]:[]):[blockNote("取消未提交项",cancelBlocked),blockNote("核对并重试失败项",retryBlocked)].filter(Boolean);
  const permissionRefused = pending?.replayRejection === "ADMIN_PERMISSION_DENIED";
  const rejectedCommand = pending?.replayRejection ? pending : null;
  // 名单读取失败时名单区自己写错误卡和「重试」（ST-34、ST-35），框顶不再重复同一句（DT-12）；名单区看不见时仍写在框顶。
  const listFailed=step===1&&canSubmit&&!historyOpen&&previewList!=="selected"&&!query&&Boolean(candidateError)&&!previewDenied;
  const notice=error||(step===1?(listFailed?"":candidateError)||restoredFailure:"");
  // 批次操作的结果未知、读回被拒写在操作理由下面，和确认按钮在同一处看得到（OP-82）。
  const formNotice=step===4&&canWrite&&Boolean(mutationAction)&&Boolean(pending?.action)&&Boolean(error);
  const leave=(action:string,then:()=>void,returnTo:()=>HTMLElement|null)=>{afterSubmit.current=null;if(!lost.length){then();return;}setLeaving({action,then,returnTo});};
  const requestClose=()=>{if(releaseView){releaseView.cancel();return;}if(asking){cancelLeave();return;}if(picking){closePicker.current?.();return;}const from=document.activeElement;leave("放弃改动并离开",onClose,()=>from instanceof HTMLElement&&from.isConnected?from:cancelButton.current);};
  // 提交群发后继续：收起提示和已提交批次，第 2 步进第 3 步（同「下一步：确认名单」），焦点落到操作理由。
  const submitThenLeave=()=>{if(!asking)return;afterSubmit.current={then:asking.then,cancel:asking.cancel,returnTo:asking.returnTo};focusNext.current=()=>[reasonRef.current];wasAsking.current=null;setLeaving(null);setHistoryOpen(false);if(step===2){setStep(3);setAck(false);setPreviewList("included");}};
  const leaveFooter=asking&&<><Button className="rd-leave-discard" variant="danger-outline" onClick={()=>{const then=asking.then;wasAsking.current=null;setLeaving(null);then();}}>{asking.action}</Button><Button ref={stayButton} onClick={cancelLeave}>继续编辑</Button><Button ref={submitButton} variant="primary" disabledReason={leaveSubmitBlocked} onClick={submitThenLeave}>提交群发后继续</Button></>;
  return <><Modal title={releaseView?"解除原操作记录":asking?"有未保存的修改":"圈选客户群发"} icon={releaseView||asking?"shield":"users"} wide busy={busy||uploading} sub={uploading?"图片正在上传，上传完再关闭":undefined} dirty={releaseView?releaseVerified:!asking&&!picking&&lost.length>0} inputScope={releaseView?"release":"compose"} onClose={requestClose} footer={releaseView?releaseView.footer:asking?leaveFooter:<div className="m-admin-toolbar"><Button ref={cancelButton} disabled={busy||uploading} disabledReason={uploading?"图片正在上传，上传完再关闭":undefined} onClick={requestClose}>{step===4?"知道了":"取消"}</Button>{!historyOpen&&<>{step>1&&step<4&&!pending&&!picking&&<Button disabled={busy} disabledReason={uploading?"图片正在上传，上传完再返回":undefined} onClick={()=>{if(step===3&&submitFailed)setError("");setStep(n=>n-1);}}>上一步</Button>}{step===1&&canSubmit&&<Button variant="primary" disabledReason={!selected.size?"先勾选客户":undefined} disabled={busy||previewDenied||Boolean(pending)} onClick={()=>void freeze()}>{busy?"核对名单…":"下一步：编写内容"}</Button>}{step===2&&!picking&&<Button variant="primary" disabledReason={contentBlocked} onClick={()=>{setStep(3);setAck(false);setPreviewList("included");}}>下一步：确认名单</Button>}{step===3&&!pending&&<Button variant="primary" disabled={busy} disabledReason={!ready&&!busy?contentBlocked??(selectionExpired?"名单已过期，请返回选人重新核对":"先勾选核对并写操作理由"):undefined} onClick={()=>void submit()}>{busy?"提交中…":"确认提交群发"}</Button>}</>}{canSubmit&&pending&&notReceived&&!isRetryExpired(pending)&&!pending.readOnlyRecovery&&!pending.replayRejection&&<Button disabled={busy} disabledReason={retryRecipientBlock} onClick={()=>void submit(true,true)}>按原操作重试</Button>}{pending&&<Button variant="primary" disabled={busy} onClick={()=>void submit(true)}>查询原操作</Button>}</div>}>
    {releaseView&&<section ref={releaseBox} className="m-bulk-release" tabIndex={-1} aria-label="解除原操作记录" onInput={e=>e.stopPropagation()}>{releaseView.body}{releaseEscHint&&<p className="rd-note" role="status">已勾选核实，按 Esc 不会返回；要返回请点「取消」。</p>}</section>}{asking&&<p>{asking.action==="放弃改动并刷新"?"刷新":"离开"}后{lost.join("、")}不会保留{content?"；文案留在这个浏览器标签页，下次打开还在":""}。</p>}{asking&&leaveSubmitBlocked&&<Notice tone="warn">现在不能提交：{leaveSubmitBlocked}。</Notice>}<div hidden={Boolean(asking||releaseView)}><div className="ui-support-workflow ui-support-contact-picker rd-stack"><Steps label="群发步骤" items={["圈选客户","编写内容","确认提交","逐客结果"].map((title,index) => ({ label: title, state: step > index + 1 ? "done" as const : step === index + 1 ? submitFailed && step === 3 ? "failed" as const : "current" as const : "todo" as const }))}/><p className="rd-sr-only" role="status">第 {step} 步：{["","圈选客户","编写内容","确认提交","逐客结果"][step]}</p>{notice&&!formNotice&&!(pending&&isRetryExpired(pending)&&notice===RETRY_EXPIRED_TEXT)&&<Notice tone={pending?"warn":"danger"}>{notice}</Notice>}{canWrite && uploadPending && !uploading && <Notice tone="warn">原图片上传结果未知。请选择同一张图片后按原操作重试；超过图片有效期或 24 小时，请联系管理员核对。</Notice>}
    <div className="m-bulk-steps rd-stack" hidden={historyOpen}>
    {previewIntent&&!pending&&<Notice tone="warn" action={<Button disabled={busy} onClick={()=>void generatePreview(previewIntent)}>{previewUnknown?"重新生成预览":"刷新原名单"}</Button>}>按上次{previewIntent.input.selectionMode==="ALL_FILTERED"?"全部筛选结果":"明确选中名单"}刷新并生成新快照，旧预览的确认作废；这会生成新的预览。</Notice>}
    {step===1&&!canSubmit&&<Notice tone="warn">{!canWrite?"当前账号只能查看群发记录，不能发起群发。":createBlocked}</Notice>}
    {step===1&&canSubmit&&<><p className="m-bulk-head">筛选 <Explain label="哪些客户能群发" content="只发送当前本人客户；两种主动群发均排除“不再维护”。选择保持原名单，新匹配客户不会自动加入。"/></p><div className="m-bulk-filters">
      <Field label="搜索昵称、手机号或用户编码">{control=><Input {...control} aria-label="搜索昵称、手机号或用户编码" value={filterDraft.keyword??""} onChange={e=>setFilter("keyword",e.target.value)}/>}</Field>
      <Field label="账户活动">{control=><Select {...control} aria-label="账户活动" value={filterDraft.accountState??""} onChange={value=>setFilter("accountState",value)} options={[{value:"",label:"全部"},{value:"ACTIVE",label:"活跃"},{value:"DORMANT",label:"沉睡"},{value:"UNKNOWN",label:"未知"}]}/>}</Field>
      <Field label="维护状态">{control=><Select {...control} aria-label="维护状态" value={filterDraft.maintenanceState??""} onChange={value=>setFilter("maintenanceState",value)} options={[{value:"",label:"全部"},{value:"ENABLED",label:"正常维护"},{value:"DUE",label:"待维护"},{value:"STOPPED",label:"不再维护（仅核对）"}]}/>}</Field>
    </div><Fold inset title="更多筛选" explain={`日期按${businessZone().label}算。`} summary={moreCount?`${moreCount} 项已生效`:"等级、币种、时间、金额、标签"}><div className="m-bulk-filters">
      <Field label="等级" explain="下拉里只有这一页客户的等级，别的等级直接输入，比如 V1。留空是全部。">{control=><><Input {...control} list="bulk-level-options" placeholder="全部已知及未知" value={filterDraft.level??""} onChange={e=>setFilter("level",e.target.value.trim())}/><datalist id="bulk-level-options">{levels.map(v=><option key={v} value={v}>{nexGridBrandText(v)}</option>)}</datalist></>}</Field>
      <Field label="币种" explain="下拉里只有这一页客户的币种，别的币种直接输入，比如 USDT。按金额筛选时必填。">{control=><><Input {...control} list="bulk-currency-options" placeholder="选择实际币种" value={filterDraft.currency??""} onChange={e=>setFilter("currency",e.target.value.trim().toUpperCase())}/><datalist id="bulk-currency-options">{currencies.map(v=><option key={v} value={v}/>)}</datalist></>}</Field>
      <Field label="自定义标签" explain="写完整的标签名，多个用逗号隔开，客户要同时有这些标签。">{control=><Input {...control} value={(filterDraft.tagIds??[]).join("，")} onChange={e=>setFilter("tagIds",e.target.value?e.target.value.split(/[,，]/).map(v=>v.trimStart()):undefined)}/>}</Field>
      {dateFields.map(([key,label])=><Field key={key} label={label}>{control=><Input {...control} type="date" value={dayOf(filterDraft[key])} onChange={e=>setFilter(key,dayStart(e.target.value))}/>}</Field>)}
      {moneyFields.map(([key,label])=><Field key={key} label={label}>{control=><Input {...control} type="number" min="0" step="any" value={filterDraft[key] as string??""} onChange={e=>setFilter(key,e.target.value)}/>}</Field>)}
    </div><Check label="明确纳入未知来源；未知不等于零金额" checked={filterDraft.includeUnknown===true} onChange={e=>setFilter("includeUnknown",e.target.checked)}/></Fold><div className="m-bulk-row"><Button size="sm" disabled={busy||previewDenied} onClick={()=>{setError("");setFilters({...filterDraft,tagIds:filterDraft.tagIds?.map(v=>v.trim()).filter(Boolean)});setPage(1);setQuery(null);}}>查询筛选结果</Button></div>
      <div className="m-bulk-row"><span className="ui-contact-count">已选 {selected.size} 位 <Explain label="已选客户怎么保留" content="翻页、换搜索条件都保留已选客户。"/></span><Button size="sm" disabled={busy||!selected.size} onClick={()=>{setSelected(new Set());setSelection(null);setPreviewList("included");}}>清空选择</Button></div>
      {selected.size>0&&<Fold inset title={`查看已选客户 ${selected.size} 位`} open={previewList === "selected"} onOpenChange={open=>setPreviewList(open ? "selected" : "included")} summary={`当前页外 ${Array.from(selected).filter(id=>!pageRows.some(c=>c.id===id)).length} 位`}><RecordList label="已选客户" records={Array.from(selected).map(id=>({id,value:listName(id),reference:userCode(id),status:<Button size="sm" disabled={busy} aria-label={`移除已选客户 ${id}`} onClick={()=>{if(selected.size===1)setPreviewList("included");setSelected(old=>{const next=new Set(old);next.delete(id);return next;});}}>移除</Button>}))}/></Fold>}
      {previewList !== "selected" && <>{!query?previewDenied?<p role="status"/>:candidateError?<BlockState state="error" title="客户名单加载失败" detail={candidateError} onRetry={()=>setRetry(n=>n+1)}/>:<p role="status">正在加载名单…</p>:<><div className="m-bulk-row"><span>当前筛选可选 {selectableCount} 位 · 匹配 {query.total} 位 · 可选的都是你本人的客户（已核对）</span><span className="m-bulk-row-tools"><Button size="sm" disabled={busy||!candidateRows.some(c=>!c.block)} onClick={()=>setSelected(old=>new Set([...old,...candidateRows.filter(c=>!c.block).map(c=>c.id)]))}>选择本页</Button><Button size="sm" disabled={busy||!selectableCount} onClick={()=>void selectAll()}>选择当前全部筛选结果</Button></span></div>
      {!candidateRows.length?<p role="status">没有匹配的客户，已选名单保留。</p>:<ul className="ui-contact-list ui-bulk-contact-list">{candidateRows.map(c=><li key={c.id}><label><input type="checkbox" aria-label={`选择客户 ${c.id}`} checked={selected.has(c.id)} disabled={busy||Boolean(c.block)} onChange={e=>setSelected(old=>{const n=new Set(old);if(e.target.checked)n.add(c.id);else n.delete(c.id);return n;})}/><span className="ui-contact-identity"><strong>{userNicknameText(c.nickname,undefined)}</strong><small>{c.userNo}</small>{c.block&&<small>{c.block}</small>}</span></label></li>)}</ul>}
      </>}
      {candidatePager?.scope===scopeKey&&<Pager label="客户名单" total={candidatePager.total} hideTotal={!!query} page={candidatePager.page} pageSize={candidatePager.pageSize} sizes={bulkCandidateSizes} loading={busy||!query} onPage={setPage} onPageSize={size=>{setCandidatePageSize(size);setPage(1);}}/>}
      {selection&&excluded(selection)}
    </>}</>}
    {step===2&&selection&&<><p className="m-bulk-head">名单已确定，共 {selection.count} 位 <Explain label="返回修改" content="内容返回修改时保留。"/></p>{!picking&&<Field label="本条消息用途" explain="普通服务不计维护；联系维护仅在消息成功提交后计一次，后续新的有效活动才形成成功维护。群发不清待回复。">{control=><Select {...control} aria-label="本条消息用途" value={intent} onChange={value=>setIntent(value as "SERVICE"|"MAINTENANCE")} options={[{value:"SERVICE",label:"普通服务"},{value:"MAINTENANCE",label:"联系维护"}]}/>}</Field>}{!picking&&<Check label="本条设为强提醒" explain="客户可能看到弹窗或顶部提醒条，只提醒最新一条。" explainSide="top" explainAlign="start" help={strongBlocked?"带图片、商品或页面链接时不能设为强提醒，移除图片或取消推荐后可勾选":undefined} checked={strongOn} disabled={strongBlocked} onChange={e=>setStrongReminder(e.target.checked)}/>}<SupportContentTools ctx={ctx} inline onPanelChange={setPicking} closeRef={closePicker} disabled={uploading || Boolean(uploadPending)} onInsert={insert} onSelect={v=>{if(image)URL.revokeObjectURL(image.url);setImage(null);setStrongReminder(false);setChoice(v);if(!content)setText(v.kind==="SKU"?"推荐商品："+v.name:"查看："+v.name);}}/>{choice&&!picking&&<div className="m-bulk-row"><span>已选：{choice.name}</span><Button size="sm" onClick={()=>setChoice(null)}>取消推荐</Button></div>}<div hidden={picking}><Field label="发送文案" error={content.length>2000?"发送文案最多 2,000 字，请删减后再继续":undefined}>{control=><Textarea {...control} ref={composerRef} aria-label="群发文案" rows={4} value={text} count={`${content.length.toLocaleString("en-US")}/2,000`} onChange={e=>setText(e.target.value)}/>}</Field></div>{!picking&&<Field label="群发图片">{control=><><input {...control} ref={fileRef} type="file" hidden accept="image/jpeg,image/png" disabled={uploading} onChange={e=>{void chooseFile(e.target.files?.[0]);e.target.value="";}}/><div><Button size="sm" disabledReason={uploading?"图片正在上传，上传完再换图":undefined} onClick={()=>fileRef.current?.click()}>选择图片</Button></div></>}</Field>}{image&&!picking&&<div><img src={image.url} alt="群发图片预览" className="rd-thumb"/><p>{image.assetId?"已上传，尚未发送":uploading?"正在上传，上传完才能关闭或换图":"尚未上传"}</p><div className="m-bulk-row-tools"><Button size="sm" disabledReason={uploading?"图片正在上传":image.assetId?"这张图片已上传":undefined} onClick={()=>void upload()}>上传或重试图片</Button><Button size="sm" disabledReason={uploading?"图片正在上传，上传完再移除":uploadPending?"先核对原图片上传结果":undefined} onClick={()=>{URL.revokeObjectURL(image.url);setImage(null);}}>移除图片</Button></div></div>}{uploadError&&!picking&&<p role="alert">{uploadError}</p>}{!picking&&excluded(selection)}</>}
    {step===3&&<>{pending?<div className="rd-stack"><Notice tone="warn" action={canWrite&&pending.replayRejection?<VerifiedReleaseButton disabled={busy} onClick={()=>askRelease(pending)} />:undefined}>{permissionRefused ? replayFailure(pending) : isRetryExpired(pending)?RETRY_EXPIRED_TEXT:!canSubmit||pending.readOnlyRecovery?"已保存原操作号。":"已保存原操作号，查询和重试使用完全相同的名单及内容。"}</Notice><Facts><Fact k="原操作">{pending.action ? mutationLabel(pending.action) : "提交群发"}</Fact><Fact k="发出时间">{beijing(new Date(pending.createdAt).toISOString())}（北京时间）</Fact><Fact k={pending.batchId ? "原批次" : "原名单快照"}><span data-mono>{pending.batchId ?? pending.payload.selectionId}</span></Fact><Fact k="原理由">{permissionRefused ? "—" : pending.mutation?.reason ?? pending.payload.reason}</Fact>{pending.mutation && <Fact k="原批次版本">{pending.mutation.expectedVersion}</Fact>}{!pending.action && !pending.readOnlyRecovery && !permissionRefused && <><Fact k="原用途">{pending.payload.intent === "MAINTENANCE" ? "联系维护" : "普通服务"}</Fact>{pending.payload.strongReminder && <Fact k="原强提醒">是</Fact>}<Fact k="原发送内容"><span className="rd-pre">{pending.payload.content}</span></Fact></>}</Facts><Fold inset title="技术信息" summary="操作编号与内容编号"><Facts><Fact k="操作编号"><span data-mono>{pending.commandKey}</span></Fact>{pending.payload.assetId && <Fact k="原图片编号"><span data-mono>{pending.payload.assetId}</span></Fact>}</Facts></Fold></div>:selection&&<>{selectionExpired&&<Notice tone="warn">名单已过期，请返回选人重新核对。</Notice>}<Facts><Fact k="发送给" lead unit="位客户">{selection.count}</Fact><Fact k="发送身份">当前专属客服本人</Fact><Fact k="用途">{intent==="SERVICE"?"普通服务":"联系维护"}</Fact><Fact k="内容类型">{image?"图片":choice?.kind==="SKU"?"商品推荐":choice?.kind==="LINK"?"页面链接":"文字"}</Fact><Fact k="发送内容"><span className="rd-pre">{text}</span>{choice&&<div>{choice.name}</div>}{image&&<img src={image.url} alt="确认群发图片" className="rd-thumb"/>}</Fact><Fact k="预览有效期至">{formatBusinessTimeCompact(selection.expiresAt)}（{businessZone().label}）<Explain label="预览过期怎么办" content="过期请返回选人重新核对。"/></Fact></Facts>{strongOn&&<p className="m-bulk-strong-note"><StrongTag/>将给这 {selection.count} 位客户发强提醒。发送成功且符合展示条件时，客户的 App 或 H5 Lite 会弹窗或显示顶部提醒条。发送结果以逐客结果为准。<Explain label="强提醒怎么显示" content="每位客户只提醒最新一条待查看的强提醒。客户在客服会话页里时不弹窗，也不显示提醒条；在充值、提现等资金页或有其他弹层时只显示提醒条；旧版 App 和 H5 Lite 按普通消息显示。"/></p>}<Fold inset title="发送名单" open={previewList === "included"} onOpenChange={open=>setPreviewList(open ? "included" : "")} summary={`${selection.count} 位 · 都是你本人的客户（已核对）`}><RecordList label="发送名单" records={recipientRecords(selection)}/></Fold>{excluded(selection)}<Check label="已核对名单、当前专属客服、用途和内容，确认逐客独立发送。" checked={ack} disabled={busy} onChange={e=>setAck(e.target.checked)}/><Field label="操作理由" required hint={`至少 ${reasonRule.min} 字`} error={reasonLeft?reasonRule.hint(reason)||undefined:undefined}>{control=><Textarea {...control} ref={reasonRef} rows={3} value={reason} maxLength={reasonRule.max} disabled={busy} count={`${visibleReasonLength(reason)}/${reasonRule.max}`} onChange={e=>setReason(e.target.value)} onBlur={()=>setReasonLeft(true)}/>}</Field></>}</>}
    {step===4&&job&&<>{strongNotice&&<Notice tone="warn">{strongNotice}</Notice>}{resultError&&batchReadBlock&&<Notice tone="warn">批次结果加载失败，下面是 {beijing(job.readAt)}（北京时间）核对的批次值：{resultError}</Notice>}<Facts><Fact k="批次状态">{stateText[job.state]??"未知"}<Explain label="执行结束是什么意思" content="执行结束不代表全部成功，逐客结果看下面。"/></Fact><Fact k="批次"><span data-mono="">{job.batchId}</span>{job.strongReminder&&<StrongTag/>}</Fact><Fact k="名单">共 {job.frozenCount} 位 · 当前可读 {job.visibleCount} 位</Fact><Fact k="发送内容">{job.contentRestricted?"客户归属已变化，部分内容、附件和明细受限；不显示旧缓存。":job.content}</Fact></Facts>
      <div className="m-bulk-counts"><span>总数 <b>{job.counts.total}</b></span>{job.counts.failed>0&&<StatusTag tone="danger">失败 {job.counts.failed}</StatusTag>}{job.counts.unknown>0&&<StatusTag tone="warn">结果未知 {job.counts.unknown}</StatusTag>}<span>已提交 <b>{job.counts.sent}</b></span>{job.counts.failed===0&&<span>失败 <b>0</b></span>}<span>跳过 <b>{job.counts.skipped}</b></span><span>取消 <b>{job.counts.cancelled}</b></span><span>待处理（已知）<b>{job.counts.pending-job.counts.unknown}</b></span></div>
      <div className="m-bulk-row"><Button size="sm" onClick={()=>setResultRetry(n=>n+1)}>刷新原批次</Button>{canWrite&&<span className="m-bulk-row-tools"><Button size="sm" disabledReason={cancelBlocked||undefined} onClick={()=>setMutationAction("cancel")}>取消未提交项</Button><Button size="sm" disabledReason={retryBlocked||undefined} onClick={()=>setMutationAction("retry")}>核对并重试失败项</Button></span>}</div>
      {canWrite&&mutationNotes.length>0&&<p className="rd-toolbar-note">{mutationNotes.join("；")}</p>}
      {canWrite&&mutationAction&&<div className="rd-stack"><p>{mutationAction==="cancel"?"取消只影响未提交项，已经提交的消息保留。":"先核对原消息，已提交、客户分配已变化或不再维护项不重发。"}</p><Field label="操作理由" required hint="至少 8 字" explain="提交中或原结果未知时，不能重复操作。">{control=><Textarea {...control} rows={3} minLength={8} maxLength={200} readOnly={busy||Boolean(pending)} value={mutationReason} count={`${visibleReasonLength(mutationReason)}/200`} onChange={e=>setMutationReason(e.target.value)}/>}</Field><div className="m-bulk-row-tools"><Button variant="primary" size="sm" disabled={busy||Boolean(pending)||!reasonRule.ok(mutationReason)||mutationReason.trim().length>200} disabledReason={busy?undefined:mutationBlocked||undefined} onClick={()=>void mutate()}>{busy?"提交中…":"确认"+(mutationAction==="cancel"?"取消剩余":"核对重试")}</Button><Button size="sm" disabled={busy} onClick={()=>setMutationAction(null)}>返回结果</Button></div>{formNotice&&<Notice tone="warn">{notice}</Notice>}</div>}
      {(mutationFailure||recipientsError)&&<Notice tone="danger" action={recipientsError && !resultError && !batchReadBlock && !mutationFailure ? <Button size="sm" disabled={recipientsLoading} onClick={recipientsError.retry}>重试</Button> : undefined}>{mutationFailure}{recipientsError&&` 逐客明细加载失败：${recipientsError.message}`}</Notice>}
      {!recipients?<p role="status">逐客明细暂未读取</p>:<Table label="逐客结果"><thead><tr><Th>客户</Th><Th>结果</Th><Th>原因</Th><Th>原会话</Th></tr></thead><tbody>{recipients.map((r,i)=><Tr key={r.customerId+":"+i}><Td>{customerName(r.customerId)}</Td><Td><span className="m-bulk-result"><StatusTag tone={recipientTone(r)}>{r.resultCertainty==="UNKNOWN"?"未知":stateText[r.state]??"未知"}</StatusTag>{job.strongReminder&&<StrongTag/>}</span></Td><Td>{r.failureCode?{...conversationReasonText,[SUPPORT_STRONG_REMINDER_NOT_ALLOWED]:"不满足强提醒条件，本次跳过",NOT_BOUND_ADVISOR:"发起人不是这位客户的专属客服，不能设强提醒，本次跳过",NOT_TEXT:"只有纯文字能设强提醒，本次跳过",SUPPORT_ASSIGNMENT_CHANGED:"客户分配已变化，本次跳过",SUPPORT_CUSTOMER_NOT_FOUND:"发送时客户已不在发起人的可发送范围，本次跳过",SUPPORT_SESSION_BUSY:"客户正由其他客服接待，本次跳过",SUPPORT_MAINTENANCE_NOT_DUE:"联系维护未到期或未设置维护间隔，本次未发送",SUPPORT_WRITE_FORBIDDEN:"发送时没有发送权限，本次跳过",SUPPORT_PRODUCTION_PATH_FORBIDDEN:"当前环境不允许发送，本次跳过",SUPPORT_MAINTENANCE_STOPPED:"客户已停止维护",SUPPORT_AGENT_UNAVAILABLE:"专属客服当前不可发送",RESULT_UNKNOWN:"需核对原提交结果",SUPPORT_BULK_PAYLOAD_REVIEW_REQUIRED:"原内容需核对，暂不自动重发"}[r.failureCode]??"执行未通过，请核对客户与原消息":"—"}{canWrite&&r.retryable?" · 可核对重试":""}</Td><Td>{r.conversationNo?<a className="rd-link" href={`/service/sessions?conversationNo=${encodeURIComponent(r.conversationNo)}`}>打开原客户会话</a>:"—"}</Td></Tr>)}</tbody></Table>}
      {recipientPager && recipientPager.scope===scopeKey && recipientPager.batchId===job.batchId && !recipientsError && <Pager label="逐客结果" total={recipientPager.total} page={recipientPager.page} pageSize={recipientPager.pageSize} loading={recipientsLoading} sizes={[10, 20, 50, 100]} onPage={setRecipientPage} onPageSize={size => { setRecipientPageSize(size); setRecipientPage(1); }}/>}</>}
    {step===4&&!job&&(mutationFailure||resultError)&&<Notice tone="danger" action={resultError ? <Button size="sm" onClick={()=>setResultRetry(n=>n+1)}>刷新原批次</Button> : undefined}>{mutationFailure}{resultError&&` ${resultError}`}</Notice>}
    {/* 「核实后解除」常显，不收进技术信息（OP-126）；操作编号仍在技术信息里（OP-154）。 */}
    {canWrite&&step===4&&rejectedCommand&&<div className="m-bulk-row-tools"><VerifiedReleaseButton disabled={busy} onClick={()=>askRelease(rejectedCommand)} /></div>}
    {step===4&&rejectedCommand&&<Fold inset title="技术信息" summary="原操作编号">
      <Facts><Fact k="操作编号"><span data-mono>{rejectedCommand.commandKey}</span></Fact></Facts>
    </Fold>}
    </div>
    {!picking&&uploading&&<p className="rd-note" role="status">已提交批次：图片正在上传，上传完再查看。</p>}
    {!picking&&!uploading&&<Fold inset title="已提交批次" explain="关闭后可以在这里恢复查看。" open={historyOpen} onOpenChange={setHistoryOpen} summary={jobsError?"加载失败":jobs && jobsPager?`${jobsPager.total} 批`:"正在加载…"}>{jobsError?<div role="alert" className="m-bulk-row"><span>已提交批次加载失败。{jobsError}</span><Button size="sm" onClick={()=>setJobsRetry(n=>n+1)}>重试</Button></div>:!jobs?<p role="status">正在加载…</p>:<>{!jobs.length&&<p role="status">暂无已提交批次，提交群发后会显示在这里。</p>}{jobs.map(j=><div className="m-bulk-row" key={j.batchId}><span>{stateText[j.state]??"未知"} · {j.frozenCount} 位{j.counts.failed>0?` · 失败 ${j.counts.failed}`:""}{j.strongReminder&&<StrongTag/>}</span><Button size="sm" data-batch={j.batchId} disabled={Boolean(pending)||busy} disabledReason={uploading?"图片正在上传，上传完再查看":undefined} onClick={()=>leave("放弃改动并查看结果",()=>{setStrongNotice("");setJob(j);setRecoveryBatchId(null);setMutationFailure("");setStep(4);setRecipientPage(1);setHistoryOpen(false);},()=>[...document.querySelectorAll<HTMLElement>("[data-batch]")].find(el=>el.dataset.batch===j.batchId)??cancelButton.current)}>查看结果</Button></div>)}</>}{jobsPager && jobsPager.scope===scopeKey && !jobsError && <Pager label="已提交批次" total={jobsPager.total} page={jobsPager.page} pageSize={jobsPager.pageSize} loading={!jobs} sizes={[10, 20, 50, 100]} onPage={setJobsPage} onPageSize={size => { setJobsPageSize(size); setJobsPage(1); }}/>}</Fold>}
    </div></div>
  </Modal></>;
}

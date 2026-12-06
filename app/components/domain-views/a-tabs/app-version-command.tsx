"use client";

import { useEffect, useRef, useState } from "react";
import { PackageCheck, ShieldCheck } from "lucide-react";
import { Button, Change, Fact, Facts, Field, Fold, Input, Modal, Notice, Segments, Select, StatusTag, Textarea } from "@/app/components/rd";
import { displayAdminError } from "@/lib/admin/error-messages";
import { canReplayAppVersionWrite, eligibleArtifacts, isAppVersionPermissionError, isSigningRelease, languages, livePolicies, pendingAppVersionWrite, platforms, requestUpdates, restoreOutcomes, sendAppVersionWrite, targetPolicies, UpdateError, versionTarget, type Action, type ActionBody, type Artifact, type Draft, type Language, type PendingAppVersionWrite, type Platform, type PlatformUpdates, type Policy, type VersionTarget, type VersionWriteTargets } from "@/lib/admin/app-updates-client";
import { rebaseTerminalDraft } from "@/lib/admin/use-terminal-drafts";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { toast } from "@/lib/store/ui";

export const languageOptions = (Object.keys(languages) as Language[]).map(value => ({ value, label: languages[value] }));
export const actionNames: Record<Action, string> = {
  save: "保存草稿", submit: "提交审批", withdraw: "撤回申请", reject: "驳回申请", approve: "批准申请", publish: "发布已批准版本", restore: "恢复上一策略",
};
const outcomes: Record<Action, string> = {
  save: "已保存草稿", submit: "已提交，等待审批后执行", withdraw: "已撤回申请", reject: "已驳回申请", approve: "审批已通过，等待发布", publish: "策略已发布", restore: "已提交，等待审批后执行",
};
export function appVersionOutcome(action: Action, publishesOnApproval: boolean) {
  return action === "approve" && publishesOnApproval ? "审批通过，iOS TEST 版本已发布" : outcomes[action];
}

export const APP_VERSION_RETRY_EXPLAIN = "按原操作重试会重新发送原请求，系统会用原操作编号防止重复执行。";

const effects: Record<Exclude<Action, "save">, string> = {
  submit: "提交后冻结本次草稿，由未参与编辑或提交的另一位管理员审核。",
  withdraw: "撤回后退出待审，线上策略继续生效。",
  reject: "驳回后退回运营处理，本次理由保存在发布记录。",
  approve: "批准后等待有权管理员发布。对应平台的用户继续使用当前线上策略。",
  publish: "发布后，此平台的客户端在下次检查时读取这份策略。",
  restore: "恢复申请须由另一位管理员批准并发布。已安装的客户端会保留当前软件版本。",
};

const updateModes = [
  { value: "recommended", label: "推荐更新" },
  { value: "required", label: "强制更新" },
];

function policyUpdateMode(policy: Policy | null) {
  if (!policy || policy.minBuild === 1) return "recommended";
  return policy.minBuild === policy.latestBuild ? "required" : String(policy.minBuild);
}

function updateModeLabel(mode: string) {
  return updateModes.find(option => option.value === mode)?.label ?? `最低支持构建号 ${mode}`;
}

export function PolicyChanges({ before, after }: { before: Policy | null; after: Policy | null }) {
  return <div className="av-changes"><Facts>
    <Fact k="版本名称"><Change from={before?.versionName ?? "无策略"} to={after?.versionName ?? "无策略"} /></Fact>
    <Fact k="最新构建号"><Change from={before?.latestBuild ?? "—"} to={after?.latestBuild ?? "—"} /></Fact>
    {(before ?? after)?.updateType === "package" && <Fact k="更新策略"><Change
      from={before ? updateModeLabel(policyUpdateMode(before)) : "—"}
      to={after ? updateModeLabel(policyUpdateMode(after)) : "—"} /></Fact>}
    {(before ?? after)?.updateType === "resource" ? <Fact k="适用安装包构建号"><Change
      from={before ? `${before.minNativeBuild} 至 ${before.maxNativeBuild}` : "—"} to={after ? `${after.minNativeBuild} 至 ${after.maxNativeBuild}` : "—"} /></Fact>
      : <Fact k="最低支持构建号"><Change from={before?.minBuild ?? "—"} to={after?.minBuild ?? "—"} /></Fact>}
    <Fact k="下载目标"><Change from={before?.downloadUrl ?? "—"} to={after?.downloadUrl ?? "—"} /></Fact>
  </Facts><details><summary>产物与三语文案对照</summary><Facts>
    <Fact k="产物编号"><Change from={before?.artifactId ?? "—"} to={after?.artifactId ?? "—"} /></Fact>
    <Fact k="SHA-256"><Change from={isSigningRelease(before) ? "超级签人工核对" : before?.sha256 || "—"}
      to={isSigningRelease(after) ? "超级签人工核对" : after?.sha256 || "—"} /></Fact>
    {languageOptions.map(({ value, label }) => <Fact key={value} k={`${label} · 更新说明`}>
      <Change from={before?.notes[value] || "—"} to={after?.notes[value] || "—"} /></Fact>)}
    {((before?.minBuild ?? 1) > 1 || (after?.minBuild ?? 1) > 1) && languageOptions.map(({ value, label }) =>
      <Fact key={value} k={`${label} · 强更原因`}><Change
        from={before && before.minBuild > 1 ? before.reasons[value] || "—" : "—"}
        to={after && after.minBuild > 1 ? after.reasons[value] || "—" : "—"} /></Fact>)}
  </Facts></details></div>;
}

export function ReleaseChanges({ before, after }: { before: ReturnType<typeof livePolicies>; after: ReturnType<typeof livePolicies> }) {
  return <>{(["package", "resource"] as const).filter(kind => before[kind] || after[kind]).map(kind =>
    <section key={kind}><h3>{kind === "package" ? "官方整包" : "日常更新"}</h3><PolicyChanges before={before[kind]} after={after[kind]} /></section>)}</>;
}

function artifactName(item: Artifact) {
  return `${item.versionName} · 构建 ${item.latestBuild} · ${isSigningRelease(item) ? "超级签" : item.updateType === "package" ? "官方整包" : "资源包"}`;
}

function draftFields(state: PlatformUpdates) {
  const editing = state.status === "draft" ? state.candidate : null;
  const signing = isSigningRelease(editing) ? editing : null;
  const base = editing?.updateType === "package" ? editing : livePolicies(state).package;
  return {
    releaseSource: state.iosSigningEntry && state.iosSigningUrl && (!editing || signing) ? "signing" : "catalog",
    signingVersion: signing?.versionName ?? "",
    signingBuild: signing ? String(signing.latestBuild) : "",
    artifactId: editing?.artifactId ?? "",
    updateMode: policyUpdateMode(editing?.updateType === "package" ? editing : null),
    notes: editing?.notes ?? { zh: "", en: "", vi: "" },
    reasons: base?.reasons ?? { zh: "", en: "", vi: "" },
  };
}

type PackageDraftConflict = {
  selection: Pick<ReturnType<typeof draftFields>, "releaseSource" | "artifactId" | "signingVersion" | "signingBuild">;
  updateModeChanged: boolean;
  reasonsChanged: Language[];
  keep: boolean;
};

function commandPolicies(state: PlatformUpdates, action: Action) {
  if (action === "restore" || state.restoring) {
    const { package: fullPackage, resource } = targetPolicies(state, true);
    return [fullPackage, resource].filter((policy): policy is Policy => policy !== null);
  }
  return state.candidate ? [state.candidate] : [];
}

export function versionTargetName(target: VersionTarget) {
  return `${target.versionName} · ${target.updateType === "resource" ? "资源构建" : "安装包构建"} ${target.latestBuild}`;
}

export function versionTargetRule(target: VersionTarget) {
  return target.updateType === "resource" ? `适用安装包构建号 ${target.minNativeBuild} 至 ${target.maxNativeBuild}`
    : `最低支持构建号 ${target.minBuild}`;
}

export function AppVersionCommand({ state, action, pending, language, selectedArtifact, replayReadBlock, isPlatformReadReady, onClose, onReload, onRebased, onSaved }: {
  state: PlatformUpdates; action: Action; pending?: PendingAppVersionWrite; language: Language; selectedArtifact?: string;
  replayReadBlock?: string; isPlatformReadReady: (platform: Platform) => boolean;
  onClose: () => void; onReload: () => void; onRebased: (value: PlatformUpdates) => void; onSaved: (value: PlatformUpdates) => void;
}) {
  const session = useAdminAuth(s => s.session);
  const approvingRelease = action === "approve" && state.autoPublishOnApproval === true;
  const publishingWithPush = action === "publish" && state.androidPublishPush === true;
  const editing = state.status === "draft" ? state.candidate : null;
  const livePair = livePolicies(state);
  const baseline = draftFields(state);
  const artifacts = eligibleArtifacts(state);
  const canUseSigning = state.iosSigningEntry === true && Boolean(state.iosSigningUrl);
  const [releaseSource, setReleaseSource] = useState(baseline.releaseSource);
  const [signingVersion, setSigningVersion] = useState(baseline.signingVersion);
  const [signingBuild, setSigningBuild] = useState(baseline.signingBuild);
  const [artifactId, setArtifactId] = useState(selectedArtifact ?? baseline.artifactId);
  const [updateMode, setUpdateMode] = useState(baseline.updateMode);
  const [notes, setNotes] = useState(baseline.notes);
  const [reasons, setReasons] = useState(baseline.reasons);
  const [locale, setLocale] = useState(language);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | { signingAddress: string }>("");
  const signingAddressErrorRef = useRef<HTMLDivElement>(null);
  const [review, setReview] = useState<string>();
  const [packageConflict, setPackageConflict] = useState<PackageDraftConflict>();
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [discard, setDiscard] = useState(false);
  const inFlight = useRef(false);
  const locked = busy || uncertain || conflict;
  const canRetry = !!pending && canReplayAppVersionWrite(session, pending);
  const artifact = artifacts.find(item => item.artifactId === artifactId);
  const signing = canUseSigning && releaseSource === "signing";
  const resource = !signing && artifact?.updateType === "resource";
  const packageDecision = packageConflict && (!packageConflict.keep || resource) ? packageConflict : undefined;
  const packageBlock = packageDecision ? "日常更新不适用你修改的整包字段，请先选择保留或放弃这些改动。" : undefined;
  const newActionBlocked = state.allowedActions.includes(action) ? packageBlock : "最新版本记录已不允许此操作。";
  const latest = signing ? Number(signingBuild) : artifact?.latestBuild;
  const min = resource || updateMode === "recommended" ? 1 : updateMode === "required" ? latest ?? 0 : Number(updateMode);
  const needsReasons = !resource && (updateMode === "required" || min > 1);
  const target = action === "restore" ? state.previous ?? null : state.candidate;
  const recovering = action === "restore" || state.restoring;
  const targetPair = targetPolicies(state, recovering);
  const saving = action === "save";
  const title = saving ? editing ? "编辑版本草稿" : "创建版本草稿"
    : action === "restore" ? "申请恢复上一策略" : publishingWithPush ? "发布并推送" : action === "publish" && state.restoring ? "发布恢复策略" : actionNames[action];
  const close = () => {
    if (busy) return;
    if (!uncertain && !conflict && dirty && !discard) setDiscard(true);
    else if (uncertain || conflict) onReload();
    else onClose();
  };
  const leaveStay = useRef<HTMLButtonElement>(null);
  // 和共用离开框一样：换成离开确认时焦点落到「继续编辑」，这里没有保存项（CP-69）。
  useEffect(() => {
    if (!discard) return;
    const timer = window.setTimeout(() => leaveStay.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [discard]);
  useEffect(() => {
    if (typeof error !== "string") signingAddressErrorRef.current?.scrollIntoView({ block: "nearest" });
  }, [error, discard]);

  async function send() {
    if (inFlight.current || conflict || (uncertain ? !canRetry || !!replayReadBlock : !!newActionBlocked)) return;
    const original = uncertain ? pending : undefined;
    let body: ActionBody;
    let targets: VersionWriteTargets = action === "restore" || (action === "publish" && state.restoring)
      ? restoreOutcomes(state) : commandPolicies(state, action).map(versionTarget);
    if (original) body = original.body;
    else {
      let policy: Draft | undefined;
      if (saving) {
        if (signing) {
          if (!signingVersion.trim() || !/^[1-9]\d{0,9}$/.test(signingBuild.trim()) || latest === undefined || latest > 2147483647) {
            setError("请填写超级签的新版本号和实际构建号。"); return;
          }
          if (latest <= (livePair.package?.latestBuild ?? 0)) { setError("构建号必须高于线上版本。"); return; }
        } else if (!artifact) { setError("请选择已核实的构建产物。"); return; }
        if (latest === undefined || !Number.isSafeInteger(min) || min < 1 || min > latest) {
          setError(`最低支持构建号须在 1 至 ${latest ?? "目标构建号"} 之间。`); return;
        }
        for (const { value, label } of languageOptions) {
          if (!notes[value]?.trim() || (needsReasons && !reasons[value]?.trim())) {
            setLocale(value); setError(`请补全 ${label} ${notes[value]?.trim() ? "必须更新的原因" : "更新说明"}。`); return;
          }
        }
        const content = { minBuild: min, notes, reasons: resource ? { zh: "", en: "", vi: "" } : reasons };
        if (signing) {
          const iosSigning = { versionName: signingVersion.trim(), latestBuild: latest };
          policy = { ...content, iosSigning };
          targets = [versionTarget({ ...iosSigning, updateType: "package", minBuild: min })];
        } else if (artifact) {
          policy = { ...content, artifactId };
          targets = [versionTarget({ ...artifact, minBuild: min })];
        }
      } else if (reason.trim().length < 8 || reason.trim().length > 200) {
        setError("请填写 8 至 200 字的操作理由。"); return;
      }
      body = { revision: state.revision, requestId: crypto.randomUUID(), reason: reason.trim(), ...(policy && { policy }) };
    }
    inFlight.current = true;
    setBusy(true); setError("");
    try {
      const publishesOnApproval = original?.publishesOnApproval ?? (state.autoPublishOnApproval === true);
      const saved = await sendAppVersionWrite(original ?? { platform: state.platform, action, body, publishesOnApproval, targets }, isPlatformReadReady);
      if (useAdminAuth.getState().session?.adminId !== session?.adminId) return;
      toast.success(!original && publishingWithPush ? "版本已发布，已安排更新通知" : appVersionOutcome(action, publishesOnApproval));
      onSaved(saved);
    } catch (cause) {
      if (useAdminAuth.getState().session?.adminId !== session?.adminId) return;
      if (isAppVersionPermissionError(cause)) { onClose(); return; }
      const stillPending = pendingAppVersionWrite(state.platform)?.commandKey === body.requestId;
      setUncertain(stillPending);
      setConflict(!stillPending && cause instanceof UpdateError && cause.rejected && cause.status === 409);
      setError(cause instanceof UpdateError && cause.iosSigningAddressRequiredMessage
        ? { signingAddress: cause.iosSigningAddressRequiredMessage } : displayAdminError(cause));
    } finally { inFlight.current = false; setBusy(false); }
  }

  async function rereadConflict() {
    if (!conflict || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const latest = await requestUpdates(state.platform);
      if (useAdminAuth.getState().session?.adminId !== session?.adminId) return;
      const changes: string[] = [];
      if (saving) {
        const latestFields = draftFields(latest);
        const form = rebaseTerminalDraft(baseline, { releaseSource, signingVersion, signingBuild, artifactId, updateMode, notes, reasons }, latestFields);
        const nextNotes = rebaseTerminalDraft(baseline.notes, notes, latestFields.notes);
        const nextReasons = rebaseTerminalDraft(baseline.reasons, reasons, latestFields.reasons);
        const mergedSigning = latest.iosSigningEntry && latest.iosSigningUrl && form.value.releaseSource === "signing";
        const mergedArtifact = latest.artifacts.find(item => item.artifactId === form.value.artifactId);
        const updateModeChanged = form.mine.includes("updateMode");
        if (!resource && !mergedSigning && mergedArtifact?.updateType === "resource" && (updateModeChanged || nextReasons.mine.length > 0)) {
          setPackageConflict({
            selection: { releaseSource: signing ? "signing" : "catalog", artifactId, signingVersion, signingBuild },
            updateModeChanged, reasonsChanged: nextReasons.mine, keep: false,
          });
        }
        const labels = {
          releaseSource: "发布来源", signingVersion: "版本号", signingBuild: "实际构建号", artifactId: "已核实的构建产物",
          updateMode: "更新策略",
        } as const;
        const latestValues = {
          releaseSource: latestFields.releaseSource === "signing" ? "超级签版本" : "选择已登记产物",
          signingVersion: latestFields.signingVersion,
          signingBuild: latestFields.signingBuild,
          artifactId: latestFields.artifactId && latest.candidate ? versionTargetName(latest.candidate) : "未选择",
          updateMode: updateModeLabel(latestFields.updateMode),
        };
        for (const field of form.others) {
          if (field === "notes" || field === "reasons") continue;
          changes.push(form.overlap.includes(field) ? `${labels[field]}（最新值 ${latestValues[field] || "未填写"}）` : labels[field]);
        }
        for (const key of nextNotes.others) {
          const label = `更新说明 · ${languages[key]}`;
          changes.push(nextNotes.overlap.includes(key) ? `${label}（最新值「${latestFields.notes[key] || "未填写"}」）` : label);
        }
        for (const key of nextReasons.others) {
          const label = `必须更新的原因 · ${languages[key]}`;
          changes.push(nextReasons.overlap.includes(key) ? `${label}（最新值「${latestFields.reasons[key] || "未填写"}」）` : label);
        }
        setReleaseSource(form.value.releaseSource);
        setSigningVersion(form.value.signingVersion);
        setSigningBuild(form.value.signingBuild);
        setArtifactId(form.value.artifactId);
        setUpdateMode(form.value.updateMode);
        setNotes(nextNotes.value);
        setReasons(nextReasons.value);
        setDirty(form.mine.some(field => field !== "notes" && field !== "reasons" && form.value[field] !== latestFields[field])
          || nextNotes.mine.some(key => nextNotes.value[key] !== latestFields.notes[key])
          || nextReasons.mine.some(key => nextReasons.value[key] !== latestFields.reasons[key]));
      } else {
        if (JSON.stringify(commandPolicies(state, action)) !== JSON.stringify(commandPolicies(latest, action))) changes.push("目标版本策略");
        setDirty(false);
      }
      onRebased(latest);
      setReason("");
      setConflict(false);
      setReview(changes.length ? `记录中已变更的内容为${changes.join("、")}。` : "");
    } catch (cause) {
      setError(displayAdminError(cause));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function keepPackageDraft() {
    if (!packageDecision || inFlight.current) return;
    if (!signing && artifact?.updateType !== "package") {
      const selection = packageDecision.selection;
      setReleaseSource(selection.releaseSource);
      setArtifactId(selection.artifactId);
      setSigningVersion(selection.signingVersion);
      setSigningBuild(selection.signingBuild);
    }
    setPackageConflict({ ...packageDecision, keep: true });
    setError("");
    setDirty(true);
  }

  function discardPackageDraft() {
    if (!packageDecision || inFlight.current) return;
    setUpdateMode(baseline.updateMode);
    setReasons(baseline.reasons);
    setPackageConflict(undefined);
    setError("");
    setDirty(releaseSource !== baseline.releaseSource || artifactId !== baseline.artifactId
      || signingVersion !== baseline.signingVersion || signingBuild !== baseline.signingBuild
      || languageOptions.some(({ value }) => notes[value] !== baseline.notes[value]));
  }

  const errorNotice = error && <Notice tone="danger" title={typeof error === "string" ? error : error.signingAddress}>{uncertain ? pending?.replayRejection
    ? "按原操作重试已被拒绝。请先核实原操作的结果。"
    : `尚未确认结果。${canRetry ? APP_VERSION_RETRY_EXPLAIN : ""}「刷新记录」只更新当前版本记录。`
    : conflict ? "请刷新记录，核对当前状态和权限。" : undefined}</Notice>;
  const topError = typeof error !== "string" && <div ref={signingAddressErrorRef}>{errorNotice}</div>;
  const feedback = <>
    {typeof error === "string" && errorNotice}
    {(!error || packageDecision) && review !== undefined && <Notice tone="warn" title="已刷新记录" actionBelow={!!packageDecision}
      action={packageDecision && <>
        <Button size="sm" disabled={busy} onClick={keepPackageDraft}>保留整包改动</Button>
        <Button size="sm" disabled={busy} onClick={discardPackageDraft}>放弃这些字段</Button>
      </>}>
      {review}{newActionBlocked ?? "请核对当前内容后再提交。"}
      {packageDecision?.updateModeChanged && <p>整包更新策略拟改为「{updateModeLabel(updateMode)}」。</p>}
      {packageDecision?.reasonsChanged.map(key => <p key={key}>必须更新的原因 · {languages[key]} 拟改为「{reasons[key] || "未填写"}」。日常更新不使用此字段。</p>)}
    </Notice>}
  </>;
  const footer = <>
    <Button onClick={conflict ? () => void rereadConflict() : close} disabled={busy}>{uncertain || conflict ? "刷新记录" : "取消"}</Button>
    {!conflict && (!uncertain || canRetry) && <Button variant="primary" loading={busy} disabledReason={uncertain ? replayReadBlock : newActionBlocked}
      onClick={() => void send()}>{uncertain ? "按原操作重试" : saving ? "保存草稿" : action === "publish" ? (publishingWithPush ? "确认发布并推送" : "确认发布") : action === "restore" ? "提交恢复审批" : actionNames[action]}</Button>}
  </>;
  // 编辑框是弹窗，离开确认不叠第二层，在框里换成和共用离开框一样的说法和排法（PG-38、OP-29、CP-69）；× 仍走原来的关闭。
  if (discard) return <Modal title="有未保存的修改" icon={ShieldCheck} onClose={close} dirty={dirty} busy={busy} footer={<>
    <Button className="rd-leave-discard" variant="danger-outline" onClick={onClose}>放弃改动并离开</Button>
    <Button ref={leaveStay} onClick={() => setDiscard(false)}>继续编辑</Button>
  </>}><p>离开后这次的修改不会保留。</p></Modal>;
  if (saving) return <Modal className="av-editor" title={title} icon={PackageCheck} sub={`${platforms[state.platform]} · 版本草稿`} onClose={close} dirty={dirty} busy={busy} footer={footer}>
    <div className="rd-form-stack" onChange={() => setDirty(true)}>
      {topError}
      {canUseSigning && artifacts.length > 0 && <Field label="发布来源">{control =>
        <Select {...control} aria-label="发布来源" disabled={locked} value={releaseSource}
          options={[{ value: "signing", label: "超级签版本" }, { value: "catalog", label: "选择已登记产物" }]}
          onChange={value => { setReleaseSource(value); setDirty(true); }} />}</Field>}
      {signing ? <>
        <Facts><Fact k="超级签安装地址">{state.iosSigningUrl}</Fact></Facts>
        <div className="rd-form-grid" data-cols="2">
          <Field label="新版本号" required>{control =>
            <Input {...control} maxLength={48} value={signingVersion} disabled={locked}
              onChange={e => setSigningVersion(e.target.value)} />}</Field>
          <Field label="实际构建号" required>{control =>
            <Input {...control} inputMode="numeric" maxLength={10} value={signingBuild} disabled={locked}
              onChange={e => setSigningBuild(e.target.value)} />}</Field>
        </div>
        <p className="rd-note">请填写已在超级签换好的版本。另一位超管核对安装地址及构建号后，审批通过即发布并推送。</p>
      </> : <>
      <Field label="已核实的构建产物" required>{control =>
        <Select {...control} aria-label="已核实的构建产物" value={artifactId} placeholder="选择构建产物" disabled={locked}
          options={artifacts.map(item => ({ value: item.artifactId, label: artifactName(item) }))}
          onChange={value => { setArtifactId(value); setDirty(true); }} />}</Field>
      {artifact && <Fold inset defaultOpen title="产物资料" summary={artifactName(artifact)}><Facts>
        <Fact k="版本名称">{artifact.versionName}</Fact><Fact k={resource ? "资源构建号" : "安装包构建号"}>{artifact.latestBuild}</Fact>
        <Fact k="更新方式">{artifact.updateType === "package" ? "官方整包" : "已核实资源包"}</Fact>
        <Fact k="下载目标">{artifact.downloadUrl}</Fact><Fact k="SHA-256">{isSigningRelease(artifact) ? "超级签人工核对" : artifact.sha256}</Fact>
        {artifact.updateType === "resource" && <Fact k="适用基座构建号">{artifact.minNativeBuild} 至 {artifact.maxNativeBuild}</Fact>}
      </Facts></Fold>}
      </>}
      {!resource && <Field label="更新策略" required help={updateMode === "recommended" ? "旧版用户可以稍后更新。"
        : updateMode === "required" ? "旧版用户必须更新到这个版本才能继续使用。" : "此草稿保留了原有的最低支持构建号。"}>
        {control => <Select {...control} aria-label="更新策略" disabled={locked}
          value={updateModes.some(option => option.value === updateMode) ? updateMode : ""}
          placeholder={updateModeLabel(updateMode)} options={updateModes}
          onChange={value => { setUpdateMode(value); setDirty(true); }} />}
      </Field>}
      <Segments label="编辑语言" items={languageOptions} value={locale} onChange={setLocale} />
      <Field label={`更新说明 · ${languages[locale]}`} required>{control =>
        <Textarea {...control} rows={4} maxLength={1000} disabled={locked} value={notes[locale] ?? ""} onChange={e => setNotes({ ...notes, [locale]: e.target.value })} />}</Field>
      {needsReasons && <Field label={`必须更新的原因 · ${languages[locale]}`} required
        help="请分别填写三种语言的原因，旧版用户会看到对应语言的提示。">{control =>
        <Textarea {...control} rows={3} maxLength={1000} disabled={locked} value={reasons[locale] ?? ""} onChange={e => setReasons({ ...reasons, [locale]: e.target.value })} />}</Field>}
      {feedback}
    </div>
  </Modal>;
  return <Modal title={title} icon={ShieldCheck} dirty={dirty} busy={busy} onClose={close} footer={footer}
    sub={<StatusTag tone={action === "publish" || approvingRelease ? "warn" : "progress"}>{action === "publish" || approvingRelease ? "确认后生效" : "线上策略继续生效"}</StatusTag>}>
    <div className="rd-form-stack">
      {topError}
      <p>{platforms[state.platform]} · {approvingRelease ? "批准后立即发布，向允许系统通知且已上报旧构建号的 TEST iOS 用户发送一次更新通知。" : publishingWithPush ? "发布后，向允许通知且已上报较旧构建号的 Android TEST 设备安排一次系统通知。" : effects[action]}</p>
      {approvingRelease && isSigningRelease(target) && <Notice tone="warn" title="审批前请核对超级签已交付的版本">
        请确认安装地址当前交付的包标识为 ai.uvel.app.test，版本号和实际构建号与本次申请一致。
      </Notice>}
      {recovering ? <ReleaseChanges before={livePair} after={targetPair}/>
        : <PolicyChanges before={target ? livePair[target.updateType] : state.live} after={target} />}
      {state.requestReason && <p>申请理由 · {state.requestReason}</p>}
      {target?.updateType === "package" && target.minBuild > (livePair.package?.minBuild ?? 1) && <Notice tone="warn" title={`构建号低于 ${target.minBuild} 的设备必须更新`}>{target.reasons[language]}</Notice>}
      <Field label="操作理由" hint="8 至 200 字" required>{control => <Textarea {...control} value={reason} rows={3} maxLength={200}
        disabled={locked} onChange={e => { setReason(e.target.value); setDirty(true); }} />}</Field>
      {feedback}
    </div>
  </Modal>;
}

"use client";

/**
 * F1 的「App 等级说明」：左边编辑、右边看 App 上的样子。保存草稿和发布是两个动作（BUG-724，02 OP-24、OP-26）：
 * 编辑中的内容只能存成草稿；发布只发已保存的草稿，打开发布框时先读回核对，一致才能确认。
 * 读、写和共用的 PublishedContentEditor（kind="rankHow"）一样：GET /api/admin/teams/rank-policy、PUT /api/admin/teams/rank-policy；
 * 已保存的草稿里有旧规则变量时不能发布，草稿仍可保存。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpenText, CircleHelp, Plus, RefreshCw, ShieldCheck, Smartphone, Trash2, Upload, Zap } from "lucide-react";
import { BlockState, Button, Change, Explain, Fact, Facts, Field, Fold, Input, KeepText, Modal, Notice, Panel, Segments, Select, StatusTag, Textarea, ListTime } from "@/app/components/rd";
import { visibleReasonLength } from "@/lib/admin/a2-client";
import { businessZone } from "@/lib/admin/business-time";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { OutcomeUnknownError } from "@/lib/admin/outcome-classification";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { fetchRankHowPolicyAdmin, type PublishedContentDocument } from "@/lib/admin/published-content-client";
import { pendingF1RankHow, publishF1RankHowDraft, queryF1RankHow, rankHowAppUsesDefault, readF1RankHowDraftForPublish, saveF1RankHowDraft, type F1RankHowComparison } from "@/lib/admin/f1-rank-how-save";
import { useReasonRule } from "@/lib/admin/use-reason-rule";
import type { F1VRankRow } from "@/lib/admin/f1-client";
import { F1_RANK_HOW_MATCHED_PENDING_TEXT } from "./f-recovery-state";

type Row = Record<string, unknown>;
function row(value: unknown): Row { return value && typeof value === "object" && !Array.isArray(value) ? value as Row : {}; }
function text(value: unknown) { return typeof value === "string" ? value : ""; }
function list(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
const LOCALE_NAMES: Record<string, string> = { zh: "中文", "zh-cn": "简体中文", en: "英语", vi: "越南语", id: "印尼语", ms: "马来语", fil: "菲律宾语", ru: "俄语", kk: "哈萨克语", uz: "乌兹别克语" };
/** 和共用编辑器同一个测试钩子：data-testid="published-content-rankHow"。 */
const KIND = "rankHow";
const CONFLICT = "版本已变化，草稿已保留，请核对后再保存。";

/** 发布内容只收中文、英语、越南语（A3「发布必填」的三个语言位）；其余语言只用于显示已有内容的名字。 */
const PUBLISH_LOCALES = ["zh", "en", "vi"];
const LEGACY_REFERRAL_SLOT = "referralThreshold";
/** 正文里的规则占位：预览里画成灰底小块、写中文名，App 上按实时等级数据替换；没登记的占位显示原名。 */
const SLOT_NAMES: Record<string, string> = {
  firstRank: "最低等级", lastRank: "最高等级", rankCount: "等级数", fromRank: "当前等级", toRank: "下一等级",
  [LEGACY_REFERRAL_SLOT]: "好友自购要求（旧变量）", selfComputePoints: "自购算力点要求", teamComputePoints: "团队算力点要求", directRefs: "达标好友要求",
  peerRate: "同级奖励比例", votes: "票数", leadershipStatus: "激励池状态", cultivation: "好友升级奖励合计", protection: "等级保护状态",
};
function slots(value: string) {
  return value.split(/(\{[A-Za-z]+\})/).map((part, index) => {
    const key = /^\{([A-Za-z]+)\}$/.exec(part)?.[1];
    return key ? <span key={index} className="f1-how-slot" data-legacy={key === LEGACY_REFERRAL_SLOT ? "" : undefined} title={key === LEGACY_REFERRAL_SLOT ? "旧变量，发布前请移除" : `App 上换成实时数据：${SLOT_NAMES[key] ?? key}`}>{SLOT_NAMES[key] ?? key}</span> : part;
  });
}

/** 已保存的草稿里旧变量在哪（例如「中文「怎么升级」正文」）；只看保存过的内容，编辑中的不算。没有就返回 undefined。 */
function rankHowPublishIssue(saved: PublishedContentDocument) {
  const token = `{${LEGACY_REFERRAL_SLOT}}`;
  for (const [code, raw] of Object.entries(saved.locales)) {
    const label = LOCALE_NAMES[code] ?? code;
    const policy = row(raw);
    if (text(policy.hero).includes(token)) return `${label}主说明`;
    for (const [index, rawSection] of list(policy.sections).entries()) {
      const section = row(rawSection);
      const fields = [text(section.title).includes(token) ? "标题" : "", text(section.body).includes(token) ? "正文" : ""].filter(Boolean);
      if (fields.length) return `${label}「${text(section.title).replace(token, "").trim() || `第 ${index + 1} 段`}」${fields.join("和")}`;
    }
  }
}
const localeNames = (document: PublishedContentDocument) => Object.keys(document.locales).map((code) => LOCALE_NAMES[code] ?? code).join("、");

/** 草稿和另一份内容（版本冲突后是刚读到的最新内容，保存框里是已保存的内容）逐项比，只写哪里不同，不贴原文。 */
function draftDiff(draft: PublishedContentDocument, latest: PublishedContentDocument, latestName = "最新") {
  const rows: { key: string; label: string; text: string }[] = [];
  if (draft.version.trim() !== latest.version.trim()) rows.push({ key: "version", label: "版本号", text: `草稿 ${draft.version || "—"}，${latestName} ${latest.version || "—"}` });
  for (const code of [...new Set([...Object.keys(draft.locales), ...Object.keys(latest.locales)])]) {
    const label = LOCALE_NAMES[code] ?? code;
    const mine = draft.locales[code], theirs = latest.locales[code];
    if (!theirs) { rows.push({ key: code, label, text: `${latestName}内容没有这种语言，草稿有` }); continue; }
    if (!mine) { rows.push({ key: code, label, text: `${latestName}内容有这种语言，草稿删掉了` }); continue; }
    const a = row(mine), b = row(theirs);
    const parts: string[] = [];
    if (text(a.hero) !== text(b.hero)) parts.push("主说明");
    const sa = list(a.sections).map(row), sb = list(b.sections).map(row);
    for (let i = 0; i < Math.min(sa.length, sb.length); i++) {
      const what = [text(sa[i].title) !== text(sb[i].title) ? "标题" : "", text(sa[i].body) !== text(sb[i].body) ? "正文" : "",
        Number(sa[i].order) !== Number(sb[i].order) || text(sa[i].id) !== text(sb[i].id) ? "顺序或 ID" : ""].filter(Boolean).join("、");
      if (what) parts.push(`第 ${i + 1} 段${what}`);
    }
    if (sa.length !== sb.length) parts.push(`段落数 草稿 ${sa.length}、最新 ${sb.length}`);
    if (parts.length) rows.push({ key: code, label, text: `${parts.join("；")}不同` });
  }
  return rows;
}


export function F1RankHow({ ladder, onPendingChange, toast }: { ladder: F1VRankRow[]; onPendingChange: () => void; toast: (message: string) => void }) {
  const session = useAdminAuth((state) => state.session);
  const canRead = session?.role === "superadmin" || session?.authorities?.includes("network_f1_read") === true;
  const canWrite = session?.role === "superadmin" || session?.authorities?.includes("network_f1_write") === true;
  const [document, setDocument] = useState<PublishedContentDocument | null>(null);
  const [baseline, setBaseline] = useState<PublishedContentDocument | null>(null);
  const [locale, setLocale] = useState("en");
  const [newLocale, setNewLocale] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<{ unknown: boolean; comparison: F1RankHowComparison | null; matched?: boolean }>(() => ({
    unknown: session ? !!pendingF1RankHow(session.adminId) : false, comparison: null,
  }));
  const { unknown } = recovery;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const baselineStale = useRef(false);
  const preserveDraft = useRef(false);
  const refresh = useCallback(async (notice?: string) => {
    if (!canRead) return;
    setLoading(true); setError(null);
    const original = session ? pendingF1RankHow(session.adminId) : undefined;
    if (original) {
      setDocument(original.document); setBaseline(original.document); setReason(original.reason);
      setLocale(Object.keys(original.document.locales)[0] ?? "en"); setRecovery({ unknown: true, comparison: null });
      setLoading(false);
      return;
    }
    setRecovery({ unknown: false, comparison: null });
    try {
      const value = await fetchRankHowPolicyAdmin();
      if (preserveDraft.current) {
        setDocument(draft => draft ? { ...value, version: draft.version, locales: draft.locales } : value);
        setBaseline(value); baselineStale.current = false;
        setError(CONFLICT);
      } else {
        setDocument(value); setBaseline(value); setLocale(Object.keys(value.locales)[0] ?? "en"); setReason("");
        if (notice) setError(notice);
      }
    } catch (cause) {
      if (!preserveDraft.current) { setDocument(null); setBaseline(null); }
      setError(displayAdminReadError(cause));
    }
    finally { setLoading(false); }
  }, [canRead, session?.adminId]);
  useEffect(() => { void refresh(); }, [refresh]);
  /** 打开的确认框；发布框打开时按当时已保存的内容（saved）读回，一致才放「确认发布」。 */
  const [confirm, setConfirm] = useState<"save" | "publish" | null>(null);
  const [readback, setReadback] = useState<{ saved: PublishedContentDocument; state: "reading" } | { saved: PublishedContentDocument; state: "matched" | "changed"; current: PublishedContentDocument } | { saved: PublishedContentDocument; state: "failed"; message: string } | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [reasonLeft, setReasonLeft] = useState(false);
  const reasonRule = useReasonRule(confirm !== null);
  const hasChanges = useMemo(() => JSON.stringify(document) !== JSON.stringify(baseline), [document, baseline]);
  if (!canRead) return <Panel title="App 等级说明"><BlockState state="denied" title="这个账号不能查看等级说明" /></Panel>;

  const checkOriginal = async () => {
    if (!session || loading) return;
    setLoading(true); setError(null);
    setRecovery(current => ({ unknown: current.unknown, comparison: null }));
    try {
      const result = await queryF1RankHow(session.adminId);
      if (result.matched && !pendingF1RankHow(session.adminId)) {
        preserveDraft.current = false; baselineStale.current = false;
        setDocument(result.current); setBaseline(result.current); setReason(""); setRecovery({ unknown: false, comparison: null });
        toast("已核对：现在的等级说明就是原提交的内容");
      } else {
        setRecovery({ unknown: true, comparison: result.comparison, matched: result.matched });
      }
    } catch (cause) { setError(`这次没读到现在的等级说明，原提交仍待核对，可以再读一次 · ${displayAdminReadError(cause)}`); }
    finally { setLoading(false); onPendingChange(); }
  };
  const locked = saving || unknown || loading;
  const updateLocale = (value: Row) => document && setDocument({ ...document, locales: { ...document.locales, [locale]: value } });
  const addLocale = () => {
    if (!document) return;
    const normalized = newLocale.trim().toLowerCase().replace("_", "-");
    if (!/^(?:[a-z]{2}|fil)(?:-[a-z0-9]{2,8})?$/.test(normalized)) { setError("语言 格式无效，例如 en、zh、vi 或 zh-cn。"); return; }
    if (!document.locales[normalized] && Object.keys(document.locales).length >= 10) { setError("最多维护 10 种语言。"); return; }
    const empty = { hero: "", sections: [{ id: "section-1", title: "", body: "", order: 0 }] };
    setDocument({ ...document, locales: { ...document.locales, [normalized]: document.locales[normalized] ?? empty } });
    setLocale(normalized); setNewLocale(""); setError(null);
  };
  const removeLocale = () => {
    if (!document || Object.keys(document.locales).length <= 1) { setError("至少保留一种语言。"); return; }
    const next = { ...document.locales }; delete next[locale]; const nextLocale = Object.keys(next)[0];
    setDocument({ ...document, locales: next }); setLocale(nextLocale);
  };
  const readDraft = async (saved: PublishedContentDocument) => {
    if (!session) return;
    setReadback({ saved, state: "reading" });
    try {
      const result = await readF1RankHowDraftForPublish(session.adminId, saved);
      setReadback({ saved, state: result.matched ? "matched" : "changed", current: result.current });
    } catch (cause) { setReadback({ saved, state: "failed", message: displayAdminReadError(cause) }); }
  };
  const openConfirm = (kind: "save" | "publish") => {
    setConfirm(kind); setReason(""); setReasonLeft(false); setConfirmError(null); setReadback(null);
    if (kind === "publish" && baseline) void readDraft(baseline);
  };
  const closeConfirm = () => { if (saving) return; setConfirm(null); setReadback(null); setConfirmError(null); };
  const submit = async () => {
    if (!document || !canWrite || !session || locked || !confirm) return;
    if (confirm === "publish" && readback?.state !== "matched") return;
    if (!reasonRule.ok(reason)) { setReasonLeft(true); return; }
    if (baselineStale.current) { closeConfirm(); await refresh(); return; }
    setSaving(true); setError(null); setConfirmError(null); setRecovery({ unknown: false, comparison: null });
    try {
      const value = confirm === "publish" && readback?.state === "matched"
        ? await publishF1RankHowDraft(session.adminId, readback.saved, readback.current, reason.trim())
        : await saveF1RankHowDraft(session.adminId, document, reason.trim());
      preserveDraft.current = false;
      setDocument(value); setBaseline(value); setReason(""); setConfirm(null); setReadback(null);
      toast(`${value.status === "PUBLISHED" ? "已发布" : "已保存草稿"}，修订号 ${value.revision}`);
    } catch (cause) {
      const unknownOutcome = cause instanceof OutcomeUnknownError;
      const conflict = !unknownOutcome && (cause as { reasonCode?: string }).reasonCode === "RANK_HOW_POLICY_VERSION_CONFLICT";
      // 结果未知、版本冲突：关框，由页面顶上的提示条说清（结果未知不能重发）；其他失败留在框里，理由还在。
      if (unknownOutcome || conflict) { setConfirm(null); setReadback(null); }
      else setConfirmError(displayAdminError(cause));
      setRecovery({ unknown: unknownOutcome, comparison: null });
      if (conflict) {
        const keepEdits = confirm === "save";
        baselineStale.current = keepEdits;
        preserveDraft.current = keepEdits;
        if (!keepEdits) { setDocument(null); setBaseline(null); }
        await refresh(keepEdits ? undefined : "等级说明已更新，请核对刚读到的最新内容。");
      }
    }
    finally { setSaving(false); onPendingChange(); }
  };

  const comparison = recovery.comparison;
  const baseStatus = baseline?.status === "UNPUBLISHED" ? "DRAFT" : baseline?.status;
  const current = row(document?.locales[locale]);
  const sections = list(current.sections).map(row);
  const setSection = (index: number, key: string, next: unknown) => updateLocale({ ...current, sections: sections.map((item, i) => i === index ? { ...item, [key]: next } : item) });
  const addSection = () => {
    const ids = new Set(sections.map((section) => text(section.id).trim()));
    let suffix = sections.length + 1;
    while (ids.has(`section-${suffix}`)) suffix++;
    updateLocale({ ...current, sections: [...sections, { id: `section-${suffix}`, title: "", body: "", order: sections.length }] });
  };
  const preview = [...sections].map((item, index) => ({ item, index })).sort((a, b) => (Number(a.item.order) || 0) - (Number(b.item.order) || 0));
  const previewLegacy = [current.hero, ...sections.flatMap((item) => [item.title, item.body])].some((value) => text(value).includes(`{${LEGACY_REFERRAL_SLOT}}`));

  /* 操作栏：左边一句现在的状态，右边「保存草稿」「发布」，位置不变只变能不能点（OP-126）。修订号 0 是内置默认内容，保存过草稿才能发布。 */
  const builtIn = baseline?.revision === 0;
  const legacyAt = baseline && baseStatus === "DRAFT" && !builtIn ? rankHowPublishIssue(baseline) : undefined;
  const appReads = baseline && rankHowAppUsesDefault(baseline) ? "是内置默认说明" : "仍是上一次发布的版本";
  const busyReason = unknown ? "保存结果未知，请先重新读取核对" : loading ? "正在加载" : undefined;
  const barNote = unknown ? undefined
    : hasChanges ? "有没保存的改动。保存草稿不改 App 正在读的版本，保存后才能发布。"
      : builtIn ? "现在是内置默认说明，还没保存过；改动并保存草稿后才能发布。"
        : legacyAt ? `草稿已保存，但${legacyAt}里有旧变量「好友自购要求」，移除并保存后才能发布。`
          : baseStatus === "DRAFT" ? `草稿已保存，还没发布；App 读的${appReads}。`
            : "App 读的就是这一版，没有要发布的草稿。";
  const saveBlocked = busyReason ?? (!hasChanges ? "没有改动" : undefined);
  const publishBlocked = busyReason ?? (hasChanges || builtIn ? "先保存草稿，发布只发已保存的内容"
    : legacyAt ? "草稿里有旧变量，移除并保存后才能发布"
      : baseStatus !== "DRAFT" ? "这一版已经发布；改动并保存草稿后才能再发布" : undefined);
  const previewTag = unknown ? <StatusTag tone="neutral">保存结果未知</StatusTag>
    : hasChanges ? <StatusTag tone="neutral">没保存，App 看不到</StatusTag>
      : builtIn ? <StatusTag tone="neutral">还没保存过</StatusTag>
        : baseStatus === "DRAFT" ? <StatusTag tone="neutral">草稿，App 还看不到</StatusTag>
          : <StatusTag tone="ok">App 正在读这一版</StatusTag>;
  const reasonBlocked = !reasonRule.ready ? reasonRule.error || "正在加载，稍候即可提交。" : !reasonRule.ok(reason) ? reasonRule.hint(reason) : undefined;
  const reasonField = (placeholder: string) => (
    <Field label="操作理由" required hint={reasonRule.ready ? `至少 ${reasonRule.min} 字` : undefined}
      help={reasonRule.ready ? undefined : reasonRule.error || "正在加载，稍候即可提交。"}
      error={reasonLeft && reasonRule.ready && !reasonRule.ok(reason) ? reasonRule.hint(reason) : undefined}>
      {(control) => <Textarea {...control} rows={3} value={reason} disabled={saving} placeholder={placeholder}
        count={reasonRule.ready ? `${visibleReasonLength(reason)}/${reasonRule.max}` : undefined}
        onBlur={() => setReasonLeft(true)} onChange={(event) => setReason(event.target.value)} />}
    </Field>
  );

  // 结果未知时编辑器里是原提交，不是后端现在的内容：状态行写原提交，不写成当前状态。
  const original = unknown && session ? pendingF1RankHow(session.adminId) : undefined;
  const statusLine = original ? <span className="f1-how-status">
    <StatusTag tone="warn" icon={CircleHelp}>原提交</StatusTag>
    <span>{original.document.status === "PUBLISHED" ? "发布" : "保存草稿"}</span>
    <span>基于修订号 {original.document.revision}</span>
    <span><ListTime value={original.createdAt} />（{businessZone().label}）提交</span>
  </span> : document && <span className="f1-how-status">
    {baseStatus === "PUBLISHED" ? <StatusTag tone="ok">已发布</StatusTag> : <StatusTag tone="neutral">草稿</StatusTag>}
    <span>版本 {document.version || "—"}<Explain label="技术信息" content={`修订号 ${document.revision}：每保存一次加 1，核对「已被别人改过」时用。`} /></span>
    {document.revision === 0 && <StatusTag tone="warn" icon={CircleHelp} explain="还没保存过，或者读取时用的是内置的默认说明。这不代表运营已经保存或发布过。">内置默认内容</StatusTag>}
  </span>;

  return (
    <Panel data-testid={`published-content-${KIND}`} title="App 等级说明" icon={BookOpenText} tone="role-4"
      sub={baseline ? (rankHowAppUsesDefault(baseline) ? "还没发布过，App 读的是内置默认说明" : "App 读的是最近一次发布的版本") : undefined}
      explain="App「等级怎么升」页面的说明文字，按语言分开写。保存草稿不替换 App 正在读的版本；发布只发已保存的草稿，App 下一次读取成功就换成新内容，缺用户的语言或缺固定段落时可能显示不全。都直接生效，不走审批。"
      actions={<Button size="sm" icon={<RefreshCw size={14} aria-hidden />} loading={loading} onClick={() => void (unknown ? checkOriginal() : refresh())}>刷新</Button>}>
      {unknown && <Notice tone="warn" title={recovery.matched ? "内容和原提交相符" : "保存结果未知"} actionBelow
        action={<Button size="sm" loading={loading} onClick={() => void checkOriginal()}>重新读取核对</Button>}>
        {recovery.matched ? <p>{F1_RANK_HOW_MATCHED_PENDING_TEXT}</p> : comparison
          ? <p>{`现在的内容和原提交对不上：${[!comparison.version.matches && "版本", !comparison.status.matches && "状态", !comparison.contentMatches && "各语言内容", !comparison.revision.matches && "保存次数"].filter(Boolean).join("、")}不同。请到「操作记录与审批」核对。`}</p>
          : <p>提交时没收到确定结果，可能已经保存。不能按原操作重发，先刷新核对；你填的内容还在下面。</p>}
      </Notice>}
      {preserveDraft.current && document && baseline && (() => {
        const diff = draftDiff(document, baseline);
        return <Notice tone="warn" title="版本已变化，草稿已保留">
          <p>{diff.length ? `有人先保存了修订号 ${baseline.revision}。下面是你的草稿和最新内容不同的地方；保存会用草稿替换最新内容。` : `有人先保存了修订号 ${baseline.revision}，内容和你的草稿相同。`}</p>
          {diff.length > 0 && <dl className="f1-how-diff">{diff.map((item) => <div key={item.key}><dt>{item.label}</dt><dd>{item.text}</dd></div>)}</dl>}
        </Notice>;
      })()}
      {error && !(preserveDraft.current && error === CONFLICT) && <Notice tone={document ? "warn" : "danger"}>{error}</Notice>}
      {loading && !document ? <BlockState state="loading" title="正在加载等级说明" />
        : !document ? <BlockState state="error" title="等级说明加载失败，现在的状态没确认" detail={error ?? undefined} onRetry={() => void refresh()} />
          : <>
            <div className="f1-how-head">{statusLine}</div>
            <div className="rd-split f1-how" data-detail="" data-preview="">
              <div className="f1-how-edit">
                <div className="f1-how-locales">
                  <Segments label="内容语言" value={locale} items={Object.keys(document.locales).map((key) => ({ value: key, label: LOCALE_NAMES[key] ?? key }))} onChange={setLocale} />
                  {canWrite && <span className="f1-how-locale-tools">
                    <Select aria-label="新增语言" placeholder="选语言" value={newLocale} disabled={locked} onChange={setNewLocale}
                      options={Object.entries(LOCALE_NAMES).filter(([key]) => PUBLISH_LOCALES.includes(key) && !document.locales[key]).map(([key, name]) => ({ value: key, label: name }))} />
                    <Button size="sm" icon={<Plus size={14} aria-hidden />} disabled={locked} onClick={addLocale}>新增语言</Button>
                    <Button size="sm" variant="ghost" icon={<Trash2 size={14} aria-hidden />} disabled={locked} onClick={removeLocale}>删除这种语言</Button>
                  </span>}
                </div>
                <div className="rd-form-grid" data-cols="2" data-dense="">
                  <Field label="版本号" hint="最多 64 字"><Input maxLength={64} value={document.version} disabled={!canWrite || locked} onChange={(event) => setDocument({ ...document, version: event.target.value })} /></Field>
                </div>
                <Field label="页面主说明" hint="最多 500 字">
                  <Textarea rows={3} maxLength={500} value={text(current.hero)} disabled={!canWrite || locked} onChange={(event) => updateLocale({ ...current, hero: event.target.value })} />
                </Field>
                <div className="f1-how-sections" aria-label="规则段落">
                  <h3 className="f1-subhead">规则段落 <span className="f1-weak">{sections.length} 段，点开编辑</span></h3>
                  {sections.map((item, index) => (
                    <Fold key={index} inset title={<span className="f1-how-section-title">{text(item.title) || <span className="f1-weak">没有标题</span>}</span>}
                      summary={`第 ${Number.isSafeInteger(item.order) ? item.order : 0} 位`}>
                      <div className="f1-how-section">
                        <div className="rd-form-grid" data-cols="2" data-dense="">
                          <Field label="段落 ID" hint="最多 64 字"><Input maxLength={64} value={text(item.id)} disabled={!canWrite || locked} onChange={(event) => setSection(index, "id", event.target.value)} /></Field>
                          <Field label="顺序" hint="数字小的在前"><Input type="number" min={0} step={1} value={Number.isSafeInteger(item.order) ? String(item.order) : "0"} disabled={!canWrite || locked} onChange={(event) => setSection(index, "order", Number(event.target.value))} /></Field>
                        </div>
                        <Field label="标题" hint="最多 256 字"><Input maxLength={256} value={text(item.title)} disabled={!canWrite || locked} onChange={(event) => setSection(index, "title", event.target.value)} /></Field>
                        <Field label="正文" hint="最多 10000 字"><Textarea rows={4} maxLength={10000} value={text(item.body)} disabled={!canWrite || locked} onChange={(event) => setSection(index, "body", event.target.value)} /></Field>
                        {canWrite && <div className="f1-how-section-tools"><Button size="sm" variant="ghost" icon={<Trash2 size={14} aria-hidden />} disabled={locked} onClick={() => updateLocale({ ...current, sections: sections.filter((_, i) => i !== index) })}>删除段落</Button></div>}
                      </div>
                    </Fold>
                  ))}
                  {sections.length === 0 && <p className="f1-empty">这种语言还没有段落；至少要有一段才能保存。</p>}
                  {canWrite && sections.length < 100 && <div><Button size="sm" icon={<Plus size={14} aria-hidden />} disabled={locked} onClick={addSection}>新增段落</Button></div>}
                </div>
                <Fold inset title="技术信息" summary={`${LOCALE_NAMES[locale] ?? locale}的原始内容，只读`}>
                  <pre className="f1-json">{JSON.stringify(document.locales[locale], null, 2)}</pre>
                </Fold>
              </div>
              <aside className="f1-how-phone" aria-label="App 上的样子">
                <div className="f1-how-phone-head"><Smartphone size={14} aria-hidden />App 上的样子（示意） · {LOCALE_NAMES[locale] ?? locale}
                  {previewTag}</div>
                <div className="f1-how-phone-body">
                  {text(current.hero) ? <p className="f1-how-hero" data-user-content="">{slots(text(current.hero))}</p> : <p className="f1-weak">主说明还没写</p>}
                  {preview.map(({ item, index }) => (
                    <section key={index} className="f1-how-card" data-user-content="">
                      <h4>{text(item.title) ? slots(text(item.title)) : <span className="f1-weak">没有标题</span>}</h4>
                      <p>{text(item.body) ? slots(text(item.body)) : <span className="f1-weak">没有正文</span>}</p>
                    </section>
                  ))}
                  <p className="f1-how-note">示意：灰底的占位在 App 上换成实时等级数据<Explain label="预览和 App 的差别" content={`实际排版以 App 为准：App 按「顺序」从小到大排，占位按当时的 ${ladder.length} 级数据替换。`} /></p>
                  {previewLegacy && <p className="f1-how-note">橙底的旧变量不会换成数据，移除并保存草稿后才能发布</p>}
                </div>
              </aside>
            </div>
            {canWrite && <div className="f1-how-save">
              <div className="rd-toolbar" data-end="">
                <span className="rd-toolbar-note">{barNote}</span>
                <Button disabledReason={saveBlocked} onClick={() => openConfirm("save")}>保存草稿</Button>
                <Button variant="primary" icon={<Upload size={14} aria-hidden />} disabledReason={publishBlocked} onClick={() => openConfirm("publish")}>发布</Button>
              </div>
            </div>}
            {confirm === "save" && baseline && <Modal title="保存 App 等级说明草稿" icon={ShieldCheck} sub={<StatusTag tone="neutral" filled>保存草稿，App 不变</StatusTag>} busy={saving} onClose={closeConfirm}
              footer={<><Button onClick={closeConfirm}>取消</Button><Button variant="primary" loading={saving} disabledReason={saveBlocked ?? reasonBlocked} onClick={() => void submit()}>保存草稿</Button></>}>
              <p className="f1-how-impact"><KeepText text="只保存草稿，App 正在读的版本不变。保存后再点「发布」才会换到 App 上。" /></p>
              {confirmError && <Notice tone="danger" title="没保存成功">{confirmError}</Notice>}
              <Facts>
                <Fact k="草稿">{`版本 ${document.version.trim() || "—"} · ${localeNames(document)}`}</Fact>
                <Fact k="这次改了">{draftDiff(document, baseline, builtIn ? "内置默认" : "已保存").map((item) => `${item.label}：${item.text}`).join("；") || "内容有改动"}</Fact>
              </Facts>
              {reasonField("例如：按新的等级规则更新「怎么升级」")}
            </Modal>}
            {confirm === "publish" && readback && <Modal title="发布 App 等级说明" icon={ShieldCheck} sub={<StatusTag tone="progress" filled icon={Zap}>立即生效</StatusTag>} busy={saving} onClose={closeConfirm}
              footer={<><Button onClick={closeConfirm}>取消</Button><Button variant="primary" loading={saving}
                disabledReason={publishBlocked ?? (readback.state === "reading" ? "正在读回已保存的草稿，读完才能发布"
                  : readback.state === "changed" ? "草稿刚被别人改过，关掉后刷新核对再发布"
                    : readback.state === "failed" ? "没读到已保存的草稿，重新读取后再发布" : reasonBlocked)}
                onClick={() => void submit()}>确认发布，立即生效</Button></>}>
              <p className="f1-how-impact">发布已保存的草稿，不走审批。App 下一次读取成功就换成这一版；缺用户的语言或缺固定段落时可能显示不全。</p>
              {readback.state === "changed" && <Notice tone="warn" title="草稿刚被别人改过">{readback.current.revision !== readback.saved.revision
                ? `你保存的是修订号 ${readback.saved.revision}，刚读回的是 ${readback.current.revision}。关掉后点「刷新」核对内容，再保存或发布。`
                : "刚读回的草稿和你保存的不一样。关掉后点「刷新」核对内容，再保存或发布。"}</Notice>}
              {readback.state === "failed" && <Notice tone="danger" title="没读到已保存的草稿" actionBelow
                action={<Button size="sm" onClick={() => void readDraft(readback.saved)}>重新读取</Button>}>{readback.message}</Notice>}
              {confirmError && <Notice tone="danger" title="没发布成功">{confirmError}</Notice>}
              <Facts>
                <Fact k="发布的草稿">{`版本 ${readback.saved.version.trim() || "—"} · ${localeNames(readback.saved)}`}</Fact>
                <Fact k="App 上"><Change from={rankHowAppUsesDefault(readback.saved) ? "内置默认说明" : "上一次发布的版本"} to="这份草稿" /></Fact>
                {readback.state === "reading" ? <Fact k="读回核对">正在读回已保存的草稿</Fact>
                  : readback.state === "matched" ? <Fact k="读回核对" tone="ok">{`刚读回的草稿和保存的一致 · 修订号 ${readback.current.revision}`}</Fact>
                    : readback.state === "changed" ? <Fact k="读回核对" tone="warn">{readback.current.revision !== readback.saved.revision ? `修订号对不上：${readback.saved.revision} → ${readback.current.revision}` : `修订号 ${readback.current.revision} 相同，内容对不上`}</Fact>
                      : <Fact k="读回核对" tone="danger">没读到，现在的草稿没确认</Fact>}
              </Facts>
              {reasonField("例如：说明定稿，三种语言已核对")}
            </Modal>}
          </>}
    </Panel>
  );
}

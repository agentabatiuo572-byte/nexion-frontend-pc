"use client";

/**
 * A3 App 分享与下载（W05 整组保存），保留原请求字段及验证：
 * 刷新失败清掉表单（BUG-093）；新保存按后台理由规则校验，原 body 由共用 store 保存，结果未知后只原样恢复。
 * 新加的只有界面：分区、每块旁边的「App 上的样子」、保存前的确认框；推荐渠道只填进表单，保存了才生效。
 * App 的拼法照 App share.ts：链接 = 分享基础链接 + 邀请码；外链模板里 {link}、{text} 各换第一个，编码后代入。
 */
import { blankCopiedContentLanguage, isEnglishCopy } from "@/lib/admin/content-language-rules";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { CircleOff, Download, FilePen, Globe, Home, Languages, Link2, RefreshCw, Share2, Smartphone, type LucideIcon } from "lucide-react";
import { BlockState, Button, Cell, Change, Check, DiffList, Explain, Fold, KeepText, Fact, Facts, Field, Input, Modal, Notice, Panel, Segments, StatusTag, Table, TableMessage, Td, Textarea, Th, Tr, type DiffRow } from "@/app/components/rd";
import { useReach } from "@/lib/nav/use-reach";
import { visibleReasonLength } from "@/lib/admin/a2-client";
import { isRetryExpired } from "@/lib/admin/pending-mutation-store";
import { type A3RecoveryProps } from "@/lib/admin/a3-mutations";
import { displayAdminError } from "@/lib/admin/error-messages";
import { useReasonRule } from "@/lib/admin/use-reason-rule";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { businessReadClock, businessZone } from "@/lib/admin/business-time";
import {
  changedOperatingLanguages,
  fetchPlatformExperienceConfig,
  INTERFACE_LANGUAGES,
  matchesSavedDownload,
  OPERATING_LANGUAGE_CODES,
  recommendedExperienceChannels,
  platformExperienceBody,
  type ExperienceSource,
  type PlatformExperienceConfig,
} from "@/lib/admin/platform-experience-client";

const CHANNEL_NAME: Record<string, string> = { zalo: "Zalo", telegram: "Telegram", whatsapp: "WhatsApp", messenger: "Messenger", sms: "短信", x: "X", copy: "复制链接", poster: "分享海报", system: "系统分享" };
const INTENT_NAME: Record<string, string> = { scheme: "打开应用", web: "打开链接", copy: "复制链接", poster: "生成海报", system: "系统分享" };
/**
 * App（origin/test 3359a77e）：团队页邀请卡固定有「分享海报」「复制链接」；外部渠道只在分享海报里出现，
 * 打开链接和打开应用两类合计取前 4 个（share-poster-sheet linkChannels），系统分享排在最后叫「更多」，
 * 网页版要浏览器支持、原生 App 照常显示（share.ts visibleChannels）。scheme 点了复制文案并引导去该 App 粘贴。
 */
const IN_APP: Record<string, { text: string; tone: "ok" | "neutral" | "warn"; icon?: LucideIcon; explain: string }> = {
  web: { text: "显示", tone: "ok", explain: "启用后出现在 App 的分享海报里，点了用链接模板打开对应网页或短信。打开链接和打开应用两类合计只显示前 4 个。" },
  scheme: { text: "显示", tone: "ok", explain: "启用后出现在 App 的分享海报里。点了复制邀请文案，提示用户去这个 App 粘贴；不计入分享次数。打开链接和打开应用两类合计只显示前 4 个。" },
  system: { text: "显示", tone: "ok", icon: Globe, explain: "启用后排在分享海报渠道的最后，叫「更多」，点了调起手机自带的分享。网页版要浏览器支持才显示。" },
  copy: { text: "App 固定有", tone: "neutral", icon: Smartphone, explain: "App 团队页和分享海报里固定有「复制链接」，这里关掉也还在。" },
  poster: { text: "App 固定有", tone: "neutral", icon: Smartphone, explain: "App 团队页固定有「分享海报」按钮，这里关掉也还在。" },
};
const SAMPLE_CODE = "AB12CD";
const NO_CHANGES = "还没有改动";
/** 发布必填语言的叫法（英语、中文、越南语），按九语目录里的中文名。 */
const operatingNames = (value: readonly string[]) => INTERFACE_LANGUAGES.filter((language) => value.includes(language.code)).sort((a, b) => a.code === "en" ? -1 : b.code === "en" ? 1 : 0).map((language) => language.zhName).join("、");

function projectedReleaseNotes(config: PlatformExperienceConfig, source = config.appDownload.source, required = config.operatingLanguages ?? OPERATING_LANGUAGE_CODES) {
  const notes = { ...config.appDownload.releaseNotes, vi: config.appDownload.releaseNotes.vi ?? "" };
  return source === "unavailable" ? notes : { ...notes, zh: blankCopiedContentLanguage(required, "zh", { text: notes.en }, { text: notes.zh }).text };
}

function trimStoredShareText(value: string | null | undefined) {
  // Share strings reach the server as entered. Java String.trim removes U+0000 through U+0020.
  return value?.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, "") ?? null;
}

function comparableChannels(channels: PlatformExperienceConfig["channels"]) {
  return channels.map((channel) => ({
    key: trimStoredShareText(channel.key),
    intentType: trimStoredShareText(channel.intentType),
    textTemplate: trimStoredShareText(channel.textTemplate),
    urlTemplate: trimStoredShareText(channel.urlTemplate),
    androidPackage: trimStoredShareText(channel.androidPackage),
    iosScheme: trimStoredShareText(channel.iosScheme),
    enabled: channel.enabled,
  }));
}

function comparableDownload(download: PlatformExperienceConfig["appDownload"]) {
  return {
    ...download,
    officialUrl: download.officialUrl.trim(),
    iosUrl: download.iosUrl.trim(),
    androidUrl: download.androidUrl.trim(),
    apkUrl: download.source === "unavailable" ? "" : download.apkUrl.trim(),
    version: download.version.trim(),
  };
}

function draftVsLatest(draft: PlatformExperienceConfig, latest: PlatformExperienceConfig): DiffRow[] {
  const rows: DiffRow[] = [];
  const add = (key: string, label: string, before: string | null | undefined, after: string | null | undefined) => {
    if ((before ?? "") !== (after ?? "")) rows.push({ key, label, before: before || "—", after: after || "—" });
  };
  const on = (value: boolean) => value ? "已启用" : "已停用";
  add("baseUrl", "分享基础链接", latest.baseUrl, draft.baseUrl);
  for (const key of [...new Set([...latest.channels, ...draft.channels].map((channel) => channel.key))]) {
    const was = latest.channels.find((channel) => channel.key === key), mine = draft.channels.find((channel) => channel.key === key);
    const name = CHANNEL_NAME[key] ?? key;
    if (!was || !mine) { add(`channel-${key}`, name, was ? "有" : "无", mine ? "有" : "无"); continue; }
    add(`channel-${key}-on`, `${name} · 状态`, on(was.enabled), on(mine.enabled));
    add(`channel-${key}-text`, `${name} · 文案模板`, was.textTemplate, mine.textTemplate);
    add(`channel-${key}-url`, `${name} · 链接模板`, was.urlTemplate, mine.urlTemplate);
  }
  const source = (value: string) => value === "unavailable" ? "暂不提供" : "官方渠道";
  add("source", "官方下载 · 来源", source(latest.appDownload.source), source(draft.appDownload.source));
  add("officialUrl", "官方安装页", latest.appDownload.officialUrl, draft.appDownload.officialUrl);
  add("version", "安装包版本", latest.appDownload.version, draft.appDownload.version);
  add("iosUrl", "iOS 下载链接", latest.appDownload.iosUrl, draft.appDownload.iosUrl);
  add("androidUrl", "Android 下载链接", latest.appDownload.androidUrl, draft.appDownload.androidUrl);
  const latestNotes = projectedReleaseNotes(latest);
  add("notesZh", "更新说明（中文）", latestNotes.zh, draft.appDownload.releaseNotes.zh);
  add("notesEn", "更新说明（英文）", latest.appDownload.releaseNotes.en, draft.appDownload.releaseNotes.en);
  add("notesVi", "更新说明（越南语）", latestNotes.vi, draft.appDownload.releaseNotes.vi);
  const langs = (value: PlatformExperienceConfig["interfaceLanguages"]) => value ? INTERFACE_LANGUAGES.filter((language) => language.base || value.includes(language.code)).map((language) => language.zhName).join("、") : value === null ? "读不出" : "只能查看";
  add("languages", "界面语言", langs(latest.interfaceLanguages), langs(draft.interfaceLanguages));
  if (latest.operatingLanguages !== undefined && draft.operatingLanguages) add("operatingLanguages", "发布必填", latest.operatingLanguages ? operatingNames(latest.operatingLanguages) : "读不出", operatingNames(draft.operatingLanguages));
  return rows;
}

/** App channelIntentUrl 的拼法：String.replace 只换第一个。 */
function assemble(textTemplate: string | null | undefined, urlTemplate: string | null | undefined, link: string) {
  const text = (textTemplate ?? "{link}").replace("{link}", link);
  const url = urlTemplate ? urlTemplate.replace("{link}", encodeURIComponent(link)).replace("{text}", encodeURIComponent(text)) : "";
  return { text, url };
}

export function A3Experience({ commands, recovery, onRecovered, nonce, toast }: A3RecoveryProps & { toast: (text: string, kind?: "success" | "error" | "warn" | "info") => void }) {
  const session = useAdminAuth((state) => state.session);
  const reach = useReach();
  const canRead = session?.role === "superadmin" || session?.authorities?.includes("platform_a3_read") === true;
  const canWrite = session?.role === "superadmin" || session?.authorities?.includes("platform_a3_write") === true;
  const [loadedForm, setLoadedForm] = useState<{ config: PlatformExperienceConfig; baseline: PlatformExperienceConfig } | null>(null);
  const setConfig = (config: PlatformExperienceConfig) => setLoadedForm(current => current && { ...current, config });
  const [reason, setReason] = useState("");
  const [reasonLeft, setReasonLeft] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [previewKey, setPreviewKey] = useState("");
  const [readReady, setReadReady] = useState(false);
  const conflictDraft = useRef(false);
  const chineseNotesEdited = useRef(false);
  const original = commands.find("experience");
  const reasonRule = useReasonRule(confirmOpen && !original);
  const savedForm = original?.original.kind === "experience" ? original.original : null;
  const config = confirmOpen && savedForm ? savedForm.config : loadedForm?.config ?? null;
  const baseline = confirmOpen && savedForm ? savedForm.baseline : loadedForm?.baseline ?? null;
  useEffect(() => {
    if (recovery?.original.kind !== "experience") return;
    setReason(recovery.reason); if (!conflictDraft.current) setError(null); setConfirmOpen(true); onRecovered();
  }, [recovery, onRecovered]);

  const refresh = useCallback(async () => {
    if (!canRead) return;
    setReadReady(false); setLoading(true); setSuccess(null);
    if (!conflictDraft.current) setError(null);
    try {
      const next = await fetchPlatformExperienceConfig();
      if (!conflictDraft.current) chineseNotesEdited.current = false;
      setLoadedForm(current => ({
        config: conflictDraft.current && current ? {
          ...current.config,
          version: next.version,
          interfaceLanguages: next.interfaceLanguages === null
            && current.config.interfaceLanguages?.join() === current.baseline.interfaceLanguages?.join()
            ? null : current.config.interfaceLanguages ?? next.interfaceLanguages,
          operatingLanguages: next.operatingLanguages === undefined ? undefined
            : changedOperatingLanguages(current.config.operatingLanguages, current.baseline.operatingLanguages) ?? next.operatingLanguages,
        } : { ...next, appDownload: { ...next.appDownload, releaseNotes: projectedReleaseNotes(next) } },
        baseline: next,
      }));
      setReadReady(true); return next;
    }
    catch (cause) {
      if (!conflictDraft.current) setLoadedForm(null);
      setError(previous => conflictDraft.current && previous ? `${previous}；${displayAdminError(cause)}` : displayAdminError(cause));
      return null;
    }
    finally { setLoading(false); }
  }, [canRead]);
  useEffect(() => {
    if (!commands.find("experience")) {
      setReadReady(false); setConfirmOpen(false); setReason(""); conflictDraft.current = false;
    }
    void refresh();
    // The parent changes nonce after original-result queries; the command store is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, nonce]);

  const changed = useMemo(() => {
    if (!config || !baseline) return [] as string[];
    const parts: string[] = [];
    if (trimStoredShareText(config.baseUrl) !== trimStoredShareText(baseline.baseUrl)) parts.push("分享基础链接");
    if (JSON.stringify(comparableChannels(config.channels)) !== JSON.stringify(comparableChannels(baseline.channels))) parts.push("分享渠道");
    const baselineDownload = { ...baseline.appDownload, releaseNotes: projectedReleaseNotes(baseline) };
    if (JSON.stringify(comparableDownload(config.appDownload)) !== JSON.stringify(comparableDownload(baselineDownload))) parts.push("官方应用下载");
    if (JSON.stringify(config.interfaceLanguages) !== JSON.stringify(baseline.interfaceLanguages)) parts.push("界面语言");
    if (changedOperatingLanguages(config.operatingLanguages, baseline.operatingLanguages)) parts.push("发布必填语言");
    return parts;
  }, [config, baseline]);
  const hasChanges = changed.length > 0;

  if (!canRead) return <BlockState state="denied" title="没有查看 App 分享与下载的权限" />;
  if (loading && !config) return <BlockState state="loading" title="正在加载 App 分享与下载…" />;
  if (!config) return <BlockState state="error" title="App 分享与下载加载失败" detail={<>{error} 读不到时不显示旧表单，免得按旧值保存。</>} onRetry={() => void refresh()} />;

  const patchChannel = (index: number, patch: Record<string, unknown>) => {
    setConfig({ ...config, channels: config.channels.map((channel, rowIndex) => rowIndex === index ? { ...channel, ...patch } : channel) });
  };
  const patchDownload = (patch: Partial<PlatformExperienceConfig["appDownload"]>) => setConfig({ ...config, appDownload: { ...config.appDownload, ...patch } });

  const reasonBlocked = original ? undefined
    : !reasonRule.ready ? reasonRule.error || "正在加载，稍候即可提交。"
      : reasonRule.hint(reason) || undefined;
  const save = async () => {
    if (!config || !canWrite || saving || loading || (!original && (!readReady || !hasChanges || reasonBlocked))) return;
    setSuccess(null);
    if (original && (reason.trim().length < 8 || reason.trim().length > 200)) { setError("操作理由必须为 8–200 字，请补充后再保存。"); return; }
    setSaving(true); setError(null);
    try {
      const record = original ?? commands.capture({ original: { kind: "experience", config, baseline: baseline! },
        path: "/api/admin/platform/config/experience", method: "PUT",
        body: JSON.stringify(await platformExperienceBody(config, reason, session?.operator ?? session?.username ?? "",
          changedOperatingLanguages(config.operatingLanguages, baseline?.operatingLanguages))),
        reason: reason.trim(), name: "App 分享与下载", change: `v${config.version} → v${config.version + 1} · ${changed.join("、")}` });
      await commands.send(record, Boolean(original));
      conflictDraft.current = false;
      setReadReady(false); setConfirmOpen(false); setReason("");
      const saved = await refresh();
      if (saved && (saved.version < config.version + 1
        || (saved.version === config.version + 1 && !matchesSavedDownload(JSON.parse(record.body).appDownload, saved.appDownload)))) {
        toast("刷新读到的下载配置与保存回执不一致，请核对当前版本、链接和三语更新说明。", "warn");
      } else if (saved) { setSuccess(`已保存，当前版本 v${saved.version}。`); toast(`App 分享与下载已保存，当前版本 v${saved.version}`, "success"); }
      else toast(`已保存，但页面刷新失败，正在重新加载。请不要重复提交。`, "warn");
    } catch (cause) {
      if (commands.find("experience")) {
        setConfirmOpen(false);
        toast("原操作已保留，请在页面上方查询原操作。", "warn");
        return;
      }
      setError(displayAdminError(cause));
      if (!original && (cause as { reasonCode?: string }).reasonCode === "PLATFORM_EXPERIENCE_VERSION_CONFLICT" && !commands.find("experience")) {
        // Keep the intended values and reason; only a successful GET supplies a new CAS baseline.
        conflictDraft.current = true; setReadReady(false); setConfirmOpen(false);
        await refresh();
      } else if (original && !commands.find("experience")) { toast(displayAdminError(cause), "error"); setConfirmOpen(false); await refresh(); }
    } finally { setSaving(false); }
  };

  const unavailable = config.appDownload.source === "unavailable";
  const fieldsLocked = !canWrite || loading || saving || Boolean(original) || !readReady;
  const link = config.baseUrl ? `${config.baseUrl}${SAMPLE_CODE}` : "";
  const webChannels = config.channels.filter((channel) => channel.intentType === "web" || channel.intentType === "scheme");
  const previewChannel = webChannels.find((channel) => channel.key === previewKey) ?? webChannels.find((channel) => channel.enabled) ?? webChannels[0];
  const assembled = previewChannel && link ? assemble(previewChannel.textTemplate, previewChannel.urlTemplate, link) : null;
  const visibleInApp = config.channels.filter((channel) => channel.enabled && (channel.intentType === "web" || channel.intentType === "scheme"));
  const systemInApp = config.channels.some((channel) => channel.enabled && channel.intentType === "system");
  // App 分享海报只取前 4 个打开链接、打开应用类渠道（share-poster-sheet linkChannels），排在后面的启用了也不显示。
  const hiddenInApp = visibleInApp.slice(4);
  // 预览里按 App 的顺序列名字，最后两个连在一起换行，不让「更多」单独掉一行。
  const posterChannels = [...visibleInApp.slice(0, 4).map((channel) => CHANNEL_NAME[channel.key] ?? channel.key), ...(systemInApp ? ["更多"] : [])];
  const languages = config.interfaceLanguages;
  const onLanguages = INTERFACE_LANGUAGES.filter((language) => language.base || languages === undefined || languages?.includes(language.code));
  // 发布必填：读不到这一项（旧系统）时编辑器按英文、中文、越南语都必填，这里照那个显示，只读。
  // 存的清单读不出（null）时不拿示意值顶替：只勾英文，等运营点「重新勾选」后逐个勾（两个清单各自选）。
  const operating = config.operatingLanguages;
  const requiredNow: readonly string[] = operating ?? (operating === null ? ["en"] : OPERATING_LANGUAGE_CODES);
  const unreadable = { interface: baseline?.interfaceLanguages === null, operating: baseline?.operatingLanguages === null };
  const blockedList = languages === null ? "先重新勾选「App 里可选」的语言" : operating === null ? "先重新勾选「发布时必填」的语言" : undefined;
  const saveDisabledReason = original ? "结果未知" : loading || !readReady ? "正在加载"
    : saving ? "正在提交" : blockedList ?? (hasChanges ? undefined : NO_CHANGES);
  const confirmDisabledReason = original && isRetryExpired(original) ? "已过期" : !canWrite ? "你只能查看"
    : !original && !hasChanges ? NO_CHANGES : reasonBlocked;
  const setDownloadMode = (source: ExperienceSource, operatingLanguages: PlatformExperienceConfig["operatingLanguages"]) => {
    const releaseNotes = !chineseNotesEdited.current && baseline
      ? { ...config.appDownload.releaseNotes, zh: projectedReleaseNotes(baseline, source, operatingLanguages ?? OPERATING_LANGUAGE_CODES).zh }
      : config.appDownload.releaseNotes;
    setConfig({ ...config, operatingLanguages, appDownload: { ...config.appDownload, source, releaseNotes } });
  };
  const setOperating = (languages: PlatformExperienceConfig["operatingLanguages"]) => setDownloadMode(config.appDownload.source, languages);
  const reselect = (key: "interfaceLanguages" | "operatingLanguages", on: boolean) => {
    if (key === "interfaceLanguages") setConfig({ ...config, interfaceLanguages: on ? ["en"] : null });
    else setOperating(on ? ["en"] : null);
  };
  const operatingChanged = changed.includes("发布必填语言");
  const onlyOperating = operatingChanged && changed.length === 1;
  const onlyUnavailableDownload = unavailable && baseline?.appDownload.source === "unavailable"
    && changed.length === 1 && changed[0] === "官方应用下载";
  const h3 = reach("/growth/quest", "growth_h3_read");
  const conflictRows = conflictDraft.current && baseline ? draftVsLatest(config, baseline) : [];

  const preview = (title: string, children: ReactNode) => <aside className="a3-preview" aria-label={`App 上的样子：${title}`}>
    <span className="a3-preview-label"><Smartphone size={14} aria-hidden />App 上的样子</span>
    {children}
  </aside>;

  return <div className="rd-tab-stack" data-testid="platform-experience-config" onChange={() => { setSuccess(null); }}>
    <div className="rd-toolbar a3-savebar" data-end="">
      <span className="rd-toolbar-note" data-tone={changed.length ? "warn" : undefined}>
        {changed.length ? `有未保存的修改：${changed.join("、")}` : <>{`版本 v${config.version}`}{config.updatedAt && <>{` · ${businessReadClock(config.updatedAt)} 加载（${businessZone().label}）`}<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></>}</>}
      </span>
      <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} disabled={loading || saving} loading={loading} onClick={() => void refresh()}>刷新</Button>
      {canWrite && <Button variant="primary" disabledReason={saveDisabledReason} onClick={() => {
        if (saveDisabledReason) return;
        setError(null); setReasonLeft(false); setConfirmOpen(true);
      }}>保存…</Button>}
    </div>
    {success && <Notice tone="ok">{success}</Notice>}
    {conflictDraft.current && !confirmOpen ? <Notice tone="warn" title="别人刚保存过这组配置，你的修改没有保存"
      action={<Button size="sm" loading={loading} disabled={saving} onClick={() => void refresh()}>刷新</Button>}>
      {readReady && baseline
        ? <>已读到最新版本 v{baseline.version}，你填的都还在。{conflictRows.length ? `和最新值不同的${conflictRows.length === 1 ? `是「${conflictRows[0].label}」` : `有 ${conflictRows.length} 处`}（左边最新、右边你的），核对后点上方「保存…」重新提交：` : "你填的和最新值一样，不用再保存。"}{conflictRows.length > 0 && <div className="a3-conflict-diff"><DiffList rows={conflictRows} /></div>}</>
        : loading ? "正在加载最新值，你填的都还在。"
          : <>最新值没读到，你填的都还在；先刷新再核对。{error?.includes("；") ? <span className="rd-note"> {error.split("；").slice(1).join("；")}</span> : null}</>}
    </Notice>
      : error && !confirmOpen && <Notice tone="danger" title={original ? undefined : "没有保存"}>{error}</Notice>}

    <Panel title="分享链接和渠道" icon={Share2} tone="role-2" sub={`${config.channels.length} 个渠道 · 启用 ${config.channels.filter((channel) => channel.enabled).length} 个`}
      explain="App 团队页的「复制链接」「分享海报」都用这里的分享链接；分享海报里的外部渠道按这里的设置显示，能不能打开还要看用户手机上有没有装对应应用。" >
      <div className="a3-with-preview">
        <div className="rd-form-stack">
          <div id="a3-sharing"><Field label="分享基础链接" help="App 把用户的邀请码直接接在后面，不自动补斜杠">
            {(control) => <Input {...control} aria-label="分享基础链接" placeholder="https://… 结尾通常是 / 或 =" value={config.baseUrl} disabled={fieldsLocked} onChange={(event) => setConfig({ ...config, baseUrl: event.target.value })} />}
          </Field></div>
          {config.channels.length === 0 ? <Notice tone="warn" title="还没有设置分享渠道" action={canWrite && <Button size="sm" disabled={fieldsLocked} onClick={() => setConfig({ ...config, channels: recommendedExperienceChannels() })}>填入推荐的 9 个渠道</Button>}>
            App 里只有固定的复制链接和分享海报，海报里没有外部渠道。<KeepText text="填入推荐渠道后要保存才生效。" />
          </Notice> : <Table label="分享渠道">
            <thead><tr><Th>渠道</Th><Th>启用</Th><Th>在 App 里</Th><Th>文案模板</Th><Th>链接模板</Th></tr></thead>
            <tbody>
              {config.channels.map((channel, index) => {
                const inApp = !channel.enabled && (channel.intentType === "web" || channel.intentType === "scheme" || channel.intentType === "system") ? { text: "没启用", tone: "neutral" as const, icon: CircleOff, explain: "没启用的渠道不出现在 App 的分享海报里。" }
                  : hiddenInApp.includes(channel) ? { text: "不显示", tone: "warn" as const, icon: CircleOff, explain: "分享海报里打开链接和打开应用两类合计只显示前 4 个，这个排在后面。要显示，先关掉前面的一个。" } : IN_APP[channel.intentType];
                const name = CHANNEL_NAME[channel.key] ?? channel.key;
                return <Tr key={channel.key} selected={previewChannel?.key === channel.key}>
                  <Td><Cell main={name} sub={INTENT_NAME[channel.intentType] ?? "未知方式"} /></Td>
                  <Td><Check label={<span className="rd-sr-only">{name} 启用</span>} aria-label={`${channel.key} 启用`} checked={channel.enabled} disabled={fieldsLocked} onChange={(event) => patchChannel(index, { enabled: event.target.checked })} /></Td>
                  <Td>{inApp ? <StatusTag tone={inApp.tone} icon={inApp.icon} explain={inApp.explain}>{inApp.text}</StatusTag> : "—"}</Td>
                  <Td><Input aria-label={`${channel.key} 文案模板`} placeholder="可以用 {link}" value={channel.textTemplate ?? ""} disabled={fieldsLocked} onChange={(event) => patchChannel(index, { textTemplate: event.target.value })} onFocus={() => (channel.intentType === "web" || channel.intentType === "scheme") && setPreviewKey(channel.key)} /></Td>
                  <Td>{channel.intentType === "web" || channel.urlTemplate
                    ? <Input aria-label={`${channel.key} 链接模板`} placeholder="https://…{link} 或 {text}" value={channel.urlTemplate ?? ""} disabled={fieldsLocked} onChange={(event) => patchChannel(index, { urlTemplate: event.target.value })} onFocus={() => channel.intentType === "web" && setPreviewKey(channel.key)} />
                    : <span className="rd-note">不用填<Explain label="为什么不用填" content="只有打开链接类渠道用链接模板；其他类型填了会保存不了。" /></span>}</Td>
                </Tr>;
              })}
            </tbody>
          </Table>}
        </div>
        {preview("分享", <>
          <dl className="a3-preview-rows">
            <div><dt>分享出去的链接</dt><dd>{link ? <span className="a3-preview-link">{config.baseUrl}<mark>{SAMPLE_CODE}</mark></span> : <span className="a3-preview-empty">无，仍能打开分享、复制邀请码，暂不能通过链接分享</span>}</dd></div>
            <div><dt>分享海报里的外部渠道</dt><dd>{posterChannels.length ? <>{posterChannels.slice(0, -2).map((name) => `${name}、`).join("")}<span className="rd-keep">{posterChannels.slice(-2).join("、")}</span></> : "无"}<span className="a3-preview-sub">{hiddenInApp.length > 0 && <span className="rd-keep">{hiddenInApp.map((channel) => CHANNEL_NAME[channel.key] ?? channel.key).join("、")} 排在第 4 个之后，不显示；</span>}<span className="rd-keep">固定有保存图片、复制链接</span></span></dd></div>
          </dl>
          {webChannels.length > 0 && <>
            <Segments label="看哪个渠道" value={previewChannel?.key ?? ""} onChange={(value) => setPreviewKey(String(value))} items={webChannels.map((channel) => ({ value: channel.key, label: CHANNEL_NAME[channel.key] ?? channel.key }))} />
            {assembled ? <dl className="a3-preview-rows">
              <div><dt>发出去的文案</dt><dd className="a3-preview-text">{assembled.text}</dd></div>
              {previewChannel?.intentType === "scheme"
                ? <div><dt>点了之后</dt><dd>复制上面的文案，提示去 {CHANNEL_NAME[previewChannel.key] ?? previewChannel.key} 粘贴</dd></div>
                : <div><dt>打开的网址</dt><dd className="a3-preview-link">{assembled.url || "—"}</dd></div>}
            </dl> : <p className="rd-note">填了分享基础链接才拼得出来</p>}
          </>}
          <p className="a3-preview-note">{SAMPLE_CODE} 是示例邀请码，每个用户换成自己的。<Explain label="文案模板什么时候不用" content="推荐奖励关着时，App 不用这里的文案模板，改用 App 自带的一句话。" /></p>
        </>)}
      </div>
    </Panel>

    <Panel title="官方应用下载" icon={Download} tone="role-2" sub={unavailable ? "暂不提供" : `官方渠道 · 版本 ${config.appDownload.version || "—"}`}
      actions={<a href="#app-versions" className="rd-btn" data-size="sm" data-variant="secondary">管理 App 版本</a>}
      explain="用户在注册成功页和下载入口看到的官方安装信息。这里只登记链接和说明，不上传安装包，也不强制用户更新。">
      <div className="a3-with-preview">
        <div className="rd-form-stack">
          <Field label="来源" explain="选「暂不提供」可提前保存官方安装页、平台链接、版本和三语更新说明。用户在此期间无法下载。">
            {() => <Segments label="安装包来源" value={config.appDownload.source} onChange={(value) => !fieldsLocked && setDownloadMode(value as ExperienceSource, operating)}
              items={[{ value: "official", label: "官方渠道", disabled: fieldsLocked }, { value: "unavailable", label: "暂不提供", disabled: fieldsLocked }]} />}
          </Field>
          <div id="a3-installer" className="rd-form-grid" data-cols="2">
            <Field label="官方安装页" required={!unavailable} help="HTTPS，可以带 #download 这类页面锚点">
              {(control) => <Input {...control} aria-label="官方安装链接" value={config.appDownload.officialUrl} disabled={fieldsLocked} onChange={(event) => patchDownload({ officialUrl: event.target.value })} />}
            </Field>
            <Field label="版本" required={!unavailable}>
              {(control) => <Input {...control} aria-label="安装包版本" value={config.appDownload.version} disabled={fieldsLocked} onChange={(event) => patchDownload({ version: event.target.value })} />}
            </Field>
            <Field label="iOS 下载链接" help="可不填；HTTPS，不能带锚点">
              {(control) => <Input {...control} aria-label="iOS 官方下载链接" value={config.appDownload.iosUrl} disabled={fieldsLocked} onChange={(event) => patchDownload({ iosUrl: event.target.value })} />}
            </Field>
            <Field label="Android 下载链接" help="可不填；HTTPS，不能带锚点">
              {(control) => <Input {...control} aria-label="Android 官方下载链接" value={config.appDownload.androidUrl} disabled={fieldsLocked} onChange={(event) => patchDownload({ androidUrl: event.target.value })} />}
            </Field>
            {([["zh", "中文"], ["en", "英文"], ["vi", "越南语"]] as const).map(([code, name]) => {
              const required = !unavailable && code !== "vi" && requiredNow.includes(code);
              const note = config.appDownload.releaseNotes[code] ?? "";
              const help = code !== "zh" || unavailable ? undefined : !required ? "选填，留空时按英文保存"
                : isEnglishCopy({ text: config.appDownload.releaseNotes.en }, { text: note }) ? "当前中文说明与英文相同。" : undefined;
              return <Field key={code} label={`更新说明（${name}）`} required={required} help={help}>
                {(control) => <Textarea {...control} aria-label={`${name}发布说明`} rows={2} value={note} disabled={fieldsLocked} onChange={(event) => {
                  if (code === "zh") chineseNotesEdited.current = true;
                  patchDownload({ releaseNotes: { ...config.appDownload.releaseNotes, [code]: event.target.value } });
                }} />}
              </Field>;
            })}
          </div>
          {unavailable && <p className="rd-note">以上各项均可选填。清空某项后保存，即可删除该项的预存内容。</p>}
          <p className="rd-note">APK 链接：{config.appDownload.apkUrl || "—"}（{unavailable ? "保存时清空" : "这里不能改，保存时不变"}）</p>
        </div>
        {preview("下载", unavailable
          ? <div className="a3-download" data-empty=""><b>暂不提供官方安装包</b><span>用户看到下载暂不可用，没有可点的链接</span></div>
          : <div className="a3-download">
            <b>UVEL {config.appDownload.version || "—"}</b>
            <span className="a3-preview-text">{config.appDownload.releaseNotes.zh || config.appDownload.releaseNotes.en || "—"}</span>
            <span className="a3-preview-link">{config.appDownload.officialUrl || "官方安装页还没填"}</span>
            <span className="a3-preview-sub">iOS {config.appDownload.iosUrl ? "有直链" : "没有直链"} · Android {config.appDownload.androidUrl ? "有直链" : "没有直链"}</span>
          </div>)}
      </div>
    </Panel>

    <Fold title="界面语言" icon={Languages} tone="role-3" alert={unreadable.interface || unreadable.operating} summary={`${languages ? `开启 ${onLanguages.length} 种，共 ${INTERFACE_LANGUAGES.length} 种` : languages === null ? "App 里可选 读不出" : "开关只能查看"} · 发布必填 ${operating === null ? "读不出" : operatingNames(requiredNow)}`}
      explain={<>
        <p>关闭后，用户在语言列表里看不到这种语言；正在用它的用户改用账号或手机系统的语言，都没开启时用英文。英文始终开启。</p>
        <p>App 下次读到配置后才变；重新开启后，用户原来选的语言会恢复。</p>
        <p>印尼语、马来语、菲律宾语、俄语、哈萨克语、乌兹别克语开启后，App 的说明和文档内容目前仍按英文读取。</p>
      </>}>
      <div className="a3-with-preview">
        <div id="a3-languages" className="rd-form-stack">
          {([
            { key: "interfaceLanguages", on: languages !== null, bad: unreadable.interface, name: "App 里可选", impact: "修好前 App 读不到平台配置，新用户注册和切换语言会失败。" },
            { key: "operatingLanguages", on: operating !== null, bad: unreadable.operating, name: "发布时必填", impact: "修好前后台保存活动、公告、推送等内容会失败。" },
          ] as const).filter((list) => list.bad).map((list) => list.on
            ? <Notice key={list.key} tone="progress" title={`正在重新勾选「${list.name}」：英文必选，其余逐个勾选，保存后才生效`}
              action={canWrite && <Button size="sm" disabled={fieldsLocked} onClick={() => reselect(list.key, false)}>撤销</Button>} />
            : <Notice key={list.key} tone="warn" title={`保存的「${list.name}」读不出，需要重新勾选后保存`}
              action={canWrite && <Button size="sm" disabled={fieldsLocked} onClick={() => reselect(list.key, true)}>重新勾选</Button>}>
              {list.impact}{canWrite ? "" : "请有修改权限的同事重新勾选。"}
            </Notice>)}
          <Table label="界面语言和发布必填">
            <thead><tr>
              <Th>语言</Th>
              <Th icon={Smartphone}>App 里可选<Explain label="App 里可选是什么" content="开着的语言出现在 App 的语言列表里，用户可以选。" /></Th>
              <Th icon={FilePen}>发布时必填<Explain label="发布时必填是什么" content={<><p>后台发布活动、课程、公告等内容时，勾上的语言必须填。没勾的语言可以不填，App 在这种语言下显示英文。</p><p>改了以后，下次打开内容编辑器时按新的检查；已发布的内容不变。</p></>} /></Th>
            </tr></thead>
            <tbody>
              {INTERFACE_LANGUAGES.map((language) => {
                const operatingCode = OPERATING_LANGUAGE_CODES.find((code) => code === language.code);
                return <Tr key={language.code}>
                  <Td><Cell main={language.nativeName} sub={`${language.zhName} · ${language.code}`} /></Td>
                  <Td>
                    <Check label={<><span className="rd-sr-only">{language.zhName} App 里可选</span>{language.base && <span className="rd-note">始终</span>}</>} aria-label={`${language.zhName} 开启`}
                      checked={language.base || languages === undefined || languages?.includes(language.code) === true}
                      disabled={fieldsLocked || language.base || !languages}
                      onChange={(event) => languages && setConfig({ ...config, interfaceLanguages: INTERFACE_LANGUAGES.map((item) => item.code).filter((code) => code === language.code ? event.target.checked : languages.includes(code)) })} />
                  </Td>
                  <Td>{operatingCode
                    ? <Check label={<><span className="rd-sr-only">{language.zhName} 发布时必填</span>{operatingCode === "en" && <span className="rd-note">始终</span>}</>} aria-label={`${language.zhName} 发布必填`}
                      checked={requiredNow.includes(operatingCode)}
                      disabled={fieldsLocked || operatingCode === "en" || !operating}
                      onChange={(event) => operating && setOperating(OPERATING_LANGUAGE_CODES.filter((code) => code === operatingCode ? event.target.checked : operating.includes(code)))} />
                    : <span className="rd-note">暂不支持<Explain label={`${language.zhName}为什么不能设为必填`} content="不能设为必填。App 在这种语言下显示英文。" /></span>}</Td>
                </Tr>;
              })}
            </tbody>
          </Table>
          {(languages === undefined || operating === undefined) && <p className="rd-note">{languages === undefined && operating === undefined ? "系统支持后才能在这里开关界面语言、设置发布必填；现在英文、中文、越南语都必填。"
            : languages === undefined ? "系统支持后，可以在这里开关界面语言，现在只能查看。"
            : "系统支持后才能设置发布必填，现在英文、中文、越南语都必填。"}</p>}
        </div>
        {preview("语言", languages === null
          ? <div className="a3-download" data-empty=""><b>读不到语言列表</b><span>App 读平台配置会失败</span></div>
          : <ul className="a3-preview-langs" aria-label="App 语言列表">
            {onLanguages.map((language) => <li key={language.code}>{language.nativeName}</li>)}
          </ul>)}
      </div>
    </Fold>

    <Panel title="首页开关" icon={Home} tone="role-other" sub="只读 · 在用户任务管理里改"
      explain="App 首页的新手任务和周促销入口。这里只显示，开关在「用户任务管理」里；开着也要有进行中的任务才会显示。">
      <dl className="a3-readonly">
        <div><dt>首页新手任务</dt><dd><StatusTag tone={config.homeNewcomerTasksEnabled ? "ok" : "neutral"} icon={config.homeNewcomerTasksEnabled ? undefined : CircleOff}>{config.homeNewcomerTasksEnabled ? "已开启" : "已关闭"}</StatusTag></dd></div>
        <div><dt>首页周促销</dt><dd><StatusTag tone={config.homeWeeklyPromoEnabled ? "ok" : "neutral"} icon={config.homeWeeklyPromoEnabled ? undefined : CircleOff}>{config.homeWeeklyPromoEnabled ? "已开启" : "已关闭"}</StatusTag></dd></div>
        {h3 && <div><dt>去修改</dt><dd><Link className="rd-link" href="/growth/quest" prefetch={false}>去「用户任务管理」修改 →</Link></dd></div>}
      </dl>
    </Panel>


    {confirmOpen && <Modal title={onlyOperating ? "修改发布必填语言" : "保存 App 分享与下载"} icon={onlyOperating ? Languages : Link2} busy={saving} dirty={Boolean(reason)} onClose={() => setConfirmOpen(false)}
      sub={<>{!onlyOperating && <StatusTag tone="progress" filled>{onlyUnavailableDownload ? "仅在后台保存，用户仍无法下载" : "保存后 App 下次读取配置时生效"}</StatusTag>}{operatingChanged && <StatusTag tone="progress" filled={onlyOperating}>{onlyOperating ? "保存后" : "发布必填："}下次打开内容编辑器时生效</StatusTag>}</>}
      footer={<>
        <Button disabled={saving} onClick={() => setConfirmOpen(false)}>取消</Button>
        <Button variant="primary" loading={saving} loadingText="提交中…" disabledReason={confirmDisabledReason} onClick={() => void save()}>确认修改</Button>
      </>}>
      {error && <Notice tone="danger" title={original ? undefined : "没有保存"}>{error}</Notice>}
      <Facts>
        {!onlyOperating && <Fact k="改了什么">{changed.length ? changed.join("、") : "无"}</Fact>}
        {unreadable.interface && config.interfaceLanguages && <Fact k="App 里可选"><Change from="读不出" to={operatingNames(config.interfaceLanguages)} /></Fact>}
        {operatingChanged && baseline?.operatingLanguages !== undefined && config.operatingLanguages && <Fact k="发布必填"><Change from={baseline.operatingLanguages ? operatingNames(baseline.operatingLanguages) : "读不出"} to={operatingNames(config.operatingLanguages)} /></Fact>}
        <Fact k="版本"><Change from={`v${config.version}`} to={`v${config.version + 1}`} /></Fact>
        {!onlyOperating && <Fact k="官方下载">{unavailable ? "用户暂时无法下载。后台按填写内容保存官方安装页、iOS 和 Android 链接、版本及三语更新说明。APK 链接会清空。" : "官方渠道"}</Fact>}
        <Fact k="一起保存">分享、下载、语言整组；首页开关不在这里</Fact>
        {operatingChanged && <Fact k="已发布的内容">不变；以后发布按新的必填语言检查</Fact>}
        {!onlyOperating && <Fact k="已有订单和奖励">不重算</Fact>}
      </Facts>
      {conflictDraft.current && conflictRows.length > 0 && <Fold inset title="和最新版本不同的地方" summary={`${conflictRows.length === 1 ? conflictRows[0].label : `${conflictRows.length} 处`} · 保存后按你填的覆盖`}><DiffList rows={conflictRows} /></Fold>}
      <Field label="操作理由" required hint={!original && reasonRule.ready ? `至少 ${reasonRule.min} 字` : undefined}
        help={!original && !reasonRule.ready && !reasonRule.error ? reasonBlocked : undefined}
        error={!original && (reasonRule.error || (reasonLeft && reasonRule.ready ? reasonBlocked : undefined))}>
        {(control) => <Textarea {...control} aria-label="体验配置保存理由" value={original?.reason ?? reason} disabled={Boolean(original) || saving} maxLength={200} rows={2}
          count={`${visibleReasonLength(original?.reason ?? reason)}/${reasonRule.max}`} placeholder="写清调整原因和依据"
          onBlur={() => setReasonLeft(true)} onChange={(event) => setReason(event.target.value)} />}
      </Field>
    </Modal>}
  </div>;
}

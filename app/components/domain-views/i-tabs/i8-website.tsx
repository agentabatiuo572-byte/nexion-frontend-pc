"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import {
  WEBSITE_LOCALES,
  fetchWebsiteOverview,
  hasWebsiteConfig,
  pendingWebsiteCommands,
  queryWebsiteUpload,
  type WebsiteCommand,
  rollbackWebsiteConfig,
  saveWebsiteConfig,
  uploadWebsiteSkuImage,
  type WebsiteBrandHistoryLocale,
  type WebsiteDynamicConfig,
  type WebsiteFaqItem,
  type WebsiteLocale,
  type WebsiteOverviewResponse,
  type WebsiteSkuOverride,
} from "@/lib/admin/i8-website-client";
import { displayAdminError, displayAdminReadError } from "@/lib/admin/error-messages";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { amountDisplay } from "@/lib/format";
import { isOutcomeUnknownError } from "@/lib/admin/outcome-classification";
import { AdminIdentityCell, Button, Change, Fact, Facts, StatusTag } from "@/app/components/rd";
import { FundRecoveryPanel, type FundRecoveryRow } from "../fund-command-check";
import type { ActionConfirmReq } from "./types";

type TabId = "sync" | "skus" | "history" | "announcement" | "faq" | "revisions";

const SKU_IMAGE_PREVIEW: CSSProperties = {
  height: "clamp(180px, 20vw, 280px)",
  boxSizing: "border-box",
  padding: 8,
  borderRadius: 8,
  background: "#0C0C0D",
  overflow: "hidden",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
};

const SKU_IMAGE: CSSProperties = {
  display: "block",
  width: "100%",
  height: "100%",
  objectFit: "contain",
};

const CLOCK_PRESETS = [
  { value: "Asia/Ho_Chi_Minh|VN", label: "越南时间（UTC+7 · VN）" },
  { value: "UTC|UTC", label: "UTC（国际协调时 UTC+0）" },
  { value: "America/New_York|NYC", label: "美国纽约（America/New_York）" },
  { value: "Asia/Singapore|SGT", label: "新加坡 / 北京（UTC+8）" },
  { value: "Asia/Tokyo|JST", label: "日本东京（UTC+9）" },
  { value: "LOCAL|LOCAL", label: "自动跟随访客本地时间" },
];

// 前几项之后提示剩余数量，后面的前后值仍留在关键信息区，不能收起（OP-48、OP-49）。
const CHANGE_SUMMARY_SIZE = 8;

// 发布和回滚都对照线上存值；不把同步读数、编辑中的语言或未保存的草稿当作回滚基线。
function websiteChanges({ config: current, synced }: WebsiteOverviewResponse, target: WebsiteDynamicConfig) {
  const rows: { label: string; before?: string; after: string }[] = [];
  const add = (label: string, from: string | undefined, to: string | undefined) => {
    const before = from ?? "", after = to ?? "";
    if (before === after) return;
    if (Math.max(before.length, after.length) > 60 || before.includes("\n") || after.includes("\n")) {
      rows.push({ label, after: !before ? "已修改（新增）" : !after ? "已修改（移除）" : "已修改" });
    } else {
      rows.push({ label, before: before || "新增", after: after || "移除" });
    }
  };
  const keys = (a?: object, b?: object) => new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  const yesNo = (value: boolean) => value ? "是" : "否";
  const zone = (clock: WebsiteDynamicConfig["clock"]) => CLOCK_PRESETS.find(item => item.value === `${clock.timeZone}|${clock.label}`)?.label
    ?? `${clock.timeZone} · ${clock.label}`;
  const a = current.stats, b = target.stats;
  add("官网展示数字 · 在线设备数", `${amountDisplay(a.activeDevices)} 台`, `${amountDisplay(b.activeDevices)} 台`);
  add("在线设备数 · 优先跟随 H9 同步", yesNo(a.syncDevicesFromH9), yesNo(b.syncDevicesFromH9));
  add("官网展示数字 · 运行任务数", `${amountDisplay(a.activeJobs)} 个`, `${amountDisplay(b.activeJobs)} 个`);
  add("运行任务数 · 优先跟随 H9 同步", yesNo(a.syncJobsFromH9), yesNo(b.syncJobsFromH9));
  add("官网展示数字 · 网络节点数", `${amountDisplay(a.nodes)} 个`, `${amountDisplay(b.nodes)} 个`);
  add("官网展示数字 · 覆盖国家数", a.countries, b.countries);
  add("官网展示数字 · 在线率", `${amountDisplay(a.uptime)}%`, `${amountDisplay(b.uptime)}%`);
  add("官网展示数字 · 统计日期标注", a.asOf, b.asOf);
  add("顶部导航栏时钟 · 显示导航栏时钟", yesNo(current.clock.enabled), yesNo(target.clock.enabled));
  add("顶部导航栏时钟 · 显示时区", zone(current.clock), zone(target.clock));
  const formats = { "12h": "12 小时制（AM / PM）", "24h": "24 小时制（00:00 – 23:59）" };
  add("顶部导航栏时钟 · 时间格式", formats[current.clock.format], formats[target.clock.format]);
  add("官方邮箱 · 官方联系邮箱", current.seo.contactEmail, target.seo.contactEmail);

  for (const id of keys(current.skuOverrides, target.skuOverrides)) {
    const sku = synced.e1ActiveSkus.find(item => item.skuId === id);
    const card = `产品卡片 ${sku?.name || id}`;
    const old = current.skuOverrides[id], next = target.skuOverrides[id];
    // 首次编辑会创建覆盖对象。没有覆盖时默认展示，倍率跟随商品。
    const fallback = sku?.hashRate ? `默认跟随 E1 (${sku.hashRate})` : "默认跟随 E1";
    add(`${card} · 官网展示`, yesNo(old?.visible !== false), yesNo(next?.visible !== false));
    add(`${card} · 官网展示算力倍率`, old?.multiplierDisplay?.trim() || fallback, next?.multiplierDisplay?.trim() || fallback);
    for (const lang of keys(old?.i18n, next?.i18n)) {
      const name = `${card} · ${lang.toUpperCase()}`;
      const from = old?.i18n?.[lang], to = next?.i18n?.[lang];
      add(`${name} · 官网标准图`, from?.stdImageUrl, to?.stdImageUrl);
      add(`${name} · 官网宽幅图`, from?.wideImageUrl, to?.wideImageUrl);
      add(`${name} · 官网卡片简短文案`, from?.tagline, to?.tagline);
    }
  }

  add("品牌发展历程 · 在官网展示此板块", yesNo(current.brandHistory.enabled), yesNo(target.brandHistory.enabled));
  add("品牌发展历程 · 显示位置", current.brandHistory.placement, target.brandHistory.placement);
  for (const lang of keys(current.brandHistory.i18n, target.brandHistory.i18n)) {
    const name = `品牌发展历程 · ${lang.toUpperCase()}`;
    const from = current.brandHistory.i18n?.[lang], to = target.brandHistory.i18n?.[lang];
    add(`${name} · 小标签`, from?.eyebrow, to?.eyebrow);
    add(`${name} · 主标题`, from?.title, to?.title);
    add(`${name} · 创建历史总述`, from?.body, to?.body);
    for (let i = 0; i < Math.max(from?.milestones?.length ?? 0, to?.milestones?.length ?? 0); i++) {
      const milestone = `${name} · 里程碑 #${i + 1}`;
      const old = from?.milestones?.[i], next = to?.milestones?.[i];
      add(`${milestone} · 日期`, old?.date, next?.date);
      add(`${milestone} · 节点标题`, old?.title, next?.title);
      add(`${milestone} · 节点说明`, old?.desc, next?.desc);
    }
  }
  add("官网公告条 · 开启公告条", yesNo(current.announcement.enabled), yesNo(target.announcement.enabled));
  add("官网公告条 · 跳转链接", current.announcement.href, target.announcement.href);
  for (const lang of keys(current.announcement.i18n, target.announcement.i18n)) {
    add(`官网公告条 · 公告文案（${lang.toUpperCase()}）`, current.announcement.i18n?.[lang], target.announcement.i18n?.[lang]);
  }
  // FAQ 没有独立 ID，官网按位置展示；按相同序号比也能核对上移、下移。
  for (const lang of keys(current.faqs.i18n, target.faqs.i18n)) {
    const from = current.faqs.i18n?.[lang] ?? [], to = target.faqs.i18n?.[lang] ?? [];
    for (let i = 0; i < Math.max(from.length, to.length); i++) {
      const name = `官网常见问题 FAQ · ${lang.toUpperCase()} · Q${i + 1}`;
      add(`${name} · 问题标题`, from[i]?.q, to[i]?.q);
      add(`${name} · 回答内容`, from[i]?.a, to[i]?.a);
    }
  }
  return rows;
}

function emptyHistoryLocale(): WebsiteBrandHistoryLocale {
  return {
    eyebrow: "OUR JOURNEY",
    title: "",
    body: "",
    milestones: [
      { date: "2024.06.08", title: "", desc: "" },
      { date: "2024.09", title: "", desc: "" },
      { date: "2026.10.08", title: "", desc: "" },
    ],
  };
}

function toConsolePreviewUrl(url: string): string {
  if (!url) return "";
  return url.startsWith("/api/content/website/media")
    ? url.replace("/api/content/website/media", "/api/admin/content/website/media")
    : url;
}

export function I8Website({ openActionConfirm }: { openActionConfirm: (request: ActionConfirmReq) => void }) {
  const session = useAdminAuth(s => s.session);
  const hasWrite = !!session?.authorities.includes("content_i8_write");
  const canReadAudit = !!session?.authorities.includes("platform_a2_read");
  const [pending, setPending] = useState(pendingWebsiteCommands);
  const [checking, setChecking] = useState<string>();
  const [results, setResults] = useState<Record<string, string>>({});
  const canWrite = hasWrite && !pending.some(record => record.operation.kind !== "upload");

  const [overview, setOverview] = useState<WebsiteOverviewResponse | null>(null);
  const [draft, setDraft] = useState<WebsiteDynamicConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [activeTab, setActiveTab] = useState<TabId>("sync");
  const [activeLocale, setActiveLocale] = useState<WebsiteLocale>("en");
  const [expandedSku, setExpandedSku] = useState<string | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const publishBlocked = !canWrite || saving || !!uploadingKey || pending.length > 0;
  const uploadBlocked = (skuId: string, slot: "std" | "wide") => !canWrite || saving || !!uploadingKey
    || pending.some(record => record.fingerprint === `${skuId}:${activeLocale}:${slot}`);
  const [dirty, setDirty] = useState(false);
  const [editedStats, setEditedStats] = useState({ activeDevices: false, activeJobs: false });

  const applyOverview = useCallback((data: WebsiteOverviewResponse) => {
    setOverview(data);
    setDraft(structuredClone(data.config));
    setEditedStats({ activeDevices: false, activeJobs: false });
    setDirty(false);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchWebsiteOverview();
      applyOverview(data);
      if (data.synced.e1ActiveSkus.length > 0) {
        setExpandedSku((prev) => prev ?? data.synced.e1ActiveSkus[0].skuId);
      }
    } catch (err) {
      setError(displayAdminReadError(err));
    } finally {
      setLoading(false);
    }
  }, [applyOverview]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateDraft = useCallback((updater: (prev: WebsiteDynamicConfig) => WebsiteDynamicConfig) => {
    setDraft((prev) => {
      if (!prev) return prev;
      setDirty(true);
      return updater(prev);
    });
  }, []);

  const confirmVersion = (targetVersion?: number) => {
    if (!overview || !draft || publishBlocked) return;
    const version = overview.version;
    const snapshot = targetVersion === undefined ? draft : overview.revisions.find(row => row.version === targetVersion)?.snapshot;
    const target = hasWebsiteConfig(snapshot) ? snapshot : undefined;
    const changes = target ? websiteChanges(overview, target) : [];
    const locales = overview.config.enabledLocales.join("、"), nextLocales = target?.enabledLocales.join("、");
    const unchanged = changes.length === 0 && locales === nextLocales;
    const action = targetVersion === undefined ? "发布官网配置" : `回滚官网配置到 v${targetVersion}`;
    openActionConfirm({
      briefKind: "content", action, detail: "", effect: <StatusTag tone="progress" filled>立即生效</StatusTag>,
      statedBrief: { impact: "官网访客将看到新版本，无需重新确认。", check: "核对官网版本和启用的语种。" },
      facts: <Facts>
        <Fact k="线上版本"><Change from={`v${version}`} to={targetVersion === undefined ? "本次修改" : `v${targetVersion} 快照（生成新版本）`} /></Fact>
        <Fact k="启用语种">{locales === nextLocales ? locales : <Change from={locales} to={nextLocales ?? "—"} />}</Fact>
        {changes.map(({ label, before, after }, index) => (
          <Fact key={index} k={label}>
            {before === undefined ? after : <Change from={before} to={after} />}
            {index + 1 === CHANGE_SUMMARY_SIZE && changes.length > CHANGE_SUMMARY_SIZE && `，另有 ${changes.length - CHANGE_SUMMARY_SIZE} 处`}
          </Fact>
        ))}
      </Facts>,
      blockedReason: target ? undefined : "没有读到完整的版本快照，请刷新后再回滚。",
      buttonDisabledReason: unchanged ? "没有改动" : undefined,
      reasonMin: 8, reasonMax: 200, reasonPlaceholder: "写清版本和发布依据",
      confirmLabel: targetVersion === undefined ? "确认发布" : "确认回滚",
      run: async reason => {
        if (!target || unchanged) return false;
        setSaving(true);
        setNotice(null);
        try {
          const updated = targetVersion === undefined ? await saveWebsiteConfig(version, draft, reason)
            : await rollbackWebsiteConfig(version, targetVersion, reason);
          applyOverview(updated);
          setNotice({ kind: "ok", text: targetVersion === undefined
            ? `已发布动态配置 v${updated.version}，官网前端 JS 已实时生效，无需重新编译。`
            : `已回滚至 v${targetVersion} 快照（新版本号 v${updated.version}），官网已实时生效。` });
        } catch (err) {
          if (!isOutcomeUnknownError(err)) throw err;
          setPending(pendingWebsiteCommands());
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const applyImage = (skuId: string, locale: WebsiteLocale, slot: "std" | "wide", publicUrl: string) => {
    updateDraft(prev => {
      const sku: WebsiteSkuOverride = prev.skuOverrides[skuId] ?? { visible: true };
      const image = { ...sku.i18n?.[locale], [slot === "std" ? "stdImageUrl" : "wideImageUrl"]: publicUrl };
      return { ...prev, skuOverrides: { ...prev.skuOverrides, [skuId]: { ...sku, i18n: { ...sku.i18n, [locale]: image } } } };
    });
    setNotice({ kind: "ok", text: `已上传 ${locale.toUpperCase()} ${slot === "std" ? "标准图" : "宽幅图"}，点击右上角“保存并即时生效”后推送到官网。` });
  };

  const handleUploadSkuImage = async (skuId: string, slot: "std" | "wide", file: File | null) => {
    if (!file || uploadBlocked(skuId, slot)) return;
    setUploadingKey(`${skuId}:${activeLocale}:${slot}`);
    setNotice(null);
    try {
      const uploaded = await uploadWebsiteSkuImage(file, skuId, activeLocale, slot);
      applyImage(skuId, activeLocale, slot, uploaded.publicUrl);
    } catch (err) {
      if (isOutcomeUnknownError(err)) setPending(pendingWebsiteCommands());
      else setNotice({ kind: "err", text: displayAdminError(err) });
    } finally {
      setUploadingKey(null);
    }
  };

  const queryOriginal = async (record: WebsiteCommand) => {
    const { operation: op, commandKey } = record;
    const result = (text: string) => setResults(old => ({ ...old, [commandKey]: text }));
    setChecking(commandKey);
    try {
      if (op.kind === "upload") {
        const uploaded = await queryWebsiteUpload(record);
        if (!uploaded) return result("暂未查到原操作，结果仍未确认。");
        setNotice({ kind: "err", text: `${op.name} 已上传，但未能取回图片地址，草稿没有替换这张图。请重新选择图片上传。` });
        setPending(pendingWebsiteCommands());
      } else {
        // OP-95 丙档：版本不带原命令号，只读回线上值，不能据此解锁，也不覆盖原草稿。
        const current = await fetchWebsiteOverview();
        setOverview(current);
        result(`线上版本 v${current.version}，原操作结果仍未确认。请到「操作记录与审批」按对象和提交时间核对。`);
      }
    } catch (err) {
      result(displayAdminReadError(err));
    } finally { setChecking(undefined); }
  };

  const recoveryRows: FundRecoveryRow[] = pending.map(record => {
    const { commandKey, operation: op } = record;
    const canQuery = op.kind !== "upload" || canReadAudit;
    return {
      key: commandKey, createdAt: record.createdAt, canRetry: false, canQuery, expired: false,
      title: op.kind === "upload" ? `上传 ${op.skuId} · ${op.locale} · ${op.slot === "std" ? "标准图" : "宽幅图"} · ${op.name}`
        : op.kind === "publish" ? `发布官网配置 · 原版本 v${op.version}` : `回滚官网配置 · v${op.version} → v${op.targetVersion}`,
      tech: [{ k: "命令号", v: commandKey }], detail: op.kind === "upload" ? undefined : op.reason,
      status: { tone: "warn", label: "结果未知", line: results[commandKey] ?? (canQuery ? "请先核对原操作，不要重复提交。" : "请由有权限的管理员到「操作记录与审批」核对。") },
      actions: canQuery && <Button size="sm" loading={checking === commandKey} disabled={!!checking} onClick={() => void queryOriginal(record)}>{op.kind === "upload" ? "查询原操作" : "读取当前内容"}</Button>,
    };
  });

  if (loading) {
    return (
      <section className="l-card" style={{ padding: 24 }}>
        <p style={{ color: "var(--v5-ink-3)", fontSize: 13 }}>正在读取官网动态配置与 PC 端同步数据…</p>
      </section>
    );
  }

  if (error || !overview || !draft) {
    return (
      <section className="l-card" style={{ padding: 24, display: "flex", flexDirection: "column", gap: 12 }}>
        <div role="alert" style={{ color: "var(--v5-danger)", fontSize: 14, fontWeight: 500 }}>官网管理数据加载失败：{error || "未知错误"}</div>
        <div>
          <button className="l-btn" type="button" onClick={() => void load()}>重试</button>
        </div>
      </section>
    );
  }

  const localeBar = (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {WEBSITE_LOCALES.map((loc) => {
          const isCurrent = activeLocale === loc;
          const isEnabled = (draft.enabledLocales ?? []).includes(loc);
          return (
            <button
              key={loc}
              type="button"
              onClick={() => setActiveLocale(loc)}
              style={{
                height: 28,
                padding: "0 10px",
                borderRadius: 8,
                border: "none",
                cursor: "pointer",
                fontSize: 12,
                fontWeight: isCurrent ? 600 : 500,
                background: isCurrent ? "var(--v5-brand)" : "var(--v5-surface-3)",
                color: isCurrent ? "var(--v5-on-brand)" : "var(--v5-ink-2)",
              }}
            >
              {loc.toUpperCase()}{isEnabled ? " · 已启用" : ""}
            </button>
          );
        })}
      </div>
      <span style={{ fontSize: 12, color: "var(--v5-ink-3)" }}>
        当前编辑语种：<strong style={{ color: "var(--v5-brand)" }}>{activeLocale.toUpperCase()}</strong>
      </span>
    </div>
  );

  const activeHistory: WebsiteBrandHistoryLocale =
    draft.brandHistory?.i18n?.[activeLocale] ??
    draft.brandHistory?.i18n?.en ??
    emptyHistoryLocale();

  const activeFaqs: WebsiteFaqItem[] = draft.faqs?.i18n?.[activeLocale] ?? [];
  const h9Stats = overview.synced.h9Stats;
  const activeDevices = draft.stats.syncDevicesFromH9 && !editedStats.activeDevices
    ? h9Stats.activeDevices ?? draft.stats.activeDevices
    : draft.stats.activeDevices;
  const activeJobs = draft.stats.syncJobsFromH9 && !editedStats.activeJobs
    ? h9Stats.activeJobs ?? draft.stats.activeJobs
    : draft.stats.activeJobs;

  const clockSelectValue = `${draft.clock.timeZone}|${draft.clock.label}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* 顶部标题与即时发布栏 */}
      <section
        style={{
          background: "var(--v5-surface)",
          border: "1px solid var(--v5-border)",
          borderRadius: 14,
          padding: "16px 20px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                padding: "2px 8px",
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 500,
                background: "rgba(244, 114, 182, 0.15)",
                color: "var(--admin-domain-i)",
              }}
            >
              I8 · 官网管理
            </span>
            <h1 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: "var(--v5-ink)" }}>
              UVEL 官网动态配置中心
            </h1>
            <span
              style={{
                padding: "2px 9px",
                borderRadius: 999,
                fontSize: 12,
                background: "var(--v5-success-soft)",
                color: "var(--v5-success)",
              }}
            >
              线上版本 v{overview.version} · JS 即时下发
            </span>
          </div>
          <p style={{ margin: "6px 0 0", fontSize: 13, color: "var(--v5-ink-3)" }}>
            单源同步 PC 端 E1（仅已上架商品）、A3 下载入口、H9 展示数字、I5 法律与 J2 地区限制；修改保存后官网前端 JS 立即刷新，无需重新编译。
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {hasWrite && <button
            type="button"
            disabled={publishBlocked}
            onClick={() => confirmVersion()}
            style={{
              height: 36,
              padding: "0 16px",
              borderRadius: 8,
              border: "none",
              cursor: publishBlocked ? "not-allowed" : "pointer",
              background: "var(--v5-brand)",
              color: "var(--v5-on-brand)",
              fontWeight: 600,
              fontSize: 13,
              opacity: publishBlocked ? 0.55 : 1,
            }}
          >
            {saving ? "保存发布中…" : dirty ? "保存并即时生效 *" : "保存并即时生效"}
          </button>}
          {/* 整页没有写权限时页头右下写一句（ST-39、OP-125、PG-18）；版本记录每行不再写「只读」。 */}
          {!hasWrite && <span style={{ flexBasis: "100%", textAlign: "right", fontSize: 12, color: "var(--v5-ink-3)" }}>你只能查看；修改需要「官网管理」写权限</span>}
        </div>
      </section>

      <FundRecoveryPanel rows={recoveryRows} about={{ label: "结果未知怎么处理", list: "结果未知的操作", content: "官网配置只能读取当前内容，不能据此判断原操作是否成功。图片上传按原操作的命令号核对操作记录。" }} />
      {notice && (
        <div
          role="status"
          style={{
            padding: "10px 14px",
            borderRadius: 10,
            fontSize: 13,
            background: notice.kind === "ok" ? "var(--v5-success-soft)" : "var(--v5-danger-soft)",
            color: notice.kind === "ok" ? "var(--v5-success)" : "var(--v5-danger)",
          }}
        >
          {notice.text}
        </div>
      )}

      {/* 子标签页导航 */}
      <div
        role="tablist"
        style={{
          display: "flex",
          gap: 6,
          flexWrap: "wrap",
          background: "var(--v5-surface)",
          border: "1px solid var(--v5-border)",
          borderRadius: 10,
          padding: 6,
        }}
      >
        {(
          [
            ["sync", "PC 同步与数字/时钟"],
            ["skus", `产品卡片（${overview.synced.e1ActiveSkus.length} 款已上架）`],
            ["history", "品牌历程（官网+H5）"],
            ["announcement", "官网公告条"],
            ["faq", "常见问题 FAQ"],
            ["revisions", `版本与回滚（${overview.revisions.length}）`],
          ] as Array<[TabId, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            style={{
              height: 34,
              padding: "0 12px",
              borderRadius: 8,
              border: "none",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: 500,
              background: activeTab === id ? "var(--v5-surface-3)" : "transparent",
              color: activeTab === id ? "var(--v5-ink)" : "var(--v5-ink-3)",
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: PC 同步与数字/时钟 */}
      {activeTab === "sync" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section
            style={{
              background: "var(--v5-surface)",
              border: "1px solid var(--v5-border)",
              borderRadius: 14,
              padding: "16px 18px",
            }}
          >
            <h2 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 600 }}>与 PC 管理端单源同步清单</h2>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={{ textAlign: "left", fontSize: 12, fontWeight: 500, color: "var(--v5-ink-3)", padding: "9px 12px", borderBottom: "1px solid var(--v5-border)" }}>官网板块</th>
                  <th style={{ textAlign: "left", fontSize: 12, fontWeight: 500, color: "var(--v5-ink-3)", padding: "9px 12px", borderBottom: "1px solid var(--v5-border)" }}>PC 端数据源</th>
                  <th style={{ textAlign: "left", fontSize: 12, fontWeight: 500, color: "var(--v5-ink-3)", padding: "9px 12px", borderBottom: "1px solid var(--v5-border)" }}>同步方式</th>
                  <th style={{ textAlign: "left", fontSize: 12, fontWeight: 500, color: "var(--v5-ink-3)", padding: "9px 12px", borderBottom: "1px solid var(--v5-border)" }}>当前状态</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)" }}>下载入口（iOS / Android / H5）</td>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)", fontFamily: "var(--font-jet-mono)" }}>A3 系统配置</td>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)" }}>
                    <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 12, background: "var(--v5-success-soft)", color: "var(--v5-success)" }}>自动同步</span>
                  </td>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)", color: "var(--v5-ink-2)" }}>
                    iOS {overview.synced.a3Downloads.ios?.enabled ? "已配置" : "未配置"} · Android {overview.synced.a3Downloads.android?.enabled ? "已配置" : "未配置"} · H5 {overview.synced.a3Downloads.h5?.enabled ? "已配置" : "未配置"}
                  </td>
                </tr>
                <tr>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)" }}>产品卡片 SKU</td>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)", fontFamily: "var(--font-jet-mono)" }}>E1 商品管理</td>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)" }}>
                    <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 12, background: "var(--v5-warning-soft)", color: "var(--v5-warning)" }}>半同步（仅读已上架；图文倍率独立）</span>
                  </td>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)", color: "var(--v5-ink-2)" }}>
                    已同步 {overview.synced.e1ActiveSkus.length} 款在售商品（已自动过滤 {overview.synced.e1OffShelfCount} 款下架商品）
                  </td>
                </tr>
                <tr>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)" }}>展示数字</td>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)", fontFamily: "var(--font-jet-mono)" }}>H9 首页与网络展示设置</td>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)" }}>
                    <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 12, background: "var(--v5-warning-soft)", color: "var(--v5-warning)" }}>半同步（设备/任务可同步 H9）</span>
                  </td>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)", color: "var(--v5-ink-2)" }}>
                    国家数支持文本：{draft.stats.countries}
                  </td>
                </tr>
                <tr>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)" }}>法律文档与风险披露</td>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)", fontFamily: "var(--font-jet-mono)" }}>I5 法律条款</td>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)" }}>
                    <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 12, background: "var(--v5-success-soft)", color: "var(--v5-success)" }}>自动同步</span>
                  </td>
                  <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)", color: "var(--v5-ink-2)" }}>{overview.synced.i5LegalStatus}</td>
                </tr>
                <tr>
                  <td style={{ padding: "10px 12px", fontSize: 13 }}>地区访问限制</td>
                  <td style={{ padding: "10px 12px", fontSize: 13, fontFamily: "var(--font-jet-mono)" }}>J2 地区访问限制</td>
                  <td style={{ padding: "10px 12px", fontSize: 13 }}>
                    <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 12, background: "var(--v5-success-soft)", color: "var(--v5-success)" }}>自动同步</span>
                  </td>
                  <td style={{ padding: "10px 12px", fontSize: 13, color: "var(--v5-ink-2)" }}>{overview.synced.j2GeoStatus}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section
            style={{
              background: "var(--v5-surface)",
              border: "1px solid var(--v5-border)",
              borderRadius: 14,
              padding: "16px 18px",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>官网 5 项展示数字与统计日期</h2>
              <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--v5-ink-3)" }}>
                01/02 可勾选自动同步 H9 实时数值；04 覆盖国家数支持填写 `10+` 等带加号文本。
              </p>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
                <span>01 · ACTIVE DEVICES（在线设备数）</span>
                <input
                  type="number"
                  disabled={!canWrite}
                  value={activeDevices}
                  onChange={(e) => {
                    const value = Number(e.target.value) || 0;
                    setEditedStats((p) => ({ ...p, activeDevices: true }));
                    updateDraft((p) => ({ ...p, stats: { ...p.stats, activeDevices: value } }));
                  }}
                  style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px", fontFamily: "var(--font-jet-mono)" }}
                />
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={draft.stats.syncDevicesFromH9}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setEditedStats((p) => ({ ...p, activeDevices: false }));
                      updateDraft((p) => ({ ...p, stats: { ...p.stats, syncDevicesFromH9: checked } }));
                    }}
                  />
                  优先跟随 H9 同步
                </span>
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
                <span>02 · AI JOBS RUNNING（运行任务数）</span>
                <input
                  type="number"
                  disabled={!canWrite}
                  value={activeJobs}
                  onChange={(e) => {
                    const value = Number(e.target.value) || 0;
                    setEditedStats((p) => ({ ...p, activeJobs: true }));
                    updateDraft((p) => ({ ...p, stats: { ...p.stats, activeJobs: value } }));
                  }}
                  style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px", fontFamily: "var(--font-jet-mono)" }}
                />
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={draft.stats.syncJobsFromH9}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setEditedStats((p) => ({ ...p, activeJobs: false }));
                      updateDraft((p) => ({ ...p, stats: { ...p.stats, syncJobsFromH9: checked } }));
                    }}
                  />
                  优先跟随 H9 同步
                </span>
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
                <span>03 · NETWORK NODES（网络节点数）</span>
                <input
                  type="number"
                  disabled={!canWrite}
                  value={draft.stats.nodes}
                  onChange={(e) => updateDraft((p) => ({ ...p, stats: { ...p.stats, nodes: Number(e.target.value) || 0 } }))}
                  style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px", fontFamily: "var(--font-jet-mono)" }}
                />
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
                <span>04 · COUNTRIES（覆盖国家数，支持 10+）</span>
                <input
                  type="text"
                  disabled={!canWrite}
                  value={draft.stats.countries}
                  placeholder="例如 10+ 或 47"
                  onChange={(e) => updateDraft((p) => ({ ...p, stats: { ...p.stats, countries: e.target.value } }))}
                  style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px", fontFamily: "var(--font-jet-mono)" }}
                />
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
                <span>05 · UPTIME（在线率 %）</span>
                <input
                  type="number"
                  step="0.1"
                  disabled={!canWrite}
                  value={draft.stats.uptime}
                  onChange={(e) => updateDraft((p) => ({ ...p, stats: { ...p.stats, uptime: Number(e.target.value) || 0 } }))}
                  style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px", fontFamily: "var(--font-jet-mono)" }}
                />
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
                <span>DATA AS OF（统计日期标注）</span>
                <input
                  type="text"
                  disabled={!canWrite}
                  value={draft.stats.asOf}
                  placeholder="2026-12"
                  onChange={(e) => updateDraft((p) => ({ ...p, stats: { ...p.stats, asOf: e.target.value } }))}
                  style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px", fontFamily: "var(--font-jet-mono)" }}
                />
              </label>
            </div>
          </section>

          <section
            style={{
              background: "var(--v5-surface)",
              border: "1px solid var(--v5-border)",
              borderRadius: 14,
              padding: "16px 18px",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>顶部导航栏时钟与官方邮箱</h2>
                <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--v5-ink-3)" }}>
                  控制官网左上角 LOGO 右侧实时时钟的时区（默认越南时间 VN）、12/24 小时制及显隐。
                </p>
              </div>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  disabled={!canWrite}
                  checked={draft.clock.enabled}
                  onChange={(e) => updateDraft((p) => ({ ...p, clock: { ...p.clock, enabled: e.target.checked } }))}
                />
                显示导航栏时钟
              </label>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
                <span>显示时区</span>
                <select
                  disabled={!canWrite}
                  value={CLOCK_PRESETS.some((x) => x.value === clockSelectValue) ? clockSelectValue : "Asia/Ho_Chi_Minh|VN"}
                  onChange={(e) => {
                    const [timeZone, label] = e.target.value.split("|");
                    updateDraft((p) => ({ ...p, clock: { ...p.clock, timeZone, label } }));
                  }}
                  style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px" }}
                >
                  {CLOCK_PRESETS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
                <span>时间格式</span>
                <select
                  disabled={!canWrite}
                  value={draft.clock.format}
                  onChange={(e) => updateDraft((p) => ({ ...p, clock: { ...p.clock, format: e.target.value as "12h" | "24h" } }))}
                  style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px" }}
                >
                  <option value="12h">12 小时制（AM / PM）</option>
                  <option value="24h">24 小时制（00:00 – 23:59）</option>
                </select>
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
                <span>官方联系邮箱</span>
                <input
                  type="email"
                  disabled={!canWrite}
                  value={draft.seo?.contactEmail ?? "service@uvel.ai"}
                  onChange={(e) => updateDraft((p) => ({ ...p, seo: { ...p.seo, contactEmail: e.target.value } }))}
                  style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px" }}
                />
              </label>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: 产品卡片（仅 E1 已上架商品 + 官网独立上传图/文/倍率，支持 9 语 i18n） */}
      {activeTab === "skus" && (
        <section
          style={{
            background: "var(--v5-surface)",
            border: "1px solid var(--v5-border)",
            borderRadius: 14,
            padding: "16px 18px",
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
              官网产品卡片配置
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--v5-ink-3)" }}>
              价格自动同步 E1，下架商品已自动过滤（{overview.synced.e1OffShelfCount} 款）；官网 3:2 标准图、桌面叠卡宽幅图、简短文案按 9 语独立维护，算力倍率可微调，绝不影响 App 图。
            </p>
          </div>

          {localeBar}

          {overview.synced.e1ActiveSkus.length === 0 ? (
            <div style={{ background: "var(--v5-surface-2)", borderRadius: 10, padding: 16, fontSize: 13, color: "var(--v5-ink-3)" }}>
              当前 E1 设备商城暂无已上架商品。请在 E1 上架商品后刷新本页。
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {overview.synced.e1ActiveSkus.map((sku) => {
                const ov: WebsiteSkuOverride = draft.skuOverrides[sku.skuId] ?? { visible: true, i18n: {} };
                const visible = ov.visible !== false;
                const locData = ov.i18n?.[activeLocale] ?? {};
                const enData = ov.i18n?.en ?? {};
                const stdUrl = locData.stdImageUrl || enData.stdImageUrl || "";
                const wideUrl = locData.wideImageUrl || enData.wideImageUrl || "";
                const isExpanded = expandedSku === sku.skuId;

                return (
                  <div
                    key={sku.skuId}
                    style={{
                      background: "var(--v5-surface-2)",
                      borderRadius: 12,
                      padding: 14,
                      display: "flex",
                      flexDirection: "column",
                      gap: 12,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 14 }}>{sku.name}</strong>
                        <span style={{ fontSize: 13, color: "var(--v5-ink-2)" }}>
                          {`${amountDisplay(sku.priceUsd)} USDT`}
                        </span>
                        <span style={{ fontSize: 12, color: "var(--v5-ink-3)", fontFamily: "var(--font-jet-mono)" }}>
                          SKU: {sku.skuId}
                        </span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--v5-ink-2)" }}>
                          <input
                            type="checkbox"
                            disabled={!canWrite}
                            checked={visible}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                skuOverrides: {
                                  ...p.skuOverrides,
                                  [sku.skuId]: { ...(p.skuOverrides[sku.skuId] ?? {}), visible: e.target.checked },
                                },
                              }))
                            }
                          />
                          官网展示
                        </label>
                        <button
                          type="button"
                          onClick={() => setExpandedSku(isExpanded ? null : sku.skuId)}
                          style={{
                            height: 28,
                            padding: "0 10px",
                            borderRadius: 8,
                            border: "none",
                            cursor: "pointer",
                            background: "var(--v5-surface-3)",
                            color: "var(--v5-ink)",
                            fontSize: 12,
                          }}
                        >
                          {isExpanded ? "收起配置" : "配图 / 文案 / 倍率"}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
                        {/* 标准图上传组件 */}
                        <div style={{ background: "var(--v5-surface-3)", borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                          <div style={{ fontSize: 12, color: "var(--v5-ink-3)" }}>
                            官网标准图（3:2 · {activeLocale.toUpperCase()} · {locData.stdImageUrl ? "当前语种专属图" : "沿用 EN 默认图"}）
                          </div>
                          <div style={SKU_IMAGE_PREVIEW}>
                            {stdUrl ? (
                              <img src={toConsolePreviewUrl(stdUrl)} alt={`${sku.name} 标准图`} style={SKU_IMAGE} />
                            ) : (
                              <span style={{ fontSize: 12, color: "var(--v5-ink-3)" }}>尚未上传，官网沿用内置默认图</span>
                            )}
                          </div>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                            {hasWrite && <label
                              style={{
                                height: 28,
                                padding: "0 10px",
                                borderRadius: 8,
                                background: "var(--v5-brand)",
                                color: "var(--v5-on-brand)",
                                fontSize: 12,
                                fontWeight: 600,
                                display: "inline-flex",
                                alignItems: "center",
                                cursor: canWrite ? "pointer" : "not-allowed",
                                opacity: canWrite ? 1 : 0.5,
                              }}
                            >
                              {uploadingKey === `${sku.skuId}:${activeLocale}:std` ? "上传中…" : "上传替换标准图"}
                              <input
                                type="file"
                                accept="image/png,image/webp,image/jpeg"
                                hidden
                                disabled={uploadBlocked(sku.skuId, "std")}
                                onChange={(e) => void handleUploadSkuImage(sku.skuId, "std", e.target.files?.[0] ?? null)}
                              />
                            </label>}
                            {locData.stdImageUrl && hasWrite && (
                              <button disabled={uploadBlocked(sku.skuId, "std")}
                                type="button"
                                onClick={() =>
                                  updateDraft((p) => {
                                    const cur = p.skuOverrides[sku.skuId] ?? {};
                                    const curI18n = { ...(cur.i18n ?? {}) };
                                    const curLoc = { ...(curI18n[activeLocale] ?? {}) };
                                    delete curLoc.stdImageUrl;
                                    curI18n[activeLocale] = curLoc;
                                    return { ...p, skuOverrides: { ...p.skuOverrides, [sku.skuId]: { ...cur, i18n: curI18n } } };
                                  })
                                }
                                style={{ height: 28, padding: "0 10px", borderRadius: 8, border: "none", background: "var(--v5-surface-2)", color: "var(--v5-ink-2)", fontSize: 12, cursor: "pointer" }}
                              >
                                恢复默认
                              </button>
                            )}
                          </div>
                        </div>

                        {/* 宽幅图上传组件 */}
                        <div style={{ background: "var(--v5-surface-3)", borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                          <div style={{ fontSize: 12, color: "var(--v5-ink-3)" }}>
                            官网宽幅图（桌面叠卡 · {activeLocale.toUpperCase()} · {locData.wideImageUrl ? "当前语种专属图" : "沿用 EN 默认图"}）
                          </div>
                          <div style={SKU_IMAGE_PREVIEW}>
                            {wideUrl ? (
                              <img src={toConsolePreviewUrl(wideUrl)} alt={`${sku.name} 宽幅图`} style={SKU_IMAGE} />
                            ) : (
                              <span style={{ fontSize: 12, color: "var(--v5-ink-3)" }}>尚未上传，官网沿用内置宽幅图</span>
                            )}
                          </div>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                            {hasWrite && <label
                              style={{
                                height: 28,
                                padding: "0 10px",
                                borderRadius: 8,
                                background: "var(--v5-brand)",
                                color: "var(--v5-on-brand)",
                                fontSize: 12,
                                fontWeight: 600,
                                display: "inline-flex",
                                alignItems: "center",
                                cursor: canWrite ? "pointer" : "not-allowed",
                                opacity: canWrite ? 1 : 0.5,
                              }}
                            >
                              {uploadingKey === `${sku.skuId}:${activeLocale}:wide` ? "上传中…" : "上传替换宽幅图"}
                              <input
                                type="file"
                                accept="image/png,image/webp,image/jpeg"
                                hidden
                                disabled={uploadBlocked(sku.skuId, "wide")}
                                onChange={(e) => void handleUploadSkuImage(sku.skuId, "wide", e.target.files?.[0] ?? null)}
                              />
                            </label>}
                            {locData.wideImageUrl && hasWrite && (
                              <button disabled={uploadBlocked(sku.skuId, "wide")}
                                type="button"
                                onClick={() =>
                                  updateDraft((p) => {
                                    const cur = p.skuOverrides[sku.skuId] ?? {};
                                    const curI18n = { ...(cur.i18n ?? {}) };
                                    const curLoc = { ...(curI18n[activeLocale] ?? {}) };
                                    delete curLoc.wideImageUrl;
                                    curI18n[activeLocale] = curLoc;
                                    return { ...p, skuOverrides: { ...p.skuOverrides, [sku.skuId]: { ...cur, i18n: curI18n } } };
                                  })
                                }
                                style={{ height: 28, padding: "0 10px", borderRadius: 8, border: "none", background: "var(--v5-surface-2)", color: "var(--v5-ink-2)", fontSize: 12, cursor: "pointer" }}
                              >
                                恢复默认
                              </button>
                            )}
                          </div>
                        </div>

                        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
                          <span>官网展示算力倍率（如 3× / 117×，可微调）</span>
                          <input
                            type="text"
                            disabled={!canWrite}
                            value={ov.multiplierDisplay ?? ""}
                            placeholder={sku.hashRate ? `默认跟随 E1 (${sku.hashRate})` : "例如 3×"}
                            onChange={(e) =>
                              updateDraft((p) => ({
                                ...p,
                                skuOverrides: {
                                  ...p.skuOverrides,
                                  [sku.skuId]: { ...(p.skuOverrides[sku.skuId] ?? {}), multiplierDisplay: e.target.value },
                                },
                              }))
                            }
                            style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px", fontFamily: "var(--font-jet-mono)" }}
                          />
                        </label>

                        <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
                          <span>官网卡片简短文案（{activeLocale.toUpperCase()} · tagline）</span>
                          <input
                            type="text"
                            disabled={!canWrite}
                            value={locData.tagline ?? ""}
                            placeholder={enData.tagline || "输入该语种官网简短卖点文案"}
                            onChange={(e) =>
                              updateDraft((p) => {
                                const cur = p.skuOverrides[sku.skuId] ?? {};
                                const curI18n = { ...(cur.i18n ?? {}) };
                                curI18n[activeLocale] = { ...(curI18n[activeLocale] ?? {}), tagline: e.target.value };
                                return { ...p, skuOverrides: { ...p.skuOverrides, [sku.skuId]: { ...cur, i18n: curI18n } } };
                              })
                            }
                            style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px" }}
                          />
                        </label>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: 品牌历程（方案 A：位于 #trust 正上方 · 官网与 H5 共用 · 9 语 i18n） */}
      {activeTab === "history" && (
        <section
          style={{
            background: "var(--v5-surface)",
            border: "1px solid var(--v5-border)",
            borderRadius: 14,
            padding: "16px 18px",
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>品牌发展历程（官网 #trust 正上方 + H5 共用 · i18n）</h2>
              <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--v5-ink-3)" }}>
                统一维护 2024 年孵化至 2026 年 10 月 8 日完成主体注册及美国 MSB 认证的发展历程，支持 9 语即时更新。
              </p>
            </div>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                disabled={!canWrite}
                checked={draft.brandHistory.enabled}
                onChange={(e) => updateDraft((p) => ({ ...p, brandHistory: { ...p.brandHistory, enabled: e.target.checked } }))}
              />
              在官网展示此板块
            </label>
          </div>

          {localeBar}

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
              <span>小标签（Eyebrow · {activeLocale.toUpperCase()}）</span>
              <input
                type="text"
                disabled={!canWrite}
                value={activeHistory.eyebrow}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    brandHistory: {
                      ...p.brandHistory,
                      i18n: {
                        ...p.brandHistory.i18n,
                        [activeLocale]: { ...activeHistory, eyebrow: e.target.value },
                      },
                    },
                  }))
                }
                style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px" }}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
              <span>主标题（{activeLocale.toUpperCase()}）</span>
              <input
                type="text"
                disabled={!canWrite}
                value={activeHistory.title}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    brandHistory: {
                      ...p.brandHistory,
                      i18n: {
                        ...p.brandHistory.i18n,
                        [activeLocale]: { ...activeHistory, title: e.target.value },
                      },
                    },
                  }))
                }
                style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px" }}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
              <span>创建历史总述（{activeLocale.toUpperCase()}）</span>
              <textarea
                disabled={!canWrite}
                value={activeHistory.body}
                onChange={(e) =>
                  updateDraft((p) => ({
                    ...p,
                    brandHistory: {
                      ...p.brandHistory,
                      i18n: {
                        ...p.brandHistory.i18n,
                        [activeLocale]: { ...activeHistory, body: e.target.value },
                      },
                    },
                  }))
                }
                style={{ minHeight: 96, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: 10, resize: "vertical" }}
              />
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
              {(activeHistory.milestones ?? []).map((ms, idx) => (
                <div key={idx} style={{ background: "var(--v5-surface-2)", borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ fontSize: 12, color: "var(--v5-brand)", fontWeight: 500 }}>里程碑 #{idx + 1}</div>
                  <input
                    type="text"
                    disabled={!canWrite}
                    value={ms.date}
                    placeholder="日期，如 2024.06.08"
                    onChange={(e) =>
                      updateDraft((p) => {
                        const list = [...(activeHistory.milestones ?? [])];
                        list[idx] = { ...list[idx], date: e.target.value };
                        return {
                          ...p,
                          brandHistory: {
                            ...p.brandHistory,
                            i18n: { ...p.brandHistory.i18n, [activeLocale]: { ...activeHistory, milestones: list } },
                          },
                        };
                      })
                    }
                    style={{ height: 32, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px", fontFamily: "var(--font-jet-mono)" }}
                  />
                  <input
                    type="text"
                    disabled={!canWrite}
                    value={ms.title}
                    placeholder="节点标题"
                    onChange={(e) =>
                      updateDraft((p) => {
                        const list = [...(activeHistory.milestones ?? [])];
                        list[idx] = { ...list[idx], title: e.target.value };
                        return {
                          ...p,
                          brandHistory: {
                            ...p.brandHistory,
                            i18n: { ...p.brandHistory.i18n, [activeLocale]: { ...activeHistory, milestones: list } },
                          },
                        };
                      })
                    }
                    style={{ height: 32, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px" }}
                  />
                  <textarea
                    disabled={!canWrite}
                    value={ms.desc}
                    placeholder="节点说明"
                    onChange={(e) =>
                      updateDraft((p) => {
                        const list = [...(activeHistory.milestones ?? [])];
                        list[idx] = { ...list[idx], desc: e.target.value };
                        return {
                          ...p,
                          brandHistory: {
                            ...p.brandHistory,
                            i18n: { ...p.brandHistory.i18n, [activeLocale]: { ...activeHistory, milestones: list } },
                          },
                        };
                      })
                    }
                    style={{ minHeight: 68, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: 8, resize: "vertical" }}
                  />
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* TAB 4: 官网公告条（9 语 i18n） */}
      {activeTab === "announcement" && (
        <section
          style={{
            background: "var(--v5-surface)",
            border: "1px solid var(--v5-border)",
            borderRadius: 14,
            padding: "16px 18px",
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>官网顶部公告条（i18n）</h2>
              <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--v5-ink-3)" }}>
                开启后在官网顶部导航上方展示，支持 9 种语言分别配置。
              </p>
            </div>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input
                type="checkbox"
                disabled={!canWrite}
                checked={draft.announcement.enabled}
                onChange={(e) => updateDraft((p) => ({ ...p, announcement: { ...p.announcement, enabled: e.target.checked } }))}
              />
              开启公告条
            </label>
          </div>

          {localeBar}

          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
            <span>公告文案（{activeLocale.toUpperCase()}）</span>
            <input
              type="text"
              disabled={!canWrite}
              value={draft.announcement.i18n?.[activeLocale] ?? ""}
              placeholder={`输入 ${activeLocale.toUpperCase()} 公告文案`}
              onChange={(e) =>
                updateDraft((p) => ({
                  ...p,
                  announcement: {
                    ...p.announcement,
                    i18n: { ...p.announcement.i18n, [activeLocale]: e.target.value },
                  },
                }))
              }
              style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px" }}
            />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--v5-ink-3)" }}>
            <span>跳转链接（可选，留空则纯文本展示）</span>
            <input
              type="url"
              disabled={!canWrite}
              value={draft.announcement.href ?? ""}
              placeholder="https://..."
              onChange={(e) => updateDraft((p) => ({ ...p, announcement: { ...p.announcement, href: e.target.value } }))}
              style={{ height: 36, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px" }}
            />
          </label>
        </section>
      )}

      {/* TAB 5: 常见问题 FAQ（全量列表 + 9 语 i18n） */}
      {activeTab === "faq" && (
        <section
          style={{
            background: "var(--v5-surface)",
            border: "1px solid var(--v5-border)",
            borderRadius: 14,
            padding: "16px 18px",
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                官网常见问题 FAQ（{activeLocale.toUpperCase()} 共 {activeFaqs.length} 条）
              </h2>
              <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--v5-ink-3)" }}>
                对应官网首页底部第 06 块问答手风琴，支持 9 语独立维护、新增、删除与上下排序。
              </p>
            </div>
            {canWrite && (
              <button
                type="button"
                onClick={() =>
                  updateDraft((p) => ({
                    ...p,
                    faqs: {
                      i18n: {
                        ...p.faqs.i18n,
                        [activeLocale]: [...activeFaqs, { q: "", a: "" }],
                      },
                    },
                  }))
                }
                style={{
                  height: 32,
                  padding: "0 12px",
                  borderRadius: 8,
                  border: "none",
                  cursor: "pointer",
                  background: "var(--v5-brand)",
                  color: "var(--v5-on-brand)",
                  fontWeight: 600,
                  fontSize: 12,
                }}
              >
                + 新增一条 FAQ
              </button>
            )}
          </div>

          {localeBar}

          {activeFaqs.length === 0 ? (
            <div style={{ background: "var(--v5-surface-2)", borderRadius: 10, padding: 16, fontSize: 13, color: "var(--v5-ink-3)" }}>
              当前语种（{activeLocale.toUpperCase()}）尚未配置动态覆盖 FAQ，官网将沿用内置默认问答。点击右上角“+ 新增一条 FAQ”可开始维护。
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {activeFaqs.map((item, idx) => (
                <div key={idx} style={{ background: "var(--v5-surface-2)", borderRadius: 10, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <strong style={{ fontSize: 13, color: "var(--v5-brand)", fontFamily: "var(--font-jet-mono)" }}>Q{idx + 1}</strong>
                    {canWrite && (
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() =>
                            updateDraft((p) => {
                              const next = [...activeFaqs];
                              [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                              return { ...p, faqs: { i18n: { ...p.faqs.i18n, [activeLocale]: next } } };
                            })
                          }
                          style={{ height: 26, padding: "0 8px", borderRadius: 6, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink-2)", fontSize: 12, cursor: idx === 0 ? "not-allowed" : "pointer", opacity: idx === 0 ? 0.4 : 1 }}
                        >
                          ↑ 上移
                        </button>
                        <button
                          type="button"
                          disabled={idx === activeFaqs.length - 1}
                          onClick={() =>
                            updateDraft((p) => {
                              const next = [...activeFaqs];
                              [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                              return { ...p, faqs: { i18n: { ...p.faqs.i18n, [activeLocale]: next } } };
                            })
                          }
                          style={{ height: 26, padding: "0 8px", borderRadius: 6, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink-2)", fontSize: 12, cursor: idx === activeFaqs.length - 1 ? "not-allowed" : "pointer", opacity: idx === activeFaqs.length - 1 ? 0.4 : 1 }}
                        >
                          ↓ 下移
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft((p) => {
                              const next = activeFaqs.filter((_, i) => i !== idx);
                              return { ...p, faqs: { i18n: { ...p.faqs.i18n, [activeLocale]: next } } };
                            })
                          }
                          style={{ height: 26, padding: "0 8px", borderRadius: 6, border: "none", background: "var(--v5-danger-soft)", color: "var(--v5-danger)", fontSize: 12, cursor: "pointer" }}
                        >
                          删除
                        </button>
                      </div>
                    )}
                  </div>
                  <input
                    type="text"
                    disabled={!canWrite}
                    value={item.q}
                    placeholder="输入问题标题"
                    onChange={(e) =>
                      updateDraft((p) => {
                        const next = [...activeFaqs];
                        next[idx] = { ...next[idx], q: e.target.value };
                        return { ...p, faqs: { i18n: { ...p.faqs.i18n, [activeLocale]: next } } };
                      })
                    }
                    style={{ height: 34, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: "0 10px" }}
                  />
                  <textarea
                    disabled={!canWrite}
                    value={item.a}
                    placeholder="输入回答内容"
                    onChange={(e) =>
                      updateDraft((p) => {
                        const next = [...activeFaqs];
                        next[idx] = { ...next[idx], a: e.target.value };
                        return { ...p, faqs: { i18n: { ...p.faqs.i18n, [activeLocale]: next } } };
                      })
                    }
                    style={{ minHeight: 68, borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", padding: 10, resize: "vertical" }}
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 6: 版本快照与回滚 */}
      {activeTab === "revisions" && (
        <section
          style={{
            background: "var(--v5-surface)",
            border: "1px solid var(--v5-border)",
            borderRadius: 14,
            padding: "16px 18px",
          }}
        >
          <h2 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 600 }}>动态配置发布历史（最近 20 版）</h2>
          {overview.revisions.length === 0 ? (
            <p style={{ fontSize: 13, color: "var(--v5-ink-3)" }}>尚无发布记录，保存一次配置后会生成可回滚快照。</p>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={{ textAlign: "left", fontSize: 12, fontWeight: 500, color: "var(--v5-ink-3)", padding: "9px 12px", borderBottom: "1px solid var(--v5-border)" }}>版本</th>
                  <th style={{ textAlign: "left", fontSize: 12, fontWeight: 500, color: "var(--v5-ink-3)", padding: "9px 12px", borderBottom: "1px solid var(--v5-border)" }}>变更说明</th>
                  <th style={{ textAlign: "left", fontSize: 12, fontWeight: 500, color: "var(--v5-ink-3)", padding: "9px 12px", borderBottom: "1px solid var(--v5-border)" }}>操作人</th>
                  <th style={{ textAlign: "left", fontSize: 12, fontWeight: 500, color: "var(--v5-ink-3)", padding: "9px 12px", borderBottom: "1px solid var(--v5-border)" }}>时间</th>
                  <th style={{ textAlign: "left", fontSize: 12, fontWeight: 500, color: "var(--v5-ink-3)", padding: "9px 12px", borderBottom: "1px solid var(--v5-border)" }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {overview.revisions.map((rev) => (
                  <tr key={rev.version}>
                    <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)", fontFamily: "var(--font-jet-mono)" }}>v{rev.version}</td>
                    <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)" }}>{rev.summary}</td>
                    <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)", fontFamily: rev.actorIdentity ? undefined : "var(--font-jet-mono)" }}><AdminIdentityCell identity={rev.actorIdentity} fallback={rev.actor} /></td>
                    <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)", fontFamily: "var(--font-jet-mono)", color: "var(--v5-ink-3)" }}>{rev.updatedAt}</td>
                    <td style={{ padding: "10px 12px", fontSize: 13, borderBottom: "1px solid var(--v5-border)" }}>
                      {rev.version === overview.version ? (
                        <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 12, background: "var(--v5-success-soft)", color: "var(--v5-success)" }}>当前线上版</span>
                      ) : hasWrite ? (
                        <button
                          type="button"
                          disabled={publishBlocked}
                          onClick={() => confirmVersion(rev.version)}
                          style={{ height: 28, padding: "0 10px", borderRadius: 8, border: "none", background: "var(--v5-surface-3)", color: "var(--v5-ink)", fontSize: 12, cursor: "pointer" }}
                        >
                          回滚到此版
                        </button>
                      ) : (
                        <span style={{ fontSize: 12, color: "var(--v5-ink-3)" }}>—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  Ban,
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Gift,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
} from "lucide-react";
import {
  adminIdentityFullText,
  BlockState,
  Button,
  Cell,
  Explain,
  FilterBar,
  FilterField,
  IconTip,
  Input,
  KeepText,
  ListBand,
  ListTime,
  MoreMenu,
  PageHeader,
  PageTabs,
  Pager,
  Panel,
  SearchSelect,
  Select,
  StatusTag,
  Table,
  TableLoading,
  Td,
  Th,
  Tr,
  useTabIds,
  type ListBandItem,
  type MoreMenuItem,
  type SearchOption,
} from "@/app/components/rd";
import { businessClock, businessListTime, businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { ORIGINAL_UNKNOWN_TEXT } from "@/lib/admin/pending-mutation-store";
import { fetchH6Batches, fetchH6Claims } from "@/lib/admin/h-client";
import {
  H6_BATCH_STATES,
  H6_GROUPS,
  H6_PAGE_SIZE,
  H6_PERMISSIONS,
  H6_REJECT_REASONS,
  type H6Batch,
  type H6BatchPage,
  type H6BatchState,
  type H6ClaimPage,
  type H6Group,
} from "@/lib/admin/h6-contract";
import { fmtNum } from "@/lib/format";
import { useH6A2Action } from "@/lib/nav/use-reach";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { useUI } from "@/lib/store/ui";
import {
  ClaimIdText,
  H6MoneyAmount,
  H6_PAGE_SIZES,
  H6_STATE_FILTER_GROUPS,
  H6_STATE_META,
  MaskedGiftCode,
  MiddleIdText,
  batchHasGeneratedCodes,
  formatBatchActors,
  formatBatchRewards,
  formatCheckResultNote,
  formatClaimDeviceState,
  formatClaimRewardParts,
  getClaimDeviceEndTime,
  h6A2Href,
  splitH6Rewards,
  type H6ListHooks,
} from "./h6-display";
import type { H6Ctx } from "./types";
import "./h6-gift-codes.css";

export type { H6ListHooks } from "./h6-display";

type H6Tab = "batches" | "claims";

interface BatchQueryState {
  group: H6Group | null;
  state: H6BatchState | "";
  batchId: string;
  page: number;
  pageSize: number;
}

interface ClaimQueryState {
  batchId: string;
  userKey: string;
  page: number;
  pageSize: number;
}

const DEFAULT_BATCH_QUERY: BatchQueryState = {
  group: null,
  state: "",
  batchId: "",
  page: 1,
  pageSize: H6_PAGE_SIZE,
};

const DEFAULT_CLAIM_QUERY: ClaimQueryState = {
  batchId: "",
  userKey: "",
  page: 1,
  pageSize: H6_PAGE_SIZE,
};

const CLAIM_USER_KEY_RE = /^[Uu]?[0-9]{1,19}$/;

function parsePositiveInt(raw: string | null, fallback: number): number {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 ? n : fallback;
}

function parsePageSize(raw: string | null): number {
  const n = Number(raw);
  return (H6_PAGE_SIZES as readonly number[]).includes(n) ? n : H6_PAGE_SIZE;
}

/** 有后台账号身份时把「提交」「批准/驳回/未批准」拆成两行，避免 1440 横向滚动（look-eh EH-2）。 */
function splitBatchActorLines(batch: H6Batch): readonly [string, string] {
  const maker = adminIdentityFullText(batch.makerIdentity, batch.maker ?? `管理员 #${batch.makerId}`);
  const checker = batch.checkerIdentity
    ? adminIdentityFullText(batch.checkerIdentity)
    : batch.checker ?? null;
  const makerLine = `提交 ${maker}`;
  if (batch.state === "REJECTED") {
    const isAutoReject = batch.checkResult !== null
      && (H6_REJECT_REASONS as readonly string[]).includes(batch.checkResult);
    if (isAutoReject) return [makerLine, "未批准"];
    if (checker) return [makerLine, `驳回 ${checker}`];
    if (batch.checkerId) return [makerLine, `驳回 #${batch.checkerId}`];
    return [makerLine, "未批准"];
  }
  if (batch.state === "PENDING" || batch.state === "WITHDRAWN") {
    return [makerLine, "未批准"];
  }
  if (checker) return [makerLine, `批准 ${checker}`];
  if (batch.checkerId) return [makerLine, `批准 #${batch.checkerId}`];
  return [makerLine, "未批准"];
}

function readInitialRoute(search: string): {
  tab: H6Tab;
  batches: BatchQueryState;
  claims: ClaimQueryState;
} {
  const params = new URLSearchParams(search);
  const tab: H6Tab = params.get("tab") === "claims" ? "claims" : "batches";
  const page = parsePositiveInt(params.get("page"), 1);
  const pageSize = parsePageSize(params.get("pageSize"));

  if (tab === "claims") {
    const batchId = params.get("batchId")?.trim() ?? "";
    const rawUserKey = params.get("userKey")?.trim() ?? "";
    const userKey = rawUserKey && CLAIM_USER_KEY_RE.test(rawUserKey) ? rawUserKey : "";
    return {
      tab,
      batches: DEFAULT_BATCH_QUERY,
      claims: { batchId, userKey, page, pageSize },
    };
  }

  const rawState = params.get("state")?.trim() ?? "";
  const state: H6BatchState | "" = (H6_BATCH_STATES as readonly string[]).includes(rawState)
    ? (rawState as H6BatchState)
    : "";
  const rawGroup = params.get("group")?.trim() ?? "";
  // group 与 state 互斥（h6Paths.batches）：网址同时带两者时优先细分状态 state。
  const group: H6Group | null = !state && (H6_GROUPS as readonly string[]).includes(rawGroup)
    ? (rawGroup as H6Group)
    : null;
  const batchId = params.get("batchId")?.trim() ?? "";

  return {
    tab,
    batches: { group, state, batchId, page, pageSize },
    claims: DEFAULT_CLAIM_QUERY,
  };
}

const BAND_SKELETON_META = [
  { key: "PENDING", label: "等批准或生成中", dot: "warn", sub: "待审批、已批准和正在生成" },
  { key: "FAILED", label: "生成失败", dot: "danger", sub: "超级管理员重试或整批作废" },
  { key: "ACTIVE", label: "可领取", dot: "ok", sub: "已生成完，在有效期内" },
  { key: "ENDED", label: "已结束", dot: "neutral", sub: "已驳回、已撤回、已过期和已作废" },
] as const;

function BandSkeleton() {
  return (
    <section className="rd-panel d-band-panel" aria-label="礼品码批次状态统计" aria-busy="true">
      <div className="d-band" data-cols={4} data-mode="summary" role="group" aria-label="礼品码批次状态统计">
        {BAND_SKELETON_META.map((item) => (
          <div key={item.key} className="d-gtab" data-item-key={item.key} data-cp="stat" data-tone="neutral">
            <div className="d-gtab-hd">
              <i className="d-gdot" data-tone={item.dot} aria-hidden="true" />
              <span className="d-gtab-name">{item.label}</span>
            </div>
            <div className="d-gtab-v">
              <span className="rd-skeleton h6-band-skel-val" aria-hidden="true" />
            </div>
            <div className="d-gtab-s">{item.sub}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function validateJumpPage(draft: string, pages: number): { target: number | null; error: string | null } {
  const raw = draft.trim();
  if (!raw) return { target: null, error: null };
  if (!/^\d+$/.test(raw)) {
    return { target: null, error: `请输入 1–${fmtNum(pages)} 之间的整数页码` };
  }
  const target = Number(raw);
  if (!Number.isSafeInteger(target) || target < 1 || target > pages) {
    return { target: null, error: `页码超出范围，请输入 1–${fmtNum(pages)} 之间的整数` };
  }
  return { target, error: null };
}

export default function H6GiftCodes({ ctx, hooks }: { ctx: H6Ctx; hooks?: H6ListHooks }) {
  const session = useAdminAuth((s) => s.session);
  const zone = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const getH6A2Action = useH6A2Action();
  const tabIds = useTabIds();

  const [guideOpen, setGuideOpen] = useState(false);
  const [routeReady, setRouteReady] = useState(false);
  const [tab, setTab] = useState<H6Tab>("batches");

  // 批次列表状态
  const [batchApplied, setBatchApplied] = useState<BatchQueryState>(DEFAULT_BATCH_QUERY);
  const [batchIdDraft, setBatchIdDraft] = useState("");
  const [batchData, setBatchData] = useState<H6BatchPage | null>(null);
  const [batchLoading, setBatchLoading] = useState(true);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchReadAt, setBatchReadAt] = useState<number | null>(null);
  const [batchErrorAt, setBatchErrorAt] = useState<number | null>(null);
  const [batchReloadTick, setBatchReloadTick] = useState(0);
  const batchReqSeqRef = useRef(0);

  // 领取记录状态
  const [claimApplied, setClaimApplied] = useState<ClaimQueryState>(DEFAULT_CLAIM_QUERY);
  const [claimBatchDraft, setClaimBatchDraft] = useState("");
  const [claimUserKeyDraft, setClaimUserKeyDraft] = useState("");
  const [claimNotice, setClaimNotice] = useState<string | null>(null);
  const [claimData, setClaimData] = useState<H6ClaimPage | null>(null);
  const [claimLoading, setClaimLoading] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimReadAt, setClaimReadAt] = useState<number | null>(null);
  const [claimErrorAt, setClaimErrorAt] = useState<number | null>(null);
  const [claimReloadTick, setClaimReloadTick] = useState(0);
  const claimReqSeqRef = useRef(0);
  const [copiedClaimId, setCopiedClaimId] = useState<string | null>(null);
  const [copyFailedClaimId, setCopyFailedClaimId] = useState<string | null>(null);
  const [isClaimsFolded, setIsClaimsFolded] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const mql = window.matchMedia("(max-width: 1420px)");
    const sync = () => setIsClaimsFolded(mql.matches);
    sync();
    mql.addEventListener("change", sync);
    return () => mql.removeEventListener("change", sync);
  }, []);

  const clearCopyFeedback = useCallback(() => {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopiedClaimId(null);
    setCopyFailedClaimId(null);
  }, []);

  const handleCopyClaimId = useCallback((claimId: string) => {
    const markFailed = () => {
      if (!mountedRef.current) return;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      const ui = useUI.getState();
      for (const item of ui.toasts) {
        if (item.kind === "success" && item.title === "已复制") {
          ui.dismissToast(item.id);
        }
      }
      setCopiedClaimId(null);
      setCopyFailedClaimId(claimId);
    };

    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
      markFailed();
      return;
    }
    try {
      void navigator.clipboard.writeText(claimId).then(
        () => {
          if (!mountedRef.current) return;
          setCopyFailedClaimId(null);
          setCopiedClaimId(claimId);
          if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
          copyTimerRef.current = setTimeout(() => {
            if (!mountedRef.current) return;
            setCopiedClaimId((prev) => (prev === claimId ? null : prev));
          }, 2000);
          ctx.toast("已复制", "success");
        },
        markFailed,
      );
    } catch {
      markFailed();
    }
  }, [ctx]);

  // 已知批次号缓存（用于「领取记录」页签批次下拉候选）
  // 待接线：若后续后端新增独立「全部批次下拉」接口，替换当前从已加载批次页汇总的候选来源。
  const [knownBatchIds, setKnownBatchIds] = useState<string[]>([]);

  // 进页从网址还原一次页签与筛选条件（ST-23）
  useEffect(() => {
    const initial = readInitialRoute(window.location.search);
    setTab(initial.tab);
    setBatchApplied(initial.batches);
    setBatchIdDraft(initial.batches.batchId);
    setClaimApplied(initial.claims);
    setClaimBatchDraft(initial.claims.batchId);
    setClaimUserKeyDraft(initial.claims.userKey);
    if (initial.claims.batchId) {
      setKnownBatchIds((prev) => (prev.includes(initial.claims.batchId) ? prev : [initial.claims.batchId, ...prev]));
    }
    setRouteReady(true);
  }, []);

  // 把已应用的页签、筛选与分页同步回网址，不污染浏览器历史（ST-23）
  useEffect(() => {
    if (!routeReady) return;
    const url = new URL(window.location.href);
    for (const key of ["tab", "group", "state", "batchId", "userKey", "page", "pageSize"]) {
      url.searchParams.delete(key);
    }
    if (tab === "claims") {
      url.searchParams.set("tab", "claims");
      if (claimApplied.batchId) url.searchParams.set("batchId", claimApplied.batchId);
      if (claimApplied.userKey) url.searchParams.set("userKey", claimApplied.userKey);
      if (claimApplied.page > 1) url.searchParams.set("page", String(claimApplied.page));
      if (claimApplied.pageSize !== H6_PAGE_SIZE) url.searchParams.set("pageSize", String(claimApplied.pageSize));
    } else {
      if (batchApplied.group) url.searchParams.set("group", batchApplied.group);
      if (batchApplied.state) url.searchParams.set("state", batchApplied.state);
      if (batchApplied.batchId) url.searchParams.set("batchId", batchApplied.batchId);
      if (batchApplied.page > 1) url.searchParams.set("page", String(batchApplied.page));
      if (batchApplied.pageSize !== H6_PAGE_SIZE) url.searchParams.set("pageSize", String(batchApplied.pageSize));
    }
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [routeReady, tab, batchApplied, claimApplied]);

  // 外部写操作刷新信号
  const externalRefresh = hooks?.refreshToken ?? 0;
  const { onBatchPage, onReadFailure } = hooks ?? {};

  const batchRefresh = hooks?.batchRefreshToken ?? 0;
  const lastBatchRefresh = useRef(batchRefresh);
  const onBatchesLoaded = hooks?.onBatchesLoaded;

  // 拉取批次列表（ST-27 请求竞态取消）
  useEffect(() => {
    if (!routeReady || !ctx.access.read) return;
    if (tab !== "batches" && batchRefresh === lastBatchRefresh.current) return;
    lastBatchRefresh.current = batchRefresh;
    const seq = ++batchReqSeqRef.current;
    setBatchLoading(true);
    onBatchPage?.(null, true);
    setBatchError(null);
    const query = batchApplied.state
      ? {
          pageNum: batchApplied.page,
          pageSize: batchApplied.pageSize,
          state: batchApplied.state,
          ...(batchApplied.batchId ? { batchId: batchApplied.batchId } : {}),
        }
      : {
          pageNum: batchApplied.page,
          pageSize: batchApplied.pageSize,
          ...(batchApplied.group ? { group: batchApplied.group } : {}),
          ...(batchApplied.batchId ? { batchId: batchApplied.batchId } : {}),
        };

    void fetchH6Batches(query)
      .then((res) => {
        if (seq !== batchReqSeqRef.current) return;
        const lastPage = Math.ceil(res.total / batchApplied.pageSize);
        if (!res.items.length && lastPage > 0 && batchApplied.page > lastPage) {
          // ST-13：写后原页已越界，保持加载，按原筛选取新的末页。
          setBatchApplied({ ...batchApplied, page: lastPage });
          return;
        }
        onBatchPage?.(res.items, false);
        setBatchData(res);
        onBatchesLoaded?.(res.items);
        setBatchError(null);
        setBatchErrorAt(null);
        setBatchReadAt(Date.now());
        setBatchLoading(false);
        if (res.items.length > 0) {
          setKnownBatchIds((prev) => {
            const merged = new Set(prev);
            for (const item of res.items) merged.add(item.batchId);
            return [...merged];
          });
        }
      })
      .catch((err: unknown) => {
        if (seq !== batchReqSeqRef.current) return;
        onReadFailure?.(err);
        onBatchPage?.(null, false);
        // ST-30：读取失败时不留旧数字，以免拿过期数字做判断。
        setBatchData(null);
        setBatchReadAt(null);
        setBatchError(displayAdminReadError(err));
        setBatchErrorAt(Date.now());
        setBatchLoading(false);
      });
  }, [routeReady, ctx.access.read, tab, batchApplied, batchReloadTick, externalRefresh, batchRefresh, onBatchesLoaded, onBatchPage, onReadFailure]);

  // 切页签、翻页、换筛选或刷新领取记录时收起复制反馈
  useEffect(() => {
    clearCopyFeedback();
  }, [tab, claimApplied, claimReloadTick, externalRefresh, clearCopyFeedback]);

  // 拉取领取记录（ST-27 请求竞态取消）
  useEffect(() => {
    if (!routeReady || !ctx.access.read || tab !== "claims") return;
    const seq = ++claimReqSeqRef.current;
    setClaimLoading(true);
    setClaimError(null);

    void fetchH6Claims({
      pageNum: claimApplied.page,
      pageSize: claimApplied.pageSize,
      ...(claimApplied.batchId ? { batchId: claimApplied.batchId } : {}),
      ...(claimApplied.userKey ? { userKey: claimApplied.userKey } : {}),
    })
      .then((res) => {
        if (seq !== claimReqSeqRef.current) return;
        setClaimData(res);
        setClaimError(null);
        setClaimErrorAt(null);
        setClaimReadAt(Date.now());
        setClaimLoading(false);
        if (res.items.length > 0) {
          setKnownBatchIds((prev) => {
            const merged = new Set(prev);
            for (const item of res.items) merged.add(item.batchId);
            return [...merged];
          });
        }
      })
      .catch((err: unknown) => {
        if (seq !== claimReqSeqRef.current) return;
        onReadFailure?.(err);
        setClaimData(null);
        setClaimReadAt(null);
        setClaimError(displayAdminReadError(err));
        setClaimErrorAt(Date.now());
        setClaimLoading(false);
      });
  }, [routeReady, ctx.access.read, tab, claimApplied, claimReloadTick, externalRefresh, onReadFailure]);

  // 权限与角色说明
  const isSuper = session?.role === "superadmin" || session?.role === "super";
  const hasSuperCodePerms = isSuper && Array.isArray(session?.authorities) && (
    session.authorities.includes(H6_PERMISSIONS.export)
    || session.authorities.includes(H6_PERMISSIONS.void)
    || session.authorities.includes(H6_PERMISSIONS.retry)
    || session.authorities.includes(H6_PERMISSIONS.view)
  );
  const isReadOnlyViewer = !ctx.access.create && !hasSuperCodePerms;

  // 当前页签的加载 / 失败 / 读取时间
  const activeLoading = tab === "batches" ? batchLoading : claimLoading;
  const activeReadAt = tab === "batches" ? (batchError ? null : batchReadAt) : (claimError ? null : claimReadAt);
  const batchesInitialLoading = tab === "batches" && batchLoading && !batchData && !batchError;
  const batchesFailed = tab === "batches" && !!batchError && !batchData;

  const totalAllBatches = batchData
    ? batchData.groups.PENDING + batchData.groups.FAILED + batchData.groups.ACTIVE + batchData.groups.ENDED
    : 0;
  const hasAppliedBatchFilter = Boolean(batchApplied.group || batchApplied.state || batchApplied.batchId);
  const hasAnyBatchFilterInput = hasAppliedBatchFilter || batchIdDraft.trim().length > 0;
  const batchDraftDirty = batchIdDraft.trim() !== batchApplied.batchId;
  const isTrueEmptyBatches = Boolean(batchData && totalAllBatches === 0 && !hasAppliedBatchFilter && !batchLoading);
  const isFilteredEmptyBatches = Boolean(batchData && batchData.items.length === 0 && !isTrueEmptyBatches && !batchLoading);

  const hasAppliedClaimFilter = Boolean(claimApplied.batchId || claimApplied.userKey);
  const hasAnyClaimFilterInput = hasAppliedClaimFilter || claimBatchDraft.trim().length > 0 || claimUserKeyDraft.trim().length > 0;
  const claimDraftDirty = claimBatchDraft.trim() !== claimApplied.batchId || claimUserKeyDraft.trim() !== claimApplied.userKey;

  // 「新建批次」按钮禁用原因（OP-91 / 读取失败；加载时不禁用，建批不依赖列表）
  const createDisabledReason = hooks?.createPendingReason
    ?? (batchesFailed ? "列表没加载成功，暂时不能新建" : null);
  const hideHeaderCreate = tab === "batches" && isTrueEmptyBatches;

  // 待接线操作触发器（未接下游组件时给出明确提示，不静默无响应）
  const handleOpenCreate = useCallback(() => {
    if (hooks?.onOpenCreate) {
      hooks.onOpenCreate();
      return;
    }
    // 待接线：新建批次抽屉（create drawer 模块接入后由 hooks.onOpenCreate 打开）
    ctx.toast("「新建批次」抽屉待接线", "info");
  }, [hooks, ctx]);

  const handleOpenDetail = (batch: H6Batch) => hooks?.onOpenDetail?.(batch, batchData?.items ?? []);
  const handleRetryBatch = (batch: H6Batch) => hooks?.onRetryBatch?.(batch);
  const handleExportBatch = (batch: H6Batch) => hooks?.onExportBatch?.(batch);
  const handleVoidBatch = (batch: H6Batch) => hooks?.onVoidBatch?.(batch);

  const handleRefresh = useCallback(() => {
    if (tab !== "batches") setClaimReloadTick(n => n + 1);
    else if (hooks?.onRefreshDetail) hooks.onRefreshDetail();
    else setBatchReloadTick(n => n + 1);
  }, [tab, hooks?.onRefreshDetail]);

  // 批次筛选动作
  const handleGroupToggle = useCallback((next: string | null) => {
    const group = next && (H6_GROUPS as readonly string[]).includes(next) ? (next as H6Group) : null;
    setBatchApplied((prev) => ({
      ...prev,
      group,
      state: "",
      page: 1,
    }));
  }, []);

  const handleStateChange = useCallback((next: string) => {
    const state: H6BatchState | "" = (H6_BATCH_STATES as readonly string[]).includes(next)
      ? (next as H6BatchState)
      : "";
    setBatchApplied((prev) => ({
      ...prev,
      group: null,
      state,
      page: 1,
    }));
  }, []);

  const handleBatchSubmit = useCallback(() => {
    const trimmed = batchIdDraft.trim();
    setBatchIdDraft(trimmed);
    setBatchApplied((prev) => {
      if (prev.batchId === trimmed && prev.page === 1) {
        setBatchReloadTick((n) => n + 1);
        return prev;
      }
      return { ...prev, batchId: trimmed, page: 1 };
    });
  }, [batchIdDraft]);

  const handleBatchClear = useCallback(() => {
    setBatchIdDraft("");
    setBatchApplied((prev) => ({
      group: null,
      state: "",
      batchId: "",
      page: 1,
      pageSize: prev.pageSize,
    }));
  }, []);

  // 领取记录筛选动作
  const claimBatchOptions = useMemo<SearchOption[]>(() => {
    const q = claimBatchDraft.trim().toUpperCase();
    const list: SearchOption[] = [{ value: "", label: "全部批次" }];
    for (const id of knownBatchIds) {
      if (!q || id.toUpperCase().includes(q)) {
        list.push({ value: id, label: id });
      }
    }
    const raw = claimBatchDraft.trim();
    if (raw && !knownBatchIds.includes(raw)) {
      list.push({ value: raw, label: raw, extra: "按批次号查找" });
    }
    return list;
  }, [knownBatchIds, claimBatchDraft]);

  const handleClaimBatchSelect = useCallback((selectedBatch: string) => {
    const trimmed = selectedBatch.trim();
    setClaimBatchDraft(trimmed);
    setClaimNotice(null);
    setClaimApplied((prev) => ({
      ...prev,
      batchId: trimmed,
      page: 1,
    }));
  }, []);

  const handleClaimSubmit = useCallback(() => {
    const trimmedBatch = claimBatchDraft.trim();
    const trimmedUser = claimUserKeyDraft.trim();
    if (trimmedUser && !CLAIM_USER_KEY_RE.test(trimmedUser)) {
      setClaimNotice("用户编码或系统编号格式不对（如 U30117264 或纯数字编号）。这次没有查询。");
      return;
    }
    setClaimNotice(null);
    setClaimBatchDraft(trimmedBatch);
    setClaimUserKeyDraft(trimmedUser);
    setClaimApplied((prev) => {
      if (prev.batchId === trimmedBatch && prev.userKey === trimmedUser && prev.page === 1) {
        setClaimReloadTick((n) => n + 1);
        return prev;
      }
      return { ...prev, batchId: trimmedBatch, userKey: trimmedUser, page: 1 };
    });
  }, [claimBatchDraft, claimUserKeyDraft]);

  const handleClaimClear = useCallback(() => {
    setClaimBatchDraft("");
    setClaimUserKeyDraft("");
    setClaimNotice(null);
    setClaimApplied((prev) => ({
      batchId: "",
      userKey: "",
      page: 1,
      pageSize: prev.pageSize,
    }));
  }, []);

  // 4 格状态统计带（ListBand mode="filter"，仅在「批次」页签且全库有批次时渲染）
  const bandItems = useMemo<ListBandItem[]>(() => {
    if (!batchData) return [];
    const { PENDING, FAILED, ACTIVE, ENDED } = batchData.groups;
    return [
      {
        key: "PENDING",
        label: "等批准或生成中",
        dot: "warn",
        tone: "neutral",
        value: fmtNum(PENDING),
        unit: "批",
        zero: PENDING === 0,
        sub: "待审批、已批准和正在生成",
      },
      {
        key: "FAILED",
        label: "生成失败",
        dot: "danger",
        tone: "danger",
        value: fmtNum(FAILED),
        unit: "批",
        zero: FAILED === 0,
        alert: FAILED > 0,
        sub: "超级管理员重试或整批作废",
      },
      {
        key: "ACTIVE",
        label: "可领取",
        dot: "ok",
        tone: "ok",
        value: fmtNum(ACTIVE),
        unit: "批",
        zero: ACTIVE === 0,
        sub: "已生成完，在有效期内",
      },
      {
        key: "ENDED",
        label: "已结束",
        dot: "neutral",
        tone: "neutral",
        value: fmtNum(ENDED),
        unit: "批",
        zero: ENDED === 0,
        sub: "已驳回、已撤回、已过期和已作废",
      },
    ];
  }, [batchData]);

  // 兜底无权限守卫（正常路由由 ConsoleShell 拦截并展示 AdminNoAccessPage）
  if (!ctx.access.read) {
    return (
      <div className="h6-stack">
        <PageHeader
          pageId="H6"
          align="summary"
          title="礼品码"
          summary="批次经另一位超级管理员批准后生成；这里看进度、码和领取记录"
        />
        <Panel>
          <BlockState
            state="denied"
            title="没有这个页面的查看权限"
            detail={<KeepText text="这页需要「礼品码 · 查看」权限。请联系超级管理员在「角色管理」里开通。" />}
          />
        </Panel>
      </div>
    );
  }

  // 渲染批次行操作列
  const currentReturnTo = useMemo(() => {
    const params = new URLSearchParams();
    if (batchApplied.group) params.set("group", batchApplied.group);
    if (batchApplied.state) params.set("state", batchApplied.state);
    if (batchApplied.batchId) params.set("batchId", batchApplied.batchId);
    if (batchApplied.page > 1) params.set("page", String(batchApplied.page));
    if (batchApplied.pageSize !== H6_PAGE_SIZE) params.set("pageSize", String(batchApplied.pageSize));
    const qs = params.toString();
    return qs ? `/growth/gift-codes?${qs}` : "/growth/gift-codes";
  }, [batchApplied]);

  const renderRowActions = (batch: H6Batch) => {
    const stop = (event: React.MouseEvent) => event.stopPropagation();
    const a2Action = getH6A2Action({ proposalId: batch.proposalId, makerId: batch.makerId, state: batch.state });

    if (a2Action === "withdraw") {
      return (
        <span className="h6-row-actions">
          <Link
            className="rd-btn h6-row-link"
            data-variant="secondary"
            data-size="sm"
            href={h6A2Href(batch, currentReturnTo)}
            prefetch={false}
            title="到「操作记录与审批」撤回"
            onClick={stop}
          >
            <span className="rd-btn-face">
              去撤回
              <ExternalLink size={12} aria-hidden />
            </span>
          </Link>
        </span>
      );
    }

    if (a2Action === "approve") {
      return (
        <span className="h6-row-actions">
          <Link
            className="rd-btn h6-row-link"
            data-variant="secondary"
            data-size="sm"
            href={h6A2Href(batch, currentReturnTo)}
            prefetch={false}
            title="到「操作记录与审批」审批"
            onClick={stop}
          >
            <span className="rd-btn-face">
              去审批
              <ExternalLink size={12} aria-hidden />
            </span>
          </Link>
        </span>
      );
    }

    const disabledReason = hooks?.pendingBatchIds?.includes(batch.batchId) ? ORIGINAL_UNKNOWN_TEXT
      : batchLoading ? "正在加载…" : undefined;
    const retryAct = ctx.access.action("RETRY", batch.actions);
    const exportAct = ctx.access.action("EXPORT", batch.actions);
    const voidAct = ctx.access.action("VOID", batch.actions);
    const canRetry = retryAct.visible && retryAct.enabled;
    const canExport = exportAct.visible && exportAct.enabled;
    const canVoid = voidAct.visible && voidAct.enabled;

    if (batch.state === "FAILED" && canRetry) {
      const menuItems: MoreMenuItem[] = [
        { key: "detail", label: "查看详情", icon: <FileText size={14} aria-hidden />, onSelect: () => handleOpenDetail(batch) },
        ...(canVoid
          ? [{ key: "void", label: "整批作废…", icon: <Ban size={14} aria-hidden />, danger: true, disabledReason, onSelect: () => handleVoidBatch(batch) }]
          : []),
      ];
      return (
        <span className="h6-row-actions">
          <Button size="sm" icon={<RotateCcw size={13} aria-hidden />} disabledReason={disabledReason} onClick={() => handleRetryBatch(batch)}>
            重试
          </Button>
          <MoreMenu label={`批次 ${batch.batchId} 更多操作`} items={menuItems} separateDanger />
        </span>
      );
    }

    if (batch.state === "ACTIVE" && canExport) {
      const menuItems: MoreMenuItem[] = [
        { key: "detail", label: "详情和码", icon: <FileText size={14} aria-hidden />, onSelect: () => handleOpenDetail(batch) },
        ...(canVoid
          ? [{ key: "void", label: "整批作废…", icon: <Ban size={14} aria-hidden />, danger: true, disabledReason, onSelect: () => handleVoidBatch(batch) }]
          : []),
      ];
      return (
        <span className="h6-row-actions">
          <Button size="sm" icon={<Download size={13} aria-hidden />} disabledReason={disabledReason} onClick={() => handleExportBatch(batch)}>
            导出
          </Button>
          <MoreMenu label={`批次 ${batch.batchId} 更多操作`} items={menuItems} separateDanger />
        </span>
      );
    }

    if (batch.state === "GENERATING" && canVoid) {
      const menuItems: MoreMenuItem[] = [
        { key: "void", label: "整批作废…", icon: <Ban size={14} aria-hidden />, danger: true, disabledReason, onSelect: () => handleVoidBatch(batch) },
      ];
      return (
        <span className="h6-row-actions">
          <Button variant="ghost" size="sm" onClick={() => handleOpenDetail(batch)}>
            详情
          </Button>
          <MoreMenu label={`批次 ${batch.batchId} 更多操作`} items={menuItems} separateDanger />
        </span>
      );
    }

    if (canExport) {
      return (
        <span className="h6-row-actions">
          <Button size="sm" icon={<Download size={13} aria-hidden />} disabledReason={disabledReason} onClick={() => handleExportBatch(batch)}>
            导出
          </Button>
        </span>
      );
    }

    if (canVoid) {
      const menuItems: MoreMenuItem[] = [
        { key: "void", label: "整批作废…", icon: <Ban size={14} aria-hidden />, danger: true, disabledReason, onSelect: () => handleVoidBatch(batch) },
      ];
      return (
        <span className="h6-row-actions">
          <Button variant="ghost" size="sm" onClick={() => handleOpenDetail(batch)}>
            详情
          </Button>
          <MoreMenu label={`批次 ${batch.batchId} 更多操作`} items={menuItems} separateDanger />
        </span>
      );
    }

    return (
      <span className="h6-row-actions">
        <Button variant="ghost" size="sm" onClick={() => handleOpenDetail(batch)}>
          详情
        </Button>
      </span>
    );
  };

  // 渲染批次「张数」列（含实色生成进度条 / 单行省略停止生成说明）
  const renderQuantityCell = (batch: H6Batch) => {
    let sub: React.ReactNode;
    let cellTitle: string | undefined;
    if (batch.state === "GENERATING" || batch.state === "FAILED") {
      if (batch.generated > 0) {
        const progressText = `已生成 ${fmtNum(batch.generated)} 张，共 ${fmtNum(batch.total)} 张`;
        const pct = Math.min(100, Math.max(0, (batch.generated / batch.total) * 100));
        cellTitle = progressText;
        sub = (
          <span className="h6-prog" title={progressText} aria-label={progressText}>
            <span className="h6-prog-track" aria-hidden="true">
              <span
                className={batch.state === "FAILED" ? "h6-prog-fill h6-prog-fill-bad" : "h6-prog-fill"}
                data-soft-flat=""
                style={{ width: `${pct}%` }}
              />
            </span>
            <span className="rd-num h6-prog-text">已生成 {fmtNum(batch.generated)}</span>
          </span>
        );
      } else {
        sub = batch.state === "FAILED" ? "首张前失败" : "排队生成中";
      }
    } else if (batch.stopped > 0) {
      const stoppedShort = `已生成 ${fmtNum(batch.generated)} · 停止生成 ${fmtNum(batch.stopped)}`;
      const stoppedFull = `已生成 ${fmtNum(batch.generated)} 张，停止生成 ${fmtNum(batch.stopped)} 张`;
      cellTitle = stoppedFull;
      sub = (
        <span className="h6-sub-ellipsis" title={stoppedFull} aria-label={stoppedFull}>
          {stoppedShort}
        </span>
      );
    } else if (batch.state === "PENDING") {
      sub = "批准前不生成";
    } else if (batch.state === "APPROVED") {
      sub = "已批准，排队生成";
    } else if (batch.state === "REJECTED" || batch.state === "WITHDRAWN") {
      sub = "不生成";
    }
    return <Cell num full main={<span className="h6-main-strong">{fmtNum(batch.total)}</span>} sub={sub} title={cellTitle} />;
  };

  const renderCountCell = (batch: H6Batch, value: number) => {
    if (!batchHasGeneratedCodes(batch)) {
      return <span className="h6-zero" title="还没生成码">—</span>;
    }
    return <span className={value === 0 ? "h6-zero" : "rd-num"}>{fmtNum(value)}</span>;
  };

  // ≤1180px 时「已作废」「已过期」并入「未领」次行，保证 1024 下不横向滚动且信息不丢
  const renderUnclaimedCell = (batch: H6Batch) => {
    if (!batchHasGeneratedCodes(batch)) {
      return <span className="h6-zero" title="还没生成码">—</span>;
    }
    const foldParts: string[] = [];
    if (batch.voided > 0) foldParts.push(`作废 ${fmtNum(batch.voided)}`);
    if (batch.expired > 0) foldParts.push(`过期 ${fmtNum(batch.expired)}`);
    const foldSummary = foldParts.join(" · ");
    const foldFull = `未领 ${fmtNum(batch.unclaimed)} · 已作废 ${fmtNum(batch.voided)} · 已过期 ${fmtNum(batch.expired)}`;
    return (
      <span className="h6-unclaimed-cell">
        <span className={batch.unclaimed === 0 ? "h6-zero" : "rd-num"}>{fmtNum(batch.unclaimed)}</span>
        {foldSummary && (
          <span className="h6-fold-only h6-sub-ellipsis" title={foldFull} aria-label={foldFull}>
            {foldSummary}
          </span>
        )}
      </span>
    );
  };

  // 状态格：最多两行，次行单行省略；≤1180px 时把有效期并入状态格次行（无自动驳回说明时）
  const renderStatusCell = (batch: H6Batch) => {
    const stateMeta = H6_STATE_META[batch.state];
    const checkNote = formatCheckResultNote(batch);
    const formattedEndsAt = batch.endsAt ? businessListTime(batch.endsAt, zone.zoneId).full : null;
    const expiryTitle = formattedEndsAt
      ? `有效期至 ${formattedEndsAt}（${zone.label}）· 有效 ${fmtNum(batch.validDays)} 天`
      : `未起算 · 有效 ${fmtNum(batch.validDays)} 天`;
    const noteTitle = checkNote ? `${checkNote} · ${expiryTitle}` : expiryTitle;
    return (
      <span className="h6-status-cell">
        <StatusTag tone={stateMeta.tone}>{stateMeta.label}</StatusTag>
        {checkNote ? (
          <span className="h6-status-note" title={noteTitle} aria-label={noteTitle}>
            {checkNote}
          </span>
        ) : (
          <span className="h6-fold-only h6-status-note" title={expiryTitle} aria-label={expiryTitle}>
            {batch.endsAt ? <ListTime value={batch.endsAt} /> : `未起算 · ${fmtNum(batch.validDays)} 天`}
          </span>
        )}
      </span>
    );
  };

  // 角色说明文案（面板栏右侧）
  const batchRoleNote = useMemo(() => {
    if (batchesInitialLoading || batchesFailed || isTrueEmptyBatches) return null;
    if (hasSuperCodePerms) {
      return <span className="h6-role-note">点一行看详情和码 · 新的在前</span>;
    }
    if (ctx.access.create) {
      return (
        <span className="h6-role-note">
          <Lock size={13} aria-hidden />
          码打码显示；看原码、导出、作废、重试要超级管理员
        </span>
      );
    }
    return null;
  }, [batchesInitialLoading, batchesFailed, isTrueEmptyBatches, hasSuperCodePerms, ctx.access.create]);

  const batchCountLabel = tab === "batches" && batchData && totalAllBatches > 0
    ? `共 ${fmtNum(batchData.total)} 批`
    : null;

  return (
    <div className="h6-stack">
      <PageHeader
        pageId="H6"
        align="summary"
        title="礼品码"
        summary="批次经另一位超级管理员批准后生成；这里看进度、码和领取记录"
        guideOpen={guideOpen}
        onGuideOpenChange={setGuideOpen}
        meta={
          activeReadAt !== null ? (
            <span className="h6-head-meta">
              <span>{`${businessClock(activeReadAt)} 加载（${zone.label}）`}</span>
              <Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" />
            </span>
          ) : undefined
        }
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              icon={<RefreshCw size={14} aria-hidden />}
              loading={activeLoading}
              loadingText={<><RefreshCw size={14} className="rd-spin" aria-hidden />刷新</>}
              onClick={handleRefresh}
            >
              刷新
            </Button>
            {isReadOnlyViewer && (
              <span className="h6-head-readonly">
                <span className="h6-readonly-tag">
                  <Lock size={12} aria-hidden />
                  只读
                </span>
                <span className="h6-readonly-text">你只能查看；码打码显示，不能新建、导出或作废。</span>
              </span>
            )}
            {ctx.access.create && (hooks?.createPendingReason ?? (batchesFailed ? "列表没加载成功，暂时不能新建" : null)) && (
              <span className="h6-head-reason">
                {hooks?.createPendingReason ?? "列表没加载成功，暂时不能新建"}
              </span>
            )}
            {ctx.access.create && !hideHeaderCreate && (
              <Button
                variant="primary"
                icon={<Plus size={15} aria-hidden />}
                stableReason
                disabledReason={createDisabledReason ?? undefined}
                onClick={handleOpenCreate}
              >
                新建批次
              </Button>
            )}
          </>
        }
      />

      {/* 页头下方提示条插槽（建批结果未知恢复条、已提交/已作废提示条，统一使用 Notice variant="bordered"） */}
      {hooks?.topNotice}

      {/* 4 格状态统计筛选带：仅在「批次」页签展示，全空或失败时不展示空/旧计数 */}
      {tab === "batches" && batchesInitialLoading && <BandSkeleton />}
      {tab === "batches" && !batchesInitialLoading && !batchesFailed && batchData && totalAllBatches > 0 && (
        <ListBand
          label="礼品码批次状态统计"
          ariaLabel="按批次状态分组筛选"
          mode="filter"
          value={batchApplied.group}
          onChange={handleGroupToggle}
          items={bandItems}
        />
      )}

      <Panel flush>
        <div className="h6-panel-bar">
          <div className="h6-panel-tabs">
            <PageTabs
              label="礼品码列表视图"
              ids={tabIds}
              value={tab}
              onChange={(next) => setTab(next)}
              items={[
                { value: "batches", label: "批次" },
                { value: "claims", label: "领取记录" },
              ]}
            />
            {batchCountLabel && <span className="h6-total-count">{batchCountLabel}</span>}
          </div>
          {tab === "batches" ? batchRoleNote : <span className="h6-role-note">{`只记成功领取 · 码打码显示 · 时间按${zone.label}`}</span>}
        </div>

        {/* 批次页签 */}
        {tab === "batches" && (
          <div {...tabIds.panel("batches")}>
            <div className="h6-filter-zone">
              <FilterBar
                scope={
                  <div className="h6-batch-select">
                    <Select
                      aria-label="批次状态筛选"
                      value={batchApplied.state}
                      onChange={handleStateChange}
                      options={[{ value: "", label: "全部状态" }]}
                      groups={H6_STATE_FILTER_GROUPS}
                    />
                  </div>
                }
                onSubmit={handleBatchSubmit}
                querying={batchLoading}
                action={
                  <Button type="submit" loading={batchLoading} loadingText="查询">
                    查询
                  </Button>
                }
                onClear={handleBatchClear}
                canClear={hasAnyBatchFilterInput}
                clearDisabledReason="没有筛选条件"
                result={batchDraftDirty ? "条件未应用" : undefined}
              >
                <FilterField grow>
                  <div className="h6-search-wrap">
                    <Search size={14} className="h6-search-ico" aria-hidden />
                    <Input
                      aria-label="按批次号精确查找"
                      placeholder="批次号，精确查找"
                      value={batchIdDraft}
                      onChange={(event) => setBatchIdDraft(event.target.value)}
                    />
                  </div>
                </FilterField>
              </FilterBar>
            </div>

            {batchesFailed ? (
              <div className="h6-state-box" role="alert" data-module-health-state="error">
                <span className="h6-state-icon" data-tone="error" aria-hidden="true">
                  <AlertTriangle size={20} strokeWidth={1.9} />
                </span>
                <h2 className="h6-state-title">批次列表加载失败</h2>
                <p className="h6-state-desc">
                  <KeepText text="这次没拿到数据，页面不显示旧的数字。可以重试；一直读不出请联系技术支持。" />
                </p>
                <div className="h6-state-actions">
                  <Button icon={<RefreshCw size={14} aria-hidden />} onClick={handleRefresh}>
                    重试
                  </Button>
                </div>
                {batchErrorAt !== null && (
                  <span className="h6-state-meta">
                    {`${businessClock(batchErrorAt)} 读取失败（${zone.label}）`}
                  </span>
                )}
              </div>
            ) : isTrueEmptyBatches ? (
              <div className="h6-state-box" role="status">
                <span className="h6-state-icon" aria-hidden="true">
                  <Gift size={20} strokeWidth={1.8} />
                </span>
                <h2 className="h6-state-title">还没有礼品码批次</h2>
                <p className="h6-state-desc">
                  {ctx.access.create ? (
                    <>
                      <span className="h6-state-line">新建一批码并提交，另一位超级管理员批准后系统才生成。</span>
                      <span className="h6-state-line">生成完后在这里看进度、导出和领取记录。</span>
                    </>
                  ) : (
                    <>
                      <span className="h6-state-line">超级管理员或增长运营新建并提交后，批次会出现在这里。</span>
                      <span className="h6-state-line">你可以查看进度和打码后的码。</span>
                    </>
                  )}
                </p>
                <div className="h6-state-actions">
                  {ctx.access.create && (
                    <Button
                      variant="primary"
                      icon={<Plus size={15} aria-hidden />}
                      stableReason
                      disabledReason={createDisabledReason ?? undefined}
                      onClick={handleOpenCreate}
                    >
                      新建批次
                    </Button>
                  )}
                  <Button variant="ghost" icon={<BookOpen size={14} aria-hidden />} onClick={() => setGuideOpen(true)}>
                    先看运营指南
                  </Button>
                </div>
              </div>
            ) : isFilteredEmptyBatches ? (
              <div className="h6-state-box" role="status">
                <span className="h6-state-icon" aria-hidden="true">
                  <Search size={20} strokeWidth={1.8} />
                </span>
                <h2 className="h6-state-title">没有符合条件的批次</h2>
                <p className="h6-state-desc">
                  {batchApplied.batchId ? (
                    <>
                      <span className="rd-keep">
                        没有找到批次号为 <span className="h6-state-inline-code">{batchApplied.batchId}</span> 的记录。
                      </span>
                      <span className="rd-keep">请核对完整批次号，或清除筛选查看全部批次。</span>
                    </>
                  ) : (
                    <KeepText text="当前筛选条件下没有礼品码批次，可以切换状态或清除筛选查看全部。" />
                  )}
                </p>
                <div className="h6-state-actions">
                  <Button icon={<RefreshCw size={14} aria-hidden />} onClick={handleRefresh}>
                    重新查询
                  </Button>
                  {hasAnyBatchFilterInput && <Button onClick={handleBatchClear}>清除筛选</Button>}
                </div>
              </div>
            ) : (
              <>
                {batchesInitialLoading && <div className="h6-load-line" role="status">正在加载…</div>}
                <Table label="礼品码批次列表" className="h6-table h6-batch-table">
                  <thead>
                    <tr>
                      <Th sticky="start" className="h6-col-batch">批次 · 提交与批准</Th>
                      <Th className="h6-col-reward">每张内容</Th>
                      <Th align="right" className="h6-col-qty">张数</Th>
                      <Th align="right" className="h6-col-claimed">已领</Th>
                      <Th align="right" className="h6-col-unclaimed">未领</Th>
                      <Th align="right" className="h6-col-voided">已作废</Th>
                      <Th align="right" className="h6-col-expired">已过期</Th>
                      <Th className="h6-col-expiry">{`有效期至（${zone.label}）`}</Th>
                      <Th className="h6-col-status">状态</Th>
                      <Th sticky="end" className="h6-col-actions">操作</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {batchesInitialLoading ? (
                      <TableLoading columns={10} rows={6} />
                    ) : (
                      (batchData?.items ?? []).map((batch) => {
                        const reward = formatBatchRewards(batch);
                        const actorsText = formatBatchActors(batch);
                        const hasActorIdentity = Boolean(batch.makerIdentity || batch.checkerIdentity);
                        const actorLines = hasActorIdentity ? splitBatchActorLines(batch) : null;
                        return (
                          <Tr
                            key={batch.batchId}
                            selected={hooks?.selectedBatchId === batch.batchId}
                            onOpen={() => handleOpenDetail(batch)}
                          >
                            <Td sticky="start" className="h6-col-batch">
                              <Cell
                                mono
                                full
                                main={<span className="h6-main-strong">{batch.batchId}</span>}
                                sub={
                                  actorLines ? (
                                    <span className="h6-actors-wrap" title={actorsText} aria-label={actorsText}>
                                      <span>{actorLines[0]}</span>
                                      <span>{actorLines[1]}</span>
                                    </span>
                                  ) : (
                                    <span className="h6-sub-ellipsis rd-cell-clip" title={actorsText} aria-label={actorsText}>
                                      {actorsText}
                                    </span>
                                  )
                                }
                                title={`${batch.batchId} · ${actorsText}`}
                              />
                            </Td>
                            <Td className="h6-col-reward">
                              <Cell
                                full
                                main={reward.main}
                                sub={
                                  reward.sub ? (
                                    <span className="h6-sub-ellipsis" title={reward.sub} aria-label={reward.sub}>
                                      {reward.sub}
                                    </span>
                                  ) : undefined
                                }
                                title={reward.plain}
                              />
                            </Td>
                            <Td align="right" className="h6-col-qty">{renderQuantityCell(batch)}</Td>
                            <Td align="right" className="h6-col-claimed">{renderCountCell(batch, batch.claimed)}</Td>
                            <Td align="right" className="h6-col-unclaimed">{renderUnclaimedCell(batch)}</Td>
                            <Td align="right" className="h6-col-voided">{renderCountCell(batch, batch.voided)}</Td>
                            <Td align="right" className="h6-col-expired">{renderCountCell(batch, batch.expired)}</Td>
                            <Td className="h6-col-expiry">
                              <Cell
                                num
                                full
                                main={batch.endsAt ? <ListTime value={batch.endsAt} /> : <span className="h6-zero">未起算</span>}
                                sub={`有效 ${fmtNum(batch.validDays)} 天`}
                              />
                            </Td>
                            <Td className="h6-col-status">{renderStatusCell(batch)}</Td>
                            <Td sticky="end" className="h6-col-actions">{renderRowActions(batch)}</Td>
                          </Tr>
                        );
                      })
                    )}
                  </tbody>
                </Table>

                {batchData && batchData.total > 0 && (
                  <div className="h6-pager-wrap">
                    <Pager
                      label="礼品码批次"
                      unit="批"
                      showRange
                      hideTotal
                      jump
                      total={batchData.total}
                      page={batchApplied.page}
                      pageSize={batchApplied.pageSize}
                      sizes={H6_PAGE_SIZES}
                      loading={batchLoading}
                      onPage={(nextPage) => setBatchApplied((prev) => ({ ...prev, page: nextPage }))}
                      onPageSize={(nextSize) => setBatchApplied((prev) => ({ ...prev, page: 1, pageSize: nextSize }))}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* 领取记录页签 */}
        {tab === "claims" && (
          <div {...tabIds.panel("claims")}>
            <div className="h6-filter-zone">
              <FilterBar
                scope={
                  <div className="h6-batch-picker">
                    <SearchSelect
                      aria-label="按批次筛选领取记录"
                      placeholder="全部批次"
                      value={claimBatchDraft}
                      onChange={(val) => {
                        setClaimBatchDraft(val);
                        setClaimNotice(null);
                      }}
                      options={claimBatchOptions}
                      selected={claimApplied.batchId}
                      onSelect={handleClaimBatchSelect}
                      empty="输入完整批次号后按回车或点查询"
                    />
                  </div>
                }
                onSubmit={handleClaimSubmit}
                querying={claimLoading}
                action={
                  <Button type="submit" loading={claimLoading} loadingText="查询">
                    查询
                  </Button>
                }
                onClear={handleClaimClear}
                canClear={hasAnyClaimFilterInput}
                clearDisabledReason="没有筛选条件"
                notice={claimNotice}
                result={!claimNotice && claimDraftDirty ? "条件未应用" : undefined}
              >
                <FilterField grow>
                  <div className="h6-search-wrap">
                    <Search size={14} className="h6-search-ico" aria-hidden />
                    <Input
                      aria-label="按用户编码或系统编号查找领取记录"
                      placeholder="用户编码或系统编号"
                      value={claimUserKeyDraft}
                      onChange={(event) => {
                        setClaimUserKeyDraft(event.target.value);
                        if (claimNotice) setClaimNotice(null);
                      }}
                    />
                  </div>
                </FilterField>
              </FilterBar>
            </div>

            {claimError && !claimData ? (
              <div className="h6-state-box" role="alert" data-module-health-state="error">
                <span className="h6-state-icon" data-tone="error" aria-hidden="true">
                  <AlertTriangle size={20} strokeWidth={1.9} />
                </span>
                <h2 className="h6-state-title">领取记录加载失败</h2>
                <p className="h6-state-desc">
                  <span className="h6-state-line">这次没拿到数据，页面不显示旧的记录。</span>
                  <span className="h6-state-line">筛选条件已保留，可以重试；一直读不出请联系技术支持。</span>
                </p>
                <div className="h6-state-actions">
                  <Button icon={<RefreshCw size={14} aria-hidden />} onClick={handleRefresh}>
                    重试
                  </Button>
                </div>
                {claimErrorAt !== null && (
                  <span className="h6-state-meta">
                    {`${businessClock(claimErrorAt)} 读取失败（${zone.label}）`}
                  </span>
                )}
              </div>
            ) : claimData && claimData.items.length === 0 && !claimLoading ? (
              <div className="h6-state-box" role="status">
                <span className="h6-state-icon" aria-hidden="true">
                  <Search size={20} strokeWidth={1.8} />
                </span>
                <h2 className="h6-state-title">
                  {hasAppliedClaimFilter ? "没有符合条件的领取记录" : "还没有领取记录"}
                </h2>
                <p className="h6-state-desc">
                  {claimApplied.batchId && claimApplied.userKey ? (
                    <>
                      <span className="rd-keep">
                        批次 <span className="h6-state-inline-code">{claimApplied.batchId}</span> 下，
                      </span>
                      <span className="rd-keep">
                        用户编码 <span className="h6-state-inline-num">{claimApplied.userKey}</span> 还没有成功领取过。
                      </span>
                      <span className="rd-keep">只记成功领取，输错和被拒的不在这里。</span>
                    </>
                  ) : claimApplied.batchId ? (
                    <>
                      <span className="rd-keep">
                        批次 <span className="h6-state-inline-code">{claimApplied.batchId}</span> 下还没有成功领取记录。
                      </span>
                      <span className="rd-keep">只记成功领取，输错和被拒的不在这里。</span>
                    </>
                  ) : claimApplied.userKey ? (
                    <>
                      <span className="rd-keep">
                        用户 <span className="h6-state-inline-num">{claimApplied.userKey}</span> 还没有成功领取过礼品码。
                      </span>
                      <span className="rd-keep">只记成功领取，输错和被拒的不在这里。</span>
                    </>
                  ) : (
                    <>
                      <span className="h6-state-line">用户成功领取礼品码后，记录会出现在这里。</span>
                      <span className="h6-state-line">只记成功领取，输错和被拒的不在这里。</span>
                    </>
                  )}
                </p>
                <div className="h6-state-actions">
                  <Button icon={<RefreshCw size={14} aria-hidden />} onClick={handleRefresh}>
                    重新查询
                  </Button>
                  {hasAnyClaimFilterInput && <Button onClick={handleClaimClear}>清除筛选</Button>}
                </div>
              </div>
            ) : (
              <>
                {claimLoading && !claimData && <div className="h6-load-line" role="status">正在加载…</div>}
                <Table label="礼品码领取记录列表" className="h6-table h6-claims-table">
                  <thead>
                    <tr>
                      <Th className="h6-claim-col-time">领取时间</Th>
                      <Th className="h6-claim-col-user">用户编码 · 领取单号</Th>
                      <Th className="h6-claim-col-batch">批次</Th>
                      <Th className="h6-claim-col-code">码（打码）</Th>
                      <Th className="h6-claim-col-reward">整组内容</Th>
                      <Th className="h6-claim-col-usdt">直发 USDT（领取时）</Th>
                      <Th className="h6-claim-col-device">试用设备 · 状态</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {claimLoading && !claimData ? (
                      <TableLoading columns={7} rows={6} />
                    ) : (
                      (claimData?.items ?? []).map((claim) => {
                        const { money: claimMoney, extras: claimExtras } = splitH6Rewards(claim);
                        const rewardParts = formatClaimRewardParts(claim);
                        const rewardSummary = rewardParts.length > 0 ? rewardParts.join(" + ") : "—";
                        const extrasText = claimExtras.length > 0 ? claimExtras.join(" + ") : null;
                        const extrasLabel = extrasText ? (claimMoney.length > 0 ? `+ ${extrasText}` : extrasText) : null;
                        const usdtFoldText =
                          claim.usdtStatus === "AVAILABLE"
                            ? "直发 USDT 已到账"
                            : claim.usdtStatus === "PENDING_REVIEW"
                              ? "直发 USDT 待审核"
                              : null;
                        const codeBatchFold = `${claim.batchId} · 序号 ${fmtNum(claim.serial)}`;
                        const isCopied = copiedClaimId === claim.claimId;
                        const isCopyFailed = copyFailedClaimId === claim.claimId;
                        const hasTrial = Boolean(claim.instanceNo || claim.deviceState);
                        const deviceStateText = formatClaimDeviceState(claim);
                        const deviceEnd = getClaimDeviceEndTime(claim);
                        const deviceEndFmt = deviceEnd ? businessListTime(deviceEnd.timeValue, zone.zoneId) : null;
                        const showDeviceEnd = Boolean(deviceEnd && deviceEndFmt && deviceEndFmt.short !== "—");
                        const deviceEndSpaceIdx = deviceEndFmt ? deviceEndFmt.short.indexOf(" ") : -1;
                        const deviceEndDate =
                          deviceEndFmt && deviceEndSpaceIdx > 0 ? deviceEndFmt.short.slice(0, deviceEndSpaceIdx) : null;
                        const deviceEndClock =
                          deviceEndFmt && deviceEndSpaceIdx > 0 ? deviceEndFmt.short.slice(deviceEndSpaceIdx + 1) : null;
                        const deviceSubTitle = showDeviceEnd && deviceEnd && deviceEndFmt
                          ? `${deviceStateText} · ${deviceEnd.prefix}${deviceEndFmt.full}`
                          : deviceStateText;
                        return (
                          <Fragment key={claim.claimId}>
                            <Tr>
                              <Td className="h6-claim-col-time">
                                <ListTime value={claim.claimedAt} />
                              </Td>
                              <Td className="h6-claim-col-user">
                                <Cell
                                  num
                                  full
                                  main={<span className="h6-main-strong">{claim.userCode}</span>}
                                  sub={
                                    <span className="h6-claim-id-row">
                                      <ClaimIdText claimId={claim.claimId} />
                                      <IconTip
                                        label={
                                          <span className="h6-copy-tip">
                                            <span>{isCopied ? "已复制" : "复制领取单号"}</span>
                                            <span className="h6-copy-tip-id" data-mono="">{claim.claimId}</span>
                                          </span>
                                        }
                                      >
                                        <button
                                          type="button"
                                          className="rd-iconbtn h6-claim-copy"
                                          data-size="sm"
                                          data-copied={isCopied ? "" : undefined}
                                          aria-label={isCopied ? `已复制 ${claim.claimId}` : `复制领取单号 ${claim.claimId}`}
                                          onClick={() => handleCopyClaimId(claim.claimId)}
                                        >
                                          {isCopied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
                                        </button>
                                      </IconTip>
                                    </span>
                                  }
                                />
                              </Td>
                              <Td className="h6-claim-col-batch">
                                <Cell
                                  mono
                                  full
                                  main={<MiddleIdText value={claim.batchId} className="h6-main-strong" title={codeBatchFold} />}
                                  sub={`序号 ${fmtNum(claim.serial)}`}
                                  title={codeBatchFold}
                                />
                              </Td>
                              <Td className="h6-claim-col-code">
                                <Cell
                                  full
                                  main={<MaskedGiftCode code={claim.maskedCode} />}
                                  sub={
                                    <span className="h6-fold-only h6-claim-batch-fold" title={codeBatchFold}>
                                      <MiddleIdText value={claim.batchId} reserveSibling title={codeBatchFold} />
                                      <span className="h6-claim-batch-serial">{` · 序号 ${fmtNum(claim.serial)}`}</span>
                                    </span>
                                  }
                                  title={isClaimsFolded ? codeBatchFold : undefined}
                                />
                              </Td>
                              <Td className="h6-claim-col-reward">
                                <Cell
                                  full
                                  main={
                                    rewardParts.length > 0 ? (
                                      <span className="h6-claim-reward" aria-label={rewardSummary}>
                                        {claimMoney.map((item, idx) => (
                                          <Fragment key={item.unit}>
                                            {idx > 0 && <span className="h6-claim-inline-space" aria-hidden="true"> </span>}
                                            <span className="h6-claim-money-part">
                                              <H6MoneyAmount amount={item.amount} unit={item.unit} plus={idx > 0} />
                                            </span>
                                          </Fragment>
                                        ))}
                                        {extrasLabel && (
                                          <>
                                            {claimMoney.length > 0 && (
                                              <span className="h6-claim-inline-space" aria-hidden="true"> </span>
                                            )}
                                            <span
                                              className="h6-claim-extra rd-cell-clip"
                                              title={extrasText ?? undefined}
                                              aria-label={extrasText ?? undefined}
                                            >
                                              {extrasLabel}
                                            </span>
                                          </>
                                        )}
                                      </span>
                                    ) : (
                                      <span className="h6-zero">—</span>
                                    )
                                  }
                                  sub={
                                    usdtFoldText ? (
                                      <span
                                        className="h6-fold-only h6-sub-ellipsis rd-cell-clip"
                                        title={usdtFoldText}
                                        aria-label={usdtFoldText}
                                      >
                                        {claim.usdtStatus === "PENDING_REVIEW" ? (
                                          <>
                                            直发 USDT <span className="h6-warn-text">待审核</span>
                                          </>
                                        ) : (
                                          usdtFoldText
                                        )}
                                      </span>
                                    ) : undefined
                                  }
                                  title={usdtFoldText ? `${rewardSummary} · ${usdtFoldText}` : rewardSummary}
                                />
                              </Td>
                              <Td className="h6-claim-col-usdt">
                                {claim.usdtStatus === "AVAILABLE" ? (
                                  "已到账"
                                ) : claim.usdtStatus === "PENDING_REVIEW" ? (
                                  <span className="h6-warn-text">待审核</span>
                                ) : (
                                  <span className="h6-zero">—</span>
                                )}
                              </Td>
                              <Td className="h6-claim-col-device">
                                {hasTrial ? (
                                  <Cell
                                    mono
                                    full
                                    main={
                                      claim.instanceNo ? (
                                        <MiddleIdText value={claim.instanceNo} className="h6-main-strong" />
                                      ) : (
                                        <span className="h6-main-strong">—</span>
                                      )
                                    }
                                    sub={
                                      <span className="h6-claim-device-sub" title={deviceSubTitle}>
                                        <span className="h6-claim-device-state">{deviceStateText}</span>
                                        {showDeviceEnd && deviceEnd && deviceEndFmt && (
                                          <>
                                            <span className="h6-claim-device-sep" aria-hidden="true">{" · "}</span>
                                            <span className="h6-claim-device-time rd-cell-clip">
                                              {deviceEndFmt.iso ? (
                                                <time className="rd-list-time" dateTime={deviceEndFmt.iso} title={deviceEndFmt.full}>
                                                  {deviceEndDate && deviceEndClock ? (
                                                    <>
                                                      <span className="h6-time-date">{`${deviceEnd.prefix}${deviceEndDate}`}</span>
                                                      {" "}
                                                      <span className="h6-time-clock">{deviceEndClock}</span>
                                                    </>
                                                  ) : (
                                                    `${deviceEnd.prefix}${deviceEndFmt.short}`
                                                  )}
                                                </time>
                                              ) : (
                                                <span className="rd-list-time">{`${deviceEnd.prefix}${deviceEndFmt.short}`}</span>
                                              )}
                                            </span>
                                          </>
                                        )}
                                      </span>
                                    }
                                    title={`${claim.instanceNo ?? "—"}\n${deviceSubTitle}`}
                                  />
                                ) : (
                                  <span className="h6-zero">—</span>
                                )}
                              </Td>
                            </Tr>
                            {isCopyFailed && (
                              <tr className="h6-claim-copy-fail-row">
                                <td colSpan={isClaimsFolded ? 5 : 7} className="h6-claim-copy-fail-cell">
                                  <div className="h6-claim-copy-fail" role="alert">
                                    <code className="h6-claim-copy-fail-id">{claim.claimId}</code>
                                    <span className="h6-claim-copy-fail-msg">复制失败，请选中后手动复制</span>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })
                    )}
                  </tbody>
                </Table>

                {claimData && claimData.total > 0 && (
                  <div className="h6-pager-wrap">
                    <Pager
                      label="领取记录"
                      unit="条"
                      showRange
                      jump
                      total={claimData.total}
                      page={claimApplied.page}
                      pageSize={claimApplied.pageSize}
                      sizes={H6_PAGE_SIZES}
                      loading={claimLoading}
                      onPage={(nextPage) => setClaimApplied((prev) => ({ ...prev, page: nextPage }))}
                      onPageSize={(nextSize) => setClaimApplied((prev) => ({ ...prev, page: 1, pageSize: nextSize }))}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </Panel>
    </div>
  );
}

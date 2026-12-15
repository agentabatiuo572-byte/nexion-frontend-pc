"use client";

/**
 * M3 客户资料「礼品码」块开发样张页（/dev-preview/m3-gift）。
 * 仅在开发环境出现（page.tsx 在生产 notFound，外壳在 shell-switch.tsx 仅放行开发环境）。
 * 网址参数：
 * - state：原型的 12 种状态（默认 peak）及 4 种扩展核验态
 * - theme：light | dark
 * - width：narrow（侧栏内容宽 276）| narrow256（1280–1439 极窄侧栏内容宽 256）| wide（弹窗宽 680）| drawer（M1 抽屉宽 540 / 内容宽 499）| both（默认并排对照）
 */
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import { Button, Fold, RdPage, Select, type SelectOption } from "@/app/components/rd";
import {
  M3GiftCodes,
  M3_GIFT_PAGE_SIZE,
  type M3GiftAttemptsState,
  type M3GiftClaimsState,
  type M3GiftCopyFeedback,
} from "@/app/components/domain-views/m-tabs/m3-gift-codes";
import "@/app/components/domain-views/m-tabs/m3-customer-profile.css";
import {
  ALL_23_CLAIMS,
  ATTEMPTS_CROSS_YEAR,
  ATTEMPTS_EMPTY_LOCKED,
  ATTEMPTS_LOCKED_CROSS_DAY,
  ATTEMPTS_LOCKED_PEAK,
  ATTEMPTS_UNLOCKED_CAP,
  ATTEMPTS_UNLOCKED_SHORT,
  CROSS_DAY_EVALUATED_AT,
  CROSS_YEAR_CLAIMS,
  CROSS_YEAR_EVALUATED_AT,
  FIXTURE_EVALUATED_AT,
  FIXTURE_LOCKED_CROSS_DAY,
  FIXTURE_LOCKED_UNTIL,
  FIXTURE_NET_ERROR,
  PAGE2_CLAIMS,
  PEAK_CLAIMS,
  PENDING_REVIEW_CLAIMS,
} from "./fixtures";

export const PROTO_STATES = [
  "peak",
  "collapsed",
  "loading",
  "empty",
  "empty-locked",
  "rec-error",
  "att-error",
  "both-error",
  "retrying",
  "page2",
  "unlocked-cap",
  "copied",
] as const;

export const EXTRA_STATES = [
  "cross-year",
  "pending-review",
  "refreshing",
  "refresh-stale",
  "copy-failed",
] as const;

export const ALL_STATES = [...PROTO_STATES, ...EXTRA_STATES] as const;
export type PreviewStateName = (typeof ALL_STATES)[number];
export type PreviewWidthMode = "narrow" | "narrow256" | "wide" | "drawer" | "both";

const STATE_META: Record<PreviewStateName, { title: string; desc: string }> = {
  peak: {
    title: "礼品码 · 高峰主态",
    desc: "5 笔兑换、15 条失败（一小时内 10 次计错触发 17:42 解锁）。锁定条置于块首（兑换记录之上），试用设备去进度条，只留文字。",
  },
  collapsed: {
    title: "礼品码 · 收起",
    desc: "默认收起。右栏未锁定时摘要写总数「5 笔」；弹窗有锁定时摘要写「5 笔 · 兑换锁定中」。",
  },
  loading: {
    title: "礼品码 · 加载中",
    desc: "两部分各自加载、各自呈现加载态，首次加载不出分页。",
  },
  empty: {
    title: "礼品码 · 空",
    desc: "无兑换记录、最近 30 天无失败，各写空态说明与何时会出现记录。",
  },
  "empty-locked": {
    title: "礼品码 · 没兑换过 · 正锁着",
    desc: "一笔未兑换成功，一小时内 10 次计错被锁。摘要写「没有兑换记录 · 兑换锁定中」，锁定条在块首。",
  },
  "rec-error": {
    title: "礼品码 · 兑换记录读取失败",
    desc: "兑换记录读失败给错误卡和重试，失败记录与块首锁定条照常；摘要同时露出失败与锁定，互不覆盖。",
  },
  "att-error": {
    title: "礼品码 · 失败记录读取失败",
    desc: "兑换记录与分页照常，失败记录给错误卡和重试；锁定信息读不出时不显示锁定条。",
  },
  "both-error": {
    title: "礼品码 · 两部分都读取失败",
    desc: "两路各自独立错误卡、各自重试，摘要写「加载失败」。",
  },
  retrying: {
    title: "礼品码 · 重试中",
    desc: "点击重试后兑换记录切入重试中状态并禁用重试按钮（保留焦点），失败记录与锁定条不受影响。",
  },
  page2: {
    title: "礼品码 · 翻到第 2 页",
    desc: "共 23 笔，每页固定 20 笔，第 2 页剩 3 笔；共用 Pager 显示「第 2 / 2 页 · 共 23 笔」，展开时标题行不重复总数。",
  },
  "unlocked-cap": {
    title: "礼品码 · 已解锁 · 失败满 20 条",
    desc: "先前锁定已到期解除（无锁定条），最近 30 天失败达 20 条上限，覆盖全部 12 类拒绝原因及其他原因。",
  },
  copied: {
    title: "礼品码 · 复制与看全单号",
    desc: "第 1 笔复制成功保留按钮仅图标变对勾，提示文字换为「已复制」（不占行宽、单号不变）；第 2 笔窄栏省略单号时复制按钮悬停/聚焦展示完整单号，宽栏完整显示不省略。",
  },
  "cross-year": {
    title: "礼品码 · 跨年时间样例",
    desc: "读取时刻 2027-01-05：兑换记录与失败记录同屏含当年与 2026 年时间，跨年时间在固定时间列内只在日期与时刻间折行、不压右侧。",
  },
  "pending-review": {
    title: "礼品码 · 待审核与跨日锁定",
    desc: "核验扩展态：两币均显示「待审核」、单次兑换写一次「领取时待审核」、已用 0 张转盘票与跨日解锁日期。",
  },
  refreshing: {
    title: "礼品码 · 刷新中",
    desc: "核验扩展态：同条件刷新保留旧内容并标刷新中，分页按钮禁用。",
  },
  "refresh-stale": {
    title: "礼品码 · 刷新失败保留旧数据",
    desc: "核验扩展态：刷新失败保留旧数据并标「以下是 HH:mm 的数据」，旧锁不作为当前锁显示在块首。",
  },
  "copy-failed": {
    title: "礼品码 · 复制失败回退",
    desc: "核验扩展态：剪贴板不可用时原位展示可选中的完整领取单号并提示「复制失败，请选中后手动复制」。",
  },
};

const STATE_OPTIONS: readonly SelectOption[] = ALL_STATES.map((value) => ({
  value,
  label: STATE_META[value].title.replace(/^礼品码 · /, ""),
}));

const WIDTH_OPTIONS: readonly SelectOption[] = [
  { value: "both", label: "并排对照（276 + 680）" },
  { value: "narrow", label: "窄版 · M3 侧栏（276）" },
  { value: "narrow256", label: "极窄 · M3 侧栏（256）" },
  { value: "wide", label: "宽版 · 展开弹窗（680）" },
  { value: "drawer", label: "宽版 · M1 抽屉（499）" },
];

interface ScenarioData {
  claims: M3GiftClaimsState;
  attempts: M3GiftAttemptsState;
  defaultOpen: boolean;
  /** 仅 collapsed 态：右栏展示未锁样本，弹窗展示已锁收起样本，与原型一一对应。 */
  wideAttemptsOverride?: M3GiftAttemptsState;
  initialCopyFeedback?: M3GiftCopyFeedback | null;
  previewTooltipClaimNo?: string | null;
  simulateCopyFail?: boolean;
}

function buildScenario(state: PreviewStateName): ScenarioData {
  const peakClaims: M3GiftClaimsState = {
    status: "ready",
    data: {
      records: PEAK_CLAIMS,
      total: PEAK_CLAIMS.length,
      page: 1,
      pageSize: M3_GIFT_PAGE_SIZE,
      evaluatedAt: FIXTURE_EVALUATED_AT,
    },
  };
  const lockedAttempts: M3GiftAttemptsState = {
    status: "ready",
    data: {
      records: ATTEMPTS_LOCKED_PEAK,
      lockedUntil: FIXTURE_LOCKED_UNTIL,
      evaluatedAt: FIXTURE_EVALUATED_AT,
    },
  };
  const unlockedShortAttempts: M3GiftAttemptsState = {
    status: "ready",
    data: {
      records: ATTEMPTS_UNLOCKED_SHORT,
      lockedUntil: null,
      evaluatedAt: FIXTURE_EVALUATED_AT,
    },
  };

  switch (state) {
    case "peak":
      return { claims: peakClaims, attempts: lockedAttempts, defaultOpen: true };
    case "collapsed":
      return {
        claims: peakClaims,
        attempts: unlockedShortAttempts,
        wideAttemptsOverride: lockedAttempts,
        defaultOpen: false,
      };
    case "loading":
      return {
        claims: { status: "loading" },
        attempts: { status: "loading" },
        defaultOpen: true,
      };
    case "empty":
      return {
        claims: {
          status: "ready",
          data: { records: [], total: 0, page: 1, pageSize: M3_GIFT_PAGE_SIZE, evaluatedAt: FIXTURE_EVALUATED_AT },
        },
        attempts: {
          status: "ready",
          data: { records: [], lockedUntil: null, evaluatedAt: FIXTURE_EVALUATED_AT },
        },
        defaultOpen: true,
      };
    case "empty-locked":
      return {
        claims: {
          status: "ready",
          data: { records: [], total: 0, page: 1, pageSize: M3_GIFT_PAGE_SIZE, evaluatedAt: FIXTURE_EVALUATED_AT },
        },
        attempts: {
          status: "ready",
          data: {
            records: ATTEMPTS_EMPTY_LOCKED,
            lockedUntil: FIXTURE_LOCKED_UNTIL,
            evaluatedAt: FIXTURE_EVALUATED_AT,
          },
        },
        defaultOpen: true,
      };
    case "rec-error":
      return {
        claims: { status: "error", error: FIXTURE_NET_ERROR },
        attempts: lockedAttempts,
        defaultOpen: true,
      };
    case "att-error":
      return {
        claims: peakClaims,
        attempts: { status: "error", error: FIXTURE_NET_ERROR },
        defaultOpen: true,
      };
    case "both-error":
      return {
        claims: { status: "error", error: FIXTURE_NET_ERROR },
        attempts: { status: "error", error: FIXTURE_NET_ERROR },
        defaultOpen: true,
      };
    case "retrying":
      return {
        claims: { status: "error", refreshing: true, error: FIXTURE_NET_ERROR },
        attempts: lockedAttempts,
        defaultOpen: true,
      };
    case "page2":
      return {
        claims: {
          status: "ready",
          data: {
            records: PAGE2_CLAIMS,
            total: ALL_23_CLAIMS.length,
            page: 2,
            pageSize: M3_GIFT_PAGE_SIZE,
            evaluatedAt: FIXTURE_EVALUATED_AT,
          },
        },
        attempts: unlockedShortAttempts,
        defaultOpen: true,
      };
    case "unlocked-cap":
      return {
        claims: peakClaims,
        attempts: {
          status: "ready",
          data: {
            records: ATTEMPTS_UNLOCKED_CAP,
            lockedUntil: null,
            evaluatedAt: FIXTURE_EVALUATED_AT,
          },
        },
        defaultOpen: true,
      };
    case "copied":
      return {
        claims: peakClaims,
        attempts: lockedAttempts,
        defaultOpen: true,
        initialCopyFeedback: { claimNo: PEAK_CLAIMS[0].claimNo, status: "copied" },
        previewTooltipClaimNo: PEAK_CLAIMS[1].claimNo,
      };
    case "cross-year":
      return {
        claims: {
          status: "ready",
          data: {
            records: CROSS_YEAR_CLAIMS,
            total: CROSS_YEAR_CLAIMS.length,
            page: 1,
            pageSize: M3_GIFT_PAGE_SIZE,
            evaluatedAt: CROSS_YEAR_EVALUATED_AT,
          },
        },
        attempts: {
          status: "ready",
          data: {
            records: ATTEMPTS_CROSS_YEAR,
            lockedUntil: null,
            evaluatedAt: CROSS_YEAR_EVALUATED_AT,
          },
        },
        defaultOpen: true,
      };
    case "pending-review":
      return {
        claims: {
          status: "ready",
          data: {
            records: PENDING_REVIEW_CLAIMS,
            total: PENDING_REVIEW_CLAIMS.length,
            page: 1,
            pageSize: M3_GIFT_PAGE_SIZE,
            evaluatedAt: CROSS_DAY_EVALUATED_AT,
          },
        },
        attempts: {
          status: "ready",
          data: {
            records: ATTEMPTS_LOCKED_CROSS_DAY,
            lockedUntil: FIXTURE_LOCKED_CROSS_DAY,
            evaluatedAt: CROSS_DAY_EVALUATED_AT,
          },
        },
        defaultOpen: true,
      };
    case "refreshing":
      return {
        claims: { ...peakClaims, refreshing: true },
        attempts: { ...lockedAttempts, refreshing: true },
        defaultOpen: true,
      };
    case "refresh-stale":
      return {
        claims: { ...peakClaims, error: FIXTURE_NET_ERROR },
        attempts: { ...lockedAttempts, error: FIXTURE_NET_ERROR },
        defaultOpen: true,
      };
    case "copy-failed":
      return {
        claims: peakClaims,
        attempts: unlockedShortAttempts,
        defaultOpen: true,
        initialCopyFeedback: { claimNo: PEAK_CLAIMS[0].claimNo, status: "failed" },
        simulateCopyFail: true,
      };
  }
}

export function M3GiftPreview() {
  const query = useSearchParams();
  const requestedState = query.get("state") ?? "";
  const urlState: PreviewStateName = (ALL_STATES as readonly string[]).includes(requestedState)
    ? (requestedState as PreviewStateName)
    : "peak";
  const requestedWidth = query.get("width") ?? "";
  const urlWidth: PreviewWidthMode =
    requestedWidth === "narrow" || requestedWidth === "narrow256" || requestedWidth === "wide" || requestedWidth === "drawer" || requestedWidth === "both"
      ? requestedWidth
      : "both";
  const urlTheme = query.get("theme");

  const [stateName, setStateName] = useState<PreviewStateName>(urlState);
  const [widthMode, setWidthMode] = useState<PreviewWidthMode>(urlWidth);
  const [theme, setTheme] = useState<"light" | "dark">(urlTheme === "dark" ? "dark" : "light");

  useEffect(() => {
    setStateName(urlState);
  }, [urlState]);

  useEffect(() => {
    setWidthMode(urlWidth);
  }, [urlWidth]);

  useEffect(() => {
    if (urlTheme === "light" || urlTheme === "dark") {
      setTheme(urlTheme);
      document.documentElement.setAttribute("data-theme", urlTheme);
    }
  }, [urlTheme]);

  const updateUrl = (patch: { state?: PreviewStateName; width?: PreviewWidthMode; theme?: "light" | "dark" }) => {
    const params = new URLSearchParams(window.location.search);
    if (patch.state) {
      setStateName(patch.state);
      params.set("state", patch.state);
    }
    if (patch.width) {
      setWidthMode(patch.width);
      params.set("width", patch.width);
    }
    if (patch.theme) {
      setTheme(patch.theme);
      params.set("theme", patch.theme);
      document.documentElement.setAttribute("data-theme", patch.theme);
    }
    window.history.replaceState(null, "", `?${params.toString()}`);
  };

  return (
    <PreviewBoard
      key={`${stateName}:${widthMode}`}
      stateName={stateName}
      widthMode={widthMode}
      theme={theme}
      onChangeState={(next) => updateUrl({ state: next })}
      onChangeWidth={(next) => updateUrl({ width: next })}
      onChangeTheme={(next) => updateUrl({ theme: next })}
    />
  );
}

function SidebarShell({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  return (
    <div className="m3-gc-pv-col">
      <p className="m3-gc-pv-cap">
        {compact
          ? "M3 专属会话 · 右栏客户资料（1280–1439 极窄内容宽 256）"
          : "M3 专属会话 · 右栏客户资料（内容宽 276）"}
      </p>
      <aside className={compact ? "m3-gc-pv-sb m3-gc-pv-sb-256 rd-panel" : "m3-gc-pv-sb rd-panel"} aria-label="客户资料">
        <div className="m3-customer-sidebar">
          <header className="m3-profile-identity">
            <span className="m3-gc-pv-av" aria-hidden="true">TK</span>
            <div>
              <h3 className="m3-profile-name">
                <span className="m3-profile-nick">Trần Minh Khoa</span>
                <span className="m3-profile-level">用户分层 L4 · 团队等级 V3</span>
              </h3>
              <p className="m3-profile-meta">
                <span className="m3-profile-uid">用户编码 <span className="m3-gc-pv-mono">UV20481937</span></span>
                <span className="m3-profile-owner">当前专属客服 客服-阿雅</span>
              </p>
            </div>
          </header>
          <div className="m3-gc-pv-crop">风险研判、资金概览、客户标签略</div>
          <div className="m3-profile-body">
            <Fold inset title="账户与设备" summary="在网 2 / 持有 3 台">
              <p className="m3-profile-state">持有 3 台 · 在网 2 台</p>
            </Fold>
            <Fold inset title="首充与邀请" summary="首充：已首充">
              <p className="m3-profile-state">首充状态：有</p>
            </Fold>
            {children}
          </div>
          <div className="m3-gc-pv-next">
            <h4>快捷操作</h4>
          </div>
        </div>
      </aside>
    </div>
  );
}

function ModalShell({ children }: { children: ReactNode }) {
  return (
    <div className="m3-gc-pv-col">
      <p className="m3-gc-pv-cap">在本页展开资料 · 客户资料全部分组（弹窗宽 680）</p>
      <section className="m3-gc-pv-md rd-panel" aria-label="客户资料全部分组">
        <header className="m3-gc-pv-md-hd">
          <h3>客户资料全部分组</h3>
          <span className="m3-gc-pv-md-x" aria-hidden="true">
            <X size={16} />
          </span>
        </header>
        <div className="m3-gc-pv-md-body m3-service-profile">
          <div className="m3-gc-pv-crop">基本信息、首充与邀请统计、账户资金略</div>
          <Fold inset title="资金流水" summary="打开后查看">
            <p className="m3-profile-state">资金流水明细略</p>
          </Fold>
          <Fold inset title="风险信息" summary="中风险">
            <p className="m3-profile-state">风险等级：中风险</p>
          </Fold>
          <Fold inset title="设备信息" summary="持有 3 台 · 在网 2 台">
            <p className="m3-profile-state">持有 3 台 · 在网 2 台</p>
          </Fold>
          {children}
          <Fold inset title="标签与内部备注" summary="2 个标签 · 3 条备注">
            <p className="m3-profile-state">自定义标签与内部备注略</p>
          </Fold>
          <Fold inset title="服务与维护" summary="当前专属客服 客服-阿雅">
            <p className="m3-profile-state">当前专属客服：客服-阿雅</p>
          </Fold>
        </div>
        <footer className="m3-gc-pv-md-ft">
          <Button size="sm">返回会话</Button>
        </footer>
      </section>
    </div>
  );
}

function DrawerShell({ children }: { children: ReactNode }) {
  return (
    <div className="m3-gc-pv-col">
      <p className="m3-gc-pv-cap">M1 我的客户 · 客户资料抽屉（抽屉宽 540，内容宽 499）</p>
      <section className="m3-gc-pv-drawer rd-panel" aria-label="M1 客户资料抽屉">
        <header className="m3-gc-pv-md-hd">
          <h3>客户资料 · Trần Minh Khoa</h3>
          <span className="m3-gc-pv-md-x" aria-hidden="true">
            <X size={16} />
          </span>
        </header>
        <div className="m3-gc-pv-drawer-body m3-service-profile">
          <div className="m3-gc-pv-crop">风险研判、资金概览、客户标签略</div>
          <Fold inset title="账户与设备" summary="在网 2 / 持有 3 台">
            <p className="m3-profile-state">持有 3 台 · 在网 2 台</p>
          </Fold>
          <Fold inset title="首充与邀请" summary="首充：已首充">
            <p className="m3-profile-state">首充状态：有</p>
          </Fold>
          {children}
        </div>
      </section>
    </div>
  );
}

function PreviewBoard({
  stateName,
  widthMode,
  theme,
  onChangeState,
  onChangeWidth,
  onChangeTheme,
}: {
  stateName: PreviewStateName;
  widthMode: PreviewWidthMode;
  theme: "light" | "dark";
  onChangeState: (next: PreviewStateName) => void;
  onChangeWidth: (next: PreviewWidthMode) => void;
  onChangeTheme: (next: "light" | "dark") => void;
}) {
  const [initial] = useState(() => buildScenario(stateName));
  const [claims, setClaims] = useState<M3GiftClaimsState>(initial.claims);
  const [narrowAttempts, setNarrowAttempts] = useState<M3GiftAttemptsState>(initial.attempts);
  const [wideAttempts, setWideAttempts] = useState<M3GiftAttemptsState>(initial.wideAttemptsOverride ?? initial.attempts);
  const [narrowOpen, setNarrowOpen] = useState<boolean>(initial.defaultOpen);
  const [wideOpen, setWideOpen] = useState<boolean>(initial.defaultOpen);

  const handleRetryClaims = () => {
    setClaims((prev) => ({ ...prev, refreshing: true }));
    window.setTimeout(() => {
      setClaims({
        status: "ready",
        data: {
          records: PEAK_CLAIMS,
          total: PEAK_CLAIMS.length,
          page: 1,
          pageSize: M3_GIFT_PAGE_SIZE,
          evaluatedAt: FIXTURE_EVALUATED_AT,
        },
      });
    }, 350);
  };

  const handleRetryAttempts = (target: "narrow" | "wide") => {
    const setter = target === "narrow" ? setNarrowAttempts : setWideAttempts;
    setter((prev) => ({ ...prev, refreshing: true }));
    window.setTimeout(() => {
      setter({
        status: "ready",
        data: {
          records: ATTEMPTS_LOCKED_PEAK,
          lockedUntil: FIXTURE_LOCKED_UNTIL,
          evaluatedAt: FIXTURE_EVALUATED_AT,
        },
      });
    }, 350);
  };

  const handlePageChange = (nextPage: number) => {
    const total = claims.data?.total ?? ALL_23_CLAIMS.length;
    const pool = total === ALL_23_CLAIMS.length ? ALL_23_CLAIMS : PEAK_CLAIMS;
    const start = (nextPage - 1) * M3_GIFT_PAGE_SIZE;
    setClaims({
      status: "ready",
      data: {
        records: pool.slice(start, start + M3_GIFT_PAGE_SIZE),
        total: pool.length,
        page: nextPage,
        pageSize: M3_GIFT_PAGE_SIZE,
        evaluatedAt: FIXTURE_EVALUATED_AT,
      },
    });
  };

  const handleCopy = async (claimNo: string): Promise<boolean> => {
    if (initial.simulateCopyFail) return false;
    try {
      if (!navigator.clipboard?.writeText) return false;
      await navigator.clipboard.writeText(claimNo);
      return true;
    } catch {
      return false;
    }
  };

  const meta = STATE_META[stateName];

  return (
    <div className="m3-gc-pv-page">
      <style>{`
        .m3-gc-pv-page {
          min-height: 100vh;
          background: var(--rd-bg);
          color: var(--rd-ink);
          padding: var(--rd-space-7) var(--rd-space-8) calc(var(--rd-space-8) + var(--rd-space-2));
        }
        .m3-gc-pv-shell {
          max-width: 1520px;
          margin: 0 auto;
        }
        .m3-gc-pv-bar {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: var(--rd-space-3);
          margin-bottom: var(--rd-space-5);
          padding-bottom: var(--rd-space-4);
          border-bottom: 1px solid var(--rd-border);
        }
        .m3-gc-pv-controls {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: var(--rd-space-2);
        }
        .m3-gc-pv-hd {
          margin-bottom: var(--rd-space-5);
        }
        .m3-gc-pv-hd h1 {
          margin: 0;
          color: var(--rd-ink);
          font-size: var(--rd-text-title);
          line-height: var(--rd-lh-title);
          font-weight: var(--rd-weight-semibold);
        }
        .m3-gc-pv-hd p {
          margin: var(--rd-space-1) 0 0;
          max-width: 820px;
          color: var(--rd-ink-2);
          font-size: var(--rd-text-aux);
          line-height: var(--rd-lh-aux);
        }
        .m3-gc-pv-row {
          display: flex;
          flex-wrap: wrap;
          align-items: flex-start;
          gap: var(--rd-space-8);
        }
        .m3-gc-pv-col {
          flex: none;
          max-width: 100%;
        }
        .m3-gc-pv-cap {
          margin: 0 0 var(--rd-space-2);
          color: var(--rd-ink-3);
          font-size: var(--rd-text-axis);
          line-height: var(--rd-lh-axis);
        }
        .m3-gc-pv-sb {
          width: 320px;
          padding: var(--rd-space-5) 22px var(--rd-space-4);
          border-radius: var(--rd-r-panel);
          background: var(--rd-surface);
          border: 1px solid var(--rd-border);
          box-shadow: var(--rd-shadow-card);
        }
        .m3-gc-pv-sb-256 {
          width: 302px;
        }
        .m3-gc-pv-av {
          flex: none;
          display: grid;
          place-items: center;
          width: 44px;
          height: 44px;
          border-radius: var(--rd-r-pill);
          background: var(--rd-surface-subtle);
          color: var(--rd-ink-2);
          font-size: var(--rd-text-body);
          font-weight: var(--rd-weight-semibold);
        }
        .m3-gc-pv-mono {
          font-family: var(--rd-font-mono);
          font-size: var(--rd-text-note);
          color: var(--rd-ink-2);
        }
        .m3-gc-pv-crop {
          margin: 0 0 var(--rd-space-2);
          padding: var(--rd-space-2) var(--rd-space-3);
          border-radius: var(--rd-radius-control);
          background: var(--rd-surface-subtle);
          color: var(--rd-ink-3);
          font-size: var(--rd-text-axis);
          line-height: var(--rd-lh-axis);
          text-align: center;
        }
        .m3-gc-pv-next {
          padding-top: var(--rd-space-4);
          border-top: 1px solid var(--rd-border);
        }
        .m3-gc-pv-next h4 {
          margin: 0;
          color: var(--rd-ink-2);
          font-size: var(--rd-text-note);
          line-height: var(--rd-lh-note);
          font-weight: var(--rd-weight-medium);
        }
        .m3-gc-pv-md {
          width: 680px;
          max-width: 100%;
          border-radius: var(--rd-r-panel);
          background: var(--rd-surface);
          border: 1px solid var(--rd-border);
          box-shadow: var(--rd-shadow-card);
        }
        .m3-gc-pv-md-hd {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: var(--rd-space-4) var(--rd-space-6) var(--rd-space-3);
        }
        .m3-gc-pv-md-hd h3 {
          margin: 0;
          color: var(--rd-ink);
          font-size: var(--rd-text-section);
          line-height: var(--rd-lh-section);
          font-weight: var(--rd-weight-semibold);
        }
        .m3-gc-pv-md-x {
          display: grid;
          place-items: center;
          width: var(--rd-control-h);
          height: var(--rd-control-h);
          color: var(--rd-ink-3);
        }
        .m3-gc-pv-md-body {
          padding: var(--rd-space-1) var(--rd-space-6) var(--rd-space-2);
        }
        .m3-gc-pv-md-ft {
          display: flex;
          justify-content: flex-end;
          padding: var(--rd-space-3) var(--rd-space-6) var(--rd-space-4);
          border-top: 1px solid var(--rd-border);
        }
        .m3-gc-pv-drawer {
          width: 541px;
          max-width: 100%;
          padding: 0;
          border-radius: var(--rd-r-panel);
          background: var(--rd-surface);
          border: 1px solid var(--rd-border);
          box-shadow: var(--rd-shadow-card);
        }
        .m3-gc-pv-drawer-body {
          padding: var(--rd-space-1) var(--rd-space-5) var(--rd-space-5);
        }
      `}</style>
      <div className="m3-gc-pv-shell">
        <RdPage>
          <div className="m3-gc-pv-bar" data-hd-ignore="">
            <div className="m3-gc-pv-controls">
              <Select
                aria-label="样张状态"
                value={stateName}
                onChange={(value) => onChangeState(value as PreviewStateName)}
                options={STATE_OPTIONS}
              />
              <Select
                aria-label="样张宽度"
                value={widthMode}
                onChange={(value) => onChangeWidth(value as PreviewWidthMode)}
                options={WIDTH_OPTIONS}
              />
            </div>
            <div className="m3-gc-pv-controls">
              <Button size="sm" variant={theme === "light" ? "primary" : "secondary"} onClick={() => onChangeTheme("light")}>
                暖纸浅色
              </Button>
              <Button size="sm" variant={theme === "dark" ? "primary" : "secondary"} onClick={() => onChangeTheme("dark")}>
                曜石深色
              </Button>
            </div>
          </div>

          <header className="m3-gc-pv-hd">
            <h1>{meta.title}</h1>
            <p>{meta.desc}</p>
          </header>

          <div className="m3-gc-pv-row">
            {(widthMode === "both" || widthMode === "narrow" || widthMode === "narrow256") && (
              <SidebarShell compact={widthMode === "narrow256"}>
                <M3GiftCodes
                  claims={claims}
                  attempts={narrowAttempts}
                  open={narrowOpen}
                  onOpenChange={setNarrowOpen}
                  onRetryClaims={handleRetryClaims}
                  onRetryAttempts={() => handleRetryAttempts("narrow")}
                  onClaimsPageChange={handlePageChange}
                  onCopyClaimNo={handleCopy}
                  initialCopyFeedback={initial.initialCopyFeedback ?? null}
                  previewTooltipClaimNo={initial.previewTooltipClaimNo ?? null}
                />
              </SidebarShell>
            )}

            {(widthMode === "both" || widthMode === "wide") && (
              <ModalShell>
                <M3GiftCodes
                  claims={claims}
                  attempts={wideAttempts}
                  open={wideOpen}
                  onOpenChange={setWideOpen}
                  onRetryClaims={handleRetryClaims}
                  onRetryAttempts={() => handleRetryAttempts("wide")}
                  onClaimsPageChange={handlePageChange}
                  onCopyClaimNo={handleCopy}
                  initialCopyFeedback={initial.initialCopyFeedback ?? null}
                  previewTooltipClaimNo={initial.previewTooltipClaimNo ?? null}
                />
              </ModalShell>
            )}

            {widthMode === "drawer" && (
              <DrawerShell>
                <M3GiftCodes
                  claims={claims}
                  attempts={wideAttempts}
                  open={wideOpen}
                  onOpenChange={setWideOpen}
                  onRetryClaims={handleRetryClaims}
                  onRetryAttempts={() => handleRetryAttempts("wide")}
                  onClaimsPageChange={handlePageChange}
                  onCopyClaimNo={handleCopy}
                  initialCopyFeedback={initial.initialCopyFeedback ?? null}
                  previewTooltipClaimNo={initial.previewTooltipClaimNo ?? null}
                />
              </DrawerShell>
            )}
          </div>
        </RdPage>
      </div>
    </div>
  );
}

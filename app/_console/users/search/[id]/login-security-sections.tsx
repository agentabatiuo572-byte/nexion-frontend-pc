"use client";

import type { ReactNode } from "react";
import { BlockState, Cell, Explain, InlineRetry, ListTime, Pager, Segments, StatusTag, Table, Td, Th, Tr } from "@/app/components/rd";
import { businessZone, formatBusinessTimeCompact, formatBusinessTimeFull, parseBusinessTime } from "@/lib/admin/business-time";
import { platformSessionDeviceText } from "@/lib/admin/brand-copy";
import { fmtNum } from "@/lib/format";
import {
  userClientLabel,
  type SessionClient,
  type UserAcquisition,
  type UserAcquisitionRead,
  type UserLoginDevice,
  type UserLoginDeviceStatus,
  type UserOnlineSessionCount,
} from "@/lib/admin/user-presence-contract";
import { LOGIN_DEVICE_PAGE_SIZES, type LoginDevicesLoadState } from "./use-login-devices";

const H5_CLICK_TARGETS: ReadonlyArray<readonly ["ios" | "android" | "official", string]> = [
  ["ios", "iOS"],
  ["android", "Android"],
  ["official", "去官网"],
];

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asSessionClient(value: unknown): SessionClient | null {
  const code = cleanText(value).toUpperCase();
  return code === "IOS" || code === "ANDROID" || code === "H5" || code === "APP_UNKNOWN" ? code : null;
}

/** 业务时区日期 YYYY-MM-DD（悬停保留完整时间）。 */
function formatBusinessDate(value: unknown): string {
  const text = cleanText(value);
  if (!text) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const stamp = parseBusinessTime(text);
  if (!Number.isFinite(stamp)) return "时间待核验";
  return formatBusinessTimeCompact(text, "—").slice(0, 10);
}

/** 会话表「客户端」列与 App 安装端+机型显示名。H5、取不到机型的 App 不显示机型；老会话无 client 显示「—」。 */
export function formatSessionClient(clientValue: unknown, modelValue: unknown): string {
  const client = asSessionClient(clientValue);
  if (!client) return "—";
  const label = userClientLabel(client);
  if (client === "H5") return label;
  const model = cleanText(modelValue);
  return model ? `${label} · ${model}` : label;
}

/** 历史登录设备「设备」列：App 写「端 · 机型」，H5 写「H5 · 浏览器 · 系统」，无端老记录写设备名或「—」。 */
export function formatLoginDeviceLabel(row: Pick<UserLoginDevice, "client" | "model" | "deviceName">): string {
  const client = asSessionClient(row.client);
  const rawName = cleanText(row.deviceName);
  const deviceText = rawName ? platformSessionDeviceText(rawName) : "";
  if (client === "H5") {
    if (!deviceText) return "H5";
    return /^H5(?:\s*·|\b)/i.test(deviceText) ? deviceText : `H5 · ${deviceText}`;
  }
  if (client) return formatSessionClient(client, row.model);
  return deviceText || "—";
}

/** 在线绿点标记（用于会话表状态旁和历史登录设备当前状态）。 */
export function OnlineDotBadge() {
  return (
    <span className="ud-online-badge">
      <span className="ud-online-dot" aria-hidden />
      在线
    </span>
  );
}

/** 会话表状态格：保留原有状态标签，在线会话在状态旁加绿点和「在线」。 */
export function SessionStatusCell({ tag, online }: { tag: ReactNode; online: unknown }) {
  return (
    <span className="ud-session-status">
      {tag}
      {online === true && <OnlineDotBadge />}
    </span>
  );
}

/** 历史登录设备当前状态：在线（绿点）/ 已登录 / 已退出。 */
function LoginDeviceStatusCell({ status }: { status: UserLoginDeviceStatus }) {
  if (status === "ONLINE") return <OnlineDotBadge />;
  if (status === "LOGGED_IN") return <span className="ud-dev-st-in">已登录</span>;
  return <span className="ud-dev-st-out">已退出</span>;
}

/**
 * 「在线登录设备 N」摘要文本（用于未选中「安全」页签时的页签摘要）。
 * - 新版后端 READY：在线登录设备 N（0 就是 0）
 * - 新版后端 FAILED：在线登录设备加载失败（不显示旧数）
 * - 旧版后端未返回：保留旧数写「在线登录设备 N（样本）」，完整说明放悬停
 */
export function resolveOnlineSessionSummary(input: {
  status?: UserOnlineSessionCount["onlineSessionCountStatus"];
  count?: number | null;
  legacyCountText: string;
}): { text: string; title?: string; failed: boolean } {
  if (input.status === "FAILED") {
    return { text: "在线登录设备加载失败", failed: true };
  }
  if (input.status === "READY" && typeof input.count === "number" && Number.isFinite(input.count)) {
    return { text: `在线登录设备 ${fmtNum(input.count)}`, failed: false };
  }
  return {
    text: `在线登录设备 ${input.legacyCountText}（样本）`,
    title: `在线登录设备 ${input.legacyCountText}：最近 50 条中活跃的会话`,
    failed: false,
  };
}

/**
 * 「登录安全」页签顶部「在线登录设备」值。
 * - 新版后端 READY：全量在线会话数（0 就是 0）
 * - 新版后端 FAILED：加载失败 + 「重试」，不显示旧数
 * - 旧版后端未返回：保留旧数并注明「最近 50 条中活跃的会话」
 */
export function OnlineSessionCountValue({
  status,
  count,
  legacyCountText,
  onRetry,
  retrying,
}: {
  status?: UserOnlineSessionCount["onlineSessionCountStatus"];
  count?: number | null;
  legacyCountText: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  if (status === "FAILED") {
    return (
      <span className="ud-inline-fail" role="alert">
        <span className="ud-inline-fail-text">加载失败</span>
        {onRetry && <InlineRetry onRetry={onRetry} retrying={retrying} aria-label="重试读取在线登录设备数" />}
      </span>
    );
  }
  if (status === "READY" && typeof count === "number" && Number.isFinite(count)) {
    return (
      <span className={`ud-num ud-n18${count === 0 ? " ud-num-zero" : ""}`}>
        <span className="i">{fmtNum(count)}</span>
      </span>
    );
  }
  const legacyZero = legacyCountText === "0" || legacyCountText === "—";
  return (
    <span className="ud-legacy-count">
      <span className={`ud-num ud-n18${legacyZero ? " ud-num-zero" : ""}`}>
        <span className="i">{legacyCountText}</span>
      </span>
      <span className="ud-legacy-note">最近 50 条中活跃的会话</span>
    </span>
  );
}

/**
 * 「下载与注册」块：
 * - 后端未返回（status 和 acquisition 均为空）：整块不显示
 * - acquisitionStatus === "FAILED"（或 READY 但数据缺）：读取失败 + 「重试」
 * - 正常：注册渠道、H5 下载点击（沙盒 / 尚未开始统计 / 三行明细）、App 安装（含「新安装」、最早可确认标题、查不到两种写法）
 */
export function AcquisitionBlock({
  status,
  acquisition,
  onRetry,
  retrying,
}: {
  status?: UserAcquisitionRead["acquisitionStatus"];
  acquisition?: UserAcquisition | null;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  if (!status) return null;

  const failed = status === "FAILED" || !acquisition;
  const h5 = acquisition?.h5DownloadClicks ?? null;
  const h5Explain = h5?.since
    ? `自 ${h5.since} 起开始统计 H5 下载点击（按业务日计，同一天同一目标只算 1 次），开始统计以前的点击查不到。官网点击是匿名的，对不到具体用户，这里没有。`
    : "尚未开始统计 H5 下载点击，开始统计以前的点击查不到。官网点击是匿名的，对不到具体用户，这里没有。";

  const firstApp = acquisition?.firstAppLogin ?? null;
  const earlierUnconfirmed = Boolean(acquisition?.earlierUnconfirmedSessions);
  const appHeading = firstApp && earlierUnconfirmed ? "最早可确认的 App 登录" : "App 安装";

  return (
    <section id="hub-acquisition" className="ud-blk ud-span2">
      <div className="ud-blk-hd">
        <h3>下载与注册</h3>
        {!retrying && failed && <StatusTag tone="danger">加载失败</StatusTag>}
        {!failed && <span className="ud-blk-sub">{businessZone().label}</span>}
      </div>

      {failed ? (
        <BlockState
          state="error"
          compact
          retryKey="c1-acquisition"
          title="下载与注册加载失败"
          detail={status === "FAILED" ? "注册渠道、H5 下载点击和 App 安装这次没读到，请重试。" : "收到的数据不完整，已停止显示。"}
          onRetry={onRetry}
          retrying={retrying}
        />
      ) : (
        <div className="ud-acq-grid">
          <div className="ud-acq-tile ud-acq-reg">
            <div className="ud-acq-hd">
              <span className="ud-acq-k">注册渠道</span>
            </div>
            <div className="ud-acq-main">{userClientLabel(acquisition.registration?.client)}</div>
          </div>

          <div className="ud-acq-tile ud-acq-h5">
            <div className="ud-acq-hd">
              <span className="ud-acq-k">H5 下载点击</span>
              <Explain label="H5 下载点击统计说明" content={h5Explain} side="top" align="start" />
            </div>
            {!h5 ? (
              <p className="ud-acq-empty">—</p>
            ) : h5.notCounted === "SANDBOX" ? (
              <p className="ud-acq-empty">沙盒账号的点击不计入</p>
            ) : !h5.since ? (
              <p className="ud-acq-empty">尚未开始统计</p>
            ) : !H5_CLICK_TARGETS.some(([key]) => Boolean(h5[key])) ? (
              <p className="ud-acq-empty">自 {h5.since} 起 iOS、Android、去官网都没有点击记录</p>
            ) : (
              <div className="ud-acq-clicks">
                {H5_CLICK_TARGETS.map(([key, label]) => {
                  const target = h5[key];
                  return (
                    <div key={key} className="ud-acq-click-row">
                      <span className="ud-acq-click-target">{label}</span>
                      {target ? (
                        <span className="ud-acq-click-detail ud-tn">
                          <span><em className="ud-acq-em">首次</em> {target.firstDate}</span>
                          <span className="ud-acq-sep" aria-hidden>·</span>
                          <span><em className="ud-acq-em">最近</em> {target.lastDate}</span>
                          <span className="ud-acq-sep" aria-hidden>·</span>
                          <span className="ud-acq-days">点过 {fmtNum(target.days)} 天</span>
                        </span>
                      ) : (
                        <span className="ud-acq-click-none">自 {h5.since} 起没有点击记录</span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="ud-acq-tile ud-acq-app">
            <div className="ud-acq-hd">
              <span className="ud-acq-k">{appHeading}</span>
              {firstApp?.newInstall === true && (
                <span className="rd-tag ud-acq-badge ud-acq-tag" data-tone="neutral" data-filled="">新安装</span>
              )}
            </div>
            {firstApp ? (
              <>
                <div className="ud-acq-main">{formatSessionClient(firstApp.client, firstApp.model)}</div>
                <div className="ud-acq-sub ud-tn">
                  <span className="ud-acq-em">首次登录日期</span>
                  <span title={firstApp.at ? formatBusinessTimeFull(firstApp.at, "") || undefined : undefined}>
                    {formatBusinessDate(firstApp.at)}
                  </span>
                </div>
              </>
            ) : (
              <p className="ud-acq-empty">
                {earlierUnconfirmed ? "未查到可确认的 App 登录" : "没有在 App 登录过"}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export type LoginListView = "devices" | "sessions";

const LOGIN_LIST_VIEW_ITEMS: ReadonlyArray<{ value: LoginListView; label: string }> = [
  { value: "devices", label: "历史登录设备" },
  { value: "sessions", label: "登录记录" },
];

/**
 * 「登录设备与记录」统一块（DP-67：历史登录设备 / 登录记录二选一切换，一次只露一个列表）：
 * - 历史登录设备 hidden（接口 403 或后端没有该接口）时不渲染此块，由调用方照原样只渲染登录记录
 * - 默认显示「历史登录设备」，切到「登录记录」后显示原有的状态筛选、列表、分页、抽屉及读取失败卡（B271 留位）
 * - 两个列表各自的说明、问号、分页只在自己那一页出现
 */
export function LoginDevicesBlock({
  view,
  onViewChange,
  state,
  onPage,
  onPageSize,
  onRetry,
  retrying,
  loadingPage,
  refreshing,
  sessionSub,
  sessionNote,
  sessionFilter,
  sessionBody,
  sessionFailed,
}: {
  view: LoginListView;
  onViewChange: (view: LoginListView) => void;
  state: LoginDevicesLoadState;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  onRetry: () => void;
  retrying?: boolean;
  loadingPage?: boolean;
  refreshing?: boolean;
  sessionSub?: ReactNode;
  sessionNote?: ReactNode;
  sessionFilter?: ReactNode;
  sessionBody: ReactNode;
  sessionFailed?: boolean;
}) {
  if (state.status === "hidden") return null;

  const isDevices = view === "devices";
  const failed = state.status === "error";
  const ready = state.status === "ready";
  const page = ready ? state.page : null;
  const zoneLabel = businessZone().label;

  return (
    <section
      id="hub-login-devices"
      className="ud-blk ud-span2"
      aria-busy={isDevices && (state.status === "loading" || loadingPage || refreshing) || undefined}
    >
      <div className="ud-blk-hd">
        <h3>登录设备与记录</h3>
        {isDevices ? (
          <>
            <Explain
              label="怎样算同一台设备"
              content="同一个安装标识算一台设备（H5 按浏览器里的标识）；删除 App 重装、清除数据、换浏览器或清除浏览器数据后，会算成新的一台。没有安装标识的老记录按设备名合并。"
              side="top"
              align="start"
            />
            {failed && <StatusTag tone="danger">加载失败</StatusTag>}
            {ready && page && page.total > 0 && (
              <span className="ud-blk-sub">按最近活跃排序</span>
            )}
          </>
        ) : (
          <>
            {sessionFailed && <StatusTag tone="danger">加载失败</StatusTag>}
            {!sessionFailed && sessionSub && <span className="ud-blk-sub">{sessionSub}</span>}
          </>
        )}
      </div>

      <div className="ud-login-bar">
        <Segments<LoginListView>
          label="登录列表切换"
          value={view}
          onChange={onViewChange}
          items={LOGIN_LIST_VIEW_ITEMS}
        />
        {!isDevices && !sessionFailed && sessionFilter && (
          <div className="ud-login-filter">
            <span className="ud-blk-sub">状态</span>
            {sessionFilter}
          </div>
        )}
      </div>

      {isDevices ? (
        <>
          {(state.status === "loading" || loadingPage) && (
            <BlockState state="loading" compact title="正在加载历史登录设备…" />
          )}

          {failed && (
            <BlockState
              state="error"
              compact
              retryKey="c1-login-devices"
              title="历史登录设备加载失败"
              detail={state.detail ?? "历史登录设备这次没读到，请重试。"}
              onRetry={onRetry}
              retrying={retrying}
              keepErrorWhileRetrying
            />
          )}

          {ready && page && page.records.length === 0 && (
            <BlockState
              state="empty"
              compact
              title="暂无登录设备记录"
              detail="用户在 App 或 H5 登录后会出现在这里"
            />
          )}

          {ready && page && page.records.length > 0 && (
            <>
              {!loadingPage && (
                <Table label="历史登录设备" className="ud-dev-table">
                  <thead>
                    <tr>
                      <Th sticky="start">设备</Th>
                      <Th>首次登录（{zoneLabel}）</Th>
                      <Th>最近活跃</Th>
                      <Th align="right">登录次数</Th>
                      <Th>最近登录 IP</Th>
                      <Th fit>当前状态</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {page.records.map((row, index) => {
                      const deviceLabel = formatLoginDeviceLabel(row);
                      return (
                        <Tr key={`${row.deviceKey || "dev"}-${index}`}>
                          <Td sticky="start">
                            <Cell
                              main={<span className="ud-dev-name" aria-label={deviceLabel}>{deviceLabel}</span>}
                              sub={row.mergedByName ? "按设备名合并" : undefined}
                              title={deviceLabel}
                            />
                          </Td>
                          <Td><Cell num main={<ListTime value={row.firstLoginAt} />} /></Td>
                          <Td><Cell num main={<ListTime value={row.lastActiveAt} />} /></Td>
                          <Td align="right">
                            <Cell
                              num
                              main={fmtNum(row.loginCount)}
                              sub={row.loginCountIncludesLegacy ? "含早期记录" : undefined}
                            />
                          </Td>
                          <Td><Cell mono main={cleanText(row.lastIpMasked) || "—"} /></Td>
                          <Td fit><LoginDeviceStatusCell status={row.status} /></Td>
                        </Tr>
                      );
                    })}
                  </tbody>
                </Table>
              )}
              <Pager
                label="历史登录设备"
                total={page.total}
                page={page.pageNum}
                pageSize={page.pageSize}
                sizes={LOGIN_DEVICE_PAGE_SIZES}
                loading={loadingPage || refreshing}
                onPage={onPage}
                onPageSize={onPageSize}
              />
            </>
          )}
        </>
      ) : (
        <>
          {sessionBody}
          {!sessionFailed && sessionNote && <p className="ud-note">{sessionNote}</p>}
        </>
      )}
    </section>
  );
}

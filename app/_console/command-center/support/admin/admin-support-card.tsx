"use client";

import "./admin-support-card.css";
import type { ReactNode } from "react";
import { Headset, Link2, Route, Trophy, Users } from "lucide-react";
import { Explain } from "@/app/components/rd";
import { moneyDisplayParts } from "@/lib/admin/b0-decimal";
import { PERFORMANCE_UPDATE_NOTE } from "@/lib/admin/support-freshness";
import { amountDisplay, fmtNum } from "@/lib/format";
import { SupportBindingsChart } from "../bindings-chart";
import { SupportBlockMessage, SupportInlineNote, SupportNavLink } from "../primitives";
import type {
  AdminSupportCardProps,
  AdminSupportCoverageSection,
  AdminSupportGroupRow,
  AdminSupportGroupsSection,
  AdminSupportPerformanceSection,
  AdminSupportPersonRow,
  AdminSupportPeopleSection,
  AdminSupportSourcesSection,
} from "./types";

function fullMoneyText(raw: string): string {
  const text = amountDisplay(raw);
  return text.startsWith("-") ? `−${text.slice(1)}` : text;
}

/** 业绩额读数（列头已有 USDT，数字不重复单位，悬停和读屏给全精度 + USDT，红线 3）。 */
function AdminPerfMoney({
  raw,
  unavailableReason,
}: {
  raw: string | null | undefined;
  unavailableReason?: string;
}) {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return (
      <span className="adm-num" data-size="row" data-zero="" title={unavailableReason}>
        <span className="adm-num-i">—</span>
      </span>
    );
  }
  const parts = moneyDisplayParts(raw);
  const full = `${fullMoneyText(raw)} USDT`;
  const isZero = !parts.sign;
  const isNeg = parts.sign === "-";
  let body: ReactNode;
  if (isZero) {
    body = "0";
  } else if (parts.small) {
    body = <span className="adm-num-lt">{isNeg ? "大于 -0.01" : "小于 0.01"}</span>;
  } else {
    body = (
      <>
        {isNeg ? "−" : ""}
        {parts.whole}
        <span className="adm-num-d">.{parts.fraction}</span>
      </>
    );
  }
  return (
    <span
      className="adm-num"
      data-size="row"
      data-sign={isNeg ? "neg" : undefined}
      data-zero={isZero ? "" : undefined}
      title={full}
      aria-label={full}
    >
      <span className="adm-num-i" aria-hidden>
        {body}
      </span>
    </span>
  );
}

function AdminCount({
  value,
  unit,
  size,
  tone,
  unavailableReason,
}: {
  value: number | null | undefined;
  unit?: string;
  size: "row" | "cov-lg" | "cov-md" | "cov-sm";
  tone?: "role3";
  unavailableReason?: string;
}) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return (
      <span className="adm-num" data-size={size} data-zero="" title={unavailableReason}>
        <span className="adm-num-i">—</span>
      </span>
    );
  }
  return (
    <span
      className="adm-num"
      data-size={size}
      data-zero={value === 0 ? "" : undefined}
      data-tone={tone}
    >
      <span className="adm-num-i">{fmtNum(value)}</span>
      {unit && <span className="adm-num-u">{unit}</span>}
    </span>
  );
}

/** 客服花名格式（A1）：第 1 行「姓名 · 花名」（超长姓名先缩姓名、保花名），第 2 行弱化登录账号。 */
function AdminAgentWho({ row }: { row: AdminSupportPersonRow }) {
  const { name, alias, account } = row.agent;
  const cleanAlias = alias?.trim() || null;
  const cleanAcct = account?.trim() || null;
  const full = [name, cleanAlias, cleanAcct].filter(Boolean).join(" · ");
  return (
    <span className="adm-who" title={full} aria-label={full}>
      <span className="adm-who-1">
        <span className="adm-who-dn">{name}</span>
        {cleanAlias && <span className="adm-who-al">{"\u00A0·\u00A0"}{cleanAlias}</span>}
      </span>
      {cleanAcct && <span className="adm-who-2">{cleanAcct}</span>}
    </span>
  );
}

function AdminPersonRow({
  row,
  provisional,
}: {
  row: AdminSupportPersonRow;
  provisional?: boolean;
}) {
  const rankUnknown = Boolean(provisional) || row.rank === null;
  const initial = (row.agent.name.trim().charAt(0) || "?").toUpperCase();
  return (
    <div className="adm-ppl-row">
      {rankUnknown ? (
        <span className="adm-ppl-rk" data-na="" title="这一版榜单名次未定" aria-label="这一版榜单名次未定">
          —
        </span>
      ) : (
        <span className="adm-ppl-rk">
          <small>{row.tied ? "并列第" : "第"}</small> {row.rank}
        </span>
      )}
      <span className="adm-av" aria-hidden>
        {row.avatarUrl ? <img src={row.avatarUrl} alt="" width={24} height={24} /> : initial}
      </span>
      <AdminAgentWho row={row} />
      <span className="adm-ppl-amt">
        <AdminPerfMoney raw={row.performanceUsdt} unavailableReason={row.performanceUnavailableReason} />
        {row.pendingAudit && (
          <small className="adm-ppl-pending" title="待核：成绩还在汇总">
            待核
          </small>
        )}
      </span>
      <span className="adm-ppl-fc">
        <AdminCount
          value={row.firstDepositCount}
          unit="人"
          size="row"
          tone="role3"
          unavailableReason={row.firstDepositUnavailableReason}
        />
      </span>
    </div>
  );
}

function AdminGroupsSubBlock({ groups }: { groups: AdminSupportGroupsSection }) {
  const asOfText =
    groups.status === "loading"
      ? "客户统计 · 正在加载…"
      : groups.status === "error"
        ? "客户统计 · 截至 —"
        : `客户统计 · ${groups.asOf ?? "截至 —"}`;

  if (groups.status === "loading") {
    return (
      <div className="adm-perf-blk" aria-busy="true">
        <div className="adm-perf-sub">
          <b>各组</b>
          <span>{asOfText}</span>
        </div>
        {[30, 30, 30, 30, 30].map((h, i) => (
          <div key={i} className="sh-skl" style={{ height: h }} />
        ))}
      </div>
    );
  }

  if (groups.status === "error") {
    return (
      <div className="adm-perf-blk">
        <div className="adm-perf-sub">
          <b>各组</b>
          <span>{asOfText}</span>
        </div>
        <SupportBlockMessage
          kind="error"
          icon={Trophy}
          title={groups.errorTitle ?? "各组加载失败"}
          detail={groups.errorDetail ?? "客户统计加载失败；待分组客服照常"}
          onRetry={groups.onRetry}
          retrying={groups.retrying}
          minHeight={112}
        />
      </div>
    );
  }

  if (groups.status === "unavailable") {
    return (
      <div className="adm-perf-blk">
        <div className="adm-perf-sub">
          <b>各组</b>
          <span>客户统计</span>
          <span className="adm-perf-sub-end">
            <span className="sh-soon">暂未开放</span>
          </span>
        </div>
        <SupportBlockMessage
          kind="unavailable"
          icon={Trophy}
          tone="gold"
          title={groups.unavailableTitle ?? "暂未开放"}
          detail={groups.unavailableDetail ?? "各组月度业绩统计，开放后显示"}
          minHeight={112}
        />
      </div>
    );
  }

  if (groups.status === "empty" || groups.rows.length === 0) {
    return (
      <div className="adm-perf-blk">
        <div className="adm-perf-sub">
          <b>各组</b>
          <span>{asOfText}</span>
        </div>
        <span className="adm-empty-line">{groups.emptyText ?? "本月暂无各组业绩数据"}</span>
      </div>
    );
  }

  const numericVals = groups.rows.map((r) => (r.performanceUsdt !== null ? Number(r.performanceUsdt) : 0));
  const maxPos = Math.max(0, ...numericVals);
  const minNeg = Math.min(0, ...numericVals);
  const span = maxPos - minNeg || 1;
  const axisPct = (-minNeg / span) * 100;

  return (
    <div className="adm-perf-blk">
      <div className="adm-perf-sub">
        <b>各组</b>
        <span>{asOfText}</span>
        {groups.statusNote && <span className="adm-status-note">{groups.statusNote}</span>}
      </div>
      <div className="adm-list" data-grp="">
        <div className="adm-grp-row" data-cols-head="">
          <span />
          <span>组</span>
          <span className="adm-grp-col-w">
            <span className="adm-grp-col-lb">业绩额<wbr />（客户入金{"\u00a0"}−{"\u00a0"}客户提现）</span>
            <span>USDT</span>
          </span>
          <span className="adm-col-r">首充</span>
        </div>
        {groups.rows.map((row: AdminSupportGroupRow, index: number) => {
          const hasNum = row.performanceUsdt !== null && Number.isFinite(Number(row.performanceUsdt));
          const val = hasNum ? Number(row.performanceUsdt) : 0;
          const widthPct = (Math.abs(val) / span) * 100;
          const barStyle =
            val >= 0
              ? { left: `${axisPct.toFixed(2)}%`, width: `${widthPct.toFixed(2)}%` }
              : { right: `${(100 - axisPct).toFixed(2)}%`, width: `${widthPct.toFixed(2)}%` };
          return (
            <div key={row.groupId} className="adm-grp-row">
              <span className="adm-grp-rk" data-first={index === 0 ? "" : undefined}>
                {index + 1}
              </span>
              <span className="adm-grp-nm" title={row.name}>
                {row.name}
              </span>
              <span
                className="adm-grp-bar"
                role="img"
                aria-label={
                  hasNum
                    ? `${row.name} 业绩额 ${fullMoneyText(row.performanceUsdt!)} USDT`
                    : `${row.name} 业绩额暂无数据`
                }
              >
                {minNeg < 0 && <i className="adm-grp-ax" style={{ left: `${axisPct.toFixed(2)}%` }} aria-hidden />}
                {hasNum && val !== 0 && (
                  <i
                    className="adm-grp-fill"
                    data-tone={val < 0 ? "neg" : "pos"}
                    data-soft-flat=""
                    data-seg-value={Math.abs(val)}
                    style={barStyle}
                    aria-hidden
                  />
                )}
              </span>
              <span className="adm-grp-amt">
                <AdminPerfMoney raw={row.performanceUsdt} unavailableReason={row.performanceUnavailableReason} />
              </span>
              <span className="adm-grp-fc">
                <AdminCount
                  value={row.firstDepositCount}
                  unit="人"
                  size="row"
                  tone="role3"
                  unavailableReason={row.firstDepositUnavailableReason}
                />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AdminPeopleSubBlock({
  people,
  label,
  hasGroups,
  note,
  maxRows,
}: {
  people: AdminSupportPeopleSection;
  label: string;
  hasGroups: boolean;
  note?: string;
  maxRows: number;
}) {
  const showCap = people.status === "ready" && people.rows.length >= maxRows;
  const asOfText =
    people.status === "loading"
      ? "业绩榜 · 全员 · 正在加载…"
      : people.status === "error"
        ? "业绩榜 · 全员 · 截至 —"
        : showCap
          ? `业绩榜 · 全员 · 前 ${maxRows} 位 · ${people.asOf ?? "截至 —"}`
          : `业绩榜 · 全员 · ${people.asOf ?? "截至 —"}`;

  const subHeader = (
    <div className="adm-perf-sub">
      <b>{label}</b>
      <span>{asOfText}</span>
      {people.statusNote && <span className="adm-status-note">{people.statusNote}</span>}
      <span className="adm-perf-sub-end">
        <SupportNavLink link={people.leaderboardLink} />
      </span>
    </div>
  );

  if (people.status === "loading") {
    return (
      <div className="adm-perf-blk" aria-busy="true">
        {subHeader}
        {note && <span className="adm-perf-note">{note}</span>}
        {[38, 38, 38].map((h, i) => (
          <div key={i} className="sh-skl" style={{ height: h }} />
        ))}
      </div>
    );
  }

  if (people.status === "error") {
    return (
      <div className="adm-perf-blk">
        {subHeader}
        {note && <span className="adm-perf-note">{note}</span>}
        <SupportBlockMessage
          kind="error"
          icon={Users}
          title={people.errorTitle ?? `${label}加载失败`}
          detail={people.errorDetail ?? "业绩榜加载失败，其余内容照常"}
          onRetry={people.onRetry}
          retrying={people.retrying}
          minHeight={112}
        />
      </div>
    );
  }

  if (people.status === "unavailable") {
    return (
      <div className="adm-perf-blk">
        {subHeader}
        <SupportBlockMessage
          kind="unavailable"
          icon={Users}
          tone="violet"
          title={people.unavailableTitle ?? "暂未开放"}
          detail={people.unavailableDetail ?? "个人业绩排行开放后显示"}
          minHeight={112}
        />
      </div>
    );
  }

  const visibleRows = people.rows.slice(0, maxRows);
  if (people.status === "empty" || visibleRows.length === 0) {
    return (
      <div className="adm-perf-blk">
        {subHeader}
        {note && <span className="adm-perf-note">{note}</span>}
        <span className="adm-empty-line">
          {people.emptyText ?? (hasGroups ? `本月榜单里暂无${label}` : "本月榜单里暂无参榜客服")}
        </span>
      </div>
    );
  }

  return (
    <div className="adm-perf-blk">
      {subHeader}
      {note && <span className="adm-perf-note">{note}</span>}
      <div className="adm-list">
        <div className="adm-ppl-row" data-cols-head="">
          <span>名次</span>
          <span className="adm-ppl-col-w">客服</span>
          <span className="adm-col-r">业绩额（USDT）</span>
          <span className="adm-col-r">首充人数</span>
        </div>
        {visibleRows.map((row) => (
          <AdminPersonRow key={row.staffId} row={row} provisional={people.provisional} />
        ))}
      </div>
    </div>
  );
}

function AdminPerformancePartition({ performance }: { performance: AdminSupportPerformanceSection }) {
  const isWholeLoading =
    performance.status === "loading" ||
    (performance.hasGroups
      ? performance.groups?.status === "loading" && performance.people.status === "loading"
      : performance.people.status === "loading");

  if (isWholeLoading) {
    return (
      <div className="adm-svc-part" aria-busy="true">
        <div className="adm-zlab">
          <span className="adm-zi" data-tone="gold" aria-hidden>
            <Trophy size={12} strokeWidth={1.9} />
          </span>
          <b className="adm-zlab-title">本月业绩</b>
          <span>{performance.monthLabel} · 正在加载…</span>
        </div>
        <div className="adm-perf" data-loading="">
          {[22, 30, 30, 30, 30, 30, 22, 38, 38, 38].map((h, i) => (
            <div key={i} className="sh-skl" style={{ height: h }} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="adm-svc-part">
      <div className="adm-zlab">
        <span className="adm-zi" data-tone="gold" aria-hidden>
          <Trophy size={12} strokeWidth={1.9} />
        </span>
        <b className="adm-zlab-title">本月业绩</b>
        <span>{performance.monthLabel}</span>
      </div>
      <div className="adm-perf">
        {performance.hasGroups ? (
          <>
            {performance.groups && <AdminGroupsSubBlock groups={performance.groups} />}
            <AdminPeopleSubBlock people={performance.people} label="待分组客服" hasGroups maxRows={5} />
          </>
        ) : (
          <AdminPeopleSubBlock
            people={performance.people}
            label="客服个人排行"
            hasGroups={false}
            note="全平台还没有客服组，所有客服都按个人排"
            maxRows={9}
          />
        )}
      </div>
    </div>
  );
}

function AdminCoveragePartition({ coverage }: { coverage: AdminSupportCoverageSection }) {
  const head = (
    <div className="adm-zlab">
      <span className="adm-zi" data-tone="blue" aria-hidden>
        <Route size={12} strokeWidth={1.9} />
      </span>
      <b className="adm-zlab-title">覆盖</b>
      <span>
        {coverage.status === "loading"
          ? "当前 · 正在加载…"
          : coverage.status === "unavailable"
            ? "当前"
            : coverage.asOf ?? "当前"}
      </span>
      {coverage.statusNote && <span className="adm-status-note">{coverage.statusNote}</span>}
      {coverage.status === "unavailable" && (
        <span className="adm-zlab-end">
          <span className="sh-soon">暂未开放</span>
        </span>
      )}
    </div>
  );

  if (coverage.status === "loading") {
    return (
      <div className="adm-svc-part" aria-busy="true">
        {head}
        <div className="adm-cov">
          <span />
          <span className="adm-cov-ax" data-axis="col">有组</span>
          <span className="adm-cov-ax" data-axis="col">没有组</span>
          <span className="adm-cov-ax" data-axis="row">有专属客服</span>
          <div className="sh-skl adm-cov-skl" />
          <div className="sh-skl adm-cov-skl" />
          <span className="adm-cov-ax" data-axis="row">没有专属客服</span>
          <div className="sh-skl adm-cov-skl" />
          <div className="sh-skl adm-cov-skl" />
        </div>
        <div className="sh-skl" style={{ height: 38 }} />
      </div>
    );
  }

  if (coverage.status === "unavailable") {
    return (
      <div className="adm-svc-part">
        {head}
        <SupportBlockMessage
          kind="unavailable"
          icon={Route}
          tone="violet"
          title={coverage.unavailableTitle ?? "暂未开放"}
          detail={coverage.unavailableDetail ?? "全平台客户归属与分组统计，开放后显示"}
        />
      </div>
    );
  }

  if (coverage.status === "error") {
    return (
      <div className="adm-svc-part">
        {head}
        <SupportBlockMessage
          kind="error"
          icon={Route}
          title={coverage.errorTitle ?? "覆盖加载失败"}
          detail={coverage.errorDetail ?? "其余分区照常显示；重试只重新加载覆盖"}
          onRetry={coverage.onRetry}
          retrying={coverage.retrying}
        />
      </div>
    );
  }

  if (coverage.status === "empty" || !coverage.counts) {
    return (
      <div className="adm-svc-part">
        {head}
        <SupportBlockMessage
          kind="empty"
          icon={Route}
          tone="progress"
          title={coverage.emptyTitle ?? "暂无覆盖数据"}
        />
      </div>
    );
  }

  const c = coverage.counts;
  return (
    <div className="adm-svc-part">
      {head}
      <div className="adm-cov" role="group" aria-label="客户覆盖五类，互斥">
        <span />
        <span className="adm-cov-ax" data-axis="col">有组</span>
        <span className="adm-cov-ax" data-axis="col">没有组</span>

        <span className="adm-cov-ax" data-axis="row">有专属客服</span>
        <div className="adm-cov-cell" data-k="ok">
          <span className="adm-cov-k"><i aria-hidden />已绑定有组</span>
          <AdminCount value={c.boundWithGroup} unit="位" size="cov-lg" />
        </div>
        <div className="adm-cov-cell" data-k="nogroup">
          <span className="adm-cov-k"><i aria-hidden />已绑定待分组</span>
          <AdminCount value={c.boundWithoutGroup} unit="位" size="cov-md" />
        </div>

        <span className="adm-cov-ax" data-axis="row">没有专属客服</span>
        <div className="adm-cov-cell" data-k="pool">
          <span className="adm-cov-k"><i aria-hidden />组待分配</span>
          <AdminCount value={c.groupPool} unit="位" size="cov-md" />
        </div>
        <div className="adm-cov-cell" data-k="unrouted">
          <span className="adm-cov-k"><i aria-hidden />全局未路由</span>
          <AdminCount value={c.globalUnrouted} unit="位" size="cov-md" />
        </div>
      </div>

      <div className="adm-cov-abn">
        <span className="adm-cov-k"><i aria-hidden />异常</span>
        <span className="adm-cov-ft">不在上面四类里</span>
        <AdminCount value={c.abnormal} unit="位" size="cov-sm" />
      </div>
      <span className="adm-cov-ft">五类互斥：一位客户只算在一类里</span>
    </div>
  );
}

function AdminSourcesTop({ sources }: { sources: AdminSupportSourcesSection }) {
  const head = (
    <div className="adm-zlab">
      <span className="adm-zi" data-tone="teal" aria-hidden>
        <Link2 size={12} strokeWidth={1.9} />
      </span>
      <b className="adm-zlab-title">来源</b>
      <span>
        {sources.status === "loading"
          ? "当前 · 正在加载…"
          : sources.status === "unavailable"
            ? "当前"
            : sources.asOf ?? "当前"}
      </span>
      {sources.status === "unavailable" && (
        <span className="adm-zlab-end">
          <span className="sh-soon">暂未开放</span>
        </span>
      )}
    </div>
  );

  if (sources.status === "loading") {
    return (
      <div className="adm-src" aria-busy="true">
        {head}
        <div className="sh-skl" style={{ height: 10 }} />
        <div className="sh-skl" style={{ height: 18 }} />
      </div>
    );
  }

  if (sources.status === "unavailable") {
    return (
      <div className="adm-src">
        {head}
        <div className="adm-src-legend">
          <span>{sources.unavailableDetail ?? "全平台当前绑定来源统计，开放后显示"}</span>
        </div>
      </div>
    );
  }

  if (sources.status === "error") {
    return (
      <div className="adm-src">
        {head}
        <SupportInlineNote
          tone="danger"
          message={sources.errorDetail ?? sources.errorTitle ?? "绑定来源加载失败"}
          onRetry={sources.onRetry}
          retrying={sources.retrying}
        />
      </div>
    );
  }

  const nonZero = sources.items.filter((item) => item.count > 0);
  const total = nonZero.reduce((sum, item) => sum + item.count, 0);

  if (sources.status === "empty" || total === 0) {
    return (
      <div className="adm-src">
        {head}
        <div className="adm-src-legend">
          <span>{sources.emptyText ?? "当前没有绑定来源数据"}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="adm-src">
      {head}
      <div className="adm-src-bar" role="img" aria-label="当前绑定按来源">
        {nonZero.map((item) => (
          <i
            key={item.key}
            data-src={item.key}
            data-seg-value={item.count}
            title={`${item.label} ${fmtNum(item.count)} 位`}
            style={{ flex: `${item.count} 1 0` }}
          />
        ))}
      </div>
      <div className="adm-src-legend">
        {nonZero.map((item) => (
          <span key={item.key}>
            <i className="adm-sw" data-src={item.key} aria-hidden />
            {item.label} <b>{fmtNum(item.count)}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * 超管今日概览 · 常开卡片「客服」（PRD §5）。
 * 三个分区（本月业绩 | 覆盖 | 来源和新增绑定）各写自己的截至时间与独立状态；
 * 卡里组行、个人行、覆盖格、来源项和柱图均只显示不可点，只有「查看全部 ›」与错误重试可点。
 */
export function AdminSupportCard({
  scopeLabel = "全平台",
  bindingsPublishedAt,
  statisticsStart,
  performance,
  coverage,
  sources,
  bindings,
  className,
}: AdminSupportCardProps) {
  const hasRightPart = Boolean(sources || bindings);
  const colCount = (performance ? 1 : 0) + (coverage ? 1 : 0) + (hasRightPart ? 1 : 0);
  if (colCount === 0) return null;

  const bindsExplainParts = [
    "客户第一次绑到客服那天算一次；其他 = 分配、历史迁移",
    ...(bindingsPublishedAt ? [`依据业绩榜 ${bindingsPublishedAt} 发布`] : []),
    ...(statisticsStart ? [`正式统计从 ${statisticsStart} 起`] : []),
    "柱里含已转出的客户，进名单会对不上，所以只看不点",
  ];

  const explainContent = (
    <>
      <p>
        <b>本月业绩</b>：
        {PERFORMANCE_UPDATE_NOTE}
        {performance?.hasGroups === false
          ? "来自业绩榜（业绩额 · 全员 · 本月），按个人展示前 9 位。"
          : "各组按客户统计口径算；待分组客服的个人排行来自业绩榜（业绩额 · 全员 · 本月），两种口径的数可能不同。"}
      </p>
      <p>
        <b>新增绑定</b>：{bindsExplainParts.join("；")}。
      </p>
    </>
  );

  return (
    <article className={className ? `adm-svc ${className}` : "adm-svc"} aria-label="客服">
      <div className="adm-svc-hd">
        <span className="adm-svc-title">
          <span className="adm-svc-ic" aria-hidden>
            <Headset size={14} strokeWidth={1.9} />
          </span>
          <h2>客服</h2>
          <span className="adm-svc-sub">{scopeLabel}</span>
          <Explain label="客服卡怎么算" content={explainContent} />
        </span>
      </div>

      <div className="adm-svc-grid" data-cols={colCount}>
        {performance && <AdminPerformancePartition performance={performance} />}
        {coverage && <AdminCoveragePartition coverage={coverage} />}
        {hasRightPart && (
          <div className="adm-svc-part">
            {sources && <AdminSourcesTop sources={sources} />}
            {bindings && (
              <SupportBindingsChart
                {...bindings}
                title={bindings.title ?? "新增绑定"}
                subtitle={bindings.subtitle ?? (bindings.status === "loading" ? "期间 · 正在加载…" : "期间")}
                hideExplain={bindings.hideExplain ?? true}
                compactLegend={bindings.compactLegend ?? true}
                className={bindings.className ? `adm-svc-binds ${bindings.className}` : "adm-svc-binds"}
              />
            )}
          </div>
        )}
      </div>
    </article>
  );
}

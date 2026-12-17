"use client";

import { useState } from "react";
import {
  ArrowDown,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Layers,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import {
  TeamAmountText, TeamDash, TeamWindowSwitch, teamWindowLabel,
  type TeamGrowthSummaryResult,
} from "@/app/components/invitation/team-cells";
import type { AnalysisBreakdown, AnalysisGroup, AnalysisLayer, TeamAnalysis } from "@/lib/admin/team-analysis-client";
import { teamGroupView, teamGrowthSummaryView, teamNewMembersView } from "@/lib/admin/team-display";
import { DEFAULT_TEAM_WINDOW, type TeamWindow } from "@/lib/admin/team-statistics";
import { fmtNum } from "@/lib/format";

type ReadyAnalysis = Extract<TeamAnalysis, { rootStatus: "READY" }>;

function formatLayerList(layers: number[]): string {
  if (layers.length === 0) return "部分层";
  if (layers.length <= 3) return `第 ${layers.join("、")} 层`;
  return `第 ${layers.slice(0, 3).join("、")} 等 ${layers.length} 层`;
}

function formatSubHint(layers: number[], fallback: string): string {
  if (layers.length === 0) return fallback;
  if (layers.length <= 2) return `含第 ${layers.join("、")} 层`;
  return `含第 ${layers[0]} 等 ${layers.length} 层`;
}

function hasPositiveAmount(raw: string | undefined): boolean {
  return typeof raw === "string" && /[1-9]/.test(raw);
}

function barWidth(value: number, max: number): string | undefined {
  if (value <= 0 || max <= 0) return undefined;
  const pct = Math.min(100, (value / max) * 100);
  return `max(4px, ${pct.toFixed(2)}%)`;
}

export function TeamAnalysisOverviewSkeleton() {
  return (
    <div className="ta-ov" aria-busy="true">
      <section className="rd-panel ta-sump" aria-label="团队汇总加载中">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="ta-st4">
            <span className="ta-sk is-w40" />
            <span className="ta-sk is-h28 is-w60" style={{ marginTop: 8 }} />
          </div>
        ))}
      </section>
      <section className="rd-panel ta-layp" aria-label="逐层分布加载中">
        <div className="ta-skl">
          <span className="ta-sk is-h20 is-w25" />
          <span className="ta-sk is-w60" />
          {Array.from({ length: 9 }, (_, idx) => (
            <div key={idx} className="ta-skrow">
              <span className="ta-sk" style={{ width: "12%" }} />
              <span className="ta-sk" style={{ width: "36%" }} />
              <span className="ta-sk" style={{ width: "8%" }} />
              <span className="ta-sk" style={{ width: "30%" }} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function UnknownCell({
  reason,
  shortLabel,
}: {
  reason: string;
  shortLabel: string;
}) {
  return (
    <span className="ta-unk">
      <TeamDash reason={reason} />
      <small>{shortLabel}</small>
    </span>
  );
}

function LayerGrowthCell({
  newMembers,
  teamWindow,
  growthState,
  layer,
  clickable,
  onPickLayerRecent,
}: {
  newMembers?: AnalysisBreakdown["newMembers"];
  teamWindow: TeamWindow;
  growthState?: TeamGrowthSummaryResult["state"];
  layer?: number;
  clickable: boolean;
  onPickLayerRecent?: (layer: number, count: number) => void;
}) {
  if (growthState === "unsupported" || (!newMembers && growthState !== "failed")) {
    return <span className="ta-k">暂未开放</span>;
  }
  if (growthState === "failed" || !newMembers) {
    return <TeamDash text="—" tone="warn" reason="近期新增统计这次没读出来，请重试。" />;
  }
  const metric = teamNewMembersView(newMembers[teamWindow]);
  if (metric.value === null) return <TeamDash reason={metric.reason} />;
  if (metric.value === 0) return <span className="ta-zero">0</span>;
  const formatted = fmtNum(metric.value);
  const winLabel = teamWindowLabel(teamWindow);
  if (clickable && layer !== undefined && onPickLayerRecent) {
    return (
      <button
        type="button"
        className="ta-num-btn"
        title={`看第 ${layer} 层${winLabel}新增成员（${formatted} 人）`}
        aria-label={`查看第 ${layer} 层${winLabel}新增成员，共 ${formatted} 人`}
        onClick={() => onPickLayerRecent(layer, metric.value!)}
      >
        +{formatted}
      </button>
    );
  }
  return <span className="ta-v">+{formatted}</span>;
}

function LayerRow({
  row,
  rowClassName,
  picked,
  maxCount,
  maxAmount,
  showGrowth,
  teamWindow,
  growthState,
  onPickLayer,
  onPickLayerRecent,
}: {
  row: AnalysisLayer;
  rowClassName: string;
  picked: boolean;
  maxCount: number;
  maxAmount: number;
  showGrowth: boolean;
  teamWindow: TeamWindow;
  growthState?: TeamGrowthSummaryResult["state"];
  onPickLayer?: (layer: number) => void;
  onPickLayerRecent?: (layer: number, count: number) => void;
}) {
  const peopleW = barWidth(row.count, maxCount);
  const paidW = row.paidCount !== undefined ? barWidth(row.paidCount, maxCount) : undefined;
  const amtPositive = hasPositiveAmount(row.amountUsdt);
  const amtVal = row.amountUsdt !== undefined ? Number(row.amountUsdt) : 0;
  const amtW = amtPositive ? barWidth(amtVal > 0 ? amtVal : 1e-12, maxAmount > 0 ? maxAmount : 1) : undefined;
  const view = teamGroupView(row);

  const cls = picked ? `${rowClassName} is-picked` : rowClassName;

  return (
    <tr className={cls} aria-current={picked ? "true" : undefined}>
      <th scope="row">
        <div className="ta-lyl">
          <b>第 {fmtNum(row.layer)} 层</b>
          {row.layer === 1 && <span className="ta-k">直接邀请</span>}
          {picked && (
            <span className="ta-seltag">
              <ArrowDown size={11} strokeWidth={2.4} aria-hidden />
              成员表
            </span>
          )}
        </div>
      </th>
      <td>
        <div className="ta-pc">
          <span className="ta-num0">
            {row.count > 0 ? (
              <button
                type="button"
                className="ta-num-btn"
                title={`看第 ${row.layer} 层成员（${fmtNum(row.count)} 人）`}
                aria-label={`查看第 ${row.layer} 层成员，共 ${fmtNum(row.count)} 人`}
                onClick={() => onPickLayer?.(row.layer)}
              >
                {fmtNum(row.count)}
              </button>
            ) : (
              <span className="ta-zero">0</span>
            )}
          </span>
          <span className="ta-pbar" aria-hidden>
            {peopleW && <i className="ta-bar-a" style={{ width: peopleW }} />}
            {paidW && <i className="ta-bar-p" style={{ width: paidW }} />}
          </span>
        </div>
      </td>
      <td className="is-r">
        {row.paidCount !== undefined ? (
          row.paidCount > 0 ? (
            <span className="ta-pdot">
              <i aria-hidden />
              <span className="ta-v">{fmtNum(row.paidCount)}</span>
            </span>
          ) : (
            <span className="ta-zero">0</span>
          )
        ) : (
          <UnknownCell
            reason={view.paidCount.reason ?? "这一层有成员订单没读全，付费情况未知；付费人数和订单额都暂不显示，人数照常。"}
            shortLabel="付费情况未知"
          />
        )}
      </td>
      {showGrowth && (
        <td className="is-r ta-col-gr">
          <LayerGrowthCell
            newMembers={row.newMembers}
            teamWindow={teamWindow}
            growthState={growthState}
            layer={row.layer}
            clickable
            onPickLayerRecent={onPickLayerRecent}
          />
        </td>
      )}
      <td>
        <div className="ta-ac">
          <span className="ta-abar" aria-hidden>
            {row.amountUsdt === undefined ? (
              <span className="ta-hatch" />
            ) : amtW ? (
              <i data-soft-flat="" style={{ width: amtW }} />
            ) : null}
          </span>
          <span className="ta-amt ta-num">
            {row.amountUsdt !== undefined ? (
              <TeamAmountText raw={row.amountUsdt} />
            ) : (
              <UnknownCell
                reason={
                  view.amountUsdt.reason
                  ?? (row.reason === "REFUND_AMOUNT_UNKNOWN"
                    ? "这一层有成员订单退款金额待确认，订单额暂不显示；人数和付费人数照常。"
                    : "这一层有成员订单没读全，付费情况未知；付费人数和订单额都暂不显示，人数照常。")
                }
                shortLabel={row.reason === "REFUND_AMOUNT_UNKNOWN" ? "金额待确认" : "付费情况未知"}
              />
            )}
          </span>
        </div>
      </td>
    </tr>
  );
}

function SubtotalCells({
  group,
  affectedPaidLayers,
  affectedAmtLayers,
  spark,
  showGrowth,
  teamWindow,
  growthState,
}: {
  group: AnalysisGroup & { newMembers?: AnalysisBreakdown["newMembers"] };
  affectedPaidLayers: number[];
  affectedAmtLayers: number[];
  spark?: React.ReactNode;
  showGrowth: boolean;
  teamWindow: TeamWindow;
  growthState?: TeamGrowthSummaryResult["state"];
}) {
  const view = teamGroupView(group);
  const paidHint = formatSubHint(affectedPaidLayers, "付费情况未知");
  const amtHint = formatSubHint(
    affectedAmtLayers,
    group.reason === "REFUND_AMOUNT_UNKNOWN" ? "金额待确认" : "付费情况未知",
  );
  const paidReason = affectedPaidLayers.length > 0
    ? `包含${formatLayerList(affectedPaidLayers)}，对应层级有成员付费情况未知，付费人数暂不显示。`
    : (view.paidCount.reason ?? "包含付费情况未知的层级，付费人数暂不显示。");
  const amtReason = affectedAmtLayers.length > 0
    ? `包含${formatLayerList(affectedAmtLayers)}，${group.reason === "REFUND_AMOUNT_UNKNOWN" ? "对应层级有成员订单退款金额待确认" : "对应层级有成员付费情况未知"}，订单额暂不显示。`
    : (view.amountUsdt.reason ?? "包含订单金额暂无法确认的层级，订单额暂不显示。");

  return (
    <>
      <td>
        <div className="ta-pc">
          <span className={`ta-num0 ${group.count === 0 ? "ta-zero" : "ta-v"}`}>{fmtNum(group.count)}</span>
          {spark ?? <span className="ta-pbar" aria-hidden />}
        </div>
      </td>
      <td className="is-r">
        {group.paidCount !== undefined ? (
          <span className={group.paidCount === 0 ? "ta-zero" : "ta-v"}>{fmtNum(group.paidCount)}</span>
        ) : (
          <UnknownCell reason={paidReason} shortLabel={paidHint} />
        )}
      </td>
      {showGrowth && (
        <td className="is-r ta-col-gr">
          <LayerGrowthCell
            newMembers={group.newMembers}
            teamWindow={teamWindow}
            growthState={growthState}
            clickable={false}
          />
        </td>
      )}
      <td>
        <div className="ta-ac">
          <span className="ta-abar" aria-hidden />
          <span className="ta-amt ta-num">
            {group.amountUsdt !== undefined ? (
              <TeamAmountText raw={group.amountUsdt} lead />
            ) : (
              <UnknownCell reason={amtReason} shortLabel={amtHint} />
            )}
          </span>
        </div>
      </td>
    </>
  );
}

export function TeamAnalysisOverview({
  data,
  selectedLayer,
  showGrowth = false,
  teamWindow = DEFAULT_TEAM_WINDOW,
  growth,
  onTeamWindowChange,
  onShowAll,
  onShowRecentMembers,
  onPickLayer,
  onPickLayerRecent,
  onDeepExpandedChange,
}: {
  data: ReadyAnalysis;
  selectedLayer?: number | null;
  showGrowth?: boolean;
  teamWindow?: TeamWindow;
  growth?: TeamGrowthSummaryResult | null;
  onTeamWindowChange?: (next: TeamWindow) => void;
  onShowAll?: () => void;
  onShowRecentMembers?: (target: "total" | "direct", count: number) => void;
  onPickLayer?: (layer: number) => void;
  onPickLayerRecent?: (layer: number, count: number) => void;
  onDeepExpandedChange?: (expanded: boolean) => void;
}) {
  const [deepExpanded, setDeepExpanded] = useState(false);

  const { summary, layers } = data;
  const { total, firstSeven, beyondSeven, maxDepth } = summary;
  const resolvedGrowth = showGrowth
    ? (growth ?? teamGrowthSummaryView(summary.growth, teamWindow))
    : null;
  const winLabel = teamWindowLabel(teamWindow);
  const isDeepTree = maxDepth !== null && maxDepth > 7;
  const hasCollapsibleDeep = maxDepth !== null && maxDepth > 8;
  const isCompact = !isDeepTree;
  const isOpen = isDeepTree && hasCollapsibleDeep && deepExpanded;

  const firstSevenLayers = layers.slice(0, 7);
  const deepLayers = layers.slice(7);

  const maxCount = layers.reduce((max, row) => Math.max(max, row.count), 0);
  const maxAmount = layers.reduce((max, row) => {
    if (row.amountUsdt === undefined) return max;
    const val = Number(row.amountUsdt);
    return Number.isFinite(val) ? Math.max(max, val) : max;
  }, 0);

  const paidUnknownAll = layers.filter((row) => row.reason === "MEMBER_PAYMENT_UNKNOWN").map((row) => row.layer);
  const amtUnknownAll = layers.filter((row) => row.reason === "MEMBER_PAYMENT_UNKNOWN" || row.reason === "REFUND_AMOUNT_UNKNOWN").map((row) => row.layer);
  const refundOnlyAll = layers.filter((row) => row.reason === "REFUND_AMOUNT_UNKNOWN").map((row) => row.layer);

  const firstSevenPaidUnknown = firstSevenLayers.filter((row) => row.reason === "MEMBER_PAYMENT_UNKNOWN").map((row) => row.layer);
  const firstSevenAmtUnknown = firstSevenLayers.filter((row) => row.reason === "MEMBER_PAYMENT_UNKNOWN" || row.reason === "REFUND_AMOUNT_UNKNOWN").map((row) => row.layer);
  const deepPaidUnknown = deepLayers.filter((row) => row.reason === "MEMBER_PAYMENT_UNKNOWN").map((row) => row.layer);
  const deepAmtUnknown = deepLayers.filter((row) => row.reason === "MEMBER_PAYMENT_UNKNOWN" || row.reason === "REFUND_AMOUNT_UNKNOWN").map((row) => row.layer);

  const totalView = teamGroupView(total);
  const totalPaidWhy = paidUnknownAll.length > 0
    ? `${formatLayerList(paidUnknownAll)}有成员付费情况未知`
    : "有成员付费情况未知";
  const totalAmtWhy = total.reason === "REFUND_AMOUNT_UNKNOWN"
    ? `${formatLayerList(refundOnlyAll.length > 0 ? refundOnlyAll : amtUnknownAll)}有成员订单退款金额待确认`
    : totalPaidWhy;

  const toggleDeep = () => {
    const next = !deepExpanded;
    setDeepExpanded(next);
    onDeepExpandedChange?.(next);
  };

  const maxDeepCount = deepLayers.reduce((max, row) => Math.max(max, row.count), 0);
  const deepSpark = hasCollapsibleDeep && !deepExpanded ? (
    <span className="ta-spark" aria-hidden="true">
      {deepLayers.map((row) => {
        const h = row.count > 0 && maxDeepCount > 0 ? Math.max(4, Math.round((row.count / maxDeepCount) * 20)) : 0;
        return <i key={row.layer} style={{ height: `${h}px` }} />;
      })}
    </span>
  ) : undefined;

  const deepTickCount = maxDepth !== null && maxDepth > 7 ? Math.min(maxDepth - 7, 12) : 0;
  const ovClass = `ta-ov${isCompact ? " is-compact" : ""}${isOpen ? " is-open" : ""}${showGrowth ? " has-growth" : ""}`;

  return (
    <div className={ovClass} data-layout-mode={isCompact ? "compact" : "split"}>
      <section className={showGrowth ? "rd-panel ta-sump has-growth" : "rd-panel ta-sump"} aria-label="团队汇总">
        <div className="ta-st4">
          <div className="ta-st-hd">
            <span className="ta-itl is-ppl" aria-hidden>
              <Users size={13} strokeWidth={2} />
            </span>
            团队人数
            {total.count > 0 && (
              <span className="ta-st-go" aria-hidden>
                <ChevronRight size={14} strokeWidth={2} />
              </span>
            )}
          </div>
          <div className="ta-bv">
            {total.count > 0 ? (
              <button
                type="button"
                className="ta-num-btn is-hero"
                title="看全部成员"
                aria-label={`查看全部团队成员，共 ${fmtNum(total.count)} 人`}
                onClick={() => onShowAll?.()}
              >
                {fmtNum(total.count)}
              </button>
            ) : (
              <span className="ta-zero">0</span>
            )}
            <small>人</small>
          </div>
          <div className="ta-st-sub">
            {total.count > 0 ? "全部成员，不含本人 · 点数字看全部成员" : "全部成员，不含本人"}
          </div>
        </div>

        <div className="ta-st4">
          <div className="ta-st-hd">
            <span className="ta-itl is-paid" aria-hidden>
              <UserCheck size={13} strokeWidth={2} />
            </span>
            团队付费人数
          </div>
          <div className="ta-bv">
            {total.paidCount !== undefined ? (
              <>
                <span className={total.paidCount === 0 ? "ta-zero" : undefined}>{fmtNum(total.paidCount)}</span>
                <small>人</small>
              </>
            ) : (
              <TeamDash reason={totalView.paidCount.reason ?? `${totalPaidWhy}，付费人数暂不显示。`} />
            )}
          </div>
          <div className="ta-st-sub">
            {total.paidCount !== undefined
              ? "本人有有效付款订单的成员"
              : <span className="ta-why-unk">{totalPaidWhy}</span>}
          </div>
        </div>

        <div className="ta-st4 is-flow">
          <div className="ta-st-hd">
            <span className="ta-itl is-flow" aria-hidden>
              <Wallet size={13} strokeWidth={2} />
            </span>
            团队订单额
          </div>
          <div className="ta-bv">
            {total.amountUsdt !== undefined ? (
              <>
                <TeamAmountText raw={total.amountUsdt} lead />
                <small>USDT</small>
              </>
            ) : (
              <TeamDash reason={totalView.amountUsdt.reason ?? `${totalAmtWhy}，订单额暂不显示。`} />
            )}
          </div>
          <div className="ta-st-sub">
            {total.amountUsdt !== undefined
              ? "累计 · 净额（实付减已退）"
              : <span className="ta-why-unk">{totalAmtWhy}</span>}
          </div>
        </div>

        <div className="ta-st4 is-depth">
          <div className="ta-st-hd">
            <span className="ta-itl is-depth" aria-hidden>
              <Layers size={13} strokeWidth={2} />
            </span>
            最深层级
          </div>
          <div className="ta-bv">
            {maxDepth !== null ? (
              <>
                第 {fmtNum(maxDepth)}
                <small>层</small>
              </>
            ) : (
              <span className="ta-depth-empty" title="还没有团队成员">—</span>
            )}
          </div>
          {maxDepth !== null ? (
            <>
              <div className="ta-ladder" aria-hidden="true">
                {Array.from({ length: Math.min(maxDepth, 7) }, (_, idx) => (
                  <i key={`r-${idx}`} className="is-rule" />
                ))}
                {deepTickCount > 0 && <i className="is-gap" />}
                {Array.from({ length: deepTickCount }, (_, idx) => (
                  <i key={`d-${idx}`} />
                ))}
              </div>
              <div className="ta-lgl">
                {maxDepth <= 7 ? (
                  <span>都在第 1–7 层内</span>
                ) : (
                  <>
                    <span>第 1–7 层 · 奖励统计范围</span>
                    <span>{maxDepth === 8 ? "第 8 层" : `第 8–${fmtNum(maxDepth)} 层`}</span>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="ta-st-sub">还没有团队成员</div>
          )}
        </div>

        {showGrowth && resolvedGrowth && (
          <div className="ta-st4 is-growth" aria-label="近期新增">
            <div className="ta-st-hd ta-gr-hd">
              <span className="ta-itl is-growth" aria-hidden>
                <TrendingUp size={13} strokeWidth={2} />
              </span>
              <span>近期新增</span>
              {resolvedGrowth.state !== "unsupported" && onTeamWindowChange && (
                <span className="ta-gr-sw">
                  <TeamWindowSwitch compact value={teamWindow} onChange={onTeamWindowChange} />
                </span>
              )}
            </div>
            {resolvedGrowth.state === "unsupported" ? (
              <div className="ta-st-sub ta-gr-note">{resolvedGrowth.text}</div>
            ) : resolvedGrowth.state === "failed" ? (
              <div className="ta-st-sub ta-gr-note">
                <TeamDash text="读取失败" tone="warn" reason="近期新增统计这次没读出来，请重试。" />
              </div>
            ) : resolvedGrowth.total.noGrowth ? (
              <div className="ta-gr-zero">{winLabel}无新增</div>
            ) : (
              <>
                <div className="ta-gr-grid">
                  <div className="ta-gr-m">
                    <span className="ta-k">新增成员</span>
                    <span className="ta-gr-v">
                      {resolvedGrowth.total.count.value === null ? (
                        <TeamDash reason={resolvedGrowth.total.count.reason} />
                      ) : resolvedGrowth.total.count.value > 0 && onShowRecentMembers ? (
                        <>
                          <button
                            type="button"
                            className="ta-num-btn is-hero"
                            title={`看${winLabel}新增成员（${fmtNum(resolvedGrowth.total.count.value)} 人）`}
                            aria-label={`查看${winLabel}新增成员，共 ${fmtNum(resolvedGrowth.total.count.value)} 人`}
                            onClick={() => onShowRecentMembers("total", resolvedGrowth.total.count.value!)}
                          >
                            +{fmtNum(resolvedGrowth.total.count.value)}
                          </button>
                          <small>人</small>
                        </>
                      ) : (
                        <>
                          <span className={resolvedGrowth.total.count.value === 0 ? "ta-zero" : undefined}>
                            +{fmtNum(resolvedGrowth.total.count.value)}
                          </span>
                          <small>人</small>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="ta-gr-m">
                    <span className="ta-k">新付费</span>
                    <span className="ta-gr-v">
                      {resolvedGrowth.total.paidCount.value === null ? (
                        <TeamDash reason={resolvedGrowth.total.paidCount.reason} />
                      ) : (
                        <>
                          <span className={resolvedGrowth.total.paidCount.value === 0 ? "ta-zero" : undefined}>
                            {fmtNum(resolvedGrowth.total.paidCount.value)}
                          </span>
                          <small>人</small>
                        </>
                      )}
                    </span>
                  </div>
                  <div className="ta-gr-m is-amt">
                    <span className="ta-k">新增订单额</span>
                    <span className="ta-gr-v">
                      {resolvedGrowth.total.amountUsdt.value === null ? (
                        <TeamDash reason={resolvedGrowth.total.amountUsdt.reason} />
                      ) : (
                        <>
                          <TeamAmountText raw={resolvedGrowth.total.amountUsdt.value} lead />
                          <small>USDT</small>
                        </>
                      )}
                    </span>
                  </div>
                </div>
                <div className="ta-gr-dir">
                  <span>直接</span>
                  <span>
                    {resolvedGrowth.direct.count.value === null ? (
                      <TeamDash reason={resolvedGrowth.direct.count.reason} />
                    ) : resolvedGrowth.direct.count.value > 0 && onShowRecentMembers ? (
                      <button
                        type="button"
                        className="ta-num-btn"
                        title={`看${winLabel}直接新增成员（${fmtNum(resolvedGrowth.direct.count.value)} 人）`}
                        aria-label={`查看${winLabel}直接新增成员，共 ${fmtNum(resolvedGrowth.direct.count.value)} 人`}
                        onClick={() => onShowRecentMembers("direct", resolvedGrowth.direct.count.value!)}
                      >
                        +{fmtNum(resolvedGrowth.direct.count.value)}
                      </button>
                    ) : (
                      <span className={resolvedGrowth.direct.count.value === 0 ? "ta-zero" : "ta-v"}>
                        +{fmtNum(resolvedGrowth.direct.count.value)}
                      </span>
                    )}
                    {resolvedGrowth.direct.count.value !== null && " 人"}
                  </span>
                  <span aria-hidden>·</span>
                  <span>
                    新付费{" "}
                    {resolvedGrowth.direct.paidCount.value === null ? (
                      <TeamDash reason={resolvedGrowth.direct.paidCount.reason} />
                    ) : (
                      <span className={resolvedGrowth.direct.paidCount.value === 0 ? "ta-zero" : "ta-v"}>
                        {fmtNum(resolvedGrowth.direct.paidCount.value)}
                      </span>
                    )}
                  </span>
                  <span aria-hidden>·</span>
                  <span>
                    订单额{" "}
                    {resolvedGrowth.direct.amountUsdt.value === null ? (
                      <TeamDash reason={resolvedGrowth.direct.amountUsdt.reason} />
                    ) : (
                      <>
                        <TeamAmountText raw={resolvedGrowth.direct.amountUsdt.value} />
                        {" USDT"}
                      </>
                    )}
                  </span>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <section className="rd-panel ta-layp" aria-label="逐层分布">
        <div className="ta-c-hd">
          <h2>逐层分布</h2>
          {layers.length > 0 && (
            <>
              <span className="ta-hint">点一层的人数，成员表就切到这一层</span>
              <span className="ta-legend" aria-label="图例">
                <span><i className="ta-leg-ppl" aria-hidden />人数</span>
                <span><i className="ta-leg-paid" aria-hidden />其中付费</span>
                <span><i className="ta-leg-amt" aria-hidden />订单额</span>
              </span>
            </>
          )}
        </div>

        {layers.length === 0 ? (
          <div className="ta-blkmsg" role="status">
            <b>还没有团队成员</b>
            <p>有人用他的邀请码注册后，下一份统计里会按层出现在这里。</p>
          </div>
        ) : (
          <>
            <div className="ta-lnote">
              <span className="ta-rchip">第 1–7 层</span>
              <span>
                {!isDeepTree && "全部成员都在第 1–7 层内。"}
                第 1–7 层是团队奖励、团队等级的统计范围；这里的数只用于观察，奖励、等级、对碰各按原规则计算。
              </span>
            </div>

            <div className="ta-lt-scroll">
              <table className={showGrowth ? "ta-lt has-growth" : "ta-lt"}>
                <thead>
                  <tr>
                    <th scope="col" style={{ width: showGrowth ? "19%" : "22%" }}>层级</th>
                    <th scope="col" style={{ width: showGrowth ? "27%" : "33%" }}>人数</th>
                    <th scope="col" className="is-r" style={{ width: showGrowth ? "11%" : "12%" }}>付费人数</th>
                    {showGrowth && (
                      <th scope="col" className="is-r ta-col-gr" style={{ width: "14%" }}>{winLabel}新增</th>
                    )}
                    <th scope="col" className="is-r" style={{ width: showGrowth ? "29%" : "33%" }}>订单额 USDT</th>
                  </tr>
                </thead>
                <tbody>
                  {firstSevenLayers.map((row) => (
                    <LayerRow
                      key={row.layer}
                      row={row}
                      rowClassName="ta-rr"
                      picked={selectedLayer === row.layer}
                      maxCount={maxCount}
                      maxAmount={maxAmount}
                      showGrowth={showGrowth}
                      teamWindow={teamWindow}
                      growthState={resolvedGrowth?.state}
                      onPickLayer={onPickLayer}
                      onPickLayerRecent={onPickLayerRecent}
                    />
                  ))}

                  {isDeepTree && (
                    <tr className="ta-sub">
                      <th scope="row">
                        <div className="ta-lyl">
                          <span className="ta-rchip">第 1–7 层</span>
                          <span className="ta-k">小计</span>
                        </div>
                      </th>
                      <SubtotalCells
                        group={firstSeven}
                        affectedPaidLayers={firstSevenPaidUnknown}
                        affectedAmtLayers={firstSevenAmtUnknown}
                        showGrowth={showGrowth}
                        teamWindow={teamWindow}
                        growthState={resolvedGrowth?.state}
                      />
                    </tr>
                  )}

                  {maxDepth === 8 && deepLayers[0] && (
                    <LayerRow
                      row={deepLayers[0]}
                      rowClassName="ta-tail-single"
                      picked={selectedLayer === 8}
                      maxCount={maxCount}
                      maxAmount={maxAmount}
                      showGrowth={showGrowth}
                      teamWindow={teamWindow}
                      growthState={resolvedGrowth?.state}
                      onPickLayer={onPickLayer}
                      onPickLayerRecent={onPickLayerRecent}
                    />
                  )}

                  {hasCollapsibleDeep && (
                    <>
                      <tr className="ta-tail">
                        <th scope="row">
                          <div className="ta-lyl">
                            <b>第 8 层及以后</b>
                            <button
                              type="button"
                              className="ta-tg"
                              aria-expanded={deepExpanded}
                              onClick={toggleDeep}
                            >
                              {deepExpanded
                                ? <ChevronUp size={12} strokeWidth={2.2} aria-hidden />
                                : <ChevronDown size={12} strokeWidth={2.2} aria-hidden />}
                              {deepExpanded ? "收起" : `展开 ${maxDepth - 7} 层`}
                            </button>
                            {!deepExpanded && selectedLayer != null && selectedLayer >= 8 && (
                              <span className="ta-seltag">
                                <ArrowDown size={11} strokeWidth={2.4} aria-hidden />
                                第 {fmtNum(selectedLayer)} 层
                              </span>
                            )}
                          </div>
                        </th>
                        <SubtotalCells
                          group={beyondSeven}
                          affectedPaidLayers={deepPaidUnknown}
                          affectedAmtLayers={deepAmtUnknown}
                          spark={deepSpark}
                          showGrowth={showGrowth}
                          teamWindow={teamWindow}
                          growthState={resolvedGrowth?.state}
                        />
                      </tr>

                      {deepExpanded && deepLayers.map((row) => (
                        <LayerRow
                          key={row.layer}
                          row={row}
                          rowClassName="ta-deep"
                          picked={selectedLayer === row.layer}
                          maxCount={maxCount}
                          maxAmount={maxAmount}
                          showGrowth={showGrowth}
                          teamWindow={teamWindow}
                          growthState={resolvedGrowth?.state}
                          onPickLayer={onPickLayer}
                          onPickLayerRecent={onPickLayerRecent}
                        />
                      ))}
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

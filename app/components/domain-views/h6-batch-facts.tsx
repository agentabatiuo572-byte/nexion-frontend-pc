"use client";

import { Fragment, type ReactNode } from "react";
import { AutoGloss } from "@/app/components/kit/gloss";
import { fmtNum } from "@/lib/format";
import { formatFixedAmount, type FixedAmountResult } from "./d-tabs/d-amount";
import "./h6-batch-facts.css";

/**
 * H6 估值类 USDT 统一显示 2 位小数（四舍五入，纯十进制 BigInt 不走浮点），
 * 舍入或极小非零折叠时将完整原值保留在 full 字段供悬停 title 与 aria-label 展示（TX-20）。
 */
export function formatH6FixedUsdt(raw: string | null | undefined): FixedAmountResult {
  const cleaned = typeof raw === "string" ? raw.replace(/,/g, "").trim() : raw;
  return formatFixedAmount(cleaned, { decimals: 2, currency: "USDT" });
}

export interface H6BatchFactAmountRow {
  key: string;
  label: string;
  /** 展示值：非估值行传已格式化的数量（如「4,000」「20,000」「6,000」）；fixed2=true 时传原始十进制字符串。 */
  value?: string | null;
  /** 为 true 时按 TX-20 显示 2 位小数（四舍五入），悬停看完整原值。 */
  fixed2?: boolean;
  unit: string;
  /** 可选次行「日收益估值 X.XX USDT」（原始十进制字符串，同样按 2 位小数展示、悬停看完整值）。 */
  dailyEstimateRaw?: string | null;
}

export interface H6BatchFactsProps {
  /** 每张内容拆项（按项 inline-block 折行，项间以「 + 」相连）。 */
  contentParts: readonly string[];
  /** 批次张数（缺失时显示「—」）。 */
  total?: number;
  /** 是否展示「每位用户最多领」与「有效天数」（提交确认框与 A2 批准框为 true，抽屉核对框为 false）。 */
  includeSchedule?: boolean;
  /** undefined 表示缺失显示「—」，null 表示「不限」，正整数表示限 N 张。 */
  perUser?: number | null;
  /** 有效天数（正整数，缺失时显示「—」）。 */
  validDays?: number;
  /** 有效天数数字后的弱色单位与起算说明。 */
  validDaysUnit?: string;
  /** 分项估值行（USDT 合计、UVT 合计、转盘票合计、试用设备预估收益），缺项不列。 */
  rows: readonly H6BatchFactAmountRow[];
  /** 计入兑付覆盖率行名称。 */
  coverageLabel?: string;
  /** 计入兑付覆盖率原始十进制字符串（未格式化，null/undefined 显示「—」）。 */
  coverageRaw?: string | null;
  /** 覆盖率行名称旁的可选说明按钮（如 A2 批准框在含 UVT/转盘票时展示 Explain）。 */
  coverageExplain?: ReactNode;
}

/**
 * H6 新建批次抽屉「提交前核对」、H6 提交审批确认框与 A2 礼品码批准确认框共用的估值事实块（OP-69）：
 * - 数字右对齐等宽（tabular-nums）、行间 1px var(--rd-line)、单位 13px 弱色（.rd-fact-unit）；
 * - 覆盖率行位于末行，名称与数值均为 600，按 2 位小数四舍五入展示、悬停看完整值（TX-20）。
 */
export function H6BatchFacts({
  contentParts,
  total,
  includeSchedule = false,
  perUser,
  validDays,
  validDaysUnit = "天，整批生成完时起算",
  rows,
  coverageLabel = "计入兑付覆盖率",
  coverageRaw,
  coverageExplain,
}: H6BatchFactsProps) {
  const coverage = formatH6FixedUsdt(coverageRaw);
  const coverageEmpty = coverage.empty || coverage.isZero;

  return (
    <dl className="h6bf-list">
      <div className="rd-fact h6bf-row" data-empty={contentParts.length === 0 ? "" : undefined}>
        <dt className="h6bf-dt">每张内容</dt>
        <dd className="h6bf-dd">
          {contentParts.length > 0
            ? contentParts.map((part, index) => (
                <Fragment key={index}>
                  {index > 0 && " + "}
                  <span className="h6bf-part">{part}</span>
                </Fragment>
              ))
            : "—"}
        </dd>
      </div>

      <div className="rd-fact h6bf-row" data-empty={total === undefined ? "" : undefined}>
        <dt className="h6bf-dt">张数</dt>
        <dd className="h6bf-dd-num">
          {total !== undefined ? (
            <>
              {fmtNum(total)}
              <span className="rd-fact-unit">{" "}张</span>
            </>
          ) : (
            "—"
          )}
        </dd>
      </div>

      {includeSchedule && (
        <div className="rd-fact h6bf-row" data-empty={perUser === undefined ? "" : undefined}>
          <dt className="h6bf-dt">每位用户最多领</dt>
          <dd className="h6bf-dd-num">
            {perUser === undefined ? (
              "—"
            ) : perUser === null ? (
              "不限"
            ) : (
              <>
                {fmtNum(perUser)}
                <span className="rd-fact-unit">{" "}张</span>
              </>
            )}
          </dd>
        </div>
      )}

      {includeSchedule && (
        <div className="rd-fact h6bf-row" data-empty={validDays === undefined ? "" : undefined}>
          <dt className="h6bf-dt">有效天数</dt>
          <dd className="h6bf-dd-num">
            {validDays !== undefined ? (
              <>
                {fmtNum(validDays)}
                <span className="rd-fact-unit">{" "}{validDaysUnit}</span>
              </>
            ) : (
              "—"
            )}
          </dd>
        </div>
      )}

      {rows.map((row) => {
        if (row.fixed2) {
          const est = formatH6FixedUsdt(row.value);
          const daily = row.dailyEstimateRaw != null ? formatH6FixedUsdt(row.dailyEstimateRaw) : null;
          return (
            <div key={row.key} className="rd-fact h6bf-row" data-empty={est.empty ? "" : undefined}>
              <dt className="h6bf-dt">
                <AutoGloss>{row.label}</AutoGloss>
              </dt>
              <dd className="h6bf-dd-num">
                {!est.empty ? (
                  <>
                    <span
                      title={est.rounded ? est.full : undefined}
                      aria-label={est.rounded ? est.full : undefined}
                    >
                      {est.display}
                      <span className="rd-fact-unit">{" "}{row.unit}</span>
                    </span>
                    {daily && !daily.empty && (
                      <span className="h6bf-sub">
                        日收益估值{" "}
                        <span
                          title={daily.rounded ? daily.full : undefined}
                          aria-label={daily.rounded ? daily.full : undefined}
                        >
                          {daily.display} USDT
                        </span>
                      </span>
                    )}
                  </>
                ) : (
                  "—"
                )}
              </dd>
            </div>
          );
        }

        const isEmpty = row.value === undefined || row.value === null || row.value === "";
        return (
          <div key={row.key} className="rd-fact h6bf-row" data-empty={isEmpty ? "" : undefined}>
            <dt className="h6bf-dt">
              <AutoGloss>{row.label}</AutoGloss>
            </dt>
            <dd className="h6bf-dd-num">
              {!isEmpty ? (
                <>
                  {row.value}
                  <span className="rd-fact-unit">{" "}{row.unit}</span>
                </>
              ) : (
                "—"
              )}
            </dd>
          </div>
        );
      })}

      <div className="rd-fact h6bf-row" data-empty={coverageEmpty ? "" : undefined}>
        <dt className="h6bf-dt h6bf-cov-dt">
          <span>
            <AutoGloss>{coverageLabel}</AutoGloss>
          </span>
          {coverageExplain}
        </dt>
        <dd className="h6bf-dd-num h6bf-cov-dd">
          {!coverage.empty ? (
            <span
              title={coverage.rounded ? coverage.full : undefined}
              aria-label={coverage.rounded ? coverage.full : undefined}
            >
              {coverage.display}
              <span className="rd-fact-unit">{" "}USDT</span>
            </span>
          ) : (
            "—"
          )}
        </dd>
      </div>
    </dl>
  );
}

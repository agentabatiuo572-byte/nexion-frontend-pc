"use client";

import { Explain, Fold, InlineRetry } from "@/app/components/rd";
import { formatCountText, formatMoneyDisplay } from "./format";
import type { M1FinanceBasis, M1FinanceSummaryState, M1MeasuredCount, M1MeasuredMoney } from "./types";

const UNATTRIBUTED_HELP =
  "只有超级管理员看得到。未分配：当时没有绑定客服的客户的业绩。归属未知：金额已核，查不清当时归哪位客服，不用处理。两类都没有明细。";

function renderMoneyMetric({
  label,
  money,
  tone,
  currency,
  onOpen,
}: {
  label: string;
  money?: M1MeasuredMoney;
  tone: "gold" | "teal";
  currency: string;
  onOpen?: () => void;
}) {
  if (!money) {
    return (
      <div className="m1d-fund-metric">
        <span className="m1d-fund-lb">{label}</span>
        <span className="m1d-fund-vv">
          <span className="m1d-dash" title="暂时无法确认" aria-label={`${label} 暂时无法确认`}>
            —
          </span>
        </span>
      </div>
    );
  }

  const d = formatMoneyDisplay(money);
  const unit = money.currency ?? currency;

  if (!d.isExact && !d.isPartial) {
    const reason = d.reason ?? "暂时无法确认";
    return (
      <div className="m1d-fund-metric">
        <span className="m1d-fund-lb">{label}</span>
        <span className="m1d-fund-vv">
          <span className="m1d-dash" title={reason} aria-label={`${label} ${reason}`}>
            {d.text}
          </span>
        </span>
      </div>
    );
  }

  const toneClass = d.isZero ? "m1d-zero" : tone === "gold" ? "m1d-gold" : "m1d-teal";
  const valueNode = onOpen ? (
    <button
      type="button"
      className="m1d-num-btn"
      data-bold=""
      data-gold={tone === "gold" && !d.isZero ? "" : undefined}
      data-teal={tone === "teal" && !d.isZero ? "" : undefined}
      data-zero={d.isZero ? "" : undefined}
      aria-label={`${label} ${d.isPartial ? "已核 " : ""}${d.text} ${unit}，查看明细`}
      onClick={onOpen}
    >
      {d.text}
    </button>
  ) : (
    <span className={toneClass}>{d.text}</span>
  );

  return (
    <div className="m1d-fund-metric">
      <span className="m1d-fund-lb">{label}</span>
      <span className={`m1d-fund-vv ${toneClass}`}>
        {d.isPartial && (
          <span className="m1d-yh" title={d.reason ?? "还有没核完的，这是已经核完的部分"}>
            已核
          </span>
        )}
        {valueNode}
      </span>
    </div>
  );
}

function renderCountMetric({
  label,
  count,
  unit,
  onOpen,
}: {
  label: string;
  count?: M1MeasuredCount;
  unit: string;
  onOpen?: () => void;
}) {
  if (!count) {
    return (
      <div className="m1d-fund-metric">
        <span className="m1d-fund-lb">{label}</span>
        <span className="m1d-fund-vv">
          <span className="m1d-dash" title="暂时无法确认" aria-label={`${label} 暂时无法确认`}>
            —
          </span>
        </span>
      </div>
    );
  }

  const d = formatCountText(count);
  if (!d.isExact && !d.isPartial) {
    const reason = d.reason ?? "暂时无法确认";
    return (
      <div className="m1d-fund-metric">
        <span className="m1d-fund-lb">{label}</span>
        <span className="m1d-fund-vv">
          <span className="m1d-dash" title={reason} aria-label={`${label} ${reason}`}>
            {d.text}
          </span>
        </span>
      </div>
    );
  }

  return (
    <div className="m1d-fund-metric">
      <span className="m1d-fund-lb">{label}</span>
      <span className="m1d-fund-vv">
        {d.isPartial && (
          <span className="m1d-yh" title={d.reason ?? "完整数还在统计"}>
            已数到
          </span>
        )}
        {onOpen ? (
          <button
            type="button"
            className="m1d-num-btn"
            data-bold=""
            data-zero={d.isZero ? "" : undefined}
            aria-label={`${label} ${d.text} ${unit}，查看明细`}
            onClick={onOpen}
          >
            {d.text}
          </button>
        ) : (
          <span className={d.isZero ? "m1d-zero" : undefined}>{d.text}</span>
        )}
        <small className="m1d-fund-unit">{unit}</small>
      </span>
    </div>
  );
}

export function M1FinanceSummary({
  summary,
  currency,
  basis = "PERIOD_EVENT",
}: {
  summary: M1FinanceSummaryState;
  currency: string;
  basis?: M1FinanceBasis;
}) {
  const showUnattr = Boolean(summary.showUnattributed);
  const showFold = summary.showOrderBasisFold !== false;

  return (
    <>
      <div className="m1d-funds" data-single={!showUnattr ? "" : undefined}>
        {showUnattr && (
          <div className="m1d-fund" data-kind="unattr" role="region" aria-label="没算给任何客服的业绩额">
            <div className="m1d-fund-head">
              <span className="m1d-fund-name">
                <span>没算给任何客服的业绩额</span>
                <Explain
                  label="没算给任何客服的业绩额的说明"
                  side="bottom"
                  align="start"
                  content={<p>{UNATTRIBUTED_HELP}</p>}
                />
              </span>
              {summary.unattributedPeriodLabel && (
                <span className="m1d-fund-per">{summary.unattributedPeriodLabel}</span>
              )}
            </div>
            {summary.unattributedLoading ? (
              <div className="m1d-fund-state" role="status">
                <span className="m1d-sk" style={{ width: 72 }} aria-hidden />
                <span className="m1d-sk" style={{ width: 64 }} aria-hidden />
              </div>
            ) : summary.unattributedError ? (
              <div className="m1d-fund-state" data-error="" role="alert">
                <span>{summary.unattributedError}</span>
                {summary.onRetryUnattributed && (
                  <InlineRetry
                    onRetry={summary.onRetryUnattributed}
                    retrying={summary.unattributedRetrying}
                    aria-label="重试读取未归属业绩额"
                  />
                )}
              </div>
            ) : (
              <>
                {renderMoneyMetric({
                  label: "未分配",
                  money: summary.unassignedPerformance,
                  tone: "teal",
                  currency,
                })}
                {renderMoneyMetric({
                  label: "归属未知",
                  money: summary.unknownOwnerPerformance,
                  tone: "teal",
                  currency,
                })}
              </>
            )}
          </div>
        )}

        <div className="m1d-fund" data-kind="current" role="region" aria-label="当前客户资金观测">
          <div className="m1d-fund-head">
            <span className="m1d-fund-name">当前客户资金</span>
            <span className="m1d-fund-per">
              {summary.currentFundsScopeLabel ?? `当前 · 不随月份变 · ${currency}`}
            </span>
          </div>
          {summary.currentFundsLoading ? (
            <div className="m1d-fund-state" role="status">
              <span className="m1d-sk" style={{ width: 78 }} aria-hidden />
              <span className="m1d-sk" style={{ width: 66 }} aria-hidden />
              <span className="m1d-sk" style={{ width: 78 }} aria-hidden />
              <span className="m1d-sk" style={{ width: 78 }} aria-hidden />
            </div>
          ) : summary.currentFundsError ? (
            <div className="m1d-fund-state" data-error="" role="alert">
              <span>{summary.currentFundsError}</span>
              {summary.onRetryCurrentFunds && (
                <InlineRetry
                  onRetry={summary.onRetryCurrentFunds}
                  retrying={summary.currentFundsRetrying}
                  aria-label="重试读取当前客户资金"
                />
              )}
            </div>
          ) : (
            <>
              {renderMoneyMetric({
                label: "当前余额",
                money: summary.currentBalance,
                tone: "gold",
                currency,
                onOpen: summary.onOpenFundDetail
                  ? () => summary.onOpenFundDetail?.("currentBalance")
                  : undefined,
              })}
              {renderMoneyMetric({
                label: "处理中提现金额",
                money: summary.withdrawingAmount,
                tone: "teal",
                currency,
                onOpen: summary.onOpenFundDetail
                  ? () => summary.onOpenFundDetail?.("withdrawingAmount")
                  : undefined,
              })}
              {renderMoneyMetric({
                label: "成功提现金额",
                money: summary.completedWithdrawAmount,
                tone: "teal",
                currency,
                onOpen: summary.onOpenFundDetail
                  ? () => summary.onOpenFundDetail?.("completedWithdrawAmount")
                  : undefined,
              })}
              {renderMoneyMetric({
                label: "成功提现实到",
                money: summary.completedWithdrawNetAmount,
                tone: "teal",
                currency,
                onOpen: summary.onOpenFundDetail
                  ? () => summary.onOpenFundDetail?.("completedWithdrawNetAmount")
                  : undefined,
              })}
            </>
          )}
        </div>
      </div>

      {showFold && (
        <div className="m1d-order-fold">
          <Fold
            inset
            title="按订单和付款记录统计"
            summary="口径和业绩榜不同"
            defaultOpen={summary.orderBasisDefaultOpen}
            open={summary.orderBasisOpen}
            onOpenChange={summary.onOrderBasisOpenChange}
          >
            {summary.orderBasisLoading ? (
              <div className="m1d-order-row" role="status">
                <span className="m1d-sk" style={{ width: 120 }} aria-hidden />
              </div>
            ) : summary.orderBasisError ? (
              <div className="m1d-order-row" role="alert">
                <span className="m1d-fund-state" data-error="" style={{ justifyContent: "flex-start" }}>
                  <span>{summary.orderBasisError}</span>
                  {summary.onRetryOrderBasis && (
                    <InlineRetry
                      onRetry={summary.onRetryOrderBasis}
                      retrying={summary.orderBasisRetrying}
                      aria-label="重试读取按订单统计"
                    />
                  )}
                </span>
              </div>
            ) : basis === "CURRENT_CUSTOMER" ? (
              <div className="m1d-order-row">
                {renderMoneyMetric({
                  label: "客户累计充值",
                  money: summary.cumulativeDeposit,
                  tone: "teal",
                  currency,
                  onOpen: summary.onOpenOrderBasisDetail
                    ? () => summary.onOpenOrderBasisDetail?.("cumulativeDeposit")
                    : undefined,
                })}
                {summary.orderBasisNote && (
                  <span className="m1d-order-note">{summary.orderBasisNote}</span>
                )}
              </div>
            ) : (
              <div className="m1d-order-row">
                {renderCountMetric({
                  label: "首次付款客户",
                  count: summary.firstPaidCustomers,
                  unit: "位",
                  onOpen: summary.onOpenOrderBasisDetail
                    ? () => summary.onOpenOrderBasisDetail?.("firstPaidCustomers")
                    : undefined,
                })}
                {renderMoneyMetric({
                  label: "期间充值",
                  money: summary.periodDeposit,
                  tone: "teal",
                  currency,
                  onOpen: summary.onOpenOrderBasisDetail
                    ? () => summary.onOpenOrderBasisDetail?.("periodDeposit")
                    : undefined,
                })}
                {renderMoneyMetric({
                  label: "期间购机",
                  money: summary.periodDevicePurchase,
                  tone: "teal",
                  currency,
                  onOpen: summary.onOpenOrderBasisDetail
                    ? () => summary.onOpenOrderBasisDetail?.("periodDevicePurchase")
                    : undefined,
                })}
                {summary.orderBasisNote && (
                  <span className="m1d-order-note">{summary.orderBasisNote}</span>
                )}
              </div>
            )}
          </Fold>
        </div>
      )}
    </>
  );
}

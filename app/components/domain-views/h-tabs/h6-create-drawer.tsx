"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, Gift } from "lucide-react";
import {
  BlockState,
  Button,
  Checkbox,
  Drawer,
  Field,
  Notice,
  NumberInput,
  Segments,
  StatusTag,
} from "@/app/components/rd";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { fetchH6TrialProducts } from "@/lib/admin/h-client";
import type { H6CreateValues, H6TrialProduct } from "@/lib/admin/h6-contract";
import { fmtNum } from "@/lib/format";
import {
  H6BatchFacts,
  formatH6FixedUsdt,
  type H6BatchFactAmountRow,
} from "../h6-batch-facts";
import { LeaveDialog, useLeaveGuard } from "../i-tabs/i5-writes";
import { formatH6Decimal } from "./h6-display";
import {
  EMPTY_H6_CREATE_DRAFT,
  buildH6CreateValues,
  computeH6CreateValuation,
  formatExactInt,
  isH6CreateDraftDirty,
  trialProductName,
  trialProductTypeLabel,
  validateH6CreateDraft,
  type H6CreateDraft,
  type H6CreateFieldKey,
  type H6CreateValuation,
} from "./h6-create-model";
import type { H6Ctx } from "./types";
import "./h6-create.css";

const LIMIT_MODE_ITEMS = [
  { value: "limit" as const, label: "限 N 张" },
  { value: "unlimited" as const, label: "不限" },
];

export interface H6CreateSubmitPayload {
  values: H6CreateValues;
  valuation: H6CreateValuation;
  reason: string;
}

export function H6CreateDrawer({
  open,
  onClose,
  ctx,
  initialDraft,
  onSubmitBatch,
}: {
  open: boolean;
  onClose: () => void;
  ctx: H6Ctx;
  /** 可选初始草稿（默认空白草稿，便于后续恢复草稿复用）。 */
  initialDraft?: H6CreateDraft;
  /** 待接线：在提交审批确认框点击「提交审批」后调用真实建批提交逻辑（createH6Batch + pending-mutation-store）。 */
  onSubmitBatch?: (payload: H6CreateSubmitPayload) => Promise<void> | void;
}) {
  const baseline = initialDraft ?? EMPTY_H6_CREATE_DRAFT;
  const [draft, setDraft] = useState<H6CreateDraft>(baseline);
  const [touched, setTouched] = useState<Partial<Record<H6CreateFieldKey, boolean>>>({});
  const [attempted, setAttempted] = useState(false);

  const [trialProducts, setTrialProducts] = useState<H6TrialProduct[]>([]);
  const [trialStatus, setTrialStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [trialError, setTrialError] = useState<string | null>(null);
  const [trialReloadTick, setTrialReloadTick] = useState(0);

  const trialRadioName = useId();
  const trialEmptyNoticeId = useId();
  const usdtInputRef = useRef<HTMLInputElement>(null);
  const uvtInputRef = useRef<HTMLInputElement>(null);
  const ticketsInputRef = useRef<HTMLInputElement>(null);
  const trialCheckboxRef = useRef<HTMLInputElement>(null);
  const trialDaysInputRef = useRef<HTMLInputElement>(null);
  const totalInputRef = useRef<HTMLInputElement>(null);
  const validDaysInputRef = useRef<HTMLInputElement>(null);
  const perUserInputRef = useRef<HTMLInputElement>(null);

  // 打开抽屉时重置草稿与校验标记
  const prevOpenRef = useRef(false);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setDraft(initialDraft ?? EMPTY_H6_CREATE_DRAFT);
      setTouched({});
      setAttempted(false);
    }
    prevOpenRef.current = open;
  }, [open, initialDraft]);

  // 打开抽屉且账号有权读可选试用商品时，读取实时商品清单（GET /trial-products）
  useEffect(() => {
    if (!open || !ctx.access.trialProducts) return;
    let cancelled = false;
    setTrialStatus("loading");
    setTrialError(null);
    fetchH6TrialProducts()
      .then((res) => {
        if (cancelled) return;
        setTrialProducts(res.items);
        setTrialStatus("ready");
        // 若已勾选试用设备且当前未选有效商品，自动选中第一件可用商品
        setDraft((prev) => {
          if (!prev.useTrial) return prev;
          if (prev.productNo && res.items.some((item) => item.productNo === prev.productNo)) return prev;
          return { ...prev, productNo: res.items[0]?.productNo ?? "" };
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setTrialProducts([]);
        setTrialError(displayAdminReadError(err));
        setTrialStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [open, ctx.access.trialProducts, trialReloadTick]);

  const dirty = open && isH6CreateDraftDirty(draft, baseline);
  const guard = useLeaveGuard(dirty, onClose, undefined, undefined, Boolean(ctx.confirmOpen));

  const handleRequestClose = useCallback(() => {
    if (ctx.confirmOpen) return;
    guard.askClose();
  }, [ctx.confirmOpen, guard]);

  const allErrors = useMemo(
    () => validateH6CreateDraft(draft, trialProducts, trialStatus),
    [draft, trialProducts, trialStatus],
  );

  const visibleErrors = useMemo(() => {
    const out: Partial<Record<H6CreateFieldKey, string>> = {};
    (Object.keys(allErrors) as H6CreateFieldKey[]).forEach((key) => {
      if (attempted || touched[key]) {
        out[key] = allErrors[key];
      }
    });
    return out;
  }, [allErrors, attempted, touched]);

  const visibleErrorCount = Object.keys(visibleErrors).length;
  const totalErrorCount = Object.keys(allErrors).length;
  const hasVisibleErrors = visibleErrorCount > 0;
  const trialLoadingWhileSelected = draft.useTrial && (trialStatus === "loading" || trialStatus === "idle");
  const trialEmptySelected = draft.useTrial && trialStatus === "ready" && trialProducts.length === 0;

  const valuation = useMemo(
    () => (totalErrorCount === 0 && !trialLoadingWhileSelected ? computeH6CreateValuation(draft, trialProducts) : null),
    [draft, trialProducts, totalErrorCount, trialLoadingWhileSelected],
  );

  const markTouched = useCallback((key: H6CreateFieldKey) => {
    setTouched((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);

  const focusFirstInvalid = useCallback(
    (errors: Partial<Record<H6CreateFieldKey, string>>) => {
      if (errors.usdt) {
        usdtInputRef.current?.focus();
        return;
      }
      if (errors.uvt) {
        uvtInputRef.current?.focus();
        return;
      }
      if (errors.tickets) {
        ticketsInputRef.current?.focus();
        return;
      }
      if (errors.trialDays) {
        trialDaysInputRef.current?.focus();
        return;
      }
      if (errors.productNo && trialEmptySelected) {
        trialCheckboxRef.current?.focus();
        return;
      }
      if (errors.total) {
        totalInputRef.current?.focus();
        return;
      }
      if (errors.validDays) {
        validDaysInputRef.current?.focus();
        return;
      }
      if (errors.perUser) {
        perUserInputRef.current?.focus();
      }
    },
    [trialEmptySelected],
  );

  const handleToggleUsdt = (checked: boolean) => {
    setDraft((prev) => ({ ...prev, useUsdt: checked, usdt: checked ? prev.usdt : "" }));
    if (!checked) setTouched((prev) => ({ ...prev, usdt: false }));
    else window.setTimeout(() => usdtInputRef.current?.focus(), 0);
  };

  const handleToggleUvt = (checked: boolean) => {
    setDraft((prev) => ({ ...prev, useUvt: checked, uvt: checked ? prev.uvt : "" }));
    if (!checked) setTouched((prev) => ({ ...prev, uvt: false }));
    else window.setTimeout(() => uvtInputRef.current?.focus(), 0);
  };

  const handleToggleTickets = (checked: boolean) => {
    setDraft((prev) => ({ ...prev, useTickets: checked, tickets: checked ? prev.tickets : "" }));
    if (!checked) setTouched((prev) => ({ ...prev, tickets: false }));
    else window.setTimeout(() => ticketsInputRef.current?.focus(), 0);
  };

  const handleToggleTrial = (checked: boolean) => {
    setDraft((prev) => ({
      ...prev,
      useTrial: checked,
      trialDays: checked ? prev.trialDays : "",
      productNo: checked ? (prev.productNo || trialProducts[0]?.productNo || "") : "",
    }));
    if (!checked) {
      setTouched((prev) => ({ ...prev, trialDays: false, productNo: false }));
    } else {
      window.setTimeout(() => trialDaysInputRef.current?.focus(), 0);
    }
  };

  const handleProceedToConfirm = useCallback(() => {
    setAttempted(true);
    if (trialLoadingWhileSelected) return;
    if (totalErrorCount > 0) {
      focusFirstInvalid(allErrors);
      return;
    }
    const values = buildH6CreateValues(draft);
    const computed = computeH6CreateValuation(draft, trialProducts);
    if (!values || !computed) {
      focusFirstInvalid(allErrors);
      return;
    }

    // 叠在新建抽屉之上的提交审批确认框（OP-31：取消返回抽屉，草稿不丢失）
    ctx.openActionConfirm({
      formKey: Date.now(),
      title: "提交新批次审批",
      action: "提交新批次审批",
      briefKind: "funds",
      confirmLabel: "提交审批",
      reasonPlaceholder: "写清活动用途和发给谁",
      reasonMin: 8,
      reasonMax: 200,
      detail: "",
      statedBrief: {
        impact: "提交后进「操作记录与审批」。批准前不生成码，也不占试用商品库存。",
        check: "核对每张奖励内容、张数、有效天数、限领与计入兑付覆盖率估值；批准时按当时资金与库存复检。",
      },
      effect: (
        <>
          <StatusTag tone="progress" filled>
            批准后生效
          </StatusTag>
          <StatusTag tone="neutral" filled>
            另一位超级管理员审批
          </StatusTag>
        </>
      ),
      facts: <H6ValuationFacts valuation={computed} includeSchedule />,
      run: async (reason) => {
        if (onSubmitBatch) {
          await onSubmitBatch({ values, valuation: computed, reason });
          return;
        }
        // 待接线：提交建批审批（先写 pending-mutation-store，再调 createH6Batch，按结果切换 submitted / unknown 横幅）
        ctx.toast("建批提交审批接口待接线", "info");
      },
    });
  }, [
    allErrors,
    ctx,
    draft,
    focusFirstInvalid,
    onSubmitBatch,
    totalErrorCount,
    trialLoadingWhileSelected,
    trialProducts,
  ]);

  const submitDisabledReason = trialLoadingWhileSelected
    ? "正在加载可选试用商品…"
    : hasVisibleErrors
      ? `还有 ${visibleErrorCount} 处要改，改好后才能提交`
      : undefined;

  const handleBlockedSubmit = useCallback(() => {
    setAttempted(true);
    focusFirstInvalid(allErrors);
  }, [allErrors, focusFirstInvalid]);

  return (
    <>
      <Drawer
        open={open}
        onClose={handleRequestClose}
        title="新建批次"
        icon={Gift}
        tone="role-other"
        sub="提交后进「操作记录与审批」，另一位超级管理员批准后才生成"
        keepOnControls={dirty}
        onPointerDownOutside={(event) => {
          if (ctx.confirmOpen || guard.asking) {
            event.preventDefault();
            return;
          }
          guard.keepDraftForLeaveLink(event);
        }}
        onEscapeKeyDown={(event) => {
          if (ctx.confirmOpen || guard.asking) {
            event.preventDefault();
          }
        }}
        footer={
          <div className="h6c-foot">
            <span className="h6c-foot-note">
              {hasVisibleErrors
                ? `还有 ${visibleErrorCount} 处要改，改好后才能提交`
                : "提交时填操作理由"}
            </span>
            <Button variant="ghost" onClick={handleRequestClose}>
              取消
            </Button>
            <Button
              variant="primary"
              stableReason
              disabledReason={submitDisabledReason}
              onBlockedClick={handleBlockedSubmit}
              onClick={handleProceedToConfirm}
            >
              提交审批…
            </Button>
          </div>
        }
      >
        <div className="h6c-form">
          {/* 奖励四项（至少选一项；同一批每张码内容相同） */}
          <fieldset className="h6c-fieldset">
            <legend className="rd-form-label">
              奖励内容
              <span className="rd-form-required" aria-hidden>
                *
              </span>
              <span className="rd-form-hint">至少选一项；同一批每张码内容相同</span>
            </legend>

            <div className="h6c-rewards">
              {/* 1. USDT 金额 */}
              <div className="h6c-rw" data-off={!draft.useUsdt ? "" : undefined}>
                <label className="h6c-rw-chk">
                  <Checkbox
                    checked={draft.useUsdt}
                    onChange={(event) => handleToggleUsdt(event.target.checked)}
                  />
                  <span>USDT 金额</span>
                </label>
                <div className="h6c-rw-ctls">
                  <span className="h6c-num-sm-wrap">
                    <NumberInput
                      ref={usdtInputRef}
                      aria-label="每张 USDT 金额"
                      unit="USDT"
                      min={0}
                      step="any"
                      value={draft.usdt}
                      disabled={!draft.useUsdt}
                      aria-invalid={visibleErrors.usdt ? true : undefined}
                      onChange={(event) => setDraft((prev) => ({ ...prev, usdt: event.target.value }))}
                      onBlur={() => {
                        if (draft.useUsdt) markTouched("usdt");
                      }}
                    />
                  </span>
                </div>
                {visibleErrors.usdt && (
                  <div className="h6c-rw-err" role="alert">
                    <AlertTriangle size={13} aria-hidden />
                    <span>{visibleErrors.usdt}</span>
                  </div>
                )}
              </div>

              {/* 2. UVT 数量 */}
              <div className="h6c-rw" data-off={!draft.useUvt ? "" : undefined}>
                <label className="h6c-rw-chk">
                  <Checkbox
                    checked={draft.useUvt}
                    onChange={(event) => handleToggleUvt(event.target.checked)}
                  />
                  <span>UVT 数量</span>
                </label>
                <div className="h6c-rw-ctls">
                  <span className="h6c-num-sm-wrap">
                    <NumberInput
                      ref={uvtInputRef}
                      aria-label="每张 UVT 数量"
                      unit="UVT"
                      min={0}
                      step="any"
                      value={draft.uvt}
                      disabled={!draft.useUvt}
                      aria-invalid={visibleErrors.uvt ? true : undefined}
                      onChange={(event) => setDraft((prev) => ({ ...prev, uvt: event.target.value }))}
                      onBlur={() => {
                        if (draft.useUvt) markTouched("uvt");
                      }}
                    />
                  </span>
                </div>
                {visibleErrors.uvt && (
                  <div className="h6c-rw-err" role="alert">
                    <AlertTriangle size={13} aria-hidden />
                    <span>{visibleErrors.uvt}</span>
                  </div>
                )}
              </div>

              {/* 3. 转盘票 */}
              <div className="h6c-rw" data-off={!draft.useTickets ? "" : undefined}>
                <label className="h6c-rw-chk">
                  <Checkbox
                    checked={draft.useTickets}
                    onChange={(event) => handleToggleTickets(event.target.checked)}
                  />
                  <span>转盘票</span>
                </label>
                <div className="h6c-rw-ctls">
                  <span className="h6c-num-sm-wrap">
                    <NumberInput
                      ref={ticketsInputRef}
                      aria-label="每张转盘票数量"
                      unit="张"
                      min={0}
                      step={1}
                      value={draft.tickets}
                      disabled={!draft.useTickets}
                      aria-invalid={visibleErrors.tickets ? true : undefined}
                      onChange={(event) => setDraft((prev) => ({ ...prev, tickets: event.target.value }))}
                      onBlur={() => {
                        if (draft.useTickets) markTouched("tickets");
                      }}
                    />
                  </span>
                </div>
                {visibleErrors.tickets && (
                  <div className="h6c-rw-err" role="alert">
                    <AlertTriangle size={13} aria-hidden />
                    <span>{visibleErrors.tickets}</span>
                  </div>
                )}
              </div>

              {/* 4. 试用设备 */}
              <div className="h6c-rw" data-off={!draft.useTrial ? "" : undefined}>
                <label className="h6c-rw-chk">
                  <Checkbox
                    ref={trialCheckboxRef}
                    checked={draft.useTrial}
                    aria-invalid={trialEmptySelected && visibleErrors.productNo ? true : undefined}
                    aria-describedby={trialEmptySelected ? trialEmptyNoticeId : undefined}
                    onChange={(event) => handleToggleTrial(event.target.checked)}
                  />
                  <span>试用设备</span>
                </label>
                <div className="h6c-rw-ctls">
                  {draft.useTrial ? (
                    <>
                      <span className="h6c-rw-sublabel">试用天数</span>
                      <span className="h6c-num-sm-wrap">
                        <NumberInput
                          ref={trialDaysInputRef}
                          aria-label="试用天数"
                          unit="天"
                          min={0}
                          step={1}
                          value={draft.trialDays}
                          aria-invalid={visibleErrors.trialDays ? true : undefined}
                          onChange={(event) =>
                            setDraft((prev) => ({ ...prev, trialDays: event.target.value }))
                          }
                          onBlur={() => markTouched("trialDays")}
                        />
                      </span>
                      <span className="h6c-wait-txt">每张码最多 1 台</span>
                    </>
                  ) : (
                    <span className="h6c-wait-txt">勾选后选商品和试用天数</span>
                  )}
                </div>
                {visibleErrors.trialDays && (
                  <div className="h6c-rw-err" role="alert">
                    <AlertTriangle size={13} aria-hidden />
                    <span>{visibleErrors.trialDays}</span>
                  </div>
                )}
              </div>
            </div>

            {/* 勾选试用设备后展开商品单选区 */}
            {draft.useTrial && (
              <div className="h6c-pick-wrap">
                {trialStatus === "loading" || trialStatus === "idle" ? (
                  <div className="h6c-pick-loading" aria-busy="true" aria-label="正在加载可选试用商品">
                    <span className="rd-skeleton h6c-pick-skel" />
                    <span className="rd-skeleton h6c-pick-skel" />
                  </div>
                ) : trialStatus === "error" ? (
                  <BlockState
                    state="error"
                    compact
                    title="可选试用商品没加载出来"
                    detail={trialError ?? "请重试，一直读不到请联系值班人员。"}
                    onRetry={() => setTrialReloadTick((n) => n + 1)}
                  />
                ) : trialProducts.length === 0 ? (
                  <div id={trialEmptyNoticeId}>
                    <Notice variant="bordered" tone="warn">
                      当前没有符合条件的在售试用商品。请先在「商品管理与上架条件」补齐库存后再选，或取消勾选试用设备。
                    </Notice>
                  </div>
                ) : (
                  <fieldset className="h6c-pick">
                    <legend className="rd-sr-only">试用商品</legend>
                    {trialProducts.map((product) => {
                      const selected = draft.productNo === product.productNo;
                      const label = trialProductName(product);
                      const typeLabel = trialProductTypeLabel(product.productType);
                      const uvtText = product.dailyUvt === null ? "—" : formatH6Decimal(product.dailyUvt);
                      const dailyEst =
                        product.dailyEstimateUsdt === null
                          ? null
                          : formatH6FixedUsdt(product.dailyEstimateUsdt);
                      return (
                        <label
                          key={product.productNo}
                          className="h6c-pk"
                          data-selected={selected ? "" : undefined}
                        >
                          <input
                            type="radio"
                            className="h6c-radio"
                            name={trialRadioName}
                            value={product.productNo}
                            checked={selected}
                            onChange={() => {
                              setDraft((prev) => ({ ...prev, productNo: product.productNo }));
                              markTouched("productNo");
                            }}
                          />
                          <span className="h6c-pk-main">
                            <span className="h6c-pk-name">{label}</span>
                            <span className="h6c-pk-meta">{`${typeLabel} · 每日 UVT ${uvtText}`}</span>
                          </span>
                          <span className="h6c-pk-right">
                            库存 <b>{fmtNum(product.stock)}</b> 件 · 日收益估值{" "}
                            {dailyEst && !dailyEst.empty ? (
                              <span
                                title={dailyEst.rounded ? dailyEst.full : undefined}
                                aria-label={dailyEst.rounded ? dailyEst.full : undefined}
                              >
                                <b>{dailyEst.display}</b> USDT
                              </span>
                            ) : (
                              <b>—</b>
                            )}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                )}

                {visibleErrors.productNo && !trialEmptySelected && (
                  <div className="h6c-inline-err" role="alert">
                    <AlertTriangle size={13} aria-hidden />
                    <span>{visibleErrors.productNo}</span>
                  </div>
                )}
              </div>
            )}

            {visibleErrors.rewards && (
              <div className="h6c-inline-err" role="alert">
                <AlertTriangle size={13} aria-hidden />
                <span>{visibleErrors.rewards}</span>
              </div>
            )}
          </fieldset>

          {/* 张数 + 有效天数两列 */}
          <div className="h6c-grid-2">
            <Field
              label="张数"
              required
              hint="不设上限，多时排队生成"
              error={
                visibleErrors.total ? (
                  <span className="h6c-inline-err">
                    <AlertTriangle size={13} aria-hidden />
                    <span>{visibleErrors.total}</span>
                  </span>
                ) : undefined
              }
            >
              {(control) => (
                <div className="h6c-num-full-wrap">
                  <NumberInput
                    {...control}
                    ref={totalInputRef}
                    unit="张"
                    min={0}
                    step={1}
                    value={draft.total}
                    onChange={(event) => setDraft((prev) => ({ ...prev, total: event.target.value }))}
                    onBlur={() => markTouched("total")}
                  />
                </div>
              )}
            </Field>

            <Field
              label="有效天数"
              required
              hint="整批生成完时起算"
              error={
                visibleErrors.validDays ? (
                  <span className="h6c-inline-err">
                    <AlertTriangle size={13} aria-hidden />
                    <span>{visibleErrors.validDays}</span>
                  </span>
                ) : undefined
              }
            >
              {(control) => (
                <div className="h6c-num-full-wrap">
                  <NumberInput
                    {...control}
                    ref={validDaysInputRef}
                    unit="天"
                    min={0}
                    step={1}
                    value={draft.validDays}
                    onChange={(event) => setDraft((prev) => ({ ...prev, validDays: event.target.value }))}
                    onBlur={() => markTouched("validDays")}
                  />
                </div>
              )}
            </Field>
          </div>

          {/* 每位用户最多领 */}
          <Field
            label="每位用户最多领"
            hint="只计成功领取"
            error={
              visibleErrors.perUser ? (
                <span className="h6c-inline-err">
                  <AlertTriangle size={13} aria-hidden />
                  <span>{visibleErrors.perUser}</span>
                </span>
              ) : undefined
            }
          >
            {(control) => (
              <div className="h6c-limit-row">
                <Segments
                  label="每位用户最多领方式"
                  value={draft.perUserMode}
                  onChange={(next) => {
                    setDraft((prev) => ({ ...prev, perUserMode: next }));
                    if (next === "unlimited") setTouched((prev) => ({ ...prev, perUser: false }));
                  }}
                  items={LIMIT_MODE_ITEMS}
                />
                {draft.perUserMode === "limit" && (
                  <span className="h6c-num-sm-wrap">
                    <NumberInput
                      {...control}
                      ref={perUserInputRef}
                      aria-label="每位用户限领张数"
                      unit="张"
                      min={0}
                      step={1}
                      value={draft.perUser}
                      onChange={(event) => setDraft((prev) => ({ ...prev, perUser: event.target.value }))}
                      onBlur={() => markTouched("perUser")}
                    />
                  </span>
                )}
              </div>
            )}
          </Field>

          {/* 存在显式校验错误时展示错误计数条；填写合法时展示提交前核对估值区 */}
          {hasVisibleErrors ? (
            <Notice variant="bordered" tone="warn">
              {`还有 ${visibleErrorCount} 处要改，改好后再提交。`}
            </Notice>
          ) : valuation ? (
            <div className="h6c-val-sec">
              <div className="rd-form-label">
                提交前核对
                <span className="rd-form-hint">按现在填的算，批准时再算一次</span>
              </div>
              <div className="h6c-val-box">
                <H6ValuationFacts valuation={valuation} />
              </div>
              <p className="h6c-val-formula">
                计入兑付覆盖率 =（每张直发 USDT + 每张试用设备预估收益）× 张数；试用设备预估收益 = 日收益估值 × 试用天数。UVT 和转盘票分项列出，不计入。
              </p>
            </div>
          ) : (
            <div className="h6c-val-sec">
              <div className="rd-form-label">
                提交前核对
                <span className="rd-form-hint">按现在填的算，批准时再算一次</span>
              </div>
              <p className="h6c-val-formula">
                填完奖励内容、张数、有效天数和限领后，这里会按币种分项算出合计与计入兑付覆盖率的估值。UVT 和转盘票分项列出，不计入。
              </p>
            </div>
          )}
        </div>
      </Drawer>

      <LeaveDialog guard={guard} />
    </>
  );
}

/** 抽屉「提交前核对」与提交审批确认框共用的分项估值事实块（复用 H6BatchFacts，与 A2 批准框结构一致）。 */
export function H6ValuationFacts({
  valuation,
  includeSchedule = false,
}: {
  valuation: H6CreateValuation;
  includeSchedule?: boolean;
}) {
  const rows: H6BatchFactAmountRow[] = [];
  if (valuation.usdtTotal !== null) {
    rows.push({
      key: "usdt",
      label: "USDT 合计",
      value: formatH6Decimal(valuation.usdtTotal),
      unit: "USDT",
    });
  }
  if (valuation.uvtTotal !== null) {
    rows.push({
      key: "uvt",
      label: "UVT 合计",
      value: formatH6Decimal(valuation.uvtTotal),
      unit: "UVT",
    });
  }
  if (valuation.ticketsTotal !== null) {
    rows.push({
      key: "tickets",
      label: "转盘票合计",
      value: formatExactInt(valuation.ticketsTotal),
      unit: "张",
    });
  }
  if (valuation.trialEstimateUsdt !== undefined) {
    rows.push({
      key: "trial",
      label: "试用设备预估收益",
      value: valuation.trialEstimateUsdt,
      fixed2: true,
      unit: "USDT",
    });
  }

  return (
    <H6BatchFacts
      contentParts={valuation.perCodeParts}
      total={valuation.total}
      includeSchedule={includeSchedule}
      perUser={valuation.perUser}
      validDays={valuation.validDays}
      validDaysUnit="天，整批生成完时起算"
      rows={rows}
      coverageLabel="计入兑付覆盖率"
      coverageRaw={valuation.coverageIncrementUsdt}
    />
  );
}

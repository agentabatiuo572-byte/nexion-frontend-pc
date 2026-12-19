"use client";

/**
 * M1 客户表（「我的客户」、管理「客户」）列组合按钮纯展示件（PRD 第 8 节）。
 *
 * 规则：
 * - 只切换表的可选列（「显示更多列」里的列），不解锁固定列；
 * - 只出现这张表、这个账号下实际做得出差别的组合（空列集合或与前面组合列集合完全相同的可用组合自动不出现）；
 * - 后端尚未开放的组合（如 B311 前的「设备」）照常显示，附「暂未开放」徽章且不可点；
 * - 用户手动增减过列时由调用方传 active="custom"，按钮均不高亮并标出「自定义」徽章；
 * - 点击任一可用组合时回调 onApply(preset)，是否覆盖本地记住的选择由调用方决定。
 */
import { useMemo, useRef, type KeyboardEvent } from "react";
import { SlidersHorizontal } from "lucide-react";
import "./customer-presets.css";

export type CustomerPresetKey = "service" | "funds" | "fission" | "devices" | "activity" | (string & {});

export const CUSTOMER_PRESET_LABELS: Readonly<Record<"service" | "funds" | "fission" | "devices" | "activity", string>> = {
  service: "服务",
  funds: "资金",
  fission: "裂变",
  devices: "设备",
  activity: "活跃",
};

export interface CustomerPresetOption {
  /** 组合标识（如 service / funds / fission / devices）。 */
  key: CustomerPresetKey;
  /** 按钮文案（如「服务」「资金」「裂变」「设备」）。 */
  label: string;
  /** 该组合会开启的可选列 key 集合（不含固定列）。 */
  columns: readonly string[];
  /** 后端尚未开放时为 true（例如 B311 前的「设备」），按钮带「暂未开放」且不可点。 */
  unavailable?: boolean;
  /** 未开放徽章文字，默认「暂未开放」。 */
  unavailableLabel?: string;
  /** 可选悬停说明（用于解释该组合或暂未开放原因）。 */
  title?: string;
}

export type CustomerPresetActive = CustomerPresetKey | "custom" | null;

export interface CustomerPresetsProps {
  /** 候选组合列表（组件会自动过滤掉当前表/账号下做不出差别的可用组合）。 */
  presets: readonly CustomerPresetOption[];
  /** 可选：当前表在这个账号下真正可用的可选列 key 集合；传入时会先按它裁剪每个可用组合的列集合再去重。 */
  availableOptionalColumns?: readonly string[];
  /** 当前命中的组合 key；手动增减过列时传 "custom"；均未选中（如默认仅固定列）传 null。 */
  active: CustomerPresetActive;
  /** 点击某个可用组合时触发，传回归一化后的组合对象。 */
  onApply: (preset: CustomerPresetOption) => void;
  /** 整组禁用（如表格加载/统计换版期间）。 */
  disabled?: boolean;
  /** 无障碍组名，默认「列组合」。 */
  label?: string;
  /** 是否在按钮组左侧显示「列组合」文字标签，默认 false（工具栏紧凑排布时可按需开启）。 */
  showLabel?: boolean;
  /** 自定义徽章文案，默认「自定义」。 */
  customLabel?: string;
  /** 自定义徽章的悬停说明。 */
  customTitle?: string;
  className?: string;
}

function normalizeColumns(columns: readonly string[], allowed?: ReadonlySet<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const key of columns) {
    if (allowed && !allowed.has(key)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

function columnsSignature(columns: readonly string[]): string {
  return [...columns].sort().join("\0");
}

/**
 * 过滤并保留当前表/账号下真正做得出差别的组合：
 * - `unavailable` 组合（如 B311 前的「设备」）原样保留；
 * - 可用组合裁剪到 `availableOptionalColumns`（若传入）后，列集合为空或与前面某个可用组合完全相同的，不出现。
 */
export function distinctCustomerPresets(
  presets: readonly CustomerPresetOption[],
  availableOptionalColumns?: readonly string[],
): CustomerPresetOption[] {
  const allowed = availableOptionalColumns ? new Set(availableOptionalColumns) : undefined;
  const seenSignatures = new Set<string>();
  const result: CustomerPresetOption[] = [];

  for (const preset of presets) {
    if (preset.unavailable) {
      result.push(preset);
      continue;
    }
    const effective = normalizeColumns(preset.columns, allowed);
    if (effective.length === 0) continue;
    const sig = columnsSignature(effective);
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);
    result.push(effective.length === preset.columns.length ? preset : { ...preset, columns: effective });
  }

  return result;
}

/**
 * 根据当前开启的可选列 key 集合，判断当前命中哪个组合、默认态（null）还是「自定义」（"custom"）。
 */
export function matchCustomerPreset(
  visibleOptionalColumns: readonly string[],
  presets: readonly CustomerPresetOption[],
  defaultOptionalColumns: readonly string[] = [],
): CustomerPresetActive {
  const currentSig = columnsSignature(normalizeColumns(visibleOptionalColumns));
  for (const preset of presets) {
    if (preset.unavailable) continue;
    if (columnsSignature(normalizeColumns(preset.columns)) === currentSig) {
      return preset.key;
    }
  }
  const defaultSig = columnsSignature(normalizeColumns(defaultOptionalColumns));
  if (currentSig === defaultSig) return null;
  return "custom";
}

export function CustomerPresets({
  presets,
  availableOptionalColumns,
  active,
  onApply,
  disabled = false,
  label = "列组合",
  showLabel = false,
  customLabel = "自定义",
  customTitle = "已手动调整可选列，点左侧组合可切换",
  className,
}: CustomerPresetsProps) {
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const visiblePresets = useMemo(
    () => distinctCustomerPresets(presets, availableOptionalColumns),
    [presets, availableOptionalColumns],
  );

  const hasInteractivePreset = visiblePresets.some((item) => !item.unavailable);
  if (visiblePresets.length === 0) return null;

  const isCustom = active === "custom" && hasInteractivePreset;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const enabledIndices = visiblePresets
      .map((item, idx) => (!disabled && !item.unavailable ? idx : -1))
      .filter((idx) => idx >= 0);
    if (enabledIndices.length < 2) return;

    const currentEl = document.activeElement;
    const currentIndex = buttonRefs.current.findIndex((el) => el === currentEl);
    const pos = enabledIndices.indexOf(currentIndex);
    if (pos < 0) return;

    let nextPos = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextPos = (pos + 1) % enabledIndices.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextPos = (pos - 1 + enabledIndices.length) % enabledIndices.length;
    } else if (event.key === "Home") {
      nextPos = 0;
    } else if (event.key === "End") {
      nextPos = enabledIndices.length - 1;
    }
    if (nextPos < 0) return;

    event.preventDefault();
    const targetIdx = enabledIndices[nextPos];
    buttonRefs.current[targetIdx]?.focus();
  };

  return (
    <div className={className ? `m1-presets ${className}` : "m1-presets"}>
      {showLabel && (
        <span className="m1-presets-label" aria-hidden="true">
          {label}
        </span>
      )}
      <div
        className="m1-presets-track"
        role="group"
        aria-label={label}
        onKeyDown={handleKeyDown}
      >
        {visiblePresets.map((preset, index) => {
          const isUnavailable = Boolean(preset.unavailable);
          const isSelected = !isUnavailable && active === preset.key;
          const isButtonDisabled = disabled || isUnavailable;
          const badge = preset.unavailableLabel ?? "暂未开放";
          const title = preset.title ?? (isUnavailable ? `${preset.label}列${badge}` : undefined);

          return (
            <button
              key={preset.key}
              ref={(node) => {
                buttonRefs.current[index] = node;
              }}
              type="button"
              className="m1-preset-btn"
              aria-pressed={isSelected}
              disabled={isButtonDisabled}
              title={title}
              onClick={() => {
                if (!isButtonDisabled) onApply(preset);
              }}
            >
              <span>{preset.label}</span>
              {isUnavailable && <span className="m1-preset-soon">{badge}</span>}
            </button>
          );
        })}
      </div>
      {isCustom && (
        <span className="m1-presets-custom" role="status" title={customTitle}>
          <SlidersHorizontal size={12} strokeWidth={2.1} aria-hidden="true" />
          <span>{customLabel}</span>
        </span>
      )}
    </div>
  );
}

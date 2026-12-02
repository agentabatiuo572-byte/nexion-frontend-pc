"use client";
/**
 * 超级管理员导出的「完整 / 脱敏」选择（OP-121、TX-30、CP-59）。和 C1 用户名单导出框是一家人：
 * 单选组（fieldset + legend，先「脱敏」后「完整」，每次新开默认完整），选完整时下面一行橙黄提醒；
 * 要了完整、文件却不是完整的，成功提示之后留一条提示，点「知道了」收起（OP-81、ST-57）。
 * 只管样子：能不能选、当前选择、请求和回执都由各页已有的变量给。
 */
import { useSyncExternalStore, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { Button, Notice, StatusTag } from "@/app/components/rd";
import "./export-masking-choice.css";

/** 确认框的事实块在打开时就定下了：随选择变的那一行和单选组读同一份选择。onChange 接各页已有的 setter。 */
export type MaskingChoice = { get: () => boolean; set: (masked: boolean) => void; subscribe: (listener: () => void) => () => void;
  /** 结果未知后框里只能按原操作重试：当时的选择只读（OP-94）；确定没成功、记录清掉后再放开。 */
  locked: () => boolean; setLocked: (locked: boolean) => void };

export function createMaskingChoice(onChange?: (masked: boolean) => void): MaskingChoice {
  let masked = false;
  let locked = false;
  const listeners = new Set<() => void>();
  return {
    get: () => masked,
    set: (next) => {
      if (next === masked || locked) return;
      masked = next;
      onChange?.(next);
      listeners.forEach((listener) => listener());
    },
    locked: () => locked,
    setLocked: (next) => {
      if (next === locked) return;
      locked = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

function useMasked(choice: MaskingChoice) {
  return useSyncExternalStore(choice.subscribe, choice.get, choice.get);
}

/** 事实行里随选择变的那句。 */
export function MaskingText({ choice, full, masked }: { choice: MaskingChoice; full: ReactNode; masked: ReactNode }) {
  return <>{useMasked(choice) ? masked : full}</>;
}

export const FULL_EXPORT_WARNING = "文件含用户隐私，注意保管，不要外传。";
/** 客服工作台导出的是客户：客服域叫「客户」（TX-03），只这一处换说法。 */
export const M1_FULL_EXPORT_WARNING = "文件含客户隐私，注意保管，不要外传。";

/** 申请脱敏、系统给了完整、文件没交付：客服工作台导出记录、抽屉头和导出结果同一个标签（警示色加警示图标，DT-14）。 */
export const MASKING_CONFLICT_TAG = <StatusTag tone="warn" icon={TriangleAlert}>模式不符</StatusTag>;

/** 受控的单选组：legend 写会变成完整值的那几列。 */
export function ExportMaskingRadios({ name, legend, masked, onChange, disabled, warning = FULL_EXPORT_WARNING }: {
  name: string; legend: ReactNode; masked: boolean; onChange: (masked: boolean) => void; disabled?: boolean; warning?: string;
}) {
  const note = `${name}-full-note`;
  return (
    <fieldset className="rd-check-group export-masking-choice">
      <legend>{legend}</legend>
      <div className="rd-check-grid">
        <div className="rd-check-item">
          <input type="radio" className="rd-check" id={`${name}-masked`} name={name} checked={masked} disabled={disabled} onChange={() => onChange(true)} />
          <label htmlFor={`${name}-masked`}>脱敏</label>
        </div>
        <div className="rd-check-item">
          <input type="radio" className="rd-check" id={`${name}-full`} name={name} checked={!masked} disabled={disabled}
            aria-describedby={masked ? undefined : note} onChange={() => onChange(false)} />
          <label htmlFor={`${name}-full`}>完整</label>
        </div>
      </div>
      {/* 选了完整的后果跟在这一组下面，橙黄带图标（VS-103、VS-107）；哪几列是完整值已写在事实和 legend 里。 */}
      {!masked && <p id={note} className="export-masking-warn"><TriangleAlert size={14} aria-hidden />{warning}</p>}
    </fieldset>
  );
}

/** 读 createMaskingChoice 那份选择的单选组（确认框打开时就定下的页面用）。 */
export function ExportMaskingChoiceField({ choice, name, legend }: { choice: MaskingChoice; name: string; legend: ReactNode }) {
  const locked = useSyncExternalStore(choice.subscribe, choice.locked, choice.locked);
  return <ExportMaskingRadios name={name} legend={legend} masked={useMasked(choice)} onChange={choice.set} disabled={locked} />;
}

/** 任务记录、回执里的实际模式；没有就写「—」，不猜（ST-45）。 */
export const maskingLabel = (masking: string | undefined) => masking === "NONE" ? "完整" : masking === "MASKED" ? "脱敏" : "—";

/** 回退提示的两句话：确认是脱敏时说「仍是脱敏」，没回报时只说没确认。 */
export function maskingFallbackCopy(what: string, columns: string, confirmedMasked: boolean) {
  return confirmedMasked
    ? { title: `这次导出的仍是脱敏${what}`, text: `系统还不支持导出完整${columns}。` }
    : { title: `这次导出的${what}没确认是不是完整的`, text: `系统没有回报${columns}是不是完整的，打开文件核对。` };
}

/**
 * 要了完整，回来的却不是完整文件：实际是脱敏时说「仍是脱敏」；系统没回报模式时只说没确认，不猜（OP-83、PRD 通则「核对实际结果」）。
 * what 写这份文件叫什么（「操作记录」「账单」），columns 写哪几列没给完整值。
 */
export function ExportMaskingFallbackNotice({ what, columns, confirmedMasked, onDismiss }: {
  what: string; columns: string; confirmedMasked: boolean; onDismiss: () => void;
}) {
  const copy = maskingFallbackCopy(what, columns, confirmedMasked);
  return <Notice tone="warn" title={copy.title} action={<Button size="sm" onClick={onDismiss}>知道了</Button>}>{copy.text}</Notice>;
}

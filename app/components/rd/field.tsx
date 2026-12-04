/**
 * 表单字段（CP-52、CP-59）。错误写在字段下方。
 * 弹窗和抽屉里，要填的字段名比只读标签强一档（正文字号、500、主文字色），因为人要在这里动手；
 * 范围、字数传 hint，跟在字段名后面，最弱，只写这一处；输入内容亮，占位弱（VS-104、VS-105）。
 * 说明分两种放法：修改框和抽屉里填写时要看的「怎么填」传 help，写在控件下面；页面上常驻表单的「这是什么、改了会怎样」
 * 传 explain，收进标签旁的提示图标（DP-06）。
 *
 * <Field label="操作理由" required hint="至少 8 字" error={reasonError}>…</Field>
 * <Field label="注入金额" required help="单位 USDT，最多两位小数" error={amountError}>
 *   {(control) => <Input {...control} value={amount} onChange={…} />}
 * </Field>
 * <Check label="计入创世节点收益" explain="每日收益算进到期金额" checked={on} onChange={…} />
 * <Check label="本条设为强提醒" explain="…" explainSide="top" explainAlign="start" … />   问号气泡要朝上开时才传（输入框上方的勾选，不盖住正在写的字）；不传时和以前一样
 * <CheckGroup legend="计入哪些应付款" summary="9/9 开启"><Check … /><Check … /></CheckGroup>
 * <RadioGroup legend="如果这张券已经用过" required value={choice} onChange={setChoice} items={[{ value: "true", label: "扣回" }, { value: "false", label: "不扣回" }]} />
 *
 * - 提交业务操作时填的二选一、三选一用 RadioGroup（fieldset + legend + 原生单选，CP-59）；筛一张表、切时间窗、页签仍用 Segments。
 * - 值合法但要人留意的一句用 FieldWarning：橙黄、带三角图标（VS-103、VS-107），不挡提交。
 * - Field 把 id、aria-describedby、aria-invalid 交给控件：render 函数收到这三项，直接放的 rd 控件（Select、Input、Textarea、NumberInput）自动接上。
 * - 说明按 DP-31 写：基础档一句话不超过 25 字，加强档再写怎么填和改了会怎样。
 */
import { cloneElement, isValidElement, useId, type FocusEvent, type InputHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { Checkbox } from "./checkbox";
import { Explain } from "./explain";

export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
}

export function Field({ id: fixedId, label, hint, help, explain, error, required, children }: {
  /** 调用方已有的控件 id（比如按 id 记失焦的表单）；不传自动生成。 */
  id?: string;
  label: ReactNode;
  /** 范围、字数这类约束，跟在字段名后面，只写这一处。 */
  hint?: ReactNode;
  help?: ReactNode;
  explain?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  children: ReactNode | ((control: FieldControlProps) => ReactNode);
}) {
  const autoId = useId();
  const id = fixedId ?? autoId;
  const described = [help || explain ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  const control: FieldControlProps = { id, "aria-describedby": described, "aria-invalid": error ? true : undefined };
  return (
    <div className="rd-form-field">
      <label className="rd-form-label" htmlFor={id}>{label}{required && <span className="rd-form-required" aria-hidden>*</span>}{explain && <Explain label={`${typeof label === "string" ? label : "这一项"}的说明`} content={explain} side="top" align="start" />}{hint && <span className="rd-form-hint">{hint}</span>}</label>
      {typeof children === "function" ? children(control)
        : isValidElement(children) && typeof children.type !== "string" ? cloneElement(children as ReactElement<FieldControlProps>, control) : children}
      {help ? <div id={`${id}-help`} className="rd-form-help">{help}</div> : explain && <span id={`${id}-help`} className="rd-sr-only">{explain}</span>}
      {error && <div id={`${id}-error`} className="rd-form-error" role="alert">{error}</div>}
    </div>
  );
}

export function Check({ label, help, explain, explainSide, explainAlign, id: fixedId, ...input }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: ReactNode; help?: ReactNode; explain?: ReactNode; explainSide?: "top" | "bottom" | "right" | "left"; explainAlign?: "start" | "center" | "end" }) {
  const autoId = useId();
  const id = fixedId ?? autoId;
  return (
    <div className="rd-check-item">
      <Checkbox {...input} id={id} aria-describedby={help || explain ? `${id}-help` : undefined} />
      <label htmlFor={id}>{label}{explain && <Explain label={`${typeof label === "string" ? label : "这一项"}的说明`} content={explain} side={explainSide} align={explainAlign} />}</label>
      {help ? <div id={`${id}-help`} className="rd-form-help">{help}</div> : explain && <span id={`${id}-help`} className="rd-sr-only">{explain}</span>}
    </div>
  );
}

export function CheckGroup({ legend, summary, help, explain, children }: { legend: ReactNode; summary?: ReactNode; help?: ReactNode; explain?: ReactNode; children: ReactNode }) {
  return (
    <fieldset className="rd-check-group">
      <legend>{legend}{explain && <Explain label={`${typeof legend === "string" ? legend : "这一组"}的说明`} content={explain} />}{summary && <span className="rd-check-summary">{summary}</span>}</legend>
      {help && <div className="rd-form-help">{help}</div>}
      <div className="rd-check-grid">{children}</div>
    </fieldset>
  );
}

/** 值合法但要人留意的一句（比如超过建议上限、选了要多付钱的一项）：橙黄带图标，不挡提交。 */
export function FieldWarning({ id, children }: { id?: string; children: ReactNode }) {
  return <p id={id} role="status" className="rd-field-warning"><TriangleAlert size={14} aria-hidden />{children}</p>;
}

/**
 * 提交业务操作时的单选（CP-59）：字段名是 legend，选项挨着排成一行；没选时一项都不勾（mustChoose 的场景）。
 * 选项的 id 自己生成，不和表单按 id 记失焦的规则撞；离开整组时才调 onLeave，在组里换选项不算离开。
 * children 放选项下面的 FieldWarning。
 */
export function RadioGroup({ name, legend, value, items, onChange, onLeave, required, hint, explain, help, error, disabled, children }: {
  /** 同一组单选共用的 name；表单里传字段 id。 */
  name: string;
  legend: ReactNode;
  value: string;
  items: { value: string; label: ReactNode; disabled?: boolean }[];
  onChange: (value: string) => void;
  onLeave?: () => void;
  required?: boolean;
  hint?: ReactNode;
  explain?: ReactNode;
  help?: ReactNode;
  error?: ReactNode;
  disabled?: boolean;
  children?: ReactNode;
}) {
  const id = useId();
  const described = [help || explain ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  const leave = (event: FocusEvent<HTMLFieldSetElement>) => {
    if (onLeave && !(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) onLeave();
  };
  return (
    <fieldset className="rd-radio-group" aria-describedby={described} onBlur={leave}>
      <legend className="rd-form-label">{legend}{required && <span className="rd-form-required" aria-hidden>*</span>}{explain && <Explain label={`${typeof legend === "string" ? legend : "这一项"}的说明`} content={explain} side="top" align="start" />}{hint && <span className="rd-form-hint">{hint}</span>}</legend>
      <div className="rd-radio-options">
        {items.map((item) => (
          <div key={item.value} className="rd-check-item">
            <input type="radio" className="rd-check" id={`${id}-${item.value}`} name={name} value={item.value} checked={value === item.value}
              disabled={disabled || item.disabled} required={required} aria-invalid={error ? true : undefined} onChange={() => onChange(item.value)} />
            <label htmlFor={`${id}-${item.value}`}>{item.label}</label>
          </div>
        ))}
      </div>
      {children}
      {help ? <div id={`${id}-help`} className="rd-form-help">{help}</div> : explain && <span id={`${id}-help`} className="rd-sr-only">{explain}</span>}
      {error && <div id={`${id}-error`} className="rd-form-error" role="alert">{error}</div>}
    </fieldset>
  );
}

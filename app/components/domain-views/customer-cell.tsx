"use client";

/**
 * 客户身份（PRD customer-phone 第 4、5 条，B254）：C1、D1、D2、E4 的用户列和抽屉里的手机号，后续 C2、C3、C5、E5、K1 也用它。
 *
 * - 用户格两行：第一行昵称（没有写弱化的「—」，TX-31），第二行用户编码、等宽（PRD 第 4 条，2026-12-15 改，TX-28）。
 *   悬停和键盘聚焦看手机号：有权限且有完整号写完整号，否则写脱敏号，没有可显示的手机号时写明（ST-04），不加复制（TX-29）。
 * - 能进用户详情时整格是一个链接（一个 Tab 停靠点），点昵称或用户编码都进；不能进时格子本身能 Tab 聚焦看手机号。
 *   能不能进由页面按原来的可达判断传 href（ST-58、CP-30），组件不判断。
 * - 显示哪一种号码由 lib/admin/customer-phone.ts 的 customerIdentityDisplay 决定，能力在本会话只读一次（useCustomerPhoneAccess）。
 */
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { Button, FilterField, IconTip, Input } from "@/app/components/rd";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { customerFilterMode, customerIdentityDisplay, type CustomerPhoneFields, type CustomerPhoneList } from "@/lib/admin/customer-phone";
import { useCustomerPhoneAccess } from "@/lib/admin/customer-phone-access";
import "./customer-cell.css";

export type CustomerRow = CustomerPhoneFields & { nickname?: string | null; userId?: string | number | null; userNo?: string | null };

/** PRD 第 6 条新增的两句提示（v3）。lib 里还没有，先放这里；接逻辑时由查询处理按情况选用。 */
export const CUSTOMER_PHONE_LIST_UNSUPPORTED = "这张表暂不支持按手机号查，请用用户编码查";
export const CUSTOMER_PHONE_ACCESS_FAILED = "没读到手机号查询权限，请重试；现在可以先用用户编码查";

const nickOf = (row: CustomerRow) => row.nickname?.trim() ? operatorNicknameText(row.nickname.trim()) : undefined;

export function useCustomerIdentity(row: CustomerRow) {
  const { access } = useCustomerPhoneAccess();
  return { ...customerIdentityDisplay(row, access), nick: nickOf(row) };
}

/** 列表用户格。lead 放在两行左边（D1 的头像）。onActivate 用于抽屉内通过回调打开客户资料；onNavigate 用于链接点击时收起外层抽屉。 */
export function CustomerCell({ row, href, lead, onActivate, onNavigate }: { row: CustomerRow; href?: string; lead?: ReactNode; onActivate?: () => void; onNavigate?: () => void }) {
  const id = useCustomerIdentity(row);
  const phone = id.kind === "full" || id.kind === "masked" ? id.value : undefined;
  // 旧后端没给手机号字段时不说「没有手机号」，只是不出提示。
  const phoneText = phone ? <>手机号 <span data-mono="">{phone}</span></> : id.hasPhoneFields ? "没有可显示的手机号" : undefined;
  const text = (
    <span className="rd-cell cust-cell-text">
      <span className={id.nick ? "rd-cell-main cust-cell-nick" : "rd-cell-main"}>{id.nick ?? <span className="cust-none">—</span>}</span>
      <span className="rd-cell-sub" data-mono="">{id.userNo ?? "—"}</span>
      {phone && <span className="rd-sr-only">，手机号 {phone}</span>}
    </span>
  );
  const face = onActivate
    ? <button type="button" className="cust-cell-face cust-cell-btn" data-link="" onClick={onActivate}>{text}</button>
    : href
      ? <Link className="cust-cell-face" data-link="" href={href} prefetch={false} onClick={onNavigate}>{text}</Link>
      : <span className="cust-cell-face" tabIndex={phoneText ? 0 : undefined}>{text}</span>;
  const tipped = phoneText
    ? <IconTip label={<span className="cust-tip">{id.nick && <span className="cust-tip-nick">{id.nick}</span>}<span>{phoneText}</span></span>}>{face}</IconTip>
    : face;
  return <span className="cust-cell">{lead}{tipped}</span>;
}

/** 抽屉和确认框里一行写用户：昵称 手机号 · 用户编码（PRD 第 5 条：确认框照旧写用户编码，加手机号），号码和编码等宽（TX-28）。
 *  三项各自成段、整段换行，换到行首的「·」被裁掉，行首行尾都不留孤立的点（VS-105）；三项都没有写「—」（TX-31）。 */
export function CustomerText({ row }: { row: CustomerRow }) {
  const id = useCustomerIdentity(row);
  const phone = id.kind === "full" || id.kind === "masked" ? id.value : undefined;
  if (!id.nick && !phone && !id.userNo) return <span className="cust-none">—</span>;
  return <span className="cust-text">
    {id.nick && <span>{id.nick}</span>}
    {phone && <span data-mono="">{phone}</span>}
    {id.userNo && <span className={phone ? "cust-text-dot" : undefined} data-mono="">{id.userNo}</span>}
  </span>;
}

/** 详情和抽屉里的「手机号」一项：完整号或脱敏号，没有写「—」（TX-31）。 */
export function CustomerPhone({ row }: { row: CustomerRow }) {
  const id = useCustomerIdentity(row);
  return id.kind === "full" || id.kind === "masked" ? <span className="cust-num" data-mono="">{id.value}</span> : <span className="cust-none">—</span>;
}

/** 新条件「手机号 / 用户编码」输入框（PRD 第 6、7、8 条）。条件模式为 none 时不出现；只能按用户编码查时标签写「用户编码」。
 *  value / onChange 接页面的草稿；回车和「查询」走所在 FilterBar 的 onSubmit。 */
/** reveal：刷新后手机号条件没保留（lostOnEntry）、字段又在「更多筛选」里时传 true，进页面展开一次「更多筛选」，让人看到要重输的地方。 */
export function CustomerFilterField({ list, value, onChange, id, invalid, inMore, onSubmit, reveal }: { list: CustomerPhoneList; value: string; onChange: (value: string) => void; id?: string; invalid?: boolean; inMore?: boolean; onSubmit?: () => void; reveal?: boolean }) {
  const { access } = useCustomerPhoneAccess();
  const mode = customerFilterMode(access, list);
  const ref = useRef<HTMLInputElement>(null);
  const revealed = useRef(false);
  useEffect(() => {
    // rd 的 FilterBar 没有从外面展开「更多筛选」的口子，点它自己的按钮，展开收起照旧由按钮管。
    if (!reveal || revealed.current) return;
    const panel = ref.current?.closest<HTMLElement>(".rd-filter-more");
    if (!panel) return;
    revealed.current = true;
    if (panel.hidden) panel.closest("form")?.querySelector<HTMLButtonElement>(`[aria-controls="${CSS.escape(panel.id)}"]`)?.click();
  }, [reveal, mode]);
  if (mode === "none") return null;
  const phone = mode === "phone-or-user-code";
  const label = phone ? "手机号 / 用户编码" : "用户编码";
  // 主条里靠占位符认出（同其他检索框）；放进「更多筛选」时和那里的条件一样写标签。
  return (
    <FilterField label={inMore ? label : undefined}>
      <Input ref={ref} data-search id={id} className={inMore ? undefined : "cust-filter-input"} aria-label={inMore ? undefined : label} aria-invalid={invalid || undefined} inputMode={phone ? "tel" : undefined}
        placeholder={inMore ? (phone ? "如 +84 912345678 或 U00001234" : "如 U00001234") : phone ? "手机号 / 用户编码" : "用户编码，如 U00001234"} value={value} onChange={(event) => onChange(event.target.value)}
        onKeyDown={onSubmit ? (event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onSubmit();
        } : undefined} />
    </FilterField>
  );
}

/** 筛选条 notice 位置：页面原有的一句和客户条件那句上下排（ST-19）；两句都没有时不占这一行（FilterBar 按有没有 notice 排「条件未应用」）。 */
export function withCustomerNotice(notice: ReactNode, reason: ReactNode): ReactNode {
  if (!reason) return notice || undefined;
  const customer = <CustomerFilterNotice reason={reason} />;
  return notice ? <>{notice}<br />{customer}</> : customer;
}

/** 条件不能查时写在筛选条 notice 里的那句（ST-19）。能力读取失败时句末给「重试」，只重读能力（PRD 第 6 条）。 */
export function CustomerFilterNotice({ reason }: { reason: ReactNode }) {
  const { access, retry } = useCustomerPhoneAccess();
  return <span className="cust-notice">{reason}{access?.status === "failed" && <Button size="sm" onClick={retry}>重试</Button>}</span>;
}

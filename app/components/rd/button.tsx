"use client";

/**
 * Button、IconButton（CP-28、CP-29）。
 *
 * <Button variant="primary" loading={busy} loadingText="提交中…" onClick={submit}>确认提交</Button>
 * <Button disabledReason="读取失败，刷新后再试" onClick={...}>放行</Button>
 * <IconButton aria-label="关闭详情" onClick={close}><X size={16} /></IconButton>
 *
 * - type 默认 button；id、aria-*、data-*、ref、事件全部透传到 <button>，文字原样渲染。
 * - loading 期间点击无效、aria-busy、宽度不变（CP-06）。没传 loadingText 时显示转圈，看得出点击已接收。
 * - IconButton 只有图标，aria-label 同时是悬停和聚焦时的提示。
 * - disabledReason 让按钮不可点但仍可聚焦，悬停和聚焦都能看到原因，读屏也读得到（DP-42）。
 *   没有原因的场景才用原生 disabled。onBlockedClick 是这时点一下要做的事，比如把字段错误亮出来。
 * - 调用方传 aria-disabled（true）时同样不可点、仍可聚焦、读屏读出不可用，按钮节点不换：
 *   状态来回切的地方（分页条加载中、到首页末页）用它，原生 disabled 一按下焦点就掉到页面上，disabledReason 切换时会多包一层提示、换节点（BUG-746）。
 * - 弹窗和抽屉的底栏（TipSide side="left"）里，原因气泡朝左开：按钮贴着右下角，朝上开会盖住上面理由框的字数
 *   （Ant Design Tooltip 的 placement="left"）。气泡放在这一组按钮左边的空白处，不盖住旁边的「取消」；放不下时照常翻边。
 * - 贴着窗口右边、朝上开的（抽屉底栏里旁边有别的按钮时）传 TipSide align="end"，气泡和按钮右边对齐（placement="topRight"）。
 *   气泡离窗口边至少留 12px，不贴边。
 */
import { createContext, forwardRef, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import * as Tooltip from "@radix-ui/react-tooltip";

/** danger 是最终确认的实心红；danger-outline 是抽屉里和主按钮并排的危险入口，描边红字，一屏只有一个实心按钮（VS-25）。 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "danger-outline";

interface CommonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  loading?: boolean;
  disabledReason?: ReactNode;
  onBlockedClick?: () => void;
  /** 保持提示容器常驻挂载，使按钮在可用与禁用之间切换时不卸载节点、不丢键盘焦点（FilterBar 清除、Pager 跳转）。 */
  stableReason?: boolean;
}

type TipPlacement = "top" | "left";
const TipSideContext = createContext<{ side: TipPlacement; align?: "center" | "end" }>({ side: "top" });

/** 这一块里的按钮提示朝哪边开。弹窗和抽屉的底栏传 left；align="end" 时和按钮右边对齐。 */
export function TipSide({ side, align, children }: { side: TipPlacement; align?: "center" | "end"; children: ReactNode }) {
  return <TipSideContext.Provider value={{ side, align }}>{children}</TipSideContext.Provider>;
}

/** 不是 rd 按钮的可点元素（正文里的 rd-link）暂时不能点时，用它挂原因：悬停和键盘聚焦都看得到（DP-42）。一直包着，原因来去不换节点（BUG-746）。 */
export function WithReason({ reason, children }: { reason?: ReactNode; children: ReactNode }) {
  const { side, align } = useContext(TipSideContext);
  const trigger = useRef<HTMLButtonElement>(null);
  // 键盘 Tab 打开的提示不接指针：盖住旁边的按钮时，鼠标点下去落在按钮上，一次点中（BUG-885、AD-043），提示照样留到焦点离开或按 Esc。
  // 指针移到这个按钮上就按悬停算，提示可以移上去不消失（WCAG 1.4.13）。鼠标点按钮带来的聚焦不算键盘。
  const [viaKeyboard, setViaKeyboard] = useState(false);
  const [open, setOpen] = useState(false);
  // 已经悬停打开的提示，再 Tab 到这个按钮时仍按悬停算，指针还能停在提示上。
  const tipOpen = useRef(false);
  // 底栏里朝左开时，气泡放在这一组按钮左边的空白处，不盖住紧挨着的「取消」。
  // 这一组按渲染出来的按钮算：同一行、和左边那个按钮相隔不到 24px 的连成一组；偏移是本按钮到组左边的距离。
  const [groupOffset, setGroupOffset] = useState(0);
  const active = Boolean(reason);
  useEffect(() => {
    if (!active) {
      setOpen(false);
      tipOpen.current = false;
    }
  }, [active]);
  const measureGroup = (nextOpen: boolean) => {
    const self = trigger.current;
    const foot = self?.closest(".rd-modal-foot, .rd-drawer-foot");
    if (!nextOpen || side !== "left" || !self || !foot) return;
    const own = self.getBoundingClientRect();
    const row = [...foot.querySelectorAll("button")].map((b) => b.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.top < own.bottom && r.bottom > own.top && r.right <= own.left).sort((a, b) => b.right - a.right);
    let left = own.left;
    for (const r of row) { if (left - r.right > 24) break; left = Math.min(left, r.left); }
    setGroupOffset(own.left - left);
  };
  return (
    <Tooltip.Provider delayDuration={100}>
      <Tooltip.Root
        open={active && open}
        onOpenChange={(nextOpen) => {
          const shown = active && nextOpen;
          setOpen(shown);
          tipOpen.current = shown;
          measureGroup(shown);
        }}
      >
        <Tooltip.Trigger asChild ref={trigger} onFocus={(event) => { if (!tipOpen.current) setViaKeyboard(event.currentTarget.matches(":focus-visible")); }}
          onPointerMove={(event) => { if (event.pointerType !== "touch") setViaKeyboard(false); }}>{children}</Tooltip.Trigger>
        {active && (
          <Tooltip.Portal>
            <Tooltip.Content className="rd-tip" data-keyboard={viaKeyboard ? "" : undefined} side={side} align={align} sideOffset={side === "left" ? 8 + groupOffset : 6} collisionPadding={12}>{reason}</Tooltip.Content>
          </Tooltip.Portal>
        )}
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

function blockedProps(props: CommonProps, reasonId: string) {
  const { loading, disabledReason, onBlockedClick, stableReason: _stableReason, onClick, disabled, "aria-disabled": ariaDisabled, ...rest } = props;
  const blocked = Boolean(loading || disabledReason || ariaDisabled === true || ariaDisabled === "true");
  return {
    ...rest,
    type: rest.type ?? ("button" as const),
    disabled: disabled && !disabledReason,
    "aria-busy": loading || undefined,
    "aria-disabled": blocked || undefined,
    "aria-describedby": disabledReason
      ? (rest["aria-describedby"] ? `${reasonId} ${rest["aria-describedby"]}` : reasonId)
      : rest["aria-describedby"],
    onClick: blocked ? (event: React.MouseEvent<HTMLButtonElement>) => { event.preventDefault(); onBlockedClick?.(); } : onClick,
  };
}

export const Button = forwardRef<HTMLButtonElement, CommonProps & {
  variant?: ButtonVariant;
  size?: "md" | "sm";
  loadingText?: ReactNode;
  icon?: ReactNode;
}>(function Button({ variant = "secondary", size = "md", loadingText, icon, className, children, ...props }, ref) {
  const reasonId = useId();
  const button = (
    <button ref={ref} {...blockedProps(props, reasonId)} className={className ? `rd-btn ${className}` : "rd-btn"} data-variant={variant} data-size={size}>
      <span className="rd-btn-face" data-hidden={props.loading ? "" : undefined}>{icon}{children}</span>
      {props.loading && <span className="rd-btn-face">{loadingText ?? <><Loader2 size={14} className="rd-spin" aria-hidden /><span className="rd-sr-only">{children}</span></>}</span>}
      {/* 提示气泡只在打开时挂到页面上；读屏的描述指向这个常在的隐藏节点，不悬停也读得到原因（DP-42）。 */}
      {props.disabledReason && <span id={reasonId} hidden>{props.disabledReason}</span>}
    </button>
  );
  return props.disabledReason || props.stableReason ? <WithReason reason={props.disabledReason}>{button}</WithReason> : button;
});

/** 只有图标的按钮：悬停和聚焦时写它是什么。 */
export function IconTip({ label, children }: { label: ReactNode; children: ReactNode }) {
  return <WithReason reason={label}>{children}</WithReason>;
}

export const IconButton = forwardRef<HTMLButtonElement, CommonProps & { "aria-label": string }>(function IconButton({ className, children, ...props }, ref) {
  const reasonId = useId();
  const button = (
    <button ref={ref} {...blockedProps(props, reasonId)} className={className ? `rd-iconbtn ${className}` : "rd-iconbtn"}>
      {props.loading ? <Loader2 size={16} className="rd-spin" aria-hidden /> : children}
      {props.disabledReason && <span id={reasonId} hidden>{props.disabledReason}</span>}
    </button>
  );
  return <WithReason reason={props.disabledReason ?? props["aria-label"]}>{button}</WithReason>;
});

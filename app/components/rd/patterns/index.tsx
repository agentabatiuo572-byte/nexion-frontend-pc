"use client";

import type { CSSProperties, ReactNode } from "react";

export type SemanticSlot = "1" | "2" | "3" | "4" | "ok" | "warn" | "danger" | "other";

/** 8px 语义色点：替代传统 28px 高饱和泥巴实底图标方块（DESIGN-CORE v2）。 */
export function RdSemanticDot({ slot = "other", className = "" }: { slot?: SemanticSlot; className?: string }) {
  return <span className={`rd-sdot ${className}`.trim()} data-slot={slot} aria-hidden="true" />;
}

/**
 * 格式化主金额展示（不转浮点，避免精度丢失；严格遵守 <0.01 非零保护与完整原值悬停）。
 */
export function formatDisplayAmount(raw: string | null | undefined, currency: string, signed = false) {
  if (raw === null || raw === undefined || raw === "") {
    return { kind: "empty" as const, intPart: "—", decPart: "", fullTitle: "暂无数据", isZero: true };
  }
  const trimmed = String(raw).trim();
  const neg = trimmed.startsWith("-");
  const unsigned = trimmed.replace(/^[+-]/, "");
  const [rawInt = "0", rawDec = ""] = unsigned.split(".");
  const cleanInt = rawInt.replace(/^0+(?=\d)/, "") || "0";
  const cleanDec = rawDec.replace(/0+$/, "");
  const isZero = cleanInt === "0" && cleanDec === "";

  const intWithCommas = cleanInt.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fullSign = neg ? "-" : signed && !isZero ? "+" : "";
  const fullTitle = `${fullSign}${intWithCommas}${cleanDec ? `.${cleanDec}` : ""} ${currency}`;

  if (isZero) {
    return { kind: "zero" as const, intPart: "0", decPart: "", fullTitle, isZero: true };
  }
  // 非零极小额保护：abs(val) < 0.01 时严禁显示为 0.00
  if (cleanInt === "0" && cleanDec.length >= 2 && Number(cleanDec.slice(0, 2)) === 0) {
    return {
      kind: "tiny" as const,
      intPart: neg ? `大于 -0.01` : `小于 0.01`,
      decPart: "",
      fullTitle,
      isZero: false,
    };
  }
  const padded = (cleanDec + "00").slice(0, 2);
  const roundDigit = cleanDec.length > 2 ? Number(cleanDec[2]) : 0;
  let intBig = BigInt(cleanInt);
  let decNum = Number(padded);
  if (roundDigit >= 5) {
    decNum += 1;
    if (decNum >= 100) {
      decNum = 0;
      intBig += BigInt(1);
    }
  }
  const dispInt = intBig.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const dispDec = `.${String(decNum).padStart(2, "0")}`;
  return {
    kind: "value" as const,
    intPart: `${fullSign}${dispInt}`,
    decPart: dispDec,
    fullTitle,
    isZero: false,
  };
}

/** 现代金融主金额：整数 600 主色领头，小数退至 0.58em 弱色，悬停/读屏完整精确原值。 */
export function RdAmount({
  value,
  currency = "USDT",
  size = "title",
  tone,
  signed = false,
  className = "",
}: {
  value: string | null | undefined;
  currency?: string;
  size?: "key" | "subhero" | "title" | "kpi";
  tone?: "ok" | "danger";
  signed?: boolean;
  className?: string;
}) {
  const fmt = formatDisplayAmount(value, currency, signed);
  return (
    <span
      className={`rd-amount ${className}`.trim()}
      data-size={size}
      data-tone={fmt.isZero ? undefined : tone}
      data-zero={fmt.isZero ? "" : undefined}
      title={fmt.fullTitle}
      aria-label={fmt.fullTitle}
    >
      <span>{fmt.intPart}</span>
      {fmt.decPart ? <span className="rd-amount-dec">{fmt.decPart}</span> : null}
      {fmt.kind !== "empty" && currency ? <span className="rd-amount-unit">{currency}</span> : null}
    </span>
  );
}

/** 全屏唯一抬高焦点面板（浅色柔和投影无重边 / 深色微亮黑曜石面 + 顶部 1px 微光）。 */
export function RdFocalPanel({
  children,
  className = "",
  ariaLabel,
}: {
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <section className={`rd-focal-panel ${className}`.trim()} aria-label={ariaLabel}>
      {children}
    </section>
  );
}

export interface DataStripItem {
  key: string;
  label: ReactNode;
  slot?: SemanticSlot;
  value: ReactNode;
  sub?: ReactNode;
}

/** 1 层紧凑数据带：将多组关联指标收进同一张面板内，用 1px 细分隔线分格，消灭 3×3 等大卡片墙。 */
export function RdDataStrip({
  items,
  ariaLabel,
  className = "",
}: {
  items: DataStripItem[];
  ariaLabel?: string;
  className?: string;
}) {
  const style = { "--rd-strip-cols": Math.max(1, Math.min(items.length, 4)) } as CSSProperties;
  return (
    <section className={`rd-datastrip ${className}`.trim()} style={style} aria-label={ariaLabel}>
      {items.map((item) => (
        <div className="rd-datastrip-cell" key={item.key}>
          <div className="rd-datastrip-label">
            {item.slot ? <RdSemanticDot slot={item.slot} /> : null}
            <span>{item.label}</span>
          </div>
          <div>{item.value}</div>
          {item.sub ? <div className="rd-datastrip-sub">{item.sub}</div> : null}
        </div>
      ))}
    </section>
  );
}

/** 非对称双域 Bento 容器（左 68% 主域 / 右 32% 存量或辅助域，底边齐平）。 */
export function RdBentoDual({
  primary,
  secondary,
  className = "",
}: {
  primary: ReactNode;
  secondary: ReactNode;
  className?: string;
}) {
  return (
    <div className={`rd-bento-dual ${className}`.trim()}>
      <div className="rd-bento-col">{primary}</div>
      <div className="rd-bento-col">{secondary}</div>
    </div>
  );
}

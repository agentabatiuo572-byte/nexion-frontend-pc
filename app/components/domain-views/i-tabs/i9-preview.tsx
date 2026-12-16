"use client";

/**
 * 重要消息弹窗 · App 360px 静帧预览（逐项对齐 App origin/test:
 * src/components/important-notice-card.vue, src/lib/important-notice-theme.ts,
 * src/lib/important-notice-view.ts, src/i18n/important-notice.ts）。
 * 无动效、无点击跳转、只加载当前事件+主题的一张原图徽章；标题按预览语言实测缩字。
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type {
  NoticeContent,
  NoticeEventKey,
  NoticeLanguage,
  NoticeTargetType,
  NoticeText,
  SupportImTool,
} from "@/lib/admin/i9-important-notice-contract";

interface OrbitRing {
  readonly r: number;
  readonly pitch: number;
  readonly roll: number;
  readonly speed: number;
  readonly accent: boolean;
  readonly comets: number;
}

interface NoticePalette {
  readonly level: number;
  readonly accent: string;
  readonly accentLight: string;
  readonly accentLightText: string;
  readonly foil: string;
  readonly foilBgLight: string;
  readonly foilBorderLight: string;
  readonly foilLabelDark: string;
  readonly foilNoteDark: string;
  readonly foilLabelLight: string;
  readonly foilNoteLight: string;
  readonly vGradDark: string;
  readonly vGradLight: string;
  readonly ctaBg: string;
  readonly ctaFg: string;
  readonly ctaShadow: string;
  readonly ctaBgLight: string;
  readonly glowRgb: readonly [number, number, number];
  readonly glow2Rgb: readonly [number, number, number];
  readonly useBrandLightOrbit?: boolean;
  readonly rings: readonly OrbitRing[];
  readonly moteCount: number;
}

interface NoticeVisualMeta {
  readonly category: "celebration" | "funds";
  readonly tier: number;
  readonly badgeKey: string | null;
  readonly fundsEmblem: "paused" | "review" | null;
  readonly topLeft: string;
  readonly topRight: string;
  readonly kicker: string;
  readonly bigGlyph: string;
  readonly bigGlyphOrdinal: boolean;
  readonly palette: NoticePalette;
}

const TIER_CONFIGS: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6 | 7 | 8, NoticePalette & { code: string; statusTag: string; kicker: string }>> = {
  1: {
    level: 1,
    code: "V1",
    statusTag: "TIER 01 VERIFIED",
    kicker: "TIER 01 · ENTRY PRIVILEGE",
    accent: "#B8FF2C",
    accentLight: "#15803D",
    accentLightText: "#116D33",
    foil: "#E8D29E",
    foilBgLight: "linear-gradient(96deg, #F5F0DF 0%, #F7F4EA 54%, #F4EEDB 100%)",
    foilBorderLight: "rgba(176, 144, 72, 0.24)",
    foilLabelDark: "#F6EED8",
    foilNoteDark: "#DCD2BA",
    foilLabelLight: "#2D220E",
    foilNoteLight: "#5A441C",
    vGradDark: "linear-gradient(180deg, #FFFFFF 8%, #DCFA9F 54%, #9EEA12 100%)",
    vGradLight: "linear-gradient(180deg, #09120D 12%, #153121 62%, #1E6B38 100%)",
    ctaBg: "linear-gradient(180deg, #CEFF4E 0%, #B2F520 55%, #9CE50E 100%)",
    ctaFg: "#071005",
    ctaShadow: "rgba(178, 245, 32, 0.30)",
    ctaBgLight: "linear-gradient(180deg, #168640 0%, #137538 56%, #0E5D2C 100%)",
    glowRgb: [184, 255, 44],
    glow2Rgb: [86, 200, 32],
    rings: [
      { r: 84, pitch: 1.08, roll: 0.42, speed: 0.22, accent: true, comets: 1 },
      { r: 72, pitch: 1.24, roll: -0.68, speed: -0.26, accent: false, comets: 0 },
    ],
    moteCount: 16,
  },
  2: {
    level: 2,
    code: "V2",
    statusTag: "TIER 02 VERIFIED",
    kicker: "TIER 02 · ZIRCONIUM STEEL",
    accent: "#38F2D0",
    accentLight: "#0E7490",
    accentLightText: "#0B647D",
    foil: "#B8E6E0",
    foilBgLight: "linear-gradient(96deg, #E8F5F1 0%, #EFF8F4 54%, #E5F4F0 100%)",
    foilBorderLight: "rgba(42, 134, 128, 0.22)",
    foilLabelDark: "#E6F7F5",
    foilNoteDark: "#BDDCD8",
    foilLabelLight: "#0C2926",
    foilNoteLight: "#214D47",
    vGradDark: "linear-gradient(180deg, #FFFFFF 8%, #B2FFF0 52%, #24D8BE 100%)",
    vGradLight: "linear-gradient(180deg, #09181D 10%, #11414D 62%, #0E7490 100%)",
    ctaBg: "linear-gradient(180deg, #6CFFE6 0%, #30EBC9 55%, #16CEAE 100%)",
    ctaFg: "#041614",
    ctaShadow: "rgba(56, 242, 208, 0.30)",
    ctaBgLight: "linear-gradient(180deg, #0F7E9B 0%, #0D6F8A 56%, #09586E 100%)",
    glowRgb: [56, 242, 208],
    glow2Rgb: [56, 189, 248],
    rings: [
      { r: 86, pitch: 1.04, roll: 0.48, speed: 0.26, accent: true, comets: 2 },
      { r: 74, pitch: 1.22, roll: -0.58, speed: -0.30, accent: false, comets: 1 },
    ],
    moteCount: 18,
  },
  3: {
    level: 3,
    code: "V3",
    statusTag: "TIER 03 VERIFIED",
    kicker: "TIER 03 · ROYAL OCTAGON",
    accent: "#28F088",
    accentLight: "#047857",
    accentLightText: "#047050",
    foil: "#BEE8C8",
    foilBgLight: "linear-gradient(96deg, #E9F6EB 0%, #F0F8F0 54%, #E7F5E9 100%)",
    foilBorderLight: "rgba(44, 138, 86, 0.22)",
    foilLabelDark: "#E8F7EC",
    foilNoteDark: "#C2DEC9",
    foilLabelLight: "#0E2A17",
    foilNoteLight: "#235032",
    vGradDark: "linear-gradient(180deg, #F6FFF8 8%, #98FFC8 52%, #1AD978 100%)",
    vGradLight: "linear-gradient(180deg, #071A12 10%, #0E4932 62%, #059669 100%)",
    ctaBg: "linear-gradient(180deg, #62FFAA 0%, #24EA82 55%, #12CC6A 100%)",
    ctaFg: "#04180D",
    ctaShadow: "rgba(40, 240, 136, 0.30)",
    ctaBgLight: "linear-gradient(180deg, #05835F 0%, #047353 56%, #035A41 100%)",
    glowRgb: [40, 240, 136],
    glow2Rgb: [184, 255, 44],
    rings: [
      { r: 89, pitch: 1.02, roll: 0.36, speed: 0.24, accent: true, comets: 2 },
      { r: 78, pitch: 1.24, roll: -0.52, speed: -0.28, accent: false, comets: 1 },
      { r: 68, pitch: 0.78, roll: 0.95, speed: 0.34, accent: true, comets: 0 },
    ],
    moteCount: 22,
  },
  4: {
    level: 4,
    code: "V4",
    statusTag: "TIER 04 · GOLD",
    kicker: "TIER 04 · 18K CHAMPAGNE GOLD",
    accent: "#FFD466",
    accentLight: "#9A6700",
    accentLightText: "#855700",
    foil: "#F2D590",
    foilBgLight: "linear-gradient(96deg, #F8F0DB 0%, #F9F5E7 54%, #F7EFD7 100%)",
    foilBorderLight: "rgba(176, 132, 42, 0.25)",
    foilLabelDark: "#FBF1D7",
    foilNoteDark: "#DFD2B2",
    foilLabelLight: "#2E2108",
    foilNoteLight: "#5E4514",
    vGradDark: "linear-gradient(180deg, #FFFDF5 8%, #FFE8A3 52%, #E5A92E 100%)",
    vGradLight: "linear-gradient(180deg, #241804 10%, #5C3D06 60%, #A16C08 100%)",
    ctaBg: "linear-gradient(180deg, #FFE494 0%, #F2C44D 55%, #DAA428 100%)",
    ctaFg: "#1A1203",
    ctaShadow: "rgba(242, 196, 77, 0.34)",
    ctaBgLight: "linear-gradient(180deg, #9D6900 0%, #8D5D00 56%, #754C00 100%)",
    glowRgb: [255, 212, 102],
    glow2Rgb: [245, 158, 11],
    rings: [
      { r: 90, pitch: 1.06, roll: 0.32, speed: 0.26, accent: true, comets: 2 },
      { r: 80, pitch: 1.24, roll: -0.62, speed: -0.32, accent: false, comets: 1 },
      { r: 70, pitch: 0.84, roll: 1.08, speed: 0.38, accent: true, comets: 1 },
    ],
    moteCount: 24,
  },
  5: {
    level: 5,
    code: "V5",
    statusTag: "TIER 05 · ROSE",
    kicker: "TIER 05 · 18K ROSE TITANIUM",
    accent: "#FFA882",
    accentLight: "#B44A2C",
    accentLightText: "#9E3E22",
    foil: "#F2C0AC",
    foilBgLight: "linear-gradient(96deg, #F8EAE3 0%, #F9F2EC 54%, #F7E8E0 100%)",
    foilBorderLight: "rgba(182, 104, 78, 0.24)",
    foilLabelDark: "#FBECE6",
    foilNoteDark: "#DFC6BC",
    foilLabelLight: "#33170E",
    foilNoteLight: "#633122",
    vGradDark: "linear-gradient(180deg, #FFF7F4 8%, #FFCBB4 52%, #E67E56 100%)",
    vGradLight: "linear-gradient(180deg, #28100A 10%, #6A2A1A 60%, #B44A2C 100%)",
    ctaBg: "linear-gradient(180deg, #FFC6AC 0%, #F49670 55%, #DC744E 100%)",
    ctaFg: "#1F0A05",
    ctaShadow: "rgba(244, 150, 112, 0.34)",
    ctaBgLight: "linear-gradient(180deg, #BF5132 0%, #AE4629 56%, #94391F 100%)",
    glowRgb: [255, 168, 130],
    glow2Rgb: [248, 113, 113],
    rings: [
      { r: 92, pitch: 0.96, roll: 0.44, speed: 0.30, accent: true, comets: 2 },
      { r: 81, pitch: 1.28, roll: -0.46, speed: -0.34, accent: true, comets: 2 },
      { r: 71, pitch: 0.72, roll: 1.15, speed: 0.42, accent: false, comets: 1 },
    ],
    moteCount: 26,
  },
  6: {
    level: 6,
    code: "V6",
    statusTag: "TIER 06 · PRISM",
    kicker: "TIER 06 · DICHROIC RHODIUM",
    accent: "#C894FF",
    accentLight: "#6D28D9",
    accentLightText: "#6D28D9",
    foil: "#DCC6FF",
    foilBgLight: "linear-gradient(96deg, #F2ECFA 0%, #F5F3F9 54%, #F0EAFA 100%)",
    foilBorderLight: "rgba(124, 84, 198, 0.22)",
    foilLabelDark: "#F3EBFF",
    foilNoteDark: "#D2C3EB",
    foilLabelLight: "#20103B",
    foilNoteLight: "#452A70",
    vGradDark: "linear-gradient(180deg, #FAF5FF 8%, #DFBFFF 50%, #9E62F8 100%)",
    vGradLight: "linear-gradient(180deg, #180A2E 10%, #451A8A 62%, #6D28D9 100%)",
    ctaBg: "linear-gradient(180deg, #DEC0FF 0%, #B87EFF 55%, #9554EE 100%)",
    ctaFg: "#140724",
    ctaShadow: "rgba(184, 126, 255, 0.36)",
    ctaBgLight: "linear-gradient(180deg, #7C3AED 0%, #6D28D9 56%, #581EC0 100%)",
    glowRgb: [192, 132, 252],
    glow2Rgb: [96, 165, 250],
    rings: [
      { r: 94, pitch: 1.02, roll: 0.28, speed: 0.28, accent: true, comets: 2 },
      { r: 84, pitch: 1.26, roll: -0.56, speed: -0.35, accent: false, comets: 2 },
      { r: 75, pitch: 0.78, roll: 1.05, speed: 0.42, accent: true, comets: 1 },
      { r: 67, pitch: 1.38, roll: 0.78, speed: -0.46, accent: false, comets: 1 },
    ],
    moteCount: 30,
  },
  7: {
    level: 7,
    code: "V7",
    statusTag: "TIER 07 · PLATINUM",
    kicker: "TIER 07 · 950 PLATINUM ARMILLARY",
    accent: "#8AF2FF",
    accentLight: "#0369A1",
    accentLightText: "#025A8B",
    foil: "#D4EEFA",
    foilBgLight: "linear-gradient(96deg, #EFF7F9 0%, #F4F9F8 54%, #EEF7F9 100%)",
    foilBorderLight: "rgba(56, 128, 172, 0.22)",
    foilLabelDark: "#EAF6FC",
    foilNoteDark: "#C2D8E6",
    foilLabelLight: "#0B2433",
    foilNoteLight: "#1F4961",
    vGradDark: "linear-gradient(180deg, #FFFFFF 6%, #C2F8FF 52%, #52D4F6 100%)",
    vGradLight: "linear-gradient(180deg, #071926 10%, #0C4A6E 60%, #0284C7 100%)",
    ctaBg: "linear-gradient(180deg, #E2FCFF 0%, #8CEEFF 52%, #44D0F4 100%)",
    ctaFg: "#041620",
    ctaShadow: "rgba(138, 242, 255, 0.38)",
    ctaBgLight: "linear-gradient(180deg, #047AB9 0%, #0369A1 56%, #025382 100%)",
    glowRgb: [138, 242, 255],
    glow2Rgb: [184, 255, 110],
    rings: [
      { r: 95, pitch: 0.94, roll: 0.22, speed: 0.30, accent: true, comets: 2 },
      { r: 86, pitch: 1.28, roll: -0.48, speed: -0.36, accent: false, comets: 2 },
      { r: 78, pitch: 0.68, roll: 1.12, speed: 0.44, accent: true, comets: 2 },
      { r: 70, pitch: 1.38, roll: 0.85, speed: -0.48, accent: false, comets: 1 },
    ],
    moteCount: 34,
  },
  8: {
    level: 8,
    code: "V8",
    statusTag: "APEX · V8 SOVEREIGN",
    kicker: "APEX TIER 08 · GRAND COMPLICATION",
    accent: "#FFE066",
    accentLight: "#8A5A00",
    accentLightText: "#805200",
    foil: "#FFE394",
    foilBgLight: "linear-gradient(96deg, #FBF4DC 0%, #FBF7E8 54%, #FCF3D8 100%)",
    foilBorderLight: "rgba(186, 138, 36, 0.28)",
    foilLabelDark: "#FFF5D6",
    foilNoteDark: "#E5D7AE",
    foilLabelLight: "#2E2004",
    foilNoteLight: "#5E430E",
    vGradDark: "linear-gradient(180deg, #FFFFFF 4%, #FFF0B3 42%, #F5B82E 78%, #C4FF4D 100%)",
    vGradLight: "linear-gradient(180deg, #1A1202 8%, #543704 54%, #9E6806 100%)",
    ctaBg: "linear-gradient(135deg, #FFF0A8 0%, #FFD452 46%, #E5A21A 100%)",
    ctaFg: "#140D02",
    ctaShadow: "rgba(255, 212, 82, 0.44)",
    ctaBgLight: "linear-gradient(180deg, #936000 0%, #825400 56%, #694200 100%)",
    glowRgb: [255, 216, 92],
    glow2Rgb: [184, 255, 44],
    rings: [
      { r: 98, pitch: 0.96, roll: 0.18, speed: 0.32, accent: true, comets: 3 },
      { r: 89, pitch: 1.28, roll: -0.45, speed: -0.38, accent: false, comets: 2 },
      { r: 81, pitch: 0.68, roll: 1.06, speed: 0.46, accent: true, comets: 2 },
      { r: 73, pitch: 1.38, roll: 0.78, speed: -0.50, accent: false, comets: 2 },
      { r: 65, pitch: 0.42, roll: -1.18, speed: 0.56, accent: true, comets: 1 },
    ],
    moteCount: 42,
  },
};

const BRAND_PALETTE: NoticePalette = {
  level: 0,
  accent: "#B8FF2C",
  accentLight: "var(--ind-brand)",
  accentLightText: "var(--ind-brand)",
  foil: "#E8D29E",
  foilBgLight: "linear-gradient(96deg, #F6F0DF 0%, #FAF6EA 54%, #F3EBD6 100%)",
  foilBorderLight: "rgba(176, 144, 72, 0.24)",
  foilLabelDark: "#F5EBD2",
  foilNoteDark: "#DCD2BA",
  foilLabelLight: "#2D220E",
  foilNoteLight: "#5A441C",
  vGradDark: "linear-gradient(180deg, #FFFFFF 8%, #DCFA9F 54%, #9EEA12 100%)",
  vGradLight: "linear-gradient(180deg, #0A2FA6 10%, var(--ind-brand) 60%, #4C7BF7 100%)",
  ctaBg: "linear-gradient(180deg, #CEFF4E 0%, #B2F520 55%, #9CE50E 100%)",
  ctaFg: "#071005",
  ctaShadow: "rgba(178, 245, 32, 0.28)",
  ctaBgLight: "linear-gradient(180deg, #2D63F2 0%, var(--ind-brand) 56%, #0A3BC6 100%)",
  glowRgb: [184, 255, 44],
  glow2Rgb: [104, 208, 24],
  useBrandLightOrbit: true,
  rings: [
    { r: 86, pitch: 1.08, roll: 0.42, speed: 0.22, accent: true, comets: 1 },
    { r: 74, pitch: 1.24, roll: -0.68, speed: -0.28, accent: false, comets: 0 },
  ],
  moteCount: 18,
};

const NON_TIER_META: Readonly<Record<"FIRST_PURCHASE" | "FIRST_WITHDRAWAL" | "WITHDRAWAL_FROZEN" | "PURCHASE_REVIEW", NoticeVisualMeta>> = {
  FIRST_PURCHASE: {
    category: "celebration",
    tier: 0,
    badgeKey: "first-purchase",
    fundsEmblem: null,
    topLeft: "UVEL · MILESTONE",
    topRight: "ORDER DELIVERED",
    kicker: "FIRST PURCHASE",
    bigGlyph: "1ST",
    bigGlyphOrdinal: true,
    palette: BRAND_PALETTE,
  },
  FIRST_WITHDRAWAL: {
    category: "celebration",
    tier: 0,
    badgeKey: "first-withdrawal",
    fundsEmblem: null,
    topLeft: "UVEL · MILESTONE",
    topRight: "PAYOUT COMPLETE",
    kicker: "FIRST WITHDRAWAL",
    bigGlyph: "1ST",
    bigGlyphOrdinal: true,
    palette: BRAND_PALETTE,
  },
  WITHDRAWAL_FROZEN: {
    category: "funds",
    tier: 0,
    badgeKey: null,
    fundsEmblem: "paused",
    topLeft: "UVEL · NOTICE",
    topRight: "PAUSED",
    kicker: "WITHDRAWAL STATUS",
    bigGlyph: "",
    bigGlyphOrdinal: false,
    palette: BRAND_PALETTE,
  },
  PURCHASE_REVIEW: {
    category: "funds",
    tier: 0,
    badgeKey: null,
    fundsEmblem: "review",
    topLeft: "UVEL · NOTICE",
    topRight: "IN REVIEW",
    kicker: "PAYMENT STATUS",
    bigGlyph: "",
    bigGlyphOrdinal: false,
    palette: BRAND_PALETTE,
  },
};

const APP_COPY: Record<NoticeLanguage, { advisor: string; rewardNote: string; later: string }> = {
  zh: { advisor: "专属顾问", rewardNote: "专属奖励待领取", later: "稍后" },
  en: { advisor: "Dedicated advisor", rewardNote: "Your reward is waiting", later: "Later" },
  vi: { advisor: "Cố vấn riêng", rewardNote: "Phần thưởng riêng đang chờ bạn", later: "Để sau" },
};

const LIGHT_BRAND_RGB: readonly [number, number, number] = [14, 72, 230];
const MIN_TITLE_PX = 14;
const BASE_TITLE_PX = 19;

function resolveNoticeVisual(eventKey: NoticeEventKey): NoticeVisualMeta {
  const rankMatch = /^VRANK_V([1-8])$/.exec(eventKey);
  if (rankMatch) {
    const num = Number(rankMatch[1]) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
    const cfg = TIER_CONFIGS[num];
    return {
      category: "celebration",
      tier: num,
      badgeKey: `v${num}`,
      fundsEmblem: null,
      topLeft: "UVEL · PRIVILEGE",
      topRight: cfg.statusTag,
      kicker: cfg.kicker,
      bigGlyph: cfg.code,
      bigGlyphOrdinal: false,
      palette: cfg,
    };
  }
  return NON_TIER_META[eventKey as keyof typeof NON_TIER_META] ?? NON_TIER_META.FIRST_PURCHASE;
}

function noticePaletteStyle(palette: NoticePalette): CSSProperties {
  return {
    "--ind-accent": palette.accent,
    "--ind-accent-light": palette.accentLight,
    "--ind-accent-light-text": palette.accentLightText,
    "--ind-foil": palette.foil,
    "--ind-foil-bg-light": palette.foilBgLight,
    "--ind-foil-border-light": palette.foilBorderLight,
    "--ind-foil-label-dark": palette.foilLabelDark,
    "--ind-foil-note-dark": palette.foilNoteDark,
    "--ind-foil-label-light": palette.foilLabelLight,
    "--ind-foil-note-light": palette.foilNoteLight,
    "--ind-v-grad-dark": palette.vGradDark,
    "--ind-v-grad-light": palette.vGradLight,
    "--ind-cta-bg": palette.ctaBg,
    "--ind-cta-fg": palette.ctaFg,
    "--ind-cta-shadow": palette.ctaShadow,
    "--ind-cta-bg-light": palette.ctaBgLight,
  } as CSSProperties;
}

function rot3D(x: number, y: number, z: number, yaw: number, pitch: number, roll: number) {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = x * cy - z * sy;
  const z1 = x * sy + z * cy;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y2 = y * cp - z1 * sp;
  const z2 = y * sp + z1 * cp;
  let x2 = x1;
  let yf = y2;
  if (roll !== 0) {
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const xr = x2 * cr - yf * sr;
    const yr = x2 * sr + yf * cr;
    x2 = xr;
    yf = yr;
  }
  return { x: x2, y: yf, z: z2 };
}

function project3D(pt: { x: number; y: number; z: number }, cx: number, cy: number, scaleMult: number, fov: number) {
  const s = (fov / (fov - pt.z)) * scaleMult;
  return { x: cx + pt.x * s, y: cy + pt.y * s, z: pt.z };
}

interface StaticOrbitElements {
  paths: { d: string; stroke: string; strokeWidth: number }[];
  circles: { cx: number; cy: number; r: number; fill: string; fillOpacity?: number }[];
}

function buildStaticOrbitElements(palette: NoticePalette, isLight: boolean, frontPass: boolean, t: number): StaticOrbitElements {
  const cx = 128;
  const cy = 128;
  const sc = 0.98;
  const fov = 440;
  const pitch = 0.06;

  const useBrandLight = isLight && palette.useBrandLightOrbit;
  const [gr, gg, gb] = useBrandLight ? LIGHT_BRAND_RGB : palette.glowRgb;
  const [g2r, g2g, g2b] = palette.glow2Rgb;
  const paths: StaticOrbitElements["paths"] = [];
  const circles: StaticOrbitElements["circles"] = [];

  for (let ri = 0; ri < palette.rings.length; ri++) {
    const ring = palette.rings[ri];
    const rYaw = t * ring.speed;
    const rPitch = ring.pitch + pitch * 0.55;
    const segs = 48;
    let d = "";
    let penDown = false;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const p = rot3D(Math.cos(a) * ring.r, Math.sin(a) * ring.r, 0, rYaw, rPitch, ring.roll);
      const keep = frontPass ? p.z >= 0 : p.z < 0;
      if (!keep) {
        penDown = false;
        continue;
      }
      const s = project3D(p, cx, cy, sc, fov);
      d += `${penDown ? "L" : "M"}${s.x.toFixed(1)},${s.y.toFixed(1)}`;
      penDown = true;
    }
    if (d) {
      let stroke: string;
      if (ring.accent) {
        const use2 = palette.level >= 6 && ri === 2;
        const cr = use2 ? g2r : gr;
        const cg = use2 ? g2g : gg;
        const cb = use2 ? g2b : gb;
        stroke = isLight
          ? (useBrandLight
            ? `rgba(${cr},${cg},${cb},${frontPass ? 0.52 : 0.24})`
            : `rgba(${(cr * 0.52) | 0},${(cg * 0.52) | 0},${(cb * 0.52) | 0},${frontPass ? 0.50 : 0.24})`)
          : `rgba(${cr},${cg},${cb},${frontPass ? 0.56 : 0.24})`;
      } else {
        stroke = isLight
          ? `rgba(18,30,22,${frontPass ? 0.28 : 0.14})`
          : `rgba(232,238,234,${frontPass ? 0.30 : 0.14})`;
      }
      paths.push({
        d,
        stroke,
        strokeWidth: ring.accent ? (frontPass ? 1.3 : 0.85) : (frontPass ? 0.95 : 0.65),
      });
    }

    for (let c = 0; c < ring.comets; c++) {
      const ca = t * (1.05 + ri * 0.22) * (ri % 2 ? -1 : 1) + (c * Math.PI * 2) / ring.comets;
      const cp = rot3D(Math.cos(ca) * ring.r, Math.sin(ca) * ring.r, 0, rYaw, rPitch, ring.roll);
      if ((frontPass && cp.z >= 0) || (!frontPass && cp.z < 0)) {
        const cs = project3D(cp, cx, cy, sc, fov);
        const col = isLight
          ? (useBrandLight ? `rgb(${gr},${gg},${gb})` : `rgb(${(gr * 0.55) | 0},${(gg * 0.55) | 0},${(gb * 0.55) | 0})`)
          : `rgb(${Math.min(255, gr + 30)},${Math.min(255, gg + 30)},${Math.min(255, gb + 30)})`;
        circles.push({ cx: Number(cs.x.toFixed(1)), cy: Number(cs.y.toFixed(1)), r: frontPass ? 6.5 : 4.5, fill: col, fillOpacity: 0.28 });
        circles.push({ cx: Number(cs.x.toFixed(1)), cy: Number(cs.y.toFixed(1)), r: frontPass ? 2.4 : 1.6, fill: col });
      }
    }
  }

  if (frontPass) {
    for (let i = 0; i < palette.moteCount; i++) {
      const a = (i / palette.moteCount) * Math.PI * 2 + 0.3;
      const rad = (70 + (i % 5) * 12) * sc;
      const mx = cx + Math.cos(a) * rad;
      const my = cy + Math.sin(a) * (rad * 0.65);
      const use2 = i % 3 === 0 && !useBrandLight;
      const mr = use2 ? g2r : gr;
      const mg = use2 ? g2g : gg;
      const mb = use2 ? g2b : gb;
      const fill = isLight
        ? (useBrandLight ? `rgba(${mr},${mg},${mb},0.34)` : `rgba(${(mr * 0.55) | 0},${(mg * 0.55) | 0},${(mb * 0.55) | 0},0.34)`)
        : `rgba(${mr},${mg},${mb},0.42)`;
      const r = Number(((0.85 + (i % 3) * 0.4) * sc).toFixed(1));
      circles.push({ cx: Number(mx.toFixed(1)), cy: Number(my.toFixed(1)), r, fill });
    }
  }

  return { paths, circles };
}

function StaticOrbitSvg({ palette, isLight, frontPass, t }: { palette: NoticePalette; isLight: boolean; frontPass: boolean; t: number }) {
  const els = useMemo(() => buildStaticOrbitElements(palette, isLight, frontPass, t), [palette, isLight, frontPass, t]);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="ind-orbit-svg" viewBox="0 0 256 256" aria-hidden="true">
      {els.paths.map((p, idx) => (
        <path key={`p-${idx}`} d={p.d} fill="none" stroke={p.stroke} strokeWidth={p.strokeWidth} strokeLinecap="round" />
      ))}
      {els.circles.map((c, idx) => (
        <circle key={`c-${idx}`} cx={c.cx} cy={c.cy} r={c.r} fill={c.fill} fillOpacity={c.fillOpacity} />
      ))}
    </svg>
  );
}

function isTextCompletelyEmpty(text: NoticeText): boolean {
  return !text.title.trim() && !text.reward.trim() && !text.body.trim() && !text.note.trim() && !text.buttonLabel.trim();
}

function flattenSingleLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ");
}

function useDocumentTheme(override?: "light" | "dark"): "light" | "dark" {
  const read = (): "light" | "dark" => {
    if (override) return override;
    if (typeof document === "undefined") return "dark";
    return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  };
  const [theme, setTheme] = useState<"light" | "dark">(read);
  useEffect(() => {
    if (override) {
      setTheme(override);
      return;
    }
    setTheme(read());
    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, [override]);
  return theme;
}

export interface I9PreviewProps {
  eventKey: NoticeEventKey;
  content: NoticeContent;
  language: NoticeLanguage;
  requiredLanguages: readonly NoticeLanguage[];
  targetType: NoticeTargetType;
  imTool: SupportImTool | null;
  /** 可选主题覆盖；默认跟随后台当前 data-theme。 */
  theme?: "light" | "dark";
}

export function I9Preview({ eventKey, content, language, requiredLanguages, targetType, imTool, theme: themeProp }: I9PreviewProps) {
  const uid = useId().replace(/:/g, "");
  const theme = useDocumentTheme(themeProp);
  const isLight = theme === "light";
  const visual = useMemo(() => resolveNoticeVisual(eventKey), [eventKey]);
  const isFunds = visual.category === "funds";
  const effectiveTarget: NoticeTargetType = isFunds ? "SUPPORT_CHAT" : targetType;
  const isImAction = !isFunds && effectiveTarget === "IM";

  // 选填语言整份留空时整份回退英文，固定 UI 仍按当前预览语言显示（PRD §3、probe-i9 #17）
  const selectedText = content[language];
  const isOptionalEmptyFallback =
    language !== "en"
    && !requiredLanguages.includes(language)
    && isTextCompletelyEmpty(selectedText)
    && !isTextCompletelyEmpty(content.en);
  const shownText = isOptionalEmptyFallback ? content.en : selectedText;
  const contentLanguage: NoticeLanguage = isOptionalEmptyFallback ? "en" : language;
  const copy = APP_COPY[language];

  const titleText = flattenSingleLine(shownText.title).trim();
  const rewardText = isFunds ? "" : flattenSingleLine(shownText.reward).trim();
  const bodyText = flattenSingleLine(shownText.body).trim();
  const noteText = flattenSingleLine(shownText.note).trim();
  const buttonText = flattenSingleLine(shownText.buttonLabel).trim();

  const badgeSrc = visual.badgeKey ? `/important-notice/badges/${visual.badgeKey}-${theme}.webp` : "";
  const orbitT = isLight ? 0.9 : 0.45;
  const giftStarColor = visual.tier > 0
    ? (isLight ? visual.palette.accentLight : visual.palette.accent)
    : (isLight ? "#C29A45" : "#F2D998");
  const giftRibbonColor = isLight ? "#6B4E16" : "#2A2110";

  const cardRef = useRef<HTMLDivElement>(null);
  const lockupRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLSpanElement>(null);
  const glyphRef = useRef<HTMLSpanElement>(null);
  const foilLabelRef = useRef<HTMLSpanElement>(null);
  const foilSepRef = useRef<HTMLSpanElement>(null);
  const foilNoteRef = useRef<HTMLSpanElement>(null);

  // 对齐 App important-notice-view.ts fitTitle + updateFoilWrap；按内容实际语言缩字和收字距
  useLayoutEffect(() => {
    const syncLayout = () => {
      const titleEl = titleRef.current;
      const lockupEl = lockupRef.current;
      const leftEl = leftRef.current;
      if (titleEl && lockupEl && leftEl) {
        titleEl.style.removeProperty("--ind-title-fit");
        titleEl.style.removeProperty("letter-spacing");

        const lockupW = lockupEl.clientWidth;
        if (lockupW > 0) {
          let availW: number;
          const glyphEl = glyphRef.current;
          if (glyphEl) {
            const glyphW = glyphEl.getBoundingClientRect().width;
            const cs = getComputedStyle(lockupEl);
            const gap = parseFloat(cs.columnGap || cs.gap) || 10;
            availW = Math.floor(lockupW - glyphW - gap - 2);
          } else {
            availW = Math.floor(leftEl.clientWidth);
          }

          if (availW > 0) {
            const measure = () => Math.max(titleEl.scrollWidth, Math.ceil(titleEl.getBoundingClientRect().width));
            let size = BASE_TITLE_PX;
            while (size > MIN_TITLE_PX && measure() > availW) {
              size = Math.max(MIN_TITLE_PX, Math.round((size - 0.5) * 10) / 10);
              titleEl.style.setProperty("--ind-title-fit", `${size}px`);
            }
            if (size === MIN_TITLE_PX && measure() > availW && contentLanguage !== "zh") {
              for (const ls of ["-0.028em", "-0.036em", "-0.044em"]) {
                titleEl.style.letterSpacing = ls;
                if (measure() <= availW) break;
              }
            }
          }
        }
      }

      const labelEl = foilLabelRef.current;
      const sepEl = foilSepRef.current;
      const noteEl = foilNoteRef.current;
      if (labelEl && sepEl && noteEl) {
        sepEl.classList.remove("ind-foil-sep--hidden");
        const labelRect = labelEl.getBoundingClientRect();
        const noteRect = noteEl.getBoundingClientRect();
        if (noteRect.top > labelRect.top + 4 || labelRect.height > 26) {
          sepEl.classList.add("ind-foil-sep--hidden");
        }
      }
    };

    syncLayout();
    let active = true;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { if (active) syncLayout(); }) : null;
    if (ro && cardRef.current) ro.observe(cardRef.current);
    if (ro && lockupRef.current) ro.observe(lockupRef.current);
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => { if (active) syncLayout(); });
    }
    return () => {
      active = false;
      ro?.disconnect();
    };
  }, [eventKey, titleText, rewardText, contentLanguage, language, theme]);

  const fallbackFlagText = isOptionalEmptyFallback
    ? `${language === "vi" ? "越南语" : "中文"}整份留空 · 显示英文`
    : null;

  const captionText = isImAction
    ? `按一位填了 ${imTool === "WHATSAPP" ? "WhatsApp" : imTool === "OTHER" ? "其他 IM" : "Telegram"} 的专属客服示意`
    : null;

  return (
    <>
      {fallbackFlagText && (
        <div className="i9-pv-flag">
          <span className="i9-pill" data-tone="warn">{fallbackFlagText}</span>
        </div>
      )}
      <div className="i9-pv-app" lang={language} role="img" aria-label="App 弹窗预览">
        <div
          data-hd-ignore=""
          className={`i9-pv-screen ind-scrim ${isLight ? "ind-scrim--light" : "ind-scrim--dark"}${isFunds ? " ind-scrim--funds" : ""}`}
          data-tier={visual.tier || undefined}
          data-category={visual.category}
          style={noticePaletteStyle(visual.palette)}
        >
          <div className="ind-stage">
            <div ref={cardRef} className="ind-card">
              <div className="ind-rim" aria-hidden="true" />

              {/* Chamber 1: Crest / Funds Header */}
              <div className={`ind-chamber${isFunds ? " ind-chamber--funds" : ""}`}>
                {isFunds ? (
                  <>
                    <div className="ind-topbar" aria-hidden="true">
                      <span className="ind-topbar-left">{visual.topLeft}</span>
                      <span className="ind-live-tag ind-live-tag--neutral">
                        <span className="ind-dot" />
                        <span>{visual.topRight}</span>
                      </span>
                    </div>

                    <div className="ind-funds-stage" aria-hidden="true">
                      <div className="ind-funds-disc">
                        <div className="ind-funds-core">
                          {visual.fundsEmblem === "paused" ? (
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                              <rect x="6.5" y="5" width="3.8" height="14" rx="1.6" fill="currentColor" />
                              <rect x="13.7" y="5" width="3.8" height="14" rx="1.6" fill="currentColor" />
                            </svg>
                          ) : (
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <circle cx="12" cy="12" r="8.5" strokeOpacity="0.9" />
                              <path d="M12 7.5V12l3.2 2" />
                            </svg>
                          )}
                        </div>
                      </div>
                    </div>

                    <div ref={lockupRef} className="ind-lockup">
                      <div ref={leftRef} className="ind-lockup-left">
                        <span className="ind-kicker ind-kicker--neutral" aria-hidden="true">{visual.kicker}</span>
                        <span ref={titleRef} className="ind-title" lang={contentLanguage}>
                          {titleText || <span className="ind-ph">（标题未填）</span>}
                        </span>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="ind-crest-stage" aria-hidden="true">
                      <div className="ind-orbit-slot ind-orbit-slot--back">
                        <StaticOrbitSvg palette={visual.palette} isLight={isLight} frontPass={false} t={orbitT} />
                      </div>
                      <div className="ind-crest-wrap">
                        {badgeSrc && (
                          <img className="ind-crest-img" src={badgeSrc} alt="" aria-hidden="true" draggable={false} />
                        )}
                      </div>
                      <div className="ind-orbit-slot ind-orbit-slot--front">
                        <StaticOrbitSvg palette={visual.palette} isLight={isLight} frontPass={true} t={orbitT} />
                      </div>
                    </div>
                    <div className="ind-glare" aria-hidden="true" />

                    <div className="ind-topbar" aria-hidden="true">
                      <span className="ind-topbar-left">{visual.topLeft}</span>
                      <span className="ind-live-tag">
                        <span className="ind-dot" />
                        <span>{visual.topRight}</span>
                      </span>
                    </div>

                    <div ref={lockupRef} className="ind-lockup">
                      <div ref={leftRef} className="ind-lockup-left">
                        <span className="ind-kicker" aria-hidden="true">{visual.kicker}</span>
                        <span ref={titleRef} className="ind-title" lang={contentLanguage}>
                          {titleText || <span className="ind-ph">（标题未填）</span>}
                        </span>
                      </div>
                      {visual.bigGlyph && (
                        <span
                          ref={glyphRef}
                          className={`ind-glyph${visual.bigGlyphOrdinal ? " ind-glyph--ord" : ""}`}
                          aria-hidden="true"
                        >
                          {visual.bigGlyphOrdinal ? (
                            <>
                              <span>1</span>
                              <span className="ind-glyph-sfx">ST</span>
                            </>
                          ) : (
                            <span>{visual.bigGlyph}</span>
                          )}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Chamber 2: Static Reward Waist Band (omitted when reward is empty) */}
              {rewardText && (
                <div className="ind-foil">
                  <div className="ind-foil-row">
                    <div className="ind-gift" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                        <defs>
                          <linearGradient id={`indGpTop-${uid}`} x1="5" y1="6" x2="23" y2="15" gradientUnits="userSpaceOnUse">
                            <stop offset="0%" stopColor="#FFF5D6" />
                            <stop offset="100%" stopColor="#D9B76C" />
                          </linearGradient>
                          <linearGradient id={`indGpLeft-${uid}`} x1="5" y1="12" x2="14" y2="24" gradientUnits="userSpaceOnUse">
                            <stop offset="0%" stopColor="#CFA959" />
                            <stop offset="100%" stopColor="#7D6229" />
                          </linearGradient>
                          <linearGradient id={`indGpRight-${uid}`} x1="14" y1="12" x2="23" y2="24" gradientUnits="userSpaceOnUse">
                            <stop offset="0%" stopColor="#F2D998" />
                            <stop offset="100%" stopColor="#9A7B38" />
                          </linearGradient>
                        </defs>
                        <path d="M14 2.2 L15 5 L17.8 6 L15 7 L14 9.8 L13 7 L10.2 6 L13 5 Z" fill={giftStarColor} />
                        <path d="M5.5 12.2 L14 16.6 L14 24.8 L5.5 20.2 Z" fill={`url(#indGpLeft-${uid})`} />
                        <path d="M22.5 12.2 L14 16.6 L14 24.8 L22.5 20.2 Z" fill={`url(#indGpRight-${uid})`} />
                        <path d="M14 8.2 L22.8 12.2 L14 16.4 L5.2 12.2 Z" fill={`url(#indGpTop-${uid})`} />
                        <path d="M9.6 10.2 L18.4 14.3 M18.4 10.2 L9.6 14.3" stroke={giftRibbonColor} strokeWidth="1.4" strokeLinecap="round" />
                        <path d="M14 16.5 L14 24.7" stroke="#FFF9E6" strokeWidth="1.2" strokeOpacity="0.8" />
                      </svg>
                    </div>
                    <div className="ind-foil-text">
                      <span ref={foilLabelRef} className="ind-foil-label">{rewardText}</span>
                      <span ref={foilSepRef} className="ind-foil-sep" aria-hidden="true" />
                      <span ref={foilNoteRef} className="ind-foil-note">{copy.rewardNote}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Chamber 3: Concierge Deck */}
              <div className={`ind-deck${!rewardText ? " ind-deck--no-foil" : ""}${!isImAction ? " ind-deck--no-advisor" : ""}`}>
                {isImAction && (
                  <div className="ind-advisor">
                    <div className="ind-advisor-id">
                      <div className="ind-portrait" aria-hidden="true">
                        <div className="ind-portrait-ring">
                          <div className="ind-monogram">
                            <div className="ind-monogram-rings">
                              <svg viewBox="0 0 144 144" fill="none" aria-hidden="true">
                                <circle cx="72" cy="72" r="60.5" stroke={visual.palette.foil} strokeOpacity="0.28" strokeWidth="1.2" />
                                <circle cx="72" cy="72" r="52.5" stroke="#FFFFFF" strokeOpacity="0.10" strokeWidth="0.9" strokeDasharray="2 5" />
                                <circle cx="132.5" cy="72" r="1.9" fill={visual.palette.foil} fillOpacity="0.78" />
                                <circle cx="72" cy="132.5" r="1.9" fill={visual.palette.foil} fillOpacity="0.78" />
                                <circle cx="11.5" cy="72" r="1.9" fill={visual.palette.foil} fillOpacity="0.78" />
                                <circle cx="72" cy="11.5" r="1.9" fill={visual.palette.foil} fillOpacity="0.78" />
                              </svg>
                            </div>
                            <span className="ind-monogram-text">LN</span>
                          </div>
                        </div>
                        <span className="ind-live-dot" />
                      </div>
                      <div className="ind-advisor-text">
                        <div className="ind-advisor-name-line">
                          <span className="ind-advisor-name">Linh Nguyen</span>
                          <span className="ind-verified" aria-hidden="true">
                            <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                              <circle cx="10" cy="10" r="8.5" fill="currentColor" fillOpacity={isLight ? "0.14" : "0.18"} />
                              <path d="M6.6 10.2 L8.9 12.5 L13.6 7.7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </span>
                        </div>
                        <span className="ind-advisor-role">{copy.advisor}</span>
                      </div>
                    </div>
                    <span className="ind-online" aria-hidden="true">ONLINE</span>
                  </div>
                )}

                <div className="ind-copy-wrap">
                  <p className={`ind-body${!noteText ? " ind-body--alone" : ""}`}>
                    {bodyText || <span className="ind-ph">（正文未填）</span>}
                  </p>
                  {noteText && <p className="ind-note">{noteText}</p>}
                </div>

                {/* 静态按钮展示，不可跳转 */}
                <div className="ind-cta" aria-hidden="true">
                  {isImAction && (
                    <span className="ind-cta-ico">
                      {imTool === "WHATSAPP" ? (
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M20.5 11.7a8.5 8.5 0 0 1-12.5 7.5L3.5 20.5l1.4-4.3A8.5 8.5 0 1 1 20.5 11.7Z" />
                          <path d="M9.3 8.9c-.2-.5-.5-.5-.8-.5h-.6c-.2 0-.6.1-.9.4-.3.4-1.1 1.1-1.1 2.6s1.1 3 1.3 3.2c.2.2 2.2 3.5 5.4 4.7 2.6 1 3.2.8 3.8.7.6-.1 1.9-.8 2.1-1.5.3-.7.3-1.4.2-1.5-.1-.1-.3-.2-.7-.4l-2.1-1c-.3-.1-.5-.2-.8.2-.2.3-.9 1-1.1 1.2-.2.2-.4.2-.7.1-.3-.2-1.4-.5-2.6-1.6-1-.9-1.6-1.9-1.8-2.2-.2-.3 0-.5.1-.7l.5-.6c.2-.2.2-.4.3-.6.1-.2 0-.4 0-.6l-.9-2.2Z" strokeWidth="1.45" />
                        </svg>
                      ) : imTool === "OTHER" ? (
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.9-.9L3.5 20.5l1.4-4.4A8.4 8.4 0 1 1 21 11.5Z" />
                          <path d="M8.5 10.5h7" />
                          <path d="M8.5 14h4.5" />
                        </svg>
                      ) : (
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.15" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21.2 4.4L2.9 11.4c-.9.35-.86 1.62.06 1.92l4.74 1.54 1.82 5.45c.28.83 1.38.98 1.88.26l2.68-3.82 4.72 3.45c.72.53 1.74.12 1.92-.76l2.58-13.28c.18-.94-.74-1.7-1.6-1.36z" />
                          <path d="M7.7 14.86L19.5 6.4" />
                        </svg>
                      )}
                    </span>
                  )}

                  <span className="ind-cta-label">
                    {buttonText || <span className="ind-ph">（按钮文字未填）</span>}
                  </span>

                  {!isImAction && (
                    <span className="ind-cta-ico">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.15" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12h14" />
                        <path d="m13 6 6 6-6 6" />
                      </svg>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="ind-dismiss" aria-hidden="true">
              <span className="ind-dismiss__label">{copy.later}</span>
            </div>
          </div>
        </div>
      </div>
      {captionText && <p className="i9-pv-cap">{captionText}</p>}
    </>
  );
}

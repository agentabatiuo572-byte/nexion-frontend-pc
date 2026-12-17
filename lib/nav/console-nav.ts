/**
 * 运营控制后台 — 信息架构唯一真源(Single Source of Truth)。
 *
 * 取自 A7 菜单树的可执行页面注册表；A6 决定角色可见节点，A7 决定节点名称和顺序。
 * 本文件驱动:侧边栏渲染 / 路由解析 / 面包屑 / 脚手架页 / verify 路由清单。
 * 改 IA 只改这一处。
 *
 * 路径用可读英文 slug(/finance/withdrawals),id(A1–L5)仅作展示 + verify 标签。
 * status: flagship=高保真已建 · scaffold=规格就绪待开发 · planned=规格撰写中。
 */
import { D5_MENU_NAME, D6_MENU_NAME, D7_MENU_NAME } from "./console-nav-labels";
import { teamTabType } from "./team-analysis";
import type { LucideIcon } from "lucide-react";
import {
  Settings,
  ShieldCheck,
  Gauge,
  Users,
  Wallet,
  Server,
  Network,
  Landmark,
  TrendingUp,
  Megaphone,
  Siren,
  BarChart3,
  Headset,
} from "lucide-react";

import { B0_BANK_REVIEW_PATH, B0_SUPPORT_TODO_PATH, b0Blocks, b0HasDailyWork } from "@/lib/admin/b0-access";
import { isSupportScopedReader } from "@/lib/admin/session-role";
import { H6_PERMISSIONS } from "@/lib/admin/h6-contract";
import { PERFORMANCE_EXPORT_DETAIL, PERFORMANCE_EXPORT_SUMMARY } from "@/lib/admin/support-performance-contract";

export type BuiltinAdminRole =
  | "superadmin"
  | "finance"
  | "config"
  | "risk"
  | "content"
  | "growth"
  | "support"
  | "auditor";

/** Custom role codes are database data and must not be coerced to auditor. */
export type AdminRole = BuiltinAdminRole | (string & {});

export { ROLE_LABEL, roleLabel } from "./console-nav-labels";

export const SUPPORT_ADMIN_ROLES: BuiltinAdminRole[] = ["support"];

export type L2Status = "flagship" | "scaffold" | "planned";

export interface NavL2 {
  id: string; // "D2"
  name: string; // "提现审核队列"
  path: string; // "/finance/withdrawals"
  prdAnchor: string; // "D2" — 拼成「PRD §3.3 [D2]」可追溯
  batch: "V1" | "V2" | "V3" | "V4";
  status: L2Status;
}

export interface NavDomain {
  code: string; // "D"
  name: string; // "资金与财务"
  slug: string; // "finance"
  icon: LucideIcon;
  accentVar: string; // "--admin-domain-d"
  roles?: BuiltinAdminRole[]; // 仅作为真实授权数据不可用时的静态 IA fallback
  l2: NavL2[];
  landingSortOrder?: number;
  /** 无独立菜单的团队分析详情，按入口分别核验。 */
  teamAnalysis?: boolean;
}

const PLATFORM_NAV_ORDER = 14;

export const CONSOLE_NAV: NavDomain[] = [
  {
    code: "A",
    name: "平台基础",
    slug: "platform",
    icon: Settings,
    accentVar: "--admin-domain-a",
    roles: ["config"],
    l2: [
      { id: "A1", name: "运营账号与权限", path: "/platform/rbac", prdAnchor: "A1", batch: "V1", status: "flagship" },
      { id: "A2", name: "操作记录与审批", path: "/platform/audit", prdAnchor: "A2", batch: "V1", status: "flagship" },
      { id: "A3", name: "系统配置", path: "/platform/config", prdAnchor: "A3", batch: "V1", status: "flagship" },
      { id: "A4", name: "用户行为事件", path: "/platform/events", prdAnchor: "A4", batch: "V1", status: "flagship" },
      { id: "A5", name: "平台参数目录", path: "/platform/params-registry", prdAnchor: "A5", batch: "V1", status: "flagship" },
      { id: "A6", name: "角色管理", path: "/platform/roles", prdAnchor: "A6", batch: "V1", status: "flagship" },
      { id: "A7", name: "菜单管理", path: "/platform/menus", prdAnchor: "A7", batch: "V1", status: "flagship" },
      { id: "A8", name: "权限清单", path: "/platform/permissions", prdAnchor: "A8", batch: "V1", status: "flagship" },
      { id: "A9", name: "开发者访问审批", path: "/platform/developer-access", prdAnchor: "A9", batch: "V1", status: "flagship" },
    ],
  },
  {
    code: "B",
    name: "运营总览",
    slug: "overview",
    icon: Gauge,
    accentVar: "--admin-domain-b",
    l2: [
      { id: "B1", name: "资金与应付款总览", path: "/overview/dual-ledger", prdAnchor: "B1", batch: "V1", status: "flagship" },
      { id: "B3", name: "用户转化概览", path: "/overview/funnel", prdAnchor: "B3", batch: "V1", status: "flagship" },
      { id: "B4", name: "运营阶段状态", path: "/overview/rhythm", prdAnchor: "B4", batch: "V1", status: "flagship" },
      { id: "B6", name: "经营日报", path: "/overview/daily-report", prdAnchor: "B6", batch: "V1", status: "flagship" },
      { id: "B5", name: "风险提醒", path: "/overview/risk-radar", prdAnchor: "B5", batch: "V1", status: "flagship" },
    ],
  },
  {
    code: "C",
    name: "用户与账户",
    slug: "users",
    icon: Users,
    accentVar: "--admin-domain-c",
    roles: ["risk"],
    l2: [
      { id: "C1", name: "查找用户与查看资料", path: "/users/search", prdAnchor: "C1", batch: "V1", status: "flagship" },
      { id: "C2", name: "账户操作", path: "/users/actions", prdAnchor: "C2", batch: "V1", status: "flagship" },
      { id: "C3", name: "余额与资产调整", path: "/users/assets", prdAnchor: "C3", batch: "V1", status: "flagship" },
      { id: "C5", name: "安全与登录设备", path: "/users/security", prdAnchor: "C5", batch: "V1", status: "flagship" },
      { id: "C6", name: "注册与登录风险", path: "/users/reg-risk", prdAnchor: "C6", batch: "V1", status: "flagship" },
      { id: "C7", name: "机器人管理", path: "/users/robots", prdAnchor: "C7", batch: "V1", status: "flagship" },
    ],
  },
  {
    code: "D",
    name: "资金与财务",
    slug: "finance",
    icon: Wallet,
    accentVar: "--admin-domain-d",
    roles: ["finance", "risk", "config"],
    l2: [
      { id: "D1", name: "充值与收款对账", path: "/finance/recon", prdAnchor: "D1", batch: "V1", status: "flagship" },
      { id: "D2", name: "提现审核", path: "/finance/withdrawals", prdAnchor: "D2", batch: "V1", status: "flagship" },
      { id: "D3", name: "资金储备与应付款", path: "/finance/pool", prdAnchor: "D3", batch: "V1", status: "flagship" },
      { id: "D4", name: "账本与账单核对", path: "/finance/ledger", prdAnchor: "D4", batch: "V1", status: "flagship" },
      { id: "D5", name: D5_MENU_NAME, path: "/finance/params", prdAnchor: "D5", batch: "V1", status: "flagship" },
      { id: "D6", name: D6_MENU_NAME, path: "/finance/fx-rate", prdAnchor: "D6", batch: "V1", status: "flagship" },
      { id: "D7", name: D7_MENU_NAME, path: "/finance/payout-vnd", prdAnchor: "D7", batch: "V1", status: "flagship" },
      { id: "D8", name: "通道管理", path: "/finance/channels", prdAnchor: "D8", batch: "V1", status: "flagship" },
    ],
  },
  {
    code: "E",
    name: "设备与商城",
    slug: "devices",
    icon: Server,
    accentVar: "--admin-domain-e",
    roles: ["growth"],
    // 设计稿收编 E1-E7 → 5 子模块并全系统统一连续编号 E1-E5:代际发布门(原 E2)并入 E1、
    // 设备生命周期(原 E4)并入 E5→现 E3。同 F 域 F1-F8→F1-F5。nav id == prdAnchor == PRD §10 章节(PRD 已同步重编号)。
    l2: [
      { id: "E1", name: "商品管理与上架条件", path: "/devices/pricing", prdAnchor: "E1", batch: "V2", status: "flagship" },
      { id: "E2", name: "任务池", path: "/devices/tasks", prdAnchor: "E2", batch: "V2", status: "flagship" },
      { id: "E3", name: "设备使用与升级置换", path: "/devices/trade-in", prdAnchor: "E3", batch: "V2", status: "flagship" },
      { id: "E4", name: "订单进度", path: "/devices/orders", prdAnchor: "E4", batch: "V2", status: "flagship" },
      { id: "E5", name: "设备管理", path: "/devices/ops", prdAnchor: "E5", batch: "V2", status: "flagship" },
      { id: "E6", name: "手机算力配置", path: "/devices/compute-config", prdAnchor: "E6", batch: "V2", status: "flagship" },
    ],
  },
  {
    code: "F",
    name: "分销与团队",
    slug: "network",
    icon: Network,
    accentVar: "--admin-domain-f",
    roles: ["growth"],
    l2: [
      { id: "F1", name: "团队等级晋升", path: "/network/v-rank", prdAnchor: "F1", batch: "V2", status: "flagship" },
      { id: "F2", name: "团队奖励设置", path: "/network/royalty", prdAnchor: "F2", batch: "V2", status: "flagship" },
      { id: "F3", name: "团队平衡奖励", path: "/network/binary", prdAnchor: "F3", batch: "V2", status: "flagship" },
      { id: "F4", name: "奖励池、名额与排行榜", path: "/network/leadership-pool", prdAnchor: "F4", batch: "V2", status: "flagship" },
      { id: "F5", name: "奖励记录核对", path: "/network/commissions", prdAnchor: "F5", batch: "V2", status: "flagship" },
    ],
  },
  {
    code: "G",
    name: "金融产品",
    slug: "finance-products",
    icon: Landmark,
    accentVar: "--admin-domain-g",
    roles: ["finance", "growth"],
    l2: [
      { id: "G1", name: "质押产品配置", path: "/finance-products/staking", prdAnchor: "G1", batch: "V3", status: "flagship" },
      { id: "G2", name: "兑换额度与规则", path: "/finance-products/exchange", prdAnchor: "G2", batch: "V3", status: "flagship" },
      { id: "G3", name: "UVT价格管理", path: "/finance-products/market", prdAnchor: "G3", batch: "V3", status: "flagship" },
      { id: "G4", name: "创世节点销售与收益", path: "/finance-products/genesis", prdAnchor: "G4", batch: "V3", status: "flagship" },
      { id: "G7", name: "锁定计划", path: "/finance-products/repurchase", prdAnchor: "G7", batch: "V3", status: "flagship" },
    ],
  },
  {
    code: "H",
    name: "增长与活动",
    slug: "growth",
    icon: TrendingUp,
    accentVar: "--admin-domain-h",
    roles: ["growth", "config"],
    l2: [
      { id: "H1", name: "运营阶段设置", path: "/growth/phase", prdAnchor: "H1", batch: "V1", status: "flagship" },
      { id: "H2", name: "免费试用设置", path: "/growth/trial", prdAnchor: "H2", batch: "V1", status: "flagship" },
      { id: "H3", name: "用户任务管理", path: "/growth/quest", prdAnchor: "H3", batch: "V3", status: "flagship" },
      { id: "H4", name: "活动中心", path: "/growth/events", prdAnchor: "H4", batch: "V3", status: "flagship" },
      { id: "H5", name: "签到与UVT奖励", path: "/growth/daily", prdAnchor: "H5", batch: "V3", status: "flagship" },
      { id: "H6", name: "礼品码", path: "/growth/gift-codes", prdAnchor: "H6", batch: "V3", status: "flagship" },
      { id: "H7", name: "代金券", path: "/growth/vouchers", prdAnchor: "H7", batch: "V3", status: "flagship" },
      { id: "H8", name: "新人礼与邀请奖励", path: "/growth/referral-rewards", prdAnchor: "H8", batch: "V3", status: "flagship" },
      { id: "H9", name: "首页与网络展示设置", path: "/growth/public-stats", prdAnchor: "H9", batch: "V3", status: "flagship" },
    ],
  },
  {
    code: "I",
    name: "内容与合规",
    slug: "content",
    icon: Megaphone,
    accentVar: "--admin-domain-i",
    roles: ["content"],
    l2: [
      { id: "I1", name: "页面文案对比测试", path: "/content/copy-ab", prdAnchor: "I1", batch: "V4", status: "flagship" },
      { id: "I2", name: "消息推送", path: "/content/nova", prdAnchor: "I2", batch: "V4", status: "flagship" },
      { id: "I3", name: "通知活动", path: "/content/notifications", prdAnchor: "I3", batch: "V4", status: "flagship" },
      { id: "I4", name: "信任中心", path: "/content/trust", prdAnchor: "I4", batch: "V4", status: "flagship" },
      { id: "I5", name: "法律条款与风险披露", path: "/content/disclosures", prdAnchor: "I5", batch: "V4", status: "flagship" },
      { id: "I6", name: "多语言与课程", path: "/content/i18n", prdAnchor: "I6", batch: "V4", status: "flagship" },
      { id: "I8", name: "官网管理", path: "/content/website", prdAnchor: "I8", batch: "V4", status: "flagship" },
      { id: "I9", name: "重要消息弹窗", path: "/content/important-notices", prdAnchor: "I9", batch: "V4", status: "flagship" },
    ],
  },
  {
    code: "J",
    name: "紧急与合规控制",
    slug: "emergency",
    icon: Siren,
    accentVar: "--admin-domain-j",
    roles: ["risk", "config"],
    l2: [
      { id: "J1", name: "紧急停用开关", path: "/emergency/kill-switch", prdAnchor: "J1", batch: "V4", status: "flagship" },
      { id: "J2", name: "地区访问限制", path: "/emergency/geo-block", prdAnchor: "J2", batch: "V4", status: "flagship" },
      { id: "J3", name: "篡改防御监控", path: "/emergency/tamper", prdAnchor: "J3", batch: "V4", status: "flagship" },
      { id: "J4", name: "监管要求应急处理", path: "/emergency/sop", prdAnchor: "J4", batch: "V4", status: "flagship" },
    ],
  },
  {
    code: "K",
    name: "风控与反作弊",
    slug: "risk",
    icon: ShieldCheck,
    accentVar: "--admin-domain-k",
    roles: ["risk"],
    l2: [
      { id: "K1", name: "多账户风险排查", path: "/risk/multi-account", prdAnchor: "K1", batch: "V1", status: "flagship" },
      { id: "K2", name: "异常套利与刷量排查", path: "/risk/abuse", prdAnchor: "K2", batch: "V1", status: "flagship" },
      { id: "K3", name: "提现风险规则", path: "/risk/withdrawal-rules", prdAnchor: "K3", batch: "V1", status: "flagship" },
      { id: "K4", name: "风险评分规则", path: "/risk/scoring", prdAnchor: "K4", batch: "V1", status: "flagship" },
    ],
  },
  {
    code: "L",
    name: "数据与分析",
    slug: "analytics",
    icon: BarChart3,
    accentVar: "--admin-domain-l",
    l2: [
      { id: "L1", name: "关键指标", path: "/analytics/kpi", prdAnchor: "L1", batch: "V4", status: "flagship" },
      { id: "L2", name: "用户转化与留存", path: "/analytics/funnel-cohort", prdAnchor: "L2", batch: "V4", status: "flagship" },
      { id: "L3", name: "财务报表", path: "/analytics/financial", prdAnchor: "L3", batch: "V4", status: "flagship" },
      { id: "L4", name: "设备、任务与团队报表", path: "/analytics/operations", prdAnchor: "L4", batch: "V4", status: "flagship" },
      { id: "L5", name: "数据导出与监管报告", path: "/analytics/export", prdAnchor: "L5", batch: "V4", status: "flagship" },
      { id: "L6", name: "用户行为热力图", path: "/analytics/behavior-heatmap", prdAnchor: "L6", batch: "V4", status: "flagship" },
      { id: "L7", name: "客户端与下载统计", path: "/analytics/client-downloads", prdAnchor: "L7", batch: "V4", status: "flagship" },
    ],
  },
  {
    code: "M",
    name: "客服中心",
    slug: "service",
    icon: Headset,
    accentVar: "--admin-domain-m",
    roles: ["support", "risk"],
    // 客服中心 = 抽 I8(工单)+ I9(即时会话)重组的独立域;真写键沿用 I.support.*/I.session.* 保 persist 兼容。
    l2: [
      { id: "M1", name: "客服工作台", path: "/service/overview", prdAnchor: "M1", batch: "V4", status: "flagship" },
      { id: "M3", name: "专属会话", path: "/service/sessions", prdAnchor: "M3", batch: "V4", status: "flagship" },
      { id: "M6", name: "业绩榜", path: "/service/leaderboard", prdAnchor: "M6", batch: "V4", status: "flagship" },
      { id: "M4", name: "知识库", path: "/service/kb-sla", prdAnchor: "M4", batch: "V4", status: "flagship" },
      { id: "M5", name: "服务规则与话术", path: "/service/scripts", prdAnchor: "M5", batch: "V4", status: "flagship" },
    ],
  },
];

/** Former database menu labels; keep custom names while replacing stock jargon. */
const LEGACY_MENU_NAMES: Record<string, string> = {
  "A1": "运营账号 & RBAC",
  "A2": "审计 & 操作确认",
  "A4": "埋点事件体系",
  "A5": "平台参数寄存器",
  "A8": "权限字典",
  "B1": "双账本总览",
  "B2": "资金池水位",
  "B3": "转化漏斗",
  "B4": "节奏状态",
  "B5": "风险雷达",
  "C1": "检索 & 画像",
  "C6": "注册/登录风控",
  "D2": "提现审核队列",
  "D3": "资金池水位仪表盘",
  "D4": "账本/账单审计",
  "D6": "汇率牌价",
  "E1": "商品目录 & 上架门",
  "E2": "任务池",
  "E3": "生命周期 & Trade-in",
  "E4": "订单状态机",
  "E5": "设备管理",
  "F1": "V-Rank 晋升",
  "F2": "网络版税与分成",
  "F3": "双轨结算引擎",
  "F4": "池 / 配额 / 大使 / 榜",
  "F5": "佣金事件审计",
  "G1": "Staking 池配置",
  "G2": "兑换风控",
  "G4": "Genesis 经济",
  "H1": "Phase 调度器",
  "H2": "免费试用引擎",
  "H3": "任务引擎",
  "H9": "历史估算配置",
  "I1": "转化文案 A/B",
  "I2": "消息推送运营",
  "I3": "通知 Campaign",
  "I6": "i18n 文案",
  "J1": "Kill-Switch 矩阵",
  "J2": "Geo-block",
  "J4": "监管点名应急 SOP",
  "K1": "反多账户引擎",
  "K2": "套利 & 刷量检测",
  "K3": "提现风控规则引擎",
  "K4": "风险评分模型",
  "L1": "KPI 看板",
  "L2": "漏斗/cohort/留存",
  "L5": "导出 & 监管报告",
  "M2": "工单台",
  "M4": "知识库与 SLA",
};
const STOCK_MENU_ALIASES: Record<string, string[]> = {
  A5: ["平台参数管理"],
  B3: ["用户转化分析"],
  C3: ["余额 & 资产调整"],
  C5: ["安全 & 会话"],
  D1: ["充值对账中心"],
  D2: ["待审核提现"],
  D5: ["提现参数配置", "USDT 提现参数"],
  D7: ["法币提现参数"],
  E2: ["收益 & 任务引擎", "设备收益与任务"],
  E5: ["设备运维", "设备运行管理"],
  E6: ["算力与设备配置"],
  F2: ["网络版税费率"],
  G2: ["兑换风险规则"],
  G3: ["NEX 行情引擎", "UVT 行情引擎"],
  G7: ["复投激励"],
  H3: ["Quest 引擎"],
  H4: ["活动中心 CMS"],
  H5: ["签到 & NEX", "签到 & UVT"],
  H9: ["对外公布数据"],
  I4: ["信任中心 CMS"],
  I5: ["风险披露", "风险披露版本"],
  I6: ["i18n 文案与教程", "i18n 文案与课程", "多语言文案"],
  L4: ["设备/任务/网络报表"],
  M1: ["客服总览"],
  M3: ["即时会话台"],
  M5: ["话术与模板配置"],
};
const LEGACY_DOMAIN_NAMES: Record<string, string> = {
  B: "总览驾驶舱",
  H: "增长与运营节奏",
  I: "内容与合规 CMS",
  L: "数据与分析 BI",
};

/** 扁平化的全部 L2(verify 路由清单 / 全局检索用)。 */
export const ALL_L2: NavL2[] = CONSOLE_NAV.flatMap((d) => d.l2);

/** 按路径解析 {domain, l2}。匹配不到返回 null(catch-all → notFound)。 */
export function findByPath(path: string, domains: NavDomain[] = CONSOLE_NAV): { domain: NavDomain; l2: NavL2 } | null {
  const clean = path.replace(/\/+$/, "") || "/";
  for (const domain of domains) {
    for (const l2 of domain.l2) {
      if (l2.path === clean) return { domain, l2 };
    }
  }
  return null;
}

/** 按 domain slug + module slug 解析(catch-all 用)。 */
export function findBySlugs(domainSlug: string, moduleSlug: string): { domain: NavDomain; l2: NavL2 } | null {
  return findByPath(`/${domainSlug}/${moduleSlug}`);
}

function effectivePageName(item: NavL2, node?: EffectiveMenuNode) {
  const name = node?.menuName?.trim();
  return !name || name === LEGACY_MENU_NAMES[item.id] || STOCK_MENU_ALIASES[item.id]?.includes(name) ? item.name : name;
}

function matchL2ByPath(path: string): { domain: NavDomain; l2: NavL2 } | null {
  const clean = path.replace(/\/+$/, "") || "/";
  const exact = findByPath(clean);
  if (exact) return exact;
  for (const domain of CONSOLE_NAV) {
    for (const l2 of domain.l2) {
      if (clean.startsWith(`${l2.path}/`)) return { domain, l2 };
    }
  }
  return null;
}

/** A denied read can still have a safe name in the current authorized menu payload. */
export function effectiveMenuPageName(path: string, nodes?: EffectiveMenuNode[]) {
  const match = matchL2ByPath(path);
  if (!match) return;
  const node = nodes?.find(item => item.routePath === match.l2.path
    && item.menuCode.trim().toUpperCase() === match.l2.id
    && item.parentCode?.trim().toUpperCase() === match.domain.code);
  if (node) return effectivePageName(match.l2, node);
}

/** Static CONSOLE_NAV page name fallback when a denied page is not in authorized menus (same as Breadcrumb). */
export function staticMenuPageName(path: string): string | undefined {
  return matchL2ByPath(path)?.l2.name;
}

/** RBAC:superadmin 全可见;客服后台角色只看显式 support 域;roles 省略=其它角色可见;roles=[] 仅 superadmin。 */
export function canSee(role: AdminRole, roles?: AdminRole[]): boolean {
  if (role === "superadmin") return true;
  if (SUPPORT_ADMIN_ROLES.includes(role as BuiltinAdminRole)) return roles?.includes("support") === true;
  if (!roles) return true;
  return roles.includes(role);
}

/** 当前角色可见的域(侧栏过滤)。 */
export function visibleDomains(role: AdminRole): NavDomain[] {
  return CONSOLE_NAV.filter((d) => canSee(role, d.roles));
}

export interface NavAccessSnapshot {
  role: AdminRole;
  roleCode?: string;
  /** 后端 nx_admin_role_menu 的有效菜单码；存在时（即使为空）具有最高优先级。 */
  menuCodes?: string[];
  /** A7 metadata already filtered by the authenticated admin's A6 grants. */
  menuNodes?: EffectiveMenuNode[];
  /** session 的数据库权限码；旧后端没有 menuCodes 时用于校准静态角色表。 */
  authorities?: string[];
  supportReadModes?: Array<"ALL" | "MANAGED" | "PERSONAL">;
  supportScopedReader?: boolean;
}

export interface EffectiveMenuNode {
  menuCode: string;
  menuName: string;
  routePath?: string | null;
  parentCode?: string | null;
  sortOrder?: number | null;
}

/** H6 是礼品码的内部页面编号。数据库中的 H6 仍属于已退役的里程碑。 */
export function menuCodeForPage(pageId: string): string {
  return pageId === "H6" ? "H6_GIFT_CODES" : pageId;
}

/** 从细粒度权限码提取页面码，例如 platform_a6_read -> A6。 */
export function menuCodesFromAuthorities(authorities: string[]): string[] {
  const found = new Set<string>();
  for (const authority of authorities) {
    for (const match of authority.toUpperCase().matchAll(/(?:^|_)([A-M]\d+)(?:_|$)/g)) {
      found.add(match[1] === "I7" ? "I6" : menuCodeForPage(match[1]));
    }
  }
  // PHONE tools moved to E6; DB menu grants remain authoritative when supplied.
  if (authorities.some(code => /^device_e[25]_/.test(code))) found.add("E6");
  if (authorities.some(code => /^finance_d[157]_/.test(code))) found.add("D8");
  return [...found].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
}

/**
 * Navigation authorization single consumer:
 * DB role-menu grant > DB permission codes; missing grants expose no pages.
 * Role labels never manufacture menu authorization.
 */
export function resolveVisibleDomains(snapshot: NavAccessSnapshot): NavDomain[] {
  const explicit = snapshot.menuCodes;
  const inferred = explicit === undefined
    ? menuCodesFromAuthorities(snapshot.authorities ?? [])
    : [];
  const effectiveCodes = explicit ?? (inferred.length > 0 ? inferred : undefined);

  if (effectiveCodes === undefined) return [];
  const supportScopeUnknown = snapshot.role === "support" && !snapshot.supportReadModes?.length;
  const scopedSupport = snapshot.supportReadModes?.length && !snapshot.supportReadModes.includes("ALL");
  const canReadOwnPerformanceExports = snapshot.supportReadModes?.length === 0
    && snapshot.authorities?.some(code => code === "service_m1_read" || code === "service_m3_read")
    && snapshot.authorities.some(code => code === PERFORMANCE_EXPORT_SUMMARY || code === PERFORMANCE_EXPORT_DETAIL);
  // M-48: an advisor who can only read the knowledge base (M4) or service rules (M5) uses that content inside
  // the conversation; the read-only configuration pages only add menu noise. This narrows, never widens, access.
  // M5 also hosts managed agent profiles, whose writes use M1 authority rather than M5 authority.
  // While the support qualification is unknown those pages are all the advisor has, so they stay.
  const supportWrites = (code: string) => (code === "M5" && snapshot.supportReadModes?.includes("MANAGED")
    && snapshot.authorities?.includes("service_m1_write")) || (snapshot.authorities ?? []).some((authority) => {
    const upper = authority.toUpperCase();
    return upper.includes(`_${code}_`) && /_(WRITE|MANAGE|PUBLISH|EDIT)(_|$)/.test(upper);
  });
  const readOnlyConfig = new Set(snapshot.role === "support" && !supportScopeUnknown ? ["M4", "M5"].filter((code) => !supportWrites(code)) : []);
  const customerTeam = snapshot.authorities?.includes("service_customer_team_read");
  const userTeam = snapshot.authorities?.includes("user_c1hub_read") && userTeamQualification(snapshot);
  const canReadB5 = snapshot.authorities?.includes("overview_b5_read");
  const canReadB6 = explicit !== undefined && !isSupportScopedReader(snapshot.supportScopedReader)
    && snapshot.authorities?.includes("finance_d1_read") && snapshot.authorities.includes("finance_d2_read");
  const canReadL5 = snapshot.authorities?.includes("bi_l5_read");
  const allowed = new Set(effectiveCodes
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean)
    .map((code) => code === "I7" ? "I6" : code));
  const nodes = new Map<string, EffectiveMenuNode[]>();
  for (const node of snapshot.menuNodes ?? []) {
    const rawCode = node.menuCode.trim().toUpperCase();
    const code = rawCode === "I7" ? "I6" : rawCode;
    if (!code) continue;
    const compatibleNode = rawCode === "I7"
      ? { ...node, menuCode: "I6", menuName: "i18n 文案与课程", routePath: "/content/i18n" }
      : node;
    const candidates = nodes.get(code);
    if (candidates) candidates.push(compatibleNode);
    else nodes.set(code, [compatibleNode]);
  }
  const hasMenuMetadata = snapshot.menuNodes !== undefined;
  const findNode = (code: string, predicate?: (node: EffectiveMenuNode) => boolean) => {
    const candidates = nodes.get(code) ?? [];
    return predicate ? candidates.find(predicate) : candidates[0];
  };
  const order = (node: EffectiveMenuNode | undefined, fallback: number) => {
    const value = node?.sortOrder;
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
  };
  return CONSOLE_NAV.flatMap((domain, domainIndex) => {
    const staticOrder = new Map(domain.l2.map((item, index) => [item.id, index]));
    const l2 = domain.l2
      .filter((item) => item.id !== "M6" && allowed.has(menuCodeForPage(item.id)) && !readOnlyConfig.has(item.id)
        && (!scopedSupport || item.id !== "M1" || snapshot.authorities?.includes("service_m1_read"))
        && (!scopedSupport || item.id !== "M3" || snapshot.authorities?.includes("service_m3_read"))
        && (item.id !== "D7" || snapshot.authorities?.includes("finance_d7_read") && (explicit !== undefined || nodes.has("D7")))
        && (item.id !== "D8" || snapshot.authorities?.some(code => /^finance_d[157]_read$/.test(code)))
        && (item.id !== "B5" || canReadB5)
        && (item.id !== "B6" || canReadB6)
        && (item.id !== "H6" || snapshot.authorities?.includes(H6_PERMISSIONS.read))
        && (item.id !== "I9" || explicit !== undefined && snapshot.authorities?.includes("content_i9_read"))
        && (item.id !== "L5" || canReadL5)
        && (item.id !== "L7" || explicit !== undefined && snapshot.authorities?.includes("bi_l7_read"))
        && (item.id !== "C7" || snapshot.authorities?.includes("user_c7_read"))
        && (!supportScopeUnknown || !["M1", "M2", "M3"].includes(item.id) || item.id === "M1" && canReadOwnPerformanceExports))
      .flatMap((item) => {
        const node = findNode(menuCodeForPage(item.id), (candidate) =>
          candidate.routePath === item.path
          && candidate.parentCode?.trim().toUpperCase() === domain.code);
        if (hasMenuMetadata && !node) return [];
        return [{
          item: node ? { ...item, name: effectivePageName(item, node) } : item,
          node,
        }];
      })
      .sort((a, b) => order(a.node, staticOrder.get(a.item.id) ?? 0) - order(b.node, staticOrder.get(b.item.id) ?? 0))
      .map(({ item }) => item);
    if (domain.code === "M" && !supportScopeUnknown && snapshot.authorities?.some(code => code === "service_m1_read" || code === "service_m3_read")
      && l2.some(item => item.id === "M1" || item.id === "M3")) {
      const leaderboard = domain.l2.find(item => item.id === "M6");
      if (leaderboard) { const after = l2.findIndex(item => item.id === "M3"); l2.splice(after < 0 ? l2.findIndex(item => item.id === "M1") + 1 : after + 1, 0, leaderboard); }
    }
    if (l2.length === 0) return [];
    const domainNode = findNode(domain.code, (node) =>
      !node.parentCode && node.routePath === `/${domain.slug}`)
      ?? findNode(domain.code, (node) => !node.parentCode);
    const platform = domain.code === "A";
    const sortOrder = order(domainNode, platform ? PLATFORM_NAV_ORDER : domainIndex);
    return [{
      ...domain,
      name: !domainNode?.menuName?.trim() || domainNode.menuName.trim() === LEGACY_DOMAIN_NAMES[domain.code]
        ? domain.name : domainNode.menuName.trim(),
      l2,
      teamAnalysis: domain.code === "C" ? userTeam && l2.some(item => item.id === "C1")
        : domain.code === "M" && customerTeam && l2.some(item => (item.id === "M1" || item.id === "M3")
          && snapshot.authorities?.includes(`service_${item.id.toLowerCase()}_read`)),
      landingSortOrder: platform && domainNode?.sortOrder === PLATFORM_NAV_ORDER ? 1 : order(domainNode, domainIndex),
      sortOrder,
    }];
  })
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(({ sortOrder: _ignored, ...domain }) => domain);
}

/** 与 TeamMemberReadService.profileRole 一致。旧会话没给资格时，列表等实际投影，不预授权分析页。 */
export function userTeamQualification(snapshot: NavAccessSnapshot) {
  if (snapshot.supportScopedReader ?? snapshot.role === "support") return snapshot.authorities?.includes("service_customer_team_read");
  return snapshot.roleCode ? ["SUPER_ADMIN", "RISK", "AUDITOR", "GROWTH"].includes(snapshot.roleCode) : undefined;
}

/** Enforce the resolved menu grant on every known console-domain URL. */
export function canAccessResolvedPath(domains: NavDomain[], pathname: string | null): boolean {
  const path = (pathname || "/").replace(/\/+$/, "") || "/";
  if (path === "/") return domains.some(domain => domain.l2.length > 0);
  const team = teamTabType(path);
  if (team) {
    const target = path.split("/")[3];
    const domainCode = team === "userTeam" ? /^U\d+$/.test(target) && "C"
      : /^[1-9]\d*$/.test(target) && Number.isSafeInteger(Number(target)) && "M";
    return domains.some(domain => domain.code === domainCode && domain.teamAnalysis);
  }
  if (/^\/service\/customers\/[^/]+$/.test(path)) return domains.find(domain => domain.code === "M")?.l2.some(item => item.id === "M1" || item.id === "M3") ?? false;
  const knownDomain = CONSOLE_NAV.find((domain) => path === `/${domain.slug}` || path.startsWith(`/${domain.slug}/`));
  if (!knownDomain) return true;
  const grantedDomain = domains.find((domain) => domain.code === knownDomain.code);
  return grantedDomain?.l2.some((item) => path === item.path || path.startsWith(`${item.path}/`)) ?? false;
}

/** 已按改版规范迁移的页面。浅色主题只对这些页的内容区生效，其余页的内容区保持深色，等迁移批次（06 VS-95）。 */
export const REDESIGNED_PATHS: readonly string[] = ["/", "/finance/withdrawals", "/finance/pool", "/devices/orders", "/growth/trial", "/analytics/kpi", "/analytics/financial", "/analytics/operations", "/analytics/behavior-heatmap", "/risk/multi-account", "/emergency/kill-switch", "/emergency/tamper", "/service/sessions", "/content/disclosures", "/finance/fx-rate", "/finance/channels", "/finance/recon", "/finance/params", "/finance/ledger", "/users/assets", "/users/search", "/users/actions", "/platform/audit", "/content/copy-ab", "/content/i18n", "/network/commissions", "/platform/rbac",
  "/growth/phase",
  "/content/notifications",
  "/content/trust",
  "/growth/public-stats",
  "/growth/referral-rewards",
  "/growth/quest",
  "/growth/events",
  "/finance-products/genesis",
  "/finance-products/repurchase",
  "/risk/withdrawal-rules",
  "/risk/abuse",
  "/risk/scoring",
  "/devices/tasks",
  "/devices/ops",
  "/devices/compute-config",
  "/devices/pricing",
  "/users/security",
  "/users/reg-risk",
  "/users/robots",
  "/users/robots/pending",
  "/service/overview",
  "/service/kb-sla",
  "/service/scripts",
  "/service/leaderboard",
  "/finance-products/exchange",
  "/finance-products/market",
  "/finance-products/staking",
  "/growth/vouchers",
  "/growth/daily",
  "/growth/gift-codes",
  "/platform/config",
  "/platform/events",
  "/platform/params-registry",
  "/platform/permissions",
  "/platform/developer-access",
  "/platform/roles",
  "/platform/menus",
  "/network/v-rank",
  "/network/royalty",
  "/network/binary",
  "/network/leadership-pool",
  "/analytics/funnel-cohort",
  "/analytics/export",
  "/analytics/client-downloads",
  "/emergency/geo-block",
  "/emergency/sop",
  "/content/nova",
  "/content/website",
  "/content/important-notices",
  "/devices/trade-in",
  "/overview/dual-ledger",
  "/overview/funnel",
  "/overview/risk-radar",
  "/overview/rhythm",
  "/overview/daily-report",
];
/** 不在菜单里的详情页，路径带对象编号，按前缀认。 */
export const REDESIGNED_DETAIL_PREFIXES: readonly string[] = ["/users/search/", "/users/robots/", "/service/customers/"];
export const isRedesignedPath = (pathname: string) => {
  const path = pathname.split(/[?#]/, 1)[0];
  return REDESIGNED_PATHS.includes(path) || REDESIGNED_DETAIL_PREFIXES.some((prefix) => path.startsWith(prefix));
};

/** 登录后落在哪（Q-20）：客服版、看得到待处理或经营数的落今日概览，其余沿用有权限的落地页。 */
export function defaultConsolePath(
  role: AdminRole,
  domains: NavDomain[],
  authorities: readonly string[] = [],
  supportReadModes?: readonly string[],
  supportScopedReader?: boolean,
): string | null {
  const first = domains.find(domain => domain.l2.length > 0);
  if (!first) return null;
  if (role === "superadmin") return "/";
  const blocks = b0Blocks(authorities, role, canAccessResolvedPath(domains, B0_SUPPORT_TODO_PATH), supportReadModes, supportScopedReader);
  if (blocks.supportHome) return "/";
  if (role === "support") {
    const servicePages = domains.find(domain => domain.code === "M")?.l2 ?? [];
    for (const id of ["M1", "M3", "M2", "M4", "M5", "M6"]) {
      const page = servicePages.find(item => item.id === id);
      if (page) return page.path;
    }
  }
  if (b0HasDailyWork(blocks, canAccessResolvedPath(domains, B0_BANK_REVIEW_PATH))) return "/";
  const platform = domains.find(domain => domain.code === "A");
  // Keep the previous landing priority for the shipped platform order.
  if (platform?.landingSortOrder !== undefined
    && first.landingSortOrder !== undefined
    && platform.landingSortOrder <= first.landingSortOrder
    && platform.l2.length > 0) {
    return platform.l2[0].path;
  }
  return first.l2[0].path;
}

export const DOMAIN_COUNT = CONSOLE_NAV.length; // 13
export const L2_COUNT = ALL_L2.length;

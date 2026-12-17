"use client";

/**
 * 机器人详情 ·「操作记录」页签（画板 11 ⑧）：「机器人管理」里的操作和系统换号，一张表，最新的在上。
 * 每条写提交时间、操作、内容（前后值）、操作者、操作备注；操作编号放进「操作」旁的技术信息（OP-154、DP-30），查证时打开、可以复制。
 * 号码一律打码（PRD 第 7 节 logs），前面加 +84 和页头同一种写法；系统换号的操作者写「系统」，没分到新号写「没有号码」。
 * 动作名和 before / after 扁平对象按 PRD 第 7 节「操作记录」31 个 action 格式化；认不出的动作写「其他操作」，认不出的值写「—」，原文进技术信息（DT-14）；银行卡只显示户名和尾号，原文不进技术信息（TX-30）。
 * 读取：打开时读一页，翻页、页头「刷新」（详情重读，detail 换新）后重读。网址、迟到响应保护归 impl-c7read。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { AdminIdentityCell, AdminIdentityInline, adminIdentityFullText, BlockState, Cell, Change, Explain, ListTime, Pager, Panel, Table, TableLoading, Td, Th, Tr, type ExplainRow } from "@/app/components/rd";
import { isAccountRoutedBank } from "@/lib/admin/bank-routing";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { fetchRobotLogs, fetchRobotOptions, INTERFACE_LANGUAGES, normalizeDecimalString, type RobotLog, type RobotLogValue, type RobotPage } from "@/lib/admin/robots-api";
import { UsersRequestError } from "@/lib/admin/user360-client";
import { amountDisplay } from "@/lib/format";
import { useC7Detail } from "../c7-detail-context";
import "./logs.css";

/** 画板 11 ⑧ 的文字（copy.md 原样）；带「（加）」注释的是 copy 里没有、这次补的，报告里列出。 */
const T = {
  title: "操作记录",
  scope: "记「机器人管理」里的操作和系统换号",
  noticeAck: "列表和详情不再提醒这次换号",
  noNumber: "没有号码",
  system: "系统",
  emptyTitle: "还没有操作记录", // （加）
  emptyDetail: "在机器人管理里改过这个机器人后，会记在这里。", // （加）
  failTitle: "操作记录加载失败", // （加）照 02a ③
  failDetail: "服务暂时不可用，请稍后重试。",
  other: "其他操作", // （加）认不出的动作
  none: "无", // （加）改上级前后没有上级
  ungrouped: "未分组", // （加）F3 分组前态（C7-28）
  techLabel: "这条操作的技术信息", // （加）读屏名
  commandKey: "操作编号", // （加）
  skuId: "商品编码", // （加）
  rawAction: "原动作", // （加）
  rawBefore: "原值（改前）", // （加）
  rawAfter: "原值（改后）", // （加）
  avatar: "换了新头像", // （加）
} as const;

/** 动作名：和各页签按钮、确认框的叫法一致（DT-14）。键是模拟代理现在的 action，正式接口的值待后端确认。 */
const ACTION: Record<string, string> = {
  CREATE: "新建机器人",
  PROFILE_UPDATE: "改资料",
  AVATAR_UPDATE: "更换头像",
  PASSWORDS_RESET: "重置密码",
  SESSIONS_REVOKE: "踢下线",
  PHONE_REASSIGN: "换号",
  PHONE_AUTO_CHANGED: "系统换号",
  PHONE_AUTO_DEACTIVATED: "手机自动放回仓库",
  PHONE_NOTICE_ACK: "关闭号码提醒",
  DISABLE: "停用",
  ENABLE: "恢复",
  BALANCE: "调余额（方向未记录）",
  BALANCE_INCREASE_USDT: "增加 USDT",
  BALANCE_DECREASE_USDT: "扣减 USDT",
  BALANCE_SET_USDT: "设定 USDT 余额",
  BALANCE_INCREASE_UVT: "增加 UVT",
  BALANCE_DECREASE_UVT: "扣减 UVT",
  BALANCE_SET_UVT: "设定 UVT 余额",
  RANK_SET: "设等级",
  RANK_AUTO: "恢复自动评估",
  DEVICES_GRANT: "发设备",
  DEVICE_DAILY_EARNING: "改单台日收益",
  EARNINGS_BACKFILL: "补历史收益",
  SPONSOR_CHANGE: "改上级",
  F3_LEG_ASSIGN: "分组",
  ORDER_REFUND: "退款",
  WITHDRAWAL_ARRIVE: "标已到账",
  WITHDRAWAL_RETURN: "退回提现",
  PAYOUT_ADDRESS_SET: "绑定提现地址",
  PAYOUT_BANK_CARD_SET: "绑定银行卡",
  AMBASSADOR_APPROVE: "通过区域大使申请",
  AMBASSADOR_REJECT: "拒绝区域大使申请",
  SUPPORT_AGENT_CHANGE: "改专属客服",
};

/** 值里的状态代码翻成页面上同一个词（DT-14）。 */
const WORD: Record<string, string> = {
  ENABLED: "已启用", DISABLED: "已停用", MANUAL: "手动设定", AUTO: "自动评估",
  PENDING: "待处理", APPROVED: "已通过", REJECTED: "已拒绝",
  REVIEWING: "审核中", ARRIVED: "已到账", RETURNED: "已退回", PAID: "已付款", REFUNDED: "已退款",
};
/** 换完还剩英文代码（大写加下划线，币种和网络名除外）就不上表。 */
const CODE = /\b(?!USDT\b|UVT\b|UVEL\b|BEP20\b|ERC20\b|V\d\b)[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b|\b(?!USDT\b|UVT\b|UVEL\b|BEP20\b|ERC20\b)[A-Z]{4,}\b/;
const MONEY = /^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?) (USDT|UVT)$/;
const PHONE = /^\d{3}\*{4}\d{4}$/;
const ZERO = /^[+-]?0*(?:\.0*)?$/;
const PAGE_SIZES = [10, 20, 50] as const;
const DEFAULT_PAGE_SIZE = 20;
const TAG_LABEL: Record<string, string> = { DEMO: "演示", TRAINING: "培训", TEST: "测试" };
const PROFILE_FIELD_LABEL: Record<string, string> = {
  nickname: "昵称", language: "语言", tags: "用途标签", remark: "备注", registeredAt: "注册时间",
};

type LogObj = Extract<RobotLogValue, Record<string, RobotLogValue>>;
const asObj = (value: RobotLogValue): LogObj | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
const strField = (obj: LogObj | null, key: string): string | null =>
  obj && typeof obj[key] === "string" ? obj[key] : null;
const numField = (obj: LogObj | null, key: string): number | null =>
  obj && typeof obj[key] === "number" ? obj[key] : null;
const shortAddress = (address: string) => address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;

/** 一个值能不能直接写在表上：只认字符串和数字，翻完不带代码；对象、数组、布尔一律不上表。 */
function plain(value: RobotLogValue): string | null {
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") return null;
  const text = value.replace(/\b[A-Z]+\b/g, (word) => WORD[word] ?? word);
  return CODE.test(text) ? null : text;
}

function phoneText(value: RobotLogValue) {
  if (value === null) return T.noNumber;
  const obj = asObj(value);
  if (obj && obj.phone === null) return T.noNumber;
  const raw = typeof value === "string" ? value : strField(obj, "phone");
  return raw && PHONE.test(raw) ? `+84 ${raw}` : null;
}

function profileFieldValue(key: string, value: RobotLogValue | undefined): string | null {
  if (value === undefined || value === null) return T.none;
  if (key === "language" && typeof value === "string") {
    return INTERFACE_LANGUAGES.find((item) => item.code === value)?.zhName ?? value;
  }
  if (key === "tags" && Array.isArray(value)) {
    const names = value.filter((item): item is string => typeof item === "string").map((tag) => TAG_LABEL[tag] ?? tag);
    return names.length ? names.join("、") : T.none;
  }
  if (key === "registeredAt" && typeof value === "string") {
    return formatBusinessTimeCompact(value);
  }
  if (typeof value === "string") return value.trim() || T.none;
  return plain(value);
}

function hasExistingPayoutBefore(action: string, before: RobotLogValue): boolean {
  if (before === null) return false;
  const obj = asObj(before);
  if (!obj) return true;
  if (action === "PAYOUT_ADDRESS_SET") return obj.address !== null;
  if (action === "PAYOUT_BANK_CARD_SET") {
    const hasName = Boolean(strField(obj, "accountName")?.trim());
    const hasNo = Boolean(strField(obj, "accountNoTail") ?? strField(obj, "accountNo"));
    const hasBank = Boolean(strField(obj, "bankName")?.trim() || strField(obj, "bankCode")?.trim());
    if (hasName || hasNo || hasBank) return true;
    return obj.accountName !== null && obj.accountNoTail !== null && obj.accountNo !== null;
  }
  return true;
}

function actionLabel(log: RobotLog): string | undefined {
  if (log.action === "PAYOUT_ADDRESS_SET") {
    return hasExistingPayoutBefore(log.action, log.before) ? "替换提现地址" : "绑定提现地址";
  }
  if (log.action === "PAYOUT_BANK_CARD_SET") {
    return hasExistingPayoutBefore(log.action, log.before) ? "替换银行卡" : "绑定银行卡";
  }
  return ACTION[log.action];
}

/** 「内容」一格：前后值写成 现在 → 改后（已生效，settled），只有改后的写改后；读不懂的写「—」，原文进技术信息。 */
function content(
  log: RobotLog,
  productNames: ReadonlyMap<string, string>,
  bankNames: ReadonlyMap<string, string>,
): { node: ReactNode; title?: string; raw: boolean; extraTech?: ExplainRow[] } {
  const { action, before, after } = log;
  const beforeObj = asObj(before);
  const afterObj = asObj(after);

  if (action === "PHONE_NOTICE_ACK") return { node: T.noticeAck, title: T.noticeAck, raw: false };
  if (action === "AVATAR_UPDATE") return { node: T.avatar, raw: false };

  if (action === "PAYOUT_BANK_CARD_SET") {
    // 银行卡只显示开户银行、户名和脱敏尾号（PRD 第 7 节、TX-30），原文不进技术信息。
    const card = (value: RobotLogValue) => {
      if (value === null) return T.none;
      const obj = asObj(value);
      if (obj) {
        const name = strField(obj, "accountName")?.trim() ?? "";
        const rawTail = strField(obj, "accountNoTail") ?? strField(obj, "accountNo");
        const tail = rawTail ? rawTail.replace(/\s+/g, "").slice(-4) : "";
        const rawBankName = strField(obj, "bankName")?.trim() ?? "";
        const rawBankCode = strField(obj, "bankCode")?.trim() ?? "";
        const hasBank = ("bankName" in obj || "bankCode" in obj) && !isAccountRoutedBank(rawBankCode, rawBankName);
        const bank = hasBank ? rawBankName || bankNames.get(rawBankCode) || rawBankCode : "";
        const bankLabel = bank || (hasBank ? "未选银行" : "");
        const holder = name && tail ? `${name} 尾号 ${tail}` : tail ? `尾号 ${tail}` : name;
        if (!bank && !holder) {
          if (obj.accountName === null || obj.accountNoTail === null || obj.accountNo === null) return T.none;
          return bankLabel || "—";
        }
        if (bankLabel && holder) return `${bankLabel} · ${holder}`;
        return bankLabel || holder;
      }
      return typeof value === "string" ? value.replace(/\d[\d\s]{6,}\d/g, (digits) => `尾号 ${digits.replace(/\s/g, "").slice(-4)}`) : "—";
    };
    const from = card(before);
    const to = card(after);
    return { node: <Change settled from={from} to={to} />, title: `${from} → ${to}`, raw: false };
  }

  if (action === "PHONE_AUTO_DEACTIVATED") {
    const ids = Array.isArray(afterObj?.deviceIds) ? afterObj.deviceIds.map(String).join("、") : "";
    const title = `${ids ? `设备 ${ids}：` : ""}在用 → 设备仓库`;
    return { node: <>{ids ? <>设备 <span data-mono="">{ids}</span> </> : null}<Change settled from="在用" to="设备仓库" /></>, title, raw: false };
  }

  if (action === "PHONE_REASSIGN" || action === "PHONE_AUTO_CHANGED") {
    const from = phoneText(before);
    const to = phoneText(after);
    if (from && to) return { node: <Change settled from={from} to={to} />, title: `${from} → ${to}`, raw: false };
    return { node: "—", raw: true };
  }

  if (action === "BALANCE") {
    const beforeAsset = strField(beforeObj, "asset");
    const afterAsset = strField(afterObj, "asset");
    const unit = afterAsset ?? beforeAsset;
    const b = normalizeDecimalString(strField(beforeObj, "balance"));
    const a = normalizeDecimalString(strField(afterObj, "balance"));
    if ((unit === "USDT" || unit === "UVT") && (!beforeAsset || !afterAsset || beforeAsset === afterAsset) && b !== null && a !== null) {
      return {
        node: <Change settled from={amountDisplay(b)} to={<><span className="rd-cat-hold">{amountDisplay(a)}</span> {unit}</>} />,
        title: `${amountDisplay(b)} → ${amountDisplay(a)} ${unit}`,
        raw: false,
      };
    }
  }

  const balanceUnit = /^BALANCE_(?:INCREASE|DECREASE|SET)_(USDT|UVT)$/.exec(action)?.[1];
  if (balanceUnit) {
    const b = normalizeDecimalString(strField(beforeObj, "balance"));
    const a = normalizeDecimalString(strField(afterObj, "balance"));
    if (b !== null && a !== null) {
      return {
        node: <Change settled from={amountDisplay(b)} to={<><span className="rd-cat-hold">{amountDisplay(a)}</span> {balanceUnit}</>} />,
        title: `${amountDisplay(b)} → ${amountDisplay(a)} ${balanceUnit}`,
        raw: false,
      };
    }
  }

  if (action === "RANK_SET") {
    const b = typeof before === "string" ? before : strField(beforeObj, "rank");
    const a = typeof after === "string" ? after : strField(afterObj, "rank");
    if (b && a) {
      return {
        node: <Change settled from={<span className="rd-cat-level">{b}</span>} to={<span className="rd-cat-level">{a}</span>} />,
        title: `${b} → ${a}`,
        raw: false,
      };
    }
  }

  if (action === "RANK_AUTO") {
    const b = strField(beforeObj, "source") ?? strField(beforeObj, "rankSource") ?? strField(beforeObj, "rank");
    const a = strField(afterObj, "source") ?? strField(afterObj, "rankSource") ?? strField(afterObj, "rank");
    const from = b ? WORD[b] ?? plain(b) : null;
    const to = a ? WORD[a] ?? plain(a) : null;
    if (from && to) return { node: <Change settled from={from} to={to} />, title: `${from} → ${to}`, raw: false };
    if (before === null && to) return { node: to, title: to, raw: false };
  }

  if (action === "DISABLE" || action === "ENABLE") {
    const b = strField(beforeObj, "status");
    const a = strField(afterObj, "status");
    const from = b ? WORD[b] ?? plain(b) : null;
    const to = a ? WORD[a] ?? plain(a) : null;
    if (from && to) return { node: <Change settled from={from} to={to} />, title: `${from} → ${to}`, raw: false };
  }

  if (action === "SPONSOR_CHANGE") {
    const sponsorOf = (value: RobotLogValue) => {
      if (value === null) return T.none;
      if (typeof value === "string") return plain(value);
      const obj = asObj(value);
      if (!obj) return null;
      const no = strField(obj, "sponsorUserNo");
      if (no !== null) return no.trim() || T.none;
      const id = numField(obj, "sponsorUserId");
      if (id !== null) return String(id);
      if (obj.sponsorUserNo === null || obj.sponsorUserId === null) return T.none;
      return null;
    };
    const from = sponsorOf(before);
    const to = sponsorOf(after);
    if (from && to) return { node: <Change settled from={from} to={to} />, title: `${from} → ${to}`, raw: false };
  }

  if (action === "SUPPORT_AGENT_CHANGE") {
    const agentOf = (value: RobotLogValue): { node: ReactNode; text: string } | null => {
      if (value === null) return { node: T.none, text: T.none };
      if (typeof value === "string") {
        const text = plain(value);
        return text ? { node: text, text } : null;
      }
      const obj = asObj(value);
      if (!obj) return null;
      const name = strField(obj, "supportAgentName");
      if (name !== null) {
        return {
          node: <AdminIdentityInline identity={obj.supportAgentIdentity} fallback={name} />,
          text: adminIdentityFullText(obj.supportAgentIdentity, name),
        };
      }
      if (obj.supportAgentName === null) return { node: T.none, text: T.none };
      return null;
    };
    const from = agentOf(before);
    const to = agentOf(after);
    if (from && to) return { node: <Change settled from={from.node} to={to.node} />, title: `${from.text} → ${to.text}`, raw: false };
  }

  if (action === "F3_LEG_ASSIGN" && afterObj) {
    const legLabel = (leg: string | null) => leg === "A" ? "A 组" : leg === "B" ? "B 组" : null;
    const toLeg = legLabel(strField(afterObj, "leg") ?? strField(afterObj, "f3Leg"));
    const fromLeg = before === null
      ? T.ungrouped
      : beforeObj
        ? (legLabel(strField(beforeObj, "leg") ?? strField(beforeObj, "f3Leg"))
          ?? (beforeObj.leg === null || beforeObj.f3Leg === null ? T.ungrouped : null))
        : null;
    const member = strField(afterObj, "memberUserNo") ?? strField(beforeObj, "memberUserNo")
      ?? strField(afterObj, "memberUserId")
      ?? (numField(afterObj, "memberUserId") !== null ? String(numField(afterObj, "memberUserId")) : null);
    if (toLeg && fromLeg) {
      const prefix = member ? `${member} · ` : "";
      return {
        node: <>{prefix}<Change settled from={fromLeg} to={toLeg} /></>,
        title: `${prefix}${fromLeg} → ${toLeg}`,
        raw: false,
      };
    }
  }

  if ((action === "AMBASSADOR_APPROVE" || action === "AMBASSADOR_REJECT") && afterObj) {
    const id = numField(afterObj, "applicationId") ?? strField(afterObj, "applicationId");
    if (id !== null) {
      const text = `申请 ${id}`;
      return { node: text, title: text, raw: false };
    }
  }

  if (action === "CREATE" && afterObj) {
    const parts = [strField(afterObj, "nickname"), strField(afterObj, "userNo")].filter((part): part is string => Boolean(part));
    if (parts.length) {
      const text = parts.join(" · ");
      return { node: text, title: text, raw: false };
    }
  }

  if (action === "PROFILE_UPDATE" && (beforeObj || afterObj)) {
    const keys = [...new Set([...Object.keys(beforeObj ?? {}), ...Object.keys(afterObj ?? {})])];
    const items = keys.map((key) => {
      const label = PROFILE_FIELD_LABEL[key];
      const from = profileFieldValue(key, beforeObj?.[key]);
      const to = profileFieldValue(key, afterObj?.[key]);
      return label && from !== null && to !== null ? { label, from, to } : null;
    });
    if (items.length > 0 && items.every((item): item is NonNullable<typeof item> => item !== null)) {
      if (items.length === 1) {
        const [{ label, from, to }] = items;
        return { node: <>{label}：<Change settled from={from} to={to} /></>, title: `${label}：${from} → ${to}`, raw: false };
      }
      const text = items.map(({ label, from, to }) => `${label}：${from} → ${to}`).join("；");
      return { node: text, title: text, raw: false };
    }
  }

  if (action === "PASSWORDS_RESET" && afterObj) {
    const parts = [
      afterObj.loginPasswordReset === true ? "登录密码" : "",
      afterObj.paymentPinReset === true ? "支付密码" : "",
    ].filter(Boolean);
    if (parts.length) {
      const text = parts.join("、");
      return { node: text, title: text, raw: false };
    }
  }

  if (action === "SESSIONS_REVOKE" && afterObj) {
    const count = numField(afterObj, "revokedSessions");
    if (count !== null) {
      const text = `退出 ${count} 个登录`;
      return { node: text, title: text, raw: false };
    }
  }

  if (action === "DEVICES_GRANT" && afterObj) {
    const quantity = numField(afterObj, "quantity");
    const skuId = strField(afterObj, "skuId")?.trim() || null;
    const orderNo = strField(afterObj, "orderNo")?.trim() || null;
    const productName = strField(afterObj, "productName")?.trim()
      || (skuId ? productNames.get(skuId)?.trim() : undefined)
      || null;
    const itemPart = productName
      ? (quantity !== null ? `${productName} × ${quantity}` : productName)
      : (quantity !== null ? `${quantity} 台设备` : "");
    const parts = [itemPart, orderNo ?? ""].filter(Boolean);
    if (parts.length) {
      const text = parts.join(" · ");
      const extraTech = skuId ? [{ k: T.skuId, v: <span data-mono="">{skuId}</span> }] : undefined;
      return { node: text, title: text, raw: false, extraTech };
    }
  }

  if (action === "DEVICE_DAILY_EARNING" && beforeObj && afterObj) {
    const pair = (obj: LogObj) => {
      const usdt = strField(obj, "dailyUsdt");
      const uvt = strField(obj, "dailyUvt");
      return usdt !== null && uvt !== null ? `${amountDisplay(usdt)} USDT / ${amountDisplay(uvt)} UVT` : null;
    };
    const from = pair(beforeObj);
    const to = pair(afterObj);
    const device = strField(afterObj, "instanceNo") ?? strField(beforeObj, "instanceNo");
    if (from && to) {
      const prefix = device ? `${device} · ` : "";
      return { node: <>{prefix}<Change settled from={from} to={to} /></>, title: `${prefix}${from} → ${to}`, raw: false };
    }
  }

  if (action === "EARNINGS_BACKFILL" && afterObj) {
    const credited = numField(afterObj, "creditedDays");
    const skipped = numField(afterObj, "skippedDays");
    const usdt = strField(afterObj, "usdt");
    const uvt = strField(afterObj, "uvt");
    const parts = [
      credited !== null ? `补 ${credited} 天${skipped && skipped > 0 ? `（跳过 ${skipped} 天）` : ""}` : "",
      usdt !== null ? `${amountDisplay(usdt)} USDT` : "",
      uvt !== null ? `${amountDisplay(uvt)} UVT` : "",
    ].filter(Boolean);
    if (parts.length) {
      const text = parts.join(" · ");
      return { node: text, title: text, raw: false };
    }
  }

  if (action === "ORDER_REFUND" && afterObj) {
    const orderNo = strField(afterObj, "orderNo");
    const amountUsdt = strField(afterObj, "amountUsdt");
    if (orderNo) {
      const text = amountUsdt ? `${orderNo} · ${amountDisplay(amountUsdt)} USDT` : orderNo;
      return { node: text, title: text, raw: false };
    }
  }

  if (action === "WITHDRAWAL_ARRIVE" && afterObj) {
    const withdrawalNo = strField(afterObj, "withdrawalNo");
    if (withdrawalNo) return { node: withdrawalNo, title: withdrawalNo, raw: false };
  }

  if (action === "WITHDRAWAL_RETURN" && afterObj) {
    const withdrawalNo = strField(afterObj, "withdrawalNo");
    const amountUsdt = normalizeDecimalString(strField(afterObj, "amountUsdt"));
    const feeUvt = normalizeDecimalString(strField(afterObj, "feeUvt"));
    if (withdrawalNo) {
      const refund = [
        amountUsdt ? `${amountDisplay(amountUsdt)} USDT` : "",
        feeUvt && !ZERO.test(feeUvt) ? `${amountDisplay(feeUvt)} UVT` : "",
      ].filter(Boolean).join(" + ");
      const text = refund ? `${withdrawalNo} · 退回 ${refund}` : withdrawalNo;
      return { node: text, title: text, raw: false };
    }
  }

  if (action === "PAYOUT_ADDRESS_SET" && afterObj) {
    const network = strField(afterObj, "network") ?? strField(beforeObj, "network");
    const beforeAddr = strField(beforeObj, "address");
    const afterAddr = strField(afterObj, "address");
    const beforeExplicitNone = before === null || (beforeObj !== null && beforeObj.address === null);
    if (afterAddr && (beforeAddr !== null || beforeExplicitNone)) {
      const prefix = network ? `${network} · ` : "";
      const fromShort = beforeAddr ? shortAddress(beforeAddr) : T.none;
      const toShort = shortAddress(afterAddr);
      const fromFull = beforeAddr ?? T.none;
      return {
        node: <>{prefix}<Change settled from={fromShort} to={toShort} /></>,
        title: `${prefix}${fromFull} → ${afterAddr}`,
        raw: false,
      };
    }
  }

  const moneyFrom = typeof before === "string" ? MONEY.exec(before) : null;
  const moneyTo = typeof after === "string" ? MONEY.exec(after) : null;
  if (moneyFrom && moneyTo && moneyFrom[2] === moneyTo[2]) {
    return { node: <Change settled from={amountDisplay(moneyFrom[1])} to={<><span className="rd-cat-hold">{amountDisplay(moneyTo[1])}</span> {moneyTo[2]}</>} />, raw: false };
  }
  const none = action === "SPONSOR_CHANGE" ? T.none : null;
  const from = before === null ? none : plain(before);
  const to = after === null ? none : plain(after);
  if (before !== null && from === null || after !== null && to === null) return { node: "—", raw: true };
  if (from !== null && to !== null) return { node: <Change settled from={from} to={to} />, title: `${from} → ${to}`, raw: false };
  const only = to ?? from;
  return only === null ? { node: "—", raw: false } : { node: only, title: only, raw: false };
}

const rawText = (value: RobotLogValue) => (value === null ? "—" : typeof value === "string" ? value : JSON.stringify(value));

function readLogsUrl(search: string): { page: number; pageSize: number } {
  const params = new URLSearchParams(search);
  const rawPage = Number(params.get("logsPage") ?? "");
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const rawPageSize = Number(params.get("logsPageSize") ?? "");
  const pageSize = (PAGE_SIZES as readonly number[]).includes(rawPageSize) ? rawPageSize : DEFAULT_PAGE_SIZE;
  return { page, pageSize };
}

function writeLogsUrl(page: number, pageSize: number): string {
  const params = new URLSearchParams(window.location.search);
  if (page > 1) params.set("logsPage", String(page)); else params.delete("logsPage");
  if (pageSize !== DEFAULT_PAGE_SIZE) params.set("logsPageSize", String(pageSize)); else params.delete("logsPageSize");
  const search = params.toString();
  const next = `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`;
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(window.history.state, "", next);
  }
  return search;
}

export function C7LogsTab() {
  const { detail } = useC7Detail();
  const searchParams = useSearchParams();
  const searchStr = searchParams.toString();
  const [initial] = useState(() => readLogsUrl(typeof window !== "undefined" ? window.location.search : searchStr));
  const [page, setPage] = useState(initial.page);
  const [pageSize, setPageSize] = useState(initial.pageSize);
  const [list, setList] = useState<RobotPage<RobotLog> | { error: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [productNames, setProductNames] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [bankNames, setBankNames] = useState<ReadonlyMap<string, string>>(() => new Map());
  const reqSeq = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const prevQueryKey = useRef("");
  const lastWrittenSearch = useRef<string | null>(null);
  const prevSearchStr = useRef(searchStr);

  useEffect(() => {
    const controller = new AbortController();
    fetchRobotOptions(controller.signal).then(
      (options) => {
        if (!controller.signal.aborted) {
          setProductNames(new Map(options.products.map((product) => [product.skuId, product.name])));
          if (options.banks?.length) {
            setBankNames(new Map(options.banks.map((bank) => [bank.code, bank.name])));
          }
        }
      },
      () => undefined,
    );
    return () => { controller.abort(); };
  }, []);

  useEffect(() => {
    lastWrittenSearch.current = writeLogsUrl(page, pageSize);
  }, [page, pageSize]);

  useEffect(() => {
    if (prevSearchStr.current === searchStr) return;
    prevSearchStr.current = searchStr;
    if (lastWrittenSearch.current === searchStr) return;
    lastWrittenSearch.current = searchStr;
    const next = readLogsUrl(searchStr);
    setPage(next.page);
    setPageSize(next.pageSize);
  }, [searchStr]);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const seq = ++reqSeq.current;
    const queryKey = JSON.stringify([detail.userId, page, pageSize]);
    if (prevQueryKey.current && prevQueryKey.current !== queryKey) {
      setList(null);
    }
    prevQueryKey.current = queryKey;
    setLoading(true);
    try {
      const next = await fetchRobotLogs(detail.userId, { pageNum: page, pageSize }, controller.signal);
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      setList(next);
      const maxPage = Math.max(1, Math.ceil(next.total / pageSize));
      if (page > maxPage) setPage(maxPage);
    } catch (error) {
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      const detailText = error instanceof UsersRequestError && error.code === "C7_RESPONSE_INVALID" ? error.message : T.failDetail;
      setList({ error: detailText });
    } finally {
      if (!controller.signal.aborted && seq === reqSeq.current) setLoading(false);
    }
  }, [detail, page, pageSize]);
  useEffect(() => {
    void load();
    return () => { controllerRef.current?.abort(); };
  }, [load]);

  const listError = list && "error" in list ? list.error : null;
  const listPage = list && !("error" in list) ? list : null;
  const rows = listPage ? listPage.records : [];
  return (
    <Panel title={T.title} sub={`${T.scope} · ${businessZone().label}`} flush>
      {listError ? (
        <BlockState state="error" title={T.failTitle} detail={listError} onRetry={() => void load()} retrying={loading} />
      ) : listPage && listPage.total === 0 && !loading ? (
        <BlockState state="empty" title={T.emptyTitle} detail={T.emptyDetail} />
      ) : (
        <>
          <Table label={T.title}>
            <thead><tr>
              <Th>时间</Th>
              <Th>操作</Th>
              <Th>内容</Th>
              <Th>操作者</Th>
              <Th>操作备注</Th>
            </tr></thead>
            <tbody>
              {listPage === null ? <TableLoading columns={5} /> : rows.map((log, index) => {
                const label = actionLabel(log);
                const shown = content(log, productNames, bankNames);
                const tech: ExplainRow[] = [
                  ...(log.commandKey ? [{ k: T.commandKey, v: <span data-mono="">{log.commandKey}</span> }] : []),
                  ...(shown.extraTech ?? []),
                  ...(label ? [] : [{ k: T.rawAction, v: <span data-mono="">{log.action}</span> }]),
                  ...(shown.raw ? [{ k: T.rawBefore, v: <span data-mono="">{rawText(log.before)}</span> }, { k: T.rawAfter, v: <span data-mono="">{rawText(log.after)}</span> }] : []),
                ];
                const operator = log.operator === "SYSTEM" ? T.system : log.operator;
                return (
                  <Tr key={`${log.at}-${log.commandKey ?? index}`}>
                    <Td><ListTime value={log.at} primary /></Td>
                    <Td>
                      <span className="c7-logs-action">
                        {label ?? T.other}
                        {tech.length > 0 && <Explain label={T.techLabel} rows={tech} side="bottom" align="start" />}
                      </span>
                    </Td>
                    <Td><Cell full main={<span className="c7-logs-content">{shown.node}</span>} title={shown.title} /></Td>
                    <Td><AdminIdentityCell identity={log.operator === "SYSTEM" ? null : log.operatorIdentity} fallback={<Cell main={operator} title={operator} />} /></Td>
                    <Td><Cell main={log.note?.trim() ? log.note : "—"} title={log.note?.trim() || undefined} /></Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
          {listPage !== null && (
            <Pager label={T.title} total={listPage.total} page={page} pageSize={pageSize} sizes={PAGE_SIZES} loading={loading}
              onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
          )}
        </>
      )}
    </Panel>
  );
}

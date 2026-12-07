"use client";

/**
 * 机器人详情 ·「操作记录」页签（画板 11 ⑧）：「机器人管理」里的操作和系统换号，一张表，最新的在上。
 * 每条写提交时间、操作、内容（前后值）、操作者、操作备注；操作编号放进「操作」旁的技术信息（OP-154、DP-30），查证时打开、可以复制。
 * 号码一律打码（PRD 第 7 节 logs），前面加 +84 和页头同一种写法；系统换号的操作者写「系统」，没分到新号写「没有号码」。
 * 接口的 action 和 before / after 只约定了换号两种（PRD 第 7 节），其余按模拟代理现在的写法翻成运营的话；认不出的不把代码和原始数据放到表上，
 * 写「其他操作」「—」，原文进技术信息（DT-14、走查规则第 4 条）。见报告 NEEDS DECISION。
 * 读取：打开时读一页，翻页、页头「刷新」（详情重读，detail 换新）后重读。网址、迟到响应保护归 impl-c7read。
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { BlockState, Cell, Change, Explain, ListTime, Pager, Panel, Table, TableLoading, Td, Th, Tr, type ExplainRow } from "@/app/components/rd";
import { businessZone } from "@/lib/admin/business-time";
import { fetchRobotLogs, type RobotLog, type RobotLogValue, type RobotPage } from "@/lib/admin/robots-api";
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
  techLabel: "这条操作的技术信息", // （加）读屏名
  commandKey: "操作编号", // （加）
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
  PHONE_NOTICE_ACK: "关闭号码提醒",
  DISABLE: "停用",
  ENABLE: "恢复",
  BALANCE_INCREASE_USDT: "增加 USDT",
  BALANCE_DECREASE_USDT: "扣减 USDT",
  BALANCE_SET_USDT: "设为 USDT",
  BALANCE_INCREASE_UVT: "增加 UVT",
  BALANCE_DECREASE_UVT: "扣减 UVT",
  BALANCE_SET_UVT: "设为 UVT",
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
const MONEY = /^(-?\d+(?:\.\d+)?) (USDT|UVT)$/;
const PHONE = /^\d{3}\*{4}\d{4}$/;

/** 一个值能不能直接写在表上：只认字符串和数字，翻完不带代码；对象、数组、布尔一律不上表。 */
function plain(value: RobotLogValue): string | null {
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") return null;
  const text = value.replace(/\b[A-Z]+\b/g, (word) => WORD[word] ?? word);
  return CODE.test(text) ? null : text;
}

const phoneText = (value: RobotLogValue) => (value === null ? T.noNumber : typeof value === "string" && PHONE.test(value) ? `+84 ${value}` : null);

/** 「内容」一格：前后值写成 现在 → 改后（已生效，settled），只有改后的写改后；读不懂的写「—」，原文进技术信息。 */
function content(log: RobotLog): { node: ReactNode; title?: string; raw: boolean } {
  const { action, before, after } = log;
  if (action === "PHONE_NOTICE_ACK") return { node: T.noticeAck, title: T.noticeAck, raw: false };
  if (action === "AVATAR_UPDATE") return { node: T.avatar, raw: false };
  if (action === "PAYOUT_BANK_CARD_SET") {
    // 银行卡只显示脱敏尾号（TX-30），户名照写；不走 plain()，大写户名不当代码，原文也不进技术信息。
    const card = (value: RobotLogValue) => (value === null ? T.none : typeof value === "string" ? value.replace(/\d[\d\s]{6,}\d/g, (digits) => `尾号 ${digits.replace(/\s/g, "").slice(-4)}`) : "—");
    const from = card(before);
    const to = card(after);
    return { node: <Change settled from={from} to={to} />, title: `${from} → ${to}`, raw: false };
  }
  if (action === "PHONE_REASSIGN" || action === "PHONE_AUTO_CHANGED") {
    const from = phoneText(before);
    const to = phoneText(after);
    if (from && to) return { node: <Change settled from={from} to={to} />, title: `${from} → ${to}`, raw: false };
    return { node: "—", raw: true };
  }
  if (action === "RANK_SET" && typeof before === "string" && typeof after === "string") {
    return { node: <Change settled from={<span className="rd-cat-level">{before}</span>} to={<span className="rd-cat-level">{after}</span>} />, raw: false };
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

export function C7LogsTab() {
  const { detail } = useC7Detail();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [list, setList] = useState<RobotPage<RobotLog> | "error" | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setList(await fetchRobotLogs(detail.userId, { pageNum: page, pageSize }));
    } catch {
      setList("error");
    } finally {
      setLoading(false);
    }
  }, [detail, page, pageSize]);
  useEffect(() => { void load(); }, [load]);

  const rows = list && list !== "error" ? list.records : [];
  return (
    <Panel title={T.title} sub={`${T.scope} · ${businessZone().label}`} flush>
      {list === "error" ? (
        <BlockState state="error" title={T.failTitle} detail={T.failDetail} onRetry={() => void load()} retrying={loading} />
      ) : list && list.total === 0 && !loading ? (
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
              {list === null ? <TableLoading columns={5} /> : rows.map((log, index) => {
                const label = ACTION[log.action];
                const shown = content(log);
                const tech: ExplainRow[] = [
                  ...(log.commandKey ? [{ k: T.commandKey, v: <span data-mono="">{log.commandKey}</span> }] : []),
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
                        {tech.length > 0 && <Explain label={T.techLabel} rows={tech} side="right" align="start" />}
                      </span>
                    </Td>
                    <Td><Cell full main={<span className="c7-logs-content">{shown.node}</span>} title={shown.title} /></Td>
                    <Td><Cell main={operator} title={operator} /></Td>
                    <Td><Cell main={log.note?.trim() ? log.note : "—"} title={log.note?.trim() || undefined} /></Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
          {list !== null && (
            <Pager label={T.title} total={list.total} page={page} pageSize={pageSize} sizes={[10, 20, 50]} loading={loading}
              onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
          )}
        </>
      )}
    </Panel>
  );
}

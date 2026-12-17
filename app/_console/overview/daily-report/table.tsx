"use client";

/**
 * 经营日报的按天明细表（原型 daily-report.html）：分组表头，区间合计在最上，活动小计放在这段最新那天的上面，
 * 「活动」列一条竖带子盖住这段在区间内的行；区间外还有时，小计行上端写「至 MM-DD」加虚线，带子下端开口写起始日。
 * 一格两行（金额 / 笔数），0 弱化，单均「—」「小于 0.01」，今天一行写「截至」，汇总还没进入的那天写「等待汇总」不写 0。
 */
import type { ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { ArrowDown, ArrowUp, Clock3, Pencil, Trash2 } from "lucide-react";
import { AdminIdentityInline, Button, Cell, Explain, useRdSurface } from "@/app/components/rd";
import { amountText, averageText, countText, daysBetween, netScale, shortDate, weekday, type Metrics, type Remark, type Report, type ReportDay } from "./model";

// 原型列宽，日期列让出 3px（82→79）：本壳主区留了滚动条槽，1554 下表格内容宽 1245，原型合计 1248 会压进右侧 16px 留白
// 原型列宽，提现本金让出 3px（110→107，1554 下它余量最多 16.8px）：本壳主区留了滚动条槽，1554 下表格内容宽 1245，原型合计 1248 会压进右侧 16px 留白
const COLS = [38, 82, 74, 118, 112, 106, 98, 72, 107, 72, 128, 158, 80];
const METRIC_COLS = 10;

function Amount({ raw, signed }: { raw: string; signed?: boolean }) {
  const t = amountText(raw, signed);
  return (
    <span className="dr-a" data-sign={t.sign ?? undefined} data-zero={t.zero ? "" : undefined} title={`完整金额 ${t.full}`} aria-label={t.full}>
      {t.int}{t.dec && <span className="dr-dp">{t.dec}</span>}
    </span>
  );
}

function Average({ raw, total }: { raw: string | null; total: string }) {
  const t = averageText(raw, total);
  return <span className="dr-a" data-zero={t.zero ? "" : undefined} title={t.title}>{t.text}{t.dec && <span className="dr-dp">{t.dec}</span>}</span>;
}

function Count({ value, unit }: { value: number; unit: string }) {
  return <span className="dr-c" data-zero={value === 0 ? "" : undefined}>{countText(value)} {unit}</span>;
}

function Split({ parts, title }: { parts: readonly { text: string; zero: boolean }[]; title?: string }) {
  return (
    <span className="dr-c dr-split" title={title} aria-label={title}>
      {parts.map((part, index) => (
        <span key={index}>{index > 0 && <i aria-hidden>·</i>}<span data-zero={part.zero ? "" : undefined}>{part.text}</span></span>
      ))}
    </span>
  );
}

function subAmount(raw: string) {
  const t = amountText(raw);
  return { text: `${t.int}${t.dec}`, zero: t.zero, full: t.full };
}

function NetBar({ value, scale, partial }: { value: string; scale: { zero: number; span: number }; partial: boolean }) {
  const v = Number(value);
  const width = (Math.abs(v) / scale.span) * 100;
  return (
    <span className="dr-nb" aria-hidden>
      <i className="dr-nb-axis" style={{ left: `${scale.zero}%` }} />
      {v !== 0 && <i className="dr-nb-bar" data-sign={v > 0 ? "pos" : "neg"} data-partial={partial ? "" : undefined} data-soft-flat={partial ? undefined : ""}
        style={v > 0 ? { left: `${scale.zero}%`, width: `max(4px, ${width}%)` } : { right: `${100 - scale.zero}%`, width: `max(4px, ${width}%)` }} />}
    </span>
  );
}

/** 一行的十个指标格。netExtra 放净入金下面的同尺小条（只有日行有）。 */
function MetricCells({ m, netExtra, netTitle }: { m: Metrics; netExtra?: ReactNode; netTitle?: string }) {
  const purchaseTitle = `直付 ${subAmount(m.purchaseDirectUsdt).full} ／ 余额 ${subAmount(m.purchaseBalanceUsdt).full}`;
  return (
    <>
      <td className="n dr-net" title={netTitle}><Amount raw={m.netDepositUsdt} signed />{netExtra}</td>
      <td className="n g"><Amount raw={m.depositUsdt} /><Count value={m.depositCount} unit="笔" /></td>
      <td className="n"><Amount raw={m.walletTopupUsdt} /><Count value={m.walletTopupCount} unit="笔" /></td>
      <td className="n"><Amount raw={m.directPurchaseUsdt} /><Count value={m.directPurchaseCount} unit="笔" /></td>
      <td className="n"><Average raw={m.avgDepositUsdt} total={m.depositUsdt} /></td>
      <td className="n g"><Amount raw={m.withdrawalUsdt} /><Count value={m.withdrawalCount} unit="笔" /></td>
      <td className="n"><Average raw={m.avgWithdrawalUsdt} total={m.withdrawalUsdt} /></td>
      <td className="n g">
        <span className="dr-a" data-zero={m.purchaseCount === 0 ? "" : undefined}>{countText(m.purchaseCount)} 单</span>
        <Split parts={[m.purchaseDirectCount, m.purchaseBalanceCount, m.purchaseFullDeductCount].map((v) => ({ text: countText(v), zero: v === 0 }))} />
      </td>
      <td className="n"><Amount raw={m.purchaseUsdt} /><Split title={purchaseTitle} parts={[subAmount(m.purchaseDirectUsdt), subAmount(m.purchaseBalanceUsdt)]} /></td>
      <td className="n g"><span className="dr-a" data-zero={m.firstDepositCount === 0 ? "" : undefined}>{countText(m.firstDepositCount)} 人</span></td>
    </>
  );
}

const ENTRY_EXPLAIN = (
  <>
    <p>总入金 = 钱包充值 + 直付购机，等于今日概览「入金总额」。</p>
    <p>钱包充值按入账时间算，含链上入钱包和银行卡结算后的 USDT。</p>
    <p>直付购机是直接付的设备订单本金，按到账确认时间算，不含手续费。</p>
  </>
);
const WITHDRAW_EXPLAIN = (
  <>
    <p>已完成提现的本金，按完成时间算，含越南盾折成的 USDT，不含手续费。</p>
    <p>待审核、处理中、已拒绝、已退款和模拟打款不算。等于今日概览「提现总额」。</p>
  </>
);
const PURCHASE_EXPLAIN = (
  <>
    <p>按付款时间算设备订单的用户实付额（直付本金加余额扣款），不含手续费和代金券。</p>
    <p>余额扣款不再算进总入金。下一行单数含全额抵扣，售后不倒扣。</p>
    <p>直付购机在入金里按到账确认时间算，两列每天可能不等。</p>
  </>
);

export function TableHead() {
  return (
    <>
      <colgroup>{COLS.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>
      <thead>
        <tr className="h1">
          <th rowSpan={2} className="l">星期</th>
          <th rowSpan={2} className="l">日期</th>
          <th rowSpan={2} className="l">活动</th>
          <th rowSpan={2} className="n"><Explain label="净入金怎么算" content="总入金减提现本金，可以为负。和今日概览「净入金」同一口径。">净入金</Explain></th>
          <th colSpan={4} className="grp g"><span>入金</span><Explain label="入金怎么算" content={ENTRY_EXPLAIN} side="bottom" align="start" /></th>
          <th colSpan={2} className="grp g"><span>提现</span></th>
          <th colSpan={2} className="grp g"><span>购机</span></th>
          <th rowSpan={2} className="n g"><Explain label="首充数怎么算" content="用户第一笔外部入账（含直付购机）落在哪天就算哪天，之后的普通退款不影响。等于今日概览「首次充值」。">首充数</Explain></th>
        </tr>
        <tr className="h2">
          <th className="n g">总入金</th>
          <th className="n">钱包充值</th>
          <th className="n">直付购机</th>
          <th className="n">单均充值</th>
          <th className="n g"><span className="dr-hh">提现本金<Explain label="提现本金怎么算" content={WITHDRAW_EXPLAIN} side="bottom" align="start" /></span></th>
          <th className="n">单均提现</th>
          <th className="n g">购机单数<span className="dr-cap">直付 · 余额 · 全额抵扣</span></th>
          <th className="n"><span className="dr-hh">购机支付额<Explain label="购机支付额怎么算" content={PURCHASE_EXPLAIN} side="bottom" align="end" /></span><span className="dr-cap">直付 · 余额</span></th>
        </tr>
      </thead>
    </>
  );
}

/** 「区间合计」「活动小计」问号里那句：哪几天是完整日、哪天算到截至、哪天等待汇总（copy 第 6 节）。 */
function coverageNote(days: readonly ReportDay[], report: Report, scope: "合计" | "小计") {
  const asc = days.slice().reverse();
  const full = asc.filter((d) => d.coverage === "full").map((d) => shortDate(d.date, report.today));
  const partial = asc.filter((d) => d.coverage === "partial").map((d) => shortDate(d.date, report.today));
  const waiting = asc.filter((d) => d.coverage === "none").map((d) => shortDate(d.date, report.today));
  if (!partial.length && !waiting.length) return null;
  const head = [
    full.length ? `${full.length > 1 ? `${full[0]} 至 ${full[full.length - 1]}` : full[0]} 为完整日` : "",
    partial.length ? `${partial.join("、")} 截至 ${report.asOfClock}` : "",
  ].filter(Boolean).join("，");
  const tail = waiting.length ? `${waiting.join("、")} 等待汇总（不计入${scope}）` : "";
  return `${[head, tail].filter(Boolean).join("；")}。`;
}

/** 合计、小计标签的第二行：天数和「已汇总」写成一句，只在逗号处折（copy 第 17 节，ST-04）。 */
function DaysText({ days, summarized }: { days: string; summarized?: number }) {
  return (
    <span className="dr-lbl-days">
      {summarized === undefined ? <span>{days}</span> : <><span>{days}，</span><span>已汇总 {summarized} 天</span></>}
    </span>
  );
}

/** 带子底部的日期：同月一行写 12-01–03；跨月写 11-28–12-03，带子只有 58 宽，在连接号后折成两行；只有一天时不写（日期列已有）。 */
function bandRange(remark: Remark, today: string) {
  const start = shortDate(remark.startDate, today);
  if (remark.startDate.slice(0, 7) === remark.endDate.slice(0, 7)) return `${start}–${remark.endDate.slice(8)}`;
  return <>{start}–<br />{shortDate(remark.endDate, today)}</>;
}

export type BandActions = {
  openRemarkId: number | null;
  onOpenRemark: (id: number | null) => void;
  /** 能写备注时才传；不能写（审计）时气泡卡里没有编辑、删除。 */
  onEditRemark?: (remark: Remark) => void;
  onDeleteRemark?: (remark: Remark) => void;
  /** 写操作暂时停用的原因（刷新失败、日历失败），按钮不可点并写原因。 */
  writeBlocked?: string;
  /** 有结果未知的操作、被锁住的备注。 */
  lockedRemarkIds?: readonly number[];
  zoneLabel: string;
};

function Band({ remark, report, rows, open, actions }: { remark: Remark; report: Report; rows: number; open: boolean; actions: BandActions }) {
  const surface = useRdSurface();
  const start = shortDate(remark.startDate, report.today);
  const end = shortDate(remark.endDate, report.today);
  const openBottom = remark.startDate < report.from;
  const openTop = remark.endDate > report.to;
  const locked = actions.lockedRemarkIds?.includes(remark.id);
  const lockedText = "这段备注上次操作的结果尚未确认，请先在待确认条里处理。";
  const fullRange = `${remark.startDate} 至 ${remark.endDate}`;
  return (
    <Popover.Root open={open} onOpenChange={(next) => actions.onOpenRemark(next ? remark.id : null)}>
      <Popover.Trigger asChild>
        <button type="button" className="dr-band" data-open-bottom={openBottom ? "" : undefined} data-rows={rows}
          title={`${remark.name}（${start} 至 ${end}）`} aria-label={`${remark.name}（${start} 至 ${end}），展开详情`}>
          <span className="dr-band-name">{remark.name}</span>
          {openBottom && <i className="dr-band-dash" aria-hidden />}
          {(openBottom || openTop || rows > 1) && (
            <span className="dr-band-date">
              {openBottom && <ArrowDown size={11} strokeWidth={2.6} aria-hidden />}
              {openTop || openBottom ? `${start} 起` : bandRange(remark, report.today)}
            </span>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal container={surface?.container ?? undefined}>
        <Popover.Content className="dr-pop" side="right" align="start" sideOffset={8} collisionPadding={12}>
          <p className="dr-pop-title">{remark.name}</p>
          <dl className="dr-pop-facts">
            <div><dt>起止日期</dt><dd>{fullRange} · 共 {remark.totalDays} 天</dd></div>
            <div><dt>说明</dt><dd data-empty={remark.description ? undefined : ""}>{remark.description || "无"}</dd></div>
            <div><dt>最后修改</dt><dd><AdminIdentityInline identity={remark.updatedBy.nameIdentity} fallback={<>{remark.updatedBy.name} <span className="dr-acct">{remark.updatedBy.account}</span></>} /> · <span className="dr-pop-at">{remark.updatedAtText.full}（{actions.zoneLabel}）</span></dd></div>
          </dl>
          {/* 同一段还有结果未知的操作：原因常显，编辑、删除照样在、不可点（copy ③，⑲ d） */}
          {locked && <p className="dr-pop-note">{lockedText}</p>}
          {actions.onEditRemark && actions.onDeleteRemark && (
            <div className="dr-pop-actions">
              <Button size="sm" variant="ghost" icon={<Trash2 size={13} aria-hidden />} disabledReason={locked ? lockedText : actions.writeBlocked} onClick={() => actions.onDeleteRemark?.(remark)}>删除</Button>
              <Button size="sm" icon={<Pencil size={13} aria-hidden />} disabledReason={locked ? lockedText : actions.writeBlocked} onClick={() => actions.onEditRemark?.(remark)}>编辑</Button>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function DailyTable({ report, actions }: { report: Report; actions: BandActions }) {
  const scale = netScale(report.days);
  const remarks = report.remarks.filter((r) => r.daysInRange && r.subtotal);
  // 一张表有几段活动时，每行小计写明是哪一段（copy ③）；只有一段时不写，和原型一样。
  const nameSubtotals = remarks.length > 1;
  const spans = remarks.map((remark) => {
    const newest = remark.endDate < report.to ? remark.endDate : report.to;
    const oldest = remark.startDate > report.from ? remark.startDate : report.from;
    return { remark, newest, oldest, rows: daysBetween(oldest, newest) + 1 };
  });
  const waitingCount = report.days.filter((d) => d.coverage === "none").length;
  const totalNote = coverageNote(report.days, report, "合计");
  const asOfText = `截至 ${report.asOfClock}`;
  const rows: ReactNode[] = [];

  for (const day of report.days) {
    const span = spans.find((s) => s.newest === day.date);
    // 每段小计上面都空 8px；第一段已经有合计下面那条
    if (span && rows.length) rows.push(<tr key={`gap-${span.remark.id}`} className="dr-spacer" aria-hidden><td colSpan={COLS.length} /></tr>);
    if (span) {
      const { remark } = span;
      const inRange = report.days.filter((d) => span.oldest <= d.date && d.date <= span.newest);
      const summarized = inRange.filter((d) => d.coverage !== "none").length;
      const note = coverageNote(inRange, report, "小计");
      const days = remark.daysInRange === remark.totalDays ? `${remark.totalDays} 天` : `区间内 ${remark.daysInRange}/${remark.totalDays} 天`;
      const label = note
        ? <Explain label="活动小计包含哪几天" content={`活动时间 ${shortDate(remark.startDate, report.today)} 至 ${shortDate(remark.endDate, report.today)}（共 ${remark.totalDays} 天），当前区间含 ${remark.daysInRange} 天：${note}`}>活动小计</Explain>
        : "活动小计";
      // 区间外还有（上端开口）时活动列放「至 MM-DD」和虚线；没有时标签格占上活动列，第二行放得下活动名和天数
      const openTop = remark.endDate > report.to;
      rows.push(
        <tr key={`sub-${remark.id}`} className="dr-sub">
          <td colSpan={openTop ? 2 : 3} className="dr-lbl">{label}
            <span className="dr-lbl-sub dr-lbl-line">
              {nameSubtotals && <span className="dr-lbl-name"><Cell main={remark.name} title={`${remark.name}（${shortDate(remark.startDate, report.today)} 至 ${shortDate(remark.endDate, report.today)}）`} /></span>}
              <DaysText days={days} summarized={summarized < inRange.length ? summarized : undefined} />
            </span></td>
          {openTop && (
            <td className="dr-act">
              <span className="dr-open" title={`${remark.name}（${shortDate(remark.startDate, report.today)} 至 ${shortDate(remark.endDate, report.today)}）`}>
                <span className="dr-open-t"><ArrowUp size={11} strokeWidth={2.6} aria-hidden />至 {shortDate(remark.endDate, report.today)}</span>
                <i aria-hidden />
              </span>
            </td>
          )}
          <MetricCells m={remark.subtotal!} />
        </tr>,
      );
    }
    const covering = spans.find((s) => s.oldest <= day.date && day.date <= s.newest);
    const date = shortDate(day.date, report.today);
    const wd = weekday(day.date);
    const isToday = day.date === report.today;
    rows.push(
      <tr key={day.date} className="dr-day" data-coverage={day.coverage}>
        <td className="dr-wk">{wd}</td>
        <td className="dr-dt">
          <span className="dr-d">{date}</span>
          {day.coverage === "partial" && <span className="dr-asof"><Clock3 size={11} strokeWidth={2.4} aria-hidden />{asOfText}</span>}
          {day.coverage === "none" && <span className="dr-wait">等待汇总</span>}
        </td>
        {covering
          ? covering.newest === day.date && (
            <td className="dr-act dr-act-band" rowSpan={covering.rows}>
              <Band remark={covering.remark} report={report} rows={covering.rows} open={actions.openRemarkId === covering.remark.id} actions={actions} />
            </td>
          )
          : <td className="dr-act" />}
        {day.metrics
          ? <MetricCells m={day.metrics}
            netTitle={`${date} ${wd}${day.coverage === "partial" ? `（${isToday ? "今天，" : ""}${asOfText}）` : ""} 净入金 ${amountText(day.metrics.netDepositUsdt, true).full}`}
            netExtra={scale ? <NetBar value={day.metrics.netDepositUsdt} scale={scale} partial={day.coverage === "partial"} /> : undefined} />
          : <td colSpan={METRIC_COLS} className="dr-waitline">这一天尚未进入汇总，完成后显示，暂不显示 0。</td>}
      </tr>,
    );
  }

  return (
    <table className="dr-table" aria-label="按天明细">
      <TableHead />
      <tbody>
        <tr className="dr-total">
          <td colSpan={3} className="dr-lbl">
            {totalNote ? <Explain label="区间合计包含哪几天" content={totalNote}>区间合计</Explain> : "区间合计"}
            <span className="dr-lbl-sub"><DaysText days={waitingCount ? `区间 ${report.days.length} 天` : `${report.days.length} 天`} summarized={waitingCount > 0 ? report.days.length - waitingCount : undefined} /></span>
          </td>
          <MetricCells m={report.total} />
        </tr>
        <tr className="dr-spacer" aria-hidden><td colSpan={COLS.length} /></tr>
        {rows}
      </tbody>
    </table>
  );
}

/** 加载中：表头照画，下面是骨架行，不写 0（ST-30）。 */
export function TableSkeleton() {
  return (
    <table className="dr-table" aria-busy="true" aria-label="按天明细">
      <TableHead />
      <tbody>
        {Array.from({ length: 7 }, (_, index) => (
          <tr key={index} className="dr-skel" aria-hidden>
            {COLS.map((_, col) => <td key={col}><i style={{ width: col < 3 ? "60%" : "78%" }} /></td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

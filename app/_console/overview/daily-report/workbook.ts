import { Workbook } from "exceljs";
import { adminIdentityFullText } from "@/app/components/rd/admin-identity";
import { businessStamp } from "@/lib/admin/business-time";
import type { DailyReportSnapshot, ExportReceipt, Metrics } from "@/lib/admin/daily-report-types";
import { averageText, weekday } from "./model";

const USDT = "（USDT）";
const groups = [
  { label: "星期" }, { label: "日期" }, { label: "活动备注" }, { label: `净入金${USDT}` },
  { label: "入金", columns: [
    `总入金 · 金额${USDT}`, "总入金 · 笔数", `钱包充值 · 金额${USDT}`, "钱包充值 · 笔数",
    `直付购机 · 金额${USDT}`, "直付购机 · 笔数", `单均充值${USDT}`,
  ] },
  { label: "提现", columns: [`提现本金${USDT}`, "提现 · 笔数", `单均提现${USDT}`] },
  { label: "购机", columns: [
    "购机单数 · 合计", "购机单数 · 直付", "购机单数 · 余额", "购机单数 · 全额抵扣",
    `购机支付额 · 合计${USDT}`, `购机支付额 · 直付${USDT}`, `购机支付额 · 余额${USDT}`,
  ] },
  { label: "首充数（人）" },
];

function excelNumber(value: string | number) {
  const significant = String(value).replace(/[-.]/g, "").replace(/^0+|0+$/g, "");
  const number = Number(value);
  return significant.length <= 15 && Number.isFinite(number) && (number !== 0 || significant.length === 0)
    ? number : String(value);
}

function averageCell(value: string | null, amount: string) {
  const { text } = averageText(value, amount);
  if (text === "—" || text === "小于 0.01") return text;
  return excelNumber(value!);
}

function metricCells(m: Metrics) {
  return [
    excelNumber(m.netDepositUsdt),
    excelNumber(m.depositUsdt), excelNumber(m.depositCount),
    excelNumber(m.walletTopupUsdt), excelNumber(m.walletTopupCount),
    excelNumber(m.directPurchaseUsdt), excelNumber(m.directPurchaseCount), averageCell(m.avgDepositUsdt, m.depositUsdt),
    excelNumber(m.withdrawalUsdt), excelNumber(m.withdrawalCount), averageCell(m.avgWithdrawalUsdt, m.withdrawalUsdt),
    excelNumber(m.purchaseCount), excelNumber(m.purchaseDirectCount), excelNumber(m.purchaseBalanceCount),
    excelNumber(m.purchaseFullDeductCount),
    excelNumber(m.purchaseUsdt), excelNumber(m.purchaseDirectUsdt), excelNumber(m.purchaseBalanceUsdt),
    excelNumber(m.firstDepositCount),
  ];
}

export async function generateDailyReportWorkbook(snapshot: DailyReportSnapshot, receipt: ExportReceipt) {
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet("经营日报");
  const { from, to, days, remarks, asOfText, zoneLabel } = snapshot;
  const width = groups.reduce((sum, group) => sum + (group.columns?.length ?? 1), 0);
  const asOf = `截至 ${asOfText.slice(5)}`;
  sheet.addRow([`经营日报 · ${from} 至 ${to}（${zoneLabel} · 含结束日）`]);
  const exporter = adminIdentityFullText(receipt.operator.nameIdentity, `${receipt.operator.name} ${receipt.operator.account}`);
  sheet.addRow([`截至 ${asOfText} · 导出人 ${exporter} · 导出编号 ${receipt.exportNo} · 登记时间 ${businessStamp(Date.parse(receipt.recordedAt), snapshot.timezone)}`]);
  sheet.mergeCells(1, 1, 1, width);
  sheet.mergeCells(2, 1, 2, width);

  let column = 1;
  for (const group of groups) {
    sheet.getCell(3, column).value = group.label;
    if (group.columns) {
      sheet.mergeCells(3, column, 3, column + group.columns.length - 1);
      group.columns.forEach((label, index) => { sheet.getCell(4, column + index).value = label; });
    } else {
      sheet.mergeCells(3, column, 4, column);
    }
    column += group.columns?.length ?? 1;
  }

  const covered = days.filter(day => day.coverage !== "none").length;
  const totalDays = covered === days.length ? `${days.length} 天` : `区间 ${days.length} 天，已汇总 ${covered} 天`;
  const totalLabel = ["区间合计", totalDays, days.some(day => day.coverage !== "full") ? asOf : null].filter(Boolean).join(" · ");
  sheet.addRow([totalLabel, null, null, ...metricCells(snapshot.total)]);
  sheet.mergeCells(5, 1, 5, 2);

  const firstRows = new Map<number, number>();
  for (const day of days) {
    const remark = remarks.find(item => item.startDate <= day.date && day.date <= item.endDate);
    if (remark?.subtotal && !firstRows.has(remark.id)) {
      const included = days.filter(item => remark.startDate <= item.date && item.date <= remark.endDate);
      const counted = included.filter(item => item.coverage !== "none").length;
      const rangeLabel = included.length === remark.totalDays ? `${included.length} 天` : `区间内 ${included.length}/${remark.totalDays} 天`;
      const label = ["活动小计", rangeLabel, counted < included.length ? `已汇总 ${counted} 天` : null,
        included.some(item => item.coverage !== "full") ? asOf : null].filter(Boolean).join(" ／ ");
      const subtotal = sheet.addRow([label, null, remark.name, ...metricCells(remark.subtotal)]);
      sheet.mergeCells(subtotal.number, 1, subtotal.number, 2);
      firstRows.set(remark.id, subtotal.number + 1);
    }
    const date = day.coverage === "partial" ? `${day.date} · ${asOf}` : day.date;
    sheet.addRow([weekday(day.date), date, null, ...(day.metrics ? metricCells(day.metrics) : ["等待汇总"])]);
  }

  for (const remark of remarks) {
    const first = firstRows.get(remark.id);
    if (first === undefined || !remark.daysInRange) continue;
    const last = first + remark.daysInRange - 1;
    if (last > first) sheet.mergeCells(first, 3, last, 3);
    const cell = sheet.getCell(first, 3);
    cell.value = [remark.name, `${remark.startDate} 至 ${remark.endDate}`, remark.description].filter(Boolean).join("\n");
    cell.alignment = { wrapText: true, vertical: "top" };
  }

  sheet.columns.forEach((col, index) => {
    col.width = [18, 27, 46][index] ?? 18;
    if (index >= 3) col.numFmt = "#,##0.###############";
  });
  const bytes = await workbook.xlsx.writeBuffer();
  return new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function downloadDailyReportWorkbook(file: Blob, { from, to }: DailyReportSnapshot) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  try {
    link.href = url;
    link.download = `经营日报_${from}_${to}.xlsx`;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

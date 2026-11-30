"use client";

/** ST-76 / TX-26：列表、卡片、记录里的时间。今年「11-05 14:30」，不是今年「2025-11-05 14:30」（「今年」按业务时区算）；
 * 悬停看到分钟的完整时间「2026-11-05 14:30」，<time dateTime> 保留完整时刻（CP-43）。
 * <ListTime value={row.createdAt} />          默认辅助字号、弱文字色、等宽数字
 * <ListTime value={row.changedAt} primary />  时间是这条记录的主键时（操作记录、调价历史）：正文字号，颜色跟所在行，格式照样短
 * value 传原始值：后端 ISO、无时区的存储时刻或毫秒。空值写「—」，解析不了写「时间待核验」，这两种不带悬停。
 * 时区不在这里写，由列头或区块角落写一次（TX-25）。完整时间只在鼠标悬停时出现：时间本身不占 Tab 停靠点；Cell 只在文字被截断时才能聚焦，
 * 短时间不会被截断，所以放进 Cell 的 sub 也不会让键盘拿到完整时间。
 * 详情抽屉里的单值、确认框写到分钟，用 businessStamp / formatBusinessTimeCompact，不用它；导出、输入框、发给后端的值不经过它。
 */
import { useSyncExternalStore } from "react";
import { businessListTime, businessZone, subscribeBusinessZone } from "@/lib/admin/business-time";

export function ListTime({ value, primary, timeZone, full }: { value: unknown; primary?: boolean; timeZone?: string; full?: boolean }) {
  useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone);
  const time = businessListTime(value, timeZone);
  if (!time.iso) return <span className="rd-list-time" data-primary={primary ? "" : undefined}>{time.short}</span>;
  return <time className="rd-list-time" data-primary={primary ? "" : undefined} dateTime={time.iso} title={time.full}>{full ? time.full : time.short}</time>;
}

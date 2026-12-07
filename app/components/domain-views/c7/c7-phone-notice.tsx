"use client";

/**
 * 详情页头下面的号码提醒（画板 04 ⑩⑪⑬⑮⑯⑱）。TODO(ui-c7detail)：内容在这个文件里做，外框已经把它放在
 * 待确认条下面、汇总带上面（画板 04 ⑱ 的顺序）。detail.phoneNotice 为 null 时不显示。
 * 「关闭提醒」「换号」是写操作：没有修改权限时隐藏，writeBlocked 有值时停用并写原因。
 */
import type { RobotDetail } from "@/lib/admin/robots-api";

export function C7PhoneNotice({ detail, canWrite, writeBlocked, reload }: { detail: RobotDetail; canWrite: boolean; writeBlocked?: string; reload: () => void }) {
  void detail; void canWrite; void writeBlocked; void reload;
  return null;
}

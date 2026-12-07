"use client";

/**
 * 新建机器人抽屉（画板 03）。TODO(ui-c7create)：抽屉本身由 ui-c7create 在这个文件里做，现在是空壳。
 * 打开方式统一走 useC7CreateEntry().openCreate({ sponsor })，列表页头「新建机器人」和团队页签「给它建下级」都用它。
 */
import type { RobotRef } from "@/lib/admin/robots-api";

export interface C7CreateDrawerProps {
  /** 预填的上级（团队页签「给它建下级」传当前机器人）；列表页头打开时不传。 */
  sponsor?: RobotRef;
  onClose: () => void;
  /** 建成后（读回详情）交给外框，外框跳到它的详情页。 */
  onCreated: (userNo: string) => void;
}

export function C7CreateDrawer(props: C7CreateDrawerProps) {
  void props;
  return null;
}

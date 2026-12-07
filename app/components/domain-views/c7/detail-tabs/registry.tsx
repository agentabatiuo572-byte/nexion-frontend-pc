"use client";

/**
 * 详情页签注册表（画板 04 页签条，10 个，以画板为准）。顺序就是页签条的顺序。
 * count 是页签上的待处理数：超过 99 写 99+，0 不显示（c7Count）。加内容只改各自的页签文件，不改这里。
 */
import type { ComponentType } from "react";
import type { RobotDetail } from "@/lib/admin/robots-api";
import type { C7DetailTab } from "../c7-detail-context";
import { C7OverviewTab } from "./overview";
import { C7FundsTab } from "./funds";
import { C7RankTab } from "./rank";
import { C7DevicesTab } from "./devices";
import { C7TeamTab } from "./team";
import { C7OrdersTab } from "./orders";
import { C7WithdrawalsTab } from "./withdrawals";
import { C7SupportTab } from "./support";
import { C7ApplicationsTab } from "./applications";
import { C7LogsTab } from "./logs";

export interface C7DetailTabEntry {
  id: C7DetailTab;
  label: string;
  count?: (detail: RobotDetail) => number;
  Panel: ComponentType;
}

export const C7_DETAIL_TABS: readonly C7DetailTabEntry[] = [
  { id: "overview", label: "概览", Panel: C7OverviewTab },
  { id: "funds", label: "资金", Panel: C7FundsTab },
  { id: "rank", label: "团队等级", Panel: C7RankTab },
  { id: "devices", label: "设备", Panel: C7DevicesTab },
  { id: "team", label: "团队", Panel: C7TeamTab },
  { id: "orders", label: "订单", Panel: C7OrdersTab },
  { id: "withdrawals", label: "提现", count: (detail) => detail.pendingWithdrawals, Panel: C7WithdrawalsTab },
  { id: "support", label: "专属客服", Panel: C7SupportTab },
  { id: "applications", label: "申请", count: (detail) => detail.pendingAmbassadorApplications, Panel: C7ApplicationsTab },
  { id: "logs", label: "操作记录", Panel: C7LogsTab },
];

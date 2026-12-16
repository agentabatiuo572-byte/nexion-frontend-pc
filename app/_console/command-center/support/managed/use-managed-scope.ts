"use client";

import { readSupportRoster } from "@/lib/admin/m-client";
import { supportContractMalformed } from "@/lib/admin/m-support-read-contract";
import { supportAnalyticsClient, type SupportAnalyticsAgent } from "@/lib/admin/support-analytics-client";
import { supportGroupClient } from "@/lib/admin/support-group-client";
import type { SupportHomeEntryProps } from "../home-context";
import { readHomeFirstPage, useSupportHomeScope, useSupportRead, type SupportHomeScope } from "../use-support-read";
import type { ManagedGroupOption } from "./types";

// 每个筛选独立持有查询版本。换版时整项从头读，不保留前一版的任何一页。
export function readManagedAgents(filter: "ALL" | "FIRST_CONTACT" | "DUE", groupId: string | undefined, signal: AbortSignal) {
  return readHomeFirstPage(async () => {
    const query = { view: "AGENTS", basis: "CURRENT_ASSET", category: "BOUND", filter, groupId, pageSize: 100, signal } as const;
    const first = await supportAnalyticsClient.query({ ...query, pageNum: 1 });
    const rows = new Map<number, SupportAnalyticsAgent>();
    let page = first;
    for (;;) {
      if (page.scopeSummary.mode !== "MANAGED" || (groupId && !page.scopeSummary.groups.some(g => g.groupId === groupId))) {
        throw new Error("SUPPORT_READ_SCOPE_INVALID");
      }
      if (page.view !== "AGENTS" || page.total === null || page.total !== first.total || !page.queryVersion
          || page.recordsStatus !== "AVAILABLE") supportContractMalformed("home.agents");
      for (const agent of page.records) {
        const id = Number(agent.accountId);
        if (!Number.isSafeInteger(id) || rows.has(id)) supportContractMalformed("home.agentId");
        rows.set(id, agent);
      }
      if (!page.canContinue) break;
      page = await supportAnalyticsClient.query({ ...query, pageNum: page.pageNum + 1, expectedVersion: page.queryVersion });
    }
    if (rows.size !== first.total) supportContractMalformed("home.agentCount");
    return { rows, asOf: first.asOf, groups: first.scopeSummary.groups };
  }, signal);
}

type Directory = { groups: ManagedGroupOption[]; memberIds?: Set<number> };

async function readDirectory(scope: SupportHomeScope, signal: AbortSignal): Promise<Directory> {
  if (scope.m1) {
    const groups = await supportGroupClient.groups(signal);
    if (groups.some(group => group.supervisorAdminId !== String(scope.adminId))) throw new Error("SUPPORT_READ_SCOPE_INVALID");
    return { groups };
  }
  // 只有 M3：不能读 M1 组目录、名册。只用获准的工作台统计核对范围和裁剪兼任并集，不展示人员表。
  const { rows, groups } = await readManagedAgents("ALL", undefined, signal);
  const memberIds = new Set<number>();
  const groupIds = new Set(groups.map(group => group.groupId));
  for (const [id, { account }] of rows) {
    if (account.memberState === "GROUPED" && account.groupId && groupIds.has(account.groupId)
        && (!scope.state.groupId || scope.state.groupId === account.groupId)) {
      memberIds.add(id);
    }
  }
  return { groups: groups.map(g => ({ id: g.groupId, name: g.name || "组名未同步" })), memberIds };
}

export function useManagedScope(home: SupportHomeEntryProps) {
  const scope = useSupportHomeScope(home.state, home.refreshKey);
  const directory = useSupportRead(scope.key, home.refreshKey, async signal => ({
    ...await readDirectory(scope, signal), refreshKey: home.refreshKey,
  }));
  const groups = directory.data?.groups ?? [];
  const missing = !!home.state.groupId && !groups.some(group => group.id === home.state.groupId);
  const ready = groups.length > 0 && !missing;
  // 手动刷新时先完成这一次范围核对，再用同一刷新序号驱动其余读数。
  return { scope: { ...scope, refreshKey: directory.data?.refreshKey ?? home.refreshKey }, directory, groups, missing, ready };
}

export function useManagedRoster(scope: SupportHomeScope) {
  const { groupId } = scope.state;
  return useSupportRead(scope.m1 ? scope.key : null, scope.refreshKey, async signal => {
    // M1 名册本身按 MANAGED 读，不含兼任组外的本人；单组再按本次组详情的成员编号取交集。
    const [{ supportAgents }, detail] = await Promise.all([
      readSupportRoster(true), groupId ? supportGroupClient.detail(groupId, signal) : undefined,
    ]);
    if (detail && (detail.group.id !== groupId || detail.group.supervisorAdminId !== String(scope.adminId))) {
      throw new Error("SUPPORT_READ_SCOPE_INVALID");
    }
    const memberIds = new Set(detail ? detail.members.map(member => Number(member.adminId)) : supportAgents.map(agent => agent.adminId));
    const agents = supportAgents.filter(agent => memberIds.has(agent.adminId) && agent.status !== "disabled");
    const available = agents.filter(agent => agent.enabled !== false).length;
    return { memberIds, agents, available };
  });
}

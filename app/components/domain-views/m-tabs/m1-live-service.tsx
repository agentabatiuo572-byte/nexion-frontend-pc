"use client";

import { useEffect, useMemo, useState } from "react";
import { ListChecks } from "lucide-react";
import { ListBand, Conclusion, InlineRetry, Drawer, Decision, Button, Table, Th, Tr, Td } from "@/app/components/rd";
import { SupportAvatar, advisorAvatarPath } from "./support-avatar";
import type { SessionConvo } from "./data";
import type { MCtx } from "./types";

/** 时长（TX-27）：不满 1 小时写分钟，不满 2 天写小时和分钟，其余写天和小时。待跟进名单的等了、已分配、超期也用它。 */
export function durationText(ms: number): string {
  const minutes = Math.max(1, Math.round(Math.abs(ms) / 60000));
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} 小时${minutes % 60 ? ` ${minutes % 60} 分钟` : ""}` : `${Math.floor(hours / 24)} 天${hours % 24 ? ` ${hours % 24} 小时` : ""}`;
}

function parse<T>(raw: string | undefined): T[] {
  try { const rows = JSON.parse(raw ?? "[]"); return Array.isArray(rows) ? rows as T[] : []; } catch { return []; }
}

/** Same authorized roster and enabled/status predicate as the live card; no additional read permission. */
export function availableSupportRoster(ctx: MCtx) {
  const ready = ctx.pget("I.support.agentsAvailable") === "1";
  const failure = ctx.pget("I.support.agentsError");
  const state = ready ? "ready" : failure === "permission" ? "permission" : failure && failure !== "none" ? "error" : "loading";
  const rows = ready ? parse<{ adminId: number; name: string; enabled?: boolean; status?: string; assignedUserCount?: number; avatarAssetId?: string; avatarVersion?: number }>(ctx.pget("I.support.agents"))
    .filter(row => row.enabled !== false && row.status !== "disabled") : [];
  return { state, rows };
}

/**
 * M-40: what needs handling right now, above the business statistics. Built from the inbox and advisor
 * data the console already holds; each figure opens the list where it is handled. (Tickets are retired.)
 */
export function M1LiveService({ ctx, sessionsReachable, alertMinutes = ctx.unboundAlertMinutes ?? 5 }: { ctx: MCtx; sessionsReachable: boolean; alertMinutes?: number }) {
  const [now, setNow] = useState(() => Date.now());
  const [rosterOpen, setRosterOpen] = useState(false);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(timer); }, []);
  const conversationsReady = ctx.pget("I.session.conversationsAvailable") === "1";
  const conversationsLoading = !conversationsReady && !ctx.pget("I.session.conversationsError") && ctx.contentLoading;
  // An unread roster is not an empty one (BUG-122): 0 only comes from a successful read.
  const roster = availableSupportRoster(ctx);
  const agentsReady = roster.state === "ready", agentsFailed = roster.state === "error", agentsDenied = roster.state === "permission";
  // 没有名单权限时重读也读不到：结论只按会话判断，不提示重读名单。
  const failed = (!conversationsReady && !conversationsLoading) || agentsFailed;
  const loading = !failed && (conversationsLoading || roster.state === "loading");
  const unknown = failed || loading;
  const facts = useMemo(() => {
    const convos = parse<SessionConvo>(ctx.pget("I.session.convos")).filter((row) => !row.robot && !row.archived && (row.pendingReplyCount ?? 0) > 0);
    const customers = (rows: SessionConvo[]) => new Set(rows.map((row) => String(row.customerId ?? row.id))).size;
    const waiting = convos.filter((row) => !row.ownerUnbound), unassigned = convos.filter((row) => row.ownerUnbound);
    const oldest = Math.min(...convos.map((row) => row.pendingReplySince ?? Infinity));
    const agents = availableSupportRoster(ctx).rows;
    return {
      waiting: customers(waiting), unassigned: customers(unassigned), oldest: Number.isFinite(oldest) ? now - oldest : null,
      agents: agents.length,
    };
  }, [ctx, now]);
  const late = facts.oldest !== null && facts.oldest >= alertMinutes * 60000;
  const showConversationMetrics = conversationsReady && !loading;
  const showAgentCount = agentsReady && !loading;
  const waitTone = showConversationMetrics && late ? "warn" : "neutral";
  const dash = (ready: boolean, value: number | string) => ready ? value : "—";
  const pendingHref = sessionsReachable ? "/service/sessions?tab=pending" : undefined;
  const unassignedHref = sessionsReachable ? "/service/sessions?tab=unassigned" : undefined;
  return <section aria-label="实时服务" className="m1-live-service">
    <Conclusion state={unknown ? "unknown" : late ? "warn" : "neutral"} icon={!unknown && !late && (facts.waiting || facts.unassigned) ? ListChecks : undefined} hint={loading ? undefined : failed ? "重读会话或客服名单后再判断。" : facts.waiting || facts.unassigned ? "打开待回复或无人接待的客户，继续处理会话。" : "可核对分配、客户和负责组资料。"} explain="待回复和无人接待的客户按还没归档的会话算，同一客户只算一次。可接待人数是名单上能接待的人，不是空闲人数。">{loading ? "正在加载服务数据…" : failed ? "部分服务数据暂时读不到" : facts.waiting || facts.unassigned ? "有客户正在等待处理" : "当前没有待回复客户"}</Conclusion>
    <ListBand label="实时服务" mode="summary" items={[
      { key: "waiting", label: "待回复客户", dot: "neutral", value: dash(showConversationMetrics, facts.waiting), unit: showConversationMetrics ? "位" : undefined, href: pendingHref, explain: { label: "待回复客户的说明", content: "已绑定、有留言等回复的客户，同一客户只算一次。" } },
      { key: "oldest", label: "最长等待", dot: waitTone, tone: waitTone, value: !showConversationMetrics ? "—" : facts.oldest === null ? "无" : durationText(facts.oldest), href: pendingHref, explain: { label: "最长等待的说明", content: "从最早一条待回复留言算起；页面每 30 秒更新一次等待时长。" } },
      { key: "unassigned", label: "无人接待", dot: "neutral", value: dash(showConversationMetrics, facts.unassigned), unit: showConversationMetrics ? "位" : undefined, href: unassignedHref, explain: { label: "无人接待的说明", content: "发了消息、还没有专属客服的客户。全部还没分配的客户在「待分配」页签。" } },
      { key: "agents", label: "可接待专属客服", dot: "neutral", value: dash(showAgentCount, facts.agents), unit: showAgentCount ? "位" : undefined, explain: { label: "可接待专属客服的说明", content: "名册中已启用且未停用的专属客服人数，不是空闲席位。" }, onSelect: agentsReady ? () => setRosterOpen(true) : undefined, openLabel: "查看可接待专属客服名单", sub: agentsFailed ? <InlineRetry label="名单加载失败，重试" onRetry={() => void ctx.refreshContent().catch(() => ctx.toast("客服名单还是没有加载出来，请稍后重试。"))} /> : agentsDenied ? "没有查看客服名单的权限" : undefined },
    ]} />
    {rosterOpen && agentsReady && <Drawer open title="可接待专属客服" sub={`共 ${roster.rows.length} 位`} onClose={() => setRosterOpen(false)} footer={<Decision others={<Button type="button" onClick={() => setRosterOpen(false)}>返回工作台</Button>} />}>
      {roster.rows.length ? <Table label="可接待专属客服名单"><thead><Tr><Th scope="col">专属客服</Th><Th scope="col" align="right">现在服务</Th></Tr></thead><tbody>{roster.rows.map(row => <Tr key={row.adminId}>
        <Td><span className="m1-live-roster-name"><SupportAvatar name={row.name} path={row.avatarAssetId ? advisorAvatarPath(row.adminId) : undefined} version={row.avatarVersion} size={24} /><span title={row.name}>{row.name}</span></span></Td>
        <Td align="right">{row.assignedUserCount == null ? "—" : <>{row.assignedUserCount}<span className="rd-record-unit">位客户</span></>}</Td>
      </Tr>)}</tbody></Table> : <p className="rd-note">名册里现在没有可接待的专属客服。</p>}
    </Drawer>}
  </section>;
}

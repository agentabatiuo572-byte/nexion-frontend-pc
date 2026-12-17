"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ListChecks } from "lucide-react";
import { AdminIdentityCell, ListBand, Conclusion, InlineRetry, Drawer, Decision, Button, Table, Th, Tr, Td } from "@/app/components/rd";
import { focusFrame } from "@/app/components/rd/block-state";
import { SupportAvatar, advisorAvatarPath } from "./support-avatar";
import type { MSupportAgent } from "@/lib/admin/m-client";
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
  const rows = ready ? parse<MSupportAgent>(ctx.pget("I.support.agents"))
    .filter(row => row.enabled !== false && row.status !== "disabled") : [];
  return { state, rows, failure };
}

/**
 * M-40: what needs handling right now, above the business statistics. Built from the inbox and advisor
 * data the console already holds; each figure opens the list where it is handled. (Tickets are retired.)
 */
export function M1LiveService({ ctx, sessionsReachable, alertMinutes = ctx.unboundAlertMinutes ?? 5 }: { ctx: MCtx; sessionsReachable: boolean; alertMinutes?: number }) {
  const [now, setNow] = useState(() => Date.now());
  const [rosterOpen, setRosterOpen] = useState(false);
  useEffect(() => { setNow(Date.now()); const timer = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(timer); }, []);
  const conversationsReady = ctx.pget("I.session.conversationsAvailable") === "1";
  const conversationsFailure = ctx.pget("I.session.conversationsFailure");
  const conversationsDenied = !conversationsReady && conversationsFailure === "permission";
  const conversationsFailed = !conversationsReady && !conversationsDenied && (Boolean(conversationsFailure) || !ctx.contentLoading);
  const conversationsRetrying = ctx.liveSourceRefreshing.conversations;
  const rosterRetrying = ctx.liveSourceRefreshing.roster;
  // An unread roster is not an empty one (BUG-122): 0 only comes from a successful read.
  const roster = availableSupportRoster(ctx);
  const agentsReady = roster.state === "ready", agentsFailed = roster.state === "error", agentsDenied = roster.state === "permission";
  const failed = conversationsFailed && !conversationsRetrying || agentsFailed && !rosterRetrying;
  const loading = !failed && (!conversationsReady && !conversationsDenied || roster.state === "loading" || agentsFailed && rosterRetrying);
  const unknown = conversationsDenied || failed || loading;
  const facts = useMemo(() => {
    const summary = ctx.pget("I.session.summary");
    if (summary) {
      const { waiting, unassigned, oldest } = JSON.parse(summary) as { waiting: number; unassigned: number; oldest: number | null };
      return { waiting, unassigned, oldest: oldest === null ? null : now - oldest, agents: availableSupportRoster(ctx).rows.length };
    }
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
  const sectionRef = useRef<HTMLElement>(null);
  const retryButtonRefs = useRef<Partial<Record<"conversations" | "roster", HTMLButtonElement | null>>>({});
  const pendingKeyRef = useRef<{ source: "conversations" | "roster"; button: HTMLButtonElement } | null>(null);
  const pointerDownRef = useRef<"conversations" | "roster" | null>(null);
  const keyboardActivatingRef = useRef<{ source: "conversations" | "roster"; button: HTMLButtonElement } | null>(null);
  const keyboardRetryRef = useRef<{ source: "conversations" | "roster"; button: HTMLButtonElement } | null>(null);
  const prevStateRef = useRef({
    agentsReady,
    agentsFailed,
    agentsDenied,
    rosterRetrying,
    conversationsReady,
    conversationsFailed,
    conversationsDenied,
    conversationsRetrying,
  });

  const clearSource = (source: "conversations" | "roster") => {
    if (pendingKeyRef.current?.source === source) pendingKeyRef.current = null;
    if (pointerDownRef.current === source) pointerDownRef.current = null;
    if (keyboardActivatingRef.current?.source === source) keyboardActivatingRef.current = null;
    if (keyboardRetryRef.current?.source === source) keyboardRetryRef.current = null;
  };

  useLayoutEffect(() => () => {
    clearSource("roster"); clearSource("conversations");
  }, []);
  useLayoutEffect(() => {
    const prev = prevStateRef.current;
    prevStateRef.current = {
      agentsReady,
      agentsFailed,
      agentsDenied,
      rosterRetrying,
      conversationsReady,
      conversationsFailed,
      conversationsDenied,
      conversationsRetrying,
    };

    const settle = (
      source: "conversations" | "roster",
      itemKey: "waiting" | "agents",
      wasReady: boolean,
      isReady: boolean,
      wasDenied: boolean,
      isDenied: boolean,
      isFailed: boolean,
      wasRetrying: boolean | undefined,
      isRetrying: boolean | undefined,
    ) => {
      const tracked = keyboardRetryRef.current;
      if (!tracked || tracked.source !== source) return;
      if (!wasReady && isReady) {
        keyboardRetryRef.current = null;
        const active = document.activeElement;
        const stillHere = tracked.button.isConnected
          ? active === tracked.button
          : !active || active === document.body || !active.isConnected;
        if (!stillHere) return;
        const cell = sectionRef.current?.querySelector<HTMLElement>(`[data-item-key="${itemKey}"]`);
        if (!cell) return;
        const hit = cell.querySelector<HTMLElement>(".d-gtab-hit");
        if (hit && hit.getClientRects().length > 0) {
          hit.focus({ preventScroll: true });
          if (document.activeElement === hit) return;
        }
        const reading = cell.querySelector<HTMLElement>(".d-gtab-v");
        if (reading && focusFrame(reading)) return;
        focusFrame(cell);
        return;
      }
      if (!wasDenied && isDenied) {
        keyboardRetryRef.current = null;
        const active = document.activeElement;
        const stillHere = tracked.button.isConnected
          ? active === tracked.button
          : !active || active === document.body || !active.isConnected;
        if (!stillHere) return;
        const cell = sectionRef.current?.querySelector<HTMLElement>(`[data-item-key="${itemKey}"]`);
        if (!cell) return;
        const reading = cell.querySelector<HTMLElement>(".d-gtab-v");
        if (reading && focusFrame(reading)) return;
        focusFrame(cell);
        return;
      }
      if (!isFailed || (wasRetrying && !isRetrying)) {
        keyboardRetryRef.current = null;
      }
    };

    settle("roster", "agents", prev.agentsReady, agentsReady, prev.agentsDenied, agentsDenied, agentsFailed, prev.rosterRetrying, rosterRetrying);
    settle("conversations", "waiting", prev.conversationsReady, conversationsReady, prev.conversationsDenied, conversationsDenied, conversationsFailed, prev.conversationsRetrying, conversationsRetrying);
  }, [agentsReady, agentsFailed, agentsDenied, rosterRetrying, conversationsReady, conversationsFailed, conversationsDenied, conversationsRetrying]);

  if (conversationsDenied && agentsDenied) return null;

  const late = facts.oldest !== null && facts.oldest >= alertMinutes * 60000;
  const hasWaitingCustomers = Boolean(facts.waiting || facts.unassigned);
  const waitTone = conversationsReady && late ? "warn" : "neutral";
  const dash = (ready: boolean, value: number | string) => ready ? value : "—";
  const pendingHref = sessionsReachable && !conversationsDenied ? "/service/sessions?tab=pending" : undefined;
  const unassignedHref = sessionsReachable && !conversationsDenied ? "/service/sessions?tab=unassigned" : undefined;
  const conclusion = conversationsDenied ? "看不到会话，等待情况没法判断"
    : failed ? "部分服务数据暂时读不到"
    : loading ? "正在加载服务数据…"
    : hasWaitingCustomers ? "有客户正在等待处理" : "当前没有待回复客户";
  const hint = conversationsDenied ? "需要会话查看权限，请联系超级管理员开通。"
    : failed ? "在读不到的那一项下面点重试。"
    : loading ? undefined
    : hasWaitingCustomers ? "打开待回复或无人接待的客户，继续处理会话。" : "可核对分配、客户和负责组资料。";
  const conversationReadError = ctx.pget("I.session.conversationsError");
  const rosterReadError = ctx.pget("I.support.agentsReadError");
  // 读失败：「{对象}加载失败 · 原因」+「重试」（ST-34/37，TX-15 拼接用「 · 」、去句末句号）。
  // 失败文字在独立 role="alert"；「重试中…」放在本格常驻 role="status"（liveStatus），不切换 role，live region 不挂 aria-busy（M1-02、V3）。
  const failNote = (source: "conversations" | "roster", what: string, malformed: boolean, reason: string | undefined, retrying: boolean | undefined, onRetry: () => void) => {
    const why = malformed ? "收到的数据不完整，已停止显示" : reason?.replace(/[。.]$/, "");
    return <span
      onPointerDownCapture={() => {
        pointerDownRef.current = source;
        if (pendingKeyRef.current?.source === source) pendingKeyRef.current = null;
      }}
      onMouseDownCapture={() => {
        pointerDownRef.current = source;
        if (pendingKeyRef.current?.source === source) pendingKeyRef.current = null;
      }}
      onKeyDownCapture={(event) => {
        const button = retryButtonRefs.current[source];
        if (!button || event.target !== button || retrying) return;
        if ((event.key === "Enter" || event.key === " " || event.key === "Spacebar") && !event.altKey && !event.ctrlKey && !event.metaKey) {
          pointerDownRef.current = null;
          pendingKeyRef.current = { source, button };
        } else if (pendingKeyRef.current?.source === source) {
          pendingKeyRef.current = null;
        }
      }}
      onClickCapture={(event) => {
        const button = retryButtonRefs.current[source];
        const fromPointer = pointerDownRef.current === source;
        if (pointerDownRef.current === source) pointerDownRef.current = null;
        const fromKey = Boolean(button && pendingKeyRef.current?.source === source && pendingKeyRef.current.button === button);
        if (pendingKeyRef.current?.source === source) pendingKeyRef.current = null;
        if (!retrying && button && event.target === button && document.activeElement === button && !fromPointer && event.detail === 0 && (fromKey || event.nativeEvent.isTrusted)) {
          keyboardActivatingRef.current = { source, button };
        } else if (keyboardActivatingRef.current?.source === source) {
          keyboardActivatingRef.current = null;
        }
      }}
      onBlurCapture={(event) => {
        const button = retryButtonRefs.current[source];
        const leaving = Boolean(event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node))
          || document.activeElement !== button;
        if (!button || (button.isConnected && leaving)) {
          clearSource(source);
        }
      }}
    >
      {!retrying && <><span role="alert">{`${what}加载失败${why ? ` · ${why}` : ""}`}</span>{" "}</>}
      <InlineRetry
        ref={(node) => { retryButtonRefs.current[source] = node; }}
        aria-label={`重试读取${what}`}
        retrying={retrying}
        onRetry={() => {
          const button = retryButtonRefs.current[source];
          if (button && keyboardActivatingRef.current?.source === source && keyboardActivatingRef.current.button === button) {
            keyboardRetryRef.current = { source, button };
          } else if (keyboardRetryRef.current?.source === source) {
            keyboardRetryRef.current = null;
          }
          keyboardActivatingRef.current = null;
          onRetry();
        }}
      />
    </span>;
  };
  const conversationDeniedText = "没有查看会话的权限";
  const rosterDeniedText = "没有查看客服名单的权限";
  const conversationStatus = conversationsDenied ? conversationDeniedText : conversationsFailed
    ? failNote("conversations", "会话", conversationsFailure === "malformed", conversationReadError, conversationsRetrying, () => void ctx.refreshLiveSource("conversations")) : undefined;
  const rosterStatus = agentsDenied ? rosterDeniedText : agentsFailed
    ? failNote("roster", "名单", roster.failure === "malformed", rosterReadError, rosterRetrying, () => void ctx.refreshLiveSource("roster")) : undefined;
  return <section ref={sectionRef} aria-label="接待概况" className="m1-live-service">
    <Conclusion state={unknown ? "unknown" : late ? "warn" : "neutral"} icon={!unknown && !late && hasWaitingCustomers ? ListChecks : undefined} hint={hint} explain="待回复和无人接待的客户按还没归档的会话算，同一客户只算一次。可接待人数是名单上能接待的人，不是空闲人数。会话和客服名单在打开页面和点页头「刷新」时重读，等待时长每 30 秒更新。">{conclusion}</Conclusion>
    <ListBand label="接待概况" mode="summary" items={[
      { key: "waiting", label: "待回复客户", dot: "neutral", value: dash(conversationsReady, facts.waiting), unit: conversationsReady ? "位" : undefined, valueAriaLabel: !pendingHref && conversationsReady ? `待回复客户 ${facts.waiting} 位` : undefined, href: pendingHref, explain: { label: "待回复客户的说明", content: "已绑定、有留言等回复的客户，同一客户只算一次。" }, sub: conversationStatus, liveStatus: conversationsRetrying ? "重试中…" : conversationsDenied ? conversationDeniedText : "" },
      { key: "oldest", label: "最长等待", dot: waitTone, tone: waitTone, value: !conversationsReady ? "—" : facts.oldest === null ? "无" : durationText(facts.oldest), href: pendingHref, explain: { label: "最长等待的说明", content: "从最早一条待回复留言算起；页面每 30 秒更新一次等待时长。" } },
      { key: "unassigned", label: "无人接待", dot: "neutral", value: dash(conversationsReady, facts.unassigned), unit: conversationsReady ? "位" : undefined, href: unassignedHref, explain: { label: "无人接待的说明", content: "发了消息、还没有专属客服的客户。全部还没分配的客户在「待分配」页签。" } },
      { key: "agents", label: "可接待专属客服", dot: "neutral", value: dash(agentsReady, facts.agents), unit: agentsReady ? "位" : undefined, explain: { label: "可接待专属客服的说明", content: "名册中已启用且未停用的专属客服人数，不是空闲席位。" }, onSelect: agentsReady ? () => setRosterOpen(true) : undefined, openLabel: "查看可接待专属客服名单", sub: rosterStatus, liveStatus: rosterRetrying ? "重试中…" : agentsDenied ? rosterDeniedText : "" },
    ]} />
    {rosterOpen && agentsReady && <Drawer open title="可接待专属客服" sub={`共 ${roster.rows.length} 位`} onClose={() => setRosterOpen(false)} footer={<Decision others={<Button type="button" onClick={() => setRosterOpen(false)}>返回工作台</Button>} />}>
      {roster.rows.length ? <Table label="可接待专属客服名单"><thead><Tr><Th scope="col">专属客服</Th><Th scope="col" align="right">现在服务</Th></Tr></thead><tbody>{roster.rows.map(row => <Tr key={row.adminId}>
        <Td><span className="m1-live-roster-name"><SupportAvatar name={row.name} path={row.avatarAssetId ? advisorAvatarPath(row.adminId) : undefined} version={row.avatarVersion} size={24} /><AdminIdentityCell identity={row.nameIdentity} fallback={<span title={row.name}>{row.name}</span>} /></span></Td>
        <Td align="right">{row.assignedUserCount == null ? "—" : <>{row.assignedUserCount}<span className="rd-record-unit">位客户</span></>}</Td>
      </Tr>)}</tbody></Table> : <p className="rd-note">名册里现在没有可接待的专属客服。</p>}
    </Drawer>}
  </section>;
}

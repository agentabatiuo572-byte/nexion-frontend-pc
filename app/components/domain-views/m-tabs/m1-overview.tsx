"use client";

/**
 * M1 客服中心总览 — 指标只读、坐席与负载授权维护(helpdesk 设计稿布局),零新 mock。
 * 数字统一来源派生自 pget(I.support.* / I.session.*),与 M2/M3/M4 写的真写键同源。
 * 4 KPI(可点进台)+ 分类 SLA 达成与超时风险 + 坐席负载;调整负载 = 高敏配置(必填理由 → setParam + logAudit)。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { displayAdminError } from "@/lib/admin/error-messages";
import {
  type LoadConfig,
  type SessionConvo,
  type SupportSla,
  type SupportTicket,
} from "./data";
import { Button, Facts, Fact, IconTip } from "@/app/components/rd";
import { Icon, type IconName, Modal, Toggle } from "../design-kit";
import { catCN, MAvatar } from "./hd-ui";
import type { MCtx } from "./types";
import { customerIdentityDisplay } from "@/lib/admin/customer-phone";
import { useCustomerPhoneAccess } from "@/lib/admin/customer-phone-access";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { canAccessResolvedPath, resolveVisibleDomains } from "@/lib/nav/console-nav";
import { fetchMAdvisorBindingUsers, type MAdvisorAssignment, type MAdvisorBindingUser, type MSupportAgent } from "@/lib/admin/m-client";
import { commandForM1Retry, createM1PendingCommand, type M1PendingCommand } from "@/lib/admin/m1-pending-command";

const TICKET_KEY = "I.support.tickets";
const SLA_KEY = "I.support.sla";
const CONVO_KEY = "I.session.convos";
const AGENT_LIST_KEY = "I.support.agents";
const ASSIGNMENT_LIST_KEY = "I.support.advisorAssignments";
const LOAD_WARNINGS_KEY = "I.support.loadWarnings";
const LOAD_KEY = (f: string) => `I.support.load.${f}`;
const AGENT_CAP_KEY = (name: string) => `I.support.agent.${name}.cap`;

const BOUND_ASSIGNMENT_PAGE_SIZE = 8;
const SUPPORT_USER_PAGE_SIZE = 8;
const ACTIVE_TICKET_STATUSES = new Set<SupportTicket["status"]>(["open", "in_progress", "pending_user"]);

function clampPage(page: number, total: number, pageSize: number): number {
  return Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / pageSize)));
}

function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="row" style={{ alignItems: "center", gap: 8 }}>
      <span className="sub" style={{ flex: 1 }}>第 {page} / {pages} 页 · 匹配 {total} 人</span>
      <button type="button" className="btn btn-sec btn-sm" disabled={page <= 1} onClick={() => onPage(Math.max(1, page - 1))}>上一页</button>
      <button type="button" className="btn btn-sec btn-sm" disabled={page >= pages} onClick={() => onPage(Math.min(pages, page + 1))}>下一页</button>
    </div>
  );
}

function parseParamArray<T>(raw: string | undefined, fallback: T[]): T[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}
const numOr = (raw: string | undefined, fb: number) => {
  const n = Number(raw);
  return raw != null && raw !== "" && !Number.isNaN(n) ? n : fb;
};
const boolParam = (raw: string | undefined): boolean | null => (raw === "1" ? true : raw === "0" ? false : null);
const numParam = (raw: string | undefined): number | null => {
  const n = Number(raw);
  return raw != null && raw !== "" && Number.isFinite(n) ? n : null;
};

function loadConfigFromBackendParams(pget: (key: string) => string | undefined): LoadConfig | null {
  const version = numParam(pget(LOAD_KEY("version")));
  const autoBalance = boolParam(pget(LOAD_KEY("autoBalance")));
  const defaultCap = numParam(pget(LOAD_KEY("defaultCap")));
  const burstCap = numParam(pget(LOAD_KEY("burstCap")));
  const warnPct = numParam(pget(LOAD_KEY("warnPct")));
  const quietHourBalance = boolParam(pget(LOAD_KEY("quietHourBalance")));
  const overflowQueue = pget(LOAD_KEY("overflowQueue"));
  if (
    version == null ||
    version < 1 ||
    autoBalance == null ||
    defaultCap == null ||
    burstCap == null ||
    warnPct == null ||
    quietHourBalance == null ||
    overflowQueue == null ||
    overflowQueue.trim() === ""
  ) {
    return null;
  }
  return { version, autoBalance, defaultCap, burstCap, warnPct, quietHourBalance, overflowQueue };
}

function isActiveTicket(ticket: SupportTicket): boolean {
  return ticket.status === "open" || ticket.status === "in_progress" || ticket.status === "pending_user";
}

function slaRisk(tickets: SupportTicket[], rule: SupportSla, now = Date.now()): { lvl: string; pct: number; n: number } {
  const active = tickets.filter((ticket) => ticket.category === rule.category && isActiveTicket(ticket));
  if (active.length === 0) return { lvl: "无在途", pct: 0, n: 0 };
  const maxRatio = active.reduce((highest, ticket) => {
    const createdAt = Number(ticket.createdAt) || now;
    const firstAgentReplyAt = ticket.messages.find((message) => message.author === "agent")?.ts;
    const firstResponseElapsed = Math.max(0, (firstAgentReplyAt || now) - createdAt);
    const resolutionElapsed = Math.max(0, now - createdAt);
    const firstResponseRatio = firstResponseElapsed / Math.max(1, rule.firstResponseMins * 60_000);
    const resolutionRatio = resolutionElapsed / Math.max(1, rule.resolutionHours * 3_600_000);
    return Math.max(highest, firstResponseRatio, resolutionRatio);
  }, 0);
  const pct = Math.round(maxRatio * 100);
  return { lvl: pct >= 100 ? "已超时" : pct >= 80 ? "临近" : "达成", pct, n: active.length };
}

function SlaBar({ pct, tone }: { pct: number; tone: string }) {
  return (
    <div style={{ flex: 1, height: 6, background: "var(--surface-3)", borderRadius: 999, overflow: "hidden" }}>
      <div style={{ width: `${Math.min(100, pct)}%`, height: "100%", background: tone, borderRadius: 999 }} />
    </div>
  );
}

function userIdOf(profile: MAdvisorBindingUser): number {
  return Number.isSafeInteger(profile.userId) && profile.userId > 0 ? profile.userId : 0;
}

function userNoOf(profile: MAdvisorBindingUser): string {
  return profile.userNo || `U${String(profile.userId).padStart(8, "0")}`;
}

function isDedicatedSupportAgent(agent: MSupportAgent): boolean {
  return agent.assignmentEligible === true;
}

function isSupportSupervisor(agent: MSupportAgent | null | undefined): boolean {
  return Boolean(agent?.seatType === "MANAGER" || agent?.position.includes("主管"));
}

function seatLabel(position: string): string {
  return position.includes("主管") || position === "MANAGER" || position === "SUPERVISOR" ? "客服主管（管理资格）" : "专属客服";
}

export function M1Overview({ ctx }: { ctx: MCtx }) {
  const { pget } = ctx;
  const [showLoad, setShowLoad] = useState(false);
  const [showSeatRoles, setShowSeatRoles] = useState(false);
  const [showUserAssign, setShowUserAssign] = useState(false);
  const [assignAgent, setAssignAgent] = useState<MSupportAgent | null>(null);
  const operatorName = useAdminAuth((s) => s.operator || s.session?.operator || s.session?.username || "");
  const currentRole = useAdminAuth((s) => s.session?.role ?? s.role);
  const currentAdminId = useAdminAuth((s) => s.session?.adminId ?? 0);
  const authorities = useAdminAuth((s) => s.session?.authorities);
  const currentRoleKey = String(currentRole);

  const tickets = useMemo(() => parseParamArray<SupportTicket>(pget(TICKET_KEY), []), [ctx.params, pget]);
  const sla = useMemo(() => parseParamArray<SupportSla>(pget(SLA_KEY), []), [ctx.params, pget]);
  const convos = useMemo(() => parseParamArray<SessionConvo>(pget(CONVO_KEY), []), [ctx.params, pget]);
  const supportAgents = useMemo(() => parseParamArray<MSupportAgent>(pget(AGENT_LIST_KEY), []), [ctx.params, pget]);
  const supportAgentsAvailable = pget("I.support.agentsAvailable") === "1";
  const ticketsAvailable = pget("I.support.ticketsAvailable") === "1";
  const conversationsAvailable = pget("I.session.conversationsAvailable") === "1";
  const supportAgentsError = pget("I.support.agentsError") ?? "unavailable";
  const supportAgentsPending = !supportAgentsAvailable && supportAgentsError === "none";
  const advisorAssignments = useMemo(() => parseParamArray<MAdvisorAssignment>(pget(ASSIGNMENT_LIST_KEY), []), [ctx.params, pget]);
  const loadWarnings = useMemo(() => parseParamArray<string>(pget(LOAD_WARNINGS_KEY), []), [ctx.params, pget]);
  const currentSupportAgent = useMemo(
    () => supportAgents.find((agent) => agent.adminId === currentAdminId) ?? null,
    [currentAdminId, supportAgents],
  );
  const isSuperAdmin = currentRoleKey === "superadmin" || currentRoleKey === "super";
  const canWriteM1 = isSuperAdmin || Boolean(authorities?.includes("service_m1_write"));
  const canManageSupportSeats = canWriteM1 && (isSuperAdmin || isSupportSupervisor(currentSupportAgent));
  const seatAssignmentAgents = useMemo(
    () => supportAgents.filter((agent) => agent.adminId > 0 && agent.assignmentEligible === true && !agent.busy),
    [supportAgents],
  );
  const assignableAgents = useMemo(
    () => seatAssignmentAgents.filter((agent) => isDedicatedSupportAgent(agent)),
    [seatAssignmentAgents],
  );
  const activeAdvisorAssignmentCount = advisorAssignments.filter((row) => !row.robot && row.status === "ACTIVE").length;

  const openTickets = tickets.filter((t) => ACTIVE_TICKET_STATUSES.has(t.status)).length;
  const pendingUser = tickets.filter((t) => t.status === "pending_user").length;
  const liveSessions = convos.filter((c) => !c.robot && c.status === "open" && !c.archived).length;
  const pendingReplies = convos.filter((c) => !c.robot && c.status === "open" && !c.archived && c.unread > 0).length;

  const loadCfg = useMemo(() => loadConfigFromBackendParams(pget), [ctx.params, pget]);

  const knownAgentNames = new Set(supportAgents.map((agent) => agent.name));
  const unassignedLoadCount = tickets.filter((ticket) => isActiveTicket(ticket) && !knownAgentNames.has(ticket.owner)).length
    + convos.filter((convo) => !convo.robot && convo.status === "open" && !knownAgentNames.has(convo.owner)).length;
  const loadRows = supportAgents.map((a) => {
    const openTk = tickets.filter((t) => t.owner === a.name && isActiveTicket(t)).length;
    const openCv = convos.filter((c) => !c.robot && c.owner === a.name && c.status === "open").length;
    const assignments = advisorAssignments.filter((row) => !row.robot && row.agentAdminId === a.adminId && row.status === "ACTIVE").length;
    const total = openTk + openCv;
    const cap = numOr(pget(AGENT_CAP_KEY(a.name)), a.maxConcurrent || loadCfg?.defaultCap || 0);
    const busy = Boolean(a.busy);
    const util = Math.round((total / Math.max(1, cap)) * 100);
    // 同时接待上限为「不限」时只显示数量，不显示分母、刻度和使用率。
    const unlimited = a.maxConcurrent === null;
    return { id: a.id, agent: a, name: a.name, role: seatLabel(a.position), enabled: a.enabled, openTk, openCv, total, cap, busy, util, assignments, unlimited };
  }).sort((x, y) => y.util - x.util);
  const busyCount = loadRows.filter((r) => r.busy).length;
  const maxLoad = Math.max(1, ...loadRows.map((l) => Math.max(l.total, l.cap)));

  const kpis: Array<{ label: string; val: number | null; sub: string; icon: IconName; tone: boolean; to: string }> = [
    { label: "活跃工单", val: ticketsAvailable ? openTickets : null, sub: "待处理 + 处理中 + 待补充", icon: "doc", tone: true, to: "/service/tickets?scope=active" },
    { label: "待用户补充", val: ticketsAvailable ? pendingUser : null, sub: "等待用户回传", icon: "clock", tone: false, to: "/service/tickets?scope=active&status=pending_user" },
    { label: "进行中会话", val: conversationsAvailable ? liveSessions : null, sub: "实时接待中", icon: "users", tone: true, to: "/service/sessions?seg=active" },
    { label: "待客服回复", val: conversationsAvailable ? pendingReplies : null, sub: "用户已发待回", icon: "bell", tone: false, to: "/service/sessions?seg=unread" },
  ];

  return (
    <div
      data-m1-roster-state={supportAgentsPending ? "pending" : supportAgentsAvailable ? "available" : "fail-closed"}
      style={{ display: "flex", flexDirection: "column", gap: 16 }}
    >
      <div className="m-toolbar">
        <span className="dim" style={{ fontSize: 13 }}>工单和会话的实时概况 · 已分配服务用户 {activeAdvisorAssignmentCount}</span>
        <span className="sp" />
        {canWriteM1 && (
          <button
            type="button"
            className="btn btn-sec btn-sm"
            disabled={!supportAgentsAvailable || !canManageSupportSeats}
            title={supportAgentsPending
              ? "客服数据正在同步,请稍候"
              : !supportAgentsAvailable
                ? "客服数据暂不可用,请刷新后重试"
              : canManageSupportSeats
                ? "接待资格和主管资格在「运营账号与权限」里设置"
                : "只有超级管理员或客服主管可以分配客服"}
            onClick={() => setShowSeatRoles(true)}
          >
            <Icon name="users" size={16} />
            客服资格
          </button>
        )}
        <Link href="/service/tickets" className="btn btn-sec btn-sm">
          <Icon name="doc" size={16} />
          进客服工单
        </Link>
        <Link href="/service/sessions" className="btn btn-pri btn-sm">
          <Icon name="users" size={16} />
          进会话台
        </Link>
      </div>

      {loadWarnings.length > 0 && (
        <div className="itint" role="status">
          <div style={{ fontSize: 13 }}>部分信息暂未同步:{loadWarnings.join("、")}</div>
          <div className="dim2" style={{ fontSize: 11.5, marginTop: 4 }}>其余可用信息仍会正常显示;请稍后刷新重试。</div>
        </div>
      )}

      {supportAgentsPending && (
        <div className="itint" role="status" aria-live="polite">
          <div style={{ fontSize: 13 }}>客服数据正在同步,请稍候。</div>
          <div className="dim2" style={{ fontSize: 11.5, marginTop: 4 }}>加载完成后会显示客服名单。</div>
        </div>
      )}

      {!supportAgentsAvailable && !supportAgentsPending && (
        <div className="itint" role="alert">
          <div style={{ fontSize: 13 }}>
            {supportAgentsError === "permission" ? "你没有查看客服名单的权限。" : "客服数据加载失败，暂时不能调整客服和接待量。"}
          </div>
          <div className="dim2" style={{ fontSize: 11.5, marginTop: 4 }}>
            {supportAgentsError === "permission" ? "请联系管理员核对 service_m1_read 权限。" : "这不是客服管理权限不足;系统已停止使用空名册推断权限,请刷新后重试。"}
          </div>
        </div>
      )}

      <div className="m1-kpis">
        {kpis.map((k) => (
          <Link key={k.label} href={k.to} className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 12, textDecoration: "none", color: "inherit" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 12.5, color: "var(--ink-3)" }}>{k.label}</span>
              <span style={{ width: 30, height: 30, borderRadius: 9, display: "grid", placeItems: "center", background: k.tone ? "var(--m-hd-soft)" : "var(--surface-2)", color: k.tone ? "var(--m-hd-2)" : "var(--ink-3)" }}>
                <Icon name={k.icon} size={16} />
              </span>
            </div>
            <div>
              <div className="tnum" style={{ fontSize: 30, fontWeight: 500, letterSpacing: "-0.02em", lineHeight: 1, color: "var(--ink)" }}>{k.val == null ? "不可用" : k.val}</div>
              <div style={{ fontSize: 12, color: "var(--ink-4)", marginTop: 6 }}>{k.sub}</div>
            </div>
          </Link>
        ))}
      </div>

      <div className="m1-cols">
        <div className="card">
          <div className="card-pad" style={{ paddingBottom: 6 }}>
            <div className="sec-h">
              <span className="t">处理时限监控</span>
              <span className="sp" />
              <span className="n">首响 / 解决</span>
            </div>
          </div>
          <div style={{ padding: "0 18px 14px" }}>
            {sla.map((row) => {
              const r = slaRisk(tickets, row);
              const tone = r.lvl === "已超时" ? "var(--m-urgent)" : r.lvl === "临近" ? "var(--m-high)" : "var(--m-ok)";
              return (
                <div key={row.category} className="m1-sla-row">
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 13, fontWeight: 500, color: "var(--ink)" }}>
                      {catCN(row.category)}
                    </span>
                    <span className="dim2" style={{ fontSize: 11.5 }}>在途 {r.n}</span>
                  </div>
                  <SlaBar pct={r.pct} tone={tone} />
                  <div style={{ textAlign: "right" }}>
                    <span style={{ fontSize: 12, color: tone, fontWeight: 500 }}>{r.lvl}</span>
                    <div className="dim2" style={{ fontSize: 11 }}>首响 {row.firstResponseMins} 分钟 / 解决 {row.resolutionHours} 小时</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          <div className="card-pad" style={{ paddingBottom: 6 }}>
            <div className="sec-h">
              <span className="t">客服负载</span>
              <span className="n">{busyCount} 忙 / {loadRows.length}</span>
              {loadCfg?.autoBalance && (
                <span className="chip" style={{ height: 18, fontSize: 11.5, color: "var(--m-hd-2)", background: "var(--m-hd-soft)", border: "none" }}>
                  <Icon name="gauge" size={12} />
                  自动平衡
                </span>
              )}
              {!loadCfg && (
                <span className="chip" style={{ height: 18, fontSize: 11.5, color: "var(--m-high)", background: "var(--m-high-soft)", border: "none" }}>
                  负载策略暂不可用 · 请刷新重试
                </span>
              )}
              <span className="sp" />
              <button
                type="button"
                className="btn btn-sec btn-sm"
                onClick={() => (loadCfg && supportAgentsAvailable && canManageSupportSeats ? setShowLoad(true) : ctx.toast(!supportAgentsAvailable ? "客服数据暂不可用,请刷新页面后重试" : loadCfg ? "当前账号无权调整客服负载" : "负载策略暂不可用,请刷新页面后重试"))}
                disabled={!loadCfg || !supportAgentsAvailable || !canManageSupportSeats}
                title={supportAgentsPending ? "客服数据正在同步,请稍候" : !supportAgentsAvailable ? "客服数据暂不可用,请刷新页面后重试" : !loadCfg ? "负载策略暂不可用,请刷新页面后重试" : canManageSupportSeats ? "调整客服容量与自动平衡策略" : "只有超级管理员或客服主管可以调整"}
              >
                <Icon name="gauge" size={16} />
                调整负载
              </button>
            </div>
          </div>
          <div style={{ padding: "0 18px 16px" }}>
            {unassignedLoadCount > 0 && (
              <div className="itint" style={{ marginTop: 10 }}>
                <div style={{ fontSize: 13 }}>待归属或名册外工作 {unassignedLoadCount} 项</div>
                <div className="dim2" style={{ fontSize: 11.5, marginTop: 4 }}>这些在途工单或会话不会计入具体客服利用率;请到客服工单或会话台分配负责人。</div>
              </div>
            )}
            {!supportAgentsAvailable ? (
              <div className="itint" style={{ marginTop: 10 }}>
                <div style={{ fontSize: 13 }}>客服负载数据暂不可用</div>
                <div className="dim2" style={{ fontSize: 11.5, marginTop: 4 }}>加载失败，这不代表没有客服。</div>
              </div>
            ) : loadRows.length === 0 ? (
              <div className="itint" style={{ marginTop: 10 }}>
                <div style={{ fontSize: 13 }}>暂无客服客服</div>
                <div className="dim2" style={{ fontSize: 11.5, marginTop: 4 }}>客服名单就是角色为「客服」的后台账号，请先在「运营账号与权限」给账号分配客服角色。</div>
              </div>
            ) : loadRows.map((l) => {
              const warnPct = loadCfg?.warnPct ?? 101;
              const tone = l.unlimited ? "var(--m-ok)" : l.util >= 100 ? "var(--m-urgent)" : l.util >= warnPct ? "var(--m-high)" : l.util >= 50 ? "var(--m-hd-2)" : "var(--m-ok)";
              return (
                <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 11, padding: "10px 0", borderTop: "1px solid var(--border)" }}>
                  <MAvatar name={l.name} size="sm" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 500, color: "var(--ink)" }}>{l.name}</span>
                      <span className="dim2" style={{ fontSize: 11.5 }}>{l.role}</span>
                      {!l.enabled && (
                        <span className="chip" style={{ height: 18, fontSize: 11.5, color: "var(--ink-3)", background: "var(--surface-3)", border: "none" }}>未启用</span>
                      )}
                      {l.busy && (
                        <span className="chip" style={{ height: 18, fontSize: 11.5, color: "var(--m-high)", background: "var(--m-high-soft)", border: "none" }}>暂停接派单</span>
                      )}
                    </div>
                    <div style={{ height: 6, background: "var(--surface-3)", borderRadius: 999, marginTop: 6, overflow: "hidden", position: "relative" }}>
                      <div style={{ width: `${Math.min(100, (l.total / Math.max(1, l.unlimited ? maxLoad : l.cap)) * 100)}%`, height: "100%", background: tone, borderRadius: 999, transition: "width .3s" }} />
                      {!l.unlimited && <div style={{ position: "absolute", left: `${(l.cap / maxLoad) * 100}%`, top: -2, bottom: -2, width: 1, background: "var(--border-strong)" }} />}
                    </div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", minWidth: 118, gap: 4 }}>
                    <span className="tnum" style={{ fontSize: 13, color: tone, fontWeight: 500 }}>{l.unlimited ? "不限" : `${l.util}%`}</span>
                    <span className="mono dim2" style={{ fontSize: 11.5 }}>{l.unlimited ? l.total : `${l.total} / ${l.cap}`} · {l.openTk}单 {l.openCv}话</span>
                    <span className="dim2" style={{ fontSize: 11.5 }}>服务用户 {l.assignments}</span>
                    {canManageSupportSeats && (
                      <button
                        type="button"
                        className="btn btn-sec btn-sm"
                        disabled={!l.agent.assignmentEligible || l.agent.busy || l.agent.adminId <= 0 || !isDedicatedSupportAgent(l.agent)}
                        title={isDedicatedSupportAgent(l.agent) ? "给此专属客服绑定服务用户" : "只有专属客服可以绑定服务用户"}
                        onClick={() => {
                          setAssignAgent(l.agent);
                          setShowUserAssign(true);
                        }}
                        style={{ marginTop: 2 }}
                      >
                        绑定用户
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <p className="dim2" style={{ fontSize: 12, lineHeight: 1.6, margin: 0 }}>
        <b style={{ color: "var(--ink-3)", fontWeight: 500 }}>使用说明</b>:概况数字和 处理时限进度仅用于查看;进入客服工单或会话台处理用户问题。只有超级管理员或客服主管能调整客服与负载策略,所有调整都会记录操作者和理由。
      </p>

      {showLoad && loadCfg && <LoadConfigModal ctx={ctx} loadCfg={loadCfg} rows={loadRows} onClose={() => setShowLoad(false)} />}
      {showSeatRoles && (
        <SupportSeatRoleModal
          ctx={ctx}
          operatorName={operatorName}
          currentRole={currentRoleKey}
          currentAdminId={currentAdminId}
          agents={seatAssignmentAgents}
          canManage={canManageSupportSeats}
          onClose={() => setShowSeatRoles(false)}
        />
      )}
      {showUserAssign && (
        <SeatAssignmentModal
          ctx={ctx}
          agents={assignableAgents}
          initialAgent={assignAgent}
          canManage={canManageSupportSeats}
          onClose={() => {
            setShowUserAssign(false);
            setAssignAgent(null);
          }}
        />
      )}
    </div>
  );
}

/* ============ 坐席负载调度弹窗(高敏 · 必填理由 · setParam 真写 + 审计)============ */
type LoadRow = { id: string; agent: MSupportAgent; name: string; role: string; enabled: boolean; total: number; cap: number; busy: boolean; util: number; assignments: number; unlimited: boolean };

function LoadConfigModal({ ctx, loadCfg, rows, onClose }: { ctx: MCtx; loadCfg: LoadConfig; rows: LoadRow[]; onClose: () => void }) {
  const [autoBalance, setAutoBalance] = useState(loadCfg.autoBalance);
  const [defaultCap, setDefaultCap] = useState(String(loadCfg.defaultCap));
  const [burstCap, setBurstCap] = useState(String(loadCfg.burstCap));
  const [warnPct, setWarnPct] = useState(String(loadCfg.warnPct));
  const [quietHour, setQuietHour] = useState(loadCfg.quietHourBalance);
  const [overflow, setOverflow] = useState(loadCfg.overflowQueue);
  const [caps, setCaps] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.id, String(r.cap)])));
  const [busyMap, setBusyMap] = useState<Record<string, boolean>>(() => Object.fromEntries(rows.map((r) => [r.id, r.busy])));
  const [reason, setReason] = useState("");
  const [noChangeMessage, setNoChangeMessage] = useState("");
  const [writeOutcomeUnknown, setWriteOutcomeUnknown] = useState(false);
  const [saving, setSaving] = useState<"config" | "rebalance" | null>(null);
  // Props may refresh after an uncertain write. This modal keeps its opening read as the only editable baseline.
  const editBaselineRef = useRef({ loadCfg, rows });
  const pendingCommandRef = useRef<M1PendingCommand | null>(null);
  const commandInFlightRef = useRef(false);
  const pendingKind = pendingCommandRef.current?.kind;
  const inputsLocked = writeOutcomeUnknown || commandInFlightRef.current;
  const reasonOk = reason.trim().length >= 8 && reason.trim().length <= 200;

  useEffect(() => {
    setNoChangeMessage("");
    setWriteOutcomeUnknown(false);
  }, [autoBalance, defaultCap, burstCap, warnPct, quietHour, overflow, caps, busyMap]);

  const clamp = (v: string, lo: number, hi: number) => String(Math.max(lo, Math.min(hi, Math.round(Number(v) || 0))));

  async function save() {
    if (!reasonOk || saving || commandInFlightRef.current) return;
    const command = commandForM1Retry(pendingCommandRef.current, "config", () => {
      const baseline = editBaselineRef.current;
      const r = reason.trim();
      let changed = autoBalance !== baseline.loadCfg.autoBalance || quietHour !== baseline.loadCfg.quietHourBalance
        || Number(defaultCap) !== baseline.loadCfg.defaultCap || Number(burstCap) !== baseline.loadCfg.burstCap
        || Number(warnPct) !== baseline.loadCfg.warnPct || overflow.trim() !== baseline.loadCfg.overflowQueue;
      const agentState: Record<string, { cap: number; busy?: boolean; expectedProfileVersion?: number }> = {};
      for (const r2 of baseline.rows) {
        const nc = clamp(caps[r2.id] ?? String(r2.cap), 0, 40);
        agentState[r2.id] = { cap: Number(nc) };
        if (busyMap[r2.id] !== r2.busy) {
          agentState[r2.id].busy = Boolean(busyMap[r2.id]);
          agentState[r2.id].expectedProfileVersion = r2.agent.version;
        }
        if (Number(nc) !== r2.cap || busyMap[r2.id] !== r2.busy) changed = true;
      }
      if (!changed) {
        setNoChangeMessage("当前配置没有变化,无需保存。");
        ctx.toast("当前配置没有变化,无需保存");
        return null;
      }
      return createM1PendingCommand("config", JSON.stringify({
        expectedVersion: baseline.loadCfg.version, autoBalance,
        defaultCap: Number(clamp(defaultCap, 0, 40)), burstCap: Number(clamp(burstCap, 0, 40)),
        warnPct: Number(clamp(warnPct, 50, 100)), quietHourBalance: quietHour,
        overflowQueue: overflow.trim(), agentState,
      }), "调整客服接待量", r);
    });
    if (!command) return;
    pendingCommandRef.current = command;
    commandInFlightRef.current = true;
    setSaving("config");
    setWriteOutcomeUnknown(false);
    try {
      const ok = await ctx.setParam("I.support.load.__bulk", command.value, { action: command.action, reason: command.reason, commandKey: command.key });
      if (!ok) {
        setWriteOutcomeUnknown(true);
        return;
      }
      pendingCommandRef.current = null;
      ctx.toast("接待量设置已提交");
      onClose();
    } catch {
      setWriteOutcomeUnknown(true);
      ctx.toast("保存结果未知，请按原操作重试");
    } finally {
      commandInFlightRef.current = false;
      setSaving(null);
    }
  }

  async function rebalance() {
    if (saving || commandInFlightRef.current || !reasonOk) {
      if (!saving && !commandInFlightRef.current && !reasonOk) ctx.toast("手动均衡需先填变更理由(8-200 字)");
      return;
    }
    const command = commandForM1Retry(pendingCommandRef.current, "rebalance", () => {
      const baseline = editBaselineRef.current;
      return createM1PendingCommand("rebalance", JSON.stringify({
        expectedVersion: baseline.loadCfg.version,
        rows: baseline.rows.map((r) => ({ id: r.id, name: r.name, cap: r.cap, total: r.total, util: r.util })),
      }), "手动平衡客服接待量", reason.trim());
    });
    if (!command) return;
    pendingCommandRef.current = command;
    commandInFlightRef.current = true;
    setSaving("rebalance");
    setWriteOutcomeUnknown(false);
    try {
      const ok = await ctx.setParam("I.support.load.__rebalance", command.value, { action: command.action, reason: command.reason, commandKey: command.key });
      if (!ok) {
        setWriteOutcomeUnknown(true);
        return;
      }
      pendingCommandRef.current = null;
      ctx.toast("已手动平衡一次");
      onClose();
    } catch {
      setWriteOutcomeUnknown(true);
      ctx.toast("保存结果未知，请按原操作重试");
    } finally {
      commandInFlightRef.current = false;
      setSaving(null);
    }
  }
  const numField = (label: string, hint: string, val: string, set: (v: string) => void, min: number, max: number) => (
    <label className="row" style={{ justifyContent: "space-between", gap: 12, alignItems: "center" }}>
      <span><span style={{ fontSize: 13 }}>{label}</span><span className="sub" style={{ display: "block" }}>{hint}</span></span>
      <input className="fld mono" type="number" min={min} max={max} value={val} onChange={(e) => { if (!commandInFlightRef.current && !writeOutcomeUnknown) set(e.target.value); }} disabled={inputsLocked} style={{ width: 88, textAlign: "right" }} />
    </label>
  );

  return (
    <Modal
      title="客服负载调度"
      icon="gauge"
      wide
      onClose={() => { if (!commandInFlightRef.current) onClose(); }}
      footer={
        <div className="row" style={{ gap: 10, alignItems: "center", width: "100%" }}>
          <span className="sub" style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Icon name="shield" size={13} />接待量设置影响所有新会话的分配，修改和手动平衡都会记入操作记录
          </span>
          <div className="spacer" style={{ flex: 1 }} />
          <button type="button" className="btn btn-sec btn-sm" onClick={() => { if (!commandInFlightRef.current) onClose(); }} disabled={Boolean(saving)}>取消</button>
          <button type="button" className="btn btn-sec btn-sm" onClick={rebalance} disabled={Boolean(saving) || (inputsLocked && pendingKind !== "rebalance")}>{saving === "rebalance" ? "提交中…" : "立即手动平衡"}</button>
          <button type="button" className="btn btn-pri btn-sm" onClick={save} disabled={!reasonOk || Boolean(saving) || (inputsLocked && pendingKind !== "config")}>{saving === "config" ? "提交中..." : writeOutcomeUnknown ? "使用同一命令重试" : `保存${!reasonOk ? " · 需填理由" : ""}`}</button>
        </div>
      }
    >
      {noChangeMessage && (
        <div className="itint" role="status" style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 13 }}>{noChangeMessage}</div>
          <div className="dim2" style={{ fontSize: 11.5, marginTop: 4 }}>请修改至少一项配置后再保存,或点击取消返回。</div>
        </div>
      )}
      {writeOutcomeUnknown && (
        <div className="itint" role="alert" style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 13 }}>写入失败或结果未知,输入已保留。</div>
          <p className="rd-note">结果未知，请按原操作重试（不会重复执行）；要改别的，请取消后重新打开。</p>
        </div>
      )}
      <div className="mcol" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 22 }}>
        <div className="col" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="sub" style={{ fontWeight: 600 }}>全局策略</div>
          <label className="row" style={{ justifyContent: "space-between", gap: 12, alignItems: "center" }}>
            <span><span style={{ fontSize: 13 }}>自动平衡负载</span><span className="sub" style={{ display: "block" }}>新工单 / 会话按使用率分给最空闲客服</span></span>
            <Toggle on={autoBalance} onClick={() => { if (!commandInFlightRef.current && !writeOutcomeUnknown) setAutoBalance((v) => !v); }} />
          </label>
          {numField("默认负载上限(人均)", "单 + 话 合计上限", defaultCap, setDefaultCap, 0, 40)}
          {numField("突发可超额上限", "临时峰值备用", burstCap, setBurstCap, 0, 40)}
          {numField("使用率预警阈值 %", "达到即标黄", warnPct, setWarnPct, 50, 100)}
          <label className="col" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 13 }}>超额溢出去向</span>
            <input className="fld" value={overflow} onChange={(e) => { if (!commandInFlightRef.current && !writeOutcomeUnknown) setOverflow(e.target.value); }} disabled={inputsLocked} placeholder="例：人工客服备勤 / 排队 / 智能客服" />
          </label>
          <label className="row" style={{ justifyContent: "space-between", gap: 12, alignItems: "center" }}>
            <span><span style={{ fontSize: 13 }}>夜间均衡(22:00–08:00)</span><span className="sub" style={{ display: "block" }}>夜间在岗客服人均上限减半</span></span>
            <Toggle on={quietHour} onClick={() => { if (!commandInFlightRef.current && !writeOutcomeUnknown) setQuietHour((v) => !v); }} />
          </label>
        </div>

        <div className="col" style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
          <div className="sub" style={{ fontWeight: 600 }}>客服个人上限 / 接派单</div>
          <div style={{ border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden" }}>
            {rows.map((r, i) => (
              <div key={r.id} className="row" style={{ alignItems: "center", gap: 10, padding: "9px 12px", borderTop: i ? "1px solid var(--border)" : "none" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>{r.name}</div>
                  <div className="sub mono">{r.role} · {r.unlimited ? `${r.total} · 不限` : `${r.total}/${r.cap} · ${r.util}%`} · {r.enabled ? (busyMap[r.id] ? "暂停接派单" : "接派单中") : "未启用"}</div>
                </div>
                <input className="fld mono" type="number" min={0} max={40} value={caps[r.id] ?? String(r.cap)} onChange={(e) => { if (!commandInFlightRef.current && !writeOutcomeUnknown) setCaps((s) => ({ ...s, [r.id]: e.target.value })); }} disabled={inputsLocked} style={{ width: 68, textAlign: "right" }} aria-label={`${r.name} 接派单上限`} />
                <div aria-disabled={!r.enabled || inputsLocked} style={{ opacity: r.enabled ? 1 : 0.45, pointerEvents: r.enabled && !inputsLocked ? undefined : "none" }}><Toggle on={r.enabled && !busyMap[r.id]} onClick={() => { if (r.enabled && !commandInFlightRef.current && !writeOutcomeUnknown) setBusyMap((s) => ({ ...s, [r.id]: !s[r.id] })); }} /></div>
              </div>
            ))}
          </div>
          <div className="sub">右侧开关 = 接派单中 / 关闭即暂停接派单。</div>
        </div>
      </div>

      <label className="col" style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 16 }}>
        <span style={{ fontSize: 13 }}>变更理由 <span style={{ color: "var(--danger)" }}>*</span> <span className="sub">（必填，8–200 字，会记入操作记录）</span></span>
        <textarea className="fld" rows={2} maxLength={200} value={reason} onChange={(e) => { if (!commandInFlightRef.current && !writeOutcomeUnknown) setReason(e.target.value); }} disabled={inputsLocked} placeholder="例：预计周一提现咨询较多，临时调整客服接待上限并安排培训" style={{ resize: "vertical" }} />
      </label>
    </Modal>
  );
}

export function SupportSeatRoleModal({ canManage, onClose }: { ctx: MCtx; operatorName: string; currentRole: string; currentAdminId: number; agents: MSupportAgent[]; canManage: boolean; onClose: () => void }) {
  const canManageQualifications = useAdminAuth(state => Boolean(canManage && state.session && ["super", "superadmin"].includes(state.session.role) && state.session.authorities.includes("platform_a1_read") && canAccessResolvedPath(resolveVisibleDomains(state.session), "/platform/rbac")));
  return <Modal title="客服资格管理" icon="users" onClose={onClose} footer={<><Button onClick={onClose}>关闭</Button>{canManageQualifications && <a className="rd-btn" data-variant="primary" href="/platform/rbac"><span className="rd-btn-face">前往账号管理</span></a>}</>}>
    <Facts><Fact k="人工接待身份">专属客服</Fact><Fact k="资格设置入口">运营账号与权限</Fact><Fact k="可设置的操作者">超级管理员</Fact></Facts>
    <p className="rd-note">资格调整后，已有会话、客户资料和绑定关系保留。</p>
  </Modal>;
}

function SeatAssignmentModal({
  ctx,
  agents,
  initialAgent,
  canManage,
  onClose,
}: {
  ctx: MCtx;
  agents: MSupportAgent[];
  initialAgent: MSupportAgent | null;
  canManage: boolean;
  onClose: () => void;
}) {
  const [agentAdminId, setAgentAdminId] = useState(initialAgent ? String(initialAgent.adminId) : "");
  const { access: phoneAccess } = useCustomerPhoneAccess();
  /** 号码按客户手机号规则取值（PRD 第 2–4 条）：有权限且有完整号写完整号，否则写脱敏号。 */
  const phoneOf = (user: MAdvisorBindingUser) => { const shown = customerIdentityDisplay(user, phoneAccess); return shown.kind === "full" || shown.kind === "masked" ? shown.value : undefined; };
  const [keyword, setKeyword] = useState("");
  const [userPage, setUserPage] = useState(1);
  const [userTotal, setUserTotal] = useState(0);
  const [userReload, setUserReload] = useState(0);
  const [boundKeyword, setBoundKeyword] = useState("");
  const [boundPage, setBoundPage] = useState(1);
  const [users, setUsers] = useState<MAdvisorBindingUser[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<MAdvisorBindingUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [unbindingId, setUnbindingId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const agent = agents.find((row) => String(row.adminId) === agentAdminId) ?? agents[0] ?? null;
  const agentCanAssign = agent?.assignmentEligible === true && !agent.busy;
  const allActiveAssignments = useMemo(
    () => parseParamArray<MAdvisorAssignment>(ctx.pget(ASSIGNMENT_LIST_KEY), [])
      .filter((row) => row.status === "ACTIVE"),
    [ctx.params, ctx],
  );
  const activeAssignments = useMemo(
    () => allActiveAssignments.filter((row) => row.agentAdminId === agent?.adminId),
    [agent?.adminId, allActiveAssignments],
  );
  const normalizedBoundKeyword = boundKeyword.trim().toLowerCase();
  const filteredActiveAssignments = useMemo(
    () => activeAssignments.filter((row) => {
      if (!normalizedBoundKeyword) return true;
      return [row.nickname, row.userNo, String(row.userId)]
        .join(" ")
        .toLowerCase()
        .includes(normalizedBoundKeyword);
    }),
    [activeAssignments, normalizedBoundKeyword],
  );
  const boundPageCount = Math.max(1, Math.ceil(filteredActiveAssignments.length / BOUND_ASSIGNMENT_PAGE_SIZE));
  const visibleActiveAssignments = useMemo(
    () => filteredActiveAssignments.slice((boundPage - 1) * BOUND_ASSIGNMENT_PAGE_SIZE, boundPage * BOUND_ASSIGNMENT_PAGE_SIZE),
    [boundPage, filteredActiveAssignments],
  );
  const activeAssignmentByUserId = useMemo(() => {
    const map = new Map<number, MAdvisorAssignment>();
    allActiveAssignments.forEach((row) => {
      if (Number.isFinite(Number(row.userId)) && !map.has(row.userId)) {
        map.set(row.userId, row);
      }
    });
    return map;
  }, [allActiveAssignments]);
  const boundUserIds = useMemo(
    () => new Set(activeAssignmentByUserId.keys()),
    [activeAssignmentByUserId],
  );
  const selectedUserIds = useMemo(
    () => new Set(selectedUsers.map(userIdOf).filter((userId) => userId > 0)),
    [selectedUsers],
  );
  const bindableSelectedUsers = selectedUsers.filter((user) => {
    const userId = userIdOf(user);
    return userId > 0 && !boundUserIds.has(userId);
  });
  const reasonOk = reason.trim().length >= 8 && reason.trim().length <= 200;
  const canSave = Boolean(canManage && agent && agent.adminId > 0 && agentCanAssign && bindableSelectedUsers.length > 0 && reasonOk && !saving && unbindingId === null);

  useEffect(() => {
    setUserPage(1);
  }, [keyword, agent?.adminId]);

  useEffect(() => {
    if (!canManage) {
      setUsers([]);
      setUserTotal(0);
      setLoading(false);
      setError("");
      return;
    }
    let alive = true;
    let pageRedirected = false;
    setLoading(true);
    setError("");
    setUsers([]);
    setUserTotal(0);
    const timer = window.setTimeout(() => {
      fetchMAdvisorBindingUsers({ keyword: keyword.trim(), pageNum: userPage, pageSize: SUPPORT_USER_PAGE_SIZE })
        .then((page) => {
          if (!alive) return;
          const safePage = clampPage(userPage, page.total, SUPPORT_USER_PAGE_SIZE);
          if (safePage !== userPage) {
            setUsers([]);
            setUserTotal(page.total);
            pageRedirected = true;
            setUserPage(safePage);
            return;
          }
          setUsers(page.records);
          setUserTotal(page.total);
        })
        .catch((err) => {
          if (!alive) return;
          setUsers([]);
          setUserTotal(0);
          setError(displayAdminError(err));
        })
        .finally(() => {
          if (alive && !pageRedirected) setLoading(false);
        });
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [canManage, keyword, userPage, userReload]);

  useEffect(() => {
    setBoundPage(1);
  }, [agent?.adminId, normalizedBoundKeyword]);

  useEffect(() => {
    setBoundPage((page) => Math.min(Math.max(1, page), boundPageCount));
  }, [boundPageCount]);

  const toggleUser = (user: MAdvisorBindingUser) => {
    const userId = userIdOf(user);
    if (!userId || boundUserIds.has(userId)) return;
    setSelectedUsers((prev) => {
      const exists = prev.some((row) => userIdOf(row) === userId);
      return exists ? prev.filter((row) => userIdOf(row) !== userId) : [...prev, user];
    });
  };

  const save = async () => {
    if (!canSave || !agent) return;
    const userIds = Array.from(new Set(bindableSelectedUsers.map(userIdOf).filter((userId) => userId > 0)));
    if (userIds.length === 0) return;
    setSaving(true);
    try {
      const ok = await ctx.setParam("I.support.advisorAssignment.__create", JSON.stringify({
        adminId: agent.adminId,
        userIds,
      }), {
        action: "给用户绑定专属客服",
        reason: reason.trim(),
      });
      if (!ok) return;
      ctx.toast(`${agent.name} 已提交绑定 ${userIds.length} 个用户`);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const unbind = async (assignment: MAdvisorAssignment) => {
    if (!agent || saving || unbindingId !== null) return;
    if (!reasonOk) {
      ctx.toast("解绑需先填写变更理由(8-200 字)");
      return;
    }
    setUnbindingId(assignment.id);
    try {
      const ok = await ctx.setParam("I.support.advisorAssignment.__delete", JSON.stringify({
        adminId: agent.adminId,
        assignmentId: assignment.id,
      }), {
        action: "解除用户的专属客服",
        reason: reason.trim(),
      });
      if (!ok) return;
      ctx.toast(`${assignment.userNo || assignment.userId} 已提交解绑`);
    } finally {
      setUnbindingId(null);
    }
  };

  return (
    <Modal
      title="绑定/解绑专属客服服务用户"
      icon="users"
      wide
      onClose={onClose}
      footer={<><span className="sub">{agents.length === 0 ? "暂无可接待的专属客服，请先在「运营账号与权限」核对接待资格" : agentCanAssign ? `用户来自客服工作台查询 · 已选 ${bindableSelectedUsers.length} 人 · 已绑定 ${activeAssignments.length} 人` : `当前客服未开启专属客服服务 · 可解绑已绑定 ${activeAssignments.length} 人`}</span><span style={{ flex: 1 }} /><button type="button" className="btn btn-sec btn-sm" onClick={onClose} disabled={saving || unbindingId !== null}>取消</button><button type="button" data-proof="m1-seat-assignment-save" className="btn btn-pri btn-sm" disabled={!canSave} onClick={save}>{saving ? "提交中..." : `绑定${canSave ? ` ${bindableSelectedUsers.length} 人` : agents.length === 0 ? " · 无专属客服" : agentCanAssign ? " · 待补全" : " · 需开启接待"}`}</button></>}
    >
      <div className="mcol" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 22 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <label className="field" style={{ marginBottom: 0 }}>
            <span>选择客服</span>
            {agents.length === 0 ? (
              <div className="itint" style={{ padding: "10px 12px" }}>
                <div style={{ fontSize: 13 }}>暂无可接待的专属客服</div>
                <div className="tiny" style={{ color: "var(--ink-4)", marginTop: 4 }}>名单来自有接待资格的账号；接待资格在「运营账号与权限」里设置。</div>
              </div>
            ) : (
              <select className="fld" value={agentAdminId || String(agent?.adminId ?? "")} onChange={(e) => { setAgentAdminId(e.target.value); setSelectedUsers([]); }}>
                {agents.map((row) => (
                  <option key={row.adminId} value={String(row.adminId)}>
                    {row.name} · {seatLabel(row.position)} · 已服务 {row.assignedUserCount} 人
                  </option>
                ))}
              </select>
            )}
          </label>
          {agents.length > 0 && !agentCanAssign && (
            <div className="itint" style={{ padding: "10px 12px" }}>
              <div style={{ fontSize: 13 }}>该客服当前不能接收专属服务用户分配</div>
              <div className="tiny" style={{ color: "var(--ink-4)", marginTop: 4 }}>请到「运营账号与权限」核对接待资格；已绑定的客户仍可在下方解绑。</div>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            <div className="sub" style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
              <span>当前已绑定用户</span>
              <span className="chip" style={{ height: 20, fontSize: 11, border: "none" }}>{activeAssignments.length} 人</span>
            </div>
            {activeAssignments.length === 0 ? (
              <div className="itint" style={{ padding: "10px 12px" }}>此专属客服暂无已绑定服务用户。</div>
            ) : (
              <>
                <div className="inp">
                  <Icon name="search" size={15} />
                  <input value={boundKeyword} onChange={(e) => setBoundKeyword(e.target.value)} placeholder="搜索已绑定用户 / 用户编码" />
                </div>
                {filteredActiveAssignments.length === 0 ? (
                  <div className="itint" style={{ padding: "10px 12px" }}>没有匹配的已绑定用户。</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 7, maxHeight: 252, overflow: "auto", paddingRight: 2 }}>
                    {visibleActiveAssignments.map((row) => (
                      <div
                        key={`bound-${row.id}`}
                        style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", alignItems: "center", gap: 10, padding: "9px 10px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface-1)" }}
                      >
                        <span style={{ minWidth: 0 }}>
                          <span style={{ display: "block", fontSize: 13, fontWeight: 500, color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.nickname || "未命名用户"}</span>
                          <span className="mono dim2" style={{ display: "block", fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.userNo || `用户 ${row.userId}`}</span>
                        </span>
                        <button
                          type="button"
                          data-proof="m1-seat-assignment-unbind"
                          className="btn btn-sec btn-sm"
                          disabled={saving || unbindingId !== null}
                          title={reasonOk ? "解除此用户与当前专属客服的绑定" : "先填写变更理由(8-200 字)"}
                          onClick={() => unbind(row)}
                        >
                          {unbindingId === row.id ? "解绑中…" : "解绑"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {filteredActiveAssignments.length > BOUND_ASSIGNMENT_PAGE_SIZE && (
                  <div className="row" style={{ alignItems: "center", gap: 8 }}>
                    <span className="sub" style={{ flex: 1 }}>第 {boundPage} / {boundPageCount} 页 · 匹配 {filteredActiveAssignments.length} 人</span>
                    <button type="button" className="btn btn-sec btn-sm" disabled={boundPage <= 1} onClick={() => setBoundPage((page) => Math.max(1, page - 1))}>上一页</button>
                    <button type="button" className="btn btn-sec btn-sm" disabled={boundPage >= boundPageCount} onClick={() => setBoundPage((page) => Math.min(boundPageCount, page + 1))}>下一页</button>
                  </div>
                )}
              </>
            )}
          </div>
          <label className="field" style={{ marginBottom: 0 }}>
            <span>搜索用户</span>
            <div className="inp">
              <Icon name="search" size={15} />
              <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="昵称 / 用户编号 / 用户编码 / 手机号（尾号后 4 位）" disabled={!canManage} />
            </div>
          </label>
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            <div className="sub" style={{ fontWeight: 600 }}>已选用户</div>
            {bindableSelectedUsers.length === 0 ? (
              <div className="itint" style={{ padding: "10px 12px" }}>从右侧搜索结果中多选要绑定给专属客服的用户。</div>
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {bindableSelectedUsers.map((user) => (
                  <button
                    key={`selected-${userNoOf(user)}-${userIdOf(user)}`}
                    type="button"
                    className="chip"
                    onClick={() => toggleUser(user)}
                    title="移除已选用户"
                    style={{ height: 24, fontSize: 11.5 }}
                  >
                    {userNoOf(user)} · {user.nickname || "未命名用户"}
                    <Icon name="x" size={12} />
                  </button>
                ))}
              </div>
            )}
          </div>
          <label className="field" style={{ marginBottom: 0 }}>
            <span>分配理由 <b style={{ color: "var(--danger)" }}>*</b></span>
            <textarea className="fld" rows={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="例:客服主管按用户等级与问题类型绑定专属客服跟进。" style={{ resize: "vertical" }} />
          </label>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
          <div className="sub" style={{ fontWeight: 600 }}>可选用户</div>
          {loading && <div className="itint">正在查询用户…</div>}
          {!loading && error && <div className="itint">用户加载失败 · {error} <button type="button" className="btn btn-sec btn-sm" onClick={() => setUserReload((value) => value + 1)}>重试</button></div>}
          {!loading && !error && users.length === 0 && (
            <div className="itint">
              <div style={{ fontSize: 13 }}>暂无匹配用户</div>
              <div className="tiny" style={{ color: "var(--ink-4)", marginTop: 4 }}>换一个昵称、用户编码或手机号关键词。</div>
            </div>
          )}
          {!loading && !error && users.map((user) => {
            const id = userIdOf(user);
            const checked = selectedUserIds.has(id);
            const boundAssignment = activeAssignmentByUserId.get(id);
            const alreadyBound = Boolean(boundAssignment);
            const boundToCurrent = boundAssignment?.agentAdminId === agent?.adminId;
            // 第二行写用户编码；手机号在悬停和键盘聚焦时看（同 customer-cell 的用户格）。
            const phone = phoneOf(user);
            const phoneTip = phone ? `手机号 ${phone}` : Object.hasOwn(user, "phoneMasked") && Object.hasOwn(user, "phoneFull") ? "没有可显示的手机号" : undefined;
            return (
              <IconTip key={`${userNoOf(user)}-${id}`} label={phoneTip ?? `用户编码 ${userNoOf(user)}`}>
              <div
                data-proof="m1-seat-user-option"
                role={alreadyBound ? undefined : "button"}
                tabIndex={0}
                onClick={() => {
                  if (!alreadyBound) toggleUser(user);
                }}
                onKeyDown={(event) => {
                  if (!alreadyBound && (event.key === "Enter" || event.key === " ")) {
                    event.preventDefault();
                    toggleUser(user);
                  }
                }}
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", borderRadius: 10, border: `1px solid ${checked ? "var(--m-hd-border)" : "var(--border)"}`, background: checked ? "var(--m-hd-soft)" : alreadyBound ? "var(--bg-2)" : "transparent", cursor: alreadyBound ? "default" : "pointer", textAlign: "left", fontFamily: "inherit", opacity: alreadyBound ? 0.78 : 1 }}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 13, fontWeight: 500, color: "var(--ink)" }}>{user.nickname || "未命名用户"}</span>
                  <span className="mono dim2" style={{ fontSize: 11.5 }}>{userNoOf(user)}</span>
                  {phone && <span className="rd-sr-only">，手机号 {phone}</span>}
                </span>
                {alreadyBound && <span className="chip" style={{ height: 20, fontSize: 11, border: "none" }}>{boundToCurrent ? "已绑定" : "已绑定其他客服"}</span>}
                {boundAssignment && boundToCurrent && (
                  <button
                    type="button"
                    data-proof="m1-seat-user-unbind"
                    className="btn btn-sec btn-sm"
                    title={reasonOk ? "解除此用户与当前专属客服的绑定" : "先填写变更理由(8-200 字)"}
                    onClick={(event) => {
                      event.stopPropagation();
                      unbind(boundAssignment);
                    }}
                  >
                    解绑
                  </button>
                )}
                {checked && <Icon name="check" size={15} />}
              </div>
              </IconTip>
            );
          })}
          {!loading && !error && <Pager page={userPage} total={userTotal} pageSize={SUPPORT_USER_PAGE_SIZE} onPage={setUserPage} />}
        </div>
      </div>
    </Modal>
  );
}

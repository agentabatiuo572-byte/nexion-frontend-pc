"use client";

import { todoReasons } from "@/app/components/domain-views/m-tabs/m1-todo-list";
import { businessClock, businessListTime, parseBusinessTime } from "@/lib/admin/business-time";
import { readInboxPreviews } from "@/lib/admin/m-client";
import { supportClient, type SupportCustomer } from "@/lib/admin/m-support-client";
import { supportContractMalformed } from "@/lib/admin/m-support-read-contract";
import { desktopPermission, setSupportAlertPrefs, useSupportAlertPrefs } from "@/lib/admin/support-alerts";
import { checkHomeOverview } from "@/lib/admin/support-home-client";
import { replacePersonalFilter, supportHomeM1Href, supportHomeSessionHref } from "@/lib/nav/support-home";
import type { SupportHomeEntryProps } from "../home-context";
import type { SupportCustomerIdentity, SupportTodoReason } from "../types";
import { homeCustomer } from "../use-support-customers";
import { useSupportInbox } from "../use-support-inbox";
import { homeFailureDetail, useSupportRead, type SupportHomeScope } from "../use-support-read";
import type { PersonalRecentSessionsCardProps, PersonalTodoFilterKey, PersonalTodoPanelProps, PersonalTodoRow } from "./types";

const filters = { all: "TODO", reply: "WAITING_REPLY", first: "FIRST_CONTACT", due: "DUE" } as const;
type Inbox = ReturnType<typeof useSupportInbox>;

async function readQueue(scope: SupportHomeScope, filter: PersonalTodoFilterKey, signal: AbortSignal) {
  const load = async (key: PersonalTodoFilterKey, pageSize: number) => {
    const result = await supportClient.snapshot({ mode: "PERSONAL", filter: filters[key], pageNum: 1, pageSize, signal });
    checkHomeOverview(scope.customers!, result.overview);
    const page = result.customers;
    if (page.filter !== filters[key] || page.pageNum !== 1 || page.pageSize !== pageSize || (!page.available && key !== "due") ||
        page.records.length !== Math.min(page.total, pageSize) || new Set(page.records.map(row => row.customerId)).size !== page.records.length ||
        page.records.some(row => row.robot || row.agentAdminId !== scope.adminId)) supportContractMalformed("home.todo");
    return result;
  };
  const [selected, all] = await Promise.all([load(filter, 5), filter === "all" ? undefined : load("all", 1)]);
  const { customers, overview: { counts } } = selected;
  return { rows: customers.records, noCycle: !customers.available, counts, total: (all ?? selected).customers.total };
}

function preview(kind?: string, text?: string | null) {
  if (kind === "IMAGE") return "[图片]";
  if (kind === "SKU") return "[商品推荐]";
  if (kind === "LINK") return "[页面链接]";
  return text || undefined;
}

function useRecent(scope: SupportHomeScope, inbox: Inbox, boundCustomers?: number | null): PersonalRecentSessionsCardProps | null {
  const index = inbox?.index;
  const rows = index?.data?.records.filter(row => !row.robot && !row.archived && row.type !== "ai" && row.ownerAdminId === scope.adminId)
    .sort((a, b) => b.lastTs - a.lastTs).slice(0, 5) ?? [];
  const ids = rows.flatMap(row => row.previewId ? [row.previewId] : []);
  const texts = useSupportRead(ids.length ? `${scope.key}|${index?.data?.version}` : null, scope.refreshKey,
    signal => readInboxPreviews(ids, signal));
  if (!index) return null;
  const href = supportHomeSessionHref(scope.state, scope.reach, { tab: "inbox" });
  const emptyText = boundCustomers === 0
    ? "暂无最近会话，有绑定客户后可从这里快速回到会话"
    : !scope.m1 || !scope.write
      ? "暂无最近会话"
      : undefined;
  return { status: index.data ? "ready" : index.status, errorDetail: index.errorDetail, retrying: index.retrying || texts.retrying, onRetry: index.onRetry,
    staleMessage: inbox?.staleMessage, emptyText,
    readAt: index.readAt ? businessClock(index.readAt) : undefined, viewAllLink: href ? { href, label: "查看会话" } : undefined,
    items: rows.map(row => {
      const text = texts.data?.find(item => item.id === row.previewId && item.conversationNo === row.id && item.version === row.version);
      const hasOwnPreview = row.lastMessageKind === "IMAGE" || row.lastMessageKind === "SKU" || row.lastMessageKind === "LINK" || Boolean(row.lastPreview);
      const previewStatus = !hasOwnPreview && row.previewId
        ? texts.status === "loading" ? "loading" : texts.status === "error" ? "error" : "ready"
        : undefined;
      return { conversationNo: row.id, customerName: homeCustomer(row.customerId!, row.customer).name,
        avatarUrl: row.customerAvatarRef, lastMessagePreview: preview(row.lastMessageKind, row.lastPreview || text?.lastMessage),
        previewStatus, lastTime: businessListTime(row.lastTs),
        unreadCount: row.unread, href: supportHomeSessionHref(scope.state, scope.reach, { conversationNo: row.id }) ?? undefined };
    }) };
}

function todoRow(scope: SupportHomeScope, inbox: Inbox, row: SupportCustomer, isLead: boolean,
  open: (customer: SupportCustomerIdentity) => void): PersonalTodoRow {
  const customer = homeCustomer(row.customerId, row.displayName, row.customerAvatarRef, row.customerNo);
  const first = row.firstContact && row.maintenanceEnabled;
  const due = row.due === true && row.maintenanceEnabled;
  const reasons: SupportTodoReason[] = [];
  if (row.waitingReply) reasons.push("reply");
  if (first) reasons.push("first");
  if (due) reasons.push("due");
  const [lead] = todoReasons({ ...row, firstContact: first, due, name: customer.name, customerCode: customer.code,
    agentName: null, agentAccount: null, inviter: undefined, lastLoginAt: row.lastEffectiveAt });
  const tone = row.waitingReply && row.waitingReplySinceAt && !inbox?.index.errorDetail
    ? inbox?.replyTone((parseBusinessTime(row.evaluatedAt) - parseBusinessTime(row.waitingReplySinceAt)) / 60000) : undefined;
  const href = inbox && (row.waitingReply ? inbox.replyHref(row) : supportHomeSessionHref(scope.state, scope.reach,
    { customerId: row.customerId, intent: scope.write && due ? "maintenance" : undefined }));
  const label = !scope.write ? "查看会话" : row.waitingReply ? "回复" : due ? "联系维护" : "发起会话";
  return { customer, reasons, onOpenQuickView: () => open(customer),
    primaryAction: href ? { href, label, variant: isLead && scope.write ? "primary" : "secondary" } : undefined,
    waitText: lead?.time ?? { short: "—", full: "等待起点暂时无法确认" }, waitUrgency: tone === "danger" ? "severe" : tone ?? "normal" };
}

export function usePersonalQueue(scope: SupportHomeScope, home: SupportHomeEntryProps, open: (customer: SupportCustomerIdentity) => void) {
  const { state, key, refreshKey, sessionKey } = scope;
  const filter = state.todoFilter ?? "all";
  const todo = useSupportRead<{ page: Awaited<ReturnType<typeof readQueue>>; added: string[] }>(key && `${key}|${filter}`, refreshKey,
    async (signal, previous) => {
      const page = await readQueue(scope, filter, signal);
      const added = previous ? page.rows.filter(row => !previous.page.rows.some(old => old.customerId === row.customerId)).map(row => row.customerId) : [];
      return { page, added };
    }, sessionKey);
  const data = todo.data?.page;
  const inbox = useSupportInbox(scope, { publishInbox: home.publishInbox, includeMessageKinds: true,
    focus: data?.rows[0], retryFailedTodo: todo.errorDetail ? todo.onRetry : undefined });
  const recent = useRecent(scope, inbox, data?.counts.boundCustomers);
  const prefs = useSupportAlertPrefs();
  const policy = inbox?.thresholds;
  const index = inbox?.index;
  const waitLane = inbox?.waitLane;
  const rows = data?.rows.map((row, i) => ({ ...todoRow(scope, inbox, row, i === 0, open), isNew: todo.data?.added.includes(row.customerId),
    latestMessagePreview: i === 0 ? preview(inbox?.previewKind, inbox?.preview) : undefined })) ?? [];
  const href = supportHomeM1Href(state, scope.reach, { view: "customers", filter: filters[filter] });
  const dormant = data?.counts.dormantCustomers && supportHomeM1Href(state, scope.reach, { view: "customers", filter: "DORMANT" });
  const readAt = todo.readAt ? businessClock(todo.readAt) : undefined;
  const panel: PersonalTodoPanelProps = {
    status: data ? "ready" : todo.status, rows, readAt, activeFilter: filter, onFilterChange: todoFilter => replacePersonalFilter({ todoFilter }),
    mode: data?.counts.boundCustomers === 0 ? "newAdvisor" : data?.noCycle ? "noCycle" : rows.length ? "list" : data?.total === 0 ? "allClear" : "filterEmpty",
    counts: data && { all: data.total, reply: data.counts.waitingReplyCustomers, first: data.counts.firstContactCustomers, due: data.counts.dueMaintenanceCustomers },
    wideWait: rows.some(row => typeof row.waitText !== "string" && row.waitText.short.length > 4),
    viewAllLink: href ? { href, label: "查看全部待办" } : undefined,
    dormantAction: dormant ? { href: dormant, label: "去联系沉睡客户" } : undefined,
    waitLane: waitLane?.waits.length ? { ...waitLane, label: "待回复等多久", subLabel: "一点一位客户" } : null,
    alertSettings: inbox && { soundEnabled: prefs.sound, desktopEnabled: prefs.desktop,
      onToggleSound: () => setSupportAlertPrefs({ ...prefs, sound: !prefs.sound }),
      onToggleDesktop: () => setSupportAlertPrefs({ ...prefs, desktop: !prefs.desktop }),
      desktopHint: desktopPermission() === "denied" ? "浏览器未允许桌面通知" : desktopPermission() === "unsupported" ? "当前浏览器不支持桌面通知" : undefined },
    reconnectNotice: home.connection?.notice,
    timeoutPolicyError: index?.errorDetail
      ? { message: inbox?.staleMessage ? `会话${inbox.staleMessage}` : "会话加载失败，等待轴和超时提醒暂无法显示",
        onRetry: index.onRetry, retrying: index.retrying }
      : policy?.errorDetail ? { onRetry: policy.onRetry, retrying: policy.retrying } : undefined,
    staleNotice: todo.errorDetail && readAt ? { readAt, onRetry: todo.onRetry, retrying: todo.retrying } : null,
    errorDetail: homeFailureDetail("名单和人数都没有加载到，不代表没有客户在等", todo.errorDetail),
    onRetry: todo.onRetry, retrying: todo.retrying,
  };
  return { panel, recent, banner: inbox?.banner, loading: todo.retrying || inbox?.index.retrying || policy?.retrying || inbox?.previewLoading || recent?.retrying };
}

import { readGiftPage, setGiftPage } from "./m-support-gift-codes";
import { overviewEntryState } from "@/lib/nav/use-overview-entry";
import { supportHomeReturnHref } from "@/lib/nav/support-home";

export const SUPPORT_TODO_PATH = "/service/overview";
export const SUPPORT_TODO_HOME = SUPPORT_TODO_PATH + "?view=todo&entry=overview";
export const PERSONAL_TODO_HOME = SUPPORT_TODO_PATH + "?view=my-customers&filter=TODO&page=1&entry=overview";

export const TODO_FILTERS = ["TODO", "WAITING_REPLY", "SEVERE_OVERDUE", "FIRST_CONTACT", "DUE"] as const;
export const TODO_PAGE_SIZES = [10, 20, 50];

export type TodoFilter = typeof TODO_FILTERS[number];
export type TodoListLocation = {
  returnTo?: string;
  reason: TodoFilter;
  groupId: string;
  agentId: string;
  page: number;
  pageSize: number;
};

function positiveParam(params: URLSearchParams, key: string): string {
  const values = params.getAll(key);
  const value = values[0];
  return values.length === 1 && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)) ? value : "";
}

export function readTodoLocation(params: URLSearchParams): TodoListLocation {
  const filters = params.getAll("filter");
  const pageSize = Number(positiveParam(params, "pageSize"));
  return {
    returnTo: supportHomeReturnHref(params.get("returnTo")),
    reason: (filters.length === 1 && TODO_FILTERS.find(filter => filter === filters[0])) || "TODO",
    groupId: positiveParam(params, "groupId"),
    agentId: positiveParam(params, "agentId"),
    page: Number(positiveParam(params, "page")) || 1,
    pageSize: TODO_PAGE_SIZES.includes(pageSize) ? pageSize : TODO_PAGE_SIZES[0],
  };
}

export function isOverviewTodoEntry(params: Pick<URLSearchParams, "get" | "getAll">): boolean {
  const entries = params.getAll("entry");
  return params.get("view") === "todo" && entries.length === 1 && entries[0] === "overview";
}

export function todoListHref(location = readTodoLocation(new URLSearchParams()), fromOverview = false, gift: ReturnType<typeof readGiftPage> = null): string {
  const params = new URLSearchParams({ view: "todo", filter: location.reason, page: String(location.page), pageSize: String(location.pageSize) });
  if (location.groupId) params.set("groupId", location.groupId);
  if (location.agentId) params.set("agentId", location.agentId);
  if (fromOverview) params.set("entry", "overview");
  if (location.returnTo) params.set("returnTo", location.returnTo);
  if (gift) setGiftPage(params, gift.customerId, gift.page);
  return SUPPORT_TODO_PATH + "?" + params;
}

export function todoSessionsHref(target: { customerId: string } | { conversationNo: string }): string {
  const list = new URLSearchParams(window.location.search);
  if (overviewEntryState(SUPPORT_TODO_PATH)) list.set("entry", "overview");
  const returnTo = todoSessionReturnHref(SUPPORT_TODO_PATH + "?" + list);
  const params = new URLSearchParams({ ...target, from: "todo", returnTo });
  return "/service/sessions?" + params;
}

export function todoSessionReturnHref(returnTo: string | null): string {
  const [path, query] = returnTo?.split("?") ?? [];
  if (path !== SUPPORT_TODO_PATH || !query) return todoListHref();
  const params = new URLSearchParams(query);
  return params.get("view") === "todo" ? todoListHref(readTodoLocation(params), isOverviewTodoEntry(params), readGiftPage(params)) : todoListHref();
}

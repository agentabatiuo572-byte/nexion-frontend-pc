import { isAdminAuthFailure, resetAdminSession } from "@/lib/admin/auth-session";
import { formatAdminApiError, guardedFetch } from "@/lib/admin/error-messages";
import { PlatformReadError } from "@/lib/admin/platform-contracts";
import { normalizeA8Page, normalizeA8Permission } from "@/lib/admin/rbac-contracts";

interface ApiResult<T> {
  code: number;
  message?: string;
  data?: T;
}

/** A8 权限字典视图（只读）。对齐后端 PermissionDictionaryView + PageResult。 */
export type A8Permission = {
  permissionCode: string;
  permissionName: string;
  description?: string;
  permType: string; // READ / WRITE / HIGH
  menuId: number | null;
  menuCodePath: string; // "域 / 页"，无菜单→"—"
  amplifies: number; // 0/1
  boundRoleCount: number;
  resourcePath: string;
};

export type A8PermissionPage = {
  total: number;
  pageNum: number;
  pageSize: number;
  records: A8Permission[];
};

export type A8PermissionDetail = A8Permission;

export type A8PermissionQuery = {
  pageNum?: number;
  pageSize?: number;
  keyword?: string;
  domain?: string; // A-M，省略或 ALL=不过滤
  permType?: string; // READ/WRITE/HIGH，省略或 ALL=不过滤
};

function readableContractError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (message === "A8_PERMISSION_CONTRACT_INVALID" || message === "A8_PAGE_CONTRACT_INVALID") {
    return new Error("权限目录返回的数据不完整或格式异常，已停止展示；请刷新重试或联系平台管理员。");
  }
  return error instanceof Error ? error : new Error(message);
}

async function a8Request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(12_000);
  const response = await guardedFetch(`/api/admin/platform${path}`, {
    cache: "no-store", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const result = (await response.json().catch(() => null)) as ApiResult<T> | null;
  if (!response.ok || !result || result.code !== 0) {
    if (isAdminAuthFailure(response.status, result?.message)) resetAdminSession();
    const status = response.ok ? result?.code ?? response.status : response.status;
    throw new PlatformReadError(formatAdminApiError(result?.message, `A8_REQUEST_FAILED_${response.status}`, "read"), status);
  }
  return result.data as T;
}

/** 服务端分页查询。空值 query 不拼入 URL。 */
export async function fetchA8Permissions(query: A8PermissionQuery, signal?: AbortSignal): Promise<A8PermissionPage> {
  const params = new URLSearchParams();
  params.set("pageNum", String(query.pageNum ?? 1));
  params.set("pageSize", String(query.pageSize ?? 20));
  if (query.keyword && query.keyword.trim()) params.set("keyword", query.keyword.trim());
  if (query.domain && query.domain !== "ALL") params.set("domain", query.domain);
  if (query.permType && query.permType !== "ALL") params.set("permType", query.permType);
  try {
    return normalizeA8Page(await a8Request<unknown>(`/permissions?${params.toString()}`, signal)) as A8PermissionPage;
  } catch (error) {
    throw readableContractError(error);
  }
}

export async function fetchA8PermissionCatalog(
  scope: Pick<A8PermissionQuery, "domain" | "permType">,
  isCancelled: () => boolean,
): Promise<A8Permission[] | null> {
  const pageSize = 100;
  const first = await fetchA8Permissions({ ...scope, pageNum: 1, pageSize });
  const records = [...first.records];
  const lastPage = Math.ceil(first.total / pageSize);
  for (let pageNum = 2; pageNum <= lastPage; pageNum++) {
    if (isCancelled()) return null;
    const page = await fetchA8Permissions({ ...scope, pageNum, pageSize });
    records.push(...page.records);
  }
  if (records.length !== first.total || new Set(records.map((p) => p.permissionCode)).size !== first.total) {
    throw readableContractError(new Error("A8_PAGE_CONTRACT_INVALID"));
  }
  return records;
}

export async function fetchA8PermissionDetail(code: string): Promise<A8PermissionDetail | null> {
  try {
    return normalizeA8Permission(await a8Request<unknown>(`/permissions/${encodeURIComponent(code)}`)) as A8PermissionDetail;
  } catch (error) {
    throw readableContractError(error);
  }
}

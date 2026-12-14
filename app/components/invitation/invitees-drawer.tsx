"use client";

/**
 * 邀请名单抽屉（共用件：C1 用户列表、M1「我的客户」、M1「客户统计」）。
 * 版式与层次对齐 M1 统计明细抽屉（Drawer + PageTabs + Table + Pager）：
 * - 标题带对象名字与用户编码；
 * - 「直接邀请 N」「间接邀请 N」两页签，点哪个数字就开哪个页签，切页签回第 1 页；
 * - 抽屉内仅 `.rd-drawer-body` 一层滚动，分页固定在 Drawer 底栏；
 * - 完整覆盖加载、读取失败可重试、0 人、名单不全（PARTIAL）、客服无权（403 SUPPORT_TEAM_READ_FORBIDDEN）与不可点行。
 */
import { useEffect, useEffectEvent, useState } from "react";
import Link from "next/link";
import { Ban, CheckCircle2, CircleHelp, Lock, OctagonX, Snowflake, Users, type LucideIcon } from "lucide-react";
import {
  BlockState, Button, Drawer, ListTime, Notice, Pager, PageTabs, StatusTag,
  Table, TableLoading, Td, Th, Tr, useTabIds, type StateTone,
} from "@/app/components/rd";
import { supportCustomerNotFound } from "@/lib/admin/m-support-client";
import { businessZone } from "@/lib/admin/business-time";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { announcePermissionDenied } from "@/lib/admin/operation-confirm-error";
import { useReach } from "@/lib/nav/use-reach";
import { displayAdminReadError, supportContractReadError } from "@/lib/admin/error-messages";
import {
  DEFAULT_INVITEE_PAGE_SIZE,
  fetchC1Invitees,
  fetchSupportInvitees,
  INVITEE_PAGE_SIZES,
  inviteesDenial,
  type InviteePageSize,
  type InviteeRecord,
  type InviteeRelation,
  type InviteesPage,
} from "@/lib/admin/invitees-client";
import { fmtNum } from "@/lib/format";
import "./invitation-view.css";

export interface InviteesSubject {
  /** 接口定位键：C1 为 userNo / userKey，客服为 customerId。 */
  targetId: string;
  name: string;
  userNo: string;
  directCount?: number | null;
  indirectCount?: number | null;
}

export interface InviteesDrawerProps {
  open: boolean;
  subject: InviteesSubject | null;
  initialRelation: InviteeRelation;
  /** 可选：初始页码，默认第 1 页。 */
  initialPage?: number;
  scope: "c1" | "support";
  /** C1 中当前账号是否有权打开用户详情（user_c1hub_read）；无权时即使 navigable=true 也显示为纯文字。 */
  canOpenUserDetail?: boolean;
  /** 跳转详情页时携带的返回地址（ST-60）。 */
  returnTo?: string;
  /** 关闭抽屉后把焦点交回触发人数按钮（OP-46）。 */
  returnFocus?: () => HTMLElement | null;
  onClose: () => void;
  onCustomerMissing?: (customerId: string) => void;
  /** 客服工作台可选回调：点可点行时直接打开客户资料抽屉；不传时跳完整客户档案路由。 */
  onOpenCustomer?: (customerId: string) => void;
  /** 可选自定义分页加载函数（不传时默认调用 invitees-client 的请求）。 */
  loadPage?: (params: {
    targetId: string;
    scope: "c1" | "support";
    relation: InviteeRelation;
    pageNum: number;
    pageSize: InviteePageSize;
    signal: AbortSignal;
  }) => Promise<InviteesPage>;
}

type AccountStatusMeta = { label: string; tone: StateTone; icon: LucideIcon; abnormal?: boolean };

const ACCOUNT_STATUS_MAP: Record<string, AccountStatusMeta> = {
  ACTIVE: { label: "正常", tone: "neutral", icon: CheckCircle2 },
  FROZEN: { label: "冻结", tone: "warn", icon: Snowflake, abnormal: true },
  RESTRICTED: { label: "受限", tone: "warn", icon: Lock, abnormal: true },
  BANNED: { label: "封禁", tone: "danger", icon: OctagonX, abnormal: true },
  DISABLED: { label: "已注销", tone: "done", icon: Ban },
  DELETED: { label: "已删除", tone: "done", icon: Ban },
};

/** TX-40：列头为「账户状态」，含「状态」二字，未知状态写「未知」。 */
const ACCOUNT_STATUS_UNKNOWN: AccountStatusMeta = { label: "未知", tone: "warn", icon: CircleHelp, abnormal: true };

function accountStatusMeta(raw: string | null | undefined): AccountStatusMeta {
  const key = String(raw ?? "").trim().toUpperCase();
  return ACCOUNT_STATUS_MAP[key] ?? ACCOUNT_STATUS_UNKNOWN;
}

function tabCountValue(value: number | null | undefined): number | string {
  if (value === null || value === undefined) return "—";
  return value === 0 ? 0 : fmtNum(value);
}

function targetHref(
  row: InviteeRecord,
  scope: "c1" | "support",
  canOpenUserDetail: boolean,
  returnTo?: string,
): string | null {
  if (!row.navigable) return null;
  if (scope === "c1") {
    if (!canOpenUserDetail || !row.userNo) return null;
    const base = `/users/search/${encodeURIComponent(row.userNo)}`;
    return returnTo ? `${base}?${new URLSearchParams({ returnTo }).toString()}` : base;
  }
  if (row.customerId === undefined || row.customerId === null || String(row.customerId).trim() === "") return null;
  const base = `/service/customers/${encodeURIComponent(String(row.customerId))}`;
  const query = new URLSearchParams({ source: "M1" });
  if (returnTo) query.set("returnTo", returnTo);
  return `${base}?${query.toString()}`;
}

export function InviteesDrawer({
  open,
  subject,
  initialRelation,
  initialPage = 1,
  scope,
  canOpenUserDetail = true,
  returnTo,
  returnFocus,
  onClose,
  onCustomerMissing,
  onOpenCustomer,
  loadPage,
}: InviteesDrawerProps) {
  const tabIds = useTabIds();
  const reach = useReach();
  const [relation, setRelation] = useState<InviteeRelation>(initialRelation);
  const [page, setPage] = useState(initialPage);
  const [pageSize, setPageSize] = useState<InviteePageSize>(DEFAULT_INVITEE_PAGE_SIZE);
  const [retryTick, setRetryTick] = useState(0);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<InviteesPage | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState<"" | "support-team" | "generic">("");
  const [tabTotals, setTabTotals] = useState<{ direct: number | null; indirect: number | null }>({
    direct: subject?.directCount ?? null,
    indirect: subject?.indirectCount ?? null,
  });

  const subjectKey = open && subject ? `${subject.targetId}:${initialRelation}:${initialPage}` : "";

  // 打开另一个对象或从另一列进入时，先重置查询，再发请求。
  const [activeKey, setActiveKey] = useState(subjectKey);
  useEffect(() => {
    setActiveKey(subjectKey);
    if (!open || !subject) return;
    setRelation(initialRelation);
    setPage(initialPage);
    setPageSize(DEFAULT_INVITEE_PAGE_SIZE);
    setData(null);
    setError("");
    setForbidden("");
    setTabTotals({
      direct: subject.directCount ?? null,
      indirect: subject.indirectCount ?? null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectKey]);

  const customerMissing = useEffectEvent((customerId: string) => {
    onClose();
    onCustomerMissing?.(customerId);
  });
  const targetId = open && subject ? subject.targetId : "";

  useEffect(() => {
    if (!open || !targetId || activeKey !== subjectKey) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setForbidden("");

    const task = loadPage
      ? loadPage({ targetId, scope, relation, pageNum: page, pageSize, signal: controller.signal })
      : scope === "c1"
        ? fetchC1Invitees(targetId, { relation, pageNum: page, pageSize, signal: controller.signal })
        : fetchSupportInvitees(targetId, { relation, pageNum: page, pageSize, signal: controller.signal });

    void task.then(
      (result) => {
        if (controller.signal.aborted) return;
        if (result.status === "FAILED") {
          setData(null);
          setError("暂时没读出邀请名单，请稍后重试。");
          return;
        }
        setData(result);
        if (result.status === "AVAILABLE" && result.total !== null) {
          setTabTotals((prev) => (
            relation === "DIRECT"
              ? { ...prev, direct: result.total }
              : { ...prev, indirect: result.total }
          ));
          const maxPage = Math.max(1, Math.ceil(result.total / pageSize));
          if (page > maxPage) {
            setPage(maxPage);
          }
        }
      },
      (cause) => {
        if (controller.signal.aborted) return;
        setData(null);
        if (scope === "support" && supportCustomerNotFound(cause)) {
          customerMissing(targetId);
          return;
        }
        const denial = inviteesDenial(cause);
        if (denial === "session") return;
        if (denial) {
          setForbidden(denial);
          announcePermissionDenied({ silent: true });
          return;
        }
        setError(supportContractReadError(cause) ?? displayAdminReadError(cause));
      },
    ).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });

    return () => controller.abort();
  }, [open, targetId, activeKey, subjectKey, scope, relation, page, pageSize, retryTick]);

  const switchRelation = (next: InviteeRelation) => {
    if (next === relation) return;
    setRelation(next);
    setPage(1);
    setData(null);
    setError("");
    setForbidden("");
    setLoading(true);
  };

  const retry = () => setRetryTick((tick) => tick + 1);

  const handleClose = () => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest(".rd-drawer")) {
      const target = returnFocus?.();
      if (target?.isConnected) target.focus({ preventScroll: true });
    }
    onClose();
  };

  const zoneLabel = businessZone().label;
  const showLayer = relation === "INDIRECT";
  const colCount = showLayer ? 4 : 3;
  const isLoading = loading || (!data && !error && !forbidden && Boolean(targetId));
  // PARTIAL.total 仅表示已读数。分页范围和页签只使用同一关系上次确切的人数。
  const exactTotal = relation === "DIRECT" ? tabTotals.direct : tabTotals.indirect;
  const showPager = !forbidden && !error && data && data.status !== "FAILED";
  // 读取范围可能在翻页时缩小。确切人数只用于展示，不能据此继续请求不可读的页。
  const lastReadablePage = data?.total == null ? 1 : Math.max(1, Math.ceil(data.total / pageSize));
  const isPartialEmpty = !isLoading && data?.status === "PARTIAL" && data.records.length === 0;
  const hasUnnavigable = scope === "support" && Boolean(data?.records.some((row) => !row.navigable));
  const displayName = subject?.name.trim() || "";

  return (
    <Drawer
      open={open && Boolean(subject)}
      onClose={handleClose}
      title="邀请名单"
      icon={Users}
      tone="role-3"
      explain="直接邀请为第 1 层，间接邀请为第 2 层及以下全部；按层级从低到高、同层新注册在前排列。"
      sub={subject && (
        <>
          {displayName && <span className="inv-drawer-who">{displayName}</span>}
          {displayName && <span aria-hidden>·</span>}
          <span data-mono="">{subject.userNo}</span>
        </>
      )}
      footer={showPager && exactTotal !== null && exactTotal > 0 ? (
        <div className="inv-drawer-footer">
          <Pager
            label="邀请名单"
            sizeLabel="邀请名单"
            total={exactTotal}
            page={page}
            pageSize={pageSize}
            sizes={INVITEE_PAGE_SIZES}
            loading={isLoading}
            canNext={page < lastReadablePage}
            onPage={(nextPage) => {
              if (nextPage === page || (nextPage > page && nextPage > lastReadablePage)) return;
              setLoading(true);
              setPage(Math.min(nextPage, lastReadablePage));
            }}
            onPageSize={(size) => {
              const nextSize = size as InviteePageSize;
              if (nextSize === pageSize && page === 1) return;
              setLoading(true);
              setPageSize(nextSize);
              setPage(1);
            }}
          />
        </div>
      ) : undefined}
    >
      <div className="inv-drawer-content">
        <PageTabs
          label="邀请关系"
          ids={tabIds}
          value={relation}
          onChange={switchRelation}
          items={[
            { value: "DIRECT", label: "直接邀请", count: tabCountValue(tabTotals.direct), countTone: "neutral" },
            { value: "INDIRECT", label: "间接邀请", count: tabCountValue(tabTotals.indirect), countTone: "neutral" },
          ]}
        />

        <div {...tabIds.panel(relation)} className="inv-drawer-pane">
          {forbidden === "support-team" ? (
            <BlockState
              state="denied"
              title="没有查看团队成员名单的权限"
              detail="需要「客户资料 · 团队与互动」权限，请联系管理员在「角色管理」里开通。"
            />
          ) : forbidden === "generic" ? (
            <BlockState
              state="denied"
              title="没有查看邀请名单的权限"
              detail="当前账号无权查看这位用户的邀请名单，请联系超级管理员。"
            />
          ) : error ? (
            <BlockState
              state="error"
              title="邀请名单加载失败"
              detail={error}
              onRetry={retry}
            />
          ) : (isLoading || data) && (
            <>
              {data?.status === "PARTIAL" && !isPartialEmpty && (
                <Notice tone="warn" action={<Button size="sm" onClick={retry}>重试</Button>}>
                  部分成员暂时读不到，名单可能不全，可稍后重试
                </Notice>
              )}
              {data?.status === "UNKNOWN" && (
                <Notice tone="warn" action={<Button size="sm" onClick={retry}>重试</Button>}>
                  邀请关系数据暂时无法完整核对，当前名单可能不完整。
                </Notice>
              )}
              {hasUnnavigable && (
                <p className="inv-drawer-scope-note">
                  带下划线的客户在你的查看范围内，可点开资料；其余仅显示基本资料。
                </p>
              )}
              {!isLoading && data && data.records.length === 0 && data.status === "AVAILABLE" ? (
                <BlockState
                  state="empty"
                  title={relation === "DIRECT" ? "暂无直接邀请成员" : "暂无间接邀请成员"}
                  detail={relation === "DIRECT"
                    ? "这位用户还没有直接邀请注册的成员。"
                    : "这位用户的直接邀请成员还没有继续邀请他人。"}
                />
              ) : isPartialEmpty ? (
                <div className="rd-block-state inv-partial-empty" data-state="empty" role="status">
                  <div className="rd-block-state-body">
                    <div className="rd-block-state-title">这一页的成员暂时读不到</div>
                    <div className="rd-block-state-detail">
                      {page > 1
                        ? "部分邀请关系暂时无法读取，可稍后重试，或回到第 1 页查看已读到的成员。"
                        : "部分邀请关系暂时无法读取，可稍后重试。"}
                    </div>
                  </div>
                  <div className="rd-block-state-action inv-partial-actions">
                    <Button size="sm" onClick={retry}>重试</Button>
                    {page > 1 && (
                      <Button size="sm" onClick={() => { setLoading(true); setPage(1); }}>回到第 1 页</Button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="inv-drawer-table">
                  <Table
                    label={relation === "DIRECT" ? "直接邀请名单" : "间接邀请名单"}
                    className={showLayer ? "inv-list-table inv-list-indirect" : "inv-list-table inv-list-direct"}
                    aria-busy={isLoading}
                  >
                    <colgroup>
                      <col className="inv-col-user" />
                      <col className="inv-col-status" />
                      {showLayer && <col className="inv-col-layer" />}
                      <col className="inv-col-reg" />
                    </colgroup>
                    <thead>
                      <Tr>
                        <Th>用户</Th>
                        <Th>账户状态</Th>
                        {showLayer && <Th>层级</Th>}
                        <Th>
                          <span className="inv-th-time">
                            注册时间
                            <small>{zoneLabel}</small>
                          </span>
                        </Th>
                      </Tr>
                    </thead>
                    <tbody>
                      {isLoading ? (
                        <TableLoading columns={colCount} rows={Math.min(pageSize, 10)} />
                      ) : (data?.records ?? []).map((row) => {
                        const nickname = operatorNicknameText(row.nickname ?? "");
                        const who = nickname ? `${nickname} ${row.userNo}` : row.userNo;
                        const target = targetHref(row, scope, canOpenUserDetail, returnTo);
                        const href = scope === "support" && target && !reach(target, ["service_m1_read", "service_m3_read"]) ? null : target;
                        const canOpenViaCallback = scope === "support" && row.navigable && row.customerId != null && Boolean(onOpenCustomer);
                        const st = accountStatusMeta(row.status);
                        const userBody = (
                          <>
                            <span className="inv-drawer-user-main">{nickname || <span data-mono="">{row.userNo}</span>}</span>
                            {nickname && <span className="inv-drawer-user-sub" data-mono="">{row.userNo}</span>}
                          </>
                        );
                        return (
                          <Tr key={`${row.layer}:${row.userNo}`}>
                            <Td className="inv-td-user">
                              {canOpenViaCallback ? (
                                <button
                                  type="button"
                                  className="inv-drawer-user-link"
                                  title={`${who} · 点开看资料`}
                                  onClick={() => onOpenCustomer?.(String(row.customerId))}
                                >
                                  {userBody}
                                </button>
                              ) : href ? (
                                <Link
                                  className="inv-drawer-user-link"
                                  href={href}
                                  prefetch={false}
                                  title={`${who} · 点开看资料`}
                                  onClick={onClose}
                                >
                                  {userBody}
                                </Link>
                              ) : (
                                <span
                                  className="inv-drawer-user-plain"
                                  title={scope === "support" && !row.navigable ? `${who} · 不在你的客户范围内，不能打开资料` : who}
                                >
                                  {userBody}
                                </span>
                              )}
                            </Td>
                            <Td className="inv-td-status">
                              <StatusTag tone={st.tone} icon={st.icon} filled={st.abnormal}>
                                {st.label}
                              </StatusTag>
                            </Td>
                            {showLayer && (
                              <Td className="inv-td-layer">
                                <span className="inv-layer-text">第 {row.layer} 层</span>
                              </Td>
                            )}
                            <Td className="inv-td-reg">
                              <ListTime value={row.registeredAt} />
                            </Td>
                          </Tr>
                        );
                      })}
                    </tbody>
                  </Table>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Drawer>
  );
}

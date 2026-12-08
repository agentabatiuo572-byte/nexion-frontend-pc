"use client";
import { permLabel } from "@/lib/admin/rbac-labels";
import { operatorCopyText } from "@/lib/admin/operator-copy";
import "../a-domain.css";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { businessClock, businessZone } from "@/lib/admin/business-time";
import { Check as CheckIcon, Coins, Eye, KeyRound, PenLine, RefreshCw, ShieldAlert, Users } from "lucide-react";
import { fetchA8Permissions, fetchA8PermissionCatalog, fetchA8PermissionDetail, type A8Permission, type A8PermissionPage } from "@/lib/admin/a8-client";
import { fetchA6RolesOverview, fetchA6RoleDetail, type A6RoleSummary } from "@/lib/admin/a6-client";
import {
  BlockState, Button, Cell, Conclusion, Drawer, Explain, Fact, Facts, FilterBar, FilterField, InlineRetry, Input, JudgmentPoints, Notice,
  PageHeader, Pager, Panel, RdPage, Segments, Select, StatusTag, Table, TableLoading, TableMessage, Td, Th, Tr,
} from "@/app/components/rd";
import { focusFrame } from "@/app/components/rd/block-state";
import { CONSOLE_NAV } from "@/lib/nav/console-nav";
import { domainOfPermission, pageLabelFromCode } from "@/lib/admin/perm-domain";
import { useReach } from "@/lib/nav/use-reach";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { PlatformReadError } from "@/lib/admin/platform-contracts";
import { getA8PageGuide } from "@/lib/admin/page-guides";
import { useAdminAuth } from "@/lib/store/admin-auth";

const DOMAINS = [{ code: "ALL", label: "全部" }, ...CONSOLE_NAV.map((d) => ({ code: d.code, label: `${d.code} ${d.name}` })), { code: "UNMAPPED", label: "未归类" }];
const PERM_TYPES = ["ALL", "READ", "WRITE", "HIGH"];
const LABEL_BY_TYPE: Record<string, string> = { HIGH: "敏感操作", WRITE: "修改", READ: "查看" };
const ICON_BY_TYPE = { HIGH: ShieldAlert, WRITE: PenLine, READ: Eye } as const;
const PAGE_SIZES = [10, 20, 50] as const;
const ROLE_CHIPS = 2;
const ROLES_PATH = "/platform/roles";
const ROLES_READ = "platform_a6_read";
const MATRIX_DENIED = "无权限查看角色对照";

type ReadFailure = { kind: "denied" | "missing" | "error"; message: string };
type RoleGrants = { role: A6RoleSummary; codes: Set<string>; failure: ReadFailure | null; retrying?: boolean };

/** 后端没绑上菜单时写「未归类」：权限码对得上业务页面的，按 A1、A6 同一套归类写（业绩导出归客服工作台）；对不上的照旧。 */
function menuPathText(p: A8Permission) {
  if (p.menuCodePath !== "未归类") return operatorCopyText(p.menuCodePath);
  const domain = domainOfPermission(p.permissionCode), page = pageLabelFromCode(p.permissionCode);
  return domain.code === "?" || page.name.endsWith(" (扩展)") ? p.menuCodePath : `${domain.name} / ${page.name}`;
}

function readFailure(error: unknown, denied: string, missing?: string): ReadFailure {
  if (error instanceof PlatformReadError) {
    if (error.status === 403) return { kind: "denied", message: denied };
    if (error.status === 404 && missing) return { kind: "missing", message: missing };
  }
  return { kind: "error", message: displayAdminReadError(error) };
}

async function readRoleGrants(role: A6RoleSummary): Promise<RoleGrants> {
  try {
    const detail = await fetchA6RoleDetail(role.id);
    return { role, codes: new Set(detail.permissionCodes), failure: null };
  } catch (error) {
    const failure = readFailure(error, MATRIX_DENIED, "角色不存在或已删除");
    if (failure.kind === "denied") throw error;
    return { role, codes: new Set(), failure };
  }
}

function activeRoleRetry(roleId: number) {
  const active = document.activeElement;
  return active instanceof HTMLButtonElement && active.classList.contains("rd-inline-retry")
    && active.closest<HTMLElement>("[data-a8-role-id]")?.dataset.a8RoleId === String(roleId) ? active : null;
}

function focusMatrixHeading(button: HTMLButtonElement | null) {
  if (!button || document.activeElement !== button) return;
  const heading = button.closest(".rd-panel")?.querySelector<HTMLElement>(".rd-panel-title");
  if (heading) focusFrame(heading);
}

function TypeTag({ type }: { type: string }) {
  const Icon = ICON_BY_TYPE[type as keyof typeof ICON_BY_TYPE];
  return <StatusTag tone={type === "HIGH" ? "warn" : "neutral"} icon={Icon}>{LABEL_BY_TYPE[type] || "未知类型"}</StatusTag>;
}

const AMPLIFIES_EXPLAIN = "登记权限时标的记号：「是」表示对应操作可能让平台多付钱，老数据没标的也算「是」；「否」只是没标，不代表没有别的资金风险。";

/** A8 权限清单（只读）。关键词搜索按完整目录筛选，其余走服务端分页。 */
export default function A8Permissions() {
  const [pageNum, setPageNum] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [keyword, setKeyword] = useState("");
  const [keywordInput, setKeywordInput] = useState("");
  const keywordInputRef = useRef<HTMLInputElement>(null);
  const refreshButtonRef = useRef<HTMLButtonElement>(null);
  const [domain, setDomain] = useState("ALL");
  const [permType, setPermType] = useState("ALL");
  const [result, setResult] = useState<A8PermissionPage | null>(null);
  const [readAt, setReadAt] = useState<number | null>(null);
  useEffect(() => { if (result) setReadAt(Date.now()); }, [result]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const searchResult = useRef<{ key: string; records: A8Permission[] } | null>(null);
  const [refreshingQuery, setRefreshingQuery] = useState<string | null>(null);
  const queryKey = JSON.stringify([pageNum, pageSize, keyword, domain, permType]);
  const [detail, setDetail] = useState<A8Permission | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailFailure, setDetailFailure] = useState<ReadFailure | null>(null);
  const detailRequestSeq = useRef(0);
  const [matrixRequested, setMatrixRequested] = useState(false);
  const canReadRoles = useAdminAuth((state) => state.session?.authorities.includes(ROLES_READ) === true);
  const matrixOpen = matrixRequested && canReadRoles;
  const [grants, setGrants] = useState<RoleGrants[] | null>(null);
  const [matrixLoading, setMatrixLoading] = useState(false);
  const [matrixError, setMatrixError] = useState<ReadFailure | null>(null);
  const [matrixReloadKey, setMatrixReloadKey] = useState(0);
  const matrixVersion = useRef(0);
  const [detailCode, setDetailCode] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "matrix">("list");
  const reach = useReach();
  /** 读取失败会摘掉分页条和页头刷新按钮，记下结果面板，等失败卡挂上后把焦点交给「重试」（ST-56）。 */
  const failFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setRefreshingQuery((query) => query === queryKey ? query : null);
    // 翻页、换筛选时不先清上一份：表格换成占位，分页条留着上一份的总数、翻页禁用（ST-13、ST-32）。读失败才清。
    const readPage = async () => {
      if (!keyword) {
        searchResult.current = null;
        return fetchA8Permissions({ pageNum, pageSize, domain, permType });
      }

      // 翻页只切片；关键词、模块、类型变化或手动刷新时重读目录。
      const key = JSON.stringify([keyword, domain, permType, reloadKey]);
      let matches = searchResult.current;
      if (matches?.key !== key) {
        searchResult.current = null;
        const catalog = await fetchA8PermissionCatalog({ domain, permType }, () => cancelled);
        if (cancelled || catalog === null) return null;
        const term = keyword.toLowerCase();
        matches = {
          key,
          records: catalog.filter((p) => [
            permLabel(p.permissionCode, p), p.permissionName, p.permissionCode,
          ].some((value) => value.toLowerCase().includes(term))),
        };
        searchResult.current = matches;
      }

      const start = (pageNum - 1) * pageSize;
      return { total: matches.records.length, pageNum, pageSize, records: matches.records.slice(start, start + pageSize) };
    };
    readPage()
      .then((data) => {
        if (cancelled || data === null) return;
        const lastPage = Math.ceil(data.total / pageSize);
        if (lastPage > 0 && pageNum > lastPage && data.records.length === 0) {
          setPageNum(lastPage);
          return;
        }
        setResult(data);
        setLoading(false);
        setRefreshingQuery(null);
      }, (err) => {
        // 失败只写在列表那一块的失败卡里，不再弹提示条（ST-34、ST-57）。
        if (!cancelled) {
          const active = document.activeElement;
          const panel = active === refreshButtonRef.current
            ? active?.closest(".a8-page")?.querySelector<HTMLElement>(".rd-panel")
            : active?.closest("[data-list-pager]")?.closest<HTMLElement>(".rd-panel");
          failFocus.current = panel ?? null;
          setResult(null);
          setLoadError(displayAdminReadError(err));
          setLoading(false);
          setRefreshingQuery(null);
        }
      });
    return () => { cancelled = true; };
  }, [pageNum, pageSize, keyword, domain, permType, queryKey, reloadKey]);

  useLayoutEffect(() => {
    const panel = failFocus.current;
    if (!panel) return;
    if (!loadError) { failFocus.current = null; return; }
    // 等失败卡挂上再交。焦点已经去了别处就不动。
    const card = panel.isConnected ? panel.querySelector<HTMLElement>('.rd-block-state[data-state="error"]') : null;
    if (!card) return;
    failFocus.current = null;
    const active = document.activeElement;
    // 焦点还停在触发这次读取的页头「刷新」上也交给「重试」（刷新现在一直挂着，R2F01）；用户已移到别处就不动。
    if (active && active !== document.body && active.isConnected && active !== refreshButtonRef.current) return;
    (card.querySelector<HTMLElement>("button") ?? card).focus({ preventScroll: true });
  }, [loadError, loading, view]);

  // 矩阵按需拉:每个角色的授权明细要单独一次请求,不开矩阵就不发。
  useEffect(() => {
    if (!matrixOpen) {
      setGrants(null);
      return;
    }
    let cancelled = false;
    setMatrixLoading(true);
    setMatrixError(null);
    fetchA6RolesOverview()
      .then((overview) => cancelled ? [] : Promise.all(overview.roles.map(readRoleGrants)))
      .then((rows) => { if (!cancelled) setGrants(rows); })
      .catch((err) => {
        if (!cancelled) {
          setGrants(null);
          setMatrixError(readFailure(err, MATRIX_DENIED));
        }
      })
      .finally(() => { if (!cancelled) setMatrixLoading(false); });
    return () => { cancelled = true; matrixVersion.current += 1; };
  }, [matrixOpen, matrixReloadKey]);

  const reloadPermissions = () => setReloadKey((value) => value + 1);
  const reloadRoleSnapshot = () => setMatrixReloadKey((value) => value + 1);
  const reloadRoles = () => {
    setGrants(null);
    reloadRoleSnapshot();
  };
  const refreshPage = () => {
    setRefreshingQuery(queryKey);
    reloadPermissions();
    if (matrixOpen) reloadRoleSnapshot();
  };
  const retryRole = (role: A6RoleSummary) => {
    const retryButton = activeRoleRetry(role.id);
    const version = matrixVersion.current;
    setGrants((rows) => rows?.map((row) => row.role.id === role.id ? { ...row, retrying: true } : row) ?? null);
    readRoleGrants(role).then((result) => {
      if (version === matrixVersion.current) {
        if (!result.failure || result.failure.kind === "missing") focusMatrixHeading(retryButton);
        setGrants((rows) => rows?.map((row) => row.role.id === role.id ? result : row) ?? null);
      }
    }, () => {
      // 角色目录和授权明细使用同一读取权限。
      if (version === matrixVersion.current) {
        focusMatrixHeading(retryButton);
        setGrants(null);
        setMatrixError({ kind: "denied", message: MATRIX_DENIED });
      }
    });
  };

  // keyword debounce 300ms（ST-17）
  useEffect(() => {
    // 关键词真变了才回第 1 页：页面刚打开时这里也会跑一次，不能把已经翻到的页打回去。
    const t = setTimeout(() => {
      const next = keywordInput.trim();
      if (next === keyword) return;
      setKeyword(next);
      setPageNum(1);
    }, 300);
    return () => clearTimeout(t);
  }, [keywordInput, keyword]);

  const openDetail = (code: string, retry = false) => {
    if (!code) return;
    const requestId = ++detailRequestSeq.current;
    setDetailCode(code);
    setDetailLoading(true);
    setDetail(null);
    if (!retry) setDetailFailure(null);
    fetchA8PermissionDetail(code)
      .then((d) => {
        if (requestId !== detailRequestSeq.current) return;
        setDetail(d);
        setDetailFailure(null);
      })
      .catch((err) => {
        if (requestId === detailRequestSeq.current) {
          setDetailFailure(readFailure(err, "无权限查看这项权限的详情", "这项权限不存在或已停用。"));
        }
      })
      .finally(() => {
        if (requestId === detailRequestSeq.current) setDetailLoading(false);
      });
  };
  const closeDetail = () => {
    detailRequestSeq.current += 1;
    setDetail(null);
    setDetailFailure(null);
    setDetailLoading(false);
    setDetailCode(null);
  };

  // 同条件的页头刷新保留结果；翻页或换筛选时显示占位。
  const replacingRows = loading && refreshingQuery !== queryKey;
  const records = replacingRows ? [] : result?.records ?? [];
  const total = result?.total ?? 0;
  const filtered = keyword !== "" || keywordInput.trim() !== "" || domain !== "ALL" || permType !== "ALL";
  const clearFilters = () => {
    setKeywordInput("");
    setKeyword("");
    setDomain("ALL");
    setPermType("ALL");
    setPageNum(1);
  };
  const rolesReady = matrixOpen && !matrixError && grants !== null;
  const unreadableRoles = rolesReady ? grants.filter(({ failure }) => failure !== null) : [];
  const current = detailCode;
  const currentIndex = current ? records.findIndex((p) => p.permissionCode === current) : -1;
  const domainLabel = DOMAINS.find((d) => d.code === domain)?.label ?? domain;
  const rolesHref = reach(ROLES_PATH, ROLES_READ) ? ROLES_PATH : null;

  const rolesWith = (code: string) => (grants ?? []).filter(({ failure, codes }) => !failure && codes.has(code));
  const roleChip = ({ role }: RoleGrants) => {
    const label = <>{role.roleName}{role.status === 0 && <span className="a8-role-off">已停用</span>}</>;
    return rolesHref
      ? <Link key={role.id} className="a8-role" href={`${rolesHref}?roleId=${role.id}`} prefetch={false} aria-label={`去角色管理看「${role.roleName}」`}>{label}</Link>
      : <span key={role.id} className="a8-role">{label}</span>;
  };

  const rolesCell = (p: A8Permission) => {
    // 角色授权在重读：不拿旧授权给新读到的行下结论（RF02），整列先显示在途。
    if (matrixOpen && matrixLoading) return <span className="rd-skeleton a8-role-skel" aria-label="正在加载角色" />;
    if (!rolesReady) {
      return <Cell num main={<span className={p.boundRoleCount === 0 ? "a8-muted" : undefined}>{p.boundRoleCount} 个</span>}
        sub={matrixOpen && matrixError ? matrixError.kind === "denied" ? MATRIX_DENIED : "角色名没读到" : undefined} />;
    }
    const has = rolesWith(p.permissionCode);
    const rest = has.slice(ROLE_CHIPS);
    return (
      <span className="a8-roles">
        {has.length === 0 && unreadableRoles.length === 0 && <span className="a8-muted">无</span>}
        {has.slice(0, ROLE_CHIPS).map(roleChip)}
        {rest.length > 0 && <Explain label={`另外 ${rest.length} 个角色`} content={rest.map(({ role }) => `${role.roleName}${role.status === 0 ? "（已停用）" : ""}`).join("、")}>等 {has.length} 个</Explain>}
        {unreadableRoles.length > 0 && <span className="a8-role" data-tone="warn" title={`${unreadableRoles.length} 个角色的授权没读到，不代表没有这项权限`}>? {unreadableRoles.length} 个没读到</span>}
      </span>
    );
  };

  const countText = loading ? "正在加载…" : loadError ? "数量没读到" : `共 ${total} 条`;

  // 首次加载不写结论；翻页、换筛选在途时写在途，不拿上一份的数说现在的筛选（CP-90）。
  const conclusion = loading ? result && <Conclusion state="unknown" icon={KeyRound}>正在加载权限列表…</Conclusion> : loadError ? (
    <Conclusion state="unknown" icon={KeyRound}>权限列表没读到，这页没有判断</Conclusion>
  ) : (
    <Conclusion state="neutral" icon={KeyRound}
      explain="只算启用中的权限；数量跟着搜索和筛选变。权限由运营账号与权限登记，授权在角色管理。">
      {filtered ? `当前筛选下有 ${total} 项权限` : `共 ${total} 项已登记的权限`}
    </Conclusion>
  );

  const filterBar = (
    <div className="a-panel-filter">
      <FilterBar onClear={clearFilters} canClear={filtered}
        scope={<div className="rd-filter-scope-row a8-scope">
          <Segments label="权限类型" value={permType} onChange={(t) => { setPermType(t); setPageNum(1); }}
            items={PERM_TYPES.map((t) => ({ value: t, label: t === "ALL" ? "全部类型" : LABEL_BY_TYPE[t] }))} />
          {matrixOpen && <Segments label="怎么看" value={view} onChange={setView}
            items={[{ value: "list", label: "权限列表" }, { value: "matrix", label: "角色对照表" }]} />}
        </div>}
        sort={canReadRoles && <Button icon={<Users size={14} aria-hidden />} aria-pressed={matrixOpen}
          onClick={() => { setView(matrixOpen ? "list" : "matrix"); setMatrixRequested(!matrixOpen); }}>{matrixOpen ? "收起对照表" : "展开对照表"}</Button>}>
        <FilterField grow><Input ref={keywordInputRef} aria-label="权限搜索" placeholder="搜索权限编码或名称" value={keywordInput} onChange={(e) => setKeywordInput(e.target.value)} /></FilterField>
        <FilterField><Select aria-label="模块筛选" value={domain} onChange={(d) => { setDomain(d); setPageNum(1); }}
          options={DOMAINS.map((d) => ({ value: d.code, label: d.code === "ALL" ? "全部模块" : d.label }))} /></FilterField>
      </FilterBar>
    </div>
  );

  return (
    <RdPage className="a8-page">
      <PageHeader pageId="A8" align="summary" title="权限清单" summary="查一个权限管什么、风险多大、哪些角色有它。"
        guideContent={getA8PageGuide(canReadRoles)}
        meta={(result || loadError || loading) && <span className="rd-toolbar">
          {readAt !== null && <span>{`${businessClock(readAt)} 加载（${businessZone().label}）`}<Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" /></span>}
          <Button ref={refreshButtonRef} variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />}
            loading={loading || (matrixOpen && matrixLoading)} onClick={refreshPage}>刷新</Button>
        </span>} />
      {conclusion}

      {view === "matrix" && matrixOpen ? (
        <Panel flush title="角色权限对照表"
          sub={rolesReady && records.length > 0 && grants.length > 0 ? `本页 ${records.length} 项权限 × ${grants.length} 个角色` : countText}
          explain={`横向是角色，纵向是列表当前页的${!loading && !loadError ? ` ${records.length} 项` : ""}权限，打勾表示该角色有这项权限。包括已停用的角色。翻页只换行，角色的授权不刷新；点页头「刷新」重读权限和角色授权。`}>
          {filterBar}
          {replacingRows ? <BlockState state="loading" title="正在加载…" /> : loadError ? <BlockState state="error" title="权限列表加载失败" detail={loadError} retryKey="a8-records" onRetry={reloadPermissions} /> : <>
          {matrixLoading && !grants ? (
              <BlockState state="loading" title="正在加载…" detail="要逐个读取每个角色的授权，角色多时要等几秒。" />
            ) : matrixError?.kind === "denied" ? (
              <BlockState state="denied" title={matrixError.message} />
            ) : matrixError ? (
              <BlockState state="error" title="各角色的权限加载失败，对照表暂不可信。" detail={matrixError.message} retryKey="a8-matrix" onRetry={reloadRoles} />
            ) : !grants || grants.length === 0 ? (
              <BlockState state="empty" title="没有可展示的角色" />
            ) : records.length === 0 ? (
              filtered
                ? <BlockState state="empty" title="没有符合条件的权限" detail={<Button size="sm" onClick={() => {
                  keywordInputRef.current?.focus({ preventScroll: true });
                  clearFilters();
                }}>清除筛选</Button>} />
                : <BlockState state="empty" title="暂无已登记的权限" detail="在运营账号与权限登记后会显示在这里。" />
            ) : (
              <>
                {unreadableRoles.length > 0 && (
                  <Notice tone="warn" title={`${unreadableRoles.length} 个角色的权限没读到`}>
                    标「?」的列表示授权没读到。可在列标题下重试，角色已删除时可刷新角色目录。
                  </Notice>
                )}
                <Table label="角色权限对照表" aria-busy={loading || matrixLoading} className="a8-matrix">
                  <thead><tr>
                    <Th sticky="start">权限</Th>
                    {grants.map(({ role, failure, retrying }) => (
                      <Th key={role.id} className="a8-matrix-role" data-a8-role-id={role.id}>
                        <span className="a8-matrix-head">
                          <span>{role.roleName}</span>
                          <span className="a8-matrix-code">{role.roleCode}</span>
                          {role.status === 0 && <span className="a8-role-off">已停用</span>}
                          {failure?.kind === "missing" ? (
                            <><span className="a8-matrix-fail">{failure.message}</span><InlineRetry blocked={loading || matrixLoading} onRetry={() => {
                              focusMatrixHeading(activeRoleRetry(role.id));
                              reloadRoles();
                            }} label="刷新角色目录" /></>
                          ) : failure && (
                            <>{!retrying && <span className="a8-matrix-fail" title={failure.message}>加载失败</span>}<InlineRetry blocked={loading || matrixLoading} onRetry={() => retryRole(role)} retrying={retrying} /></>
                          )}
                        </span>
                      </Th>
                    ))}
                  </tr></thead>
                  <tbody>
                    {records.map((p) => (
                      <Tr key={p.permissionCode}>
                        <Td sticky="start"><Cell title={`${permLabel(p.permissionCode, p)}\n${p.permissionCode}`} main={permLabel(p.permissionCode, p)} sub={<span data-mono>{p.permissionCode}</span>} /></Td>
                        {grants.map(({ role, codes, failure }) => (
                          <Td key={role.id} className="a8-matrix-cell"
                            title={matrixLoading ? `${role.roleName} 的权限正在刷新` : failure ? `${role.roleName} 的权限没读到，这一格不代表没有权限` : codes.has(p.permissionCode) ? `${role.roleName} 有此权限` : `${role.roleName} 没有此权限`}>
                            {/* 角色授权在重读：新读到的行不拿旧授权下有 / 没有的结论（RF02）。 */}
                            {matrixLoading
                              ? <span className="a8-mark" data-mark="unknown" aria-label={`${role.roleName} 的权限正在刷新`}>…</span>
                              : failure
                              ? <span className="a8-mark" data-mark="unknown" aria-label={`${role.roleName} 的权限没读到，这一格不代表没有权限`}>?</span>
                              : codes.has(p.permissionCode)
                                ? <span className="a8-mark" data-mark="yes" aria-label={`${role.roleName} 有此权限`}><CheckIcon size={14} aria-hidden /></span>
                                : <span className="a8-mark" data-mark="no" aria-label={`${role.roleName} 没有此权限`}>—</span>}
                          </Td>
                        ))}
                      </Tr>
                    ))}
                  </tbody>
                </Table>
                <p className="a8-legend"><span className="a8-mark" data-mark="yes"><CheckIcon size={12} aria-hidden /></span>有这项权限<span className="a8-mark" data-mark="no">—</span>没有<span className="a8-mark" data-mark="unknown">?</span>没读到，不代表没有</p>
              </>
            )}
          </>}
        {!loadError && result && <Pager label="权限清单" total={total} page={pageNum} pageSize={pageSize} sizes={PAGE_SIZES} loading={loading}
          onPage={setPageNum} onPageSize={(s) => { setPageSize(s); setPageNum(1); }} />}
        </Panel>
      ) : (
        <Panel flush title={domain === "ALL" ? "权限列表" : `${domainLabel}的权限`} sub={countText}
          explain={canReadRoles
            ? "点一行看这项权限的详情。哪些角色有它：先显示绑定的角色数，点右上「展开对照表」读出每个角色后显示角色名。"
            : "点一行看这项权限的详情。哪些角色有它：显示绑定的角色数。"}>
        {filterBar}
        {/* 读取失败用共用失败卡，不写在表格行里：重试中焦点留在这一块，仍失败回到「重试」，读到落在这块面板（ST-34、ST-35、BUG-710）。 */}
        {loadError && !loading ? <BlockState state="error" title="权限列表加载失败" detail={loadError} retryKey="a8-records" onRetry={reloadPermissions} /> : (
        <Table label="权限清单" aria-busy={loading} className="a8-table">
          <thead><tr>
            <Th>权限</Th>
            <Th><Explain label="类型怎么分" rows={[
              { k: "查看", v: "只能看这一页或这类数据" },
              { k: "修改", v: "能改数据或配置" },
              { k: "敏感操作", v: "风险更高的修改，比如动钱、动权限" },
            ]}>允许做什么</Explain></Th>
            <Th><Explain label="可能多付钱是什么" content={AMPLIFIES_EXPLAIN}>可能多付钱</Explain></Th>
            <Th><Explain label="角色数怎么算" content="角色数只算启用中的角色。对照表里也列出已停用的角色，所以打勾的角色可能更多。">哪些角色有</Explain></Th>
          </tr></thead>
          <tbody>
            {replacingRows ? <TableLoading columns={4} rows={Math.min(pageSize, 10)} />
                : records.length === 0 ? <TableMessage columns={4} role="status">
                  {filtered ? <>没有符合条件的权限 <Button size="sm" onClick={clearFilters}>清除筛选</Button></> : "暂无已登记的权限；在运营账号与权限登记后会显示在这里。"}
                </TableMessage>
                  : records.map((p) => (
                    <Tr key={p.permissionCode} selected={p.permissionCode === current} onOpen={loading ? undefined : () => openDetail(p.permissionCode)}>
                      <Td><Cell title={`${permLabel(p.permissionCode, p)}\n${p.permissionCode}`}
                        main={<button type="button" className="rd-cell-link" aria-label={`查看权限详情 ${p.permissionCode}`} aria-haspopup="dialog" disabled={loading}
                          onClick={(event) => { event.stopPropagation(); openDetail(p.permissionCode); }}>{permLabel(p.permissionCode, p)}</button>}
                        sub={<span data-mono>{p.permissionCode}</span>} /></Td>
                      <Td><Cell main={<TypeTag type={p.permType} />} sub={menuPathText(p)} title={menuPathText(p)} /></Td>
                      <Td><Cell main={p.amplifies ? <StatusTag tone="warn" icon={Coins}>是</StatusTag> : <span className="a8-muted">否</span>} /></Td>
                      <Td>{rolesCell(p)}</Td>
                    </Tr>
                  ))}
          </tbody>
        </Table>
        )}
        {!loadError && result && <Pager label="权限清单" total={total} page={pageNum} pageSize={pageSize} sizes={PAGE_SIZES} loading={loading}
          onPage={setPageNum} onPageSize={(s) => { setPageSize(s); setPageNum(1); }} />}
        </Panel>
      )}

      <nav className="rd-links" aria-label="相关页面">
        <span>相关页面</span>
        {reach("/platform/rbac") && <Link className="rd-link" href="/platform/rbac" prefetch={false}>运营账号与权限</Link>}
        {rolesHref && <Link className="rd-link" href={rolesHref} prefetch={false}>角色管理</Link>}
        {reach("/platform/menus") && <Link className="rd-link" href="/platform/menus" prefetch={false}>菜单管理</Link>}
      </nav>

      <Drawer open={current !== null} onClose={closeDetail} icon={KeyRound} tone="role-3"
        title="权限详情"
        sub={detail ? permLabel(detail.permissionCode, detail) : current ?? undefined}
        explain="每次打开都刷新这项权限，可能和列表里的略有不同。这里只能查看。"
        nav={{ hasPrev: currentIndex > 0, hasNext: currentIndex >= 0 && currentIndex < records.length - 1,
          unavailable: loading ? "列表正在加载" : loadError ? "列表加载失败" : currentIndex < 0 ? "这一条不在当前结果里" : undefined,
          onPrev: () => openDetail(records[currentIndex - 1].permissionCode), onNext: () => openDetail(records[currentIndex + 1].permissionCode) }}>
        {detailFailure?.kind === "denied" ? <BlockState state="denied" title={detailFailure.message} />
          // 权限已删除是结论，不是读取失败：不画成失败卡，写去处（ST-35）。
          : detailFailure?.kind === "missing" ? <BlockState state="empty" title="这项权限已被删除" detail="列表里可能还显示着它，点页头「刷新」按最新内容重读。" />
          : detailFailure ? <BlockState state="error" title="权限详情加载失败" detail={detailFailure.message}
            retryKey="a8-detail" retrying={detailLoading}
            onRetry={detailFailure.kind === "error" && current ? () => openDetail(current, true) : undefined} />
          : detailLoading || !detail ? <BlockState state="loading" title="正在加载权限详情…" /> : (
          <>
            <JudgmentPoints rows={[
              { label: "允许做什么", value: <span className="a8-allow"><TypeTag type={detail.permType} />{detail.description ? operatorCopyText(detail.menuCodePath === "未归类" ? detail.description.replace("「未归类」", `「${menuPathText(detail)}」`) : detail.description) : menuPathText(detail)}</span> },
              { label: <Explain label="可能多付钱是什么" content={AMPLIFIES_EXPLAIN}>可能多付钱</Explain>, value: detail.amplifies ? <StatusTag tone="warn" icon={Coins}>是</StatusTag> : "否", state: detail.amplifies ? "warn" : undefined },
              // 角色授权在重读：不拿旧授权说「没有角色」，先用这次详情读到的启用角色数（RF02 / R2F02）。
              { label: "已绑定角色", value: rolesReady && !matrixLoading && unreadableRoles.length === 0
                ? <span className="a8-roles">{rolesWith(detail.permissionCode).length === 0 ? <span className="a8-muted">无</span> : rolesWith(detail.permissionCode).map(roleChip)}</span>
                : <span className="a8-allow">{detail.boundRoleCount} 个（启用中）{canReadRoles && !matrixOpen && <Button size="sm" onClick={() => setMatrixRequested(true)}>看是哪几个</Button>}</span> },
            ]} />
            <Facts>
              <Fact k="权限编码"><span data-mono>{detail.permissionCode}</span></Fact>
              {/* 所属菜单写真实绑定：没绑菜单时是后端的「未归类」，和模块筛选同一个说法，不写按权限码推出来的页面（B204 交付后自然一致）。 */}
              <Fact k="所属菜单">{operatorCopyText(detail.menuCodePath)}</Fact>
              <Fact k="登记的资源路径"><span data-mono>{detail.resourcePath || "—"}</span></Fact>
            </Facts>
            <nav className="rd-links" aria-label="去别的页面">
              {rolesHref && <Link className="rd-link" href={rolesHref} prefetch={false}>去角色管理看各角色的授权 →</Link>}
              {reach("/platform/rbac") && <Link className="rd-link" href="/platform/rbac" prefetch={false}>去运营账号与权限登记权限 →</Link>}
            </nav>
          </>
        )}
      </Drawer>
    </RdPage>
  );
}

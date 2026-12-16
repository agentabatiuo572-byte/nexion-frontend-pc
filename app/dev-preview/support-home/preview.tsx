"use client";

/**
 * 客服版今日概览共用块开发预览（/dev-preview/support-home）。
 * 照 /dev-preview/home/preview.tsx 读 ?state=<原型状态名>&theme=light|dark，
 * 按显式状态名集合（PERSONAL_STATE_SET / MANAGED_STATE_SET）分派本人 32 态与主管 16 态。
 * 只在开发环境存在，不发任何请求；正式组件不认识 state。
 */
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronDown, RefreshCw, Users } from "lucide-react";
import { Button, PageHeader, RdPage } from "@/app/components/rd";
import { Sidebar } from "@/app/components/shell/sidebar";
import { TopBar } from "@/app/components/shell/topbar";
import { CONSOLE_NAV } from "@/lib/nav/console-nav";
import {
  SupportBlockMessage,
  SupportCardsSection,
  SupportConclusionBanner,
  SupportCustomerListPreview,
  SupportCustomerNetwork,
  SupportExtraOpsSlot,
  SupportInlineNote,
  SupportOpportunities,
  SupportQuickViewDrawer,
  SupportQuickViewOutNotice,
  SupportWaitLane,
  type SupportBindingsRange,
  type SupportCustomerCombo,
  type SupportCustomerIdentity,
  type SupportOpportunityTabKey,
  type SupportQuickViewData,
} from "@/app/_console/command-center/support";
import {
  PersonalMaintenanceCard,
  PersonalPerformanceCard,
  PersonalProfileCard,
  PersonalRankCard,
  PersonalRecentSessionsCard,
  PersonalRecoveryPanel,
  PersonalTodoPanel,
  type PersonalPerformancePeriod,
  type PersonalTodoFilterKey,
} from "@/app/_console/command-center/support/personal";
import {
  MANAGED_STATE_SET,
  buildManagedFixture,
  type ManagedStateName,
} from "./managed-fixtures";
import {
  PERSONAL_STATE_SET,
  buildPersonalFixture,
  type PersonalStateName,
} from "./personal-fixtures";

type ResolvedPreviewState =
  | { kind: "personal"; name: PersonalStateName }
  | { kind: "managed"; name: ManagedStateName };

function resolvePreviewState(raw: string | null): ResolvedPreviewState {
  if (raw && PERSONAL_STATE_SET.has(raw)) {
    return { kind: "personal", name: raw as PersonalStateName };
  }
  if (raw && MANAGED_STATE_SET.has(raw)) {
    return { kind: "managed", name: raw as ManagedStateName };
  }
  return { kind: "personal", name: "peak" };
}

function buildSupportDomains(hasM1: boolean, hasM3: boolean, hasM5: boolean) {
  const authorities: string[] = [];
  const allowedIds = new Set<string>();
  if (hasM1) {
    authorities.push("service_m1_read");
    allowedIds.add("M1");
    allowedIds.add("M6");
  }
  if (hasM3) {
    authorities.push("service_m3_read");
    allowedIds.add("M3");
  }
  if (hasM5) {
    authorities.push("service_m5_read");
    allowedIds.add("M5");
  }
  const supportDomain = CONSOLE_NAV.find((d) => d.code === "M");
  const domains = supportDomain
    ? [{ ...supportDomain, l2: supportDomain.l2.filter((item) => allowedIds.has(item.id)) }]
    : [];
  return { authorities, domains };
}

/** 预览专用的独有块槽位卡（仅标示后续 ui-personal / ui-sup 落点，不替代正式业务块）。 */
function ExclusiveSlotCard({ title, hint }: { title: string; hint: string }) {
  return (
    <section className="sh-panel" aria-label={title}>
      <div className="sh-hd">
        <h2 className="sh-hd-title">{title}</h2>
        <span className="sh-hd-sub">{hint}</span>
      </div>
    </section>
  );
}

export function SupportHomePreview() {
  const query = useSearchParams();
  const resolved = resolvePreviewState(query.get("state"));
  const theme = query.get("theme") === "dark" ? "dark" : "light";

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  if (resolved.kind === "managed") {
    return <ManagedPreviewSample key={`managed:${resolved.name}`} stateName={resolved.name} />;
  }
  return <PersonalPreviewSample key={`personal:${resolved.name}`} stateName={resolved.name} />;
}

function PersonalPreviewSample({ stateName }: { stateName: PersonalStateName }) {
  const fixture = useMemo(() => buildPersonalFixture(stateName), [stateName]);
  const [perfPeriod, setPerfPeriod] = useState<PersonalPerformancePeriod>(fixture.exclusive.performance.period);
  const [todoFilter, setTodoFilter] = useState<PersonalTodoFilterKey>(fixture.exclusive.todo.activeFilter);
  const [soundEnabled, setSoundEnabled] = useState(fixture.exclusive.todo.alertSettings?.soundEnabled ?? true);
  const [desktopEnabled, setDesktopEnabled] = useState(fixture.exclusive.todo.alertSettings?.desktopEnabled ?? true);
  const [todoRecovered, setTodoRecovered] = useState(false);
  const [policyRecovered, setPolicyRecovered] = useState(false);
  const [staleRecovered, setStaleRecovered] = useState(false);
  const [range, setRange] = useState<SupportBindingsRange>(fixture.network.bindings.range);
  const [combo, setCombo] = useState<SupportCustomerCombo>(fixture.customers?.activeCombo ?? "funds");
  const [oppTab, setOppTab] = useState<SupportOpportunityTabKey>(fixture.opportunities.activeTab);
  const [drawerOpen, setDrawerOpen] = useState(fixture.quickView.initialOpen);
  const [drawerCustomer, setDrawerCustomer] = useState<SupportCustomerIdentity | null>(null);
  const [outNoticeVisible, setOutNoticeVisible] = useState(Boolean(fixture.quickViewOutNotice));
  const [networkRecovered, setNetworkRecovered] = useState(false);
  const [fundsRecovered, setFundsRecovered] = useState(false);
  const [recoveryCheckMap, setRecoveryCheckMap] = useState<Record<string, string>>({});

  const shellNav = useMemo(
    () => buildSupportDomains(fixture.hasM1, fixture.hasM3Read, false),
    [fixture.hasM1, fixture.hasM3Read],
  );

  const openQuickView = (customer: SupportCustomerIdentity) => {
    setDrawerCustomer(customer);
    setDrawerOpen(true);
  };

  const quickViewData: SupportQuickViewData = useMemo(() => {
    if (!drawerCustomer) return fixture.quickView.data;
    return { ...fixture.quickView.data, customer: drawerCustomer };
  }, [drawerCustomer, fixture.quickView.data]);

  const activeBanner =
    fixture.banner &&
    !(todoRecovered && stateName === "todo-failed")
      ? {
          ...fixture.banner,
          action:
            fixture.banner.action && !fixture.banner.action.href && !fixture.banner.action.onClick
              ? { ...fixture.banner.action, onClick: () => setTodoRecovered(true) }
              : fixture.banner.action,
        }
      : null;

  const activeRecovery = fixture.exclusive.recovery
    ? {
        ...fixture.exclusive.recovery,
        items: fixture.exclusive.recovery.items.map((item) => ({
          ...item,
          checkMessage: recoveryCheckMap[item.id] ?? item.checkMessage,
          action:
            item.actionKind === "query" && item.action
              ? {
                  ...item.action,
                  onClick: () =>
                    setRecoveryCheckMap((prev) => ({
                      ...prev,
                      [item.id]: "刚查过，还没有结果，稍后再查。",
                    })),
                }
              : item.action,
        })),
      }
    : null;

  const activePerfPeriodData = fixture.exclusive.performanceByPeriod[perfPeriod];
  const perfProps = {
    ...fixture.exclusive.performance,
    ...activePerfPeriodData,
    period: perfPeriod,
    onPeriodChange: setPerfPeriod,
  };

  const activeDays = range === "30d" ? fixture.bindingsDays30d : fixture.bindingsDays7d;
  const networkProps = {
    ...fixture.network,
    status: networkRecovered ? ("ready" as const) : fixture.network.status,
    onRetry: () => setNetworkRecovered(true),
    bindings: {
      ...fixture.network.bindings,
      range,
      onRangeChange: setRange,
      days: activeDays,
    },
  };

  const activeViewAll =
    fixture.customers?.viewAll && combo === "team"
      ? { ...fixture.customers.viewAll, label: "查看全部 · 带上「裂变」这组列" }
      : fixture.customers?.viewAll;

  const customerProps = fixture.customers && {
    ...fixture.customers,
    activeCombo: combo,
    onComboChange: setCombo,
    fundsError: fundsRecovered
      ? null
      : fixture.customers.fundsError
        ? { ...fixture.customers.fundsError, onRetry: () => setFundsRecovered(true) }
        : null,
    rows: fixture.customers.rows.map((row) => ({
      ...row,
      onOpenQuickView: () => openQuickView(row.customer),
    })),
    viewAll: activeViewAll,
  };

  const oppTeamRows = (
    oppTab === "teamUnpaid"
      ? fixture.opportunitiesByTab.teamUnpaid
      : oppTab === "paidNoInvites"
        ? fixture.opportunitiesByTab.paidNoInvites
        : fixture.opportunitiesByTab.teamPaid
  ).map((row) => ({
    ...row,
    onOpenQuickView: () => openQuickView(row.customer),
  }));

  const oppPendingRows = fixture.opportunitiesByTab.pendingPayment.rows.map((row) => ({
    ...row,
    onOpenQuickView: () => openQuickView(row.customer),
  }));

  const oppGrowthRows = fixture.opportunitiesByTab.growth7d.map((row) => ({
    ...row,
    onOpenQuickView: () => openQuickView(row.customer),
  }));

  const activeOppTabMeta = fixture.opportunities.tabs.find((t) => t.key === oppTab);
  const resolvedOppTabStatus = activeOppTabMeta?.unavailable
    ? ("unavailable" as const)
    : oppTab === "paidNoInvites" && oppTeamRows.length === 0
      ? ("empty" as const)
      : fixture.opportunities.tabStatus;

  const baseTodo = fixture.exclusive.todo;
  const filteredTodoRows = fixture.exclusive.todoRowsByFilter[todoFilter].map((row) => ({
    ...row,
    onOpenQuickView: () => openQuickView(row.customer),
  }));
  const resolvedTodoMode =
    baseTodo.mode === "newAdvisor" || baseTodo.mode === "allClear"
      ? baseTodo.mode
      : todoFilter === "due" && baseTodo.counts?.due === null
        ? ("noCycle" as const)
        : filteredTodoRows.length === 0
          ? ("filterEmpty" as const)
          : ("list" as const);

  const todoProps = {
    ...baseTodo,
    status: todoRecovered ? ("ready" as const) : baseTodo.status,
    mode: resolvedTodoMode,
    activeFilter: todoFilter,
    onFilterChange: setTodoFilter,
    onRetry: () => setTodoRecovered(true),
    alertSettings: baseTodo.alertSettings
      ? {
          soundEnabled,
          desktopEnabled,
          onToggleSound: () => setSoundEnabled((prev) => !prev),
          onToggleDesktop: () => setDesktopEnabled((prev) => !prev),
        }
      : null,
    timeoutPolicyError:
      policyRecovered || !baseTodo.timeoutPolicyError
        ? null
        : { ...baseTodo.timeoutPolicyError, onRetry: () => setPolicyRecovered(true) },
    staleNotice:
      staleRecovered || !baseTodo.staleNotice
        ? null
        : { ...baseTodo.staleNotice, onRetry: () => setStaleRecovered(true) },
    rows: filteredTodoRows,
  };

  const personalCards = [
    <PersonalMaintenanceCard key="maintenance" {...fixture.exclusive.cards.maintenance} />,
    fixture.exclusive.cards.recentSessions ? (
      <PersonalRecentSessionsCard key="recent" {...fixture.exclusive.cards.recentSessions} />
    ) : null,
    <PersonalProfileCard key="profile" {...fixture.exclusive.cards.profileCard} />,
  ];

  return (
    <div
      className="grid min-h-screen w-full"
      style={{
        gridTemplateColumns: "var(--admin-sidebar-w) minmax(0, 1fr)",
        gridTemplateRows: "var(--admin-topbar-h) minmax(0, 1fr)",
        background: "var(--rd-bg)",
      }}
    >
      <div
        style={{
          gridColumn: 1,
          gridRow: "1 / span 2",
          minWidth: 0,
          background: "var(--rd-side-bg)",
          boxShadow: "inset -1px 0 0 var(--rd-line)",
        }}
      >
        <div style={{ position: "sticky", top: 0, height: "100vh" }}>
          <Sidebar
            role="support"
            domains={shellNav.domains}
            collapsed={false}
            expanded={["M"]}
            servicePending={0}
          />
        </div>
      </div>
      <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
        <TopBar
          role="support"
          operator={fixture.operator}
          domains={shellNav.domains}
          authorities={shellNav.authorities}
          servicePending={0}
        />
      </div>
      <main style={{ gridColumn: 2, gridRow: 2, minWidth: 0, padding: "var(--admin-gutter)" }}>
        <div className="content-shell">
          <RdPage className="sh-page">
            <PageHeader
              pageId="B0"
              title="今日概览"
              status={
                fixture.dualView ? (
                  <div className="sh-seg" role="radiogroup" aria-label="视角">
                    <button type="button" role="radio" aria-checked={false}>
                      负责组
                    </button>
                    <button type="button" role="radio" aria-checked={true}>
                      我本人
                    </button>
                  </div>
                ) : undefined
              }
              meta={fixture.loadedAt ?? undefined}
              actions={
                <Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />}>
                  刷新
                </Button>
              }
            />

            {outNoticeVisible && fixture.quickViewOutNotice && (
              <SupportQuickViewOutNotice
                message={fixture.quickViewOutNotice}
                onDismiss={() => setOutNoticeVisible(false)}
              />
            )}

            {activeBanner && <SupportConclusionBanner {...activeBanner} />}

            {activeRecovery && <PersonalRecoveryPanel {...activeRecovery} />}

            <div className="shp-grid-top">
              <PersonalRankCard {...fixture.exclusive.rank} />
              <PersonalPerformanceCard {...perfProps} />
            </div>

            <SupportCustomerNetwork {...networkProps} />

            {customerProps && <SupportCustomerListPreview {...customerProps} />}

            <SupportOpportunities
              {...fixture.opportunities}
              activeTab={oppTab}
              onTabChange={setOppTab}
              tabStatus={resolvedOppTabStatus}
              teamRows={oppTeamRows}
              pendingOrderTotal={fixture.opportunitiesByTab.pendingPayment.total}
              pendingOrderRows={oppPendingRows}
              growthRows={oppGrowthRows}
            />

            <PersonalTodoPanel {...todoProps} />

            <SupportCardsSection cards={personalCards} />

            <SupportExtraOpsSlot>{null}</SupportExtraOpsSlot>

            <SupportQuickViewDrawer
              open={drawerOpen}
              onClose={() => setDrawerOpen(false)}
              data={quickViewData}
              sessionAction={
                fixture.quickView.sessionActionLabel
                  ? { label: fixture.quickView.sessionActionLabel, href: "#qv-session", variant: "primary" }
                  : undefined
              }
              profileAction={
                fixture.quickView.showProfileAction ? { label: "完整档案", href: "#qv-profile" } : undefined
              }
              teamAction={fixture.quickView.showTeamAction ? { label: "团队分析", href: "#qv-team" } : undefined}
            />
          </RdPage>
        </div>
      </main>
    </div>
  );
}

function ManagedPreviewSample({ stateName }: { stateName: ManagedStateName }) {
  const fixture = useMemo(() => buildManagedFixture(stateName), [stateName]);
  const [range, setRange] = useState<SupportBindingsRange>(fixture.network.bindings.range);
  const [combo, setCombo] = useState<SupportCustomerCombo>(fixture.customers?.activeCombo ?? "service");
  const [oppTab, setOppTab] = useState<SupportOpportunityTabKey>(fixture.opportunities.activeTab);
  const [drawerOpen, setDrawerOpen] = useState(fixture.quickView.initialOpen);
  const [drawerCustomer, setDrawerCustomer] = useState<SupportCustomerIdentity | null>(null);

  const shellNav = useMemo(
    () => buildSupportDomains(fixture.hasM1, fixture.hasM3Read, true),
    [fixture.hasM1, fixture.hasM3Read],
  );

  const openQuickView = (customer: SupportCustomerIdentity) => {
    setDrawerCustomer(customer);
    setDrawerOpen(true);
  };

  const quickViewData: SupportQuickViewData = useMemo(() => {
    if (!drawerCustomer) return fixture.quickView.data;
    return { ...fixture.quickView.data, customer: drawerCustomer };
  }, [drawerCustomer, fixture.quickView.data]);

  const activeDays = range === "30d" ? fixture.bindingsDays30d : fixture.bindingsDays7d;
  const networkProps = {
    ...fixture.network,
    bindings: {
      ...fixture.network.bindings,
      range,
      onRangeChange: setRange,
      days: activeDays,
    },
  };

  const activeViewAll =
    fixture.customers?.viewAll && combo === "team"
      ? { ...fixture.customers.viewAll, label: "查看全部 · 带上「裂变」这组列" }
      : fixture.customers?.viewAll;

  const customerProps = fixture.customers && {
    ...fixture.customers,
    activeCombo: combo,
    onComboChange: setCombo,
    rows: fixture.customers.rows.map((row) => ({
      ...row,
      onOpenQuickView: () => openQuickView(row.customer),
    })),
    viewAll: activeViewAll,
  };

  const oppTeamRows = (
    oppTab === "teamUnpaid"
      ? fixture.opportunitiesByTab.teamUnpaid
      : oppTab === "paidNoInvites"
        ? fixture.opportunitiesByTab.paidNoInvites
        : fixture.opportunitiesByTab.teamPaid
  ).map((row) => ({
    ...row,
    onOpenQuickView: () => openQuickView(row.customer),
  }));

  const oppPendingRows = fixture.opportunitiesByTab.pendingPayment.rows.map((row) => ({
    ...row,
    onOpenQuickView: () => openQuickView(row.customer),
  }));

  const oppGrowthRows = fixture.opportunitiesByTab.growth7d.map((row) => ({
    ...row,
    onOpenQuickView: () => openQuickView(row.customer),
  }));

  const activeOppTabMeta = fixture.opportunities.tabs.find((t) => t.key === oppTab);
  const resolvedOppTabStatus = activeOppTabMeta?.unavailable
    ? ("unavailable" as const)
    : fixture.opportunities.tabStatus;

  const headerStatus = (
    <>
      {fixture.dualView && (
        <div className="sh-seg" role="radiogroup" aria-label="视角">
          <button type="button" role="radio" aria-checked={true}>
            负责组
          </button>
          <button type="button" role="radio" aria-checked={false}>
            我本人
          </button>
        </div>
      )}
      {!fixture.noGroup && fixture.hasM1 && (
        <button type="button" className="sh-btn" data-size="md">
          <Users size={14} aria-hidden />
          <span className="sh-muted">负责组</span>
          <b>{fixture.scopeLabel}</b>
          {fixture.scopeSub && <span className="sh-muted">{fixture.scopeSub}</span>}
          <ChevronDown size={13} aria-hidden />
        </button>
      )}
    </>
  );

  return (
    <div
      className="grid min-h-screen w-full"
      style={{
        gridTemplateColumns: "var(--admin-sidebar-w) minmax(0, 1fr)",
        gridTemplateRows: "var(--admin-topbar-h) minmax(0, 1fr)",
        background: "var(--rd-bg)",
      }}
    >
      <div
        style={{
          gridColumn: 1,
          gridRow: "1 / span 2",
          minWidth: 0,
          background: "var(--rd-side-bg)",
          boxShadow: "inset -1px 0 0 var(--rd-line)",
        }}
      >
        <div style={{ position: "sticky", top: 0, height: "100vh" }}>
          <Sidebar
            role="support"
            domains={shellNav.domains}
            collapsed={false}
            expanded={["M"]}
            servicePending={0}
          />
        </div>
      </div>
      <div style={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
        <TopBar
          role="support"
          operator={fixture.operator}
          domains={shellNav.domains}
          authorities={shellNav.authorities}
          servicePending={0}
        />
      </div>
      <main style={{ gridColumn: 2, gridRow: 2, minWidth: 0, padding: "var(--admin-gutter)" }}>
        <div className="content-shell">
          <RdPage className="sh-page">
            <PageHeader
              pageId="B0"
              title="今日概览"
              status={headerStatus}
              meta={fixture.loadedAt ?? undefined}
              actions={
                <Button size="sm" variant="ghost" icon={<RefreshCw size={14} aria-hidden />}>
                  刷新
                </Button>
              }
            />

            {fixture.noGroup ? (
              <section className="sh-panel" aria-label="无负责组">
                <SupportBlockMessage
                  kind="empty"
                  icon={Users}
                  tone="violet"
                  title="你还没有负责的组"
                  detail="由超级管理员为你分配负责组后，这里显示负责组的业绩、组员和接待情况；首页不会改看全员的数据"
                  minHeight={360}
                />
              </section>
            ) : (
              <>
                {fixture.banner && <SupportConclusionBanner {...fixture.banner} />}

                <SupportCustomerNetwork {...networkProps} />

                {customerProps && <SupportCustomerListPreview {...customerProps} />}

                <SupportOpportunities
                  {...fixture.opportunities}
                  activeTab={oppTab}
                  onTabChange={setOppTab}
                  tabStatus={resolvedOppTabStatus}
                  teamRows={oppTeamRows}
                  pendingOrderTotal={fixture.opportunitiesByTab.pendingPayment.total}
                  pendingOrderRows={oppPendingRows}
                  growthRows={oppGrowthRows}
                />

                <div className="sh-extra-ops">
                  <div className="sh-tier-divider">接待现场</div>
                  <section className="sh-panel" aria-label="现在等待轴预览">
                    <div className="sh-hd">
                      <h2 className="sh-hd-title">现在 · 等待轴</h2>
                      <span className="sh-hd-sub">
                        共用等待轴组件（无人接待 / 组内待回复完整舱位与组员接待由 ui-sup 接入）
                      </span>
                    </div>
                    <div className="sh-cards-grid" data-cols="2">
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <span className="sh-zlab-title">无人接待</span>
                        <SupportWaitLane {...fixture.unassignedLane} />
                        {fixture.unassignedThresholdNote && (
                          <SupportInlineNote message={fixture.unassignedThresholdNote} onRetry={() => {}} />
                        )}
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <span className="sh-zlab-title">组内待回复</span>
                        <SupportWaitLane {...fixture.groupReplyLane} />
                      </div>
                    </div>
                  </section>
                </div>

                <SupportCardsSection
                  cards={fixture.cardSlotTitles.map((slotTitle) => (
                    <ExclusiveSlotCard key={slotTitle} title={slotTitle} hint="兼任常开卡片槽位（ui-sup）" />
                  ))}
                />

                <SupportExtraOpsSlot>{null}</SupportExtraOpsSlot>

                <SupportQuickViewDrawer
                  open={drawerOpen}
                  onClose={() => setDrawerOpen(false)}
                  data={quickViewData}
                  sessionAction={
                    fixture.quickView.sessionActionLabel
                      ? { label: fixture.quickView.sessionActionLabel, href: "#qv-session", variant: "primary" }
                      : undefined
                  }
                  profileAction={
                    fixture.quickView.showProfileAction ? { label: "完整档案", href: "#qv-profile" } : undefined
                  }
                  teamAction={fixture.quickView.showTeamAction ? { label: "团队分析", href: "#qv-team" } : undefined}
                />
              </>
            )}
          </RdPage>
        </div>
      </main>
    </div>
  );
}

"use client";

import { createElement, useState, type ComponentType } from "react";
import dynamic from "next/dynamic";
import type { DomainViewMeta } from "./domain-header";
import { DomainModuleLoading } from "./domain-module-state";

// The route and its domain use the same imports. Webpack shares in-flight chunks;
// warming never mounts a component, runs a hook or starts a page read.
function part<P extends object>(load: () => Promise<ComponentType<P>>) {
  let ready: ComponentType<P> | undefined;
  const preload = () => load().then(component => (ready = component));
  const Later = dynamic<P>(preload, { loading: DomainModuleLoading });
  // 代码已经下载好就直接渲染。走 Suspense 会先出一次占位，React 还会把占位后的内容再压 300 毫秒，嵌套几层压几次。
  // 每次挂载只选一次，不会因为中途下载完而重挂。
  function Part(props: P) {
    const [Component] = useState<ComponentType<P>>(() => ready ?? Later);
    return createElement(Component, props);
  }
  return Object.assign(Part, { preload });
}

type Domain = ComponentType<{ meta: DomainViewMeta }> & { preload: () => Promise<unknown> };
export const domains: Record<string, Domain> = {
  A: part(() => import("./a-view").then(m => m.ADomainView)),
  C: part(() => import("./c-view").then(m => m.CDomainView)),
  D: part(() => import("./d-view").then(m => m.DDomainView)),
  E: part(() => import("./e-view").then(m => m.EDomainView)),
  F: part(() => import("./f-view").then(m => m.FDomainView)),
  G: part(() => import("./g-view").then(m => m.GDomainView)),
  H: part(() => import("./h-view").then(m => m.HDomainView)),
  I: part(() => import("./i-view").then(m => m.IDomainView)),
  J: part(() => import("./j-view").then(m => m.JDomainView)),
  K: part(() => import("./k-view").then(m => m.KDomainView)),
  L: part(() => import("./l-view").then(m => m.LDomainView)),
  M: part(() => import("./m-view").then(m => m.MDomainView)),
};

export const tabs = {
  A1: part(() => import("./a-tabs/a1-accounts").then(m => m.A1Accounts)),
  A2: part(() => import("./a-tabs/a2-audit").then(m => m.A2Audit)),
  A3: part(() => import("./a-tabs/a3-page").then(m => m.A3Page)),
  A4: part(() => import("./a-tabs/a4-events").then(m => m.A4Events)),
  A9: part(() => import("./a-tabs/a9-developer-access").then(m => m.A9DeveloperAccess)),
  C1: part(() => import("./c-tabs/c1-search").then(m => m.C1Search)),
  C2: part(() => import("./c-tabs/c2-actions").then(m => m.C2Actions)),
  C3: part(() => import("./c-tabs/c3-adjust").then(m => m.C3Adjust)),
  C5: part(() => import("./c-tabs/c5-security").then(m => m.C5Security)),
  C6: part(() => import("./c-tabs/c6-regrisk").then(m => m.C6Regrisk)),
  D1: part(() => import("./d-tabs/d1-recon").then(m => m.D1Recon)),
  D2: part(() => import("./d-tabs/d2-withdrawals").then(m => m.D2Withdrawals)),
  D3: part(() => import("./d-tabs/d3-treasury").then(m => m.D3Treasury)),
  D4: part(() => import("./d-tabs/d4-ledger").then(m => m.D4Ledger)),
  D5: part(() => import("./d-tabs/d5-params").then(m => m.D5Params)),
  D6: part(() => import("./d-tabs/d6-fx").then(m => m.D6Fx)),
  D8: part(() => import("./d-tabs/d8-channels").then(m => m.D8Channels)),
  E1: part(() => import("./e-tabs/hosting-centers").then(m => m.E1Area)),
  E2: part(() => import("./e-tabs/e2-tasks").then(m => m.E2Tasks)),
  E3: part(() => import("./e-tabs/e3-lifecycle").then(m => m.E3Lifecycle)),
  E4: part(() => import("./e-tabs/e4-orders").then(m => m.E4Orders)),
  E5: part(() => import("./e-tabs/e5-ops").then(m => m.E5Ops)),
  E6: part(() => import("./e-tabs/e6-compute-config").then(m => m.E6ComputeConfig)),
  F1: part(() => import("./f-tabs/f1-vrank").then(m => m.F1Vrank)),
  F2: part(() => import("./f-tabs/f2-page").then(m => m.F2Page)),
  F3: part(() => import("./f-tabs/f3-binary").then(m => m.F3Binary)),
  F4: part(() => import("./f-tabs/f4-ops").then(m => m.F4Ops)),
  F5: part(() => import("./f-tabs/f5-audit").then(m => m.F5Audit)),
  G1: part(() => import("./g-tabs/g1-staking").then(m => m.G1Staking)),
  G2: part(() => import("./g-tabs/g2-exchange").then(m => m.G2Exchange)),
  G3: part(() => import("./g-tabs/g3-market").then(m => m.G3Market)),
  G4: part(() => import("./g-tabs/g4-genesis").then(m => m.G4Genesis)),
  G7: part(() => import("./g-tabs/g7-repurchase").then(m => m.G7Repurchase)),
  H1: part(() => import("./h-tabs/h1-phase").then(m => m.default)),
  H2: part(() => import("./h-tabs/h2-trial").then(m => m.default)),
  H3: part(() => import("./h-tabs/h3-quest-tasks").then(m => m.default)),
  H4: part(() => import("./h-tabs/h4-promotions").then(m => m.default)),
  H5: part(() => import("./h-tabs/h5-daily-milestones").then(m => m.default)),
  H6: part(() => import("./h-tabs/h6-create-host").then(m => m.H6CreateHost)),
  H7: part(() => import("./h-tabs/h7-voucher-config").then(m => m.default)),
  H8: part(() => import("./h-tabs/h8-referral-rewards").then(m => m.default)),
  H9: part(() => import("./h-tabs/h9-public-stats").then(m => m.default)),
  I1: part(() => import("./i-tabs/i1-copy-ab").then(m => m.I1CopyAb)),
  I2: part(() => import("./i-tabs/i2-nova").then(m => m.I2Nova)),
  I3: part(() => import("./i-tabs/i3-campaign").then(m => m.I3Campaign)),
  I4: part(() => import("./i-tabs/i4-trust").then(m => m.I4Trust)),
  I5: part(() => import("./i-tabs/i5-disclosures").then(m => m.I5Disclosures)),
  I6: part(() => import("./i-tabs/i6-i18n").then(m => m.I6I18n)),
  I8: part(() => import("./i-tabs/i8-website").then(m => m.I8Website)),
  I9: part(() => import("./i-tabs/i9-important-notices").then(m => m.I9ImportantNotices)),
  J1: part(() => import("./j-tabs/j1-killswitch").then(m => m.J1KillSwitch)),
  J2: part(() => import("./j-tabs/j2-geoblock").then(m => m.J2GeoBlock)),
  J3: part(() => import("./j-tabs/j3-tamper").then(m => m.J3Tamper)),
  J4: part(() => import("./j-tabs/j4-sop").then(m => m.J4Sop)),
  K1: part(() => import("./k-tabs/k1-multiaccount").then(m => m.K1MultiAccount)),
  K2: part(() => import("./k-tabs/k2-arbitrage").then(m => m.K2Arbitrage)),
  K3: part(() => import("./k-tabs/k3-rules").then(m => m.K3Rules)),
  K4: part(() => import("./k-tabs/k4-scoring").then(m => m.K4Scoring)),
  L1: part(() => import("./l-tabs/l1-kpi").then(m => m.L1Kpi)),
  L2: part(() => import("./l-tabs/l2-funnel").then(m => m.L2Funnel)),
  L3: part(() => import("./l-tabs/l3-finance").then(m => m.L3Finance)),
  L4: part(() => import("./l-tabs/l4-ops").then(m => m.L4Ops)),
  L5: part(() => import("./l-tabs/l5-export").then(m => m.L5Export)),
  L6: part(() => import("./l-tabs/l6-behavior-heatmap").then(m => m.L6BehaviorHeatmap)),
  L7: part(() => import("./l-tabs/l7-client-downloads").then(m => m.L7ClientDownloads)),
  M1: part(() => import("./m-tabs/m1-analytics-workbench").then(m => m.M1AnalyticsWorkbench)),
  M3: part(() => import("./m-tabs/m3-dedicated-chat").then(m => m.M3DedicatedChat)),
  M4: part(() => import("./m-tabs/m4-kb-sla").then(m => m.M4KbSla)),
  M5: part(() => import("./m-tabs/m5-page").then(m => m.M5Page)),
  M6: part(() => import("./m-tabs/m6-leaderboard").then(m => m.M6Leaderboard)),
};

export const K2HeaderActions = part(() => import("./k-tabs/k2-arbitrage").then(m => m.K2HeaderActions));
export const K4HeaderActions = part(() => import("./k-tabs/k4-scoring").then(m => m.K4HeaderActions));
export const H4LegacyCenter = part(() => import("./h-tabs/h4-legacy-center").then(m => m.default));

export const RetainedDomain = part(() => import("./registry").then(m => m.RetainedDomain));
export const home = part(() => import("@/app/_console/page").then(m => m.default));
export const userDetail = part(() => import("@/app/_console/users/search/[id]/page").then(m => m.default));

export function preloadPage(id: string) {
  if (!Object.hasOwn(tabs, id)) return; // Other entries have their own Next page.
  // Speculative failure must not poison React.lazy; rendering still has the page boundary.
  if (id !== "M6") void domains[id[0]].preload().catch(() => {});
  void tabs[id as keyof typeof tabs].preload().catch(() => {});
}

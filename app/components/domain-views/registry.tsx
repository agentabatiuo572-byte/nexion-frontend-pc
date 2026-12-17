"use client";

import type { DomainViewMeta } from "./domain-header";
import { buildDomainViewMeta } from "./ported";
import { DomainModuleBoundary } from "./domain-module-state";
import { domains, home as Home, tabs } from "./page-modules";
import "./f-domain.css";

export function RetainedDomain({ path }: { path: string }) {
  if (path === "/") return <Home />;
  const meta = buildDomainViewMeta(path);
  return meta && <DomainViewSwitch code={meta.domainCode} meta={meta} />;
}

export function DomainViewSwitch({ code, meta }: { code: string; meta: DomainViewMeta }) {
  if (code === "M" && meta.l2Id === "M6") return <DomainModuleBoundary key="M6"><tabs.M6 /></DomainModuleBoundary>;
  const View = domains[code];
  if (!View) return null;
  return <DomainModuleBoundary key={meta.l2Id}><View meta={meta} /></DomainModuleBoundary>;
}

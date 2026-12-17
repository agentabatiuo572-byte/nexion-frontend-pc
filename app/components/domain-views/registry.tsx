"use client";

import type { DomainViewMeta } from "./domain-header";
import { DomainModuleBoundary } from "./domain-module-state";
import { domains, tabs } from "./page-modules";
import "./f-domain.css";

export function DomainViewSwitch({ code, meta }: { code: string; meta: DomainViewMeta }) {
  if (code === "M" && meta.l2Id === "M6") return <DomainModuleBoundary key="M6"><tabs.M6 /></DomainModuleBoundary>;
  const View = domains[code];
  if (!View) return null;
  return <DomainModuleBoundary key={meta.l2Id}><View meta={meta} /></DomainModuleBoundary>;
}

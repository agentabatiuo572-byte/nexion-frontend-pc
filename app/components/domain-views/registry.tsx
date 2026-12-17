"use client";

import type { DomainViewMeta } from "./domain-header";
import { buildDomainViewMeta } from "./ported";
import dynamic from "next/dynamic";
import { DomainModuleBoundary, DomainModuleLoading } from "./domain-module-state";
import { domains, tabs } from "./page-modules";
import "./f-domain.css";

const CommandCenter = dynamic(() => import("@/app/_console/page"), { loading: DomainModuleLoading });

export function RetainedDomain({ path }: { path: string }) {
  if (path === "/") return <CommandCenter />;
  const meta = buildDomainViewMeta(path);
  return meta && <DomainViewSwitch code={meta.domainCode} meta={meta} />;
}

export function DomainViewSwitch({ code, meta }: { code: string; meta: DomainViewMeta }) {
  if (code === "M" && meta.l2Id === "M6") return <DomainModuleBoundary key="M6"><tabs.M6 /></DomainModuleBoundary>;
  const View = domains[code];
  if (!View) return null;
  return <DomainModuleBoundary key={meta.l2Id}><View meta={meta} /></DomainModuleBoundary>;
}

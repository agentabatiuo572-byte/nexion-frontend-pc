"use client";

/**
 * J 紧急与合规控制 — design_handoff_j_domain 设计稿 port(2026-06-10 重构)。
 * 4 子页独立:J1 紧急停用开关 / J2 地区访问限制 / J3 篡改防御监控(纯只读) / J4 监管要求应急处理。
 * 真写统一走后端 /emergency/* 接口;概览为空时由后端写入 MySQL 种子后再查出。
 * OperationConfirmModal 显式 edit 契约(调参传 edit,处置不传)。
 * J3 处置权移交:冻结 → C2(/users/actions)、簇建档 → K1(/risk/multi-account),本页仅跨域跳转(PRD §15.4)。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./j-domain.css";
import { RdPage } from "@/app/components/rd";
import { OperationConfirmModal, useToast } from "./design-kit";
import type { DomainViewMeta } from "./domain-header";
import { fetchJ4NotifyTemplateOptions, fetchJEmergencyOverviews, jEmergencyActions, type JEmergencyData } from "@/lib/admin/j-client";
import { J1KillSwitch } from "./j-tabs/j1-killswitch";
import { J2GeoBlock } from "./j-tabs/j2-geoblock";
import { J3Tamper } from "./j-tabs/j3-tamper";
import { J4Sop } from "./j-tabs/j4-sop";
import type { JCtx, ActionConfirmReq } from "./j-tabs/types";
import { displayAdminReadError } from "@/lib/admin/error-messages";

/** J4 单独成页(对齐 PRD §15.4 应急 SOP 独立;原 J4→J3 折叠取消)。 */
type JTab = "J1" | "J2" | "J3" | "J4";
const FOLD: Record<string, JTab> = { J1: "J1", J2: "J2", J3: "J3", J4: "J4" };
type J3Window = "24h" | "7d" | "30d";

function readJ3LocationState(): { window: J3Window; page: number; pageSize: number } {
  if (typeof window === "undefined") return { window: "24h", page: 1, pageSize: 5 };
  const params = new URLSearchParams(window.location.search);
  const rawWindow = params.get("window");
  const selectedWindow: J3Window = rawWindow === "7d" || rawWindow === "30d" ? rawWindow : "24h";
  const parsedPage = Number(params.get("accountPage"));
  const parsedPageSize = params.getAll("accountPageSize");
  return {
    window: selectedWindow,
    page: Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
    pageSize: parsedPageSize.length === 1 && ["5", "20", "50"].includes(parsedPageSize[0]) ? Number(parsedPageSize[0]) : 5,
  };
}

function persistJ3LocationState(windowKey: J3Window, page: number, pageSize: number) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set("window", windowKey);
  url.searchParams.set("accountPage", String(page));
  if (pageSize === 5) url.searchParams.delete("accountPageSize");
  else url.searchParams.set("accountPageSize", String(pageSize));
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

export function JDomainView({ meta }: { meta: DomainViewMeta }) {
  const [toastNode, setToast] = useToast();
  const tab = useMemo(() => FOLD[meta.l2Id] ?? "J1", [meta.l2Id]);
  const [mc, setActionConfirm] = useState<ActionConfirmReq | null>(null);
  const [emergency, setEmergency] = useState<JEmergencyData>({});
  const [contentLoading, setContentLoading] = useState(true);
  const [contentError, setContentError] = useState<string | null>(null);
  const [notify, setNotify] = useState<Pick<JEmergencyData, "notifyTemplates" | "notifyTemplatesError">>({});
  const [notifyTemplatesLoading, setNotifyTemplatesLoading] = useState(false);
  const notifyRequest = useRef<Promise<void> | null>(null);

  const reloadJ4NotifyTemplates = useCallback(() => {
    if (notifyRequest.current) return notifyRequest.current;
    setNotifyTemplatesLoading(true);
    const request = fetchJ4NotifyTemplateOptions().then(
      notifyTemplates => setNotify({ notifyTemplates }),
      error => setNotify({ notifyTemplates: [], notifyTemplatesError: displayAdminReadError(error) }),
    ).finally(() => {
      notifyRequest.current = null;
      setNotifyTemplatesLoading(false);
    });
    notifyRequest.current = request;
    return request;
  }, []);

  const reloadJEmergency = useCallback(async () => {
    setContentLoading(true);
    setContentError(null);
    try {
      const j3State = readJ3LocationState();
      const next = await (tab === "J3"
        ? fetchJEmergencyOverviews(tab, j3State.window, j3State.page, j3State.pageSize)
        : fetchJEmergencyOverviews(tab));
      setEmergency(next);
      return next;
    } catch (error) {
      setEmergency({});
      setContentError(error instanceof Error ? displayAdminReadError(error) : "应急控制数据读取失败，请稍后重试。");
      throw error;
    } finally {
      setContentLoading(false);
    }
  }, [tab]);

  const reloadJEmergencyPage = useCallback(() => {
    const main = reloadJEmergency();
    if (tab === "J4") void reloadJ4NotifyTemplates();
    return main;
  }, [tab, reloadJEmergency, reloadJ4NotifyTemplates]);

  useEffect(() => {
    void reloadJEmergencyPage().catch(() => undefined);
  }, [reloadJEmergencyPage]);

  const actions = useMemo(
    () => ({
      ...jEmergencyActions,
      reloadJEmergency: reloadJEmergencyPage,
      loadJ3TamperPage: async (window: "24h" | "7d" | "30d", page: number, pageSize: number) => {
        const tamper = await jEmergencyActions.loadJ3TamperPage(window, page, pageSize);
        persistJ3LocationState(window, tamper.accountPage.page, tamper.accountPage.pageSize);
        setEmergency((prev) => ({ ...prev, tamper }));
        return tamper;
      },
    }),
    [reloadJEmergencyPage],
  );

  const ctx: JCtx = {
    pget: () => undefined,
    params: {},
    setParam: () => undefined,
    toast: setToast,
    openActionConfirm: setActionConfirm,
    emergency: tab === "J4" ? { ...emergency, ...notify } : emergency,
    actions,
    contentLoading,
    contentError,
    retryJ4Playbooks: () => void reloadJEmergency().catch(() => undefined),
    reloadJ4NotifyTemplates,
    notifyTemplatesLoading,
  };

  const confirmModal = mc && (
    <OperationConfirmModal key={mc.formKey} briefKind={mc.briefKind}
      action={mc.action}
      title={mc.title}
      detail={mc.detail}
      completionCopy={mc.completionCopy}
      reasonMax={mc.reasonMax}
      amplifies={mc.amplifies}
      coverage={mc.coverage}
      coverageCheck={mc.coverageCheck}
      edit={mc.edit}
      businessForm={mc.businessForm}
      content={mc.content}
      effect={mc.effect}
      confirmLabel={mc.confirmLabel}
      confirmTone={mc.confirmTone}
      statedBrief={mc.statedBrief}
      facts={mc.facts}
      reasonPlaceholder={mc.reasonPlaceholder}
      reasonPolicyOptional={mc.reasonPolicyOptional}
      getPendingReason={mc.getPendingReason}
      getPendingRecovery={mc.getPendingRecovery}
      getPendingBusinessValue={mc.getPendingBusinessValue}
      blockedReason={mc.blockedReason}
      onClose={() => setActionConfirm(null)}
      onConfirm={async (reason, newValue, businessValue) => {
        try {
          if (await mc.run(reason, newValue, businessValue) !== false) setActionConfirm(null);
        } catch (error) {
          // 操作失败时保留确认弹窗，便于修正条件或重试。
          throw error;
        }
      }}
    />
  );

  // J1 自己写页头和读取失败：待确认条在读取失败时也要留着（OP-93）。
  if (tab === "J1") return <RdPage className="jdom"><J1KillSwitch ctx={ctx} />{confirmModal}{toastNode}</RdPage>;
  // J2 也自己写页头和读取失败：结果未知的提醒在读取失败时也要留着。
  if (tab === "J2") return <RdPage className="jdom"><J2GeoBlock ctx={ctx} />{confirmModal}{toastNode}</RdPage>;
  // J3 改版页自己写页头、读取失败和空态（和 J1 一样）。
  if (tab === "J3") return <RdPage className="jdom"><J3Tamper ctx={ctx} />{confirmModal}{toastNode}</RdPage>;
  // J4 也自己写页头和读取失败：结果未知的提醒在读取失败时也要留着。
  if (tab === "J4") return <RdPage className="jdom"><J4Sop ctx={ctx} />{confirmModal}{toastNode}</RdPage>;
}

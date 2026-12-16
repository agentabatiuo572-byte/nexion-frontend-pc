"use client";

/**
 * M5 客服接待 & M1 客服工作台 IM 工具和链接开发样张页（/dev-preview/m5-im）。
 * 仅在开发环境出现（page.tsx 在生产 notFound，shell-switch.tsx 仅放行开发环境）。
 * 网址参数：
 * - state：M5 21 态 + roster-empty / roster-readonly + 工作台 12 态（wb- 前缀），共 35 态
 * - theme：light | dark
 */
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  CircleOff,
  Headset,
  ListChecks,
  PauseCircle,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
} from "lucide-react";
import {
  Button,
  Conclusion,
  Explain,
  Fold,
  ListBand,
  Notice,
  PageHeader,
  PageTabs,
  Pager,
  Panel,
  RdPage,
  Select,
  StatusTag,
  Table,
  TableLoading,
  TableMessage,
  Td,
  Th,
  Tr,
  type ListBandItem,
  type SelectOption,
} from "@/app/components/rd";
import { SupportAvatar } from "@/app/components/domain-views/m-tabs/support-avatar";
import { M5PendingWrites, type M5PendingRow } from "@/app/components/domain-views/m-tabs/m5-views";
import { AgentProfileModal, type AgentProfileImInit } from "@/app/components/domain-views/m-tabs/m5-scripts";
import { RosterImCell, SelfImBar, type SelfImState } from "@/app/components/domain-views/m-tabs/m-im-views";
import type { MSupportAgent } from "@/lib/admin/m-client";
import type { MCommandRecord } from "@/lib/admin/m-pending-commands";
import "@/app/components/domain-views/m-domain.css";
import "@/app/components/domain-views/m-tabs/m1-personal-workbench.css";
import "./preview.css";
import {
  LONG_OTHER_IM_URL,
  PREVIEW_PENDING_TIME_1,
  PREVIEW_PENDING_TIME_2,
  PREVIEW_SUPER_ADMIN_ID,
  PREVIEW_SUPERVISOR_ADMIN_ID,
  ROSTER_AGENTS,
  ROSTER_ASSIGNMENTS,
  SELF_AGENT_EMPTY,
  SELF_AGENT_FILLED,
  WB_LONG_IM_URL,
  WB_TODO_CARDS,
  makePendingRecord,
  makePreviewCtx,
} from "./fixtures";

export const M5_ROSTER_STATES = [
  "roster",
  "roster-launch",
  "roster-loading",
  "roster-error",
  "roster-pending",
  "roster-supervisor",
  "roster-empty",
  "roster-readonly",
] as const;

export const M5_MODAL_STATES = [
  "modal-tg",
  "modal-empty",
  "modal-other",
  "modal-wa",
  "modal-invalid",
  "modal-wa-invalid",
  "modal-toolong",
  "modal-partial",
  "modal-clear",
  "modal-self",
  "modal-self-empty",
  "modal-sup-qual",
  "modal-revoked",
  "modal-conflict",
  "modal-unknown",
  "modal-unknown-clear",
] as const;

export const WB_STATES = [
  "wb-main",
  "wb-empty",
  "wb-whatsapp",
  "wb-other",
  "wb-long",
  "wb-long-hover",
  "wb-sup",
  "wb-sup-empty",
  "wb-loading",
  "wb-error",
  "wb-copied",
  "wb-copyfail",
] as const;

export const ALL_STATES = [...M5_ROSTER_STATES, ...M5_MODAL_STATES, ...WB_STATES] as const;
export type M5ImPreviewState = (typeof ALL_STATES)[number];

const STATE_LABELS: Record<M5ImPreviewState, string> = {
  roster: "M5 名册 · 高峰主态（超级管理员）",
  "roster-launch": "M5 名册 · 刚上线全员未填",
  "roster-loading": "M5 名册 · 加载骨架",
  "roster-error": "M5 名册 · 加载失败",
  "roster-pending": "M5 名册 · 结果未知待核",
  "roster-supervisor": "M5 名册 · 客服主管视角",
  "roster-empty": "M5 名册 · 空表",
  "roster-readonly": "M5 名册 · 无操作列",
  "modal-tg": "M5 弹窗 · 编辑 Telegram",
  "modal-empty": "M5 弹窗 · 未填客服",
  "modal-other": "M5 弹窗 · 选「其他」并填 Zalo",
  "modal-wa": "M5 弹窗 · 编辑 WhatsApp",
  "modal-invalid": "M5 弹窗 · Telegram 格式错",
  "modal-wa-invalid": "M5 弹窗 · WhatsApp 格式错",
  "modal-toolong": "M5 弹窗 · 链接超 500 字符",
  "modal-partial": "M5 弹窗 · 选了工具未填链接",
  "modal-clear": "M5 弹窗 · 清除（可撤销清除）",
  "modal-self": "M5 弹窗 · 看自己（已填，只读）",
  "modal-self-empty": "M5 弹窗 · 看自己（未填，只读）",
  "modal-sup-qual": "M5 弹窗 · 看别人不可改（只读）",
  "modal-revoked": "M5 弹窗 · 填完后失去 IM 编辑资格",
  "modal-conflict": "M5 弹窗 · 版本冲突",
  "modal-unknown": "M5 弹窗 · 结果未知（修改 IM）",
  "modal-unknown-clear": "M5 弹窗 · 结果未知（清除 IM）",
  "wb-main": "M1 工作台 · 普通客服（Telegram）",
  "wb-empty": "M1 工作台 · 普通客服（未填）",
  "wb-whatsapp": "M1 工作台 · 普通客服（WhatsApp）",
  "wb-other": "M1 工作台 · 普通客服（其他）",
  "wb-long": "M1 工作台 · 超长链接两行截断",
  "wb-long-hover": "M1 工作台 · 超长链接全文气泡",
  "wb-sup": "M1 工作台 · 兼任客服主管（Telegram）",
  "wb-sup-empty": "M1 工作台 · 兼任客服主管（未填）",
  "wb-loading": "M1 工作台 · 加载中",
  "wb-error": "M1 工作台 · 加载失败",
  "wb-copied": "M1 工作台 · 复制成功",
  "wb-copyfail": "M1 工作台 · 复制失败",
};

const STATE_OPTIONS: SelectOption[] = ALL_STATES.map((value) => ({
  value,
  label: `${value} · ${STATE_LABELS[value]}`,
}));

const CAP_EXPLAIN =
  "只管自动分配：「不限」不看他名下有多少客户；填 1–40，名下有效绑定客户到这个数就不再自动分给他；填 0，自动分配不选他。不是同时会话数，邀请继承和主管指定不受它限制。";

const SEAT_LABEL: Record<string, string> = {
  MANAGER: "客服主管（管理资格）",
  DEDICATED: "专属客服",
  GENERAL: "专属客服",
};

function isValidState(value: string | null): value is M5ImPreviewState {
  return value !== null && (ALL_STATES as readonly string[]).includes(value);
}

type ModalScenarioConfig = {
  agent: MSupportAgent;
  rosterAgents: MSupportAgent[];
  currentAdminId: number;
  pending?: MCommandRecord;
  imInit?: AgentProfileImInit;
  submitError?: string;
};

function buildModalScenario(state: (typeof M5_MODAL_STATES)[number]): ModalScenarioConfig {
  const thuHa = ROSTER_AGENTS[0];
  const baoNgoc = ROSTER_AGENTS[2];
  const quocHuy = ROSTER_AGENTS[3];
  const maiAnh = ROSTER_AGENTS[5];
  const giaBao = ROSTER_AGENTS[6];
  const lanChi = ROSTER_AGENTS[7];

  switch (state) {
    case "modal-tg":
      return {
        agent: thuHa,
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
        imInit: {
          draftTool: "TELEGRAM",
          draftLink: "https://t.me/thuha_uvel_vn",
          initialReason: "Thu Hà 换了 Telegram 用户名，按新的改",
        },
      };
    case "modal-empty":
      return {
        agent: maiAnh,
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
      };
    case "modal-other":
      return {
        agent: quocHuy,
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
        imInit: {
          draftTool: "OTHER",
          draftLink: "https://zalo.me/g/qbvxle417?src=uvel_pc&utm_campaign=vip_followup_2026",
          initialReason: "Quốc Huy 的客户都用 Zalo，先按其他填",
        },
      };
    case "modal-wa":
      return {
        agent: baoNgoc,
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
        imInit: {
          draftTool: "WHATSAPP",
          draftLink: "https://wa.me/84938112233",
          initialReason: "Bảo Ngọc 换了工作号，按新号码改",
        },
      };
    case "modal-invalid":
      return {
        agent: thuHa,
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
        imInit: {
          draftTool: "TELEGRAM",
          draftLink: "https://telegram.me/thuha_uvel_vn",
          touched: true,
          initialReason: "Thu Hà 换了 Telegram 用户名，按新的改",
        },
      };
    case "modal-wa-invalid":
      return {
        agent: baoNgoc,
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
        imInit: {
          draftTool: "WHATSAPP",
          draftLink: "https://api.whatsapp.com/send?phone=84938112233",
          touched: true,
          initialReason: "Bảo Ngọc 换了工作号，按新号码改",
        },
      };
    case "modal-toolong":
      return {
        agent: quocHuy,
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
        imInit: {
          draftTool: "OTHER",
          draftLink: LONG_OTHER_IM_URL,
          touched: true,
          initialReason: "Quốc Huy 的客户都用 Zalo，先按其他填",
        },
      };
    case "modal-partial":
      return {
        agent: lanChi,
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
        imInit: {
          draftTool: "WHATSAPP",
          draftLink: "",
          touched: true,
          initialReason: "Lan Chi 开始用 WhatsApp 联系客户",
        },
      };
    case "modal-clear":
      return {
        agent: thuHa,
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
        imInit: {
          clearPending: true,
          initialReason: "Thu Hà 下周离职，先停掉 Thu Hà 的 Telegram",
        },
      };
    case "modal-self":
      return {
        agent: SELF_AGENT_FILLED,
        rosterAgents: [SELF_AGENT_FILLED, ...ROSTER_AGENTS],
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
      };
    case "modal-self-empty":
      return {
        agent: SELF_AGENT_EMPTY,
        rosterAgents: [SELF_AGENT_EMPTY, ...ROSTER_AGENTS],
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
      };
    case "modal-sup-qual":
      return {
        agent: { ...thuHa, imEditable: false },
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPERVISOR_ADMIN_ID,
      };
    case "modal-revoked":
      return {
        agent: { ...thuHa, imEditable: false },
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPERVISOR_ADMIN_ID,
        imInit: { draftTool: "WHATSAPP", draftLink: "https://wa.me/84905556677", initialReason: "客服更换了联系方式" },
      };
    case "modal-conflict": {
      const latestThuHa: MSupportAgent = {
        ...thuHa,
        imTool: "WHATSAPP",
        imLink: "https://wa.me/84905556677",
        version: thuHa.version + 1,
      };
      return {
        agent: latestThuHa,
        rosterAgents: [latestThuHa, ...ROSTER_AGENTS.slice(1)],
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
        imInit: {
          draftTool: "TELEGRAM",
          draftLink: "https://t.me/thuha_uvel_vn",
          conflict: true,
          initialReason: "",
        },
      };
    }
    case "modal-unknown":
      return {
        agent: thuHa,
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
        pending: makePendingRecord(
          thuHa,
          {
            adminId: thuHa.adminId,
            expectedVersion: thuHa.version,
            tags: thuHa.tags,
            maxConcurrent: thuHa.maxConcurrent,
            enabled: thuHa.enabled,
            transferable: thuHa.transferable,
            busy: thuHa.busy,
            imTool: "TELEGRAM",
            imLink: "https://t.me/thuha_uvel_vn",
          },
          "Thu Hà 换了 Telegram 用户名，按新的改",
        ),
      };
    case "modal-unknown-clear":
      return {
        agent: giaBao,
        rosterAgents: ROSTER_AGENTS,
        currentAdminId: PREVIEW_SUPER_ADMIN_ID,
        pending: makePendingRecord(
          giaBao,
          {
            adminId: giaBao.adminId,
            expectedVersion: giaBao.version,
            tags: giaBao.tags,
            maxConcurrentUnlimited: true,
            enabled: giaBao.enabled,
            transferable: giaBao.transferable,
            busy: giaBao.busy,
            imTool: null,
            imLink: null,
          },
          "Gia Bảo 不再对外接待，先停掉 Telegram",
        ),
      };
  }
}

function buildWorkbenchScenario(state: (typeof WB_STATES)[number]): {
  name: string;
  role: "agent" | "supervisor";
  im: SelfImState;
  previewFullTipOpen?: boolean;
  initialToast?: { tone: "ok" | "error"; text: string };
} {
  switch (state) {
    case "wb-main":
      return {
        name: "Linh Nguyen",
        role: "agent",
        im: { status: "ready", tool: "TELEGRAM", link: "https://t.me/linh_uvel_support" },
      };
    case "wb-empty":
      return {
        name: "Linh Nguyen",
        role: "agent",
        im: { status: "empty" },
      };
    case "wb-whatsapp":
      return {
        name: "Linh Nguyen",
        role: "agent",
        im: { status: "ready", tool: "WHATSAPP", link: "https://wa.me/84912345678" },
      };
    case "wb-other":
      return {
        name: "Linh Nguyen",
        role: "agent",
        im: { status: "ready", tool: "OTHER", link: "https://zalo.me/0912345678" },
      };
    case "wb-long":
      return {
        name: "Linh Nguyen",
        role: "agent",
        im: { status: "ready", tool: "OTHER", link: WB_LONG_IM_URL },
      };
    case "wb-long-hover":
      return {
        name: "Linh Nguyen",
        role: "agent",
        im: { status: "ready", tool: "OTHER", link: WB_LONG_IM_URL },
        previewFullTipOpen: true,
      };
    case "wb-sup":
      return {
        name: "Hoang Duc Minh",
        role: "supervisor",
        im: { status: "ready", tool: "TELEGRAM", link: "https://t.me/+84903456789" },
      };
    case "wb-sup-empty":
      return {
        name: "Hoang Duc Minh",
        role: "supervisor",
        im: { status: "empty" },
      };
    case "wb-loading":
      return {
        name: "Linh Nguyen",
        role: "agent",
        im: { status: "loading" },
      };
    case "wb-error":
      return {
        name: "Linh Nguyen",
        role: "agent",
        im: { status: "error", message: "服务暂时不可用，请稍后重试。" },
      };
    case "wb-copied":
      return {
        name: "Linh Nguyen",
        role: "agent",
        im: { status: "ready", tool: "TELEGRAM", link: "https://t.me/linh_uvel_support" },
        initialToast: { tone: "ok", text: "已复制 IM 链接" },
      };
    case "wb-copyfail":
      return {
        name: "Linh Nguyen",
        role: "agent",
        im: { status: "ready", tool: "TELEGRAM", link: "https://t.me/linh_uvel_support" },
        initialToast: { tone: "error", text: "复制失败，请手动选中链接复制" },
      };
  }
}

function M5PreviewScene({
  state,
  onToast,
}: {
  state: (typeof M5_ROSTER_STATES)[number] | (typeof M5_MODAL_STATES)[number];
  onToast: (msg: string, tone?: "ok" | "warn" | "error") => void;
}) {
  const isModal = (M5_MODAL_STATES as readonly string[]).includes(state);
  const modalConfig = isModal ? buildModalScenario(state as (typeof M5_MODAL_STATES)[number]) : null;
  const [mounted, setMounted] = useState(false);
  const [modalOpen, setModalOpen] = useState(isModal);

  useEffect(() => {
    // 样张里的正式弹窗仍用同一套理由校验；挂载前只替换它的只读政策，离开样张即还原。
    const originalFetch = window.fetch;
    window.fetch = (input, init) => {
      if (input === "/api/admin/platform/audit/reason-policy" && (!init?.method || init.method === "GET")) {
        return Promise.resolve(Response.json({ code: 0, data: { minChars: 8, maxChars: 200, sourceKey: "admin.a2.reason_min_chars" } }));
      }
      return originalFetch(input, init);
    };
    setMounted(true);
    return () => { window.fetch = originalFetch; };
  }, []);

  useEffect(() => {
    setModalOpen(isModal);
  }, [isModal, state]);

  const ctx = useMemo(
    () =>
      makePreviewCtx((msg, tone) =>
        onToast(msg, tone === "error" ? "error" : tone === "warn" ? "warn" : "ok"),
      ),
    [onToast],
  );

  const isSupervisor = state === "roster-supervisor" || state === "modal-sup-qual" || state === "modal-revoked";
  const isReadonly = state === "roster-readonly";
  const isLoading = state === "roster-loading";
  const isError = state === "roster-error";
  const isEmpty = state === "roster-empty";
  const modalPending = modalConfig?.pending;
  const isPending = state === "roster-pending" || Boolean(modalPending);

  const agents: MSupportAgent[] = useMemo(() => {
    if (modalConfig) return modalConfig.rosterAgents;
    if (state === "roster-launch") {
      return ROSTER_AGENTS.map((row) => ({ ...row, imTool: null, imLink: null }));
    }
    if (isEmpty) return [];
    return ROSTER_AGENTS;
  }, [isEmpty, modalConfig, state]);

  const showOpCol = !isReadonly;
  const columns = showOpCol ? 7 : 6;
  const pendingIds = new Set(modalPending && modalConfig ? [modalConfig.agent.adminId] : isPending ? [10231, 10263] : []);
  const retryPending = () => modalPending ? setModalOpen(true) : onToast("已触发按原操作重试（样张）", "ok");

  const pendingRows: M5PendingRow[] = isPending
    ? [
        {
          adminId: 10231,
          key: "pv-pend-1",
          name: "客服接待设置",
          change: "Nguyễn Thu Hà · IM 工具和链接 Telegram https://t.me/thuha_uvel → Telegram https://t.me/thuha_uvel_vn",
          submittedAt: PREVIEW_PENDING_TIME_1,
        },
        {
          adminId: 10263,
          key: "pv-pend-2",
          name: "客服接待设置",
          change: "Bùi Gia Bảo · 清除 IM 工具和链接（提交前 Telegram https://t.me/giabao_support）",
          submittedAt: PREVIEW_PENDING_TIME_2,
        },
      ].filter(row => pendingIds.has(row.adminId)).map(row => ({
        key: modalPending?.commandKey ?? row.key,
        name: row.name,
        change: row.change,
        submittedAt: modalPending?.createdAt ?? row.submittedAt,
        expired: false,
        actions: (
          <>
            <Button size="sm" onClick={() => onToast("已触发读取当前内容（样张）", "ok")}>
              读取当前内容
            </Button>
            <Button size="sm" variant="primary" onClick={retryPending}>
              按原操作重试
            </Button>
          </>
        ),
      }))
    : [];

  const summaryItems: ListBandItem[] = [
    {
      key: "rules",
      label: "新客户怎么分",
      dot: "all",
      value: "自动分配",
      sub: "等 5 分钟没人接就提醒",
      onSelect: () => {},
    },
    {
      key: "roster",
      label: "开放接待",
      dot: "neutral",
      value: isEmpty ? 0 : agents.filter((a) => a.enabled).length,
      unit: "位",
      sub: isEmpty ? "暂停接新单 0 · 共 0 位" : `暂停接新单 ${agents.filter((a) => a.busy).length} · 共 ${agents.length} 位`,
      onSelect: () => {},
    },
    {
      key: "welcome",
      label: "欢迎语最近修改",
      dot: "neutral",
      value: "2026/12/02",
      sub: "只影响之后注册的用户",
      onSelect: () => {},
    },
    {
      key: "content",
      label: "客服能选的话术和模板",
      dot: "neutral",
      value: 46,
      unit: "条",
      sub: "草稿 3 · 已归档 12",
      onSelect: () => {},
    },
  ];

  const rowRestriction = (agent: MSupportAgent): string | undefined => {
    if (!isSupervisor) return undefined;
    if (agent.adminId === PREVIEW_SUPERVISOR_ADMIN_ID) {
      return "客服主管不能修改自己的接待设置，请由超级管理员处理。";
    }
    if (agent.seatType === "MANAGER") {
      return "客服主管不能修改其他主管的接待设置，请由超级管理员处理。";
    }
    return undefined;
  };

  return (
    <RdPage className="m5-page">
      <div className="m5im-pv-stack">
        <PageHeader
          pageId="M5"
          align="summary"
          title="服务规则与话术"
          summary="设置服务规则、未分配客户的处理方式和客服常用话术。"
          meta={
            <span className="rd-toolbar">
              <span role="status">
                13:05 加载（北京时间）
                <Explain label="数据时间说明" content="打开和点「刷新」时加载，不自动刷新。" />
              </span>
              <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} onClick={() => onToast("已刷新（样张）", "ok")}>
                刷新
              </Button>
            </span>
          }
          readOnly={isReadonly ? "你只能查看；修改需要「管理客服接待设置」权限" : undefined}
        />

        {isPending ? (
          <Conclusion state="warn" hint="先在下面逐条核对；有结论前同一项不能再改。">
            有 {pendingRows.length} 次保存结果未知
          </Conclusion>
        ) : (
          <Conclusion state="ok">新客户第一次发消息时按负载自动分配</Conclusion>
        )}

        <ListBand label="服务规则与话术现状" mode="summary" items={summaryItems} />

        <PageTabs
          label="服务规则与话术内容"
          value="roster"
          onChange={() => {}}
          items={[
            { value: "rules", label: "分配规则" },
            { value: "roster", label: "客服接待" },
            { value: "welcome", label: "欢迎语" },
            { value: "content", label: "话术与模板" },
            { value: "channels", label: "会话类别与推送" },
          ]}
        />

        <div className="rd-tab-pane m5-pane">
          <M5PendingWrites rows={pendingRows} />
          <Notice tone="neutral">
            暂停接新单的客服，自动分配、人工转接和主管随机分配都选不到；邀请来的新用户仍可能分给他。同时接待上限只管自动分配，「不限」就不看名下客户数。
          </Notice>
          <Panel
            flush
            title="客服接待名册"
            sub={!isLoading && !isError ? `${agents.length} 位` : undefined}
            explain="列出你能管的客服，每页 20 位。分组、在不在线到客服工作台的「客服与分组」看；接待资格和主管资格在账号管理里改，这里不改。"
          >
            <Table label="客服接待名册" className="m5-roster">
              <thead>
                <tr>
                  <Th sticky="start" className="m5-col-agent">客服</Th>
                  <Th className="m5-col-state">接待状态</Th>
                  <Th className="m5-col-served">
                    <Explain label="服务客户怎么算" content="现在绑定在这位客服名下的客户，最多列出 4 位，其余写「+n」。">
                      服务客户
                    </Explain>
                  </Th>
                  <Th className="m5-col-cap" align="right">
                    <Explain label="同时接待上限是什么" content={CAP_EXPLAIN}>
                      同时接待上限
                    </Explain>
                  </Th>
                  <Th className="m5-col-tags">标签</Th>
                  <Th className="m5-col-im">IM 链接</Th>
                  {showOpCol && <Th sticky="end" className="m5-col-op">操作</Th>}
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <TableLoading columns={columns} rows={8} />
                ) : isError ? (
                  <TableMessage columns={columns} role="alert" title="客服名册加载失败">
                    客服名册读不到：服务暂时不可用，请稍后重试。{" "}
                    <Button size="sm" onClick={() => onToast("已触发重新加载（样张）", "ok")}>
                      重试
                    </Button>
                  </TableMessage>
                ) : agents.length === 0 ? (
                  <TableMessage columns={columns} role="status">
                    还没有客服。先在平台管理员里给账号分配客服角色。
                  </TableMessage>
                ) : (
                  agents.map((agent) => {
                    const assignments = ROSTER_ASSIGNMENTS.filter((row) => row.agentAdminId === agent.adminId);
                    const seat = SEAT_LABEL[agent.position] ?? "专属客服";
                    const seatNote = seat !== "专属客服" ? seat : "";
                    const restriction = rowRestriction(agent);
                    const rowBlocked = pendingIds.has(agent.adminId);
                    return (
                      <Tr key={agent.id}>
                        <Td sticky="start">
                          <div className="m5-agent">
                            <SupportAvatar name={agent.name} size={32} />
                            <div className="m5-agent-text" title={`${agent.name} · ${seat} · 账号 #${agent.adminId}`}>
                              <span className="m5-agent-name">{agent.name}</span>
                              {seatNote && <span className="rd-note">{seatNote}</span>}
                            </div>
                          </div>
                        </Td>
                        <Td>
                          <span className="m5-tags">
                            {agent.enabled ? (
                              <StatusTag tone="ok" icon={CheckCircle2}>开放接待</StatusTag>
                            ) : (
                              <StatusTag tone="done" icon={CircleOff}>不接待</StatusTag>
                            )}
                            {agent.busy && <StatusTag tone="warn" icon={PauseCircle}>暂停接新单</StatusTag>}
                          </span>
                          {!agent.transferable && <span className="rd-note">不接受转交</span>}
                        </Td>
                        <Td>
                          <span className="m5-served">
                            <span className="m5-served-count" data-empty={agent.assignedUserCount === 0 ? "" : undefined}>
                              {agent.assignedUserCount} 位
                            </span>
                            {assignments.slice(0, 4).map((row) => (
                              <span key={row.id} className="m5-chip" title={`${row.nickname} ${row.userNo}`}>
                                {row.nickname} <span data-mono="">{row.userNo}</span>
                              </span>
                            ))}
                            {assignments.length > 4 && <span className="m5-more">+{assignments.length - 4}</span>}
                          </span>
                        </Td>
                        <Td align="right">
                          <span className="m5-cap" data-empty={agent.maxConcurrent === 0 ? "" : undefined}>
                            {agent.maxConcurrent === null ? "不限" : `${agent.maxConcurrent} 位`}
                          </span>
                        </Td>
                        <Td>
                          {agent.tags.length > 0 ? (
                            <span className="m5-tags">
                              {agent.tags.map((tag) => (
                                <span key={tag} className="m5-chip">{tag}</span>
                              ))}
                            </span>
                          ) : (
                            <span className="rd-note">—</span>
                          )}
                        </Td>
                        <Td>
                          <RosterImCell tool={agent.imTool} link={agent.imLink} />
                        </Td>
                        {showOpCol && (
                          <Td sticky="end">
                            <Button
                              size="sm"
                              icon={<SlidersHorizontal size={14} aria-hidden />}
                              disabled={rowBlocked || Boolean(restriction)}
                              disabledReason={restriction ?? (rowBlocked ? "这位客服有保存结果未知，核对后再改。" : undefined)}
                              onClick={() => onToast(`打开 ${agent.name} 的客服接待设置（样张）`, "ok")}
                            >
                              接待设置
                            </Button>
                          </Td>
                        )}
                      </Tr>
                    );
                  })
                )}
              </tbody>
            </Table>
            {!isLoading && !isError && agents.length > 0 && (
              <Pager
                label="客服接待名册"
                total={agents.length}
                page={1}
                pageSize={20}
                sizes={[5, 20, 50, 100]}
                onPage={() => {}}
                onPageSize={() => {}}
              />
            )}
          </Panel>
        </div>

        {mounted && modalConfig && modalOpen && (
          <AgentProfileModal
            key={state}
            agent={modalConfig.agent}
            agents={modalConfig.rosterAgents}
            ctx={ctx}
            currentAdminId={modalConfig.currentAdminId}
            pending={modalConfig.pending}
            canRetryPending={Boolean(modalConfig.pending)}
            imInit={modalConfig.imInit}
            submitError={modalConfig.submitError}
            onReview={() => {}}
            onClose={() => setModalOpen(false)}
          />
        )}
      </div>
    </RdPage>
  );
}

function WorkbenchPreviewScene({
  state,
  onToast,
}: {
  state: (typeof WB_STATES)[number];
  onToast: (msg: string, tone?: "ok" | "warn" | "error") => void;
}) {
  const scenario = buildWorkbenchScenario(state);
  const [imState, setImState] = useState<SelfImState>(scenario.im);

  useEffect(() => {
    setImState(scenario.im);
  }, [state]);

  const handleCopy = (link: string) => {
    if (state === "wb-copyfail") {
      onToast("复制失败，请手动选中链接复制", "error");
      return;
    }
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(link).then(
        () => onToast("已复制 IM 链接", "ok"),
        () => onToast("复制失败，请手动选中链接复制", "error"),
      );
    } else {
      onToast("复制失败，请手动选中链接复制", "error");
    }
  };

  const handleRetry = () => {
    setImState({ status: "error", message: "服务暂时不可用，请稍后重试。", retrying: true });
    window.setTimeout(() => {
      setImState({ status: "ready", tool: "TELEGRAM", link: "https://t.me/linh_uvel_support" });
    }, 350);
  };

  return (
    <RdPage>
      <div className="m5im-pv-stack">
        <PageHeader
          pageId="M1"
          align="summary"
          title="客服工作台"
          summary="先处理客户待办，再核对分配和维护进展。"
          meta={
            <span className="rd-toolbar">
              <Button variant="ghost" size="sm" icon={<RefreshCw size={14} aria-hidden />} onClick={() => onToast("已刷新（样张）", "ok")}>
                刷新
              </Button>
              <Button size="sm" onClick={() => {}}>业绩榜</Button>
            </span>
          }
        />

        <section className="m1-personal">
          {scenario.role === "supervisor" && <PageTabs
            label="客服工作台"
            value="mine"
            onChange={() => {}}
            items={[
              { value: "data", label: "数据" },
              { value: "todo", label: "待跟进" },
              { value: "pool", label: "待分配" },
              { value: "customers", label: "客户" },
              { value: "team", label: "客服与分组" },
              { value: "mine", label: "我的客户" },
            ]}
          />}
          <section className="m1-identity" aria-label="本人">
            <div className="m1-identity-line">
              <SupportAvatar name={scenario.name} size={36} />
              <strong>{scenario.name}</strong>
              <StatusTag tone="neutral" icon={Headset}>专属客服</StatusTag>
              <Button size="sm" className="avatar-control-button" onClick={() => onToast("打开更换本人头像（样张）", "ok")}>
                更换本人头像
              </Button>
            </div>
            <SelfImBar
              state={imState}
              role={scenario.role}
              onCopy={handleCopy}
              onRetry={handleRetry}
              previewFullTipOpen={scenario.previewFullTipOpen}
            />
            <Fold
              title="我的邀请码"
              summary="生成、重置与分享"
              explain="注册时使用客服码建立专属客服绑定。重置会作废旧码，已有绑定保留。"
            >
              <p className="rd-note">展开后加载本人邀请码（样张未发请求）。</p>
            </Fold>
          </section>

          {scenario.role === "agent" && <>
          <Conclusion
            state="neutral"
            icon={ListChecks}
            hint="先打开待回复客户，继续处理会话。"
            explain="待办客户数按人算，一位客户有几类待办也只算一次；三类待办会重叠，不能相加。"
          >
            有 6 位待办客户
          </Conclusion>

          <ListBand
            label="今日服务待办"
            mode="summary"
            items={[
              { key: "todo", label: "待办客户", dot: "neutral", value: 6, unit: "位", onSelect: () => {} },
              { key: "reply", label: "待专属客服回复", dot: "warn", value: 2, unit: "位", onSelect: () => {} },
              { key: "first", label: "首次待联系", dot: "neutral", value: 1, unit: "位", onSelect: () => {} },
              { key: "due", label: "待维护", dot: "neutral", value: 3, unit: "位", onSelect: () => {} },
            ]}
          />

          <PageTabs
            label="客服工作台"
            value="dashboard"
            onChange={() => {}}
            items={[
              { value: "dashboard", label: "工作台" },
              { value: "customers", label: "我的客户" },
              { value: "stats", label: "我的数据" },
            ]}
          />

          <Panel
            title="待办客户"
            sub="展示 6 / 6 位 · 北京时间"
            explain="按系统给的待办顺序排，待回复的客户在前。"
            actions={<Button size="sm" onClick={() => {}}>查看全部</Button>}
          >
            <ul className="m1-todo-cards">
              {WB_TODO_CARDS.map((card) => (
                <li key={card.id}>
                  <div className="m1-todo-identity">
                    <SupportAvatar name={card.name} size={32} />
                    <div>
                      <Button variant="ghost" size="sm" onClick={() => {}}>{card.name}</Button>
                      <span className="rd-note"><span className="m-user-code">{card.id}</span></span>
                    </div>
                    <Button size="sm" variant={card.primary ? "primary" : "secondary"} onClick={() => {}}>
                      {card.action}
                    </Button>
                  </div>
                  <div className="m1-todo-status">
                    {card.tags.map((tag) => (
                      <StatusTag key={tag.text} tone={tag.tone}>{tag.text}</StatusTag>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </Panel>

          <Fold title="最近会话" summary="5 条 · 北京时间" actions={<a className="rd-link" href="#recent" onClick={(e) => e.preventDefault()}>查看会话</a>}>
            <p className="rd-note">最近会话样张折叠区。</p>
          </Fold>
          <Fold title="本人客户与期间业绩" summary="截至 12-15 19:40（北京时间）">
            <p className="rd-note">本人客户与期间业绩样张折叠区。</p>
          </Fold>
          <Fold title="维护进展" summary="执行次数 12 · 成功周期 4" explain="执行后仍须出现新的真实账户活动才计成功。">
            <p className="rd-note">维护进展样张折叠区。</p>
          </Fold>
          </>}
        </section>
      </div>
    </RdPage>
  );
}

export function M5ImPreview() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const rawState = searchParams.get("state");
  const state: M5ImPreviewState = isValidState(rawState) ? rawState : "roster";
  const theme: "light" | "dark" = searchParams.get("theme") === "dark" ? "dark" : "light";
  const [toast, setToast] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (state === "wb-copied") {
      setToast({ tone: "ok", text: "已复制 IM 链接" });
    } else if (state === "wb-copyfail") {
      setToast({ tone: "error", text: "复制失败，请手动选中链接复制" });
    } else {
      setToast(null);
    }
  }, [state]);

  const showToast = (text: string, tone: "ok" | "warn" | "error" = "ok") => {
    setToast({ tone, text });
  };

  const navigateParams = (nextState: M5ImPreviewState, nextTheme: "light" | "dark") => {
    router.replace(`/dev-preview/m5-im?state=${encodeURIComponent(nextState)}&theme=${nextTheme}`, { scroll: false });
  };

  const isWorkbench = (WB_STATES as readonly string[]).includes(state);

  return (
    <div className="m5im-pv-root" data-theme={theme}>
      <div className="m5im-pv-bar" data-hd-ignore="">
        <div className="m5im-pv-bar-left">
          <span className="m5im-pv-title">M5 & M1 IM 开发样张</span>
          <Select
            aria-label="样张状态"
            value={state}
            onChange={(next) => navigateParams(next as M5ImPreviewState, theme)}
            options={STATE_OPTIONS}
          />
          <span className="m5im-pv-code">?state={state}&theme={theme}</span>
        </div>
        <div className="m5im-pv-bar-right">
          <Button size="sm" variant={theme === "light" ? "primary" : "secondary"} onClick={() => navigateParams(state, "light")}>
            暖纸浅色
          </Button>
          <Button size="sm" variant={theme === "dark" ? "primary" : "secondary"} onClick={() => navigateParams(state, "dark")}>
            曜石深色
          </Button>
        </div>
      </div>

      {toast && (
        <div className="m5im-pv-toast" data-tone={toast.tone} role="status">
          {toast.tone === "error" ? (
            <ShieldAlert size={16} aria-hidden />
          ) : (
            <CheckCircle2 size={16} aria-hidden />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      <div className="m5im-pv-canvas">
        {isWorkbench ? (
          <WorkbenchPreviewScene state={state as (typeof WB_STATES)[number]} onToast={showToast} />
        ) : (
          <M5PreviewScene
            state={state as (typeof M5_ROSTER_STATES)[number] | (typeof M5_MODAL_STATES)[number]}
            onToast={showToast}
          />
        )}
      </div>
    </div>
  );
}

"use client";

/**
 * 机器人详情 ·「专属客服」页签（画板 11 ①～③）：当前客服和会话，一行两项（PG-50 事实行）。
 * - 会话入口跳 M3 对应会话；还没有会话时写「还没有会话」，不给入口（PRD 6.3）。入口只在 M3 可达、并且登录者就是这位客服或能看全部会话时显示（OP-133、ST-58）。
 * - 「改专属客服」是改一个值：确认框用滑杆图标（VS-101），新客服的下拉默认选现在的客服（OP-19），没换时确认不可点、原因在按钮提示里（OP-18、VS-103）。
 *   客服名单来自 fetchRobotOptions().supportAgents，打开确认框时读。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AdminIdentityInline, adminIdentityFullText, Button, Change, Field, Panel, Select } from "@/app/components/rd";
import { fetchRobotOptions, robotReceiptScope, type RobotDetail } from "@/lib/admin/robots-api";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { toast } from "@/lib/store/ui";
import { useReach } from "@/lib/nav/use-reach";
import { c7CommandError, useC7CommandDialog, type C7Reopen } from "../c7-command";
import { C7Confirm, C7RobotName } from "../c7-confirm";
import { useC7Detail, type C7DetailReloadOptions } from "../c7-detail-context";
import "./support.css";

/** 画板 11 ①～③ 的文字（copy.md 原样）；带「（加）」注释的是 copy 里没有、这次补的，报告里列出。 */
const T = {
  title: "专属客服",
  explain: "机器人会话不进自动分配，不计入客服统计、业绩和红点。",
  change: "改专属客服",
  current: "当前客服",
  conversation: "会话",
  noConversation: "还没有会话",
  toConversation: "去专属会话 →",
  confirmTitle: (nickname: string) => `改「${nickname}」的专属客服`,
  impact: "之后它的专属会话由新客服接待，原会话记录保留。",
  robot: "机器人",
  agent: "专属客服",
  newAgent: "新专属客服",
  confirm: "确认修改",
  loadingAgents: "正在加载客服名单…", // （加）
  agentsFailed: "客服名单加载失败，请重试。", // （加）
  retry: "重试", // （加）
  waitAgents: "客服名单还没加载完", // （加）按钮提示
  agentsMissing: "客服名单没加载出来，先重试", // （加）按钮提示
  sameAgent: "和现在的专属客服一样", // （加）按钮提示，照团队页签「和现在的上级一样」
  rejectedTitle: "没有改专属客服", // （加）被拒时确认框的红色标题
  done: "已改专属客服", // （加）成功提示，impl-c7cmd 用
} as const;

const SESSIONS_PATH = "/service/sessions";

export function C7SupportTab() {
  const { detail, canWrite, writeBlocked, reload, recovery, clearRecovery } = useC7Detail();
  const reach = useReach();
  const session = useAdminAuth((state) => state.session);
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const original = recovery?.original;

  useEffect(() => {
    if (canWrite && original?.kind === "SUPPORT_AGENT") setEditing(true);
  }, [canWrite, original?.commandKey, original?.kind]);

  // 会话入口：M3 可达，并且登录者是这位客服（supportAgent.id 同登录会话的 adminId，PRD 第 7 节）或能看全部会话（超管、supportReadModes 含 ALL）。
  const canSeeAll = session?.role === "superadmin" || session?.role === "super" || session?.supportReadModes?.includes("ALL") === true;
  const showLink = detail.conversationNo !== null && reach(SESSIONS_PATH, "service_m3_read")
    && (canSeeAll || session?.adminId === detail.supportAgent.id);

  const open = () => {
    if (!canWrite || writeBlocked) return;
    clearRecovery();
    setEditing(true);
  };
  const close = () => { setEditing(false); clearRecovery(); };

  return (
    <Panel title={T.title} explain={T.explain}
      actions={canWrite && (
        <>
          {writeBlocked && <span className="c7-support-locked">{writeBlocked}</span>}
          <Button ref={trigger} size="sm" variant="secondary" disabledReason={writeBlocked} onClick={open}>{T.change}</Button>
        </>
      )}>
      <dl className="c7-support-facts" data-factrow="">
        <div>
          <dt>{T.current}</dt>
          <dd><AdminIdentityInline identity={detail.supportAgent.nameIdentity} fallback={detail.supportAgent.name} /></dd>
        </div>
        <div>
          <dt>{T.conversation}</dt>
          <dd>
            {detail.conversationNo === null ? T.noConversation : (
              <span className="c7-support-conversation">
                <span data-mono="">{detail.conversationNo}</span>
                {showLink && (
                  <Link className="rd-btn" data-variant="secondary" data-size="sm" prefetch={false}
                    href={`${SESSIONS_PATH}?conversationNo=${encodeURIComponent(detail.conversationNo)}`}>
                    <span className="rd-btn-face">{T.toConversation}</span>
                  </Link>
                )}
              </span>
            )}
          </dd>
        </div>
      </dl>
      {canWrite && editing && (
        <SupportAgentConfirm key={original?.commandKey} detail={detail} writeBlocked={writeBlocked} reload={reload}
          recovery={original?.kind === "SUPPORT_AGENT" ? recovery : undefined}
          returnFocus={() => trigger.current} onClose={close} />
      )}
    </Panel>
  );
}

type Agent = RobotDetail["supportAgent"];

function SupportAgentConfirm({ detail, writeBlocked, reload, recovery, returnFocus, onClose }: {
  detail: RobotDetail;
  writeBlocked?: string;
  reload: (options?: C7DetailReloadOptions) => Promise<boolean>;
  recovery?: C7Reopen;
  returnFocus?: () => HTMLElement | null;
  onClose: () => void;
}) {
  const command = useC7CommandDialog(onClose);
  const current = detail.supportAgent;
  const [agents, setAgents] = useState<Agent[] | "error" | null>(null);
  // 选项类默认选现在的值（OP-19）。
  const [picked, setPicked] = useState(() =>
    recovery?.original.kind === "SUPPORT_AGENT" ? String(recovery.original.args.body.supportAgentId) : String(current.id),
  );
  const controllerRef = useRef<AbortController | null>(null);
  const initialNote = recovery?.original.kind === "SUPPORT_AGENT" ? recovery.original.args.body.operationNote : undefined;

  const load = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setAgents(null);
    fetchRobotOptions(controller.signal).then((options) => {
      if (!controller.signal.aborted) setAgents(options.supportAgents);
    }, () => {
      if (!controller.signal.aborted) setAgents("error");
    });
  }, []);
  useEffect(() => {
    load();
    return () => { controllerRef.current?.abort(); };
  }, [load]);

  const list = agents && agents !== "error" ? agents : [];
  // 现在的客服已停用、不在名单里时照样列出来，下拉才显示得出现在的值。
  const options = (list.some((agent) => agent.id === current.id) ? list : [current, ...list])
    .map((agent) => ({ value: String(agent.id), label: adminIdentityFullText(agent.nameIdentity, agent.name) }));
  const next = list.find((agent) => String(agent.id) === picked);
  const same = picked === String(current.id);
  const blockedReason = writeBlocked ?? (agents === null ? T.waitAgents : agents === "error" ? T.agentsMissing : same || !next ? T.sameAgent : undefined);

  return (
    <C7Confirm adjust title={T.confirmTitle(detail.nickname)} impact={T.impact}
      facts={[
        { label: T.robot, value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> },
        {
          label: T.agent,
          value: next && !same
            ? <Change
                from={<AdminIdentityInline identity={current.nameIdentity} fallback={current.name} />}
                to={<AdminIdentityInline identity={next.nameIdentity} fallback={next.name} />}
              />
            : <AdminIdentityInline identity={current.nameIdentity} fallback={current.name} />,
        },
      ]}
      confirmLabel={T.confirm} blockedReason={blockedReason} phase={command.phase} error={command.error}
      initialNote={initialNote} returnFocus={returnFocus} onCancel={onClose}
      onConfirm={(note) => {
        if (!next || same) return;
        void command.submit<"SUPPORT_AGENT">({
          kind: "SUPPORT_AGENT",
          scope: robotReceiptScope("SUPPORT_AGENT", detail.userId),
          args: { userId: detail.userId, body: { supportAgentId: next.id, operationNote: note } },
          targets: [{ userId: detail.userId, userNo: detail.userNo, nickname: detail.nickname }],
          origin: { page: "detail", tab: "support" },
          object: T.change,
        }, {
          title: T.rejectedTitle,
          writeBlocked,
          onSuccess: () => {
            onClose();
            toast.success(T.done);
            void reload();
          },
          onRejected: (code, text) => {
            if (code === "ROBOT_SUPPORT_AGENT_INVALID") load();
            return c7CommandError(code, T.rejectedTitle, text);
          },
        });
      }}>
      <Field label={T.newAgent} required
        error={agents === "error" ? <span className="c7-support-retry">{T.agentsFailed}<Button size="sm" onClick={load}>{T.retry}</Button></span> : undefined}>
        <Select aria-label={T.newAgent} required value={picked} onChange={setPicked} disabled={agents === null || agents === "error"}
          placeholder={agents === null ? T.loadingAgents : undefined} options={options} />
      </Field>
    </C7Confirm>
  );
}

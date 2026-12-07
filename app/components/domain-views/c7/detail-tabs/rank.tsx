"use client";

/**
 * 机器人详情 ·「团队等级」页签（画板 06）：一张面板，V0～V8 等级条、当前等级和来源；标题行右侧「恢复自动评估」「设等级」。
 * 设等级：单值改动直接在确认框里选目标等级（OP-12），默认选现在的等级（OP-19），选了别的等级才读奖励预览（POST rank/preview，只读）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Change, Field, LevelStrip, Panel, Select } from "@/app/components/rd";
import { previewRobotRank, robotReceiptScope, type RobotRank, type RobotRankPreview } from "@/lib/admin/robots-api";
import { amountDisplay } from "@/lib/format";
import { handleC7AccessDenied, useC7CommandDialog } from "../c7-command";
import { useC7Detail } from "../c7-detail-context";
import { C7Confirm, C7RobotName } from "../c7-confirm";
import { toast } from "@/lib/store/ui";
import "./rank.css";

/** 画板 06 的文字（copy.md「## 06」原样）；带「（加）」的是 copy 里没有、这次补的，报告里列出。 */
const TEXT = {
  title: "团队等级",
  explain: "设等级随时可设任意一级，设完为手动设定，之后自动评估只升不降；恢复自动评估后，下次评估按实际业绩和条件计算，可能升也可能降。",
  restore: "恢复自动评估",
  set: "设等级",
  current: "当前等级",
  source: "来源",
  manualSource: "手动设定（只升不降）",
  alreadyAuto: "现在就是自动评估，不用恢复",
  setTitle: (nickname: string) => `给「${nickname}」设等级`,
  /** （加）设等级、恢复自动评估成功的轻提示（OP-81 立即生效；确认框关了，提示留在页面上，ST-57）。 */
  setDone: (rank: string) => `已把团队等级设为 ${rank}`,
  restoreDone: "已恢复自动评估",
  setImpact: "设完为手动设定，之后自动评估只升不降。",
  robot: "机器人",
  rankFact: "团队等级",
  rewards: "将发放的奖励",
  afterDown: "降级后",
  notTakenBack: "已发的奖励不收回",
  reached: (rank: string) => `${rank} 已到达过，不重复发放奖励`,
  noReward: "这一级没有配置奖励", // （加）第一次到达但没有配置奖励（rewards 为空），待产品定稿
  previewLoading: "正在加载…", // （加）
  previewWait: "将发放的奖励还在加载", // （加）读到之前确认按钮的提示
  previewFailTitle: "将发放的奖励加载失败",
  previewFailText: "服务暂时不可用，重试成功后才能确认。",
  retry: "重试",
  target: "目标等级",
  confirmSet: "确认设等级",
  same: "和现在一样，没有要改的",
  restoreTitle: (nickname: string) => `恢复「${nickname}」的自动评估`,
  restoreImpact: "下次评估按实际业绩和条件计算，可能升也可能降；已发的奖励不收回。",
  sourceFact: "等级来源",
  nowRank: "现在的等级",
  nowRankValue: (rank: string) => `${rank}，到下次评估前不变`,
  confirmRestore: "确认恢复",
} as const;

const RANKS: readonly RobotRank[] = ["V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8"];
const SOURCE = { MANUAL: "手动设定", AUTO: "自动评估" } as const;

/** 奖励一项写一段：UVT 写金额（TX-20），实物和券写「名称 × 数量」（画板 06 ①）。 */
const rewardText = (preview: RobotRankPreview) => preview.rewards
  .map((reward) => reward.type === "UVT" ? `${amountDisplay(reward.quantity)} UVT` : `${reward.name} × ${reward.quantity}`)
  .join("、");

type Preview = { rank: RobotRank; state: "loading" } | { rank: RobotRank; state: "error" } | { rank: RobotRank; state: "ready"; data: RobotRankPreview };

export function C7RankTab() {
  const { detail, canWrite, writeBlocked, reload, recovery, clearRecovery } = useC7Detail();
  const [dialog, setDialog] = useState<"set" | "restore" | null>(null);
  const original = recovery?.original;
  const setRank = original?.kind === "RANK" ? original : undefined;
  const restore = original?.kind === "RANK_AUTO" ? original : undefined;
  const active = setRank ? "set" : restore ? "restore" : dialog;
  const close = () => {
    setDialog(null);
    if (setRank || restore) clearRecovery();
  };
  const command = useC7CommandDialog(close);
  const cancel = () => { command.clear(); close(); };
  const auto = detail.rankSource === "AUTO";
  const index = RANKS.indexOf(detail.rank);

  return (
    <>
      <Panel title={TEXT.title} explain={TEXT.explain}
        actions={canWrite && (
          <>
            {(writeBlocked || auto) && <span className="c7-rank-reason" data-tone={writeBlocked ? "warn" : undefined}>{writeBlocked ?? TEXT.alreadyAuto}</span>}
            <Button size="sm" aria-disabled={writeBlocked || auto ? true : undefined} onClick={writeBlocked || auto ? undefined : () => setDialog("restore")}>{TEXT.restore}</Button>
            <Button size="sm" aria-disabled={writeBlocked ? true : undefined} onClick={writeBlocked ? undefined : () => setDialog("set")}>{TEXT.set}</Button>
          </>
        )}>
        <div className="c7-rank-body">
          <LevelStrip quiet label={TEXT.title} levels={RANKS.map((rank) => ({ key: rank, label: rank }))} selectedKeys={RANKS.slice(0, index + 1)} />
          <dl className="c7-rank-kv">
            <div><dt>{TEXT.current}</dt><dd><strong className="c7-rank-now">{detail.rank}</strong></dd></div>
            <div><dt>{TEXT.source}</dt><dd>{auto ? SOURCE.AUTO : TEXT.manualSource}</dd></div>
          </dl>
        </div>
      </Panel>
      {canWrite && active === "set" && <SetRankConfirm key={setRank?.commandKey} initialRank={setRank?.args.body.rank}
        initialNote={setRank?.args.body.operationNote} onClose={close} />}
      {canWrite && active === "restore" && (
        <C7Confirm key={restore?.commandKey} adjust title={TEXT.restoreTitle(detail.nickname)} impact={TEXT.restoreImpact}
          facts={[
            { label: TEXT.robot, value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> },
            { label: TEXT.sourceFact, value: <Change from={SOURCE[detail.rankSource]} to={SOURCE.AUTO} /> },
            { label: TEXT.nowRank, value: TEXT.nowRankValue(detail.rank) },
          ]}
          confirmLabel={TEXT.confirmRestore} phase={command.phase} error={command.error}
          initialNote={restore?.args.body.operationNote} blockedReason={writeBlocked ?? (auto ? TEXT.alreadyAuto : undefined)}
          onCancel={cancel}
          onConfirm={(note) => {
            if (auto) return;
            const { userId, userNo, nickname } = detail;
            void command.submit<"RANK_AUTO">({
              kind: "RANK_AUTO", scope: robotReceiptScope("RANK_AUTO", userId),
              args: { userId, body: { operationNote: note || undefined } },
              targets: [{ userId, userNo, nickname }],
              origin: { page: "detail", tab: "rank" }, object: TEXT.restore,
            }, { title: TEXT.restoreTitle(nickname), writeBlocked, onSuccess: () => { close(); toast.success(TEXT.restoreDone); void reload(); } });
          }} />
      )}
    </>
  );
}

function SetRankConfirm({ initialRank, initialNote, onClose }: { initialRank?: RobotRank; initialNote?: string; onClose: () => void }) {
  const { detail, writeBlocked, reload } = useC7Detail();
  const command = useC7CommandDialog(onClose);
  const [target, setTarget] = useState<RobotRank>(initialRank ?? detail.rank);
  const [preview, setPreview] = useState<Preview | null>(null);
  const same = target === detail.rank && detail.rankSource === "MANUAL";
  const controllerRef = useRef<AbortController | null>(null);
  const reqSeq = useRef(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const loadPreview = useCallback((rank: RobotRank) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const seq = ++reqSeq.current;
    setPreview({ rank, state: "loading" });
    previewRobotRank(detail.userId, { rank }, controller.signal).then(
      (data) => { if (!controller.signal.aborted && seq === reqSeq.current) setPreview({ rank, state: "ready", data }); },
      (error) => {
        if (controller.signal.aborted || seq !== reqSeq.current) return;
        if (handleC7AccessDenied(error)) closeRef.current();
        else setPreview({ rank, state: "error" });
      },
    );
  }, [detail.userId]);
  useEffect(() => {
    if (same) {
      controllerRef.current?.abort();
      return;
    }
    loadPreview(target);
    return () => { controllerRef.current?.abort(); };
  }, [same, target, loadPreview]);

  const current = preview?.rank === target ? preview : { rank: target, state: "loading" as const };
  const ready = current.state === "ready" ? current.data : null;
  const rewardsGiven = !!ready && ready.firstReach && ready.rewards.length > 0;
  /** 直接发奖励（或还不知道发不发）时按动钱处理，实心红（VS-25、VS-101）；确定不发奖励、或没改时不红。 */
  const danger = !same && (current.state !== "ready" || rewardsGiven);
  const rewardsValue = current.state === "loading" ? TEXT.previewLoading
    : current.state === "error" ? "—"
    : current.data.firstReach ? (rewardsGiven ? rewardText(current.data) : TEXT.noReward)
    : TEXT.reached(target);
  const before = `${detail.rank} · ${SOURCE[detail.rankSource]}`;

  return (
    <C7Confirm adjust danger={danger} title={TEXT.setTitle(detail.nickname)} impact={TEXT.setImpact}
      facts={[
        { label: TEXT.robot, value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> },
        { label: TEXT.rankFact, value: same ? before : <Change from={before} to={`${target} · ${SOURCE.MANUAL}`} /> },
        ...(same ? [] : [{ label: TEXT.rewards, value: rewardsValue }]),
        ...(rewardsGiven ? [{ label: TEXT.afterDown, value: TEXT.notTakenBack }] : []),
      ]}
      error={!same && current.state === "error" ? {
        tone: "warn", final: true, title: TEXT.previewFailTitle, text: TEXT.previewFailText,
        action: <Button size="sm" onClick={() => loadPreview(target)}>{TEXT.retry}</Button>,
      } : command.error}
      blockedReason={writeBlocked ?? (same ? TEXT.same : current.state === "loading" ? TEXT.previewWait : undefined)}
      confirmLabel={TEXT.confirmSet} phase={command.phase} initialNote={initialNote}
      onCancel={onClose}
      onConfirm={(note) => {
        if (same || !ready) return;
        const { userId, userNo, nickname } = detail;
        void command.submit<"RANK">({
          kind: "RANK", scope: robotReceiptScope("RANK", userId),
          args: { userId, body: { rank: target, operationNote: note || undefined } },
          targets: [{ userId, userNo, nickname }],
          origin: { page: "detail", tab: "rank" }, object: `${TEXT.set} · ${target}`,
        }, { title: TEXT.setTitle(nickname), writeBlocked, onSuccess: () => { onClose(); toast.success(TEXT.setDone(target)); void reload(); } });
      }}>
      <Field label={TEXT.target} required>
        {(control) => (
          <Select {...control} aria-label={TEXT.target} value={target} onChange={(value) => setTarget(value as RobotRank)}
            options={RANKS.map((rank) => ({ value: rank, label: rank }))} />
        )}
      </Field>
    </C7Confirm>
  );
}


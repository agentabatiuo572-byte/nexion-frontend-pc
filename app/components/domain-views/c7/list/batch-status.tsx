"use client";

/**
 * 机器人停用、恢复的整条流程（画板 13 ①～⑧）：先调只读预览，再开确认框，提交后的逐个结果用结果面板，失败的人单独重试。
 * 范围按 PRD 第 7 节和 OP-105：一个机器人传它的 userId；勾选的传勾选的全部 userId（预览分出要处理的和已是目标状态的，
 * 提交只发要处理的，OP-102）；按团队树传根节点 rootUserId + scope "TREE"（含它本身）。
 *
 * const flow = useC7StatusFlow({ canWrite, onSettled: () => reload() });
 * flow.open({ action: "DISABLE", userIds: [row.userId] }, row);           // 一个，subject 给标题和「机器人」一行
 * flow.open({ action: "ENABLE", userIds: [...checked] });                  // 勾选的
 * flow.open({ action: "DISABLE", rootUserId: row.userId, scope: "TREE" }, row);
 * return <>{…}{flow.node}</>;
 *
 * 这里只读预览（previewRobotStatus，只读、不带幂等键）。提交、读回、结果未知归 impl-c7cmd（TODO(impl-c7cmd)）：
 * 确认框的 phase、error，结果面板的 result、commandKey 都由 setFlow 填进来，样子已经做好。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Ban, CircleCheck, CircleDot, Network } from "lucide-react";
import { Button, Change, Fact, Facts, Fold, Modal, StatusTag } from "@/app/components/rd";
import {
  previewRobotStatus, type RobotRef, type RobotStatusPreview, type RobotStatusPreviewRequest, type RobotStatusResult,
} from "@/lib/admin/robots-api";
import { fmtNum } from "@/lib/format";
import { C7Confirm, C7RobotName, type C7ConfirmError, type C7ConfirmFact, type C7ConfirmPhase } from "../c7-confirm";
import { C7_OVERVIEW_TEXT } from "../detail-tabs/overview/text";
import "./batch-status.css";

type Action = RobotStatusPreviewRequest["action"];
type Scope = "one" | "checked" | "tree";
/** 列表行里带过来的对象：标题、「机器人」一行和单个的「状态」前后值用。 */
export interface C7StatusSubject { nickname: string; userNo: string }

/** 名单一次露出的人数；多的点「展开全部」（确认框和结果面板同一条规则）。 */
const NAMES_SHOWN = 12;
/** 「会跳过」一行后面带名字的上限，多了只写人数（画板 13 ④⑤ 带名字，⑥ 4 人只写人数）。 */
const SKIP_NAMES = 3;

const verbOf = (action: Action) => (action === "DISABLE" ? "停用" : "恢复");
const stateOf = (action: Action) => (action === "DISABLE" ? "已停用" : "已启用");
const alreadyOf = (action: Action) => (action === "DISABLE" ? "已是停用" : "已是启用");
/** 一个机器人的写法只给从行菜单进来的（带 subject）；批量条只勾了一个时仍按勾选的写，标题和名单都从预览来。 */
const scopeOf = (request: RobotStatusPreviewRequest, subject?: C7StatusSubject): Scope =>
  request.scope === "TREE" ? "tree" : subject && (request.userIds?.length ?? 0) === 1 ? "one" : "checked";
const unitOf = (scope: Scope) => (scope === "tree" ? "人" : "个");

/** 这条流程自己的文字（copy.md「## 13」；画板没写到的状态由 ui-c7batch 补，报告里逐条列出）。 */
export const C7_STATUS_TEXT = {
  title: (scope: Scope, action: Action, count: number, nickname: string) => scope === "tree"
    ? `按团队树${verbOf(action)}「${nickname}」`
    : scope === "checked" ? `${verbOf(action)}勾选的 ${fmtNum(count)} 个机器人` : `${verbOf(action)}「${nickname}」`,
  impact: (scope: Scope, action: Action) => scope === "one"
    ? (action === "DISABLE" ? C7_OVERVIEW_TEXT.disableImpact : C7_OVERVIEW_TEXT.enableImpact)
    : scope === "tree"
      ? "它本身和它的整个团队，逐个执行，每个人各自成败；恢复后继续，停用期间的收益和奖励不补发。"
      : action === "DISABLE"
        ? "逐个执行，每个各自成败；停用后不能登录、设备不产生收益、不领奖励。"
        : "逐个执行，每个各自成败；恢复后能登录，设备从恢复那天起产生收益，停用期间的收益和奖励不补发。",
  robot: "机器人",
  status: "状态",
  will: (action: Action) => `将${verbOf(action)}`,
  checked: "勾选",
  involved: "涉及",
  skip: "会跳过",
  names: "名单",
  count: (n: number, unit: string) => `${fmtNum(n)} ${unit}`,
  skipLine: (n: number, unit: string, action: Action, names: string) => `${fmtNum(n)} ${unit}${alreadyOf(action)}${names ? `：${names}` : ""}`,
  confirm: (scope: Scope, action: Action, n: number) => scope === "one"
    ? (action === "DISABLE" ? C7_OVERVIEW_TEXT.disableConfirm : C7_OVERVIEW_TEXT.enableConfirm)
    : `确认${verbOf(action)} ${fmtNum(n)} ${unitOf(scope)}`,
  /* 画板没写到的状态（加）： */
  loading: "正在读取名单…",
  loadingOne: "正在核对它现在的状态…",
  loadingBlocked: "名单读到后才能确认",
  readFailed: { title: "名单没有读到", text: "不知道会影响谁，先重试；读到之前不能确认。" },
  readFailedOne: { title: "现在的状态没有读到", text: "先重试；读到之前不能确认。" },
  retry: "重试",
  noTarget: (scope: Scope, action: Action) => ({
    title: `没有要${verbOf(action)}的`,
    text: scope === "one" ? `它${alreadyOf(action)}，不用再${verbOf(action)}。` : scope === "tree"
      ? `它和它的整个团队都${alreadyOf(action)}。` : `勾选的都${alreadyOf(action)}。`,
  }),
  showAll: (n: number, unit: string) => `展开全部 ${fmtNum(n)} ${unit}`,
  showLess: "收起",
  /* 结果面板（画板 13 ⑦） */
  resultTitle: (scope: Scope, action: Action, nickname: string, done: number, failed: number, skipped: number) => {
    const unit = unitOf(scope);
    const head = scope === "tree" ? `按团队树${verbOf(action)}` : scope === "checked" ? `${verbOf(action)}勾选的机器人` : `${verbOf(action)}「${nickname}」`;
    const parts = [
      done > 0 ? `${fmtNum(done)} ${unit}${stateOf(action)}` : "",
      failed > 0 ? `${fmtNum(failed)} ${unit}失败` : "",
      done === 0 && failed === 0 ? `${fmtNum(skipped)} ${unit}跳过，没有改动` : "",
    ].filter(Boolean);
    return `${head}：${parts.join("，")}`;
  },
  succeeded: (n: number, unit: string) => `成功 ${fmtNum(n)} ${unit}`,
  skipped: (n: number, unit: string) => `跳过 ${fmtNum(n)} ${unit}`,
  failed: (n: number, unit: string) => `失败 ${fmtNum(n)} ${unit}`,
  tech: "技术信息",
  commandKey: "操作编号",
  ok: "知道了",
  retryFailed: (n: number, unit: string) => `重试失败的 ${fmtNum(n)} ${unit}`,
  /* 重试失败的人（画板 13 ⑧） */
  retryTitleMany: (action: Action, n: number, unit: string) => `${verbOf(action)}失败的 ${fmtNum(n)} ${unit}`,
  retryImpact: (action: Action, failed: number, done: number, unit: string) =>
    `这是一次新操作，只发失败的这 ${fmtNum(failed)} ${unit}${done > 0 ? `；已成功的 ${fmtNum(done)} ${unit}不会重复${verbOf(action)}` : ""}。`,
  /* 列表上的待确认条和锁住的行（画板 13 ①），impl-c7cmd 接结果未知时用。 */
  pendingObject: (scope: Scope, action: Action, count: number, nickname: string) => C7_STATUS_TEXT.title(scope, action, count, nickname),
  pendingLine: (n: number, unit: string) =>
    `没有收到结果，涉及的 ${fmtNum(n)} ${unit}都还未确认；核对完之前，这 ${fmtNum(n)} ${unit}先不能勾选、停用或恢复，请先查询原操作。`,
  rowLocked: (scope: Scope, action: Action) =>
    `上一次${scope === "tree" ? "按团队树" : scope === "checked" ? "勾选后" : ""}${verbOf(action)}的结果还没确认，先查询原操作`,
} as const;

/** 逐个结果里「跳过」的原因：后端给 ALREADY_DISABLED / ALREADY_ENABLED，其余写白话，不露代码（OP-54）。 */
function skipReason(reason: string, action: Action) {
  if (reason === "ALREADY_DISABLED") return "已是停用";
  if (reason === "ALREADY_ENABLED") return "已是启用";
  return `这次没有${verbOf(action)}`;
}

/** 逐个结果里「失败」的原因（画板 13 ⑦）。 */
function failReason(code: string, action: Action) {
  if (code === "ROBOT_STATUS_TARGET_INVALID") return `它的状态刚被改过，这次没有${verbOf(action)}`;
  if (code === "ROBOT_NOT_FOUND") return `找不到这个机器人，这次没有${verbOf(action)}`;
  return `这次没有${verbOf(action)}，可以重试`;
}

/** 整次请求被后台拒绝时（不是逐个结果）给确认框的 error：框不关，下一步写在 text 里（OP-81、OP-152）。impl-c7cmd 用。 */
export function c7StatusRejected(action: Action, text: ReactNode, final = true): C7ConfirmError {
  return { title: `没有${verbOf(action)}`, text, final };
}

/** 名单：一个名字一项，横排折行；多的收在「展开全部」后面，展开后跟着框一起滚，不另起一层滚动（DT-17）。 */
function Names({ items, unit, label }: { items: readonly ReactNode[]; unit: string; label: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, NAMES_SHOWN);
  return (
    <>
      <ul className="c7b-names" aria-label={label}>{shown.map((item, index) => <li key={index}>{item}</li>)}</ul>
      {items.length > NAMES_SHOWN && (
        <Button size="sm" variant="ghost" className="c7b-more" aria-expanded={all} onClick={() => setAll((value) => !value)}>
          {all ? C7_STATUS_TEXT.showLess : C7_STATUS_TEXT.showAll(items.length, unit)}
        </Button>
      )}
    </>
  );
}

type PreviewRead = { kind: "loading" } | { kind: "ready"; data: RobotStatusPreview } | { kind: "error" };

export type C7StatusFlowState =
  | {
    step: "confirm";
    request: RobotStatusPreviewRequest;
    subject?: C7StatusSubject;
    preview: PreviewRead;
    phase?: C7ConfirmPhase;
    error?: C7ConfirmError;
  }
  | {
    /** 逐个结果（画板 13 ⑦）：impl-c7cmd 拿到 setRobotStatus 的读回后填。 */
    step: "result";
    request: RobotStatusPreviewRequest;
    subject?: C7StatusSubject;
    result: RobotStatusResult;
    commandKey: string;
  }
  | {
    /** 重试失败的人（画板 13 ⑧）：新的一次操作，只发 failed 里的人。 */
    step: "retry";
    request: RobotStatusPreviewRequest;
    subject?: C7StatusSubject;
    failed: readonly RobotRef[];
    succeededCount: number;
    phase?: C7ConfirmPhase;
    error?: C7ConfirmError;
  };

export function useC7StatusFlow({ canWrite, onSettled }: { canWrite: boolean; onSettled?: () => void }) {
  const [flow, setFlow] = useState<C7StatusFlowState | null>(null);
  const [readKey, setReadKey] = useState(0);
  const trigger = useRef<HTMLElement | null>(null);

  const open = useCallback((request: RobotStatusPreviewRequest, subject?: C7StatusSubject) => {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setFlow({ step: "confirm", request, subject, preview: { kind: "loading" } });
  }, []);

  const confirmRequest = flow?.step === "confirm" ? flow.request : null;
  useEffect(() => {
    if (!confirmRequest) return;
    const controller = new AbortController();
    setFlow((current) => current?.step === "confirm" ? { ...current, preview: { kind: "loading" } } : current);
    previewRobotStatus(confirmRequest, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setFlow((current) => current?.step === "confirm" && current.request === confirmRequest ? { ...current, preview: { kind: "ready", data } } : current); },
      () => { if (!controller.signal.aborted) setFlow((current) => current?.step === "confirm" && current.request === confirmRequest ? { ...current, preview: { kind: "error" } } : current); },
    );
    return () => controller.abort();
  }, [confirmRequest, readKey]);

  const returnFocus = useCallback(() => (trigger.current?.isConnected ? trigger.current : null), []);
  const close = () => setFlow(null);
  /** 已经有过一次提交（结果面板、重试）后关掉：清勾选、重读列表，让已成功的人显示成新状态。 */
  const done = () => { setFlow(null); onSettled?.(); };

  let node: ReactNode = null;
  if (flow?.step === "confirm") {
    const { request, subject, preview, phase, error } = flow;
    const scope = scopeOf(request, subject);
    const unit = unitOf(scope);
    const action = request.action;
    const T = C7_STATUS_TEXT;
    const ready = preview.kind === "ready" ? preview.data : null;
    const targets = ready?.targets ?? [];
    const already = ready?.alreadyInState ?? [];
    const one = targets[0] ?? already[0];
    const nickname = subject?.nickname ?? one?.nickname ?? "";
    const facts: C7ConfirmFact[] = [];
    let lead: { label: string; value: string; unit: string } | undefined;
    if (scope === "one") {
      const userNo = subject?.userNo ?? one?.userNo ?? "";
      facts.push({ label: T.robot, value: <C7RobotName nickname={nickname} userNo={userNo} /> });
      const target = action === "DISABLE" ? "已停用" : "已启用";
      const from = action === "DISABLE" ? "已启用" : "已停用";
      if (!ready || targets.length > 0) facts.push({ label: T.status, value: <Change from={from} to={target} /> });
      else facts.push({ label: T.status, value: target });
    } else if (ready) {
      lead = { label: T.will(action), value: fmtNum(targets.length), unit };
      facts.push({ label: scope === "tree" ? T.involved : T.checked, value: T.count(targets.length + already.length, unit) });
      if (already.length > 0) {
        const names = already.length <= SKIP_NAMES ? already.map((ref) => ref.nickname).join("、") : "";
        facts.push({ label: T.skip, value: T.skipLine(already.length, unit, action, names) });
      }
      if (targets.length > 0) facts.push({ label: T.names, value: <Names items={targets.map((ref) => ref.nickname)} unit={unit} label={T.names} /> });
    }
    const readError: C7ConfirmError | undefined = preview.kind === "error"
      ? { ...(scope === "one" ? T.readFailedOne : T.readFailed), tone: "warn", final: true,
        action: <Button size="sm" onClick={() => setReadKey((key) => key + 1)}>{T.retry}</Button> }
      : ready && targets.length === 0 ? { ...T.noTarget(scope, action), tone: "warn", final: true } : undefined;
    node = (
      <C7Confirm
        key={`${scope}-${action}-${request.rootUserId ?? request.userIds?.join(",")}`}
        title={T.title(scope, action, request.userIds?.length ?? 0, nickname)}
        impact={T.impact(scope, action)}
        lead={lead}
        facts={facts}
        confirmLabel={T.confirm(scope, action, targets.length)}
        blockedReason={preview.kind !== "loading" ? undefined : scope === "one" ? T.loadingOne : T.loadingBlocked}
        error={error ?? readError}
        phase={phase}
        returnFocus={returnFocus}
        onCancel={close}
        onConfirm={(note) => {
          // TODO(impl-c7cmd): newRobotCommandKey() 存好原操作（OP-92）后 setRobotStatus(提交体, key)。
          //   一个、按团队树：提交体就是 request；勾选的：只发 targets（OP-102），{ action, userIds: targets.map(t => t.userId), operationNote: note }。
          //   待确认的 scope 用 robotReceiptScope("STATUS", 提交体)，待确认条的对象和那句话用 C7_STATUS_TEXT.pendingObject / pendingLine。
          //   一个：成功后提示并 onSettled()；勾选的、按团队树：setFlow({ step: "result", request, subject, result, commandKey: key })。
          //   整次被拒：setFlow({ ...flow, phase: "idle", error: c7StatusRejected(action, 原因) })；结果未知：phase "unknown"。
          void note;
        }}
      >
        {preview.kind === "loading" && scope !== "one" && <p className="c7b-loading" role="status">{T.loading}</p>}
      </C7Confirm>
    );
  } else if (flow?.step === "result") {
    const { request, subject, result, commandKey } = flow;
    const scope = scopeOf(request, subject);
    const unit = unitOf(scope);
    const action = request.action;
    const T = C7_STATUS_TEXT;
    const nickname = subject?.nickname ?? result.succeeded[0]?.nickname ?? result.failed[0]?.nickname ?? result.skipped[0]?.nickname ?? "";
    node = (
      <Modal
        className="rd-confirm c7b-result-modal"
        title={T.resultTitle(scope, action, nickname, result.succeeded.length, result.failed.length, result.skipped.length)}
        icon={Network}
        returnFocus={returnFocus}
        onClose={done}
        footer={<>
          <Button variant={result.failed.length > 0 && canWrite ? "secondary" : "primary"} onClick={done}>{T.ok}</Button>
          {result.failed.length > 0 && canWrite && (
            <Button variant="primary" onClick={() => setFlow({ step: "retry", request, subject, failed: result.failed, succeededCount: result.succeeded.length })}>
              {T.retryFailed(result.failed.length, unit)}
            </Button>
          )}
        </>}
      >
        <div className="c7b-result">
          {result.succeeded.length > 0 && (
            <section className="c7b-group">
              <StatusTag tone="ok" icon={CircleCheck}>{T.succeeded(result.succeeded.length, unit)}</StatusTag>
              <Names items={result.succeeded.map((ref) => ref.nickname)} unit={unit} label={T.succeeded(result.succeeded.length, unit)} />
            </section>
          )}
          {result.skipped.length > 0 && (
            <section className="c7b-group">
              <StatusTag tone="neutral" icon={CircleDot}>{T.skipped(result.skipped.length, unit)}</StatusTag>
              <Names items={result.skipped.map((ref) => `${ref.nickname}：${skipReason(ref.reason, action)}`)} unit={unit} label={T.skipped(result.skipped.length, unit)} />
            </section>
          )}
          {result.failed.length > 0 && (
            <section className="c7b-group">
              <StatusTag tone="danger" icon={Ban}>{T.failed(result.failed.length, unit)}</StatusTag>
              <ul className="c7b-reasons" aria-label={T.failed(result.failed.length, unit)}>
                {result.failed.map((ref) => <li key={ref.userId}>{`${ref.nickname}：${failReason(ref.code, action)}`}</li>)}
              </ul>
            </section>
          )}
        </div>
        <Fold inset title={T.tech} summary={T.commandKey}>
          <Facts><Fact k={T.commandKey}><span data-mono="">{commandKey}</span></Fact></Facts>
        </Fold>
      </Modal>
    );
  } else if (flow?.step === "retry") {
    const { request, subject, failed, succeededCount, phase, error } = flow;
    const scope = scopeOf(request, subject);
    const unit = unitOf(scope);
    const action = request.action;
    const T = C7_STATUS_TEXT;
    const single = failed.length === 1 ? failed[0] : undefined;
    node = (
      <C7Confirm
        key={`retry-${failed.map((ref) => ref.userId).join(",")}`}
        title={single ? `${verbOf(action)}「${single.nickname}」` : T.retryTitleMany(action, failed.length, unit)}
        impact={T.retryImpact(action, failed.length, succeededCount, unit)}
        lead={single ? undefined : { label: T.will(action), value: fmtNum(failed.length), unit }}
        facts={single
          ? [{ label: T.robot, value: <C7RobotName nickname={single.nickname} userNo={single.userNo} /> },
            { label: T.status, value: <Change from={action === "DISABLE" ? "已启用" : "已停用"} to={stateOf(action)} /> }]
          : [{ label: T.names, value: <Names items={failed.map((ref) => ref.nickname)} unit={unit} label={T.names} /> }]}
        confirmLabel={`确认${verbOf(action)} ${fmtNum(failed.length)} ${unit}`}
        error={error}
        phase={phase}
        returnFocus={returnFocus}
        onCancel={done}
        onConfirm={(note) => {
          // TODO(impl-c7cmd): 新的操作编号（OP-107：只重试失败的），setRobotStatus({ action, userIds: failed.map(f => f.userId), operationNote: note }, newRobotCommandKey())，
          //   结果同样用 setFlow({ step: "result", … })；全部成功时提示并 onSettled()。
          void note;
        }}
      />
    );
  }

  return { open, node, flow, setFlow };
}

"use client";

/**
 * 活动备注：抽屉（列表、添加、编辑、重叠被拒、别人刚改过的对照）、删除确认框、结果未知的待确认条。
 * 只管样子和状态切换；保存、删除、按原操作重试由页面传进来（真实页的占位见 page.tsx）。
 */
import { useState, type ReactNode } from "react";
import { ArrowLeft, CalendarRange, Pencil, Plus, Trash2 } from "lucide-react";
import { AdminIdentityInline, Button, Decision, Drawer, Fact, Facts, Field, Input, IrreversibleTag, Modal, Notice, StatusTag, Textarea } from "@/app/components/rd";
import { visibleReasonLength } from "@/lib/admin/a2-client";
import { daysBetween, type Operator, type Remark } from "./model";

export type RemarkDraft = { name: string; startDate: string; endDate: string; description: string };
type DraftField = "name" | "dates" | "description";

export type RemarksDrawerState =
  | { view: "list"; status: "loading" | "error" | "ready"; remarks: readonly Remark[]; error?: string }
  | {
    view: "form";
    mode: "add" | "edit";
    /** 从列表进来的表单顶上有「返回列表」。 */
    fromList: boolean;
    draft: RemarkDraft;
    /** 编辑时打开（或载入最新后）的内容，和草稿一样时「保存」不可点。 */
    original?: RemarkDraft;
    /** 后端拒绝：和哪一段重叠。canOpen：有那段的编辑权限时给「去改那段」。 */
    overlap?: { name: string; startDate: string; endDate: string; canOpen: boolean };
    /** 版本冲突：谁在什么时候改了什么；表单已换成最新内容，mine 是自己的草稿，changed 是草稿里改过、最新内容没有的项。 */
    conflict?: { by: Operator; atText: string; what: string; mine: RemarkDraft; changed: readonly DraftField[] };
    submitting?: boolean;
    error?: string;
    fieldErrors?: Partial<Record<DraftField, string>>;
  };

/** 可见字符数：空白、控制符、格式符和组合符号不算（OP-21）。 */
export const visibleLength = visibleReasonLength;

function remarkStatus(remark: { startDate: string; endDate: string }, today: string | null) {
  if (!today) return null;
  if (remark.startDate > today) return { tone: "progress" as const, text: "未开始" };
  if (remark.endDate < today) return { tone: "done" as const, text: "已结束" };
  return { tone: "ok" as const, text: `进行中 · 第 ${daysBetween(remark.startDate, today) + 1}/${daysBetween(remark.startDate, remark.endDate) + 1} 天` };
}

function datesNote(draft: RemarkDraft, today: string | null) {
  if (!draft.startDate || !draft.endDate || draft.startDate > draft.endDate) return null;
  const n = daysBetween(draft.startDate, draft.endDate) + 1;
  if (!today) return `共 ${n} 天`;
  if (draft.startDate > today) return `共 ${n} 天（未开始），查到这段日期时，页面会显示活动标注`;
  if (draft.endDate < today) return `共 ${n} 天（已结束）`;
  return `共 ${n} 天，今天是第 ${daysBetween(draft.startDate, today) + 1} 天`;
}

const sameDraft = (a: RemarkDraft, b?: RemarkDraft) => !!b && a.name.trim() === b.name.trim() && a.startDate === b.startDate && a.endDate === b.endDate && a.description.trim() === b.description.trim();

type FormView = Extract<RemarksDrawerState, { view: "form" }>;

/** 表单里有没保存的东西（OP-29）：添加时填了任何一项；编辑时和打开时不一样，或别人刚改过、下面还对照着自己的草稿。 */
export function unsavedDraft(state: RemarksDrawerState | null) {
  if (state?.view !== "form") return false;
  if (state.conflict) return true;
  return state.original ? !sameDraft(state.draft, state.original) : Object.values(state.draft).some((value) => value.trim() !== "");
}

/** 「保存」不能点的原因（OP-126）。draft：原因在草稿本身（填错、重叠、日期不对），离开确认框里统一写「先改正表单里的错误」（copy ③）。 */
export function remarkSaveBlock(state: FormView, writeBlocked?: string, dateProblem?: string) {
  const { draft, overlap, conflict } = state;
  const nameLength = visibleLength(draft.name);
  const descLength = visibleLength(draft.description);
  const unchanged = state.mode === "add" || !sameDraft(draft, state.original) ? undefined : conflict ? "还没有新的改动" : "还没有改动";
  const reason = writeBlocked
    ?? (overlap ? "先改起止日期，不能和已有活动重叠" : undefined)
    ?? (state.fieldErrors?.name ?? state.fieldErrors?.dates ?? state.fieldErrors?.description)
    ?? unchanged
    ?? (nameLength === 0 ? "请填写名称" : nameLength > 20 ? `名称最多 20 字，现在 ${nameLength} 字` : undefined)
    ?? (descLength > 200 ? `说明最多 200 字，现在 ${descLength} 字` : undefined)
    ?? dateProblem
    ?? (!draft.startDate || !draft.endDate ? "请选择开始和结束日期" : undefined);
  return { reason, draft: reason !== undefined && reason !== writeBlocked && reason !== unchanged };
}

const Who = ({ op }: { op: Operator }) => (
  <AdminIdentityInline identity={op.nameIdentity} fallback={<>{op.name} <span className="dr-acct">{op.account}</span></>} />
);

/** 同一段还有结果未知的操作时，常显在列表这一条里，也是编辑、删除不可点的原因（copy ③）。 */
const LOCKED_TEXT = "这段备注上次操作的结果尚未确认，请先在待确认条里处理。";

export function RemarksDrawer({ state, zoneLabel, today, statisticsStart, latestDate, canWrite, writeBlocked, dateProblem, overlapReading, returningToDraft, notices, lockedIds, keepOnControls, onPointerDownOutside, onClose, onAdd, onEdit, onDelete, onBack, onDraft, onSave, onOpenOverlap, onRetryList }: {
  state: RemarksDrawerState;
  zoneLabel: string | null;
  /** 业务时区的今天；日历没读到时是 null，只写「共 n 天」。 */
  today: string | null;
  statisticsStart: string;
  latestDate?: string;
  dateProblem?: string;
  overlapReading?: boolean;
  returningToDraft?: boolean;
  notices?: ReactNode;
  /** 审计不能写：没有添加、编辑、删除。 */
  canWrite: boolean;
  writeBlocked?: string;
  lockedIds?: readonly number[];
  /** 有没保存的草稿时由页面的离开保护管：点外面的控件先问再去，侧栏、面包屑链接在按下时就交给离开保护（OP-29）。 */
  keepOnControls?: boolean;
  onPointerDownOutside?: (event: CustomEvent<{ originalEvent: Event }>) => void;
  onClose: () => void;
  onAdd: () => void;
  onEdit: (remark: Remark) => void;
  onDelete: (remark: Remark) => void;
  onBack: () => void;
  onDraft: (draft: RemarkDraft) => void;
  onSave: () => void;
  onOpenOverlap: () => void;
  onRetryList: () => void;
}) {
  // 名称、起止日期离开字段后（或点过不可点的「保存」后）才在字段下写原因（OP-15）。记的是哪张表单：回到列表、换一段编辑、载入最新内容都重新算。
  const formKey = state.view === "form" ? `${state.mode}|${state.original ? Object.values(state.original).join("|") : ""}` : "list";
  const [left, setLeft] = useState<{ form: string; name?: boolean; dates?: boolean }>({ form: formKey });
  if (left.form !== formKey) setLeft({ form: formKey });
  const zone = zoneLabel ?? "—";
  if (state.view === "list") {
    const addBlocked = writeBlocked ?? (state.status === "error" ? "活动备注加载失败，请先重试" : state.status === "loading" ? "正在加载，稍候即可添加" : undefined);
    return (
      <Drawer open onClose={onClose} title="活动备注" icon={CalendarRange} tone="role-2"
        sub={state.status === "ready" ? `从新到旧 · 含还没到日期的 · 共 ${state.remarks.length} 段 · ${zone}` : undefined}
        footer={canWrite ? <Decision primary={<Button variant="primary" icon={<Plus size={15} aria-hidden />} disabledReason={addBlocked} onClick={onAdd}>添加活动备注</Button>} /> : undefined}>
        {notices}
        {state.status === "loading" && <p className="dr-list-state" role="status">正在加载活动备注…</p>}
        {state.status === "error" && (
          <Notice tone="danger" title="活动备注加载失败" action={<Button size="sm" onClick={onRetryList}>重试</Button>}>{state.error}</Notice>
        )}
        {state.status === "ready" && !state.remarks.length && (
          <div className="dr-list-empty">
            <p className="dr-list-empty-t">暂无活动备注</p>
            {canWrite && <p>给一段日期写上活动名称，查到这段日期时，页面会显示活动标注和小计。</p>}
          </div>
        )}
        {state.status === "ready" && state.remarks.length > 0 && (
          <ul className="dr-list">
            {state.remarks.map((remark) => {
              const status = remarkStatus(remark, today);
              const locked = lockedIds?.includes(remark.id);
              return (
                <li key={remark.id} className="dr-item" data-status={status?.tone}>
                  <div className="dr-item-hd">
                    {status && <StatusTag tone={status.tone}>{status.text}</StatusTag>}
                    <span className="dr-item-dates">{remark.startDate} 至 {remark.endDate} · 共 {remark.totalDays} 天</span>
                  </div>
                  <p className="dr-item-name">{remark.name}</p>
                  <p className="dr-item-desc" data-empty={remark.description ? undefined : ""}>{remark.description || "无说明"}</p>
                  <div className="dr-item-ft">
                    <span className="dr-item-by" title={`${remark.updatedAtText.full}（${zone}）`}>最后修改 <Who op={remark.updatedBy} /> · {remark.updatedAtText.short}</span>
                    {canWrite && (
                      <span className="dr-item-actions">
                        <Button size="sm" variant="ghost" icon={<Trash2 size={13} aria-hidden />} disabledReason={locked ? LOCKED_TEXT : writeBlocked} onClick={() => onDelete(remark)}>删除</Button>
                        <Button size="sm" icon={<Pencil size={13} aria-hidden />} disabledReason={locked ? LOCKED_TEXT : writeBlocked} onClick={() => onEdit(remark)}>编辑</Button>
                      </span>
                    )}
                  </div>
                  {locked && <p className="dr-item-lock">{LOCKED_TEXT}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </Drawer>
    );
  }

  const { draft, mode, overlap, conflict } = state;
  const nameLength = visibleLength(draft.name);
  const descLength = visibleLength(draft.description);
  const saveBlocked = remarkSaveBlock(state, writeBlocked, dateProblem).reason;
  const note = datesNote(draft, today);
  return (
    <Drawer open onClose={onClose} busy={state.submitting} keepOnControls={keepOnControls} onPointerDownOutside={onPointerDownOutside}
      title={mode === "add" ? "添加活动备注" : "编辑活动备注"} icon={CalendarRange} tone="role-2"
      sub={<span className="dr-effect"><StatusTag tone="progress" filled>立即生效</StatusTag>所有能看经营日报的人都看得到</span>}
      footer={<Decision others={<Button variant="ghost" disabled={state.submitting} onClick={onClose}>取消</Button>}
        primary={<Button variant="primary" loading={state.submitting} loadingText="提交中…" disabledReason={saveBlocked} onBlockedClick={() => setLeft({ form: formKey, name: true, dates: true })} onClick={onSave}>保存</Button>} />}>
      <div className="dr-form">
        {(state.fromList || returningToDraft) && <Button size="sm" variant="ghost" disabled={state.submitting} icon={<ArrowLeft size={14} aria-hidden />} onClick={onBack}>{returningToDraft ? "返回我的草稿" : "返回列表"}</Button>}
        {state.error && <Notice tone="danger">{state.error}</Notice>}
        {conflict && (
          <Notice tone="warn" title={<>这段备注刚被<Who op={conflict.by} /> 改过</>}>
            <AdminIdentityInline identity={conflict.by.nameIdentity} fallback={conflict.by.name} />在 {conflict.atText}（{zone}）改了{conflict.what}。表单已换成最新内容，你的草稿在下面对照；要保留的改动请重新填进表单再保存。
          </Notice>
        )}
        <Field label="名称" required hint={`${nameLength}/20`} help="显示在表格的带子上" error={state.fieldErrors?.name ?? (nameLength > 20 ? `名称最多 20 字，现在 ${nameLength} 字` : left.name && nameLength === 0 ? "请填写名称" : undefined)}>
          <Input disabled={state.submitting} value={draft.name} placeholder="例如：国庆买 1 送 1" onBlur={() => setLeft((cur) => ({ ...cur, name: true }))} onChange={(e) => onDraft({ ...draft, name: e.target.value.replace(/[\r\n]/g, "") })} />
        </Field>
        <Field label="起止日期" required
          hint={`${zone} · 含结束日`}
          help={overlap ? undefined : note ?? `开始日期不早于统计起点（${statisticsStart}），结束日期最晚到今天起一年内；一段最长 366 天，不能和已有活动重叠。`}
          error={overlap ? (
            <span className="dr-overlap">
              和「{overlap.name}」（{overlap.startDate} 至 {overlap.endDate}）重叠了。活动时段不能重叠，请改起止日期{overlap.canOpen ? "，或先去改那段。" : "。"}
              {overlap.canOpen && <Button size="sm" loading={overlapReading} disabled={state.submitting} onClick={onOpenOverlap}>去改那段</Button>}
            </span>
          ) : state.fieldErrors?.dates ?? (draft.startDate && draft.endDate ? dateProblem : left.dates ? "请选择开始和结束日期" : undefined)}>
          {(control) => (
            <span className="dr-dates" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setLeft((cur) => ({ ...cur, dates: true })); }}>
              <Input {...control} type="date" aria-label="开始日期" value={draft.startDate} min={statisticsStart} max={latestDate} disabled={state.submitting} onChange={(e) => onDraft({ ...draft, startDate: e.target.value })} />
              <span aria-hidden>至</span>
              <Input type="date" aria-label="结束日期" aria-invalid={control["aria-invalid"]} aria-describedby={control["aria-describedby"]} value={draft.endDate} min={statisticsStart} max={latestDate} disabled={state.submitting} onChange={(e) => onDraft({ ...draft, endDate: e.target.value })} />
            </span>
          )}
        </Field>
        <Field label="说明" hint="选填" help="点带子时显示，导出时一起带上" error={state.fieldErrors?.description ?? (descLength > 200 ? `说明最多 200 字，现在 ${descLength} 字` : undefined)}>
          <Textarea rows={4} disabled={state.submitting} value={draft.description} placeholder="例如：首充满 100 USDT 加赠体验设备一台" count={`${descLength}/200`} onChange={(e) => onDraft({ ...draft, description: e.target.value })} />
        </Field>
        {conflict && (
          <section className="dr-draft" aria-label="你的草稿（未保存）">
            <p className="dr-draft-t">你的草稿（未保存）</p>
            <dl>
              <div><dt>名称</dt><dd>{conflict.changed.includes("name") ? <mark>{conflict.mine.name}</mark> : conflict.mine.name}</dd></div>
              <div><dt>起止日期</dt><dd>{conflict.changed.includes("dates") ? <mark>{conflict.mine.startDate} 至 {conflict.mine.endDate}</mark> : `${conflict.mine.startDate} 至 ${conflict.mine.endDate}`}</dd></div>
              <div><dt>说明</dt><dd>{conflict.changed.includes("description") ? <mark>{conflict.mine.description || "无"}</mark> : conflict.mine.description || "无"}</dd></div>
            </dl>
            <p className="dr-draft-note">标出来的是你改过、最新内容里没有的</p>
          </section>
        )}
      </div>
    </Drawer>
  );
}

export function DeleteRemarkModal({ remark, zoneLabel, conflictBy, submitting, blocked, error, onCancel, onConfirm }: {
  remark: Remark;
  zoneLabel: string | null;
  /** 删除时发现别人刚改过：框里换成最新内容，按最新版本删除。 */
  conflictBy?: Operator;
  submitting?: boolean;
  blocked?: string;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal title="删除活动备注" tone="danger" icon={Trash2} busy={submitting} onClose={onCancel}
      sub={<><StatusTag tone="progress" filled>立即生效</StatusTag><IrreversibleTag /></>}
      footer={<Decision others={<Button variant="ghost" disabled={submitting} onClick={onCancel}>取消</Button>}
        primary={<Button variant="danger" loading={submitting} loadingText="提交中…" disabledReason={blocked} onClick={onConfirm}>确认删除</Button>} />}>
      {error && <Notice tone="danger">{error}</Notice>}
      {conflictBy && <Notice tone="warn" title={<>这段备注刚被<Who op={conflictBy} /> 改过</>}>下面换成了最新内容。核对后再点「确认删除」，按最新版本删除。</Notice>}
      <p className="dr-modal-lead">删除后，页面和之后的导出都不再显示这段活动标注和小计，每天的数不变。已打开的导出确认框和已下载的文件不受影响。</p>
      <Facts>
        <Fact k="活动">{remark.name}</Fact>
        <Fact k="起止日期">{remark.startDate} 至 {remark.endDate} · 共 {remark.totalDays} 天</Fact>
        {conflictBy && <Fact k="说明">{remark.description || "无"}</Fact>}
        <Fact k="最后修改"><Who op={remark.updatedBy} /> · {remark.updatedAtText.full}（{zoneLabel ?? "—"}）</Fact>
      </Facts>
    </Modal>
  );
}

/** 结果未知的待确认条（OP-93～96）：备注的保存、删除和导出登记共用。expired：超过 24 小时不能再重试。 */
export function PendingBar({ title, text, meta, opId, retrying, expired, retryBlocked, onRetry }: {
  title: ReactNode; text: ReactNode; meta: ReactNode; opId: string; retrying?: boolean; expired?: ReactNode; retryBlocked?: string; onRetry: () => void;
}) {
  return (
    <Notice tone="warn" title={title} actionBelow
      action={expired ? undefined : <Button size="sm" loading={retrying} loadingText="重试中…" disabledReason={retryBlocked} onClick={onRetry}>按原操作重试</Button>}>
      <p>{expired ?? text}</p>
      <p className="dr-pending-meta">{meta}</p>
      <details className="dr-tech"><summary>技术信息</summary><span>操作编号 <span data-mono>{opId}</span></span></details>
    </Notice>
  );
}

export { Who as OperatorName };

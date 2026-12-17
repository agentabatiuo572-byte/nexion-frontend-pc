"use client";

/**
 * L5 数据导出与监管报告（改版，rd）的页面件：任务的名字和来源、状态标签、结果未知提醒、
 * 新建导出三张卡里的去向行、字段脱敏对照表、导出记录表。只排版，不发请求、不判权限。
 */
import type { ReactNode } from "react";
import { CircleHelp, Clock3, Hourglass, LockKeyhole, LockKeyholeOpen, TriangleAlert, type LucideIcon } from "lucide-react";
import { AdminIdentityCell, ListTime, Cell, Explain, IconTile, Notice, StatusTag, Table, TableLoading, TableMessage, Td, Th, Tr } from "@/app/components/rd";
import type { StateTone } from "@/app/components/rd";
import type { LExportAuditRow, LExportTask } from "@/lib/admin/l-client";
import type { financeRerunState } from "@/lib/admin/l5-task-commands";
import { businessListTime, businessZone } from "@/lib/admin/business-time";
import { findByPath } from "@/lib/nav/console-nav";

/* ---------------- 名字和来源（只换显示，reportType 原样） ---------------- */

const SOURCE_PAGE: Record<string, string> = {
  KPI_SERIES: "/analytics/kpi",
  FUNNEL_COHORT: "/analytics/funnel-cohort",
  FINANCE_AGG: "/analytics/financial",
  OPERATIONS_AGG: "/analytics/operations",
  NETWORK_TREE: "/analytics/operations",
  REGULATORY: "/content/disclosures",
  CLIENT_DOWNLOADS: "/analytics/client-downloads",
};

const TYPE_NAME: Record<string, string> = {
  KPI_SERIES: "关键指标汇总",
  FUNNEL_COHORT: "转化与留存汇总",
  FINANCE_AGG: "财务汇总",
  OPERATIONS_AGG: "运营汇总",
  NETWORK_TREE: "团队关系明细",
  REGULATORY: "当前披露快照",
  CLIENT_DOWNLOADS: "客户端与下载汇总",
};

export function pageName(path: string, fallback: string) {
  return findByPath(path)?.l2.name ?? fallback;
}

function typeKey(task: LExportTask) {
  return task.reportType.trim().toUpperCase();
}

/** 任务叫什么：财务汇总里含隐私的是「财务报表」申请的脱敏资金明细（和 L3 同名）。 */
export function taskTitle(task: LExportTask, typeText: (value: string) => string, unconfirmed?: boolean) {
  const key = typeKey(task);
  // 记录写明完整或历史明文的不叫脱敏；没写模式的照旧叫「脱敏资金明细」（OP-121、PCM-11）；模式没确认、被挡着的不写死脱敏。
  if (key === "FINANCE_AGG" && task.pii) return unconfirmed || task.maskingPolicy === "NONE" || task.maskingPolicy === "DECRYPTED" ? "资金明细" : "脱敏资金明细";
  return TYPE_NAME[key] ?? typeText(task.type);
}

/** 数据来自哪一页：按报表类型，不是按在哪一页点的创建。 */
export function taskSource(task: LExportTask) {
  const key = typeKey(task);
  const path = SOURCE_PAGE[key];
  if (!path) return "历史类型";
  return `数据来自「${pageName(path, key)}」`;
}

/** 行数按千分位写；l-client 小于 10000 不分组、0 写成「—」（说明 C01），这里只补分组，「—」照旧。 */
export function rowsText(rows: string) {
  return /^\d+$/.test(rows) ? Number(rows).toLocaleString("en-US") : rows;
}

export const MASK_LABEL: Record<LExportTask["mask"], string> = { masked: "脱敏", partial: "部分脱敏", decrypted: "已解密", "—": "不涉及" };

/**
 * 任务写实际模式（OP-121、PCM-11）：超级管理员的新完整任务写「完整」；改版前的明文快照只能看记录，和新的完整任务分开写；
 * 含隐私却没给模式的写「—」，不猜（ST-45）。
 */
export function taskMaskText(task: Pick<LExportTask, "pii" | "mask" | "maskingPolicy" | "supported">) {
  if (task.pii && task.maskingPolicy === "NONE") return task.supported ? "完整" : "历史明文，只能看记录";
  if (task.mask === "—") return task.pii ? "—" : "不含隐私";
  return MASK_LABEL[task.mask];
}

export function MaskTag({ mask, pii, policy }: { mask: LExportTask["mask"]; pii?: boolean; policy?: LExportTask["maskingPolicy"] }) {
  // 导出记录按实际模式写：新的完整导出是「完整」，和改版前的历史明文（已解密）分得开；含隐私却没给模式的写「—」。
  if (pii && policy === "NONE") return <StatusTag tone="neutral" icon={LockKeyholeOpen}>完整</StatusTag>;
  if (mask === "—") return <span className="l5-weak">{pii ? "—" : "不涉及"}</span>;
  return <StatusTag tone={mask === "decrypted" ? "danger" : "neutral"} icon={mask === "decrypted" ? undefined : LockKeyhole}>{MASK_LABEL[mask]}</StatusTag>;
}

/* ---------------- 状态：一套标记，只有要人处理的上色 ---------------- */

const STATUS: Record<string, { label: string; tone: StateTone; icon?: LucideIcon; explain: string }> = {
  PENDING_CONFIRM: { label: "等待系统放行", tone: "neutral", icon: Clock3, explain: "改规则前提交的含隐私导出。现在导出不用审批，系统升级后自动变成可下载，不用处理。" },
  PENDING_SPLIT_CONFIRM: { label: "等待系统放行", tone: "neutral", icon: Clock3, explain: "改规则前提交的含隐私导出。现在导出不用审批，系统升级后自动变成可下载，不用处理。" },
  PENDING: { label: "待处理", tone: "neutral", explain: "还没开始生成。" },
  GENERATING: { label: "生成中", tone: "progress", explain: "正常的导出创建时就生成好了；停在这里的不会自己变成可下载，请联系值班人员。" },
  READY: { label: "可下载", tone: "ok", explain: "文件已生成。每次点「下载」签发一个只给你用、24 小时内有效的链接。" },
  EXPIRED: { label: "已过期", tone: "done", explain: "可以「重新发起」：用原来那份文件改回可下载，不重新取数。" },
  FAILED: { label: "生成失败", tone: "danger", explain: "可以「重新发起」：用原来那份文件改回可下载，不重新取数。" },
};

const LEGACY_PENDING = new Set(["PENDING_CONFIRM", "PENDING_SPLIT_CONFIRM"]);

/** short：状态列里前面已有「状态」二字，认不出的写「未知」（05 TX-40）；详情「现在」一行写全。 */
export function taskStatus(task: LExportTask, short = false): { label: string; tone: StateTone; icon?: LucideIcon; explain: string } {
  if (!task.supported) return { label: "历史类型已关闭", tone: "neutral", explain: "这种导出类型现在已关闭，只保留记录，不能下载或重新发起。" };
  if (task.st === "READY" && !task.snapshotAvailable) return { label: "没有文件", tone: "neutral", explain: "这份任务没有保存文件，不能下载；需要的话重新创建一份。" };
  // 没有原文件或这类不能重新发起时，不写「可以重新发起」；原因在「最近一次说明」里。
  if (task.st === "FAILED" && !task.acts.includes("retry")) return { ...STATUS.FAILED, explain: "不能重新发起。" };
  if (task.st === "EXPIRED" && !task.acts.includes("retry")) return { ...STATUS.EXPIRED, explain: "不能重新发起，要用请重新导出一份。" };
  return STATUS[task.st] ?? { label: short ? "未知" : "状态未知", tone: "warn", explain: `这个状态页面认不出（${task.st}），请刷新；仍然这样请联系值班人员。` };
}

export function TaskStatusTag({ task, unknown, held, rerun }: { task: LExportTask; unknown?: boolean; held?: "MASKING_CONFLICT" | "MASKING_UNCONFIRMED"; rerun?: RerunOutcome }) {
  // 资金明细重新发起还没核对完：列表的状态不作数，只写这条重新发起的结果（和页面上方那一行同名，DT-14）。
  if (rerun) return <span className="l5-status">{rerun === "MASKING_CONFLICT"
    ? <StatusTag tone="warn" icon={TriangleAlert} explain={`重新发起后，系统给的模式和原申请不一样，文件没有交付；这份任务不能下载，要文件请到「${pageName(SOURCE_PAGE.FINANCE_AGG, "财务报表")}」再导出。`}>模式不符</StatusTag>
    : <StatusTag tone="warn" icon={CircleHelp} explain="重新发起时没收到确定结果，文件模式还没核对，暂不能下载。先在页面上方查询原操作。">结果未知</StatusTag>}</span>;
  // 模式不符：和重新发起那种同一个标签（DT-14），下一步写在这一行的操作列（OP-153）。
  if (held === "MASKING_CONFLICT") return <span className="l5-status"><StatusTag tone="warn" icon={TriangleAlert}
    explain={`系统给的模式和申请不一样，文件没有交付；这份任务不能下载，要文件请到「${pageName(SOURCE_PAGE[typeKey(task)] ?? SOURCE_PAGE.FINANCE_AGG, "财务报表")}」再导出。`}>模式不符</StatusTag></span>;
  // 文件在、但模式没确认：不写「可下载」，原因写在这一行的操作列。
  const status = held && task.st === "READY"
    ? { tone: "neutral" as const, icon: Clock3, label: "已生成", explain: "文件已生成，但没确认是完整还是脱敏，暂不能下载；原因写在这一行的操作列。" }
    : taskStatus(task, true);
  return (
    <span className="l5-status">
      {/* 改规则前的待放行任务：后端记的说明还是「待另一管理员审批放行」（OpsBiService 创建时写入），不再摆出来。 */}
      <StatusTag tone={status.tone} icon={status.icon} explain={<><p>{status.explain}</p>{!LEGACY_PENDING.has(task.st) && <p>最近一次说明：{task.chain}</p>}</>}>{status.label}</StatusTag>
      {unknown && <StatusTag tone="warn" icon={CircleHelp} explain="重新发起时没收到确定结果，可能已经生效。先看页面上方「结果未知」里这一条，查询原操作。">结果未知</StatusTag>}
    </span>
  );
}

export type L5RecoveryItem = {
  key: string;
  reportId: string;
  /** 哪一份导出：任务名字，比如「脱敏资金明细」。 */
  title: string;
  /** 本机保存原请求的时间（毫秒）。 */
  submittedAt: number;
  expired?: boolean;
  status?: string;
  explanation?: string;
  financeRerun?: ReturnType<typeof financeRerunState>;
  /** 模式不符时系统给的模式（本标签页记下的），和申请的模式对照着写。 */
  returnedPolicy?: LExportTask["maskingPolicy"];
  actions: ReactNode;
};

type RerunOutcome = NonNullable<ReturnType<typeof financeRerunState>>["outcome"];
const POLICY_TEXT: Record<NonNullable<LExportTask["maskingPolicy"]>, string> = { MASKED: "脱敏", NONE: "完整", PARTIAL: "部分脱敏", DECRYPTED: "明文" };

/** 资金明细重新发起时冻结的申请模式；旧记录没存模式的跟名字写「申请脱敏」：升级前的导出一律脱敏（OP-121、PCM-11），不拿列表的模式盖掉。 */
export function requestedPolicyText(policy: LExportTask["maskingPolicy"]) {
  return `申请${POLICY_TEXT[policy ?? "MASKED"]}`;
}

const UNKNOWN_HELP = <>
  <p>重新发起时没收到确定结果，任务可能已经变了状态。</p>
  <p>先点「查询原操作」。24 小时内，查不到原操作或查到后台拒绝时，可以按原操作重试。</p>
</>;
const CONFLICT_HELP = <p>系统给的模式和申请不一样，文件不交付。再发一次结果也一样，所以不能重试或解除；「查询原操作」只读，不重发。</p>;

export function L5RecoveryNotice({ rows }: { rows: L5RecoveryItem[] }) {
  if (rows.length === 0) return null;
  // 模式不符不是「结果未知」：结果已知、文件没交付。标题、问号和读屏名跟着这页有的几种写（DT-14）。
  const conflicts = rows.filter((row) => row.financeRerun?.outcome === "MASKING_CONFLICT").length;
  const unknown = rows.length - conflicts;
  const kinds = [unknown ? "结果未知" : "", conflicts ? "模式不符" : ""].filter(Boolean).join("和");
  const newExportPage = pageName(SOURCE_PAGE.FINANCE_AGG, "财务报表");
  return (
    <Notice tone="warn" title={<>有 {[unknown ? `${unknown} 项操作结果未知` : "", conflicts ? `${conflicts} 项重新发起后模式和申请不符` : ""].filter(Boolean).join("，")}<Explain label={`${kinds}怎么处理`} content={<>
      {unknown > 0 && UNKNOWN_HELP}
      {conflicts > 0 && CONFLICT_HELP}
    </>} /></>}>
      <ul className="l5-recovery" aria-label={`${kinds}的操作`}>
        {rows.map((row) => {
          const conflict = row.financeRerun?.outcome === "MASKING_CONFLICT";
          return (
            <li key={row.key}>
              <span className="l5-recovery-name">重新发起「{row.title}」</span>
              <span className="l5-recovery-who" data-mono="">{row.reportId}</span>
              <span className="l5-recovery-time"><ListTime value={row.submittedAt} /> 重新发起</span>
              {/* 模式不符排在过期、被拒和查询结果前面：那几种说的入口这一行都没有了（OP-153）。 */}
              <span className="l5-recovery-state">{conflict
                ? <StatusTag tone="warn" icon={TriangleAlert} explain={row.status ? `最近一次查询：${row.status}。模式不符不会因此解除。` : undefined}>模式不符</StatusTag>
                : row.expired
                  ? <StatusTag tone="neutral" icon={Hourglass} explain="已超过 24 小时，不能再重试，请到「操作记录与审批」核对。">已过期</StatusTag>
                  : <StatusTag tone="warn" icon={CircleHelp} explain={row.explanation}>{row.status ?? "结果未知"}</StatusTag>}</span>
              <span className="l5-recovery-actions">{row.actions}</span>
              {conflict && <p className="l5-recovery-line">
                {requestedPolicyText(row.financeRerun?.requestedPolicy)}，系统给的是{row.returnedPolicy ? POLICY_TEXT[row.returnedPolicy] : "别的模式"}，文件没有交付。这份任务不能再下载或重新发起，要文件请到「{newExportPage}」再导出一次资金明细。
              </p>}
            </li>
          );
        })}
      </ul>
      <p className="l5-recovery-zone">时间为{businessZone().label}</p>
    </Notice>
  );
}

/* ---------------- 新建导出卡里的「去哪了」三行 ---------------- */

export function RouteFacts({ rows }: { rows: [string, ReactNode, boolean?][] }) {
  return (
    <dl className="l5-route">
      {rows.map(([name, value, strong]) => (
        <div key={name} data-strong={strong ? "" : undefined}><dt>{name}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

/* ---------------- 字段脱敏对照表 ---------------- */

export type MaskRule = { f: string; cat: string; catTone: string; rule: string; ruleNote: string; dec: string; appr: string };

export function MaskRuleTable({ rules }: { rules: MaskRule[] }) {
  return (
    <Table label="脱敏规则">
      <thead><tr><Th>信息</Th><Th>类别</Th><Th>导出来长什么样</Th><Th>能不能解密</Th><Th>解密要谁确认</Th></tr></thead>
      <tbody>
        {rules.map((rule) => (
          <Tr key={rule.f}>
            <Td><b className="l5-strong l5-nowrap">{rule.f}</b></Td>
            <Td><StatusTag tone={rule.catTone === "bad" ? "warn" : "neutral"}>{rule.cat}</StatusTag></Td>
            <Td><span className="l5-mask-look">{rule.rule && <MaskTag mask={(rule.rule === "masked" || rule.rule === "partial" || rule.rule === "decrypted") ? rule.rule : "—"} />}<span>{rule.ruleNote}</span></span></Td>
            <Td>{rule.dec}</Td>
            <Td>{rule.appr}</Td>
          </Tr>
        ))}
        {rules.length === 0 && <TableMessage columns={5} role="alert">脱敏规则没有读到，隐私信息一律按不能原文导出处理。</TableMessage>}
      </tbody>
    </Table>
  );
}

/* ---------------- 导出记录（只读，最近 50 条） ---------------- */

/** 导出记录是列表：短格式到分钟，悬停看完整时间；时区由面板标明（TX-26、ST-76）。认不出的原样写。 */
function auditTime(ts: string) {
  return businessListTime(ts).iso ? <ListTime value={ts} /> : ts;
}

export function AuditTable({ rows, loading, error }: { rows: LExportAuditRow[]; loading: boolean; error: string | null }) {
  return (
    <Table label="导出记录">
      <thead><tr><Th>时间（{businessZone().label}）</Th><Th>导出人</Th><Th>导出了什么</Th><Th align="right">行数</Th><Th>隐私与脱敏</Th><Th>下载</Th></tr></thead>
      <tbody>
        {loading && <TableLoading columns={6} rows={4} />}
        {!loading && error && <TableMessage columns={6} role="alert">导出记录读取失败，不显示旧记录：{error}</TableMessage>}
        {!loading && !error && rows.length === 0 && <TableMessage columns={6}>还没有导出记录</TableMessage>}
        {!loading && !error && rows.map((row, index) => (
          <Tr key={`${row.ts}-${index}`} mark={row.mask === "decrypted" ? "danger" : undefined}>
            <Td><Cell num main={auditTime(row.ts)} /></Td>
            <Td><AdminIdentityCell identity={row.whoIdentity} fallback={<Cell main={row.who} title={row.who} />} /></Td>
            <Td grow><Cell main={row.what} sub={row.chain} title={`${row.what} · ${row.chain}`} /></Td>
            <Td align="right"><Cell num main={String(row.rows)} /></Td>
            <Td><span className="l5-pii">{row.pii ? <StatusTag tone="warn">含隐私</StatusTag> : <span className="l5-weak">无</span>}{(row.pii || row.mask !== "—") && <MaskTag mask={row.mask} pii={row.pii} policy={row.maskingPolicy} />}</span></Td>
            <Td><span className="l5-weak l5-nowrap">{row.dl}</span></Td>
          </Tr>
        ))}
      </tbody>
    </Table>
  );
}

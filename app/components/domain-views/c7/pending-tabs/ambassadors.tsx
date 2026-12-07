"use client";

/**
 * 机器人待处理 ·「区域大使申请」页签：画板 12 ⑥～⑧（待处理的区域大使申请、处理抽屉），确认框照画板 11 ⑥⑦。
 * 外框传 reloadKey（页头「刷新」后加 1，按它重读）、canWrite（没有修改权限时决定区整个不显示，OP-124）、onDecided（处理完让外框重读两个页签的数量）。
 * 读取：打开时读一页，翻页、刷新重读。网址、迟到响应保护归 impl-c7read。
 * 写入：做到 C7Confirm 打开为止，onConfirm 是 TODO(impl-c7cmd)；成功后调 afterDecided（重读列表、外框数量，抽屉跳到下一条）。
 */
import { useCallback, useEffect, useState } from "react";
import { BadgeCheck } from "lucide-react";
import { BlockState, Button, Cell, Decision, Drawer, Fact, Facts, Fold, JudgmentPoints, ListTime, Pager, Panel, Table, TableLoading, Td, Th, Tr } from "@/app/components/rd";
import { businessZone, formatBusinessTimeCompact } from "@/lib/admin/business-time";
import { ambassadorBucketLabel, ambassadorMaterialStateLabel } from "@/lib/admin/f4-ambassador-display";
import { fetchPendingRobotAmbassadorApplications, type AmbassadorApplication, type RobotPage } from "@/lib/admin/robots-api";
import { amountDisplay } from "@/lib/format";
import { toast } from "@/lib/store/ui";
import { C7Confirm, C7RobotName, type C7ConfirmError, type C7ConfirmPhase } from "../c7-confirm";
import "./ambassadors.css";

export interface C7PendingTabProps {
  reloadKey: number;
  canWrite: boolean;
  onDecided: () => void;
}

type Row = AmbassadorApplication;
type Decide = "approve" | "reject";

/** 画板 12 ⑥⑦⑧ 和 11 ⑥⑦ 的文字（copy.md 原样）；带「（加）」注释的是 copy 里没有、这次补的，报告里列出。 */
const TEXT = {
  title: "待处理的区域大使申请",
  order: "先提交的在前",
  emptyTitle: "没有待处理的区域大使申请", // （加）照 12 ⑧ 提现页签的写法
  emptyDetail: "机器人在 App 提交区域大使申请后，会显示在这里。", // （加）
  failTitle: "区域大使申请加载失败", // （加）照 02a ③
  failDetail: "服务暂时不可用，请稍后重试。",
  handle: "处理",
  view: "查看", // （加）只读角色的行入口（ST-06）
  outcome: "通过或拒绝后 App 跟着变；不发真实预算",
  decideNote: "两种处理都不能撤销，点了会再确认一次。",
  rejectLabel: "拒绝",
  approveLabel: "通过",
  approveTitle: "通过这份区域大使申请",
  approveImpact: "App 里这份申请显示为已通过；不发真实预算。",
  approveConfirm: "确认通过",
  rejectTitle: "拒绝这份区域大使申请",
  rejectImpact: "App 里这份申请显示为没通过。",
  rejectConfirm: "确认拒绝",
  decided: "这份申请刚才已被处理，请刷新列表核对最新状态。", // （加）照 12 ② 提现那句
  decidedApprove: "没有通过", // （加）
  decidedReject: "没有拒绝", // （加）
  refreshList: "刷新列表",
  doneApprove: "已通过这份申请", // （加）成功提示
  doneReject: "已拒绝这份申请", // （加）成功提示
} as const;

const zero = (value: string) => /^[+-]?0*(?:\.0*)?$/.test(value);
const stamp = (value: string) => `${formatBusinessTimeCompact(value)}（${businessZone().label}）`;

export function C7PendingAmbassadorsTab({ reloadKey, canWrite, onDecided }: C7PendingTabProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [list, setList] = useState<RobotPage<Row> | "error" | null>(null);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<number | null>(null);
  /** 处理完或翻页后要打开的位置：换来的新列表（不是 after 那份）到了以后打开这一位上的那一条，没有了就关抽屉。 */
  const [advanceTo, setAdvanceTo] = useState<{ index: number; after: typeof list } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setList(await fetchPendingRobotAmbassadorApplications({ pageNum: page, pageSize }));
    } catch {
      setList("error");
    } finally {
      setLoading(false);
    }
  }, [page, pageSize]);
  useEffect(() => { void load(); }, [load, reloadKey]);

  const rows = list && list !== "error" ? list.records : [];
  useEffect(() => {
    if (advanceTo === null || loading || list === advanceTo.after) return;
    setOpenId(rows[advanceTo.index]?.applicationId ?? null);
    setAdvanceTo(null);
  }, [advanceTo, loading, list, rows]);

  const index = rows.findIndex((row) => row.applicationId === openId);
  const current = index >= 0 ? rows[index] : undefined;
  const total = list && list !== "error" ? list.total : rows.length;
  /** 处理成功后（impl-c7cmd 调）：外框重读数量，列表重读，抽屉停在同一位，也就是原来的下一条。 */
  const afterDecided = () => { onDecided(); setAdvanceTo({ index, after: list }); void load(); };

  return (
    <Panel title={TEXT.title} sub={`${TEXT.order} · ${businessZone().label}`} flush>
      {list === "error" ? (
        <BlockState state="error" title={TEXT.failTitle} detail={TEXT.failDetail} onRetry={() => void load()} retrying={loading} />
      ) : list && list.total === 0 && !loading ? (
        <BlockState state="empty" title={TEXT.emptyTitle} detail={TEXT.emptyDetail} />
      ) : (
        <>
          <Table label={TEXT.title}>
            <thead><tr>
              <Th sticky="start">机器人</Th>
              <Th>城市</Th>
              <Th>活动日期</Th>
              <Th align="right">预算</Th>
              <Th>类别</Th>
              <Th>材料</Th>
              <Th>提交时间</Th>
              <Th sticky="end">操作</Th>
            </tr></thead>
            <tbody>
              {list === null ? <TableLoading columns={8} /> : rows.map((row) => (
                <Tr key={row.applicationId} selected={row.applicationId === openId} onOpen={() => setOpenId(row.applicationId)}>
                  <Td sticky="start"><Cell main={row.nickname} sub={<span data-mono="">{row.userNo}</span>} title={row.nickname} /></Td>
                  <Td><Cell main={row.city} title={row.city} /></Td>
                  <Td><Cell num main={row.eventDate} /></Td>
                  <Td align="right"><Cell num main={<><span className={zero(row.budgetUsdt) ? "rd-cat-flow rd-cat-zero" : "rd-cat-flow"}>{amountDisplay(row.budgetUsdt)}</span><span className="rd-weak"> USDT</span></>} /></Td>
                  <Td><Cell main={ambassadorBucketLabel(row.bucket)} /></Td>
                  <Td><Cell main={ambassadorMaterialStateLabel(row.materialState)} /></Td>
                  <Td><ListTime value={row.submittedAt} /></Td>
                  <Td sticky="end"><Button size="sm" onClick={() => setOpenId(row.applicationId)}>{canWrite ? TEXT.handle : TEXT.view}</Button></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          {list !== null && (
            <Pager label={TEXT.title} total={list.total} page={page} pageSize={pageSize} sizes={[10, 20, 50]} loading={loading}
              onPage={setPage} onPageSize={(size) => { setPageSize(size); setPage(1); }} />
          )}
        </>
      )}
      {current && (
        <ApplicationDrawer key={current.applicationId} row={current} position={(page - 1) * pageSize + index + 1} total={total}
          canWrite={canWrite}
          nav={{
            hasPrev: index > 0 || page > 1,
            hasNext: index < rows.length - 1 || page * pageSize < total,
            onPrev: () => { if (index > 0) setOpenId(rows[index - 1].applicationId); else { setAdvanceTo({ index: pageSize - 1, after: list }); setPage(page - 1); } },
            onNext: () => { if (index < rows.length - 1) setOpenId(rows[index + 1].applicationId); else { setAdvanceTo({ index: 0, after: list }); setPage(page + 1); } },
          }}
          onClose={() => setOpenId(null)}
          onRefreshList={() => { onDecided(); void load(); }}
          afterDecided={afterDecided} />
      )}
    </Panel>
  );
}

function ApplicationDrawer({ row, position, total, canWrite, nav, onClose, onRefreshList, afterDecided }: {
  row: Row;
  position: number;
  total: number;
  canWrite: boolean;
  nav: { hasPrev: boolean; hasNext: boolean; onPrev: () => void; onNext: () => void };
  onClose: () => void;
  onRefreshList: () => void;
  afterDecided: (decision: Decide) => void;
}) {
  const [confirm, setConfirm] = useState<{ action: Decide; error?: C7ConfirmError; phase?: C7ConfirmPhase } | null>(null);
  const bucket = ambassadorBucketLabel(row.bucket);
  const material = ambassadorMaterialStateLabel(row.materialState);
  const budget = amountDisplay(row.budgetUsdt);

  const submit = (note: string) => {
    void note;
    // TODO(impl-c7cmd)：confirm.action 是 "approve" 调 approveRobotAmbassadorApplication(row.applicationId, key, { operationNote })，"reject" 调 rejectRobotAmbassadorApplication。
    // 成功：toast.success(action === "approve" ? TEXT.doneApprove : TEXT.doneReject)，setConfirm(null)，afterDecided(action)。
    // ROBOT_PENDING_ALREADY_DECIDED：setConfirm({ action, error: decidedError(action) })。提交中、结果未知走 C7Confirm 的 phase。
  };
  const decidedError = (action: Decide): C7ConfirmError => ({
    tone: "warn",
    final: true,
    title: action === "approve" ? TEXT.decidedApprove : TEXT.decidedReject,
    text: TEXT.decided,
    action: <Button size="sm" onClick={() => { setConfirm(null); onRefreshList(); }}>{TEXT.refreshList}</Button>,
  });
  void decidedError;
  void afterDecided;
  void toast;

  const shared = {
    lead: { label: "预算", value: budget, unit: "USDT" },
    facts: [
      { label: "机器人", value: <C7RobotName nickname={row.nickname} userNo={row.userNo} /> },
      { label: "申请", value: <><span data-mono="">{row.applicationId}</span> · {row.city} · {row.eventDate}</> },
      { label: "类别", value: bucket },
      { label: "材料", value: material },
    ],
    error: confirm?.error,
    phase: confirm?.phase,
    onCancel: () => setConfirm(null),
    onConfirm: submit,
  };

  return (
    <>
      <Drawer open onClose={onClose} icon={BadgeCheck} tone="role-3" title="区域大使申请"
        sub={<>{row.nickname} <span data-mono="">{row.userNo}</span> · 第 {position} / {total} 条</>}
        nav={nav}
        footer={canWrite && (
          <Decision note={TEXT.decideNote}
            danger={<Button variant="danger-outline" onClick={() => setConfirm({ action: "reject" })}>{TEXT.rejectLabel}</Button>}
            others={<Button variant="secondary" onClick={() => setConfirm({ action: "approve" })}>{TEXT.approveLabel}</Button>} />
        )}>
        <JudgmentPoints rows={[
          { label: "机器人", value: `${row.nickname} · 团队等级 ${row.rank}` },
          { label: "活动", value: `${row.city} · ${row.eventDate} · ${bucket}` },
          { label: "预算", value: `${budget} USDT` },
          { label: "材料", value: material },
          ...(canWrite ? [{ label: "两种处理", value: TEXT.outcome }] : []),
        ]} />
        <Fold title="申请详情" summary={<span data-mono="">{row.applicationId}</span>} defaultOpen>
          <Facts>
            <Fact k="申请编号"><span data-mono="">{row.applicationId}</span></Fact>
            <Fact k="城市">{row.city}</Fact>
            <Fact k="活动日期">{row.eventDate}</Fact>
            <Fact k="提交时间">{stamp(row.submittedAt)}</Fact>
          </Facts>
        </Fold>
      </Drawer>
      {confirm?.action === "approve" && <C7Confirm irreversible title={TEXT.approveTitle} impact={TEXT.approveImpact} confirmLabel={TEXT.approveConfirm} {...shared} />}
      {confirm?.action === "reject" && <C7Confirm irreversible title={TEXT.rejectTitle} impact={TEXT.rejectImpact} confirmLabel={TEXT.rejectConfirm} {...shared} />}
    </>
  );
}

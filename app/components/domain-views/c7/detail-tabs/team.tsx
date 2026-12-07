"use client";

/**
 * 机器人详情 ·「团队」页签：画板 08（上级、直推和团队平衡奖励分组、团队树；「给它建下级」用 openCreate({ sponsor })）。
 * 上级用详情里的 sponsor；直推打开时读一次 /team，团队树展开后才读 /team/tree（默认 3 层）。详情刷新时一起重读。
 * 没有修改权限时「改上级」「给它建下级」「分到 A/B 组」整个不显示、直推表不留操作列（OP-124）；writeBlocked 有值时按钮停用、原因常显（OP-126）。
 * 列按 03 ST-01 排：机器人 → 状态 → 团队等级 → 分组 → 操作（画板的顺序和它不同，见报告）。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { BlockState, Button, Cell, Fold, Panel, Select, StatusTag, Table, TableLoading, TableMessage, Td, Th, Tr } from "@/app/components/rd";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { fetchRobotTeam, fetchRobotTeamTree, type RobotStatus, type RobotTeam, type RobotTeamLeg, type RobotTeamTree } from "@/lib/admin/robots-api";
import { useC7Detail } from "../c7-detail-context";
import { c7DetailPath } from "../c7-text";
import { C7LegConfirm, C7SponsorConfirm } from "./team/dialogs";
import { C7_LEG_LABEL, C7_TEAM_TEXT as T } from "./team/text";
import "./team.css";type Direct = RobotTeam["directs"][number];
type Dialog = { kind: "sponsor" } | { kind: "leg"; member: Direct; leg: RobotTeamLeg };
type TreeNode = RobotTeamTree["nodes"][number];

const DEPTHS = [1, 2, 3, 4, 5, 6, 7] as const;

function RobotStatusTag({ status }: { status: RobotStatus }) {
  return status === "ENABLED"
    ? <StatusTag tone="neutral" icon={CircleCheck}>{T.enabled}</StatusTag>
    : <StatusTag tone="warn" icon={TriangleAlert}>{T.disabled}</StatusTag>;
}

/** 后端给的是平铺节点（level、parentUserId）：按上下级排成树的先序，同级保持后端顺序。 */
function treeOrder(nodes: readonly TreeNode[], rootId: number) {
  const children = new Map<number, TreeNode[]>();
  for (const node of nodes) {
    const parent = node.parentUserId ?? rootId;
    children.set(parent, [...(children.get(parent) ?? []), node]);
  }
  const ordered: TreeNode[] = [];
  const walk = (parent: number) => { for (const node of children.get(parent) ?? []) { ordered.push(node); walk(node.userId); } };
  walk(rootId);
  return ordered;
}

function TeamTree({ rootId, refreshKey, summary }: { rootId: number; refreshKey: number; summary: string }) {
  const [open, setOpen] = useState(false);
  const [depth, setDepth] = useState(3);
  const [tree, setTree] = useState<RobotTeamTree | null>(null);
  /** 读取失败时是给运营看的原因（ST-34），没失败是 false。 */
  const [failed, setFailed] = useState<string | false>(false);
  const [loading, setLoading] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const reqSeq = useRef(0);
  const prevQueryKey = useRef("");

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const seq = ++reqSeq.current;
    const queryKey = JSON.stringify([rootId, depth]);
    if (prevQueryKey.current && prevQueryKey.current !== queryKey) {
      setTree(null);
    }
    prevQueryKey.current = queryKey;
    setLoading(true);
    setFailed(false);
    fetchRobotTeamTree(rootId, depth, controller.signal).then((next) => {
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      setTree(next);
      setLoading(false);
    }, (error: unknown) => {
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      setFailed(displayAdminReadError(error));
      setLoading(false);
    });
    return () => controller.abort();
  }, [open, rootId, depth, refreshKey, retryKey]);

  const rows = useMemo(() => tree ? treeOrder(tree.nodes, rootId) : [], [tree, rootId]);
  return (
    <Fold title={T.tree} summary={summary} open={open} onOpenChange={setOpen}>
      <div className="c7-team-tree-tools">
        <span className="c7-team-tree-label" id="c7-team-depth">{T.show}</span>
        <Select aria-label={`${T.tree}${T.show}层数`} value={String(depth)} onChange={(value) => setDepth(Number(value))}
          options={DEPTHS.map((n) => ({ value: String(n), label: T.levels(n) }))} />
      </div>
      {failed && !tree ? (
        <BlockState state="error" title={T.treeFailed} detail={failed} onRetry={() => setRetryKey((key) => key + 1)} retrying={loading} />
      ) : (
        <Table label={T.tree} className="c7-team-tree">
          <thead>
            <tr>
              <Th>{T.colRobot}</Th>
              <Th>{T.colStatus}</Th>
              <Th>{T.colRank}</Th>
              <Th sticky="end">{T.colAction}</Th>
            </tr>
          </thead>
          <tbody>
            {loading && !tree ? <TableLoading columns={4} />
              : rows.length === 0 ? <TableMessage columns={4}>{T.treeEmpty}</TableMessage>
              : rows.map((node) => (
                <Tr key={node.userId}>
                  <Td>
                    <span className="c7-team-node">
                      <span className="c7-team-level">{T.levels(node.level)}</span>
                      <span className="c7-team-node-name" style={{ paddingLeft: `${(node.level - 1) * 24}px` }}>
                        {node.nickname} <span data-mono="" className="rd-weak">{node.userNo}</span>
                      </span>
                    </span>
                  </Td>
                  <Td><RobotStatusTag status={node.status} /></Td>
                  <Td><span className="rd-cat-level">{node.rank}</span></Td>
                  <Td sticky="end"><Link className="rd-btn" data-variant="secondary" data-size="sm" href={c7DetailPath(node.userNo)} prefetch={false} aria-label={`${T.view} ${node.nickname}`}><span className="rd-btn-face">{T.view}</span></Link></Td>
                </Tr>
              ))}
          </tbody>
        </Table>
      )}
    </Fold>
  );
}

export function C7TeamTab() {
  const { detail, loadedAt, canWrite, writeBlocked, reload, recovery, clearRecovery, openCreate } = useC7Detail();
  const [team, setTeam] = useState<RobotTeam | null>(null);
  const [failed, setFailed] = useState<string | false>(false);
  const [loading, setLoading] = useState(true);
  const [retryKey, setRetryKey] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const reqSeq = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const seq = ++reqSeq.current;
    setLoading(true);
    setFailed(false);
    fetchRobotTeam(detail.userId, controller.signal).then((next) => {
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      setTeam(next);
      setLoading(false);
    }, (error: unknown) => {
      if (controller.signal.aborted || seq !== reqSeq.current) return;
      setFailed(displayAdminReadError(error));
      setLoading(false);
    });
    return () => controller.abort();
  }, [detail, retryKey]);

  const sponsor = detail.sponsor;
  const directs = team?.directs ?? [];
  const original = recovery?.original;
  useEffect(() => {
    if (!canWrite || !original) return;
    if (original.kind === "SPONSOR") {
      setDialog({ kind: "sponsor" });
    } else if (original.kind === "F3_LEG") {
      const member = directs.find((item) => item.userId === original.args.body.memberUserId)
        ?? (original.draft as Direct | undefined);
      if (member) setDialog({ kind: "leg", member, leg: original.args.body.leg });
    }
  }, [canWrite, original?.commandKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (next: Dialog) => (event: { currentTarget: HTMLElement }) => {
    if (!canWrite || writeBlocked) return;
    trigger.current = event.currentTarget;
    clearRecovery();
    setDialog(next);
  };
  const close = () => { setDialog(null); clearRecovery(); };
  const refreshTeam = () => setRetryKey((key) => key + 1);
  const shared = { detail, writeBlocked, reload, recovery, returnFocus: () => trigger.current, onClose: close };
  const locked = canWrite && writeBlocked && <span className="c7-team-locked">{writeBlocked}</span>;

  return (
    <div className="c7-team">
      {/* 只读又没有上级时这一块没有可看的、可做的：页头「上级 无」已经说明，不再单放一块。 */}
      {(sponsor || canWrite) && (
      <Panel className="c7-team-sponsor" title={T.sponsor}
        sub={sponsor
          ? <span className="c7-team-sponsor-value">{sponsor.nickname} <span data-mono="" className="rd-weak">{sponsor.userNo}</span></span>
          : <span className="c7-team-sponsor-value rd-weak">{T.none}</span>}
        actions={<>
          {locked}
          {/* 区块的「查看」：标题行右侧、ghost、不带箭头（VS-06）。 */}
          {sponsor && <Link className="rd-btn" data-variant="ghost" data-size="sm" href={c7DetailPath(sponsor.userNo)} prefetch={false} aria-label={`${T.view} ${sponsor.nickname}`}><span className="rd-btn-face">{T.view}</span></Link>}
          {canWrite && <Button size="sm" variant="secondary" disabledReason={writeBlocked} onClick={open({ kind: "sponsor" })}>{T.changeSponsor}</Button>}
        </>} />
      )}

      <Panel title={T.directs} explain={T.directsExplain} sub={team ? T.people(directs.length) : undefined} flush
        actions={canWrite && <Button size="sm" variant="secondary" disabledReason={writeBlocked}
          onClick={() => openCreate({ sponsor: detail })}>{T.createChild}</Button>}>
        {failed && !team ? (
          <BlockState state="error" title={T.readFailed} detail={failed} onRetry={() => setRetryKey((key) => key + 1)} retrying={loading} />
        ) : (
          <Table label={T.directs}>
            <thead>
              <tr>
                <Th>{T.colRobot}</Th>
                <Th>{T.colStatus}</Th>
                <Th>{T.colRank}</Th>
                <Th>{T.colLeg}</Th>
                {canWrite && <Th sticky="end">{T.colAction}</Th>}
              </tr>
            </thead>
            <tbody>
              {loading && !team ? <TableLoading columns={canWrite ? 5 : 4} />
                : directs.length === 0 ? (
                  <TableMessage columns={canWrite ? 5 : 4}>
                    <div className="c7-team-empty">
                      <span>{T.directsEmpty}</span>
                      {canWrite && <span className="rd-weak">{T.directsEmptyHint}</span>}
                    </div>
                  </TableMessage>
                ) : directs.map((member) => (
                  <Tr key={member.userId}>
                    <Td><Cell main={member.nickname} sub={<span data-mono="">{member.userNo}</span>} /></Td>
                    <Td><RobotStatusTag status={member.status} /></Td>
                    <Td><span className="rd-cat-level">{member.rank}</span></Td>
                    <Td>{member.f3Leg ? C7_LEG_LABEL[member.f3Leg] : <span className="rd-weak">{T.ungrouped}</span>}</Td>
                    {canWrite && (
                      <Td sticky="end">
                        {!member.f3Leg && (
                          <span className="c7-team-actions">
                            {(["A", "B"] as const).map((leg) => (
                              <Button key={leg} size="sm" variant="secondary" disabledReason={writeBlocked}
                                onClick={open({ kind: "leg", member, leg })}>{T.assign(C7_LEG_LABEL[leg])}</Button>
                            ))}
                          </span>
                        )}
                      </Td>
                    )}
                  </Tr>
                ))}
            </tbody>
          </Table>
        )}
      </Panel>

      <TeamTree rootId={detail.userId} refreshKey={loadedAt}
        summary={team ? T.treeSummary(team.descendantCount, team.disabledDescendantCount) : failed ? T.countUnknown : T.treeSummary(detail.descendantCount, 0)} />

      {canWrite && dialog?.kind === "sponsor" && <C7SponsorConfirm key={original?.commandKey} {...shared} />}
      {canWrite && dialog?.kind === "leg" && <C7LegConfirm key={original?.commandKey} {...shared} member={dialog.member} leg={dialog.leg} onRefreshTeam={refreshTeam} />}
    </div>
  );
}

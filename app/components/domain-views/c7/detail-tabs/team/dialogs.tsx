"use client";

/**
 * 「团队」页签的写操作（画板 08 ①～④）：分到 A / B 组、改上级（含改成没有上级、没改动）。
 * onConfirm 只到这里为止，发请求、读回、结果未知归 impl-c7cmd（TODO(impl-c7cmd)）；phase、error 由调用方传进来。
 * 分组不能撤销（PRD 第 3 节），按 C7Confirm 的 irreversible。
 */
import { useEffect, useRef, useState } from "react";
import { Change, Field, SearchSelect, type SearchOption } from "@/app/components/rd";
import { fetchRobots, type RobotDetail, type RobotRef, type RobotTeam, type RobotTeamLeg } from "@/lib/admin/robots-api";
import { C7Confirm, C7RobotName, type C7ConfirmError, type C7ConfirmPhase } from "../../c7-confirm";
import { C7_LEG_LABEL, C7_TEAM_TEXT as T } from "./text";

export interface C7TeamDialogResult {
  phase?: C7ConfirmPhase;
  error?: C7ConfirmError;
}

interface DialogProps extends C7TeamDialogResult {
  detail: RobotDetail;
  returnFocus?: () => HTMLElement | null;
  onClose: () => void;
}

type Direct = RobotTeam["directs"][number];

/* ───────── 分到 A / B 组（画板 08 ①） ───────── */

export function C7LegConfirm({ detail, member, leg, phase, error, returnFocus, onClose }: DialogProps & { member: Direct; leg: RobotTeamLeg }) {
  const label = C7_LEG_LABEL[leg];
  return (
    <C7Confirm title={T.legTitle(member.nickname, label)} irreversible impact={T.legImpact(label)}
      facts={[
        { label: T.sponsor, value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> },
        { label: T.direct, value: <C7RobotName nickname={member.nickname} userNo={member.userNo} /> },
        { label: T.colLeg, value: <Change from={T.ungrouped} to={label} /> },
      ]}
      confirmLabel={T.legConfirm(label)} phase={phase} error={error} returnFocus={returnFocus} onCancel={onClose}
      onConfirm={(note) => {
        // TODO(impl-c7cmd): assignRobotTeamLeg(detail.userId, { memberUserId: member.userId, leg, operationNote: note }, key)，成功后重读团队。
        // ROBOT_F3_LEG_ASSIGNED（别人先分了）按「刚被别人处理过」写 warn + final。
        void note;
      }} />
  );
}

/* ───────── 改上级（画板 08 ②③④） ───────── */

const NONE = "none";
const refText = (ref: RobotRef) => `${ref.nickname} · ${ref.userNo}`;

export function C7SponsorConfirm({ detail, phase, error, returnFocus, onClose }: DialogProps) {
  const current = detail.sponsor;
  // 选项类默认选当前值（OP-19）：打开时框里就是现在的上级，没有上级时是「不要上级」。
  const [picked, setPicked] = useState<RobotRef | typeof NONE | null>(current ?? NONE);
  const [text, setText] = useState(current ? refText(current) : T.noSponsorOption);
  const [found, setFound] = useState<RobotRef[]>([]);
  const [foundFor, setFoundFor] = useState<string | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const [searchKey, setSearchKey] = useState(0);
  const retryRef = useRef(false);
  const pickedText = picked === NONE ? T.noSponsorOption : picked ? refText(picked) : null;
  const settled = pickedText === text;
  const keyword = settled ? "" : text.trim();

  useEffect(() => {
    if (!keyword) {
      retryRef.current = false;
      setFound([]);
      setFoundFor(null);
      setSearchFailed(false);
      return;
    }
    const controller = new AbortController();
    const immediate = retryRef.current;
    retryRef.current = false;
    setSearchFailed(false);
    const queryText = text;
    const timer = window.setTimeout(() => {
      fetchRobots({ keyword, pageNum: 1, pageSize: 10 }, controller.signal).then((page) => {
        if (controller.signal.aborted) return;
        setFound(page.records.filter((row) => row.userId !== detail.userId).map(({ userId, userNo, nickname }) => ({ userId, userNo, nickname })));
        setFoundFor(queryText);
      }, () => {
        if (controller.signal.aborted) return;
        setSearchFailed(true);
        setFoundFor(queryText);
      });
    }, immediate ? 0 : 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [keyword, searchKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const noneOption: SearchOption = { value: NONE, label: T.noSponsorOption };
  const list: SearchOption[] = [noneOption, ...(settled
    ? picked && picked !== NONE ? [{ value: String(picked.userId), label: picked.nickname, extra: picked.userNo }] : []
    : found.map((ref) => ({ value: String(ref.userId), label: ref.nickname, extra: ref.userNo })))];

  const next = settled ? picked : null;
  const nextId = next === NONE ? null : next?.userId;
  const same = next !== null && (nextId ?? null) === (current?.userId ?? null);
  const impact = next === null || same ? (current ? T.sponsorImpactSame : T.sponsorImpactFirst)
    : next === NONE ? T.sponsorImpactNone : current ? T.sponsorImpact : T.sponsorImpactFirst;
  const from = current ? current.nickname : T.none;
  const to = next === NONE ? T.none : next ? next.nickname : null;

  return (
    <C7Confirm adjust title={T.sponsorTitle(detail.nickname)} impact={impact}
      facts={[
        { label: T.robot, value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> },
        { label: T.sponsor, value: to !== null && !same ? <Change from={from} to={to} /> : from },
      ]}
      confirmLabel={T.sponsorConfirm} blockedReason={next === null ? T.pickFirst : same ? T.sameSponsor : undefined}
      phase={phase} error={error} returnFocus={returnFocus} onCancel={onClose}
      onConfirm={(note) => {
        // TODO(impl-c7cmd): updateRobotSponsor(detail.userId, { sponsorUserId: nextId ?? null, operationNote: note }, key)，成功后 reload() 并重读团队。
        // ROBOT_SPONSOR_CYCLE（选了自己的下级）、ROBOT_SPONSOR_NOT_ROBOT 写回 error，框里的选择保留。
        void note;
      }}>
      <Field label={T.newSponsor} required help={T.newSponsorHelp}>
        {(control) => (
          <SearchSelect {...control} aria-label={T.newSponsor} aria-required placeholder={T.searchPlaceholder} value={text}
            onChange={(value) => { setText(value); if (value !== pickedText) setPicked(null); setSearchFailed(false); }}
            options={list} selected={picked === NONE ? NONE : picked ? String(picked.userId) : undefined}
            optionsFor={settled || !keyword ? text : foundFor} empty={T.searchEmpty}
            error={searchFailed ? T.searchFailed : undefined} onRetry={() => { retryRef.current = true; setFoundFor(null); setSearchFailed(false); setSearchKey((key) => key + 1); }}
            onSelect={(value) => {
              if (value === NONE) { setPicked(NONE); setText(T.noSponsorOption); return; }
              const ref = (settled && picked && picked !== NONE ? [picked] : found).find((item) => String(item.userId) === value);
              if (ref) { setPicked(ref); setText(refText(ref)); }
            }} />
        )}
      </Field>
    </C7Confirm>
  );
}

"use client";

/**
 * 「团队」页签的写操作（画板 08 ①～④）：分到 A / B 组、改上级（含改成没有上级、没改动）。
 * 分组不能撤销（PRD 第 3 节），按 C7Confirm 的 irreversible。
 */
import { useEffect, useRef, useState } from "react";
import { Button, Change, Field, SearchSelect, type SearchOption } from "@/app/components/rd";
import { formatAdminApiError } from "@/lib/admin/error-messages";
import { fetchRobots, robotReceiptScope, type RobotDetail, type RobotRef, type RobotTeam, type RobotTeamLeg } from "@/lib/admin/robots-api";
import { toast } from "@/lib/store/ui";
import { c7CommandError, useC7CommandDialog, type C7Reopen } from "../../c7-command";
import { C7Confirm, C7RobotName } from "../../c7-confirm";
import type { C7DetailReloadOptions } from "../../c7-detail-context";
import { C7_LEG_LABEL, C7_TEAM_TEXT as T } from "./text";

interface DialogProps {
  detail: RobotDetail;
  writeBlocked?: string;
  reload: (options?: C7DetailReloadOptions) => Promise<boolean>;
  recovery?: C7Reopen;
  returnFocus?: () => HTMLElement | null;
  onClose: () => void;
}

type Direct = RobotTeam["directs"][number];

/* ───────── 分到 A / B 组（画板 08 ①） ───────── */

export function C7LegConfirm({ detail, member, leg, writeBlocked, reload, onRefreshTeam, recovery, returnFocus, onClose }: DialogProps & {
  member: Direct;
  leg: RobotTeamLeg;
  onRefreshTeam: () => void;
}) {
  const command = useC7CommandDialog(onClose);
  const label = C7_LEG_LABEL[leg];
  const initialNote = recovery?.original.kind === "F3_LEG" ? recovery.original.args.body.operationNote : undefined;
  return (
    <C7Confirm title={T.legTitle(member.nickname, label)} irreversible impact={T.legImpact(label)}
      facts={[
        { label: T.sponsor, value: <C7RobotName nickname={detail.nickname} userNo={detail.userNo} /> },
        { label: T.direct, plain: true, value: <C7RobotName nickname={member.nickname} userNo={member.userNo} /> },
        { label: T.colLeg, value: <Change from={T.ungrouped} to={label} /> },
      ]}
      confirmLabel={T.legConfirm(label)} blockedReason={writeBlocked} phase={command.phase} error={command.error}
      initialNote={initialNote} returnFocus={returnFocus} onCancel={onClose}
      onConfirm={(note) => {
        void command.submit<"F3_LEG">({
          kind: "F3_LEG",
          scope: robotReceiptScope("F3_LEG", detail.userId),
          args: { userId: detail.userId, body: { memberUserId: member.userId, leg, operationNote: note } },
          targets: [{ userId: detail.userId, userNo: detail.userNo, nickname: detail.nickname }],
          origin: { page: "detail", tab: "team" },
          object: T.legTitle(member.nickname, label),
          draft: member,
        }, {
          title: "没有分组",
          writeBlocked,
          onSuccess: () => {
            onClose();
            toast.success(`已分到 ${label}`);
            void reload().then((ok) => { if (!ok) onRefreshTeam(); });
          },
          onRejected: (code, text) => {
            if (code === "ROBOT_F3_LEG_ASSIGNED") {
              return {
                tone: "warn",
                final: true,
                title: "没有分组",
                text: text ?? formatAdminApiError(code, "", "write"),
                action: <Button size="sm" onClick={() => { onClose(); onRefreshTeam(); }}>刷新列表</Button>,
              };
            }
            return c7CommandError(code, "没有分组", text);
          },
        });
      }} />
  );
}

/* ───────── 改上级（画板 08 ②③④） ───────── */

const NONE = "none";
const refText = (ref: RobotRef) => `${ref.nickname} · ${ref.userNo}`;

function initialSponsorPick(detail: RobotDetail, recovery?: C7Reopen): RobotRef | typeof NONE {
  if (recovery?.original.kind === "SPONSOR") {
    if (recovery.original.args.body.sponsorUserId === null) return NONE;
    const saved = recovery.original.draft as RobotRef | null | undefined;
    if (saved && saved.userId === recovery.original.args.body.sponsorUserId) return saved;
  }
  return detail.sponsor ?? NONE;
}

export function C7SponsorConfirm({ detail, writeBlocked, reload, recovery, returnFocus, onClose }: DialogProps) {
  const command = useC7CommandDialog(onClose);
  const current = detail.sponsor;
  // 选项类默认选当前值（OP-19）：打开时框里就是现在的上级，没有上级时是「不要上级」。
  const [picked, setPicked] = useState<RobotRef | typeof NONE | null>(() => initialSponsorPick(detail, recovery));
  const [text, setText] = useState(() => {
    const start = initialSponsorPick(detail, recovery);
    return start === NONE ? T.noSponsorOption : refText(start);
  });
  const [found, setFound] = useState<RobotRef[]>([]);
  const [foundFor, setFoundFor] = useState<string | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const [searchKey, setSearchKey] = useState(0);
  const retryRef = useRef(false);
  const pickedText = picked === NONE ? T.noSponsorOption : picked ? refText(picked) : null;
  const settled = pickedText === text;
  const keyword = settled ? "" : text.trim();
  const initialNote = recovery?.original.kind === "SPONSOR" ? recovery.original.args.body.operationNote : undefined;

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
      confirmLabel={T.sponsorConfirm} blockedReason={writeBlocked ?? (next === null ? T.pickFirst : same ? T.sameSponsor : undefined)}
      phase={command.phase} error={command.error} initialNote={initialNote} returnFocus={returnFocus} onCancel={onClose}
      onConfirm={(note) => {
        if (next === null || same) return;
        void command.submit<"SPONSOR">({
          kind: "SPONSOR",
          scope: robotReceiptScope("SPONSOR", detail.userId),
          args: { userId: detail.userId, body: { sponsorUserId: nextId ?? null, operationNote: note } },
          targets: [{ userId: detail.userId, userNo: detail.userNo, nickname: detail.nickname }],
          origin: { page: "detail", tab: "team" },
          object: T.changeSponsor,
          draft: next === NONE ? null : next,
        }, {
          title: "没有改上级",
          writeBlocked,
          onSuccess: () => {
            onClose();
            toast.success("已改上级");
            void reload();
          },
          onRejected: (code, text) => c7CommandError(code, "没有改上级", text),
        });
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

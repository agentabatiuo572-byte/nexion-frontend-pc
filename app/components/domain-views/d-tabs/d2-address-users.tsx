"use client";

/**
 * D2「按提现地址查用户」抽屉（B217）：输完整地址，看这个地址关联了几个用户，分现在绑定、以前绑定、提现过。
 * 地址只在抽屉里，不写进网址（ST-24）；改了输入就清掉上次的结果（ST-18、ST-29）；迟到的响应丢掉（ST-27）。
 */
import Link from "next/link";
import { useRef, useState } from "react";
import { Search, Users } from "lucide-react";
import { BlockState, Button, Drawer, Explain, FilterBar, FilterField, Input, JudgmentPoints, Pager, StatusTag, type JudgmentRow } from "@/app/components/rd";
import { AdvisorName, AdvisorNone } from "@/app/components/support-advisor-view";
import { businessZone, formatBusinessTimeCompact, parseBusinessTime } from "@/lib/admin/business-time";
import { DRequestError } from "@/lib/admin/d-client";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { LongValue } from "./d1-shared";
import { D1UserCell } from "./d1-user";
import { scopeCountText, type SupportScope } from "../advisor-scope";
import "./d2-address-users.css";

/** 回包形状照 B217 第 4 条。 */
export type AddressRelationType = "CURRENT" | "PREVIOUS" | "WITHDRAWN";
export interface AddressRelation { type: AddressRelationType; network: string; at: string; effectiveAt?: string | null }
export interface AddressUserRecord {
  userId: number; userNo: string; nickname: string | null; avatarRef: string | null;
  supportAdvisorName: string | null; supportAdvisorAccount: string | null;
  relations: AddressRelation[]; withdrawalCount: number; paidWithdrawalCount: number; lastWithdrawalAt: string | null;
}
export interface AddressUsersPage {
  address: string; networks: string[]; userCount: number; counts: { current: number; previous: number; withdrawn: number };
  records: AddressUserRecord[]; total: number; pageNum: number; pageSize: number;
}

/**
 * LOGIC-PLACEHOLDER(advscope): 接 B217 GET /api/admin/finance/withdrawals/address-users?address=&pageNum=&pageSize=
 * （要 finance_d2_read；代理路由 app/api/admin/finance/[...path]/route.ts 要放行这条 GET；回包按上面的类型校验一次）。
 * 422 WITHDRAWAL_ADDRESS_INVALID 抛 DRequestError，页面按「格式不对」显示；其余失败按读取失败。
 * 现在后端还没有这个接口，固定按读取失败（B217「前端状态」）。
 */
async function fetchAddressUsers(address: string, pageNum: number, pageSize: number): Promise<AddressUsersPage> {
  void address; void pageNum; void pageSize;
  throw new Error("暂时查不了，请稍后重试");
}

const PAGE_SIZES = [20, 50] as const;
const EVM = /^0x[0-9a-fA-F]{40}$/;
const TRON = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const FORMAT_ISSUE = "地址格式不对：要填完整的 BEP20、ERC20 地址（0x 开头，共 42 位）或 TRC20 地址（T 开头，共 34 位）。";

/** 只认完整地址，不做模糊查（B217 第 2 条）。 */
const addressValid = (value: string) => EVM.test(value) || TRON.test(value);
const shortTime = (value?: string | null) => (value ? formatBusinessTimeCompact(value, "时间待核验") : "—");

type Lookup =
  | { state: "idle" }
  | { state: "loading"; address: string }
  | { state: "failed"; address: string; reason: string }
  | { state: "done"; page: AddressUsersPage };

function RelationLine({ relation }: { relation: AddressRelation }) {
  const pendingSwitch = relation.type === "CURRENT" && !!relation.effectiveAt && parseBusinessTime(relation.effectiveAt) > Date.now();
  if (relation.type === "CURRENT") return <span className="d2-addr-rel">
    <StatusTag tone="neutral">现在绑定</StatusTag><span>{relation.network} · {shortTime(relation.at)}</span>
    {pendingSwitch && <StatusTag tone="progress">换绑生效中 · {shortTime(relation.effectiveAt)} 生效</StatusTag>}
  </span>;
  return <span className="d2-addr-rel"><StatusTag tone="neutral">以前绑定</StatusTag><span>{relation.network} · {shortTime(relation.at)}</span></span>;
}

export function D2AddressUsers({ open, onClose, scope, canReadUserDetail, onFilterUser }: {
  open: boolean; onClose: () => void; scope: SupportScope | null; canReadUserDetail: boolean; onFilterUser: (userNo: string) => void;
}) {
  const [input, setInput] = useState("");
  const [issue, setIssue] = useState(false);
  const [lookup, setLookup] = useState<Lookup>({ state: "idle" });
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const seq = useRef(0);

  const run = async (address: string, pageNum: number, size = pageSize) => {
    const current = ++seq.current;
    setLookup({ state: "loading", address });
    try {
      const page = await fetchAddressUsers(address, pageNum, size);
      if (current === seq.current) setLookup({ state: "done", page });
    } catch (failure) {
      if (current !== seq.current) return;
      if (failure instanceof DRequestError && failure.reasonCode === "WITHDRAWAL_ADDRESS_INVALID") { setIssue(true); setLookup({ state: "idle" }); return; }
      setLookup({ state: "failed", address, reason: displayAdminReadError(failure) });
    }
  };
  const submit = () => {
    const address = input.trim();
    if (!addressValid(address)) { setIssue(true); return; }
    setIssue(false);
    void run(address, 1);
  };
  const change = (value: string) => {
    setInput(value);
    setIssue(false);
    // 输入一变就清掉上次的结果，不能对着旧地址的名单看（ST-18）。
    if (lookup.state !== "idle" && value.trim() !== (lookup.state === "done" ? lookup.page.address : lookup.address)) { seq.current += 1; setLookup({ state: "idle" }); }
  };

  const page = lookup.state === "done" ? lookup.page : null;
  const scopeRow: JudgmentRow[] = scope ? [{ label: "范围", value: scopeCountText(scope) }] : [];
  const zone = businessZone().label;

  return <Drawer open={open} onClose={onClose} title="按提现地址查用户" icon={Search} tone="role-3"
    explain="看一个提现地址关联了几个用户，用来发现几个账号共用同一个地址。">
    <FilterBar onSubmit={submit} querying={lookup.state === "loading"}
      notice={issue ? `${FORMAT_ISSUE}这次没有查询。` : undefined}>
      <FilterField grow><Input aria-label="提现地址" aria-invalid={issue || undefined} data-mono="" spellCheck={false} autoComplete="off"
        placeholder="完整的 BEP20、ERC20 或 TRC20 地址" value={input} onChange={(event) => change(event.target.value)} /></FilterField>
    </FilterBar>

    {lookup.state === "idle" ? <BlockState state="empty" title="输入完整地址后点「查询」" />
      : lookup.state === "loading" ? <BlockState state="loading" title="正在加载…" />
        : lookup.state === "failed" ? <BlockState state="error" title="关联用户加载失败" detail={lookup.reason} onRetry={() => void run(lookup.address, 1)} />
          : page && page.userCount === 0 ? <BlockState state="empty" title="没有关联的用户"
            detail={`没有用户现在绑定、以前绑定或向这个地址提现过${scope ? `（${scopeCountText(scope)}）` : ""}。`} />
            : page && <>
              <JudgmentPoints title={`查询结果 · 时间均为${zone}`} rows={[
                { label: <>关联用户<Explain label="关联用户怎么算" content="一个用户有几种关系也只算一次。BEP20 和 ERC20 的同一个地址是同一个钱包，两条网络合起来算，不分大小写；TRC20 地址区分大小写。" /></>,
                  icon: Users, tone: "users", value: `${page.userCount} 人`,
                  reason: `现在绑定 ${page.counts.current} 人 · 以前绑定 ${page.counts.previous} 人 · 提现过 ${page.counts.withdrawn} 人` },
                { label: "地址", value: <LongValue value={page.address} kind="address" label="地址" />, reason: page.networks.join("、") || undefined },
                ...scopeRow,
              ]} />
              <ul className="d2-addr-list" aria-label="关联用户">
                {page.records.map((record) => {
                  const withdrawn = record.relations.some((relation) => relation.type === "WITHDRAWN");
                  return <li key={record.userId} className="d2-addr-item">
                    <div className="d2-addr-who">
                      <D1UserCell row={{ userId: record.userId, userNo: record.userNo, nickname: record.nickname, avatarRef: record.avatarRef }}
                        href={canReadUserDetail ? `/users/search/${encodeURIComponent(record.userNo)}` : undefined} />
                      <span className="d2-addr-advisor">{record.supportAdvisorName
                        ? <><span className="d2-addr-label">专属客服</span><AdvisorName name={record.supportAdvisorName} account={record.supportAdvisorAccount} /></>
                        : <AdvisorNone />}</span>
                    </div>
                    <div className="d2-addr-rels">
                      {record.relations.filter((relation) => relation.type !== "WITHDRAWN").map((relation, index) => <RelationLine key={index} relation={relation} />)}
                      {withdrawn && <span className="d2-addr-rel"><StatusTag tone="neutral">提现过</StatusTag>
                        <span>{record.withdrawalCount} 笔，成功 {record.paidWithdrawalCount} 笔 · 最近 {shortTime(record.lastWithdrawalAt)}</span></span>}
                    </div>
                    <div className="d2-addr-actions">
                      <Button size="sm" variant="ghost" onClick={() => onFilterUser(record.userNo)}>只看这个用户的提现</Button>
                      {canReadUserDetail && <Link className="rd-link" href={`/users/search/${encodeURIComponent(record.userNo)}`} prefetch={false}>查看用户详情</Link>}
                    </div>
                  </li>;
                })}
              </ul>
              {page.total > 0 && <Pager label="关联用户" sizeLabel="关联用户" total={page.total} page={page.pageNum} pageSize={pageSize} sizes={PAGE_SIZES}
                onPage={(next) => void run(page.address, next)} onPageSize={(size) => { setPageSize(size); void run(page.address, 1, size); }} />}
            </>}
  </Drawer>;
}


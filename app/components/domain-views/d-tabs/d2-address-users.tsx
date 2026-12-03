"use client";

/**
 * D2「按提现地址查用户」抽屉（B217）：输完整地址，看这个地址关联了几个用户，分现在绑定、以前绑定、提现过。
 * 地址只在抽屉里，不写进网址（ST-24）；改了输入就清掉上次的结果（ST-18、ST-29）；迟到的响应丢掉（ST-27）。
 */
import { useRef, useState } from "react";
import { Search, Users } from "lucide-react";
import { BlockState, Button, Cell, Drawer, FilterBar, FilterField, Input, KeyValues, Pager, Stat, StatBand, StatusTag, Table, Td, Th, Tr } from "@/app/components/rd";
import { businessZone, formatBusinessTimeCompact, parseBusinessTime } from "@/lib/admin/business-time";
import { DRequestError } from "@/lib/admin/d-client";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { LongValue } from "./d1-shared";
import { D1AdvisorCell, D1AdvisorTh, D1UserCell } from "./d1-user";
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

/** 绑定一格两行（PG-43）：第一行是关系标签，第二行网络和时间；换绑还没生效的也算现在绑定，写生效时间（B217 第 3 条）。 */
function BindingCell({ relations }: { relations: readonly AddressRelation[] }) {
  const current = relations.find((relation) => relation.type === "CURRENT");
  const previous = relations.find((relation) => relation.type === "PREVIOUS");
  if (!current && !previous) return <Cell main={<span className="rd-note">没绑定过</span>} />;
  const pending = !!current?.effectiveAt && parseBusinessTime(current.effectiveAt) > Date.now();
  const shown = current ?? previous!;
  return <Cell
    main={<span className="d2-addr-tags">
      {current && <StatusTag tone="neutral">现在绑定</StatusTag>}
      {pending && <StatusTag tone="progress">换绑生效中</StatusTag>}
      {previous && <StatusTag tone="neutral">以前绑定</StatusTag>}
    </span>}
    sub={pending ? `${shown.network} · ${shortTime(current!.effectiveAt)} 生效` : `${shown.network} · ${shortTime(shown.at)}`} />;
}

export function D2AddressUsers({ open, onClose, scope, canReadUserDetail, onFilterUser }: {
  open: boolean; onClose: () => void; scope: SupportScope | null; canReadUserDetail: boolean; onFilterUser: (userNo: string) => void;
}) {
  const [input, setInput] = useState("");
  const [issue, setIssue] = useState<"empty" | "format" | null>(null);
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
      if (failure instanceof DRequestError && failure.reasonCode === "WITHDRAWAL_ADDRESS_INVALID") { setIssue("format"); setLookup({ state: "idle" }); return; }
      setLookup({ state: "failed", address, reason: displayAdminReadError(failure) });
    }
  };
  const submit = () => {
    const address = input.trim();
    if (!address) { setIssue("empty"); return; }
    if (!addressValid(address)) { setIssue("format"); return; }
    setIssue(null);
    void run(address, 1);
  };
  const change = (value: string) => {
    setInput(value);
    setIssue(null);
    // 输入一变就清掉上次的结果，不能对着旧地址的名单看（ST-18）。
    if (lookup.state !== "idle" && value.trim() !== (lookup.state === "done" ? lookup.page.address : lookup.address)) { seq.current += 1; setLookup({ state: "idle" }); }
  };

  const page = lookup.state === "done" ? lookup.page : null;
  const zone = businessZone().label;

  return <Drawer wide open={open} onClose={onClose} title="按提现地址查用户" icon={Search} tone="role-3"
    explain="看一个提现地址关联了几个用户，用来发现几个账号共用同一个地址。">
    <FilterBar onSubmit={submit} querying={lookup.state === "loading"}
      notice={issue === "empty" ? "先输入完整地址。这次没有查询。" : issue === "format" ? `${FORMAT_ISSUE}这次没有查询。` : undefined}>
      <FilterField grow><Input aria-label="提现地址" aria-invalid={issue ? true : undefined} data-mono="" spellCheck={false} autoComplete="off"
        placeholder="完整的 BEP20、ERC20 或 TRC20 地址" value={input} onChange={(event) => change(event.target.value)} /></FilterField>
    </FilterBar>

    {lookup.state === "idle" ? <BlockState state="empty" title="输入完整地址后点「查询」" />
      : lookup.state === "loading" ? <BlockState state="loading" title="正在加载…" />
        : lookup.state === "failed" ? <BlockState state="error" title="关联用户加载失败" detail={lookup.reason} onRetry={() => void run(lookup.address, 1)} />
          : page && page.userCount === 0 ? <BlockState state="empty" title="没有关联的用户"
            detail={`没有用户现在绑定、以前绑定或向这个地址提现过${scope ? `（${scopeCountText(scope)}）` : ""}。`} />
            : page && <div className="rd-stack">
              <KeyValues rows={[
                { key: "address", label: "地址", value: <LongValue value={page.address} kind="address" label="地址" />, sub: page.networks.join("、") || undefined },
                ...(scope ? [{ key: "scope", label: "范围", value: scopeCountText(scope) }] : []),
              ]} />
              <StatBand label="关联用户" fit>
                <Stat lead tone="role-3" icon={Users} label="关联用户" value={page.userCount} unit="人"
                  explain="一个用户有几种关系也只算一次。BEP20 和 ERC20 的同一个地址是同一个钱包，两条网络合起来算，不分大小写；TRC20 地址区分大小写。" />
                <Stat label="现在绑定" value={page.counts.current} unit="人" explain="换绑后还没到生效时间的也算现在绑定。" />
                <Stat label="以前绑定" value={page.counts.previous} unit="人" />
                <Stat label="提现过" value={page.counts.withdrawn} unit="人" explain="向这个地址提交过提现的用户，任何状态都算。" />
              </StatBand>
              <Table label="关联用户">
                <thead><tr>
                  <Th sticky="start">用户</Th>
                  <D1AdvisorTh account />
                  <Th>绑定（{zone}）</Th>
                  <Th>提现</Th>
                  <Th sticky="end" align="right">操作</Th>
                </tr></thead>
                <tbody>
                  {page.records.map((record) => <Tr key={record.userId}>
                    <Td sticky="start"><D1UserCell row={{ userId: record.userId, userNo: record.userNo, nickname: record.nickname, avatarRef: record.avatarRef }}
                      href={canReadUserDetail ? `/users/search/${encodeURIComponent(record.userNo)}` : undefined} /></Td>
                    <Td className="d1-col-advisor"><D1AdvisorCell name={record.supportAdvisorName} account={record.supportAdvisorAccount} /></Td>
                    <Td><BindingCell relations={record.relations} /></Td>
                    <Td>{record.withdrawalCount > 0
                      ? <Cell main={`${record.withdrawalCount} 笔，成功 ${record.paidWithdrawalCount} 笔`} sub={`最近 ${shortTime(record.lastWithdrawalAt)}`} />
                      : <Cell main={<span className="rd-note">没提现过</span>} />}</Td>
                    <Td sticky="end" align="right"><Button size="sm" variant="ghost" onClick={() => onFilterUser(record.userNo)}>只看这个用户的提现</Button></Td>
                  </Tr>)}
                </tbody>
              </Table>
              {page.total > 0 && <Pager label="关联用户" total={page.total} page={page.pageNum} pageSize={pageSize} sizes={PAGE_SIZES}
                onPage={(next) => void run(page.address, next)} onPageSize={(size) => { setPageSize(size); void run(page.address, 1, size); }} />}
            </div>}
  </Drawer>;
}

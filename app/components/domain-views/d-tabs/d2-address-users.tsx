"use client";

/**
 * D2「按提现地址查用户」抽屉（B217）：输完整地址，看这个地址关联了几个用户，分现在绑定、以前绑定、提现过。
 * 地址只在抽屉里，不写进网址（ST-24）；改了输入就清掉上次的结果（ST-18、ST-29）；迟到的响应丢掉（ST-27）。
 */
import { useEffect, useRef, useState } from "react";
import { Search, Users } from "lucide-react";
import { BlockState, Button, Cell, Drawer, FilterBar, FilterField, Input, KeyValues, ListTime, Pager, Stat, StatBand, StatusTag, Table, Td, Th, Tr } from "@/app/components/rd";
import { businessZone, parseBusinessTime } from "@/lib/admin/business-time";
import { DRequestError, fetchD2WithdrawalAddressUsers } from "@/lib/admin/d-client";
import { validateWithdrawalAddress, type WithdrawalAddressRelation, type WithdrawalAddressUsersPage } from "@/lib/admin/withdrawal-address";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { LongValue } from "./d1-shared";
import { D1AdvisorCell, D1AdvisorTh, D1UserCell } from "./d1-user";
import { scopeCountText, type SupportScope } from "../advisor-scope";
import "./d2-address-users.css";

const PAGE_SIZES = [20, 50] as const;
const FORMAT_ISSUE = "地址格式不对：要填完整的 BEP20、ERC20 地址（0x 开头，共 42 位）或 TRC20 地址（T 开头，共 34 位）。";
// UI-TODO(advscope): 暂未开通状态的样子和文字
const LOOKUP_UNAVAILABLE = "按提现地址查用户暂未开通。";

type Lookup =
  | { state: "idle" }
  | { state: "unavailable" }
  | { state: "loading"; previousPage?: WithdrawalAddressUsersPage }
  | { state: "failed"; address: string; pageNum: number; pageSize: number; reason: string }
  | { state: "done"; page: WithdrawalAddressUsersPage };

function addressBindings(relations: readonly WithdrawalAddressRelation[]) {
  const now = Date.now();
  const currentBindings = relations.filter((relation) => relation.type === "CURRENT").map((relation) => ({
    ...relation,
    pending: !!relation.effectiveAt && parseBusinessTime(relation.effectiveAt) > now,
  }));
  const previousBindings = relations.filter((relation) => relation.type === "PREVIOUS");
  return { currentBindings, previousBindings };
}

/** 绑定一格两行（DP-13、CP-35）：这里仍显示原摘要，逐网络数据由 addressBindings 保留。 */
function BindingCell({ currentBindings: [current], previousBindings: [previous] }: ReturnType<typeof addressBindings>) {
  if (!current && !previous) return <Cell main={<span className="rd-note">没绑定过</span>} />;
  const pending = current?.pending;
  const shown = current ?? previous!;
  return <Cell
    main={<span className="d2-addr-tags">
      {current && <StatusTag tone="neutral">现在绑定</StatusTag>}
      {pending && <StatusTag tone="progress">换绑生效中</StatusTag>}
      {previous && <StatusTag tone="neutral">以前绑定</StatusTag>}
    </span>}
    // 列表里的时间用短写法，今年不写年份，悬停看完整时间（TX-26）。
    sub={pending ? <>{shown.network} · <ListTime value={current!.effectiveAt} /> 生效</> : <>{shown.network} · <ListTime value={shown.at} /></>} />;
}

export function D2AddressUsers({ open, onClose, scope, canReadUserDetail, onFilterUser }: {
  open: boolean; onClose: () => void; scope: SupportScope | null; canReadUserDetail: boolean; onFilterUser: (userId: string) => void;
}) {
  const [input, setInput] = useState("");
  const [issue, setIssue] = useState<"empty" | "format" | null>(null);
  const [lookup, setLookup] = useState<Lookup>({ state: "idle" });
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const seq = useRef(0);
  useEffect(() => () => { seq.current += 1; }, []);

  const run = async (address: string, pageNum: number, size = pageSize, previousPage?: WithdrawalAddressUsersPage) => {
    if (lookup.state === "unavailable") return;
    const current = ++seq.current;
    setLookup({ state: "loading", previousPage });
    try {
      const page = await fetchD2WithdrawalAddressUsers({ address, pageNum, pageSize: size });
      if (current !== seq.current) return;
      const lastPage = Math.max(1, Math.ceil(page.total / page.pageSize));
      if (page.pageNum > lastPage) { void run(address, lastPage, size, previousPage); return; }
      setLookup({ state: "done", page });
    } catch (failure) {
      // 未开通是接口状态，即使地址已经改过，本页也停止反查。
      if (failure instanceof DRequestError
          && (failure.status === 404 || (failure.status === 403 && failure.reasonCode === "ADMIN_RBAC_RULE_MISSING"))) {
        seq.current += 1;
        setLookup({ state: "unavailable" });
        return;
      }
      if (current !== seq.current) return;
      if (failure instanceof DRequestError && failure.status === 422 && failure.reasonCode === "WITHDRAWAL_ADDRESS_INVALID") {
        setIssue("format");
        setLookup({ state: "idle" });
        return;
      }
      setLookup({ state: "failed", address, pageNum, pageSize: size, reason: displayAdminReadError(failure) });
    }
  };
  const submit = () => {
    const address = validateWithdrawalAddress(input);
    if (!address.ok) { setIssue(address.reason === "ADDRESS_REQUIRED" ? "empty" : "format"); return; }
    setIssue(null);
    void run(address.address, 1);
  };
  const change = (value: string) => {
    setInput(value);
    setIssue(null);
    // 输入一变就清掉上次的结果，不能对着旧地址的名单看（ST-18）。
    if (lookup.state !== "idle" && lookup.state !== "unavailable" && value !== input) { seq.current += 1; setLookup({ state: "idle" }); }
  };

  const loading = lookup.state === "loading";
  const page = lookup.state === "done" ? lookup.page : lookup.state === "loading" ? lookup.previousPage : undefined;
  const zone = businessZone().label;

  return <Drawer wide open={open} onClose={onClose} title="按提现地址查用户" icon={Search} tone="role-3"
    explain="看一个提现地址关联了几个用户，用来发现几个账号共用同一个地址。">
    <FilterBar onSubmit={submit} querying={loading || lookup.state === "unavailable"}
      notice={issue === "empty" ? "先输入完整地址。这次没有查询。" : issue === "format" ? `${FORMAT_ISSUE}这次没有查询。` : undefined}>
      <FilterField grow><Input aria-label="提现地址" aria-invalid={issue ? true : undefined} data-mono="" spellCheck={false} autoComplete="off"
        placeholder="完整的 BEP20、ERC20 或 TRC20 地址" value={input} onChange={(event) => change(event.target.value)} /></FilterField>
    </FilterBar>

    {lookup.state === "idle" ? <BlockState state="empty" title="输入完整地址后点「查询」" />
      : loading && !page ? <BlockState state="loading" title="正在加载…" />
        : lookup.state === "failed" || lookup.state === "unavailable" ? <BlockState state="error" title="关联用户加载失败"
          detail={lookup.state === "unavailable" ? LOOKUP_UNAVAILABLE : lookup.reason}
          onRetry={lookup.state === "failed" ? () => void run(lookup.address, lookup.pageNum, lookup.pageSize) : undefined} />
          : page && page.userCount === 0 ? <BlockState state="empty" title="没有关联的用户"
            detail={`没有用户现在绑定、以前绑定或向这个地址提现过${scope ? `（${scopeCountText(scope)}）` : ""}。`} />
            : page && <div className="rd-stack">
              {loading ? <BlockState state="loading" title="正在加载…" /> : <>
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
                      <Td sticky="start"><D1UserCell row={{ userId: record.userId, userNo: record.userNo ?? undefined, nickname: record.nickname, avatarRef: record.avatarRef }}
                        href={canReadUserDetail && record.userNo ? `/users/search/${encodeURIComponent(record.userNo)}` : undefined} /></Td>
                      <Td className="d1-col-advisor"><D1AdvisorCell name={record.supportAdvisorName} account={record.supportAdvisorAccount} /></Td>
                      <Td><BindingCell {...addressBindings(record.relations)} /></Td>
                      <Td>{record.relations.some((relation) => relation.type === "WITHDRAWN")
                        ? <Cell main={`${record.withdrawalCount} 笔，成功 ${record.paidWithdrawalCount} 笔`} sub={<>最近 <ListTime value={record.lastWithdrawalAt} /></>} />
                        : <Cell main={<span className="rd-note">没提现过</span>} />}</Td>
                      <Td sticky="end" align="right">{record.userNo && <Button size="sm" variant="ghost" onClick={() => onFilterUser(record.userId)}>只看这个用户的提现</Button>}</Td>
                    </Tr>)}
                  </tbody>
                </Table>
              </>}
              {page.total > 0 && <Pager label="关联用户" total={page.total} page={page.pageNum} pageSize={page.pageSize} sizes={PAGE_SIZES} loading={loading}
                onPage={(next) => void run(page.address, next, page.pageSize, page)} onPageSize={(size) => { setPageSize(size); void run(page.address, 1, size, page); }} />}
            </div>}
  </Drawer>;
}

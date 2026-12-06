"use client";

/**
 * D2「提现地址关联用户」抽屉（B217）：输完整地址，看这个地址关联了几个用户，分现在绑定、以前绑定、提现过。
 * 地址只在抽屉里，不写进网址（ST-24）；改了输入就清掉上次的结果（ST-18、ST-29）；迟到的响应丢掉（ST-27）。
 * 宽度和 D2 单笔详情一样（VS-64），表三列：用户和专属客服、关系和提现、操作，每格两行（DP-13）。
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Link2, Search, Users } from "lucide-react";
import { BlockState, Button, Cell, Drawer, Explain, FilterBar, FilterField, Input, ListTime, Pager, Stat, StatBand, StatusTag, Table, Td, Th, Tr } from "@/app/components/rd";
import { businessListTime, businessZone, parseBusinessTime } from "@/lib/admin/business-time";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import { DRequestError, fetchD2WithdrawalAddressUsers } from "@/lib/admin/d-client";
import { validateWithdrawalAddress, type WithdrawalAddressRelation, type WithdrawalAddressUser, type WithdrawalAddressUsersPage } from "@/lib/admin/withdrawal-address";
import { displayAdminReadError } from "@/lib/admin/error-messages";
import { AdvisorName, AdvisorNone, advisorFullText } from "@/app/components/support-advisor-view";
import { LongValue } from "./d1-shared";
import { scopeCountText, type SupportScope } from "../advisor-scope";
import "./d2-address-users.css";

const PAGE_SIZES = [20, 50] as const;
const FORMAT_ISSUE = "地址格式不对：要填完整的 BEP20、ERC20 地址（0x 开头，共 42 位）或 TRC20 地址（T 开头，共 34 位）。";
/** 成功笔数按后端 CONFIRMED、SUCCESS 算（B217 第 3 条），叫法照 D2 状态名 CONFIRMED「已到账」。 */
const PAID = "已到账";

type Lookup =
  | { state: "idle" }
  | { state: "unavailable" }
  | { state: "loading"; previousPage?: WithdrawalAddressUsersPage }
  | { state: "failed"; address: string; pageNum: number; pageSize: number; reason: string }
  | { state: "done"; page: WithdrawalAddressUsersPage };

type Binding = WithdrawalAddressRelation & { pending: boolean };

const networkText = (network: string) => network.replace(/^USDT-/, "");

/** 每个网络一条绑定。主次：已生效的现在绑定、待生效的现在绑定、以前绑定；同一种照后端的关系时间倒序。 */
function addressBindings(relations: readonly WithdrawalAddressRelation[]): Binding[] {
  const now = Date.now();
  const current = relations.filter((relation) => relation.type === "CURRENT").map((relation) => ({
    ...relation,
    pending: !!relation.effectiveAt && parseBusinessTime(relation.effectiveAt) > now,
  }));
  const previous = relations.filter((relation) => relation.type === "PREVIOUS").map((relation) => ({ ...relation, pending: false }));
  return [...current.filter((binding) => !binding.pending), ...current.filter((binding) => binding.pending), ...previous];
}

/** 现在绑定的时间是生效时间；以前绑定的时间是换掉它的时间（后端取这个地址最后一条换绑记录）。 */
const bindingTime = (binding: Binding) => binding.type === "CURRENT" ? binding.effectiveAt ?? binding.at : binding.at;
const bindingLabel = (binding: Binding) => binding.type === "PREVIOUS" ? "以前绑定" : binding.pending ? "待生效" : "现在绑定";
const bindingText = (binding: Binding) =>
  `${bindingLabel(binding)} · ${networkText(binding.network)} · ${businessListTime(bindingTime(binding)).short} ${binding.type === "CURRENT" ? "生效" : "换掉"}`;

/** 现在绑定和以前绑定样子不同，都不用时钟（VS-20、VS-21）：现在绑定是链子，以前绑定是已结束的灰；待生效是进行中。 */
function BindingTag({ binding }: { binding: Binding }) {
  return binding.type === "PREVIOUS" ? <StatusTag tone="done">以前绑定</StatusTag>
    : binding.pending ? <StatusTag tone="progress">待生效</StatusTag>
      : <StatusTag tone="neutral" icon={Link2}>现在绑定</StatusTag>;
}

/** 第一行：主要的那条绑定（待生效的带生效时间），其余几条网络收在「+n」里，每条都有网络和时间（ST-04）；第二行：只算向这个地址的提现。 */
function RelationCell({ record }: { record: WithdrawalAddressUser }) {
  const bindings = addressBindings(record.relations);
  const [first, ...rest] = bindings;
  const withdrawnNetworks = [...new Set(record.relations.filter((relation) => relation.type === "WITHDRAWN").map((relation) => networkText(relation.network)))];
  const withdrawn = withdrawnNetworks.length > 0;
  // 提现关系也按网络给（B217 第 3 条），笔数后面写网络，只提现过、没绑定过的用户也能看到是哪条网络。列名已有「提现」，格子第二行不再写（TX-40），悬停写全句。
  const withdrawalText = withdrawn ? `提现 ${record.withdrawalCount} 笔（${withdrawnNetworks.join("、")}），${PAID} ${record.paidWithdrawalCount} 笔` : "没向这个地址提现";
  const lastWithdrawal = withdrawn && record.lastWithdrawalAt ? `，最近 ${businessListTime(record.lastWithdrawalAt).short}` : "";
  return <Cell title={[...bindings.map(bindingText), withdrawn ? `向这个地址${withdrawalText}${lastWithdrawal}` : withdrawalText].join("\n")}
    main={first ? <span className="d2-addr-rel">
      <BindingTag binding={first} />
      <span className="rd-cell-clip">{networkText(first.network)}{first.pending && <> · <ListTime value={bindingTime(first)} /></>}</span>
      {rest.length > 0 && <Explain label={`这个用户和这个地址的全部 ${bindings.length} 条绑定`}
        content={<ul className="d2-addr-all">{bindings.map((binding) => <li key={`${binding.type}-${binding.network}`}>
          <BindingTag binding={binding} /> {networkText(binding.network)} · <ListTime value={bindingTime(binding)} /> {binding.type === "CURRENT" ? "生效" : "换掉"}
        </li>)}</ul>}><span className="d2-addr-more">+{rest.length}</span></Explain>}
    </span> : <span className="rd-note">没绑定过</span>}
    sub={withdrawn ? <>{record.withdrawalCount} 笔（{withdrawnNetworks.join("、")}），{PAID} {record.paidWithdrawalCount} 笔{record.lastWithdrawalAt && <> · 最近 <ListTime value={record.lastWithdrawalAt} /></>}</> : <span className="rd-note">无</span>} />;
}

/** 用户格照 D2 列表：不带头像，昵称加等宽用户编码（能进用户详情时可点）；第二行是专属客服，本人范围的客服不出这一行（F10）。 */
function UserCell({ record, href, advisor }: { record: WithdrawalAddressUser; href?: string; advisor: boolean }) {
  const nick = record.nickname?.trim() ? operatorNicknameText(record.nickname.trim()) : "";
  const code = record.userNo ?? record.userId;
  const advisorText = record.supportAdvisorName ? advisorFullText(record.supportAdvisorName, record.supportAdvisorAccount) : "无";
  return <Cell title={`${nick ? `${nick} · ` : ""}${code}${advisor ? `\n专属客服：${advisorText}` : ""}`}
    main={<span className="d2-addr-user">
      {nick ? <span className="rd-cell-clip">{nick}</span> : <span className="rd-weak">—</span>}
      {href ? <Link className="rd-link" data-mono="" href={href} prefetch={false}>{code}</Link> : <span data-mono="">{code}</span>}
    </span>}
    sub={advisor ? record.supportAdvisorName ? <AdvisorName clip name={record.supportAdvisorName} account={record.supportAdvisorAccount} /> : <AdvisorNone labeled /> : undefined} />;
}

export function D2AddressUsers({ open, onClose, scope, canReadUserDetail, onFilterUser }: {
  open: boolean; onClose: () => void; scope: SupportScope | null; canReadUserDetail: boolean;
  onFilterUser: (user: { userId: string; userNo: string }) => void;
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
  // 本人范围的客服，名单里的人都是自己的客户，不出专属客服（F10）；主管照出。
  const showAdvisor = scope !== "personal";

  return <Drawer open={open} onClose={onClose} title="提现地址关联用户" icon={Search} tone="role-3"
    explain="看一个提现地址关联了几个用户，用来发现几个账号共用同一个地址。">
    {lookup.state === "unavailable"
      // 旧后端没有这个接口：不是读取失败，没有重试；给能做的下一步（DP-42）。
      ? <BlockState state="empty" title="按提现地址查用户暂未开通"
        detail="后台服务还没升级到这个功能。可以先关掉这里，在提现列表的搜索框输这个地址，查向它提交过的提现单。" />
      : <>
        <FilterBar onSubmit={submit} querying={loading}
          notice={issue === "empty" ? "先输入完整地址。这次没有查询。" : issue === "format" ? `${FORMAT_ISSUE}这次没有查询。` : undefined}>
          <FilterField grow><Input aria-label="提现地址" aria-invalid={issue ? true : undefined} data-mono="" spellCheck={false} autoComplete="off"
            placeholder="粘贴完整地址，0x 或 T 开头" value={input} onChange={(event) => change(event.target.value)} /></FilterField>
        </FilterBar>

        {lookup.state === "idle" ? !issue && <BlockState state="empty" title="还没有查询"
          detail="按回车或点「查询」，看有几个用户现在绑定、以前绑定或向这个地址提现过。" />
          : loading && !page ? <BlockState state="loading" title="正在加载…" />
            : lookup.state === "failed" ? <BlockState state="error" title="关联用户加载失败" detail={lookup.reason}
              onRetry={() => void run(lookup.address, lookup.pageNum, lookup.pageSize)} />
              : page && page.userCount === 0 ? <BlockState state="empty" title="没有关联的用户"
                detail={`没有用户现在绑定、以前绑定或向这个地址提现过${scope ? `（${scopeCountText(scope)}）` : ""}。`} />
                : page && <div className="rd-stack">
                  {/* 查的是哪个地址、哪几条网络、算谁：输入框下一行，靠左（F6）。 */}
                  <p className="d2-addr-meta">
                    {page.networks.length > 0 && <span>{page.networks.map(networkText).join("、")}</span>}
                    <span data-mono=""><LongValue value={page.address} kind="address" label="地址" /></span>
                    {scope && <span>{scopeCountText(scope)}</span>}
                  </p>
                  {loading ? <BlockState state="loading" title="正在加载…" /> : <>
                    <StatBand label="关联用户" fit>
                      <Stat lead tone="role-3" icon={Users} label="关联用户" value={page.userCount} unit="人"
                        explain="一个用户可能同时属于几种关系，只算一次，所以右边三项加起来可能比它多。BEP20 和 ERC20 的同一个地址是同一个钱包，两条网络合起来算，不分大小写；TRC20 地址区分大小写。" />
                      <Stat label="现在绑定" value={page.counts.current} unit="人" explain="提现地址现在填的是这个地址，含刚绑定或刚换成它、还没到生效时间的（标「待生效」）。" />
                      <Stat label="以前绑定" value={page.counts.previous} unit="人" explain="绑定过这个地址，后来换成了别的地址。" />
                      <Stat label="提现过" value={page.counts.withdrawn} unit="人" explain="向这个地址提交过提现，任何状态都算。" />
                    </StatBand>
                    <Table label="关联用户">
                      <thead><tr>
                        <Th sticky="start" className="d2-addr-col-user">{showAdvisor ? <>用户 · 专属客服<Explain label="专属客服的说明"
                          content="第二行是现在负责这位用户的专属客服，名字后面是客服账号；没有写「无专属客服」。" /></> : "用户"}</Th>
                        <Th>关系和提现（{zone}）<Explain label="关系和提现的说明"
                          content={`第一行是这个用户和这个地址的绑定，几条网络都绑定过时点「+n」看全部；第二行只算向这个地址的提现，任何状态都算笔数，「${PAID}」是钱已到账的笔数。`} /></Th>
                        <Th sticky="end" align="right">操作</Th>
                      </tr></thead>
                      <tbody>
                        {page.records.map((record) => <Tr key={record.userId}>
                          <Td sticky="start" className="d2-addr-col-user"><UserCell record={record} advisor={showAdvisor}
                            href={canReadUserDetail && record.userNo ? `/users/search/${encodeURIComponent(record.userNo)}` : undefined} /></Td>
                          <Td grow className="d2-addr-col-rel"><RelationCell record={record} /></Td>
                          <Td sticky="end" align="right" fit>{record.userNo && <Button size="sm" variant="ghost"
                            onClick={() => onFilterUser({ userId: record.userId, userNo: record.userNo! })}>看提现单</Button>}</Td>
                        </Tr>)}
                      </tbody>
                    </Table>
                  </>}
                  {page.total > 0 && <Pager label="关联用户" total={page.total} page={page.pageNum} pageSize={page.pageSize} sizes={PAGE_SIZES} loading={loading}
                    onPage={(next) => void run(page.address, next, page.pageSize, page)} onPageSize={(size) => { setPageSize(size); void run(page.address, 1, size, page); }} />}
                </div>}
      </>}
  </Drawer>;
}

/**
 * 用户列表和用户详情里的专属客服（B158）：谁在负责、怎么分到的。
 * 只有超级管理员和范围内的客服主管拿到这个字段；回包没有这个字段时调用方整项不显示，和「无」分开。
 * C1、D2（之后 D1）共用「名字 · 账号」的写法（B180、B181）。
 */
import { AdminIdentityCell, AdminIdentityInline, Cell } from "@/app/components/rd";
import "./support-advisor-view.css";
import { advisorAccountShown, ASSIGNMENT_SOURCE_LABELS, type SupportAdvisor } from "@/lib/admin/support-advisor-contract";

/** 名字为空时（旧后端客服没设昵称）按后端的回落写法用账号当名字（B181）。 */
const advisorLabel = (name: string, account?: string | null) => name.trim() || account?.trim() || "";

/** 悬停和聚焦看的全文：「名字 · 账号」，账号和名字相同或没有账号时只写名字。 */
export function advisorFullText(name: string, account?: string | null) {
  const label = advisorLabel(name, account);
  const shown = advisorAccountShown(label, account);
  return shown ? `${label} · ${shown}` : label;
}

/**
 * 「名字 · 账号」一行：账号接在名字后面，是次要档（13、弱色、400，ST-76）。名字和账号相同（客服没设昵称）、旧后端没给账号时只写名字。
 * clip：表格里用，外层 Cell 的 title 传 advisorFullText。放不下时先省略名字（中间省略，留最后一个词，Ng…Hương），名字收到一个字后才省略账号末尾；
 * 名字前段和账号都带 rd-cell-clip，哪一段被省略 Cell 都量得到，格子能聚焦，悬停和聚焦看全文（ST-04、CP-35）。
 */
export function AdvisorName({ name, account, clip }: { name: string; account?: string | null; clip?: boolean }) {
  const label = advisorLabel(name, account);
  const shown = advisorAccountShown(label, account);
  const cut = clip ? label.lastIndexOf(" ") : -1;
  const head = cut > 0 ? label.slice(0, cut) : label;
  const headClass = shortHead(head) ? "sa-tail" : "sa-head rd-cell-clip";
  return (
    <span className="sa-name" data-clip={clip ? "" : undefined}>
      {cut > 0
        ? <><span className={headClass}>{head}</span>{"\u00a0"}<span className="sa-tail">{label.slice(cut + 1)}</span></>
        : clip ? <span className={headClass}>{label}</span> : label}
      {shown && <span className={clip ? "sa-account rd-cell-clip" : "sa-account"}> · {shown}</span>}
    </span>
  );
}

/** 名字前段估算不到最小宽 2em（「一个字 + 省略号」，汉字按 1em、其他按 0.6em 算，即两个汉字、三个字母以内）就写全不省略：省不出地方，只会剩半个省略号（阿‥）。 */
const shortHead = (text: string) => [...text].reduce((width, char) => width + ((char.codePointAt(0) ?? 0) > 0x2e7f ? 1 : 0.6), 0) <= 2;

/** 表格里的专属客服格（照列表样板 archetype-list.html）：名字一行，账号在下面一行弱色；放不下只在末尾省略，悬停和聚焦看「名字 · 账号」全文（ST-04、ST-76）。 */
export function AdvisorCell({ name, account }: { name: string; account?: string | null }) {
  const label = advisorLabel(name, account);
  const shown = advisorAccountShown(label, account);
  return <Cell title={advisorFullText(name, account)} main={label} sub={shown ? <span className="sa-account" data-mono>{shown}</span> : undefined} />;
}

/** 没有专属客服：次要档弱色（同 C1、D4）。列名或字段名已写「专属客服」时只写「无」，不重复列名（TX-31、TX-40）；前面没有这个名字时传 labeled，写「无专属客服」。 */
export function AdvisorNone({ labeled }: { labeled?: boolean }) {
  return <span className="sa-none">{labeled ? "无专属客服" : "无"}</span>;
}

/** 表格一格两行：客服在上，绑定来源在下。 */
export function SupportAdvisorCell({ advisor }: { advisor: SupportAdvisor }) {
  if (advisor.state === "UNBOUND") return <Cell main={<span className="rd-weak">无</span>} />;
  const source = advisor.source ? ASSIGNMENT_SOURCE_LABELS[advisor.source] : undefined;
  return (
    <AdminIdentityCell
      identity={advisor.agentIdentity}
      sub={source}
      fallback={<Cell title={advisor.agentName} main={advisor.agentName} sub={source} />}
    />
  );
}

/** 页头事实一行：「名字 · 账号（绑定来源）」。来源放括号里，和账号的「·」分开，一眼看出账号是这位客服的。 */
export function SupportAdvisorValue({ advisor }: { advisor: SupportAdvisor }) {
  if (advisor.state === "UNBOUND") return <span className="rd-weak">无</span>;
  return (
    <>
      <AdminIdentityInline identity={advisor.agentIdentity} fallback={<AdvisorName name={advisor.agentName} account={advisor.agentAccount} />} />
      {advisor.source && <span className="rd-weak sa-source">（{ASSIGNMENT_SOURCE_LABELS[advisor.source]}）</span>}
    </>
  );
}

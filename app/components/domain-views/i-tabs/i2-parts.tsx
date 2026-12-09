"use client";

/**
 * I2 消息推送的展示件：频道卡、App 通知的样子、概率条（可拖）、文字换算。
 * 这里只管怎么画，不发请求、不判权限；数字和状态都由 i2-nova.tsx 传进来。
 */
import { useId, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Bell, Clock, Cpu, FileText, Gift, Radio, Timer, UserRound, Users, Wallet } from "lucide-react";
import { Cell, Explain, Fold, SegmentBar, StatusTag, Table, Td, Th, Tr, type ChartSlot, type StateTone } from "@/app/components/rd";
import { NOVA_TIME_UNITS, parseNovaDuration } from "@/lib/admin/nova-cadence";
import { operatorCopyText } from "@/lib/admin/operator-copy";
import type { NovaChannelRuntimeSource, NovaOptionView, NovaSocialEventView, NovaTemplateView } from "@/lib/admin/i-client";

/** 后端 seed 的内置频道写人话名字；新建的频道用运营填的名字。 */
export const CHANNEL_NAME: Record<string, string> = {
  welcome: "欢迎消息", market: "市场动态", upgrade: "设备升级建议", dailySummary: "每日汇总", tradein: "升级置换",
  social: "真实动态", eventClaim: "活动领奖", taskLockMonthly: "月度任务提醒",
};
export const channelName = (key: string, name: string) => name.trim() || CHANNEL_NAME[key] || key;
/** 跟着运营阶段换个人间隔的两个频道，整条配置在「运营阶段设置」里改。 */
export const PHASE_CHANNELS = new Set(["tradein", "taskLockMonthly"]);
/** 用真实事件取材、按五类概率抽的那个频道。 */
export const SOCIAL_CHANNEL = "social";

const SOURCE_TEXT: Record<string, string> = {
  "a4:staking.opened": "有人创建质押订单时",
  "a4:commission.paid": "团队奖励发放时",
  "a4:referral.bound": "邀请关系绑定时",
  "a4:market.curve_advanced": "行情曲线更新时",
};
/** 取材写人话：受控来源先查后端目录，再查固定说法；固定频道的原规则做一次系统文字转换。 */
export function sourceText(trigger: string, name: string, options: readonly NovaOptionView[]) {
  if (!trigger) return operatorCopyText(name);
  if (trigger.startsWith("a4:")) {
    const label = options.find((option) => option.value === trigger)?.label;
    return label ? operatorCopyText(label) : SOURCE_TEXT[trigger] ?? "收到已登记的业务事件时";
  }
  return readable(trigger);
}

/** 触发事件的中文名：优先用已解析事件的名字，旧数据沿用选项和既有事件名称。 */
const EVENT_NAME: Record<string, string> = {
  "auth.register_completed": "注册完成",
  "market.curve_advanced": "市场曲线推进",
  "commission.paid": "团队奖励到账",
  "referral.bound": "团队推荐关系绑定",
  "staking.opened": "质押仓位创建",
  "staking.claimed": "质押收益领取",
  "staking.early_withdrawn": "质押提前退出",
  "genesis.purchased": "创世节点购买",
};
const eventLabel = (event: string, options: readonly NovaOptionView[], displayName?: string) => {
  const label = displayName ?? options.find((option) => option.value === `a4:${event}`)?.label;
  return label ? operatorCopyText(label.replace(/（广播）$/, "")) : EVENT_NAME[event];
};
/**
 * 业务频道什么时候发、发给谁。sources 没给（旧数据）时只写原来的取材说明；
 * 事件都有中文名才按事件写，否则仍写频道存的说明。unmatched：业务事件目录里对不上这个频道。
 */
export function channelTrigger(key: string, trigger: string, name: string, options: readonly NovaOptionView[], sources?: readonly NovaChannelRuntimeSource[]) {
  const stored = sourceText(trigger, name, options);
  if (!sources) return { when: stored };
  const source = sources.find((item) => item.channel === key);
  if (!source) return { when: stored, unmatched: true };
  const names = source.eventNames.map((event) => eventLabel(event, options, source.eventDisplayNames?.[event]));
  const when = names.length > 0 && names.every(Boolean)
    ? `${names.length > 1 ? `${names.slice(0, -1).join("、")}或${names.at(-1)}` : names[0]}时`
    : stored;
  return { when, audience: source.targeted ? "发给当事人" : "发给所有用户" };
}

/** 后端规则原文里的页面代号写成页面名，旧名称 NEX 写成 UVT 并标旧名（不让裸的 NEX 出现在首屏）。 */
const PAGE_NAME: Record<string, string> = { E3: "「设备使用与升级置换」", H3: "「用户任务管理」", H4: "「活动中心」", H1: "「运营阶段设置」" };
export function readable(text: string) {
  return operatorCopyText(text)
    .replace(/\b(E3|H3|H4|H1)\s*/g, (_, code: string) => PAGE_NAME[code])
    .replace(/\bNEX\b/g, "UVT（旧名称 NEX）");
}

const CATALOG_NAME: Record<string, string> = {
  team_event: "团队事件通知", staking_event: "质押事件通知", market_event: "市场事件通知", "risk-alert": "风险告警", "weekly-quest-refresh": "每周任务刷新",
};
export const catalogName = (name: string) => CATALOG_NAME[name] ?? operatorCopyText(name);

/** 「10 min」→「10 分钟」；读不出数和单位时原样给（系统文字转换后）。skip 是这个阶段不推。 */
export function durationText(raw: string): { text: string; skip: boolean; parsed: boolean } {
  const value = (raw ?? "").trim();
  if (!value) return { text: "—", skip: false, parsed: false };
  if (/^skip$/i.test(value)) return { text: "跳过", skip: true, parsed: true };
  const parsed = parseNovaDuration(value, "minutes");
  if (!parsed.value) return { text: operatorCopyText(value).replace(/\bskip\b/g, "跳过"), skip: false, parsed: false };
  const unit = NOVA_TIME_UNITS.find((item) => item.value === parsed.unit)?.label ?? "";
  return { text: `${parsed.value} ${unit}`, skip: false, parsed: true };
}
export const tickSentence = (tick: string) => {
  const d = durationText(tick);
  return d.parsed ? `每 ${d.text}找一次新素材` : `扫描间隔：${d.text}`;
};
export const cooldownSentence = (cooldown: string) => {
  const d = durationText(cooldown);
  if (d.skip) return "当前运营阶段不推";
  return d.parsed ? `同一个人 ${d.text}内最多一条` : `个人间隔：${d.text}`;
};

export type TemplateState = "published" | "draft" | "archived" | "missing" | string;
export const TEMPLATE_STATE_TEXT: Record<string, string> = { published: "已发布", draft: "草稿", archived: "已归档", missing: "没有模板" };
export function TemplateTag({ state }: { state: TemplateState }) {
  if (state === "published") return <StatusTag tone="ok">已发布</StatusTag>;
  if (state === "draft") return <StatusTag tone="progress">草稿</StatusTag>;
  if (state === "archived") return <StatusTag tone="done">已归档</StatusTag>;
  if (state === "missing") return <StatusTag tone="warn">没有模板</StatusTag>;
  return <StatusTag tone="done">{state}</StatusTag>;
}

/** 一张频道卡。动作由页面传；没有写权限时不传。 */
export function ChannelCard({ name, channelKey, on, sourceLabel = "取材", source, audience, tick, cooldown, phase, template, templateState, warn, stats, ctr, actions, onTemplate }: {
  name: string;
  channelKey: string;
  on: boolean;
  /** 业务频道写「触发」，按素材抽的写「取材」。 */
  sourceLabel?: string;
  source: string;
  audience?: string;
  tick: string;
  cooldown: string;
  phase?: ReactNode;
  template?: Pick<NovaTemplateView, "name" | "version">;
  templateState: TemplateState;
  warn?: ReactNode;
  stats?: ReactNode;
  ctr: string;
  actions?: ReactNode;
  onTemplate?: () => void;
}) {
  const knownName = Object.hasOwn(CHANNEL_NAME, channelKey) ? CHANNEL_NAME[channelKey] : "中文名称未配置";
  const footerName = /[\u3400-\u9fff]/.test(name) ? name : knownName;
  return (
    <article className="i2-channel" data-off={on ? undefined : ""} data-warn={warn ? "" : undefined} aria-label={name}>
      <header className="i2-channel-head">
        <span className="i2-channel-icon" aria-hidden><Radio size={16} /></span>
        <span className="i2-channel-title">
          <b>{name}</b>
          <span className="i2-channel-source" title={`${sourceLabel}：${source}`}>{`${sourceLabel}：${source}`}</span>
        </span>
        {on ? <StatusTag tone="ok">已启用</StatusTag> : <StatusTag tone="done">已停用</StatusTag>}
      </header>
      {warn && <div className="i2-channel-warn">{warn}</div>}
      <dl className="i2-channel-rows">
        {audience && <div><dt><Users size={14} aria-label="发给谁" /></dt><dd>{audience}</dd></div>}
        <div><dt><Clock size={14} aria-label="扫描间隔" /></dt><dd>{tickSentence(tick)}</dd></div>
        <div><dt><UserRound size={14} aria-label="个人间隔" /></dt><dd>{cooldownSentence(cooldown)}{phase}</dd></div>
        {/* 没有模板时卡顶已写「没有模板，启用不了」，这一行不再说一遍。 */}
        {template && <div><dt><FileText size={14} aria-label="模板" /></dt><dd className="i2-channel-tpl">
          <TemplateTag state={templateState} />
          {onTemplate
            ? <button type="button" className="rd-link i2-channel-tpl-name" onClick={onTemplate}>{`${template.name} · ${template.version}`}</button>
            : <span className="i2-channel-tpl-name">{`${template.name} · ${template.version}`}</span>}
        </dd></div>}
        {stats}
        <div><dt><Timer size={14} aria-label="点击率" /></dt><dd>
          <span className="i2-muted">{`点击率（存储值）${ctr}`}</span>
        </dd></div>
      </dl>
      {(footerName !== name || actions) && <footer className="i2-channel-foot">
        {footerName !== name && <span className="i2-channel-key" title="频道名称">{footerName}</span>}
        {actions && <span className="rd-row-actions">{actions}</span>}
      </footer>}
    </article>
  );
}

export const PLACEHOLDERS = ["{actor}", "{name}", "{city}", "{amount}", "{eventType}"] as const;
export const PLACEHOLDER_TEXT: Record<string, string> = {
  "{actor}": "人物（脱敏）", "{name}": "人物（同 {actor}）", "{city}": "地区（脱敏）", "{amount}": "金额区间或人数", "{eventType}": "事件类型代码",
};
/** f5f82ba3：「来源备注」变量已停用，新保存和发布都会被拒，发送时也不再替换。 */
export const RETIRED_PLACEHOLDER = "{sourceNote}";
export const hasRetiredPlaceholder = (...texts: readonly string[]) => texts.some((text) => text.includes(RETIRED_PLACEHOLDER));
export const placeholdersOf = (text: string) => [...new Set(text.match(/\{[A-Za-z][A-Za-z0-9_]*}/g) ?? [])];

const SUMMARY: Record<"ZH" | "VI" | "EN", (e: NovaSocialEventView) => string> = {
  ZH: (e) => ({ withdrawal: `${e.actorDisplay} 在 ${e.cityDisplay} 完成一笔 ${e.amountDisplay} 提现到账`, vrank: `${e.actorDisplay} 的 V 等级刚刚晋升`, genesis: `${e.actorDisplay} 在 ${e.cityDisplay} 完成一笔 ${e.amountDisplay} Genesis 成交`, newUsers: `${e.cityDisplay} 刚刚新增 ${e.amountDisplay}` } as Record<string, string>)[e.eventType] ?? "UVEL 已验证真实动态",
  VI: (e) => ({ withdrawal: `${e.actorDisplay} tại ${e.cityDisplay} vừa nhận khoản rút ${e.amountDisplay}`, vrank: `${e.actorDisplay} vừa được thăng hạng V`, genesis: `${e.actorDisplay} tại ${e.cityDisplay} vừa hoàn tất giao dịch Genesis ${e.amountDisplay}`, newUsers: `${e.cityDisplay} vừa ghi nhận ${e.amountDisplay.replace("人", "người dùng")} mới` } as Record<string, string>)[e.eventType] ?? "Hoạt động thực đã được xác minh trên UVEL",
  EN: (e) => ({ withdrawal: `${e.actorDisplay} in ${e.cityDisplay} received a ${e.amountDisplay} withdrawal`, vrank: `${e.actorDisplay} advanced to a new V rank`, genesis: `${e.actorDisplay} in ${e.cityDisplay} completed a Genesis trade of ${e.amountDisplay}`, newUsers: `${e.cityDisplay} recorded ${e.amountDisplay.replace("人", "users")}` } as Record<string, string>)[e.eventType] ?? "Verified activity on UVEL",
};

/**
 * 预览用：照后端真实动态的渲染规则把一条真实事件填进模板（替换五个变量，正文没有变量时在后面接一句事件摘要），
 * 只在页面里显示，不发请求。其他频道后端不替换变量，原样给。带已停用的 {sourceNote} 时后端不渲染，这里也原样给。
 */
export function previewText(title: string, body: string, lang: "ZH" | "VI" | "EN", event: NovaSocialEventView | null) {
  if (!event || hasRetiredPlaceholder(title, body)) return { title, body };
  const values: Record<string, string> = {
    actor: event.actorDisplay ?? "", name: event.actorDisplay ?? "", city: event.cityDisplay ?? "", amount: event.amountDisplay ?? "", eventType: event.eventType ?? "",
  };
  const fill = (text: string) => Object.entries(values).reduce((out, [key, value]) => out.split(`{${key}}`).join(value.trim()), text.trim());
  const hasVar = Object.keys(values).some((key) => body.includes(`{${key}}`));
  return { title: fill(title), body: hasVar ? fill(body) : `${fill(body)} · ${SUMMARY[lang](event)}` };
}


/**
 * App「消息 › 通知」把推送按通知类型归类（App src/lib/notification-category.ts）：业务频道的类型是 NOVA_ 加频道编号，
 * 真实动态是 NOVA_SOCIAL。这里照同一张表算出这一频道的消息归在哪一类、用哪个图标。
 */
export type NoticeCategory = "finance" | "device" | "team" | "rewards" | "system";
export function noticeCategory(channelKey: string): NoticeCategory {
  const kind = `nova_${channelKey}`.toLowerCase();
  if (["nova_commission"].includes(kind)) return "finance";
  if (["nova_dailysummary", "nova_upgrade", "nova_tradein"].includes(kind)) return "device";
  if (["nova_team", "nova_team_event"].includes(kind)) return "team";
  if (["nova_market", "nova_staking", "nova_staking_event", "nova_market_event", "nova_genesis", "nova_eventclaim", "nova_quest", "nova_tasklockmonthly"].includes(kind)) return "rewards";
  return "system";
}
const CATEGORY_ICON: Record<NoticeCategory, typeof Bell> = { finance: Wallet, device: Cpu, team: Users, rewards: Gift, system: Bell };
export const CATEGORY_TEXT: Record<NoticeCategory, string> = { finance: "资金", device: "设备", team: "团队", rewards: "活动", system: "系统" };

const LANG_LABEL = { ZH: "中文", VI: "越南语", EN: "英语" } as const;
const OPEN_LABEL = { ZH: "打开", VI: "Mở", EN: "Open" } as const;
const NOW_LABEL = { ZH: "刚刚", VI: "Vừa xong", EN: "Just now" } as const;

/**
 * 「App 上的样子」：App「消息 › 通知」列表里的一条（点开后）：类别图标、标题、时间、正文、跳转按钮「打开」。
 * 没有头像、名字和对话气泡；标题、正文按后端截到 128、512 字。
 */
export function AppNotice({ lang, title, body, cta, ctaNote, missing, raw, category = "system" }: {
  lang: "ZH" | "VI" | "EN";
  title: string;
  body: string;
  /** NONE 或空时没有跳转按钮。 */
  cta?: string;
  /** 这个去向 App 打不开时写一句。 */
  ctaNote?: ReactNode;
  /** 这一种语言没填时写的话。 */
  missing?: ReactNode;
  /** 变量原样显示（业务频道）。 */
  raw?: boolean;
  category?: NoticeCategory;
}) {
  const shownTitle = title.slice(0, 128);
  const shownBody = body.slice(0, 512);
  const Icon = CATEGORY_ICON[category];
  return (
    <figure className="i2-phone" aria-label={`App 上的样子（${LANG_LABEL[lang]}）`}>
      <figcaption className="i2-phone-bar">{`App 通知 · ${LANG_LABEL[lang]} · 归在「${CATEGORY_TEXT[category]}」`}</figcaption>
      {missing ? <p className="i2-phone-missing">{missing}</p> : (
        <div className="i2-phone-row">
          <span className="i2-phone-icon" data-category={category} aria-hidden><Icon size={14} /></span>
          <div className="i2-phone-main">
            <div className="i2-phone-top"><b>{shownTitle || "（没有标题）"}</b><span>{NOW_LABEL[lang]}</span></div>
            <p className="i2-phone-body" data-raw={raw ? "" : undefined}>{shownBody || "（没有正文）"}</p>
            {cta && cta !== "NONE" && <span className="i2-phone-cta">{`${OPEN_LABEL[lang]} →`}</span>}
            {ctaNote}
          </div>
        </div>
      )}
    </figure>
  );
}

/** 五类事件的固定显示顺序和图表槽位（金：钱，青：成交，紫：人，品红：人数，灰：没有数据源）。只管显示，提交仍按后端给的顺序。 */
export const DIST_ORDER = ["withdrawal", "genesis", "vrank", "newUsers", "aiClient"] as const;
export const DIST_SLOT: Record<string, 1 | 2 | 3 | 4 | "other"> = { withdrawal: 1, genesis: 2, vrank: 3, newUsers: 4, aiClient: "other" };
export const NO_SOURCE = "aiClient";
export function orderDist<T extends { key: string }>(items: readonly T[]) {
  const rank = (key: string) => { const i = (DIST_ORDER as readonly string[]).indexOf(key); return i < 0 ? 99 : i; };
  return [...items].sort((a, b) => rank(a.key) - rank(b.key));
}

export interface I2DistItem {
  key: string;
  name: string;
  pct: number;
}

export interface I2DistSegment {
  key: string;
  label: string;
  value: number;
  slot?: ChartSlot;
  tone?: StateTone;
  text: string;
}

export interface I2DistDetailRow {
  key: string;
  name: string;
  pct: number;
  noSource: boolean;
  inOther: boolean;
  slot?: ChartSlot;
  tone?: StateTone;
}

/**
 * 事件概率只读构成视图：
 * - 只有一类为正时不画整条，只写一句结论加弱字次行，不再渲染图例；
 * - 按全部正值类数决定是否折叠（≥ 4 类即归并，首层最多前 3 类加「其他」并给第二层全量明细，DP-64），正值的无数据源类（NO_SOURCE）先占一个具名位置；
 * - 「其他」里只有一类时图例写「其他：{名字} {N}%」，多类写「其他 {N} 类 {N}%」；「其他」始终用 done 蓝灰（--rd-dev-other）与无数据源中性灰（--rd-soft-other）区分（VS-46）；
 * - 0% 的类排到图例末尾（带 data-zero 弱字与灰点），不夹在有值的类中间，保留无数据源说明。
 */
export function buildI2DistView(items: readonly I2DistItem[]) {
  const ordered = orderDist(items).map((item) => ({
    key: item.key,
    name: operatorCopyText(item.name),
    pct: Number(item.pct),
  }));
  const positive = ordered.filter((item) => item.pct > 0);
  const noSourceItem = ordered.find((item) => item.key === NO_SOURCE);
  const sourcedPositive = ordered.filter((item) => item.key !== NO_SOURCE && item.pct > 0);
  const noSourcePositive = (noSourceItem?.pct ?? 0) > 0;
  const shouldTryFold = positive.length >= 4;
  const keepSourcedCount = noSourcePositive ? 2 : 3;
  const rankedSourced = [...sourcedPositive].sort((a, b) => b.pct - a.pct);
  const keptSourced = shouldTryFold ? rankedSourced.slice(0, keepSourcedCount) : sourcedPositive;
  const restSourced = shouldTryFold ? rankedSourced.slice(keepSourcedCount) : [];
  const folded = shouldTryFold && restSourced.length >= 1;
  const otherColor: { tone: StateTone } = { tone: "done" };
  const zeroItems = ordered.filter((item) => item.pct <= 0);

  if (positive.length === 1) {
    const only = positive[0];
    const sep = /^[A-Za-z0-9]/.test(only.name) ? " " : "";
    const singleText = `事件概率全部是${sep}${only.name}`;
    const zeroCount = Math.max(0, ordered.length - 1);
    const singleSub = `其余 ${zeroCount} 类都是 0%${noSourceItem ? `，${noSourceItem.name}没有数据源` : ""}`;
    return {
      ordered,
      folded: false,
      keptCount: 1,
      restCount: 0,
      positiveCount: 1,
      singleText,
      singleSub,
      segments: [] as I2DistSegment[],
      rows: [] as I2DistDetailRow[],
    };
  }

  if (folded) {
    const restKeys = new Set(restSourced.map((item) => item.key));
    const restPct = Number(restSourced.reduce((sum, item) => sum + item.pct, 0).toFixed(6));
    const otherLabel = restSourced.length === 1 ? `其他：${restSourced[0].name}` : `其他 ${restSourced.length} 类`;
    const segments: I2DistSegment[] = [
      ...keptSourced.map((item) => ({
        key: item.key,
        label: item.name,
        value: item.pct,
        slot: DIST_SLOT[item.key] ?? ("other" as const),
        text: `${item.name} ${item.pct}%`,
      })),
      {
        key: "other",
        label: otherLabel,
        value: restPct,
        ...otherColor,
        text: `${otherLabel} ${restPct}%`,
      },
      ...(noSourceItem && noSourceItem.pct > 0
        ? [{
          key: noSourceItem.key,
          label: noSourceItem.name,
          value: noSourceItem.pct,
          slot: DIST_SLOT[noSourceItem.key] ?? ("other" as const),
          text: `${noSourceItem.name} ${noSourceItem.pct}%（没有数据源）`,
        }]
        : []),
      ...zeroItems.map((item) => ({
        key: item.key,
        label: item.name,
        value: item.pct,
        slot: DIST_SLOT[item.key] ?? ("other" as const),
        text: `${item.name} ${item.pct}%${item.key === NO_SOURCE ? "（没有数据源）" : ""}`,
      })),
    ];
    const rows: I2DistDetailRow[] = ordered.map((item) => {
      const inOther = restKeys.has(item.key);
      return {
        key: item.key,
        name: item.name,
        pct: item.pct,
        noSource: item.key === NO_SOURCE,
        inOther,
        ...(inOther ? otherColor : { slot: DIST_SLOT[item.key] ?? ("other" as const) }),
      };
    });
    return {
      ordered,
      folded: true,
      keptCount: keptSourced.length,
      restCount: restSourced.length,
      positiveCount: positive.length,
      singleText: null as string | null,
      singleSub: null as string | null,
      segments,
      rows,
    };
  }

  const orderedZeroLast = [...ordered.filter((item) => item.pct > 0), ...zeroItems];
  const segments: I2DistSegment[] = orderedZeroLast.map((item) => ({
    key: item.key,
    label: item.name,
    value: item.pct,
    slot: DIST_SLOT[item.key] ?? ("other" as const),
    text: `${item.name} ${item.pct}%${item.key === NO_SOURCE ? "（没有数据源）" : ""}`,
  }));
  return {
    ordered,
    folded: false,
    keptCount: positive.length,
    restCount: 0,
    positiveCount: positive.length,
    singleText: null as string | null,
    singleSub: null as string | null,
    segments,
    rows: [] as I2DistDetailRow[],
  };
}

/** 事件概率只读构成与第二层明细，真实页与开发样张共用。 */
export function I2DistReadout({ items, label = "五类事件概率", notice, fold = true }: {
  items: readonly I2DistItem[];
  label?: string;
  notice?: ReactNode;
  fold?: boolean;
}) {
  const view = buildI2DistView(items);
  return (
    <div className="i2-dist">
      {view.singleText
        ? (
          <div className="i2-dist-sole">
            <p className="i2-dist-single">{view.singleText}</p>
            {view.singleSub && <p className="i2-dist-single-sub">{view.singleSub}</p>}
          </div>
        )
        : <SegmentBar label={label} segments={view.segments} />}
      {notice}
      {fold && view.folded && (
        <div className="i2-dist-fold">
          <Fold inset title="全部事件概率明细" summary={`共 ${view.rows.length} 类 · ${view.restCount} 类已折入「其他」`}>
            <div className="rd-fold-flush">
              <Table label="全部事件概率明细">
                <thead>
                  <tr><Th>事件类别</Th><Th align="right">概率</Th></tr>
                </thead>
                <tbody>
                  {view.rows.map((row) => (
                    <Tr key={row.key}>
                      <Td>
                        <span className="i2-dist-cell">
                          <span className="rd-chart-swatch" data-slot={row.slot} data-tone={row.tone} data-zero={row.pct === 0 ? "" : undefined} aria-hidden />
                          <Cell
                            main={
                              <span className="i2-dist-label">
                                <span>{row.name}</span>
                                {row.inOther && <span className="i2-dist-in-other">在「其他」里</span>}
                              </span>
                            }
                            sub={row.noSource ? "没有数据源" : undefined}
                          />
                        </span>
                      </Td>
                      <Td align="right">
                        <Cell num main={row.pct === 0 ? <span className="i2-dist-zero">0%</span> : `${row.pct}%`} />
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </Fold>
        </div>
      )}
    </div>
  );
}

/**
 * 可拖的概率条：拖两段之间的分界，左右两段此消彼长，合计不变；分界也能用方向键挪 1%。
 * 只改调用方的草稿，各项的数字框照样能直接填（填的不自动调平）。
 */
export function DistEditor({ items, values, onChange, disabled }: {
  items: readonly { key: string; name: string }[];
  values: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  disabled?: boolean;
}) {
  const bar = useRef<SVGSVGElement>(null);
  const drag = useRef<{ index: number; startX: number; a: number; b: number } | null>(null);
  const uid = useId().replace(/:/g, "");
  const clipId = `i2-dist-clip-${uid}`;
  const slots = [1, 2, 3, 4, "other"] as const;
  const num = (key: string) => { const v = Number(values[key]); return Number.isFinite(v) && v > 0 ? v : 0; };
  const total = items.reduce((sum, item) => sum + num(item.key), 0);
  const scale = Math.max(total, 100);
  const move = (index: number, delta: number, base?: { a: number; b: number }) => {
    const left = items[index].key;
    const right = items[index + 1].key;
    const a0 = base?.a ?? num(left);
    const b0 = base?.b ?? num(right);
    const d = Math.max(-a0, Math.min(b0, delta));
    if (!d && !base) return;
    onChange({ ...values, [left]: String(Math.round(a0 + d)), [right]: String(Math.round(b0 - d)) });
  };
  const down = (index: number) => (event: PointerEvent<SVGRectElement>) => {
    if (disabled) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { index, startX: event.clientX, a: num(items[index].key), b: num(items[index + 1].key) };
  };
  const moving = (event: PointerEvent<SVGRectElement>) => {
    const state = drag.current;
    const width = bar.current?.getBoundingClientRect().width ?? 0;
    if (!state || !width) return;
    move(state.index, Math.round(((event.clientX - state.startX) / width) * scale), state);
  };
  const up = () => { drag.current = null; };
  const key = (index: number) => (event: KeyboardEvent<SVGRectElement>) => {
    if (disabled) return;
    const step = event.shiftKey ? 5 : 1;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") { event.preventDefault(); move(index, step); }
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") { event.preventDefault(); move(index, -step); }
  };
  // 用 SVG 的百分比坐标画段和分界，位置写在属性里，不写内联样式。
  let start = 0;
  const segs = items.map((item) => { const v = num(item.key); const seg = { item, x: (start / scale) * 100, w: (v / scale) * 100, v }; start += v; return seg; });
  return (
    <div className="i2-dist-edit" data-disabled={disabled ? "" : undefined}>
      <div className="i2-dist-stage">
        <svg className="i2-dist-svg" ref={bar} width="100%" height="24" role="group" aria-label="五类事件概率">
          <defs>
            <clipPath id={clipId}><rect x="0" y="7" width="100%" height="10" rx="5" /></clipPath>
            {slots.map((slot) => (
              <linearGradient key={String(slot)} id={`i2-dist-${uid}-${slot}`} className="i2-dist-grad" data-slot={slot} x1="0" y1="0" x2="1" y2="0">
                <stop className="i2-dist-stop-a" offset="0%" />
                <stop className="i2-dist-stop-b" offset="100%" />
              </linearGradient>
            ))}
          </defs>
          <g clipPath={`url(#${clipId})`}>
            {segs.map(({ item, x, w, v }) => {
              const slot = DIST_SLOT[item.key] ?? "other";
              return <rect key={item.key} className="i2-dist-seg" data-slot={slot} x={`${x}%`} y="7" width={`${w}%`} height="10" fill={`url(#i2-dist-${uid}-${slot})`}><title>{`${item.name} ${v}%`}</title></rect>;
            })}
          </g>
          {segs.slice(0, -1).map(({ item, x, w }, index) => {
            const next = items[index + 1];
            return (
              <svg key={`${item.key}-edge`} x={`${x + w}%`} y="0" overflow="visible">
                <rect className="i2-dist-handle" x="-6" y="1" width="12" height="22" rx="3"
                  role="slider" tabIndex={disabled ? -1 : 0} aria-label={`${item.name}和${next.name}的分界`}
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(((x + w) / 100) * scale)} aria-valuetext={`${item.name} ${num(item.key)}%，${next.name} ${num(next.key)}%`}
                  onPointerDown={down(index)} onPointerMove={moving} onPointerUp={up} onPointerCancel={up} onKeyDown={key(index)} />
              </svg>
            );
          })}
        </svg>
      </div>
      <p className="i2-dist-help">拖分界线调整相邻两类，或在下面直接填数</p>
    </div>
  );
}

export function PhaseNote({ text }: { text: string }) {
  return <Explain label="跟随运营阶段" content={<>
    <p>同一个人多久收一次按运营阶段 P1–P6 分档，阶段切换时自动换档。</p>
    <p>阶段在「运营阶段设置」里改，这里只能看。</p>
    {text && <p>{`分档：${operatorCopyText(text).replace(/\bskip\b/g, "跳过")}`}</p>}
  </>} />;
}

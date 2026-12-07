/**
 * 「团队」页签自己的文字（画板 08 copy.md 原样；画板没写到的状态由 ui-c7team 补，报告里逐条列出）。
 * 界面不出现「F3」，分组叫「A 组 / B 组 / 未分组」（PRD 第 9 节）。
 */
import type { RobotTeamLeg } from "@/lib/admin/robots-api";

export const C7_LEG_LABEL: Record<RobotTeamLeg, string> = { A: "A 组", B: "B 组" };

export const C7_TEAM_TEXT = {
  sponsor: "上级",
  changeSponsor: "改上级",
  none: "无",
  directs: "直推",
  directsExplain: "未分组的直推可以分到 A 组或 B 组，用于团队平衡奖励；分了就不能改。",
  people: (count: number) => `${count} 人`,
  createChild: "给它建下级",
  colRobot: "机器人",
  colRank: "团队等级",
  colStatus: "状态",
  colLeg: "团队平衡奖励分组",
  colAction: "操作",
  enabled: "已启用",
  disabled: "已停用",
  ungrouped: "未分组",
  assign: (leg: string) => `分到 ${leg}`,
  /** 补：空、读取失败。 */
  directsEmpty: "还没有直推",
  directsEmptyHint: "点「给它建下级」建一个。",
  readFailed: "直推加载失败",
  countUnknown: "人数没读到",
  /** 团队树（画板 08 ⑤） */
  tree: "团队树",
  treeSummary: (count: number, disabled: number) => disabled > 0 ? `${count} 人 · ${disabled} 人已停用` : `${count} 人`,
  show: "显示",
  levels: (n: number) => `${n} 层`,
  view: "查看",
  /** 补：树为空、树读取失败。 */
  treeEmpty: "还没有下级",
  treeFailed: "团队树加载失败",
  /** 分组确认（画板 08 ①） */
  legTitle: (member: string, leg: string) => `把「${member}」分到 ${leg}`,
  legImpact: (leg: string) => `分了不能改，之后它的业绩算进 ${leg}的团队平衡奖励。`,
  direct: "直推",
  legConfirm: (leg: string) => `确认分到 ${leg}`,
  /** 改上级（画板 08 ②③④） */
  sponsorTitle: (nickname: string) => `改「${nickname}」的上级`,
  sponsorImpact: "它在原上级下的团队平衡奖励分组作废，在新上级下为未分组。",
  sponsorImpactNone: "它在原上级下的团队平衡奖励分组作废；之后没有上级，它的业绩和奖励不再给任何上级结算。",
  sponsorImpactSame: "改了上级后，它在原上级下的团队平衡奖励分组作废，在新上级下为未分组。",
  /** 补：现在没有上级、改成有上级。 */
  sponsorImpactFirst: "之后它的业绩和奖励给新上级结算，在新上级下为未分组。",
  robot: "机器人",
  newSponsor: "新上级",
  newSponsorHelp: "只能选机器人，或者选「不要上级」",
  noSponsorOption: "不要上级",
  /** 补：候选框占位、搜索空和失败、还没选。 */
  searchPlaceholder: "搜索机器人的昵称或用户编码",
  searchEmpty: "没有匹配的机器人",
  searchFailed: "搜索失败",
  pickFirst: "先从候选里选新上级",
  sameSponsor: "和现在的上级一样",
  sponsorConfirm: "确认改上级",
} as const;

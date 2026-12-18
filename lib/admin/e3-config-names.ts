import { SKU_SERIES_NAMES, type SkuSeriesCode } from "./device-monthly-target";
import type { OpsSku } from "./platform-types";

/**
 * FEAT-DEV01 参与任务递减（每个系列一个开关）：值是「参与递减」或「免递减」。与 App 的 CAPACITY_EXEMPT_KINDS 对账（canon 哨兵）。
 * 页面上的名字是这个系列在商城在售的商品，读商品目录，不写死；手机和电脑共享不在商城卖，没有系列。
 */
export const APPLY_TO_SKUS: { kind: string; series?: SkuSeriesCode }[] = [
  { kind: "phone" },
  { kind: "cloud-share", series: "CLOUD_SHARE" },
  { kind: "pc-gpu" },
  { kind: "stellarbox-s1", series: "S1" },
  { kind: "stellarbox-pro", series: "PRO" },
  { kind: "stellarbox-pro-v2", series: "PRO_V2" },
  { kind: "stellarrack-p1", series: "RACK_P1" },
  { kind: "stellarrack-p2", series: "RACK_P2" },
];
export const APPLY_TO_KEYS = APPLY_TO_SKUS.map((s) => `E.device.capacity.applyTo.${s.kind}`);
export type ApplyTo = typeof APPLY_TO_SKUS[number];
export const onSaleNames = (s: ApplyTo, skus: OpsSku[]) => s.series ? skus.filter((sku) => sku.status === "on" && sku.publishBlocked !== true && sku.seriesCode === s.series).map((sku) => sku.name) : [];
/** 没有在售商品时写类别名。 */
export const applyToName = (s: ApplyTo, skus: OpsSku[]) => onSaleNames(s, skus).join("、") || (s.series ? `${SKU_SERIES_NAMES[s.series]} 系列` : s.kind === "phone" ? "手机" : "电脑共享");

export const applyToKeyName = (key: string, skus: OpsSku[]) => {
  const s = APPLY_TO_SKUS.find((item) => key.endsWith(`.${item.kind}`));
  return s ? applyToName(s, skus) : key;
};

/** E3 的名字：配置键 → 运营看到的名字。E3 页和审批页都用这一份。 */
export const E3_CONFIG_NAMES: Record<string, string> = {
  "E.device.capacity.band1DeltaPct": "前期每月变化",
  "E.device.capacity.band2DeltaPct": "中期每月变化",
  "E.device.capacity.band3DeltaPct": "后期每月变化",
  "E.device.capacity.floorPct": "产能下限",
  "E.device.capacity.subsidyDays": "新机任务补贴天数",
  "E.device.stageEarlyEnd": "前期到满几个月",
  "E.device.stageMidEnd": "中期到满几个月",
  "E.device.cycleMonths": "曲线画几个月",
  "E.tradein.enabled": "升级置换开关",
  "E.tradein.requireHigherPrice": "只能换更贵的新设备",
  "E.tradein.maxDevicesPerOrder": "每单最多抵扣台数",
  "E.tradein.eligibility": "谁能升级置换",
};
/** 缺项提示用：每个必需键都有中文名。 */
export const e3KeyName = (key: string, skus: OpsSku[]) => E3_CONFIG_NAMES[key]
  ?? (key.match(/ladder\.cut(\d)$/) ? `分档界线 ${key.slice(-1)}`
  : key.match(/ladder\.credit(\d)$/) ? `第 ${key.slice(-1)} 档抵扣比例`
  : key.startsWith("E.device.capacity.applyTo.") ? `${applyToKeyName(key, skus)} 是否逐月下降`
  : key.startsWith("E.device.taskLock.") ? "提示升级的月损失金额"
  : key);
/** 一项的值带单位，开关写开启、关闭。待批准、结果未知的说明共用。 */
const unitOf = (key: string) => /Pct$|ladder\./.test(key) ? "%" : key.startsWith("E.device.taskLock.") ? " USDT" : key.endsWith("subsidyDays") ? " 天"
  : /stageEarlyEnd|stageMidEnd|cycleMonths/.test(key) ? " 个月" : key.endsWith("maxDevicesPerOrder") ? " 台" : "";
export const e3ValueText = (key: string, value: string | undefined) => value === undefined ? "—" : value === "开" ? "开启" : value === "关" ? "关闭" : `${value}${unitOf(key)}`;

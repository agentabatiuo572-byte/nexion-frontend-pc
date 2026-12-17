import { rec, rows, str } from "./live-data";
import { readL2LiveStages } from "./l1-l2-live-data";
import { validL2CollectionDate, validL2CrossAnalysis, validL2RetentionDashboard } from "./l2-retention-contract";
import { isCanonicalL2StageEvents, L2_STAGE_EVENT_CONTRACT, validateL2FunnelEventBindings, validateL2LifecycleContract } from "./l2-stage-events-contract";

function finitePercent(value: unknown, allowNull = true) {
  if (allowNull && value == null) return true;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

function finiteCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function hasDetailedL2(raw: unknown) {
  const data = rec(raw);
  return data.available === true || ["funnel", "funnelExt", "cohorts", "curves", "crossAnalysis", "day7Kpi"]
    .some((key) => Object.prototype.hasOwnProperty.call(data, key));
}

export function isEmptyL2Cohort(raw: unknown) {
  const data = rec(raw);
  return data.available === false && data.reason === "NO_REGISTRATION_COHORT" && validL2CollectionDate(data.retentionCollectionFrom);
}

export function isReadableL2Overview(raw: unknown) {
  const data = rec(raw);
  return isStrictL2Dashboard(data) || (!hasDetailedL2(data) && (isEmptyL2Cohort(data)
    || ((data.available !== false || validL2CollectionDate(data.retentionCollectionFrom)) && readL2LiveStages(data).length > 0)));
}

export function isStrictL2Dashboard(raw: unknown): boolean {
  const data = rec(raw);
  const funnel = rows<Record<string, unknown>>(data.funnel);
  const extensions = rows<Record<string, unknown>>(data.funnelExt);
  const lifecycleStagesPresent = Object.prototype.hasOwnProperty.call(data, "stages");
  const canonicalStageCount: number = L2_STAGE_EVENT_CONTRACT.length;
  if (canonicalStageCount === 0 || funnel.length !== canonicalStageCount || extensions.length !== canonicalStageCount
    || !validL2RetentionDashboard(data)
    || !validL2CrossAnalysis(data.crossAnalysis, data.retentionCollectionFrom)
    || !isCanonicalL2StageEvents(data.stageEvents)
    || !validateL2FunnelEventBindings(data.funnel, data.stageEvents)
    || (lifecycleStagesPresent && !validateL2LifecycleContract(data))) return false;
  let previousUsers = Number.MAX_SAFE_INTEGER;
  for (let index = 0; index < funnel.length; index += 1) {
    const item = funnel[index];
    const ext = extensions[index];
    if (!item || !ext || !str(item.stage) || !str(item.lc) || !str(item.color) || !str(ext.plain)
      || !Array.isArray(ext.dwell) || ext.dwell.some((value) => !finiteCount(value))) return false;
    if (item.suppressed === true) {
      if (item.users != null || item.cvr != null || ext.suppressed !== true
        || ext.inflow != null || ext.lost != null || ext.dwell.length) return false;
      continue;
    }
    if (!finiteCount(item.users) || !finitePercent(item.cvr) || Number(item.users) > previousUsers) return false;
    previousUsers = Number(item.users);
  }
  const quality = rec(data.quality);
  return quality.sameUserJoin === true
    && quality.stageOrderEnforced === true
    && quality.incompleteRatesAreNull === true;
}

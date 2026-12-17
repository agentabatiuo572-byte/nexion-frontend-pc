import { decimalValues } from "./b0-decimal";
import { isInvitationCount, parseInvitationCoverage, type InvitationCounts } from "./invitation-read-contract";
import { invalidTeamResponse as invalid, parseTeamPublication, parseTeamStats, type TeamPublication, type TeamStats } from "./team-statistics";
import { isUserTimestamp } from "./user-presence-contract";
import type { CapabilityStatus } from "./support-home-capabilities";
import type { JsonRecord, User360Detail } from "./user360-client";

type Published = Extract<TeamPublication, { mode: "PUBLISHED" }>;
export type DetailTeam =
  | { mode: "READY"; publication: Published; stats: TeamStats }
  | { mode: "NO_STATS"; publication: Extract<TeamPublication, { mode: "NO_STATS" }>; counts: InvitationCounts }
  | { mode: "PENDING"; publication: Published }
  | { mode: "RELATION_ERROR"; publication: Omit<Published, "teamStatus"> & { teamStatus: "UNAVAILABLE" }; reason: NonNullable<TeamStats["reason"]> }
  | { mode: "ERROR" | "NO_ACCESS" | "LEGACY" | "OUT_OF_SCOPE" | "UPDATING" };

export type TeamProfile = User360Detail & { detailTeam: DetailTeam };

const metadata = ["teamVersion", "teamAsOf", "teamStatus", "teamLastUpdateFailed"];
const summaryKeys = [...metadata, "teamSize", "directTeamSize", "teamVolumeUsd"];
const accessKeys = ["vrank", "engagement", "notifications"] as const;

function record(value: unknown): value is JsonRecord {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function hidden(value: unknown) {
  return record(value) && (value.sourceStatus === "HIDDEN" || value.sourceStatus === "FORBIDDEN");
}

// B301 组金额走 BigDecimal.toString，整档副本走 toPlainString（例如 1E-8 与 0.00000001）。
function matchesAmount(copy: unknown, raw?: string) {
  if (raw === undefined) return copy === undefined;
  return typeof copy === "string" && /^\d+(?:\.\d+)?$/.test(copy)
    && decimalValues(copy, raw).difference === BigInt(0);
}

function firstPhaseCounts(team: JsonRecord): InvitationCounts {
  const { countStatus, countReasons, directCount, teamSize } = team;
  const failed: InvitationCounts = { status: "FAILED", reasons: [], direct: null, indirect: null };
  try {
    const coverage = parseInvitationCoverage({ status: countStatus, reasons: countReasons });
    if (coverage.status !== "AVAILABLE") return { ...failed, ...coverage };
    if (isInvitationCount(directCount) && isInvitationCount(teamSize) && directCount <= teamSize) {
      return { ...coverage, direct: directCount, indirect: teamSize - directCount };
    }
  } catch { /* 一期人数缺损不改变二期未发布的事实。 */ }
  return failed;
}

// 详情的异常根没有 teamStats，只有 countReasons。列表行仍由 parseTeamRow 严格校验。
function readProjection(detail: JsonRecord, expected?: string, growthCapability?: CapabilityStatus): DetailTeam {
  const { team, summary, referral } = detail;
  if (hidden(team) || hidden(referral)) return { mode: "NO_ACCESS" };
  if (!team && !referral && !accessKeys.some(key => detail[key] && !hidden(detail[key]))
      && !summaryKeys.some(key => record(summary) && Object.hasOwn(summary, key))) return { mode: "NO_ACCESS" };
  if (!record(team) || !record(summary) || !record(referral)
      || metadata.some(key => team[key] !== summary[key])
      || team.sourceStatus !== referral.sourceStatus
      || summary.teamSize !== (team.teamSize ?? null) || summary.teamVolumeUsd !== (team.teamVolumeUsd ?? null)
      || ["teamSize", "directCount", "withinRewardRange", "beyondRewardRange", "teamVolumeUsd", "countStatus"]
        .some(key => (team[key] ?? null) !== (referral[key] ?? null))) invalid();

  const { teamVersion, teamAsOf, teamLastUpdateFailed, teamStatus, countReasons } = team;
  if (team.sourceStatus === "UNAVAILABLE" && teamVersion != null) {
    if (team.teamStats != null || team.teamSize != null || team.teamVolumeUsd != null
        || !Array.isArray(countReasons) || countReasons.length !== 1) invalid();
    const reason = countReasons[0];
    if (!Array.isArray(referral.countReasons) || referral.countReasons.length !== 1 || referral.countReasons[0] !== reason) invalid();
    if (teamStatus === "PENDING" && reason === "PENDING") {
      const publication = parseTeamPublication(team, expected, true);
      if (publication.mode !== "PUBLISHED") invalid();
      return { mode: "PENDING", publication };
    }
    if (teamStatus !== "UNAVAILABLE" || typeof teamVersion !== "string" || !teamVersion.trim()
        || (expected !== undefined && expected !== teamVersion) || typeof teamLastUpdateFailed !== "boolean"
        || !isUserTimestamp(teamAsOf) || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(teamAsOf)
        || !["CYCLE", "ENVIRONMENT_CONFLICT", "UNKNOWN_ENVIRONMENT"].includes(reason)) invalid();
    return { mode: "RELATION_ERROR", reason, publication: { mode: "PUBLISHED", teamVersion, teamAsOf, teamLastUpdateFailed, teamStatus } };
  }

  const publication = parseTeamPublication(team, expected);
  if (publication.mode === "NO_STATS") {
    if (team.sourceStatus !== "UNAVAILABLE" || team.teamStats != null || team.teamVolumeUsd != null) invalid();
    return { mode: "NO_STATS", publication, counts: firstPhaseCounts(team) };
  }
  const stats = parseTeamStats(team.teamStats, growthCapability);
  if (team.sourceStatus !== "READY" || stats.reason || team.countStatus !== "AVAILABLE"
      || !Array.isArray(countReasons) || countReasons.length || team.teamSize !== stats.total.count
      || team.directCount !== stats.direct.count || team.withinRewardRange !== stats.firstSeven.count
      || team.beyondRewardRange !== stats.beyondSeven.count || stats.firstSeven.count! + stats.beyondSeven.count! !== stats.total.count
      || !matchesAmount(team.teamVolumeUsd, stats.total.amountUsdt)
      || !Array.isArray(referral.countReasons) || referral.countReasons.length) invalid();
  return { mode: "READY", publication: { ...publication, growthCapability }, stats };
}

export function parseDetailTeam(detail: User360Detail, support: boolean, expected?: string, growthCapability?: CapabilityStatus): DetailTeam {
  if (detail.robot === true || detail.profile?.robot === true) return { mode: "NO_ACCESS" };
  if (support && detail.acquisition?.h5DownloadClicks?.notCounted === "SANDBOX") return { mode: "OUT_OF_SCOPE" };
  try {
    return readProjection(detail, expected, growthCapability);
  } catch {
    // 统计投影不完整只阻断推荐团队，档案其余字段仍走原有契约。
    return { mode: "ERROR" };
  }
}

// 局部重读只替换团队投影，不能把整档重读时间、会话、资金等一起换掉。
export function withDetailTeam(current: User360Detail, detailTeam: DetailTeam, source: User360Detail = current): TeamProfile {
  const next: TeamProfile = { ...current, detailTeam };
  const { mode } = detailTeam;
  const hidden = mode === "NO_ACCESS";
  const ready = mode === "READY" || mode === "LEGACY";
  const section = hidden ? null : { sourceStatus: mode === "ERROR" ? "ERROR" : "UNAVAILABLE" };
  next.team = ready ? source.team : section;
  next.referral = ready ? source.referral : section;
  if (hidden) for (const key of accessKeys) next[key] = null;
  if (current.summary) {
    next.summary = { ...current.summary };
    for (const key of summaryKeys) {
      if (ready && source.summary && Object.hasOwn(source.summary, key)) next.summary[key] = source.summary[key];
      else delete next.summary[key];
    }
    if (hidden) delete next.summary.unreadNotificationCount;
  }
  if (record(current.hub)) {
    const hub: JsonRecord = { ...current.hub, referral: next.referral };
    if (hidden) for (const key of ["engagement", "vrank", "notification"]) delete hub[key];
    next.hub = hub;
  }
  return next;
}

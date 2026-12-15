"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock3,
  FlaskConical,
  Info,
  Lock,
  RefreshCw,
  TriangleAlert,
  User,
  UserX,
} from "lucide-react";
import { Button, StatusTag } from "@/app/components/rd";
import { operatorNicknameText } from "@/lib/admin/brand-copy";
import {
  businessZone,
  formatBusinessTimeCompact,
  formatBusinessTimeFull,
  subscribeBusinessZone,
} from "@/lib/admin/business-time";
import { formatAccountStatus } from "@/lib/admin/c1-detail-display";
import type { AnalysisAncestor, AnalysisChain, AnalysisScope, TeamAnalysis } from "@/lib/admin/team-analysis-client";
import type { TeamAnalysisModel } from "./use-team-analysis";

type ActiveModel = Extract<TeamAnalysisModel, { state: "active" }>;

function firstGlyph(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "用";
  return Array.from(trimmed)[0] ?? "用";
}

function chainUnknownDetail(reason: string, rootReady: boolean): string {
  const tail = rootReady ? "；不影响下面的团队数。" : "。";
  const upper = reason.trim().toUpperCase();
  if (upper === "CYCLE") return `邀请关系存在成环异常，系统确定不了他的上级${tail}`;
  if (upper === "ENVIRONMENT_CONFLICT") return `邀请关系存在跨测试与正式环境冲突，系统确定不了他的上级${tail}`;
  if (upper === "UNKNOWN_ENVIRONMENT") return `邀请关系环境数据异常，系统确定不了他的上级${tail}`;
  if (upper === "CHAIN_READ_FAILED" || /^[A-Z0-9_]+$/.test(upper)) {
    return `上级邀请关系暂时无法确认，系统确定不了他的上级${tail}`;
  }
  const clean = reason.trim().replace(/[。；.;]+$/, "");
  return `${clean}${tail}`;
}

export function defaultAncestorHref(
  scope: AnalysisScope,
  ancestor: Extract<AnalysisAncestor, { navigable: true }>,
): string {
  return scope === "support"
    ? `/service/customers/${encodeURIComponent(ancestor.targetId)}/team`
    : `/users/search/${encodeURIComponent(ancestor.targetId)}/team`;
}

function AncestorNode({
  ancestor,
  roleLabel,
  scope,
  ancestorHref,
}: {
  ancestor: AnalysisAncestor;
  roleLabel?: string;
  scope: AnalysisScope;
  ancestorHref?: (ancestor: Extract<AnalysisAncestor, { navigable: true }>) => string | null;
}) {
  if (ancestor.state === "DELETED") {
    return (
      <span className="ta-cn is-del" title={`${ancestor.userNo} · 已删除，无法查看团队分析`}>
        <span className="ta-ca" aria-hidden>
          <UserX size={14} strokeWidth={1.9} />
        </span>
        <span className="ta-ct">
          <span className="ta-cn-cd">{ancestor.userNo}</span>
          <span className="ta-k">已删除</span>
        </span>
        {roleLabel && <span className="ta-rl">{roleLabel}</span>}
      </span>
    );
  }

  const name = operatorNicknameText(ancestor.nickname ?? "");
  const shownName = name || ancestor.userNo;
  const glyph = firstGlyph(name || ancestor.userNo);

  if (ancestor.navigable) {
    const href = ancestorHref ? ancestorHref(ancestor) : defaultAncestorHref(scope, ancestor);
    if (href) {
      return (
        <Link
          className="ta-cn is-link"
          href={href}
          prefetch={false}
          aria-label={`打开 ${shownName}（${ancestor.userNo}）的团队分析`}
          title={`${shownName} ${ancestor.userNo} · 点开看他的团队分析`}
        >
          <span className="ta-ca" aria-hidden>{glyph}</span>
          <span className="ta-ct">
            <span className="ta-cn-nm">{shownName}</span>
            <span className="ta-cn-cd">{ancestor.userNo}</span>
          </span>
          {roleLabel && <span className="ta-rl">{roleLabel}</span>}
        </Link>
      );
    }
  }

  return (
    <span
      className="ta-cn is-oos"
      title={`${shownName} ${ancestor.userNo} · 不在你的查看范围内，不能打开团队分析`}
      aria-label={`${shownName}（${ancestor.userNo}），不在你的查看范围内`}
    >
      <span className="ta-ca" aria-hidden>{glyph}</span>
      <span className="ta-ct">
        <span className="ta-cn-nm is-plain">{shownName}</span>
        <span className="ta-cn-cd">{ancestor.userNo}</span>
      </span>
      <span className="ta-oos-tag">
        <Lock size={10} strokeWidth={2.1} aria-hidden />
        范围外
      </span>
      {roleLabel && <span className="ta-rl">{roleLabel}</span>}
    </span>
  );
}

function SelfNode({
  name,
  userNo,
}: {
  name: string | null;
  userNo: string | null;
}) {
  if (!name) {
    return (
      <span className="ta-cn is-self">
        <span className="ta-ca" aria-hidden>
          <User size={14} strokeWidth={2} />
        </span>
        <span className="ta-ct">
          <span className="ta-cn-nm">本人</span>
          {userNo && <span className="ta-cn-cd">{userNo}</span>}
        </span>
      </span>
    );
  }
  return (
    <span className="ta-cn is-self">
      <span className="ta-ca" aria-hidden>{firstGlyph(name)}</span>
      <span className="ta-ct">
        <span className="ta-cn-nm">{name}</span>
        <span className="ta-cn-cd">{userNo ? `本人 · ${userNo}` : "本人"}</span>
      </span>
    </span>
  );
}

function LineageStrip({
  analysisState,
  analysisData,
  selfName,
  selfUserNo,
  scope,
  ancestorHref,
}: {
  analysisState: ActiveModel["analysis"]["state"];
  analysisData: TeamAnalysis | null;
  selfName: string | null;
  selfUserNo: string | null;
  scope: AnalysisScope;
  ancestorHref?: (ancestor: Extract<AnalysisAncestor, { navigable: true }>) => string | null;
}) {
  const [chainExpanded, setChainExpanded] = useState(false);

  if (analysisState === "not-open" || (analysisState === "failed" && !analysisData)) {
    return null;
  }

  if (analysisState === "loading" && !analysisData) {
    return (
      <div className="ta-lin" aria-busy="true">
        <div className="ta-lin-lab">
          <b>上级链路</b>
        </div>
        <div className="ta-chain" aria-hidden>
          <span className="ta-sk is-h44" style={{ width: 150 }} />
          <span className="ta-sk is-h44" style={{ width: 120 }} />
          <span className="ta-sk is-h44" style={{ width: 150 }} />
          <span className="ta-sk is-h44" style={{ width: 150 }} />
          <span className="ta-sk is-h44" style={{ width: 160 }} />
        </div>
      </div>
    );
  }

  if (!analysisData) return null;

  if (analysisData.rootStatus === "NO_STATS") {
    return (
      <div className="ta-lin is-msg">
        <div className="ta-lin-lab">
          <b>上级链路</b>
        </div>
        <div className="ta-lm">
          <span className="ta-lm-ico" aria-hidden>
            <Info size={16} strokeWidth={1.9} />
          </span>
          <div>
            <b>团队统计暂不可用</b>
          </div>
        </div>
      </div>
    );
  }

  if (analysisData.rootStatus === "PENDING") {
    return (
      <div className="ta-lin is-msg">
        <div className="ta-lin-lab">
          <b>上级链路</b>
        </div>
        <div className="ta-lm">
          <span className="ta-lm-ico" aria-hidden>
            <Clock3 size={16} strokeWidth={1.9} />
          </span>
          <div>
            <b>待统计，下一份统计后出现</b>
          </div>
        </div>
      </div>
    );
  }

  if (!("chain" in analysisData)) return null;
  const chain: AnalysisChain = analysisData.chain;

  if (chain.state === "NONE") {
    return (
      <div className="ta-lin is-msg">
        <div className="ta-lin-lab">
          <b>上级链路</b>
        </div>
        <div className="ta-chain">
          <SelfNode name={selfName} userNo={selfUserNo} />
          <span className="ta-no-inviter-note">没有邀请人，是最上层</span>
        </div>
      </div>
    );
  }

  if (chain.state === "UNKNOWN") {
    return (
      <div className="ta-lin is-msg">
        <div className="ta-lin-lab">
          <b>上级链路</b>
        </div>
        <div className="ta-lm is-warn" role="status">
          <span className="ta-lm-ico" aria-hidden>
            <TriangleAlert size={16} strokeWidth={1.9} />
          </span>
          <div>
            <b>上级链路无法确认</b>
            <p>{chainUnknownDetail(chain.reason, analysisData.rootStatus === "READY")}</p>
          </div>
        </div>
      </div>
    );
  }

  const ancestors = chain.ancestors;
  const total = ancestors.length;
  const canFold = total > 5;
  const hiddenCount = canFold ? total - 4 : 0;
  const middleHidden = canFold ? ancestors.slice(1, total - 3) : [];
  const arrow = <ChevronRight size={14} strokeWidth={2} aria-hidden />;

  const roleFor = (index: number) => {
    if (total === 1) return "直接邀请人";
    if (index === 0) return "最上层";
    if (index === total - 1) return "直接邀请人";
    return undefined;
  };

  return (
    <div className="ta-lin">
      <div className="ta-lin-lab">
        <b>上级链路</b>
        <span>{total} 位上级</span>
      </div>
      <div className="ta-chain" aria-label={`上级链路，共 ${total} 位上级`}>
        {canFold && !chainExpanded ? (
          <>
            <AncestorNode
              ancestor={ancestors[0]}
              roleLabel="最上层"
              scope={scope}
              ancestorHref={ancestorHref}
            />
            <span className="ta-step">
              <span className="ta-ar" aria-hidden>{arrow}</span>
              <button
                type="button"
                className="ta-cn-mid"
                aria-expanded={false}
                onClick={() => setChainExpanded(true)}
              >
                <span className="ta-stack" aria-hidden>
                  {middleHidden.slice(0, 6).map((item) => (
                    <i key={item.userNo} className={item.state === "DELETED" ? "is-del" : undefined} />
                  ))}
                </span>
                中间 {hiddenCount} 位
                <ChevronDown size={13} strokeWidth={2} aria-hidden />
              </button>
            </span>
            {ancestors.slice(-3).map((item, offset) => {
              const realIdx = total - 3 + offset;
              return (
                <span key={item.userNo} className="ta-step">
                  <span className="ta-ar" aria-hidden>{arrow}</span>
                  <AncestorNode
                    ancestor={item}
                    roleLabel={roleFor(realIdx)}
                    scope={scope}
                    ancestorHref={ancestorHref}
                  />
                </span>
              );
            })}
            <span className="ta-step">
              <span className="ta-ar is-to" aria-hidden>
                <ChevronRight size={14} strokeWidth={2.4} />
              </span>
              <SelfNode name={selfName} userNo={selfUserNo} />
            </span>
          </>
        ) : (
          <>
            {ancestors.map((item, idx) => {
              const node = (
                <AncestorNode
                  ancestor={item}
                  roleLabel={roleFor(idx)}
                  scope={scope}
                  ancestorHref={ancestorHref}
                />
              );
              if (idx === 0) return <span key={item.userNo} className="ta-step">{node}</span>;
              return (
                <span key={item.userNo} className="ta-step">
                  <span className="ta-ar" aria-hidden>{arrow}</span>
                  {node}
                </span>
              );
            })}
            <span className="ta-step">
              <span className="ta-ar is-to" aria-hidden>
                <ChevronRight size={14} strokeWidth={2.4} />
              </span>
              <SelfNode name={selfName} userNo={selfUserNo} />
            </span>
            {canFold && (
              <button
                type="button"
                className="ta-collapse"
                aria-expanded={true}
                onClick={() => setChainExpanded(false)}
              >
                <ChevronUp size={13} strokeWidth={2} aria-hidden />
                收起
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function TeamAnalysisIdentityCard({
  model,
  ancestorHref,
}: {
  model: ActiveModel;
  ancestorHref?: (ancestor: Extract<AnalysisAncestor, { navigable: true }>) => string | null;
}) {
  const zoneLabel = useSyncExternalStore(subscribeBusinessZone, businessZone, businessZone).label;
  const { identity, analysis, scope, userNo } = model;
  const user = identity.data;
  const isSandbox = Boolean(analysis.data?.root.sandbox);

  const selfName = user ? (operatorNicknameText(user.nickname ?? "") || user.userNo) : null;
  const selfCode = user?.userNo ?? userNo;

  const analysisStillNormal = analysis.state === "ready" || analysis.state === "refreshing" || analysis.state === "stale" || analysis.state === "loading";
  const identityErr = identity.error
    ?.trim()
    .replace(/[。.;；，,]*请重试[。.;；]*$/, "")
    .replace(/[。.;；]+$/, "")
    .trim();

  return (
    <section className="rd-panel ta-idp" aria-label={scope === "support" ? "被看的客户" : "被看的用户"} data-identity={identity.state}>
      {identity.state === "loading" && !user ? (
        <div className="ta-idrow" aria-busy="true">
          <span className="ta-sk is-av" />
          <div className="ta-skl" style={{ gap: 8, width: 420, maxWidth: "100%" }}>
            <span className="ta-sk is-h20 is-w60" />
            <span className="ta-sk is-w40" />
          </div>
        </div>
      ) : user ? (
        <div className="ta-idrow">
          <span className="ta-av" aria-hidden>{firstGlyph(selfName ?? user.userNo)}</span>
          <span className="ta-id-name">{selfName}</span>
          {(() => {
            const st = formatAccountStatus(user.status);
            return <StatusTag tone={st.tone} icon={st.icon} filled>{st.label}</StatusTag>;
          })()}
          <span className="ta-lvlp">
            用户分层 <b>{user.userLevel || "—"}</b>
            <i aria-hidden />
            团队等级 <b>{user.vRank || "—"}</b>
          </span>
          <span className="ta-id-meta">
            <span className="ta-mono">{user.userNo}</span>
            <i aria-hidden />
            <span>
              注册于{" "}
              <time
                dateTime={user.registeredAt || undefined}
                title={user.registeredAt ? `${formatBusinessTimeFull(user.registeredAt, "—")}（${zoneLabel}）` : undefined}
              >
                {formatBusinessTimeCompact(user.registeredAt, "—")}
              </time>
            </span>
            {isSandbox && (
              <>
                <i aria-hidden />
                <StatusTag tone="neutral" icon={FlaskConical} filled>测试环境</StatusTag>
              </>
            )}
          </span>
        </div>
      ) : (
        <div className="ta-idrow" role="alert">
          <span className="ta-av is-fallback" aria-hidden>
            <User size={18} strokeWidth={1.9} />
          </span>
          {selfCode && <span className="ta-id-fail-code">{selfCode}</span>}
          <StatusTag tone="warn" filled>身份信息加载失败</StatusTag>
          <span className="ta-id-fail-text">
            {(() => {
              const base = analysisStillNormal
                ? "名字、账户状态、等级和注册时间这次没读出来，下面的团队数照常"
                : "名字、账户状态、等级和注册时间这次没读出来";
              return identityErr ? `${base} · ${identityErr}。` : `${base}。`;
            })()}
          </span>
          <span className="ta-id-retry">
            <Button
              size="sm"
              icon={<RefreshCw size={13} aria-hidden />}
              loading={identity.busy}
              aria-label="重试读取身份信息"
              onClick={identity.retry}
            >
              重试
            </Button>
          </span>
        </div>
      )}

      <LineageStrip
        analysisState={analysis.state}
        analysisData={analysis.data}
        selfName={selfName}
        selfUserNo={selfCode}
        scope={scope}
        ancestorHref={ancestorHref}
      />
    </section>
  );
}

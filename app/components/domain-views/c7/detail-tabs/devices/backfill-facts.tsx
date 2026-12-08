/**
 * 补历史收益的结果行（画板 07 ⑤）：成功面板和被拒时的「已入账部分」（R8C2-04）用同一组 Fact 行。
 * lead 只给成功面板：关键数字只放在关键信息区第一行（VS-102），被拒的确认框和待确认条里不放大。
 */
import { Fact, Facts } from "@/app/components/rd";
import { amountDisplay } from "@/lib/format";
import type { RobotBackfillResult } from "@/lib/admin/robots-api";
import { C7_DEVICES_TEXT as T } from "./text";
import "../devices.css";

export function C7BackfillFacts({ result, lead = false }: { result: RobotBackfillResult; lead?: boolean }) {
  const referral = Number(result.referralUsdt) === 0 && Number(result.referralUvt) === 0
    ? T.referralNone : T.referral(amountDisplay(result.referralUsdt), amountDisplay(result.referralUvt));
  return (
    <Facts>
      {lead
        ? <Fact k={T.credited} lead unit={T.unitDay}>{String(result.creditedDays)}</Fact>
        : <Fact k={T.credited}>{`${result.creditedDays} ${T.unitDay}`}</Fact>}
      <Fact k={T.skipped}>{`${result.skippedDays} ${T.unitDay}`}</Fact>
      <Fact k={T.toBalance}>{`${amountDisplay(result.usdt)} USDT · ${amountDisplay(result.uvt)} UVT`}</Fact>
      <Fact k={T.toSponsor}>{referral}</Fact>
    </Facts>
  );
}

/** 被拒前已入账的部分：creditedDays 大于 0 才有；是 0 或没有汇总时只留拒绝那句话（text.ts backfillRejected）。确认框和待确认条同一个样子。 */
export function C7BackfillCredited({ result }: { result?: RobotBackfillResult }) {
  if (!result || result.creditedDays === 0) return null;
  return (
    <section className="c7-backfill-credited">
      <h3 className="c7-backfill-credited-title">{T.creditedPart}</h3>
      <C7BackfillFacts result={result} />
    </section>
  );
}

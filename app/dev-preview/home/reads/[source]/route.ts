import { foldsDataset } from "../../folds-fixtures";

const failure = (status: number, message: string) => Response.json({ code: status, message }, { status });

/** 独立的开发样本读源，预览的刷新和重试可以观察到各自的网络请求。 */
export async function GET(request: Request, { params }: { params: Promise<{ source: string }> }) {
  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });

  const { source } = await params;
  const query = new URL(request.url).searchParams;
  const state = query.get("state") ?? "";
  const fixture = foldsDataset(state, query.get("base") ?? undefined);
  const attempt = Number(query.get("attempt"));
  const unavailable = "服务暂时不可用，请稍后重试。";
  const success = (data: unknown) => Response.json({ code: 0, data }, { headers: { "Cache-Control": "no-store" } });

  switch (source) {
    case "funnel":
      return success(fixture.funnel);
    case "kpi":
      if (state === "kpi-denied" || state === "fold-errors") return failure(403, "无权限访问");
      if (state === "kpi-error") {
        if (attempt === 1) return failure(503, unavailable);
        if (attempt === 3) return success(fixture.kpis.map((row) => row.n === 2 ? { ...row, value: "49.1%", series: [...row.series.slice(0, -1), 49.1] } : row));
        if (attempt >= 4) return success([]);
      }
      return success(fixture.kpis);
    case "redemption":
      if (state === "redemption-denied") return failure(403, "无权限访问");
      if (state === "fold-errors" && attempt === 1) return failure(503, unavailable);
      return success(fixture.redemption);
    case "business":
      if (state === "biz-error" && attempt === 1) return failure(503, unavailable);
      if (state === "biz-error" || state === "reg-day1") {
        return success(Object.fromEntries(Object.entries(fixture.summaries).map(([period, summary]) => [
          period, { ...summary, blocks: { registrations: summary.blocks.registrations } },
        ])));
      }
      return success(fixture.summaries);
    default:
      return new Response(null, { status: 404 });
  }
}

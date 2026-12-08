import { proxyDailyReport } from "../../_proxy";

async function mutate(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d*$/.test(id)) return Response.json({ code: 404, message: "DAILY_REPORT_REMARK_NOT_FOUND", data: null }, { status: 404 });
  return proxyDailyReport(request, `/remarks/${id}`);
}

export { mutate as PUT, mutate as DELETE };

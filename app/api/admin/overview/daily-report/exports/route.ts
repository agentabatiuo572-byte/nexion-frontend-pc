import { proxyDailyReport } from "../_proxy";

export function POST(request: Request) {
  return proxyDailyReport(request, "/exports");
}

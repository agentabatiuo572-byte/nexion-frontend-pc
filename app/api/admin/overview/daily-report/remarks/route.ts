import { proxyDailyReport } from "../_proxy";

export function GET(request: Request) {
  return proxyDailyReport(request, "/remarks");
}

export function POST(request: Request) {
  return proxyDailyReport(request, "/remarks");
}

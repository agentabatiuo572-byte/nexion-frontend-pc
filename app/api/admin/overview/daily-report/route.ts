import { proxyDailyReport } from "./_proxy";

export function GET(request: Request) {
  return proxyDailyReport(request);
}

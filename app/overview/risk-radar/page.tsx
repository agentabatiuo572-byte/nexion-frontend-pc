import RiskRadarPage from "@/app/_console/overview/risk-radar/page";

// Keep the Flight response's rendered search in sync with this visit's URL.
// A static response caches the first canonical URL under an empty query.
export const dynamic = "force-dynamic";

export default function Page() {
  return <RiskRadarPage />;
}

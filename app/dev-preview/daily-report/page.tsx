import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DailyReportPreview } from "./preview";

/** 经营日报（B6）的开发预览，只在 next dev 下出现。 */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><DailyReportPreview /></Suspense>;
}

import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DustRecordsPreview } from "./preview";

/** D1「粉尘记录」开发样张页，只在 next dev 下出现。 */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><DustRecordsPreview /></Suspense>;
}

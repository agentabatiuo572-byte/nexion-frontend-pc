import { Suspense } from "react";
import { notFound } from "next/navigation";
import { HomePreview } from "./preview";

/** 今日概览 v3 首屏的开发预览，只在 next dev 下出现。 */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><HomePreview /></Suspense>;
}

import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ChartsPreview } from "./preview";

/** 全站共用进度条与柱状图弱化的开发样张页，只在 next dev 下出现。 */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Suspense><ChartsPreview /></Suspense>;
}

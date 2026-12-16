import { Suspense } from "react";
import { notFound } from "next/navigation";
import { SupportHomePreview } from "./preview";

/** 客服版今日概览（本人 / 主管）共用块开发预览，仅在 next dev 下出现。 */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <Suspense>
      <SupportHomePreview />
    </Suspense>
  );
}

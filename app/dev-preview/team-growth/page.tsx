import { Suspense } from "react";
import { notFound } from "next/navigation";
import { TeamGrowthPreview } from "./preview";

/** 团队裂变第四期（近 7 / 30 天新增）开发预览页，仅在 next dev 下出现。 */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <Suspense>
      <TeamGrowthPreview />
    </Suspense>
  );
}

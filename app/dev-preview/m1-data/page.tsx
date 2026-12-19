import { Suspense } from "react";
import { notFound } from "next/navigation";
import { M1DataPreview } from "./preview";

/** M1 客服工作台「数据」页签 · 客服经营数据开发预览页，仅在 next dev 下出现。 */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <Suspense>
      <M1DataPreview />
    </Suspense>
  );
}

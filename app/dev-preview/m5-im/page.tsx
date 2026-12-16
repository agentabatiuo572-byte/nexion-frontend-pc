import { Suspense } from "react";
import { notFound } from "next/navigation";
import { M5ImPreview } from "./preview";

/** M5 客服接待名册、客服接待设置弹窗与 M1 客服工作台本人 IM 条开发样张页，只在 next dev 下出现。 */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <Suspense>
      <M5ImPreview />
    </Suspense>
  );
}

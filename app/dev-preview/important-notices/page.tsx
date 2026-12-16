import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ImportantNoticesPreview } from "./preview";

/** 重要消息弹窗（I9）的开发预览，只在 next dev 下出现。 */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <Suspense>
      <ImportantNoticesPreview />
    </Suspense>
  );
}

import { Suspense } from "react";
import { notFound } from "next/navigation";
import { M1PresetsPreview } from "./preview";

/** M1 列组合按钮与合并期间业绩面板的开发样张页，仅在 next dev 下出现。 */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <Suspense>
      <M1PresetsPreview />
    </Suspense>
  );
}

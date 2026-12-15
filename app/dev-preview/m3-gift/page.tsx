import { Suspense } from "react";
import { notFound } from "next/navigation";
import { M3GiftPreview } from "./preview";

/** M3 客户资料「礼品码」块开发样张页，只在 next dev 下出现。 */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <Suspense>
      <M3GiftPreview />
    </Suspense>
  );
}

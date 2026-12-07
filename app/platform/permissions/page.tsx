import A8PermissionsPage from "@/app/_console/platform/permissions/page";

export const dynamic = "force-dynamic";

/** A8 权限清单服务路由（照 app/[domain]/[module]/page.tsx 活形态，外壳在根布局，非 A5 裸页坑）。 */
export default function Page() {
  return <A8PermissionsPage />;
}

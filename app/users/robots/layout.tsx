import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { readAdminAccessToken } from "@/lib/admin/require-password-change-cleared";

export default async function RobotsLayout({ children }: { children: React.ReactNode }) {
  if (!readAdminAccessToken(await cookies())) redirect("/");
  return children;
}

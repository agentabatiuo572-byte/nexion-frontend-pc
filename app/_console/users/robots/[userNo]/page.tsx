"use client";

import { useParams } from "next/navigation";
import { C7DetailShell } from "@/app/components/domain-views/c7/c7-detail-shell";

export default function RobotDetailPage() {
  const { userNo } = useParams<{ userNo: string }>();
  const code = decodeURIComponent(userNo);
  return <C7DetailShell key={code} userNo={code} />;
}

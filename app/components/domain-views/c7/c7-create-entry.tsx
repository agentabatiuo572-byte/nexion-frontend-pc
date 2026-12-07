"use client";

/**
 * 新建抽屉的打开方式：页面调 useC7CreateEntry()，把 drawer 渲染在页面里，按钮调 openCreate()。
 *
 * const create = useC7CreateEntry();
 * <Button variant="primary" onClick={() => create.openCreate()}>新建机器人</Button>
 * <Button onClick={() => create.openCreate({ sponsor: { userId, userNo, nickname } })}>给它建下级</Button>
 * {create.drawer}
 *
 * 建成后跳到新机器人的详情页（画板 03 ④）。
 */
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import type { RobotRef } from "@/lib/admin/robots-api";
import { C7CreateDrawer } from "./c7-create-drawer";
import { c7DetailPath } from "./c7-text";

export type C7OpenCreate = (options?: { sponsor?: RobotRef }) => void;

export function useC7CreateEntry() {
  const router = useRouter();
  const [open, setOpen] = useState<{ sponsor?: RobotRef } | null>(null);
  const openCreate = useCallback<C7OpenCreate>((options) => setOpen({ sponsor: options?.sponsor }), []);
  const drawer = open && (
    <C7CreateDrawer sponsor={open.sponsor} onClose={() => setOpen(null)}
      onCreated={(userNo) => { setOpen(null); router.push(c7DetailPath(userNo)); }} />
  );
  return { openCreate, drawer };
}

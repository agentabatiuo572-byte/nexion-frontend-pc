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
import { resumePageNavigation } from "@/app/components/domain-views/i-tabs/i5-writes";
import { pageNavigation } from "@/lib/nav/leave-navigation";
import { C7CreateDrawer, type C7CreateSponsor } from "./c7-create-drawer";
import { c7CanWrite, useC7CommandJournal, type C7Reopen } from "./c7-command";
import { C7_TEXT, c7DetailHref } from "./c7-text";

export type C7OpenCreate = (options?: { sponsor?: C7CreateSponsor }) => void;

export function useC7CreateEntry(writeBlocked?: string, getReturnTo?: () => string | undefined) {
  const router = useRouter();
  const { originals } = useC7CommandJournal();
  const createLocked = originals.some((row) => row.kind === "CREATE");
  const [open, setOpen] = useState<{ sponsor?: C7CreateSponsor; recovery?: C7Reopen<"CREATE"> } | null>(null);
  const openCreate = useCallback<C7OpenCreate>((options) => {
    if (c7CanWrite() && !createLocked && !writeBlocked) setOpen({ sponsor: options?.sponsor });
  }, [createLocked, writeBlocked]);
  const reopen = (recovery: C7Reopen<"CREATE">) => { if (c7CanWrite()) setOpen({ recovery }); };
  const drawer = open && (
    <C7CreateDrawer key={open.recovery?.original.commandKey} sponsor={open.sponsor} recovery={open.recovery}
      writeBlocked={writeBlocked} onClose={() => setOpen(null)}
      onCreated={(userNo) => { setOpen(null); resumePageNavigation(pageNavigation(router, c7DetailHref(userNo, getReturnTo?.()))); }} />
  );
  return { openCreate, drawer, reopen, blockedReason: createLocked ? C7_TEXT.writeLocked : writeBlocked };
}

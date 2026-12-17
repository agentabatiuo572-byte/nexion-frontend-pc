"use client";

/**
 * PageGuide「这页怎么用」（CP-89，TX-37）。PageHeader 按 pageId 自动放入口，内容写在
 * lib/admin/page-guides/，没有内容的页不显示入口。
 *
 * 第一次来时入口的书本图标上有一个进行中蓝的小圆点，悬停和聚焦时提示「第一次来，可以先看这里」，读屏从 aria-describedby 读到；
 * 不抢焦点、不自动打开、不盖住内容。打开一次抽屉后按账号和页面记住，不再出现；读不到记忆时当已看过，不反复打扰。
 * 提示气泡受控：圆点不在时不打开（Radix 打开时会把气泡的 id 拼进 aria-describedby，气泡不渲染就成了空引用）；
 * 气泡开着时读屏读气泡，关着时读 hidden 的那句，不读两遍，也不在按钮后面按顺序再读一遍。
 */
import { useCallback, useEffect, useId, useState } from "react";
import dynamic from "next/dynamic";
import * as Tooltip from "@radix-ui/react-tooltip";
import { BookOpen } from "lucide-react";
import { hasPageGuide, type PageGuideContent, type PageGuideExtra } from "@/lib/admin/page-guides";
import { useAdminAuth } from "@/lib/store/admin-auth";
import { DomainModuleBoundary, DomainModuleLoading } from "../domain-views/domain-module-state";

const GuideDrawer = dynamic(() => import("./page-guide-drawer"), { loading: DomainModuleLoading });

function seenKey(adminId: number | undefined, pageId: string) {
  return `nexion-admin-page-guide-seen-v1:${adminId ?? "anonymous"}:${pageId}`;
}

export function PageGuide({
  pageId,
  guideId = pageId,
  extra,
  content,
  open: controlledOpen,
  onOpenChange,
}: {
  pageId: string;
  guideId?: string;
  extra?: PageGuideExtra;
  content?: PageGuideContent;
  /** 可选受控开关：供空态「先看运营指南」与页头共用同一个抽屉开关。 */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const adminId = useAdminAuth((state) => state.session?.adminId);
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = useCallback((next: boolean) => {
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  }, [isControlled, onOpenChange]);
  const [hint, setHint] = useState(false);
  const [tip, setTip] = useState(false);
  const [opened, setOpened] = useState(false);
  const hintId = useId();
  useEffect(() => {
    try {
      setHint(window.localStorage.getItem(seenKey(adminId, pageId)) === null);
    } catch {
      setHint(false);
    }
  }, [adminId, pageId]);
  const dismissHint = useCallback(() => {
    setHint(false);
    try {
      window.localStorage.setItem(seenKey(adminId, pageId), "1");
    } catch {
      // 存不下时下次再提示一次。
    }
  }, [adminId, pageId]);
  // Keep the drawer mounted after first use for its close transition and focus return.
  useEffect(() => {
    if (open) {
      setOpened(true);
      dismissHint();
    }
  }, [open, dismissHint]);
  if (!content && !hasPageGuide(guideId)) return null;
  return (
    <>
      <Tooltip.Provider delayDuration={100}>
        <Tooltip.Root open={hint && tip} onOpenChange={setTip}>
          <Tooltip.Trigger asChild>
            <button type="button" className="rd-guide-entry" aria-describedby={hint && !tip ? hintId : undefined} onClick={() => { dismissHint(); setOpen(true); }}>
              <BookOpen size={14} aria-hidden /> 这页怎么用
              {hint && <span className="rd-guide-dot" aria-hidden />}
            </button>
          </Tooltip.Trigger>
          {hint && <Tooltip.Portal><Tooltip.Content className="rd-tip" sideOffset={6} collisionPadding={12} aria-hidden>第一次来，可以先看这里</Tooltip.Content></Tooltip.Portal>}
        </Tooltip.Root>
      </Tooltip.Provider>
      {hint && <span id={hintId} hidden>第一次来，可以先看这里</span>}
      {(open || opened) && <DomainModuleBoundary>
        <GuideDrawer guideId={guideId} content={content} extra={extra} open={open} onClose={() => setOpen(false)} />
      </DomainModuleBoundary>}
    </>
  );
}

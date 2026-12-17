"use client";

import { useEffect, useEffectEvent, useState, type ComponentType } from "react";
import { toast } from "@/lib/store/ui";

// Keep successfully loaded code for this tab. A rejected import must not become
// a permanently failed React.lazy component: the next click can fetch it again.
function overlay<P>(load: () => Promise<ComponentType<P>>) {
  let ready: ComponentType<P> | undefined;
  const preload = async () => ready ??= await load();

  function usePanel(open: boolean, close: () => void) {
    const [mounted, setMounted] = useState(false);
    const failed = useEffectEvent(() => {
      close();
      toast.error("页面功能暂时无法加载，请刷新页面");
    });
    useEffect(() => {
      if (!open || mounted) return;
      let active = true;
      void preload().then(() => { if (active) setMounted(true); }, () => { if (active) failed(); });
      return () => { active = false; };
    }, [open, mounted]);
    // Render synchronously on a warm click; retain the panel for close/focus return.
    return open || mounted ? ready : undefined;
  }
  return { preload, usePanel };
}

export const palette = overlay(() => import("../command-palette").then(m => m.CommandPalette));
export const notifications = overlay(() => import("./notification-drawer").then(m => m.default));
export const guide = overlay(() => import("../rd/page-guide-drawer").then(m => m.default));

export function useIdleOverlays() {
  useEffect(() => {
    // TopBar mounts after authentication. Give page effects and their requests a head start.
    const warm = () => { void Promise.allSettled([palette.preload(), notifications.preload(), guide.preload()]); };
    let idle: number | undefined;
    const timer = window.setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(warm);
      else warm();
    }, 1000);
    return () => {
      clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, []);
}

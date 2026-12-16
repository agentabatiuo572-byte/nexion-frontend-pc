"use client";

/**
 * ToastHost — 顶部居中 toast 堆栈,在 root layout 挂载一次。用 toast.* 触发。
 * 位置：顶栏和页面标签栏下面 12px（顶栏高 + 标签栏高 + 12；没有标签栏时顶栏高 + 12，标签栏高在 rd.css 按实际显示给），
 * 不盖顶栏的搜索、覆盖率、时钟、面包屑，也不盖页面标签（S-08、DT-11）。
 * 抽屉开着时在抽屉左边那块居中（rd.css），不盖抽屉头。
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Info, AlertTriangle, XCircle, X } from "lucide-react";
import type { Toast, ToastKind } from "@/lib/store/ui";
import { useUI } from "@/lib/store/ui";

/** 每条提示由哪个 host（弹窗 id 或 "page"）播报过：弹窗关掉后页面接着显示同一条时只显示、不再播报（CP-70、DT-12）。 */
const announcedBy = new Map<string, string>();

function sameToasts(a: Toast[], b: Toast[]) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function toastAnnouncement(t: Toast) {
  return t.description ? `${t.title} ${t.description}` : t.title;
}

const KIND: Record<ToastKind, { varName: string; Icon: typeof Info }> = {
  success: { varName: "--rd-ok", Icon: CheckCircle2 },
  info: { varName: "--rd-progress", Icon: Info },
  warn: { varName: "--rd-warn", Icon: AlertTriangle },
  error: { varName: "--rd-danger", Icon: XCircle },
};

export function ToastHost({ dialogId }: { dialogId?: string }) {
  const toasts = useUI((s) => s.toasts);
  const start = useUI((s) => s.startToast);
  const close = useUI((s) => s.closeToast);
  const dismiss = useUI((s) => s.dismissToast);
  const pause = useUI((s) => s.pauseToast);
  const resume = useUI((s) => s.resumeToast);
  const activeDialog = useUI((s) => s.dialogs.at(-1));
  const active = dialogId === activeDialog;
  const visibleToasts = active
    ? (dialogId ? toasts.filter((toast) => toast.durationMs !== 0) : toasts)
    : [];

  const [displayed, setDisplayed] = useState<Toast[]>([]);
  // W3C ARIA22：读屏区域先空挂载进 DOM，再写入提示文字，避免 role=status 与文字同帧插入导致漏读。
  const [liveReady, setLiveReady] = useState(false);

  // 叠放弹窗里被盖住的提示区不渲染读屏区；重新到顶时同样先空挂载，再写文字。
  useEffect(() => {
    setLiveReady(active);
  }, [active]);
  // 减少动效设置下不做进场和退场位移（04 组件清单：减少动效时取消入场动画）。
  const [reducedMotion, setReducedMotion] = useState(false);
  useLayoutEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const hostKey = dialogId ?? "page";

  // 只等正常退场的卡。撤回时连同该卡的 AnimatePresence 一起卸载，不留退场副本。
  const exiting = visibleToasts.some((t) => t.closing);
  const nextDisplayed = visibleToasts.filter((t) => !t.closing && (!exiting || displayed.includes(t)));
  if (!sameToasts(displayed, nextDisplayed)) setDisplayed(nextDisplayed);

  // 关框或切换提示区时卡片可能收不到 mouseleave，悬停只属于原提示区。
  const hovered = useRef<string | null>(null);
  useLayoutEffect(() => () => {
    if (hovered.current) resume(hovered.current);
    hovered.current = null;
  }, [resume]);

  // 入场提交到 DOM 才起计；增删其他卡不重置已开始的计时或悬停暂停。
  useLayoutEffect(() => {
    if (hovered.current && !displayed.some((t) => t.id === hovered.current)) {
      resume(hovered.current);
      hovered.current = null;
    }
    for (const t of displayed) start(t.id);
  }, [displayed, resume, start]);

  useEffect(() => {
    if (!active || !liveReady) return;
    for (const t of displayed) if (!announcedBy.has(t.id)) announcedBy.set(t.id, hostKey);
    const live = new Set(toasts.map((t) => t.id));
    for (const id of announcedBy.keys()) if (!live.has(id)) announcedBy.delete(id);
  }, [active, liveReady, displayed, toasts, hostKey]);

  if (!active && dialogId) return null;
  const hasVisual = active && (displayed.length > 0 || exiting);
  const liveToasts = active && liveReady ? displayed.filter((t) => (announcedBy.get(t.id) ?? hostKey) === hostKey) : [];
  const statusToasts = liveToasts.filter((t) => t.kind !== "error");
  const alertToasts = liveToasts.filter((t) => t.kind === "error");

  return (
    <>
      <div className="rd-sr-only" role="status" aria-live="polite" aria-atomic="false" aria-relevant="additions">
        {statusToasts.map((t) => (
          <p key={t.id}>{toastAnnouncement(t)}</p>
        ))}
      </div>
      <div className="rd-sr-only" role="alert" aria-live="assertive" aria-atomic="false" aria-relevant="additions">
        {alertToasts.map((t) => (
          <p key={t.id}>{toastAnnouncement(t)}</p>
        ))}
      </div>
      {active && (
        <div
          className={dialogId
            ? (hasVisual ? "rd-dialog-feedback flex flex-col gap-2" : undefined)
            : "rd-toast-host pointer-events-none fixed left-1/2 flex -translate-x-1/2 flex-col items-center gap-2"}
          style={dialogId ? undefined : {
            zIndex: "var(--admin-z-toast)",
            top: "calc(var(--admin-topbar-h) + var(--rd-toast-tabbar, 0px) + 12px)",
            width: "max-content",
            maxWidth: "var(--rd-toast-room, calc(100vw - 40px))",
          }}
        >
          {visibleToasts.map((t) => {
            if (!t.closing && !displayed.includes(t)) return null;
            const { varName, Icon } = KIND[t.kind];
            const c = `var(${varName})`;
            return (
              <AnimatePresence key={t.id} initial={liveReady} onExitComplete={() => dismiss(t.id)}>
                {!t.closing && <motion.div
                  key={t.id}
                  onMouseEnter={() => { hovered.current = t.id; pause(t.id); }}
                  onMouseLeave={() => { hovered.current = null; resume(t.id); }}
                  layout={!reducedMotion}
                  initial={reducedMotion ? false : { opacity: 0, y: -10, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reducedMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -10, scale: 0.98 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className={dialogId ? "pointer-events-auto flex items-start gap-2.5 rounded-[8px] p-3" : "pointer-events-auto flex items-start gap-2.5 rounded-[8px] px-3 py-2"}
                  style={{
                    background: "var(--rd-panel)",
                    border: "1px solid var(--rd-line-strong)",
                    boxShadow: "var(--rd-shadow-float)",
                    // 一般的提示最宽 420；页面标签的满额和撤权提示宽度跟着文字：放得下就一行，长页面名放不下时换行，全名和关闭按钮都看得到。
                    // 可用宽度 --rd-toast-room 在 rd.css：抽屉开着时只算抽屉左边那块。弹窗里的提示和面板同一档圆角 8（VS-70）。
                    width: dialogId || t.oneLine ? undefined : "min(420px, var(--rd-toast-room, calc(100vw - 40px)))",
                  }}
                >
                  {/* 文字是给人读的句子，标题和说明都用正文 14 / 22；说明用次文字色（VS-50、VS-51）。 */}
                  <Icon size={17} style={{ color: c, marginTop: 2.5 }} />
                  <div className="flex-1">
                    <p className="font-medium" style={{ color: "var(--rd-text)", fontSize: "var(--rd-text-body)", lineHeight: "var(--rd-lh-body)" }}>
                      {t.title}
                    </p>
                    {t.description && (
                      <p className="mt-1" style={{ color: "var(--rd-text-2)", fontSize: "var(--rd-text-body)", lineHeight: "var(--rd-lh-body)" }}>
                        {t.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => close(t.id)}
                    aria-label="关闭"
                    className="shrink-0 rounded-[6px] p-0.5 transition-colors hover:bg-[var(--rd-panel-inner)]"
                    style={{ color: "var(--rd-text-3)", marginTop: 2 }}
                  >
                    <X size={14} />
                  </button>
                </motion.div>}
              </AnimatePresence>
            );
          })}
        </div>
      )}
    </>
  );
}

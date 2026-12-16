"use client";

/**
 * 全局 UI store — toast + confirm。提供可在任意 handler 直接调用(免 hook)的
 * toast.* / confirm() 助手。Host 组件 <ToastHost>/<ConfirmDialog> 在 root layout 挂载一次。
 */
import type { ReactNode } from "react";
import { create } from "zustand";

export type ToastKind = "success" | "info" | "warn" | "error";

export interface Toast {
  id: string;
  key?: string;
  kind: ToastKind;
  title: string;
  description?: string;
  durationMs: number;
  /** 宽度跟着文字，放得下就一行，放不下再换行（页面标签的满额和撤权提示）。 */
  oneLine?: boolean;
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  content?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  hideCancel?: boolean;
}

interface ConfirmInternal extends ConfirmOptions {
  id: string;
  resolve: (ok: boolean) => void;
}

interface UIStore {
  toasts: (Toast & { closing?: boolean })[];
  pushToast: (t: Omit<Toast, "id" | "durationMs"> & { durationMs?: number }) => string;
  startToast: (id: string) => void;
  closeToast: (id: string) => void;
  dismissToast: (id: string) => void;
  pauseToast: (id: string) => void;
  resumeToast: (id: string) => void;
  dismissTimedToasts: () => void;
  dismissPersistentToasts: () => void;
  dialogs: string[];
  openDialog: (id: string) => void;
  closeDialog: (id: string) => void;

  confirmQueue: ConfirmInternal[];
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  resolveConfirm: (id: string, ok: boolean) => void;
}

let toastSeq = 0;
let confirmSeq = 0;
// 没有记录：尚未显示；有记录但值为空：已显示，悬停暂停中。
const toastTimers = new Map<string, ReturnType<typeof setTimeout> | undefined>();

export const useUI = create<UIStore>((set, get) => ({
  toasts: [],

  pushToast: (t) => {
    if (t.key) {
      for (const old of get().toasts) if (old.key === t.key) get().dismissToast(old.id);
    }
    const id = `tst-${++toastSeq}`;
    // 错误多留 1.5 秒（CP-70：toast.error 4.5 秒）；0 是不自动消失。
    const durationMs = t.durationMs ?? (t.kind === "error" ? 4500 : 3000);
    set((s) => ({ toasts: [...s.toasts, { ...t, id, durationMs }] }));
    return id;
  },

  startToast: (id) => {
    if (!toastTimers.has(id)) get().resumeToast(id);
  },
  // 只有到时和手动关闭需要退场。期间仍可按 id 或 key 撤回，直接卸载旧卡。
  closeToast: (id) => {
    const item = get().toasts.find((t) => t.id === id);
    if (!item || item.closing) return;
    clearTimeout(toastTimers.get(id));
    // 正常由 onExitComplete 清理；提示区切换、退场回调收不到时兜底。
    toastTimers.set(id, setTimeout(() => get().dismissToast(id), 350));
    set((s) => ({ toasts: s.toasts.map((t) => t.id === id ? { ...t, closing: true } : t) }));
  },
  dismissToast: (id) => {
    clearTimeout(toastTimers.get(id));
    toastTimers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  pauseToast: (id) => {
    if (!get().toasts.some((t) => t.id === id && !t.closing && t.durationMs > 0)) return;
    clearTimeout(toastTimers.get(id));
    toastTimers.set(id, undefined);
  },
  resumeToast: (id) => {
    const toast = get().toasts.find((item) => item.id === id);
    if (!toast || toast.closing || toast.durationMs <= 0) return;
    clearTimeout(toastTimers.get(id));
    toastTimers.set(id, setTimeout(() => get().closeToast(id), toast.durationMs));
  },
  dismissTimedToasts: () => {
    for (const timer of toastTimers.values()) clearTimeout(timer);
    toastTimers.clear();
    set((s) => ({ toasts: s.toasts.filter((toast) => toast.durationMs === 0 && !toast.closing) }));
  },
  dismissPersistentToasts: () => set((s) => ({
    toasts: s.toasts.filter((toast) => toast.durationMs !== 0),
  })),
  dialogs: [],
  openDialog: (id) => {
    for (const timer of toastTimers.values()) clearTimeout(timer);
    toastTimers.clear();
    set((s) => ({
      toasts: s.toasts.filter((toast) => toast.durationMs === 0 && !toast.closing),
      dialogs: [...s.dialogs, id],
    }));
  },
  closeDialog: (id) => set((s) => ({ dialogs: s.dialogs.filter((dialog) => dialog !== id) })),

  confirmQueue: [],

  confirm: (opts) =>
    new Promise<boolean>((resolve) => {
      const id = `cnf-${++confirmSeq}`;
      set((s) => ({ confirmQueue: [...s.confirmQueue, { ...opts, id, resolve }] }));
    }),

  resolveConfirm: (id, ok) => {
    const item = get().confirmQueue.find((c) => c.id === id);
    if (!item) return; // 已被解析(防 backdrop 连点重复 resolve)
    set((s) => ({ confirmQueue: s.confirmQueue.filter((c) => c.id !== id) }));
    item.resolve(ok);
  },
}));

// 可在任意位置直接调用,无需 hook
export const toast = {
  success: (title: string, description?: string) =>
    useUI.getState().pushToast({ kind: "success", title, description }),
  info: (title: string, description?: string) =>
    useUI.getState().pushToast({ kind: "info", title, description }),
  warn: (title: string, description?: string) =>
    useUI.getState().pushToast({ kind: "warn", title, description }),
  error: (title: string, description?: string) =>
    useUI.getState().pushToast({ kind: "error", title, description }),
};

export const confirm = (opts: ConfirmOptions): Promise<boolean> =>
  useUI.getState().confirm(opts);

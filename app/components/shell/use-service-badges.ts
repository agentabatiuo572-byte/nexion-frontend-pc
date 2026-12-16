"use client";

/**
 * 侧栏待办数来自服务端 TODO 分页同一快照的 total。
 */
import { createContext, useEffect, useState } from "react";
import { isSupportScopeDenial, isSupportSessionExpired, supportClient } from "@/lib/admin/m-support-client";

export type SupportPendingCount = number | "—" | undefined;
export const ServicePendingCount = createContext<SupportPendingCount>(undefined);

// 同一登录会话只共享正在读取的 TODO 总数。完成或失败后不留缓存。
const POLL_MS = 30_000;
const reads = new Map<string, { startedAt: number; controller: AbortController; promise: Promise<number> }>();

export function countSupportTodo(sessionKey: string): Promise<number> {
  const pending = reads.get(sessionKey);
  if (pending) return pending.promise;
  const controller = new AbortController();
  const promise = supportClient.customers({ pageNum: 1, pageSize: 1, filter: "TODO", signal: controller.signal })
    .then(page => page.total)
    .finally(() => { if (reads.get(sessionKey)?.controller === controller) reads.delete(sessionKey); });
  reads.set(sessionKey, { startedAt: Date.now(), controller, promise });
  return promise;
}

function createTodoPoll(sessionKey: string) {
  const listeners = new Map<() => void, (initial: boolean) => void | Promise<void>>();
  const refresh = () => listeners.forEach((_, reload) => reload());
  const cancel = () => {
    const pending = reads.get(sessionKey);
    reads.delete(sessionKey);
    pending?.controller.abort();
  };
  // 写入前发出的请求不能作为写入后的结果。所有读者一起换到新请求。
  const restart = () => { cancel(); refresh(); };
  let timer: number | undefined;
  const tick = () => {
    if (document.hidden) return;
    // 刚发出的读取可以共享，上一轮一直未返回的读取沿用原有的取消重读。
    const pending = reads.get(sessionKey);
    if (pending && Date.now() - pending.startedAt >= POLL_MS) cancel();
    refresh();
  };
  const schedule = () => {
    window.clearInterval(timer);
    if (!document.hidden) timer = window.setInterval(tick, POLL_MS);
  };
  const onVisibility = () => {
    schedule();
    if (!document.hidden) restart();
  };
  schedule();
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("support-todo-changed", restart);
  return {
    listeners,
    stop() {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("support-todo-changed", restart);
      cancel();
    },
  };
}

const polls = new Map<string, ReturnType<typeof createTodoPoll>>();

// 首页和侧栏各自判断读权、处理错误，只共用一个定时器。最后一个读者退出时取消请求。
export function watchSupportTodo(sessionKey: string, reload: () => void, reconcile: (initial: boolean) => void | Promise<void> = () => reload()) {
  const poll = polls.get(sessionKey) ?? createTodoPoll(sessionKey);
  polls.set(sessionKey, poll);
  poll.listeners.set(reload, reconcile);
  return () => {
    poll.listeners.delete(reload);
    if (!poll.listeners.size) {
      polls.delete(sessionKey);
      poll.stop();
    }
  };
}

/** 首页推送合并在途读取；写入后的 support-todo-changed 仍强制重读。 */
export async function reconcileSupportTodo(sessionKey: string, initial: boolean) {
  const poll = polls.get(sessionKey);
  if (!poll) return;
  const tasks = Array.from(poll.listeners.values(), reconcile => reconcile(initial));
  await Promise.allSettled([...tasks, reads.get(sessionKey)?.promise]);
}

/** 待维护、待回复、首次联系按客户去重后的服务端计数。 */
export function useServicePendingCount(enabled: boolean, sessionKey: string): SupportPendingCount {
  const [read, setRead] = useState<{ sessionKey: string; count: SupportPendingCount }>();
  useEffect(() => {
    if (!enabled) return;
    let generation = 0;
    let unsubscribe = () => {};
    const refresh = () => {
      const current = ++generation;
      void countSupportTodo(sessionKey)
        .then(count => { if (current === generation) setRead({ sessionKey, count }); })
        // 没有客服范围（403／404）不是读取失败：不显示计数（ST-39）；真正读不到才写「—」（ST-34）。
        .catch(cause => {
          if (current !== generation || isSupportSessionExpired(cause)) return;
          const denied = isSupportScopeDenial(cause);
          setRead({ sessionKey, count: denied ? undefined : "—" });
          // 没有客服范围是这个会话的权限，不会自己变：不再每 30 秒重读（权限变了会换会话键重来）。
          if (denied) { unsubscribe(); unsubscribe = () => {}; }
        });
    };
    unsubscribe = watchSupportTodo(sessionKey, refresh);
    refresh();
    return () => { generation++; unsubscribe(); };
  }, [enabled, sessionKey]);
  return enabled && read?.sessionKey === sessionKey ? read.count : undefined;
}

"use client";

/** 页签还没搭时的占位：页签 worker 换成自己的内容后删掉对它的引用。 */
import { BlockState, Panel } from "@/app/components/rd";

export function C7TabPlaceholder({ title }: { title: string }) {
  return <Panel title={title}><BlockState state="empty" title="建设中" /></Panel>;
}

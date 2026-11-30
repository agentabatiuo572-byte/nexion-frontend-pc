"use client";

/**
 * 表格列宽和间隙（本任务层级表「通用写法」最后一条）：定宽列收到最长内容，名字类列伸展到全文显示为止，剩下的宽度平均分到每个列间隙。
 * 做法：数据列之间插空格子（gapped）；useEvenGaps 先把表格按内容自然宽量一次，再把「容器宽 − 自然宽」平分给空格子。
 * 放不下时空格子为 0，表格照常把名字类列收窄（它们的昵称、客服名可以省略，编号不截）。空格子不是列，读屏跳过。
 */
import { useLayoutEffect, type DependencyList, type ReactNode } from "react";
import "./even-gaps.css";

export function gapped(tag: "th" | "td", cells: ReactNode[]) {
  return cells.filter(Boolean).flatMap((cell, index) => index === 0 ? [cell]
    : [tag === "th" ? <th key={`gap-${index}`} className="tbl-gap" aria-hidden /> : <td key={`gap-${index}`} className="tbl-gap" aria-hidden />, cell]);
}

export function useEvenGaps(tableId: string, deps: DependencyList) {
  useLayoutEffect(() => {
    const table = document.getElementById(tableId);
    const box = table?.parentElement;
    if (!table || !box) return;
    const fit = () => {
      const gaps = table.querySelectorAll(":scope > thead > tr > .tbl-gap").length;
      table.style.setProperty("--tbl-gap", "0px");
      table.removeAttribute("data-tight");
      table.setAttribute("data-measure", "");
      const natural = table.getBoundingClientRect().width;
      table.removeAttribute("data-measure");
      const free = box.clientWidth - natural;
      // 不取整：余下的零头也留在空格子里，不让表格按比例塞回数据列（那样各列间隙就不一样了）。
      table.style.setProperty("--tbl-gap", `${gaps > 0 && free > 0 ? (free / gaps).toFixed(2) : 0}px`);
      // 放不下：交给页面把名字类列切到「可收窄」的写法（data-tight），表格再按比例收这些列。
      table.toggleAttribute("data-tight", free < 0);
    };
    fit();
    // 字体加载完、下一帧再量一次：字体换掉后数字和名字的宽度会变。
    let alive = true;
    void document.fonts?.ready.then(() => { if (alive) fit(); });
    const frame = window.requestAnimationFrame(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => { alive = false; window.cancelAnimationFrame(frame); observer.disconnect(); };
    // 调用方传这张表内容变化的依据（行、列）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

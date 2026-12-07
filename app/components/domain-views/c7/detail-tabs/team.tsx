"use client";

/**
 * 机器人详情 ·「团队」页签：画板 08（上级、直推、团队树，「给它建下级」用 openCreate({ sponsor })）。
 * TODO(ui-c7team)：只改这个文件和 team.css。数据和动作从 useC7Detail() 取（见 ../c7-detail-context.ts），
 * 写操作的确认框用 ../c7-confirm.tsx 的 C7Confirm。
 */
import { useC7Detail } from "../c7-detail-context";
import { C7TabPlaceholder } from "./placeholder";
import "./team.css";

export function C7TeamTab() {
  useC7Detail();
  return <C7TabPlaceholder title="团队" />;
}

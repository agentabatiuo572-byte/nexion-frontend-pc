import { isSupportImTool, supportImLinkError } from "./support-im";

/** 只有显式的双 null 表示未填；缺项或坏值让调用方单独处理读取失败。 */
export function readSupportImPair(value: unknown) {
  if (!value || typeof value !== "object" || !("imTool" in value) || !("imLink" in value)) return;
  const { imTool, imLink } = value;
  if (imTool === null && imLink === null) return { imTool, imLink };
  if (isSupportImTool(imTool) && typeof imLink === "string" && !supportImLinkError(imTool, imLink)) {
    return { imTool, imLink };
  }
}

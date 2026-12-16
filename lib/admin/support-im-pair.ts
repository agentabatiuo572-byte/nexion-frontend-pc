import { isSupportImTool } from "./support-im";

/** 只有显式的双 null 表示未填；缺项或单边让调用方单独处理读取失败。链接格式由后端保存时把关，读取不再校验，免得一条链接让整份名册读不出来。 */
export function readSupportImPair(value: unknown) {
  if (!value || typeof value !== "object" || !("imTool" in value) || !("imLink" in value)) return;
  const { imTool, imLink } = value;
  if (imTool === null && imLink === null) return { imTool, imLink };
  if (isSupportImTool(imTool) && typeof imLink === "string" && imLink.trim()) return { imTool, imLink };
}

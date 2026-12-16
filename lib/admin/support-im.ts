import type { SupportImTool } from "./i9-important-notice-contract";

export type { SupportImTool };

export function isSupportImTool(value: unknown): value is SupportImTool {
  return value === "TELEGRAM" || value === "WHATSAPP" || value === "OTHER";
}

// java.net.URI#getHost 不接受浏览器自动补正的域名（下划线、转义域名、国际化域名等）。
function validHost(host: string) {
  if (host.startsWith("[")) {
    try { return !!new URL(`https://${host}`).hostname; } catch { return false; }
  }
  const parts = host.replace(/\.$/, "").split(".");
  if (parts.length > 1 && !/^[a-z]/i.test(parts[parts.length - 1])) {
    return parts.length === 4 && !host.endsWith(".") && parts.every(part => /^\d+$/.test(part) && Number(part) <= 255);
  }
  return parts.every(part => /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(part));
}

// URI.normalize() 先按原始路径消解 . 和 ..，getPath() 才解码；查询串和片段不算路径。
function hasContactPath(path: string) {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === ".." && parts.length && parts[parts.length - 1] !== "..") parts.pop();
    else parts.push(part);
  }
  const decoded = parts.map(part => decodeURIComponent(part)).join("");
  return /[^/\t-\r\u001c-\u0020\u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000]/u.test(decoded);
}

/** 对齐 SupportAgentIm.valid。是否允许整组留空由调用方决定；校验不改写提交的原串。 */
export function supportImLinkError(tool: SupportImTool, link: string): string | undefined {
  if (Array.from(link).length > 500) return "IM 链接最多 500 个字符，请缩短后再填。";
  if (!/^https:\/\//i.test(link)) return "请填写以 https:// 开头的 IM 链接。";
  const invalid = "IM 链接格式不对，请核对完整链接。";
  // 不让 URL 自动剔除空白、改写反斜杠或吞掉空的用户信息。
  const match = /^https:\/\/(\[[\da-f:.]+\]|[a-z\d.-]+)(?::(\d*))?(\/[^?#\[\]]*)?(?:\?[^#]*)?(?:#[^#]*)?$/i.exec(link);
  if (!match || /[\p{Z}\p{Cc}<>"{}|\\^`]|%(?![\da-f]{2})/iu.test(link)) return invalid;
  const [, host, port, path = ""] = match;
  if (!validHost(host) || Number(port) > 65535) return invalid;
  if (tool === "OTHER") return;
  const domain = tool === "TELEGRAM" ? "t.me" : "wa.me";
  if (host.toLowerCase() !== domain) return `域名要是 ${domain}，现在是 ${host}`;
  try {
    if (!hasContactPath(path)) return `${domain} 后面要有路径，不能只填域名或查询参数。`;
  } catch (error) {
    // %HH 语法已校验。非法 UTF-8 字节由后端按 URI.getPath() 判定，提交仍用原串。
    if (!(error instanceof URIError)) throw error;
  }
}

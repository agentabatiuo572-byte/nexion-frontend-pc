function usableFileName(value: string) {
  return value !== "" && value !== "." && value !== ".." && !/[<>:"/\\|?*\x00-\x1f\x7f]/.test(value);
}

export function fileNameFromContentDisposition(disposition: string | null, fallback: string) {
  if (!disposition) return fallback;
  const extended = /(?:^|;)\s*filename\*\s*=\s*(?:"([^"]*)"|([^";]*))(?=\s*(?:;|$))/i.exec(disposition);
  const encoded = (extended?.[1] ?? extended?.[2])?.trim().match(/^UTF-8'[^']*'(.+)$/i)?.[1];
  if (encoded) {
    try {
      const decoded = decodeURIComponent(encoded).trim();
      if (usableFileName(decoded)) return decoded;
    } catch {
      // A malformed extended value can still have a usable plain filename.
    }
  }
  const plain = /(?:^|;)\s*filename\s*=\s*(?:"([^"]*)"|([^";]*))(?=\s*(?:;|$))/i.exec(disposition);
  const fileName = (plain?.[1] ?? plain?.[2] ?? "").trim();
  return usableFileName(fileName) ? fileName : fallback;
}

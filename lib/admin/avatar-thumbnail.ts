/** Proxy-only option. Leave all backend scope and version parameters intact. */
export function takeAvatarSize(url: URL) {
  const sizes = url.searchParams.getAll("size");
  if (!sizes.length) return undefined;
  if (sizes.length !== 1 || (sizes[0] !== "96" && sizes[0] !== "192")) return null;
  url.searchParams.delete("size");
  return Number(sizes[0]);
}

/** Only called after the route's own permission, MIME and transport checks. */
export async function avatarResponse(bytes: ArrayBuffer, mime: string, status: number, size?: number) {
  const headers = { "Content-Type": mime, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (size && status === 200) {
    try {
      // Loaded here so a missing native binary costs the thumbnail, not every request through the proxies.
      const { default: sharp } = await import("sharp");
      const image = sharp(Buffer.from(bytes), { limitInputPixels: 24_000_000 });
      const { width, height } = await image.metadata();
      if (width >= size && height >= size) {
        const thumbnail = await image.autoOrient().resize(size, size, { fit: "cover", position: "centre" }).webp({ quality: 75 }).toBuffer();
        if (thumbnail.byteLength < bytes.byteLength) {
          return new Response(new Uint8Array(thumbnail), { status, headers: { ...headers, "Content-Type": "image/webp" } });
        }
      }
    } catch {
      // The original is still displayable when it cannot be decoded, is too large, or sharp cannot load.
    }
  }
  return new Response(bytes, { status, headers });
}

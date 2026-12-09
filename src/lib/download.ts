const live = new Set<string>();

/** Starts a download through a short-lived object URL; the URL is revoked shortly after the click. */
export function saveBlob(blob: Blob, filename: string): void {
  // A displayable type (image/webp, image/avif...) can make a browser open the file instead of saving it.
  // octet-stream forces a download; the extension in `filename` still tells the OS what the file is.
  const url = URL.createObjectURL(new Blob([blob], { type: "application/octet-stream" }));
  live.add(url);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => revoke(url), 30_000);
}

function revoke(url: string): void {
  if (live.delete(url)) URL.revokeObjectURL(url);
}

/** Revokes every outstanding object URL (called on unmount / page hide). */
export function revokeAll(): void {
  for (const url of live) URL.revokeObjectURL(url);
  live.clear();
}

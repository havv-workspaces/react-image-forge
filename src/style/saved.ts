// Whether a model is already on this device, as the shared loader keeps it (see react/shared ml/cache.ts).

/** Looks without creating any cache: an empty one would be taken for a half download. */
export async function isSaved(id: string, storage: CacheStorage | undefined): Promise<boolean> {
  if (!storage) return false;
  try {
    if (!(await storage.has("models-manifests"))) return false;
    const manifest = await (await storage.open("models-manifests")).match(`/models/${id}/manifest.json`);
    const sha = manifest ? ((await manifest.json()) as { sha256?: unknown }).sha256 : undefined;
    if (typeof sha !== "string" || !(await storage.has(`models-${sha}`))) return false;
    return (await (await storage.open(`models-${sha}`)).match(`/models/${id}/.complete`)) !== undefined;
  } catch {
    return false;
  }
}

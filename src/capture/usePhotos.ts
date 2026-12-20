import { useCallback, useEffect, useRef, useState } from "react";
import { assessPhoto, type QcResult } from "./qc";
import { pickMain, resolveMain, type Pickable } from "./select";
import { readPhoto, type PhotoError } from "./thumb";

/** Fast 3D builds from one photo; the others are only there to choose the best from. */
export const MAX_PHOTOS = 4;

export interface PhotoItem {
  id: string;
  name: string;
  /** The photo itself, kept in memory so Fast 3D can be built from it. */
  file: File;
  status: "checking" | "ready" | "failed";
  error?: PhotoError;
  previewUrl?: string;
  width?: number;
  height?: number;
  qc?: QcResult;
}

/** Photos in this tab, with their quality check. Held in memory only: nothing is saved or sent anywhere. */
export function usePhotos() {
  const [items, setItems] = useState<PhotoItem[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [overflow, setOverflow] = useState(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const seq = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      for (const i of itemsRef.current) if (i.previewUrl) URL.revokeObjectURL(i.previewUrl);
    };
  }, []);

  const patch = useCallback((id: string, change: Partial<PhotoItem>) => setItems((cur) => cur.map((i) => (i.id === id ? { ...i, ...change } : i))), []);

  const add = useCallback(
    (files: File[]) => {
      const room = Math.max(0, MAX_PHOTOS - itemsRef.current.length);
      setOverflow(files.length > room);
      const fresh = files.slice(0, room).map((file) => ({ id: `p${++seq.current}`, file }));
      if (!fresh.length) return;
      setItems((cur) => [...cur, ...fresh.map(({ id, file }): PhotoItem => ({ id, name: file.name, file, status: "checking" }))]);
      // One photo at a time: decoding several big pictures together would need a lot of memory.
      for (const { id, file } of fresh) {
        queue.current = queue.current.then(async () => {
          if (!alive.current || !itemsRef.current.some((i) => i.id === id)) return;
          try {
            const r = await readPhoto(file);
            if (!alive.current || !itemsRef.current.some((i) => i.id === id)) return;
            patch(id, { status: "ready", previewUrl: URL.createObjectURL(r.preview), width: r.width, height: r.height, qc: assessPhoto(r.thumb, r) });
          } catch (e) {
            if (alive.current) patch(id, { status: "failed", error: e instanceof Error && e.message === "too_large" ? "too_large" : "unsupported" });
          }
        });
      }
    },
    [patch],
  );

  const remove = useCallback((id: string) => {
    const gone = itemsRef.current.find((i) => i.id === id);
    if (gone?.previewUrl) URL.revokeObjectURL(gone.previewUrl);
    setItems((cur) => cur.filter((i) => i.id !== id));
    setPicked((p) => (p === id ? null : p));
    setOverflow(false);
  }, []);

  const pickables: Pickable[] = items.flatMap((i) => (i.status === "ready" && i.qc ? [{ id: i.id, level: i.qc.level, sharpness: i.qc.sharpness }] : []));
  return { items, add, remove, pick: setPicked, overflow, mainId: resolveMain(pickables, picked), bestId: pickMain(pickables) };
}

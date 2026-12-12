import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject } from "react";
import { timeoutFor } from "./forge/timeouts";
import { defaultPoolSize, ForgePool } from "./forge/pool";
import type { ConvertResult } from "./forge/types";
import { outputName } from "./lib/names";
import type { Telemetry } from "./lib/telemetry";
import { toConvertOptions, type UiOptions } from "./options";
import type { Action, Row } from "./state";

interface Args {
  rows: Row[];
  dispatch: Dispatch<Action>;
  options: RefObject<UiOptions>;
  /** What Edit pictures use: one format and quality, never a size target or resizing. */
  editOptions: RefObject<UiOptions>;
  telemetry: RefObject<Telemetry | null>;
  onResult: (row: Row, result: ConvertResult, outName?: string) => void;
}

/**
 * Feeds queued rows to the worker pool: at most `poolSize * 2` rows are in flight, and each file
 * is read into memory only when its row is dispatched.
 */
export function useRunner({ rows, dispatch, options, editOptions, telemetry, onResult }: Args) {
  const pool = useRef<ForgePool | null>(null);
  const size = useRef(defaultPoolSize());
  const inFlight = useRef(new Set<string>());
  const names = useRef(new Set<string>());
  const owned = useRef(new Map<string, string>());
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const [converterDown, setConverterDown] = useState(false);

  useEffect(
    () => () => {
      pool.current?.terminate();
      pool.current = null;
    },
    [],
  );

  const releaseName = useCallback((id: string) => {
    const n = owned.current.get(id);
    if (n !== undefined) names.current.delete(n);
    owned.current.delete(id);
  }, []);

  const resetNames = useCallback(() => {
    names.current = new Set();
    owned.current.clear();
  }, []);

  useEffect(() => {
    const working = rows.reduce((n, r) => n + (r.status === "working" ? 1 : 0), 0);
    let free = size.current * 2 - working;
    if (free <= 0) return;
    for (const row of rows) {
      if (free <= 0) break;
      if (row.status !== "queued" || inFlight.current.has(row.id)) continue;
      free--;
      inFlight.current.add(row.id);
      pool.current ??= new ForgePool(size.current);
      const p = pool.current;
      dispatch({ type: "start", id: row.id, at: Date.now() });
      void (async () => {
        let result: ConvertResult;
        try {
          const buf = await row.file.arrayBuffer();
          const ui = row.origin === "edit" ? { ...editOptions.current, resize: false, targetKb: "" } : options.current;
          const co = { ...toConvertOptions(ui, row.target), ...(row.recipe ? { recipe: row.recipe } : {}) };
          result = await p.convert(buf, co, { timeoutMs: timeoutFor(co, buf.byteLength) });
        } catch {
          result = { ok: false, code: "corrupt" };
        }
        inFlight.current.delete(row.id);
        let outName: string | undefined;
        if (result.ok) {
          releaseName(row.id);
          outName = outputName(row.file.name, result.extension, names.current);
          owned.current.set(row.id, outName.toLowerCase());
        }
        telemetry.current?.record(result.ok ? (result.srcFormat ?? row.src ?? "") : (row.src ?? ""), row.target, result.ok);
        if (!result.ok && result.code === "worker_crashed" && p.health().alive === 0) setConverterDown(true);
        dispatch({ type: "finish", id: row.id, result, outName });
        onResultRef.current(row, result, outName);
      })();
    }
  }, [rows, dispatch, options, editOptions, telemetry, releaseName]);

  return { releaseName, resetNames, converterDown };
}

// The Sticker tab's pictures and results, kept above the tabs. A cut picture goes through the AI jobs (their queue,
// progress and cancel); drawing the sticker from the result, or from the picture itself, is the sticker worker's.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAiJobsContext } from "../ai/AiJobsContext";
import { chooseBackgroundModel, loadBackgroundChoice, pageModelEnv } from "../ai/choose-model";
import type { AiJob } from "../ai/jobsState";
import { renderSticker, type RenderRequest, type StickerOutput } from "./api";
import { LatestRunner } from "./latest";
import { stickerFileName, type StickerTarget } from "./presets";

export interface StickerOptions {
  cut: boolean;
  target: StickerTarget;
  stroke: number;
  corners: "square" | "round";
}
export interface StickerItem {
  id: string;
  file: File;
  output?: StickerOutput & { options: StickerOptions; url: string; name: string };
  code?: string;
}

const DEFAULTS: StickerOptions = { cut: true, target: "telegram", stroke: 8, corners: "square" };

type Request = RenderRequest & { options: StickerOptions };

let counter = 0;

/** What a render depends on: asking twice for the same thing does nothing. */
export const signature = (o: StickerOptions): string => `${o.cut}|${o.target}|${o.stroke}|${o.cut ? "" : o.corners}`;

function useStickerState() {
  const { jobs, add: addJobs, remove: removeJob } = useAiJobsContext();
  const [items, setItems] = useState<StickerItem[]>([]);
  const [options, setAll] = useState<StickerOptions>(DEFAULTS);
  const [round, again] = useState(0);
  const itemsRef = useRef(items);
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  /** What was last asked for each item: the source picture and the options. */
  const asked = useRef(new Map<string, { source: Blob; key: string }>());
  /** Pictures that already have a cut job. */
  const cutting = useRef(new Set<File>());

  // one place changes the list, so a preview URL is freed exactly when its result leaves it
  const commit = useCallback((next: StickerItem[]) => {
    const kept = new Set(next.map((i) => i.output?.url));
    for (const i of itemsRef.current) if (i.output && !kept.has(i.output.url)) URL.revokeObjectURL(i.output.url);
    itemsRef.current = next;
    setItems(next);
  }, []);
  const patch = useCallback((id: string, change: (i: StickerItem) => StickerItem) => commit(itemsRef.current.map((i) => (i.id === id ? change(i) : i))), [commit]);

  const runner = useRef<LatestRunner<Request, Awaited<ReturnType<typeof renderSticker>>> | null>(null);
  runner.current ??= new LatestRunner(
    ({ options: _o, ...req }: Request) => renderSticker(req),
    (id, req, r) => {
      const item = itemsRef.current.find((i) => i.id === id);
      if (!item) return;
      if (!r.ok) return patch(id, ({ output: _, ...i }) => ({ ...i, code: r.code }));
      const output = { ...r.value, options: req.options, url: URL.createObjectURL(r.value.blob), name: stickerFileName(item.file.name, req.target) };
      patch(id, ({ code: _, ...i }) => ({ ...i, output }));
    },
  );

  const cutJob = useCallback((item: StickerItem): AiJob | undefined => jobs.find((j) => j.kind === "stickerCut" && j.file === item.file), [jobs]);

  useEffect(() => {
    for (const item of items) {
      const job = options.cut ? cutJob(item) : undefined;
      if (options.cut && !job && !cutting.current.has(item.file)) {
        cutting.current.add(item.file);
        addJobs([item.file], "stickerCut", chooseBackgroundModel({ ...pageModelEnv(), stored: loadBackgroundChoice() }));
      }
      const source = options.cut ? job?.result?.blob : item.file;
      if (!source) {
        // nothing to draw from yet: an older result would not be what is chosen now
        asked.current.delete(item.id);
        runner.current!.forget(item.id);
        if (item.output || item.code) patch(item.id, ({ output: _o, code: _c, ...i }) => i);
        continue;
      }
      const key = signature(options);
      const last = asked.current.get(item.id);
      if (last && last.source === source && last.key === key) continue;
      asked.current.set(item.id, { source, key });
      const { cut, target, stroke, corners } = options;
      runner.current!.request(item.id, { file: source, cut, target, stroke, corners, options });
    }
  }, [items, options, round, cutJob, addJobs, patch]);

  const setOptions = useCallback(
    (p: Partial<StickerOptions>) => {
      // keeping the whole picture needs no model: cuts not finished yet are stopped, and asked again if cutting returns
      if (p.cut === false) {
        for (const j of jobsRef.current) {
          if (j.kind !== "stickerCut" || (j.status !== "queued" && j.status !== "download" && j.status !== "run")) continue;
          cutting.current.delete(j.file);
          removeJob(j.id);
        }
      }
      setAll((o) => ({ ...o, ...p }));
    },
    [removeJob],
  );
  const add = useCallback((files: File[]) => commit([...itemsRef.current, ...files.map((file) => ({ id: `s${++counter}`, file }))]), [commit]);

  const drop = useCallback(
    (gone: StickerItem[]) => {
      const ids = new Set(gone.map((i) => i.id));
      const rest = itemsRef.current.filter((i) => !ids.has(i.id));
      for (const item of gone) {
        asked.current.delete(item.id);
        runner.current!.forget(item.id);
        if (rest.some((i) => i.file === item.file)) continue;
        cutting.current.delete(item.file);
        for (const j of jobsRef.current) if (j.kind === "stickerCut" && j.file === item.file) removeJob(j.id);
      }
      commit(rest);
    },
    [commit, removeJob],
  );
  const remove = useCallback((id: string) => drop(itemsRef.current.filter((i) => i.id === id)), [drop]);
  const clear = useCallback(() => drop(itemsRef.current), [drop]);

  const retry = useCallback(
    (id: string) => {
      const item = itemsRef.current.find((i) => i.id === id);
      if (!item) return;
      asked.current.delete(id);
      for (const j of jobsRef.current) {
        if (j.kind !== "stickerCut" || j.file !== item.file || (j.status !== "error" && j.status !== "cancelled")) continue;
        cutting.current.delete(item.file);
        removeJob(j.id);
      }
      patch(id, ({ code: _, ...i }) => i);
      again((n) => n + 1);
    },
    [patch, removeJob],
  );

  /** The cutting model changed: every cut is made again. */
  const recut = useCallback(() => {
    for (const j of jobsRef.current) {
      if (j.kind !== "stickerCut") continue;
      cutting.current.delete(j.file);
      removeJob(j.id);
    }
  }, [removeJob]);

  useEffect(
    () => () => {
      for (const i of itemsRef.current) if (i.output) URL.revokeObjectURL(i.output.url);
    },
    [],
  );

  return useMemo(() => ({ items, options, setOptions, add, remove, retry, recut, clear, cutJob }), [items, options, setOptions, add, remove, retry, recut, clear, cutJob]);
}

const Ctx = createContext<ReturnType<typeof useStickerState> | null>(null);

export function StickersProvider({ children }: { children: ReactNode }) {
  return <Ctx.Provider value={useStickerState()}>{children}</Ctx.Provider>;
}

export function useStickers(): ReturnType<typeof useStickerState> {
  const v = useContext(Ctx);
  if (!v) throw new Error("StickersProvider is missing");
  return v;
}

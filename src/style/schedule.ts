// What a new choice does to the run that may be under way.
import type { StyleId } from "./styles";

export interface Wanted {
  style: StyleId;
  /** Which model planes the look needs; null for a code look. */
  key: string | null;
  model?: string;
}

export interface Known {
  saved: ReadonlySet<string> | null;
  /** Models the user already agreed to download. */
  agreed: ReadonlySet<string>;
  /** Whether the planes of `key` are already kept. */
  kept: (key: string) => boolean;
  download: boolean;
}

/**
 * "wait": the user has to agree to a download first (whatever runs is stopped).
 * "run": hand it to the runner, behind the current run when that one is still wanted.
 * "restart": stop the current run first; its result would be dropped and it would only delay this one.
 */
export function plan(next: Wanted, active: Wanted | null, known: Known): "wait" | "run" | "restart" {
  const { model, key } = next;
  const have = !model || known.download || known.saved?.has(model) === true || known.agreed.has(model) || (key !== null && known.kept(key)) || active?.model === model;
  if (!have) return "wait";
  if (!active) return "run";
  // the same model, whatever it is fed, is kept running: stopping it would drop its download or its session
  const sameWork = model ? active.model === model : active.key === null && active.style === next.style;
  return sameWork ? "run" : "restart";
}

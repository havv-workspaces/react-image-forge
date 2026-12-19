import type { Key } from "../i18n";
import type { QcCheck } from "./qc";

const KEYS = {
  "qc.small:warn": "capture.qc.small.warn",
  "qc.small:error": "capture.qc.small.error",
  "qc.blur:warn": "capture.qc.blur.warn",
  "qc.blur:error": "capture.qc.blur.error",
  "qc.dark:warn": "capture.qc.dark.warn",
  "qc.bright:warn": "capture.qc.bright.warn",
} as const satisfies Record<string, Key>;

/** The translated message for a check, never free text from the measurement itself. */
export function qcMessageKey(c: QcCheck): Key {
  return KEYS[`${c.code}:${c.level}` as keyof typeof KEYS] ?? "capture.qc.unknown";
}

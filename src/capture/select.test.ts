import { describe, expect, it } from "vitest";
import { pickMain, resolveMain } from "./select";
import { qcMessageKey } from "./messages";
import { makeT } from "../i18n";
import type { QcCheck } from "./qc";

const item = (id: string, level: "ok" | "warn" | "error", sharpness: number) => ({ id, level, sharpness });

describe("pickMain", () => {
  it("picks the sharpest photo that is not refused", () => {
    expect(pickMain([item("a", "ok", 12), item("b", "warn", 30), item("c", "ok", 18)])).toBe("b");
  });
  it("ignores refused photos and returns null when none is usable", () => {
    expect(pickMain([item("a", "error", 99), item("b", "ok", 10)])).toBe("b");
    expect(pickMain([item("a", "error", 99)])).toBeNull();
    expect(pickMain([])).toBeNull();
  });
  it("keeps the first of equally sharp photos", () => {
    expect(pickMain([item("a", "ok", 10), item("b", "ok", 10)])).toBe("a");
  });
});

describe("qcMessageKey", () => {
  const checks: QcCheck[] = [
    { code: "qc.small", level: "warn", value: 400 },
    { code: "qc.small", level: "error", value: 200 },
    { code: "qc.blur", level: "warn", value: 5 },
    { code: "qc.blur", level: "error", value: 1 },
    { code: "qc.dark", level: "warn", value: 10 },
    { code: "qc.bright", level: "warn", value: 252 },
  ];
  it("has a message in English and Vietnamese for every check the QC can produce", () => {
    for (const lang of ["en", "vi"] as const) {
      const t = makeT(lang);
      for (const c of checks) {
        const key = qcMessageKey(c);
        expect(t(key), `${lang} ${c.code}:${c.level}`).not.toBe(key);
        expect(t(key).length).toBeGreaterThan(10);
      }
    }
  });
});

describe("resolveMain", () => {
  const items = [item("a", "ok", 10), item("b", "ok", 30), item("c", "error", 99)];
  it("keeps the photo the person picked while it is usable", () => {
    expect(resolveMain(items, "a")).toBe("a");
  });
  it("falls back to the best photo when the pick is refused, gone or missing", () => {
    expect(resolveMain(items, "c")).toBe("b");
    expect(resolveMain(items, "zzz")).toBe("b");
    expect(resolveMain(items, null)).toBe("b");
    expect(resolveMain([], "a")).toBeNull();
  });
});

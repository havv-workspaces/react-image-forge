import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
// @ts-expect-error plain ESM script without types
import { download, installModel, isUpToDate, parseModelsLock, selectModels, splitParts, MAX_PART_BYTES } from "./fetch-models.mjs";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const MiB = 1024 * 1024;
let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "models-test-"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function model(bytes: Buffer, extra: object = {}) {
  return { id: "m1", feature: "test", sha256: sha(bytes), bytes: bytes.length, license: { spdx: "MIT", file: "licenses/m1.LICENSE" }, ...extra };
}
const LICENSE = "MIT licence text";

describe("splitParts", () => {
  it("cuts a 50 MiB file into 24 + 24 + 2 MiB parts that join back to the original", () => {
    const big = Buffer.alloc(50 * MiB, 7);
    const parts = splitParts(big, MAX_PART_BYTES);
    expect(parts.map((p: Buffer) => p.length)).toEqual([24 * MiB, 24 * MiB, 2 * MiB]);
    expect(Buffer.concat(parts).equals(big)).toBe(true);
  });
  it("keeps a small file as one part and never produces an empty part", () => {
    expect(splitParts(Buffer.alloc(5), MAX_PART_BYTES)).toHaveLength(1);
    expect(splitParts(Buffer.alloc(24 * MiB), MAX_PART_BYTES)).toHaveLength(1);
  });
  it("stays below the 25 MiB served-file limit", () => {
    expect(MAX_PART_BYTES).toBeLessThanOrEqual(24 * MiB);
  });
});

describe("installModel", () => {
  it("writes parts with their hashes, a manifest and the licence", () => {
    const bytes = Buffer.alloc(50 * MiB, 3);
    const m = model(bytes);
    installModel({ model: m, bytes, outDir: tmp, licenseText: LICENSE });
    const dir = path.join(tmp, "m1");
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    expect(manifest.id).toBe("m1");
    expect(manifest.sha256).toBe(m.sha256);
    expect(manifest.bytes).toBe(50 * MiB);
    expect(manifest.parts).toHaveLength(3);
    for (const p of manifest.parts) {
      const part = fs.readFileSync(path.join(dir, p.file));
      expect(part.length).toBe(p.bytes);
      expect(sha(part)).toBe(p.sha256);
    }
    expect(manifest.parts.map((p: { file: string }) => p.file)).toEqual(["p/m1.%s.part0", "p/m1.%s.part1", "p/m1.%s.part2"].map((f) => f.replace("%s", m.sha256.slice(0, 8))));
    expect(fs.readFileSync(path.join(dir, "LICENSE"), "utf8")).toBe(LICENSE);
  });

  it("refuses a hash mismatch and writes nothing", () => {
    const bytes = Buffer.from("real model bytes");
    const bad = model(bytes, { sha256: "0".repeat(64) });
    expect(() => installModel({ model: bad, bytes, outDir: tmp, licenseText: LICENSE })).toThrow(/sha-?256/i);
    expect(fs.readdirSync(tmp)).toEqual([]);
  });

  it("refuses a size mismatch even when the hash is the pinned one", () => {
    const bytes = Buffer.from("real model bytes");
    expect(() => installModel({ model: model(bytes, { bytes: 5 }), bytes, outDir: tmp, licenseText: LICENSE })).toThrow(/size|bytes/i);
    expect(fs.readdirSync(tmp)).toEqual([]);
  });

  it("replaces an older install of the same id instead of mixing parts", () => {
    const first = Buffer.alloc(30 * MiB, 1);
    installModel({ model: model(first), bytes: first, outDir: tmp, licenseText: LICENSE });
    expect(fs.readdirSync(path.join(tmp, "m1", "p"))).toHaveLength(2);
    const second = Buffer.from("tiny");
    installModel({ model: model(second), bytes: second, outDir: tmp, licenseText: LICENSE });
    expect(fs.readdirSync(path.join(tmp, "m1", "p"))).toEqual([`m1.${sha(second).slice(0, 8)}.part0`]);
  });
});

describe("isUpToDate", () => {
  it("is true only for an intact install of the pinned hash", () => {
    const bytes = Buffer.alloc(30 * MiB, 9);
    const m = model(bytes);
    expect(isUpToDate({ model: m, outDir: tmp })).toBe(false);
    installModel({ model: m, bytes, outDir: tmp, licenseText: LICENSE });
    expect(isUpToDate({ model: m, outDir: tmp })).toBe(true);
    // a different pin
    expect(isUpToDate({ model: { ...m, sha256: "1".repeat(64) }, outDir: tmp })).toBe(false);
    // a damaged part
    fs.appendFileSync(path.join(tmp, "m1", "p", `m1.${m.sha256.slice(0, 8)}.part1`), "x");
    expect(isUpToDate({ model: m, outDir: tmp })).toBe(false);
  });
});

describe("parseModelsLock", () => {
  const ok = { version: 1, models: [model(Buffer.from("a"), { url: "https://github.com/x/y/a.onnx" })] };
  it("accepts a well-formed lock", () => {
    expect(parseModelsLock(JSON.stringify(ok)).models).toHaveLength(1);
  });
  it("rejects a bad hash, a non-https url, a duplicate id and a licence outside the allow-list", () => {
    const bad = (patch: object) => JSON.stringify({ ...ok, models: [{ ...ok.models[0], ...patch }] });
    expect(() => parseModelsLock(bad({ sha256: "xyz" }))).toThrow(/sha256/);
    expect(() => parseModelsLock(bad({ url: "http://example.com/a.onnx" }))).toThrow(/https/);
    expect(() => parseModelsLock(bad({ license: { spdx: "CC-BY-NC-4.0", file: "licenses/x" } }))).toThrow(/licen[cs]e/i);
    expect(() => parseModelsLock(JSON.stringify({ ...ok, models: [ok.models[0], ok.models[0]] }))).toThrow(/duplicate/i);
    expect(() => parseModelsLock(bad({ id: "../etc" }))).toThrow(/id/);
  });
  it("reads the real models.lock", () => {
    const real = parseModelsLock(fs.readFileSync(new URL("../models.lock", import.meta.url), "utf8"));
    expect(real.models.map((m: { id: string }) => m.id)).toEqual(["isnet-general-use", "realesr-general-x4v3", "u2netp", "triposr-triplane", "triposr-triplane-data", "triposr-decoder"]);
  });
});

describe("download", () => {
  // a fake https.get: `script(res)` drives the response
  function fake(script: (res: EventEmitter & { statusCode: number; headers: object; resume(): void; destroy(e?: Error): void; setTimeout(ms: number, cb: () => void): void }) => void) {
    return (_url: URL, _opts: object, cb: (res: never) => void) => {
      const req = new EventEmitter() as EventEmitter & { destroy(e?: Error): void };
      req.destroy = (e) => void req.emit("error", e ?? new Error("destroyed"));
      const res = Object.assign(new EventEmitter(), {
        statusCode: 200,
        headers: {},
        resume() {},
        destroy(e?: Error) {
          res.emit("error", e ?? new Error("destroyed"));
        },
        setTimeout(ms: number, handler: () => void) {
          timers.push({ ms, handler });
        },
      });
      const timers: { ms: number; handler: () => void }[] = [];
      (res as unknown as { timers: typeof timers }).timers = timers;
      queueMicrotask(() => {
        cb(res as never);
        script(res);
      });
      return req;
    };
  }

  it("returns the bytes of a 200 answer", async () => {
    const get = fake((res) => {
      res.emit("data", Buffer.from("ab"));
      res.emit("data", Buffer.from("cd"));
      res.emit("end");
    });
    await expect(download("https://example.test/m.onnx", 10, { get })).resolves.toEqual(Buffer.from("abcd"));
  });

  it("gives up on a stalled connection instead of hanging the build", async () => {
    const get = fake((res) => {
      res.emit("data", Buffer.from("ab"));
      // the socket goes quiet: the idle timer fires
      (res as unknown as { timers: { handler: () => void }[] }).timers[0]!.handler();
    });
    await expect(download("https://example.test/m.onnx", 10, { get, idleMs: 5 })).rejects.toThrow(/stalled|timed out/i);
  });

  it("stops reading at the pinned size", async () => {
    const get = fake((res) => res.emit("data", Buffer.alloc(11)));
    await expect(download("https://example.test/m.onnx", 10, { get })).rejects.toThrow(/larger than/);
  });

  it("refuses plain http and a non-200 answer", async () => {
    await expect(download("http://example.test/m.onnx", 10)).rejects.toThrow(/https/);
    const get = fake((res) => Object.assign(res, { statusCode: 404 }));
    await expect(download("https://example.test/m.onnx", 10, { get: (u: URL, o: object, cb: (r: never) => void) => get(u, o, ((r: { statusCode: number }) => { r.statusCode = 404; cb(r as never); }) as never) })).rejects.toThrow(/HTTP 404/);
  });
});

describe("selectModels (models that belong to a build-time feature)", () => {
  const lock = {
    models: [
      { id: "always", requires: undefined },
      { id: "needs-capture", requires: "capture" },
    ],
  };
  it("leaves out the 3D Capture models unless the build is made with VITE_CAPTURE=1, so the default deploy does not grow", () => {
    expect(selectModels(lock, {}).map((m: { id: string }) => m.id)).toEqual(["always"]);
    expect(selectModels(lock, { VITE_CAPTURE: "0" }).map((m: { id: string }) => m.id)).toEqual(["always"]);
    expect(selectModels(lock, { VITE_CAPTURE: "1" }).map((m: { id: string }) => m.id)).toEqual(["always", "needs-capture"]);
  });
  it("parseModelsLock only accepts a known `requires` value", () => {
    const text = (requires: unknown) => JSON.stringify({ version: 1, models: [{ ...model(Buffer.from("x")), url: "https://example.org/x", requires }] });
    expect(() => parseModelsLock(text("capture"))).not.toThrow();
    expect(() => parseModelsLock(text(undefined))).not.toThrow();
    expect(() => parseModelsLock(text("everything"))).toThrow(/requires/);
  });
  it("the real models.lock keeps every model the converter needs outside the flag", () => {
    const real = parseModelsLock(fs.readFileSync("models.lock", "utf8"));
    const base = selectModels(real, {}).map((m: { id: string }) => m.id);
    expect(base).toEqual(expect.arrayContaining(["isnet-general-use", "u2netp", "realesr-general-x4v3"]));
    expect(base.some((id: string) => id.startsWith("triposr"))).toBe(false);
    expect(selectModels(real, { VITE_CAPTURE: "1" }).map((m: { id: string }) => m.id)).toEqual(expect.arrayContaining(["triposr-triplane", "triposr-triplane-data", "triposr-decoder"]));
  });
});

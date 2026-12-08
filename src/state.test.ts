import { describe, expect, it, vi } from "vitest";
import { MAX_FILE_BYTES, rowsReducer, type Row } from "./state";

function file(name: string, size = 10, type = "image/png"): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe("rowsReducer", () => {
  it("add creates queued rows", () => {
    const rows = rowsReducer([], { type: "add", files: [file("a.png"), file("b.JPG", 10, "image/jpeg")], target: "webp" });
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.status)).toEqual(["queued", "queued"]);
    expect(rows.map((r) => r.target)).toEqual(["webp", "webp"]);
    expect(rows.map((r) => r.src)).toEqual(["png", "jpeg"]);
    expect(new Set(rows.map((r) => r.id)).size).toBe(2);
  });

  it("setTarget all updates only queued rows", () => {
    let rows = rowsReducer([], { type: "add", files: [file("a.png"), file("b.png"), file("c.png")], target: "webp" });
    rows = rowsReducer(rows, { type: "start", id: rows[1]!.id, at: 1 });
    rows = rowsReducer(rows, { type: "setTarget", id: "all", target: "jpeg" });
    expect(rows.map((r) => r.target)).toEqual(["jpeg", "webp", "jpeg"]);
    expect(rows[1]!.status).toBe("working");
  });

  it("oversized file is added as error too_large", () => {
    const big = file("big.png");
    Object.defineProperty(big, "size", { value: MAX_FILE_BYTES + 1 });
    const spy = vi.spyOn(big, "arrayBuffer");
    const rows = rowsReducer([], { type: "add", files: [big], target: "png" });
    expect(rows[0]!.status).toBe("error");
    expect(rows[0]!.result).toEqual({ ok: false, code: "too_large" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("a file of exactly the limit is accepted", () => {
    const f = file("edge.png");
    Object.defineProperty(f, "size", { value: MAX_FILE_BYTES });
    expect(rowsReducer([], { type: "add", files: [f], target: "png" })[0]!.status).toBe("queued");
  });

  it("start marks a queued row working", () => {
    const rows = rowsReducer([], { type: "add", files: [file("a.png")], target: "png" });
    const out = rowsReducer(rows, { type: "start", id: rows[0]!.id, at: 42 });
    expect(out[0]).toMatchObject({ status: "working", startedAt: 42 });
  });

  it("finish marks ok rows done with the output name", () => {
    let rows = rowsReducer([], { type: "add", files: [file("a.png")], target: "webp" });
    const id = rows[0]!.id;
    const result = { ok: true as const, bytes: new ArrayBuffer(3), mime: "image/webp", extension: "webp" };
    rows = rowsReducer(rows, { type: "finish", id, result, outName: "a.webp" });
    expect(rows[0]).toMatchObject({ status: "done", outName: "a.webp", result });
  });

  it("finish marks error rows with the error code", () => {
    let rows = rowsReducer([], { type: "add", files: [file("a.png")], target: "webp" });
    rows = rowsReducer(rows, { type: "finish", id: rows[0]!.id, result: { ok: false, code: "corrupt" } });
    expect(rows[0]!.status).toBe("error");
    expect(rows[0]!.result).toEqual({ ok: false, code: "corrupt" });
    expect(rows[0]!.outName).toBeUndefined();
  });

  it("finish for an unknown id changes nothing", () => {
    const rows: Row[] = rowsReducer([], { type: "add", files: [file("a.png")], target: "webp" });
    expect(rowsReducer(rows, { type: "finish", id: "nope", result: { ok: false, code: "corrupt" } })).toBe(rows);
  });

  it("setTarget on one finished row requeues only that row", () => {
    let rows = rowsReducer([], { type: "add", files: [file("a.png"), file("b.png")], target: "webp" });
    const ok = { ok: true as const, bytes: new ArrayBuffer(1), mime: "image/webp", extension: "webp" };
    rows = rowsReducer(rows, { type: "finish", id: rows[0]!.id, result: ok, outName: "a.webp" });
    rows = rowsReducer(rows, { type: "finish", id: rows[1]!.id, result: ok, outName: "b.webp" });
    rows = rowsReducer(rows, { type: "setTarget", id: rows[0]!.id, target: "png" });
    expect(rows[0]).toMatchObject({ status: "queued", target: "png" });
    expect(rows[0]!.result).toBeUndefined();
    expect(rows[1]!.status).toBe("done");
  });

  it("setTarget does not revive a too_large row", () => {
    const big = file("big.png");
    Object.defineProperty(big, "size", { value: MAX_FILE_BYTES + 1 });
    let rows = rowsReducer([], { type: "add", files: [big], target: "png" });
    rows = rowsReducer(rows, { type: "setTarget", id: rows[0]!.id, target: "jpeg" });
    expect(rows[0]!.status).toBe("error");
  });

  it("remove drops one row", () => {
    let rows = rowsReducer([], { type: "add", files: [file("a.png"), file("b.png")], target: "png" });
    const keep = rows[1]!;
    rows = rowsReducer(rows, { type: "remove", id: rows[0]!.id });
    expect(rows).toEqual([keep]);
  });

  it("clear empties the list", () => {
    let rows = rowsReducer([], { type: "add", files: [file("a.png")], target: "png" });
    rows = rowsReducer(rows, { type: "clear" });
    expect(rows).toEqual([]);
  });
});

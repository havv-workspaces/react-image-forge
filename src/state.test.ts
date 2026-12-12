import { describe, expect, it, vi } from "vitest";
import { sanitize } from "./editor/recipe";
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

describe("edit recipes in rows", () => {
  const edit = sanitize({ exposure: 1, rotate: 90 });
  const added = () => rowsReducer([], { type: "add", files: [file("a.png"), file("b.png")], target: "jpeg" });

  it("add can carry a restored recipe per file", () => {
    const rows = rowsReducer([], { type: "add", files: [file("a.png"), file("b.png")], target: "jpeg", recipes: [edit, null] });
    expect(rows[0]!.recipe).toEqual(edit);
    expect(rows[1]!.recipe).toBeUndefined();
    expect(rows.map((r) => r.status)).toEqual(["queued", "queued"]);
  });

  it("setRecipe re-queues a finished row with the new recipe and drops its old result", () => {
    let rows = added();
    const id = rows[0]!.id;
    rows = rowsReducer(rows, { type: "start", id });
    rows = rowsReducer(rows, { type: "finish", id, result: { ok: true, bytes: new ArrayBuffer(1), mime: "image/jpeg", extension: "jpg" }, outName: "a.jpg" });
    rows = rowsReducer(rows, { type: "setRecipe", id, recipe: edit });
    expect(rows[0]).toMatchObject({ status: "queued", recipe: edit });
    expect(rows[0]!.outName).toBeUndefined();
    expect(rows[0]!.result).toBeUndefined();
    expect(rows[1]!.status).toBe("queued");
  });

  it("setRecipe with the identity removes the recipe (the row is a plain conversion again)", () => {
    let rows = rowsReducer(added(), { type: "setRecipe", id: added()[0]!.id, recipe: edit });
    const id = rows[0]!.id;
    rows = rowsReducer(rows, { type: "setRecipe", id, recipe: sanitize({}) });
    expect(rows[0]!.recipe).toBeUndefined();
  });

  it("an unchanged recipe does not re-queue anything", () => {
    let rows = added();
    const id = rows[0]!.id;
    rows = rowsReducer(rows, { type: "setRecipe", id, recipe: edit });
    rows = rowsReducer(rows, { type: "start", id });
    const before = rows;
    expect(rowsReducer(rows, { type: "setRecipe", id, recipe: sanitize({ exposure: 1, rotate: 90 }) })).toBe(before);
  });

  it("a working row is not touched (its result would be for the old recipe: it is re-queued when it finishes)", () => {
    let rows = added();
    const id = rows[0]!.id;
    rows = rowsReducer(rows, { type: "start", id });
    rows = rowsReducer(rows, { type: "setRecipe", id, recipe: edit });
    expect(rows[0]).toMatchObject({ status: "working", recipe: edit, recipeStale: true });
    rows = rowsReducer(rows, { type: "finish", id, result: { ok: true, bytes: new ArrayBuffer(1), mime: "image/jpeg", extension: "jpg" }, outName: "a.jpg" });
    expect(rows[0]).toMatchObject({ status: "queued", recipe: edit });
    expect(rows[0]!.recipeStale).toBeUndefined();
  });

  it("changing the target keeps the recipe", () => {
    let rows = rowsReducer([], { type: "add", files: [file("a.png")], target: "jpeg", recipes: [edit] });
    const id = rows[0]!.id;
    rows = rowsReducer(rows, { type: "start", id });
    rows = rowsReducer(rows, { type: "finish", id, result: { ok: true, bytes: new ArrayBuffer(1), mime: "image/jpeg", extension: "jpg" }, outName: "a.jpg" });
    rows = rowsReducer(rows, { type: "setTarget", id, target: "png" });
    expect(rows[0]).toMatchObject({ target: "png", status: "queued", recipe: edit });
  });

  describe("Edit pictures live in their own list", () => {
    const add = (rows: Row[], names: string[], origin?: "edit") =>
      rowsReducer(rows, { type: "add", files: names.map((n) => file(n, 10, n.endsWith(".svg") ? "image/svg+xml" : n.endsWith(".jpg") ? "image/jpeg" : "image/png")), target: origin ? "keep" : "webp", ...(origin ? { origin } : {}) });

    it("adding with origin edit tags the rows and 'keep' becomes each picture's own format", () => {
      const rows = add([], ["a.jpg", "b.png", "c.svg"], "edit");
      expect(rows.map((r) => r.origin)).toEqual(["edit", "edit", "edit"]);
      expect(rows.map((r) => r.target)).toEqual(["jpeg", "png", "png"]);
    });

    it("Convert rows carry no origin", () => {
      expect(add([], ["a.png"])[0]!.origin).toBeUndefined();
    });

    it("setTarget all only touches the list it names", () => {
      let rows = add(add([], ["a.png"]), ["b.png"], "edit");
      rows = rowsReducer(rows, { type: "setTarget", id: "all", target: "jpeg", origin: "convert" });
      expect(rows.map((r) => r.target)).toEqual(["jpeg", "png"]);
      rows = rowsReducer(rows, { type: "setTarget", id: "all", target: "keep", origin: "edit" });
      expect(rows.map((r) => r.target)).toEqual(["jpeg", "png"]);
      rows = rowsReducer(rows, { type: "setTarget", id: "all", target: "webp", origin: "edit" });
      expect(rows.map((r) => r.target)).toEqual(["jpeg", "webp"]);
    });

    it("clear with an origin empties only that list", () => {
      const rows = add(add([], ["a.png"]), ["b.png", "c.png"], "edit");
      expect(rowsReducer(rows, { type: "clear", origin: "edit" }).map((r) => r.file.name)).toEqual(["a.png"]);
      expect(rowsReducer(rows, { type: "clear", origin: "convert" }).map((r) => r.file.name)).toEqual(["b.png", "c.png"]);
      expect(rowsReducer(rows, { type: "clear" })).toEqual([]);
    });

    it("an edit row stays an edit row when its recipe or format changes and it is queued again", () => {
      let rows = add([], ["a.png"], "edit");
      const id = rows[0]!.id;
      rows = rowsReducer(rows, { type: "start", id, at: 1 });
      rows = rowsReducer(rows, { type: "finish", id, result: { ok: true, bytes: new ArrayBuffer(1), mime: "image/png", extension: "png", width: 1, height: 1, srcFormat: "png" } as never, outName: "a.png" });
      rows = rowsReducer(rows, { type: "setRecipe", id, recipe: sanitize({ exposure: 0.5 } as never) });
      expect(rows[0]).toMatchObject({ origin: "edit", status: "queued" });
      rows = rowsReducer(rows, { type: "start", id, at: 2 });
      rows = rowsReducer(rows, { type: "finish", id, result: { ok: false, code: "corrupt" } });
      rows = rowsReducer(rows, { type: "setTarget", id, target: "jpeg" });
      expect(rows[0]).toMatchObject({ origin: "edit", status: "queued", target: "jpeg" });
    });
  });
});

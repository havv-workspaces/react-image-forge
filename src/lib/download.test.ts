import { afterEach, describe, expect, it, vi } from "vitest";
import { saveBlob } from "./download";

type FakeAnchor = { href: string; download: string; rel: string; hidden: boolean; click: () => void; remove: () => void };

function setup() {
  const anchor: FakeAnchor = { href: "", download: "", rel: "", hidden: false, click: vi.fn(), remove: vi.fn() };
  const created: Blob[] = [];
  vi.stubGlobal("document", { createElement: () => anchor, body: { append: vi.fn() } });
  vi.stubGlobal("URL", { createObjectURL: (b: Blob) => (created.push(b), `blob:test/${created.length}`), revokeObjectURL: vi.fn() });
  return { anchor, created };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("saveBlob", () => {
  it("downloads under the given name and clicks once", () => {
    const { anchor } = setup();
    saveBlob(new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" }), "photo.webp");
    expect(anchor.download).toBe("photo.webp");
    expect(anchor.click).toHaveBeenCalledTimes(1);
    expect(anchor.remove).toHaveBeenCalledTimes(1);
  });

  it("never exposes a displayable MIME type, so no browser opens the image instead of saving it", async () => {
    const { created } = setup();
    for (const type of ["image/webp", "image/avif", "image/png", "application/zip"]) saveBlob(new Blob([new Uint8Array([9, 8, 7])], { type }), "x");
    expect(created).toHaveLength(4);
    for (const b of created) {
      expect(b.type).toBe("application/octet-stream");
      expect(new Uint8Array(await b.arrayBuffer())).toEqual(new Uint8Array([9, 8, 7]));
    }
  });
});

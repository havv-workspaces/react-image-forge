import { describe, expect, it } from "vitest";
import { PRESETS, stickerFileName } from "./presets";

describe("presets", () => {
  it("pins the four outputs", () => {
    expect(PRESETS.telegram).toMatchObject({ frame: "square", side: 512, format: "webp", maxBytes: 512_000, official: true });
    expect(PRESETS.whatsapp).toMatchObject({ frame: "square", side: 512, format: "webp", maxBytes: 100_000, official: true });
    for (const k of ["facebook", "instagram"] as const) expect(PRESETS[k]).toMatchObject({ frame: "tight", side: 1080, format: "png", maxBytes: null, official: false });
  });
  it("names the file after the picture and the platform", () => {
    expect(stickerFileName("a/meo.jpg", "telegram")).toBe("meo.telegram.webp");
    expect(stickerFileName("meo.jpg", "instagram")).toBe("meo.instagram.png");
    expect(stickerFileName(".hidden", "facebook")).toBe("image.facebook.png");
  });
});

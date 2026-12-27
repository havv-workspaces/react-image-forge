// The four outputs a sticker can be made for. Telegram and WhatsApp publish their rules; Facebook and Instagram
// have none for importing a sticker file, so theirs are our choice (`official: false`).
export type StickerTarget = "telegram" | "whatsapp" | "facebook" | "instagram";

export interface Preset {
  target: StickerTarget;
  /** "square": a fixed side x side canvas. "tight": the canvas follows the picture, longer side = `side`. */
  frame: "square" | "tight";
  side: 512 | 1080;
  format: "webp" | "png";
  /** 1 KB = 1000 bytes, to stay on the safe side of either reading. */
  maxBytes: number | null;
  official: boolean;
}

export const PRESETS: Record<StickerTarget, Preset> = {
  telegram: { target: "telegram", frame: "square", side: 512, format: "webp", maxBytes: 512_000, official: true },
  whatsapp: { target: "whatsapp", frame: "square", side: 512, format: "webp", maxBytes: 100_000, official: true },
  facebook: { target: "facebook", frame: "tight", side: 1080, format: "png", maxBytes: null, official: false },
  instagram: { target: "instagram", frame: "tight", side: 1080, format: "png", maxBytes: null, official: false },
};

/** `<name>.<platform>.<webp|png>`, without the original's folder and extension. */
export function stickerFileName(original: string, target: StickerTarget): string {
  const leaf = original.split(/[\\/]/).pop() ?? "";
  const dot = leaf.lastIndexOf(".");
  const base = (dot >= 0 ? leaf.slice(0, dot) : leaf) || "image";
  return `${base}.${target}.${PRESETS[target].format}`;
}

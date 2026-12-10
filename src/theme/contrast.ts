// WCAG contrast of the theme palettes, computed from the CSS itself so a palette edit cannot silently break AA.

type Rgb = [number, number, number];

function parse(colour: string): { rgb: Rgb; alpha: number } {
  const c = colour.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(c);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], alpha: 1 };
  }
  const short = /^#([0-9a-f]{3})$/i.exec(c);
  if (short) {
    const [r, g, b] = [...short[1]!].map((d) => parseInt(d + d, 16));
    return { rgb: [r!, g!, b!], alpha: 1 };
  }
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(c);
  if (rgba) return { rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])], alpha: rgba[4] === undefined ? 1 : Number(rgba[4]) };
  throw new Error(`cannot read colour ${JSON.stringify(colour)}`);
}

const toHex = (rgb: Rgb) => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

/** `fg` laid over the opaque colour `bg`, as `#rrggbb`. */
export function composite(fg: string, bg: string): string {
  const f = parse(fg);
  if (f.alpha >= 1) return toHex(f.rgb);
  const b = parse(bg).rgb;
  return toHex(f.rgb.map((v, i) => v * f.alpha + b[i]! * (1 - f.alpha)) as Rgb);
}

const channel = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** WCAG 2 contrast ratio (1..21); a translucent `a` is first laid over `b`. */
export function contrastRatio(a: string, b: string): number {
  const back = parse(b).rgb;
  const front = parse(composite(a, b)).rgb;
  const [hi, lo] = [luminance(front), luminance(back)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The custom properties declared in every rule whose selector list contains `selector`. */
function declared(css: string, selector: RegExp): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selector.test(rule[1]!)) continue;
    for (const d of rule[2]!.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) out[d[1]!.slice(2)] = d[2]!.trim();
  }
  return out;
}

/** The colours a theme ends up with: the shared tokens for `light`/`dark`, then the app palette over them. */
export function parsePalette(tokensCss: string, palettesCss: string, theme: string): Record<string, string> {
  const own = new RegExp(`\\[data-theme="${theme.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\]`);
  const base = theme === "light" || theme === "dark" ? declared(tokensCss, own) : {};
  return { ...base, ...declared(palettesCss, own) };
}

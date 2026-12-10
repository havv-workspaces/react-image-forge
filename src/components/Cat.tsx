interface Props {
  size: "small" | "large";
  className?: string;
}

const SIZES = { small: { px: 40, src: "/brand/mun-cat-128.webp" }, large: { px: 192, src: "/brand/mun-cat-384.webp" } } as const;

/** The logo cat, cut out of its page. Decorative: the scene's own filter (cat.css) dresses it. */
export function Cat({ size, className }: Props) {
  const s = SIZES[size];
  return <img className={`cat cat--${size}${className ? ` ${className}` : ""}`} src={s.src} alt="" aria-hidden="true" width={s.px} height={s.px} decoding="async" />;
}

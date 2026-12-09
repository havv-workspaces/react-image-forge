import type { ConvertNotice, ErrorCode } from "./forge/types";

export type Lang = "en" | "vi";
export const LANG_KEY = "lang";

const en = {
  "app.name": "image-forge",
  "app.tagline": "Convert images in your browser",
  "privacy": "Images never leave your device. We never store or log IP addresses.",
  "nav.language": "Language",
  "nav.theme": "Theme",
  "theme.light": "Switch to light theme",
  "theme.dark": "Switch to dark theme",
  "drop.title": "Drop images here or click to choose",
  "drop.hint": "Up to 50 MB each. You can also paste from the clipboard.",
  "drop.active": "Release to add the images",
  "drop.label": "Add images",
  "opts.title": "Options",
  "opts.target": "Convert all to",
  "opts.quality": "Quality",
  "opts.resize": "Resize",
  "opts.maxWidth": "Max width (px)",
  "opts.maxHeight": "Max height (px)",
  "opts.svgWidth": "SVG raster width (px)",
  "opts.qualityNote": "Lower quality gives smaller files.",
  "row.target": "Output format for {name}",
  "row.remove": "Remove {name}",
  "row.download": "Download {name}",
  "row.queued": "Waiting",
  "row.working": "Converting",
  "row.done": "Done",
  "row.error": "Failed",
  "row.same": "same size",
  "row.downloadShort": "Download",
  "list.title": "Files",
  "list.count": "{n} files",
  "list.downloadAll": "Download all (.zip)",
  "list.zipping": "Building ZIP",
  "list.clear": "Clear all",
  "live.done": "{name} converted to {target}",
  "live.error": "{name}: {message}",
  "live.removed": "{name} removed",
  "live.cleared": "All files removed",
  "live.zipReady": "ZIP downloaded",
  "live.allDone": "Finished: {ok} converted, {failed} failed",
  "err.too_large": "This file is larger than the 50 MB limit.",
  "err.too_many_pixels": "This image has more than 50 megapixels (50 MP), which is over the limit.",
  "err.unknown_format": "This file is not a recognised image format.",
  "err.unsupported": "This image uses a feature that is not supported.",
  "err.corrupt": "This file could not be read. It may be damaged or not an image.",
  "err.corrupt_svg": "This SVG is too complex or uses unsupported features.",
  "err.encode_failed": "Could not encode this image with the chosen settings.",
  "err.encode_failed_avif": "Could not encode this image (AVIF output is limited to 16 megapixels).",
  "err.bad_options": "The chosen options are not valid for this image.",
  "err.worker_crashed": "The browser ran out of memory while converting this image. Try again with the Resize option (a smaller width) or a smaller image.",
  "err.worker_timeout": "This image took too long to convert. Try Resize or a smaller image.",
  "err.worker_timeout_limit": "This image took too long to convert (limit {limit}). Try Resize or a smaller image.",
  "err.worker_oom": "The browser ran out of memory while converting this image. Try again with the Resize option (a smaller width) or a smaller image.",
  "err.zip_too_large": "The ZIP would be too large. Download the files one by one.",
  "err.zip_failed": "Could not build the ZIP. Download the files one by one.",
  "notice.webp_lossless_fallback": "This browser cannot encode lossy WebP, so lossless WebP was used (larger file).",
  "notice.first_frame_only": "Animated image: only the first frame was converted.",
  "fatal.noWasm": "The converter could not be loaded. Reload the page and try again.",
  "empty.title": "Your converted files will appear here",
  "empty.formats": "Supported formats",
  "empty.step1": "Drop or paste images",
  "empty.step2": "Pick a format and quality",
  "empty.step3": "Download one by one or as a ZIP",
} as const;

export type Key = keyof typeof en;

const vi: Record<Key, string> = {
  "app.name": "image-forge",
  "app.tagline": "Chuyển đổi ảnh ngay trong trình duyệt",
  "privacy": "Ảnh không bao giờ rời khỏi thiết bị của bạn. Chúng tôi không lưu và không ghi log địa chỉ IP.",
  "nav.language": "Ngôn ngữ",
  "nav.theme": "Giao diện",
  "theme.light": "Chuyển sang giao diện sáng",
  "theme.dark": "Chuyển sang giao diện tối",
  "drop.title": "Thả ảnh vào đây hoặc bấm để chọn",
  "drop.hint": "Tối đa 50 MB mỗi tệp. Bạn cũng có thể dán ảnh từ bộ nhớ tạm.",
  "drop.active": "Thả chuột để thêm ảnh",
  "drop.label": "Thêm ảnh",
  "opts.title": "Tùy chọn",
  "opts.target": "Chuyển tất cả sang",
  "opts.quality": "Chất lượng",
  "opts.resize": "Đổi kích thước",
  "opts.maxWidth": "Rộng tối đa (px)",
  "opts.maxHeight": "Cao tối đa (px)",
  "opts.svgWidth": "Chiều rộng khi chuyển SVG (px)",
  "opts.qualityNote": "Chất lượng thấp hơn cho tệp nhỏ hơn.",
  "row.target": "Định dạng đầu ra của {name}",
  "row.remove": "Xóa {name}",
  "row.download": "Tải {name}",
  "row.queued": "Đang chờ",
  "row.working": "Đang chuyển đổi",
  "row.done": "Xong",
  "row.error": "Lỗi",
  "row.same": "cùng dung lượng",
  "row.downloadShort": "Tải",
  "list.title": "Tệp",
  "list.count": "{n} tệp",
  "list.downloadAll": "Tải tất cả (.zip)",
  "list.zipping": "Đang tạo ZIP",
  "list.clear": "Xóa tất cả",
  "live.done": "Đã chuyển {name} sang {target}",
  "live.error": "{name}: {message}",
  "live.removed": "Đã xóa {name}",
  "live.cleared": "Đã xóa tất cả tệp",
  "live.zipReady": "Đã tải ZIP",
  "live.allDone": "Hoàn tất: {ok} tệp thành công, {failed} tệp lỗi",
  "err.too_large": "Tệp này lớn hơn giới hạn 50 MB.",
  "err.too_many_pixels": "Ảnh này vượt quá 50 megapixel (50 MP), vượt giới hạn cho phép.",
  "err.unknown_format": "Tệp này không phải định dạng ảnh được nhận diện.",
  "err.unsupported": "Ảnh này dùng tính năng chưa được hỗ trợ.",
  "err.corrupt": "Không đọc được tệp này. Tệp có thể bị hỏng hoặc không phải ảnh.",
  "err.corrupt_svg": "SVG này quá phức tạp hoặc dùng tính năng chưa được hỗ trợ.",
  "err.encode_failed": "Không thể mã hóa ảnh này với các thiết lập đã chọn.",
  "err.encode_failed_avif": "Không thể mã hóa ảnh này (đầu ra AVIF giới hạn ở 16 megapixel).",
  "err.bad_options": "Các tùy chọn đã chọn không hợp lệ với ảnh này.",
  "err.worker_crashed": "Trình duyệt hết bộ nhớ khi chuyển đổi ảnh này. Hãy thử lại với tùy chọn Đổi kích thước (chiều rộng nhỏ hơn) hoặc dùng ảnh nhỏ hơn.",
  "err.worker_timeout": "Ảnh này mất quá lâu để chuyển đổi. Hãy thử Đổi kích thước hoặc dùng ảnh nhỏ hơn.",
  "err.worker_timeout_limit": "Ảnh này mất quá lâu để chuyển đổi (giới hạn {limit}). Hãy thử Đổi kích thước hoặc dùng ảnh nhỏ hơn.",
  "err.worker_oom": "Trình duyệt hết bộ nhớ khi chuyển đổi ảnh này. Hãy thử lại với tùy chọn Đổi kích thước (chiều rộng nhỏ hơn) hoặc dùng ảnh nhỏ hơn.",
  "err.zip_too_large": "Tệp ZIP sẽ quá lớn. Hãy tải từng tệp một.",
  "err.zip_failed": "Không thể tạo ZIP. Hãy tải từng tệp một.",
  "notice.webp_lossless_fallback": "Trình duyệt này không mã hóa được WebP có suy hao nên đã dùng WebP không suy hao (tệp lớn hơn).",
  "notice.first_frame_only": "Ảnh động: chỉ chuyển đổi khung hình đầu tiên.",
  "fatal.noWasm": "Không tải được bộ chuyển đổi. Hãy tải lại trang và thử lại.",
  "empty.title": "Các tệp đã chuyển đổi sẽ hiện ở đây",
  "empty.formats": "Định dạng hỗ trợ",
  "empty.step1": "Thả hoặc dán ảnh",
  "empty.step2": "Chọn định dạng và chất lượng",
  "empty.step3": "Tải từng tệp hoặc cả ZIP",
};

const dict: Record<Lang, Record<Key, string>> = { en, vi };

export type Translate = (key: Key, vars?: Record<string, string | number>) => string;

export function makeT(lang: Lang): Translate {
  const d = dict[lang];
  return (key, vars) => {
    const s = d[key];
    return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? "")) : s;
  };
}

export function detectLang(): Lang {
  try {
    const stored = localStorage.getItem(LANG_KEY);
    if (stored === "en" || stored === "vi") return stored;
  } catch {
    // storage unavailable: fall through to the default
  }
  return "en";
}

export function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore: preference is simply not persisted
  }
  document.documentElement.lang = lang;
}

export function errorMessage(t: Translate, code: ErrorCode | "zip_too_large" | "zip_failed", ctx: { target?: string; src?: string; timeoutMs?: number } = {}): string {
  if (code === "worker_timeout" && ctx.timeoutMs) {
    const sec = Math.round(ctx.timeoutMs / 1000);
    const limit = sec % 60 === 0 ? `${sec / 60} min` : `${sec} s`;
    return t("err.worker_timeout_limit", { limit });
  }
  if (code === "encode_failed" && ctx.target === "avif") return t("err.encode_failed_avif");
  if (code === "corrupt" && ctx.src === "svg") return t("err.corrupt_svg");
  return t(`err.${code}`);
}

export function noticeMessage(t: Translate, notice: ConvertNotice): string {
  return t(`notice.${notice}`);
}

// Copy and share, only where the browser has them.
export const canCopyPng = (): boolean => typeof navigator.clipboard?.write === "function" && typeof ClipboardItem === "function";

/** Must be called inside the click: the picture is handed over as a promise (Safari requires this). */
export const copyPng = (png: Promise<Blob>): Promise<void> => navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);

export const canShareFile = (file: File): boolean => typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });

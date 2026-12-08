# Safari checklist (owner, on an Apple device)

Safari is not covered by automated runs on the owner's Windows machine (CI runs WebKit, which is not the same as Safari on iOS). Fill this table after the first deploy, then commit it.

| Field | Value |
|---|---|
| Device | |
| iOS / macOS version | |
| Safari version | |
| Date | |
| URL tested | |

Mark each row `pass`, `fail` (add a note) or `n/a`.

| # | Check | Result | Notes |
|---|---|---|---|
| 1 | JPEG to PNG | | |
| 2 | JPEG to WebP; if Safari cannot encode lossy WebP, the fallback notice appears and the file is lossless | | |
| 3 | JPEG to AVIF | | |
| 4 | JPEG to GIF, BMP, ICO, TIFF, TGA, QOI, PNM (one row per target) | | |
| 5 | PNG to JPEG, WebP, AVIF, GIF, BMP, ICO, TIFF, TGA, QOI, PNM (one row per target) | | |
| 6 | AVIF input (decoded by the browser) | | |
| 7 | SVG to PNG, and an animated GIF to PNG (shows the first-frame notice) | | |
| 8 | Oversized file (over 52,428,800 bytes = 50 MiB) is refused with a clear message | | |
| 9 | Corrupt file ends in an error row, not a hang | | |
| 10 | Several files at once, then the download-all (.zip) button ("Download all (.zip)" / "Tải tất cả (.zip)") saves a ZIP with unique names | | |
| 11 | Language switch EN and VI; the privacy sentence reads exactly as the first paragraph of the README Privacy section (EN and VI) | | |
| 12 | Dark mode and light mode | | |
| 13 | 375 px wide layout: no horizontal scroll, buttons reachable | | |
| 14 | Safari Web Inspector > Network: no request carries image data. Counters are batched: convert about 20 files or switch tab/close the page to flush, with Do Not Track and Global Privacy Control off; the payload has only `src`, `dst`, `ok`. No request at all is also acceptable | | |
| 15 | AVIF output of an image over 16 megapixels is refused with the AVIF limit message | | |
| 16 | A large image (tens of megapixels) either converts or shows the "out of memory" hint, never a blank page | | |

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
| 2 | JPEG to WebP (lossy notice shown if the browser cannot encode lossy WebP) | | |
| 3 | JPEG to AVIF | | |
| 4 | JPEG to GIF, BMP, ICO, TIFF, TGA, QOI, PNM (one row per target) | | |
| 5 | PNG to JPEG, WebP, AVIF, GIF, BMP, ICO, TIFF, TGA, QOI, PNM (one row per target) | | |
| 6 | AVIF input (decoded by the browser) | | |
| 7 | Lossy WebP shows the fallback notice when lossy encoding is unavailable | | |
| 8 | Oversized file (over 50 MB) is refused with a clear message | | |
| 9 | Corrupt file ends in an error row, not a hang | | |
| 10 | Several files at once, then "Download ZIP" saves a ZIP with unique names | | |
| 11 | Language switch EN and VI; the privacy sentence reads exactly as in the README | | |
| 12 | Dark mode and light mode | | |
| 13 | 375 px wide layout: no horizontal scroll, buttons reachable | | |
| 14 | Safari Web Inspector > Network: no request carries image data (only `POST /api/events`) | | |
| 15 | A large image (tens of megapixels) either converts or shows the "out of memory" hint, never a blank page | | |

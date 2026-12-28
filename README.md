# react-image-forge

Free in-browser image converter (React + Vite + TypeScript). Conversion runs on your device with the
Rust core compiled to WebAssembly ([havv-workspaces/rust-image-forge](https://github.com/havv-workspaces/rust-image-forge)).

[Tiếng Việt](README.vi.md)

**Remove object** tab: draw around something and it is painted over on your device (LaMa, a 35 MB download the first time). The rest of the picture is not changed; large areas, faces, text and patterns may come out blurred. Pictures up to 16 megapixels.

**Style** tab: turn a photo into one of ten looks on your device: pen, sketch, cartoon, comic, portrait, oil, watercolour, pixel art, a painter (Van Gogh, Hokusai, Munch, Klimt) or colourising a black-and-white photo. Oil, watercolour and pixel art need no download; the others fetch a model of 8 to 12 MB the first time (colourising: 129 MB, and it runs on the CPU). The portrait works on a square you place around the face: small faces come out without eyes. Colours of a colourised photo are guessed. Pictures up to 16 megapixels.

## Privacy

Images never leave your device. We never store or log IP addresses.

Anonymous format counters (for example jpeg to webp, with a success flag) are sent in batches. They contain no image data, file names, sizes or personal data, and are skipped when your browser sends Do Not Track or Global Privacy Control.

## Supported formats

From the core repository's round-trip tested table (the core reads 11 formats and writes 11; AVIF input is decoded by the browser, so the table lists 12 readable formats):

| Format | Read | Write | Notes |
|---|---|---|---|
| JPEG, PNG, BMP, TIFF, QOI, PNM | yes | yes | |
| WebP | yes | yes | Lossy output uses the browser encoder when available, otherwise lossless (a notice is shown) |
| AVIF | yes (decoded by the browser) | yes | Output limited to 16 megapixels |
| GIF | yes | yes | First frame of animations only |
| ICO | yes | yes | Output capped at 256x256 |
| TGA | yes | yes | |
| SVG | yes | no | Input only, 2 MiB maximum; complex documents are refused |

Metadata (EXIF, GPS, ICC) is always removed.

## Limits

- File size 50 MiB (checked in the UI) and image size 50 megapixels (checked from the header before decoding; for AVIF input the browser decodes first and the pixel count is checked right after).
- Per-job time limit: 60 s by default, 240 s for AVIF output, at least 120 s for inputs over 20 MiB (max 300 s). A job over its limit is cancelled and its worker replaced.
- Workers are recycled after any job whose input is 8 MiB or larger, because WebAssembly memory never shrinks.
- Very large images (tens of megapixels) can exhaust browser memory, especially on phones; the app then suggests Resize or a smaller image.

For performance numbers see the core repository's `docs/benchmarks.md` (native measurements; this README does not repeat them).

## Run locally (Windows, no Docker)

Needs Node 22.18 or newer and a global `pnpm` (v12). With `forge.version` = `local` the artifacts are copied from the Rust repo at `../../../rust/apps/image-forge` (workspace-root `rust/` tree), so **build it first** (see its README): `wasm-pack build crates/wasm --target web --release` for the wasm package, plus `worker-build --release` in `crates/worker` for the Worker. Otherwise `pnpm forge:fetch*` exits with "Rust artifacts are not built yet".

```sh
pnpm install --ignore-workspace
pnpm forge:fetch:wasm   # wasm package only: enough for dev, build and unit tests
pnpm forge:fetch        # also the Worker build (needed for wrangler / deploy)
pnpm dev                # http://localhost:5180
pnpm build
pnpm test
```

Reserved ports: 5180 (dev), 4180 (preview), 8787 and 8788 (wrangler). End-to-end tests: `pnpm e2e` (see `docs/deploy.md` for running them against the local Worker, which also checks the security headers).

## Deploy

Manual and owner-only: nothing deploys automatically (live at <https://image-forge.havv-tools.workers.dev>). The Rust release artifacts are pinned by SHA-256 in `forge.sha256` (currently `v0.1.0`); to use a newer Release, set `forge.version`, run `pnpm forge:fetch --pin`, compare the hashes with the Release page and commit. The **Deploy** workflow runs only by hand on `main`, and merging or pushing never deploys. Steps, Cloudflare token and D1 setup: `docs/deploy.md`. Safari manual checks: `docs/safari-checklist.md`.

## License

MIT

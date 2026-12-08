# image-forge-web

Free in-browser image converter (React + Vite + TypeScript). Conversion runs on your device with the
Rust core compiled to WebAssembly ([havv-workspaces/image-forge](https://github.com/havv-workspaces/image-forge)).

## Privacy

Images never leave your device. We never store or log IP addresses. Anonymous format counters (e.g. jpeg→webp) are sent in batches; they contain no image data, file names, sizes or personal data, and are skipped if your browser sends Do Not Track.

[Tiếng Việt](README.vi.md)

## Development

```sh
pnpm install
pnpm forge:fetch   # copies (forge.version = local) or downloads the pinned wasm/worker artifacts into vendor/
pnpm forge:fetch:wasm   # copies only the wasm package (enough for dev/build/tests; the Worker build is only needed to deploy)
pnpm dev           # http://localhost:5180
pnpm build
pnpm test
```

Reserved ports: 5180 (dev), 4180 (preview), 8787 and 8788 (wrangler).

## Limits

- Per-job time limit: 60 s by default, 240 s for AVIF output, at least 120 s for inputs over 20 MiB (max 300 s). A job over its limit is cancelled and its worker replaced.
- Workers are recycled after any job whose input is 8 MiB or larger, because WebAssembly memory never shrinks.
- Memory caveat: very large images (tens of megapixels) can exhaust browser memory, especially on phones; the app then suggests Resize or a smaller image.

## Limits

- Per-job time limit: 60 s by default, 240 s for AVIF output, at least 120 s for inputs over 20 MiB (max 300 s). A job over its limit is cancelled and its worker replaced.
- Workers are recycled after any job whose input is 8 MiB or larger, because WebAssembly memory never shrinks.
- Memory caveat: very large images (tens of megapixels) can exhaust browser memory, especially on phones; the app then suggests Resize or a smaller image.

## License

MIT

# Vendored: arrival-space/splat.js

- Source: https://github.com/arrival-space/splat.js
- Commit: a84620c05f210a304b2d8de1d5c9f19d3657126f (2026-10-21)
- License: MIT (see LICENSE), copyright Stratum1 GmbH
- Copied: `src/` unchanged, except `src/vendor/mediabunny.min.mjs` (MPL-2.0, only used by video frame extraction, a Phase 3 feature) which is left out. `io/video.js` imports it lazily, so do not call the video functions until it is added back.
- Not imported by the app yet: it needs a real photo set to measure (spikes S3/S4). Do not edit these files; to update, re-copy from a new pinned commit.
- Types: `session.d.ts` was added by us (not in the pinned commit). The app imports `session.js` only, never `index.js` (it re-exports `io/video.js`, which needs mediabunny).

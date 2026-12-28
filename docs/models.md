# On-device models: evaluation and choice

These features run in the browser with ONNX Runtime Web (WebGPU first, wasm as the fallback). Nothing is uploaded and
no request leaves our origin at runtime. `models.lock` pins what is served; this file records why.

## Chosen

| Feature | Model | Licence | Size | Source |
|---|---|---|---|---|
| Remove background | IS-Net `isnet-general-use` (1024x1024) | Apache-2.0 (DIS, Xuebin Qin) | 178,648,008 bytes (170 MiB) | rembg release `v0.0.0` asset, the ONNX export of the authors' `isnet-general-use.pth` |
| Upscale 2x / 4x | Real-ESRGAN `realesr-general-x4v3` (SRVGGNetCompact, about 1.2 M parameters) | BSD-3-Clause (Xintao Wang) | 4,867,416 bytes (4.6 MiB) | ONNX export in the `EasyImageSharp/EasyImageSharp-models` Hugging Face repository, pinned to a commit |
| Remove object | LaMa (big-lama), convolution weights in int4/int8 (512x512) | Apache-2.0 (advimman/lama; export by Carve) | 36,931,151 bytes (35.2 MiB) | `othytenk/lama-int4-int8` on Hugging Face, pinned to a commit (a small third-party copy: the hash pin is the guard) |

The files are pinned by SHA-256 in `models.lock`; `@workspaces/shared/tools/fetch-models.mjs` refuses a download whose hash differs.
The ONNX exports are third-party conversions of the authors' weights: the weights' licence is the authors' (above),
the hosting repositories are only where the bytes come from. The owner delegated the choice to the strongest,
best-reviewed permissive model (2026-12-10).

## Method

Six photographs from the owner's library (three bouquets, three of a cat; no documents or people), each model
run in Microsoft Edge 158 on a Windows machine with an NVIDIA GPU and 12 logical cores, a page that is cross-origin
isolated, onnxruntime-web 1.31.1. WebGPU numbers are the warm run (the first run also compiles shaders, about
0.4 to 1 s once); wasm uses 4 threads. Mask quality was judged by eye on a flat green background
(`scratchpad` contact sheets, not committed because they are the owner's photographs).

## Background removal

| Model | Size | Session create (WebGPU) | Warm run, WebGPU | Warm run, wasm | Quality |
|---|---|---|---|---|---|
| U2-Netp (320 px, Apache-2.0) | 4.4 MiB | 1.1 s | 41 ms | 410 ms | cat acceptable; bouquets lose most flowers and keep ghost halos |
| **IS-Net general use (1024 px, Apache-2.0)** | 170 MiB | 1.2 s | 210 ms | 3.0 s | clean edges on fur and petals, whole bouquet kept; small green fringe on whiskers |
| BiRefNet general tiny (1024 px, MIT) | 214 MiB | 6.0 s | failed: ORT WebGPU shader error | not tried | not rated (does not run on this runtime) |
| silueta (320 px) | 42 MiB | not run | not run | not run | excluded: its only provenance is an issue comment in the U2-Net repository, so the licence chain is not documented |

IS-Net is the only one that gave usable masks on all six photographs on both execution providers. The price is the
download: 170 MiB once, then Cache Storage. The UI shows the size before downloading and lets the user cancel.
U2-Netp stays an option for a future "fast, lower quality" choice; it is not shipped now.

Possible later reduction (not done): an fp16 or int8 re-export of IS-Net would be about 85 or 45 MiB; it needs the
`onnx` Python tooling and a quality re-check, so it is a separate task.

## Upscaling

| Model | Size | Tile 128 px in, 512 px out: WebGPU | wasm | Quality |
|---|---|---|---|---|
| **realesr-general-x4v3** | 4.6 MiB | 17 ms warm (first run 191 ms) | 380 to 420 ms | sharper than the browser's bicubic on petal edges and veins, no visible artefacts on three crops |

`RealESRGAN_x4plus` (64 MiB) was not run: it is 14 times larger and the compact general model already beats bicubic
clearly; revisit if the owner wants heavier output.

## Input and output contract (also in `models.lock`)

- IS-Net: RGB, resized to 1024x1024, `(x/255 - 0.5) / 1`, NCHW float32, input name `input_image`; output
  `output_image` `[1,1,1024,1024]`, min-max normalised to 0..1 (rembg's post-processing), then upsampled to the image.
- Real-ESRGAN: RGB in 0..1, NCHW float32, input name `input`, dynamic height and width; output `output`
  `[1,3,4H,4W]` in 0..1. 2x is the 4x result resized down by the Rust stitcher.

## Object removal (trial of 2026-12-27; the owner chose LaMa int4/int8)

onnxruntime-web 1.31.1 in Edge, one 512x512 crop per case, the same masks for every file. Three cases paste an object
on a background from this repository (so the true background is known), one removes part of a drawing. No
photographs yet: the owner's own pictures may change the verdict.

| File | Size | WebGPU | wasm | Fill quality |
|---|---|---|---|---|
| MI-GAN `migan.onnx` (MIT) | 29,546,882 bytes | runs | runs | smudges on grid paper, a dark blot at a gear |
| MI-GAN `migan_pipeline_v2.onnx` (MIT) | 28,079,181 bytes | runs | runs | same as above |
| LaMa int4/int8 `lama_int4_int8_r4.onnx` (Apache-2.0) | 36,931,151 bytes | runs | runs | clearly better: grid lines and texture continue; removing part of a drawing is poor with all three |

Contracts, read from the graphs (both need two inputs, so `SessionCache.run` in `react-shared` is not enough for either):

- MI-GAN: `image` uint8 `[1,3,H,W]`, `mask` uint8 `[1,1,H,W]` with **255 = keep, 0 = remove**; output `result` uint8 `[1,3,H,W]`.
- LaMa: `image` float32 `[1,3,512,512]` RGB 0..1, `mask` float32 `[1,1,512,512]` with **1 = remove**; output `output` float32 RGB **0..255**. Session option `extra.session.disable_quant_qdq = "1"`.

## Style tab (2026-12-27)

Chosen by running every candidate and the pixel-code alternatives on the same public photographs; the looks that code
does as well or better use no model (oil, watercolour, pixel art).

| Use | Model | Licence | Bytes | Weights against the authors' |
|---|---|---|---|---|
| pen, cartoon | informative-drawings `anime` | MIT | 8,602,686 | 12/12 tensors equal |
| sketch | informative-drawings `opensketch` | MIT | 8,602,686 | 12/12 |
| comic lines | informative-drawings `contour` | MIT | 8,602,686 | 12/12 |
| portrait | animegan2-pytorch `face_paint_512_v2` | MIT | 8,594,990 | 24/24 byte-identical |
| painters | Magenta arbitrary stylization, painting half | Apache-2.0 | 12,521,756 | 43/46 byte-identical to Google's TF Hub model, 3 with batch norm folded in by the conversion |
| colourise | DDColor-tiny fp16 | Apache-2.0 | 135,444,402 | not compared; the uploader documents the source and export |

Rejected: AnimeGANv2/v3 originals (non-commercial licence); whole-picture cartoon models (faces lose their eyes when small).

On this GPU the output against the wasm provider differs by at most 0.004 on average for every model except DDColor,
which is off by 28 units of Lab colour: DDColor runs on wasm only.

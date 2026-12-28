# react-image-forge

Công cụ chuyển đổi ảnh miễn phí chạy ngay trong trình duyệt (React + Vite + TypeScript). Việc chuyển đổi diễn ra
trên thiết bị của bạn bằng lõi Rust biên dịch sang WebAssembly ([havv-workspaces/rust-image-forge](https://github.com/havv-workspaces/rust-image-forge)).

[English](README.md)

Tab **Xoá vật thể**: khoanh một vật, nó được vẽ bù ngay trên máy bạn (LaMa, lần đầu tải 35 MB). Phần còn lại của ảnh giữ nguyên; vùng lớn, mặt người, chữ và hoa văn có thể bị nhoè. Ảnh tối đa 16 megapixel.

Tab **Phong cách**: biến ảnh chụp thành một trong mười kiểu ngay trên máy: bút mực, phác thảo, hoạt hình, truyện tranh, chân dung, sơn dầu, màu nước, pixel, danh họa (Van Gogh, Hokusai, Munch, Klimt) hoặc tô màu ảnh đen trắng. Sơn dầu, màu nước và pixel không cần tải; các kiểu khác tải model 8 đến 12 MB ở lần đầu (tô màu: 129 MB, chạy bằng CPU). Chân dung làm trên khung vuông bạn đặt quanh mặt: mặt quá nhỏ sẽ mất mắt. Màu của ảnh được tô là do máy đoán. Ảnh tối đa 16 megapixel.

## Quyền riêng tư

Ảnh không bao giờ rời khỏi thiết bị của bạn. Chúng tôi không lưu và không ghi log địa chỉ IP.

Bộ đếm định dạng ẩn danh (ví dụ jpeg sang webp, kèm cờ thành công) được gửi theo lô. Chúng không chứa dữ liệu ảnh, tên tệp, kích thước hay dữ liệu cá nhân, và sẽ bị bỏ qua nếu trình duyệt gửi tín hiệu Do Not Track hoặc Global Privacy Control.

## Định dạng hỗ trợ

Lấy từ bảng đã kiểm thử vòng đi-về của repo lõi (lõi đọc 11 và ghi 11 định dạng; đầu vào AVIF do trình duyệt giải mã nên bảng liệt kê 12 định dạng đọc):

| Định dạng | Đọc | Ghi | Ghi chú |
|---|---|---|---|
| JPEG, PNG, BMP, TIFF, QOI, PNM | có | có | |
| WebP | có | có | WebP có suy hao dùng bộ mã hoá của trình duyệt nếu có, nếu không dùng không suy hao (có thông báo) |
| AVIF | có (trình duyệt giải mã) | có | Đầu ra tối đa 16 megapixel |
| GIF | có | có | Chỉ khung hình đầu của ảnh động |
| ICO | có | có | Đầu ra tối đa 256x256 |
| TGA | có | có | |
| SVG | có | không | Chỉ làm đầu vào, tối đa 2 MiB; tài liệu quá phức tạp bị từ chối |

Metadata (EXIF, GPS, ICC) luôn bị loại bỏ.

## Giới hạn

- Tệp tối đa 50 MiB (kiểm tra ở giao diện), ảnh tối đa 50 megapixel (kiểm tra từ header trước khi giải mã; với AVIF, trình duyệt giải mã trước rồi mới kiểm số điểm ảnh).
- Giới hạn thời gian mỗi việc: 60 s mặc định, 240 s với đầu ra AVIF, tối thiểu 120 s với đầu vào trên 20 MiB (tối đa 300 s). Việc quá hạn bị huỷ và worker được thay.
- Worker được thay sau mỗi việc có đầu vào từ 8 MiB trở lên, vì bộ nhớ WebAssembly không bao giờ co lại.
- Ảnh rất lớn (hàng chục megapixel) có thể làm cạn bộ nhớ trình duyệt, nhất là trên điện thoại; khi đó ứng dụng gợi ý Đổi kích thước hoặc dùng ảnh nhỏ hơn.

Số liệu hiệu năng xem `docs/benchmarks.md` của repo lõi (đo native; README này không lặp lại).

## Chạy cục bộ (Windows, không cần Docker)

Cần Node 22.18 trở lên và `pnpm` toàn cục (v12). Khi `forge.version` là `local`, artifact được sao chép từ repo Rust ở `../../../rust/apps/image-forge` (thư mục `rust/` ở root workspace), nên phải **build repo đó trước** (xem README của nó): `wasm-pack build crates/wasm --target web --release` cho gói wasm, và `worker-build --release` trong `crates/worker` cho Worker. Nếu không, `pnpm forge:fetch*` thoát với "Rust artifacts are not built yet".

```sh
pnpm install --ignore-workspace
pnpm forge:fetch:wasm   # chỉ gói wasm: đủ cho dev, build và test đơn vị
pnpm forge:fetch        # thêm bản build Worker (cần cho wrangler / triển khai)
pnpm dev                # http://localhost:5180
pnpm build
pnpm test
```

Cổng dành riêng: 5180 (dev), 4180 (preview), 8787 và 8788 (wrangler). Test đầu-cuối: `pnpm e2e` (xem `docs/deploy.md` để chạy với Worker cục bộ, có kiểm tra header bảo mật).

## Triển khai

Thủ công và chỉ chủ dự án làm: không có gì tự triển khai (đang chạy tại <https://image-forge.havv-tools.workers.dev>). Artifact release của repo Rust được ghim bằng SHA-256 trong `forge.sha256` (hiện là `v0.1.0`); muốn dùng Release mới hơn, đặt `forge.version`, chạy `pnpm forge:fetch --pin`, đối chiếu hash với trang Release rồi commit. Workflow **Deploy** chỉ chạy bằng tay trên `main`; push hay merge không bao giờ tự triển khai. Các bước, token Cloudflare và D1: `docs/deploy.md`. Kiểm tra Safari thủ công: `docs/safari-checklist.md`.

## Giấy phép

MIT

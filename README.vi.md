# image-forge-web

Công cụ chuyển đổi ảnh miễn phí chạy ngay trong trình duyệt (React + Vite + TypeScript). Việc chuyển đổi diễn ra
trên thiết bị của bạn bằng lõi Rust biên dịch sang WebAssembly ([havv-workspaces/image-forge](https://github.com/havv-workspaces/image-forge)).

[English](README.md)

## Quyền riêng tư

Ảnh không bao giờ rời khỏi thiết bị của bạn. Chúng tôi không lưu và không ghi log địa chỉ IP.

Bộ đếm định dạng ẩn danh (ví dụ jpeg sang webp, kèm cờ thành công) được gửi theo lô. Chúng không chứa dữ liệu ảnh, tên tệp, kích thước hay dữ liệu cá nhân, và sẽ bị bỏ qua nếu trình duyệt gửi tín hiệu Do Not Track hoặc Global Privacy Control.

## Định dạng hỗ trợ

Lấy từ bảng đã kiểm thử vòng đi-về của repo lõi (11 định dạng đọc, 11 định dạng ghi):

| Định dạng | Đọc | Ghi | Ghi chú |
|---|---|---|---|
| JPEG, PNG, BMP, TIFF, QOI, PNM | có | có | |
| WebP | có | có | WebP lossy dùng bộ mã hoá của trình duyệt nếu có, nếu không dùng lossless (có thông báo) |
| AVIF | có (trình duyệt giải mã) | có | Đầu ra tối đa 16 megapixel |
| GIF | có | có | Chỉ khung hình đầu của ảnh động |
| ICO | có | có | Đầu ra tối đa 256x256 |
| TGA | có | có | |
| SVG | có | không | Chỉ làm đầu vào, tối đa 2 MiB; tài liệu quá phức tạp bị từ chối |

Metadata (EXIF, GPS, ICC) luôn bị loại bỏ.

## Giới hạn

- Tệp tối đa 50 MB, ảnh tối đa 50 megapixel (kiểm tra từ header trước khi giải mã).
- Giới hạn thời gian mỗi việc: 60 s mặc định, 240 s với đầu ra AVIF, tối thiểu 120 s với đầu vào trên 20 MiB (tối đa 300 s). Việc quá hạn bị huỷ và worker được thay.
- Worker được thay sau mỗi việc có đầu vào từ 8 MiB trở lên, vì bộ nhớ WebAssembly không bao giờ co lại.
- Ảnh rất lớn (hàng chục megapixel) có thể làm cạn bộ nhớ trình duyệt, nhất là trên điện thoại; khi đó ứng dụng gợi ý Resize hoặc dùng ảnh nhỏ hơn.

Số liệu hiệu năng xem `docs/benchmarks.md` của repo lõi (đo native; README này không lặp lại).

## Chạy cục bộ (Windows, không cần Docker)

Cần Node 22 và `pnpm` toàn cục (v12). Khi `forge.version` là `local`, repo Rust phải nằm cạnh (`../../../rust/apps/image-forge`).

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

Thủ công và chỉ chủ dự án làm: không có gì tự triển khai. Artifact release của repo Rust được ghim bằng SHA-256 trong `forge.sha256` (`pnpm forge:fetch --pin`), và workflow **Deploy** chỉ chạy bằng tay trên `main`. Các bước, token Cloudflare và D1: `docs/deploy.md`. Kiểm tra Safari thủ công: `docs/safari-checklist.md`.

## Giấy phép

MIT

# image-forge-web

Công cụ chuyển đổi ảnh miễn phí chạy ngay trong trình duyệt (React + Vite + TypeScript). Việc chuyển đổi diễn ra
trên thiết bị của bạn bằng lõi Rust biên dịch sang WebAssembly ([havv-workspaces/image-forge](https://github.com/havv-workspaces/image-forge)).

## Quyền riêng tư

Ảnh không bao giờ rời khỏi thiết bị của bạn. Chúng tôi không lưu và không ghi log địa chỉ IP. Bộ đếm định dạng ẩn danh (ví dụ jpeg→webp) được gửi theo lô; chúng không chứa dữ liệu ảnh, tên tệp, kích thước hay dữ liệu cá nhân, và sẽ bị bỏ qua nếu trình duyệt của bạn gửi tín hiệu Do Not Track.

[English](README.md)

## Phát triển

```sh
pnpm install
pnpm forge:fetch   # sao chép (forge.version = local) hoặc tải artifact wasm/worker đã ghim vào vendor/
pnpm forge:fetch:wasm   # chỉ sao chép gói wasm (đủ cho dev/build/test; bản build Worker chỉ cần khi triển khai)
pnpm dev           # http://localhost:5180
pnpm build
pnpm test
```

Cổng dành riêng: 5180 (dev), 4180 (preview), 8787 và 8788 (wrangler).

## Giới hạn

- Giới hạn thời gian mỗi tác vụ: mặc định 60 giây, 240 giây với đầu ra AVIF, tối thiểu 120 giây với ảnh nguồn trên 20 MiB (tối đa 300 giây). Quá giới hạn thì tác vụ bị hủy và worker được thay mới.
- Worker được tái tạo sau mỗi tác vụ có ảnh nguồn từ 8 MiB trở lên, vì bộ nhớ WebAssembly không bao giờ co lại.
- Lưu ý bộ nhớ: ảnh rất lớn (hàng chục megapixel) có thể làm cạn bộ nhớ trình duyệt, nhất là trên điện thoại; khi đó ứng dụng gợi ý dùng Đổi kích thước hoặc ảnh nhỏ hơn.

## Giấy phép

MIT

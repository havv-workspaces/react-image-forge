# image-forge-web

Công cụ chuyển đổi ảnh miễn phí chạy ngay trong trình duyệt (React + Vite + TypeScript). Việc chuyển đổi diễn ra
trên thiết bị của bạn bằng lõi Rust biên dịch sang WebAssembly ([havv-workspaces/image-forge](https://github.com/havv-workspaces/image-forge)).

Ảnh không bao giờ rời khỏi thiết bị của bạn. Chúng tôi không lưu và không ghi log địa chỉ IP.

[English](README.md)

## Phát triển

```sh
pnpm install
pnpm forge:fetch   # sao chép (forge.version = local) hoặc tải artifact wasm/worker đã ghim vào vendor/
pnpm dev           # http://localhost:5180
pnpm build
pnpm test
```

Cổng dành riêng: 5180 (dev), 4180 (preview), 8787 và 8788 (wrangler).

## Giấy phép

MIT

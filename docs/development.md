# Phát triển trên Windows

## Thiết lập

1. Chuẩn bị Git, PowerShell 7 và Node.js kèm npm. Phiên bản mục tiêu của R00.1 là Node.js 26.14.0 và npm 11.21.3.
2. Clone repository từ GitHub sau khi thay đổi được duyệt và đưa lên nhánh dùng chung. Mở PowerShell tại thư mục chứa `package.json`.
3. Nếu Codex dùng Node.js riêng hoặc thiếu npm trên `PATH`, đặt thư mục Node.js của Windows ở đầu `PATH` trong mỗi phiên chạy lệnh. Điều chỉnh đường dẫn nếu máy cài Node.js ở vị trí khác.

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
Get-Command node,npm.cmd,npx.cmd | Select-Object Name,Source
node -v
npm.cmd -v
npm.cmd ci
```

`npm ci` dùng phiên bản đã khóa trong `package-lock.json`. Lần cài đầu cần truy cập npm registry. Lần chạy composition hoặc render đầu tiên cũng có thể cần tải Chrome Headless Shell nếu Remotion chưa có browser tương thích. Remotion 4 cung cấp FFmpeg và FFprobe qua gói compositor theo nền tảng.

`package.json` ghim `ws` cho Remotion renderer để dùng bản đã vá [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr). Khi nâng cấp Remotion, kiểm tra lại dependency này và chạy `npm.cmd audit`.

## Kiểm tra và render

```powershell
npm.cmd run typecheck
npm.cmd run compositions
npm.cmd run render:demo
```

Danh sách composition dự kiến có `FoundationDemo`, kích thước 720 × 1280, 30 fps và 90 frame. Bản render H.264 được ghi vào `output/foundation-demo.mp4`. Video dài 3 giây và không có âm thanh.

Chạy `npm.cmd run studio` để mở Studio. Dừng Studio bằng Ctrl+C trong terminal đang chạy. Đối chiếu kích thước, FPS và thời lượng sau khi thay đổi cấu hình composition.

Tham khảo [thiết lập Remotion](https://www.remotion.dev/docs/), [lệnh compositions](https://www.remotion.dev/docs/cli/compositions), [lệnh render](https://www.remotion.dev/docs/cli/render) và [các binary theo nền tảng](https://www.remotion.dev/docs/options/binaries-directory).

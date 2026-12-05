# R01.2 — Master Orchestrator Runtime V0

Runtime chạy tuần tự bằng Node.js 26 và TypeScript, dùng thư viện tích hợp của Node.js. Giữ nguyên các lệnh và composition Remotion hiện có. Registry trong `fixtures.ts` mô phỏng S01–S07 bằng JSON. S05/S06 có hai lượt dựng và căn thử, tiếp theo là cổng freeze và căn gói cuối. Dữ liệu thử có nhãn `SIMULATION`, không tạo media, gọi API, sinh ảnh hoặc TTS. Kết quả S07 ghi render và visual review là `NOT_RUN` và `productionReady: false`.

## Chạy trên Windows

[S01 Story Intelligence V1](story-intelligence.md) đăng ký executor riêng ở `EXECUTION` và dừng sau S01. Hướng dẫn bên dưới dùng registry fixture.

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
npm.cmd ci
npm.cmd run typecheck
npm.cmd run test:orchestrator
npm.cmd run orchestrator:fixture -- review-ok first
npm.cmd run orchestrator:fixture -- review-ok first
npm.cmd run orchestrator:fixture -- review-blocked never
```

Kịch bản `first` hội tụ ở lượt đầu, `second` hội tụ ở lượt hai và `never` chuyển S05 sang `BLOCKED` với exit code 1. Gọi lại cùng run ID và kịch bản để resume. Nếu muốn bắt đầu run độc lập, chọn ID mới hoặc bỏ ID để nhận UUID. Kết quả CLI liệt kê trạng thái, từng attempt, fingerprint, ref, vấn đề và `cacheHit` theo bước.

## Lưu trữ và phục hồi

- Dữ liệu nằm trong `output/orchestrator-runs/<mode>/<run-id>/`, đã được Git bỏ qua. `checkpoint.json` là bản ghi có checksum. Thư mục `artifacts/` chứa JSON định danh theo SHA-256. Tệp tạm được ghi và flush trước khi đổi tên trong cùng thư mục. Artifact có thể còn lại sau gián đoạn, việc bàn giao chỉ dùng artifact có checkpoint `VERIFIED` hợp lệ.
- `writer.lock` dùng tạo tệp độc quyền và ghi PID. Nếu hệ điều hành kết thúc tiến trình đột ngột, lock có thể còn sót. Xác nhận không còn tiến trình ghi run đó trước khi gỡ **chỉ** lock của run tương ứng rồi chạy lại. Runtime đối soát attempt `RUNNING` thành `INTERRUPTED` và tính attempt đó vào ngân sách. Kiểm thử fault injection dừng giữa publish artifact và checkpoint, rồi chạy resume thực.
- Retry dùng ba attempt tối đa cho mỗi fingerprint, lưu qua resume. Lỗi transient chỉ được retry với executor có cờ retry-safe. Lỗi kỹ thuật đi vào `FAILED`, vấn đề cần đánh giá nghiệp vụ hoặc hình ảnh vào `BLOCKED`. Khi checkpoint hỏng hoặc artifact thiếu/sai hash, giữ dữ liệu chẩn đoán và chặn reuse. Có thể dùng run ID mới cho lần chạy độc lập sau khi kiểm tra lỗi.
- Cache V0 giới hạn trong lịch sử của cùng run và mode. Registry version, schema hỗ trợ, chính sách validation, config đầu vào, refs và fingerprint upstream quyết định cache. Khi thay implementation hoặc quy tắc kiểm tra, tăng version hoặc policy tương ứng. Các đường dẫn và thao tác lưu trữ giả định thư mục run cục bộ do người dùng kiểm soát.
- Runtime V0 gọi executor đồng bộ, hữu hạn trong fixture và có điểm fault injection cho test. Timeout cưỡng chế cho executor bên ngoài, cache liên run, QA hình ảnh thực tế và recovery sau mất điện nằm ngoài kiểm chứng V0. `EXECUTION` có namespace riêng, và registry fixture chỉ chạy ở `SIMULATION`. Runtime chỉ cho S07 ở `EXECUTION` với bước RenderArtifact có verifier cho QA receipt và checksum. [S07 R08.1](render-qa.md) cung cấp verifier này.
- ID fixture được tạo từ hash của input và refs, với revision cố định bằng `1`. Đổi input có thể tạo ID khác. Quy tắc này chỉ phục vụ dữ liệu `SIMULATION`. Triển khai production phải dùng cơ chế định danh và revision riêng theo [hợp đồng dữ liệu](data-contracts.md), với ID giữ ổn định qua các lần sửa cùng thực thể.

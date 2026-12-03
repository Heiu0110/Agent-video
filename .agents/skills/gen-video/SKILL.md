---
name: gen-video
description: Điều phối pipeline Agent-video S01–S07. Dùng khi người dùng yêu cầu thiết kế, kiểm tra pipeline bằng fixture mô phỏng, chẩn đoán một run hoặc đánh giá khả năng chạy workflow video của repo này. Không dùng cho yêu cầu video ngoài Agent-video.
---

# Điều phối Agent-video

Làm việc tại thư mục gốc repo. Đọc [AGENTS.md](../../../AGENTS.md) và [kiến trúc S01–S07](../../../docs/architecture.md) trước khi lập kế hoạch. Dùng [thiết kế điều phối](../../../docs/orchestration.md) khi cần xác định thứ tự, cổng kiểm tra hoặc điều kiện dừng. Dùng [hợp đồng dữ liệu](../../../docs/data-contracts.md) khi cần kiểm tra bàn giao. Xem [Runtime V0](../../../docs/orchestrator-v0.md) khi chạy hoặc phục hồi fixture.

Codex chọn mode theo yêu cầu, xác định phạm vi và giải thích bằng chứng. TypeScript Runtime V0 chạy fixture, kiểm tra phụ thuộc, validation, checkpoint và cache. Giữ trách nhiệm S01–S07 theo tài liệu kiến trúc. S01 chỉ xử lý kịch bản người dùng cung cấp. Gọi runtime trực tiếp cho fixture bằng một luồng và chỉ tách sub-agent nếu có lý do kỹ thuật cụ thể và được phép.

## Chọn mode

- **DESIGN** — Lập kế hoạch hoặc review tài liệu và hợp đồng. Báo rõ các đề xuất cần duyệt. Chỉ báo kết quả kiểm tra thiết kế.
- **SIMULATION** — Dùng fixture JSON có sẵn. Câu “Kiểm tra pipeline Agent-video bằng dữ liệu mô phỏng” chọn mode này. Dùng `first` cho kiểm tra luồng chuẩn, `second` cho hội tụ lượt hai và `never` cho tình huống bị chặn nếu được yêu cầu. Fixture dùng bộ dữ liệu tích hợp của CLI.
- **EXECUTION** — Xác định bước thực sự đã triển khai và được phép chạy. Với kịch bản người dùng cung cấp, dùng [Story Intelligence](../story-intelligence/SKILL.md) và [CLI S01](../../../docs/story-intelligence.md) để xử lý riêng S01. Báo riêng trạng thái kỹ thuật, ngữ nghĩa và khả năng bàn giao. Chỉ ghi approval khi người dùng đã duyệt đúng nội dung và fingerprint trong preview. Dừng ở đầu ra S01 và không kích hoạt S02. S02–S07 hiện chỉ có fixture. S07 `EXECUTION` bị chặn cho tới khi có verifier cho QA receipt và checksum artifact. Nếu yêu cầu sản xuất video thật vượt khả năng hiện tại, báo blocker. Chỉ chạy mô phỏng như một tác vụ riêng khi người dùng yêu cầu. FoundationDemo là composition kiểm tra Remotion độc lập.

## Chạy fixture trên Windows Local

Kiểm tra script `orchestrator:fixture` trong [package.json](../../../package.json). Chạy trong PowerShell tại gốc repo. Bỏ run ID để CLI cấp UUID cho một run mới.

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
npm.cmd run orchestrator:fixture
```

Để resume, dùng `npm.cmd run orchestrator:fixture -- <run-id> <scenario>` với cùng ID và kịch bản đã dùng. Nếu thiếu runtime, script hoặc quyền chạy, báo lỗi thực tế. Khi checkpoint hoặc artifact lỗi, giữ thông tin chẩn đoán và làm theo tài liệu Runtime V0.

## Báo cáo và quyền thực thi

Báo mode, lệnh đã chạy, exit code, trạng thái từng bước hoặc nhóm bước, lý do `BLOCKED` hoặc `FAILED` và đường dẫn checkpoint do CLI trả về. Nếu run có S07, đọc kết quả S07 trước khi diễn giải. `VERIFIED` trong mô phỏng xác nhận đầu ra fixture qua cổng kỹ thuật. Kết quả S07 fixture ghi `render: NOT_RUN`, `visualReview: NOT_RUN` và `productionReady: false`. Chỉ xác nhận production-ready khi QA receipt thực thi thật khớp artifact và đáp ứng các kiểm tra bắt buộc.

Chỉ gọi API trả phí, publish video hoặc commit/push khi người dùng đã cho phép thao tác cụ thể. Giữ media, cache và checkpoint ở vùng cục bộ được Git bỏ qua.

---
name: render-qa
description: Render video Agent-video từ EditTimeline FROZEN và AudioCaptionBundle FINAL đã duyệt, xác minh media thực tế và chuẩn bị ứng viên cho human QA.
---

# S07 Render & Quality Assurance

Đọc [kiến trúc](../../../docs/architecture.md) và [hợp đồng S07](../../../docs/render-qa.md). Ghim đúng cặp S05 FROZEN và S06 FINAL, render props, master WAV và receipt. Để CLI xác minh cả các dependency S01–S04, checkpoint, fingerprint và checksum trước khi render.

Chạy S07 trong EXECUTION với request đã ghim. Dùng lại run ID để resume. Giữ output ở thư mục Git ignore. Đọc receipt và issue report trước khi báo kết quả. Định tuyến lỗi nguồn về Skill sở hữu dependency. Giữ cut, timing, gain và nội dung upstream đã duyệt.

Dừng ở REVIEW_CANDIDATE để review đúng MP4, fingerprint và policy. Chỉ ghi kết quả nghe/xem dựa trên bằng chứng thực tế. Production readiness cần đủ cổng QA và human approval. Fixture SIMULATION không cung cấp bằng chứng production.

---
name: audio-captions
description: Chuẩn bị và kiểm tra audio, caption và provisional alignment S06 cho Agent-video từ các artifact đã duyệt. Dùng cho VoiceTiming, import WAV/MP3, sound design, mixing và bàn giao timing với S05.
---

# S06 Audio & Captions

Đọc [kiến trúc](../../../docs/architecture.md) và [hợp đồng S06](../../../docs/audio-captions.md). Ghim S01, S02, S04, EditTimeline, render props, preview MP4 và QA. DRAFT đã editorial-approved và có provisional readiness là đầu vào hợp lệ. Giữ timing nguồn và báo lỗi khi audio không vừa.

Chọn audio có nguồn và quyền sử dụng rõ. Dùng Imported Audio hoặc âm thanh procedural được gắn nhãn. Tách timing ước tính, fixture, và timing đo được. Giữ nguyên lời được duyệt. Với dự án không thoại, chỉ xử lý nhạc và hiệu ứng đã có trong nguồn. Đặt cue theo keyframe và hình ảnh của hành động, rồi đo onset, clip duration, peak và loudness.

Dùng CLI S06 trong tài liệu. Kiểm tra riêng full decode, video packet integrity và cảm nhận nghe/xem. Chỉ dùng status đo được. Giữ bundle PROVISIONAL khi timeline DRAFT và dừng ở bước bàn giao S05–S06.

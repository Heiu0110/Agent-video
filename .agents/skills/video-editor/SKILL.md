---
name: video-editor
description: Lập và review EditTimeline S05 của Agent-video từ MotionSpec S04 đã duyệt. Dùng cho trim, cut, pacing, khoảng nghỉ, continuity và bàn giao timing cho S06.
---

# S05 Video Editor

Đọc [kiến trúc](../../../docs/architecture.md) và [hợp đồng S05](../../../docs/video-editor.md). Tái sử dụng MotionSpec, hình và QA đã ghim. Dừng nếu cổng S04 không đạt.

Đối chiếu action S02, keyframe S04 và frame mẫu. Bảo vệ action, timing thoại và nghỉ có ý nghĩa trước khi đề xuất trim. Ghi quyết định cùng bằng chứng. Giữ timing nguồn đã chốt. Dùng preview để kiểm tra clip đầu/cuối và các cut.

Dùng CLI S05 và Remotion preview trong tài liệu. DRAFT có thể bàn giao để căn thử. Freeze cần duyệt fingerprint và alignment theo policy. Dừng ở timeline và hợp đồng timing của S06.

Khi cut bị giật, kiểm PTS và frame lặp/rơi trước. So nhiều frame hai phía về chủ thể, bố cục, vận tốc, camera, ánh sáng, màu và trạng thái action. Giữ hard cut có chủ đích. Dùng Match Cut khi hình khớp, Cut on Action khi action tiếp nối. Chỉ thử dissolve khi đủ handle và hai hình có thể chồng mà không tạo bóng đôi. Dùng fade cho nhịp ngắt có chủ đích. Nếu chỉ ánh sáng thay đổi, so một hiệu chỉnh ngắn trên shot vào với cut gốc. Ghi lý do, bằng chứng, rủi ro và giữ mapping nguồn.

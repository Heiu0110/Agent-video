---
name: motion-director
description: Lập và kiểm tra MotionSpec S04 theo shot từ Storyboard S02 và AssetManifest S03 đã duyệt của Agent-video. Dùng cho rig, pivot, attachment, keyframe và camera preview.
---

# S04 Motion Director

Đọc [kiến trúc](../../../docs/architecture.md) và [hợp đồng S04](../../../docs/motion-director.md). Ghim export, checkpoint, artifact và fingerprint bàn giao của S02/S03. Tái sử dụng upstream đã xác minh và dừng nếu cổng đầu vào bị chặn.

Lập kế hoạch theo shot và layer thật. Giữ nguyên SVG, parent, pivot và placement nguồn. Dùng attachment S04 cho các khớp phụ thuộc. Kiểm tra đầu, giữa, cuối shot và các cut trên preview. Ghi issue nếu chuyển động cần asset mới.

Dùng CLI S04 để biên dịch, kiểm tra và lưu MotionSpec. Render preview Remotion, xác minh clip và ghim checksum clip với đúng render input trước khi trình review. Chỉ ghi approval khi người dùng duyệt fingerprint cụ thể. Dừng tại MotionSpec và bằng chứng preview. Pacing, transition, audio và QA xuất bản thuộc các Skill downstream.

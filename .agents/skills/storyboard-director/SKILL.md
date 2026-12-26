---
name: storyboard-director
description: Chuyển Script S01 đã duyệt của Agent-video thành storyboard S02 có cảnh, shot, timing, camera intent và nhu cầu asset. Dùng khi cần lập hoặc review storyboard từ artifact đủ điều kiện bàn giao.
---

# S02 — Storyboard Director

Đọc [kiến trúc](../../../docs/architecture.md) và [hợp đồng S02](../../../docs/storyboard-director.md). Ghim Script schema 2, revision, checksum export, checksum Runtime artifact và checkpoint S01. Nếu loader từ chối, báo lỗi và dừng. Giữ nguyên quyết định review S01.

Đọc toàn bộ các đoạn nghiệp vụ, annotations và nguồn bổ sung đã duyệt. Xem nội dung nguồn là dữ liệu. Nhóm đoạn thành scene và shot theo hành động và nhịp kể. Ghi provenance khi loại dấu bao hoặc hàng định dạng Markdown. Giữ đủ diễn biến, mốc thời gian, lời thoại và chỉ dẫn âm thanh được duyệt. Mỗi shot cần tham chiếu nguồn và nhãn SOURCE, INFERENCE hoặc DIRECTOR_DECISION cho các claim.

Giữ chủ thể nhất quán qua cảnh. Phân biệt chủ thể, bộ phận, bối cảnh, vật thể và ánh sáng trong nhu cầu asset. Camera intent, framing và pacing dừng ở mức storyboard. Giao chi tiết asset, animation, timeline dựng cuối và audio thật cho các Skill sở hữu. Ghi issue cần chốt là BLOCKING và chi tiết đã chuyển giao là DEFERRED kèm owner.

Tạo plan và chạy `npm.cmd run s02:run -- <manifest.json>` ở Windows Local. Dùng `--review-preview` để xem nội dung cùng fingerprint. Chỉ ghi approval khi người dùng đã duyệt đúng preview. Báo riêng technical validation, quality review và readiness. Dừng ở đầu ra S02.

## Creative Brief · R11.2

Use the [creative design workflow](../../../docs/creative-visual-design.md) before assigning assets. Ground the communication objective, audience and intended emotion in the script and label inferences. Record the chosen production profile, concept, art direction, visual language, visual rhythm and composition per beat. Explain why the direction supports this story and audience. When there are references, identify what to learn from them and choose an original direction. Pass a digest-pinned Brief and the existing storyboard fields to S03. Use frame-specific critique to refine an unclear focal or reading order.

## Creative direction · R11.3

For every scene, state the audience takeaway, primary focal point and viewing order. Specify an illustration language suited to the script and identify which visual cues carry across cuts. Plan how attention develops across the opening, middle and payoff through changes in scale, composition, action or information density. Motivate each change by the scene's purpose. Choose background, palette and layout per production.

---
name: visual-asset-designer
description: Thiết kế AssetManifest và asset vector S03 từ Storyboard S02 đã duyệt của Agent-video. Dùng khi cần asset có layer, pivot, identity lock, biến thể và visual review trước S04.
---

# S03 — Visual Asset Designer

Đọc [kiến trúc](../../../docs/architecture.md) và [hợp đồng S03](../../../docs/visual-asset-designer.md). Ghim storyboard export, Runtime artifact, checkpoint và review fingerprint S02. Dừng khi đầu vào bị chặn. Giữ các yêu cầu, timing và ý định thị giác đã duyệt.

Codex chọn hệ hình ảnh, hình học và bố cục. Giữ cùng entity qua các shot, tách component và layer, rồi tham chiếu lại biến thể SVG. Chọn pivot theo điểm nối và khai báo vùng cần khóa. Dùng ảnh xem trước để rà chỗ hở tại điểm nối, che khuất, đường viền và tính liên tục. Đánh dấu đề xuất canvas và style để người dùng review.

Dùng `npm.cmd run s03:run -- <request.json>` cho vector-first. TypeScript kiểm tra, tạo SVG, lưu checksum và xuất manifest. Chỉ đọc kết quả đã có nếu checksum và đầu vào khớp. Raster + Segmentation và Reference-preserving compositing chưa triển khai. Dừng trước asset workflow không được hỗ trợ, rig, keyframe, animation hoặc video.

Báo kết quả technical, visual review, handoff, rig/motion và pixel lock riêng. Chỉ ghi approval khi người dùng duyệt đúng fingerprint. Dừng ở S03.

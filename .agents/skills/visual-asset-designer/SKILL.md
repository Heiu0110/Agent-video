---
name: visual-asset-designer
description: Thiết kế AssetManifest và asset vector S03 từ Storyboard S02 đã duyệt của Agent-video. Dùng khi cần asset có layer, pivot, identity lock, biến thể và visual review trước S04.
---

# S03 — Visual Asset Designer

Đọc [kiến trúc](../../../docs/architecture.md) và [hợp đồng S03](../../../docs/visual-asset-designer.md). Ghim storyboard export, Runtime artifact, checkpoint và review fingerprint S02. Dừng khi đầu vào bị chặn. Giữ các yêu cầu, timing và ý định thị giác đã duyệt.

Codex chọn hệ hình ảnh, hình học và bố cục. Giữ cùng entity qua các shot, tách component và layer, rồi tham chiếu lại biến thể SVG. Chọn pivot theo điểm nối và khai báo vùng cần khóa. Dùng ảnh xem trước để rà chỗ hở tại điểm nối, che khuất, đường viền và tính liên tục. Đánh dấu đề xuất canvas và style để người dùng review.

Dùng `npm.cmd run s03:run -- <request.json>` cho vector-first. TypeScript kiểm tra, tạo SVG, lưu checksum và xuất manifest. Chỉ đọc kết quả đã có nếu checksum và đầu vào khớp. Raster + Segmentation và Reference-preserving compositing chưa triển khai. Dừng trước asset workflow không được hỗ trợ, rig, keyframe, animation hoặc video.

Báo kết quả technical, visual review, handoff, rig/motion và pixel lock riêng. Chỉ ghi approval khi người dùng duyệt đúng fingerprint. Dừng ở S03.

## Visual Design Plan · R11.2

Use the [creative design workflow](../../../docs/creative-visual-design.md). Read and pin the S02 Creative Brief. Specify focal order, type roles and available font faces, harmony, background and layer depth, grid, spacing, negative space, mobile readability and consistency. Distinguish graphic composition, semantic illustration, background, and component finish. Select cards, open typography, shadows, border or detail according to the content and supported primitives. Record unsupported requests with concrete renderer evidence. Render representative composition frames using native inputs and pass the plan, preview and observed findings to the Master. A geometry check does not count as frame inspection.

## Semantic illustration and character design · R11.3

Check silhouettes, identifying features and scale against the subject and its intended action. Build depth through overlap, perspective and foreground, midground and background where useful. Spend detail on features that clarify meaning or guide the eye. For characters, plan readable expressions, posture and gaze, and separate supported face, limb and prop layers where the scene calls for acting. Pin contact points, pivots and occlusion for prop interaction. Record unsupported poses or interactions as handoff limitations.

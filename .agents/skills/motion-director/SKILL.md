---
name: motion-director
description: Lập và kiểm tra MotionSpec S04 theo shot từ Storyboard S02 và AssetManifest S03 đã duyệt của Agent-video. Dùng cho rig, pivot, attachment, keyframe và camera preview.
---

# S04 Motion Director

Đọc [kiến trúc](../../../docs/architecture.md) và [hợp đồng S04](../../../docs/motion-director.md). Ghim export, checkpoint, artifact và fingerprint bàn giao của S02/S03. Tái sử dụng upstream đã xác minh và dừng nếu cổng đầu vào bị chặn.

Lập kế hoạch theo shot và layer thật. Giữ nguyên SVG, parent, pivot và placement nguồn. Dùng attachment S04 cho các khớp phụ thuộc. Kiểm tra đầu, giữa, cuối shot và các cut trên preview. Ghi issue nếu chuyển động cần asset mới.

Dùng CLI S04 để biên dịch, kiểm tra và lưu MotionSpec. Render preview Remotion, xác minh clip và ghim checksum clip với đúng render input trước khi trình review. Chỉ ghi approval khi người dùng duyệt fingerprint cụ thể. Dừng tại MotionSpec và bằng chứng preview. Pacing, transition, audio và QA xuất bản thuộc các Skill downstream.

## Motion Design · R11.2

Use the [creative design workflow](../../../docs/creative-visual-design.md). Pin the S03 Visual Design Plan and select motion by the beat's purpose. Record what leads attention, changes state, preserves continuity or matches measured voice, naming layer keys and anchor windows. Combine existing keyframes and primitives when appropriate. Use causal movement and staged reveals for explainers, keep quiz countdown and confirmation in their correct states, and preserve character and space during storytelling. Supply representative motion frames or an excerpt plus observations of reading holds and transitions for the Master's critique.

## Acting and purposeful movement · R11.3

Give each essential movement a story or teaching purpose. For character scenes, plan anticipation, gesture, reaction and settling around appropriate dialogue or action cues. Use gaze, changes in posture and prop contact where supported. Offset secondary movement to reinforce weight and attention. Time reveals to the intended cue and preserve the reading hold afterward. Prefer a held, readable pose when movement would distract. Use measured narration segment cues when available and record unsupported acting or timing requirements.

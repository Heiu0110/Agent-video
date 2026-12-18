# R10.6 — Visual Direction và Motion Intelligence

R10.6 thêm visual direction và motion cho lớp Educational Graphics, trên cùng Production Coordinator, Creative Review Package, S05 timeline và S07 render. S01 vẫn nhận Canonical Script nguyên văn.

| Skill | Handoff |
| --- | --- |
| S02 | Chọn trọng tâm, hierarchy, khoảng trống có chủ đích, bố cục khác nhau theo mục đích cảnh. Kiểm tra bố cục với vùng hình quan trọng trước freeze. |
| S03 | Chọn illustration theo chức năng cảnh, bảo toàn palette và nhận diện. Color, mode và hình dùng chung khi có lý do. Các mã asset được đề xuất phải đi qua cổng S03 và các pin hiện có trước khi xuất hiện trong picture. |
| S04 | Registry preset và sampler theo frame cho graphic. Rig và animation nguồn vẫn theo MotionSpec đã duyệt. |
| S05 | S05 sở hữu shot, cut và cue window. Dùng số sample WAV đo được để lập timing trước khi freeze, rồi xác minh binding trên timeline cuối. |
| S06 | Voice Intelligence tiếp tục sinh hoặc tiếp nhận WAV theo contract R10.4. Dùng exact segment, revision, start frame và duration từ số sample. |
| S07 | Nạp typography đã duyệt, render Remotion, đối chiếu picture theo box active, chạy audio fidelity và giữ cổng human playback. |

## Visual Direction Rules

Bật `captionsAndOnScreenText.education.visualMotion: "R10.6"` trong SPP-1.0. Planner chuyển mục đích component thành hierarchy, illustration brief, mode, vị trí và motion phù hợp. Registry có HERO (một focal word và nghĩa), EDITORIAL (đường nhấn theo hàng và khoảng trống linh hoạt), SPLIT (hai cách diễn đạt có quan hệ) và FOCUS (câu hỏi và lựa chọn). Chỉ dùng picture focal ở vùng S05/S03 đã xác nhận. Mọi mode giữ safe area và contrast như R10.5.

`illustrations` là mảng `{id, purposes}` do Master/S03 khai báo. Planner ưu tiên ứng viên đúng mục đích và ưu tiên đổi illustration so với cue trước nếu có ứng viên phù hợp. `visualPlan.suggestedAsset` là chỉ dẫn trong Creative Review Package. S03 phải chọn và ghim tài sản thật theo cổng upstream; renderer không tự thay SVG đã duyệt. Có thể ghi đè placement hoặc theme khi visual direction cần khác.

## Motion và timing

Mỗi cue giáo dục có thể khai báo `motion` với `preset`, `duration`, `delay` tính theo frame, `easing`, `direction`, `intensity` và `line` tùy chọn. Tất cả chạy theo frame. Có 17 preset cho fade, slide, scale, pop, spring, bounce, stagger, sequential, mask, keyword, underline, strikethrough, feedback, icon, entrance, exit và progress. Renderer dùng một biến thể theo mục đích, có giới hạn chuyển động và cỡ chữ. ICON_MOVE di chuyển dấu đồ họa trong box; motion của icon upstream thuộc S04. Keyword có thể là dòng từ/cụm từ đã cung cấp. Không đặt timestamp từng từ. Quiz chỉ tô đáp án khi option đã được tác giả chỉ định và reveal event đã được duyệt.

`event.kind` nhận VOICE_START, VOICE_END, SPEAKER_CHANGE, APPROVED_PAUSE, SCENE_TRANSITION hoặc EDUCATIONAL_REVEAL. Voice events dùng `segmentId`, `segmentRevision`; speaker change/pause thêm pin segment liền kề và dữ liệu speaker hoặc `approvedPauseRef`. S05 cut xác minh bằng `frame`; explicit reveal dùng `frame` và `revealRef`. Event không được tràn ra ngoài cửa sổ cue hay pause. Độ dài dòng xác định thời lượng tĩnh đọc tối thiểu. Caption là text tĩnh theo exact [startFrame,endFrame) của audio đã xác minh. Pause dành cho graphic theo quyết định được duyệt. Word-level vẫn chưa triển khai.

Resolved schedule đi cùng cue provenance và render cache. Tái sử dụng WAV và picture upstream theo các pin hiện có. Thay đổi style, motion, timing, font hay bound cue làm đổi key render, không cần chạy lại TTS. Picture Fidelity vẫn so nguồn S05 ngoài vùng overlay và intermediate Remotion trong vùng overlay. Không đổi ngưỡng S07.

## Phạm vi chứng minh

Fixture R10.6 ghim ba WAV có sẵn, đo lại số sample trước khi lập timeline và dùng ba illustration khác theo nội dung. Việc chọn cuối cùng cho asset vẫn cần S03. Kiểm tra frame thu nhỏ 360×640 dành cho visual inspection. Physical mobile, continuous playback, production DIRECTOR E2E, word-level timing và perception QA vẫn chờ nghiệm thu. Không dùng probe để suy ra khả năng motion tổng quát cho mọi layout, tự động tạo illustration hoặc nghiệm thu nội dung phát âm.

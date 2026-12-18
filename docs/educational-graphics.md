# R10.5 — Educational Graphics

Educational Graphics mở rộng lớp Typography của EditorialPreview. Educational data đi qua production plan hiện có. Không có executor, checkpoint hoặc video pipeline riêng.

| Bước | Handoff trong pipeline |
| --- | --- |
| S01 | Canonical Script giữ nguyên. Coordinator đề xuất mục đích từ nhãn trong script và giữ dòng gốc làm căn cứ. |
| S02 | Master chuẩn bị các cue giáo dục, thời lượng, bố cục và vùng bảo vệ cùng storyboard. |
| S03 | Chọn Design System, font và cách trình bày; asset/geometry upstream giữ pin riêng. |
| S04 | Motion preview tiếp tục cho hình và chuyển động nguồn. Giá trị frame của S04 được chuyển sang timeline S05; graphic lấy frame tuyệt đối của timeline khi compositor chạy. |
| S05 | Timeline sở hữu shot, pacing, frame windows và vùng cần giữ sạch. EditorialPreview ghép graphic đúng frame. |
| S06 | Cấp exact caption và timing đã xác minh. Lựa chọn giọng và cache tiếng nói tiếp tục theo R10.4. |
| S07 | Xác minh direction, pin, contrast và protected zones; render Remotion, phân tích picture và giữ human gate. |

## SPP-1.0 và approval

Giữ trường creative metadata `captionsAndOnScreenText`; dạng tùy chọn `education.entries` là danh sách:

- `id`, `excerpt` trích nguyên văn Canonical Script, `source`, `startFrame` inclusive, `endFrame` exclusive, `timing` và `lines`.
- `purpose` là ID component hoặc nhãn Anh/Việt, ví dụ `VOCABULARY_CARD`, `Từ vựng`, `Ngữ pháp`. Nếu để trống, Coordinator dùng roles có cấu trúc; trường hợp không xác định được sẽ báo thiếu direction. Canonical Script dạng chữ thường chỉ sinh đề xuất từ nhãn đoạn, chưa có timing và chưa tự tạo graphic.
- `componentOptions` nhận `placement`, `design` và `progress` nếu dùng progress card. Master có thể gửi native S07 direction đã chuẩn bị thay cho metadata planner. Không nhập `approval` kèm template có planner entries.
- S07 template có `typography.direction`, các font pin, `protectedZones` và `cues` hiện có. Coordinator nối cue đã ánh xạ vào direction trước khi tính Creative Review fingerprint. Mỗi cue ánh xạ ghi SHA-256 của excerpt. Exact display text, ví dụ đúng/sai, bản dịch, quiz và IPA cần nguồn được duyệt; Master không sinh thêm đáp án hoặc xác nhận kiến thức ngôn ngữ.
- Với ENGINEERING, dùng direction đã resolve và approval đúng fingerprint trong native S07 request theo [Typography contract](typography.md). DIRECTOR dùng quyết định ủy quyền của Creative Review Package. SPP schema version giữ 1.0; registry ACP-1.0 ghi PARTIAL.

## Registry và layout

Có 13 kiểu: Dialogue Bubble, Vocabulary, Pronunciation, Translation, Grammar Formula, Correct/Incorrect, Keyword Highlight, Example Sentence, Summary List, Quiz, Lesson Progress, Section Title và Outro/CTA. Chúng là biến thể của một compositor dùng cùng lớp typography. Cấu hình quyết định roles, màu, hierarchy, cách căn, số dòng, vị trí/kích thước và thời lượng, không phụ thuộc nội dung bài mẫu.

`designSystem` nhận background, foreground, accent, scale và radius. Từng component dùng `design` để override. Chọn TTF có glyph rồi đo trong Chromium. Text có hierarchy theo role (caption, tiêu đề, speaker, body, phiên âm, giải nghĩa, công thức, đáp án). Wrap theo từ và thử không quá bốn mức scale; cỡ tối thiểu khoảng 24 px trên canvas 720 px cạnh ngắn. Nếu không vừa, báo lỗi để chỉnh layout. Nhãn, underline và entry motion lấy từ frame với phạm vi cố định; không giả lập karaoke timing. Academic pronunciation cần IPA đã duyệt và accent được khai báo. Summary và quiz là presentation, đáp án và progress đến từ input.

`placement` là x/y/width/height theo tỷ lệ canvas 0–1. Nếu thiếu, dùng lane do registry chỉ định. Bounding box sau khi làm tròn phải nằm trong safe inset 6%. Chặn overlap với cue cùng thời điểm và protected zones theo frame; đụng mép được phép. Design token dùng nền tối đặc và chữ sáng, ratio ít nhất 4,5:1. S07 giữ ngưỡng picture cũ, so nguồn S05 ngoài box active và so Remotion trung gian trong box đã duyệt.

`captionDelivery` mặc định BURN_IN, giữ SRT và kiểm đủ exact cue S06. SIDECAR cho phép graphic giáo dục hiện trên hình trong khi thoại chỉ có trong SRT. Mọi thay đổi direction, vị trí, style, tham chiếu hoặc font pin tác động fingerprint S07. Có thể tạo render revision riêng khi upstream còn hợp lệ; cache cô lập với picture-only.

## Bàn giao R10.6

- Optimizer thử nhiều lane khi chương trình có mật độ thông tin cao. Hiện có anchor mặc định, wrap/scale và reject collision; không tự đẩy chữ sang vùng che hình.
- Cổng kiểm typography trên điện thoại vật lý và trợ năng. Mẫu có ảnh 360×640; human readability và playback còn chờ review.
- Bổ sung kiểm tra factual teaching content và pronunciation từ nguồn biên tập, verified word alignment và timed emphasis.
- Kiểm tra E2E với SPP giáo dục đã duyệt và selective recovery qua Director; benchmark đầy đủ thuộc R11.

## Visual Direction & Motion Intelligence

Xem [hợp đồng R10.6](visual-motion.md) cho motion preset, visual modes và binding vào voice segment đã đo, editorial cut hoặc reveal cue đã duyệt.

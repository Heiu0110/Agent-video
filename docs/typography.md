# R10.5 — Typography và burn-in captions

## Kiểm kê kiến trúc

| Thành phần | Trước R10.5 | R10.5 |
| --- | --- | --- |
| S04 Motion Preview | SUPPORTED, preview chuyển động vector | Giữ contract motion |
| S05 Editorial Preview | SUPPORTED, dựng khung hình theo timeline | Nhận lớp vẽ tùy chọn do S07 gắn vào render props |
| S06 captions | SUPPORTED, nội dung đã duyệt và timing segment từ audio đo được | Giữ cue và SRT làm nguồn chuẩn |
| S07 burn-in | NOT_IMPLEMENTED | PARTIAL, đường render và QA có điều kiện, đã có mẫu Remotion |
| Song ngữ và thẻ từ | NOT_IMPLEMENTED | PARTIAL, hỗ trợ nhóm dòng và vai trò chữ |
| Aspect ratio ngoài 9:16 | NOT_VERIFIED | Kiểm geometry 1:1 và 16:9, chưa có visual probe |
| Word-level alignment, karaoke | NOT_VERIFIED | Chặn yêu cầu word alignment ở R10.5 |

S05 sở hữu timeline. S06 sở hữu chữ caption, segment ID/revision và mốc căn theo WAV. S07 sở hữu render và QA. EditorialPreview có thể vẽ thêm chữ trên chính picture timeline, với frame Remotion làm clock. Mọi tài liệu SPP, ACP và PFR tiếp tục dùng version 1.0.

## Yêu cầu tùy chọn trong S07

`typography.direction` gồm `version: "TYPOGRAPHY-1.0"`, `pictureSha256`, `audioFingerprint`, `fonts`, `protectedZones` và `cues`. Trong ENGINEERING, `typography.approval` gồm `reviewer` và SHA-256 dạng `fingerprint` của canonical JSON direction đã duyệt. Trong DIRECTOR, đưa direction vào S07 template trước khi duyệt Creative Review Package. Coordinator xác minh quyền ủy nhiệm, gắn đúng pin S05/S06 và ghi quyết định DIRECTOR_DELEGATE. Sửa template sau duyệt làm đổi fingerprint gói sáng tạo. Chữ hoặc timing thay đổi làm mất hiệu lực artifact S07 tương ứng. Human playback dùng quy trình S07 riêng.

- Mỗi font có `file`, `sha256`, `source` và `license`. Dùng TTF đã được cấp quyền chạy local. Renderer thử theo thứ tự đã duyệt và chọn font đủ toàn bộ glyph của cue, rồi nạp byte font đó thành family riêng. Kiểm cmap Unicode trước render và font load trong Chromium. Typeface/weight có thể dùng tổng hợp bold của trình duyệt. Không đưa font local vào Git.
- Mỗi cue có ID, preset, anchor TOP/BOTTOM, source provenance, startFrame và endFrame. `protectedZones` ghi các box theo pixel và phạm vi frame cho chủ thể/key visuals. Vùng chữ nằm trong inset 6% cạnh ngắn. Lane tối đa 26% chiều cao. Các vùng được chỉ định cần do production direction xác nhận.
- `lines` gồm exact text, locale và role. Dùng CAPTION cho lời nói. Có thể thêm WORD, PRONUNCIATION, MEANING, EXAMPLE hoặc EXPLANATION từ direction đã duyệt. Dual-line kết hợp CAPTION với bản dịch có provenance. Thẻ từ và ví dụ có thể xuất độc lập với TTS. PRONUNCIATION cần provenance riêng và locale en-US/en-GB được chỉ định. Layout hỗ trợ caption Anh hoặc Việt khi ngôn ngữ tương ứng là nguồn S06.
- CAPTION khớp exact approved text sau NFC, segment ID/revision và [startFrame,endFrame) của S06. Cue giữ rounding upstream từ audio samples. Chữ giáo dục dùng cửa sổ do người soạn chỉ định và mang ESTIMATED hoặc UNVERIFIED. Tùy chọn `highlight` chỉ tô tĩnh một dòng. WORD_ALIGNED cần evidence và contract tương lai. SRT giữ byte và mốc đã duyệt.
- Bảy preset dùng chung cỡ tương đối cạnh ngắn, weight, spacing, line-height và alignment. Chromium đo độ rộng và glyph bounds từ pinned font, wrap theo từ và chặn overflow. Nền chữ đặc và màu chữ cố định giữ tương phản. Collision kiểm theo thời gian giữa lane chữ và các vùng đã ghim. Occlusion của đối tượng chưa được khai báo trong protectedZones cần review trực quan.

## QA và cache

Khi không gửi typography, S07 giữ luồng picture/sidecar thông thường. Khi bật, cache ghim direction, font pin và source renderer. S07 cô lập cache typography khỏi picture cache legacy, kiểm hash props đã ghép và ghi hash trong provenance. Picture QA so với nguồn S05 ngoài lane chữ, và so với trung gian Remotion tại lane được duyệt đúng frame. Tại lane, kiểm luma, sai số và sự hiện diện của mẫu glyph sáng. Audio QA, decode, cadence và human review giữ nguyên. Người review vẫn kiểm khả năng đọc chữ, semantic accuracy và che hình.

Chạy targeted bằng `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/typography/typography.test.ts`. Mẫu R10.5 là fixture 6 giây, black plate 9:16, Arial local, ba cue Tiếng Việt/Anh–Việt/từ vựng. Mẫu này dùng cùng EditorialPreview và typography renderer. S07 production end-to-end với upstream đã duyệt vẫn cần pilot riêng.

## Educational Graphics

Xem [Educational Graphics](educational-graphics.md) để dùng 13 component, Design System, normalized placement và captionDelivery. Overlay giáo dục có thể đi cùng SIDECAR hoặc BURN_IN.

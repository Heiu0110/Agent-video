# Kiến trúc Agent-video

## Trạng thái baseline

R00.1 đã triển khai entry point Remotion, composition `FoundationDemo` và các lệnh Studio, typecheck, liệt kê composition và render MP4. R00.2 đã lưu baseline tại commit `7e5147efd573978767cd23d246e85b5a63a7f776`. Kiểm thử của baseline áp dụng cho demo.

R00.3 xác lập phạm vi trách nhiệm của các Skill. [S01 Story Intelligence](story-intelligence.md), [S02 Storyboard Director](storyboard-director.md) và [S03 Visual Asset Designer](visual-asset-designer.md) có executor riêng cho dữ liệu thực. S03 nhận storyboard đã duyệt và tạo asset vector cùng cổng visual review. S04 [Motion Director](motion-director.md) và S05 [Video Editor](video-editor.md) có executor EXECUTION riêng. S06 [Audio & Captions](audio-captions.md) có executor cho audio PROVISIONAL và FINAL. [S07](render-qa.md) render từ cặp FROZEN và FINAL đã duyệt, chạy QA kỹ thuật và xuất ứng viên review. Runtime V0 có fixture S01–S07 để kiểm tra điều phối mô phỏng.

## Trách nhiệm và hợp đồng dữ liệu dự kiến

| Skill | Trách nhiệm | Đầu vào dự kiến | Đầu ra và bên nhận dự kiến |
| --- | --- | --- | --- |
| **S01 — Story Intelligence** | Tiếp nhận, đọc, gộp và chuẩn hóa kịch bản do người dùng cung cấp. Giữ nguyên ý tưởng và ý nghĩa. Tự động sáng tác kịch bản mới nằm ngoài phạm vi baseline. | Một hoặc nhiều bản kịch bản, thứ tự hoặc yêu cầu gộp nếu có. | Kịch bản có cấu trúc cho S02, gồm ID ổn định cho kịch bản và từng đoạn, tham chiếu về nguồn và nội dung đã chuẩn hóa. |
| **S02 — Storyboard Director** | Chuyển kịch bản thành storyboard. Xác định cảnh, bố cục, shot, hành động và nhịp kể. | Kịch bản chuẩn hóa và ID đoạn từ S01. | Storyboard cho S03–S06, gồm thứ tự cảnh, ID cảnh và shot, liên kết về đoạn S01, bố cục, hành động và nhịp dự kiến. |
| **S03 — Visual Asset Designer** | Thiết kế nhân vật, bối cảnh và đạo cụ. Duy trì nhất quán danh tính bằng identity lock. Tách layer, xác định pivot và vùng khóa. Ưu tiên tái sử dụng và quản lý phiên bản asset. | Storyboard S02, tài sản tham chiếu và danh mục asset hiện có nếu có. | Asset và manifest cho S04, S05, S07, gồm ID, phiên bản, liên kết cảnh hoặc shot, thông tin identity lock, layer, pivot và vùng khóa. |
| **S04 — Motion Director** | Xác định rig, chuyển động, camera và animation theo frame trong từng shot. Quyết định về cuts, pacing và transitions thuộc S05. | Shot và hành động từ S02, asset có layer và pivot từ S03, FPS mục tiêu dự kiến. | Đặc tả chuyển động cho S05 và S07, gồm tham chiếu shot và phiên bản asset, rig, camera, keyframe và phạm vi frame tương đối trong shot. |
| **S05 — Video Editor** | Ghép timeline, điều chỉnh pacing, cuts và transitions. Xử lý dead time và khoảng trống giữa cảnh. Đồng bộ cấu trúc dựng với voice và hình ảnh. | Storyboard S02, asset S03, đặc tả S04 và thời lượng hoặc mốc thoại từ S06 khi có. | Timeline dựng theo frame cho S06 và S07, gồm thứ tự shot, phạm vi frame, điểm cắt, chuyển cảnh, vị trí voice và các phiên bản asset liên quan. |
| **S06 — Audio & Captions** | Chuẩn bị voice, âm thanh và phụ đề. Căn thời gian, kiểm tra đồng bộ, phát âm, khoảng ngắt và độ rõ tiếng. | Kịch bản S01, tham chiếu cảnh hoặc shot từ S02 và timeline S05. | Audio, phụ đề và mốc căn chỉnh gắn với ID đoạn hoặc shot. Gửi thời lượng thoại và sai lệch về S05 để chỉnh bản dựng. Chuyển gói audio và phụ đề đã căn theo phiên bản timeline sang S07. |
| **S07 — Render & Quality Assurance** | Tích hợp Remotion và render. Kiểm tra video, audio, phụ đề và playback trên tệp xuất thực tế. Chỉ xác nhận production-ready khi đạt QA thực tế. | Timeline S05, asset và motion đã tham chiếu từ S03–S04, audio và phụ đề S06, cấu hình xuất. | Artifact đã render, manifest truy vết đầu vào và QA receipts ghi các kiểm tra đã thực thi, kết quả và lỗi còn mở. |

## Quy tắc bàn giao dự kiến

- Giữ tham chiếu xuyên suốt từ đoạn kịch bản đến cảnh, shot và artifact. ID ổn định qua các lần chạy lại khi thực thể vẫn là một. Phiên bản biểu thị nội dung đã thay đổi. Schema trao đổi và manifest cần có phiên bản để truy vết kết quả.
- S05 sở hữu trục thời gian toàn video. S04 mô tả frame tương đối trong shot. S06 có thể gửi mốc thoại sớm để S05 dựng nháp, rồi căn audio và phụ đề theo phiên bản timeline được chốt. Khi timeline đổi, kiểm tra lại alignment trước khi bàn giao S07.
- S07 ghi phiên bản timeline, asset, audio, phụ đề và cấu hình render trong manifest. QA receipt gắn với artifact cụ thể và ghi trạng thái từng kiểm tra, kể cả kiểm tra chưa chạy. Kết quả QA của demo R00.1 chỉ có giá trị với demo đó.

## V02 Multi-Style

V02 là giai đoạn mở rộng sau baseline, gồm **Folk Storybook**, **2D Explainer** và **Infographic**. Các phong cách dự kiến dùng chung hợp đồng bàn giao S01–S07. Quy tắc hình ảnh, chuyển động và tiêu chí kiểm tra riêng cho từng phong cách sẽ được chốt trong V02.

## Quyết định cần xác minh trước khi triển khai

- Chốt schema và quy tắc cấp ID khi gộp, tách hoặc sửa đoạn kịch bản, cảnh hay shot. Xác minh cách khóa danh tính, quy ước tọa độ pivot và biểu diễn vùng khóa trong asset manifest.
- Chốt FPS và quy ước biên frame cho timeline, cách quy đổi thời gian audio và phụ đề sang frame, dung sai đồng bộ và thời điểm chốt phiên bản timeline giữa S05 và S06.
- Chốt định dạng bàn giao của video, audio và phụ đề, môi trường playback cần kiểm tra, tiêu chí QA bắt buộc và cấu trúc QA receipts dùng để quyết định production-ready.

GitHub đồng bộ mã nguồn, cấu hình, tài liệu và lockfile giữa các máy. Dependency đã cài, cache, tài nguyên cục bộ có thông tin nhạy cảm và video render được quản lý ngoài Git.

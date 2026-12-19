# R06.1 — S05 Video Editor V1

S05 nhận MotionSpec S04 đã duyệt, xác minh checkpoint, artifact, fingerprint, render props, MP4 và receipt đã ghim. Runner kiểm lại bàn giao S02/S03 và SVG thông qua validator S04. Quyết định dựng thuộc Codex. TypeScript xác minh range, tính mapping và lưu artifact trong Runtime V0.

## Chạy local

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
npm.cmd run s05:run -- output/request.json draft-run
npm.cmd run render:edit -- output/edit-preview.mp4 --props=output/orchestrator-runs/EXECUTION/draft-run/exports/<sha>/render-props.json
npm.cmd run s05:run -- output/request-with-preview.json review-run
npm.cmd run test:s05
```

Request giữ `motion` với ID, revision, file, checkpoint, export SHA-256, artifact SHA-256 và review fingerprint. `approvedMotionRequest`, `renderProps`, `motionPreview`, `motionQa` và `visualSamples` dùng pin `{file,sha256}` tính từ thư mục request. Mỗi sample ghi frame và SHA-256 của clip nguồn. Kiểm tra hash bảo vệ byte và ràng buộc khai báo của sample. Đối chiếu hình ảnh thực hiện trên các frame trích xuất. Chạy lại cùng request và run ID để dùng cache của checkpoint đã xác minh.

## Timeline và quyết định dựng

EditTimeline schema 1 xuất tracks, clips, cuts, transitions, gaps, timing constraints, quyết định và các pin S02/S03/S04. `SOURCE_LOCKED` là mặc định và bảo toàn mapping tuyệt đối đã duyệt. `EDITOR_PROPOSED` chỉ được phép khi Storyboard S02 đã duyệt có một global constraint duy nhất, basis SOURCE và nguyên văn `EDITORIAL_TIMING: EDITOR_PROPOSED` trong segment nguồn đã ghim. Biên thời gian đã khóa theo nguồn vẫn có ưu tiên. Storyboard legacy, thiếu quyền hoặc có thêm constraint chưa phân loại giữ `SOURCE_LOCKED`. Quyền đã nằm trong fingerprint S02, còn trường trong request S05 chỉ chọn mode trong phạm vi được cấp. Timeline dùng frame [startFrame, endFrame), mặc định 30/1, cùng timebase đã duyệt. S04 đã làm tròn từng mốc tuyệt đối tới frame gần nhất, nửa làm tròn lên. S05 dùng lại các biên frame và áp dụng trim 1x. Hold dùng đúng một frame nguồn và lý do. Dissolve phủ đúng overlap, áp alpha cho clip sau. Gap có chủ đích cần lý do. Retiming báo `NOT_IMPLEMENTED`.

Analyzer dò đoạn pose giữ nguyên trong các track, rồi đối chiếu vùng bảo vệ và sample. Phân loại gồm `ACTION_REQUIRED`, `INTENTIONAL_HOLD`, `AUDIO_PROTECTED`, `DEAD_TIME_CANDIDATE` và `UNCERTAIN`. Candidacy chỉ là tín hiệu cho review. Mỗi quyết định ghi shot/clip, hai range, bằng chứng, độ tin cậy, action có nguy cơ mất, timing/audio impact và ACCEPT, REJECT hoặc REVIEW_REQUIRED. Cut khớp bố cục là quyết định chọn biên. J/L cut chỉ là đề xuất offset frame cho S06.

## Bàn giao S06 và preview

`voiceTiming` hỗ trợ `ESTIMATED`, `FIXTURE`, `MEASURED`, ghim dependency S02/S04 và shot/segment đúng revision, timeline range và số frame thoại. `edit.alignment` ghim ID, revision và export SHA-256 của DRAFT, lượt, mode, kết quả và checksum bằng chứng. `alignmentEvidence` ghim JSON có `producer: S06` và payload khớp phản hồi. DRAFT có thể sẵn sàng cho căn thử. Tối đa hai lượt trong mỗi vòng, không hội tụ thì BLOCKED. FROZEN chỉ khi có approved preview của DRAFT và quyết định đã giải quyết. VoiceTiming yêu cầu phản hồi MEASURED hội tụ trước freeze. Fixture dùng để kiểm thử hợp đồng. S06 chịu trách nhiệm căn bản cuối. Sau freeze, mọi edit timing mở vòng DRAFT mới và vô hiệu alignment cũ.

Để thêm preview, ghim DRAFT đã VERIFIED bằng `previous` (cùng cấu trúc pin export/artifact/checkpoint) và `preview: {file,sha256,draftSha256}`. CLI chạy FFprobe và FFmpeg khi xác minh clip mới, xuất receipt vào artifact và ghim receipt trong fingerprint. Cùng checksum khi resume thì dùng bằng chứng trong checkpoint. Preview không có audio. QA kiểm metadata/decode và giữ `renderProvenance: NOT_VERIFIED`. Approval chỉ ghi khi người dùng duyệt fingerprint cụ thể.

## Transition review

Đo PTS, số frame giải mã, frame trùng liên tiếp và biên action trước khi chọn transition. Đối chiếu tâm và tỷ lệ chủ thể, hướng và vận tốc, camera, bố cục, ánh sáng, màu và trạng thái kể chuyện trên nhiều frame quanh cut. Một hard cut có chủ đích có thể giữ nguyên khi đổi góc nhìn. Match Cut và Cut on Action chọn biên hình hoặc action trong cùng cơ chế hard cut. Cross Dissolve cần hai nguồn có đúng handle, overlap rõ và bảo toàn timing đã chốt. Fade chỉ phù hợp khi có ý ngắt hoặc chuyển chương.

`transitionMeasurements` ghim báo cáo đúng SHA-256 của clip nguồn. `edit.transitionDecisions` ghi boundary, clip trước/sau, issue, candidate, lựa chọn, duration, evidence, lý do và rủi ro. `topTint: {color,opacity,falloff,frames}` làm dịu vùng trên của một clip bằng gradient giảm dần về 0. Hiệu chỉnh ánh sáng giữ nguyên frame mapping và không trộn hình hai shot. So sánh cửa sổ ngắn trước khi render toàn clip.

R10.7 bổ sung [Editorial Intelligence](editorial-audio-intelligence.md) cho profile, thời gian đọc và transition.

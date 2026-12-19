# R08.1 — S07 Render & Quality Assurance V1

S07 chạy EXECUTION qua Runtime V0. Cổng chỉ cho bước RenderArtifact có bộ xác minh receipt và checksum. Registry fixture vẫn chỉ có quyền báo trạng thái mô phỏng.

## Chạy local

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
npm.cmd run s07:run -- output/r08.1-final-review-request.json r081-verified-candidate
npm.cmd run test:s07
```

Request nằm trong output workspace và ghim `audio` theo hợp đồng Runtime cùng review fingerprint, `approvedAudioRequest` và `audioQa` theo cặp file/SHA-256, và `profile`. S07 mở lại chuỗi request đã ghim để chạy các validator bàn giao S01–S06, gồm registry SVG và render props. FINAL phải khớp cùng EditTimeline FROZEN đã duyệt. Profile V1 dùng MP4, H.264, yuv420p, AAC stereo 48 kHz và fast start, với kích thước, FPS và số frame lấy từ timeline đã khóa. Pilot kiểm chứng 720×1280, 30/1 và 600 frames.

## Render và resume

CLI điều khiển Remotion EditorialPreview và FFmpeg, ghi lệnh đã lọc, phiên bản, thời điểm, exit code, SHA-256 của picture trung gian và MP4. Thuộc tính provenance là quan sát trực tiếp của S07. Mux copy stream hình khi tương thích. Nếu picture là full-range yuvj420p, FFmpeg chuyển đúng dải màu sang limited-range yuv420p và encode từ picture đã render. Master WAV được ghép AAC-LC với gain gốc. `profile.aacBitrateKbps` nhận 192, 256 hoặc 320, mặc định 192. Giá trị đã resolve nằm trong manifest, cache key và lệnh mux.

Encoder `s07-render-v2` có thể dùng hình từ cache v1 khi props, môi trường, source renderer, profile hình và master cho cùng key v1, đồng thời bytes cache và log qua kiểm tra. Nếu tệp cache có stream hình limited-range phù hợp, mux mới chỉ copy stream hình đó và lấy audio từ master WAV. Provenance ghi key cache nguồn và checksum của tệp nguồn cùng log. QA vẫn chạy đầy đủ trên MP4 mới.

Runtime xác minh tất cả file ở lần resume theo SHA-256. Render cache dùng cùng props, master, profile, source renderer và môi trường. Chính sách QA là thành phần riêng của fingerprint Runtime, nên khi đổi policy có thể re-QA byte đã render. Khi lập revision chính thức tiếp theo, ghim `previous` tới RenderArtifact đã VERIFIED. Stable ID thuộc timeline và profile. Export xuất bản theo thư mục content-addressed và đổi tên nguyên tử. JSON issue ghi owner và điều kiện resume khi dependency hoặc QA chặn run.

## QA và cổng duyệt

Receipt `s07-qa-v01.4` ghim MP4, manifest và môi trường. Output H.264 yuv420p phải báo limited range. QA giữ kiểm metadata, cadence, full decode, luma 48×86, black/repeat và lấy mẫu quanh các cut. So RGB24 96×170 trên mọi frame, giải mã theo dải màu đã khai báo. Dung sai trung bình 4/255 và sai số trung bình của frame xấu nhất 8/255 cho phép sai số do chuyển dải màu và encode lại. Pilot hợp lệ đo khoảng 1,81/255 và 1,86/255.

R10.8g phân loại frame có mẫu luma lặp bằng frame mapping S05 và trạng thái layer/camera đã evaluate từ MotionSpec. Hai trạng thái dự kiến giống nhau được ghi EXPECTED_STATIC_CONTENT hoặc INTENTIONAL_HOLD khi clip HOLD cũng giữ nguyên trạng thái. Thay đổi opacity, reveal, tint, transition và shot vẫn được kiểm tra. MOTION_FREEZE tiếp tục chặn khi nguồn dự kiến thay đổi và mẫu nguồn cũng thay đổi. Mọi frame vẫn phải đạt các ngưỡng luma, RGB và black-frame hiện có. Việc đổi policy yêu cầu receipt và review fingerprint mới.

Kiểm AAC bằng PCM16 sau edit của decoder, bù phần đệm đuôi, đo lag, tương quan toàn clip và quanh event, loudness, true peak và clipping. So RMS của PCM đã căn lag với master, và so integrated loudness với số đo master đã ghim khi cả hai số đo hữu hạn. Dung sai tương ứng là 1 dB và 1 LU. Silence và near-silence dùng giới hạn PCM để xử lý mức lượng tử gần 0. Sidecar SRT được dựng từ cue S06 đã duyệt và đối chiếu checksum. R10.5 hỗ trợ burn-in tùy chọn với direction, font pin và cue S06 đã duyệt. Xem [hợp đồng Typography](typography.md).

`REVIEW_CANDIDATE` đã qua QA kỹ thuật. Để ghi nhận review, tạo request từ request gốc, ghim candidate chưa duyệt vào `previous` bằng pin Runtime, và ghim file review vào `humanReview: {file, sha256}`. Chạy cùng CLI với run ID mới. CLI in `qaPolicyFingerprint` khi xác minh candidate. Receipt kỹ thuật và fingerprint candidate vẫn giữ nguyên.

File review ghi `artifactId`, `artifactRevision`, `mp4Sha256`, `reviewFingerprint`, `qaPolicyFingerprint`, `reviewer`, `reviewTime` theo UTC, và `playbackEnvironment` gồm `player`, `display`, `audioOutput`. `checks` có đúng các khóa `visualReview`, `continuousPlayback` và `perceptualAvSync`. Mỗi check ghi `status` và `observation` từ lần xem/nghe thực tế. Trạng thái được ghi nhận gồm PASS, FAIL, NOT_RUN và NOT_APPLICABLE. Cả ba check đều áp dụng và phải PASS để đạt readiness. `openIssues` là mảng gồm `id`, `severity` (BLOCKING hoặc NON_BLOCKING) và `observation`. `decision` là APPROVE hoặc REJECT.

Runtime xác minh lại pin upstream và toàn bộ file candidate, giữ nguyên byte media, rồi xuất revision kế tiếp cùng `human-review.json`. Fingerprint candidate tiếp tục ghim manifest, receipt kỹ thuật và video. Hash của review ghim riêng các quan sát, quyết định và policy human review. Production readiness cần các cổng kỹ thuật đạt, ba check human đạt, APPROVE và không có issue BLOCKING. Reviewer là danh tính do người gửi khai báo, chưa có xác thực độc lập.

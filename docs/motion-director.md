# R05.1 — S04 Motion Director V1

S04 chạy riêng ở `EXECUTION` qua Runtime V0. Codex lập kế hoạch chuyển động theo storyboard. TypeScript kiểm tra bàn giao, nội suy rig theo frame và tạo MotionSpec. Preview ghép shot theo thứ tự nguồn để review continuity. S05 vẫn sở hữu quyết định pacing, cut và transition.

## Chạy local

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
npm.cmd run s04:run -- output/request.json draft-run
npm.cmd run render:motion -- output/motion-preview.mp4 --props=output/orchestrator-runs/EXECUTION/draft-run/exports/<artifact-sha>/render-props.json
npm.cmd run s04:run -- output/request-with-preview.json review-run
npm.cmd run test:s04
```

Request chứa `storyboard` và `assets` với các trường `id`, `revision`, `file`, `exportSha256`, `artifactSha256`, `checkpoint` và `reviewFingerprint`. Đường dẫn tính từ thư mục request. Runner xác minh artifact và checkpoint ở mode EXECUTION, đối chiếu approval, provenance, registry và byte SVG. Chạy lại cùng request và run ID để tái sử dụng checkpoint khi mọi pin còn hợp lệ. Xuất riêng run mới khi ghi nhận bằng chứng review.

## Motion plan

- `plan.fpsNumerator` / `fpsDenominator` mặc định 30/1. Mỗi shot dùng [0, endFrame). Tính thời lượng bằng hiệu của hai mốc tuyệt đối đã làm tròn gần nhất, nửa frame làm tròn lên.
- `plan.shots` dùng `shotKey` từ S02. `layers` chứa `layer`, `track` và tùy chọn `pivot`, `reveal` (`up` hoặc `down`), `revealBand` theo pixel canvas cục bộ. Dùng `radialReveal: {origin, radius, feather}` khi vùng hiển thị cần lan từ một điểm với mép mềm. `pivot` là tâm thao tác S04 được khai báo riêng. Pivot S03 được giữ trong MotionSpec và dùng làm anchor của attachment.
- Mỗi keyframe gồm `frame`, `pose: [x,y,angle,sx,sy,opacity,reveal]` và `easing` của đoạn tới keyframe kế tiếp (`linear`, `smooth`, `hold`). Góc dùng độ và nội suy theo giá trị ghi trong plan. Track bắt đầu ở frame 0 và giữ pose cuối tới hết shot.
- Thứ tự biến đổi là pose quanh pivot, placement S03, hierarchy, constraint rồi camera. Camera dùng cùng kiểu track với uniform zoom quanh tâm canvas và pan. Renderer áp dụng camera một lần trên hình học đã resolve.
- `attachments` gồm `child`, `target`, `anchor` ở pivot của child và `joint` cục bộ trên target. Constraint giải vị trí, giữ rotation/scale riêng của child và kiểm tra cycle. Diagnostic ghi sai số điểm nối sau camera. Reveal là clip hiển thị theo chiều dọc. Hình học nguồn giữ nguyên.
- `previous: {file,sha256}` ghim MotionSpec đã xuất trong cùng lineage. Nội dung xác minh y hệt được dùng lại. Khi plan, nguồn hoặc trạng thái review thay đổi, giữ ID và tăng revision.

## Gắn bằng chứng review

Lấy `draftSha256` từ `reviewContent` của draft. Sau khi render đúng `render-props.json`, thêm `preview: {file,sha256,draftSha256}` vào request. `sha256` là hash toàn bộ MP4. Ghim draft bằng `previous` để giữ ID.

CLI chạy FFprobe để xác minh một video stream, kích thước, FPS hữu tỉ, số frame đã đọc và thời lượng stream/container trong sai số nửa frame. FFmpeg decode toàn bộ video với chế độ dừng khi có lỗi. CLI xuất `technical-qa-receipt.json` gắn SHA-256 của MP4 và render input. Fingerprint review bao phủ receipt, pin nguồn và MotionSpec chuẩn hóa. Receipt ghi `renderProvenance: NOT_VERIFIED`. Hai checksum xác định các byte đã ghim. Chứng minh nguồn gốc quá trình render cần bằng chứng riêng.

Resume cùng checkpoint với pin hợp lệ xác minh lại receipt, không decode lần hai. CLI tìm FFprobe và FFmpeg đã có trong Remotion hoặc PATH. Có thể đặt `S04_FFPROBE` và `S04_FFMPEG` thành đường dẫn executable trong phiên chạy. Run mới bị `BLOCKED` khi thiếu công cụ. Draft chưa có clip ghi `previewTechnical: NOT_RUN`.

`approval: {reviewer,fingerprint}` chỉ ghi sau khi con người duyệt fingerprint có clip. Technical, structural, visual và handoff được báo riêng. Giai đoạn preview có thể `VERIFIED` với visual `PENDING_REVIEW` và handoff false. Preview không phải QA xuất bản S07.

## Kiểm tra motion

Xem frame đầu, giữa và cuối mỗi shot. Kiểm tra điểm tiếp xúc và các mốc môi trường qua cut. Đọc diagnostic để so sánh tọa độ anchor/target trong shot có attachment. FFprobe hoặc decode toàn clip xác nhận tín hiệu kỹ thuật. Ghi riêng phương pháp xem, số frame mẫu và playback đã thực hiện. Nếu thiết kế chuyển động cần geometry mới, ghi issue cho S03 và giữ nguyên asset đã duyệt.

## Issue asset của pilot R05.2

- **Shot 2 · S03** — `layer-coat--split.svg` gộp vỏ và mép nứt. Variant hạt nguyên ở shot 1 có silhouette khác. Phần mở vết nứt trong shot 2 cần một layer mép hoặc mảnh vỏ độc lập, khớp với silhouette và điểm nối đầu rễ của vỏ hiện tại. Giữ shot 2 ở mức hạt căng và reveal đầu rễ trong khi chờ quyết định asset.
- **Shot 4 · S03** — `layer-premium-earth--terrain.svg` gộp mặt đất, sườn đồi và các tầng đất. Đề xuất hai mảng mép đất nhỏ có thể dịch độc lập và một tâm mặt đất có khe tại điểm xuyên của mầm. Giữ nguyên phần nền còn lại. Pilot chỉ điều chỉnh nhịp uốn của mầm trong khi chờ các layer cục bộ.

## Motion graphic giáo dục (R10.6)

[Visual Direction và Motion Intelligence](visual-motion.md) mô tả registry và sampler S04 dùng với EditorialPreview. Motion nguồn, shot range và các asset pin đã duyệt vẫn theo MotionSpec.

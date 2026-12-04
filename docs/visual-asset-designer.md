# R04.1 — S03 Visual Asset Designer V1

S03 chạy riêng trong `EXECUTION`. Codex thiết kế bố cục, bảng màu, hình học và đánh giá các preview. TypeScript kiểm tra bàn giao S02 và dựng SVG xác định từ các hình vector đã khai báo. Runtime V0 lưu checkpoint và artifact. S03 dừng trước rig, motion, animation, dựng timeline và audio.

## Chạy và review

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
npm.cmd run s03:run -- output/request.json --review-preview
npm.cmd run s03:run -- output/request.json
npm.cmd run test:s03
```

Manifest có `storyboard` gồm `id`, `revision`, `file`, `exportSha256`, `artifactSha256`, `checkpoint` và `reviewFingerprint`. Các đường dẫn tương đối tính từ thư mục request. S03 đối chiếu hai checksum, checkpoint S02 VERIFIED, schema, provenance, ref cha của revision và approval khớp fingerprint. Input thiếu hoặc sai trả BLOCKED trước khi mở run S03.

Manifest chứa `design.strategy`. `VECTOR_FIRST` tạo SVG thật. `RASTER_SEGMENTATION` và `REFERENCE_COMPOSITING` có trạng thái `NOT_IMPLEMENTED` và bị từ chối nếu được chọn. `design.canvas` dùng kích thước nguyên. Gốc ở góc trên trái, x sang phải, y xuống dưới. `design.style` mô tả lựa chọn thiết kế cần review.

## Thiết kế, lớp và file

- Entity lấy từ yêu cầu S02 và dùng cùng ID qua mọi shot. Component có entity cha. Layer liên kết với một requirement, một parent layer hoặc `null`, và `z` nguyên duy nhất trong nhóm sibling. Biến thể của layer được tham chiếu lại trong các shot states. Manifest tách ID entity, component, layer, asset và state.
- `design.layers` gồm `key`, `requirementKey`, `parentKey`, `z`, `pivot: [u,v]`, `variants: [{key,shapes}]` và `lock` tùy chọn. Pivot nằm trong [0,1] trên canvas layer. `design.states` ghim một state cho mỗi shot, với `uses: [{layer,variant,transform?}]`. Transform tĩnh gồm x, y (đơn vị canvas cha) và scale dương. Khi dùng layer con phải đặt cả layer cha. Một parent có thể là nhóm cấu trúc không có hình để nối các phần tử con.
- SVG chỉ dùng path tuyệt đối với lệnh M/L/C/Q/Z, ellipse, rect và gradient nội bộ. Paint là màu RGB, `none` hoặc gradient nội bộ. Executor tạo markup từ trường đã kiểm tra, không nạp SVG tùy ý. Script, event handler và tài nguyên từ file hoặc URL bên ngoài không có trong tập đầu vào được hỗ trợ.
- `lock.geometry` giữ hình học vector, `lock.attributes` giữ màu, nét và gradient. `lock.region: [x,y,w,h]` dùng tọa độ chuẩn hóa và khóa bảo thủ toàn bộ thiết kế **cục bộ của layer**, kể cả phần ngoài vùng; placement tĩnh của layer vẫn là dữ liệu shot. Qua revision, khóa giữ thuộc tính bảo vệ, pivot, quan hệ cha/con và canvas. Chính sách V1 từ chối thay đổi khóa thay vì mở khóa bằng approval. Pixel lock ghi `NOT_RUN`.
- `previous: {file, sha256}` dùng manifest đã xuất cùng các SVG sibling để tiếp tục. Loader kiểm byte checksum của manifest và từng file đã ghim. Runtime giữ namespace UUID và cấp UUID theo khóa logic. Nội dung SVG đổi làm tăng revision asset tương ứng. Gọi lại cùng manifest và run ID dùng cache Runtime V0 sau khi xác minh lại bytes. V1 dùng lại thiết kế trong cùng manifest và lịch sử run, chưa có cache liên run tự động.

## Bàn giao

Output gồm `asset-manifest.json`, `asset-manifest.md`, `vectors/*.svg`, `contact-sheet.svg`, `asset-sheet.svg`, `layer-pivot-diagnostic.svg`, `review-preview.json`, `validation-report.json` và checkpoint. Runner kiểm tra lại checksum SVG đã ghi, giữ nguyên bản xuất nếu cùng byte và từ chối ghi đè tệp khác byte. Review fingerprint bao phủ thiết kế, ref storyboard, scene/shot, khóa, placement và checksum SVG.

Chỉ ghi `approval: {reviewer,fingerprint}` khi người dùng duyệt preview cụ thể. Technical `PASS` có thể đi kèm visual `PENDING_REVIEW` và handoff `false`. `handoff.structural: PASS` mô tả cấu trúc đã kiểm tra. `rigMotion: NOT_RUN` ghi khả năng chuyển động chưa được xác minh. Fingerprint không xác thực độc lập reviewer.

## Tính liên tục hình ảnh và layer chuyển động

Review các shot liền kề cùng nhau. Đối chiếu trạng thái chủ thể, điểm tiếp xúc, đường chân trời và các mốc môi trường qua mỗi cut. Khi camera lùi, giữ các mốc đó qua thay đổi tỷ lệ. Kiểm tra điểm nhìn chính, texture và ánh sáng trên contact sheet.

Tách mỗi bộ phận cần chuyển động độc lập thành layer riêng dưới cùng component. Đặt pivot ngay tại khớp, rồi đối chiếu parent hierarchy, z-order và các mối nối trong ảnh diagnostic. Dùng ảnh tĩnh làm đầu vào review cho bước motion.

Khai báo `structural: true` cho biến thể neo chủ ý để trống. Biến thể hiển thị cần hình học có màu tô hoặc nét vẽ nhìn thấy được. Placement nằm hoàn toàn ngoài canvas cần `offscreenReason` trong fingerprint và vẫn phải qua review trước khi bàn giao. Kiểm tra tự động dùng bounding box sau transform. Kiểm tra che khuất, độ rõ và crop trên ảnh thực tế.

Khi hình học đề xuất xung đột với khóa, giữ nguyên entry và byte đã khóa, tạo lựa chọn mang key riêng để review. Đối chiếu với manifest previous đã ghim. Registry kiểm tra path và checksum đã review, ID dẫn xuất và các revision tham chiếu.

## Đề xuất khóa cho pilot R04.2

| Layer khóa trước | Layer đang dùng | Lý do và chính sách đề xuất |
| --- | --- | --- |
| `soil-background` | `premium-earth` | Bố cục cận dưới đất và địa hình khi camera lùi dùng hai variant riêng. Giữ `geometry: false`, `attributes: false`, `region: null` vì hợp đồng hiện tại yêu cầu các variant đồng nhất ở phần được khóa. Từng variant vẫn có checksum trong review. |
| `morning` | `premium-light` | Ánh sáng đi cùng địa hình khi camera lùi. Đề xuất khóa geometry và attributes của layer này. |
| `leaves` | `leaf-left`, `leaf-right` | Hai lá cùng component cotyledons và có khớp riêng. Đề xuất khóa geometry và attributes của từng layer. |

Các layer khóa trước vẫn có mặt trong registry với khóa và SVG nguyên vẹn. Đề xuất mới chờ phê duyệt theo fingerprint. Identity Lock bảo vệ nội dung layer cục bộ, pivot và quan hệ cha đã ghim. Việc đặt layer trong shot và lựa chọn asset thay thế thuộc phạm vi review của bản thiết kế.

Khi resume qua Windows và Linux, CLI chỉ coi hai dấu phân cách thư mục là tương đương trong `checkpointPath` và `outputDirectory` của validation report. Report cũ giữ nguyên byte.

# R03.1 — S02 Storyboard Director V1

Codex đọc Script đã duyệt, annotations và các nguồn bổ sung đã ghim để soạn plan. TypeScript kiểm tra nguồn, cấu trúc, timing, định danh và persistence. Một run S02 dừng ở storyboard và không gọi S03.

## Chạy trên Windows Local

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
npm.cmd run s02:run -- output/request.json --review-preview
npm.cmd run s02:run -- output/request.json
npm.cmd run test:s02
```

Đặt manifest dưới `output/` để đường dẫn tương đối có thể trỏ vào các run đã lưu cùng cây thư mục. `script` gồm `file`, `checkpoint`, `id`, `revision`, `exportSha256` của `script.json` và `artifactSha256` của Runtime artifact ở `artifacts/` cạnh checkpoint. Loader kiểm tra hai checksum, so khớp artifact với export, kiểm tra checkpoint `VERIFIED` và chạy lại validator Script schema 2 của S01. Script phải có technical PASS, review đã ghi nhận, handoff sẵn sàng và không còn issue. Dữ liệu và checksum cục bộ có thể kiểm tra tính nhất quán, còn danh tính reviewer và lịch sử revision do người duyệt xác nhận.

## Plan

- `title`, `scenes`, `assets`, `constraints`, `issues` là các trường bắt buộc. Scene có `key`, `order` từ 1, `title` và `shots`. Shot có `key`, `sceneKey`, `order` trong scene, `startMs` và `endMs` theo khoảng nửa mở, `sourceKeys`, `action`, `setting`, `camera`, `audio`, `composition`, `framing`, `pacing` và `assetKeys`.
- Claim trong `action`, `setting`, `camera`, `audio` và `constraints` có `basis`, `text` và `sourceKeys`. `SOURCE` yêu cầu trích dẫn nguyên văn. `INFERENCE` cần tham chiếu nguồn. `DIRECTOR_DECISION` ghi quyết định dàn cảnh, bố cục và camera intent. Audio và ràng buộc toàn cục giữ dạng `SOURCE`. Quyết định asset, camera hoặc âm thanh của Skill sau chỉ ghi ở mức nhu cầu và bàn giao.
- Asset gồm `key`, `category` trong `SUBJECT`, `SUBJECT_PART`, `ENVIRONMENT`, `ENVIRONMENT_OBJECT`, `LIGHT`, `requirement`, `sourceKeys` và `basis` tùy chọn. Dùng `INFERENCE` để ghi sự liên tục suy ra từ nguồn, mặc định là `DIRECTOR_DECISION`. `SUBJECT_PART` thêm `parentKey` trỏ tới chủ thể. Issue có `disposition` là `BLOCKING` hoặc `DEFERRED`, `owner`, `text` và `sourceKeys`.
- Shot liên tục từ ms 0. Runtime nhận mốc nguồn độc lập dạng `0–3 giây`, `0–3 s`, `0–3 seconds` hoặc `0–3000 ms`, giữ đúng biên và cho phép chia một mốc thành nhiều shot. Mốc khác cần được Codex đối chiếu khi review. Đoạn nội dung phải được trích dẫn trong claim hoặc ràng buộc. Các mốc timing được truy vết qua shot. Một số dấu bao và tiêu đề bảng đã biết được ghi vào `excludedSourceRefs`. Coverage kỹ thuật giúp phát hiện đoạn bị bỏ quên. Độ chính xác của suy luận và nhịp kể cần review nội dung.

## Review và định danh

CLI xuất `storyboard.json`, `storyboard.md`, `review-preview.json`, `validation-report.json` và ref đến checkpoint thuộc `EXECUTION`. Draft có thể `VERIFIED` về kỹ thuật và vẫn `PENDING_REVIEW`. Chỉ ghi `approval: {reviewer, fingerprint}` khi người dùng duyệt đúng nội dung preview. SHA-256 của preview ghim storyboard đã chuẩn hóa, ref Script và policy. Handoff S03 chỉ sẵn sàng khi approval khớp và không có vấn đề `BLOCKING`. Issue `DEFERRED` ghi rõ Skill nhận việc. Fingerprint bảo vệ nội dung, danh tính reviewer vẫn là khai báo.

Để cập nhật, ghim `previous: {file, sha256}` của storyboard trước cùng chuỗi Script. Giữ khóa rõ ràng cho cùng Scene và Shot, dùng khóa mới khi đổi thực thể. UUID được cấp khi tạo mới. Revision tăng theo thay đổi của từng thực thể. Gọi lại cùng manifest và run ID để dùng checkpoint. Không dùng bản draft có approval cũ khi fingerprint thay đổi.

# R02.1 — S01 Story Intelligence V1

S01 chạy riêng ở `EXECUTION` qua registry một executor của Runtime V0. S02–S07 vẫn là fixture trong `SIMULATION`. S07 `EXECUTION` tiếp tục bị chặn.

## Chạy S01

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
npm.cmd run s01:run -- path/to/request.json --review-preview
npm.cmd run s01:run -- path/to/request.json
npm.cmd run test:s01
```

Manifest JSON là đầu vào điều khiển. Mảng `sources` giữ thứ tự người dùng cung cấp. Mỗi nguồn có `key` và đúng một trong `text` hoặc `file`. Ví dụ `{"sources":[{"key":"opening","file":"story.md"},{"key":"ending","text":"Lan trở về nhà."}]}`. Loader nhận TXT hoặc Markdown UTF-8. Đường dẫn dùng dấu `/`, tính từ thư mục manifest. Loader từ chối đường dẫn tuyệt đối, traversal và liên kết ra ngoài thư mục này. Có thể ghim `sha256` theo byte gốc của tệp hoặc byte UTF-8 của nguồn inline.

S01 giữ `originalText` và SHA-256 từng nguồn, bỏ BOM đầu văn bản và thống nhất về LF trong bản chuẩn hóa. Các đoạn tách ở dòng trống, giữ nội dung từng dòng, thứ tự nguồn và vị trí dòng bắt đầu từ 1. Markdown được giữ dưới dạng văn bản nguồn. `script.md` hiển thị từng đoạn trong khối văn bản cùng vị trí gốc.

## Nhận diện ngữ nghĩa và review

Khi gửi phân tích của Codex, đặt `analysis.sourceChecksums` là mảng `{key, sha256}` theo thứ tự nguồn. Dùng `segmentKeys` tường minh theo thứ tự đoạn trong mỗi nguồn để tạo tham chiếu. `analysis.annotations` nhận `{kind, basis, value, evidence}`, với `kind` là `character`, `setting`, `action`, `dialogue` hoặc `narration`. Mỗi evidence gồm `segmentKey` và trích dẫn nguyên văn `quote`. `basis` nhận `SOURCE` hoặc `INFERENCE`. Giá trị có nhãn `SOURCE` phải xuất hiện nguyên văn trong bằng chứng.

`analysis.issues` nhận `{kind, message, evidence}` với `CONFLICT` hoặc `MISSING_INFORMATION`. Mâu thuẫn cần bằng chứng từ ít nhất hai nguồn. S01 giữ cả hai đoạn và ghi `NEEDS_REVIEW`. TypeScript kiểm tra bằng chứng, kiểu dữ liệu và tham chiếu. Việc tìm xung đột và đánh giá ý nghĩa thuộc Codex hoặc người review.

`--review-preview` in nội dung cần duyệt và fingerprint trước khi tạo run. SHA-256 được tính trên JSON canonical của checksum nguồn theo thứ tự, ánh xạ đoạn, annotations, issues, kết luận và policy. Chốt `requireSemanticReview` trước khi preview. Khi người dùng đã duyệt đúng nội dung này, ghi `analysis.approval: {reviewer, fingerprint}`. Thay đổi nội dung review hoặc policy cần fingerprint và phê duyệt mới. Nếu danh sách annotation rỗng, cần `analysis.conclusion: {kind: "NO_APPLICABLE_ANNOTATIONS", reason: "..."}` với lý do do người review đưa ra. TypeScript kiểm tra trường và tính nhất quán của nội dung. Fingerprint không xác thực danh tính hoặc sự đồng ý của reviewer.

`VERIFIED` là trạng thái kỹ thuật. Trạng thái ngữ nghĩa là `NOT_REVIEWED`, `ANNOTATED`, `NEEDS_REVIEW` hoặc `REVIEW_RECORDED`. Chỉ `validation.handoff.ready: true` mới đánh dấu đủ điều kiện bàn giao, sau khi approval khớp fingerprint và không còn vấn đề mở. Khi `requireSemanticReview: true`, thiếu phê duyệt hoặc còn issue làm run `BLOCKED`. Approval thiếu fingerprint, cũ hoặc không hợp lệ làm run `FAILED`. Với mặc định không bắt buộc review để xuất, vẫn có thể xuất nội dung chuẩn hóa để người dùng đối chiếu. [S02](storyboard-director.md) kiểm tra lại Script và checkpoint trước khi nhận bàn giao.

## ID, revision và đầu ra

Mỗi ID mới là UUID. Gọi lại cùng run ID và manifest để reuse checkpoint. Để tiếp tục cùng kịch bản qua lần sửa, chỉ định `previous: {file, sha256}` trỏ tới bản `script.json` trước đó trong thư mục input. Dùng bản mới nhất của cùng chuỗi revision. V1 chưa cấp số revision dùng chung giữa các nhánh chỉnh sửa đồng thời.

R02.1.1 dùng Script schema `2` và executor `s01-v2`. Bản v2 giữ `reviewInput` để kiểm tra lại dữ liệu review khi tiếp tục. Loader ghim byte của bản trước, rồi executor kiểm tra UUID, revision, lineage, provenance, checksum của nguồn nhúng và đối chiếu từng đoạn với vị trí nguồn. Checksum của caller bảo đảm tệp đúng byte đã ghim, không chứng minh lịch sử revision. Bản schema 1 vẫn đọc được để audit. Để tiếp tục từ dữ liệu cũ, chạy lại nguồn gốc theo schema 2 để tạo baseline mới và review lại. S01 không chuyển ID hoặc approval schema 1 sang schema 2. Fingerprint runtime v2 không dùng lại cache v1.

Giữ `segmentKeys` khi đã xác nhận đoạn là cùng thực thể. Khi không chỉ định khóa, S01 chỉ đối chiếu trong cùng nguồn có byte không đổi và cùng vị trí đoạn. Khi tách hoặc gộp, đặt khóa mới và khai báo `lineage: [{segmentKey, parentKeys}]` trỏ tới khóa cũ đã nghỉ. Nội dung hoặc phụ thuộc được ghim thay đổi làm tăng revision tương ứng. Continuation có nội dung và phụ thuộc như cũ có thể trả lại chính bản trước.

CLI in checkpoint và thư mục chứa `script.json`, `script.md`, `validation-report.json` dưới `output/orchestrator-runs/EXECUTION/`. JSON xuất lấy từ artifact đã kiểm tra checksum. Nếu S01 thất bại hoặc bị chặn, CLI xuất báo cáo trạng thái với exit code 1. Lỗi đọc manifest hoặc tệp xảy ra trước khi mở checkpoint và được báo qua stderr.
## Educational Pattern Consistency Review

Before Creative Approval, group explicitly annotated teaching units by lesson pattern. Use `reviewEducationalPattern` to flag omitted fields used by most comparable units or a gloss where peer examples carry full-sentence translations. Use source excerpts for translation scope and compare vocabulary, IPA, meaning, example, translation and explanation only where relevant. Review suggestions with the user and preserve Canonical Script until an exact change is authorized. The check does not infer pronunciation, grammar or translation accuracy.

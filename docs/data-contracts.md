# R01.1 — Data Contracts S01–S07

R10.3 bổ sung lựa chọn `productionHandoff.policy` trong metadata SPP, giữ nguyên Canonical Script và schema native. ACP-1.0 thêm capability `director-approval`. PFR-1.0 có các trường tùy theo mode `productionPolicy`, `creativeApproval`, `creativeIssue`, `creativeReviewFingerprint`, `delegatedDecisions` và `humanPlayback`. Các consumer ENGINEERING vẫn dùng các trường cũ.

## Giao tiếp Scriptwriter R10.1

**SPP-1.0** dùng JSON UTF-8 tại biên production brief. Adapter cũng nhận Canonical Script thuần TXT/Markdown. JSON có `version: "SPP-1.0"` và `canonicalScript` là chuỗi nguyên văn. Các object bắt buộc là `productionBrief`, `sceneProductionDirection`, `voicePlan`, `audioDirection`, `captionsAndOnScreenText`, `productionHandoff`. `characterBible` và `sourceNotes` là object tùy chọn. `capabilityRequirements` là mảng `{id, priority}`, với priority `REQUIRED` hoặc `OPTIONAL`. Metadata được giữ nguyên để Master đọc. Nội dung S01 chỉ lấy từ `canonicalScript`, dưới source key `canonical`. Scriptwriter cung cấp ước tính, direction và yêu cầu. Native validator và media thật cung cấp Runtime ID, fingerprint, checksum artifact, timing đo và bằng chứng bàn giao.

**ACP-1.0** xuất qua `npm.cmd run production:run -- profile`. Entry gồm ID, trạng thái, input/output, giới hạn, dependency, evidence và baseline. Required unknown hoặc unsupported chặn run. Required partial trả `CONDITIONAL_READY` và phương án trong trường giới hạn để Master cùng người dùng chốt direction. Optional unknown được báo trong feedback và không chặn.

**PFR-1.0** xuất tại `output/production/<run-id>/feedback.json`. Gồm tham chiếu và digest source, phiên bản ACP, trạng thái, task hoàn tất và pin, capability thiếu, issue nguồn riêng với issue thực thi, phạm vi ảnh hưởng, timing thoại thực tế nếu có, điều chỉnh script đề xuất, QA và giới hạn. Trường timing trống khi chưa có bằng chứng. Issue của executor được giữ nguyên đủ để định tuyến về đúng Skill.

Các trách nhiệm đã duyệt nằm trong [kiến trúc R00.3](architecture.md). Tài liệu này đề xuất tên trường, định dạng và quy tắc validation cho pipeline. [S01](story-intelligence.md), [S02](storyboard-director.md) và [S03](visual-asset-designer.md) triển khai các hợp đồng tối thiểu cho Script, Storyboard và AssetManifest vector. [S04](motion-director.md) và [S05](video-editor.md) triển khai hợp đồng V1 cho MotionSpec và EditTimeline. [S06](audio-captions.md) triển khai hợp đồng V1 cho VoiceTiming và AudioCaptionBundle PROVISIONAL/FINAL. [S07](render-qa.md) triển khai RenderArtifact, RenderManifest và QAReceipt cho ứng viên review. FoundationDemo chỉ kiểm chứng đường chạy Remotion trên Windows.

## Định danh, phiên bản và nguồn gốc

Mỗi bản ghi bàn giao có `kind`, `schemaVersion`, `id`, `revision` và `provenance`. `schemaVersion` mô tả cấu trúc hợp đồng, `revision` mô tả phiên bản nội dung của một thực thể, còn `skillVersion` nhận diện phiên bản tạo đầu ra. Consumer khai báo phiên bản schema được hỗ trợ và chặn bàn giao khi gặp phiên bản ngoài hỗ trợ. Mặc định đề xuất schema phiên bản nguyên tăng dần và migration tường minh tạo bản ghi mới, có liên kết về đầu vào cũ.

ID ổn định trong dự án khi cùng một thực thể được sửa hoặc chạy lại. Mặc định đề xuất dùng ID opaque lưu trong manifest. Khi gộp hoặc tách tạo thực thể mới, cấp ID mới và giữ tham chiếu nguồn. Revision là số nguyên tăng dần theo ID và bất biến sau khi công bố. Giữ revision khi reuse đúng đầu ra đã xác minh, cấp revision mới khi thay nội dung hoặc thay phụ thuộc được ghim. Mọi tham chiếu bàn giao ghi loại, ID và revision cụ thể, kể cả khi có revision mới hơn.

`provenance` tối thiểu gồm run ID, Skill ID, phiên bản Skill, mode, thời điểm tạo UTC và các input refs đã ghim, có checksum khi tham chiếu nội dung hoặc tệp. Ghi fingerprint và phiên bản công cụ hoặc cấu hình có ảnh hưởng để tái lập. Cache key dùng biểu diễn dữ liệu xác định với thứ tự khóa ổn định, giữ thứ tự mảng có nghĩa, và loại timestamp hoặc run ID nếu chúng không ảnh hưởng kết quả.

## Bàn giao tối thiểu

| Skill | Input tối thiểu | Output tối thiểu và kiểm tra tại cổng bàn giao |
| --- | --- | --- |
| S01 | Các bản kịch bản người dùng cung cấp, thứ tự hoặc hướng dẫn gộp khi cần | `Script` có danh sách đoạn theo thứ tự. Mỗi `ScriptSegment` có ID, văn bản đã chuẩn hóa và liên kết tới bản nguồn, revision và vị trí đoạn. Kiểm tra độ bao phủ nguồn và bảo toàn ý nghĩa. Tự sáng tác kịch bản nằm ngoài baseline. |
| S02 | Ref `Script` đã xác minh | `Storyboard` chứa `Scene` và `Shot` có thứ tự, ID, liên kết đoạn S01, bố cục, hành động, nhịp kể và nhu cầu asset. Kiểm tra mỗi shot thuộc một cảnh và truy về đoạn nguồn hợp lệ. |
| S03 | Ref `Storyboard` và tài sản tham chiếu được phép, nếu có | `AssetManifest` liệt kê `Asset` có revision, loại nhân vật/bối cảnh/đạo cụ, checksum, liên kết scene/shot. Manifest ghi identity lock, thứ tự layer, pivot và vùng khóa khi áp dụng. Xác minh tệp, layer phụ thuộc, khóa danh tính và các tham chiếu. |
| S04 | Ref shot S02, `AssetManifest` S03 và FPS dự kiến | `MotionSpec` gắn với shot và revision asset, có rig, camera, keyframe, frame range trong shot. Kiểm tra keyframe và pivot tham chiếu hợp lệ. |
| S05 | Storyboard, manifest asset, motion spec và mốc thoại S06 nếu có | `EditTimeline` có FPS, tổng frame, `DRAFT` hoặc `FROZEN`, track, clip, cuts, transitions và khoảng trống có chủ đích. Clip gồm shot ref, asset/motion refs, frame range toàn video và vùng frame nguồn. Kiểm tra biên, vùng chồng hợp lệ và các khoảng trống. |
| S06 | Kịch bản S01, liên kết S02 và timeline S05 cho lần căn chỉnh | `VoiceTiming` sớm hoặc `AudioCaptionBundle` gắn timeline ref. Gói cuối có audio refs, cue captions, timeline offsets, mốc đoạn thoại, số đo lệch và ghi nhận kiểm tra phát âm, khoảng ngắt, độ rõ tiếng. Kiểm tra coverage, thứ tự cue, biên và dung sai. |
| S07 | Timeline frozen, asset/motion chính xác, gói audio/caption cùng revision, cấu hình xuất và chính sách QA | `RenderArtifact`, `RenderManifest`, `QAReceipt`. Kiểm tra artifact thực tế, checksum, thông số media, audio, captions và playback theo chính sách. |

Chuỗi truy vết đi từ `ScriptSegment` → `Scene` → `Shot` → asset refs trong manifest và motion spec → `TimelineClip` → `RenderManifest` → artifact và receipt. Cue phụ đề và mốc thoại trỏ về đoạn hoặc shot cùng revision. Mỗi clip phải truy được về nguồn. Các khoảng nghỉ hoặc chuyển cảnh do S05 đặt phải có lý do và liên kết với timeline.

## Asset và manifest

Ref asset gồm `assetId`, `revision` và hash SHA-256 trên byte của tệp. Đề xuất đường dẫn tương đối tính từ gốc artifact được phép, dùng dấu `/` trong manifest, kiểm tra đường dẫn đã resolve nằm trong gốc đó và từ chối tham chiếu thoát thư mục, kể cả qua symlink. Trước khi dùng lại hoặc render, đối chiếu checksum với manifest. Thay byte của asset tạo revision mới. Asset có nhiều layer phải liệt kê thứ tự xếp lớp và checksum từng tệp. Đề xuất pivot chuẩn hóa theo canvas layer với gốc ở góc trên trái và vùng khóa cùng hệ tọa độ, cần duyệt cách biểu diễn hình học và điểm pivot ngoài biên.

Render manifest ghi refs đã resolve, checksum đầu vào và output, FPS, kích thước, thông số encode, phiên bản renderer và bản cấu hình QA. Cấu hình và artifact được tham chiếu bằng ID, revision hoặc hash có thể kiểm chứng trên máy khác. Đường dẫn riêng của máy chỉ dùng lúc resolve cục bộ.

## Timebase và bàn giao S05/S06

**Đề xuất review** — Dùng FPS hữu tỉ dương `fpsNumerator / fpsDenominator`, mặc định baseline 30/1. Frame là số nguyên, bắt đầu từ 0. Phạm vi clip và cue dùng `[startFrame, endFrame)` với end exclusive, thời lượng bằng `endFrame - startFrame`. Các đoạn có thời lượng cần `0 <= startFrame < endFrame <= totalFrames` trên timeline. S04 dùng mốc tương đối theo shot. S05 ánh xạ frame nguồn vào frame toàn video qua clip và giữ chuyển cảnh chồng frame dưới dạng khai báo tường minh.

Với mốc tuyệt đối không âm, giá trị frame chính xác của `ms` là `ms * fpsNumerator / (1000 * fpsDenominator)`. Làm tròn mốc điểm và biên liền kề dùng chung đến frame gần nhất, nửa frame làm tròn lên. Với khoảng cần phủ đủ thời gian, dùng floor cho đầu và ceil cho cuối, ví dụ cue độc lập cần phủ trọn khoảng thoại. Sau quy đổi, kiểm tra thời lượng, biên và xung đột cue, báo sai lệch để xử lý có chủ đích. Không cộng dồn các đoạn đã làm tròn. Dùng mốc tuyệt đối từ nguồn để tránh drift. Ví dụ 100 ms ở 30/1 là frame 3 và mốc 50 ms là frame 2 khi làm tròn gần nhất. Từ frame về ms dùng `frame * 1000 * fpsDenominator / fpsNumerator`. Giữ giá trị chính xác đến lúc xuất định dạng yêu cầu ms nguyên, khi đó dùng gần nhất và nửa làm tròn lên. Giữ timestamp gốc của audio để kiểm tra alignment.

1. S06 có thể gửi mốc thoại dự kiến từ kịch bản và shot. S05 tạo revision `DRAFT` với pacing và vị trí thoại dự kiến.
2. S06 căn thử theo đúng revision nháp và trả số đo hoặc vấn đề. S05 quyết định đổi nhịp, vị trí clip hoặc khoảng nghỉ. Revisions nháp được giữ để truy vết, số lượt phản hồi do [điều phối](orchestration.md#trình-tự-và-cổng-bàn-giao) giới hạn.
3. S05 tạo revision `FROZEN` bất biến sau khi đạt điều kiện duyệt. S06 xác minh gói căn chỉnh cuối trên revision này, kể cả nếu timing giữ nguyên từ bản nháp. S07 chỉ nhận cặp ref trùng nhau. Khi timing đổi sau freeze, S05 tạo revision nháp mới, S06 xác minh lại rồi S07 mới render và QA lại.

## Invalidation

Invalidate theo input refs đã resolve và truyền tiếp trong đồ thị phụ thuộc. Các bước hoặc artifact độc lập với revision đã đổi vẫn đủ điều kiện reuse nếu vượt qua validation.

| Thay đổi | Đầu ra cần xác minh lại hoặc tạo revision mới |
| --- | --- |
| Kịch bản hoặc thứ tự nguồn | S01 và storyboard phụ thuộc. Xét lại asset, motion, timeline và audio/caption có tham chiếu tới đoạn hoặc shot bị ảnh hưởng. Render và QA dùng các đầu ra đó mất hiệu lực. |
| Byte asset, identity lock, layer, pivot hoặc vùng khóa | Manifest S03 và các motion/clip dùng asset đó. Render và QA tương ứng mất hiệu lực. S06 cần căn lại khi timeline hoặc mốc thoại thay đổi. |
| Motion hoặc camera | Đặc tả S04, các clip S05 dùng motion đó, render và QA liên quan. Căn lại S06 nếu position hoặc thời lượng trên timeline thay đổi. |
| Audio, voice timing hoặc captions | Gói S06, render và QA có dùng gói đó. Nếu thay mốc thoại, thời lượng hoặc điểm cắt đã cam kết, S05 mở revision timeline mới và chạy lại alignment. |
| Timeline frozen, cấu hình render hoặc chính sách QA | Timeline đổi làm mất hiệu lực alignment và đầu ra S07. Cấu hình xuất đổi yêu cầu đánh giá lại render. Với chính sách QA mới, có thể kiểm tra lại cùng artifact nếu file và thông số xuất vẫn đáp ứng. |

## QA receipts và error reports

`QAReceipt` dự kiến có ID, schemaVersion, revision, mode, provenance, artifact ref và checksum, refs của render manifest và chính sách QA, evaluator hoặc công cụ và phiên bản, môi trường playback, thời điểm UTC và danh sách kiểm tra. Mỗi mục có ID kiểm tra, tiêu chí, số đo hoặc quan sát, evidence refs, trạng thái `PASS`, `FAIL`, `NOT_RUN` hoặc `NOT_APPLICABLE`, và lý do khi không áp dụng. Ghi lỗi còn mở và quyết định duyệt kèm người duyệt khi bắt buộc. Chỉ receipt `EXECUTION` có bằng chứng trên chính artifact được giao mới có giá trị nghiệm thu.

`ErrorReport` dự kiến ghi ID, schemaVersion, revision, run ID, Skill, attempt, input refs, mã lỗi, mức độ, nhóm lỗi, thông báo, thời điểm UTC, `retryable`, bằng chứng đã lọc thông tin nhạy cảm và điều kiện resume. Đề xuất các nhóm lỗi gồm dữ liệu thiếu, schema hoặc toàn vẹn sai, lỗi tạm thời, lỗi thực thi nghiêm trọng và thiếu quyền. Ghi các output refs bị ảnh hưởng nếu xác định được.

## Ví dụ JSON tối giản

Ví dụ minh họa một trích đoạn bàn giao timeline S05 cho S06. Các ID là dữ liệu minh họa. Đây chưa phải schema đã triển khai và chưa phải checkpoint hay bằng chứng QA.

```json
{
  "kind": "EditTimeline",
  "schemaVersion": 1,
  "id": "timeline-01",
  "revision": 2,
  "state": "DRAFT",
  "fpsNumerator": 30,
  "fpsDenominator": 1,
  "totalFrames": 90,
  "clips": [
    {
      "id": "clip-01",
      "shotRef": {"kind": "Shot", "id": "shot-01", "revision": 1},
      "startFrame": 0,
      "endFrame": 90
    }
  ],
  "provenance": {
    "mode": "SIMULATION",
    "runId": "example-run",
    "skillId": "S05",
    "skillVersion": "example",
    "createdAt": "2026-12-03T00:00:00Z",
    "inputs": [
      {"kind": "Storyboard", "id": "storyboard-01", "revision": 1}
    ]
  }
}
```

## Quyết định cần review

- Xác nhận ID opaque, quy tắc gộp/tách, version schema và cách xác lập fingerprint. Chốt định dạng serialization chuẩn để các máy tính cùng hash từ cùng đầu vào.
- Duyệt pivot và vùng khóa, quy tắc nhận dạng asset tái sử dụng và các kiểm tra identity cần người duyệt.
- Chốt FPS, rounding, định dạng phụ đề, dung sai audio/caption và cách đo. Đề xuất thử mốc một frame để đánh giá dung sai kỹ thuật ban đầu. Độ rõ tiếng, phát âm và nhịp kể vẫn cần kiểm tra nghe nhìn thực tế.
- Duyệt cấu hình xuất, ma trận playback, tiêu chí QA cho media có và không có tiếng hoặc phụ đề, cùng phạm vi bằng chứng cần lưu. Chốt quyền xác nhận production-ready trước khi triển khai runtime.

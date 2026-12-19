# R10.8c — Integration closure và Runtime Binding Contract

## Nguyên nhân và thay đổi

Audit cả chín phase ở output/r10.8c-integration/execution-contract-matrix.md. Bốn lỗ hổng giao tiếp chính gồm pin cấp sâu, thời lượng thoại đến muộn, thiếu render preview tự động và tên snapshot native dùng fingerprint trước khi hoàn thiện request. R10.8c giữ nguyên đồ thị và validators native.

- Slot `{"$bind":{"producer":"s01","type":"artifactId","path":["document","segments","0","id"]}}` chỉ có một khóa và phải nằm sẵn trong creative recipe được phê duyệt. Consumer chỉ đọc từ producer tổ tiên trong graph hoặc early voice đã ghim vào S01. Chỉ đi qua các own fields trên đầu ra đã xác minh. Kiểu và bounds được kiểm tra; media pin phải khớp SHA-256 trong output sandbox. Trace ghi artifact ID, revision, digest, source path, consumer path và trạng thái. Native validators tiếp tục xác minh ngữ nghĩa và exact revision. Không có expression hoặc replacement cho trường creative không có slot.
- S04 và S05 DRAFT tự tạo preview trong scope nếu recipe không tự ghim preview. Chạy bước native draft trước, xác minh checkpoint, đối chiếu props với draft hash (inner motion cho S04, toàn bộ props cho S05), dùng Remotion render muted và kiểm FFprobe/full decode. Cache ghim artifact, props, source renderer và media SHA-256. Sau đó gọi native validator với pin preview rồi mới áp dụng quyết định của Director. Không cấp quyền cho production human playback.
- Early voice là nhánh được ủy quyền trong scope SPP, sau S01 và trước S02. Đối chiếu source span, segment ID/revision, locale, voice ID, speaker và pace bằng engine hiện có. Không chạy trước creative approval. Đo WAV đã decode tại 48 kHz; ở 30 fps, tính số frame thoại bằng ceil(sampleFrames/1600) cộng tail đã duyệt. Cache ghim Script và cấu hình provider, đối chiếu lời đã cast và checksum WAV khi reuse. Kết quả không xác minh pronunciation. S02 có thể đọc mốc ms; S06 dùng exact WAV và mapping, không synth lại bởi việc đổi phase. Nếu policy nguồn cố định không vừa lời đọc, giữ cổng native để báo blocker.
- Native run ID và request snapshot của scoped Director ghim body đã materialize cùng task fingerprint đã bao gồm upstream pins. Kết quả VERIFIED, cache và giới hạn retry tiếp tục thuộc Runtime. Không xóa checkpoint cũ.

## Bằng chứng và giới hạn

Targeted tests gồm negative authorization/pin/type/hash, dry-run các binding, SOURCE_LOCKED plan/clip mapping qua các suite cũ, và test Coordinator trên S01–S02 native trong workspace test cô lập. S03 là handoff thiếu có chủ đích trong test đó. Hai adapter preview được thử trực tiếp bằng Remotion/FFprobe/FFmpeg trên input 12 frame cô lập và lần gọi lại hit cache. Kết quả không chứng minh pipeline S01–S07 đầy đủ, không phải benchmark, không dùng TTS production.

Bản nháp resilient có early voice policy cố định, recipe S02 lấy mốc đã đo, recipe S06 ghim WAV và segment/cue đã đo, recipe S07 lấy frame count FROZEN. S01, S05 FROZEN và S06 FINAL có đường derive native. Vẫn thiếu thiết kế vector S03, track S04 và edit DRAFT S05 native. Chưa chạy một lượt early voice cache thật, native alignment loop đầy đủ hoặc E2E sau migration trên run thật. Không yêu cầu approval cho scope thiếu.

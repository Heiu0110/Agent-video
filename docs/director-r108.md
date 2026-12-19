# R10.8 — Director E2E và cổng production

Master dùng Production Coordinator hiện có. Canonical text giữ nguyên. `plan` nhận TXT/MD hoặc SPP-1.0, có thể thêm `--preferences=<json>` với bốn trường genre, language, narration và visualStyle. Genre và locale suy từ dấu hiệu trong nội dung có trạng thái PROPOSED. Gợi ý provider chỉ ghi nhận manifest hiện diện và cần preflight của Voice CLI. Không suy ra pronunciation, IPA, dịch thuật hoặc quyền sử dụng media từ việc có manifest.

## Cách điều phối

1. Master đọc script, xem gợi ý scene, editorial profile, provider và các native input còn thiếu. Narrative suggestions không có hiệu lực approval. Plain script có thể vào ENGINEERING hoặc chọn DIRECTOR bằng cờ. SPP vẫn chỉ định policy như trước.
2. Native subagent có thể đề xuất hình/âm thanh trong scope riêng. Master đối chiếu source excerpt và ghi output đề xuất trước khi đưa vào Creative Review Package. Native TypeScript không khởi tạo subagent. Gói creative PIN run ID, script, preferences, metadata, requests và cơ chế derive lifecycle.
3. Chỉ ghi authorization khi có reviewer thật duyệt đúng fingerprint. Thêm/sửa authored request ngoài scope lifecycle đã mô tả làm đổi gói. Chỉ khi mọi native input tương ứng sẵn sàng mới thực thi tiếp; proof of plan không thay thế asset approval, checksum hoặc timing đã đo.
4. Sau provisional handoff, Director có thể lấy lại edit và audio plan từ request files đã xuất, kiểm checksum, khóa đúng DRAFT bằng S06 evidence MEASURED/ALIGNED và chuyển audio sang FINAL theo native contract. Với voice, dữ liệu measured phải khớp DRAFT ID, revision, export SHA-256 và feedback round. Alignment mới không tự cho phép đổi review content đã duyệt.
5. S07 vẫn kiểm FINAL audio, FROZEN timeline, exact inputs, technical QA và artifact. Candidate trả productionReady=false và Human Playback PENDING. Human review vẫn dùng contract native S07.

## Phục hồi và invalidation

Fingerprint Coordinator v2 ghim task, mode, native request và các dependency trực tiếp, sau khi đã xác minh creative authorization. Chỉ đổi voice khiến S06 PROVISIONAL đổi key, kéo theo freeze, FINAL và render. Thay visual/edit có thể buộc tính lại alignment/mix; WAV voice cache ở R10.4 được tái sử dụng nếu segment text, voice, pace, provider pin và take giữ nguyên. Proposal danh tính creative có thể đổi fingerprint của gói, yêu cầu duyệt lại, trong khi task không bị ảnh hưởng giữ key. Coordinator journal v1 không bị xóa; cache key cũ và mới khác nhau, nên không xem replay qua upgrade là đã chứng minh reuse.

Native Runtime sở hữu retry budget 3 attempts, chỉ retry theo phân loại lỗi và điều kiện retry-safe hiện có. Coordinator gửi cùng native run ID khi cùng fingerprint, báo reason, thời gian, cache hit và số attempt Runtime quan sát được. Timeout được báo INTERRUPTED; kiểm và đợi native writer dừng trước khi resume. Khi writer lock vẫn tồn tại hoặc artifact/journal không nhất quán, fail closed và giữ bằng chứng để Master phục hồi thủ công. Không tự bỏ lock hoặc xóa attempt history.

## Bằng chứng R10.8

- Script-only plan và checkpoint DIRECTOR ở cổng WAITING_CREATIVE_APPROVAL.
- Hai native subagent có output proposal, Master xác minh excerpt, không có production delegation hoặc media mới.
- Targeted tests kiểm stale approval, phạm vi invalidation theo dependency, đo alignment và resume/corruption trong Runtime. Kiểm khóa writer bị bỏ lại bởi process crash trên production render thật vẫn chưa thực hiện.
- Tiếp tục sau khi người dùng duyệt gói, hoàn thiện native requests theo tài sản thực và đo voice. Director E2E, human playback, pronunciation và perceptual AV sync chưa được nghiệm thu.

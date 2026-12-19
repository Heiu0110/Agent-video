# R10.8a — Director Authorization & Semantic Handoff Recovery

## Nguyên nhân đã xác minh

- DIRECTOR-1.0 tính SHA-256 trên script, creative metadata, preferences, run ID và toàn bộ native templates. Thêm S02 thay byte canonical JSON, do đó approval f6ac71df... không khớp gói mở rộng. Ranh giới cũ không phân biệt recipe sáng tạo với upstream ID, revision và artifact hash xuất hiện sau khi thực thi.
- Request S01 đã được duyệt gắn cả ba đoạn canonical thành action. S01 giữ role do request khai báo và xác minh source quote. Nó chưa nhận yêu cầu voice bắt buộc nên semantic approval đủ mở handoff. Consumer S06 chỉ truy xuất được SOURCE narration/dialogue hoặc lời dẫn có nhãn và trích dẫn được hỗ trợ. Vì vậy script VERIFIED cũ có 0 spoken excerpt đủ điều kiện.
- S02 có thể chuẩn bị layout, source excerpts và timing proposal trước. Script ID, revision và export/runtime hashes phải lấy từ S01 VERIFIED. S03/S04/S05/S06/S07 tương tự, với những pin media, receipt, alignment và revision xuất hiện ở handoff tương ứng.

## Contract mới

`--scope=<path>` là opt-in cho DIRECTOR-1.1. Creative approval ghim nguyên script, creative metadata, preferences, voice intent, spoken spans, recipe và run ID. ENGINEERING và DIRECTOR-1.0 vẫn đọc contract cũ. Không suy ra ủy quyền mới từ token V1. Human playback không được delegate.

Scope gồm `version: DIRECTOR-SCOPE-1.0`, `voice` (REQUIRED, SILENT, UNSPECIFIED), `spoken` gồm source block và exact excerpt, và `recipes` theo task. Recipe ghim nội dung creative, cấu hình voice/style/caption, lựa chọn media đã biết và các rule native. Coordinator chỉ tách các field dependency theo graph hiện có. Request nộp muộn phải khớp recipe creative; phần dependency được đối chiếu lại với pin đã VERIFIED. Recipe không thể khai pin upstream sẵn. Native binder hiện có tiếp tục ghim receipt, media và lineage ở các giai đoạn đã hỗ trợ. Request và artifact giữ fingerprint riêng, tách khỏi creative identity. Nội dung hoặc voice khác recipe, hash upstream sai và task không có trong scope đều fail closed.

S01 phân loại lời dẫn có nhãn, câu thoại có speaker và dấu trích, hoặc đoạn exact được scope cho phép. Chỉ dẫn camera, visual, caption, on-screen và Markdown được giữ nguyên nhưng không thành lời đọc. Text không nhãn giữ nguyên và chỉ thành narration khi có explicit approved excerpt. Classification ghi lý do, quote, source SHA-256 và offset nửa mở tương đối block đã chuẩn hóa. Yêu cầu voice bắt buộc thiếu source narration/dialogue hoặc có spoken excerpt mơ hồ trong cùng segment chặn handoff. SILENT chạy khi không có chỉ dẫn lời dẫn mâu thuẫn. Consumer schema 2 tiếp tục dùng narration/dialogue; không đổi role registry.

## Recovery và migration

Lần resume có scope mới chỉ dùng approval mới. Nếu S01 cũ thuộc đúng canonical source, Coordinator ghim export cũ làm previous, tạo revision kế tiếp khi classification đổi, giữ stable IDs và artifact cũ. Request revision mới làm đổi fingerprint dependency downstream. Lần resume kế tiếp dùng lại cùng native request lineage; targeted integration kiểm revision 2 và cache hit trong workspace test riêng.

Gói migration của run resilient hiện ở trạng thái **DRAFT**, gồm ba spoken excerpts và recipe S02 đã kiểm preview. S03, S04, S05 DRAFT, S06 PROVISIONAL và S07 còn thiếu recipe/media thực thi, nên gói này chưa phải fingerprint để xin phê duyệt từng bước. Hoàn thiện các recipe trong một scope trước khi xin một lần consolidated reapproval; refs upstream sẽ được bind khi thực thi. Không tạo approval token mới hoặc ghi đè checkpoint hiện tại. Production và Human Playback chưa chạy.

Scope hiện chỉ cho materialize các recipe đã ghim cùng các binding được Coordinator biết; nó không trao quyền cho request creative tùy ý hoặc mọi file mới xuất hiện tự động. Đây là giới hạn có chủ đích để tránh mở quyền sản xuất ngoài package đã duyệt.

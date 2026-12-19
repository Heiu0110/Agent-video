# R10.7 — Intelligent Editing và Sound Design

R10.7 giữ trách nhiệm S05 về timeline và S06 về audio/captions. Master dùng storyboard đã duyệt, số sample WAV đo từ Voice Intelligence, hình S04 và mục tiêu biên tập để tạo đề xuất. S05 và S06 vẫn chạy các cổng pin, approval, alignment và media hiện có. S07 giữ nguyên ngưỡng.

## Editorial profiles

Có tám profile: VOCABULARY, GRAMMAR, CONVERSATION, QUIZ, KNOWLEDGE_SHORT, NEWS, FAIRY_TALE và STORYTELLING. Mỗi profile ghim tốc độ đọc, hold tối thiểu, nhịp nghỉ, mật độ visual, transition ưu tiên và hướng sound bed. Các pha hook, development, explanation, recap và outro có thể chọn theo cảnh. `planPacing` chỉ đề xuất thời lượng từ số sample thoại 48 kHz và độ dài text nhìn thấy. Pause phải có lý do. Cảnh dài không đủ để chứa thoại/text được đánh dấu cần revision; script và voice giữ nguyên. HOLD của graphic sau lời thoại là cửa sổ text riêng. Caption tiếp tục nằm đúng phạm vi S06.

Native EditTimeline có thể đưa `edit.editorialProfile` và `edit.readingWindows: [{text,sourceRef,range}]`. Master cung cấp exact display text và nguồn được duyệt. S05 chặn cửa sổ quá ngắn và đưa kết quả vào review content. Cơ chế timing grant, SOURCE_LOCKED, shot range và action/voice protection tiếp tục được áp dụng. Không tự đổi các cửa sổ chỉ vì estimator báo thiếu. Pause có picture là hold có chủ đích; naked gap phải khai lý do và qua kiểm timeline.

## Transition registry

Hard cut, match cut và motion continuity dùng cut thực, với match/continuity có bằng chứng thị giác trong decision. DISSOLVE, FADE_COLOR và SLIDE dùng đúng overlap của hai CLIP liên tiếp. Source range và timeline range phải cùng số frame; overlap được ghim bằng exact edit map. FADE_COLOR thêm màu hex đã duyệt và SLIDE yêu cầu LEFT hoặc RIGHT. Chặn retiming, tràn handles, clip trùng và khoảng trống không khai báo theo validator hiện có. J-cut/L-cut có timing intent; lời thoại vượt shot vẫn bị contract S06 chặn. Chưa tự lập signed handle allowances hay chia render thành cache cấp cảnh.

## Audio Intelligence

`plan.mixing` là opt-in và được ghim trong compiled audio plan, review fingerprint và media reuse checks. Chọn `genre`, `platform` (MOBILE hoặc GENERAL), tùy chỉnh `voiceLufs`, `ceilingDbTP`, duck depth, attack và release. Các preset khác nhau theo thể loại. Mỗi voice cue có hash nguồn từ AudioPlan và measurement LUFS/true peak trên đúng sample range. Gain có giới hạn và tính headroom từ true peak, sau đó đo lại. Trước khi dùng lại media phải khớp compiled plan. Các request cũ giữ cấu trúc xử lý và mix trước R10.7 khi không bật option.

S06 kiểm overlap voice ở mode mới. Nhạc đi qua envelope smoothstep attack/release dựa trên voice window. Fade của cue, sample offset và timing SRT dùng logic S06 hiện tại. Receipt ghi số đo trước/sau theo cue, mức chênh tổng voice/bed trên windows và true peak của master. Masking theo cảm nhận, speaker identity, pronunciation và naturalness còn cần nghe thật.

`soundDirection` gợi ý music/duck, ambience và cue SFX cho cảnh theo mục đích và danh sách role đã được duyệt. Hướng dẫn không cấp quyền sử dụng asset hoặc tự chèn cue. MUSIC, AMBIENCE và SFX vẫn qua AudioPlan và các thẩm định provenance/licensing hiện có. Ví dụ quiz có thể cố ý im về nhạc, SFX chỉ khi đã duyệt và có mốc hình thật.

## Kiểm chứng và giới hạn

Probe 18 giây có voice cache R10.4, hai kiểu transition, text hold độc lập với phụ đề và nhạc procedural ghim cho fixture. Picture control dùng no-overlay frame của các cảnh tĩnh và transition đã kết xuất trên fixture. Production E2E với nguồn đã duyệt riêng biệt, nghe thật, kiểm trên điện thoại và foreign-language speech QA vẫn là review gate. Thay đổi edit hoặc mix phải tạo fingerprint mới. Selective recovery giữ bước upstream đã xác minh; partial rendering từng scene chưa có bằng chứng.

# R07.1 — S06 Audio & Captions V1

S06 chạy riêng trong EXECUTION trên Runtime V0. Timeline DRAFT đã editorial-approved và có `provisionalAlignmentReady` được dùng để căn thử. Runner ghim Script S01, Storyboard S02, MotionSpec S04, Timeline S05, cùng byte render props, preview MP4 và receipt của S05. DRAFT chỉ cho ra bundle PROVISIONAL. FINAL cần FROZEN và approval audio khớp fingerprint.

## Chạy Local

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
npm.cmd run s06:run -- output/audio-request.json run-id
npm.cmd run s06:run -- output/early-voice-request.json --voice-timing
npm.cmd run test:s06
```

Audio request có pin `script`, `storyboard`, `motion`, `timeline` theo hợp đồng Runtime, và `approvedEditRequest`, `renderProps`, `editPreview`, `editQa` với `{file,sha256}`. Đường dẫn tương đối tính từ thư mục request. Cùng request và run ID dùng lại checkpoint và xác minh SHA-256 media khi resume. Asset thay byte bị từ chối. Previous bundle pin giữ ID và tăng revision khi review content hoặc approval thay đổi.

## Hợp đồng audio và caption

`plan.assets` định nghĩa audio ID, provider, nguồn và license. `IMPORTED` nhận WAV PCM hoặc MP3 đã ghim, kiểm tra metadata và decode thành 48 kHz PCM stereo. `PROCEDURAL` dùng recipe có seed, nguồn dự án và số sample. `plan.cues` nêu track `VOICE`, `MUSIC`, `AMBIENCE` hoặc `SFX`, shot, segment ID/revision, frame vào, frame giới hạn, source sample range, gain dB, fade theo sample, pan và bằng chứng đặt cue. Range dùng end exclusive. Đổi mốc tuyệt đối sang sample theo FPS hữu tỉ và half-up. Music duck 7 dB trong vùng thoại với ramp 60 ms. Giữ PCM 48 kHz stereo cho stems và master. Clip quá dài yêu cầu quyết định mới, giữ nguyên tốc độ và không cắt đuôi thoại tự động.

`--voice-timing` nhận pin S01/S02/S04 và mảng `voice` gồm shot/segment refs, cửa sổ timeline dự kiến và số frame ước tính. Kết quả `ESTIMATED` giữ text gốc và gợi ý nhóm câu, nhịp nghỉ để reviewer bổ sung phát âm/emphasis trước khi thu. Timing `MEASURED` trong bundle lấy độ dài segment từ audio nhập đã decode, có khoảng lặng đo theo ngưỡng. Caption giữ nguyên segment đã duyệt, kiểm tra coverage một cue mỗi segment thoại, phạm vi, trùng và thời lượng hiển thị tối thiểu 350 ms. Word-level timing và voice naturalness cần bằng chứng riêng. Không thoại thì captions `NOT_APPLICABLE`.

Feedback thoại ghim ID, revision và export SHA-256 của DRAFT, mode, kết quả, lượt 1–2 và `producer: S06`. Pin JSON cung cấp checksum theo đúng hợp đồng S05. Khi chưa vừa cửa sổ, runner chặn mix và báo số sample vượt biên. Pilot không thoại chỉ có báo cáo provisional music/SFX alignment. S05 giữ quyền đổi timeline và freeze.

### Lời dẫn và đề xuất sound design

S06 nhận diện lời dẫn khi claim SOURCE của shot khớp nguyên văn một annotation `narration` hoặc `dialogue` có bằng chứng SOURCE trong đúng segment Script đã duyệt. Một dòng trích dẫn riêng như `Lời dẫn: "…"` trong segment đã ghim cũng là bằng chứng, với cùng quy tắc so khớp claim. Các đoạn nhiều nghĩa hoặc không khớp giữ cổng review. Phân loại keyword cũ vẫn được dùng cho claim legacy. Caption và hint lấy phần lời đọc đã xác minh. Cue caption giữ phạm vi theo số sample đã giải mã. Word-level alignment vẫn `NOT_RUN`.

Để bổ sung MUSIC, AMBIENCE hoặc SFX khi storyboard chỉ có lời dẫn, khai báo `plan.soundDesign` với `instruction: {file,sha256}`, `excerpt` nguyên văn chỉ dẫn của người dùng và `events` gồm `cueId, shotKey, segmentId, segmentRevision, frame, description`. Ghim nguồn, quyền sử dụng và checksum của tệp đã nhập trong `plan.assets`. Mỗi cue ngoài VOICE cần đúng một event và tham chiếu đúng shot đang hiển thị. Chạy `npm.cmd run s06:run -- output/request.json --sound-design-preview` để kiểm tra phạm vi và xuất fingerprint. Chỉ sau khi được duyệt mới thêm `soundDesign.approval: {reviewer,fingerprint}`. Fingerprint ghim toàn bộ plan đã biên dịch, chỉ dẫn, event, nguồn và picture. Approval này cho phép thực thi plan, còn nghiệm thu mix vẫn dùng fingerprint của bundle PROVISIONAL.

`plan.compatibilityProbe: true` chạy PROVISIONAL chỉ với VOICE để kiểm tra tích hợp. Probe không phát alignment feedback, không mở handoff và media của probe không được dùng lại cho handoff. Các run thoại hoặc sound design dùng fingerprint runtime `s06-v1.2` và review policy `s06-audio-review-v3`. Luồng legacy không thoại và không dùng sound design bổ sung giữ phiên bản v1.1 và review policy v2.

## QA

FFprobe xác nhận định dạng/duration. FFmpeg full decode master và preview, đo LUFS/true peak bằng loudnorm ở chế độ phân tích. Receipt ghim timeline, audio plan, master, MP4, policy và hash packet video. Preview mux AAC dùng video stream copy, kiểm hash payload và timestamp từng packet. Cue onset là sample đầu vượt -60 dBFS sau gain và fade, dung sai một frame tại FPS của timeline. Receipt phân biệt sai số đặt cue với cảm nhận nghe/xem. Caption fixture và WAV/MP3 import test phục vụ kiểm thử, không xác nhận naturalness hay chất lượng sản xuất.

Coverage kiểm tra chỉ dẫn audio đã duyệt và tham chiếu về segment Script. Yêu cầu được phân loại REQUIRED, OPTIONAL, SILENT hoặc UNCERTAIN. Chỉ dẫn chưa rõ cần review. Cue bắt buộc cần đúng role, phủ cửa sổ hình tương ứng và có tín hiệu. Voice cần chỉ dẫn thoại riêng. Với thoại nhập thực tế, reviewer đối chiếu transcript với Script đã duyệt, nghe phát âm và độ rõ tiếng, rồi ghi kết quả riêng cho từng nội dung. Độ dài audio chỉ dùng để kiểm tra timing.

Coverage report ghi lịch đặt cue, tín hiệu từ cue đã áp dụng gain, fade, pan và ducking, và tín hiệu tổng trong master thành các số đo riêng. Khi tái sử dụng WAV cũ, bằng chứng cue lấy từ cửa sổ tách được trên stem. Nếu bị chồng lấn ở đầu cue, onset riêng để trống. Perceptual AV sync, Voice Naturalness, Speech Clarity và Word-level Alignment giữ NOT_RUN đến khi có kiểm tra thực tế.

`reuseMedia: true` cần previous bundle đã xác minh, cùng audio plan và các pin đầu vào. S06 kiểm lại hash của từng media và kiểm coverage trên WAV hiện có. Receipt decode và loudness được giữ theo media gốc. Nếu cue vượt cửa sổ, `alignment-mismatch.json` ghi pin timeline, shot, segment, hash audio và số sample chênh lệch. Chỉ xuất thêm feedback S05 khi voice DRAFT có lượt hợp lệ. Run giữ BLOCKED và không xuất bundle.

## Freeze và final review

Sau khi S05 freeze, S06 nhận request `state: "FINAL"`, `reviewCandidate: true`, không có approval. Để dùng media cũ, ghim bundle PROVISIONAL đã duyệt vào `previous`, DRAFT đã duyệt vào `reuseFromTimeline`, bật `reuseMedia` và ghim timeline FROZEN vào `timeline`. Chỉ chấp nhận FROZEN kế tiếp trực tiếp của đúng DRAFT, cùng nội dung editorial, render props, picture checksum, audio plan và pin nguồn. Receipt cho FROZEN ghim receipt PROVISIONAL và ghi riêng kết quả kiểm lại timing, sample count, mapping và coverage. Kết quả đo media được tái sử dụng khi checksum khớp.

Bundle `FINAL_CANDIDATE` có `handoff.ready: false`. Review content ghim phạm vi FINAL để fingerprint có thể được duyệt cho đúng nội dung đó. Sau khi người dùng duyệt, request FINAL ghim candidate vào `previous`, giữ `reuseMedia` và bỏ `reviewCandidate` cùng `reuseFromTimeline`. Approval phải khớp fingerprint mới. Vietnamese TTS và benchmark thoại để R09. Full CLI dialogue feedback loop và continuous playback cần bằng chứng thực thi riêng.

## Bàn giao burn-in R10.5

S06 giữ exact caption, segment revision và frame range trong AudioCaptionBundle FINAL. S07 dùng các cue này và [Typography Direction](typography.md) để vẽ trên picture đã chốt. Chữ giáo dục và bản dịch xuất hiện theo direction đã duyệt. SRT và segment alignment giữ contract hiện tại.

R10.7 bổ sung [Audio Intelligence](editorial-audio-intelligence.md) cho mix profile tùy chọn, cân LUFS và ducking.

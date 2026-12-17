# R10.4 — Voice Intelligence

## Voice plan

Trong SPP-1.0, đặt từng lượt narration hoặc dialogue trong `voicePlan.segments`. Mỗi lượt có `segmentId`, `segmentRevision`, `sceneId`, `speakerId`, `language`, `exactSpokenText` và tùy chọn `voicePreference`, `tone`, `emotion`, `speakingPace`, `pauseAfterMs`. Master liên kết scene và speaker với production plan. S01 xác minh nội dung qua segment ID, revision và trích dẫn narration hoặc dialogue. Text hiển thị, caption và action direction thuộc các trường SPP riêng.

CLI `npm.cmd run voice:run -- plan <SPP.json> <run-id>` định tuyến voice. `run <SPP.json> <run-id> <S01-pin.json>` tạo audio từ source đã duyệt. `--sample` dành cho thử nghiệm độc lập. `profile` xuất ACP và Voice Library. Cài đặt local dùng VieNeu cho vi-VN và Kokoro ONNX CPU cho en-US hoặc en-GB. Tách code-switch thành các lượt đã duyệt hoặc dùng narration nhập cho câu trộn ngôn ngữ. Adapter VieNeu hỗ trợ pace 1. Kokoro hỗ trợ 0,75–1,25. Hai adapter dùng prosody của preset và trả blocker khi tone hoặc emotion yêu cầu điều khiển bổ sung.

Kokoro chạy trong Python 3.12 riêng tại `output/voice/kokoro/.venv`. Bridge kiểm phiên bản Python, package và SHA-256 model/voice theo `runtime-lock.json` trước khi tạo lượt mới. eSpeak dùng thư viện trong wheel. FFmpeg chuyển WAV native sang chuẩn Imported Audio của S06. Receipt theo segment ghi thời gian inference, thời gian load, RTF và Peak RAM của tiến trình Python nếu đo được.

Cache ghim nội dung từng lượt, voice, cấu hình provider, adapter và take. Đặt `voicePlan.takes[segmentId]` để thay một take. Cache kiểm SHA-256 trước khi dùng lại và giữ nguyên các lượt khác.

Khi kịch bản chỉ định tiếng Anh mà chưa chọn accent, mặc định dùng `en-US`. Locale cụ thể hoặc Voice ID chỉ rõ accent được ưu tiên. Master chọn trong sáu Voice ID theo ngôn ngữ, speaker và mục đích. Dùng `voicePlan.deliveryProfile` hoặc override `deliveryProfile` từng segment cho giáo dục, kể chuyện, cổ tích, dân gian, news explainer hoặc hội thoại. `speakingPace` và `pauseAfterMs` tường minh có ưu tiên cao nhất. Profile giữ VieNeu ở tốc độ tự nhiên và điều chỉnh khoảng nghỉ trong timeline.

### Backlog R10.7

Đo loudness và true peak giữa VieNeu và Kokoro trên các lượt thoại tương đương. Đề xuất cân bằng mức nghe ở bước mix với preview A/B, kiểm headroom và clipping, giữ nguyên WAV nguồn và truy vết giá trị gain. Đưa kết quả vào review trước khi dùng production.

## Bàn giao S05 và S06

Master dùng `timeline.measuredSeconds` và `pauseAfterMs` trong PFR để chuẩn bị trước khi freeze. WAV là PCM16 stereo 48 kHz. Master dùng `importAsset` với workflow Imported Audio của S06 và ghim cue vào đúng shot và segment đã duyệt. Khoảng nghỉ là chỉ dẫn timeline. File WAV chỉ chứa lời đọc. Dùng duration đo được để điều chỉnh khung thời gian trước freeze.

## QA

Technical QA kiểm tra decode PCM, sample rate, duration, clipping, tín hiệu và khoảng im lặng bên trong câu. Bằng chứng transcript và nghe thực tế có trạng thái riêng. ASR, missing words, repeated words, pronunciation, speaker consistency và naturalness cần bằng chứng tương ứng. English Education cần review phát âm trước khi bàn giao sản xuất.

## Chọn engine

| Engine | Đề xuất | Bằng chứng và giới hạn |
| --- | --- | --- |
| VieNeu v3 Turbo | Giữ cho vi-VN. Ngọc Linh và Xuân Vĩnh từ casting B02 | SDK 3.8.7, ONNX Runtime 1.32.0 CPU FP32, model và codec kiểm SHA-256. Model Apache 2.0, giữ LICENSE và NOTICE. |
| Kokoro-82M v1.0 ONNX | Ứng viên chính cho English Education | Các preset Mỹ và Anh có cả nam và nữ. API điều khiển pace. Chất lượng phát âm, prosody, tốc độ và RAM trên Windows của dự án chờ pilot. |
| Piper ONNX | Dự phòng nhẹ theo từng giọng | CPU offline. Ví dụ Norman US medium 63,5 MB. Kiểm MODEL_CARD và training chain từng voice. Quyền phân phối engine và quyền sử dụng weights cần xem theo license tương ứng. |

Kokoro đề xuất tải một model INT8 từ release model-files-v1.1 (~114 MB) và bộ voice (~28 MB), tổng khoảng 142 MB trước Python dependencies. Dùng Python 3.12 riêng với kokoro-onnx 0.6.1, ONNX Runtime CPU, G2P/espeak và SoundFile. Wheel trực tiếp của kokoro-onnx 0.6.1 là 26,1 kB. Tổng tải dependencies bắc cầu còn phụ thuộc wheel Windows được resolve. Chi phí API dự kiến bằng 0. Upstream Kokoro công bố Apache 2.0, wrapper dùng MIT. Giữ attribution và rà license của bản export, voice assets và dependencies đã chọn trước khi phân phối.

- [VieNeu model card](https://huggingface.co/pnnbao-ump/VieNeu-TTS-v3-Turbo)
- [Kokoro model và voice inventory](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md)
- [Kokoro ONNX INT8 và release assets](https://github.com/thewh1teagle/kokoro-onnx/blob/main/examples/with_quant.py)
- [Kokoro ONNX dependencies](https://pypi.org/project/kokoro-onnx/)
- [Piper training-chain guidance](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md)

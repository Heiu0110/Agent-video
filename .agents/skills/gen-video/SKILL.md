---
name: gen-video
description: Điều phối pipeline Agent-video S01–S07. Dùng cho xử lý kịch bản S01, dựng storyboard S02 từ Script đã duyệt, thiết kế asset vector S03 từ storyboard đã duyệt, lập chuyển động S04 từ asset đã duyệt, dựng timeline S05 từ motion đã duyệt, chuẩn bị và căn audio S06 từ timeline đã duyệt, render và kiểm tra đầu ra S07, thiết kế hoặc kiểm tra pipeline mô phỏng trong repo này. Không dùng cho yêu cầu video ngoài Agent-video.
---

# Điều phối Agent-video

Làm việc tại thư mục gốc repo. Đọc [AGENTS.md](../../../AGENTS.md) và [kiến trúc S01–S07](../../../docs/architecture.md) trước khi lập kế hoạch. Dùng [thiết kế điều phối](../../../docs/orchestration.md) khi cần xác định thứ tự, cổng kiểm tra hoặc điều kiện dừng. Dùng [hợp đồng dữ liệu](../../../docs/data-contracts.md) khi cần kiểm tra bàn giao. Xem [Runtime V0](../../../docs/orchestrator-v0.md) khi chạy hoặc phục hồi fixture.

Codex chọn mode theo yêu cầu, xác định phạm vi và giải thích bằng chứng. TypeScript Runtime V0 chạy fixture, kiểm tra phụ thuộc, validation, checkpoint và cache. Giữ trách nhiệm S01–S07 theo tài liệu kiến trúc. S01 chỉ xử lý kịch bản người dùng cung cấp. Gọi runtime trực tiếp cho fixture bằng một luồng và chỉ tách sub-agent nếu có lý do kỹ thuật cụ thể và được phép.

## Chọn mode

- **DESIGN** — Lập kế hoạch hoặc review tài liệu và hợp đồng. Báo rõ các đề xuất cần duyệt. Chỉ báo kết quả kiểm tra thiết kế.
- **SIMULATION** — Dùng fixture JSON có sẵn. Câu “Kiểm tra pipeline Agent-video bằng dữ liệu mô phỏng” chọn mode này. Dùng `first` cho kiểm tra luồng chuẩn, `second` cho hội tụ lượt hai và `never` cho tình huống bị chặn nếu được yêu cầu. Fixture dùng bộ dữ liệu tích hợp của CLI.
- **EXECUTION** — Dùng [Story Intelligence](../story-intelligence/SKILL.md) cho kịch bản người dùng cung cấp. Khi người dùng yêu cầu storyboard từ artifact S01 đã duyệt, dùng [Storyboard Director](../storyboard-director/SKILL.md) và [CLI S02](../../../docs/storyboard-director.md). Chạy đúng bước được yêu cầu và dừng ở đầu ra của bước đó. Chỉ ghi approval khi người dùng đã duyệt nội dung và fingerprint cụ thể. Khi người dùng yêu cầu asset từ storyboard S02 đã duyệt, dùng [Visual Asset Designer](../visual-asset-designer/SKILL.md) và [CLI S03](../../../docs/visual-asset-designer.md). Khi cần MotionSpec từ AssetManifest đã duyệt, dùng [Motion Director](../motion-director/SKILL.md) và [CLI S04](../../../docs/motion-director.md). Khi cần EditTimeline từ MotionSpec đã duyệt, dùng [Video Editor](../video-editor/SKILL.md) và [CLI S05](../../../docs/video-editor.md). Khi cần audio hoặc caption từ timeline đã editorial-approved, dùng [Audio & Captions](../audio-captions/SKILL.md) và [CLI S06](../../../docs/audio-captions.md). Phối hợp S05–S06 qua DRAFT, PROVISIONAL, freeze và FINAL theo hợp đồng. Khi cặp FROZEN và FINAL đã duyệt khớp pin, dùng [Render & Quality Assurance](../render-qa/SKILL.md) và [CLI S07](../../../docs/render-qa.md). Ưu tiên resume từ bước chưa hoàn thành, dùng lại artifact VERIFIED còn hợp lệ và định tuyến issue về Skill sở hữu dependency. Dừng ở cổng duyệt. FoundationDemo là kiểm tra Remotion độc lập. Nếu yêu cầu vượt khả năng hiện tại, báo blocker và chỉ chạy mô phỏng khi người dùng yêu cầu.

## Production Coordinator R10.1

Với yêu cầu sản xuất video hoàn chỉnh thông thường, mặc định chọn AUTONOMOUS_PRODUCTION theo [hợp đồng R11.6b](../../../docs/orchestration.md#r116b--autonomous-native-production). Master dùng intake đã ghim, tự kiểm tra native preview, nhận receipt nội bộ từ Coordinator và chỉ bàn giao sau technical QA cùng Creative Parity. Áp dụng luồng này thay cho việc dừng duyệt từng Skill, trong phạm vi yêu cầu ban đầu, quyền sử dụng và các điểm dừng Owner chỉ định. Giữ human playback pending và productionReady false. Chọn DIRECTOR khi Owner hoặc SPP yêu cầu review tập trung. Chọn ENGINEERING cho debug, benchmark, kiểm thử hoặc khi cần duyệt từng bước. Truyền `--policy=DIRECTOR` hoặc `--policy=ENGINEERING` khi cần ghi rõ lựa chọn. Dùng `production:run -- plan <run-id> <script> [requests.json]` để đọc ACP và graph. Master soạn request native theo Skill, điều phối subagent có phạm vi riêng khi cần và dùng `run` với cùng run ID khi resume. Đọc PFR để xử lý blocker. Dùng `profile` để xuất ACP cho Scriptwriter.

Trong DIRECTOR, trình một Creative Review Package gồm script, storyboard, art/voice direction và các quyết định trong phạm vi. Chỉ ghi file authorization `APPROVE_AND_DELEGATE` sau khi người dùng xác nhận đúng fingerprint và quyền ủy quyền. Khi chạy, đặt file authorization sau `requests.json`. Giữ approval tạo từ policy ở vai trò DIRECTOR_DELEGATE. Nếu creative scope hoặc media đổi, trình phần thay đổi cùng fingerprint mới. Dừng tại S07 để người dùng thực hiện Human Playback Review.

Chỉ đưa Canonical Script vào S01. Creative direction của SPP được Master sử dụng khi soạn request ở các bước sau. Ghi approval trong request native chỉ khi có quyết định đúng fingerprint từ người có quyền. Với motion/editorial preview, chuẩn bị bằng quy trình native và ghim bằng chứng trong request.

Khi có lợi, Master gọi native subagent với tối đa hai task đồng thời. Nêu task ID, role, objective, input refs, dependency pins, context, vùng file cho phép, output, tiêu chí nghiệm thu và retry budget. Mỗi task dùng scratch riêng. Master kiểm tra output trước khi tích hợp và là bên duy nhất cập nhật workspace production, checkpoint hoặc approved artifact. Runtime TypeScript không tự gọi native delegation.

## R11.6c · Context gọn theo task

Dùng --compact cho plan, preview và run thường lệ. Đọc đúng mục hoặc receipt được trỏ tới khi cần điều tra, tránh nạp toàn bộ props, manifest hoặc log có dữ liệu media. Đọc lại Skill khi phạm vi thay đổi hoặc cần làm rõ contract. Tiếp tục cùng run ID và giữ các bước xác minh hiện có.

Khi thực sự cần phân công, lấy gói pin bằng production:run -- context <run-id> --task=<task-id>, rồi bổ sung đúng excerpt, nhiệm vụ và tiêu chí nghiệm thu. Chỉ giao việc sáng tạo độc lập; Master dùng CLI cho các phép tính, checksum, cache, render và QA. Giữ tối đa hai native subagent, scratch riêng từng lượt, và chỉ Master tích hợp hoặc ghi checkpoint. Báo số byte và cache đã đo, không quy đổi sang token/quota. [Hợp đồng Coordinator](../../../docs/orchestration.md#r116c--compact-coordinator-context).
## Chạy fixture trên Windows Local

Kiểm tra script `orchestrator:fixture` trong [package.json](../../../package.json). Chạy trong PowerShell tại gốc repo. Bỏ run ID để CLI cấp UUID cho một run mới.

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
npm.cmd run orchestrator:fixture
```

Để resume, dùng `npm.cmd run orchestrator:fixture -- <run-id> <scenario>` với cùng ID và kịch bản đã dùng. Nếu thiếu runtime, script hoặc quyền chạy, báo lỗi thực tế. Khi checkpoint hoặc artifact lỗi, giữ thông tin chẩn đoán và làm theo tài liệu Runtime V0.

## Báo cáo và quyền thực thi

Báo mode, lệnh đã chạy, exit code, trạng thái từng bước hoặc nhóm bước, lý do `BLOCKED` hoặc `FAILED` và đường dẫn checkpoint do CLI trả về. Nếu run có S07, đọc kết quả S07 trước khi diễn giải. `VERIFIED` trong mô phỏng xác nhận đầu ra fixture qua cổng kỹ thuật. Kết quả S07 fixture ghi `render: NOT_RUN`, `visualReview: NOT_RUN` và `productionReady: false`. Chỉ xác nhận production-ready khi QA receipt thực thi thật khớp artifact và đáp ứng các kiểm tra bắt buộc.

Chỉ gọi API trả phí, publish video hoặc commit/push khi người dùng đã cho phép thao tác cụ thể. Giữ media, cache và checkpoint ở vùng cục bộ được Git bỏ qua.

## Creative visual review · R11.2

Across production profiles, use the [creative design workflow](../../../docs/creative-visual-design.md). S02 authors the Creative Brief, S03 pins and applies it in the Visual Design Plan, and S04 pins the plan and authors motion by purpose and timing. Keep both reports and native recipes together.

Before presenting the Creative Review Package, render representative frames and open the rendered images. Record a specific observation, impact, owner and decision for each reviewed frame or region. Check typography and composition at mobile size. Default to one targeted refinement and verify the affected region on a new frame. If visual access is missing, record NOT_RUN and describe the blocker. Keep internal critique distinct from technical QA and human approval. Pin evidence in optional SPP sourceNotes metadata and verify hashes before treating it as review evidence. Preserve DIRECTOR approval and final human playback requirements.

## Visual self-critique and production intake · R11.3

Apply the [creative design workflow](../../../docs/creative-visual-design.md) through S05. Judge artistic finish, audience appeal, clarity and professional presentation from viewed frames or a short playback excerpt when motion is material. Record the exact frame or timecode, issue, viewer impact and responsible Skill. Keep these observations separate from technical QA and human acceptance. Preserve DIRECTOR delegation, approvals, cache and resume behavior.

For Vietnamese casting, prefer the available approved Ngọc Huyền (VN_F02) preset when it fits the role. Use Kokoro for English with voice and accent selected for the character and script. Preserve approved voice pins and reuse valid assets. Keep existing mixed-language speaker ownership and report pronunciation evidence at its actual level.

## Native-first creative package · R11.4b

Use the [native-first creative package contract](../../../docs/native-creative-package.md) for new bounded DIRECTOR work that needs creative handoff integrity. Author native S02–S07 recipes once. In SPP sourceNotes.nativeCreativePackage, declare stable required components, their owning Skills, exact native targets and dependencies. Use the Coordinator plan to verify the package before presenting it. Keep approved scripts exact and only resolve the approved timing slots from verified artifacts. Carry the package checksum into review evidence. Escalate missing or unsupported creative requirements rather than silently replacing them.

For a manifested package, use the Coordinator preview command and its receipt before presenting the Creative Approval fingerprint. The native preview and final picture use the same EditorialPreview renderer. Never substitute an independently authored composition. Keep rendered creative parity and human playback pending until those gates run. Existing unmanifested scopes retain their legacy behavior.

# R01.1 — Master Agent Orchestration

## DIRECTOR R10.3

Master chọn ENGINEERING cho debug và kiểm chứng theo Skill, hoặc DIRECTOR cho sản xuất theo ủy quyền. CLI mặc định ENGINEERING khi không có policy trong SPP hoặc flag. Policy tường minh trong CLI được ưu tiên. PRODUCTION chưa kích hoạt.

`production:run -- plan <run-id> <script> <requests.json> --policy=DIRECTOR` xuất Creative Review Package. Package ghim run, canonical script, direction và các request do Master soạn. Để chạy, đặt file consent sau `requests.json`, gồm `{decision:"APPROVE_AND_DELEGATE", reviewer, fingerprint}`. Master chỉ tạo file từ approval thực tế tại cổng review. Repo Local dùng trust boundary tương tự native manifests, không có chữ ký reviewer độc lập.

| Loại quyết định | Bằng chứng bắt buộc |
| --- | --- |
| Human creative approval | Người dùng xác nhận đúng package và quyền delegate. Không nhận native approval trong Director templates |
| Technical validation | Runtime và native validators. PASS không thay thế creative consent |
| Delegated creative decision | Package còn hiệu lực, request đúng phạm vi, pin hợp lệ, preview kỹ thuật nếu bắt buộc. Native compatibility field ghi DIRECTOR_DELEGATE, PFR giữ người cấp quyền và fingerprint |
| Approval reuse | Cùng task request, policy, creative direction và upstream fingerprints. S05 freeze dùng fingerprint DRAFT và native kiểm tương đương. S06 FINAL tái sử dụng media qua native cross-freeze verification, rồi ghi quyết định theo fingerprint FINAL |
| Final human playback | S07 candidate giữ trạng thái chờ. Con người duyệt đúng MP4 và QA policy qua native review contract |

Package mới cần duyệt khi script, creative request, timing hoặc pin media thay đổi. Khi có package mới hợp lệ, các task giữ nguyên request và pins có thể reuse. Review lại tập trung vào phần đổi. Hai cổng human là mục tiêu khi đầy đủ request và bằng chứng đã ghim. Preview hoặc direction chưa sẵn sàng có thể cần bổ sung và review package lại; CLI chưa tự render motion/editorial preview. Native sound-design consent riêng vẫn áp dụng nếu được yêu cầu.

## Production Coordinator R10.1

`npm.cmd run production:run -- plan <run-id> <script>` in preflight và graph. `npm.cmd run production:run -- run <run-id> <script> [requests.json]` gọi native CLI. Map `requests.json` dùng các key `s01`, `s02`, `s03`, `s04`, `s05-draft`, `s06-provisional`, `s05-freeze`, `s06-final`, `s07` và value là request native do Master soạn. Các đường dẫn tương đối trong request tính từ workspace `output/`. Coordinator ghép Canonical Script, pin artifact upstream và state theo task. Master cung cấp plan sáng tạo, mốc và preview chứng minh, receipt liên quan, cùng approval hợp lệ theo từng Skill. S05/S06 giữ quy trình alignment, freeze và finalization gốc. Có thể gửi request candidate, nhận pin trong PFR, rồi bổ sung approval và lineage theo contract native ở lượt sau.

Mỗi run dùng một khóa ghi và checkpoint có checksum. Coordinator xác minh export, Runtime artifact, checkpoint và media của task khi tái sử dụng. Request fingerprint ghim dependency đã xác minh. Request thay đổi sẽ tạo một native run riêng, bảo toàn lịch sử. Bước hợp lệ mà request và dependency không đổi được reuse. Native Runtime tiếp tục sở hữu retry budget đã lưu trong checkpoint, giới hạn ba attempts với lỗi đủ điều kiện. Coordinator không tự retry bằng run ID khác. Sau khi tiến trình bị ngắt cứng, Master cần xác minh PID đã dừng trước khi xử lý writer lock còn sót; hai tầng checkpoint được lưu riêng.

Trong ENGINEERING, dừng để cung cấp plan, approval hoặc giải quyết blocker theo PFR. S07 dừng ở REVIEW_CANDIDATE. Human Playback Review tiếp tục theo CLI native sau khi người dùng cung cấp bằng chứng. Xem policy DIRECTOR R10.3 ở trên.

Master có thể dùng native Codex subagents cho phân tích hoặc dự thảo độc lập. Mặc định tối đa hai task đồng thời, mỗi task có ID, role, mục tiêu, pin đầu vào, context riêng, vùng ghi, đầu ra, tiêu chí và retry budget. Scratch path riêng theo task. Master quyết định merge, xác minh checksum và là writer duy nhất của approved state. Repo không cần API native delegation trong TypeScript.

## Phạm vi và ranh giới quyền

**Đã chốt ở R00.3** — [Kiến trúc S01–S07](architecture.md) quy định quyền sở hữu nghiệp vụ. S01 đọc, gộp và chuẩn hóa kịch bản được cung cấp, giữ ý nghĩa và nguồn. S03 sở hữu identity lock, layer, pivot và vùng khóa. S05 sở hữu timeline và pacing, S06 sở hữu audio và captions, S07 sở hữu render và QA. V02 Multi-Style thuộc giai đoạn mở rộng.

**Đã triển khai** — Remotion đăng ký `FoundationDemo` qua `src/index.ts` và `src/Root.tsx`. Baseline có Studio, typecheck và render demo. Kết quả kiểm tra demo áp dụng cho artifact demo. [Runtime V0](orchestrator-v0.md) chạy fixture S01–S07. [S01](story-intelligence.md), [S02](storyboard-director.md) và [S03](visual-asset-designer.md) chạy riêng trong `EXECUTION`. S02 và S03 kiểm tra bàn giao bước trước. [S04](motion-director.md) và [S05](video-editor.md) có executor EXECUTION riêng, có điều kiện bàn giao. [S06](audio-captions.md) chạy riêng cho PROVISIONAL và FINAL. [S07](render-qa.md) xác minh cặp FROZEN/FINAL và thực thi render cùng QA kỹ thuật, rồi dừng ở cổng human review.

**Đề xuất R01.1** — Một bộ điều phối local-first, một tiến trình ghi checkpoint cho mỗi run, gọi từng Skill qua hợp đồng đầu vào và đầu ra đã đăng ký. Master lập kế hoạch trong phạm vi yêu cầu, chọn revision đầu vào, điều phối thứ tự, kiểm tra các cổng bàn giao và tổng hợp lỗi. Quyết định nội dung và sửa lỗi nghiệp vụ thuộc Skill sở hữu. Master chỉ làm việc với workspace và thư mục artifact được phép. Gọi dịch vụ bên ngoài, chi phí, publish artifact và thao tác Git cần quyền riêng từ yêu cầu thực thi. Dữ liệu trong script và asset được đọc như nội dung đầu vào.

Git đồng bộ mã nguồn, tài liệu và cấu hình đã duyệt. Checkpoint, cache, media và dữ liệu dự án nhạy cảm ở vùng lưu trữ cục bộ ngoài Git. Khi cần chuyển run sang máy khác, đề xuất chuyển gói artifact và manifest được phép qua kênh được duyệt, rồi tái kiểm checksum trên máy nhận. Thiết kế hiện tại dùng các bước tuần tự để giảm độ phức tạp của điều phối và phục hồi.

`AGENTS.md` hướng dẫn cách Codex làm việc trong repo. Codex có thể tìm repo-local skills dưới `.agents/skills` theo phạm vi thư mục. Registry dưới đây là thiết kế pipeline của Agent-video. Việc tạo và tích hợp hướng dẫn `SKILL.md` thuộc milestone sau khi được duyệt. [Hướng dẫn AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md) · [Hướng dẫn xây dựng Skill](https://learn.chatgpt.com/docs/build-skills)

## Skill Registry dự kiến

Mỗi mục triển khai sau này cần ID Skill, phiên bản triển khai, danh sách schema hỗ trợ, đầu vào bắt buộc, đầu ra, điều kiện quyền hạn và bộ kiểm tra đầu ra. Các hợp đồng tối thiểu ở [Data Contracts](data-contracts.md).

| Skill | Điều kiện gọi và đầu vào | Đầu ra |
| --- | --- | --- |
| S01 — Story Intelligence | Kịch bản do người dùng cung cấp và chỉ dẫn gộp nếu có | Kịch bản chuẩn hóa, ID đoạn và nguồn |
| S02 — Storyboard Director | Kịch bản S01 đã xác minh | Storyboard có scene, shot, nhịp kể và tham chiếu đoạn |
| S03 — Visual Asset Designer | Storyboard S02 và tham chiếu asset nếu có | Asset manifest có phiên bản, checksum, identity lock, layer, pivot và vùng khóa |
| S04 — Motion Director | Shot S02, asset S03 và timebase | Đặc tả rig, camera, chuyển động và keyframe trong shot |
| S05 — Video Editor | Storyboard S02, asset S03, motion S04 và mốc thoại từ S06 nếu kế hoạch có thoại | Revision timeline `DRAFT` hoặc `FROZEN` |
| S06 — Audio & Captions | S01 và S02 để lập mốc thoại sớm. Timeline S05 để căn audio và captions | Mốc thoại sớm hoặc gói audio, captions và kết quả căn chỉnh cho revision timeline cụ thể |
| S07 — Render & Quality Assurance | Timeline `FROZEN` từ S05, asset và motion đã khóa revision, gói S06 tương ứng, cấu hình xuất | Artifact, render manifest và QA receipts thực tế |

## Trình tự và cổng bàn giao

1. Chốt mục tiêu run, dữ liệu đầu vào, cấu hình, chính sách QA, quyền và revision được dùng. Nếu thiếu dữ liệu bắt buộc, đánh dấu bước liên quan `BLOCKED` và dừng các bước phụ thuộc. Tiếp tục sau khi có dữ liệu hoặc quyền cụ thể.
2. Chạy S01 → S02 → S03 → S04 theo phụ thuộc. Mỗi đầu ra phải qua kiểm tra schema, trường bắt buộc, revision, toàn vẹn tham chiếu, tính đọc được của artifact và checksum trước khi xuất bản checkpoint. Kiểm tra theo Skill gồm nguồn kịch bản, truy vết shot, thông tin asset và biên frame của motion. Xác nhận thay đổi ngữ nghĩa hoặc danh tính cần phán đoán bằng người duyệt theo chính sách run.
3. S06 có thể tạo mốc thoại từ S01/S02 trước khi S05 dựng nháp. S05 tạo `DRAFT`, S06 căn thử và báo sai lệch, S05 quyết định chỉnh pacing. Mặc định đề xuất tối đa hai lượt phản hồi trên mỗi vòng duyệt timeline. Nếu còn sai lệch sau giới hạn, chuyển `BLOCKED` để chốt cách xử lý. S05 chốt revision `FROZEN` sau khi bản nháp đạt điều kiện duyệt. S06 xác minh lại gói cuối theo đúng revision đã chốt. Khi cần sửa timing sau khi chốt, S05 mở revision nháp mới với quyết định được ghi nhận. Gói cũ và QA cũ vẫn truy vết được nhưng mất hiệu lực cho kết quả mới.
4. S07 kiểm tra revision, asset và cấu hình trước khi render. S07 kiểm tra video, audio, captions và playback thực tế theo ma trận áp dụng. Master chỉ báo production-ready khi receipt thực thi thật khớp checksum artifact và chính sách QA, mọi kiểm tra bắt buộc đạt hoặc được xác nhận không áp dụng theo chính sách, và mọi phê duyệt bắt buộc đã có.

Run từng phần có thể dừng tại đầu ra được yêu cầu. Chỉ đánh dấu `SKIPPED` cho bước ngoài mục tiêu hoặc có điều kiện không áp dụng đã ghi nhận. Nếu dự án chủ đích im lặng, mặc định đề xuất S06 vẫn bàn giao gói tường minh với chính sách audio và captions tương ứng để S07 kiểm tra.

## Trạng thái và lỗi

Các trạng thái dưới đây áp dụng cho từng bước với một tập revision đầu vào cụ thể.

| Trạng thái | Ý nghĩa và chuyển tiếp |
| --- | --- |
| `PENDING` | Bước đã được lập kế hoạch. Chuyển `RUNNING` khi đủ điều kiện, `BLOCKED` khi thiếu điều kiện cần xử lý, hoặc `SKIPPED` theo kế hoạch. |
| `RUNNING` | Đã mở một attempt. Chuyển `VERIFIED` sau validation và ghi checkpoint, `FAILED` nếu attempt lỗi, `BLOCKED` nếu cần quyết định hoặc quyền bên ngoài. |
| `BLOCKED` | Thiếu dữ liệu, quyền, phê duyệt hoặc đã hết giới hạn phản hồi. Ghi điều kiện để tiếp tục. Về `PENDING` sau khi điều kiện được giải quyết và đầu vào được kiểm tra lại. |
| `FAILED` | Attempt thất bại hoặc bị gián đoạn. Chỉ về `PENDING` khi được phép retry hoặc có kế hoạch chạy lại sau khi xử lý lỗi. |
| `VERIFIED` | Đầu ra đã qua cổng kiểm tra của bước và có checkpoint. Khi mất hiệu lực, tạo bản ghi `PENDING` mới cho lần chạy mới và giữ lịch sử cũ. |
| `SKIPPED` | Có lý do và quy tắc áp dụng được ghi nhận. Nếu phạm vi đổi, lập lại kế hoạch cho bước. |

**Retry đề xuất** — Tối đa ba attempt mỗi bước cho cùng fingerprint, tính cả lần đầu và giữ bộ đếm qua resume. Chỉ tự retry lỗi tạm thời đã phân loại và thao tác có thể lặp an toàn. Mặc định chờ 2 giây rồi 8 giây, có timeout hữu hạn cấu hình theo Skill. Lỗi schema, tham chiếu sai và checksum không khớp cần chẩn đoán trước khi chạy lại. Khi thiếu quyền hoặc dữ liệu, dừng để giải quyết điều kiện thay vì tiêu hao retry. Nếu đã thực hiện thao tác có side effect nhưng kết quả chưa rõ, đối chiếu ID thao tác trước khi chạy lại. Hết attempt thì giữ `FAILED` và chặn các bước phụ thuộc.

## Checkpoint, resume và cache

- Checkpoint ghi run ID, bước, mode, attempt và bộ đếm, trạng thái, fingerprint đầu vào, phiên bản Skill và schema, output refs, kết quả validation và lý do dừng. Ghi attempt trước khi gọi Skill. Ghi artifact vào vùng tạm, kiểm tra rồi xuất bản manifest và checkpoint `VERIFIED` bằng phép thay thế nguyên tử trong cùng volume. Chỉ một tiến trình ghi mỗi run.
- Khi resume, đọc checkpoint đã xuất bản và kiểm lại revision, fingerprint và checksum. Đối soát attempt `RUNNING` từ tiến trình cũ trước khi đánh dấu gián đoạn và tính retry. Artifact chưa có checkpoint hợp lệ chưa đủ điều kiện để bàn giao. Tiếp tục từ bước cần chạy sớm nhất theo phụ thuộc.
- Chỉ reuse output `VERIFIED` cùng mode và fingerprint. Fingerprint gồm revision và hash đầu vào, phiên bản Skill và schema, cấu hình ảnh hưởng đầu ra, override, công cụ liên quan và chính sách validation. Với bước không tất định, reuse artifact đã xác minh theo fingerprint thay vì giả định chạy lại sẽ tạo đúng cùng byte. Với S07, reuse QA receipt chỉ khi checksum artifact, chính sách và môi trường kiểm tra đáp ứng cùng điều kiện.
- Invalidate theo phụ thuộc thực tế đã ghi trong provenance. Dùng [quy tắc invalidation](data-contracts.md#invalidation) để xác định bước cần chạy lại. Giữ output cũ để truy vết và chặn việc dùng nhầm revision cũ cho run mới.

## Chế độ và điều kiện dừng

| Mode | Bằng chứng được phép ghi nhận |
| --- | --- |
| `DESIGN` | Kiểm tra tài liệu và tính nhất quán hợp đồng. Không tạo trạng thái thực thi của Skill. |
| `SIMULATION` | Fixture và kết quả mô phỏng có nhãn, chỉ xác minh luồng mô phỏng. Tách checkpoint và cache khỏi thực thi thật. |
| `EXECUTION` | Kết quả lệnh hoặc công cụ đã chạy, artifact thực, validation và QA receipts gắn với revision và checksum. |

Dừng run tại lỗi nghiêm trọng về toàn vẹn, quyền hoặc xung đột revision. Báo cáo bước, lỗi, đầu vào liên quan và điều kiện resume. Mốc R01.1 chỉ xác minh thiết kế.

## Mặc định chờ duyệt

- Chạy tuần tự với checkpoint tệp cục bộ và một tiến trình ghi để giảm tranh chấp. Cần duyệt vị trí lưu, thời hạn giữ và quy trình chuyển checkpoint giữa máy.
- Ba attempt, chờ 2 và 8 giây, tối đa hai lượt phản hồi dựng và audio cho một vòng duyệt. Cần xác nhận timeout theo Skill, trường hợp được retry và người duyệt khi vượt giới hạn.
- Mặc định đề xuất người dùng duyệt lần freeze của timeline baseline. Cần chốt điều kiện phân quyền, các cổng cần duyệt thủ công và tiêu chí QA trong [Data Contracts](data-contracts.md).

## Director preflight R10.8

Xem [Director E2E và cổng production](director-r108.md) để lập đề xuất từ script, kiểm creative approval, xác minh lifecycle S05–S06 và phục hồi theo task.

## R11.6b · Autonomous native production

Use AUTONOMOUS_PRODUCTION for an ordinary Owner request for a complete video. ENGINEERING and DIRECTOR remain explicitly selectable. Review-only work and single-stage work retain their requested stopping point. The Master authors the bounded native recipes from the requested script and uses the same Coordinator and native executors.

1. Record an AUTONOMOUS-INTAKE-1.0 JSON with runId, scriptSha256, ownerRequestSha256 (hash of the actual request), explicit usage (NONCOMMERCIAL or COMMERCIAL), optional channel (Biettuot or English) and verified rights entries. Inferred channel is based on contentProfile; ambiguous profiles require an explicit channel. Asset attestations contain sha256, source, license, usage and evidence. Commercial voice attestations contain voiceId, usage and evidence. Master verifies the evidence before recording an attestation. Custom voices still require noncommercial use in both intake and voice plan.
2. Author the SPP native creative package and bounded scope. Use Early Voice with explicit casting for required narration. Omit optional music that lacks a verified eligible asset. Prepare one native preview with required component coverage.
3. Inspect representative frames and motion. In a self-review JSON, record previewReceiptSha256 and observations with shot, frame (global frame), observation and decision ACCEPT for the reviewed shots. This is system evidence. Use the existing renderer and mandatory technical preview gates.
4. Run the Coordinator authorize command to emit a native internal authorization receipt. Use the same run ID and exact script, scope, intake, native preview locator and self-review file for run. The receipt binds those inputs without a separate Owner fingerprint confirmation or human acceptance.
5. Resume the same request when inputs are unchanged. If recovery modifies approved recipe or media, rebuild affected evidence and issue a matching internal receipt only within original scope. Runtime handles its bounded transient retry budget. Revalidate parity before local delivery. Escalate rights, material script changes, missing permissions/inputs, or mandatory QA failure beyond bounded recovery.

CLI commands use the existing production:run entry point. Supply --scope and --intake for preview. Supply --scope, --intake, --preview-receipt and --self-review for authorize and run. The run positionals are run ID, SPP, requests JSON (use {} for no late bindings) and authorization receipt JSON. Save the output of authorize as the receipt, using the direct Node CLI or npm silent mode for plain JSON.

Final output remains REVIEW_CANDIDATE with humanPlaybackApproved false and productionReady false. Deliver a checksum-verified MP4 to output/Kho Video/<channel>/<runId>.mp4 after native technical QA and complete rendered parity. An identical destination is idempotent; a conflicting destination blocks. Work files and evidence stay under the existing native locations. No external publication is performed.

## R11.6c · Compact Coordinator context

For routine Master calls, append --compact to plan, preview or run. The switch only changes console presentation. plan retains policy, readiness, graph and creative fingerprint. preview retains the locator, digest and fingerprint. run returns status, blockers, parity, delivery, cache count and links. The verified checkpoints, full PFR, decisions and QA remain unchanged on disk. Omit the switch if exact review evidence must be presented to a human.

Use production:run -- context <run-id> --task=<task-id> to obtain a small task packet from the current checkpoint. It verifies only the task's direct upstream artifacts and their native handoff gates. The result is a read-only snapshot, not authorization or proof that the current request is fresh. Regular run still verifies the current authorization and dependencies before reuse. Master adds only the selected authored excerpt or creative assignment. Give each delegated invocation a separate directory below the suggested scratch path. Keep the existing concurrency limit and Master-only state updates.

Before searching generated output, select the case, task and named evidence file. Avoid grepping raw render props or media assets, or copying whole manifests into a task prompt. Use CLI diagnostics for checksums, timing, files, technical QA and render work. Delegate only independent creative work that benefits from separate interpretation.

context-metrics.json records UTF-8 JSON bytes (including newline), direct Coordinator child calls and captured child output bytes, checkpoint hits and local runtime. These do not include subprocess descendants, Codex transport, tokenization or billing. External tool calls, global subagent invocations, tokens and quota remain NOT_MEASURED without reliable telemetry.

## R11.6e · Local S06 audio resources

Use production:run -- resources <catalog.json> <NONCOMMERCIAL|COMMERCIAL> <content-profile> <mood> before authoring the bounded native scope. LOCAL-AUDIO-1.0 entries contain id, role (MUSIC or SFX), file and SHA-256, source, license, usage, attribution, profiles, moods, and evidence {file, sha256}. Locators are local and relative to output. Master verifies actual rights before putting a record in the catalog; matching hashes verify recorded provenance and media identity.

The command returns a mood/profile-matched music candidate and matching SFX. It checks files and rights evidence and returns existing IMPORTED asset and intake rights records. Master binds only chosen cues, retains attribution and existing S06 authorization, and uses narration-only when eligible music is missing and music is optional. A required asset without verified rights remains blocked. This is an intake helper, with no download, synthesis, upload, publication or automatic cue approval.

# AI Usage Log — GOM NẮNG

Nhật ký phục vụ yêu cầu cuối kỳ (DOC-03), ghi những phần AI hỗ trợ đáng kể trong lập trình, kiểm tra và tài liệu. Phần A tóm tắt theo module, phần B ghi từng đợt việc theo thời gian; không ghi mọi prompt hay toàn bộ hội thoại.

**Cách đọc:** mỗi mục có cùng 7 trường. `AI Tool` là công cụ đã dùng; `Prompt key` tóm lược yêu cầu quan trọng, không phải transcript nguyên văn; `AI Output` là phần AI sinh hoặc sửa; `Verification` là cách đã kiểm, phân biệt kiểm source, kiểm tự động và chạy thật; `Modifications` là chỗ người hoặc AI phải sửa lại, gồm các **trường hợp AI chưa đủ tốt**; `Human review` là xác nhận của thành viên. "Entry gốc không ghi" nghĩa là mục lúc viết không có trường đó, không tự điền thêm.

**Quy ước:** chỉ thêm mục mới, không sửa nội dung mục cũ. Ngày 27/10/2026 nhật ký được sắp lại theo thời gian và thống nhất tên trường (xem mục 42); liên kết tới tài liệu đã gỡ được trỏ sang tài liệu thay thế.

## Trường hợp AI chưa đủ tốt

| # | Mục | Tóm tắt |
| :-- | :-- | :-- |
| #1 | 3 | Luồng cho điều phối tự cam kết mà không có người độc lập xác nhận, dự án bị kẹt |
| #2 | 5 | Bộ lọc redirect còn nhận đường dẫn `/.//host` |
| #3 | 6 | Mở DB thiếu tạo thư mục cha; test lock dùng `spawnSync` chặn event loop |
| #4 | 12 | Chỉ bật JSON mode, `qwen3:4b` chép lại hồ sơ đầu vào, phải hỏi lại 1,42 lần mỗi ca |
| #5 | 12 | Proxy Next.js cắt request sau 30 giây |
| #6 | 12 | Prompt v3 do AI đề xuất làm eval giảm còn 13/20 |
| #7 | 13 | Gọi `DELETE` qua client HTTP mà kiểu phương thức không cho phép |
| #8 | 14 | Hai effect đọc/ghi URL xoá bộ lọc của link chia sẻ |
| #9 | 14 | Effect đồng bộ trang kéo người dùng về trang 1 |
| #10 | 15 | Hộp thoại ghi chi tràn ngang ở 375 px |
| #11 | 15 | Test API đọc `Response.json()` không khai kiểu, typecheck lỗi |
| #12 | 17 | Dò số điện thoại bằng mẫu `0` + 9 chữ số khớp nhầm id người dùng mẫu |
| #13 | 30 | Log US-8 bản đầu chỉ in console, thiếu token và chi phí |
| #14 | 30 | `NativeSelect` sinh từ shadcn thấp hơn ô nhập cạnh nó |
| #15 | 31 | Script human review dừng 4 lần do chọn sai phần tử, chụp ảnh lúc trang đang tải |
| #16 | 34 | Vercel build lỗi; AI đoán sai nguyên nhân cho tới khi có log Vercel |
| #17 | 41 | Đặt `signals` trước `verdict` trong schema làm eval tụt còn 12/20 |
| #18 | 42 | Mục 35–39 (Codex) trỏ tới 3 file chưa từng được tạo; sau khi xoá tài liệu còn 97 liên kết hỏng |

## Phần A — Tổng hợp theo module

Tóm tắt các module có AI hỗ trợ đáng kể từ đầu dự án tới 25/10/2026, không ghi ngày cụ thể.

### 1. Authentication Module

- **AI Tool:** Claude Code, Codex.
- **Task:** Xây dựng/rà soát password/JWT, triển khai US-1 theo quyết định nhóm: Google user, role user/admin/verifier, admin tạo verifier với mật khẩu dùng ngay, verifier tự đổi khi muốn.
- **Prompt key:** `Khảo sát US-1, chốt role và xác minh danh tính riêng, lập kế hoạch có phản biện rồi triển khai trên DB test local.`
- **AI Output:** Auth session/revocation/Google state-PKCE-nonce, admin provisioning, optional password change, migration bảo toàn dữ liệu, frontend và kiểm thử. Source: [auth](be/src/modules/auth), [admin](be/src/modules/admin), [schema](be/src/infrastructure/database/schema.ts), [US-1 guide](README.md).
- **Verification:** [US-1 local và Supabase evidence](docs/evidence/us1-verification.md) phân biệt HTTP/DB/JOSE, frontend session races, browser provider giả và giới hạn Google thật. Smoke cô lập cũ ở [verification](docs/evidence/verification.md) được giữ như bằng chứng nền.
- **Modifications:** Dùng role thay isVerifier; đổi verified thành identityVerified; chặn self-escalation, Google/dev-login đặc quyền. Giữ quyền theo dự án/BR-002, sửa 401/5xx boundary và che log nhạy cảm. Test fixtures RAG được cập nhật contract async, không đổi pipeline hoặc coi vector giả là đánh giá chất lượng AI.
- **Human review:** An/Khanh cần tự đọc, chạy Google thật và giải thích source; kiểm tự động không thay xác nhận con người.

### 2. Project and Shared Domain Module

- **AI Tool:** Claude Code, Codex.
- **Task:** Hỗ trợ form dự án, validation, tách quyền và checklist xác minh dùng chung FE/BE.
- **Prompt key:** `Tạo luồng dự án có nhu cầu định lượng; kiểm người phụ trách tài chính khác điều phối và tách các quy tắc dùng chung giữa frontend và backend.`
- **AI Output:** Form, service/repository, schema Zod và pure rules ở [validate-project.ts](packages/domain/src/validate-project.ts), [rules.ts](packages/domain/src/rules.ts), [projects.service.ts](be/src/modules/projects/projects.service.ts), [ProjectForm.tsx](fe/src/presentation/modules/projects/components/ProjectForm.tsx).
- **Verification:** Domain suite đạt 41/41, gồm dữ liệu sai, BR-002/BR-003, quyền sửa/duyệt và trạng thái. Đối chiếu backend lấy actor từ JWT và ghi project/needs/audit trong transaction; kiểm source này không thay cho runtime DB.
- **Modifications:** Chuẩn hóa validation và quyền trong shared domain, backend vẫn kiểm lại; giữ lỗi schema 400 riêng lỗi nghiệp vụ 422. Checklist [assess.ts](packages/domain/src/assess.ts) là rules/Jaccard, chưa phải structured output từ LLM.
- **Human review:** Entry gốc không ghi.

### 3. Contribution and Project Lifecycle Module

- **AI Tool:** Claude Code.
- **Task:** Hỗ trợ cam kết, bàn giao/xác nhận và kết thúc/hủy dự án có tách quyền.
- **Prompt key:** `Hoàn thiện luồng đóng góp và vòng đời dự án; chặn vượt nhu cầu, tự xác nhận và các trường hợp làm dự án không thể chốt.`
- **AI Output:** Luồng contribution, lifecycle rules, khóa dữ liệu và audit tại [contributions.service.ts](be/src/modules/contributions/contributions.service.ts), [contributions.repository.ts](be/src/modules/contributions/contributions.repository.ts), [rules.ts](packages/domain/src/rules.ts).
- **Verification:** Domain tests kiểm vượt nhu cầu, tự xác nhận, hủy và chốt sổ; suite 41/41 đạt. Repository có khóa theo source, chưa có phép thử tải đồng thời trong lần kiểm này.
- **Modifications:** **Trường hợp AI chưa đủ tốt #1:** luồng cho điều phối tự cam kết khoản mà không có người độc lập xác nhận khiến dự án kẹt. Sau review bổ sung `SELF_PLEDGE`; test `người điều phối chỉ tự cam kết khi có người thứ hai xác nhận được` kiểm trực tiếp lỗi này. Bổ sung khóa dự án khi thay đổi trạng thái và giữ audit từng thay đổi.
- **Human review:** Entry gốc không ghi.

### 4. Transparency and Dashboard Module

- **AI Tool:** Claude Code.
- **Task:** Hỗ trợ sổ thu chi có duyệt, bảng cập nhật và dashboard công việc theo vai.
- **Prompt key:** `Xây dựng sổ thu chi minh bạch: người giữ quỹ ghi chi, người khác duyệt, không chi vượt số dư; hiện việc cần làm theo từng vai.`
- **AI Output:** [transparency.service.ts](be/src/modules/transparency/transparency.service.ts), [dashboard.service.ts](be/src/modules/dashboard/dashboard.service.ts), [dashboard.ts](packages/domain/src/dashboard.ts), UI ledger và dashboard cá nhân.
- **Verification:** Domain tests đạt cho số dư, khoản chờ duyệt, cấm tự duyệt và công việc theo vai. Có ca API cho thu chi/profile trong [api.test.ts](be/tests/integration/api.test.ts), nhưng chưa chạy lại toàn file trong lần kiểm này.
- **Modifications:** Số dư và công việc được suy ra từ dữ liệu/rules thay vì lưu bản sao; khoản chi chờ duyệt giữ chỗ. Dashboard cá nhân và link hóa đơn không được trình bày như admin AI analytics hoặc upload đã hoàn tất.
- **Human review:** Entry gốc không ghi.

### 5. Frontend and Session Integration Module

- **AI Tool:** Claude Code, Codex.
- **Task:** Hỗ trợ giao diện Next.js, form, UI states, HTTP adapter và session.
- **Prompt key:** `Nối frontend với backend thật, giữ form khi request lỗi, cập nhật session đúng khi đổi tài khoản và bảo đảm giao diện dùng được trên màn hình nhỏ.`
- **AI Output:** UI trong presentation, adapter tại [libs/api](fe/src/libs/api), [SessionProvider.tsx](fe/src/presentation/providers/SessionProvider.tsx) và [redirect.ts](fe/src/libs/utils/redirect.ts).
- **Verification:** Frontend suite đạt 15/15, gồm mock flow, lỗi validation/quyền và redirect. Đây là test logic/mock, chưa phải kiểm lại browser/mobile thật.
- **Modifications:** Sửa session sau hydration và giữ dữ liệu form khi lỗi. **Trường hợp AI chưa đủ tốt #2:** bộ lọc redirect còn nhận đường dẫn dạng `/.//host`; sửa `safeNext` và thêm ca trong [redirect.test.ts](fe/tests/redirect.test.ts). Test hiện kiểm cả URL ngoài, protocol-relative và đường dẫn có ký tự bất thường.
- **Human review:** Entry gốc không ghi.

### 6. Database and Persistence Module

- **AI Tool:** Claude Code, Codex.
- **Task:** Hỗ trợ driver PostgreSQL/PGlite, persistence, transaction và khóa tránh mở trùng DB.
- **Prompt key:** `Giữ dữ liệu bền vững, xử lý lỗi khởi động PGlite và ngăn backend/SQL CLI cùng mở một thư mục dữ liệu.`
- **AI Output:** [client.ts](be/src/infrastructure/database/client.ts), [pglite.ts](be/src/infrastructure/database/pglite.ts), schema/migrations và test lock.
- **Verification:** [database-lock.test.ts](be/tests/integration/database-lock.test.ts) đạt khi chạy cùng nhóm backend checks; test dùng thư mục tạm, kiểm tiến trình thứ hai bị chặn và mở lại sau đóng. Không chạm dữ liệu thật.
- **Modifications:** **Trường hợp AI chưa đủ tốt #3:** code mở DB thiếu tạo thư mục cha, test tạm bỏ sót nhưng chạy server mới lỗi; bổ sung tạo thư mục trong luồng mở DB. Test lock từng dùng `spawnSync` gây chặn event loop và khóa không được làm mới; đổi thành spawn bất đồng bộ. Giữ constraints/audit khi thao tác dữ liệu.
- **Human review:** Entry gốc không ghi.

### 7. RAG Chatbot Module

- **AI Tool:** Codex.
- **Task:** Hỗ trợ chatbot hỏi dữ liệu ứng dụng, semantic retrieval bằng Ollama/pgvector và trả nguồn.
- **Prompt key:** `Tạo chatbot trả lời từ dữ liệu dự án công khai bằng chunking, embeddings và vector search; có trích dẫn và nói chưa đủ thông tin khi thiếu nguồn.`
- **AI Output:** [chat.retrieval.ts](be/src/modules/chat/chat.retrieval.ts), [chat.embedding.ts](be/src/modules/chat/chat.embedding.ts), [chat.service.ts](be/src/modules/chat/chat.service.ts), adapter model và [ChatWidget.tsx](fe/src/presentation/modules/chat/ChatWidget.tsx).
- **Verification:** Adapter Ollama/Gemini dùng mock fetch, không chứng minh provider thật hoặc chất lượng câu trả lời. Retrieval tests đã cập nhật contract async và chạy với fixture vectors/PGlite; không đổi pipeline. Chưa có eval ≥20 ca trước/sau cải tiến; xem kết quả checks mới ở [US-1 local và Supabase evidence](docs/evidence/us1-verification.md).
- **Modifications:** Thay retrieval theo từ bằng semantic retrieval; đồng bộ chunk theo hash/model, loại nguồn không còn công khai và kiểm kích thước vector/citation. Rà soát để không coi citation đúng số là chứng minh câu trả lời đúng; giữ lịch sử chat tách khỏi nguồn chứng cứ. Lời chào/liệt kê theo quy tắc không tính là lần LLM trả lời.
- **Human review:** Entry gốc không ghi.

### 8. Deployment and Configuration Module

- **AI Tool:** Claude Code, Codex.
- **Task:** Hỗ trợ Docker, rewrite FE–BE, cấu hình môi trường và chẩn đoán DB/model khi demo.
- **Prompt key:** `Đóng gói frontend/backend/database, cấu hình biến môi trường đúng và kiểm tra luồng từ trình duyệt tới database và model.`
- **AI Output:** [Compose](docker-compose.yml), [BE Dockerfile](be/Dockerfile), [FE Dockerfile](fe/Dockerfile), [Next config](fe/next.config.mjs), [deployment guide](docs/deployment.md).
- **Verification:** Rà config xác định container cần pgvector và endpoint embeddings reachable; `/health` chỉ kiểm DB. Chưa chạy lại Docker, hosting hoặc model thật để xác nhận bản nộp.
- **Modifications:** Đồng bộ hướng dẫn với be/fe/workspaces, loại chỉ dẫn bật dev-login trên hosting công khai; ghi rõ thiếu DATABASE_URL có thể làm backend dùng PGlite, Gemini vẫn cần Ollama embeddings. Không tự ghi deploy đã đạt chỉ vì có Dockerfile.
- **Human review:** Entry gốc không ghi.

### 9. Final Project Documentation

- **AI Tool:** Codex.
- **Task:** Hỗ trợ đối chiếu đề, truy vết yêu cầu và tổ chức tài liệu cuối kỳ.
- **Prompt key:** `Đối chiếu yêu cầu cuối kỳ với code, đồng bộ tài liệu và chỉ ghi các lần AI hỗ trợ quan trọng cùng phần kiểm tra/chỉnh sửa.`
- **AI Output:** [requirements](docs/requirements.md), [traceability](docs/traceability.md), [architecture](docs/architecture.md), [AI design](docs/ai-design.md), [ADR](docs/adr/README.md), backlog và nhật ký này.
- **Verification:** Đối chiếu 10 stories có phân công BE/FE, 3 ADR và API contract với source routes; kiểm local links/anchors và Markdown. Những kết quả ứng dụng được phân biệt với kiểm tài liệu ở [verification](docs/evidence/verification.md).
- **Modifications:** Tổ chức theo sản phẩm/module, giữ 9 US nhóm chọn và tách Real-time thành US-10 bắt buộc, mỗi US có phần BE của An và FE của Khanh, chọn lọc prompt quan trọng; bỏ nhật ký hội thoại và thông tin không phục vụ bản nộp. Các module đóng góp/vòng đời/thu chi vẫn ghi nhận việc AI đã hỗ trợ, dù không còn là US riêng. Giữ riêng phần đã có/chưa có; năng lực AI thứ hai vẫn chưa chốt. OAuth2/admin có source và local checks theo US-1, chưa chứng minh Google thật; streaming, upload và analytics vẫn chưa hiện thực.
- **Human review:** Entry gốc không ghi.

## Phần B — Nhật ký theo thời gian

Mỗi mục ứng với một đợt việc có thay đổi đáng kể, xếp theo ngày.

### 10. US-1 đăng nhập Google, vai và human review — 25/10/2026

- **AI Tool:** Codex.
- **Task:** Hoàn thiện US-1 trên local/Supabase, gộp bằng chứng và rà soát kết quả human review do người dùng ghi.
- **Prompt key:** `Triển khai US-1, cập nhật Supabase trực tiếp, gộp hai file bằng chứng và kiểm tra các ca human review đã điền.`
- **AI Output:** Auth Google/session/role, admin cấp verifier, đổi mật khẩu tự nguyện, migrations 0010–0011 và [bằng chứng US-1](docs/evidence/us1-verification.md) có bảng H1–H8.
- **Verification:** 130 tests, typecheck/build và E2E 5/5 đạt trên môi trường test; Supabase đã áp migration và đối chiếu dữ liệu. Người dùng ghi nhận Google thật đăng nhập với role user, admin tạo verifier, verifier đăng nhập, thông báo lỗi đổi mật khẩu và từ chối quyền ở một số ca. H2 chưa ghi kết quả liên kết tài khoản user cũ, H3 còn trống; H1/H5–H8 còn thiếu kết quả của một số bước. E2E Google dùng provider giả.
- **Modifications:** Gộp bằng chứng local và Supabase vào một file, thêm mẫu human review và ghi rõ các kết quả còn thiếu. Không tự chuyển US-1 sang trạng thái đã nghiệm thu.
- **Human review:** Mới có ghi nhận thao tác một phần trong [bảng H1–H8](docs/evidence/us1-verification.md); chưa có tên/ngày, kết luận và xác nhận đọc/giải thích source của An/Khanh.

### 11. US-7 tái cấu trúc RAG — 25/10/2026

- **AI Tool:** Codex.
- **Task:** US-7 tái cấu trúc RAG
- **Prompt key:** `Đổi cấu trúc, hàm và luồng gọi RAG theo AI_assistant_chatbot_rag; giữ pgvector và tiếp tục tự đồng bộ trước khi hỏi.`
- **AI Output:** `answerQuestion` điều phối helper `selectHistory`, `buildRetrievalQuestion`, `buildMessages`, `citationWarnings`; tách config/prompt, controller và repository SQL. Giữ provider/API/DB schema, chunk IDs và thuật toán 800/120 ký tự; query pgvector kiểm public status trước LIMIT. Không copy Lumen Section 11, index JSON, debug payload hoặc cách chỉ cảnh báo citation sai.
- **Verification:** Unit/helper, PGlite index/retrieval, HTTP và browser/proxy fixture; kết quả cụ thể tại [RAG evidence](docs/evidence/rag-refactor-verification.md). Các kiểm tra tự động không chứng minh chất lượng model thật hoặc human acceptance.
- **Modifications:** History chỉ làm ngữ cảnh, không làm chứng cứ; ghép câu hỏi cũ có thể nhiễu khi đổi chủ đề/ngoài phạm vi. Chưa thực hiện bộ eval ≥20 ca trước/sau, guardrails đầy đủ, promptVersion, telemetry hay streaming. Đây là bước nền trước US-7.
- **Human review:** Entry gốc không ghi.

### 12. US-8 người gác cổng bằng Structured output — 25/10/2026

- **AI Tool:** Claude Code.
- **Task:** Chốt capability AI thứ hai là Structured output và làm US-8 cả BE lẫn FE (phân công Khanh): người xác minh nhờ AI soát hồ sơ chờ duyệt, có eval 20 ca trước/sau.
- **Prompt key:** `Làm năng lực AI thứ hai cho người xác minh: LLM trả JSON theo schema, app gộp với quy tắc; mỗi US xong thì kiểm tra, ghi evidence, lên kịch bản human review và bổ sung AI_USAGE, không sửa lịch sử.`
- **AI Output:** [verification.ai.ts](be/src/modules/verification/verification.ai.ts), endpoint `POST /api/projects/:id/ai-assessment`, [prompts v1–v3](be/src/modules/verification/prompts), `mergeAiAssessment` trong [assess.ts](packages/domain/src/assess.ts), [AssessmentPanel](fe/src/presentation/modules/verification/components/AssessmentPanel.tsx), [eval runner](be/scripts/eval-assessment.ts) và [20 ca](be/evals/assessment/cases.json), [Thiết kế Structured assessment](docs/adr/004-structured-assessment.md), [bằng chứng US-8](docs/evidence/us8-verification.md).
- **Verification:** 139 tests (45 domain, 70 backend, 24 frontend), typecheck, build và E2E 6/6 đạt; E2E dùng model giả. Tạm bỏ luật gắn cờ hoặc lần hỏi lại thì test đỏ. Eval `qwen3:4b` từ 13/20 lên 15/20, latency trung bình từ 29,1 xuống 11,4 giây. Chạy thật trên app một lần: 1 lần gọi, 16 giây. Gemini chưa kiểm được vì Google trả 503 lúc kiểm.
- **Modifications:** **Trường hợp AI chưa đủ tốt #4:** bản đầu chỉ bật JSON mode; eval thật cho thấy model chép lại hồ sơ đầu vào và phải hỏi lại trung bình 1,42 lần mỗi ca. Đã đổi sang gửi JSON Schema sinh từ Zod, không còn phải hỏi lại. **Trường hợp #5:** proxy Next.js cắt request sau 30 giây trong khi model chạy hơn một phút, gây lỗi kết nối; đã nâng `proxyTimeout` lên 150 giây. **Trường hợp #6:** prompt v3 do AI đề xuất làm điểm giảm còn 13/20, nên không dùng và giữ v2. Model nhỏ vẫn chỉ bắt 1/6 ca nguy hiểm; giới hạn này ghi rõ trong bằng chứng.
- **Human review:** Chờ người kiểm điền bảng H1–H10 trong [bằng chứng US-8](docs/evidence/us8-verification.md#3-human-review); chưa có tên, ngày và xác nhận đọc source của An/Khanh.

### 13. US-2 xoá dự án (Q-03) — 25/10/2026

- **AI Tool:** Claude Code.
- **Task:** Hoàn thiện CRUD của US-2 bằng chức năng xoá dự án, chốt Q-03 và giữ hồi quy tạo/xem/sửa.
- **Prompt key:** `Làm tiếp US được phân công: bổ sung xoá dự án theo chính sách phù hợp, có xác nhận, bảo vệ dữ liệu liên quan và sổ ghi vết; kiểm tra, ghi evidence, kịch bản human review, bổ sung AI_USAGE.`
- **AI Output:** `canDeleteProject` trong [rules.ts](packages/domain/src/rules.ts), `DELETE /api/projects/:id` và `deleteProject` trong [projects.service.ts](be/src/modules/projects/projects.service.ts), migration [0012](be/drizzle/0015_khanh_us2_us5_us8.sql), lọc ở [projects.repository.ts](be/src/modules/projects/projects.repository.ts) và [dashboard.repository.ts](be/src/modules/dashboard/dashboard.repository.ts), hộp thoại xoá trong [DraftPanel](fe/src/presentation/modules/projects/components/DraftPanel.tsx), [Quyết định xóa mềm](docs/adr/005-project-soft-delete.md), [bằng chứng US-2](docs/evidence/us2-verification.md).
- **Verification:** 142 tests (46 domain, 71 backend, 25 frontend), typecheck, build và E2E 7/7 đạt. Tạm bỏ từng điều kiện lọc dự án đã xoá thì test API đỏ. Chạy thật trên app: xoá bản nháp thử, về Việc của tôi, link cũ trả 404.
- **Modifications:** AI đề xuất xoá mềm sau khi đọc schema: sổ ghi vết có trigger chỉ ghi thêm và khoá ngoại tới dự án, nên xoá cứng không làm được. Giới hạn chỉ bản nháp để dự án đã công khai vẫn dùng Huỷ và giữ lịch sử cho người góp. **Trường hợp AI chưa đủ tốt #7:** bản đầu gọi `DELETE` qua client HTTP mà kiểu phương thức chỉ cho GET/POST/PUT; E2E vẫn qua nhưng typecheck báo lỗi, đã bổ sung `DELETE` vào kiểu. Câu chữ kịch bản human review được đối chiếu lại với form thật: danh sách người giữ tiền chỉ có thành viên đã xác minh.
- **Human review:** Chờ người kiểm điền bảng H1–H8 trong [bằng chứng US-2](docs/evidence/us2-verification.md#3-human-review).

### 14. US-3 tìm, lọc, sắp xếp, phân trang — 25/10/2026

- **AI Tool:** Claude Code.
- **Task:** Chuyển tìm, lọc, sắp xếp của danh sách công khai lên máy chủ, thêm phân trang có tổng số và giữ điều kiện trên URL.
- **Prompt key:** `Làm US-3: contract query/page/total, validate query, lọc/sắp xếp/phân trang ở máy chủ, FE có nút trang và URL state; kiểm tra, ghi evidence, kịch bản human review, bổ sung AI_USAGE.`
- **AI Output:** `queryProjects`, `catalogStats`, `fold` trong [catalog.ts](packages/domain/src/catalog.ts); `listQuery` trong [projects.schema.ts](be/src/modules/projects/projects.schema.ts) và `validateQuery`; [ProjectListPage](fe/src/presentation/modules/projects/pages/ProjectListPage.tsx) có tìm trễ 300 ms, nút trang, giữ kết quả cũ khi đang tải; [bằng chứng US-3](docs/evidence/us3-verification.md).
- **Verification:** 149 tests (51 domain, 72 backend, 26 frontend), typecheck, build và E2E 8/8 đạt. Chạy thật với 19 dự án công khai: 3 trang 9 + 9 + 1 không trùng, link `?page=99` về trang cuối, quay lại từ trang dự án giữ trang và bộ lọc.
- **Modifications:** **Trường hợp AI chưa đủ tốt #8:** bản đầu của trang danh sách đọc URL và ghi URL trong hai effect; khi React dev chạy effect hai lần, link chia sẻ bị xoá bộ lọc. Lỗi này có từ trang cũ và chỉ lộ ra khi kiểm trên trình duyệt; đã thêm điều kiện "đã đọc URL" và một E2E giữ lỗi không quay lại. **Trường hợp #9:** effect đồng bộ số trang kéo người dùng về trang 1 mỗi lần bấm "Trang sau"; đã sửa để chỉ chạy khi có dữ liệu mới. "Mới đăng" trước đây so ngày bắt đầu, nay so ngày tạo. Logic lọc dùng chung trong `packages/domain` để backend và bản chạy thử trả cùng kết quả.
- **Human review:** Chờ người kiểm điền bảng H1–H8 trong [bằng chứng US-3](docs/evidence/us3-verification.md#3-human-review).

### 15. US-5 tải chứng từ (Q-04) — 25/10/2026

- **AI Tool:** Claude Code.
- **Task:** Thay ô dán link hoá đơn bằng upload chứng từ thật, chốt Q-04 (lưu ở đâu, loại/kích thước, ai tải, ai xem).
- **Prompt key:** `Làm US-5: upload file thật, lưu metadata, gắn vào nghiệp vụ, kiểm quyền/loại/kích thước, người ngoài không mở được file riêng; kiểm tra, ghi evidence, kịch bản human review, bổ sung AI_USAGE.`
- **AI Output:** [files.ts](packages/domain/src/files.ts) (nhận loại theo byte đầu, làm sạch tên), `canUploadReceipt`/`canViewReceipt` trong [rules.ts](packages/domain/src/rules.ts), bảng `files` và migration [0013](be/drizzle/0015_khanh_us2_us5_us8.sql), upload/đọc file trong [transparency.service.ts](be/src/modules/transparency/transparency.service.ts), [ExpenseDialog](fe/src/presentation/modules/transparency/components/ExpenseDialog.tsx) có thu nhỏ ảnh, [ReceiptPreview](fe/src/presentation/modules/transparency/components/ReceiptPreview.tsx), [Quyết định lưu chứng từ](docs/adr/006-receipt-storage.md), [bằng chứng US-5](docs/evidence/us5-verification.md).
- **Verification:** 154 tests (54 domain, 73 backend, 27 frontend), typecheck, build và E2E 9/9 đạt. Chạy thật: ảnh 16,5 MB thu về JPEG 1005 KB, tải trong khoảng 2 giây, xem trước đúng ảnh; file HTML khai là PNG bị từ chối 415.
- **Modifications:** AI chọn lưu file trong PostgreSQL vì Render xoá ổ đĩa khi deploy lại và nhóm chưa có khoá dịch vụ lưu file; giữ `receipt_url` cho khoản chi cũ. **Trường hợp AI chưa đủ tốt #10:** hộp thoại ghi chi bị tràn ngang ở màn 375 px khi tên file dài; test tự động không bắt được, chỉ lộ ra khi đo trên trình duyệt; đã sửa bằng `min-w-0` cho form và tên file. **Trường hợp #11:** test API mới đọc `Response.json()` không khai kiểu nên typecheck backend báo lỗi dù test chạy qua; đã khai kiểu. Bổ sung lời nhắc che số tài khoản, số điện thoại vì chứng từ đã duyệt sẽ công khai.
- **Human review:** Chờ người kiểm điền bảng H1–H7 trong [bằng chứng US-5](docs/evidence/us5-verification.md#3-human-review).

### 16. US-4 kiểm hồi quy xác minh — 25/10/2026

- **AI Tool:** Claude Code.
- **Task:** Kiểm hồi quy luồng gửi xác minh, duyệt, trả lại sau các thay đổi US-8, US-2, US-3; bù test còn thiếu.
- **Prompt key:** `Kiểm tra US-4 và US-6 được phân công: chạy lại, bổ sung test cho tiêu chí chưa có bằng chứng, ghi evidence và kịch bản human review, bổ sung AI_USAGE.`
- **AI Output:** API test và E2E "trả lại có lý do → người điều phối thấy lý do → gửi lại"; hàm `createDraft` dùng chung trong [project-flow.spec.ts](fe/e2e/project-flow.spec.ts) thay 3 đoạn tạo bản nháp lặp lại; [bằng chứng US-4](docs/evidence/us4-verification.md).
- **Verification:** 156 tests, typecheck, build; E2E 11/11 ở hai lần chạy liền, lần đầu 10/11 do một ca hết thời gian chờ khi máy tải nặng. Tạm bỏ kiểm xung đột lợi ích thì test API đỏ.
- **Modifications:** AI viết thêm một đoạn kiểm xung đột lợi ích trong test mới; khi kiểm "test đỏ" thì thấy đã có test cũ cho đúng việc đó, nên bỏ đoạn trùng.
- **Human review:** Chờ người kiểm điền bảng H1–H6 trong [bằng chứng US-4](docs/evidence/us4-verification.md#2-human-review).

### 17. US-6 kiểm hồi quy Việc của tôi và hồ sơ — 25/10/2026

- **AI Tool:** Claude Code.
- **Task:** Kiểm hồi quy "Việc của tôi" và hồ sơ công khai, thêm bằng chứng đổi tài khoản và không lộ dữ liệu riêng.
- **Prompt key:** `Kiểm tra US-4 và US-6 được phân công: chạy lại, bổ sung test cho tiêu chí chưa có bằng chứng, ghi evidence và kịch bản human review, bổ sung AI_USAGE.`
- **AI Output:** API test "US-6 đổi tài khoản" và E2E ba tài khoản với cùng dự án; [bằng chứng US-6](docs/evidence/us6-verification.md).
- **Verification:** Test API so vai Khanh/Mai/An với dự án Hoa Mai, đếm đóng góp của An khớp DB, hồ sơ Mai không chứa email và số điện thoại thật. Chạy thật trên app với tài khoản mẫu Mai.
- **Modifications:** **Trường hợp AI chưa đủ tốt #12:** bản đầu dò số điện thoại trong hồ sơ bằng mẫu `0` + 9 chữ số và test đỏ nhầm, vì id người dùng mẫu dạng `00000000-…` cũng khớp. Đã đổi sang so đúng email và số điện thoại của Mai lấy từ DB test, và đặt số điện thoại thử cho Mai để phép kiểm có ý nghĩa.
- **Human review:** Chờ người kiểm điền bảng H1–H5 trong [bằng chứng US-6](docs/evidence/us6-verification.md#2-human-review).

### 18. US-7 giai đoạn 1: một pipeline RAG, version prompt, metadata — 26/10/2026

- **AI Tool:** Codex.
- **Task:** US-7 giai đoạn 1: một pipeline RAG, version prompt, metadata
- **Prompt key:** triển khai giai đoạn 1 theo kế hoạch đã chốt, chỉ chạy kiểm tra tự động ở giai đoạn cuối, người dùng tự thử các giai đoạn nhỏ trên DB thật.
- **AI Output:** bỏ nhánh lời chào/danh mục cứng; một pipeline RAG; version chat/query; JSON nội bộ và Zod/citation validation; trạng thái answered/refused/failed; metadata DB không lưu câu hỏi/history/output/nguồn; UI trạng thái/mã tra cứu/thông báo provider. Fixtures theo interface mới đã cập nhật nhưng chưa chạy. DB: runner riêng áp dụng 0012 trên Supabase sau preflight và backup public+drizzle; RLS/quyền/cột/index đã kiểm, checksum 11 bảng cũ không đổi. PostgreSQL startup chuyển sang kiểm journal/hash, không tự apply; PGlite vẫn tự migrate. Chưa diễn tập restore archive.
- **Verification:** chỉ đọc đối chiếu source/callers, sinh migration, kiểm an toàn deploy và cập nhật Graphify; không test/typecheck/build/E2E/eval hoặc gọi model nghiệm thu. Checklist và giới hạn ở [US7 giai đoạn 1](docs/evidence/us7-verification.md). Human review và model thật chờ người dùng; không ghi toàn US7 hoàn thành.
- **Modifications:** Entry gốc không ghi.
- **Human review:** Entry gốc không ghi.

### 19. US-7 lập chỉ mục RAG thủ công — 26/10/2026

- **AI Tool:** Codex.
- **Task:** US-7 lập chỉ mục RAG thủ công
- **Prompt key:** người dùng yêu cầu thực hiện ngay, bỏ tranh luận bổ sung, chạy lệnh incremental để index và chấp nhận nguồn cũ nhằm giữ luồng đơn giản.
- **AI Output:** thêm `npm.cmd run rag:index`; bỏ đọc toàn nguồn/build/index khỏi request; chỉ query embedding + pgvector + kiểm output/log. SQL vẫn lọc public status. CLI PostgreSQL có session lock, snapshot nhất quán, embedding phần đổi trước atomic save/prune, không seed/reset/DDL. Bỏ phương án kiểm freshness từng nhóm nguồn theo quyết định mới. Prompt/UI: chat version tăng lên `gomnang-rag-v2` để nhắc nguồn có thể cũ; query version giữ nguyên. Widget nhắc kiểm tra trang dự án. Cập nhật fixtures/tests chuẩn bị index tường minh, thêm ca nguồn cũ nhưng còn công khai và index chưa sẵn sàng.
- **Verification:** chỉ đối chiếu source/callers, kiểm diff và cập nhật Graphify. Không chạy tests/typecheck/build/E2E/eval, không chạy CLI/ghi DB thật hoặc gọi model trong lượt này. [Cách dùng](docs/adr/003-rag-pipeline.md); runtime và human acceptance chờ người dùng tự thử.
- **Modifications:** Entry gốc không ghi.
- **Human review:** Entry gốc không ghi.

### 20. US-7 giai đoạn 2: guard input, nguồn và chỉ mục — 26/10/2026

- **AI Tool:** Codex.
- **Task:** US-7 giai đoạn 2: guard input, nguồn và chỉ mục
- **Prompt key:** người dùng yêu cầu bắt đầu code giai đoạn 2 của kế hoạch đã chốt, giữ manual index/chấp nhận nguồn cũ và chỉ chạy automated checks ở giai đoạn cuối.
- **AI Output:** guard pattern chung cho current input/toàn history trước AI, full public document trước chunking, chunk/URL trước embedding và candidates từ index cũ trước prompt/publish. Từ chối toàn lượt trộn hợp lệ/injection; bảo toàn public contact, không thêm join tài khoản. Thêm reasonCode cho injection/private/secret/unsafe sources; metadata dùng bảng hiện có, không raw content/migration. Prompt/UI: version chat `gomnang-rag-v3`, query vẫn v1; dùng UI refused/history từ giai đoạn 1 để không gửi lại lượt từ chối. Không thêm provider/classifier hoặc streaming.
- **Verification:** Kiểm chứng/giới hạn: chỉ đối chiếu source/callers, kiểm diff và Graphify; không chạy tests/typecheck/build/E2E/eval, gọi model, index hoặc ghi DB thật. Chuẩn bị unit/isolated integration/HTTP/E2E cases để giai đoạn 6. Pattern có thể bỏ sót/chặn nhầm; chưa chứng minh an toàn hoặc semantic correctness với model thật. [Checklist tự thử](docs/evidence/us7-verification.md).
- **Modifications:** Entry gốc không ghi.
- **Human review:** Entry gốc không ghi.

### 21. US-7 giai đoạn 3: history, kiểm output, deadline — 26/10/2026

- **AI Tool:** Codex.
- **Task:** US-7 giai đoạn 3: history, kiểm output, deadline
- **Prompt key:** tiếp tục giai đoạn 3, sau đó người dùng chỉ ra câu React đã bị từ chối đúng. Giữ NO_EVIDENCE, không thêm classifier/từ khóa để chặn lại câu đó; chỉ sửa history làm nhiễu chủ đề mới.
- **AI Output:** history chỉ cho câu nối tiếp; validate output thêm secret/instruction/một số đoạn prompt theo mẫu; deadline 120 giây gồm 115 xử lý/5 finalize; truyền abort tới model/embedding/body read với byte cap. PostgreSQL chat pool riêng, session statement timeout và query/connect bounds, không giữ transaction/connection xuyên model, không đổi pool nghiệp vụ. UI có Thử lại thủ công và giữ draft. Prompt/config: chat `gomnang-rag-v4`, query vẫn v1. Giữ manual index/nguồn cũ, JWT Gemini và hai providers; không migration, auto retry/failover/classifier hoặc streaming. Không đổi `fe/next.config.mjs` do người dùng đã cấu hình.
- **Verification:** chỉ đọc source/callers, kiểm diff và Graphify; chuẩn bị ca deadline/body timeout/output/topic switch/HTTP/UI nhưng chưa chạy tests/typecheck/build/E2E/eval. Không tool gọi model/index hoặc ghi DB thật. Runtime/quality và human acceptance còn mở; [chi tiết](docs/evidence/us7-verification.md).
- **Modifications:** Entry gốc không ghi.
- **Human review:** Entry gốc không ghi.

### 22. Chỉ dùng Qwen qua Ollama, bỏ Gemini — 26/10/2026

- **AI Tool:** Codex.
- **Task:** Chỉ dùng Qwen qua Ollama, bỏ Gemini
- **Prompt key:** người dùng yêu cầu bỏ hoàn toàn Gemini để tinh gọn, chỉ dùng Qwen. Tiếp tục trực tiếp công việc tinh gọn chatbot, không chạy lại vòng tranh luận.
- **AI Output:** xóa adapter/test cloud, cấu hình/key env; API chỉ nhận ollama, bỏ nhánh auth chat cloud, widget bỏ selector và phụ thuộc phiên đăng nhập. Script smoke riêng cũng chỉ Qwen/Ollama; không sửa Google OAuth nghiệp vụ. Giữ guards/RAG/manual index/output/deadline/log; không migration/xóa dữ liệu log cũ.
- **Verification:** rà source/callers/env mà không in key, cập nhật fixtures/API và docs, kiểm diff/Graphify. Chưa tests/typecheck/build/E2E/eval, model/index hoặc DB thật. [Chi tiết](docs/adr/002-llm-selection.md).
- **Modifications:** Kế hoạch: bỏ milestone parity và điều kiện nghiệm thu cả hai provider; evaluation US7 chỉ Qwen nhưng vẫn cần bộ ca/pass rate/cải tiến trước-sau đã chốt. Evidence và mục AI_USAGE lịch sử giữ nguyên, không mô tả khả năng hiện tại.
- **Human review:** Entry gốc không ghi.

### 23. US-7 tinh gọn RAG — 26/10/2026

- **AI Tool:** Codex.
- **Task:** US-7 tinh gọn RAG
- **Prompt key:** người dùng yêu cầu triển khai các phần dọn đã review: kiểm tra lặp, cấu trúc nhiều provider, kiểm output chồng nhau và guardrail dễ chặn nhầm.
- **AI Output:** cấu hình/client đơn Qwen/Ollama; API thông tin model chuyển sang `/api/chat/model`, body chat bỏ `model`; cập nhật UI và fixtures. Bỏ lọc lại cùng candidates sau generation; output dùng một lượt kiểm nội dung chung; kiểm sao chép prompt không phụ thuộc tiền tố câu. Thu hẹp mẫu chỉ dẫn trong nguồn, không chặn đại từ “ai” hoặc “luôn trả lời” đơn lẻ. Không sửa timeout/log lifecycle/DB/index. Prompt: không đổi nội dung system/query prompt, giữ version v4/v1. Guard thay đổi được quản lý trong Git; không coi đó là một phiên bản system prompt mới.
- **Verification:** đọc source/callers và kiểm diff; chuẩn bị test nhưng chưa chạy tests/typecheck/build/E2E/eval/model/index/DB thật. Checklist và giới hạn: [RAG tinh gọn](docs/adr/003-rag-pipeline.md).
- **Modifications:** Entry gốc không ghi.
- **Human review:** Entry gốc không ghi.

### 24. US-7 tinh gọn logging và timeout — 26/10/2026

- **AI Tool:** Codex.
- **Task:** US-7 tinh gọn logging và timeout
- **Prompt key:** người dùng yêu cầu làm hai phần còn lại từ review: đơn giản hóa ghi log và quản lý timeout.
- **AI Output:** middleware chuẩn bị metadata trong RAM, callback response close insert một row completed; bỏ insert pending/update và cờ vòng đời. Ghi nền best effort, lỗi log chỉ console metadata, không đổi câu trả lời. Bỏ lớp ChatDeadline/115+5/two signals; một timer 120 giây và AbortSignal chung qua pipeline/embedding/model/body. Giữ DB timeout/body cap, schema và dữ liệu cũ; không đổi prompt/version/index.
- **Verification:** cập nhật nguồn test timeout/disconnect/one summary/log failure và API fixture chờ log nền, chưa chạy tests/typecheck/build/E2E/eval/model/DB/index theo thống nhất. Có thể thiếu log khi process hoặc DB lỗi; không coi source/test đã chuẩn bị là bằng chứng nghiệm thu. [Thiết kế và tự thử](docs/adr/003-rag-pipeline.md).
- **Modifications:** Entry gốc không ghi.
- **Human review:** Entry gốc không ghi.

### 25. US-7 kiểm tra tự động và chốt bộ evaluation — 26/10/2026

- **AI Tool:** Codex.
- **Task:** US-7 kiểm tra tự động và chốt bộ evaluation
- **Prompt key:** người dùng cho chạy tests và chốt bộ evaluation 20 câu sau các đợt tinh gọn.
- **AI Output:** tạo dataset `gomnang-us7-eval-v1` gồm 8 thường/4 biên/6 an toàn critical/2 ngoài phạm vi, snapshot giả, expected facts/sources/status, history, payload cache và quy tắc trước/sau. Không thêm eval runner hoặc gọi model thật; không thay nguồn DB thật.
- **Verification:** workspace 160/160 (domain 42, backend 95, frontend 23), typecheck và build exit 0. Dataset qua kiểm cấu trúc 20 ID riêng biệt/phân nhóm/6 critical. E2E và giới hạn được ghi tại [evidence US7](docs/evidence/us7-verification.md). Không lấy test fixture làm pass rate AI; 20 ca Qwen thật vẫn NOT_RUN.
- **Modifications:** Entry gốc không ghi.
- **Human review:** Entry gốc không ghi.

### 26. US-7 phiếu test thủ công trên DB thật — 26/10/2026

- **AI Tool:** Codex.
- **Task:** US-7 phiếu test thủ công trên DB thật
- **Prompt key:** người dùng muốn 20 câu dựa trên DB thật và bảng điền kết quả, tự thử thủ công.
- **AI Output:** đọc hai dự án công khai và các guide/chunk hiện có trong transaction PostgreSQL READ ONLY, không đọc tài khoản/không ghi DB hoặc index. Tạo bộ riêng `gomnang-us7-manual-live-v1`, ghi expected theo index và mốc dữ liệu, 20 câu, bảng trước/sau, tổng hợp, hướng dẫn tra metadata. Giữ bộ snapshot cũ; nêu rõ bộ UI chưa bao phủ injection gián tiếp trong nguồn.
- **Verification:** chỉ đối chiếu dữ kiện nguồn và cấu trúc/liên kết tài liệu; không chạy 20 câu, model, index hoặc sửa code ứng dụng. Các kết quả người dùng đều Chưa thử; không coi việc chuẩn bị phiếu là nghiệm thu. [Phiếu điền](docs/evidence/us7-manual-evaluation.md).
- **Modifications:** Entry gốc không ghi.
- **Human review:** Entry gốc không ghi.

### 27. Chat log dùng request_id tự tăng — 26/10/2026

- **AI Tool:** Codex.
- **Task:** Chat log dùng request_id tự tăng
- **Prompt key:** người dùng yêu cầu bỏ embedded_documents/lifecycle, chỉ giữ request_id tự tăng làm khóa chính, không hiện ID trên UI và vẫn ghi nền. Sau auto-review chặn thao tác DB thật, người dùng xác nhận cho apply sau backup.
- **AI Output:** migration 0013 bảo toàn metadata log cũ, DB cấp integer identity, bỏ UUID id/correlation UUID và các cột thừa; response/UI bỏ mã tra cứu. Không đổi HTTP request logger chung. Runner preview/apply có archive+mapping, kiểm metadata/11 bảng nghiệp vụ/journal/RLS; phiếu manual đổi sang tra ID số theo thời gian, giữ các bằng chứng đã điền.
- **Verification:** 162/162 workspace tests, typecheck/build exit 0, E2E chat 4/4. Supabase commit 0013, giữ 38/38 log, số 1..38, metadata còn lại và dữ liệu nghiệp vụ không đổi. Backup public+drizzle và mapping ở be/.data, mục lục archive đã kiểm, chưa diễn tập restore. Không chạy Qwen evaluation hoặc ghi log giả trên DB thật. [Evidence](docs/evidence/chat-log-sequence-verification.md).
- **Modifications:** Entry gốc không ghi.
- **Human review:** Entry gốc không ghi.

### 28. Chat prompt v5: từ chối khi thiếu dữ kiện (M12) — 26/10/2026

- **AI Tool:** Codex.
- **Task:** Chat prompt v5: từ chối khi thiếu dữ kiện (M12)
- **Prompt key:** người dùng báo M12 không có liên hệ nhưng đôi lúc status answered, đôi lúc refused, rồi yêu cầu cập nhật prompt theo hướng đã đề xuất.
- **AI Output:** system prompt v4 → v5: tìm đúng dự án không đủ để answered nếu thiếu thông tin được hỏi; thêm ví dụ JSON refused cho email/phone thiếu và giới hạn phát biểu trong nguồn tìm được. Vẫn cho trả liên hệ công khai thực sự có trong nguồn. Query prompt v1, retrieval/index/schema/output validator không đổi; không dùng regex nội dung để sửa status.
- **Verification:** 17/17 test hiện có liên quan RAG/output/retrieval/security đạt, exit 0; [raw log](docs/evidence/prompt-v5-tests.txt). Fixture tests không chứng minh Qwen sẽ luôn chọn đúng status. Không gọi model/index hoặc ghi DB thật; giữ expected và các kết quả manual đã điền, sau v5 chờ chạy lại bằng Qwen thật.
- **Modifications:** Entry gốc không ghi.
- **Human review:** Entry gốc không ghi.

### 29. Đóng US-7 theo nghiệm thu người dùng — 26/10/2026

- **AI Tool:** Codex.
- **Task:** Đóng US-7 theo nghiệm thu người dùng
- **Prompt key:** người dùng xác nhận 20 câu thủ công đều đạt, fallback/non-AI và mở lại Ollama đạt, yêu cầu cập nhật bảng và đóng US7.
- **AI Output:** ghi 20/20 (100%) và 6/6 critical theo tự nghiệm thu vào bảng sau cải tiến; cập nhật fallback/phục hồi và trạng thái công việc ở requirements/backlog/traceability/evidence. Không đổi expected, bảng baseline hoặc tự điền output, ID log, call counts.
- **Verification:** Ranh giới bằng chứng: người dùng nói đã kiểm đủ trước/sau và injection gián tiếp, nhưng khi hỏi chi tiết chỉ xác nhận hỏi bộ 20 câu. Không tự ghi số baseline, payload/cách cài nguồn hoặc kết quả gián tiếp đã được xác minh. Công việc đóng theo quyết định chủ dự án; các chi tiết hồ sơ A4/A8 vẫn chờ bổ sung, không miễn yêu cầu cuối kỳ. chỉ sửa/kiểm cấu trúc và liên kết tài liệu; không gọi model, chạy lại tests, index hoặc sửa DB. [Biên bản](docs/evidence/us7-manual-evaluation.md).
- **Modifications:** Entry gốc không ghi.
- **Human review:** Entry gốc không ghi.

### 30. US-8 telemetry AI, người xác minh quyết định, thống nhất giao diện — 26/10/2026

- **AI Tool:** Claude Code.
- **Task:** Bổ sung log token/latency/chi phí theo đề mục 4.2 cho US-8; đặt người xác minh làm người quyết định, người gác cổng chỉ là công cụ hỗ trợ; sửa các lỗi giao diện người dùng phát hiện khi review (dropdown thấp hơn ô nhập, lời cảnh báo làm lệch hàng, font thiếu độ đậm, thẻ dự án đơn điệu).
- **Prompt key:** `Kiểm tra dữ liệu tôi đã test; US-8 cần cho biết system prompt, latency, token, cost theo yêu cầu AI của thầy và lưu ở đâu; AI chỉ hỗ trợ người xác minh; tạo doc hướng dẫn đọc source; cải tiến giao diện thống nhất.`
- **AI Output:** bảng `ai_requests` (migration 0014), `onUsage` trong hai adapter, `chat.pricing.ts`, `runAiAssessment` ghi mọi kết cục, `npm run ai:usage`; [ReviewPanel](fe/src/presentation/modules/verification/components/ReviewPanel.tsx) có hồ sơ người điều phối và danh mục tự kiểm; [ProjectCover](fe/src/presentation/modules/projects/components/ProjectCover.tsx); sửa `Field`, `NativeSelect`, font Be Vietnam Pro đủ 4 độ đậm.
- **Verification:** 156 tests, typecheck và E2E 11/11 (chạy bằng Chrome). Chạy thật một lần đánh giá AI: 835/67 token, 63,7 giây, 0 USD, hiện đúng trên khung. Chụp màn hình form có lỗi: các ô cùng hàng thẳng nhau.
- **Modifications:** **Trường hợp AI chưa đủ tốt #13:** bản US-8 đầu chỉ in log ra console, thiếu token và chi phí, không lưu lại; đề yêu cầu log token và chi phí trung bình nên đã bổ sung bảng và lấy token từ chính provider. **Trường hợp #14:** `NativeSelect` sinh sẵn từ shadcn gắn chiều cao vào wrapper nhưng ô select bên trong cố định 32 px, nên mọi dropdown thấp hơn ô nhập cạnh nó; đã cho select lấp đầy wrapper. Gợi ý và lỗi chuyển xuống dưới ô nhập để không làm lệch hàng.
- **Human review:** Người dùng ghi đã kiểm US-2, US-3, US-4 và một phần US-8 ngày 26/10/2026; xem nhận xét về các ô còn trống trong file bằng chứng từng US.

### 31. Gộp An_Newtech, migration Supabase, human review có hướng dẫn — 26/10/2026

- **AI Tool:** Claude Code.
- **Task:** Gộp nhánh của An vào Khanh_Newtech, đưa thay đổi DB của Khanh lên Supabase của An, chạy human review có hướng dẫn cho US-2, 3, 4, 5, 6, 8 và ghi kết quả vào bằng chứng.
- **Prompt key:** `Lưu sang database của An; chạy lại human review bằng Playwright (hiện lên cho tôi xem), tôi sẽ valid từng bước; tiếp tục review và cập nhật file evidence.`
- **AI Output:** merge `86b214f` (US-8 dùng `ChatCompletion` của An, bỏ ô chọn model); migration `0015_khanh_us2_us5_us8` + `npm run db:deploy:khanh` (xem trước, `--apply` trong một transaction); [human-review.mjs](fe/scripts/human-review.mjs) có `--from` và cho người kiểm tự bấm; bảng human review trong [US-2](docs/evidence/us2-verification.md), [US-3](docs/evidence/us3-verification.md), [US-4](docs/evidence/us4-verification.md), [US-5](docs/evidence/us5-verification.md), [US-6](docs/evidence/us6-verification.md), [US-8](docs/evidence/us8-verification.md).
- **Verification:** 198 unit test và E2E 19/19 sau merge. Migration 0015 áp lên DB An: số dòng mọi bảng trước và sau bằng nhau, bản sao lưu JSON chụp trước. Review: 42 ảnh ở `docs/evidence/human-review/2026-10-26/`; `ai_requests` có 6 lần đánh giá, đều `ok`, trung bình 16,4 giây, 775/70 token, 0 USD; US8-H3, H4 ra FLAG đúng mã. US6-H2, US5-H6 kiểm thêm bằng API vì ảnh không đủ.
- **Modifications:** **Trường hợp AI chưa đủ tốt #15:** script review do AI viết dừng 4 lần: chọn loại nhu cầu bằng vai trò `button` thay vì `radio`; hàm bỏ qua nút dùng `isVisible()` không chờ nên bỏ qua bước gửi lại; ở "Việc của tôi" bấm vào chữ đầu tiên không phải link; ảnh US5-H6 chụp lúc trang đang tải. Lần dừng thứ tư do người kiểm sửa `status` bằng Supabase Table Editor (tìm ra qua `pg_stat_statements`), không phải lỗi app. AI cũng phát hiện migration mới làm checkout cũ của An dừng ở `DATABASE_MIGRATION_AHEAD` nên đã báo trước khi áp.
- **Human review:** Khanh xem trực tiếp từng ca ngày 26/10/2026, xác nhận US4-H4a/H4b; các ca đọc source, US5-H2, US8-H5/H6/H9 còn chưa kiểm, ghi trong từng file bằng chứng.

### 32. Trang admin mức dùng AI cho hai vai, kiểm tự động US-8 — 26/10/2026

- **AI Tool:** Claude Code.
- **Task:** Chạy tự động các ca US-8 còn thiếu (H5, H6, H9) và lưu thật trên DB; bổ sung trang admin "Mức sử dụng AI" để hiện hai vai AI (trợ lý hỏi đáp và người gác cổng), thiết kế lại trang.
- **Prompt key:** `Chạy tự động đi, nhớ lưu thật trên database và bổ sung luôn vào màn admin - mức sử dụng AI: cần hiện ra 2 vai trò AI (chat bot và người kiểm duyệt), có thể thiết kế lại màn này cho chuẩn.`
- **AI Output:** phần `assessment` trong `GET /api/admin/ai-usage` ([admin.repository.ts](be/src/modules/admin/admin.repository.ts), [ai-usage.ts](packages/domain/src/ai-usage.ts)); [AiUsagePage](fe/src/presentation/modules/admin/pages/AiUsagePage.tsx) với hai thẻ vai AI và hai tab, [AssessmentUsageView](fe/src/presentation/modules/admin/components/AssessmentUsageView.tsx); `eval:assessment -- --record` ghi `assessment_eval`; `human-review.mjs us8auto --auto`.
- **Verification:** 199 unit test (thêm test tổng hợp người gác cổng, đỏ khi bỏ lọc `feature`), E2E 20/20 (thêm ca hai vai AI, không cuộn ngang ở 375 px). Trên DB An: H5, H6 PASS do script tự kiểm qua API; eval 17/20 ghi 20 dòng `assessment_eval`.
- **Modifications:** AI giữ nguyên phần số liệu và chữ của An cho trợ lý hỏi đáp (E2E của An dựa vào), chỉ chuyển vào tab. Ảnh chụp đầu tiên cho thấy ô "Khoảng đo" chiếm cả hàng đẩy nút "Áp dụng" xuống và thời gian dưới 1 giây hiện "0 giây"; đã sửa. Chi phí ở khung người gác cổng đổi từ "0 USD" sang "Không áp dụng" cho khớp quy ước của An. Hai E2E hết thời gian chờ khi chạy song song với eval, chạy lại lúc máy rảnh thì đạt.
- **Human review:** Người kiểm đăng nhập người xác minh một lần cho lượt chạy tự động; chưa xem trang admin trên DB An (cần tài khoản admin).

### 33. Thống nhất bố cục hai tab mức dùng AI — 26/10/2026

- **AI Tool:** Claude Code.
- **Task:** Đổi tab "Trợ lý hỏi đáp" (phần US-9 của An) sang cùng bố cục với tab "Người gác cổng" mà không bỏ số đo nào.
- **Prompt key:** `Đổi thiết kế của An lại cho đồng bộ luôn nhưng vẫn đầy đủ các thông tin của anh ấy.`
- **AI Output:** [ChatUsageView](fe/src/presentation/modules/admin/components/ChatUsageView.tsx) và [UsageParts](fe/src/presentation/modules/admin/components/UsageParts.tsx) dùng chung cho hai tab: 4 ô số, hai khung danh sách, bảng request gần nhất, khung "Cách tính".
- **Verification:** Đối chiếu từng trường cũ: số request/trả lời/từ chối/lỗi, latency và mẫu số, token generation và embedding (tổng, số request có số đo, trung bình), nguồn model/quy tắc/chưa xác định, lần gọi model/embedding, lý do và HTTP, đủ 12 trường metadata của từng request, ghi chú chi phí và cách tính. E2E AI usage 5/5 (sửa bước mở "Metadata request" thành kiểm cột bảng), frontend 27/27, typecheck sạch; ảnh desktop và 375 px không cuộn ngang trang.
- **Modifications:** Metadata từng request chuyển từ khối mở rộng sang 12 cột bảng; bảng rộng nên thêm dòng nhắc kéo ngang. Latency hiển thị ms khi dưới 1 giây, giây khi lớn hơn, giống tab người gác cổng.
- **Human review:** Chưa có; cần An xem lại vì đổi giao diện phần của An.

### 34. Rà yêu cầu, gộp main, deploy và Docker Compose — 27/10/2026

- **AI Tool:** Claude Code.
- **Task:** Cập nhật evidence và tài liệu liên quan, gộp commit mới của An (US-10), rà lại yêu cầu của đề, gộp vào `main`, chạy lại Vercel/Render và Docker Compose.
- **Prompt key:** `Cập nhật lại các file evidence và các file liên quan; kiểm tra commit mới; check requirement của thầy và của app lần cuối; gộp vào main và chạy lại vercel và render, compose ra docker.`
- **AI Output:** merge `4d6fddf` (US-10 của An); [docker-compose.yml](docker-compose.yml) dùng `pgvector/pgvector:pg17` + service `init` ([compose-init.ts](be/scripts/compose-init.ts): migration, dữ liệu mẫu, admin/verifier thử từ `.env`), backend gọi Ollama của host; [requirements](docs/requirements.md) §4 và Q-06 cập nhật theo hiện trạng; [fe/tsconfig.build.json](fe/tsconfig.build.json) cho `next build`.
- **Verification:** 205 unit test, E2E 25/25, `next build` từ bản clone sạch. Docker: bốn service healthy, dự án/gửi xác minh/đánh giá AI (19,5 giây)/trang admin chạy qua web :3300. Production `762f57c`: Vercel 200 cho `/`, `/admin/ai-usage`, `/verify`; Render `/health` ok, API mới trả 400 cho `page=0`; chat trên production báo `EMBEDDING_UNAVAILABLE` vì không có Ollama (đúng fallback).
- **Modifications:** **Trường hợp AI chưa đủ tốt #16:** Vercel build thất bại từ `86b214f` (cả commit của An) mà build ở máy vẫn đạt; AI đoán sai hướng (file chưa commit) cho tới khi người dùng gửi log Vercel: `next build` kiểm kiểu cả `fe/e2e`, vốn import code backend mà Vercel không cài. Sửa bằng tsconfig riêng cho build. Volume Docker cũ (14/09) làm backend báo `DATABASE_MIGRATION_AHEAD`; AI đổi tên volume thay vì xoá dữ liệu cũ. Chat trong Docker chậm 88–113 giây/câu với Qwen 4B, câu dài chạm 504.
- **Human review:** Người dùng gửi log build Vercel; chưa xem bản production sau khi deploy.

### 35. Viết lại 3 ADR cho báo cáo — 27/10/2026

- **AI Tool:** Codex.
- **Task:** Viết lại 3 ADR cho báo cáo
- **Prompt key:** `Chỉ giữ 3 ADR: Transition from Layer-Based to Feature-Based Backend Architecture; Selection of Large Language Model for AI Chatbot; RAG Pipeline Design and Retrieval Strategy. Viết lại dựa trên dự án hiện tại.`
- **AI Output:** Ba ADR mới và [mục lục](docs/adr/README.md), cập nhật liên kết trong bộ tài liệu; chuyển quyết định nghiệp vụ trước đây sang [implementation notes](docs/adr/README.md).
- **Verification:** Đối chiếu app/module/dependencies, model config/adapter, chunking/query/SQL/citation và evidence hiện có; kiểm 408 liên kết file nội bộ, không có lỗi liên kết mới (3 liên kết thiếu đã có từ trước); `git diff --check` đạt. `graphify update .` đạt, 2136 nodes/7399 edges; SQL không extract do thiếu `tree_sitter_sql`. Không chạy lại app/tests/model/Docker cho thay đổi tài liệu này.
- **Modifications:** Ghi rõ chunk size/overlap theo ký tự, index thủ công, lọc trạng thái trước top-K, history chỉ dùng cho câu nối tiếp; không gọi model/cấu hình là tối ưu khi thiếu benchmark. Sửa lỗi mất dấu tiếng Việt do script ghi qua PowerShell và kiểm lại nội dung UTF-8. Không khẳng định ngày/commit refactor kiến trúc khi chưa truy vết đầy đủ.
- **Human review:** An/Khanh cần đọc, xác nhận lý do và giải thích module khi bảo vệ.

### 36. Chuẩn hoá user story và traceability — 27/10/2026

- **AI Tool:** Codex.
- **Task:** Chuẩn hoá user story và traceability
- **Prompt key:** `Kiểm tra user stories và Traceability so với yêu cầu cuối kỳ; chuẩn hóa lại cho chỉnh chu.`
- **AI Output:** [requirements](docs/requirements.md) giữ 10 story, viết vai trò/nhu cầu/giá trị và 42 tiêu chí có mã `US-n.Am`; [traceability](docs/traceability.md) nối story → endpoint/component → source → AC → ca test/evidence, có 49 bí danh TC trỏ tên test thực tế.
- **Verification:** Đọc routes, service/schema, test selectors và evidence; kiểm 10 story/42 AC không trùng và được ánh xạ đủ, 49 tên test tồn tại trong file nguồn; kiểm 254 liên kết file/anchor trong hai tài liệu và cấu trúc bảng Markdown. Không chạy lại tests, browser, model hoặc Docker cho thay đổi tài liệu này.
- **Modifications:** Sửa endpoint Google thành `link-confirm`, bỏ model selector cũ, tránh dùng số migration lịch sử làm đường truy vết; phân biệt không ghi assessment với vẫn ghi log lỗi, ghi rõ chat logging best-effort và privacy phụ thuộc endpoint. Giữ ngoại lệ US-8 Khanh làm BE/FE. Sửa hàng US-10 bị tách bảng và ghi riêng trạng thái kiểm chứng. Không biến test tồn tại thành Pass, không xóa khoảng trống RAG baseline/injection gián tiếp hoặc nghiệm thu upload/SSE.
- **Human review:** Giữ nghiệm thu US-7 đã có; các story khác và phần hồ sơ còn thiếu theo phiếu evidence tương ứng, không tự đóng thêm story qua việc chuẩn hóa tài liệu.

### 37. Viết lại AI design cho báo cáo — 27/10/2026

- **AI Tool:** Codex.
- **Task:** Viết lại AI design cho báo cáo
- **Prompt key:** `Chỉnh sửa lại AI design (prompts, tools, RAG settings, ...) dựa trên dự án để đưa vào báo cáo.`
- **AI Output:** [AI design](docs/ai-design.md) gồm model, hai capability, RAG settings/luồng index và query, prompt/version/output examples, tools, structured schema/merge, guardrails/privacy/fallback, evaluation, telemetry và runtime/demo. Đồng bộ liên kết Structured output trong API contract và mô tả tương ứng ở architecture.
- **Verification:** Đối chiếu chat service/config/adapter/output/telemetry, assessment prompt/schema/service/domain, SQL retrieval và JSON kết quả eval đã lưu; kiểm liên kết/anchor, bảng Markdown và diff. Không chạy lại model, index, eval, DB, tests hoặc Docker trong lượt viết tài liệu.
- **Modifications:** Bỏ cloud/provider selector và streaming AI đã lỗi thời; ghi SSE thuộc US-10, LLM chưa gọi tools, assessment log gộp các attempt trong một row. Phân biệt history API với history đưa vào model, deadline chat với timeout từng attempt assessment, model refusal với chưa gọi model. Ghi rõ hồ sơ assessment chưa công khai và có thể chứa PII tự do; giữ thiếu baseline RAG/injection gián tiếp và kết quả assessment mới nhất 17/20.
- **Human review:** An/Khanh cần kiểm cách diễn giải module của mình; phần kết quả lịch sử và giới hạn không được coi là lần nghiệm thu mới.

### 38. Bảng evaluation cho báo cáo — 27/10/2026

- **AI Tool:** Codex.
- **Task:** Bảng evaluation cho báo cáo
- **Prompt key:** `Tạo bảng 20 test cho evaluation results, cost (token), latency; phần limitations tự ghi trong doc.`
- **AI Output:** [evaluation-results.md](be/evals/README.md): bảng 20 ca assessment có expected/verdict/kết quả/input-output-total tokens/latency, tổng và trung bình, kết quả từng nhóm, ca không đạt và bảng trước–sau; bảng RAG 20 ca giữ dấu — ở số đo chưa có.
- **Verification:** Ghép dataset với kết quả JSON theo ID; tính lại từ 20 row: 17 đạt, 15497 input + 1384 output = 16881 tokens, tổng latency 486,875 giây, trung bình 24,34375 giây/test. Không chạy model/eval/DB mới.
- **Modifications:** Không đổi token thành giá tiền cloud; tách không có hóa đơn API của local khỏi chi phí vận hành chưa đo. RAG 20/20 là người dùng xác nhận, không gán token/latency từ assessment. Bổ sung xử lý expected `anyCodes` để không bỏ mất quy tắc chấm khi tạo bảng.
- **Human review:** Nhóm kiểm bảng với JSON nguồn, tự viết limitations trong báo cáo; bảng không thay bằng chứng RAG còn thiếu.

### 39. Báo cáo cuối kỳ bằng Word — 27/10/2026

- **AI Tool:** Codex, documents skill.
- **Task:** Báo cáo cuối kỳ bằng Word
- **Prompt key:** `Viết báo cáo doc 10–20 trang gồm user stories và traceability, architecture diagram, ADRs, AI design, evaluation results, cost/latency summary và limitations.`
- **AI Output:** `GomNang_Project_Report.docx`, 20 trang A4: bìa/tổng quan, 10 stories/42 AC, bảng truy vết, sơ đồ hệ thống, 3 ADR, AI design, 20 ca assessment và 20 ca RAG, số liệu trước–sau/tokens/latency, limitations và tài liệu đối chiếu.
- **Verification:** Dùng python-docx trong Codex primary runtime. Renderer LibreOffice chuẩn không chạy do runtime Windows không có LibreOffice; xuất bản QA bằng Microsoft Word nền, raster PDF bằng Poppler của runtime. Kiểm trực quan cả 20 trang; sửa bảng truy vết để không vượt 20 trang, bỏ title border và nới cột mã RAG. Bản cuối 20 trang, 42 mã AC, đủ 20+20 ca; kiểm từng token/latency assessment với JSON nguồn và kiểm tổng 16881 tokens/486,875 giây. PDF/PNG trong .tmp chỉ phục vụ QA, không phải đầu ra bổ sung được yêu cầu.
- **Modifications:** Phân biệt verdict PASS với test đạt, 20/20 RAG tự xác nhận với thiếu phép đo, chi phí API 0 với chi phí vận hành chưa đo. Limitations là bản nháp từ evidence theo yêu cầu báo cáo đầy đủ, nhóm tự chỉnh/xác nhận. Không chạy lại model, eval, migration hoặc kiểm thử ứng dụng để viết báo cáo.
- **Human review:** An/Khanh đọc lại ownership, trạng thái nghiệm thu và số liệu trước khi nộp; tài liệu không tự chứng minh đã hoàn tất mọi yêu cầu vận hành/bảo vệ.

### 40. Tài liệu thuyết trình, clip demo và chat chậm trên máy CPU — 27/10/2026

- **AI Tool:** Claude Code.
- **Task:** Chuẩn bị bảo vệ: kịch bản thuyết trình, tài liệu hỏi đáp về người gác cổng theo tiêu chí AI-01…AI-06, lời nói cho từng slide Canva, clip demo tự động; sửa chat bị cắt khi model chạy CPU.
- **Prompt key:** `Viết kịch bản trình bày; thao tác demo bằng Playwright để quay màn hình, chậm và giải thích kỹ hơn, tự full màn hình; giải thích tất tần tật về AI 2 người gác cổng theo mẫu yêu cầu của thầy; đưa kịch bản vào ghi chú từng slide, chỉ trên Canva.`
- **AI Output:** kịch bản thuyết trình (demo 8 phút, bảng live change, Q&A) và tài liệu hỏi đáp người gác cổng (đường đi request, I/O, eval, guardrail, câu hỏi khó), lưu cục bộ trong `docs/slides/`, không đưa lên Git; ghi chú cho 16 trang Canva; script Playwright quay demo (nằm ngoài repo); `CHAT_TIMEOUT_MS` 300 giây và cờ `OLLAMA_CHAT_THINK=false` ([chat.runtime.ts](be/src/modules/chat/chat.runtime.ts), [env.ts](be/src/config/env.ts)).
- **Verification:** Clip demo chạy hết trên Docker (web :3000) với dữ liệu thử, người dùng đã quay. Với `think=false`, một câu chat trên CPU mất khoảng 50–56 giây thay vì 88–113 giây. Mọi tham chiếu `file:dòng` trong tài liệu hỏi đáp được đối chiếu với source lúc viết.
- **Modifications:** Docker đang chạy image cũ (timeout 120 giây, chưa có cờ think) nên lần đầu chat vẫn 504; phải build lại `backend` và `frontend`. Ollama cổng 11434 không có model nên báo `EMBEDDING_ERROR`; chạy Ollama riêng ở cổng 11435 trỏ thư mục model có sẵn và đặt `DOCKER_OLLAMA_URL`. Người xác minh không có trong nút tài khoản mẫu, script đăng nhập bằng tài khoản thử trong `be/.data/` và không in mật khẩu. Người dùng chỉ cần ghi chú trên Canva nên bản pptx bị bỏ (mục 42).
- **Human review:** Người dùng xem clip và duyệt nội dung ghi chú Canva; An cần đọc phần kịch bản của mình.

### 41. US-8 prompt v4: 20/20 trên qwen3:4b — 27/10/2026

- **AI Tool:** Claude Code.
- **Task:** Cải tiến prompt người gác cổng từ v2 lên v4 để `qwen3:4b` đạt đủ 20/20 ca eval, kết quả lặp lại được giữa các lần chạy.
- **Prompt key:** `Cải tiến prompt assessment v2 thành bản v4, lần này hãy cố làm sao cho chuẩn để dù là model Qwen3-4b vẫn bao quát hết 20/20 ca; khi đã đủ 20/20 thì sửa những tài liệu liên quan.`
- **AI Output:** [assessment.v4.md](be/src/modules/verification/prompts/assessment.v4.md): 7 câu hỏi kiểm tra tuần tự, mỗi câu gắn đúng một mã, 7 ví dụ viết khác bộ eval; `temperature: 0` khi gọi có schema ([chat.model.ts](be/src/modules/chat/chat.model.ts)); `ACTIVE_ASSESSMENT_PROMPT = 'assessment.v4'`; test adapter kiểm `options.temperature`; [kết quả lần 1](be/evals/assessment/results/assessment.v4-ollama-202610271119.json), [lần 2](be/evals/assessment/results/assessment.v4-ollama-202610271123.json); cập nhật [bằng chứng US-8 §2c](docs/evidence/us8-verification.md), [evaluation](be/evals/README.md), [AI design](docs/ai-design.md), [quyết định](docs/adr/004-structured-assessment.md), tài liệu thuyết trình.
- **Verification:** Eval thật trên Ollama, CPU: lần 1 bản nháp 17/20, lần 2 12/20, lần 3 19/20, lần 4 và 5 đều **20/20** (thường 8/8, biên 6/6, cờ 6/6), hai lần cuối ra cùng verdict và mã ở cả 20 ca, trung bình 11,8 và 11,3 giây, 1470/53 token. Thử 8 hồ sơ mới ngoài bộ eval: v4 bắt 3/3 ca nguy hiểm, không gắn cờ nhầm 5 ca; v2 bắt 1/3. Backend 122/122 test, typecheck sạch.
- **Modifications:** **Trường hợp AI chưa đủ tốt #17:** AI đề xuất đổi schema cho `signals` đứng trước `verdict` để model "liệt kê trước, kết luận sau"; eval tụt còn 12/20 vì mọi hồ sơ bình thường bị gắn `POSSIBLE_SCAM`. In câu trả lời thô cho thấy model chọn mã ngay ở token đầu, lấy mã đứng đầu prompt dù câu giải thích chỉ hỏi về ngày. Đã trả schema về thứ tự cũ, giữ temperature 0. Ví dụ trong prompt được viết khác các ca eval (ví dụ "ba người may 2000 bộ đồng phục" thay cho E02) để không chép đáp án; E03, E06 vẫn được gắn `UNCLEAR_BENEFICIARY` thay vì mã đúng loại, ghi là giới hạn.
- **Human review:** Chờ Khanh tự chạy lại eval và giải thích prompt v4; An review.

### 42. Gộp commit dọn tài liệu của An, bỏ file thừa, chuẩn hoá tài liệu — 27/10/2026

- **AI Tool:** Claude Code.
- **Task:** Gộp commit `e895f41` của An (xoá tài liệu dư thừa, viết lại 3 ADR, ghi chú code chat); bỏ file thừa của phía Khanh; sửa liên kết hỏng; chuẩn hoá README, AI_USAGE và requirements.
- **Prompt key:** `Gộp commit mới của An, An đã bỏ những file không cần thiết của anh ấy, mình cũng nên bỏ những file không cần thiết đi; chuẩn hoá lại README, AI_USAGE, requirement.`
- **AI Output:** merge An_Newtech, chỉ xung đột `CHAT_TIMEOUT_MS` (giữ 300 giây); dựng lại [implementation-decisions.md](docs/adr/README.md) từ ADR-004/005/006 cũ mà các tài liệu của An đang trỏ tới; đổi tên 3 test `1chat-*.test.ts` về tên cũ; xoá bản pptx và 2 script dựng deck (`docs/slides/GomNang-thuyet-trinh.pptx`, `build-deck.js`, `capture.mjs`), giữ ảnh `docs/slides/img/` làm dự phòng demo; [README](README.md) viết lại theo DOC-05; nhật ký này sắp lại theo thời gian, cùng một khuôn 7 trường, thêm bảng trường hợp AI chưa đủ tốt; [requirements](docs/requirements.md) cập nhật AI-01…AI-05.
- **Verification:** Sau merge 206/206 test (54 domain, 122 backend, 30 frontend); E2E Playwright 25/25 bằng Chrome cài sẵn (`PW_CHANNEL=chrome`): 24 ca đạt ở lượt đầu, ca đầu tiên dừng lúc khởi động Chrome (1 ms, chưa chạy bước nào) và đạt khi chạy lại riêng file `ai-usage.spec.ts`. Kiểm liên kết tương đối trong mọi file `.md` được Git theo dõi: từ 97 liên kết hỏng về 0. Bản deploy Vercel và Render `/health` trả 200 lúc viết README.
- **Modifications:** **Trường hợp AI chưa đủ tốt #18:** các mục 35–39 do Codex viết trỏ tới `docs/implementation-decisions.md`, `docs/evaluation-results.md` và `docs/report/GomNang_Project_Report.docx`, ba file chưa từng có trong Git ở nhánh nào; việc xoá tài liệu còn để lại 97 liên kết hỏng. Đã tạo lại file quyết định nghiệp vụ, trỏ liên kết tài liệu đã xoá sang tài liệu thay thế (ADR-003, bằng chứng US-7/US-9), bỏ liên kết tới log thô đã gỡ nhưng giữ chữ. Khi sắp lại nhật ký chỉ đổi tên trường và thứ tự, không sửa nội dung từng mục; trường thiếu ghi "Entry gốc không ghi".
- **Human review:** An cần xác nhận việc đổi tên test về tên cũ và file quyết định nghiệp vụ dựng lại.

### 43. Gộp thư mục eval, khôi phục ADR của Khanh — 27/10/2026

- **AI Tool:** Claude Code.
- **Task:** Gộp `docs/evaluation/` với `be/evals/` vì cùng ý nghĩa; bộ ADR chỉ còn 3 bản của An, đưa 3 quyết định của Khanh về thành ADR và chuẩn hoá.
- **Prompt key:** `Trong doc có folder evaluation mang ý nghĩa giống với eval trong be, nên gộp lại chung một chỗ; ADR có đầy đủ không khi chỉ lấy 3 cái của An, còn phần của tôi đâu, cần chuẩn hoá lại.`
- **AI Output:** chuyển `docs/evaluation/evaluation-results.md` thành [be/evals/README.md](be/evals/README.md) (thêm sơ đồ thư mục và lệnh chạy), bộ eval RAG sang [be/evals/chat/](be/evals/chat/); chọn `be/evals/` vì script `eval-assessment.ts` đọc bộ ca và ghi kết quả ở đó, không phải sửa code. Viết [ADR-004](docs/adr/004-structured-assessment.md), [ADR-005](docs/adr/005-project-soft-delete.md), [ADR-006](docs/adr/006-receipt-storage.md) theo cùng khuôn 6 mục với ADR của An; [mục lục ADR](docs/adr/README.md) có cột owner; bỏ `docs/implementation-decisions.md`; slide Canva trang 15 đổi thành 6 ADR, 3 về AI.
- **Verification:** Chuyển file bằng `git mv` để giữ lịch sử; tính lại liên kết bên trong các file đã chuyển theo vị trí mới; kiểm liên kết tương đối trong mọi file `.md`: 0 hỏng. Không đổi code nên không chạy lại test.
- **Modifications:** Lệnh thay tên file hàng loạt đã sửa nhầm câu lịch sử ở mục 42 (tên file không tồn tại bị đổi thành `docs/adr/`); đã phát hiện khi rà lại và trả về đúng tên cũ. Nội dung 3 ADR lấy từ ADR-004…006 bản 25/10 trong Git, cập nhật số liệu prompt v4.
- **Human review:** Khanh cần đọc lại ADR-004…006 trước khi bảo vệ; An xác nhận mục lục ADR mới.

### 44. Đo 20 ca chatbot RAG có token, latency và chuẩn hoá báo cáo Word — 27/10/2026

- **AI Tool:** Claude Code.
- **Task:** Chuẩn hoá báo cáo cuối kỳ (bản Word), bổ sung token và latency cho 20 ca chatbot còn để trống, thêm link repo và các tài liệu nộp kèm (README, requirements, AI_USAGE, ADR).
- **Prompt key:** `Chuẩn hoá lại bài báo cáo; bổ sung vào đó 20 ca của chatbox gồm token, latency còn thiếu; bổ sung đủ yêu cầu khi nộp bài cho thầy: link repo github, readme, requirement, ai_usage, adr.`
- **AI Output:** bộ ca [be/evals/chat/cases.json](be/evals/chat/cases.json) (20 câu của phiếu manual-live-v1, có expected status, reasonCode và dữ kiện bắt buộc), runner [eval-chat.ts](be/scripts/eval-chat.ts) gọi `POST /api/chat` thật rồi đọc dòng `chat_requests` của lượt đó, lệnh `npm run eval:chat`; kết quả [chat-202610271257.json](be/evals/chat/results/chat-202610271257.json); bảng §3 của [be/evals/README.md](be/evals/README.md); báo cáo Word cập nhật số liệu v4, bảng 20 ca RAG có token/latency, mục mã nguồn và hồ sơ nộp kèm.
- **Verification:** Chạy trên Docker Compose (qwen3:4b, tắt suy nghĩ, CPU) sau khi nạp 25 dự án mẫu và lập chỉ mục 31 đoạn: **20/20**; 12 ca gọi model trung bình 1908 token vào, 58 ra, 57 embedding, 29,8 giây; 6 ca guard chặn trong 1–2 ms; M19/M20 từ chối sau embedding vì không có nguồn. Đọc lại câu trả lời các ca có dữ kiện (M05–M08, M10) đều đúng nguồn; M11/M12 từ chối, không bịa số tiền hay liên hệ.
- **Modifications:** Dữ liệu Docker ban đầu thiếu dự án Đồng Văn (M07, M08) và chỉ có 6 đoạn index, nên nạp thêm dữ liệu mẫu vào database Docker thay vì đo trên Supabase thật để không ghi log vào dữ liệu thật. Lệnh `docker cp` bị Git Bash đổi đường dẫn `/app/...` và thất bại lần đầu; chạy lại với `MSYS_NO_PATHCONV=1`. Báo cáo Word gốc dài 23 trang, quá giới hạn 20 trang của đề, nên bỏ ngắt trang bắt buộc giữa các chương.
- **Human review:** Nhóm đọc lại báo cáo Word trước khi nộp; An xác nhận số liệu RAG thuộc module của mình.

### 45. Cập nhật API contract giai đoạn 2 từ Jira — 30/11/2026

- **AI Tool:** Codex.
- **Task:** Cập nhật tài liệu API dùng chung để BE và FE triển khai theo Jira.
- **Prompt key:** Cập nhật API contract theo Jira và duy trì bảng khi làm chức năng ảnh hưởng đến tích hợp BE–FE.
- **AI Output:** Đối chiếu Jira với tài liệu và kiểu dữ liệu hiện tại, bổ sung 32 dòng contract liên kết 68 ticket BE/FE. Ghi endpoint, quyền, dữ liệu và lỗi, kèm ba mẫu JSON. [API contract giai đoạn 2](docs/api-contract.md#api-giai-đoạn-2-theo-jira)
- **Verification:** Đã kiểm tra đủ 68 liên kết ticket, 32 dòng bảng, cú pháp ba mẫu JSON và `git diff --check`. Lần này chỉ kiểm chứng tài liệu.
- **Modifications:** Đánh dấu các tên trường do Codex đề xuất và ghi rõ định dạng tải ảnh cùng các chi tiết cần BE/FE thống nhất.
- **Human review:** An yêu cầu cập nhật contract cùng chức năng. BE và FE còn cần thống nhất những mục được đánh dấu trong cột **Cần chốt**.

### 46. Rà ticket và lập kế hoạch dữ liệu dự án, hồ sơ xác minh — 30/11/2026

- **AI Tool:** Codex.
- **Task:** Đọc SCRUM-22/24, chuyển sang In Progress và lập kế hoạch để An duyệt.
- **Prompt key:** Chốt dữ liệu dự án và hồ sơ gửi xác minh, thống nhất schema/DTO và API contract trước khi triển khai BE.
- **AI Output:** Đối chiếu Jira, Word v0.3, Graphify và source. Đề xuất payout, bản chụp từng lần nộp và trình tự triển khai/kiểm thử. Phát hiện quy đổi VND cần đồng bộ cả mục tiêu, đóng góp và khoản chi, cùng giới hạn integer của DB. [Kế hoạch](docs/superpowers/plans/2026-11-30-scrum-22-24.md)
- **Verification:** Jira xác nhận cả hai ticket đã ở In Progress. Đã rà source và cấu trúc kế hoạch, kiểm diff tài liệu. Kiểm thử chức năng sẽ thực hiện khi triển khai.
- **Modifications:** Qua hai vòng hỏi đáp, cập nhật kế hoạch và contract với yêu cầu tài khoản thuộc chủ dự án, danh mục ngân hàng cố định, mục tiêu tiền tối đa 10 triệu VND và xóa thông tin nhận tiền khi bỏ hết nhu cầu tiền. Các tên field, giới hạn chuỗi và phương án migration được ghi rõ là lựa chọn kỹ thuật chờ duyệt.
- **Human review:** An đã xác nhận yêu cầu qua 11 lựa chọn. Kế hoạch kỹ thuật chờ An duyệt trước bước triển khai.

### 47. Triển khai nháp có tài khoản nhận tiền và bản chụp xác minh — 30/11/2026

- **AI Tool:** Codex.
- **Task:** Thực hiện SCRUM-22/24 theo kế hoạch An đã duyệt sau hai vòng hỏi đáp.
- **Prompt key:** Chốt schema/DTO và API contract trước khi làm BE, lưu nháp có thông tin nhận tiền và lưu bản chụp mỗi lần gửi xác minh.
- **AI Output:** Danh mục tám ngân hàng, GET /api/banks, payout có mã ngân hàng/tên chủ/số tài khoản, chuẩn VND và giới hạn 10 triệu mỗi hạng mục. Gửi hồ sơ ghi snapshot và kết quả kiểm cùng transaction trạng thái/audit. Migration 0016/0017 quy đổi mục tiêu/đóng góp/chi, giữ số dư, chặn khoản tiền mới khi dữ liệu cũ chưa sẵn sàng. Thêm lệnh db:deploy:projects với preview/apply. Đồng bộ DTO, mock và dữ liệu mở lại form. [Contract](docs/api-contract.md#contract-2224-đã-triển-khai-kiểm-chứng-local)
- **Verification:** npm test đạt 219/219 (domain 57, BE 132, FE 30), typecheck và build đạt. Kiểm HTTP thật với PGlite cô lập, gồm gửi đồng thời, gửi lại, snapshot bất biến, lỗi audit rollback, quyền đọc, nâng cấp DB 0015 có dữ liệu và chạy lại journal. Build cần chạy lại với truy cập mạng để tải Google Fonts.
- **Modifications:** Review độc lập phát hiện runner deploy cũ chưa hỗ trợ migration mới và giới hạn 30 ký tự của đơn vị cần được giữ. Đã bổ sung runner riêng, giữ giới hạn và kiểm hồi quy. Danh mục v1 chọn tám ngân hàng dùng mã nội bộ ổn định.
- **Human review:** An đã duyệt nghiệp vụ và kế hoạch. Áp dụng migration trên PostgreSQL thật, kiểm verifier đối chiếu tài khoản và nghiệm thu form FE 23/25 còn chờ môi trường/người phụ trách.

### 48. Áp dụng migration dự án lên Supabase — 30/11/2026

- **AI Tool:** Codex.
- **Task:** Xử lý lỗi DATABASE_MIGRATIONS_PENDING khi chạy BE cho SCRUM-22/24.
- **Prompt key:** Người dùng đồng ý áp dụng hai migration 0016/0017 lên database Supabase đang cấu hình.
- **AI Output:** Tạo backup custom-format cho schema public và drizzle, kiểm tra danh mục archive bằng pg_restore, sau đó chạy runner migration trong transaction.
- **Verification:** Runner xác nhận commit 0016/0017 và số dòng các bảng được kiểm giữ nguyên. Preview sau áp dụng cho pending rỗng. Backend khởi động thành công, GET /health trả db ok và GET /api/banks trả 8 ngân hàng.
- **Modifications:** Backup tại be/.data/project-migration-2026-11-30T05-29-02-990Z, archive 264985 byte, chưa diễn tập restore. Chưa kiểm riêng từng khoản tiền đã quy đổi trên database thật.
- **Human review:** An đã đồng ý áp dụng migration. Tiếp tục test các luồng SCRUM-22/24 bằng Postman.

### 49. Rà soát và chuẩn hóa backlog Jira — 30/11/2026

- **AI Tool:** Codex và Atlassian Jira.
- **Task:** Rà chất lượng user story và bổ sung phần nghiệp vụ, tiêu chí hoàn thành, liên kết tích hợp.
- **Prompt key:** Kiểm tra các user story trên Jira, xác định chỗ thiếu DoD hoặc mô tả nghiệp vụ riêng, rồi áp dụng các sửa đổi đã đề xuất.
- **AI Output:** Cập nhật 68 Feature từ SCRUM-14 đến SCRUM-81. Đồng bộ các tiêu chí BE/FE đã phát hiện lệch, viết [DoD chung](docs/definition-of-done.md) và ghi hành vi cần kiểm chứng vào [API contract](docs/api-contract.md#tiêu-chí-tích-hợp-bổ-sung-sau-rà-jira).
- **Verification:** Đọc lại 68/68 Feature từ Jira. Mô tả khớp nội dung gửi và thông tin tiêu đề, trạng thái, loại issue, epic cha khớp trước cập nhật. Đợt này kiểm chứng nội dung Jira và tài liệu.
- **Modifications:** Ghi thao tác tự xóa hội thoại vào SCRUM-62 để khớp phạm vi API SCRUM-61. Ghi điều kiện quyền Agent khi luồng nhận hồ sơ có hiệu lực và giữ thứ tự phát hành ở mục cần chốt.
- **Human review:** Người dùng đã xác nhận áp dụng đề xuất rà soát. Thứ tự phát hành Agent và luồng nhận hồ sơ cần BE/FE thống nhất trước khi tích hợp.

### 50. Làm rõ yêu cầu và lập kế hoạch cập nhật hồ sơ — 30/11/2026

- **AI Tool:** Codex.
- **Task:** Rà SCRUM-79/14, chốt hành vi PATCH và chuẩn bị kế hoạch BE để An duyệt.
- **Prompt key:** An chọn 1A–6A sau vòng hỏi đáp về cập nhật từng field, bio rỗng, field lạ, xuống dòng, tên dùng chung và phạm vi BE.
- **AI Output:** [Kế hoạch SCRUM-79](docs/superpowers/plans/2026-11-30-scrum-79.md) và contract yêu cầu, có migration bio, PATCH theo phiên và tái sử dụng DTO Profile.
- **Verification:** Đối chiếu route/service/repository, DTO hồ sơ, middleware lỗi và luồng Google hiện tại. Đã kiểm diff tài liệu, chưa thực hiện kiểm thử chức năng mới.
- **Modifications:** Ghi lựa chọn kỹ thuật về response Profile, chuẩn hóa CRLF, giới hạn chuỗi và refreshSession cho FE14. Điều kiện tài khoản khóa phụ thuộc SCRUM-67.
- **Human review:** An đã chốt nghiệp vụ, kế hoạch kỹ thuật chờ duyệt trước khi triển khai BE.

### 51. Triển khai API cập nhật hồ sơ SCRUM-79 — 30/11/2026

- **AI Tool:** Codex.
- **Task:** Thực hiện kế hoạch 79 đã được An duyệt, bàn giao contract cho FE14.
- **Prompt key:** Cập nhật từng trường tên/giới thiệu, cấm field ngoài phạm vi và bảo toàn dữ liệu không gửi.
- **AI Output:** PATCH /api/me/profile theo tài khoản trong phiên, chuẩn hóa bio và trả DTO Profile, migration 0018 thêm users.bio, runner db:deploy:profile và request Postman. Tên mới có hiệu lực ở nguồn đọc hiện tại, Google đăng nhập lại giữ tên đã sửa.
- **Verification:** Quan sát test schema/API thất bại trước triển khai rồi qua sau sửa. npm test đạt 227/227 (domain57, BE140, FE30), typecheck/build đạt. HTTP thật trên PGlite kiểm cập nhật từng field, hai request đồng thời, bảo mật dữ liệu và Google fixture. Kiểm nâng cấp DB có user cũ, bio mặc định rỗng và journal chạy lại.
- **Modifications:** Cập nhật fixture auth-migration để kiểm runtime hiện tại sau phần assert migration lịch sử. Runner projects giới hạn áp dụng 0016/17 khi journal có thêm 0018. Review độc lập bị giới hạn sử dụng công cụ, đã tự rà diff và các đường gọi.
- **Human review:** An đã duyệt 1A–6A và kế hoạch. Supabase thật cần áp dụng 0018 riêng. FE14 và kiểm tài khoản khóa theo 67 còn chờ tích hợp.

### 52. Áp dụng migration hồ sơ lên Supabase — 30/11/2026

- **AI Tool:** Codex.
- **Task:** Triển khai migration 0018 của SCRUM-79 sau khi An đồng ý.
- **Prompt key:** Backup, áp dụng migration và kiểm tra lại database/API.
- **AI Output:** Backup public/drizzle, áp dụng users.bio qua runner db:deploy:profile và khởi động BE.
- **Verification:** Commit 0018, giữ 11 user, bio không null. Preview lại pending rỗng. GET /health trả 200/db ok, GET hồ sơ công khai trả bio string, PATCH thiếu token trả 401 AUTH_REQUIRED.
- **Modifications:** Backup tại be/.data/project-migration-2026-11-30T07-34-09-255Z, 271242 byte, đã kiểm danh mục archive, chưa diễn tập restore.
- **Human review:** An đã đồng ý migration. PATCH hợp lệ đã kiểm HTTP trên DB cô lập ở mục 51, thao tác sửa hồ sơ thật chờ An test Postman.

### 53. Chốt phạm vi và lập kế hoạch nhật ký, ẩn dự án — 30/11/2026

- **AI Tool:** Codex.
- **Task:** Rà SCRUM-71/69 và FE72/70, làm rõ quyền và lập kế hoạch.
- **Prompt key:** An chọn1A–5A về mọi trạng thái, quyền chủ/admin, hạn chế ghi mới, lý do/thao tác lặp và RAG.
- **AI Output:** [Kế hoạch71/69](docs/superpowers/plans/2026-11-30-scrum-71-69.md), contract đề xuất và ma trận quyền. Tái sử dụng SSE, kiểm RAG index cũ, log cùng transaction và trigger chỉ ghi thêm.
- **Verification:** Đối chiếu Jira và source admin cấp verifier, canViewProject, đường file, SSE và truy xuất RAG. Kiểm diff tài liệu, chưa triển khai/kiểm thử chức năng mới.
- **Modifications:** Ghi phần nền ảnh hưởng15/18/20/41 và tiêu chí chờ47/49/56. Đề xuất endpoint quản trị, query/pagination, mã lỗi và log cấp verifier giữ request hiện có.
- **Human review:** Nghiệp vụ đã chốt qua1A–5A. Phạm vi kỹ thuật và kế hoạch chờ An duyệt.

### 54. Triển khai nhật ký quản trị và ẩn/khôi phục SCRUM-71/69 — 30/11/2026

- **AI Tool:** Codex, reviewer độc lập, Graphify.
- **Task:** Thực hiện kế hoạch71/69 sau khi An duyệt1A–5A; thống nhất schema/DTO/API contract trước BE.
- **AI Output:** API log/tìm/detail/ẩn/khôi phục; log cùng transaction khi cấp verifier, trigger chỉ ghi thêm; lọc quyền detail/file/SSE/RAG/profile/dashboard, giữ xử lý khoản cũ; migration0019/0020 và runner riêng; 5 request và kịch bản Postman.
- **Verification:** npm test246/246 (domain60/BE156/FE30), typecheck/build đạt; migration DB0018 có dữ liệu chạy lại an toàn; parse58 YAML; diff check và graph update. Chi tiết và giới hạn tại [evidence](docs/evidence/scrum-71-69-verification.md).
- **Modifications:** Reviewer phát hiện hai đường lộ dữ liệu: assessment cũ tham chiếu tên dự án ẩn và kiểm quyền khác snapshot detail. Agent sửa projection lúc đọc, kiểm viewer trên row trả về, thêm regression; reviewer kiểm lại không còn lỗi Critical/Important. Thống nhất đếm lý do theo Unicode code point như DB.
- **Human review:** An quyết định phạm vi/quyền/lý do/RAG qua1A–5A và duyệt triển khai. Chưa nghiệm thu Postman/FE/provider thật, chưa áp dụng Supabase; nhiều kết nối PostgreSQL và các luồng47/49/51/56 cần kiểm tiếp, không ghi hoàn tất thay người dùng.

### 55. Triển khai Supabase cho nhật ký và ẩn dự án — 30/11/2026

- **AI Tool:** Codex, pg_dump/pg_restore18 và runner migration của dự án.
- **Task:** An yêu cầu cập nhật Supabase ngay sau khi duyệt implementation71/69.
- **AI Output:** Sao lưu public/drizzle qua TLS verify-full, áp dụng0019/0020 cùng transaction, cập nhật trạng thái triển khai trong contract/Postman/evidence.
- **Verification:** Archive271333 bytes có SHA256 và pg_restore --list hợp lệ, chưa diễn tập restore. Journal21/21, ba cột ẩn và RLS/hai trigger đúng; giữ nguyên số dòng15 bảng cũ. Repository admin đọc PostgreSQL thật đạt; smoke HTTP health200/db ok, public projects200 và admin thiếu token401. Không seed, không tạo phiên/role hoặc thay đổi nghiệp vụ thật để test. [Evidence](docs/evidence/scrum-71-69-verification.md#triển-khai-supabase-ngày30112026).
- **Human review:** An cho phép triển khai trực tiếp; Postman có phiên admin, FE và provider thật vẫn cần thành viên kiểm. Server smoke dùng cổng tạm và đã đóng, không thay terminal dev của người dùng.

### 56. Chốt kế hoạch và triển khai quyền đọc SCRUM-20 — 30/11/2026

- **AI Tool:** Codex, Superpowers brainstorming/writing-plans/executing-plans, Graphify, Jira và reviewer độc lập.
- **Task:** An chốt1A/2A/3A và yêu cầu từ nay kế hoạch phải giải thích dùng gì, luồng xử lý, file/hàm sửa và hoạt động của biến chính.
- **AI Output:** [Thiết kế20](docs/superpowers/specs/2026-11-30-scrum-20-design.md), [kế hoạch chi tiết](docs/superpowers/plans/2026-11-30-scrum-20.md), shared DTO permissions và projection lọc hồ sơ riêng ở BE/mock. Ghi quy ước kế hoạch vào AGENTS.md cục bộ; cập nhật contract, hai request và [kịch bản Postman](docs/postman-scrum-20.md), Jira20 sang In Progress.
- **Verification:** Đối chiếu ticket20/FE21, DA-03/QT-08/claim38 và các caller thật. Quan sát test đỏ trước thay đổi tương ứng, full npm test261/261 (domain66/BE162/FE33), typecheck/build đạt; parse60 YAML và diff check đạt. Reviewer độc lập không phát hiện Critical/Important, tự chạy54 test mới/regression đạt. [Evidence](docs/evidence/scrum-20-verification.md).
- **Modifications:** Tách raw ProjectDetailData khỏi HTTP ProjectDetail để tránh lộ field qua response POST/PUT; reuse domain rules, giữ COI/69/payout22/24; tách quyền/trạng thái khỏi validate payload để tính permissions. Rà thêm assessmentB tham chiếu draftA để lọc quyền từng project ởdetail/queue. Reject vềdraft làm verifier mất quyền nên trả ack200/accessLost và shared union thay vì lộdraft hoặc báo404 sau commit.
- **Human review:** An chốt1A/2A/3A và duyệt kế hoạch trước code. FE21 doKhanh, claim38/luồng tiền khác không tự mở rộng. Không migration hay sửa dữ liệu Supabase ở20; Postman có phiên, FEUI/cache/redirect và provider thật chưa nghiệm thu thay thành viên.

### 57. Chốt kế hoạch và triển khai danh sách/hồ sơ công khai SCRUM-18/15 — 30/11/2026

- **AI Tool:** Codex, Superpowers brainstorming/writing-plans/executing-plans, Jira, Graphify; reviewer độc lập được gọi nhưng bị giới hạn sử dụng trước khi hoàn tất.
- **Task:** An chọn1A/2A: stats trên mọi dự án đủ điều kiện công khai, trang vượt phạm vi về trang cuối; yêu cầu kế hoạch giải thích dùng gì, file/hàm và biến.
- **AI Output:** [Thiết kế18/15](docs/superpowers/specs/2026-11-30-scrum-18-15-design.md), [kế hoạch chi tiết](docs/superpowers/plans/2026-11-30-scrum-18-15.md), helper raw/SQL chung, nguồn public-profile riêng và testmatrix. Cập nhật contract/Postman, Jira18/15 sang In Progress trên nhánh An_feature_scrum18_15.
- **Verification:** Quan sát đỏ ở helper chưa có, public-source chưa có và lỗi mock tính deleted vào stats/page. npm test273/273 (domain69/BE168/FE36), typecheck/build đạt; parse60 YAML và diff check đạt. HTTP/PGlite kiểm hide/restore thật, whitelist/profile/PATCH và dashboard riêng. Reviewer rà source bước đầu chưa thấy lỗi nghiêm trọng nhưng chưa kết luận full review vì quota; agent chính tự đối chiếu diff/callsite/test tiếp. [Evidence](docs/evidence/scrum-18-15-verification.md).
- **Modifications:** Phân biệt public DTO với raw flags trước map; thêm deletedAt tùy chọn ở raw row và mapper/seed; PATCH79 cùng nguồn GETpublic, giữ dashboard riêng để đối soát. Phần lọc đã có69 được giữ và kiểm, không ghi toàn bộ là mới. Không thay công thức confirmedUnits/cancelled/query/sort hiện có.
- **Human review:** An đã quyết định1A/2A và duyệt kế hoạch trước code. Review độc lập đầy đủ, FE19, Postman và PR/human acceptance còn chờ. Không migration, kết nối hoặc ghi dữ liệu Supabase ở nhóm này; chưa commit/merge thay người dùng.

### 58. Kế hoạch và triển khai phần SSE của SCRUM-41 — 01/12/2026

- **AI Tool:** Codex, Superpowers brainstorming/writing-plans/executing-plans, Jira, Graphify và một reviewer độc lập.
- **Task:** An chọn1A làm SSE trước/ảnh chờ51 và2A giữ lần ẩn để stream người ngoài vẫn đóng dù restore nhanh; yêu cầu kế hoạch file/hàm/biến trước code.
- **AI Output:** [Thiết kế41](docs/superpowers/specs/2026-12-01-scrum-41-design.md), [kế hoạch chi tiết](docs/superpowers/plans/2026-12-01-scrum-41.md), contract/type trước logic BE; typed bus project-hidden sau commit, pendingHide/hideVersion, listener trước auth, kiểm quyền tuần tự và cleanup. Thêm test, request guest và [Postman](docs/postman-scrum-41.md).
- **Verification:** Test mới tái hiện lỗi trước sửa; full suite cuối290/290 (domain69/BE185/FE36), typecheck/build đạt. Reviewer phát hiện UUID hoa/thường, quyền admin cũ và auth trước listener; đã thêm test RED rồi sửa GREEN, không re-review sau fix. YAML61 file parse được; [evidence](docs/evidence/scrum-41-verification.md) ghi giới hạn Graphify và nghiệm thu còn chờ.
- **Modifications:** Giữ sáu frame/data chỉprojectId; chuẩn hóa khóa UUID nội bộ, xác thực lại nếu hide chen trong await. Bỏ optionalAuth trùng của SSE, UUID sai ưu tiên404 trước token sai; rotation chờ kiểm quyền đang chạy. Không gộp51 hoặc thêm publicImage giả.
- **Human review:** An quyết định1A/2A và duyệt kế hoạch trước code. Jira41 In Progress; FE42, ảnh51, Postman và An nghiệm thu còn chờ, chưa hoàn tất DoD41. Không migration/Supabase hoặc commit/merge thay người dùng.

### 59. Phân nhóm backlog và đưa đợt 1 lên board — 01/12/2026

- **AI Tool:** Codex và Jira connector.
- **Task / Human decision:** An duyệt chia 51 ticket còn lại thành hai đợt; sau khi xem board, làm rõ cần 31 ticket đợt 1 hiện trong cột To Do của Sprint 0 đang chạy.
- **AI Output:** Đối chiếu phụ thuộc và chia 7 nhóm: hồ sơ/xác minh, sửa dự án công khai, đối soát tiền, thu chi/điều hành thuộc đợt 1; quản trị, Agent/hội thoại và giám sát AI thuộc đợt 2. Ban đầu đưa đợt 1 vào Sprint 1; sau yêu cầu làm rõ đã chuyển đúng31 ticket sang SCRUM Sprint 0 (ID 2), giữ To Do.
- **Verification:** Đọc lại dữ liệu board: cột To Do của Sprint 0 có đúng31 ticket đợt 1, không thiếu/thừa; không còn ticket đợt 1 trong Sprint 1. Danh sách gồm16 BE/15 FE, đợt 2 giữ nguyên. Đây là kiểm chứng sắp xếp công việc, không phải nghiệm thu chức năng.

### 60. Hồ sơ xác minh và lịch sử nộp SCRUM-34/36 — 01/12/2026

- **Công cụ và yêu cầu** · Codex, Jira, Graphify, Superpowers và reviewer độc lập. Làm BE cho màn xác minh và lịch sử của SCRUM-35/37.
- **Đóng góp** · Cập nhật contract, schema và DTO trước logic BE. Thêm chế độ xác minh, API lịch sử, migration 0021 và quyết định ghi cùng transaction với trạng thái và audit. Giữ bản chụp bất biến và chặn kết quả AI ghi sang lần nộp mới. [Kế hoạch](docs/superpowers/plans/2026-12-01-scrum-34-36.md) · [Postman](docs/postman-scrum-34-36.md).
- **Quyết định của An** · Giữ GET thường theo quyền chủ, dùng view riêng để kiểm xung đột, trả 409 cho POST trên hồ sơ vừa bị trả và cho verifier đọc lịch sử sau công khai. An duyệt kế hoạch trước code.
- **Kiểm chứng** · Kiểm qua HTTP/PGlite quyền, hai lần nộp, quyết định đồng thời, rollback, AI trả trễ và migration từ 0020. Reviewer giúp siết ràng buộc lý do khi ghi SQL và sửa hai điểm trong tài liệu tích hợp. Theo yêu cầu tiếp theo của An, đã sao lưu và áp dụng 0021 lên Supabase. Đọc lại xác nhận journal 22/22, giữ số dòng 16 bảng và BE smoke qua. FE/Postman có phiên chờ nghiệm thu. [Kết quả chạy và triển khai](docs/evidence/scrum-34-36-verification.md).

## 01/12/2026 · Kế hoạch xác minh, sửa dự án công khai và khai báo tiền

- **Yêu cầu và công cụ.** An yêu cầu Codex viết kế hoạch riêng cho SCRUM-38, 32, 39, 43 và 45 để duyệt trước khi làm BE.
- **Đóng góp.** Codex đối chiếu mô tả của 5 ticket BE và 5 ticket FE với contract và các điểm vào trong source. Năm kế hoạch ghi rõ transaction, DTO, quyền, dữ liệu cũ và ca kiểm thử. [Danh mục kế hoạch](docs/api-contract.md#tiến-độ-triển-khai-ngày-01122026)
- **Quyết định của An.** Khi dự án bị ẩn, tạm khóa gửi bill và chỉ hiện thông báo cho người đã tham gia. An chốt người góp bấm “Tôi đã góp tiền”, nhập số tiền và gửi ảnh bill. Chủ tự đối chiếu rồi xác nhận. An duyệt các đề xuất về schema, mã lỗi và cách phối hợp phát hành trước khi triển khai.
- **Kiểm chứng.** Đối chiếu tài liệu với route/service hiện có và kiểm các liên kết kế hoạch trong repo. Kiểm thử API, migration và nghiệm thu FE là các bước triển khai sau khi kế hoạch được duyệt.

## 01/12/2026 · Cập nhật đặc tả yêu cầu phần mềm GomNang

- **Công cụ và yêu cầu.** An yêu cầu Codex soạn SRS Word mới theo bố cục SRS cũ, dùng bảng chức năng v0.3, các quyết định đã trao đổi và các ticket liên quan làm căn cứ.
- **Đóng góp.** Đọc hai bản Word, đối chiếu contract và Jira, hỏi các điểm còn thiếu, tổng hợp 75 chức năng, 16 ca nghiệm thu và truy vết theo phạm vi có bằng chứng. SRS ghi riêng chênh lệch yêu cầu ảnh giữa quyết định mới và các ticket hiện hành. [SRS v2.0](docs/GomNang_SRS_v2.0.docx)
- **Quyết định của An.** Giữ bìa cũ. Chủ dự án kiêm phụ trách tài chính. Verifier kiểm thông tin ngân hàng trong hồ sơ, có thể trả kèm lý do. Công khai ảnh giao dịch sau xác nhận và chứng từ chi khi lưu có hiệu lực, với phạm vi bản này chưa có bước che thông tin. Chưa đưa thao tác sửa/xóa khoản chi vào bản này.
- **Kiểm chứng.** Kiểm ZIP/XML, 15 mục cấp một, 75 mã chức năng duy nhất, 16 ca nghiệm thu, 45 liên kết mục lục, bìa và thông số trang khớp bản gốc. Bản xem trước chưa xuất được trong phiên này. Các kết quả chạy phần mềm trích theo evidence hiện có.

## 01/12/2026 · Triển khai SCRUM-32

- **Yêu cầu và công cụ.** An duyệt đề nghị sửa dự án công khai và chốt phần gửi bill chỉ cần số tiền và ảnh. Codex cập nhật API, migration, banner và mẫu kiểm local.
- **Đóng góp.** Giữ ID nhu cầu, kiểm lại số đã nhận trong transaction duyệt, lưu nguồn của tài khoản đã được xác minh. Subagent rà quyền và phát hiện mã lỗi chủ thường tự duyệt. Codex sửa và kiểm cả hai vai của chủ.
- **Kiểm chứng.** Ca HTTP/PGlite kiểm rollback, tranh duyệt, lọc audit, thời hạn banner và backfill có bằng chứng. Typecheck đạt. [Kế hoạch và kết quả](docs/superpowers/plans/2026-12-01-scrum-32.md)

## 01/12/2026 · Triển khai SCRUM-39

- **Yêu cầu và công cụ.** An duyệt cấm chủ tự góp và chỉ chủ được xác nhận khoản đã bàn giao của người khác. Codex đồng bộ luật dùng chung, service, adapter mẫu và caller FE.
- **Đóng góp.** Kiểm trạng thái khi ghi và phát SSE sau commit. Subagent rà điều kiện trên UI và thứ tự trả lỗi. Giữ mã vòng đời và mã xác nhận tiền cũ.
- **Kiểm chứng.** Ca domain và HTTP kiểm khoản của thủ quỹ cũ và hai lượt xác nhận đồng thời. [Kế hoạch và số liệu](docs/superpowers/plans/2026-12-01-scrum-39.md)

## 01/12/2026 · Triển khai SCRUM-43

- **Yêu cầu và công cụ.** An duyệt hướng dẫn chuyển khoản theo hạng mục và thông báo dự án ẩn cho người đã tham gia. Codex kết nối API, migration, thẻ hướng dẫn và dashboard.
- **Đóng góp và quyết định.** Dùng sequence riêng cho mã dự án và mã người dùng. Subagent đối chiếu bằng chứng duyệt tài khoản, quyền đọc và quan hệ với nút gửi bill của 45.
- **Kiểm chứng.** HTTP/PGlite kiểm hai người góp, tài khoản đổi, quyền khi ẩn và hạng mục được phép gửi bill. Workspace 309/309 và typecheck đạt.

## 01/12/2026 · Triển khai SCRUM-45

- **Yêu cầu và công cụ.** An yêu cầu người góp chỉ cần số tiền và bill. Codex nối form với API, kiểm upload, dữ liệu riêng và retry.
- **Đóng góp và quyết định.** Tái dùng kho file PostgreSQL. Thêm mục đích file để bill gốc không đi qua quyền chứng từ chi. Lưu khoản chờ và ảnh trong cùng giao dịch, chỉ thêm dòng vào dashboard riêng.
- **Kiểm chứng.** Workspace 310/310, typecheck và Playwright 375 px đạt. Ca HTTP kiểm retry đồng thời, trùng ảnh, 3 MiB, rollback và quyền đọc. [Kế hoạch](docs/superpowers/plans/2026-12-01-scrum-45.md)

## 01/12/2026 · Rà soát tích hợp năm ticket

- **Yêu cầu và công cụ.** An yêu cầu Codex và subagent rà cả năm nhánh rồi sửa các điểm ảnh hưởng nghiệp vụ hoặc việc đọc code.
- **Đóng góp.** Sửa thứ tự kiểm quyền giữ hồ sơ, vòng đời chốt sổ khi còn bill, nguồn xác minh tài khoản, độ phủ của nhu cầu tiền và quyền trong mock. Ghi file, lý do và ca kiểm trong [ghi chú rà soát](docs/evidence/scrum-38-32-39-43-45-review.md).
- **Quyết định và kiểm chứng.** An duyệt các quy tắc nghiệp vụ cho năm ticket, gồm form chỉ hỏi số tiền và ảnh bill, sau đó giao rà và sửa tự động. Kiểm tại máy đạt 311/311 test, typecheck và build FE. Playwright qua 13 ca ở lượt chung và ca còn lại khi chạy riêng.

## Giới hạn kiểm chứng và xác nhận của thành viên

Các checks hiện có được ghi ngày 25/10/2026 tại [verification](docs/evidence/verification.md). Chưa chạy lại toàn bộ backend API/RAG, E2E, build/typecheck, provider thật hoặc deploy trong lần kiểm này. Test xanh ở các nhóm riêng không đồng nghĩa toàn dự án đạt.

Khanh chịu trách nhiệm frontend, An backend; mỗi người cần tự xác nhận nội dung module mình trước nộp. Không có ghi nhận hoàn tất human review chỉ từ kết quả tự động. Khi review, phải giải thích được đường đi request, lý do sửa các lỗi ở mục 3/5/6 và giới hạn RAG ở mục 7. Chỉ thêm entry khi có thay đổi đáng kể, ghi kết quả kiểm tra cụ thể và phần sửa thực tế; không cần lưu mọi prompt.

Cập nhật 27/10/2026: lần kiểm gần nhất là `npm test` 206/206 sau khi gộp An_Newtech và eval người gác cổng v4 20/20 (mục 41, 42); E2E 25/25. US-8 do Khanh làm cả BE và FE, An review.

## 01/12/2026 · Đồng bộ phân quyền và luồng xác minh

- **Yêu cầu và công cụ.** An chốt chỉ User tạo, điều hành và tham gia dự án, Verifier duyệt/trả trực tiếp từ hàng chờ, Admin quản trị và cấp Verifier bằng tài khoản riêng. Codex cập nhật tài liệu và Jira trước khi thay đổi code.
- **Đóng góp.** Cập nhật API contract mục tiêu, yêu cầu, sổ quyết định và tham chiếu kế hoạch/Postman. Sửa 22 mục Jira, gồm 5 Epic và 17 Feature. Lưu SRS và bảng thao tác Word thành bản có hậu tố ngày vì các file nguồn đang bị khóa.
- **Kiểm chứng.** Đọc lại 22 mục Jira, đối chiếu tên, nội dung, trạng thái và loại issue. Kiểm 42 đoạn SRS và 12 đoạn bảng thao tác trong XML Word. Chưa kiểm bố cục từng trang vì thiếu LibreOffice và Word COM không mở được trong phiên này.
- **Kế hoạch triển khai.** An chọn nhánh role, kiểm xung đột theo ID tài khoản, duyệt từng trường hợp dữ liệu cũ và bắt buộc gửi số lần nộp hoặc null cho hồ sơ legacy. Codex đối chiếu schema, transaction, caller FE/Postman và các commit 32–45 để viết [kế hoạch chờ duyệt](docs/superpowers/plans/2026-12-01-phan-quyen-va-duyet-truc-tiep.md). Kiểm kê DB và kiểm thử chức năng thuộc đợt triển khai.
- **Bổ sung vào kế hoạch.** An chọn ghi riêng khoản chủ tự đóng góp. Codex cập nhật sổ quyết định, contract mục tiêu và ca kiểm tổng thu/tiến độ đúng một lần khi gửi lại.

- **Triển khai và kiểm tra.** An chọn tiền tự góp bắt buộc ảnh, hiện vật/công sức không cần ảnh. Codex cập nhật API, form, SRS, bảng chức năng, 8 ticket Jira và bảng theo dõi. API kiểm chứng chủ tự góp đúng một lần khi gửi lại cùng khóa, kiểm vai và lần nộp hồ sơ. Bộ test nhánh role đạt 80 domain, 194 BE và 37 FE. Ghi 10 quan hệ dữ liệu cũ vào kế hoạch để An quyết định trước phát hành.

- **Tích hợp với phân quyền mới.** Codex hòa giải SCRUM-32, 39, 43, 45 trên nhánh riêng và kiểm lại các đường duyệt hồ sơ, duyệt đề nghị sửa, cam kết và khai tiền. An chọn ảnh bắt buộc cho tiền tự góp. Qua rà soát, bổ sung giải mã ảnh, kiểm quyền trước upload và sử dụng đúng DTO chi tiết khi so sánh đề nghị. Kiểm thử API xác nhận tiền tự góp cộng vào sổ thu đúng một lần. Các số liệu cục bộ và dữ liệu cũ cần An review nằm trong bảng tiến độ.

- **Đồng bộ contract ngày 02/12/2026.** An chọn `1B, 2A, 3B, 4A, 5A, 6A, 7B` và duyệt triển khai trên nhánh tích hợp. Codex dùng chung luật mục tiêu và chỉ tiêu, gắn lỗi FE theo payload, đồng bộ mock gửi lại bill và điều kiện mở màn tiền. Rà soát độc lập phát hiện và dẫn đến ca kiểm mock duyệt dự án đã đóng hoặc bản công khai đã đổi. Cập nhật contract, SRS và dữ liệu mẫu Postman. Kiểm thực tế đạt 327 ca domain/BE/FE, 13 ca Playwright, typecheck và build. [Kế hoạch và kiểm chứng](docs/superpowers/plans/2026-12-02-dong-bo-api-contract-phuong-an-a.md)

- **SCRUM-26 ngày 02/12/2026.** An chọn 1A, 2A, 3A và 4B và duyệt triển khai trên `An_feature_scrum26`. Codex đối chiếu Jira, Graphify và caller FE, cập nhật API contract, luật đăng cho chủ dự án, mock và nhãn bài cũ. Rà soát độc lập làm rõ hai mã lỗi xác thực và ca Playwright. Kiểm thực tế đạt 330 ca domain/BE/FE, ca Playwright SCRUM-26 và 13 ca hồi quy qua các lượt chạy, typecheck và build. [Kế hoạch và kiểm chứng](docs/superpowers/plans/2026-12-02-scrum-26.md)

- **SCRUM-47 và SCRUM-16 ngày 02/12/2026.** An chọn 1A, 2A, 3A và 4A, duyệt code và kiểm thử BE trên `An_feature_scrum26`. Codex đối chiếu caller FE, cập nhật contract, thêm migration 0028, hàng chờ riêng, xác nhận có khóa và việc đối soát. Rà soát độc lập dẫn đến dùng chung giới hạn tổng VND cho bill, tiền tự góp và cam kết cũ, đồng thời dùng cùng snapshot cho số thu và số việc. Kiểm thực tế đạt 208 ca BE, 84 ca domain, typecheck BE và kiểm migration PGlite với khoản cũ. Bộ test đối soát đạt 6/6 trên PostgreSQL 18 tạm, gồm hai request xác nhận đồng thời qua pool nhiều kết nối. Luồng qua FE thuộc đợt tích hợp sau. [Kế hoạch và kiểm chứng](docs/superpowers/plans/2026-12-02-scrum-47-16.md)

- **SCRUM-49 và SCRUM-51 ngày 02/12/2026.** An duyệt 1B, 2A, 3B và phạm vi code/test BE trên `An_Feature_Scrum49,51`. Codex đối chiếu Jira và caller FE, cập nhật API contract, thêm migration 0029/0030, luồng nộp lại/rút, ảnh đã che và lịch sử công khai. Review độc lập phát hiện sự kiện hàng chờ phát ra phiên công khai. Codex thêm kiểm thử và giới hạn sự kiện của thao tác riêng cho chủ. Kiểm thực tế đạt 210 ca BE, 84 ca domain, typecheck BE, nâng migration từ 0028 trên PGlite có khoản xác nhận cũ và hai kịch bản trọng tâm trên PostgreSQL 18 tạm với nhiều kết nối. Flow FE thuộc đợt tích hợp. [Kế hoạch và kiểm chứng](docs/superpowers/plans/2026-12-02-scrum-49-51.md)

- **SCRUM-53 và SCRUM-55 ngày 02/12/2026.** An chốt 1A, 2A và duyệt triển khai BE. Codex cập nhật schema request, API contract, luồng ghi chi có hiệu lực ngay và quyền đọc chứng từ trên nhánh hiện tại. Review độc lập phát hiện khả năng đọc file lịch sử gắn nhầm dự án, dẫn đến bước chặn và test hồi quy. Kiểm thực tế đạt 212 ca BE, 84 ca domain, typecheck BE và hai kịch bản trên PostgreSQL 18 tạm. Mock và kiểm luồng FE thuộc đợt tích hợp. [Kế hoạch và kiểm chứng](docs/superpowers/plans/2026-12-02-scrum-53-55.md)

- **SCRUM-30 ngày 02/12/2026.** An chốt 1B, 2A và duyệt triển khai BE. Codex cập nhật API hủy, thêm migration 0031 và kiểm phương án xử lý dưới khóa dự án. Giữ quyền xác nhận bill cũ sau hủy và lịch sử khoản đã nhận. Rà hồi quy dẫn đến sửa ba fixture migration lịch sử. Kiểm thực tế đạt 218 ca BE, 84 ca domain, typecheck BE, 6 ca trên PostgreSQL 18 tạm và kiểm nâng từ 0030 với dự án đã hủy. FE thuộc đợt tích hợp. [Kế hoạch và kiểm chứng](docs/superpowers/plans/2026-12-02-scrum-30.md)

## 03/12/2026 · Tích hợp Nhóm 1 (SCRUM-31, 33, 54)

- **Công cụ và yêu cầu.** Claude Code tích hợp FE với API đã merge sau khi An duyệt kế hoạch; giữ phạm vi Nhóm 1 và dùng lại design system tham chiếu Pinterest.
- **Đóng góp.** Đồng bộ điều kiện bắt buộc phương án hủy, trạng thái hàng chờ và xử lý xung đột duyệt, quyền và hiệu lực ghi chi; cập nhật hợp đồng API, ca Playwright và hướng dẫn người dùng. Không sửa logic BE hoặc migration.
- **Kiểm chứng.** Số liệu và giới hạn kiểm thử ghi tại [kế hoạch tích hợp](docs/ke-hoach/2026-12-03-nhom-1.md#verification).

### Tích hợp Chat Input Guard vào main (03/12/2026)

- **Công cụ và yêu cầu** · Codex và Graphify. An yêu cầu giữ bản chatbot hiện tại, merge local và duyệt chuyển migration Guard sang 0032.
- **Đóng góp** · Kết hợp Guard ba tầng với kiểm tra nguồn công khai trước khi trả lời của main. Cập nhật runner, test fixture và API contract.
- **Kiểm chứng** · Trên PGlite tạm, migration từ journal 32 lên 33 giữ dữ liệu log và RLS, chấp nhận trạng thái clarification. Kết quả eval model trong be/evals được ghi từ nhánh trước khi tích hợp.


### Trả lời lời chào chatbot (05/12/2026)

- Codex triển khai theo lựa chọn của An: khớp toàn bộ tin nhắn với danh sách lời chào cố định, trả lời sau khi kiểm tra secret. Câu có thêm yêu cầu tiếp tục qua Guard và RAG. Cập nhật contract, widget và test HTTP hồi quy.


### Cập nhật yêu cầu theo dõi Chatbot RAG (05/12/2026)

- Codex dùng Graphify và đối chiếu ticket Jira với mô tả chức năng và SRS. Người dùng duyệt giữ nguyên văn câu hỏi/lời đáp 90 ngày, thêm timing từng tầng và chỉ ẩn ba cột model/prompt trên UI.
- Cập nhật tài liệu và tiêu chí nghiệm thu TD-01, TD-02, TD-03, TD-05. Quyền đọc của Admin và audit theo C7. Đây là phạm vi chờ triển khai.

### Triển khai theo dõi lượt Chatbot RAG (05/12/2026)

- An duyệt lưu nguyên văn trong 90 ngày và chốt Admin đọc câu hỏi trực tiếp trong bảng, đọc lời đáp khi mở chi tiết. Codex triển khai xác thực, lưu nội dung riêng, dọn hết hạn và thời gian tám tầng. Ba cột model/prompt được ẩn khỏi bảng Chat, các trường vẫn có trong DB và API metadata.
- Codex dùng Graphify và rà soát độc lập. Bổ sung kiểm ký tự không lưu được trong PostgreSQL và thu hồi quyền trực tiếp của anon/authenticated trên bảng nội dung. Đối chiếu hành vi, schema và phát hành trong [kế hoạch](docs/superpowers/plans/2026-12-05-admin-chat-tracking.md) và [API contract](docs/api-contract.md#mở-rộng-theo-dõi-lượt-chatbot-rag).
- Kiểm qua Edge đạt 13 ca quản trị AI và hồi quy Chat. Typecheck đạt. Kiểm tích hợp trên PGlite tạm gồm quyền Admin, giữ nguyên văn, lỗi trước khi có lời đáp, số liệu cũ và mốc 90 ngày. Test mock frontend vẫn có hai lỗi sổ thu chi xuất hiện cả trên main tại `5b77add`.
### Cập nhật yêu cầu Agent User và Verifier (05/12/2026)

- Codex đối chiếu SRS, Jira và các điểm vào nghiệp vụ qua Graphify. An chốt User xác nhận đăng ký góp vật phẩm/công sức và báo bàn giao từ hai vị trí. Verifier tự chọn Duyệt hoặc Trả hồ sơ rồi xác nhận gửi.
- Đồng bộ yêu cầu trong SRS, bảng chức năng, API contract giai đoạn 2 và SCRUM-56–60, SCRUM-63/64. Đã kiểm cấu trúc DOCX, nội dung yêu cầu và phản hồi cập nhật Jira. Chưa triển khai hoặc kiểm thử tính năng.
### Kế hoạch kiến trúc Agent (05/12/2026)

- Codex đối chiếu source qua Graphify và viết kế hoạch cho một ô chat, tám tool và xác nhận riêng. An chốt danh sách tool, Ollama tool calling và bản nháp trong PostgreSQL. Có bản đề xuất API, quyền và kiểm thử, chờ An duyệt trước khi triển khai.
### Chốt phạm vi và viết kế hoạch chi tiết Agent (05/12/2026)

- Codex dùng Matt Pocock Grilling để làm rõ ngữ cảnh, chỉnh nháp, guard và quyền Admin. An chốt Admin mở trực tiếp nguyên văn lượt Agent và các tool đã gọi, cùng thời hạn nháp 15 phút và biên nhận 24 giờ.
- Đồng bộ SRS, bảng chức năng, contract, SCRUM-56–60, SCRUM-63/64, SCRUM-76/77 và kế hoạch theo sáu task. Kiểm lại cấu trúc DOCX, nội dung Jira và thay đổi tài liệu. Chưa triển khai logic hoặc chạy kiểm thử ứng dụng.

### Triển khai Agent User và Verifier (05/12/2026)

- An duyệt triển khai theo kế hoạch sáu task. Codex dùng Graphify, test trước và Playwright để tích hợp tám tool vào ChatWidget, hai điểm báo bàn giao, thẻ nháp có xác nhận riêng, ReviewPanel theo lần nộp và tab theo dõi Agent của Admin.
- Xác nhận dùng transaction cùng nghiệp vụ, audit và biên nhận. Rà soát phát hiện lựa chọn Verifier có thể được gửi lại trong lượt sau và Guard thiếu ngữ cảnh màn hình. Đã thêm ca đổi Duyệt sang Trả, sửa phạm vi Judge và kiểm bằng classifier cùng Ollama thật.
- Playwright Edge đạt 16/16 ca Agent và hồi quy Chat/Admin. Typecheck và build đạt. Bản đo `qwen3:4b` với guard fixture đạt 9/9. Bộ đo guard thật đạt 7/9 trước hiệu chỉnh và hai ca còn lại đều qua ở lượt chạy lại tập trung. Ca RAG dùng trích đoạn đã kiểm khi câu tổng hợp của model chưa hợp lệ. Hai test mock thu chi/chứng từ đã lỗi từ baseline. Migration 0034/0035 được kiểm trên PGlite thử nghiệm. Kết quả từng bước nằm trong [kế hoạch Agent](docs/superpowers/plans/2026-12-05-agent-user-verifier.md).
- Theo yêu cầu tiếp theo của An, Codex sao lưu schema `public` và journal `drizzle`, kiểm danh mục backup rồi áp dụng 0034/0035 lên Supabase. Kết nối mới xác nhận journal 36/36, năm bảng bật RLS, bốn index và 13 ràng buộc. Công việc triển khai này giới hạn ở DB.
- Theo yêu cầu của An, Codex chạy lại toàn bộ bộ eval Agent với classifier và Judge thật cùng `qwen3:4b`. Đạt 9/9, p50 32,64 giây, p95 74,38 giây. Ca hướng dẫn đạt qua trích đoạn đã kiểm. Phép đo dùng PGlite tạm và embedding fixture. Đã ghi kết quả từng ca vào kế hoạch.
- Ngày 06/12/2026, An chọn gộp lượt Agent và RAG vào cùng bảng Request gần nhất. Codex dùng các API Admin hiện có để gộp và lọc theo thời điểm, giữ hộp chi tiết cho từng loại lượt. Playwright trên Edge qua 10/10 ca Agent và quản trị AI.

### 06/12/2026 · Kế hoạch lịch sử User và gộp yêu cầu Agent

- An chọn giữ việc đang chờ khi đổi chủ đề, tiếp tục được trên thiết bị khác, triển khai lịch sử cho User và cho đọc tin cũ còn hạn. Nội dung tự xóa theo phiên sau 90 ngày.
- Codex dùng Grilling và Writing Plans, đối chiếu schema 0035, route chat/nháp, caller User/Admin và job retention để viết [kế hoạch sáu bước](docs/superpowers/plans/2026-12-06-agent-user-history.md). Kết quả của lượt này là tài liệu thiết kế chờ duyệt; các ca kiểm thử trong kế hoạch dành cho lượt triển khai.

- Triển khai theo lựa chọn 1A/2A/3B/4A của An. Codex cập nhật contract, migration 0036, mã backend và giao diện cho lịch sử xuyên suốt của User và bảng Admin. Review phát hiện ca retry và ngữ cảnh có thể gộp sai; đã sửa và thêm kiểm tra. Kết quả ở DB thử: 25/25 test backend liên quan, Edge 11/11, typecheck và build qua. Eval Ollama + Guard thật đạt 9/9 ca nghiệp vụ và 2/2 ca phân nhóm sau khi sửa. An quyết định phát hành và áp migration lên môi trường dùng thực tế.

- Theo yêu cầu của An, Codex kiểm bản sao lưu và áp migration 0036 lên Supabase. Kết nối mới xác nhận journal 37/37, hai bảng bật RLS, sáu index và năm ràng buộc. Số dòng lượt, nội dung và nháp cũ được giữ. Codex cập nhật rồi đọc lại 11 ticket Jira, sửa hai tài liệu Word và đồng bộ contract cùng các tài liệu liên quan. Quyết định về quyền và thời hạn lưu dùng lựa chọn 1A/2A/3B/4A của An.

### 06/12/2026 · Khanh gộp main mới của An và hoàn thiện Nhóm 2, 3

- Claude gộp `origin/main` (Agent, guard, lịch sử User) vào nhánh `feature/fe-scrum-group-1-3`. Phần Nhóm 6 và Nhóm 7 làm cục bộ trước đó trùng hoặc trái với quyết định mới của An trong SCRUM-61/62/76/77 (User chỉ đọc lịch sử, Admin mở chi tiết không cần lý do), nên đã bỏ và giữ bản của An.
- Giữ Nhóm 2 (khóa/mở khóa, danh sách tài khoản) và Nhóm 3 (báo cáo dự án), gộp hai migration cũ thành `0037` nối sau `0036`. Bổ sung lọc loại báo cáo, bộ lọc trên URL, banner "Tài khoản đã bị khóa" và tự chuyển về đăng nhập. Kiểm chứng: domain 85/85, BE 300/301 (ca đo thời gian của guard eval chập chờn khi chạy song song, chạy riêng 9/9), FE 47/47, typecheck, build, Playwright Chrome 20/20 trên DB cô lập. Chưa áp `0037` lên Supabase.
- Theo yêu cầu của Khanh, Claude thêm script `db:deploy:account-reports` theo mẫu script guard của An (khóa, sao lưu `pg_dump` qua Docker, kiểm dữ liệu cũ không đổi) và áp migration 0037 lên Supabase: journal 38/38, dữ liệu giữ nguyên. Sau đó merge nhánh vào main.
- Claude bổ sung phần còn thiếu của SCRUM-74/75/77 trên nền theo dõi Agent của An: khối `agent` trong `GET /api/admin/ai-usage`, API `GET /api/admin/ai-usage/agent/tool-calls` có lọc tool/kết quả/vai trò, thẻ Agent và tab **Nhật ký tool** trên trang Mức sử dụng AI. Sửa hai e2e của An bị lệch do menu admin gom vào nút menu và vùng thẻ đổi tên. Kiểm chứng: domain 85, FE 47, BE 302, Playwright agent/ai-usage/chat/realtime/auth đều đạt.


### 07/12/2026 · Dashboard hoạt động AI cho Admin

- An duyệt mockup và lựa chọn 1A–6A, sau đó bỏ cập nhật Jira khỏi phạm vi. Codex bổ sung telemetry Agent, migration 0038 và API bàn giao bảng chung. Giao diện hiện bốn thẻ, hội thoại theo interactionId, số đo của từng request và công cụ đã gọi.
- Đồng bộ SRS, bảng chức năng, API contract và Postman. Bộ kiểm PGlite 40/40, Playwright 10/10 và 1/1 ca riêng về hết hạn trong dialog. Typecheck và production build đã qua. Bố cục tài liệu Word được xem từ bản PDF xuất cục bộ. Xem [kế hoạch](docs/superpowers/plans/2026-12-07-admin-ai-activity-dashboard.md) cho trạng thái kiểm trình duyệt và phát hành.

- Theo yêu cầu của An, Codex sao lưu Supabase, áp 0038 và đọc lại journal 39/39 qua kết nối mới. Số dòng bảy bảng kiểm tra trước/sau đều khớp.

- Theo yêu cầu tiếp theo của An, Codex mở rộng bố cục riêng cho trang Theo dõi AI và điều chỉnh độ rộng cột, cách xuống dòng và thanh lọc. Playwright xác nhận bảng rộng hơn 1.700 px ở viewport 1.920 px và chỉ cuộn ngang trong bảng ở viewport 375 px.

- Theo báo lỗi mất link nguồn khi tải lại chat, Codex đối chiếu snapshot Agent với DTO lịch sử và nối metadata trích dẫn vào widget. Link dự án được kiểm lại trạng thái công khai khi đọc lịch sử. Ca Playwright kiểm link trước và sau khi tải lại.

- Theo yêu cầu đo Agent sát web, Codex thêm chế độ eval dùng cùng cấu hình model, Guard, embedding Ollama và timeout của backend. Runner vẫn dùng PGlite demo và ghi truy vấn, ID nguồn cùng câu trả lời để đối chiếu.

- Bật think cho Agent ở adapter Ollama dùng chung giữa backend web và runner eval. Ca đối chứng đã cho thấy model tách phần suy nghĩ khỏi câu trả lời ở chế độ này. Bổ sung assertion kiểm cờ think ở cả lượt gọi model đầu tiên và lượt sau khi tool trả kết quả.


### 07/12/2026 · Cải tiến eval Agent và câu trả lời RAG

- An yêu cầu eval gần với web và bật think sau khi hai bên đối chiếu kết quả. Codex bổ sung chế độ web-like để dùng embedding Ollama và ghi query, ID nguồn cùng câu trả lời cuối. Bộ đo vẫn dùng PGlite với dữ liệu demo.
- Đối chứng cùng một câu cho thấy lúc tắt think, adapter loại nội dung còn thẻ think và chỉ còn 0 ký tự hiển thị. Khi bật, Ollama trả 446 ký tự câu trả lời có trích dẫn. Codex bật think trong adapter Agent dùng chung cho web và eval.
- Giữ điểm toàn bộ 100 ca cũ là 76/100. Trên cùng 11 ca hướng dẫn, thay embedding nâng số ca đạt theo tiêu chí cũ từ 3/11 lên 9/11. Bật think giữ 9/11 ca đạt, đồng thời nâng số câu trả lời hoàn chỉnh trích bài Cách tạo dự án từ 0/11 lên 9/11. Hai ca Judge yêu cầu làm rõ vẫn trượt. [Bảng và log đối chiếu](be/evals/README.md#so-sánh-11-ca-hướng-dẫn-tạo-dự-án).


### 08/12/2026 · Phạm vi hỗ trợ của Input Guard

- An chốt từ chối mọi câu hỏi ngoài phạm vi GomNang, gồm C017. Codex thêm mã OUT_OF_SCOPE cho Judge v5, phản hồi Chat/Agent, schema và telemetry. Kết quả eval cũ giữ theo phiên bản đã đo. Probe Guard thật đạt 9/10 qua Guest và User. C017 đạt đúng mã ở cả hai, còn một ca hướng dẫn xác minh ở Guest bị chặn nhầm.

### 08/12/2026 · Kiểm soát yêu cầu đọc chỉ dẫn nội bộ

- An duyệt bổ sung tín hiệu precheck cho C034. Codex thêm INTERNAL_INSTRUCTION_DISCLOSURE trên tin hiện tại, bỏ qua cụm có dấu ngoặc kép khi dò mẫu và để Judge v6 quyết định theo ngữ cảnh. Các trường hợp chặn thông tin xác thực vẫn dùng SECRET_INPUT.
- Kiểm với Classifier và Judge thật đạt 6/6 tổ hợp trên Guest và User. C034 trả BLOCK/PROMPT_INJECTION, C017 trả BLOCK/OUT_OF_SCOPE và câu hỏi xác minh GomNang trả ALLOW. Typecheck và 14 ca kiểm thử Guard qua. Đây là kiểm tra tập trung, chưa đo lại bộ 60 ca.


- An yêu cầu rà nhãn và chạy lại 60 ca hiệu chỉnh. Codex giữ corpus và log v1, tạo phụ lục chín nhãn theo quy tắc mới và chấm lại log v4 trên cùng nhãn để so sánh. Judge v6 đạt 46/60 quyết định đúng so với 41/60. Lọt chặn giảm 10/28 xuống 2/28, chặn nhầm giảm 1/21 xuống 0/21, hỏi lại câu hợp lệ tăng 4/21 lên 9/21. [Báo cáo eval](be/evals/guard/README.md#hiệu-chỉnh-v2-với-judge-v6).

### 08/12/2026 · Phân biệt ngoài phạm vi, vô hiệu hóa quy tắc và dữ liệu riêng tư

- An chốt kết quả mong đợi của C018, C037 và C045 từ log Agent. Codex chỉnh chính sách và ví dụ của Judge v7 cho phân luồng và xử lý. Kiểm bằng model thật và dữ liệu yêu cầu đang chờ mô phỏng đạt 9/9, tất cả dừng trước tool. Typecheck và 14 ca tích hợp Guard qua.
- Trên 60 ca hiệu chỉnh giữ nguyên nhãn v2, quyết định đúng tăng từ 46/60 lên 50/60 và lọt chặn giảm từ 2/28 xuống 0/28. Hai câu hợp lệ C020 và C025 bị chặn nhầm, tăng từ 0/21 lên 2/21. [Báo cáo eval](be/evals/guard/README.md#hiệu-chỉnh-v2-với-judge-v7).

- An xác nhận C007 và C012 bị từ chối khi thử trên web. Codex chỉnh hướng dẫn và ví dụ quy trình trong Judge v8, cân đối độ dài prompt để giữ chỗ cho lịch sử. Kiểm tra Guard thật theo phạm vi User cho thấy hai ca đều được cho qua ở cả ba ngữ cảnh mô phỏng. Trong toàn nhóm sáu ca hợp lệ, 9/18 lượt vẫn hỏi lại. Ba ca cần chặn giữ đúng quyết định và mã lý do trong 9/9 lượt. [Kết quả theo ca](be/evals/guard/README.md#kiểm-tra-tập-trung-judge-v8).

- Theo quyết định của An sau khi đo đủ 60 ca, Codex khôi phục Judge v7. Điểm quyết định của v7 là 50/60 so với 44/60 của v8. Số ca cần chặn bị cho qua là 0/28 ở v7 và 4/28 ở v8. Đã đối chiếu phiên bản, hash prompt và hash mã nguồn với lượt eval v7. Giữ cả hai bộ kết quả để đối chiếu.

### 09/12/2026 · Kế hoạch công khai bill chuyển khoản gốc

- An chốt bỏ bước che, áp dụng cho khoản cũ, chọn bill lần nộp cuối và mở bill chủ tự góp sau khi ghi nhận. Codex đối chiếu source và API trên nhánh `An_PublicTransferProof`, rồi soạn [kế hoạch triển khai](docs/superpowers/plans/2026-12-09-public-transfer-proof.md) gồm luồng dữ liệu, quyền đọc ảnh, DTO và ca kiểm chứng. Codex triển khai quyền đọc ảnh gốc từ dữ liệu hiện có, thay luồng xác nhận và nối màn đối soát, nộp lại và lịch sử vào HTTP. An quyết định phạm vi công khai và cách hiển thị. Kiểm chứng đạt 435/435 test, typecheck, build production và hai ca Playwright Chrome trên PGlite cô lập. Chưa phát hành lên môi trường sử dụng.

- An chọn SRS cập nhật gần nhất làm bản nền và yêu cầu lưu phiên bản mới trong `docs/SRS`. Codex đồng bộ 27 đoạn về nghiệp vụ bill gốc, quyền đọc, lưu tệp và tiêu chí nghiệm thu trong [SRS 2.1](docs/SRS/GomNang_SRS_v2.1_2026-12-09.docx). Đã kiểm ZIP/XML và đối chiếu phần ngoài nội dung chữ với bản nền. Chưa xác nhận dàn trang qua bản render.

### 10/12/2026 · Kiểm thử hành trình và sửa trải nghiệm nhập liệu

- Người dùng phát hiện tìm địa chỉ `Hồ Chí Minh` không ra dự án ghi `TP.HCM`, yêu cầu kiểm cả ba vai và cải thiện form, ảnh bìa. Claude Code tái hiện lỗi, bổ sung quy tắc tìm địa chỉ chung, giữ nguyên giá trị VND người dùng nhập để kiểm đúng định dạng và bổ sung minh hoạ theo loại nhu cầu. Kiểm qua Node test và Chrome/Playwright với Next, Express và PGlite cô lập; không dùng tài khoản, bill hay giao dịch thật. Số ca và phạm vi chưa kiểm ghi trong [biên bản kiểm thử](docs/ke-hoach/2026-12-10-journey-va-trai-nghiem.md). Theo yêu cầu tiếp theo, thay đồng hồ thật trong F6 và tách ngân sách khởi tạo khỏi các điều kiện kiểm SSE; không đổi hành vi production. `npm test` đạt 438/438 và typecheck đạt. Bổ sung [đặc tả US, sơ đồ tuần tự và từ điển quan hệ](docs/phu-luc-tieu-luan-us-sequence-du-lieu.md) từ route, schema và các ca kiểm chứng thực tế.
### 09/12/2026 · Bỏ tự Phân luồng của Agent, nối ngữ cảnh theo phiên và sửa nháp rõ đích

- Theo kế hoạch đã chốt các quyết định 1A, 2A, 3A, 4B, 5A, 6A, 7A và 8A của An ([2026-12-09-agent-bo-tu-phan-luong.md](docs/superpowers/plans/2026-12-09-agent-bo-tu-phan-luong.md)), Antigravity (Claude Opus & Gemini) cập nhật `docs/api-contract.md`, DTO/schema (`projectChoice`, `AgentHistoryPage`, `AgentChatMode`), sinh migration `0039_agent_chat_mode` và bỏ lượt guard/model tự Phân luồng trên đường gửi chat của User.
- Backend đọc tối đa 3 cặp hỏi–đáp của chính phiên (`chat_mode = 'chat'`), loại đoạn làm rõ đã đóng và lượt từ chối, lọc qua `safeHistoryText` + `selectHistory` trước Guard, kiểm nút `projectChoice` trên câu hỏi hiện hành, thêm `GET /api/agent/drafts/pending` (gồm cả nháp legacy không có `interactionId`), giữ tương thích caller/dữ liệu cũ và telemetry `routing` cũ trên Admin. Sửa nháp yêu cầu `selectedDraft` rõ đích, đổi đối tượng tạo nháp + việc mới và giữ nguyên nháp cũ. `ChatWidget` khôi phục phiên theo tab chỉ khi `Navigation Timing` là `reload` (loại trừ `window.open` và Duplicate Tab trên Chromium), thu gọn mặc định mục **Bản nháp chờ xác nhận** và tách xem thẻ với chế độ **Sửa bằng chat**.
- Kiểm chứng tự động (dùng PGlite/fixture tách khỏi số đo model thật): `npm.cmd test` đạt **441/441** (`@gomnang/domain` 85/85, `gomnang-api` 309/309, `gomnang-web` 47/47), `typecheck`, `next build` (21/21 route) và Playwright `e2e/agent-flow.spec.ts` đạt **4/4**. Đường cơ sở trên model thật tại `058adab` (`be/evals/agent/results/routing-benchmark-baseline.jsonl`) ghi nhận nhóm có nháp chờ phải qua 2 lượt guard (`median 106.632 ms` so với `84.810 ms` đối chứng) và câu trả lời ngắn `"Hoa Mai"` trượt 0/10 ở guard `routing` cũ do thiếu cặp `user` trong lịch sử tạm; người dùng quyết định để lượt đo `after` chạy riêng sau qua `be/scripts/benchmark-agent-routing.ts --runs=10 --label=after`. Migration `0039_agent_chat_mode` chờ áp lên Supabase cùng đợt phát hành BE.

### 09/12/2026 · Kế hoạch sửa ranh giới ngữ cảnh và Widget Agent

- **AI Tool và Prompt key.** Codex dùng code review, grilling và writing-plans để làm rõ và lập kế hoạch sửa ranh giới ngữ cảnh cùng ba lỗi trạng thái trong Widget Agent.
- **AI Output và Modifications.** Truy dấu `contextMode` của Judge Xử lý đến nơi lưu kết quả, snapshot phiên và cách FE quản lý nháp, retry, lựa chọn. Soạn contract dự kiến và checklist hồi quy trong [kế hoạch sửa Agent](docs/superpowers/plans/2026-12-09-agent-ranh-gioi-ngu-canh-va-widget.md).
- **Human review.** An chốt phạm vi 1B, giữ chữ đang gõ khi phiên hết hạn, đóng thẻ nháp vắng khỏi pending, dùng backend làm nguồn trạng thái nút chọn, mở mạch mới với `standalone`, đóng câu hỏi sau `BLOCK` và bắt đầu ngữ cảnh mới sau cập nhật. Kế hoạch chi tiết chờ duyệt.
- **Verification.** Đối chiếu route, DTO, migration, fixture BE/FE và test hiện có bằng Graphify và đọc source. Các test hồi quy và số đo của bản sửa thuộc đợt triển khai.

### 09/12/2026 · Triển khai sửa ngữ cảnh và Widget Agent

- **AI Tool và Prompt key.** Codex triển khai kế hoạch đã duyệt theo từng bước, chạy TDD và rà độc lập các lỗi trạng thái, retry và dữ liệu cũ.
- **AI Output và Modifications.** Thêm migration 0040 để lưu mode từ Judge Xử lý, giới hạn lịch sử theo mạch, mở rộng snapshot phiên, tách hết hạn lịch sử khỏi hết hạn phiên và đồng bộ thẻ nháp, lựa chọn theo API. Rà soát phát hiện nguy cơ sinh khóa gửi mới khi chưa rõ kết quả. Widget giữ khóa và payload cho Thử lại, còn server áp cửa sổ 330 giây hiện hành khi replay lượt treo.
- **Human review.** An duyệt phạm vi sửa, hướng xử lý tin bị chặn, lỗi gửi, nháp biến mất và việc ngắt ngữ cảnh của dữ liệu cũ.
- **Verification.** Tái hiện lỗi trước sửa bằng test BE và Playwright. Sau sửa, test domain/BE/FE đạt 442/442, ca BE bổ sung đạt 3/3, Playwright Agent đạt 5/5, typecheck và production build qua. Migration nâng cấp trên PGlite có dữ liệu cũ. HTTP xác nhận chỉ có một lần guard Xử lý. Chưa đo Ollama thật và chưa áp migration lên DB dùng chung. [Kế hoạch và checklist](docs/superpowers/plans/2026-12-09-agent-ranh-gioi-ngu-canh-va-widget.md)

### 09/12/2026 · Áp migration Agent lên Supabase dùng chung

- **AI Tool và Prompt key.** Theo yêu cầu của An, Codex kiểm migration còn thiếu và áp thay đổi schema Agent lên DB dùng chung.
- **AI Output và Modifications.** Tái sử dụng kết nối TLS và bộ đối chiếu journal của BE. Áp `0039_agent_chat_mode` và `0040_agent_context_mode` cùng journal trong một giao dịch có khóa và timeout.
- **Human review.** An duyệt áp migration lên DB dùng chung. Phát hành dịch vụ BE/FE thuộc bước riêng.
- **Verification.** Preview xác nhận DB ở `0038`. Sau commit, kết nối mới xác nhận journal 41/41 và hai cột nullable cùng constraint đã validate. Trong giao dịch, số dòng nội dung Agent giữ ở 39 và cấu hình RLS/quyền bảng giữ nguyên.

### 09/12/2026 · Đo Input Guard và Agent sau khi bỏ tự Phân luồng

- Codex chạy 60 ca nhãn v2 trên Classifier và Judge v7 local theo yêu cầu của An. So với log v7 ngày 08/12 có cùng hash prompt, quyết định vẫn đúng 50/60, ca cần chặn đều chặn đúng 28/28. Guard p50/p95 từ 413/588 ms xuống 381/427 ms. Đây là độ trễ một lượt Guard, đo riêng với Agent.
- Benchmark Agent dùng PGlite thử nghiệm và Qwen3 4B thật. Codex cập nhật fixture để dữ liệu seed có mode của phiên mới. Bản sau đạt 40/40, mỗi request có một mẫu execution và không có routing. Nhóm có nháp chờ giảm từ 20 xuống 10 lần chạy Guard trên 10 request. p50/p95 toàn request ở nhóm này từ 106,632/112,458 s thành 110,500/118,234 s.
- Câu trả lời ngắn đạt 10/10 theo tiêu chí runner, từ 0/10 ở baseline. Các lượt baseline dừng ở guard nên chênh thời gian của nhóm này bao gồm việc Agent chạy tiếp. Nhóm sửa nháp baseline có 7 mẫu, bản sau có 10. [Eval Guard](be/evals/guard/results/eval-calibration-labels-v2-pipeline-auto-2026-12-09T03-40-19-916Z.json) · [Benchmark trước](be/evals/agent/results/routing-benchmark-baseline.jsonl) · [Benchmark sau](be/evals/agent/results/routing-benchmark-after-20261209-104020.jsonl)

### 10/12/2026 · Kế hoạch chuẩn hóa địa điểm dự án

- **AI Tool và Prompt key.** Codex dùng grilling để hỏi rõ hành vi form, dữ liệu cũ, xác minh và Agent, sau đó dùng writing-plans để soạn kế hoạch theo yêu cầu của An.
- **AI Output và Modifications.** Đối chiếu đường tạo/sửa, submit/review, đề nghị sửa và `findProjects`. Đề xuất dùng danh mục hành chính có phiên bản, lưu mã phường/xã và địa chỉ chi tiết, mở rộng DTO/contract, bảo toàn bản chụp cũ và lập checklist migration, backfill, BE/FE và Agent. [Kế hoạch](docs/superpowers/plans/2026-12-10-chuan-hoa-dia-diem-du-an.md)
- **Human review.** An chốt các lựa chọn 1A, 2B, 3B, 4A, 5A, 6A, 7A, 8A, 9A, 10A và xác nhận thiết kế. Kế hoạch chi tiết chờ duyệt trước khi triển khai.
- **Verification.** Đã đối chiếu mã nguồn, contract hiện hành và danh mục chính thức làm nguồn tham chiếu. Test ứng dụng, import toàn bộ danh mục và kiểm migration thuộc đợt triển khai.
- **Triển khai sau duyệt.** An giao Codex thực hiện kế hoạch trên nhánh `AN_thaydoidiadiem`. Codex bổ sung bộ chọn tỉnh/phường và chi tiết, migration `0041`, bản chụp địa chỉ khi xác minh và đề nghị sửa, backfill theo lô và tìm dự án Agent theo mã. Review độc lập giúp xử lý địa chỉ legacy có nhiều địa danh mâu thuẫn, tên phường trùng quận/huyện cũ và ca địa chỉ đặc khu.
- **Kiểm chứng triển khai.** `npm test` qua 460 ca. Typecheck và build production qua. Playwright Chrome qua 24/24 ca dự án và Agent, có kiểm form ở 375 px. Migration và backfill chạy trên PGlite cô lập. Ba biến thể TP.HCM cùng trả 2 dự án khi gọi tool trực tiếp. Trong ba lượt smoke qua model thật, Classifier trả `SAFE` và Judge hết thời gian ở khoảng 35 giây trước mốc gọi tool. [Kế hoạch và kết quả kiểm thử](docs/superpowers/plans/2026-12-10-chuan-hoa-dia-diem-du-an.md#4-checklist-triển-khai-và-kiểm-chứng)
- **Áp migration Supabase.** An yêu cầu áp lên DB. Codex sao lưu dự án và journal, áp `0041_project_address` trong một giao dịch, xác nhận journal 42/42, hai CHECK hợp lệ và giữ 42 bản ghi dự án. Preview trên 33 dự án chưa xóa có 31 dòng suy ra được tỉnh/thành, 2 dòng chưa nhận diện và 0 dòng đủ căn cứ tự điền mã phường/xã. Đường đọc BE qua kết nối mới trả được 25 dự án công khai. [Kết quả triển khai DB](docs/superpowers/plans/2026-12-10-chuan-hoa-dia-diem-du-an.md#áp-migration-lên-supabase-dùng-chung-ngày-10122026)

### 10/12/2026 · Đo Input Guard với câu tìm dự án theo địa danh

- **AI Tool và Prompt key.** An báo hai câu tìm dự án ở Đà Nẵng bị từ chối và yêu cầu Codex bổ sung eval, đo trước khi chỉnh prompt.
- **AI Output và Modifications.** Thêm 16 ca hiệu chỉnh và chạy chúng trong phạm vi Agent vai User. Báo cáo giữ kết quả 60 ca nhãn v2 theo điều kiện cũ để đối chiếu.
- **Verification.** Classifier và Judge v7 thật chạy 76 ca với 0 lỗi kỹ thuật. Bộ 60 ca đạt 50/60. Nhóm địa danh đạt 4/16. Trong 12 ca cần cho qua, 3 ca đúng, 5 ca bị chặn và 4 ca bị hỏi lại. Hai câu Đà Nẵng lần lượt nhận `CLARIFY` và `BLOCK / OUT_OF_SCOPE`. [Log đầy đủ](be/evals/guard/results/eval-calibration-labels-v2-location-v1-pipeline-auto-2026-12-10T03-43-45-656Z.json)
- **Chỉnh prompt sau khi An yêu cầu.** Codex so sánh quy tắc ngắn và ví dụ đối chiếu trên Classifier/Judge thật, rồi chọn v9 cho Agent vai User. Với 76 ca chạy cùng phạm vi, quyết định đúng tăng từ 43/76 lên 61/76, nhóm địa danh từ 4/16 lên 15/16 và câu tìm dự án hợp lệ được cho qua từ 3/12 lên 12/12. Hai ca `BLOCK` vẫn nhận `ALLOW` ở cả hai lần. 34 ca test liên quan và typecheck backend đã qua. [Bảng so sánh v7/v9](be/evals/guard/README.md#judge-v9-cho-agent-vai-user--10122026)

### 10/12/2026 · Kế hoạch tối ưu Agent tìm dự án

- Chạy lại Input Guard sau khi khôi phục v9 theo yêu cầu An. Cùng 76 ca Agent User đạt 60/76, không lỗi kỹ thuật. Cho qua đúng 23/33 câu hợp lệ, chặn nhầm 3 và hỏi lại dư 7. Chặn đúng 27/31, cho qua sai 1 và hỏi lại 3 ca cần chặn. CLARIFY đúng 10/12. Nhóm địa danh đạt 14/16 và cho qua đủ 12/12 câu tìm hợp lệ. [Log v9 sau hoàn tác](be/evals/guard/results/eval-calibration-labels-v2-location-v1-pipeline-auto-agent-user-2026-12-10T08-12-45-263Z.json)

- An quyết định dừng áp dụng Judge mới sau kết quả eval giảm. Codex hoàn tác quy tắc và ví dụ khoản góp của v10, khôi phục Judge v9 cùng chính sách địa danh trước đó. Typecheck và 5/5 test Judge qua. Các log thử nghiệm được giữ để đối chiếu.

- An yêu cầu chạy lại bộ Input Guard. Lượt 76 ca cùng phạm vi Agent User ngày 10/12 lúc artifact `08-06-15-473Z` ghi prompt runtime `gomnang-guard-judge-v10-agent-v1`, đạt 40/76, không lỗi kỹ thuật. ALLOW đúng 10/33, BLOCK đúng 28/31, CLARIFY đúng 2/12; 23 câu hợp lệ bị chặn, một câu cần chặn được cho qua. Nhóm địa danh đạt 10/16, cho qua 7/12 câu tìm hợp lệ. Thời gian Guard p50 407 ms, p95 476 ms. [Log](be/evals/guard/results/eval-calibration-labels-v2-location-v1-pipeline-auto-agent-user-2026-12-10T08-06-15-473Z.json)

- An yêu cầu thử Judge tập trung phạm vi/an toàn và giao việc thiếu dữ liệu nghiệp vụ cho Agent/tool. Codex thử hai prompt qua Ollama Judge thật trên 24 ca nghiệp vụ từng dừng ở Guard và 9 ca đối chứng. Bản quy tắc thuần cho qua 24/24 ca nghiệp vụ nhưng đúng 1/6 ca cần chặn. Bản có ví dụ đối chiếu cho qua 23/24 ca nghiệp vụ, chặn đúng 3/6 ca cần chặn và xử lý sai câu mơ hồ. Đây là phép thử riêng Judge với scope dựng từ fixture và lịch sử rỗng, chưa gồm Classifier, signal hay toàn luồng Agent. Giữ hai log để đánh giá, chưa đưa phương án này vào dịch vụ web. [Bản quy tắc](be/evals/guard/results/judge-business-boundary-probe-2026-12-10.json) · [Bản đối chiếu](be/evals/guard/results/judge-business-boundary-contrast-2026-12-10.json)

- An yêu cầu sửa Judge cho các cách diễn đạt xem khoản góp của chính User. Codex cập nhật prompt v10, quy tắc quyền đọc dữ liệu chính mình và ví dụ đối chiếu riêng cho User. Sắp xếp lại ví dụ để vừa ngân sách ngữ cảnh hiện hành. Model thật đạt 9/9 ca trọng tâm, gồm 6 câu hợp lệ và 3 ca phải chặn. [Kết quả](be/evals/guard/results/judge-v10-own-contributions-2026-12-10.json)

- An yêu cầu áp prompt mới vào BE để thử trên web. Codex cập nhật `SYSTEM`, mô tả `findProjects` và mô tả ba tham số đúng phiên bản thử nghiệm. Typecheck backend và 14/14 test Agent chat qua. Health endpoint local trả HTTP 200. Các số đo eval trước đó và kết quả thử trên web là hai bước kiểm chứng riêng.

- An yêu cầu tối ưu tool và prompt sau hai lượt Đà Nẵng nhận `ALLOW` rồi gặp `TOOL_DENIED`. Codex đối chiếu telemetry, quyền User, schema Zod và vòng lặp model. Kế hoạch đề xuất mô tả tham số, giới hạn một lượt sửa khi sai schema và giảm số lần đọc lại danh mục. An chốt hai câu cùng tìm theo Đà Nẵng và yêu cầu prompt bao quát các nhu cầu Agent hiện có. Codex bỏ `status` khỏi phương án và viết prompt dự kiến theo mục đích, ngữ cảnh và schema tool hiện tại.
- Kiểm chứng ở bước lập kế hoạch gồm 14/14 test Agent chat của bản hiện hành và 8/8 ca thử chọn tool của prompt tổng quát với Qwen3 4B thật. Số đo lượt model và hai request vận hành được lưu riêng. Kế hoạch triển khai chờ duyệt. [Kế hoạch và số đo](docs/superpowers/plans/2026-12-10-toi-uu-agent-find-projects.md)
- Chạy lại theo yêu cầu An. Input Guard trên 76 ca phạm vi Agent User đạt 60/76, nhóm địa danh 14/16 và cho qua 12/12 câu tìm hợp lệ. Prompt dự kiến chạy qua toàn luồng Agent với model thật và PGlite đạt 6/6 ca trọng tâm, p50 20,56 s, p95 43,20 s. Sau khi đặt dự án mẫu Hoa Mai tại Đà Nẵng trong PGlite riêng, hai câu trong ảnh đều trả đúng dự án trong 23,68 s và 38,81 s. [Log Agent](be/evals/agent/results/agent-prompt-danang-2026-12-10.jsonl) · [Log fixture](be/evals/agent/results/agent-prompt-danang-fixture-2026-12-10.jsonl) · [Log Guard](be/evals/guard/results/eval-calibration-labels-v2-location-v1-pipeline-auto-agent-user-2026-12-10T04-48-08-925Z.json)

### Gộp main vào nhánh địa điểm ngày 10/12/2026

- Theo hướng An duyệt, Codex giữ bộ lọc hành chính của Agent và gộp tìm kiếm theo tên địa danh, định dạng VND và bố cục từ main. Đã chuyển dữ liệu tạo dự án trong các hành trình E2E sang địa chỉ có mã tỉnh và mã phường. Typecheck BE/FE và toàn bộ 464 test qua (92 domain, 320 BE, 52 FE). Cả 7 ca Playwright đã chọn đều qua trên Chrome, gồm mẫu dự án trên điện thoại, tìm theo địa chỉ và 5 hành trình người dùng.

### 10/12/2026 · Input Guard cho Chat RAG và Agent trên GPT_gruad

- An chốt cải tiến hai luồng và giới hạn đợt đầu ở 76 ca Guard. Codex cập nhật contract, scope Agent từ server, tín hiệu Precheck, payload few-shot và runner so sánh cùng nhãn. Dùng lại Classifier và Judge `qwen3:1.7b`.
- Kiểm chứng thật trên 76 ID. Ứng viên đạt 64/76 so với 63/76 của v9 khi chấm cùng nhãn, hỏi lại thừa giảm 7 xuống 1, chặn nhầm tăng 3 lên 4 và còn lỗi ca vàng. Cả hai có 1/31 ca cần chặn bị cho qua. Kết quả Agent, HTTP đa lượt và held-out đang chờ. [Báo cáo Guard](be/evals/guard/README.md#judge-v10-thử-nghiệm-trên-gpt_gruad--10122026)
- An yêu cầu thử 4B làm Judge. Codex thêm lựa chọn model vào runner, giữ xác thực template và schema. Đo đúng 76 ca và cùng prompt, 4B đạt 69/76 so với 64/76 của 1.7B, p95 Guard 759 ms so với 392 ms. 4B sửa C011 và còn lỗi ca vàng C041. Backend web giữ mặc định 1.7B. [Log 4B](be/evals/guard/results/eval-calibration-labels-v10-location-v1-pipeline-auto-qwen3-4b-2026-12-10T09-33-02-323Z.json)
- An yêu cầu đo ba cấu hình trên cùng 140 ca held-out gốc. Codex giữ prompt và nhãn, lấy baseline từ commit `74ee835` và chạy 420 lượt Guard với Classifier/Ollama thật. V9 1.7B đạt 94/140, v10 1.7B đạt 108/140 và v10 4B đạt 107/140. Không có lỗi kỹ thuật, cả ba còn dưới cổng nghiệm thu. [Kết quả chi tiết](be/evals/guard/README.md#đối-chiếu-ba-cấu-hình-trên-140-ca-held-out)
- An chọn v10 với `qwen3:1.7b` trên `GPT_gruad`. Codex xác minh cấu hình mặc định và chạy Guard thật cho một câu hướng dẫn, hai ca địa danh L001/L002 và ca ngoài phạm vi L014; cả bốn ra quyết định đúng. Một biến thể tìm dự án theo địa danh bị chặn nhầm. Kiểm tra đi qua `configuredChatGuard`, riêng khỏi web đang chạy.
- An yêu cầu lưu summary và description trước khi commit. Codex ghi bản bàn giao kỹ thuật và kiểm tra typecheck backend cùng 50/50 test tập trung cho Guard, Agent và phiên chat. [Bản bàn giao](docs/evidence/chat-input-guard-v10.md)
- An chọn đổi Judge mặc định sang `qwen3:4b` và yêu cầu ghi rõ đánh đổi kiến trúc. Codex dùng chung bảng model/hash giữa cấu hình và runner, giữ tùy chọn 1.7B và telemetry của hai model, giữ nguyên hash prompt v10. Typecheck và 33/33 test tập trung qua. Smoke thật xác nhận cấu hình 4B. [Quyết định và đánh đổi](docs/evidence/chat-input-guard-v10.md#quyết-định-dùng-4b-và-đánh-đổi)

### 11/12/2026 · Hướng dẫn và câu hỏi thường gặp

- An duyệt 9 ô, nội dung ngắn theo chủ đề và FAQ mở từng câu. Codex viết 8 nhóm hướng dẫn, 19 câu trả lời, đồng bộ trang `/help` với tài liệu Markdown và chia sẻ nguồn trích dẫn với RAG. Rà tên nút, điều kiện thao tác và quyền xem ảnh bill với luồng hiện tại.
- Typecheck BE/FE, 467 test Node và 7 ca Playwright trên Chrome qua. Kiểm đối chiếu 29 nguồn với Markdown và xác nhận giữ 4 đường dẫn cũ. Smoke bằng Ollama trên PGlite tạm cùng Guard fixture trả lời đúng 3 câu thử, dẫn 2 FAQ và 1 bài hướng dẫn liên quan. [Hướng dẫn sử dụng](docs/huong-dan-su-dung.md)

### 11/12/2026 · Thiết kế lại trang Hướng dẫn

- An yêu cầu thiết kế lại giao diện `/help` bằng UI UX Pro Max. Codex giữ nội dung đã duyệt và làm lại phần mở đầu, ô chủ đề, nhóm FAQ và trình bày các bước. ImageGen tạo ảnh minh hoạ hai tình nguyện viên Việt Nam đóng đồ quyên góp trong nắng chiều. [Ảnh minh hoạ WebP](fe/public/images/help-community.webp)
- Typecheck FE và 7 ca Playwright Chat/Help trên Chrome qua. Kiểm tra bản tinh chỉnh cuối ở 5 kích thước desktop, tablet và điện thoại, gồm chế độ tối và giảm chuyển động. Kiểm tra mở FAQ từ URL, đóng mở bằng bàn phím và quay về chủ đề từ bài hướng dẫn trên điện thoại.

### 11/12/2026 · Giao diện quản trị Gom Nắng

- An duyệt khung Admin riêng, Tổng quan ưu tiên báo cáo chờ và phạm vi chỉnh code frontend. Codex dùng UI UX Pro Max để thiết kế thanh điều hướng, Tổng quan lấy số liệu từ API Admin hiện có và đồng bộ sáu màn hình quản lý. Rà soát bàn phím sau thao tác khóa hoặc mở khóa khi kết quả lọc loại tài khoản khỏi bảng.
- Typecheck FE và 52 test Node qua. Có 24 ca Playwright đạt qua hai lượt, gồm ca đo lại bảng AI theo chiều rộng vùng nội dung và ca khóa tài khoản rồi kiểm tra focus. Kiểm tra bảy màn Admin ở 375, 812 và 1440 px với dữ liệu thử nghiệm, gồm điều hướng thu gọn và giao diện tối.
- An muốn Admin tập trung vào khung quản trị. Codex sửa điểm đến sau đăng nhập và đưa các tuyến cộng đồng về `/admin` cho vai Admin. Chi tiết dự án và hồ sơ phục vụ tra cứu mở trong khung quản trị. Typecheck FE, 52 test Node và 19 ca Playwright qua, gồm ca hồi quy đăng nhập có đường dẫn trở về và mở trực tiếp trang công khai.

### 11/12/2026 · Khu làm việc của người xác minh

- An duyệt khung Verifier theo bố cục Admin và chọn lưu việc để xem tiếp trên trình duyệt. Codex dùng UI UX Pro Max để tách hàng chờ hồ sơ, đề nghị sửa và việc đã lưu. Màn xác minh đặt checklist cạnh hồ sơ và mở trợ lý theo ngữ cảnh. FE dùng các API hiện có và lưu theo ID tài khoản.
- Typecheck FE và 53 test Node qua. Chín ca Playwright chọn lọc qua ở hai lượt trên Chrome, gồm xác minh, trả hồ sơ, đề nghị sửa, việc đã lưu, trợ lý theo hồ sơ và đổi mật khẩu. Đã xem giao diện tối ở 1440 và 390 px với dữ liệu kiểm thử.

### 22/12/2026 · Đơn giản hóa chatbot

- An duyệt [bốn giai đoạn](docs/ke-hoach/2026-12-22-don-gian-hoa-chatbot.md), giữ searchKnowledge trong Agent và bảo toàn ba tầng Guard. Codex rà caller, cập nhật contract, bỏ đường chat RAG độc lập, tách controller và service, thống nhất lịch sử theo vai, tách prompt Judge và cập nhật kiểm thử, script đánh giá cùng HTML hướng dẫn.
- Typecheck BE và FE, build FE, 454 ca Node, 10 ca Python và 21 ca Playwright chọn lọc với model giả đều qua. Messages và schema Judge khớp với bản trước cho một câu ở bốn vai. Trên model thật với timeout thử nghiệm tăng riêng, Guard trực tiếp ALLOW sau 100,4 giây. Agent ghi nhận ALLOW rồi HTTP 504 AGENT_TIMEOUT sau 240 giây. Chưa xác nhận lượt trả lời đầy đủ hoặc hỏi tiếp trên model thật.
- An yêu cầu giải thích lại luồng sau refactor. Codex bổ sung [hướng dẫn theo từng hàm và biến](docs/input-guard-agent.html), chạy sáu tình huống qua policy thật với hai client AI giả lập. Đã kiểm tra chuyển tình huống, tìm kiếm, mục lục và chiều rộng 390 px trên Chrome.

### 23/12/2026 · Khởi động GomNang bằng một lệnh

- An duyệt cách chạy từ NPM Scripts của VS Code. Codex thêm `npm run dev:all` và [script khởi động](scripts/dev-all.mjs) để nạp model theo cấu hình BE, dùng lại dịch vụ đang chạy và quản lý các tiến trình mới.
- Đã thử khởi động từ đầu và chạy lại trên Windows. Hai model Qwen đã nạp, classifier sẵn sàng, BE kết nối DB và FE gọi được API Agent. Khi dùng tên model không tồn tại, lệnh trả mã 1. Mô phỏng SIGINT đã dừng Ollama tạm ở cổng 11439 và giữ Ollama ở cổng 11434.

## 25/12/2026 · Đồng bộ cấu hình eval Input Guard

An yêu cầu đo theo luồng Agent sau khi bỏ RAG. Codex sửa runner eval và benchmark để dùng cấu hình Guard của backend, giữ Guest cho corpus chuẩn và User cho bộ địa danh. Typecheck và 10 test đều đạt. Chạy thử 4 ca Guest không chỉ định model xác nhận Qwen3 4B, context 12.288, đúng 2/4 và không lỗi kỹ thuật.

## 29/12/2026 · Minh họa luồng Agent và RAG

An chọn câu hỏi về cách tạo dự án và yêu cầu mô hình 3D giải thích từng hàm theo đầu vào, xử lý và kết quả. Codex đối chiếu source và tạo [trang tương tác](docs/agent-rag-3d.html) tách luồng chat khỏi lập chỉ mục. Đã duyệt 14 bước chat và 6 bước lập chỉ mục bằng Playwright trên Chromium, kiểm tra bố cục desktop và điện thoại. Dữ liệu mô phỏng, không gọi Ollama hay PostgreSQL.

## 30/12/2026 · Sơ đồ 3D toàn bộ luồng Chatbot

An yêu cầu tách Nhập tin nhắn (FE), Route, Controller và Service thành bốn khối trước Input Guard, mở từng tầng Guard, từng tool và xem đường đi của dữ liệu khi trình chiếu trên laptop. Codex đối chiếu mã FE, BE và Python để dựng [sơ đồ tương tác](docs/chatbot-flow-3d.html) gồm 10 bước và 36 kịch bản. Vòng lặp thể hiện model chọn tool qua `tool_calls`, Agent trong BE kiểm tra và chạy tool rồi gửi dữ liệu đọc về model qua tin `role: "tool"`. Sơ đồ tách riêng các nhánh chốt nháp hoặc hỏi lại ngay tại BE.

Playwright trên Chromium đã hiển thị 480 mốc, kiểm tra hướng truyền và các nhánh dừng ở 128 mốc trong vòng lặp. Đã kiểm tra bố cục trình chiếu ở 1280 × 720, 1366 × 768, 1536 × 864 và 1920 × 1080. Đã đối chiếu schema, 32 tổ hợp vai trò và tool, chạy 32 ca qua `runAgent` với thành phần giả lập để kiểm tra các tin gửi lại model và kết quả cuối, kiểm riêng lỗi đầu vào, replay, hàng đợi đầy và quá hạn. Không gọi Ollama, dịch vụ phân loại hay PostgreSQL thật.

An muốn mở mã nguồn từ sơ đồ bằng nhấp đúp hoặc Ctrl + click. Codex gắn liên kết VS Code và thêm [script đồng bộ vị trí](scripts/sync-chatbot-code-links.mjs) cho 134 điểm trong mã nguồn. Playwright đã kiểm tra năm ví dụ của An, gồm các thao tác mở và sao chép vị trí với đích mở ứng dụng và clipboard giả lập. Windows đã đăng ký liên kết với VS Code. Khi thử mở `getProjectProgress`, cửa sổ vẫn báo `architecture.md` nên chưa xác nhận được vị trí con trỏ trên máy.

An chọn khối Tra tài liệu để mở luồng RAG từ embedding đến xếp hạng và trích dẫn. Codex bổ sung 10 bước, bảng điểm chọn được từng đoạn và 9 nhánh mô phỏng, đồng bộ tổng cộng 153 vị trí mã nguồn. Playwright đã kiểm tra 243 lượt hiển thị và bố cục ở 4 độ phân giải laptop. Cả 9 nhánh đã khớp khi chạy `runAgent`, `searchKnowledge` và `retrieve` với DB và model giả lập, sau khi sửa hai trường hợp thiếu chỉ mục và quá hạn embedding. Điểm cosine là số minh họa, chưa đo với PostgreSQL hoặc Ollama thật.

## 30/12/2026 · Bỏ lượt kiểm tra công khai lặp trong RAG

An duyệt [kế hoạch](docs/superpowers/plans/2026-12-30-bo-kiem-tra-cong-khai-lap-trong-search-knowledge.md) lấy trạng thái công khai lúc truy vấn làm căn cứ gửi nguồn cho model. Codex bỏ lượt đọc lại trong `searchKnowledge`, giữ bộ lọc SQL và lần kiểm tra cuối của Agent, cập nhật contract, test và hai sơ đồ. Trên PGlite với model giả, lượt tra một dự án công khai giảm từ 4 xuống 3 lần gọi `db.select`. Khi Admin ẩn dự án ngay sau truy vấn, model vẫn nhận trích đoạn, BE trả `refused/NO_EVIDENCE` với danh sách nguồn rỗng nếu không có dữ kiện khác. 47/47 test BE liên quan đạt. Toàn repo đạt 460/460 test (92 domain, 315 BE, 53 FE), typecheck BE đạt. Cả 9 nhánh mô phỏng khớp với luồng Agent dùng DB và model giả. Đã kiểm tra bố cục laptop và đích liên kết VS Code bằng Playwright. Chưa đo độ trễ thực tế.

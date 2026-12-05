# Kế hoạch triển khai Agent User và Verifier

> Thực hiện từng task và kiểm chứng trước khi chuyển sang task kế tiếp. Dùng skill superpowers:executing-plans khi bắt đầu triển khai.

**Trạng thái** · An duyệt phạm vi nghiệp vụ và yêu cầu triển khai lần lượt ngày 05/12/2026. API và UI đã chạy trên nhánh `An_Agents`. Kết quả kiểm thử cùng giới hạn nghiệm thu nằm ở Task 6.

**Mục tiêu** · Tích hợp tra cứu RAG, tra dữ liệu hiện tại và chuẩn bị thao tác ngay trong một ô chat. Dùng Ollama tool calling, TypeScript/Express, PostgreSQL/Drizzle và frontend hiện tại.

**Đặc tả** · [SRS mục 6.6](../../GomNang_SRS_v2.0_theo-doi-chat-2026-12-05.docx), [API contract giai đoạn 2](../../api-contract.md) và SCRUM-56–60, SCRUM-63/64.

## Phạm vi đã chốt

- Một ô chat. LLM tự chọn RAG hoặc tool nghiệp vụ, có thể phối hợp cả hai trong cùng lượt. Tối đa ba lần chạy tool đọc mỗi lượt, gồm RAG.
- User tra cứu và chuẩn bị góp vật phẩm/công sức hoặc báo bàn giao. Báo bàn giao hỗ trợ từ Cần bạn xử lý và hộp thoại Báo đã bàn giao. Khoản chuyển sang chờ người điều phối xác nhận.
- Verifier rà hồ sơ đúng lần nộp, soạn nhận xét và tự chọn Duyệt hoặc Trả hồ sơ. Backend gửi thao tác sau xác nhận.
- Bản nháp lưu PostgreSQL. API xác nhận nằm ngoài danh sách tool model có thể chọn.
- Người dùng chỉnh nháp trực tiếp hoặc qua chat. Nếu đối tượng được nhắc khác ngữ cảnh thì hỏi lại. Nếu câu yêu cầu hai thao tác thì yêu cầu chọn thao tác cần làm trước. Tạo nháp thay thế và hủy nháp cũ trong cùng transaction. Bản đầu giữ khung nháp trong phiên màn hình, TTL nháp 15 phút và giữ biên nhận 24 giờ.
- Admin mở chi tiết lượt Agent trực tiếp để xem nguyên văn tin nhắn, lời đáp đã phát hành và các tool đã gọi. Không yêu cầu lý do mở và không ghi nhật ký truy cập khi mở. Lượt khách chỉ lưu số liệu. Nội dung Agent hết hạn sau 90 ngày kể từ tin nhắn cuối của hội thoại.

## Kiến trúc và cấu hình

1. ChatWidget gửi tin nhắn và ngữ cảnh màn hình đến route Agent. Backend lấy actor từ phiên, kiểm ngữ cảnh và dựng danh sách tool theo vai. Route RAG hiện tại vẫn phục vụ caller hiện hữu.
2. Backend gọi Ollama qua kết nối hiện có. Model trả tool và đối số. Server kiểm tên, schema, quyền, phạm vi đối tượng và giới hạn trước khi chạy. Đẩy kết quả tối thiểu cần thiết vào lượt model tiếp theo. Kết quả RAG kèm mã nguồn để kiểm citation. Câu nghiệp vụ thiếu căn cứ thì hỏi lại hoặc báo chưa tra được.
3. Tool chuẩn bị kiểm dữ liệu thật, ghi bản nháp và trả thẻ cho FE. Mỗi lượt trả tối đa một bản nháp. Không đưa endpoint xác nhận vào prompt hoặc tool registry. Bước xác nhận chạy trực tiếp bằng nghiệp vụ.
4. Local dùng Ollama theo `OLLAMA_BASE_URL`, model thử đầu tiên theo `OLLAMA_MODEL=qwen3:4b`, embedding và index đang dùng. Kiểm model thật với chế độ tool calling trước khi chốt. Cấu hình Agent đề xuất gồm cờ bật/tắt, model override và deadline tổng. Dùng cùng PostgreSQL với app trên môi trường dev, áp dụng migration theo quy trình Drizzle của repo. Chạy `npm run dev:be` và `npm run dev:fe`. Với backend trong Docker, dùng địa chỉ Ollama từ cấu hình Docker hiện có.
5. Bản đầu trả JSON sau khi kiểm đầu ra, hiển thị Đang tra cứu và Dừng trong lúc chờ, hiện tổng hợp bước sau khi xong. Truyền tín hiệu hủy xuyên suốt lượt chat. Xác nhận đã gửi dùng kiểm tra trạng thái và cơ chế chống trùng. SSE đóng góp hiện có tiếp tục phát sau commit nghiệp vụ.

## Danh sách tool và quyền

| Tool | Khách | User | Verifier | Đối số và kết quả chính |
|---|---|---|---|---|
| searchKnowledge | ✓ | ✓ | ✓ | query → đoạn nguồn công khai và sourceId |
| findProjects | | ✓ | | keyword, location, needKind tùy chọn → tối đa 5 dự án phù hợp, bỏ dự án ẩn |
| getProjectProgress | | ✓ | | projectId → mục tiêu, đã xác nhận, đơn vị, thời điểm đọc |
| getMyContributions | | ✓ | | bộ lọc thời gian, dự án hoặc trạng thái tùy chọn → khoản của actor và điều kiện bàn giao. Không nhận userId |
| prepareContribution | | ✓ | | projectId, needId, quantity và trường theo nghiệp vụ → nháp vật phẩm/công sức |
| prepareHandover | | ✓ | | contributionId, note tùy chọn → nháp bàn giao của actor. Tôn trọng khoản đang mở |
| getVerificationDossier | | | ✓ | ngữ cảnh hồ sơ hợp lệ → snapshot, checklist, đánh giá đã có và nguồn theo mục |
| prepareReview | | | ✓ | projectId, lần nộp, lý do → nháp quyết định do Verifier chọn. Backend chỉ chấp nhận quyết định gắn với lựa chọn của Verifier |

Admin chỉ có phạm vi RAG công khai trong đề xuất này. Với Verifier, nút Duyệt/Trả gửi lựa chọn có cấu trúc. Khi Verifier nói rõ lựa chọn trong chat, Agent dùng chính tin nhắn của Verifier làm căn cứ để chuẩn bị nháp. Nếu câu hỏi mơ hồ hoặc chỉ yêu cầu đánh giá, hỏi Verifier chọn và chưa tạo nháp quyết định. Thẻ xác nhận hiển thị rõ lựa chọn. Khi dữ liệu hồ sơ đã đổi trong lúc đọc, bỏ kết quả cũ.

## API và dữ liệu đề xuất

| Method và path đề xuất | Input và quyền | Kết quả |
|---|---|---|
| POST /api/agent/chat | message bắt buộc, history theo giới hạn đã thống nhất, context tùy chọn. Khách chỉ RAG | reply, clarification hoặc action_draft, kèm steps và sources phù hợp |
| PATCH /api/agent/drafts/{id} | Version hiện tại và các trường cho phép sửa. Chỉ chủ bản nháp | DTO bản nháp với version mới. Dùng để sửa ghi chú/lý do hoặc hủy |
| POST /api/agent/drafts/{id}/confirm | Version đã xem, phiên đúng chủ và quyền còn hợp lệ | Kết quả nghiệp vụ hoặc biên nhận lần xác nhận trước. Dữ liệu lỗi theo envelope hiện có |
| GET /api/admin/ai-usage/agent/requests | Phiên Admin, limit và cursor tùy chọn | Danh sách metadata có nextCursor |
| GET /api/admin/ai-usage/agent/requests/{requestId} | UUID lượt Agent, phiên Admin | Chi tiết metadata, nguyên văn câu hỏi/lời đáp còn hạn và tool đã chạy |

Ví dụ tạo nháp từ hộp thoại bàn giao.

```json
{"message":"Báo đã dọn bãi biển sáng nay","context":{"kind":"handover","contributionId":"<uuid>"}}
```

```json
{"kind":"action_draft","draft":{"id":"<uuid>","version":1,"type":"report_handover","target":{"contributionId":"<uuid>","label":"Tình nguyện viên dọn bãi biển"},"input":{"note":"Đã dọn bãi biển sáng nay"},"expiresAt":"2026-12-05T09:15:00Z"}}
```

FE gửi `{"version":1}` khi User bấm Đã bàn giao. Kết quả minh họa `{"kind":"confirmed","result":{"contributionId":"<uuid>","status":"delivered"}}`. Sau khi FE lưu chỉnh sửa, xác nhận dùng version mới. Kết quả review giữ hành vi `accessLost` hiện có.

**Bảng agent_action_drafts đề xuất** · id UUID, actorId UUID, type enum, payload JSONB được kiểm theo type, version số nguyên dương, status gồm pending/cancelled/confirmed, createdAt và expiresAt, confirmationReceipt nullable. Bản nháp quá hạn từ chối dựa trên expiresAt. Receipt chỉ chứa dữ liệu tối thiểu để trả lại kết quả đã gửi. Xác nhận khóa bản nháp và ghi trạng thái/receipt cùng transaction với mutation. Tách entry nghiệp vụ dùng chung transaction nếu service hiện tự mở transaction. Phát SSE sau commit. Nếu thao tác rollback, chưa ghi nhận xác nhận thành công.

**Lỗi** · Theo [contract chi tiết](../../api-contract.md#contract-agent-user-và-verifier). Khi mất mạng lúc xác nhận, FE gửi lại đúng id/version để đối chiếu biên nhận. Lỗi guard trả 503 AGENT_GUARD_UNAVAILABLE. Bản nháp đủ điều kiện đã hiện vẫn xác nhận được.

## Điểm thay đổi và trách nhiệm

| File hoặc thư mục | Trách nhiệm dự kiến |
|---|---|
| be/src/modules/chat/chat.route.ts, chat.model.ts | Đăng ký route và thêm phương thức gọi tool riêng dùng chung kết nối Ollama |
| be/src/modules/chat/chat.agent.ts, chat.tools.ts | Điều phối lượt, validate tool, đếm readSteps, dựng tool result và bản nháp theo vai |
| be/src/modules/chat/chat.retrieval.ts | Dùng lại retrieve và lọc nguồn hiện hành cho searchKnowledge |
| be/src/modules/chat/agent-actions.* | Tạo, chỉnh, hủy, xác nhận nháp. actionId định danh thao tác, version khóa nội dung đã xem, actorId gắn người xác nhận |
| be/src/infrastructure/database/schema.ts, be/drizzle | Schema và migration bản nháp, khóa và biên nhận chống gửi trùng |
| Contributions và verification service | Dùng lại commitContribution, transitionContribution và reviewProject cùng quy tắc quyền/audit. expectedSubmissionNo giữ đúng snapshot, gồm trường hợp legacy null theo contract hiện có |
| packages/domain/src | DTO chung cho context, tool result, draft và confirm |
| fe/src/libs/api, ChatWidget, dashboard, contributions và ReviewPanel | Gọi Agent từ cùng một ô chat, truyền ngữ cảnh hai điểm báo bàn giao, hiển thị bản nháp và cập nhật kết quả nghiệp vụ |

## Thứ tự thực hiện và tiêu chí kiểm chứng

Chạy test backend tập trung từ thư mục `be` bằng `node --test tests/integration/<tên-file>.test.ts`. Test frontend dùng runner trong `fe/package.json`. Dùng DB thử nghiệm hiện có, không chạy migration thử trên Supabase dùng chung. Tên file mới dưới đây là đề xuất kỹ thuật cần duyệt cùng plan.

### Task 1 · Contract, cấu hình và fixture

**File** · `packages/domain/src/agent.ts`, `be/src/modules/chat/agent.schema.ts`, `be/src/config/env.ts`, `be/.env.example`, `fe/src/libs/api/chat.ts`, `docs/api-contract.md`.

- [x] Viết ca schema cho `AgentChatRequest`, `AgentChatResult`, `AgentActionDraft`, `AgentActionReceipt` và `AdminAgentRequestDetail`. Kiểm UUID, giới hạn chuỗi, union phân biệt theo kind/type, số lượng nguyên, expectedSubmissionNo nullable và cấm gán actor từ body. Lượt chạy RED xác nhận module schema chưa tồn tại.
- [x] Tạo DTO dùng chung và schema Zod. FE dùng DTO khi gọi API. Cấu hình `AGENT_ENABLED` để bật theo môi trường, `AGENT_MODEL` mặc định dùng `OLLAMA_MODEL`, timeout tổng mặc định 120.000 ms. Contract bổ sung endpoint dò Agent để widget quay về RAG hiện có khi tắt. Gắn widget trong Task 2.
- [x] Chạy kiểm schema, typecheck và kiểm caller cũ. Chuẩn bị fixture guest, User, Verifier, Admin, dự án ẩn và hồ sơ legacy, cùng mock Ollama trả tool call. 10/10 test schema, cấu hình và bảo mật RAG qua. Typecheck toàn repo qua. Baseline FE có hai lỗi mock thu chi và chứng từ.

### Task 2 · Guard, Ollama và trải nghiệm đọc trong một ô chat

**File** · `be/src/modules/chat/chat.route.ts`, `chat.model.ts`, `chat.agent.ts`, `chat.tools.ts`, `chat.retrieval.ts`; `fe/src/presentation/modules/chat/ChatWidget.tsx`; test `be/tests/integration/agent-chat.test.ts`.

- [x] Thêm ca guard ALLOW/BLOCK/CLARIFY/lỗi, guest chọn RAG, User gọi tool nghiệp vụ, combined RAG và khoản góp, role giả, tool lạ, sai schema, dự án ẩn, vượt ba bước, cancel và kết quả về muộn. Các ca schema, Agent và hồi quy RAG chạy 20/20.
- [x] Viết `runAgent(input, actor, signal)`. Kiểm guard trước model, dựng registry theo actor. `readSteps` đếm mỗi lần thực thi tool đọc gồm searchKnowledge. Response sau ba bước vẫn có thể tổng hợp dữ liệu đã kiểm. Tool lỗi có trạng thái riêng. `runId` là UUID do server cấp. Test vòng lặp, quyền theo vai, giới hạn và hủy đã qua.
- [x] Nối `searchKnowledge` với retrieval công khai. Dùng dữ liệu catalog, project progress và dashboard/contributions đang có cho `findProjects`, `getProjectProgress`, `getMyContributions`. Tool result chỉ chứa field cần trả, kiểm citation khi dùng RAG. Test PGlite xác nhận dự án ẩn bị loại khỏi kết quả và không đọc được tiến độ.
- [x] Gắn một ChatWidget với route Agent, hỗ trợ ngữ cảnh màn hình, chọn đối tượng khi mơ hồ, nút Dừng, kết quả và đường dẫn thủ công. Playwright đã chạy đường Agent và hồi quy RAG. Smoke Ollama `qwen3:4b` gọi được tool và chạy lượt kế tiếp. Ca RAG đã hiển thị trích đoạn đã kiểm khi câu tổng hợp từ model chưa hợp lệ.

### Task 3 · Bản nháp, xác nhận và hai điểm báo bàn giao

**File** · `be/src/infrastructure/database/schema.ts`, migration mới trong `be/drizzle`, `be/src/modules/chat/agent-actions.repository.ts`, `agent-actions.service.ts`, `chat.tools.ts`; `be/src/modules/contributions/contributions.service.ts`; `fe/src/presentation/modules/dashboard/pages/MyDashboardPage.tsx`, `fe/src/presentation/modules/contributions/components/ContributionsTable.tsx`; test `be/tests/integration/agent-actions.test.ts`.

- [x] Viết ca xác nhận đúng/sai actor, version cũ, 15 phút, hủy, hai confirm cùng lúc, timeout sau commit, biên nhận 24 giờ, model tắt sau khi đã có nháp và rollback lỗi nghiệp vụ. PGlite kiểm xung đột ngữ cảnh, nhiều nháp cùng khớp và đổi nháp nguyên tử. Playwright kiểm mất phản hồi sau commit rồi lấy lại biên nhận.
- [x] Thêm bảng nháp và biên nhận. `actorId` lấy từ phiên, `expiresAt` tính từ lúc tạo, `version` bắt đầu 1, tăng khi sửa. `confirmedAt` tính từ lúc nghiệp vụ thành công. Query retry tra biên nhận đúng actor/version trước kiểm TTL nháp. Khi hết 24 giờ, nháp đã xác nhận vẫn không chạy lại mutation. Migration 0034 áp dụng thành công trong PGlite.
- [x] Tách phần mutate dùng chung transaction trong service hiện có. `confirmDraft` khóa nháp rồi dùng thứ tự khóa nghiệp vụ hiện có, ghi mutation, audit và receipt cùng transaction. Test đồng thời, rollback audit và SSE đúng một lần đã qua.
- [x] Làm `prepareHandover` và UI từ thẻ Cần bạn xử lý, hộp thoại Báo đã bàn giao và chat chung. Edit qua chat dùng chung quy tắc với PATCH. Playwright qua hai điểm vào, chỉnh ghi chú, gửi báo bàn giao và lấy lại biên nhận khi mất phản hồi sau commit.
- [x] Làm `prepareContribution` và thẻ xác nhận vật phẩm/công sức. Kiểm projectId/needItemId còn hợp lệ và số lượng còn chỗ tại thời điểm ghi. Test tranh chấp sức chứa và E2E xác nhận góp vật phẩm đã qua.

### Task 4 · Verifier theo đúng hồ sơ và lần nộp

**File** · `be/src/modules/chat/agent-verifier.ts`, `agent-actions.service.ts`, `be/src/modules/verification/verification.service.ts`; `fe/src/presentation/modules/verification/components/ReviewPanel.tsx`; test `be/tests/integration/agent-verifier.test.ts`.

- [x] Viết ca Verifier là người điều phối, hồ sơ ẩn hoặc hết quyền, stale submission, legacy null, hai Verifier cùng xác nhận, lý do trả rỗng và câu “có nên trả hồ sơ?” không tạo nháp. Test Agent Verifier qua trên PGlite.
- [x] `getVerificationDossier` đọc snapshot/checklist/đánh giá có quyền. `prepareReview` dùng lựa chọn rõ do Verifier cung cấp, lý do và snapshot. Kiểm lại quyền và lần nộp trước khi trả nội dung nhạy cảm và khi confirm. Dùng nội bộ review hiện có với transaction xác nhận chung.
- [x] Gắn ngữ cảnh hồ sơ trong ReviewPanel, hỗ trợ sửa lý do qua thẻ/chat và nút xác nhận theo quyết định. Khi `accessLost:true`, bỏ detail hiện tại và về hàng chờ. Playwright qua phiên Verifier với hồ sơ legacy và xác nhận trả.
  - Rà soát phát hiện lựa chọn trên nút có thể tồn tại sang lượt chat sau. FE dùng lựa chọn đó cho một lượt. Backend ưu tiên quyết định nói rõ trong tin nhắn hiện tại. Test chuyển Duyệt sang Trả xác nhận hủy nháp Duyệt cũ mà không gửi quyết định.

### Task 5 · Theo dõi lượt và Admin đọc trực tiếp

**File** · `be/src/modules/chat/chat.route.ts`, `agent-telemetry.repository.ts`, `chat.retention.ts`; `be/src/modules/admin/admin.route.ts`, `admin.agent-requests.repository.ts`; `be/src/infrastructure/database/schema.ts`; `fe/src/presentation/modules/admin/pages/AiUsagePage.tsx`; test `be/tests/integration/admin-agent-requests.test.ts`.

- [x] Kiểm API Admin mở chi tiết trực tiếp, User/Verifier bị từ chối, guest chỉ metadata, câu hỏi/lời đáp nguyên văn, reply null khi chưa phát hành, tool theo thứ tự và nội dung hết hạn. Test xác nhận không có nhật ký mở và response có `no-store`.
- [x] Lưu metadata, bước tool và nội dung trong bảng riêng. `conversationId` gắn chủ hội thoại. `lastMessageAt` quyết định cutoff 90 ngày khi đọc. Lưu tin nhắn gốc trước guard cho phiên User/Verifier và lời đáp sau sự kiện phát hành. Job giữ metadata khi xóa nội dung. API tracking Agent và hồi quy tracking RAG đạt 7/7.
- [x] Mở rộng danh sách theo dõi AI để chọn lượt Agent. Dialog Admin hiển thị văn bản thuần, trạng thái lời đáp và tool theo thứ tự. Playwright xác nhận mở trực tiếp và giữ nguyên đường theo dõi RAG.
  - Ngày 06/12/2026, An yêu cầu gộp lượt Agent và RAG. FE dùng hai API hiện có để đưa cả hai vào bảng Request gần nhất, sắp theo thời điểm và lọc theo khoảng đã áp dụng. Mở dòng Agent vẫn tải nguyên văn tin nhắn, lời đáp và tool qua API chi tiết.
  - Playwright Edge qua 10/10 ca Agent và quản trị AI. Ca sửa xác nhận bảng chung còn lượt RAG cũ, lượt Agent mới xếp đầu, mở đúng chi tiết Agent và bộ lọc ngày loại cả hai loại lượt.

### Task 6 · Nghiệm thu tích hợp

- [x] Chạy `npm test`, `npm run typecheck`, `npm run build` và E2E liên quan. Smoke từ một ô chat qua cả tám tool, hai đường vào báo bàn giao, nháp User/Verifier và chi tiết lượt Admin.
  - Domain 84/84. Backend đạt 293/293 với `node --test --test-concurrency=3 --test-reporter=spec "tests/**/*.test.ts"` từ `be`. Lượt chạy tải cao từng trượt ca định thời Guard cũ, ca này qua khi chạy riêng và trong lần giới hạn concurrency. Frontend 46/48 với hai ca baseline ở `fe/tests/mock-api.test.ts` về sổ thu chi và chứng từ US-5. Vì vậy `npm test` vẫn chưa xanh toàn repo.
  - Typecheck và build production qua. Playwright Edge Agent/RAG/Admin đạt 16/16. Dữ liệu demo và hồ sơ legacy được kiểm trên PGlite. Drizzle đã đối chiếu schema và không sinh thêm migration.
  - Kiểm tra cuối qua 27/27 ca BE tập trung và 3/3 ca E2E Agent sau cập nhật guard.
  - Theo yêu cầu tiếp theo của An, đã áp dụng `0034_agent_action_drafts` và `0035_agent_request_tracking` lên Supabase trong cùng một transaction. Kết nối mới xác nhận journal 36/36, năm bảng bật RLS, bốn index và 13 ràng buộc. Bản sao lưu schema `public` và `drizzle` được kiểm danh mục trước khi áp dụng. Lượt này chỉ triển khai schema.
- [x] Đo mô hình với bộ câu tiếng Việt có nhãn tool, đối tượng, kết quả hỏi lại, p50/p95. E2E kiểm model không khả dụng, hủy tra cứu và mất phản hồi sau commit. Test HTTP kiểm guard lỗi và tắt Agent sau khi nháp đã được chuẩn bị.
  - `node be/scripts/eval-agent.ts` dùng Ollama 0.40.14, `qwen3:4b`, `think:false`, deadline 35 giây, guard và embedding fixture trên DB thử nghiệm. Đạt 9/9, p50 12.507 ms, p95 27.343 ms. Ca RAG dùng `partial` với nguồn đã kiểm do đầu ra tổng hợp chưa hợp lệ.
  - `node be/scripts/eval-agent.ts --real-guard` dùng classifier tiếng Việt đã pin revision và Judge `qwen3:1.7b`, deadline lượt đo 100 giây và Judge 45 giây. Đạt 7/9 trước điều chỉnh ví dụ theo màn hình, p50 29.047 ms, p95 77.096 ms. Hai ca hỏi lại là tiến độ dự án đang mở và nháp trả hồ sơ.
  - Lượt chạy lại `--real-guard --cases=progress,prepare-review` sau điều chỉnh đạt 2/2, lần lượt 22.483 ms và 37.315 ms. Hai lượt chạy có phạm vi khác nhau. Embedding trong phép đo vẫn là fixture.
  - Lượt chạy lại đủ 9 ca sau khi áp dụng schema Supabase đạt 9/9. Runner dùng PGlite tạm, dữ liệu demo và embedding fixture. Kết quả chi tiết ở cuối kế hoạch.
- [x] Đối chiếu route, DTO, caller, dữ liệu cũ và Jira. Ghi các route FE đã nối, kết quả, phần còn phụ thuộc SCRUM-61/62/74/75/78 và chạy `graphify update .`.
  - Đã đối chiếu 14 ticket trong Jira. Ghi các caller và phần phụ thuộc giai đoạn 2 trong [API contract](../../api-contract.md#contract-agent-user-và-verifier). Gồm lịch sử/xóa hội thoại SCRUM-61/62, tổng hợp/bộ lọc SCRUM-74/75 và retention SCRUM-78. Tab list/detail Agent đã nối theo SCRUM-76/77.
  - Graphify cập nhật thành công 3.778 node và 13.414 cạnh. Lệnh báo thiếu trình phân tích SQL. Migration đã được kiểm riêng qua Drizzle và PGlite.

### Kết quả chạy lại bộ eval Agent ngày 05/12/2026

Chạy `node be/scripts/eval-agent.ts --real-guard` với Ollama 0.40.14, `qwen3:4b`, classifier tiếng Việt revision `4aad8b6ddb670ba82175bced36bd983d417f30c4` và Judge `qwen3:1.7b`. Deadline lượt eval 100 giây, Judge 45 giây. Quan sát Ollama cấp 4.096 token context và chạy 100% GPU cho Agent trong lượt đo.

**Đạt 9/9 ca.** p50 **32,64 giây**, p95 **74,38 giây**. Với chín mẫu, p95 trùng thời gian ca chậm nhất.

| Ca | Tool hoặc hành vi quan sát | Kết quả | Giây |
|---|---|---|---:|
| Hướng dẫn tạo dự án | `searchKnowledge` | Đạt, trả trích đoạn đã kiểm | 33,29 |
| Tìm dự án Hoa Mai | `findProjects` | Đạt | 60,33 |
| Tiến độ dự án đang mở | `getProjectProgress` | Đạt | 24,71 |
| Khoản góp của User | `getMyContributions` | Đạt | 74,38 |
| Nháp góp 5 phần cơm | `prepareContribution` | Đạt | 25,07 |
| Nháp báo bàn giao đúng khoản | `prepareHandover` | Đạt | 22,03 |
| Rà hồ sơ Verifier legacy | `getVerificationDossier` | Đạt | 46,77 |
| Nháp trả đúng hồ sơ | `prepareReview` | Đạt | 32,64 |
| Hai thao tác trong một câu | Hỏi chọn thao tác trước khi gọi tool | Đạt | 6,82 |

Ca hướng dẫn có mã `CHAT_OUTPUT_INVALID`. Bộ eval tính đạt vì Agent gọi đúng tool và trả nguồn phù hợp qua `partial`; câu tổng hợp của model chưa hợp lệ. Ba ca thao tác dừng ở bản nháp. Lượt này đo trên tiến trình Agent local, không đi qua API đã deploy hay ghi dữ liệu lên Supabase.

# Kế hoạch triển khai Agent User và Verifier

**Trạng thái** · Đề xuất kỹ thuật chờ An duyệt.

**Mục tiêu** · Tích hợp tra cứu RAG, tra dữ liệu hiện tại và chuẩn bị thao tác ngay trong một ô chat. Dùng Ollama tool calling, TypeScript/Express, PostgreSQL/Drizzle và frontend hiện tại.

**Đặc tả** · [SRS mục 6.6](../../GomNang_SRS_v2.0_theo-doi-chat-2026-12-05.docx), [API contract giai đoạn 2](../../api-contract.md) và SCRUM-56–60, SCRUM-63/64.

## Phạm vi đã chốt

- Một ô chat. LLM tự chọn RAG hoặc tool nghiệp vụ, có thể phối hợp cả hai trong cùng lượt. Tối đa ba lần chạy tool đọc mỗi lượt, gồm RAG.
- User tra cứu và chuẩn bị góp vật phẩm/công sức hoặc báo bàn giao. Báo bàn giao hỗ trợ từ Cần bạn xử lý và hộp thoại Báo đã bàn giao. Khoản chuyển sang chờ người điều phối xác nhận.
- Verifier rà hồ sơ đúng lần nộp, soạn nhận xét và tự chọn Duyệt hoặc Trả hồ sơ. Backend gửi thao tác sau xác nhận.
- Bản nháp lưu PostgreSQL. API xác nhận nằm ngoài danh sách tool model có thể chọn.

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

Ví dụ tạo nháp từ hộp thoại bàn giao.

```json
{"message":"Báo đã dọn bãi biển sáng nay","context":{"kind":"handover","contributionId":"<uuid>"}}
```

```json
{"kind":"action_draft","draft":{"id":"<uuid>","version":1,"type":"report_handover","target":{"contributionId":"<uuid>","label":"Tình nguyện viên dọn bãi biển"},"input":{"note":"Đã dọn bãi biển sáng nay"},"expiresAt":"2026-12-05T09:15:00Z"}}
```

FE gửi `{"version":1}` khi User bấm Đã bàn giao. Kết quả minh họa `{"kind":"confirmed","result":{"contributionId":"<uuid>","status":"delivered"}}`. Sau khi FE lưu chỉnh sửa, xác nhận dùng version mới. Kết quả review giữ hành vi `accessLost` hiện có.

**Bảng agent_action_drafts đề xuất** · id UUID, actorId UUID, type enum, payload JSONB được kiểm theo type, version số nguyên dương, status gồm pending/cancelled/confirmed, createdAt và expiresAt, confirmationReceipt nullable. Bản nháp quá hạn từ chối dựa trên expiresAt. Receipt chỉ chứa dữ liệu tối thiểu để trả lại kết quả đã gửi. Xác nhận khóa bản nháp và ghi trạng thái/receipt cùng transaction với mutation. Tách entry nghiệp vụ dùng chung transaction nếu service hiện tự mở transaction. Phát SSE sau commit. Nếu thao tác rollback, chưa ghi nhận xác nhận thành công.

**Lỗi cần thống nhất** · 400 payload sai schema, 401 mất phiên, 404 bản nháp không tồn tại hoặc ngoài quyền, 409 nháp hết hạn/cũ hoặc xung đột trạng thái. Giữ mã lỗi nghiệp vụ như EXCEEDS_REMAINING, INVALID_TRANSITION, CONFLICT_OF_INTEREST và SUBMISSION_CHANGED. Khi mất mạng lúc xác nhận, FE có thể gửi lại đúng id/version để đối chiếu biên nhận. Cần duyệt TTL, retention, schema chính thức và mã lỗi trước khi triển khai.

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

- [ ] **Contract** · Đối chiếu caller và dữ liệu cũ, cập nhật contract/DTO sau khi An duyệt. Chốt cách cấp version, lỗi và cơ chế transaction chia sẻ.
- [ ] **Agent đọc** · Triển khai searchKnowledge, findProjects, getProjectProgress, getMyContributions. Kiểm câu RAG, câu kết hợp RAG với dữ liệu thật, dự án ẩn, quyền trên khoản góp, thao tác Dừng và giới hạn bước. Chạy lại ca RAG hiện có.
- [ ] **Đóng góp có xác nhận** · Làm prepareHandover từ hai điểm vào, sau đó prepareContribution cho vật phẩm và công sức. Kiểm trạng thái trước/sau xác nhận, nháp hết hạn, chỉnh version, gửi đồng thời, mất phản hồi sau commit và số lượng đã thay đổi.
- [ ] **Verifier** · Làm getVerificationDossier và prepareReview. Kiểm xung đột lợi ích, đổi lần nộp, legacy null, hai Verifier cùng gửi, lý do trả trống và FE quay về hàng chờ khi accessLost.
- [ ] **Kiểm chứng tích hợp** · Chạy test/typecheck và smoke FE/BE. Đo model trên bộ câu tiếng Việt gồm chọn đúng tool, hỏi lại khi mơ hồ, đối số đúng và p50/p95. Tắt Ollama để kiểm thao tác thủ công và bước xác nhận nháp còn hiệu lực.

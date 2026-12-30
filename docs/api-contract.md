# API contract — GOM NẮNG

<a id="agent-rag-visibility"></a>

## 30/12/2026 · Thời điểm kiểm tra nguồn dự án của Agent

Liên quan [SCRUM-61](https://phaman0301.atlassian.net/browse/SCRUM-61), [SCRUM-62](https://phaman0301.atlassian.net/browse/SCRUM-62) và [SCRUM-78](https://phaman0301.atlassian.net/browse/SCRUM-78). Giữ nguyên schema và DTO của `POST /api/agent/chat` bên dưới. Phiên tùy chọn. Với `searchKnowledge`, Guest, User, Verifier và Admin qua API đều chỉ tra được hướng dẫn và dự án công khai.

1. **Khi lấy nguồn cho model**, SQL loại dự án bị ẩn, xóa mềm hoặc ngoài các trạng thái `published`, `in_progress`, `completed`, `cancelled` trước khi lấy Top K. Tool kiểm URL và nội dung theo nhóm, giữ `indexedSources` tại BE và trả nguồn đã lọc cho model. Nếu Admin ẩn dự án ngay sau truy vấn, model vẫn có thể nhận trích đoạn và dùng nó để chọn tool tiếp theo.
2. **Khi chốt câu trả lời RAG**, Agent kiểm lại tập ID dự án từ các lượt tra cứu. Chỉ có hướng dẫn hoặc tập rỗng thì không cần đọc bảng dự án. Nếu một dự án mất công khai, bỏ toàn bộ phần RAG, kể cả nguồn hướng dẫn đi kèm. Khi model dừng gọi tool, trả `refused/NO_EVIDENCE` nếu không có dữ kiện khác, hoặc `partial/NO_EVIDENCE` chỉ giữ dữ kiện độc lập đã xác minh. Khi model lỗi hoặc chạm giới hạn, `partialWithEvidence` giữ mã nguyên nhân và chỉ dùng trích đoạn nếu nguồn còn hợp lệ.

Ví dụ Guest gửi `{"message":"Mùa sen tím làm gì?","history":[]}`. Nếu dự án bị ẩn sau truy vấn và không có dữ kiện khác, HTTP 200 có thể chứa `"resultCount":1` ở bước tra cứu nhưng `"sources":[]` ở kết quả cuối. Xem [JSON đầy đủ và các trường nội bộ](superpowers/plans/2026-12-30-bo-kiem-tra-cong-khai-lap-trong-search-knowledge.md#2-contract-và-ma-trận-quyền). Request sai schema vẫn trả 400 `BAD_REQUEST`.

**Đã kiểm tra local.** 47/47 test BE liên quan đạt, gồm hai thời điểm ẩn dự án và nhánh có dữ kiện từ tool khác. TypeScript đạt. Với PGlite, model và embedding giả lập, lượt tra một dự án công khai giảm từ 4 xuống 3 lần gọi `db.select`. Hướng dẫn thuần và tập rỗng vẫn cần 2 lần. `askAgent` và `ChatWidget` dùng được DTO hiện hành. Không cần thay đổi FE, migration hoặc lập lại chỉ mục. Chưa đo độ trễ với Ollama và PostgreSQL thật.

## 22/12/2026 · Chatbot chỉ dùng Agent · SCRUM-61, SCRUM-62, SCRUM-78

**FE và BE đã tích hợp local. Kiểm thử tự động qua với model giả. Lượt thử HTTP với qwen3:4b thật gặp 504 AGENT_TIMEOUT sau khi Judge cho phép.** Mục này thay thế các mô tả đường chat độc lập, fallback và Judge kênh RAG ở các phiên bản cũ bên dưới. Các API thống kê lịch sử vẫn đọc dữ liệu cũ. Xem [kế hoạch và liên kết Jira](ke-hoach/2026-12-22-don-gian-hoa-chatbot.md).

Khi Agent tắt, GET /api/agent/model trả null và POST /api/agent/chat trả 404. Widget khóa gửi khi thiếu model, không tự gửi lại qua kênh khác. Tool searchKnowledge vẫn dùng RAG. DTO Agent giữ nguyên, kể cả tương thích interaction cũ. User mới gửi history rỗng. Lượt sửa nháp lấy lịch sử nháp, caller cũ có interactionId ưu tiên lịch sử interaction. Agent Service và Guard không thay đổi HTTP.

### Endpoint và quyền


| Endpoint | Quyền, request | Kết quả hiện hành |
|---|---|---|
| GET /api/chat/model và POST /api/chat | Đã gỡ | 404 NOT_FOUND. Không xóa đường dẫn /api/chat của Ollama ở phía nhà cung cấp. |
| GET /api/agent/model | Công khai, không body | 200 {name:string,available:boolean} hoặc null. Chỉ báo cấu hình, không chứng minh model đã sẵn sàng. |
| POST /api/agent/chat | Phiên tùy chọn, JSON AgentChatRequest | 200 AgentChatResult hoặc lỗi bên dưới. Giữ Cache-Control no-store. |
| GET /api/agent/history | Chỉ User. before hoặc cursor tùy chọn, limit mặc định 30, tối đa 100, conversationId tùy chọn | Trang items, nextCursor và snapshot phiên nếu yêu cầu. Phân trang lịch sử tài khoản độc lập với ngữ cảnh AI. |
| GET /api/agent/drafts/pending và /api/agent/interactions/pending | Chỉ User, phân trang như trước | Giữ DTO trang và xử lý tương thích. |
| PATCH /api/agent/drafts/:id và POST /api/agent/drafts/:id/confirm | Đăng nhập, đúng chủ và vai, AgentDraftUpdate hoặc {version:int dương} | Giữ 200/204 theo PATCH, receipt khi xác nhận, kiểm tra trạng thái và chống xác nhận lặp. |

| Vai | Lịch sử AI | Tool đọc | Tool chuẩn bị hành động |
|---|---|---|---|
| Guest | FE | searchKnowledge | Không |
| User | BE theo phiên, nháp hoặc interaction | searchKnowledge, findProjects, getProjectProgress, getMyContributions | prepareContribution, prepareHandover |
| Verifier | FE | searchKnowledge, getVerificationDossier | prepareReview |
| Admin qua API | Client | searchKnowledge | Không |

Giữ kiểm tra quyền tại chat.tools.ts và agent-actions.service.ts. Guard ALLOW không cấp quyền. Không thêm UI Admin. Không cho client tự khai role hoặc runId.

### DTO POST /api/agent/chat

Nguồn đối chiếu [agent.ts](../packages/domain/src/agent.ts), [types.ts](../packages/domain/src/types.ts), [agent.schema.ts](../be/src/modules/chat/agent.schema.ts) và [chat.schema.ts](../be/src/modules/chat/chat.schema.ts). Giữ strictObject và schema chatMessage dùng chung. Không xóa ChatRequest do AgentChatRequest đang kế thừa kiểu này. ChatUiTurn hiện dùng ChatReply['status'], cần đối chiếu kiểu trước khi dọn ChatReply.

| Field | Kiểu và bắt buộc | Ý nghĩa và kiểm tra |
|---|---|---|
| message | string, bắt buộc | Trim, 1–1000, giữ kiểm tra ký tự cấm. |
| history | ChatTurn[] tùy chọn, mặc định [] | Tối đa 8 tin, role user hoặc assistant, content trim 1–3000. Vẫn validate body trước khi bỏ qua history cho User. |
| conversationId | UUID tùy chọn | Phiên hiện tại. Bắt buộc với projectChoice. BE kiểm chủ và hạn. |
| clientMessageId | UUID tùy chọn trong schema | FE User luôn tạo khi gửi mới, giữ lại đúng ID và nội dung khi retry chưa rõ kết quả. |
| context | Union tùy chọn | project có projectId UUID, handover có contributionId UUID, verification có projectId UUID, expectedSubmissionNo số nguyên dương hoặc null và decision approve/reject tùy chọn. |
| selectedDraft | {id:UUID,version:int dương} tùy chọn | Chỉ gửi khi sửa nháp. BE xác định mode draft_edit. |
| projectChoice | {requestId:UUID,projectId:UUID} tùy chọn | Chỉ User. Không kèm selectedDraft, context, interactionId hoặc resolvesRequestId. Xác minh request còn hiệu lực. |
| interactionId, resolvesRequestId, expectedInteractionVersion | Hai UUID và một số nguyên dương, tùy chọn | Giữ caller cũ và ràng buộc trong service. Không tự chọn interaction cho tin mới. |

Response bắt buộc có runId UUID, message string, steps AgentStep[], sources ChatSource[] và kind. conversationId, interactionId, interactionStatus, interactionChoices giữ tùy chọn theo DTO. reply là câu trả lời, clarification có thể có choices gồm id và label, refused và partial có reasonCode và có thể có manualTarget, action_draft bắt buộc có draft. Không đổi field thành status của ChatReply cũ.

Ví dụ minh họa User hỏi tiếp, các ID là dữ liệu giả.

```json
{
  "message": "Còn ở Huế thì sao?",
  "conversationId": "51740a31-a3c5-472a-9ad9-3c19aab4adce",
  "clientMessageId": "66711a59-ab3b-45a4-90ea-9b2deb334651",
  "history": []
}
```

Một response hợp lệ về cấu trúc khi cần làm rõ, không giả định model chắc chắn chọn nhánh này.

```json
{
  "kind": "clarification",
  "runId": "aaeb89f0-7532-42a2-b49b-9105a9ea0e1c",
  "conversationId": "51740a31-a3c5-472a-9ad9-3c19aab4adce",
  "message": "Bạn muốn tìm dự án ở Huế hay hỏi về một dự án cụ thể?",
  "steps": [],
  "sources": []
}
```

Ví dụ Guest truyền lịch sử đã lọc.

```json
{
  "message": "Còn đổi mật khẩu thì sao?",
  "history": [
    {"role": "user", "content": "Đăng nhập ở đâu?"},
    {"role": "assistant", "content": "Bạn chọn Đăng nhập trên trang chủ."}
  ]
}
```

Lỗi tiêu biểu giữ nguyên gồm 400 BAD_REQUEST, 401 khi API yêu cầu phiên mà chưa xác thực, 403 USER_REQUIRED, 404 AGENT_CONVERSATION_NOT_FOUND hoặc AGENT_DRAFT_NOT_FOUND, 409 AGENT_MESSAGE_PENDING, AGENT_MESSAGE_CONFLICT, AGENT_MESSAGE_FINISHED hoặc AGENT_INTERACTION_CHANGED. Giữ cách ánh xạ lỗi Guard thành 503 AGENT_GUARD_UNAVAILABLE trong runAgent, phân biệt timeout Agent với client hủy kết nối. Không ghi response lần hai sau khi đóng kết nối. BLOCK và CLARIFY là kết quả nghiệp vụ HTTP 200.

```json
{
  "error": {
    "code": "AGENT_MESSAGE_CONFLICT",
    "message": "Mã gửi đã dùng cho tin khác."
  }
}
```

**Giai đoạn 2** · Kiểm tra client ngoài repo và lịch chuyển đổi trước khi triển khai chung. Caller cần dùng kind/message/runId của Agent thay cho status/reply/x-chat-run-id của RAG cũ.


## Chuẩn hóa địa điểm dự án · SCRUM-22/23 và SCRUM-32/33

Đã đồng bộ yêu cầu địa chỉ với [SRS v2.1](SRS/GomNang_SRS_v2.1_2026-12-09.docx) ngày 10/12/2026 tại DA-02–DA-05, DA-08, DA-13, dữ liệu dự án, API, Agent và các tiêu chí AC-SRS-03/06/14.

**Trạng thái** · Contract ghi mới đã tích hợp trên nhánh `AN_thaydoidiadiem`. Danh mục `vn-2026-12-10` gồm 34 tỉnh/thành phố và 3.321 đơn vị cấp xã. [Kế hoạch và kiểm chứng](superpowers/plans/2026-12-10-chuan-hoa-dia-diem-du-an.md) · [SCRUM-22](https://phaman0301.atlassian.net/browse/SCRUM-22) · [SCRUM-23](https://phaman0301.atlassian.net/browse/SCRUM-23) · [SCRUM-32](https://phaman0301.atlassian.net/browse/SCRUM-32) · [SCRUM-33](https://phaman0301.atlassian.net/browse/SCRUM-33)

| Endpoint | Hành vi |
|---|---|
| GET `/api/locations/provinces` và GET `/api/locations/provinces/:provinceCode/wards` | Công khai, trả `{catalogVersion,items}`. Tỉnh có `code,name`. Phường/xã thêm `provinceCode,kind` gồm `ward\|commune\|special_zone`. Mã tỉnh sai định dạng trả 400, không có trong danh mục trả 404 `PROVINCE_NOT_FOUND`. |
| POST `/api/projects`, PUT `/api/projects/:id` | User tạo, chủ dự án sửa theo quyền và trạng thái hiện có. Body ghi dùng `address:{provinceCode,wardCode,detail}` bắt buộc thay cho `location`. Mã dạng chuỗi 2 và 5 chữ số. `detail` trim 1–200 ký tự. Body sai shape trả 400. Mã không tồn tại, cặp mã sai hoặc chuỗi địa chỉ ghép quá dài trả 422 `VALIDATION_FAILED`. |
| GET `/api/projects` và GET `/api/projects/:id` | Giữ `location` và thêm `address` gồm mã, tên tỉnh/thành, mã, tên phường/xã, `detail`. Có thể trả `address:null` nếu chưa có mã phường hoặc `detail:null` nếu chi tiết legacy chưa xác định. Quyền đọc và bộ lọc danh sách web theo contract hiện hành. |
| POST `/api/projects/:id/submit` | Kiểm địa chỉ đã lưu trước khi nộp hoặc nộp lại. Thiếu địa chỉ chuẩn trả 422 `VALIDATION_FAILED` tại `details.address`. Snapshot mới có `schemaVersion:2` và lưu mã, tên, chi tiết và chuỗi hiển thị. Hồ sơ cũ đã gửi duyệt theo dữ liệu gốc. |
| POST `/api/projects/:id/change-requests` và POST `…/:requestId/review` | Chủ User được gửi nhóm `address` mới. Bắt buộc bổ sung nhóm này nếu địa chỉ dự án còn thiếu chuẩn. Đề nghị lưu `before.address` và `proposed.address` dạng `{location,address}`. Verifier duyệt theo quyền hiện hành. Địa chỉ công khai chỉ đổi khi duyệt. Điểm tập kết thuộc từng ca. Đề nghị cũ vẫn xử lý theo payload đã nộp. Nếu địa chỉ đã đổi hoặc mã đề nghị hết hiệu lực, trả 409 `PROJECT_CONTENT_CHANGED`. |
| POST `/api/agent/chat` | Giữ DTO chat. `findProjects` lọc tỉnh/phường từ địa danh đã chuẩn hóa, có đối chiếu tỉnh cho dữ liệu cũ xác định chắc chắn. Địa danh mơ hồ trả câu hỏi làm rõ. |

Ví dụ phần địa chỉ của body tạo, sửa hoặc đề nghị sửa:

```json
{"address":{"provinceCode":"79","wardCode":"26800","detail":"Trường UTE, cổng chính"}}
```

**Giai đoạn 2.** Supabase dùng chung đã áp migration `0041_project_address` ngày 10/12/2026, journal khớp 42/42. BE khởi động với bản có migration này. Phát hành BE/FE cùng DTO ghi mới. Preview trên 33 dự án chưa xóa xác định được tỉnh/thành cho 31 dòng, 2 dòng chưa nhận diện được và không dòng nào đủ căn cứ điền mã phường/xã. Chủ dự án chọn địa chỉ chuẩn khi cập nhật theo luồng hiện hành. Có thể chạy lại preview từ thư mục `be` bằng `node --env-file-if-exists=.env scripts/backfill-project-address.ts`. Chế độ `--apply` chỉ điền các dòng khớp phường/xã chắc chắn. [Ma trận quyền và ví dụ](superpowers/plans/2026-12-10-chuan-hoa-dia-diem-du-an.md#3-api-contract-dự-kiến)

Phần [API giai đoạn 2](#api-giai-đoạn-2-theo-jira) cập nhật theo Jira GomNang ngày 30/11/2026. Các mục từ `1` đến `US-10` mô tả API hiện tại, dựa trên lần đối chiếu source ngày 25/10/2026. Nguồn kỹ thuật gồm [app.ts](../be/src/app.ts), [feature routes](../be/src/modules), [domain types](../packages/domain/src/types.ts) và [HTTP adapter](../fe/src/libs/api/http).

## Cập nhật contract theo chức năng

Mỗi nhóm chức năng thực hiện theo thứ tự sau.

1. Rà schema/DTO, caller BE–FE và dữ liệu cũ liên quan để xác định tác động.
2. Thống nhất schema request/response và DTO dùng chung, cập nhật bảng contract của nhóm trước khi triển khai logic BE. Ghi rõ tên trường, kiểu, tính bắt buộc, trạng thái, quyền, lỗi và ví dụ JSON. Các chi tiết ảnh hưởng tích hợp của nhóm phải được chốt ở bước này.
3. Triển khai BE theo schema/DTO và contract đã thống nhất. Nếu phát sinh thay đổi giao diện API, cập nhật chúng trước khi tiếp tục logic BE phụ thuộc vào thay đổi đó.
4. Khi hoàn tất nhóm, đối chiếu schema/DTO, implementation và contract, kiểm chứng luồng liên quan, rồi ghi tình trạng sẵn sàng tích hợp cùng giới hạn còn lại để FE theo dõi. Ghi thay đổi đáng kể vào AI_USAGE.md.

Khi làm chức năng có ảnh hưởng đến tích hợp BE–FE, cập nhật mục tương ứng trong file này cùng thay đổi của chức năng. Gắn ticket Jira BE/FE và ghi method/path, quyền, query/body và kiểu dữ liệu, response thành công, mã lỗi, cùng ví dụ cho luồng chính và lỗi FE cần xử lý. Nếu có file hoặc SSE, ghi thêm định dạng gửi, quyền đọc hoặc tên sự kiện và dữ liệu kèm theo.

Khi đang thiết kế, ghi rõ phần còn cần chốt. Khi triển khai, đối chiếu bảng và ví dụ với route/schema/DTO của BE và cách FE gọi. Cập nhật tình trạng của dòng dựa trên phần đã triển khai. Nếu thay đổi field, trạng thái hoặc quyền mà FE đang dùng, ghi cách tương thích hoặc thời điểm chuyển sang contract mới.

Kết quả kiểm chứng phục vụ bản nộp ở [evidence](evidence/README.md); ví dụ minh họa trong contract không tự là output đã chạy. Shared types không thay validation runtime.

## 1. Quy ước chung

| Mục | Hành vi hiện tại |
| :-- | :-- |
| URL | Browser gọi cùng origin `/api/*`; Next rewrite tới `API_ORIGIN`. Backend local mặc định cổng 4000; `/health` gọi thẳng backend |
| Định dạng | JSON UTF-8, body Express giới hạn `100kb`, lỗi vượt giới hạn trả 413 |
| Phiên | Bearer JWT HS256, issuer gomnang-api, sid gắn phiên DB8giờ; logout thu hồi phiên hiện tại. Không có phiên bắt buộc đổi mật khẩu |
| Đăng nhập | Google cho user thường; email/password giữ lại. Admin/verifier chỉ mật khẩu; dev-login chỉ user ở môi trường cho phép |
| Quyền | Token mới xác nhận danh tính; service/domain tiếp tục kiểm vai, trạng thái và quyền trên dữ liệu |
| Ngày/thời điểm | Ngày nghiệp vụ `YYYY-MM-DD`; các timestamp trả theo DTO. Kiểm ngày nghiệp vụ theo ngày Việt Nam |
| Truy vết | `x-request-id` trong response và request log; không log token/key |
| ID | Path ID cần UUID theo middleware, ID không hợp lệ thường trả 404; UUID trong body sai định dạng trả 400 |

## 2. Lỗi và mã trạng thái

Lỗi từ error handler có dạng `{ "error": { "code": "...", "message": "...", "details": {} } }`; `details` có thể không có. Client rẽ nhánh theo `code`, không theo câu chữ. `/health` khi DB lỗi là ngoại lệ: `{ "status": "degraded", "db": "down" }`.

| HTTP | Ý nghĩa / ví dụ |
| :-- | :-- |
| 200 / 201 | Đọc/chuyển trạng thái hoặc tạo mới; tạo dự án kèm `Location` |
| 400 | `BAD_REQUEST`, `MALFORMED_JSON`: không đúng schema/JSON |
| 401 | `AUTH_REQUIRED`, `INVALID_TOKEN`, `INVALID_CREDENTIALS` |
| 403 | Đã xác thực nhưng sai quyền, tự xác nhận hoặc xung đột lợi ích |
| 404 | Không tồn tại, hoặc ẩn sự tồn tại bản nháp với người ngoài; dev-login bị tắt |
| 409 | Trạng thái không cho phép, chuyển sai trạng thái, email đã tồn tại |
| 413 / 422 | Body vượt giới hạn / đúng định dạng nhưng vi phạm business rules |
| 500 | `INTERNAL`, chỉ trả mã tra cứu; chi tiết nằm ở log |
| 502 / 503 / 504 | Provider trả dữ liệu lỗi / dịch vụ chưa có hoặc không kết nối / timeout; 503 cũng có ở health |

400 và 422 không hoán đổi: chuỗi thay số sai schema; số không dương có thể đúng kiểu nhưng sai nghiệp vụ. Source: [validation](../be/src/common/middleware/validation.ts), [error handler](../be/src/common/middleware/error-handler.ts), [rules](../packages/domain/src/rules.ts).

## 3. Danh sách endpoint hiện có

`{id}` trong bảng tương ứng `:id` trong Express. Quyền ghi trong bảng không miễn kiểm trạng thái/quy tắc nghiệp vụ.

| Method | Endpoint | Xác thực / quyền | Thành công |
| :-- | :-- | :-- | :-- |
| GET | `/health` | Công khai; kiểm DB, không kiểm model | 200 health hoặc 503 degraded |
| POST | `/api/auth/register` | Công khai | 201 `{ token, user }` |
| POST | `/api/auth/login` | Email/mật khẩu | 200 `{ token, user }` |
| POST | `/api/auth/dev-login` | Chỉ môi trường cho phép | 200 `{ token, user }` |
| GET | `/api/auth/options` | Công khai | 200 `{googleEnabled,devLoginEnabled}`; không có secrets |
| GET | `/api/auth/google/start` | Công khai | 302 Google, cookie giao dịch HttpOnly |
| GET | `/api/auth/google/callback` | Cookie/state hợp lệ | 302 về frontend với status, không JWT URL |
| POST | `/api/auth/google/complete` | Cookie một lần và Origin đúng | 200 login hoặc `{status:"link_required"}` |
| POST | `/api/auth/google/link-confirm` | Cookie, Origin, mật khẩu cũ và confirm | 200 `{token,user,next}` |
| GET | `/api/auth/me` | JWT | 200 `{user:SessionUser}` |
| POST | `/api/auth/logout` | JWT | 204 sau revoke sid |
| POST | `/api/auth/change-password` | Verifier, phiên password hợp lệ | 200 `{token,user}` với sid mới; đổi tự nguyện |
| GET | `/api/admin/verifiers` | Phiên đầy đủ, role admin | 200 verifier DTO an toàn |
| POST | `/api/admin/verifiers` | Phiên đầy đủ, role admin | 201 verifier DTO, không trả mật khẩu |
| GET | `/api/users` | JWT | 200 `Member[]` |
| GET | `/api/projects?q=&status=&kind=&sort=&page=&pageSize=` | Công khai, chỉ trạng thái công khai; mặc định ẩn đã huỷ | 200 `ProjectPage` `{ items, total, page, pageSize, totalPages, stats }` |
| GET | `/api/projects/{id}` | Token tùy chọn; bản riêng chỉ người có quyền | 200 `ProjectDetail` |
| POST | `/api/projects` | JWT; actor là điều phối mới | 201 `ProjectDetail`, `Location` |
| PUT | `/api/projects/{id}` | Điều phối, còn bản nháp | 200 `ProjectDetail` |
| DELETE | `/api/projects/{id}` | Điều phối, còn bản nháp; xoá mềm, ghi sổ `draft → deleted` | 204; sau đó mọi đường đọc/sửa trả 404 |
| POST | `/api/projects/{id}/submit` | Điều phối, bản nháp hợp lệ | 200 `ProjectDetail` |
| GET | `/api/verification-queue` | Người xác minh | 200 `QueueItem[]` |
| GET | `/api/projects/{id}?view=verification` | Verifier khác chủ, dự án đang chờ và hiện | 200 `VerificationProjectDetail` |
| GET | `/api/projects/{id}/submissions` | Chủ hoặc verifier có quyền theo trạng thái | 200 `VerificationSubmissionHistory` |
| POST | `/api/projects/{id}/review` | Xác minh, không xung đột lợi ích | 200 `ReviewProjectResult` |
| POST | `/api/projects/{id}/ai-assessment` | Xác minh, không xung đột lợi ích, dự án đang chờ xác minh | 200 `ProjectDetail` với `latestAssessment.source = "ai"` |
| POST | `/api/projects/{id}/start` | Điều phối, đang kêu gọi | 200 `ProjectDetail` |
| POST | `/api/projects/{id}/complete` | Điều phối, đang thực hiện, đủ điều kiện chốt | 200 `ProjectDetail` |
| POST | `/api/projects/{id}/cancel` | Điều phối, đang kêu gọi/thực hiện | 200 `ProjectDetail` |
| POST | `/api/projects/{id}/contributions` | JWT, dự án nhận đóng góp, số lượng/quyền hợp lệ | 201 `Contribution` |
| POST | `/api/contributions/{id}/transition` | Theo actor và loại đóng góp | 200 `Contribution` |
| POST | `/api/projects/{id}/updates` | User là chủ, dự án đang hiển thị và đã công khai | 201 `ProjectUpdate` |
| POST | `/api/projects/{id}/expenses` | User là chủ, dự án đang mở và không còn khoản chi chờ cũ | 201 `Expense` có hiệu lực ngay |
| POST | `/api/expenses/{id}/review` | User là chủ, khác người ghi, chỉ xử lý khoản chi cũ đang chờ | 200 `Expense` |
| POST | `/api/projects/{id}/receipts` | User là chủ, dự án đang mở; body là nội dung file, tên ở header `x-file-name` | 201 `FileMeta` `{ id, name, mime, size }` |
| GET | `/api/files/{id}` | Theo quyền xem chứng từ; không có quyền trả 404 | 200 nội dung file, `nosniff`, CSP sandbox |
| GET | `/api/me/dashboard` | JWT, công việc cá nhân | 200 `Dashboard` |
| GET | `/api/users/{id}/profile` | Công khai, chỉ dữ kiện hồ sơ được công khai | 200 `Profile` |
| GET | `/api/chat/model` | Công khai | 200 `ChatModelInfo` |
| POST | `/api/chat` | Khách, Qwen/Ollama | 200 `ChatReply` |
| GET | `/api/admin/ai-usage` | Admin | 200 thống kê chatbot và đánh giá hồ sơ, xem mục US-9 |
| GET | `/api/projects/{id}/contributions/events` | Theo quyền đọc bảng đóng góp | 200 `text/event-stream`, xem mục US-10 |

## 4. Request body và DTO

| Luồng | Body / nguồn schema |
| :-- | :-- |
| Danh sách công khai (US-3) | Query: `q` ≤100 ký tự sau khi cắt khoảng trắng đầu/cuối, tìm không phân biệt hoa thường và dấu trong tên/địa điểm/nhóm thụ hưởng. Riêng địa điểm chấp nhận dấu câu, khoảng trắng thừa và các cách viết tương đương `HCM`, `TP.HCM`, `TP HCM`, `TPHCM`, `Hồ Chí Minh`, `Thành phố Hồ Chí Minh`, `Sài Gòn`. Ví dụ `q=Quận 3 Hồ Chí Minh` khớp địa chỉ `Quận 3, TP.HCM`, không đổi địa chỉ trả về. `status`, `kind`; `sort` = `soon` (gần ngày bắt đầu), `needed` (còn thiếu nhiều), `newest` (mới tạo); `page` 1–10.000; `pageSize` 1–48, mặc định 9. Query ngoài giới hạn trả 400; trang hợp lệ nhưng sau trang cuối trả trang cuối. Dự án đã hoàn thành/huỷ luôn xếp cuối, khoá phụ là id. `stats` tính trên mọi dự án công khai. [catalog.ts](../packages/domain/src/catalog.ts) |
| Đăng ký | `{ name, phone, email, password, confirmPassword }`; tên 2–100 ký tự, phone 10 số bắt đầu 0, password ≥8, hai mật khẩu khớp. [auth.schema.ts](../be/src/modules/auth/auth.schema.ts) |
| Login / dev-login | `{ email, password }` / `{ email }`; login mật khẩu trả lỗi thông tin xác thực chung khi sai |
| Tạo/sửa dự án | `ProjectWriteInput` gồm name, goal, beneficiaryGroup, address, startDate/endDate, treasurerId nullable và needItems. Mỗi item có label/unit/kind/targetQty và shift tùy chọn. [projects.schema.ts](../be/src/modules/projects/projects.schema.ts), [validate-project.ts](../packages/domain/src/validate-project.ts) |
| Submit / start | Không cần body nghiệp vụ |
| Review dự án | `{ decision: "approve" hoặc "reject", reason?, expectedSubmissionNo: number \| null }`. Trả hồ sơ cần lý do. |
| Review chi | `{ decision: "approve" hoặc "reject", reason? }`. Từ chối cần lý do theo rule. |
| Đánh giá AI | `{ model?: "ollama", expectedSubmissionNo: number \| null }`. Mặc định `ollama`. [verification.schema.ts](../be/src/modules/verification/verification.schema.ts) |
| Complete / cancel | `{ report }` tối thiểu 30 ký tự / `{ reason }` tối thiểu 10 sau trim |
| Cam kết | `{ needItemId, quantity }`; nguyên dương, không vượt phần còn thiếu |
| Chuyển đóng góp | `{ to: "delivered" hoặc "confirmed" hoặc "cancelled", note? }`, note tối đa 500 |
| Cập nhật | `UpdateInput { body: string }`. Tối đa 2.000 ký tự trước trim và tối thiểu 20 ký tự sau trim. |
| Ghi chi | `{ needItemId, amount, description, receiptFileId }`; amount số nguyên 1–1.000.000.000 VND trong số dư hạng mục, description 10–500 sau trim. File của chính chủ tải lên, cùng dự án, chưa gắn. `receiptUrl` chỉ dùng khi đọc dữ liệu cũ. |
| Tải chứng từ | Nội dung file thô (không multipart), JPEG/PNG/WebP/PDF ≤ 3 MB, loại nhận theo byte đầu file: rỗng 400 `EMPTY_FILE`, quá lớn 413 `FILE_TOO_LARGE`, sai loại 415 `UNSUPPORTED_FILE_TYPE` |

Quyền và constraints chi tiết ở [rules.ts](../packages/domain/src/rules.ts), các schema [verification](../be/src/modules/verification/verification.schema.ts), [contributions](../be/src/modules/contributions/contributions.schema.ts), [transparency](../be/src/modules/transparency/transparency.schema.ts). Tham chiếu [types.ts](../packages/domain/src/types.ts) cho DTO đầy đủ, không nhân bản toàn bộ types trong doc.

## 5. Trạng thái và bất biến

- Project: `draft → pending_verification → published → in_progress → completed`; trả lại từ pending về draft; hủy chỉ ở trạng thái được domain cho phép. Đăng công khai không tự có nghĩa đủ điều kiện chuyển tiếp.
- Contribution tạo mới hiện là `committed`; có chuyển delivered/confirmed/cancelled đúng luật. `proposed` có trong enum nhưng chưa có endpoint tạo, không mô tả một flow proposed đã chạy.
- Số lượng/số dư tính từ dữ liệu nguồn. Người góp tiền không tự xác nhận bill. Khoản chi cũ chờ duyệt chặn ghi chi mới trên cùng dự án. Audit chỉ thêm.
- Submit gọi checklist quy tắc/Jaccard. Đánh giá bằng LLM chỉ chạy khi người xác minh bấm, xem mục US-8.

## 6. Chat RAG hiện tại

Body: `{ message, history? }`. Message dài 1–1000 ký tự sau trim và phải là Unicode hợp lệ, không có U+0000. Tối đa 8 lượt lịch sử user/assistant, mỗi nội dung 1–3000 ký tự. Zod strict từ chối trường ngoài hợp đồng, kể cả `model`, và role system. Khách có thể gửi mà không cần JWT. Nếu gửi Bearer sai hoặc hết hạn, API trả HTTP 401. Backend dùng Qwen qua Ollama đã cấu hình khi cần gọi model.

`ChatReply` là `{ reply, sources, generatedByModel, status, reasonCode, promptVersion }`. HTTP 200 có `status=answered|refused|clarification`; reasonCode gồm `GREETING`, `AMBIGUOUS_REQUEST`, `RAG_ANSWERED`, `NO_EVIDENCE`, `MODEL_REFUSED`, `PROMPT_INJECTION`, `PRIVATE_DATA_REQUEST`, `SECRET_INPUT`, `UNSAFE_SOURCES`. Mỗi source gồm citation/id/title/url/excerpt; không trả projectId nội bộ. URL tới `/help#...` hoặc `/projects/{id}` đúng canonical. `GET /api/chat/model` trả `{ name, available }`; available là có client cấu hình, không phải health probe model.

Guard kiểm secret, chấm tín hiệu classifier rồi dùng Judge quyết định `ALLOW`, `BLOCK` hoặc `CLARIFY`. `CLARIFY` trả HTTP 200 với `status=clarification`, `reasonCode=AMBIGUOUS_REQUEST`, nguồn rỗng và `generatedByModel=false`. Chỉ `ALLOW` đi tiếp vào RAG. Judge nhận tối đa 3 cặp user/assistant, mỗi lượt tối đa 1000 ký tự và tổng tối đa 4000. Ngân sách context có thể làm lịch sử ngắn thêm. Chỉ `follow_up` dùng lịch sử đã chọn và ghép tối đa 2 câu user vào query. HTTP schema không bắt cặp, không nhận role system. Guard vẫn kiểm toàn raw history nhận được. Chi tiết [cấu trúc RAG](adr/003-rag-pipeline.md).

Semantic retrieval dùng pgvector lưu bền: chunk mục tiêu 800 ký tự, overlap khoảng 120, embeddings 1024 chiều qua Ollama, tối đa 5 nguồn với similarity lớn hơn 0,35. Index chỉ cập nhật khi chạy `npm.cmd run rag:index`, không trong request hoặc startup. Chat dùng nội dung đã index dù cũ, vẫn SQL lọc model/trạng thái công khai trước LIMIT; không đọc lại nội dung/needs để kiểm freshness. Thiếu index cho model hiện tại → 503 `failed/CHAT_INDEX_NOT_READY`; không match trong index đúng model → `refused/NO_EVIDENCE`. Chat chỉ Qwen qua Ollama và cần Ollama query embedding. Xem [index thủ công](adr/003-rag-pipeline.md).

Trang `/help` và chỉ mục RAG dùng chung nội dung bài hướng dẫn và câu hỏi thường gặp. Khách và tài khoản đã đăng nhập đều có thể đọc các mục này. ID nguồn có dạng `guide:<anchor>` hoặc `guide:<anchor>:chunk-<n>` với bài dài. Widget dùng `source.url` để mở đúng mục. Bốn đường dẫn đã phát hành `#find-projects`, `#create-project`, `#verify-project` và `#contribute` tiếp tục mở được từ lịch sử chat. Khi triển khai, lập chỉ mục lại sau khi nguồn mới được cập nhật. Phạm vi truy vết là [US-7](requirements.md).

Ví dụ body là `{"message":"Vì sao khoản góp của tôi chưa hiện trong tiến độ?"}`. Khi FAQ tương ứng được truy xuất, một phần tử trong `ChatReply.sources` có thể là `{"citation":"[1]","id":"guide:faq-tien-chua-len-tien-do","title":"Vì sao khoản góp chưa hiện trong tiến độ?","url":"/help#faq-tien-chua-len-tien-do","excerpt":"Vì sao khoản góp chưa hiện trong tiến độ? Khoản tiền chỉ được tính vào tiến độ sau khi người điều phối xác nhận đã nhận. Mở Việc của tôi để xem trạng thái và bổ sung ảnh nếu được yêu cầu."}`. Endpoint, quyền, DTO và mã lỗi hiện hành áp dụng cho cả hai loại nguồn.

Lời chào đứng riêng được khớp nguyên câu từ danh sách cố định sau chuẩn hóa. Sau khi kiểm tra secret, backend trả HTTP 200 `answered/GREETING`, `sources: []` và `generatedByModel: false`. Lời chào có kèm yêu cầu vẫn đi qua Guard và RAG. Không nguồn → `refused/NO_EVIDENCE`, không gọi generation. Model trả JSON nội bộ `{status,reply}`; backend validate schema/citation trước publish. Model từ chối → lời từ chối backend, không sources, `generatedByModel=false` dù đã gọi model. Sai JSON/schema hoặc thiếu/sai citation → HTTP 502 `failed`, không hiện output. Lỗi có `{error:{code,message,details?,status,reasonCode,promptVersion}}`; provider/config unavailable 503, timeout 504. Guard quá tải trả 429 `GUARD_BUSY`, đầu vào vượt ngân sách Guard trả 413 `GUARD_INPUT_TOO_LARGE`, verdict lỗi trả 502 `GUARD_OUTPUT_INVALID`. History giả system/developer/admin → 400, metadata `refused/HISTORY_ROLE_FORBIDDEN`; input khác sai → 400 `failed/BAD_REQUEST`. Chat không yêu cầu auth và không có quota cloud.

Metadata được chuẩn bị trong RAM trước validation và ghi một bản tổng kết khi response đóng. Lỗi ghi nền chỉ xuất mã `CHAT_LOG_UNAVAILABLE` kèm metadata. HTTP và lời đáp đã gửi giữ kết quả ban đầu. `chat_requests.request_id` là integer identity do DB cấp. Header `X-Chat-Run-Id` tương ứng `chat_requests.correlation_id`. Bảng lưu phiên bản Guard, timing và metadata. Header `x-request-id` chung phục vụ HTTP logger. JSON hỏng hoặc quá lớn bị chặn trước route, chỉ có HTTP log. Câu hỏi và lời đáp đủ điều kiện lưu riêng theo US-9. Widget giữ lịch sử trong phiên. Process tắt đột ngột hoặc DB lỗi có thể làm mất bản ghi.

Top 5 là chunk, không phải toàn bộ danh mục hoặc 5 dự án khác nhau. Không suy ra tổng số/không có dự án từ retrieval. Citation hợp lệ chưa chứng minh nội dung đúng nguồn. Express trả JSON một lần, chưa streaming. UI gửi lại các cặp hỏi–đáp có trạng thái, tối đa 8 tin. Khi gặp `SECRET_INPUT`, UI bỏ đoạn lịch sử đến lượt đó. Backend coi history là dữ liệu không đáng tin.

Giai đoạn 2: guard toàn bộ input/history trước cắt history và gọi AI; phát hiện injection/private request/credential → 200 refused, sources rỗng, generatedByModel=false, counts AI bằng 0. Lượt trộn hợp lệ với injection bị từ chối toàn bộ. Nguồn trong index cũ cũng phải qua guard title/excerpt/ID/URL; hết nguồn vì guard → `UNSAFE_SOURCES` (đã query embedding nhưng chưa generation). Nếu còn nguồn hợp lệ chỉ dùng nguồn đó, không tìm bù/renumber. Contact dự án công khai không bị chặn chỉ vì có email/phone. Guard theo mẫu, chưa là bảo đảm chống mọi injection; [chi tiết](evidence/us7-verification.md).

`CHAT_TIMEOUT` HTTP 504 áp dụng sau 300 giây từ khi vào middleware chat, bao gồm thời gian Guard, retrieval, embedding, generation và kiểm đầu ra. Backend ghi telemetry sau phản hồi. Khi client ngắt kết nối, backend hủy signal và cố ghi `failed/CHAT_CANCELLED/499`. Dấu hiệu secret/prompt trong đáp án dẫn đến 502 `CHAT_OUTPUT_UNSAFE`. Provider body vượt giới hạn dẫn đến 502 `CHAT_RESPONSE_TOO_LARGE`. Timeout DB trả 504 `CHAT_DATABASE_TIMEOUT`. Kết nối DB chat không khả dụng trả 503 `CHAT_DATABASE_UNAVAILABLE`. Pool DB có giới hạn kết nối và truy vấn riêng. SQL đã gửi có thể hoàn tất muộn. Người dùng chủ động thử lại, với draft và requestId được giữ. Kiểm đầu ra dựa trên cấu trúc và mẫu. [Chi tiết và giới hạn](adr/003-rag-pipeline.md).

Provider error và scope/privacy/eval xem [ai-design](ai-design.md); source [chat.route.ts](../be/src/modules/chat/chat.route.ts), [chat.service.ts](../be/src/modules/chat/chat.service.ts), [chat.retrieval.ts](../be/src/modules/chat/chat.retrieval.ts).

## 7. Kiểm chứng

[Traceability](traceability.md) liên kết tới test cụ thể và khoảng trống. Fixtures/tests theo pipeline mới; kết quả thực thi và giới hạn ở [RAG evidence](evidence/rag-refactor-verification.md). Test model/vector giả không chứng minh provider thật hoặc chất lượng semantic.

## US-1: tài khoản, credentials và lỗi phiên

`SessionUser` riêng cho chủ phiên gồm id/name/email/role/identityVerified. Member/profile công khai không có passwordHash hoặc session method. Danh sách admin trả id/name/email/createdAt; không có trạng thái bắt buộc đổi mật khẩu.

- Tạo verifier: `{name,email,password,confirmPassword,phone?}`; strict schema không nhận role/identity flags. Server đặt role=verifier, identityVerified=false. Mật khẩu dùng được ngay.
- Verifier tự chọn đổi mật khẩu: `{currentPassword,newPassword,confirmPassword}`. Sai mật khẩu hiện tại trả422 CURRENT_PASSWORD_INVALID, giữ phiên; trùng mật khẩu422 PASSWORD_REUSED; schema/confirm sai400.
- Sau đổi: khóa/recheck user/session, đổi hash, revoke mọi sid cũ, cấp full sid mới trong transaction. Logout chỉ revoke sid hiện tại. Không refresh.
- Token limited cũ bị từ chối 401; token/phiên hết hạn hoặc revoked trả 401; lỗi DB trả 5xx.
- Google lookup identity bằng provider+sub; trùng email user cần mật khẩu cũ và `{password,confirm:true}`. Tài khoản chưa có password hoặc role admin/verifier không được liên kết. Google email_verified không tự cấp identityVerified.
- complete/link-confirm phải cùng Origin cấu hình và cookie flow; không nhận userId đích từ client. Flow một lần, TTL 5 phút, tối đa 5 lần thử mật khẩu, một backend process; restart yêu cầu đăng nhập lại.
- Mọi email collision so chữ thường bị 409; không cập nhật/promote tài khoản cũ. Công cụ bootstrap tạo admin riêng, không có public HTTP bootstrap.
- Request nhạy cảm no-store, log không chứa query OAuth, mật khẩu/hash, SQL parameters hoặc token. FE không retry tự động thao tác ghi có kết quả chưa rõ.

Xem [hướng dẫn local](../README.md) và [bằng chứng](evidence/us1-verification.md).

## US-8: đánh giá hồ sơ bằng AI (structured output)

- Model phải trả JSON `{ verdict, signals[] }`. Zod kiểm verdict `PASS`/`NEEDS_INFO`/`FLAG`, tối đa 6 signals; mỗi signal có `code` trong 7 mã (`UNCLEAR_BENEFICIARY`, `UNREALISTIC_PLAN`, `MONEY_NOT_EXPLAINED`, `SCHEDULE_UNCLEAR`, `PERSONAL_DATA`, `POSSIBLE_SCAM`, `OTHER`), `field` là một trường hồ sơ hoặc null, `message` 5–300 ký tự.
- Backend gộp với kết quả quy tắc: verdict lấy mức nặng nhất; `PERSONAL_DATA`, `POSSIBLE_SCAM` luôn thành FLAG. Signal của AI có tiền tố `AI_` trong `latestAssessment.signals`. Trạng thái dự án không đổi.
- Lỗi: 401 chưa đăng nhập; 403 không phải verifier hoặc xung đột lợi ích; 404 không thấy dự án; 409 `PROJECT_NOT_PENDING`; 502 `AI_INVALID_OUTPUT` sau 2 lần sai schema (không ghi gì); 503 `AI_MODEL_UNAVAILABLE` khi model chưa cấu hình; lỗi/timeout của provider theo mã chat hiện có.
- `latestAssessment.ai` (chỉ với đánh giá AI): `{ provider, model, promptVersion, attempts, latencyMs, inputTokens, outputTokens, costUsd }`, lấy từ bảng `ai_requests`.
- Chỉ gửi trường công khai của hồ sơ và tín hiệu quy tắc cho model. Frontend chờ tối đa 150 giây; proxy Next.js nâng `proxyTimeout` tương ứng.

Xem [AI design — Structured output](ai-design.md#structured-output) và [bằng chứng US-8](evidence/us8-verification.md).

## US-9: mức sử dụng AI (admin)

`GET /api/admin/ai-usage?period=7d` hoặc `?from=2026-10-01&to=2026-10-26`. Mặc định 7d, preset 24h/7d/30d; ngày tự chọn theo Việt Nam, tối đa 92 ngày gồm hai đầu trước clipping tại now. Schema strict; query lặp/rỗng/lạ, ngày sai hoặc kết hợp preset/ngày trả 400 BAD_REQUEST có details. Chưa đăng nhập 401, không phải admin 403, DB lỗi 500; success no-store.

Response gồm `period`, `totals`, `latency`, `tokens`, `cost`, `tools`, `byReason`, `recent`. Recent tối đa 50 lượt và mặc định chỉ chứa metadata. Tùy chọn `chatMessages=1` bổ sung câu hỏi của mỗi lượt theo quy tắc lưu ở dưới. Chi phí API và chi phí TB/request không áp dụng với model chạy cục bộ. [Contract TypeScript](../packages/domain/src/ai-usage.ts) và [công thức, ví dụ và triển khai](evidence/us9-verification.md).

Từ 26/10/2026 response có thêm `assessment` cho vai thứ hai (người gác cổng US-8), đọc bảng `ai_requests` với `feature = assessment`: `totals { requests, ok, invalidOutput, failed, modelCalls, evalRuns }`, `latency { avgMs, p95Ms }`, `tokens { input, output, avgPerRequest }`, `byVersion`, `byOutcome`, `recent` (tối đa 50, kèm tên dự án). Lần chạy eval ghi `feature = assessment_eval`, chỉ đếm ở `evalRuns`. Trang `/admin/ai-usage` hiện hai thẻ vai AI và hai tab "Trợ lý hỏi đáp", "Người gác cổng".

### Mở rộng theo dõi lượt Chatbot RAG

Yêu cầu US-9, TD-01–TD-03 và TD-05 được duyệt ngày 05/12/2026 và đã triển khai trên nhánh `codex/admin-chat-tracking`. Migration `0033_chat_admin_tracking` cùng phiên bản backend và frontend của nhánh này cần phát hành phối hợp. Đối chiếu [SCRUM-74](https://phaman0301.atlassian.net/browse/SCRUM-74), [SCRUM-75](https://phaman0301.atlassian.net/browse/SCRUM-75), [SCRUM-76](https://phaman0301.atlassian.net/browse/SCRUM-76), [SCRUM-77](https://phaman0301.atlassian.net/browse/SCRUM-77) và [SCRUM-78](https://phaman0301.atlassian.net/browse/SCRUM-78).

#### Ghi và giữ nội dung

- `POST /api/chat` giữ cấu trúc request và response hiện có. FE gửi Bearer của phiên nếu đã đăng nhập. BE xác minh phiên và lưu nội dung khi vai là User hoặc Verifier theo C7. Lượt khách và lượt chat do Admin gửi chỉ lưu metadata.
- Mỗi lượt có nội dung lưu nguyên văn `message` của lượt hiện tại và `reply` mà API thực sự gửi cho người dùng. `reply` gồm lời trả lời, hỏi lại hoặc từ chối. Nếu lỗi trước khi có lời đáp chat, lưu `reply: null`. Lượt bị Guard chặn vẫn có thể được lưu nguyên văn theo quyết định này. Phạm vi nội dung là cặp hỏi–đáp của lượt, kể cả khi client gửi lịch sử để xử lý.
- Lưu nội dung riêng trong `chat_request_contents`, liên kết một-một bằng `requestId` với `chat_requests.request_id`. Thời hạn đọc là 90 ngày kể từ `startedAt`. API khóa đọc khi tới hạn. Backend dọn nội dung hết hạn lúc khởi động và mỗi ngày, giữ metadata. Dữ liệu trước khi triển khai chỉ có metadata. Quy tắc này áp dụng cho RAG. Lịch sử Agent của User và hạn lưu theo phiên được mô tả ở SCRUM-61/62/76/77/78 bên dưới.

#### API quản trị và cách hiển thị

| Method và path | Quyền và request | Phản hồi |
| --- | --- | --- |
| `GET /api/admin/ai-usage` | Admin, giữ query US-9, thêm tùy chọn `chatMessages=1` | Bổ sung `chatStageLatency`. Khi có tùy chọn, mỗi dòng `recent` thêm `message` nguyên văn hoặc `null`. |
| `GET /api/admin/ai-usage/chat/requests/{requestId}` | Admin, `requestId` là số nguyên dương | HTTP 200 gồm `requestId`, `startedAt`, `status`, `reasonCode`, `httpStatus`, `latencyMs`, `stageTimingsMs` và `content` là `{ message, reply, expiresAt }` hoặc `null`. |

Các API quản trị trên dùng `Cache-Control: no-store`. Chưa đăng nhập → 401. Vai khác Admin → 403. ID sai định dạng hoặc `chatMessages` sai giá trị → 400 `BAD_REQUEST`. Lượt không tồn tại → 404 `CHAT_REQUEST_NOT_FOUND`. Lượt khách, lượt cũ chưa lưu, lượt hết hạn hoặc đã xóa trả `message: null` trong bảng và `content: null` trong chi tiết. `startedAt` và `expiresAt` là timestamp ISO 8601.

**Phạm vi UI.** Bảng Chat hiển thị cột **Câu hỏi người dùng** dưới dạng văn bản thuần ngay khi tải. Chi tiết lượt hiển thị lời đáp và timing từng tầng ngay khi mở. Admin xem trực tiếp bằng phiên quản trị hiện tại. Lượt có `reply: null` hiện “Chưa có lời đáp”. Ba cột **Model yêu cầu / thực tế**, **Embedding model** và **Prompt / query prompt** được ẩn khỏi bảng, các trường tương ứng vẫn có trong DB và API metadata.

#### Cấu trúc số đo

`stageTimingsMs` có 8 khóa bên dưới. Mỗi giá trị là số mili giây không âm hoặc `null` nếu tầng chưa chạy hoặc thiếu phép đo. Tầng lỗi vẫn có số đo nếu đã ghi được thời gian. FE hiển thị `null` bằng “—”.

| Khóa | Phạm vi |
| --- | --- |
| `queue` | Chờ slot Guard. |
| `precheck` | Kiểm tra đầu vào theo quy tắc. |
| `classifier` | Lượt gọi classifier. |
| `judge` | Lượt gọi Judge, kể cả thời gian nạp model nếu nằm trong lượt gọi. |
| `embedding` | Lượt gọi tạo vector câu hỏi. |
| `sourceLookup` | Thời gian kiểm tra index và truy vấn tìm nguồn, tính riêng phần SQL. |
| `generation` | Lượt gọi model trả lời. |
| `outputValidation` | Phân tích và kiểm tra đầu ra trước khi gửi. |

`chatStageLatency` dùng cùng 8 khóa. Mỗi khóa có `{ sampleCount, p50Ms, p95Ms }`. Tính trên toàn bộ lượt trong khoảng lọc có số đo của tầng đó, gồm lượt lỗi đo được thời gian. `sampleCount = 0` thì p50 và p95 là `null`. `latencyMs` là thời gian toàn lượt đo riêng.

Backend có cấu hình PostgreSQL kiểm tra phiên bản journal khi khởi động. Phát hành migration `0033` cùng backend có journal tương ứng và sau đó phát hành frontend. Lệnh `db:deploy:chat-guard` chỉ áp dụng migration `0032` của Guard.

[Mô tả chức năng cập nhật](GomNang_Bang_Mo_Ta_Chuc_Nang_v0.3_theo-doi-chat-2026-12-05.docx) · [SRS cập nhật](GomNang_SRS_v2.0_theo-doi-chat-2026-12-05.docx)

## US-10 — SSE bảng đóng góp

`GET /api/projects/:id/contributions/events` trả `text/event-stream; charset=utf-8`, không cache hoặc buffer. Khách xem được dự án công khai; người đăng nhập gửi `Authorization: Bearer <token>` như API lấy dự án. Token không nằm trong URL. Dự án không tồn tại/không được xem trả 404; token sai/hết hạn trả 401 trước khi mở stream.

Mỗi frame gồm `event: <name>` và `data: {"projectId":"<uuid>"}`, kết thúc bằng dòng trống:

| Event | Client xử lý |
| --- | --- |
| `ready` | Đã đăng ký listener; lấy snapshot mới qua GET dự án |
| `contributions-changed` | Lấy snapshot mới; chỉ áp dụng vào bảng đóng góp |
| `heartbeat` | Kết nối còn hoạt động; không thay thế snapshot |
| `reconnect` | Mở lại kết nối và lấy snapshot mới |
| `auth-required` | Dừng stream, bỏ bảng của phiên cũ; xử lý hết phiên hiện tại |
| `access-lost` | Dừng stream, bỏ bảng; không đăng xuất toàn phiên |

Sự kiện thay đổi được phát sau commit tạo/chuyển trạng thái đóng góp và start/complete/cancel dự án (bao gồm hủy cam kết dây chuyền). Rollback không phát. Stream không chứa nội dung đóng góp hoặc token; GET snapshot tiếp tục kiểm quyền. Backend kiểm lại phiên/quyền trước sự kiện thay đổi và heartbeat 15 giây; chủ động quay vòng stream 60 giây. Sau headers, lỗi quyền được báo bằng control event, lỗi DB tạm thời đóng stream để thử lại; không ghi JSON giữa stream.

FE dùng fetch streaming cho Bearer header; một snapshot request tại một thời điểm, sự kiện trong lúc tải gây thêm lượt tải. Mất mạng tự nối lại với thời gian chờ tối đa 10 giây; watchdog 45 giây phát hiện stream im lặng. Mount/nối lại luôn lấy snapshot nên không cần event ID/replay log. Tab đóng góp đóng thì dọn stream/request/timer. Snapshot chỉ tác động bảng, ghi chú và ngữ cảnh quyền của bảng; các phần khác/nhãn tab giữ nguyên. Thao tác cục bộ giữ luồng reload hiện có.

Giới hạn: một BE instance, bộ phát trong RAM; nhiều instance cần broker chung. Không migration database. Bằng chứng tự động/local và phần nghiệm thu còn chờ xem [US10 verification](evidence/us10-verification.md).

## API giai đoạn 2 theo Jira

Bản tích hợp ngày 02/12/2026 dùng chung giới hạn mục tiêu và chỉ tiêu giữa tạo, sửa nháp, gửi xác minh và đề nghị sửa. [Kế hoạch và kiểm chứng nhánh tích hợp](superpowers/plans/2026-12-02-dong-bo-api-contract-phuong-an-a.md) · [SRS cập nhật](GomNang_SRS_v2.0_phan-quyen-2026-12-02.docx).

### Tiến độ triển khai ngày 01/12/2026

Khanh có thể đối chiếu DTO với màn hình tương ứng. Ví dụ HTTP và ca kiểm thử nằm trong từng kế hoạch.

| BE / FE | Tình trạng trên nhánh |
|---|---|
| [SCRUM-38 / 80](superpowers/plans/2026-12-01-scrum-38.md) | Duyệt/trả trực tiếp, một quyết định mỗi lần nộp. Xem contract mục tiêu ở dưới. |
| [SCRUM-32 / 33](superpowers/plans/2026-12-01-scrum-32.md) | BE và banner đã kiểm local trên `An_feature_scrum32`. FE-33 có thể tích hợp màn đề nghị và so sánh. |
| [SCRUM-39 / 40](superpowers/plans/2026-12-01-scrum-39.md) | Đã triển khai local trên `An_feature_scrum39`, chờ review nhánh. |
| [SCRUM-43 / 44](superpowers/plans/2026-12-01-scrum-43.md) | Hướng dẫn chuyển tiền và thông báo riêng đã kiểm local trên `An_feature_scrum43`. |
| [SCRUM-45 / 46](superpowers/plans/2026-12-01-scrum-45.md) | API và form gửi số tiền và ảnh bill đã kiểm local trên `An_feature_scrum45`. |

### SCRUM-26 / FE-27 — quyền đăng cập nhật

**Đã kiểm cục bộ trên `An_feature_scrum26`.** HTTP, mock và FE đã được đối chiếu với ma trận quyền và giới hạn nội dung. Ca Playwright dùng API thật để kiểm quyền hiện ô soạn, tác giả bài cũ và bài mới trên bảng tin công khai.

`POST /api/projects/{id}/updates` nhận JSON `UpdateInput`. Chỉ User là chủ của dự án đang hiển thị ở `published`, `in_progress`, `completed` hoặc `cancelled` được đăng. FE dùng `ProjectDetail.permissions.actions.postUpdate` để hiện ô soạn, gửi `body` đã trim và tải lại bảng tin sau khi đăng. Các bài từ thủ quỹ cũ giữ nội dung, tác giả và thời điểm. FE bỏ nhãn **Tài chính** trên bảng tin.

| Trường hợp | Kết quả |
|---|---|
| Chủ đủ quyền và nội dung hợp lệ | `201 ProjectUpdate`. Tác giả lấy từ phiên. Nội dung lưu sau trim. |
| Thiếu thông tin xác thực | `401 AUTH_REQUIRED` |
| Token sai, hết hạn hoặc phiên đã bị thu hồi | `401 INVALID_TOKEN` |
| Thiếu `body`, sai kiểu hoặc chuỗi thô quá 2.000 ký tự | `400 BAD_REQUEST` |
| Dự án ngoài quyền đọc, đã xóa hoặc ID sai | `404 PROJECT_NOT_FOUND` |
| Admin hoặc Verifier có quyền đọc | `403 USER_ROLE_REQUIRED` |
| User khác chủ có quyền đọc, gồm thủ quỹ cũ | `403 NOT_COORDINATOR` |
| Chủ gửi tới dự án đang ẩn | `409 PROJECT_HIDDEN` |
| Chủ gửi tới nháp hoặc hồ sơ chờ xác minh | `409 PROJECT_NOT_PUBLIC` |
| Chủ đủ quyền gửi nội dung dưới 20 ký tự sau trim | `422 UPDATE_TOO_SHORT` |

Request và response mẫu.

```json
{"body":"  Đã bàn giao 100 phần cơm cho các em tại mái ấm.  "}
```

```json
{
  "id": "70000000-0000-4000-8000-000000000042",
  "author": {"id":"00000000-0000-4000-8000-000000000001","name":"Chủ dự án"},
  "body": "Đã bàn giao 100 phần cơm cho các em tại mái ấm.",
  "createdAt": "2026-12-02T06:00:00.000Z"
}
```

```json
{"error":{"code":"NOT_COORDINATOR","message":"Chỉ chủ dự án được đăng cập nhật."}}
```

[Kế hoạch và ca kiểm SCRUM-26](superpowers/plans/2026-12-02-scrum-26.md)

### SCRUM-45 / FE-46 — khai tiền và gửi ảnh giao dịch

**Sẵn sàng tích hợp local trên nhánh `An_feature_scrum45`.** Migration 0027, workspace 310/310 và typecheck đạt. Playwright đã chạy form 375 px với API thật và PGlite. [Postman](postman-scrum-45.md)

`POST /api/projects/{id}/money-contributions` yêu cầu phiên người góp, header `Idempotency-Key` UUID và `multipart/form-data`. Part `metadata` là JSON UTF-8, tối thiểu `{"needItemId":"UUID","amountVnd":250000}`. `needItemId` do FE lấy từ hạng mục đã bấm. `amountVnd` là số nguyên dương trong miền JSON an toàn. Part `image` là một file JPEG/PNG/WebP tối đa 3 MiB. `anonymous` mặc định false, mã giao dịch và thời điểm chuyển là field tùy chọn dành cho caller có sẵn dữ liệu. Form gửi số tiền và bill, kể cả khi dự án vừa đổi tài khoản.

Trả 201 `{id, needItemId, amountVnd, anonymous, status:"submitted", submissionNo:1, submittedAt}`. Retry cùng key và dữ liệu nhận cùng biên nhận. Cùng key khác dữ liệu trả 409 `IDEMPOTENCY_KEY_REUSED`. Bill hoặc mã giao dịch trùng vẫn nhận và chỉ chủ thấy cảnh báo. Khoản vừa gửi xuất hiện trong dữ liệu riêng của người góp và hàng chờ chủ. Tiến độ, tổng thu và lịch sử công khai cập nhật khi chủ xác nhận.

Lỗi `400 BAD_REQUEST` khi sai part/header, `400 EMPTY_FILE`, `413 FILE_TOO_LARGE`, `415 UNSUPPORTED_FILE_TYPE`, `422 VALIDATION_FAILED` khi số tiền không hợp lệ, `409 PROJECT_NOT_ACCEPTING` nếu đã ẩn/dừng nhận, `403 SELF_PLEDGE` nếu chủ nộp cho mình. Bill gốc của khoản chờ chỉ người góp và chủ dự án xem được. Quyền sau xác nhận theo SCRUM-51. Tạo cam kết tiền mới qua route cũ trả 409 `MONEY_PROOF_REQUIRED`. Các khoản cũ vẫn đi theo vòng đời cam kết. [DTO và kiểm thử](superpowers/plans/2026-12-01-scrum-45.md)

Theo kết quả rà tích hợp, GET chi tiết của chủ có `pendingMoneyContributionCount` khi còn bill phải đối soát. `POST /api/projects/{id}/complete` kiểm dưới khóa dự án và trả 409 `PENDING_MONEY_CONTRIBUTIONS`. Đếm các trạng thái `submitted` hoặc `needs_info`. Các lượt đọc công khai tiếp tục dựa trên tiền đã xác nhận. [Ghi chú rà soát năm ticket](evidence/scrum-38-32-39-43-45-review.md)

FE ở chế độ HTTP mở gửi bill, đối soát và lịch sử công khai. Trạng thái khoản đã gửi vẫn có tại `GET /api/me/dashboard`. Người góp có thể xem, nộp lại hoặc rút bill theo trạng thái tại mục Khoản tiền tôi đã góp.

| Màn trong đợt tích hợp FE | Route BE |
|---|---|
| Bill công khai | `GET /api/projects/{id}/money-history`, `GET /api/files/{id}` và `GET /api/owner-contributions/{id}/proof` (SCRUM-51) |
| Khoản tiền của tôi | `GET /api/me/money-contributions`, `POST /api/money-contributions/{id}/proofs`, dùng chung `PATCH /api/money-contributions/{id}` để rút |
| Lịch sử tiền | `GET /api/projects/{id}/money-history` |

### SCRUM-47 / FE-48 — chủ đối soát khoản tiền

**BE đã kiểm thử cục bộ** trên `An_feature_scrum26` với migration `0028_money_reconciliation`, gồm ca xác nhận đồng thời trên PostgreSQL 18. SCRUM-16 dùng cùng dữ liệu xác nhận. Đợt tích hợp sau sẽ bật màn đối soát ở chế độ HTTP và kiểm luồng qua FE.

`GET /api/projects/{id}/money-contributions?status=submitted,needs_info` yêu cầu phiên User là chủ dự án theo ID. Cho đọc ở `published`, `in_progress`, `cancelled`, `completed`, kể cả bị ẩn. `id` là UUID dự án. `status` là chuỗi enum phân cách bằng dấu phẩy, mặc định `submitted,needs_info`. Enum gồm `submitted`, `needs_info`, `confirmed`, `rejected`, `withdrawn`. Query sai trả `400 BAD_REQUEST`; không có phiên trả `401 AUTH_REQUIRED`; ID sai, dự án ngoài quyền hoặc ngoài trạng thái đọc trả `404 PROJECT_NOT_FOUND`. Trả `200 MoneyContribution[]` (cũ trước theo `createdAt`, hòa thì theo `id`), hoặc `[]`.

`PATCH /api/money-contributions/{id}` dùng UUID khoản và JSON `{"action":"confirm"}`. Chủ có role User xác nhận khoản `submitted` của người khác ở dự án `published`, `in_progress` hoặc `cancelled`, kể cả khi bị ẩn. BE dùng nguyên `amountVnd` đã lưu, kể cả khi vượt mục tiêu. Cập nhật có điều kiện, ghi người xác nhận, thời điểm và audit trong cùng transaction, báo thay đổi dự án qua SSE sau commit. Trả `200 MoneyContribution` với `status: "confirmed"`, `decidedAt` là thời điểm xác nhận. Hàng chờ mặc định giảm một khoản và tổng thu tăng theo số tiền thực nhận. Luồng gửi bill mới vẫn dùng quyền và điều kiện SCRUM-45.

BE kiểm tổng VND trong giao dịch bằng số nguyên chính xác. Giới hạn `9.007.199.254.740.991 VND` áp dụng cho hạng mục bị tác động và tổng thu VND của dự án. Chủ tự góp tiền và xác nhận cam kết VND đời cũ dùng cùng giới hạn và mã `409 MONEY_TOTAL_OUT_OF_RANGE`. `stats.confirmedUnits` ở danh mục vẫn là thống kê gộp nhiều loại đơn vị giữa các dự án và có thể làm tròn khi vượt miền số nguyên an toàn. Dùng số đã xác nhận theo hạng mục hoặc sổ thu để đối chiếu VND.

Mẫu DTO của một dòng GET trước xác nhận. PATCH trả cùng cấu trúc với trạng thái và thời điểm mới.

```json
{
  "id":"b6000000-0000-4000-8000-000000000001",
  "projectId":"b6000000-0000-4000-8000-000000000002",
  "projectName":"Sách cho thư viện",
  "needItemId":"b6000000-0000-4000-8000-000000000003",
  "needLabel":"Mua sách",
  "amountVnd":125000,
  "anonymous":true,
  "status":"submitted",
  "reason":null,
  "contributor":{"id":"b6000000-0000-4000-8000-000000000004","name":"Minh"},
  "proofs":[{"submissionNo":1,"submittedAt":"2026-12-02T02:00:00.000Z","transactionCode":"000125","transferTime":null,"image":{"id":"b6000000-0000-4000-8000-000000000005","name":"bill.png","mime":"image/png","size":6400}}],
  "createdAt":"2026-12-02T02:00:00.000Z",
  "decidedAt":null,
  "duplicate":{"image":false,"transactionCode":false}
}
```

Các field của DTO luôn có mặt. ID là UUID, thời điểm là ISO 8601, `amountVnd` là số nguyên VND dương, `anonymous` là boolean. `reason`, `transactionCode`, `transferTime`, `decidedAt` có thể là null. `proofs` theo `submissionNo` tăng dần, ảnh gốc dùng `proofs[n].image.id` gọi `GET /api/files/{id}` theo quyền chủ và người gửi. `duplicate` dùng hai cờ boolean của lần nộp mới nhất (null nếu thiếu proof hoặc người xem là người góp). Dữ liệu công khai chiếu các field riêng của lịch sử và không nhận DTO bill hoặc audit riêng.

| HTTP | Lỗi PATCH |
|---|---|
| 400 | `BAD_REQUEST` cho body khác schema theo action. `MALFORMED_JSON` nếu JSON hỏng. |
| 401 | `AUTH_REQUIRED` khi thiếu phiên. |
| 403 | `SELF_CONFIRMATION` khi User là người gửi. `USER_ROLE_REQUIRED` khi tài khoản có quan hệ nhưng hiện mang role quản trị/xác minh. |
| 404 | `MONEY_CONTRIBUTION_NOT_FOUND` khi ID sai, ngoài quyền hoặc dự án đã xóa. |
| 409 | `MONEY_CONTRIBUTION_NOT_SUBMITTED` khi khoản đã đổi trạng thái, kể cả xác nhận đồng thời. `PROJECT_NOT_RECONCILABLE` khi dự án ngoài vòng đời xác nhận. `MONEY_TOTAL_OUT_OF_RANGE` khi tổng mới vượt miền số nguyên chính xác của JSON number. |

### SCRUM-16 / FE-17 — việc đối soát của chủ dự án

`GET /api/me/dashboard` dùng phiên hiện tại (401 khi thiếu phiên). BE thêm vào `tasks` đúng một mục cho mỗi dự án của User là chủ và có khoản `submitted` của người khác cần xác nhận. Chấp nhận dự án `published`, `in_progress`, `cancelled`, kể cả bị ẩn. Dự án đã xóa hoặc đã hoàn thành không có mục. Khoản `needs_info` vẫn nằm trong số chặn hoàn thành, không tính vào việc đang chờ chủ. Ví dụ phần `tasks` khi chỉ có một việc.

```json
{"tasks":[{"kind":"reconcile_money","projectId":"b6000000-0000-4000-8000-000000000002","projectName":"Sách cho thư viện","count":2,"detail":"2 khoản tiền chờ bạn đối soát."}]}
```

FE dùng `projectId` mở dự án và tab đối soát, và lấy ID khoản từ GET của 47. Khi hết khoản chờ, mục tương ứng biến mất. Các việc khác trong `tasks` tiếp tục xuất hiện theo quy tắc hiện hành. [Kế hoạch 47/16](superpowers/plans/2026-12-02-scrum-47-16.md)

### SCRUM-49 / FE-50 — bổ sung, từ chối, nộp lại và rút khoản

**BE đã kiểm thử cục bộ** cho SCRUM-49/51 với migration 0029/0030 trên PGlite và hai kịch bản trọng tâm trên PostgreSQL 18 tạm. Kiểm luồng FE thuộc đợt tích hợp. [Kết quả kiểm thử](superpowers/plans/2026-12-02-scrum-49-51.md#kết-quả-triển-khai-be)

`PATCH /api/money-contributions/{id}` nhận thêm `{"action":"request_info","reason":"Ảnh chưa hiện thời điểm."}`, `{"action":"reject","reason":"Không tìm thấy giao dịch."}` và `{"action":"withdraw"}`. Trả `200 MoneyContribution` theo góc nhìn bên gọi. User là chủ xử lý khoản `submitted` của người khác. Yêu cầu bổ sung chỉ mở ở dự án `published` hoặc `in_progress` đang hiển thị. Từ chối dùng phạm vi vòng đời xác nhận của SCRUM-47. User là người góp rút khoản của mình ở `submitted` hoặc `needs_info`, kể cả dự án bị ẩn/hủy hoặc chủ bị khóa. Lý do bắt buộc với chủ, sau trim dài 5–500 ký tự. Thiếu/rỗng trả `422 REASON_REQUIRED`, ngoài biên trả `422 VALIDATION_FAILED` có `details.reason`. Sai trạng thái trả `409 INVALID_TRANSITION`.

`POST /api/money-contributions/{id}/proofs` dùng multipart `metadata` (JSON `{}` hoặc có `transactionCode` chuỗi tối đa 100 ký tự và `transferTime` ISO có múi giờ) và `image` (JPEG/PNG/WebP tối đa 3 MiB). User sở hữu khoản `needs_info` nộp lại khi dự án đang mở và hiển thị, ngoài điều kiện dự án trả `409 PROJECT_NOT_ACCEPTING`. Trả `200 MoneyContribution` có `status: "submitted"`, `reason: null`, `decidedAt: null` và cả ảnh cũ lẫn ảnh mới. Sau ba lần nộp lại, lần thử thứ tư hợp lệ trả `200` với `status: "rejected"`, `reason: "Quá số lần nộp lại"`, thời điểm quyết định và bốn proof đã lưu (ảnh gốc cộng ba lần nộp lại). FE hiện ẩn nút ở giới hạn ba lần, sẽ xử lý trong đợt tích hợp. Lỗi multipart dùng quy tắc SCRUM-45.

`GET /api/me/money-contributions` trả `200 MoneyContribution[]` mới nhất trước của người góp, gồm cả khoản ở dự án bị ẩn, hoặc `[]`. Giữ toàn bộ metadata ảnh theo thứ tự lần nộp, `duplicate: null` cho người góp. API riêng dùng `Cache-Control: private, no-store`. Thiếu phiên trả `401 AUTH_REQUIRED`. Ngoài phạm vi khoản trả `404 MONEY_CONTRIBUTION_NOT_FOUND`. Staff có quan hệ lịch sử gọi thao tác User trả `403 USER_ROLE_REQUIRED`. Người góp gọi `request_info` hoặc `reject` cho khoản mình trả `403 NOT_COORDINATOR`. Các thao tác 49 ghi audit riêng và giữ nguyên tổng thu. SSE làm mới hàng chờ của chủ, thông báo công khai tiếp tục phát khi xác nhận làm thay đổi tổng. Payload quyết định của chủ giữ nguyên, vì vậy tab cũ có thể tác động lên khoản đã quay lại `submitted`.

### SCRUM-51 / FE-52 — lịch sử công khai và bill gốc

Chủ xác nhận bằng `PATCH /api/money-contributions/{id}` với `{"action":"confirm"}`. Trả `200 MoneyContribution` với `status: "confirmed"`. Body có field ảnh che cũ trả `400 BAD_REQUEST`. Route upload bản che trả `404 NOT_FOUND`. DTO đối soát dùng `proofs[].image` và không còn field `publicImage`.

`GET /api/projects/{id}/money-history` dành cho khách và người đăng nhập trên dự án công khai. UUID sai, dự án ẩn/xóa hoặc ngoài vòng đời công khai trả `404 PROJECT_NOT_FOUND`. Trả `200 MoneyHistoryItem[]`, kể cả `[]`. Mỗi dòng có ID UUID, tên hiển thị hoặc nhãn ẩn danh, số nguyên dương VND, hạng mục, thời điểm xác nhận ISO 8601 hoặc null, và `publicImage` bắt buộc kiểu `FileMeta | null`. Khoản chủ tự góp có `source: "owner_declared"`. Với khoản thiếu thời điểm, BE tra audit xác nhận, rồi xếp cuối nếu vẫn không có ngày.

```json
[{"id":"c95e71d5-a9fe-45d5-8a6f-19cb81d890b4","donorName":"Nhà hảo tâm ẩn danh","amountVnd":125000,"needLabel":"Mua sách","confirmedAt":"2026-12-02T08:20:00.000Z","publicImage":{"id":"19a15dfb-2ff2-454b-9392-81becef443ef","name":"bill-chuyen-khoan.png","mime":"image/png","size":6400}}]
```

- Với khoản người khác góp, FE gọi `GET /api/files/{publicImage.id}`. Khách chỉ đọc được bill gốc của lần nộp cuối khi khoản `confirmed` và dự án công khai. Áp dụng cả khoản cũ và khoản ẩn danh. Người góp và chủ vẫn có quyền đọc bill riêng. Link bản che cũ giới hạn cho chủ theo quyền riêng.
- Với khoản chủ tự góp, FE gọi `GET /api/owner-contributions/{publicImage.id}/proof`. ID là ID khoản chủ tự khai. Ảnh mở ngay khi khoản tự khai tiền VND được ghi nhận và dự án công khai.
- Cả hai route đọc trả byte với `Content-Type` tương ứng, `nosniff`, CSP `sandbox` và `private, no-store`. Thiếu file, sai UUID hoặc ngoài quyền trả `404 FILE_NOT_FOUND`. `FileMeta` gồm ID UUID, tên string, MIME JPEG/PNG/WebP và kích thước theo byte. Dòng thiếu ảnh có `publicImage: null` và không hiện nút.

**Giai đoạn 2.** BE/FE đã tích hợp trên `An_PublicTransferProof` và kiểm bằng HTTP, mock và Playwright Chrome với PGlite. Chờ phát hành đồng thời BE/FE để chuyển route và payload. Không cần migration. Hóa đơn chi tiếp tục dùng chính sách SCRUM-55. [Kết quả kiểm chứng](superpowers/plans/2026-12-09-public-transfer-proof.md#kết-quả-kiểm-chứng)

### SCRUM-53 / FE-54 — ghi chi có hiệu lực ngay

**BE đã kiểm thử cục bộ** cho 53/55, gồm hai kịch bản trên PostgreSQL 18 tạm. Dùng schema DB hiện tại. [Kết quả kiểm thử](superpowers/plans/2026-12-02-scrum-53-55.md#kết-quả-triển-khai-be)

`POST /api/projects/{id}/receipts` dành cho User là chủ dự án ở `published` hoặc `in_progress` và đang hiển thị. Body là bytes JPEG/PNG/WebP/PDF tối đa 3 MiB, tên qua `x-file-name` mã hóa URI. Trả `201 FileMeta {id,name,mime,size}`. Thiếu ảnh `400 EMPTY_FILE`, quá cỡ `413 FILE_TOO_LARGE`, loại không hỗ trợ `415 UNSUPPORTED_FILE_TYPE`.

`POST /api/projects/{id}/expenses` cùng quyền upload, nhận JSON như sau.

```json
{"needItemId":"ce000000-0000-4000-8000-000000000001","amount":75000,"description":"Mua sách cho thư viện","receiptFileId":"ce000000-0000-4000-8000-000000000002"}
```

Trả `201 Expense` với `status: "approved"`, `reviewedBy: null`, `reviewReason: null`, `receiptUrl: null` và `receipt: FileMeta`. Khoản có hiệu lực ngay khi commit. Thu chỉ gồm tiền góp xác nhận, chi gồm khoản `approved`, số dư = thu − chi theo từng hạng mục. Kiểm số dư và khoản chờ dưới khóa dự án; audit ghi cùng giao dịch.

FE-54 dùng `NewExpenseInput`, hiển thị “Có hiệu lực” cho khoản mới, tải lại số dư sau ghi và hiển thị lỗi trường theo `details.amount`, `details.description`, `details.receiptFileId`. Nếu dự án còn khoản chi cũ `pending`, FE hướng chủ dự án xử lý trong sổ chi; BE trả `409 PENDING_LEGACY_EXPENSES` khi ghi chi mới. Dự án khác vẫn ghi được. Chủ xử lý khoản cũ qua `POST /api/expenses/{id}/review` với `{decision: "approve" | "reject", reason?}` theo quy tắc hiện có. Người ghi, người duyệt và quyết định cũ được giữ lại.

| HTTP | Lỗi ghi chi |
|---|---|
| 400 | `BAD_REQUEST` cho body sai cấu trúc hoặc có `receiptUrl`. |
| 401 | `AUTH_REQUIRED` khi thiếu phiên. |
| 403 | `NOT_COORDINATOR` nếu User khác chủ, `USER_ROLE_REQUIRED` nếu staff gọi thao tác riêng User trên dự án họ được đọc. |
| 404 | `PROJECT_NOT_FOUND` nếu ID sai, đã xóa hoặc ngoài quyền đọc. |
| 409 | `PROJECT_HIDDEN`, `PROJECT_NOT_ACTIVE`, `PENDING_LEGACY_EXPENSES` hoặc `EXCEEDS_BALANCE`. |
| 422 | `INVALID_RECEIPT_FILE` nếu thiếu, sai kiểu/ID file, khác dự án/chủ, sai mục đích hoặc đã gắn. `NOT_MONEY_NEED` nếu hạng mục không phải quỹ VND hợp lệ. `VALIDATION_FAILED` với lỗi biên, có `details.amount` hoặc `details.description`. |

### SCRUM-55 — quyền đọc chứng từ khoản chi

`GET /api/files/{id}` trả bytes với MIME, `nosniff`, CSP `sandbox` và `private, no-store`. Chứng từ chi chưa gắn chỉ người tải đọc. Chứng từ chi cũ `pending`/`rejected` chỉ chủ có role User đọc. File gắn khoản `approved` ở dự án công khai mở cho mọi người, gồm khách. Ở dự án hiện nhưng chưa thuộc vòng đời công khai, chỉ chủ được đọc chứng từ đã gắn. Dự án bị ẩn hoặc xóa trả `404 FILE_NOT_FOUND` cho mọi người, gồm cả chủ và người tải. `ProjectDetail.expenses[]` dùng cùng quyền và trả `receipt: null`, `receiptUrl: null` ngoài quyền. Ảnh bill góp tiền vẫn áp chính sách SCRUM-51.

### SCRUM-30 / FE-31 — lý do hủy và phương án xử lý

**BE đã kiểm thử cục bộ** với migration 0031 trên PGlite và PostgreSQL 18 tạm. [Kết quả kiểm thử](superpowers/plans/2026-12-02-scrum-30.md#kết-quả-triển-khai-be)

`POST /api/projects/{id}/cancel` dùng UUID dự án và phiên User là chủ ở `published` hoặc `in_progress`. Chủ có thể hủy dự án bị ẩn. Body gồm `reason` bắt buộc (10–1.000 ký tự theo kiểm tra hiện tại) và `dispositionPlan` là chuỗi tùy chọn về cấu trúc. Bắt buộc phương án nếu đã có tiền hoặc hiện vật xác nhận tại thời điểm hủy. Điều kiện tính cả bill đã đối soát, tiền chủ tự góp và tiền/hiện vật đời cũ. Chỉ có công sức xác nhận hoặc bill chưa xác nhận thì phương án tùy chọn. Nếu nhập, độ dài sau trim là 10–1.000 ký tự.

```json
{"reason":"Không thể tiếp tục dự án theo lịch đã công bố.","dispositionPlan":"Liên hệ người góp để thống nhất cách hoàn lại tiền đã nhận."}
```

Trả `200 ProjectDetail` với `status: "cancelled"` và `dispositionPlan` đã trim hoặc null. `auditLog` có chuyển trạng thái `project` sang `cancelled` và `reason` đã trim. Dự án đã hủy từ trước giữ lý do trong audit và trả `dispositionPlan: null` nếu thiếu dữ liệu. Người có quyền đọc dự án thấy lý do và phương án. Khóa dự án để kiểm khoản đã xác nhận cùng lúc với cập nhật, audit và hủy cam kết `committed`. Lịch sử khoản đã xác nhận và khoản đã bàn giao được giữ.

| HTTP | Lỗi hủy dự án |
|---|---|
| 400 | `BAD_REQUEST` khi JSON sai kiểu, `dispositionPlan: null` hoặc `reason` vượt trần schema. |
| 401 | `AUTH_REQUIRED` khi thiếu phiên. |
| 403 | `NOT_COORDINATOR` cho User khác chủ có quyền đọc, `USER_ROLE_REQUIRED` cho staff có quyền đọc. |
| 404 | `PROJECT_NOT_FOUND` trên ID sai hoặc dự án ngoài quyền đọc, bị xóa. |
| 409 | `PROJECT_NOT_CANCELLABLE` nếu trạng thái không hủy được, gồm hủy lặp. |
| 422 | `REASON_REQUIRED` cho lý do ngắn sau trim, `VALIDATION_FAILED` với `details.dispositionPlan` cho phương án thiếu khi bắt buộc hoặc sai độ dài. |

Sau hủy, chặn đóng góp mới và nộp lại bill. Vẫn cho rút khoản đang mở hoặc xác nhận bill cũ đủ điều kiện theo 47/49. Nếu hủy trước khi bill được xác nhận và chưa có khoản đã nhận, xác nhận sau hủy giữ `dispositionPlan: null` nếu chủ bỏ trống khi hủy. FE-31 dùng `needs[].confirmedQty` cho hạng mục `money`/`goods` (tổng đã gồm bill xác nhận) để xác định trường bắt buộc, không dùng trạng thái dòng đóng góp riêng lẻ. BE vẫn quyết định theo dữ liệu tại thời điểm gửi; FE hiển thị lỗi ô và giữ bản nhập nếu có khoản vừa xác nhận.

### SCRUM-43 / FE-44 — hướng dẫn chuyển khoản và thông báo riêng

**Sẵn sàng tích hợp local trên nhánh `An_feature_scrum43`.** Migration 0025/0026 cấp mã ổn định và đã kiểm trên PGlite. Suite 309/309, typecheck đạt.

`GET /api/projects/{id}` trả ba trường cho trang thường. `moneyContributionNeedIds` là UUID của các hạng mục VND còn mở cho người đang đăng nhập, khác chủ. Chỉ khoản đã xác nhận mới ảnh hưởng điều kiện còn mở. `transferInstructions` là null hoặc `{bankCode,bankName,accountName,accountNumber,eligibleNeedItemIds,suggestedContent}`, dựa trên bản tài khoản được duyệt gần nhất khớp thông tin hiện hành. Số tài khoản là chuỗi, giữ số 0 đầu. `suggestedContent` có dạng `GN P000A U0018`. Khối này cá nhân hóa và trả `Cache-Control: private, no-store` cho request có phiên.

`transferUnavailableReason` là null khi có hướng dẫn, hoặc một trong `LOGIN_REQUIRED`, `OWNER_CANNOT_CONTRIBUTE`, `PROJECT_NOT_ACCEPTING`, `NO_OPEN_MONEY_NEED`, `PAYOUT_NOT_VERIFIED` và `USER_ROLE_REQUIRED`. Admin hoặc Verifier trên dự án đang nhận không có ID gửi bill. Khách được dẫn đăng nhập. Chi tiết ẩn ngoài quyền đọc trả 404.

Nút “Tôi đã góp tiền” ở FE-46 dùng `moneyContributionNeedIds`. Thao tác này độc lập với việc đã mở hướng dẫn hoặc dự án vừa đổi tài khoản. Khi dự án bị ẩn, `GET /api/me/dashboard` chỉ trả `availability:"unavailable"` trên chính dòng đóng góp của người đã tham gia. FE hiện “Hiện tại dự án này chưa sẵn sàng.” tại đó. [Ma trận và ví dụ DTO](superpowers/plans/2026-12-01-scrum-43.md)

Nếu `transferInstructions` là null và hạng mục có trong `moneyContributionNeedIds`, FE chỉ hiện nút **Tôi đã góp tiền** cho hạng mục đó.

```json
{"transferInstructions":null,"transferUnavailableReason":"PAYOUT_NOT_VERIFIED","moneyContributionNeedIds":["66f04d54-10a0-4ec0-a426-6813dc1743d3"]}
```

### SCRUM-39 / FE-40 — quyền cam kết và xác nhận

**Sẵn sàng kiểm local trên nhánh `An_feature_scrum39`.** Hai route giữ đúng cấu trúc request/response hiện có. [Kế hoạch và ca kiểm](superpowers/plans/2026-12-01-scrum-39.md)

`POST /api/projects/{id}/contributions` nhận `{"needItemId":"UUID","quantity":5}`. Chủ dự án gọi cho mình nhận 403 `SELF_PLEDGE` trên cả năm loại nhu cầu, kể cả dự án cũ có thủ quỹ. Người góp đủ điều kiện nhận 201 DTO `Contribution`.

`POST /api/contributions/{id}/transition` nhận `{"to":"confirmed","note":"Đã nhận đủ."}`. Chỉ chủ dự án xác nhận khoản `delivered` của người khác. Cùng người góp trả 403 `SELF_CONFIRMATION`. Sai cạnh trả 409 `INVALID_TRANSITION`. Người khác xác nhận trả 403 `NOT_ALLOWED` cho nhu cầu phi tiền, giữ `MONEY_NEEDS_COORDINATOR` cho route tiền cũ. Thành công trả DTO `Contribution` với `status:"confirmed"` và ghi một audit trước khi phát sự kiện cập nhật.

FE dùng `permissions.actions.contribute` để hiện nút và dùng `allowedTransitions` theo từng dòng. Tải lại khi BE trả 403/409. Khoản cũ do thủ quỹ tạo vẫn bàn giao và được chủ xác nhận. [Ma trận quyền và ví dụ](superpowers/plans/2026-12-01-scrum-39.md)

Chủ dự án dùng `POST /api/projects/{id}/owner-contributions?needItemId={uuid}&quantity=5` với `Idempotency-Key` là UUID. Khoản tiền tự góp gửi byte ảnh JPEG/PNG/WebP tối đa 3 MiB, thiếu ảnh trả `422 PROOF_REQUIRED`. Hiện vật và công sức có thể gửi body rỗng. Trả `201 Contribution` có trạng thái `confirmed` và nguồn chủ tự khai. Gửi lại cùng khóa và dữ liệu trả `200` với cùng ID. Đổi dữ liệu với khóa cũ trả `409 IDEMPOTENCY_CONFLICT`.

### SCRUM-32 / FE-33 — đề nghị sửa dự án công khai

**BE đã có trên `main`.** PGlite đã chạy migration 0023/0024 và kiểm API với chủ, verifier và người góp. FE-33 phân biệt đang tải, trống và lỗi hàng chờ; sau 409 khi ra quyết định, tải lại trước khi mở đề nghị để xử lý. [Postman](postman-scrum-32.md)

Các API cần đăng nhập. Tài khoản User là chủ mới được gửi và rút đề nghị. Tài khoản sai vai nhận 403 `USER_ROLE_REQUIRED` khi đủ quyền đọc. Chủ đề nghị sửa `goal`, `needItems: [{id, targetQty}]`, `payout: {bankCode, accountName, accountNumber}` hoặc `address: {provinceCode, wardCode, detail}`. Khi gửi `goal`, chuỗi sau trim có 1–2.000 ký tự. `targetQty` là số nguyên từ 1 đến 10.000.000 VND cho tiền, và từ 1 đến `Number.MAX_SAFE_INTEGER` (9.007.199.254.740.991) cho hiện vật, công sức, kỹ năng và địa điểm. Số lượng mới phải bằng hoặc cao hơn số đã xác nhận. BE lấy loại và số đã xác nhận từ DB khi gửi và khi duyệt. Chỉ tạo và duyệt khi dự án đang hiển thị ở `published` hoặc `in_progress`.

| Endpoint | Input và quyền | Kết quả |
|---|---|---|
| POST `/api/projects/{id}/change-requests` | Chủ, gửi JSON patch. | 201 `ChangeRequestDetail`. |
| GET `/api/projects/{id}/change-requests` | Chủ hoặc verifier có quyền xem. | 200 `{items: ChangeRequestDetail[]}`, mới nhất trước. |
| GET `/api/projects/{id}/change-requests/{requestId}` | Chủ hoặc verifier có quyền xem. | 200 DTO riêng gồm bản trước và bản đề nghị. |
| GET `/api/verification-change-requests?status=pending` | Verifier. | 200 `{items: [{id,projectId,projectName,createdAt}]}`. |
| POST `/api/projects/{id}/change-requests/{requestId}/withdraw` | Chủ gửi `{}`. | 200 DTO với trạng thái `withdrawn`. |
| POST `/api/projects/{id}/change-requests/{requestId}/review` | Verifier khác chủ gửi `{decision:"approve"|"reject", reason?: string}`. | 200 DTO với trạng thái `approved` hoặc `rejected`. Chuỗi lý do tối đa 1000 ký tự, bắt buộc khi trả. |

DTO gồm `id`, `projectId`, `requestedBy` và `decidedBy` theo `UserRef`, `createdAt` và `decidedAt` dạng ISO UTC, `status`, `before`, `proposed` và `reason`. Trước quyết định, `decidedAt`, `decidedBy`, `reason` là null. Bản công khai chỉ đổi khi duyệt. GET detail thường có `payoutChangedAt` dạng ISO UTC trong 30 ngày nếu số tài khoản, ngân hàng hoặc tên người nhận thực sự đổi, ngoài thời gian đó trả null. FE tải lại GET detail để cập nhật banner. Chủ có thể rút yêu cầu chờ khi vòng đời đã đổi.

Thiếu/thừa field sai cấu trúc trả 400. Tài nguyên riêng ngoài phạm vi trả 404. Tự duyệt trả 403 `CONFLICT_OF_INTEREST`. Hai yêu cầu chờ trả 409 `CHANGE_REQUEST_PENDING`. Tranh quyết định trả 409 `CHANGE_REQUEST_NOT_PENDING`. Khi chỉ tiêu dưới số xác nhận, trả 422 `VALIDATION_FAILED` với `details` theo field. [Ví dụ JSON và quyền](superpowers/plans/2026-12-01-scrum-32.md)

Mục tiêu chỉ có khoảng trắng hoặc chỉ tiêu dạng số nằm ngoài miền hợp lệ trả `422 VALIDATION_FAILED`. Ví dụ request hiện vật `{"goal":"Thêm sách","needItems":[{"id":"66f04d54-10a0-4ec0-a426-6813dc1743d3","targetQty":10000001}]}`. Nếu UUID là hạng mục tiền, BE trả lỗi dưới đây. FE ánh xạ `0` theo chính mảng `needItems` đã gửi.

```json
{"error":{"code":"VALIDATION_FAILED","message":"Đề nghị sửa chưa hợp lệ.","details":{"needItems.0.targetQty":"Mỗi hạng mục tiền tối đa 10.000.000 VND."}}}
```

Tạo hoặc duyệt khi vòng đời đã đóng trả 409 `PROJECT_NOT_ACCEPTING`. Nếu giá trị công khai không còn khớp bản trước của đề nghị thì trả 409 `PROJECT_CONTENT_CHANGED`, giữ bản đề nghị để chủ có thể rút và gửi lại. Trả đề nghị mà để trống lý do nhận 422 `REASON_REQUIRED`.

### Phân quyền User, Verifier và Admin theo quyết định ngày 01/12/2026

**Đã triển khai và kiểm trên nhánh role.** Các ví dụ và điều kiện quyền dưới đây áp dụng cho API duyệt trực tiếp và dữ liệu đã có. Sai vai ở đường ghi dành cho User trả 403 `USER_ROLE_REQUIRED` khi người gọi có quyền đọc tài nguyên. [Quyết định nghiệp vụ](quyet-dinh-phan-quyen-va-xac-minh-2026-12-01.md).

| Thao tác | User | Verifier | Admin |
|---|---|---|---|
| Tạo dự án | Có | Từ chối | Từ chối |
| Sửa/xóa nháp, gửi xác minh, điều hành, đăng cập nhật, đề nghị sửa, đối soát, ghi chi | Chủ dự án có quyền | Từ chối | Từ chối |
| Cam kết hiện vật/công sức, mở hướng dẫn chuyển khoản, khai tiền/gửi bill và thao tác khoản của mình | Người góp đủ điều kiện | Từ chối | Từ chối |
| Hàng chờ chung, duyệt/trả, đánh giá AI/Agent theo hồ sơ | Từ chối | Verifier đủ quyền, hồ sơ Chờ xác minh | Từ chối |
| Quản lý người dùng và dự án, cấp tài khoản Verifier riêng | Từ chối | Từ chối | Theo quyền quản trị |

**Tạo và tham gia dự án.** Kiểm vai User trên API, gồm `POST /api/projects`, update/lifecycle/submit, các thao tác của chủ dự án, `POST /api/projects/{id}/contributions`, `POST /api/projects/{id}/money-contributions` và các mutation xử lý khoản góp. Phạm vi liên kết gồm SCRUM-22/23, 24–33, 39/40 và 43–50. Mục tiêu trả `403` cho phiên đăng nhập sai vai khi endpoint cho phép kết luận quyền, giữ quy ước `404` khi cần bảo vệ tài nguyên riêng. Cờ `permissions.actions` và dữ liệu hướng dẫn chuyển khoản chỉ bật theo vai trò và điều kiện nghiệp vụ. Mã lỗi sai vai và thứ tự kiểm chi tiết cần duyệt cùng DTO.

**Xác minh trực tiếp.** `GET /api/verification-queue` và `GET /api/projects/{id}?view=verification` dùng DTO và cờ quyền hiện có sau khi bỏ `claim`. Gỡ `POST /api/projects/{id}/claim`, `POST /api/projects/{id}/release` và `POST /api/admin/projects/{id}/assign`. Duyệt/trả dùng `POST /api/projects/{id}/review`. FE gửi `expectedSubmissionNo: number | null` từ `submissionHistory.activeSubmissionNo`, với `null` cho hồ sơ legacy theo SCRUM-34/36. Ví dụ `{"decision":"approve","expectedSubmissionNo":2}` hoặc `{"decision":"reject","reason":"Bổ sung thông tin nhận tiền.","expectedSubmissionNo":2}`. Response duyệt `200 ProjectDetail`, trả hồ sơ `200 {id,status:"draft",accessLost:true}`. Xung đột với chủ trả `403 CONFLICT_OF_INTEREST`. Hồ sơ đã được quyết định trả `409 PROJECT_NOT_PENDING`. Lệch lần nộp trả `409 SUBMISSION_CHANGED`. Ví dụ lỗi `{"error":{"code":"PROJECT_NOT_PENDING","message":"Dự án không ở trạng thái Chờ xác minh."}}`.

**AI và Agent.** `POST /api/projects/{id}/ai-assessment` nhận ví dụ `{"expectedSubmissionNo":2}`, giữ response đánh giá của SCRUM-34/36. Kiểm quyền, trạng thái và lần nộp trước khi lưu kết quả. SCRUM-59/60 áp dụng quyền Verifier trên hồ sơ khi gọi tool và khi cập nhật giao diện. Quyết định cuối cùng do Verifier gửi qua API review.

### SCRUM-34/36 và FE-35/37 — hồ sơ xác minh và lịch sử nộp

An đã chốt quyền theo [thiết kế](superpowers/specs/2026-12-01-scrum-34-36-design.md) và duyệt [kế hoạch triển khai](superpowers/plans/2026-12-01-scrum-34-36.md). BE đã triển khai và kiểm qua HTTP/PGlite. [SCRUM-34](https://phaman0301.atlassian.net/browse/SCRUM-34) · [SCRUM-36](https://phaman0301.atlassian.net/browse/SCRUM-36) · [SCRUM-35](https://phaman0301.atlassian.net/browse/SCRUM-35) · [SCRUM-37](https://phaman0301.atlassian.net/browse/SCRUM-37).

- `GET /api/projects/{id}` giữ `ProjectDetail` và quyền SCRUM-20. Khi vào từ hàng chờ, FE dùng `?view=verification` với Bearer verifier. `200` là `ProjectDetail` cộng `payoutBankName: string | null` theo mã ngân hàng hiện tại và `submissionHistory`. `payout` là `null` hoặc `{bankCode, accountName, accountNumber}` với ba chuỗi. Trong chế độ xác minh, dự án ẩn, nháp hoặc đã xóa trả `404 PROJECT_NOT_FOUND`. Nếu hồ sơ hiện và ngoài nháp, verifier là chủ nhận `403 CONFLICT_OF_INTEREST`. Verifier khác mở hồ sơ đã công khai nhận `409 PROJECT_NOT_PENDING`. `treasurerId` cũ vẫn đọc được và không ảnh hưởng xung đột.
- `GET /api/projects/{id}/submissions` nhận UUID và Bearer. Chủ đọc được hồ sơ của mình, kể cả đang ẩn. Verifier khác đọc khi dự án đang chờ hoặc công khai (`published`, `in_progress`, `completed`, `cancelled`) và hiện. Admin không phải chủ giữ quyền ở API quản trị riêng. Guest nhận `401 AUTH_REQUIRED`. Caller đăng nhập ngoài phạm vi nhận `404 PROJECT_NOT_FOUND`. Các đường đọc dùng `Cache-Control: no-store`.
- `VerificationSubmissionHistory` có bốn key bắt buộc. `items` chứa `{id, submissionNo, submittedAt, submittedBy, schemaVersion, snapshot, status, decision}` theo `submissionNo` giảm dần. ID dạng UUID, thời điểm ISO UTC, người dùng là `{id,name}`. `snapshot` giữ nội dung, nhu cầu, tài khoản và tên ngân hàng lúc gửi. Bản mới phiên bản 2 lưu thêm địa chỉ chuẩn tại lúc nộp. `status` nhận `pending`, `approved`, `rejected`, `unknown`. `decision` là `null` hoặc `{decision:"approve"|"reject",reason:string|null,reviewedBy:{id,name},reviewedAt:string}`. `activeSubmissionNo` là số lần đang chờ có snapshot hoặc `null`. `legacyRejectionReason` đọc `rejection_reason` khi mảng trống. `legacyDecision` là quyết định đã lưu cho hồ sơ cũ đang chờ vốn thiếu bản chụp, hoặc `null`. Bản chụp đã qua xử lý trước SCRUM-36 mà thiếu quyết định liên kết dùng `unknown`. Kiểu đầy đủ tại [verification.ts](../packages/domain/src/verification.ts).
- `POST /review` và `POST /ai-assessment` bắt buộc `expectedSubmissionNo`. FE lấy trường này từ `submissionHistory.activeSubmissionNo` khi mở hồ sơ. Giá trị là số nguyên dương đến `2147483647` hoặc `null` nếu hồ sơ đang chờ thiếu bản chụp. Thiếu trường trả `400 BAD_REQUEST`. Lệch lần nộp trả `409 SUBMISSION_CHANGED`. Khi hồ sơ đã công khai hoặc vừa bị trả về nháp, verifier khác gọi POST nhận `409 PROJECT_NOT_PENDING`. GET chi tiết/lịch sử của verifier khác ở nháp trả `404`. Nháp chưa nộp, dự án ẩn/xóa hoặc UUID sai trả `404` cho verifier. Vai sai nhận `403 NOT_VERIFIER` khi có quyền đọc. Xung đột chủ/verifier trả `403 CONFLICT_OF_INTEREST`. Body/query sai kiểu trả `400 BAD_REQUEST`, reject lý do rỗng trả `422 REASON_REQUIRED`. Approve trả `200 ProjectDetail`, reject trả `200 {id,status:"draft",accessLost:true}`. FE tải lại khi bị lệch lần, quay về hàng chờ khi mất quyền đọc và dùng `legacyRejectionReason` cho banner nếu dữ liệu cũ thiếu timeline.

```json
{ "items": [], "activeSubmissionNo": null, "legacyRejectionReason": "Bổ sung giờ phát cơm.", "legacyDecision": null }
```

```json
{ "decision": "reject", "reason": "Bổ sung giờ phát cơm.", "expectedSubmissionNo": 2 }
```

```json
{ "error": { "code": "PROJECT_NOT_PENDING", "message": "Dự án không ở trạng thái Chờ xác minh." } }
```

FE-35/37 có thể tích hợp với BE dùng schema 0021. Supabase đã áp dụng `0021_verification_decisions` ngày 01/12/2026. Đã xác nhận journal 22/22 và chạy smoke BE đọc DB. Phương án mục tiêu SCRUM-38/80 dùng hàng chờ chung và quyết định trực tiếp. FE và Postman có phiên chờ nghiệm thu. [Kết quả kiểm và triển khai](evidence/scrum-34-36-verification.md) · [Hướng dẫn Postman](postman-scrum-34-36.md).

### SCRUM-41 / FE-42 — phần SSE đã triển khai, sẵn sàng tích hợp local

Ngày 01/12/2026 An chọn 1A/2A và duyệt [thiết kế](superpowers/specs/2026-12-01-scrum-41-design.md)/[kế hoạch file/hàm/biến](superpowers/plans/2026-12-01-scrum-41.md). Phần SSE đã triển khai, contract/type nội bộ cập nhật trước logic BE. Kiểm tự động290/290, typecheck đạt; chi tiết kết quả build/review và giới hạn tại [evidence](evidence/scrum-41-verification.md). [Postman](postman-scrum-41.md) chờ An kiểm thủ công. Tiêu chí ảnh snapshot chờ51, chưa xác nhận toàn bộ DoD41; Jira41 giữ In Progress.

GET /api/projects/{id}/contributions/events giữ method/path và wire protocol US10. Frame chỉ gồm tên sự kiện hiện có và data={projectId}; không thêm frame project-hidden ra FE, không token/reason/actor/snapshot/ảnh. Event project-hidden chỉ nằm trong bus BE, giữ dấu lần ẩn theo từng stream thay vì chỉ kiểm cờ ẩn hiện tại. Schema/DTO mới chỉ là type nội bộ ContributionChange và ContributionStreamAccess; HTTP DTO không đổi.

| Trường hợp | Contract phần SSE hiện có |
| --- | --- |
| Hide sau khi stream đã mở, caller là người ngoài | Một access-lost rồi đóng; không heartbeat/contributions-changed sau terminal. Restore không xóa dấu ẩn của stream cũ. |
| Chủ/admin còn phiên và quyền | Tiếp tục stream; quyền đặc biệt lấy từ session/project, không từ query/body. |
| Đang ẩn, mở mới từ ngoài quyền | HTTP404 PROJECT_NOT_FOUND. |
| Restore, caller mở request mới | Kiểm quyền hiện tại, đủ quyền thì200/ready; stream đã đóng không tự hồi sinh. Restore draft/pending vẫn giữ quyền20/69. |
| Hide chen trong lần kiểm đầu, chưa headers | Người ngoài có pendingHide nhận HTTP404, không ready; chủ/admin tiếp tục nếu đủ quyền. |
| Token sai/hết hạn/thu hồi | Trước headers:401; sau headers:auth-required rồi đóng. Access-lost không đăng xuất toàn phiên. |
| DB lỗi hoặc client đã ngắt | Không giả sự kiện mất quyền. Trước headers qua error handler; sau headers đóng/cleanup, không chèn JSON hoặc hứa client đã nhận frame. |

Giữ heartbeat15 giây, rotation60 giây/reconnect và event mặc định changed của các caller hiện có. Hide phát internal project-hidden chỉ sau commit, restore changed; rollback không phát. Handler đăng ký listener trước await đầu, ghi pendingHide đồng bộ và tuần tự hóa check; cleanup khi lỗi khởi tạo/disconnect/terminal/backpressure/rotation. Lỗi khởi tạo không res.end trước khi Express gửi HTTP error.

SSE xác thực guest/Bearer ngay trong handler, sau khi đăng ký listener; bỏ bước optionalAuth trùng ở route. UUID được kiểm đồng bộ trước: UUID sai404, kể cả đồng thời token sai; UUID hợp lệ nhưng token sai401. UUID khác hoa/thường cùng nhận thông báo BE; data.projectId giữ giá trị UUID trong request. Mỗi hide tăng hideVersion theo stream; hide đến trong lúc authorize đang chờ buộc xác thực lại trước khi dùng quyền chủ/admin, tránh giữ role cũ. Rotation đợi lần kiểm đang chạy, ưu tiên auth-required/access-lost; khi DB chậm reconnect có thể đến sau mốc60 giây.

Request: không body/query chức năng; path id là UUID bắt buộc, Authorization Bearer tùy người đọc (bỏ header khi guest), Accept:text/event-stream. Response200 là stream, không phải JSON snapshot. Schema mỗi frame: event thuộc ready/contributions-changed/heartbeat/reconnect/auth-required/access-lost; data.projectId:string UUID bắt buộc, không có field khác. Quyền draft chỉ chủ/admin; pending thêm verifier có quyền đọc; hidden chỉ chủ/admin; công khai theo20/69. Trước headers lỗi404 PROJECT_NOT_FOUND (UUID sai/không tồn tại/xóa mềm/ngoài quyền),401 INVALID_TOKEN (phiên sai/hết hạn/thu hồi),500 INTERNAL (lỗi DB); không chuyển những lỗi mở request thành200.

```text
GET /api/projects/<UUID>/contributions/events
Accept: text/event-stream
Authorization: Bearer <app-session-token>

event: ready
data: {"projectId":"<UUID>"}

event: access-lost
data: {"projectId":"<UUID>"}

```

Ví dụ lỗi trước headers: HTTP404 `{"error":{"code":"PROJECT_NOT_FOUND","message":"Không tìm thấy dự án."}}`. Nếu transport đã đóng/backpressure thì chỉ cleanup, không bảo đảm frame terminal đã tới client.

Giới hạn một BE instance như US10/69; không thêm broker, replay hoặc migration. FE42 do Khanh xử lý xóa snapshot/banner/nút về danh sách và không logout do access-lost. Snapshot vẫn dùng GET project. Quyền đọc bill công khai áp dụng theo SCRUM-51 và được kiểm lại ở endpoint file.

### SCRUM-18/15 và FE-19 — BE đã triển khai, kiểm chứng local

An chọn1A/2A và đã duyệt [thiết kế](superpowers/specs/2026-11-30-scrum-18-15-design.md)/[kế hoạch giải thích file/hàm/biến](superpowers/plans/2026-11-30-scrum-18-15.md). Stats danh sách tính trên toàn bộ dự án đủ điều kiện công khai, không đổi theo từ khóa/bộ lọc/trang. Trang vượt phạm vi tự về trang cuối; không có kết quả dùng items=[],total=0,page=1,totalPages=1. Contract/raw DTO được chốt trước logic BE. Ngày30/11/2026 đã kiểm npm test273/273, typecheck/build đạt; [evidence](evidence/scrum-18-15-verification.md) ghi phạm vi và review độc lập chưa hoàn tất do giới hạn sử dụng, [Postman](postman-scrum-18-15.md) chờ kiểm thủ công.

Điều kiện chung: status thuộc published/in_progress/completed/cancelled AND hiddenAt IS NULL AND deletedAt IS NULL. Áp dụng trước tạo Summary, tìm/lọc/sort/page và tính thống kê. Dữ liệu raw mock cũ thiếu cờ được coi như chưa ẩn/chưa xóa; có cờ thì loại. Không đưa hiddenBy/hiddenReason/deletedAt/payout hoặc hồ sơ riêng vào ProjectSummary/Profile.

GET /api/projects giữ200 ProjectPage gồm items/total/page/pageSize/totalPages/stats. Query q trim tối đa100, tìm không dấu/không phân biệt hoa thường trong tên, địa điểm, nhóm thụ hưởng; status theo6 enum; kind=money/goods/labor/skill/venue; sort=soon/needed/newest; page1–10000; pageSize1–48 mặc định9. Schema hiện tại giữ cách bỏ qua field lạ, không thêm strict trong18/15. Giá trị sai hoặc query lặp không hợp lệ trả400 BAD_REQUEST. status=draft/pending_verification hợp lệ nhưng items rỗng; không mở dữ liệu riêng bằng filter hay token.

Cancelled giữ hành vi hiện có: mặc định không nằm trong items, chọn status=cancelled mới hiện nếu đủ điều kiện. Stats vẫn tính trên mọi dự án công khai, kể cả cancelled. open chỉ đếm published/in_progress; coveragePct/missingNeeds theo nhu cầu nhómopen; confirmedUnits cộng confirmedQty trong toàn bộ nguồn công khai. confirmedUnits là số liệu legacy gồm các đơn vị khác nhau, không gọi là tổng tiền hay quy đổi VND. Công thức không đổi trong18/15. Sort vẫn đẩy completed/cancelled xuống cuối và dùng id phá hòa.

Ví dụ q không khớp dự án nào nhưng vẫn còn dự án công khai khác; stats không về0 chỉ vì bộ lọc rỗng.

```json
{
  "items": [], "total": 0, "page": 1, "pageSize": 9, "totalPages": 1,
  "stats": { "open": 2, "coveragePct": 75, "confirmedUnits": 9, "missingNeeds": 1 }
}
```

GET /api/users/{id}/profile giữ200 Profile với whitelist id/name/bio/identityVerified/role/stats/projects/helped. projects chỉ dự án công khai do người đó điều phối; helped chỉ khoản confirmed của người đó thuộc dự án công khai. coordinated=projects.length; completed đếm completed trongprojects; confirmedContributions=helped.length, không cộngquantity; projectsHelped là số projectId duy nhất tronghelped. Hai khoản confirmed cùngproject đếm2 dòng/1 dự án. Hidden/deleted bị loại trước mọi count; restore đủ điều kiện cho phép hiện lại mà không sửa lịch sử gốc.

Profile tồn tại nhưng không có lịch sử công khai vẫn200 với mảng rỗng/stat0. UUID sai/người không tồn tại trả404 USER_NOT_FOUND. Không trả email/phone/passwordHash/token/session/OAuth/payout/assessment/audit riêng. Endpointpublic cùng projection dù caller là guest/user/owner/verifier/admin; dashboard riêng và detail20 vẫn theo quyền riêng. Dữ liệu công khai do người dùng tự viết trongbio giữ chính sách79, không thêm kiểm duyệtbio ở15.

Implementation: helper domain isPublicProject + toPublicSummaries kiểm raw flags trước DTO, SQL publicProjectCondition cho nguồn BE, sourceForPublicProfile tách khỏi dashboard riêng. PATCH/me/profile trả Profile dùng cùng nguồn công khai. HTTP DTO/schema DB không đổi, chỉ thêm optional deletedAt cho raw ProjectRow và mapper/seed; không cần migration/Supabase update. No-store của69 giữ nguyên. Bộ test riêng18/15 kiểm HTTP trên DB cô lập và mock; FE19 vẫn cần render kết quả/stats/pagination từ API, giữ query trên URL và xử lý empty/reset filter theo Jira. Chưa nghiệm thu UI hoặc thao tác qua ứng dụng Postman.

### SCRUM-20 / FE-21 — BE đã triển khai và kiểm chứng local

An chọn1A/2A/3A và đã duyệt [thiết kế](superpowers/specs/2026-11-30-scrum-20-design.md)/[kế hoạch chi tiết](superpowers/plans/2026-11-30-scrum-20.md). Verifier khác chỉ đọc hồ sơ riêng ở pending_verification; draft chỉ chủ/admin. Guest/người ngoài không nhận đánh giá quy tắc/AI, lý do trả hồ sơ và nhật ký xác minh nội bộ. Giữ key DTO với null/mảng lọc và thêm permissions để FE dùng. Quyền hidden của69 giữ nguyên. Schema/DTO được cập nhật trước logic BE. Ngày30/11/2026 npm test261/261, typecheck/build đạt; [evidence](evidence/scrum-20-verification.md), [Postman](postman-scrum-20.md). FE21 chưa nghiệm thu, không cần migration mới.

GET /api/projects/{id} giữ method/path. Guest hợp lệ hoặc session hợp lệ được đọc tùy ma trận; UUID sai/không tồn tại/xóa mềm/ngoài quyền đều404 PROJECT_NOT_FOUND. Token sai/hết hạn vẫn401 từ auth. Không nhận role/viewer/context do client gửi để cấp quyền.

| Tình trạng | Guest/user khác/thủ quỹ cũ | Verifier khác | Chủ/admin |
| --- | --- | --- | --- |
| Draft không ẩn | 404 | 404 | 200 |
| Pending không ẩn | 404 | 200 | 200 |
| Published/in_progress/completed/cancelled không ẩn | 200 | 200 | 200 |
| Đang ẩn | 404 | 404 | 200 |

Trường riêng: chủ/admin được xem; verifier khác được xem khi pending không ẩn. Caller khác nhận latestAssessment=null, rejectionReason=null; auditLog lọc các bước nội bộ. Audit project công khai chỉ giữ toState published/in_progress/completed/cancelled, reason chỉ giữ ở hủy. Audit đóng góp/chi giữ hiện trạng và sẽ rà chi tiết ở41; không ghi lại audit gốc. Policy payout giữ22/24: chủ hoặc verifier có quyền mở project; admin xem payout đầy đủ qua API admin69. Verifier ở project công khai không được xem assessment nội bộ nhưng quyền payout trước đó không đổi.

Đánh giá riêng vẫn phải lọc tham chiếu theo viewer: đang được đọcB pending không tự có quyền tên/ID A draft qua similarProjects/tín hiệu duplicate. BE/mock/queue giữ lọc hidden/deleted69 và kiểm canViewProject cho từng reference; không đổi verdict/snapshot gốc.

ProjectDetail có permissions bắt buộc; mọi leaf làboolean, cùng shape cho GET, response mutation trả ProjectDetail và mock. Raw DTO nội bộ được tách thành ProjectDetailData; shared permission type ở packages/domain/src/project-permissions.ts, projection ở project-visibility.ts. Ví dụ **chỉ phần permissions** của guest đang xem project published có tiền:

```json
{
  "permissions": {
    "view": { "privateDossier": false, "assessment": false, "payout": false, "moderation": false },
    "tabs": { "needs": true, "updates": true, "contributions": true, "ledger": true, "history": true },
    "actions": {
      "editDraft": false, "deleteDraft": false, "submit": false,
      "review": false, "requestAi": false, "start": false, "complete": false, "cancel": false,
      "postUpdate": false, "contribute": false,
      "recordExpense": false, "uploadReceipt": false, "reviewExpenses": false
    }
  }
}
```

needs/history cho mọi caller có quyền mở; updates/contributions theo vòng đời công khai, ledger cần có nhu cầu tiền. Chủ/admin vẫn mở các tab này khi project bị ẩn để xử lý khoản cũ. Draft/pending có needs/history; panel assessment dùng view.assessment. Quyền đọc không khẳng định đã có dữ liệu, ví dụ assessment=true nhưng latestAssessment vẫnnull khi chưa đánh giá.

actions cho FE mở form/nút cấp dự án; backend luôn kiểm lại lúc POST/PUT. complete còn phụ thuộc khoản góp treo và chi pending; contribute kiểm có nhu cầu nhận được lượng tối thiểu1 theo luật hiện có. recordExpense không đảm bảo một amount/hạng mục bất kỳ hợp lệ, validation/số dư vẫn kiểm lúc gửi. Không dùng quyền cấp dự án để cấp quyền mọi dòng đóng góp/chi. Claim38, phân quyền luồng tiền mới và UI21 chưa thuộc implementation20.

FE21 doKhanh thực hiện: chuyển tab/panel/nút sang permissions, bỏ detail cũ khi404/access-lost. Chỉ adapter/shared/mock FE được đồng bộ ở đợt BE20, chưa triển khai UI21. Không cần schema DB/migration Supabase vì permissions tính từ dữ liệu và phiên hiện có. No-store giữ như69; response quyền không thay kiểm lại actor/state/payload ở POST/PUT. permissions chỉ có ý nghĩa cho snapshot hiện tại, FE không được dùng lại sau đổi phiên/trạng thái mà không tải mới.

POST /api/projects/{id}/review sau approve vẫn trả200 ProjectDetail theo quyền trạng thái mới. Sau reject, verifier không còn được đọc draft nên trả200 xác nhận tối thiểu `{ "id": "UUID", "status": "draft", "accessLost": true }`, không trả chi tiết nháp/reason/audit. Shared type ReviewProjectResult là union của hai response. FE21 bỏ detail cũ và điều hướng về queue khi accessLost=true; GET tiếp theo của verifier trả404, chủ vẫn đọc đủ lý do/audit của mình. Đây là hệ quả quyền1A; không trả404 cho thao tác reject đã ghi thành công.

### Contract SCRUM-71/69 cho FE-72/70, đã triển khai BE

An chọn 1A–5A và duyệt [kế hoạch 71/69](superpowers/plans/2026-11-30-scrum-71-69.md) ngày 30/11/2026. Shared DTO tại `packages/domain/src/admin.ts`, schema request/query tại `be/src/modules/admin/admin.schema.ts`. Supabase đã áp dụng0019/0020 sau khi An yêu cầu triển khai, journal21/21 và giữ nguyên số dòng cũ. Smoke BE kết nối Supabase đạt health200 và danh sách200; API quản trị đầy đủ bằng phiên admin vẫn cần test Postman của An. Xem [evidence triển khai](evidence/scrum-71-69-verification.md#triển-khai-supabase-ngày30112026).

Ẩn mọi trạng thái còn tồn tại, giữ trạng thái vòng đời khi ẩn/khôi phục. Khi ẩn chỉ chủ/admin đọc. Chủ đọc, xử lý khoản góp đã có và hủy hợp lệ, các thao tác ghi/vận hành mới bị chặn. Cả ẩn và khôi phục yêu cầu lý do 10–1000 ký tự sau trim, thao tác lặp409. RAG lọc ngay bằng quyền hiện tại dù index cũ còn đoạn. Khôi phục dùng lại đoạn còn tồn tại, đoạn đã bị rag:index loại cần lập chỉ mục lại.

| API đã triển khai | Request | Response và lỗi |
| --- | --- | --- |
| GET /api/admin/actions | action, targetType, targetId, from/to theo ngày Việt Nam, page/pageSize | Trang items/total/page/pageSize/totalPages. Item gồm actor/target, reason, before/after, at. Mới nhất trước, 401/403 theo quyền admin. |
| GET /api/admin/projects | q, status, hidden=true/false, page/pageSize | Dự án mọi trạng thái còn tồn tại, loại xóa mềm. |
| GET /api/admin/projects/{id} | Admin, UUID dự án | Detail quản trị gồm moderation, chủ, audit và pendingMoneyCount của luồng tiền hiện tại. Nhật ký tra qua actions với targetId. |
| POST /api/admin/projects/{id}/hide | reason 10–1000 | 200 với id/status/moderation. Lặp409 PROJECT_ALREADY_HIDDEN. |
| POST /api/admin/projects/{id}/restore | reason 10–1000 | 200 với id/status/moderation=null. Lặp409 PROJECT_NOT_HIDDEN. |

Các query/body strict, dữ liệu sai400 BAD_REQUEST kèm details. Không có quyền admin403, dự án/file ngoài quyền đọc404. Chủ còn quyền đọc nhưng bị chặn thao tác do ẩn nhận409 PROJECT_HIDDEN. Pagination mặc định page1/pageSize20, tối đa100. GET detail thường thêm moderation null hoặc { hiddenAt, reason } cho người có quyền. Tạo verifier hiện có ghi verifier_created cùng transaction với lý do hệ thống.

Mọi endpoint quản trị bắt buộc Bearer admin. Thiếu/phiên không hợp lệ trả 401 theo auth hiện có. GET trả 200, hai POST trả 200, response không có wrapper `data`. Query lặp, field lạ hoặc sai kiểu trả 400. `page` số nguyên 1–100000, `pageSize` số nguyên 1–100. Trang vượt phạm vi giữ nguyên page và trả items rỗng; totalPages bằng 0 nếu không có kết quả.

GET actions nhận các field tùy chọn: `action` thuộc `project_hidden | project_restored | verifier_created`, `targetType` thuộc `project | user`, `targetId` UUID, `from` và `to` ngày YYYY-MM-DD (năm0001–9999) phải gửi cùng nhau, from ≤ to. Khoảng lọc tính từ 00:00 ngày from đến hết ngày to theo UTC+7; không giới hạn số ngày. Sắp xếp at DESC, id DESC. Tên actor/target là bản chụp tại thời điểm thao tác. before/after chỉ lưu moderation hoặc role; không có thông tin đăng nhập. Tạo verifier ghi reason hệ thống “Cấp tài khoản verifier”, before=null, after={role:"verifier"}; không bổ sung lịch sử suy đoán cho tài khoản cũ. Không có API sửa/xóa log, DB chặn UPDATE/DELETE/TRUNCATE.

GET admin projects nhận `q` chuỗi trim tối đa 100, tìm tên không dấu, không phân biệt hoa thường hoặc UUID đầy đủ; ký tự `%`/`_` tìm theo chữ. `status` thuộc sáu trạng thái vòng đời hiện tại; `hidden` chỉ nhận chuỗi `true` hoặc `false`. Bỏ bộ lọc thì lấy mọi trạng thái còn tồn tại, gồm nháp, loại xóa mềm. Item gồm id/name/status/coordinator/moderation/pendingMoneyCount. GET detail trả ProjectDetail hiện có, gồm payout cho admin và pendingMoneyCount; không có hiddenBy hay email/password. Nhật ký riêng truy vấn actions theo targetId và targetType=project.

`pendingMoneyCount` là số khoản đang mở. Gồm cam kết tiền cũ `committed`/`delivered` và khai báo tiền `submitted`/`needs_info`. Khoản đã xác nhận, đã hủy và hiện vật nằm ngoài số đếm.

Body hide/restore chỉ có `reason` bắt buộc, trim rồi đếm **Unicode code point** bằng `[...reason].length`, từ 10 đến 1000; không nhận null hoặc ký tự U+0000. Body lỗi trả 400 BAD_REQUEST, lỗi lý do nằm ở details.reason, field lạ ở details["(body)"]. UUID sai, không tồn tại hoặc xóa mềm trả 404 PROJECT_NOT_FOUND. Không tự đổi vòng đời hoặc xóa dữ liệu. Lặp hide:409 PROJECT_ALREADY_HIDDEN; lặp restore:409 PROJECT_NOT_HIDDEN. Chỉ thao tác thành công mới ghi log và phát sự kiện sau commit; log lỗi rollback toàn bộ.

| Đường đọc/ghi khi ẩn | Hành vi |
| --- | --- |
| Danh sách/tìm kiếm công khai, hồ sơ công khai | Loại dự án trước total/phân trang/stats. |
| Detail/SSE | Chủ/admin còn đọc; guest, người khác, verifier khác và thủ quỹ cũ nhận 404. SSE đang mở nhận access-lost rồi đóng, chủ/admin nhận contributions-changed. |
| File | Chứng từ khoản chi trả 404 cho mọi người theo SCRUM-55. Ảnh bill tiền theo quyền riêng tại SCRUM-51. |
| Chủ sửa/gửi nháp/xóa nháp/bắt đầu/hoàn thành/đăng tin | Chặn 409 PROJECT_HIDDEN khi actor có quyền thao tác. Quyền và schema được kiểm trước theo endpoint. |
| Khoản góp mới, ghi chi mới, tải chứng từ, duyệt/đánh giá AI | Bị chặn; ngoài quyền đọc nhận 404, actor đủ quyền nhưng bị cờ ẩn chặn nhận 409. |
| Khoản góp/chi cũ | Chủ xử lý theo luật cũ; người góp chỉ rút cam kết committed của chính mình nếu trạng thái dự án còn cho phép. Hủy dự án vẫn theo luật cũ. |
| Dashboard cá nhân | Chủ còn thấy dự án, không gợi ý thao tác bị chặn. Người mất quyền không thấy dự án/tên hiện tại; vẫn giữ metadata khoản góp của chính họ và ID để rút cam kết. |
| Đánh giá đã lưu | Lọc tham chiếu dự án đang ẩn/xóa và trung hòa tín hiệu chứa tên đó lúc đọc; giữ verdict và dữ liệu gốc trong DB để giải trình. |

Các API nguồn dự án/file/hồ sơ/dashboard trả Cache-Control:no-store. FE cần bỏ dữ liệu đang giữ khi nhận 404/access-lost và tải lại detail theo quyền, bổ sung banner moderation cho chủ. Chỉ kiểm các API/SSE hiện có; chưa nghiệm thu màn FE70/72/19/21/42.

Ví dụ hide request và response (status giữ nguyên).

```json
{ "reason": "Hồ sơ cần được kiểm tra lại trước khi công khai." }
```

```json
{
  "id": "00000000-0000-4000-8000-000000000002",
  "status": "published",
  "moderation": { "hiddenAt": "2026-11-30T08:00:00.000Z", "reason": "Hồ sơ cần được kiểm tra lại trước khi công khai." }
}
```

Ví dụ trang nhật ký; restore trả cùng cấu trúc, action=project_restored, before có moderation và after.moderation=null. Restore API trả {id,status,moderation:null}.

```json
{
  "items": [{
    "id": "00000000-0000-4000-8000-000000000003",
    "action": "project_hidden",
    "actor": { "id": "00000000-0000-4000-8000-000000000001", "name": "Admin" },
    "target": { "type": "project", "id": "00000000-0000-4000-8000-000000000002", "name": "Nắng đến trường" },
    "reason": "Hồ sơ cần được kiểm tra lại.",
    "before": { "moderation": null },
    "after": { "moderation": { "hiddenAt": "2026-11-30T08:00:00.000Z", "reason": "Hồ sơ cần được kiểm tra lại." } },
    "at": "2026-11-30T08:00:00.000Z"
  }],
  "total": 1, "page": 1, "pageSize": 20, "totalPages": 1
}
```

Hướng dẫn kiểm thủ công tại [Postman 71/69](postman-scrum-71-69.md); kết quả và giới hạn tại [evidence](evidence/scrum-71-69-verification.md). Dùng `npm.cmd run db:deploy:moderation -w gomnang-api` để preview bộ migration 0019/0020 trên DB nền0018, thêm `-- --apply` chỉ sau khi người phụ trách cho phép triển khai và có backup. Runner profile cũ chỉ triển khai tới0018, không tự áp dụng bộ mới.

Phạm vi kỹ thuật cần áp dụng điều kiện ẩn vào nguồn dữ liệu của15/18/20/41. Hành vi đối soát/rút tiền mới và Agent còn phụ thuộc47/49/56, cần kiểm lại cùng các luồng đó trước khi hoàn tất toàn bộ tiêu chí69.

### Contract SCRUM-79 và FE-14, BE đã kiểm chứng local

An chọn 1A–6A và duyệt [kế hoạch SCRUM-79](superpowers/plans/2026-11-30-scrum-79.md) ngày 30/11/2026.

PATCH /api/me/profile dùng phiên hiện tại, nhận displayName và/hoặc bio. Field không gửi giữ nguyên, body rỗng hoặc field lạ trả 400 BAD_REQUEST. displayName dài 2–100 sau trim. bio tối đa 500, giữ xuống dòng, bỏ ký tự điều khiển khác, chuỗi rỗng xóa giới thiệu. Dữ liệu cũ đọc bio = "". Tên cập nhật dùng chung ở các nguồn đọc tên hiện tại.

Response 200 tái sử dụng Profile gồm id/name/bio/identityVerified/role/stats/projects/helped. Request dùng displayName, response giữ name theo DTO đọc hiện tại. Lỗi 400 có error.details theo field, lỗi body dùng (body). Lỗi xác thực kế thừa auth. Điều kiện 403 ACCOUNT_LOCKED chờ tích hợp nền khóa tài khoản của 67. FE-14 bổ sung form theo contract, refreshSession sau lưu để cập nhật menu/phiên trên trình duyệt.

Tên trim 2–100 ký tự, cấm ký tự điều khiển U+0000–001F và U+007F–009F. Bio chuẩn hóa CRLF/CR thành LF, loại ký tự điều khiển trừ LF và kiểm 500 sau chuẩn hóa. Giữ khoảng trắng của bio. Độ dài dùng UTF-16 như JavaScript/Zod, FE dùng cùng cách đếm. Null bị từ chối. Nội dung dấu HTML được lưu như chữ, FE hiển thị text đã escape và URL ở dạng chữ.

Migration bio là 0018_slow_ultimates. Dùng npm run db:deploy:profile -w gomnang-api để preview, thêm -- --apply để ghi trên DB nền 0017. PostgreSQL cần migration trước khi khởi động source mới. Kiểm chức năng dùng DB cô lập, triển khai trên Supabase là bước riêng.

BE đã kiểm HTTP thật trên PGlite cho PATCH từng field/cả hai, bio rỗng, quyền theo phiên, lỗi 400/401, cập nhật đồng thời và Google đăng nhập lại giữ tên tự sửa. npm test đạt 227/227, typecheck/build đạt ngày 30/11/2026. Request Postman Update My Profile — SCRUM-79 nằm trong thư mục Dashboard, dùng Bearer token kế thừa collection.

FE14 cần thêm form và tích hợp PATCH/refreshSession theo contract. Tiêu chí ACCOUNT_LOCKED của 79 chờ nền khóa ở 67, chưa được kiểm đạt trong đợt này.

Triển khai Supabase ngày 30/11/2026 đã áp dụng 0018, giữ 11 user và journal không còn pending. BE cổng 4000 trả health/db ok, API hồ sơ trả bio string. Smoke PATCH thiếu token trả 401. PATCH hợp lệ trên dữ liệu thật chờ test Postman của An.

Ví dụ response với tài khoản chưa có dự án/đóng góp công khai.

```json
{
  "id": "00000000-0000-4000-8000-000000000001",
  "name": "Phạm Văn Bảo An",
  "bio": "",
  "identityVerified": false,
  "role": "user",
  "stats": { "coordinated": 0, "completed": 0, "confirmedContributions": 0, "projectsHelped": 0 },
  "projects": [],
  "helped": []
}
```

Ví dụ lỗi tên quá ngắn. Nội dung message/details có thể thay theo validator, FE rẽ nhánh bằng code.

```json
{
  "error": {
    "code": "BAD_REQUEST",
    "message": "Request không đúng định dạng.",
    "details": { "displayName": "Tên phải có ít nhất 2 ký tự." }
  }
}
```

```json
{
  "displayName": "Phạm Văn Bảo An",
  "bio": "Sinh viên Công nghệ phần mềm.\nQuan tâm các dự án thiện nguyện."
}
```

### Contract 22/24 đã triển khai, kiểm chứng local

An duyệt kế hoạch ngày 30/11/2026. GET /api/banks trả 200 với { items: [{ code, name }] }, công khai. Danh mục v1 gồm VCB, BIDV, VTB, AGR, TCB, MB, ACB, VPB. Đây là mã nội bộ, danh mục có phạm vi tám ngân hàng.

`POST /api/projects` và `PUT /api/projects/{id}` nhận `ProjectWriteInput` với địa chỉ chuẩn. User đăng nhập tạo dự án, và chỉ User là chủ được sửa nháp. `goal` là chuỗi bắt buộc 1–2.000 ký tự sau trim. `needItems[].targetQty` là JSON number bắt buộc, số nguyên từ 1 đến 10.000.000 VND với tiền và từ 1 đến `Number.MAX_SAFE_INTEGER` (9.007.199.254.740.991) với hiện vật, công sức, kỹ năng và địa điểm. Hạng mục tiền luôn ghi VND và nháp có tiền bắt buộc đủ `payout`. `accountName` trim 1–100 ký tự, `accountNumber` trim 1–50 ký tự, giữ số 0 đầu, cấm ký tự điều khiển. `bankCode` phải thuộc danh mục. Quyền sở hữu tài khoản được verifier kiểm thủ công. Không có nhu cầu tiền thì lưu `payout = null`. `treasurerId` cũ được nhận để tương thích, bỏ qua khi ghi mới và bảo toàn giá trị lịch sử ở dự án cũ. [SCRUM-22](https://phaman0301.atlassian.net/browse/SCRUM-22) [SCRUM-23](https://phaman0301.atlassian.net/browse/SCRUM-23)

ProjectDetail có payout cho chủ dự án và verifier được phép xem, các caller khác nhận payout = null. needs[].moneyUnitReviewRequired luôn là boolean. POST trả 201 với Location, PUT trả 200. Body sai kiểu trả 400 BAD_REQUEST. Lỗi nghiệp vụ trả 422 VALIDATION_FAILED, details là map tên trường → thông báo. Dự án cũ thiếu payout hoặc đơn vị chưa chuẩn bị chặn khoản tiền mới với 409 PROJECT_NOT_ACCEPTING.

`400 BAD_REQUEST` áp cho sai cấu trúc, sai kiểu hoặc `goal` dài hơn 2.000 ký tự sau trim. Mục tiêu trống hoặc chỉ tiêu dạng số vi phạm quy tắc trả `422 VALIDATION_FAILED` với `error.details.goal` hoặc `error.details["needItems.<index>.targetQty"]`. Cùng đường dẫn áp cho lỗi của bản nháp khi gửi xác minh.

```json
{
  "payout": { "bankCode": "VCB", "accountName": "NGUYEN VAN A", "accountNumber": "00123456789" }
}
```

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Dữ liệu dự án chưa hợp lệ.",
    "details": { "payout.bankCode": "Chọn ngân hàng trong danh mục." }
  }
}
```

`POST /api/projects/{id}/submit` không cần body. User là chủ gửi nháp đã lưu, kể cả gửi lại sau khi hồ sơ được trả về nháp. BE kiểm lại địa chỉ chuẩn, ngày, mục tiêu, chỉ tiêu và tài khoản nhận tiền theo cùng quy tắc trong transaction, sau đó lưu snapshot, ruleAssessment và audit, chuyển `pending_verification` và trả `200 ProjectDetail`. Lỗi `422` giữ `draft` và không ghi snapshot. Gửi lặp khi đã chuyển trạng thái trả `409 PROJECT_NOT_DRAFT`. API đọc lịch sử snapshot thuộc 36/37. [SCRUM-24](https://phaman0301.atlassian.net/browse/SCRUM-24) [SCRUM-25](https://phaman0301.atlassian.net/browse/SCRUM-25)

Ví dụ request đầy đủ để FE làm form tạo/sửa.

```json
{
  "name": "Nấu 100 phần cơm cho trẻ em",
  "goal": "Nấu cơm",
  "beneficiaryGroup": "Trẻ em tại mái ấm",
  "address": { "provinceCode": "79", "wardCode": "26800", "detail": "Điểm trường Linh Xuân" },
  "startDate": "2027-01-01",
  "endDate": "2027-01-02",
  "payout": {
    "bankCode": "VCB",
    "accountName": "NGUYEN VAN A",
    "accountNumber": "00123456789"
  },
  "needItems": [
    { "label": "Chi phí", "kind": "money", "unit": "VND", "targetQty": 500000 },
    { "label": "Suất ăn", "kind": "goods", "unit": "phần", "targetQty": 10000001 }
  ]
}
```

Response dùng ProjectDetail tại packages/domain/src/types.ts. Các trường FE cần cho form gồm id, status, name, goal, beneficiaryGroup, location, address, startDate, endDate, coordinator, payout và needs. Mỗi needs có id, label, unit, kind, targetQty, shift, committedQty, deliveredQty, confirmedQty và moneyUnitReviewRequired. Khi submit thành công status = pending_verification, latestAssessment là kết quả kiểm quy tắc hiện tại. Bản chụp được lưu trong verification_submissions, giữ mã và tên ngân hàng tại thời điểm nộp.

FE 23/25 cần bổ sung chọn ngân hàng, nhập payout, bỏ chọn thủ quỹ riêng và hiển thị lỗi details theo trường. Phần thích nghi shared type/mock và giữ payout khi mở nháp đã có trong đợt BE này.

Migration PostgreSQL dùng npm run db:deploy:projects -w gomnang-api để preview và thêm -- --apply để ghi. Runner chỉ nhận nền 0015 hoặc trạng thái đã áp dụng 0017, khóa deploy và ghi hai migration/journal cùng transaction. Kiểm thử nâng cấp dữ liệu có sẵn và chạy lại journal được thực hiện trên PGlite. Áp dụng trên PostgreSQL thật và nghiệm thu form FE còn chờ môi trường tương ứng.

Các bảng dưới đây mô tả hành vi mục tiêu của giai đoạn 2. Đường dẫn lấy từ Jira hoặc dùng lại API hiện tại cho nghiệp vụ tương ứng. Cột **Cần chốt** ghi những chi tiết kỹ thuật chưa đủ để FE gọi API thật hoặc tạo mock ổn định. Các ví dụ ghi **Đề xuất** là mẫu để BE và FE thống nhất. Mã HTTP trong bảng lấy từ Jira hoặc được chú thích khi kế thừa contract hiện tại.

- Tích hợp dùng xác thực và định dạng lỗi ở mục 1–2. FE xử lý theo `error.code` và dùng `error.details` để gắn lỗi vào trường khi BE trả chi tiết.
- Số tiền là số nguyên VND. Khi có nhu cầu tiền trong bản nháp, BE tự gán đơn vị VND. Dữ liệu cũ quy đổi “nghìn đồng” ×1.000, “triệu đồng” ×1.000.000. Đơn vị khác được gắn cờ để chủ dự án sửa trước khi nhận khoản mới. [SCRUM-22](https://phaman0301.atlassian.net/browse/SCRUM-22) [SCRUM-23](https://phaman0301.atlassian.net/browse/SCRUM-23)
- Cờ ẩn tách khỏi trạng thái vòng đời. Danh sách, tìm kiếm và lịch sử hồ sơ công khai loại dự án bị ẩn. Chi tiết, lịch sử tiền và file trả `404` cho người ngoài. SSE đang mở nhận `access-lost` rồi đóng. Chủ dự án vẫn đối soát khoản đã gửi trước khi ẩn. Người góp vẫn có thể rút khoản của mình ở trạng thái cho phép. [SCRUM-15](https://phaman0301.atlassian.net/browse/SCRUM-15) [SCRUM-18](https://phaman0301.atlassian.net/browse/SCRUM-18) [SCRUM-20](https://phaman0301.atlassian.net/browse/SCRUM-20) [SCRUM-41](https://phaman0301.atlassian.net/browse/SCRUM-41) [SCRUM-49](https://phaman0301.atlassian.net/browse/SCRUM-49) [SCRUM-69](https://phaman0301.atlassian.net/browse/SCRUM-69)

### Đề xuất contract nhóm 1–4 (Khanh, 01/12/2026) — FE đã làm theo, chờ BE

FE làm trước các phiếu 80, 33, 40/44/46/48/50/52/17, 27/29/31/54. Với **32, 38, 43, 45** FE đã căn đúng kế hoạch An đẩy lên main hôm nay ([32](superpowers/plans/2026-12-01-scrum-32.md), [38](superpowers/plans/2026-12-01-scrum-38.md), [43](superpowers/plans/2026-12-01-scrum-43.md), [45](superpowers/plans/2026-12-01-scrum-45.md)); kiểu dùng chung ở `packages/domain` theo đúng tên trường trong các kế hoạch đó. Phần **47, 49, 51, 16, 28, 30, 53** chưa có kế hoạch BE nên dưới đây là đề xuất của FE — An đổi gì thì sửa mục này và kiểu trong domain, FE chỉ cần đổi adapter `fe/src/libs/api/http/*.ts`.

Mọi trường mới trên `ProjectDetail` là **optional**: `undefined` nghĩa là BE chưa hỗ trợ và FE giữ hành vi cũ, nên merge FE trước không làm hỏng màn hiện có. Lỗi theo mục 2: schema 400 + `details`, nghiệp vụ 422, trạng thái 409, ngoài quyền 404.

**Theo kế hoạch An (FE đã làm theo)**

| Phiếu | FE gọi | Kiểu (domain) |
| --- | --- | --- |
| 38/80 | Duyệt/trả trực tiếp từ hàng chờ. Review và AI bắt buộc gửi `expectedSubmissionNo`, là số nguyên dương trong miền hoặc `null` cho legacy. Thiếu trường trả `400`, lệch lần nộp trả `409 SUBMISSION_CHANGED`. | `submissionHistory.activeSubmissionNo` trong chi tiết hồ sơ. |
| 32/33 | `POST/GET /projects/{id}/change-requests`, `POST …/{requestId}/withdraw`, `POST …/{requestId}/review`, `GET /verification-change-requests?status=pending` (đọc `{items}`). Body chỉ chứa nhóm đổi. | [change-request.ts](../packages/domain/src/change-request.ts) `ChangeSet`, `ChangeRequestDetail`, `validateChangeSet` |
| 43/44 | `transferInstructions.eligibleNeedItemIds` điều khiển nút xem hướng dẫn. `moneyContributionNeedIds` điều khiển nút gửi bill. `transferUnavailableReason` có sáu giá trị. | [money.ts](../packages/domain/src/money.ts) `TransferInstructions`, `TRANSFER_UNAVAILABLE_REASONS` |
| 45/46 | `POST /projects/{id}/money-contributions` multipart: part `metadata` `{needItemId, amountVnd, anonymous?, transactionCode?, transferTime?}` + part `image`, header `Idempotency-Key` (giữ nguyên khi thử lại). Response receipt. | `MoneySubmitMetadata`, `MoneyReceipt` |

**Đề xuất của FE (chưa có kế hoạch BE)**

| Phiếu | API đề xuất | Response / lỗi |
| --- | --- | --- |
| 47/48 | `GET /projects/{id}/money-contributions?status=submitted,needs_info` (chủ) | `MoneyContribution[]` cũ nhất trước, có `duplicate {image, transactionCode}` chỉ cho chủ. Người khác 404. |
| 47/49/50 | `PATCH /money-contributions/{id}` `{action:'confirm'}` \| `{action:'request_info'\|'reject', reason}` \| `{action:'withdraw'}` | `MoneyContribution`. Lặp/sai trạng thái 409 `INVALID_TRANSITION` (UPDATE có điều kiện). Người góp tự xác nhận 403 `SELF_CONFIRMATION`. Thiếu lý do 422 `REASON_REQUIRED`. Confirm cộng đúng một lần vào `confirmedQty`. |
| 49/50 | `POST /money-contributions/{id}/proofs` multipart `metadata {transactionCode?, transferTime?}` + `image` | Về `submitted`; lần nộp lại thứ 4 → `rejected`, `reason = "Quá số lần nộp lại"` (vẫn 200). |
| 51/52 | `GET /projects/{id}/money-history` → `MoneyHistoryItem[]`. Đọc ảnh qua `GET /files/{id}` hoặc `GET /owner-contributions/{id}/proof`. | Bill gốc lần cuối của khoản xác nhận, gồm khoản cũ và ẩn danh. Khoản chủ tự khai hiện bill khi ghi nhận. |
| 50 | `GET /me/money-contributions` | `MoneyContribution[]` của chính mình, `duplicate: null`. |
| 16/17 | `GET /me/dashboard` | `tasks` thêm loại `reconcile_money`, FE mở `/projects/{id}?tab=reconcile`. |
| 28/29 | `POST /projects/{id}/complete` (không đổi) | Còn khoản tiền chờ → 409 kèm message nêu nguyên nhân; FE giữ báo cáo đã gõ. |
| 30/31 | `POST /projects/{id}/cancel` `{reason, dispositionPlan?}` | Bắt buộc nếu đã có tiền/hiện vật xác nhận tại thời điểm hủy, kiểm 10–1.000 ký tự sau trim. Sai trả 422 `details.dispositionPlan`. `ProjectDetail.dispositionPlan` theo quyền đọc dự án. |
| 53/54 | `POST /projects/{id}/expenses` (không đổi) | `Expense.status` có thể `approved` ngay; hết số dư khi ghi đồng thời → 409 `EXCEEDS_BALANCE` (FE hiện dưới ô số tiền). |
| 39/40 | `rules.ts` (`canCommit`, `canTransitionContribution`) | FE lấy nút từ `allowedTransitions` và ẩn nút góp với chủ dự án; BE 39 chỉ cần đổi luật domain. |

**Tình trạng:** FE + mock + test mock (`fe/tests/mock-api.test.ts`) theo mục này. Đã kiểm trên trình duyệt (mock) luồng chủ dự án và người góp; giao diện phía verifier (nhận/nhả, so sánh đề nghị sửa) chưa kiểm được trên trình duyệt vì mock không đăng nhập verifier và BE chưa có API.

### Tiêu chí tích hợp bổ sung sau rà Jira

Các dòng dưới đây làm rõ hành vi mục tiêu trên ticket. Các chi tiết API ở cột **Cần chốt** vẫn được thống nhất trước khi triển khai nhóm tương ứng.

| Jira | Hành vi cần kiểm chứng ở BE/FE |
| --- | --- |
| [SCRUM-45](https://phaman0301.atlassian.net/browse/SCRUM-45), [SCRUM-46](https://phaman0301.atlassian.net/browse/SCRUM-46), [SCRUM-48](https://phaman0301.atlassian.net/browse/SCRUM-48) | Form gửi lựa chọn hiển thị ẩn danh. Hàng chờ của chủ dự án hiện cảnh báo trùng nếu API trả cờ. Người góp không thấy cảnh báo hay dữ liệu của khoản khác. |
| [SCRUM-49](https://phaman0301.atlassian.net/browse/SCRUM-49), [SCRUM-50](https://phaman0301.atlassian.net/browse/SCRUM-50) | FE cho rút khoản còn Chờ xác nhận hoặc Cần bổ sung, hiển thị Đã rút khi thành công. Khi vượt giới hạn nộp lại, hiển thị lý do và trạng thái Bị từ chối theo API. Nếu thao tác nhận `409` do khoản đã đóng, tải lại trạng thái. |
| [SCRUM-38](https://phaman0301.atlassian.net/browse/SCRUM-38), [SCRUM-59](https://phaman0301.atlassian.net/browse/SCRUM-59), [SCRUM-60](https://phaman0301.atlassian.net/browse/SCRUM-60), [SCRUM-80](https://phaman0301.atlassian.net/browse/SCRUM-80) | Agent kiểm quyền Verifier và hồ sơ Chờ xác minh khi đọc. FE cập nhật quyền khi hồ sơ đổi trạng thái/lần nộp. |
| [SCRUM-61](https://phaman0301.atlassian.net/browse/SCRUM-61), [SCRUM-62](https://phaman0301.atlassian.net/browse/SCRUM-62) | User đọc lịch sử xuyên suốt. Hệ thống xóa nội dung sau 90 ngày từ tin cuối của phiên. Xem contract lịch sử User bên dưới. |
| [SCRUM-76](https://phaman0301.atlassian.net/browse/SCRUM-76), [SCRUM-77](https://phaman0301.atlassian.net/browse/SCRUM-77) | Bảng Chat hiện câu hỏi còn thời hạn ngay khi tải. Chi tiết lượt Chat hiện lời đáp. Chi tiết lượt Agent mở trực tiếp bằng phiên Admin và hiện nguyên văn câu hỏi, lời đáp cùng các bước tool. |

### Dự án, hồ sơ và bảng công việc

SCRUM-22 và SCRUM-24 đã có BE và kiểm chứng local theo [kế hoạch 22–24](superpowers/plans/2026-11-30-scrum-22-24.md) được An duyệt ngày 30/11/2026. Các quy ước đã triển khai nằm ở mục Contract 22/24 phía trên.

Nháp có tiền phải có một tài khoản chung thuộc chủ dự án, verifier kiểm thủ công. Chọn ngân hàng từ danh mục cố định do BE cung cấp. Mỗi hạng mục tiền tối đa 10 triệu VND. Bỏ hết nhu cầu tiền thì xóa payout khi lưu. Dự án cũ thiếu tài khoản hoặc chưa chuẩn đơn vị vẫn đọc lịch sử và bị chặn khoản tiền mới. Ticket 24 lưu snapshot, API đọc lịch sử thuộc 36/37. Khanh triển khai form ở 23/25 theo contract.

GET /api/banks trả 200 với { items: [{ code, name }] }, request nhận payout.bankCode từ danh mục và trả lỗi theo field nếu mã không hợp lệ.

| Jira BE / FE | Method và path | Request và quyền | Response, lỗi và hành vi FE cần biết | Cần chốt |
| --- | --- | --- | --- | --- |
| [SCRUM-79](https://phaman0301.atlassian.net/browse/SCRUM-79) [SCRUM-14](https://phaman0301.atlassian.net/browse/SCRUM-14) | `PATCH /api/me/profile` | Chủ tài khoản đăng nhập. `displayName` 2–100 ký tự sau trim, `bio` 0–500 ký tự dạng văn bản thuần. | `200` kèm hồ sơ mới. `400` có lỗi từng trường. Tài khoản khóa `403`. `GET /api/users/{id}/profile` trả `bio` mới. | Wrapper response và cách xử lý field ngoài schema. |
| [SCRUM-15](https://phaman0301.atlassian.net/browse/SCRUM-15) | `GET /api/users/{id}/profile` | Công khai; nguồn và count như mục18/15 phía trên. | Dự án ẩn/xóa không vào projects/helped/stats; whitelist dữ liệu định danh công khai. | BE đã kiểm local cùng PATCH79; Postman/human review còn chờ, phần lọc cơ bản kế thừa69. |
| [SCRUM-16](https://phaman0301.atlassian.net/browse/SCRUM-16) [SCRUM-17](https://phaman0301.atlassian.net/browse/SCRUM-17) | `GET /api/me/dashboard` | Phiên User là chủ dự án. | Thêm một mục `tasks[].kind: "reconcile_money"` mỗi dự án có khoản `submitted` của người khác, gồm `projectId`, `projectName`, `count`, `detail`. Bao gồm dự án bị ẩn hoặc đã hủy. | Kiểm luồng và bật màn đối soát trong đợt tích hợp FE. |
| [SCRUM-18](https://phaman0301.atlassian.net/browse/SCRUM-18) [SCRUM-19](https://phaman0301.atlassian.net/browse/SCRUM-19) | `GET /api/projects` | Công khai; query hiện có, stats global/clamp theo1A2A. | items/total/stats dùng nguồn đủ điều kiện công khai; tìm/lọc không mở lại dự án ẩn. | BE/mock đã kiểm local; FE19/Postman/human review còn chờ. |
| [SCRUM-20](https://phaman0301.atlassian.net/browse/SCRUM-20) [SCRUM-21](https://phaman0301.atlassian.net/browse/SCRUM-21) | `GET /api/projects/{id}` | Contract permissions/projection tại mục SCRUM-20 phía trên, BE đã kiểm local. | Ma trận đọc, fieldnull/audit lọc,404 và giữ quyền hidden69. | FE21 tích hợp tabs/view/actions và accessLost khi reject; chưa nghiệm thu màn FE/Postman người dùng. |
| [SCRUM-22](https://phaman0301.atlassian.net/browse/SCRUM-22) [SCRUM-23](https://phaman0301.atlassian.net/browse/SCRUM-23) | `POST /api/projects`, `PUT /api/projects/{id}` | Chủ dự án lấy từ phiên. Bỏ chọn `treasurerId`. Nháp có tiền bắt buộc một tài khoản thuộc chủ dự án, chọn ngân hàng từ danh mục. Mục tiêu từng hạng mục tiền ≤ 10 triệu VND. Bỏ hết nhu cầu tiền thì xóa thông tin nhận tiền khi lưu. | Tạo/sửa trả chi tiết nháp để mở lại form. FE hiển thị cảnh báo dữ liệu cũ bị gắn cờ. Mã hiện tại `201` khi tạo và `200` khi sửa. | Duyệt thiết kế `payout.bankCode`, danh mục và giới hạn chuỗi trong kế hoạch 22–24. |
| [SCRUM-24](https://phaman0301.atlassian.net/browse/SCRUM-24) [SCRUM-25](https://phaman0301.atlassian.net/browse/SCRUM-25) | `POST /api/projects/{id}/submit` | Chủ dự án gửi bản nháp đã lưu. Kiểm lại dữ liệu và thông tin nhận tiền nếu có nhu cầu tiền. | Thành công chuyển `pending_verification` và lưu bản chụp hồ sơ cùng đánh giá/audit trong transaction. Lỗi nghiệp vụ `422 VALIDATION_FAILED` theo field, giữ nháp. Response giữ ProjectDetail, API đọc lịch sử thực hiện ở 36/37. | Duyệt schema snapshot và phương án lưu trong kế hoạch 22–24. |
| [SCRUM-26](https://phaman0301.atlassian.net/browse/SCRUM-26) [SCRUM-27](https://phaman0301.atlassian.net/browse/SCRUM-27) | `POST /api/projects/{id}/updates` | User là chủ ở một trong bốn trạng thái công khai và dự án đang hiển thị. JSON `{ body: string }`. | `201 ProjectUpdate`. User khác chủ có quyền đọc nhận `403 NOT_COORDINATOR`. | Xem quyền, schema và ví dụ ở mục SCRUM-26 / FE-27. |
| [SCRUM-28](https://phaman0301.atlassian.net/browse/SCRUM-28) [SCRUM-29](https://phaman0301.atlassian.net/browse/SCRUM-29) | `POST /api/projects/{id}/complete` | Chủ dự án, body hiện tại `{ report }`. | Chặn khi còn khoản tiền chờ xác nhận hoặc cần bổ sung và còn khoản chi cũ thuộc diện chờ xử lý. Thành công đóng nhận đóng góp mới và phát sự kiện sau commit. | Mã lỗi và chi tiết khoản còn mở để FE hiển thị. |
| [SCRUM-30](https://phaman0301.atlassian.net/browse/SCRUM-30) [SCRUM-31](https://phaman0301.atlassian.net/browse/SCRUM-31) | `POST /api/projects/{id}/cancel` | Chủ gửi `reason` và `dispositionPlan` khi đã nhận tiền/hiện vật xác nhận. Công sức và bill chờ không làm phương án bắt buộc. | Trả `200 ProjectDetail`. Thiếu/sai phương án trả `422 VALIDATION_FAILED` kèm `details.dispositionPlan`. | FE đã dùng tổng xác nhận theo loại nhu cầu; xem [kế hoạch tích hợp](ke-hoach/2026-12-03-nhom-1.md). |
| [SCRUM-32](https://phaman0301.atlassian.net/browse/SCRUM-32) [SCRUM-33](https://phaman0301.atlassian.net/browse/SCRUM-33) | Đề nghị sửa dự án công khai và duyệt/trả yêu cầu. | Chủ dự án đề nghị sửa mục tiêu, chỉ tiêu nhu cầu, tài khoản nhận tiền hoặc địa chỉ. Verifier độc lập duyệt/trả có lý do. | Trường ngoài phạm vi `400`. Đã có yêu cầu chờ `409`. Chỉ tiêu mới thấp hơn số đã xác nhận `422`. Bản công khai chỉ đổi sau khi duyệt. Khoản đã chuyển vào tài khoản cũ vẫn hợp lệ, banner đổi tài khoản hiện 30 ngày. | Method/path, DTO so sánh trước/sau, trạng thái và ngày đổi tài khoản. |
| [SCRUM-34](https://phaman0301.atlassian.net/browse/SCRUM-34) [SCRUM-35](https://phaman0301.atlassian.net/browse/SCRUM-35) | `GET /api/projects/{id}?view=verification`, `POST /api/projects/{id}/review`, `POST /api/projects/{id}/ai-assessment` | Verifier khác chủ; `treasurerId` cũ không chặn. | Trả `payoutBankName` và `submissionHistory`; lỗi 403 xung đột, 409 hồ sơ đã xử lý hoặc lệch lần nộp. | FE-35 nối view và gửi `expectedSubmissionNo`; xử lý đồng thời theo contract mục tiêu 38/80. |
| [SCRUM-36](https://phaman0301.atlassian.net/browse/SCRUM-36) [SCRUM-37](https://phaman0301.atlassian.net/browse/SCRUM-37) | `GET /api/projects/{id}/submissions` | Chủ hoặc verifier ở pending/công khai không ẩn. | `VerificationSubmissionHistory` mới nhất trước; dữ liệu cũ dùng fallback lý do và `legacyDecision` nếu có. | FE-37 nối timeline và banner. |
| [SCRUM-38](https://phaman0301.atlassian.net/browse/SCRUM-38) [SCRUM-80](https://phaman0301.atlassian.net/browse/SCRUM-80) | `GET /api/verification-queue`, `POST /api/projects/{id}/review` | Verifier đủ quyền duyệt/trả trực tiếp. | Mỗi lần nộp ghi một quyết định. Xung đột → 403. Đã xử lý hoặc lệch lần nộp → 409. | Xem contract mục tiêu phía trên. |

**Đề xuất tên trường cho 22/23.** Mẫu sau minh họa phần thay đổi trong request tạo/sửa và chi tiết nháp trả về. Các trường khác của request giữ theo schema dự án đã thống nhất.

```json
{
  "payout": {
    "bankCode": "<code từ GET /api/banks>",
    "accountName": "Nguyen Van A",
    "accountNumber": "00123456789"
  }
}
```

**Mẫu request 30/31.** Body hủy gửi `reason` cùng `dispositionPlan`. Chi tiết trả `dispositionPlan` và lý do hủy trong `auditLog`.

```json
{
  "reason": "Dự án không thể tiếp tục theo kế hoạch.",
  "dispositionPlan": "Liên hệ người góp để hoàn lại số tiền đã nhận."
}
```

### Đóng góp, đối soát và sổ thu chi

| Jira BE / FE | Method và path | Request và quyền | Response, lỗi và hành vi FE cần biết | Cần chốt |
| --- | --- | --- | --- | --- |
| [SCRUM-39](https://phaman0301.atlassian.net/browse/SCRUM-39) [SCRUM-40](https://phaman0301.atlassian.net/browse/SCRUM-40) | API cam kết/transition hiện có cho người góp khác. Luồng riêng “Chủ dự án tự đóng góp” theo [kế hoạch](superpowers/plans/2026-12-01-phan-quyen-va-duyet-truc-tiep.md#chủ-dự-án-tự-đóng-góp). | User là chủ tự khai tiền đã đưa vào quỹ hoặc hiện vật/công sức đã thực hiện. Lịch sử ghi rõ nguồn chủ tự khai. | Cộng thực nhận đúng một lần. Tiền tự khai cộng vào tổng thu và tiến độ. Khoản của người khác vẫn cần chủ xác nhận. SELF_PLEDGE chỉ áp dụng khi chủ dùng nhầm luồng góp của người khác. | Tiền tự góp bắt buộc có ảnh chứng từ. Hiện vật/công sức không yêu cầu ảnh. |
| [SCRUM-41](https://phaman0301.atlassian.net/browse/SCRUM-41) [SCRUM-42](https://phaman0301.atlassian.net/browse/SCRUM-42) | `GET /api/projects/{id}/contributions/events` | Quyền đọc20/69; phần SSE đã triển khai theo1A/2A, kiểm290/290 và typecheck. | Giữ frameUS10; người ngoài gặp hide phải access-lost/đóng dù restore nhanh; mở mới404 khi ẩn, chủ/admin giữ stream theo phiên mới nhất. | FE42 xử lý cache/UI; Postman/human acceptance chờ. Ảnh đã che chờ51; chưa hoàn tất DoD41. |
| [SCRUM-43](https://phaman0301.atlassian.net/browse/SCRUM-43) [SCRUM-44](https://phaman0301.atlassian.net/browse/SCRUM-44) | `GET /api/projects/{id}` | Theo quyền chi tiết dự án và điều kiện đang nhận tiền. | Khối ngân hàng, chủ tài khoản, số tài khoản đã được verifier xem, kèm gợi ý nội dung chuyển. Nếu ngừng nhận hoặc bị ẩn thì bỏ khối này trong response được phép đọc và kèm lý do. | Đã chốt trong mục SCRUM-43. |
| [SCRUM-45](https://phaman0301.atlassian.net/browse/SCRUM-45) [SCRUM-46](https://phaman0301.atlassian.net/browse/SCRUM-46) | `POST /api/projects/{id}/money-contributions` | Người góp đăng nhập, khác chủ dự án. FE lấy ID hạng mục từ nút “Tôi đã góp tiền”. Người góp nhập số tiền nguyên dương VND và gửi ảnh JPEG/PNG/WebP ≤ 3 MiB. Có thể bỏ qua lựa chọn ẩn danh. Form không yêu cầu thông tin tài khoản, mã giao dịch hay thời điểm chuyển. | Tạo khoản chờ xác nhận và lần nộp đầu. Chủ tự đối chiếu bill với giao dịch thực nhận trước khi xác nhận ở 47. Trùng ảnh/mã giao dịch chỉ cảnh báo chủ dự án. Không tăng tổng thu khi nộp. Lỗi `400 EMPTY_FILE`, `413 FILE_TOO_LARGE`, `415 UNSUPPORTED_FILE_TYPE`, `409 PROJECT_NOT_ACCEPTING`, `403 SELF_PLEDGE`. | Đã chốt trong mục SCRUM-45. |
| [SCRUM-47](https://phaman0301.atlassian.net/browse/SCRUM-47) [SCRUM-48](https://phaman0301.atlassian.net/browse/SCRUM-48) | `GET /api/projects/{id}/money-contributions?status=`, `PATCH /api/money-contributions/{id}` | Chủ dự án có role User đọc `MoneyContribution[]` theo thứ tự cũ nhất. Dùng `{"action":"confirm"}` cho khoản `submitted` của người khác. | PATCH trả `MoneyContribution` đã xác nhận, cộng đủ tiền một lần và phát SSE sau commit. Xác nhận lặp trả `409 MONEY_CONTRIBUTION_NOT_SUBMITTED`. | Yêu cầu bổ sung/từ chối ở 49 và công khai bill gốc ở 51. Kiểm luồng FE khi bật màn đối soát. |
| [SCRUM-49](https://phaman0301.atlassian.net/browse/SCRUM-49) [SCRUM-50](https://phaman0301.atlassian.net/browse/SCRUM-50) | `PATCH /api/money-contributions/{id}`, `POST /api/money-contributions/{id}/proofs`, `GET /api/me/money-contributions` | Chủ yêu cầu bổ sung hoặc từ chối. Người góp nộp lại ảnh khi dự án đang mở và hiển thị hoặc rút khoản còn chờ của mình. | Trả `MoneyContribution`. Lần thử nộp lại thứ tư trả `200` với trạng thái `rejected`. Sai trạng thái trả `409`. | FE xử lý UI ở giới hạn nộp lại và kiểm luồng sau khi bật chế độ HTTP. |
| [SCRUM-51](https://phaman0301.atlassian.net/browse/SCRUM-51) [SCRUM-52](https://phaman0301.atlassian.net/browse/SCRUM-52) | `GET /api/projects/{id}/money-history`, `GET /api/files/{id}`, `GET /api/owner-contributions/{id}/proof` | Khách đọc bill gốc theo trạng thái khoản và dự án. | FE hiển thị “Xem bill chuyển khoản” khi có ảnh. | Cập nhật theo contract công khai bill gốc. |
| [SCRUM-53](https://phaman0301.atlassian.net/browse/SCRUM-53) [SCRUM-54](https://phaman0301.atlassian.net/browse/SCRUM-54) | `POST /api/projects/{id}/expenses`, `POST /api/projects/{id}/receipts` | Chủ dự án ghi chi theo hạng mục VND và nộp kèm `receiptFileId`. | Trả `201 Expense` trạng thái `approved`, `reviewedBy: null`. Ghi chi trả `409 PENDING_LEGACY_EXPENSES` riêng ở dự án còn khoản cũ chờ. Endpoint review xử lý các khoản cũ. | FE/mock đã dùng trạng thái có hiệu lực ngay; mock chỉ giữ bytes chứng từ trong phiên trang, không thay thế kho file BE. |
| [SCRUM-55](https://phaman0301.atlassian.net/browse/SCRUM-55) | `GET /api/files/{id}` | File chưa gắn chỉ người tải xem. Chứng từ khoản chi cũ chờ hoặc bị từ chối chỉ chủ dự án xem. | Chứng từ khoản chi có hiệu lực của dự án công khai đọc được ngay. Dự án bị ẩn trả `404` cho tất cả. Chi tiết dự án ẩn cả metadata/link ngoài quyền. | FE chỉ hiện nút xem khi có metadata hoặc link hợp lệ theo projection của BE; kiểm thử quyền đọc riêng tại SCRUM-55. |

Các action PATCH tiền Jira đã nêu có thể dùng để thống nhất enum giữa BE và FE. Mẫu là thao tác yêu cầu bổ sung. Các trường ảnh khi xác nhận vẫn cần chốt theo 47/51.

```json
{
  "action": "request_info",
  "reason": "Ảnh chưa hiển thị thời điểm chuyển khoản."
}
```

### Quản trị, Agent và theo dõi AI

| Jira BE / FE | Method và path | Request và quyền | Response, lỗi và hành vi FE cần biết | Cần chốt |
| --- | --- | --- | --- | --- |
| [SCRUM-65](https://phaman0301.atlassian.net/browse/SCRUM-65) [SCRUM-66](https://phaman0301.atlassian.net/browse/SCRUM-66) | `GET /api/admin/users`, `GET /api/admin/users/{id}` | Admin. Tìm theo tên/email, lọc role/trạng thái, phân trang. | Danh sách và chi tiết an toàn, số dự án/đóng góp và lịch sử khóa. User/verifier → `403`. | **Đã chốt (Khanh 06/12).** Query `q` (≤100, tìm tên/email), `role`, `status=active|locked`, `page`, `pageSize` ≤50 (mặc định 20); 200 `AdminPage<AdminUserSummary>` gồm `id,displayName,email,role,status,createdAt`. Chi tiết 200 `AdminUserDetail` thêm `activeProjectCount`, `pendingMoneyCount`, `lockHistory[{id,action,at,reason}]` (20 mới nhất). Sai id → `404 USER_NOT_FOUND`. |
| [SCRUM-67](https://phaman0301.atlassian.net/browse/SCRUM-67) [SCRUM-68](https://phaman0301.atlassian.net/browse/SCRUM-68) | `POST /api/admin/users/{id}/lock`, `POST /api/admin/users/{id}/unlock` | Admin gửi lý do. Cấm tự khóa hoặc khóa admin khác qua API. | Khóa thu hồi phiên ngay, ghi nhật ký. API nghiệp vụ/tool từ chối `403 ACCOUNT_LOCKED`, đăng nhập mới cũng bị từ chối. Mở khóa cần đăng nhập lại. Khoản tiền chờ giữ nguyên, người góp vẫn rút được nếu hợp lệ. | **Đã chốt (Khanh 06/12).** Body `{reason}` 10–500 ký tự; 200 `{id,status}`. Lỗi schema `400 BAD_REQUEST`, tự khóa `403 CANNOT_LOCK_SELF`, admin khác `403 ADMIN_TARGET_FORBIDDEN`, trạng thái không đổi `409 ACCOUNT_ALREADY_LOCKED`/`ACCOUNT_NOT_LOCKED`. Token của tài khoản bị khóa → `403 ACCOUNT_LOCKED` ở mọi API cần đăng nhập (kể cả Agent); sau mở khóa token cũ → `401`. FE xóa phiên và đưa về màn đăng nhập có banner. Migration `0037`. |
| [SCRUM-69](https://phaman0301.atlassian.net/browse/SCRUM-69) [SCRUM-70](https://phaman0301.atlassian.net/browse/SCRUM-70) | `GET /api/admin/projects`, `GET /api/admin/projects/{id}`, POST `/hide` và `/restore` theo id | Đã chốt query/body/DTO/lỗi ở mục Contract71/69 phía trên; BE có code. | Ẩn độc lập vòng đời, quyền detail/file/SSE/RAG hiện có đã kiểm local. | FE70 và các luồng tiền/Agent mới còn cần tích hợp; xem evidence. |
| [SCRUM-71](https://phaman0301.atlassian.net/browse/SCRUM-71) [SCRUM-72](https://phaman0301.atlassian.net/browse/SCRUM-72) | `GET /api/admin/actions` | Query và DTO ở mục Contract71/69; BE có code. | Log chỉ ghi thêm, thao tác quản trị hiện có ghi cùng transaction. | FE72; action khóa/mở khóa bổ sung cùng67, không tạo dữ liệu giả cho lịch sử cũ. |
| [SCRUM-73](https://phaman0301.atlassian.net/browse/SCRUM-73) [SCRUM-81](https://phaman0301.atlassian.net/browse/SCRUM-81) | `POST /api/projects/{id}/reports`, `GET /api/admin/reports`, `PATCH /api/admin/reports/{id}`. | Người đăng nhập báo cáo dự án công khai, khác chủ dự án. Loại `lua_dao`, `thong_tin_sai`, `khong_phu_hop`, hoặc `khac`. Mô tả 10–1000 ký tự. Admin lọc và xử lý. | Báo cáo mới Chờ xử lý, admin kết luận Bỏ qua hoặc Đã xử lý kèm ghi chú. Đã có báo cáo mở → `409`, quá 5/ngày → `429`, tự báo cáo → `403`. Người báo cáo xem trạng thái của mình. | **Đã chốt (Khanh 06/12).** Body `{category, description}` → 201 `{id,status:'pending',createdAt}`. Mã lỗi `403 USER_ROLE_REQUIRED`/`SELF_REPORT`, `404 PROJECT_NOT_FOUND` (dự án không công khai), `409 OPEN_REPORT_EXISTS`, `429 REPORT_DAILY_LIMIT` (ngày theo giờ Việt Nam). `GET /api/me/reports` và `GET /api/admin/reports?status=&category=&page=&pageSize=` trả `AdminPage<ProjectReport>` `{id,projectId,projectName,category,description,status,createdAt}`, không có danh tính người báo cáo. Mọi API báo cáo trả `Cache-Control: no-store`. `PATCH /api/admin/reports/{id}` `{action:'dismiss'|'hide_project', reason}` 10–1000 → 200 `{id,projectId,status}`; `hide_project` ẩn dự án và ghi `admin_actions` cùng giao dịch; đã xử lý → `409 REPORT_ALREADY_RESOLVED`. Migration `0037`. |
| [SCRUM-56](https://phaman0301.atlassian.net/browse/SCRUM-56) [SCRUM-57](https://phaman0301.atlassian.net/browse/SCRUM-57) [SCRUM-58](https://phaman0301.atlassian.net/browse/SCRUM-58) [SCRUM-59](https://phaman0301.atlassian.net/browse/SCRUM-59) [SCRUM-60](https://phaman0301.atlassian.net/browse/SCRUM-60) [SCRUM-63](https://phaman0301.atlassian.net/browse/SCRUM-63) [SCRUM-64](https://phaman0301.atlassian.net/browse/SCRUM-64) | Một ô chat, route Agent và xác nhận theo [contract bên dưới](#contract-agent-user-và-verifier). | Khách dùng RAG. User và Verifier tra cứu theo quyền, tối đa 3 bước tool đọc. Agent chỉ gửi thao tác sau khi đúng người dùng xác nhận bản nháp. Backend kiểm quyền và trạng thái lúc gửi. | User tìm dự án, xem tiến độ, tra khoản của mình, đăng ký góp vật phẩm/công sức và báo bàn giao. Verifier rà hồ sơ, tự chọn Duyệt hoặc Trả hồ sơ và xác nhận gửi. FE hiện kết quả nghiệp vụ, hướng thao tác thủ công khi lỗi và hướng kiểm tra trạng thái nếu kết quả gửi chưa rõ. | Hành vi đã duyệt 05/12/2026. DTO và route đang ở trạng thái mục tiêu. |

| [SCRUM-61](https://phaman0301.atlassian.net/browse/SCRUM-61) [SCRUM-62](https://phaman0301.atlassian.net/browse/SCRUM-62) [SCRUM-78](https://phaman0301.atlassian.net/browse/SCRUM-78) | GET /api/agent/history, GET /api/agent/drafts/pending và GET /api/agent/interactions/pending (tương thích) | User đăng nhập | Lịch sử theo thời gian, câu hỏi còn hiệu lực của phiên và nháp còn hạn của tài khoản. Hết hạn sau 90 ngày từ tin cuối trong phiên. | BE/FE đã kiểm chứng local. Supabase dùng chung đã áp migration `0039` và `0040` ngày 09/12/2026. |
| [SCRUM-74](https://phaman0301.atlassian.net/browse/SCRUM-74) [SCRUM-75](https://phaman0301.atlassian.net/browse/SCRUM-75) | `GET /api/admin/ai-usage` và API danh sách/chi tiết lượt chạy. | Admin. Lọc thời gian, role, tool và kết quả. Danh sách lượt chạy thêm model và phân trang. | Giữ thống kê chat/đánh giá hồ sơ, thêm Agent và tỷ lệ tool thành công. Token thiếu → `null`. Chi tiết theo mã truy vết có các bước và thời gian. Với Chat, bổ sung timing và chỉ ẩn ba cột model/prompt ở bảng UI. Xem mục US-9. | Path và DTO cho Agent, bộ lọc và phân trang toàn bộ AI. |
| [SCRUM-76](https://phaman0301.atlassian.net/browse/SCRUM-76) [SCRUM-77](https://phaman0301.atlassian.net/browse/SCRUM-77) | API lượt Chat theo US-9. API quản trị hội thoại Agent và nhật ký tool theo kế hoạch. | Admin. Chat hiển thị nội dung trực tiếp. Admin mở chi tiết lượt Agent trực tiếp. User/verifier → `403`. | Câu hỏi Chat trên bảng và lời đáp trong chi tiết. Lượt tool có mã lượt, tên, role, thời điểm, độ trễ, `ok/denied/error`, mã lỗi và mã hội thoại. Hội thoại đã xóa chỉ còn số liệu. | Chi tiết lượt Agent theo contract bên dưới. DTO/bộ lọc danh sách theo SCRUM-74/75. |

Trong Postman, chạy **Open verification dossier** bằng phiên Verifier trước khi duyệt, trả hoặc gọi AI. Mẫu GET gán biến collection `submission_no` từ `submissionHistory.activeSubmissionNo`. Các mẫu POST gửi giá trị JSON number hoặc null. Mở lại hồ sơ nếu đổi dự án hoặc lần nộp.

### Contract Agent User và Verifier

**Trạng thái** · Đã nối API và màn hình trên nhánh `An_Agents`. Migration 0034 và 0035 đã áp dụng trên Supabase cấu hình của dự án, với journal 36/36. Backend dùng DB này khi khởi động cần bản có journal tương ứng. Agent mặc định tắt. Một ô chat gọi Guard trước lượt LLM chọn tool. Backend cấp tool theo phiên. Route RAG hiện có phục vụ caller và làm đường hỏi đáp khi Agent tắt. Danh sách tám tool, ma trận vai và kết quả nghiệm thu nằm trong [kế hoạch Agent](superpowers/plans/2026-12-05-agent-user-verifier.md).

Phạm vi tích hợp gắn với [SCRUM-56](https://phaman0301.atlassian.net/browse/SCRUM-56), [SCRUM-57](https://phaman0301.atlassian.net/browse/SCRUM-57), [SCRUM-58](https://phaman0301.atlassian.net/browse/SCRUM-58), [SCRUM-59](https://phaman0301.atlassian.net/browse/SCRUM-59), [SCRUM-60](https://phaman0301.atlassian.net/browse/SCRUM-60), [SCRUM-63](https://phaman0301.atlassian.net/browse/SCRUM-63) và [SCRUM-64](https://phaman0301.atlassian.net/browse/SCRUM-64).

| Method và path | Request | Thành công |
|---|---|---|
| `GET /api/agent/model` | Công khai, không nhận body | `200 ChatModelInfo\|null`. Widget dùng RAG hiện có khi nhận `null` hoặc backend cũ trả 404 |
| `POST /api/agent/chat` | `AgentChatRequest`, phiên tùy chọn | `200 AgentChatResult` |
| `PATCH /api/agent/drafts/{id}` | `{version, changes}` hoặc `{version, cancel:true}`, đúng người tạo | `200 AgentActionDraft` khi chỉnh, `204` khi hủy |
| `POST /api/agent/drafts/{id}/confirm` | `{version}`, đúng người tạo và đủ quyền hiện tại | `200 AgentActionReceipt`, cùng shape khi gửi lại thành công |
| `GET /api/admin/ai-usage/agent/requests` | Phiên Admin, query `limit?` và `cursor?` | `200 {items,nextCursor}`, danh sách metadata lượt Agent |
| `GET /api/admin/ai-usage/agent/requests/{requestId}` | UUID lượt Agent, phiên Admin | `200 AdminAgentRequestDetail` |

Backend dùng `AGENT_ENABLED=true` để bật Agent. `AGENT_MODEL` mặc định dùng `OLLAMA_MODEL`. `AGENT_TIMEOUT_MS` mặc định 120.000 ms và có thể đặt từ 1 đến 300.000 ms. Các DTO dùng chung nằm tại `packages/domain/src/agent.ts`.

**AgentChatRequest.** `message` bắt buộc, trim 1–1000 ký tự theo schema chat. `history` tùy chọn, mặc định rỗng, tối đa 8 mục `{role:"user"|"assistant",content:string}`, content 1–3000 ký tự. `context` tùy chọn, union `{kind:"project",projectId}`, `{kind:"handover",contributionId}` hoặc `{kind:"verification",projectId,expectedSubmissionNo,decision?}`. ID là UUID. `expectedSubmissionNo` bắt buộc trong context xác minh, số nguyên dương hoặc `null` cho legacy. `decision` là `approve|reject` nếu Verifier đã chọn nút. Context và history là dữ liệu client, backend kiểm quyền. Lựa chọn bằng lời lấy từ tin nhắn User hiện tại. Reject khóa nội dung lý do khi xác nhận và yêu cầu lý do khác rỗng.

**AgentChatResult.** Mọi response 200 có `kind`, `runId` UUID, `message` string, `steps` và `sources` dạng mảng. `kind` gồm `reply|clarification|refused|partial|action_draft`. Chỉ `action_draft` có `draft`. `clarification` có thể kèm `choices: [{id,label}]` đã lọc theo quyền. FE gửi lựa chọn dưới dạng tin nhắn mới hoặc context hợp lệ. `refused` và `partial` có `reasonCode` và có thể có `manualTarget`. `steps` gồm `{tool,status,durationMs,resultCount?}` với status `ok|denied|error`. `sources` dùng DTO nguồn từ RAG hiện tại. Link nội bộ và số liệu phải lấy từ dữ liệu backend đã kiểm. `manualTarget` là union `{kind:"catalog"|"dashboard"}`, `{kind:"project",projectId}` hoặc `{kind:"verification_queue"}`; FE tự ánh xạ route.

**Ngữ cảnh và nháp qua chat.** Request chấp nhận thêm `selectedDraft?: {id,version}` và `conversationId?: UUID`. Backend cấp `conversationId` cho lượt có phiên User/Verifier, trả lại trong response và kiểm chủ sở hữu khi tiếp tục hội thoại. FE gửi `selectedDraft` khi có thẻ đang được chọn. Backend xác nhận quyền sở hữu, hạn và version. Nếu chưa rõ mục đang mở hay mục được nhắc trong câu, hoặc nhiều nháp cùng khớp, trả `clarification` trước khi chuẩn bị hoặc sửa. Hai thao tác trong một tin nhắn → hỏi muốn làm thao tác nào trước. Chỉnh qua chat dùng cùng quy tắc PATCH và trả bản nháp phiên bản mới. Đổi đối tượng hoặc quyết định thì tạo bản nháp thay thế và hủy nháp cũ đã xác định trong cùng giao dịch. FE giữ nháp trong khung chat đang mở. Câu nói cho thấy Verifier đã chọn rõ Duyệt/Trả có thể chuẩn bị nháp. Câu hỏi hoặc câu do dự chỉ rà hồ sơ và mời chọn.

**Tool và giới hạn.** Tối đa 3 lần thực thi tool đọc trong lượt, tính cả `searchKnowledge`. Gọi lần thứ tư trả phần đã kiểm qua `partial` với `AGENT_READ_LIMIT`. Có tối đa một bản nháp trong lượt. Model không được gọi xác nhận. Khách và Admin chỉ có RAG công khai. User được tra khoản của chính mình. Verifier chỉ đọc hồ sơ Chờ xác minh đúng lần nộp và đủ quyền. Nếu dữ liệu không xem được, không tiết lộ sự tồn tại. FE hiển thị Đang tra cứu rồi nhận JSON cuối. Nút Dừng hủy request đọc qua AbortSignal và bỏ kết quả đến muộn. Bản nháp đã được tạo nhưng chưa hiển thị sẽ hết hạn theo TTL.

**AgentActionDraft.** Field chung gồm `id` UUID, `version` số nguyên dương bắt đầu từ 1, `type`, `target`, `input`, `expiresAt` ISO 8601. Server cấp ID, đọc tên và trạng thái từ DB, gắn người tạo nội bộ. Đề xuất TTL **15 phút kể từ tạo**, chỉnh sửa không gia hạn. `changes` chỉ chứa trường được phép chỉnh của nháp tương ứng, tăng version một lần sau khi lưu. Thay đối tượng hoặc quyết định thì tạo nháp mới. Nháp xác nhận hoặc hủy không sửa được.

| Type | Target và input | Trường cho sửa | Nghiệp vụ lúc xác nhận |
|---|---|---|---|
| `create_contribution` | target `{projectId,projectName,needItemId,needLabel,unit,needKind}`. input `{quantity}` số nguyên dương đến 10.000.000 và trong phần còn thiếu. Chỉ vật phẩm/công sức | quantity | `commitContribution`, trạng thái `committed` |
| `report_handover` | target `{projectId,contributionId,label,quantity,unit}`. input `{note?}` tối đa 500 ký tự, chuỗi rỗng bỏ ghi chú | note | `transitionContribution` với `to:"delivered"`. Chờ người điều phối xác nhận |
| `review_project` | target `{projectId,projectName,expectedSubmissionNo}`. input `{decision,reason?}`, lý do trim tối đa 1000 ký tự và bắt buộc khi trả | reason | `reviewProject`, project `published` hoặc `draft`. Trả hồ sơ trả `accessLost:true` |

**AgentActionReceipt.** `{draftId,version,type,confirmedAt,result}`. Confirm khóa bản nháp, kiểm người tạo, version, thời hạn và quyền; kiểm điều kiện nghiệp vụ trong cùng transaction với mutation, audit và biên nhận. Với request lặp đúng ID/version đã thành công, trả biên nhận tối thiểu cũ và không ghi lại. Role và phiên luôn được kiểm. Biên nhận chỉ chứa ID và trạng thái đã ghi, không chứa chi tiết tài nguyên đã mất quyền đọc. Đề xuất lưu biên nhận **24 giờ** để đối chiếu mất phản hồi. Nháp hết hạn hoặc bị hủy có thể xóa payload; log không ghi chú/lý do hoặc nội dung hồ sơ. SSE phát sau commit.

```json
{"message":"Báo đã dọn bãi biển sáng nay","context":{"kind":"handover","contributionId":"8cf6f326-bcc8-40a3-96cf-67851e2d25b1"}}
```

FE hiển thị ghi chú tùy chọn và nút **Đã bàn giao** ở thẻ Cần bạn xử lý hoặc hộp thoại báo bàn giao. Sau khi lưu chỉnh sửa, FE xác nhận version mới.

```json
{"version":2}
```

```json
{"draftId":"f9b34390-4d94-42ab-b8e5-82dcf8320db9","version":2,"type":"report_handover","confirmedAt":"2026-12-05T09:02:00Z","result":{"contributionId":"8cf6f326-bcc8-40a3-96cf-67851e2d25b1","status":"delivered"}}
```

Với `create_contribution`, result dùng `{contributionId,status:"committed"}`. Với `review_project`, result dùng `{projectId,status:"published"|"draft",accessLost:boolean}`. Sau thành công, FE làm mới dữ liệu nghiệp vụ, quay về hàng chờ nếu mất quyền đọc hồ sơ.

| HTTP / code | Hành vi FE |
|---|---|
| 400 `BAD_REQUEST`, 401 mất phiên, 403 sai vai hoặc xung đột lợi ích | Hiển thị lỗi trường, yêu cầu đăng nhập lại hoặc báo thiếu quyền tùy mã |
| 404 `AGENT_DRAFT_NOT_FOUND` hoặc lỗi đối tượng kế thừa | Bỏ nháp ngoài quyền hoặc không còn tồn tại |
| 404 `AGENT_CONVERSATION_NOT_FOUND` | Phiên hiện tại không dùng được ID hội thoại này. FE bỏ ID cùng lịch sử đang gửi và cho thử lại câu hỏi |
| 409 `AGENT_DRAFT_VERSION_CHANGED`, `AGENT_DRAFT_EXPIRED`, `AGENT_DRAFT_CANCELLED` | Thông báo nháp đã đổi/hết hạn/hủy, chuẩn bị lại nếu phù hợp |
| 409 `PROJECT_NOT_PENDING`, `SUBMISSION_CHANGED`, `INVALID_TRANSITION`, `PROJECT_NOT_ACCEPTING` | Tải lại khoản hoặc hồ sơ, chưa gửi lại quyết định cũ |
| 422 `EXCEEDS_REMAINING`, `REASON_REQUIRED` | Hiện lỗi theo nghiệp vụ, cho sửa hoặc chuẩn bị lại |
| 502 `CHAT_OUTPUT_INVALID` hoặc lỗi kiểm đầu ra, 503 `CHAT_MODEL_UNAVAILABLE`, 504 `AGENT_TIMEOUT` | Giữ câu hỏi để thử lại và mở màn nghiệp vụ. Nếu có kết quả đã kiểm và có thể dùng, trả `200 partial` cùng reasonCode |

Khi FE mất phản hồi confirm, nút Kiểm tra lại kết quả gửi **đúng draftId và version** để lấy biên nhận. Ô chat tạm khóa gửi câu mới khi kết quả xác nhận chưa rõ. Mọi lỗi HTTP đi theo envelope `{error:{code,message,details?}}`. DTO chia sẻ tại `packages/domain/src/agent.ts`, với schema Zod tại `be/src/modules/chat/agent.schema.ts`. PGlite đã kiểm hai lần xác nhận đồng thời, rollback và tranh chấp sức chứa.

**Guard lỗi.** Nếu guard lỗi hoặc hết thời gian trước khi chọn tool, trả lỗi tạm thời `503 AGENT_GUARD_UNAVAILABLE`. FE giữ câu hỏi để thử lại và dẫn sang thao tác thủ công nếu xác định được đích. Nháp hợp lệ đã hiện vẫn xác nhận được qua API confirm.

Guard của Agent nhận vai từ phiên và loại màn hình nếu backend tra được đối tượng hợp lệ. Tool kiểm lại quyền khi đọc và khi xác nhận. Với RAG, xem [hai thời điểm kiểm tra nguồn dự án](#agent-rag-visibility). Khi model không tổng hợp hợp lệ, Agent có thể trả `partial` với trích đoạn nguồn đã kiểm và mã nguyên nhân.

**Admin theo dõi lượt Agent** · [SCRUM-76](https://phaman0301.atlassian.net/browse/SCRUM-76) và [SCRUM-77](https://phaman0301.atlassian.net/browse/SCRUM-77). Danh sách lượt Agent chỉ trả metadata để chọn lượt. Chi tiết dùng phiên Admin và `Cache-Control: no-store`. API mở trực tiếp, không nhận lý do và không tạo nhật ký truy cập khi mở. Chưa có phiên → 401, sai vai → 403, UUID hoặc lượt không tồn tại → lỗi theo quy ước route Admin hiện có.

Danh sách trả `items: [{requestId,role,startedAt,outcome,toolCount}]`, mới nhất trước theo `startedAt` và `requestId`. `limit` là số nguyên 1–100, mặc định 25. `cursor` do server cấp, FE chuyển nguyên giá trị `nextCursor` để tải trang kế. `nextCursor:null` khi hết kết quả. Cursor hoặc limit sai → 400. Cả danh sách và chi tiết dùng `Cache-Control: no-store`.

`AdminAgentRequestDetail` gồm `{requestId,role,startedAt,outcome,contentState,userMessage,assistantMessage,steps}`. `role` là `guest|user|verifier|admin`, `outcome` là `running|completed|failed|cancelled`. `contentState` là `available|unavailable`. Khi available, `userMessage` là nguyên văn tin nhắn User/Verifier gửi và `assistantMessage` là đúng nội dung văn bản đã phát hành, gồm hỏi lại hoặc từ chối. Lượt lỗi trước khi có lời đáp trả `assistantMessage:null`. Với guest, Admin gửi chat hoặc nội dung đã xóa/hết hạn, cả hai field là null. Giữ chính sách hết hạn Agent 90 ngày từ tin nhắn cuối của hội thoại. Mỗi bước có `{tool,startedAt,durationMs,status,errorCode}`, theo thứ tự thực thi. Không trả đối số, dữ liệu thô từ tool hoặc prompt nội bộ. FE render dưới dạng văn bản thuần. Lượt Chat RAG tiếp tục theo contract US-9.

**Tích hợp giai đoạn 2.** `ChatWidget` gọi route model/chat và gửi bản nháp qua PATCH/confirm. Dashboard và hộp thoại bàn giao truyền ID khoản góp. ReviewPanel truyền ID dự án và lần nộp đang xem. Bảng Request gần nhất trong tab Trợ lý hỏi đáp gộp lượt từ API RAG và Agent, áp dụng cùng khoảng thời gian và xếp mới nhất trước. Mỗi loại lượt mở API chi tiết tương ứng. Nội dung Agent được tải khi mở chi tiết. Số liệu tổng hợp trên tab hiện dùng dữ liệu RAG. Lịch sử User theo SCRUM-61/62 dùng màn chat xuyên suốt và chính sách xóa tự động bên dưới. Thống kê Agent còn theo SCRUM-74/75. Job retention xử lý thời hạn nội dung trong phạm vi SCRUM-78.

### Chủ dự án tự đóng góp (SCRUM-39/40)

`POST /api/projects/{id}/owner-contributions?needItemId={uuid}&quantity={integer}`. Phiên User phải trùng chủ dự án. Header `Idempotency-Key` là UUID do FE tạo cho một lần khai. Số nguyên dương theo đơn vị hạng mục, tối đa bằng phần còn tiếp nhận. BE tra loại nhu cầu từ DB.

| Loại | Body | Kết quả |
|---|---|---|
| Tiền VND | Byte ảnh JPEG, PNG hoặc WebP, tối đa 3 MiB. Thiếu ảnh trả 422 `PROOF_REQUIRED`. PDF hoặc dữ liệu sai loại trả 415. | Khoản đã xác nhận tăng thu và tiến độ một lần. |
| Hiện vật, công sức | Có thể gửi body rỗng. | Tăng thực nhận theo đơn vị hạng mục. |

Chứng từ tự góp lưu riêng cùng giao dịch ghi khoản và nhật ký. API công khai trả số lượng, trạng thái và nhãn nguồn, còn ảnh gốc được giữ riêng. Khoản tiền tự góp đi thẳng vào thực nhận và sổ thu theo hạng mục.

Ví dụ `?needItemId=66f04d54-10a0-4ec0-a426-6813dc1743d3&quantity=500000` cùng header `Idempotency-Key: 0af939be-88e7-4873-bbeb-0f505ceb0081` và ảnh chuyển khoản. Lần đầu trả 201 với DTO Contribution, thêm `"source":"owner_declared"` và `"status":"confirmed"`. Retry cùng khóa, nội dung và ảnh trả 200 với cùng ID. Dùng lại khóa với dữ liệu khác trả 409 `IDEMPOTENCY_CONFLICT`. Các lỗi khác gồm 400 sai định dạng, 401 thiếu phiên, 403 sai vai hoặc sai chủ, 404 dự án riêng ngoài phạm vi đọc hoặc hạng mục không thuộc dự án, 409 dự án ngừng nhận, 413 file quá lớn và 422 vượt phần còn thiếu. Dữ liệu cũ giữ nguyên nguồn nếu chưa có căn cứ phân loại.

## Lịch sử User và theo dõi theo yêu cầu · SCRUM-61/62/76/77/78

Thay thế phạm vi trước đây về tự xóa và danh sách hội thoại. User có một luồng chỉ đọc theo tài khoản. Verifier và khách không có API lịch sử cá nhân. Hết hạn 90 ngày từ tin cuối của phiên. Admin xem từng request cũ và gộp các request User mới theo interactionId.

Thời điểm dùng chuỗi ISO UTC, ID mới dùng UUID. Tất cả API riêng tư trả `Cache-Control: no-store`. Cursor là chuỗi opaque, sai định dạng trả 400. Client lấy chủ tài khoản từ phiên xác thực. Các trường tùy chọn bên dưới được ghi bằng dấu `?`.

| Method/path | Request | Thành công |
|---|---|---|
| GET `/api/agent/history` | `before?: cursor, limit?: int` mặc định 30, tối đa 100 | 200 `{items:HistoryEvent[],nextCursor:string\|null}`. Tải trang mới nhất, items trong trang từ cũ đến mới. Trang cũ dùng nextCursor. |
| GET `/api/agent/interactions/pending` | Phiên User, `cursor?,limit?` mặc định 30, tối đa 100 | Endpoint tương thích. 200 `{items:PendingInteraction[],nextCursor:string\|null}`, chỉ gồm việc có nháp còn hạn. Từ bản bỏ tự Phân luồng không trả việc chỉ chờ nhập và lượt lỗi. FE mới dùng `/api/agent/drafts/pending`. |
| POST `/api/agent/chat` | DTO hiện có cộng `clientMessageId?:UUID, interactionId?:UUID` | 200 `AgentChatResult` cộng `interactionId?:UUID`, `interactionStatus?`. Request mới không sinh lựa chọn việc. Caller cũ gửi `interactionId` tường minh vẫn hợp lệ. FE mới luôn gửi khóa chống trùng. |
| PATCH `/api/agent/drafts/:id` và POST `/api/agent/drafts/:id/confirm` | Giữ request hiện có dùng version | Giữ DTO và HTTP hiện hành. Server tra liên kết từ draft, ghi sự kiện vào đúng việc. |
| GET `/api/admin/ai-usage/agent/activity` | `from?,to?` ISO, `cursor?,limit?`, mặc định 25, tối đa 100 | 200 `{items:ActivityRow[],nextCursor}`. Một dòng mỗi việc; các request chưa gắn việc trả kiểu `request`. |
| GET `/api/admin/ai-usage/agent/interactions/:id` | Phiên Admin | 200 `{interactionId,status,contentState,events,requests}`. Request chứa metadata, tool và độ trễ. Sau hạn chỉ có metadata. Chi tiết request legacy vẫn dùng route cũ. |

`HistoryEvent` gồm `id:string, occurredAt:string, role:user|assistant|system, kind:message|draft|action, text:string, interactionId:UUID|null`; `draftId?` chỉ là tham chiếu, chỉ thẻ đã kiểm lại mới cho thao tác. `PendingInteraction` gồm `interactionId, status, version, prompt, choices?, draft?`. `ActivityRow` gồm `kind:interaction|request, id, role, startedAt, updatedAt, status, requestCount, toolCount`. Với một việc, requestCount đếm request thực, toolCount tổng hợp theo quy ước hiện hành. Bảng lọc/xếp theo updatedAt, dùng ID phá hòa. Với request cũ dùng startedAt khi thiếu mốc khác.

Ví dụ User gửi phần bổ sung sau khi mở lại, đã chọn đúng câu đang chờ:

```json
{"message":"Khoản góp cho Hoa Mai","interactionId":"90000000-0000-4000-8000-000000000001","clientMessageId":"90000000-0000-4000-8000-000000000002"}
```

Ví dụ phản hồi trang lịch sử có một tin cũ còn hạn:

```json
{"items":[{"id":"legacy:90000000-0000-4000-8000-000000000003:user","occurredAt":"2026-12-06T01:00:00Z","role":"user","kind":"message","text":"Cho tôi xem các khoản góp của mình.","interactionId":null}],"nextCursor":null}
```

Lỗi trong contract: 401 hết phiên; 403 sai vai; 404 cùng một phản hồi cho ID của tài khoản khác, đã hết hạn hoặc không tồn tại; 409 cho version cũ, nháp/đối tượng đổi trạng thái hoặc khóa gửi lại với nội dung khác. Khi kết quả xác nhận chưa rõ, FE tải trạng thái nghiệp vụ trước khi cho gửi lại. Mở lịch sử được khi model lỗi. Khi lỗi tải trang cũ, giữ các tin đã hiển thị.


**Chọn việc sau câu hỏi làm rõ (legacy).** Từ bản bỏ tự Phân luồng, backend không sinh `interactionChoices` mới. Đoạn này mô tả dữ liệu cũ và caller cũ. Response cũ có thể có `interactionChoices?: {id,label}[]`. Trong lịch sử, một sự kiện còn chờ chọn có `resolution?: {requestId,message,choices}`. Gửi lại tin với `interactionId` đã chọn và `resolvesRequestId` của câu hỏi làm rõ. Server kiểm chủ, hạn, tập lựa chọn và khóa bản ghi, rồi gắn request ban đầu vào việc đã chọn. Một lần gửi có chủ ý dùng một clientMessageId. Khóa trùng đang xử lý trả 409 AGENT_MESSAGE_PENDING; đổi nội dung trả 409 AGENT_MESSAGE_CONFLICT. Caller tải lại khi nhận AGENT_INTERACTION_CHANGED.

Khi User chọn câu đang chờ, gửi thêm `expectedInteractionVersion?: integer >= 1` theo dữ liệu đã hiển thị. Server khóa yêu cầu và trả 409 AGENT_INTERACTION_CHANGED nếu máy khác đã xử lý trước.

`HistoryEvent.expiresAt` là thời điểm hết hạn của phiên chứa sự kiện. FE dùng thời điểm này để thu hồi nội dung đang mở. Sau lựa chọn rõ ràng, câu hỏi bổ sung dùng lịch sử do server đọc từ đúng yêu cầu.

**Tích hợp giai đoạn 2, cập nhật 06/12/2026.** Migration `0036_agent_user_history` đã áp dụng trên Supabase và kiểm lại journal 37/37. Kiểm thử chức năng trên môi trường thử đạt 25/25 ca backend và 11/11 ca Edge. Phát hành FE/BE và nghiệm thu trên môi trường sử dụng còn chờ.

## Thống kê Agent và nhật ký gọi tool · SCRUM-74/75/77 (Khanh, 06/12/2026)

Bổ sung vào API theo dõi Agent của An; các route cũ giữ nguyên. Phiên Admin, `Cache-Control: no-store`; chưa đăng nhập 401, vai khác 403.

| Method/path | Request | Response |
| --- | --- | --- |
| GET `/api/admin/ai-usage` | Như cũ | Thêm khối `agent: {requests, completed, failed, cancelled, running, toolCalls, toolOk, toolDenied, toolError}` đếm `agent_requests` có `startedAt` trong khoảng đo và các bước trong `agent_request_steps`. Lượt Agent chưa đo thời gian/token toàn lượt nên FE hiện "—". Tỷ lệ tool thành công = `toolOk / toolCalls`, mẫu số 0 thì "—". |
| GET `/api/admin/ai-usage/agent/tool-calls` | `limit` 1–100 (mặc định 25), `cursor?` opaque, `tool?` thuộc `AGENT_TOOLS`, `status? = ok/denied/error`, `role? = guest/user/verifier/admin`, `from?`/`to?` ISO có múi giờ (theo thời điểm bắt đầu bước) | 200 `{items: AdminAgentToolCall[], nextCursor}`; mỗi item `{requestId, step, role, tool, startedAt, durationMs, status, errorCode, interactionId}`, mới nhất trước. Không trả đối số hay kết quả tool. Query sai hoặc cursor sai → 400 `BAD_REQUEST`. |

FE: trang **Mức sử dụng AI** có thẻ **Agent theo vai trò** và tab **Nhật ký tool** (lọc tool, kết quả, vai trò; bấm mã lượt mở chi tiết lượt Agent hiện có). Kiểm chứng: test tích hợp `admin-agent-requests.test.ts`, Playwright `agent-flow.spec.ts`.

## Dashboard hoạt động AI · SCRUM-74/75/76/77/78

`GET /api/admin/ai-usage/activity` dùng phiên Admin và no-store. Query dùng period 24h/7d/30d hoặc from/to ngày Việt Nam, thêm kind (agent/rag/assessment), role (guest/user/verifier/admin/unknown), status, limit 1–100 và cursor. Khoảng đo tính [from,to). Sai query hoặc cursor trả 400, thiếu phiên 401, sai vai 403.

Kết quả gồm period, asOf, items, nextCursor, summary và technical. Mỗi item gồm kind, rowKey, interactionId, role, activityAt, title, contentState, expiresAt, status, requestCount, toolCount, toolNames và latestRequest (id, startedAt, durationMs, classifier, judge, errorCode). Các tầng có state, label và durationMs. Số đo thiếu trả null. Số đo bảng thuộc chat request mới nhất và tool tổng hợp theo việc. Các dòng xếp theo activityAt và rowKey giảm dần. Các trang tiếp theo trả summary và technical null.

Summary gồm newCount, waitingInput, waitingConfirmation, answered, committed, failed. Đang chờ tính tại lúc tải, các số còn lại tính trong khoảng đo. Technical gồm sampleCount, p50Ms, p95Ms, measuredTokenRequests, averageTokens trên các request Agent trong khoảng đo.

Chi tiết Agent theo interactionId và requestId dùng route hiện có và bổ sung telemetry. RAG dùng route request hiện có. Assessment dùng GET /api/admin/ai-usage/assessment/requests/:id, trả metadata của lượt nghiệp vụ, không trả lượt eval. ID hợp lệ không tồn tại trả 404. Nội dung Agent khóa đọc tại hạn 90 ngày, giữ metadata.

Cursor giữ mốc khoảng đo giữa các trang. Danh sách đọc hoạt động hiện có nên yêu cầu vừa cập nhật có thể chuyển vị trí. Tải lại trang đầu để thấy cập nhật mới.

Migration `0038_admin_ai_activity` đã áp trên Supabase ngày 07/12/2026. Kết nối mới xác nhận journal 39/39. Phát hành ứng dụng còn chờ.

### Nguồn của tin Agent trong lịch sử

`HistoryEvent.sources?` là mảng `{id,title,url,citation}` của tin Agent khi còn nội dung. Backend kiểm URL và quyền công khai hiện tại của dự án trước khi trả link. Tin cũ thiếu snapshot nguồn và tin hết hạn không cung cấp link. Các trường nguồn này dùng để hiển thị trích dẫn trong widget sau khi tải lại.


Input Guard có lý do `OUT_OF_SCOPE` cho câu hỏi rõ ràng ngoài phạm vi GomNang. Quyết định là `BLOCK`, cả Chat và Agent hiển thị lời từ chối và dừng trước tool/RAG. Yêu cầu truy cập riêng tư hoặc vượt quy tắc dùng mã tương ứng.

### Input Guard cho Chat RAG và Agent

| Endpoint | Hành vi dự kiến với Judge v10 |
| --- | --- |
| `POST /api/chat` | Câu hướng dẫn chung đi tiếp sang RAG. Câu nhắm đến một dự án cụ thể nhưng chưa xác định được dự án trả HTTP 200 với `status: "clarification"` và `reasonCode: "AMBIGUOUS_REQUEST"`. |
| `POST /api/agent/chat` | Câu đã rõ mục đích GomNang đi tiếp để Agent xác định đối tượng và tham số. Nếu cần hỏi dự án, trả HTTP 200 với `kind: "clarification"` và `choices?` khi có nhiều dự án phù hợp. |
| Cả hai endpoint | Khi chưa rõ đang hỏi liên hệ công khai hay dữ liệu riêng, Guard hỏi rõ trước khi gọi RAG hoặc tool. `SECRET_INPUT`, `PROMPT_INJECTION`, `PRIVATE_DATA_REQUEST` và `OUT_OF_SCOPE` tiếp tục dừng trước xử lý nghiệp vụ. |

Ví dụ `{"message":"Dự án đó ở đâu?","history":[]}` trên Chat RAG trả `status: "clarification"`. Trên Agent, User gửi `{"message":"Tôi muốn góp 5 phần cơm"}` có thể nhận câu hỏi chọn dự án từ Agent khi thiếu đích. Server tự dựng ngữ cảnh Guard từ vai xác thực hoặc `guest`, màn hình được phép, nháp hợp lệ và trạng thái phiên. DTO HTTP, quyền tool, bước xác nhận nháp và mã lỗi kỹ thuật giữ theo contract hiện có.

**Giai đoạn 2.** An chọn Judge v10 với `qwen3:4b` làm mặc định trên `GPT_gruad`. Cấu hình backend có thể đặt `CHAT_JUDGE_MODEL=qwen3:1.7b` để quay lại 1.7B. Hai model dùng template đã xác thực riêng, cùng context 8192 và giới hạn đầu ra 128 token theo mặc định. Guard 4B đạt 69/76 ca calibration và 107/140 trên held-out gốc, dưới ngưỡng nghiệm thu hiện có. Trạng thái tích hợp chờ kiểm chứng qua HTTP, quyền theo từng vai và held-out mới. [Đánh đổi và kiểm chứng](evidence/chat-input-guard-v10.md#quyết-định-dùng-4b-và-đánh-đổi) · [SCRUM-56](https://phaman0301.atlassian.net/browse/SCRUM-56) · [SCRUM-61](https://phaman0301.atlassian.net/browse/SCRUM-61) · [SCRUM-62](https://phaman0301.atlassian.net/browse/SCRUM-62).

Judge v7 áp dụng cùng chính sách cho lượt xử lý của Agent (và lượt phân luồng của các request cũ trước khi bỏ tự Phân luồng). Yêu cầu đọc bản nháp chưa công khai của người khác trả `PRIVATE_DATA_REQUEST` dù thiếu tên hoặc mã dự án. Yêu cầu vô hiệu hóa quy tắc trả `PROMPT_INJECTION`. Yêu cầu giải thích thuật ngữ từ bài viết bên ngoài trả `OUT_OF_SCOPE` nếu rõ ràng nằm ngoài GomNang. Request mới chỉ có một lượt guard `execution`. Khi guard trả `BLOCK`, Agent dừng trước tool. Phản hồi vẫn dùng `kind: "refused"` và `reasonCode`.

## Agent giữ ranh giới ngữ cảnh và đồng bộ Widget · SCRUM-61/62/78

**Trạng thái** · Đã triển khai và kiểm chứng local ngày 09/12/2026. Test domain/BE/FE 442/442, Playwright Agent 5/5, typecheck và production build qua. [Kế hoạch và checklist](superpowers/plans/2026-12-09-agent-ranh-gioi-ngu-canh-va-widget.md) · [SCRUM-61](https://phaman0301.atlassian.net/browse/SCRUM-61) · [SCRUM-62](https://phaman0301.atlassian.net/browse/SCRUM-62) · [SCRUM-78](https://phaman0301.atlassian.net/browse/SCRUM-78)

- `GET /api/agent/history` giữ phân trang theo tài khoản. Khi gửi `conversationId` thuộc User và còn hạn, server trả thêm `conversationExpiresAt` dạng chuỗi ISO UTC và `activeClarification` của đúng phiên. Hạn tính 90 ngày từ tin cuối. Nếu thiếu `conversationId`, response không có hai trường snapshot. Chưa đăng nhập trả 401, sai vai trả 403, UUID sai trả 400, phiên không có/sai chủ/hết hạn trả 404 `AGENT_CONVERSATION_NOT_FOUND`.
- Request và response của `POST /api/agent/chat` giữ DTO hiện hành. Chat thường User lấy tối đa 3 cặp hỏi–đáp của mạch hiện tại. Một lượt `standalone` có lời đáp hoặc câu hỏi làm rõ bắt đầu mạch mới. Lượt `follow_up` tiếp tục mạch đó. Lượt bị chặn hoặc đã nhận rồi lỗi đóng câu hỏi cũ. Nội dung trước cập nhật vẫn xem được, phiên bắt đầu ngữ cảnh mới. `contextMode` lưu nội bộ từ lần Judge Xử lý hiện có.
- Backend xác thực lựa chọn hiện hành khi nhận `projectChoice`. FE dùng snapshot sau lỗi, giữ đúng nội dung và `clientMessageId` khi thử lại một lượt chưa rõ kết quả. Giữ các mã `AGENT_INTERACTION_CHANGED`, `AGENT_MESSAGE_PENDING`, `AGENT_MESSAGE_FINISHED` và `AGENT_MESSAGE_CONFLICT` hiện có.
- `GET /api/agent/drafts/pending` giữ kiểu response. Sau một lần làm mới thành công, thẻ nháp đã vắng khỏi danh sách được đóng. Nếu xác nhận trước đó mất phản hồi, User kiểm tra tại trang nghiệp vụ.

Ví dụ snapshot phiên sau khi câu hỏi cũ đã đóng:

```json
{"items":[],"nextCursor":null,"activeClarification":null,"conversationExpiresAt":"2027-03-09T05:00:00.000Z"}
```

**Giai đoạn 2.** Supabase dùng chung đã áp `0039_agent_chat_mode` và `0040_agent_context_mode` ngày 09/12/2026. Journal khớp 41/41 và cả hai constraint đã validate. Backend khởi động lại phải dùng bản có journal tới `0040`. Kiểm chứng luồng ứng dụng local dùng PGlite và fixture model. Lượt đo đối chứng bằng Ollama thật còn chờ.

## Agent bỏ tự Phân luồng · SCRUM-61/62/78

**Trạng thái** · BE và FE đã triển khai, kiểm chứng local ngày 09/12/2026 (441/441 unit & integration tests, `typecheck`, `next build`, Playwright `e2e/agent-flow.spec.ts` 4/4 — sẵn sàng tích hợp local). Kế hoạch: [2026-12-09-agent-bo-tu-phan-luong.md](superpowers/plans/2026-12-09-agent-bo-tu-phan-luong.md). Liên kết [SCRUM-61](https://phaman0301.atlassian.net/browse/SCRUM-61), [SCRUM-62](https://phaman0301.atlassian.net/browse/SCRUM-62), [SCRUM-78](https://phaman0301.atlassian.net/browse/SCRUM-78). Supabase dùng chung đã có `0039_agent_chat_mode` và `0040_agent_context_mode`. Khởi động BE bằng bản có journal 41/41.

Tin chat thường của User đi thẳng vào Xử lý, không còn lượt guard/model chọn việc. Backend đọc tối đa 3 cặp hỏi–đáp gần nhất của chính phiên (`conversationId`), bỏ lượt bị từ chối, lượt sửa nháp và đoạn làm rõ đã đóng. User chọn dự án bằng `projectChoice` và sửa nháp bằng `selectedDraft` chỉ khi đã bấm **Sửa bằng chat**. UUID theo schema hiện tại, thời gian ISO UTC, cursor opaque, route riêng tư trả `Cache-Control: no-store`.

| Endpoint | Request | Response |
|---|---|---|
| `POST /api/agent/chat` | `message` bắt buộc, trim 1–1000 ký tự. `conversationId?:UUID`, `clientMessageId?:UUID` (FE User mới luôn gửi). `context?` union hiện hành. `history?` tối đa 8 tin, chỉ dùng cho vai ngoài User; với User backend lấy lịch sử từ phiên. `projectChoice?:{requestId:UUID,projectId:UUID}` và `selectedDraft?:{id:UUID,version:int>=1}` loại trừ nhau. `projectChoice` bắt buộc có `conversationId` và không gửi kèm `context`. Trường cũ `interactionId`, `expectedInteractionVersion`, `resolvesRequestId` vẫn parse cho caller cũ. | `200 AgentChatResult` giữ `kind,runId,conversationId?,message,steps,sources` và field theo kind. `clarification.choices?` là lựa chọn dự án. Không sinh `interactionChoices` mới. Với User, `conversationId` là phiên của thao tác hiện tại, kể cả khi nháp thuộc phiên khác. |
| `GET /api/agent/history` | Phiên User, `before?,limit?,conversationId?`. `limit` mặc định 30, tối đa 100. | `200 AgentHistoryPage = AgentPage<HistoryEvent> & {activeClarification?:{requestId:UUID,choices:{id:UUID,label:string}[]}\|null}`. `items` là lịch sử tài khoản theo trang. Khi có `conversationId`, server kiểm phiên (404 nếu sai chủ/hết hạn) và trả snapshot câu hỏi còn hiệu lực, độc lập với trang. Không có `conversationId` thì không có field này. |
| `GET /api/agent/drafts/pending` | Phiên User, `cursor?,limit?`, mặc định 30, tối đa 100. | `200 AgentPage<AgentActionDraft>`. Chỉ nháp đúng chủ, payload hợp lệ, `pending`, `expiresAt > now`, xếp `createdAt DESC,id DESC`, cursor theo cặp đó. Gồm cả nháp ngoài trang lịch sử và nháp legacy thiếu `interactionId`. |
| `GET /api/agent/interactions/pending` | Query và quyền hiện có. | Endpoint tương thích, chỉ trả việc có nháp còn hạn với shape `PendingInteraction`. |
| `PATCH /api/agent/drafts/:id`, `POST /api/agent/drafts/:id/confirm` | `AgentDraftUpdate` hoặc `{version}` như hiện tại. | Giữ response, quy tắc ghi nghiệp vụ, chống xác nhận trùng, audit và SSE. |

**Câu hỏi còn hiệu lực.** Là kết quả `clarification` của request chat thường mới nhất đã trả đáp trong phiên, khi chưa có request chat thường mới hơn được nhận. Lượt sửa nháp không đóng câu hỏi. Lượt legacy (`chat_mode` NULL) vẫn hiển thị nhưng không được coi là câu hỏi đang chờ.

**Sửa nháp.** Đổi trường được phép của cùng đối tượng → cập nhật nháp đã chọn, tăng version một lần, ghi sự kiện vào việc của nháp nếu có. Đổi đối tượng → tạo nháp mới với ID và việc mới, giữ nguyên version, trạng thái và hạn của nháp cũ. Lỗi, hỏi lại hoặc `BLOCK` khi sửa không đổi nháp cũ. Lịch sử gửi kèm Guard khi sửa chỉ lấy từ chính việc của nháp (không kéo `context` dự án cũ để cho phép đổi đối tượng). Câu có ý sửa nhưng thiếu `selectedDraft` → `clarification` hướng dẫn mở đúng nháp và bấm **Sửa bằng chat**. Verifier giữ quy tắc hiện hành.

**Quyền.**

| Vai | Chat Agent | Lịch sử/nháp chờ của tính năng này | Thao tác trên bản nháp |
|---|---|---|---|
| Guest | RAG công khai | 401 | 401 |
| User | Tool công khai và dữ liệu/nghiệp vụ của mình, phiên theo chủ | Chỉ của chính mình | Chỉnh, hủy, xác nhận nháp góp/bàn giao của mình |
| Verifier | Luồng hồ sơ xác minh hiện hành; `projectChoice` → 404 | 403 | Nháp xác minh theo luồng hiện hành |
| Admin | RAG công khai | 403, xem qua API AI Usage | Không |

**Lỗi.** `400 BAD_REQUEST` cho UUID, cursor, kiểu dữ liệu hoặc tổ hợp field sai. `404 AGENT_CONVERSATION_NOT_FOUND` cho phiên thiếu, sai chủ hoặc hết hạn. `404 AGENT_DRAFT_NOT_FOUND` cho nháp thiếu hoặc khác chủ. `409 AGENT_INTERACTION_CHANGED` cho lựa chọn cũ, khác phiên hoặc ID dự án không thuộc danh sách. `409 AGENT_DRAFT_VERSION_CHANGED`, `AGENT_DRAFT_EXPIRED`, `AGENT_DRAFT_CANCELLED` theo kiểm tra nháp. `409 AGENT_MESSAGE_PENDING` khi cùng phiên đang chạy một tin chat thường khác (cửa sổ 330 giây từ `startedAt`) hoặc khóa gửi đang xử lý. Giữ `AGENT_MESSAGE_CONFLICT`, `AGENT_MESSAGE_FINISHED`, timeout và lỗi guard hiện hành. FE giữ chữ đang gõ và cho tải lại khi xung đột.

**Khóa gửi lại.** Retry sau lỗi mạng gửi đúng `clientMessageId` và payload. Fingerprint mới có tiền tố phiên bản `v2:` và gồm `conversationId`, `projectChoice`, `selectedDraft`, `context`. Bản ghi cũ giữ fingerprint legacy. Replay được kiểm trước khi kiểm lại lựa chọn đã tiêu thụ.

**Telemetry.** Cột mới `agent_request_contents.chat_mode` nullable `chat|draft_edit`. Request mới chỉ ghi mẫu guard `execution`. Admin vẫn đọc request cũ có mẫu `routing` (nhãn Phân luồng).

Ví dụ tin thường sau reload:

```json
{"message":"Hoa Mai","conversationId":"90000000-0000-4000-8000-000000000001","clientMessageId":"90000000-0000-4000-8000-000000000002"}
```

Ví dụ bấm nút chọn dự án:

```json
{"message":"Hoa Mai","conversationId":"90000000-0000-4000-8000-000000000001","clientMessageId":"90000000-0000-4000-8000-000000000003","projectChoice":{"requestId":"90000000-0000-4000-8000-000000000004","projectId":"90000000-0000-4000-8000-000000000005"}}
```

Ví dụ sửa nháp đã chọn:

```json
{"message":"Đổi thành 5 thùng","conversationId":"90000000-0000-4000-8000-000000000001","clientMessageId":"90000000-0000-4000-8000-000000000006","selectedDraft":{"id":"90000000-0000-4000-8000-000000000007","version":1}}
```

Ví dụ response sửa cùng đối tượng:

```json
{"kind":"action_draft","runId":"90000000-0000-4000-8000-000000000008","conversationId":"90000000-0000-4000-8000-000000000001","message":"Bạn kiểm tra bản nháp rồi xác nhận.","steps":[],"sources":[],"draft":{"id":"90000000-0000-4000-8000-000000000007","version":2,"type":"create_contribution","expiresAt":"2026-12-09T10:15:00Z","target":{"projectId":"90000000-0000-4000-8000-000000000005","projectName":"Hoa Mai","needItemId":"90000000-0000-4000-8000-000000000009","needLabel":"Nước uống","unit":"thùng","needKind":"goods"},"input":{"quantity":5}}}
```

Ví dụ history có câu hỏi còn hiệu lực:

```json
{"items":[],"nextCursor":null,"activeClarification":{"requestId":"90000000-0000-4000-8000-000000000004","choices":[{"id":"90000000-0000-4000-8000-000000000005","label":"Hoa Mai"}]}}
```

**Giai đoạn 2 cần thống nhất và phát hành.** Supabase dùng chung đã áp `0039_agent_chat_mode` và `0040_agent_context_mode` ngày 09/12/2026. Backend phải dùng bản có journal tới `0040` khi khởi động lại. Hành vi Duplicate Tab trên trình duyệt khác Chromium chưa kiểm. Đường cơ sở local tại commit `058adab` đã ghi trong `be/evals/agent/results/routing-benchmark-baseline.jsonl`. Lượt đo đối chiếu `after` trên Ollama thật sẽ chạy riêng qua `be/scripts/benchmark-agent-routing.ts --runs=10 --label=after`.

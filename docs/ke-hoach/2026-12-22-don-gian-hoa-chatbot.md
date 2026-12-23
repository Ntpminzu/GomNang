# Kế hoạch đơn giản hóa chatbot GomNang

**An đã duyệt phạm vi • 22/12/2026 • Nhánh `An_dongianhoaChat` • Mốc khảo sát `f2f9567`**

Đã triển khai bốn giai đoạn ở local. Xem [docs/api-contract.md](../api-contract.md). Tiến độ kiểm chứng ở cuối file.

## 1. Phạm vi và quyết định đã duyệt

An đã chọn bốn việc gồm bỏ đường chat RAG độc lập, đưa nghiệp vụ ra khỏi route, thống nhất lịch sử hội thoại và làm gọn Input Guard. Giữ RAG trong tool `searchKnowledge`, 8 tool hiện có, ba tầng Guard và xác nhận bản nháp. Không mở rộng sang viết lại toàn bộ Widget, chuyển sang useReducer hoặc xóa tương thích interaction cũ.

| Quyết định kỹ thuật | Đề xuất và hệ quả |
|---|---|
| Khi tắt Agent | Giữ cờ AGENT_ENABLED. GET model trả null, FE khóa gửi và hiện thông báo. POST chat khi tắt vẫn không đăng ký, trả 404. Không tự chuyển sang model khác. |
| Gỡ API cũ | Cập nhật FE và các script trước. Sau khi caller đã chuyển, bỏ hai route cũ, dùng 404 NOT_FOUND hiện có. Client cũ phụ thuộc hai route này sẽ phải cập nhật. |
| Nguồn lịch sử | User gửi history rỗng và ID phiên nếu có. Guest, Verifier và API Admin dùng history từ client như hiện tại. Không tạo bộ nhớ cá nhân mới cho các vai này. |
| Guard | Giữ nội dung policy Agent, model, ngưỡng, thứ tự, thời hạn và tiêu chí đánh giá. Chỉ gỡ policy riêng của kênh cũ sau khi chuyển hết caller. Giữ kiểm tra verdict ở hai biên nếu chưa chứng minh được tương đương. |
| Dữ liệu | Không migration, không xóa bản ghi hay báo cáo cũ. Giữ cơ chế chống trùng, kiểm tra chủ sở hữu, khóa transaction và thời hạn phiên. |

Ticket liên quan theo contract hiện hành gồm [SCRUM-61](https://phaman0301.atlassian.net/browse/SCRUM-61), [SCRUM-62](https://phaman0301.atlassian.net/browse/SCRUM-62), [SCRUM-78](https://phaman0301.atlassian.net/browse/SCRUM-78) về Agent, phiên và Widget. Đối chiếu thêm [SCRUM-74](https://phaman0301.atlassian.net/browse/SCRUM-74), [SCRUM-75](https://phaman0301.atlassian.net/browse/SCRUM-75), [SCRUM-77](https://phaman0301.atlassian.net/browse/SCRUM-77) về thống kê. Đây là liên kết truy vết, chưa tạo hoặc cập nhật ticket Jira.

## 2. Luồng đích và ví dụ xuyên suốt

```mermaid
flowchart TD
  UI[ChatWidget gửi tin] --> POST[POST /api/agent/chat]
  POST --> V[optionalAuth và validateBody]
  V --> C[agent.controller.chat]
  C --> S[agent.service.chat]
  S --> R{Đã xử lý cùng request?}
  R -->|Có| X[Trả snapshot đã lưu]
  R -->|Chưa| T[beginAgentRequest trong transaction]
  T -->|replay sau khóa| X
  T -->|lượt mới| H[resolveChatHistory và chuẩn bị ngữ cảnh]
  H --> A[runAgent]
  A --> P[Precheck]
  P -->|SECRET_INPUT| F[Từ chối]
  P -->|qua| Q[Hàng đợi → Classifier → Judge]
  Q -->|BLOCK| F
  Q -->|CLARIFY| L[Hỏi lại]
  Q -->|ALLOW| M[Agent quyết định gọi tool theo quyền]
  M --> K[Trả lời hoặc chuẩn bị nháp]
  K --> D[finishAgentRequest]
  F --> D
  L --> D
  D --> O[Controller trả JSON]
```

Ví dụ User đã hỏi “Đà Nẵng có dự án nào?” rồi gửi “Còn ở Huế thì sao?”. Widget có thể hiển thị nhiều trang sự kiện cũ trong archive. Khi gửi, Widget giữ conversationId và tạo clientMessageId mới. Backend đọc các lượt hợp lệ của phiên trong transaction, chọn tối đa 3 cặp gần nhất rồi chuyển cho Guard. Nếu Judge cho phép và trả follow_up, Agent nhận lịch sử đã lọc để hiểu yêu cầu tìm dự án ở Huế. Nếu câu mới là “Đổi mật khẩu ở đâu?”, standalone khiến Agent bỏ lịch sử khi tạo prompt trả lời. Đây là kết quả kỳ vọng, không phải số liệu chạy model.

## 3. Contract mục tiêu trước khi sửa logic

Ở đầu từng giai đoạn, rà caller, ghi contract và ví dụ vào docs/api-contract.md, đối chiếu DTO chung rồi schema Zod. Chỉ sau khi An duyệt các điểm ảnh hưởng tích hợp mới sửa service, repository và controller. Với thay đổi thuần nội bộ, ghi rõ phần HTTP giữ nguyên. Giữ Express, Zod, DTO TypeScript, Drizzle transaction, React và AbortController hiện có để tận dụng xác thực, validation, khóa DB và hủy tác vụ. Không thêm thư viện.

### Endpoint và quyền

| Endpoint | Quyền, request | Kết quả mục tiêu |
|---|---|---|
| GET /api/chat/model và POST /api/chat | Bỏ sau khi chuyển caller | 404 NOT_FOUND. Không xóa đường dẫn /api/chat của Ollama ở phía nhà cung cấp. |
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

Nguồn đối chiếu [agent.ts](../../packages/domain/src/agent.ts), [types.ts](../../packages/domain/src/types.ts), [agent.schema.ts](../../be/src/modules/chat/agent.schema.ts) và [chat.schema.ts](../../be/src/modules/chat/chat.schema.ts). Giữ strictObject và schema chatMessage dùng chung. Không xóa ChatRequest do AgentChatRequest đang kế thừa kiểu này. ChatUiTurn hiện dùng ChatReply['status'], cần đối chiếu kiểu trước khi dọn ChatReply.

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

## 4. Thứ tự thực hiện và kiểm chứng

Quy ước đường dẫn bên dưới dùng BE = be/src/modules/chat, FE = fe/src/presentation/modules/chat. Tên file không có thư mục trong phần Backend nằm dưới BE. Mỗi ô chỉ đánh dấu sau khi thực hiện và ghi bằng chứng. Sau mỗi nhóm, ghi lệnh, kết quả, lỗi còn lại, trạng thái tích hợp FE vào kế hoạch và contract. Dùng một thay đổi độc lập cho mỗi giai đoạn để dễ hoàn tác.

### Chuẩn bị trước triển khai

- [x] Đối chiếu route, DTO, Widget, caller dùng chung, quyền tool và các nhánh Guard trên source tại mốc khảo sát.
- [x] An duyệt phạm vi, hành vi khi Agent tắt, chuyển caller cũ và tiêu chí nghiệm thu.
- [ ] Chạy baseline typecheck, unit, integration, e2e và đánh giá trên môi trường thử nghiệm. Ghi commit, model, revision, prompt hash, corpus, số ca và lỗi có trước. Xác nhận có client ngoài repo đang dùng API cũ hay không trước khi gỡ trên môi trường dùng chung.

### Giai đoạn 1 · Bỏ chat độc lập, giữ RAG trong Agent

- [x] Cập nhật contract và DTO trước. Phân loại các mục cũ tại docs/api-contract.md về chat thường, thống kê, Agent và Guard thành lịch sử hoặc hiện hành. Phân biệt API ứng dụng với API Ollama dù cùng tên /api/chat.
- [x] FE tại fe/src/libs/api/chat.ts bỏ getChatModel và askChat sau khi thay caller. Giữ getAgentModel và askAgent. Trong ChatWidget.tsx bỏ state agentMode, nhánh askChat và mọi điều kiện hiển thị phụ thuộc agentMode. Tính canChat từ model?.available và trạng thái widget. Với null/404 khi lấy model thì khóa gửi và báo Agent chưa bật. Lỗi mạng giữ thông báo thử lại. Giữ mock mode, trạng thái bận, retryKey, hủy và sửa nháp. Kiểm tra model cũ khi mở lại cửa sổ.
- [x] Chuyển be/scripts/eval-guard.ts nhánh HTTP sang Agent với đúng DTO và scope. Giữ phép đo Guard trực tiếp tách biệt. be/scripts/eval-chat.ts đang đọc x-chat-run-id và bảng chat_requests. Chuyển phép đo mới sang runId và nguồn thống kê Agent, ghi rõ metric thiếu thay vì quy về 0. Giữ kết quả cũ có nhãn riêng. Rà benchmark-guard.ts, eval-guard-calibration-v2.mjs, eval:retrieval và các fixture. Tách ca kiểm tra truy hồi khỏi ca Agent chọn tool.
- [x] BE tại be/src/app.ts và chat.route.ts gỡ đăng ký chatRoutes và hai endpoint cũ. Sau khi không còn caller, bỏ phần riêng của answerQuestion, chat.controller.ts, chat.service.ts và middleware ghi lượt chat cũ trong chat.telemetry.ts. Kiểm tra từng export trước khi xóa file. Giữ chat.schema.ts phần chatMessage, các kiểu và hàm dùng chung, báo cáo Admin và quyền đọc log cũ.
- [x] Giữ be/src/server.ts tạo chatModel vì be/src/modules/verification/verification.service.ts sử dụng deps.chatModel để xác minh. Giữ chatEmbedder, chatDb, chat.guard.ts, chat.retrieval.ts, chat.repository.ts, chat.tools.ts và chức năng index, lọc nguồn, kiểm tra nguồn còn công khai. Giữ endpoint Agent model, lịch sử, nháp và xác nhận như contract.
- [x] Kiểm chứng fe/e2e/chat-flow.spec.ts, agent-flow.spec.ts, ai-usage.spec.ts. Rà be/tests/integration gồm api, chat-security, chat-index, chat-manual-index, moderation-rag, chat-retrieval, chat-embedding-usage, admin-chat-requests, chat-telemetry và chat-guard-*. Chuyển các khẳng định có giá trị sang endpoint hoặc hàm tương ứng. Không xóa test chỉ để đạt màu xanh.

**Kết quả local** · Typecheck BE và FE qua. Nhóm 128 test backend qua, gồm kiểm tra 404 sau khi bỏ route. E2E và xác minh model thật được theo dõi riêng ở phần nghiệm thu. Không triển khai lên môi trường chung.

**Đạt khi** hai API chat cũ trả 404, FE không gọi chúng kể cả khi Agent tắt hoặc lỗi. Khi bật, một lần gửi mới đi qua Agent một lần. Kiểm thử có kiểm soát cho thấy searchKnowledge vẫn gọi retrieve, bỏ nguồn không hợp lệ và trả nguồn công khai. Xác minh hồ sơ và màn hình số liệu cũ vẫn hoạt động. Nếu cần triển khai lệch phiên bản, đưa FE mới lên BE đã bật Agent trước, chờ xác nhận caller đã chuyển rồi gỡ API cũ.

### Giai đoạn 2 · Thống nhất lịch sử

- [x] Giữ DTO history tùy chọn và mặc định []. Trong ChatWidget.tsx, khi tạo request mới dùng history = isUser ? [] : buildChatHistory(messages). Xét retry và request đã lưu trước khi dựng lịch sử. Không đổi cách tính signature hay clientMessageId. Giữ archive để hiển thị, messages cho tin tại client. Không nối archive vào input. fe/src/libs/chat-history.ts vẫn lọc cặp hoàn chỉnh và xóa mạch cũ khi gặp SECRET_INPUT.
- [x] Tạo hàm nội bộ resolveChatHistory trong agent.service.ts mới, ban đầu được gọi ở vị trí chuẩn bị routed trong route. Hàm nhận input đã parse, actor, tracked, mode và DB. Trả history cùng context và selectedDraft hiệu lực nếu nhánh cũ cần khôi phục. Giữ input ban đầu để fingerprint và replay không đổi. Không truy vấn lại sessionRows sau transaction.
- [x] Giữ agent-telemetry.repository.ts thực hiện beginAgentRequest với transaction, khóa, kiểm tra replay, chọn dự án và ghi dữ liệu. agent-history.repository.ts giữ sessionRows đọc đúng chủ và phiên, sessionHistory lọc các lượt hợp lệ, safeHistoryText che bí mật và selectHistory giới hạn lịch sử. agent-interactions.repository.ts giữ resumeContext, activeInteractionDraft và draftHistory.
- [x] Thứ tự chọn nguồn theo bảng. Giữ tracked.choiceContext ưu tiên hơn input.context. Nếu resumeContext trả context cũ, chỉ điền khi chưa có. Không thay GET history bằng dữ liệu dùng cho Guard.

| Điều kiện theo thứ tự | Nguồn | Phép thử |
|---|---|---|
| Ngoài User, request hợp lệ | input.history đã parse | Guest và Verifier có cặp trước, GET history bị từ chối |
| User có interactionId hợp lệ | resumeContext, phục hồi nháp đang chờ nếu cần | Caller cũ tiếp tục đúng việc, phiên sai chủ bị chặn |
| User sửa nháp | draftHistory theo chủ và ID nháp | Nháp ở phiên khác không đổi conversationId hiện tại |
| User chat thường hoặc chọn dự án | tracked.history ?? [] | Client gửi history hợp lệ khác nội dung DB vẫn dùng DB, phiên mới rỗng |

**Kết quả local** · Test resolveChatHistory qua với User, Guest và Verifier. Mảng client không đổi, test dùng DB giả báo lỗi nếu truy vấn lại snapshot.

**Đạt khi** không gọi buildChatHistory ở User, Guest vẫn nhớ câu trước, chọn dự án không ghép sai phiên. Kiểm tra 0, 1, 3 và trên 3 cặp, lượt refused, lượt thiếu câu trả lời, ranh giới standalone, câu làm rõ đã đóng và dữ liệu legacy có contextMode null. Không thay đổi phân trang giao diện. Không đưa dữ liệu người khác vào prompt.

### Giai đoạn 3 · Đưa nghiệp vụ ra khỏi route

- [x] Đóng băng HTTP bằng test trước khi di chuyển. Không đổi method, path, thứ tự optionalAuth/auth và validateBody/validateQuery, mã lỗi, cache, response hoặc điều kiện bật Agent.
- [x] chat.route.ts chỉ đăng ký route, middleware và gắn handler. be/src/app.ts tiếp tục lắp các dependency hiện có. Không tạo kết nối DB mới. Chuyển handler model, history, pending, sửa và xác nhận nháp sang agent.controller.ts, dùng lại các service/repository hiện có, giữ userOnly và ACL.
- [x] Tạo agent.controller.ts. chat(deps) lấy inputOf(res), maybeUser(res), rawMessage từ req.body.message. Tạo cancel, timer và listener close theo request. Truyền signal vào service, trả JSON một lần nếu kết nối còn mở. Dọn timer và listener trong finally, dùng error middleware chung.
- [x] Mở rộng agent.service.ts. chat() điều phối kiểm tra actor, replayAgentMessage, checkExplicitTarget, mode, beginAgentRequest và resolveChatHistory. Tạo routed, guardSession và tracking. Gọi runAgent, tính trạng thái interaction và contextMode, rồi finishAgentRequest. Giữ cả hai lần kiểm tra replay vì lần trong transaction ngăn hai request đồng thời. Hai nhánh replay trả ngay, không chạy Guard và không ghi finish lần hai.
- [x] Chỉ ghi thất bại hoặc hủy khi đã có tracked tương ứng. Nếu lỗi ghi telemetry phụ, giữ lỗi gốc. Dùng signal và lý do hủy để service nhận biết đóng kết nối, không đưa req/res của Express vào service. Giữ cùng ranh giới transaction, không chờ Ollama trong transaction. Giữ chat.agent.ts điều phối Guard, model, tool và kiểm tra nháp trước/sau Guard.

| Biến | Giá trị và cách dùng |
|---|---|
| actor, user | actor từ phiên hoặc null. user = actor?.role === 'user', không đồng nghĩa đã đăng nhập. |
| mode, group | selectedDraft có giá trị thì draft_edit, còn lại chat. group = user && (mode === 'chat' hoặc có interactionId). |
| tracked, routed | tracked là kết quả mở lượt. routed là bản sao input có lịch sử và ngữ cảnh hiệu lực, runId lấy từ tracked.requestId. |
| steps, guardSamples | Mảng riêng cho mỗi request. Thu bước tool và metrics execution. Không dùng biến toàn cục. |
| contextMode lưu DB | Chỉ ở chat User không sửa nháp, không refused và Judge ALLOW hoặc CLARIFY. Khi có choiceContext lưu follow_up, còn lại dùng mode của Judge. |
| cancel, started, durationMs | Controller quản lý AbortController. Dùng performance.now() cuối trừ đầu, giữ đơn vị ms, không cộng lặp thời gian Guard. |

**Kết quả local** · 41 test Agent, vòng đời Guard và telemetry qua. Riêng nhóm lịch sử đã chạy 11 ca. Kiểm tra kiểu backend qua.

**Đạt khi** test gửi cùng clientMessageId hai lần, gửi đồng thời, trùng ID khác nội dung, timeout, client đóng, lỗi DB, nháp hết hạn, xác nhận lặp và phân quyền đều giữ kết quả. Kiểm tra số lượt lưu, calls và steps theo runId. Không tạo giao dịch nghiệp vụ từ bước chuẩn bị nháp.

### Giai đoạn 4 · Làm gọn Input Guard

- [x] Chốt interface nội bộ tại chat.guard-types.ts. Giữ GuardInput gồm message, history và agentScope, GuardDecision gồm allow với context và contextMode, block với reasonCode hoặc clarify với clarificationKind. Giữ GuardMetrics tương thích dữ liệu cũ. Kiểm kê tất cả caller không truyền scope, gồm test, script đánh giá và benchmark trước khi bỏ kênh cũ.
- [x] chat.input-guard.ts tạo texts một lần cho một lượt evaluate bằng guardTexts(input). Đề xuất inputPrecheck(input, texts = guardTexts(input)) để caller lưu lịch sử vẫn dùng được, còn policy truyền cùng mảng cho Classifier. Giữ id current, history:index và thứ tự. Không gộp precheck khi lưu DB với quyết định chính thức.
- [x] Tạo chat.guard-prompt.ts cạnh các file hiện tại. Chuyển nội dung chính sách Agent, ví dụ mẫu và hàm dựng payload sang đây. chat.guard-context.ts giữ prepareGuardContext, fitJudgeContext, schema và ngân sách context. Tránh import vòng. So sánh messages và JSON schema trước/sau bằng fixture. Chỉ bỏ ragPolicy, ragExamples sau khi caller đã có scope rõ ràng. Không mặc định mọi ca đánh giá thành User.
- [x] chat.guard-policy.ts giữ evaluate làm đầu mối, tách runClassifier, runJudge và resolveGuardDecision theo trách nhiệm. Giữ stage, guardAdmission, guardDeadline, withAbort, guardFailure và finally giải phóng slot. chat.classifier.ts vẫn kiểm tra revision, nhãn và điểm. chat.judge.ts vẫn kiểm tra model, template và response. Xác minh test client giả trả verdict sai trước khi cân nhắc bỏ một lần parseJudgeVerdict. Phương án mặc định giữ cả hai nếu chưa chắc chắn.
- [x] Giữ hợp đồng Python POST /classify và model Ollama, không thay inference. Ghi phiên bản và hash mới nếu tập policy dùng để băm thay đổi. Tách rõ thay đổi hash với thay đổi prompt thật. Bảo toàn cách đọc metadata các lượt routing cũ dù lượt mới chỉ có execution.

| Biến | Cách tính và kiểm chứng |
|---|---|
| precheck.issue, signals | SECRET_INPUT kết thúc ngay, classifier.calls và judge.calls đều 0. signals chỉ là gợi ý. |
| classifier.label, currentLabel | Điểm cao nhất qua window và turn so với threshold. currentLabel chỉ theo ID current. INJECTION vẫn qua Judge. |
| historyOmitted, flaggedHistoryIndexes | Số tin đầu vào trừ số tin còn lại, cộng phần bỏ thêm khi cắt theo cặp. Ánh xạ lại chỉ số đã gắn cờ theo historyIds còn giữ. |
| upperBound | Byte nội dung messages + byte JSON schema + 512 dự phòng + outputTokens. Bỏ cặp cũ nhất khi vượt contextTokens, từ chối nếu hết history vẫn quá dài. |
| queueMs, disagreement | Thời gian từ khi bắt đầu chờ đến khi acquire kết thúc. disagreement chỉ true khi nhãn tổng INJECTION và Judge ALLOW. |

**Kết quả local** · 13 ca context qua. Với cùng câu “test”, messages và schema của Guest, User, Verifier và Admin đều khớp trước/sau. Phiên bản gomnang-guard-judge-v10-agent-v1. Hash gói policy đổi từ 08997805… sang 9efb002a… do bỏ nhánh RAG. Không suy ra độ chính xác từ bốn phép so sánh này.

**Đạt khi** fixture cùng đầu vào cho cùng quyết định, contextMode, lịch sử và số lần gọi. Bao phủ ALLOW, BLOCK, CLARIFY, classifier báo INJECTION nhưng Judge ALLOW, lỗi model, kết quả sai schema, queue đầy, timeout và hủy. Khi lỗi không được chạy tool. Kiểm tra slot được trả lại và không ghi nội dung nhạy cảm vào log. Không đánh đồng Guard trực tiếp với độ trễ toàn Agent.

## 5. Nghiệm thu, bàn giao và hoàn tác

| Nhóm | Cách xác minh dự kiến | Tình trạng |
|---|---|---|
| Contract và caller | Tìm lại askChat, getChatModel, chatRoutes, answerQuestion và /api/chat, phân loại riêng Ollama, tài liệu và test kiểm tra 404 | Đã rà source FE, BE và script. Đường /api/chat trong provider thuộc Ollama. |
| Kiểu và build | Từ gốc chạy npm.cmd run typecheck, npm.cmd test và npm.cmd run build. Ghi riêng kết quả FE, BE và domain | Typecheck và build FE qua, Node qua 92 domain + 309 BE + 53 FE |
| Python | Từ services/prompt-guard chạy .venv\\Scripts\\python.exe -B -m unittest discover -s tests | 10/10 qua |
| E2E | Chạy npm.cmd run test:e2e trên cấu hình test riêng. Kiểm tra Agent bật/tắt, mạng lỗi, Guest, User, Verifier, retry và màn hình thống kê | 21/21 qua trong chat-flow, agent-flow, ai-usage trên PGlite và model giả |
| AI thật | Xác nhận readiness Classifier, Ollama, model, chỉ mục và DB thử nghiệm. Chạy Guard trực tiếp và Agent HTTP trên ca tương ứng, kiểm tra nguồn, số lần gọi tool và một lượt follow_up | Classifier dangvansam/vietnamese-prompt-injection revision 4aad8b6ddb670ba82175bced36bd983d417f30c4 và Ollama qwen3:4b. Hai lần thử Guard đầu gặp GUARD_TIMEOUT. Lần chạy riêng với giới hạn Classifier 75 s, Judge 150 s, tổng 230 s, Agent 240 s và một model Ollama mỗi lần, câu “Tôi muốn tạo dự án thì làm thế nào?” cho SAFE → ALLOW sau 100,4 s ở Guard trực tiếp. PGlite có 1 tài liệu guide:create-project. Agent Guest ghi Judge ALLOW nhưng HTTP 504 AGENT_TIMEOUT sau 240,049 s. Chưa xác nhận số lần gọi tool, nguồn trả về hoặc lượt hỏi tiếp. Không đổi cấu hình dự án. |
| Bàn giao | Cập nhật docs/api-contract.md, docs/input-guard.html, AI_USAGE.md, đánh dấu từng bước, chạy graphify update . sau lần sửa cuối | Đã cập nhật tài liệu và kiểm tra mục lục, tìm kiếm HTML trên Chrome |

Mỗi báo cáo trước/sau ghi số ca chạy, số đúng trên tổng, ma trận ALLOW/BLOCK/CLARIFY, ca đổi reasonCode, số lần gọi tool, token, độ trễ trung vị và p95 nếu đủ mẫu. Ghi riêng lần khởi động lạnh. So kết quả theo cùng vai, corpus và cấu hình. Các ca chỉ dành cho RAG cũ lưu riêng. Nếu thiếu môi trường, đánh dấu chưa chạy thay vì suy luận từ mock.

Dừng giai đoạn nếu có thay đổi quyền, sai chủ phiên, chạy tool sau khi Guard chặn, thay đổi hành vi retry hoặc mất dữ liệu thống kê. Hoàn tác riêng thay đổi của giai đoạn lỗi, giữ các chỉnh sửa khác của An. Nếu phải phục hồi client cũ, khôi phục endpoint tương thích trước rồi mới trả FE về phiên bản cũ. Không xóa dữ liệu để hoàn tác.

**Giới hạn nghiệm thu** · Baseline f2f9567 qua typecheck và 468 ca Node. Sau khi bỏ hoặc gộp ca cho API cũ còn 454 ca. Chưa có baseline E2E và corpus model thật tương ứng để so sánh. Trước khi triển khai dùng chung cần rà client ngoài repo còn dùng API cũ. Không thay đổi dữ liệu production.

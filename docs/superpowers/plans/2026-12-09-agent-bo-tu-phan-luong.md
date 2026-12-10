# Kế hoạch triển khai bỏ tự Phân luồng của Agent

> **Thực hiện:** Sau khi An duyệt kế hoạch, dùng `superpowers:executing-plans`. Đánh dấu từng ô sau khi kiểm chứng và ghi kết quả ngay dưới bước tương ứng.

**Mục tiêu** · Tin chat thường đi thẳng vào Xử lý. Người dùng tiếp tục câu hỏi đang hoạt động trong đúng phiên và chọn rõ bản nháp khi muốn sửa.

**Kiến trúc** · Backend đọc ngữ cảnh theo phiên đã xác thực. Route phân biệt tin chat thường, lựa chọn dự án và sửa nháp bằng dữ liệu khai báo trong request. Cả ba dùng cùng `runAgent` và một lượt kiểm tra đầu vào khi đến Xử lý.

**Nền tảng** · Dùng Express và Zod hiện có để kiểm schema, DTO TypeScript dùng chung để đồng bộ BE/FE, Drizzle/PostgreSQL để kiểm chủ và cập nhật giao dịch, React và API client hiện có cho widget. Dùng Node test runner, PGlite và Playwright cho kiểm chứng.

**Spec** · Các quyết định 1A, 2A, 3A, 4B, 5A, 6A, 7A và 8A đã chốt trong trao đổi với An. Đã triển khai và kiểm chứng local ngày 09/12/2026 (còn lượt đo `after` với Ollama thật để chạy riêng). [API contract hiện hành](../../api-contract.md) · [Kế hoạch lịch sử trước đây](2026-12-06-agent-user-history.md)

## 1. Nghiệp vụ An đã chốt

| Quyết định | Hành vi nghiệm thu |
|---|---|
| 1A, 2A | Khi Agent vừa hỏi thêm, câu trả lời ngắn có thể nối tiếp trong cùng phiên, kể cả sau reload. Hỏi sang chủ đề khác kết thúc câu hỏi cũ. Nếu sau đó chỉ nhắn tên riêng thiếu ngữ cảnh, Agent hỏi rõ. |
| 3A | Nhiều bản nháp còn hiệu lực được giữ song song. Mục **Bản nháp chờ xác nhận** mặc định thu gọn. Câu hỏi bổ sung và lượt lỗi vẫn đọc được trong lịch sử. |
| 4B, 5A | Mở thẻ nháp để xem, bấm **Sửa bằng chat** để vào chế độ sửa có nhãn bản nháp. Sửa thành công hoặc bấm thoát thì trở về chat thường. Xác nhận qua nút trên thẻ. |
| 6A | Đổi trường được phép thì cập nhật nháp đã chọn. Đổi đối tượng thì tạo nháp mới, giữ nháp cũ. |
| 7A | Reload cùng tab khôi phục đúng phiên còn hạn. Tab mới và thiết bị khác mở mạch mới. Lịch sử và nháp còn hạn thuộc tài khoản. |
| 8A | Các nút chọn dự án chỉ hoạt động dưới câu hỏi hiện tại, kể cả sau reload. Sau khi chuyển sang lượt khác, nút cũ không còn dùng được. |

Phạm vi UI phiên, lịch sử và danh sách nháp là tài khoản vai trò **User**. Các màn Agent Verifier và luồng RAG tiếp tục dùng quy định vai trò hiện tại. Kế hoạch giữ telemetry cũ và loại việc tạo mẫu `routing` mới.

## 2. Luồng dữ liệu và đề xuất kỹ thuật

1. **Tin nhắn thường.** Widget gửi tin, `clientMessageId` và `conversationId` của tab nếu có. Backend kiểm phiên, đọc tối đa 3 cặp hỏi–đáp gần nhất còn phù hợp, rồi ghi nhận request và gọi `runAgent`. Khi tab chưa có phiên, server cấp phiên mới, lịch sử Agent cho lượt đầu bắt đầu rỗng. Lịch sử hiển thị theo tài khoản tiếp tục tải độc lập.
2. **Ngữ cảnh.** Lấy các cặp từ luồng thường trong chính phiên, bỏ nội dung bị từ chối và dùng phép lọc, che thông tin nhạy cảm và giới hạn nội dung hiện có. Câu hỏi đang hoạt động là kết quả `clarification` của request thường mới nhất đã trả đáp trong phiên, với điều kiện chưa có request thường mới hơn được nhận. Có thể giữ chuỗi hỏi bổ sung liền nhau trong cửa sổ giới hạn. Sau khi có chủ đề khác, bỏ cả cặp hỏi–đáp của đoạn làm rõ đã đóng khỏi ngữ cảnh gửi Agent. Lượt sửa nháp được lưu trong lịch sử nhưng không kéo ngữ cảnh nháp vào chat thường. Judge Xử lý tiếp tục quyết định `standalone` hoặc `follow_up` với ngữ cảnh đã giới hạn. Khi không đủ dữ liệu để suy ra đối tượng, Agent hỏi thêm.
3. **Bấm chọn dự án.** FE gửi `projectChoice`. Trong giao dịch nhận tin, backend kiểm câu hỏi thuộc đúng phiên, vẫn là câu hiện hành, và ID dự án nằm trong các lựa chọn đã trả. Backend dựng `context: {kind:'project',projectId}` từ lựa chọn hợp lệ và giữ ngữ cảnh câu hỏi để xử lý. Tên nút không được dùng làm bằng chứng quyền. Tool kiểm lại khả năng truy cập dự án khi thực thi.
4. **Sửa nháp.** Chỉ gửi `selectedDraft` khi đã bấm **Sửa bằng chat**. Xử lý dùng nháp đã chọn và tin hiện tại, với lịch sử đúng nháp nếu cần. Nếu chỉ đổi dữ liệu đầu vào, tái sử dụng `editedDraft`, khóa dòng nháp, kiểm version và tăng version một lần. Nếu đổi đối tượng, chạy kiểm tra nghiệp vụ của đối tượng mới rồi tạo nháp với ID và việc mới. Giữ nguyên version, trạng thái và hạn của nháp cũ. Tin sửa thất bại hoặc cần hỏi thêm vẫn giữ nháp cũ chờ xác nhận. Chỉ route xác nhận nháp được ghi nghiệp vụ.
5. **Đọc dữ liệu đã có.** Câu hỏi cũ vẫn đọc được. `interactionChoices` và `HistoryEvent.resolution` cũ thuộc cơ chế chọn *việc*, khác `choices` chọn *dự án*. FE mới chỉ tạo nút từ câu hỏi hiện hành. Nháp legacy còn hạn được lấy theo chính bảng draft, kể cả nháp chưa có liên kết việc. Admin vẫn mở được các lượt cũ có Phân luồng.

### Biến và dữ liệu lưu

| Giá trị | Ý nghĩa, nguồn và cách dùng |
|---|---|
| `conversationId` | UUID server cấp cho phiên có chủ tài khoản. FE lưu riêng theo user trong phạm vi tab, chỉ lưu ID. Khi đổi tài khoản, phiên hết hạn hoặc API báo không khả dụng, xóa tham chiếu cũ. Kiểm hành vi tab mở từ tab hiện có vì trình duyệt có thể sao chép sessionStorage. |
| `clientMessageId` | UUID mỗi thao tác gửi. Giữ cùng ID và payload khi retry sau lỗi mạng. Đổi nội dung, phiên hoặc đối tượng thao tác thì tạo ID mới. Replay dựa vào khóa và fingerprint, trước khi kiểm lại lựa chọn đã tiêu thụ. |
| `runId` / `requestId` | ID của một lần gọi Agent. `projectChoice.requestId` trỏ tới kết quả làm rõ trước. ID được đối chiếu theo chủ, phiên và request thường mới nhất. |
| `interactionId` | Liên kết báo cáo và sự kiện của một việc nghiệp vụ. Đề xuất lượt chat thường mới tạo việc mới, kể cả khi tham chiếu hội thoại. Nút dự án có thể gắn vào việc của câu hỏi đã xác thực. Sửa cùng nháp gắn request vào việc của nháp nếu có, thay đối tượng tạo việc mới. Không dò tập các việc đang chờ để suy ra ID. |
| `selectedDraft.id / version` | Cặp UUID và số nguyên dương của bản nháp đang chọn. Sau khi cập nhật, UI lấy version server trả về. Xác nhận/sửa đồng thời cạnh tranh bằng khóa dòng và version hiện hành. |
| `chatMode` | Đề xuất cột `agent_request_contents.chat_mode` nullable, giá trị `chat` hoặc `draft_edit`. Xác định phía server từ request. Nút chọn dự án thuộc `chat`. `NULL` là lượt legacy, vẫn hiển thị, không hồi sinh câu hỏi đang chờ cũ. Chỉ bổ sung cột và check constraint. |
| `durationMs / guardRuns` | Thời gian request đo phía server, gồm thời gian kiểm tra và chạy Agent. Request mới chỉ ghi một mẫu `execution` khi vào guard. Precheck có thể dừng trước Classifier/Judge. Replay hoặc lỗi xác thực/kiểm phiên trước guard có thể không có mẫu mới. |

## 3. Contract đề xuất để duyệt trước BE

UUID dùng định dạng như schema hiện tại, thời gian dùng ISO UTC, cursor là chuỗi opaque. Route riêng tư giữ `Cache-Control: no-store`.

| Endpoint | Request | Response |
|---|---|---|
| `POST /api/agent/chat` | `message` bắt buộc, trim 1–1000 ký tự. `conversationId?:UUID`, `clientMessageId?:UUID` như hiện tại, FE User mới luôn gửi khóa. `context?` dùng union hiện hành. `history?` nhận theo schema cũ, tối đa 8 tin, dùng cho vai ngoài User như hiện tại. Với User backend lấy lịch sử từ phiên. `projectChoice?:{requestId:UUID,projectId:UUID}` và `selectedDraft?:{id:UUID,version:int>=1}` loại trừ nhau. `projectChoice` yêu cầu `conversationId`, không gửi `context` song song. | `200 AgentChatResult` giữ `kind,runId,conversationId?,message,steps,sources` và field hiện tại theo kind. `clarification.choices?` vẫn là lựa chọn dự án. Request mới bỏ sinh `interactionChoices`. Với User, `conversationId` trả về là phiên của thao tác hiện tại, kể cả khi nháp thuộc phiên khác. |
| `GET /api/agent/history` | Phiên User, `before?,limit?,conversationId?`. `limit` mặc định 30, tối đa 100. | `200 AgentPage<HistoryEvent> & {activeClarification?:{requestId:UUID,choices:{id:UUID,label:string}[]}|null}`. `items` vẫn là lịch sử tài khoản theo trang. Khi có `conversationId`, server kiểm phiên và trả snapshot câu hỏi còn hiệu lực, độc lập với trang. FE gọi lại sau stale/version conflict. |
| `GET /api/agent/drafts/pending` | Phiên User, `cursor?,limit?`, mặc định 30, tối đa 100. | `200 AgentPage<AgentActionDraft>`. Chỉ draft đúng chủ, payload hợp lệ, `pending`, `expiresAt > now`. Xếp `createdAt DESC,id DESC`, cursor theo cặp đó. Cho thấy cả nháp ngoài trang lịch sử và nháp legacy thiếu `interactionId`. |
| `GET /api/agent/interactions/pending` | Query và quyền hiện có. | Endpoint tương thích cho FE cũ. Giữ shape `PendingInteraction` đối với nháp đã liên kết. Ngừng trả việc chỉ chờ nhập và lượt lỗi. FE mới chuyển sang endpoint theo draft. |
| `PATCH /api/agent/drafts/:id` và `POST /api/agent/drafts/:id/confirm` | `AgentDraftUpdate` hoặc `{version}` như hiện tại. | Giữ response và quy tắc ghi nghiệp vụ, chống xác nhận trùng, audit và SSE. |

### Quyền

| Vai | Chat Agent | Lịch sử/nháp chờ của tính năng này | Thao tác trên bản nháp |
|---|---|---|---|
| Guest | RAG công khai theo tool hiện hành | 401 khi chưa đăng nhập | 401 |
| User | Tool công khai và dữ liệu/nghiệp vụ của mình, phiên theo chủ | Chỉ của chính mình | Chỉnh, hủy, xác nhận nháp góp/bàn giao của mình, kiểm lại quyền nghiệp vụ |
| Verifier | Luồng hồ sơ xác minh theo quyền hiện tại | 403 trên hai API lịch sử/nháp dành cho User | Chỉnh, hủy, xác nhận nháp xác minh được phép theo luồng hiện hành |
| Admin | RAG công khai theo tool hiện hành | 403 trên API dành cho User, xem qua API AI Usage riêng | Không cấp quyền sửa/xác nhận nháp từ vai Admin |

**Lỗi.** `400 BAD_REQUEST` cho UUID, cursor, kiểu dữ liệu hoặc tổ hợp field sai. `404 AGENT_CONVERSATION_NOT_FOUND` cho phiên thiếu, sai chủ hoặc hết hạn. `404 AGENT_DRAFT_NOT_FOUND` cho nháp thiếu hoặc khác chủ. `409 AGENT_INTERACTION_CHANGED` cho lựa chọn cũ, khác phiên hoặc ID dự án không thuộc danh sách. `409 AGENT_DRAFT_VERSION_CHANGED`, `AGENT_DRAFT_EXPIRED` hoặc `AGENT_DRAFT_CANCELLED` theo kiểm tra nháp hiện hành. Giữ `AGENT_MESSAGE_PENDING`, `AGENT_MESSAGE_CONFLICT`, `AGENT_MESSAGE_FINISHED`, mã timeout và lỗi guard hiện hành. Khi cùng phiên đang chạy một tin chat thường khác, trả 409 `AGENT_MESSAGE_PENDING` để không đảo thứ tự ngữ cảnh. FE giữ chữ đang gõ và cho tải lại khi xảy ra xung đột.

Ví dụ tin thường sau reload

```json
{
  "message": "Hoa Mai",
  "conversationId": "90000000-0000-4000-8000-000000000001",
  "clientMessageId": "90000000-0000-4000-8000-000000000002"
}
```

Ví dụ request khi bấm nút chọn dự án

```json
{
  "message": "Hoa Mai",
  "conversationId": "90000000-0000-4000-8000-000000000001",
  "clientMessageId": "90000000-0000-4000-8000-000000000003",
  "projectChoice": {
    "requestId": "90000000-0000-4000-8000-000000000004",
    "projectId": "90000000-0000-4000-8000-000000000005"
  }
}
```

Ví dụ request khi đã vào chế độ sửa

```json
{
  "message": "Đổi thành 5 thùng",
  "conversationId": "90000000-0000-4000-8000-000000000001",
  "clientMessageId": "90000000-0000-4000-8000-000000000006",
  "selectedDraft": {"id": "90000000-0000-4000-8000-000000000007", "version": 1}
}
```

Ví dụ response sửa nháp cùng đối tượng

```json
{
  "kind": "action_draft",
  "runId": "90000000-0000-4000-8000-000000000008",
  "conversationId": "90000000-0000-4000-8000-000000000001",
  "message": "Bạn kiểm tra bản nháp rồi xác nhận.",
  "steps": [],
  "sources": [],
  "draft": {
    "id": "90000000-0000-4000-8000-000000000007",
    "version": 2,
    "type": "create_contribution",
    "expiresAt": "2026-12-09T10:15:00Z",
    "target": {
      "projectId": "90000000-0000-4000-8000-000000000005",
      "projectName": "Hoa Mai",
      "needItemId": "90000000-0000-4000-8000-000000000009",
      "needLabel": "Nước uống",
      "unit": "thùng",
      "needKind": "goods"
    },
    "input": {"quantity": 5}
  }
}
```

## 4. Checklist triển khai và kiểm chứng

### Bước 1 · Chốt contract và giữ đường nâng cấp

- [x] Ghi mã commit của bản dùng để đo đường cơ sở local. Đo theo nhóm và cách đo ở Bước 5 trước khi sửa luồng. Dùng dữ liệu thử nghiệm riêng và giữ các kết quả eval đã có.
- [x] Cập nhật `docs/api-contract.md` trước logic. Đồng bộ các mục chat, lịch sử User, dashboard và đoạn mô tả Judge hai lượt. Liên kết [SCRUM-61](https://phaman0301.atlassian.net/browse/SCRUM-61), [SCRUM-62](https://phaman0301.atlassian.net/browse/SCRUM-62), [SCRUM-78](https://phaman0301.atlassian.net/browse/SCRUM-78) từ contract hiện có. Tag thay đổi đang triển khai cho đến khi FE và BE cùng kiểm qua.
- [x] Cập nhật `packages/domain/src/agent.ts` và `be/src/modules/chat/agent.schema.ts` với `projectChoice`, `AgentHistoryPage` và schema tương ứng. Giữ parse `interactionId`, `expectedInteractionVersion`, `resolvesRequestId` cho caller cũ gửi đích rõ ràng. Tiếp tục đọc response lưu sẵn và telemetry legacy. FE mới bỏ gửi ba trường cũ trong đường chuẩn.
- [x] Thêm ca vào `be/tests/integration/agent-schema.test.ts` cho DTO cũ, request mới hợp lệ, trường loại trừ nhau và thiếu phiên khi bấm nút. Chạy `node --test be/tests/integration/agent-schema.test.ts`.

> **Kết quả Bước 1:** Ghi mã commit đường cơ sở `058adab` (`dirty: false`), tạo runner `be/scripts/benchmark-agent-routing.ts` dùng PGlite tách biệt và giữ nguyên toàn bộ log eval cũ. Đã cập nhật `docs/api-contract.md` trước khi viết logic BE, đồng bộ DTO/schema và chạy `node --test be/tests/integration/agent-schema.test.ts` đạt **7/7**.

### Bước 2 · Bỏ tự Phân luồng và nối đúng phiên

- [x] Thêm `chatMode` vào `be/src/infrastructure/database/schema.ts` và migration Drizzle kế tiếp `0039` nếu journal vẫn dừng ở `0038`. Tạo qua `npm.cmd run db:generate -w gomnang-api -- --name agent_chat_mode`. Rà SQL, snapshot, journal và test nâng DB có dữ liệu. Kiểm khởi động trên DB local đã áp migration. Phối hợp triển khai migration cùng BE theo quy trình deploy DB vì startup kiểm journal.
- [x] Trong `agent-history.repository.ts`, thêm truy vấn ngữ cảnh theo `actorId`, `conversationId`, `chatMode='chat'`. Dùng `safeHistoryText`, chặn việc lấy lịch sử phiên khác và dựng cùng snapshot `activeClarification` cho GET và kiểm nút chọn. Backend giới hạn dữ liệu trước khi truyền vào guard.
- [x] Trong `agent-telemetry.repository.ts`, giữ `replayAgentMessage`, phiên, content và request tracking. Kiểm lựa chọn và lấy snapshot ngữ cảnh trước khi insert request mới, dưới cùng cơ chế khóa User/phiên. Kiểm request thường đang chạy trong phiên với cửa sổ 330 giây từ `startedAt` (timeout tối đa 300 giây cộng thời gian dọn trạng thái). Request treo cũ không khóa phiên vô thời hạn. Giữ fingerprint legacy cho request đã lưu và thêm định danh phiên/lựa chọn cho request theo contract mới bằng định dạng fingerprint có phiên bản. FE gửi lại đúng payload khi retry. Gắn mode vào bản ghi mới.
- [x] Trong `chat.route.ts` và `agent-interactions.repository.ts`, thay `resolveInteraction` bằng phân giải **ID tường minh** dành cho caller cũ và chọn nháp. Xóa truy vấn pending khỏi đường gửi chat, lần chạy guard Phân luồng, lời gọi model `NEW/ASK/số thứ tự` và nhánh trả lựa chọn việc mới. Gọi `runAgent` một lần. Trong `chat.agent.ts` giới hạn callback ghi mẫu mới ở `execution`. Giữ parser/hiển thị cũ trong `chat.guard-metadata.ts`, DTO AI Usage và `ActivityDashboard.tsx`.
- [x] Bổ sung test trong `agent-history.test.ts` và HTTP Agent. Kiểm cùng phiên tiếp tục được, khác phiên/cùng tài khoản không lẫn ngữ cảnh, câu cũ đóng sau chủ đề mới, nút cũ hoặc khác phiên trả 409, retry nút đúng payload replay, gửi trùng/đồng thời không tạo thêm request hay dùng lại lựa chọn. Spy guard cho tối đa một lần và model không nhận prompt chọn việc. Kiểm `BLOCK`, `CLARIFY`, lỗi guard không gọi tool.

> **Kết quả Bước 2:** Sinh migration `be/drizzle/0039_agent_chat_mode.sql` (journal index 39, tổng 40 bản ghi) với cột `chat_mode` nullable và check constraint `agent_request_chat_mode_valid`; test nâng PGlite có dữ liệu từ `0038` lên `0039` và kiểm `requireCurrentMigrations` đạt. `sessionHistory` lọc lượt chưa trả lời/từ chối/đoạn làm rõ đã đóng, che secret qua `safeHistoryText` và giới hạn qua `selectHistory` (tối đa 3 cặp, 1.000 ký tự/lượt, 4.000 ký tự tổng) trước khi vào Guard. Fingerprint `v2:` phân biệt theo phiên & `projectChoice` trong khi tương thích ngược với bản ghi cũ; cửa sổ khóa tin đang chạy 330 giây hoạt động đúng. Spy HTTP xác nhận mỗi lượt chỉ gọi Guard 1 lần (`execution`) và không gửi prompt `Phân loại tin hiện tại`.

### Bước 3 · Chỉ hiển thị nháp còn hạn và sửa đúng nháp

- [x] Trong `agent-history.repository.ts` và `chat.route.ts`, thêm route phân trang theo bản nháp. Tái sử dụng kiểm chủ và TTL. Route cũ chỉ trả nháp còn hạn có liên kết. Dữ liệu `failed/awaiting_input` vẫn được đọc qua lịch sử và Admin. Kiểm API khi Agent model tắt.
- [x] Trong `agent-actions.service.ts`, bỏ tự dò bản nháp cho User khi thiếu `selectedDraft`. Với câu sửa thiếu lựa chọn, hướng dẫn mở đúng nháp. Tái sử dụng `ownDraft`, `pendingDraft`, `editedDraft`, `sameTarget` và kiểm quyền của tool hiện có. Lưu nháp mới với ID/việc riêng khi đổi đối tượng, trong cùng transaction với việc liên kết request. Giữ quy tắc của Verifier hiện có ở các đường caller riêng.
- [x] Với sửa nháp, `beginAgentRequest` ghi lượt riêng mà không chuyển việc của nháp cũ sang `running`. Khi cập nhật thành công cùng đối tượng, ghi sự kiện và gắn lượt vào việc của nháp nếu có. Với nháp thay đối tượng, gắn request vào việc mới. `finishAgentRequest` chỉ ghi kết quả lượt cho lỗi/hỏi lại của chế độ sửa, tránh làm mất trạng thái chờ của nháp cũ. Rà `agent-interactions.repository.ts` và `admin.agent-activity.repository.ts` để trạng thái hoạt động mới phản ánh câu hỏi còn hiệu lực và draft thật sự còn chờ. Giữ cách đọc trạng thái của dữ liệu legacy.
- [x] Sửa/bổ sung `agent-actions.test.ts` cho hai nháp cùng tồn tại, sửa đúng version, đổi đối tượng vẫn giữ nháp cũ, thiếu lựa chọn không sửa nháp, thất bại/hỏi lại không làm mất nháp, sửa cạnh tranh với xác nhận, hai lần xác nhận chỉ ghi một kết quả. Chạy `node --test be/tests/integration/agent-schema.test.ts be/tests/integration/agent-history.test.ts be/tests/integration/agent-actions.test.ts be/tests/integration/agent-chat.test.ts be/tests/integration/agent-verifier.test.ts be/tests/integration/admin-agent-requests.test.ts`.

> **Kết quả Bước 3:** Thêm `GET /api/agent/drafts/pending` phân trang theo `(createdAt DESC, id DESC)` lấy cả nháp legacy thiếu `interactionId`, hoạt động kể cả khi Agent model tắt; endpoint tương thích `/api/agent/interactions/pending` chỉ trả việc có nháp còn hạn. Khi sửa nháp, `draftHistory` chỉ lấy lịch sử của đúng việc nháp mà không ép `context` dự án cũ; đổi đối tượng tạo nháp + việc mới và giữ nguyên nháp cũ; `BLOCK`/lỗi không đổi trạng thái nháp cũ; tranh chấp sửa–xác nhận cùng version chỉ cho một bên thắng và không ghi nghiệp vụ hai lần. Chạy nhóm 6 file test tích hợp Agent đạt **31/31**.

### Bước 4 · Widget theo phiên và thao tác rõ đích

- [x] Trong `fe/src/libs/api/chat.ts`, thêm tham số phiên cho history và hàm lấy trang draft chờ. Trong `ChatWidget.tsx`, giữ `conversationId` trong bộ nhớ và lưu theo tài khoản vào sessionStorage. Khi tài liệu vừa tải, chỉ khôi phục ID đã lưu nếu Navigation Timing báo `reload`. Lần tải tài liệu mới bỏ ID có thể được sao chép từ tab mở nó. Kiểm cả opener và thao tác Duplicate Tab trên Chromium. Không đưa archive tài khoản vào history của request.
- [x] Bỏ các nút chọn *việc* trong archive. Chỉ render nút dự án theo snapshot còn hiệu lực. Gửi `projectChoice` rõ đích, khóa nút trong lúc gửi, cập nhật snapshot sau response. Giữ các entry point truyền project/handover/verification context đã có và xử lý xung đột context khi đã chọn dự án.
- [x] Trong `ChatWidget.tsx` và `AgentDraftCard.tsx`, thêm nhóm thu gọn và thao tác **Sửa bằng chat**. Mở thẻ để xem và xác nhận không thay đổi chế độ compose. Chỉ gắn `selectedDraft` trong chế độ sửa. Khi sửa thành công hoặc thoát, xóa trạng thái sửa. Khi lỗi version/hết hạn, tải lại draft, giữ nội dung nhập để người dùng xem lại. PATCH và Confirm tiếp tục dùng version hiện hành.
- [x] Cập nhật `fe/e2e/agent-flow.spec.ts`. Thay ca cũ “tự quay lại việc A từ thiết bị khác” bằng kiểm reload cùng tab, tab mới độc lập, đổi chủ đề rồi gửi tên riêng, nút dự án chỉ hoạt động ở câu mới nhất, nhiều nháp và mở/sửa/xác nhận đúng nháp. Giữ hồi quy RAG, Verifier, Admin và các điểm mở từ Dashboard/trang dự án. Chạy `npm.cmd run test:e2e -- e2e/agent-flow.spec.ts`.

> **Kết quả Bước 4:** `ChatWidget` chỉ khôi phục `conversationId` từ `sessionStorage` khi `PerformanceNavigationTiming.type === 'reload'`, tự xóa khóa phiên sao chép trên cả tab mở qua `window.open` (có `opener`) và thao tác Duplicate Tab trên Chromium, đồng thời không gửi archive vào `history` của request User. Mục **Bản nháp chờ xác nhận** mặc định thu gọn (`aria-expanded="false"`), mở thẻ xem độc lập với chế độ **Sửa bằng chat**, giữ nội dung nhập khi xung đột version/hết hạn. Chạy `npm.cmd run test:e2e -- e2e/agent-flow.spec.ts` đạt **4/4** (59,6 giây).

### Bước 5 · Kiểm chứng và bàn giao

- [x] Chạy `npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run build` và Playwright mục tiêu. Đối chiếu Admin đọc request cũ với hai mẫu và request mới chỉ có `execution`. Xác nhận số liệu trên request thật local tách khỏi test dùng stub.
- [ ] Đo local trước/sau với cùng dữ liệu, model, cấu hình và trạng thái warm-up. Dùng ít nhất 10 lượt tuần tự cho mỗi nhóm và mỗi phiên bản, gồm chat có nháp chờ, câu trả lời bổ sung, sửa nháp chọn rõ, và chat không có nháp làm đối chứng. Ghi số lượt đạt cùng kết quả, số lần guard/model chọn việc, median, p95 (nearest rank), số lỗi và timeout. Báo thời gian cải thiện trên nhóm từng qua Phân luồng. Không lấy thời gian bỏ được từ một ảnh làm cam kết cho mọi request.
- [x] Đối chiếu BE schema, DTO, route, FE caller và dữ liệu cũ. Cập nhật `docs/api-contract.md` với trạng thái tích hợp, `AI_USAGE.md` với kết quả thực tế. Chạy `graphify update .` sau lần sửa cuối và kiểm kết quả.

> **Kết quả Bước 5:**
> - Kiểm thử tự động (stub/fixture tách biệt khỏi số đo model thật): `npm.cmd test` đạt **441/441** (`@gomnang/domain` 85/85, `gomnang-api` 309/309, `gomnang-web` 47/47); `npm.cmd run typecheck` đạt cả BE và FE; `npm.cmd run build` đạt (21/21 route); Playwright `e2e/agent-flow.spec.ts` đạt **4/4**. `admin-agent-requests.test.ts` đối chiếu Admin đọc đồng thời request legacy có `['routing','execution']` và request mới chỉ có `['execution']`.
> - Số liệu đường cơ sở trên model thật local trước khi sửa (`commit 058adab`, `qwen3:4b`, Classifier + Judge `qwen3:1.7b`, đã warm-up, log tại `be/evals/agent/results/routing-benchmark-baseline.jsonl`):
>   - `control-no-draft` (đối chứng không có nháp): 10/10 đạt, 10 lần guard (`0` `routing`), `0` model chọn việc, median `84.810 ms`, p95 `102.675 ms`, `0` lỗi, `0` timeout.
>   - `chat-with-pending-draft` (chat thường khi có nháp chờ): 10/10 đạt, **20 lần guard** (`10` `routing` + `10` `execution`), `0` model chọn việc, median `106.632 ms`, p95 `112.458 ms`, `0` lỗi, `0` timeout.
>   - `clarification-answer` (trả lời ngắn `"Hoa Mai"` nối câu hỏi): **0/10 đạt** (10/10 bị dừng ở guard `routing` trả `clarification`, median `925 ms`, p95 `11.796 ms` do `resolveInteraction` cũ chỉ truyền 1 lượt `assistant` lẻ nên `prepareGuardContext` bỏ lịch sử).
>   - `draft-edit-selected` (sửa nháp chọn rõ, dừng ở 7/10 lượt): 6/7 đạt, 7 lần guard (`0` `routing`), `0` model chọn việc, median `36.324 ms`, p95 `59.432 ms`, `1` lỗi (`503 AGENT_GUARD_UNAVAILABLE`), `0` timeout.
> - Lượt đo `after` trên Ollama + Classifier thật để chạy riêng sau theo quyết định của người dùng: từ thư mục `be`, chạy `node --env-file-if-exists=.env scripts/benchmark-agent-routing.ts --runs=10 --label=after`.

### Điểm kiểm tra khi duyệt triển khai

- Lịch sử tài khoản chứa cả hai phiên. Agent dùng đúng một phiên và chưa có quyền truy cập phiên người khác chỉ nhờ biết UUID.
- Hỏi sang chủ đề khác rồi gửi tên riêng. Câu hỏi trước đã đóng và nút cũ bị từ chối ngay cả khi replay một UI cũ.
- Retry sau khi câu hỏi đã tiêu thụ. Cùng khóa và payload trả kết quả cũ, khác payload trả lỗi xung đột.
- Hai nháp cùng chủ và một nháp legacy không có việc liên kết. Danh sách vẫn hiển thị đúng, sửa/xác nhận ý định rõ ràng và không ghi nghiệp vụ hai lần.
- Agent trả `BLOCK` hoặc timeout khi sửa. Nháp cũ vẫn chờ, bản ghi telemetry mới không sinh Phân luồng.

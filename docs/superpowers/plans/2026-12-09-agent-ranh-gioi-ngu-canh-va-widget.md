# Kế hoạch sửa ranh giới ngữ cảnh và trạng thái Widget Agent

> **Thực hiện:** Sau khi An duyệt kế hoạch, dùng `superpowers:executing-plans`. Kiểm từng bước rồi đánh dấu ô và ghi kết quả ngay trong kế hoạch.

**Mục tiêu** · Agent hiểu câu trả lời ngắn trong đúng chủ đề. Widget hiển thị đúng phiên, bản nháp và nút chọn theo trạng thái backend khi hết hạn hoặc mất kết nối.

**Kiến trúc** · Lưu `contextMode` từ Judge Xử lý cùng kết quả lượt chat User. Backend dùng nó để giới hạn lịch sử ở lượt sau. Widget đọc thời hạn của phiên đích và lựa chọn còn hiệu lực từ API history, lấy trạng thái nháp từ API pending. Tất cả đường gửi mới tiếp tục dùng tối đa một lượt Input Guard Xử lý.

**Nền tảng** · Tái sử dụng Express, Zod, DTO TypeScript chung, Drizzle/PGlite, Input Guard, cơ chế chống gửi trùng qua `clientMessageId`, React và Playwright hiện có.

**Spec** · Các lựa chọn An đã chốt trong trao đổi và [kế hoạch bỏ tự Phân luồng](2026-12-09-agent-bo-tu-phan-luong.md). Cơ sở đối chiếu là working tree của `An_ToiuuAgent`, HEAD `058adab`, có triển khai và migration `0039_agent_chat_mode` đang làm. An đã duyệt và bản sửa đã được kiểm chứng local.

## 1. Quyết định nghiệp vụ đã chốt

| Quyết định | Kết quả người dùng quan sát được |
|---|---|
| 1B · Phạm vi | Sửa ngữ cảnh backend và ba lỗi Widget về hết hạn phiên, nháp không còn hiệu lực và nút chọn cũ sau lỗi. Phạm vi là Agent User. Các phát hiện review về fingerprint legacy, liên kết việc khi đổi đối tượng và nhận diện lời sửa nháp nằm ngoài đợt này. |
| 2A · Phiên hết hạn | Khi đúng phiên đang mở hết hạn, giữ nội dung đã gõ, báo phiên hết hạn và để User bổ sung rồi tự gửi vào phiên mới. Tin lịch sử của phiên khác hết hạn chỉ bị loại khỏi lịch sử. |
| 3B · Nháp không còn chờ | Sau khi API xác nhận nháp đang mở đã biến mất khỏi danh sách chờ, đóng thẻ và thoát chế độ sửa. Nếu trước đó xác nhận bị mất phản hồi, User tự kiểm tra nghiệp vụ. Sự vắng mặt của nháp không đủ để suy ra kết quả xác nhận. |
| 4A, 7A · Lỗi khi gửi | Ẩn nút cũ trong lúc chưa rõ trạng thái. Chỉ hiện lại khi backend trả câu hỏi vẫn hoạt động. Nếu backend đã nhận lượt chat thường mới, câu hỏi cũ đã đóng, kể cả khi lượt mới timeout hoặc lỗi. Giữ nội dung và khóa gửi lại khi kết quả chưa rõ. |
| 5A · Đổi chủ đề | Lượt `standalone` mở mạch mới, kể cả khi Judge hoặc Agent hỏi thêm. Lượt `follow_up` tiếp tục mạch đang có. |
| 6B · Bị chặn | Đóng câu hỏi và nút chọn trước. Tin bị chặn vẫn đọc được theo chính sách lịch sử nhưng bị loại khỏi ngữ cảnh Agent và không tạo ranh giới `standalone`. Muốn quay lại câu hỏi vừa đóng, User diễn đạt lại đủ ý. |
| 8B · Dữ liệu cũ | Sau cập nhật, nội dung trước đó vẫn xem được trong thời hạn. Bắt đầu ngữ cảnh mới. Câu hỏi chọn dự án cũ mất hiệu lực và lượt đầu sau cập nhật cần đủ ý. |

## 2. Luồng dữ liệu và trách nhiệm

### 2.1 Ranh giới ngữ cảnh ở BE

1. Khi nhận chat thường của User, `beginAgentRequest` kiểm chủ, hạn phiên, khóa gửi lại và trạng thái lựa chọn trước khi ghi request. `sessionRows` lấy tối đa 12 lượt chat thường của đúng phiên theo `startedAt DESC, id DESC`. `sessionHistory` chọn tối đa 3 cặp từ đoạn hợp lệ. Tái sử dụng `safeHistoryText` và `selectHistory` để che nội dung nhạy cảm, giới hạn mỗi tin và tổng độ dài.
2. `runAgent` gọi guard hiện có. `chat.guard-policy.ts` ghi `metrics.judge.decision` và `metrics.judge.contextMode` sau khi parse kết quả Judge, kể cả `CLARIFY`. Route nhận các giá trị qua `guardSample`. `finishAgentRequest` lưu trường ngữ cảnh trong cùng giao dịch với nội dung và kết quả lượt. Giữ cách Agent dùng lịch sử của chính lượt theo quyết định Xử lý.
3. Đề xuất lưu `agent_request_contents.context_mode` dạng `text NULL`, có check constraint `standalone|follow_up`. Ghi mode cho chat thường User có câu trả lời hợp lệ và Judge `ALLOW` hoặc `CLARIFY`. Với `BLOCK`, `refused`, precheck chặn, timeout hoặc lỗi không có kết quả, cột để `NULL`. Đối với `projectChoice` đã được backend kiểm đúng câu hỏi và cho xử lý, giữ nó trong mạch bằng `follow_up` khi lưu ranh giới lịch sử. Đây là lựa chọn tường minh của User.
4. Khi duyệt lịch sử từ mới đến cũ, bỏ qua cả lượt bị từ chối hoặc chưa có lời đáp và đánh dấu các câu hỏi làm rõ cũ đã đóng. Với các lượt có lời đáp còn lại, dừng trước dòng thiếu mode theo quyết định bắt đầu ngữ cảnh mới sau cập nhật. Dừng sau mốc `standalone` hợp lệ gần nhất. Giữ cặp ở mốc đó nếu nó đủ điều kiện. Với cặp `clarification` đã đóng, bỏ cặp đó và vẫn tôn trọng mốc `standalone` của nó. Giữ các cặp đã trả lời phù hợp trong ranh giới còn lại. `draft_edit` không đi vào chuỗi chat thường.
5. `activeClarificationOf` chỉ xét lượt chat thường mới nhất trong phiên. Cần có kết quả `clarification`, câu trả lời và mode hợp lệ. Nếu chat thường mới hơn đã được ghi, hoặc bản ghi gần nhất là legacy thiếu mode thì trả `null`. Dùng chung hàm này để tạo snapshot GET và xác thực `projectChoice` trong POST, kể cả khi FE giữ nút cũ.

Ví dụ nghiệm thu. User nói **“Tôi muốn góp nước”**, Agent hỏi tên dự án. User chuyển sang **“Tôi muốn báo bàn giao”**, Judge trả `standalone` và Agent hỏi khoản góp nào. Khi User gửi **“Khoản 5 thùng nước”**, guard nhận lịch sử của việc bàn giao. Cặp hỏi chọn dự án cũ đã nằm ngoài mạch.

### 2.2 Trạng thái phiên và nháp trên FE

- **Hạn lịch sử và hạn phiên.** `conversationSnapshot` đọc `lastMessageAt` của đúng phiên thuộc User. Backend tính `conversationExpiresAt = lastMessageAt + 90 ngày`, cùng quy tắc retention hiện tại. Timer theo `archive[*].expiresAt` chỉ lọc tin cũ. Timer phiên dùng `conversationExpiresAt` để tải lại snapshot đến hạn, vì tin từ một tab khác có thể đã gia hạn phiên trên server. Với timer dài hơn giới hạn trình duyệt, mỗi lần thức kiểm thời gian rồi hẹn lại. Backend trả đúng lỗi 404 cho phiên hiện tại đã hết hạn thì xóa ID phiên và nút chọn, giữ chữ đang gõ, hiển thị thông báo và không tự gửi lại.
- **Danh sách nháp.** Chỉ áp dụng dữ liệu của lần tải pending đầy đủ và mới nhất. Nếu `viewedDraftId` hoặc `editingDraftId` không còn trong payload thành công, bỏ ID và bản sao cục bộ tương ứng, đóng thẻ, thoát chế độ sửa và giải phóng `confirmUncertain`. Nếu xác nhận đang chưa rõ kết quả, giữ thông tin hướng dẫn kiểm tra tại trang nghiệp vụ và chờ User tự mở. Khi tải danh sách lỗi, giữ trạng thái hiện có và cho tải lại. Đối chiếu `AgentDraftCard` để tránh phản hồi chậm của thẻ bị đóng ghi đè thẻ mới.
- **Nút chọn khi mất phản hồi.** Khi gửi tin chat thường, tạm ẩn các lựa chọn đang hiển thị. Nếu thành công, dùng kết quả hoặc snapshot của lượt mới. Nếu lỗi, tải lại snapshot của đúng phiên và áp kết quả mới nhất. Khi tải snapshot cũng lỗi, giữ nút ẩn và cho tải lại. `draft_edit` không đóng câu hỏi cũ. Dùng AbortController và kiểm ID phiên/lần gửi trước khi ghi state để GET trước đó không làm nút cũ xuất hiện lại.
- **Thử lại.** Giữ payload gốc và `clientMessageId` khi mất mạng hoặc hết thời gian phía client mà chưa có kết luận. Giữ lựa chọn đã bấm trong payload retry, ngay cả khi nút đã ẩn. Server tiếp tục replay kết quả cũ hoặc trả `AGENT_MESSAGE_PENDING` với cùng khóa. Nếu server xác nhận lượt đã kết thúc lỗi và chọn dự án cũ đã hết hiệu lực, giữ nội dung và hướng dẫn nhập lại đủ ý. Một lần gửi mới cần do User chủ động. Khóa mới chỉ dùng khi đã xác định đó là lượt gửi mới, sau khi đối chiếu trạng thái liên quan.

### Giá trị chính

| Giá trị | Nguồn và cách dùng |
|---|---|
| `contextMode` | Nhãn nội bộ lấy từ Judge Xử lý, lưu để tính ranh giới của lượt sau. `NULL` được xử lý theo loại kết quả. Chỉ đọc cho chat User của đúng phiên. |
| `activeClarification` | `{requestId, choices}` của câu hỏi hiện hành hoặc `null`. Dùng để render và kiểm lựa chọn đã gửi rõ đích. |
| `conversationExpiresAt` | ISO UTC, thời điểm hết hạn của phiên chỉ định trong GET, tính từ tin cuối theo quy tắc 90 ngày. Không suy ra từ mốc cũ nhất trong archive. |
| `viewedDraftId / editingDraftId` | Bản nháp đang xem hoặc đang chỉnh trong widget. Đối chiếu theo ID với payload pending sau mỗi lần tải thành công. |
| `clientMessageId` | UUID của một lần gửi có chủ ý. Khi chưa biết kết quả, retry dùng đúng UUID và payload ban đầu thay vì tạo lần gửi khác. |

## 3. API contract dự kiến

| Endpoint | Request, response và quyền |
|---|---|
| `GET /api/agent/history` | User đăng nhập. `conversationId?: UUID`, `before?: cursor`, `limit?: integer` mặc định 30, tối đa 100. `AgentHistoryPage` giữ `items: HistoryEvent[]`, `nextCursor: string|null`. Nếu gửi `conversationId` hợp lệ thuộc chủ, phản hồi có `activeClarification: AgentActiveClarification|null` và thêm `conversationExpiresAt: string` ISO UTC. Khi không gửi phiên, cả hai field snapshot đều vắng mặt. |
| `POST /api/agent/chat` | Giữ schema `AgentChatRequest`, gồm `conversationId?`, `clientMessageId?`, `projectChoice?`. Kết quả `AgentChatResult` hiện hành. `contextMode` là dữ liệu backend và không thêm vào public DTO chat. Server giữ thứ tự replay, kiểm đích rồi mới chạy Agent. |
| `GET /api/agent/drafts/pending` | User đăng nhập. Giữ query phân trang và `AgentPage<AgentActionDraft>`. Danh sách thành công là nguồn kiểm thẻ nháp hiện hành. |
| `PATCH /api/agent/drafts/:id`, `POST /api/agent/drafts/:id/confirm` | Giữ schema, quyền theo vai và kiểm chủ/version/TTL hiện hành. Thay đổi đợt này chỉ ảnh hưởng cách Widget đồng bộ sau khi danh sách pending thay đổi. |

| Vai | Quyền trong đợt này |
|---|---|
| User | Đọc snapshot của phiên thuộc mình, lịch sử và nháp theo tài khoản. Tiếp tục qua nút của câu hỏi đang hoạt động trong đúng phiên. |
| Guest | GET history/pending trả 401. Chat theo quyền hiện hành. |
| Verifier, Admin | GET history/pending dành cho User trả 403. Verifier tiếp tục luồng hồ sơ, Admin tiếp tục xem AI Usage theo quyền hiện hành. |

**Lỗi và xử lý FE.** Giữ `400 BAD_REQUEST` khi query sai, `404 AGENT_CONVERSATION_NOT_FOUND` cho phiên không có, sai chủ hoặc hết hạn, `409 AGENT_INTERACTION_CHANGED` cho nút chọn cũ, `409 AGENT_MESSAGE_PENDING` khi request đang xử lý, `409 AGENT_MESSAGE_FINISHED` khi lượt đã kết thúc lỗi và `409 AGENT_MESSAGE_CONFLICT` khi đổi payload với cùng khóa. Giữ timeout và lỗi guard hiện hành. Tiếp tục trả `Cache-Control: no-store` với snapshot riêng tư. Một lỗi 404 khác hoặc lỗi mạng không đủ để xóa phiên.

Ví dụ body khi gửi câu trả lời ngắn

```json
{
  "message": "Khoản 5 thùng nước",
  "conversationId": "90000000-0000-4000-8000-000000000001",
  "clientMessageId": "90000000-0000-4000-8000-000000000002"
}
```

Ví dụ `GET /api/agent/history?conversationId=90000000-0000-4000-8000-000000000001` sau khi lượt mới đã được nhận và đóng câu hỏi cũ. `items` vẫn theo trang lịch sử của tài khoản.

```json
{
  "items": [
    {
      "id": "90000000-0000-4000-8000-000000000003:0",
      "occurredAt": "2026-12-09T05:00:00.000Z",
      "role": "user",
      "kind": "message",
      "text": "Cho tôi xem các khoản đã góp",
      "interactionId": "90000000-0000-4000-8000-000000000004"
    }
  ],
  "nextCursor": null,
  "activeClarification": null,
  "conversationExpiresAt": "2027-03-09T05:00:00.000Z"
}
```

Ví dụ 404 nếu chính phiên đang mở hết hạn

```json
{
  "error": {
    "code": "AGENT_CONVERSATION_NOT_FOUND",
    "message": "Hội thoại không khả dụng. Hãy bắt đầu một lượt mới."
  }
}
```

## 4. Checklist triển khai và kiểm chứng

### Bước 1 · Chốt contract và DTO trước logic BE

- [x] Cập nhật mục Agent User trong `docs/api-contract.md`, đánh dấu thay đổi đang triển khai. Gắn [SCRUM-61](https://phaman0301.atlassian.net/browse/SCRUM-61), [SCRUM-62](https://phaman0301.atlassian.net/browse/SCRUM-62) và [SCRUM-78](https://phaman0301.atlassian.net/browse/SCRUM-78) theo contract hiện tại. Ghi trường snapshot, quyền, lỗi, ví dụ và cách xử lý dữ liệu cũ.
- [x] Trong `packages/domain/src/agent.ts`, bổ sung `conversationExpiresAt?: string` cho `AgentHistoryPage`. Rà `agent.schema.ts` và các caller của history/chat. Giữ request schema hiện có, rollout theo hướng BE mới có thể phục vụ FE cũ và FE mới chịu được response cũ thiếu field trong lúc chuyển bản.

> **Kết quả:** Đã cập nhật contract và DTO trước logic BE.

### Bước 2 · Ghi ranh giới từ Judge Xử lý và tính snapshot ở BE

- [x] Viết ca đỏ trong `be/tests/integration/agent-history.test.ts`. Kiểm hai lượt `clarification` nối tiếp nhưng lượt thứ hai `standalone`, mạch cùng chủ đề `follow_up`, `CLARIFY` từ Judge, `BLOCK`/precheck, request đã nhận rồi lỗi, các lượt sửa nháp, nút legacy và nút cũ gửi lại. Rà fixture `be/tests/helpers/chat-fixture.ts` để test dùng verdict và metrics giống đường thật.
- [x] Thêm `contextMode` nullable vào `be/src/infrastructure/database/schema.ts`. Sinh migration bằng `npm.cmd run db:generate -w gomnang-api -- --name agent_context_mode`, dự kiến `0040` nếu journal vẫn dừng ở `0039`. Giữ SQL, snapshot và journal `0039` đã có. Kiểm nâng DB PGlite có lịch sử/nháp hiện hữu, cột để NULL cho dữ liệu cũ, check constraint và startup journal.
- [x] Trong `chat.route.ts`, lấy mode đã kiểm từ guard sample Xử lý và truyền qua tham số nội bộ riêng của `finishAgentRequest`. Trong `agent-telemetry.repository.ts`, lưu mode cùng nội dung kết quả, dùng lại luồng replay và khóa trước khi xác thực `projectChoice`. Không trộn mode nội bộ vào response JSON hoặc bản tóm tắt telemetry Admin.
- [x] Trong `agent-history.repository.ts`, mở rộng `SessionRow` và `sessionRows` để lấy mode. Sửa `sessionHistory` và `activeClarificationOf` theo Bước 2.1. Đổi `conversationSnapshot` trả cả hạn phiên và lựa chọn. Route GET ghép snapshot vào lịch sử. Kiểm GET của User khác bị từ chối và GET không gia hạn phiên.
- [x] Chạy `node --test be/tests/integration/agent-history.test.ts be/tests/integration/agent-chat.test.ts be/tests/integration/agent-schema.test.ts be/tests/integration/admin-agent-requests.test.ts`. Kiểm spy mỗi request mới tới guard chỉ chạy `execution`, dữ liệu cũ vẫn đọc được và không tự sinh `routing`.

> **Kết quả:** Ca ranh giới chủ đề tái hiện lỗi trước sửa. Sau sửa, 27/27 test BE mục tiêu và typecheck BE qua. Kiểm migration 0039/0040 trên PGlite có dữ liệu cũ và startup journal. HTTP ghi đúng một mẫu execution.

### Bước 3 · Sửa ba điểm đồng bộ giao diện

- [x] Viết ca đỏ trong `fe/e2e/agent-flow.spec.ts` với fixture/mock HTTP phù hợp. Mốc hết hạn của phiên khác không đổi `conversationId` đã lưu. Phiên hiện tại 404 giữ chữ đang gõ và không gửi tự động. Nháp đang mở biến mất sau refresh thì thẻ đóng. Thất bại tải pending giữ thẻ. Nút cũ ẩn khi lỗi và chỉ hiện lại theo snapshot backend.
- [x] Trong `fe/src/libs/api/chat.ts`, dùng DTO snapshot mở rộng qua `getAgentHistory`. Trong `ChatWidget.tsx`, tách cập nhật archive, session snapshot và pending draft để lỗi ở một lần đọc không ghi đè kết quả của lần đọc còn lại. Khi user/phiên đổi hoặc request cũ bị hủy, bỏ kết quả đến muộn.
- [x] Sửa hiệu ứng expiration trong `ChatWidget.tsx`. Dọn từng tin theo `expiresAt`. Tái kiểm phiên theo `conversationExpiresAt` và chỉ gọi `dropConversation` cho lỗi của chính phiên đang mở. Bảo toàn ô nhập và thông báo cho User. Kiểm cả timer bị cap trước hạn.
- [x] Sửa phần reconcile pending, `activeCard`, `editingDraft` và `confirmUncertain`. Dùng danh sách trả mới nhất để đóng nháp vắng mặt, xóa cache cũ, bỏ khóa soạn tin và giữ thông báo kiểm tra nghiệp vụ nếu xác nhận chưa rõ. Rà callback của `AgentDraftCard.tsx` theo ID thẻ còn mở.
- [x] Sửa `sendMessage`, trạng thái lựa chọn và **Thử lại**. Ẩn nút cũ khi gửi chat thường, đồng bộ bằng snapshot sau lỗi, giữ nguyên payload retry khi chưa rõ kết quả và chỉ áp snapshot còn khớp lần gửi/phiên. Kiểm lượt draft edit vẫn tách khỏi trạng thái câu hỏi thường.
- [x] Chạy `npm.cmd run test:e2e -- e2e/agent-flow.spec.ts`. Bổ sung ca reload cùng tab rồi trả bằng **“Hoa Mai”**, ca sang chủ đề mới cũng hỏi làm rõ, lỗi trước và sau khi server nhận, và retry không tạo trùng. Nếu Windows teardown lỗi, xác định test và lỗi teardown qua trace, báo kết quả thực tế.

> **Kết quả:** Playwright Agent 5/5, gồm ca reload rồi trả lời bằng Hoa Mai và ca mất mạng theo snapshot. Rà soát độc lập phát hiện nguy cơ gửi lượt mới khi kết quả còn chưa rõ. Widget giữ payload và khóa của lượt cũ cho Thử lại. Replay coi request treo quá cửa sổ 330 giây hiện có là đã dừng. Khi lần kiểm đúng hạn phiên lỗi, nút cũ vẫn ẩn trong lúc chờ snapshot mới.

### Bước 4 · Kiểm hồi quy và bàn giao

- [x] Chạy `npm.cmd test`, `npm.cmd run typecheck` và `npm.cmd run build`. Kiểm rõ không có lần gọi Judge bổ sung. Nếu chạy model thật local, ghi kết quả ca đổi chủ đề và câu trả lời ngắn tách khỏi fixture. Ghi thời gian đo nếu có dữ liệu và cấu hình đối chứng.
- [x] Đối chiếu contract, DTO, migration, route và cách FE gọi. Ghi rõ trạng thái local, migration cần áp trước startup BE trên DB dùng chung và kết quả tích hợp. Bổ sung kết quả thực tế trong `AI_USAGE.md` theo quy ước repo.
- [x] Chạy `graphify update .` từ gốc repo. Exit 0, tái tạo graph với 4.129 node. Graphify báo thiếu bộ phân tích SQL, nên kiểm SQL migration bằng test nâng cấp PGlite.

> **Kết quả:** Test domain/BE/FE 442/442. Các assertion HTTP bổ sung cho Judge CLARIFY và BLOCK chạy lại trong 3/3 ca tập trung. Playwright Agent 5/5. Typecheck BE/FE và production build (21/21 route) qua. Dùng fixture model và DB cô lập. Migration 0040 trên DB dùng chung và số đo Ollama thật thuộc đợt phát hành/đo riêng.

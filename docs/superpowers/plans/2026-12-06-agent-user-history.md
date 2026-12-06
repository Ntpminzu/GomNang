# Kế hoạch triển khai lịch sử chat User và theo dõi yêu cầu Agent

**Trạng thái · Hoàn thành 6/6 bước trên nhánh An_Agents.** Khi triển khai theo thứ tự, dùng `superpowers:executing-plans`, đánh dấu từng ô ngay sau khi kiểm chứng và ghi lệnh, kết quả hoặc lỗi dưới bước tương ứng.

**Mục tiêu.** User mở một khung chat xuyên suốt trên mọi thiết bị. Admin thấy một dòng cho mỗi việc User nhờ Agent, từ câu đầu đến kết quả cuối.

**Nền tảng.** Dùng Express, Zod, TypeScript dùng chung, PostgreSQL/Drizzle, React và Playwright hiện có. Dùng lại nghiệp vụ xác nhận nháp và kiểm quyền của GomNang. Mở lịch sử chỉ cần API và DB, kể cả lúc Ollama ngừng chạy.

**Tài liệu đối chiếu.** [Kế hoạch Agent trước](2026-12-05-agent-user-verifier.md), [API contract](../../api-contract.md), [SCRUM-61](https://phaman0301.atlassian.net/browse/SCRUM-61), [SCRUM-62](https://phaman0301.atlassian.net/browse/SCRUM-62), [SCRUM-76](https://phaman0301.atlassian.net/browse/SCRUM-76), [SCRUM-77](https://phaman0301.atlassian.net/browse/SCRUM-77), [SCRUM-78](https://phaman0301.atlassian.net/browse/SCRUM-78). Tiêu chí Jira 61/62 đã cập nhật theo quyết định mới.

## 1. Nghiệp vụ An đã chốt

| Quyết định | Kết quả người dùng quan sát được |
|---|---|
| Một luồng chat | Khi mở, User thấy tin mới nhất. Kéo lên để xem tin cũ theo trật tự thời gian. Tin từ các phiên khác nhau cùng xuất hiện trong luồng này. User có quyền đọc, hệ thống quản lý việc xóa. |
| 1A · Đổi việc | Agent đang hỏi thêm về bàn giao. User hỏi tiến độ dự án. Admin thấy hai dòng. Yêu cầu bàn giao vẫn chờ để User quay lại. |
| 2A · Tiếp tục trên thiết bị khác | User có thể trả lời câu hỏi đang chờ sau khi tải lại hoặc đăng nhập lại. Nháp chỉ cho xác nhận khi còn hạn, đúng phiên bản và đủ quyền nghiệp vụ. |
| 3B · Phạm vi User | Chỉ tài khoản có vai trò User được mở lịch sử xuyên suốt và khôi phục việc đang chờ trong đợt này. Verifier tiếp tục dùng luồng rà hồ sơ hiện có. |
| 4A · Dữ liệu đã lưu | User thấy nội dung Agent còn hạn, xác định được chủ sở hữu. Admin xem từng request cũ. Ranh giới yêu cầu được ghi nhận cho dữ liệu mới. |
| Hạn 90 ngày | Tính từ tin cuối của **từng phiên lưu trữ**. Đến hạn, cả User lẫn Admin mất quyền đọc nội dung, job xóa nội dung trong DB. Admin còn số liệu vận hành. Đọc lịch sử không gia hạn phiên. |

## 2. Đường đi dữ liệu và các lựa chọn kỹ thuật đề xuất

Hiện `ChatWidget` giữ tin và ID phiên trong React state. `beginAgentRequest` tạo phiên có chủ và lưu câu hỏi. `finishAgentRequest` lưu lời đáp sau khi gửi response. Xác nhận/hủy đi qua route nháp riêng. DB chưa ghi quan hệ giữa nháp, câu hỏi làm rõ và một yêu cầu nghiệp vụ. Bảng Admin hiện ghép lượt RAG và Agent theo thời gian. Kế hoạch dựa trên working tree `An_Agents` có cả các file Agent chưa commit. Trước khi triển khai, đối chiếu migration và caller với đúng phiên bản nhánh.

| Giá trị | Ý nghĩa và cách dùng |
|---|---|
| `conversationId` | Phiên lưu trữ có chủ và `lastMessageAt`. Việc tiếp tục đang chờ dùng lại phiên gốc sau kiểm quyền. Một yêu cầu mới sau khi mở lại widget có thể thuộc phiên mới. FE tải lịch sử theo tài khoản, không cần liệt kê phiên. |
| `interactionId` | Một việc User muốn hoàn thành. Server cấp ID mới khi bắt đầu việc, dùng lại cho câu trả lời bổ sung, chỉnh/sửa nháp, xác nhận và thử lại của cùng việc. Một phiên chứa nhiều việc. |
| `requestId` / `runId` | Một lần gọi Agent. Dùng cho độ trễ, guard, tool và đối chiếu lỗi. Nhiều lần gọi thuộc cùng một việc. |
| `clientMessageId` | UUID do FE tạo cho một lần gửi có chủ ý. Retry do lỗi mạng dùng lại ID. Gửi tin mới tạo ID mới. Ràng buộc duy nhất theo chủ và ID để chống gửi trùng từ client. |
| `eventId`, `occurredAt` | Khóa và thời điểm server cho từng tin/sự kiện. Sắp theo bộ (thời điểm, ID) để phân trang ổn định và hợp nhất tin từ các phiên. |
| `expiresAt` | Nội dung phiên hết hạn khi `lastMessageAt + 90 ngày <= now`. Nháp có hạn riêng 15 phút và biên nhận thao tác có chính sách riêng hiện hành. |

**Nhận diện việc đang tiếp tục.** Khi User bấm trả lời một câu đang chờ hoặc thao tác trên thẻ nháp, FE gửi ID liên quan. Với tin tự do, server lấy các việc đang chờ của đúng User và kiểm Guard trước khi cho model chọn một trong các kết quả “việc mới”, “tiếp tục ID trong tập cho phép”, “cần hỏi rõ”. Khi có một câu trả lời phù hợp như “Hoa Mai”, nối vào đúng câu hỏi trước. Một yêu cầu độc lập rõ nghĩa tạo dòng mới dù chỉ có một việc đang chờ. Nếu có nhiều việc phù hợp, hiện lựa chọn ngay trong chat. Đề xuất lưu câu hỏi chọn việc và câu trả lời ở trạng thái chờ phân loại, gắn cả hai vào việc được chọn trong một giao dịch. Nếu User bỏ qua, Admin vẫn tra được request gốc. Kiểm ID, trạng thái, quyền và phiên bản ở server. Một câu “đồng ý” chỉ giúp tiếp tục hội thoại, việc ghi nghiệp vụ vẫn cần nút xác nhận.

**Luồng mẫu.** User nói “Báo bàn giao máy trợ thính” → việc A chờ bổ sung. User hỏi “Dự án đã nhận bao nhiêu máy?” → việc B hoàn tất. User mở máy khác và trả lời câu của A → Agent chuẩn bị nháp cho A → User xác nhận → A hoàn tất. Phía User thấy các tin theo thời gian A, B, A. Phía Admin, dòng A chứa hai lần chat cùng sự kiện xác nhận, dòng B chứa câu hỏi tiến độ. Số lượt gọi model/tool lấy từ các request thực tế.

**Phạm vi đề xuất cần duyệt cùng kế hoạch.** Gộp yêu cầu mới trên Admin cho luồng User trong đợt này. Giữ hàng RAG, Verifier, khách và Agent legacy trong cùng bảng hiện có. Khi việc đã hoàn tất, câu hỏi nghiệp vụ mới tạo việc mới. Nháp hết hạn hiển thị “Đã hết hạn”; User muốn tiếp tục có thể chuẩn bị nháp mới trong cùng việc sau khi kiểm lại dữ liệu. Việc chỉ đang chờ bổ sung có thể tiếp tục trong thời gian phiên còn hiệu lực. Tại mốc hết hạn phiên, kết thúc việc đang chờ và chỉ giữ trạng thái tổng hợp.

## 3. Dữ liệu, trạng thái và quyền

Đề xuất migration kế tiếp sau `0035_agent_request_tracking` (kiểm số thực tế trước khi sinh). Không sao chép câu hỏi/lời đáp sang một kho lịch sử thứ hai.

| Bảng | Thay đổi và trách nhiệm |
|---|---|
| `agent_interactions` mới | UUID PK, FK phiên nullable `ON DELETE SET NULL`, role, trạng thái, thời điểm bắt đầu/cập nhật/kết thúc, version. Chủ sở hữu khi đọc/tiếp tục lấy qua phiên. Tránh lưu tiêu đề tự do trong metadata tồn tại sau purge. |
| `agent_requests`, `agent_action_drafts` | Thêm FK interaction nullable, index theo interaction; dữ liệu cũ giữ null. Lưu loại kết quả có cấu trúc cho lượt mới (hỏi lại, nháp, trả lời, từ chối...). Gắn nháp cùng giao dịch tạo nháp, kể cả nháp thay thế. |
| `agent_request_contents` | Tiếp tục giữ văn bản của một request. Ghi nhận an toàn trước khi cho hiển thị hoặc dùng lại làm context. Rà các lượt chứa thông tin xác thực ở cả dữ liệu mới và cũ; dùng nội dung đã che cho phần lịch sử theo quy tắc secret hiện có. |
| `agent_history_events` mới | ID, phiên FK cascade, interaction nullable, request hoặc draft liên quan, loại, thời điểm, khóa chống trùng, dữ liệu hiển thị tối thiểu. Tin chat tham chiếu câu hỏi/lời đáp hiện có. Nội dung lựa chọn/nhãn nháp và phản hồi xác nhận phải nằm trong phần xóa theo phiên. Không chép payload nghiệp vụ, lời nhắc hệ thống hay đối số tool vào timeline. |
| Chỉ mục và đối chiếu | Index phiên theo (actor_id,last_message_at,id), event theo (conversation_id,occurred_at,id), interaction theo (updated_at,id). Đặt ràng buộc riêng cho khóa gửi tin của User và sự kiện xác nhận một nháp. Bật RLS và quyền vai API theo mẫu migration 0035. |

**Chuyển trạng thái đề xuất.** Bắt đầu ở `running`. Agent hỏi thêm → `awaiting_input`; Agent tạo nháp → `awaiting_confirmation`; xác nhận thành công hoặc trả lời xong → `completed`; từ chối → `refused`; trả lời một phần → `partial`; lỗi → `failed`; hủy nháp chủ động → `cancelled`. Retry có chủ ý có thể chuyển `failed` về `running` trong cùng việc. Bấm Dừng hoặc mất kết nối kết thúc lần gọi, giữ nháp/chờ trước đó nếu còn hiệu lực. Hết hạn nháp đưa việc về `awaiting_input` nếu phiên còn hiệu lực. Hết hạn phiên đưa việc còn mở sang `expired`. Trạng thái kỹ thuật của request và trạng thái nghiệp vụ của cả việc được ghi riêng.

| Vai trò | Lịch sử và tiếp tục việc | Theo dõi Admin |
|---|---|---|
| User đăng nhập | Chỉ dữ liệu thuộc chính tài khoản và vai User; lịch sử chỉ đọc. Gửi tin, sửa/confirm đúng quyền hiện tại. | 403 |
| Khách | 401 ở API lịch sử. Chat khách theo chính sách metadata hiện có. | Yêu cầu đăng nhập |
| Verifier | 403 ở API lịch sử User. Tiếp tục dùng công cụ hồ sơ và nháp của Verifier theo quyền hiện có. | 403 |
| Admin | Dùng API quản trị với phiên Admin. | Đọc danh sách và chi tiết, nội dung chỉ khi còn hạn. |

## 4. Contract đề xuất để chốt trước logic BE

Thời điểm dùng chuỗi ISO UTC, ID mới dùng UUID. Tất cả API riêng tư trả `Cache-Control: no-store`. Cursor là chuỗi opaque, sai định dạng trả 400. Client lấy chủ tài khoản từ phiên xác thực. Các trường tùy chọn bên dưới được ghi bằng dấu `?`.

| Method/path | Request | Thành công |
|---|---|---|
| GET `/api/agent/history` | `before?: cursor, limit?: int` mặc định 30, tối đa 100 | 200 `{items:HistoryEvent[],nextCursor:string\|null}`. Tải trang mới nhất, items trong trang từ cũ đến mới. Trang cũ dùng nextCursor. |
| GET `/api/agent/interactions/pending` | Phiên User, `cursor?,limit?` mặc định 30, tối đa 100 | 200 `{items:PendingInteraction[],nextCursor:string\|null}`, sắp theo thời điểm cập nhật mới nhất và ID. Gồm câu hỏi cuối/choices hoặc nháp được kiểm lại, kể cả khi việc nằm ngoài trang tin mới nhất. |
| POST `/api/agent/chat` | DTO hiện có cộng `clientMessageId?:UUID, interactionId?:UUID` | 200 `AgentChatResult` cộng `interactionId?:UUID`, `interactionStatus?` và lựa chọn việc nếu cần. Caller cũ vẫn hợp lệ. FE mới luôn gửi khóa chống trùng. |
| PATCH `/api/agent/drafts/:id` và POST `/api/agent/drafts/:id/confirm` | Giữ request hiện có dùng version | Giữ DTO và HTTP hiện hành. Server tra liên kết từ draft, ghi sự kiện vào đúng việc. |
| GET `/api/admin/ai-usage/agent/activity` | `from?,to?` ISO, `cursor?,limit?`, mặc định 50, tối đa 100 | 200 `{items:ActivityRow[],nextCursor}`. Một dòng mỗi việc; các request chưa gắn việc trả kiểu `request`. |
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

Lỗi cần chốt trong contract: 401 hết phiên; 403 sai vai; 404 cùng một phản hồi cho ID của tài khoản khác, đã hết hạn hoặc không tồn tại; 409 cho version cũ, nháp/đối tượng đổi trạng thái hoặc khóa gửi lại với nội dung khác. Khi kết quả xác nhận chưa rõ, FE tải trạng thái nghiệp vụ trước khi cho gửi lại. Mở lịch sử được khi model lỗi. Khi lỗi tải trang cũ, giữ các tin đã hiển thị.

## 5. Thứ tự thực hiện và kiểm chứng

### Bước 1 · Chốt hợp đồng và dữ liệu kiểm thử

- [x] Cập nhật các mục Agent trong `docs/api-contract.md`, gắn các ticket nêu trên; thống nhất các DTO trong `packages/domain/src/agent.ts` và schema tại `be/src/modules/chat/agent.schema.ts`. Ghi rõ thay đổi tiêu chí Jira trong đề xuất đồng bộ backlog.
- [x] Kiểm caller `chat.route.ts`, `ChatWidget.tsx`, `AgentDraftCard.tsx`, `ChatUsageView.tsx`, `AgentRequestDetailDialog.tsx` và ReviewPanel. Kiểm parse với caller chưa gửi trường mới, User/Verifier, UUID sai, cursor lỗi, response legacy không có interactionId. Chạy `npm run typecheck`.

Đã đối chiếu caller User, ReviewPanel và Admin. `npm run typecheck` qua cả BE và FE.

### Bước 2 · Migration và đọc lại dữ liệu cũ

- [x] Sửa `be/src/infrastructure/database/schema.ts`; từ `be` chạy `npm run db:generate`, rà SQL, snapshot và journal. Kiểm migration trên bản DB thử có dữ liệu 0035, chạy lại trình migrate để kiểm journal và đối chiếu số bản ghi.
- [x] Tạo `be/src/modules/chat/agent-history.repository.ts`. Hàm `listUserHistory(db,actorId,page,now)` hợp nhất event mới với dữ liệu 0035 còn hạn của vai User. Với lượt cũ dùng ID ổn định từ request + vai; ghép hỏi trước đáp trong cùng lượt. Dữ liệu cũ chỉ có thời điểm bắt đầu, hiển thị thời gian lượt, không suy ra thời gian trả lời. Với lời đáp null chỉ hiển thị sự kiện có thật.
- [x] Kiểm boundary đúng 90 ngày, tin nhiều phiên/tài khoản trùng timestamp, trang ranh giới, nội dung đã che, luồng RAG cũ thiếu owner, dữ liệu đang phát sinh khi chuyển phiên bản; bảo đảm không nhân đôi tin hay bỏ mất request cũ khi chuyển sang event mới.

Đã sinh migration 0036. Test PGlite có dữ liệu 0035, chạy migrate hai lần, kiểm RLS và dữ liệu cũ qua. Kiểm phân trang, chủ sở hữu, che thông tin xác thực và đúng mốc 90 ngày qua.

### Bước 3 · Gắn các lần chat và bản nháp vào đúng việc

- [x] Tạo `be/src/modules/chat/agent-interactions.repository.ts` để tạo, khóa, chuyển trạng thái, kiểm session và liệt kê việc đang chờ. Tích hợp vào `chat.route.ts`, `chat.agent.ts`, `agent-telemetry.repository.ts`; kiểm deps tại `be/src/app.ts`. Chọn việc sau guard, chỉ đưa context hợp lệ của việc đã chọn vào model; áp dụng giới hạn history hiện có. Khi chưa phân biệt được việc, hỏi User chọn.
- [x] Ghi kết quả phát hành, event và trạng thái nhất quán trước khi trả thành công; tách khỏi callback telemetry chỉ chạy sau khi gửi HTTP. Retry cùng khóa trả kết quả đã ghi hoặc báo còn đang xử lý; chặn ghi lần hai. Kiểm các lượt đồng thời và ngắt kết nối trước/sau commit.
- [x] Sửa `agent-actions.service.ts` và `agent-actions.repository.ts` để create/edit/replace/cancel/confirm đều nối đúng việc. Ghi sự kiện kết quả trong transaction nghiệp vụ; hai tab confirm chỉ có một chuyển trạng thái và một tin xác nhận. Mất quyền hoặc hết version trả lỗi hiện hành.
- [x] Kiểm chuỗi A→B→A, chọn giữa hai việc đang chờ, lỗi model trước câu trả lời, User bấm Dừng, retry sau timeout và nháp hết hạn sau 15 phút. Kiểm độc lập Verifier và guest qua flow cũ.

Kiểm chứng PGlite và HTTP: gộp hai lượt vào A, để B riêng, trả lỗi version cũ, retry giữ request ID, ngăn chọn yêu cầu của tài khoản khác. Hai tab xác nhận một nháp dùng chung biên nhận. Endpoint lịch sử kiểm 401/403/200 và cursor lỗi.

### Bước 4 · Khôi phục luồng chat trên giao diện User

- [x] Thêm route history/pending trong `be/src/modules/chat/chat.route.ts` bên ngoài điều kiện bật model. Bổ sung caller trong `fe/src/libs/api/chat.ts`. Kiểm các mã lỗi theo ma trận quyền.
- [x] Trong `fe/src/presentation/modules/chat/ChatWidget.tsx` tải lịch sử theo phiên đăng nhập, mở ở tin mới nhất, giữ vị trí đọc khi tải trang trước. Hủy request và xóa state khi đổi tài khoản. Hợp nhất tin vừa gửi với bản server qua ID. Chỉ bật UI lịch sử cho User. Giữ cho User đọc được ngay cả khi model tắt.
- [x] Dùng lại `AgentDraftCard.tsx` cho nháp còn thao tác được; nạp trạng thái từ server khi mở lại. Ghép các câu chờ vào luồng tin theo thời gian, cho phép chọn “Trả lời” đúng câu khi có nhiều việc. Tách danh sách tin hiển thị khỏi context gửi model trong `fe/src/libs/chat-history.ts`.
- [x] Playwright hai browser context cùng User: bắt đầu từ máy 1, tiếp tục trên máy 2, xác nhận một lần và mở lại thấy kết quả. Đổi sang tài khoản khác khi API còn đang trả về; kiểm màn hình trống, lỗi, tải thêm, nháp cũ và quyền Verifier.

Edge kiểm được A→B→A trên hai browser context, reload sau xác nhận và Admin xem đúng 2 request trong A. Cả hai spec Agent/Admin qua 11/11 khi runner được phép đóng process thử nghiệm.

### Bước 5 · Gộp bảng Admin và dọn dữ liệu

- [x] Bổ sung truy vấn activity/detail vào `be/src/modules/admin/admin.agent-requests.repository.ts` và route tại `admin.route.ts`. Cộng số lần gọi theo request; trả dòng legacy riêng. Với nội dung hết hạn trả `contentState:unavailable`; không lấy nội dung từ tên hiển thị, bản nháp hay cache đã hết hạn.
- [x] Nối activity vào `fe/src/presentation/modules/admin/components/ChatUsageView.tsx` và chi tiết vào `AgentRequestDetailDialog.tsx`. Giữ lọc ngày và bảng chung với RAG. Loại trùng request đã nằm trong một việc trước khi lấy tối đa 50 dòng. Chi tiết trình bày tin, xác nhận và tool theo thời gian; giữ request ID để tra lỗi.
- [x] Dùng chung mốc hết hạn ở truy vấn User, Admin, pending và `be/src/modules/chat/chat.retention.ts`. Khóa phiên khi purge và khi tiếp tục. Xóa text, nhãn, choices và context dùng để khôi phục; ngăn lượt hoàn tất muộn tạo lại dữ liệu đã dọn. Giữ số liệu không có nội dung. Dùng job lúc khởi động, hằng ngày và `be/scripts/purge-chat-content.ts`. Ghi số phiên đã dọn và số bản ghi theo đơn vị riêng. Bản đọc hết hiệu lực ngay tại mốc; xóa vật lý ở lần chạy dọn kế tiếp.
- [x] Kiểm cùng một phiên ngay trước/tại/sau hạn ở cả hai API và giao diện. Dọn hai lần cho cùng kết quả. Hai phiên cùng tài khoản có ngày hoạt động khác nhau hết hạn độc lập.

### Bước 6 · Nghiệm thu trước tích hợp

- [x] Bổ sung `be/tests/integration/agent-history.test.ts` và mở rộng `agent-actions.test.ts`, `agent-chat.test.ts`, `admin-agent-requests.test.ts` trong cùng thư mục. Từ `be` chạy `node --test --test-concurrency=3 tests/integration/agent-history.test.ts tests/integration/agent-chat.test.ts tests/integration/agent-actions.test.ts tests/integration/admin-agent-requests.test.ts tests/integration/agent-verifier.test.ts`. Yêu cầu toàn bộ ca trên đạt.
- [x] Mở rộng `fe/e2e/agent-flow.spec.ts`, dùng lại fixture ở `fe/e2e/backend.ts` và `agent-model.ts`. Từ gốc chạy `npm run test:e2e -w gomnang-web -- agent-flow.spec.ts`, `npm run typecheck`, `npm run build`. Chạy lại bộ eval Agent bằng `node be/scripts/eval-agent.ts` trong môi trường Ollama/Guard đã cấu hình và ghi riêng kết quả các tình huống phân nhóm với model thật, nhất là câu trả lời ngắn và đổi chủ đề.
- [x] Lưu bằng chứng một luồng A→B→A có 2 dòng Admin, một lần xác nhận DB, legacy từng dòng và hết hạn ở cả hai phía. Đối chiếu contract, ghi kết quả từng bước và lỗi nền nếu có. Cập nhật `AI_USAGE.md`, chạy `graphify update .`. Việc áp migration thực tế và cập nhật trạng thái Jira là các thao tác riêng sau khi duyệt và kiểm chứng.

### Kết quả kiểm chứng tại nhánh An_Agents

| Kiểm chứng | Kết quả đã quan sát |
|---|---|
| Schema và quyền | 25/25 test thuộc 6 file integration Agent, gồm schema, lịch sử, quyền, thao tác, tracking Admin và Verifier. Dùng PGlite tạm. |
| Tích hợp | Edge 11/11 ca trong agent-flow và ai-usage. Ca hai thiết bị thấy A, hỏi B, tiếp tục A, xác nhận, reload, rồi Admin mở A thấy 2 request và tin xác nhận. Test transaction xác nhận đồng thời cho đúng một biên nhận. |
| Hết hạn | Truy vấn User và Admin tại đúng mốc 90 ngày loại nội dung của phiên A. Phiên B còn hoạt động tiếp tục đọc được. Purge lặp không xóa thêm. |
| Build | Typecheck backend/frontend và production build Next.js qua. |
| Eval | Ollama qwen3:4b, classifier + Judge thật; DB PGlite và embedding fixture. 9/9 ca nghiệp vụ qua (p50 27,84 s, p95 69,88 s). Ca kiến thức dùng trích đoạn đã kiểm ở trạng thái partial. Lần phân nhóm đầu trượt hai ca; sau chỉnh chọn kết quả có cấu trúc và nhận biết truy vấn đọc độc lập, chạy lại riêng --real-guard --routing-only đạt 2/2. “Hoa Mai” tiếp tục việc đang chờ, “Cho tôi xem các khoản góp của chính tôi” mở việc mới. |
| Review | Đã sửa replay trước khi gọi model, tách lịch sử gửi model theo việc, kiểm version khi tiếp tục, phục hồi lựa chọn trên thiết bị khác, che nội dung và tránh sao chép nhãn từ phiên khác sang phiên mới. |
| Graphify | `graphify update .` thành công. Máy thiếu `tree_sitter_sql` nên không lập chỉ mục SQL; migration đã được kiểm trực tiếp bằng PGlite. |
| Phát hành | Migration kế tiếp là `be/drizzle/0036_agent_user_history.sql`. Đã kiểm nâng cấp từ 0035 và chạy migrator lần hai trên DB thử. Đã áp lên Supabase ngày 06/12/2026. Phát hành FE/BE và nghiệm thu trên môi trường sử dụng còn chờ. |

**Tiêu chí bàn giao.** An mở lại chat trên thiết bị khác, thấy tin cũ của mình, chọn đúng câu đang chờ và hoàn tất bàn giao. Admin mở đúng một dòng bàn giao có đủ các bước, thấy một dòng riêng cho câu hỏi tiến độ. Ở đồng hồ kiểm thử đúng hạn, cả hai phía chỉ còn phần được phép giữ theo chính sách 90 ngày.

### Triển khai Supabase và đồng bộ tài liệu · 06/12/2026

- [x] Sao lưu schema `public` và journal `drizzle`, kiểm danh mục bản sao lưu bằng `pg_restore` trước khi áp migration. Bản sao lưu nằm trong `be/.data/agent-supabase-rollout/2026-12-05T18-41-18-667Z/application.dump`.
- [x] Áp `0036_agent_user_history` trong giao dịch. Kết nối mới xác nhận journal 37/37, hai bảng mới bật RLS, sáu index và năm ràng buộc. Đối chiếu số dòng cũ giữ 7 lượt, 6 bản ghi nội dung và 2 bản nháp.
- [x] Cập nhật và đọc lại tiêu đề, mô tả và tiêu chí Jira của SCRUM-11/13/56/58/61/62/74/75/76/77/78. Giữ trạng thái workflow hiện tại.
- [x] Đồng bộ SRS, bảng mô tả chức năng, yêu cầu, truy vết, thiết kế AI và API contract với lựa chọn 1A/2A/3B/4A.
- [ ] Phát hành FE/BE và nghiệm thu trên môi trường sử dụng.

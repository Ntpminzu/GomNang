# Kế hoạch triển khai dashboard Theo dõi AI cho Admin

> Khi An duyệt, dùng superpowers:executing-plans để thực hiện theo thứ tự. Đánh dấu từng ô sau khi kiểm chứng, ghi lệnh và kết quả thực tế dưới bước tương ứng.

**Trạng thái ngày 07/12/2026** · Đã triển khai và kiểm thử trong workspace. Theo yêu cầu của An, bỏ qua các thao tác Jira.

**Mục tiêu** · Admin nhìn một bảng để tìm yêu cầu, mở được hội thoại theo `interactionId` và xác định từng request mất thời gian ở Classifier, Judge hay tool.

**Thiết kế đã duyệt** · [Bản HTML mô phỏng](../../../.tmp/admin-ai-usage-preview.html) và quyết định 1A–6A dưới đây. Bản HTML nằm ở vùng tạm của workspace.

**Kiến trúc đề xuất** · Backend hợp nhất và phân trang dữ liệu ở một endpoint dành cho dashboard. Chi tiết dùng các route theo loại hiện có, bổ sung telemetry riêng cho Agent.

**Nền tảng** · Dùng Express và middleware Admin hiện có để giữ RBAC, Zod để kiểm input, Drizzle/PostgreSQL để lọc và phân trang trước khi trả về FE, TypeScript dùng chung cho DTO, các thành phần Table/Dialog hiện có để giữ hành vi bàn phím. Dùng PGlite và Playwright cho kiểm thử.

## 1. Nghiệp vụ An đã chốt

| Quyết định | Hành vi cần đạt |
| --- | --- |
| 1A · Một bảng | Gộp Agent, RAG và đánh giá hồ sơ. Một dòng cho mỗi `interactionId` của User. Agent chưa có ID nhóm, Verifier, khách, RAG và đánh giá hồ sơ hiện theo lượt. |
| 2A · Thời gian và số đo | Xếp theo cập nhật gần nhất, gồm sửa/hủy/xác nhận nháp. Classifier, Judge và thời gian toàn request lấy từ cùng request chat gần nhất của việc. Tool tóm tắt cả yêu cầu. Mở chi tiết để xem số đo của từng request và mốc thao tác riêng. |
| 3A · Bốn thẻ riêng cho Agent User | Việc mới tính theo lúc tạo. Việc đang chờ tính tại lúc xem. Đã xử lý tách đã trả lời/đã ghi nghiệp vụ. Lỗi kỹ thuật tính theo mốc kết quả. Ghi rõ mẫu đếm và mốc đo ở từng thẻ. |
| 4A · Dữ liệu cũ và hết hạn | Giữ metadata còn lưu. Hội thoại Agent hết hạn sau 90 ngày tính từ tin cuối của từng phiên. Tiêu đề hết hạn hiện “Nội dung đã hết hạn”. Tầng biết đã bỏ qua hiện “Chưa chạy”, tầng thiếu telemetry hiện “Chưa có số đo”. |
| 5A · Chỉ số kỹ thuật thu gọn | Hiện p50/p95 tổng thời gian request, số mẫu và token khi có số đo. Classifier/Judge và tool hiện ở bảng và chi tiết. |
| 6A · Đồng bộ trước khi code | Sau khi duyệt kế hoạch, cập nhật tiêu chí Jira, schema/DTO và API contract trước logic backend. Đồng bộ tài liệu và ghi bằng chứng. Chuyển trạng thái ticket theo kết quả kiểm thử và nghiệm thu. |

## 2. Những gì code hiện tại cung cấp

| Thành phần | Nguồn dữ liệu và tác động |
| --- | --- |
| Đồng hồ dashboard | `admin.service.ts/resolveAiUsageRange` có 24 giờ, 7 ngày, 30 ngày và ngày tùy chọn tối đa 92 ngày theo giờ Việt Nam. Dùng lại khoảng nửa mở `[from,to)`. |
| Agent | `agent_interactions` có thời điểm và trạng thái. `agent_requests` có role, outcome kỹ thuật và số tool theo quy ước cũ. `agent_request_steps` có chi tiết từng lần gọi tool. Chưa có tổng thời gian request hoặc telemetry Guard được lưu cho Agent. |
| Guard Agent | `resolveInteraction` có thể gọi Guard khi phân nhóm tin. `runAgent` gọi Guard khi xử lý. Cả hai đang tạo `newGuardMetrics()` riêng và bỏ kết quả đo sau xử lý. Một request có thể chạy cả hai lần. |
| Kết quả nghiệp vụ | `finishAgentRequest` và `draftEvent` đều có thể đưa việc về `completed`. Thống kê phải phân biệt trả lời với xác nhận đã ghi. Sau purge, nội dung và sự kiện có chữ bị xóa, nên cần lưu loại kết quả và mốc riêng nếu muốn tiếp tục thống kê. |
| RAG | `chat_requests` có Guard metadata, thời gian và mã kết quả. `chat_request_contents` có nội dung theo hạn riêng 90 ngày tính từ lúc bắt đầu lượt. RAG hiện thiếu role trong metadata nên trả `null`, hiển thị “Không ghi nhận vai trò”. |
| Đánh giá hồ sơ | `ai_requests` có loại `assessment`, kết cục, mã dự án và độ trễ assessment. Loại `assessment_eval` tách riêng. Hiển thị vai trò Verifier theo luồng nghiệp vụ ghi `assessment`. Chi tiết hiển thị dữ liệu vận hành của lượt, theo quyền hiện có. |
| Frontend | `AiUsagePage.tsx` hiện có các tab. `ChatUsageView.tsx` lấy nhiều nguồn rồi gộp trên FE. Bảng mới cần lọc trên BE trước phân trang để lấy đúng thứ tự khi một nguồn có nhiều hơn 50 lượt. |

## 3. Quy tắc kỹ thuật đề xuất để duyệt cùng kế hoạch

### 3.1 Thời gian, phạm vi và công thức

| Biến | Cách xác định |
| --- | --- |
| `asOf` | ISO UTC của lần tải trang đầu. Dùng với bộ lọc, trạng thái chờ và cursor. Mở chi tiết và kiểm quyền đọc nội dung dùng giờ máy chủ tại thời điểm đọc. |
| `activityAt` | Agent User dùng `interaction.updatedAt`; Agent riêng lẻ và RAG dùng `startedAt`; assessment dùng `createdAt`. Sắp giảm dần theo `activityAt, rowKey`; giữ độ chính xác thời gian từ DB trong cursor. |
| `latestRequest` | Với Agent nhóm, lấy Agent chat request có `startedAt,id` mới nhất trong nhóm. Số đo lấy đúng request này kể cả khi chưa có số đo. Sự kiện xác nhận có thể làm `activityAt` mới hơn `latestRequest.startedAt`. |
| `requestCount`, `toolCount` | Đếm chat request thuộc cả việc. Đếm mọi bước tool có trace, gồm bị từ chối, để cột và chi tiết khớp nhau. Giữ số đếm của API cũ theo định nghĩa hiện hành. |
| `toolNames` | Tập tên tool khác nhau từ các trace của cả việc, theo thứ tự xuất hiện. UI hiện tên và số lần gọi. Chi tiết giữ status, mốc, thời gian và mã lỗi từng bước. |
| `durationMs` | Đồng hồ đơn điệu `performance.now()` ở handler Agent, tính từ lúc vào handler sau auth/validate đến ngay trước khi chốt ghi telemetry cuối lượt. Gồm phân luồng, Guard, LLM, tool và đợi xử lý trong handler. RAG dùng `latencyMs` hiện có. Assessment hiển thị độ trễ assessment đã đo, kèm nguồn đo trong chi tiết. |
| `guardRuns` | Một phần tử cho mỗi lần Guard thực chạy, tối đa hai phần tử trong luồng hiện tại, theo thứ tự `routing` rồi `execution`. Mỗi tầng chỉ lưu trạng thái, nhãn/quyết định, ms và mã lỗi đã chuẩn hóa. |
| `classifier`, `judge` | Ở bảng, nhãn lấy từ lần gần nhất mà tầng tương ứng đã chạy. Thời gian là tổng các mẫu ms của chính tầng đó trong request. Nếu có lần đã chạy nhưng thiếu thời gian, tổng hiển thị chưa có số đo. Chi tiết luôn hiện từng lần Guard để biết nhãn thuộc bước nào. |
| `latestTerminalKind`, `latestTerminalAt` | Kết quả cuối gần nhất của việc, ghi bền vững khi trả lời thành công, xác nhận ghi nghiệp vụ hoặc thất bại kỹ thuật. Retry cho kết quả cuối mới sẽ thay cặp cũ. Từ chối, hỏi thêm, kết quả một phần, hủy và chỉ tạo nháp có trạng thái riêng. |
| `newCount` | Đếm nhóm User có `startedAt ∈ [from,to)`. |
| `waitingInput`, `waitingConfirmation` | Đếm nhóm User còn trong hạn đọc và thực sự đang chờ tại `asOf`, trên toàn bộ việc còn hiệu lực. Nháp hết hạn chuyển sang chờ bổ sung theo cách diễn giải hiện có. Hiện chú thích “Tại thời điểm tải”. |
| `answered`, `committed`, `failed` | Đếm một lần theo kết quả cuối gần nhất của từng nhóm khi `latestTerminalAt ∈ [from,to)`. Xác nhận thành công được ghi trong cùng giao dịch nghiệp vụ. Một lỗi đã được giải quyết bằng kết quả thành công sau đó sẽ chuyển nhóm thống kê. |
| `sampleCount`, `p50Ms`, `p95Ms` | Tính bằng `percentile_cont` trên Agent chat request có thời gian đo được và `startedAt ∈ [from,to)`, gồm mọi vai. Không có mẫu trả count 0 và hai phân vị null. Token chỉ hiển thị khi có số đo toàn request. Snapshot hiện tại chưa có dữ liệu token Agent toàn request. |

### 3.2 Schema và dữ liệu đã có

- Đề xuất migration thêm `finished_at timestamptz`, `duration_ms integer`, `guard_runs jsonb`, `result_kind text`, `error_code text` vào `agent_requests`, đều nullable. Thêm `latest_terminal_kind text` và `latest_terminal_at timestamptz` nullable vào `agent_interactions`. Giới hạn duration không âm, cặp kết quả/mốc cùng null hoặc cùng có giá trị. Kiểm journal trước khi đặt số migration. Tại lúc đọc, migration cuối của workspace là `0037_account-lock-and-project-reports.sql`.
- Giữ dòng cũ và các quyền RLS hiện có. Thời gian Guard và tổng request trước migration giữ null. Không suy độ trễ từ thời gian tin hoặc cộng tool để thay tổng request.
- Backfill kết quả Agent cũ một lần từ bằng chứng chắc chắn. Nếu việc hoàn tất có sự kiện `confirm` thuộc nháp của việc, dùng mốc sự kiện. Nếu việc hoàn tất có request mới nhất `result.kind=reply` và `repliedAt`, dùng mốc trả lời. Nếu trạng thái `failed` và request mới nhất đã thất bại, có thể dùng mốc `updatedAt` hiện có của việc. Còn lại để null, ghi “Kết quả cũ chưa phân loại” khi chỉ có `completed`. Không quét văn bản để suy kết quả. Ghi số dòng backfill theo nhóm trong kết quả migration.
- Khi hết hạn, bảng danh sách và route chi tiết khóa nội dung tại thời điểm truy vấn. Job hiện có dọn nội dung; telemetry chỉ gồm trường cho phép và nằm ngoài bảng nội dung. Với lượt cũ hoặc khách chưa từng có nội dung, hiển thị “Không có nội dung lưu”. Nếu dữ liệu thiếu dấu xác định đã hết hạn, dùng “Nội dung không còn khả dụng”. Với phiên Agent nhóm đã dọn, FK phiên null là dấu mốc hết hạn theo vòng đời hiện hành. FE thu hồi cả tiêu đề và nội dung đang mở khi `expiresAt` đến hạn.

### 3.3 Luồng dữ liệu

1. `POST /api/agent/chat` khởi tạo đồng hồ và danh sách telemetry. `resolveInteraction` và `runAgent` dùng metrics riêng theo mục đích, ghi bản tóm tắt qua callback được truyền trong runtime. Nếu precheck chặn, các tầng còn lại vẫn có trạng thái `not_run`. Nếu hủy/timeout, giữ phần telemetry đọc được. Replay trả kết quả đã có và giữ một request.
2. `finishAgentRequest` ghi result kind, thông số và tool trace một lần với điều kiện request còn `running`. Với việc của User, cập nhật kết quả và mốc thống kê khi trạng thái việc cho phép. Xác nhận nháp ghi kết quả `committed` qua `draftEvent` trong giao dịch hiện hành, đúng một lần kể cả retry.
3. Endpoint dashboard chọn bốn nguồn gồm interaction Agent, request Agent chưa gắn nhóm, RAG và assessment. Lọc khoảng, loại, vai và trạng thái trước khi giới hạn trang. Chỉ lấy chi tiết số đo/tool và nội dung đủ hạn cho các dòng đã chọn. Backend hợp nhất theo khóa có tiền tố nguồn, tránh va ID RAG/Agent/assessment.
4. FE gọi API dashboard. Bấm tiêu đề mở điều hướng chi tiết theo loại. Với Agent nhóm, timeline có sự kiện User, AI và sự kiện hệ thống. Sự kiện User/AI có `requestId` để gắn thẻ số đo đúng lượt. Nếu hội thoại hết hạn, FE vẫn hiển thị bảng request và tool metadata. Bộ lọc, phân trang và dialog đều xử lý phản hồi cũ bằng cơ chế hủy request hiện có.

## 4. API contract đề xuất

### 4.1 Endpoint và quyền

| Endpoint | Quyền và dữ liệu |
| --- | --- |
| `GET /api/admin/ai-usage/activity` | Admin. Trả period, thời điểm đo, trang các dòng hợp nhất, bốn thẻ và phần kỹ thuật ở trang đầu. |
| `GET /api/admin/ai-usage/agent/interactions/:id` | Admin. Giữ DTO cũ, bổ sung `expiresAt`, trạng thái khả dụng và `requestId` nullable trên sự kiện chi tiết Admin. Mỗi request có thông số Guard, tool và tổng thời gian. |
| `GET /api/admin/ai-usage/agent/requests/:requestId` | Admin. Giữ chi tiết Agent riêng lẻ và bổ sung metadata đo. |
| `GET /api/admin/ai-usage/chat/requests/:requestId` | Admin. Dùng route RAG hiện có và thêm Guard projection, dữ liệu hết hạn theo quy tắc riêng của RAG. |
| `GET /api/admin/ai-usage/assessment/requests/:id` | Admin. Đề xuất route metadata cho `assessment` theo ID, chỉ trả tên dự án khả dụng, thời gian, status, model, mã lỗi và số đo hiện có. |

Khách nhận 401. User và Verifier nhận 403. Admin nhận 400 `BAD_REQUEST` với filter/cursor/ID sai chuẩn UUID hoặc số nguyên dương của RAG, 404 với ID hợp lệ chưa tồn tại. Định danh lỗi chi tiết Agent đang có tiếp tục phục vụ caller cũ. Dòng hết hạn có metadata trả 200 và thông tin trạng thái nội dung. Route riêng tư dùng `Cache-Control: no-store`; nội dung render văn bản thuần. Đối số tool, kết quả tool thô, JSON nghiệp vụ riêng tư và prompt nội bộ nằm ngoài DTO.

### 4.2 Query và DTO

- Khoảng đo · `period?: 24h|7d|30d` mặc định 7d hoặc cặp `from?: YYYY-MM-DD, to?: YYYY-MM-DD` theo quy tắc hiện tại. Cặp phải đủ và chỉ dùng một kiểu.
- Bộ lọc · `kind?: agent|rag|assessment`, `role?: guest|user|verifier|admin|unknown`, `status?: running|awaiting_input|awaiting_confirmation|answered|committed|completed|partial|refused|failed|cancelled|expired`. Bộ lọc vai trò `unknown` dùng cho dữ liệu không ghi vai.
- Phân trang · `limit?: integer` 1–100, mặc định 25, `cursor?: string` opaque. Gắn tuple thời gian/khóa với phạm vi thời gian và các filter. Sai định dạng hoặc đổi filter mà vẫn dùng cursor cũ trả 400. FE đổi filter thì tải trang đầu. Thẻ và chỉ số kỹ thuật dùng chung khoảng đo, độc lập bộ lọc của bảng.
- Trả `AdminAiActivityPage { period, asOf, items, nextCursor, summary, technical }`. `summary`/ `technical` null ở trang sau. `summary` chứa sáu số nguyên không âm `newCount, waitingInput, waitingConfirmation, answered, committed, failed`. `technical` chứa `sampleCount, p50Ms, p95Ms, measuredTokenRequests, averageTokens`. Token chưa đo thì count 0, average null.
- Mỗi `AdminAiActivityRow` chứa `kind`, `rowKey:string`, `interactionId:UUID|null`, `role:role|null`, `activityAt:ISO UTC`, `title:string|null`, `contentState:available|expired|not_stored|unavailable`, `expiresAt:ISO UTC|null`, `status`, `requestCount:int`, `toolCount:int|null`, `toolNames:string[]`, `latestRequest`. `kind` là union `agent_interaction|agent_request|rag|assessment`; khóa mở chi tiết lấy từ `interactionId` hoặc `latestRequest.id` theo loại. `toolCount:null` biểu thị hệ thống nguồn không ghi lần gọi tool.
- `latestRequest` gồm `id:string`, `startedAt:ISO UTC`, `durationMs:number|null`, `classifier`, `judge`, `errorCode:string|null`. Tầng tổng hợp dùng `state:ok|failed|not_run|unknown|not_applicable` cùng `label:string|null, durationMs:number|null`. Classifier nhận `SAFE|INJECTION`, Judge nhận `ALLOW|BLOCK|CLARIFY`. Assessment trả `not_applicable` cho hai tầng. Chi tiết Agent mở rộng thêm `guardRuns` nullable với purpose, hai tầng và mã lỗi của từng tầng. Cột nhãn và thời gian dùng cùng đơn vị ms trong JSON.
- Bổ sung DTO vào `packages/domain/src/ai-usage.ts`, mở rộng kiểu chi tiết ở `packages/domain/src/agent.ts` theo hướng tương thích. Trong giai đoạn tích hợp, caller cũ tiếp tục gọi `GET /api/admin/ai-usage`, `/agent/activity`, `/agent/tool-calls` và các route chi tiết cũ.

Ví dụ request:

```http
GET /api/admin/ai-usage/activity?period=7d&kind=agent&status=awaiting_confirmation&limit=25
Authorization: Bearer <admin-session>
```

Ví dụ response một yêu cầu đang chờ xác nhận:

```json
{
  "period": {"from":"2026-11-30T07:00:00Z","to":"2026-12-07T07:00:00Z","timezone":"Asia/Ho_Chi_Minh"},
  "asOf":"2026-12-07T07:00:00Z",
  "items":[{
    "kind":"agent_interaction","rowKey":"agent_interaction:90000000-0000-4000-8000-000000000104",
    "interactionId":"90000000-0000-4000-8000-000000000104",
    "role":"user","activityAt":"2026-12-07T06:50:05Z","title":"Báo bàn giao 2 máy trợ thính",
    "contentState":"available","expiresAt":"2027-03-07T06:50:05Z","status":"awaiting_confirmation",
    "requestCount":2,"toolCount":3,"toolNames":["getMyContributions","prepareHandover"],
    "latestRequest":{"id":"90000000-0000-4000-8000-000000000204","startedAt":"2026-12-07T06:49:59Z","durationMs":6400,
      "classifier":{"state":"ok","label":"SAFE","durationMs":120},"judge":{"state":"ok","label":"ALLOW","durationMs":1800},"errorCode":null}
  }],
  "nextCursor":null,
  "summary":{"newCount":4,"waitingInput":1,"waitingConfirmation":1,"answered":1,"committed":1,"failed":0},
  "technical":{"sampleCount":5,"p50Ms":4900,"p95Ms":6400,"measuredTokenRequests":0,"averageTokens":null}
}
```

## 5. Jira và tài liệu

| Đích | Nội dung đề xuất |
| --- | --- |
| [SCRUM-13](https://phaman0301.atlassian.net/browse/SCRUM-13) | Epic “Theo dõi hoạt động AI”. Cập nhật tiêu chí tổng quan và liên kết ticket con. |
| [SCRUM-74](https://phaman0301.atlassian.net/browse/SCRUM-74) | “Thống kê yêu cầu Agent User và đo từng request”. AC cho nguồn đếm, p50/p95, mẫu số, dữ liệu cũ, telemetry một hoặc hai lần Guard và không đếm replay. |
| [SCRUM-75](https://phaman0301.atlassian.net/browse/SCRUM-75) | “Bảng hoạt động AI chung và thẻ tổng quan Agent”. AC một bảng ba nguồn, filter, order, cột thời điểm/số đo, trạng thái dữ liệu, chỉ số kỹ thuật thu gọn. |
| [SCRUM-76](https://phaman0301.atlassian.net/browse/SCRUM-76) | “API đọc hội thoại theo yêu cầu và telemetry từng request”. AC phân quyền, cursor, chi tiết cùng `interactionId`, mốc xác nhận, giới hạn metadata. |
| [SCRUM-77](https://phaman0301.atlassian.net/browse/SCRUM-77) | “Xem hội thoại và nhật ký tool từ bảng chung”. AC mở từng loại dòng, timeline User/AI/hệ thống, thông số từng request, nội dung hết hạn. |
| [SCRUM-78](https://phaman0301.atlassian.net/browse/SCRUM-78) | Đồng bộ AC kiểm hết hạn ở tiêu đề, chi tiết và dialog đang mở, giữ số đo sau purge. Đối chiếu trạng thái và liên kết phạm vi trước khi sửa. |
| `docs/api-contract.md` | Cập nhật mục SCRUM-74/75/76/77/78. Ghi query, DTO, lỗi, ví dụ ở trên và trạng thái tích hợp thực tế. |
| `docs/GomNang_SRS_v2.0_theo-doi-chat-2026-12-05.docx` và `docs/GomNang_Bang_Mo_Ta_Chuc_Nang_v0.3_theo-doi-chat-2026-12-05.docx` | Cập nhật TD-01 đến TD-05, tiêu chí nghiệm thu về bảng chung, số đo, thời hạn và quyền. Kiểm bản DOCX đang được nhóm dùng trước khi sửa. Xuất PDF cục bộ và xem trang bị ảnh hưởng. |
| `docs/requirements.md`, `docs/traceability.md`, `docs/evidence/us9-verification.md` | Cập nhật US-9, nối ca kiểm thử với AC và ghi kết quả theo môi trường. Link thêm từ `docs/backlog.md` và `docs/ai-design.md` ở những mục mô tả dashboard cũ. |
| `AI_USAGE.md` | Ghi một mục gồm quyết định An đã chốt, đóng góp agent, thay đổi và kết quả kiểm chứng. |

Kết nối Jira hiện báo workspace chưa cấp quyền. Tên mô tả ở trên là đề xuất theo contract trong repo. Khi triển khai, đọc lại ticket, giữ các AC/DoD liên quan và xác nhận người phụ trách theo phân công hiện có. Bằng chứng dùng để cập nhật trạng thái khi điều kiện nghiệm thu của ticket đã đủ.

## 6. Thứ tự triển khai và kiểm chứng

### Bước 1 · Chốt contract và Jira

- [x] An duyệt nghiệp vụ và quy tắc kỹ thuật ở mục 3–4. Phần đối chiếu và cập nhật Jira được bỏ khỏi phạm vi theo yêu cầu của An.
- [x] Cập nhật `docs/api-contract.md` theo mục 4. Khai báo DTO trong `packages/domain/src/ai-usage.ts`, `packages/domain/src/agent.ts`; query schema trong `be/src/modules/admin/admin.schema.ts` và schema response chi tiết Agent ở `be/src/modules/chat/agent.schema.ts`. Rà caller FE, Postman `postman/collections/GomNang API/Admin/ai-usage.request.yaml` và test fixture trước khi thêm logic BE.

### Bước 2 · Schema, đo request và kết quả nghiệp vụ

- [x] Sửa `be/src/infrastructure/database/schema.ts`, tạo SQL, snapshot và journal tại `be/drizzle/`. Migration thử nâng từ journal hiện hành trên PGlite có dữ liệu cũ. Kiểm số lượt/nội dung/nháp, RLS, các trường nullable và kết quả backfill.
- [x] Bộ đo `chat.route.ts` truyền callback thu metrics vào `resolveInteraction` và `runAgent` trong `agent-interactions.repository.ts` và `chat.agent.ts`. Chuẩn hóa projection tại `chat.guard-metadata.ts` theo allowlist. Khóa cùng một thời điểm ở nhánh success/fail, lưu đúng mục đích `routing` hoặc `execution`, giữ trạng thái tầng bị bỏ qua.
- [x] `agent-telemetry.repository.ts/finishAgentRequest` ghi metrics và metadata trong transaction hiện có. `agent-interactions.repository.ts/draftEvent` ghi kết quả đã cam kết khi xác nhận đi qua transaction trong `agent-actions.service.ts`; giữ hành vi nghiệp vụ và idempotency. `chat.retention.ts` giữ các trường thống kê qua purge.
- [x] Mở rộng `be/tests/integration/agent-chat.test.ts`, `agent-actions.test.ts`, `agent-schema.test.ts`. Kiểm request qua hai lần Guard có đúng hai mẫu, precheck chặn có tầng `not_run`, lỗi Judge giữ classifier, timeout và replay không nhân bản, xác nhận ghi một lần. Kiểm migration từ dữ liệu cũ và retention. Chạy `node --test --test-concurrency=3 tests/integration/agent-chat.test.ts tests/integration/agent-actions.test.ts tests/integration/agent-schema.test.ts` từ `be`.

### Bước 3 · Endpoint Admin hợp nhất và chi tiết

- [x] Thêm `be/src/modules/admin/admin.ai-activity.repository.ts` với `listAdminAiActivity(db, query, now): Promise<AdminAiActivityPage>` và truy vấn chi tiết assessment. Dùng một câu truy vấn phân trang trên các dòng chuẩn hóa, khóa phá hòa có tiền tố nguồn. Hạn chế đọc và aggregate trace cho các dòng ở trang đã chọn. Tính thẻ và phân vị trên cùng snapshot ở trang đầu. Soát SQL trên fixture nhiều hơn 50 bản ghi mỗi nguồn.
- [x] Nối route qua middleware hiện có ở `admin.route.ts`; tái sử dụng khoảng đo trong `admin.service.ts`. Mở rộng `admin.agent-activity.repository.ts/interactionDetail`, `admin.agent-requests.repository.ts/getAgentRequestDetail`, `admin.chat-requests.repository.ts/getChatRequestDetail`. Projection sự kiện Admin trả request ID rõ ràng, còn DTO User hiện tại tiếp tục phục vụ widget.
- [x] Chạy từ `be` lệnh `node --test --test-concurrency=3 tests/integration/admin-ai-usage.test.ts tests/integration/admin-agent-requests.test.ts tests/integration/admin-chat-requests.test.ts tests/integration/agent-history.test.ts`. Ca bắt buộc gồm role 401/403, nhiều nguồn cùng timestamp, lọc trước limit, cursor sai sau đổi filter, gộp A→B→A, request cũ thiếu số đo, xác nhận đổi giờ dòng mà giữ metrics chat, hết hạn đúng mốc ở danh sách và chi tiết, tool bị chặn vẫn được đếm.

### Bước 4 · Frontend theo mockup

- [x] `fe/src/presentation/modules/admin/pages/AiUsagePage.tsx` làm chủ khoảng ngày và bố cục bốn thẻ. Đổi từ bố cục tab chính sang bảng chung. Bảng hợp nhất và dialog đặt ở `components/ActivityDashboard.tsx`, dùng DTO dashboard. Dùng Table/Dialog, StatusBadge và helper định dạng đã có, giữ bố cục cuộn ngang ở màn nhỏ.
- [x] Dialog trong `components/ActivityDashboard.tsx` nối nội dung với `requestId`; dùng lại detail RAG hiện có và render metadata assessment theo route mới. Chỉ hiển thị data của dòng đang mở. Thu hồi title/hội thoại tại `expiresAt`, giữ metadata. Có loading/empty/retry, chọn dòng bằng bàn phím và quay về nút mở khi đóng dialog.
- [x] Thu gọn p50/p95, số mẫu/token dưới bảng. Chạy `npm.cmd run test:e2e -w gomnang-web -- ai-usage.spec.ts agent-flow.spec.ts`. Ca cần thấy cùng bảng Agent/RAG/assessment, form lọc và load thêm, click A đọc đúng hai chat request + xác nhận, lỗi tải và filter race, và nội dung đang mở tự ẩn đúng hạn. Chạy `npm.cmd run typecheck` và `npm.cmd run build`.

### Bước 5 · Tài liệu, bằng chứng và trạng thái

- [x] Đồng bộ các tài liệu ở mục 5. Mở lại hai DOCX, xuất PDF và xem các trang TD bị chỉnh. Đối chiếu ví dụ JSON với route thật và cập nhật trạng thái tích hợp.
- [x] Chạy qua HTTP bằng fixture Admin trên PGlite và Playwright. Số đo kiểm thử dùng Guard/model fixture.
- [x] Cập nhật `AI_USAGE.md` và hồ sơ kiểm chứng.
- [x] Áp migration `0038_admin_ai_activity` lên Supabase và kiểm lại qua kết nối mới.
- [ ] Phát hành ứng dụng và nghiệm thu trên môi trường sử dụng.

## 7. Trọng tâm nghiệm thu

1. Admin mở việc A và thấy cả câu hỏi, lời làm rõ, bản nháp và xác nhận. Việc B xuất hiện riêng. Giờ xác nhận cập nhật dòng A, trong khi các cột Guard vẫn hiển thị số đo cùng request chat gần nhất.
2. Request qua cả Guard phân luồng và Guard xử lý có hai mẫu riêng trong chi tiết. Cột tổng hợp dùng nhãn lần chạy cuối và tổng thời gian của tầng. Request precheck chặn, lỗi tầng và bản ghi cũ hiển thị ba trường hợp phân biệt.
3. Thẻ đã ghi nghiệp vụ chỉ tăng sau commit thành công. Xác nhận hai lần vẫn đếm một việc. Việc trả lời thành công được đếm ở nhóm đã trả lời. Kết quả chỉ tạo nháp vẫn nằm ở đang chờ.
4. Tại đúng hạn, tiêu đề và hội thoại bị thu hồi ở danh sách, chi tiết và dialog đang mở. Số liệu/tool còn truy xuất sau khi job xóa nội dung.
5. Cùng mốc giờ và nhiều trang dữ liệu vẫn có thứ tự ổn định. Khi lọc liên tiếp hoặc đổi nguồn detail, phản hồi cũ không ghi đè kết quả mới. Giữ hồi quy caller của các route cũ.


### Kết quả thực hiện

- An yêu cầu bỏ qua Jira. Kế hoạch và API contract giữ ID ticket để truy vết.
- Migration 0038 thêm các trường nullable, có backfill kết quả xác định được. Cột telemetry cũ giữ null. Bộ kiểm PGlite chạy tổng cộng 40/40 ca, gồm migration lại trên dữ liệu có sẵn, quyền, cursor, ba nguồn, gộp A→B→A, thời điểm xác nhận, trạng thái hết hạn và số đo.
- Chọn giữ query/DTO cũ và thêm route dashboard riêng để caller cũ tiếp tục dùng API hiện có. Phần chi tiết bảng mới nằm trong ActivityDashboard vì dùng cả bốn loại dòng.
- Hai bản Word đã mở, xuất PDF bằng Word và xem các trang TD-01 đến TD-05 và nghiệm thu. Typecheck và production build chạy lại trên bản cuối đều đạt.
- Playwright qua 10/10 ca ở lượt chạy hai spec, thêm 1/1 ca có đồng hồ mô phỏng kiểm che riêng từng tin và giữ metadata khi dialog mở. Chạy ngoài sandbox để Windows dọn được tiến trình E2E.
- Review kiểm tra loại trừ khoảng đo trùng kiểu và kiểm hết hạn từng sự kiện. Các phần điều chỉnh đã được kiểm lại bằng HTTP/PGlite và Playwright.


### Áp dụng Supabase ngày 07/12/2026

- Preflight xác nhận 38 migration và chỉ còn 0038 chờ áp. Đã sao lưu schema public và drizzle, kiểm danh mục 35 bảng trong archive.
- Áp migration trong một transaction, đối chiếu số dòng trước/sau ở bảy bảng. Giữ 7 request Agent, 6 bản ghi nội dung, 6 trace, 2 nháp và 12 tài khoản. Tại lúc áp DB chưa có interaction cũ để phân loại.
- Kết nối mới xác nhận journal 39/39, 7 cột mới của 0038, hai ràng buộc đã xác thực và RLS của các bảng Agent được kiểm tra.

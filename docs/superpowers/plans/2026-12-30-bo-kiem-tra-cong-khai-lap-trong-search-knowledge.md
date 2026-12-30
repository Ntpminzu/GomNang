# Kế hoạch bỏ truy vấn kiểm tra công khai lặp trong searchKnowledge

> **Trạng thái** · An đã duyệt và đã triển khai tại local ngày 30/12/2026. Giữ kiểm tra công khai lúc truy vấn và lúc Agent chốt phần RAG.

**Mục tiêu** · Bỏ duy nhất lần gọi `sourcesStillPublic(deps.chatDb, selected)` trong [chat.tools.ts](../../../be/src/modules/chat/chat.tools.ts#L138). Với một lần tra cứu có nguồn dự án và model trả lời bình thường, giảm từ 4 xuống 3 lần gọi `db.select` trên đường RAG.

**Thiết kế** · Giữ điều kiện công khai tại lúc truy xuất và kiểm lại các dự án trước khi Agent dùng nội dung RAG để trả lời. Tool vẫn lọc URL, nội dung và nhóm nguồn. Agent vẫn giữ metadata nội bộ để kiểm lại sau khi chờ model.

**Thành phần** · TypeScript, Drizzle ORM, PostgreSQL với pgvector, Zod. Kiểm thử bằng `node:test`, PGlite và các fixture sẵn có. Không thêm thư viện, migration hay thao tác lập lại chỉ mục.

**Căn cứ** · [US-7.A2](../../requirements.md#L139) · [ADR 003](../../adr/003-rag-pipeline.md) · [Contract Agent hiện hành](../../api-contract.md#dto-post-apiagentchat) · [Quy tắc nguồn công khai](../../api-contract.md#agent-rag-visibility). Contract ngày 22/12 liên quan SCRUM-61, SCRUM-62 và SCRUM-78. Chưa có mã ticket riêng được cung cấp cho thay đổi này.

## Quyết định đã duyệt

**An đã duyệt** bỏ lần đọc lại ở tool. Phạm vi giữ nguyên hai mốc còn lại, quyền của từng vai trò và cách xử lý nguồn không an toàn.

**Điểm đánh đổi** · Dự án A công khai khi SQL chạy. Ngay sau đó Admin ẩn A. Nếu bỏ truy vấn ở tool, trích đoạn A có thể đi vào `messages` và tới model. Khi nguồn vẫn bị ẩn lúc chốt, kiểm tra cuối ngăn phần RAG đó tới FE trên nhánh trả lời thông thường. Nó không thu hồi dữ liệu đã gửi cho model. Thay đổi cũng có thể làm model chọn tool tiếp theo dựa trên dữ liệu vừa bị ẩn. Hiện chưa đo tần suất xảy ra tình huống này.

**Quyết định** · Dùng trạng thái công khai tại thời điểm truy vấn làm căn cứ đưa nguồn vào ngữ cảnh model. Giữ kiểm tra cuối trước khi dùng nội dung RAG trả FE. Không khóa trạng thái dự án trong lúc chờ model.

## Giới hạn và năm tình huống cần kiểm kỹ

1. Dự án bị ẩn, bị xóa mềm hoặc chuyển sang trạng thái riêng tư trước SQL phải bị loại trước Top K. Dữ liệu cũ trong chỉ mục không được vượt qua bộ lọc.
2. Dự án mất công khai sau truy xuất nhưng trước khi giao tool result. Ca này thay đổi hành vi và cần được kiểm riêng.
3. Dự án bị ẩn khi model đang xử lý. Khi model kết thúc gọi tool, không đưa trích đoạn, URL hay câu trả lời RAG dựa trên nguồn mất quyền ra FE.
4. Nhiều đoạn cùng dự án, nhiều lần gọi tool, hoặc trộn hướng dẫn và dự án. Giữ liên kết giữa từng nguồn đã lọc và metadata của nó. Một dự án mất quyền làm mất hiệu lực phần RAG theo chính sách hiện có.
5. Hướng dẫn thuần, tập rỗng, nguồn bị loại hết, lỗi model hoặc đã có dữ kiện từ tool khác. Giữ xử lý riêng từng nhánh, không thêm truy vấn dự án vô ích.

## 1. Đường đi và dữ liệu

| Mốc | Xử lý sau thay đổi | Dữ liệu chuyển tiếp |
| --- | --- | --- |
| Nhận câu hỏi | [askAgent](../../../fe/src/libs/api/chat.ts#L20) → Route → Controller → [Service](../../../be/src/modules/chat/agent.service.ts#L129) → `runAgent`. Guard cho qua, model gọi tool, `resolveAgentTool` kiểm quyền và schema. | `query` do model chọn, trim còn 1–1.000 ký tự. |
| Truy xuất | [retrieve](../../../be/src/modules/chat/chat.retrieval.ts#L171) kiểm chỉ mục của model, tạo vector 1.024 chiều và gọi [selectSources](../../../be/src/modules/chat/chat.repository.ts#L40). | `candidates: IndexedChatSource[]`. Cùng embedding model, hướng dẫn có `projectId = null` hoặc dự án thuộc `PUBLIC_PROJECT_STATUSES`, `hiddenAt` và `deletedAt` đều null. Khoảng cách cosine < 0,65, tăng dần, tối đa 5 dòng. |
| Lọc của tool | [filterSafeChatSources](../../../be/src/modules/chat/chat.guard.ts#L101) kiểm đường dẫn và nội dung, loại cả nhóm có đoạn không an toàn. Giữ phép lọc `selected` theo ID các nguồn còn lại. Bỏ lần đọc lại bảng projects ở đây. | `sources` là bản dùng cho model. `selected` giữ `projectId` để BE kiểm tra sau. `count = sources.length`, kể cả khi bằng 0. |
| Gọi lại model | [runAgent](../../../be/src/modules/chat/chat.agent.ts#L232) tái sử dụng số trích dẫn theo ID, thêm nguồn mới vào danh sách và tích lũy `indexedSources`. | Tin `role: "tool"` có `tool_name: "searchKnowledge"` và `content = JSON.stringify(addedSources ?? value.data)`. Giữ `indexedSources` tại BE. |
| Chốt kết quả | Khi model không còn `tool_calls`, [verifyReads và publicSources](../../../be/src/modules/chat/chat.agent.ts#L175) chạy theo thứ tự hiện có. `verifyReads` chạy các hàm xác minh do tool đăng ký. Chính `publicSources` gọi [sourcesStillPublic](../../../be/src/modules/chat/chat.repository.ts#L57) cho RAG. | Lấy tập ID dự án duy nhất. Không có ID thì trả true ngay. Nếu thiếu một ID công khai, trả `refused/NO_EVIDENCE` khi không có facts, hoặc `partial/NO_EVIDENCE` chỉ giữ facts đã kiểm. Nếu hợp lệ, kiểm content và citation, trả nguồn được dẫn. |

**Nhánh khác** · Giữ `partialWithEvidence` khi model lỗi hoặc tới giới hạn. Chỉ dùng trích đoạn nếu `publicSources()` đạt, nếu không thì trả `partial` với mã nguyên nhân của nhánh. Các đường trả nháp, hỏi lại sớm và replay tiếp tục theo code cũ. Không giả định tất cả đều đi qua kiểm tra RAG cuối. Không đổi `confirmPublicProjects` của các tool đọc dự án khác.

## 2. Contract và ma trận quyền

| Vai trò | searchKnowledge | Phạm vi |
| --- | --- | --- |
| Guest | Có | Hướng dẫn và dự án công khai |
| User | Có | Cùng phạm vi kể cả khi là chủ dự án |
| Verifier | Có | Quyền xem hồ sơ riêng không mở rộng phạm vi RAG |
| Admin qua API | Có | Quyền quản trị không mở rộng phạm vi RAG |

Giữ `POST /api/agent/chat`, phiên tùy chọn. [Schema BE](../../../be/src/modules/chat/agent.schema.ts#L22) và [DTO chung](../../../packages/domain/src/agent.ts#L62) giữ nguyên. Ví dụ tối thiểu cho Guest, chọn câu hỏi có một dự án khớp trong fixture.

```json
{"message":"Mùa Sen Tím làm gì?","history":[]}
```

`message` bắt buộc, 1–1.000 ký tự sau trim. `history` mặc định rỗng, tối đa 8 tin. Ví dụ tool call và dạng kết quả nội bộ sau lọc theo [AgentToolResult](../../../be/src/modules/chat/chat.tools.ts#L52).

```json
{"function":{"name":"searchKnowledge","arguments":{"query":"Mùa Sen Tím"}}}
```

| Field của tool thành công | Kiểu | Cách dùng |
| --- | --- | --- |
| `data`, `sources` | `ChatSource[]` | Cùng tập đã lọc, mỗi nguồn có id, title, url, excerpt, citation. |
| `indexedSources` | `IndexedChatSource[]` | Cùng ID sau lọc, có thêm `projectId: string \| null`. |
| `count` | `number` | Số nguồn tool trả tại thời điểm đó, khác với số nguồn cuối cùng FE thấy. |

Các trường tùy chọn của kiểu chung vẫn tùy chọn cho tool khác. Với dữ liệu trả bình thường của `searchKnowledge`, giữ đủ bốn trường. Ví dụ HTTP 200 khi nguồn bị ẩn trước bước chốt và không có facts khác. UUID, thời gian và số kết quả dưới đây chỉ minh họa.

```json
{
  "runId": "a48f76ef-0c37-45d1-9d2c-0cf04c39d40c",
  "kind": "refused",
  "reasonCode": "NO_EVIDENCE",
  "message": "Mình chưa tìm được nguồn công khai phù hợp.",
  "manualTarget": {"kind":"catalog"},
  "steps": [{"tool":"searchKnowledge","status":"ok","durationMs":12,"resultCount":1}],
  "sources": []
}
```

Không thêm lỗi HTTP hay trường mới. Request sai schema vẫn 400 `BAD_REQUEST`. Lỗi chỉ mục hoặc embedding vẫn đi qua cơ chế báo lỗi tool cho model. Khi không tìm được nguồn ngay từ đầu và model dừng mà không có facts, BE hỏi lại. Dữ liệu hội thoại, telemetry, chỉ mục và kết quả đã lưu giữ nguyên, không backfill.

## 3. Mốc đo ngày 30/12/2026

Đã chạy `openDb(null)` trên PGlite, tạo chỉ mục với `fixtureEmbedder`, dùng [knowledgeTurn](../../../be/tests/helpers/knowledge-agent.ts) cho Guest. Đếm `db.select` bằng `node:test` sau khi lập chỉ mục, lúc callback model nhận dữ liệu tool và lúc kết thúc lượt. Đây là số lần gọi ở lớp DB của fixture, không phải thời gian đáp ứng hay tổng truy vấn của endpoint có lưu hội thoại.

| Dữ liệu | Trước khi model tổng hợp, trước → sau | Cả lượt, trước → sau | Kết quả đã đo |
| --- | --- | --- | --- |
| Một dự án Mùa Sen Tím | 3 → 2 | 4 → 3 | `reply`, một nguồn |
| Chỉ hướng dẫn tạo dự án | 2 → 2 | 2 → 2 | `reply`, nguồn Help |
| Không có đoạn khớp | 2 → 2 | 2 → 2 | `clarification`, không có nguồn |

**Thử riêng thời điểm ẩn dự án** · Cũng trên PGlite, dùng một dự án và chèn thao tác ẩn ngay khi truy vấn vector trả về một dòng, trước khi tool nhận dòng đó. Chỉ can thiệp ở lớp test. Trước khi sửa, BE thực hiện 3 select, model giả nhận `[]` rồi dừng, BE trả `clarification` và không có nguồn. Sau thay đổi, vẫn có 3 select nhưng lần thứ ba chuyển sang lúc chốt. Model giả nhận một đoạn, BE trả `refused/NO_EVIDENCE` nếu dự án vẫn bị ẩn và không có facts. Đây là thay đổi hành vi quan sát được, dù kiểu JSON giữ nguyên. Nhánh này không tiết kiệm truy vấn.

Đường có dự án trước khi sửa gồm kiểm chỉ mục, tìm vector, kiểm dự án tại tool, kiểm dự án tại Agent. Sau thay đổi chỉ bỏ mục thứ ba trong danh sách truy vấn này. Khi model tổng hợp bình thường, số truy vấn giảm bằng số lần tool có ít nhất một ID dự án sau lọc. Một lần tool có 5 đoạn dự án cũng chỉ bớt một truy vấn vì đã kiểm theo tập ID. Chưa có số đo độ trễ trên môi trường thật.

Đã chạy trước thay đổi, 11/11 test đạt, không bỏ qua ca nào. Lệnh từ gốc repo cho cả lần đo lại sau khi sửa.

```powershell
node --test --test-concurrency=1 be/tests/integration/moderation-rag.test.ts be/tests/integration/chat-retrieval.test.ts be/tests/integration/chat-security.test.ts
```

**Đã kiểm tra sau khi sửa** · Nhóm trên đạt 16/16, nhóm mở rộng đạt 31/31 và typecheck đạt. Trước khi sửa tool, ba ca kiểm thử mới bắt đúng số lần đọc thừa (3 thay vì 2 và 6 thay vì 4) và dữ liệu rỗng khi ẩn ngay sau SQL. Sau khi sửa, hai lượt tra hỗn hợp có 4 lần đọc trước tổng hợp và 5 lần đọc cả lượt. Lần kiểm tra cuối áp dụng cho tất cả nguồn, kể cả khi model chỉ dẫn một đoạn. Khi còn dữ kiện khác, chỉ dữ kiện đã xác minh đi kèm thông báo `partial`. Lỗi model giữ mã gốc.

Playwright kiểm tra 243 lượt hiển thị RAG ở các tab, bố cục 1280 × 720, 1366 × 768, 1536 × 864 và 1920 × 1080. Đã đối chiếu 9 nhánh với Agent dùng DB và model giả. 153 vị trí mã nguồn khớp. Kiểm thao tác Ctrl + click và nhấp đúp bằng cách bắt đích liên kết ở bước 7, 10, chưa xác minh vị trí con trỏ trong ứng dụng VS Code.

## 4. Thứ tự triển khai

### Việc 1 · Chốt chính sách và khóa hành vi bằng test

**File** · [docs/api-contract.md](../../api-contract.md), [moderation-rag.test.ts](../../../be/tests/integration/moderation-rag.test.ts), [chat-retrieval.test.ts](../../../be/tests/integration/chat-retrieval.test.ts). Dùng lại `knowledgeTurn`, `knowledgeModel`, `fixtureGuard`, `fixtureEmbedder`, `openDb(null)` để không phụ thuộc dịch vụ ngoài.

- [x] An duyệt điểm đánh đổi ở đầu tài liệu. Ghi rõ nghĩa của “còn công khai trước khi gửi” trong phần Agent hiện hành của contract, phân biệt lúc chọn nguồn để gửi model với lúc trả FE. Liên kết phần quy tắc cũ về mục hiện hành. Đối chiếu schema và DTO ở mục 2 trước khi thay đổi BE. Không sửa hợp đồng chat độc lập đã gỡ.
- [x] Kiểm tra [app.ts](../../../be/src/app.ts#L43) cấp cùng `chatDb = deps.chatDb ?? deps.db` cho `createReadTools` và runtime Agent. Rà caller trực tiếp, nhất là `be/scripts/eval-agent.ts`, `be/tests/helpers/knowledge-agent.ts` và các mock tự dựng `runAgent`. Khi `deps.chatDb` vắng, `publicSources` bỏ qua DB. Do đó test xác minh cuối phải cấp DB và truyền đầy đủ `indexedSources`.
- [x] Thêm test `searchKnowledge uses two selects before synthesis and rechecks projects once at the end` ở moderation-rag. Tạo đúng một dự án công khai như fixture hiện có. Sau index, dùng `t.mock.method(db, 'select')` giữ nguyên hàm gốc. Chụp số đếm ngay khi callback nhận tin tool và sau `knowledgeTurn`. Kiểm tra số đếm và kết quả.

```ts
assert.equal(beforeSynthesis, 2)
assert.equal(selectSpy.mock.callCount(), 3)
assert.equal(result.kind, 'reply')
assert.equal(result.sources.length, 1)
assert.equal(result.sources[0]?.url, '/projects/' + project.id)
```

- [x] Chạy riêng `node --test be/tests/integration/moderation-rag.test.ts`. Trước thay đổi, test số đếm phải thất bại ở 3 thay vì 2 trước tổng hợp. Nếu lỗi setup, sửa fixture trước.
- [x] Trong chat-retrieval thêm ca hướng dẫn và tập rỗng. Cô lập spy cho từng ca. Cả hai phải có đúng 2 lần select trước và sau tổng hợp. Kiểm `guide:create-project` cho “Cách tạo dự án?” và `sources: []` khi truy vấn không khớp.
- [x] Trong moderation-rag giữ ca ẩn ngay trong callback model hiện có. Thêm ca `project hidden immediately after vector query`. Dùng spy cục bộ cho fixture, bọc `client.query` của PGlite cho truy vấn vector có toán tử `<=>` và `limit(5)`. Chờ kết quả SQL thật, xác nhận chứa đúng ID dự án, gọi `await hide()` rồi mới giao các dòng vừa đọc cho BE. Khôi phục spy sau ca, không dùng sleep hoặc sửa production để tạo điểm dừng. Trong callback model, ghi lại dữ liệu tin tool và trả lời có [1]. So sánh kết quả với mục 3. Sau thay đổi, xác nhận model nhận một nguồn, FE nhận `refused/NO_EVIDENCE`, `sources: []`, không tên, URL hay excerpt của dự án. Không dùng tổng số select làm bằng chứng duy nhất vì cả hai phiên bản đều có 3 select trong ca này.
- [x] Kiểm thêm nhánh có facts độc lập từ một tool khác bằng model giả lập hai lần gọi tool rồi dừng. Khi dự án RAG đã ẩn, kiểm `partial/NO_EVIDENCE`, không có nguồn, giữ facts đã kiểm của đối tượng khác. Khi model lỗi sau tra cứu, kiểm `partialWithEvidence` giữ mã lỗi gốc và không đưa trích đoạn đã ẩn vào message.
- [x] Kiểm ca nhiều đoạn chung ID dự án và hai lần `searchKnowledge` cùng lượt. Với hai lần tìm đều có dự án và model dừng bình thường, kỳ vọng 4 select cho tra cứu và 1 select cuối, citation cùng id được dùng lại. Trộn hướng dẫn với dự án bị ẩn vẫn loại cả phần RAG trong nhánh cuối.

### Việc 2 · Bỏ đúng lần đọc ở giữa

**File duy nhất sửa logic BE** · [be/src/modules/chat/chat.tools.ts](../../../be/src/modules/chat/chat.tools.ts#L136), handler `createReadTools(...).searchKnowledge({query}, _input, _actor, signal)` trả `Promise<AgentToolResult>`. Không đổi chữ ký.

- [x] Bỏ điều kiện gọi `sourcesStillPublic(deps.chatDb, selected)` và nhánh trả sớm `{data: [], count: 0}` đi kèm. Bỏ import `sourcesStillPublic` tại file này nếu không còn dùng.
- [x] Đối chiếu diff, giữ `retrieve`, `filterSafeChatSources`, phép lấy `selected` và kết quả `{data: sources, sources, indexedSources: selected, count: sources.length}`. Không xóa hàm dùng chung tại repository. Giữ `publicSources`, `partialWithEvidence` và `verifyReads` trong `chat.agent.ts`.
- [x] Chạy lại lệnh ở mục 3. Mọi ca cũ và mới phải đạt, số đếm khớp mục tiêu. Không có test giả lập bằng cách buộc hàm kiểm công khai luôn trả true.
- [x] Kiểm thử mở rộng từ gốc repo.

```powershell
node --test --test-concurrency=1 be/tests/integration/chat-index.test.ts be/tests/integration/chat-output.test.ts be/tests/integration/agent-chat.test.ts be/tests/integration/agent-schema.test.ts
npm.cmd run typecheck -w gomnang-api
```

Kỳ vọng các lệnh thoát mã 0. Xác nhận nguồn không an toàn bị loại trước khi model nhận, dự án riêng tư không chiếm vị trí Top K và citation sai không đi thẳng tới FE. Kiểm `askAgent` và `ChatWidget` tiếp tục đọc cùng `message`, `kind`, `reasonCode`, `sources`, `steps`. Không sửa FE.

### Việc 3 · Đồng bộ sơ đồ, bằng chứng và bàn giao

- [x] Trong [chatbot-flow-3d.html](../../chatbot-flow-3d.html), cập nhật tool `t1`, bước 7 chỉ lọc an toàn, bước 10 kiểm lại công khai. Chuyển liên kết `sourcesStillPublic` sang bước 10. Giữ mô phỏng xếp hạng, ngưỡng và cách đánh số nguồn.
- [x] Đổi nhánh `revoked` thành “Ẩn sau truy vấn, trước khi model nhận”. Ở bước 7 và 8 vẫn có dữ liệu tool. Bước 10 trả `refused/NO_EVIDENCE` trong ví dụ không có facts. Rà `ragCases`, `ragExample`, `ragRankTable`, `ragRowDetail` để bỏ giả định tool trả rỗng. Giữ `hidden` cho trường hợp ẩn trong khi chờ model. Rà cả [agent-rag-3d.html](../../agent-rag-3d.html) nếu có trong checkout, nhất là mô tả “Lọc và trả tài liệu”.
- [x] Chạy `node scripts/sync-chatbot-code-links.mjs` rồi `node scripts/sync-chatbot-code-links.mjs --check`. Dùng Playwright kiểm tra Agent → Tra tài liệu, nhánh thường, hai nhánh ẩn, nguồn lỗi, quay lại Agent và liên kết VS Code ở bước 7, 10. Kiểm ở 1280 × 720 và 1366 × 768.
- [x] Ghi kết quả đo thực tế trước và sau, test đã chạy, giới hạn kiểm chứng, trạng thái tích hợp FE vào contract và gộp nhật ký tại [AI_USAGE.md](../../../AI_USAGE.md). Chạy `git diff --check`, kiểm tra cả các file chưa theo dõi và chạy `graphify update .` sau lần sửa cuối. Ghi rõ cảnh báo nếu có.

## Tiêu chí duyệt hoàn tất và hoàn tác

Chấp nhận khi An đã duyệt mốc quyền gửi model, số đếm và các nhánh kết quả đạt như trên, sơ đồ khớp source và DTO cũ vẫn dùng được. Nếu có nguồn đã ẩn lọt ra FE trong ca kiểm cuối, mất metadata hoặc phát hiện caller thực tế không có DB kiểm cuối, dừng phát hành để xử lý. Nếu cần khôi phục, đưa lại import và điều kiện cũ đúng trong `searchKnowledge`, đồng bộ contract, sơ đồ, test số đếm và liên kết. Chạy lại nhóm test, kỳ vọng đường có dự án về 3 select trước tổng hợp và 4 select toàn lượt. Không rollback dữ liệu hoặc chỉ mục.

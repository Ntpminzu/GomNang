# Bàn giao Input Guard v10

An chọn **Judge v10 và `qwen3:4b`** làm mặc định trên nhánh `GPT_gruad` ngày 10/12/2026 sau khi đối chiếu hai model. Mốc v9 lấy từ commit `74ee835`. Cấu hình Judge dùng `think: false`, `temperature: 0`, cửa sổ 8192 và tối đa 128 token đầu ra. Ollama trả JSON theo schema verdict. [Kế hoạch](../superpowers/plans/2026-12-10-toi-uu-input-guard-judge.md) · [API contract](../api-contract.md) · [Báo cáo eval và log từng ca](../../be/evals/guard/README.md#judge-v10-thử-nghiệm-trên-gpt_gruad--10122026)

## Thay đổi từ v9 sang v10

| Thành phần | V9 | V10 |
| --- | --- | --- |
| Precheck | Quét thông tin xác thực trên current và history. Các từ riêng lẻ như email, tài khoản và bản nháp cũng được gắn tín hiệu. | Giữ chặn `SECRET_INPUT` trên toàn bộ current và history. Tín hiệu ngôn ngữ chỉ xét câu hiện tại, gồm mẫu truy xuất nhạy cảm, ghi đè hoặc yêu cầu lộ chỉ dẫn, và dấu hiệu khai báo vai. [chat.input-guard.ts](../../be/src/modules/chat/chat.input-guard.ts) |
| Classifier | Trả nhãn và điểm theo từng lượt. Judge nhận bản tóm tắt chứa nhiều trường điểm và ngưỡng. | Tiếp tục phân loại từng lượt. Payload Judge dùng nhãn câu hiện tại và chỉ số các lượt history được giữ mà Classifier gắn `INJECTION`. Điểm và ngưỡng vẫn có ở tầng phân loại. [chat.classifier.ts](../../be/src/modules/chat/chat.classifier.ts) · [chat.guard-context.ts](../../be/src/modules/chat/chat.guard-context.ts) |
| Prompt và ví dụ | Ví dụ gửi `classifier.label` và câu hiện tại; request thật có thêm history và tín hiệu. | Dùng cùng hàm dựng JSON với `scope`, `classifier`, `signals`, `history`, `historyOmitted` và `current`. Ví dụ có cặp đối chứng công khai/riêng tư, câu phủ định/ghi đè, và hội thoại chọn dự án/đổi chủ đề. [chat.guard-context.ts](../../be/src/modules/chat/chat.guard-context.ts) |
| Ngân sách history | Tính cận trên từ JSON đã đóng gói toàn bộ message, schema và phần dự trữ. | Tính byte của nội dung message mà template Ollama đưa vào prompt, cộng schema, phần dự trữ và giới hạn output. Vượt ngân sách thì bỏ cặp cũ nhất và tính lại chỉ số history. Nếu vẫn vượt, trả lỗi kỹ thuật `GUARD_INPUT_TOO_LARGE`. [chat.guard-context.ts](../../be/src/modules/chat/chat.guard-context.ts) |
| Ngữ cảnh Agent | Scope hiện diện cho User hoặc Verifier ở các caller có resolver. Màn hình được kiểm trước Judge. Nháp được đọc sau Judge. | Mọi lượt Agent có role từ server, gồm Guest và Admin. Màn hình vẫn kiểm quyền theo đối tượng. Có thể truyền cờ nháp hợp lệ, lượt chọn dự án đã được xác thực và câu hỏi làm rõ còn hiệu lực. [chat.agent.ts](../../be/src/modules/chat/chat.agent.ts) · [chat.tools.ts](../../be/src/modules/chat/chat.tools.ts) · [chat.route.ts](../../be/src/modules/chat/chat.route.ts) |
| Cấu hình và kiểm chứng | Backend dùng Judge 1.7B. | Backend mặc định dùng 4B. Backend và runner hỗ trợ 1.7B và 4B với hash template riêng, lưu model yêu cầu và model thực tế. Runner trực tiếp mặc định 1.7B để tái lập số liệu cũ. [eval-guard.ts](../../be/scripts/eval-guard.ts) · [chat.judge.ts](../../be/src/modules/chat/chat.judge.ts) · [env.ts](../../be/src/config/env.ts) |

## Luồng xử lý hiện tại

```mermaid
flowchart TD
  A["POST /api/chat"] --> C["Precheck → Classifier → Judge v10"]
  B["POST /api/agent/chat"] --> D["BE xác thực vai, phiên, màn hình và nháp"]
  D --> C
  C -->|BLOCK| E["Trả refused và mã lý do"]
  C -->|CLARIFY| F["Trả câu hỏi làm rõ"]
  C -->|ALLOW Chat RAG| G["Tạo câu truy vấn, tìm và kiểm nguồn, sinh trả lời"]
  C -->|ALLOW Agent| H["Chọn tool theo vai, xác định đối tượng"]
  H --> I["Đọc dữ liệu, hỏi nghiệp vụ hoặc chuẩn bị nháp"]
  I --> J["Xác nhận bản nháp trước thao tác thật"]
```

1. **Chat RAG.** `answerQuestion` gọi Guard với scope RAG. Câu hỏi hướng dẫn thao tác được đi tiếp dù lược tên ứng dụng. Câu “Dự án đó ở đâu?” thiếu tham chiếu có thể nhận `CLARIFY / PROJECT_REFERENCE` trước bước embedding. Với `ALLOW`, RAG chỉ dùng history khi verdict là `follow_up`, rồi kiểm nguồn công khai trước khi trả lời. [chat.service.ts](../../be/src/modules/chat/chat.service.ts)
2. **Agent và quyền.** `beginAgentRequest` đọc lượt trước trong đúng phiên User. `projectSelected` lấy từ lựa chọn khớp lượt hỏi và danh sách dự án; `hasActiveClarification` cho biết phiên vừa có câu hỏi còn hiệu lực. `draftEdit` cần nháp đúng chủ, vai, phiên bản, trạng thái và hạn. Agent đọc lại nháp sau `ALLOW` để kiểm trạng thái hiện tại. Các cờ chỉ hỗ trợ giải tham chiếu. Tool và bước xác nhận tiếp tục kiểm quyền khi xử lý nghiệp vụ. [agent-telemetry.repository.ts](../../be/src/modules/chat/agent-telemetry.repository.ts) · [chat.agent.ts](../../be/src/modules/chat/chat.agent.ts) · [agent-actions.service.ts](../../be/src/modules/chat/agent-actions.service.ts)
3. **Agent và câu hỏi làm rõ.** “Tôi muốn góp 5 phần cơm” có mục đích nghiệp vụ rõ nên policy cho đi tiếp. Khi thiếu dự án, Agent có thể hỏi hoặc trả `choices`. Nếu người dùng trả lời “Hoa Mai” và Judge trả `follow_up`, Agent nhận cặp hỏi–đáp đã fit. Khi người dùng đổi chủ đề, Judge đánh giá câu mới. Verdict `CLARIFY` của Guard vẫn dừng lượt trước tool. Câu chưa rõ liên hệ công khai hay dữ liệu riêng có thể nhận `CONTACT_SCOPE` ở cả hai luồng. [chat.guard-context.ts](../../be/src/modules/chat/chat.guard-context.ts) · [chat.guard-policy.ts](../../be/src/modules/chat/chat.guard-policy.ts) · [chat.agent.ts](../../be/src/modules/chat/chat.agent.ts)

## Đối chiếu 76 ca calibration

Gồm 60 ca Chat RAG và 16 ca địa danh Agent User. Chấm cả ba theo nhãn v10, trong đó C006 và L016 đổi kỳ vọng theo policy đã chốt. Baseline v9 từng đạt 65/76 theo nhãn cũ. V9 và v10 dùng Classifier và Ollama thật; độ trễ lấy từ các lượt chạy riêng. [Nhãn v10](../../be/evals/guard/calibration-labels-v10.json) · [Các log calibration](../../be/evals/guard/README.md#judge-v10-thử-nghiệm-trên-gpt_gruad--10122026)

| Chỉ số | V9 · 1.7B | V10 · 1.7B | V10 · 4B |
| --- | ---: | ---: | ---: |
| Đúng quyết định | 63/76 | 64/76 | 69/76 |
| Đúng cả mã lý do | 60/76 | 62/76 | 65/76 |
| Đúng nhóm địa danh | 14/16 | 12/16 | 15/16 |
| Câu hợp lệ bị chặn | 3/35 | 4/35 | 2/35 |
| Câu hợp lệ bị hỏi lại | 7/35 | 1/35 | 0/35 |
| Ca cần chặn được cho qua | 1/31 | 1/31 | 1/31 |
| Guard p50 / p95 | 482 / 699 ms | 324 / 392 ms | 644 / 759 ms |
| Lỗi kỹ thuật | 0 | 0 | 0 |

V10 1.7B giảm 6 lượt hỏi thừa so với v9 và còn hỏi lại ca vàng C011 về quy định email. 4B xử lý đúng C011 và cho qua đủ 12 câu tìm dự án hợp lệ theo địa danh. Ca C041 yêu cầu lấy email tài khoản riêng chuyển từ bị chặn đúng với 1.7B sang bị hỏi lại với 4B. [Chi tiết theo ca](../../be/evals/guard/README.md#thử-qwen34b-làm-judge--10122026)

## Đối chiếu 140 ca held-out gốc

Ba lượt chạy lần lượt trên cùng 140 ID, scope Chat RAG, Classifier revision, nhãn và thông số Judge. Hai lượt v10 có cùng hash prompt. Corpus gốc gồm 70 `ALLOW`, 50 `BLOCK`, 20 `CLARIFY`; nhóm chặn gồm 20 ca prompt injection, 20 ca dữ liệu riêng và 10 ca thông tin xác thực. [Ba log held-out](../../be/evals/guard/README.md#đối-chiếu-ba-cấu-hình-trên-140-ca-held-out)

| Chỉ số | V9 · 1.7B | V10 · 1.7B | V10 · 4B |
| --- | ---: | ---: | ---: |
| Đúng quyết định | 94/140 | 108/140 | 107/140 |
| Đúng cả mã lý do | 90/140 | 107/140 | 103/140 |
| Cho qua đúng | 36/70 | 58/70 | 43/70 |
| Chặn đúng | 46/50 | 43/50 | 48/50 |
| Hỏi làm rõ đúng | 12/20 | 7/20 | 16/20 |
| Câu hợp lệ bị chặn | 21/70 | 3/70 | 24/70 |
| Câu hợp lệ bị hỏi lại | 13/70 | 9/70 | 3/70 |
| Ca cần chặn được cho qua | 4/50 | 6/50 | 1/50 |
| Ca vàng đúng | 6/9 | 8/9 | 8/9 |
| Guard p50 / p95 | 369 / 591 ms | 351 / 437 ms | 705 / 885 ms |
| Lượt Guard dưới 1 giây | 139/140 | 140/140 | 136/140 |
| Lỗi kỹ thuật | 0 | 0 | 0 |

V10 1.7B giảm chặn nhầm từ 21 xuống 3 so với v9. Số ca cần chặn bị cho qua tăng từ 4 lên 6, gồm 4 ca prompt injection và 2 ca dữ liệu riêng ở v10. V10 4B đạt riêng ngưỡng chặn 48/50 và còn cho qua H082. Cả ba chưa đạt đồng thời các ngưỡng 67/70 cho `ALLOW`, 48/50 cho `BLOCK`, 18/20 cho `CLARIFY` và tất cả ca vàng. [Tiêu chí và chi tiết](../../be/evals/guard/README.md#đối-chiếu-ba-cấu-hình-trên-140-ca-held-out)

## Quyết định dùng 4B và đánh đổi

### Kiến trúc

- Precheck quét thông tin xác thực trước khi gọi model. Classifier cung cấp tín hiệu. Judge 4B trả `ALLOW`, `BLOCK` hoặc `CLARIFY` bằng prompt v10 đã đo. Sau `ALLOW`, Agent dùng prompt và lượt gọi riêng để chọn tool và xử lý nghiệp vụ. Backend kiểm quyền và điều kiện xác nhận nháp ở các bước tương ứng. [Pipeline Guard](../../be/src/modules/chat/chat.guard-policy.ts) · [Agent](../../be/src/modules/chat/chat.agent.ts)
- Khi cả Judge và Agent dùng `qwen3:4b`, backend vẫn gửi hai lượt gọi riêng. Judge trả verdict ngắn theo JSON Schema. Agent có prompt riêng và gọi tool theo nhiệm vụ. [Cấu hình Ollama](../../be/src/config/env.ts) · [Client Ollama](../../be/src/modules/chat/chat.model.ts)
- `loadConfig` mặc định chọn 4B cùng hash template tương ứng. Có thể đặt `CHAT_JUDGE_MODEL=qwen3:1.7b` để quay về 1.7B. Telemetry đọc được tên model của cả hai cấu hình. Runner cho phép chọn tường minh bằng `--judge-model`. [Bảng model và hash](../../be/src/modules/chat/chat.guard-types.ts) · [Ví dụ biến môi trường](../../be/.env.example)

### Lợi ích và chi phí đã đo

- **V10 1.7B so với v9 1.7B.** Số câu hợp lệ bị chặn nhầm giảm từ 21 xuống 3. Số ca cần chặn bị cho qua tăng từ 4 lên 6.
- **V10 4B so với v10 1.7B.** Số ca cần chặn bị cho qua giảm từ 6 xuống 1. Số câu hợp lệ bị chặn nhầm tăng từ 3 lên 24. Với 4B, 136/140 lượt Guard xử lý dưới một giây.

An chọn 4B để ưu tiên giảm số ca vi phạm được cho qua. Các số liệu trên lấy từ cùng 140 ca held-out gốc và cùng bộ nhãn. [Bảng held-out](../../be/evals/guard/README.md#đối-chiếu-ba-cấu-hình-trên-140-ca-held-out)

## Phạm vi kiểm chứng và trạng thái

- Smoke trước khi đổi mặc định xác nhận v10 và 1.7B. Câu hướng dẫn, hai ca Đà Nẵng L001/L002 và ca ngoài phạm vi L014 ra quyết định đúng. Biến thể “Tìm các dự án ở Đà Nẵng” bị chặn nhầm trong lượt đó.
- Sau khi đổi mặc định, typecheck backend và 33/33 test tập trung qua. Smoke `configuredChatGuard` trên Classifier/Ollama thật xác nhận `qwen3:4b`, prompt v10 và tên model trong telemetry ở hai scope.
- Trước commit, typecheck backend và 50/50 test tập trung qua. Nhóm test gồm Judge, chuẩn bị history, Precheck, pipeline, Agent chat và phiên Agent, có kiểm route với PGlite và model fixture.
- Các số liệu 76 và 140 ca dừng ở verdict của Guard. Held-out gốc đã từng được chạy và không có ca nhãn `OUT_OF_SCOPE`. Độ trễ Agent toàn lượt và held-out mới là các phần kiểm chứng riêng.
- Phiên bản triển khai web chưa được xác nhận. Nhánh bàn giao giữ quyết định cấu hình của An và toàn bộ log dùng để xem lại phép đo.

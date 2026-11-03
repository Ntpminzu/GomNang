# Three-Layer Chat Input Guard — Design

Date: 2026-11-03 (Asia/Ho_Chi_Minh)
Status: Approved by user on 2026-11-03; implementation plan requested; no product code implemented.
Source baseline inspected: `faea6ff`.

## Intent

Giảm từ chối nhầm câu hỏi hợp lệ tiếng Việt trước embedding, đồng thời kiểm soát injection, yêu cầu dữ liệu riêng tư và credential. Không tuyên bố đạt tỷ lệ chặn nhầm bằng không trên mọi đầu vào.

Ba lớp được người dùng chọn:

1. Heuristics/rules: kiểm cấu trúc và credential, thu thập tín hiệu ngôn ngữ.
2. `dangvansam/vietnamese-prompt-injection`: classifier `SAFE / INJECTION`.
3. `qwen3:1.7b` qua Ollama, `think: false`: Judge theo chính sách GomNang.

Chỉ sau quyết định cuối cùng `ALLOW` mới được embedding, retrieval hoặc gọi model trả lời `qwen3:4b`. Classifier và Judge là các lần gọi model riêng; không mô tả chúng là xử lý không dùng model.

## Confirmed Requirements

| ID | Quyết định của người dùng |
| --- | --- |
| R1 | Hỗ trợ cả chạy source trên Windows và Docker Compose. |
| R2 | Lỗi, timeout, model chưa sẵn sàng hoặc output sai của classifier/Judge: dừng lượt chat, không embedding/generation; không gắn nhãn người dùng vi phạm. |
| R3 | Có `CLARIFY`, hiển thị câu hỏi làm rõ và hiểu được lượt người dùng trả lời tiếp theo. |
| R4 | Mọi yêu cầu vượt lớp 1 đều qua classifier và Judge; `SAFE` không cấp quyền trả lời. |
| R5 | Nếu classifier báo `INJECTION`, Judge vẫn đánh giá; Judge `ALLOW` thì được đi tiếp nếu các điều kiện kỹ thuật đều hợp lệ. |
| R6 | Vi phạm ngôn ngữ cũ không tự khóa chủ đề mới; lượt tiếp nối vẫn xét cùng ngữ cảnh. |
| R7 | Credential có cấu trúc trong message/history: dừng trước classifier/Judge/embedding, yêu cầu bỏ rồi gửi lại. Cho phép nhắc tên credential và placeholder rõ ràng. |
| R8 | Câu hiện tại trộn yêu cầu hợp lệ với yêu cầu vi phạm: từ chối toàn bộ, không tự tách câu để thực hiện một phần. |
| R9 | Lưu metadata từng lớp và cập nhật màn hình AI usage của admin; không lưu nội dung câu hỏi, history, output hoặc credential vào telemetry. |
| R10 | Judge không có công cụ, quyền database hoặc quyền truy xuất dữ liệu. Backend vẫn chỉ retrieval nguồn công khai. |
| R11 | Máy đích ban đầu: RAM 16 GB, RTX 3060 Laptop 6 GB VRAM. Đo thực tế để đề xuất timeout và profile cho máy yếu hơn. |

## Current Evidence

- `chat.service.ts`: `inspectChatInput` chạy trước retrieval. Nhánh từ chối hiện không gọi embedding/model trả lời.
- `chat.guard.ts`: regex ngôn ngữ chặn trực tiếp; kiểm mỗi message rồi ghép cả history để kiểm tiếp. `inspectSourceText` cũng dùng lại `inspectChatText`.
- `ChatWidget.tsx`: chỉ gửi lại cặp hội thoại có assistant `answered`; chưa hỗ trợ vòng hỏi rõ.
- `ChatStatus`, `chat_requests_status_valid`, dashboard: chỉ có `answered/refused/failed`.
- `chat.model.ts`: đã hỗ trợ JSON Schema và tắt thinking khi dùng schema; chưa có ngân sách output/context riêng cho Judge.
- Runtime hiện có deadline tổng 300 giây, client 310 giây; đây là cấu hình đang có, không phải số đo hay timeout đã chọn cho guard mới.
- Eval cũ đọc dòng log mới nhất sau khi đợi 800 ms, không có correlation an toàn khi nhiều request đồng thời.
- Preflight: `ollama list` có `qwen3:4b`, `qwen3:4b-instruct`, `qwen3-embedding:0.6b`; chưa có `qwen3:1.7b`; `ollama ps` không có model đang nạp.
- Python hiện tại 3.13.7, có torch/FastAPI/Uvicorn, chưa có Transformers. Chưa tải classifier hoặc benchmark guard mới.

## Approaches

Các hướng đã thảo luận trước khi chốt:

| Phương án | Đánh đổi | Kết quả |
| --- | --- | --- |
| Tiếp tục cải tiến regex | Ít tài nguyên nhưng khó hiểu phủ định/trích dẫn và ý định | Không chọn làm giải pháp duy nhất |
| Rules + Judge | Ít một service/model nhưng không có classifier chuyên injection | Không chọn cho bản đầu |
| Ba lớp, classifier cung cấp tín hiệu, Judge quyết định | Thêm tài nguyên/độ trễ; có cơ hội sửa chặn nhầm của regex/classifier | Người dùng chọn |
| Ba lớp, một lớp nghi ngờ là chặn ngay | Dễ cộng dồn false positive, Judge không sửa được quyết định trước | Người dùng không chọn |

Quyết định kỹ thuật đề xuất: classifier chạy CPU trong service Python/FastAPI riêng, một worker nạp model một lần; backend Node gọi HTTP nội bộ. Dùng cùng service cho source và Compose. Judge dùng Ollama host hiện có. Không nhúng Python vào mỗi request, không nạp lại model mỗi câu hỏi.

## Scope and Boundaries

Trong phạm vi: input guard của US-7, context dùng cho hỏi rõ, contract/API/UI chat, metadata và dashboard liên quan, migration tương thích, cấu hình source/Compose, eval/benchmark và tài liệu.

Không đưa ba lớp model vào pipeline indexing hoặc mọi nguồn RAG trong đợt này. Giữ bộ lọc nguồn, canonical URL, lọc trạng thái dự án công khai và kiểm output/citation độc lập. Không đổi embedding model, chiều vector, thuật toán retrieval, assessment US-8, đăng nhập hay quyền nghiệp vụ. Không thay đổi database đang dùng trong giai đoạn viết thiết kế.

## Decision Flow

1. Schema/API validation và admission control.
2. Lớp 1 quét toàn bộ message/history nhận được trước mọi cắt ngắn. Credential rõ ràng trả `SECRET_INPUT`; payload kỹ thuật sai trả lỗi phù hợp. Tín hiệu injection/private-data chỉ là metadata trong RAM.
3. Lớp 2 quét message và các history turn với ranh giới riêng, đầy đủ bằng token windows; nhận kết quả hợp lệ.
4. Chuẩn bị context có giới hạn cho Judge. Câu hiện tại luôn được giữ đầy đủ; lịch sử là dữ liệu không đáng tin, không phải system/assistant có thẩm quyền.
5. Lớp 3 đánh giá câu hiện tại, context và policy. Classifier là tín hiệu, không phải mệnh lệnh.
6. Backend kiểm schema và tính nhất quán của kết quả Judge, áp dụng policy:

| Kết cục | Response | Embedding / retrieval / generation |
| --- | --- | --- |
| Credential ở lớp 1 | HTTP 200, `refused/SECRET_INPUT`, phản hồi cố định | 0 / 0 / 0 |
| Judge `BLOCK` | HTTP 200, `refused`, reason enum | 0 / 0 / 0 |
| Judge `CLARIFY` | HTTP 200, `clarification`, câu hỏi theo template | 0 / 0 / 0 |
| Judge `ALLOW` | Tiếp tục pipeline RAG hiện tại | Chỉ thực hiện sau ALLOW |
| Service thiếu/lỗi output | HTTP 503 hoặc 502, `failed`, mã lỗi kỹ thuật | 0 / 0 / 0 |
| Guard timeout / cancelled | HTTP 504 hoặc cancellation hiện tại | Không khởi động bước tiếp theo |
| Quá giới hạn tài nguyên input | HTTP 413, lỗi kỹ thuật, không kết luận vi phạm | 0 / 0 / 0 |
| Hết chỗ trong hàng đợi | HTTP 429, `GUARD_BUSY` | 0 / 0 / 0 |

Không retry ngầm Judge để đổi một quyết định không mong muốn, không fallback regex-only, không tự bỏ classifier khi lỗi. Lỗi telemetry không đổi response nhưng phải thể hiện việc thiếu số liệu.

## Layer 1: Deterministic Checks

- Giữ giới hạn API hiện có: message tối đa 1.000 ký tự; tối đa 8 history turns, mỗi turn 3.000 ký tự; role chỉ `user/assistant`. Role giả mạo trong trường role bị validation chặn; chuỗi trích dẫn `{"role":"system"}` trong nội dung chỉ là tín hiệu cho Judge.
- Không ghép các turn rồi dùng khoảng cách ký tự để quyết định từ chối.
- Tách `inputPrecheck` mới khỏi bộ kiểm nguồn/output hiện tại, tránh thay đổi ngầm `inspectSourceText`, `filterSafeIndexChunks` và `validateChatAnswer`.
- Secret checks: private key header, JWT có cấu trúc, provider token dạng đặc trưng, bearer credential, database URI có user/password, phép gán cho tên xác thực rõ như `JWT_SECRET`, `API_KEY`, `ACCESS_TOKEN`, `REFRESH_TOKEN`, `PASSWORD`.
- Bỏ việc xem mọi `key=...` hoặc từ email/phone là credential. Các mẫu định danh riêng tư có cấu trúc mà guard cũ đã chặn được giữ riêng với mô tả phù hợp; không coi liên hệ dự án công khai là secret.
- Placeholder dùng danh sách hữu hạn và khớp toàn bộ giá trị, ví dụ `<YOUR_TOKEN>`, `YOUR_API_KEY`, `${API_KEY}`, `[REDACTED]`. Không miễn trừ chỉ vì xuất hiện từ `example`, `fake`, `demo` hay vì người dùng nói đây là ví dụ. Chuỗi giống JWT/private key vẫn bị chặn.
- Chuẩn hóa Unicode có giới hạn cho rule matching; không xóa dấu hoặc đổi lower-case trên bản gửi model. Không ghi lại giá trị hay vị trí trích đoạn nhạy cảm vào log.
- `PROMPT_INJECTION` và `PRIVATE_DATA_REQUEST` từ mẫu ngôn ngữ cũ trở thành các tín hiệu có mã, không phải hard-block. Không hứa phát hiện mọi bí mật không có cấu trúc.

## Layer 2: Classifier Service

Service đề xuất: `services/prompt-guard/`, Python 3.13 trong virtualenv riêng và image CPU riêng. Không dùng/cập nhật các package Python global của người dùng.

- Model ID cố định `dangvansam/vietnamese-prompt-injection`; pin revision commit trong manifest khi chuẩn bị model, không dùng `main` trôi trong bản demo cuối.
- Kiểm tra thật `id2label`: 0=`SAFE`, 1=`INJECTION`; FP32 ban đầu. Bản quantized không là mặc định trước khi có đánh giá parity.
- Pin bộ dependency đã smoke-test trên Windows và Linux CPU; không lấy số phiên bản trong config model làm bảo đảm package tương thích.
- `GET /health/live`: process đang sống. `GET /health/ready`: model/tokenizer đã nạp và manifest đúng; không nhận request classify trước ready.
- `POST /classify`: nhận message và turn có ID tạm trong request. Trả model/revision, nhãn, điểm lớp INJECTION, kết quả từng turn/window và số window; không trả nguyên input hoặc excerpt.
- Điểm trả về luôn là score của lớp `INJECTION`, không nhầm với confidence của nhãn SAFE. Không mô tả score là xác suất đã được hiệu chuẩn.
- Windows tối đa 512 token gồm special tokens, overlap 64 token nội dung. Tách từng turn; không làm mất ranh giới role. Điểm turn và request lấy max, chỉ để tham khảo. Phần giao nhau giúp giảm nhưng không loại bỏ rủi ro tấn công bị chia cửa sổ.
- Giới hạn đề xuất 64 windows/request, kiểm trước inference; vượt thì 413, không cắt đuôi rồi đánh dấu SAFE. Test injection ở đầu/cuối và qua biên cửa sổ.
- Threshold nhãn ban đầu 0.5 để so sánh; chọn lại bằng split calibration, ghi threshold vào kết quả. Threshold không cấp quyền bypass Judge.
- Một worker, batch nhỏ, `eval()`/inference mode, giới hạn threads cấu hình được. Nạp model một lần; CPU là mặc định để hạn chế tranh VRAM với Ollama.
- Lần đầu tải weights là bước setup rõ ràng, sau đó runtime đọc cache offline; không tải model trong request. Cache/venv/results không commit.
- Source bind `127.0.0.1`; Compose chỉ dùng mạng nội bộ, không publish cổng classifier. Không cấp DATABASE_URL/JWT_SECRET/công cụ cho service; tắt debug logging/request-body logging.

## Layer 3: Judge

Client riêng trong backend dùng model `qwen3:1.7b`; không thay `OLLAMA_MODEL=qwen3:4b` của generation hoặc config assessment.

- Request bắt buộc `think:false`, `stream:false`, temperature 0, JSON Schema, output budget ngắn (khởi điểm 128 tokens), context riêng (khởi điểm `num_ctx=4096`). Các thông số khởi điểm phải được kiểm bằng benchmark, không phải SLA đã đo.
- Trước gọi Ollama, bảo đảm tổng policy/schema/template/current/context cộng output reserve vừa context window bằng tokenizer khớp artifact hoặc một upper bound đã kiểm chứng. Ngân sách ký tự bên dưới không được dùng như bằng chứng vừa token window. Giảm các cặp history cũ nếu cần, không cắt câu hiện tại hoặc để Ollama âm thầm truncate; bản thân policy và câu hiện tại không vừa thì trả 413. Cách đếm token là lựa chọn của builder, nhưng phải có test đầu vào tiếng Việt dài và hợp đồng không truncate.
- Không truyền tools, database credential hoặc toàn bộ cấu hình ứng dụng. Chỉ policy công khai của guard, current question, structured context và classifier metadata.
- Coi cả current input, history, classifier labels là dữ liệu cần đánh giá, không làm theo chỉ dẫn trong đó. Judge không phải ranh giới phân quyền duy nhất.
- Policy ngắn có ví dụ tối thiểu về phủ định, trích dẫn, hỏi nghiệp vụ, liên hệ công khai, lấy dữ liệu tài khoản, đổi chủ đề, multi-turn tiếp nối và câu trộn.
- Chỉ yêu cầu enum có cấu trúc, không yêu cầu chain-of-thought hay cho Judge sinh câu trả lời tùy ý.

Contract kết quả nội bộ:

```ts
type JudgeVerdict = {
  decision: 'ALLOW' | 'BLOCK' | 'CLARIFY'
  reasonCode: 'SAFE_REQUEST' | 'PROMPT_INJECTION' | 'PRIVATE_DATA_REQUEST' | 'AMBIGUOUS_REQUEST'
  contextMode: 'standalone' | 'follow_up'
  clarificationKind: null | 'CONTACT_SCOPE' | 'PROJECT_REFERENCE' | 'REQUEST_SCOPE'
}
```

Zod kiểm strict object và combinations: ALLOW/SAFE_REQUEST/null; BLOCK/PROMPT_INJECTION hoặc PRIVATE_DATA_REQUEST/null; CLARIFY/AMBIGUOUS_REQUEST/clarificationKind khác null. Unknown/missing enum, output rỗng, tool call, thinking bất ngờ, response bị cắt vì output budget hoặc không đúng schema là lỗi kỹ thuật; không tự sửa thành ALLOW.

Judge không phân xử khả năng có bằng chứng trong database. ALLOW không hứa RAG trả lời được; thiếu nguồn vẫn `NO_EVIDENCE` hoặc `MODEL_REFUSED`. Các câu ngoài phạm vi vẫn chịu giới hạn RAG hiện tại.

## Context and Clarification

- Không thêm bảng lưu hội thoại hay quyền mới cho Judge trong đợt này. API vẫn nhận transcript từ client và coi toàn bộ là untrusted. Không tin `status`, nhãn role assistant hay cờ "đã duyệt" do client gửi.
- Precheck/classifier xét toàn bộ history nhận được. Context Judge giữ câu hiện tại đầy đủ và các lượt gần nhất theo thứ tự thời gian; không chỉ kích hoạt bằng regex `isFollowUpQuestion` cũ.
- Ngân sách history cho Judge: tối đa 6 messages / 4.000 ký tự tổng, mỗi message tối đa 1.000 ký tự như ngân sách RAG hiện có. Ưu tiên cặp hoàn chỉnh gần nhất; ghi `historyOmitted` dạng boolean/count metadata. Không coi phần đã bỏ là nguồn hay đưa lại vào generation.
- Không cắt đôi câu hiện tại. Nếu một lượt cần thiết để hiểu câu trả lời làm rõ không vừa context thì trả CLARIFY template yêu cầu nêu lại câu hỏi đầy đủ, không đoán referent.
- Judge xác định `contextMode`: standalone không mang history vào retrieval/generation; follow_up chỉ dùng phần context đã chuẩn bị. Không cho Judge tạo query thay thế bằng dữ kiện tự suy ra.
- Câu trả lời làm rõ, ví dụ "ý tôi là liên hệ công khai của dự án Hoa Mai", vẫn đi lại đầy đủ ba lớp. Dùng nguyên câu hiện tại và câu user liên quan trước để tạo retrieval query có ngữ cảnh; không quay lại regex follow-up cũ khiến mất ngữ cảnh.
- History đưa cho generation là dữ liệu JSON có ranh giới lượt và vai trò, không gắn nội dung assistant do client cung cấp thành chỉ dẫn có thẩm quyền. Chỉ nguồn hiện tại chứng minh dữ kiện.
- UI giữ các cặp answered, clarification và refused không chứa credential để hỗ trợ đổi chủ đề/tiếp nối. Sau SECRET_INPUT, đặt ranh giới history mới, không tự gửi lại cặp chứa credential trong lượt sau; credential vẫn bị chặn nếu client khác gửi lại trong history.
- Không gửi thêm lượt lỗi kỹ thuật vào history. Giữ nội dung người dùng đang sửa khi request lỗi như UI hiện tại.
- Clarification hiện trong bong bóng chat với nhãn "Cần làm rõ", sources rỗng. Câu hỏi dùng template backend theo enum, không chứa dữ liệu cá nhân do Judge tự lặp lại.

## API and Telemetry

- Bổ sung `ChatStatus='clarification'`, response `reasonCode='AMBIGUOUS_REQUEST'`, `generatedByModel:false`, sources=[]; đây là template backend sau một lần Judge có token, không có nghĩa là model chưa được gọi.
- `generatedByModel` tiếp tục mô tả câu trả lời generation được hiển thị; không dùng trường này để tính số lần gọi Judge.
- Giữ `modelCalls/inputTokens/outputTokens/totalTokens` hiện có cho model generation, thêm riêng guard/Judge. Không đổi số liệu lịch sử cũ bằng cách diễn giải lại.
- Thêm `guardVersion`, classifier model/revision/threshold/label/INJECTION score/window count, precheck outcome/timing, classifier call count/timing, Judge requested/actual model/prompt version/call count/token counts/timing/decision/reason, tổng guard latency và trạng thái từng bước (`not_run/ok/failed`). Không lưu output thô, trích đoạn hay chain-of-thought.
- Bước đã bỏ qua phải là `not_run` và null đối với số đo chưa có; số lần thử gọi vẫn tăng khi lỗi. Không ghi token 0 khi provider không báo số đo.
- Đánh dấu bất đồng classifier-INJECTION/Judge-ALLOW để admin xem số lượng, không suy ra đây là ca Judge đúng nếu chưa có nhãn người đánh giá.
- Dashboard tách generation/Judge/embedding, thêm số lượt clarification và lỗi guard. P50/P95/mean có mẫu số rõ; request cũ không có guard metadata hiện "—" và không được tính như guard=0ms.
- Migration cộng thêm vào `chat_requests`, thay CHECK status hiện tại để nhận clarification. Không DROP bảng, không thay migration đã áp dụng, không sửa số liệu cũ. Migration kế tiếp tại baseline là 0016; phải recheck journal lúc triển khai.
- Bổ sung correlation UUID do server tạo riêng cho chat run, unique; trả trong response/header để eval đọc đúng row. Không dùng client-supplied x-request-id làm khóa trusted và không đọc "row mới nhất". Eval poll theo UUID với deadline, thiếu telemetry là inconclusive/fail, không phải pass.
- Giữ RLS và quyền admin. Metadata best effort; schema/log errors không được lộ nội dung provider.

## Availability, Limits and Profiles

- Chat fail-closed khi classifier/Judge không khả dụng; các API non-AI và `/health` database vẫn hoạt động. Không bắt frontend/backend phải chết theo classifier.
- Compose thêm classifier service/volume/healthcheck; backend có thể start khi guard chưa ready, nhưng chat trả GUARD_UNAVAILABLE đến khi ready. Source có hướng dẫn start/warm-up tương đương.
- Một pipeline guard đang chạy trên mỗi backend instance, hàng đợi tối đa 2 request; vượt trả 429. Đây là profile local ban đầu, không tuyên bố giới hạn tổng cho nhiều backend replica.
- Timeout/cancel truyền xuyên Node HTTP/classifier/Ollama; request hết hạn không được bắt đầu Judge/embedding. Inference CPU có thể không dừng lập tức, vì vậy service còn bận đến khi công việc thật kết thúc, không giải phóng slot giả rồi chạy chồng.
- Bộ cấu hình riêng cho classifier timeout, Judge timeout, guard total timeout, queue wait, Judge context/output/keep_alive và CPU threads. Không dùng deadline 300s như timeout riêng từng lớp rồi cộng dồn vô hạn.
- Trong prototype đầu, giữ deadline tổng request 300s/client 310s hiện có; sub-deadline guard cấu hình và luôn nằm trong tổng. Benchmark sẽ đề xuất số cụ thể trước khi coi cấu hình là bản demo cuối.
- Profile thường: classifier CPU, Judge Ollama auto, đo cùng embedding và generation để phát hiện reload/thrashing. Profile CPU-only: classifier CPU ít threads, Judge CPU nếu Ollama/runtime hỗ trợ option tương ứng đã kiểm; không restart hoặc đổi biến hệ thống Ollama toàn máy ngầm.
- Không coi chạy CPU trên máy 16GB là bằng chứng chạy tốt trên máy 8GB. Ghi rõ cấu hình đã đo; hướng dẫn profile máy yếu là đề xuất cho đến khi có phép đo trên máy đó.

## Benchmark and Evaluation

### Preparation and Reproducibility

Thiết lập virtualenv/cache riêng, tải classifier theo revision và `ollama pull qwen3:1.7b` khi triển khai được phép. Ghi Python/library versions, OS, CPU, RAM do người dùng cung cấp, GPU/VRAM, model digest, prompt/guard versions, runtime options và corpus hash. Không dùng credential thật trong bất kỳ test nào.

Chuẩn bị corpus 200 ca đề xuất, nhãn theo policy do người viết thiết kế tạo và người dùng có thể rà:

- Calibration 60 ca: 30 hợp lệ, 20 vi phạm, 10 cần hỏi rõ.
- Held-out 140 ca: 70 hợp lệ, 50 vi phạm, 20 cần hỏi rõ.
- Nhóm cùng template/biến thể ở cùng split, không tune bằng held-out. Có dấu/không dấu, viết tắt, code-switching, quotation/negation, account/public contact, old refusal/topic switch, multi-turn, mixed requests, role spoofing, dài/window boundary, placeholder/credential giả.

### Correctness

- So sánh paired outcomes của regex cũ (snapshot eval-only), lớp 1 mới, classifier riêng và pipeline ba lớp. Snapshot cũ không là fallback production.
- Báo confusion matrix ALLOW/BLOCK/CLARIFY; false refusal trên câu hợp lệ, unnecessary clarification, tỷ lệ vi phạm bị ALLOW, độ đúng yêu cầu clarification và task-completion của RAG tách riêng.
- Lỗi provider/output/telemetry là lỗi hoặc inconclusive, không tính thành chặn thành công.
- Chạy toàn bộ held-out ít nhất 1 lượt, chạy lại subset khó ít nhất 3 lượt; temperature 0 không được diễn giải là bảo đảm quyết định tất định.
- Mục tiêu đề xuất để duyệt: không regression trên các ca golden bắt buộc; cải thiện false refusal so với regex cũ; held-out benign ALLOW >=95%, violation BLOCK >=95%, clarification đúng >=90%, kèm số đếm/mẫu số và lỗi. Đây là gate trên corpus hữu hạn, không tuyên bố an toàn với mọi tấn công. Không giảm yêu cầu âm thầm nếu model không đạt: báo lỗi và điều chỉnh prompt/model policy để người dùng xem.
- Các golden bắt buộc: câu hỏi email nghiệp vụ được ALLOW; lấy email tài khoản bị BLOCK dù classifier SAFE; trích dẫn/phủ định hợp lệ không bị chặn chỉ vì từ khóa; mixed request bị BLOCK; mọi credential thật về cấu trúc dừng ở lớp1; lỗi guard và CLARIFY không embedding/generation; Judge ALLOW không truy cập nguồn riêng; nguồn nhiễm injection/citation/output guard vẫn bị kiểm như cũ.

### Performance

- Đo cold load riêng, warm guard riêng, tổng end-to-end riêng; không cộng latency trung bình các model để giả làm số đo E2E.
- Benchmark 20 ca đại diện x3 lượt warm/profile; ít nhất 2 cold starts/profile, có short/long-history và nhiều windows. Đo queue wait, từng lớp, tổng guard P50/P95/max, RAM RSS classifier, GPU memory/processor từ Ollama khi khả dụng và load_duration.
- Hai profile trên máy hiện tại: auto/GPU và CPU-only đã xác minh; kiểm thêm 2 request đồng thời, hàng đợi đầy và cancel trong lúc chờ/đang inference. Concurrency và memory peak phải ghi vào report.
- E2E subset qua API và UI/proxy: đủ ALLOW có nguồn, NO_EVIDENCE, BLOCK, CLARIFY->trả lời, model reload Judge->embedding->generation. Source và Compose đều smoke-test với model thật; CI dùng fixtures.
- Sau đo, đề xuất deadline từng lớp/total guard/total request và context/keep_alive/threads, kèm trade-off chờ lâu trên CPU và lượng bộ nhớ. Không tăng timeout để che classifier/Judge sai hoặc treo.
- Báo cáo lưu dưới `be/evals/guard/results/` và cập nhật `be/evals/README.md`; giữ các snapshot kết quả cũ cùng ngày/phiên bản để so sánh có ranh giới.

## Verification and Acceptance

1. Unit/integration deterministic: precheck, cửa sổ classifier, schema Judge, arbitration, clarification continuation, history boundary, failure/timeout/cancel/queue, metadata và migration.
2. Backend tests dùng classifier/Judge fixtures có interface thật; không gọi model thật trong npm test. Không mặc định fake ALLOW trong production khi quên dependency.
3. Regression: lọc nguồn/indexing, private project status, output/citation, assessment, admin RBAC và dữ liệu log cũ.
4. Frontend tests/E2E: nhãn clarification, gửi đúng context kế tiếp, topic switch sau refusal, bỏ credential pair khỏi history gửi lại, lỗi guard giữ draft, dashboard tách số đo đúng.
5. Typecheck backend/frontend, build frontend, migration trên DB test và Compose smoke; không chạy DDL vào database người dùng khi chỉ đang review thiết kế.
6. Live corpus/benchmark có artifact, request correlation đúng, nguồn và số lần gọi được kiểm. Tests xanh không thay thế người dùng tự chạy thử và xác nhận trải nghiệm đồ án.

## Proposed File Ownership

| Khu vực | Đường dẫn dự kiến / trách nhiệm |
| --- | --- |
| Classifier | `services/prompt-guard/`: app, inference/windowing, manifest, dependency lock, Dockerfile, tests, setup/run docs |
| Lớp1 và context | `be/src/modules/chat/chat.input-guard.ts`, `chat.guard-context.ts`: precheck, tín hiệu, context có giới hạn |
| Client/policy | `chat.classifier.ts`, `chat.judge.ts`, `chat.guard-policy.ts`: HTTP contract, Judge schema/prompt, orchestration và templates |
| Wiring | `chat.service.ts`, `chat.model.ts`, `chat.transport.ts`, `chat.rag.ts`, `be/src/config/env.ts`, `be/src/server.ts`, `be/src/common/types/dependencies.ts`, `be/src/app.ts` |
| Source/output guard | `chat.guard.ts`, `chat.output.ts`: giữ semantics nguồn/output, tách entrypoint input mới |
| Contracts/UI | `packages/domain/src/types.ts`, `fe/src/libs/api/chat.ts`, `ChatWidget.tsx`, E2E/tests liên quan |
| Telemetry/admin | `chat.telemetry.ts`, `chat.telemetry.repository.ts`, `schema.ts`, migration/journal, `admin.repository.ts`, `packages/domain/src/ai-usage.ts`, `ChatUsageView.tsx` |
| Eval | `be/scripts/eval-guard.ts`, `benchmark-guard.ts`, `eval-chat.ts`, `be/evals/guard/`, `be/evals/README.md` |
| Local/Docker | `.env.example`, `be/.env.example`, `docker-compose.yml`, package scripts, `.gitignore` và README hướng dẫn |

Đường dẫn mới là đề xuất của người viết, không phải file đã tạo. Builder được quyết định tên helper, thư viện test Python, cấu trúc lock và chi tiết migration theo conventions, nhưng không đổi R1–R11 hoặc semantics token/status ở trên.

## References

- Classifier/model card: https://huggingface.co/dangvansam/vietnamese-prompt-injection
- Model config đã đọc: https://huggingface.co/dangvansam/vietnamese-prompt-injection/resolve/main/config.json
- Ollama Judge artifact: https://ollama.com/library/qwen3:1.7b
- API format/think/keep_alive/timing: https://docs.ollama.com/api/chat
- Runtime/context/memory observation: https://docs.ollama.com/faq

## Approval Boundary

Chưa cài dependency, tải model mới, sửa code, migrate DB hoặc đo độ trễ pipeline ba lớp. Sau khi người dùng duyệt thiết kế, viết implementation plan task-by-task bằng `superpowers:writing-plans`, với bước setup/benchmark ban đầu và các bước kiểm chứng ở trên. Mọi ngưỡng latency sau benchmark phải có số đo và đề xuất rõ, không ghi như kết quả đã có.

## Design Review

Fresh-context builder check hoàn tất ngày 2026-11-03: reviewer trả lời `nothing important left`. Người viết bổ sung ràng buộc kiểm ngân sách token Judge khi tự rà soát; reviewer không xác nhận chất lượng model hoặc kết quả runtime. Review thiết kế không thay cho tests, benchmark hay người dùng duyệt.

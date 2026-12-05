# Theo dõi lượt Chatbot RAG

An duyệt triển khai trên nhánh `codex/admin-chat-tracking`, từ `main` tại `5b77add`. Quyết định cuối ngày 05/12/2026 là hiện nguyên văn câu hỏi ngay trong bảng Chat của Admin và lời đáp trong chi tiết lượt. Admin đọc bằng phiên hiện tại, không qua biểu mẫu lý do. Quyết định này áp dụng cho Chat RAG.

Đối chiếu [API contract US-9](../../api-contract.md#mở-rộng-theo-dõi-lượt-chatbot-rag), [SCRUM-74](https://phaman0301.atlassian.net/browse/SCRUM-74), [SCRUM-75](https://phaman0301.atlassian.net/browse/SCRUM-75), [SCRUM-76](https://phaman0301.atlassian.net/browse/SCRUM-76), [SCRUM-77](https://phaman0301.atlassian.net/browse/SCRUM-77) và [SCRUM-78](https://phaman0301.atlassian.net/browse/SCRUM-78).

## Các bước triển khai

1. Migration `0033_chat_admin_tracking` thêm `stage_timings_ms` vào `chat_requests` và bảng `chat_request_contents` liên kết theo mã lượt, có index theo thời điểm hết hạn. Áp dụng RLS và thu hồi quyền trực tiếp từ PUBLIC, anon và authenticated.
2. Endpoint chat vẫn cho khách gửi. Backend xác minh Bearer nếu có. User và Verifier có phiên hợp lệ được lưu nguyên văn câu hỏi của lượt hiện tại và lời đáp thực tế, gồm lời chào, hỏi lại và từ chối. Khi lỗi trước khi có lời đáp, lưu `reply: null`. Khách và Admin gửi chat chỉ có metadata. Lịch sử client gửi chỉ phục vụ xử lý lượt.
3. Đo thời gian chờ, precheck, classifier, Judge, embedding, tìm nguồn SQL, sinh lời đáp và kiểm đầu ra. Dùng phép đo Guard cũ nếu có. Thống kê số mẫu, p50 và p95 trên toàn khoảng lọc. Số 0 là giá trị đo được. Tầng chưa có số đo trả null.
4. `GET /api/admin/ai-usage?chatMessages=1` cung cấp câu hỏi cho tối đa 50 lượt gần nhất. `GET /api/admin/ai-usage/chat/requests/{requestId}` trả timing và cặp hỏi–đáp nếu còn hạn. Hai route dùng phiên Admin và `Cache-Control: no-store`. Ở mốc 90 ngày tính từ `startedAt`, API trả rỗng phần nội dung. Backend dọn hàng hết hạn lúc khởi động và mỗi ngày, giữ metadata cùng số đo.
5. Bảng Chat hiển thị câu hỏi dưới dạng văn bản thuần. Chọn mã lượt để xem chi tiết và lời đáp. Ẩn **Model yêu cầu / thực tế**, **Embedding model** và **Prompt / query prompt** trên bảng Chat. DB và DTO metadata tiếp tục có các trường đó. Tab đánh giá hồ sơ giữ luồng hiện có.

## Kiểm chứng và phát hành

- Kiểm HTTP quyền Admin, đăng nhập tùy chọn, giữ nguyên văn, lượt Guest/Verifier/Admin, lỗi đầu ra, thống kê cũ và mốc dọn 90 ngày. Kiểm migration trên DB tạm có dữ liệu cũ và quyền mặc định cho anon/authenticated.
- Kiểm qua Edge trên backend và DB tạm. Người dùng gửi từ widget, Admin đọc câu hỏi ngay trong bảng và lời đáp trong chi tiết. Bao gồm hiển thị mobile, bộ lọc, tab đánh giá hồ sơ và ba cột đã ẩn.
- Trước khi phát hành, chạy migration `0033` và triển khai backend có journal tương ứng, rồi triển khai frontend. Luồng hội thoại AI-09 và Agent thuộc các đợt triển khai riêng.

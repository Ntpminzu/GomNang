# Test SCRUM-71/69 bằng Postman

Code BE và Supabase đã được cập nhật0019/0020 ngày30/11/2026 theo yêu cầu của An, journal21/21. Bản sao lưu và smoke HTTP đã có tại [evidence](evidence/scrum-71-69-verification.md#triển-khai-supabase-ngày30112026). Khởi động hoặc chạy lại BE bằng `npm.cmd run dev:be`, kiểm GET /health. Server smoke đã đóng sau kiểm tra, không thay terminal dev của bạn. Không cần áp dụng lại migration hay reset DB để test.

## Chuẩn bị

1. Mở collection **GomNang API** trong Postman Local View. Đặt base_url=http://localhost:4000.
2. Dùng tài khoản admin có sẵn, đăng nhập qua Auth; copy access token vào biến collection **admin_token**. Chỉ đăng nhập không tự cấp quyền admin; kiểm GET /api/auth/me có role=admin. Nếu chưa có admin, dùng quy trình bootstrap-admin hiện có do người phụ trách thực hiện.
3. Đăng nhập chủ dự án, đặt **token** bằng token chủ; không thay admin_token. Chủ có thể đăng nhập Google qua luồng Auth hiện có. Hai biến token cho phép đổi vai mà không phải đăng nhập lại mỗi request.
4. Chọn dự án thử nghiệm, đặt **project_id** bằng UUID từ GET Admin Projects. Nên dùng dự án đã published/in_progress và một draft riêng. Không dùng dự án thật đang hoạt động để thử hủy.

Năm request mới trong thư mục **Admin** dùng admin_token riêng: List Admin Actions, List Admin Projects, Get Admin Project, Hide Project, Restore Project. Request ở các thư mục khác kế thừa token. Để thử guest, chọn Authorization → No Auth tại request.

## Kịch bản chính

| Bước | Request/thao tác | Kết quả cần kiểm |
| --- | --- | --- |
| 1 | GET /api/admin/projects?q=<tên không dấu>&page=1&pageSize=20 | 200; đúng tên, total/page/pageSize/totalPages; item có moderation và pendingMoneyCount. Có thể tìm UUID đầy đủ. |
| 2 | GET /api/admin/projects/{id} | 200; kiểm status, coordinator, payout theo quyền admin, audit, pendingMoneyCount. |
| 3 | Hide Project, reason hợp lệ | 200; status giữ nguyên, moderation có hiddenAt/reason. |
| 4 | Hide lần nữa | 409 PROJECT_ALREADY_HIDDEN; nhật ký không tăng. |
| 5 | GET /api/admin/actions?targetType=project&targetId={id} | Có đúng một project_hidden của thao tác vừa thành công, đúng actor/reason/before/after. |
| 6 | GET /api/projects/{id} bằng token chủ | 200; moderation hiện lý do. |
| 7 | Cùng GET bằng guest/user khác/verifier khác/thủ quỹ cũ | 404 PROJECT_NOT_FOUND. Không dùng verifier là chính chủ để thử trường hợp “verifier khác”. |
| 8 | GET /api/projects?q=<tên>; GET /api/users/{ownerId}/profile bằng guest | Dự án ẩn bị loại khỏi items, total, hồ sơ và stats. |
| 9 | Chủ POST /api/projects/{id}/start hoặc /updates với body hợp lệ | 409 PROJECT_HIDDEN. Chọn thao tác actor vốn có quyền; schema sai có thể trả400 trước. |
| 10 | Restore Project, reason hợp lệ | 200; moderation=null, vòng đời giữ nguyên. |
| 11 | Restore lần nữa | 409 PROJECT_NOT_HIDDEN; không thêm log. |
| 12 | Lặp bước5 | Thêm project_restored; before chứa cờ ẩn, after.moderation=null. |
| 13 | GET public detail sau restore | 200 nếu vòng đời công khai. Restore draft vẫn không cho guest đọc. |

## Biên, quyền và phân trang

- Bỏ admin_token →401; thay bằng token user/verifier →403 ở API admin.
- Reason thiếu/rỗng/9/1001 ký tự hoặc có field lạ →400 BAD_REQUEST. Lý do 10/1000 ký tự hợp lệ. Đếm Unicode code point sau trim; không dùng ký tự U+0000.
- UUID sai/không tồn tại/xóa mềm →404 PROJECT_NOT_FOUND.
- GET projects với hidden=true/false; status=draft/pending_verification/published/in_progress/completed/cancelled. hidden=yes, page=0, pageSize=101, page lặp, field lạ →400.
- GET actions với action=project_hidden hoặc project_restored hoặc verifier_created; targetType và targetId. from/to phải gửi cùng, YYYY-MM-DD, tính cả ngày cuối theo UTC+7. from>to hoặc ngày sai →400.
- page vượt totalPages →200, items=[], giữ page. pageSize=1 để kiểm trang liên tiếp và thứ tự mới nhất trước.
- Tạo verifier qua request hiện có bằng token admin rồi kiểm action=verifier_created. Log chỉ có role trong after, không có password/token. Request tạo verifier hiện có kế thừa token nên cần chuyển token sang admin khi dùng request đó.

## Luồng liên quan

- Mở **Stream Contribution Events** cho dự án đang công khai bằng guest, rồi Hide bằng admin. Stream nhận access-lost và đóng. Stream chủ/admin tiếp tục hoạt động. Nối mới bằng guest khi đang ẩn nhận404.
- Dùng file đã gắn khoản chi approved: trước ẩn guest xem được; sau ẩn chỉ chủ/admin xem. Thủ quỹ cũ dù từng tải file cũng nhận404.
- Có khoản góp cũ: chủ vẫn xử lý các bước hợp lệ; người góp chỉ rút committed của mình. Khoản mới bị chặn; hủy dự án vẫn tuân thủ luật hiện tại và không xóa lịch sử. pendingMoneyCount chỉ đếm committed/delivered của tiền.
- Với RAG đã index dự án thử: trước ẩn truy được, sau ẩn không trả nguồn đó dù index cũ còn. Restore dùng lại đoạn còn; nếu đã chạy rag:index khi ẩn thì cần index lại sau restore. Chất lượng câu trả lời thật phụ thuộc model/embedding, kết quả fixture tự động chỉ kiểm quyền và wiring.
- Nếu đánh giá dự án B từng tham chiếu dự án A, ẩn A rồi đọc B/queue: không còn tên/ID A trong assessment. Verdict gốc vẫn giữ để giải trình.

Kiểm SQL bất biến, rollback log, request đồng thời, hide lúc model chờ và nâng cấp DB có dữ liệu dùng automated tests, xem [evidence](evidence/scrum-71-69-verification.md). Postman thủ công chưa được coi là đã Pass chỉ vì có kịch bản này.

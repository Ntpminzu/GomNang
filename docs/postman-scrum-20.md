# Test SCRUM-20 bằng Postman

Source BE20 dùng schema Supabase0019/0020 đã có; thay đổi20 không cần migration mới. Khởi động `npm.cmd run dev:be`, GET /health phải200/db=ok. Kịch bản này là hướng dẫn, chưa ghi nhận các thao tác qua ứng dụng Postman đã Pass.

## Chuẩn bị và cách đổi vai

- Mở collection GomNang API. base_url=http://localhost:4000; project_id là UUID dự án thử, không sửa/duyệt dự án thật đang hoạt động để kiểm thử.
- Dùng token chủ, verifier khác, user khác lần lượt trong biến `token`; `admin_token` dành các request Admin. Không lưu token thật vào Git. Tài khoản Google dùng luồng Google hiện có, verifier/admin dùng mật khẩu theo auth hiện tại; không tự đổi role/mật khẩu để test.
- Request Projects → Get Project dùng token kế thừa. Request mới Get Project as Guest dùng No Auth, không cần xóa biến token. Reject Project mới nằm trong Verification.
- Chủ tạo nháp thử rồi lưu project_id; chuẩn bị verifier khác không là chủ/thủ quỹ cũ, tài khoản admin đã cấp, user khác. Thủ quỹ cũ chỉ kiểm nếu có dữ liệu thử lịch sử hợp lệ.

## Theo dõi một dự án qua vòng đời

| Bước | Vai và request | Kết quả cần kiểm |
| --- | --- | --- |
| 1 | Chủ POST /api/projects, form hợp lệ theo22/24 | 201 ProjectDetail; permissions.actions.editDraft/deleteDraft/submit=true; view.privateDossier=true. |
| 2 | GET /api/projects/{id}, lần lượt guest/user khác/verifier khác | Nháp trả404 PROJECT_NOT_FOUND. Chủ/admin đọc200. |
| 3 | Chủ PUT /api/projects/{id}, rồi POST /submit | 200; response sau submit là pending_verification, editDraft/deleteDraft/submit=false. Không còn quyền của trạng thái draft cũ. |
| 4 | Verifier GET detail pending | 200; view.privateDossier/assessment=true, actions.review/requestAi=true nếu không xung đột lợi ích. latestAssessment có thểnull nếu chưa có đánh giá. |
| 5 | Verifier Reject Project, reason hợp lệ | 200 chỉ gồm id,status=draft,accessLost=true. Không có detail/rejectionReason/auditLog riêng. |
| 6 | Verifier GET lại; chủ GET lại | Verifier404. Chủ200, thấy rejectionReason, audit trả hồ sơ và quyền sửa/gửi lại. |
| 7 | Chủ sửa rồi gửi lại; verifier Review Project decision=approve | 200 ProjectDetail published. Verifier không còn quyền review/requestAi, latestAssessment/rejectionReason=null. |
| 8 | Guest GET project published | 200; có permissions, mọi actions=false, dữ liệu công khai giữ; latestAssessment/rejectionReason/payout=null; audit nội bộ bị loại. |
| 9 | Chủ GET cùng project | 200; còn assessment/rejection/audit riêng theo dữ liệu hiện có. Không tự thay giá trị DB vì guest bị lọc. |
| 10 | Chủ POST /start rồi /complete với report hợp lệ | Response permissions theo in_progress/completed. complete=false nếu khoản góp committed/delivered hoặc chi pending còn treo. Không đủ điều kiện thì giữ lỗi nghiệp vụ hiện tại. |

## Kiểm tab, field và hành động

- permissions gồm `view`, `tabs`, `actions`; mọi leaf boolean. Contract có đầy đủ tên trường tại [API contract](api-contract.md).
- Draft/pending chỉ needs/history; assessment là panel theo view.assessment. Vòng đời công khai có updates/contributions/history, ledger cần ít nhất một need.kind=money.
- Người ngoài không thấy đánh giá quy tắc/AI và lý do trả hồ sơ, kể cả sau công khai. Public audit giữ các sự kiện published/in_progress/completed/cancelled; reason bước xác minh công khai bịnull, lý do hủy được giữ. Audit đóng góp/chi giữ hiện trạng, không xem test này là nghiệm thu41.
- Tiền nhận giữ contract22/24: chủ/verifier có quyền mở dự án được payout; user khác/guestnull. Admin ở GET thông thường không là chủ nhậnnull; GET Admin Project trả payout và view.payout=true.
- Thử `?context=admin&role=admin` với user thường trên public detail: không tăng quyền, không lấy được dữ liệu riêng.
- User thường đã đăng nhập có contribute=true khi tồn tại nhu cầu nhận được lượng1 theo luật cũ. Không cam kết thật chỉ để kiểm quyền hiển thị; POST vẫn kiểm quantity/remaining/payout/quyền mới nhất.
- recordExpense=true cho phép mở form theo role/state, không bảo đảm amount/need/số dư bất kỳ hợp lệ. reviewExpenses chỉtrue nếu có khoản cũ được phép duyệt, không cho tự duyệt.

## Kết hợp với dự án ẩn69

Ẩn dự án thử bằng Admin → Hide Project. Guest/user khác/verifier khác/thủ quỹ cũ GET404. Chủ/admin đọc200 và moderation; các ghi mới có permissions=false. Chủ vẫn xem tab khoản cũ, hủy/duyệt khoản cũ nếu rule hiện có cho phép. Khôi phục không đổi vòng đời; khôi phục draft không cho verifier/guest đọc.

Session hết hạn/sai token401, UUID sai/không tồn tại/xóa mềm404. Khi404 hoặc accessLost=true, FE21 phải bỏ data cũ. Khi SSE báo access-lost cũng xóa detail/cache theo quyền; UI hiện tại chưa được nghiệm thu cho FE21.

Assessment từng tham chiếu hồ sơ khác phải lọc theo quyền người đang xem. NếuB pending có similarProjects trỏA đã trở về draft, verifier khác không được thấy tên/IDA quaB hay queue; owner/admin được thấy khi có quyền đọcA. Lọc hidden/deleted của69 vẫn giữ. Dùng automated fixture để kiểm sentinel và dữ liệu gốc, không tạo dữ liệu bí mật giả lên Supabase dùng chung.

## Kiểm tự động

Domain: project-visibility.test.ts, project-permissions.test.ts. HTTP thật trên DB cô lập: project-detail-visibility.test.ts; regression69 ở admin-moderation.test.ts. Mock: fe/tests/project-visibility.test.ts. Xem [evidence](evidence/scrum-20-verification.md) để biết checks đã chạy và giới hạn. Test fixture AI không xác nhận chất lượng provider thật hoặc nghiệm thu màn FE.

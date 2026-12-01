# Bằng chứng kiểm SCRUM-34 và SCRUM-36

Phạm vi là BE và shared DTO. An chốt cách mở hồ sơ theo vai, mã lỗi sau khi trả và quyền xem lịch sử sau công khai, rồi duyệt [kế hoạch triển khai](../superpowers/plans/2026-12-01-scrum-34-36.md).

## Ca kiểm qua HTTP và PGlite

| Hành vi | Bằng chứng |
| --- | --- |
| SCRUM-34, xung đột lợi ích | Cùng tài khoản verifier/chủ đọc GET thường được. GET xác minh và hai POST nhận `403 CONFLICT_OF_INTEREST`. Verifier là thủ quỹ cũ vẫn mở được hồ sơ và có quyền đánh giá/duyệt. |
| SCRUM-34, dữ liệu nhận tiền | GET xác minh trả tài khoản hiện tại và tên ngân hàng. Hai đường đọc trả cùng DTO lịch sử. Query lặp, query sai và số lần nộp ngoài giới hạn trả `400`. |
| SCRUM-36, lịch sử và quyền | Chủ xem được ở nháp. Verifier khác xem được sau công khai, bị chặn khi hồ sơ về nháp hoặc bị ẩn. Guest và caller ngoài phạm vi nhận đúng lỗi. Cả hai đường đọc đặt `no-store`. |
| SCRUM-36, đúng lần và đúng tài khoản | Trả lần 1, đổi ngân hàng và số tài khoản, nộp lại, duyệt lần 2. Hai bản chụp giữ thông tin đúng lúc gửi và có quyết định riêng. Hai verifier duyệt song song chỉ có một người thành công. |
| Trạng thái cũ hoặc request chậm | Sau khi trả, GET của verifier khác nhận `404` và POST nhận `409 PROJECT_NOT_PENDING`. Hai POST nhận `409 SUBMISSION_CHANGED` với số lần đã cũ. AI chạy trước khi hồ sơ bị trả rồi nộp lại không ghi assessment cho lượt mới. |
| Tính nhất quán DB | Lỗi ghi audit rollback quyết định và trạng thái. DB chặn khóa ngoại sai dự án, quyết định trùng và lý do reject thiếu hoặc chỉ có tab/xuống dòng. Trigger chặn UPDATE/DELETE/TRUNCATE quyết định. |
| Tương thích dữ liệu cũ | Test nâng từ 0020 qua 0021 giữ nguyên row project và snapshot, giữ trigger snapshot và bật RLS cho bảng mới. Hồ sơ chỉ có lý do trả, hồ sơ pending cũ và snapshot đã xử lý thiếu quyết định đều có dữ liệu trả theo contract. |

Các ca nằm ở [verification-history.test.ts](../../be/tests/integration/verification-history.test.ts). Test quyền action của thủ quỹ cũ đã cập nhật trong [project-permissions.test.ts](../../packages/domain/src/project-permissions.test.ts), theo thay đổi nghiệp vụ của SCRUM-34.

## Kết quả chạy

- Trước khi thay đổi, suite nền đạt 290/290. Test mới chạy trước logic BE đã chỉ ra các nhánh còn thiếu như GET xác minh, quyền thủ quỹ cũ, lịch sử và kết quả AI chậm.
- Bộ kiểm tập trung sau khi triển khai đạt 84/84 gồm domain, chi tiết dự án, luồng nộp hồ sơ, lịch sử mới và API integration. Typecheck BE/FE đã chạy thành công.
- Reviewer độc lập rà quyền, dữ liệu cũ, transaction và khớp lần nộp. Đã bổ sung mã lỗi GET xác minh trong contract và phiên `outsiderToken` trong Postman. Ca SQL với lý do chỉ có tab/xuống dòng tái hiện lỗi trước khi sửa CHECK. Drizzle xác nhận schema và snapshot migration khớp nhau sau khi cập nhật.
- Lượt cuối sau sửa review, `npm.cmd test` đạt **297/297** gồm 69 domain, 192 BE và 36 FE. `npm.cmd run typecheck` đạt cho BE và FE.
- `npm.cmd run build` thành công sau khi chạy lại với quyền mạng để Next.js tải font Be Vietnam Pro. Lượt sandbox đầu dừng tại bước tải font.
- `graphify update .` cập nhật 2.551 node và 8.459 cạnh. Máy hiện thiếu bộ phân tích SQL của Graphify. Migration được kiểm riêng bằng Drizzle và PGlite.

## Tích hợp và nghiệm thu

Smoke API dùng fixture cục bộ và model giả để kiểm luồng ghi khi nộp lại. [Hướng dẫn Postman](../postman-scrum-34-36.md) dùng dữ liệu tài khoản giả. FE-35/37, Postman có phiên và provider thật còn chờ nghiệm thu. SCRUM-38/80 xử lý quyền nhận và giữ hồ sơ.

## Áp dụng Supabase ngày 01/12/2026

- An yêu cầu áp dụng migration. Preview kiểm hash và timestamp của 21 mục journal hiện có, xác nhận chỉ `0021_verification_decisions` đang chờ.
- Trước khi ghi, `pg_dump` 18 tạo archive custom của schema `public` và `drizzle` qua TLS `verify-full`, dùng cùng snapshot với transaction migration. Archive cục bộ trong thư mục gitignored `be/.data/verification-migration-2026-12-01T08-48-19-399Z/`, kích thước 277.242 byte. `pg_restore --list` xác nhận có mục dữ liệu của 16 bảng ứng dụng và journal. SHA-256 `bf1ce2086362e72f7f5d4d5b872ecad00fd5479a2bf0a08bb151ab0f64a4cbe9`. Chưa diễn tập restore.
- Migration và journal commit trong cùng transaction. Kết nối mới xác nhận journal **22/22**, bảng `verification_decisions` có RLS bật, 0 policy, 6 constraint hợp lệ, 3 index unique hợp lệ, 2 trigger đang bật và 0 quyết định. Số dòng cả 16 bảng cũ giữ nguyên so với snapshot trước migration, gồm 42 dự án và 1 snapshot nộp xác minh.
- Express tạm trên loopback khởi động với DB Supabase và được đóng sau khi kiểm. `GET /health` trả `200` với `db=ok`, `GET /api/projects` trả `200`. Hai GET xác minh và lịch sử thiếu token trả `401 AUTH_REQUIRED`. Smoke chỉ đọc. Luồng xác minh có phiên và ghi quyết định trên dữ liệu Supabase còn chờ nghiệm thu.

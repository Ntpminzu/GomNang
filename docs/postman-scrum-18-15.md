# Test SCRUM-18/15 bằng Postman

Nhóm này không có migration mới. Dùng schema hiện có sau69, chạy lại BE với source mới bằng npm.cmd run dev:be. GET /health cần200/db=ok. Kịch bản dưới đây chưa được coi là đã Pass qua ứng dụng Postman.

## Chuẩn bị

1. Mở collection GomNang API. base_url=http://localhost:4000. Hai request List Projects và Get User Profile đã đặt No Auth; không cần xóa token đăng nhập để thử guest.
2. Dùng project_id là UUID một dự án thử đủ điều kiện công khai, user_id là chủ hoặc người góp thử. Không ẩn/hủy dự án thật đang hoạt động để kiểm chức năng.
3. Nếu cần hide/restore, đặt admin_token của admin có sẵn rồi dùng request Admin. Để kiểm riêng chủ, token của chủ dùng ở GET detail/My Dashboard. Không lưu token thật vào file Git, không đổi role/mật khẩu chỉ để test.
4. Dữ liệu nháp/chờ/ẩn/xóa có thể chưa đủ trong DB đang dùng. Khi thiếu, dùng automated fixture đã có bằng chứng; không tự gán Pass ca chưa có dữ liệu.

## SCRUM-18 — Danh sách và tìm kiếm

| Bước | Request/thao tác | Cần kiểm |
| --- | --- | --- |
| 1 | GET /api/projects | 200, items/total/page/pageSize/totalPages/stats; không có draft/pending/hidden/deleted. Mặc định không hiện cancelled. |
| 2 | Thêm q theo tên không dấu/hoa thường, địa điểm hoặc nhóm thụ hưởng | Chỉ kết quả khớp được trả; stats giữ toàn bộ nguồn công khai, không đổi theo q. |
| 3 | q không có kết quả, page=99 | items=[],total=0,page=1,totalPages=1; stats vẫn có thể khác0. |
| 4 | kind lần lượt money/goods/labor/skill/venue | Chỉ dự án có nhu cầu tương ứng; các field thống kê toàn cục không đổi. volunteer không phải enum hợp lệ. |
| 5 | status=draft hoặc pending_verification | 200, items rỗng; token chủ/admin cũng không mở dự án riêng qua list. |
| 6 | status=cancelled | Chỉ hiện cancelled đủ điều kiện; dự án đã hủy nhưng đang ẩn vẫn bị loại. |
| 7 | sort=soon/needed/newest | Gần ngày bắt đầu/thiếu nhiều/mới tạo; completed/cancelled xuống cuối. Khóa phụ id giúp ổn định khi dữ liệu không đổi. |
| 8 | pageSize=1 hoặc2, đi từng trang | total là số kết quả khớp sau lọc; không trùng/mất dòng khi dataset không đổi. |
| 9 | page vượt totalPages | Response tự về trang cuối, không giữ page sai rồi trả rỗng như API admin. |

Mở queryParams của List Projects để bật/tắt từng điều kiện. Giới hạn q100 sau trim, page1–10000, pageSize1–48 mặc định9. page0/10001, pageSize0/49, sort/kind/status sai hoặc query scalar lặp không hợp lệ trả400 BAD_REQUEST. Field lạ giữ hành vi bị bỏ qua hiện có.

Stats.open đếm published/in_progress. coveragePct và missingNeeds theo nhu cầu của nhómopen. confirmedUnits giữ tổng confirmedQty của nguồn công khai, là chỉ số legacy gồm nhiều đơn vị, không phải tổng tiền VND. Không dùng số lượng ở card trong một trang để suy ra globalstats.

## Hide/restore và trang bị thu hẹp

Ghi lại list/stats/profile trước khi ẩn dự án thử. Hide bằng API admin; gọi lại list, tìm đúng từ khóa dự án, thử các kind/sort. Dự án không được quay lại; total và các stats liên quan phải giảm. Nếu trang cuối biến mất, request trang cũ tự về trang cuối mới.

Nếu tất cả dự án công khai trong môi trường thử bị ẩn, list trả items=[],total=0,page=1,totalPages=1 và bốn stat bằng0. Không ẩn hàng loạt dữ liệu thật để kiểm ca này; automated fixture đã thực hiện trên DB cô lập.

Restore giữ vòng đời và cho phép hiện lại khi đủ điều kiện. Restore draft/pending không làm công khai. Hide/restore không đổi quantity/status khoản góp hoặc dữ liệu người dùng. Chủ vẫn đọc dự án ẩn qua detail20/dashboard69 theo quyền riêng.

## SCRUM-15 — Hồ sơ công khai

GET /api/users/{user_id}/profile qua request Get User Profile. Response chỉ có id/name/bio/identityVerified/role/stats/projects/helped. Không có email/phone/passwordHash/token/session/OAuth/payout/assessment/audit riêng.

| Field | Ý nghĩa và điều kiện |
| --- | --- |
| projects | Dự án đủ điều kiện công khai do người đó điều phối. |
| helped | Khoản confirmed của người đó trong dự án đủ điều kiện; committed/delivered không được tính. |
| coordinated | projects.length. |
| completed | Số project completed trong projects. |
| confirmedContributions | Số dòng helped, không phải tổng quantity. |
| projectsHelped | Số projectId duy nhất trong helped; hai confirmed cùng dự án đếm2 khoản/1 dự án. |

Kiểm chủ dự án và người góp riêng. Sau hide, project/helped và các thống kê liên quan đều mất; sau restore đủ điều kiện thì trở lại. Đăng nhập chủ/admin rồi gọi endpoint này vẫn chỉ là hồ sơ công khai. PATCH/me/profile lưu tên/bio cũng trả cùng loại Profile công khai, không đưa dự án ẩn trở lại response.

Profile không có lịch sử công khai vẫn200 với mảng rỗng/stat0. UUID sai/người không tồn tại trả404 USER_NOT_FOUND. Nội dung public do người dùng tự viết trong bio không bị lọc lại ở ticket15. Cache-Control:no-store giữ như69; chưa xem việc xóa state/cache của màn FE là đã nghiệm thu.

[Contract](api-contract.md), [kế hoạch file/hàm/biến](superpowers/plans/2026-11-30-scrum-18-15.md), [evidence tự động](evidence/scrum-18-15-verification.md). FE19 do Khanh thực hiện: render API pagination/stats, giữ query trên URL và empty/reset filter; chưa nghiệm thu UI bằng bộ test BE này.

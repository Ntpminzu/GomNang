# SCRUM-41 — Thiết kế SSE khi dự án bị ẩn

Ngày 01/12/2026, nhánh An_feature_scrum41, nền b3e86b0. An chọn1A/2A, duyệt thiết kế/kế hoạch trước code. Phần SSE đã triển khai và kiểm chứng local; ảnh51/FE42 và toàn bộ DoD41 chưa hoàn tất. Hiện trạng dưới đây mô tả nền trước thay đổi.

Nguồn: [SCRUM-41](https://phaman0301.atlassian.net/browse/SCRUM-41), [FE-42](https://phaman0301.atlassian.net/browse/SCRUM-42), [SCRUM-51](https://phaman0301.atlassian.net/browse/SCRUM-51), API contract và source contributions.events/controller/service, admin.moderation.service, các test69/US10 hiện có.

## Quyết định đã chốt

- **1A:** Triển khai và kiểm chứng phần SSE của41 trước. Tiêu chí snapshot chỉ có ảnh đã che còn chờ51; không coi toàn bộ DoD41 hoàn tất.
- **2A:** Luồng người ngoài đã gặp một lần ẩn phải nhận access-lost rồi đóng, kể cả restore xảy ra trước khi lần kiểm quyền bất đồng bộ hoàn tất. Không dùng trạng thái đã khôi phục để xóa lần mất quyền đó.
- Khi dự án đang ẩn, mở stream mới từ người ngoài trả404. Chủ/admin vẫn nhận sự kiện nếu phiên còn hợp lệ. Sau restore, người ngoài có thể mở kết nối mới nếu trạng thái/quyền hiện tại cho phép.
- Giữ frame US10, quyền đọc20/69 và hành vi auth-required. Access-lost không đăng xuất toàn bộ tài khoản. FE42 do Khanh xử lý màn hình/cache/điều hướng.

## Hiện trạng và khoảng cần bổ sung

69 đã phát sự kiện sau commit của hide/restore. SSE hiện kiểm quyền trước heartbeat/thay đổi, có cleanup và rotation. Tuy nhiên bus chỉ có thông báo “project đổi”; check đọc trạng thái hiện tại nên không giữ ý nghĩa một lần hide nếu restore đến nhanh. Handler còn await lần authorize đầu trước khi đăng ký listener, nên cần kiểm cửa sổ mở stream.

Stream chỉ gửi projectId. Snapshot hiện lấy qua GET /api/projects/{id}; Contribution chưa có publicImage và chưa có endpoint money-history của51. Không thêm field giả hoặc lấy ảnh gốc làm fallback trong41. Sau51 phải kiểm snapshot/publicImage theo contract tiền thực tế trước khi xác nhận tiêu chí ảnh.

## Hướng kỹ thuật đã duyệt

Giữ Express, JWT/session, Drizzle và event bus trong RAM của một BE instance. Mở rộng **sự kiện nội bộ** thành changed hoặc project-hidden. Các caller đóng góp/vòng đời/restore giữ publish mặc định changed; hide phát project-hidden sau commit thành công. Payload nội bộ này không trở thành frame mới cho FE.

Mỗi stream giữ cờ pendingHide. Listener ghi nhận cờ này đồng bộ ngay khi nhận project-hidden; changed/restore không được đặt lại false. Hàm kiểm quyền tuần tự hóa các lần authorize bằng checking/pending để không chạy chồng truy vấn hoặc phát frame cũ sau terminal event.

authorize trả một context nội bộ canRetainOnHide. Giá trị true chỉ khi người đọc hiện là chủ dự án/admin; vẫn phải xác thực phiên và được phép đọc project. Cờ không do client gửi. Sau await authorize, handler xét pendingHide trước khi phát heartbeat/contributions-changed: người ngoài phải đóng; chủ/admin hợp lệ được giữ stream và tiêu thụ thông báo hide đã kiểm.

Đăng ký listener và cleanup trước lần authorize đầu. Trong giai đoạn chưa khởi tạo xong, listener chỉ ghi pending/pendingHide, chưa phát frame hoặc gọi thêm authorize. Sau kiểm quyền, xét cờ rồi mới gửi headers/ready và bật timer. Lỗi ban đầu cleanup nhưng không res.end trước khi ném lỗi về Express, để HTTP401/404/5xx còn được gửi đúng. Không có khoảng await chưa được listener bảo vệ trong handler.

## Contract công khai giữ nguyên

GET /api/projects/{id}/contributions/events dùng Bearer hoặc guest theo quyền đọc hiện có. UUID sai/không tồn tại/xóa mềm/ngoài quyền trả404 PROJECT_NOT_FOUND; token sai/hết hạn giữ401. Không thay quyền draft/pending trong đợt41; giữ canViewProject của20/69, không tự mở rộng UI tab.

Mỗi frame vẫn có data={projectId}, không reason, role, tên người dùng, token, ảnh hoặc nội dung khoản góp.

| Tình huống | Kết quả |
| --- | --- |
| Được phép mở, kiểm đầu xong | 200 text/event-stream, ready. |
| Hide khi đã có headers, người ngoài | access-lost đúng một lần rồi đóng; không frame thường sau đó. |
| Hide rồi restore trong lúc kiểm quyền, người ngoài | Vẫn access-lost rồi đóng nhờ pendingHide. Kết nối mới sau restore kiểm lại bình thường. |
| Hide xảy ra trong lần mở, chưa gửi headers | Nếu pendingHide thuộc người ngoài thì HTTP404, không mở stream rồi phát ready. Request mới sau restore có thể200. |
| Chủ/admin còn phiên/quyền | Giữ stream, nhận thông báo thay đổi/heartbeat như hiện có. |
| Phiên hết hạn/thu hồi | Trước headers:401. Sau headers:auth-required rồi đóng; ưu tiên lỗi xác thực nếu phiên đã không hợp lệ. |
| DB lỗi | Trước headers theo error handler; sau headers đóng để client retry, không giả mất quyền và không chèn JSON. |
| Người đọc đóng kết nối/backpressure/rotation | Cleanup idempotent; rotation60 giây giữ reconnect; heartbeat15 giây giữ nguyên. |

Terminal event phải có khả năng gửi qua kết nối còn sống; nếu client đã ngắt hoặc transport lỗi thì chỉ cleanup, không hứa client nhận được frame. “Không bỏ sót hide” áp dụng bus cùng instance khi handler đã đăng ký, không phải bảo đảm chuyển phát qua nhiều process hoặc mạng hỏng.

## Trạng thái và dữ liệu gốc

Hide/restore vẫn khóa project và ghi log cùng transaction69. Project-hidden chỉ phát sau commit; rollback không đổi stream. Không thêm cột hiddenVersion, replay log, migration hay broker mới. Cờ pendingHide chỉ tồn tại theo kết nối và được giải phóng khi đóng.

Giữ một BE instance như giới hạn US10 hiện có. Nhiều instance cần broker chung và kiểm delivery/thứ tự riêng; không ghi đã hỗ trợ trong đợt này. Không giữ transaction DB trong suốt đời stream.

## Kiểm chứng cần có

Unit dùng deferred promise và fake timers để đặt hide/restore đúng lúc authorize bị giữ: chứng minh cờ không bị xóa khi trạng thái hiện tại đãpublic. Kiểm thêm cửa sổ mở, không authorize chồng, không frame thường sau terminal, cleanup ở initial-error/disconnect và listener/timer không rò.

HTTP trên DB cô lập mở guest/user/verifier/thủ quỹ cũ/chủ/admin, gọi hide/restore thật, kiểm mở mới404/mở lại200, chủ/admin không đóng, rollback không phát hidden. Giữ regression20/69/US10 và parser FE hiện có; không sửa UI42 hoặc xác nhận ảnh51.

[Kế hoạch chi tiết file/hàm/biến](../plans/2026-12-01-scrum-41.md) đã được An duyệt trước logic. Khi kiểm cuối bổ sung hideVersion/authorizeAfterHide để không tiêu thụ hide bằng role đọc từ trước hide; chuẩn hóa khóa bus UUID; bỏ optionalAuth trùng trước handler. UUID sai được kiểm trước token; rotation chờ kiểm quyền. Chi tiết quyết định, kết quả290/290/typecheck/build và giới hạn ở [evidence](../../evidence/scrum-41-verification.md).

# Test phần SSE SCRUM-41 bằng Postman

Phạm vi An duyệt: SSE trước, ảnh minh chứng chờ51. Đây là kịch bản để An test; chưa ghi nhận thao tác thủ công qua ứng dụng Postman đã Pass. [Contract](api-contract.md), [kiểm chứng tự động](evidence/scrum-41-verification.md).

## Chuẩn bị

1. Chạy `npm.cmd run dev:be`, kiểm `GET {{base_url}}/health` trả200 và db=ok. Thay đổi41 không cần migration mới.
2. Trong collection GomNang API đặt `base_url=http://localhost:4000`, `project_id` là dự án thử đã công khai. Không ẩn dự án thật đang hoạt động để thử.
3. Giữ token chủ, admin, user khác và verifier khác từ luồng đăng nhập hiện có. Với tài khoản Google, đăng nhập Google qua ứng dụng rồi dùng Bearer token của phiên ứng dụng; Google access token không thay JWT của BE. Không ghi token vào Git. `admin_token` dùng cho request Admin; `token` dùng cho request kế thừa collection.
4. Mở hai tab: Contributions → **Stream Contribution Events as Guest — SCRUM-41** và Admin → **Hide Project — SCRUM-69**. Guest request dùng No Auth. Request Stream Contribution Events còn lại kế thừa `token` để đổi vai.
5. Với request stream, Postman hiển thị sự kiện liên tục. Không chạy như request JSON thông thường trong collection runner; dùng tab riêng để quan sát terminal và kết thúc kết nối. Tắt auto-reconnect nếu client đang tự nối lại, để phân biệt kết nối cũ với request mới.

## Các ca chính

| Bước | Thao tác | Kết quả cần kiểm |
| --- | --- | --- |
| 1 | Send stream guest trên dự án công khai | HTTP200, Content-Type text/event-stream, sự kiện ready. Data chỉ `{"projectId":"<UUID>"}`. |
| 2 | Ở tab admin, POST /api/admin/projects/{id}/hide với reason hợp lệ | Admin200; guest nhận đúng một access-lost rồi kết thúc. Sau terminal không có heartbeat/changed/reconnect. |
| 3 | Send lại stream guest khi dự án vẫn ẩn | HTTP404 JSON với error.code=PROJECT_NOT_FOUND, không phải stream200. |
| 4 | Mở stream bằng token chủ rồi admin trong lúc dự án ẩn | Được200/ready nếu phiên hợp lệ. Không dùng tài khoản ngoài quyền để kiểm retained stream. |
| 5 | Admin POST /restore, reason hợp lệ | Các stream chủ/admin đang mở tiếp tục nhận contributions-changed; vòng đời dự án giữ nguyên. |
| 6 | Send request guest mới sau restore | Được200/ready nếu dự án đủ quyền công khai. Kết nối guest đã đóng ở bước2 không tự sống lại. |
| 7 | Lặp hide với user khác, verifier khác, thủ quỹ cũ nếu có dữ liệu lịch sử | Trên dự án công khai, stream người ngoài đều access-lost rồi đóng; chủ/admin giữ stream. |
| 8 | Hide rồi restore ngay tại hai tab admin | Stream người ngoài cũ vẫn đóng. Ca timing chính xác khi BE đang await được kiểm bằng unit test deferred, Postman thủ công không kiểm soát được cửa sổ này. |
| 9 | Ẩn một dự án thử khác | Stream của project_id hiện tại không nhận changed/access-lost do dự án kia. |
| 10 | Để kết nối hợp lệ chạy không có thay đổi | Heartbeat khoảng15 giây; rotation khoảng60 giây gửi reconnect rồi đóng sau kiểm quyền đang chờ. Client mở request mới để tiếp tục. |

Ví dụ frame terminal:

```text
event: access-lost
data: {"projectId":"<UUID>"}

```

Frame không có reason, actor, ảnh hoặc snapshot. Khi nhận changed/ready, FE lấy snapshot bằng GET project hiện có. Khi access-lost, FE42 phải bỏ snapshot/cache và xử lý mất quyền; không logout cả phiên chỉ vì sự kiện này.

## Quyền và lỗi

| Ca | Kết quả cần kiểm |
| --- | --- |
| Nháp | Chỉ chủ/admin mở stream; guest/user khác/verifier khác404. |
| Chờ xác minh | Chủ/admin/verifier có quyền đọc mở được; guest/user thường ngoài quyền404. Thủ quỹ cũ nếu vẫn là verifier được quyền theo vai verifier, không theo lịch sử thủ quỹ. |
| Khôi phục nháp hoặc chờ xác minh | Giữ quyền trạng thái hiện tại, không biến thành công khai. |
| Token sai/hết hạn/thu hồi trước khi Send | HTTP401 JSON. Guest request No Auth phải độc lập với biến token. |
| Logout phiên đang dùng stream rồi có thay đổi/heartbeat | auth-required rồi đóng; khác access-lost. |
| UUID sai, không tồn tại hoặc dự án xóa mềm | HTTP404 theo middleware hiện có. |
| Bấm Cancel stream | Không còn frame. Mở lại là request mới, kiểm lại quyền. |
| DB lỗi sau headers | Đóng kết nối, không giả access-lost/auth-required hoặc chèn JSON vào stream. Ca này dùng fixture tự động, không làm hỏng DB dùng chung để thử. |
| Hide lặp hoặc lỗi transaction | Hide lặp409 không tạo tín hiệu hidden mới; lỗi log phải rollback, không phát hidden. Kiểm tự động trên PGlite, không tạo trigger lỗi trên Supabase. |

Lệnh kiểm phần SSE và race:

```powershell
node --test be/tests/unit/contribution-stream.test.ts be/tests/integration/project-visibility-events.test.ts be/tests/integration/contributions-events.test.ts be/tests/integration/admin-moderation.test.ts be/tests/integration/project-detail-visibility.test.ts
```

Chỉ hỗ trợ một BE instance như US10. Ảnh đã che/snapshot tiền của51, UI42, review của An và toàn bộ DoD41 còn cần nghiệm thu riêng.

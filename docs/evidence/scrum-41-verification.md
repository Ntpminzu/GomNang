# SCRUM-41 — Bằng chứng phần SSE, 01/12/2026

An duyệt1A làm SSE trước/ảnh chờ51 và2A giữ lần hide dù restore nhanh. Nhánh An_feature_scrum41, nền b3e86b0; thay đổi chưa commit/merge. Jira41 In Progress. Chỉ kiểm một BE instance và DB fixture cô lập, không thay Supabase.

## Kiểm đã chạy

| Lệnh/hoạt động | Kết quả thực tế |
| --- | --- |
| `node --test be/tests/unit/contribution-stream.test.ts` trước logic mới | 4/8 fail: typed event, hide/restore khi chờ, listener khởi tạo và disconnect. Sau sửa8/8 đạt; sau bổ sung cuối11/11 đạt. |
| Test admin typed notification trước sửa publish | Fail vì nhận changed thay project-hidden. Sau sửa kiểm hide sau commit đúng1 lần, restore changed, repeat409/rollback không publish. |
| Regression review trước sửa | Mixed-case bus/HTTP và stale admin privilege fail; route Bearer đang await chưa có listener (0 thay1). Log cục bộ `.tmp/scrum41-review-red.log`; không ghi token thật. |
| `npm.cmd test` sau fix review | Exit0, **290/290**: domain69, BE185, FE36; fail/cancelled/skipped đều0. Log cục bộ `.tmp/scrum41-final-tests.log`. |
| `npm.cmd run typecheck` sau source/test cuối | Exit0 cho BE và FE. Lỗi kiểu của wrapper DB/AuthDeps trong test fixture đã sửa trước lượt này. |
| `npm.cmd run build` sau fix review | Exit0, Next production build thành công; không lấy bản build trước fix review làm bằng chứng cho source cuối. |
| YAML Postman | Python PyYAML đọc được61 file `.yaml`, gồm request SSE guest mới và description request kế thừa token. Không tương đương đã Send qua ứng dụng Postman. |
| Review độc lập | Reviewer đọc diff/spec/caller/test, phát hiện2 Important và khoảng trống route; cả3 đã có test RED rồi sửa GREEN. Không re-review sau fix; full suite và typecheck cuối kiểm lại. |

## Thay đổi và phạm vi assert

Bus subscribe/publish nhận ContributionChange nội bộ, changed mặc định giữ caller US10. Khóa bus chuẩn hóa lowercase theo UUID PostgreSQL, data frame giữ ID request. Admin chỉ phát project-hidden sau transaction69 thành công, restore changed. Không thêm broker, cột, migration hoặc replay log.

assertCanViewContributions vẫn dùng canViewProject20/69 rồi trả canRetainOnHide theo chủ/admin từ dữ liệu BE. Controller authenticate mỗi lần. Handler đăng ký listener trước lần xác thực đầu; route bỏ optionalAuth trùng để không còn await xác thực trước listener. pendingHide không bị restore xóa. hideVersion theo từng stream làm authorizeAfterHide chạy lại nếu hide đến trong lúc truy vấn, trước khi dùng quyền cũ để giữ stream. Mỗi stream chỉ chạy một chuỗi kiểm quyền; rotation chờ chuỗi này.

| Test | Điều thực sự được kiểm |
| --- | --- |
| Unit contribution-stream.test.ts | Deferred authorization tái hiện hide/restore đúng cửa sổ await, owner/admin giữ quyền, stale role phải kiểm lại, initial404 trước headers; isolate bus, lỗi listener, unsubscribe; auth/DB errors, disconnect, backpressure, fake timer rotation, không frame sau terminal. |
| HTTP project-visibility-events.test.ts | Express/PGlite thật, guest/user khác/verifier/thủ quỹ cũ đóng khi admin hide; chủ/admin giữ; restore cho request mới; project khác độc lập; frame chỉprojectId; uppercase UUID, token sai/thu hồi, private status/deleted/notfound. |
| Cùng file, notification và initial Bearer | Wrapper đánh dấu transaction hoàn tất trước publish; trigger lỗi log chỉ trên DB test, rollback không hidden. Router thật với findSession bị giữ chứng minh listener đã có trước auth và hide/restore trả404 trước headers. |
| Regression hiện có | contributions-events, admin-moderation, project-detail-visibility và toàn bộ domain/BE/FE; parser FE vẫn hiểu sáu frame hiện có. Không triển khai UI42. |

Ma trận pending giữ nguyên: người từng làm thủ quỹ nhưng hiện là verifier có quyền đọc nhờ role verifier. Không tự nới hoặc chặn role này để làm test xanh. UUID sai tiếp tục404; sau bỏ auth trùng, nếu đồng thời UUID sai và token sai thì404 được ưu tiên. Với UUID hợp lệ, token sai vẫn401.

## Kết luận và giới hạn

Phần SSE có thể bàn giao FE42 theo [contract](../api-contract.md) và [Postman](../postman-scrum-41.md). Trường hợp ẩn/khôi phục nhanh đã kiểm bằng deferred unit, không dựa riêng timing HTTP. Terminal chỉ được gửi khi transport còn nhận được; backpressure/disconnect không bảo đảm giao frame tới client.

- Kiểm lại khi hideVersion đổi tốn thêm lượt session/project query; rotation có thể sau60 giây nếu DB chậm. Không chạy authorize chồng để ép mốc60 giây.
- Một instance RAM; chưa chứng minh delivery đa process hoặc race/deadlock đa kết nối PostgreSQL. PGlite/fixture không thay Supabase deployment hay nghiệm thu provider.
- Chưa Send trên ứng dụng Postman, nghiệm thu browser/cache/banner/redirect FE42 hoặc An human review. access-lost không được hiểu là logout toàn phiên.
- Snapshot tiền/ảnh đã che thuộc51; hiện Contribution chưa có publicImage. Không thêm ảnh gốc fallback/field giả và không coi test SSE là hoàn tất toàn bộ DoD41.
- Không commit/push/merge, migration, deploy hoặc sửa tài khoản/dữ liệu Supabase trong nhóm41.

## Kiểm cuối

Build source cuối exit0; `git diff --check` đạt. `graphify update .` chạy lại qua cmd.exe exit0, ghi graph.json/graph.html/GRAPH_REPORT.md; lần đầu qua PowerShell trả1 do stderr. Có cảnh báo thiếu tree_sitter_sql và26 file không trích được symbol. Không cài dependency mới hoặc khẳng định SQL đã được phân tích. Đây là graph hỗ trợ rà nguồn, không thay test/runtime proof.

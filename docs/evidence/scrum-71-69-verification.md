# SCRUM-71/69 — bằng chứng kiểm chứng local

Ngày30/11/2026, nhánh `AN_feature_Scum71&69`, thay đổi chưa commit so với nền `87617fcd173ca19408787a070397593c4d1947de`. An đã duyệt phạm vi1A–5A và kế hoạch trước triển khai. Schema/DTO/contract cập nhật trước logic BE. Checks source/DB cô lập ở phần đầu; triển khai Supabase theo yêu cầu tiếp theo được ghi riêng phía dưới, chưa nghiệm thu FE.

## Checks đã chạy

| Lệnh/kiểm tra | Kết quả quan sát |
| --- | --- |
| npm.cmd test | 246/246: domain60, BE156, FE30; không fail/skipped. |
| npm.cmd run typecheck | BE và FE đạt, exit0. |
| npm.cmd run build | Next build đạt, exit0. |
| npm.cmd run db:generate -w gomnang-api | No schema changes, nothing to migrate sau khi sinh0019/0020; snapshot khớp schema. |
| git diff --check | Đạt. |
| Parse toàn bộ YAML Postman bằng PyYAML | 58/58 file hợp lệ. Năm request mới dùng admin_token riêng. Chưa gửi các request đó qua ứng dụng Postman. |
| Review độc lập | Reviewer phát hiện hai lỗi Important: assessment cũ chứa tên/ID dự án bị ẩn và check quyền trước khi nạp detail khác snapshot. Đã sửa, thêm regression; reviewer chạy lại admin-moderation.test.ts đạt10/10 tại mốc đó và xác nhận không còn Critical/Important trong hai bản sửa. Sau đó chỉ bổ sung test vòng đời/biên ngày và tài liệu. |
| graphify update . | Đã cập nhật graph source; extractor thiếu tree_sitter_sql nên SQL được đọc và kiểm qua migration tests riêng. |

## Phạm vi test quan sát được

`packages/domain/src/moderation.test.ts` kiểm sáu trạng thái và ma trận guest/user khác/verifier/thủ quỹ cũ/chủ/admin, chặn ghi mới, hủy hợp lệ, đọc file, lọc dashboard/profile stats. Test admin cũ được đổi có chủ đích: admin được đọc draft cho quản trị nhưng vẫn không có quyền duyệt thay verifier.

`be/tests/unit/admin-moderation-schema.test.ts` kiểm strict body/query, pagination, boolean false, query lặp, khoảng ngày; lý do9/10/1000/1001, đếm Unicode thống nhất SQL, U+0000 và năm0000 bị từ chối400.

`be/tests/integration/admin-moderation.test.ts` mở HTTP Express thật và DB PGlite mới, đăng ký tài khoản thử rồi gán vai trong fixture:

- 401/403, tìm tên không dấu, hidden=false, trang vượt phạm vi, lọc action/đối tượng/ngày Việt Nam và phân trang.
- Ẩn/khôi phục mọi vòng đời giữ status, draft khôi phục vẫn không công khai; bản xóa mềm/UUID sai404.
- Hai request hide gửi đồng thời có một200/một409; không ghi log lặp. Tên actor là snapshot sau khi đổi tên tài khoản.
- Log trước/sau chỉ chứa moderation/role, không có mật khẩu. Trigger chặn UPDATE/DELETE/TRUNCATE. Ép lỗi INSERT log làm rollback cả hide và tạo verifier.
- pendingMoneyCount chỉ đếm committed/delivered của money, bỏ confirmed/cancelled và goods.
- Guest/verifier/thủ quỹ cũ mất quyền detail/file; chủ/admin giữ quyền. SSE đang mở cho guest/verifier nhận access-lost và đóng, chủ/admin còn nhận sự kiện.
- Chủ bị chặn đăng tin/bắt đầu, người khác bị chặn khoản mới; chủ xác nhận khoản cũ, donor rút committed của mình, donor không bàn giao mới khi ẩn; chủ hủy hợp lệ, restore giữ cancelled.
- Assessment cũ ở dự án B không còn trả tên/ID dự án A bị ẩn qua detail và queue. Stored snapshot/verdict không bị sửa.
- Chèn hide có chủ đích giữa bước đọc ban đầu và loadDetail thật: guest nhận404, không nhận detail mới chứa moderation reason riêng.

`be/tests/integration/moderation-rag.test.ts` dùng embedding/model fixture, index thật trong PGlite: ẩn chặn query dù chunk còn; restore dùng chunk còn; hide lúc model đang complete trả refused/NO_EVIDENCE, không xuất nội dung nguồn; index trong lúc ẩn loại chunk, restore cần index lại; deletedAt cũng bị loại khỏi query/index source.

`be/tests/integration/moderation-migration.test.ts` dựng DB nền0018 có user/project, nâng full journal, chạy lại một lần: giữ nguyên dữ liệu cũ, field ẩn mặc địnhnull, admin log không backfill giả, RLS bật, constraint cờ ẩn kiểm đúng và journal đủ. Bộ migrations0019/0020 cũng được chạy khi mở mọi DB test mới.

## Giới hạn và bước còn lại

- PGlite xử lý qua một kết nối. Test hai HTTP request và kiểm source khóa dòng hỗ trợ đúng ý đồ concurrency, chưa thay kiểm nhiều kết nối PostgreSQL/Supabase hoặc deadlock thực tế.
- Supabase đã được nâng0019/0020 theo yêu cầu An và smoke HTTP bằng server tạm, xem phần triển khai dưới đây. Không khởi động/thay thế terminal dev đang dùng; cần chạy lại `npm.cmd run dev:be` để test Postman. Runner profile chỉ chạy tới0018.
- Chưa nghiệm thu bằng Postman, trình duyệt, FE70/72/19/21/42 hoặc provider AI thật; không gán Pass các bước thủ công trong [kịch bản](../postman-scrum-71-69.md).
- SSE dùng event bus của một BE instance; nhiều instance cần broker chung. no-store không tự xóa dữ liệu đã nằm trong state của FE, FE phải xử lý404/access-lost và reload đúng quyền.
- Lịch sử own contribution giữ metadata và ID để người góp rút committed; không cho đọc toàn bộ project đang ẩn. Các bước vẫn giữ luật trạng thái cũ.
- Bộ nền có tác động15/18/20/41, không kết luận các ticket đó hoàn tất. Khoản tiền mới47/49, ảnh51 và Agent56 phải kiểm lại điều kiện ẩn khi triển khai. Chưa có action khóa/mở khóa của67; shared log sẽ được mở rộng cùng ticket đó.

## Triển khai Supabase ngày30/11/2026

An yêu cầu “cập nhật supabase luôn đi”, cho phép triển khai bộ đã review. Preview xác nhận nền0018, đúng hai migration0019_majestic_carnage và0020_admin_actions_append_only đang chờ. Dùng runner `npm.cmd run db:deploy:moderation -w gomnang-api -- --apply`; transaction committed và journal21/21 khớp hash/timestamp migration local.

Trước khi ghi, pg_dump18 tạo archive custom của schema public và drizzle qua TLS verify-full. Vị trí cục bộ (gitignored): `be/.data/moderation-migration-2026-11-30T08-30-21-069Z/application.dump`, manifest cùng thư mục. Archive271333 bytes, SHA256 `c38a538879a58ea2afc948a4070af373d376c263a74493189ad567e509809b8c`; pg_restore --list hợp lệ và có dữ liệu users/projects/journal. Chưa diễn tập restore; archive có dữ liệu riêng, không đưa vào Git.

Runner giữ nguyên số dòng15 bảng hiện có:

| Bảng | Trước = sau |
| --- | --- |
| users | 11 |
| projects | 42 |
| need_items | 97 |
| contributions | 15 |
| expenses | 1 |
| audit_log | 153 |
| assessments | 45 |
| auth_sessions | 65 |
| oauth_identities | 1 |
| project_updates | 0 |
| files | 1 |
| chat_chunks | 35 |
| chat_requests | 104 |
| ai_requests | 28 |
| verification_submissions | 1 |

Kiểm đọc sau migration xác nhận hidden_at/hidden_by/hidden_reason tồn tại, cả42 dự án cũ chưa bị ẩn; admin_actions có RLS và hai trigger enabled. Không backfill log giả, số admin_actions ban đầu0. Repository quản trị chạy trên PostgreSQL thật: actions.total=0, admin projects.total=41 do loại một dự án xóa mềm; item có moderation=null và pendingMoneyCount nguyên. Startup requireCurrentMigrations đạt.

Smoke mở Express trên cổng loopback tạm, kết nối Supabase và không seed/ghi nghiệp vụ: GET /health trả200/status=ok/db=ok; GET /api/projects trả200 với22 dự án công khai; GET /api/admin/actions thiếu token trả401. Server tạm đã đóng sau kiểm tra. Không tạo phiên, đổi role, mật khẩu hoặc ẩn/khôi phục dự án thật để thử chức năng. Các ca authenticated admin, concurrency đa kết nối, FE, SSE/RAG với provider thật vẫn cần kiểm riêng.

[Contract](../api-contract.md), [kế hoạch](../superpowers/plans/2026-11-30-scrum-71-69.md), [AI_USAGE](../../AI_USAGE.md).

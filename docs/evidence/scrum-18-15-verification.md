# SCRUM-18/15 — Bằng chứng kiểm chứng local

Ngày30/11/2026, nhánh An_feature_scrum18_15, thay đổi chưa commit so với nền ba5caf3. An đã chốt1A/2A và duyệt kế hoạch. Contract/raw DTO được cập nhật trước logic BE. Jira18/15 chuyển sang In Progress, chưa merge/đóng ticket hoặc nghiệm thu FE19.

## Các checks đã chạy

| Kiểm tra | Kết quả quan sát |
| --- | --- |
| npm.cmd test | 273/273: domain69, BE168, FE36; fail0, skipped0. |
| npm.cmd run typecheck | BE và FE đạt, exit0. |
| npm.cmd run build | Next build đạt, exit0; chạy sau typecheck. |
| git diff --check | Đạt. |
| Parse Postman YAML bằng PyYAML | 60/60 file hợp lệ. Sửa mô tả List Projects và Get User Profile; không lưu token thật. |
| Review độc lập | Đã bắt đầu: reviewer đọc helper/SQL, GET/PATCH, nguồn dashboard riêng và DTO projection; chưa thấy Critical/Important ở phần đã đọc. Agent bị dừng do giới hạn sử dụng trước khi hoàn tất kiểm độc lập. Không có kết luận full review sạch hoặc số test độc lập đạt. |
| Tự rà soát cuối | Đối chiếu toàn bộ diff/callsite public helper, sourceForPublicProfile ở GET/PATCH và sourceFor riêng; kiểm whitelist, stats/page và seed Date conversion với output test thực tế. Không thay thế kết luận reviewer độc lập còn thiếu. |

Graphify update được chạy sau source cuối; graph không dùng để xác nhận SQL đã phân tích khi extractor thiếu tree_sitter_sql. Source SQL không có migration mới.

## Phần kế thừa và thay đổi thực tế

69 đã có SQL loại hidden/deleted ở list và toProfile loại hidden khỏi lịch sử/count. Không ghi rằng toàn bộ hành vi này được tạo mới ở18/15. Các test HTTP trước thay đổi đã pass những ca public list/profile/hide/restore/whitelist hiện có; ca nguồn sourceForPublicProfile mới thất bại vì chưa có hàm. Sau bổ sung, cả6 test trong file HTTP đạt.

Thay đổi mới gồm isPublicProject kiểm raw status/hiddenAt/deletedAt, toPublicSummaries lọc trước toSummary và toProfile dùng cùng helper. Domain ProjectRow có optional deletedAt, mapper Date→ISO và seed ISO→Date/null; public DTO không xuất cờ. Mock trước sửa còn tính dự án deleted vào total/page/stats, test đã quan sát đỏ; sau dùng toPublicSummaries thì đạt. Test domain đã quan sát lỗi thiếu helper trước triển khai.

BE publicProjectCondition dùng cùng tập trạng thái và hai điều kiện IS NULL. listSummaries và nguồn sourceForPublicProfile dùng predicate này. sourceForPublicProfile chỉ nạp dự án công khai của người điều phối/người góp và children cho ID còn công khai, không expenses. GET profile và response PATCH79 dùng nguồn mới. sourceFor của dashboard riêng không đổi, chủ vẫn thấy dự án ẩn để đối soát theo69/20.

queryProjects giữ thuật toán/công thức hiện có: stats trên visible trước matches; sorting và khóa phụid; totalPages tối thiểu1, page vượt về trang cuối. Status cancelled giữ mặc định loại items nhưng lọc cancelled hiện được và vẫn tham gia nguồn stats/profile nếu đủ điều kiện.

## Test và điều thực sự chứng minh

| File | Các ca được assert |
| --- | --- |
| packages/domain/src/public-projects.test.ts | 6status ×3hidden ×3deleted, gồm null/undefined; lọc trước Summary/stats/page, không xuất flags/payout; profile hai confirmed cùng dự án, committed/delivered không vàohelped, đếm dòng khácquantity/uniqueproject, không sửa input và nguồn hết public về0. |
| be/tests/integration/public-projects.test.ts | Express/PGlite thật, đăng ký4 vai fixture. Nguồn SQL chỉ có dự án công khai và children đúng, không expenses; tìm theo từng name/location/group không dấu/hoa thường; 5kind/6status/3sort; phân trang/stats global; whitelist và các vai nhận cùng projection; PATCH Profile cũng public; ID/query lỗi và no-store. |
| Cùng file HTTP, hide/restore | Gọi route admin thật trên DBfixture: counts/page/profile đổi, tìm/sort không hồi dự ánẩn; hide hết về empty/globalstat0, cancelled ẩn không mở bằngfilter; restore đủ điều kiện hiện lại, draft/pending vẫn khôngpublic; private detail/dashboard chủ vẫn đọc, contribution/user rows giữ nguyên. |
| fe/tests/public-projects.test.ts | Mock cùng raw flags; lỗi deleted trước sửa được tái hiện; stats/total/page/DTO sau sửa; cancelled đúng; profile owner không đặc quyền, hide/restore bằng cờfixture không mất contribution/private dashboard; trang giảm tự clamp và empty tối thiểu1. |
| Full suite trước đó | Regression20/69/79, snapshot22/24, file/SSE/RAG và các luồng hiện có vẫn đạt trong npm test. Không đổi expectation cũ để che lỗi. |

Fixture HTTP cố tình gán cùng từ khóa và khoản confirmed lớn cho draft/pending/hidden/deleted. Expected catalogstats được assert bằng số cụ thể: open3,coveragePct18,confirmedUnits27,missingNeeds5; không gọi chính helper để tạo expected giống implementation. Sau hide hai project, expected open1/coverage20/confirmed22/missing1. Donor có5 khoản confirmed trong4 dự án công khai, không tính committed/delivered hoặc project riêng/ẩn/xóa.

## Giới hạn nghiệm thu

- Không migration, không kết nối/seed/sửa Supabase trong đợt này. Chỉ fixture DB cô lập và localStorage. Cần chạy lại BE với source mới để test Postman.
- Review độc lập chưa hoàn tất do quota, chưa có PR/merge/human acceptance. Hai ticket vẫn In Progress. Không coi phần reviewer đọc bước đầu là review toàn bộ đã đạt.
- HTTP/PGlite là test một kết nối, không chứng minh race/deadlock đa kết nối PostgreSQL. Thứ tự/phân trang ổn định khi dataset không đổi; không hứa không xê dịch nếu request khác sửa dữ liệu giữa các trang.
- Chưa gửi các request qua ứng dụng Postman hoặc nghiệm thu UI19 trên trình duyệt. FE19 cần giữ URL/filter/sort và empty/reset đúngJira. No-store không tự xóa state/cache FE đã giữ.
- confirmedUnits giữ công thức legacy cộng confirmedQty nhiều đơn vị; không gọi là tổng tiền, không đổi công thức ở18/15. Nội dung bio người dùng tự công khai giữ79; đây không phải bộ kiểm duyệt nội dung.
- Không mở rộng quyền riêng của20/69, dashboard cá nhân, luồng tiền41/47/49, ảnh51 hoặc Agent56. Mock chưa có API admin nên testmock đổi cờ fixture; HTTP integration mới là bằng chứng route hide/restore.

[Contract](../api-contract.md), [Postman](../postman-scrum-18-15.md), [kế hoạch file/hàm/biến](../superpowers/plans/2026-11-30-scrum-18-15.md), [thiết kế](../superpowers/specs/2026-11-30-scrum-18-15-design.md), [AI_USAGE](../../AI_USAGE.md).
